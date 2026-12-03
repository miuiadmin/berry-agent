/**
 * 通道命令共享参数分词器（03 §2.2 命令面 R68 批注——2026-12-03 TUI 对标
 * Codex 批 3a 规范先行）：`parseCommandArgs(argv, { value, switches, booleans })`
 * ——带旗标的通道命令一律经本件、不各自手写。
 *
 * 居 contracts 的理由（一事实一归属 + DAG 可达律）：六处既有带旗标命令横跨
 * 三席——host（/export、/permissions）、goal（/goal --budget）、scheduler
 * （/tick --cwd）、credentials（/credentials --namespace）——后三席的依赖列
 * 无 channels 边，分词器若居 channels 则「一律经此件」对插件域命令结构性不可
 * 达；本件零依赖纯函数，居 L0 公共契约即零新边（durations / tool-face /
 * ccr-marker 同律）。插件命令（ctx.channels.registerCommand 的 handler）经虚拟
 * 主键 `berry-agent` 可达本件。
 *
 * 语义（对标 codex tui/src/chatwidget/slash_command_args.rs:54-152——只作
 * 注释引证，标识符零品牌词）：
 * - 取值选项（value）：`--name value` 与 `--name=value` 等值；`--name=` 空值
 *   直接按 `missing-value` 拒载、不吞下一位置参数（无 `=` 时取下一词，空串或
 *   以 `--` 起头即缺值）；
 * - 开关（switches）：不吃值，带 `=v` 拒载；
 * - 布尔选项（booleans）：`--x` 与 `--no-x` 两形、以正名归一键；带 `=v` 拒载；
 * - 裸 `--`：终结符——之后的全部词（含 `--flag` 与再一枚 `--`）按位置参数；
 * - 六类统一中文拒载：引号不闭合 / 取值缺值 / 开关或布尔带值 / 未知选项 /
 *   重复选项 / 布尔正负同给。
 *
 * 入参两形：原始串（自带严格切词——引号不闭合可判）与已切词数组
 * （`CommandArgs.argv` 形——引号类已由上游 tokenize 宽容收口，本件不再判）。
 * CLI 层 `--` 终结符解析（host/cli scanFlags）与本件分立不合并——双面分立随
 * 既有 --namespace 先例。channels 的 `tokenize`（03 §2.2「引号未闭合按行尾
 * 宽容收场」）是另一份成文契约：引号规则同形、闭合律相反，两者有意分立——
 * 宽容形服务「非命令即普通消息」的缺省路由，严格形服务命令旗标面。
 */

/** 选项声明集（名不带 `--` 前缀——带前缀写法同收；三集互斥由调用方保证） */
export interface CommandArgSpec {
  /** 取值选项名集（`--name value` / `--name=value`） */
  readonly value?: readonly string[];
  /** 开关选项名集（不吃值） */
  readonly switches?: readonly string[];
  /** 布尔选项名集（正名；`--no-<名>` 取反） */
  readonly booleans?: readonly string[];
}

/** 解析产物：位置参数 + 三类选项账（键 = 不带 `--` 的名） */
export interface ParsedCommandArgs {
  /** 位置参数（含裸 `--` 之后的全部词——终结符自身不入） */
  readonly positionals: readonly string[];
  /** 取值选项账（名 → 值） */
  readonly values: Readonly<Record<string, string>>;
  /** 在场的开关选项名集 */
  readonly switches: ReadonlySet<string>;
  /** 布尔选项账（正名 → true/false） */
  readonly booleans: Readonly<Record<string, boolean>>;
}

/** 六类拒载闭集（调用方按类分诊；文案随 message 一并给出） */
export type CommandArgsRejectKind =
  /** ① 引号不闭合（仅原始串入参形可达） */
  | 'unclosed-quote'
  /** ② 取值选项缺值 */
  | 'missing-value'
  /** ③ 开关或布尔选项带了 `=值` */
  | 'unexpected-value'
  /** ④ 未声明的选项 */
  | 'unknown-option'
  /** ⑤ 同一选项给了不止一次 */
  | 'duplicate-option'
  /** ⑥ 布尔选项正负同给 */
  | 'conflicting-boolean';

/**
 * 解析结算形：成功携产物，失败携类别人读文案（统一中文）+ 涉事选项名
 * （`--` 起头的原词形——missing-value / unexpected-value / unknown-option /
 * duplicate-option 四类恒携；conflicting-boolean 携正名 `--x`；unclosed-quote 缺席）
 */
export type CommandArgsParse =
  | { readonly ok: true; readonly args: ParsedCommandArgs }
  | {
      readonly ok: false;
      readonly kind: CommandArgsRejectKind;
      readonly message: string;
      readonly option?: string;
    };

/** 名归一：剥前导 `--`（schema 带前缀写法与裸名写法同收） */
function bareName(name: string): string {
  return name.startsWith('--') ? name.slice(2) : name;
}

/**
 * 严格切词（原始串入参形专用）：引号规则与 channels tokenize 同形（裸词按
 * 空白切、'单引号' 保字面、"双引号" 保内部空格、相邻段拼接、空引号段产出
 * 空串），闭合律相反——行尾仍有未闭合引号即拒载。
 * @returns 切词结果；quote 非空 = 行尾未闭合的引号字符
 */
function splitStrictly(raw: string): { readonly words: string[]; readonly quote: '"' | "'" | null } {
  const words: string[] = [];
  let current = '';
  let hasCurrent = false;
  let quote: '"' | "'" | null = null;
  for (const ch of raw) {
    if (quote !== null) {
      if (ch === quote)
        quote = null; // 闭合——段继续累积（拼接态 "ab'cd ef'" 保空格）
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasCurrent = true; // 空引号段 '' 也是一段（显式空串）
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (hasCurrent) {
        words.push(current);
        current = '';
        hasCurrent = false;
      }
      continue;
    }
    current += ch;
    hasCurrent = true;
  }
  if (hasCurrent) words.push(current);
  return { words, quote };
}

/** 名集归一为 Set（带前缀与裸名写法同收） */
function nameSet(names: readonly string[] | undefined): ReadonlySet<string> {
  return new Set((names ?? []).map(bareName));
}

/** 拒载速记（option = 涉事选项原词形） */
function reject(kind: CommandArgsRejectKind, message: string, option?: string): CommandArgsParse {
  return option === undefined ? { ok: false, kind, message } : { ok: false, kind, message, option };
}

/**
 * 通道命令参数共享分词器（R68）——契约面见文件头注。六类拒载文案统一中文、
 * 携选项名与可用选项清单（律二：给判据也给出路）。
 * @param argv 原始串（严格切词——引号不闭合拒载）或已切词数组
 * @param spec 选项声明集（缺省空集 = 只收位置参数与裸 `--`）
 */
export function parseCommandArgs(argv: readonly string[] | string, spec: CommandArgSpec = {}): CommandArgsParse {
  let words: readonly string[];
  if (typeof argv === 'string') {
    const split = splitStrictly(argv);
    if (split.quote !== null) return reject('unclosed-quote', '引号不闭合——检查命令参数里的引号是否成对');
    words = split.words;
  } else {
    words = argv;
  }
  const valueNames = nameSet(spec.value);
  const switchNames = nameSet(spec.switches);
  const booleanNames = nameSet(spec.booleans);
  const available = [
    ...[...valueNames, ...switchNames].sort().map((name) => `--${name}`),
    ...[...booleanNames].sort().map((name) => `--${name} / --no-${name}`),
  ].join('、');
  const positionals: string[] = [];
  const values: Record<string, string> = {};
  const switches = new Set<string>();
  const booleans: Record<string, boolean> = {};
  /** 已见选项账（重复判据——名归一后比对） */
  const seen = new Map<string, 'value' | 'switch' | boolean>();
  let parseOptions = true;
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (!parseOptions) {
      positionals.push(word);
      continue;
    }
    if (word === '--') {
      // 裸 -- 终结符：自身不入位置参数、其后全按位置参数（含后续再次出现的 --）
      parseOptions = false;
      continue;
    }
    if (!word.startsWith('--')) {
      positionals.push(word);
      continue;
    }
    // 选项词：拆 `=` 段
    const eq = word.indexOf('=');
    const name = eq === -1 ? word : word.slice(0, eq);
    const inline = eq === -1 ? undefined : word.slice(eq + 1);
    const bare = bareName(name);
    if (valueNames.has(bare)) {
      // 取值选项：带 `=` 段时必须非空（空 `=` 不吞后续位置参数）；无 `=` 时取下一词（空串或以 `--` 起头视为缺值）
      let value: string | undefined;
      if (inline !== undefined) {
        if (inline !== '') value = inline;
      } else {
        const next = words[i + 1];
        if (next !== undefined && next !== '' && !next.startsWith('--')) {
          value = next;
          i++;
        }
      }
      if (value === undefined) {
        return reject('missing-value', `选项 ${name} 须带值（形：${name} <值> 或 ${name}=<值>）`, name);
      }
      if (seen.has(bare)) return reject('duplicate-option', `选项 ${name} 给了不止一次（只给一次）`, name);
      seen.set(bare, 'value');
      // Object.assign 对 '__proto__' 键会改写原型——defineProperty 走数据属性定义
      Object.defineProperty(values, bare, { value, enumerable: true, configurable: true, writable: true });
      continue;
    }
    if (switchNames.has(bare)) {
      if (inline !== undefined) return reject('unexpected-value', `选项 ${name} 不吃值（去掉 = 及其后的内容）`, name);
      if (seen.has(bare)) return reject('duplicate-option', `选项 ${name} 给了不止一次（只给一次）`, name);
      seen.set(bare, 'switch');
      switches.add(bare);
      continue;
    }
    const boolTarget = booleanNames.has(bare)
      ? { key: bare, flag: true }
      : bare.startsWith('no-') && booleanNames.has(bare.slice(3))
        ? { key: bare.slice(3), flag: false }
        : null;
    if (boolTarget !== null) {
      if (inline !== undefined) return reject('unexpected-value', `选项 ${name} 不吃值（去掉 = 及其后的内容）`, name);
      const { key, flag } = boolTarget;
      const prior = seen.get(key);
      if (prior !== undefined) {
        if (prior !== 'switch' && prior !== 'value' && prior !== flag) {
          return reject('conflicting-boolean', `--${key} 与 --no-${key} 只能给其中一个`, `--${key}`);
        }
        return reject('duplicate-option', `选项 ${name} 给了不止一次（只给一次）`, name);
      }
      seen.set(key, flag);
      Object.defineProperty(booleans, key, { value: flag, enumerable: true, configurable: true, writable: true });
      continue;
    }
    return reject(
      'unknown-option',
      available === '' ? `未知选项 ${name}（本命令不收选项）` : `未知选项 ${name}（可用选项：${available}）`,
      name,
    );
  }
  return { ok: true, args: { positionals, values, switches, booleans } };
}
