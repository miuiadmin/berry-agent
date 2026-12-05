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

/**
 * 段内词位发射（readWord 循环附位置；算子字符段跳过——`2>&1` 形读出 2/1
 * 不影响词干判）。与 tokenizeWords 同步态单源——词序/词面一一对应（腿三
 * 以本发射的词尾位置做阈值，两走法共用词面不变式由委托关系结构保证）。
 */
export function tokenizeWordsAt(segment: string): readonly PositionedWord[] {
  const words: PositionedWord[] = [];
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
    words.push({ word, end: next });
    i = next;
  }
  return words;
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

  /** 段边界：回看刚完段是否静态 cd → 词法漂移 vcwd */
  const closeSegment = (boundaryStart: number, nextStart: number): void => {
    const seg = command.slice(segStart, boundaryStart);
    const tokens = tokenizeWords(seg);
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

/** 段切分产物（text = 段文本；expansion = 段内单引号外 $/反引号在场——腿三按段消费） */
export interface ScannedSegment {
  readonly text: string;
  readonly expansion: boolean;
}

/**
 * 段切分与静态可判定旗（腿二/腿三共用基元）。
 *
 * 引号感知切分（未引号 `;` `&&` `||` `|` `&` 换行 为段界）；同时跟踪：
 * expansion = 单引号外 `$`/反引号在场（展开不可静态判定——全局旗归腿二
 * 消费、按段旗归腿三消费：腿三的残渣判不得跨段殃及无关 git 段）；subshell =
 * 未引号 `(`/`)` 在场。重定向算子不切段（`git log > out.txt` 豁免面；
 * fd 复制形 `>&N` 的 & 一并消费——防 `2>&1` 误切段界）。
 */
export function segmentScan(command: string): {
  segments: readonly ScannedSegment[];
  expansion: boolean;
  subshell: boolean;
} {
  const segments: ScannedSegment[] = [];
  const boundaries: Array<[number, number, boolean]> = []; // 段切片 [start, end) + 段内展开旗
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
      const w = (ch === '&' || ch === '|') && command[i + 1] === ch ? 2 : 1;
      boundaries.push([segStart, i, segExpansion]);
      segExpansion = false; // 新段展开旗重置
      i += w;
      segStart = i;
      continue;
    }
    i++;
  }
  boundaries.push([segStart, n, segExpansion]);
  for (const [start, end, segExp] of boundaries) {
    segments.push({ text: command.slice(start, end), expansion: segExp });
  }
  return { segments, expansion, subshell };
}
