/**
 * host — TUI 入口无真终端进程级 e2e（测试条件 E16）。
 *
 * 现状背景：TUI 入口级（真起进程 → 真终端 → 干净退出）此前零进程级实证
 * ——既有入口测试（tui-entry.test.ts）全走 FakeTerminalIO 注入，终端设备态
 * （TTY 卫兵、raw mode、模式转义序列、退出复原）只有引擎级 pty 锁
 * （engine-restore.pty.test.ts）。注入面复现不了三件事：
 * ① parseCli/dispatch 的非 TTY 卫兵（07 §5——stdin/stdout 非真 TTY 即退 2，
 *   只有真 pty 才能证明卫兵放行的是「真交互环境」）；
 * ② ProcessTerminalIO 真身（process.stdin/stdout 直连——raw mode 是设备态，
 *   FakeTerminalIO 的 setRawMode 只记布尔位）；
 * ③ 全链退出序复原字节（closer 'tui-backend' → backend.stop → LEAVE_MAIN
 *   出屏 + OSC 复原——经真 pty 字节流才可数）。
 *
 * 形态（复用 engine-restore.pty.test.ts 全套基建——python3 pty 标准库中继
 * 零 npm 依赖 + tsx 真源码起跑 + 中继登记簿（先请后强清树）+ 字节计数判据法；本件
 * 扩一键盘中继腿：中继 stdin → pty master，测试侧可写真输入字节）：子进程
 * 以 tsx 起 **bin 入口真身** src/host/main.ts（零参 = TUI 主入口——比合成
 * 脚本更短的真链不存在），挂真 pty；起跑就绪（OSC title 首写）后立即驱动
 * 退出，断言三面：
 * - (a) 有限时内干净退出：退出码 0（中继透传真子退出码——非 kill 形）；
 * - (b) 终端态复原：进屏字节在场为前提（粘贴开 + kitty 探测——防「从未
 *   进屏」假绿），出屏复原字节在场（kitty 弹栈 + 粘贴关——LEAVE_MAIN 单源
 *   对称反序）+ OSC 9;4 进度清零（stop 的 osc.restore 无条件写）；
 * - (c) 主屏 inline 形态恒不碰 1049 备屏（与 engine-restore inline 腿同律
 *   ——结构性义务，非行为巧合）。
 *
 * 两条退出路各锁一腿（入口真支持的两形）：ctrl+d 空框（0x04 单字节——全局
 * 退出键）/ `/exit` 回车（退出词本地拦截——07 §4.1 /exit 批）。另两腿键序锁
 * （R25 ⑤ redo / R26 ctrl+c 三态——2026-12-02 TUI 对标 Codex 批）：判据走
 * 草稿词在字节流中的出现数（差分帧只在格变时重写）+ 退出前「进程未退」负向
 * 窗；稳定性说明见各用例头注。
 *
 * 模型凭证无关性：纯 TUI 起跑不发请求（模型标识只是字符串，resolveModel
 * fail-loud 推迟到 LLM 调用边界）——本锁零凭证可跑。
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { shouldProbeAppleTerminalOverSsh } from '../channels/index.js';
import { stringWidth } from '../channels/engine/index.js';
import { Terminal } from '@xterm/headless';

/* ---------------- pty 基建（engine-restore.pty.test.ts 同族——零新增 npm 依赖） ---------------- */

/** 仓内 tsx CLI（src/host → 上两级 = 仓根——子进程以 tsx 转译真源码形态起跑） */
const TSX_CLI = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
/** bin 入口真身（零参 = TUI 主入口——parseCli → 非 TTY 卫兵 → runTuiEntry 全链） */
const MAIN_TS = fileURLToPath(new URL('./main.ts', import.meta.url));

/** 临时目录（realpath 防 macOS /var 符号链） */
function makeTmpDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(realpathSync(tmpdir()), prefix)));
}

/** 中继句柄（python3 pty 中继进程 + 其真身进程组的清场所需面） */
interface PtyRelayHandle {
  readonly child: ChildProcessWithoutNullStreams;
  readonly exited: Promise<number | null>;
  /** 中继进程已退（清场宽限等待的判据——exit 事件只发一次） */
  isExited: () => boolean;
  /** 真身 pid（中继起真身后落盘；未就绪为 null）——真身自成进程组组长，pid 即 pgid */
  pid: () => number | null;
}

/** 中继登记簿（afterEach 清场——测试失败路径不留真身进程） */
const relays: PtyRelayHandle[] = [];

/** 按进程组杀（组已不在即无事——幂等）。真身组形被改坏（真身不成组长）时真身必落中继组——中继组杀一并带走 */
function killProcessGroup(pgid: number): void {
  try {
    process.kill(-pgid, 'SIGKILL');
  } catch {
    // 组已不在 / 该 pid 不是组长
  }
}

/**
 * 清场（先请后强）：向中继发 SIGTERM——中继处理器抛 SystemExit，`finally` 先杀真身进程组再自退
 * （此刻真身 pid 尚未被回收，杀的必是自家真身）。中继宽限内不退（卡死、处理器被改坏）才强杀兜底：
 * 真身组与中继组各杀一次——此处按 pid 文件取 pgid，组 leader 已退且 pid 被复用的概率在单测
 * 生命周期内可忽略（如实登记）。中继已退则无事。
 * 背景（2026-12-05 落码冷读乙路 N12）：失败腿的 afterEach 只 SIGKILL python 中继，孙进程（真身
 * node）被过继给 PPID 1 长期存活——一次变异跑遗留 12 个真身进程 5 小时。
 */
async function killPtyTree(handle: PtyRelayHandle, graceMs = 3000): Promise<void> {
  const relayPid = handle.child.pid;
  if (relayPid === undefined || handle.isExited()) return;
  try {
    process.kill(relayPid, 'SIGTERM');
  } catch {
    return; // 已退
  }
  const deadline = Date.now() + graceMs;
  while (!handle.isExited() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  if (handle.isExited()) return;
  // 先杀真身（pid 文件在中继起跑时落盘——中继死后仍可读）、后杀中继
  const bodyPid = handle.pid();
  if (bodyPid !== null) killProcessGroup(bodyPid);
  killProcessGroup(relayPid);
}
afterEach(async () => {
  for (const handle of relays.splice(0)) {
    await killPtyTree(handle);
  }
});

/** 读 pid 文件（未落盘 / 未就绪 → null） */
function readPidFile(pidFile: string): number | null {
  try {
    const text = readFileSync(pidFile, 'utf8').trim();
    return text === '' ? null : Number(text);
  } catch {
    return null;
  }
}

/** 退出码限时等待（超时抛错带现场输出——防子进程悬死挂测试） */
async function exitWithTimeout(
  exited: Promise<number | null>,
  timeoutMs: number,
  output: () => string,
): Promise<number | null> {
  const timer = new Promise<never>((_, reject) => {
    setTimeout(
      () => reject(new Error(`子进程 ${timeoutMs}ms 未退出——输出尾段：\n${output().slice(-1500)}`)),
      timeoutMs,
    );
  });
  return Promise.race([exited, timer]);
}

/** 通用轮询等待：判词转真或超时抛错（含现场输出） */
async function waitFor(what: string, timeoutMs: number, pred: () => boolean, output: () => string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (pred()) return;
    if (Date.now() > deadline) {
      throw new Error(`等待超时（${what}，${timeoutMs}ms）——当前输出尾段：\n${output().slice(-1500)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** 定睡（起跑就绪后的输入稳定窗——title 首写与输入管线挂接同在 start() 同步段，
 * 但字节经 pty/管道回到测试侧有时差，留窗防「输入先于 raw mode 落进 cooked 态」） */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * pty 中继脚本（python3 标准库 pty——真 TTY 从端挂子进程，字节全量中继）。在 engine-restore 的单向
 * 中继上扩输入通道，并加三道清场保障（2026-12-05 落码冷读二轮）：
 * - **输入通道**：中继 stdin（测试侧管道）→ pty master，测试可向真终端写真输入字节；stdin EOF 后停止
 *   监听该源（测试侧不关管道——EOF 只在异常路径出现，防忙转）。
 * - **真身自成进程组**（`process_group=0`——同会话、异组）：中继以 detached 起跑后自成新会话，真身若
 *   留在中继组内即落「孤儿进程组」（父〔中继〕不在本组，同会话再无亲属）——内核对孤儿进程组成员的
 *   SIGTSTP 一律丢弃，ctrl+z 真挂起腿静默失真（出屏字节照写、进程照跑，字节断言全绿）。父在中继组、
 *   子在真身组、同属一个会话——真身组不是孤儿组，挂起可真停（macOS 实测：ps 态字 T）。
 * - **属主看守**：argv[1] = 属主（测试 worker）pid，测试侧显式传入（自查 `getppid()` 只知道起跑时的
 *   父亲——父在起跑前已退时查到的是 1，永不触发）。属主消失（ctrl+c / worker 被终止——afterEach
 *   不跑）→ 先杀真身进程组、再整组自尽，不留真身 node 孤儿。
 * - **退场兜底**：SIGTERM → 处理器抛 SystemExit（退 143）；stdout 管道断（BrokenPipeError）等异常
 *   照常上抛。两条路都经 `finally` 杀真身进程组；正常收尾不触发兜底（排空循环结束时真身可能仍在退场
 *   途中——Linux 上子进程关 stdio 后 master 读即 EIO，先于真退收尸；杀了会把真退出码折成信号死）——
 *   交 `child.wait` 收尸；退出码路径不变。
 *   SIGTERM 处理器先于起真身安装、`finally` 罩住起真身之后的每一行（起真身到装处理器之间的窗口内
 *   收 SIGTERM 会走缺省处置——中继被杀死、`finally` 不跑、真身成孤儿）。
 * argv：[1] 属主 pid、[2] 真身 pid 落盘路径、其余 = 真身 argv。
 */
const PTY_RELAY_PY = `import os, pty, select, signal, struct, fcntl, termios, subprocess, sys
argv = sys.argv[1:]
owner = int(argv.pop(0))
pid_file = argv.pop(0)
child = None
finished = False  # 须先于 try 定义：处理器先于起真身安装，try 体内任一行前收 SIGTERM 都会进 finally 读它
def kill_child_group():
    # 先按组杀（真身及其派生子孙），再按 pid 补杀本体（真身组形被改坏时按组杀落空——本体仍须清）
    if child is not None and child.poll() is None:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        child.kill()
def die_with_owner():
    # 属主（测试 worker）消失（ctrl+c / worker 被终止——afterEach 不跑）：先杀真身进程组，再整组自尽
    if os.getppid() != owner:
        kill_child_group()
        os.killpg(os.getpgrp(), signal.SIGKILL)
# SIGTERM 处理器须先于起真身安装、finally 须罩住起真身之后的每一行：起真身之后才装的话，二者之间的
# 窗口内收到 SIGTERM 即走缺省处置——中继被杀死、finally 不跑，真身成孤儿（独立实验实证）
signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))
try:
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
    try:
        child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave, close_fds=True, process_group=0)
    except TypeError:
        child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave, close_fds=True, preexec_fn=os.setpgrp)
    os.close(slave)
    with open(pid_file, 'w') as f:
        f.write(str(child.pid))
    out = sys.stdout.buffer
    watch_stdin = True
    while True:
        die_with_owner()
        if child.poll() is not None:
            break
        sources = [master] + ([sys.stdin] if watch_stdin else [])
        try:
            ready, _, _ = select.select(sources, [], [], 0.2)
        except OSError:
            break
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                break
            if not data:
                break  # EOF——从端已全体关闭（Linux 上同形为 EIO：两平台同路在此收尾，不等真身真退）
            out.write(data)
            out.flush()
        if watch_stdin and sys.stdin in ready:
            data = sys.stdin.buffer.read1(65536)
            if data:
                os.write(master, data)
            else:
                watch_stdin = False
    while True:
        try:
            data = os.read(master, 65536)
        except OSError:
            break
        if not data:
            break
        out.write(data)
    die_with_owner()
    finished = True
finally:
    # 可展开的异常退场形（SIGTERM 请退 / 管道断 / SIGINT）才先杀真身进程组——不留孤儿。正常收尾不杀：
    # 排空循环因 master 读 EIO 结束时真身可能仍在退场途中（Linux 上子进程关 stdio 后 master 读即 EIO，
    # 先于真退收尸）——交下方 child.wait 收尸，超时再杀
    if not finished:
        kill_child_group()
# 收尾必须显式收尸：排空循环 break 时 child 可能尚未被 reap（Linux 上 child 关
# stdio 后 master 读即 EIO——relay 先于子进程真退收尸），returncode=None 被
# or-0 折成 0 吞掉真退出码（承 engine-restore CI 实测谱——CI run 34604785581）。
# 未收尸 fail-loud 折非零，不冒充成功。
try:
    child.wait(timeout=30)
except subprocess.TimeoutExpired:
    kill_child_group()
    child.wait()
sys.exit(child.returncode if child.returncode is not None else 1)
`;

/**
 * 起 pty 中继（本文件唯一中继起跑位——结构锁见文末）：中继脚本落盘 →
 * `python3 relay.py <属主 pid> <pid 文件> <真身 argv…>` → detached 起跑并登记清场。
 * 返回句柄（中继进程 / 退出面 / 真身 pid 读位——`killPtyTree` 的入参）加输出面与输入通道。
 * `relayScript` 仅供清场锁注入中继变体（产线位缺省）。
 */
function startPtyRelay(
  scriptDir: string,
  bodyArgv: readonly string[],
  spawnOptions: { readonly env: NodeJS.ProcessEnv; readonly cwd: string },
  relayScript: string = PTY_RELAY_PY,
): PtyRelayHandle & {
  output: () => string;
  send: (bytes: string) => void;
} {
  const relayPath = join(scriptDir, 'pty-relay.py');
  const pidFile = join(scriptDir, 'body.pid');
  writeFileSync(relayPath, relayScript);
  const child = spawn('python3', [relayPath, String(process.pid), pidFile, ...bodyArgv], {
    env: spawnOptions.env,
    cwd: spawnOptions.cwd,
    // detached：中继自成会话与进程组组长（不与测试 worker 同组同会话——worker 的终端信号不波及）；
    // 清场见 killPtyTree（先请后强）与中继的属主看守
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  let exited = false;
  const exitedPromise = new Promise<number | null>((resolve) => {
    child.on('exit', (code) => {
      exited = true;
      resolve(code);
    });
  });
  const handle: PtyRelayHandle = {
    child,
    exited: exitedPromise,
    isExited: () => exited,
    pid: () => readPidFile(pidFile),
  };
  relays.push(handle);
  const chunks: string[] = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => chunks.push(chunk));
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => chunks.push(chunk)); // 中继 / tsx 报错混收——诊断现场
  return {
    ...handle,
    output: () => chunks.join(''),
    // 输入字节经中继 stdin → pty master → 子进程（raw 态下按字面送达）
    send: (bytes: string) => {
      child.stdin.write(bytes);
    },
  };
}

/** python3 + pty 模块可用性探针（缺席即跳过——非 unix / 精简环境不失信） */
let ptyRelayAvailable: boolean | undefined;
function hasPtyRelay(): boolean {
  if (ptyRelayAvailable === undefined) {
    ptyRelayAvailable =
      process.platform !== 'win32' && spawnSync('python3', ['-c', 'import pty'], { stdio: 'ignore' }).status === 0;
  }
  return ptyRelayAvailable;
}

/**
 * 隔离宿主 env（本文件各起跑位同律）——从宿主 env 拷贝后剥三组键：
 * - `BERRY_AGENT_MODEL`：宿主带无 key 的模型覆盖（如 newapi/glm-5.3）会让凭证态按 provider 键族判负
 *   （newapi 键族是 NEWAPI_API_KEY——`ANTHROPIC_API_KEY` fixture 失效）→ 首启引导面板拦屏卡死测试。
 *   注意不能用「键: undefined」补丁形——该形行为无契约且随 Node 版本漂移（旧版折字面量 "undefined"
 *   串透传；Node v24 实测改静默剥键——两形皆不可依赖），delete 形才是唯一确定的真剥除。
 * - 复用器六键（`TMUX` / `TMUX_PANE` / `STY` / `ZELLIJ` / `ZELLIJ_SESSION_NAME` / `ZELLIJ_VERSION`）：
 *   Apple Terminal 探针触发门以「无复用器」为环境位判据——宿主若正在 tmux / screen / zellij 内，
 *   继承进去会令探针永不发起、B10 探针腿各等满 60s 假红（2026-12-05 落码冷读乙路二轮 F4；
 *   键集与 `shouldProbeAppleTerminalOverSsh` 判据表逐键对应）。
 * - `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT`（屏幕模型 B10 逐次覆盖位——07 篇 L322 行尾 2026-12-09
 *   批注「连带」）：宿主 env 残值会压倒 settings / 缺省的屏幕模式消解（CLI `--no-alt-screen` > env >
 *   settings > 缺省），继承进去令各用例的屏幕模式前提失真；用例要设显式经 `extraEnv` 注入。
 */
function isolatedHostEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of [
    'BERRY_AGENT_MODEL',
    'BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT',
    'TMUX',
    'TMUX_PANE',
    'STY',
    'ZELLIJ',
    'ZELLIJ_SESSION_NAME',
    'ZELLIJ_VERSION',
  ]) {
    delete env[key];
  }
  return env;
}

/**
 * 起入口级锁子进程：python3 pty 中继 → tsx 起 bin 入口真身（零参 TUI 形态，
 * 真 TTY stdio + 真输入通道），输出全收。
 *
 * env 隔离三键：
 * - BERRY_AGENT_DATA_DIR → 新临时数据目录（防污染真数据 + 单活跃机锁免撞）；
 * - BERRY_AGENT_LOG_LEVEL=silent（日志不入终端字节流，判据面干净）；
 * - TERM=xterm-256color（色域档裁定确定性——不赌宿主环境 TERM 在场）。
 * 另剥 BERRY_AGENT_MODEL（宿主覆盖透传会让凭证态判负——spawn 点详注）、
 * 显式清空 BERRY_AGENT_DB_PATH（tier-2 残值劫持防御——spawn 点详注）。
 * cwd = 新临时工作区（启动会话锚点不落真目录）。
 *
 * 可选入参（屏幕模型 B10 探针腿——既有调用零参形不变）：
 * - `settings`：数据目录预置 `settings.json`（如全屏转录偏好）；
 * - `extraEnv`：追加 / 覆盖子进程 env（如 `SSH_TTY`——探针触发门的环境位）。
 */
interface SpawnTuiEntryOptions {
  readonly extraEnv?: Readonly<Record<string, string>>;
  readonly settings?: Readonly<Record<string, unknown>>;
}

function spawnTuiEntry(options: SpawnTuiEntryOptions = {}): ReturnType<typeof startPtyRelay> {
  const dataDir = makeTmpDir('tui-pty-data-');
  const wsDir = makeTmpDir('tui-pty-ws-');
  if (options.settings !== undefined) {
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify(options.settings));
  }
  const hostEnv = isolatedHostEnv();
  return startPtyRelay(makeTmpDir('tui-pty-relay-'), [process.execPath, TSX_CLI, MAIN_TS], {
    env: {
      ...hostEnv,
      BERRY_AGENT_DATA_DIR: dataDir,
      // 库文件级覆盖显式清空（tier-2 BERRY_AGENT_DB_PATH 恒赢——persist/paths
      // 三级梯子，空串按未设论）：宿主 env 残值不得劫持子库定位（sigterm/
      // kill-recovery 两 e2e 同防御形——对抗审查补齐）
      BERRY_AGENT_DB_PATH: '',
      BERRY_AGENT_LOG_LEVEL: 'silent',
      // 启动版本检查关断（07 §8.5 第 6 条——pty 真身测试零网络律）
      BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
      // 模型凭证态 env 键 fixture（ob-2——pty 真 TTY 满足键源在场律，空
      // 数据目录无凭证会让启动引导面板拦住主屏卡死本测试）
      ANTHROPIC_API_KEY: 'e2e-ready',
      TERM: 'xterm-256color',
      ...(options.extraEnv ?? {}),
    },
    cwd: wsDir,
  });
}

/** 剥 ANSI（CSI / OSC——判词面只看可见文本；B10 降级告知帧断言用） */
function stripAnsi(out: string): string {
  return out.replace(/\x1b\[[0-9;?>=<]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

/** 终端序列计数（字节级判据） */
const count = (out: string, seq: string): number => out.split(seq).length - 1;

/** 共享断言面：干净退 0 + 复原字节三族（(a)(b)(c) 三面——两退出路同律） */
async function assertCleanExitRestored(
  lock: Pick<ReturnType<typeof spawnTuiEntry>, 'output' | 'exited' | 'send'>,
): Promise<void> {
  const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
  expect(code).toBe(0); // (a) 中继透传真子退出码——0 = TUI 自身干净退场（非 kill/信号形）
  const out = lock.output();
  // (b) 判据前提：主屏确实武装了终端（数的是「出屏」不是「从未进屏」）
  expect(count(out, '\x1b[?2004h')).toBeGreaterThanOrEqual(1); // bracketed paste 开（ENTER_MAIN）
  expect(count(out, '\x1b[?1004h')).toBeGreaterThanOrEqual(1); // 焦点应答开（ENTER_MAIN——notify-osc9 真装配位）
  expect(count(out, '\x1b[?u')).toBeGreaterThanOrEqual(1); // kitty 探测（ENTER_MAIN）
  // (b) 出屏复原字节在场（LEAVE_MAIN 与进屏严格对称反序——单源常量）
  expect(count(out, '\x1b[<u')).toBeGreaterThanOrEqual(1); // kitty 键盘协议弹栈（恢复宿主栈态）
  expect(count(out, '\x1b[?1004l')).toBeGreaterThanOrEqual(1); // 焦点应答关（1004 位对称收口——notify-osc9）
  expect(count(out, '\x1b[?2004l')).toBeGreaterThanOrEqual(1); // 粘贴关
  // (b) DECSTBM 滚动区复位在场（挖掘 26 轮 [7]）：MainScreen applyScrollRegion
  // 反复写 1;{rows-fixedHeight}r 设区——终端侧状态不随进程退出自复位，不复位
  // 则 shell 继承 margins（光标在区外 LF 不滚、长输出覆写屏底；tmux pane 退出
  // 由 tmux 重置幸免，裸终端必现）。复位串归位光标是 DECSTBM 规范行为，随后
  // cup 回屏底保 shell 提示符落位（两写点同笔——复位不孤写）。
  expect(count(out, '\x1b[r')).toBeGreaterThanOrEqual(1);
  // (b) 外显复原：OSC 9;4 进度清零（stop 的 osc.restore 无条件写——终态收口）
  expect(count(out, '\x1b]9;4;0\x07')).toBeGreaterThanOrEqual(1);
  // (c) 主屏 inline 形态恒不碰备屏（1049 零进出——结构性义务非行为巧合）
  expect(count(out, '\x1b[?1049h')).toBe(0);
  expect(count(out, '\x1b[?1049l')).toBe(0);
}

describe('TUI 入口真终端进程级 e2e（E16——bin 入口 → 真 pty → 驱动退出 → 复原字节）', () => {
  it.skipIf(!hasPtyRelay())(
    'ctrl+d 空框退出：起跑就绪后单字节 0x04 → 干净退 0 + 终端态复原（kitty 弹栈/粘贴关/进度清零）',
    async () => {
      const lock = spawnTuiEntry();
      // 起跑就绪门：OSC title 首写（backend.start 段——装配序全过的活证：
      // 非 TTY 卫兵放行 = 真 TTY；组装失败形在此窗内以非零退场，waitFor/exit 路径均 fail-loud）
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300); // 输入稳定窗（raw mode + 输入管线挂接的字节回程时差）
      lock.send('\x04'); // ctrl+d 空框——全局退出键（raw 态单字节按字面送达）
      await assertCleanExitRestored(lock);
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    '/exit 退出词拦截：键入 /exit 回车 → 本地拦截同路优雅退 0 + 终端态复原',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      lock.send('/exit\r'); // 退出词 + 回车——经真 InputDecoder 进编辑器，提交段本地拦截（零参恰命中）
      await assertCleanExitRestored(lock);
    },
    120_000,
  );

  // —— R25 ⑤ / R26（2026-12-02 TUI 对标 Codex 批）两腿真终端键序锁 ——
  // 稳定性说明：判据全走「正向 waitFor」（草稿词在输出流中的出现次数递增——
  // 差分帧只在格变时重写，撤销清格 / 重做回写各产一次新出现），唯一负向判据
  // （首击 ctrl+c 后 800ms 进程未退）取保守窗——退出由键处理同步触发，若误退
  // 必在毫秒级发生；模型调用零涉（两腿都不提交——不起 run、零凭证零网络）。
  // Tab 排队腿不入真终端锁：入队判据需任务运行中——离线无模型调用不可达，
  // 由 tui-backend.test.ts 组合根纵切锁承担。

  it.skipIf(!hasPtyRelay())(
    'R25 ⑤ redo 真字节链：alt+z（ESC z）撤销清格 → alt+shift+z（ESC Z）重做回写（legacy 轨 shift 形可达——大写即 shift）',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      const seen = (): number => count(lock.output(), 'zqxv'); // 草稿词（屏面他处零出现的无意义字串）
      lock.send('zqxv');
      await waitFor('草稿入框', 10_000, () => seen() >= 1, lock.output);
      const typed = seen();
      lock.send('\x1bz'); // alt+z → undo（清格——差分帧不重写空格，出现数不增）
      await sleep(400);
      expect(seen()).toBe(typed); // 撤销不产生新出现（清格帧零 'zqxv' 字节）
      lock.send('\x1bZ'); // alt+shift+z → redo（回写四格——出现数递增）
      await waitFor('重做回写草稿', 10_000, () => seen() > typed, lock.output);
      lock.send('\x03'); // 非空稿 ctrl+c → 清稿（不退）
      await sleep(400);
      lock.send('\x03'); // 空稿闲态 ctrl+c → 直接退出
      await assertCleanExitRestored(lock);
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'R26 ctrl+c 三态真字节链：闲态非空稿首击清稿（不退）→ ↑ 召回 → 再击清稿不退 → 空稿次击直接退出',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      let exited = false;
      void lock.exited.then(() => {
        exited = true;
      });
      const seen = (): number => count(lock.output(), 'wkrt');
      lock.send('wkrt');
      await waitFor('草稿入框', 10_000, () => seen() >= 1, lock.output);
      const typed = seen();
      lock.send('\x03'); // 首击——非空稿：清稿入史、不中断不退出
      await sleep(800);
      expect(exited).toBe(false); // 未退（闲态非空稿首击不退——R26 ⑤）
      lock.send('\x1b[A'); // ↑ 召回——证清稿已入史
      await waitFor('↑ 召回清稿', 10_000, () => seen() > typed, lock.output);
      lock.send('\x03'); // 再击——召回稿非空：清稿不退
      await sleep(800);
      expect(exited).toBe(false);
      lock.send('\x03'); // 空稿闲态——直接退出（R26 ⑥，无二次确认）
      await assertCleanExitRestored(lock);
    },
    120_000,
  );

  // —— Wave 8 R155（2026-12-03 TUI 对标 Codex 批键位契约）：legacy 轨 0x08 ^H 退格真字节链 ——
  // 终端 Backspace 键发 0x08 的形（xterm 缺省 / tmux / screen）经 InputDecoder 落
  // key 'h' + ctrl——修前 ctrl+h 零绑定即丢键（editor.delete-backward 增 ctrl+h 兼修）。
  // 判据走退出路：`/exiq` 打错 → 0x08 删 q → 弹层高亮 /exit → Enter 补全并执行 → 干净退 0
  //（退格丢键则稿留 /exiq → 未识别命令、进程不退 → exitWithTimeout fail-loud）。
  it.skipIf(!hasPtyRelay())(
    'R155 legacy 轨 0x08（^H）→ 退格：/exiq + 0x08 → 补全弹层高亮 /exit → Enter 补全执行 → 干净退 0',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      lock.send('/exiq');
      await sleep(400); // 防抖窗过——补全弹层在场（/exiq 无匹配）
      lock.send('\x08'); // legacy C0 0x08 = ^H → ctrl+h → delete-backward（稿回 /exi）
      await sleep(400); // 弹层刷新：/exi 高亮 /exit
      lock.send('\r'); // Enter = 补全并执行 /exit
      await assertCleanExitRestored(lock);
    },
    120_000,
  );

  // —— 2026-12-13 设置选择器贴底化批（07 篇 L220）：inline 模式五枚设置选择器统一贴底入栈、零 1049、零 3J ——
  it.skipIf(!hasPtyRelay())(
    '贴底设置面板字节锁（inline 真 pty）：/thinking 与 /tui 开合零 1049h / 零 1049l / 零 3J 且干净退出 0',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      const afterStartupAt = lock.output().length;
      lock.send('/thinking\r');
      await waitFor('/thinking 贴底面板呈现', 30_000, () => lock.output().includes('深度思考'), lock.output);
      await sleep(200);
      const closeThinkingAt = lock.output().length;
      lock.send('\x1b'); // Esc 收层返回主输入框（零 1049 / 零 3J）
      await waitFor(
        '/thinking 收层回主输入框',
        30_000,
        () => lock.output().slice(closeThinkingAt).includes('输入消息…'),
        lock.output,
      );
      await sleep(200);
      const tuiOpenAt = lock.output().length;
      lock.send('/tui\r');
      await waitFor(
        '/tui 贴底面板呈现',
        30_000,
        () => lock.output().slice(tuiOpenAt).includes('下次启动的 TUI 模式'),
        lock.output,
      );
      await sleep(200);
      const closeTuiAt = lock.output().length;
      lock.send('q');
      await waitFor(
        '/tui 收层回主输入框',
        30_000,
        () => lock.output().slice(closeTuiAt).includes('输入消息…'),
        lock.output,
      );
      await sleep(200);
      lock.send('\x04'); // ctrl+d 优雅退出
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      // inline 模式下设置选择器开合：全过程零 1049h / 零 1049l，起屏后开合期零 3J 清滚动缓冲
      expect(count(out, '\x1b[?1049h')).toBe(0);
      expect(count(out, '\x1b[?1049l')).toBe(0);
      expect(count(out.slice(afterStartupAt), '\x1b[3J')).toBe(0);
    },
    120_000,
  );
});

/* ==================================================================================================
 * 屏幕模型 B6——owned 腿（tui-screen 设计稿 §7.3 判据二 / §9.5 / §10 B6 验收；07 篇 L194 R02 批注）。
 * 既有 inline 腿（上方 (c) 面「主屏 inline 恒不碰 1049」与四条退出路）原样不动；本段新建 owned
 * 专用 harness（python3 pty 中继 + tsx 起**生成入口脚本**——脚本以 `transcriptMode: 'owned'` 调
 * `runTuiEntry` 真身，与 bin 入口零参 TUI 形只差驱动装配位）：
 * - 进屏字节含 `?1049h` 恰一次、主屏态零 `1002` / `1006`、退出复原严格反序（`LEAVE_COMMON` + `?1049l`）；
 * - full 视图开关鼠标字节对称（`/help` 开 → `?1002h` `?1006h`，q 关 → `?1006l` `?1002l`），
 *   含 full 视图在场时的 ctrl+z / SIGCONT 往返（出屏 LEAVE_MOUSE + 1049l、复起 1049h + ENTER_MOUSE）；
 * - `EDITOR=true` 下 ctrl+g 外编往返（`?1049l` 后 `?1049h`——Engine.suspend 复 priorRaw 交 cooked 终端）；
 * - full 视图在场 ctrl+c 归面板（B6 首轮冷读甲路 B-1——面板收屏不退、主屏输入路回归、`?1006l` `?1002l` 恰一次）；
 * - 退出零残模式 + 干净退 0 + OSC 9;4 进度清零。
 * 零凭证可跑（纯 TUI 起跑不发请求——同 inline 腿注记）。
 * ================================================================================================== */

/**
 * owned 入口脚本（临时目录 .mts——tsx 转译真源码形态）：以 `transcriptMode: 'owned'` 调
 * `runTuiEntry` 真身 + 产线信号 / 崩溃编舞（`attachRuntime` 同 bin 入口）；flags = 零参 TUI 形。
 */
const OWNED_ENTRY_SCRIPT = [
  `const root = process.argv[2];`,
  `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
  `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
  `const code = await runTuiEntry({`,
  `  flags: { noPlugins: false, debug: false },`,
  `  version: 'e2e-owned',`,
  `  transcriptMode: 'owned',`,
  `  onRuntime: attachRuntime,`,
  `});`,
  `process.exit(code);`,
].join('\n');

/** 仓根（owned 入口脚本动态导入真源码的锚） */
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** tsx loader（`node --import` 入口——同进程转译真源码，零 CLI 包装层） */
const TSX_LOADER = fileURLToPath(new URL('../../node_modules/tsx/dist/loader.mjs', import.meta.url));

/**
 * 起 owned 腿子进程：中继 → tsx 起生成入口脚本（runTuiEntry 真身 + owned 驱动装配）。
 * env 隔离同 spawnTuiEntry 三键；extraEnv 供 `EDITOR=true` 等腿级注入。
 */
function spawnTuiEntryOwned(extraEnv: Record<string, string> = {}): ReturnType<typeof startPtyRelay> {
  const dataDir = makeTmpDir('tui-pty-owned-data-');
  const wsDir = makeTmpDir('tui-pty-owned-ws-');
  const scriptDir = makeTmpDir('tui-pty-owned-script-');
  const entryPath = join(scriptDir, 'owned-entry.mts');
  writeFileSync(entryPath, OWNED_ENTRY_SCRIPT);
  const hostEnv = isolatedHostEnv();
  // 以 `node --import tsx` 直起（不用 tsx CLI 包装——CLI 会再 fork 一层子进程跑脚本，SIGCONT 直达位
  // 须是跑 runTuiEntry 的真身进程本身——中继把真身 pid 落盘，经句柄 `pid()` 读取）
  return startPtyRelay(scriptDir, [process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT], {
    env: {
      ...hostEnv,
      BERRY_AGENT_DATA_DIR: dataDir,
      BERRY_AGENT_DB_PATH: '',
      BERRY_AGENT_LOG_LEVEL: 'silent',
      BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
      ANTHROPIC_API_KEY: 'e2e-ready',
      TERM: 'xterm-256color',
      ...extraEnv,
    },
    cwd: wsDir,
  });
}

/** 出屏严格反序（owned：LEAVE_COMMON + ?1049l——与进屏 ?1049h + ENTER_COMMON 对称） */
const OWNED_ENTER_MODES = '\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c';
const OWNED_LEAVE_MODES = '\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?25h\x1b[?1049l';

describe('TUI 入口 owned 腿（B6——全屏转录驱动经真 pty：1049 进出 / 鼠标字节 / 外编与挂起往返）', () => {
  it.skipIf(!hasPtyRelay())(
    'owned 基线：?1049h 进屏恰一次、主屏态零 1002 / 1006、退出复原严格反序、干净退 0',
    async () => {
      const lock = spawnTuiEntryOwned();
      await waitFor(
        'owned TUI 起屏（OSC title 首写）',
        60_000,
        () => count(lock.output(), '\x1b]0;') >= 1,
        lock.output,
      );
      await sleep(300);
      lock.send('/exit\r');
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      expect(count(out, '\x1b[?1049h')).toBe(1); // 1049 进屏恰一次
      expect(out).toContain(OWNED_ENTER_MODES); // 1049 + 公共尾（与 Engine 单源常量同序）
      expect(count(out, '\x1b[?1049l')).toBe(1);
      expect(out).toContain(OWNED_LEAVE_MODES); // 出屏严格对称反序（单次写出）
      expect(count(out, '\x1b[?1002')).toBe(0); // 主屏态零 1002 / 1006（期 1 鼠标抑制）
      expect(count(out, '\x1b[?1006')).toBe(0);
      expect(count(out, '\x1b]9;4;0\x07')).toBeGreaterThanOrEqual(1); // OSC 9;4 进度清零（stop 的 osc.restore）
      expect(out.indexOf(OWNED_LEAVE_MODES)).toBeGreaterThan(out.indexOf(OWNED_ENTER_MODES));
      // 退出零残模式：出屏串之后无光标藏 / 粘贴开等模式位再写
      expect(out.slice(out.lastIndexOf(OWNED_LEAVE_MODES))).not.toContain('\x1b[?25l');
      expect(out.slice(out.lastIndexOf(OWNED_LEAVE_MODES))).not.toContain('\x1b[?2004h');
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'owned 外编往返：EDITOR=true 下 ctrl+g → ?1049l（交 cooked 终端）→ 复起 ?1049h；再 /exit 干净退 0',
    async () => {
      const lock = spawnTuiEntryOwned({ EDITOR: 'true' });
      await waitFor(
        'owned TUI 起屏（OSC title 首写）',
        60_000,
        () => count(lock.output(), '\x1b]0;') >= 1,
        lock.output,
      );
      await sleep(300);
      lock.send('\x07'); // ctrl+g 外编
      await waitFor('外编挂起（1049l）', 15_000, () => count(lock.output(), '\x1b[?1049l') >= 1, lock.output);
      await waitFor('外编复起（1049h 二次）', 15_000, () => count(lock.output(), '\x1b[?1049h') >= 2, lock.output);
      await sleep(300);
      lock.send('/exit\r');
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      expect(count(out, '\x1b[?1049h')).toBe(2); // 起屏 + 复起
      expect(count(out, '\x1b[?1049l')).toBe(2); // 挂起 + 终退
      const firstLeave = out.indexOf('\x1b[?1049l');
      const secondEnter = out.indexOf('\x1b[?1049h', firstLeave);
      expect(secondEnter).toBeGreaterThan(firstLeave); // ?1049l 后 ?1049h
      expect(out).toContain(OWNED_LEAVE_MODES); // 挂起出屏 = 同一出屏串（Engine.suspend 单源）
      expect(count(out, '\x1b[?1002')).toBe(0);
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    'owned full 视图鼠标字节对称 + ctrl+z / SIGCONT 往返：/help 开 → 1002h 1006h；挂起出屏 LEAVE_MOUSE + 1049l 且真身真停驻、复起 1049h + ENTER_MOUSE；q 关 → 1006l 1002l；/exit',
    async () => {
      const lock = spawnTuiEntryOwned();
      await waitFor(
        'owned TUI 起屏（OSC title 首写）',
        60_000,
        () => count(lock.output(), '\x1b]0;') >= 1,
        lock.output,
      );
      await sleep(300);
      lock.send('/help\r');
      await waitFor(
        'full 视图开（鼠标准入 1002h）',
        15_000,
        () => count(lock.output(), '\x1b[?1002h\x1b[?1006h') >= 1,
        lock.output,
      );
      // ctrl+z 真挂起：先 Engine.suspend（LEAVE_MOUSE + 公共头 + 1049l）再自发 SIGTSTP
      lock.send('\x1a');
      await waitFor('挂起出屏（1049l）', 15_000, () => count(lock.output(), '\x1b[?1049l') >= 1, lock.output);
      await waitFor('子进程 pid 落盘', 10_000, () => lock.pid() !== null, lock.output);
      await sleep(500); // 排空 + SIGTSTP 落定窗
      const pid = lock.pid();
      expect(pid).not.toBeNull();
      // 真停驻（2026-12-05 落码冷读二轮 F2 的回归锁）：真身须确实被 SIGTSTP 停住——只看字节序列不够
      // （真身若落孤儿进程组，内核丢弃 SIGTSTP：出屏字节照写、进程照跑，下方字节断言照样全绿）
      await waitFor(
        '真身停驻（ps 态字含 T）',
        10_000,
        () => (processStat(pid!) ?? '').includes('T'),
        () => `真身 pid ${pid} 态字=${processStat(pid ?? 0) ?? '（已不在）'}`,
      );
      const before = lock.output();
      expect(before).toContain('\x1b[?1006l\x1b[?1002l\x1b[<u'); // LEAVE_MOUSE 前置于出屏公共头（按标志对称写出）
      expect(before.indexOf('\x1b[?1006l\x1b[?1002l\x1b[<u')).toBeLessThan(before.indexOf('\x1b[?1049l'));
      process.kill(pid!, 'SIGCONT'); // shell fg 恢复（真信号直达真身）
      await waitFor('复起重进备屏（1049h 二次）', 15_000, () => count(lock.output(), '\x1b[?1049h') >= 2, lock.output);
      await waitFor(
        '复起鼠标重开（ENTER_MOUSE 二次）',
        15_000,
        () => count(lock.output(), '\x1b[?1002h\x1b[?1006h') >= 2,
        lock.output,
      );
      await sleep(500);
      lock.send('q');
      await waitFor(
        'full 视图关（LEAVE_MOUSE 二次）',
        15_000,
        () => count(lock.output(), '\x1b[?1006l\x1b[?1002l') >= 2,
        lock.output,
      );
      await sleep(300);
      lock.send('/exit\r');
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      expect(count(out, '\x1b[?1049h')).toBe(2); // 起屏 + SIGCONT 复起
      expect(count(out, '\x1b[?1049l')).toBe(2); // SIGTSTP 挂起 + 终退
      expect(count(out, '\x1b[?1002h\x1b[?1006h')).toBe(2); // /help 开 + 复起重开
      expect(count(out, '\x1b[?1006l\x1b[?1002l')).toBe(2); // 挂起出屏 + q 关
      // 复起序：1049h + 公共尾 + ENTER_MOUSE（按标志对称合成）
      expect(out).toContain('\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c\x1b[?1002h\x1b[?1006h');
    },
    150_000,
  );

  // B6 首轮冷读甲路 B-1（阻断）真终端腿：owned 下 full 视图在场 ctrl+c 归面板——inline 下副屏输入直达
  // content.handleEvent（面板自处理 ctrl+c 收屏），owned 下输入经 routeEvent、层① 全局键先于层②：
  // 修前 ctrl+c 被 handleInterruptKey ③「模态不处理」直通落成 onQuit——应用退出、面板留在屏上。
  // 判据：ctrl+c 后 LEAVE_MOUSE 在场（面板收屏）∧ 800ms 负向窗进程未退 ∧ 主屏键入落稿（正向）；
  // 其后 ctrl+c ×2（清稿不退 → 空稿直退）干净退 0。模型调用零涉（不起 run）。
  it.skipIf(!hasPtyRelay())(
    'owned full 视图在场 ctrl+c 归面板：/help 开 → ctrl+c 面板收屏（LEAVE_MOUSE）、进程不退、主屏输入路回归 → ctrl+c ×2 干净退 0',
    async () => {
      const lock = spawnTuiEntryOwned();
      await waitFor(
        'owned TUI 起屏（OSC title 首写）',
        60_000,
        () => count(lock.output(), '\x1b]0;') >= 1,
        lock.output,
      );
      await sleep(300);
      lock.send('/help\r');
      await waitFor(
        'full 视图开（鼠标准入 1002h）',
        15_000,
        () => count(lock.output(), '\x1b[?1002h\x1b[?1006h') >= 1,
        lock.output,
      );
      let exited = false;
      void lock.exited.then(() => {
        exited = true;
      });
      await sleep(300); // 面板过渡稳窗（ctrl+c 永不入 R94 守卫）
      lock.send('\x03'); // ctrl+c——面板自处理收屏（R157「收屏不打断」）
      await waitFor(
        'full 视图关（LEAVE_MOUSE）',
        15_000,
        () => count(lock.output(), '\x1b[?1006l\x1b[?1002l') >= 1,
        lock.output,
      );
      await sleep(800);
      expect(exited).toBe(false); // 修前红：ctrl+c 直落 onQuit——应用退出（面板留在屏上）
      // 主屏输入路回归：键入落稿（正向判据——退出的进程不会再回显草稿）
      const seen = (): number => count(lock.output(), 'zqxv');
      lock.send('zqxv');
      await waitFor('草稿入框', 10_000, () => seen() >= 1, lock.output);
      lock.send('\x03'); // 非空稿 ctrl+c → 清稿（不退——R26 ⑤）
      await sleep(400);
      expect(exited).toBe(false);
      lock.send('\x03'); // 空稿闲态 ctrl+c → 直接退出（R26 ⑥）
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      expect(count(out, '\x1b[?1049h')).toBe(1); // 起屏一次（无往返）
      expect(count(out, '\x1b[?1049l')).toBe(1); // 终退一次
      expect(count(out, '\x1b[?1002h\x1b[?1006h')).toBe(1); // 仅 /help 开层
      expect(count(out, '\x1b[?1006l\x1b[?1002l')).toBe(1); // 仅面板收屏（终退出屏不重写——标志已翻）
      expect(out).toContain(OWNED_LEAVE_MODES); // 终退出屏严格反序
      expect(count(out, '\x1b]9;4;0\x07')).toBeGreaterThanOrEqual(1); // OSC 9;4 进度清零
    },
    150_000,
  );
});

describe('Wave 3b R91 退出序两件真终端腿（07 §4.1 L252——两会话在飞退出确认 + 关闭期反馈）', () => {
  // Wave 3b R91 真终端腿：两会话（A 聚焦空稿、B 驱动在飞，使用纯内存悬停桩 provider，
  // 零网络零真凭证）→ ctrl+d → 确认帧「退出并停止 1 个运行中任务？」可见且进程不退 →
  // esc → 仍在屏（键入 zqxv 落稿）→ 清稿后 ctrl+d → ↓ + Enter 选「停止任务并退出」→
  // 见「正在关闭…」并干净退 0 + 终端态复原。
  it.skipIf(!hasPtyRelay())(
    'Wave 3b R91 两会话在飞真终端：ctrl+d → 确认帧可见 → esc → 仍在屏 → 确认退出 0',
    async () => {
      const dataDir = makeTmpDir('tui-pty-r91-data-');
      const wsDir = makeTmpDir('tui-pty-r91-ws-');
      const scriptDir = makeTmpDir('tui-pty-r91-script-');
      const entryPath = join(scriptDir, 'r91-entry.mts');
      const script = [
        `const root = process.argv[2];`,
        `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
        `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
        `const { fauxProvider } = await import(root + '/src/llm/index.ts');`,
        `const faux = fauxProvider({ provider: 'faux-pty', models: [{ id: 'm1' }] });`,
        `faux.setResponses([async (_c, opts) => {`,
        `  await new Promise((resolve) => {`,
        `    if (opts?.signal?.aborted) { resolve(); return; }`,
        `    opts?.signal?.addEventListener('abort', () => resolve(), { once: true });`,
        `  });`,
        `  return { role: 'assistant', content: [{ type: 'text', text: 'ok' }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }, stopReason: 'stop', timestamp: 1 };`,
        `}]);`,
        `const code = await runTuiEntry({`,
        `  flags: { noPlugins: false, debug: false },`,
        `  version: 'e2e-r91',`,
        `  providers: [faux.provider],`,
        `  model: 'faux-pty/m1',`,
        `  onRuntime: attachRuntime,`,
        `  onStack: (stack) => {`,
        `    setTimeout(() => {`,
        `      const b = stack.manager.create({ workspaceRoot: stack.workspaceAnchor(), origin: 'conversation', title: '后台任务' });`,
        `      void stack.driverOf(b.sessionId)?.submit('hold');`,
        `    }, 150);`,
        `  },`,
        `});`,
        `process.exit(code);`,
      ].join('\n');
      writeFileSync(entryPath, script);
      const hostEnv = isolatedHostEnv();
      const lock = startPtyRelay(scriptDir, [process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT], {
        env: {
          ...hostEnv,
          BERRY_AGENT_DATA_DIR: dataDir,
          BERRY_AGENT_DB_PATH: '',
          BERRY_AGENT_LOG_LEVEL: 'silent',
          BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
          FAUX_PTY_API_KEY: 'e2e-ready',
          TERM: 'xterm-256color',
        },
        cwd: wsDir,
      });
      const { exited: exitedPromise, send } = lock;
      let exited = false;
      void exitedPromise.then(() => {
        exited = true;
      });
      const getOut = lock.output;

      // 起屏就绪 + B 会话 run 已起跑（OSC 9;4;3 进度忙态即活证）
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(getOut(), '\x1b]0;') >= 1, getOut);
      await waitFor('后台会话 B 进忙态（OSC 9;4;3）', 30_000, () => count(getOut(), '\x1b]9;4;3') >= 1, getOut);
      await sleep(300);

      // ctrl+d → 弹确认帧且不退出
      send('\x04');
      await waitFor('确认帧可见', 15_000, () => getOut().includes('退出并停止 1 个运行中任务？'), getOut);
      await sleep(600);
      expect(exited).toBe(false); // 修前红：直退

      // Esc → 面板收、仍在屏（输入 zqxv 回显落稿即正向证据）
      send('\x1b');
      await sleep(300);
      expect(exited).toBe(false);
      const beforeDraft = count(getOut(), 'zqxv');
      send('zqxv');
      await waitFor('Esc 后仍在屏（草稿落框）', 10_000, () => count(getOut(), 'zqxv') > beforeDraft, getOut);

      // 清稿后再次 ctrl+d → ↓ + Enter 选「停止任务并退出」→ 见「正在关闭…」并干净退 0
      send('\x03');
      await sleep(250);
      await sleep(900); // 越过 R94 守卫窗
      send('\x04');
      await waitFor('二次确认帧可见', 15_000, () => count(getOut(), '退出并停止 1 个运行中任务？') >= 2, getOut);
      await sleep(200);
      send('\x1b[B'); // ↓ → 停止任务并退出
      await sleep(150);
      send('\r');
      await assertCleanExitRestored({ output: getOut, exited: exitedPromise, send });
      expect(getOut()).toContain('正在关闭…');
    },
    150_000,
  );
});

describe('TUI 入口 Apple Terminal over SSH 探针腿（屏幕模型 B10——真 pty 上的启动期设备属性探针）', () => {
  // B10 探针腿（设计稿 §7.4 运行时降级行 v0.1.6 追注；07 篇 L194 R02 口径补注）：
  // 主入口真身（`src/host/main.ts` 经 tsx 起跑——同文件既有基建）+ 真 pty + `settings.json` 偏好全屏 +
  // `SSH_TTY` 在场（探针触发门）
  // → 启动期向终端写 DA1 + DA2 查询 → 测试侧充当终端回传设备属性 → 断言三面：
  // (a) Apple Terminal 签名 → 降级 inline（零 1049 进出）+ 降级告知帧在场 + 干净退 0；
  // (b) 他牌终端签名 → 保持 owned（?1049h 恰一次）且无降级告知；
  // (c) 探针窗内键入不丢——回传签名的同时键入 `hello`，起屏后屏上可见（回放给主输入路）；
  // (d) 分次回传 DA1 / DA2 零内核回显、(e) 持有期字节不丢——两条确定性锁见本段中（生成脚本直调
  //     探针真身与回放适配器，时序量由脚本自控）；
  // (f) 探针路硬退复原：进屏后未捕获异常硬退（崩溃编舞 exit(1)——不经 closer）→ 出屏复原序列在场
  //     （回放适配器保持真终端身份——引擎与驱动的四处 instanceof 守卫可武装；通用包装器下探针路用户
  //     硬退后终端留在备屏与模式态）。
  // pty 从端不是终端模拟器、不应答设备属性查询——回传由测试侧经中继写入；探针两段截止
  // （快 250ms / 慢 1000ms）容纳中继与轮询时差，回传落在慢窗内照常判真。
  /** 探针查询串（DA1 + DA2——`drivers/transcript-mode.ts` `TERMINAL_IDENTITY_QUERY` 同序） */
  const PROBE_QUERY = '\x1b[c\x1b[>c';
  /** Apple Terminal 设备属性签名（DA1 `1;2` + DA2 `1;95;0`） */
  const APPLE_SIGNATURE = '\x1b[?1;2c\x1b[>1;95;0c';
  /** 偏好全屏 + 经 SSH 连入的启动形 */
  const spawnSshFullscreen = (): ReturnType<typeof spawnTuiEntry> =>
    spawnTuiEntry({ settings: { fullscreenTranscript: true }, extraEnv: { SSH_TTY: '/dev/pts/0' } });

  it.skipIf(!hasPtyRelay())(
    '宿主在复用器内（env 带 TMUX / STY / ZELLIJ 六键）且带模型覆盖残值不影响探针腿——起跑 env 剥复用器键与 BERRY_AGENT_MODEL 后探针照发、照常降级、干净退场',
    async () => {
      // 落码冷读乙路二轮 F4：触发门以「无复用器」为环境位判据——宿主 env 的复用器键若继承进子进程，
      // 探针永不发起、各探针腿等满 60s 假红（在 tmux 里跑四门禁必红）。本腿令测试 worker 自带六键再起跑。
      const injected: Readonly<Record<string, string>> = {
        TMUX: '/tmp/tmux-501/default,1234,0',
        TMUX_PANE: '%1',
        STY: '1234.pts-0.host',
        ZELLIJ: '0',
        ZELLIJ_SESSION_NAME: 'e2e',
        ZELLIJ_VERSION: '0.39.0',
        // 模型覆盖残值（无对应 key 的 provider 族——不剥即凭证态判负、首启引导面板拦屏；落码冷读乙路三轮 S3）
        BERRY_AGENT_MODEL: 'newapi/glm-5.3',
      };
      const saved = new Map<string, string | undefined>();
      for (const [key, value] of Object.entries(injected)) {
        saved.set(key, process.env[key]);
        process.env[key] = value;
      }
      try {
        const lock = spawnSshFullscreen();
        await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
        lock.send(APPLE_SIGNATURE);
        await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
        await waitFor('降级告知帧', 15_000, () => stripAnsi(lock.output()).includes('Apple Terminal'), lock.output);
        await sleep(300);
        lock.send('\x04');
        await assertCleanExitRestored(lock);
        expect(count(lock.output(), PROBE_QUERY)).toBe(1);
      } finally {
        for (const [key, value] of saved) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'B10 降级：Apple Terminal 签名回传 → 不进 1049 备屏 + 降级告知帧在场 + ctrl+d 干净退 0',
    async () => {
      const lock = spawnSshFullscreen();
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      // 探针先于进屏：查询写出此刻驱动尚未选定（零 1049、零 ENTER_MAIN 粘贴开）
      expect(count(lock.output(), '\x1b[?1049h')).toBe(0);
      expect(count(lock.output(), '\x1b[?2004h')).toBe(0);
      lock.send(APPLE_SIGNATURE);
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await waitFor('降级告知帧', 15_000, () => stripAnsi(lock.output()).includes('Apple Terminal'), lock.output);
      await sleep(300);
      lock.send('\x04');
      await assertCleanExitRestored(lock); // 含 (c) 面：主屏 inline 恒不碰 1049
      expect(count(lock.output(), PROBE_QUERY)).toBe(1); // 探针只发一次（不随进屏重发）
      // 签名在 raw 窗内被吃掉——无内核 ECHOCTL 回显形（回显形是 `^[` 两个字符，真 ESC 是 0x1b 字节）
      expect(lock.output()).not.toContain('^[[?1;2c');
      expect(lock.output()).not.toContain('^[[>1;95;0c');
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'B10 不误降级：他牌终端签名回传 → 保持 owned（?1049h 恰一次、出屏串在进屏串之后）且无降级告知 → /exit 干净退 0',
    async () => {
      const lock = spawnSshFullscreen();
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      lock.send('\x1b[?62;22c\x1b[>1;10;0c'); // Ghostty 形签名（codex 用例表「62;22… / 1;10;0」）
      await waitFor(
        'owned TUI 起屏（OSC title 首写）',
        60_000,
        () => count(lock.output(), '\x1b]0;') >= 1,
        lock.output,
      );
      await sleep(300);
      lock.send('/exit\r');
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      expect(count(out, '\x1b[?1049h')).toBe(1); // 1049 进屏恰一次
      expect(out).toContain(OWNED_ENTER_MODES);
      expect(count(out, '\x1b[?1049l')).toBe(1);
      expect(out).toContain(OWNED_LEAVE_MODES);
      expect(stripAnsi(out)).not.toContain('Apple Terminal');
      expect(count(out, PROBE_QUERY)).toBe(1);
      expect(out.indexOf(OWNED_LEAVE_MODES)).toBeGreaterThan(out.indexOf(OWNED_ENTER_MODES)); // 出屏在进屏之后
      expect(out).not.toContain('^[[?62;22c'); // 签名无内核回显
      expect(out).not.toContain('^[[>1;10;0c');
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'B10 启动期键入不丢：回传 Apple Terminal 签名的同时键入 hello → 起屏后屏上可见 hello（探针窗内字节回放给主输入路）',
    async () => {
      const lock = spawnSshFullscreen();
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      lock.send(`${APPLE_SIGNATURE}hello`); // 应答与键入同拍到达——应答剔除、键入回放
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await waitFor('探针窗内键入回放入稿', 15_000, () => stripAnsi(lock.output()).includes('hello'), lock.output);
      await sleep(300);
      lock.send('\x7f'.repeat(5)); // 清稿（非空稿 ctrl+d 是删字——先退格清空）
      await sleep(300);
      lock.send('\x04');
      await assertCleanExitRestored(lock);
      expect(lock.output()).not.toContain('^[[?1;2c'); // 签名无内核回显（hello 回放是编辑器入稿，不是回显）
      expect(lock.output()).not.toContain('^[[>1;95;0c');
    },
    120_000,
  );

  // —— 确定性腿（生成脚本——真 TTY 进程内直调探针真身与回放适配器；时序量由脚本与测试侧自己控）——
  // 真启动路里「探针结束到 backend.start()」的 cooked 窗很短且长短不控（本机 tsx 源码形实测回传到进屏
  // 8–18ms，随装配耗时与机器负载变），下面两条锁依赖的时序（探针后的 cooked 窗、后端订阅前的装配间隙）
  // 在真启动路里无法确定性构造，故以生成脚本直调。

  /** 生成脚本公共前缀：真 TTY 进程内起 ProcessTerminalIO 与探针真身 */
  const PROBE_SCRIPT_PRELUDE: readonly string[] = [
    `const root = process.argv[2];`,
    `const { ProcessTerminalIO } = await import(root + '/src/channels/engine/index.js');`,
    `const { probeAppleTerminalOverSsh, withReplayedInput } = await import(root + '/src/channels/tui/drivers/transcript-mode.ts');`,
    `const io = new ProcessTerminalIO();`,
    `const say = (m) => process.stdout.write('\\nPROBE:' + m + '\\n');`,
  ];

  /** 起生成脚本（python3 pty 中继 + `node --import tsx`）：返回输出面、退出面、输入通道与真身 pid 读位 */
  function spawnProbeScript(
    lines: readonly string[],
    options: { readonly env?: Readonly<Record<string, string>>; readonly args?: readonly string[] } = {},
  ): ReturnType<typeof startPtyRelay> {
    const scriptDir = makeTmpDir('tui-pty-probe-script-');
    const entryPath = join(scriptDir, 'probe-entry.mts');
    writeFileSync(entryPath, lines.join('\n'));
    return startPtyRelay(
      scriptDir,
      [process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT, ...(options.args ?? [])],
      {
        env: { ...isolatedHostEnv(), TERM: 'xterm-256color', ...(options.env ?? {}) },
        cwd: scriptDir,
      },
    );
  }

  // (d) 分次回传零回显（成对结算律——07 篇 L210 进屏序律对端）：DA1 与 DA2 相隔 40ms 分两次写入。
  // 若探针见 DA1 即判否并复原 cooked，其后到达的 DA2 会被内核 ECHOCTL 回显成 `^[[>…c` 一行上屏
  // （2026-09-20 回显泄漏批同一病灶）；成对应答到齐才结算，尾随应答仍落在 raw 窗内被吃掉。
  it.skipIf(!hasPtyRelay())(
    'B10 分次回传零回显（真 pty）：DA1 与 DA2 相隔到达——探针成对结算后才复原 raw，屏上无内核回显',
    async () => {
      const lock = spawnProbeScript([
        ...PROBE_SCRIPT_PRELUDE,
        // 截止放大（缺省 250ms / 1000ms——满载机上「DA1→40ms→DA2」加轮询时差会贴快截止）：被测性质是
        // 「成对到齐才结算 → 零回显」，与截止长短无关
        `const outcome = await probeAppleTerminalOverSsh(io, { fastTimeoutMs: 5000, slowTimeoutMs: 9000 });`,
        `say('verdict=' + outcome.appleTerminal + ' replay=' + JSON.stringify(outcome.replay) + ' raw=' + io.isRaw());`,
        `await new Promise((resolve) => setTimeout(resolve, 400)); // 结算后终端为 cooked——尾随应答若在此到达即被内核回显`,
        `say('done');`,
        `process.exit(0);`,
      ]);
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      lock.send('\x1b[?62;22c'); // DA1 先到
      await sleep(40);
      lock.send('\x1b[>1;10;0c'); // DA2 后到——成对结算
      await waitFor('探针脚本收场', 15_000, () => lock.output().includes('PROBE:done'), lock.output);
      const out = lock.output();
      expect(out).toContain('PROBE:verdict=false replay="" raw=false'); // 成对到场即判否；raw 已复原
      // 自探针查询起不得出现内核 ECHOCTL 回显形 `^[[>`（真 ESC 是 0x1b 字节——回显形是 `^[` 两个字符）
      expect(out.slice(out.indexOf(PROBE_QUERY))).not.toContain('^[[>');
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
    },
    120_000,
  );

  // (e) 持有期不丢：探针期 stdin 已进入 flowing 态，探针撤监听后到达的字节若无监听接会被直接丢弃；
  // 回放适配器构造即挂持有监听，持有期字节并入待回放。间隙期与真启动路同为 cooked 态（探针已复原
  // raw），用 `^D`（非空半行的 VEOF）令字节立即送达——不用回车（回车会提交稿件）。
  it.skipIf(!hasPtyRelay())(
    'B10 持有期不丢（真 pty）：探针结束到后端订阅之间送达的字节并入回放、不因无监听被丢弃',
    async () => {
      const lock = spawnProbeScript([
        ...PROBE_SCRIPT_PRELUDE,
        `const outcome = await probeAppleTerminalOverSsh(io);`,
        `say('verdict=' + outcome.appleTerminal + ' replay=' + JSON.stringify(outcome.replay) + ' raw=' + io.isRaw());`,
        `const backendIo = withReplayedInput(io, outcome.replay);`,
        `await new Promise((resolve) => setTimeout(resolve, 2000)); // 装配间隙（后端尚未订阅——放大到 2s 留满载机裕度）`,
        `const got = [];`,
        `backendIo.onInput((chunk) => { got.push(chunk); });`,
        `await new Promise((resolve) => setTimeout(resolve, 800));`,
        `say('done got=' + JSON.stringify(got));`,
        `process.exit(0);`,
      ]);
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      lock.send(`${APPLE_SIGNATURE}win`); // 窗内键入（raw 态）
      await waitFor('探针结束（verdict 行）', 15_000, () => lock.output().includes('PROBE:verdict='), lock.output);
      expect(lock.output()).toContain('PROBE:verdict=true replay="win" raw=false'); // 判真 + 窗内键入带回 + raw 已复原
      lock.send('gap\x04'); // 间隙期（cooked）：VEOF 令半行立即送达——无持有监听即被丢弃
      await waitFor('探针脚本收场', 15_000, () => lock.output().includes('PROBE:done'), lock.output);
      const doneLine = lock.output().slice(lock.output().lastIndexOf('PROBE:done'));
      expect(doneLine).toContain('got=["wingap"]'); // 窗内 + 持有期字节原序一并到账
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
    },
    120_000,
  );

  // (f) 探针路硬退复原（落码冷读甲路 S1 的回归锁）：探针跑过之后交给后端的是输入回放适配器——
  // 引擎与两枚驱动的硬退复原钩以 `instanceof ProcessTerminalIO` 判真终端，适配器若不保持该身份，
  // 四处守卫一律早退、process exit 兜底永不武装：崩溃与硬退后终端留在备屏与模式态。本腿以
  // 「进屏后抛未捕获异常」实证（崩溃编舞 exit(1)——不经 closer 的硬退，07 篇 L210 执法位）；
  // 时机随进屏首写走（不随启动耗时漂移）。探针路两模式各一形。
  // 入口 = 生成脚本经真 TTY 调 runTuiEntry 真身（options.io 未注入——产线探针路）+ 产线崩溃编舞。
  it.skipIf(!hasPtyRelay())(
    'B10 探针路硬退复原：进屏后未捕获异常硬退 → 出屏复原序列在场（回放适配器保持真终端身份）',
    async () => {
      const dataDir = makeTmpDir('tui-pty-probe-hardexit-data-');
      writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ fullscreenTranscript: true }));
      const hostEnv = isolatedHostEnv();
      // 触发序列：owned 形 = `?1049h`（备屏进屏）；inline 形 = `?2004h`（主屏进屏 ENTER_MAIN）
      const TRIGGER = '\x1b[?2004h';
      const lock = spawnProbeScript(
        [
          `const root = process.argv[2];`,
          `const trigger = process.argv[3];`,
          `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
          `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
          `// 进屏首写后 800ms 抛未捕获异常——崩溃编舞 exit(1)；包 stdout 写位只为取进屏时机`,
          `const origWrite = process.stdout.write.bind(process.stdout);`,
          `let armed = false;`,
          `process.stdout.write = ((chunk, ...rest) => {`,
          `  const written = origWrite(chunk, ...rest);`,
          `  if (!armed && typeof chunk === 'string' && chunk.includes(trigger)) {`,
          `    armed = true;`,
          `    setTimeout(() => { throw new Error('e2e-b10-crash'); }, 800);`,
          `  }`,
          `  return written;`,
          `})`,
          `const code = await runTuiEntry({ flags: { noPlugins: false, debug: false }, version: 'e2e-b10-crash', onRuntime: attachRuntime });`,
          `process.exit(code);`,
        ],
        {
          args: [TRIGGER],
          env: {
            ...hostEnv,
            BERRY_AGENT_DATA_DIR: dataDir,
            BERRY_AGENT_DB_PATH: '',
            BERRY_AGENT_LOG_LEVEL: 'silent',
            BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
            ANTHROPIC_API_KEY: 'e2e-ready', // 模型凭证态夹具（防引导面板拦屏——纯起跑不发请求）
            SSH_TTY: '/dev/pts/0',
          },
        },
      );
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      // inline 形：Apple Terminal 签名 → 降级 inline（适配器同样已包——InlineDriver 两处守卫同判）
      lock.send(APPLE_SIGNATURE);
      await waitFor('主屏起屏（?2004h）', 60_000, () => count(lock.output(), TRIGGER) >= 1, lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(1); // 崩溃编舞退 1（不经 closer）
      const out = lock.output();
      // 硬退复原钩写出的出屏序列在场（通用包装器下四处守卫早退——退后零出屏字节）
      const enteredAt = out.lastIndexOf(TRIGGER);
      expect(out.indexOf('\x1b[?2004l', enteredAt)).toBeGreaterThan(enteredAt); // 粘贴关
      expect(out.indexOf('\x1b[?1004l', enteredAt)).toBeGreaterThan(enteredAt); // 焦点应答关
      expect(out.indexOf('\x1b[<u', enteredAt)).toBeGreaterThan(enteredAt); // kitty 键盘协议弹栈
    },
    120_000,
  );

  it.skipIf(!hasPtyRelay())(
    'B10 探针路硬退复原（owned 形）：他牌签名保持 owned，进屏后未捕获异常硬退 → 备屏出屏复原在场',
    async () => {
      const dataDir = makeTmpDir('tui-pty-probe-hardexit-owned-data-');
      writeFileSync(join(dataDir, 'settings.json'), JSON.stringify({ fullscreenTranscript: true }));
      const hostEnv = isolatedHostEnv();
      const TRIGGER = '\x1b[?1049h';
      const lock = spawnProbeScript(
        [
          `const root = process.argv[2];`,
          `const trigger = process.argv[3];`,
          `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
          `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
          `const origWrite = process.stdout.write.bind(process.stdout);`,
          `let armed = false;`,
          `process.stdout.write = ((chunk, ...rest) => {`,
          `  const written = origWrite(chunk, ...rest);`,
          `  if (!armed && typeof chunk === 'string' && chunk.includes(trigger)) {`,
          `    armed = true;`,
          `    setTimeout(() => { throw new Error('e2e-b10-crash'); }, 800);`,
          `  }`,
          `  return written;`,
          `})`,
          `const code = await runTuiEntry({ flags: { noPlugins: false, debug: false }, version: 'e2e-b10-crash', onRuntime: attachRuntime });`,
          `process.exit(code);`,
        ],
        {
          args: [TRIGGER],
          env: {
            ...hostEnv,
            BERRY_AGENT_DATA_DIR: dataDir,
            BERRY_AGENT_DB_PATH: '',
            BERRY_AGENT_LOG_LEVEL: 'silent',
            BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
            ANTHROPIC_API_KEY: 'e2e-ready',
            SSH_TTY: '/dev/pts/0',
          },
        },
      );
      await waitFor('设备属性探针查询写出', 60_000, () => count(lock.output(), PROBE_QUERY) >= 1, lock.output);
      lock.send('\x1b[?62;22c\x1b[>1;10;0c'); // 他牌终端签名 → 保持 owned（探针路——适配器已包）
      await waitFor('owned 起屏（?1049h）', 60_000, () => count(lock.output(), TRIGGER) >= 1, lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(1);
      const out = lock.output();
      const enteredAt = out.lastIndexOf(TRIGGER);
      expect(out.indexOf('\x1b[?1049l', enteredAt)).toBeGreaterThan(enteredAt); // 备屏出屏
      expect(out.indexOf('\x1b[<u', enteredAt)).toBeGreaterThan(enteredAt); // kitty 键盘协议弹栈
      expect(out.indexOf('\x1b[?2004l', enteredAt)).toBeGreaterThan(enteredAt); // 粘贴关
    },
    120_000,
  );
});

/** `ps` 可用性探针（进程残留 / 进程态两类判据的前提——缺席即跳过该腿，不空转） */
let psAvailable: boolean | undefined;
function hasPs(): boolean {
  if (psAvailable === undefined) {
    psAvailable =
      spawnSync('ps', ['-o', 'pid=', '-p', String(process.pid)], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).status === 0;
  }
  return psAvailable;
}

/** 进程态字（`ps -o stat=`——`T` = 停驻；进程已不在返空串） */
function processStat(pid: number): string | null {
  const listed = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  return listed.status === 0 ? (listed.stdout ?? '').trim() : null;
}

/** 命令行含 `dir` 的进程（ps 行——测试基建自检用：按唯一临时目录路径数残留进程） */
function processesMentioning(dir: string): string[] {
  const listed = spawnSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' });
  // 判据不可得即 fail-loud——不得把「ps 没跑成」读成「零残留」（2026-12-05 落码冷读二轮 N12）
  if (listed.error !== undefined || listed.status !== 0) {
    throw new Error(`ps 不可用（${listed.error?.message ?? `exit ${listed.status}`}）——进程残留判据不可得`);
  }
  return (listed.stdout ?? '').split('\n').filter((line) => line.includes(dir));
}

/** 兜底清扫：命令行含 `dir` 的进程逐个 SIGKILL（测试自身失败路径的孤儿清场——幂等） */
function sweepProcessesMentioning(dir: string): void {
  for (const line of processesMentioning(dir)) {
    const pid = Number(line.trim().split(/\s+/)[0]);
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // 已退
      }
    }
  }
}

describe('pty 中继清场（测试基建——属主看守、先请后强清树、真身自成进程组）', () => {
  // 三道保障各一锁 + 一枚结构锁（2026-12-05 落码冷读二轮）：
  // ① 属主看守——属主（起中继的测试 worker）消失后中继连同真身整组自尽（worker 被 ctrl+c / 被终止时
  //    afterEach 不跑）；属主在时不得误触发（属主 pid 传错即红）；属主在起跑前已退同样察觉（显式
  //    属主 pid 对照自查 getppid 形——后者查到的已是 1，永不触发）；
  // ② 清场助手先请后强——SIGTERM 请中继自退（finally 杀真身进程组，退 143）；请不动（卡死形）
  //    则宽限后两组各杀；
  // ③ 真身自成进程组——ctrl+z 真挂起腿的「真停驻」断言在 owned 腿内（孤儿进程组下内核丢弃 SIGTSTP）。
  /** 中继串内的 SIGTERM 处理器句（各清场锁造中继变体的替换锚） */
  const RELAY_TERM_HANDLER = 'signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))';
  /**
   * 长驻真身脚本（各清场锁共用）：无视 SIGHUP——中继是会话首进程，它退场时内核可能向新成孤儿的进程组
   * 成员补发 SIGHUP（平台相关：macOS 无条件发、Linux 仅组内有停驻成员时发）。长驻体若吃这一刀，
   * 「清场自己的杀」是否生效就看不出来——令其只被清场的 kills 终止，锁才与平台无关。
   */
  const LINGER_MJS = 'process.on("SIGHUP", () => {});\nsetInterval(() => {}, 1000);\n';
  it.skipIf(!hasPtyRelay() || !hasPs())(
    '属主看守：属主在时中继与真身常驻；属主退出后 5 秒内连同真身整组退出',
    async () => {
      const scriptDir = makeTmpDir('tui-pty-orphan-');
      const relayPath = join(scriptDir, 'pty-relay.py');
      const linger = join(scriptDir, 'linger.mjs'); // 长驻真身（命令行含本目录唯一路径）
      const relayPidFile = join(scriptDir, 'relay.pid');
      const bodyPidFile = join(scriptDir, 'body.pid');
      writeFileSync(relayPath, PTY_RELAY_PY);
      writeFileSync(linger, LINGER_MJS);
      // 一次性属主：与 startPtyRelay 同形以 detached 起中继（属主 pid 显式传入），4 秒后自退——模拟测试 worker 消失。
      // 路径经 env 传入、不内嵌进 `-e` 脚本——属主的命令行不得含本目录路径，否则下方「在册 ≥ 2」把属主也算进去
      const quitter = [
        `const { spawn } = require('node:child_process');`,
        `const fs = require('node:fs');`,
        `const env = process.env;`,
        `const relayArgs = [String(process.pid), env.ORPHAN_BODY_PID_FILE, process.execPath, env.ORPHAN_LINGER];`,
        `const child = spawn('python3', [env.ORPHAN_RELAY_PATH, ...relayArgs], { detached: true, stdio: 'ignore' });`,
        `fs.writeFileSync(env.ORPHAN_RELAY_PID_FILE, String(child.pid));`,
        `setTimeout(() => process.exit(0), 4000);`,
      ].join('\n');
      const parent = spawn(process.execPath, ['-e', quitter], {
        stdio: 'ignore',
        env: {
          ...process.env,
          ORPHAN_RELAY_PATH: relayPath,
          ORPHAN_BODY_PID_FILE: bodyPidFile,
          ORPHAN_RELAY_PID_FILE: relayPidFile,
          ORPHAN_LINGER: linger,
        },
      });
      let ownerGone = false;
      const parentExit = new Promise<number | null>((resolve) =>
        parent.on('exit', (code) => {
          ownerGone = true;
          resolve(code);
        }),
      );
      const listing = (): string => `在册进程：\n${processesMentioning(scriptDir).join('\n')}`;
      try {
        // 属主在时：中继与真身常驻——看守不得误触发（属主 pid 取错〔如恒 0、或自查已过继的父 pid〕即红）。
        // 存活取两瞬（起跑后即刻 + 1.5s 后、属主退出前）——「延后一轮才误触发」的看守形也红
        await waitFor(
          '中继与真身起跑且常驻',
          30_000,
          () => processesMentioning(scriptDir).length >= 2 && readPidFile(bodyPidFile) !== null,
          listing,
        );
        await sleep(1500);
        if (!ownerGone) {
          expect(
            processesMentioning(scriptDir).length,
            `属主仍在而中继 / 真身已不在：\n${listing()}`,
          ).toBeGreaterThanOrEqual(2);
        }
        expect(await exitWithTimeout(parentExit, 30_000, () => '')).toBe(0);
        // 中继被过继给 PPID 1——应在下一轮循环（≤0.2s）察觉并先杀真身组、再整组自尽
        await waitFor('中继与其真身整组退出', 5_000, () => processesMentioning(scriptDir).length === 0, listing);
      } finally {
        // 失败路径兜底：两组各杀一次 + 按路径清（不留孤儿——本锁自身不得制造它要防的东西）。pid 文件未落盘
        // （属主未起中继）即跳过——兜底不得以 ENOENT 掩盖首因
        const relayPid = readPidFile(relayPidFile);
        if (relayPid !== null) killProcessGroup(relayPid);
        const bodyPid = readPidFile(bodyPidFile);
        if (bodyPid !== null) killProcessGroup(bodyPid);
        sweepProcessesMentioning(scriptDir);
      }
    },
    90_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    '属主在起跑前已退：显式属主 pid 仍令中继起跑即察觉——先杀刚起的真身组、再自尽（自查 getppid 形下永不触发）',
    async () => {
      const scriptDir = makeTmpDir('tui-pty-orphan-early-');
      const relayPath = join(scriptDir, 'pty-relay.py');
      const linger = join(scriptDir, 'linger.mjs');
      const relayPidFile = join(scriptDir, 'relay.pid');
      const bodyPidFile = join(scriptDir, 'body.pid');
      writeFileSync(relayPath, PTY_RELAY_PY);
      writeFileSync(linger, LINGER_MJS);
      // 属主起中继后立刻自退；中继外面包一层 1.5 秒延迟——确保中继脚本执行首行时属主已退（不包则成
      // 竞窗）。延迟层只挪走 argv[1]（中继路径）再执行中继脚本本体（run_path 把 argv[0] 换回中继路径）
      const delayWrapper = [
        'import runpy, sys, time',
        'relay = sys.argv.pop(1)',
        'time.sleep(1.5)',
        "runpy.run_path(relay, run_name='__main__')",
      ].join('\n');
      const quitter = [
        `const { spawn } = require('node:child_process');`,
        `const fs = require('node:fs');`,
        `const env = process.env;`,
        `const relayArgs = [String(process.pid), env.ORPHAN_BODY_PID_FILE, process.execPath, env.ORPHAN_LINGER];`,
        `const child = spawn('python3', ['-c', ${JSON.stringify(delayWrapper)}, env.ORPHAN_RELAY_PATH, ...relayArgs], { detached: true, stdio: 'ignore' });`,
        `child.unref(); // 不持子进程句柄——脚本跑完即自然退出（属主「立刻自退」）`,
        `fs.writeFileSync(env.ORPHAN_RELAY_PID_FILE, String(child.pid));`,
      ].join('\n');
      const parent = spawn(process.execPath, ['-e', quitter], {
        stdio: 'ignore',
        env: {
          ...process.env,
          ORPHAN_RELAY_PATH: relayPath,
          ORPHAN_BODY_PID_FILE: bodyPidFile,
          ORPHAN_RELAY_PID_FILE: relayPidFile,
          ORPHAN_LINGER: linger,
        },
      });
      const parentExit = new Promise<number | null>((resolve) => parent.on('exit', (code) => resolve(code)));
      const listing = (): string => `在册进程：\n${processesMentioning(scriptDir).join('\n')}`;
      try {
        expect(await exitWithTimeout(parentExit, 30_000, () => '')).toBe(0);
        // 中继确已起跑并起了真身（pid 文件落盘）——否则「零残留」在延迟层未醒时恒真，本锁空转
        await waitFor('中继起跑并起了真身（pid 文件落盘）', 30_000, () => readPidFile(bodyPidFile) !== null, listing);
        // 中继首行即察觉属主已不在（getppid 已是 1 ≠ 显式传入的属主 pid）——先杀真身组、再整组自尽
        await waitFor('中继与其真身整组退出', 15_000, () => processesMentioning(scriptDir).length === 0, listing);
      } finally {
        // 失败路径兜底（不留孤儿——本锁自身不得制造它要防的东西）。pid 文件未落盘（属主未起中继）即跳过——
        // 兜底不得以 ENOENT 掩盖首因
        const relayPid = readPidFile(relayPidFile);
        if (relayPid !== null) killProcessGroup(relayPid);
        const bodyPid = readPidFile(bodyPidFile);
        if (bodyPid !== null) killProcessGroup(bodyPid);
        sweepProcessesMentioning(scriptDir);
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    '清场助手先请后强（请成路）：SIGTERM → 中继先杀真身进程组再自退（退 143）——中继与真身均不残留',
    async () => {
      const dir = makeTmpDir('tui-pty-cleanup-');
      const linger = join(dir, 'linger.mjs');
      writeFileSync(linger, LINGER_MJS);
      const handle = startPtyRelay(dir, [process.execPath, linger], { env: process.env, cwd: dir });
      const listing = (): string => `在册进程：\n${processesMentioning(dir).join('\n')}`;
      try {
        await waitFor(
          '中继与真身起跑',
          30_000,
          () => processesMentioning(dir).length >= 2 && handle.pid() !== null,
          listing,
        );
        await killPtyTree(handle); // afterEach 再跑一次——幂等
        expect(await handle.exited).toBe(143); // 请成路：SIGTERM → SystemExit(143) → finally 杀真身组
        await waitFor('中继与真身整组退出', 15_000, () => processesMentioning(dir).length === 0, listing);
      } finally {
        sweepProcessesMentioning(dir);
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    '清场助手先请后强（强杀兜底）：中继不理 SIGTERM（卡死形）→ 宽限后真身组与中继组各杀——均不残留',
    async () => {
      const dir = makeTmpDir('tui-pty-forcekill-');
      const linger = join(dir, 'linger.mjs');
      writeFileSync(linger, LINGER_MJS);
      // 中继变体：SIGTERM 置之不理（模拟卡死——处理器被改坏 / 阻塞在不可中断位）
      const stubborn = PTY_RELAY_PY.replace(RELAY_TERM_HANDLER, 'signal.signal(signal.SIGTERM, signal.SIG_IGN)');
      expect(stubborn).not.toBe(PTY_RELAY_PY); // 替换须命中——中继串改形后本锁不得静默退化成请成路
      const handle = startPtyRelay(dir, [process.execPath, linger], { env: process.env, cwd: dir }, stubborn);
      const listing = (): string => `在册进程：\n${processesMentioning(dir).join('\n')}`;
      try {
        await waitFor(
          '中继与真身起跑',
          30_000,
          () => processesMentioning(dir).length >= 2 && handle.pid() !== null,
          listing,
        );
        await killPtyTree(handle, 300); // 宽限缩短——被测性质是「请不动即强杀」
        // 强杀形：SIGKILL 无退出码（null）——两组各杀一次后均不残留
        expect(await exitWithTimeout(handle.exited, 15_000, handle.output)).toBeNull();
        await waitFor('中继与真身整组退出', 15_000, () => processesMentioning(dir).length === 0, listing);
      } finally {
        sweepProcessesMentioning(dir);
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    'SIGTERM 处理器先于起真身：起真身之前的退场窗内收到 SIGTERM——按请成路自退（143），不起真身、不留孤儿',
    async () => {
      // 落码冷读三轮 S3：处理器若装在起真身之后，二者之间的窗口内收 SIGTERM 即走缺省处置——中继被杀死、
      // finally 不跑、真身成孤儿。变体在起真身前先报到并停 1.5s——把该窗放大成可确定性命中的窗
      const slowSpawn = PTY_RELAY_PY.replace(
        '    try:\n        child = subprocess.Popen(',
        '    try:\n        sys.stderr.write("RELAY_UP\\n"); sys.stderr.flush(); __import__("time").sleep(1.5)\n        child = subprocess.Popen(',
      );
      expect(slowSpawn).not.toBe(PTY_RELAY_PY); // 替换须命中
      const dir = makeTmpDir('tui-pty-early-term-');
      const linger = join(dir, 'linger.mjs');
      writeFileSync(linger, LINGER_MJS);
      const handle = startPtyRelay(dir, [process.execPath, linger], { env: process.env, cwd: dir }, slowSpawn);
      try {
        await waitFor('中继起跑报到（RELAY_UP）', 30_000, () => handle.output().includes('RELAY_UP'), handle.output);
        const relayPid = handle.child.pid;
        expect(relayPid).toBeDefined();
        process.kill(relayPid!, 'SIGTERM'); // 落在「已报到、未起真身」的停窗内
        // 请成路——非缺省处置的信号死（处理器缺席时 exit 为 null）
        expect(await exitWithTimeout(handle.exited, 15_000, handle.output)).toBe(143);
        expect(readPidFile(join(dir, 'body.pid'))).toBeNull(); // 真身从未被起出
        await sleep(1800); // 越过变体的停窗——真身若被起出此刻可见
        expect(processesMentioning(dir).length).toBe(0);
      } finally {
        sweepProcessesMentioning(dir);
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    '请退路对真身组形被改坏仍生效：中继变体不起真身自成组（真身落中继组——按组杀真身 pid 落空）→ 中继 finally 按 pid 补杀本体，不留孤儿',
    async () => {
      // 防御纵深锁：正常形真身自成组长（上两腿）；若组形被改坏（中继串被改回同组），中继 finally 里
      // 按组杀真身 pid 落空——`child.kill()` 是「不留孤儿」的最后一道（强杀路由中继组杀一并带走，无需另锁）
      const degraded = PTY_RELAY_PY.replace('close_fds=True, process_group=0)', 'close_fds=True)').replace(
        'close_fds=True, preexec_fn=os.setpgrp)',
        'close_fds=True)',
      );
      expect(degraded).not.toBe(PTY_RELAY_PY);
      const dir = makeTmpDir('tui-pty-degraded-');
      const linger = join(dir, 'linger.mjs');
      writeFileSync(linger, LINGER_MJS);
      const handle = startPtyRelay(dir, [process.execPath, linger], { env: process.env, cwd: dir }, degraded);
      const listing = (): string => `在册进程：\n${processesMentioning(dir).join('\n')}`;
      try {
        await waitFor(
          '中继与真身起跑',
          30_000,
          () => processesMentioning(dir).length >= 2 && handle.pid() !== null,
          listing,
        );
        await killPtyTree(handle, 300);
        expect(await exitWithTimeout(handle.exited, 15_000, handle.output)).toBe(143); // 请成路照常（SIGTERM → SystemExit）
        await waitFor('中继与真身整组退出', 15_000, () => processesMentioning(dir).length === 0, listing);
      } finally {
        sweepProcessesMentioning(dir);
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay())(
    '正常收尾不误杀：真身先关 stdio、1.5s 后才退（退 7）——中继透传 7（finally 兜底只在异常退场形触发）',
    async () => {
      // CI Linux 实红回归锁（2026-12-05）：排空循环因 master 读 EIO 结束时真身可能仍在退场途中（Linux 上
      // 子进程关 stdio 后 master 读即 EIO，先于真退收尸）。兜底若不分「正常收尾 / 异常退场」就补杀，会把
      // 真退出码折成信号死（engine 形更连中继自己一起杀）。本腿把该窗放大成确定性的 1.5s
      const dir = makeTmpDir('tui-pty-close-then-exit-');
      const body = join(dir, 'close-then-exit.mjs');
      writeFileSync(
        body,
        [
          "import { closeSync } from 'node:fs';",
          'for (const fd of [0, 1, 2]) closeSync(fd);',
          'setTimeout(() => process.exit(7), 1500);',
        ].join('\n'),
      );
      const handle = startPtyRelay(dir, [process.execPath, body], { env: process.env, cwd: dir });
      try {
        expect(await exitWithTimeout(handle.exited, 30_000, handle.output)).toBe(7);
      } finally {
        sweepProcessesMentioning(dir);
      }
    },
    60_000,
  );

  it('结构锁：中继起跑位唯一且以 detached + 管道 stdio 起跑；中继串内真身自成进程组、属主看守、退场兜底三句在场', () => {
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    // 本文件唯一 `spawn('python3'` 起跑位在 startPtyRelay（句首两格缩进——属主看守腿内嵌的一次性属主脚本文本不计）
    expect(
      source.match(
        /^  const child = spawn\('python3', \[relayPath, String\(process\.pid\), pidFile, \.\.\.bodyArgv\], \{$/gm,
      )?.length ?? 0,
    ).toBe(1);
    // detached 紧跟管道 stdio（自成组长——清场两组形的前提）
    expect(source.match(/^( *)detached: true,\n\1stdio: \['pipe', 'pipe', 'pipe'\],/gm)?.length ?? 0).toBe(1);
    // 真身自成进程组（新 Python 走 process_group、旧版回退 preexec_fn）——去掉即 ctrl+z 真停驻腿红
    expect(PTY_RELAY_PY).toContain('close_fds=True, process_group=0)');
    expect(PTY_RELAY_PY).toContain('close_fds=True, preexec_fn=os.setpgrp)');
    // 属主看守：定义一处、调用两处（循环顶 + 排空后）
    expect(PTY_RELAY_PY.split('die_with_owner()').length - 1).toBe(3);
    // 退场兜底：SIGTERM 处理器 + finally 杀真身组 + 按 pid 补杀本体
    expect(PTY_RELAY_PY).toContain('signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))');
    expect(PTY_RELAY_PY).toMatch(/finally:\n( {4}#[^\n]*\n)+ {4}if not finished:\n {8}kill_child_group\(\)/);
    expect(PTY_RELAY_PY).toMatch(
      /os\.killpg\(child\.pid, signal\.SIGKILL\)\n {8}except ProcessLookupError:\n {12}pass\n {8}child\.kill\(\)/,
    );
    // SIGTERM 处理器先于起真身安装、finally 罩住起真身之后的每一行（安装前窗口内收 SIGTERM：中继被缺省
    // 处置杀死、finally 不跑、真身成孤儿）；真身未起时 kill_child_group 无事（child 为 None 守卫）
    const handlerAt = PTY_RELAY_PY.indexOf('signal.signal(signal.SIGTERM, lambda signum, frame: sys.exit(143))');
    const guardAt = PTY_RELAY_PY.indexOf('try:\n    master, slave = pty.openpty()');
    const popenAt = PTY_RELAY_PY.indexOf('child = subprocess.Popen(');
    expect(handlerAt).toBeGreaterThan(0);
    expect(guardAt).toBeGreaterThan(handlerAt);
    expect(popenAt).toBeGreaterThan(guardAt);
    expect(PTY_RELAY_PY).toContain('if child is not None and child.poll() is None:');
    // 正常收尾不误杀（CI Linux 实红回归）：`finished` 先于 try 置 False（try 体内任一行前收 SIGTERM 都会进 finally
    // 读它——晚定义即 NameError 折成退 1）、排空后置 True、finally 只在未完成时兜底
    const finishedInitAt = PTY_RELAY_PY.indexOf('finished = False');
    expect(finishedInitAt).toBeGreaterThan(0); // 缺位时 indexOf 得 -1——「-1 < x」恒真，须先钉在场
    expect(finishedInitAt).toBeLessThan(guardAt);
    expect(PTY_RELAY_PY).toContain('    finished = True\nfinally:');
    // 起跑 env 剥键表须覆盖探针触发门的复用器判据键（同源锁——触发门增删复用器键而剥键表不随即红）：
    // 取生产函数源码里的 env 键集（去 SSH / TERM——连入与终端型判据，不剥），逐一须在剥键表内
    const gateKeys = new Set(
      [...shouldProbeAppleTerminalOverSsh.toString().matchAll(/env\.([A-Z_]+)/g)].map((match) => match[1] ?? ''),
    );
    expect(gateKeys.size).toBeGreaterThanOrEqual(9); // 解析有效性前置（函数改形致零命中即红——不得静默空转）
    const strippedKeys = new Set(
      // 引号两种都认：转译器会把单引号改写为双引号（函数源码取的是转译后的形）
      [...isolatedHostEnv.toString().matchAll(/['"]([A-Z_]+)['"]/g)].map((match) => match[1] ?? ''),
    );
    for (const key of gateKeys) {
      if (key.startsWith('SSH_') || key === 'TERM') continue;
      expect(strippedKeys.has(key), `触发门复用器判据键 ${key} 未进起跑 env 剥键表`).toBe(true);
    }
  });
});

/* ==================================================================================================
 * 流式节拍律批①——真 PTY 合成思考回放锁（07 §4.1 L220 ⑧ 验收口径；落码义务 #14）。
 * 真链路：python3 pty 中继 → `node --import tsx` 起生成入口脚本 → `runTuiEntry` 真身 + 产线装配
 * （`attachRuntime`）+ faux 模型渠道（内置假渠道——按 tokenSize / tokensPerSecond 逐 delta 推
 * thinking / text 增量，经真 agent 环流出 `message_update`）→ 真 TUI 后端 + 真定时器（fps 帽 60、
 * tick 32ms）。两档速度各起一进程：高速（约 2 ms 一 delta）与慢速（约 200 ms 一 delta）。
 * 判据法 = pty 全量字节流按 DEC 2026 同步帧边界切帧 → 逐帧喂 @xterm/headless → 逐帧屏面几何：
 * - 纯散文思考期（第一轮）：任务行恒「思考中」、「本轮 N」读数在场时括号段起点列随读数位宽
 *   同步（列位 − 读数宽逐帧恒定——位宽带切换不横跳）、标签行位 / 任务行位逐帧恒定、缓冲零增长
 *   （零滚动）、无详情残行；高速档可见变更帧稀疏（轨道 A 驻留窗——同窗内零写出）；
 * - 粗体标题思考期（第二轮）：活头只取标题集内值、按到达序上屏、首个标题上屏后不回「思考中」；
 *   慢速档每个标题驻留 ≥ 300 ms（相邻标题到达间隔 ≥ 400 ms——屏面可见全部标题）；
 * - 终态：两轮回答各恰一行、任务行离场、干净退 0。
 * 零网络零真凭证（faux 渠道 key 由 env fixture 供血——R91 腿同律）。
 * ================================================================================================== */

/** 合成思考语料（本件自造——不含标记形 `#X#`）：纯散文段与粗体标题流 */
const PACING_PROSE_PARAGRAPH =
  '先看配置文件与迁移脚本的整体结构，再核对数据库连接串的取值来源。接着逐项检查回滚预案是否齐备，监控告警的阈值与通知渠道是否匹配当前环境。';
/**
 * 高速档纯散文语料：同段 ×30（约 2000 字 → 约 500 delta × 2 ms ≈ 1 s——跨三个以上驻留窗，可见变更帧 ≥ 4；
 * 本轮读数跨 1K / 2K 位宽带——括号段列位断言扣读数宽）
 */
const PACING_PROSE_LONG = Array.from({ length: 30 }, (_, i) => `第 ${i + 1} 段：${PACING_PROSE_PARAGRAPH}`).join(
  '\n\n',
);
/** 慢速档纯散文语料（约 60 字 → 约 15 delta × 200 ms = 3 s） */
const PACING_PROSE_SHORT = `先看配置文件与迁移脚本的整体结构，再核对数据库连接串的取值来源。`;
const PACING_HEADS = ['分析需求', '核对配置', '整理方案', '输出结论', '复核边界', '收尾归档'];
const PACING_TITLED = [
  '先整体浏览一遍材料，再分节展开。',
  ...PACING_HEADS.flatMap((head, i) => [`**${head}**`, `第 ${i + 1} 节的说明文字继续展开，用于驱动流式呈现。`]),
].join('\n');

/**
 * 生成入口脚本：runTuiEntry 真身 + faux 渠道（tokenSize 恒 1 → 每 delta 4 字符；tokensPerSecond 经
 * env 注入——500 ≈ 2 ms 一 delta〔纯散文取长语料〕、5 = 200 ms 一 delta〔取短语料〕）；两轮响应 =
 * 纯散文思考 + 粗体标题流。
 */
function pacingEntryScript(): string {
  const usage = '{ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }';
  return [
    `const root = process.argv[2];`,
    `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
    `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
    `const { fauxProvider } = await import(root + '/src/llm/index.ts');`,
    `const tps = Number(process.env.PACING_TPS ?? '500');`,
    `const faux = fauxProvider({`,
    `  provider: 'faux-pacing',`,
    `  models: [{ id: 'm1', reasoning: true }],`,
    `  tokensPerSecond: tps,`,
    `  tokenSize: { min: 1, max: 1 },`,
    `});`,
    `const prose = tps >= 100 ? ${JSON.stringify(PACING_PROSE_LONG)} : ${JSON.stringify(PACING_PROSE_SHORT)};`,
    `const titled = ${JSON.stringify(PACING_TITLED)};`,
    `const usage = ${usage};`,
    `faux.setResponses([`,
    `  () => ({ role: 'assistant', content: [{ type: 'thinking', thinking: prose }, { type: 'text', text: '#E01# 第一轮回答完毕。' }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `  () => ({ role: 'assistant', content: [{ type: 'thinking', thinking: titled }, { type: 'text', text: '#E02# 第二轮回答完毕。' }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `]);`,
    `const code = await runTuiEntry({`,
    `  flags: { noPlugins: false, debug: false },`,
    `  version: 'e2e-pacing',`,
    `  providers: [faux.provider],`,
    `  model: 'faux-pacing/m1',`,
    `  onRuntime: attachRuntime,`,
    `});`,
    `process.exit(code);`,
  ].join('\n');
}

/** pty 帧切片的字节流（DEC 2026 同步帧边界——帧首 `\x1b[?2026h`） */
function ptyFrames(output: string): string[] {
  return output
    .split('\x1b[?2026h')
    .slice(1)
    .map((body) => `\x1b[?2026h${body}`);
}

/** 屏面快照（视口 = 缓冲末 rows 行；80×24——pty 未设 winsize 时 TUI 回落几何） */
interface PacingSnap {
  readonly view: readonly string[];
  readonly bufferLength: number;
  /**
   * 任务行位（活动指示 + 态词或粗体活头起头、括号段携取消提示收尾——转录区 `• ` 正文行无括号段，不入账；
   * 粗体活头期行形 `• 分析需求 · 本轮 N (…)` 不以态词起头，须并认括号段形）
   */
  readonly taskIndex: number;
  readonly head: string;
  readonly paren: number;
  /** `本轮 N` 读数段显示宽（缺席 0——起跑空值帧） */
  readonly turnWidth: number;
  /** `思考中` 起头的折叠标签行位（缺席 -1） */
  readonly labelIndex: number;
}

function snapOf(term: Terminal): PacingSnap {
  const active = term.buffer.active;
  const rows = term.rows;
  const view = Array.from(
    { length: rows },
    (_, y) => (active.getLine(active.length - rows + y) ?? undefined)?.translateToString(true) ?? '',
  );
  const taskIndex = view.findIndex(
    (line) =>
      /^[•◦] (思考中|生成中|正在对话中|重试中|正在压缩上下文)/.test(line) ||
      /^[•◦] .*\(\d+s · 按 ESC 取消对话\)$/.test(line),
  );
  const taskRow = taskIndex >= 0 ? (view[taskIndex] ?? '') : '';
  const turn = / · (本轮\s+\S+)/.exec(taskRow)?.[1] ?? '';
  return {
    view,
    bufferLength: active.length,
    taskIndex,
    head: taskIndex >= 0 ? (taskRow.slice(2).split(/ · 本轮| \(\d/)[0] ?? '') : '',
    paren: taskRow.indexOf('('),
    turnWidth: turn === '' ? 0 : stringWidth(turn),
    labelIndex: view.findIndex((line) => line.startsWith('思考中')),
  };
}

/** 逐帧回放：返回每帧后的屏面快照序列（帧字节全部入网格后才取快照——xterm 写回调） */
async function replayFrames(frames: readonly string[]): Promise<PacingSnap[]> {
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true, scrollback: 5000 });
  const snaps: PacingSnap[] = [];
  for (const frame of frames) {
    await new Promise<void>((resolve) => term.write(frame, resolve));
    snaps.push(snapOf(term));
  }
  return snaps;
}

describe('流式节拍律批①——真 PTY 合成思考回放（07 §4.1 L220 ⑧；义务 #14）', () => {
  /** 起一进程跑完两轮回放，返回 pty 全量字节 */
  async function runReplay(tps: number): Promise<string> {
    const dataDir = makeTmpDir('tui-pty-pacing-data-');
    const wsDir = makeTmpDir('tui-pty-pacing-ws-');
    const scriptDir = makeTmpDir('tui-pty-pacing-script-');
    const entryPath = join(scriptDir, 'pacing-entry.mts');
    writeFileSync(entryPath, pacingEntryScript());
    const hostEnv = isolatedHostEnv();
    const lock = startPtyRelay(scriptDir, [process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT], {
      env: {
        ...hostEnv,
        BERRY_AGENT_DATA_DIR: dataDir,
        BERRY_AGENT_DB_PATH: '',
        BERRY_AGENT_LOG_LEVEL: 'silent',
        BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
        FAUX_PACING_API_KEY: 'e2e-ready',
        PACING_TPS: String(tps),
        TERM: 'xterm-256color',
      },
      cwd: wsDir,
    });
    const getOut = lock.output;
    await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(getOut(), '\x1b]0;') >= 1, getOut);
    await sleep(800); // 起屏编舞落定
    lock.send('第一问\r');
    await waitFor('第一轮回答落屏', 90_000, () => getOut().includes('#E01#'), getOut);
    await sleep(1200); // 标签窗冲出与收尾帧落定
    lock.send('第二问\r');
    await waitFor('第二轮回答落屏', 90_000, () => getOut().includes('#E02#'), getOut);
    await sleep(1200);
    lock.send('\x04'); // ctrl+d 闲态退出
    const code = await exitWithTimeout(lock.exited, 30_000, getOut);
    expect(code).toBe(0); // 干净退场
    return getOut();
  }

  /** 两轮思考期的逐帧几何断言（phase 判据 = 屏面内容） */
  async function expectStableThinking(
    output: string,
    label: string,
    minHeadsShown: number,
    minTitledFrames: number,
  ): Promise<void> {
    const frames = ptyFrames(output);
    expect(frames.length).toBeGreaterThan(10); // 夹具自证：帧流在场
    const snaps = await replayFrames(frames);
    const has = (snap: PacingSnap, marker: string): boolean => snap.view.some((line) => line.includes(marker));
    // 第一轮（纯散文）：标签行在场 ∧ 本轮读数在场 ∧ 第一轮回答未落屏
    const prose = snaps.filter((snap) => snap.labelIndex >= 0 && snap.turnWidth > 0 && !has(snap, '#E01#'));
    expect(prose.length, `${label}: 纯散文思考期可见变更帧数`).toBeGreaterThanOrEqual(3);
    for (const [i, snap] of prose.entries()) {
      expect(snap.taskIndex, `${label}: 纯散文帧 ${i} 任务行在场`).toBeGreaterThanOrEqual(0);
      expect(snap.head, `${label}: 纯散文帧 ${i} 活头`).toBe('思考中');
      expect(snap.paren, `${label}: 纯散文帧 ${i} 括号段在场`).toBeGreaterThan(0);
      expect(
        snap.view.some((line) => line.includes('  └ ')),
        `${label}: 纯散文帧 ${i} 无详情残行`,
      ).toBe(false);
    }
    // 括号段起点列随「本轮 N」读数位宽同步（位宽带切换 <1K → K 档只随读数宽平移——列位 − 读数宽恒定）
    expect(
      new Set(prose.map((snap) => snap.paren - snap.turnWidth)).size,
      `${label}: 括号段起点列（扣读数宽）逐帧恒定`,
    ).toBe(1);
    expect(new Set(prose.map((snap) => snap.labelIndex)).size, `${label}: 标签行位逐帧恒定`).toBe(1);
    expect(new Set(prose.map((snap) => snap.taskIndex)).size, `${label}: 任务行位逐帧恒定`).toBe(1);
    expect(new Set(prose.map((snap) => snap.bufferLength)).size, `${label}: 缓冲零增长（思考期零滚动）`).toBe(1);
    // 第二轮（粗体标题流）：第二问在屏 ∧ 任务行在场 ∧ 第二轮回答未落屏
    // 第二轮（粗体标题流）：自「第二问在屏 ∧ 任务行在场」的首帧起，至正文腿起流（活头转「生成中」
    // 或回答标记落屏）的首帧止——帧序状态机切分（两档速度下正文腿长短不一）
    const titled: PacingSnap[] = [];
    let inTurn2 = false;
    for (const snap of snaps) {
      if (!inTurn2) {
        if (has(snap, '第二问') && snap.taskIndex >= 0) inTurn2 = true;
        else continue;
      }
      // 离开思考期：活头转「生成中」、正文尾首拍落屏触发 R80 隐藏（taskIndex === -1）或回答标记落屏
      if (snap.taskIndex === -1 || snap.head === '生成中' || has(snap, '#E02#')) break;
      titled.push(snap);
    }
    expect(titled.length, `${label}: 标题思考期帧数`).toBeGreaterThanOrEqual(minTitledFrames); // 夹具自证
    const shown: string[] = [];
    for (const [i, snap] of titled.entries()) {
      expect(
        ['思考中', ...PACING_HEADS],
        `${label}: 标题帧 ${i} 活头取值（|${snap.head}| 行 |${snap.view[snap.taskIndex] ?? ''}|）`,
      ).toContain(snap.head);
      expect(
        snap.view.some((line) => line.includes('  └ ')),
        `${label}: 标题帧 ${i} 无详情残行`,
      ).toBe(false);
      if (shown.at(-1) !== snap.head) shown.push(snap.head);
    }
    expect(shown[0]).toBe('思考中'); // 新消息起跑兜底词
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i], `${label}: 首个标题上屏后不回「思考中」`).not.toBe('思考中');
    }
    // 按到达序上屏（覆盖采样不丢最新头——中间头可被窗满冲出跳过，但不倒序、不重复）
    const headsShown = shown.filter((head) => head !== '思考中');
    const order = headsShown.map((head) => PACING_HEADS.indexOf(head));
    expect(order, `${label}: 标题到达序`).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size, `${label}: 同一标题不重复上屏`).toBe(order.length);
    expect(headsShown.length, `${label}: 上屏标题数（活头序列 ${JSON.stringify(shown)}）`).toBeGreaterThanOrEqual(
      minHeadsShown,
    );
    // 终态：两轮回答各恰一行、任务行离场
    const last = snaps.at(-1)!;
    expect(last.taskIndex).toBe(-1);
    expect(last.view.filter((line) => line.includes('#E01#'))).toHaveLength(1);
    expect(last.view.filter((line) => line.includes('#E02#'))).toHaveLength(1);
  }

  it.skipIf(!hasPtyRelay())(
    '高速流（约 2 ms 一 delta）：纯散文思考期任务行恒「思考中」、括号列位 / 标签行位恒定、零滚动、同窗内零写出；粗体标题按到达序上屏；干净退 0',
    async () => {
      const output = await runReplay(500);
      // 高速档整轮流式仅约 0.1 s——标题期可见变更帧少（领沿 + 窗满冲出）
      await expectStableThinking(output, '高速', 1, 2);
    },
    240_000,
  );

  it.skipIf(!hasPtyRelay())(
    '慢速流（约 200 ms 一 delta）：同律逐帧几何稳定；标题间隔 ≥ 400 ms > 驻留窗——全部标题依次上屏（零滞后卡旧值）；干净退 0',
    async () => {
      const output = await runReplay(5);
      await expectStableThinking(output, '慢速', PACING_HEADS.length, 10);
    },
    240_000,
  );
});

/* ==================================================================================================
 * 流式节拍律批②——真 PTY 轨道 B 高速正文与交错思考回放锁（07 §4.1 L220 ②③④⑦⑧；义务 #14）。
 * 覆盖：高速 24 行正文逐拍推进不整屏瞬跳、message_end 短收尾零丢行零重影、交错思考回合
 * （K1 → T1 → K2 → T2）触发 R80 隐藏单调锁后任务行零复现、ctrl+d 干净退 0。
 * ================================================================================================== */

const TRACK_B_LINES = Array.from(
  { length: 24 },
  (_, i) => `#B${String(i + 1).padStart(2, '0')}# 高速正文第 ${i + 1} 行`,
);

function trackBEntryScript(): string {
  const usage = '{ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }';
  const fastText = `${TRACK_B_LINES.join('\n')}\n`;
  // 12 段各异长思考（约 720 字，500 tok/s 下持续约 1.4 s，稳跨多个 300 ms 折叠标签采样窗），
  // 确保 #I01# 与 #I02# 之间在轨道 A+C 零变更零写出节制下仍稳定产生多帧交错思考更新（CI 共享机零竞窗）
  const interleaveThinking2 = Array.from(
    { length: 12 },
    (_, idx) =>
      `**二阶段复核（第 ${idx + 1} 节）**\n持续核对交错思考窗口第 ${idx + 1} 步的任务行单调隐藏与滚动区几何一致性，验证跨越多个 300 ms 驻留窗时任务行绝不复现。`,
  ).join('\n');
  return [
    `const root = process.argv[2];`,
    `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
    `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
    `const { fauxProvider } = await import(root + '/src/llm/index.ts');`,
    `const faux = fauxProvider({`,
    `  provider: 'faux-trackb',`,
    `  models: [{ id: 'm1', reasoning: true }],`,
    `  tokensPerSecond: 500,`,
    `  tokenSize: { min: 1, max: 1 },`,
    `});`,
    `const usage = ${usage};`,
    `faux.setResponses([`,
    `  () => ({ role: 'assistant', content: [{ type: 'text', text: ${JSON.stringify(fastText)} }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `  () => ({ role: 'assistant', content: [`,
    `    { type: 'thinking', thinking: '**一阶段分析**\\n准备输出第一段正文。' },`,
    `    { type: 'text', text: '#I01# 首段正文输出完毕。\\n' },`,
    `    { type: 'thinking', thinking: ${JSON.stringify(interleaveThinking2)} },`,
    `    { type: 'text', text: '#I02# 最终结论输出完毕。\\n' },`,
    `  ], usage, stopReason: 'stop', timestamp: 2 }),`,
    `]);`,
    `const code = await runTuiEntry({`,
    `  flags: { noPlugins: false, debug: false },`,
    `  version: 'e2e-trackb',`,
    `  providers: [faux.provider],`,
    `  model: 'faux-trackb/m1',`,
    `  onRuntime: attachRuntime,`,
    `});`,
    `process.exit(code);`,
  ].join('\n');
}

describe('流式节拍律批②——真 PTY 轨道 B 高速正文与交错思考回放（07 §4.1 L220 ②③④⑦⑧；义务 #14）', () => {
  it.skipIf(!hasPtyRelay())(
    '真 PTY：高速 24 行正文逐拍推进且短收尾零丢行零重影；交错思考期 R80 隐藏后任务行不复现；干净退 0',
    async () => {
      const dataDir = makeTmpDir('tui-pty-trackb-data-');
      const wsDir = makeTmpDir('tui-pty-trackb-ws-');
      const scriptDir = makeTmpDir('tui-pty-trackb-script-');
      const entryPath = join(scriptDir, 'trackb-entry.mts');
      writeFileSync(entryPath, trackBEntryScript());
      const hostEnv = isolatedHostEnv();
      const lock = startPtyRelay(scriptDir, [process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT], {
        env: {
          ...hostEnv,
          BERRY_AGENT_DATA_DIR: dataDir,
          BERRY_AGENT_DB_PATH: '',
          BERRY_AGENT_LOG_LEVEL: 'silent',
          BERRY_AGENT_SKIP_UPDATE_CHECK: '1',
          FAUX_TRACKB_API_KEY: 'e2e-ready',
          TERM: 'xterm-256color',
        },
        cwd: wsDir,
      });
      const getOut = lock.output;
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(getOut(), '\x1b]0;') >= 1, getOut);
      await sleep(800);
      lock.send('第一问高速正文\r');
      await waitFor('第一轮 24 行高速正文终行落屏', 90_000, () => getOut().includes('#B24#'), getOut);
      await sleep(1000);
      lock.send('第二问交错思考\r');
      await waitFor('第二轮交错思考终行落屏', 90_000, () => getOut().includes('#I02#'), getOut);
      await sleep(1000);
      lock.send('\x04');
      const code = await exitWithTimeout(lock.exited, 30_000, getOut);
      expect(code).toBe(0);

      // 逐帧回放到 xterm 校验两轮
      const frames = ptyFrames(getOut());
      expect(frames.length).toBeGreaterThan(8);
      const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true, scrollback: 5000 });
      const seenPerFrame: number[] = [];
      let sawI01 = false;
      let sawI02 = false;
      let interleaveFrames = 0;
      let taskReappearedDuringInterleave = false;
      for (const frame of frames) {
        await new Promise<void>((resolve) => term.write(frame, resolve));
        const active = term.buffer.active;
        const allLines = Array.from(
          { length: active.length },
          (_, y) => active.getLine(y)?.translateToString(true) ?? '',
        );
        const joined = allLines.join('\n');
        const seenB = TRACK_B_LINES.filter((_, idx) =>
          joined.includes(`#B${String(idx + 1).padStart(2, '0')}#`),
        ).length;
        seenPerFrame.push(seenB);

        const snap = snapOf(term);
        if (!sawI01 && joined.includes('#I01#') && snap.taskIndex === -1) {
          sawI01 = true;
        } else if (sawI01 && !sawI02) {
          if (joined.includes('#I02#')) {
            sawI02 = true;
          } else {
            interleaveFrames += 1;
            if (snap.taskIndex >= 0) {
              taskReappearedDuringInterleave = true;
            }
          }
        }
      }

      // 终态全缓冲：24 条高速正文与 2 条交错正文各恰 1 份，零丢行零重影
      const finalActive = term.buffer.active;
      const finalAll = Array.from(
        { length: finalActive.length },
        (_, y) => finalActive.getLine(y)?.translateToString(true) ?? '',
      );
      const finalJoined = finalAll.join('\n');
      for (let i = 1; i <= 24; i++) {
        const tag = `#B${String(i).padStart(2, '0')}#`;
        expect(finalJoined.split(tag).length - 1, `终态 ${tag} 须恰出现 1 份`).toBe(1);
      }
      expect(finalJoined.split('#I01#').length - 1).toBe(1);
      expect(finalJoined.split('#I02#').length - 1).toBe(1);
      // 渐进性：出现至少 1 个中间态（非单帧 0→24 整屏瞬跳）
      const nonZeroDistinct = new Set(seenPerFrame.filter((n) => n > 0 && n < 24));
      expect(nonZeroDistinct.size, '高速 24 行正文应逐拍渐进显现而非单帧 0→24 瞬跳').toBeGreaterThanOrEqual(1);
      // R80 隐藏态槽内单调锁：防空转假绿——须真实观测到 #I01# 隐藏帧、交错思考窗 ≥ 1 帧与 #I02# 结束帧
      expect(sawI01, '#I01# 落屏后应观测到 R80 任务行隐藏').toBe(true);
      expect(sawI02, '应观测到 #I02# 落屏结束交错思考窗').toBe(true);
      expect(interleaveFrames, '交错思考窗（#I01# 至 #I02# 之间）须至少观测到 1 帧').toBeGreaterThanOrEqual(1);
      expect(taskReappearedDuringInterleave, '交错思考期任务行不应复现（R80 槽内单调锁）').toBe(false);
    },
    240_000,
  );
});
