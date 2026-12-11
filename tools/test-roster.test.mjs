/**
 * 测试件入轨闭集锁（07 §7.5 2026-12-03 测试件入轨闭集律——ACP 挂账清零批随发现增补）。
 *
 * 起因：tools/invoked-directly.test.mjs 曾带重复 import 绑定（原生 ESM 语法错）而四门禁全绿——
 * vitest node 轨经 vite 的 SSR 模块改写加载 ESM（具名 import 被改写为命名空间属性访问、不再声明
 * 本地绑定，重复绑定约束不可见）；tools/ 下的 .mjs 与 examples/ 又不在任何 tsconfig 覆盖面，
 * `node --check` 不在任何门禁。同类缝「写了没跑」更隐蔽：vitest include 对 tools/ 与 examples/
 * 是逐件点名，漏登记即静默不跑的假绿（vitest.config.ts 注释「缺本行即迁移测试静默不跑整类假绿」
 * 的机器执法位）。
 *
 * 三条律（判据单源 = vitest.config.ts **模块导入**的各轨 projects include/exclude 实值〔冷读 CRITICAL 清偿：文本字面解析对数组展开与 configDefaults 双失明——两形假绿，模块导入两形皆红，判据见 inVitestOf、两反例锁见对抗锁 describe〕 + 本件自持形闭集——名册、
 * exclude/setupFiles 从模块导入实值取各轨并集）：
 *  ① 入轨——仓内每个测试件（文件名 `*.test.<ext>` / `*.spec.<ext>`）必在「vitest 命中面 ∪ 自持形
 *     闭集」内：「盘上测试件集 − vitest 命中面」与自持形闭集两向相等（写了没登记 = 静默不跑；
 *     登记了不存在 = 名册腐坏）。命名反向律（机器面）：静态 import-from 裸包名 vitest / node:test
 *     的非测试件即违律（vitest setupFiles 例外）；自持形闭集每件不得 import runner（误入闭集即红）。
 *     顶层断言形无 runner 可循，命名义务属评审面。
 *  ② 自持形直跑——自持形闭集（顶层断言形、不进 vitest——进 runner 会「No test suite found」红）
 *     逐件 `node <件>` 退出码 0（仓根 cwd、只判退出码不看 stderr）；闭集点名、增件即入册。
 *  ③ 原生语法——凡不被 tsc 覆盖的脚本与测试件逐件 `node --check`（只 parse 不 resolve）：tools/ 下
 *     全部 .mjs（含测试件与 vitest-setup.mjs——起因正是测试件）+ examples/ 下的 .js / .mjs / .cjs
 *     与测试件 .ts（不含 .tsx——`node --check` 不解析 JSX）；不得只靠 vitest 转换后的可运行性背书。
 *
 * 盘上文件集 = git 跟踪面（跟踪件 + 未被忽略的未跟踪件——.gitignore 忽略面天然不在内；点前缀
 * 顶层路径与已从盘上删除的跟踪件不在内；本件须在 git 检出内运行）。律②依赖 Node 对无
 * "type": "module" 包的模块类型侦测（typeless 告警不算失败）。本件自身在 vitest 点名册内（入轨律对自身同样执法）。新增测试件的三条路：落进
 * 已有通配目录 / 在 vitest.config.ts 逐件点名 / 顶层断言形入下方 SELF_CONTAINED 闭集——三条都不走
 * 即本件红。
 */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPAWN_SYNC_CAP } from './spawn-sync-cap.mjs';
import vitestConfig from '../vitest.config.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 测试文件名判据（*.test.<ext> / *.spec.<ext>——`tsconfig.test.json` 一类配置件不在列） */
const TEST_FILE = /\.(?:test|spec)\.(?:[mc]?[jt]s|[jt]sx)$/;
/** 脚本件判据（命名反向律的扫描面） */
const SCRIPT_FILE = /\.(?:[mc]?[jt]s|[jt]sx)$/;
/** 测试 runner 的静态引入（裸包名精确匹配——`vitest/config` 等子路径引入不算） */
const RUNNER_IMPORT = /\bfrom\s+['"](vitest|node:test)['"]|\brequire\(\s*['"](vitest|node:test)['"]\s*\)/;

/**
 * 自持形闭集：顶层断言形、零宿主 devDep 的模板件自持测试——有意不进 vitest，由律②逐件 node
 * 直跑。闭集点名：增件即入册（不入册 = 律①红）。
 */
const SELF_CONTAINED = [
  'examples/minimal-code-plugin/test/lifecycle.test.ts',
  'examples/notify-plugin/test/lifecycle.test.ts',
];

/**
 * 盘上文件集（git 跟踪面：`ls-files --cached --others --exclude-standard`——跟踪件 + 未被忽略的未跟踪件
 * 〔新写未 add 的测试件也在采集面——本地预检即执法〕；.gitignore 忽略面天然不在内）。仓 POSIX 相对路径；
 * 点前缀顶层路径（.git / .github 等）与已从盘上删除的跟踪件不在采集面。
 */
function listRepoFiles(root) {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    ...SPAWN_SYNC_CAP,
  });
  if (result.status !== 0)
    throw new Error(`git ls-files 失败（入轨闭集锁依赖 git 跟踪面——须在 git 检出内运行）：${result.stderr}`);
  return result.stdout
    .split('\0')
    .filter((file) => file !== '' && !file.startsWith('.') && existsSync(join(root, file)));
}

/** vitest 通配 → 正则（与 vitest 同一 glob 语义：双星后随斜杠 = 零或多层目录；单星 = 段内任意） */
function globToRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] !== '*') {
      source += pattern[i].replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    } else if (pattern[i + 1] === '*' && pattern[i + 2] === '/') {
      source += '(?:[^/]+/)*';
      i += 2;
    } else if (pattern[i + 1] === '*') {
      source += '.*';
      i += 1;
    } else {
      source += '[^/]*';
    }
  }
  return new RegExp(`^${source}$`);
}

/**
 * 注释剥离（尊重字符串字面量——行注释 / 块注释 / 单双引号串 / 模板串四态；转义不计）。配置注释里的
 * 引号样例（「include: ['…']」「exclude: ['…']」示例）不得进入解析面。
 */
function stripComments(source) {
  let out = '';
  let state = 'code';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line';
      } else if (ch === '/' && next === '*') {
        state = 'block';
        i += 1;
      } else {
        if (ch === "'" || ch === '"' || ch === '`') state = ch;
        out += ch;
      }
    } else if (state === 'line') {
      if (ch === '\n') {
        state = 'code';
        out += ch;
      }
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      } else if (ch === '\n') {
        out += ch; // 保行数（只为可读——解析不依赖行号）
      }
    } else if (ch === '\\') {
      out += ch + (next ?? '');
      i += 1;
    } else {
      if (ch === state) state = 'code';
      out += ch;
    }
  }
  return out;
}

/**
 * 配置轨集（模块导入求值——冷读 CRITICAL 清偿定形）：import vitest.config.ts
 * 取 `test.projects` 各轨 include/exclude **实值**（数组展开与 configDefaults
 * 已求值——文本字面解析对 `...TIMING_TRACK_FILES` 与 `...configDefaults.exclude`
 * 双失明：展开内容既不入册也不入排除集，判据对「同轨点名又排除」「点名被摘
 * 退化为 glob+exclude 静默不跑」两形均假绿——模块导入使两形皆红）。书写形
 * （computed / 展开）不再是执法盲区；条目书写纪律降为评审面。
 */
const projectTracks = vitestConfig.test.projects.map((project) => project.test);
/** 各轨归一：include（点名 / 通配）与 exclude——globToRegExp 对点名式同式精确匹配 */
const trackEntries = projectTracks.map((track) => {
  const include = (track.include ?? []).filter((entry) => typeof entry === 'string');
  const exclude = (track.exclude ?? []).filter((entry) => typeof entry === 'string');
  return {
    named: include.filter((entry) => !entry.includes('*')),
    globs: include.filter((entry) => entry.includes('*')).map((pattern) => ({ pattern, regex: globToRegExp(pattern) })),
    excludes: exclude.map((pattern) => ({ pattern, regex: globToRegExp(pattern) })),
    setupFiles: track.setupFiles ?? [],
  };
});
/** 名册（点名面 = 各轨点名条目并集——「登记了不存在 = 名册腐坏」断言的取值源〔该断言位于律① describe 内的独立 it——旧注误称律②，二轮冷读 NIT 勘正〕） */
const rosterNamed = [...new Set(trackEntries.flatMap((track) => track.named))];
/** setupFiles（命名反向律例外——各轨并集） */
const setupFiles = [...new Set(trackEntries.flatMap((track) => track.setupFiles))];
/** 命中面判据（冷读 CRITICAL 清偿终形）：**各轨（include − exclude）取并集**——
 * 文件在任一轨被 include 命中（点名或通配）且未被**同轨** exclude 命中即入轨；
 * 「同轨点名又排除」= 该轨不收（点名不豁免同轨排除）；「A 轨 glob+exclude
 * 排除而 B 轨点名」= B 轨收（跨轨 enroll 为显式意志）——两形与 vitest 实际
 * 发现语义一致，退化（点名被摘）即律① 红。 */
const inVitestOf = (tracks) => (file) =>
  tracks.some(
    (track) =>
      (track.named.includes(file) || track.globs.some(({ regex }) => regex.test(file))) &&
      !track.excludes.some(({ regex }) => regex.test(file)),
  );
const inVitest = inVitestOf(trackEntries);

// 模式支持域校验（二轮冷读 MINOR 清偿）：globToRegExp 只实现星号族——
// `?` 按字面、`{}`/`[]`/`!`/`()` 不支持，而 vitest 底层（tinyglobby）支持更广。
// 近似差只在「配置出现不支持形」时开口：越域即红（fail-loud——配置作者改用
// 受支持形或本件扩匹配器，近似不再静默）。
const UNSUPPORTED_CHARS = /[?{}[\]!()+@,]/;
for (const track of trackEntries) {
  const entries = [...track.named, ...track.globs.map((g) => g.pattern), ...track.excludes.map((x) => x.pattern)];
  for (const entry of entries) {
    if (UNSUPPORTED_CHARS.test(entry)) {
      throw new Error(`名册判据不支持的 glob 形：${JSON.stringify(entry)}（只支持星号族——改用受支持形或扩匹配器）`);
    }
  }
}

const repoFiles = listRepoFiles(ROOT).sort();

const diskTests = repoFiles.filter((file) => TEST_FILE.test(file)).sort();
/** 律③范围（枚举即真源——新增不被 tsc 覆盖的脚本目录时扩本枚举） */
const syntaxTargets = repoFiles
  .filter(
    (file) =>
      /^tools\/.*\.mjs$/.test(file) ||
      /^examples\/.*\.(?:[mc]?js)$/.test(file) ||
      (TEST_FILE.test(file) && /^examples\/.*\.ts$/.test(file)),
  )
  .sort();
const importsRunner = (file) => RUNNER_IMPORT.test(readFileSync(join(ROOT, file), 'utf8'));
/** import 了测试 runner 的全部脚本件（含 setup 件——扫描面自检锚）与其中非测试件者 */
const runnerImporters = repoFiles.filter((file) => SCRIPT_FILE.test(file) && importsRunner(file));
const runnerImportersOutsideTests = runnerImporters.filter((file) => !TEST_FILE.test(file));

/** 子进程原生命令（退出码 + stderr 入断言消息；帽 = tools 闸测试族共享单源） */
function runNode(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: process.env,
    ...SPAWN_SYNC_CAP,
  });
  return { status: result.status ?? -1, stderr: result.stderr ?? '' };
}

describe('测试件入轨闭集（07 §7.5）——律①入轨', () => {
  it('盘上每个测试件都在 vitest 命中面或自持形闭集内（写了没登记 = 静默不跑）', () => {
    expect(diskTests.length).toBeGreaterThan(100); // 采集面非空（扫描面自检锚——收集器失效即红）
    expect(diskTests.filter((file) => !inVitest(file) && !SELF_CONTAINED.includes(file))).toEqual([]);
  });

  it('名册点名条目与自持形闭集条目都在盘上（登记了不存在 = 名册腐坏）', () => {
    expect(rosterNamed.length).toBeGreaterThan(0);
    expect(rosterNamed.filter((file) => !diskTests.includes(file))).toEqual([]);
    expect(SELF_CONTAINED.filter((file) => !diskTests.includes(file))).toEqual([]);
  });

  it('自持形闭集 = 「盘上测试件集 − vitest 命中面」（通配 / 点名已覆盖的不得重复入闭集）', () => {
    expect(SELF_CONTAINED.filter(inVitest)).toEqual([]);
    expect(diskTests.filter((file) => !inVitest(file))).toEqual([...SELF_CONTAINED].sort());
  });

  it('自持形闭集每件不得 import 测试 runner（vitest 形测试误入闭集即红——闭集只收顶层断言形）', () => {
    expect(SELF_CONTAINED.filter(importsRunner)).toEqual([]);
  });

  it('名册解析面自检：通配条目逐条至少有效入轨一件盘上测试件（二轮冷读清偿：原查只验原始命中——glob 命中 ∧ 同轨未被排除才算有效；被同轨排除全灭的通配 = 空转条目即名册腐坏）', () => {
    const rosterGlobs = trackEntries.flatMap((track) => track.globs); // 各轨通配并集（模块导入实值）
    expect(rosterGlobs.length).toBeGreaterThan(1); // node 轨与 webui-client 轨并集都在解析面内
    for (const track of trackEntries) {
      for (const { pattern, regex } of track.globs) {
        expect(
          diskTests.some((file) => regex.test(file) && !track.excludes.some(({ regex: ex }) => ex.test(file))),
          pattern,
        ).toBe(true);
      }
    }
  });

  it('入轨判据对抗锁（冷读 CRITICAL 清偿——修前文本字面解析对两形均假绿）：点名摘除退化形 / 同轨点名排除形', () => {
    // 反例①：timing 轨点名被摘（内存轨集 = 现实轨集去掉 timing 对 tui-tmux 的点名）——
    // node 轨 glob 收进但被同轨 exclude 排除、无任何轨再收 → 未入轨（落盘即律①红）
    const degenerate = trackEntries.map((track) => ({
      ...track,
      named: track.named.filter((entry) => entry !== 'src/host/tui-tmux.e2e.test.ts'),
    }));
    expect(inVitestOf(degenerate)('src/host/tui-tmux.e2e.test.ts')).toBe(false); // 修前：glob+不可见排除 → 假绿
    // 对照：现实轨集该件入轨（timing 点名在场）
    expect(inVitestOf(trackEntries)('src/host/tui-tmux.e2e.test.ts')).toBe(true);
    // 反例②：同轨点名又排除（点名不豁免同轨排除——跨轨 enroll 才是显式意志）
    const sameTrack = [
      {
        named: ['src/x.test.ts'],
        globs: [],
        excludes: [{ pattern: 'src/x.test.ts', regex: globToRegExp('src/x.test.ts') }],
        setupFiles: [],
      },
    ];
    expect(inVitestOf(sameTrack)('src/x.test.ts')).toBe(false); // 修前「点名优先」判据 → 假绿
    // 反例③（判据正形）：A 轨 glob+exclude 排除、B 轨点名收——跨轨 enroll 为显式意志
    const crossTrack = [
      {
        named: [],
        globs: [{ pattern: 'src/**/*.test.ts', regex: globToRegExp('src/**/*.test.ts') }],
        excludes: [{ pattern: 'src/y.test.ts', regex: globToRegExp('src/y.test.ts') }],
        setupFiles: [],
      },
      { named: ['src/y.test.ts'], globs: [], excludes: [], setupFiles: [] },
    ];
    expect(inVitestOf(crossTrack)('src/y.test.ts')).toBe(true);
  });

  it('注释剥离四态逐形（落码冷读三轮锁缺口）：行注释 / 块注释 / 串内 `//` 与 `/*` / 模板串 / 转义引号——字符串内容原样保留、注释内容移除', () => {
    // 形 1
    expect(stripComments('a // 行注释\nb /* 块\n注释 */ c\n')).toBe('a \nb \n c\n');
    // 形 2
    expect(stripComments("x = 'http://h/x'; // 尾注\ny;\n")).toBe("x = 'http://h/x'; \ny;\n");
    // 形 3
    expect(stripComments('x = "a /* b"; /* 尾注 */\ny;\n')).toBe('x = "a /* b"; \ny;\n');
    // 形 4
    expect(stripComments('t = `a//b/*c*/d`; // 尾注\nu;\n')).toBe('t = `a//b/*c*/d`; \nu;\n');
    // 形 5：转义引号（不提前闭合——其后 // 仍属串内）与转义反斜杠（不吞掉真正的闭合引号——其后 // 须剥离）
    expect(stripComments("s = 'it\\'s//keep'; // 尾注\nt = 'end\\\\'; // 尾注2\nz;\n")).toBe(
      "s = 'it\\'s//keep'; \nt = 'end\\\\'; \nz;\n",
    );
  });
  it('盘上集采集面自检（临时 git 仓——落码冷读二轮）：跟踪件 + 未被忽略的未跟踪件在列；gitignore 忽略件、点前缀顶层路径、已从盘上删除的跟踪件不在列', () => {
    const repo = mkdtempSync(join(tmpdir(), 'test-roster-git-'));
    try {
      const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', ...SPAWN_SYNC_CAP });
      expect(git('init', '-q').status).toBe(0);
      writeFileSync(join(repo, '.gitignore'), 'ignored/\n');
      writeFileSync(join(repo, 'tracked.ts'), '');
      writeFileSync(join(repo, 'untracked.test.ts'), ''); // 新写未 add——本地预检面须在采集面内
      writeFileSync(join(repo, 'gone.test.ts'), '');
      mkdirSync(join(repo, 'ignored'));
      writeFileSync(join(repo, 'ignored', 'x.test.ts'), '');
      mkdirSync(join(repo, '.hidden'));
      writeFileSync(join(repo, '.hidden', 'y.test.ts'), '');
      expect(git('add', 'tracked.ts', 'gone.test.ts', '.gitignore').status).toBe(0);
      rmSync(join(repo, 'gone.test.ts'));
      expect(listRepoFiles(repo).sort()).toEqual(['tracked.ts', 'untracked.test.ts']);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('命名反向律（机器面）：静态 import-from 裸包名 vitest / node:test 的非测试件只有 vitest setupFiles', () => {
    // 扫描面自检锚：runner 引入识别非空，且 setup 件确在识别面内（例外面不是空转）
    expect(setupFiles.length).toBeGreaterThan(0);
    for (const file of setupFiles) expect(runnerImporters, file).toContain(file);
    expect(runnerImportersOutsideTests.filter((file) => !setupFiles.includes(file))).toEqual([]);
  });
});

describe('测试件入轨闭集（07 §7.5）——律②自持形直跑', () => {
  it.each(SELF_CONTAINED)('仓根 cwd 下 node %s 退出码 0', (file) => {
    const { status, stderr } = runNode([file]);
    expect(status, stderr).toBe(0);
  });
});

describe('测试件入轨闭集（07 §7.5）——律③原生语法', () => {
  it('不被 tsc 覆盖的脚本件清单非空，且 tools/ 的测试件与 setup 件、examples/ 的三件测试在列（扫描面自检锚）', () => {
    expect(syntaxTargets.length).toBeGreaterThan(0);
    for (const file of [
      'tools/invoked-directly.test.mjs',
      'tools/test-roster.test.mjs',
      'tools/vitest-setup.mjs',
      'examples/telegram-channel/test/lifecycle.test.ts',
      ...SELF_CONTAINED,
    ])
      expect(syntaxTargets, file).toContain(file);
  });

  it.each(syntaxTargets)('node --check %s', (file) => {
    const { status, stderr } = runNode(['--check', file]);
    expect(status, stderr).toBe(0);
  });
});
