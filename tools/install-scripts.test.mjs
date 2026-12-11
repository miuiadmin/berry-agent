import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// 依赖树安装脚本面回归锁——README「零安装脚本 / --ignore-scripts 等价」承诺的防再犯件。
//
// 背景（2026-09-20 实证归档）：npm 11.16 起对「带安装脚本的依赖」打 allow-scripts
// 警、npm 12 起默认跳过未批准脚本。本仓公开 README 承诺 `--ignore-scripts` 安装
// 行为完全一致，其成立前提 = 依赖树中不存在「真需要安装脚本」的包：
// - protobufjs 的 postinstall 只打赞助横幅；
// - better-sqlite3 为 prebuildify 形（预编译 .node 随包分发、零 install 脚本）；
// - @google/genai 自 3.x 起（pi-ai 1.7.0 传递引入）无任何安装脚本——2.x 时代的字面
//   no-op preinstall 随大版本消失，2026-12-01 由「双向恰等」锁抓出陈旧白名单项后
//   移出（收紧方向：承诺面更小，不是放宽）。
// 若未来依赖树混入需现场编译/下载的原生件，此锁必红——届时要么修订 README 承诺，
// 要么换依赖，不是简单放宽白名单了事。
//
// prod 树判据 = lock v3 条目无 dev 旗标（devDependencies 不随 `npm install
// berry-agent` 下发给消费者，esbuild/fsevents 等工具链脚本不在承诺面内）。

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/** 已审定的「带安装脚本但属 no-op」prod 树包（跳过零功能差——出处见头注）。 */
const NO_OP_SCRIPTED_PROD_PACKAGES = ['node_modules/protobufjs']; // postinstall: 赞助横幅打印（node scripts/postinstall）

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
}

test('根包自身零安装钩（preinstall/install/postinstall 均缺席）', () => {
  const scripts = readJson('package.json').scripts ?? {};
  const hooks = Object.keys(scripts).filter((k) => /^(preinstall|install|postinstall)$/.test(k));
  expect(hooks, '根包不得携带任何安装期脚本钩').toEqual([]);
});

test('prod 树带安装脚本的包恰等于已审定 no-op 白名单（双向恰等）', () => {
  const lock = readJson('package-lock.json');
  const offenders = Object.entries(lock.packages ?? {})
    .filter(([key, info]) => key !== '' && info.hasInstallScript === true && !info.dev)
    .map(([key]) => key)
    .sort();
  expect(offenders, '新混入的脚本包须先审定（no-op 证据）或换依赖——README --ignore-scripts 承诺在肩').toEqual(
    [...NO_OP_SCRIPTED_PROD_PACKAGES].sort(),
  );
});

test('better-sqlite3 零安装脚本旗标（prebuildify 形——原生件核心承诺）', () => {
  const lock = readJson('package-lock.json');
  const entry = lock.packages?.['node_modules/better-sqlite3'];
  expect(entry, 'lock 中应有 better-sqlite3 条目').toBeTruthy();
  expect(entry.hasInstallScript, 'better-sqlite3 须保持 prebuildify 形（升级换代时此红 = 承诺破位需复审）').not.toBe(
    true,
  );
});

test('shell 脚本变量展开后不紧跟多字节字符（bash 3.2 吞字节陷阱）', () => {
  // 2026-12-11 CI macOS-26 腿实证：bash 3.2.57 把 `$data_dir（` 中全角括号的
  // 首字节并进变量名——`set -u` 下报 `data_dir<乱码>: unbound variable` 退 1；
  // 本机与 ubuntu 腿不复现（不同 bash 构建/字节解析路径）。故修法 = 变量一律
  // 用 `${var}` 显式定界。此锁防再犯：扫两份安装脚本的执行行（注释行不执行不查）。
  const offenders = [];
  for (const rel of ['scripts/install.sh', 'scripts/uninstall.sh']) {
    const lines = readFileSync(path.join(repoRoot, rel), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*#/.test(line)) return; // 注释行不执行
      // `$name` / `$1` 后紧跟非 ASCII 字节（含全角标点）——变量名与字符边界靠字节猜
      if (/\$([A-Za-z_][A-Za-z0-9_]*|[0-9])[^\x00-\x7F]/.test(line)) {
        offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  expect(offenders, '用 ${var} 显式定界（bash 3.2 多字节变量名陷阱）').toEqual([]);
});

// 卸载脚本的数据目录解析回归锁（2026-12-11 遗漏审计批）：
// 宿主各入口都收 --data-dir（全入口通用旗标，优先于 BERRY_AGENT_DATA_DIR），
// 卸载脚本原先只读 env——换过目录的用户按默认路径清理会扑空、数据留在原地
// 而脚本报「无需清理」。修前红：本测试在旧脚本上「--data-dir 优先」用例必红
// （实际清理的是默认目录、临时目录仍在）。
test('uninstall.sh 数据目录解析与宿主同序（--data-dir 优先 / env 兜底 / 缺值用法错）', () => {
  const script = path.join(repoRoot, 'scripts/uninstall.sh');
  const root = mkdtempSync(path.join(tmpdir(), 'berry-uninstall-'));
  // PATH 收窄到系统目录：确保 command -v berry / berry-agent 不命中真实全局
  // 安装（本测试只验解析与确认段，绝不碰真装机/真数据目录）。
  const baseEnv = { ...process.env, HOME: root, PATH: '/usr/bin:/bin' };
  delete baseEnv.BERRY_AGENT_DATA_DIR;
  const makeDir = (name) => {
    const dir = path.join(root, name);
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  const run = (args, input, env = baseEnv) => spawnSync('/bin/sh', [script, ...args], { env, input, encoding: 'utf8' });
  // 退出码断言带子进程现场（status/signal/error + 双流）——CI 无终端，
  // 裸状态码对不上时无从定位（2026-12-11 macOS-26 腿实测：确认 n 用例
  // 退 1 而本机/ubuntu 全绿，现场进错文可直接读出脚本实际走了哪一支）。
  const assertStatus = (result, want, label) => {
    if (result.status !== want) {
      throw new Error(
        `${label} 退出码 ${result.status} ≠ ${want}（signal=${result.signal ?? '无'}，error=${result.error ?? '无'}）\n` +
          `stderr=${JSON.stringify(result.stderr)}\nstdout=${JSON.stringify(result.stdout)}`,
      );
    }
  };
  try {
    // ① --data-dir 优先于 env：确认 y 即删除点名目录
    const byFlag = makeDir('by-flag');
    const r1 = run(['--data-dir', byFlag], 'y\n');
    assertStatus(r1, 0, '① --data-dir 优先');
    expect(existsSync(byFlag)).toBe(false);

    // ② 确认 n 保留点名目录
    const keep = makeDir('keep');
    const r2 = run(['--data-dir', keep], 'n\n');
    assertStatus(r2, 0, '② 确认 n 保留');
    expect(existsSync(keep)).toBe(true);

    // ③ 无旗标时 env 兜底不回归
    const byEnv = makeDir('by-env');
    const r3 = run([], 'y\n', { ...baseEnv, BERRY_AGENT_DATA_DIR: byEnv });
    assertStatus(r3, 0, '③ env 兜底');
    expect(existsSync(byEnv)).toBe(false);

    // ④ 缺值 / 以 -- 起头的值 / 未知参数 = 用法错退 2（与宿主 CLI 同判）
    expect(run(['--data-dir'], '').status).toBe(2);
    expect(run(['--data-dir', '--oops'], '').status).toBe(2);
    expect(run(['--bogus'], '').status).toBe(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
