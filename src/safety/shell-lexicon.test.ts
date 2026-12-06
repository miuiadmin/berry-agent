/**
 * safety/shell-lexicon 测试——词法基元下沉的对拍锁（2026-12-05 YOLO 线 Stage 2
 * 词法层落码批：exec 件 git-guard 内联基元 → safety 域纯函数件，04 §9 L350
 * 本日批注 ④ / 主控补充注 (l)）。
 *
 * 对拍法：夹具 `shell-lexicon.vectors.json` 的每条指纹由**下沉前的 exec 件内联
 * 实现**（基线 dev `82e13da` 的 `plugins/exec/git-guard.ts`，git 历史一次性对照
 * 脚本产出——旧实现不入库）在 503 条命令串向量上计算，向量的行为指纹 =
 * 词位（词面 + 词尾位置）/ 段切分（段文本 + 段内展开旗 + 全局展开旗 + 子壳旗）/
 * 重定向目标（词面 + 词法解析形）/ 腿一违例清单 / 腿三判定七探针的 JSON 串的
 * sha256 前 16 hex。本件用下沉后的 safety 公开面重算同形指纹逐条比对——
 * 「旧内联实现与新基元在全部向量上同值」即本锁的断言本体。
 *
 * 向量语料：既有 exec 件三测试件（git-guard / bash / gate-exec）的全部命令串
 * 字面量 + 规范冷读报告 §5.3 / §12.3 的全部命令串 + 落码批自补边界形（控制流
 * 前缀 / 函数定义头 / case / 包装词取值旗 / 嵌套 shell / 未加引号 `)` / heredoc）。
 * 后续行为翻档须在翻档笔内显式重录受影响向量的指纹并逐条说明——指纹失配即行为
 * 变化的第一现场。
 *
 * 重录记录：
 * - 前缀规范化件笔（未加引号 `)` 入段界 + 段界算子标记）：重录 71 / 503 条——全部
 *   是含未加引号 `)` 的向量；不含 `)` 的向量零变化。腿三判定值由假翻真的形 = `f() {` /
 *   case 各分支体 / `GIT_DIR=$(x) git push` / `case $(f) in a) git push` /
 *   `echo $(date) git push`（已登记罕见误伤）——规范 04 §9 L350 S2 收尾补充注 ① 与
 *   04 §8 L300 边界句勘正注的兑现。
 * - 腿一 / 腿三同施笔（(q) 前缀词表同施）：重录 16 / 503 条——腿三由假翻真 12 条
 *   （控制流前缀词 / 函数定义头包裹的 git push：`if true; then git push; fi` /
 *   `{ git push; }` / `! git push` / `for …; do git push …; done` / `f() {` … 各形）、
 *   腿一 cd 漂移新捕 4 条（`{ cd .git && > config; }` / `then cd .git && > config` /
 *   `f() { cd .git && > config; }` / `f() ( cd .git && > config )`）；由真翻假零条。
 * - 变异自证收口笔（撤 `;;` / `;&` 双字符算子——无可观察效果：case 下一分支体总由其
 *   `)` 开出）：重录 9 / 503 条——全部是含 `;;` 的向量，段切分回到下沉前的逐字符消费律。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_PREFIX_DEPTH,
  findGitRedirectViolations,
  isEnvAssignmentWord,
  isGitPushAttempt,
  normalizeCommand,
  normalizeSegmentText,
  scanRedirectionTargets,
  segmentScan,
  tokenizeLexemesAt,
  tokenizeWordsAt,
} from './index.js';

/** 对拍夹具：[命令串, 下沉前实现产出的行为指纹] */
const VECTORS: ReadonlyArray<readonly [command: string, fingerprint: string]> = JSON.parse(
  readFileSync(new URL('./shell-lexicon.vectors.json', import.meta.url), 'utf8'),
);

/** 词法探针面（下沉前后两实现共有的六个公开函数——对拍以同序调用） */
interface LexiconProbe {
  tokenizeWordsAt(segment: string): readonly { readonly word: string; readonly end: number }[];
  segmentScan(command: string): {
    segments: readonly { readonly text: string; readonly expansion: boolean }[];
    expansion: boolean;
    subshell: boolean;
  };
  scanRedirectionTargets(command: string, cwd: string): readonly { readonly raw: string; readonly resolved: string }[];
  findGitRedirectViolations(command: string, cwd: string): readonly string[];
  isGitPushAttempt(command: string): boolean;
}

/** 下沉后的 safety 公开面（对拍的一侧） */
const SUNK: LexiconProbe = {
  tokenizeWordsAt,
  segmentScan,
  scanRedirectionTargets,
  findGitRedirectViolations,
  isGitPushAttempt,
};

/** 指纹虚拟 cwd（与夹具生成时同值——`/ws` 各机器皆缺席，词法解析形确定） */
const FINGERPRINT_CWD = '/ws';

/**
 * 行为指纹（与夹具生成脚本同形——探针序 / JSON 结构不得漂移，否则全表假红）：
 * 七探针结果按定序拼成一个 JSON 串，取 sha256 前 16 hex。
 */
function fingerprintOf(m: LexiconProbe, command: string): { hash: string; detail: string } {
  const seg = m.segmentScan(command);
  const detail = JSON.stringify([
    m.tokenizeWordsAt(command).map((w) => [w.word, w.end]),
    seg.segments.map((s) => [s.text, s.expansion]),
    seg.expansion,
    seg.subshell,
    m.scanRedirectionTargets(command, FINGERPRINT_CWD).map((t) => [t.raw, t.resolved]),
    m.findGitRedirectViolations(command, FINGERPRINT_CWD),
    m.isGitPushAttempt(command),
  ]);
  return { hash: createHash('sha256').update(detail).digest('hex').slice(0, 16), detail };
}

describe('shell 词法基元对拍锁（下沉前内联实现的指纹 → 下沉后 safety 基元逐值同）', () => {
  it('夹具在场且向量去重（对拍面非空、无重复命令串稀释覆盖）', () => {
    expect(VECTORS.length).toBeGreaterThanOrEqual(500);
    expect(new Set(VECTORS.map(([command]) => command)).size).toBe(VECTORS.length);
  });

  it('全部向量的七探针行为指纹逐条全等（词位 / 段切分 / 重定向目标 / 腿一 / 腿三）', () => {
    const mismatches: string[] = [];
    for (const [command, expected] of VECTORS) {
      const { hash, detail } = fingerprintOf(SUNK, command);
      if (hash !== expected) mismatches.push(`${JSON.stringify(command)}\n  实得 ${hash} ${detail}`);
    }
    // 逐条列出失配向量与其现值（指纹失配 = 行为变化的第一现场，须在翻档笔内显式重录）
    expect(mismatches, `指纹失配 ${mismatches.length} 条：\n${mismatches.slice(0, 20).join('\n')}`).toEqual([]);
  });
});

describe('isEnvAssignmentWord（env 赋值词判——下沉件新增的谓词形公开面）', () => {
  it('POSIX 可移植名 + `=` 即赋值词', () => {
    expect(isEnvAssignmentWord('X=1')).toBe(true);
    expect(isEnvAssignmentWord('GIT_DIR=.git')).toBe(true);
    expect(isEnvAssignmentWord('_A1=')).toBe(true);
    expect(isEnvAssignmentWord('A= B')).toBe(true); // 词面含空白（引号剥除后）仍是赋值词
  });

  it('非名位 / 无等号 / 数字起头 / 展开名位皆非赋值词', () => {
    expect(isEnvAssignmentWord('X')).toBe(false);
    expect(isEnvAssignmentWord('=x')).toBe(false);
    expect(isEnvAssignmentWord('1X=y')).toBe(false);
    expect(isEnvAssignmentWord('A-B=y')).toBe(false);
    expect(isEnvAssignmentWord('$X=1')).toBe(false); // 变量间接名位——不剥（v1 诚实边界）
    expect(isEnvAssignmentWord('-x=y')).toBe(false);
  });
});

/* ---------------- 段界：未加引号 `)` 入段界 + 段界算子 ---------------- */

describe('segmentScan 段界（04 §9 L350 S2 收尾补充注 ①——未加引号 `)` 入段界；段界算子标记）', () => {
  it('未加引号 `)` 是段界：函数定义头括号对切开、case 分支体自成一段、替换域在 `)` 收口', () => {
    expect(segmentScan('f() { git push; }').segments.map((s) => s.text)).toEqual(['f(', ' { git push', ' }']);
    // `;;` 逐字符各切一刀（下沉前消费律不变——其间空段无单元，消费位皆跳过）
    expect(segmentScan('case "$1" in a) echo x;; b) git push;; esac').segments.map((s) => s.text)).toEqual([
      'case "$1" in a',
      ' echo x',
      '',
      ' b',
      ' git push',
      '',
      ' esac',
    ]);
    // 修前红锚：`GIT_DIR=$(x) git push` 修前单段（赋值词携替换致词干解错位）、修后两段
    expect(segmentScan('GIT_DIR=$(x) git push').segments.map((s) => s.text)).toEqual(['GIT_DIR=$(x', ' git push']);
  });

  it('加引号的 `)` 不是段界（引号感知分词既有律）', () => {
    expect(segmentScan('git commit -m "x)y git push"').segments.length).toBe(1);
    expect(segmentScan("echo 'a) git push'").segments.length).toBe(1);
    // 双引号内的 `)`（含双引号内命令替换域的闭括号）不是段界——整串一段
    expect(segmentScan('git commit -m "run $(git push --help) git push"').segments.length).toBe(1);
  });

  it('段界算子：开出各段的算子名（首段 undefined；`;;` / `;&` 逐字符各记一个 `;`）', () => {
    expect(segmentScan('a && b || c; d\n e | f & g').segments.map((s) => s.operator)).toEqual([
      undefined,
      '&&',
      '||',
      ';',
      '\n',
      '|',
      '&',
    ]);
    expect(segmentScan('case $1 in a) x;; y;; esac').segments.map((s) => s.operator)).toEqual([
      undefined,
      ')',
      ';',
      ';',
      ';',
      ';',
    ]);
    expect(segmentScan('a;;& b').segments.map((s) => s.operator)).toEqual([undefined, ';', ';', '&']);
  });

  it('子壳旗与段内展开旗随 `)` 段界照记（腿二豁免面零变——未引号括号在场即失豁免）', () => {
    expect(segmentScan('(git status)').subshell).toBe(true);
    // `"$1"` 的 `$` 在双引号内展开生效——首段展开旗为真；`$(date)` 的闭括号先切段、
    // 其后 `;;` 逐字符各切一刀（五段：被测词 / 分支体 / 空 / 空 / esac）
    expect(segmentScan('case "$1" in a) echo $(date);; esac').segments.map((s) => s.expansion)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

/* ---------------- 前缀规范化件 ---------------- */

/** 单元词面投影（规范化产物的可读形） */
const unitWords = (command: string, wrappers: boolean): string[][] =>
  normalizeCommand(command, { wrappers }).units.map((u) => u.lexemes.map((l) => l.word));

/** 危险命令识别剖面（剥包装词与嵌套 shell） */
const FULL = true;
/** 腿一 / 腿三剖面（只剥控制流前缀词 / trap / 函数定义头 / env 赋值词——(q)） */
const LEG = false;

describe('前缀规范化件——控制流前缀词与函数定义头（04 §9 L350 主控补充注 (a)(o) 与 S2 收尾补充注；两剖面共用）', () => {
  it.each([
    ['if [ -d build ]; then rm -rf build; fi', [['[', '-d', 'build', ']'], ['rm', '-rf', 'build'], ['fi']]],
    ['if ! rm -rf x; then echo no; fi', [['rm', '-rf', 'x'], ['echo', 'no'], ['fi']]],
    ['if rm -rf x; then echo ok; fi', [['rm', '-rf', 'x'], ['echo', 'ok'], ['fi']]],
    [
      'elif test x; else rm -f y',
      [
        ['test', 'x'],
        ['rm', '-f', 'y'],
      ],
    ],
    ['while true; do rm -f x; done', [['true'], ['rm', '-f', 'x'], ['done']]],
    ['until rm -f x; do sleep 1; done', [['rm', '-f', 'x'], ['sleep', '1'], ['done']]],
    ['{ rm -rf build; }', [['rm', '-rf', 'build'], ['}']]],
    ['! rm -rf build', [['rm', '-rf', 'build']]],
    ['! ! rm -rf x', [['rm', '-rf', 'x']]],
    [
      '[ ! -d x ] && rm -rf x',
      [
        ['[', '!', '-d', 'x', ']'],
        ['rm', '-rf', 'x'],
      ],
    ],
    ['! grep -q x f', [['grep', '-q', 'x', 'f']]],
    ['for d in a b; do rm -rf "$d"; done', [['for', 'd', 'in', 'a', 'b'], ['rm', '-rf', '$d'], ['done']]],
    ['select d in a b; do rm -rf "$d"; done', [['select', 'd', 'in', 'a', 'b'], ['rm', '-rf', '$d'], ['done']]],
    ['echo then rm -rf x', [['echo', 'then', 'rm', '-rf', 'x']]],
    ['case sudo in x) echo a;; esac', [['case', 'sudo', 'in', 'x'], ['echo', 'a'], ['esac']]],
    ['then case $1 in clean) rm -rf x;; esac', [['case', '$1', 'in', 'clean'], ['rm', '-rf', 'x'], ['esac']]],
  ])('%s → 每个剖面同形', (command, expected) => {
    expect(unitWords(command, FULL)).toEqual(expected);
    expect(unitWords(command, LEG)).toEqual(expected);
  });

  it.each([
    // (o) 五形 + S2 收尾补充注 ② 第五形；多行体（`f()⏎{⏎…⏎}`）
    ['function f() { rm -rf x; }; f', [['rm', '-rf', 'x'], ['}'], ['f']]],
    ['f() { rm -rf x; }; f', [['rm', '-rf', 'x'], ['}'], ['f']]],
    ['f() ( rm -rf x ); f', [['rm', '-rf', 'x'], ['f']]],
    ['function f { rm -rf x; }; f', [['rm', '-rf', 'x'], ['}'], ['f']]],
    ['function f ( rm -rf x )', [['rm', '-rf', 'x']]],
    ['function f (\n  rm -rf x\n)', [['rm', '-rf', 'x']]],
    ['f ( ) { echo hi; }', [['echo', 'hi'], ['}']]],
    // 多行体：收尾 `}` 独立成段——非前缀词，作命令词 `}` 判（无成员命中）
    ['f() {\n  git push\n}', [['git', 'push'], ['}']]],
    ['f()\n{\nrm -rf x\n}', [['rm', '-rf', 'x'], ['}']]],
    ['f()⏎{⏎git push⏎}'.replace(/⏎/g, '\n'), [['git', 'push'], ['}']]],
    ['{ function f() { git push; }; f; }', [['git', 'push'], ['}'], ['f'], ['}']]],
    ['f() if x; then rm -rf y; fi', [['x'], ['rm', '-rf', 'y'], ['fi']]],
    ['f() for r in origin; do git push "$r"; done', [['for', 'r', 'in', 'origin'], ['git', 'push', '$r'], ['done']]],
    // `function <名>` 之后非复合命令起点（`{` / `(`）或段尾——不是定义头，按原词判
    ['function f echo hi', [['function', 'f', 'echo', 'hi']]],
    // 定义头名字位是成员词时不作命令判（括号对被 `)` 段界切开——整段即定义头）
    ['sudo() { echo hi; }', [['echo', 'hi'], ['}']]],
    ['reboot() { echo hi; }', [['echo', 'hi'], ['}']]],
  ])('函数定义头 %j', (command, expected) => {
    expect(unitWords(command, FULL)).toEqual(expected);
    expect(unitWords(command, LEG)).toEqual(expected);
  });

  it('case 各分支体自成一段（未加引号 `)` 入段界——模式列表含 `|` 与第二分支一并覆盖）', () => {
    expect(unitWords('case "$1" in a) rm -rf x;; esac', FULL)).toEqual([
      ['case', '$1', 'in', 'a'],
      ['rm', '-rf', 'x'],
      ['esac'],
    ]);
    expect(unitWords('case "$1" in a|b) rm -rf y;; esac', FULL)).toEqual([
      ['case', '$1', 'in', 'a'],
      ['b'],
      ['rm', '-rf', 'y'],
      ['esac'],
    ]);
    expect(unitWords('case "$1" in a) echo x;; b) rm -rf y;; esac', FULL)).toEqual([
      ['case', '$1', 'in', 'a'],
      ['echo', 'x'],
      ['b'],
      ['rm', '-rf', 'y'],
      ['esac'],
    ]);
    // `$(f` 内的 `(` 被词位发射器跳过（替换域拆词既有律）：被测词 `f` 自成单元的尾词
    expect(unitWords('case $(f) in a) git push;; esac', LEG)).toEqual([
      ['case', '$', 'f'],
      ['in', 'a'],
      ['git', 'push'],
      ['esac'],
    ]);
  });

  it('env 赋值词每层都剥、子壳括号透视（词位发射器既有律）', () => {
    // `GIT_DIR=$(x` 段：赋值词 `GIT_DIR=$` 剥除后余 `x`（替换体残词——非命令）；后段直判
    expect(unitWords('GIT_DIR=$(x) git push', LEG)).toEqual([['x'], ['git', 'push']]);
    expect(unitWords('x=$(rm -rf x)', FULL)).toEqual([['rm', '-rf', 'x']]);
    expect(unitWords('( rm -rf x )', FULL)).toEqual([['rm', '-rf', 'x']]);
    expect(unitWords('(cd x && rm -rf y)', FULL)).toEqual([
      ['cd', 'x'],
      ['rm', '-rf', 'y'],
    ]);
    expect(unitWords('( X=1 rm -rf x )', FULL)).toEqual([['rm', '-rf', 'x']]);
    expect(unitWords('X=1', FULL)).toEqual([]); // 纯赋值段无命令
    expect(unitWords('   ', FULL)).toEqual([]);
  });
});

describe('前缀规范化件——trap 引号载荷（04 §9 L350 主控补充注 (a)；两剖面共用）', () => {
  it.each([
    ["trap 'rm -rf x' EXIT", [['rm', '-rf', 'x']]],
    ['trap "git reset --hard" EXIT', [['git', 'reset', '--hard']]],
    ["trap -- 'rm -rf x' EXIT", [['rm', '-rf', 'x']]],
    ['trap \'rm -rf "$WORKDIR"\' EXIT', [['rm', '-rf', '$WORKDIR']]],
    ["trap 'echo done' EXIT", [['echo', 'done']]],
    [
      "trap 'git status; git push' EXIT",
      [
        ['git', 'status'],
        ['git', 'push'],
      ],
    ],
    ['trap reboot EXIT', [['reboot', 'EXIT']]], // 单词载荷：动作即命令词
    ['trap -l', []],
  ])('%s', (command, expected) => {
    expect(unitWords(command, FULL)).toEqual(expected);
    expect(unitWords(command, LEG)).toEqual(expected);
  });
});

describe('前缀规范化件——包装词递归（04 §9 L350 ② 包装词递归 + 主控补充注 (d) 取值旗表；仅危险命令识别剖面）', () => {
  it.each([
    ['env X=1 rm -rf x', [['rm', '-rf', 'x']]],
    ['env FOO=bar env BAZ=1 rm -rf x', [['rm', '-rf', 'x']]],
    ['env -i rm -rf x', [['rm', '-rf', 'x']]],
    ['env -u X rm -rf x', [['rm', '-rf', 'x']]],
    ['env -C /tmp rm -rf x', [['rm', '-rf', 'x']]],
    ['env -- rm -rf x', [['rm', '-rf', 'x']]],
    ['env --ignore-environment FOO=1 rm -rf x', [['rm', '-rf', 'x']]],
    ['nice -n 10 rm -rf x', [['rm', '-rf', 'x']]],
    ['nice -n10 rm -rf x', [['rm', '-rf', 'x']]], // 值附着形
    ['nice --adjustment=10 rm -rf x', [['rm', '-rf', 'x']]],
    ['nice --adjustment 10 rm -rf x', [['rm', '-rf', 'x']]],
    ['xargs -I {} rm -rf {}', [['rm', '-rf', '{}']]],
    ['xargs -I{} rm -rf {}', [['rm', '-rf', '{}']]],
    ['xargs -n 1 rm -rf', [['rm', '-rf']]],
    ['xargs -0 rm -rf', [['rm', '-rf']]],
    ['exec -a name rm -rf x', [['rm', '-rf', 'x']]],
    ['exec rm -rf x', [['rm', '-rf', 'x']]],
    ['command rm -rf x', [['rm', '-rf', 'x']]],
    ['time rm -rf x', [['rm', '-rf', 'x']]],
    ['time -p ls', [['ls']]],
    ['nohup rm -rf x', [['rm', '-rf', 'x']]],
    ['nohup echo hi', [['echo', 'hi']]],
    // 包装词之后再接前缀词 / 包装词——同包装词递归剥除
    ['time { rm -rf x; }', [['rm', '-rf', 'x'], ['}']]],
    ['env X=1 { rm -rf x; }', [['rm', '-rf', 'x'], ['}']]],
    ['nohup ! sudo reboot', [['sudo', 'reboot']]],
    ['command exec nice -n 3 rm -rf x', [['rm', '-rf', 'x']]],
  ])('%s', (command, expected) => {
    expect(unitWords(command, FULL)).toEqual(expected);
  });

  it('已登记边界：包装词值表外的取值旗遮住命令词（v1 诚实边界 (n)——不命中方向）', () => {
    expect(unitWords('env --unset X rm -rf x', FULL)).toEqual([['X', 'rm', '-rf', 'x']]);
    expect(unitWords('/usr/bin/time -f "%e" rm -rf x', FULL)).toEqual([['%e', 'rm', '-rf', 'x']]);
  });

  it('腿一 / 腿三剖面不剥包装词（(q) 射程只及 (a) 前缀词与 (o)——04 §8 腿三「shell 包装形不覆盖」维持）', () => {
    expect(unitWords('nohup git push', LEG)).toEqual([['nohup', 'git', 'push']]);
    expect(unitWords('command git push', LEG)).toEqual([['command', 'git', 'push']]);
    expect(unitWords('time git push', LEG)).toEqual([['time', 'git', 'push']]);
    // env 赋值词剥除是两剖面共有的既有律（(m)：既有位在腿三）
    expect(unitWords('env X=1 git push', LEG)).toEqual([['env', 'X=1', 'git', 'push']]);
    expect(unitWords('GIT_DIR=x git push', LEG)).toEqual([['git', 'push']]);
  });
});

describe('前缀规范化件——嵌套 shell 引号载荷（04 §9 L350 ② + 主控补充注 (b) 定读 (c) 与 (q) 补 fish；仅危险命令识别剖面）', () => {
  it.each([
    ["bash -c 'rm -rf x'", [['rm', '-rf', 'x']]],
    ['bash -lc "rm -rf x"', [['rm', '-rf', 'x']]],
    ["ksh -lc 'rm -rf x'", [['rm', '-rf', 'x']]],
    ["zsh -c 'rm -rf x'", [['rm', '-rf', 'x']]],
    ["dash -c 'rm -rf x'", [['rm', '-rf', 'x']]],
    ["fish -c 'rm -rf x'", [['rm', '-rf', 'x']]],
    ['bash -euo pipefail -c "rm -rf x"', [['rm', '-rf', 'x']]], // -c 取紧随词为命令串
    ["bash --norc -c 'sudo id'", [['sudo', 'id']]],
    ["bash -c'rm -rf x'", [['rm', '-rf', 'x']]], // 附着形
    ['bash -c "bash -c \'rm -rf x\'"', [['rm', '-rf', 'x']]], // 每遇一次剥一层
    ['bash -lc "bash -lc \'rm -rf x\'"', [['rm', '-rf', 'x']]],
    ["bash -c 'rm -rf x' arg", [['rm', '-rf', 'x']]],
    [
      "bash -c 'cd x && rm -rf y'",
      [
        ['cd', 'x'],
        ['rm', '-rf', 'y'],
      ],
    ], // 载荷含段界自成命令文本
    ['bash -c \'rm -rf "$HOME/x"\'', [['rm', '-rf', '$HOME/x']]], // (b) 定读：参数位展开不影响判定
    ['bash -c "rm -rf $X"', [['rm', '-rf', '$X']]], // 同上
    ["sh -c 'git reset --hard'", [['git', 'reset', '--hard']]],
  ])('%s', (command, expected) => {
    expect(unitWords(command, FULL)).toEqual(expected);
  });

  it('非包装形按原词判：未引号载荷 / 无 c 旗 / 命令词来自展开', () => {
    expect(unitWords('bash -c rm -rf x', FULL)).toEqual([['bash', '-c', 'rm', '-rf', 'x']]); // -rf 成 $0
    expect(unitWords('bash script.sh', FULL)).toEqual([['bash', 'script.sh']]);
    expect(unitWords('bash -x script.sh', FULL)).toEqual([['bash', '-x', 'script.sh']]);
    expect(unitWords('bash -- -c x', FULL)).toEqual([['bash', '--', '-c', 'x']]);
    expect(unitWords('bash -c "$CMD -rf x"', FULL)).toEqual([['$CMD', '-rf', 'x']]); // 命令词来自展开
    expect(unitWords('bash -c "echo rm -rf x"', FULL)).toEqual([['echo', 'rm', '-rf', 'x']]);
  });

  it('腿一 / 腿三剖面不剥嵌套 shell（既有护栏边界锁 `sh -c …` 的前置事实）', () => {
    expect(unitWords("sh -c 'git push'", LEG)).toEqual([['sh', '-c', 'git push']]);
    expect(unitWords("bash -c 'rm -rf x'", LEG)).toEqual([['bash', '-c', 'rm -rf x']]);
  });
});

describe('前缀规范化件——深度帽与词位（04 §9 L350 ②「深度帽 8、超帽 = 命中」fail-closed）', () => {
  it('恰 8 层剥除可判、第 9 层超帽（两剖面同律）', () => {
    const eight = `${'env '.repeat(MAX_PREFIX_DEPTH)}rm -rf x`;
    const nine = `${'env '.repeat(MAX_PREFIX_DEPTH + 1)}rm -rf x`;
    expect(normalizeCommand(eight, { wrappers: FULL })).toMatchObject({ depthCapped: false });
    expect(unitWords(eight, FULL)).toEqual([['rm', '-rf', 'x']]);
    expect(normalizeCommand(nine, { wrappers: FULL })).toEqual({ units: [], depthCapped: true });
    // 超帽即命中——与载荷是否危险无关（`env ×12 echo hi` 同超帽）
    expect(normalizeCommand(`${'env '.repeat(12)}echo hi`, { wrappers: FULL }).depthCapped).toBe(true);
    // 控制流前缀词同计深
    const bangs = (n: number): string => `${'! '.repeat(n)}git push`;
    expect(normalizeCommand(bangs(MAX_PREFIX_DEPTH), { wrappers: LEG })).toMatchObject({ depthCapped: false });
    expect(normalizeCommand(bangs(MAX_PREFIX_DEPTH + 1), { wrappers: LEG })).toEqual({ units: [], depthCapped: true });
    // 嵌套载荷每剥一层计一深（sq = 任意串的单引号字面化——readWord 对 `'\''` 拼接形归一）
    const sq = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
    const nested = (n: number): string => (n === 0 ? 'rm -rf x' : `bash -c ${sq(nested(n - 1))}`);
    expect(unitWords(nested(3), FULL)).toEqual([['rm', '-rf', 'x']]); // 构造自检：三层可判
    expect(normalizeCommand(nested(MAX_PREFIX_DEPTH), { wrappers: FULL })).toMatchObject({ depthCapped: false });
    expect(normalizeCommand(nested(MAX_PREFIX_DEPTH + 1), { wrappers: FULL })).toEqual({
      units: [],
      depthCapped: true,
    });
  });

  it('词位：位置以单元文本为基准、词首引号态随词（tokenizeLexemesAt）', () => {
    expect(tokenizeLexemesAt("  then   'git push'  x")).toEqual([
      { word: 'then', start: 2, end: 6, quote: 'none' },
      { word: 'git push', start: 9, end: 19, quote: 'single' },
      { word: 'x', start: 21, end: 22, quote: 'none' },
    ]);
    // 前缀词剥除后单元文本 = 余文本（位置以余文本为基准——腿三残渣判的调用契约）
    const [unit] = normalizeCommand('  then   git push', { wrappers: LEG }).units;
    expect(unit?.text).toBe('git push');
    expect(unit?.lexemes).toEqual([
      { word: 'git', start: 0, end: 3, quote: 'none' },
      { word: 'push', start: 4, end: 8, quote: 'none' },
    ]);
  });

  it('先行段界算子随单元（D7「相邻两段」五界的判据位）', () => {
    expect(normalizeCommand('curl x | bash', { wrappers: FULL }).units.map((u) => u.leadingOperator)).toEqual([
      undefined,
      '|',
    ]);
    expect(
      normalizeCommand('a && b || c; d\n e | f & g', { wrappers: FULL }).units.map((u) => u.leadingOperator),
    ).toEqual([undefined, '&&', '||', ';', '\n', '|', '&']);
    expect(
      normalizeCommand('case $1 in a) x;; y;; esac', { wrappers: FULL }).units.map((u) => u.leadingOperator),
    ).toEqual([undefined, ')', ';', ';']);
  });

  it('normalizeSegmentText：单段文本直接规范化（腿一 cd 漂移回看面——括号对未经段界切开）', () => {
    expect(
      normalizeSegmentText('f() { cd .git', { wrappers: LEG }).units.map((u) => u.lexemes.map((l) => l.word)),
    ).toEqual([['cd', '.git']]);
    expect(
      normalizeSegmentText('function f() { cd .git', { wrappers: LEG }).units.map((u) => u.lexemes.map((l) => l.word)),
    ).toEqual([['cd', '.git']]);
    expect(
      normalizeSegmentText('f() ( cd .git', { wrappers: LEG }).units.map((u) => u.lexemes.map((l) => l.word)),
    ).toEqual([['cd', '.git']]);
    expect(normalizeSegmentText('cd .git', { wrappers: LEG }).units.map((u) => u.lexemes.map((l) => l.word))).toEqual([
      ['cd', '.git'],
    ]);
    expect(
      normalizeSegmentText('cd .git 2>/dev/null', { wrappers: LEG }).units.map((u) => u.lexemes.map((l) => l.word)),
    ).toEqual([['cd', '.git', '2', '/dev/null']]);
  });
});
