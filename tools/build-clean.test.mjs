import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isInside } from './mark-bin-executable.mjs';
import { SPAWN_SYNC_CAP } from './spawn-sync-cap.mjs';

/**
 * build 链恒清回归锁（2026-10-18 批次 4 裁决一；立题档（已迁
 * 设计文档/.agents/plans/2026-10-16-core件迁plugins目录.md）批次 4）——④迁移批 ROUTE A rootDir 仓根化（产物
 * dist/src/** + dist/plugins/** 双区布局）后，增量 tsc 构建会留旧布局孤儿
 * 目录静默混入发布物（本地 dist alias 用户零感知拿到混布局），根治 =
 * build 脚本前置恒清各包 dist（正确性优先、每次全量重建；dev 路径 tsc
 * watch 不挂在 build 脚本上、不受影响）。
 *
 * 两腿锁（缺恒清时机械腿先红——build 串抽不出清命令即修前红形态）：
 * - 机械腿：package.json build 串真含清命令、且序在一切写 dist 步之前
 *   （root build：先于 build:webui〔vite 向 dist 写 SPA〕与 tsc；root
 *   build:sdk 与 SDK 包 build：先于各自 tsc——清在写后即无效）；形限
 *   node -e rmSync（可移植律：npm script 内 rm -rf 在 Windows 不通）。
 * - 行为腿：从 build 串原样抽出 node -e 清命令、真跑于种子孤儿夹具
 *   （spawn 形与 npm script 同形——不手工复刻清逻辑，锁的是命令字面
 *   本身真能删孤儿；旁观源码存活证清射界恰为 dist、不误伤源码面）。
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** 读包描述符（JSON 真解析——锁真源，不锁字符串快照） */
function readPkg(rel) {
  return JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8'));
}

/** 从 npm script 串抽出 node -e 清命令源码（无即 null——机械腿红位） */
function extractClean(script) {
  const m = /node -e "([^"]+)"/.exec(script);
  return m ? m[1] : null;
}

/** 断言清命令形：rmSync 目标目录 + recursive/force 双开关（force 兜缺席不炸） */
function assertCleanShape(clean, target) {
  expect(clean).toContain(`rmSync('${target}'`);
  expect(clean).toContain('recursive:true');
  expect(clean).toContain('force:true');
}

describe('build 链恒清——机械腿（build 串含清前缀且序在最前）', () => {
  it('root build：恒清仓根 dist 前置于 build:webui 与 tsc（两步都向 dist 写——清必须更前）', () => {
    const build = readPkg('package.json').scripts.build;
    expect(build).not.toContain('rm -rf');
    const clean = extractClean(build);
    expect(clean).not.toBeNull();
    assertCleanShape(clean, 'dist');
    const cleanIdx = build.indexOf('node -e ');
    expect(cleanIdx).toBeGreaterThanOrEqual(0);
    expect(cleanIdx).toBeLessThan(build.indexOf('build:webui'));
    expect(cleanIdx).toBeLessThan(build.indexOf('tsc '));
  });

  it('root build:sdk：恒清 SDK 包内 dist（相对仓根全路径）前置于 tsc', () => {
    const script = readPkg('package.json').scripts['build:sdk'];
    expect(script).not.toContain('rm -rf');
    const clean = extractClean(script);
    expect(clean).not.toBeNull();
    // cwd = 仓根（root 侧包装脚本）——目标须相对仓根全路径，防误清仓顶 dist
    assertCleanShape(clean, 'packages/berry-agent-sdk/dist');
    expect(script.indexOf('node -e ')).toBeLessThan(script.indexOf('tsc '));
  });

  it('SDK 包 build：恒清包内 dist（cwd = 包目录的相对形）前置于 tsc', () => {
    const build = readPkg('packages/berry-agent-sdk/package.json').scripts.build;
    expect(build).not.toContain('rm -rf');
    const clean = extractClean(build);
    expect(clean).not.toBeNull();
    assertCleanShape(clean, 'dist');
    expect(build.indexOf('node -e ')).toBeLessThan(build.indexOf('tsc '));
  });
});

describe('build 链恒清——行为腿（清命令字面真能删种子孤儿）', () => {
  /**
   * 夹具真跑清命令：种子孤儿树 + 旁观源码，spawn node -e（argv 直传不经
   * shell——与 npm script 同一求值面），cwd 即该脚本的包根语义位；回执
   * 退出码 + 孤儿删否 + 旁观存否。
   */
  function runClean(cleanCode, seedRels, orphanRel, bystanderRel) {
    const root = mkdtempSync(join(tmpdir(), 'build-clean-test-'));
    try {
      for (const rel of seedRels) {
        const p = join(root, rel);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, 'x\n');
      }
      const r = spawnSync(process.execPath, ['-e', cleanCode], { cwd: root, encoding: 'utf8', ...SPAWN_SYNC_CAP });
      return {
        status: r.status ?? -1,
        orphanGone: !existsSync(join(root, orphanRel)),
        bystanderKept: existsSync(join(root, bystanderRel)),
        stderr: (r.stderr ?? '').trim(),
      };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('root build 清命令：删旧布局孤儿（dist/src/<已迁件>/）且不伤仓内源码', () => {
    const clean = extractClean(readPkg('package.json').scripts.build);
    expect(clean).not.toBeNull();
    const r = runClean(
      clean,
      ['dist/src/browser/orphan.js', 'dist/src/host/main.js', 'src/host/main.ts'],
      'dist/src/browser/orphan.js',
      'src/host/main.ts',
    );
    expect(r.status).toBe(0);
    expect(r.orphanGone).toBe(true);
    expect(r.bystanderKept).toBe(true);
  });

  it('root build:sdk 清命令：删 SDK 侧孤儿（dist/src/sdk——实见孤儿形）且不伤包源码', () => {
    const clean = extractClean(readPkg('package.json').scripts['build:sdk']);
    expect(clean).not.toBeNull();
    const r = runClean(
      clean,
      ['packages/berry-agent-sdk/dist/src/sdk/orphan.js', 'packages/berry-agent-sdk/src/index.ts'],
      'packages/berry-agent-sdk/dist/src/sdk/orphan.js',
      'packages/berry-agent-sdk/src/index.ts',
    );
    expect(r.status).toBe(0);
    expect(r.orphanGone).toBe(true);
    expect(r.bystanderKept).toBe(true);
  });

  it('SDK 包 build 清命令：cwd 包目录语义下删包内 dist 孤儿且不伤 src', () => {
    const clean = extractClean(readPkg('packages/berry-agent-sdk/package.json').scripts.build);
    expect(clean).not.toBeNull();
    const r = runClean(clean, ['dist/src/sdk/orphan.js', 'src/index.ts'], 'dist/src/sdk/orphan.js', 'src/index.ts');
    expect(r.status).toBe(0);
    expect(r.orphanGone).toBe(true);
    expect(r.bystanderKept).toBe(true);
  });
});

/**
 * build 链 bin 可执行位（07 篇 §8.3 契约 3——2026-12-02 码面勘正）：规范原句
 * 「bin 入口 shebang + 执行位随 build 链打进产物」此前只兑现了前半——build 链
 * 恒清 dist 后入口脚本每次新建，tsc 以缺省建文件模式（0666 & ~umask，与源
 * 文件模式无关）落盘、不带可执行位，装机形态靠 npm 安装期建 bin 链接时补
 * 一次；npm link / 源码检出形态下重建后 PATH 上的命令直接 EACCES
 * （2026-12-02 实发）。
 *
 * 两腿锁（修前红形态：build 串抽不出尾步即机械腿红；工具缺席即行为腿红）：
 * - 机械腿：root build 串含 mark-bin-executable 尾步，且晚于 tsc（入口脚本
 *   须先产出）与 build-meta（链尾）；本仓 bin 目标全在构建产物目录 dist/ 内
 *   （判定与工具同一函数 isInside——不另写一套前缀判法）；规范前半句（入口
 *   脚本带 shebang——tsc 保真）一并锁住。
 * - 行为腿：真工具对夹具包根加位（spawn 形——env 指根，与 npm script 同一
 *   求值面）；定值 0755 不随构建机 umask 变；目标越出 dist/ / 缺席 / 非普通
 *   文件即炸且不误加位；无 bin 零动作；经符号链接路径调用工具仍真执行
 *   （CLI 守卫不静默跳过——含 --preserve-symlinks-main 形）。
 */
describe('build 链 bin 可执行位——机械腿（build 串含尾步且序在 tsc 之后）', () => {
  it('root build：含 mark-bin-executable 尾步，晚于 tsc（入口脚本须先产出）与 build-meta（链尾）', () => {
    const build = readPkg('package.json').scripts.build;
    const step = build.indexOf('node tools/mark-bin-executable.mjs');
    expect(step).toBeGreaterThanOrEqual(0);
    expect(step).toBeGreaterThan(build.indexOf('tsc '));
    expect(step).toBeGreaterThan(build.indexOf('node tools/build-meta.mjs'));
  });

  it('本仓 bin 目标全在构建产物目录 dist/ 内（尾步的射界——越界即工具炸，仓内源码不被 chmod）', () => {
    const bin = readPkg('package.json').bin;
    expect(typeof bin).toBe('object');
    const targets = Object.values(bin);
    expect(targets.length).toBeGreaterThan(0);
    // 与工具同一判定（isInside）：`./dist/…`、`dist/…`、绝对路径落在 dist 内都算「内」——
    // 按字面前缀判会对合法写法假红
    const distRoot = resolve(REPO_ROOT, 'dist');
    for (const target of targets) {
      expect(isInside(distRoot, resolve(REPO_ROOT, target)), target).toBe(true);
    }
  });

  it('规范前半句：入口脚本带 shebang（tsc 保真进产物——PATH 上的命令靠它选解释器）', () => {
    const firstLine = readFileSync(join(REPO_ROOT, 'src/host/main.ts'), 'utf8').split('\n')[0];
    expect(firstLine).toBe('#!/usr/bin/env node');
  });
});

describe('build 链 bin 可执行位——行为腿（真工具对夹具加位 / 越界·缺席·非普通文件即炸）', () => {
  const TOOL = join(REPO_ROOT, 'tools', 'mark-bin-executable.mjs');

  /**
   * 夹具真跑工具：包描述符 + 以 0644 落盘的入口脚本（修前形——tsc 新建产物
   * 的缺省模式），spawn 真工具（env 指夹具根——与 npm script 同一求值面）；
   * 回执退出码 + 各文件模式。
   */
  function runMark(pkg, files, spawnOver = {}) {
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
      for (const rel of files) {
        mkdirSync(dirname(join(root, rel)), { recursive: true });
        writeFileSync(join(root, rel), '#!/usr/bin/env node\n');
        chmodSync(join(root, rel), 0o644); // umask 无关化：显式落 0644（新建产物的缺省形）
      }
      const r = spawnSync(process.execPath, [TOOL], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, MARK_BIN_ROOT: root },
        ...SPAWN_SYNC_CAP,
        ...spawnOver,
      });
      return {
        status: r.status ?? -1,
        stdout: r.stdout ?? '',
        stderr: r.stderr ?? '',
        modes: Object.fromEntries(files.map((rel) => [rel, statSync(join(root, rel)).mode & 0o777])),
      };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it('对象形 bin：逐目标加到 0755（修前形 0644）', () => {
    const r = runMark({ bin: { a: './dist/a.js', b: './dist/nested/b.js' } }, ['dist/a.js', 'dist/nested/b.js']);
    expect(r.status).toBe(0);
    expect(r.modes).toEqual({ 'dist/a.js': 0o755, 'dist/nested/b.js': 0o755 });
    expect(r.stdout).toContain('dist/a.js → 0755');
  });

  it('字符串形 bin：单目标加位', () => {
    const r = runMark({ bin: './dist/cli.js' }, ['dist/cli.js']);
    expect(r.status).toBe(0);
    expect(r.modes['dist/cli.js']).toBe(0o755);
  });

  it('定值 0755：不随构建机 umask 变（umask 077 下仍落 0755，而非 `0o777 & ~umask` 的 0700）', () => {
    // 子进程承袭本进程 umask——临时调到 077 再 spawn；工具里若写成 `0o777 & ~umask` 即红
    const prevUmask = process.umask(0o077);
    try {
      const r = runMark({ bin: { a: './dist/a.js' } }, ['dist/a.js']);
      expect(r.status).toBe(0);
      expect(r.modes['dist/a.js']).toBe(0o755);
    } finally {
      process.umask(prevUmask);
    }
  });

  it('目标缺席：非零退出 + 指名目标（发布物缺陷当场红，不被安装期掩盖）', () => {
    const r = runMark({ bin: { a: './dist/missing.js' } }, []);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('bin 目标不在产物里：./dist/missing.js');
  });

  it('目标非文件（目录）：非零退出', () => {
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { a: './dist/dir' } }));
      mkdirSync(join(root, 'dist', 'dir'), { recursive: true });
      const r = spawnSync(process.execPath, [TOOL], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, MARK_BIN_ROOT: root },
        ...SPAWN_SYNC_CAP,
      });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('bin 目标不是普通文件：./dist/dir');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('无 bin：零动作、退 0（SDK 包形——其构建链不挂此步）；bin 为 null 同义', () => {
    for (const pkg of [{ name: 'no-bin' }, { name: 'null-bin', bin: null }]) {
      const r = runMark(pkg, []);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('本包无 bin');
    }
  });

  it('对象形 bin 里混非字符串值：只对字符串目标加位', () => {
    const r = runMark({ bin: { ok: './dist/b.js', bad: 123 } }, ['dist/b.js']);
    expect(r.status).toBe(0);
    expect(r.modes['dist/b.js']).toBe(0o755);
    expect(r.stdout).toContain('./dist/b.js → 0755');
  });

  it('幂等：目标已是 0755 再跑一次不炸、模式不变', () => {
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { a: './dist/a.js' } }));
      mkdirSync(join(root, 'dist'), { recursive: true });
      writeFileSync(join(root, 'dist', 'a.js'), 'x\n');
      chmodSync(join(root, 'dist', 'a.js'), 0o755);
      const run = () =>
        spawnSync(process.execPath, [TOOL], {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, MARK_BIN_ROOT: root },
          ...SPAWN_SYNC_CAP,
        });
      expect(run().status).toBe(0);
      const again = run();
      expect(again.status).toBe(0);
      expect(statSync(join(root, 'dist', 'a.js')).mode & 0o777).toBe(0o755);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('目标越出 dist/（.. 段越界到包根外、绝对路径指向包外、恰为 dist 目录本身）：非零退出且包外文件不被 chmod', () => {
    // 夹具根的上级放一个旁观文件——`../outside.js` 指向它；工具须拒绝且旁观件模式不变
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      const bystander = join(dirname(root), `bin-exec-bystander-${process.pid}.js`);
      writeFileSync(bystander, 'x\n');
      chmodSync(bystander, 0o644);
      try {
        for (const target of ['../outside.js', bystander, './dist']) {
          writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: target }));
          const r = spawnSync(process.execPath, [TOOL], {
            cwd: root,
            encoding: 'utf8',
            env: { ...process.env, MARK_BIN_ROOT: root },
            ...SPAWN_SYNC_CAP,
          });
          expect(r.status, target).not.toBe(0);
          expect(r.stderr, target).toContain('bin 目标不在构建产物目录（dist/）内');
        }
        expect(statSync(bystander).mode & 0o777).toBe(0o644); // 旁观件未被加位
      } finally {
        rmSync(bystander, { force: true });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('边界形：dist 内以 `..` 起头的文件名不算越界（只认 `..` 段，不按前缀一刀切）', () => {
    // 相对路径是 `..hidden.js`——按 `..` 前缀一刀切的判法会把它误判成越界而构建红
    const r = runMark({ bin: { a: './dist/..hidden.js', b: './dist/x/..y.js' } }, [
      'dist/..hidden.js',
      'dist/x/..y.js',
    ]);
    expect(r.status).toBe(0);
    expect(r.modes).toEqual({ 'dist/..hidden.js': 0o755, 'dist/x/..y.js': 0o755 });
  });

  it('绝对路径写法且落在 dist/ 内：与相对写法同一射界，照常加位', () => {
    // 射界是「落在 <包根>/dist/ 内」，与相对 / 绝对写法无关；包外的绝对路径见上例
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      mkdirSync(join(root, 'dist'), { recursive: true });
      writeFileSync(join(root, 'dist', 'a.js'), '#!/usr/bin/env node\n');
      chmodSync(join(root, 'dist', 'a.js'), 0o644);
      writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { a: join(root, 'dist', 'a.js') } }));
      const r = spawnSync(process.execPath, [TOOL], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, MARK_BIN_ROOT: root },
        ...SPAWN_SYNC_CAP,
      });
      expect(r.status).toBe(0);
      expect(statSync(join(root, 'dist', 'a.js')).mode & 0o777).toBe(0o755);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('目标是符号链接（指到包外）：非零退出、不加位、链外文件模式不变', () => {
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      const outside = join(dirname(root), `bin-exec-outside-${process.pid}.js`);
      writeFileSync(outside, 'x\n');
      chmodSync(outside, 0o644);
      try {
        writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { a: './dist/a.js' } }));
        mkdirSync(join(root, 'dist'), { recursive: true });
        symlinkSync(outside, join(root, 'dist', 'a.js'));
        const r = spawnSync(process.execPath, [TOOL], {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, MARK_BIN_ROOT: root },
          ...SPAWN_SYNC_CAP,
        });
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain('bin 目标不是普通文件：./dist/a.js');
        expect(statSync(outside).mode & 0o777).toBe(0o644); // chmod 没有跟到链外
      } finally {
        rmSync(outside, { force: true });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('CLI 守卫：经符号链接路径调用工具仍真执行——缺省与 --preserve-symlinks-main 两形（不静默跳过）', () => {
    // 把工具本体以符号链接放进夹具根再经链接路径调用：argv[1] 是链接路径。
    // 缺省模式下 import.meta.url 是 realpath——守卫若按字面比即静默跳过（退出 0、无输出、不加位）；
    // --preserve-symlinks-main 下 import.meta.url 又是链接路径——只对 argv[1] 取 realpath
    // 的一侧写法同样静默跳过。两侧各取 realpath 才两形都进入。
    const root = mkdtempSync(join(tmpdir(), 'bin-exec-test-'));
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ bin: { a: './dist/a.js' } }));
      mkdirSync(join(root, 'dist'), { recursive: true });
      const entry = join(root, 'dist', 'a.js');
      const linkedTool = join(root, 'tool-link.mjs');
      symlinkSync(TOOL, linkedTool);
      for (const nodeArgs of [[], ['--preserve-symlinks-main']]) {
        writeFileSync(entry, '#!/usr/bin/env node\n');
        chmodSync(entry, 0o644);
        const label = nodeArgs.length > 0 ? nodeArgs.join(' ') : '缺省模式';
        const r = spawnSync(process.execPath, [...nodeArgs, linkedTool], {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, MARK_BIN_ROOT: root },
          ...SPAWN_SYNC_CAP,
        });
        expect(r.status, label).toBe(0);
        expect(r.stdout, label).toContain('./dist/a.js → 0755'); // 真进入了 CLI 面
        expect(statSync(entry).mode & 0o777, label).toBe(0o755);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
