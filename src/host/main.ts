#!/usr/bin/env node
/**
 * host/main — bin 入口装配位（package.json bin = berry → dist/src/host/main.js
 * ——2026-10-17 ④试点件迁移落码批 rootDir 仓根化后 dist/src/** 布局）。
 *
 * 薄壳三件事：装崩溃编舞（前置窗口直写 crash.log——运行时组装后切
 * runtime.writeCrashLog）→ 装信号编舞（SIGINT②→130 / SIGTERM 优雅序——
 * 04 §1）→ parseCli + dispatchCli 分派 + process.exit。
 *
 * 本批（12c）执行器族全空——除 help/version 外一切命令诚实退 1「执行面
 * 尚未装配」（错误路径及时非零退出铁律）；12d（装载器）/conversation
 * 装配批/12e（TUI）逐席充实 handlers 并在组装运行时后挂 attachRuntime
 * （信号/崩溃编舞切运行时本体）。
 *
 * 自动执行卫兵：仅作为主模块直跑时执行（import.meta.url 对 argv[1]）——
 * 被 import（测试/程序化装配）不触发副作用。tsc 直出保留首行 shebang，
 * bin 执行位由 npm pack 装配。
 */
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { argv, exit as processExit, stderr, stdin, stdout } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { resolveDataDir } from '../persist/index.js';

import { parseCli } from './cli.js';
import type { ServeFlags } from './cli.js';
import { defaultFs, readDeclaredPluginFlags } from './plugin-boot.js';
import { dispatchCli } from './dispatch.js';
import type { CommandHandlers, DispatchContext } from './dispatch.js';
import { appendCrashLog } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import { installCrashChoreography, installSignalChoreography } from './signals.js';
import { DAEMON_CHILD_ENV, runDaemonServe, runServeStatus, runServeStop, spawnDaemonServe } from './serve-daemon.js';
import { runServeEntry } from './serve-entry.js';
import { runMcpEntry } from './mcp-entry.js';
import { runAcpEntry } from './acp-entry.js';
import { runMcpManageEntry } from './mcp-cmd.js';
import { runTuiEntry } from './tui-entry.js';
import { runRunEntry } from './run-entry.js';
import { runDumpConfigEntry } from './dump-config.js';
import { runPluginsEntry } from './plugins-cmd.js';
import { runSessionsEntry } from './sessions-cmd.js';
import { runCredentialsEntry } from './credentials-cmd.js';
import { runModelsEntry } from './models-cmd.js';
import { runDoorsEntry } from './doors-cmd.js';
import { runMarketplaceEntry } from './marketplace-cmd.js';
import { hostPackageRoot } from './loader.js';
import { runUpgradeCommand, createNodeUpdateCheckFs } from './upgrade.js';
import { createDefaultSpawnRunner } from './plugin-install.js';

/** 在飞运行时柄（组装后挂入——信号/崩溃编舞切运行时本体；前置窗口 null） */
let activeRuntime: HostRuntime | null = null;

/** 装配序挂入运行时（12d/12e 与 conversation 装配批的执行器在组装后调用） */
export function attachRuntime(runtime: HostRuntime): void {
  activeRuntime = runtime;
}

/**
 * 读包版本（裸 semver——包根定位 = loader 件 hostPackageRoot 单源〔形态
 * 无关包根上探；2026-10-17 ④试点件迁移落码批 rootDir 仓根化后产物形
 * dist/src/host/** 三级上探——旧「两级上溯」算术位在产物形失效，同批
 * 改上探〕）。
 */
function readVersion(): string {
  const pkg = JSON.parse(readFileSync(join(hostPackageRoot, 'package.json'), 'utf8')) as { version?: string };
  return pkg.version ?? '0.0.0-unknown';
}

/** serve 分派三态执行器族（注入面——测试记调用序与透传；缺省与产线接线逐字同形） */
export interface ServeDispatchRunners {
  /** daemon child 腿（env CHILD 标记形——HTTP 面常驻主体） */
  readonly daemon: (flags: ServeFlags, dataDir?: string) => Promise<number>;
  /** spawner 腿（`--daemon` 拉起者——spawn 自镜像后即退） */
  readonly spawner: (flags: ServeFlags, dataDir?: string) => Promise<number>;
  /** stdio 前台腿（缺省形态） */
  readonly foreground: (flags: ServeFlags, dataDir?: string) => Promise<number>;
}

/**
 * serve 分派三态：daemon child（env 标记）→ spawner（--daemon）→ stdio 前台。
 *
 * **env 标记恒胜 `--daemon`**（判序主序——防递归 fork 链）：daemon child 内
 * 两判据恒同真（spawnDaemonServe argv 硬编码 '--daemon' 且 env 注 CHILD 标记）
 * ——序颠倒即 child 误走 spawner 腿成链式 detached fork、HTTP 面永不立起。
 *
 * runners 注入位（贴仓内 faceFactory/spawnFn/self 先例，避模块 mock）：
 * 缺省值与产线接线逐字同形（version/onRuntime 装配位保留在缺省闭包内）——
 * 注入形只换三腿路由本体，行为零变更。
 */
/** 产线三腿缺省接线（供 dispatchServe 缺省值与测试对拍共用——同形单源） */
const defaultServeRunners: ServeDispatchRunners = {
  daemon: (f, dataDir) =>
    runDaemonServe({
      flags: f,
      version: readVersion(),
      onRuntime: attachRuntime,
      // 逐次旗标位（--data-dir）在场才下发——缺席不虚构，让各形态走自己的 env/缺省梯子
      ...(dataDir !== undefined ? { dataDir } : {}),
    }),
  spawner: (f, dataDir) => spawnDaemonServe({ flags: f, ...(dataDir !== undefined ? { dataDir } : {}) }),
  foreground: (f, dataDir) =>
    runServeEntry({
      flags: f,
      version: readVersion(),
      onRuntime: attachRuntime,
      ...(dataDir !== undefined ? { dataDir } : {}),
    }),
};

export function dispatchServe(
  flags: ServeFlags,
  runners: ServeDispatchRunners = defaultServeRunners,
  ctx: DispatchContext = {},
): Promise<number> {
  // 三层梯子逐次位（--data-dir）：缺席 = 各形态自己走 env/缺省（不虚构位）
  const { dataDir } = ctx;
  if (process.env[DAEMON_CHILD_ENV] === '1') {
    // child 形态：HTTP 面常驻主体（spawner 已 detached + stderr 重定向 log）
    return runners.daemon(flags, dataDir);
  }
  if (flags.daemon) {
    // spawner 形态：spawn 自镜像后即退（起活确认窗内报结果；child 独立生命周期）
    return runners.spawner(flags, dataDir);
  }
  return runners.foreground(flags, dataDir);
}

/**
 * 数据目录三层梯子消费位（2026-12-11 多开与指纹批）：逐次旗标 `--data-dir`
 * 恒胜；缺席回落 resolveDataDir()（env `BERRY_AGENT_DATA_DIR` > 缺省
 * `~/.berry-agent`）。全入口同此一处，禁各执行器自拼梯子（双源漂移面）。
 */
const dataDirOf = (ctx: DispatchContext): string => ctx.dataDir ?? resolveDataDir();

/** 执行器族（12c 空起——逐批充实；12e TUI / 13c serve stdio / 13e-3 daemon 编舞 + status/stop / 13f mcp 包装 / 12f-3 dump-config + plugins / 20b run / 20d sessions / g-2 doors / 07 §8.5 upgrade 三态已接线） */
const handlers: CommandHandlers = {
  tui: (flags, ctx) =>
    runTuiEntry({
      flags,
      version: readVersion(), // OSC title 基线真值（批 12 挂账兑现）
      onRuntime: attachRuntime, // 信号/崩溃编舞切运行时本体
      dataDir: dataDirOf(ctx),
    }),
  serve: (flags, ctx) => dispatchServe(flags, defaultServeRunners, ctx),
  // run 单次执行（20b 接线——07 §5 run 旗标族全量消费位；tick 形 message 为
  // 空串占位——提示词在 jobs 行内，由 run-entry 经行读取；stdinMessage = `-`
  // 哨兵形透传〔07 §5 A1——CLI/SDK 进化批〕）
  run: (message, flags, stdinMessage, ctx) =>
    runRunEntry({
      message,
      flags,
      dataDir: dataDirOf(ctx),
      ...(stdinMessage ? { stdinMessage: true } : {}),
      version: readVersion(),
      onRuntime: attachRuntime, // 信号/崩溃编舞切运行时本体
    }),
  serveStatus: (ctx) => runServeStatus({ dataDir: dataDirOf(ctx) }),
  serveStop: (ctx) => runServeStop({ dataDir: dataDirOf(ctx) }),
  // MCP server 包装形态（13f 接线——零旗标面；serverInfo 版本真值同 tui 路径）
  mcp: (ctx) =>
    runMcpEntry({
      version: readVersion(),
      onRuntime: attachRuntime, // 信号/崩溃编舞切运行时本体
      dataDir: dataDirOf(ctx),
    }),
  // MCP 客户端管理族（B5——零装配直读写侧；bare server 形在 mcp 位）
  mcpManage: (sub, ctx) =>
    runMcpManageEntry(sub, {
      dataDir: dataDirOf(ctx),
    }),
  // ACP server 包装形态（CLI/SDK 进化批 A3——零旗标面同 mcp 形；面亡执法
  // 与 createSession 注入见 acp-entry 头注）
  acp: (ctx) =>
    runAcpEntry({
      version: readVersion(),
      onRuntime: attachRuntime, // 信号/崩溃编舞切运行时本体
      dataDir: dataDirOf(ctx),
    }),
  // dump-config :memory: 同构诊断（12f-3——07 §5 禁侧门纪律，assembly 公共段）
  dumpConfig: (flags, ctx) =>
    runDumpConfigEntry({
      flags,
      version: readVersion(),
      onRuntime: attachRuntime,
      dataDir: dataDirOf(ctx),
    }),
  // plugins 子命令族 CLI 面（12f-3——list 同构装配 / check 纯只读骨架 / 写侧六动词诚实退 1）
  plugins: (sub, ctx) =>
    runPluginsEntry(sub, {
      version: readVersion(),
      onRuntime: attachRuntime,
      dataDir: dataDirOf(ctx),
    }),
  // marketplace 子命令族 CLI 面（03 §9.6——mp-3/mp-4 八动词全形：装机编舞恒复用
  // installPlugin；update 整源刷新/upgrade 对拍换装真身在席）
  marketplace: (sub, ctx) => runMarketplaceEntry(sub, { dataDir: dataDirOf(ctx) }),
  // sessions 子命令族 CLI 面（20d——list/search/reindex 读腿零装配、resume 进
  // TUI〔resumeSessionId 载体〕、fork 全装配同 run --fork 机；delete 第八动词
  // 零装配直删两段式〔05 §2.5 定形注④〕；07 §5 定名）
  sessions: (sub, ctx) =>
    runSessionsEntry(sub, {
      version: readVersion(),
      onRuntime: attachRuntime, // fork/resume 装配路径——信号/崩溃编舞切运行时本体
      dataDir: dataDirOf(ctx),
    }),
  // credentials 子命令族 CLI 面（c-5——03 §10.9 人面命令：零装配直开库，
  // 动词语义单源 credentials/commands 与 TUI /credentials 同底座）
  credentials: (sub, ctx) => runCredentialsEntry(sub, { dataDir: dataDirOf(ctx) }),
  // models 子命令族 CLI 面（2026-12-10 模型解析指路与清单发现批——零装配
  // 直开库；discover = 纯读发现 + --apply 写侧合并）
  models: (sub, ctx) =>
    runModelsEntry(sub, {
      dataDir: dataDirOf(ctx),
      // 来源如实呈报（'flag' 档）：--data-dir 显式位不等于「默认目录」
      ...(ctx.dataDir !== undefined ? { dataDirSource: 'flag' as const } : {}),
    }),
  // doors 子命令族 CLI 面（g-2——03 §4.6 / 07 §5 定名：list 只读零装配零库
  // 纯文件读；open/close 合法解析形、执行层语义拒退 1——写动词 TUI /doors 专属）
  doors: (sub, ctx) => runDoorsEntry(sub, { dataDir: dataDirOf(ctx) }),
  // 升级维护动词（07 §8.5 第 1 条三态——2026-09-19 启动版本检查批接线，原
  // 诚实退 1 空席充实）：装机形态甄别（realpath 归一入口真身）→ npm 全局形
  // 查 dist-tags → spawn npm i -g（stdio 继承）；其余形态指引不代执行
  upgrade: (ctx) =>
    runUpgradeCommand({
      currentVersion: readVersion(),
      realEntryPath: realpathSync(fileURLToPath(import.meta.url)),
      spawn: createDefaultSpawnRunner(),
      dataDir: dataDirOf(ctx),
      fs: createNodeUpdateCheckFs(),
      now: () => Date.now(),
      writeOut: (text) => stdout.write(`${text}\n`),
      writeErr: (text) => stderr.write(`${text}\n`),
    }),
};

/** 主序：编舞装配 → 分派 → 终局 */
async function main(): Promise<number> {
  // 主序收场码共享位（第十五役 α2——让位终局）：dispatchCli 返回即写——
  // 信号序优雅完成后有界等此位，先到先用其码（终局码单源 = 命令收场码，
  // 07 §5 三态：被中断 run 的 aborted→1 不被吞 0；帽到 = serve 长驻形
  // 退 0 正常停机）
  let resolveCliSettled: ((code: number) => void) | undefined;
  const cliSettled = new Promise<number>((resolve) => {
    resolveCliSettled = resolve;
  });
  installCrashChoreography({
    // 前置窗口（运行时未组装）直写缺省数据目录；组装后走运行时本体（memory 形跳过语义在其内）
    writeCrashLog: (error) => {
      if (activeRuntime !== null) activeRuntime.writeCrashLog(error);
      else appendCrashLog(resolveDataDir(), error);
    },
  });
  installSignalChoreography({
    onGraceful: async () => {
      await activeRuntime?.shutdown(); // 未组装 = 无优雅序可走，直退 0
      // 落盘失败折非零退出码（05 §6.3#6；十六役补扫 N3 余位接线——tui/serve/
      // run 三入口同形，信号路径不豁免）
      return activeRuntime !== null && activeRuntime.shutdownFlushFailure?.() !== undefined ? 1 : 0;
    },
    mainSettled: cliSettled,
  });

  // B4 插件旗标声明集：main 分派层零 boot 同步读（装载计划读侧纯函数复用）
  // 喂 parseCli 受理集参数——parse 纯函数性不破（S-11）；坏形静默（执法在装载期）
  const declaredTypes = readDeclaredPluginFlags(resolveDataDir(), defaultFs());

  const code = await dispatchCli(
    parseCli(argv.slice(2), declaredTypes.size > 0 ? { types: declaredTypes } : undefined),
    handlers,
    {
      stdinIsTTY: stdin.isTTY === true,
      stdoutIsTTY: stdout.isTTY === true,
      writeOut: (text) => stdout.write(`${text}\n`),
      writeErr: (text) => stderr.write(`${text}\n`),
      version: readVersion(),
      // help 插件旗标段（B4——pi printHelp 先例：动态段由 main 组装注入）
      pluginFlagLines: [...declaredTypes.keys()].map((name) => `--${name}`),
    },
  );
  resolveCliSettled?.(code);
  return code;
}

// 自动执行卫兵：仅主模块直跑（进程入口）才走主序——被 import 零副作用。
// argv[1] 先 realpath 归一：入口模块 node 侧恒走真实路径解析，而 argv[1] 是
// 调用面字面量——npm bin 符号链接或路径含符号链接环节（/tmp → /private/tmp、
// nvm/volta shim 目录）两侧错配即静默 no-op 退 0（2026-09-08 发布面收口批
// 安装冒烟逮到——真实装机路径含符号链接即坏，发布阻塞件）
/**
 * 主模块判定（bin 直跑卫兵）——argv[1] realpath 归一后对模块 URL 全等比对。
 * @param argv1 进程 argv[1]（调用面字面量——可能是符号链接或含链接环节的路径）
 * @param moduleUrl 本模块 import.meta.url（node 入口解析恒为真实路径）
 */
export function isMainModule(argv1: string | undefined, moduleUrl: string): boolean {
  if (argv1 === undefined) return false;
  try {
    return pathToFileURL(realpathSync(argv1)).href === moduleUrl;
  } catch {
    return false; // argv[1] 已不可解析（极端竞态）——按非主模块退
  }
}
const isMain = isMainModule(argv[1], import.meta.url);
if (isMain) {
  void main()
    .then((code) => processExit(code))
    .catch((err: unknown) => {
      // 主序自身抛错（编舞装配前的窄窗）——stderr 一行 + 执行失败档退
      stderr.write(`启动失败：${err instanceof Error ? err.message : String(err)}\n`);
      processExit(1);
    });
}
