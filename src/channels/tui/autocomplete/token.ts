/**
 * token 判据件（07 §4.1 引擎节件 6（组件与呈现装配件） 补全段）：光标 token 提取（引号感知）、
 * 行首 token 区间与 R49 `$` 技能提及五分支仲裁（dollarQueryKind / isCommonEnvVar）。
 *
 * 引号感知：token 边界 = 最近的**未引用空白**——从行首正向扫描推进引号
 * 开闭态（引号内空白不断 token——@"my file" 形整段为一个 token）；引号
 * 字符本身属 token（代换区间含引号）。
 */

/** 光标 token（行内 UTF-16 区间 + 原文） */
export interface CursorToken {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** 提及名称允许字符（R49——对标 codex is_mention_name_char：[A-Za-z0-9_-]） */
const MENTION_NAME_CHAR_RE = /^[A-Za-z0-9_-]$/;

/** 常见环境变量名白名单（R49——对标 codex mention_codec.rs:306-322 is_common_env_var） */
const COMMON_ENV_VARS: ReadonlySet<string> = new Set([
  'PATH',
  'HOME',
  'USER',
  'SHELL',
  'PWD',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'TERM',
  'XDG_CONFIG_HOME',
]);

/** 判断单字符是否为提及名字符（[A-Za-z0-9_-]） */
export function isMentionNameChar(ch: string): boolean {
  return MENTION_NAME_CHAR_RE.test(ch);
}

/** 判断名称是否属于常见环境变量名（大小写不敏感——调用方自行把关是否含小写） */
export function isCommonEnvVar(name: string): boolean {
  return COMMON_ENV_VARS.has(name.toUpperCase());
}

/**
 * `$` 技能提及查询五分支仲裁结果（R49——对标 codex
 * tui/src/bottom_pane/chat_composer/completion_target.rs:312-354 DollarQueryKind）：
 * - completable：可补（空查询、普通技能名、小写 `$home`、`plugin:skill` 冒号限定）；
 * - shell-variable：全大写常见环境变量（`$HOME` / `$PATH` 等）——不弹；
 * - definite-shell-parameter：全数字或精确 `-`/`_`（`$1` / `$-` / `$_`）——不弹；
 * - ambiguous-shell-parameter：数字或 `-` 起头含非数字（`$1a` / `-x`）——仅有候选时弹；
 * - invalid：含非法字符或闭合 `$`（如行内数学 `$x$`、`$a+b`）——不弹。
 */
export type DollarQueryKind =
  'completable' | 'shell-variable' | 'definite-shell-parameter' | 'ambiguous-shell-parameter' | 'invalid';

/**
 * `$` 技能提及查询仲裁（R49）：严格对齐 codex `dollar_query_kind`，并对 token 内
 * 含非 `[A-Za-z0-9_-:]` 尾字符（如行内数学 `$x$` 的闭合 `$`）判 `'invalid'` 防与 R07 互吃。
 */
export function dollarQueryKind(query: string): DollarQueryKind {
  if (query === '') return 'completable';
  let nameEnd = 0;
  while (nameEnd < query.length) {
    const ch = query[nameEnd]!;
    if (isMentionNameChar(ch) || ch === ':') nameEnd++;
    else break;
  }
  // 零名称字符或 token 内夹杂非名称字符（如行内数学闭合 `$`、运算符 `+`）均判非法
  if (nameEnd === 0 || nameEnd !== query.length) return 'invalid';
  const name = query;
  const isShellVar = !/[a-z]/.test(name) && isCommonEnvVar(name);
  if (isShellVar) return 'shell-variable';
  const isNumericParam = /^[0-9]+$/.test(name);
  if (isNumericParam || name === '-' || name === '_') return 'definite-shell-parameter';
  const first = name[0]!;
  if (first === '-' || (first >= '0' && first <= '9')) return 'ambiguous-shell-parameter';
  return 'completable';
}

/**
 * 邻接 sigil 仲裁（R49——`@` 与 `$` 邻接取起点更靠右者）：
 * 给定光标 token，解析其末尾有效触发前缀（`'@' | '$'`）、子区间起点与去前缀 query。
 * - `token.text` 不以 `@` 或 `$` 起头 → null（防把 `foo@bar` 邮箱或中间 `$` 误判）；
 * - 连续前导 `@`/`$` 串（如 `@$a`、`$@a`、`@$`、`$@`）取最靠右的 sigil 及其后段。
 */
export function resolveLeadingSigil(
  token: CursorToken,
): { readonly sigil: '@' | '$'; readonly start: number; readonly query: string } | null {
  const first = token.text[0];
  if (first !== '@' && first !== '$') return null;
  // 扫连续前导 sigil（支持 `@$a` / `$@a` / `@@a` 等邻接形——取最靠右者）
  let idx = 0;
  while (idx + 1 < token.text.length && (token.text[idx + 1] === '@' || token.text[idx + 1] === '$')) {
    idx++;
  }
  const sigil = token.text[idx] as '@' | '$';
  return { sigil, start: token.start + idx, query: token.text.slice(idx + 1) };
}

/** 光标前 token 提取（col === 0 或紧邻空白 → null） */
export function tokenAtCursor(line: string, col: number): CursorToken | null {
  if (col <= 0 || col > line.length) return null;
  // 正向扫描（引号态须从行首推进——反向扫遇空白先于遇引号头，无法判定
  // 该空白是否被右侧引号包住）
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i < col; i++) {
    const ch = line[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null; // 引号闭
      continue; // 引号内字符（含空白）不断 token
    }
    if (ch === '"' || ch === "'") {
      quote = ch; // 引号开
      continue;
    }
    if (ch === ' ' || ch === '\t') start = i + 1; // 未引用空白——token 边界
  }
  const text = line.slice(start, col);
  if (text === '') return null; // 紧邻空白——无 token
  return { start, end: col, text };
}

/** 行首 token 区间（引号感知；空白行 / 空串 → null） */
export function firstTokenRange(line: string): { start: number; end: number } | null {
  if (line === '') return null;
  let start = 0;
  // 跳过行首空白（首 token 起点后移）
  while (start < line.length && (line[start] === ' ' || line[start] === '\t')) start++;
  if (start >= line.length) return null; // 全空白行
  // 扫到未引用空白为终（与 tokenAtCursor 同边界判据）
  let end = start;
  let quote: string | null = null;
  for (let i = start; i < line.length; i++) {
    const ch = line[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
      end = i + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      end = i + 1;
      continue;
    }
    if (ch === ' ' || ch === '\t') break;
    end = i + 1;
  }
  return { start, end };
}
