/**
 * host/dispatch — CLI 分派面（07 §5 命令族；批 12c）。
 *
 * 消费 parseCli 产物：用法错 → stderr 一行 + 退 2；help/version 统一短路
 * （stdout 帮助/裸 semver + 退 0——解析层记录的首个越位词随行注记）；TUI
 * 入口非 TTY 卫兵（stdin 或 stdout 非 TTY → stderr 指引改用 run/serve +
 * 退 2——07 §5 非 TTY 入口指引条单源）；其余命令交执行器族——缺席即
 * fail-loud 退 1（「命令面已解析、执行面随后续批装配」——错误路径必须及时
 * 非零退出铁律，不静默挂死）。
 *
 * 退出码三态（07 §5）：0 成功 / 1 执行失败（含执行器抛错）/ 2 用法错（含
 * 非 TTY 环境态误用）。裁量注记（规范未明文）：HOST_DATA_DIR_BUSY 等运行
 * 时态失败归 1 执行失败档——「环境态误用退 2」的规范例举只含非 TTY 入口，
 * 运行时条件不扩张解释。
 *
 * 本件纯核心不碰 process（writeOut/writeErr 注入、返回退出码不 exit）——
 * 进程编舞（exit/SIGINT②→130/SIGTERM/crash.log）归 main 装配位。
 */
import type {
  CliParseResult,
  CredentialsSub,
  DoorsSub,
  DumpConfigFlags,
  MarketplaceCommand,
  McpManageSub,
  ModelsCommand,
  PluginsCommand,
  RunFlags,
  ServeFlags,
  SessionsCommand,
  TuiFlags,
} from './cli.js';

/**
 * 分派上下文（2026-12-11 多开与指纹批）：命令面解析出的**全入口通用位**随
 * 派发下发，执行器据此换数据目录——`--data-dir` 逐次旗标 > env
 * `BERRY_AGENT_DATA_DIR` > 缺省 `~/.berry-agent`（三层梯子单源在 main 装配位）。
 * 修前执行器各自调 resolveDataDir()（只看 env），CLI 面无法表达"换目录多开"。
 */
export interface DispatchContext {
  /** 数据目录逐次显式位（--data-dir；缺席 = 执行器走 env/缺省梯子） */
  readonly dataDir?: string;
}

/** 命令执行器族（缺省缺席 = 尚未装配退 1；12d/12e 与 conversation 装配批逐席充实） */
export interface CommandHandlers {
  /** TUI 主入口（12e 装配：起运行时 + 通道栈 + 会话选取） */
  readonly tui?: (flags: TuiFlags, ctx: DispatchContext) => Promise<number>;
  /** 单次执行（conversation 装配批：一轮对话 → stdout）——stdinMessage = `-` 哨兵形（07 §5 A1：message 体自 stdin 读入，run-entry 解析位） */
  readonly run?: (message: string, flags: RunFlags, stdinMessage: boolean, ctx: DispatchContext) => Promise<number>;
  /** 常驻宿主（SDK 批：stdio JSONL 线协议） */
  readonly serve?: (flags: ServeFlags, ctx: DispatchContext) => Promise<number>;
  /** serve 探活报告（0 = 在跑 / 1 = 未跑） */
  readonly serveStatus?: (ctx: DispatchContext) => Promise<number>;
  /** serve 优雅停（发 SIGTERM → 待退出 → 清登记；未运行幂等退 0） */
  readonly serveStop?: (ctx: DispatchContext) => Promise<number>;
  /** MCP server 包装形态（core:sdk 件承载） */
  readonly mcp?: (ctx: DispatchContext) => Promise<number>;
  /** MCP 客户端管理族（07 §5 B5——list/add/remove 零装配直读写侧） */
  readonly mcpManage?: (sub: McpManageSub, ctx: DispatchContext) => Promise<number>;
  /** ACP server 包装形态（core:sdk 件承载第四形态——CLI/SDK 进化批 A3） */
  readonly acp?: (ctx: DispatchContext) => Promise<number>;
  /** 打印实际生效装配（:memory: 同构——12d 装载器接线后可执行） */
  readonly dumpConfig?: (flags: DumpConfigFlags, ctx: DispatchContext) => Promise<number>;
  /** 插件生命周期命令族（12d 装载器装配批接线） */
  readonly plugins?: (sub: PluginsCommand, ctx: DispatchContext) => Promise<number>;
  /** 市场命令族（03 §9.6——mp-3/mp-4 八动词全形接线：装机编舞恒复用 installPlugin；update/upgrade 真身在席） */
  readonly marketplace?: (sub: MarketplaceCommand, ctx: DispatchContext) => Promise<number>;
  /** 会话管理命令族（conversation/持久面装配批接线） */
  readonly sessions?: (sub: SessionsCommand, ctx: DispatchContext) => Promise<number>;
  /** 凭证人面命令族（03 §10.9——c-5 接线：零装配直开库） */
  readonly credentials?: (sub: CredentialsSub, ctx: DispatchContext) => Promise<number>;
  /** 模型渠道清单命令族（2026-12-10 模型解析指路与清单发现批——零装配直开库；discover = 纯读发现 + --apply 写侧合并） */
  readonly models?: (sub: ModelsCommand, ctx: DispatchContext) => Promise<number>;
  /** 开门制人面命令族（03 §4.6 / 07 §5 定名——g-2 接线：list 只读零装配、写动词语义拒） */
  readonly doors?: (sub: DoorsSub, ctx: DispatchContext) => Promise<number>;
  /** 升级维护动词（§8.5 发布契约批接线） */
  readonly upgrade?: (ctx: DispatchContext) => Promise<number>;
}

/** 分派环境（TTY 谓词与输出面全注入——main 装配位接 process） */
export interface DispatchEnv {
  /** stdin 是否 TTY（非 TTY 入口卫兵谓词之一——stdin 或 stdout 非 TTY 即卫兵触发） */
  readonly stdinIsTTY: boolean;
  /** stdout 是否 TTY */
  readonly stdoutIsTTY: boolean;
  /** 标准出（help/version/命令产物） */
  readonly writeOut: (text: string) => void;
  /** 标准误（用法错/指引/失败文案） */
  readonly writeErr: (text: string) => void;
  /** 版本串（裸 semver——0.x 期不带代号，07 §5 版本代号条） */
  readonly version: string;
  /** 插件旗标行（B4——help 尾段动态注入：main 分派层零 boot 读侧组装；缺席 = 无段） */
  readonly pluginFlagLines?: readonly string[];
}

/**
 * 帮助文案（07 §5 命令族定名块单源摘编——自包含不外指）。
 *
 * 旗标归属行与 src/host/cli.ts 各入口旗标表（TUI/RUN/SERVE/DUMP_SCHEMAS）
 * 对拍维护：--no-delta 系 run/serve 两表共收（非 serve 专属）；--plugin-file
 * 系 TUI/RUN 收、DUMP 收而互斥拒（2026-09-14 勘正批两笔归属勘正的锚定注）。
 * 第八轮深扫 C3 勘正：修前「TUI / run / dump-config 收——serve/mcp 不透传」
 * 括注误挂五旗标整行（bf8989f 本意只对 --no-plugins 为真——serve 前台实收
 * 且消费 --debug/--port），收窄两行：四旗标行注四入口收（mcp 零旗标面）、
 * --no-plugins 独行注 TUI/RUN/DUMP 收（serve/mcp 传入即用法错退 2）。
 * update 主名化与 acp 形跟进对拍：cli.ts update 段收 [DEBUG_FLAG] 单旗标
 * （四旗标行注单列「update 仅收 --debug」——update 段 schema 不含 --port，
 * 整行挂 update 对 --port 是虚文〔`berry update --port` 即退 2〕）、acp 段
 * 空旗标表（零旗标面注与 --no-plugins 拒收注并列补 acp）——注随解析真源
 * 翻新，注非虚文。
 */
export const HELP_TEXT = `berry — 单一可扩展的个人 Agent

用法：berry [命令] [旗标]

命令：
  ["<prompt>"]            TUI 主入口：直进对话（可选初始提示词；落入当前目录最新会话）
  run "<message>"         单次执行：一轮对话 → stdout 输出结果（"-" = 从 stdin 读全文作消息体：berry run - < file；字面 "-" 用 berry run -- -）
  serve                   常驻宿主（stdio JSONL；serve status / serve stop 管理动词）
  mcp                     MCP server 包装形态（bare）；mcp list/add/remove = MCP 客户端管理族
  acp                     ACP v1 server 包装形态（编辑器/聚合器接入位——Zed/paseo/hapi/t3 型客户端经 ACP 连驱）
  dump-config             打印实际生效配置
  plugins <sub>           插件生命周期（list/install/uninstall/mount/unmount/toggle/update/check）
  marketplace <sub>       插件市场（add/remove/update/list/discover/install/uninstall/upgrade——装机寻址形 <name@market>）
  sessions <sub>          会话管理（list/resume <id|名>/fork <id|名>/rename <id|名> <title>/search <query>/export <id> [--format markdown|jsonl]/import <file>/delete <id|名> [--confirm]/archive <id|名>/unarchive <id|名>/reindex——<id|名> 位收会话 UUID、8 位短 id 前缀或唯一会话名）
  credentials <sub>       凭证管理命令（add <name> <value>/list/rm <name>；--namespace <ns> 指定域；--model-provider <id> 绑定模型渠道——add 专属）
  models <sub>            模型配置命令族（status [--json]：配置状态读面——目录/渠道/生效模型/凭证绑定；discover <channelId> [--apply]：网关清单发现对照，--apply 才写盘；test <渠道id|全形spec>：连通探针；set <model>：记默认模型；list [--provider <id>] [--json]：可选用模型列示）
  doors <sub>             高危权限面管理（list 只读——七枚高危面清单与当前开态两处同时显示；写动词 TUI /doors 专属）
  update（别名 upgrade）  升级维护动词

常用旗标：
  --data-dir <path>  数据目录（全入口通用；逐次显式位高于 BERRY_AGENT_DATA_DIR——同一目录只容一个活跃进程，要并行开多个实例就各用各的目录）
  --help / --version / --debug / --port <n>（TUI / run / serve / dump-config 收；update 仅收 --debug；mcp/acp 除 --data-dir 外零旗标面）
  --no-plugins  安全模式：插件装载全跳过只起宿主固定件（仅 TUI / run / dump-config 收——serve/mcp/acp 传入即用法错退 2）
  --plugin-file <path>  临时加载插件（插件目录或单文件入口 .js/.mjs/.ts——纯内存注入不写入磁盘；TUI / run 收，dump-config 互斥拒）
  TUI 限定：-s/--sandbox <read-only|workspace-write|danger>  -a/--approval <ask|on-request|auto-approve|never>  --preset <名>  -m/--model <模型>  --no-alt-screen
            （短旗贴值与分写同认：-sdanger ≡ -s danger；-s / -a 与 --preset 互斥——预设已含两旋钮；
              -s danger -a auto-approve 即全自动启动形（无沙箱、不发起审批询问）——显式启动旗标不弹确认；-s danger -a on-request = 无沙箱、已知危险命令仍问；
              不带 -a 时审批策略默认 on-request（工作区内自动执行、已知危险命令仍问）；以 - 起头的提示词请写在裸 -- 之后；
              --no-alt-screen 强制终端原生滚动模式，覆盖环境变量与 settings.json 的全屏设置）
  run 限定：--output-format <text|json|stream>  --output-last-message <file>  --ephemeral
            --max-turns <n>  --session <id>  --continue  --fork [id]  --read-only  --preset <名>  --tick <名>  --background
            --answers <tool=answer[,tool=answer…]>  --output-schema <file>（收场校验末条回复须单一 JSON 且合 schema）
  run/serve 共收：--no-delta（关闭流式增量输出）
  serve 限定：--daemon  --sdk-port <n>  --sdk-host <host>（后两旗标 daemon 形专属）

裸 -- 之后的 argv 全字面；未识别 -- 词与单横线词（如 -x）一律用法错退 2（裸 - 除外——run 的 stdin 哨兵）。`;

/**
 * 分派解析产物到执行器（返回退出码——不 exit）。
 *
 * 分派序：用法错 → help/version 短路 → TUI 非 TTY 卫兵 → 执行器派发
 * （缺席退 1 fail-loud；抛错退 1 + stderr 码与报文——BaseError 呈码身份，
 * 裸 Error 呈 message）。
 */
export async function dispatchCli(
  parsed: CliParseResult,
  handlers: CommandHandlers,
  env: DispatchEnv,
): Promise<number> {
  // 用法错（解析面执法律①③⑤同源）——stderr 一行 + 退 2
  if (!parsed.ok) {
    env.writeErr(parsed.message);
    return 2;
  }
  const { command } = parsed;

  // help/version 统一短路（执法位在未识别旗标闸之后——此处到达的必是干净解析）
  if (command.kind === 'help') {
    if (command.overreach !== undefined) {
      env.writeErr(`提示：${command.overreach} 之后的词不会当作消息内容`);
    }
    env.writeOut(HELP_TEXT);
    // B4：插件旗标段（pi printHelp 先例——动态段尾拼；零旗标无段）
    if (env.pluginFlagLines !== undefined && env.pluginFlagLines.length > 0) {
      env.writeOut(
        `\n插件旗标（已启用插件声明——run 与无参 TUI 入口受理）：\n${env.pluginFlagLines.map((line) => `  ${line}`).join('\n')}\n`,
      );
    }
    return 0;
  }
  if (command.kind === 'version') {
    env.writeOut(env.version);
    return 0;
  }

  // TUI 入口非 TTY 卫兵（07 §5 单源 + R61 L809 对端：无参及带初始 prompt 形皆退 2 并指引 run/serve）
  if (command.kind === 'tui' && (!env.stdinIsTTY || !env.stdoutIsTTY)) {
    const runExample =
      command.flags.initialPrompt !== undefined
        ? `berry run ${JSON.stringify(command.flags.initialPrompt)}`
        : 'berry run "<message>"';
    env.writeErr(
      `非交互环境（stdin/stdout 非 TTY）——TUI 主入口不适用于管道/CI；改用 \`${runExample}\` 单发或 \`berry serve\` 常驻。`,
    );
    return 2;
  }

  // 执行器派发：缺席 = 尚未装配（fail-loud 退 1）；在席 = 交执（抛错退 1）
  // 上下文按命令面现算（--data-dir 逐次位；缺席 = 执行器回落 env/缺省梯子）
  const ctx: DispatchContext = command.dataDir === undefined ? {} : { dataDir: command.dataDir };
  const invoke = async (): Promise<number> => {
    switch (command.kind) {
      case 'tui':
        return requireHandler(handlers.tui, 'TUI 主入口')(command.flags, ctx);
      case 'run':
        return requireHandler(handlers.run, 'run')(command.message, command.flags, command.stdinMessage === true, ctx);
      case 'serve':
        return requireHandler(handlers.serve, 'serve')(command.flags, ctx);
      case 'serve-status':
        return requireHandler(handlers.serveStatus, 'serve status')(ctx);
      case 'serve-stop':
        return requireHandler(handlers.serveStop, 'serve stop')(ctx);
      case 'mcp':
        return requireHandler(handlers.mcp, 'mcp')(ctx);
      case 'mcp-manage':
        return requireHandler(handlers.mcpManage, 'mcp 管理族')(command.manage, ctx);
      case 'acp':
        return requireHandler(handlers.acp, 'acp')(ctx);
      case 'dump-config':
        return requireHandler(handlers.dumpConfig, 'dump-config')(command.flags, ctx);
      case 'plugins':
        return requireHandler(handlers.plugins, 'plugins')(command.sub, ctx);
      case 'marketplace':
        return requireHandler(handlers.marketplace, 'marketplace')(command.sub, ctx);
      case 'sessions':
        return requireHandler(handlers.sessions, 'sessions')(command.sub, ctx);
      case 'credentials':
        return requireHandler(handlers.credentials, 'credentials')(command.sub, ctx);
      case 'models':
        return requireHandler(handlers.models, 'models')(command.sub, ctx);
      case 'doors':
        return requireHandler(handlers.doors, 'doors')(command.sub, ctx);
      case 'upgrade':
        return requireHandler(handlers.upgrade, 'upgrade')(ctx);
    }
  };
  try {
    return await invoke();
  } catch (err) {
    // 执行失败档（退 1）——stderr 码身份 + 报文（调用方可判别）
    const line =
      err instanceof Error
        ? 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? `${(err as { code: string }).code}: ${err.message}`
          : err.message
        : String(err);
    env.writeErr(`执行失败（退出码 1）：${line}`);
    return 1;
  }
}

/** 执行器缺席面（统一文案——「命令面已解析、执行器本装配形缺席」诚实告知） */
function requireHandler<Fn extends (...args: never[]) => Promise<number>>(handler: Fn | undefined, label: string): Fn {
  if (handler === undefined) {
    throw new Error(`${label} 执行器未接入（嵌入式/测试安装可缺——完整安装不会出现）`);
  }
  return handler;
}
