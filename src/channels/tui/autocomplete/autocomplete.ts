/**
 * 三源合一补全器（07 §4.1 引擎节件 6（组件与呈现装配件））：token 判据单源 + 前缀路由。
 *
 * 路由序（@ 优先 → 命令名 → 参数段）：
 * - @ 前缀 token → mention 源（任意位置——命令参数段内也可 mention 文件）；
 * - 首逻辑行行首（列 0 起手——前导空白后的 `/` 不算）/ 前缀 token（光标在首
 *   token 内）→ 命令名源；
 * - 首行 /xxx 命令名已终结后的 token → 命令参数源（带命令名上下文）；
 * - 其余 null（普通对话文本不补——弹层不显）。
 *
 * 空态两语义（2026-10-04 空态反馈批）：源缺席 / 词位无补全语义 → null
 * （弹层不显）；源在场而条目空 → { items: [], … } 透传（弹「无匹配」
 * 空态行——打错前缀的诚实反馈）。
 *
 * 源注入面（缺省无源——装配按需接）：命令名源注入查询函数（装配接
 * CommandRegistry.list()）、命令参数源注入条目（不发明注册面——03 §2.2
 * registerCommand 签名三参数无 schema）、@ 文件段源实机行走归装配批。
 */
import { isThenable } from './async.js';
import type { AutocompleteContext, AutocompleteItems, AutocompleteOutcome, AutocompleteRoute } from './provider.js';
import { firstTokenRange, tokenAtCursor } from './token.js';

/**
 * 三源注入面（R6 批 10j——异步形协议：源可返同步数组〔快路〕或 Promise；
 * signal 取消在途。缺省无源——装配按需接）。
 *
 * R38（2026-12-02 TUI 对标 Codex 批——07 §4.1 L211 补全弹层条批注「统一提及
 * 弹层」）：`mentions` 是**装配位并流面**——文件 / 目录（FileMentionSource 现件）
 * 、技能（`$名`）、插件（`@名`）三类来源在装配根合并后经本位注入（并流与
 * 去重律归 host 装配件，本件只路由）；三源路由序 @ 优先 → 命令名 → 参数段不变。
 */
export interface AutocompleteSources {
  /** 命令名源（query = 去斜杠前缀） */
  readonly commands?: (query: string, signal: AbortSignal) => AutocompleteItems;
  /**
   * 命令参数源（command = 已终结命令名去斜杠；query = 当前参数 token 原文；
   * priorArgs = 命令名与光标 token 之间的已定参数序——深位枚举补全判据，
   * R6 批 10j 装配接线随子动词补全引入）
   */
  readonly commandArguments?: (
    command: string,
    query: string,
    priorArgs: readonly string[],
    signal: AbortSignal,
  ) => AutocompleteItems;
  /** @-mention 源（query = 去 @ 前缀；文件段实机行走归装配批） */
  readonly mentions?: (query: string, signal: AbortSignal) => AutocompleteItems;
}

/** 三源合一补全器 */
export class CombinedAutocompleteProvider {
  private readonly sources: AutocompleteSources;

  constructor(sources: AutocompleteSources = {}) {
    this.sources = sources;
  }

  /**
   * 取补全。空态两语义（2026-10-04 空态反馈批翻档——前形「源空 → null」）：
   * - 无 token / 无对应源 / 非补全语义词位 → null（弹层不显）；
   * - 源在场而条目空 → { items: [], … } 透传（弹「无匹配」空态行——打错
   *   前缀不再静默无反馈，popup measure 空条目返 1 + render 空分支即本形
   *   消费面；空态键面 enter 穿透归编辑器提交）。
   * R6 批 10j：union 形——同步源同步交付（快路）、异步源经 then 微task
   * 交付，signal 线传源侧取消在途。
   */
  getCompletions(context: AutocompleteContext, signal?: AbortSignal): AutocompleteOutcome {
    const effectiveSignal = signal ?? new AbortController().signal;
    const line = context.lines[context.cursorLine] ?? '';
    const token = tokenAtCursor(line, context.cursorCol);
    if (token === null || token.text === '') return null; // 无 token 段——不补

    // 路由一：@ 前缀（任意位置——命令参数段内也可 mention 文件）
    if (token.text.startsWith('@')) {
      const query = token.text.slice(1);
      return this.collect(this.sources.mentions?.(query, effectiveSignal), query, token.start, token.end, 'mention');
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
      return this.collect(this.sources.commands?.(query, effectiveSignal), query, token.start, token.end, 'command');
    }
    // 路由三：首 token 是已终结命令（/xxx）——光标 token 属参数段
    const firstText = line.slice(first.start, first.end);
    if (!firstText.startsWith('/')) return null; // 行首非命令——后续 token 也不补
    // 已定参数序（命令名尾与光标 token 首之间的 whitespace 劈段——深位判据）
    const priorArgs = line
      .slice(first.end, token.start)
      .split(/\s+/)
      .filter((part) => part !== '');
    return this.collect(
      this.sources.commandArguments?.(firstText.slice(1), token.text, priorArgs, effectiveSignal),
      token.text,
      token.start,
      token.end,
      'argument',
    );
  }

  /**
   * 源结果收口（union 形透传——异步源 then 收口同形）。空态两语义
   * （2026-10-04 空态反馈批翻档——前形「空源 / 空条目统一 null」）：
   * - 源缺席（undefined）→ null：词位无补全语义（装配未接源）——弹层不显；
   * - 源在场而条目空 → { items: [], … } 透传：有词位而无匹配——弹层弹
   *   「无匹配」空态行（f9995d9 measure/render 空态分支的生产供血位——
   *   修前此处归一 null 使该分支结构性不可达）。
   * query 收口注入（批 C 件 a）：三路由各自的去前缀 query 随 result 单源
   * 透出（弹层命中 bold 供数——(label, query) 现算）。
   * route 收口注入（R38）：三路由各自的命名言随 result 透出——弹层键面分职
   * 判据（command 路 Enter 补全并执行 / mention 路插入尾补分隔符）。
   */
  private collect(
    items: AutocompleteItems | undefined,
    query: string,
    replaceStart: number,
    replaceEnd: number,
    route: AutocompleteRoute,
  ): AutocompleteOutcome {
    if (items === undefined) return null;
    if (isThenable(items)) {
      return items.then((list) => ({ items: list, query, replaceStart, replaceEnd, route }));
    }
    return { items, query, replaceStart, replaceEnd, route };
  }
}
