/**
 * host/cli — CLI 解析面契约与手写 argv 解析器（07 篇 §5 命令族定名）。
 *
 * 契约先行笔（批 12a）：解析是纯函数（argv → 命令形 tagged union），分派与
 * 进程退出编舞归后续实装笔。**手写解析不引 commander**（07 §5 极简姿态——
 * 命令族小，解析器自有 ~50 行精神）。执法律五条全执法：
 * ① 未识别 `--` 词全入口用法错退 2（防旗标语义静默并进消息正文送模型）；
 * ② 裸 `--` 终结符之后的 argv 全字面（正当以 `--` 起头的消息内容保真送达）；
 * ③ 取值旗标空串占位或值域外即退 2；
 * ④ `--help`/`--version` 出现在子命令位之后不再落位置参数——解析层记录首个
 *    越位词、返回 help/version 命令形由分派层统一短路（退 0）；执法位在
 *    未识别旗标闸**之后**（本笔裁量：解析错误〔未识别/值域/互斥/位置参数〕
 *    一律先于 help/version 短路——拼错旗标时错误信息比帮助更有用）；
 * ⑤ 旗标互斥组违例退 2（组员以旗标注记为准）。
 *
 * 裁量注记（规范未明文、本笔钉位）：取值旗标的值以 `--` 起头视为占位缺失
 * （防 `--output-last-message --foo` 把旗标当文件名静默收下）；run 位置参数
 * 恰一个（多余位置参数不 join——静默拼接是另一种「语义并进正文」）；TUI 入口
 * 位置参数 0..1（R61：`berry ["<prompt>"]`，多词请加引号）；`--port` 值域 =
 * 正整数 ≤ 65535（端口物理域）。
 *
 * 短旗别名与单横线律（2026-12-05 YOLO 模式对与会话级审批策略规范先行批 Stage 1
 * ——07 §5 L807 本日批注 ② + 主控补充注 ①②③④）：
 *  - 短旗是长旗的别名：旗标规格表增短名位（`FlagSchema.short`），同一表驱动扫描器
 *    识别单横线词；贴值（`-sdanger`）与分写（`-s danger`）等价，缺值 / 空值 /
 *    值域外的判据与报文同长形（报文点名长旗）；`-s=danger` 形不认（按未识别
 *    单横线词处置——短旗取值只有贴值与分写两形）；
 *  - 执法律① 对单 `-` 起头词扩句按**全入口**读（扫描器为各命令族共用）：未识别
 *    的单横线词 = 用法错退 2（修前落成初始提示词——`berry -x` 起屏即把 `-x` 当
 *    提示词提交；以 `-` 起头的提示词内容经裸 `--` 终结符送达）；**裸 `-`（恰一
 *    横）不入本律**——run 入口的 stdin 哨兵 `berry run -`（07 §5 A1）与字面
 *    位置参数 `-` 沿旧；
 *  - TUI 入口四旗标先行（R177——`-s/--sandbox`、`-a/--approval`、`--preset`、
 *    `-m/--model`；细则见 TUI_SCHEMAS 段注与 parseCli TUI 分支）；互斥组增
 *    `-s × --preset`、`-a × --preset`（预设已含两轴——一轴一主）；`run` 入口补
 *    `-s` / `-a` 另立题。
 */
import type { CredentialsSub } from '../../plugins/credentials/index.js';
// 子命令形单源再导出（credentials/commands.ts 立形——CLI 解析与命令语义共用；
// dispatch/dispatch 表与 CredentialsCommand 族从此处取型，与 SessionsCommand 同位）
export type { CredentialsSub };
import type { DoorsSub } from './doors-cmd.js';
import type { McpManageSub } from './mcp-cmd.js';
import type { ModelsCommand } from './models-cmd.js';

export type { McpManageSub };
export type { DoorsSub };
export type { ModelsCommand };
import { scanSessionExportFlags, type SessionExportFormat } from './session-export.js';
// 两旋钮值域单源（safety 词表——TUI 四旗标的 values 域与 TuiFlags 类型位同源，闭集扩值一处改）
import { APPROVAL_POLICY_MODES, SANDBOX_MODES } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';

/* ---------------- 命令形（tagged union——分派层的消费契约） ---------------- */

/** 全局收的三旗标（--port/--no-plugins 按入口分见各命令 flags；--debug 全入口收） */
export interface TuiFlags {
  /** core:webui 一次性开面（TUI 入口收） */
  readonly port?: number;
  /** 安全模式：core: 与用户插件装载全跳过（boot 拒启自救位） */
  readonly noPlugins: boolean;
  /** 日志提级 */
  readonly debug: boolean;
  /**
   * 快速试件路径（--plugin-file <path>——03 §7 生态启动批 eco-3a）：插件目录
   * 或单文件入口两形；装载计划纯内存注入 `_quick_test` 行、零落盘退出即消
   * 失。与 --no-plugins 同给 = 安全模式优先；dump-config 互斥（诊断保真差）。
   */
  readonly pluginFile?: string;
  /** 插件旗标解析值（B4——03 §1.2：声明集内旗标的值〔受理面 = TUI 入口〕；键全命名空间、缺席未传 = 不含键） */
  readonly pluginFlags?: ReadonlyMap<string, string | boolean>;
  /** 可选初始提示词（R61——07 §4.1 L807 执法律⑥：`berry ["<prompt>"]` 位置参数 0..1；起屏种草稿并在非受保护态自动提交） */
  readonly initialPrompt?: string;
  /**
   * `-s` / `--sandbox <read-only|workspace-write|danger>`：启动沙箱档位（R177 先行
   * ——2026-12-05 YOLO 线 Stage 1；值域单源 safety SANDBOX_MODES）。经 TUI 入口透传
   * 装配根 `sandboxMode` 位（CLI 层胜者；显式启动旗标不弹 R03 确认、不写会话事件、
   * 不配对——07 L322 R177 括注既有裁决）。与 `--preset` 互斥。
   */
  readonly sandbox?: SandboxMode;
  /**
   * `-a` / `--approval <ask|on-request|auto-approve|never>`：启动审批策略档（值域单源 safety
   * APPROVAL_POLICY_MODES）。透传装配根 `approvalPolicy` 位——四层解析胜者 = 会话无
   * 策略事件时的回落值（04 §9 L317 ①）；`-s danger -a auto-approve` 即 YOLO 的全自动启动期
   * 显式达成形（2026-12-07 翻档——`-s danger -a on-request` 归「无沙箱」）。与 `--preset` 互斥。
   */
  readonly approval?: ApprovalPolicyMode;
  /** `--preset <名>`：权限预设逐次生效（RunFlags.preset 同位同语义——只动两旋钮不写盘；与 -s / -a 互斥） */
  readonly preset?: 'conservative' | 'balanced' | 'open';
  /** `-m` / `--model <模型>`：启动模型（与 BERRY_AGENT_MODEL 同位且旗标胜——透传装配根 model 位） */
  readonly model?: string;
  /**
   * 强制驻主屏原生滚动（屏幕模型 B10——07 篇 L194/L490/L807；对偶 codex `--no-alt-screen`）：
   * 显式给出即压倒 env `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT` 与 settings `fullscreenTranscript`；
   * 故意不立 `--alt-screen` 正旗（强制全屏由 settings 键或 env 承担——裁定 9）。
   */
  readonly noAltScreen?: boolean;
}

/** run 旗标族（07 §5「run 旗标族扩展」全量——批 13 SDK 通道消费） */
export interface RunFlags {
  readonly port?: number;
  readonly noPlugins: boolean;
  readonly debug: boolean;
  /** --read-only：sandboxMode read-only 单发 */
  readonly readOnly: boolean;
  /** --tick <名>：到点触发载体（读 jobs 行自跑 prompt——与 message 位置参数互斥） */
  readonly tick?: string;
  /** --background：后台道预算记账入口 */
  readonly background: boolean;
  /** --output-format：流式三档（text 缺省） */
  readonly outputFormat?: 'text' | 'json' | 'stream';
  /**
   * --answers <spec>：headless 审批预填答案（B3——07 §5 预填块）。解析后
   * 保序清单（`tool=answer` 逗号表——后条胜出在消费位 build 索引时天然兑现）；
   * tool 匹配 = 工具名全等或 `前缀*` 通配形（消费位 run-entry 执法）。
   */
  readonly answers?: readonly { readonly tool: string; readonly answer: 'approve' | 'always' | 'reject' }[];
  /** --no-delta：线面退订 message_update 增量（run/serve 共收） */
  readonly noDelta: boolean;
  /** --output-last-message：末条 assistant 文本原子写文件 */
  readonly outputLastMessage?: string;
  /** --output-schema <file>：JSON Schema 文件——收场校验末条 assistant 文本须单一 JSON 且合 schema（07 §5 落码定形注） */
  readonly outputSchema?: string;
  /** --ephemeral：零落盘单发（与续接族/--tick/--background 互斥） */
  readonly ephemeral: boolean;
  /** --max-turns：turn 数帽（到帽收场如实标 truncated） */
  readonly maxTurns?: number;
  /** --session <id>：按 id 续接（与 --continue/--fork 互斥） */
  readonly session?: string;
  /** --continue：取当前 cwd 最新会话续接（与 --session/--fork 互斥） */
  readonly continueLatest: boolean;
  /** --fork [<id>]：边界快照分叉（不带值取 cwd 最新；与 --session/--continue 互斥） */
  readonly fork?: { readonly id?: string };
  /** --preset <名>：权限预设逐次生效（04 §9 ⑥——只动两旋钮不写盘；与 --read-only 互斥：同层 mode 冲突单选） */
  readonly preset?: 'conservative' | 'balanced' | 'open';
  /** --plugin-file <path>：快速试件（TuiFlags 同位同语义——03 §7） */
  readonly pluginFile?: string;
  /** 插件旗标解析值（B4——03 §1.2：受理面 = run 入口；TuiFlags 同位同语义） */
  readonly pluginFlags?: ReadonlyMap<string, string | boolean>;
}

/** serve 旗标（--no-plugins 不透传——自动化入口；--no-delta run/serve 共收） */
export interface ServeFlags {
  readonly port?: number;
  readonly debug: boolean;
  /** 脱离控制终端后台守护（必开 HTTP 面——core:sdk 件承载） */
  readonly daemon: boolean;
  readonly noDelta: boolean;
  /** daemon 形 sdk HTTP 面 TCP 侧可选端口（缺省不开——Unix sock 即缺省接入点） */
  readonly sdkPort?: number;
  /** daemon 形 sdk HTTP 面 TCP 侧可选绑定地址（非回环值必配 BERRY_AGENT_SDK_TOKEN） */
  readonly sdkHost?: string;
}

/** dump-config 旗标（--port 收下不起监听——:memory: 同构纪律在装配层） */
export interface DumpConfigFlags {
  readonly port?: number;
  readonly noPlugins: boolean;
  readonly debug: boolean;
}

/** plugins 子命令族（03 §5.8 三面同源动词族；参数面最小钉位——config 传面随装载器批） */
export type PluginsCommand =
  | { readonly sub: 'list' }
  | {
      /** ref 单参自含源前缀（07 §5——与账本 ref 字段同词法单源：npm:<pkg>[@<ver>] | git:<url>[#<ref>] | local:<abs>） */
      readonly sub: 'install';
      readonly ref: string;
      /** --min-release-age 逐次覆盖 env 静置窗（03 §5.4；0 = 显式关窗） */
      readonly minReleaseAge?: number;
    }
  | {
      readonly sub: 'uninstall';
      readonly id: string;
      readonly confirm: boolean;
      readonly dataAction?: 'keep' | 'purge';
    }
  | { readonly sub: 'mount'; readonly id: string }
  | { readonly sub: 'unmount'; readonly id: string }
  | { readonly sub: 'toggle'; readonly id: string }
  | { readonly sub: 'update'; readonly id: string }
  | { readonly sub: 'check' };

/**
 * marketplace 子命令族（03 §9.6 市场层 CLI 面；07 §5 命令族 berry marketplace
 * 行——mp-3 装机咬合批）。install/uninstall 寻址形 = `name@marketplace`（词法
 * 与缺位拒归执行层 marketInstall/resolveMarketLedgerId——本层只执法解析律）。
 */
export type MarketplaceCommand =
  | { readonly sub: 'add'; readonly source: string }
  | { readonly sub: 'remove'; readonly name: string }
  | { readonly sub: 'list' }
  | { readonly sub: 'discover'; readonly name?: string }
  | { readonly sub: 'install'; readonly id: string }
  | {
      readonly sub: 'uninstall';
      readonly id: string;
      readonly confirm: boolean;
      readonly dataAction?: 'keep' | 'purge';
    }
  /** update [<市场名>]：手动档整源刷新（mp-4 真身——单源点名/全量逐源独立结局） */
  | { readonly sub: 'update'; readonly name?: string }
  /** upgrade [<name@marketplace>]：catalog 对拍 + 换装分派（mp-4 真身——单件 force/全量对拍） */
  | { readonly sub: 'upgrade'; readonly id?: string };

/** sessions 子命令族（07 §5——CLI 对等律射界：列表/续接/分叉/检索/改名/导出/重建/删除/导入/归档/恢复〔05 §2.5 定形注④ delete 第八动词两段式 --confirm；05 §5.1 导出/导入对偶动词面批 export --format jsonl 金样形 + import 第九动词四闸重建——两动词互为对偶：导出产物即导入合法输入，round-trip 投影等价〕。目标参形（07 §5 L563 R178）：resume／fork／rename／delete 的 `id` 位与 archive／unarchive 的 `target` 位皆收「id 或名」——解析层只执法数目，寻址分诊（UUID → 短 id 前缀 → 人面来源精确名）归执行层 resolveSessionTarget 单源；legacy `id` 字段名沿用不改〔既有消费位零动〕） */
export type SessionsCommand =
  | { readonly sub: 'list' }
  | { readonly sub: 'resume'; readonly id: string }
  | { readonly sub: 'fork'; readonly id: string }
  | { readonly sub: 'search'; readonly query: string }
  | { readonly sub: 'reindex' }
  | { readonly sub: 'rename'; readonly id: string; readonly title: string }
  /** export format 恒由解析层填（缺省 markdown——呈现形既有；jsonl = 事件级金样形） */
  | { readonly sub: 'export'; readonly id: string; readonly format: SessionExportFormat }
  | { readonly sub: 'delete'; readonly id: string; readonly confirm: boolean }
  /** import <file>：金样导入（四闸 + 种子前缀拷贝重建——执行层零装配直开库） */
  | { readonly sub: 'import'; readonly file: string }
  /**
   * archive / unarchive <id|名>（R178——05 §2.5 归档定形注 CLI 对等位，第十/十一动词；
   * 零装配直开库：archive 查活跃集、unarchive 查归档集）
   */
  | { readonly sub: 'archive'; readonly target: string }
  | { readonly sub: 'unarchive'; readonly target: string };

/**
 * 命令 tagged union（07 §5 命令族全量）。
 *
 * `dataDir`（2026-12-11 多开与指纹批——07 §5 同批注）：**全入口通用旗标**
 * `--data-dir <path>` 的解析产物。语义 = 逐次显式位，优先级高于 env
 * `BERRY_AGENT_DATA_DIR`（三层梯子：逐次旗标 > env > 缺省 `~/.berry-agent`）。
 * 修前换数据目录只能靠 env，多开（同类宿主并行）在 CLI 面不可表达——这正是
 * 「数据目录忙」后用户唯一正解走不通的根因。
 */
interface DataDirCarrier {
  /** 数据目录逐次显式位（--data-dir；缺席 = 走 env/缺省梯子） */
  readonly dataDir?: string;
}

export type CliCommand = DataDirCarrier &
  (
    | { readonly kind: 'tui'; readonly flags: TuiFlags }
    | { readonly kind: 'run'; readonly message: string; readonly stdinMessage?: true; readonly flags: RunFlags }
    | { readonly kind: 'serve'; readonly flags: ServeFlags }
    | { readonly kind: 'serve-status' }
    | { readonly kind: 'serve-stop' }
    | { readonly kind: 'mcp' }
    /** MCP 客户端管理族（07 §5 B5——list/add/remove；零装配直读写侧） */
    | { readonly kind: 'mcp-manage'; readonly manage: McpManageSub }
    /** ACP server 包装形态（07 §5 命令族·CLI/SDK 进化批 A3——除 --data-dir 外零旗标面） */
    | { readonly kind: 'acp' }
    | { readonly kind: 'dump-config'; readonly flags: DumpConfigFlags }
    | { readonly kind: 'plugins'; readonly sub: PluginsCommand }
    /** marketplace 子命令族（03 §9.6——装机编舞恒复用既有 installPlugin） */
    | { readonly kind: 'marketplace'; readonly sub: MarketplaceCommand }
    | { readonly kind: 'sessions'; readonly sub: SessionsCommand }
    /** credentials 子命令族（03 §10.9 人面命令 CLI 对等——sub 形单源 credentials/commands.ts：解析〔cli〕与语义〔件〕共用同一 tagged union） */
    | { readonly kind: 'credentials'; readonly sub: CredentialsSub }
    /** models 子命令族（2026-12-10 模型解析指路与清单发现批——04 §9 ⑥ 同批注；sub 形单源 host/models-cmd.ts：解析〔cli〕与语义〔件〕共用同一 tagged union） */
    | { readonly kind: 'models'; readonly sub: ModelsCommand }
    /** doors 子命令族（03 §4.6 / 07 §5 定名——sub 形单源 host/doors-cmd.ts：解析〔cli〕与语义〔件〕共用同一 tagged union；open/close 为合法解析形、CLI 执行层语义拒退 1） */
    | { readonly kind: 'doors'; readonly sub: DoorsSub }
    | { readonly kind: 'upgrade' }
    /** --help 短路（overreach = 首个越位词原文——分派层打帮助退 0） */
    | { readonly kind: 'help'; readonly overreach?: string }
    /** --version 短路（同上） */
    | { readonly kind: 'version'; readonly overreach?: string }
  );

/** 解析结果：用法错统一 exitCode 2（07 §5 退出码三态契约之「用法错」档） */
export type CliParseResult =
  | { readonly ok: true; readonly command: CliCommand }
  | { readonly ok: false; readonly exitCode: 2; readonly message: string };

/* ---------------- 低层旗标扫描件 ---------------- */

/** 旗标规格（表驱动） */
interface FlagSchema {
  readonly name: string;
  /**
   * 短名位（单横线别名——恰一字符；缺省无短形）。同一表驱动扫描器识别单横线词：
   * `-<short>` ≡ `--<name>`（取值形贴值 `-<short><值>` 与分写 `-<short> <值>` 同认）
   */
  readonly short?: string;
  readonly kind: 'boolean' | 'value' | 'optional-value';
  /** 值域枚举（值域外退 2——执法律③） */
  readonly values?: readonly string[];
  /** 正整数域（1 起；上界由 upTo 给） */
  readonly positiveInt?: { readonly upTo: number };
  /** 非负整数域（0 起——min-release-age 0 = 显式关窗形专用） */
  readonly nonNegativeInt?: { readonly upTo: number };
}

/** 一次扫描的产物 */
interface ScanOutcome {
  readonly booleans: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
  readonly literals: readonly string[];
  readonly overreach?: string;
  readonly error?: string;
}

/**
 * 取值旗标的值域执法（执法③——长短两形共用同一判据与报文：报文恒点名长旗名）：
 * 值域枚举外 / 非正整数 / 非负整数域外 → 返回报文；合法 → undefined。
 */
function valueDomainError(schema: FlagSchema, value: string): string | undefined {
  if (schema.values && !schema.values.includes(value)) {
    return `--${schema.name} 值域外：${value}（合法值：${schema.values.join('|')}）`;
  }
  if (schema.positiveInt) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > schema.positiveInt.upTo) {
      return `--${schema.name} 须为 1–${schema.positiveInt.upTo} 的整数（收到：${value}）`;
    }
  }
  if (schema.nonNegativeInt) {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > schema.nonNegativeInt.upTo) {
      return `--${schema.name} 须为 0–${schema.nonNegativeInt.upTo} 的整数（收到：${value}）`;
    }
  }
  return undefined;
}

/** 缺值报文（执法③——取值旗标值缺席 / 空串 / 以 `--` 起头的占位缺失裁量；长短两形同文） */
const MISSING_VALUE_ERROR = (schema: FlagSchema): string => `--${schema.name} 须带值（后面要跟一个参数，空串不算）`;

/**
 * 扫描一段 argv：旗标消费 + 裸 `--` 终结符 + 位置参数收集 + help/version 越位记录。
 *
 * - 未识别 `--` 词 → error（执法①）；**未识别的单横线词同律**（2026-12-05 YOLO 线
 *   Stage 1——07 §5 L807 主控补充注 ③：执法律① 对单 `-` 起头词扩句按全入口读，
 *   扫描器为各命令族共用；裸 `-`〔恰一横〕不入本律——run 的 stdin 哨兵沿旧）；
 * - 短旗别名：`-<short>` ≡ `--<name>`，取值形贴值（`-sv`）与分写（`-s v`）同认；
 *   贴值以 `=` 起头（`-s=danger` 形）不认——按未识别单横线词处置；
 * - 取值旗标值缺席 / 空串 / 以 `--` 起头（占位缺失裁量）/ 值域外 / 非正整数 → error（执法③）；
 * - optional-value 仅当下一词存在且不以 `--` 起头时消费（--fork 形专用）。
 */
function scanFlags(argv: readonly string[], schemas: readonly FlagSchema[]): ScanOutcome {
  const booleans = new Set<string>();
  const values = new Map<string, string>();
  const literals: string[] = [];
  let overreach: string | undefined;
  const byName = new Map(schemas.map((s) => [s.name, s]));
  // 短名索引（同表派生——短旗与长旗是同一规格的两个名字，值域 / 型 / 报文全同源）
  const byShort = new Map(schemas.filter((s) => s.short !== undefined).map((s) => [s.short!, s]));
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i] as string;
    if (tok === '--') {
      // 裸终结符：余下全字面（执法②——正当以 -- 起头的消息内容保真送达）
      literals.push(...argv.slice(i + 1));
      break;
    }
    if (tok.startsWith('-') && !tok.startsWith('--') && tok !== '-') {
      // —— 单横线词（短旗别名 / 未识别单横线律）——
      const body = tok.slice(1);
      const schema = byShort.get(body[0]!);
      // 未识别：表内无此短名、或贴值以 = 起头（-s=danger 形不认）——一律执法① 报文
      if (schema === undefined || (body.length > 1 && body[1] === '=')) {
        return { booleans, values, literals, overreach, error: `未识别旗标 ${tok}（全部旗标见 --help）` };
      }
      const name = schema.name;
      if (schema.kind === 'boolean') {
        // 布尔短旗恰 `-<short>` 一形（无贴值语义——多出字符 = 未识别词）
        if (body.length !== 1) {
          return { booleans, values, literals, overreach, error: `未识别旗标 ${tok}（全部旗标见 --help）` };
        }
        booleans.add(name);
        continue;
      }
      if (schema.kind === 'optional-value') {
        // 可选值短旗：`-f` 在场无值（空串哨兵）/ `-f<值>` 贴值——与长形 --fork 同语义
        values.set(name, body.length > 1 ? body.slice(1) : '');
        continue;
      }
      // 取值短旗：贴值（-sv）或分写（-s v——缺值判据同长形）
      let value: string;
      if (body.length > 1) {
        value = body.slice(1);
      } else {
        const next = argv[i + 1];
        if (next === undefined || next === '' || next.startsWith('--')) {
          return { booleans, values, literals, overreach, error: MISSING_VALUE_ERROR(schema) };
        }
        value = next;
        i++;
      }
      const domainError = valueDomainError(schema, value);
      if (domainError !== undefined) {
        return { booleans, values, literals, overreach, error: domainError };
      }
      values.set(name, value);
      continue;
    }
    if (tok.startsWith('--')) {
      const name = tok.slice(2);
      if (name === 'help' || name === 'version') {
        overreach ??= tok; // 记录首个越位词（执法④）
        continue;
      }
      const schema = byName.get(name);
      if (!schema) {
        return { booleans, values, literals, overreach, error: `未识别旗标 --${name}（全部旗标见 --help）` };
      }
      if (schema.kind === 'boolean') {
        booleans.add(name);
        continue;
      }
      if (schema.kind === 'optional-value') {
        // 可选值形（--fork 专用）：下一词存在且不以 `--` 起头才消费为值；否则记空串哨兵 = 在场无值
        const next = argv[i + 1];
        if (next !== undefined && next !== '' && !next.startsWith('--')) {
          values.set(name, next);
          i++;
        } else {
          values.set(name, '');
        }
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined || next === '' || next.startsWith('--')) {
        return { booleans, values, literals, overreach, error: MISSING_VALUE_ERROR(schema) };
      }
      const domainError = valueDomainError(schema, next);
      if (domainError !== undefined) {
        return { booleans, values, literals, overreach, error: domainError };
      }
      values.set(name, next);
      i++;
      continue;
    }
    // 裸 `-`（恰一横）与其余非旗标词 = 位置参数（裸 - = run 的 stdin 哨兵——不入单横线律）
    literals.push(tok);
  }
  return { booleans, values, literals, overreach };
}

/** 用法错速记（fail 形单独成型——供 expectArity 联合收窄） */
type UsageFail = { readonly ok: false; readonly exitCode: 2; readonly message: string };

/**
 * --answers 预填答案解析（B3——07 §5 预填块：`tool=answer` 逗号表；tool 词法
 * = 工具名全等或 `前缀*` 通配形〔`write*` 匹配 write/write_file 族〕；answer
 * 三值闭集 approve|always|reject；保序清单——后条胜出在消费位建索引兑现）。
 */
function parsePrefillAnswers(spec: string):
  | {
      readonly ok: true;
      readonly list: readonly { readonly tool: string; readonly answer: 'approve' | 'always' | 'reject' }[];
    }
  | UsageFail {
  const list: { tool: string; answer: 'approve' | 'always' | 'reject' }[] = [];
  for (const part of spec.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0 || eq === part.length - 1) {
      return usageFail(
        `--answers 条形须为 tool=answer（收到："${part}"——示例：--answers "bash=reject,write*=approve"）`,
      );
    }
    const tool = part.slice(0, eq);
    const answer = part.slice(eq + 1);
    if (!/^[A-Za-z0-9_-]+\*?$/.test(tool)) {
      return usageFail(`--answers 工具名格式不对："${tool}"（工具名全等或 前缀* 通配形——如 write 或 write*）`);
    }
    if (answer !== 'approve' && answer !== 'always' && answer !== 'reject') {
      return usageFail(`--answers 答案值域外：${answer}（合法：approve|always|reject）`);
    }
    list.push({ tool, answer });
  }
  if (list.length === 0) {
    return usageFail('--answers 不能为空（示例：--answers "bash=reject"）');
  }
  return { ok: true, list };
}

function usageFail(message: string): UsageFail {
  return { ok: false, exitCode: 2, message };
}

/** 位置参数计数执法（不足/超出即退 2——usage 形描述期望） */
function expectArity(literals: readonly string[], min: number, max: number, usage: string): string[] | UsageFail {
  if (literals.length < min || literals.length > max) {
    return usageFail(
      `位置参数数目不符（期望 ${min === max ? `恰 ${min}` : `${min}–${max}`}，收到 ${literals.length}）——用法：${usage}`,
    );
  }
  return literals as string[];
}

/* ---------------- 各入口旗标表（07 §5 旗标块收面逐条钉位） ---------------- */

/** 通用三旗标（--port/--no-plugins/--debug）——按入口拼装（自动化入口不透传 --no-plugins） */
const PORT_FLAG: FlagSchema = { name: 'port', kind: 'value', positiveInt: { upTo: 65535 } };
const NO_PLUGINS_FLAG: FlagSchema = { name: 'no-plugins', kind: 'boolean' };
const DEBUG_FLAG: FlagSchema = { name: 'debug', kind: 'boolean' };
/** 快速试件旗标（--plugin-file <path>——TUI/run 两入口收；dump-config 收而互斥拒） */
const PLUGIN_FILE_FLAG: FlagSchema = { name: 'plugin-file', kind: 'value' };
/** 驻主屏逃生旗标（B10——仅 TUI 主入口收；不增 --alt-screen 正旗——裁定 9） */
const NO_ALT_SCREEN_FLAG: FlagSchema = { name: 'no-alt-screen', kind: 'boolean' };

/**
 * TUI 入口会话起始旗标族先行四枚（R177——2026-12-05 YOLO 模式对与会话级审批策略规范
 * 先行批 Stage 1：07 §5 L490 / L807 本日批注——审计台账记 R177「未起」属 Wave 5
 * 排期项，四枚随本批先行；`-C` / `-i` / `--no-alt-screen`〔B10 支另批〕/ `--strict-config` /
 * `-c` 维持 Wave 5——其中 `--no-alt-screen` 已随屏幕模型 B10 第一笔落，见上方
 * NO_ALT_SCREEN_FLAG；合并 dev 后本注勘正）。短旗是长旗的别名（同表驱动——短名位）；值域单源 safety 词表。
 * `-s danger` 显式启动旗标不弹 R03 确认、不写会话事件、不配对（07 L322 R177 括注
 * 既有裁决）；`-a` 解析值经 TUI 入口透传装配根 `approvalPolicy`（四层解析胜者——
 * 会话无策略事件时的回落值）；`-s danger -a auto-approve` 即 YOLO 的全自动启动期显式达成形
 * （不立 `--yolo`）。
 */
const SANDBOX_FLAG: FlagSchema = { name: 'sandbox', short: 's', kind: 'value', values: SANDBOX_MODES };
const APPROVAL_FLAG: FlagSchema = { name: 'approval', short: 'a', kind: 'value', values: APPROVAL_POLICY_MODES };
const PRESET_FLAG: FlagSchema = { name: 'preset', kind: 'value', values: ['conservative', 'balanced', 'open'] };
const MODEL_FLAG: FlagSchema = { name: 'model', short: 'm', kind: 'value' };

const TUI_SCHEMAS: readonly FlagSchema[] = [
  PORT_FLAG,
  NO_PLUGINS_FLAG,
  DEBUG_FLAG,
  PLUGIN_FILE_FLAG,
  NO_ALT_SCREEN_FLAG,
  SANDBOX_FLAG,
  APPROVAL_FLAG,
  PRESET_FLAG,
  MODEL_FLAG,
];

const RUN_SCHEMAS: readonly FlagSchema[] = [
  PORT_FLAG,
  NO_PLUGINS_FLAG,
  DEBUG_FLAG,
  { name: 'read-only', kind: 'boolean' },
  // --tick <名>：取值形（批 20a——15a runner argv 先行定形 cli 侧跟齐；07 §5 同笔定名）
  { name: 'tick', kind: 'value' },
  { name: 'background', kind: 'boolean' },
  { name: 'output-format', kind: 'value', values: ['text', 'json', 'stream'] },
  // --answers <spec>：headless 审批预填（B3——07 §5 预填块；值域执法在 parseRun）
  { name: 'answers', kind: 'value' },
  { name: 'no-delta', kind: 'boolean' },
  { name: 'output-last-message', kind: 'value' },
  { name: 'ephemeral', kind: 'boolean' },
  { name: 'max-turns', kind: 'value', positiveInt: { upTo: 1000 } },
  { name: 'session', kind: 'value' },
  { name: 'continue', kind: 'boolean' },
  { name: 'fork', kind: 'optional-value' },
  // --output-schema <file>：取值形（2026-09-15 落码批——07 §5 落码定形注兑现：
  // JSON Schema 文件路径；文件级坏形在 run 入口执行前拦退 2，收场校验失败退 1）
  { name: 'output-schema', kind: 'value' },
  // --preset <名>：权限预设逐次形（04 §9 ⑥ ap-3——值域三档单源 safety/presets；
  // 与 --read-only 互斥在 parseRun 执法——同层 mode 冲突）
  { name: 'preset', kind: 'value', values: ['conservative', 'balanced', 'open'] },
  // --plugin-file <path>：快速试件（03 §7 生态启动批 eco-3a——TUI 同位同语义）
  PLUGIN_FILE_FLAG,
];

const SERVE_SCHEMAS: readonly FlagSchema[] = [
  PORT_FLAG,
  // 前台形收（logger 提级——serve-entry 实消费）；--daemon × --debug 互斥
  // 在 parseServe 执法（daemon 形 env-only——07 §5 2026-10-04 注）
  DEBUG_FLAG,
  { name: 'daemon', kind: 'boolean' },
  { name: 'no-delta', kind: 'boolean' },
  // daemon 形专属（07 §5 落码定名批）：TCP 侧可选两旗标——前台 stdio 形无
  // HTTP 面，传入即用法错（parseServe 互斥执法——防「收下不起」静默吞）
  { name: 'sdk-port', kind: 'value', positiveInt: { upTo: 65535 } },
  { name: 'sdk-host', kind: 'value' },
];

const DUMP_SCHEMAS: readonly FlagSchema[] = [PORT_FLAG, NO_PLUGINS_FLAG, DEBUG_FLAG, PLUGIN_FILE_FLAG];

const UNINSTALL_SCHEMAS: readonly FlagSchema[] = [
  { name: 'confirm', kind: 'boolean' },
  { name: 'data', kind: 'value', values: ['keep', 'purge'] },
];

/** install 旗标族（07 §5——--min-release-age 逐次覆盖 env 静置窗；0 = 显式关窗故走非负整数域） */
const INSTALL_SCHEMAS: readonly FlagSchema[] = [
  { name: 'min-release-age', kind: 'value', nonNegativeInt: { upTo: 10_000_000 } },
];

/**
 * 宿主全入口旗标词聚合表（B4——03 §1.2 执法②：装载期「宿主词保留」比对源。
 * 各入口 `*_SCHEMAS` 聚合派生单源——加宿主旗标即自动入册〔S-13：含同批
 * 新词 --answers 由 RUN_SCHEMAS 自动并入〕；全局位 help/version 系 scanFlags
 * 内建越位词不占 schema 位，单独并入）。
 */
export const HOST_FLAG_WORDS: readonly string[] = [
  'help',
  'version',
  // 全入口通用旗标（2026-12-11 多开与指纹批）：解析面单独提取、不在各入口
  // schema 表内——词表须显式收录，否则插件可声明同名旗标撞车而撞名判据看不见。
  'data-dir',
  ...[TUI_SCHEMAS, RUN_SCHEMAS, SERVE_SCHEMAS, DUMP_SCHEMAS, INSTALL_SCHEMAS, UNINSTALL_SCHEMAS].flatMap((schemas) =>
    schemas.map((schema) => schema.name),
  ),
];

/* ---------------- 命令解析器 ---------------- */

/** 解析 run 命令段（子命令位已消费；declared = 插件旗标声明集——B4 受理面） */
function parseRun(rest: readonly string[], declared?: DeclaredPluginFlags): CliParseResult {
  const runExtra = declaredSchemas(declared);
  const scan = scanFlags(rest, [...RUN_SCHEMAS, ...runExtra]);
  if (scan.error) {
    // B-15：--plugin-file 试件形旗标结构性不在受理集（S-14）——报文增第二句
    // 指路（分辨「词不存在」与「插件未装机/试件形不受理」）
    if (scan.values.has('plugin-file')) {
      return usageFail(
        `${scan.error}；若该旗标属 --plugin-file 试件插件声明：v1 不受理试件形旗标，先 install/mount 装机后可用`,
      );
    }
    return usageFail(scan.error);
  }
  // --tick <名> 取值形（批 20a）：与 message 位置参数互斥——到点形态提示词在行内不在
  // argv（07 §5 定名）；arity 随形态分档（--tick 在场零位置参数、缺席恰一）
  const tickName = scan.values.get('tick');
  if (tickName !== undefined && scan.literals.length > 0) {
    return usageFail('--tick 与 message 位置参数互斥（定时任务的提示词写在 jobs 配置里，不放在命令行参数中）');
  }
  const msg = tickName !== undefined ? ([] as string[]) : expectArity(scan.literals, 1, 1, 'berry run "<message>"');
  if ('exitCode' in msg) return msg;
  // `-` stdin 哨兵（07 §5 A1——CLI/SDK 进化批 2026-11-09）：message 位置参数取
  // `-` = 自 stdin 读全文作 message 体。哨兵仅在 `--` 终结符**之前**的位置参数
  // 位生效——`--` 之后的 `-` 恒字面（解析面执法律②优先：字面 `-` 的正道 =
  // `berry run -- -`，stdin 形不得击穿保真承诺）；判法 = 首个 `-` 词位于首个
  // 裸 `--` 之前（scanFlags 两形同推 literals，终结符前后须在此分辨）。读入
  // 与三拒（TTY/空串/超帽 10MiB）执法位在 run 层（07 §5 A1 笔——parse 纯函数
  // 性不破，本层只认哨兵不读流）
  const termIdx = rest.indexOf('--');
  const dashIdx = rest.indexOf('-');
  const stdinMessage =
    tickName === undefined && msg[0] === '-' && (termIdx === -1 || dashIdx < termIdx) ? true : undefined;
  // 非 tick 形空串消息拒（本笔修形）：expectArity 只数词数——shell 变量展开为
  // 空（run "$msg" 而 msg 未赋值/空）恰落一词空串照过闸，空提示词直送引擎
  // 无意义且难排查；用法错退 2（同 --sdk-port 前台拒族档）
  if (tickName === undefined && msg[0] === '') {
    return usageFail(
      'message 不能为空串（shell 变量展开为空常见于此——检查变量赋值或传字面消息）——用法：berry run "<message>"',
    );
  }
  const has = (b: string) => scan.booleans.has(b);
  // 互斥组执法（执法⑤）：--ephemeral × 续接族 + --tick/--background（续接族里 --session/--fork 是取值旗标——判在场看 values）
  if (has('ephemeral')) {
    const clash =
      scan.values.has('session') ||
      has('continue') ||
      scan.values.has('fork') ||
      tickName !== undefined ||
      has('background') ||
      scan.values.has('answers'); // B3/S-6：ephemeral 主库随进程消亡，预填审计对照「durable 可回放」结构性不成立
    if (clash) {
      return usageFail(
        '--ephemeral 与 --session/--continue/--fork/--tick/--background/--answers 互斥（临时会话不保存，无法续接、定时、转后台或预填审批审计）',
      );
    }
  }
  // 续接族三者互斥
  const resumePicks =
    (scan.values.has('session') ? 1 : 0) + (has('continue') ? 1 : 0) + (scan.values.has('fork') ? 1 : 0);
  if (resumePicks > 1) {
    return usageFail('--session / --continue / --fork 三者互斥（只能用一个）');
  }
  // --read-only × --preset 互斥（ap-3）：同为 CLI 层 sandbox 档定值位——预设
  // 档已含沙箱档位（conservative=read-only/balanced|open=workspace-write），
  // 同层冲突单选免层内优先级暗规则（04 §9 ⑥ ap-3 定形补充）
  const preset = scan.values.get('preset') as RunFlags['preset'];
  if (preset !== undefined && has('read-only')) {
    return usageFail(
      '--read-only 与 --preset 互斥（--preset 已含沙箱设置：conservative=只读，balanced/open=可写工作区）',
    );
  }
  // --answers <spec> 值域执法（B3——07 §5 预填块：tool=answer 逗号表、answer
  // 三值闭集；坏形 = 用法错退 2——执法律③同族，预填是答案侧输入形）
  const answersRaw = scan.values.get('answers');
  const answersParsed = answersRaw !== undefined ? parsePrefillAnswers(answersRaw) : undefined;
  if (answersParsed !== undefined && !answersParsed.ok) return answersParsed;
  const port = scan.values.get('port');
  const maxTurns = scan.values.get('max-turns');
  const flags: RunFlags = {
    port: port === undefined ? undefined : Number(port),
    noPlugins: has('no-plugins'),
    debug: has('debug'),
    readOnly: has('read-only'),
    tick: tickName,
    background: has('background'),
    ...(answersParsed?.ok === true ? { answers: answersParsed.list } : {}),
    outputFormat: scan.values.get('output-format') as RunFlags['outputFormat'],
    noDelta: has('no-delta'),
    outputLastMessage: scan.values.get('output-last-message'),
    outputSchema: scan.values.get('output-schema'),
    ephemeral: has('ephemeral'),
    maxTurns: maxTurns === undefined ? undefined : Number(maxTurns),
    session: scan.values.get('session'),
    continueLatest: has('continue'),
    fork: scan.values.has('fork') ? { id: scan.values.get('fork') || undefined } : undefined,
    preset,
    pluginFile: scan.values.get('plugin-file'),
    ...(pluginFlagsOf(scan, runExtra) !== undefined ? { pluginFlags: pluginFlagsOf(scan, runExtra)! } : {}),
  };
  // tick 形 message 置空串（CliCommand 契约 string 必填保持——run-entry 按
  // flags.tick 判到点形态，不消费 message 位；非 tick 形空串已在上方单判拒）；
  // stdin 哨兵形 message 位保持 `-` 占位（run-entry 按 stdinMessage 位读入覆写，
  // message 位值不消费——诊断面可见「曾以哨兵起跑」）
  const command: CliCommand = {
    kind: 'run',
    message: msg[0] ?? '',
    ...(stdinMessage !== undefined ? { stdinMessage } : {}),
    flags,
  };
  return finish(scan, command);
}

/** 解析 serve 命令段（serve status/serve stop 已在首层分派——此处仅 serve 本体） */
function parseServe(rest: readonly string[]): CliParseResult {
  const scan = scanFlags(rest, SERVE_SCHEMAS);
  if (scan.error) return usageFail(scan.error);
  const arity = expectArity(
    scan.literals,
    0,
    0,
    'berry serve [--daemon] [--port <n>] [--sdk-port <n>] [--sdk-host <host>]',
  );
  if ('exitCode' in arity) return arity;
  // daemon 形专属旗标互斥执法（执法⑤同族）：--sdk-port/--sdk-host 是 daemon 形
  // sdk HTTP 面 TCP 侧可选（07 §5 落码定名批）——前台 stdio 形传入即用法错
  if (!scan.booleans.has('daemon') && (scan.values.has('sdk-port') || scan.values.has('sdk-host'))) {
    return usageFail('--sdk-port/--sdk-host 只在 --daemon 时可用（前台 stdio 形态没有 HTTP 服务）');
  }
  // --daemon × --debug 互斥（07 §5 2026-10-04 注——第八轮深扫 C2）：daemon
  // 子进程日志级 env-only（BERRY_AGENT_LOG_LEVEL），child 侧恒零旗标面——
  // 修前「解析受理 + spawner 转发 + 子进程静默丢弃」两头不靠，拒收对称
  // 封口（同 --sdk-port 前台拒族）
  if (scan.booleans.has('daemon') && scan.booleans.has('debug')) {
    return usageFail(
      '--daemon 与 --debug 互斥（daemon 日志级只走环境变量 BERRY_AGENT_LOG_LEVEL——调试日志请在环境里开启）',
    );
  }
  const port = scan.values.get('port');
  const sdkPort = scan.values.get('sdk-port');
  const command: CliCommand = {
    kind: 'serve',
    flags: {
      port: port === undefined ? undefined : Number(port),
      debug: scan.booleans.has('debug'),
      daemon: scan.booleans.has('daemon'),
      noDelta: scan.booleans.has('no-delta'),
      sdkPort: sdkPort === undefined ? undefined : Number(sdkPort),
      sdkHost: scan.values.get('sdk-host'),
    },
  };
  return finish(scan, command);
}

/** 解析 plugins 子命令段 */
function parsePlugins(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail('plugins 须带子命令（list/install/uninstall/mount/unmount/toggle/update/check）');
  }
  switch (head) {
    case 'list':
    case 'check': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, `berry plugins ${head}`);
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'plugins', sub: { sub: head } });
    }
    case 'install': {
      const scan = scanFlags(tail, INSTALL_SCHEMAS);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry plugins install <ref> [--min-release-age <分钟>]');
      if ('exitCode' in args) return args;
      const ageRaw = scan.values.get('min-release-age');
      // 非负整数域已由 scanFlags 执法——此处仅 Number 化（CLI > env > 缺省三级缺一）
      const minReleaseAge = ageRaw === undefined ? undefined : Number(ageRaw);
      return finish(scan, {
        kind: 'plugins',
        sub: {
          sub: 'install',
          ref: args[0] as string,
          ...(minReleaseAge !== undefined ? { minReleaseAge } : {}),
        },
      });
    }
    case 'uninstall': {
      const scan = scanFlags(tail, UNINSTALL_SCHEMAS);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry plugins uninstall <id> [--confirm] [--data keep|purge]');
      if ('exitCode' in args) return args;
      const dataRaw = scan.values.get('data');
      // --data × --confirm 同场律（本笔修形）：--data 是执行相载荷，无
      // --confirm（inspect 相）携带即用法错退 2（07 §5 三态契约执法⑤——用法
      // 错归解析层；执行层同判保留为纵深：TUI 面/测试直呼执行层不经本层）
      if (dataRaw !== undefined && !scan.booleans.has('confirm')) {
        return usageFail(
          '--data 须与 --confirm 同场（--data 是执行相载荷——无 --confirm 即 inspect 只读报告，确认执行请补 --confirm）',
        );
      }
      return finish(scan, {
        kind: 'plugins',
        sub: {
          sub: 'uninstall',
          id: args[0] as string,
          confirm: scan.booleans.has('confirm'),
          dataAction: dataRaw === undefined ? undefined : (dataRaw as 'keep' | 'purge'),
        },
      });
    }
    case 'mount':
    case 'unmount':
    case 'toggle':
    case 'update': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, `berry plugins ${head} <id>`);
      if ('exitCode' in args) return args;
      return finish(scan, { kind: 'plugins', sub: { sub: head, id: args[0] as string } });
    }
    default:
      return usageFail(
        `未知 plugins 子命令：${head}（合法：list/install/uninstall/mount/unmount/toggle/update/check）`,
      );
  }
}

/**
 * marketplace 子命令族解析（03 §9.6 CLI 面）：八动词全形（mp-3 六动词
 * add/remove/list/discover/install/uninstall + mp-4 update/upgrade 真身；
 * 用法错与语义拒两档分立）。uninstall 复用
 * UNINSTALL_SCHEMAS（--confirm + --data keep|purge——§5.5 双相旗标全继承）；
 * 寻址 id 词法（name@marketplace）归执行层单源，本层只执法解析律。
 */
function parseMarketplace(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail('marketplace 须带子命令（add/remove/list/discover/install/uninstall/update/upgrade）');
  }
  switch (head) {
    case 'add': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry marketplace add <源（本地路径 / git 短手 / URL）>');
      if ('exitCode' in args) return args;
      return finish(scan, { kind: 'marketplace', sub: { sub: 'add', source: args[0] as string } });
    }
    case 'remove': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry marketplace remove <市场名>');
      if ('exitCode' in args) return args;
      return finish(scan, { kind: 'marketplace', sub: { sub: 'remove', name: args[0] as string } });
    }
    case 'list': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, 'berry marketplace list');
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'marketplace', sub: { sub: 'list' } });
    }
    case 'discover': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      // 0-1 位参：零参 = 全源聚合；一参 = 单源过滤（查无 = 空聚合退 0）
      const args = expectArity(scan.literals, 0, 1, 'berry marketplace discover [<市场名>]');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'marketplace',
        sub: args.length > 0 ? { sub: 'discover', name: args[0] as string } : { sub: 'discover' },
      });
    }
    case 'install': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      // 无参不开交互——usage 指路退 2（寻址形词法归执行层单源）
      const args = expectArity(scan.literals, 1, 1, 'berry marketplace install <name@marketplace>');
      if ('exitCode' in args) return args;
      return finish(scan, { kind: 'marketplace', sub: { sub: 'install', id: args[0] as string } });
    }
    case 'uninstall': {
      const scan = scanFlags(tail, UNINSTALL_SCHEMAS);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(
        scan.literals,
        1,
        1,
        'berry marketplace uninstall <name@marketplace> [--confirm] [--data keep|purge]',
      );
      if ('exitCode' in args) return args;
      const dataRaw = scan.values.get('data');
      // --data × --confirm 同场律（本笔修形）：与 plugins uninstall 同律——
      // --data 是执行相载荷，无 --confirm 携带即用法错退 2（执行层同判保留
      // 为纵深：TUI 面直构 sub 不经解析层）
      if (dataRaw !== undefined && !scan.booleans.has('confirm')) {
        return usageFail(
          '--data 须与 --confirm 同场（--data 是执行相载荷——无 --confirm 即 inspect 只读报告，确认执行请补 --confirm）',
        );
      }
      return finish(scan, {
        kind: 'marketplace',
        sub: {
          sub: 'uninstall',
          id: args[0] as string,
          confirm: scan.booleans.has('confirm'),
          dataAction: dataRaw === undefined ? undefined : (dataRaw as 'keep' | 'purge'),
        },
      });
    }
    case 'update': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      // 0-1 位参：零参 = 全源；一参 = 点名市场（合法解析形——执行层语义拒退 1）
      const args = expectArity(scan.literals, 0, 1, 'berry marketplace update [<市场名>]');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'marketplace',
        sub: args.length > 0 ? { sub: 'update', name: args[0] as string } : { sub: 'update' },
      });
    }
    case 'upgrade': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      // 0-1 位参：零参 = 全装机面；一参 = 点名条目寻址形（合法解析形——执行层语义拒退 1）
      const args = expectArity(scan.literals, 0, 1, 'berry marketplace upgrade [<name@marketplace>]');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'marketplace',
        sub: args.length > 0 ? { sub: 'upgrade', id: args[0] as string } : { sub: 'upgrade' },
      });
    }
    default:
      return usageFail(
        `未知 marketplace 子命令：${head}（合法：add/remove/list/discover/install/uninstall/update/upgrade）`,
      );
  }
}

/** sessions 子命令合法清单（须带子命令 / 未知子命令两提示行同源——R178 archive／unarchive 入册） */
const SESSIONS_SUBCOMMANDS = 'list/resume/fork/search/rename/export/reindex/delete/import/archive/unarchive';

/** 解析 sessions 子命令段 */
function parseSessions(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail(`sessions 须带子命令（${SESSIONS_SUBCOMMANDS}）`);
  }
  // delete 第八动词（05 §2.5 定形注④——两段式：--confirm 旗标与 plugins
  // uninstall 同形）：无旗标 = 只读报告档、有旗标 = 直删档；解析律 = 恰一 id
  // （缺 id / 多余位参退 2 用法错归本层；缺席 id 的诚实拒退 1 归执行层）
  if (head === 'delete') {
    const scan = scanFlags(tail, [{ name: 'confirm', kind: 'boolean' }]);
    if (scan.error) return usageFail(scan.error);
    const args = expectArity(scan.literals, 1, 1, 'berry sessions delete <id|名> [--confirm]');
    if ('exitCode' in args) return args;
    return finish(scan, {
      kind: 'sessions',
      sub: { sub: 'delete', id: args[0] as string, confirm: scan.booleans.has('confirm') },
    });
  }
  // export --format 值旗标（05 §5.1 导出/导入对偶动词面批 + 载体射界批值域
  // 字面量收编）：值域扫描归命令件单源 scanSessionExportFlags（TUI 装配位共
  // 调——旗标知识与用法句同源位）；本层 prescan 后二道跑 scanFlags 执法
  // help/version 越位 + 未知旗标 + 裸 --（overreach 行为零变）；缺席 id 的
  // 诚实拒退 1 归执行层
  if (head === 'export') {
    const prescan = scanSessionExportFlags(tail);
    if (!prescan.ok) return usageFail(prescan.errorText);
    const scan = scanFlags(prescan.rest, []); // 二道执法：剥后仅剩 id 与通用旗标律
    if (scan.error) return usageFail(scan.error);
    const args = expectArity(scan.literals, 1, 1, 'berry sessions export <id> [--format markdown|jsonl]');
    if ('exitCode' in args) return args;
    return finish(scan, {
      kind: 'sessions',
      sub: { sub: 'export', id: args[0] as string, format: prescan.format ?? 'markdown' },
    });
  }
  // import 第九动词（05 §5.1 导出/导入对偶动词面批——export 的对偶）：恰一
  // 文件参（缺参/多参退 2 用法错归本层；文件缺席/四闸拒/种子锚拒/洪水闸拒
  // 退 1 归执行层）
  if (head === 'import') {
    const scan = scanFlags(tail, []);
    if (scan.error) return usageFail(scan.error);
    const args = expectArity(scan.literals, 1, 1, 'berry sessions import <file>');
    if ('exitCode' in args) return args;
    return finish(scan, {
      kind: 'sessions',
      sub: { sub: 'import', file: args[0] as string },
    });
  }
  const zeroArg = head === 'list' || head === 'reindex';
  // archive / unarchive（R178——05 §2.5 归档 CLI 对等位）：恰一目标参（id 或名），
  // 与 resume/fork 同「一位参」解析律；寻址分诊归执行层 resolveSessionTarget
  const oneArg =
    head === 'resume' || head === 'fork' || head === 'search' || head === 'archive' || head === 'unarchive';
  // rename 两位参起（<id> <title...>）——title 多词裸接（argv 重拼，与 TUI
  // /rename 同律；含空格名走 shell 引号成单词亦并回）
  const twoArg = head === 'rename';
  if (!zeroArg && !oneArg && !twoArg) {
    return usageFail(`未知 sessions 子命令：${head}（合法：${SESSIONS_SUBCOMMANDS}）`);
  }
  const scan = scanFlags(tail, []);
  if (scan.error) return usageFail(scan.error);
  // 目标参用法句（R178）：id 位皆「id 或名」——search 的 query 位不变
  const targetUsage = (verb: string): string => `berry sessions ${verb} <${verb === 'search' ? 'query' : 'id|名'}>`;
  const usage = zeroArg
    ? `berry sessions ${head}`
    : twoArg
      ? 'berry sessions rename <id|名> <title>'
      : targetUsage(head);
  const args = expectArity(scan.literals, twoArg ? 2 : zeroArg ? 0 : 1, twoArg ? Infinity : zeroArg ? 0 : 1, usage);
  if ('exitCode' in args) return args;
  if (zeroArg) return finish(scan, { kind: 'sessions', sub: { sub: head as 'list' | 'reindex' } });
  if (head === 'archive' || head === 'unarchive') {
    return finish(scan, { kind: 'sessions', sub: { sub: head, target: args[0] as string } });
  }
  return finish(scan, {
    kind: 'sessions',
    sub:
      head === 'search'
        ? { sub: 'search', query: args[0] as string }
        : head === 'rename'
          ? { sub: 'rename', id: args[0] as string, title: args.slice(1).join(' ') }
          : { sub: head as 'resume' | 'fork', id: args[0] as string },
  });
}

/** credentials 子命令族解析（03 §10.9 人面命令 CLI 面——c-5；namespace 值域执法归命令件单源，本层只执法解析律） */
const NAMESPACE_FLAG: FlagSchema = { name: 'namespace', kind: 'value' };
/** --apply（models discover 专属——纯读发现缺省，显式确认才写 settings） */
const APPLY_FLAG: FlagSchema = { name: 'apply', kind: 'boolean' };
/** models status/list 的 JSON 档旗标（2026-12-11 模型配置状态面批——结构化输出位） */
const JSON_FLAG: FlagSchema = { name: 'json', kind: 'boolean' };
/** models list 的渠道过滤旗标（2026-12-11 命令族对等批——单渠道列示） */
const PROVIDER_FLAG: FlagSchema = { name: 'provider', kind: 'value' };
/** 模型供应商绑定旗标（ob-1——add 专属；rm/list 白名单不含即天然拒，与 TUI 面显式拒同律） */
const MODEL_PROVIDER_FLAG: FlagSchema = { name: 'model-provider', kind: 'value' };

function parseCredentials(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail('credentials 须带子命令（add/list/rm）');
  }
  const namespaceOf = (scan: ScanOutcome): string | undefined =>
    scan.values.has('namespace') ? scan.values.get('namespace') : undefined;
  const modelProviderOf = (scan: ScanOutcome): string | undefined =>
    scan.values.has('model-provider') ? scan.values.get('model-provider') : undefined;
  switch (head) {
    case 'list': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, 'berry credentials list');
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'credentials', sub: { sub: 'list' } });
    }
    case 'add': {
      const scan = scanFlags(tail, [NAMESPACE_FLAG, MODEL_PROVIDER_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(
        scan.literals,
        2,
        2,
        'berry credentials add <name> <value> [--namespace <ns>] [--model-provider <providerId>]',
      );
      if ('exitCode' in args) return args;
      const ns = namespaceOf(scan);
      const mp = modelProviderOf(scan);
      return finish(scan, {
        kind: 'credentials',
        sub: {
          sub: 'add',
          name: args[0] as string,
          value: args[1] as string,
          ...(ns !== undefined ? { namespace: ns } : {}),
          ...(mp !== undefined ? { modelProvider: mp } : {}),
        },
      });
    }
    case 'rm': {
      const scan = scanFlags(tail, [NAMESPACE_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry credentials rm <name> [--namespace <ns>]');
      if ('exitCode' in args) return args;
      const ns = namespaceOf(scan);
      return finish(scan, {
        kind: 'credentials',
        sub: { sub: 'rm', name: args[0] as string, ...(ns !== undefined ? { namespace: ns } : {}) },
      });
    }
    default:
      return usageFail(`未知 credentials 子命令：${head}（合法：add/list/rm）`);
  }
}

/**
 * models 子命令族解析（2026-12-10 模型解析指路与清单发现批——04 §9 ⑥ 同
 * 批注 / 07 §5 命令族行；2026-12-11 模型配置状态面批增 status、命令族对等
 * 批增 test/set/list）：status [--json] / discover <channelId> [--apply] /
 * test <渠道id|全形spec> / set <model> / list [--provider <id>] [--json]。
 * 纯读发现缺省，`--apply` 才写 settings；语义执法（可解析性/凭证/写侧）归
 * 执行层 runModelsEntry，本层只执法解析律（子命令闭集 / 位置参数数目 /
 * 旗标识别与值形）。
 */
function parseModels(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail('models 须带子命令（status / discover / test / set / list）');
  }
  switch (head) {
    case 'status': {
      const scan = scanFlags(tail, [JSON_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 0, 0, 'berry models status [--json]');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'models',
        sub: { sub: 'status', json: scan.booleans.has('json') },
      });
    }
    case 'test': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry models test <渠道id|全形spec>');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'models',
        sub: { sub: 'test', target: args[0] as string },
      });
    }
    case 'set': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry models set <model>');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'models',
        sub: { sub: 'set', model: args[0] as string },
      });
    }
    case 'list': {
      const scan = scanFlags(tail, [PROVIDER_FLAG, JSON_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 0, 0, 'berry models list [--provider <id>] [--json]');
      if ('exitCode' in args) return args;
      const provider = scan.values.get('provider');
      return finish(scan, {
        kind: 'models',
        sub: { sub: 'list', ...(provider !== undefined ? { provider } : {}), json: scan.booleans.has('json') },
      });
    }
    case 'discover': {
      const scan = scanFlags(tail, [APPLY_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, 'berry models discover <channelId> [--apply]');
      if ('exitCode' in args) return args;
      return finish(scan, {
        kind: 'models',
        sub: { sub: 'discover', channel: args[0] as string, apply: scan.booleans.has('apply') },
      });
    }
    default:
      return usageFail(`未知 models 子命令：${head}（合法：status / discover / test / set / list）`);
  }
}

/**
 * doors 子命令族解析（03 §4.6 / 07 §5 定名——CLI 面；g-2）：list 受理、
 * open/close 受理为合法解析形（语义拒退 1 归执行层 runDoorsEntry——用法错
 * 与语义拒两档分立）；值域执法归段编辑腿单源（plugin-store），本层只执法
 * 解析律。
 */
function parseDoors(rest: readonly string[]): CliParseResult {
  const [head, ...tail] = rest as string[];
  if (head === undefined || head.startsWith('--')) {
    return usageFail('doors 须带子命令（list——CLI 只能查看；open/close 在 TUI 里用 /doors 操作）');
  }
  switch (head) {
    case 'list': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, 'berry doors list');
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'doors', sub: { sub: 'list' } });
    }
    case 'open':
    case 'close': {
      const scan = scanFlags(tail, []);
      if (scan.error) return usageFail(scan.error);
      const args = expectArity(scan.literals, 1, 1, `berry doors ${head} <capability>`);
      if ('exitCode' in args) return args;
      return finish(scan, { kind: 'doors', sub: { sub: head, door: args[0] as string } });
    }
    default:
      return usageFail(`未知 doors 子命令：${head}（合法：list/open/close）`);
  }
}

/** 收尾统一口：help/version 越位短路（执法④——在一切解析错误之后） */
function finish(scan: ScanOutcome, command: CliCommand): CliParseResult {
  if (scan.overreach === '--help') return { ok: true, command: { kind: 'help', overreach: scan.overreach } };
  if (scan.overreach === '--version') return { ok: true, command: { kind: 'version', overreach: scan.overreach } };
  return { ok: true, command };
}

/* ---------------- 主入口 ---------------- */

/**
 * 解析进程 argv（不含 argv[0]/argv[1]——调用方传 process.argv.slice(2)）。
 *
 * 分派序：首词 ∈ 子命令集 → 各命令解析器；首词以 `--` 起头或空 → TUI 入口
 * （位置参数非空即退 2——无参 TUI 不收位置参数）；其余非旗标首词 → 未知子命令
 * 退 2。
 */
/**
 * 插件旗标声明集（B4——03 §1.2：main 分派层零 boot 同步读〔装载计划读侧
 * 纯函数复用〕注入本参数——parseCli 纯函数性不破〔S-11：单测零 I/O〕；
 * 受理面 = TUI/run 两入口，其它入口收到声明集也不并表〔serve/mcp/acp 零
 * 旗标面律〕）。
 */
export interface DeclaredPluginFlags {
  /** 旗标名 → 型（scanFlags 造 schema 用） */
  readonly types: ReadonlyMap<string, 'boolean' | 'string'>;
}

/** 声明集 → scanFlags schema 追加段（boolean/string 两型直映） */
function declaredSchemas(declared: DeclaredPluginFlags | undefined): readonly FlagSchema[] {
  if (declared === undefined) return [];
  const schemas: FlagSchema[] = [];
  for (const [name, type] of declared.types) {
    schemas.push(type === 'boolean' ? { name, kind: 'boolean' } : { name, kind: 'value' });
  }
  return schemas;
}

/** 声明集解析值抽取（scan 后从 booleans/values 两账并出——键全命名空间） */
function pluginFlagsOf(
  scan: { readonly booleans: ReadonlySet<string>; readonly values: ReadonlyMap<string, string> },
  schemas: readonly FlagSchema[],
): ReadonlyMap<string, string | boolean> | undefined {
  const out = new Map<string, string | boolean>();
  for (const schema of schemas) {
    if (schema.name === 'help' || schema.name === 'version') continue;
    if (schema.kind === 'boolean' && scan.booleans.has(schema.name)) out.set(schema.name, true);
    if (schema.kind !== 'boolean' && scan.values.has(schema.name)) out.set(schema.name, scan.values.get(schema.name)!);
  }
  return out.size > 0 ? out : undefined;
}

/** 具名顶级子命令闭集（R61——非本集首词与无参 / `--` 旗标起头同入 TUI 主入口，位置参数 0..1） */
const TOP_LEVEL_SUBCOMMANDS = new Set([
  'run',
  'serve',
  'mcp',
  'acp',
  'dump-config',
  'plugins',
  'marketplace',
  'sessions',
  'credentials',
  'models',
  'doors',
  'update',
  'upgrade',
]);

function parseCliInner(argv: readonly string[], declared?: DeclaredPluginFlags): CliParseResult {
  const [head, ...rest] = argv as string[];
  if (head === undefined || head.startsWith('--') || !TOP_LEVEL_SUBCOMMANDS.has(head)) {
    // B4 + R61：TUI 受理面——声明集并表（未声明照拒——执法律① 不破）；位置参数 0..1
    // （`berry ["<prompt>"]`——多词请加引号，超 1 参用法错退 2 并列全合法子命令）
    const tuiSchemas = [...TUI_SCHEMAS, ...declaredSchemas(declared)];
    const scan = scanFlags(argv, tuiSchemas);
    const tuiPluginFlags = pluginFlagsOf(scan, declaredSchemas(declared));
    if (scan.error) return usageFail(scan.error);
    const arity = expectArity(
      scan.literals,
      0,
      1,
      'berry ["<prompt>"]（多词请加引号；合法子命令：run/serve/mcp/acp/dump-config/plugins/marketplace/sessions/credentials/models/doors/update/upgrade）',
    );
    if ('exitCode' in arity) return arity;
    const initialPrompt = arity[0];
    if (initialPrompt !== undefined && initialPrompt.trim() === '') {
      return usageFail('初始提示词不能为空（无参直接进入对话：berry）');
    }
    // 互斥组执法（执法⑤——07 §5 L807 主控补充注 ④：同层定同一轴的两旗标互斥——
    // 预设已含两旋钮，一轴一主；与 run 的 --read-only × --preset 同理）
    if (scan.values.has('preset')) {
      if (scan.values.has('sandbox')) {
        return usageFail(
          '--sandbox 与 --preset 互斥（--preset 已含沙箱设置：conservative=只读，balanced/open=可写工作区）',
        );
      }
      if (scan.values.has('approval')) {
        return usageFail(
          '--approval 与 --preset 互斥（--preset 已含审批策略（conservative=ask，balanced/open=on-request；均不含 auto-approve））',
        );
      }
    }
    const port = scan.values.get('port');
    const command: CliCommand = {
      kind: 'tui',
      flags: {
        port: port === undefined ? undefined : Number(port),
        noPlugins: scan.booleans.has('no-plugins'),
        debug: scan.booleans.has('debug'),
        pluginFile: scan.values.get('plugin-file'),
        ...(tuiPluginFlags !== undefined ? { pluginFlags: tuiPluginFlags } : {}),
        ...(initialPrompt !== undefined ? { initialPrompt } : {}),
        // R177 四旗标（值域已由 scanFlags 执法——此处仅收面；透传装配根在 TUI 入口腿）
        ...(scan.values.has('sandbox') ? { sandbox: scan.values.get('sandbox') as SandboxMode } : {}),
        ...(scan.values.has('approval') ? { approval: scan.values.get('approval') as ApprovalPolicyMode } : {}),
        ...(scan.values.has('preset') ? { preset: scan.values.get('preset') as NonNullable<TuiFlags['preset']> } : {}),
        ...(scan.values.has('model') ? { model: scan.values.get('model')! } : {}),
        ...(scan.booleans.has('no-alt-screen') ? { noAltScreen: true } : {}),
      },
    };
    return finish(scan, command);
  }
  switch (head) {
    case 'run':
      return parseRun(rest, declared);
    case 'serve': {
      // serve status / serve stop 管理动词（零旗标面——单活跃机只读豁免）
      const [sub, ...tail] = rest as string[];
      if (sub === 'status' || sub === 'stop') {
        const scan = scanFlags(tail, []);
        if (scan.error) return usageFail(scan.error);
        const arity = expectArity(scan.literals, 0, 0, `berry serve ${sub}`);
        if ('exitCode' in arity) return arity;
        return finish(scan, { kind: sub === 'status' ? 'serve-status' : 'serve-stop' });
      }
      return parseServe(rest);
    }
    case 'mcp': {
      // 同词双面（07 §5 B5 增笔）：首位置参数分派——缺席或旗标首词 = server
      // 包装形态（零旗标零位参维持——旗标首词走 bare 扫描即执法①「未识别旗标」
      // 文案不漂移）；list/add/remove = MCP 客户端管理族（03 §10.1）
      const [sub, ...tail] = rest as string[];
      if (sub === undefined || sub.startsWith('--')) {
        const scan = scanFlags(rest, []);
        if (scan.error) return usageFail(scan.error);
        return finish(scan, { kind: 'mcp' });
      }
      if (sub === 'list') {
        const scan = scanFlags(tail, []);
        if (scan.error) return usageFail(scan.error);
        const arity = expectArity(scan.literals, 0, 0, 'berry mcp list');
        if ('exitCode' in arity) return arity;
        return finish(scan, { kind: 'mcp-manage', manage: { sub: 'list' } });
      }
      if (sub === 'add') {
        // <name> <command> [args…]——server 自带旗标形经裸 `--` 终结符保真
        //（执法②：终结符后全字面——`berry mcp add fs /path/tool -- --stdio`）
        const scan = scanFlags(tail, []);
        if (scan.error) return usageFail(scan.error);
        const arity = expectArity(scan.literals, 2, Number.MAX_SAFE_INTEGER, 'berry mcp add <name> <command> [args…]');
        if ('exitCode' in arity) return arity;
        const [name, command, ...args] = arity;
        return finish(scan, { kind: 'mcp-manage', manage: { sub: 'add', name: name!, command: command!, args } });
      }
      if (sub === 'remove') {
        const scan = scanFlags(tail, []);
        if (scan.error) return usageFail(scan.error);
        const arity = expectArity(scan.literals, 1, 1, 'berry mcp remove <name>');
        if ('exitCode' in arity) return arity;
        return finish(scan, { kind: 'mcp-manage', manage: { sub: 'remove', name: arity[0]! } });
      }
      return usageFail(`未知 mcp 子命令：${sub}（合法：list/add/remove；bare berry mcp = MCP server 包装形态）`);
    }
    case 'acp': {
      // ACP server 包装形态（07 §5 命令族·CLI/SDK 进化批 A3——零旗标面同
      // mcp 形：stdio 线不落日志噪音）
      const scan = scanFlags(rest, []);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, 'berry acp');
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'acp' });
    }
    case 'dump-config': {
      const scan = scanFlags(rest, DUMP_SCHEMAS);
      if (scan.error) return usageFail(scan.error);
      // --plugin-file 互斥（03 §7 不变式 7）：:memory: 同构诊断须呈现真实
      // 装载面——试件行注入即诊断保真差；收而互斥拒（非未识别拒——message
      // 指向互斥根因而非「拼错旗标」）
      if (scan.values.has('plugin-file')) {
        return usageFail('--plugin-file 与 dump-config 互斥（诊断输出须反映实际已安装的插件——不能混入临时试装插件）');
      }
      const arity = expectArity(scan.literals, 0, 0, 'berry dump-config');
      if ('exitCode' in arity) return arity;
      const port = scan.values.get('port');
      const command: CliCommand = {
        kind: 'dump-config',
        flags: {
          port: port === undefined ? undefined : Number(port),
          noPlugins: scan.booleans.has('no-plugins'),
          debug: scan.booleans.has('debug'),
        },
      };
      return finish(scan, command);
    }
    case 'plugins':
      return parsePlugins(rest);
    case 'marketplace':
      return parseMarketplace(rest);
    case 'sessions':
      return parseSessions(rest);
    case 'credentials':
      return parseCredentials(rest);
    case 'models':
      return parseModels(rest);
    case 'doors':
      return parseDoors(rest);
    // update 主名 + upgrade 别名（UX 对标批 2026-09-30——Claude Code
    // `command('update').alias('upgrade')` 双别名先例；agent CLI 工具面
    // 11/13 主流 update。内部 kind 单一 'upgrade' 零分叉——解析层别名）
    case 'update':
    case 'upgrade': {
      const scan = scanFlags(rest, [DEBUG_FLAG]);
      if (scan.error) return usageFail(scan.error);
      const arity = expectArity(scan.literals, 0, 0, 'berry update');
      if ('exitCode' in arity) return arity;
      return finish(scan, { kind: 'upgrade' });
    }
    default:
      return usageFail(
        `未知子命令：${head}（合法：run/serve/mcp/acp/dump-config/plugins/marketplace/sessions/credentials/models/doors/update/upgrade；无参 = TUI 主入口）`,
      );
  }
}

/**
 * 通用旗标提取：`--data-dir <path>`（2026-12-11 多开与指纹批——07 §5 同批注）。
 *
 * 为什么在扫描器之外单做一遍（而非逐入口 schema 各加一枚）：本旗标是**全
 * 入口通用面**（TUI / run / serve / mcp / acp / dump-config 与全部子命令族
 * 都该能换数据目录），逐表加一枚等于十余处表 + 十余处 union 变体同步维护，
 * 漏一处就是"某些入口悄悄不支持多开"。前置提取只此一段，覆盖面由结构保证。
 *
 * 纪律与 scanFlags 对齐：`--` 之后的词全字面（不提取）；值缺席 / 空串 / 以
 * `--` 起头 = 用法错退 2；重复出现后者胜（与 scanFlags 的 Map 语义同）。不认
 * `--data-dir=<path>` 贴值形——与本仓旗标扫描器一致（贴值形一律未识别词）。
 */
function extractDataDir(
  argv: readonly string[],
): { readonly ok: true; readonly argv: readonly string[]; readonly dataDir?: string } | UsageFail {
  const rest: string[] = [];
  let dataDir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i] as string;
    if (tok === '--') {
      rest.push(...argv.slice(i));
      break;
    }
    if (tok !== '--data-dir') {
      rest.push(tok);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value === '' || value.startsWith('--')) {
      return usageFail('--data-dir 须带值（数据目录路径——如 --data-dir ~/.berry-agent-2）');
    }
    dataDir = value;
    i++;
  }
  return dataDir === undefined ? { ok: true, argv: rest } : { ok: true, argv: rest, dataDir };
}

/**
 * 解析进程 argv（对外入口）：先摘全入口通用旗标 `--data-dir`，再走各命令族
 * 分派（parseCliInner）。摘出的目录挂到命令对象上——执行层按
 * 「逐次旗标 > env > 缺省」三层梯子消费。
 */
export function parseCli(argv: readonly string[], declared?: DeclaredPluginFlags): CliParseResult {
  const extracted = extractDataDir(argv);
  if ('exitCode' in extracted) return extracted;
  const inner = parseCliInner(extracted.argv, declared);
  if (!inner.ok) return inner;
  // help/version 短路不携带目录位（无执行面）
  if (extracted.dataDir === undefined) return inner;
  return { ok: true, command: Object.assign(inner.command, { dataDir: extracted.dataDir }) };
}
