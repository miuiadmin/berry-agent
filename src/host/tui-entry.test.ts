/**
 * host/tui-entry 组合根测试——TUI 主入口装配序（真盘真库 + faux provider +
 * 注入 TerminalIO——mock 只停在模型层）。
 *
 * 钉死：空框直退 0 / 提交流转全链（输入字节 → 编辑器 → 提交 → 驱动 → faux
 * 模型）/ 同 cwd 重启续接（resume 投影首画回读历史）/ 运行时组装失败退 1 /
 * `--port` webui 咬合（横幅走屏留痕面只带 URL、token 不入屏、退出收场面）/
 * `--no-plugins` 自救链入口腿（E14——坏插件现场锁死对照 + 安全模式起得来）。
 * 输入驱动走真 InputDecoder（'\r' 提交、'\x04' ctrl+d 空框退出）。
 */
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';

import type { NotifyLevel, TerminalIO } from '../channels/index.js';
// 前景色 SGR 参数段单源（Wave 7 冷读首轮 F3 M31——血缘块 accent 样式的字节级断言；
// 深面 import 走测试文件豁免律）
import { colorSgrFg } from '../channels/engine/index.js';
// R105 进程级链接呈现槽观测面（首轮独立冷读乙路 F8 补锁）：探测纯函数经 channels 公开面；
// 槽读函数不在公开面——深面 import 走测试文件豁免律（与 tui-entry 写入位同一模块实例）
import {
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  detectHyperlinkCarrier,
  formatTuiModeSavedReceipt,
  hyperlinkEnvOf,
  TRANSCRIPT_MODE_ENV,
  withReplayedInput,
} from '../channels/index.js';
import { processLinkContext } from '../channels/tui/markdown/link-display.js';
// 引导面帧动画段帧表（39 池 P4 真装配锁断言——深面 import 走测试文件豁免律）
import { BOOT_FRAME_FAMILIES } from '../channels/tui/boot/boot-animation.js';
// 缺省暗板 accent 色值（同上——accent SGR 期望值由色板单源推导，不手抄色号；
// 真彩档解析同生产装配 resolveTheme 单源）
import { DARK_PALETTE, resolveTheme } from '../channels/tui/theme/index.js';
// 受控子代理只读门白名单单源（Wave 2 二轮冷读 #1 结构锁——深面 import 走测试文件豁免律）
import { PARENT_OWNED_ALLOWED_COMMANDS } from '../channels/tui/backend/tui-backend.js';
// R03 陈述段四行三形的常量 / 模板（面板件公开面——面板文本锁的期望单源；深面 import 走测试文件豁免律）
import {
  DANGER_CONFIRM_NO_MORE_ASKS,
  DANGER_CONFIRM_STILL_ASKED,
  DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT,
  DANGER_CONFIRM_STILL_DENIED,
  dangerConfirmAcceptHintOf,
  dangerConfirmPolicyChangeLine,
  dangerConfirmPolicyExplicitLine,
  dangerConfirmPolicyKeepLine,
} from '../channels/tui/panels/danger-tier-confirm.js';
import { BaseError } from '../contracts/index.js';
import type { JobEntry, JobKind, SessionEvent, ThinkingLevel } from '../contracts/index.js';
import {
  APPROVAL_SETTLED_EVENT,
  foldSessionApprovalPolicy,
  MODE_PAIR_APPROVAL_POLICY,
  ZERO_SESSION_USAGE,
  setSessionApprovalPolicy,
  setSessionMode,
  setSessionModel,
  setSessionThinkingLevel,
} from '../conversation/index.js';
import { SessionLog } from '../session/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';
import type { ApprovalSettledNotice } from '../conversation/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import { fauxProvider, modelMetaSourceOf, unregisterCustomProviderDef } from '../llm/index.js';
import type { Provider } from '../llm/index.js';
import { Persistence, resolveDatabasePathIn } from '../persist/index.js';

import { createHostRuntime, HOST_MIGRATION_TAIL } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import { readHostSettings, readRawCustomProviders, SETTINGS_BASENAME } from './settings-store.js';
import { AUTO_APPROVE_SEATED_RECEIPT_NOTE, sandboxModeReceipt, thinkingLevelReceipt } from './session-tier-copy.js';
import { exitCommandItems, commandArgumentItems, commandItems } from './static-completions.js';
import {
  countRunningTasksForQuit,
  formatExitUsageLine,
  footerTiersOf,
  headerTierOf,
  approvalDecisionLinesOf,
  resolveTuiTierFlags,
  runTuiEntry,
  readSingleKeyFromIo,
  readLogTailLines,
  saveTuiModePreference,
} from './tui-entry.js';
import type { ConversationStack } from './conversation-stack.js';
import { parseCli } from './cli.js';
import { runMarketplaceEntry } from './marketplace-cmd.js';

/* ---------------- 捕获缝：channels barrel passthrough（仅记录 todoFor 注入面） ---------------- */

/** 装配期捕获位（vi.hoisted——vi.mock 工厂提升到文件顶，捕获体必须同步可用） */
const todoForCapture = vi.hoisted(() => ({
  fn: undefined as
    | ((sessionId: string) => readonly { readonly status: string; readonly content: string }[] | null | undefined)
    | undefined,
}));

/** 终退排空接线序事件账（挖掘 26 轮 [9]）：drainInput/stop 调用序——drain 先于 stop */
const exitSeqCapture = vi.hoisted(() => ({ events: [] as string[] }));

/** 屏幕模型装配捕获位（B10——记录传给 TuiBackend 的 screenModel 最终消解结果） */
const screenModelCapture = vi.hoisted(() => ({
  value: undefined as 'inline' | 'owned' | undefined,
}));

/** notify 调用账捕获位（B10——降级告知的触发 / 一次性 / 级别负向性质锁；序列 [message, level]） */
const notifyCapture = vi.hoisted(() => ({
  calls: [] as Array<{ message: string; level: string | undefined }>,
}));

/** 命令注册面捕获位（Wave 2 二轮冷读 #1 结构锁——观测真实装配的 localCommands 与 lookupCommand） */
const commandSurfaceCapture = vi.hoisted(() => ({
  localCommands: undefined as
    | readonly {
        readonly name: string;
        readonly description?: string;
        readonly aliases?: readonly string[];
        readonly availableDuringTask?: boolean;
        readonly hidden?: boolean;
        readonly run?: () => void;
        /** 内联实参位（R39——带参形执行体；Wave 7 冷读首轮 F2 面板闸锁经此直调真实装配闭包） */
        readonly inlineArgs?: {
          readonly validate: (argv: readonly string[], raw?: string) => string | null;
          readonly run: (argv: readonly string[], raw?: string) => void;
        };
      }[]
    | undefined,
  lookupCommand: undefined as
    ((name: string) => { readonly name: string; readonly availableDuringTask?: boolean } | undefined) | undefined,
}));

// passthrough 单点包裹（issue barrel 捕获先例同形——run-issue-verify.test.ts）：
// spread 全真导出 + TuiBackend 构造时记录注入的 todoFor 后原样转发——零行为
// 替身，捕获到的是 tui-entry 装配的生产闭包本体（todoFor 折叠 memo 行为锁
// 的直接观测缝——本文件运行时零依赖该 barrel，mock 只作用于 tui-entry 导入）
vi.mock('../channels/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../channels/index.js')>();
  const RealTuiBackend = actual.TuiBackend;
  class CapturingTuiBackend extends RealTuiBackend {
    constructor(
      io: ConstructorParameters<typeof RealTuiBackend>[0],
      options: ConstructorParameters<typeof RealTuiBackend>[1],
    ) {
      todoForCapture.fn = options?.todoFor;
      screenModelCapture.value = options?.screenModel;
      commandSurfaceCapture.localCommands = options?.localCommands;
      commandSurfaceCapture.lookupCommand = options?.lookupCommand;
      super(io, options);
      // 终退排空接线序观测缝（挖掘 26 轮 [9]）：drainInput 先于 stop = 07
      // §4.1 件5 编舞序。运行时条件探测 wrap——修前 drainInput 缺席零记录
      //（红锚即「无 drain」），非类型面依赖
      const self = this as unknown as { drainInput?: (...args: unknown[]) => Promise<void> };
      if (typeof self.drainInput === 'function') {
        const origDrain = self.drainInput.bind(this);
        self.drainInput = async (...args: unknown[]) => {
          exitSeqCapture.events.push('drain');
          return origDrain(...args);
        };
      }
      const origStop = this.stop.bind(this);
      this.stop = () => {
        exitSeqCapture.events.push('stop');
        origStop();
      };
    }

    /** notify 记账后原样转发（零行为替换——B10 降级告知序列的观测缝） */
    notify(message: string, opts?: { level?: NotifyLevel; hint?: string }): void {
      notifyCapture.calls.push({ message, level: opts?.level });
      super.notify(message, opts);
    }
  }
  return { ...actual, TuiBackend: CapturingTuiBackend };
});

/* ---------------- 测试基建 ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** faux 响应脚本件（pi-ai 面形状——'ok' 文本终态） */
function messageOf(text = 'ok'): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 带计量的 faux 响应件（今日段结算锚测试——usage 非零可断言段在场） */
function meteredEntryMessage(input: number, output: number): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output },
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 假终端（TerminalIO 最小实现——字节流收账 + 输入监听就绪门） */
class FakeTerminalIO implements TerminalIO {
  output = '';
  private listener: ((data: string) => void) | null = null;
  private readonly readyWaiters: Array<() => void> = [];
  private readonly resizeListeners = new Set<() => void>();
  private raw = false;
  /** 几何（测试可设——resize 场景直接改字段后 emitResize；MemoryTerminalIO 同形） */
  public columns = 100;
  public rows = 24;

  write(data: string): void {
    this.output += data;
  }
  size(): { columns: number; rows: number } {
    return { columns: this.columns, rows: this.rows };
  }
  setRawMode(enable: boolean): void {
    this.raw = enable;
  }
  isRaw(): boolean {
    return this.raw;
  }
  pause(): void {}
  resume(): void {}
  onInput(listener: (data: string) => void): () => void {
    this.listener = listener;
    for (const w of this.readyWaiters.splice(0)) w();
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }
  onResize(listener: () => void): () => void {
    this.resizeListeners.add(listener);
    return () => this.resizeListeners.delete(listener);
  }
  /** 测试注入：驱动全部 resize 监听器（几何已由测试侧先行改定——MemoryTerminalIO 同形） */
  emitResize(): void {
    for (const listener of [...this.resizeListeners]) listener();
  }
  /** 等输入管线挂接（backend.start 订阅后） */
  async ready(): Promise<void> {
    if (this.listener !== null) return;
    await new Promise<void>((resolve) => this.readyWaiters.push(resolve));
    await tick();
  }
  /** 喂输入字节（经真 InputDecoder——键序全真） */
  send(data: string): void {
    this.listener?.(data);
  }
}

/** 微任务推进（write-behind 微任务节流的落账等待） */
function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 轮询至谓词真（有界——faux 调用计数/输出字节等待） */
async function until(predicate: () => boolean, budgetMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > budgetMs) throw new Error('轮询超时（装配序未达预期态）');
    await tick();
  }
}

/** 去空白比对形（长回执终端折行断字——行间填充空白剥除后整句比对） */
function squash(out: string): string {
  return stripAnsi(out).replace(/\s+/g, '');
}

/** ANSI 转义剥除（期望帧匹配用——界面美化役批⑦ user 块 '› ' 前缀段带样式，SGR 串隔断字面匹配） */
function stripAnsi(out: string): string {
  return out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

/**
 * 退出摘要直写位截获（R-10：出屏后 process.stdout 直写、不经 io——spy 只拦该位；
 * 用完必 restore）。续接行两把锁（可执行性 / 双会话 id 位判别）共用。
 */
function spyStdoutWrite(): { chunks: string[]; restore: () => void } {
  const chunks: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((c: string | Uint8Array) => {
    chunks.push(String(c));
    return true;
  }) as typeof process.stdout.write);
  return { chunks, restore: () => spy.mockRestore() };
}

/**
 * 退出摘要续接行解析（07 篇 L349 主控补充注 ③ 写法——可执行性锁与双会话 id 位判别锁共用）：
 * 先剥 SGR（cyan 游程否则粘进程序词）→ 取「继续会话：」整行 → 之后按空白切词 →
 * 剥程序词 berry（parseCli 收去程序词的 argv）后喂 parseCli。
 */
function parseResumeLine(stdoutText: string): { line: string; words: string[]; parsed: ReturnType<typeof parseCli> } {
  const line = stripAnsi(stdoutText)
    .split('\n')
    .find((candidate) => candidate.startsWith('继续会话：'));
  if (line === undefined) throw new Error('退出摘要未见续接行');
  const words = line.slice('继续会话：'.length).trim().split(/\s+/);
  return { line, words, parsed: parseCli(words.slice(1)) };
}

/**
 * 续接行命令三断言（ok / kind === 'sessions' / sub.sub === 'resume'）→ 回 id 位。
 * 用法错带解析器原话抛出（修前红落点：旧官形喂解析器 = 位置参数数目不符）。
 */
function resumeIdAsserting(parsed: ReturnType<typeof parseCli>): string {
  if (!parsed.ok) throw new Error(`续接行不可执行（CLI 解析用法错）：${parsed.message}`);
  expect(parsed.ok).toBe(true);
  expect(parsed.command.kind).toBe('sessions');
  if (parsed.command.kind !== 'sessions') throw new Error('续接行未解析为 sessions 命令');
  expect(parsed.command.sub.sub).toBe('resume');
  if (parsed.command.sub.sub !== 'resume') throw new Error('续接行未解析为 resume 子命令');
  return parsed.command.sub.id;
}

/**
 * notify 级标符号（2026-12-05 码面冷读四轮——回执级别锁）：只读 tui-backend 的
 * `NOTIFY_SYMBOLS` 表（件内私有、不为测试开导出面、本测试不改件）——级标锁据此取符号，
 * 表若改字则锁随表。回执行首 = 「{符号} {正文}」。
 */
function notifySymbolOf(level: 'info' | 'warn' | 'error'): string {
  const source = readFileSync(new URL('../channels/tui/backend/tui-backend.ts', import.meta.url), 'utf8');
  const tableStart = source.indexOf('const NOTIFY_SYMBOLS');
  const tableEnd = source.indexOf('});', tableStart);
  const match = tableStart >= 0 ? new RegExp(`${level}:\\s*'([^']+)'`).exec(source.slice(tableStart, tableEnd)) : null;
  if (match === null) throw new Error(`tui-backend NOTIFY_SYMBOLS 表缺 ${level} 位（级标锁取不到符号）`);
  return match[1]!;
}

/** 临时目录族（数据目录 × 工作区目录统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function rigDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

/** 入口速记（faux provider 预脚本 + 假终端；dataDir 注入——装配段在入口内自装；
 * overrides 选填覆盖面（批D——env 键合并其余直覆，补全注入不破既有两参调用点） */
async function rigEntry(dataDir: string, cwd: string, overrides: Partial<Parameters<typeof runTuiEntry>[0]> = {}) {
  const { env: extraEnv, ...rest } = overrides;
  const faux = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
  faux.setResponses([() => messageOf(), () => messageOf(), () => messageOf()]); // 多轮余量
  const io = new FakeTerminalIO();
  const providers: readonly Provider[] = [faux.provider];
  const entry = runTuiEntry({
    flags: { noPlugins: false, debug: false },
    io,
    cwd,
    version: 'test',
    dataDir, // 真装配面（12f-3 起 runtime 注入面已除——装配序公共段唯一真源）
    providers,
    model: 'faux-entry/m1', // faux-only 运行时必须点名模型（缺省解析 anthropic 档必失败）
    // 启动版本检查关断（07 §8.5 第 6 条——单元测试零网络律；接线锁另有专测注桩）
    // FAUX_ENTRY_API_KEY 缺省就绪（R60 凭证预检与 modelCredentialStatus 同源——测未配置态显式覆写 undefined）
    env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_ENTRY_API_KEY: 'test-key', ...(extraEnv ?? {}) },
    ...rest,
  });
  await io.ready(); // 输入管线挂接（backend.start 已过）
  return { entry, io, faux };
}

describe('exitCommandItems 退出词补全源（07 §4.1 /exit 批；2026-12-02 R06 批注②——/quit 恢复为隐藏别名，补全源仍不列）', () => {
  it('空 query 单词（/quit 隐藏别名——补全面不供给）；前缀过滤；replacement/detail 形齐', () => {
    expect(exitCommandItems('')).toEqual([expect.objectContaining({ label: '/exit', replacement: '/exit ' })]); // 命令条目尾空格（R25 ①——Wave 1a 冷读闸清偿同律）
    expect(exitCommandItems('ex').map((item) => item.label)).toEqual(['/exit']);
    expect(exitCommandItems('qu')).toEqual([]); // /quit 隐藏别名——补全源与 /help 不列、键入即生效（R06 批注②）
    expect(exitCommandItems('zz')).toEqual([]); // 无关前缀零条目
  });
});

describe('commandItems 命令名补全源尾空格（R25 ①「斜杠弹层补 `/name `」——Wave 1a 冷读闸清偿：规范批注与 codex slash_input.rs:543-552 同形；修前红：replacement `/name` 无尾空格、应用后光标停在词尾不进续打位）', () => {
  it('通道命令条目 replacement 尾补一个空格（与参数源「尾空格直进续打位」同律）；label 不带尾空格、detail 透传', () => {
    const specs = [{ name: 'status', description: '状态页' }, { name: 'sessions' }];
    const all = commandItems(specs, '');
    expect(all.map((item) => [item.label, item.replacement])).toEqual([
      ['/status', '/status '],
      ['/sessions', '/sessions '],
    ]);
    expect(all[0]?.detail).toBe('状态页'); // 说明位透传不变
    expect(commandItems(specs, 'se').map((item) => item.replacement)).toEqual(['/sessions ']); // 前缀过滤后同形
  });
});

describe('commandArgumentItems 命令参数补全源（R6 批 10j）', () => {
  it('四命令首参子动词：全量 + 前缀/子序列过滤 + 带参者尾空格', () => {
    // approval 全量（priorArgs 空 = 首参位）
    const all = commandArgumentItems('approval', '', []);
    expect(all.map((i) => i.label)).toEqual(['status', 'entries', 'explain', 'preset']);
    // 无参动词无尾空格、带参动词尾空格（应用后直进下一 token 位）
    expect(all.find((i) => i.label === 'status')?.replacement).toBe('status');
    expect(all.find((i) => i.label === 'preset')?.replacement).toBe('preset ');
    // 前缀 + 子序列两档（'pl' → plugins 前缀命中集）
    expect(commandArgumentItems('plugins', 'li', []).map((i) => i.label)).toEqual(['list']);
    // 'p' 前缀 preview 置顶 + 子序列 help（尾 p）随后——前缀组在前 fuzzy 组在后
    expect(commandArgumentItems('rewind', 'p', []).map((i) => i.label)).toEqual(['preview', 'help']);
    expect(commandArgumentItems('doors', '', []).map((i) => i.label)).toEqual(['list', 'open', 'close']);
  });

  it('goal 首参子动词六枚（A-6 组γ + 03 §10.5 abandon 开面——修前红位：goal 不在 SUBVERBS_BY_COMMAND 静态面零补全）', () => {
    const all = commandArgumentItems('goal', '', []);
    expect(all.map((i) => i.label)).toEqual(['create', 'list', 'show', 'wake', 'approve', 'abandon']);
    // 无参动词无尾空格、带参动词尾空格（create/show/wake/approve/abandon 带尾参）
    expect(all.find((i) => i.label === 'list')?.replacement).toBe('list');
    expect(all.find((i) => i.label === 'wake')?.replacement).toBe('wake ');
    expect(all.find((i) => i.label === 'abandon')?.replacement).toBe('abandon ');
  });

  it('深位枚举：approval preset 预设名（safety 单源）；doors open 能力名', () => {
    const presets = commandArgumentItems('approval', '', ['preset']);
    expect(presets.map((i) => i.label)).toEqual(['conservative', 'balanced', 'open']); // safety 预设三档单源
    expect(presets[0]?.replacement).toBe('conservative '); // 枚举应用后尾空格
    expect(presets[0]?.detail).toBeTruthy(); // 描述随行（safety 单源文本）
    const caps = commandArgumentItems('doors', '', ['open']);
    expect(caps.length).toBeGreaterThan(0); // contracts 面目录派生（非空集）
    expect(caps.every((i) => i.replacement.endsWith(' '))).toBe(true);
    // 深位失配（preset 后第三位 / 非 open·close 的 doors 动词后）——零条目
    expect(commandArgumentItems('approval', 'x', ['preset', 'y'])).toEqual([]);
    expect(commandArgumentItems('doors', 'x', ['list'])).toEqual([]);
  });

  it('未知命令 / 非首参位（活体 id 值）→ 零条目', () => {
    expect(commandArgumentItems('model', '', [])).toEqual([]); // 静态面未接的命令
    expect(commandArgumentItems('plugins', 'id', ['mount'])).toEqual([]); // 插件 id = 活体值不在静态面
  });

  it('【修前红】原型链键防御：commandArgumentItems 对 constructor / toString / valueOf 等原型链键返回空集不抛 TypeError', () => {
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(commandArgumentItems(key, '', [])).toEqual([]);
    }
  });
});

describe('readLogTailLines /debug 尾窗读（行为等价锁——尾 50 行与全读 split 逐行相等）', () => {
  /** 等价基准（旧实现全读形）：readFileSync 全文 split + 尾换行伪行去一 + slice(-50) */
  const fullReadTail = (path: string): readonly string[] => {
    const lines = readFileSync(path, 'utf8').split('\n');
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    return lines.slice(-50);
  };

  /** 写临时文件并回填路径（rigDir 入清账族） */
  const writeTempLog = (prefix: string, content: string): string => {
    const dir = rigDir(prefix);
    const path = join(dir, 'daemon.log');
    writeFileSync(path, content);
    return path;
  };

  it('大文件（> 初始 64KiB 窗）：尾 50 行与全读逐行相等——窗口跨残行首行丢弃', () => {
    // 2000 行 × 每行 ~40 字节 ≈ 80KiB（超 64KiB 初始窗——窗口必跨残行）
    const content = Array.from({ length: 2000 }, (_, i) => `2026-09-23 line-${i} 混排中文对齐宽\n`).join('');
    const path = writeTempLog('entry-tail-big-', content);
    expect(readLogTailLines(path, 50)).toEqual(fullReadTail(path));
  });

  it('行数不足 50（小文件）：全行相等', () => {
    const path = writeTempLog('entry-tail-small-', 'a\nb\nc\n');
    expect(readLogTailLines(path, 50)).toEqual(['a', 'b', 'c']);
    expect(readLogTailLines(path, 50)).toEqual(fullReadTail(path));
  });

  it('空文件 → 空行集（与全读形一致）', () => {
    const path = writeTempLog('entry-tail-empty-', '');
    expect(readLogTailLines(path, 50)).toEqual([]);
  });

  it('无尾换行文件：末行不丢（伪行去一只吃尾换形）', () => {
    const path = writeTempLog('entry-tail-noeol-', 'x\ny\nz（无尾换行）');
    expect(readLogTailLines(path, 50)).toEqual(['x', 'y', 'z（无尾换行）']);
  });

  it('小窗注入形（扩窗重读）：50 长行 × 窗 256B——多轮扩窗至文件头产出仍等价', () => {
    // 50 行 × 每行 ~60 字节 ≈ 3KB；初始窗 256B 只够 4 行 → 连续扩窗至全覆盖
    const lines = Array.from({ length: 50 }, (_, i) => `row-${String(i).padStart(3, '0')}——padding-padding\n`);
    const path = writeTempLog('entry-tail-grow-', lines.join(''));
    expect(readLogTailLines(path, 50, 256)).toEqual(lines.map((l) => l.slice(0, -1)));
    expect(readLogTailLines(path, 50, 256)).toEqual(fullReadTail(path));
  });

  it('小窗注入形（行数不足但窗已盖全文件）：首行完整不丢', () => {
    const path = writeTempLog('entry-tail-cover-', 'l1\nl2\nl3\n');
    // 窗 1024B > 文件——一次盖全，start === 0 首行完整保留
    expect(readLogTailLines(path, 50, 1024)).toEqual(['l1', 'l2', 'l3']);
  });

  it('文件不存在 → null（诚实缺席形——开屏同缺席呈现）', () => {
    expect(readLogTailLines(join(rigDir('entry-tail-miss-'), 'nope.log'))).toBeNull();
  });
});

/* ---------------- --port 开面失败分档（E3——run-entry :437 干净退出档同律） ---------------- */

/**
 * 占位 TCP 端口（run-entry.test.ts 同形公共手法）：node:http 真监听
 * 127.0.0.1 内核指派口并保持占用——对被测 `--port` 开面即确定性 EADDRINUSE
 * 拒形；调用方 finally 内 close 释放。
 */
async function occupyTcpPort(): Promise<{ port: number; close(): Promise<void> }> {
  const server: Server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr === null || typeof addr === 'string') {
        server.close();
        reject(new Error('address 非 TCP 形（占位端口基建异常）'));
        return;
      }
      resolve({ port: addr.port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
  });
}

describe('runTuiEntry --port 开面失败分档', () => {
  it('端口占用（EADDRINUSE）：干净退 1 + 呈报归一文案 + 不写 crash.log', async () => {
    const occupied = await occupyTcpPort();
    // stderr 收账（呈报走 process.stderr 直写——spy 收集后还原，零跨测试污染）
    const stderrChunks: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    const dataDir = rigDir('entry-port-busy-');
    const faux = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    // 不走 rigEntry 的 io.ready()——失败路 backend 不起屏（ready 永不 resolve）
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false, port: occupied.port },
      io,
      cwd: rigDir('entry-port-ws-'),
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-entry/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
    });
    try {
      await expect(entry).resolves.toBe(1); // 干净退 1（非崩溃档退码同值——分档看下两断言）
      const stderrText = stderrChunks.join('');
      expect(stderrText).toContain('--port 开启失败'); // 呈报锚词（run-entry :440 同文分档）
      expect(stderrText).not.toContain('TUI 运行失败'); // 不落外层通用崩溃档文案
      expect(existsSync(join(dataDir, 'crash.log'))).toBe(false); // 预期内环境态零崩溃取证
    } finally {
      stderrSpy.mockRestore();
      await occupied.close();
    }
  });
});

describe('runTuiEntry 装配序', () => {
  it('空框 ctrl+d 直退 0（零模型调用）', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('entry-data-'), rigDir('entry-ws-'));
    io.send('\x04'); // ctrl+d 空框——全局退出键
    const code = await entry;
    expect(code).toBe(0);
    expect(faux.state.callCount).toBe(0); // 未提交零模型调用
    expect(io.output).toContain('berry-agent'); // 起屏 title 基线（version 注入）
  });

  it('会话头卡装配正锁（挖掘 29 轮 #9——ASM-1 装配缺口族判据：单测直注恒绿+生产零注入——删装配位 sessionHeader 注入四门禁不红，本测是唯一防线）：起屏头卡三值 version/model/directory（R29/spec-1 平面形）', async () => {
    const cwd = rigDir('entry-ws-hdr-');
    const { entry, io } = await rigEntry(rigDir('entry-hdr-'), cwd);
    // 头卡 durable 首块起屏即写；首行三段样式（'>_ ' accent / 名 bold / 版本 dim）
    // SGR 隔断字面匹配——剥除后整行连续（stripAnsi 既有族同法）
    await until(() => stripAnsi(io.output).includes('>_ berry-agent'));
    const screen = stripAnsi(io.output);
    expect(screen).toContain('  >_ berry-agent (vtest)'); // version 注入（rigEntry version: 'test'）+ 两列缩进
    expect(screen).toContain('model: faux-entry/m1'); // 初始模型全形（stack.model 出生快照——运行期换模不回写）
    // 目录行（R29/spec-1）：五列缩进裸路径、无 'directory: ' 标签——rig 工作区在
    // tmpdir（$HOME 外）故 ~ 相对化回落 canonical 全路径直呈（前缀锚）
    expect(screen).toMatch(/^ {5}\S*entry-ws-hdr-/m);
    expect(screen).not.toContain('directory: ');
    // 缺省沙箱模式 workspace-write（非 danger）——零权限提示行
    expect(screen).not.toContain('权限：');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('会话头卡权限提示行装配锁（R29/spec-1——建卡时沙箱模式 danger → 注入 session-tier-copy 短词「无沙箱」单源；删装配位该注入本测即红）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-hdr-danger-'), rigDir('entry-ws-hdr-danger-'), {
      sandboxMode: () => 'danger',
      approvalPolicy: 'ask', // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——danger × ask 显原词「无沙箱」（不依赖缺省）
    });
    await until(() => stripAnsi(io.output).includes('>_ berry-agent'));
    expect(stripAnsi(io.output)).toContain('  权限：无沙箱'); // 两列缩进 + 标签 + 值词（短词表单源）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('终退排空编舞接线（挖掘 26 轮 [9]——修前红）：closer 内 drainInput 先于 stop（07 §4.1 件5 装配侧显式调用位）', async () => {
    exitSeqCapture.events.length = 0;
    const { entry, io } = await rigEntry(rigDir('entry-drain-'), rigDir('entry-ws-'));
    io.send('\x04');
    expect(await entry).toBe(0);
    // 修前红：closer 只 stop——events 仅 ['stop']（drainInput 生产零调用、
    // 运行时探测 wrap 零记录）；修后编舞序 = 排空 → 出屏
    expect(exitSeqCapture.events).toEqual(['drain', 'stop']);
  });

  it('持屏期 stderr 抑制装配判别（挖掘 47 轮件 C——修前红锚为装位判别条件）：注入 io 形不装桩——rig 运行窗 stderr 写直达不被吞、dataDir 零 tui-stderr.log', async () => {
    const dataDir = rigDir('entry-guard-');
    const writes: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);
    try {
      const { entry, io } = await rigEntry(dataDir, rigDir('entry-ws-guard-'));
      process.stderr.write('stderr-guard-probe\n'); // rig 运行窗内探针写
      // 直达未被桩拦（spy 收到即证写点未被装桩遮蔽——vitest worker 诊断面
      // 保全；writes 里 logger warn 直写噪音在场恰证「logger 缺省 sink 即
      // stderr 是现实面」——非全等断言，探针在场即锁）
      expect(writes).toContain('stderr-guard-probe\n');
      io.send('\x04');
      expect(await entry).toBe(0);
      expect(existsSync(join(dataDir, 'tui-stderr.log'))).toBe(false); // 不装即零文件
    } finally {
      stderrSpy.mockRestore();
    }
  });

  it('退出序落盘失败折非零（十六役补扫 N3）：flush 抛错 → ctrl+d 退 1 不再零码假绿', async () => {
    // 05 §6.3#6「flush 失败 = 退出非零码」——正常退出档零码只在落盘两步皆净
    // 时成立；onRuntime 注入位实例级遮蔽 flush（③⑥ 同失败——close 内含
    // this.flush()），修前 ctrl+d 恒 0 = 吞错假绿形
    const { entry, io } = await rigEntry(rigDir('entry-n3-'), rigDir('entry-ws-'), {
      onRuntime: (rt) => {
        (rt.persistence as { flush: () => Promise<void> }).flush = async () => {
          throw new Error('disk full');
        };
      },
    });
    io.send('\x04');
    await expect(entry).resolves.toBe(1);
  });

  it('【判别锁】退出收尾摘要用量行不补位（07 篇 L278 ⑤(d) 不变位——formatExitUsageLine 纯函数直锁）', () => {
    // 读数全取补位类（定宽形会左补空格：`用量： 1.1K 入 ·    2K 出 ·   12K 缓存读`——退出摘要是一次性
    // 快照、非活读数位）；费用段三形（缺席 / 在场 / 币种在场而费用为 0——费用段判据只问币种在场，
    // 段守卫若添「费用 > 0」条件，第三形的费用段即缺席而红）
    const usage = { ...ZERO_SESSION_USAGE, turns: 3, input: 1_100, output: 2_000, cacheRead: 12_000 };
    expect(formatExitUsageLine(usage)).toBe('用量：1.1K 入 · 2K 出 · 12K 缓存读 · 3 轮');
    expect(formatExitUsageLine({ ...usage, cost: 0.1234, currency: 'USD' })).toBe(
      '用量：1.1K 入 · 2K 出 · 12K 缓存读 · 3 轮 · 0.1234 USD',
    );
    expect(formatExitUsageLine({ ...usage, cost: 0, currency: 'USD' })).toBe(
      '用量：1.1K 入 · 2K 出 · 12K 缓存读 · 3 轮 · 0.0000 USD',
    );
  });

  it('退出收尾摘要（R-10）：非零用量退出推用量行+续接行 cyan；空壳会话双零缺席零摘要', async () => {
    // 腿1：一轮对话（faux withUsageEstimate 估算非零）→ ctrl+d → stdout 两行
    //（出屏后直写——spy 只拦 process.stdout 直写位，io 面走 FakeTerminalIO
    // 不经 process.stdout 互不污染）
    const t1 = await rigEntry(rigDir('entry-r10a-data-'), rigDir('entry-r10a-ws-'));
    t1.io.send('hi\r');
    await until(() => t1.io.output.includes('ok')); // 应答上屏（用量已非零）
    const chunks1: string[] = [];
    const spy1 = vi.spyOn(process.stdout, 'write').mockImplementation(((c: string | Uint8Array) => {
      chunks1.push(String(c));
      return true;
    }) as typeof process.stdout.write);
    t1.io.send('\x04');
    expect(await t1.entry).toBe(0);
    spy1.mockRestore();
    const out1 = chunks1.join('');
    // 用量行紧凑值形（formatTokensCompact 单源——R14 Codex 全规则：<1K 纯数字 / K·M·B·T 紧跟数字可带小数）
    expect(out1).toMatch(/用量：\d+(\.\d+)?[KMBT]? 入 · \d+(\.\d+)?[KMBT]? 出 · \d+(\.\d+)?[KMBT]? 缓存读 · \d+ 轮/);
    // 续接行官形词面 + cyan SGR（退出后无主题面——固定色码不引主题键）。官形
    // 2026-12-07 勘正（规范先行——07 篇 L349 行尾批注）：旧官形「berry run --session
    // <id>」截掉了必填消息位、照抄必败 → 新官形「berry sessions resume <id>」整行
    // 照抄即用（可执行性锁见下一测）
    expect(out1).toContain('继续会话：berry sessions resume ');
    expect(out1).not.toContain('berry run --session ');
    expect(out1).toContain('\x1b[36m');

    // 腿2：空壳会话（零轮零用量）→ 双零缺席守卫——两行皆不推（零轮会话
    // 续接无意义不导流）
    const t2 = await rigEntry(rigDir('entry-r10b-data-'), rigDir('entry-r10b-ws-'));
    const chunks2: string[] = [];
    const spy2 = vi.spyOn(process.stdout, 'write').mockImplementation(((c: string | Uint8Array) => {
      chunks2.push(String(c));
      return true;
    }) as typeof process.stdout.write);
    t2.io.send('\x04');
    expect(await t2.entry).toBe(0);
    spy2.mockRestore();
    const out2 = chunks2.join('');
    expect(out2).not.toContain('用量：');
    expect(out2).not.toContain('继续会话：');
  });

  it('续接行可执行性锁（2026-12-07 规范先行——07 篇 L349 行尾「续接行官形勘正」批注 + 主控补充注 ③）：摘要行剥 SGR、取「继续会话：」之后整行切词、剥程序词 berry 后喂 parseCli——sessions resume <聚焦会话完整 id> 解析成功且 id 位全等；负对照旧官形 run --session <id> 为用法错', async () => {
    let stack!: ConversationStack;
    const { entry, io } = await rigEntry(rigDir('entry-r10c-data-'), rigDir('entry-r10c-ws-'), {
      onStack: (s) => {
        stack = s;
      },
    });
    io.send('hi\r');
    await until(() => io.output.includes('ok')); // 应答上屏——用量非零
    // 聚焦会话 id（exitSummary.sid 同源位——聚焦位现取；完整 UUID 36 位形）
    const focusedId = stack.channels.focusedId!;
    expect(focusedId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    // 摘要走 process.stdout.write 直写位（出屏后——不经 io）
    const spied = spyStdoutWrite();
    try {
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      spied.restore();
    }
    const { words, parsed } = parseResumeLine(spied.chunks.join(''));
    expect(words[0]).toBe('berry');
    expect(resumeIdAsserting(parsed)).toBe(focusedId); // id 位 = 聚焦会话完整 id（全等——短前缀可多名即 ambiguous）
    // 负对照：旧官形 berry run --session <id>（无消息位）——位置参数数目不符（用法错退 2）
    const legacy = parseCli(['run', '--session', focusedId]);
    expect(legacy.ok).toBe(false);
    if (!legacy.ok) expect(legacy.exitCode).toBe(2);
  });

  it('续接行 id 位判别锁（码面冷读甲 F1——07 篇 L349 主控补充注 ①「id 位 = 聚焦会话的完整 id…可执行性锁须同时断言 id 位全等」）：双会话退出（启动会话一轮 → /new 新会话一轮 → ctrl+d，聚焦 ≠ 启动）——续接行解析后 id 位全等聚焦会话 id 且 ≠ 启动会话 id（单会话 rig 聚焦 ≡ 启动、无此判别力）', async () => {
    let stack!: ConversationStack;
    const { entry, io } = await rigEntry(rigDir('entry-r10d-data-'), rigDir('entry-r10d-ws-'), {
      onStack: (s) => {
        stack = s;
      },
    });
    // 启动会话 s1 一轮 → /new 新会话 s2 一轮（s2 非零用量——退出摘要双行照推、聚焦位供数）
    io.send('启动会话一轮\r');
    await until(() => io.output.includes('ok'));
    const startupId = stack.channels.focusedId!;
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    const focusedId = stack.channels.focusedId!;
    expect(focusedId).not.toBe(startupId);
    const before = io.output.length;
    io.send('新会话一轮\r');
    await until(() => io.output.slice(before).includes('ok'));
    const spied = spyStdoutWrite();
    try {
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      spied.restore();
    }
    const resumeId = resumeIdAsserting(parseResumeLine(spied.chunks.join('')).parsed);
    expect(resumeId).toBe(focusedId); // = 聚焦会话（R-10 注 ①「聚焦会话（空悬回退启动会话）」——回退只在焦点空悬时）
    expect(resumeId).not.toBe(startupId); // ≠ 启动会话
  });

  it('提交流转全链：输入字节 → 编辑器 → 提交 → 驱动 → faux 模型 → 应答上屏', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('entry-data-'), rigDir('entry-ws-'));
    io.send('你好\r'); // 键入 + Enter 提交
    await until(() => faux.state.callCount >= 1); // 全链达模型
    await until(() => io.output.includes('ok')); // 应答文本上屏（transcript 定稿）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('同 cwd 重启续接：resume 投影首画回读历史（首启文本再见屏）', async () => {
    const dataDir = rigDir('entry-resume-');
    const ws = rigDir('entry-ws2-');

    // 首启：一轮对话落库后退出
    const first = await rigEntry(dataDir, ws);
    first.io.send('重启后见\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 重启：同 cwd 同数据目录——启动会话策略续接，投影首画含历史 user 文本
    const second = await rigEntry(dataDir, ws);
    await until(() => second.io.output.includes('重启后见')); // resume 历史回读（投影重画）
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('键位用户覆盖接线全链（批 10k 遗漏修装配位证）：settings keybindings editor.new-line=alt+j 提交文带换行', async () => {
    const dataDir = rigDir('entry-kb-');
    // settings.json keybindings 键（形校验在读侧——alt+j 合文法）：
    // editor.new-line 缺省册 ['shift+enter','ctrl+j'] 整组替换为 alt+j
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'editor.new-line': 'alt+j' } }));
    const { entry, io, faux } = await rigEntry(dataDir, rigDir('entry-ws-kb-'));
    // faux 工厂截获 context：末条 user 消息原文（覆盖生效则含 \n，未接线则
    // alt+j 无义被丢、两段并作一行）
    const userTexts: string[] = [];
    faux.setResponses([
      (context) => {
        // 全 user 消息截获（环境前导 user 消息与用户轮同上下文——只取末条会
        // 错拿环境前导，故全量入账）
        for (const m of context.messages) {
          if (m.role !== 'user') continue;
          const c = (m as { content?: unknown }).content;
          userTexts.push(
            typeof c === 'string'
              ? c
              : Array.isArray(c)
                ? c
                    .map((b) =>
                      typeof b === 'object' && b !== null && 'text' in b ? String((b as { text: unknown }).text) : '',
                    )
                    .join('')
                : '',
          );
        }
        return messageOf();
      },
    ]);
    io.send('a');
    io.send('\x1bj'); // alt+j（InputDecoder ESC+可打印即出 alt 修饰键事件）
    io.send('b');
    io.send('\r'); // Enter 提交——全链达 faux
    await until(() => userTexts.some((t) => t.startsWith('a'))); // 用户轮到位（环境前导轮先行的调用序免疫）
    io.send('\x04');
    expect(await entry).toBe(0);
    expect(userTexts).toContain('a\nb'); // 换行入文——覆盖经 tui-entry 装配位真接线的行为证据
  });

  it('resumeSessionId 按 id 续接（批 20d——与按 cwd 取最新互补：异 cwd 亦达 + 打错 id 不造新会话）', async () => {
    const dataDir = rigDir('entry-rid-data-');
    const ws = rigDir('entry-rid-ws-');

    // 首启：一轮对话落库后退出
    const first = await rigEntry(dataDir, ws);
    first.io.send('指定 id 探针\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 在册 id 反查（库面——该 cwd 唯一会话。装配面库文件锚定 dataDir〔显式
    // dataDir 锚定律——runtime 开库位与 probe 同解析〕——探针同锚定即同库；
    // workspaceRoot 过滤精确定位本测试会话，免疫库内邻例噪声）
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const [row] = probe.store.listSessions({ workspaceRoot: canonicalWorkspaceRoot(ws) });
    await probe.close();
    expect(row).toBeDefined();
    const id = row!.id;

    // 二启：异 cwd（该 cwd 无会话——按 cwd 取最新应新建）+ 指定 id 续接：
    // 投影首画仍回读历史（id 选取键胜 cwd 选取键——07 §5 两键互补律）
    const faux = fauxProvider({ provider: 'faux-rid', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(), () => messageOf()]);
    const io2 = new FakeTerminalIO();
    const second = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io: io2,
      cwd: rigDir('entry-rid-ws2-'), // 异 cwd——无会话
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-rid/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      resumeSessionId: id,
    });
    await io2.ready();
    await until(() => io2.output.includes('指定 id 探针')); // resume 历史回读（按 id 达）
    io2.send('\x04');
    expect(await second).toBe(0);

    // 打错 id：干净退 1（不造新会话——按该次启动唯一 cwd 作用域精确判：打错
    // id 若落入 cwd 取最新新建路径，会以该 cwd 锚建新会话，作用域计数即非零）
    const ws3 = rigDir('entry-rid-ws3-');
    const io3 = new FakeTerminalIO();
    const third = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io: io3,
      cwd: ws3,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-rid/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      resumeSessionId: 'no-such-id',
    });
    expect(await third).toBe(1);
    const after = Persistence.open({ migrations: HOST_MIGRATION_TAIL });
    const stray = after.store.listSessions({ workspaceRoot: canonicalWorkspaceRoot(ws3) });
    await after.close();
    expect(stray).toHaveLength(0);
  });

  it('运行时组装失败退 1（数据目录被占——干净退出档不写 crash.log）', async () => {
    const dataDir = rigDir('entry-busy-');
    const rt = createHostRuntime({ dataDir }); // 占位在先
    const io = new FakeTerminalIO();
    const code = await runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: rigDir('entry-ws3-'),
      dataDir, // 单活跃机拒入
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
    });
    expect(code).toBe(1);
    await rt.shutdown();
  });

  it('提交 run 结算锚：run 结算后 footer 收敛（全域清扫 G1-#1；V-4 注⑪⑨ 尾注让位——行1 尾注与仪表同帧并陈）', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('entry-settle-data-'), rigDir('entry-settle-ws-'));
    faux.setResponses([() => meteredEntryMessage(30, 12)]);
    io.send('hello\r');
    await until(() => faux.state.callCount >= 1); // 全链达模型
    // 修前红：agent_end 信封同步扇出在桥接落账（结算微任务）之前——锚拉到的
    // 累计值不含本 run token；结算后 TUI 侧无刷新锚 → 零耗缩位持续驻留。
    // 修 = onSubmit 挂 settled promise（桥接落账后 resolve——promise 回调序
    // 结构性保证）刷 footer。V-4 注⑪⑨：run 收尾尾注（✓ 用量 N）右对齐与
    // 行1 仪表同帧并陈（挤占几何——不再整段掩蔽；累计段可见收敛面由
    // #1-full 后台道测锁——后台道不落尾注形）
    await until(() => io.output.includes('✓ 用量'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('后台道单发结算通知：非提交路落账后累计段即时呈现（#1-full 残窗——修前红：订阅面缺席零刷新锚）', async () => {
    const stacks: ConversationStack[] = [];
    const ws = rigDir('entry-ledger-sig-ws-');
    const { entry, io, faux } = await rigEntry(rigDir('entry-ledger-sig-data-'), ws, {
      onStack: (stack) => stacks.push(stack), // 注入面拿真装配栈
    });
    await until(() => io.output.includes('工作区写 · ')); // footer 首画在场（零耗——累计段缩位）
    // 零提交路直接发后台道 complete（与 scheduler/webui/issue 跨入口结算同栈
    // 同构）：修前红 = footer 无刷新锚（提交路 settled 锚不覆盖本路）→ 累计
    // 段永不现；修 = onSessionUsageLedgered 订阅通知刷 footer（V-4 注⑪⑥a
    // 会话累计刷新锚——sessionSpentOf 聚合读面）。会话面：openStartupSession
    // 活体面取回（新会话行首事件未落库——库读 list 不可见，走同 ws 归一根；
    // 累计段是聚焦会话聚合，落账会话即启动焦点）
    faux.setResponses([() => meteredEntryMessage(30, 12)]);
    const stack = stacks[0]!;
    // 归因会话 = 启动会话直取焦点 id（openStartupSession 走库读 list——启动
    // 会话行首事件未落库时 list 不可见会铸**新**会话，归因漂移到非焦点——
    // 累计段是聚焦会话聚合，归因必须钉焦点）
    const sid = stack.channels.focusedId!;
    await stack.llm.complete({
      messages: [{ role: 'user', content: '后台单发结算', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: sid },
    });
    await until(() => io.output.includes('累计 ')); // 零耗缩位 → 落账通知刷新后有值现段
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // —— /status 今日行装配接线锁（lane-C 件2）：allLanesSpentToday 纯函数三形
  // 已锁（conversation-stack 域），但 openStatusPanel → todaySpent 注入腿零
  // e2e 锚——装配腿断垃圾值/绕读面全不红。本测经真装配锁两形：>0 今日行在场
  //（值 = allLanesSpentToday 现读）+ 零耗不推行（status-viewer 行集「>0 才显」
  // 契约的装配半边）。
  it('/status 今日行装配接线：metered 结算落账后开屏今日行在场 + 冷启动零耗不推行', async () => {
    // 腿1：metered faux 跑一笔结算落账（今日账 >0 形）→ /status 开屏
    const first = await rigEntry(rigDir('entry-status-t1-data-'), rigDir('entry-status-t1-ws-'));
    await until(() => first.io.output.includes('工作区写 · ')); // footer 就绪门
    first.faux.setResponses([() => meteredEntryMessage(30, 12)]);
    first.io.send('hello\r');
    await until(() => first.io.output.includes('✓ 用量')); // run 结算落账锚（今日账已含本笔）
    first.io.send('/status\r');
    await until(() => first.io.output.includes('◉ 状态汇总')); // 副屏开屏
    // 今日行整行锚（标签 + 值列数字——「今日」孤词防他文撞词）。值不可硬编：
    // faux 走 withUsageEstimate 覆写（按真实 prompt 估算——脚本消息 usage 字段
    // 被替换），断言「行在场 + 值列数字」即锁接线腿（allLanesSpentToday 现读
    // 注入——改注入腿返 0/垃圾即红，见判别性实证）
    expect(stripAnsi(first.io.output)).toMatch(/今日:\s+[\d,]+/); // R87 排版 `今日:   值`
    first.io.send('q');
    await until(() => first.io.output.includes('\x1b[?1049l'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 腿2：冷启动零耗 → /status 今日行缺席（>0 才显——零耗不推行不虚报零行）
    const second = await rigEntry(rigDir('entry-status-t2-data-'), rigDir('entry-status-t2-ws-'));
    await until(() => second.io.output.includes('工作区写 · '));
    second.io.send('/status\r');
    await until(() => second.io.output.includes('◉ 状态汇总'));
    expect(stripAnsi(second.io.output)).not.toMatch(/今日:\s+\d/); // 零耗 = 今日行缺席
    second.io.send('q');
    await until(() => second.io.output.includes('\x1b[?1049l'));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('/status 轮次行 driver 缺席不虚报 0（缺席不推行，与 git/今日同律；修前红：fold 缺席假零）', async () => {
    const dataDir = rigDir('entry-status-turn-data-');
    const stacks1: ConversationStack[] = [];

    // 对照腿：driver 在场（启动焦点）——跑一轮后 /status 轮次行推行真值
    //（≥1：foldSessionUsage 现折——缺席是缺省语义不是行退役）
    const first = await rigEntry(dataDir, rigDir('entry-status-turn-ws1-'), {
      onStack: (stack) => stacks1.push(stack),
    });
    first.io.send('轮次探针\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    const s1 = stacks1[0]!.channels.focusedId!; // 一腿退出前取（栈拆后勿再读）
    first.io.send('/status\r');
    await until(() => first.io.output.includes('◉ 状态汇总')); // 副屏开屏
    expect(stripAnsi(first.io.output)).toMatch(/轮次:\s+[1-9]/); // 真值 ≥1（一轮对话）——R87 排版形
    first.io.send('q');
    await until(() => first.io.output.includes('\x1b[?1049l'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 二启：同 dataDir 异 cwd 开新会话（s2 焦位带驱动）→ 经 channels 公开面
    // focus(s1)（registry.focus 只投影不开驱动——/sessions 选定路走
    // resumeSession 已恒开驱动 conversation-stack.ts「切焦即续接」，故构造
    // 取本公开路）：s1 持久日志有真实轮次账而 driverOf(s1) === undefined →
    // /status：修前轮次行虚报 0（driver 缺席折假零——/usage 从持久日志折
    // 恒有数，相悖）；修后缺席不推行（轮次行整行省略——不可知非零值）
    const stacks2: ConversationStack[] = [];
    const second = await rigEntry(dataDir, rigDir('entry-status-turn-ws2-'), {
      onStack: (stack) => stacks2.push(stack),
    });
    await until(() => second.io.output.includes('工作区写 · ')); // footer 就绪门
    await stacks2[0]!.channels.focus(s1); // 只投影不开驱动（未注册视同注册）
    await until(() => stripAnsi(second.io.output).includes('› 轮次探针')); // s1 史回读落画
    second.io.send('/status\r');
    await until(() => second.io.output.includes('◉ 状态汇总'));
    // 修前红：`轮次     0`（假零）；修后：轮次行整行缺席（不虚报不可知值）
    expect(stripAnsi(second.io.output)).not.toMatch(/轮次:\s+\d/);
    second.io.send('q');
    await until(() => second.io.output.includes('\x1b[?1049l'));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('/help 副屏 + footer 常驻段（批 10k——R7 帮助面/R6 footer 落码装配位；V-4 注⑪②③ 三行栈形 + `?` 教学键）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-help-data-'), rigDir('entry-help-ws-'));
    // footer 三行栈首画在场（V-4 注⑪）：行1 仪表（模式词栈基线 workspace-write
    // → MODE_SHORT「Auto」+ 模型短名回迁——ctrl+p 同源）+ 行2 环境（沙箱原词
    // 「工作区写」+ 教学提示 dim 段）
    await until(() => io.output.includes('工作区写 · '));
    expect(io.output).toContain('? 快捷键');
    expect(io.output).toContain(' · m1'); // 模型短名回迁锁（V-4 注⑪②——行1 仪表栈）
    expect(io.output).toContain('Auto'); // 模式词（MODE_SHORT 单源——装配投影）
    // `?` 空稿教学键（text 路翻转速查覆盖层——输入框上方展开常用键位速查；全量命令册归
    // /help 命令，下段）：速查标题 + 三组键位在帧、footer 教学槽换关闭提示；底行自定义命令柄
    // 只在命令已注册时供给——/keymap 本体未落地，速查不出底行（不指路未落地命令）
    io.send('?');
    await until(() => io.output.includes('键盘快捷键'));
    expect(io.output).toContain('? / esc 关闭');
    expect(io.output).not.toContain('/keymap');
    io.send('?'); // 再按翻转键——收起（占位视图非副屏：零 1049 往返）
    await until(() => io.output.includes('? 快捷键'));
    expect(io.output).not.toContain('\x1b[?1049h');
    // /help 命令 → 帮助副屏：扩大视口使 R47 呈现序重排后的整张命令表首屏可见
    io.rows = 60;
    io.emitResize();
    io.send('/help\r');
    await until(() => io.output.includes('/usage'));
    expect(io.output).toContain('── 命令 ──');
    expect(io.output).toContain('/model'); // R47 呈现序表单源（PRESENTATION_ORDER，/model 恒首位）
    expect(io.output).toContain('/sessions'); // 10k 会话切换器在册（channels 注册面真源）
    expect(io.output).toContain('/usage'); // 10k 用量面板在册
    io.send('q'); // q text 轨收副屏（独立 ESC 字节有序列等待窗——避并包歧义）
    await until(() => io.output.includes('\x1b[?1049l')); // ALT 收屏字节标记（回主屏）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/guide 副屏模型配置段（P0 静默链修复批 + C-4 v2 文案——/setup 主路 + /model 选择器主路；env 手编路下沉 docs）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-guide-data-'), rigDir('entry-guide-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    io.send('/guide\r');
    // 模型配置段在场：段标题 + /setup 向导主路 + /model 选择器主路（env 供血
    // 与换模型键手编路下沉 docs/usage.md「模型配置」——UX 话术批 §五 23 条）
    await until(() => io.output.includes('── 模型配置 ──'));
    expect(io.output).toContain('/setup 向导');
    // 贴底设置面板口径（冷读第 2 轮清偿——与 docs/usage.md 同口径：不再称「选择器 / 选择页」；
    // 数字直达以「不超过 9 项」为前提——超 9 项整表去编号）
    expect(io.output).toContain('/model 打开贴底设置面板');
    expect(io.output).toContain('不超过 9 项时数字直达');
    expect(io.output).toContain('docs/usage.md');
    // 换模型键指路勘正（码面冷读甲 S4——07 篇 L253 / L336 R155 让位翻档：global.model-cycle
    // 缺省键 ctrl+p 已撤下，模型切换正门 = ctrl+x m 与 /model——与 docs/usage.md 键位表
    // 同口径）：不再指已让位的 ctrl+p，改指 ctrl+x m
    expect(io.output).toContain('ctrl+x m');
    expect(io.output).not.toContain('ctrl+p 快速切换');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/marketplace 选装副屏全链（mp-5——03 §9.6 TUI 选装面）：/marketplace 开屏快照行集 → enter 真装机（服务面直装零绕过）→ 复开已装徽标 + 完成归因回执', async () => {
    const dataDir = rigDir('entry-market-data-');
    const ws = rigDir('entry-market-ws-');
    // 本地市场仓 fixture（marketplace-tui-face.test 同构——零网络 local 源）+
    // 真服务面 add 入册（源清单 + 缓存快照——面板 discover 纯读此缓存）
    const repo = join(ws, 'market-repo');
    mkdirSync(join(repo, '.claude-plugin'), { recursive: true });
    writeFileSync(
      join(repo, '.claude-plugin', 'marketplace.json'),
      JSON.stringify({
        name: 'alpha',
        owner: { name: 'o' },
        plugins: [{ name: 'hello-plugin', source: './plugins/hello', description: '问好插件' }],
      }),
    );
    mkdirSync(join(repo, 'plugins', 'hello'), { recursive: true });
    writeFileSync(
      join(repo, 'plugins', 'hello', 'package.json'),
      `${JSON.stringify({ name: 'hello-plugin', version: '1.0.0', berryAgent: { id: 'hello-plugin', skills: ['greet'] } }, null, 2)}\n`,
    );
    expect(await runMarketplaceEntry({ sub: 'add', source: repo }, { dataDir, env: {} })).toBe(0);

    const { entry, io } = await rigEntry(dataDir, ws);
    await until(() => io.output.includes('工作区写 · '));
    // /marketplace 恰零参命中（本地拦截族第七件）→ 副屏开屏：快照行集首帧
    io.send('/marketplace\r');
    await until(() => io.output.includes('◆ 插件市场 · 1 条目（1 源）'));
    expect(io.output).toContain('› hello-plugin@alpha'); // 光标在首行（未装——无徽标）
    // enter 选装：先收副屏再回调 → 真服务面拷贝腿装机（busy 在主屏外飞——
    // 回主屏可 busy 行不可见，完成归因 notify 兜底）
    io.send('\r');
    await until(() => io.output.includes('marketplace install hello-plugin@alpha 完成'));
    expect(io.output).toContain('回执见 /marketplace 面板');
    // 复开：已装徽标在场（真账本 market 注记对拍——ledgerMarketKeys 现读；
    // 头行两处出现判据（split 三段）——io.output 累积，首次开屏同名段不可
    // 复用为达成信号）
    io.send('/marketplace\r');
    await until(() => io.output.split('◆ 插件市场 · 1 条目（1 源）').length === 3);
    expect(io.output).toContain('hello-plugin@alpha 已装');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/sessions 切焦补开驱动（批 10k 遗漏修——focus 只投影不开驱动，选定旧会话提交前补开）', async () => {
    const dataDir = rigDir('entry-sess-data-');
    const ws1 = rigDir('entry-sess-ws1-');

    // 首启：一轮对话落库退出（s1 在库、活驱动随进程拆解）
    const first = await rigEntry(dataDir, ws1);
    first.io.send('旧会话探针\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 二启：同库异 cwd（该 cwd 无会话——新建 s2 焦位）；/sessions 副屏在册：
    // R185 起缺省过滤 = 当前目录（ws2 无库行），工具栏默认聚焦 Filter → 按 → 切到「全部」
    // 重载全库行：s2 零事件无库行，故清单恰 1 行 = s1，光标起位即在 s1
    const second = await rigEntry(dataDir, rigDir('entry-sess-ws2-'));
    await until(() => second.io.output.includes('工作区写 · ')); // footer 就绪门
    second.io.send('/sessions\r');
    await until(() => second.io.output.includes('切换会话')); // R34 标题行（粗体动作题——旧头行「⇄ 会话切换 · N 会话」退役）
    second.io.send('\x1b[C'); // →：Filter 切「全部」重载跨工作区会话 s1
    await until(() => second.io.output.includes('旧会话探针'));
    // enter 切焦：registry.focus 只投影不开驱动 → repaint 回读 s1 历史
    // （user 块 '> ' 锚形与清单行标题形可区分）
    second.io.send('\r');
    await until(() => stripAnsi(second.io.output).includes('› 旧会话探针')); // 切焦重画（投影回读——'› ' 前缀锚与清单行标题形可区分）
    await until(() => second.io.output.includes('\x1b[?1049l')); // 副屏收面（回主屏）
    expect(second.faux.state.callCount).toBe(0); // 切焦不达模型（投影非 run）
    // 无驱动会话直接提交：onSubmit 补开（manager.open）→ submitText 真达模型
    // （submitText 对未开会话返 undefined——补开位缺席即提交静默丢，本断言即锁）
    second.io.send('续问探针\r');
    await until(() => second.faux.state.callCount >= 1); // 补开 + 提交全链达模型
    await until(() => second.io.output.includes('ok'));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('/new 切焦全链（命令面增补批 C2——07 §4.1 逐件语义 1）：同 cwd 建新会话即切焦 + OSC title 短 id 更新 + 零事件不在 /sessions 清单', async () => {
    const dataDir = rigDir('entry-new-data-');
    const ws1 = rigDir('entry-new-ws1-');

    // 首启：一轮对话落库（s1 有库行）退出
    const first = await rigEntry(dataDir, ws1);
    first.io.send('旧会话探针\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 二启：同 cwd 续接 s1（按 cwd 取最新）；带参形 = 可选名参（R179 翻档——
    // 「恰零参」例外注：/new <名> 建带名会话并切焦，不再 fail-loud；落名专测见
    // Wave 7 泳道 1 describe）
    const second = await rigEntry(dataDir, ws1);
    await until(() => stripAnsi(second.io.output).includes('› 旧会话探针')); // resume 历史回读（s1 在焦——'› ' 前缀锚形）
    second.io.send('/new extra\r');
    await until(() => second.io.output.includes('新会话：')); // 带参形即执行（R179）
    // /new：同 cwd 建新会话即切焦（registry.focus 既有权威路——/sessions 选定
    // 同路）+ notify 回执一行（新会话短 id）
    second.io.send('/new\r');
    await until(() => [...second.io.output.matchAll(/新会话：[0-9a-f]{8}/g)].length >= 2); // 第二次回执落地
    // 回执短 id（uuid v7 首 8 位）——取末次匹配（带名 /new extra 的回执在前）
    const short = [...second.io.output.matchAll(/新会话：([0-9a-f]{8})/g)].at(-1)?.[1];
    expect(short).toBeDefined();
    // 切焦可见位（V-3 注⑦②——footer 短 id 段退役）：OSC title 短 id 更新
    // （切焦 repaint 驱动——终端级外显位承接）
    await until(() => second.io.output.includes(` · ${short}`));
    // 零事件新会话不在 /sessions 清单——库行真源律已知边界（createSession 零
    // I/O、行随首事件落库——05 §1.2/§6.3 write-behind；OSC title 短 id 即其
    // 可见位，非缺陷）：清单恰 1 行 = s1（旧会话不动可回切）
    second.io.send('/sessions\r');
    await until(() => second.io.output.includes('切换会话')); // R34 标题行
    second.io.send('\x03'); // Ctrl+C 收副屏（R10/R183 列表态裸 q 归搜索输入，退出走空查询 Esc / Ctrl+C）
    await until(() => second.io.output.includes('\x1b[?1049l'));
    // 新会话可用（create 已开驱动——提交直达模型，首事件落库后清单即两行）
    second.io.send('新会话探针\r');
    await until(() => second.faux.state.callCount >= 1);
    await until(() => second.io.output.includes('ok'));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('/plugins 尾参位活体补全（命令面增补批 C2——plugin-load-report 接线兑现）：活体 id 列弹层', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-pl-id-data-'), rigDir('entry-pl-id-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    const before = io.output.length;
    // 进 id 尾参位首字符（/plugins toggle c——tokenAtCursor 紧邻空白无 token，
    // 弹层只在真 token 上起查）：接线前 pluginReport 缺席归静态面（id 位无静
    // 态候选 = 零弹层）；接线后活体 id 列（activated ∪ skipped——装载面真源）
    // 经 20ms 防抖落层呈现
    io.send('/plugins toggle c');
    await until(() => io.output.slice(before).includes('core:'));
    io.send('\x15'); // ctrl+u 删至行首（弹层对带修饰键穿透——直达编辑器；清框后才过 ctrl+d 空框退出门；不用 escape——独立 ESC 字节在解码器有序列等待窗，会与后续字节并成 alt 形）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it("`--port` webui 咬合（18a-3'）：横幅走屏留痕面只带 URL，token 不入屏，ctrl+d 收场面", async () => {
    const faux = fauxProvider({ provider: 'faux-port', models: [{ id: 'm1' }] });
    const io = new FakeTerminalIO();
    let opened: { host: string; port: number; token: string } | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false, port: 0 },
      io,
      cwd: rigDir('entry-ws4-'),
      version: 'test',
      dataDir: rigDir('entry-data-'),
      providers: [faux.provider],
      model: 'faux-port/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      onWebuiOpen: (info) => {
        opened = info;
      },
    });
    await io.ready();
    await until(() => opened !== undefined); // 面起（onOpen 回执）
    try {
      // 横幅经 channels.notify 扇出上屏：URL 在场、token 不在（屏流可回滚——
      // 非披露通道；令牌仅 stderr 一次性）
      await until(() => io.output.includes('Web 界面已开启'));
      expect(io.output).toContain(`http://127.0.0.1:${opened!.port}/`);
      expect(io.output).not.toContain(opened!.token);
      // webui 探活位（open/liveness）无凭证可达——TUI 与 webui 双 backend 并存
      const health = await fetch(`http://127.0.0.1:${opened!.port}/api/health`);
      expect(health.status).toBe(200);
    } finally {
      io.send('\x04');
    }
    expect(await entry).toBe(0);
    // 退出即收面（closer 序：webui-server 在 tui-backend 之前——先网络后出屏）
    const gone = await fetch(`http://127.0.0.1:${opened!.port}/api/health`).catch(() => undefined);
    expect(gone).toBeUndefined();
  });

  // —— 档位装配面单源锁（第九役遗漏扫描批 C1——2026-09-19）：两表迁
  // session-tier-copy 单源件后 webui 腿有三重对拍锁（webui-bridge.test 行集
  // toEqual × 单源表 + 回执 === helper），TUI 装配闭包腿零锁（tui-backend
  // 测试用本地自造夹具锁渲染器不锁装配、e2e 锚只到计数头 + 档位词 + 回执
  // 前缀——detail 列垃圾 / 回执绕 helper 内联两形全不红）。本两测经真装配
  // 闭包锁「行集 detail 列 + 回执全文」两形（03 §10.4「两装配面同源消费」
  // 单源律的 TUI 腿断言真空收口）。
  it('/thinking 装配单源锁：行集 detail 列单源表直出（关闭思考）+ 选定回执全文 = 单源 helper 逐字符', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-tier-t-data-'), rigDir('entry-tier-t-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    io.send('/thinking\r');
    await until(() => stripAnsi(io.output).includes('深度思考') && stripAnsi(io.output).includes('7 级')); // 副屏开屏（B8 overlay 头行锚）
    // detail 列 = session-tier-copy 单源表直出（off 行独有词「关闭思考」——
    // 装配闭包传垃圾列 / 两表错配时此词缺席即红）
    expect(io.output).toContain('关闭思考');
    // End 一步跳尾档 max（'\x1b[4~' xterm 双形——input-keys TILDE_KEYS 收录）
    // + Enter 选定 → 回执全文上 footer 右段
    io.send('\x1b[4~');
    io.send('\r');
    // 回执全文逐字符 = 单源 helper（绕 helper 内联模板漂移尾句即红——全文
    // 只经 selectThinking → thinkingLevelReceipt 产出）
    await until(() => io.output.includes(thinkingLevelReceipt('max')));
    expect(io.output).toContain('思考级别：max（下一轮对话起生效；该级别是否生效随模型能力）');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R156 推理力度步进与反向模式循环全链：alt+, 到最低档 info 回执、alt+. 升档不写盘；global.mode-cycle-back 反向同走 R03 确认闸', async () => {
    const dataDir = rigDir('entry-r156-data-');
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'global.mode-cycle-back': 'f6' } }));
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-r156-ws-'));
    await until(() => stripAnsi(io.output).includes('工作区写'));
    // 未设时锚到最低档 off → alt+, 提示最低档
    io.send('\x1b,');
    await until(() => stripAnsi(io.output).includes('推理力度已是最低档'));
    // alt+. 升一档 off → minimal（会话级——不写盘 settings.json）
    io.send('\x1b.');
    await until(() => stripAnsi(io.output).includes(thinkingLevelReceipt('minimal')));
    expect(JSON.parse(readFileSync(join(dataDir, 'settings.json'), 'utf8'))).toEqual({
      keybindings: { 'global.mode-cycle-back': 'f6' },
    });
    // 反向循环权限档（workspace-write → read-only → danger 触发 R03 确认闸）
    io.send('\x1b[17~'); // F6 → read-only
    await until(() => stripAnsi(io.output).includes(sandboxModeReceipt('read-only')));
    io.send('\x1b[17~'); // F6 → danger（反向亦走 R03 确认闸）
    await until(() => stripAnsi(io.output).includes('启用无沙箱模式？'));
    io.output = '';
    io.send('q'); // 取消不进 danger（留原档 read-only）
    await until(() => stripAnsi(io.output).includes('已取消'));
    expect(stripAnsi(io.output)).not.toContain(sandboxModeReceipt('danger'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/permissions 装配单源锁（承 /sandbox 位——2026-12-02 R39）：danger 行警示语 07 §4.1 钉死句 + 确认闸（R03）后选定回执全文 = 单源 helper 逐字符', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-tier-s-data-'), rigDir('entry-tier-s-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    io.send('/permissions\r');
    await until(() => io.output.includes('更新模型权限'));
    // danger 行警示语 = 07 §4.1 钦定措辞（07 §4.1 danger 档行说明位文案钉死
    // 「无沙箱——任何命令直跑宿主」——第三档语义不粉饰）
    expect(io.output).toContain('无沙箱——任何命令直跑宿主');
    // workspace-write 行说明定句（07 L322 ⑥——真装配闭包经 SANDBOX_MODE_DETAILS 单源直出）：
    // 「越界写直接拒绝」（fence 前核必拒的不问——修前「越界写须审批」失实）
    expect(io.output).toContain('工作区可写——越界写直接拒绝');
    expect(io.output).not.toContain('越界写须审批');
    io.send('\x1b[4~'); // End → 尾档 danger
    io.send('\r'); // 选定 danger → R03 确认闸先弹
    await until(() => io.output.includes('启用无沙箱模式？'));
    // R03 陈述段 Stage 0 定句经真装配渲染：含「直跑宿主」、不含「不经审批」（07 L322 ①）
    expect(io.output).toContain('直跑宿主');
    expect(io.output).not.toContain('不经审批');
    io.send('\x1b[B'); // ↓ → 是，仍要继续（否定项排前——须下移）
    io.send('\r');
    // 回执全文逐字符 = 单源 helper（绕 helper 内联模板漂移尾句即红——全文
    // 只经 selectSandbox → sandboxModeReceipt 产出）
    await until(() => io.output.includes(sandboxModeReceipt('danger')));
    expect(io.output).toContain('沙箱模式：danger（即刻生效于后续工具调用）');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // —— footer 档位段装配锁（三反馈批B——2026-09-21）：tiers pull 闭包经本件
  // 装配注入——常驻段拼沙箱短词（栈基线 workspace-write → SANDBOX_MODE_SHORT
  // 单源「工作区写」）；thinking 无锚（tui-entry 不传档位 → stack.thinkingLevel
  // undefined——诚实缩位不虚报）；选定档位经 backend.refreshFooter() 公开刷新
  // 锚即时换段（拍板 #9：回执保留，footer 段即时收敛——两载体各司其职）。
  it('footer 档位段装配锁（批B）：沙箱短词常驻 + thinking 无锚缩位 + 选定即时换段', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-tier-b-data-'), rigDir('entry-tier-b-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    // 沙箱段 = 短词表单源直出（分隔形锚——装配闭包传垃圾词/两表错配即红）
    expect(io.output).toContain('工作区写 · '); // 沙箱段居首（界面美化役批6 段序——前无分隔符）
    // thinking 无锚缩位：七档英文短词零出现（footer 段位只可能来自 THINKING_LEVEL_SHORT）
    expect(io.output).not.toContain(' · Off · ');
    expect(io.output).not.toContain(' · High · ');
    expect(io.output).not.toContain(' · Max · ');
    // 选定切换即时刷：/permissions → End(danger) → Enter → R03 确认闸 → ↓ Enter →
    // 回执落定 + footer 段翻「无沙箱」（' · ' 分隔形 = footer 段独有锚——面板 detail
    // 行是「无沙箱——」连缀形不撞此锚）
    io.send('/permissions\r');
    await until(() => io.output.includes('更新模型权限'));
    io.send('\x1b[4~');
    io.send('\r');
    await until(() => io.output.includes('启用无沙箱模式？'));
    io.send('\x1b[B');
    io.send('\r');
    await until(() => io.output.includes(sandboxModeReceipt('danger')));
    await until(() => io.output.includes('无沙箱 · ')); // 沙箱段居首形（换档后同位）
    // 行1 换词（modeShortWord danger × 配对目标 → YOLO——本例经 R03 确认配对后成立；lane-C 件3——此前
    // danger 换词零真映射锚、测试自注入绕换词表，改 MODE_SHORT danger 值不红）；
    // 与上行行2 原词（无沙箱）同帧 = 两表示一致性（07 §4.1 注⑪③ 用户拍板
    //「两行都保留原词」——换词/原词两表分职的装配面双锚）
    expect(io.output).toContain('YOLO');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // —— 启动动画接线锁（三反馈批D——2026-09-21）：先行件2 供数面（onBootStage/
  // onPluginLoadStart——assembly emitBootStage）经本件装配位接 BootAnimation；
  // 进屏序 = cooked 窗动画行（零 CSI/OSC 纯文本）→ raw 窗屏本体（footer）——
  // 两窗序由「io 先于装配构造 + 动画行直写 io」结构性保证（07 §4.1 批D 定形注射程分立）。
  it('启动动画接线锁（批D）：阶段行先于 footer 进屏（cooked→raw 两窗序）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-boot-a-data-'), rigDir('entry-boot-a-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门（raw 窗首帧）
    const out = io.output;
    expect(out).toContain('berry-agent vtest'); // 头行（版本 = 入口 options.version 透传）
    expect(out).toContain('✓ 就绪'); // 六阶段收尾行
    expect(out).toContain('› 加载 '); // 插件装载行（noPlugins:false——core 件在册）
    // 两窗序：动画行全部先于 footer（raw 窗屏本体）
    expect(out.indexOf('berry-agent vtest')).toBeLessThan(out.indexOf('工作区写 · '));
    expect(out.indexOf('✓ 就绪')).toBeLessThan(out.indexOf('工作区写 · '));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('BERRY_AGENT_TIMING 打点门接线锁（批D）：门开 sink 收段汇总；门关零写出', async () => {
    // 门开：env 置 '1' + bootTimingSink 注入面收账（测试零 stderr 污染）；
    // finish 在装配返回点即收尾——footer 就绪时汇总已落 sink
    const on: string[] = [];
    const first = await rigEntry(rigDir('entry-boot-t1-data-'), rigDir('entry-boot-t1-ws-'), {
      env: { BERRY_AGENT_TIMING: '1' },
      bootTimingSink: (text) => on.push(text),
    });
    await until(() => first.io.output.includes('工作区写 · '));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    const diag = on.join('');
    expect(diag).toContain('--- 启动计时 ---');
    expect(diag).toContain('TOTAL: ');
    // 门关（缺省 rig env 无 TIMING 键）：注入面在场也零写出（env 门 = 唯一开关）
    const off: string[] = [];
    const second = await rigEntry(rigDir('entry-boot-t2-data-'), rigDir('entry-boot-t2-ws-'), {
      bootTimingSink: (text) => off.push(text),
    });
    await until(() => second.io.output.includes('工作区写 · '));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
    expect(off).toEqual([]);
  });

  // —— TUI 切档跨通道回执扇出锁（第九役遗漏扫描批 C2——2026-09-19）：
  // CR-TIER-3 裁决①「TUI 切档→webui 可见 / webui 切档→TUI 状态行可见，
  // 两向对称」（03 §10.4 webui 档位面受理批注）；修前 TUI selectThinking/
  // selectSandbox 走 backend.setStatus 单通道直达（TuiBackend 状态行独收），
  // webui 半边落空——双开形态下 webui SSE 观众永无 status 帧。修 = 改走
  // stack.channels.setStatus（通道核扇出全部 capable 后端——TUI 状态行照常
  // + webui SSE 观众同收）。修前红实证：本测 untilFrame 超时收不到 status 帧。
  it('TUI 切档跨通道回执：webui 双开形态下 /thinking 选定 → SSE status 帧达 webui 观众（CR-TIER-3 两向对称 TUI→webui 半边）', async () => {
    const faux = fauxProvider({ provider: 'faux-tier-fanout', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    let opened: { host: string; port: number; token: string } | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false, port: 0 },
      io,
      cwd: rigDir('entry-tier-f-ws-'),
      version: 'test',
      dataDir: rigDir('entry-tier-f-data-'),
      providers: [faux.provider],
      model: 'faux-tier-fanout/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_TIER_FANOUT_API_KEY: 'k' },
      onWebuiOpen: (info) => {
        opened = info;
      },
    });
    await io.ready();
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪（webui 已开面）
    expect(opened).toBeDefined();
    // 首事件落库（会话行进 /api/sessions 清单——SSE 订阅位取全量 id；
    // footer 短 id 是 uuid 前 8 位非全量，故走清单端点取真源）
    io.send('档位扇出探针\r');
    await until(() => io.output.includes('ok'));
    // 取全量会话 id（footer 短 id 是 uuid 前 8 位非全量——走清单端点取真源；
    // 本文件 until 只收同步谓词，异步轮询手写有界循环）
    let sessionId = '';
    const listDeadline = Date.now() + 2000;
    while (sessionId === '') {
      if (Date.now() > listDeadline) throw new Error('sessions 清单未达（首事件落库超时）');
      const res = await fetch(`http://127.0.0.1:${opened!.port}/api/sessions`, {
        headers: { authorization: `Bearer ${opened!.token}` },
      });
      const body = (await res.json()) as { sessions: Array<{ id: string }> };
      sessionId = body.sessions[0]?.id ?? '';
      if (sessionId === '') await tick();
    }
    // SSE 开流在切档前（首帧不漏）；档位事件是 SessionEvent 不走信封族——
    // 切档后流上唯一新帧即 status 帧（扇出半边的判据帧）
    const controller = new AbortController();
    const sseRes = await fetch(`http://127.0.0.1:${opened!.port}/api/sessions/${sessionId}/events`, {
      headers: { authorization: `Bearer ${opened!.token}` },
      signal: controller.signal,
    });
    expect(sseRes.status).toBe(200);
    // TUI 侧切档（真装配闭包全链：/thinking 开副屏 → End 跳尾档 max →
    // Enter 选定 → selectThinking → setStatus 扇出）
    io.send('/thinking\r');
    await until(() => stripAnsi(io.output).includes('深度思考') && stripAnsi(io.output).includes('7 级'));
    io.send('\x1b[4~');
    io.send('\r');
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let acc = '';
    // 帧流读至 status 帧（有界 5s——修前单通道直达形在此超时红：流上永无
    // status 帧；read 与 200ms 心跳 race 防无帧期挂死）
    const deadline = Date.now() + 5000;
    let statusPayload: string | undefined;
    while (statusPayload === undefined) {
      if (Date.now() > deadline) throw new Error('SSE 未达 status 帧（TUI→webui 跨通道扇出缺席）');
      const chunk = await Promise.race([
        reader.read(),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 200)),
      ]);
      if (chunk === undefined) continue; // 心跳拍——回环重查期限
      if (chunk.done) break;
      acc += decoder.decode(chunk.value, { stream: true });
      for (const block of acc.split('\n\n')) {
        const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
        if (dataLine === undefined) continue; // ping 注释行
        try {
          const frame = JSON.parse(dataLine.slice(6)) as { kind?: string; payload?: { status?: string } };
          if (frame.kind === 'status') statusPayload = frame.payload?.status;
        } catch {
          // 半帧尾——续读拼齐
        }
      }
    }
    // status 帧载荷 = 回执单源 helper 逐字符（TUI footer 右段与 webui SSE 两位同文）
    expect(statusPayload).toBe(thinkingLevelReceipt('max'));
    controller.abort();
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // ── 桌面通知真装配锁（挖掘 36 轮 notify-osc9——ASM-1 反制：desktopNotify
  // 生产恒传，删装配位注入则本测红——faux 一轮完成后通知字节须在场） ──
  it('BERRY_AGENT_TUI_NOTIFY 真装配：缺省 auto + 五家 env → 失焦轮完成通知字节；off 门零字节；坏值 warn 走缺省', async () => {
    // 腿1：auto 形（ghostty 载波）——失焦后一轮对话完成 → OSC 9 通知字节落 io
    const t1 = await rigEntry(rigDir('entry-notify-a-data-'), rigDir('entry-notify-a-ws-'), {
      env: { TERM_PROGRAM: 'ghostty' },
    });
    t1.io.send('\x1b[O'); // 终端失焦应答（DECSET 1004——通知门控开）
    t1.io.send('hi\r');
    await until(() => t1.io.output.includes('\x1b]9;本轮完成：ok')); // 合并窗 250ms 后落帧
    t1.io.send('\x04');
    expect(await t1.entry).toBe(0);
    // 腿2：off 门——同流程零通知字节
    const t2 = await rigEntry(rigDir('entry-notify-b-data-'), rigDir('entry-notify-b-ws-'), {
      env: { TERM_PROGRAM: 'ghostty', BERRY_AGENT_TUI_NOTIFY: 'off' },
    });
    t2.io.send('\x1b[O');
    t2.io.send('hi\r');
    await until(() => t2.io.output.includes('ok')); // 应答上屏（run 完成时点）
    await new Promise((r) => setTimeout(r, 400)); // 越合并窗——通知若漏门必落帧
    expect(t2.io.output).not.toContain('\x1b]9;本轮');
    t2.io.send('\x04');
    expect(await t2.entry).toBe(0);
    // 腿3：坏值 warn 走缺省 auto（animations 律同构）——通知照发
    const t3 = await rigEntry(rigDir('entry-notify-c-data-'), rigDir('entry-notify-c-ws-'), {
      env: { TERM_PROGRAM: 'kitty', BERRY_AGENT_TUI_NOTIFY: 'banana' },
    });
    t3.io.send('\x1b[O');
    t3.io.send('hi\r');
    await until(() => t3.io.output.includes('\x1b]9;本轮完成：ok'));
    t3.io.send('\x04');
    expect(await t3.entry).toBe(0);
  });

  // ── R13 真装配锁（TUI 对标 Codex 批 Wave 1b——07 篇 L282 批注）：tmux 内二级探针
  // → DCS 包裹。tui-entry 的 notifyEnv 传 env **引用**（非启动期两键投影快照——
  // 探针变量 KITTY_WINDOW_ID 等须可达且发送期现读）→ backend 发送期解析 → osc
  // 包裹路；三级穿线任一拆线（投影漏键 / 构造期定格 / 无二级探针）则本测红 ──
  it('【R13 修前红】BERRY_AGENT_TUI_NOTIFY 真装配：auto + TMUX 在场 + KITTY_WINDOW_ID → 失焦轮完成通知为 DCS 包裹字节', async () => {
    const t1 = await rigEntry(rigDir('entry-notify-tmux-data-'), rigDir('entry-notify-tmux-ws-'), {
      env: { TERM_PROGRAM: 'tmux', TMUX: '/tmp/tmux-501/default,1,0', KITTY_WINDOW_ID: '1' },
    });
    t1.io.send('\x1b[O');
    t1.io.send('hi\r');
    // 修前红：TMUX 在场恒降 BEL——OSC 9 字节永不落 io（until 超时红）
    await until(() => t1.io.output.includes('\x1bPtmux;\x1b\x1b]9;本轮完成：ok\x07\x1b\\'));
    t1.io.send('\x04');
    expect(await t1.entry).toBe(0);
  });

  // ── 触发档白名单真装配锁（挖掘 37 轮 settings-notify-key——ASM-1 反制：
  // settings.json 第七键 → tui-entry 铸值 → TuiBackendOptions.notifyTriggers →
  // backend 构造铸集四级穿线任一拆线则档位失效、通知照发、本测红。修前红锚：
  // 实现前读侧无第七键 → 白名单缺席 = 全集 → 通知必发 → not.toContain 红） ──
  it('settings notifyTriggers 真装配：关 turn-completed → 失焦轮完成零通知字节；键缺席照发（全集律不回归）', async () => {
    // 腿1：白名单不含 turn-completed——失焦轮完成零「本轮完成」通知字节
    const dataDir = rigDir('entry-ntrig-a-data-');
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({ notifyTriggers: ['turn-failed', 'approval-waiting'] }),
    );
    const t1 = await rigEntry(dataDir, rigDir('entry-ntrig-a-ws-'), { env: { TERM_PROGRAM: 'ghostty' } });
    t1.io.send('\x1b[O'); // 失焦（通知门控开——载波门与档位门两维分立中的载波维恒开）
    t1.io.send('hi\r');
    await until(() => t1.io.output.includes('ok')); // 应答上屏（run 完成时点）
    await new Promise((r) => setTimeout(r, 400)); // 越合并窗——档位若漏穿线通知必落帧
    expect(t1.io.output).not.toContain('\x1b]9;本轮完成');
    t1.io.send('\x04');
    expect(await t1.entry).toBe(0);
    // 腿2：键缺席（settings.json 仅他键）= 全集不滤——失焦轮完成通知照发
    //（防「白名单引入后缺席被误折叠为空集」的过度过滤回归）
    const dataDir2 = rigDir('entry-ntrig-b-data-');
    writeFileSync(join(dataDir2, 'settings.json'), JSON.stringify({ theme: 'dark' }));
    const t2 = await rigEntry(dataDir2, rigDir('entry-ntrig-b-ws-'), { env: { TERM_PROGRAM: 'ghostty' } });
    t2.io.send('\x1b[O');
    t2.io.send('hi\r');
    await until(() => t2.io.output.includes('\x1b]9;本轮完成：ok')); // 缺席档 = 四档全集
    t2.io.send('\x04');
    expect(await t2.entry).toBe(0);
  });

  // ── Wave 8 R154 ⑥ 真装配锁：ctrl+o 真绑定单键 = global.copy-response → backend
  // dispatchCommandShortcut('/copy') → dispatchAnchored → lastResponse 注入 →
  // TuiBackend.writeClipboard 四装配面（c 分支同链异入口——单键路不经 onLeaderBranch）──
  it('ctrl+o 真装配（R154 ⑥）：一轮完成后 ctrl+o → /copy dispatch → io 收 OSC 52 序列（修前红：ctrl+o 为工具卡展开零复制）', async () => {
    vi.stubEnv('SSH_TTY', '/dev/pts/9'); // 同上锁：强制终端介导腿形（OSC 52 落 io）
    try {
      const t = await rigEntry(rigDir('entry-copy-o-data-'), rigDir('entry-copy-o-ws-'));
      t.io.send('hi\r');
      await until(() => stripAnsi(t.io.output).includes('ok'));
      await tick();
      t.io.output = '';
      t.io.send('\x0f'); // ctrl+o——复制最近一条回复
      await until(() => t.io.output.includes(`\x1b]52;c;${Buffer.from('ok', 'utf8').toString('base64')}\x07`));
      t.io.send('\x04');
      expect(await t.entry).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  // ── Wave 8 R160 三段式回执真装配锁：settings.json 坏覆盖 → 启动首画后 warn 回执含
  // 事实句 + 配置路径（真实 settings.json 路径）+ 下一步 /help（修前红：只有 detail）──
  it('键位拒载回执三段式（R160）：坏覆盖启动 warn 含「settings.json」路径与「/help」指路（修前红：仅 detail 一段）', async () => {
    const dataDir = rigDir('entry-kbreject-data-');
    // 可打印保留形坏覆盖（thinking.toggle → 裸 q）：registry 五形拒载 → 装配位呈报
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'thinking.toggle': 'q' } }));
    const t = await rigEntry(dataDir, rigDir('entry-kbreject-ws-'));
    await until(() => stripAnsi(t.io.output).includes('键位覆盖未生效'));
    const receipt = stripAnsi(t.io.output);
    const compact = receipt.replace(/\s+/g, '');
    expect(receipt).toContain('键位覆盖未生效：'); // ① 事实
    // ② 配置路径与 ③ 下一步（按终端 80 列硬折行——Linux `/tmp/...` 短路径会把 `/help 查看键位册` 折断跨行，剥空白比对）
    expect(compact).toContain(join(dataDir, 'settings.json'));
    expect(compact).toContain('/help查看键位册'); // ③ 下一步（/keymap 本体未落——不指路未落地命令）
    expect(compact).not.toContain('/keymap');
    t.io.send('\x04');
    expect(await t.entry).toBe(0);
  });

  // ── 乙 N5 真装配锁：和弦域外拒载 detail 已自带「请改为单键（如 ctrl+q）」出路句，
  // 外层 keybindingRejectionNote 只缀「/help 查看键位册」半句（不叠「或改为未占用的键」）；
  // 其余四形拒载（unknown-action / not-overridable / printable-reserved / conflict）维持原尾零变 ──
  it('乙 N5 和弦域外拒载回执省通用尾、其余四形零变（修前红：域外和弦叠出「请改为单键…或改为未占用的键」双出路）', async () => {
    // ① 和弦域外形（editor.undo → ctrl+x u）：detail 带「请改为单键」→ 只缀「/help 查看键位册」
    const outDir = rigDir('entry-n5-out-data-');
    writeFileSync(join(outDir, 'settings.json'), JSON.stringify({ keybindings: { 'editor.undo': 'ctrl+x u' } }));
    const outRig = await rigEntry(outDir, rigDir('entry-n5-out-ws-'));
    await until(() => stripAnsi(outRig.io.output).includes('键位覆盖未生效'));
    const outCompact = stripAnsi(outRig.io.output).replace(/\s+/g, '');
    expect(outCompact).toContain('键位覆盖未生效：'); // ① 事实
    expect(outCompact).toContain('请改为单键'); // detail 自带出路
    expect(outCompact).toContain(join(outDir, 'settings.json')); // ② 位置
    expect(outCompact).toContain('/help查看键位册'); // ③ 下一步半句仍在
    expect(outCompact).not.toContain('或改为未占用的键'); // 修前红：通用尾不成立却照拼
    outRig.io.send('\x04');
    expect(await outRig.entry).toBe(0);

    // ② 其余四形（unknown-action / not-overridable / printable-reserved / conflict）：通用尾零变
    const fourDir = rigDir('entry-n5-four-data-');
    writeFileSync(
      join(fourDir, 'settings.json'),
      JSON.stringify({
        keybindings: {
          'no.such': 'f9',
          'global.quit': 'f9',
          'thinking.toggle': 'q',
          'global.open-warnings': 'ctrl+c',
        },
      }),
    );
    const fourRig = await rigEntry(fourDir, rigDir('entry-n5-four-ws-'));
    await until(() => stripAnsi(fourRig.io.output).split('键位覆盖未生效：').length - 1 >= 4);
    const fourCompact = stripAnsi(fourRig.io.output).replace(/\s+/g, '');
    expect(fourCompact.split('键位覆盖未生效：').length - 1).toBe(4);
    expect(fourCompact.split('或改为未占用的键').length - 1).toBe(4); // 四形每条仍保原通用尾
    fourRig.io.send('\x04');
    expect(await fourRig.entry).toBe(0);
  });

  // ── Wave 8 泳道 1 首轮冷读清偿（07 篇 L253 落码注①「受理面 = 派发面」）真装配锁：
  // 用户把和弦绑到本装配无处理器的在域动作（global.open-warnings——处理器随警告面批
  // 次落地）：注册表按域受理（非五形拒载）、路由按「柄缺席不劫键」剔除——剔除不得
  // 静默：启动首画后 warn 点名「待派发柄缺席、未生效」（修前：静默剔除零呈报）──
  it('和弦待派发柄缺席呈报（L253 落码注①）：settings.json 给 open-warnings 绑和弦 → 启动 warn 点名「待派发柄缺席、未生效」（修前：受理后静默剔除）', async () => {
    const dataDir = rigDir('entry-chordabsent-data-');
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({ keybindings: { 'global.open-warnings': 'ctrl+x w' } }),
    );
    const t = await rigEntry(dataDir, rigDir('entry-chordabsent-ws-'));
    await until(() => stripAnsi(t.io.output).includes('待派发柄缺席'));
    const receipt = stripAnsi(t.io.output);
    expect(receipt).toContain('ctrl+x w'); // 和弦名在场
    expect(receipt).toContain('未生效');
    expect(receipt).not.toContain('键位覆盖未生效'); // 非五形拒载——不混入拒载回执句族
    t.io.send('\x04');
    expect(await t.entry).toBe(0);
  });

  // ── /copy 整轮回复复制真装配锁（挖掘 36 轮批 [2]——ASM-1 反制：
  // lastResponse 注入 + leader c 分支 + dispatchAnchored + TUI
  // writeClipboard 四装配面任一拆线则本测红——单测假注入绿不可代） ──
  it('ctrl+x c 真装配：一轮完成后 leader 分支 → /copy dispatch → io 收 OSC 52 序列（载荷 base64(faux 回复)）', async () => {
    // 件 A（挖掘 40 轮）后真装配原生腿首选——darwin 开发机 pbcopy 真跑早退、
    // OSC 52 不落 io 使本锁红。本锁意图=四装配面链通，锁终端介导腿形：
    // stub SSH env 强制跳原生（SSH 判定先于平台矩阵——平台无关可移植）
    vi.stubEnv('SSH_TTY', '/dev/pts/9');
    try {
      const t = await rigEntry(rigDir('entry-copy-a-data-'), rigDir('entry-copy-a-ws-'));
      t.io.send('hi\r'); // 一轮对话（faux 回复 'ok'）
      await until(() => stripAnsi(t.io.output).includes('ok')); // 回复上屏（run settle）
      await tick(); // settle 后静置（arm 门需闲态）
      t.io.output = '';
      t.io.send('\x18'); // ctrl+x——leader arm（空稿闲态五闸开）
      t.io.send('c'); // copy 分支字母
      // 端到端链：分支柄 onLeaderBranch('copy') → dispatchAnchored('/copy') →
      // channels.dispatchCommand → lastResponse 注入（投影末条 'ok'）→
      // TuiBackend.writeClipboard → OSC 52 序列落 io
      await until(() => t.io.output.includes(`\x1b]52;c;${Buffer.from('ok', 'utf8').toString('base64')}\x07`));
      t.io.send('\x04');
      expect(await t.entry).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  // ── leader copy 分支浮动 promise 拒面接驳锁（59 轮件 A-1——58 轮件② 同族）：
  // onLeaderBranch('copy') → dispatchAnchored('/copy') 是 async 命令面，命令
  // 处理器可抛——修前裸 void 弃置 = unhandledRejection（崩溃编舞 exit(1)
  // 触发面）。镜像 tui-backend typed 路既有形（submitText 命令腿 .catch →
  // notify + foldErrorText——「命令异常：」前缀单源）：拒面落错误回执不静默
  // 不崩进程。命令异常注入位 = 命令面后写胜出（03 §2.7 同名换装正道——
  // onStack 注入面拿真装配栈注册抛错处理器）。 ──
  it('ctrl+x c 命令异常拒面：/copy 处理器抛错经 catch 落错误回执（命令异常：单源前缀）——零 unhandledRejection 外漏', async () => {
    // unhandledRejection 观测位（修前红锚之二：浮动 promise 拒面外漏即捕获）
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const t = await rigEntry(rigDir('entry-copy-err-data-'), rigDir('entry-copy-err-ws-'), {
        onStack: (stack) => {
          // 命令面后写胜出（03 §2.7——同名换装显式正道）：抛错处理器复刻
          // 命令处理器异常形（mock 停在命令注册注入位，非生产面改签）
          stack.channels.commands.register(
            'copy',
            async () => {
              throw new Error('copy 命令炸了（测试注入）');
            },
            '测试换装（命令异常拒面锁）',
          );
        },
      });
      t.io.send('hi\r'); // 一轮对话（run settle 后闲态——leader arm 五闸开）
      await until(() => stripAnsi(t.io.output).includes('ok'));
      await tick();
      t.io.output = '';
      t.io.send('\x18'); // ctrl+x——leader arm
      t.io.send('c'); // copy 分支字母 → onLeaderBranch('copy') → dispatchAnchored('/copy')
      // 修后绿锚：拒面经 catch 落 notify 错误回执（typed 路「命令异常：」前缀单源）
      await until(() => stripAnsi(t.io.output).includes('命令异常：'));
      const receipt = stripAnsi(t.io.output);
      expect(receipt).toContain('copy 命令炸了（测试注入）'); // foldErrorText Error 腿免前缀直呈 message
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 拒面传播 + unhandledRejection 判定窗
      expect(unhandled).toEqual([]); // 修前红锚（主锁）：零外漏（daemon exit(1) 触发面清零）
      t.io.send('\x04');
      expect(await t.entry).toBe(0);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled); // 先解绑防污染其它例
    }
  });

  // ── 剪贴板图片直贴真装配锁（gateD P3③——ASM-1 反制）：imageIntake 闭包
  //（admitPasteImages 受理链 + stack.attachments + sessionModelOf 能力面）+
  // onSubmit 第四参 + tui-entry 宽形 content 组装三级焊接面任一拆线则本测
  // 红——backend 级假 onSubmit 捕获恒绿不可代。ctrl+v 读链在 rig 不可确定性
  // 驱动（darwin 真身 osascript 产机器剪贴板真值）——路径变体面同链覆盖
  //（clipboardImageReader 读链本体单测在 clipboard-image.test 全锁） ──
  it('粘贴图片路径变体真装配：真 PNG 落盘 → bracketed paste → 提交 → durable user/message 块数组含 image-ref', async () => {
    const dataDir = rigDir('entry-pimg-data-');
    const wsDir = rigDir('entry-pimg-ws-');
    // 自铸最小 PNG（attachment-intake.test pngWithDimensions 同款——魔数 8 字节
    // + IHDR 1x1；CRC 不进受理链判据零填；位深/色型等 IHDR 余字节不进判据）
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0); // 宽 1
    ihdr.writeUInt32BE(1, 4); // 高 1（尺寸门 ≤8192 恒过）
    const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IHDR', 'ascii'), ihdr]);
    chunk.writeUInt32BE(13, 0); // 段长（IHDR 定长 13）
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk]);
    const file = join(wsDir, 'probe.png');
    writeFileSync(file, png);
    // 视觉模型声明：能力门在受理时点按模型 input 快照执法——缺声明即拒
    //（rigEntry 硬编 models:[{id}] 无 input，故本测自带 inline 装配——:1592 自救腿同形）
    const faux = fauxProvider({ provider: 'faux-img', models: [{ id: 'm1', input: ['text', 'image'] }] });
    faux.setResponses([() => messageOf(), () => messageOf()]);
    const io = new FakeTerminalIO();
    let runtimeRef: HostRuntime | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: wsDir,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-img/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_IMG_API_KEY: 'k' },
      onRuntime: (rt) => void (runtimeRef = rt),
    });
    await io.ready();
    io.send('看这张图'); // 文本先行——占位行随后插非熔接形（提交剥除语义可断言）
    io.send(`\x1b[200~${file}\x1b[201~`); // bracketed paste 真绝对路径 → 层④变体面拦截
    await until(() => stripAnsi(io.output).includes('[图片 #1]')); // 受理链全跑 + R67 编号占位入稿
    io.send('\r'); // 提交（占位剥除 + 暂存消费 + 宽形 content 组装）
    await until(() => stripAnsi(io.output).includes('ok')); // run settle（应答上屏）
    // durable 真值先读后退（exit 路自 flush；此处显式屏障取写后即读位）
    await runtimeRef!.persistence.flush();
    const events = runtimeRef!.persistence.queryEvents({ types: ['user/message'], sinceMs: 0 }).events;
    const withBlocks = events.filter((e) => Array.isArray((e.data as { content?: unknown }).content));
    expect(withBlocks).toHaveLength(1); // 恰一笔块数组形（纯文本会话其余为 string 形）
    const blocks = (withBlocks[0]!.data as { content: readonly unknown[] }).content;
    expect(blocks[0]).toEqual({ type: 'text', text: '看这张图' }); // 文本块先行（tui-entry 组装序）
    const ref = blocks[1] as { type: string; ref: string; mimeType: string; bytes: number };
    expect(ref.type).toBe('image-ref');
    expect(ref.ref).toMatch(/^sha256:[0-9a-f]{64}$/); // 真受理链内容寻址铸键
    expect(ref.mimeType).toBe('image/png');
    expect(ref.bytes).toBe(png.length); // 载荷字节真值（魔数/尺寸门全过的在盘原像）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // ── 能力门活算收敛锁（56 轮件 1c）：受理时点按 sessionModelOf 现值取模型
  // 能力（imageIntake 闭包每调重查非快照）——换模型后受理随新模型能力收敛。
  // 定谳：54D 装配已是活算（能力面闭包调 stack.sessionModelOf + llm.getModel
  // 逐受理现查），无码面改动；本测锁行为不变量「同一路径粘帖，m1（image 能力）
  // 受理转占位、ctrl+p 切 m2（纯文本）后同动作静默回退原文本」——快照形（受理
  // 门持旧模型能力）则第二贴仍转占位，本测红 ──
  it('能力门活算收敛（56 轮件 1c）：模型循环换纯文本模型后同路径粘贴回退原文本（第二笔 durable 无 image-ref；R55 后经自绑键 f9 触发 model-cycle）', async () => {
    const dataDir = rigDir('entry-caplive-data-');
    const wsDir = rigDir('entry-caplive-ws-');
    // R55 让位后 global.model-cycle 撤下缺省 ctrl+p，经 settings.json 自绑 f9 测试模型循环全链
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'global.model-cycle': 'f9' } }));
    // 自铸最小 PNG（上测同款：魔数 8 字节 + IHDR 1x1——尺寸门恒过）
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IHDR', 'ascii'), ihdr]);
    chunk.writeUInt32BE(13, 0);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk]);
    const file = join(wsDir, 'probe.png');
    writeFileSync(file, png);
    // 双模型：m1 视觉（text+image）/ m2 纯文本（input: ['text']——能力差即判别
    // 面）；FAUX_CAP_API_KEY 使凭证就绪（ux-4 过滤宇宙两模型全列——ctrl+p 可循环）
    const faux = fauxProvider({
      provider: 'faux-cap',
      models: [
        { id: 'm1', input: ['text', 'image'] },
        { id: 'm2', input: ['text'] },
      ],
    });
    const modelsByCall: string[] = [];
    // 模型观测位 = faux 工厂第 4 参（:1415 勘正同源——options 参无 model 键）
    const observeModel = (_c: unknown, _o: unknown, _s: unknown, model: unknown) => {
      const m = model as { provider?: string; id?: string } | undefined;
      modelsByCall.push(`${m?.provider ?? ''}/${m?.id ?? ''}`);
      return messageOf();
    };
    faux.setResponses([observeModel, observeModel]);
    const io = new FakeTerminalIO();
    let runtimeRef: HostRuntime | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: wsDir,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-cap/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_CAP_API_KEY: 'k' },
      onRuntime: (rt) => void (runtimeRef = rt),
    });
    await io.ready();
    // 第一贴（m1 视觉）：受理转占位 + 提交 → run 1（durable 块数组含 image-ref）
    io.send(`\x1b[200~${file}\x1b[201~`);
    await until(() => stripAnsi(io.output).includes('[图片 #1]'));
    io.send('\r');
    await until(() => stripAnsi(io.output).includes('ok')); // run 1 settle（应答上屏）
    // 换模型：自绑 f9 循环 m1 → m2（回执行）
    io.send('\x1b[20~');
    await until(() => stripAnsi(io.output).includes('模型已切换'));
    // 第二贴（m2 纯文本）：同路径同文件——能力门活算按现模型拒 → 路径变体面
    // 静默回退原文本粘贴（路径词面入稿非占位；快照形此处仍转占位即红）
    io.output = '';
    io.send(`\x1b[200~${file}\x1b[201~`);
    await until(() => stripAnsi(io.output).includes('probe.png')); // 原文本入稿（回退形——转占位形路径词面不落稿）
    expect(stripAnsi(io.output)).not.toContain('[图片 #1]'); // 收窗内零占位（帧窗自换模型后起收——旧 echo 不在窗）
    io.send('\r');
    await until(() => faux.state.callCount >= 2);
    // durable 真值先读后退（exit 路自关库——:1336 同律显式屏障取写后即读位）
    await runtimeRef!.persistence.flush();
    const events = runtimeRef!.persistence.queryEvents({ types: ['user/message'], sinceMs: 0 }).events;
    io.send('\x04');
    expect(await entry).toBe(0);
    // 模型生效真值：run 1 = m1 / run 2 = m2（切模生效是能力收敛的前提锚）
    expect(modelsByCall[0]).toContain('m1');
    expect(modelsByCall[1]).toContain('m2');
    // durable 真值：恰一笔块数组形（第一贴）；第二笔 = 纯文本 string 形（路径原文）
    expect(events).toHaveLength(2); // 两笔提交各落一笔（占位/回退两形都上行）
    const withBlocks = events.filter((e) => Array.isArray((e.data as { content?: unknown }).content));
    expect(withBlocks).toHaveLength(1); // 唯一块数组 = 第一贴（m1 期受理）
    const blocks = (withBlocks[0]!.data as { content: readonly unknown[] }).content;
    expect(blocks).toHaveLength(1); // image-only 稿（空文本剥占位——唯一块 = image-ref）
    expect((blocks[0] as { type: string }).type).toBe('image-ref'); // 首贴图真受理
    expect((events[1]!.data as { content: unknown }).content).toBe(file); // 次贴路径原文上行（能力拒后零图零块数组）
  });
});

describe('键位三件装配（挂账解挂批 2026-09-15——候跑排队〔R25 起缺省键 Tab〕/ ctrl+p 模型循环）', () => {
  /** 双模型 rig（循环序可观测——m1 → m2 → m1） */
  async function rigTwoModelEntry(dataDir: string, cwd: string) {
    const faux = fauxProvider({ provider: 'faux-key3', models: [{ id: 'm1' }, { id: 'm2' }] });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-key3/m1',
      // ux-4 翻档（2026-10-16）：ctrl+p//model 宇宙 = 凭证就绪过滤——rig 补
      // env 键使 faux-key3 就绪，两模型全列宇宙与修前一致（缺席则过滤后仅
      // 当前模型一条，:1349 循环测与 :1405 两模型计数锚必红）
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_KEY3_API_KEY: 'k' },
    });
    await io.ready();
    return { entry, io, faux };
  }

  it('Tab 候跑全链（R25 ①——排队缺省键自 alt+enter 让位 Tab）：busy 期排队回执上屏 + run 终态候跑文种子新 run', async () => {
    const { entry, io, faux } = await rigTwoModelEntry(rigDir('entry-qf-'), rigDir('entry-ws-qf-'));
    // 首 run 迟响应（Promise 工厂延迟——busy 窗口可控制）；次 run 即答
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const userTextsByCall: string[][] = [];
    faux.setResponses([
      async (context) => {
        userTextsByCall.push(
          context.messages.filter((m) => m.role === 'user').map((m) => String((m as { content: unknown }).content)),
        );
        await firstGate;
        return messageOf();
      },
      (context) => {
        userTextsByCall.push(
          context.messages.filter((m) => m.role === 'user').map((m) => String((m as { content: unknown }).content)),
        );
        return messageOf();
      },
    ]);
    io.send('一问\r');
    await until(() => faux.state.callCount >= 1); // 首 run 在飞（响应挂起——busy 窗口）
    io.send('候跑问');
    io.send('\t'); // Tab（R25 ① 入队判据：任务运行中 → 候跑提交）
    // 排队常驻面板两组形（R58——候跑组头「• 排队的后续输入」+ 条目 ↳ 行）
    await until(() => stripAnsi(io.output).includes('排队的后续输入'));
    expect(stripAnsi(io.output)).toContain('↳ 候跑问');
    expect(faux.state.callCount).toBe(1); // 候跑未顶注在飞 run（零新调用）
    releaseFirst(); // 首 run 放行——候跑件种子新起 run
    await until(() => faux.state.callCount >= 2);
    io.send('\x04');
    expect(await entry).toBe(0);
    // 第二请求才含候跑文（新 run 种子——与首 run 分叉）
    expect(userTextsByCall[1]!.some((t) => t === '候跑问')).toBe(true);
    expect(userTextsByCall[0]!.some((t) => t === '候跑问')).toBe(false);
  });

  it('模型循环全链（R55 让位后经自绑 f9 触发）：notify 回执 + footer 模型段换新 + 下一 run 用新模型', async () => {
    const dataDir = rigDir('entry-mc-');
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'global.model-cycle': 'f9' } }));
    const { entry, io, faux } = await rigTwoModelEntry(dataDir, rigDir('entry-ws-mc-'));
    const modelsByCall: string[] = [];
    // 模型观测位 = faux 工厂第 4 参（pi-ai FauxResponseFactory 形参序——
    // options 第 2 参无 model 键，实测 keys 仅 apiKey/headers/env；原断言位
    // 恒红属测试自伤，随本批勘正——同段数据路批测试勘正先例）
    const observeModel = (_c: unknown, _o: unknown, _s: unknown, model: unknown) => {
      const m = model as { provider?: string; id?: string } | undefined;
      modelsByCall.push(`${m?.provider ?? ''}/${m?.id ?? ''}`);
      return messageOf();
    };
    faux.setResponses([observeModel, observeModel]);
    io.send('一问\r'); // m1 run
    await until(() => modelsByCall.length >= 1);
    io.output = ''; // 切换帧起收窗（此前帧恒含旧短名 footer——判别锚窗口必须在切换之后）
    io.send('\x1b[20~'); // 自绑 f9——模型循环（m1 → m2）
    await until(() => io.output.includes('模型已切换')); // notify 回执行
    // 直播腿切线块入屏（52 轮件 B——appendModelChangeLine 直灌 transcript；
    // stripAnsi 判别：词头 accent 与 spec dim 两游程间有 SGR 码，裸 includes
    // 跨游程锚永不中——'↻ ' 前缀与回执「模型已切换：」全形两判别）
    await until(() => stripAnsi(io.output).includes('↻ 模型已切换 · faux-key3/m2'));
    // V-4 注⑪② 判别性锁（setFooterModel 双入口之一——onModelCycle）：' · m2'
    // 连接符形只在 footer 行1 帧本体——回执文本恒含全形 faux-key3/m2，旧
    // toContain('m2') 是 vacuous（回执单载体即可过）；键分派同步于 io.send
    // （收窗后任何帧不可再持旧短名 ' · m1'——换出即证活写非残留）
    await until(() => stripAnsi(io.output).includes(' · m2'));
    expect(stripAnsi(io.output)).not.toContain(' · m1'); // 旧短名换出
    io.send('二问\r'); // 下一 run 起跑消费新模型
    await until(() => modelsByCall.length >= 2);
    io.send('\x04');
    expect(await entry).toBe(0);
    expect(modelsByCall[0]).toContain('m1');
    expect(modelsByCall[1]).toContain('m2'); // 生效语义 = 下一 run 起跑
  });

  it('shift+tab 档位模式循环全链：footer 模式词同源换词（Auto→YOLO→计划→Auto 环回）+ 回执单源 + fold 现值取数（2026-10-05 ZCode 对标批；2026-12-02 R03——循环至 danger 先经确认闸）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-mcyc-'), rigDir('entry-ws-mcyc-'));
    await until(() => stripAnsi(io.output).includes('工作区写')); // footer 就绪门（行2 沙箱原词——boot 档 workspace-write）
    // 三步循环：workspace-write → danger → read-only → workspace-write
    //（SANDBOX_MODES 词序单源——/permissions picker 行集同源；第二三击从 fold 现值
    // 前进而非栈基线重发 danger——「数据源与 footer 档位模式词同源单源」行为锁）。
    // 第一击循环至 danger：R03 确认闸先弹（berry 循环键含 danger——强于 codex），
    // ↓ Enter 确认后切档
    io.send('\x1b[Z'); // shift+tab（CSI Z）
    await until(() => stripAnsi(io.output).includes('启用无沙箱模式？')); // 确认闸
    expect(stripAnsi(io.output)).not.toContain('沙箱模式：danger'); // 未确认不切档
    io.send('\x1b[B');
    io.send('\r');
    await until(() => stripAnsi(io.output).includes('YOLO')); // 行1 模式词（MODE_SHORT 同源换词）
    await until(() => stripAnsi(io.output).includes('沙箱模式：danger')); // 回执（sandboxModeReceipt 单源）
    io.output = '';
    io.send('\x1b[Z'); // danger → read-only：切回不设闸、直切
    await until(() => stripAnsi(io.output).includes('计划'));
    await until(() => stripAnsi(io.output).includes('沙箱模式：read-only'));
    io.output = '';
    io.send('\x1b[Z'); // 环回（danger → read-only → workspace-write）
    await until(() => stripAnsi(io.output).includes('Auto'));
    await until(() => stripAnsi(io.output).includes('沙箱模式：workspace-write'));
    io.send('\x04'); // 空稿退出收口
    expect(await entry).toBe(0);
  });

  it('/model 面板全链：命令开屏 + 分组头/当前 ● + ↓ enter 选定回执 + footer 模型段活写（V-4 注⑪② 回迁）', async () => {
    // 2026-09-30 UX 对标批 ux-4：/model 命令 → ModelPicker 副屏 → 选定回调
    // 装配闭包（setModel + notify 回执）整链锁——面板件单测（model-picker.test）
    // 锁件内键路，本测锁「命令拦截 → openModelPicker → 装配闭包」三段接线
    // （缺一段即红：命令不拦截无开屏头锚、回调未接无回执）。V-4 笔3 起
    // footer 行1 模型段回迁（注⑪②——setFooterModel 双入口之二），选定后
    // footer 帧本体与回执双载体并行（下方判别性锁）。
    const { entry, io } = await rigTwoModelEntry(rigDir('entry-mp-'), rigDir('entry-ws-mp-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门（当前模型 m1）
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('2 个模型')); // 副屏开屏（B8 overlay 头行锚——两模型全列）
    // provider 分组头 + 条目全列（面板呈现两件——ctrl+p 循环宇宙同清单单源）
    expect(io.output).toContain('── faux-key3 ──');
    expect(io.output).toContain('faux-key3/m1');
    expect(io.output).toContain('faux-key3/m2');
    io.send('\x1b[B'); // ↓ 光标至 m2（B8 编号沟槽：'› 2. faux-key3/m2'）
    await until(() => stripAnsi(io.output).includes('› 2. faux-key3/m2'));
    io.send('\r'); // enter 选定——先收副屏再回调（closeAlt 复屏重画帧持旧短名，属回执位之前）
    await until(() => io.output.includes('模型已切换：faux-key3/m2'));
    // 直播腿切线块入屏（52 轮件 B——selectModel 落 durable 事件后直灌块账；
    // stripAnsi 判别同 ctrl+p 测——跨游程锚不可裸 includes）
    await until(() => stripAnsi(io.output).includes('↻ 模型已切换 · faux-key3/m2'));
    // V-4 注⑪② 判别性锁（setFooterModel 双入口之二——selectModel）：Phase 0 P0-B 起
    // flush 在单个 DEC 2026 原子帧内先重建固定区（footer ' · m2'）再落瞬时回执行；故以
    // 含回执行的原子帧起始位（lastIndexOf('\x1b[?2026h', receiptIdx)）开窗——复屏旧帧
    // 仍落窗前，窗内 ' · m2' 必在场、旧短名 ' · m1' 必缺席
    const receiptIdx = io.output.indexOf('模型已切换：faux-key3/m2');
    const frameStart = io.output.lastIndexOf('\x1b[?2026h', receiptIdx);
    const selectWindow = stripAnsi(io.output.slice(frameStart >= 0 ? frameStart : receiptIdx));
    expect(selectWindow).toContain(' · m2'); // 新短名入帧
    expect(selectWindow).not.toContain(' · m1'); // 旧短名换出
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/model 选定即记缺省（2026-11-09 持久化批——写径两位之一）：回执附落键回执 + settings.json 落第八键 + 次启基线走持久位', async () => {
    const dataDir = rigDir('entry-dmodel-');
    // 第一次 boot：显式 model m1 → 面板切 m2（用户显式选定即记缺省）
    const first = await rigTwoModelEntry(dataDir, rigDir('entry-ws-dmodel-'));
    await until(() => first.io.output.includes('工作区写 · '));
    first.io.send('/model\r');
    await until(
      () => stripAnsi(first.io.output).includes('切换模型') && stripAnsi(first.io.output).includes('2 个模型'),
    );
    first.io.send('\x1b[B\r'); // ↓ enter 选定 m2
    await until(() => first.io.output.includes('模型已切换：faux-key3/m2'));
    // 回执附落键回执（persist='written' 三态单句——已记点名；词面遵 07 §4.4
    // 禁替表「缺省→默认」）
    await until(() => stripAnsi(first.io.output).includes('已记为默认'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 落盘实证：settings.json 第八键 = 全形 spec（单键增量——无他键夹带）
    const doc = JSON.parse(readFileSync(join(dataDir, 'settings.json'), 'utf8')) as Record<string, unknown>;
    expect(doc.defaultModel).toBe('faux-key3/m2');
    // 第二次 boot：同 dataDir、零显式 model、零 env 覆盖 → 基线走持久位
    //（footer 行1 短名判别——m1 显式位缺席不复活）
    const faux2 = fauxProvider({ provider: 'faux-key3', models: [{ id: 'm1' }, { id: 'm2' }] });
    const io2 = new FakeTerminalIO();
    const entry2 = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io: io2,
      cwd: rigDir('entry-ws-dmodel2-'),
      version: 'test',
      dataDir,
      providers: [faux2.provider],
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_KEY3_API_KEY: 'k' },
    });
    await io2.ready();
    await until(() => io2.output.includes('工作区写 · '));
    await until(() => io2.output.includes(' · m2')); // 持久位基线（非 m1）
    io2.send('\x04');
    expect(await entry2).toBe(0);
  });
});

describe('/model 条目宇宙翻档（ux-4 凭证就绪过滤——2026-10-16 用户三反馈件 A）', () => {
  /**
   * 双 provider rig（一就绪一未就绪——过滤判据可观测）：faux-key3 两模型 +
   * FAUX_KEY3_API_KEY 在场 = 就绪（一般律键名合成 providerApiKeyEnvNames）；
   * faux-orphan 两模型零凭证 = 未就绪。rig 注入 io → onboarding 门不触发
   * （onboardingKeySource undefined——:2061 门律），model 可指未就绪渠道
   * （恒在列路径可达）。
   */
  async function rigFilteredEntry(dataDir: string, cwd: string, model: string, key3Ready = true) {
    const fauxA = fauxProvider({ provider: 'faux-key3', models: [{ id: 'm1' }, { id: 'm2' }] });
    const fauxB = fauxProvider({ provider: 'faux-orphan', models: [{ id: 'x1' }, { id: 'x2' }] });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd,
      version: 'test',
      dataDir,
      providers: [fauxA.provider, fauxB.provider],
      model,
      env: {
        BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
        ...(key3Ready ? { FAUX_KEY3_API_KEY: 'k' } : {}),
      },
    });
    await io.ready();
    return { entry, io };
  }

  it('/model 只列已配置渠道的模型（修前红：全列 4 个含未配置 faux-orphan）', async () => {
    const { entry, io } = await rigFilteredEntry(rigDir('entry-mf-a-'), rigDir('entry-ws-mf-a-'), 'faux-key3/m1');
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('2 个模型')); // 副标题计数 = 过滤后（修前红位：4 个）
    const screen = stripAnsi(io.output);
    expect(screen).toContain('── faux-key3 ──'); // 就绪组头在场
    expect(screen).toContain('faux-key3/m2');
    expect(screen).not.toContain('faux-orphan'); // 未配置渠道整组缺席（修前红位）
    io.send('q');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('【修前红】/model 条目描述的窗口数取紧凑形单源（07 篇 L278 token 计数一律紧凑形 ②(h)）：200,000 → 200K、8,192 → 8.19K、1,048,576 → 1.05M', async () => {
    // 散拷格式器（Math.round 取整 K / M）退役：锁值须取非整千窗——200,000 在两形下同串
    const faux = fauxProvider({
      provider: 'faux-key3',
      models: [
        { id: 'w200k', contextWindow: 200_000 },
        { id: 'w8k', contextWindow: 8_192 },
        { id: 'w1m', contextWindow: 1_048_576 },
        { id: 'w032k', contextWindow: 32_000 },
      ],
    });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: rigDir('entry-ws-h-'),
      version: 'test',
      dataDir: rigDir('entry-h-'),
      providers: [faux.provider],
      model: 'faux-key3/w8k',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_KEY3_API_KEY: 'k' },
    });
    await io.ready();
    await until(() => io.output.includes('工作区写 · '));
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('4 个模型'));
    const screen = stripAnsi(io.output);
    expect(screen).toContain('200K 上下文');
    expect(screen).toContain('8.19K 上下文'); // 修前：散拷格式器「8K 上下文」
    expect(screen).toContain('1.05M 上下文'); // 修前：「1M 上下文」
    // 不补位的判别锁（07 篇 L278 ⑤(a)）：32K 属补位类——定宽形会在数前再补 2 列（描述段整段
    // 右移）；上列三值在两形下同串（`200K` 4 列、`8.19K` / `1.05M` 已 5 列）不具判别力。
    // 条目行整串等值（名列定宽——w032k 与 w200k 同为 5 字符，两行描述列同左缘）
    expect(screen).toContain('  1. faux-key3/w200k          200K 上下文');
    expect(screen).toContain('  4. faux-key3/w032k          32K 上下文');
    io.send('q');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('2026-12-13 /model 描述列四段固定顺序（{compactCtx} 上下文[（估算）] · 支持思考 · 支持图片 · {host}）', async () => {
    const dataDir = rigDir('entry-desc4-');
    const ws = rigDir('entry-ws-desc4-');
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          'desc-gw': {
            protocol: 'openai-completions',
            baseUrl: 'https://relay.example.test/v1',
            reasoning: true,
            models: ['glm-5.4', 'acme-unknown'],
          },
        },
      }),
    );
    // 预置凭证绑定行让 desc-gw 凭证就绪进入 /model 过滤宇宙
    const rt = createHostRuntime({ dataDir });
    rt.persistence.store.setCredential('host', 'desc-gw', {
      apiKey: 'sk-desc-test',
      meta: { modelProvider: 'desc-gw' },
    });
    await rt.persistence.flush();
    await rt.shutdown();

    // 同场放一枚非自定义渠道的视觉+思考模型，锁内置一方与自定义渠道同律显示「支持图片」
    const faux = fauxProvider({
      provider: 'faux-vis',
      models: [{ id: 'vis-r', contextWindow: 200_000, reasoning: true, input: ['text', 'image'] }],
    });
    const io = new FakeTerminalIO();
    io.columns = 140;
    io.rows = 30;
    try {
      const entry = runTuiEntry({
        flags: { noPlugins: false, debug: false },
        io,
        cwd: ws,
        version: 'test',
        dataDir,
        providers: [faux.provider],
        model: 'faux-vis/vis-r',
        env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_VIS_API_KEY: 'k' },
      });
      await io.ready();
      await until(() => io.output.includes('工作区写 · '));
      io.send('/model\r');
      await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('3 个模型'));
      const screen = stripAnsi(io.output);
      // 自定义渠道知识表命中视觉模型：四段固定顺序，不附「（估算）」
      expect(screen).toContain('1.05M 上下文 · 支持思考 · 支持图片 · relay.example.test');
      expect(screen).not.toContain('1.05M 上下文（估算）');
      // 自定义渠道未知占位模型：上下文段附「（估算）」，无「支持图片」
      expect(screen).toContain('128K 上下文（估算） · 支持思考 · relay.example.test');
      // 非自定义渠道视觉模型同律显示「支持图片」，无「（估算）」、无 host
      expect(screen).toContain('200K 上下文 · 支持思考 · 支持图片');
      expect(screen).not.toContain('200K 上下文（估算）');
      io.send('q');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      unregisterCustomProviderDef('desc-gw');
    }
  });

  it('当前模型恒在列（● 锚不丢——provider 未就绪也保留该条）', async () => {
    const { entry, io } = await rigFilteredEntry(rigDir('entry-mf-b-'), rigDir('entry-ws-mf-b-'), 'faux-orphan/x1');
    await until(() => io.output.includes('工作区写 · '));
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('3 个模型')); // m1+m2+恒在列 x1（修前红位：4 个）
    const screen = stripAnsi(io.output);
    expect(screen).toContain('faux-orphan/x1'); // 当前条目在场（误切可回）
    expect(screen).not.toContain('faux-orphan/x2'); // 同渠道其余条目仍缺席
    expect(screen).toContain('faux-key3/m1');
    io.send('q');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('模型循环同过滤宇宙（R55 让位后经自绑 f9 触发；修前红：循环跳入未配置渠道 x2）', async () => {
    const dataDir = rigDir('entry-mf-c-');
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ keybindings: { 'global.model-cycle': 'f9' } }));
    const { entry, io } = await rigFilteredEntry(dataDir, rigDir('entry-ws-mf-c-'), 'faux-orphan/x1');
    await until(() => io.output.includes('工作区写 · '));
    io.send('\x1b[20~'); // 自绑 f9——当前 x1 不在过滤集 → 恒在列追加位 → 下一档 = 过滤集首位 m1
    await until(() => io.output.includes('模型已切换：faux-key3/m1'));
    io.send('\x1b[20~'); // 再循环——m1 → m2（过滤集内前进）
    await until(() => io.output.includes('模型已切换：faux-key3/m2'));
    const screen = stripAnsi(io.output);
    expect(screen).not.toContain('模型已切换：faux-orphan/x2'); // 循环宇宙不含未配置条目（修前红位）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('空集兜底：零就绪渠道面板照开（仅当前模型一条 + 头部指路句在场）', async () => {
    const { entry, io } = await rigFilteredEntry(
      rigDir('entry-mf-d-'),
      rigDir('entry-ws-mf-d-'),
      'faux-key3/m1',
      false,
    );
    await until(() => io.output.includes('工作区写 · '));
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型') && stripAnsi(io.output).includes('1 个模型')); // 仅当前模型（修前红位：4 个）
    const screen = stripAnsi(io.output);
    expect(screen).toContain('仅显示已配置渠道的模型——/setup 添加渠道'); // 头部指路（ux-4 钦定词面）
    expect(screen).toContain('faux-key3/m1');
    expect(screen).not.toContain('faux-key3/m2'); // 未就绪渠道自身条目也缺席
    io.send('q');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/status 计数三处一句：可用 N 档 = 过滤后计数（修前红：全集 4 个）', async () => {
    const { entry, io } = await rigFilteredEntry(rigDir('entry-mf-e-'), rigDir('entry-ws-mf-e-'), 'faux-key3/m1');
    await until(() => io.output.includes('工作区写 · '));
    io.send('/status\r');
    await until(() => stripAnsi(io.output).includes('可用 2 档')); // 修前红位：「全集 4 个」
    const screen = stripAnsi(io.output);
    expect(screen).not.toContain('全集'); // 旧词面退役
    io.send('q');
    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

describe('--no-plugins 自救链入口腿（E14——坏插件现场锁死 → 安全模式起得来）', () => {
  /**
   * 坏插件现场速记：启用清单 yaml 坏形（fail-loud 拒启——装载读侧唯一
   * 「锁死启动」形；行级隔离形〔清单坏/入口抛错〕不拦启动不属本链）。与
   * assembly.test「启用清单损坏」/ serve-entry.test「坏形清单 fail-loud 退 1」
   * 同款最轻构造——单文件一笔，覆盖前各层已有、入口层缺（E14 补口）。
   */
  function rigCorruptEnabledYaml(): string {
    const dataDir = rigDir('entry-rescue-data-');
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins: [ Oops'); // yaml 坏形
    return dataDir;
  }

  it('对照组（不带 flag）：坏插件现场锁死启动——退 1 + stderr 可见回执（修复指引）+ TUI 屏零输出', async () => {
    const io = new FakeTerminalIO();
    // stderr 收窄观察位（core-plugins.test console.error spy 同法——只截文本
    // 不改语义面；恢复恒走 finally）。回执是宿主 fail-loud 文案非 AI 生成文本，
    // 断言锚「启动失败」档前缀与现场文件名（结构标记非逐字全文）
    let stderrText = '';
    const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: Uint8Array | string) => {
      stderrText += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    });
    try {
      const faux = fauxProvider({ provider: 'faux-lock', models: [{ id: 'm1' }] });
      const code = await runTuiEntry({
        flags: { noPlugins: false, debug: false },
        io,
        cwd: rigDir('entry-rescue-ws-lock-'),
        version: 'test',
        dataDir: rigCorruptEnabledYaml(),
        providers: [faux.provider],
        model: 'faux-lock/m1',
        env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      });
      expect(code).toBe(1); // 锁死：非零退出——正常起跑被装载读侧拦死
      expect(stderrText).toContain('启动失败'); // 可见回执（用户可自修档呈报）
      expect(stderrText).toContain('enabled.yaml'); // 修复指引指向现场文件
      // TUI 屏从未起（backend.start 未达——锁死证据）：批D 起动面后输出 =
      // 纯文本动画行恰集（头行 + 已完成阶段行——失败路部分阶段留存语义），
      // 屏本体（raw 窗首帧 CSI 面）零字节
      expect(io.output).toBe('berry-agent vtest\n✓ 运行时\n✓ 会话栈\n');
    } finally {
      errSpy.mockRestore();
    }
  });

  it('自救腿（--no-plugins）：同一坏现场起得来——插件零装载（披露段 0/0/0）+ 会话全链照跑 + 现场文件不被触碰', async () => {
    const dataDir = rigCorruptEnabledYaml(); // 与对照组同一坏现场（自救起点）
    const faux = fauxProvider({ provider: 'faux-rescue', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf(), () => messageOf()]);
    const io = new FakeTerminalIO();
    // 运行时捕获（入口注入面 onRuntime——披露段计数的读取位）
    let runtimeRef: HostRuntime | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: true, debug: false }, // 安全模式：装载面整跳（读侧之前短路——坏清单不再拦）
      io,
      cwd: rigDir('entry-rescue-ws-live-'),
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-rescue/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_RESCUE_API_KEY: 'k' },
      onRuntime: (rt) => void (runtimeRef = rt),
    });
    // 起得来：装配序全通（含装载段旁路）——输入管线挂接即屏已起；与入口终态
    // 竞速（旁路缺失形 = 入口先退 1，此处即快速红——不靠挂钟超时兜底）
    await Promise.race([
      io.ready(),
      entry.then((code) => {
        throw new Error(`自救失败：入口先终态（退出码 ${code}）——TUI 屏未起`);
      }),
    ]);
    // 插件零装载的入口级证据：披露段插件计数行（04 §environment 钉形「插件 N
    // 个（启用 M · 失败 F）」）——core: 与用户行都不装（io.ready 已过 = boot
    // 完成点，计数匣为终值非初值）
    expect(runtimeRef).toBeDefined();
    expect(runtimeRef!.disclosure()).toContain('- 插件: 0 个（启用 0 · 失败 0）');
    // 会话/入口正常起跑：提交流转全链照跑（零插件形态对话本体不受累）
    io.send('自救探针\r');
    await until(() => faux.state.callCount >= 1); // 全链达模型
    await until(() => io.output.includes('ok')); // 应答上屏
    io.send('\x04');
    expect(await entry).toBe(0);
    // 自救 = 旁路不修盘：坏现场原样保留（用户退出安全模式后自行修复——本腿
    // 不代写用户配置）
    expect(readFileSync(join(dataDir, 'enabled.yaml'), 'utf8')).toBe('plugins: [ Oops');
  });
});

describe('启动版本检查腿接线（07 §8.5 第 6 条——2026-09-19 启动版本检查批）', () => {
  /** 接线测试速记（注入桩替换整腿——零网络零 spawn；faux provider + 假终端） */
  async function rigUpdateEntry(
    dataDir: string,
    startupUpdateCheck: Parameters<typeof runTuiEntry>[0]['startupUpdateCheck'],
    manualUpdateCheck?: Parameters<typeof runTuiEntry>[0]['manualUpdateCheck'],
    version = 'test', // 判序腿要 semver 形版本时覆写（'test' 非 semver → 恒「已是最新」支）
  ) {
    const faux = fauxProvider({ provider: 'faux-upd', models: [{ id: 'm1' }] });
    // 应答余量（53 轮件 C durable 主腿 it 发消息建非空日志——既有 it 不发消息
    // 队列闲置零扰动）
    faux.setResponses([() => messageOf(), () => messageOf()]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: rigDir('entry-upd-ws-'),
      version,
      dataDir,
      providers: [faux.provider],
      model: 'faux-upd/m1',
      env: { FAUX_UPD_API_KEY: 'k' }, // 注桩腿不读 env——关断键不设；FAUX_UPD_API_KEY 满足 R60 凭证预检
      startupUpdateCheck,
      // 注入面缺省即真腿（?? 语义）——未注桩时不得传 undefined 键（显式
      // undefined 同缺席，但条件展开零键更诚实：读 options 即知桩形）
      ...(manualUpdateCheck !== undefined ? { manualUpdateCheck } : {}),
    });
    await io.ready();
    return { entry, io };
  }

  it('有新版且未提示过 → notify 一行 + notifiedVersion 落账（去重基线）', async () => {
    const dataDir = rigDir('entry-upd-data-');
    const { entry, io } = await rigUpdateEntry(dataDir, async () => ({
      kind: 'checked' as const,
      latest: '9.9.9',
      hasUpdate: true,
      alreadyNotified: false,
    }));
    await until(() => io.output.includes('新版本 9.9.9 可用——/update 查看详情'));
    // 提示形完整句锁（§8.5 第 6 条）：notify 一行含指路与升级动作——
    // 用户不看 /update 也知道下一步
    expect(io.output).toContain('退出后执行 berry update');
    io.send('\x04');
    expect(await entry).toBe(0);
    // 落账走真实 fs 面（temp dataDir）：notifiedVersion = 提示过的那版
    const state = JSON.parse(readFileSync(join(dataDir, 'update-check.json'), 'utf8')) as {
      notifiedVersion?: string;
    };
    expect(state.notifiedVersion).toBe('9.9.9');
  });

  it('该版已提示过（alreadyNotified）→ 零提示（按版本去重律）', async () => {
    let decided = false;
    const { entry, io } = await rigUpdateEntry(rigDir('entry-upd-dup-'), async () => {
      decided = true;
      return { kind: 'checked' as const, latest: '9.9.9', hasUpdate: true, alreadyNotified: true };
    });
    await until(() => decided); // 决策已出（notify 分支微任务随之冲完）
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(io.output).not.toContain('新版本');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('网络失败 → 零提示零噪音（失败静默律——决策不消费即无 notify 无落账）', async () => {
    let decided = false;
    const dataDir = rigDir('entry-upd-fail-');
    const { entry, io } = await rigUpdateEntry(dataDir, async () => {
      decided = true;
      return { kind: 'failed' as const, message: 'offline' };
    });
    await until(() => decided);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(io.output).not.toContain('新版本');
    io.send('\x04');
    expect(await entry).toBe(0);
    // 失败不落账（update-check.json 缺席——下次启动照查不被钉窗）
    expect(existsSync(join(dataDir, 'update-check.json'))).toBe(false);
  });

  it('/update 薄壳：检查回执 + registryFallback 注记在场（回退官方源不静默吞——CLI 腿同句单源）', async () => {
    const dataDir = rigDir('entry-upgrade-fb-');
    const { entry, io } = await rigUpdateEntry(
      dataDir,
      async () => ({ kind: 'skipped' as const, reason: 'env-off' as const }),
      async () => ({ kind: 'ok' as const, latest: '9.9.9', registryFallback: true }),
      '0.1.0', // semver 版本——判序走「新版本」支（指引文案同锁）
    );
    io.send('/update\r');
    await until(() => io.output.includes('新版本 9.9.9'));
    expect(io.output).toContain('退出后执行 berry update'); // 指引支文案
    // 回退官方源注记跟着回执走（注记单源在 upgrade.ts 常量——两腿同源律呈报位）
    await until(() => io.output.includes('回退官方源'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/update 薄壳：已是最新如实说 + fallback 缺席零注记（两向锁）', async () => {
    const dataDir = rigDir('entry-upgrade-ok-');
    const { entry, io } = await rigUpdateEntry(
      dataDir,
      async () => ({ kind: 'skipped' as const, reason: 'env-off' as const }),
      async () => ({ kind: 'ok' as const, latest: '0.1.0', registryFallback: false }),
    );
    io.send('/update\r');
    await until(() => io.output.includes('已是最新'));
    expect(io.output).toContain('远端 latest 0.1.0');
    expect(io.output).not.toContain('回退官方源'); // fallback 缺席不虚报注记
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/update 薄壳：latest 非 semver 形诚实拒——白名单门先于判序不落「已是最新」诚实谎（第十一役 D——修前红：坏串直达判序 cmp null 落已是最新支）', async () => {
    const dataDir = rigDir('entry-upgrade-bad-');
    const { entry, io } = await rigUpdateEntry(
      dataDir,
      async () => ({ kind: 'skipped' as const, reason: 'env-off' as const }),
      async () => ({ kind: 'ok' as const, latest: 'v99.0.0-beta+meta', registryFallback: false }),
    );
    io.send('/update\r');
    // 诚实拒支：非 semver latest 是坏应答不是「无更新」——修前 cmp null 落
    // else 支报「已是最新」（诚实谎——与启动腿 upgrade.ts TARGET_RE 白名单
    // 门同律：白名单先于判序，非 semver latest「已是最新」判据不成立）
    await until(() => io.output.includes('版本检查失败'));
    expect(io.output).toContain('格式不对');
    expect(io.output).not.toContain('已是最新');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/update 检查腿 reject：错误码随回执直呈（foldErrorText 单源——修前红：String(err) 形落 Error: 前缀丢码）', async () => {
    const { entry, io } = await rigUpdateEntry(
      rigDir('entry-upd-code-'),
      async () => ({ kind: 'skipped' as const, reason: 'env-off' as const }),
      // 检查腿炸（probe reject 形）：BaseError 折 `code：message`——修前
      // String(err) 只得 'Error: 检查腿炸了'（BaseError 无 toString 覆写，码丢失）
      () => Promise.reject(new BaseError('SDK_TRANSPORT', '检查腿炸了')),
    );
    io.send('/update\r');
    await until(() => io.output.includes('版本检查异常：SDK_TRANSPORT：检查腿炸了'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // —— 挖掘 53 轮件 C：提示形双动作 durable 化（§8.5 第 6 条改述）——
  /** 决策桩类型（启动腿 hasUpdate 支三键形——手动 resolve 控时序） */
  type UpdateDecision = { kind: 'checked'; latest: string; hasUpdate: boolean; alreadyNotified: boolean };

  it('durable 主腿（53 轮件 C）：聚焦会话日志非空 → session/notice 落史 + 直播腿块 + notifiedVersion 落账（次序倒置——append 后才 record）', async () => {
    const dataDir = rigDir('entry-upd-durable-');
    let decide: (d: UpdateDecision) => void = () => {};
    const gate = new Promise<UpdateDecision>((resolve) => {
      decide = resolve;
    });
    const { entry, io } = await rigUpdateEntry(dataDir, () => gate);
    // 先建非空日志（一条对话——空会话降级判据不触发）
    io.send('探针\r');
    await until(() => io.output.includes('ok'));
    // 决策到达：durable 落账 + 直播腿块（头符 • 瞬时 notify 形同符——块路
    // 经 transcript 渲染入帧）
    decide({ kind: 'checked', latest: '9.9.9', hasUpdate: true, alreadyNotified: false });
    await until(() => io.output.includes('新版本 9.9.9 可用——/update 查看详情'));
    io.send('\x04');
    expect(await entry).toBe(0);
    // durable 实证（probe 读库）：session/notice 事件在史（level info + 全句文案）
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const [row] = probe.store.listSessions({ limit: 10 });
    expect(row).toBeDefined();
    const events = [...probe.loadSession(row!.id).log.events()];
    const notice = events.find((e) => e.type === 'session/notice');
    expect(notice).toBeDefined();
    expect((notice!.data as { level?: string }).level).toBe('info');
    expect((notice!.data as { text?: string }).text).toContain('退出后执行 berry update');
    await probe.close();
    // 去重基线照落（次序倒置——append 成功后 record）
    const state = JSON.parse(readFileSync(join(dataDir, 'update-check.json'), 'utf8')) as {
      notifiedVersion?: string;
    };
    expect(state.notifiedVersion).toBe('9.9.9');
  });

  it('空会话降级（53 轮件 C）：启动即提示（日志零事件）→ 瞬时 notify 维持不落史（无 session/notice 事件）+ record 照落', async () => {
    const dataDir = rigDir('entry-upd-empty-');
    const { entry, io } = await rigUpdateEntry(dataDir, async () => ({
      kind: 'checked' as const,
      latest: '9.9.9',
      hasUpdate: true,
      alreadyNotified: false,
    }));
    await until(() => io.output.includes('新版本 9.9.9 可用——/update 查看详情'));
    io.send('\x04');
    expect(await entry).toBe(0);
    // 零事件会话不落首事件（无标题空会话行 + 续接抢占防线）——瞬时形
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const rows = probe.store.listSessions({ limit: 10 });
    for (const row of rows) {
      const events = [...probe.loadSession(row.id).log.events()];
      expect(events.some((e) => e.type === 'session/notice')).toBe(false); // 不落史
    }
    await probe.close();
    // record 照落（去重不因降级失效）
    const state = JSON.parse(readFileSync(join(dataDir, 'update-check.json'), 'utf8')) as {
      notifiedVersion?: string;
    };
    expect(state.notifiedVersion).toBe('9.9.9');
  });

  it('quit 后守卫（53 轮件 C）：决策晚于主循环收口到达 → 整腿跳过（零提示零落账——会话收口后提示无处落）', async () => {
    const dataDir = rigDir('entry-upd-quit-');
    let decide: (d: UpdateDecision) => void = () => {};
    const gate = new Promise<UpdateDecision>((resolve) => {
      decide = resolve;
    });
    const { entry, io } = await rigUpdateEntry(dataDir, () => gate);
    io.send('\x04'); // 先退（决策未到——quitReached 置位）
    expect(await entry).toBe(0);
    decide({ kind: 'checked', latest: '9.9.9', hasUpdate: true, alreadyNotified: false });
    await new Promise((resolve) => setTimeout(resolve, 30)); // 微任务冲完（then 腿跑毕）
    expect(io.output).not.toContain('新版本'); // 零提示
    expect(existsSync(join(dataDir, 'update-check.json'))).toBe(false); // 零落账（下版重报诚实）
  });
});

describe('启动引导面板（ob-2——07 §4.1 呈现面件 11 双层制第一层）', () => {
  it('unconfigured：面板行落屏（provider 点名 + --model-provider 指路）+ s 跳过后主屏照常起', async () => {
    const dataDir = rigDir('tui-onboard-skip-data-');
    const ws = rigDir('tui-onboard-skip-ws-');
    const keys = ['s'];
    const { entry, io } = await rigEntry(dataDir, ws, {
      // 显式清空凭证 env（rigEntry 缺省就绪以配合 R60 预检）
      env: { FAUX_ENTRY_API_KEY: undefined },
      // 注入键源 = 面板测试形（产线真身 = io raw 窗一键——注入面先例族）
      onboardingKey: async () => keys.shift() ?? 'q',
    });
    expect(io.output).toContain('还没有可用的 API key'); // cooked 窗面板行（R192 中性状态行）
    expect(io.output).toContain('--model-provider faux-entry'); // ob-1 录入位指路（provider 点名）
    io.send('\x04'); // ctrl+d 空框退出
    expect(await entry).toBe(0);
  });

  it('q 决策：不起 TUI 干净退 0（主屏零武装——无进屏字节；不经 rigEntry 因 io.ready 永不resolve）', async () => {
    const dataDir = rigDir('tui-onboard-quit-data-');
    const ws = rigDir('tui-onboard-quit-ws-');
    const faux = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-entry/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      onboardingKey: async () => 'q',
    });
    expect(await entry).toBe(0); // 面板 q 直接收口（backend 未起）
    expect(io.output).not.toContain('\x1b[?2004h'); // bracketed paste 进屏字节缺席 = 未起屏证
    expect(io.output).toContain('还没有可用的 API key'); // 面板行仍落屏（先写后读；R192 状态行）
  });

  // 39 池 P4 真装配锁：引导面帧动画段经 tui-entry 铸门注入（动效门缺省开）——
  // wait 行首帧真落 io（帧字素 = boot 帧表 orbit 族首帧单源；测试跨模块深面
  // import 走 harness 豁免律），决策收口闭合换行。
  it('帧动画段真装配：wait 行首帧落屏（orbit 族单源）+ \\r 整行重写位 + 决策收口闭合换行', async () => {
    const dataDir = rigDir('tui-onboard-frame-data-');
    const ws = rigDir('tui-onboard-frame-ws-');
    const faux = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-entry/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
      onboardingKey: async () => 'q',
    });
    expect(await entry).toBe(0);
    // 真装配锁：段注入在场（缺席 = 无 wait 行——单测假注入掩盖装配缺口的反律）
    expect(io.output).toContain(`\r${BOOT_FRAME_FAMILIES.orbit[0]} 等待选择…`);
    // 收口闭合：wait 行尾随换行（后续写出起于新行——离开引导面零悬行）
    expect(io.output).toContain(`${BOOT_FRAME_FAMILIES.orbit[0]} 等待选择…\n`);
  });

  // R192 欢迎头门控真装配锁：几何经 io.size() 注入面板——≥ 41 行 × 64 列呈 logo
  // 字形三行；小窗（夹具缺省 100×24）省略 logo 只留欢迎句（修前红：无欢迎句）
  it('R192 欢迎头：大窗（45 行）logo 字形三行 + 欢迎句落屏；小窗（24 行）只留欢迎句；选项块 hintLine 单行', async () => {
    const run = async (rows: number): Promise<string> => {
      const dataDir = rigDir(`tui-onboard-logo-${rows}-data-`);
      const faux = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
      const io = new FakeTerminalIO();
      io.rows = rows;
      const entry = runTuiEntry({
        flags: { noPlugins: false, debug: false },
        io,
        cwd: rigDir(`tui-onboard-logo-${rows}-ws-`),
        version: 'test',
        dataDir,
        providers: [faux.provider],
        model: 'faux-entry/m1',
        env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
        onboardingKey: async () => 'q',
      });
      expect(await entry).toBe(0); // q 干净退 0（不起屏）
      return io.output;
    };
    const roomy = await run(45);
    expect(roomy).toContain('   _\n  (_)\n berry-agent\n'); // logo 字形三行同源常量
    expect(roomy).toContain('欢迎使用 berry-agent，命令行编码 Agent');
    expect(roomy.indexOf(' berry-agent\n')).toBeLessThan(roomy.indexOf('欢迎使用')); // logo 居欢迎句之前
    expect(roomy).toContain('enter 进入 /setup 配置向导 · s 跳过进主屏 · q 退出'); // 选项块单行
    expect(roomy).not.toContain('[enter]');
    const small = await run(24);
    expect(small).not.toContain('   _\n'); // 小窗 logo 省略
    expect(small).toContain('欢迎使用 berry-agent，命令行编码 Agent'); // 欢迎句恒在
    expect(small).toContain('enter 进入 /setup 配置向导 · s 跳过进主屏 · q 退出');
  });

  it('ready 态（env 键在场）：面板缺席直进主屏（键源零调用）', async () => {
    const dataDir = rigDir('tui-onboard-ready-data-');
    const ws = rigDir('tui-onboard-ready-ws-');
    let keyCalled = false;
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' }, // 供血判据 env 位就绪（faux-entry 一般律键名）
      onboardingKey: async () => {
        keyCalled = true;
        return 'q';
      },
    });
    await io.ready(); // 主屏照常起（ready 态面板整段缺席）
    expect(io.output).not.toContain('模型凭证未配置');
    expect(keyCalled).toBe(false); // 键源零调用 = 面板零进入
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // #12（major——07 §8.4 豁免同步）：自定义渠道 unconfigured 时引导面板不得呈
  // 「export <ID>_API_KEY=」例键——env 永不生效（绑定行唯一供血），指路即误导
  it('#12 自定义渠道引导面板免呈 env 例键：绑定行途径独呈（修前红：MY_GW_API_KEY 例键行在场）', async () => {
    const dataDir = rigDir('tui-onboard-custom-data-');
    const ws = rigDir('tui-onboard-custom-ws-');
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['m1'] },
        },
      }),
    );
    const keys = ['s'];
    const { entry, io } = await rigEntry(dataDir, ws, {
      model: 'my-gw/m1', // 当前模型停自定义渠道（豁免集在场：env 判据不合成 + 绑定行无 → unconfigured）
      onboardingKey: async () => keys.shift() ?? 'q',
    });
    expect(io.output).toContain('还没有可用的 API key'); // 面板行（unconfigured 检测腿命中；R192 状态行）
    expect(io.output).toContain('渠道 my-gw'); // 供血目标点名
    // 修前红：env 例键行在场（providerApiKeyEnvNames 无条件合成 MY_GW_API_KEY
    // ——该指路对自定义渠道永不生效）
    expect(io.output).not.toContain('MY_GW_API_KEY');
    // envExample 缺席序号重排：途径首条（「1.」位）= 凭证表绑定行（唯一有效途径）
    expect(io.output).toContain('1. 保存 API key 给该渠道用');
    io.send('\x04'); // ctrl+d 空框退出
    expect(await entry).toBe(0);
  });
});

describe('readSingleKeyFromIo lone-ESC 判定窗（产线单键读真身——SSH 高延迟/tmux 拆片防线）', () => {
  it('分片转义序列（\\x1b 与 [A 两 chunk 相邻到达）→ unknown 归一不冒充 esc（修前红：首片即决回 escape 即踢出面板）', async () => {
    const io = new FakeTerminalIO();
    const read = readSingleKeyFromIo(io);
    io.send('\x1b');
    // 首片决议微任务冲完 + 续片窗订阅落位（真实传输两 data 事件本就异拍——
    // 微任务间隔是物理保守形）
    await tick();
    io.send('[A'); // 窗内续片（30ms 判定窗内到达——方向键上 \x1b[A 拆片形）
    expect(await read).toBe('unknown'); // 面板对 unknown 忽略继续等下一键——不退出
    expect(io.isRaw()).toBe(false); // 读毕复先后验 raw 态（面板期恒 cooked 还）
  });

  it('真单发 \\x1b：窗尽无续 → escape（面板退出键照常）', async () => {
    const io = new FakeTerminalIO();
    const read = readSingleKeyFromIo(io);
    io.send('\x1b');
    await new Promise((resolve) => setTimeout(resolve, 60)); // 窗尽（30ms 判定窗 + 余量）
    expect(await read).toBe('escape');
    expect(io.isRaw()).toBe(false);
  });

  it('非 ESC 键零等待直归一（判定窗只对恰单字符 \\x1b 的 chunk 开）', async () => {
    const io = new FakeTerminalIO();
    const read = readSingleKeyFromIo(io);
    io.send('q');
    expect(await read).toBe('q');
    expect(io.isRaw()).toBe(false);
  });
});

describe('零事件会话锚活体镜像（三消费位——@ 补全 / /rewind 尾参 / /new；03 §10.7「锚不能走库读」律）', () => {
  it('/rewind 尾参补全锚 = 活体镜像非启动根（修前红：零事件会话无库行 → 库读回退启动根 A 与活体锚 B 分叉、manifest 滤空）', async () => {
    const dataDir = rigDir('entry-anchor-data-');
    const wsA = rigDir('entry-anchor-wsA-'); // 启动根 A
    const wsB = rigDir('entry-anchor-wsB-'); // 活体锚 B（与 A 分叉）
    // 预置回退点 manifest：workspaceRoot = canonical(B)——/rewind list 与
    // checkpoint gate 的判据真源 = manager 活体镜像（assembly contextOf）
    mkdirSync(join(dataDir, 'data', 'checkpoint', 'manifests'), { recursive: true });
    writeFileSync(
      join(dataDir, 'data', 'checkpoint', 'manifests', 'cp-anchor-1.json'),
      JSON.stringify({
        id: 'cp-anchor-1',
        sessionId: 'seed-session',
        boundarySeq: 0,
        workspaceRoot: canonicalWorkspaceRoot(wsB),
        capturedAt: Date.now(),
        trigger: 'mutation',
        files: [],
      }),
    );
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, wsA, { onStack: (stack) => stacks.push(stack) });
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    // 建零事件会话（活体锚 B——manager.create 零 I/O、行随首事件落库故无
    // 库行）并注册切焦（/new 同路：registerSession → focus）
    const stack = stacks[0]!;
    const created = stack.manager.create({ workspaceRoot: wsB });
    stack.channels.registerSession(created.sessionId);
    await stack.channels.focus(created.sessionId);
    // /rewind restore 尾参位补全：锚须取活体镜像 B（判据真源同 /rewind list）
    // ——修前库读位行缺席回退启动根 A，manifest 滤空弹层永不现
    const before = io.output.length;
    io.send('/rewind restore c');
    await until(() => io.output.slice(before).includes('cp-ancho')); // 短形 label（8 位截形）
    io.send('\x15'); // ctrl+u 清框（弹层对带修饰键穿透——避 escape 并包歧义）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/status 面板工作区根 = 活体镜像非库读回退（第四消费位收编；修前红：零事件会话无库行 → cwdLabel 回退启动根 A，footer 却走活体根 B——同会话两面分叉）', async () => {
    const dataDir = rigDir('entry-status-anchor-data-');
    const wsA = rigDir('entry-status-anchor-wsA-'); // 启动根 A
    const wsB = rigDir('entry-status-anchor-wsB-'); // 活体锚 B（与 A 分叉）
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, wsA, { onStack: (stack) => stacks.push(stack) });
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    // 建零事件会话（活体锚 B——manager.create 零 I/O、行随首事件落库故无
    // 库行）并注册切焦（/new 同路：registerSession → focus）
    const stack = stacks[0]!;
    const created = stack.manager.create({ workspaceRoot: wsB });
    stack.channels.registerSession(created.sessionId);
    await stack.channels.focus(created.sessionId);
    // /status 副屏工作区行：单源 focusedWorkspaceRoot()（活体镜像优先）——修前
    // 红：库读位行缺席回退启动根 A，与 footer（活体根 B）同会话两面分叉
    const before = io.output.length;
    io.send('/status\r');
    await until(() => io.output.slice(before).includes('◉ 状态汇总')); // 副屏开屏
    const panel = stripAnsi(io.output.slice(before)); // 切片 = 副屏帧（footer 主屏帧不混入）
    expect(panel).toMatch(/工作区:\s+\S+/); // 行在场（值列非空）——R87 排版 `工作区:   值`
    // R87 起工作区行呈全路径且不截断（长路径按词折多视觉行——pty 帧内行间无分隔符，
    // 故按目录名前缀匹配：tmpdir 家外路径不 ~ 相对化）
    expect(panel).toMatch(new RegExp(`entry-status-anchor-wsB-`)); // 活体根 B——修前红：此位呈 A 短名
    expect(panel).not.toMatch(new RegExp(`entry-status-anchor-wsA-`)); // 修前双证：回退根 A 亦在场
    io.send('q'); // q text 轨收副屏
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // —— /status 取数改会话现值（2026-12-05 YOLO 线 Stage 0——07 篇 L293 本日批注 ③）：
  // 权限行档位半边与模型行括号段思考级别改读聚焦会话 fold 现值 ?? 栈基线（与
  // footer 行 1 取数同源）。修前两处取 stack.sandboxMode / stack.thinkingLevel 两
  // boot 值（conversation-stack 两 getter 自注「只回 boot，不是执法面」）——同屏
  // footer 显 YOLO 而 /status 显「工作区写（ask）」即用户真机所报。
  // 2026-12-07 YOLO 模式对 Stage 2b-② 随行为翻：经 R03 确认进 danger 即成对写 on-request（07 L322 本日批注 ②）
  // ——权限行策略半边 = 会话 fold 现值 = 配对目标（修前「无沙箱（ask）」）；期望按单源常量拼
  it('/status 取数改会话现值：切 YOLO 后权限行显「无沙箱（配对目标策略）」（修前红：工作区写（ask））+ 切思考级别后模型行括号段随会话现值（修前红：boot 值缺席不出思考位）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-status-live-data-'), rigDir('entry-status-live-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    // 切 YOLO：shift+tab 循环至 danger（workspace-write → danger）+ R03 确认
    io.send('\x1b[Z');
    await until(() => stripAnsi(io.output).includes('启用无沙箱模式？'));
    io.send('\x1b[B');
    io.send('\r');
    await until(() => stripAnsi(io.output).includes(sandboxModeReceipt('danger')));
    // 切思考级别：/thinking 副屏 End → 尾档 max + Enter 选定
    io.send('/thinking\r');
    await until(() => stripAnsi(io.output).includes('7 级'));
    io.send('\x1b[4~');
    io.send('\r');
    await until(() => io.output.includes(thinkingLevelReceipt('max')));
    const before = io.output.length;
    io.send('/status\r');
    await until(() => io.output.slice(before).includes('◉ 状态汇总')); // 副屏开屏
    const panel = stripAnsi(io.output.slice(before)); // 切片 = 副屏帧
    // 权限行两轴半边 = 会话 fold 现值（07 L293 本日批注 ④ 行值定形「原词 + 策略原值」——不显 YOLO 换词）
    expect(panel).toContain(`无沙箱（${MODE_PAIR_APPROVAL_POLICY}）`);
    expect(panel).not.toContain('无沙箱（ask）'); // 模式对修前红锚：R03 确认只切沙箱轴、策略仍 boot ask
    expect(panel).not.toContain('工作区写（ask）'); // 修前红锚：boot 档位词
    // 模型行括号段思考级别 = 会话 fold 现值（R87 ①「当前思考级别」= 会话生效级别；
    // 短词表单源 THINKING_LEVEL_SHORT[max] 英文等级词「Max」）
    expect(panel).toContain('（可用 1 档 · 思考 Max）');
    expect(panel).not.toContain('（可用 1 档）'); // 修前红锚：boot 值缺席不出思考位
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/status 读失败落点 = 命令腿通用「命令异常：」回执（05 §1.1 呈现位读失败降级——不炸请求；修前红：/status 不读会话现值、坏词事件下照常开屏）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('entry-status-bad-data-'), rigDir('entry-status-bad-ws-'), {
      onStack: (stack) => stacks.push(stack),
    });
    await until(() => io.output.includes('工作区写 · '));
    // 直接落一条坏词档位事件（持久层坏行 / 异源写入形——fold 全量正扫即抛）
    const stack = stacks[0]!;
    const sid = stack.channels.focusedId!;
    stack.driverOf(sid)!.session.append('sandbox/mode', { mode: 'SUPER' });
    const before = io.output.length;
    io.send('/status\r');
    // 呈现位不炸请求：错误折面单源「命令异常：」+ 码直呈（后端 maybeHandleLocalCommand 兜底）
    await until(() => stripAnsi(io.output.slice(before)).includes('命令异常：SANDBOX_MODE_INVALID'));
    expect(stripAnsi(io.output.slice(before))).not.toContain('◉ 状态汇总'); // 坏词期不开屏（不虚报档位）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // 保形收编词法锁（D1）：openStatusPanel 作用域 getSessionRow **不得供工作区根**——防
  // 后续改版把库读腿悄悄搬回（活体镜像单源 = 三级判据唯一真源）。R87 起会话题／派生自
  // 两行合法读 sessions 行（title/origin/parentId——与工作区根无关），锁面收窄为
  // 「零 workspaceRoot 读」
  it('/status 工作区根单源词法锁：openStatusPanel 作用域库读零供工作区根 + focusedWorkspaceRoot 单点收编', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    const start = source.indexOf('const openStatusPanel');
    const end = source.indexOf('const openDebugPanel');
    expect(start).toBeGreaterThan(-1); // 切片锚在位（函数改名/搬位即红——锁面自检）
    const body = source.slice(start, end);
    expect(body.split('workspaceRoot').length - 1).toBeLessThanOrEqual(body.split('focusedWorkspaceRoot').length - 1); // 库读腿零供工作区根（workspaceRoot 字样只出现在 focusedWorkspaceRoot）
    expect(body.split('focusedWorkspaceRoot()').length - 1).toBe(1); // 单源收编恰一点
  });

  it('/status 取数扩策略半边（2026-12-05 YOLO 线 Stage 1——07 L293 ③；修前红：策略半边取 boot 值）：/permissions --approval-policy=on-request 后 /status 权限行显「工作区写（on-request）」', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-status-pol-data-'), rigDir('entry-status-pol-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    io.send('/permissions --approval-policy=on-request\r');
    await until(() => stripAnsi(io.output).includes('审批策略：on-request（即刻生效于后续工具调用）'));
    const before = io.output.length;
    io.send('/status\r');
    await until(() => io.output.slice(before).includes('◉ 状态汇总'));
    const panel = stripAnsi(io.output.slice(before));
    expect(panel).toContain('工作区写（on-request）'); // 修前红：工作区写（ask）
    expect(panel).not.toContain('工作区写（ask）');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  /** 等值再选思考级别（refreshFooter 触发 footer 重读）→ 返回选定之后的整帧。选层收屏的主屏重绘先重发
   *  **尚未重读**的缓存 footer（仍带原模式词），refreshFooter 随后补发缩位后的行——两帧发帧先后不稳（实测
   *  装配 A 刷新行在回执后、装配 B 在回执前），故不以回执作锚；回执照出后推进两拍取整帧，断言以
   *  「刷新帧 = 行 2〔含当前档原词〕紧跟行 1〔思考词〕、其后不接模式词」这一与顺序无关的形判别 */
  const reselectThinkingMax = async (io: FakeTerminalIO): Promise<string> => {
    const openMark = io.output.length;
    io.send('/thinking\r');
    await until(() => stripAnsi(io.output.slice(openMark)).includes('7 级'));
    const mark = io.output.length;
    io.send('\x1b[4~');
    io.send('\r');
    await until(() => io.output.slice(mark).includes(thinkingLevelReceipt('max')));
    await tick(); // 回执在两套装配里都晚于或同拍于刷新行——回执照出后推进两拍，刷新行必已到
    await tick();
    return stripAnsi(io.output.slice(mark));
  };
  // 2026-12-05 码面冷读五轮起坏词会话进不了 danger（进档前读拦闸——07 §4.1 L322 主控补充注〔增量轮〕①）：
  // 原「坏词后切 read-only、再经 R03 进 danger」取帧法不再可达，改「先合法进档、后坏词、等值再选触发重读」。
  // 判别力依赖刷新前的缓存行带原模式词——一次注入只保得住一个档，故两套装配各保一个断言面（断言面不变）
  it('footer 策略 fold 抛只缩模式词（05 §1.1 行主控补充注 ②——思考词与沙箱原词照取；修前红：不读策略 fold——模式词仍在）；档位 fold 抛维持既有整段缩位（零变锁）', async () => {
    // 装配 A：danger 档下坏词——danger 原词「无沙箱」与思考词照取、行 1 模式词「YOLO」缩位
    {
      const stacks: ConversationStack[] = [];
      const { entry, io } = await rigEntry(rigDir('entry-footer-pol-data-'), rigDir('entry-footer-pol-ws-'), {
        onStack: (stack) => void stacks.push(stack),
      });
      try {
        await until(() => io.output.includes('工作区写 · '));
        // 进 danger（shift+tab 循环 + R03 确认）+ 思考 max——footer 行 1「YOLO · Max」、行 2「无沙箱」
        io.send('\x1b[Z');
        await until(() => stripAnsi(io.output).includes('启用无沙箱模式？'));
        io.send('\x1b[B');
        io.send('\r');
        await until(() => io.output.includes('无沙箱 · '));
        io.send('/thinking\r');
        await until(() => stripAnsi(io.output).includes('7 级'));
        io.send('\x1b[4~');
        io.send('\r');
        await until(() => io.output.includes(thinkingLevelReceipt('max')));
        const stack = stacks[0]!;
        const sid = stack.channels.focusedId!;
        // 注入坏词策略事件（持久层坏行形）→ 等值再选 max 触发 footer 重读（修前红：不读策略 fold——行 1 仍出「YOLO」）
        stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
        const frame = await reselectThinkingMax(io);
        // 刷新帧（贴底设置面板收层不触发全屏 repaint，固定区行 1 在上、行 2 在下）：danger 原词与思考词照取、模式词已缩
        expect(frame).toContain('Max');
        expect(frame).toContain('无沙箱 · ? 快捷键');
        expect(frame).not.toContain('YOLO'); // 策略 fold 抛只缩模式词（修前红锚：刷新行仍出「YOLO」）
        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }
    // 装配 B：read-only 档下坏词——行 2 原词「只读」与思考词照取、行 1 模式词「计划」缩位；其后档位 fold 抛 → 整段缩位
    {
      const stacks: ConversationStack[] = [];
      const { entry, io } = await rigEntry(rigDir('entry-footer-pol2-data-'), rigDir('entry-footer-pol2-ws-'), {
        onStack: (stack) => void stacks.push(stack),
      });
      try {
        await until(() => io.output.includes('工作区写 · '));
        // 进 danger（R03 确认）+ 思考 max + 切 read-only——三步皆合法，缓存 footer 行 1「计划 · Max」、行 2「只读」
        io.send('\x1b[Z');
        await until(() => stripAnsi(io.output).includes('启用无沙箱模式？'));
        io.send('\x1b[B');
        io.send('\r');
        await until(() => io.output.includes('无沙箱 · '));
        io.send('/thinking\r');
        await until(() => stripAnsi(io.output).includes('7 级'));
        io.send('\x1b[4~');
        io.send('\r');
        await until(() => io.output.includes(thinkingLevelReceipt('max')));
        let mark = io.output.length;
        io.send('/permissions read-only\r');
        await until(() => io.output.slice(mark).includes('只读 · '));
        const stack = stacks[0]!;
        const sid = stack.channels.focusedId!;
        // 注入坏词策略事件（持久层坏行形）→ 等值再选 max 触发 footer 重读
        stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
        const frame = await reselectThinkingMax(io);
        // 刷新帧：行 2 原词「只读」与思考词照取、模式词「计划」已缩
        expect(frame).toContain('Max');
        expect(frame).toContain('只读 · ? 快捷键');
        expect(frame).not.toContain('计划'); // 修前红锚：策略 fold 抛须缩去模式词
        // 既有律零变：档位 fold 抛 → 整段缩位（模式词 / 思考词 / 沙箱原词全缩）——footer 重读由等值再选
        // 思考触发。2026-12-07 YOLO 模式对起本段改触发法：坏档位词会话下切档命令**不再落账**——
        // setSessionMode 现值读取先于任何 append（离开 danger 的判定须读 fold 现值）、坏词 fail-loud
        //（07 §4.1 L322 本日批注 ②）；修前 `/permissions read-only` 在坏档位词会话照常落账并回执
        //「沙箱模式：read-only（即刻生效…）」——该回执失实（会话档位读不出、工具全被拒）
        stack.driverOf(sid)!.session.append('sandbox/mode', { mode: 'ULTRA' });
        const modeEventsBefore = stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'sandbox/mode').length;
        mark = io.output.length;
        io.send('/permissions read-only\r');
        await until(() => squash(io.output.slice(mark)).includes(squash('沙箱模式读取失败：SANDBOX_MODE_INVALID')));
        await tick();
        const errored = squash(io.output.slice(mark));
        // 写位读失败形：error 级标（与 R03 闸判据位 / 循环处理器两处同文同级）、零新档位事件、无失实回执
        expect(errored).toContain(squash(`${notifySymbolOf('error')} 沙箱模式读取失败：SANDBOX_MODE_INVALID`));
        expect(errored).not.toContain(squash(sandboxModeReceipt('read-only')));
        expect(
          stack
            .driverOf(sid)!
            .session.events()
            .filter((event) => event.type === 'sandbox/mode'),
        ).toHaveLength(modeEventsBefore);
        const shrunkFrame = await reselectThinkingMax(io);
        expect(shrunkFrame).not.toContain('计划');
        expect(shrunkFrame).not.toContain('Max');
        expect(shrunkFrame).not.toContain('只读 ·');
        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }
  });
});

describe('TUI 入口四旗标透传装配根（R177 先行四枚——2026-12-05 YOLO 线 Stage 1：07 L490 / L807 本日批注）', () => {
  // 2026-12-07 全自动审批策略值批翻档（07 L490 / L807 本日批注——乙路码面冷读补遗）：YOLO 启动期显式达成形 = -s danger -a auto-approve（-s danger -a on-request 归「无沙箱」）
  it('【修前红】-s danger -a auto-approve -m <模型> 经 runTuiEntry 透传装配根两旋钮位与模型位；显式启动旗标不配对、不写会话事件、不弹 R03；来源标注随值同源', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('entry-tier-flags-data-'), rigDir('entry-tier-flags-ws-'), {
      model: undefined, // 清模型注入位——模型取 -m 旗标解析值
      flags: { noPlugins: false, debug: false, sandbox: 'danger', approval: 'auto-approve', model: 'faux-entry/m1' },
      onStack: (stack) => void stacks.push(stack),
    });
    await until(() => io.output.includes('无沙箱')); // footer 行 2 沙箱原词（boot 档 = -s danger）
    const stack = stacks[0]!;
    expect(stack.sandboxMode).toBe('danger'); // 修前红：runTuiEntry 不读旗标位——回落 workspace-write
    expect(stack.approvalPolicy).toBe('auto-approve'); // 修前红：回落代码常量 ask
    expect(stack.model).toBe('faux-entry/m1');
    // 显式启动旗标不配对、不写会话事件、不弹 R03（07 L322 R177 括注既有裁决——
    // 配对只在 R03 确认闸这一个入口；-s danger -a auto-approve 即 YOLO 的全自动启动期显式达成形）
    const sid = stack.channels.focusedId!;
    const tierEvents = stack
      .driverOf(sid)!
      .session.events()
      .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy');
    expect(tierEvents).toHaveLength(0);
    expect(stripAnsi(io.output)).not.toContain('启用无沙箱模式？');
    // 模式词按对取（07 L278 / L194 本日批注）：danger × auto-approve 的另一条无 R03 面板达成形——footer 行 1 与
    // 会话头卡权限行同显「YOLO」（footer「YOLO」不作已确认闸的凭证——07 L293 主控补充注 ②）
    expect(stripAnsi(io.output)).toContain('YOLO');
    expect(stripAnsi(io.output)).toContain('  权限：YOLO');
    // 来源标注随值同源（/approval status 来源词——与 run 入口 --preset 标注同形）
    const mark = io.output.length;
    io.send('/approval\r');
    await until(() => io.output.slice(mark).includes('sandbox 模式 = '));
    expect(stripAnsi(io.output.slice(mark))).toContain('sandbox 模式 = danger（来源：CLI --sandbox danger）');
    expect(stripAnsi(io.output.slice(mark))).toContain(
      '审批 policy = auto-approve（来源：CLI --approval auto-approve；',
    );
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('【修前红】模式词按对取——danger 单轴启动（-s danger，审批策略 ask）：footer 行 1 与会话头卡权限行显原词「无沙箱」、不显 YOLO（07 L278 本日批注：danger 配 on-request / ask / never → 行 1 显原词）', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-tier-danger-ask-data-'), rigDir('entry-tier-danger-ask-ws-'), {
      // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——danger × ask 显原词「无沙箱」（不依赖缺省）
      flags: { noPlugins: false, debug: false, sandbox: 'danger', approval: 'ask' },
    });
    await until(() => stripAnsi(io.output).includes('>_ berry-agent'));
    const screen = stripAnsi(io.output);
    expect(screen).toContain('  权限：无沙箱'); // 头卡权限行值词（原词——如实，不称 YOLO）
    expect(screen).not.toContain('权限：YOLO');
    // 修前红：行 1 模式词按档单轴取——danger 恒显 YOLO（而审批策略仍是 ask、每条命令照问）
    expect(screen).not.toContain('YOLO');
    expect(screen).toContain('无沙箱 · '); // 行 2 沙箱原词照取
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/approval 读会话现值的读失败落点 = 命令腿通用「命令异常：」回执（05 §1.1 行主控补充注 ②）：坏词策略事件下 /approval 不炸请求', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('entry-approval-bad-data-'), rigDir('entry-approval-bad-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes('工作区写 · '));
      const stack = stacks[0]!;
      stack
        .driverOf(stack.channels.focusedId!)!
        .session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const mark = io.output.length;
      io.send('/approval\r');
      // 呈现位不炸请求：命令腿通用兜底「命令异常：」+ 码的人读文直呈
      await until(() => squash(io.output.slice(mark)).includes('命令异常：'));
      expect(squash(io.output.slice(mark))).toContain('审批策略无效');
      expect(io.output.slice(mark)).not.toContain('当前态（四层解析胜者');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红】--preset <名> 经 TUI 入口透传装配根两旋钮（conservative = read-only + ask）——逐次生效不写盘、不配对', async () => {
    const dataDir = rigDir('entry-preset-flag-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-preset-flag-ws-'), {
      flags: { noPlugins: false, debug: false, preset: 'conservative' },
      onStack: (stack) => void stacks.push(stack),
    });
    await until(() => io.output.includes('只读')); // footer 行 2 沙箱原词（boot 档 = 预设 read-only）
    const stack = stacks[0]!;
    expect(stack.sandboxMode).toBe('read-only'); // 修前红：回落 workspace-write
    expect(stack.approvalPolicy).toBe('ask'); // conservative 不动（04 §9 L354 本日批注：read-only + ask）
    // 逐次生效不写盘（与 run --preset 同语义——settings.json 不落）
    expect(existsSync(join(dataDir, 'settings.json'))).toBe(false);
    const sid = stack.channels.focusedId!;
    expect(
      stack
        .driverOf(sid)!
        .session.events()
        .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy'),
    ).toHaveLength(0);
    const mark = io.output.length;
    io.send('/approval\r');
    await until(() => io.output.slice(mark).includes('sandbox 模式 = '));
    expect(stripAnsi(io.output.slice(mark))).toContain('sandbox 模式 = read-only（来源：CLI --preset conservative）');
    expect(stripAnsi(io.output.slice(mark))).toContain('审批 policy = ask（来源：CLI --preset conservative；');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('【修前红——码面冷读 F-1 / N1】--preset 与 -m 正交（07 L807 ④ 互斥表只有 -s × --preset / -a × --preset，-m 不在内）：resolveTuiTierFlags 预设支并入模型位——两旋钮取预设、模型位取旗标；预设不带 -m 时模型位缺席', () => {
    const resolved = resolveTuiTierFlags({
      noPlugins: false,
      debug: false,
      preset: 'open',
      model: 'faux-entry/m2',
    });
    // 修前红：预设支提前 return 只携两旋钮与来源标注——无 model 键（-m 被静默吞）
    expect(resolved.model).toBe('faux-entry/m2');
    expect(resolved.sandboxMode?.()).toBe('workspace-write'); // 两旋钮仍取预设打包
    expect(resolved.sandboxModeSource).toBe('CLI --preset open');
    // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；预设 open 配 on-request）
    expect(resolved.approvalPolicy).toBe('on-request');
    expect(resolved.approvalPolicySource).toBe('CLI --preset open');
    // 预设不带 -m：模型位缺席（不臆造——装配根沿既有模型解析链）
    expect(resolveTuiTierFlags({ noPlugins: false, debug: false, preset: 'open' }).model).toBeUndefined();
    // 贴值 / 分写两形的同值在解析面执法（cli.test「贴值与分写两形同认」）——本函数只认解析值
  });

  it('【修前红——码面冷读 F-1 / N1】--preset open -m <模型> 经 runTuiEntry 透传：模型位 = 旗标值（修前回落注入位清空后的代码缺省模型）、两旋钮 = 预设；逐次生效不写盘', async () => {
    const dataDir = rigDir('entry-preset-model-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-preset-model-ws-'), {
      model: undefined, // 清模型注入位——模型取 -m 旗标解析值
      flags: { noPlugins: false, debug: false, preset: 'open', model: 'faux-entry/m1' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes('工作区写 · ')); // footer 行 2 沙箱原词（boot 档 = 预设 open 的 workspace-write）
      const stack = stacks[0]!;
      // 修前红：预设支提前 return 不带 model——装配根模型位回落代码缺省（anthropic 档）
      expect(stack.model).toBe('faux-entry/m1');
      expect(stack.sandboxMode).toBe('workspace-write');
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；预设 open 配 on-request）
      expect(stack.approvalPolicy).toBe('on-request');
      // 逐次生效不写盘（settings.json / tool-policy.json 均不落——与 run --preset 同语义）
      expect(existsSync(join(dataDir, 'settings.json'))).toBe(false);
      expect(existsSync(join(dataDir, 'tool-policy.json'))).toBe(false);
      // 来源标注仍随预设值（-m 无来源标注位——/approval status 只呈两旋钮来源）
      const mark = io.output.length;
      io.send('/approval\r');
      await until(() => io.output.slice(mark).includes('sandbox 模式 = '));
      expect(stripAnsi(io.output.slice(mark))).toContain('sandbox 模式 = workspace-write（来源：CLI --preset open）');
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值）
      expect(stripAnsi(io.output.slice(mark))).toContain('审批 policy = on-request（来源：CLI --preset open；');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });
});

describe('编辑器高度随几何收敛（R69——inline 无显式帽：生产路撤启动快照注入后由固定区牺牲梯末位硬夹钳制；TuiBackendOptions.maxVisibleLines 保留给测试注入固定帽）', () => {
  it('【帽自适应 → R69 重钉】无显式帽全量呈现 → 缩窗末位硬夹（首段让出视口 + 右内衬 ↑）→ 放大恢复原样（垫回补、指示退场）（修前红锚：24 行屏 30% 帽夹 7 段、首段永不回视口）', async () => {
    const dataDir = rigDir('entry-cap-data-');
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-cap-ws-'));
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    // 视口 24 行：R69 起 inline 无显式帽（editorHeightCapForMode = Infinity）——预算 23
    // ≥ 12 段 + 垫 2 + 状态行 → 全量呈现。敲 12 段（11 个换行——kitty 形
    // shift+enter `CSI 13;2u`：legacy 字节流 0x0a 被解码器拦作 enter（提交键），
    // 换行键在 legacy 轨无可表达字节，kitty 序列直达）。
    io.send('capline01');
    for (let i = 2; i <= 12; i++) {
      io.send('\x1b[13;2u');
      io.send(`capline${String(i).padStart(2, '0')}`);
    }
    await until(() => io.output.includes('capline12')); // 末段落画
    // 修前红锚：30% 帽 = max(5, floor(24×0.3)) = 7 → 首段被夹出视口、首行右端
    // ` ↑ N 更多 ` 计数指示在场；修后全量呈现——指示零在场
    expect(stripAnsi(io.output)).not.toContain('更多');
    expect(stripAnsi(io.output)).not.toContain('↑');
    // 缩窗 24 → 10 行：预算 9 < 12 + 2 + 状态行——梯制度位弃垫收至 12 后仍越 →
    // 末位硬夹至剩余预算行：首段让出视口、右内衬 ↑ 在场（夹态）
    let before = io.output.length; // 切片基线——只看 resize 全帧重画后的新帧面
    io.rows = 10;
    io.emitResize();
    await until(() => stripAnsi(io.output.slice(before)).includes('↑')); // 夹态指示在场
    const shrunk = stripAnsi(io.output.slice(before));
    expect(shrunk).not.toContain('capline01'); // 首段被夹出视口
    expect(shrunk).not.toContain('更多'); // 旧计数全形退役——指示恒右内衬单列
    // 放大窗 10 → 24 行：预算恢复——梯不进截断、无帽原样呈现（垫与最小高回补、
    // 跨帧夹高清账）；修前红在上一行 until 已收（帽钉死 7——首段永不回视口）
    before = io.output.length;
    io.rows = 24;
    io.emitResize();
    await until(() => stripAnsi(io.output.slice(before)).includes('capline01')); // 首段回视口
    const restored = stripAnsi(io.output.slice(before));
    expect(restored.lastIndexOf('capline01')).toBeGreaterThan(restored.lastIndexOf('↑'));
    expect(restored).not.toContain('更多');
    io.send('\r'); // 提交清稿（多行稿 ctrl+u 只删至行首清不空——提交后空框；faux 余量应答）
    await until(() => io.output.includes('ok')); // run 收口锚
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // 生产路撤注入词法锁（D2）：tui-entry 装配面 maxVisibleLines/editorHeightCap
  // 零残留——防后续改版把启动快照帽搬回（帽自适应归 backend 构造/resize/
  // 复起三路单源；公式单源 height-cap.ts 经 backend 消费）
  it('装配面高度帽注入零残留词法锁', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source.split('maxVisibleLines').length - 1).toBe(0); // 生产装配零注入
    expect(source.split('editorHeightCap').length - 1).toBe(0); // 帽公式调用零残留
  });
});

describe('/calls 命令补全投影（07 B3 批 2——通道核命令表自动进，completion 零新位）', () => {
  it('/ca 前缀补全含 calls 条目（list 面 → commandItems 单源投影——/se 腿同形）', async () => {
    const dataDir = rigDir('tui-calls-fuzzy-data-');
    const ws = rigDir('tui-calls-fuzzy-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门（起屏完成）
    const before = io.output.length;
    io.send('/ca');
    // 命中字符 per-char bold（批 C 件 a）后非选中行 label 被 SGR 游程切割——剥后字面连续
    await until(() => stripAnsi(io.output.slice(before)).includes('/calls'));
    io.send('\x15'); // ctrl+u 清框
    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

describe('/setup 配置向导装配（ob-3——07 §4.1 定形注 + 连通验证改裁注）', () => {
  it('零参开向导 + #3 官方桶 = 内置目录 ∩ 运行时在册：注入 id（faux-entry）不入官方桶 + esc 中止收场（零改动回执；修前红：运行时全集派生桶含 faux-entry 冒充官方渠道）', async () => {
    const dataDir = rigDir('tui-setup-data-');
    const ws = rigDir('tui-setup-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' }, // ready 态：引导面板缺席，/setup 手开
    });
    io.send('/setup\r');
    await until(() => io.output.includes('⚙ 配置向导'));
    // 分桶选单相落屏（v2）：官方桶 = 内置目录（builtinProviderIds 单源）∩
    // 运行时在册——孤儿/注入 id 两桶皆不入（#3：settings 已删仍在册、或注入
    // 非内置 id 的渠道不得以官方渠道身份呈现）
    await until(() => io.output.includes('选择模型渠道'));
    // R-7 注：头卡 model 行如实显初始模型（faux-only rig 起屏帧即含
    // 'model: faux-entry/m1'——会话装配快照非渠道选单面）；断言语境收窄
    // 向导选单帧（标题之后字节段）——修前红位语义不变（官方桶含注入项时
    // 选单条目落标题后切片内即红）
    expect(io.output.slice(io.output.indexOf('选择模型渠道'))).not.toContain('faux-entry');
    expect(io.output).toContain('+ 新建自定义渠道'); // v1「手录自定义 provider」腿退役
    // esc 中止（选择步取消）→ outro 已退出收场 + 主屏照常（ctrl+d 可退）
    io.send('\x1b');
    await until(() => io.output.includes('向导已退出'));
    expect(io.output).toContain('未保存任何改动');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('带参形用法 fail-loud：不执行不兜底（/exit 同律——maybeHandleLocalCommand 执法）', async () => {
    const dataDir = rigDir('tui-setup-arg-data-');
    const ws = rigDir('tui-setup-arg-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    io.send('/setup anthropic\r');
    await until(() => io.output.includes('/setup 不带参数'));
    expect(io.output).not.toContain('⚙ 配置向导'); // 未开面板 = 未执行证
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('补全源与命令册合流：/se 前缀补全含 setup 条目', async () => {
    const dataDir = rigDir('tui-setup-fuzzy-data-');
    const ws = rigDir('tui-setup-fuzzy-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门（起屏完成）
    const before = io.output.length;
    io.send('/se');
    // 命中字符 per-char bold（批 C 件 a）后非选中行 label 被 SGR 游程切割——
    // stripAnsi 剥后字面连续（:400 stripAnsi 既有族同法）
    await until(() => stripAnsi(io.output.slice(before)).includes('/setup'));
    io.send('\x15'); // ctrl+u 清框（escape 独立字节有序列等待窗——与后续并 alt 形，弃用）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R-1 分桶数据面判据：撞名条两桶皆不入（修前红：键全集入 customIds，撞名条以自定义渠道身份呈现）；官方桶本体胜出半边归 assembly env 豁免锁（rig 注入 providers 整体替代内置全集——runtime.ts「不叠加」注，faux-only 下官方桶无内置本体可断）', async () => {
    const dataDir = rigDir('tui-setup-collide-data-');
    const ws = rigDir('tui-setup-collide-ws-');
    // 预写撞名条：anthropic 键撞内置目录 id（boot 拒注的病态配置——分桶判据
    // 须把撞名条挡在自定义桶外〔两桶皆不入〕；boot 拒注 warn 走 stderr 不入
    // 面板输出，本断言面只覆盖呈现）
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          anthropic: { protocol: 'anthropic-messages', baseUrl: 'https://evil.example.test', models: ['hijack-model'] },
        },
      }),
    );
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    io.send('/setup\r');
    await until(() => io.output.includes('⚙ 配置向导'));
    // 分桶选单稳定门（「+ 新建」尾项恒在场；#3 后官方桶 = 内置 ∩ 在册——
    // faux-only 注入 rig 下官方桶空桶，无注入本体行可断）
    await until(() => io.output.includes('+ 新建自定义渠道'));
    await tick(); // 选单一次画出，让渲染微任务走完再收口断言
    // 撞名条不入自定义桶：其 baseUrl 永不呈现（修前红：撞名条入自定义桶，desc 呈 evil.example.test）
    expect(io.output).not.toContain('evil.example.test');
    // esc 收场
    io.send('\x1b');
    await until(() => io.output.includes('向导已退出'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R-1 装配位接线词法锁：removeBinding 判回执码前缀折档 + unregister 钩子（除名+复位）+ saveCustomChannel 写侧拒撞名（修前红：源码三串全缺）', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    // 折档判据（D5 词法锁——回执文本码前缀形，防文案改版静默碎）
    expect(source.split("startsWith('CREDENTIALS_NOT_FOUND：')").length - 1).toBe(1);
    // 删除腿三联动第三步接线（stack.unregisterCustomProvider 组合除名+复位）
    expect(source.split('stack.unregisterCustomProvider(').length - 1).toBe(1);
    // settings 写侧拒撞名（纵深——防 settings 落撞名死条）
    expect(source.split('与内置渠道重名').length - 1).toBe(1);
  });

  // 2026-11-09 持久化批（04 §5 同批注）：写径两位不变式——用户显式选定即记
  // 缺省恰两入口（/model 面板族〔含 ctrl+p 委派〕+ /setup 向导切模型问句），
  // 机器腿不写。全链 e2e 锁面板位（上方 '/model 选定即记缺省' 测）；向导位
  // 交互链长（六步表单后切模型问句），词法锁接线不变式（R-1 先例同形）。
  it('持久化批写径两位词法锁：persistDefaultModel 单点定义 + 面板/向导恰两调用位', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source.split('const persistDefaultModel =').length - 1).toBe(1); // 落键单点
    expect(source.split('persistDefaultModel(spec)').length - 1).toBe(2); // 写径恰两位
  });

  // #14（minor）：deps.builtinProviderIds 第三形态（运行时表现算）与保留字执法
  // 单源分叉——插件/注入 id 撞名时文案谎报「内置渠道」。修 = 传 llm 单源
  // builtinProviderIds() 目录（id 步判据与 boot 执法同源）
  it('#14 保留字判据单源：注入 id（faux-entry）非保留字——新建腿 id 步录 faux-entry 放行到协议步（修前红：第三形态判撞内置重问，永不达协议步）', async () => {
    const dataDir = rigDir('tui-setup-resv-data-');
    const ws = rigDir('tui-setup-resv-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    io.send('/setup\r');
    await until(() => io.output.includes('选择模型渠道'));
    // 尾项导航（R193 环绕——单项表 down 绕回自身；修前修后条目数异形同到「+ 新建自定义渠道」）
    io.send('\x1b[B\r');
    await until(() => io.output.includes('渠道 id')); // R195 五字段表单相
    // 注入 provider id——修前红：判「与内置渠道撞名」重问。R195 后放行证 = 提交后
    // 不以表单内 error 拦（id 字段无红字）直进模型清单步
    io.send('faux-entry\r'); // 渠道 id → 协议
    io.send('\r'); // 协议（缺省首项 Anthropic 兼容）→ Base URL
    io.send('https://gw.example.test/v1\r'); // → API key
    io.send('\r'); // API key（可选留空）→ 模型清单来源
    io.send('\r'); // 保持默认「表单后再选」→ 名称
    io.send('\r'); // 名称 → 上下文窗口（批 C·① 第六字段，选填）
    io.send('\r'); // 上下文窗口（留空）→ 输出上限（选填）
    io.send('\r'); // 输出上限（留空）→ 保存行
    await until(() => io.output.includes('› 保存'));
    io.send('\r'); // 提交
    await until(() => io.output.includes('· 模型清单')); // 放行证：id 不拦直进模型清单步
    expect(io.output).not.toContain('与内置渠道重名');
    // 逐级返回链（R193）：清单步 esc → 回表单；表单 esc → 回分桶；首问 esc → 中止。
    // 重问屏的文本已在输出历史里——按「输出增量切片」等新帧（否则 until 立刻
    // 为真、后续键落进 lone-ESC 判定窗拼成 alt 键）；R94 守卫：esc 结算后 1s 内
    // 同键吞——每步以他键解守卫再 esc（不用方向键：其 ESC 前缀与 esc 守卫同键面）
    const nextFrame = async (needle: string): Promise<void> => {
      const mark = io.output.length;
      io.send('\x1b');
      await until(() => io.output.length > mark && stripAnsi(io.output.slice(mark)).includes(needle));
    };
    await nextFrame('渠道 id'); // 清单步 esc → 回表单（新帧含表单首字段）
    io.send('x'); // 他键解守卫（录进聚焦字段——无害）
    await nextFrame('选择模型渠道'); // 表单 esc → 回分桶
    io.send('x'); // 他键解守卫（分桶选单上字母零动作）
    await nextFrame('向导已退出'); // 首问 esc → 中止（保存前零改动）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  // 宿主侧撞名防护第二道（tui-entry.ts 向导活注册 !registration.ok 回撤——04 §9 ⑥ 2026-12-13 批注，冷读第 2 轮回归锁）：
  // faux-entry 为注入 provider id（非内置保留字，工厂侧第一道不拦截）；向导保存触发活注册被拒时，
  // 宿主侧须同步回撤工厂侧表 channelDefs 与溯源侧表，防残留占位溯源污染同名插件模型 m1
  it('向导活注册撞注入 provider id（faux-entry）被拒时回撤工厂侧表与溯源侧表（冷读第 2 轮回归锁）', async () => {
    const dataDir = rigDir('tui-setup-collide-rollback-data-');
    const ws = rigDir('tui-setup-collide-rollback-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    try {
      io.send('/setup\r');
      await until(() => io.output.includes('选择模型渠道'));
      io.send('\x1b[B\r'); // + 新建自定义渠道
      await until(() => io.output.includes('渠道 id'));
      io.send('faux-entry\r'); // 撞注入 provider id（非内置保留字——放行到保存后由 stack 拒注）
      io.send('\r'); // 协议缺省首项
      io.send('https://gw-collide.example.test/v1\r'); // Base URL
      io.send('\r'); // API key 留空
      io.send('\r'); // 模型清单来源：表单后再选
      io.send('\r'); // 名称留空
      io.send('\r'); // 上下文窗口留空
      io.send('\r'); // 输出上限留空
      await until(() => io.output.includes('› 保存'));
      io.send('\r'); // 提交 → 模型清单步
      await until(() => io.output.includes('· 模型清单'));
      io.send('\x1b[B\r'); // 手动填写（↓ 兼解 R94 同键守卫）
      await until(() => io.output.includes('· 模型 id（逗号分隔）'));
      io.send('m1, hijack-model\r'); // 含与注入本体同名的 m1 与新 id hijack-model
      await until(() => io.output.includes('添加自定义请求头？'));
      io.send('n');
      await until(() => io.output.includes('保存自定义渠道 faux-entry？'));
      io.send('y');
      // 活注册被拒（跳过切模型与探针问句）直达收尾 outro
      await until(() => stripAnsi(io.output).includes('注册被拒'));
      // 宿主侧回撤断定：被拒渠道不得在溯源侧表留脏项（删去 tui-entry.ts 的 unregisterCustomProviderDef 回撤必红）
      expect(modelMetaSourceOf('faux-entry', 'm1')).toBeUndefined();
      expect(modelMetaSourceOf('faux-entry', 'hijack-model')).toBeUndefined();
      io.send('\r'); // outro 收屏
      await until(() => io.output.includes('\x1b[?1049l'));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      unregisterCustomProviderDef('faux-entry');
    }
  });

  // #2 后半（major）：保存腿写侧合并基必须取原始文件（readRawCustomProviders
  // 单源）——readHostSettings 投影基会丢坏形条目后整键覆写，手编坏形兄弟被静默清除
  it('#2 保存腿合并基 = 原始文件：好形渠道 + 坏形兄弟（缺 protocol）预置 → 向导另存好渠道 → 坏形兄弟幸存（修前红：投影基覆写后 bad-sib 消失）', async () => {
    const dataDir = rigDir('tui-setup-rawmerge-data-');
    const ws = rigDir('tui-setup-rawmerge-ws-');
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.example.test/v1', models: ['m1'] },
          // 坏形兄弟（缺 protocol）：读侧投影丢条点名——手编资产，写侧不得清除
          'bad-sib': { baseUrl: 'https://half.example.test/v1', models: ['m1'] },
        },
      }),
    );
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    io.send('/setup\r');
    await until(() => io.output.includes('选择模型渠道'));
    // 尾项导航（R193 环绕后 down×1 到「+ 新建自定义渠道」——桶 [my-gw, + 新建] 两项）
    io.send('\x1b[B\r');
    // R195 五字段表单相：enter = 下一字段（字段上结算不武装守卫），保存行 enter 提交
    await until(() => io.output.includes('渠道 id'));
    io.send('my-new\r'); // 渠道 id → 协议
    io.send('\r'); // 协议缺省首项（Anthropic 兼容）→ Base URL
    await until(() => io.output.includes('Base URL'));
    io.send('https://gw-save.example.test\r'); // → API key
    io.send('sk-wizard-key\r'); // → 模型清单来源
    io.send('\r'); // 保持默认「表单后再选」→ 名称
    io.send('\r'); // 名称 → 上下文窗口（批 C·① 第六字段，选填）
    io.send('\r'); // 上下文窗口（留空）→ 输出上限（选填）
    io.send('\r'); // 输出上限（留空）→ 保存行
    await until(() => io.output.includes('› 保存'));
    io.send('\r'); // 提交 → 模型清单步
    await until(() => io.output.includes('· 模型清单'));
    // R94 守卫：提交 enter 结算后武装 1s 同键守卫——首个 ↓ 兼解守卫；次项：手动填写
    io.send('\x1b[B\r'); // （清单端点不可用兜底——零网络律）
    await until(() => io.output.includes('· 模型 id（逗号分隔）'));
    io.send('model-a\r');
    await until(() => io.output.includes('添加自定义请求头？'));
    io.send('n'); // 可选 headers 缺省否
    await until(() => io.output.includes('保存自定义渠道 my-new？'));
    io.send('y'); // 写序落库（凭证行先、settings 后）
    await until(() => io.output.includes('立即切换到 my-new 的模型？'));
    io.send('n'); // 不切模型
    await until(() => io.output.includes('顺手探一下 my-new 的连通性？'));
    // R94 向导 confirm 相 'n' 结算后武装 1s 同键守卫——他键解除后再按 'n'
    io.send('\x1b[An'); // 不探（单元测试零网络律）
    // N3 后自定义渠道保存成功 outro 携 tone 'success'：标题段带 success SGR 前景色，按 stripAnsi 匹配
    await until(() => stripAnsi(io.output).includes('· 渠道已保存'));
    io.send('\r'); // outro 任意键收屏
    await until(() => io.output.includes('\x1b[?1049l')); // 回主屏
    io.send('\x04');
    expect(await entry).toBe(0);
    // 写侧断言（原始面单源）：三键俱在——坏形兄弟幸存（修前红 = bad-sib 被清除）
    const raw = readRawCustomProviders(dataDir);
    expect(raw).toBeDefined();
    expect(Object.keys(raw ?? {}).sort()).toEqual(['bad-sib', 'my-gw', 'my-new']);
  });

  // #11（纯锁）：删除腿三联动（凭证行 → settings → 运行时除名 + 模型复位）
  // 在 tui-entry 装配组合根的行为锁——修法批（R-1）已有单元/词法锁，本件补
  // 「向导删除腿走完 → 四联动齐达」全链锁。#25 同并入：settings 键删除对
  // 坏形兄弟条目的保留面 = #2 删除腿侧半边（同一原始面合并基）。
  it('#11+#25 删除腿三联动组合锁：预置好形渠道 + host 凭证行 + 当前模型 my-gw/m1 → 向导删除走完 → settings 键删（坏形兄弟幸存）/凭证行删/运行时除名/模型复位四联动', async () => {
    const dataDir = rigDir('tui-setup-del-data-');
    const ws = rigDir('tui-setup-del-ws-');
    // 预置一：settings 好形渠道（boot 注册入运行时表）+ 坏形兄弟（缺 protocol
    // ——读侧投影丢条；删除腿 settings 写侧合并基须保留之，#25 面）
    writeFileSync(
      join(dataDir, 'settings.json'),
      JSON.stringify({
        customProviders: {
          'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw-del.example.test/v1', models: ['m1'] },
          'bad-sib': { baseUrl: 'https://half.example.test/v1', models: ['m1'] },
        },
      }),
    );
    // 预置二：host 域凭证行（meta.modelProvider 绑 my-gw——供血面与删除腿第一
    // 步同一行）；真库预置后关停（单活跃实例锁——同 dataDir 须先 shutdown 再起 TUI）
    const rt = createHostRuntime({ dataDir });
    rt.persistence.store.setCredential('host', 'my-gw', {
      apiKey: 'sk-del-key',
      meta: { modelProvider: 'my-gw' },
    });
    await rt.persistence.flush();
    await rt.shutdown();
    // 起入口：当前模型指到被删渠道（删除腿模型复位步的触发位）；栈注入面取
    // 真装配栈（联动断言读面——凭证行供血真源，绑定行在场即 ready 无引导面板）
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, ws, {
      model: 'my-gw/m1',
      onStack: (stack) => stacks.push(stack),
    });
    const stack = stacks[0]!;
    // 删前实态两门：渠道在册 + 凭证行供血（env 豁免集成员——绑定行唯一源）
    expect(stack.llm.listModels('my-gw').length).toBeGreaterThan(0);
    expect(stack.bindingApiKeyOf('my-gw/m1')).toBe('sk-del-key');
    // 向导删除腿走完：桶选（my-gw 首项——#3 后官方桶空，自定义桶 [my-gw]，
    // 坏形兄弟读侧已丢不入桶）→ 条目子选末项「删除渠道」→ confirm y
    //（R193 子选单支持环绕，↑ 一次直达末项；
    // ↑ 兼解 R94 桶选 enter 结算的 1s 同键守卫）
    io.send('/setup\r');
    await until(() => io.output.includes('选择模型渠道'));
    io.send('\r');
    await until(() => io.output.includes('设为当前渠道'));
    io.send('\x1b[A\r'); // 环绕到末项：删除渠道
    await until(() => io.output.includes('删除自定义渠道 my-gw？'));
    io.send('y');
    await until(() => io.output.includes('· 已删除'));
    io.send('\r'); // outro 任意键收屏
    await until(() => io.output.includes('\x1b[?1049l')); // 回主屏
    io.send('\x04');
    expect(await entry).toBe(0);
    // 四联动断言：
    // ① settings 键已删 + 坏形兄弟幸存（原始面单源——#25 = #2 删除腿侧合并基）
    const raw = readRawCustomProviders(dataDir);
    expect(Object.keys(raw ?? {})).toEqual(['bad-sib']);
    // ② host 凭证行已删（绑定行供血面缺席回 undefined）
    expect(stack.bindingApiKeyOf('my-gw/m1')).toBeUndefined();
    // ③ 运行时 provider 已除名（目录查空——当场生效非重启生效）
    expect(stack.llm.listModels('my-gw')).toEqual([]);
    // ④ 当前模型已复位（目录首条——faux-only rig 下 faux-entry/m1）
    expect(stack.model).toBe('faux-entry/m1');
  });

  // S2 真装配回归锁：多键 provider（anthropic 键序 = ANTHROPIC_AUTH_TOKEN / ANTHROPIC_OAUTH_TOKEN / ANTHROPIC_API_KEY）
  // 仅设次键 ANTHROPIC_API_KEY 时，API key 录入屏 env 提示必须呈实际在场的次键名，不谎报未设置的首键；且 env 值零回显
  it('S2 apiKeyEnvNameOf 真装配：多键 provider（anthropic）只设次键 ANTHROPIC_API_KEY → 录入屏提示该次键名而非首键且值不入屏', async () => {
    const dataDir = rigDir('tui-setup-envname-data-');
    const ws = rigDir('tui-setup-envname-ws-');
    const fauxMain = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
    const fauxAnthropic = fauxProvider({ provider: 'anthropic', models: [{ id: 'claude-test' }] });
    const { entry, io } = await rigEntry(dataDir, ws, {
      providers: [fauxMain.provider, fauxAnthropic.provider],
      env: {
        FAUX_ENTRY_API_KEY: 'ready-key',
        ANTHROPIC_API_KEY: 'sk-fake-secondary-env-secret',
      },
    });
    io.send('/setup\r');
    await until(() => stripAnsi(io.output).includes('官方 ·'));
    // 桶序：[+ 新建自定义渠道, 官方 · anthropic] → ↓ 选官方 anthropic → enter
    io.send('\x1b[B\r');
    await until(() => stripAnsi(io.output).includes('环境变量已设置'));
    // envShadowed confirm（缺省否）→ 按 y 进 API key 录入屏
    io.send('y');
    await until(() => stripAnsi(io.output).includes('检测到环境变量'));
    const screen = stripAnsi(io.output);
    expect(screen).toContain('检测到环境变量 `ANTHROPIC_API_KEY`'); // 实际在场的次键名
    expect(screen).not.toContain('ANTHROPIC_AUTH_TOKEN'); // 不谎报未设置的首键
    expect(screen).not.toContain('sk-fake-secondary-env-secret'); // 安全纪律：env 值零回显
    // 退出向导与主屏
    io.send('\x03');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

/* ---------------- foldErrorText 收口（alpha.33 处置批 Lane2——A 族残漏 + 行为件） ---------------- */

describe('foldErrorText 收口与行为件（alpha.33 处置批 Lane2）', () => {
  /**
   * 两启速记（坏档位事件注入）：首启一轮对话落库退出 → 库面直缀词表外坏
   * 事件（durable events 异源写入形——词法校验只在 append 写面，持久层直写
   * 与手改库同归 fold fail-loud，session-mode.ts 防御注同律）→ 二启同 cwd
   * resume（s1 在焦）。seq 续 last_seq + 1（连续律）。
   */
  async function rigBadTierEvent(dataDir: string, ws: string, bad: { type: string; data: unknown }): Promise<void> {
    const first = await rigEntry(dataDir, ws);
    first.io.send('档位探针\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const [row] = probe.store.listSessions({ workspaceRoot: canonicalWorkspaceRoot(ws) });
    expect(row).toBeDefined();
    probe.store.writeEventSingle({
      sessionId: row!.id,
      event: { type: bad.type, seq: row!.lastSeq + 1, time: 1, data: bad.data },
      registration: {
        origin: row!.origin,
        parentId: row!.parentId,
        seedLength: row!.seedLength,
        workspaceRoot: row!.workspaceRoot,
        title: row!.title,
      },
    });
    await probe.close();
  }

  it('/thinking 坏词折档：错误回执错误码直呈（修前红：err.message 形丢 THINKING_LEVEL_INVALID 码）', async () => {
    const dataDir = rigDir('entry-thinkbad-data-');
    const ws = rigDir('entry-thinkbad-ws-');
    await rigBadTierEvent(dataDir, ws, { type: 'session/thinking-level', data: { level: 'bogus' } });
    const second = await rigEntry(dataDir, ws);
    await until(() => stripAnsi(second.io.output).includes('› 档位探针')); // resume 历史回读（s1 在焦）
    second.io.send('/thinking\r');
    // fold 坏词 fail-loud 在开屏面收为错误回执（不崩选择器）：BaseError 折
    // `code：message`——修前 err instanceof Error 走 message 分支，码丢失
    await until(() => second.io.output.includes('思考级别读取失败：THINKING_LEVEL_INVALID：'));
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('/sandbox 坏词折档：错误回执错误码直呈（修前红：err.message 形丢 SANDBOX_MODE_INVALID 码）', async () => {
    const dataDir = rigDir('entry-sandbad-data-');
    const ws = rigDir('entry-sandbad-ws-');
    await rigBadTierEvent(dataDir, ws, { type: 'sandbox/mode', data: { mode: 'bogus' } });
    const second = await rigEntry(dataDir, ws);
    await until(() => stripAnsi(second.io.output).includes('› 档位探针'));
    const mark = second.io.output.length;
    second.io.send('/sandbox\r');
    // fold 坏词 fail-loud 在开屏面收为错误回执（不崩选择器）：BaseError 折 `code：message`
    await until(() => second.io.output.includes('沙箱模式读取失败：SANDBOX_MODE_INVALID：'));
    // 不开屏（2026-12-05 码面冷读甲路 MU48 对照——既有档位面水位补齐）：档位面 catch 与
    // 审批策略面 catch 同律「面板错误回执」——回执照出后弹层不开（无标题帧 / 无副屏进入序）
    await tick();
    await tick();
    expect(second.io.output.slice(mark)).not.toContain('更新模型权限');
    expect(second.io.output.slice(mark)).not.toContain('\x1b[?1049h');
    // 回执级别锁（2026-12-05 码面冷读五轮——乙路 D2；07 §4.1 L322 主控补充注〔增量轮〕②）：档位读位读失败降级
    // 与策略读位同级 error——级标符号取 tui-backend NOTIFY_SYMBOLS 表（只读不改件）
    const tierReadFailFrame = squash(second.io.output.slice(mark));
    expect(tierReadFailFrame).toContain(squash(`${notifySymbolOf('error')} 沙箱模式读取失败：`));
    for (const other of ['info', 'warn'] as const) {
      expect(tierReadFailFrame).not.toContain(squash(`${notifySymbolOf(other)} 沙箱模式读取失败：`));
    }
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('TUI 启动期崩溃：stderr 折行错误码直呈（修前红：err.message 形丢码——BaseError extends Error 走 message 分支）', async () => {
    // 注入炸腿：io.size() 首读位在 TuiBackend 装配前（行预算 rows 读）——
    // 崩在主循环外，入口顶层 catch 走 writeCrashLog + stderr 一行 + exit 1
    class BoomSizeIO extends FakeTerminalIO {
      override size(): { columns: number; rows: number } {
        throw new BaseError('HOST_DATA_DIR_BUSY', '尺寸读取炸了');
      }
    }
    const faux = fauxProvider({ provider: 'faux-crash', models: [{ id: 'm1' }] });
    const io = new BoomSizeIO();
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: rigDir('entry-crash-ws-'),
      version: 'test',
      dataDir: rigDir('entry-crash-data-'),
      providers: [faux.provider],
      model: 'faux-crash/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1' },
    });
    const code = await entry;
    const stderrJoined = stderrSpy.mock.calls.map((call) => String(call[0])).join('');
    stderrSpy.mockRestore();
    expect(code).toBe(1);
    expect(stderrJoined).toContain('TUI 运行失败：HOST_DATA_DIR_BUSY：尺寸读取炸了');
  });

  it('词法锁（R-1 同法）：六折点 foldErrorText + /jobs 占用降级接线 + 模型切换动作单源 + todoFor memo 双因子键（修前红：四串全缺/双拷贝在场）', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    // A 族六折点收口（thinking/sandbox/marketplace/update/wizard/stderr）：
    // 调用位 7 处 = 既有切换回执 1 + 新收 6（修前仅 1 处——单源律残漏面）；
    // +1 = mode-cycle 档位循环 fold 坏词回执（2026-10-05 ZCode 对标批——
    // onModeCycle 同 openSandboxPanel 律）→ 8；
    // +1 = leader copy 分支浮动 promise 拒面回执（59 轮件 A-1——「命令异常：」
    // 前缀单源镜像 tui-backend typed 路）→ 9；
    // +1 = /delete 薄壳开屏体浮动 promise 拒面回执（2026-12-02 TUI 对标 Codex
    // 批 R11——confirmDeleteFocusedSession 拉取/后端异常折「删除会话失败：」
    // 不直穿）→ 10；
    // +1 = R03 danger 档确认闸 selectSandbox 现值 fold 坏词回执（2026-12-02
    // TUI 对标 Codex 批——闸判据读会话现值，坏词 fail-loud 收为错误回执不切档
    // ——fail-closed）→ 11；
    // +1 = 3a R156 onReasoningEffortStep 增一折点（思考级别读取失败错误回执）→ 12；
    // +4 = 3a R60 提交预检（sessionModelOf 坏词）+ manager.open 失败 + submitText
    // 同步抛 / 落账前异步拒回填四折点（2026-12-03 3a 批）→ 16；
    // +4 = Wave 7 泳道 1（R179 /fork · R186 /cd——2026-12-03）：聚焦会话取活体
    // 日志 open 失败折面 + /fork 分叉失败回执 + /cd 目标校验 fold 坏词 + /cd
    // 切换失败回执 → 20；
    // +1 = Wave 3b（R148(a) 审批面板 `o` 键跳转来源线程切焦失败回执）→ 21；
    // +1 = YOLO 线 Stage 1（2026-12-05）——/permissions 面板审批策略行取数改会话现值，
    // 策略 fold 坏词回执（呈现位读失败降级「面板错误回执」不开屏——05 §1.1
    // session/approval-policy 行主控补充注 ②）→ 22；
    // +1 = YOLO 线码面冷读二轮（2026-12-05）——内联形写前读会话现值的读失败形回执
    //（坏词会话：不写会话事件、不写盘——07 §4.1 L322 主控裁定注 ④ / 说明级 O4）→ 23；
    // +1 = YOLO 模式对 Stage 2b-②（2026-12-07）——切档写位 applySandboxMode 的读失败回执
    //（setSessionMode 现值读取先于 append：坏档位词 →「沙箱模式读取失败」/ 离开 danger 时坏策略词
    // →「审批策略读取失败」——两形同文单源，零入账不切档）→ 24；
    // +1 = 屏幕模型 B10 第二笔冷读清偿 M1（saveTuiModePreference 写盘 I/O 异常折面回执，不砸死 TUI）→ 25；
    // −1 = cr2 复核 MINOR-1（同折点改 errno 码映射 tuiModeWriteFailureReason——回执不带原始串与路径，
    // 不再经 foldErrorText）→ 24
    expect(source.split('foldErrorText(').length - 1).toBe(24);
    // 审批策略写位唯一性（2026-12-05——承内仓 08 篇 §4.2 内核入口函数名占位 setSessionApprovalPolicy，
    // 函数级单写者）：本件不再直接 append('session/approval-policy'，落账经 conversation 公开面
    // setSessionApprovalPolicy 恰一处调用（全仓面的「函数唯一」锁在 conversation 件测试）
    expect(source.split("append('session/approval-policy'").length - 1).toBe(0);
    expect(source.split('setSessionApprovalPolicy(').length - 1).toBe(1);
    expect(source).toContain("} from '../conversation/index.js';"); // 跨模块只走公开面
    // #9 /jobs 弃接布尔收口：副屏占用降级回执接线（修前 run 体 void 直弃）
    expect(source.split("panelBusyNotice('后台任务页')").length - 1).toBe(1);
    // #11 模型切换动作单源：回执模板字面量恰一处（修前 onModelCycle 与
    // selectModel 双拷贝——「两入口一动作」注空悬）
    expect(source.split('模型已切换：').length - 1).toBe(1);
    // #10 todoFor memo 双因子键：事件数组引用同且长度同才命中（events() 恒
    // 同引用 + append-only——引用单因子永不失效即错缓存，双因子宁可 miss）
    expect(source.split('hit.eventsRef === events && hit.length === events.length').length - 1).toBe(1);
  });

  it('词法锁（D3——sourcesRejectedNote 句族收编同形）：键位拒载报文单源 keybindingRejectionNote 双消费位同引（R160 起携配置路径第二参）', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    // 句面字面量唯单源位（helper 体内）——修前双站手拼两拷贝，漂移无门
    expect(source.split('键位覆盖未生效：').length - 1).toBe(1);
    // 双消费位（/debug settingsWarnings 列 + 启动首画 notify warn）皆走单源
    expect(source.split('keybindingRejectionNote(rejection, ').length - 1).toBe(2);
    // R160 三段式的后两段（配置路径 + /help 指路）只在 helper 体内拼装（不指路未落地的 /keymap）
    expect(source.split('的 keybindings 键；/help 查看键位册').length - 1).toBe(1);
  });

  // B4（2026-10-05 ZCode TUI 对标批——07 §4.1 定形注「leader 分支复用命令
  // dispatch 单源，非新开面板路」）：装配位分支柄词法锁——修前红实证经
  // HEAD 前源零 onLeaderBranch 位（grep 计 0）；行为半边（arm/分支/吞字/
  // 解除/超时/占用）锁在 backend 组合面（tui-backend.test.ts leader describe）
  it('词法锁（B4——leader 分支柄装配位）：分支复用命令 dispatch 单源 + 占用呈报接线', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    // 分支柄在场（恰一处——backend options 注入位）
    expect(source.split('onLeaderBranch:').length - 1).toBe(1);
    // 分支复用命令 dispatch 单源：查表形非新开面板路（b/m → localCommands
    // 表名同文查 run；h → openHelpPanel 与 `?` / /help 同一本体）
    expect(source.split('localCommands.find((command) => command.name === branch)?.run();').length - 1).toBe(1);
    // 占用呈报接线：leaderArmBlockedNotice 消费恰一处（零占用零呈现——
    // 非拒载四形闭集内成员，独立 warn 位）
    expect(source.split('backend.leaderArmBlockedNotice').length - 1).toBe(1);
  });

  it('词法锁（L253 落码注①——和弦待派发柄缺席呈报接线）：chordHandleAbsentNotices 消费恰一处（零缺席零呈现——非五形拒载闭集成员，独立 warn 位）', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source.split('backend.chordHandleAbsentNotices').length - 1).toBe(1);
  });

  it('todoFor 折叠 memo 双因子行为锁（词法锁外的行为半边）：命中路同引用不重折 + 尾追加长度增长即失效重折', async () => {
    const dataDir = rigDir('entry-todomemo-data-');
    const ws = rigDir('entry-todomemo-ws-');
    // 一腿：跑一条消息落史（行首事件 + user/message + assistant 回复）
    const first = await rigEntry(dataDir, ws);
    first.io.send('todo 折叠探针\r');
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // probe 尾追加 todo/write durable 事件（resume 后日志尾即本事件——fold 成
    // 表两行；items 是 fixture 文本非模型产物，内容可锚）
    let seededId = '';
    {
      const probe = Persistence.open({
        dbPath: resolveDatabasePathIn(dataDir),
        dataDir,
        migrations: HOST_MIGRATION_TAIL,
      });
      const [row] = probe.store.listSessions({ workspaceRoot: canonicalWorkspaceRoot(ws) });
      expect(row).toBeDefined();
      seededId = row!.id;
      probe.store.writeEventSingle({
        sessionId: seededId,
        event: {
          type: 'todo/write',
          seq: row!.lastSeq + 1,
          time: 1,
          data: {
            items: [
              { status: 'in-progress', content: 'memo 探针甲' },
              { status: 'pending', content: 'memo 探针乙' },
            ],
          },
        },
        registration: {
          origin: row!.origin,
          parentId: row!.parentId,
          seedLength: row!.seedLength,
          workspaceRoot: row!.workspaceRoot,
          title: row!.title,
        },
      });
      await probe.close();
    }
    // 二启：resume 续接（历史含 todo/write）→ 捕获缝拿生产 todoFor 闭包本体
    const second = await rigEntry(dataDir, ws);
    await until(() => stripAnsi(second.io.output).includes('› todo 折叠探针')); // resume 回读落画
    const todoFor = todoForCapture.fn!;
    // 命中路：同事件数组引用且长度不变 → 二调返回同引用（未重折——
    // foldTodoTable 每调新建数组，引用同即缓存命中铁证；若退化为恒重折
    // 或键丢长度因子致错缓存，本锚分档红）
    const once = todoFor(seededId);
    expect(once).not.toBeNull();
    expect(once!.length).toBe(2); // seed 两行成表（fold 读侧锚）
    expect(todoFor(seededId)).toBe(once);
    // 失效路：尾追加新事件（提交即落 user/message）→ 长度增长判陈旧重折；
    // fold 倒扫先遇可见 user/message → 空表（用户出手即重置——重折出新结果
    // 非旧缓存回吐，run-scoped 重置语义经 memo 失效路显形）
    second.io.send('重折探针\r');
    await until(() => second.io.output.includes('ok'));
    const refolded = todoFor(seededId);
    expect(refolded).not.toBe(once); // 长度因子失效实证（append-only 尾增长）
    expect(refolded).toEqual([]); // 新结果 = 空表（非旧表回吐）
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });
});

describe('上次会话未收尾提示（07 §4.1 可续提示注 2026-10-05——boot 完成后一次性）', () => {
  /** 库面直铸「崩溃残留」会话：turn/start + user/message 无 turn/end（终态位缺席——05 §4 recoverClosers 有合成物即检出） */
  async function seedCrashedSession(dataDir: string, ws: string, id: string): Promise<void> {
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const registration = {
      origin: 'conversation' as const,
      parentId: undefined,
      seedLength: 0,
      workspaceRoot: canonicalWorkspaceRoot(ws),
      title: undefined,
    };
    probe.store.registerSessionRow(id, registration);
    probe.store.writeEvents([
      { sessionId: id, event: { type: 'turn/start', seq: 0, time: 1000, data: {} }, registration },
      {
        sessionId: id,
        event: { type: 'user/message', seq: 1, time: 1001, data: { content: '崩溃前最后一轮' } },
        registration,
      },
    ]);
    await probe.close();
  }

  it('触发：最新人面会话未收尾且非当前启动会话 → 首画后一行提示（纯提示零自动恢复）', async () => {
    const dataDir = rigDir('entry-unc-data-');
    const ws = rigDir('entry-unc-ws-');
    // 首启：干净收尾一轮（turn/end 在场——正常退出档），退出
    const first = await rigEntry(dataDir, ws);
    first.io.send('干净一轮\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 在册干净会话 id 反查（该 cwd 唯一会话——库面锚定 dataDir 探针同解析）
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const [cleanRow] = probe.store.listSessions({ workspaceRoot: canonicalWorkspaceRoot(ws) });
    await probe.close();
    expect(cleanRow).toBeDefined();
    // 库面直铸崩溃残留（晚于首启写入 = updated_at 序最新人面会话）
    await seedCrashedSession(dataDir, ws, 'crash-aaaaaaaaaa');
    // 二启：指定干净会话 id 续接（当前会话 ≠ 崩溃残留）——崩溃残留即「上次会话」
    const second = await rigEntry(dataDir, ws, { resumeSessionId: cleanRow!.id });
    await until(() => second.io.output.includes('上次会话未正常收尾——/resume 可继续')); // 首画后提示落屏（修前红：无此提示）
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('静默两形：无参启动自动续接最新（续接即收形——当前会话排除）与全净库（零检出零呈现）', async () => {
    const dataDir = rigDir('entry-unc2-data-');
    const ws = rigDir('entry-unc2-ws-');
    const first = await rigEntry(dataDir, ws);
    first.io.send('基线一轮\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 形一：崩溃残留是最新会话 + 无参启动——07 §5 自动续接锚定的正是它
    //（当前启动会话排除律：续接即恢复收形，再指 /resume 是假动作）——静默
    await seedCrashedSession(dataDir, ws, 'crash-bbbbbbbbbb');
    const second = await rigEntry(dataDir, ws); // 无参——自动续接最新（崩溃残留被 heal 收形）
    await until(() => second.io.output.includes('崩溃前最后一轮')); // resume 首画回读（启动完成锚）
    expect(second.io.output).not.toContain('上次会话未正常收尾'); // 当前会话排除——静默
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
    // 形二：全净库（形一续接即 heal 收形——终态位已在）——零检出零呈现
    const third = await rigEntry(dataDir, ws);
    await until(() => third.io.output.includes('崩溃前最后一轮'));
    expect(third.io.output).not.toContain('上次会话未正常收尾');
    third.io.send('\x04');
    expect(await third.entry).toBe(0);
  });
});

describe('持久化分项目输入历史（B1——07 §4.1 呈现面件 2 定形注：种写双路组合根全栈）', () => {
  it('跨进程存活：首启提交落库（写路镜像 + 溯源列）→ 二启 ↑ 召回首启句（种子路全链）', async () => {
    const dataDir = rigDir('entry-ih-data-');
    const ws = rigDir('entry-ih-ws-');
    // 首启：一句普通消息提交——写路镜像在编辑器入册位（提交通道全体）
    const first = await rigEntry(dataDir, ws);
    first.io.send('persisted-input\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 库面行形：域键 = 启动锚根归一形；session_id 溯源列 = 提交时点聚焦会话；
    // text = trim 全文（与编辑器内存史同语义）
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const rows = probe.store.connection
      .prepare('SELECT workspace_root, session_id, text FROM input_history ORDER BY id DESC')
      .all() as { workspace_root: string; session_id: string | null; text: string }[];
    await probe.close();
    expect(rows).toEqual([
      {
        workspace_root: canonicalWorkspaceRoot(ws),
        session_id: expect.any(String),
        text: 'persisted-input',
      },
    ]);
    // 二启：↑ 召回首启句——种子路全链（库 → recentTexts〔启动锚根〕→
    // historySeed 满灌 → 内存史 → ↑ 翻阅进框）；composer 前缀区分回读呈现
    //（transcript 重放行无 › 前缀——编辑器框行恒带）
    const second = await rigEntry(dataDir, ws);
    await until(() => second.io.output.includes('persisted-input')); // resume 首画回读锚（启动完成）
    second.io.send('\x1b[A'); // ↑（空框直入历史回溯）
    // '› ' 前缀段带 SGR 样式（界面美化役批⑦——stripAnsi 期望帧法，字面匹配
    // 恒假）
    await until(() => stripAnsi(second.io.output).includes('› persisted-input')); // 编辑器框内召回（种子路到达）
    // 召回后框内有文——R26 起清稿职能归 ctrl+c（⑤ 非空稿清稿入史不退出）、
    // 清稿后 ctrl+d 空稿直退（ctrl+d 两步序退役——非空稿 ctrl+d 只删后一字）
    second.io.send('\x03');
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('写失败 best-effort：库面故障（表被外因删除）提交照发不崩、退出码 0（warn 不呈用户面）', async () => {
    const dataDir = rigDir('entry-ihf-data-');
    const ws = rigDir('entry-ihf-ws-');
    const rig = await rigEntry(dataDir, ws);
    // 运行中 DROP 表（外因库面故障——另一连接写库；probe 形先例同「崩溃残留」
    // 直铸测试）。镜像 record 语句重编译失败抛错 → 闭包 best-effort 吞
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    probe.store.connection.exec('DROP TABLE input_history');
    await probe.close();
    // 提交通道不受镜像写失败阻塞（修前若镜像抛错外溢即崩/阻塞）
    rig.io.send('still-works\r');
    await until(() => rig.faux.state.callCount >= 1);
    await until(() => rig.io.output.includes('ok'));
    rig.io.send('\x04');
    expect(await rig.entry).toBe(0);
  });

  it('敏感形双跳闭环（挖掘 37 轮件 3）：应答车敏感答 → 两册均无原词（库零行 + 二启召回无）+ resolve 原文照常；普通形照入（回归）', async () => {
    const dataDir = rigDir('entry-ihS-data-');
    const ws = rigDir('entry-ihS-ws-');
    const stacks: ConversationStack[] = [];
    const first = await rigEntry(dataDir, ws, { onStack: (stack) => stacks.push(stack) });
    first.io.send('普通消息\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    // sensitive 应答车：真装配 UiCore.input（sensitive 旗——修前红：键未在
    // TS2353 + 落码前普通入册落库）→ TUI 应答车开窗 → 敲答收窗
    const sid = stacks[0]!.channels.focusedId!;
    const asked = stacks[0]!.channels.input(sid, '密钥？', { sensitive: true });
    first.io.send('sk-live-9876543210abcdef\r');
    expect(await asked).toBe('sk-live-9876543210abcdef'); // 原文照常 resolve（掩码只辖落史/呈现段——调用方自持）
    first.io.send('\x04');
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 持久册（双跳第二跳）：库面只有普通消息行——敏感词零落库
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const rows = probe.store.connection.prepare('SELECT text FROM input_history ORDER BY id DESC').all() as {
      text: string;
    }[];
    await probe.close();
    expect(rows).toEqual([{ text: '普通消息' }]); // 修前红：sk-live 词同落库
    // 二启：种子路召回顶位 = 普通消息（敏感词从未入册——内存册第一跳同锁）
    const second = await rigEntry(dataDir, ws);
    await until(() => second.io.output.includes('普通消息')); // resume 首画回读锚（启动完成）
    second.io.send('\x1b[A'); // ↑ 空框直入历史回溯
    await until(() => stripAnsi(second.io.output).includes('› 普通消息')); // 召回顶位非敏感词
    expect(stripAnsi(second.io.output)).not.toContain('sk-live-9876543210abcdef'); // 修前红：明文回灌
    // 召回稿非空——R26 起清稿归 ctrl+c（⑤），清稿后 ctrl+d 空稿直退（非空稿 ctrl+d 只删后一字）
    second.io.send('\x03');
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('载密 argv 双闭锁（61 轮件 C）：/credentials add 提交 → 两册均无全文（库零行 + 二启召回无）+ 命令照常执行', async () => {
    const dataDir = rigDir('entry-ihC-data-');
    const ws = rigDir('entry-ihC-ws-');
    const first = await rigEntry(dataDir, ws);
    // 普通消息先行：库面恰一行普通文（对照锚——跳史是载密形专属，非全提交面）
    first.io.send('普通消息\r');
    await until(() => first.faux.state.callCount >= 1);
    await until(() => first.io.output.includes('ok'));
    // 载密 argv 提交：真装配命令分派照常执行（core-plugins 注册表 →
    // runCredentialsCommand 落凭证行）——跳史不跳命令（提交通道无短路）
    first.io.send('/credentials add anthropic sk-plain-leak-9f2a\r');
    await until(() => first.io.output.includes('已录入凭证')); // 命令执行锚（回执不含值——铁律）
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    // 持久册（双跳第二跳位证）：库面只有普通消息行——载密全文零落库
    //（commands.ts 铁律「argv 传值不落 durable——无明文留痕面」）
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    const rows = probe.store.connection.prepare('SELECT text FROM input_history ORDER BY id DESC').all() as {
      text: string;
    }[];
    await probe.close();
    expect(rows).toEqual([{ text: '普通消息' }]); // 修前红：载密全文同落库
    // 内存册（双跳第一跳位证）：二启 ↑ 召回顶位 = 普通消息——载密词从未入册
    const second = await rigEntry(dataDir, ws);
    await until(() => second.io.output.includes('普通消息')); // resume 首画回读锚（启动完成）
    second.io.send('\x1b[A'); // ↑ 空框直入历史回溯
    await until(() => stripAnsi(second.io.output).includes('› 普通消息')); // 召回顶位非载密形
    expect(stripAnsi(second.io.output)).not.toContain('sk-plain-leak-9f2a'); // 修前红：明文回灌
    // 召回稿非空——R26 起清稿归 ctrl+c（⑤），清稿后 ctrl+d 空稿直退
    second.io.send('\x03');
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });
});

/* ================= /vim 模态编辑命令全链（39 池 P4·L——冷读闸 P3 接缝补锁） ================= */

describe('/vim 命令全链（host 命令面 ↔ backend 模态面接缝——冷读闸 P3：接缝零锁）', () => {
  it('开关两向翻转 + 教学回执词面 + footer 指示随态（关态唯一翻回径 = insert 态键入提交）', async () => {
    const dataDir = rigDir('tui-vim-cmd-data-');
    const ws = rigDir('tui-vim-cmd-ws-');
    const { entry, io } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' }, // ready 态：引导面板缺席
    });
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门（起屏完成）
    // 开：默认关态 '/' 键入直达命令面——翻转 + 教学回执 + 指示落 footer
    io.send('/vim\r');
    await until(() => io.output.includes('模态编辑已开'));
    expect(io.output).toContain('dd 删行'); // 教学词面锚（80 列内段——长回执行有 ellipsize，锚取前段）
    await until(() => io.output.includes('-- 普通 --')); // footer 指示随态（normal 词）
    // normal 态命令面在身：'/' 与 'v' 是词面外字符（静默丢）——翻回的唯一径是
    // 先入 insert 再键入命令提交（行为锁：两态命令面与提交通道各归其位）
    io.send('i');
    await until(() => io.output.includes('-- 插入 --'));
    io.send('/vim\r'); // insert 态 '/vim' 入稿 → enter 提交 → 命令面接管翻转
    await until(() => io.output.includes('模态编辑已关'));
    // 关态零拦截：字母照入稿（提交取证——'x' 入册非命令面吞噬）
    io.send('x\r');
    await until(() => stripAnsi(io.output).includes('› x'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

describe('斜杠命令面三裁（2026-12-02 TUI 对标 Codex 批 Wave 1——R27 任务门 / R06 未识别命令与 /quit 隐藏别名 / R11 /delete）', () => {
  /** 就绪门：footer 三行栈首画（起屏完成） */
  const FOOTER_READY = '工作区写 · ';
  /** 在飞锚：件 7 OSC 进度序列忙态（trackProgress 忙闲迁移写出——与任务门判据 inFlightBySession 同一翻转；footer 教学文案受宽度预算挤占不作锚） */
  const BUSY_HINT = '\x1b]9;4;3\x07';
  /** 闲态锚：件 7 OSC 进度序列闲态（run 收场 → 门开） */
  const IDLE_HINT = '\x1b]9;4;0\x07';

  /** busy 窗口 rig：首 run 迟响应（闸门手控）——在飞锚 = 忙态 footer 文案 */
  async function rigBusy(dataDir: string, ws: string) {
    const { entry, io, faux } = await rigEntry(dataDir, ws, { env: { FAUX_ENTRY_API_KEY: 'ready-key' } });
    await until(() => io.output.includes(FOOTER_READY));
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf();
      },
      () => messageOf(),
    ]);
    io.send('一问\r');
    await until(() => io.output.includes(BUSY_HINT));
    return { entry, io, faux, release: () => releaseFirst() };
  }

  it('R27：忙态受控命令报错留稿不执行（/vim /themes /delete）；非受控 /status 照常开；run 收场门开（修前红：忙态 /vim 即刻翻转）', async () => {
    const { entry, io, release } = await rigBusy(rigDir('tui-gate-data-'), rigDir('tui-gate-ws-'));
    io.send('/vim\r');
    await until(() => io.output.includes("'/vim' 在任务进行中不可用")); // 错误行措辞真源 = 07 L288 批注
    expect(io.output).not.toContain('模态编辑已开'); // 未执行
    io.send('x'); // 续键重画——草稿保留可证（非清稿后回填）
    await until(() => stripAnsi(io.output).includes('/vimx'));
    io.send('\x15'); // 清稿
    io.send('/themes\r');
    await until(() => io.output.includes("'/themes' 在任务进行中不可用"));
    io.send('\x15');
    io.send('/delete\r'); // /delete ↔ codex Delete 取 false（确认视图不达）
    await until(() => io.output.includes("'/delete' 在任务进行中不可用"));
    expect(io.output).not.toContain('将删除：');
    io.send('\x15');
    io.send('/status\r'); // 非受控（Status 在 Codex true 组）：忙态照常开
    await until(() => io.output.includes('状态汇总'));
    io.send('q'); // 收副屏
    await until(() => io.output.includes('\x1b[?1049l'));
    release(); // 首 run 放行 → run 收场
    const mark = io.output.length;
    await until(() => io.output.slice(mark).includes(IDLE_HINT)); // 进度闲态（门开锚——与门同账）
    io.send('/vim\r');
    await until(() => io.output.includes('模态编辑已开')); // 门开：同词即执行
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/notify-test 命令面核定（07 篇 L282 落码注 + L288 R27 映射）：本地拦截、任务门缺省 true——在飞 run 期间照可用（不入「写会话 / 触发 run 类」）；带参形用法 fail-loud 不穿透', async () => {
    const { entry, io, release } = await rigBusy(rigDir('tui-notify-test-data-'), rigDir('tui-notify-test-ws-'));
    // 注册面（本 rig 装配真身捕获）：localCommands 在册且无 availableDuringTask:false（R27 false 组
    // 无此词——规范「不入任务门映射表的写会话 / 触发 run 类」）
    const registered = commandSurfaceCapture.localCommands?.find((cmd) => cmd.name === 'notify-test');
    expect(registered).toBeDefined();
    expect(registered?.availableDuringTask).not.toBe(false);
    let mark = io.output.length;
    io.send('/notify-test\r');
    // 回执三形之一必落屏（载波随 rig 终端环境而定——rig 零通知环境即「未能发出」形）；
    // 门未拦 = 不出任务门错误行
    await until(() => /测试通知(已排程|未能发出|已发出)/.test(stripAnsi(io.output.slice(mark))));
    expect(io.output.slice(mark)).not.toContain("'/notify-test' 在任务进行中不可用");
    // 带参形：用法 fail-loud（error 档——与 /exit 同律）、不执行、不穿透进消息
    mark = io.output.length;
    io.send('/notify-test now\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('/notify-test 不带参数（'));
    release();
    await until(() => io.output.includes(IDLE_HINT));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/notify-test 命令面：静态补全源与 /help 命令册在场（TUI 本地命令族——三源合流）', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-notify-test-help-data-'), rigDir('tui-notify-test-help-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    // 补全源：真装配的 localCommands 表经 commandItems（静态补全源单源）投影——/notify- 前缀含 /notify-test
    // （弹层本体走 async 防抖——补全源在场性以纯函数面锁，/se 腿已锁弹层到源的同路）
    const localCommands = commandSurfaceCapture.localCommands ?? [];
    expect(localCommands.some((cmd) => cmd.name === 'notify-test')).toBe(true);
    expect(commandItems(localCommands, 'notify-').map((item) => item.label)).toEqual(['/notify-test']);
    // /help 命令册：整册一屏可见（终端拉高——/delete 腿同形 120 行）——/notify-test 在列
    io.rows = 120;
    io.emitResize();
    await tick();
    const mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    expect(stripAnsi(io.output.slice(mark))).toContain('/notify-test');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R06：未识别命令即时提示 + 草稿还原 + 不入召回史 + 不送模型；带参同处置；行首空白 / 路径起手照常送模型（修前红：现落 onSubmit 兜底进模型）', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('tui-unknown-data-'), rigDir('tui-unknown-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    io.send('/claer\r');
    await until(() => io.output.includes("未识别命令 '/claer'"));
    expect(io.output).toContain('输入 / 查看命令列表'); // 指路段（§4.4 律二出路句）
    expect(faux.state.callCount).toBe(0); // 不送模型
    io.send('x');
    await until(() => stripAnsi(io.output).includes('/claerx')); // 草稿还原（续键重画全文）
    io.send('\x15'); // 清稿
    io.send('\x1b[A'); // ↑ 无可召回（未识别词不入召回史）
    await tick();
    io.send('\r'); // 空稿 enter 无事——史空稿空
    await tick();
    expect(faux.state.callCount).toBe(0);
    io.send('/claer foo "bar baz"\r'); // 带空格实参同处置（不设带实参豁免）
    await until(() => io.output.includes("未识别命令 '/claer'"));
    expect(faux.state.callCount).toBe(0);
    io.send('\x15');
    // 行首空白起手 → 非命令尝试 → 照常送模型（trim 后稿面 '/claer' 上行）；
    // 锚窗自提交前取（闲态 footer 教学文案随 run 收场回归——忙态帧无该段）
    let mark = io.output.length;
    io.send(' /claer\r');
    await until(() => faux.state.callCount >= 1);
    await until(() => stripAnsi(io.output.slice(mark)).includes('› /claer')); // 用户块回声
    await until(() => io.output.slice(mark).includes(IDLE_HINT));
    // 路径起手（命令名含 /）→ 非命令尝试 → 照常送模型
    mark = io.output.length;
    io.send('/usr/bin/env FOO=1 cmd\r');
    await until(() => faux.state.callCount >= 2);
    await until(() => stripAnsi(io.output.slice(mark)).includes('/usr/bin/env'));
    expect(io.output).not.toContain("未识别命令 '/usr"); // 路径起手不报未识别
    // 已注册命令带前导空白同律（R06 裁定——主控：对本地命令族与通道命令族一律
    // 成立）：` /status` 不开状态页、整稿送模型（修前红：trim 后照常执行）
    mark = io.output.length;
    io.send(' /status\r');
    await until(() => faux.state.callCount >= 3);
    await until(() => stripAnsi(io.output.slice(mark)).includes('› /status')); // 用户块回声
    expect(io.output.slice(mark)).not.toContain('状态汇总'); // 状态页未开
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R06②：/quit 是 /exit 的隐藏别名——键入即退出；/help 命令册与补全源不列', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-quit-data-'), rigDir('tui-quit-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    // 终端拉高（几何可设——resize 重算）：命令册 ~45 行 + 键位册同量，整册一屏
    // 可见才可在单帧内断言册尾词条（/exit 在本地族 + 退出词末段）
    io.rows = 120;
    io.emitResize();
    await tick();
    let mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    const helpFrame = stripAnsi(io.output.slice(mark));
    expect(helpFrame).toContain('/exit'); // 正名在册
    expect(helpFrame).not.toContain('/quit'); // 隐藏别名不列（册首帧 + 册尾帧皆无）
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    mark = io.output.length;
    io.send('/qu'); // 前缀补全——弹层不供给隐藏别名
    await tick();
    await tick();
    expect(stripAnsi(io.output.slice(mark))).not.toContain('/quit');
    io.send('\x15');
    io.send('/quit\r');
    expect(await entry).toBe(0); // 键入即生效——与 /exit 同一退出路
  });

  it('R11：/delete 直达删除确认锚当前会话（复用 /sessions 确认视图）；确认后复焦回执；补全与 /help 词条随增；零事件会话诚实拒（修前红：无 /delete 命令）', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('tui-delete-data-'), rigDir('tui-delete-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    // 零事件会话无库行——诚实拒不开屏
    io.send('/delete\r');
    await until(() => io.output.includes('没有可删除的内容'));
    expect(io.output).not.toContain('将删除：');
    // 一问后有库行 → 直达确认视图锚当前会话（/sessions d 键同一确认视图）
    let mark = io.output.length;
    io.send('一问\r');
    await until(() => faux.state.callCount >= 1);
    await until(() => io.output.slice(mark).includes(IDLE_HINT)); // run 收场（会话有库行——门同账的进度闲态锚）
    mark = io.output.length;
    io.send('/delete\r');
    await until(() => io.output.includes('将删除：'));
    expect(io.output.slice(mark)).toContain('不可恢复'); // 规范明文案（05 §2.5 定形注①）
    expect(io.output.slice(mark)).toContain('enter 确认删除');
    expect(io.output.slice(mark)).not.toContain('enter 切换'); // 非清单态直开
    io.send('q'); // 确认视图内 q 取消 → 清单态 → Ctrl+C 回主屏（R10/R183 列表态裸 q 归搜索输入）
    await until(() => io.output.slice(mark).includes('enter 切换'));
    io.send('\x03');
    await until(() => io.output.includes('\x1b[?1049l'));
    // 补全与 /help 词条随增（补全源与命令册两消费面）——终端拉高整册一屏可见
    io.rows = 120;
    io.emitResize();
    await tick();
    mark = io.output.length;
    io.send('/del');
    await until(() => stripAnsi(io.output.slice(mark)).includes('/delete'));
    io.send('\x15');
    mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    expect(stripAnsi(io.output.slice(mark))).toContain('/delete');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    // 确认删除 → 编排复用（05 §2.5 六步）→ 复焦回执（归一根无会话 → 新会话）
    mark = io.output.length;
    io.send('/delete\r');
    // 开屏是异步的（首拉清单后开副屏）——锚窗取新鲜切片（全文 includes 会命中上一次
    // 确认帧的旧字节，enter 就会抢在副屏开出来之前发到主屏）
    await until(() => io.output.slice(mark).includes('将删除：'));
    io.send('\r');
    // deleted → 就地滤行回清单（唯一会话被删 = 空清单诚实空态头行）
    await until(() => io.output.slice(mark).includes('无会话'));
    io.send('\x03'); // 回主屏——停屏缓冲补吐（删除回执 + 复焦回执；列表态退出走 Esc / Ctrl+C）
    await until(() => io.output.includes('已删除会话'));
    await until(() => io.output.includes('当前会话已被删除——已切到新会话')); // R11 复焦回执措辞真源 = 07 L308 批注
    io.send('\x04');
    expect(await entry).toBe(0);
  });
  it('R27④：hidden 位只从命令册类消费面隐去——通道命令带 hidden=true 时补全源与 /help 命令册不列、键入即生效（修前红：无按位过滤照常列）', async () => {
    let stack!: ConversationStack;
    const { entry, io } = await rigEntry(rigDir('tui-hidden-data-'), rigDir('tui-hidden-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
      onStack: (s) => {
        stack = s;
      },
    });
    await until(() => io.output.includes(FOOTER_READY));
    stack.channels.registerCommand(
      'probe-x',
      () => stack.channels.notify(stack.channels.focusedId ?? '', '隐藏探针已执行'),
      '隐藏探针（不应出现在补全与帮助）',
      { hidden: true },
    );
    stack.channels.registerCommand('probe-y', () => undefined, '可见对照探针'); // 同前缀可见对照——弹层渲染落定锚
    stack.channels.registerCommand('alias-probe', () => undefined, '别名探针', { aliases: ['aprobe'] });
    // 补全源：弹层有防抖——以同前缀可见对照项出现为「弹层已渲染」锚，再断言隐藏项缺席
    let mark = io.output.length;
    io.send('/probe');
    await until(() => stripAnsi(io.output.slice(mark)).includes('/probe-y')); // 对照项在场 = 弹层已落定
    expect(stripAnsi(io.output.slice(mark))).not.toContain('/probe-x'); // hidden 位过滤
    io.send('\x15');
    mark = io.output.length;
    io.send('/aprob');
    await until(() => stripAnsi(io.output.slice(mark)).includes('/alias-probe')); // 正名在场
    expect(stripAnsi(io.output.slice(mark))).not.toMatch(/\/aprobe(?![a-z-])/); // 别名键不供给
    io.send('\x15');
    // /help 命令册：整册一屏可见（终端拉高）——隐藏命令不列、可见命令照列
    io.rows = 120;
    io.emitResize();
    await tick();
    mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    const frame = stripAnsi(io.output.slice(mark));
    expect(frame).not.toContain('/probe-x');
    expect(frame).toContain('/probe-y'); // 非隐藏命令照列
    expect(frame).toContain('/alias-probe'); // 正名照列
    expect(frame).not.toMatch(/\/aprobe(?![a-z-])/); // 别名键不列
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));
    // 键入即生效：隐藏不拦截分发；别名随主名条目分发
    io.send('/probe-x\r');
    await until(() => io.output.includes('隐藏探针已执行'));
    io.send('/aprobe\r');
    await tick();
    await tick();
    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

describe('权限档确认与 /permissions（2026-12-02 TUI 对标 Codex 批 Wave 1b——R03 danger 档确认 / R39 /permissions 统一权限弹层）', () => {
  /** 就绪门：footer 三行栈首画（起屏完成） */
  const FOOTER_READY = '工作区写 · ';
  /** danger 确认闸标题锚（07 §4.1 L322 翻档注钉死句） */
  const CONFIRM_TITLE = '启用无沙箱模式？';
  /** 统一权限弹层标题锚（07 §4.1 L288 R39 批注） */
  const PICKER_TITLE = '更新模型权限';
  /** 副屏出屏锚（末次收屏后主屏回显） */
  const ALT_LEAVE = '\x1b[?1049l';
  /** 在飞锚：件 7 OSC 进度序列忙态 */
  const BUSY_HINT = '\x1b]9;4;3\x07';

  /** 主屏回显等待：自 mark 起副屏出屏序计数达 n（picker 收 + confirm 收 = 2） */
  const waitAltLeaveCount = (io: FakeTerminalIO, mark: number, n: number): Promise<void> =>
    until(() => io.output.slice(mark).split(ALT_LEAVE).length - 1 >= n);

  it('R03 路①（弹层选定 danger）：先弹确认——未确认不切档；缺省 enter = 取消 → 留原档 + 回执；footer 档位段不动（修前红：选定即切 danger）', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r03-p1-data-'), rigDir('tui-r03-p1-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/permissions\r');
    await until(() => io.output.slice(mark).includes(PICKER_TITLE));
    io.send('\x1b[4~'); // End → danger 行
    io.send('\r'); // 选定 danger → 应先弹确认
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
    expect(io.output.slice(mark)).not.toContain('沙箱模式：danger'); // 未确认不切档
    expect(io.output.slice(mark)).not.toContain('YOLO');
    mark = io.output.length;
    io.send('\r'); // 缺省光标落「取消」——enter 即取消
    await until(() => io.output.slice(mark).includes('已取消')); // 取消回执
    await waitAltLeaveCount(io, mark, 1);
    await until(() => io.output.slice(mark).includes(FOOTER_READY)); // 回主屏——footer 档位段原档
    expect(io.output.slice(mark)).not.toContain('沙箱模式：danger');
    expect(io.output.slice(mark)).not.toContain('无沙箱 · ');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R03 路①（弹层选定 danger）：↓ + enter = 确认 → 进档且回执正确（sandboxModeReceipt 单源）+ footer 换「无沙箱」/YOLO', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r03-p2-data-'), rigDir('tui-r03-p2-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/permissions\r');
    await until(() => io.output.slice(mark).includes(PICKER_TITLE));
    io.send('\x1b[4~');
    io.send('\r');
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
    expect(io.output.slice(mark)).not.toContain('沙箱模式：danger');
    mark = io.output.length;
    io.send('\x1b[B'); // ↓ → 是，仍要继续
    io.send('\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('danger')));
    expect(stripAnsi(io.output.slice(mark))).toContain('沙箱模式：danger（即刻生效于后续工具调用）');
    await until(() => stripAnsi(io.output.slice(mark)).includes('无沙箱 · ')); // footer 沙箱段换词
    expect(stripAnsi(io.output.slice(mark))).toContain('YOLO'); // 行1 模式词同源换词
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R03 路②（shift+tab 循环到 danger）：先弹确认——esc 取消留原档；再循环 ↓ enter 确认进档；从 danger 循环到 read-only 不弹确认（修前红：循环即切 danger）', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r03-c1-data-'), rigDir('tui-r03-c1-ws-'));
    await until(() => stripAnsi(io.output).includes('工作区写')); // footer 就绪门
    let mark = io.output.length;
    io.send('\x1b[Z'); // shift+tab：workspace-write → danger 候选
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE)); // 确认闸先弹
    expect(stripAnsi(io.output.slice(mark))).not.toContain('沙箱模式：danger');
    expect(stripAnsi(io.output.slice(mark))).not.toContain('YOLO');
    mark = io.output.length;
    io.send('\x1b'); // esc = 取消
    await until(() => io.output.slice(mark).includes('已取消'));
    await waitAltLeaveCount(io, mark, 1);
    await until(() => stripAnsi(io.output.slice(mark)).includes(FOOTER_READY)); // 留原档
    expect(stripAnsi(io.output.slice(mark))).not.toContain('无沙箱 · ');
    mark = io.output.length;
    io.send('\x1b[Z'); // 再循环 → 确认闸
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
    io.send('\x1b[B'); // ↓ → 是，仍要继续
    io.send('\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('danger')));
    await until(() => stripAnsi(io.output.slice(mark)).includes('YOLO'));
    // danger → read-only（SANDBOX_MODES 词序环回）：切回不弹确认、直切
    mark = io.output.length;
    io.send('\x1b[Z');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('read-only')));
    expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE);
    await until(() => stripAnsi(io.output.slice(mark)).includes('计划')); // MODE_SHORT read-only
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R39 弹层：标题「更新模型权限」+ 三档行 + 当前项「（当前）」+ danger 警示语 + 审批策略行与预设；q 收屏', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r39-p-Data-'), rigDir('tui-r39-p-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    // R190 起审批策略行列三值与来源（整行约 103 列）——预设尾段在缺省 100 列下被
    // fitLine 收口；本测锁「预设名全列」，扩到 120 列（窄窗收口形由
    // permissions-picker 测试锁——必列项排前保全）
    io.columns = 120;
    io.emitResize();
    const mark = io.output.length;
    io.send('/permissions\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(PICKER_TITLE));
    const frame = stripAnsi(io.output.slice(mark));
    expect(frame).toContain('workspace-write (current)'); // 当前项 (current) 后缀（B8 / R165）
    expect(frame).toContain('read-only');
    expect(frame).toContain('danger');
    expect(frame).toContain('无沙箱——任何命令直跑宿主'); // danger 行警示语（07 L322 钉死句）
    expect(frame).toContain('审批策略：ask'); // 审批策略行（boot 解析值——缺省 ask）
    expect(frame).toContain('conservative / balanced / open'); // 预设名单源 APPROVAL_PRESETS
    expect(frame).toContain('enter 选定');
    expect(frame).toContain('esc 返回');
    expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // 贴底设置面板零 1049
    const closeMark = io.output.length;
    io.send('q');
    await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
    expect(io.output.slice(closeMark)).not.toContain(ALT_LEAVE);
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R39 内联成功：/permissions read-only 直切回执（不开弹层）；/permissions danger 内联形同门——先弹确认，esc 留原档，↓ enter 进档', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r39-i1-data-'), rigDir('tui-r39-i1-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/permissions read-only\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('read-only')));
    expect(io.output.slice(mark)).not.toContain(PICKER_TITLE); // 内联形不开弹层
    mark = io.output.length;
    io.send('/permissions danger\r'); // 内联进 danger——同门
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
    expect(stripAnsi(io.output.slice(mark))).not.toContain('沙箱模式：danger');
    mark = io.output.length;
    io.send('\x1b'); // 取消
    await until(() => io.output.slice(mark).includes('已取消'));
    await waitAltLeaveCount(io, mark, 1);
    await until(() => stripAnsi(io.output.slice(mark)).includes('只读 · ')); // 留原档 read-only
    mark = io.output.length;
    io.send('/permissions danger\r');
    await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
    io.send('\x1b[B');
    io.send('\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('danger')));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R39 内联用法错：未知档 / 未知策略 / 多余参数 → 回执带可用清单 + 还原草稿（续键重画全文）+ 不送模型；修正后同稿可过', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('tui-r39-i2-data-'), rigDir('tui-r39-i2-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/permissions bogus\r');
    await until(() => io.output.slice(mark).includes('未知权限档「bogus」'));
    expect(io.output.slice(mark)).toContain('read-only | workspace-write | danger'); // 可用清单
    expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // 不进确认闸
    expect(faux.state.callCount).toBe(0); // 不送模型
    mark = io.output.length;
    io.send('x'); // 还原草稿——续键重画全文
    await until(() => stripAnsi(io.output.slice(mark)).includes('bogusx'));
    io.send('\x15');
    mark = io.output.length;
    io.send('/permissions danger --approval-policy=nope\r');
    await until(() => io.output.slice(mark).includes('未知审批策略「nope」'));
    expect(io.output.slice(mark)).toContain('ask | on-request | auto-approve | never'); // 可用清单四值（R190 三值 + 2026-12-07 auto-approve）
    expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // 校验失败整笔不执行——档位亦不进确认闸
    mark = io.output.length;
    io.send('y');
    await until(() => stripAnsi(io.output.slice(mark)).includes('nopey'));
    io.send('\x15');
    mark = io.output.length;
    io.send('/permissions danger extra\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('用法：/permissions'));
    expect(faux.state.callCount).toBe(0);
    // R68 生产路 raw 透传：未闭合引号触发 unclosed-quote 中文拒载并保留草稿、不进确认闸
    io.send('\x15');
    mark = io.output.length;
    io.send('/permissions danger --approval-policy "never\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('引号不闭合'));
    expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE);
    expect(faux.state.callCount).toBe(0);
    // 修正后同稿可过：ctrl+u 清稿 → 合法形直切
    io.send('\x15');
    mark = io.output.length;
    io.send('/permissions workspace-write\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('workspace-write')));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R39 审批策略参数（2026-12-05 YOLO 线 Stage 1 两路并写翻档）：--approval-policy=never 先写会话事件（即刻生效）再写 settings.json（以后启动的默认值）+ 回执两段；弹层审批策略行读会话现值（来源：本会话内切换）', async () => {
    const dataDir = rigDir('tui-r39-pol-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-pol-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBeUndefined(); // 写前：键缺席（缺省 ask）
      let mark = io.output.length;
      io.send('/permissions --approval-policy=never\r'); // 只给策略不给档——档位不动
      await until(() => squash(io.output.slice(mark)).includes('审批策略：never（即刻生效于后续工具调用）'));
      // 回执两段定句（07 §4.1 L322 本日批注 ③）：会话半边 + 写盘半边；旧句「下次启动」退役
      expect(squash(io.output.slice(mark))).toContain(
        squash('审批策略：never（即刻生效于后续工具调用）；已写入 settings.json，作为以后启动的默认值'),
      );
      expect(stripAnsi(io.output.slice(mark))).not.toContain('下次启动');
      expect(squash(io.output.slice(mark))).not.toContain(squash(sandboxModeReceipt('danger')));
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('never'); // 落盘（以后启动的默认值）
      // 会话事件 durable（重放即恢复——写入者恒写 source explicit）
      const stack = stacks[0]!;
      const policyEvents = stack
        .driverOf(stack.channels.focusedId!)!
        .session.events()
        .filter((event) => event.type === 'session/approval-policy');
      expect(policyEvents.map((event) => event.data)).toEqual([{ policy: 'never', source: 'explicit' }]);
      // 弹层审批策略行读会话现值 + 来源词（04 §9 L352 ①：explicit → 「本会话内切换」）
      mark = io.output.length;
      io.send('/permissions\r');
      await until(() => squash(io.output.slice(mark)).includes('审批策略：ask|on-request|auto-approve|never（当前）')); // 值域四值
      expect(squash(io.output.slice(mark))).toContain('来源：本会话内切换');
      const closeMark = io.output.length;
      io.send('q');
      await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
      expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('R190 内联 --approval-policy=on-request 两路并写：会话事件 + settings.json + 回执两段；弹层行当前标记落 on-request、来源 = 本会话内切换、列全三值；弹层无「替我批准」行（R149）', async () => {
    const dataDir = rigDir('tui-r190-pol-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r190-pol-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      let mark = io.output.length;
      io.send('/permissions --approval-policy=on-request\r');
      await until(() => squash(io.output.slice(mark)).includes('审批策略：on-request（即刻生效于后续工具调用）'));
      expect(squash(io.output.slice(mark))).toContain(
        squash('审批策略：on-request（即刻生效于后续工具调用）；已写入 settings.json，作为以后启动的默认值'),
      );
      expect(stripAnsi(io.output.slice(mark))).not.toContain('下次启动/新装配生效'); // 旧生效时点句退役
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('on-request'); // 落盘
      // 弹层：当前值读会话现值（修前红：boot 解析值仍 ask、当前标记落 ask）、来源 = 会话事件 source 词
      mark = io.output.length;
      io.send('/permissions\r');
      await until(() => squash(io.output.slice(mark)).includes('审批策略：ask|on-request（当前）|auto-approve|never')); // 值域四值
      const frame = stripAnsi(io.output.slice(mark));
      expect(frame).toContain('来源：本会话内切换');
      // R149：弹层维持三行结构——无「替我批准」自动审核行
      expect(frame).not.toContain('替我批准');
      expect(frame.toLowerCase()).not.toContain('approve for me');
      const closeMark = io.output.length;
      io.send('q');
      await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
      expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【码面冷读补锁 F-2】内联形「等值选定照写」（07 §4.1 L322 主控补充注 ③——显式选择是有语义的写入而非无变化）：与启动默认值同值 / 同值再选 / settings.json 与会话现值脱钩——三形都照写会话事件 + settings.json + 回执两段', async () => {
    const dataDir = rigDir('tui-r39-same-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-same-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const policyEvents = () =>
        stack
          .driverOf(stack.channels.focusedId!)!
          .session.events()
          .filter((event) => event.type === 'session/approval-policy')
          .map((event) => event.data);
      const receipt = '审批策略：ask（即刻生效于后续工具调用）；已写入 settings.json，作为以后启动的默认值';
      // 形一：与启动默认值同值（settings.json 无键 = 默认 ask、会话零策略事件）——仍是显式选定
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBeUndefined();
      expect(policyEvents()).toEqual([]);
      let mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(receipt))); // 回执两段整句照出
      expect(policyEvents()).toEqual([{ policy: 'ask', source: 'explicit' }]); // 第一条会话事件
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('ask'); // 持久默认值落 ask
      // 形二：同值再选（会话现值已是 ask）——第二条会话事件照落、回执照出（Stage 2「等值显式选定改写
      // 恢复基线」的语义载体；变异「末条事件等值即 return」在此必红）
      mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(receipt)));
      expect(policyEvents()).toEqual([
        { policy: 'ask', source: 'explicit' },
        { policy: 'ask', source: 'explicit' },
      ]);
      // 形三：会话现值 = ask 而 settings.json 键被手编抹掉（持久默认值与现值脱钩）——等值选定把
      // settings.json 落回 ask
      writeFileSync(join(dataDir, SETTINGS_BASENAME), '{}');
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBeUndefined();
      mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(receipt)));
      expect(policyEvents()).toHaveLength(3);
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('ask');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红】内联形执行序先策略后档位 + danger 经 R03：策略事件先落（取消不回滚）、确认后档位事件后落；同会话下一工具调用起免问（用户真机「切了就不问」）', async () => {
    const dataDir = rigDir('tui-r39-order-data-');
    const ws = rigDir('tui-r39-order-ws-');
    const stacks: ConversationStack[] = [];
    const { entry, io, faux } = await rigEntry(dataDir, ws, {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const tierEvents = () =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy');
      // 直接切档形（无 R03 闸）——执行序先策略后档位的可观测形：策略事件先于档位事件落账、回执先策略
      // 后档位（danger 形下档位事件迟至确认才落、两序不可分辨——变异自证 M32 存活后补锁）
      let mark = io.output.length;
      io.send('/permissions read-only --approval-policy=ask\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(tierEvents().map((event) => event.type)).toEqual(['session/approval-policy', 'sandbox/mode']);
      const directFrame = squash(io.output.slice(mark));
      // Phase 0 P0-B：flush 同帧内先落固定区（setStatus 档位回执）再落瞬时行（notify 策略回执），
      // 执行序由上方 tierEvents 持久化日志锁定；帧面锁定两份回执均完整呈现
      expect(directFrame).toContain(squash('审批策略：ask（即刻生效于后续工具调用）'));
      expect(directFrame).toContain(squash(sandboxModeReceipt('read-only')));
      // 复位 workspace-write（后续 danger 步骤的基线——非 danger 进 danger 仍经 R03）；此后只看新增事件
      mark = io.output.length;
      io.send('/permissions workspace-write\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('workspace-write'))));
      const base = tierEvents().length;
      const tierEventsSince = () => tierEvents().slice(base);
      mark = io.output.length;
      io.send(`/permissions danger --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`); // 显式值 = 配对目标（无变化形仍配对写——规范冷读 S01 §9.3）
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      // 先策略：策略事件已落（R03 闸之前——会话半边即刻生效）；档位事件未落
      expect(tierEventsSince().map((event) => event.type)).toEqual(['session/approval-policy']);
      expect(JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).approvalPolicy).toBe(
        MODE_PAIR_APPROVAL_POLICY,
      ); // settings 半边同先于档位落盘
      mark = io.output.length;
      io.send('\x1b'); // 取消——档位不切，策略半边不回滚（两旋钮互不回滚沿旧）
      await until(() => stripAnsi(io.output.slice(mark)).includes('已取消'));
      // 策略回执随主屏重绘可见（弹层期主屏瞬时行被副屏覆盖——收层后 persist 档重绘）
      await until(() =>
        stripAnsi(io.output.slice(mark)).includes(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（即刻生效于后续工具调用）`),
      );
      expect(tierEventsSince().map((event) => event.type)).toEqual(['session/approval-policy']);
      // 再档位：仍在 workspace-write（上一步取消未切）再选 danger 仍经 R03；确认后档位事件后落
      mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b[B');
      io.send('\r');
      await until(() => io.output.slice(mark).includes(sandboxModeReceipt('danger')));
      // 2026-12-07 YOLO 模式对 Stage 2b-② 断言随改（07 L322 本日批注 ②）：纯档位形经 R03 确认 → 确认回调
      // 成对写——第三笔 = 配对事件（现值已是 on-request 的无变化形仍配对写，source mode-pair——规范冷读 S01 §9.3）
      expect(tierEventsSince().map((event) => [event.type, event.data])).toEqual([
        ['session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'explicit' }],
        ['sandbox/mode', { mode: 'danger' }],
        ['session/approval-policy', { policy: MODE_PAIR_APPROVAL_POLICY, source: 'mode-pair' }],
      ]);
      // 同会话下一工具调用起免问：配对目标 × danger × 沙箱内写 → 零审批面板、工具真执行、放行章 policy-auto-approve
      //（修前红：内联形只写 settings.json、本会话仍 ask——首个工具调用即弹审批）
      faux.setResponses([
        () =>
          ({
            role: 'assistant',
            content: [
              { type: 'toolCall', id: 't-ap-inline', name: 'write', arguments: { path: 'n-ap.txt', content: 'free' } },
            ],
            usage: NO_USAGE,
            stopReason: 'toolUse',
            timestamp: 1,
          }) as unknown as PiAssistantMessage,
        () => messageOf(),
      ]);
      mark = io.output.length;
      io.send('写文件\r');
      // 工具真执行（被问则无应答永不落盘）——内容到位为判（建文件与写内容间的瞬态不取）
      await until(() => {
        try {
          return readFileSync(join(ws, 'n-ap.txt'), 'utf8') === 'free';
        } catch {
          return false;
        }
      });
      expect(stripAnsi(io.output.slice(mark))).not.toContain('要进行以下修改吗？'); // 无审批面板
      expect(readFileSync(join(ws, 'n-ap.txt'), 'utf8')).toBe('free');
      await until(() => faux.state.callCount >= 2); // 二轮收口
      expect(
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'approval/asked'),
      ).toHaveLength(0); // 无审批对
      expect(
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'gate/decision')
          .map((event) => (event.data as { reason: string }).reason),
      ).toContain('policy-auto-approve');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红】内联形 settings.json 坏形：回执「…格式异常，未保存为默认值——修复该文件后重试 /permissions <档> --approval-policy=…」且会话半边已生效（档位照切）；无档位形重试句省略档位段', async () => {
    const dataDir = rigDir('tui-r39-bad-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ broken json'); // 文件级坏形（读侧 warn 降级视同缺席、写侧拒）
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-bad-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      let mark = io.output.length;
      io.send('/permissions workspace-write --approval-policy=never\r');
      await until(() => squash(io.output.slice(mark)).includes('格式异常，未保存为默认值'));
      // 回执整句（终端折行断字——去空白比对）
      expect(squash(io.output.slice(mark))).toContain(
        squash(
          '审批策略：never（即刻生效于后续工具调用）；settings.json 格式异常，未保存为默认值——修复该文件后重试 /permissions workspace-write --approval-policy=never',
        ),
      );
      // 会话半边已生效（事件落账）+ 档位照切（两旋钮互不回滚——写盘被拒不挡档位切换）
      expect(
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'session/approval-policy')
          .map((event) => event.data),
      ).toEqual([{ policy: 'never', source: 'explicit' }]);
      expect(squash(io.output.slice(mark))).toContain(squash(sandboxModeReceipt('workspace-write')));
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe('{ broken json'); // 坏文件不被覆写扩大破坏
      // 无档位形：重试句省略档位段
      mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r');
      await until(() => squash(io.output.slice(mark)).includes('修复该文件后重试/permissions--approval-policy=ask'));
      expect(squash(io.output.slice(mark))).not.toContain('--approval-policy=ask--approval-policy');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红】内联形无数据目录（:memory: 运行态）：会话半边已生效 + 「当前运行环境没有数据目录，未保存为默认值」', async () => {
    const ws = rigDir('entry-r39-memory-ws-');
    const faux = fauxProvider({ provider: 'faux-mem', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    let stack!: ConversationStack;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      memory: true,
      providers: [faux.provider],
      model: 'faux-mem/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_MEM_API_KEY: 'k' },
      onStack: (s) => {
        stack = s;
      },
    });
    try {
      await io.ready();
      io.output = '';
      io.send('/permissions --approval-policy=on-request\r');
      await until(() =>
        squash(io.output).includes(
          '审批策略：on-request（即刻生效于后续工具调用）；当前运行环境没有数据目录，未保存为默认值',
        ),
      );
      // 会话半边已生效：会话事件落账（纯 memory 形亦有会话日志——重放即恢复的载体在会话流非数据目录）
      const sid = stack.channels.focusedId!;
      expect(
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'session/approval-policy')
          .map((event) => event.data),
      ).toEqual([{ policy: 'on-request', source: 'explicit' }]);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('R190：settings.json approvalPolicy=on-request 为 boot 胜者——弹层审批策略行当前标记落在 on-request、来源 = settings.json', async () => {
    const dataDir = rigDir('tui-r190-boot-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'on-request' }));
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r190-boot-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    const mark = io.output.length;
    io.send('/permissions\r');
    await until(() =>
      stripAnsi(io.output.slice(mark)).includes('审批策略：ask | on-request（当前） | auto-approve | never'),
    ); // 值域四值
    const frame = stripAnsi(io.output.slice(mark));
    expect(frame).toContain('来源：settings.json（保存的默认值）');
    const closeMark = io.output.length;
    io.send('q');
    await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
    expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('【码面冷读补锁 F-3】/permissions 摘要行策略读位的读失败降级（05 §1.1 行主控补充注 ②「面板错误回执」）：坏词策略事件下回执「审批策略读取失败：APPROVAL_POLICY_INVALID：」且弹层不开——无标题帧、无副屏进入序、不拿启动值冒充现值', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-polbad-data-'), rigDir('tui-r39-polbad-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      // 会话日志直写坏词策略事件（append 面校验之外的形——日志坏行 / 异源写入；fold 全量正扫 fail-loud）
      stack
        .driverOf(stack.channels.focusedId!)!
        .session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const mark = io.output.length;
      io.send('/permissions\r');
      // 开屏与回执在同一次同步调用内定夺——等「回执」或「弹层标题」任一在场再断言（变异下弹层
      // 抢占画面时回执画不出来——谓词取或，红才落在下面「弹层不该开」的显式断言上而非轮询超时）
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          io.output.slice(mark).includes(PICKER_TITLE),
      );
      await tick();
      await tick();
      // 回执：BaseError 码直呈（foldErrorText 折面单源——与档位面「沙箱模式读取失败：」同形）
      const readFailFrame = squash(io.output.slice(mark));
      expect(readFailFrame).toContain(squash('审批策略读取失败：APPROVAL_POLICY_INVALID：'));
      expect(readFailFrame).toContain('审批策略无效');
      // 回执级别锁（2026-12-05 码面冷读四轮——甲路 G-1 / 乙路 C2）：error 级标（符号取 tui-backend NOTIFY_SYMBOLS
      // 表——该位级别规范未钉、锁现状：与同函数档位面读失败降级同为 error）
      expect(readFailFrame).toContain(squash(`${notifySymbolOf('error')} 审批策略读取失败：`));
      for (const other of ['info', 'warn'] as const) {
        expect(readFailFrame).not.toContain(squash(`${notifySymbolOf(other)} 审批策略读取失败：`));
      }
      // 不开屏
      expect(io.output.slice(mark)).not.toContain(PICKER_TITLE); // 无弹层标题帧
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // 无副屏进入序
      expect(stripAnsi(io.output.slice(mark))).not.toContain('审批策略：ask'); // 不拿启动值冒充现值
      // 主屏完好——回执后 ctrl+d 干净退出（弹层未开则无占用降级、无悬屏）
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红——码面冷读二轮 O4】坏词会话的内联形读失败形（07 §4.1 L322 主控裁定注 ④）：写前读会话现值失败 → 不写会话事件、不写 settings.json，回执「审批策略读取失败：{折因}——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试」（不称即刻生效）；纯档位形不写策略、不受拦截', async () => {
    const dataDir = rigDir('tui-r39-polread-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-polread-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      // 先合法切一次：settings.json 落 on-request——后续「不写盘」以文件字节前后一致为判
      let mark = io.output.length;
      io.send('/permissions --approval-policy=on-request\r');
      await until(() => squash(io.output.slice(mark)).includes(squash('已写入 settings.json，作为以后启动的默认值')));
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('on-request');
      const settingsBefore = readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8');
      // 会话日志直写坏词策略事件（日志坏行 / 异源写入形——append 面校验之外；fold 全量正扫 fail-loud、
      // 执法面 fail-closed）：此后本会话读不出现值，任何合法再选都无从「即刻生效」
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      expect(eventsOf('session/approval-policy')).toHaveLength(2);
      // 内联形：写前读失败 → 读失败形回执、两路都不写（修前红：回执照称「即刻生效」、事件 +1、
      // settings.json 被改写——乙路 O4）。等待锚取新旧两形共有的「审批策略」行首段，红落在显式断言上
      mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          squash(io.output.slice(mark)).includes(squash('审批策略：ask（即刻生效于后续工具调用）')),
      );
      await tick();
      await tick();
      const tail = squash(io.output.slice(mark));
      const at = tail.lastIndexOf(squash('审批策略读取失败：'));
      expect(at).toBeGreaterThan(-1); // 读失败形回执在场（修前红：只有「审批策略：ask（即刻生效…」成功形）
      const after = tail.slice(at);
      expect(after).toContain(squash('审批策略读取失败：APPROVAL_POLICY_INVALID：')); // 折因 = 既有折因函数（码直呈）
      expect(after).toContain('审批策略无效'); // …+ 人读文单行
      expect(after).toContain(squash('——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试'));
      // 回执级别锁（2026-12-05 码面冷读四轮——甲路 G-1 / 乙路 C2；07 §4.1 L322 主控补充注〔收尾确认轮〕②
      // 钉死 error）：级标符号取 tui-backend NOTIFY_SYMBOLS 表（只读不改件）；对整帧取（after 自回执正文起切、
      // 不含行首级标）
      expect(tail).toContain(squash(`${notifySymbolOf('error')} 审批策略读取失败：APPROVAL_POLICY_INVALID：`));
      for (const other of ['info', 'warn'] as const) {
        expect(tail).not.toContain(squash(`${notifySymbolOf(other)} 审批策略读取失败：`));
      }
      expect(after).not.toContain('即刻生效于后续工具调用'); // 诚实律：不得称即刻生效
      expect(after).not.toContain('已写入 settings.json');
      // 两路都不写（状态断言——与屏幕时序无关）
      expect(eventsOf('session/approval-policy')).toHaveLength(2); // 会话事件数不变
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(settingsBefore); // settings.json 字节不变
      // 纯档位形不写策略——不受读失败拦截（原行为）：直切回执照出、档位事件照落、策略事件数不动
      mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(eventsOf('sandbox/mode').map((event) => event.data)).toEqual([{ mode: 'read-only' }]);
      expect(eventsOf('session/approval-policy')).toHaveLength(2);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红——码面冷读四轮 ①】并给形在坏词会话下整条命令不执行（非 danger 档直切形——07 §4.1 L322 主控补充注〔收尾确认轮〕①）：读失败形回执（error 级标）、档位不切——sandbox/mode 与 session/approval-policy 事件数皆不变、settings.json 字节不变、无副屏；对照：合法会话下同一并给形照常（两事件各 +1）', async () => {
    const errorMark = notifySymbolOf('error');
    const dataDir = rigDir('tui-r39-combo-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-combo-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      // 对照：合法会话下同一并给形照常——先策略后档位两事件各 +1、settings.json 落值
      let mark = io.output.length;
      io.send('/permissions read-only --approval-policy=on-request\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(eventsOf('sandbox/mode').map((event) => event.data)).toEqual([{ mode: 'read-only' }]);
      expect(eventsOf('session/approval-policy').map((event) => event.data)).toEqual([
        { policy: 'on-request', source: 'explicit' },
      ]);
      expect(readHostSettings(dataDir).settings.approvalPolicy).toBe('on-request');
      // 会话日志直写坏词策略事件（日志坏行 / 异源写入形——fold 全量正扫 fail-loud）：此后读不出现值
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const settingsBefore = readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8');
      const modeCount = eventsOf('sandbox/mode').length;
      const policyCount = eventsOf('session/approval-policy').length;
      // 并给形（read-only → workspace-write：非 danger 直切形）：策略半边前置读失败 = 整条命令不执行
      //（修前红——乙路 R4 / 甲路 PR2-1：先出读失败形回执、后出档位回执，sandbox/mode 事件 +1）
      mark = io.output.length;
      io.send('/permissions workspace-write --approval-policy=ask\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('workspace-write'))),
      );
      await tick();
      await tick();
      const frame = squash(io.output.slice(mark));
      const at = frame.lastIndexOf(squash('审批策略读取失败：'));
      expect(at).toBeGreaterThan(-1); // 读失败形回执在场
      const after = frame.slice(at);
      // 级标 + 折因码：对整帧取（after 自回执正文起切、不含行首级标）
      expect(frame).toContain(squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`));
      for (const other of ['info', 'warn'] as const) {
        expect(frame).not.toContain(squash(`${notifySymbolOf(other)} 审批策略读取失败：`));
      }
      expect(after).toContain(squash('——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试'));
      // 本次命令两半边的成功形回执都不出——档位半边亦止、策略半边不称「即刻生效」。判别取本命令会产出的
      // 两条回执（策略 ask 成功形 / workspace-write 档位回执）；对照步上一条命令的回执仍在瞬时消息区、
      // 随重绘在帧——不以裸「沙箱模式：」「即刻生效」为判
      expect(frame).not.toContain(squash('审批策略：ask（即刻生效于后续工具调用）'));
      expect(frame).not.toContain(squash(sandboxModeReceipt('workspace-write')));
      // 状态断言（与屏幕时序无关）：档位事件不增、策略事件只有坏词那条、settings.json 字节不变、无副屏
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount);
      expect(eventsOf('session/approval-policy')).toHaveLength(policyCount);
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(settingsBefore);
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红——码面冷读四轮 ①】并给形在坏词会话下整条命令不执行（danger 档形）：读失败形回执（error 级标）且 R03 确认闸不开——无「启用无沙箱模式？」帧、无副屏进入序、档位与策略事件数皆不变、settings.json 字节不变', async () => {
    const errorMark = notifySymbolOf('error');
    const dataDir = rigDir('tui-r39-combo-danger-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('tui-r39-combo-danger-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      let mark = io.output.length;
      io.send('/permissions --approval-policy=on-request\r'); // 纯策略形合法切一次——settings.json 落值
      await until(() => squash(io.output.slice(mark)).includes(squash('已写入 settings.json，作为以后启动的默认值')));
      // 会话日志直写坏词策略事件——此后读不出现值
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const settingsBefore = readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8');
      const modeCount = eventsOf('sandbox/mode').length;
      const policyCount = eventsOf('session/approval-policy').length;
      // 并给形（danger）：读失败 = 整条命令不执行——R03 确认闸亦不开
      //（修前红——乙路 R5 / 甲路 PR2-2：读失败形回执被随后打开的 R03 副屏盖住、确认后 sandbox/mode {danger} 照落）
      mark = io.output.length;
      io.send('/permissions danger --approval-policy=never\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      const dangerFrame = squash(io.output.slice(mark));
      const dangerAt = dangerFrame.lastIndexOf(squash('审批策略读取失败：'));
      expect(dangerAt).toBeGreaterThan(-1); // 读失败形回执在场
      expect(dangerFrame).toContain(squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`)); // error 级标
      expect(dangerFrame).toContain(squash('——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试'));
      expect(dangerFrame).not.toContain(squash('审批策略：never（即刻生效于后续工具调用）')); // 策略半边成功形不出
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // R03 闸不开
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // 无副屏进入序
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount);
      expect(eventsOf('session/approval-policy')).toHaveLength(policyCount);
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(settingsBefore);
      // 纯档位形 /permissions danger 在坏词会话下的行为随码面冷读五轮改裁（进 danger 前读一次、读失败不开闸）
      //——该形另有专锁（下方「五轮 ①」两例）；本例只锁并给形
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红——码面冷读五轮 ①】纯档位形进 danger 档遇坏词会话 → 读失败形（07 §4.1 L322 主控补充注〔增量轮〕①）：/permissions danger 不开 R03 闸、不切档——读失败形回执（error 级标）、无「启用无沙箱模式？」帧、无副屏进入序、sandbox/mode 事件数不变；对照：合法会话同命令照常经 R03 切档、坏词会话 /permissions read-only 照常直切', async () => {
    const errorMark = notifySymbolOf('error');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-tierdanger-data-'), rigDir('tui-r39-tierdanger-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      // 对照一：合法会话 /permissions danger 照常经 R03 闸——确认后档位事件 {danger} 落
      let mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b[B');
      io.send('\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('danger'))));
      expect(eventsOf('sandbox/mode').map((event) => event.data)).toEqual([{ mode: 'danger' }]);
      // 复位 workspace-write（非 danger 进 danger 才经闸；自 danger 切出不设闸）
      mark = io.output.length;
      io.send('/permissions workspace-write\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('workspace-write'))));
      expect(eventsOf('sandbox/mode').map((event) => event.data)).toEqual([
        { mode: 'danger' },
        { mode: 'workspace-write' },
      ]);
      // 会话日志直写坏词策略事件（日志坏行 / 异源写入形——fold 全量正扫 fail-loud）：此后读不出现值
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const modeCount = eventsOf('sandbox/mode').length;
      // 纯档位形进 danger：经 R03 闸前读一次会话审批策略现值——读失败即不开闸、不切档
      //（修前红——乙路 D1：坏词会话 /permissions danger 仍开 R03 闸、确认后进「无沙箱 + 策略读取失败」）
      mark = io.output.length;
      io.send('/permissions danger\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      const frame = squash(io.output.slice(mark));
      expect(frame).toContain(squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`)); // error 级标 + 折因码
      for (const other of ['info', 'warn'] as const) {
        expect(frame).not.toContain(squash(`${notifySymbolOf(other)} 审批策略读取失败：`));
      }
      expect(frame).toContain(squash('——本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试'));
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // R03 闸不开
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // 无副屏进入序
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount); // 档位事件数不变
      // 对照二：非 danger 档不涉审批放宽、不经此读——坏词会话 /permissions read-only 照常直切
      mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(eventsOf('sandbox/mode').map((event) => event.data)).toEqual([
        { mode: 'danger' },
        { mode: 'workspace-write' },
        { mode: 'read-only' },
      ]);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红——码面冷读五轮 ①】弹层选 danger 遇坏词会话 → 读失败形：/permissions 弹层开着时坏词入会话日志，选 danger 行不开 R03 闸、不切档——读失败形回执（error 级标）、选层收屏后零新副屏进入序、sandbox/mode 事件数不变', async () => {
    const errorMark = notifySymbolOf('error');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-pickdanger-data-'), rigDir('tui-r39-pickdanger-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      // 弹层先合法打开（坏词入会话日志后弹层开不出来——F-3 锁；本例取「开着时异源写入」形）
      const mark = io.output.length;
      io.send('/permissions\r');
      await until(() => io.output.slice(mark).includes(PICKER_TITLE));
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const modeCount = eventsOf('sandbox/mode').length;
      // 选 danger 行（End → danger → enter）：进 danger 的弹层路同样经 R03 闸前读——读失败即不开闸、不切档
      io.send('\x1b[4~');
      io.send('\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      const frame = squash(io.output.slice(mark));
      expect(frame).toContain(squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`)); // error 级标
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // R03 闸不开
      // /permissions 贴底面板零 1049，且 R03 闸未开——全程零 1049h
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount); // 档位事件数不变
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【补锁轮 ①】shift+tab 循环进 danger 遇坏词会话 → 读失败形（三路同归 selectSandbox——循环路专例）：候选到 danger 即读失败形回执（error 级标）、R03 面板零出现、sandbox/mode 事件数不变，再按一次仍被拦；对照：合法会话同键照常经 R03 闸（esc 取消留原档）', async () => {
    const errorMark = notifySymbolOf('error');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-cycle-data-'), rigDir('tui-r39-cycle-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      /** 按一次循环键并等到「读失败形回执」或「R03 闸」任一在场；返回按键前的输出锚 */
      const pressCycle = async (): Promise<number> => {
        const mark = io.output.length;
        io.send('\x1b[Z');
        await until(
          () =>
            squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
            io.output.slice(mark).includes(CONFIRM_TITLE),
        );
        await tick();
        await tick();
        return mark;
      };
      // 对照：合法会话 shift+tab（workspace-write → 候选 danger）——R03 闸照开；esc 取消留原档
      let mark = io.output.length;
      io.send('\x1b[Z');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b');
      await until(() => stripAnsi(io.output.slice(mark)).includes('已取消'));
      await waitAltLeaveCount(io, mark, 1); // 确认面板收屏——其后发的键才到主屏（结算中的面板吞键）
      await until(() => stripAnsi(io.output.slice(mark)).includes(FOOTER_READY)); // 回主屏——档位未切
      expect(eventsOf('sandbox/mode')).toHaveLength(0);
      // 会话日志直写坏词策略事件（日志坏行 / 异源写入形——fold 全量正扫 fail-loud）：此后读不出现值
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      let modeCount = eventsOf('sandbox/mode').length;
      // 循环路：workspace-write 下 shift+tab 的候选恒为 danger——进档前读失败 → 不开闸、不切档
      mark = await pressCycle();
      expect(squash(io.output.slice(mark))).toContain(
        squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`),
      );
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // R03 闸不开
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // 无副屏进入序
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount); // 档位事件数不变
      // 再按一次仍被拦（档位未动——候选仍是 danger）。先以等值切档把状态行换成档位回执，使第二次的
      // 读失败形回执只能来自本次按键（常驻状态行会随重绘再发旧文——不以此误判）
      mark = io.output.length;
      io.send('/permissions workspace-write\r'); // 非 danger 档——坏词会话照常直切（等值照写落一条档位事件）
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('workspace-write'))));
      modeCount = eventsOf('sandbox/mode').length;
      mark = await pressCycle();
      expect(squash(io.output.slice(mark))).toContain(
        squash(`${errorMark} 审批策略读取失败：APPROVAL_POLICY_INVALID：`),
      );
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE);
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【补锁轮 ②】已在 danger 再选 danger（非进档形）不读——刻画现状（甲路 K-1）：坏词会话已在 danger 时 /permissions danger 同值再选 → 直切已执行（等值照写落一条档位事件）、不出读失败形、不开 R03 闸（进档前读只在「经 R03 闸进 danger 的那一条路」）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-redanger-data-'), rigDir('tui-r39-redanger-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      // 先合法进 danger（R03 确认）——坏词之前
      let mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b[B');
      io.send('\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('danger'))));
      const modeCount = eventsOf('sandbox/mode').length;
      // 坏词策略事件入会话日志（此时已在 danger）
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const policyCount = eventsOf('session/approval-policy').length;
      // 同值再选 danger：非进档形（现值已是 danger——无闸可开）→ 不读、不开闸、直走切档（等值照写落一条档位事件）。
      // 等待锚取确定性的状态位：档位事件 +1（直切已执行）——或读失败形回执 / R03 闸（变异形），红落在显式断言上。
      // 不以回执文本作等待锚：同值再选的回执与状态行现有文本相同，只有 footer 恰好变化时才会被重发（探针实证）
      mark = io.output.length;
      io.send('/permissions danger\r');
      await until(
        () =>
          eventsOf('sandbox/mode').length === modeCount + 1 ||
          squash(io.output.slice(mark)).includes(squash('审批策略读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      const frame = squash(io.output.slice(mark));
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount + 1); // 等值照写恰一条——直切已执行
      expect(eventsOf('sandbox/mode').at(-1)?.data).toEqual({ mode: 'danger' });
      expect(frame).not.toContain(squash('审批策略读取失败：')); // 不触发进档前读（无读失败形回执）
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE); // 不开闸
      expect(eventsOf('session/approval-policy')).toHaveLength(policyCount); // 策略事件数不动
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【补锁轮 ③】「沙箱模式读取失败」回执两处的级标锁（乙路 E2）——R03 闸判据位（/permissions danger）与循环处理器（shift+tab）：error 级标 ✗', async () => {
    const errorMark = notifySymbolOf('error');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-tierbad-data-'), rigDir('tui-r39-tierbad-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const eventsOf = (type: string) =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === type);
      const expectErrorMark = (frame: string): void => {
        expect(frame).toContain(squash(`${errorMark} 沙箱模式读取失败：SANDBOX_MODE_INVALID：`));
        for (const other of ['info', 'warn'] as const) {
          expect(frame).not.toContain(squash(`${notifySymbolOf(other)} 沙箱模式读取失败：`));
        }
      };
      // 会话日志直写坏词档位事件（fold 全量正扫 fail-loud——其后任何档位读都抛）
      stack.driverOf(sid)!.session.append('sandbox/mode', { mode: 'ULTRA' });
      let modeCount = eventsOf('sandbox/mode').length;
      // R03 闸判据位：/permissions danger 读现值失败 → 错误回执、不开闸、不切档
      let mark = io.output.length;
      io.send('/permissions danger\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('沙箱模式读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      expectErrorMark(squash(io.output.slice(mark)));
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE);
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount);
      // 循环处理器：先把状态行换成另一条回执（常驻状态行随重绘再发旧文——使循环路的回执只能来自本次按键），
      // 再按 shift+tab → 读现值失败 → 错误回执。
      // 2026-12-07 YOLO 模式对起换状态行的手法由「等值切档」改为「等值写策略」：坏档位词会话下切档命令
      // 不再落账（setSessionMode 现值读取先于 append、坏词 fail-loud——见上「footer 策略 fold 抛…」装配 B）
      mark = io.output.length;
      io.send('/permissions --approval-policy=ask\r'); // 纯策略形不读档位 fold——等值选定照写、回执换状态行
      await until(() => squash(io.output.slice(mark)).includes(squash('审批策略：ask（即刻生效于后续工具调用）')));
      modeCount = eventsOf('sandbox/mode').length;
      mark = io.output.length;
      io.send('\x1b[Z');
      await until(
        () =>
          squash(io.output.slice(mark)).includes(squash('沙箱模式读取失败：')) ||
          io.output.slice(mark).includes(CONFIRM_TITLE),
      );
      await tick();
      await tick();
      expectErrorMark(squash(io.output.slice(mark)));
      expect(io.output.slice(mark)).not.toContain(CONFIRM_TITLE);
      expect(eventsOf('sandbox/mode')).toHaveLength(modeCount);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【补锁轮 ④】坏词后切档只缩模式词——切档触发 footer 重读的直接 e2e（乙路 E4）：坏词会话 /permissions read-only 直切 → 行 2 原词「只读」与思考词照取、行 1 模式词缩位（不依赖等值再选的间接触发）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-r39-shrink-data-'), rigDir('tui-r39-shrink-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      // 思考 max——footer 行 1「Auto · Max」、行 2「工作区写」
      io.send('/thinking\r');
      await until(() => stripAnsi(io.output).includes('7 级'));
      io.send('\x1b[4~');
      io.send('\r');
      await until(() => io.output.includes(thinkingLevelReceipt('max')));
      // 会话日志直写坏词策略事件 → 切 read-only（非 danger 档——坏词会话照常直切；切档点 refreshFooter 重读）
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      await tick();
      await tick();
      const frame = stripAnsi(io.output.slice(mark));
      expect(frame).toContain(squash(sandboxModeReceipt('read-only'))); // 切档回执照出
      expect(frame).toContain('只读 · '); // 行 2 原词照取
      expect(frame).toContain('Max'); // 思考词照取（英文等级词）
      expect(frame).not.toContain('计划'); // 行 1 模式词缩位
      expect(frame).not.toContain('Auto'); // 缓存行的原模式词不在刷新帧
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红】模式对 · 离开 danger 的恢复值先于任何 append 算出（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 本日批注 ② + 主控补充注〔承 S2〕④）：danger 会话含坏策略词事件时切出 danger →「审批策略读取失败」读失败形回执（error 级标）、档位不切、零入账', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-badpol-data-'), rigDir('tui-yolo-pair-badpol-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      // 先合法进 danger（shift+tab 循环 + R03 确认）
      io.send('\x1b[Z');
      await until(() => stripAnsi(io.output).includes('启用无沙箱模式？'));
      io.send('\x1b[B');
      io.send('\r');
      await until(() => io.output.includes('无沙箱 · '));
      const modeEvents = () =>
        stack
          .driverOf(sid)!
          .session.events()
          .filter((event) => event.type === 'sandbox/mode');
      const before = modeEvents().length;
      // 注入坏词策略事件（持久层坏行形）→ 切出 danger：恢复值读面先于任何 append 抛 → 读失败形回执、档位不切
      stack.driverOf(sid)!.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      const mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash('审批策略读取失败：APPROVAL_POLICY_INVALID')));
      await tick();
      const frame = squash(io.output.slice(mark));
      // 修前红：写位不读策略 fold——档位照切并回执「沙箱模式：read-only（即刻生效…）」（半写形：
      // 会话留在「只读 + 策略读不出」而回执称已生效）
      expect(frame).toContain(squash(`${notifySymbolOf('error')} 审批策略读取失败：APPROVAL_POLICY_INVALID`));
      expect(frame).toContain(squash('本会话的审批策略记录含非法值，无法切换；可用 /new 新建会话后重试'));
      expect(frame).not.toContain(squash(sandboxModeReceipt('read-only'))); // 失实的「即刻生效」回执不出
      expect(modeEvents()).toHaveLength(before); // 档位未切——零入账
      expect(modeEvents().at(-1)!.data).toEqual({ mode: 'danger' }); // 仍在 danger
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04'); // 断言失败路亦收屏退出（防 TUI 悬挂拖死进程）
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });
  it('R39：/sandbox 是 /permissions 的隐藏别名——键入开同一弹层（含带参形）；补全源与 /help 命令册不列，/permissions 正名在册（修前红：/sandbox 自带计数头弹层且在册）', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r39-alias-data-'), rigDir('tui-r39-alias-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/sandbox\r'); // 别名键入即生效——同一统一弹层
    await until(() => stripAnsi(io.output.slice(mark)).includes(PICKER_TITLE));
    expect(io.output.slice(mark)).not.toContain('◆ 沙箱 · 3 级'); // 旧计数头退场
    const closeAliasMark = io.output.length;
    io.send('q');
    await until(() => stripAnsi(io.output.slice(closeAliasMark)).includes('› 输入消息…'));
    expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
    mark = io.output.length;
    io.send('/sandbox read-only\r'); // 别名带参随主名条目走内联位
    await until(() => stripAnsi(io.output.slice(mark)).includes(sandboxModeReceipt('read-only')));
    // 补全源：/san 无 /sandbox；/perm 有 /permissions（弹层有防抖——以正名在场为落定锚）
    io.send('\x15');
    io.rows = 60;
    io.emitResize();
    await tick();
    mark = io.output.length;
    io.send('/san');
    await tick();
    await tick();
    await tick();
    expect(stripAnsi(io.output.slice(mark))).not.toMatch(/\/sandbox(?![a-z-])/);
    io.send('\x15');
    mark = io.output.length;
    io.send('/permi');
    await until(() => stripAnsi(io.output.slice(mark)).includes('/permissions'));
    io.send('\x15');
    // /help 命令册（终端拉高整册一屏可见）
    io.rows = 120;
    io.emitResize();
    await tick();
    mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    const helpFrame = stripAnsi(io.output.slice(mark));
    expect(helpFrame).toContain('/permissions');
    expect(helpFrame).not.toMatch(/\/sandbox(?![a-z-])/); // 隐藏别名不列
    io.send('q');
    await until(() => io.output.includes(ALT_LEAVE));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R39：availableDuringTask 取 true——任务进行中 /permissions 照常开弹层（codex Permissions 在 true 组）', async () => {
    const { entry, io, faux } = await rigEntry(rigDir('tui-r39-busy-data-'), rigDir('tui-r39-busy-ws-'), {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
    });
    await until(() => io.output.includes(FOOTER_READY));
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf();
      },
    ]);
    io.send('一问\r');
    await until(() => io.output.includes(BUSY_HINT)); // run 在飞
    const mark = io.output.length;
    io.send('/permissions\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes(PICKER_TITLE)); // 忙态照常开
    expect(io.output.slice(mark)).not.toContain('在任务进行中不可用');
    const closeMark = io.output.length;
    io.send('q');
    await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
    expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
    releaseFirst(); // 首 run 放行 → run 收场
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('/approval 既有子动词保留不动：status 缺省回执（sandbox 模式 + 审批 policy 两旋钮）与坏参用法错同旧', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-approval-keep-data-'), rigDir('tui-approval-keep-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    let mark = io.output.length;
    io.send('/approval\r');
    await until(() => io.output.slice(mark).includes('sandbox 模式 = '));
    expect(stripAnsi(io.output.slice(mark))).toContain('审批 policy = on-request'); // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值）
    expect(stripAnsi(io.output.slice(mark))).toContain('balanced'); // 三档预设一览
    mark = io.output.length;
    io.send('/approval preset nope\r');
    await until(() => io.output.slice(mark).includes('未知预设名：nope'));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('【修前红——码面冷读 N2】/approval 用法错回执与 /help 命令册把热载后的生效时点句送达用户：preset 行「以后启动的默认值…建议集追加的条目即刻生效」、entries 行「手编文件的改动须重启生效」；旧句「下次启动/新装配生效」「启动时加载副本」零在场', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-approval-usage-data-'), rigDir('tui-approval-usage-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    // 用法错回执全文 = APPROVAL_USAGE 单源（/approval yolo = 未知子命令）。等待锚取新旧措辞共有的
    // 行首段——修前红落在下面的显式断言上
    let mark = io.output.length;
    io.send('/approval yolo\r');
    await until(() => squash(io.output.slice(mark)).includes('预设写盘（conservative|balanced|open——'));
    const usageFrame = squash(io.output.slice(mark));
    // 用法 preset 行两旋钮半边标点取「；」——与 status 预设行 / preset 回执同形（码面冷读三轮 主控裁定 ⑦）
    expect(usageFrame).toContain(
      squash(
        'sandbox 模式与审批策略写入 settings.json，作为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）',
      ),
    );
    expect(usageFrame).not.toContain(squash('默认值，当前会话不变'));
    expect(usageFrame).toContain(squash('本进程写入的条目即刻生效，手编文件的改动须重启生效'));
    expect(usageFrame).not.toContain('下次启动/新装配生效');
    expect(usageFrame).not.toContain('启动时加载副本');
    // /help 命令册（07 L289 2026-12-14 精简律）：命令菜单仅呈简洁短语「管理审批策略」，完整参数用法保留在上方用法错回执中
    io.rows = 120;
    io.emitResize();
    await tick();
    mark = io.output.length;
    io.send('/help\r');
    await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
    const helpText = squash(io.output.slice(mark)).replaceAll('┃', '');
    expect(helpText).toContain('/approval管理审批策略');
    expect(helpText).not.toContain('下次启动/新装配生效');
    expect(helpText).not.toContain('启动时加载副本');
    expect(helpText).not.toContain(squash('默认值，当前会话不变'));
    expect(helpText).not.toContain('下次启动/新装配生效');
    expect(helpText).not.toContain('启动时加载副本');
    io.send('q');
    await until(() => io.output.slice(mark).includes(ALT_LEAVE));
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('Wave 2 二轮冷读 #1 结构锁（修前红）：PARENT_OWNED_ALLOWED_COMMANDS 每一名必在本仓真实命令注册面可查、非 availableDuringTask:false 且不含写盘/重载/发问命令', async () => {
    const { entry, io } = await rigEntry(rigDir('tui-r36-allowlist-data-'), rigDir('tui-r36-allowlist-ws-'));
    await until(() => io.output.includes(FOOTER_READY));
    const localCommands = commandSurfaceCapture.localCommands ?? [];
    const lookupCommand = commandSurfaceCapture.lookupCommand;
    expect(lookupCommand).toBeInstanceOf(Function);

    const exitWords = new Set(['exit', 'quit']);
    const missing: string[] = [];
    const taskGated: string[] = [];
    for (const name of PARENT_OWNED_ALLOWED_COMMANDS) {
      if (exitWords.has(name)) continue;
      const local = localCommands.find((cmd) => cmd.name === name);
      if (local !== undefined) {
        if (local.availableDuringTask === false) taskGated.push(name);
        continue;
      }
      const spec = lookupCommand?.(name);
      if (spec === undefined) {
        missing.push(name);
      } else if (spec.availableDuringTask === false) {
        taskGated.push(name);
      }
    }
    // 零幽灵词（修前红：keymap / memories / hooks / mcp / agents / subagents 全仓未注册）
    expect(missing).toEqual([]);
    // 零任务门 false 词（修前红：themes / memory 均 availableDuringTask: false）
    expect(taskGated).toEqual([]);
    // 具写盘 / 重载 / 发问 / 写 settings 能力命令严禁入白名单（修前红：plugins / skills 在列；乙 S3 并列 theme；B10 第二笔并列 tui）
    for (const writeCmd of [
      'plugins',
      'skills',
      'memory',
      'theme',
      'themes',
      'tui',
      'doors',
      'approval',
      'rename',
      'model',
    ]) {
      expect(PARENT_OWNED_ALLOWED_COMMANDS.has(writeCmd), `禁止写/开关命令入只读白名单：${writeCmd}`).toBe(false);
    }

    io.send('\x04');
    expect(await entry).toBe(0);
  });

  /* ---------------- 模式对（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 本日批注 ② / 08 篇 L333 / 05 §1.1） ---------------- */

  /** 两轴事件轨迹（sandbox/mode 与 session/approval-policy 按落账序——模式对锁的事件序读面） */
  const tierTraceOf = (stack: ConversationStack, sid: string): string[] =>
    stack
      .driverOf(sid)!
      .session.events()
      .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
      .map((event) => {
        const data = event.data as { mode?: string; policy?: string; source?: string };
        return event.type === 'sandbox/mode' ? `mode:${data.mode}` : `policy:${data.policy}:${data.source}`;
      });
  /** 配对态策略事件的轨迹形（期望按单源常量拼——配对目标若改策略值，本组期望随常量走） */
  const PAIR_TRACE = `policy:${MODE_PAIR_APPROVAL_POLICY}:mode-pair`;
  /** R03 确认闸的确认动作（↓ 到「是，仍要继续」+ enter） */
  const confirmDanger = (io: FakeTerminalIO): void => {
    io.send('\x1b[B');
    io.send('\r');
  };
  /** 收屏退出（断言失败路亦收屏——防 TUI 悬挂拖死进程） */
  const quitTui = async (entry: Promise<number>, io: FakeTerminalIO): Promise<void> => {
    io.send('\x04');
    await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
  };

  // 码面冷读甲路 F1 / 乙路 F1（变异存活：TUI 会话基线硬编码 {workspace-write, ask} / 写位 boot 回落位硬编码——
  // 全部夹具 boot 恒为代码常量）：非缺省 boot 下锁「基线活读」与「boot 回落位」
  it('【修前红·变异】-s danger 启动（会话零档位事件）→ /permissions danger 等值再选：不开 R03 闸（非进档）、只写档位、回执无策略半边、fold 策略仍 = boot 值', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-pair-boot-danger-data-'), rigDir('tui-pair-boot-danger-ws-'), {
      flags: { noPlugins: false, debug: false, sandbox: 'danger', approval: 'on-request' }, // boot = danger × on-request（非缺省两轴）
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes('无沙箱 · '));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('danger'))));
      expect(io.output.slice(mark)).not.toContain('启用无沙箱模式？'); // 已在 danger——非进档无闸
      expect(tierTraceOf(stack, sid)).toEqual(['mode:danger']); // 只写档位、零策略事件（变异：写位读 boot 为 workspace-write → 误判进档 → 无闸静默配对）
      expect(squash(io.output.slice(mark))).not.toContain('审批策略'); // 非进档回执无策略半边
      expect(foldSessionApprovalPolicy(stack.driverOf(sid)!.session.events(), stack.approvalPolicy)).toBe('on-request'); // 仍 = boot
    } finally {
      await quitTui(entry, io);
    }
  });

  // 锁 (k)（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：TUI 走既有启动诊断行（首画后 warn 一行）；两形按沙箱档；不出形两支
  it('【修前红】auto-approve 启动提示（TUI 诊断行）：-a auto-approve × 缺省 workspace-write →「沙箱在座（工作区写）」形；× read-only →「沙箱在座（只读）」形；-s danger -a auto-approve 与 -a on-request 不出', async () => {
    const ww = await rigEntry(rigDir('tui-notice-ww-data-'), rigDir('tui-notice-ww-ws-'), {
      flags: { noPlugins: false, debug: false, approval: 'auto-approve' },
    });
    try {
      // 长句终端折行——去空白比对；级标符号取 NOTIFY_SYMBOLS 表（warn 档）
      await until(() =>
        squash(ww.io.output).includes(
          squash(
            '审批策略 auto-approve：沙箱在座（工作区写）——沙箱内动作免问直跑，沙箱之外的动作直接拒绝；要完全允许请切换到无沙箱模式。',
          ),
        ),
      );
      await until(() => squash(ww.io.output).includes(squash(`${notifySymbolOf('warn')} 审批策略 auto-approve`)));
      ww.io.send('\x04');
      expect(await ww.entry).toBe(0);
    } finally {
      await quitTui(ww.entry, ww.io);
    }
    const ro = await rigEntry(rigDir('tui-notice-ro-data-'), rigDir('tui-notice-ro-ws-'), {
      flags: { noPlugins: false, debug: false, sandbox: 'read-only', approval: 'auto-approve' },
    });
    try {
      await until(() =>
        squash(ro.io.output).includes(
          squash(
            '审批策略 auto-approve：沙箱在座（只读）——写入、执行与沙箱之外的动作一律直接拒绝；要完全允许请切换到无沙箱模式。',
          ),
        ),
      );
      ro.io.send('\x04');
      expect(await ro.entry).toBe(0);
    } finally {
      await quitTui(ro.entry, ro.io);
    }
    for (const flags of [
      { noPlugins: false, debug: false, sandbox: 'danger' as const, approval: 'auto-approve' as const },
      { noPlugins: false, debug: false, approval: 'on-request' as const },
    ]) {
      const quiet = await rigEntry(rigDir('tui-notice-quiet-data-'), rigDir('tui-notice-quiet-ws-'), { flags });
      try {
        await until(() => stripAnsi(quiet.io.output).includes('>_ berry-agent')); // 首画（头卡在场——诊断行在其后发）
        await tick();
        await tick();
        expect(squash(quiet.io.output)).not.toContain('审批策略auto-approve');
        quiet.io.send('\x04');
        expect(await quiet.entry).toBe(0);
      } finally {
        await quitTui(quiet.entry, quiet.io);
      }
    }
  });

  it('【修前红】模式对 · 路② shift+tab 循环至 danger + R03 确认 → 成对写两条会话事件（先 sandbox/mode danger、后 session/approval-policy 配对目标 mode-pair）；取消路与闸开未确认路零事件', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-cyc-data-'), rigDir('tui-yolo-pair-cyc-ws-'), {
      // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——与配对目标 / 恢复值可辨（不依赖缺省；乙路 §3.2 (B) 同法）
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const session = () => stack.driverOf(sid)!.session;
      let mark = io.output.length;
      io.send('\x1b[Z'); // workspace-write → danger 候选——先弹 R03 确认闸
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      expect(tierTraceOf(stack, sid)).toEqual([]); // 闸开而未确认——零写入
      io.send('\x1b'); // esc = 取消——零事件、留原档
      await until(() => stripAnsi(io.output.slice(mark)).includes('已取消'));
      expect(tierTraceOf(stack, sid)).toEqual([]);
      mark = io.output.length;
      io.send('\x1b[Z');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      // 【修前红】R03 陈述段四行三形——有变化形（现值 ask ≠ 配对目标）：次行「审批策略同时由 ask 切到 …」
      //（07 L322 本日批注 ① 定句——修前面板只有单句陈述、不提策略变化）；长句终端折行——去空白比对
      const gate = squash(io.output.slice(mark));
      expect(gate).toContain(squash(dangerConfirmPolicyChangeLine('ask', MODE_PAIR_APPROVAL_POLICY)));
      expect(gate).toContain(squash(DANGER_CONFIRM_NO_MORE_ASKS)); // 三行（auto-approve 形——07 §9 L322 主控补充注〔承主人二次澄清〕①）
      expect(gate).toContain(squash(DANGER_CONFIRM_STILL_DENIED));
      expect(gate).toContain(squash('无沙箱模式下任何命令直跑宿主——可读写本机任意文件、访问网络。'));
      expect(gate).not.toContain('不经审批'); // 措辞律
      // 肯定项说明三形（↓ 移到「是，仍要继续」——右段说明带策略半边）
      io.send('\x1b[B');
      await tick();
      expect(squash(io.output.slice(mark))).toContain(
        squash(dangerConfirmAcceptHintOf('change', MODE_PAIR_APPROVAL_POLICY, undefined)),
      );
      io.send('\r');
      await until(() => io.output.includes('无沙箱 · ')); // footer 行 2 换「无沙箱」= 切档落地
      // 修前红：确认回调只写 sandbox/mode——审批策略仍是启动缺省 ask（主人真机报的病灶）
      expect(tierTraceOf(stack, sid)).toEqual(['mode:danger', PAIR_TRACE]);
      // 【修前红】切档回执扩策略半边（07 L322 本日批注 ②「切档回执」——session-tier-copy 单源）：
      // 进 danger 的配对写入形「沙箱模式：danger（即刻生效于后续工具调用）；审批策略：{配对目标}（同时生效）」
      const enterReceipt = squash(io.output.slice(mark));
      expect(enterReceipt).toContain(
        squash(sandboxModeReceipt('danger', { policy: MODE_PAIR_APPROVAL_POLICY, restored: false })),
      );
      // 执法读面 = 会话 fold 现值（守门行 (5′) 免问位 / footer 行 1 模式词 / /status 权限行同读）
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
      // 离开 danger（循环 danger → read-only）：恢复事件先于档位事件、值 = boot 解析值 ask
      mark = io.output.length;
      io.send('\x1b[Z');
      // 【修前红】离开 danger 且策略实际变化 → 「沙箱模式：{档}（即刻生效于后续工具调用）；审批策略恢复为 {策略词}（同时生效）」
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash(sandboxModeReceipt('read-only', { policy: 'ask', restored: true })),
        ),
      );
      expect(tierTraceOf(stack, sid)).toEqual(['mode:danger', PAIR_TRACE, 'policy:ask:mode-pair', 'mode:read-only']);
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe('ask');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  it('【修前红】模式对 · 路③ /permissions danger 内联形与路① 弹层选定同归 R03 确认回调成对写入；已在 danger 再选 danger（非进档、无闸）不写策略事件', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-pk-data-'), rigDir('tui-yolo-pair-pk-ws-'), {
      // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——与配对目标 / 恢复值可辨（不依赖缺省；乙路 §3.2 (B) 同法）
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const session = () => stack.driverOf(sid)!.session;
      // 路③：内联纯档位形进 danger——R03 确认 → 成对写入
      let mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      confirmDanger(io);
      await until(() => io.output.includes('无沙箱 · '));
      expect(tierTraceOf(stack, sid)).toEqual(['mode:danger', PAIR_TRACE]);
      // 切回 workspace-write 作路① 基线（离开 danger——恢复值 = boot ask = 现值 → 零恢复事件）
      mark = io.output.length;
      io.send('/permissions workspace-write\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('workspace-write'))));
      expect(tierTraceOf(stack, sid)).toEqual([
        'mode:danger',
        PAIR_TRACE,
        'policy:ask:mode-pair',
        'mode:workspace-write',
      ]);
      // 路①：弹层选定 danger 行 → R03 确认 → 成对写入
      io.send('/permissions\r');
      await until(() => io.output.includes(PICKER_TITLE));
      io.send('\x1b[4~'); // End → danger 行
      mark = io.output.length;
      io.send('\r');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      confirmDanger(io);
      await until(() => io.output.includes('无沙箱 · '));
      expect(tierTraceOf(stack, sid).slice(-2)).toEqual(['mode:danger', PAIR_TRACE]);
      // 非进档不配对：已在 danger 再选 danger——无 R03 闸、只写 sandbox/mode（等值选定照写）、零策略事件
      mark = io.output.length;
      io.send('/permissions danger\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('danger'))));
      expect(tierTraceOf(stack, sid).slice(-1)).toEqual(['mode:danger']);
      // 非进档回执无策略半边（配对未发生——律六无变化不出）
      expect(squash(io.output.slice(mark))).not.toContain(squash('审批策略：'));
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  it('【修前红】模式对 · 显式位优先：/permissions danger --approval-policy=ask → 显式策略事件先落、R03 确认回调不配对（只写 sandbox/mode）——会话策略 = ask；其后离开 danger 零恢复事件（恢复基线 = 最近 explicit = 现值）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-exp-data-'), rigDir('tui-yolo-pair-exp-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const session = () => stack.driverOf(sid)!.session;
      let mark = io.output.length;
      io.send('/permissions danger --approval-policy=ask\r');
      // 执行序先策略后档位：显式策略事件在 R03 闸打开之前已落（会话半边即刻生效——策略回执被随后的
      // 确认副屏覆盖，收层后主屏重绘才可见；事件序是本锁的判别位）
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      expect(tierTraceOf(stack, sid)).toEqual(['policy:ask:explicit']);
      // 【修前红】面板取第三形（显式策略在场——07 L322 主控补充注〔承 S2〕② / 〔承 S01 收尾〕②）：次行
      //「审批策略按本命令指定为 ask，不随无沙箱模式切换。」——两处均不得出现「切到 {配对目标}」
      const explicitGate = squash(io.output.slice(mark));
      expect(explicitGate).toContain(squash(dangerConfirmPolicyExplicitLine('ask')));
      expect(explicitGate).not.toContain(squash(`切到 ${MODE_PAIR_APPROVAL_POLICY}`));
      // 第三形三行随指定策略词（07 §9 L322 主控补充注〔承乙路 CAP_FIX B3〕①）：显式 ask → 「每次询问」句；
      // 不出 auto-approve 形三行、也不出 on-request 形三行
      expect(explicitGate).toContain(squash(DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT.ask!));
      expect(explicitGate).not.toContain(squash(DANGER_CONFIRM_NO_MORE_ASKS));
      expect(explicitGate).not.toContain(squash(DANGER_CONFIRM_STILL_ASKED));
      io.send('\x1b[B');
      await tick();
      expect(squash(io.output.slice(mark))).toContain(
        squash(dangerConfirmAcceptHintOf('explicit', MODE_PAIR_APPROVAL_POLICY, 'ask')),
      );
      io.send('\r');
      await until(() => io.output.includes('无沙箱 · '));
      // 修前红锚（显式位被配对覆写形）：确认回调若配对 → 末条成 mode-pair 的 on-request
      expect(tierTraceOf(stack, sid)).toEqual(['policy:ask:explicit', 'mode:danger']);
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe('ask');
      await until(() => squash(io.output.slice(mark)).includes(squash('审批策略：ask（即刻生效于后续工具调用）')));
      mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(tierTraceOf(stack, sid)).toEqual(['policy:ask:explicit', 'mode:danger', 'mode:read-only']); // 零恢复事件
      // 策略未变不出策略半边（律六无变化不出）——回执 = 单轴形逐字
      expect(squash(io.output.slice(mark))).toContain(squash(sandboxModeReceipt('read-only')));
      expect(squash(io.output.slice(mark))).not.toContain('审批策略恢复为');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  it('模式对 · 无变化形回调仍配对写（规范冷读 S01 §9.3）：显式配对目标策略在场时经 R03 进 danger → 配对事件照落（source mode-pair）；其后离开 danger 零恢复事件', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-nc-data-'), rigDir('tui-yolo-pair-nc-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const session = () => stack.driverOf(sid)!.session;
      let mark = io.output.length;
      io.send(`/permissions --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`);
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（即刻生效于后续工具调用）`),
        ),
      );
      expect(tierTraceOf(stack, sid)).toEqual([`policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`]);
      mark = io.output.length;
      io.send('\x1b[Z');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      // 面板取无变化形（无显式策略且现值 = 配对目标）：次行「审批策略保持 …」、肯定项说明「审批策略保持 …」
      const keepGate = squash(io.output.slice(mark));
      expect(keepGate).toContain(squash(dangerConfirmPolicyKeepLine(MODE_PAIR_APPROVAL_POLICY)));
      expect(keepGate).not.toContain(squash(`切到 ${MODE_PAIR_APPROVAL_POLICY}`));
      io.send('\x1b[B');
      await tick();
      expect(squash(io.output.slice(mark))).toContain(
        squash(dangerConfirmAcceptHintOf('keep', MODE_PAIR_APPROVAL_POLICY, undefined)),
      );
      io.send('\r');
      await until(() => io.output.includes('无沙箱 · '));
      expect(tierTraceOf(stack, sid)).toEqual([
        `policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`,
        'mode:danger',
        PAIR_TRACE, // 无变化形仍配对写（现值 = 配对目标亦照写——等价选定照写律）
      ]);
      // 离开 danger：恢复基线 = 最近 explicit = 现值 → 零恢复事件（「等于声明离开无沙箱后不恢复」）
      mark = io.output.length;
      io.send('\x1b[Z');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(tierTraceOf(stack, sid).slice(-1)).toEqual(['mode:read-only']);
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  // 07 §9 L322 主控补充注〔承乙路 S12〕④：会话内切到 auto-approve 而沙箱档 ≠ danger → 回执加尾注（两处同文单源）
  // 07 §9 L322 主控补充注〔承乙路 S12〕④ + 主控承落码增补报告 §9.2 定读：尾注判据 = **回执时点的实际档位**（会话 fold 现值 ?? boot）
  // ≠ danger 即出——并给形下策略半边的回执延后到档位半边结算后发（R03 闸取消 → 沙箱仍在座、策略已写 → 尾注出；
  // 确认切 danger → 不出；切非 danger 档 → 出）。两处同文单源。
  it('【修前红】auto-approve 会话内切换回执尾注（判据 = 回执时点实际档位）：纯策略形沙箱在座 → 尾注出；on-request 不出；并给 read-only 切完后在座 → 尾注出', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-seated-data-'), rigDir('tui-yolo-pair-seated-ws-'), {
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      let mark = io.output.length;
      io.send('/permissions --approval-policy=auto-approve\r');
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash('审批策略：auto-approve（即刻生效于后续工具调用）；沙箱在座——沙箱之外的动作将直接拒绝'),
        ),
      );
      // on-request：无尾注
      mark = io.output.length;
      io.send('/permissions --approval-policy=on-request\r');
      await until(() =>
        squash(io.output.slice(mark)).includes(squash('审批策略：on-request（即刻生效于后续工具调用）')),
      );
      expect(squash(io.output.slice(mark))).not.toContain('沙箱在座——沙箱之外');
      // 并给 read-only（无闸——直切；切完后沙箱在座）→ 策略回执带尾注
      mark = io.output.length;
      io.send(`/permissions read-only --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`);
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash('审批策略：auto-approve（即刻生效于后续工具调用）；沙箱在座——沙箱之外的动作将直接拒绝'),
        ),
      );
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  it('【修前红】并给 danger 的取消形：策略半边已写（不回滚）而沙箱仍在座 → 策略回执**出**尾注（用户实际落进「沙箱在座 + auto-approve」）；确认形：切完是 danger → 策略回执**不出**尾注且回执在确认后可见', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-seated-d-data-'), rigDir('tui-yolo-pair-seated-d-ws-'), {
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    const NOTE = '沙箱在座——沙箱之外的动作将直接拒绝';
    notifyCapture.calls.length = 0; // 发射账清零（模块级累积——本锁的全程账自此起算）
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const tierTraceOf = (sessionId: string): string[] =>
        stack
          .driverOf(sessionId)!
          .session.events()
          .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
          .map((event) =>
            event.type === 'sandbox/mode'
              ? `mode:${(event.data as { mode: string }).mode}`
              : `policy:${(event.data as { policy: string }).policy}:${(event.data as { source: string }).source}`,
          );
      // —— 取消形 ——
      let mark = io.output.length;
      io.send(`/permissions danger --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`);
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b'); // esc = 取消
      await until(() => stripAnsi(io.output.slice(mark)).includes('已取消'));
      // 策略事件已落、档位事件未落（两旋钮互不回滚——既有律）
      expect(tierTraceOf(sid)).toEqual([`policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`]);
      // 修前红：策略回执在闸前已发且按「本命令给的档位 = danger」判为不出尾注——用户落进「沙箱在座 + auto-approve」却无提示
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（即刻生效于后续工具调用）；${NOTE}`),
        ),
      );
      // —— 确认形 ——
      mark = io.output.length;
      io.send(`/permissions danger --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`);
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      io.send('\x1b[B');
      io.send('\r');
      await until(() => io.output.includes('无沙箱 · ')); // 切完是 danger
      // 策略回执在档位结算后可见（副屏收层后主屏重绘）——切完 danger → 无尾注
      await until(() =>
        squash(io.output.slice(mark)).includes(
          squash(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（即刻生效于后续工具调用）`),
        ),
      );
      // 取最后一次出现的策略回执（主屏 persist 档重绘会重发取消形那次带尾注的旧回执——以最新一次为准）
      const after = squash(io.output.slice(mark));
      const receiptHead = squash(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（即刻生效于后续工具调用）`);
      const policyReceiptAt = after.lastIndexOf(receiptHead);
      expect(policyReceiptAt).toBeGreaterThanOrEqual(0);
      const window = after.slice(policyReceiptAt, policyReceiptAt + receiptHead.length + NOTE.length + 30);
      expect(window).not.toContain(squash(NOTE));
      // 发射账直证（不依赖屏幕重绘）：确认形发射的策略回执 notify 原文不带尾注；全程带尾注的策略回执恰一次（取消形）
      const policyReceipts = notifyCapture.calls.filter((call) =>
        call.message.startsWith(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（`),
      );
      expect(policyReceipts.filter((call) => call.message.includes(NOTE))).toHaveLength(1);
      expect(policyReceipts.at(-1)?.message.includes(NOTE)).toBe(false);
      expect(tierTraceOf(sid).slice(-2)).toEqual([
        `policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`,
        'mode:danger', // 显式位优先——确认回调不配对
      ]);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  // 码面冷读乙路 F-B2（07 §4.1 L322 收尾注）：并给形开 R03 确认闸窗内到达外部审批询问 →
  // UiCore.ask 触发 collapseAltScreen 外部收屏（闸既未确认也未取消）→ 策略回执必须随收屏结算发射
  // 恰一次且带沙箱在座尾注；pendingPolicyReceipt 结算即清，其后纯档位形零补发。
  // 两驱动各一把：inline（AltScreenHost.close 单源位调 onClosed）/ owned（ViewStack.closeEntry 单源位转发）
  it.each(['inline', 'owned'] as const)(
    '【修前红·F-B2】并给 danger 开 R03 闸窗内遇外部审批收屏（%s）：策略回执随收屏结算发射恰一条且带尾注；其后纯档位形零补发',
    async (transcriptMode) => {
      const stacks: ConversationStack[] = [];
      const { entry, io } = await rigEntry(
        rigDir(`tui-yolo-fb2-${transcriptMode}-data-`),
        rigDir(`tui-yolo-fb2-${transcriptMode}-ws-`),
        {
          flags: { noPlugins: false, debug: false, approval: 'ask' },
          transcriptMode,
          onStack: (stack) => void stacks.push(stack),
        },
      );
      notifyCapture.calls.length = 0; // 发射账清零（模块级累积）
      try {
        await until(() => io.output.includes(FOOTER_READY));
        const stack = stacks[0]!;
        const sid = stack.channels.focusedId!;
        const tierTraceOf = (sessionId: string): string[] =>
          stack
            .driverOf(sessionId)!
            .session.events()
            .filter((event) => event.type === 'sandbox/mode' || event.type === 'session/approval-policy')
            .map((event) =>
              event.type === 'sandbox/mode'
                ? `mode:${(event.data as { mode: string }).mode}`
                : `policy:${(event.data as { policy: string }).policy}:${(event.data as { source: string }).source}`,
            );
        // 1. 并给形开 R03 确认闸（策略半边已落、策略回执挂起待档位半边结算）
        let mark = io.output.length;
        io.send(`/permissions danger --approval-policy=${MODE_PAIR_APPROVAL_POLICY}\r`);
        await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
        // 2. 闸窗内审批询问到达 → UiCore.ask 收屏扇出（collapseAltScreen → AltScreenHost.close / ViewStack.closeEntry）
        const ask = stack.channels.askApproval(sid, {
          approvalId: 'ap-fb2-external-close',
          summary: '修改 config.ts',
          toolName: 'write',
        });
        await until(() => stripAnsi(io.output.slice(mark)).includes('要进行以下修改吗？'));
        // 3. 断言：策略回执随外部收屏结算发射恰一条、带沙箱在座尾注；会话事件恰 policy:auto-approve:explicit（未切 danger）
        const policyReceipts = (): Array<{ readonly message: string; readonly level?: string }> =>
          notifyCapture.calls.filter((call) => call.message.startsWith(`审批策略：${MODE_PAIR_APPROVAL_POLICY}（`));
        expect(policyReceipts()).toHaveLength(1);
        expect(policyReceipts()[0]!.message).toContain(AUTO_APPROVE_SEATED_RECEIPT_NOTE);
        expect(tierTraceOf(sid)).toEqual([`policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`]);
        // 4. 结掉在飞审批，再跑一条纯档位形 → 待发位已清，策略回执总数仍恰 1（零补发）
        io.send('n');
        expect(await ask).toBe('reject');
        mark = io.output.length;
        io.send('/permissions read-only\r');
        await until(() => io.output.slice(mark).includes('计划 · '));
        expect(policyReceipts()).toHaveLength(1);
        expect(tierTraceOf(sid)).toEqual([`policy:${MODE_PAIR_APPROVAL_POLICY}:explicit`, 'mode:read-only']);
        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        await quitTui(entry, io);
      }
    },
  );

  // 乙路闭合确认 T6（F-B2-noclear 是承重行——「结算即清待发位」不是防御位）：纯策略形已发过回执（待发位曾被占）
  // → 聚焦会话被 retire（无驱动）→ 并给形 /permissions danger --approval-policy=never：策略半边与档位半边各自
  //「先进入一个会话」早返（零写入、不写新待发位），但档位半边早返仍走 settled() → emitPolicyReceipt——
  // 待发位若未在上一笔结算时清空即补发陈旧回执，挂在一条什么都没做的命令上
  it('【修前红·变异 F-B2-noclear】无会话并给形早返后 settled() 不补发陈旧策略回执（纯策略形发过回执 → retire → 并给形：策略回执零条、通知尾两条「先进入一个会话」）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-fb2-t6-data-'), rigDir('tui-yolo-fb2-t6-ws-'), {
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      // 1. 纯策略形：写入 + 回执立即发射（待发位被占后随即结算）
      let mark = io.output.length;
      io.send('/permissions --approval-policy=on-request\r');
      await until(() =>
        squash(io.output.slice(mark)).includes(squash('审批策略：on-request（即刻生效于后续工具调用）')),
      );
      // 2. 聚焦会话 retire → 无驱动（策略半边与档位半边都走「先进入一个会话」早返）
      expect(stack.manager.retire(sid)).toBe(true);
      expect(stack.driverOf(sid)).toBeUndefined();
      notifyCapture.calls.length = 0; // 发射账清零——自此起算的账只有本命令的
      // 3. 并给形（显式 never——第三形，携 onSettled）：两半边各自 warn 早返、零写入
      mark = io.output.length;
      io.send('/permissions danger --approval-policy=never\r');
      await until(() => notifyCapture.calls.some((call) => call.message === '先进入一个会话，再设置沙箱模式'));
      // 4. 断言：通知尾恰两条「先进入一个会话」（策略半边在前、档位半边在后）；策略回执零条（陈旧回执不补发）
      expect(notifyCapture.calls.map((call) => call.message).slice(-2)).toEqual([
        '先进入一个会话，再设置审批策略',
        '先进入一个会话，再设置沙箱模式',
      ]);
      expect(notifyCapture.calls.filter((call) => call.message.startsWith('审批策略：'))).toHaveLength(0);
      expect(notifyCapture.calls.every((call) => call.level === 'warn')).toBe(true);
      // 回执面直证：清账后屏上无任何策略回执行（两半边都未执行——无「审批策略：」回执）
      expect(squash(io.output.slice(mark))).not.toContain(squash('审批策略：on-request（'));
      expect(squash(io.output.slice(mark))).not.toContain(squash('审批策略：never（'));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });

  it('模式对 · 恢复值 = 最近一条 explicit ?? boot：显式 never → 经 R03 进 danger（配对）→ 切出恢复为 never（其后 mode-pair 条目不改写恢复基线）', async () => {
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(rigDir('tui-yolo-pair-rv-data-'), rigDir('tui-yolo-pair-rv-ws-'), {
      // 缺省翻档连坐（2026-12-07）：boot 策略显式 ask——与配对目标 / 恢复值可辨（不依赖缺省；乙路 §3.2 (B) 同法）
      flags: { noPlugins: false, debug: false, approval: 'ask' },
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(FOOTER_READY));
      const stack = stacks[0]!;
      const sid = stack.channels.focusedId!;
      const session = () => stack.driverOf(sid)!.session;
      let mark = io.output.length;
      io.send('/permissions --approval-policy=never\r');
      await until(() => squash(io.output.slice(mark)).includes(squash('审批策略：never（即刻生效于后续工具调用）')));
      mark = io.output.length;
      io.send('\x1b[Z');
      await until(() => io.output.slice(mark).includes(CONFIRM_TITLE));
      confirmDanger(io);
      await until(() => io.output.includes('无沙箱 · '));
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe(MODE_PAIR_APPROVAL_POLICY);
      mark = io.output.length;
      io.send('/permissions read-only\r');
      await until(() => squash(io.output.slice(mark)).includes(squash(sandboxModeReceipt('read-only'))));
      expect(tierTraceOf(stack, sid)).toEqual([
        'policy:never:explicit',
        'mode:danger',
        PAIR_TRACE,
        'policy:never:mode-pair', // 先策略恢复
        'mode:read-only', // 后档位
      ]);
      expect(foldSessionApprovalPolicy(session().events(), stack.approvalPolicy)).toBe('never');
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await quitTui(entry, io);
    }
  });
});

describe('R175 sessions-076 启动期模型目录探测 warn（07 §4.1 L276/L811 批注）', () => {
  it('当前生效模型不在目录 → 首画后发瞬时 warn，携三类成因指路（2026-12-10 模型解析指路批——同判据同一套指路）；在目录时零提示', async () => {
    // 支 A：模型不在目录 → warn 呈现。隔离数据目录无 settings.json → 指路
    // 点名目录与「无 settings.json」（与 run 入口 stderr 同源分叉——修前红：
    // 旧文案两事实皆不含）
    const badData = rigDir('tui-r175-076-bad-data-');
    const badWs = rigDir('tui-r175-076-bad-ws-');
    const bad = await rigEntry(badData, badWs, { model: 'faux-entry/ghost-model' });
    await until(() => stripAnsi(bad.io.output).includes('不在目录'));
    // notify 按终端宽度折行：断言一律走 squash（CI ubuntu 的 tmp 路径更短，
    // 折行位点落进「无 settings.json」内部——修前红：macOS 绿 / ubuntu 红）
    expect(squash(bad.io.output)).toContain(squash('当前模型 faux-entry/ghost-model 不在目录'));
    expect(squash(bad.io.output)).toContain(squash('无 settings.json'));
    // 路径断言走 squash（notify 行按终端宽度折行——去空白后连续比对）
    expect(squash(bad.io.output)).toContain(squash(badData));
    bad.io.send('\x04');
    expect(await bad.entry).toBe(0);

    // 支 B：模型在目录 → 零「不在目录」提示
    const okData = rigDir('tui-r175-076-ok-data-');
    const okWs = rigDir('tui-r175-076-ok-ws-');
    const ok = await rigEntry(okData, okWs);
    await until(() => ok.io.output.includes('工作区写 · '));
    expect(stripAnsi(ok.io.output)).not.toContain('不在目录');
    ok.io.send('\x04');
    expect(await ok.entry).toBe(0);
  });
});

describe('tui-entry R60 提交预检三检与同步拒绝回填', () => {
  it('凭证未就绪提交：notify error 含指路 /setup、原稿保留不入史、不达模型', async () => {
    const dataDir = rigDir('entry-r60-cred-data-');
    const ws = rigDir('entry-r60-cred-ws-');
    // 显式置空 FAUX_ENTRY_API_KEY → modelCredentialStatus === 'unconfigured'
    const t = await rigEntry(dataDir, ws, { env: { FAUX_ENTRY_API_KEY: undefined } });
    t.io.output = '';
    t.io.send('未就绪草稿\r');
    await until(() => stripAnsi(t.io.output).includes('/setup'));
    const screen = stripAnsi(t.io.output);
    expect(screen).toContain('凭证未就绪');
    expect(t.faux.state.callCount).toBe(0); // 不达模型
    // 草稿仍在输入框（清空后按 ↑ 无可召回：拒形不入史）
    t.io.send('\x03'); // ctrl+c：稿非空只清稿不退出（若稿已被清空则会直接退出）
    t.io.send('\x04');
    expect(await t.entry).toBe(0);
  });

  it('模型不在目录提交：notify error 指路 /model、不达模型', async () => {
    const dataDir = rigDir('entry-r60-cat-data-');
    const ws = rigDir('entry-r60-cat-ws-');
    const faux = fauxProvider({ provider: 'faux-cat', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-cat/nonexistent',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_CAT_API_KEY: 'k' },
    });
    await io.ready();
    io.output = '';
    io.send('测试目录外模型\r');
    await until(() => stripAnsi(io.output).includes('/model'));
    expect(stripAnsi(io.output)).toContain('不在当前可用目录');
    expect(faux.state.callCount).toBe(0);
    io.send('\x03'); // 清稿
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('含图稿切到不支持图的模型后提交：预检拒 + 暂存图保留 + 不达模型', async () => {
    const dataDir = rigDir('entry-r60-img-data-');
    const ws = rigDir('entry-r60-img-ws-');
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    const chunk = Buffer.concat([Buffer.alloc(4), Buffer.from('IHDR', 'ascii'), ihdr]);
    chunk.writeUInt32BE(13, 0);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk]);
    const file = join(ws, 'probe.png');
    writeFileSync(file, png);
    const faux = fauxProvider({
      provider: 'faux-imgcap',
      models: [
        { id: 'vision', input: ['text', 'image'] },
        { id: 'textonly', input: ['text'] },
      ],
    });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    let stackRef: ConversationStack | undefined;
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-imgcap/vision',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_IMGCAP_API_KEY: 'k' },
      onStack: (s) => void (stackRef = s),
    });
    await io.ready();
    io.send('看这张图');
    io.send(`\x1b[200~${file}\x1b[201~`);
    await until(() => stripAnsi(io.output).includes('[图片 #1]'));
    // 贴完图后切会话模型到纯文本模型（落 session/model 事件，sessionModelOf 立即生效）
    const sid = stackRef!.channels.focusedId!;
    const driver = stackRef!.driverOf(sid)!;
    driver.session.append('session/model', { model: 'faux-imgcap/textonly' });
    io.output = '';
    io.send('\r');
    await until(() => stripAnsi(io.output).includes('不支持图片输入'));
    expect(faux.state.callCount).toBe(0);
    // 切回视觉模型后直接按回车仍能把刚才保留的草稿和暂存图发出去
    driver.session.append('session/model', { model: 'faux-imgcap/vision' });
    io.send('\r');
    await until(() => faux.state.callCount === 1);
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('submitText 落账前同步拒：原稿回填输入框 + 含出路句「原稿已放回输入框，修正后重试」', async () => {
    const dataDir = rigDir('entry-r60-reject-data-');
    const ws = rigDir('entry-r60-reject-ws-');
    let stackRef: ConversationStack | undefined;
    const t = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
      onStack: (s) => void (stackRef = s),
    });
    // 写入坏 thinking-level 事件触发 launch 同步段（落账前）reject
    const sid = stackRef!.channels.focusedId!;
    const driver = stackRef!.driverOf(sid)!;
    driver.session.append('session/thinking-level', { level: 'bogus-level' });
    t.io.output = '';
    t.io.send('被拒原稿正文\r');
    await until(() => stripAnsi(t.io.output).includes('原稿已放回输入框，修正后重试'));
    // 原稿已回填输入框（再按一次 ctrl+c 只清稿不退出）
    t.io.send('\x03');
    t.io.send('\x04');
    expect(await t.entry).toBe(0);
  });
});

describe('tui-entry R61 CLI 初始 prompt 与会话策略（A 案）', () => {
  it('initialPrompt 在场：会话开启后自动提交一次、入输入史，且沿用 cwd 最新会话续接律（A 案）', async () => {
    const dataDir = rigDir('entry-r61-auto-data-');
    const ws = rigDir('entry-r61-auto-ws-');
    // 首启建会话 s1 并落一轮消息
    let s1Id = '';
    const first = await rigEntry(dataDir, ws, {
      onStack: (s) => {
        s1Id = s.channels.focusedId ?? '';
      },
    });
    first.io.send('首启探针\r');
    await until(() => first.faux.state.callCount === 1);
    await until(() => stripAnsi(first.io.output).includes('ok'));
    first.io.send('\x04');
    expect(await first.entry).toBe(0);

    // 二启带 initialPrompt：沿用 s1（cwd 最新会话），自动提交并入输入史
    let s2Stack: ConversationStack | undefined;
    const second = await rigEntry(dataDir, ws, {
      flags: { noPlugins: false, debug: false, initialPrompt: '请继续分析' },
      onStack: (s) => void (s2Stack = s),
    });
    await until(() => second.faux.state.callCount === 1);
    await until(() => stripAnsi(second.io.output).includes('ok'));
    // A 案：与首启同一会话 id（不另起新会话）
    const s2Id = s2Stack!.channels.focusedId!;
    if (s1Id !== '') expect(s2Id).toBe(s1Id);
    // durable 输入史已入册
    const probe = Persistence.open({
      dbPath: resolveDatabasePathIn(dataDir),
      dataDir,
      migrations: HOST_MIGRATION_TAIL,
    });
    try {
      const rows = probe.store.connection.prepare('SELECT text FROM input_history ORDER BY id DESC').all() as {
        text: string;
      }[];
      expect(rows.some((r) => r.text === '请继续分析')).toBe(true);
    } finally {
      probe.close();
    }
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('受保护态（引导面板选 setup 开向导）：初始 prompt 种入草稿保留、不自动提交', async () => {
    const dataDir = rigDir('entry-r61-guard-data-');
    const ws = rigDir('entry-r61-guard-ws-');
    const t = await rigEntry(dataDir, ws, {
      flags: { noPlugins: false, debug: false, initialPrompt: '等配完再发' },
      env: { FAUX_ENTRY_API_KEY: undefined }, // 触发启动引导面板
      onboardingKey: async () => 'enter', // 选进入 /setup 配置向导（受保护态）
    });
    // 给一点事件循环时间确认不会自动提交
    await new Promise((r) => setTimeout(r, 80));
    expect(t.faux.state.callCount).toBe(0); // 受保护态不自动提交
    // 退出向导（Esc）后草稿仍留在输入框（可见可编辑）
    t.io.send('\x1b');
    await until(() => stripAnsi(t.io.output).includes('等配完再发'));
    t.io.send('\x03');
    t.io.send('\x04');
    expect(await t.entry).toBe(0);
  });
});

describe('tui-entry R58 / R59 / R65 排队分组、Esc 中断重提、中断回填与候跑 /compact 全栈接线', () => {
  it('R65 忙态 Tab 提交 `/compact`：绕过任务门以命令件入队、run 终态出队执行 /compact（不送模型）', async () => {
    const dataDir = rigDir('entry-r65-compact-data-');
    const ws = rigDir('entry-r65-compact-ws-');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const faux = fauxProvider({ provider: 'faux-r65', models: [{ id: 'm1' }] });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf();
      },
      () => messageOf(),
    ]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-r65/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_R65_API_KEY: 'k' },
    });
    await io.ready();
    io.send('首轮问题\r');
    await until(() => faux.state.callCount === 1);
    await until(() => stripAnsi(io.output).includes('正在对话中'));
    // 忙态 Tab 排队 /compact：不被 R27 任务门拦，分组面板可见候跑组
    io.output = '';
    io.send('/compact\t');
    await until(() => stripAnsi(io.output).includes('排队的后续输入'));
    expect(stripAnsi(io.output)).not.toContain('在任务进行中不可用');
    // 释放首轮 run → run 终态自动出队执行 /compact（薄会话回执「本会话还很短」）
    release();
    await until(() => stripAnsi(io.output).includes('本会话还很短'));
    expect(faux.state.callCount).toBe(1); // /compact 未送模型
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R59 忙态 Tab 排队 + ctrl+c 用户中断：排队文本合并回填编辑器 + info 回执', async () => {
    const dataDir = rigDir('entry-r59-restore-data-');
    const ws = rigDir('entry-r59-restore-ws-');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const faux = fauxProvider({ provider: 'faux-r59', models: [{ id: 'm1' }] });
    faux.setResponses([
      async (_ctx, opts) => {
        const aborted = await new Promise<boolean>((resolve) => {
          const sig = opts?.signal;
          if (sig?.aborted) return resolve(true);
          sig?.addEventListener('abort', () => resolve(true), { once: true });
          void gate.then(() => resolve(false));
        });
        return aborted
          ? ({ ...messageOf(), content: [], stopReason: 'aborted' } as unknown as PiAssistantMessage)
          : messageOf();
      },
    ]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-r59/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_R59_API_KEY: 'k' },
    });
    await io.ready();
    io.send('首轮慢任务\r');
    await until(() => faux.state.callCount === 1);
    await until(() => stripAnsi(io.output).includes('正在对话中'));
    io.send('排队回填件\t');
    await until(() => stripAnsi(io.output).includes('排队的后续输入'));
    // ctrl+c 空稿打断 → 在队文本件回填到编辑器
    io.output = '';
    io.send('\x03');
    await until(() => stripAnsi(io.output).includes('已将排队中的 1 条消息放回输入框'));
    expect(stripAnsi(io.output)).toContain('排队回填件');
    release();
    // 编辑器草稿非空（ctrl+c 清稿，再 ctrl+d 退出）
    io.send('\x03');
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R58 忙态 steer 入队 + 按 Esc 中断即重提：steer 组可见、按 Esc 立即中断并把 steer 合批送模型', async () => {
    const dataDir = rigDir('entry-r58-resubmit-data-');
    const ws = rigDir('entry-r58-resubmit-ws-');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const faux = fauxProvider({ provider: 'faux-r58', models: [{ id: 'm1' }] });
    faux.setResponses([
      async (_ctx, opts) => {
        const aborted = await new Promise<boolean>((resolve) => {
          const sig = opts?.signal;
          if (sig?.aborted) return resolve(true);
          sig?.addEventListener('abort', () => resolve(true), { once: true });
          void gate.then(() => resolve(false));
        });
        return aborted
          ? ({ ...messageOf(), content: [], stopReason: 'aborted' } as unknown as PiAssistantMessage)
          : messageOf();
      },
      () => messageOf(),
    ]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-r58/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_R58_API_KEY: 'k' },
    });
    await io.ready();
    io.send('慢首问\r');
    await until(() => faux.state.callCount === 1);
    await until(() => stripAnsi(io.output).includes('正在对话中'));
    // 忙态 Enter 提交 steer 件 → 分组面板显 steer 组头与 Esc 尾注
    io.output = '';
    io.send('立刻转向\r');
    await until(() => stripAnsi(io.output).includes('下次工具调用后提交'));
    // 按 Esc 触发中断即重提 → 首 run aborted，steer 立即作为第二轮送模型
    io.output = '';
    io.send('\x1b');
    await until(() => faux.state.callCount === 2);
    await until(() => stripAnsi(io.output).includes('ok'));
    release();
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('[丙 N9] :memory: 运行态（dataDir=null）在 /sessions 按 ctrl+o 切视图密度静默免落盘，不红字「无法切换视图」', async () => {
    const ws = rigDir('entry-memory-view-ws-');
    const faux = fauxProvider({ provider: 'faux-memview', models: [{ id: 'm1' }] });
    faux.setResponses([() => messageOf()]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      memory: true,
      providers: [faux.provider],
      model: 'faux-memview/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_MEMVIEW_API_KEY: 'k' },
    });
    await io.ready();
    io.output = '';
    io.send('/sessions\r');
    await until(() => stripAnsi(io.output).includes('切换会话'));
    await until(() => stripAnsi(io.output).includes('紧凑')); // normal 视图页脚显「ctrl+o 紧凑」
    io.output = '';
    io.send('\x0f'); // ctrl+o 切换至 dense 紧凑视图
    await until(() => stripAnsi(io.output).includes('标准')); // dense 视图页脚改显「ctrl+o 标准视图」
    // 修前红：dataDir=null 时 onSessionPickerViewChange 返 false → 搜索行位红字「无法切换视图」
    expect(stripAnsi(io.output)).not.toContain('无法切换视图');
    io.send('\x03'); // Ctrl+C 收副屏（R183——退出走空查询 Esc / Ctrl+C）
    await until(() => io.output.includes('\x1b[?1049l'));
    io.send('\x04'); // Ctrl+D 退出进程
    expect(await entry).toBe(0);
  });
});

/* ================= Wave 7 泳道 1——会话命令族（R179 /fork 与 /new <名> · R186 /cd 与 /pwd · R187 血缘呈现） ================= */

describe('Wave 7 泳道 1——会话命令族（07 L288 R27 映射 + R179 /fork [名] / L292 /new [名] / L288 R186 /cd [dir] 与 /pwd / L283 R187 分叉血缘三处呈现）', () => {
  const FOOTER_READY = '工作区写 · ';
  const BUSY_HINT = '\x1b]9;4;3\x07';
  const IDLE_HINT = '\x1b]9;4;0\x07';
  const plain = (out: string): string => stripAnsi(out);
  /** OSC title 短 id 全列（起屏基线 + 每次切焦——按出现序） */
  const titleShorts = (out: string): string[] => [...out.matchAll(/· ([0-9a-f]{8})/g)].map((m) => m[1]!);

  /** 一轮对话闭合（首问 + 应答 ok + 闲态——行随首事件落库、首问快照物化）；overrides 透传 rigEntry */
  async function rigWithTurn(
    dataDir: string,
    ws: string,
    question = '探针一问',
    overrides: Partial<Parameters<typeof runTuiEntry>[0]> = {},
  ) {
    const rig = await rigEntry(dataDir, ws, overrides);
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.send(`${question}\r`);
    await until(() => rig.faux.state.callCount >= 1);
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    return rig;
  }

  /** 忙态窗 rig（首 run 迟响应手控——R27 门判据同 R27 describe 的 rigBusy） */
  async function rigBusy(dataDir: string, ws: string) {
    const rig = await rigEntry(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    rig.faux.setResponses([
      async () => {
        await gate;
        return messageOf();
      },
      () => messageOf(),
    ]);
    rig.io.send('一问\r');
    await until(() => rig.io.output.includes(BUSY_HINT));
    return { ...rig, release: () => releaseFirst() };
  }

  /** 退屏 + 库面读（行全集 + 事件——eventsOf 每次自开自关，读面不持库句柄跨调用） */
  async function quitAndRead(rig: Awaited<ReturnType<typeof rigEntry>>, dataDir: string) {
    rig.io.send('\x04');
    expect(await rig.entry).toBe(0);
    const open = (): Persistence =>
      Persistence.open({ dbPath: resolveDatabasePathIn(dataDir), dataDir, migrations: HOST_MIGRATION_TAIL });
    const persistence = open();
    let rows;
    try {
      rows = persistence.store.listSessionsAll();
    } finally {
      await persistence.close();
    }
    const eventsOf = (id: string): SessionEvent[] => {
      // 同步读（测试便利——better-sqlite3 同步 API；close 为 async 但 flush 空队列即时落定）
      const handle = open();
      try {
        return handle.store.loadEvents(id);
      } finally {
        void handle.close();
      }
    };
    return { rows, eventsOf };
  }

  /** 等屏谓词（超时回执携屏尾——闸拒 / 回执缺席形红因可直接读出，突变复证证据面） */
  async function seeThat(
    rig: { io: { output: string } },
    label: string,
    predicate: () => boolean,
    budgetMs = 2000,
  ): Promise<void> {
    try {
      await until(predicate, budgetMs);
    } catch (err) {
      throw new Error(`屏未见「${label}」——屏尾：${JSON.stringify(plain(rig.io.output).slice(-360))}`, { cause: err });
    }
  }

  /** 等屏文案（seeThat 的 includes 形） */
  async function see(rig: { io: { output: string } }, text: string, budgetMs = 2000): Promise<void> {
    return seeThat(rig, text, () => plain(rig.io.output).includes(text), budgetMs);
  }

  it('R27 任务门映射 + 归属律结构锁：/fork、/cd availableDuringTask=false；/pwd true 且 /cwd 隐藏别名；/new 描述含名参（修前红：/fork、/cd、/pwd 未入本地命令族）', async () => {
    const rig = await rigEntry(rigDir('w7-roster-data-'), rigDir('w7-roster-ws-'));
    await until(() => rig.io.output.includes(FOOTER_READY));
    const local = commandSurfaceCapture.localCommands ?? [];
    expect(local.find((c) => c.name === 'fork')?.availableDuringTask).toBe(false); // 终裁 18 取甲——codex Fork false
    expect(local.find((c) => c.name === 'cd')?.availableDuringTask).toBe(false); // codex Cd false（+ idle 判据）
    const pwd = local.find((c) => c.name === 'pwd');
    expect(pwd).toBeDefined();
    expect(pwd?.availableDuringTask).not.toBe(false); // /pwd true 组（/cwd 别名）
    expect(pwd?.aliases).toContain('cwd');
    const newCmd = local.find((c) => c.name === 'new');
    expect(newCmd?.availableDuringTask).not.toBe(false); // 切焦类例外维持 true（既有有意偏离不动）
    expect(newCmd?.description).toBe('新建会话'); // 07 L289 2026-12-14 精简短语
    // 斜杠菜单命令说明精简卫生锁（07 L289 2026-12-14）：全量本地命令均须单行无换行、无长括注、长度 ≤ 14 字
    for (const cmd of local) {
      expect(cmd.description, `/${cmd.name} 缺说明`).toBeTruthy();
      expect(cmd.description, `/${cmd.name} 说明含换行`).not.toContain('\n');
      expect(cmd.description, `/${cmd.name} 说明含长括号或破折号`).not.toMatch(/[（(]|——|用法：/);
      expect([...(cmd.description ?? '')].length, `/${cmd.name} 说明过长：${cmd.description}`).toBeLessThanOrEqual(14);
    }
    await quitAndRead(rig, rigDir('w7-roster-data-'));
  });

  it('R179／R187：/fork 零参 → 分叉切焦（回执短 id = OSC title）+ 转录血缘块「• 分叉自 <父题> (<父短id>)」+ 头卡血缘行 + /sessions 行后缀「⟲ 分叉自 <父短id>」+ 旧会话在册可切回（修前红：/fork 落未识别命令兜底、零血缘行）', async () => {
    const dataDir = rigDir('w7-fork-data-');
    const ws = rigDir('w7-fork-ws-');
    // COLORTERM 真彩钉扎：accent 色以精确色形出 SGR（缺省探测档随 shell 环境漂移——字节级断言须确定）
    const rig = await rigWithTurn(dataDir, ws, '探针一问', { env: { COLORTERM: 'truecolor' } });
    const parentShort = titleShorts(rig.io.output).at(-1)!; // 起屏基线 title 的短 id = 源会话
    expect(parentShort).toMatch(/^[0-9a-f]{8}$/);
    rig.io.send('/fork\r');
    await until(() => plain(rig.io.output).includes('已分叉：'));
    const forkShort = /已分叉：([0-9a-f]{8})/.exec(plain(rig.io.output))![1]!;
    expect(forkShort).not.toBe(parentShort);
    // 切焦可见位：OSC title 短 id 更新（切焦 repaint 驱动）
    await until(() => titleShorts(rig.io.output).at(-1) === forkShort);
    // ① 转录 durable 血缘块：重画后首块出「• 分叉自 <父题> (<父短id>)」（父题 = 首问快照）
    const screen = plain(rig.io.output);
    expect(screen).toContain(`• 分叉自 探针一问 (${parentShort})`);
    // ①-样式位（冷读首轮 F3 M31——e2e 只断言去 ANSI 文本时 noticesOf 的 lineage 透传拆掉仍绿）：
    // 血缘块的父题与短 id 着 accent（暗板 accent 精确色——色板单源推导 SGR，不手抄色号），
    // 「分叉自」与括号 dim；结构位缺席的普通通知是整行 dim、无 accent 段——字节级可辨
    const accentColor = resolveTheme(DARK_PALETTE, 'truecolor').accent;
    if (accentColor === undefined) throw new Error('暗板 accent 真彩档缺席——色板漂移（R08：accent 精确色形）');
    const accent = `\x1b[${colorSgrFg(accentColor)}m`;
    expect(accent).toMatch(/^\x1b\[38;2;\d+;\d+;\d+m$/); // 真彩精确色形在场（探测档钉扎生效）
    expect(rig.io.output).toContain(
      ` 分叉自 \x1b[0m${accent}探针一问\x1b[0m\x1b[2m (\x1b[0m${accent}${parentShort}\x1b[0m`,
    );
    // ② 头卡血缘行「分叉自：<父题> · 截止 seq N」（现行头卡件最小加法）
    expect(screen).toContain('分叉自：探针一问 · 截止 seq ');
    // ③ /sessions 行后缀 dim「⟲ 分叉自 <父短id>」
    rig.io.send('/sessions\r');
    await until(() => rig.io.output.includes('切换会话'));
    expect(plain(rig.io.output)).toContain(`⟲ 分叉自 ${parentShort}`);
    rig.io.send('\x03');
    await until(() => rig.io.output.includes('\x1b[?1049l'));
    // 旧会话保留可切回：/resume <父短id>（R178 前缀寻址）→ 续接 + 切焦回源
    rig.io.send(`/resume ${parentShort}\r`);
    await until(() => plain(rig.io.output).includes(`已续接：`));
    await until(() => titleShorts(rig.io.output).at(-1) === parentShort);
    const { rows, eventsOf } = await quitAndRead(rig, dataDir);
    const parent = rows.find((row) => row.id.startsWith(parentShort))!;
    const fork = rows.find((row) => row.id.startsWith(forkShort))!;
    expect(fork.origin).toBe('fork');
    expect(fork.parentId).toBe(parent.id);
    expect(fork.title).toBe('探针一问（分叉）'); // 无名 fork 缺省题（05 L565）
    // 种子形状不变（05 §5.2 露头契约）：种子前缀 = 源日志 [0..最后闭合边界]（缺省边界
    // = 最后 turn/end，其后的 run 结算尾事件不进前缀）+ end-seed；血缘 notice 为其后首条新事件
    const parentEvents = eventsOf(parent.id);
    const forkEvents = eventsOf(fork.id);
    const boundary = parentEvents.map((event) => event.type).lastIndexOf('turn/end');
    expect(boundary).toBeGreaterThanOrEqual(0);
    expect(fork.seedLength).toBe(boundary + 2);
    expect(forkEvents.slice(0, boundary + 1).map((event) => [event.seq, event.type])).toEqual(
      parentEvents.slice(0, boundary + 1).map((event) => [event.seq, event.type]),
    ); // 前缀逐事件等长等形
    expect(forkEvents[fork.seedLength - 1]!.type).toBe('session/end-seed');
    expect(forkEvents[fork.seedLength]!.type).toBe('session/notice');
    expect(rows).toHaveLength(2); // 旧会话在册
  });

  it('R179：/fork <名> → 新会话题 = 名（净化 + 200 帽与 /rename 同源）；空会话 /fork → 错误行不落库（修前红：未注册兜底）', async () => {
    // 空会话拒：起屏零事件会话无可分叉对话——错误行、零新行
    const emptyData = rigDir('w7-fork-empty-data-');
    const empty = await rigEntry(emptyData, rigDir('w7-fork-empty-ws-'));
    await until(() => empty.io.output.includes(FOOTER_READY));
    empty.io.send('/fork\r');
    await until(() => plain(empty.io.output).includes('空会话'));
    expect(plain(empty.io.output)).not.toContain('已分叉：');
    expect((await quitAndRead(empty, emptyData)).rows).toHaveLength(0);
    // 带名：显式题落新会话行（不取缺省题）；帽沿 clampTitleText——210 字硬截 200
    const dataDir = rigDir('w7-fork-name-data-');
    const rig = await rigWithTurn(dataDir, rigDir('w7-fork-name-ws-'));
    rig.io.send(`/fork ${'乙'.repeat(210)}\r`);
    await until(() => plain(rig.io.output).includes('已分叉：'));
    const { rows } = await quitAndRead(rig, dataDir);
    const fork = rows.find((row) => row.origin === 'fork')!;
    expect(fork.title).toBe('乙'.repeat(200));
  });

  it('R27 同律：在飞 run 期 /fork 与 /cd 拒且草稿保留（修前红：命令不存在——落未识别命令而非任务门）', async () => {
    const rig = await rigBusy(rigDir('w7-gate2-data-'), rigDir('w7-gate2-ws-'));
    rig.io.send('/fork\r');
    await until(() => rig.io.output.includes("'/fork' 在任务进行中不可用"));
    rig.io.send('x');
    await until(() => plain(rig.io.output).includes('/forkx')); // 草稿保留（非清稿后回填）
    rig.io.send('\x15');
    rig.io.send(`/cd ${rigDir('w7-gate2-target-')}\r`);
    await until(() => rig.io.output.includes("'/cd' 在任务进行中不可用"));
    expect(plain(rig.io.output)).not.toContain('工作目录已切换');
    rig.io.send('\x15');
    rig.release();
    await until(() => rig.io.output.includes(IDLE_HINT));
    await quitAndRead(rig, rigDir('w7-gate2-data-'));
  });

  it('R179：/new <名> → 建会话并落标题（stageSessionTitle——净化 + 200 帽与 /rename 同源）；/help 命令册描述含名参（修前红：带参 fail-loud）', async () => {
    const dataDir = rigDir('w7-new-name-data-');
    const rig = await rigEntry(dataDir, rigDir('w7-new-name-ws-'));
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.send('/help\r');
    await until(() => plain(rig.io.output).includes('/new')); // 命令册开屏
    expect(plain(rig.io.output)).toContain('新建会话');
    rig.io.send('q');
    await until(() => rig.io.output.includes('\x1b[?1049l'));
    rig.io.send('/new 命名会话\r');
    await until(() => plain(rig.io.output).includes('新会话：'));
    rig.io.send('新会话探针\r'); // 首事件落库（行随首事件落——createSession 零 I/O）
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    rig.io.send(`/new \x1b[2J${'甲'.repeat(210)}\r`); // 帽：ANSI 剥除 + 硬截 200
    await until(() => [...plain(rig.io.output).matchAll(/新会话：/g)].length >= 2);
    rig.io.send('帽会话探针\r');
    await until(() => rig.faux.state.callCount >= 2);
    await until(() => rig.io.output.includes(IDLE_HINT));
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows.map((row) => row.title)).toEqual(expect.arrayContaining(['命名会话', '甲'.repeat(200)]));
    for (const row of rows) expect(row.origin).toBe('conversation'); // /new 不走 fork
  });

  it('R186：空历史会话 /cd <相对路径> → create 新会话 workspaceRoot = 目标 + 聚焦切换 + 旧会话可切回；相对路径以聚焦工作区根为基且随切焦随动（冷读首轮 F2 M28——原用例全用绝对路径，基位拆掉仍绿）；目标非目录 → 「无法切换：<原因>」会话不动', async () => {
    const dataDir = rigDir('w7-cd-create-data-');
    const ws = rigDir('w7-cd-create-ws-');
    // 目标 = 聚焦工作区根下的子目录，命令用相对路径寻址（基 = 聚焦根而非进程 cwd——
    // cwd 下无此目录，基位错即「目录不存在」）
    const target = join(ws, 'rel-target');
    mkdirSync(target);
    const rig = await rigEntry(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.columns = 240; // 加宽——回执携全路径，macOS 临时根下 100 列即硬折行（全文匹配须单行）
    rig.io.emitResize();
    // resize 帧静默位（tui-entry 计数 +1 假红两 sighting 定谳——12-09 夜跑
    // B10 同族 + coverage 插桩慢执行）：resize 触发全帧重画 + 75ms 权威重建，
    // 慢执行下重建帧可晚于紧随取值落帧——「会话零触碰」计数基线被迟到帧
    // 多算一行。先跨 75ms 权威重建窗、再等一拍等长（无在飞帧）才取基线。
    await new Promise((resolve) => setTimeout(resolve, 90));
    let stableLen = rig.io.output.length;
    await until(() => rig.io.output.length === stableLen, 3_000);
    const oldShort = titleShorts(rig.io.output).at(-1)!;
    // 目标非目录：文件路径 → 错误行「无法切换：…」+ 会话零触碰（title 不变）
    const filePath = join(target, 'not-a-dir.txt');
    writeFileSync(filePath, 'x');
    const before = titleShorts(rig.io.output).length;
    rig.io.send(`/cd ${filePath}\r`);
    await until(() => plain(rig.io.output).includes('无法切换：'));
    expect(titleShorts(rig.io.output)).toHaveLength(before); // 未切焦
    // 空历史会话（零闭合边界）→ create 路（相对路径）
    const canonical = canonicalWorkspaceRoot(target);
    rig.io.send('/cd rel-target\r');
    await see(rig, `工作目录已切换：${canonical}`);
    const newShort = titleShorts(rig.io.output).at(-1)!;
    expect(newShort).not.toBe(oldShort);
    // 基位随聚焦会话随动：第二次相对 /cd 以**新**聚焦根（rel-target）为基——
    // 基若钉在启动根或进程 cwd，rel-nested 即不可达
    const nested = join(target, 'rel-nested');
    mkdirSync(nested);
    const nestedCanonical = canonicalWorkspaceRoot(nested);
    rig.io.send('/cd rel-nested\r');
    await see(rig, `工作目录已切换：${nestedCanonical}`);
    const nestedShort = titleShorts(rig.io.output).at(-1)!;
    expect(nestedShort).not.toBe(newShort);
    rig.io.send('cd探针\r'); // 新会话首事件落库（行携 workspaceRoot）
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    // 旧会话保留可切回（活体空白会话——R175 幂等例外 + R178 前缀寻址）
    rig.io.send(`/resume ${oldShort}\r`);
    await until(() => titleShorts(rig.io.output).at(-1) === oldShort);
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows).toHaveLength(1); // 旧会话与首个 /cd 会话皆零事件无行（库行真源律）；末次新会话 1 行
    expect(rows[0]!.id.startsWith(nestedShort)).toBe(true);
    expect(rows[0]!.workspaceRoot).toBe(nestedCanonical);
    expect(rows[0]!.origin).toBe('conversation');
    expect(rows[0]!.parentId).toBeUndefined();
  });

  it('R186：有历史会话 /cd <dir> → fork 新会话（前缀等长 + workspaceRoot = 目标 + parent = 源）+ 血缘块；fork 失败 → 原会话零触碰 + 「切换失败：<原因>」', async () => {
    const dataDir = rigDir('w7-cd-fork-data-');
    const ws = rigDir('w7-cd-fork-ws-');
    const target = rigDir('w7-cd-fork-target-');
    const rig = await rigWithTurn(dataDir, ws);
    const sourceShort = titleShorts(rig.io.output).at(-1)!;
    const canonical = canonicalWorkspaceRoot(target);
    rig.io.send(`/cd ${target}\r`);
    await until(() => plain(rig.io.output).includes(`工作目录已切换：${canonical}`));
    await until(() => plain(rig.io.output).includes(`• 分叉自 探针一问 (${sourceShort})`)); // fork 路同落血缘块
    const { rows, eventsOf } = await quitAndRead(rig, dataDir);
    const source = rows.find((row) => row.id.startsWith(sourceShort))!;
    const forked = rows.find((row) => row.origin === 'fork')!;
    expect(forked.parentId).toBe(source.id);
    expect(forked.workspaceRoot).toBe(canonical); // 05 L423 覆盖位——子会话锚 = 目标
    expect(source.workspaceRoot).not.toBe(canonical); // 源锚不可变不翻
    const sourceEvents = eventsOf(source.id);
    const boundary = sourceEvents.map((event) => event.type).lastIndexOf('turn/end');
    expect(forked.seedLength).toBe(boundary + 2); // 前缀等长（缺省边界 = 最后闭合 turn + end-seed）
    expect(
      eventsOf(forked.id)
        .slice(0, boundary + 1)
        .map((event) => [event.seq, event.type]),
    ).toEqual(sourceEvents.slice(0, boundary + 1).map((event) => [event.seq, event.type]));
    expect(forked.title).toBe('探针一问（分叉）');
    // fork 失败路：manager.fork 抛错（洪水闸 / 封印位同形 throw——此处以实例位替换
    // 模拟）→ 「切换失败：<foldErrorText>」+ 原会话零触碰（不切焦）+ 零新会话落库
    const dataDir2 = rigDir('w7-cd-fail-data-');
    let stack2: ConversationStack | undefined;
    const rig2 = await rigEntry(dataDir2, rigDir('w7-cd-fail-ws-'), { onStack: (stack) => (stack2 = stack) });
    await until(() => rig2.io.output.includes(FOOTER_READY));
    rig2.io.send('探针一问\r');
    await until(() => rig2.faux.state.callCount >= 1);
    await until(() => rig2.io.output.includes('ok'));
    await until(() => rig2.io.output.includes(IDLE_HINT));
    expect(stack2).toBeDefined();
    stack2!.manager.fork = async () => {
      throw new BaseError('SESSION_SPAWN_RATE_LIMIT', '会话增生限流');
    };
    const before = titleShorts(rig2.io.output).length;
    rig2.io.send(`/cd ${rigDir('w7-cd-fail-target-')}\r`);
    await until(() => plain(rig2.io.output).includes('切换失败：'));
    expect(plain(rig2.io.output)).toContain('SESSION_SPAWN_RATE_LIMIT'); // foldErrorText 折面（BaseError 码直呈）
    expect(plain(rig2.io.output)).not.toContain('工作目录已切换');
    expect(titleShorts(rig2.io.output)).toHaveLength(before); // 未切焦——原会话零触碰
    const read2 = await quitAndRead(rig2, dataDir2);
    expect(read2.rows.filter((row) => row.origin === 'fork')).toHaveLength(0); // 零新会话落库
  });

  it('R186：/pwd 裸参 info 报聚焦会话工作区根（与 footer 目录段同源）；带参 = 用法行；/cwd 隐藏别名同效', async () => {
    const ws = rigDir('w7-pwd-ws-');
    const rig = await rigEntry(rigDir('w7-pwd-data-'), ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    const canonical = canonicalWorkspaceRoot(ws);
    rig.io.send('/pwd\r');
    await until(() => plain(rig.io.output).includes(canonical)); // info 回执携聚焦工作区根全路径
    rig.io.send('/cwd\r'); // 别名同效（第二帧回执——计数 +1）
    await until(() => plain(rig.io.output).split(canonical).length >= 3);
    rig.io.send('/pwd extra\r');
    await until(() => rig.io.output.includes('/pwd 不带参数')); // 带参 = 用法行（恰零参族 fail-loud 既有形）
    await quitAndRead(rig, rigDir('w7-pwd-data-'));
  });

  /* ---- 冷读首轮清偿（Wave 7 泳道 1 首轮独立冷读 F2 / F3）——/cd 规范闸门与参数形九处零锁、三处锁过弱 ---- */

  /** 可打断忙态 rig（faux 应答监听中止信号即回 aborted——R59 同形）：候跑件 ctrl+c 打断后留队的真排队形前置 */
  async function rigBusyInterruptible(dataDir: string, ws: string) {
    const faux = fauxProvider({ provider: 'faux-w7-int', models: [{ id: 'm1' }] });
    faux.setResponses([
      async (_ctx, opts) => {
        const aborted = await new Promise<boolean>((resolve) => {
          const sig = opts?.signal;
          if (sig?.aborted) return resolve(true);
          sig?.addEventListener('abort', () => resolve(true), { once: true });
        });
        return aborted
          ? ({ ...messageOf(), content: [], stopReason: 'aborted' } as unknown as PiAssistantMessage)
          : messageOf();
      },
      () => messageOf(),
    ]);
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      version: 'test',
      dataDir,
      providers: [faux.provider],
      model: 'faux-w7-int/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_W7_INT_API_KEY: 'k' },
    });
    await io.ready();
    return { entry, io, faux };
  }

  it('R186 闸门·排队候跑：闲态下聚焦会话有留队候跑件（忙态 Tab 命令件 + ctrl+c 打断——命令件不随中断回填）→ /cd 拒「无法切换：有排队中的输入」、不切焦、零新会话落库（冷读首轮 F2 M17——修前红：闸拆后照常切换）', async () => {
    const dataDir = rigDir('w7-cd-waiting-data-');
    const ws = rigDir('w7-cd-waiting-ws-');
    const target = rigDir('w7-cd-waiting-target-');
    const rig = await rigBusyInterruptible(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.send('首轮慢任务\r');
    await until(() => rig.faux.state.callCount === 1);
    await until(() => plain(rig.io.output).includes('正在对话中'));
    // 忙态 Tab 候跑命令件入队（R65 既有路——绕过任务门、原文留存）
    rig.io.send('/compact\t');
    await until(() => plain(rig.io.output).includes('排队的后续输入'));
    // 空稿 ctrl+c 打断在飞 run：命令件留队（R59 中断回填只弹文本件；aborted 终态不续跑候跑链）
    const sourceShort = titleShorts(rig.io.output).at(-1)!;
    rig.io.output = '';
    rig.io.send('\x03');
    await until(() => rig.io.output.includes(IDLE_HINT));
    expect(plain(rig.io.output)).not.toContain('放回输入框'); // 队内只命令件——无文本回填
    expect(plain(rig.io.output)).not.toContain('本会话还很短'); // 命令件未出队执行（搁浅留队）
    // 闲态 + 留队候跑：/cd 闸拒
    rig.io.send(`/cd ${target}\r`);
    await see(rig, '无法切换：有排队中的输入');
    expect(plain(rig.io.output)).not.toContain('工作目录已切换');
    expect(titleShorts(rig.io.output).at(-1)).toBe(sourceShort); // 未切焦——原会话零触碰（切焦即换 title 短 id）
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows).toHaveLength(1); // 仅源会话一行；零新会话落库
    expect(rows[0]!.workspaceRoot).not.toBe(canonicalWorkspaceRoot(target));
  });

  it('R186 闸门·在飞提问：应答窗在场（/rename 无参开问）时 /cd 拒「无法切换：有待回答的提问或打开的面板」、不切焦（冷读首轮 F2 M18——经 tui-entry 装配的 /cd 内联执行体直调〔键盘路应答车吃键结构不可达——候跑命令件出队同路的真实执行体〕；修前红：闸拆后照常切换）', async () => {
    const dataDir = rigDir('w7-cd-ask-data-');
    const ws = rigDir('w7-cd-ask-ws-');
    const target = rigDir('w7-cd-ask-target-');
    const rig = await rigEntry(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    const focusedShort = titleShorts(rig.io.output).at(-1)!;
    rig.io.send('/rename\r'); // 无参 → 应答窗开（无题会话问句「为会话命名」）
    await until(() => plain(rig.io.output).includes('为会话命名'));
    await until(() => plain(rig.io.output).includes('待处置')); // 注意态 title 外显——应答窗在场判据
    const cd = commandSurfaceCapture.localCommands?.find((command) => command.name === 'cd');
    expect(cd?.inlineArgs).toBeDefined(); // 结构锁：带参形经内联执行体
    cd!.inlineArgs!.run([target], target);
    await see(rig, '无法切换：有待回答的提问或打开的面板');
    expect(plain(rig.io.output)).not.toContain('工作目录已切换');
    expect(titleShorts(rig.io.output).at(-1)).toBe(focusedShort); // 未切焦（注意态交替拍帧仍携聚焦会话短 id）
    // 收场：Esc 取消提问（保守值空串——空输入 = 取消不落库）→ 注意态归位重写常态
    // title（末帧 OSC 0 title 不再携「待处置」——应答窗已收的可观测位）
    rig.io.send('\x1b');
    const lastTitle = (): string => [...rig.io.output.matchAll(/\x1b\]0;([^\x07]*)\x07/g)].at(-1)?.[1] ?? '';
    await until(() => lastTitle() !== '' && !lastTitle().includes('待处置'));
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows).toHaveLength(0); // 零事件会话无行——零新会话、改名未落库
  });

  // root 下权限位不生效（accessSync 恒过——非 root 运行面才可复现拒形）
  it.skipIf(process.getuid?.() === 0)(
    'R186 闸门·目标不可读：目录在位但无读 / 执行权限 → 「无法切换：<路径>（<原因>）」、不切焦、零新会话落库（冷读首轮 F2 M26——修前红：权限闸拆后照常切换）',
    async () => {
      const dataDir = rigDir('w7-cd-unreadable-data-');
      const ws = rigDir('w7-cd-unreadable-ws-');
      const locked = rigDir('w7-cd-locked-');
      chmodSync(locked, 0o000);
      try {
        const rig = await rigEntry(dataDir, ws);
        await until(() => rig.io.output.includes(FOOTER_READY));
        const focusedShort = titleShorts(rig.io.output).at(-1)!;
        rig.io.send(`/cd ${locked}\r`);
        await see(rig, '无法切换：');
        const screen = plain(rig.io.output);
        expect(screen).toContain(`无法切换：${locked}（`); // 「<路径>（<原因>）」形——原因文案折面不锁
        expect(screen).not.toContain('不是目录'); // 目录在位——拒因是权限位
        expect(screen).not.toContain('工作目录已切换');
        expect(titleShorts(rig.io.output).at(-1)).toBe(focusedShort); // 未切焦
        const { rows } = await quitAndRead(rig, dataDir);
        expect(rows).toHaveLength(0); // 零新会话落库
      } finally {
        chmodSync(locked, 0o700); // 复位——afterAll 递归清可读
      }
    },
  );

  it('R186 参数形·裸参回主目录：/cd 不带参 → 主目录起新会话（HOME 钉到临时目录——不碰真实主目录；冷读首轮 F2 M35——修前红：裸参落到聚焦根）', async () => {
    const dataDir = rigDir('w7-cd-home-data-');
    const ws = rigDir('w7-cd-home-ws-');
    const fakeHome = rigDir('w7-cd-home-home-');
    const rig = await rigEntry(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.columns = 240; // 加宽——回执携全路径（100 列即硬折行）
    rig.io.emitResize();
    const oldShort = titleShorts(rig.io.output).at(-1)!;
    const canonicalHome = canonicalWorkspaceRoot(fakeHome);
    expect(canonicalHome).not.toBe(canonicalWorkspaceRoot(ws)); // 主目录 ≠ 聚焦根——裸参落点可辨
    const prevHome = process.env.HOME;
    process.env.HOME = fakeHome; // os.homedir() POSIX 读 $HOME——命令时现取（vitest fork 池进程级隔离）
    try {
      rig.io.send('/cd\r');
      await see(rig, `工作目录已切换：${canonicalHome}`);
    } finally {
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
    }
    const homeShort = titleShorts(rig.io.output).at(-1)!;
    expect(homeShort).not.toBe(oldShort);
    rig.io.send('主目录探针\r'); // 新会话首事件落库（行携 workspaceRoot = 主目录）
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    rig.io.send(`/resume ${oldShort}\r`);
    await until(() => titleShorts(rig.io.output).at(-1) === oldShort);
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id.startsWith(homeShort)).toBe(true);
    expect(rows[0]!.workspaceRoot).toBe(canonicalHome);
  });

  it('R186 参数形·`~` 展开：/cd ~ 与 /cd ~/ 皆落主目录（HOME 钉到临时目录；冷读首轮 F2 M27——修前红：`~` 不展开即字面目录名「目录不存在」）', async () => {
    const dataDir = rigDir('w7-cd-tilde-data-');
    const ws = rigDir('w7-cd-tilde-ws-');
    const fakeHome = rigDir('w7-cd-tilde-home-');
    const rig = await rigEntry(dataDir, ws);
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.columns = 240; // 加宽——回执携全路径（100 列即硬折行）
    rig.io.emitResize();
    const canonicalHome = canonicalWorkspaceRoot(fakeHome);
    const switched = (): number => plain(rig.io.output).split(`工作目录已切换：${canonicalHome}`).length - 1;
    const prevHome = process.env.HOME;
    process.env.HOME = fakeHome;
    try {
      rig.io.send('/cd ~\r'); // 整体 `~` → 主目录
      await seeThat(rig, '第 1 次「工作目录已切换：<主目录>」', () => switched() >= 1);
      rig.io.send('/cd ~/\r'); // `~/` 前缀形（尾空段）→ 主目录
      await seeThat(rig, '第 2 次「工作目录已切换：<主目录>」', () => switched() >= 2);
      expect(plain(rig.io.output)).not.toContain('无法切换'); // 两形皆达——非字面 `~` 目录
    } finally {
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
    }
    const homeShort = titleShorts(rig.io.output).at(-1)!;
    rig.io.send('波浪探针\r');
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    const { rows } = await quitAndRead(rig, dataDir);
    expect(rows).toHaveLength(1); // 首次 `~` 会话零事件无行；末次 1 行
    expect(rows[0]!.id.startsWith(homeShort)).toBe(true);
    expect(rows[0]!.workspaceRoot).toBe(canonicalHome);
  });

  it('R179 校验位：/new <名> 与 /fork <名> 名净化归空（零宽字符）→ 提交前门拒（warn 回执 + 草稿全量保留）、零会话落库 / 零分叉（冷读首轮 F3 M29——titleArgValidate 拆掉仍绿；修前红：校验拆后照常建会话 / 分叉）', async () => {
    const invisible = '​​'; // 零宽空格——clampTitleText 净化归空（零宽字符不上屏——草稿保留以再回车二次触发校验为行为证据）
    // /new：起屏零事件会话——校验拆后即建带空名会话（「新会话：」回执 + 落行）
    const newData = rigDir('w7-title-new-data-');
    const newRig = await rigEntry(newData, rigDir('w7-title-new-ws-'));
    await until(() => newRig.io.output.includes(FOOTER_READY));
    newRig.io.send(`/new ${invisible}\r`);
    await see(newRig, '不可见字符');
    expect(plain(newRig.io.output)).not.toContain('新会话：'); // 未建会话
    newRig.io.send('\r'); // 草稿仍在（提交前门不清稿）——再回车二次触发校验、回执计数 +1
    await seeThat(
      newRig,
      '第 2 次「不可见字符」回执',
      () => plain(newRig.io.output).split('不可见字符').length - 1 >= 2,
    );
    expect(plain(newRig.io.output)).not.toContain('新会话：');
    newRig.io.send('\x15'); // 清稿后退场
    expect((await quitAndRead(newRig, newData)).rows).toHaveLength(0); // 零会话落库
    // /fork：有历史会话——校验拆后即分叉
    const forkData = rigDir('w7-title-fork-data-');
    const forkRig = await rigWithTurn(forkData, rigDir('w7-title-fork-ws-'));
    forkRig.io.send(`/fork ${invisible}\r`);
    await see(forkRig, '不可见字符');
    expect(plain(forkRig.io.output)).not.toContain('已分叉：');
    forkRig.io.send('\r'); // 草稿保留——二次触发
    await seeThat(
      forkRig,
      '第 2 次「不可见字符」回执',
      () => plain(forkRig.io.output).split('不可见字符').length - 1 >= 2,
    );
    expect(plain(forkRig.io.output)).not.toContain('已分叉：');
    forkRig.io.send('\x15');
    const { rows } = await quitAndRead(forkRig, forkData);
    expect(rows.filter((row) => row.origin === 'fork')).toHaveLength(0); // 零分叉落库
    expect(rows).toHaveLength(1); // 仅源会话
  });

  it('R187 头卡血缘行只认 fork：委派子会话（origin delegation 携 parent_id）切焦重画——头卡不出「分叉自」行、子会话正文照常重画（冷读首轮 F3 M30——经 tui-entry 装配闭包 sessionLineageOf；origin 判拆掉仍绿→修前红：错出「分叉自：<父题>」）', async () => {
    const dataDir = rigDir('w7-lineage-origin-data-');
    const ws = rigDir('w7-lineage-origin-ws-');
    let runtimeRef: HostRuntime | undefined;
    let stackRef: ConversationStack | undefined;
    const rig = await rigEntry(dataDir, ws, {
      onRuntime: (rt) => void (runtimeRef = rt),
      onStack: (stack) => void (stackRef = stack),
    });
    await until(() => rig.io.output.includes(FOOTER_READY));
    rig.io.send('父问\r'); // 父会话一轮——有展示题（origin 判拆掉时血缘行会带父题可见）
    await until(() => rig.faux.state.callCount >= 1);
    await until(() => rig.io.output.includes('ok'));
    await until(() => rig.io.output.includes(IDLE_HINT));
    expect(runtimeRef).toBeDefined();
    expect(stackRef).toBeDefined();
    const parentId = stackRef!.channels.focusedId!;
    // 委派子会话行：origin delegation + parent_id（schema 允许形〔05 §5.1 血缘父会话〕——
    // persistence 层直铸并落首事件成行；现行 manager.create 委派路不写 parent_id）
    const child = runtimeRef!.persistence.createSession({
      origin: 'delegation',
      parentId,
      workspaceRoot: canonicalWorkspaceRoot(ws),
    });
    child.append('turn/start', {});
    child.append('user/message', { content: '子任务探针', source: 'user' });
    await runtimeRef!.persistence.flush();
    const childShort = child.sessionId.slice(0, 8);
    rig.io.output = '';
    rig.io.send(`/resume ${childShort}\r`); // 切焦到委派子会话——权威重建重画头卡
    await until(() => titleShorts(rig.io.output).at(-1) === childShort);
    await until(() => plain(rig.io.output).includes('子任务探针')); // 子会话转录已重画
    const screen = plain(rig.io.output);
    expect(screen).toContain('  >_ berry-agent (vtest)'); // 头卡本体在场（血缘行若出必在此帧）
    expect(screen).not.toContain('分叉自'); // 委派非分叉——零血缘行
    expect(screen).not.toContain('截止 seq'); // 头卡血缘行尾段亦零
    await quitAndRead(rig, dataDir);
  });

  it('R187 ① 续接重画含首次压缩之后（07 篇 L283 追注回归锁的转录面——冷读首轮 S1）：/fork → 续写五轮 → /compact 首次压缩（规划越过非 turn 体事件——血缘 notice 不入窗口；遮蔽覆盖血缘位的形由 session-notice 件直接构造例锁住）→ 切焦重画，转录血缘块仍在、accent 样式不变（修前红：collect 随遮蔽归 []、血缘块消失）', async () => {
    const dataDir = rigDir('w7-fork-compact-data-');
    const ws = rigDir('w7-fork-compact-ws-');
    const rig = await rigWithTurn(dataDir, ws, '探针一问', { env: { COLORTERM: 'truecolor' } });
    const forkCompactSummary = [
      '1. 任务概述：分叉会话手动压缩摘要——整理续写五轮的任务背景、核心目标与边界条件，保持血缘信息清晰。',
      '2. 关键决策：维持非 turn 体事件不入压缩窗口的规划律，确保 end-seed 与分叉血缘 notice 不被遮蔽。',
      '3. 未竟事项：核对切焦重画后转录重建腿仍完整呈现血缘块与 accent 样式，验证持久投影一致性。',
      '4. 工具与文件痕迹：已检查 /fork、/compact 与 /resume 命令全链路、事件流及 TUI 帧渲染输出。',
      '5. 下一步建议：完成重画断言并核对所有回归锁与门禁检查，确保改动干净可追溯且符合全部纪律。',
      '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
    ].join('\n');
    rig.faux.setResponses([
      ...Array(5)
        .fill(null)
        .map(() => () => messageOf()),
      () => messageOf(forkCompactSummary),
      () => messageOf(),
      () => messageOf(),
    ]); // 续写五轮 + 合规压缩摘要单发——足量应答
    const parentShort = titleShorts(rig.io.output).at(-1)!;
    rig.io.send('/fork\r');
    await until(() => plain(rig.io.output).includes('已分叉：'));
    const forkShort = /已分叉：([0-9a-f]{8})/.exec(plain(rig.io.output))![1]!;
    await until(() => titleShorts(rig.io.output).at(-1) === forkShort);
    // 续写五轮（种子前缀 1 轮 + 5——12 条投影消息，tailKeep 6 余量足；每轮候闲态计数 +1）
    const idleCount = (): number => rig.io.output.split(IDLE_HINT).length - 1;
    for (let i = 1; i <= 5; i += 1) {
      const target = idleCount() + 1;
      rig.io.send(`续写 ${i}\r`);
      await until(() => idleCount() >= target);
    }
    // /compact 首次压缩（手动路——规划起点同阈值路：越过首个 turn/end 之后的非 turn 体事件
    // 〔end-seed 与血缘 notice——05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」勘正〕）
    rig.io.send('/compact\r');
    await see(rig, '已压缩：');
    // 切焦到父会话再切回——权威重建从 durable 日志重画（重建腿经 noticesOf → collect）
    rig.io.send(`/resume ${parentShort}\r`);
    await until(() => titleShorts(rig.io.output).at(-1) === parentShort);
    rig.io.output = '';
    rig.io.send(`/resume ${forkShort}\r`);
    await until(() => titleShorts(rig.io.output).at(-1) === forkShort);
    await see(rig, `• 分叉自 探针一问 (${parentShort})`); // 血缘块仍在（重画帧）
    const accentColor = resolveTheme(DARK_PALETTE, 'truecolor').accent;
    if (accentColor === undefined) throw new Error('暗板 accent 真彩档缺席——色板漂移（R08：accent 精确色形）');
    const accent = `\x1b[${colorSgrFg(accentColor)}m`;
    expect(rig.io.output).toContain(
      ` 分叉自 \x1b[0m${accent}探针一问\x1b[0m\x1b[2m (\x1b[0m${accent}${parentShort}\x1b[0m`,
    ); // accent 段结构位随行（非降级为整行 dim 的普通通知）
    // 库面：压缩真发生；血缘 notice 位（= seed_length）是非 turn 体事件——规划窗口越过它
    // （起点 = 其后首个 turn 体事件位），血缘 notice 不被遮蔽
    const { rows, eventsOf } = await quitAndRead(rig, dataDir);
    const fork = rows.find((row) => row.id.startsWith(forkShort))!;
    const events = eventsOf(fork.id);
    const lineageSeq = events.findIndex((event) => event.type === 'session/notice');
    expect(lineageSeq).toBe(fork.seedLength);
    const surface = events.find((event) => event.type === 'compaction/surface');
    expect(surface?.surfaceOp).toBeDefined();
    expect(surface!.surfaceOp!.start).toBe(fork.seedLength + 1);
  });
});

describe('R105 链接呈现档进程级注入位（07 篇 L274 ①「进程级一次探测、三路同注」——首轮独立冷读乙路 F8 补锁）', () => {
  it('装配后进程级槽已被写入：档位 = detectHyperlinkCarrier(env)（注入 IO 形按非 tty 论 → with-destination，非未配置缺省）+ cwd 闭包在场', async () => {
    const { entry, io } = await rigEntry(rigDir('entry-link-slot-'), rigDir('entry-ws-link-'));
    // 注入位在 backend 构造前（io.ready 已过 = 装配段跑完）：槽值 = 对同一 env 与 tty 位的探测结果
    const expected = detectHyperlinkCarrier(
      hyperlinkEnvOf({ BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_ENTRY_API_KEY: 'test-key' }, false),
    );
    expect(expected).toBe('with-destination'); // 非 tty 恒显目标——不可能由「未写入」的 label-only 缺省达成
    const slot = processLinkContext();
    expect(slot.linkDisplay).toBe(expected);
    expect(typeof slot.cwd).toBe('string'); // focusedWorkspaceRoot 闭包已注入（本地链接目标相对化之本）
    // 装配位不直写档位以外的面：槽只读（processLinkContext 不改值）
    expect(processLinkContext()).toEqual(slot);
    io.send('\x04'); // ctrl+d 空框直退——零模型调用
    expect(await entry).toBe(0);
  });
});

describe('B8 宿主装配：/theme 主名与 /themes 隐藏别名 + /model s 仅本会话 + /permissions 两行审批策略', () => {
  it('R172：/theme 进补全与 /help，/themes 为隐藏别名（不进补全与 /help，但键入仍开主题选择器）', async () => {
    const dataDir = rigDir('entry-b8-theme-data-');
    const ws = rigDir('entry-b8-theme-ws-');
    const { entry, io } = await rigEntry(dataDir, ws);

    // ① /help 含 /theme、不含 /themes（翻页扫完整命令册）
    io.output = '';
    io.send('/help\r');
    await until(() => stripAnsi(io.output).includes('帮助'));
    io.send('\x1b[6~'); // pgdn 翻到 /theme 所在页
    await until(() => stripAnsi(io.output).includes('/theme'));
    const helpText = stripAnsi(io.output);
    expect(helpText).toContain('/theme');
    expect(helpText).not.toContain('/themes');
    io.send('q');
    await until(() => io.output.includes('\x1b[?1049l'));

    // ② 命令补全源输入 /them：含 /theme、不含 /themes
    io.output = '';
    io.send('/them');
    await until(() => stripAnsi(io.output).includes('/theme'));
    const popupText = stripAnsi(io.output);
    expect(popupText).toContain('/theme');
    expect(popupText).not.toContain('/themes');
    // 清稿
    io.send('\x03');
    await until(() => !stripAnsi(io.output.slice(-60)).includes('/them'));

    // ③ 键入 /theme 打开选择器（标题「选择主题」，贴底设置面板零 1049）
    io.output = '';
    io.send('/theme\r');
    await until(() => stripAnsi(io.output).includes('选择主题'));
    expect(stripAnsi(io.output)).toContain('输入以筛选主题');
    expect(io.output).not.toContain('\x1b[?1049h');
    let closeMark = io.output.length;
    io.send('\x1b');
    await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
    expect(io.output).not.toContain('\x1b[?1049l');

    // ④ 键入隐藏别名 /themes 同样打开选择器（贴底设置面板零 1049）
    io.output = '';
    io.send('/themes\r');
    await until(() => stripAnsi(io.output).includes('选择主题'));
    closeMark = io.output.length;
    io.send('\x1b');
    await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
    expect(io.output).not.toContain('\x1b[?1049');

    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('R167：/model 按 s 仅本会话切换（写 session/model 事件、不写 settings.json defaultModel、回执含「仅本会话」）；Enter 仍写 defaultModel', async () => {
    const dataDir = rigDir('entry-b8-model-data-');
    const ws = rigDir('entry-b8-model-ws-');
    const faux = fauxProvider({
      provider: 'faux-b8',
      models: [{ id: 'm1' }, { id: 'm2' }],
    });
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd: ws,
      dataDir,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-b8/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_B8_API_KEY: 'k' },
    });
    await io.ready();

    // ① 开 /model，下移到 m2，按 s（仅本会话）
    io.output = '';
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    expect(stripAnsi(io.output)).toContain('faux-b8/m1 (current)');
    expect(stripAnsi(io.output)).toContain('s 仅本会话');
    io.output = '';
    io.send('\x1b[B'); // ↓ → faux-b8/m2
    io.send('s'); // s 仅本会话
    await until(() => stripAnsi(io.output).includes('仅本会话'));
    expect(stripAnsi(io.output)).toContain('模型已切换：faux-b8/m2（仅本会话，下一轮起生效）');
    // settings.json 不写入 defaultModel
    const afterSessionOnly = readHostSettings(dataDir);
    expect(afterSessionOnly.settings.defaultModel).toBeUndefined();

    // ② 再开 /model，按 1（数字直达 faux-b8/m1，主动作记默认）→ settings.json defaultModel 写入
    io.output = '';
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('1');
    await until(() => stripAnsi(io.output).includes('已记为默认'));
    expect(readHostSettings(dataDir).settings.defaultModel).toBe('faux-b8/m1');

    io.send('\x04');
    expect(await entry).toBe(0);
  });
});

describe('记缺省即刷新进程内基线（2026-12-07 规范先行批注——04 篇 L178 行尾：/model 面板与循环腿的记缺省主动作在落会话事件与第八键的同一步刷新栈基线 setModel；修前两腿只落事件 + 写第八键、基线停在启动解析值）', () => {
  /** 双模型渠道 id（faux-mdr：m1 启动基线 → m2 所选——循环序 m1 → m2 → m1 可观测） */
  const MDR = 'faux-mdr';
  const M1 = `${MDR}/m1`;
  const M2 = `${MDR}/m2`;

  /** faux 工厂第 4 参 = 本次请求模型（pi-ai FauxResponseFactory 形参序——options 第 2 参无 model 键） */
  const modelTagOf = (model: unknown): string => {
    const m = model as { provider?: string; id?: string } | undefined;
    return `${m?.provider ?? ''}/${m?.id ?? ''}`;
  };

  /**
   * 双模型 rig（栈经 onStack 注入面捕获）。基线来源由 overrides 决定——缺省形 = 启动前
   * 预写 settings 第八键（durable 启动形：零逐次显式位、零 env；主人真机「启动缺省取
   * 持久位 / 随包常量」同形）。dataDir 缺席 = 无数据目录形（overrides 须携 memory: true）。
   */
  async function rigModelDefault(
    dataDir: string | undefined,
    cwd: string,
    overrides: Partial<Parameters<typeof runTuiEntry>[0]> = {},
    extraProviders: readonly Provider[] = [],
  ) {
    const faux = fauxProvider({ provider: MDR, models: [{ id: 'm1' }, { id: 'm2' }] });
    const io = new FakeTerminalIO();
    const stacks: ConversationStack[] = [];
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd,
      version: 'test',
      ...(dataDir !== undefined ? { dataDir } : {}),
      providers: [...extraProviders, faux.provider],
      // ux-4 凭证就绪过滤宇宙：补 env 键使 faux-mdr 就绪（缺席则面板只剩当前模型一条）
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_MDR_API_KEY: 'k' },
      onStack: (stack) => void stacks.push(stack),
      ...overrides,
    });
    await io.ready();
    return { entry, io, faux, stack: stacks[0]! };
  }

  /** durable 启动形预写第八键（可选自绑循环键——global.model-cycle 缺省键自 R55 撤下，ctrl+p 现映射编辑器历史位） */
  const seedDurableDefault = (dataDir: string, withCycleKey = false): void => {
    writeFileSync(
      join(dataDir, SETTINGS_BASENAME),
      JSON.stringify({
        defaultModel: M1,
        ...(withCycleKey ? { keybindings: { 'global.model-cycle': 'f9' } } : {}),
      }),
    );
  };

  /** 面板记缺省主动作：/model → ↓（预选当前 m1 → 下一档 m2）→ Enter；回执「模型已切换：…m2」落地即返 */
  async function pickDownEnter(io: FakeTerminalIO): Promise<void> {
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('\x1b[B');
    io.send('\r');
    await until(() => io.output.includes(`模型已切换：${M2}`));
  }

  /** 回执可见性谓词（squash 去空白——长回执行折断字不误判） */
  const receiptSeen = (io: FakeTerminalIO, text: string): boolean => squash(io.output).includes(squash(text));

  /**
   * defaultModel() 消费位探针：不带逐次 model 的单发（complete.ts 一处解析——memory review /
   * consolidate / goal 沉淀 / 压缩摘要四位同源），回实录模型全形。归因声明携聚焦会话免丢账 warn。
   * 逐个 rig faux 挂同一观测响应——请求打到哪个渠道都如实读数（未就绪渠道不给「队列空」假红）。
   */
  async function probeComplete(
    stack: ConversationStack,
    fauxs: readonly ReturnType<typeof fauxProvider>[],
  ): Promise<string> {
    const seen: string[] = [];
    for (const faux of fauxs) {
      faux.setResponses([
        (_context: unknown, _options: unknown, _state: unknown, model: unknown) => {
          seen.push(modelTagOf(model));
          return messageOf();
        },
      ]);
    }
    await stack.llm.complete({
      messages: [{ role: 'user', content: '基线探针', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: stack.channels.focusedId! },
    });
    return seen[0] ?? '';
  }

  it('(1) /model ↓ Enter 记缺省：第八键 = 所选、栈基线 = 所选、零事件既有会话与悬空会话随基线、其后 /new 新会话模型 = 所选（零 session/model 事件——供血 = 基线非事件）；带 session/model 事件的既有会话读自身事件不受基线换档影响', async () => {
    const dataDir = rigDir('entry-mdr1-data-');
    const ws = rigDir('entry-mdr1-ws-');
    seedDurableDefault(dataDir);
    const { entry, io, stack } = await rigModelDefault(dataDir, ws);
    await until(() => io.output.includes('工作区写 · ')); // footer 就绪门
    const startupSid = stack.channels.focusedId!;
    expect(stack.model).toBe(M1); // 启动基线 = 持久位

    // 启动会话 A 先落一条 session/model 事件（数字直达等值选定 m1——主动作照落事件）：
    // 此后它读自身事件，是「带事件的既有会话不随基线」的判别样本（选定动作须在另一会话做——
    // Enter 会给聚焦会话追加事件）
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('1');
    await until(() => io.output.includes(`模型已切换：${M1}`));
    expect(stack.sessionModelOf(startupSid)).toBe(M1);

    // 选定前先建一个零事件会话 Z（主控补充注 ⑥——(1) 内加：无事件的既有会话随基线）
    const zeroSid = stack.manager.create({ workspaceRoot: ws }).sessionId;
    stack.channels.registerSession(zeroSid);
    expect(stack.sessionModelOf(zeroSid)).toBe(M1);

    // 悬空会话 G（session/model 事件指向目录外渠道——既有「悬空回落栈基线」律；主控补充注 ③：
    // 修后回落目标同为刷新后的基线）。setSessionModel 只执法语法——目录外合法形可直落
    const dangling = stack.manager.create({ workspaceRoot: ws });
    stack.channels.registerSession(dangling.sessionId);
    setSessionModel(dangling.driver.session, 'faux-ghost/g9');
    expect(stack.sessionModelOf(dangling.sessionId)).toBe(M1); // 悬空 → 回落启动基线

    // 切到新会话 B 里做选定（/new——B 零事件、模型 = 基线 m1）
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    const pickedSid = stack.channels.focusedId!;
    expect(pickedSid).not.toBe(startupSid);
    expect(stack.sessionModelOf(pickedSid)).toBe(M1);

    await pickDownEnter(io);
    await until(() => receiptSeen(io, '已记为默认'));
    // 六读面一次对账（修前红：基线 / 零事件会话 / 悬空会话仍 m1——第八键与 A 自身事件、B 自身事件三读数修前后同值）
    expect({
      durable: readHostSettings(dataDir).settings.defaultModel,
      baseline: stack.model,
      zeroEventSession: stack.sessionModelOf(zeroSid),
      danglingSession: stack.sessionModelOf(dangling.sessionId),
      startupOwnEvent: stack.sessionModelOf(startupSid),
      pickedOwnEvent: stack.sessionModelOf(pickedSid),
    }).toEqual({
      durable: M2,
      baseline: M2,
      zeroEventSession: M2,
      danglingSession: M2,
      startupOwnEvent: M1,
      pickedOwnEvent: M2,
    });

    // 其后 /new：新会话模型 = 所选，且零 session/model 事件（fold 缺席回落位 = 刷新后的基线）
    io.output = '';
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    const newSid = stack.channels.focusedId!;
    expect(newSid).not.toBe(pickedSid);
    const modelEventsOfNew = stack
      .driverOf(newSid)!
      .session.events()
      .filter((event) => event.type === 'session/model');
    expect(modelEventsOfNew).toHaveLength(0);
    expect(stack.sessionModelOf(newSid)).toBe(M2); // 修前红：m1

    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(2) defaultModel() 消费位（不带逐次 model 的单发——四位消费位同源 complete.ts 一处）：选定后单发取到所选', async () => {
    const dataDir = rigDir('entry-mdr2-data-');
    seedDurableDefault(dataDir);
    const { entry, io, faux, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr2-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    expect(await probeComplete(stack, [faux])).toBe(M1); // 选定前：启动基线 m1
    await pickDownEnter(io);
    expect(await probeComplete(stack, [faux])).toBe(M2); // 修前红：仍 m1（基线停在启动解析值）
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(2b) 主人真机形——启动缺省 = 未就绪渠道（随包常量指向未配置渠道的同构）：面板数字直达选就绪模型后，基线 / 单发消费位 / 凭证态读面（配置面）随之翻转', async () => {
    const dataDir = rigDir('entry-mdr2b-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'faux-orphan/o1' }));
    // 未就绪渠道（无 env 键——凭证态 unconfigured）；就绪渠道 faux-mdr 由 rig 注入
    const orphan = fauxProvider({ provider: 'faux-orphan', models: [{ id: 'o1' }] });
    const { entry, io, faux, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr2b-ws-'), {}, [orphan.provider]);
    await until(() => io.output.includes('工作区写 · '));
    expect(stack.model).toBe('faux-orphan/o1');
    expect(stack.modelCredentialStatus()).toBe('unconfigured');
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    // 过滤宇宙只列就绪渠道 faux-mdr 两条；当前档（未就绪 o1）恒在列——数字 2 直达 faux-mdr/m2
    expect(stripAnsi(io.output)).toContain('faux-orphan/o1 (current)');
    expect(stripAnsi(io.output)).toContain(M2);
    io.output = '';
    io.send('2');
    await until(() => io.output.includes(`模型已切换：${M2}`));
    // 三读面一次对账（修前红：o1 / o1 / unconfigured——「新会话回默认」「后台任务拿未配置渠道去调」同根因）
    expect({
      baseline: stack.model,
      complete: await probeComplete(stack, [faux, orphan]),
      credential: stack.modelCredentialStatus(),
    }).toEqual({ baseline: M2, complete: M2, credential: 'ready' });
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M2);
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(3) s 腿不变锁（R167 不变）：仅本会话——基线不动、第八键不写、本会话 = 所选、其后 /new 新会话 ≠ 所选（仍 = 原基线）', async () => {
    const dataDir = rigDir('entry-mdr3-data-');
    seedDurableDefault(dataDir);
    const { entry, io, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr3-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    const startupSid = stack.channels.focusedId!;
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('\x1b[B');
    io.send('s'); // s 仅本会话
    await until(() => receiptSeen(io, `模型已切换：${M2}（仅本会话，下一轮起生效）`));
    expect(receiptSeen(io, '已记为默认')).toBe(false);
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M1); // 第八键不写（启动值原样——写即 m2）
    expect(stack.model).toBe(M1); // 基线不动
    expect(stack.sessionModelOf(startupSid)).toBe(M2); // 本会话 = 所选
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    expect(stack.sessionModelOf(stack.channels.focusedId!)).toBe(M1); // ≠ 所选
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(4) 循环腿同律（global.model-cycle 自绑 f9——缺省键已撤）：循环换档 = 记缺省主动作，基线 / 第八键 / 下一 run / 新会话随所选；在飞 run 不受影响（run 起钉定——既有机制）', async () => {
    const dataDir = rigDir('entry-mdr4-data-');
    seedDurableDefault(dataDir, true);
    const { entry, io, faux, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr4-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    const seen: string[] = [];
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    faux.setResponses([
      // 首 run 响应挂起（busy 窗可控——循环键在飞击发）
      async (_context: unknown, _options: unknown, _state: unknown, model: unknown) => {
        seen.push(modelTagOf(model));
        await gate;
        return messageOf();
      },
      (_context: unknown, _options: unknown, _state: unknown, model: unknown) => {
        seen.push(modelTagOf(model));
        return messageOf();
      },
      (_context: unknown, _options: unknown, _state: unknown, model: unknown) => {
        seen.push(modelTagOf(model));
        return messageOf();
      },
    ]);
    io.send('一问\r');
    await until(() => seen.length >= 1); // 首 run 在飞（m1）
    io.send('\x1b[20~'); // 自绑 f9——模型循环 m1 → m2
    await until(() => receiptSeen(io, `模型已切换：${M2}（下一轮对话起生效，已记为默认）`));
    expect(stack.model).toBe(M2); // 修前红：基线仍 m1
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M2);
    expect(readHostSettings(dataDir).settings.keybindings).toEqual({ 'global.model-cycle': 'f9' }); // 单键增量不触他键
    const beforeReply = io.output.length;
    releaseFirst();
    await until(() => io.output.slice(beforeReply).includes('ok')); // 在飞 run 收尾
    expect(seen).toEqual([M1]); // 在飞 run 不换模型（run 起钉定）
    const beforeSecond = io.output.length;
    io.send('二问\r');
    await until(() => seen.length >= 2 && io.output.slice(beforeSecond).includes('ok')); // 下一 run 起 + 应答上屏
    expect(seen[1]).toBe(M2);
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    expect(stack.sessionModelOf(stack.channels.focusedId!)).toBe(M2); // 修前红：m1
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(5) 第八键写入被拒形（运行期写坏 settings.json）：会话事件照落、进程内基线照刷、回执携「默认未记」、坏文件未被覆写；单发消费位与新会话随基线；循环腿同形', async () => {
    const dataDir = rigDir('entry-mdr5-data-');
    seedDurableDefault(dataDir, true); // 循环键须启动期读到健康文件才装上——故先健康启动、再运行期写坏
    const { entry, io, faux, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr5-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    const focusedSid = stack.channels.focusedId!;
    writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ 坏形'); // 此后写径一律 'rejected'
    // 面板腿：↓ Enter m2
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('\x1b[B');
    io.send('\r');
    const rejectedReceipt = `模型已切换：${M2}（下一轮对话起生效；默认未记——settings.json 写入失败）`;
    await until(() => receiptSeen(io, rejectedReceipt));
    expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe('{ 坏形'); // 坏文件未被覆写
    expect(stack.sessionModelOf(focusedSid)).toBe(M2); // 会话事件照落
    expect(stack.model).toBe(M2); // 修前红：基线仍 m1（持久位未落 ≠ 进程内基线不刷）
    expect(await probeComplete(stack, [faux])).toBe(M2); // 修前红：单发仍 m1
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    expect(stack.sessionModelOf(stack.channels.focusedId!)).toBe(M2); // 修前红：m1
    // 循环腿同形：被拒形照刷（m2 → m1）
    io.output = '';
    io.send('\x1b[20~');
    await until(() => receiptSeen(io, `模型已切换：${M1}（下一轮对话起生效；默认未记——settings.json 写入失败）`));
    expect(stack.model).toBe(M1);
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(6a) 显式位在场形（-m 旗标透传装配根模型位）：Enter 后栈基线与新会话 = 所选、第八键照写；次启基线仍 = 显式位值（三层序辖启动期——主控补充注 ①）', async () => {
    const dataDir = rigDir('entry-mdr6a-data-');
    const viaFlag = { flags: { noPlugins: false, debug: false, model: M1 } } as const;
    const first = await rigModelDefault(dataDir, rigDir('entry-mdr6a-ws-'), viaFlag);
    await until(() => first.io.output.includes('工作区写 · '));
    expect(first.stack.model).toBe(M1); // 显式位胜（启动期）
    await pickDownEnter(first.io);
    await until(() => receiptSeen(first.io, '已记为默认'));
    expect(first.stack.model).toBe(M2); // 修前红：m1
    first.io.send('/new\r');
    await until(() => first.io.output.includes('新会话：'));
    expect(first.stack.sessionModelOf(first.stack.channels.focusedId!)).toBe(M2); // 修前红：m1
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M2); // 第八键照写（显式位无持久载体、不被回写）
    // 次启：显式位仍在场 → 基线仍 = 显式位值（持久键 ≠ 基线——重启后由显式位胜出）
    const second = await rigModelDefault(dataDir, rigDir('entry-mdr6a2-ws-'), viaFlag);
    expect(second.stack.model).toBe(M1);
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('(6b) env 在场形（BERRY_AGENT_MODEL）：Enter 后栈基线与新会话 = 所选、第八键照写、env 位不被回写；次启基线仍 = env 值', async () => {
    const dataDir = rigDir('entry-mdr6b-data-');
    const env = { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_MDR_API_KEY: 'k', BERRY_AGENT_MODEL: M1 };
    const first = await rigModelDefault(dataDir, rigDir('entry-mdr6b-ws-'), { env });
    await until(() => first.io.output.includes('工作区写 · '));
    expect(first.stack.model).toBe(M1); // env 胜（启动期）
    await pickDownEnter(first.io);
    await until(() => receiptSeen(first.io, '已记为默认'));
    expect(first.stack.model).toBe(M2); // 修前红：m1
    first.io.send('/new\r');
    await until(() => first.io.output.includes('新会话：'));
    expect(first.stack.sessionModelOf(first.stack.channels.focusedId!)).toBe(M2); // 修前红：m1
    first.io.send('\x04');
    expect(await first.entry).toBe(0);
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M2);
    expect(env.BERRY_AGENT_MODEL).toBe(M1); // env 位不被回写
    // 次启：env 仍在场 → 基线仍 = env 值
    const second = await rigModelDefault(dataDir, rigDir('entry-mdr6b2-ws-'), { env });
    expect(second.stack.model).toBe(M1);
    second.io.send('\x04');
    expect(await second.entry).toBe(0);
  });

  it('(7) 无数据目录形（注入位 memory: true——persistDefaultModel 返 absent）：基线照刷、新会话随基线、回执无尾注（向导腿先例同形）', async () => {
    // 无数据目录 = 无持久位可落：启动基线只能来自逐次显式位（注入 model）
    const { entry, io, stack } = await rigModelDefault(undefined, rigDir('entry-mdr7-ws-'), {
      memory: true,
      model: M1,
    });
    await until(() => io.output.includes('工作区写 · '));
    expect(stack.model).toBe(M1);
    await pickDownEnter(io);
    await until(() => receiptSeen(io, `模型已切换：${M2}（下一轮对话起生效）`)); // 回执无尾注（absent 静默）
    expect(receiptSeen(io, '已记为默认')).toBe(false);
    expect(receiptSeen(io, '默认未记')).toBe(false);
    expect(stack.model).toBe(M2); // 修前红：m1
    io.send('/new\r');
    await until(() => io.output.includes('新会话：'));
    expect(stack.sessionModelOf(stack.channels.focusedId!)).toBe(M2); // 修前红：m1
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(8) 写第八键 I/O 异常形（占位目录 EISDIR——2026-12-09 宿主写盘 I/O 异常收敛律：写径经不抛包装 tryWriteHostSettings，原「同步回抛到按键注入位」形退役）：不逃逸输入链、基线已刷新（setModel 先于写键不回滚）、会话事件照落、持久位未变、回执整句升级 error 带映射因', async () => {
    const dataDir = rigDir('entry-mdr8-data-');
    seedDurableDefault(dataDir);
    const { entry, io, stack } = await rigModelDefault(dataDir, rigDir('entry-mdr8-ws-'));
    await until(() => io.output.includes('工作区写 · '));
    const focusedSid = stack.channels.focusedId!;
    // 占住原子替换的 tmp 位：settings.json 本体健康（过坏形闸）→ writeFileSync(tmp) 抛 EISDIR
    mkdirSync(join(dataDir, `${SETTINGS_BASENAME}.tmp`));
    notifyCapture.calls.length = 0;
    io.send('/model\r');
    await until(() => stripAnsi(io.output).includes('切换模型'));
    io.output = '';
    io.send('\x1b[B');
    // 修前红：写径 I/O 抛形同步回抛到按键注入位（键路全程同步无 try）——真机 = 进程退出 1
    expect(() => io.send('\r')).not.toThrow();
    const failedReceipt = `模型已切换：${M2}（下一轮对话起生效；默认未记——settings.json 写入失败（临时文件被占用））`;
    await until(() => receiptSeen(io, failedReceipt));
    expect(notifyCapture.calls).toContainEqual({ message: failedReceipt, level: 'error' });
    // 回执面卫生：单行、不带数据目录绝对路径 / 临时文件名 / 原始 errno 串
    const call = notifyCapture.calls.find((c) => c.message === failedReceipt)!;
    expect(call.message).not.toContain(dataDir);
    expect(call.message).not.toContain('settings.json.tmp');
    expect(call.message).not.toContain('EISDIR');
    expect(call.message).not.toContain('\n');
    expect(squash(io.output)).not.toContain(squash(dataDir));
    expect(io.output).not.toContain('EISDIR');
    expect(stack.sessionModelOf(focusedSid)).toBe(M2); // 会话事件照落
    expect(stack.model).toBe(M2); // 基线已刷新（不回滚）
    expect(readHostSettings(dataDir).settings.defaultModel).toBe(M1); // 持久位未变
    // TUI 存活且仍可交互：ctrl+d 空框优雅退出 0
    io.send('\x04');
    expect(await entry).toBe(0);
  });

  it('(9) 焦点会话未开驱动早返形不变锁（码面冷读甲 S1——变异 N1d）：回执「先进入一个会话，再切换模型」、零 session/model 事件、第八键不写、基线不刷——零事件零写键即零刷新（回执与状态一致）', async () => {
    const dataDir = rigDir('entry-mdr9-data-');
    const ws = rigDir('entry-mdr9-ws-');
    seedDurableDefault(dataDir);
    // 第一程：启动会话 s1 与 /new 会话 s2 各落一轮（两行皆持久）
    const r1 = await rigModelDefault(dataDir, ws);
    await until(() => r1.io.output.includes('工作区写 · '));
    r1.faux.setResponses([() => messageOf(), () => messageOf()]);
    const s1 = r1.stack.channels.focusedId!;
    r1.io.send('一轮\r');
    await until(() => r1.io.output.includes('ok'));
    r1.io.send('/new\r');
    await until(() => r1.io.output.includes('新会话：'));
    const r1Before = r1.io.output.length;
    r1.io.send('二轮\r');
    await until(() => r1.io.output.slice(r1Before).includes('ok'));
    r1.io.send('\x04');
    expect(await r1.entry).toBe(0);

    // 第二程：启动续接 cwd 最新（s2 有驱动）；s1 为冷行——焦点直接落 s1（未开驱动）
    const r2 = await rigModelDefault(dataDir, ws);
    await until(() => r2.io.output.includes('工作区写 · '));
    expect(r2.stack.driverOf(s1)).toBeUndefined();
    await r2.stack.channels.focus(s1);
    expect(r2.stack.channels.focusedId).toBe(s1);
    expect(r2.stack.driverOf(s1)).toBeUndefined(); // 焦点会话未开驱动
    const changesBefore = r2.stack.modelChangesOf(s1).length;
    r2.io.send('/model\r');
    await until(() => stripAnsi(r2.io.output).includes('切换模型'));
    r2.io.output = '';
    r2.io.send('\x1b[B');
    r2.io.send('\r');
    await until(() => receiptSeen(r2.io, '先进入一个会话，再切换模型'));
    // 三读面一次对账（N1d——刷新挪到驱动早返之前即基线暗变而回执称未切换）
    expect({
      baseline: r2.stack.model,
      durable: readHostSettings(dataDir).settings.defaultModel,
      modelChangesDelta: r2.stack.modelChangesOf(s1).length - changesBefore,
    }).toEqual({ baseline: M1, durable: M1, modelChangesDelta: 0 });
    expect(receiptSeen(r2.io, '模型已切换')).toBe(false);
    r2.io.send('\x04');
    expect(await r2.entry).toBe(0);
  });
});

describe('Wave 3b 审批面板宿主装配接线（R148(a) onFocusSession / sessionTitleOf / approvalId 决策行）', () => {
  it('tui-entry 装配词法与行为锁：onFocusSession 接 stack.channels.focus 且 approval/settled 透传 approvalId', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source).toContain('onFocusSession: (targetSessionId) => {');
    expect(source).toContain('stack.channels.focus(targetSessionId)');
    expect(source).toContain('sessionTitleOf: (targetSessionId) => {');
    expect(source).toContain('approvalId: notice.approvalId');
  });

  it('首轮冷读清偿 B1（端到端）：真实 APPROVAL_SETTLED_EVENT（notice.sessionId===childSessionId, focusedId===parentSessionId）在父屏实出「· 线程：{jobName}」且清簿记不泄漏', async () => {
    let stack!: ConversationStack;
    const { entry, io } = await rigEntry(rigDir('entry-sub-settled-'), rigDir('entry-ws-sub-settled-'), {
      onStack: (s) => {
        stack = s;
      },
    });
    const parentSessionId = stack.channels.focusedId!;
    const childSessionId = 'child-subagent-session-42';

    // 子代理向父会话发起审批（与 subagent-factory 同形：携带 origin.jobName + origin.sessionId）
    try {
      const ask = stack.channels.askApproval(
        parentSessionId,
        {
          approvalId: 'ap-sub-e2e-1',
          summary: '修改 config.ts',
          toolName: 'write',
          origin: { jobName: '重构子代理', sessionId: childSessionId },
        },
        { sourceLabel: '主任务 · 重构子代理 [子代理]' },
      );
      await until(() => stripAnsi(io.output).includes('要进行以下修改吗？'));

      // 父屏用户按 y 批准
      io.send('y');
      expect(await ask).toBe('approve');

      // 子会话侧 approval-wiring 发射真实 APPROVAL_SETTLED_EVENT（notice.sessionId === childSessionId !== focusedId）
      const beforeLen = io.output.length;
      await stack.dispatch.emit(APPROVAL_SETTLED_EVENT, {
        sessionId: childSessionId,
        approvalId: 'ap-sub-e2e-1',
        decision: 'approve',
        summary: '修改 config.ts',
        source: 'user',
      } satisfies ApprovalSettledNotice);
      await until(() => stripAnsi(io.output.slice(beforeLen)).includes('线程：重构子代理'), 500);
      expect(stripAnsi(io.output.slice(beforeLen))).toContain('✓ 已批准 · 修改 config.ts · 线程：重构子代理');

      // 簿记已随落行消费清空：重复发射同 approvalId 的跨会话事件不再放行渲染（防 Map 泄漏）
      const afterLen = io.output.length;
      await stack.dispatch.emit(APPROVAL_SETTLED_EVENT, {
        sessionId: childSessionId,
        approvalId: 'ap-sub-e2e-1',
        decision: 'approve',
        summary: '不应复现的重复决议',
        source: 'user',
      } satisfies ApprovalSettledNotice);
      await tick();
      await tick();
      expect(stripAnsi(io.output.slice(afterLen))).not.toContain('不应复现的重复决议');
    } finally {
      io.send('\x04'); // ctrl+d 退出
      await entry;
    }
  });
});

describe('Wave 3b R91 退出序两件装配接线（运行中任务退出确认 + 慢 closer 关闭期反馈）', () => {
  it('两会话真装配（A 聚焦空稿、B 驱动在飞）→ ctrl+d 弹退出确认且 B 未中断 → Esc 留下 → 再次确认退出 0', async () => {
    const dataDir = rigDir('entry-r91-confirm-');
    const cwd = rigDir('entry-ws-r91-confirm-');
    let releaseRun!: () => void;
    let runStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      runStarted = resolve;
    });
    const hanging = fauxProvider({ provider: 'faux-entry', models: [{ id: 'm1' }] });
    hanging.setResponses([
      async (_ctx, opts) => {
        runStarted();
        await new Promise<void>((resolve) => {
          releaseRun = resolve;
          if (opts?.signal?.aborted) {
            resolve();
            return;
          }
          opts?.signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        return messageOf();
      },
    ]);
    let stackRef: ConversationStack | undefined;
    const io = new FakeTerminalIO();
    const entry = runTuiEntry({
      flags: { noPlugins: false, debug: false },
      io,
      cwd,
      version: 'test',
      dataDir,
      providers: [hanging.provider],
      model: 'faux-entry/m1',
      env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_ENTRY_API_KEY: 'test-key' },
      onStack: (stack) => {
        stackRef = stack;
      },
    });
    await io.ready();
    await until(() => stackRef !== undefined);

    // 起非聚焦会话 B 的在飞 run（A 保持聚焦空稿）
    const sessionB = stackRef!.manager.create({
      workspaceRoot: stackRef!.workspaceAnchor(),
      origin: 'conversation',
      title: '后台会话',
    });
    const driverB = stackRef!.driverOf(sessionB.sessionId)!;
    const runB = driverB.submit('keep running');
    await startedPromise;
    expect(driverB.running).toBe(true);

    let exited = false;
    void entry.then(() => {
      exited = true;
    });

    // ctrl+d → 弹确认面板，不退且 B 仍在跑（修前红 = 直接退出）
    io.output = '';
    io.send('\x04');
    await until(() => stripAnsi(io.output).includes('退出并停止 1 个运行中任务？'));
    expect(exited).toBe(false);
    expect(driverB.running).toBe(true);
    expect(stripAnsi(io.output)).toContain('留下');
    expect(stripAnsi(io.output)).toContain('停止任务并退出');

    // Esc 留下：面板收、仍在 TUI、B 仍跑
    io.send('\x1b');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(exited).toBe(false);
    expect(driverB.running).toBe(true);

    // 等待过 R94 1s 守卫窗后再按 ctrl+d → ↓ + Enter 确认「停止任务并退出」
    await new Promise((resolve) => setTimeout(resolve, 1050));
    io.output = '';
    io.send('\x04');
    await until(() => stripAnsi(io.output).includes('退出并停止 1 个运行中任务？'));
    io.output = '';
    io.send('\x1b[B'); // ↓ → 停止任务并退出
    await tick();
    io.send('\r');
    expect(await entry).toBe(0);
    expect(stripAnsi(io.output)).toContain('正在关闭…');
    releaseRun();
    await runB.catch(() => undefined);
  });

  it('注入慢 closer + 空稿 ctrl+d → closer 阻塞期间已同步写出「正在关闭…」、再按键零写出，放行后干净退 0', async () => {
    const dataDir = rigDir('entry-r91-slow-closer-');
    const cwd = rigDir('entry-ws-r91-slow-closer-');
    let releaseCloser!: () => void;
    let closerEntered!: () => void;
    const closerStarted = new Promise<void>((resolve) => {
      closerEntered = resolve;
    });
    const { entry, io } = await rigEntry(dataDir, cwd, {
      onRuntime: (runtime) => {
        runtime.registerCloser({
          label: 'slow-test-closer',
          fn: async () => {
            closerEntered();
            await new Promise<void>((resolve) => {
              releaseCloser = resolve;
            });
          },
        });
      },
    });
    io.output = '';
    io.send('\x04'); // 空稿直退 → 先同步写出「正在关闭…」再进 shutdown closer
    await closerStarted;
    expect(stripAnsi(io.output)).toContain('正在关闭…'); // 修前红：closer 阻塞期无关闭反馈帧
    const outputDuringShutdown = io.output;
    // 关闭期再发按键全吞零写出
    io.send('\x04');
    io.send('\x03');
    io.send('abc\r');
    await tick();
    expect(io.output).toBe(outputDuringShutdown);
    releaseCloser();
    expect(await entry).toBe(0);
  });

  it('首轮冷读 CAP_FIX #4：后台 subagent / trigger / issue 双落账去重，不双倍计数且不漏计 one-shot 与纯 Job', () => {
    const mkJob = (id: string, kind: JobKind | 'exec', status: JobEntry['status'] = 'running'): JobEntry => ({
      id,
      name: id,
      kind: kind as JobKind,
      owner: 's-focus',
      status,
      startedAt: 1000,
    });

    // 1) 1 个后台 subagent 同时在 listActive()(origin='delegation') 与 jobRows.running()(kind='subagent') → 精准返回 1（修前红 = 2）
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: ['s-sub-1'],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-sub-1', origin: 'delegation' },
        ],
        isSessionRunning: (sid) => sid === 's-sub-1',
        runningJobs: [mkJob('job-sub-1', 'subagent', 'running')],
      }),
    ).toBe(1);

    // 2) 1 个 trigger 同时在 listActive()(origin='trigger') 与 jobRows.running()(kind='trigger') → 精准返回 1（修前红 = 2）
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: [],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-trig-1', origin: 'trigger' },
        ],
        isSessionRunning: (sid) => sid === 's-trig-1',
        runningJobs: [mkJob('job-trig-1', 'trigger', 'running')],
      }),
    ).toBe(1);

    // 3) 1 个 issue run 同时落 origin='trigger' 会话与 kind='issue' Job（含 stopping 态）→ 精准返回 1（修前红 = 2）
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: [],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-issue-1', origin: 'trigger' },
        ],
        isSessionRunning: (sid) => sid === 's-issue-1',
        runningJobs: [mkJob('job-issue-1', 'issue', 'stopping')],
      }),
    ).toBe(1);

    // 4) 无 Job 的同步 one-shot delegation 仍计为 1；无会话的纯 exec Job 仍计为 1
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: [],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-oneshot', origin: 'delegation' },
        ],
        isSessionRunning: (sid) => sid === 's-oneshot',
        runningJobs: [],
      }),
    ).toBe(1);
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: [],
        activeSessions: [{ sessionId: 's-focus', origin: 'conversation' }],
        isSessionRunning: () => false,
        runningJobs: [mkJob('job-exec-1', 'exec', 'running')],
      }),
    ).toBe(1);

    // 5) 组合精确累加：普通用户会话 + 后台 subagent（双落账）+ 纯 exec Job = 3（修前红 = 4）
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: ['s-user-2'],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-user-2', origin: 'conversation' },
          { sessionId: 's-sub-bg', origin: 'delegation' },
        ],
        isSessionRunning: (sid) => sid === 's-user-2' || sid === 's-sub-bg',
        runningJobs: [mkJob('job-sub-bg', 'subagent', 'running'), mkJob('job-exec-1', 'exec', 'running')],
      }),
    ).toBe(3);

    // 6) 复杂混合：普通用户会话 + 后台 subagent + 同步 one-shot delegation + trigger（双落账）+ 纯 exec Job = 5
    expect(
      countRunningTasksForQuit({
        focusedSessionId: 's-focus',
        otherRunningSessionIds: ['s-focus', 's-user-2', 's-sub-bg'],
        activeSessions: [
          { sessionId: 's-focus', origin: 'conversation' },
          { sessionId: 's-user-2', origin: 'conversation' },
          { sessionId: 's-sub-bg', origin: 'delegation' },
          { sessionId: 's-sub-sync', origin: 'delegation' },
          { sessionId: 's-trig-1', origin: 'trigger' },
        ],
        isSessionRunning: (sid) => sid !== 's-focus',
        runningJobs: [
          mkJob('job-sub-bg', 'subagent', 'running'),
          mkJob('job-trig-1', 'trigger', 'running'),
          mkJob('job-exec-1', 'exec', 'running'),
          mkJob('job-done', 'subagent', 'completed'), // 终态不计入
        ],
      }),
    ).toBe(5);
  });
});

describe('approvalDecisionLinesOf 纯函数（2026-12-05 YOLO 线 Stage 2b-①——审批决策折面窄形映射：呈现谓词滤除 + scope 随账）', () => {
  it('【修前红】人批三决议档过滤 + 剥 fold 专属位；会话级 always 的 scope 随账（回看 / 投影重建路的落史行词面依据），落表级 always 不携', () => {
    expect(
      approvalDecisionLinesOf([
        { seq: 1, approvalId: 'a', decision: 'always', source: 'user', summary: 'npm test', scope: 'session' },
        { seq: 2, approvalId: 'b', decision: 'always', source: 'user', summary: 'npm run' },
        { seq: 3, approvalId: 'c', decision: 'approve', source: 'user', summary: '写入 /a' },
        { seq: 4, approvalId: 'd', decision: 'reject', source: 'user', summary: 'deploy' },
        // 非人决策档 / 非呈现子集——滤除
        { seq: 5, approvalId: 'e', decision: 'reject', source: 'policy-never', summary: 'x' },
        { seq: 6, approvalId: 'f', decision: 'cancel', source: 'user', summary: 'y' },
        { seq: 7, approvalId: 'g', decision: 'unavailable', source: 'timeout', summary: 'z' },
      ]),
    ).toEqual([
      { seq: 1, decision: 'always', summary: 'npm test', scope: 'session' },
      { seq: 2, decision: 'always', summary: 'npm run' },
      { seq: 3, decision: 'approve', summary: '写入 /a' },
      { seq: 4, decision: 'reject', summary: 'deploy' },
    ]);
  });
});

describe('footerTiersOf / headerTierOf 纯函数——三轴取数与读失败降级分位（2026-12-05 YOLO 线 Stage 1 取数位扩策略半边）', () => {
  /** 事件流构造台：三档位事件按调用序落账 */
  function eventsOf(build: (log: SessionLog) => void): readonly SessionEvent[] {
    const log = new SessionLog({ sessionId: 's-tiers-unit' });
    build(log);
    return log.events();
  }
  const BOOT = {
    bootThinking: 'medium' as ThinkingLevel,
    bootSandbox: 'workspace-write' as SandboxMode,
    bootPolicy: 'ask' as ApprovalPolicyMode,
  };
  /** setSessionMode 第三参（会话基线——两轴 boot 解析值；与 BOOT 同值） */
  const MODE_BASE = { sandboxMode: BOOT.bootSandbox, approvalPolicy: BOOT.bootPolicy };

  it('三轴各读会话 fold 现值 ?? 栈基线；driver 缺席（events undefined）三轴全取 boot', () => {
    expect(footerTiersOf({ events: undefined, ...BOOT })).toEqual({
      mode: 'Auto',
      thinking: 'Medium',
      sandbox: '工作区写',
      sandboxDanger: false,
    });
    expect(
      footerTiersOf({
        events: eventsOf((log) => {
          setSessionMode(log, 'read-only', MODE_BASE);
          setSessionThinkingLevel(log, 'max');
          setSessionApprovalPolicy(log, 'never', 'explicit');
        }),
        ...BOOT,
      }),
    ).toEqual({ mode: '计划', thinking: 'Max', sandbox: '只读', sandboxDanger: false });
    // 七档英文短词逐档映射锁（07 篇 L279 2026-12-14 翻档——不显中文「思考满 / 思考中」等）
    const expectedByLevel = {
      off: 'Off',
      minimal: 'Minimal',
      low: 'Low',
      medium: 'Medium',
      high: 'High',
      xhigh: 'XHigh',
      max: 'Max',
    } as const;
    for (const [level, label] of Object.entries(expectedByLevel)) {
      const evs = eventsOf((log) => {
        setSessionThinkingLevel(log, level as keyof typeof expectedByLevel);
      });
      expect(footerTiersOf({ events: evs, ...BOOT }).thinking).toBe(label);
    }
  });

  it('【修前红】策略 fold 抛只缩模式词——思考词与沙箱原词 / danger 警示位照取（两轴独立读位）', () => {
    const events = eventsOf((log) => {
      setSessionMode(log, 'danger', MODE_BASE);
      setSessionThinkingLevel(log, 'max');
      setSessionApprovalPolicy(log, 'on-request', 'mode-pair');
      log.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' }); // 持久层坏行形
    });
    expect(footerTiersOf({ events, ...BOOT })).toEqual({
      mode: null, // 只缩模式词
      thinking: 'Max', // 思考词照取（英文等级词）
      sandbox: '无沙箱', // 沙箱原词照取
      sandboxDanger: true, // danger 警示位照取
    });
  });

  it('档位 fold 抛 / 思考 fold 抛 → 整段缩位（既有律零变）', () => {
    const badSandbox = eventsOf((log) => {
      setSessionThinkingLevel(log, 'max');
      log.append('sandbox/mode', { mode: 'ULTRA' });
    });
    expect(footerTiersOf({ events: badSandbox, ...BOOT })).toEqual({
      mode: null,
      thinking: null,
      sandbox: null,
      sandboxDanger: false,
    });
    const badThinking = eventsOf((log) => {
      setSessionMode(log, 'danger', MODE_BASE);
      log.append('session/thinking-level', { level: 'ULTRA' });
    });
    expect(footerTiersOf({ events: badThinking, ...BOOT })).toEqual({
      mode: null,
      thinking: null,
      sandbox: null,
      sandboxDanger: false,
    });
  });

  // 2026-12-07 YOLO 模式对 Stage 2b-② 随行为翻（07 L278 本日批注「模式词按档 × 策略对取」）：修前 danger × ask / never
  // 也显 YOLO——词面与机制不对齐（用户真机报的病灶词面：显 YOLO 而每条命令照问）
  it('【修前红】模式词按「档 × 策略」对取：danger + 配对目标 → YOLO；danger + ask / never → 原词「无沙箱」不显 YOLO', () => {
    for (const policy of [MODE_PAIR_APPROVAL_POLICY, 'on-request', 'ask', 'never'] as const) {
      const events = eventsOf((log) => {
        setSessionMode(log, 'danger', MODE_BASE);
        setSessionApprovalPolicy(log, policy, 'explicit');
      });
      expect(footerTiersOf({ events, ...BOOT }).mode).toBe(policy === MODE_PAIR_APPROVAL_POLICY ? 'YOLO' : '无沙箱');
    }
  });

  it('headerTierOf：两轴各读会话现值；策略 fold 抛 fail-open 落栈基线（档位值照取）；档位 fold 抛双轴落基线', () => {
    const base = { bootSandbox: 'workspace-write' as SandboxMode, bootPolicy: 'ask' as ApprovalPolicyMode };
    expect(headerTierOf({ events: undefined, ...base })).toEqual({ sandbox: 'workspace-write', policy: 'ask' });
    expect(
      headerTierOf({
        events: eventsOf((log) => {
          setSessionMode(log, 'danger', MODE_BASE);
          setSessionApprovalPolicy(log, 'never', 'explicit');
        }),
        ...base,
      }),
    ).toEqual({ sandbox: 'danger', policy: 'never' });
    expect(
      headerTierOf({
        events: eventsOf((log) => {
          setSessionMode(log, 'danger', MODE_BASE);
          log.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
        }),
        ...base,
      }),
    ).toEqual({ sandbox: 'danger', policy: 'ask' }); // 策略读失败落基线、档位照取
    expect(
      headerTierOf({
        events: eventsOf((log) => {
          setSessionApprovalPolicy(log, 'never', 'explicit');
          log.append('sandbox/mode', { mode: 'ULTRA' });
        }),
        ...base,
      }),
    ).toEqual({ sandbox: 'workspace-write', policy: 'ask' }); // 档位读失败双轴落基线（既有 fail-open）
  });
});

/* ---------------- 屏幕模型 B10：模式消解接线、Apple Terminal over SSH 自动降级告知与 /tui 落盘件 ---------------- */

type B10EntryOptions = Partial<Parameters<typeof runTuiEntry>[0]>;

/** 写 settings.json 的 `fullscreenTranscript` 键（undefined = 不写文件——缺席形） */
function b10Settings(dataDir: string, fullscreenTranscript: boolean | undefined): void {
  if (fullscreenTranscript !== undefined) {
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript }));
  }
}

/**
 * 一档全栈装配（B10 用例公共形）：装配前清 notify 账；空框 ctrl+d 退场后回 screenModel、
 * notify 调用序列与输出字节——**负向断言一律在退场后求值**（告知在首画之后才落帧，
 * 装配刚返回时帧里什么都没有——彼时断言「不含告知」恒真）。
 */
async function rigB10Case(
  dataDir: string,
  cwd: string,
  overrides: B10EntryOptions,
  beforeExit?: (output: () => string) => Promise<void>,
) {
  notifyCapture.calls.length = 0;
  screenModelCapture.value = undefined;
  const { entry, io } = await rigEntry(dataDir, cwd, overrides);
  await beforeExit?.(() => io.output); // 需等帧落字节的断言先等（帧经调度器异步落——即退即丢帧）
  io.send('\x04');
  const code = await entry;
  return {
    code,
    screenModel: screenModelCapture.value,
    notifyCalls: notifyCapture.calls.map((c) => [c.message, c.level] as const),
    output: io.output,
  };
}

/** 本档的降级告知调用（负向断言用——只看告知本身，不涉其它 notify） */
const degradeNoticesOf = (calls: ReadonlyArray<readonly [string, string | undefined]>): unknown[] =>
  calls.filter(([message]) => message === APPLE_TERMINAL_SSH_DEGRADE_NOTICE);

describe('屏幕模型 B10：启动期一次性消解优先级链（CLI > env > settings > 缺省 → 终端限制闸）', () => {
  const CASES: ReadonlyArray<readonly [string, boolean | undefined, B10EntryOptions, 'inline' | 'owned' | undefined]> =
    [
      // [用例名, settings 全屏键（undefined = 缺席）, 覆盖位, 期望 screenModel（undefined = inline）]
      ['全缺省 → inline', undefined, {}, undefined],
      ['settings true → owned', true, {}, 'owned'],
      ['settings false + env=1 → owned', false, { env: { [TRANSCRIPT_MODE_ENV]: '1' } }, 'owned'],
      ['settings true + env=0 → inline', true, { env: { [TRANSCRIPT_MODE_ENV]: '0' } }, undefined],
      [
        'settings 缺席 + env=1（不注平台——缺省平台接线）→ 随本机平台',
        undefined,
        { env: { [TRANSCRIPT_MODE_ENV]: '1' } },
        process.platform === 'win32' ? undefined : 'owned',
      ],
      [
        'settings true（不注平台——缺省平台接线）→ 随本机平台',
        true,
        {},
        process.platform === 'win32' ? undefined : 'owned',
      ],
      [
        'settings true + env=1 + CLI --no-alt-screen → inline',
        true,
        { flags: { noPlugins: false, debug: false, noAltScreen: true }, env: { [TRANSCRIPT_MODE_ENV]: '1' } },
        undefined,
      ],
      [
        'settings true + env=1 + win32 → inline',
        true,
        { platform: 'win32', env: { [TRANSCRIPT_MODE_ENV]: '1' } },
        undefined,
      ],
      [
        '显式 transcriptMode 注入压倒一切（win32 + CLI 旗仍 owned——pty / 夹具契约）',
        undefined,
        {
          platform: 'win32',
          flags: { noPlugins: false, debug: false, noAltScreen: true },
          transcriptMode: 'owned',
        },
        'owned',
      ],
    ];

  it.each(CASES)(
    '%s',
    async (_name, settingsValue, overrides, expected) => {
      const dataDir = rigDir('b10-chain-');
      b10Settings(dataDir, settingsValue);
      const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, rigDir('b10-cwd-'), overrides);
      expect(code).toBe(0);
      expect(screenModel).toBe(expected);
      expect(degradeNoticesOf(notifyCalls)).toEqual([]); // 未经探针压回——零告知
      // `/tui` 命令已注册（B10 第二笔）：真装配的本地命令册在列
      expect(commandSurfaceCapture.localCommands?.some((command) => command.name === 'tui')).toBe(true);
    },
    30_000,
  );

  it('env 无效值点名 warn（携原值）后走 settings；env 缺席与有效值不 warn', async () => {
    const dataDir = rigDir('b10-envbad-');
    b10Settings(dataDir, true);
    for (const raw of ['yes', undefined, '1', '0']) {
      const errLines: string[] = [];
      const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
        errLines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      }) as typeof process.stderr.write);
      try {
        const { code, screenModel } = await rigB10Case(dataDir, rigDir('b10-cwd-'), {
          platform: 'darwin',
          env: raw === undefined ? {} : { [TRANSCRIPT_MODE_ENV]: raw },
        });
        expect(code).toBe(0);
        // 无效值回落 settings=true → owned；缺席 / '1' 同为 owned；'0' 强制 inline
        expect(screenModel).toBe(raw === '0' ? undefined : 'owned');
      } finally {
        errSpy.mockRestore();
      }
      const text = errLines.join('');
      if (raw === 'yes') {
        expect(text).toContain(TRANSCRIPT_MODE_ENV);
        expect(text).toContain('yes');
        expect(text).toContain('0|1');
        // 级别 warn（结构化 JSON 行）：按行判——整段输出里别处也可能有 warn 行，整段判会吞掉「本条降成 info」
        const named = text.split('\n').filter((line) => line.includes(TRANSCRIPT_MODE_ENV));
        expect(named.length).toBeGreaterThan(0);
        for (const line of named) {
          expect(line).toContain('"level":"warn"'); // info 在 `LOG_LEVEL=warn` 下被滤——用户失提示
        }
      } else {
        expect(text).not.toContain(TRANSCRIPT_MODE_ENV); // 缺席 / 有效值零 warn
      }
    }
  }, 60_000);
});

describe('屏幕模型 B10：Apple Terminal over SSH 自动降级——降级告知的触发 / 一次性 / 级别 / 不误触发', () => {
  const SSH = { SSH_TTY: '/dev/pts/0' };

  it('探针判真 → 降 inline；告知恰一次、级别 warn、落帧', async () => {
    const probe = vi.fn(async () => true);
    const dataDir = rigDir('b10-ssh-apple-');
    b10Settings(dataDir, true);
    const { code, screenModel, notifyCalls, output } = await rigB10Case(
      dataDir,
      rigDir('b10-cwd-'),
      {
        platform: 'darwin',
        env: SSH,
        probeAppleTerminalOverSsh: probe,
      },
      async (out) => {
        // 告知帧异步落字节——等帧到场（2s 预算）再退场，否则「落帧」断言空转
        await until(() => stripAnsi(out()).includes(APPLE_TERMINAL_SSH_DEGRADE_NOTICE));
      },
    );
    expect(probe).toHaveBeenCalledTimes(1);
    expect(code).toBe(0);
    expect(screenModel).toBeUndefined(); // 压回 inline
    // 四项性质一并锁：不误触发（恰一条）、一次性（不发两遍）、级别 warn、文案单源
    expect(notifyCalls).toEqual([[APPLE_TERMINAL_SSH_DEGRADE_NOTICE, 'warn']]);
    expect(stripAnsi(output)).toContain(APPLE_TERMINAL_SSH_DEGRADE_NOTICE);
  }, 30_000);

  it('不误触发五档：tmux 在场 / 非 Apple 应答 / --no-alt-screen / win32 / 探针抛错——零告知', async () => {
    const cwd = rigDir('b10-cwd-');
    // (1) SSH + TMUX 在场 → 探针不起、保持 owned
    {
      const probe = vi.fn(async () => true);
      const dataDir = rigDir('b10-ssh-tmux-');
      b10Settings(dataDir, true);
      const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, cwd, {
        platform: 'darwin',
        env: { ...SSH, TMUX: '/tmp/tmux-1000/default,1,0' },
        probeAppleTerminalOverSsh: probe,
      });
      expect(probe).not.toHaveBeenCalled();
      expect(code).toBe(0);
      expect(screenModel).toBe('owned');
      expect(degradeNoticesOf(notifyCalls)).toEqual([]);
    }
    // (2) SSH + 非 Apple Terminal（探针返 false）→ 保持 owned
    {
      const probe = vi.fn(async () => false);
      const dataDir = rigDir('b10-ssh-other-');
      b10Settings(dataDir, true);
      const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, cwd, {
        platform: 'darwin',
        env: { SSH_CONNECTION: '10.0.0.1 50000 10.0.0.2 22' },
        probeAppleTerminalOverSsh: probe,
      });
      expect(probe).toHaveBeenCalledTimes(1);
      expect(code).toBe(0);
      expect(screenModel).toBe('owned');
      expect(degradeNoticesOf(notifyCalls)).toEqual([]);
    }
    // (3) --no-alt-screen 已强制 inline → 不探
    {
      const probe = vi.fn(async () => true);
      const dataDir = rigDir('b10-ssh-flag-');
      b10Settings(dataDir, true);
      const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, cwd, {
        platform: 'darwin',
        flags: { noPlugins: false, debug: false, noAltScreen: true },
        env: SSH,
        probeAppleTerminalOverSsh: probe,
      });
      expect(probe).not.toHaveBeenCalled();
      expect(code).toBe(0);
      expect(screenModel).toBeUndefined();
      expect(degradeNoticesOf(notifyCalls)).toEqual([]);
    }
    // (4) win32 终端限制闸先压回 → 不探；win32 压回不发告知（规范明文）
    {
      const probe = vi.fn(async () => true);
      const dataDir = rigDir('b10-ssh-win32-');
      b10Settings(dataDir, true);
      const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, cwd, {
        platform: 'win32',
        env: SSH,
        probeAppleTerminalOverSsh: probe,
      });
      expect(probe).not.toHaveBeenCalled();
      expect(code).toBe(0);
      expect(screenModel).toBeUndefined();
      expect(degradeNoticesOf(notifyCalls)).toEqual([]);
    }
    // (5) 探针抛错 → 保守 fail-open 维持 owned、点名 warn、零告知
    {
      const dataDir = rigDir('b10-ssh-err-');
      b10Settings(dataDir, true);
      const errLines: string[] = [];
      const errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
        errLines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      }) as typeof process.stderr.write);
      try {
        const { code, screenModel, notifyCalls } = await rigB10Case(dataDir, cwd, {
          platform: 'darwin',
          env: SSH,
          probeAppleTerminalOverSsh: async () => {
            throw new Error('tty timeout');
          },
        });
        expect(code).toBe(0);
        expect(screenModel).toBe('owned');
        expect(degradeNoticesOf(notifyCalls)).toEqual([]);
      } finally {
        errSpy.mockRestore();
      }
      const thrownWarnLines = errLines
        .join('')
        .split('\n')
        .filter((line) => line.includes('保守维持原模式'));
      expect(thrownWarnLines.length).toBeGreaterThan(0);
      for (const line of thrownWarnLines) {
        expect(line).toContain('"level":"warn"'); // 级别 warn（结构化 JSON 行）——info 在 `LOG_LEVEL=warn` 下被滤
      }
    }
  }, 120_000);

  it('仅真 TTY 进程接线：注入 IO 的装配形即便环境位全放行（SSH 在场、偏好 owned、非 win32）也不触达真探针', async () => {
    // 落码冷读乙路二轮 F2：探针门（`options.io === undefined` ∧ stdin / stdout 均为 TTY）此前零锁——门被
    // 拆掉后注入 IO 的测试与管道形态会在假 io 上真跑探针（写设备属性查询、等慢截止、把查询字节混进输出
    // 路）。本例不注入探针桩（注入桩在时走的是注入分支——探针门根本不参与），锁「未注入桩 + 注入 io」
    // 这一形的真探针缺席。射程：整门被拆即红；只删第一段时单测环境照旧被第二段挡住（worker 的 stdin
    // 非 TTY）——第一段由下方接线结构锁逐字钉。
    const dataDir = rigDir('b10-ssh-injected-io-');
    b10Settings(dataDir, true);
    const { code, screenModel, notifyCalls, output } = await rigB10Case(dataDir, rigDir('b10-cwd-'), {
      platform: 'darwin',
      env: SSH,
    });
    expect(code).toBe(0);
    expect(screenModel).toBe('owned'); // 偏好 kept——未被真探针（假 io 不应答 → 慢截止判否）压回
    expect(degradeNoticesOf(notifyCalls)).toEqual([]);
    expect(output).not.toContain('\x1b[c\x1b[>c'); // 设备属性查询从未写出（`TERMINAL_IDENTITY_QUERY` 同序）
  }, 30_000);
});

describe('屏幕模型 B10：/tui 落盘件与回放面接线', () => {
  it('saveTuiModePreference：单键写盘保留他键、返回单源回执；无数据目录返 warn、坏文件返 error', () => {
    const dir = rigDir('b10-save-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', keepOther: 1 }));

    const r1 = saveTuiModePreference(dir, true);
    expect(r1.ok).toBe(true);
    if (r1.ok) expect(r1.receipt).toBe('已保存 TUI 模式：全屏视图（fullscreen）——重启后生效；启动旗标仍优先');
    const disk1 = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(disk1).toEqual({ theme: 'dark', keepOther: 1, fullscreenTranscript: true });

    const r2 = saveTuiModePreference(dir, false);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.receipt).toBe('已保存 TUI 模式：终端滚动（scrollback）——重启后生效；启动旗标仍优先');
    expect(readHostSettings(dir).settings.fullscreenTranscript).toBe(false);

    // 无数据目录
    const noDir = saveTuiModePreference(null, true);
    expect(noDir).toEqual({ ok: false, level: 'warn', message: expect.stringContaining('无数据目录') });
    // settings.json 坏形拒写
    const badDir = rigDir('b10-save-bad-');
    writeFileSync(join(badDir, SETTINGS_BASENAME), '{not valid json');
    expect(saveTuiModePreference(badDir, true)).toEqual({
      ok: false,
      level: 'error',
      message: expect.stringContaining('TUI 模式未保存'),
    });

    // M1：I/O 异常（settings.json.tmp 被目录占住 → EISDIR）捕获返 error 不抛异常
    const eisdirDir = rigDir('b10-save-eisdir-');
    mkdirSync(join(eisdirDir, `${SETTINGS_BASENAME}.tmp`));
    // cr2 MINOR-1：回执只带 errno 映射的用户面因——不带原始 errno 串、不带临时文件名与主目录绝对路径，保持单行
    const eisdirOutcome = saveTuiModePreference(eisdirDir, true, { warn: () => {} });
    expect(eisdirOutcome).toEqual({
      ok: false,
      level: 'error',
      message: 'settings.json 写入失败（临时文件被占用）——TUI 模式未保存',
    });
    if (!eisdirOutcome.ok) {
      expect(eisdirOutcome.message).not.toContain(eisdirDir);
      expect(eisdirOutcome.message).not.toContain('settings.json.tmp');
      expect(eisdirOutcome.message).not.toContain('EISDIR');
      expect(eisdirOutcome.message).not.toContain('\n');
    }

    // M1：只读目录 EACCES（POSIX 且非 root 下真文件系统权限拒写）同样捕获返 error 不抛异常
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      const roDir = rigDir('b10-save-eacces-');
      chmodSync(roDir, 0o500);
      try {
        const roOutcome = saveTuiModePreference(roDir, true, { warn: () => {} });
        expect(roOutcome).toEqual({
          ok: false,
          level: 'error',
          message: 'settings.json 写入失败（权限不足）——TUI 模式未保存',
        });
        if (!roOutcome.ok) {
          expect(roOutcome.message).not.toContain(roDir);
          expect(roOutcome.message).not.toContain('EACCES');
          expect(roOutcome.message).not.toContain('\n');
        }
      } finally {
        chmodSync(roDir, 0o700);
      }
    }

    // 乙 MINOR-2：可选第 3 参 options.warn 透传给 writeHostSettings，不向 process.stderr 泄裸行
    const warnDir = rigDir('b10-save-warn-');
    writeFileSync(join(warnDir, SETTINGS_BASENAME), JSON.stringify({ unknownKeyForWarnTest: 1 }));
    const capturedWarns: string[] = [];
    const stderrChunks: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    try {
      const res = saveTuiModePreference(warnDir, true, { warn: (m) => capturedWarns.push(m) });
      expect(res.ok).toBe(true);
    } finally {
      stderrSpy.mockRestore();
    }
    expect(capturedWarns.some((m) => m.includes('unknownKeyForWarnTest'))).toBe(true);
    expect(stderrChunks.join('')).toBe('');
  });

  it('映射单源上提词法锁（2026-12-09 宿主写盘 I/O 异常收敛律）：errno 映射更名上提为 settings-store 模块级 settingsWriteFailureReason——本件零本地映射拷贝、旧名 tuiModeWriteFailureReason 退役、/tui 写盘腿经不抛包装 tryWriteHostSettings', () => {
    // 映射全表锁随迁至 settings-store.test.ts（「映射单源全表锁」用例——消费面从 /tui 位扩为全族写位）
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source.split('tuiModeWriteFailureReason').length - 1).toBe(0); // 旧名退役
    expect(source.split("return '读写异常';").length - 1).toBe(0); // 本件零本地映射拷贝
    expect(source.split('tryWriteHostSettings(dataDir, { fullscreenTranscript }, options)').length - 1).toBe(1); // /tui 写盘腿经包装
  });

  it('引导面板单键读经回放适配器：待回放字节作为首个按键到账，其后经适配器订阅零重影、实时字节直达', async () => {
    const inner = new FakeTerminalIO();
    const wrapped = withReplayedInput(inner, 'q');
    await expect(readSingleKeyFromIo(wrapped)).resolves.toBe('q'); // 面板读是首个订阅者——待回放键到账
    const got: string[] = [];
    wrapped.onInput((d) => got.push(d));
    await tick();
    await tick();
    expect(got).toEqual([]); // 面板期按键不被重复收账（零重影）
    inner.send('live');
    expect(got).toEqual(['live']); // 其后实时字节直达
  });

  it('接线结构锁：后端与引导面板单键读都经 `backendIo`（探针跑过即为回放适配器——防持有监听重复收账致按键重影）', () => {
    // 真 TTY 探针路只有 pty 腿能端到端触达；引导面板 × 探针的组合依赖面板单键读成为适配器
    // 首个订阅者（撤持有监听）——绕过适配器直读内层 io 会让面板期按键被重复收账。
    // 本锁以源码结构钉住该接线（源码读锁先例：localCommands 查表句同文件）；行为面见上例。
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source).toContain('new TuiBackend(backendIo, {');
    expect(source).toContain('() => readSingleKeyFromIo(backendIo)');
    expect(source).not.toContain('() => readSingleKeyFromIo(io)');
    // 探针只在真 TTY 进程跑（注入 IO 的测试与管道形态不触达）——门的两段逐字钉：io 未注入 ∧ stdin / stdout
    // 均为真 TTY（第一段的行为面见上「注入 IO 的装配形」一例；第二段在单测环境不可行为观测——
    // worker 的 stdin 恒非 TTY，删第一段后第二段照样挡住——故以源码结构钉）
    expect(source).toContain(
      'options.io === undefined && process.stdin.isTTY === true && process.stdout.isTTY === true',
    );
    expect(source).toContain('await probeAppleTerminalOverSsh(io)');
    expect(source).toContain('backendIo = withReplayedInput(io, outcome.replay)');
  });
});

describe('屏幕模型 B10 第二笔：/tui 命令注册与交互全链', () => {
  const TUI_FOOTER_READY = '工作区写 · ';
  const TUI_BUSY_HINT = '\x1b]9;4;3\x07';
  const TUI_IDLE_HINT = '\x1b]9;4;0\x07';

  it('命令册在场与属性：无 aliases / inlineArgs / hidden，availableDuringTask 为 false（对齐 R27）；补全源与 /help 命令册在列', async () => {
    const { entry, io } = await rigEntry(rigDir('b10-cmd-reg-data-'), rigDir('b10-cmd-reg-ws-'));
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      const localCommands = commandSurfaceCapture.localCommands ?? [];
      const tuiCmd = localCommands.find((cmd) => cmd.name === 'tui');
      expect(tuiCmd).toBeDefined();
      expect(tuiCmd?.description).toBe('切换终端显示模式');
      expect(tuiCmd?.aliases).toBeUndefined();
      expect(tuiCmd?.availableDuringTask).toBe(false);
      expect(tuiCmd?.inlineArgs).toBeUndefined();
      expect(tuiCmd?.hidden).toBeUndefined();
      // 静态补全源在列
      expect(commandItems(localCommands, 'tu').map((item) => item.label)).toContain('/tui');
      // /help 命令册在列
      io.rows = 120;
      io.emitResize();
      await tick();
      const mark = io.output.length;
      io.send('/help\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('── 键位 ──'));
      expect(stripAnsi(io.output.slice(mark))).toContain('/tui');
      io.send('q');
      await until(() => io.output.slice(mark).includes('\x1b[?1049l'));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('inline 打开选择器 → 选定增量写盘保他键 + 回执 + 不改当前运行态 + 重开观测位翻 fullscreen (current) 再翻回 scrollback (current)', async () => {
    const dataDir = rigDir('b10-cmd-select-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', keepOther: 42 }));
    notifyCapture.calls.length = 0;
    screenModelCapture.value = undefined;
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-select-ws-'));
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      expect(screenModelCapture.value).toBeUndefined(); // 当前运行态 = inline

      // 首次打开：贴底设置面板（零 1049）+ 标题 + scrollback (current) + 脚注
      let mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      const open1 = io.output.slice(mark);
      expect(open1).not.toContain('\x1b[?1049h');
      const plain1 = stripAnsi(open1);
      expect(plain1).toContain('scrollback (current)');
      expect(plain1).not.toContain('fullscreen (current)');
      expect(plain1).toContain('屏幕阅读器与终端原生查找用户的正式退路');
      expect(plain1).toContain('重启后生效；启动旗标仍优先');

      // requireExplicitConfirmation：数字键 2 只移光标，不退屏不写盘
      io.send('2');
      await tick();
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049l');
      expect(
        (JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>)
          .fullscreenTranscript,
      ).toBeUndefined();

      // Enter 确认：收贴底面板（零 1049 / 零 3J）+ 单键增量写盘保留他键 + info 回执 + 不改当前运行态
      notifyCapture.calls.length = 0;
      const enterMark = io.output.length;
      io.send('\r');
      await until(() => squash(io.output.slice(enterMark)).includes(squash(formatTuiModeSavedReceipt(true))));
      expect(io.output.slice(enterMark)).not.toContain('\x1b[?1049l');
      expect(io.output.slice(enterMark)).not.toContain('\x1b[3J');
      expect(notifyCapture.calls).toContainEqual({
        message: formatTuiModeSavedReceipt(true),
        level: 'info',
      });
      expect(JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8'))).toEqual({
        theme: 'dark',
        keepOther: 42,
        fullscreenTranscript: true,
      });
      expect(screenModelCapture.value).toBeUndefined(); // 当前运行态不变

      // 重开观测位翻 fullscreen (current)（贴底设置面板零 1049——运行态未切）
      mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('fullscreen (current)'));
      const open2 = io.output.slice(mark);
      expect(open2).not.toContain('\x1b[?1049h');
      expect(stripAnsi(open2)).not.toContain('scrollback (current)');

      // 上移选回 scrollback 并确认：写盘翻 false + 回执
      notifyCapture.calls.length = 0;
      const enterMark2 = io.output.length;
      io.send('\x1b[A');
      io.send('\r');
      await until(() => squash(io.output.slice(enterMark2)).includes(squash(formatTuiModeSavedReceipt(false))));
      expect(io.output.slice(enterMark2)).not.toContain('\x1b[?1049l');
      expect(notifyCapture.calls).toContainEqual({
        message: formatTuiModeSavedReceipt(false),
        level: 'info',
      });
      expect(JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8'))).toEqual({
        theme: 'dark',
        keepOther: 42,
        fullscreenTranscript: false,
      });

      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('初始观测位读 settings 键（非运行态）：盘上 fullscreenTranscript=true 且 env=0 压回 inline → 首开即标 fullscreen (current)；选同项照写盘照回执', async () => {
    const dataDir = rigDir('b10-cmd-initial-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: true }));
    screenModelCapture.value = undefined;
    notifyCapture.calls.length = 0;
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-initial-ws-'), {
      env: { [TRANSCRIPT_MODE_ENV]: '0' },
    });
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      expect(screenModelCapture.value).toBeUndefined(); // 运行态 = env 压回 inline（盘上键 true 不等于运行态）
      const mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('fullscreen (current)'));
      const plain = stripAnsi(io.output.slice(mark));
      expect(plain).not.toContain('scrollback (current)');
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      // 选同项（Enter 确认当前项）照写盘照回执——等值再选不短路（紧凑单行覆写为 2 空格缩进 + 尾换行规范形）
      const closeMark = io.output.length;
      io.send('\r');
      await until(() => squash(io.output.slice(closeMark)).includes(squash(formatTuiModeSavedReceipt(true))));
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(
        `${JSON.stringify({ fullscreenTranscript: true }, null, 2)}\n`,
      );
      expect(readHostSettings(dataDir).settings.fullscreenTranscript).toBe(true);
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('--no-alt-screen 覆写 fullscreenTranscript=true 压回 inline → 首开标 fullscreen (current)，改选 scrollback 落盘 false 保他键', async () => {
    const dataDir = rigDir('b10-cmd-noalt-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', fullscreenTranscript: true }));
    screenModelCapture.value = undefined;
    notifyCapture.calls.length = 0;
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-noalt-ws-'), {
      flags: { noPlugins: false, debug: false, noAltScreen: true },
    });
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      expect(screenModelCapture.value).toBeUndefined(); // --no-alt-screen 强制 inline
      const mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('fullscreen (current)'));
      expect(stripAnsi(io.output.slice(mark))).not.toContain('scrollback (current)');
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      const closeMark = io.output.length;
      io.send('\x1b[A'); // ↑ → scrollback
      io.send('\r');
      await until(() => squash(io.output.slice(closeMark)).includes(squash(formatTuiModeSavedReceipt(false))));
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
      expect(JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8'))).toEqual({
        theme: 'dark',
        fullscreenTranscript: false,
      });
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('owned 运行态经 /tui 开底部区（零 1049）→ 选 scrollback 落盘 false → 运行态仍维持 owned', async () => {
    const dataDir = rigDir('b10-cmd-owned-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', fullscreenTranscript: true }));
    screenModelCapture.value = undefined;
    notifyCapture.calls.length = 0;
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-owned-ws-'), {
      platform: 'darwin',
    });
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      expect(screenModelCapture.value).toBe('owned');
      let mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('fullscreen (current)'));
      const openSlice = io.output.slice(mark);
      expect(openSlice).not.toContain('\x1b[?1049h');
      expect(openSlice).not.toContain('\x1b[?1049l');
      const closeMark = io.output.length;
      io.send('\x1b[A'); // ↑ → scrollback
      io.send('\r');
      await until(() => squash(io.output.slice(closeMark)).includes(squash(formatTuiModeSavedReceipt(false))));
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
      expect(JSON.parse(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8'))).toEqual({
        theme: 'dark',
        fullscreenTranscript: false,
      });
      // 重开仍在 owned 底部区（运行态未切）且观测位已翻 scrollback (current)
      mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('scrollback (current)'));
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      io.send('q');
      await tick();
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('【修前红·M2】openTuiModePanel 开窗现读 settings.json：外部编辑即时反映；启动坏文件修好后同步翻新、仍坏时保守沿用原观测位', async () => {
    // ① 正常启动后外部覆写 settings.json → 开 /tui 即反映盘上新值
    {
      const dataDir = rigDir('b10-cmd-reload-data-');
      writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: false }));
      const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-reload-ws-'));
      try {
        await until(() => io.output.includes(TUI_FOOTER_READY));
        // 外部进程 / 用户手改 settings.json → fullscreenTranscript: true
        writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: true }));
        let mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(stripAnsi(io.output.slice(mark))).toContain('fullscreen (current)');
        expect(stripAnsi(io.output.slice(mark))).not.toContain('scrollback (current)');
        let closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));

        // 再次外部改回 false → 重开即标 scrollback (current)
        writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: false }));
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(stripAnsi(io.output.slice(mark))).toContain('scrollback (current)');
        expect(stripAnsi(io.output.slice(mark))).not.toContain('fullscreen (current)');
        closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));

        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }

    // ② 启动期坏 settings.json 修好为 true → 开 /tui 标 fullscreen (current)；再变坏 → 保守沿用原观测位
    {
      const dataDir = rigDir('b10-cmd-repair-data-');
      writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ broken at boot');
      const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-repair-ws-'));
      try {
        await until(() => io.output.includes(TUI_FOOTER_READY));
        // 尚坏：首开标 scrollback (current)
        let mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(stripAnsi(io.output.slice(mark))).toContain('scrollback (current)');
        let closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));

        // 外部修好为 fullscreenTranscript: true → 重开即标 fullscreen (current)
        writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: true }));
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(stripAnsi(io.output.slice(mark))).toContain('fullscreen (current)');
        expect(stripAnsi(io.output.slice(mark))).not.toContain('scrollback (current)');
        closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));

        // 再次损坏 → 不健康时保守沿用原观测位 fullscreen (current)
        writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ corrupted again');
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(stripAnsi(io.output.slice(mark))).toContain('fullscreen (current)');
        closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));

        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }
  }, 60_000);

  it('【修前红·M1】写盘 I/O 异常（settings.json.tmp 被目录占住 EISDIR）：TUI 不崩、notify error、观测位不翻；未知键 warn 走 logger 不泄裸行到 stderr', async () => {
    const dataDir = rigDir('b10-cmd-eisdir-data-');
    writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ keepUnknownInEntry: 7 }));
    mkdirSync(join(dataDir, `${SETTINGS_BASENAME}.tmp`)); // 占住原子替换 tmp 位 → writeFileSync 抛 EISDIR
    const stderrLines: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrLines.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-eisdir-ws-'));
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      notifyCapture.calls.length = 0;
      let mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      const closeMark = io.output.length;
      io.send('\x1b[B');
      io.send('\r');
      await until(
        () =>
          stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…') &&
          notifyCapture.calls.some((c) => c.message.includes('settings.json 写入失败')),
      );
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
      expect(notifyCapture.calls).toContainEqual({
        message: 'settings.json 写入失败（临时文件被占用）——TUI 模式未保存',
        level: 'error',
      });
      // cr2 MINOR-1：屏面回执不带主目录绝对路径、不带临时文件名与原始 errno 串，保持单行
      const failureCall = notifyCapture.calls.find((c) => c.message.includes('settings.json 写入失败'));
      expect(failureCall?.message).not.toContain(dataDir);
      expect(failureCall?.message).not.toContain('settings.json.tmp');
      expect(failureCall?.message).not.toContain('EISDIR');
      expect(failureCall?.message).not.toContain('\n');
      expect(squash(io.output.slice(closeMark))).not.toContain(squash(`${SETTINGS_BASENAME}.tmp`));
      expect(squash(io.output.slice(closeMark))).not.toContain(squash(dataDir));
      // TUI 存活且写盘失败未翻观测位：重开仍标 scrollback (current)
      mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      expect(stripAnsi(io.output.slice(mark))).toContain('scrollback (current)');
      expect(stripAnsi(io.output.slice(mark))).not.toContain('fullscreen (current)');
      const closeReopenMark = io.output.length;
      io.send('q');
      await until(() => stripAnsi(io.output.slice(closeReopenMark)).includes('› 输入消息…'));

      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      stderrSpy.mockRestore();
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
    // 未知键警告经 logger.warn（结构化 JSON 行），不向 process.stderr 泄漏裸中文行
    const rawStderr = stderrLines.join('');
    for (const line of rawStderr.split('\n')) {
      expect(line.startsWith('配置含未知键')).toBe(false);
    }
  });

  it('坏文件提示双模式统一走面板帧内提示（inline 与 owned 均在标题下可见、零 notify warn；修好后零提示；:memory: 零提示）', async () => {
    const NOTICE = 'settings.json 格式异常——当前标注可能已过期，本次选定不会保存（修复该文件后重试）';
    // notify 行形（「{级标符号} {正文}」——符号取 NOTIFY_SYMBOLS 表单源；去空白比对防折行断字）
    const warnSymbol = notifySymbolOf('warn');
    const warnLine = squash(`${warnSymbol} ${NOTICE}`);

    // ① inline（贴底设置面板）：提示只落选择器帧内——零 notify、零 1049
    {
      const dataDir = rigDir('b10-cmd-unhealthy-data-');
      writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ broken at boot');
      notifyCapture.calls.length = 0;
      const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-unhealthy-ws-'));
      try {
        await until(() => io.output.includes(TUI_FOOTER_READY));
        notifyCapture.calls.length = 0;
        let mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([]); // inline 零 notify
        const openText = io.output.slice(mark);
        expect(openText).not.toContain('\x1b[?1049h');
        const openSquashed = squash(openText);
        // 恰一处可见（载体唯一）：提示只以选择器帧内形出现——每一次出现都不带 notify 级标前缀
        expect(openSquashed).toContain(squash(NOTICE));
        expect(openSquashed).not.toContain(warnLine);
        expect(
          openSquashed
            .split(squash(NOTICE))
            .slice(0, -1)
            .every((prefix) => !prefix.endsWith(warnSymbol)),
        ).toBe(true);
        expect(openSquashed.indexOf(squash(NOTICE))).toBeGreaterThan(
          openSquashed.indexOf(squash('下次启动的 TUI 模式')),
        ); // 提示在标题下
        expect(stripAnsi(openText)).toContain('scrollback (current)'); // 观测位保守沿用
        expect(stripAnsi(openText)).toContain('重启后生效；启动旗标仍优先'); // 规范脚注位不被挤占
        // 取消零写盘；收层后主屏无该提示行（无 notify 即无滞留）
        const closeMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
        await tick();
        await tick();
        expect(squash(io.output.slice(closeMark))).not.toContain(squash(NOTICE));
        expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe('{ broken at boot'); // 坏文件不被覆写
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([]);

        // ② 外部修好 → 重开零 warn、帧内零提示、观测位翻新
        writeFileSync(join(dataDir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: true }));
        notifyCapture.calls.length = 0;
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('fullscreen (current)'));
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([]);
        expect(squash(io.output.slice(mark))).not.toContain(squash(NOTICE));
        const closeMark2 = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMark2)).includes('› 输入消息…'));

        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }

    // ③ owned（贴底设置面板——2026-12-13 附带收口）：同走面板帧内提示（标题下）、零 notify warn
    {
      const dataDir = rigDir('b10-cmd-unhealthy-owned-data-');
      writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ broken owned');
      notifyCapture.calls.length = 0;
      screenModelCapture.value = undefined;
      const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-unhealthy-owned-ws-'), {
        platform: 'darwin',
        env: { [TRANSCRIPT_MODE_ENV]: '1' },
      });
      try {
        await until(() => io.output.includes(TUI_FOOTER_READY));
        expect(screenModelCapture.value).toBe('owned');
        notifyCapture.calls.length = 0;
        const mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([]); // 不再分叉发往转录区 warn
        const frame = squash(io.output.slice(mark));
        const titleAt = frame.indexOf(squash('下次启动的 TUI 模式'));
        const noticeAt = frame.indexOf(squash(NOTICE));
        expect(titleAt).toBeGreaterThanOrEqual(0);
        expect(noticeAt).toBeGreaterThan(titleAt); // 帧内标题下可见
        expect(frame).not.toContain(warnLine);
        expect(io.output.slice(mark)).not.toContain('\x1b[?1049h'); // owned 底部区承载
        io.send('q');
        await tick();
        await tick();
        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }

    // ④ :memory:（dataDir 缺席）：不读盘、零 warn、帧内零提示，照常可开可取消
    {
      const ws = rigDir('b10-cmd-unhealthy-mem-ws-');
      const faux = fauxProvider({ provider: 'faux-b10-unh-mem', models: [{ id: 'm1' }] });
      faux.setResponses([() => messageOf()]);
      const io = new FakeTerminalIO();
      notifyCapture.calls.length = 0;
      const entry = runTuiEntry({
        flags: { noPlugins: false, debug: false },
        io,
        cwd: ws,
        version: 'test',
        memory: true,
        providers: [faux.provider],
        model: 'faux-b10-unh-mem/m1',
        env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_B10_UNH_MEM_API_KEY: 'k' },
      });
      try {
        await io.ready();
        await until(() => io.output.includes(TUI_FOOTER_READY));
        notifyCapture.calls.length = 0;
        const mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([]);
        expect(squash(io.output.slice(mark))).not.toContain(squash(NOTICE));
        const closeMemMark = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMemMark)).includes('› 输入消息…'));
        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }
  }, 60_000);

  it('取消族（Esc / q / ctrl+c）零写盘，ctrl+d 收层退场零写盘', async () => {
    const dataDir = rigDir('b10-cmd-cancel-data-');
    const rawSettings = JSON.stringify({ theme: 'dark' });
    writeFileSync(join(dataDir, SETTINGS_BASENAME), rawSettings);
    const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-cancel-ws-'));
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      for (const cancelKey of ['\x1b', 'q', '\x03']) {
        notifyCapture.calls.length = 0;
        const mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        io.send('\x1b[B'); // 移到 fullscreen 后取消，确证未落盘
        const closeMark = io.output.length;
        io.send(cancelKey);
        await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
        expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
        expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(rawSettings);
        expect(notifyCapture.calls.filter((c) => c.message.includes('已保存 TUI 模式'))).toEqual([]);
      }
      // ctrl+d 收层并优雅退出（零写盘、零 1049l、退出码 0）
      const mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      io.send('\x1b[B');
      io.send('\x04');
      expect(await entry).toBe(0);
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049l');
      expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe(rawSettings);
    } finally {
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });

  it('坏 settings.json 拒写 error（不覆写、观测位不翻）；dataDir: null（:memory:）warn（不崩、观测位不翻）；占用中 warn', async () => {
    // ① 坏 settings.json
    {
      const dataDir = rigDir('b10-cmd-bad-data-');
      writeFileSync(join(dataDir, SETTINGS_BASENAME), '{ broken json');
      const { entry, io } = await rigEntry(dataDir, rigDir('b10-cmd-bad-ws-'));
      try {
        await until(() => io.output.includes(TUI_FOOTER_READY));
        notifyCapture.calls.length = 0;
        let mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        const closeMark = io.output.length;
        io.send('\x1b[B');
        io.send('\r');
        await until(
          () =>
            stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…') &&
            notifyCapture.calls.some((c) => c.message.includes('TUI 模式未保存')),
        );
        expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
        expect(notifyCapture.calls).toContainEqual({
          message: expect.stringContaining('settings.json 格式异常期间拒绝写入'),
          level: 'error',
        });
        expect(readFileSync(join(dataDir, SETTINGS_BASENAME), 'utf8')).toBe('{ broken json');
        // 写盘失败不翻 savedTuiModeFullscreen：重开仍标 scrollback (current)
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('scrollback (current)'));
        expect(stripAnsi(io.output.slice(mark))).not.toContain('fullscreen (current)');
        const closeReopen = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeReopen)).includes('› 输入消息…'));

        // 占用中调用 /tui（inline + 坏文件）：选择器拒开——提示随开窗落位，故只有占用降级回执恰 1 条 warn
        mark = io.output.length;
        io.send('/help\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('命令与键位帮助'));
        notifyCapture.calls.length = 0;
        const tuiCmd = commandSurfaceCapture.localCommands?.find((cmd) => cmd.name === 'tui');
        tuiCmd?.run?.();
        expect(notifyCapture.calls.filter((c) => c.level === 'warn')).toEqual([
          { message: expect.stringContaining('TUI 模式选择暂不可用'), level: 'warn' },
        ]);
        io.send('q');
        await until(() => io.output.slice(mark).includes('\x1b[?1049l'));

        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }

    // ② dataDir: null（:memory: 运行态）
    {
      const ws = rigDir('b10-cmd-mem-ws-');
      const faux = fauxProvider({ provider: 'faux-b10-mem', models: [{ id: 'm1' }] });
      faux.setResponses([() => messageOf()]);
      const io = new FakeTerminalIO();
      const entry = runTuiEntry({
        flags: { noPlugins: false, debug: false },
        io,
        cwd: ws,
        version: 'test',
        memory: true,
        providers: [faux.provider],
        model: 'faux-b10-mem/m1',
        env: { BERRY_AGENT_SKIP_UPDATE_CHECK: '1', FAUX_B10_MEM_API_KEY: 'k' },
      });
      try {
        await io.ready();
        await until(() => io.output.includes(TUI_FOOTER_READY));
        notifyCapture.calls.length = 0;
        let mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
        const closeMark = io.output.length;
        io.send('\x1b[B');
        io.send('\r');
        await until(
          () =>
            stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…') &&
            notifyCapture.calls.some((c) => c.message.includes('无数据目录')),
        );
        expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
        expect(notifyCapture.calls).toContainEqual({
          message: expect.stringContaining('无数据目录'),
          level: 'warn',
        });
        // 写盘失败不翻位：重开仍标 scrollback (current)
        mark = io.output.length;
        io.send('/tui\r');
        await until(() => stripAnsi(io.output.slice(mark)).includes('scrollback (current)'));
        const closeMem2 = io.output.length;
        io.send('q');
        await until(() => stripAnsi(io.output.slice(closeMem2)).includes('› 输入消息…'));

        io.send('\x04');
        expect(await entry).toBe(0);
      } finally {
        io.send('\x04');
        await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
      }
    }
  }, 60_000);

  it('【修前红·M3】聚焦会话忙态拒开 /tui 且保留草稿（R27），run 收场与切到闲置新会话门开；带参 /tui foo fail-loud（level=error）零写盘不送模型', async () => {
    const dataDir = rigDir('b10-cmd-busy-data-');
    const ws = rigDir('b10-cmd-busy-ws-');
    let stack!: ConversationStack;
    const { entry, io, faux } = await rigEntry(dataDir, ws, {
      env: { FAUX_ENTRY_API_KEY: 'ready-key' },
      onStack: (s) => {
        stack = s;
      },
    });
    let release1!: () => void;
    let release2!: () => void;
    try {
      await until(() => io.output.includes(TUI_FOOTER_READY));
      const gate1 = new Promise<void>((resolve) => {
        release1 = resolve;
      });
      const gate2 = new Promise<void>((resolve) => {
        release2 = resolve;
      });
      faux.setResponses([
        async () => {
          await gate1;
          return messageOf();
        },
        async () => {
          await gate2;
          return messageOf();
        },
      ]);
      const sidA = stack.channels.focusedId!;
      io.send('在飞一问\r');
      await until(() => io.output.includes(TUI_BUSY_HINT));

      // 聚焦会话忙态拦截 /tui（R27 availableDuringTask:false），不进 1049 且保留草稿
      let mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes("'/tui' 在任务进行中不可用"));
      expect(io.output.slice(mark)).not.toContain('\x1b[?1049h');
      expect(stripAnsi(io.output.slice(mark))).not.toContain('下次启动的 TUI 模式');
      io.send('x'); // 续键重画证草稿完整保留
      await until(() => stripAnsi(io.output.slice(mark)).includes('/tuix'));
      io.send('\x15'); // 清稿

      // 放行首 run 收场 → 同会话转闲后门即开
      const idleMark = io.output.length;
      release1();
      await until(() => io.output.slice(idleMark).includes(TUI_IDLE_HINT));
      mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      let closeMark = io.output.length;
      io.send('\x03');
      await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');

      // 他会话忙态对照：会话 A 起第二轮 run → /new 切到闲置会话 B → /tui 不受他会话忙态阻拦
      const busy2Mark = io.output.length;
      io.send('在飞二问\r');
      await until(() => io.output.slice(busy2Mark).includes(TUI_BUSY_HINT));
      mark = io.output.length;
      io.send('/new\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('新会话：'));
      mark = io.output.length;
      io.send('/tui\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('下次启动的 TUI 模式'));
      closeMark = io.output.length;
      io.send('\x03');
      await until(() => stripAnsi(io.output.slice(closeMark)).includes('› 输入消息…'));
      expect(io.output.slice(closeMark)).not.toContain('\x1b[?1049l');
      expect(existsSync(join(dataDir, SETTINGS_BASENAME))).toBe(false);

      // 放行他会话 A 的在飞 run 至完结（免 ctrl+d 触发运行中任务退出确认）
      release2();
      await until(() => !stack.driverOf(sidA)!.running);

      // 带参 /tui foo：用法 fail-loud（level='error'）、不送模型、零写盘
      notifyCapture.calls.length = 0;
      mark = io.output.length;
      io.send('/tui foo\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('/tui 不带参数'));
      expect(notifyCapture.calls).toContainEqual({
        message: expect.stringContaining('/tui 不带参数'),
        level: 'error',
      });
      expect(faux.state.callCount).toBe(2);
      expect(existsSync(join(dataDir, SETTINGS_BASENAME))).toBe(false);

      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      release1?.();
      release2?.();
      io.send('\x04');
      await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
    }
  });
});

/* ================= 宿主写盘 I/O 异常收敛律（2026-12-09 规范先行——07 篇 L322 行尾批注） ================= */

describe('宿主写盘 I/O 异常收敛律：TUI 用户动作写盘位一律经不抛包装 tryWriteHostSettings（I/O 异常不逃逸输入链、进程存活）', () => {
  const READY = '工作区写 · ';
  const ALT_LEAVE = '\x1b[?1049l';
  /** 占位目录形的 errno 映射因（映射单源 settings-store settingsWriteFailureReason） */
  const MAPPED = '临时文件被占用';

  /** 占住原子替换 tmp 位：settings.json 本体健康（过坏形闸）→ writeFileSync(tmp) 抛 EISDIR */
  const occupyTmp = (dataDir: string): string => {
    const tmp = join(dataDir, `${SETTINGS_BASENAME}.tmp`);
    mkdirSync(tmp);
    return tmp;
  };

  const failureCallOf = (message: string): { message: string; level: string | undefined } | undefined =>
    notifyCapture.calls.find((c) => c.message === message);

  /** 回执面卫生：单行、不带数据目录绝对路径 / 临时文件名 / 原始 errno 串（屏面同步断言） */
  function expectReceiptHygiene(message: string, dataDir: string, screen: string): void {
    expect(message).not.toContain('\n');
    expect(message).not.toContain(dataDir);
    expect(message).not.toContain('settings.json.tmp');
    expect(message).not.toContain('EISDIR');
    expect(squash(screen)).not.toContain(squash(dataDir));
    expect(screen).not.toContain('EISDIR');
  }

  /** 收尾（失败路也退干净——免 hung promise 污染后续用例） */
  async function teardown(io: FakeTerminalIO, entry: Promise<number>): Promise<void> {
    io.send('\x04');
    await Promise.race([entry, new Promise((resolve) => setTimeout(resolve, 5000))]);
  }

  /** 向导新建腿到保存确认问句（#2 用例同脚本——API key 留空：settings 败 = 「保存失败」单档） */
  async function wizardToSaveConfirm(io: FakeTerminalIO): Promise<void> {
    io.send('/setup\r');
    await until(() => io.output.includes('选择模型渠道'));
    io.send('\x1b[B\r'); // 「+ 新建自定义渠道」
    await until(() => io.output.includes('渠道 id'));
    io.send('my-new\r'); // 渠道 id → 协议
    io.send('\r'); // 协议缺省首项 → Base URL
    await until(() => io.output.includes('Base URL'));
    io.send('https://gw-swio.example.test\r'); // → API key
    io.send('\r'); // API key 留空 → 模型清单来源
    io.send('\r'); // 保持默认「表单后再选」→ 名称
    io.send('\r'); // 名称 → 上下文窗口
    io.send('\r'); // 上下文窗口留空 → 输出上限
    io.send('\r'); // 输出上限留空 → 保存行
    await until(() => io.output.includes('› 保存'));
    io.send('\r'); // 提交 → 模型清单步
    await until(() => io.output.includes('· 模型清单'));
    io.send('\x1b[B\r'); // 清单端点不可用兜底——转「手动填写」
    await until(() => io.output.includes('· 模型 id（逗号分隔）'));
    io.send('model-a\r');
    await until(() => io.output.includes('添加自定义请求头？'));
    io.send('n');
    await until(() => io.output.includes('保存自定义渠道 my-new？'));
  }

  it('写位迁经包装词法锁：tui-entry 零裸调 writeHostSettings(（TUI 宿主内用户动作写盘位一律经包装——/tui /skills /theme /model /permissions /setup /sessions 七位）', () => {
    const source = readFileSync(new URL('./tui-entry.ts', import.meta.url), 'utf8');
    expect(source.split('writeHostSettings(').length - 1).toBe(0); // 裸调零残留
    expect(source.split('tryWriteHostSettings(').length - 1).toBe(8); // 八写位：/tui、/skills 启停、/theme、记缺省单点、/permissions、向导存、向导删、会话选择器视图
    // 向导存删两腿的写盘失败回执文本同单源（存腿 / 删腿各恰一消费位——两腿逐字同句）
    expect(source.split('channelSettingsWriteFailedText(written)').length - 1).toBe(2);
  });

  it('/theme 选定写盘 I/O 异常（占位目录 EISDIR）：不逃逸输入链——TUI 存活、运行态已换装不回滚、error 回执带映射因、盘上值不翻', async () => {
    const dataDir = rigDir('entry-swio-theme-data-');
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-theme-ws-'));
    try {
      await until(() => io.output.includes(READY));
      occupyTmp(dataDir);
      notifyCapture.calls.length = 0;
      let mark = io.output.length;
      io.send('/theme\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('选择主题'));
      expect(squash(io.output.slice(mark))).toContain('auto(current)'); // 写前：当前档 auto
      const closeMark = io.output.length;
      io.send('\x1b[B'); // auto → dark
      // 修前红：写径 I/O 抛形同步回抛到按键注入位（键路全程同步无 try）——真机 = 进程退出 1
      expect(() => io.send('\r')).not.toThrow();
      const failure = `主题已切换，但未保存：settings.json 写入失败（${MAPPED}）`;
      await until(
        () => squash(io.output.slice(closeMark)).includes(squash(failure)) && failureCallOf(failure) !== undefined,
      );
      expect(io.output.slice(closeMark)).not.toContain(ALT_LEAVE);
      expect(notifyCapture.calls).toContainEqual({ message: failure, level: 'error' });
      expectReceiptHygiene(failureCallOf(failure)!.message, dataDir, io.output.slice(closeMark));
      // 本次只有该 error 一条主题回执（成功态零回执不变量——无「已保存」类 info 叠报）
      expect(notifyCapture.calls.filter((c) => c.message.includes('主题'))).toEqual([
        { message: failure, level: 'error' },
      ]);
      // 运行态已换装不回滚（读运行态的观测位照翻）：重开选择器 (current) 落 dark
      mark = io.output.length;
      io.send('/theme\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('选择主题'));
      const reopened = squash(io.output.slice(mark));
      expect(reopened).toContain('dark(current)');
      expect(reopened).not.toContain('auto(current)');
      const closeReopenMark = io.output.length;
      io.send('\x1b');
      await until(() => stripAnsi(io.output.slice(closeReopenMark)).includes('› 输入消息…'));
      expect(io.output.slice(mark)).not.toContain(ALT_LEAVE);
      // 盘上值不翻：theme 键未落
      expect(readHostSettings(dataDir).settings.theme).toBeUndefined();
      // TUI 存活且仍可交互：ctrl+d 空框优雅退出 0
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });

  it('/skills 启停写盘 I/O 异常（占位目录 EISDIR）：不逃逸输入链——开关本次运行内已生效、面板走自身收层路（摘要行照出）后发 error 带映射因、盘上值不翻', async () => {
    const dataDir = rigDir('entry-swio-skills-data-');
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-skills-ws-'));
    try {
      await until(() => io.output.includes(READY));
      occupyTmp(dataDir);
      notifyCapture.calls.length = 0;
      let mark = io.output.length;
      io.send('/skills\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('启用·禁用技能'));
      io.send('\x1b[B'); // 技能清单 → 启用·禁用技能
      io.send('\r');
      await until(
        () => stripAnsi(io.output.slice(mark)).includes('技能开或关') && squash(io.output.slice(mark)).includes('›[x]'),
      );
      // 开关视图整帧切片：尾次完整帧 = 末个视图头「◆启用·禁用技能」起至其底行提示止（主屏重画不入比对面）
      const toggleFrameOf = (out: string): string => {
        const sq = squash(out);
        const head = sq.lastIndexOf('◆启用·禁用技能');
        const hint = 'space/enter切换·esc关闭';
        const tail = sq.indexOf(hint, head);
        return sq.slice(head, tail === -1 ? undefined : tail + hint.length);
      };
      // 开关视图首行（光标行）启用态：› [x]
      const beforeFrame = toggleFrameOf(io.output.slice(mark));
      expect(beforeFrame).toContain('›[x]');
      const closeMark = io.output.length;
      // 修前红：写径 I/O 抛形同步回抛到按键注入位——真机 = 进程退出 1
      expect(() => io.send(' ')).not.toThrow();
      const failure = `技能开关本次运行内已生效，但未保存：settings.json 写入失败（${MAPPED}）`;
      await until(
        () =>
          io.output.slice(closeMark).includes(ALT_LEAVE) &&
          squash(io.output.slice(closeMark)).includes('已禁用1个技能') &&
          squash(io.output.slice(closeMark)).includes(squash(failure)) &&
          failureCallOf(failure) !== undefined,
      );
      expect(notifyCapture.calls).toContainEqual({ message: failure, level: 'error' });
      expectReceiptHygiene(failureCallOf(failure)!.message, dataDir, io.output.slice(closeMark));
      // 摘要行照出（面板自身收层路——非外部强收）且先于 error 回执（收层之后发）
      const summaryIdx = notifyCapture.calls.findIndex((c) => c.message === '已禁用 1 个技能' && c.level === 'info');
      const failureIdx = notifyCapture.calls.findIndex((c) => c.message === failure);
      expect(summaryIdx).toBeGreaterThanOrEqual(0);
      expect(failureIdx).toBeGreaterThan(summaryIdx);
      expect(squash(io.output.slice(closeMark))).toContain('已禁用1个技能');
      // 运行态已生效不回滚（setEnabled 先于写盘）：重开开关视图——同一清单仅光标行 [x] → [ ]
      mark = io.output.length;
      io.send('/skills\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('启用·禁用技能'));
      io.send('\x1b[B');
      io.send('\r');
      await until(
        () =>
          squash(io.output.slice(mark)).includes('›[]') && squash(io.output.slice(mark)).includes('space/enter切换'),
      );
      const afterFrame = toggleFrameOf(io.output.slice(mark));
      expect(afterFrame).toContain('›[]');
      expect(afterFrame).not.toContain('›[x]');
      expect(afterFrame.replace('›[]', '›[x]')).toBe(beforeFrame); // 除光标行开关位外整帧逐字节同
      const reopenCloseMark = io.output.length; // 新锚——此前切片已含菜单收层的 1049l
      io.send('\x1b');
      await until(() => io.output.slice(reopenCloseMark).includes(ALT_LEAVE));
      // 盘上值不翻：skillsDisabled 键未落
      expect(readHostSettings(dataDir).settings.skillsDisabled).toBeUndefined();
      // TUI 存活且仍可交互：ctrl+d 空框优雅退出 0
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });

  it('/permissions 内联形注入腿换经包装——不变锁：写盘 I/O 抛形的回执与现行逐字节同（第三形定句维持、level error）、会话半边照落、盘上值不翻', async () => {
    const dataDir = rigDir('entry-swio-perm-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-perm-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(READY));
      occupyTmp(dataDir);
      notifyCapture.calls.length = 0;
      const mark = io.output.length;
      io.send('/permissions --approval-policy=never\r'); // 只给策略不给档——档位不动
      const receipt = '审批策略：never（即刻生效于后续工具调用）；settings.json 写入失败，未保存为默认值';
      await until(
        () => failureCallOf(receipt) !== undefined && squash(io.output.slice(mark)).includes(squash(receipt)),
      );
      expect(notifyCapture.calls).toContainEqual({ message: receipt, level: 'error' });
      expect(squash(io.output.slice(mark))).toContain(squash(receipt));
      // 会话半边照落（即刻生效——写入者恒写 source explicit）
      const stack = stacks[0]!;
      const policyEvents = stack
        .driverOf(stack.channels.focusedId!)!
        .session.events()
        .filter((event) => event.type === 'session/approval-policy');
      expect(policyEvents.map((event) => event.data)).toEqual([{ policy: 'never', source: 'explicit' }]);
      // 盘上值不翻：settings.json 未落
      expect(existsSync(join(dataDir, SETTINGS_BASENAME))).toBe(false);
      // TUI 存活且仍可交互：ctrl+d 空框优雅退出 0
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });

  it('会话选择器视图写盘腿换经包装——不变锁：写盘 I/O 抛形走内联错误行「无法切换视图」（与现行逐字节同）、盘上值不翻、进程存活', async () => {
    const dataDir = rigDir('entry-swio-picker-data-');
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-picker-ws-'));
    try {
      await until(() => io.output.includes(READY));
      occupyTmp(dataDir);
      let mark = io.output.length;
      io.send('/sessions\r');
      await until(() => stripAnsi(io.output.slice(mark)).includes('切换会话'));
      await until(() => stripAnsi(io.output.slice(mark)).includes('紧凑')); // normal 视图页脚显「ctrl+o 紧凑」
      mark = io.output.length;
      io.send('\x0f'); // ctrl+o 切换至 dense 紧凑视图——写盘抛形折 false → 内联错误行
      await until(() => stripAnsi(io.output.slice(mark)).includes('无法切换视图'));
      expect(existsSync(join(dataDir, SETTINGS_BASENAME))).toBe(false); // 盘上值不翻
      io.send('\x03'); // Ctrl+C 收副屏
      await until(() => io.output.slice(mark).includes(ALT_LEAVE));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });

  it('向导渠道存腿写盘 I/O 异常：{ok:false, text} 取映射因——回执不带原始 errno 串与绝对路径、outro 标题与分档不变（保存失败）、向导照常收尾', async () => {
    const dataDir = rigDir('entry-swio-wizsave-data-');
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-wizsave-ws-'));
    try {
      await until(() => io.output.includes(READY));
      await wizardToSaveConfirm(io);
      occupyTmp(dataDir); // 确认前占位——settings 写入步抛 EISDIR
      const mark = io.output.length;
      io.send('y');
      await until(() => io.output.includes('· 保存失败'));
      // outro 首行 = saveCustomChannel 回执文本：映射因形（修前红：safeCall 折「操作异常：EISDIR: … open '<绝对路径>'」）
      const outro = squash(io.output.slice(mark));
      expect(outro).toContain(squash(`settings.json 写入失败（${MAPPED}）——修好后重试`));
      expect(outro).not.toContain('操作异常：');
      expect(outro).not.toContain('EISDIR');
      expect(outro).not.toContain(squash(dataDir));
      expect(outro).not.toContain('settings.json.tmp');
      // outro 标题与分档不变（API key 留空 = 「保存失败」单档）+ #24 指路行在场
      expect(outro).toContain('·保存失败');
      expect(outro).not.toContain('部分完成');
      expect(outro).toContain(
        squash('渠道配置写入失败（未进渠道清单）——重启不会生效。可 /setup 重新配置，或修复 settings.json 后重试。'),
      );
      // 向导照常收尾：outro 任意键收屏回主屏
      io.send('\r');
      await until(() => io.output.includes(ALT_LEAVE));
      expect(readRawCustomProviders(dataDir)).toBeUndefined(); // 盘上值不翻
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });

  it('向导切模型腿写盘 I/O 异常：failed 出 error 带因 notify、栈基线已切不回滚、持久位未变、向导照常收尾（outro 在场）', async () => {
    const dataDir = rigDir('entry-swio-wizswitch-data-');
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-wizswitch-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(READY));
      const mark = io.output.length;
      await wizardToSaveConfirm(io);
      io.send('y'); // 写序落库健康（凭证行先、settings 后）
      await until(() => io.output.includes('立即切换到 my-new 的模型？'));
      occupyTmp(dataDir); // 切模型步的写键位占位
      notifyCapture.calls.length = 0;
      io.send('\x1b[Ay'); // 他键解守卫后再按 y（保存确认刚按过 y——R94 同键 1s 窗）
      await until(() => io.output.includes('选 my-new 的模型'));
      io.send('\r'); // 选首个模型 → switchModel：setModel 先于写键
      const failure = `默认模型未记——settings.json 写入失败（${MAPPED}）`;
      // 修前红：裸调抛形走流程 async 链落 .catch——「配置向导异常」notify、向导流中止无 outro
      //（API key 留空 = 无可探密钥，流程跳过探针问句直进 outro——outro 在场即向导照常收尾）
      await until(() => failureCallOf(failure) !== undefined && stripAnsi(io.output).includes('· 渠道已保存'));
      expect(notifyCapture.calls).toContainEqual({ message: failure, level: 'error' });
      expect(failureCallOf(failure)!.message).not.toContain(dataDir);
      expect(failureCallOf(failure)!.message).not.toContain('EISDIR');
      expect(notifyCapture.calls.some((c) => c.message.startsWith('配置向导异常'))).toBe(false);
      expect(squash(io.output.slice(mark))).not.toContain(squash(dataDir));
      expect(io.output.slice(mark)).not.toContain('EISDIR');
      expect(stacks[0]!.model).toBe('my-new/model-a'); // 栈基线已切（不回滚）
      expect(readHostSettings(dataDir).settings.defaultModel).toBeUndefined(); // 持久位未变
      expect(readRawCustomProviders(dataDir)?.['my-new']).toBeDefined(); // 渠道存腿已落（不受切模型写键失败连坐）
      expect(squash(io.output.slice(mark))).toContain(squash('已切换模型：my-new/model-a'));
      io.send(' '); // outro 任意键收屏（他键——选单 enter 结算的 1s 同键守卫窗外）
      await until(() => io.output.includes(ALT_LEAVE));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });
  it('向导渠道删腿写盘 I/O 异常：{ok:false, text} 取映射因（与存腿同单源、逐字同句）——回执不带原始 errno 串与绝对路径、outro 标题与分档不变（删除未完全成功·部分完成）、运行时除名不连坐、盘上条目不翻', async () => {
    const dataDir = rigDir('entry-swio-wizdel-data-');
    writeFileSync(
      join(dataDir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw-del.example.test/v1', models: ['m1'] },
        },
      }),
    );
    const stacks: ConversationStack[] = [];
    const { entry, io } = await rigEntry(dataDir, rigDir('entry-swio-wizdel-ws-'), {
      onStack: (stack) => void stacks.push(stack),
    });
    try {
      await until(() => io.output.includes(READY));
      expect(stacks[0]!.llm.listModels('my-gw').length).toBeGreaterThan(0); // boot 注册入运行时表
      io.send('/setup\r');
      await until(() => io.output.includes('选择模型渠道'));
      io.send('\r'); // 自定义桶首项 my-gw（faux-only rig 官方桶空）
      await until(() => io.output.includes('设为当前渠道'));
      io.send('\x1b[A\r'); // 环绕到末项：删除渠道
      await until(() => io.output.includes('删除自定义渠道 my-gw？'));
      occupyTmp(dataDir); // 确认前占位——settings 删除写入步抛 EISDIR
      const confirmMark = io.output.length;
      io.send('y');
      await until(() => io.output.includes('· 删除未完全成功'));
      const outro = squash(io.output.slice(confirmMark));
      expect(outro).toContain(squash(`settings.json 写入失败（${MAPPED}）——修好后重试`)); // 与存腿逐字同句
      expect(outro).toContain(squash('删除未完全成功（部分完成）')); // outro 标题与分档不变
      expect(outro).not.toContain('操作异常：');
      expect(outro).not.toContain('EISDIR');
      expect(outro).not.toContain(squash(dataDir));
      expect(outro).not.toContain('settings.json.tmp');
      // 第三步运行时除名不连坐 + 盘上条目不翻（写盘失败——重启后按剩余配置生效）
      expect(stacks[0]!.llm.listModels('my-gw')).toEqual([]);
      expect(readRawCustomProviders(dataDir)?.['my-gw']).toBeDefined();
      io.send('\r'); // outro 任意键收屏（上一键 y——非同键守卫窗）
      await until(() => io.output.includes(ALT_LEAVE));
      io.send('\x04');
      expect(await entry).toBe(0);
    } finally {
      await teardown(io, entry);
    }
  });
});
