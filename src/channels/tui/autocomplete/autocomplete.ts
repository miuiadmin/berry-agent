/**
 * 四源合一补全器（07 §4.1 引擎节件 6 + R44 / R49 / R51 规范先行批 3a）：
 * token 判据单源 + 前缀路由（`@`/`$` 优先且邻接取靠右者 → 命令名 → 参数段）。
 *
 * 路由序：
 * - `@` / `$` 前缀 token（任意位置——邻接 `@$`/`$@` 取起点更靠右者）：
 *   - `@` → mention 源（source: 'mention'）；
 *   - `$` → 经 `dollarQueryKind` 五分支仲裁后走 skills 源（source: 'skill'；
 *     环境变量 / 全数字 / `$-` / `$_` / 非法形不弹；歧义形仅在有候选时弹）；
 * - 首逻辑行列 0 起手 `/` 前缀 token（光标在首 token 内）→ 命令名源（source: 'command'）；
 * - 首行 `/xxx` 命令名已终结后的 token → 命令参数源（source: 'command'）；
 * - 其余 null（普通对话文本不补——弹层不显）。
 *
 * 空态三语义（R51——2026-12-03 规范先行批 3a）：
 * - 源缺席 / 词位无补全语义 → null（弹层不显）；
 * - 命令名位 / `@` 位 / `$` 可补位源在场而条目空 → { items: [], … } 透传（显「无匹配」）；
 * - 参数位空集（以及 `$` 歧义形空集）→ null（关层不显假空态）。
 *
 * 等待态（R51）：`describePending` 仅解析上下文不触源——供调度器在异步源在途时
 * 先交付 `pending: true` 占位结果（弹层显「加载中…」）；参数位与 `$` 歧义形不先弹。
 */
import { isThenable } from './async.js';
import type {
  AutocompleteContext,
  AutocompleteItems,
  AutocompleteOutcome,
  AutocompleteResult,
  AutocompleteRoute,
  AutocompleteSource,
} from './provider.js';
import { dollarQueryKind, firstTokenRange, resolveLeadingSigil, tokenAtCursor } from './token.js';

/**
 * 四源注入面（R6 异步协议 + R38 并流面 + R49 第四源 skills）。
 */
export interface AutocompleteSources {
  /** 命令名源（query = 去斜杠前缀） */
  readonly commands?: (query: string, signal: AbortSignal) => AutocompleteItems;
  /**
   * 命令参数源（command = 已终结命令名去斜杠；query = 当前参数 token 原文；
   * priorArgs = 命令名与光标 token 之间的已定参数序）
   */
  readonly commandArguments?: (
    command: string,
    query: string,
    priorArgs: readonly string[],
    signal: AbortSignal,
  ) => AutocompleteItems;
  /** @-mention 源（query = 去 @ 前缀；文件/目录 + 技能 + 插件统一并流面） */
  readonly mentions?: (query: string, signal: AbortSignal) => AutocompleteItems;
  /** `$` 技能提及源（R49 第四源——query = 去 $ 前缀） */
  readonly skills?: (query: string, signal: AbortSignal) => AutocompleteItems;
}

/** 路由解析产物（getCompletions 与 describePending 共用单源——路由判据零漂移） */
interface ResolvedRoute {
  readonly route: AutocompleteRoute;
  readonly query: string;
  /** 发查 token 所在逻辑行（代换坐标的行位——context.cursorLine；弹层锚行单源） */
  readonly line: number;
  readonly replaceStart: number;
  readonly replaceEnd: number;
  /** 条目空即关层（参数段 / `$` 歧义形——R51 空态三语义） */
  readonly closeWhenEmpty: boolean;
  /** 等待态是否可弹（参数段与 `$` 歧义形在途不先弹加载行） */
  readonly pendingAllowed: boolean;
  /** 源调用（缺席 = 词位无补全语义 → null） */
  readonly fetch: ((signal: AbortSignal) => AutocompleteItems) | undefined;
}

/** 路由 → 呈现源映射（R44 三形分立单源） */
function sourceForRoute(route: AutocompleteRoute): AutocompleteSource {
  if (route === 'mention') return 'mention';
  if (route === 'skill') return 'skill';
  return 'command';
}

/** 四源合一补全器 */
export class CombinedAutocompleteProvider {
  private readonly sources: AutocompleteSources;

  constructor(sources: AutocompleteSources = {}) {
    this.sources = sources;
  }

  /** 路由解析单源（token 判据 + sigil 仲裁 + 命令段判据——不触源） */
  private resolve(context: AutocompleteContext): ResolvedRoute | null {
    const line = context.lines[context.cursorLine] ?? '';
    const token = tokenAtCursor(line, context.cursorCol);
    if (token === null || token.text === '') return null; // 无 token 段——不补

    // 路由一：`@` / `$` 前缀（任意位置——邻接 `@$`/`$@` 取起点更靠右者）
    const leading = resolveLeadingSigil(token);
    if (leading !== null) {
      if (leading.sigil === '@') {
        const source = this.sources.mentions;
        return {
          route: 'mention',
          query: leading.query,
          line: context.cursorLine,
          replaceStart: leading.start,
          replaceEnd: token.end,
          closeWhenEmpty: false,
          pendingAllowed: source !== undefined,
          fetch: source === undefined ? undefined : (signal) => source(leading.query, signal),
        };
      }
      // `$` 技能提及源（R49 五分支仲裁）：环境变量 / 全数字 / 特殊参数 / 非法形不弹
      const kind = dollarQueryKind(leading.query);
      if (kind === 'shell-variable' || kind === 'definite-shell-parameter' || kind === 'invalid') return null;
      const source = this.sources.skills;
      const ambiguous = kind === 'ambiguous-shell-parameter';
      return {
        route: 'skill',
        query: leading.query,
        line: context.cursorLine,
        replaceStart: leading.start,
        replaceEnd: token.end,
        closeWhenEmpty: ambiguous, // 歧义形仅有候选时弹
        pendingAllowed: source !== undefined && !ambiguous,
        fetch: source === undefined ? undefined : (signal) => source(leading.query, signal),
      };
    }

    // 命令段判据只在首逻辑行（多行输入的斜杠命令 = 首行起手式）
    if (context.cursorLine !== 0) return null;
    const first = firstTokenRange(line);
    if (first === null) return null; // 行首无 token（光标 token 不在行首矛盾——防御位）
    // 首 token 须起于列 0——行首空白起手的 `/` 不是命令尝试（codex slash_input.rs
    // :594-596 command_under_cursor 要求首行以 `/` 起头；与 R06「行首空白起手不视为
    // 命令」提交前门同判据——Wave 1a 冷读闸清偿：` /vi` 不再出命令弹层）
    if (first.start !== 0) return null;
    if (token.start === first.start) {
      // 路由二：光标就在首 token 内且 / 前缀——命令名段
      if (!token.text.startsWith('/')) return null; // 首 token 非命令——普通文本不补
      const query = token.text.slice(1);
      const source = this.sources.commands;
      return {
        route: 'command',
        query,
        line: context.cursorLine,
        replaceStart: token.start,
        replaceEnd: token.end,
        closeWhenEmpty: false,
        pendingAllowed: source !== undefined,
        fetch: source === undefined ? undefined : (signal) => source(query, signal),
      };
    }
    // 路由三：首 token 是已终结命令（/xxx）——光标 token 属参数段
    const firstText = line.slice(first.start, first.end);
    if (!firstText.startsWith('/')) return null; // 行首非命令——后续 token 也不补
    // 已定参数序（命令名尾与光标 token 首之间的 whitespace 劈段——深位判据）
    const priorArgs = line
      .slice(first.end, token.start)
      .split(/\s+/)
      .filter((part) => part !== '');
    const command = firstText.slice(1);
    const source = this.sources.commandArguments;
    return {
      route: 'argument',
      query: token.text,
      line: context.cursorLine,
      replaceStart: token.start,
      replaceEnd: token.end,
      closeWhenEmpty: true, // R51：参数位空集关层
      pendingAllowed: false, // 参数位空集本就关层——在途不先弹加载行
      fetch: source === undefined ? undefined : (signal) => source(command, token.text, priorArgs, signal),
    };
  }

  /**
   * 等待态占位（R51）：仅解析上下文不触源——异步源在途时调度器先交付
   * `pending: true` 结果。词位无补全语义 / 源缺席 / 参数位 / `$` 歧义形 → null。
   */
  describePending(context: AutocompleteContext): AutocompleteResult | null {
    const resolved = this.resolve(context);
    if (resolved === null || !resolved.pendingAllowed) return null;
    return {
      items: [],
      query: resolved.query,
      line: resolved.line,
      replaceStart: resolved.replaceStart,
      replaceEnd: resolved.replaceEnd,
      route: resolved.route,
      source: sourceForRoute(resolved.route),
      pending: true,
    };
  }

  /**
   * 取补全（R6 union 异步协议 + R44 source 注入 + R49 `$` 源 + R51 空态三语义）：
   * 同步源同步交付（快路）、异步源经 then 微task 交付，signal 线传源侧取消在途。
   * 发查行位 line 同收口（同步腿 / 异步腿同形——弹层锚行不因交付腿别而漂移）。
   */
  getCompletions(context: AutocompleteContext, signal?: AbortSignal): AutocompleteOutcome {
    const effectiveSignal = signal ?? new AbortController().signal;
    const resolved = this.resolve(context);
    if (resolved === null || resolved.fetch === undefined) return null;
    const items = resolved.fetch(effectiveSignal);
    const { route, query, line, replaceStart, replaceEnd, closeWhenEmpty } = resolved;
    const source = sourceForRoute(route);
    // 源结果收口（union 形透传——异步源 then 收口同形）
    if (isThenable(items)) {
      return items.then((list) =>
        closeWhenEmpty && list.length === 0
          ? null
          : { items: list, query, line, replaceStart, replaceEnd, route, source },
      );
    }
    if (closeWhenEmpty && items.length === 0) return null;
    return { items, query, line, replaceStart, replaceEnd, route, source };
  }
}
