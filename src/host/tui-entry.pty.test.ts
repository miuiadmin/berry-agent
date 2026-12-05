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
 * 零 npm 依赖 + tsx 真源码起跑 + children 登记簿 + 字节计数判据法；本件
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

/* ---------------- pty 基建（engine-restore.pty.test.ts 同族——零新增 npm 依赖） ---------------- */

/** 仓内 tsx CLI（src/host → 上两级 = 仓根——子进程以 tsx 转译真源码形态起跑） */
const TSX_CLI = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
/** bin 入口真身（零参 = TUI 主入口——parseCli → 非 TTY 卫兵 → runTuiEntry 全链） */
const MAIN_TS = fileURLToPath(new URL('./main.ts', import.meta.url));

/** 临时目录（realpath 防 macOS /var 符号链） */
function makeTmpDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(realpathSync(tmpdir()), prefix)));
}

/** 子进程登记簿（afterEach 兜杀——测试失败路径不留孤儿进程） */
const children: ChildProcessWithoutNullStreams[] = [];

/**
 * 按进程组清场：本文件的中继一律以 `detached` 起跑、自成组长，真身 node（含 tsx CLI 包装层）等
 * 孙进程同组。只杀中继会让孙进程被过继给 PPID 1 长期存活——失败腿遗留的 TUI 真身持有 pty 与
 * 内存（2026-12-05 实测：变异跑的失败腿遗留 12 个真身进程 5 小时）。组已不在（正常退场）时
 * 组杀抛错——退回只杀中继（幂等）。测试 worker 自身消失（ctrl+c）时 afterEach 不跑，由中继的
 * 父进程看守兜底（见 PTY_RELAY_PY 的 owner 判）。
 */
function killRelayGroup(child: ChildProcessWithoutNullStreams): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}
afterEach(() => {
  for (const child of children.splice(0)) {
    killRelayGroup(child);
  }
});

/** 子进程退出码（resolve 型——exit 监听 spawn 后立即挂，事件只发一次） */
function waitExit(child: ChildProcessWithoutNullStreams): Promise<number | null> {
  return new Promise((resolve) => {
    child.on('exit', (code) => resolve(code));
  });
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
 * pty 中继脚本（python3 标准库 pty——真 TTY 从端挂子进程）。与 engine-restore
 * 的单向中继相比扩一腿：本中继的 stdin（测试侧管道）→ pty master，测试可向
 * 真终端写真输入字节（ctrl+d / `/exit` 回车的驱动通道）。stdin EOF 后停止
 * 监听该源（测试侧不关管道——EOF 只在异常路径出现，防忙转）。
 */
const PTY_RELAY_PY = `import os, pty, select, signal, struct, fcntl, termios, subprocess, sys
argv = sys.argv[1:]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave, close_fds=True)
os.close(slave)
owner = os.getppid()
def die_with_owner():
    # 父进程（测试 worker）消失（ctrl+c / worker 被终止——afterEach 不跑）：整组自尽，不留真身 node 孤儿
    if os.getppid() != owner:
        os.killpg(os.getpgrp(), signal.SIGKILL)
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
        if data:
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
# 收尾必须显式收尸：排空循环 break 时 child 可能尚未被 reap（Linux 上 child 关
# stdio 后 master 读即 EIO——relay 先于子进程真退收尸），returncode=None 被
# or-0 折成 0 吞掉真退出码（承 engine-restore CI 实测谱——CI run 34604785581）。
# 未收尸 fail-loud 折非零，不冒充成功。
die_with_owner()
try:
    child.wait(timeout=30)
except subprocess.TimeoutExpired:
    child.kill()
    child.wait()
sys.exit(child.returncode if child.returncode is not None else 1)
`;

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

function spawnTuiEntry(options: SpawnTuiEntryOptions = {}): {
  output: () => string;
  exited: Promise<number | null>;
  send: (bytes: string) => void;
} {
  const dataDir = makeTmpDir('tui-pty-data-');
  const wsDir = makeTmpDir('tui-pty-ws-');
  const scriptDir = makeTmpDir('tui-pty-relay-');
  const relayPath = join(scriptDir, 'pty-relay.py');
  writeFileSync(relayPath, PTY_RELAY_PY);
  if (options.settings !== undefined) {
    writeFileSync(join(dataDir, 'settings.json'), JSON.stringify(options.settings));
  }
  // 宿主 env 剥 BERRY_AGENT_MODEL：宿主带无 key 的模型覆盖（如 newapi/glm-5.3）
  // 会让凭证态按 provider 键族判负（newapi 键族是 NEWAPI_API_KEY——下方
  // ANTHROPIC_API_KEY fixture 失效）→ 首启引导面板拦屏卡死本测试。注意不能
  // 用「键: undefined」补丁形——该形行为无契约且随 Node 版本漂移（旧版折
  // 字面量 "undefined" 串透传；Node v24 实测改静默剥键——两形皆不可依赖），
  // delete 形才是唯一确定的真剥除（测试面回缺省模型，模型面自持）。
  const hostEnv = { ...process.env };
  delete hostEnv.BERRY_AGENT_MODEL;
  const child = spawn('python3', [relayPath, process.execPath, TSX_CLI, MAIN_TS], {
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
    // detached：中继自成进程组组长——afterEach 按组杀（见 killRelayGroup；孙进程真身 node 不成孤儿）
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  children.push(child);
  const chunks: string[] = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => chunks.push(chunk));
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => chunks.push(chunk)); // tsx 报错混收——诊断现场
  return {
    output: () => chunks.join(''),
    exited: waitExit(child),
    // 输入字节经中继 stdin → pty master → 子进程（raw 态下按字面送达）
    send: (bytes: string) => {
      child.stdin.write(bytes);
    },
  };
}

/** 剥 ANSI（CSI / OSC——判词面只看可见文本；B10 降级告知帧断言用） */
function stripAnsi(out: string): string {
  return out.replace(/\x1b\[[0-9;?>=<]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

/** 终端序列计数（字节级判据） */
const count = (out: string, seq: string): number => out.split(seq).length - 1;

/** 共享断言面：干净退 0 + 复原字节三族（(a)(b)(c) 三面——两退出路同律） */
async function assertCleanExitRestored(lock: ReturnType<typeof spawnTuiEntry>): Promise<void> {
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

  // —— B8（2026-12-04 屏幕模型期 1）：inline 模式下四枚 picker 维持 1049 承载且单次开合恰一次往返 ——
  it.skipIf(!hasPtyRelay())(
    'B8 inline 1049 往返恰一次锁：/thinking 打开 Panel overlay → Esc 返回 → ctrl+d 退出，1049h / 1049l 各恰 1 次',
    async () => {
      const lock = spawnTuiEntry();
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(lock.output(), '\x1b]0;') >= 1, lock.output);
      await sleep(300);
      lock.send('/thinking\r');
      await waitFor(
        '/thinking 进入 1049 备屏并呈现',
        30_000,
        () => count(lock.output(), '\x1b[?1049h') >= 1 && lock.output().includes('深度思考'),
        lock.output,
      );
      await sleep(200);
      lock.send('\x1b'); // Esc 退出选择器返回主屏
      await waitFor(
        '/thinking 退出 1049 备屏回主屏',
        30_000,
        () => count(lock.output(), '\x1b[?1049l') >= 1,
        lock.output,
      );
      await sleep(200);
      lock.send('\x04'); // ctrl+d 优雅退出
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      // inline 模式下 /thinking 一次开合：1049h 与 1049l 各恰一次
      expect(count(out, '\x1b[?1049h')).toBe(1);
      expect(count(out, '\x1b[?1049l')).toBe(1);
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
 * owned 专用 pty 中继（与 PTY_RELAY_PY 同构 + 一处改动：子进程 pid 落盘——SIGCONT 须直达真身进程
 * 〔node〕而非中继；既有中继串一字不动——inline 面零触）。argv 末位 = pid 文件路径。
 */
const PTY_RELAY_PY_OWNED = `import os, pty, select, signal, struct, fcntl, termios, subprocess, sys
argv = sys.argv[1:]
pid_file = argv.pop()
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave, close_fds=True)
os.close(slave)
owner = os.getppid()
def die_with_owner():
    # 父进程（测试 worker）消失（ctrl+c / worker 被终止——afterEach 不跑）：整组自尽，不留真身 node 孤儿
    if os.getppid() != owner:
        os.killpg(os.getpgrp(), signal.SIGKILL)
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
        if data:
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
try:
    child.wait(timeout=30)
except subprocess.TimeoutExpired:
    child.kill()
    child.wait()
sys.exit(child.returncode if child.returncode is not None else 1)
`;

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
function spawnTuiEntryOwned(extraEnv: Record<string, string> = {}): {
  output: () => string;
  exited: Promise<number | null>;
  send: (bytes: string) => void;
  /** 真身 node 进程 pid（中继启动后落盘——SIGCONT 直达位；未就绪返 null） */
  pid: () => number | null;
} {
  const dataDir = makeTmpDir('tui-pty-owned-data-');
  const wsDir = makeTmpDir('tui-pty-owned-ws-');
  const scriptDir = makeTmpDir('tui-pty-owned-script-');
  const relayPath = join(scriptDir, 'pty-relay-owned.py');
  const entryPath = join(scriptDir, 'owned-entry.mts');
  const pidFile = join(scriptDir, 'child.pid');
  writeFileSync(relayPath, PTY_RELAY_PY_OWNED);
  writeFileSync(entryPath, OWNED_ENTRY_SCRIPT);
  const hostEnv = { ...process.env };
  delete hostEnv.BERRY_AGENT_MODEL;
  // 以 `node --import tsx` 直起（不用 tsx CLI 包装——CLI 会再 fork 一层子进程跑脚本，pid 文件
  // 落到包装进程，SIGCONT 直达位须是跑 runTuiEntry 的真身进程本身）
  const child = spawn('python3', [relayPath, process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT, pidFile], {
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
    // detached：中继自成进程组组长——afterEach 按组杀（见 killRelayGroup；孙进程真身 node 不成孤儿）
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
  children.push(child);
  const chunks: string[] = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => chunks.push(chunk));
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => chunks.push(chunk));
  return {
    output: () => chunks.join(''),
    exited: waitExit(child),
    send: (bytes: string) => {
      child.stdin.write(bytes);
    },
    pid: () => {
      try {
        const text = readFileSync(pidFile, 'utf8').trim();
        return text === '' ? null : Number(text);
      } catch {
        return null;
      }
    },
  };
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

  it.skipIf(!hasPtyRelay())(
    'owned full 视图鼠标字节对称 + ctrl+z / SIGCONT 往返：/help 开 → 1002h 1006h；挂起出屏 LEAVE_MOUSE + 1049l、复起 1049h + ENTER_MOUSE；q 关 → 1006l 1002l；/exit',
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
      const relayPath = join(scriptDir, 'pty-relay.py');
      const entryPath = join(scriptDir, 'r91-entry.mts');
      writeFileSync(relayPath, PTY_RELAY_PY);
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
      const hostEnv = { ...process.env };
      delete hostEnv.BERRY_AGENT_MODEL;
      const child = spawn('python3', [relayPath, process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT], {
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
        // detached：中继自成进程组组长——afterEach 按组杀（见 killRelayGroup；孙进程真身 node 不成孤儿）
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      children.push(child);
      let out = '';
      child.stdout.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
      });
      const exitedPromise = waitExit(child);
      let exited = false;
      void exitedPromise.then(() => {
        exited = true;
      });
      const getOut = (): string => out;
      const send = (bytes: string): void => {
        child.stdin.write(bytes);
      };

      // 起屏就绪 + B 会话 run 已起跑（OSC 9;4;3 进度忙态即活证）
      await waitFor('TUI 起屏（OSC title 首写）', 60_000, () => count(out, '\x1b]0;') >= 1, getOut);
      await waitFor('后台会话 B 进忙态（OSC 9;4;3）', 30_000, () => count(out, '\x1b]9;4;3') >= 1, getOut);
      await sleep(300);

      // ctrl+d → 弹确认帧且不退出
      send('\x04');
      await waitFor('确认帧可见', 15_000, () => out.includes('退出并停止 1 个运行中任务？'), getOut);
      await sleep(600);
      expect(exited).toBe(false); // 修前红：直退

      // Esc → 面板收、仍在屏（输入 zqxv 回显落稿即正向证据）
      send('\x1b');
      await sleep(300);
      expect(exited).toBe(false);
      const beforeDraft = count(out, 'zqxv');
      send('zqxv');
      await waitFor('Esc 后仍在屏（草稿落框）', 10_000, () => count(out, 'zqxv') > beforeDraft, getOut);

      // 清稿后再次 ctrl+d → ↓ + Enter 选「停止任务并退出」→ 见「正在关闭…」并干净退 0
      send('\x03');
      await sleep(250);
      await sleep(900); // 越过 R94 守卫窗
      send('\x04');
      await waitFor('二次确认帧可见', 15_000, () => count(out, '退出并停止 1 个运行中任务？') >= 2, getOut);
      await sleep(200);
      send('\x1b[B'); // ↓ → 停止任务并退出
      await sleep(150);
      send('\r');
      await assertCleanExitRestored({ output: getOut, exited: exitedPromise, send });
      expect(out).toContain('正在关闭…');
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
  // (f) 探针路硬退复原：起屏后 SIGINT×2 → 出屏复原序列在场（回放适配器保持真终端身份——
  //     引擎与驱动的四处 instanceof 守卫可武装；通用包装器下探针路用户硬退后终端留在备屏与模式态）。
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

  /** 起生成脚本（python3 pty 中继 + `node --import tsx`）：返回输出面、退出面与输入通道 */
  function spawnProbeScript(
    lines: readonly string[],
    options: { readonly env?: Readonly<Record<string, string>>; readonly args?: readonly string[] } = {},
  ): {
    output: () => string;
    exited: Promise<number | null>;
    send: (bytes: string) => void;
  } {
    const scriptDir = makeTmpDir('tui-pty-probe-script-');
    const relayPath = join(scriptDir, 'pty-relay.py');
    const entryPath = join(scriptDir, 'probe-entry.mts');
    writeFileSync(relayPath, PTY_RELAY_PY);
    writeFileSync(entryPath, lines.join('\n'));
    const child = spawn(
      'python3',
      [relayPath, process.execPath, '--import', TSX_LOADER, entryPath, REPO_ROOT, ...(options.args ?? [])],
      {
        env: { ...process.env, TERM: 'xterm-256color', ...(options.env ?? {}) },
        cwd: scriptDir,
        // detached：中继自成进程组组长——afterEach 按组杀（见 killRelayGroup；孙进程真身 node 不成孤儿）
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    children.push(child);
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    return {
      output: () => out,
      exited: waitExit(child),
      send: (bytes) => {
        child.stdin.write(bytes);
      },
    };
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
      const hostEnv = { ...process.env };
      delete hostEnv.BERRY_AGENT_MODEL;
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
      const hostEnv = { ...process.env };
      delete hostEnv.BERRY_AGENT_MODEL;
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

/** 命令行含 `dir` 的进程（ps 行——测试基建自检用：按唯一临时目录路径数残留进程） */
function processesMentioning(dir: string): string[] {
  const listed = spawnSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' });
  return listed.stdout.split('\n').filter((line) => line.includes(dir));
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

describe('pty 中继父死清场（测试基建——中继的父进程消失后整组自尽，不留真身孤儿进程）', () => {
  // 背景（2026-12-05 落码冷读乙路 N12）：失败腿的 afterEach 只 SIGKILL python 中继，孙进程（真身
  // node）被过继给 PPID 1 长期存活——一次变异跑遗留 12 个真身进程 5 小时。两道修：① afterEach 按
  // 进程组杀（中继以 detached 起跑、自成组长——killRelayGroup）；② 中继看守父进程——父进程
  // （测试 worker）消失（ctrl+c / worker 被终止——afterEach 不跑）即整组自尽。本锁锁 ②。
  it.skipIf(!hasPtyRelay())(
    '中继被过继（父进程退出）后 3 秒内连同其子进程整组退出',
    async () => {
      const scriptDir = makeTmpDir('tui-pty-orphan-');
      const relayPath = join(scriptDir, 'pty-relay.py');
      const linger = join(scriptDir, 'linger.mjs'); // 长驻子进程（命令行含本目录唯一路径）
      const relayPidFile = join(scriptDir, 'relay.pid');
      writeFileSync(relayPath, PTY_RELAY_PY);
      writeFileSync(linger, 'setInterval(() => {}, 1000);\n');
      // 一次性父进程：与 spawnTuiEntry 同形以 detached 起中继，1.5 秒后自退——模拟测试 worker 消失
      const quitter = [
        `const { spawn } = require('node:child_process');`,
        `const fs = require('node:fs');`,
        `const child = spawn('python3', ${JSON.stringify([relayPath, process.execPath, linger])}, { detached: true, stdio: 'ignore' });`,
        `fs.writeFileSync(${JSON.stringify(relayPidFile)}, String(child.pid));`,
        `setTimeout(() => process.exit(0), 1500);`,
      ].join('\n');
      const parent = spawn(process.execPath, ['-e', quitter], { stdio: 'ignore' });
      const parentExit = new Promise<number | null>((resolve) => parent.on('exit', (code) => resolve(code)));
      expect(await exitWithTimeout(parentExit, 30_000, () => '')).toBe(0);
      const relayPid = Number(readFileSync(relayPidFile, 'utf8').trim());
      try {
        // 中继被过继给 PPID 1——应在下一轮循环（≤0.2s）察觉并整组自尽
        await waitFor(
          '中继与其子进程整组退出',
          15_000,
          () => processesMentioning(scriptDir).length === 0,
          () => `残留进程：\n${processesMentioning(scriptDir).join('\n')}`,
        );
      } finally {
        // 失败路径兜底：中继未自尽时按组清场（不留孤儿——本锁自身不得制造它要防的东西）
        try {
          process.kill(-relayPid, 'SIGKILL');
        } catch {
          // 组已不在
        }
      }
    },
    60_000,
  );

  it.skipIf(!hasPtyRelay())(
    '清场助手按进程组杀：杀后中继与其子进程均不残留（只杀中继会留子进程孤儿）',
    async () => {
      // 中继（python3）→ 子进程（node 长驻）同组：中继以 detached 起跑、自成组长——与本文件四处
      // 中继起跑同形（detached 位另有源码结构锁）
      const dir = makeTmpDir('tui-pty-groupkill-');
      const relayPath = join(dir, 'pty-relay.py');
      const linger = join(dir, 'linger.mjs');
      writeFileSync(relayPath, PTY_RELAY_PY);
      writeFileSync(linger, 'setInterval(() => {}, 1000);\n');
      const handle = spawn('python3', [relayPath, process.execPath, linger], {
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      }) as ChildProcessWithoutNullStreams;
      children.push(handle);
      try {
        await waitFor(
          '中继与子进程起跑',
          30_000,
          () => processesMentioning(dir).length >= 2,
          () => `在册进程：\n${processesMentioning(dir).join('\n')}`,
        );
        killRelayGroup(handle);
        await waitFor(
          '中继与子进程整组退出',
          15_000,
          () => processesMentioning(dir).length === 0,
          () => `残留进程：\n${processesMentioning(dir).join('\n')}`,
        );
      } finally {
        // 失败路径兜底：按路径逐个清（不留孤儿——本锁自身不得制造它要防的东西）
        sweepProcessesMentioning(dir);
      }
      // 结构锁：本文件每处管道形中继起跑（`stdio: ['pipe', 'pipe', 'pipe']`）都紧跟 `detached: true,`
      //（自成组长——组杀的前提）；四处产线起跑位 + 本锁自身一处，逐一对应
      const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
      const pipeSpawns = source.match(/stdio: \['pipe', 'pipe', 'pipe'\],/g)?.length ?? 0;
      const detachedPipeSpawns =
        source.match(/^( *)detached: true,\n\1stdio: \['pipe', 'pipe', 'pipe'\],/gm)?.length ?? 0;
      expect(pipeSpawns).toBeGreaterThanOrEqual(5);
      expect(detachedPipeSpawns).toBe(pipeSpawns);
    },
    60_000,
  );
});
