/**
 * tools/invoked-directly 守卫件测试（07 §8 2026-12-03 工具脚本入口守卫单源化批）。
 *
 * 行为腿（真 spawn——守卫判据依赖 Node 对 argv[1] / import.meta.url 的真实取值，无法在
 * 进程内伪造）：符号链接两模式真执行 / 预载形 argv[1] 缺席判否 / argv[1] 指向别处或
 * 不存在判否 / import 而非直跑零副作用。
 * 静态锁：tools/ 非测试件零「process.argv[1] 对自身路径」的旧式守卫比对；八个带 CLI 面
 * 的工具脚本一律改用本守卫件（防再长出第二套写法——经符号链接静默跳过的回归面）。
 */
import { afterAll, describe, expect, it } from 'vitest';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPAWN_SYNC_CAP } from './spawn-sync-cap.mjs';
import { spawnSync } from 'node:child_process';

const TOOLS_DIR = dirname(fileURLToPath(import.meta.url));
const HELPER = join(TOOLS_DIR, 'invoked-directly.mjs');

/** 九个带 CLI 面的工具脚本（闭集——新增带 CLI 面的工具脚本须入此册并改用守卫件） */
const CLI_TOOLS = [
  'mark-bin-executable.mjs',
  'check-mock-targets.mjs',
  'drill-version-switch.mjs',
  'extract-api-surface.mjs',
  'gate-ledger.mjs',
  'gate-ledger-report.mjs',
  'generate-api-decls.mjs',
  'release.mjs',
  'check-public-docs.mjs',
];

/**
 * 单源化之前零相对 import 的四个脚本：守卫件须按**真身路径动态引入**（`realpathSync` 加载形）——
 * `--preserve-symlinks-main` 下经符号链接路径调用时 import.meta.url 是链接路径，静态相对 import
 * 会按链接所在目录解析而找不到守卫件；这四个脚本此前在两种模式下都能**加载**（只是缺省模式下经
 * 符号链接路径调用时主流程会被旧守卫静默跳过——那是本单源要修的缺陷、不是既有能力），单源化不得
 * 引入新的加载失败形。其余四个本就有相对 import（该调用形对它们本就不可加载），用静态 import。
 */
const REALPATH_LOADER_TOOLS = [
  'mark-bin-executable.mjs',
  'check-mock-targets.mjs',
  'gate-ledger.mjs',
  'generate-api-decls.mjs',
];
const STATIC_IMPORT_TOOLS = CLI_TOOLS.filter((name) => !REALPATH_LOADER_TOOLS.includes(name));

/**
 * 夹具：把守卫件拷进临时目录（守卫件自身经符号链接调用的形——import.meta.url 与 argv[1]
 * 分属两个拼写），探针脚本 import 它并打印判定。
 * `PROBE_ARGV1` 在场时探针先把 process.argv[1] 改写为该值（argv[1] 指向别处 / 不存在的
 * 注入位——Node 启动后改写 argv 不影响已加载模块）。
 */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'invoked-directly-'));
  const helperCopy = join(root, 'invoked-directly.mjs');
  copyFileSync(HELPER, helperCopy);
  const probe = join(root, 'probe.mjs');
  writeFileSync(
    probe,
    [
      `import { invokedDirectly } from ${JSON.stringify(helperCopy)};`,
      'if (process.env.PROBE_ARGV1 !== undefined) process.argv[1] = process.env.PROBE_ARGV1;',
      'process.stdout.write(String(invokedDirectly(import.meta.url)));',
      '',
    ].join('\n'),
  );
  return { root, probe };
}

/** spawn 探针并取 stdout（非零退出即炸出 stderr） */
function runProbe(nodeArgs, probePath, env = {}) {
  const r = spawnSyncCompat(nodeArgs, probePath, env);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}
function spawnSyncCompat(nodeArgs, probePath, env) {
  return spawnSync(process.execPath, [...nodeArgs, probePath], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    ...SPAWN_SYNC_CAP,
  });
}

const dirs = [];
function withFixture(fn) {
  const fx = fixture();
  dirs.push(fx.root);
  return fn(fx);
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('invokedDirectly 行为腿（真 spawn）', () => {
  it('直跑本件 → true', () => {
    withFixture(({ probe }) => {
      expect(runProbe([], probe)).toBe('true');
    });
  });

  it('经符号链接路径调用 → true（缺省模式——修前字面比对在此静默跳过）', () => {
    withFixture(({ root, probe }) => {
      const link = join(root, 'probe-link.mjs');
      symlinkSync(probe, link);
      expect(runProbe([], link)).toBe('true');
    });
  });

  it('经符号链接路径调用 + --preserve-symlinks-main → true（修前只对 argv[1] 取 realpath 的写法在此静默跳过）', () => {
    withFixture(({ root, probe }) => {
      const link = join(root, 'probe-link.mjs');
      symlinkSync(probe, link);
      expect(runProbe(['--preserve-symlinks-main'], link)).toBe('true');
    });
  });

  it('预载形（node --import <探针> -- <另一脚本>）：argv[1] 是别的脚本 → false', () => {
    withFixture(({ root, probe }) => {
      const other = join(root, 'other.mjs');
      writeFileSync(other, 'process.stdout.write("other");');
      const r = spawnSyncCompat(['--import', probe, '--'], other, {});
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe('falseother'); // 探针先于主入口求值——此时 argv[1] 是 other（非探针自身）→ 判否
    });
  });

  it('argv[1] 缺席（node --import 预载 + -e）→ false', () => {
    withFixture(({ probe }) => {
      const r = spawnSyncCompat(['--import', probe, '--input-type=module', '-e'], 'process.stdout.write("eval")', {});
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toBe('falseeval');
    });
  });

  it('经符号链接目录调用 → true（入口在链接目录下——argv[1] 的目录段非真身；落码冷读补钉）', () => {
    withFixture(({ root, probe }) => {
      const linkDir = join(root, 'link-dir');
      symlinkSync(root, linkDir);
      expect(runProbe([], join(linkDir, 'probe.mjs'))).toBe('true');
    });
  });

  it('经符号链接目录调用 + --preserve-symlinks-main → true', () => {
    withFixture(({ root, probe }) => {
      const linkDir = join(root, 'link-dir');
      symlinkSync(root, linkDir);
      expect(runProbe(['--preserve-symlinks-main'], join(linkDir, 'probe.mjs'))).toBe('true');
    });
  });
});

describe('invokedDirectly 行为腿（argv[1] 改写注入）', () => {
  it('argv[1] 指向另一存在的脚本 → false', () => {
    withFixture(({ root, probe }) => {
      const other = join(root, 'other.mjs');
      writeFileSync(other, '');
      expect(runProbe([], probe, { PROBE_ARGV1: other })).toBe('false');
    });
  });

  it('argv[1] 指向不存在的路径（入口脚本已被替换/删除）→ false（不抛）', () => {
    withFixture(({ root, probe }) => {
      expect(runProbe([], probe, { PROBE_ARGV1: join(root, 'no-such.mjs') })).toBe('false');
    });
  });
});

describe('invokedDirectly 行为腿（工具脚本接线形对照——真身路径动态加载 vs 静态相对 import）', () => {
  it('真身路径加载形：工具脚本经单文件符号链接放在别处、--preserve-symlinks-main 下仍能加载守卫件并真执行（静态相对 import 在此 ERR_MODULE_NOT_FOUND）', () => {
    // 夹具形 = build-clean.test 行为腿同款（工具本体以符号链接放进无关目录——链接所在目录没有兄弟模块）
    const home = mkdtempSync(join(tmpdir(), 'invoked-directly-home-'));
    dirs.push(home);
    const helperCopy = join(home, 'invoked-directly.mjs');
    copyFileSync(HELPER, helperCopy);
    const tool = join(home, 'tool.mjs');
    writeFileSync(
      tool,
      [
        "import { realpathSync } from 'node:fs';",
        "import { dirname, join } from 'node:path';",
        "import { fileURLToPath, pathToFileURL } from 'node:url';",
        'const { invokedDirectly } = await import(',
        "  pathToFileURL(join(dirname(realpathSync(fileURLToPath(import.meta.url))), 'invoked-directly.mjs')).href,",
        ');',
        "if (invokedDirectly(import.meta.url)) process.stdout.write('ran');",
        '',
      ].join('\n'),
    );
    const elsewhere = mkdtempSync(join(tmpdir(), 'invoked-directly-elsewhere-'));
    dirs.push(elsewhere);
    const link = join(elsewhere, 'tool-link.mjs');
    symlinkSync(tool, link);
    for (const nodeArgs of [[], ['--preserve-symlinks-main']]) {
      const r = spawnSyncCompat(nodeArgs, link, {});
      expect(r.status, `${nodeArgs.join(' ') || '缺省模式'}：${r.stderr}`).toBe(0);
      expect(r.stdout).toBe('ran');
    }
    // 对照：同一位置改用静态相对 import，在 --preserve-symlinks-main 下按链接所在目录解析——响亮失败
    const staticTool = join(home, 'tool-static.mjs');
    writeFileSync(
      staticTool,
      [
        "import { invokedDirectly } from './invoked-directly.mjs';",
        "if (invokedDirectly(import.meta.url)) process.stdout.write('ran');",
        '',
      ].join('\n'),
    );
    const staticLink = join(elsewhere, 'tool-static-link.mjs');
    symlinkSync(staticTool, staticLink);
    const ok = spawnSyncCompat([], staticLink, {});
    expect(ok.status, ok.stderr).toBe(0); // 缺省模式：import.meta.url 是真身路径——静态 import 照常解析
    expect(ok.stdout).toBe('ran');
    const bad = spawnSyncCompat(['--preserve-symlinks-main'], staticLink, {});
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toContain('ERR_MODULE_NOT_FOUND');
  });
});

describe('静态锁：工具脚本入口守卫单源', () => {
  it('九个带 CLI 面的工具脚本一律用守卫件（闭集点名——防再长出旧式写法）：零相对 import 的四个走真身路径加载形，其余五个走静态 import', () => {
    for (const name of CLI_TOOLS) {
      const text = readFileSync(join(TOOLS_DIR, name), 'utf8');
      expect(text, name).toMatch(/invokedDirectly\(import\.meta\.url\)/);
    }
    for (const name of REALPATH_LOADER_TOOLS) {
      const text = readFileSync(join(TOOLS_DIR, name), 'utf8');
      expect(text, name).toMatch(
        /await import\(\s*pathToFileURL\(join\(dirname\(realpathSync\(fileURLToPath\(import\.meta\.url\)\)\), 'invoked-directly\.mjs'\)\)\.href,?\s*\);/,
      );
      expect(text, `${name}：真身路径加载形的脚本不得再留静态相对 import 守卫件`).not.toContain(
        "from './invoked-directly.mjs'",
      );
    }
    for (const name of STATIC_IMPORT_TOOLS) {
      expect(readFileSync(join(TOOLS_DIR, name), 'utf8'), name).toContain("from './invoked-directly.mjs'");
    }
  });

  it('tools/ 非测试件零旧式守卫（process.argv[1] 与自身路径比对）；release 冒烟内联子进程脚本的 import(process.argv[1]) 不计', () => {
    const selfPathTokens = ['import.meta.url', 'fileURLToPath', 'pathToFileURL', 'realpathSync'];
    for (const name of readdirSync(TOOLS_DIR).sort()) {
      if (!name.endsWith('.mjs') || name.endsWith('.test.mjs') || name === 'invoked-directly.mjs') continue;
      const lines = readFileSync(join(TOOLS_DIR, name), 'utf8').split('\n');
      lines.forEach((line, idx) => {
        if (!line.includes('process.argv[1]')) return;
        const isSelfCompare = selfPathTokens.some((token) => line.includes(token));
        expect(isSelfCompare, `${name}:${idx + 1} ${line.trim()}`).toBe(false);
      });
    }
  });

  it('守卫件无顶层副作用（import 即纯函数面——函数体之外只有注释与 import）', () => {
    const text = readFileSync(HELPER, 'utf8');
    expect(text).toMatch(/export function invokedDirectly\(moduleUrl\)/);
    // 函数体之前（头注 + import）与之后都不得有可执行顶层语句：剥掉块注释后，
    // 顶层只剩两条 import 与一条 export function
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const fnStart = stripped.indexOf('export function invokedDirectly(');
    expect(fnStart, '守卫件导出面缺席').toBeGreaterThan(0);
    const fnEnd = stripped.lastIndexOf('}');
    const outside = [...stripped.slice(0, fnStart).split('\n'), ...stripped.slice(fnEnd + 1).split('\n')]
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('import '));
    expect(outside).toEqual([]);
  });
});
