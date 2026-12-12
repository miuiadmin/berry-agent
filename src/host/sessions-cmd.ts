/**
 * host/sessions-cmd — `sessions` 子命令族 CLI 入口（07 §5 会话管理命令族；
 * CLI 对等律射界 02 §2.3 多会话面；批 20d）。
 *
 * 九子动词分账（开库形态两分）：
 *  - **读腿（list/search）+ 维护动词（reindex）——零装配直开库**：不开运行
 *    时、不占单活跃机标记、不装载插件（同 serve status 只读豁免族——短命
 *    查询/维护动词不是第二宿主实例）。开库走 Persistence 直开 + 宿主迁移链
 *    尾单源（HOST_MIGRATION_TAIL——开库门禁按链 head 校验 user_version，
 *    短链开真库会被同库拒降级运行，链必须与运行时全同）。reindex 是派生物
 *    重建（05 §9「派生物不修不补——重建即修复」），写面只 session_fts 表。
 *  - **fork——全装配**：与 run --fork / TUI fork 同机（assembly 公共段：
 *    单活跃机占标记 + 插件装载——session_before_fork 钩子保真〔checkpoint
 *    waterfall gate 等在场〕；05 §5.0 边界快照机制单源在 SessionManager.fork）。
 *  - **resume <id>——进 TUI**：直托 runTuiEntry（resumeSessionId 载体——
 *    「指定 id 续接」的 CLI 半边，与无参 TUI 的按 cwd 取最新互补〔07 §5〕）；
 *    非 TTY 卫兵同 TUI 主入口律（管道/CI 退 2 指引改 run --session）。
 *  - **export <id> [--format markdown|jsonl]——零装配直开库**（07 §4.1 命令
 *    面增补批 CLI 对等位——/export TUI 命令的 CLI 半边；markdown 拼装/落盘/
 *    回执文本与 TUI 同一命令腿单源 session-export.ts〔05 §3.4 点名 CLI 导出
 *    为 queryEvents 宿主面消费者〕。05 §5.1 对偶动词面批扩 --format jsonl
 *    事件级金样形：事件信封原样全量流——import 的对偶产物，round-trip 承诺
 *    = 产物经四闸重建投影等价）。
 *  - **rename <id> <title>——零装配直开库**（2026-09-30 人面改名批第七
 *    动词——/rename TUI 命令的 CLI 半边；净化+200 帽单源 clampTitleText
 *    与 TUI 注入侧同源〔05 §9 写面硬律〕，updateSessionTitle 裸写薄层——
 *    净化责任在人面入口非存储层）。
 *  - **delete <id>——零装配直开库**（05 §2.5 会话删除编排定形注②④第八
 *    动词——两段式 --confirm 与 plugins uninstall 同形：无旗标 = 只读报告
 *    档〔既有清单字段 + export 留底提示（对偶动词面批升 --format jsonl
 *    无损留底形）+ 指路加 --confirm〕，有旗标 = persistence.deleteSession
 *    直达〔flush 先行 + sessions/events/session_fts 三表删〕；竞窗诚实披露
 *    ——运行中进程持有的会话被直删后该进程后续写笔落库成孤儿行，回执警示
 *    先关对应进程。不删集〔定形注③——CLI 形零代码动作注记〕：goal 行/
 *    issue 停靠登记/checkpoint manifest/worktree 目录与分支/input_history/
 *    memory 皆不在删除射界。TUI 进程内编排（六步 seam 序）归
 *    conversation-stack 装配位，非本腿）。
 *  - **import <file>——零装配直开库**（05 §5.1 导出/导入对偶动词面批第九
 *    动词——export --format jsonl 的对偶半边：读文件 → 导入四闸中三闸
 *    〔身份/词汇+形状/配对——runImportGates 单源〕→ 种子锚校验〔切片档
 *    isSeededPrefix(requireEndSeed=false)——导入流无 end-seed 尾条，尾条
 *    即末事件〕→ 洪水闸〔SessionSpawnLimiter 首个生产接线位——纯进程态
 *    滑动窗，CLI 短命进程形每进程独立账本〕→ persistence.createSeededSession
 *    种子前缀拷贝重建〔同步落库、seq 原序 0..N 不重编、信封零字段重写、
 *    origin='import'〕）。
 *  - **archive / unarchive <id|名>——零装配直开库**（07 §5 L563 R178——05
 *    §2.5 归档定形注 CLI 对等位，第十/十一动词：位翻非删行；archive 查活跃
 *    集、unarchive 查归档集——目标参「id 或名」resolveSessionTarget 单源：
 *    UUID → ≥8 位短 id 前缀 → 人面来源精确名，多名报错指路 UUID 消歧；同
 *    解析亦接入 resume／fork／rename／delete 四动词）。
 *  - **目标参解析的活体例外**：resume/fork/rename/delete 在 TUI 进程外的短命
 *    CLI 形不涉及 R175 sessions-045 活体空白会话；TUI 侧 `/resume <id|名>` 的
 *    解析池由 conversation-stack 注入补活体伪行。
 *  - **分叉血缘 notice**（07 L283 R187——fork 入口同接 conversation 层单源
 *    helper appendForkLineageNotice：新会话种子后首条新事件 = session/notice
 *    血缘块；落点在消费位非 manager.fork 体内〔05 §5.2 露头契约〕）。
 *
 * 退出码：0 成功（含空清单/零命中——诚实空非失败）/ 1 执行失败（会话不
 * 存在 / 目标多名、fork 否决、装配失败、净化归空拒不落库、导入各闸拒或
 * 文件读不了）/ 2 环境态误用（resume 非 TTY——07 §5 三态）。
 */
import { readFileSync } from 'node:fs';
import { stdin as processStdin, stdout as processStdout, stderr as processStderr } from 'node:process';

import { BaseError } from '../contracts/index.js';
import {
  Persistence,
  clampTitleText,
  describeSessionTargetCandidates,
  resolveDataDir,
  resolveDatabasePathIn,
  resolveSessionTarget,
  sanitizeTitleText,
  sessionDisplayTitleOf,
} from '../persist/index.js';
import type { Provider } from '../llm/index.js';
import type { SandboxMode } from '../safety/index.js';
import { isSeededPrefix, runImportGates, SessionSpawnLimiter, type ParsedImport } from '../session/index.js';
import { appendForkLineageNotice, safeFoldPlanMode } from '../conversation/index.js';

import type { SessionsCommand, TuiFlags } from './cli.js';
import { assembleHostStack } from './assembly.js';
import { runSessionExportCommand, type SessionExportFormat } from './session-export.js';
import { HOST_MIGRATION_TAIL } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import { runTuiEntry } from './tui-entry.js';
import type { TerminalIO } from '../channels/index.js';

/** 入口选项（main 分派接线 + 测试注入面） */
export interface SessionsEntryOptions {
  /** 宿主版本（fork 全装配路径消费） */
  readonly version: string;
  /** 数据目录（缺省 resolveDataDir()——secret.key 归属地；fork·resume 装配透传） */
  readonly dataDir?: string;
  /** 库文件路径（缺省三级梯子；显式 dataDir 在场时锚定该目录——唯
   * BERRY_AGENT_DB_PATH tier-2 env 恒赢〔参数级锚定律 05 §6.7〕；测试隔离注入位） */
  readonly dbPath?: string;
  /** env 面（缺省 process.env——装配路径透传） */
  readonly env?: Record<string, string | undefined>;
  /** 运行时组装后回调（main.ts attachRuntime——信号/崩溃编舞切运行时本体） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** 新会话工作区锚点（缺省 process.cwd()——resume 透传 TUI） */
  readonly cwd?: string;
  /** resume 非 TTY 卫兵谓词（缺省 process 直判——测试注入位） */
  readonly stdinIsTTY?: boolean;
  readonly stdoutIsTTY?: boolean;
  /** 初始 provider 集（fork/resume 测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（fork/resume 透传组合根） */
  readonly model?: string;
  /** 沙箱档位取值器（fork/resume 透传组合根） */
  readonly sandboxMode?: () => SandboxMode;
  /** 终端适配器（resume → TUI 透传；缺省 ProcessTerminalIO——测试注入） */
  readonly io?: TerminalIO;
  /** 输出面（缺省 process.stdout——测试注入） */
  readonly writeOut?: (text: string) => void;
  /** 错误面（缺省 process.stderr——测试注入） */
  readonly writeErr?: (text: string) => void;
}

/** sessions 子命令族主入口。返回进程退出码（0/1/2；用法错归解析层） */
export async function runSessionsEntry(sub: SessionsCommand, options: SessionsEntryOptions): Promise<number> {
  switch (sub.sub) {
    case 'list':
      return runList(options);
    case 'search':
      return runSearch(options, sub.query);
    case 'reindex':
      return runReindex(options);
    case 'resume':
      return runResume(options, sub.id);
    case 'fork':
      return runFork(options, sub.id);
    case 'rename':
      return runRename(options, sub.id, sub.title);
    case 'export':
      return runExport(options, sub.id, sub.format);
    case 'delete':
      return runDelete(options, sub.id, sub.confirm);
    case 'import':
      return runImport(options, sub.file);
    case 'archive':
      return runArchive(options, sub.target, true);
    case 'unarchive':
      return runArchive(options, sub.target, false);
  }
}

/* ---------------- 目标参解析（R178——id 或名单源） ---------------- */

/**
 * 会话目标参解析（07 §5 L563 R178——`<id|名>` 位：UUID → ≥8 位短 id 前缀 →
 * 人面来源精确名，resolveSessionTarget 纯函数单源）：候选池 = 全量读面
 * （listSessionsAll——不落 listSessions 100 窗，窗外行按名才可命中）按 view
 * 选集（archive 查活跃集 / unarchive 查归档集 / 余查全集）。非 resolved 即写
 * 错误面并返 undefined（调用方退 1）：missing → 「会话不存在」人读句（打错
 * id / 名同形——runFork 既有文案同源）；ambiguous → 「多名匹配」+ 指路 UUID
 * 消歧 + 候选全列（题 + 全 id——describeSessionTargetCandidates 单源）。
 */
function resolveTargetOrReport(
  persistence: Persistence,
  target: string,
  err: (text: string) => void,
  view: 'active' | 'archived' | 'all' = 'all',
): string | undefined {
  const resolution = resolveSessionTarget(target, persistence.listSessionsAll({ view }));
  if (resolution.status === 'resolved') return resolution.sessionId;
  if (resolution.status === 'ambiguous') {
    err(`多名匹配「${target}」——请用会话 UUID 消歧：${describeSessionTargetCandidates(resolution.candidates)}`);
    return undefined;
  }
  err(`会话不存在：${target}——用 sessions list 查现有 id 或名`);
  return undefined;
}

/* ---------------- 读腿基建（零装配直开库） ---------------- */

/**
 * 读腿/维护动词开库（宿主迁移链尾单源；warn 走错误面——毒丸/撕裂尾告警直达人面）。
 * 库路径锚定（76 轮件3 收口）：显式 dataDir 在场时 dbPath 锚定该目录
 * （resolveDatabasePathIn 单源——tier-2 BERRY_AGENT_DB_PATH 恒赢）；收口的
 * 是注入位契约——生产 main.ts 分派恒不传 dataDir，单条路径不变。
 */
function openReadSide(options: SessionsEntryOptions, err: (text: string) => void): Persistence {
  return Persistence.open({
    ...(options.dbPath !== undefined ? { dbPath: options.dbPath } : {}),
    // 显式 dataDir 在场 → 库路径同拍锚定（修前省键：Persistence 层 dbPath
    // 缺省走 env 梯子，显式目录被吞、库与 secret.key 分家〔1e3a299 同病〕）
    ...(options.dataDir !== undefined
      ? { dataDir: options.dataDir, dbPath: options.dbPath ?? resolveDatabasePathIn(options.dataDir) }
      : {}),
    migrations: HOST_MIGRATION_TAIL,
    warn: (message) => err(`warn：${message}`),
  });
}

/** ISO 时间形态（ms epoch → 确定性串——测试可断言） */
function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

/** 血缘形（origin + 父链箭头——统一式不逐 origin 造文案） */
function lineageOf(origin: string, parentId: string | undefined): string {
  return parentId === undefined ? origin : `${origin}←${parentId}`;
}

/**
 * 标题呈现形（存量行双保险）：先读路合并（05 §9 v13 分家③——显式题优先/
 * 首问快照兜底，sessionDisplayTitleOf 单源），写路物化已源头净化
 * （firstQuestionSummaryOf 经 sanitizeTitleText），此面兜旧码落库的脏值——
 * ANSI 逃逸序列/控制字节/零宽字素剥除后才外发终端（防终端解释清屏/改窗题
 * 等伪控制）；净化归空（含零宽-only 的不可见形态）诚实退无标题占位。
 */
function titleOf(row: { title?: string | undefined; firstQuestionSummary?: string | undefined }): string {
  const merged = sessionDisplayTitleOf(row);
  const cleaned = merged === undefined ? '' : sanitizeTitleText(merged);
  return cleaned.length > 0 ? cleaned : '（无标题）';
}

/* ---------------- list ---------------- */

/** list：会话清单（id/标题/时间/血缘；updated 倒序） */
async function runList(options: SessionsEntryOptions): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const persistence = openReadSide(options, err);
  try {
    const rows = persistence.store.listSessions({ limit: 100 });
    if (rows.length === 0) {
      out('无会话（数据目录还没有会话——首次运行 run/TUI 时自动创建）');
      return 0;
    }
    // B2 截断披露：头行总数 = 全量计数（countSessions 单源），非窗内行数——
    // 超窗时如实报「仅显示最近 100 个」，窗内时保持原句无注记
    const total = persistence.store.countSessions();
    const lines: string[] = [
      total > rows.length
        ? `共 ${total} 个会话（按更新时间倒序，仅显示最近 ${rows.length} 个）：`
        : `共 ${total} 个会话（按更新时间倒序）：`,
    ];
    for (const row of rows) {
      lines.push(
        `  ${row.id}  ${titleOf(row)}  创建 ${isoOf(row.createdAt)}  更新 ${isoOf(row.updatedAt)}  ${lineageOf(row.origin, row.parentId)}`,
      );
    }
    out(lines.join('\n'));
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- search ---------------- */

/**
 * 命中行 snippet 切窗（首现位 ±30 字符；空白折叠单行——body 为索引投影原文，消费侧自切〔05 §9〕）。
 * 净化属消费侧消毒不违自切语义：投影原文先经 sanitizeTitleText（与 title 面
 * titleOf 同族单源——剥 ANSI 逃逸三形/非空白 C0/C1/DEL 控制字节/零宽字素六点，
 * 末步 \s 折叠 + trim 兼做此前的 flat 折叠），先净化后切窗——控制字节不外发
 * 终端（防终端解释清屏/改窗题等伪控制）。
 */
function snippetOf(body: string, query: string): string {
  const flat = sanitizeTitleText(body);
  const at = flat.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return flat.length > 64 ? `${flat.slice(0, 64)}…` : flat; // trigram 归一后首现位缺席——退头窗
  const start = Math.max(0, at - 30);
  const end = Math.min(flat.length, at + query.length + 30);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

/** search：跨会话 FTS 全文检索（bm25 序；输出 id/标题/命中行） */
async function runSearch(options: SessionsEntryOptions, query: string): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const persistence = openReadSide(options, err);
  try {
    const hits = persistence.store.searchFtsGlobal(query, 50);
    if (hits.length === 0) {
      out(`无命中（${query}）`);
      return 0;
    }
    // 标题面逐命中点查（dedupe 缓冲——同会话多命中只查一行）：getSessionRow
    // WHERE id=? 恒命中无窗。禁走 listSessions({limit:1000}) 批反查建表——
    // updated_at 截断窗外的命中行落空，标题误呈「（无标题）」（56eb53e
    // 「listSessions 反查反模式族」清剿位——本件与 webui-bridge sessionStateOf 同批）
    const rowsByHit = new Map<
      string,
      { title?: string | undefined; firstQuestionSummary?: string | undefined } | undefined
    >();
    const lines: string[] = [`命中 ${hits.length} 处（按相关度排序，最多 50 处）：`];
    for (const hit of hits) {
      if (!rowsByHit.has(hit.sessionId)) {
        rowsByHit.set(hit.sessionId, persistence.store.getSessionRow(hit.sessionId));
      }
      const head = `${hit.sessionId}  ${titleOf(rowsByHit.get(hit.sessionId) ?? {})}`;
      lines.push(`  ${head}  #${hit.seq}  ${snippetOf(hit.body, query)}`);
    }
    out(lines.join('\n'));
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- reindex ---------------- */

/** reindex：FTS 全量重建（05 §9 托付的手动重建命令——诊断索引漂移后的一键复位；派生物不修不补） */
async function runReindex(options: SessionsEntryOptions): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const persistence = openReadSide(options, err);
  try {
    const result = persistence.store.rebuildFts();
    out(`FTS 重建完成：${result.sessions} 会话 / ${result.events} 事件入索引（派生物重建即修复）`);
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- resume（进 TUI） ---------------- */

/** resume：按 id 或名续接后进 TUI（runTuiEntry resumeSessionId 载体；非 TTY 卫兵同 TUI 主入口律；R178 目标参 id 或名） */
async function runResume(options: SessionsEntryOptions, target: string): Promise<number> {
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const stdinIsTTY = options.stdinIsTTY ?? processStdin.isTTY === true;
  const stdoutIsTTY = options.stdoutIsTTY ?? processStdout.isTTY === true;
  if (!stdinIsTTY || !stdoutIsTTY) {
    err(
      '非交互环境（stdin/stdout 非 TTY）——sessions resume 进 TUI 不适用于管道/CI；单发续接改用 `berry run --session <id> "<message>"`。',
    );
    return 2;
  }
  // 目标参解析（R178——id 或名单源；卫兵之后、起 TUI 之前：零装配直开库读全量
  // 池，名 → id 后才交 TUI 装配面——缺席 / 多名在人面干净退 1 不起屏。CLI 短命
  // 进程无活体会话——R175 sessions-045 活体空白例外在此不适用）
  let sessionId = target;
  const persistence = openReadSide(options, err);
  try {
    const resolved = resolveTargetOrReport(persistence, target, err);
    if (resolved === undefined) return 1;
    sessionId = resolved;
  } finally {
    await persistence.close();
  }
  // 直托 TUI 主入口（装配序单源）：resumeSessionId 在场即按 id 续接，缺席
  // 语义面归 tui-entry；id 打错的干净退 1 由其内呈报
  const flags: TuiFlags = { noPlugins: false, debug: false };
  return runTuiEntry({
    flags,
    version: options.version,
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    ...(options.dataDir !== undefined ? { dataDir: options.dataDir } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.sandboxMode !== undefined ? { sandboxMode: options.sandboxMode } : {}),
    ...(options.io !== undefined ? { io: options.io } : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
    resumeSessionId: sessionId,
  });
}

/* ---------------- fork（全装配） ---------------- */

/** fork：边界快照分叉（05 §5.0 机制单源在 SessionManager.fork；与 run --fork / TUI fork 同机——钩子保真 + 单活跃机占标记） */
async function runFork(options: SessionsEntryOptions, target: string): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const assembly = await assembleHostStack({
    runtime: {
      ...(options.dataDir !== undefined ? { dataDir: options.dataDir } : {}),
    },
    noPlugins: false, // fork 与 TUI 同构装载面——session_before_fork 钩子（checkpoint gate 等）保真
    debug: false,
    version: options.version,
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.sandboxMode !== undefined ? { sandboxMode: options.sandboxMode } : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
  });
  if (!assembly.ok) {
    err(assembly.message); // 单活跃机/开库/启用清单损坏——干净退出档（不写 crash.log）
    return assembly.exitCode;
  }
  try {
    // 源目标参解析（R178——id 或名单源；manager.fork 的缺席 throw 是调用序 bug
    // 面〔PERSIST_DATA_CORRUPT〕——CLI 人面把打错 id / 名呈报为干净失败档）
    const sourceId = resolveTargetOrReport(assembly.runtime.persistence, target, err);
    if (sourceId === undefined) return 1;
    let forked: Awaited<ReturnType<typeof assembly.stack.manager.fork>>;
    try {
      forked = await assembly.stack.manager.fork(sourceId);
    } catch (error) {
      err(`fork 失败：${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
    if (forked.status === 'vetoed') {
      // session_before_fork 钩子否决——非错误路径但 fork 无法进行（退 1 执行失败档）
      err(`fork 被钩子否决：${forked.reason}`);
      return 1;
    }
    // 分叉血缘 notice（R187——fork 时落宿主 session/notice 血缘块；CLI 分叉的
    // 会话续接进 TUI 同样有血缘块）：父题取 manager 展示题读面；落点在消费位
    // 非 fork 体内（05 §5.2 露头契约），种子形状不变
    const parentTitle = assembly.stack.manager.displayTitleOf(sourceId);
    appendForkLineageNotice(forked.driver.session, {
      parentId: sourceId,
      ...(parentTitle !== undefined ? { parentTitle } : {}),
    });
    out(`已分叉：${forked.sessionId}`);
    out(`  源会话 ${sourceId}（种子 ${forked.lineage.seedLength} 事件）`);
    out(`  续接：berry sessions resume ${forked.sessionId}`);
    return 0;
  } finally {
    await assembly.runtime.shutdown();
  }
}

/* ---------------- rename（CLI 第七动词——零装配直开库） ---------------- */

/**
 * rename：会话显式题改名（2026-09-30 人面改名批——/rename TUI 命令的 CLI
 * 半边；净化+200 帽单源 clampTitleText 与 TUI 注入侧同源〔05 §9 写面硬律
 * ——必经净化组合，两载体共享〕）。updateSessionTitle 裸写薄层（净化责任
 * 在人面入口非存储层）；净化归空拒不落库退 1（库行原值不动）；缺席 id
 * 干净退 1（runFork 同形文案）。
 */
async function runRename(options: SessionsEntryOptions, target: string, title: string): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const clamped = clampTitleText(title);
  if (clamped === '') {
    err('新名字只含不可见字符（空格/零宽字符等看不见的内容）——未保存，换一个再试');
    return 1;
  }
  // 零装配直开库（openReadSide 形——短命写动词同读腿豁免族：不开运行时、
  // 不占单活跃机标记、不装载插件；title 单列 UPDATE 非事件路径同步小写）
  const persistence = openReadSide(options, err);
  try {
    // 目标参解析（R178——id 或名；全集池）：回执呈解析后的 id（名 → id 可辨）
    const sessionId = resolveTargetOrReport(persistence, target, err);
    if (sessionId === undefined) return 1;
    if (!persistence.updateSessionTitle(sessionId, clamped)) {
      err(`会话不存在：${target}——用 sessions list 查现有 id 或名`);
      return 1;
    }
    out(`已改名：${sessionId} → ${clamped}`);
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- export（CLI 对等位——零装配直开库） ---------------- */

/**
 * export：会话导出 markdown/jsonl（07 §4.1 命令面增补批 CLI 对等位——
 * /export TUI 命令同腿：runSessionExportCommand 拼装/落盘/回执单源两消费；
 * 05 §5.1 对偶动词面批扩 --format jsonl 事件级金样形——import 的对偶产物）。
 * CLI 零装配形无驱动活体——事件真源 = durable 库行（loadSession 全量读）；
 * 行缺席 = SESSION_NOT_FOUND 干净退 1（打错 id 不落盘不造文件）。落盘目录 =
 * 数据目录（dbPath 路径梯子独立——exports/ 恒随 dataDir）。
 */
async function runExport(options: SessionsEntryOptions, id: string, format: SessionExportFormat): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const persistence = openReadSide(options, err);
  try {
    const outcome = await runSessionExportCommand([id], id, {
      dataDir: options.dataDir ?? resolveDataDir(),
      rowOf: (sessionId) => persistence.store.getSessionRow(sessionId),
      // CLI 零装配形：库行即全量（durable 面真源——另一进程 write-behind 未
      // flush 的事件不在 CLI 可见面，属 durable 边界非缺陷）
      eventsOf: (sessionId) =>
        persistence.hasSession(sessionId) ? persistence.loadSession(sessionId).log.events() : undefined,
      focusedId: () => null, // CLI 无焦点位——id 恒由解析层必带（显式参形）
      format, // 两形态分账归拼装单源（缺省 markdown 呈现形完全不变）
    });
    if (!outcome.ok) {
      err(outcome.text);
      return 1;
    }
    out(outcome.text); // 回执一行路径（/memory-export 同形）
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- import（第九动词——零装配直开库，05 §5.1 对偶动词面） ---------------- */

/**
 * 洪水闸限流器（模块级单例——SessionSpawnLimiter 首个生产接线位：单进程
 * 滑动窗 100/分钟防失控脚本以导入洪水填库。CLI 短命进程形每进程独立账本
 * ——跨进程限流非本闸射界，如实弱化）。
 */
const importSpawnLimiter = new SessionSpawnLimiter();

/**
 * import：金样导入（05 §5.1 导出/导入对偶动词面——export --format jsonl 的
 * 对偶半边；delete/reindex/rename 同形零装配直开库：不开运行时/不占单活跃
 * 机标记/不装载插件）。六步：
 * ① 读文件（缺席 = 人读句退 1）→ ② 导入四闸中的三闸（身份/词汇+形状/配对
 * ——runImportGates 单源，BaseError 折人读句退 1）→ ③ 种子锚校验（切片档
 * 锚定：isSeededPrefix(events, length, false)——导入流无 end-seed 尾条，
 * 尾条即末事件）→ ④ 洪水闸（SessionSpawnLimiter.acquire——超限退 1）→
 * ⑤ createSeededSession 种子前缀拷贝重建（同步落库、seq 原序 0..N 不重编、
 * 信封零字段重写、归属列落新 id）→ ⑥ 回执新会话 id + 指路续接。
 * 退出码：0 成功 / 1 文件缺席·各闸拒；用法错（缺参/多参）归解析层退 2。
 */
async function runImport(options: SessionsEntryOptions, file: string): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  // 零装配直开库（openReadSide 形——短命写动词同读腿豁免族）
  const persistence = openReadSide(options, err);
  try {
    // ① 读文件（utf-8 文本——JSONL 逐行解析归闸；缺席/读不了 = 人读句退 1）
    let text: string;
    try {
      text = readFileSync(file, 'utf-8');
    } catch {
      err(`导入文件读不了：${file}——先确认文件路径再试`);
      return 1;
    }
    // ② 四闸中的三闸（真辖文件内容的纯校验单源——身份/词汇+形状/配对）；
    // BaseError 折「码：人读原因」退 1（/export SESSION_NOT_FOUND 同形）
    let parsed: ParsedImport;
    try {
      parsed = runImportGates(text);
    } catch (error) {
      if (error instanceof BaseError) {
        err(`${error.code}：${error.message}`);
        return 1;
      }
      throw error;
    }
    // ③ 种子锚校验（切片档锚定——requireEndSeed=false：导入流整体即种子前
    // 缀，尾条即末事件；fork 流〔尾条恰 end-seed〕同过——切片档不查尾类型）
    if (!isSeededPrefix(parsed.events, parsed.events.length, false)) {
      const bad = new BaseError(
        'SESSION_IMPORT_BAD_FORMAT',
        `导入事件流不是合法种子前缀（seq 须从 0 连续、尾条对齐长度——文件可能被截半）`,
      );
      err(`${bad.code}：${bad.message}`);
      return 1;
    }
    // ④ 洪水闸（会话增生限流——防导入洪水填库；超限 SESSION_SPAWN_RATE_LIMIT 退 1）
    try {
      importSpawnLimiter.acquire();
    } catch (error) {
      if (error instanceof BaseError) {
        err(`${error.code}：${error.message}`);
        return 1;
      }
      throw error;
    }
    // ⑤ 种子前缀拷贝重建（同步落库不返回幻影 id；seq 原序 0..N 不重编、信
    // 封零字段重写——事件无 sessionId 字段，归属由 events 表 session_id 列
    // 承载天然落新 id；origin='import' 血缘自记）
    const log = persistence.createSeededSession(parsed.events, { origin: 'import' });
    // 导入计划态收敛（05 §5.1 / 03 §10.5 ③B 批注⑧）：导入文件末态非 Inactive 时，
    // 在种子后追加 plan/mode{state:'inactive'} 校正事件并刷盘（不导入 plan.md 与 blob）
    if (safeFoldPlanMode(parsed.events) !== 'inactive') {
      log.append('plan/mode', { state: 'inactive' });
      await persistence.flush();
    }
    // ⑥ 回执：导入计数 + 新会话 id + 指路续接（runFork 回执同形）
    out(`已导入 ${parsed.events.length} 事件 → 新会话 ${log.sessionId}`);
    out(`  续接：berry sessions resume ${log.sessionId}`);
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- delete（CLI 第八动词——零装配直开库，两段式 --confirm） ---------------- */

/**
 * delete：会话删除（05 §2.5 会话删除编排定形注②④——CLI 零装配直开库形：
 * 不开运行时/不占单活跃机标记/不装载插件〔reindex/rename 同形〕，
 * persistence.deleteSession 直达——flush 先行〔在飞写排干承载〕+ sessions/
 * events/session_fts 三表删）。两段式 = plugins uninstall --confirm 同形：
 * 无旗标只读报告（既有清单字段 + export 留底提示 + 指路 --confirm 退 0），
 * 有旗标直删（回执带竞窗警示句）。缺席 id 两段同律诚实拒退 1（用法错归
 * 解析层退 2 既有）。
 */
async function runDelete(options: SessionsEntryOptions, target: string, confirm: boolean): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  // 零装配直开库（openReadSide 形——短命写动词同读腿豁免族）
  const persistence = openReadSide(options, err);
  try {
    // 目标参解析（R178——id 或名；全集池；两段同律——缺席 / 多名在只读报告前即拒）
    const sessionId = resolveTargetOrReport(persistence, target, err);
    if (sessionId === undefined) return 1;
    if (!confirm) {
      // 报告行读：目标解析池（listSessionsAll）已证行在，但那是另一条同步读——两条读之间
      // 别的进程可提交删除（WAL 单写者锁不跨语句持有），落空即诚实退 1 而非抛栈
      //（二轮窄审 N-C1）；直删档的竞窗缺席由 deleteSession 返 false 诚实拒
      const row = persistence.store.getSessionRow(sessionId);
      if (row === undefined) {
        err(`会话不存在：${target}——用 sessions list 查现有 id 或名`);
        return 1;
      }
      // 只读报告档：零删——既有清单字段（runList 同形字段源）+ 留底提示 +
      // 指路确认旗标（不可逆警示与 TUI 确认文案同源——定形注①明文）
      out(`将删除会话（只读报告——确认删除加 --confirm）：`);
      out(
        `  ${row.id}  ${titleOf(row)}  创建 ${isoOf(row.createdAt)}  更新 ${isoOf(row.updatedAt)}  ${lineageOf(row.origin, row.parentId)}`,
      );
      out(
        '  可先 berry sessions export <id> --format jsonl 无损留底；加 --confirm 后含审批记录在内的全部会话史将被删除，且不可恢复。',
      );
      return 0;
    }
    // 直删档（flush 先行 + 三表删单源在 persistence.deleteSession；false =
    // 预检后的竞窗缺席——同律诚实拒）
    const gone = await persistence.deleteSession(sessionId);
    if (!gone) {
      err(`会话不存在：${sessionId}——用 sessions list 查现有 id 或名`);
      return 1;
    }
    out(`已删除：${sessionId}`);
    out(
      '  竞窗警示：若该会话正被其他 berry 进程（TUI/守护）持有，请先关闭对应进程再删——直删会使该进程后续写笔落库成孤儿行。',
    );
    return 0;
  } finally {
    await persistence.close();
  }
}

/* ---------------- archive / unarchive（R178——第十/十一动词，零装配直开库） ---------------- */

/**
 * archive / unarchive：会话归档位翻（07 §5 L563 R178——05 §2.5 归档定形注 CLI
 * 对等位；零装配直开库〔rename/delete 同形：不开运行时/不占单活跃机标记/不装载
 * 插件〕，persistence.archiveSession 位翻直达——位翻非删行、不触 updated_at、零
 * flush）。目标参 = id 或名（resolveSessionTarget 单源）：`archive` 查**活跃集**
 * （已归档行按名寻址落空 → 「会话不存在」诚实拒——不重翻时刻）、`unarchive` 查
 * **归档集**；缺席 / 多名退 1（多名指路 UUID 消歧——候选全列）。位翻 missing
 * （解析后竞窗缺席）同律诚实拒。
 */
async function runArchive(options: SessionsEntryOptions, target: string, archive: boolean): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  const persistence = openReadSide(options, err);
  try {
    const sessionId = resolveTargetOrReport(persistence, target, err, archive ? 'active' : 'archived');
    if (sessionId === undefined) return 1;
    const outcome = persistence.archiveSession(sessionId, archive);
    if (outcome === 'missing') {
      err(`会话不存在：${sessionId}——用 sessions list 查现有 id 或名`);
      return 1;
    }
    out(archive ? `已归档：${sessionId}` : `已恢复：${sessionId}`);
    return 0;
  } finally {
    await persistence.close();
  }
}
