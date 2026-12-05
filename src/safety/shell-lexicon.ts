/**
 * safety 域 shell 词法基元件——引号感知读词 / 分词 / 段切分 / 重定向目标扫描
 * （2026-12-05 YOLO 线 Stage 2 词法层落码批：自 exec 件 git-guard 逐字下沉。
 * 04 §9 L350 本日批注 ④「判定纯函数与其词法基元下沉 safety 域纯函数件，
 * exec 件自 safety 公开面回引——DAG 零新边（exec → safety 既有；safety 不得
 * 反向依赖 exec）」与主控补充注 (l)「词法基元的第三消费位」的兑现件）。
 *
 * 本件是纯逻辑（零 spawn、零 fs）：消费方——exec 件腿一 / 腿三判定
 * （`safety/git-guard.ts`）与腿二分类（exec 件回引 `segmentScan` / `tokenizeWords`）；
 * 守门 (3′) 序位（另件）经 safety 公开面消费同一组基元。
 *
 * 下沉纪律：本件各函数体与下沉前 exec 件内联实现**逐字一致**（对拍锁见
 * `shell-lexicon.test.ts`——既有 `plugins/exec/git-guard.test.ts` 全量用例照绿
 * 是零变的外证）；后续行为翻档（未加引号 `)` 入段界、前缀规范化件）各带修前红
 * 锁另笔落，不在本件下沉笔内。
 */
import { resolve as resolvePath, sep } from 'node:path';

/* ------------------------------------------------------------------ */
/* 词法基元（引号感知 word 读取——各消费位共用）                          */
/* ------------------------------------------------------------------ */

/** word 止步字符集（未引号态：空白/算子/括号/换行/反引号——替换域边界） */
const WORD_STOP = new Set([' ', '\t', '\n', ';', '|', '&', '<', '>', '(', ')', '`']);

/**
 * 读一个 word（引号感知拼接 unquote——`.g'it'/config` 对抗拼接形归一）。
 * 从 start 起跳过前导空白后积累至止步字符；单引号段内容原样拼接、双引号段
 * 反斜杠转义消费（`$(`/`` ` `` 在双引号内对词法是普通字符——含展开的目标词
 * 静态不可解，交词面判 + 腿二运行时兜底）。
 * @returns word = '' 表示无词（算子紧邻算子形）；next = 消费后位置
 */
export function readWord(command: string, start: number): { word: string; next: number } {
  let i = start;
  while (i < command.length && (command[i] === ' ' || command[i] === '\t')) i++;
  let word = '';
  while (i < command.length) {
    const ch = command[i]!;
    if (WORD_STOP.has(ch)) break;
    if (ch === "'") {
      // 单引号段：至闭合单引号原样拼接（无转义语义）
      const close = command.indexOf("'", i + 1);
      if (close === -1) {
        word += command.slice(i + 1);
        i = command.length;
        break;
      }
      word += command.slice(i + 1, close);
      i = close + 1;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < command.length && command[i] !== '"') {
        if (command[i] === '\\' && i + 1 < command.length) {
          word += command[i + 1]!;
          i += 2;
          continue;
        }
        word += command[i]!;
        i++;
      }
      i++; // 闭合双引号（缺席即串尾——未闭合引号形由 bash 自身报错）
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      word += command[i + 1]!; // 未引号反斜杠转义（文件名含空格支持）
      i += 2;
      continue;
    }
    word += ch;
    i++;
  }
  return { word, next: i };
}

/** 词位（word = 词面；end = 词尾后位置——腿三保守残渣判的位置阈值用） */
export interface PositionedWord {
  readonly word: string;
  readonly end: number;
}

/** 词首引号态（载荷是否为引号包裹的字面串——嵌套 shell / trap 载荷的判据） */
export type LexemeQuote = 'none' | 'single' | 'double';

/**
 * 带位置的词位（前缀规范化件的发射单元）：word = 引号剥除后的词面；
 * start / end = 词在所属文本内的字符区间 [start, end)（位置基准 = 发射时的
 * 文本——嵌套载荷的词位相对载荷文本）；quote = 词首字符的引号态（`'…'` / `"…"`
 * 起头的词 = 引号包裹载荷候选；`x'…'` 拼接形词首非引号 → 'none'）。
 */
export interface Lexeme {
  readonly word: string;
  readonly start: number;
  readonly end: number;
  readonly quote: LexemeQuote;
}

/**
 * 段内词位发射（readWord 循环附位置与词首引号态；算子字符段跳过——`2>&1`
 * 形读出 2/1 不影响词干判）。与 tokenizeWords 同步态单源——词序 / 词面 /
 * 词尾位置一一对应（tokenizeWordsAt 自本发射投影，两走法共用词面不变式由
 * 委托关系结构保证）。
 */
export function tokenizeLexemesAt(segment: string): readonly Lexeme[] {
  const lexemes: Lexeme[] = [];
  let i = 0;
  while (i < segment.length) {
    const ch = segment[i]!;
    if (ch === ' ' || ch === '\t' || WORD_STOP.has(ch)) {
      i++;
      continue;
    }
    const { word, next } = readWord(segment, i);
    if (word === '') {
      i++;
      continue;
    }
    lexemes.push({
      word,
      start: i,
      end: next,
      quote: ch === "'" ? 'single' : ch === '"' ? 'double' : 'none',
    });
    i = next;
  }
  return lexemes;
}

/**
 * 段内词位发射（readWord 循环附位置；算子字符段跳过——`2>&1` 形读出 2/1
 * 不影响词干判）。与 tokenizeWords 同步态单源——词序/词面一一对应（腿三
 * 以本发射的词尾位置做阈值，两走法共用词面不变式由委托关系结构保证）。
 */
export function tokenizeWordsAt(segment: string): readonly PositionedWord[] {
  return tokenizeLexemesAt(segment).map(({ word, end }) => ({ word, end }));
}

/** 段内 token 化（tokenizeWordsAt 词面投影——单源委托，防两走法漂移） */
export function tokenizeWords(segment: string): readonly string[] {
  return tokenizeWordsAt(segment).map((w) => w.word);
}

/**
 * env 赋值词判（`GIT_DIR=… git push` / `X=1 rm -rf x` 形——段首赋值前缀词
 * 剥除后词干判；危险命令识别包装词递归 (d)「env 赋值词每层递归都剥」同源）。
 * 名位 = POSIX 可移植名（字母 / 下划线起头）；`$X=1` 不成名位（变量间接形
 * 属 v1 诚实边界——不剥、作命令词判即自然不命中）。
 */
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** env 赋值词判（ENV_ASSIGN_RE 的谓词形——各消费位共用） */
export function isEnvAssignmentWord(word: string): boolean {
  return ENV_ASSIGN_RE.test(word);
}

/** 虚拟 cwd 词法解析（`~` 形不可解保留原词——词面判照走；path.resolve 归一 `..`） */
function resolveWord(vcwd: string, word: string): string {
  if (word.startsWith('~')) return word;
  if (word.startsWith('/') || word.startsWith(sep)) return resolvePath(word);
  return resolvePath(vcwd, word);
}

/* ------------------------------------------------------------------ */
/* 重定向目标扫描                                                       */
/* ------------------------------------------------------------------ */

/** 重定向目标（raw = 剥引号词面；resolved = 虚拟 cwd 词法解析形） */
export interface RedirectTarget {
  readonly raw: string;
  readonly resolved: string;
}

/**
 * 扫描 bash 命令串的全部重定向目标（写向量闭算子族）。
 *
 * 覆盖算子：`>` `>>` `>|` `<>` `&>` `&>>`（`N>`/`N>>` 数字前置形被裸 `>`
 * 分支自然覆盖）；`2>&1` fd 复制形跳过（数字跟随 = 非文件目标）；`<<`/`<<-`
 * heredoc 体整段跳过（体是数据非执行——防体内 `>` 假阳性）、`<<<` here-string
 * 词为数据跳过；`<` 普通输入重定向跳过（读向量不在本面）。
 *
 * 命令替换嵌套域（裸/双引号内 `$(`、反引号）照扫——替换体里的 `>` 是真
 * 算子（`"$(cmd > .git/x)"` 是真写）；嵌套域内 heredoc 不识别（体按文本扫
 * 可致保守误拒，方向无害——04 §8 腿二定形注「保守边界诚实成文」条）。
 *
 * 段内 `cd <静态词>` 漂移追踪：段边界（未引号 `;` `&&` `||` `|` `&` 换行）
 * 处回看刚完段——`cd .git && > config` 漂移形同捕。漏追边界诚实成文：段内
 * 含重定向等附加 token 的复合 cd 形不追（`cd x 2>/dev/null && > f` 用旧
 * vcwd 解析——该构造下词面判缺席则由腿二 deny 兜底）。
 */
export function scanRedirectionTargets(command: string, cwd: string): readonly RedirectTarget[] {
  const targets: RedirectTarget[] = [];
  let vcwd = cwd;
  let segStart = 0;
  let i = 0;
  const n = command.length;
  /** 待跳 heredoc 体（读到 <<[-] delim 后置位；下一个未引号换行起整段跳体） */
  let pendingHeredoc: { delim: string; strip: boolean } | undefined;

  /** 读目标词并记录（从 from 起跳空白） */
  const recordTarget = (from: number): number => {
    const { word, next } = readWord(command, from);
    if (word !== '') targets.push({ raw: word, resolved: resolveWord(vcwd, word) });
    return next;
  };

  /**
   * 段边界：回看刚完段是否静态 cd → 词法漂移 vcwd。(q) 同施（04 §9 L350 主控
   * 补充注 (q)——2026-12-05 YOLO 线 Stage 2 词法层批）：刚完段文本先过前缀规范化件的
   * 腿一 / 腿三剖面（控制流前缀词 / 函数定义头 / env 赋值词剥除），剥除后恰
   * `cd <静态词>` 即漂移——`f() { cd .git && > config; }` / `then cd .git && > config`
   * / `{ cd .git && > config; }` 的漂移形自此同捕（修前：复合 cd 形的附加 token
   * 使词数 ≠ 2 而不追）。含重定向等附加 token 的复合 cd 形仍不追（既有边界）。
   */
  const closeSegment = (boundaryStart: number, nextStart: number): void => {
    const seg = command.slice(segStart, boundaryStart);
    const [unit] = normalizeSegmentText(seg, { wrappers: false }).units;
    const tokens = unit?.lexemes.map((l) => l.word) ?? [];
    if (tokens.length === 2 && tokens[0] === 'cd' && !tokens[1]!.includes('$')) {
      vcwd = resolveWord(vcwd, tokens[1]!);
    }
    segStart = nextStart;
    i = nextStart;
  };

  /**
   * heredoc 体跳过（pendingHeredoc 在场时的换行触发）：从 from（换行后）起
   * 逐行至 delimiter 行（`<<-` 剥前导 tab）；未闭合（delimiter 行缺席）余串
   * 全跳（bash 自身报错不执行——跳过无害）。
   * @returns 消费后位置
   */
  const skipHeredocBody = (from: number, delim: string, strip: boolean): number => {
    let lineStart = from;
    while (lineStart <= n) {
      let lineEnd = command.indexOf('\n', lineStart);
      if (lineEnd === -1) lineEnd = n;
      let ls = lineStart;
      if (strip) while (ls < lineEnd && command[ls] === '\t') ls++;
      if (command.slice(ls, lineEnd) === delim) return Math.min(lineEnd + 1, n);
      if (lineEnd >= n) return n;
      lineStart = lineEnd + 1;
    }
    return n;
  };

  while (i < n) {
    const ch = command[i]!;
    // ---- 引号态 ----
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && command[i] !== '"') {
        if (command[i] === '$' && command[i + 1] === '(') {
          i = scanNested(command, i + 2, targets, () => vcwd);
          continue;
        }
        if (command[i] === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '\\' && i + 1 < n) {
      i += 2;
      continue;
    }
    // ---- 命令替换（裸 $() / 反引号） ----
    if (ch === '$' && command[i + 1] === '(') {
      i = scanNested(command, i + 2, targets, () => vcwd);
      continue;
    }
    if (ch === '`') {
      i = scanNestedBacktick(command, i + 1, targets, () => vcwd);
      continue;
    }
    // ---- heredoc / 输入重定向族 ----
    if (ch === '<') {
      const c1 = command[i + 1];
      if (c1 === '<') {
        const c2 = command[i + 2];
        if (c2 === '<') {
          // here-string：词是数据非文件——跳过（本行其余照扫）
          i += 3;
          i = readWord(command, i).next;
          continue;
        }
        // heredoc：只消费 <<[-] 与 delimiter 词——本行其余照扫（`cat << EOF
        // > .git/x` 同行重定向是真写向量必须捕获）；体从下一个未引号换行起跳
        const strip = c2 === '-';
        i += 2 + (strip ? 1 : 0);
        const { word: delim, next } = readWord(command, i);
        i = next;
        if (delim !== '') pendingHeredoc = { delim, strip };
        continue;
      }
      if (c1 === '>') {
        // <> 读写重定向——写向量，记录
        i += 2;
        i = recordTarget(i);
        continue;
      }
      // 普通输入重定向：读向量不记录
      i += 1;
      i = readWord(command, i).next;
      continue;
    }
    // ---- 输出重定向族 ----
    if (ch === '>') {
      const c1 = command[i + 1];
      if (c1 === '>' || c1 === '|') {
        i += 2;
        i = recordTarget(i);
        continue;
      }
      if (c1 === '&') {
        // >& 形：后随数字/- = fd 复制（非文件目标）跳过；否则文件目标
        let j = i + 2;
        while (j < n && (command[j] === ' ' || command[j] === '\t')) j++;
        const jc = j < n ? command[j]! : '';
        if (jc !== '' && ((jc >= '0' && jc <= '9') || jc === '-')) {
          while (j < n && ((command[j]! >= '0' && command[j]! <= '9') || command[j] === '-')) j++;
          i = j;
          continue;
        }
        i += 2;
        i = recordTarget(i);
        continue;
      }
      i += 1;
      i = recordTarget(i);
      continue;
    }
    // ---- &> 族与段边界 ----
    if (ch === '&') {
      if (command[i + 1] === '>') {
        const c2 = command[i + 2];
        i += 2 + (c2 === '>' ? 1 : 0);
        i = recordTarget(i);
        continue;
      }
      closeSegment(i, i + (command[i + 1] === '&' ? 2 : 1)); // && 或后台 &
      continue;
    }
    if (ch === ';' || ch === '|') {
      const w = ch === '|' && command[i + 1] === '|' ? 2 : 1;
      closeSegment(i, i + w);
      continue;
    }
    if (ch === '\n') {
      // 换行：pending heredoc 在场先跳体（体是数据）；否则段边界
      if (pendingHeredoc !== undefined) {
        const { delim, strip } = pendingHeredoc;
        pendingHeredoc = undefined;
        i = skipHeredocBody(i + 1, delim, strip);
        segStart = i; // 体后新段（cd 漂移无跨体语义）
        continue;
      }
      closeSegment(i, i + 1);
      continue;
    }
    i++;
  }
  return targets;
}

/**
 * 嵌套命令替换域扫描（`$(` 开）：至配对 `)` 止（depth 计数、引号感知）。
 * 域内重定向照记（真实执行域）；heredoc 不识别（保守诚实边界）；反引号域
 * 递归。vcwd 取值用闭包读外层当前值（域内 cd 不回写外层——子壳语义保守）。
 * @returns 消费后位置（配对 `)` 之后）
 */
function scanNested(command: string, from: number, targets: RedirectTarget[], vcwdOf: () => string): number {
  let depth = 1;
  let i = from;
  const n = command.length;
  const recordTarget = (fromWord: number): number => {
    const { word, next } = readWord(command, fromWord);
    if (word !== '') targets.push({ raw: word, resolved: resolveWord(vcwdOf(), word) });
    return next;
  };
  while (i < n) {
    const ch = command[i]!;
    if (ch === ')') {
      depth--;
      if (depth === 0) return i + 1;
      i++;
      continue;
    }
    if (ch === '(') {
      depth++;
      i++;
      continue;
    }
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && command[i] !== '"') {
        if (command[i] === '$' && command[i + 1] === '(') {
          i = scanNested(command, i + 2, targets, vcwdOf);
          continue;
        }
        if (command[i] === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '\\' && i + 1 < n) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      i = scanNestedBacktick(command, i + 1, targets, vcwdOf);
      continue;
    }
    if (ch === '>') {
      const c1 = command[i + 1];
      if (c1 === '>' || c1 === '|') i += 2;
      else if (c1 === '&') {
        let j = i + 2;
        while (j < n && (command[j] === ' ' || command[j] === '\t')) j++;
        const jc = j < n ? command[j]! : '';
        if (jc !== '' && ((jc >= '0' && jc <= '9') || jc === '-')) {
          while (j < n && ((command[j]! >= '0' && command[j]! <= '9') || command[j] === '-')) j++;
          i = j;
          continue;
        }
        i += 2;
        i = recordTarget(i);
        continue;
      } else i += 1;
      i = recordTarget(i);
      continue;
    }
    if (ch === '<') {
      // 域内输入重定向/heredoc：读向量跳词（heredoc 不识别——保守边界）
      i += 1;
      i = readWord(command, i).next;
      continue;
    }
    i++;
  }
  return n; // 未闭合（bash 自身会报错）——余串已扫完
}

/** 反引号替换域扫描：至闭合反引号止（`$(` 域递归；重定向照记） */
function scanNestedBacktick(command: string, from: number, targets: RedirectTarget[], vcwdOf: () => string): number {
  let i = from;
  const n = command.length;
  const recordTarget = (fromWord: number): number => {
    const { word, next } = readWord(command, fromWord);
    if (word !== '') targets.push({ raw: word, resolved: resolveWord(vcwdOf(), word) });
    return next;
  };
  while (i < n) {
    const ch = command[i]!;
    if (ch === '`') return i + 1;
    if (ch === '\\') {
      if (command[i + 1] === '`' || command[i + 1] === '\\') {
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (ch === '$' && command[i + 1] === '(') {
      i = scanNested(command, i + 2, targets, vcwdOf);
      continue;
    }
    if (ch === '>') {
      const c1 = command[i + 1];
      if (c1 === '>' || c1 === '|') i += 2;
      else i += 1;
      i = recordTarget(i);
      continue;
    }
    i++;
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* 段切分                                                               */
/* ------------------------------------------------------------------ */

/**
 * 段界算子（先行段界——标明本段由哪个算子开出；首段 = undefined）。
 * D7「相邻两段」判按本值取 `|` / `||` / `&&` / `;` / 换行五界（04 §9 L350
 * 主控补充注 (e)）；`)` / `&` / `;;` 等不在其列。
 */
export type SegmentOperator = ';' | ';;' | '&&' | '||' | '|' | '&' | ')' | '\n';

/** 段切分产物（text = 段文本；expansion = 段内单引号外 $/反引号在场——腿三按段消费；
 * operator = 开出本段的段界算子，首段 undefined） */
export interface ScannedSegment {
  readonly text: string;
  readonly expansion: boolean;
  readonly operator: SegmentOperator | undefined;
}

/**
 * 段切分与静态可判定旗（腿二/腿三共用基元）。
 *
 * 引号感知切分（未引号 `;` `&&` `||` `|` `&` 换行 为段界）；同时跟踪：
 * expansion = 单引号外 `$`/反引号在场（展开不可静态判定——全局旗归腿二
 * 消费、按段旗归腿三消费：腿三的残渣判不得跨段殃及无关 git 段）；subshell =
 * 未引号 `(`/`)` 在场。重定向算子不切段（`git log > out.txt` 豁免面；
 * fd 复制形 `>&N` 的 & 一并消费——防 `2>&1` 误切段界）。
 *
 * **未加引号 `)` 入段界**（2026-12-05 YOLO 线 Stage 2 词法层批——04 §9 L350 S2
 * 收尾补充注 ①「(o) case 规则定读」）：与 `;` / `&&` / `||` / `|` / 换行同列——
 * case 各分支体自此自成一段（`case "$1" in a) echo x;; b) rm -rf y;; esac` 的
 * 第二分支体被独立判到）、函数定义头 `name()` 的括号对在此被切开（其后的体
 * 自成一段——`f() { rm -rf x; }` 的 `{ rm -rf x` 段经 `{` 前缀词剥除即得命令词）、
 * `GIT_DIR=$(x) git push` 形的替换域在 `)` 处收口（后段 `git push` 直判）。加引号
 * 的 `)` 不是段界（引号感知分词既有律）。已登记罕见误伤（多拒方向）：未加引号
 * `$(…)` 之后恰以危险词起头的实参（`echo $(date) git push`）——加引号即解。
 */
export function segmentScan(command: string): {
  segments: readonly ScannedSegment[];
  expansion: boolean;
  subshell: boolean;
} {
  const segments: ScannedSegment[] = [];
  const boundaries: Array<[number, number, boolean, SegmentOperator | undefined]> = []; // 段切片 [start, end) + 段内展开旗 + 先行段界算子
  let expansion = false; // 单引号外 $/反引号在场（全局——腿二消费）
  let subshell = false; // 未引号括号在场
  let segExpansion = false; // 当前段内单引号外 $/反引号在场（腿三按段消费）
  /** 展开在场双记（全局 + 当前段） */
  const flagExpansion = (): void => {
    expansion = true;
    segExpansion = true;
  };
  let segStart = 0;
  let i = 0;
  const n = command.length;
  let opener: SegmentOperator | undefined; // 开出当前段的算子（首段 undefined）
  /** 段界闭合（at = 算子起点；nextStart = 算子之后下一段起点）：刚完段携开出它的算子入账 */
  const closeSegment = (at: number, nextStart: number, operator: SegmentOperator): void => {
    boundaries.push([segStart, at, segExpansion, opener]);
    segExpansion = false; // 新段展开旗重置
    opener = operator; // 下一段由本次算子开出
    segStart = nextStart;
  };

  while (i < n) {
    const ch = command[i]!;
    if (ch === "'") {
      const close = command.indexOf("'", i + 1);
      i = close === -1 ? n : close + 1;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && command[i] !== '"') {
        const c = command[i]!;
        if (c === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        if (c === '$' || c === '`') flagExpansion(); // 双引号内展开生效
        i++;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' || ch === '`') {
      flagExpansion();
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      subshell = true;
      if (ch === ')') {
        // 未加引号 `)` 入段界（函数注记——case 分支体 / 函数定义头括号对 / 替换域收口）
        closeSegment(i, i + 1, ')');
        i++;
        continue;
      }
      i++;
      continue;
    }
    if (ch === '>') {
      // 重定向算子不切段（`git log > out.txt` 豁免面）；fd 复制形 `>&N` 的
      // & 在此一并消费——防 `2>&1` 的 & 被下分支误切段边界
      if (command[i + 1] === '&') {
        let j = i + 2;
        while (j < n && command[j]! >= '0' && command[j]! <= '9') j++;
        i = j;
        continue;
      }
      i += command[i + 1] === '>' || command[i + 1] === '|' ? 2 : 1;
      continue;
    }
    if (ch === '<') {
      // 输入重定向/heredoc 算子不切段；`<>` 读写形两字符消费
      i += command[i + 1] === '>' ? 2 : 1;
      continue;
    }
    if (ch === ';' || ch === '\n' || ch === '&' || ch === '|') {
      const doubled = (ch === '&' || ch === '|') && command[i + 1] === ch; // && 或 ||
      const semiPair = ch === ';' && (command[i + 1] === ';' || command[i + 1] === '&'); // ;; 或 ;&
      const w = doubled || semiPair ? 2 : 1;
      // 先行段界算子（开出下一段的算子名）：`;;` / `;&` 是 case 分支终结符——
      // 与 `;` 分名记，D7「相邻两段」五界不含它（各分支体互斥、非顺序串接）
      const operator: SegmentOperator = doubled
        ? ch === '&'
          ? '&&'
          : '||'
        : semiPair
          ? ';;'
          : ch === '\n'
            ? '\n'
            : ch === ';'
              ? ';'
              : ch === '&'
                ? '&'
                : '|';
      closeSegment(i, i + w, operator);
      i += w;
      continue;
    }
    i++;
  }
  boundaries.push([segStart, n, segExpansion, opener]);
  for (const [start, end, segExp, operator] of boundaries) {
    segments.push({ text: command.slice(start, end), expansion: segExp, operator });
  }
  return { segments, expansion, subshell };
}

/* ------------------------------------------------------------------ */
/* 前缀规范化件                                                          */
/* ------------------------------------------------------------------ */

/**
 * 前缀剥除深度帽（超帽 = 命中——fail-closed；Codex
 * MAX_DANGEROUS_COMMAND_WRAPPER_DEPTH 同向同值。04 §9 L350 本日批注 ②「深度帽 8、
 * 超帽 = 命中」）。每剥一层（控制流前缀词 / 包装词 / 嵌套 shell 载荷 / trap 载荷 /
 * 函数定义头）计一深；env 赋值词剥除不计深（(d)「每层递归都剥」是循环内的事）。
 */
export const MAX_PREFIX_DEPTH = 8;

/**
 * 控制流前缀词表（04 §9 L350 主控补充注 (a) + S2 收尾补充注 ①）：`if` / `elif` /
 * `then` / `else` / `while` / `until` / `do` / `{` / `!`，另 `trap`（载荷剥层见
 * walkTrap）。**不含 `case`**——未加引号 `)` 入段界后被测词会成段首（`case sudo in
 * x) …` 的 `sudo`），留在表内反致误判；各分支体已自成一段，无需剥 `case`。
 * `for` / `select` 同不在表（其体由 `do` 段承载）。两剖面共用本表（(q) 同施腿一 / 腿三）。
 */
const CONTROL_FLOW_PREFIX_WORDS: ReadonlySet<string> = new Set([
  'if',
  'elif',
  'then',
  'else',
  'while',
  'until',
  'do',
  '{',
  '!',
]);

/**
 * 包装词表（04 §9 L350 本日批注 ②「包装词递归」）：`env` / `nohup` / `command` /
 * `exec` / `time` / `nice` / `xargs`——**只在危险命令识别剖面剥**（wrappers: true）；
 * 腿一 / 腿三剖面不剥（04 §8 腿三定形注「shell 包装形是诚实护栏边界不覆盖」
 * 维持——既有锁 `sh -c 'git push'` 不截获）。
 */
const WRAPPER_WORDS: ReadonlySet<string> = new Set(['env', 'nohup', 'command', 'exec', 'time', 'nice', 'xargs']);

/**
 * 包装词取值旗表（04 §9 L350 主控补充注 (d)）：逐词值表——表内旗标连同其值跳过，
 * 表外旗标只跳旗标本身；`--旗标=值` 自包含。值附着形（`nice -n10` / `xargs -I{}`）
 * 整词即旗标、自然只跳一词。表外取值旗（`env --unset X`）遮住命令词属已登记
 * 的 v1 诚实边界（同 (n)）。
 */
const WRAPPER_VALUE_FLAGS: Readonly<Record<string, ReadonlySet<string>>> = {
  env: new Set(['-u', '-C', '-S']),
  nice: new Set(['-n', '--adjustment']),
  xargs: new Set(['-a', '-d', '-E', '-I', '-L', '-n', '-P', '-s']),
  exec: new Set(['-a']),
};

/**
 * 嵌套 shell 词表（六词——(c) 与 `commandStem` 剥壳同五词 `sh` / `bash` / `zsh` /
 * `dash` / `ksh`，(q) 补 `fish` 与 D7 解释器词表一致）。`-c` 及含 `c` 的短簇
 * （`-lc` / `-xc`）后的引号包裹载荷剥一层递归。
 */
const NESTED_SHELL_WORDS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);

/** shell 名（函数定义头的名字位——bash 标识符，容常见扩展字符 `.` / `+` / `-`） */
const NAME_PATTERN = '[A-Za-z_][\\w.+-]*';

/** 函数定义头形二 / 三（`<名> () {` / `<名> () (`）：名字后紧跟括号对——头止于 `)` 之后 */
const FUNCTION_HEADER_PAIR_RE = new RegExp(`^(?:function\\s+)?(${NAME_PATTERN})\\s*\\(\\s*\\)`);

/**
 * 函数定义头的「括号对被 `)` 段界切开」形：段文本 = 名字 + 未闭合 `(`（段切分把
 * `()` 的闭括号当段界吃掉——`f() { …` 的首段恰是 `f(`）。整段即定义头，无命令可判；
 * 名字位是成员词时（`sudo() { …`）借此不作命令判。
 */
const FUNCTION_HEADER_OPEN_RE = new RegExp(`^(?:function\\s+)?(${NAME_PATTERN})\\s*\\(\\s*$`);

/** 函数定义头形四 / 五（`function <名> {` / `function <名> ( … )`——括号可省） */
const FUNCTION_KEYWORD_RE = new RegExp(`^function\\s+(${NAME_PATTERN})`);

/**
 * 函数定义头匹配（文本层——分词会吞掉括号，词法层看不到 `()`）。五形（04 §9 L350
 * 主控补充注 (o) 与 S2 收尾补充注 ②）：
 *  ① `function <名> () {`  ② `<名> () {`  ③ `<名> () (`  ④ `function <名> {`  ⑤ `function <名> ( … )`
 * @returns 定义头在 body 内的结束位置（其后为体）；非定义头 = undefined
 */
function matchFunctionHeader(body: string): number | undefined {
  const pair = FUNCTION_HEADER_PAIR_RE.exec(body);
  if (pair !== null) return pair[0].length; // 形①②③：括号对完整（段未经 `)` 切开的面——腿一 cd 漂移面）
  if (FUNCTION_HEADER_OPEN_RE.test(body)) return body.length; // 括号对被 `)` 段界切开：整段即头
  const keyword = FUNCTION_KEYWORD_RE.exec(body);
  if (keyword !== null) {
    // 形④⑤：`function <名>` 之后须是复合命令起点（`{` / `(`）或段尾——否则不是定义头
    const tail = body.slice(keyword[0].length).replace(/^[ \t]+/, '');
    if (tail === '' || tail[0] === '{' || tail[0] === '(') return keyword[0].length;
  }
  return undefined;
}

/** 前缀规范化剖面选项 */
export interface NormalizeOptions {
  /**
   * 是否剥包装词与嵌套 shell（危险命令识别剖面 = true）；false = 只剥控制流前缀词 /
   * trap / 函数定义头 / env 赋值词（腿一 / 腿三剖面——04 §9 L350 主控补充注 (q)
   * 「(a) 的前缀词剥除与 (o) 同样作用于腿一 / 腿三」；包装词与 shell 包装形不在 (q) 射程）。
   */
  readonly wrappers: boolean;
}

/**
 * 命令帧（一次段切分所对的命令文本——顶层命令串一帧，嵌套 shell / trap 的每个引号
 * 载荷各成一帧）。帧对象身份即帧标识：同帧单元才构成「相邻两段」（D7）；帧文本是
 * 整串判（fork 炸弹字面 / 重定向目标扫描）的作用域。
 */
export interface CommandFrame {
  /** 帧序号（顶层 = 0；嵌套载荷按遇序递增） */
  readonly id: number;
  /** 帧的命令文本全貌（顶层 = 命令串；嵌套 = 载荷文本） */
  readonly text: string;
}

/** 命令单元（前缀剥除后的一个可判命令位） */
export interface CommandUnit {
  /** 单元词位的位置基准文本（嵌套载荷的单元以载荷文本为基准） */
  readonly text: string;
  /** 前缀剥除后的词位（首词 = 命令词） */
  readonly lexemes: readonly Lexeme[];
  /** 开出本单元所在段的段界算子（首段 undefined；嵌套载荷内的单元以载荷内段界计） */
  readonly leadingOperator: SegmentOperator | undefined;
  /** 所属命令帧（同帧单元相邻判；帧文本是整串判的作用域） */
  readonly frame: CommandFrame;
}

/** 前缀规范化产物 */
export interface NormalizedCommand {
  /** 命令单元（源序；每段至多一个单元，嵌套载荷的单元紧随其所属段之后） */
  readonly units: readonly CommandUnit[];
  /** 前缀剥除深度超帽（fail-closed——调用方按命中处理） */
  readonly depthCapped: boolean;
}

/** 规范化过程中的可变累计态（units 累加器 + 超帽旗 + 帧序号发生器） */
interface NormalizeState {
  readonly options: NormalizeOptions;
  readonly units: CommandUnit[];
  capped: boolean;
  nextFrameId: number;
}

/** walk 的输入（一段或其余文本 + 所属帧 + 先行段界算子 + 已剥深度） */
interface WalkInput {
  readonly text: string;
  readonly operator: SegmentOperator | undefined;
  readonly frame: CommandFrame;
  readonly depth: number;
}

/**
 * 包装词旗区跳过：返回旗区之后的余文本（首个非旗词起；全旗区 = 空串）。值表见
 * WRAPPER_VALUE_FLAGS——表内旗连同值跳两词、含 `=` 自包含跳一词、表外跳一词。
 */
function textAfterWrapperFlags(wrapper: string, lex: readonly Lexeme[], from: number, body: string): string {
  const valueFlags = WRAPPER_VALUE_FLAGS[wrapper];
  let k = from;
  while (k < lex.length) {
    const w = lex[k]!.word;
    if (!w.startsWith('-')) break; // 首个非旗词 = 被包装的命令词
    k += valueFlags !== undefined && !w.includes('=') && valueFlags.has(w) ? 2 : 1;
  }
  return k < lex.length ? body.slice(lex[k]!.start) : '';
}

/**
 * 嵌套 shell 载荷提取（(c)：`-c` 及含 `c` 的短簇）。载荷 = 含 `c` 的旗标词的
 * **紧随词**（bash 的 `-c` 取下一实参为命令串）；簇后同词附着形（`-c'…'`）取词内
 * 簇后余部。簇末位 `o` 是取值旗（`-o pipefail` / `-euo pipefail`——bash / sh / zsh /
 * ksh 同律：选项名是其次词），连同其值跳过，否则最常见写法 `bash -euo pipefail -c
 * '…'` 的 `-c` 会被选项名 `pipefail` 挡在旗区之外（落码批自定——落码必须知道的
 * shell 事实，不越规范定义的包装形半步）。载荷须为引号包裹的字面串（词首引号态）
 * ——未引号（`bash -c rm -rf x`）与无 `c` 旗（`bash script.sh`）都非嵌套 shell 包装
 * 形，返回 undefined（按原词判）。
 */
function nestedShellPayload(body: string, lex: readonly Lexeme[], from: number): string | undefined {
  for (let k = from + 1; k < lex.length; k++) {
    const w = lex[k]!;
    const raw = body.slice(w.start, w.end);
    if (!raw.startsWith('-')) break; // 首个非旗词先于任何 c 旗——非 -c 包装形
    if (raw === '--') break; // 选项终结符：其后的 `-c` 不是选项
    if (raw.startsWith('--')) continue; // 长旗（含 `=` 自包含）
    const cluster = /^-([A-Za-z]+)/.exec(raw)?.[1] ?? '';
    if (!cluster.includes('c')) {
      if (cluster.endsWith('o')) k++; // -o 取值：次词是选项名
      continue;
    }
    const attached = raw.slice(1 + cluster.length);
    if (attached.startsWith("'") || attached.startsWith('"')) return w.word.slice(1 + cluster.length); // 附着形
    const next = lex[k + 1];
    return next !== undefined && next.quote !== 'none' ? next.word : undefined;
  }
  return undefined;
}

/**
 * trap 载荷剥层（04 §9 L350 主控补充注 (a)「`trap` 入包装词表——首参为单引号 /
 * 双引号包裹的字面载荷时剥层递归判」）：跳过旗标词（`--` / `-l` / `-p`）后取首
 * 参——引号包裹的字面载荷自成命令文本递归规范化（载荷可含段界：`trap 'a; b' EXIT`）；
 * 未引号的首参是单词载荷（`trap reboot EXIT`——动作即命令词 `reboot`），余词按命令
 * 单元续判；无首参（`trap -l`）无事。
 */
function walkTrap(body: string, lex: readonly Lexeme[], from: number, input: WalkInput, state: NormalizeState): void {
  let k = from + 1;
  while (k < lex.length && lex[k]!.word.startsWith('-')) k++;
  const action = lex[k];
  if (action === undefined) return;
  if (action.quote !== 'none') {
    normalizeInto(action.word, input.depth + 1, state);
    return;
  }
  walk({ ...input, text: body.slice(action.start), depth: input.depth + 1 }, state);
}

/** 再剥一层：同帧同算子、深度 +1（前缀词 / 定义头 / 包装词剥除后的余文本） */
const deeper = (input: WalkInput, text: string): WalkInput => ({ ...input, text, depth: input.depth + 1 });

/**
 * 段内前缀剥除（对一段的文本递归剥前缀词，直至命令词；产出至多一个单元——嵌套
 * shell 载荷经 normalizeInto 另出单元）。剥除序：函数定义头（文本层）→ env 赋值词
 * （每层都剥）→ 控制流前缀词 / trap →（wrappers 剖面）包装词 / 嵌套 shell。每剥一层
 * 计一深，超 MAX_PREFIX_DEPTH 置超帽旗（fail-closed）。
 */
function walk(input: WalkInput, state: NormalizeState): void {
  if (input.depth > MAX_PREFIX_DEPTH) {
    state.capped = true; // 超帽即命中——调用方按命中处理
    return;
  }
  const { operator, frame } = input;
  const body = input.text.replace(/^[ \t]+/, '');
  if (body === '') return;
  const headerEnd = matchFunctionHeader(body);
  if (headerEnd !== undefined) {
    walk(deeper(input, body.slice(headerEnd)), state); // 定义头之后 = 函数体
    return;
  }
  const lex = tokenizeLexemesAt(body);
  let i = 0;
  while (i < lex.length && isEnvAssignmentWord(lex[i]!.word)) i++; // env 赋值词每层都剥（不计深）
  const head = lex[i];
  if (head === undefined) return; // 空段 / 纯赋值段
  if (CONTROL_FLOW_PREFIX_WORDS.has(head.word)) {
    walk(deeper(input, body.slice(head.end)), state);
    return;
  }
  if (head.word === 'trap') {
    walkTrap(body, lex, i, input, state);
    return;
  }
  if (state.options.wrappers) {
    const base = basenameOf(head.word); // 包装词 / 嵌套 shell 词按 basename 判（`/usr/bin/time` / `/bin/bash` 同形）
    if (WRAPPER_WORDS.has(base)) {
      walk(deeper(input, textAfterWrapperFlags(base, lex, i + 1, body)), state);
      return;
    }
    if (NESTED_SHELL_WORDS.has(base)) {
      const payload = nestedShellPayload(body, lex, i);
      if (payload !== undefined) {
        normalizeInto(payload, input.depth + 1, state); // 载荷自成命令文本（新帧）——每遇一次剥一层
        return;
      }
    }
  }
  state.units.push({ text: body, lexemes: lex.slice(i), leadingOperator: operator, frame });
}

/** 命令词 basename（`/` 与 `\` 分隔取末段——与腿三 / 腿二的词干判同律） */
export function basenameOf(word: string): string {
  return word.split(/[\\/]/).pop() ?? word;
}

/** 命令文本 → 新帧 → 段 → 逐段前缀剥除（嵌套载荷递归入口；深度 depth = 当前已剥层数） */
function normalizeInto(command: string, depth: number, state: NormalizeState): void {
  if (depth > MAX_PREFIX_DEPTH) {
    state.capped = true;
    return;
  }
  const frame: CommandFrame = { id: state.nextFrameId++, text: command };
  for (const segment of segmentScan(command).segments) {
    walk({ text: segment.text, operator: segment.operator, frame, depth }, state);
  }
}

/**
 * 单段文本的前缀规范化（不经段切分——腿一的 cd 漂移回看面用：重定向扫描器有
 * 自己的段界循环，`)` 不是其段界，函数定义头的括号对在段文本内完整）。
 */
export function normalizeSegmentText(text: string, options: NormalizeOptions): NormalizedCommand {
  const state: NormalizeState = { options, units: [], capped: false, nextFrameId: 1 };
  walk({ text, operator: undefined, frame: { id: 0, text }, depth: 0 }, state);
  return { units: state.units, depthCapped: state.capped };
}

/**
 * 命令串的前缀规范化件（04 §9 L350 本日批注 ② 包装词递归 + 主控补充注 (a)(c)(d)(o)(q)
 * 与 S2 收尾补充注）：引号感知段切分后逐段剥前缀——控制流前缀词（`if` / `elif` /
 * `then` / `else` / `while` / `until` / `do` / `{` / `!`）、`trap` 引号载荷、函数定义头
 * 五形、env 赋值词；危险命令识别剖面（wrappers: true）另剥包装词（取值旗表）与
 * 嵌套 shell 引号载荷（每遇一次剥一层）。产物 = 命令单元序列（供十员逐词判 /
 * 腿一腿三词干判）+ 深度超帽旗（超帽即命中）。
 *
 * v1 诚实边界（不产出可判单元——调用方自然不命中）：命令词来自展开（`$cmd`）——
 * 展开词就是首词、与成员词不等；heredoc 体不识别（体内各行照常成段）；命令替换体
 * 不入（未加引号 `(` 不是段界，`$(…` 与前文同段）。
 */
export function normalizeCommand(command: string, options: NormalizeOptions): NormalizedCommand {
  const state: NormalizeState = { options, units: [], capped: false, nextFrameId: 0 };
  normalizeInto(command, 0, state);
  return { units: state.units, depthCapped: state.capped };
}
