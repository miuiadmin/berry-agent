/**
 * engine — 引擎硬退终端态复原真 pty 锁（07 篇引擎节件 5 终端态复原钩子条款）。
 *
 * 标的：Engine 进屏写 ENTER_MODES（光标藏 + 粘贴开 + kitty 推栈 + alt-screen
 * 形态含备屏 1049h），持屏窗内 fatal exit(1) 不经 dispose（LEAVE_MODES 不写）
 * ——用户被留在死模式态：shell 不可见、粘贴开着、kitty 栈被推，直到外部手动
 * 复原。修法 = 引擎 start/resume 武装 process exit 复位钩子、suspend/dispose
 * 解除（仅真 ProcessTerminalIO——注入 io 零污染）。
 *
 * 为什么必须真 pty：模式态是写字节开启的设备态，非 TTY 复现不了（stdin.isTTY
 * 检查会拦 raw、协议应答无处来）。python3 pty 中继挂真终端，子进程以 tsx 起
 * 真 Engine（缺省 ProcessTerminalIO——io 不注入 = 真身）。
 *
 * 三腿（字节计数判据）：
 * - graceful 对照腿（alt-screen）：dispose 后退——LEAVE_MODES 自写（1049l
 *   在场），验收计数法本身能看见出屏写（防坏计数法假绿）；
 * - fatal 腿（alt-screen）：进屏后直接 process.exit(1)——修前 1049l / kitty
 *   弹栈零在场（红：死模式态残留），修后复原钩子补位；
 * - fatal 腿（inline 缺省形态）：恒无 1049 进出（主屏形态不碰备屏）+ kitty
 *   弹栈仍须在场（复原钩子与形态正交）。
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/* ---------------- pty 基建（python3 标准库——零新增 npm 依赖） ---------------- */

/** 仓内 tsx CLI（src/channels/engine → 上三级 = 仓根——子进程以 tsx 转译真源码形态起跑） */
const TSX_CLI = fileURLToPath(new URL('../../../node_modules/tsx/dist/cli.mjs', import.meta.url));
/** 引擎源路径（子脚本经 cfg 注入 import——脚本自身在临时目录无相对链） */
const ENGINE_TS = fileURLToPath(new URL('./engine.ts', import.meta.url));

/** 临时目录（realpath 防 macOS /var 符号链） */
function makeTmpDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(realpathSync(tmpdir()), prefix)));
}

/** 子进程登记簿（afterEach 兜杀——测试失败路径不留孤儿进程） */
const children: ChildProcessWithoutNullStreams[] = [];

/**
 * 按进程组杀：本文件的中继以 `detached` 起跑、自成组长，tsx CLI 包装层与真身同组。只杀中继会让孙进程
 * 被过继给 PPID 1 长期存活（2026-12-05 落码冷读甲路 N13 同类位——host 侧 `tui-entry.pty.test.ts`
 * 同日先修并行为锁定看守本体；本文件取同组形：无真挂起腿，不拆真身进程组）。组已不在（正常退场）即无事。
 */
function killRelayGroup(child: ChildProcessWithoutNullStreams): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // 组已不在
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

/**
 * pty 中继脚本（python3 标准库 pty——真 TTY 从端挂子进程，字节全量中继）。argv：[1] 属主（测试 worker）
 * pid、其余 = 真身 argv。两道清场保障（2026-12-05 落码冷读甲路 N13 同类位）：属主看守——属主消失即
 * 整组自尽；退场兜底——异常退场形经 `finally` 整组自尽（正常收尾不触发——真身可能仍在退场途中，交
 * `child.wait` 收尸）；退出码路径不变（透传真身退出码）。
 */
const PTY_RELAY_PY = `import os, pty, select, signal, struct, fcntl, termios, subprocess, sys
argv = sys.argv[1:]
owner = int(argv.pop(0))
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 24, 80, 0, 0))
child = subprocess.Popen(argv, stdin=slave, stdout=slave, stderr=slave, close_fds=True)
os.close(slave)
def die_with_owner():
    # 属主（测试 worker，argv[1] 显式传入）消失（ctrl+c / worker 被终止——afterEach 不跑）：整组自尽——
    # 真身与中继同组（自查 getppid 不取：父在起跑前已退时查到的是 1，永不触发）
    if os.getppid() != owner:
        os.killpg(os.getpgrp(), signal.SIGKILL)
out = sys.stdout.buffer
finished = False
try:
    while True:
        die_with_owner()
        if child.poll() is not None:
            break
        try:
            ready, _, _ = select.select([master], [], [], 0.2)
        except OSError:
            break
        if ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                break
            if not data:
                break  # EOF——从端已全体关闭（Linux 上同形为 EIO：两平台同路在此收尾，不等真身真退）
            out.write(data)
            out.flush()
    while True:
        try:
            data = os.read(master, 65536)
        except OSError:
            break
        if not data:
            break
        out.write(data)
    finished = True
finally:
    # 异常退场（stdout 管道断等）兜底：真身仍在则整组自尽——不留孤儿。正常收尾不杀：排空循环因 master 读
    # EIO 结束时真身可能仍在退场途中（Linux 上子进程关 stdio 后 master 读即 EIO，先于真退收尸）——杀了
    # 会连中继一起带走、退出码折成信号死；真身交下方 child.wait 收尸
    if not finished and child.poll() is None:
        os.killpg(os.getpgrp(), signal.SIGKILL)
# 收尾必须显式收尸：排空循环 break 时 child 可能尚未被 reap（Linux 上 child 关
# stdio 后 master 读即 EIO——relay 先于子进程真退收尸），returncode=None 被
# or-0 折成 0 吞掉真退出码（CI run 34604785581 两 fatal 腿 0≠1 红的根因；
# macOS 时序侥幸恒绿）。未收尸 fail-loud 折非零，不冒充成功。
try:
    child.wait(timeout=30)
except subprocess.TimeoutExpired:
    child.kill()
    child.wait()
sys.exit(child.returncode if child.returncode is not None else 1)
`;

/** 命令行含 `dir` 的进程（ps 行——清场锁自检用：按唯一临时目录路径数残留进程；ps 跑不成即抛——不读成「零残留」） */
function processesMentioning(dir: string): string[] {
  const listed = spawnSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' });
  if (listed.error !== undefined || listed.status !== 0) {
    throw new Error(`ps 不可用（${listed.error?.message ?? `exit ${listed.status}`}）——进程残留判据不可得`);
  }
  return (listed.stdout ?? '').split('\n').filter((line) => line.includes(dir));
}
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
 * 复原锁子脚本：真 Engine + 缺省 ProcessTerminalIO（io 不注入 = 真身——复原
 * 钩子只对真 io 武装）。cfg 两轴：mode（graceful 走 dispose 正常出屏对照腿 /
 * fatal 进屏后直接 process.exit(1) 硬退腿）+ screen（alt-screen 验 1049 对称 /
 * inline 缺省验不碰备屏）。
 */
const PTY_CHILD_SCRIPT = `// cfg 经末位 argv 注入（JSON 串）：mode + screen + 引擎源路径
import { closeSync } from 'node:fs';
const cfg = JSON.parse(process.argv[process.argv.length - 1]);
const { Engine } = await import(cfg.enginePath);
const engine = new Engine({ screen: cfg.screen }); // io 不注入 = 真 ProcessTerminalIO（pty 从端）
// 最小渲染树根（空渲染——本锁只验终端设备态，不验渲染内容）
engine.start({ measure: () => 1, render() {} });
process.stdout.write('PROBE_READY\\n');
if (cfg.mode === 'close-then-exit') {
  // 正常收尾不误杀回归锁：先关 stdio（中继侧 master 读随即 EIO——排空循环先于真身真退收尾），1.5s 后才退 0
  for (const fd of [0, 1, 2]) closeSync(fd);
  setTimeout(() => process.exit(0), 1500);
}
if (cfg.mode === 'linger') {
  // 异常退场兜底腿：长驻并周期写出——中继 stdout 读端关闭后，下一次写出即 BrokenPipeError
  setInterval(() => process.stdout.write('tick\\n'), 200);
} else
setTimeout(() => {
  if (cfg.mode === 'graceful') {
    // 对照腿：正常出屏——dispose 自写 LEAVE_MODES（1049l 必须在场）
    engine.dispose();
    process.exit(0);
  }
  // fatal 腿：硬退——'exit' 钩子是唯一兜底位；零 dispose
  process.exit(1);
}, 1500);
`;

describe('引擎硬退终端态复原真 pty 锁（07 引擎节终端态复原钩子条款）', () => {
  /** 起锁子进程：python3 pty 中继 → tsx 起子脚本（真 TTY stdio），输出全收 */
  function spawnLock(
    mode: 'graceful' | 'fatal' | 'close-then-exit' | 'linger',
    screen: 'inline' | 'alt-screen',
  ): {
    output: () => string;
    exited: Promise<number | null>;
    /** 中继脚本所在临时目录（命令行含该路径——清场锁数残留进程用） */
    scriptDir: string;
  } {
    const scriptDir = makeTmpDir('engine-restore-script-');
    const scriptPath = join(scriptDir, 'child.mts');
    const relayPath = join(scriptDir, 'pty-relay.py');
    writeFileSync(scriptPath, PTY_CHILD_SCRIPT);
    writeFileSync(relayPath, PTY_RELAY_PY);
    const cfg = { mode, screen, enginePath: ENGINE_TS };
    const child = spawn(
      'python3',
      [relayPath, String(process.pid), process.execPath, TSX_CLI, scriptPath, JSON.stringify(cfg)],
      {
        env: { ...process.env, BERRY_AGENT_LOG_LEVEL: 'silent' },
        cwd: scriptDir,
        // detached：中继自成进程组组长——afterEach 按组杀（见 killRelayGroup；孙进程真身不成孤儿）
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    ) as ChildProcessWithoutNullStreams;
    children.push(child);
    const chunks: string[] = [];
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => chunks.push(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => chunks.push(chunk)); // tsx 报错混收——诊断现场
    return { output: () => chunks.join(''), exited: waitExit(child), scriptDir };
  }

  /** 终端序列计数（字节级判据） */
  const count = (out: string, seq: string): number => out.split(seq).length - 1;

  it.skipIf(!hasPtyRelay())(
    'graceful 对照腿（alt-screen）：dispose 出屏写在场（1049l + kitty 弹栈 ≥1——计数法有效性的活证）',
    async () => {
      const lock = spawnLock('graceful', 'alt-screen');
      await waitFor('引擎进屏（PROBE_READY）', 45_000, () => lock.output().includes('PROBE_READY'), lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
      const out = lock.output();
      // 进屏确实开了备屏（判据前提：数的是「出屏」不是「从未进屏」）
      expect(count(out, '\x1b[?1049h')).toBeGreaterThanOrEqual(1);
      // dispose 单源出屏在场——修前修后都必须绿（否则计数法坏 = fatal 腿假绿）
      expect(count(out, '\x1b[?1049l')).toBeGreaterThanOrEqual(1);
      expect(count(out, '\x1b[<u')).toBeGreaterThanOrEqual(1);
    },
  );

  it.skipIf(!hasPtyRelay())(
    '正常收尾不误杀：真身先关 stdio、1.5s 后才退（退 0）——中继透传 0（兜底只在异常退场形触发，不连中继一起杀）',
    async () => {
      // CI Linux 实红回归锁（2026-12-05）：兜底若把「排空循环因 master 读 EIO 结束、真身仍在退场途中」当异常形，
      // 会整组自尽——中继自身退出码折成信号死（null）。本腿把该窗放大成确定性的 1.5s
      const lock = spawnLock('close-then-exit', 'inline');
      await waitFor('引擎进屏（PROBE_READY）', 45_000, () => lock.output().includes('PROBE_READY'), lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(0);
    },
  );

  it.skipIf(!hasPtyRelay() || !hasPs())(
    '异常退场兜底：中继 stdout 管道断 → 中继 finally 整组自尽（信号死），真身不残留',
    async () => {
      // 兜底只在该触发时触发：中继 stdout 读端关闭 → 周期写出即 BrokenPipeError → finally（finished 仍为 False）
      // 整组自尽。兜底句被撤 / finished 未先于 try 定义都会让中继带着真身各自逃生（中继退非零码、真身残留）
      const lock = spawnLock('linger', 'inline');
      const listing = (): string => `在册进程：\n${processesMentioning(lock.scriptDir).join('\n')}`;
      try {
        await waitFor('引擎进屏（PROBE_READY）', 45_000, () => lock.output().includes('PROBE_READY'), lock.output);
        const relay = children[children.length - 1];
        expect(relay).toBeDefined();
        relay!.stdout.destroy(); // 读端关闭——中继下一次写出即 BrokenPipeError
        expect(await exitWithTimeout(lock.exited, 30_000, lock.output)).toBeNull(); // 整组 SIGKILL——信号死，非异常上抛的退出码
        await waitFor('中继与真身整组退出', 15_000, () => processesMentioning(lock.scriptDir).length === 0, listing);
      } finally {
        // 失败路径兜底：按路径逐个清（不留孤儿——本锁自身不得制造它要防的东西）
        for (const line of processesMentioning(lock.scriptDir)) {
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
    },
  );

  it.skipIf(!hasPtyRelay())(
    'fatal 硬退腿（alt-screen）：exit(1) 复原钩子补位（修前 1049l / kitty 弹栈零在场 = 死模式态红）',
    async () => {
      const lock = spawnLock('fatal', 'alt-screen');
      await waitFor('引擎进屏（PROBE_READY）', 45_000, () => lock.output().includes('PROBE_READY'), lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(1); // 硬退退出码透传（复原不吞退出码）
      const out = lock.output();
      // 进屏写在场（引擎真武装了终端——判据前提）
      expect(count(out, '\x1b[?1049h')).toBeGreaterThanOrEqual(1);
      // 出屏写必须在场：修前这两行全 0（dispose 不经、'exit' 钩子不存在 = 死模式态）
      expect(count(out, '\x1b[?1049l')).toBeGreaterThanOrEqual(1); // 备屏出（回主屏）
      expect(count(out, '\x1b[<u')).toBeGreaterThanOrEqual(1); // kitty 键盘协议弹栈
    },
  );

  it.skipIf(!hasPtyRelay())(
    'fatal 硬退腿（inline 缺省形态）：恒不碰备屏（1049 零进出）+ kitty 弹栈复原仍须在场',
    async () => {
      const lock = spawnLock('fatal', 'inline');
      await waitFor('引擎进屏（PROBE_READY）', 45_000, () => lock.output().includes('PROBE_READY'), lock.output);
      const code = await exitWithTimeout(lock.exited, 30_000, lock.output);
      expect(code).toBe(1);
      const out = lock.output();
      // inline 主屏形态恒无 1049 进出（双形态执法——不进备屏是主屏形态的结构性义务）
      expect(count(out, '\x1b[?1049h')).toBe(0);
      expect(count(out, '\x1b[?1049l')).toBe(0);
      // 复原钩子与形态正交：粘贴关 + 光标显 + kitty 弹栈仍须在场
      expect(count(out, '\x1b[<u')).toBeGreaterThanOrEqual(1);
      expect(count(out, '\x1b[?2004l')).toBeGreaterThanOrEqual(1);
      expect(count(out, '\x1b[?25h')).toBeGreaterThanOrEqual(1);
    },
  );
});

describe('pty 中继清场结构锁（测试基建——失败腿与 worker 消失均不留真身孤儿）', () => {
  it('中继以 detached 起跑、显式带属主 pid；中继串内属主看守与退场兜底在场', () => {
    // 看守与兜底的行为锁在 host 侧 `tui-entry.pty.test.ts`（同一看守形）；此处钉住本文件不被回退成
    // 「只杀中继」形（2026-12-05 落码冷读甲路 N13 同类位）
    expect(PTY_RELAY_PY).toContain('owner = int(argv.pop(0))');
    expect(PTY_RELAY_PY.split('die_with_owner()').length - 1).toBe(2); // 定义一处 + 循环顶一处
    expect(PTY_RELAY_PY).toContain('if os.getppid() != owner:'); // 看守判据本体——函数体改恒假即红
    // 正常收尾不误杀（CI Linux 实红回归）：`finished` 先于 try 置 False、排空后置 True、finally 只在未完成时兜底——
    // 排空循环因 master 读 EIO 结束时真身可能仍在退场途中（Linux 上子进程关 stdio 后 master 读即 EIO，先于真退收尸）
    const finishedInitAt = PTY_RELAY_PY.indexOf('finished = False');
    expect(finishedInitAt).toBeGreaterThan(0); // 缺位时 indexOf 得 -1——「-1 < x」恒真，须先钉在场
    expect(finishedInitAt).toBeLessThan(PTY_RELAY_PY.indexOf('try:\n    while True:'));
    expect(PTY_RELAY_PY).toContain('    finished = True\nfinally:');
    expect(PTY_RELAY_PY).toMatch(
      /finally:\n( {4}#[^\n]*\n)+ {4}if not finished and child\.poll\(\) is None:\n {8}os\.killpg\(os\.getpgrp\(\), signal\.SIGKILL\)/,
    );
    // 只查本结构锁 describe 之前的源码段——锁自身的期望串字面量不得自证（起跑位被改坏时字面量还在）
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf8').split("describe('pty 中继清场结构锁")[0] ?? '';
    // detached 紧跟管道 stdio（中继自成组长——组杀与看守自尽的前提）；起跑位显式带属主 pid
    expect(source.match(/^( *)detached: true,\n\1stdio: \['pipe', 'pipe', 'pipe'\],/gm)?.length ?? 0).toBe(1);
    expect(source).toContain('[relayPath, String(process.pid), ');
    // afterEach 走组杀而非只杀中继
    expect(source).toContain('killRelayGroup(child);');
    expect(source).not.toMatch(/child\.kill\('SIGKILL'\)/);
  });
});
