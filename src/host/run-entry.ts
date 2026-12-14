/**
 * host/run-entry — `berry run` 单次执行入口装配（批 20b；07 §5 run
 * 权威条文全量兑现）。
 *
 * 定位：CLI 单发的薄编舞层——装配公共段（assembly——与 TUI/serve 同一合成
 * 代码路径）+ tick 双形态预解析 + 会话选取四形 + `cli-run` 通道后端（事件
 * 消费与输出三档）+ max-turns 到帽收场 + 退出码三态。模型循环本体归
 * conversation 驱动，本件零侵入（maxTurns/输出档均为装配层消费位）。
 *
 * 输出三档（07 §5）：
 * - text（缺省）：stdout 只出末条 assistant 文本——CI 管道友好的「问一句得
 *   一句」；run 进行中的 keepalive 与一切诊断走 stderr（stdout 纯净律）。
 * - json：终值单对象（sessionId/status/turns/usage 汇总/durationMs/models
 *   逐模型分解/末条 assistant 文本）一行 NDJSON——机器消费面（聚合器按帧
 *   结账位）；活体增量不出 stdout。
 * - stream：AgentEvent NDJSON 直出（每事件一行）——与 serve 线协议同源的
 *   事件流面；心跳即事件流一员（工具/turn 族事件自带节拍）不另设 keepalive。
 * --no-delta：三档共用的线面退订（message_update 增量滤除；整消息事件仍在）。
 * `-` stdin 哨兵（07 §5 A1——CLI/SDK 进化批）：message 位置参数取 `-` = 自
 * stdin 读全文作消息体（⓪'' 段解析——TTY/空串/超帽 10MiB 三拒均用法错退 2）。
 *
 * 退出码四档（07 §5——B3 第四档改裁）：0 成功收场；1 执行失败（failed·
 * truncated 同档）；2 用法错；**130 中止（aborted——SIGINT 协作中止，
 * 「取消 ≠ 出错」可判别）**。2 档除解析层 argv 执法外，本层再收运行期才能判定的
 * 配置态：tick 行缺席 = jobs 配置漂移（add 过的行被删改）、件缺席形
 * （--no-plugins 下 --tick 不可用）。
 * 铁律：错误路径必及时非零退出（挂死即 P0）。
 *
 * headless 审批无挂死（04 §9 无静默审批）：本后端 capabilities 阻塞原语
 * 全 false——capability false 即不参与竞速；waterfall 无人应答 → 立即
 * unavailable（source='timeout'），run 不挂。
 *
 * --background 记账（04 §5 后台道入口）：起跑前 canAfford('background')
 * 预检（拒在起跑前——零跑零账）；settle 后对本次 run 新增的各 assistant
 * 消息落 llm/usage 底账（deterministic callId `run:<sessionId>:<seq>`——
 * write-behind 批落重试的去重锚点；priority background——聚合只计后台道）。
 *
 * goal 编舞（19c-3 挂账批 #99 全数兑现——驱动侧三件落 driver/assembly）：
 * recordTurn 记账/agent_pre_step 预算复验/轮间沉淀全经 driver 层 seam，本
 * 入口零 goal 感知（三入口统一——TUI/webui/issue 同律零重复挂点）。
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { cwd as processCwd, pid, stderr as processStderr, stdout as processStdout } from 'node:process';
import type { Writable } from 'node:stream';

import type { TSchema } from 'typebox';
import { Value } from 'typebox/value';

import { canonicalWorkspaceRoot } from '../context/index.js';
import type { AgentEvent, EventSource, UiBackend, Usage } from '../contracts/index.js';
import { isStandardMessage } from '../contracts/index.js';
import type { SubmitResult } from '../conversation/index.js';
import { appendForkLineageNotice } from '../conversation/index.js';
import { diagnoseProviderFailure } from '../llm/index.js';
import type { Provider } from '../llm/index.js';
import { FIRE_WALL_TIMEOUT_MS, nextFireAt, realIsPidAlive } from '../../plugins/scheduler/index.js';
import type { JobRow, RunOutcome } from '../../plugins/scheduler/index.js';
import { resolveDataDir } from '../persist/index.js';
import type { SandboxMode } from '../safety/index.js';
import { approvalPresetOf } from '../safety/index.js';

import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import type { RunFlags } from './cli.js';
import type { GoalFace, SchedulerFace, SchedulerTickSettleFace } from './core-plugins.js';
import type { HostRuntime } from './runtime.js';
import type { ConversationStack } from './conversation-stack.js';
import { openWebuiFace } from './webui-bridge.js';
import type { WebuiMountKit, WebuiOpenInfo } from './webui-bridge.js';

/** run 入口选项（main 分派接线 + 测试注入面——stdout/stderr 注入供三档输出断言） */
export interface RunEntryOptions {
  /** 提示词（tick 形为空串——提示词在 jobs 行内，本层经行读取不消费此位） */
  readonly message: string;
  readonly flags: RunFlags;
  /** 工作区锚（缺省 process.cwd()；tick 用户行 cwd 优先于此位） */
  readonly cwd?: string;
  /** 数据目录（HostRuntimeOptions 透传；缺省 resolveDataDir()（env > 缺省两级）） */
  readonly dataDir?: string;
  /** 初始 provider 集（测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（缺省 BERRY_AGENT_MODEL 覆盖律——栈内解析） */
  readonly model?: string;
  /** env 面（缺省 process.env；测试隔离 BERRY_AGENT_MODEL） */
  readonly env?: Record<string, string | undefined>;
  /** 版本串（HostFace 物化位；缺席 = 裸 0.0.0-unknown） */
  readonly version?: string;
  /** 运行时组装后回调（main.ts attachRuntime——信号/崩溃编舞切运行时本体） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** 出站（缺省 process.stdout——text 末条/json 终值/stream NDJSON） */
  readonly stdout?: Writable;
  /** 诊断面（缺省 process.stderr——keepalive/notify/失败文案/--port 披露行） */
  readonly stderr?: Writable;
  /** keepalive 节拍毫秒（text/json 档 stderr 活体行；缺省 5000；测试提速注入位） */
  readonly keepaliveIntervalMs?: number;
  /**
   * --tick 自杀钟毫秒（65 轮件B ②：缺省 FIRE_WALL_TIMEOUT_MS〔30 分钟〕；
   * 引擎 deps.wallTimeoutMs 同源的测试提速注入位——机制同帽源不因注入变语义）。
   */
  readonly tickWallTimeoutMs?: number;
  /** webui 开面回执（`--port` 在场时开面后回调——测试拿实配端口与 token） */
  readonly onWebuiOpen?: (info: WebuiOpenInfo) => void;
  /**
   * `-` stdin 哨兵形（07 §5 A1——CLI/SDK 进化批）：true = message 体自 stdin
   * 读入（EOF 止）覆写 message 位。三拒执法位在本层（读入后才能判的形态：
   * TTY / 空串 / 超帽 10 MiB）——用法错退 2 档。
   */
  readonly stdinMessage?: boolean;
  /** stdin 读入 seam（缺省真 process.stdin 读至 EOF；测试注入替身零真管道依赖） */
  readonly readStdin?: () => Promise<string>;
  /** stdin TTY 判注入面（缺省 process.stdin.isTTY——TTY 拒的测试隔离位） */
  readonly stdinIsTty?: boolean;
}

/** 执行体入参（装配成功后的全流程——闭包减参） */
interface ExecuteContext {
  readonly options: RunEntryOptions;
  /** 解析后的输出档（缺省 text 单源化——各步共用） */
  readonly outputFormat: 'text' | 'json' | 'stream';
  readonly out: Writable;
  readonly err: Writable;
  readonly runtime: HostRuntime;
  readonly stack: ConversationStack;
  /** 装配产物共享根作用域（插件服务面 tryGet 位） */
  readonly scope: AssemblySuccess['scope'];
}

/**
 * run 主入口：装配 → 执行体 → 六步退出序 → 退出码。装配失败两档呈报同
 * serve-entry（crashed = 意外异常，crash.log 已在装配件内写；干净退出档 =
 * 启动失败——单活跃机/开库/启用清单损坏）。一切执行体异常 = 崩溃取证 +
 * 退 1；shutdown 恒走（幂等——早退路径与信号路径同享 closer 保证）。
 */
export async function runRunEntry(options: RunEntryOptions): Promise<number> {
  const out = options.stdout ?? processStdout;
  const err = options.stderr ?? processStderr;
  const outputFormat = options.flags.outputFormat ?? 'text';

  // —— 装配公共段（批 19a-3 迁 assembly 件——与 TUI/serve 同一合成代码路径：
  // 运行时→logger→共享根→栈→**插件装载**〔core 注册表 + enabled.yaml 真跑〕；
  // --ephemeral → memory 形零落盘；--read-only → 沙箱档 read-only 单发覆盖；
  // --preset <名> → 权限预设两旋钮逐次覆盖（ap-3——逐次生效不写盘，与
  // --read-only 在解析层互斥；来源标注随旋钮注入供 /approval status 呈现）——
  const assembly = await assembleHostStack({
    runtime: {
      // dataDir 缺省显式解析（75 轮件2——读侧修真，dump-config 74 轮件4 同形）：
      // `?? resolveDataDir()` 恒在场（env 梯子 BERRY_AGENT_DATA_DIR 由此接通）。
      // 修前条件展开形在 main 分派不传 dataDir 时整键省略 + ephemeral 置
      // memory:true → runtime memory 形 dataDir 折 null → enabled.yaml/装机
      // 账本/settings/toolPolicy 读侧整跳——ephemeral 单发以出厂配置执行
      // （用户显式禁用的插件照跑），接口注记自述「缺省 resolveDataDir()」与
      // 实现 divergence（同病三件套：plugins list obs-c / dump-config 74 轮
      // 件4 / 本位）。ephemeral 形 = memory + 真数据目录读侧同构诊断形（主库
      // :memory: 零落盘不占标记；写侧零落盘门控见 assembly/plugin-boot/
      // persist 各跳过位注释——「零落盘单发——会话不落库不留痕」07 §5 旗标块）
      dataDir: options.dataDir ?? resolveDataDir(),
      ...(options.flags.ephemeral ? { memory: true } : {}),
    },
    noPlugins: options.flags.noPlugins,
    // 快速试件透传（--plugin-file——03 §7 生态启动批 eco-3a；缺席形省键）
    ...(options.flags.pluginFile !== undefined ? { pluginFile: options.flags.pluginFile } : {}),
    ...(options.flags.pluginFlags !== undefined ? { pluginFlags: options.flags.pluginFlags } : {}), // B4 旗标值穿线
    debug: options.flags.debug,
    version: options.version ?? '0.0.0-unknown',
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.flags.readOnly
      ? { sandboxMode: (): SandboxMode => 'read-only', sandboxModeSource: 'CLI --read-only' }
      : options.flags.preset !== undefined
        ? {
            sandboxMode: (): SandboxMode => approvalPresetOf(options.flags.preset!)!.sandboxMode,
            sandboxModeSource: `CLI --preset ${options.flags.preset}`,
            approvalPolicy: approvalPresetOf(options.flags.preset!)!.approvalPolicy,
            approvalPolicySource: `CLI --preset ${options.flags.preset}`,
          }
        : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
  });
  if (!assembly.ok) {
    err.write(`${assembly.crashed ? `run 执行失败：${assembly.message}` : assembly.message}\n`);
    return assembly.exitCode;
  }
  const { runtime, stack, scope }: AssemblySuccess = assembly;
  // auto-approve 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：无人值守入口写 stderr 一行（stdout 纯净律；文案与 TUI 诊断行同源）
  if (assembly.approvalPolicyNotice !== undefined) err.write(`${assembly.approvalPolicyNotice}\n`);

  let exitCode = 1;
  try {
    exitCode = await executeRun({ options, outputFormat, out, err, runtime, stack, scope });
  } catch (error) {
    runtime.writeCrashLog(error); // 崩溃取证先行（memory 形跳过——件内语义）
    err.write(`run 执行失败：${error instanceof Error ? error.message : String(error)}\n`);
    exitCode = 1;
  }
  // 六步退出序（幂等——manager 拆解/write-behind flush 必达；信号路径已走
  // shutdown 时同调无副作用）
  await runtime.shutdown().catch(() => {});
  // 落盘失败折非零退出码（05 §6.3#6「flush 失败 = 退出非零码」；十六役补扫
  // N3 余位接线——③ flush / ⑥ close 吞错续行后由此位如实上报，不再零码假绿）
  if (exitCode === 0 && runtime.shutdownFlushFailure?.() !== undefined) exitCode = 1;
  return exitCode;
}

/** 执行体（装配成功后的全流程——一切 return 即本 run 的退出码） */

/** --output-schema 根 type 值域（JSON Schema 基本类型七值——07 §5 定形注⑥值域笔） */
const SCHEMA_ROOT_TYPE_VALUES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);

/** `-` stdin 哨兵形的输入帽（07 §5 A1——10 MiB 按 UTF-8 字节计；claude/gemini 管道帽对齐） */
const STDIN_MESSAGE_CAP_BYTES = 10 * 1024 * 1024;

/**
 * headless 审批行的命令文本尾注（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 主控补充注 ④：
 * 升权单问后 stderr 审批行补命令文本〔取 `toolCall.arguments.command`〕——否则只剩「沙箱升权
 * …」摘要）：ask 携工具级明细且 command 为字符串时追加 ` · 命令：<一行化命令>`（内部空白折叠
 * ——stderr 一行制）；其余请求空串（摘要本身已载动作）。诊断道文案（日志行——不在话术律射程）。
 */
function approvalCommandNote(request: { readonly toolCall?: { readonly arguments: Record<string, unknown> } }): string {
  const command = request.toolCall?.arguments?.command;
  return typeof command === 'string' ? ` · 命令：${command.replace(/\s+/g, ' ')}` : '';
}

/** 真形态 stdin 全文读入（EOF 止——缺省 readStdin seam 的真身；TTY 形在调用前已拒） */
function readAllStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

async function executeRun(ctx: ExecuteContext): Promise<number> {
  const { options, outputFormat, out, err, runtime, stack, scope } = ctx;
  const flags = options.flags;

  // —— ⓪' --output-schema 文件级坏形预检（07 §5 落码定形注②〔2026-09-15 批〕：
  // 不可读 / 非合法 JSON / 根非「带 type 字段对象」/ 根 type 值域外（⑥值域笔
  // 2026-09-15 补批——typebox 对未知 kind 恒真故须预拦）四形 = 用法错退 2，执
  // 行前拦——零会话创建零提交零 tick claim 残账（冷读②钉位：本段先于 ① tick
  // 预解析）。typebox Check 级失配不在此拦——那是模型输出的事，属收场校验档
  // 退 1〔定形注④〕；根形收窄（Union/Intersect 根不做）见定形注⑦——
  let schemaDoc: TSchema | undefined;
  let schemaRaw: string | undefined;
  if (flags.outputSchema !== undefined) {
    try {
      schemaRaw = readFileSync(flags.outputSchema, 'utf8');
    } catch (error) {
      err.write(
        `--output-schema 文件不可读：${flags.outputSchema}（${error instanceof Error ? error.message : String(error)}）\n`,
      );
      return 2;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(schemaRaw);
    } catch {
      err.write(`--output-schema 文件非合法 JSON：${flags.outputSchema}\n`);
      return 2;
    }
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed) ||
      typeof (parsed as { type?: unknown }).type !== 'string'
    ) {
      err.write(`--output-schema 根须为带 type 字段的 JSON 对象（schema 文档形——v1 根形收窄见 usage）\n`);
      return 2;
    }
    // 根 type 值域执法（07 §5 定形注⑥值域笔——2026-09-15 补批）：typebox 对
    // 未知 kind 的 Check 恒真——域外值（手误形如 "objekt"）会使收场校验空转
    // 零告警，故文件级预检同用法错退 2 拦；嵌套层未知 type 深验不在 v1 射程
    //（与根形收窄同理留界）
    if (!SCHEMA_ROOT_TYPE_VALUES.has((parsed as { type: string }).type)) {
      err.write(
        `--output-schema 根 type 值域外："${(parsed as { type: string }).type}"（须为 object/array/string/number/integer/boolean/null 之一——手误形请核拼写）\n`,
      );
      return 2;
    }
    schemaDoc = parsed as TSchema;
  }

  // —— ⓪'' stdin 哨兵解析（07 §5 A1——CLI/SDK 进化批 2026-11-09）：`-` 位参
  //（`--` 终结符之前的位置参数位——parse 层已裁）→ 读 stdin 全文（EOF 止）作
  // message 体。执行序 = --output-schema 文件级预检先行（⓪' 段在上）、stdin
  // 读入后置——拒路径零 stdin 读副作用（管道已吞的输入由上游重发，本进程不
  // 抽走）。三拒执法位在本段（读入后才能判的形态，用法错退 2 档——
  // --output-schema 文件级坏形同款）：① stdin 为 TTY（无管道对端——形态误用，
  // --sdk-port 前台拒族同族）；② 读入空串（EOF 即空 = 管道上游缺输出形——
  // 与 argv 空串拒律同蒙）；③ 超 10 MiB 帽（UTF-8 字节计——claude/gemini 管道
  // 帽对齐）。tick 形结构性不到本段（parse 层 --tick × 位参互斥已拦），
  // flags.tick 防御位保持。读入失败（管道断裂 EPIPE 等）= 用法错同档退 2
  //（输入形不完整——fail-loud 不静默降级空串）——
  let runMessage = options.message;
  if (options.stdinMessage === true && flags.tick === undefined) {
    const isTty = options.stdinIsTty ?? process.stdin.isTTY === true;
    if (isTty) {
      err.write(
        '`-` 需要管道输入（当前 stdin 是终端，没有可读内容）——用法：berry run - < file.md 或 cat file.md | berry run -\n',
      );
      return 2;
    }
    let text: string;
    try {
      text = await (options.readStdin ?? readAllStdin)();
    } catch (error) {
      err.write(`stdin 读入失败：${error instanceof Error ? error.message : String(error)}\n`);
      return 2;
    }
    if (text === '') {
      err.write('stdin 读入为空（管道上游无输出——空提示词不可执行；检查上游命令是否产出了内容）\n');
      return 2;
    }
    if (Buffer.byteLength(text, 'utf8') > STDIN_MESSAGE_CAP_BYTES) {
      err.write(`stdin 输入超过 10 MiB 上限（按 UTF-8 字节计）——超长内容请分段提交，或落盘后在消息中以路径引用\n`);
      return 2;
    }
    runMessage = text;
  }

  // —— ⓪ tick settle 记账位（04 §12 无人值守执行链定形注律 3 乙案侧——
  // 2026-09-13 全面复盘修复批：乙案让位律原单向兑现——子进程读行让位而自跑
  // 零占用记账、收场零结算（lastOutcome 不落账/last_fire_at 不推进/僵行清扫
  // 空转）。本批兑现双向：起跑 claim（activePid = 本 CLI pid——引擎侧跨进程
  // 在飞判定与僵行清扫由此见本实例）+ 收场 settle（真跑 settleFire 三笔推进
  // / 零跑 gated settleGated 只推进 next）。乙案形态引擎不在环——CLI 是该
  // fire 的唯一记账方；65 轮件B：唯一记账方也是唯一墙钟执法方——claim 同
  // 拍自挂自杀钟（定形注④乙案形，见 wallGuard 注）——
  let tickJob: { dao: SchedulerTickSettleFace; row: JobRow; firedAt: string } | undefined;
  /**
   * 自杀钟（65 轮件B ②——04 §12 无人值守执行链定形注④〔65 轮件B 批注〕：
   * 引擎不在环形态〔cron 直起 `run --tick`〕下墙钟执法者 = 子进程自身）：
   * claim 同拍挂 FIRE_WALL_TIMEOUT_MS 同源钟（测试经 tickWallTimeoutMs 注入
   * 提速——引擎 deps.wallTimeoutMs 同形），到点协作中止当前 run + settle
   * timeout 终态。缺位实害 = 合法超帽长跑被他实例让位律/残账检查判「超钟
   * 残账」清占用并发起跑——同一 fire 双跑。正常收场与各早退路径全经
   * settleTick 清钟（单点）；崩溃/信号路径不达结算——钟 unref 悬挂不拖
   * 进程退出（与 claim 残账同由僵行清扫兜底）。
   */
  let wallGuard: ReturnType<typeof setTimeout> | undefined;
  /** 自杀钟已响位（⑨' settle 折 timeout 判据——引擎 kill→settle 的 reason 覆写同律） */
  let wallFired = false;
  /** 自杀钟中止目标（③ 会话选定后落值——钟响即 interrupt 本会话） */
  let wallGuardSessionId: string | undefined;
  /** 结算单点（单笔幂等——settle 后再呼零副作用；非 tick 形恒零副作用） */
  const settleTick = (outcome: RunOutcome): void => {
    if (tickJob === undefined) return;
    // 清钟在先（一切结算路径的公共尾——settle 即 fire 收场，钟已无执法对象）
    if (wallGuard !== undefined) {
      clearTimeout(wallGuard);
      wallGuard = undefined;
    }
    const { dao, row, firedAt } = tickJob;
    tickJob = undefined;
    const nowIso = new Date().toISOString();
    // next 从结算时刻取下一刻（错过不重放同律——引擎 settle 段同锚）
    const next = nextFireAt(row.schedule, new Date(nowIso));
    if (outcome.reason === 'gated') {
      dao.settleGated(row.name, outcome, next, nowIso);
    } else {
      dao.settleFire(row.name, firedAt, outcome, next, nowIso);
    }
    // claim 清账（settle 对偶——settleFire/settleGated 不动 active_pid 列，本侧补清）。
    // 条件清账（68 轮批注丙 + 69 轮补笔——清账对偶律·收场位）：期望值 = 本 CLI
    // 判占 pid（--tick 腿记账恒本 pid——claim 与起跑覆写同值）；changes=0 即占用
    // 已易主（run 期他实例对死/超钟残账条件判占接管落新 pid）——留新占用不抹
    //（被抹后该实例真在飞而行面 idle → 第三进程再判占同名双跑）。
    // 清账吞错（21 轮件10——与 rollbackTickClaim 同律）：清账瞬态错不翻退出码
    //（不吞已结算结局），残留账由跨进程「死/超钟不拦」+ 引擎侧僵行清扫自愈
    try {
      if (!dao.clearActiveIf(row.name, pid, nowIso)) {
        err.write(`--tick 收场清账让位（任务 ${row.name}——占用已易主，留新占用不抹）\n`);
      }
    } catch (clearError) {
      err.write(
        `--tick 收场清账失败（任务 ${row.name}——残留占用由引擎僵行清扫自愈）：${clearError instanceof Error ? clearError.message : String(clearError)}\n`,
      );
    }
  };
  /** tick 行早退收账（claim 后 run 未起跑形——spawn 形落账诚实记「没起来」） */
  const abortTick = (error: string): void => {
    settleTick({
      trigger: 'cron',
      reason: 'spawn',
      error: error.slice(0, 200),
      finishedAt: new Date().toISOString(),
    });
  };

  // —— ① tick 形预解析（jobs 行读取 + goal 挂钟行 wake 判定先行——提示词与
  // 会话归属都可能来自行内，须在会话选取前定形）；message 初值 = stdin 哨兵
  // 解析产物（⓪'' 段——非哨兵形即 options.message 原文）——
  let message = runMessage;
  let cwdAnchor = options.cwd ?? processCwd();
  let goalSessionId: string | undefined; // goal 挂钟行：提交目标 = goal 绑定会话
  if (flags.tick !== undefined) {
    const schedFace = scope.tryGet<SchedulerFace>('scheduler');
    if (schedFace === undefined) {
      err.write('--tick 需要 core:scheduler 插件（--no-plugins 或插件被禁用时不可用）\n');
      return 2;
    }
    const row = schedFace.service.getJob(flags.tick);
    if (row === undefined) {
      // 行缺席 = 配置漂移档（add 过的行被删/改名——cron/引擎侧 argv 过期）
      err.write(`--tick 找不到任务「${flags.tick}」（jobs 表无此行——可能已被删改；/tick list 可查看现有任务）\n`);
      return 2;
    }
    // —— 行启停位判（十六役补扫 N26）：OS cron 命令段恒带 --read-only（新旧
    // 世代条目同形）——以该旗标辨 cron 载体形。registrar 缺席期（env 翻转/
    // unset 后的进程里 disable 不摘 crontab）残留条目按 cron 节奏继续起本
    // 子进程，把用户明确停用的任务复活执行——此处诚实 gated 跳过记结局
    // （引擎 job_disabled 闸同律：不动 last_fire_at、next 原样）。纯手动形
    // （不带 --read-only 的 run --tick）不判——用户显式意图不走闸（/tick run
    // 同律），恢复路径在 stderr 指路。
    if (!row.enabled && flags.readOnly) {
      const nowIso = new Date().toISOString();
      // next 现算（04 §12 律 3 67 轮批注乙 S3）：停用跳过形不携行快照 next
      // 回写——停用行快照常为 null/陈旧 due 值，原样回写与恢复期（enable 后）
      // 胜者结算竞速会回退 next；enabled=0 行 due 面不消费该列，现算无害
      schedFace.dao.settleGated(
        row.name,
        {
          trigger: 'cron',
          reason: 'gated',
          gate: 'job_disabled',
          error: '任务行处于停用态——残留 OS cron 条目触发，诚实跳过',
          finishedAt: nowIso,
        },
        nextFireAt(row.schedule, new Date(nowIso)),
        nowIso,
      );
      err.write(
        `--tick 行「${row.name}」处于停用态——跳过执行（恢复：/tick enable ${row.name}；手动跑一次：/tick run ${row.name}）\n`,
      );
      return 0;
    }
    // —— 让位律（u-2 定形注③乙案并存窗子进程侧腿——与引擎 fire 前跨进程
    // 在飞判定双向对称）：行 activePid 非空非己且活体未超墙钟 = 宿主甲案/
    // 他乙案实例真在飞 → 本子进程诚实让位（yielded 结局、next 现算推进〔67
    // 轮批注乙 S3——不携行快照陈旧 past-due 值回写，防回退占用方刚推进的
    // 新 next 致行立即再 due 双跑窗〕、不动 last_fire_at、退出码 0——让位非
    // 失败零新错误码）；死残账（占位进程已死）与超钟残账（活+超墙钟——pid
    // 复用误判险不 yield）不在此清——经下方条件判占原子接管（接管败 = 他
    // 实例竞速先占，让位收口）。跨进程不 kill（pid 复用误杀险——「执行前
    // 抢占」条款对跨进程实例不越权）；残账兜底 = 引擎侧 start 僵行清扫。
    if (row.activePid !== null && row.activePid !== pid) {
      const nowIso = new Date().toISOString();
      const startedAtMs = row.activeStartedAt !== null ? Date.parse(row.activeStartedAt) : 0;
      if (realIsPidAlive(row.activePid) && Date.now() - startedAtMs <= FIRE_WALL_TIMEOUT_MS) {
        const outcome: RunOutcome = {
          trigger: 'cron',
          reason: 'yielded',
          error: `另一实例正在运行（PID ${row.activePid}）——本实例退出，不重复执行`,
          finishedAt: nowIso,
        };
        schedFace.dao.settleGated(row.name, outcome, nextFireAt(row.schedule, new Date(nowIso)), nowIso);
        err.write(`--tick 行「${row.name}」另一实例正在运行（PID ${row.activePid}）——本实例退出\n`);
        return 0;
      }
    }
    // —— 条件判占（67 轮批注乙——claim 先行）：判定过即条件 UPDATE 原子
    // 判占（期望值 = 让位判定基面 row.activePid：null = 空面首占；死/超钟
    // 残账 = 在册旧值接管——WHERE 带期望值，changes=1 即胜者），移 goal/
    // 用户分支与 wake 判定之前。修前 claim 在 goal wake（读全量会话日志
    // 百 ms-秒级窗）之后，与引擎侧读行判定互不盖对方唤醒段 → check-then-act
    // 双穿、activePid 恒空双双 landed 同 goal 会话双进程双 run。SQLite 单写
    // 者下两 UPDATE 串行恰一胜者；负者让位收口不双跑。
    const claimAt = new Date().toISOString();
    if (!schedFace.dao.claimActive(row.name, pid, claimAt, claimAt, row.activePid)) {
      const outcome: RunOutcome = {
        trigger: 'cron',
        reason: 'yielded',
        error: '另一实例已判占（activePid 竞速）——本实例退出，不重复执行',
        finishedAt: claimAt,
      };
      schedFace.dao.settleGated(row.name, outcome, nextFireAt(row.schedule, new Date(claimAt)), claimAt);
      err.write(`--tick 行「${row.name}」另一实例已判占（activePid 竞速）——本实例退出\n`);
      return 0;
    }
    /**
     * 判占回卷单点（67 轮批注乙）：claim 后一切早退形（goal 件缺席/续接旗标
     * 不兼容/wake 抛错/wake 未落地）公共尾——清账（claim 对偶；清账失败留痕
     * 不吞结算，残留占用由引擎侧僵行清扫自愈）+ gated 结算（next 现算——行
     * 不永 due 反复过判占面）。非真跑不动 last_fire_at（gated 同律）。
     * 条件清账（68 轮批注丙——清账对偶律）：期望值 = 本 CLI 判占 pid——claim
     * 后 wake 窗内他实例（引擎/他 CLI）可对死/超钟残账条件判占接管落新 pid，
     * 修前无条件清账抹其新 claim（被抹后该实例真在飞而行面 idle → 第三进程
     * 再判占同名双跑）；changes=0 即易主——留新占用不抹（留痕），结算照走。
     */
    const rollbackTickClaim = (error: string): void => {
      const rollbackAt = new Date().toISOString();
      try {
        if (!schedFace.dao.clearActiveIf(row.name, pid, rollbackAt)) {
          err.write(`--tick 判占回卷清账让位（任务 ${row.name}——占用已易主，留新占用不抹）\n`);
        }
      } catch (clearError) {
        err.write(
          `--tick 判占回卷清账失败（任务 ${row.name}——残留占用由引擎僵行清扫自愈）：${clearError instanceof Error ? clearError.message : String(clearError)}\n`,
        );
      }
      schedFace.dao.settleGated(
        row.name,
        { trigger: 'cron', reason: 'gated', error: error.slice(0, 200), finishedAt: rollbackAt },
        nextFireAt(row.schedule, new Date(rollbackAt)),
        rollbackAt,
      );
    };
    if (row.builtin && row.name.startsWith('goal-')) {
      // goal 挂钟行：wake 判定先行（重绑护栏/唤醒预算/停滞硬停全在 goal 服务
      // 单源裁决）；goal 会话由裁决选取——续接族旗标显式拒（不静默忽略）
      const goalFace = scope.tryGet<GoalFace>('goal');
      if (goalFace === undefined) {
        // 判占回卷（67 轮批注乙）：claim 已落——早退必须清账 + gated 结算
        //（修前 claim 前早退零结算；占位滞留即死账——他实例让位误判 + 僵行
        // 清扫窗内行饿死）
        rollbackTickClaim('goal 定时行存在但 core:goal 插件未安装——配置不一致（goal 唤醒不可用，判占已回卷）');
        err.write('goal 定时行存在但 core:goal 插件未安装——配置不一致（goal 唤醒不可用）\n');
        return 2;
      }
      if (flags.session !== undefined || flags.continueLatest || flags.fork !== undefined) {
        // 判占回卷（67 轮批注乙）：同上——claim 后早退公共尾
        rollbackTickClaim('--tick goal 定时行与 --session/--continue/--fork 不兼容（goal 会话由唤醒机制自动选定）');
        err.write('--tick goal 定时行与 --session/--continue/--fork 不兼容（goal 会话由唤醒机制自动选定）\n');
        return 2;
      }
      const goalId = row.name.slice('goal-'.length);
      // wake 兜错（65 轮件B ①——04 §12 65 轮件A 批注「两腿同律」句的 CLI 侧
      // 腿）：wake 判定链抛错（行漂移形 dao 缺行等——读史失败族由 goal 件
      // 折 landed=false，此处兜其余一切 reject）裸 await 会直穿整 CLI——
      // 行零结算（无 gated 记账、next 不推进），cron 每轮照起照炸。失败折
      // 诚实 gated 结局（与下方不落地分支同形：gated + next 推进）+ stderr
      // 诚实句 + 退 0（判定失败非执行失败——零跑零账同档）。
      let decision: Awaited<ReturnType<typeof goalFace.service.wake>>;
      try {
        decision = await goalFace.service.wake(goalId, {
          // tick 载体即挂钟等价触发（CLI 手点与引擎 spawn 同 argv 不可分——归
          // clock 道落账，归因串带行名可审计）
          trigger: 'clock',
          attribution: `tick:${row.name}`,
        });
      } catch (error) {
        const wakeFailure = error instanceof Error ? error.message : String(error);
        // 判占回卷（67 轮批注乙）：claim 先行移 wake 前——兜错形补清账对偶
        rollbackTickClaim(`goal「${goalId}」唤醒判定失败（${wakeFailure}）`);
        err.write(`goal「${goalId}」唤醒判定失败：${wakeFailure}\n`);
        return 0;
      }
      if (!decision.landed) {
        // 诚实零跑：不落即本轮无事（inactive/stalled/wake_budget 各由 message
        // 说明）——零跑零账退 0。gated 结局照记 + next 推进（2026-09-13 修复批：
        // 引擎侧 spawnGoalRow gated 同律——乙案此前零 settle，行永 due 反复过
        // wake 判定面）；判占回卷（67 轮批注乙）：claim 先行补清账对偶
        rollbackTickClaim(`goal「${goalId}」本轮未唤醒（${decision.reason}）`);
        err.write(`goal「${goalId}」本轮未唤醒（${decision.reason}）：${decision.message}\n`);
        return 0;
      }
      message = row.prompt; // 挂钟行 prompt = promptSnapshot 落账形
      goalSessionId = decision.goal.sessionId;
    } else {
      // 用户任务行：prompt 即提交文本；行内 cwd 锚优先（任务的工作区语义）
      message = row.prompt;
      if (row.cwd !== null) cwdAnchor = row.cwd;
    }
    // 起跑记账覆写（律 3 乙案侧——2026-09-13 修复批 + 67 轮批注乙 + 69 轮补笔）：
    // 判占已于上方 claimActive 原子落账（本 pid 在册），此处覆写自占位——承重
    // 面在 activeStartedAt 刷新为 run 起跑时刻（判占时刻先于 goal wake 判定窗，
    // 自杀钟/他实例让位律的超钟判据须锚 run 起跑而非判占）。条件自覆写（69
    // 轮补笔——清账对偶律·自覆写写位）：claim→此处窗内他实例可对死/超钟残账
    // 条件判占接管落新 pid，修前无条件 setActive 会抹其新 claim——覆写走
    // claimActive(expect=己 pid) 条件形（WHERE active_pid = pid 与 setActive
    // 同写同参）；changes=0 即易主——记账缺席留痕后照跑（run 语义不变：本腿
    // 记账是观察面非判占面，判占已由上方落定），收场清账对偶 clearActiveIf(
    // pid) 同失配弃清（双弃清——新占用保住不抹）。此后本 run 期引擎侧跨进程
    // 在飞判定见他实例让位、kill -9 残账由僵行清扫回收（让位律由单向变双向
    // 真值）。收场对偶在 ⑨ settleTick。
    const firedAtIso = new Date().toISOString();
    if (!schedFace.dao.claimActive(row.name, pid, firedAtIso, firedAtIso, pid)) {
      err.write(`--tick 起跑记账让位（任务 ${row.name}——占用已易主，记账缺席；收场清账将失配弃清）\n`);
    }
    tickJob = { dao: schedFace.dao, row, firedAt: firedAtIso };
    // 自杀钟挂钟（claim 同拍——与 activeStartedAt 同钟同帽源：他实例让位律/
    // 残账检查以起跑钟 + FIRE_WALL_TIMEOUT_MS 判超帽清占用照跑，本实例必须
    // 保证到点已停——否则「活+超钟」被清占用即同一 fire 双跑）。到点协作
    // 中止当前 run（scheduler-tick kill 形同源 stack.interrupt——定形注④
    // 甲案形；跨进程自杀不可达，子进程内协作中止即乙案 kill 等价）。
    wallGuard = setTimeout(() => {
      wallFired = true;
      if (wallGuardSessionId !== undefined) stack.interrupt(wallGuardSessionId);
    }, options.tickWallTimeoutMs ?? FIRE_WALL_TIMEOUT_MS);
    wallGuard.unref?.(); // 崩溃/信号路径不清钟——不拖进程生命周期（keepalive 同律）
  }

  // —— ② --background 预检（04 §5 后台道预算闸门——拒在起跑前，零跑零账）——
  if (flags.background && !stack.llm.canAfford('background')) {
    // tick 形同步 gated 落账（2026-09-13 修复批：引擎 daily_budget 门同律——
    // 非真跑不动 last_fire_at、next 照推进；非 tick 形 settleTick 零副作用）
    settleTick({
      trigger: 'cron',
      reason: 'gated',
      gate: 'daily_budget',
      error: '当日后台道预算不可负担（canAfford 假）',
      finishedAt: new Date().toISOString(),
    });
    err.write('当日后台道预算已尽（LLM_BUDGET_EXCEEDED 语义——后台日池已满）：明日再跑或去 --background 走前台道\n');
    return 1;
  }

  // —— ③ 会话选取四形（缺省 = 新建——「每次 run 默认新会话」07 §5；goal 挂钟
  // 行的会话由 wake 裁决先行，此处只幂等 open 落驱动）——
  const workspaceRoot = canonicalWorkspaceRoot(cwdAnchor);
  let sessionId: string;
  if (goalSessionId !== undefined) {
    try {
      sessionId = stack.manager.open(goalSessionId).sessionId; // 幂等——goal 绑定会话续接
    } catch (error) {
      abortTick('goal 会话打开失败');
      err.write(`goal 会话打开失败：${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
  } else if (flags.session !== undefined) {
    try {
      sessionId = stack.manager.open(flags.session).sessionId; // missing 即 throw（fail-loud）
    } catch {
      abortTick('--session 会话不存在');
      err.write(`--session 会话不存在：${flags.session}\n`);
      return 1;
    }
  } else if (flags.continueLatest) {
    // 与无参 TUI 同源选取键：cwd 归一根取最新——有则续接无则新建
    sessionId = stack.openStartupSession(cwdAnchor).sessionId;
  } else if (flags.fork !== undefined) {
    // 分叉目标：显式 id 或 cwd 最新；边界快照缺省 lastClosedBoundary
    let sourceId = flags.fork.id;
    if (sourceId === undefined) {
      const [latest] = stack.manager.list({ workspaceRoot, limit: 1 });
      if (latest === undefined) {
        abortTick('--fork 无源会话');
        err.write('--fork 未带 id 且当前工作区无既有会话——无从分叉\n');
        return 1;
      }
      sourceId = latest.id;
    }
    let forked: Awaited<ReturnType<typeof stack.manager.fork>>;
    try {
      forked = await stack.manager.fork(sourceId);
    } catch (error) {
      abortTick('--fork 失败');
      err.write(`--fork 失败：${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
    if (forked.status === 'vetoed') {
      // session_before_fork 钩子否决——非错误路径但 run 无法进行（退 1 执行失败档）
      abortTick('--fork 被钩子否决');
      err.write(`--fork 被钩子否决：${forked.reason}\n`);
      return 1;
    }
    sessionId = forked.sessionId;
    // 分叉血缘 notice（07 L283 R187——run --fork 同接 conversation 层单源 helper：
    // CLI 分叉的会话续接进 TUI 同样有血缘块；落点在消费位非 fork 体内〔05 §5.2
    // 露头契约〕，父题取 manager 展示题读面——父无题只给短 id）
    const forkParentTitle = stack.manager.displayTitleOf(sourceId);
    appendForkLineageNotice(forked.driver.session, {
      parentId: sourceId,
      ...(forkParentTitle !== undefined ? { parentTitle: forkParentTitle } : {}),
    });
  } else {
    sessionId = stack.manager.create({ workspaceRoot }).sessionId;
  }
  // 自杀钟中止目标落值（③ 尾——会话已选定，此后钟响即 interrupt 本会话）。
  // 钟在提交前先响的病理形不在即刻补 interrupt——此刻 run 未起跑（无
  // activeController 且 kick 未入队，interrupt 落 idle no-op 即请求丢失）；
  // 由 ⑥ 提交后的 wallFired 迟到消费位统一兜（见 submit 后 latch）
  if (flags.tick !== undefined) {
    wallGuardSessionId = sessionId;
  }

  // —— ④ --port 咬合（18a-3' 三入口咬合——run 形与 serve 前台同段：面与 run
  // 并存双活，closer 挂退出序；sdk 件缺席 = warn 不开面〔件禁用语义族〕）——
  if (flags.port !== undefined) {
    const sdkKit = scope.tryGet<{ readonly createFace: unknown }>('sdk-http-face');
    if (sdkKit === undefined) {
      err.write('warn：Web 界面组件未安装——--port 不生效（不影响本次运行）\n');
    } else {
      const mountKit = scope.tryGet<WebuiMountKit>('webui-face-mount');
      try {
        await openWebuiFace({
          stack,
          runtime,
          port: flags.port,
          // B-3（A-4/B2 收口）：run --port 形 toolsOf 诚实缺席——executeRun
          // 作用域无 boot 句柄（装配产物经 ctx 收窄传递）；hello capabilities
          // .tools 此面恒空表（快照语义注记允许——聚合器主探测面 = serve/daemon）
          ...(mountKit !== undefined ? { mountKit } : {}),
          ...(options.onWebuiOpen !== undefined ? { onOpen: options.onWebuiOpen } : {}),
        });
      } catch (error) {
        // 开面失败（如端口占用 EADDRINUSE）= 预期内环境态——干净呈报不写 crash.log
        abortTick('--port 开启失败');
        err.write(`--port 开启失败：${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
      }
    }
  }

  // —— ⑤ 事件消费位聚合态（onEnvelope 回调写、settle 段读——单后端单 run 单线程）——
  let turnsEnded = 0;
  let truncated = false; // --max-turns 到帽收场语义位（CLI 级——run 本体仍 aborted）
  let lastAssistantText: string | undefined;
  // 续写链拼接位（04 §2 L86 ④ 2026-12-14 批）：同一回复经 source='length-continuation' 串联多段 assistant 时
  // 正序拼接为完整最新回复——防 headless 文本档 / lastMessage 只写出尾段
  let lastAssistantChain = '';
  let lastAssistantChainPending = false;
  // 末条 assistant 消息是否含 ≥1 个 text 块（零 text 块收场 = 仅 thinking 块——
  // --output-schema 校验靶不存在的判据位：文本过滤产物为空串 ''（非 undefined），
  // 不能用 lastAssistantText !== undefined 简化判——07 §5 定形注④）
  let lastAssistantHadText = false;
  const usageSum: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  // A2 逐模型 usage 分解（07 §5——CLI/SDK 进化批）：键 = `<provider>/<model>`
  //（实录源 = assistant/message 响应实录位〔05 §1.1〕；实录缺席归
  // `<unknown>/<unknown>` 键如实呈现不折叠）；值与 usage 汇总位同 accumulate
  // 语义——聚合器按 models 结账与按汇总位结账口径恒等，零第二口径
  const usageByModel = new Map<string, Usage>();

  // —— 预填表消费基建（B3——07 §5 预填块：prefillOf 缺席 = 审批位维持旧形
  // capability false；匹配 = 全等或 `前缀*` 通配、倒扫首中即后条胜出）——
  const prefillOf = flags.answers !== undefined && flags.answers.length > 0 ? () => flags.answers : undefined;
  const matchPrefill = (pattern: string, toolName: string | undefined): boolean => {
    if (toolName === undefined) return false;
    if (pattern.endsWith('*')) return toolName.startsWith(pattern.slice(0, -1));
    return toolName === pattern;
  };

  const backend: UiBackend<never> = {
    id: 'cli-run',
    // 阻塞原语全 false：headless 单发无人在屏——capability false 即不参与竞速
    //（04 §9 无静默审批：waterfall 无人应答立即 unavailable，run 不挂死）。
    // **审批位例外（B3——07 §5 预填块）**：--answers 在场时翻 true——预填表
    // 即「应答者在场」的机器形（命中即答；无命中本后端投 unavailable 票交
    // 棒，fail-closed 语义不破——预填不是免问是答案侧）
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: prefillOf !== undefined,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true, // stdout 消费者在场（管道/重定向/TTY 皆观众）
    notify: (text, nOpts) => {
      // stdout 纯净律：通知恒走 stderr；warn/error 带档前缀（人读分级）
      const prefix = nOpts?.level === 'warn' || nOpts?.level === 'error' ? `[${nOpts.level}] ` : '';
      err.write(`${prefix}${text}\n`);
    },
    // —— 审批预填消费位（B3——07 §5 预填块：askApproval 先查预填表——命中
    // 即答、无命中投 unavailable 票交棒〔先 notify 摘要保持可见性——后端
    // 翻 capability 后 ui-core 不再 notify 化兜底，冷读闸 N-2 补腿〕）。匹配
    // = 工具名全等或 `前缀*` 通配；后条胜出（解析序即优先序——倒扫首中）。
    // **always → 'approve'**（B-4 清偿形：预填 always 只做会话内粘性——
    // 「每次同工具都批」的粘性等效由预填表逐 ask 命中实现；策略表落写与
    // 粘性账两跳过——「机器不替用户记永远允许」/「永不自添」正面辖，跨
    // 会话持久授权正道 = 用户面写策略表）。审计对由 ApprovalService 经
    // approval-wiring 照落（预填是答案侧非免问侧）——
    askApproval:
      prefillOf !== undefined
        ? (_sessionId, request) => {
            const table = prefillOf() ?? [];
            const hit = [...table].reverse().find(({ tool }) => matchPrefill(tool, request.toolName));
            if (hit !== undefined) {
              err.write(
                `[审批预填] ${request.summary}${approvalCommandNote(request)} → ${hit.answer === 'always' ? 'approve' : hit.answer}\n`,
              );
              return Promise.resolve(hit.answer === 'always' ? 'approve' : hit.answer);
            }
            // 未命中：先呈摘要（无人值守可见性）再投 unavailable 票——交棒
            // 全链无答即 fail-closed 拒（04 §9 语义原样）
            err.write(`[审批] ${request.summary}${approvalCommandNote(request)}（无预填答案——fail-closed 拒）\n`);
            return Promise.resolve('unavailable');
          }
        : undefined,
    onEnvelope: (env) => {
      if (env.sessionId !== sessionId) return; // 多会话信封——只消费本 run 的
      const event: AgentEvent = env.event;
      // --no-delta：线面退订 message_update（07 §5——整消息事件不受影响）
      if (flags.noDelta && event.type === 'message_update') return;
      // max-turns 执法位：turn_start 到达且已收满帽数 turn_end = 第 N+1 轮已
      // 起步——到帽收场（interrupt 协作中止；自然收场不开第 N+1 轮故无误伤；
      // turn_start 先于模型调用发射，abort 落位确定）
      if (event.type === 'turn_start' && flags.maxTurns !== undefined && turnsEnded >= flags.maxTurns && !truncated) {
        truncated = true;
        stack.interrupt(sessionId);
        return;
      }
      if (event.type === 'turn_end') turnsEnded += 1;
      if (event.type === 'message_end' && isStandardMessage(event.message) && event.message.role !== 'assistant') {
        if (event.message.role === 'user' && event.message.source === 'length-continuation') {
          lastAssistantChainPending = true;
        } else {
          lastAssistantChainPending = false;
          lastAssistantChain = '';
        }
      }
      if (event.type === 'message_end' && isStandardMessage(event.message) && event.message.role === 'assistant') {
        const assistant = event.message;
        // 末条 assistant 文本（text 块拼接——thinking 不入人读产物）；hadText 位
        // 独立记「块在场」（空 text 块形块在而文本空——校验靶仍在场走 PARSE_FAILED，
        // 与零 text 块的「靶不存在」分立——07 §5 定形注④）
        const textBlocks = assistant.content.filter(
          (block): block is { type: 'text'; text: string } => block.type === 'text',
        );
        const assistantText = textBlocks.map((block) => block.text).join('');
        if (lastAssistantChainPending) {
          // 续写段：与前段无缝拼接为完整回复，块在场位取并集
          lastAssistantChainPending = false;
          lastAssistantHadText = lastAssistantHadText || textBlocks.length > 0;
          lastAssistantChain += assistantText;
        } else {
          lastAssistantHadText = textBlocks.length > 0;
          lastAssistantChain = assistantText;
        }
        lastAssistantText = lastAssistantChain;
        addUsageInto(usageSum, assistant.usage);
        // A2：逐模型分解累加（与上方汇总同拍同 accumulate——两口径恒等律的落码位）
        const modelKey = `${assistant.provider ?? '<unknown>'}/${assistant.model ?? '<unknown>'}`;
        const modelBucket = usageByModel.get(modelKey) ?? {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
        };
        addUsageInto(modelBucket, assistant.usage);
        usageByModel.set(modelKey, modelBucket);
      }
      // stream 档：AgentEvent NDJSON 直出（07 §5——与 serve 线协议同源事件面）
      if (outputFormat === 'stream') out.write(`${JSON.stringify(event)}\n`);
    },
  };
  stack.channels.addBackend(backend);

  // keepalive（text/json 档——07 §5：stdout 纯净，活体行走 stderr；stream 档
  // 心跳即事件流一员不另设）
  const startedAt = Date.now();
  const keepaliveTimer =
    outputFormat === 'stream'
      ? undefined
      : setInterval(() => {
          err.write(`run 进行中（${Math.round((Date.now() - startedAt) / 1000)}s）\n`);
        }, options.keepaliveIntervalMs ?? 5_000);
  keepaliveTimer?.unref?.(); // 不拖进程生命周期（事件环外定时器）

  // —— ⑥ 提交（fire-and-forget 面的 await 侧——回执即收场凭据；source 归因：
  // tick 形 'schedule'〔挂钟调度触发〕、余 'channel:cli'〔CLI 管道喂入〕；
  // backgroundLane 声明与后台道记账同条件〔flags.background——04 §5 修复批：
  // 预警分族与记账同一车道判定〕）——
  const source: EventSource = flags.tick !== undefined ? 'schedule' : 'channel:cli';
  // —— ⑥' --output-schema 约束块注入（07 §5 落码定形注③）：附本轮用户消息尾
  // 的 fenced 自述块——schema 原文整嵌（单源：文件字节即注入字节，改写即失
  // 真）；只约束「末条 assistant 文本整体须单一 JSON 文档」，模型侧生成纪律
  // 靠此块传达，宿主侧收场校验兜底〔定形注④〕——
  const submitMessage =
    schemaDoc !== undefined && schemaRaw !== undefined
      ? `${message}

\`\`\`structured-output-constraint
本轮收场时，你的最终回复必须是单个 JSON 文档（整体只能是该 JSON，前后不得有其他文本或代码围栏），且严格符合以下 JSON Schema：

${schemaRaw}
\`\`\``
      : message;
  const runPromise = stack.submitText(sessionId, submitMessage, {
    source,
    ...(flags.background ? { backgroundLane: true } : {}),
  });
  if (runPromise === undefined) {
    // 理论不达防御：③四形必落驱动——到达即装配 bug，fail-loud（经外层崩溃档）
    throw new Error(`会话 ${sessionId} 无驱动——提交不可达`);
  }
  // 自杀钟迟到消费位（65 轮件B ②）：钟在 ①–⑥ 期（装配/fork/--port 前段
  // 吃满墙钟）先响而 run 未起跑——callback 期 interrupt 落 idle no-op 请求
  // 丢失；提交后 kick 已入队（queuedKickCount ≥ 1）或 run 已在飞，此刻补
  // interrupt 必达（排队期中止记忆位 / activeController 直达二形其一）——
  // fire 超帽不续跑
  if (flags.tick !== undefined && wallFired) stack.interrupt(sessionId);
  let result: SubmitResult;
  try {
    result = await runPromise;
  } finally {
    if (keepaliveTimer !== undefined) clearInterval(keepaliveTimer);
    stack.channels.removeBackend('cli-run'); // 幂等——重复摘除 no-op
  }
  if (result.status === 'injected' || result.status === 'wake-refused') {
    // 本入口无 backgroundWake 载体/停摆期注入语义——到达即异常态，诚实退 1
    abortTick(`提交回执异常（${result.status}）`);
    err.write(`提交回执异常（${result.status}）——run 未起跑\n`);
    return 1;
  }
  // 此后 result 收窄为 RunResult（completed/aborted/failed 三终态）

  // —— ⑦ --background 记账：已上移组合根 settled 桥接单点（04 §5 2026-09-13
  // #41/#44 定形——五入口 run 路统一〔run/tick/TUI/webui/issue 前后台全入账〕，
  // priority 由回执 backgroundLane 声明；此处再扫即双计，旧段退役）——

  // —— ⑧ goal recordTurn 挂点已上移驱动层（批 #99 三入口统一：TUI/webui/
  // issue/run CLI 全经 driver launch settled 链的 onRunSettled 回执——此处
  // 再记一笔即双计，故移除；userInitiated 归因由回执 seeds 窗扫承载）——

  // —— ⑨ settle：CLI 级收场语义（truncated 到帽位在 run 本体 aborted 之上
  // 如实标注）+ 退出码档位映射（B3——07 §5 第四档改裁：completed → 0；
  // aborted → **130**〔用户/信号协作中止——SIGINT 对齐 shell 128+2 惯例，
  // 无人值守可判别「取消 ≠ 出错」〕；failed/truncated → 1〔截断语义位 json
  // 档 status 已可判别不扩〕）——
  const finalStatus = truncated ? 'truncated' : result.status;
  let exitCode: number;
  if (finalStatus === 'completed') {
    exitCode = 0;
  } else if (result.status === 'aborted' && !truncated) {
    exitCode = 130;
  } else {
    exitCode = 1;
    if (finalStatus === 'truncated') {
      err.write(`已达 --max-turns ${flags.maxTurns} 上限，本次运行结束（truncated——因达到上限而截断，非失败）\n`);
    } else if (result.status === 'failed') {
      // provider 两形态产品级文案（07 §5 provider 产品级文案律）；其余失败原文直出。
      // 诊断上下文（2026-12-10 模型解析指路批——04 §5 批注）：LLM_MODEL_NOT_FOUND
      // 族按三类成因分叉指路（目录隔离/渠道未定义/模型 id 缺席）——装配根现算
      // 注入（读 settings 原始面单源；memory 形 dataDir null 恒缺席 = 通用文案）
      const spec = stack.sessionModelOf(sessionId);
      const context = result.errorMessage?.includes('[LLM_MODEL_NOT_FOUND]')
        ? stack.modelResolutionContext(spec)
        : undefined;
      const diagnostic = diagnoseProviderFailure({ errorMessage: result.errorMessage }, spec, context);
      if (diagnostic !== undefined) {
        err.write(`${diagnostic.hint}\n`);
      } else if (result.errorMessage !== undefined && result.errorMessage !== '') {
        err.write(`run 失败：${result.errorMessage}\n`);
      } else {
        err.write('run 失败（无错误说明）\n');
      }
    } else if (result.errorMessage !== undefined && result.errorMessage !== '') {
      err.write(`run 中止：${result.errorMessage}\n`); // aborted 带说明时呈报（SIGINT 路径说明缺席为常态）
    }
  }

  // —— ⑨½ --output-schema 收场校验（07 §5 落码定形注④⑤〔2026-09-15 批〕）：
  // 仅 completed 档叠加（truncated/failed/aborted 不叠——run 本体已非成功态退 1
  // 已定）；completed 而无末条文本 = 校验靶不存在，同档不叠加（零 text 块收场
  // ——hadText 位判「块在场」：thinking-only 收场文本过滤产物是空串 ''（非
  // undefined），修前误走 PARSE_FAILED 退 1——同批修；空 text 块形块在而文本
  // 空仍属靶在场，照走 PARSE_FAILED）。失败两档：退出码叠加 1、stderr 载码呈
  // 报、json 档 summary 与 tick settle outcome 各载码（三面同源）——loop 真态
  // 不改写（status 仍 completed，只有退出码与错误位动）——
  let schemaErrorCode: 'STRUCTURED_OUTPUT_PARSE_FAILED' | 'STRUCTURED_OUTPUT_SCHEMA_MISMATCH' | undefined;
  let schemaErrorMessage: string | undefined;
  // 校验靶取值（hadText 联判收窄：零 text 块收场靶不存在——undefined 形语义）
  const finalAssistantText = lastAssistantHadText ? lastAssistantText : undefined;
  if (schemaDoc !== undefined && finalStatus === 'completed' && finalAssistantText !== undefined) {
    let parsedOutput: unknown;
    try {
      parsedOutput = JSON.parse(finalAssistantText);
    } catch {
      schemaErrorCode = 'STRUCTURED_OUTPUT_PARSE_FAILED';
      schemaErrorMessage = '末条 assistant 文本非合法 JSON（要求：整体单一 JSON 文档——前后不得有其他文本）';
    }
    if (schemaErrorCode === undefined && !Value.Check(schemaDoc, parsedOutput)) {
      schemaErrorCode = 'STRUCTURED_OUTPUT_SCHEMA_MISMATCH';
      const firstError = [...Value.Errors(schemaDoc, parsedOutput)][0];
      schemaErrorMessage =
        firstError !== undefined
          ? `输出不符合 schema（${firstError.instancePath || '(root)'}：${firstError.message}）`
          : '输出不符合 schema';
    }
    if (schemaErrorCode !== undefined) {
      exitCode = 1; // 叠加律：completed 档唯一可退 1 形（定形注⑤）
      err.write(`${schemaErrorCode}：${schemaErrorMessage}\n`);
    }
  }

  // —— ⑨' tick settle（律 3 乙案侧收场腿——2026-09-13 修复批）：终态镜像落
  // jobs 行（completed→exit_code 0+preview / failed→exit_code 1+error /
  // truncated·aborted→killed / 自杀钟已响→timeout〔65 轮件B ②——底层终态
  // 无论何形折 timeout：引擎 kill→settle 的 reason 覆写同律，scheduler-tick
  // killedReason 折叠形镜像〕；preview 帽 200 与 RunOutcome 契约同值）。
  // 崩溃/信号路径不达本段——claim 残账由引擎僵行清扫回收（律 3 既有兜底
  // 语义）——
  if (tickJob !== undefined) {
    const finishedAt = new Date().toISOString();
    if (wallFired) {
      // 自杀钟已响：协作中止的 fire 级终态（reason/动词形与引擎 kill('timeout')
      // →runner settle 同源同形——不另造词）；退出码仍由 ⑨ 按 run 本体终态
      // 映射（aborted→1），settle 只改 fire 级记账面
      err.write('已达单次运行墙钟上限（30 分钟）——协作中止本次运行（timeout）\n');
      // B3/S-8：自杀钟 timeout 系 aborted 形——settle 携 exit_code 130 与进程
      // 退出码一致（jobs 行 exit_code 位可判别「取消 ≠ 出错」）
      settleTick({ trigger: 'cron', reason: 'timeout', exitCode: 130, error: '被中止（墙钟超时）', finishedAt });
    } else if (finalStatus === 'completed') {
      // 冷读①（2026-09-15 批）：exitCode 用计算后变量——schema 失败叠加退 1
      // 在 ⑨½ 落位，此前此处硬编码 0 即账实分离；error 位载码（200 帽同族）
      const outcome: RunOutcome = { trigger: 'cron', reason: 'exit_code', exitCode, finishedAt };
      if (schemaErrorCode !== undefined) {
        outcome.error = `${schemaErrorCode}：${schemaErrorMessage ?? ''}`.slice(0, 200);
      }
      if (lastAssistantText !== undefined) outcome.finalTextPreview = lastAssistantText.slice(0, 200);
      settleTick(outcome);
    } else if (finalStatus === 'truncated') {
      settleTick({
        trigger: 'cron',
        reason: 'killed',
        error: `--max-turns ${flags.maxTurns} 达上限截断（truncated）`,
        finishedAt,
      });
    } else if (result.status === 'failed') {
      settleTick({
        trigger: 'cron',
        reason: 'exit_code',
        exitCode: 1,
        error: (result.errorMessage ?? 'run 失败（无错误说明）').slice(0, 200),
        finishedAt,
      });
    } else {
      // B3/S-8：aborted 形（协作/信号 abort）settle 携 exit_code 130（与进程
      // 退出码一致）；truncated 形在上面分支维持 killed 不带码（截断语义位
      // 已有词辖）
      settleTick({
        trigger: 'cron',
        reason: 'killed',
        exitCode: 130,
        error: 'run 中止（协作/信号 abort）',
        finishedAt,
      });
    }
  }

  // —— ⑩ 输出三档的终值面（stream 档活体已直出——无终值行）——
  if (outputFormat === 'text') {
    if (lastAssistantText !== undefined) out.write(`${lastAssistantText}\n`);
  } else if (outputFormat === 'json') {
    // 终值单对象（07 §5——机器消费面：识别/计量/产物一屏尽收）
    const summary = {
      sessionId,
      status: finalStatus,
      ...(result.stopReason !== undefined ? { stopReason: result.stopReason } : {}),
      ...(result.status === 'failed' && result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
      // --output-schema 校验失败位（07 §5 定形注⑤：status 不改写——loop 真态
      // 仍 completed，错误语义全在此两位 + 退出码叠加）
      ...(schemaErrorCode !== undefined ? { errorCode: schemaErrorCode, errorMessage: schemaErrorMessage ?? '' } : {}),
      turns: turnsEnded,
      usage: usageSum,
      // A2 统计位扩容（07 §5——CLI/SDK 进化批）：durationMs = run 本体墙钟
      //（⑥ 提交位 startedAt 起算至 settle——含重试/工具/审批等待，非纯模型
      // 耗时；与 llm/usage.elapsedMs 分立两读点〔05 §1.1 互指〕）；models =
      // 逐模型 usage 分解（加法扩展——既有字段零变化，消费方可忽略不动）
      durationMs: Date.now() - startedAt,
      models: Object.fromEntries(usageByModel),
      ...(lastAssistantText !== undefined ? { lastMessage: lastAssistantText } : {}),
    };
    out.write(`${JSON.stringify(summary)}\n`);
  }
  if (flags.outputLastMessage !== undefined) {
    // 末条 assistant 文本原子写（同目录 tmp + rename——CI 取产物不解析 stdout；
    // 内容即纯文本零尾随换行——字节确定性读侧友好）
    const target = flags.outputLastMessage;
    try {
      const tmp = `${target}.tmp-${pid}`;
      writeFileSync(tmp, lastAssistantText ?? '');
      renameSync(tmp, target);
    } catch (error) {
      err.write(`--output-last-message 写入失败：${error instanceof Error ? error.message : String(error)}\n`);
      return 1;
    }
  }
  return exitCode;
}

/** usage 累加（totalTokens 派生重算——四桶和；可选子集上报才累加） */
function addUsageInto(sum: Usage, usage: Usage): void {
  sum.input += usage.input;
  sum.output += usage.output;
  sum.cacheRead += usage.cacheRead;
  sum.cacheWrite += usage.cacheWrite;
  if (usage.cacheWrite1h !== undefined) sum.cacheWrite1h = (sum.cacheWrite1h ?? 0) + usage.cacheWrite1h;
  if (usage.reasoning !== undefined) sum.reasoning = (sum.reasoning ?? 0) + usage.reasoning;
  sum.totalTokens = sum.input + sum.output + sum.cacheRead + sum.cacheWrite;
}

// 计量桶映射单源已上移 llm/events.ts usageBucketsOf（04 §5 #41/#44 桥接单点化——旧扫退役）
