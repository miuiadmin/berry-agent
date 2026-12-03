/**
 * 命令面注册表与分发（03 §2.2 registerCommand 签名定形 + §2.7 冲突律；
 * 2026-09-06 channels 纵切批）。
 *
 * 两律：①后写胜出——命令名是可换实现位（用户插件覆盖 core: 同名命令 =
 * 显式换装正道），撞名不拒、胜出即生效；②词法违例拒——命令名主段连字符式
 * + 可选冒号子段，非法名拒绝注册（CHANNEL_COMMAND_INVALID——与
 * AGENT_ROLE_INVALID 同构：撞名不拒、格式拒）。
 *
 * 2026-12-02 TUI 对标 Codex 批 Wave 1（03 §2.2 registerCommand 条 R27 批注）：
 * register 增第四位 `options`（aliases / hidden / availableDuringTask——三位皆
 * 可选有缺省，前三位不动、既有调用零破坏）。别名是同一 handler 的第二查找键
 * （词法与执法同主名；撞名不拒后写胜出——别名键与主名键同属可换实现位）；
 * hidden / availableDuringTask 注册面只承载位（执法位分立：hidden 的过滤位在
 * 命令册类消费面，availableDuringTask 的执法位在 TUI 提交路由——本件不执法）。
 * 另出 `parseSlashCommandName`（03 §2.2 命令面分发语义条 R06 批注）：词法外
 * 的命令名解析——只服务「未知命令判定」的命名面，词法正则仍只约束注册面。
 */

import { BaseError } from '../contracts/index.js';
export { parseCommandArgs } from '../contracts/index.js';
export type { CommandArgSpec, CommandArgsParse, CommandArgsRejectKind, ParsedCommandArgs } from '../contracts/index.js';
import type { Disposer } from '../context/index.js';
import type { CommandArgs, CommandHandler, CommandRegisterOptions, CommandSpec } from './types.js';

/** 命令名词法（03 §2.2 定形：^[a-z][a-z0-9-]*(:[a-z0-9-]+)?$——/memory-export 与 /skill:name 实况同形） */
const COMMAND_NAME_RE = /^[a-z][a-z0-9-]*(?::[a-z0-9-]+)?$/;

/** 注册条目内部形（token 用于 disposer 防误注：被后写覆盖的旧 disposer 是 no-op） */
interface RegistryEntry extends CommandSpec {
  /** 三新位在 register 入册时即物化（读面免判 undefined——见 toSpec） */
  readonly aliases: readonly string[];
  readonly hidden: boolean;
  readonly availableDuringTask: boolean;
  readonly token: object;
}

/**
 * 内部条目 → 公开读面（剥 token；三新位在 register 已物化缺省——此处只做
 * 形变，别名数组出副本防消费方改写注册表内部态）。
 */
function toSpec(entry: RegistryEntry): CommandSpec {
  const { token: _token, ...spec } = entry;
  return { ...spec, aliases: [...entry.aliases] };
}

/** 词法执法单点（主名与别名同律——违例抛 CHANNEL_COMMAND_INVALID） */
function assertCommandName(name: string, role: string): void {
  if (!COMMAND_NAME_RE.test(name)) {
    throw new BaseError(
      'CHANNEL_COMMAND_INVALID',
      `命令${role}格式不对：${JSON.stringify(name)}（主段连字符式 + 可选冒号子段，小写）`,
    );
  }
}

/**
 * 命令名解析（03 §2.2 R06 批注——未知命令判定的命名面）：行首 `/` 起手的稿
 * 即命令尝试，首个空白前的整段是命令名；**词法外**（大小写等词法违例名照样
 * 解析出名字——注册面词法不约束未知命令判定）。
 *
 * 不作命令的形返 null（对标 codex tui/src/bottom_pane/prompt_args.rs:7-25
 * parse_slash_name + chat_composer/slash_input.rs:82-87 validate_submission）：
 * 非 `/` 起手（含行首空白起手）、裸 `/`（空名）、命令名含 `/`（路径起手，如
 * `/usr/bin/env FOO=1 cmd`）。多行稿取首行首段（换行属空白）。
 */
export function parseSlashCommandName(line: string): { name: string } | null {
  if (!line.startsWith('/')) return null;
  const rest = line.slice(1);
  const sep = rest.search(/\s/);
  const name = sep === -1 ? rest : rest.slice(0, sep);
  if (name === '' || name.includes('/')) return null;
  return { name };
}

/**
 * 命令面注册表。注册即生效（03 §2.1——下一次消费点重取，不待重启）；
 * 全部方法同步（注册/查询/解析零 I/O，分发是唯一异步面）。
 */
export class CommandRegistry {
  /**
   * 键表（主名键 + 别名键同表——别名键指向同一条目：分发随主名条目、后写
   * 胜出对两族键同律）。list 只列主名键（键 === 条目主名）——别名不进命令册
   * 类消费面。
   */
  private readonly commands = new Map<string, RegistryEntry>();
  /** 注册代币发生器（每注册一枚新 token——disposer 校验「自己仍是现任」用） */
  private tokenSeed = 0;

  /**
   * 注册命令（后写胜出）。词法违例抛 CHANNEL_COMMAND_INVALID（主名与别名
   * 同律——先全量执法再入册，违例整笔不留）；撞名静默覆盖（03 §2.7：胜出
   * 即生效无拒码）。
   *
   * @param options 第四位（R27 批注三新位，皆可选有缺省）：aliases 第二查找
   *   键集 / hidden 隐藏位 / availableDuringTask 任务门位——缺省 = 现行行为
   * @returns disposer——注销该命令（主名键与仍是本条的别名键一并摘）；已被
   *   后写覆盖的键 no-op（不误注接任者）
   */
  register(name: string, handler: CommandHandler, description?: string, options?: CommandRegisterOptions): Disposer {
    // 全量词法执法先于入册（原子性：别名违例时主名亦不留——半笔注册会造
    // 「主名在册而别名缺席」的裂开态）
    assertCommandName(name, '名');
    const aliases = [...new Set(options?.aliases ?? [])];
    for (const alias of aliases) assertCommandName(alias, '别名');
    const token = { seed: this.tokenSeed++ };
    const entry: RegistryEntry = {
      name,
      handler,
      description,
      aliases,
      hidden: options?.hidden === true,
      availableDuringTask: options?.availableDuringTask !== false,
      token,
    };
    // 主名键 + 别名键同表（同条目同 token——后写胜出按键独立：某键被接任
    // 时其余键不受影响，disposer 按键判「仍是本条」）
    this.commands.set(name, entry);
    for (const alias of aliases) this.commands.set(alias, entry);
    const keys = [name, ...aliases];
    return () => {
      // 只有现任可注（token 相等 = 未被后写覆盖）——后写的接任者不因旧 disposer 被误注
      for (const key of keys) {
        const current = this.commands.get(key);
        if (current !== undefined && current.token === token) {
          this.commands.delete(key);
        }
      }
    };
  }

  /** 命令清单（/help 与补全面的消费面——注册序；只列主名键，别名不进） */
  list(): readonly CommandSpec[] {
    const out: CommandSpec[] = [];
    for (const [key, entry] of this.commands) {
      if (key !== entry.name) continue; // 别名键跳过
      out.push(toSpec(entry));
    }
    return out;
  }

  /**
   * 按名查询（分发前置——后写胜出者即现任；别名可中：返主名条目）。读面恒
   * 物化三新位缺省值（消费方免判 undefined）。
   */
  get(name: string): CommandSpec | undefined {
    const entry = this.commands.get(name);
    return entry === undefined ? undefined : toSpec(entry);
  }

  /** 按名在册判（主名或别名可中——TUI 提交路由的未识别命令判据位） */
  has(name: string): boolean {
    return this.commands.has(name);
  }

  /**
   * 解析输入行（同步纯函数面）：`/name rest...` → { name, args }；
   * 非 `/` 开头或名字不合注册面词法返回 null（普通消息路——去哪归驱动侧/
   * conversation 裁决，命令面只报「不是命令」）。注意：本面受词法约束（注册
   * 面词法），「未知命令判定」须走 parseSlashCommandName（词法外）+ has。
   */
  parse(input: string): { name: string; args: CommandArgs } | null {
    if (!input.startsWith('/')) return null;
    // 首空白分割命令名与实参原文（命令名自身无空白——词法保证）
    const rest = input.slice(1);
    const sep = rest.search(/\s/);
    const name = sep === -1 ? rest : rest.slice(0, sep);
    const raw = sep === -1 ? '' : rest.slice(sep + 1).trim();
    if (!COMMAND_NAME_RE.test(name)) return null;
    return { name, args: { raw, argv: tokenize(raw) } };
  }

  /**
   * 分发输入行：命中注册命令 → 执行 handler 返回 true；未命中（非命令形或
   * 名不在册——含别名未命中）返回 false——「未注册的 /词 怎么处置」按通道
   * 分立（03 §2.2 命令面分发语义条 R06 批注：TUI 通道未命中不再兜底送模型，
   * 改由 TUI 提交路由即时提示并还原草稿；CLI / webui / SDK 面各归其面）。
   * 别名命中随主名条目分发（同一 handler——别名是第二查找键）。
   *
   * sessionId 位（ix-2 新建）：发起会话透传进 CommandArgs（CLI 面缺席）——
   * 插件命令 handler 可显式携带（ctx.ui opts.sessionId 透传），ambient 自动
   * 锚另由 host 侧 ALS 承载（两轨并行——显式位是插件可见面、ALS 是零自觉面）。
   */
  async dispatch(input: string, sessionId?: string): Promise<boolean> {
    const parsed = this.parse(input);
    if (parsed === null) return false;
    const spec = this.commands.get(parsed.name);
    if (spec === undefined) return false;
    await spec.handler(sessionId !== undefined ? { ...parsed.args, sessionId } : parsed.args);
    return true;
  }
}

/**
 * 引号感知词切分（03 §2.2 定形：shell 词法的最小实现——不进 glob/变量展开）。
 * 规则：裸词按空白切；'单引号' 保字面（内部再无转义）；"双引号" 保内部空格；
 * 引号未闭合按行尾收口（宽容收场——终端输入无第二行可续）。
 */
export function tokenize(raw: string): string[] {
  const out: string[] = [];
  let current = '';
  let hasCurrent = false;
  let quote: '"' | "'" | null = null;

  for (const ch of raw) {
    if (quote !== null) {
      if (ch === quote) {
        quote = null; // 引号闭合——段继续累积（拼接态 "ab'cd ef'" 保空格）
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasCurrent = true; // 空引号段 '' 也是一段（与裸词不同——显式空串）
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (hasCurrent) {
        out.push(current);
        current = '';
        hasCurrent = false;
      }
      continue;
    }
    current += ch;
    hasCurrent = true;
  }
  // 行尾：未闭合引号宽容收口（current 原样成段）；尾段在
  if (hasCurrent) out.push(current);
  return out;
}
