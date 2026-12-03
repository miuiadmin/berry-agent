import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPAWN_SYNC_CAP } from './spawn-sync-cap.mjs';
import { analyzeMarkdownStructure } from './check-public-docs.mjs';

/**
 * 公开文档结构查项自测（07 篇 §7.1 门禁链第五查——2026-12-03；承 `docs/usage.md`
 * 损坏事故：四份截断副本串接随 PR 合入 dev、三轮独立冷读与 CI 均无查项可拦）。
 *
 * 两层锁：
 * - 纯函数层（analyzeMarkdownStructure）：六查各自的紅形与完好形逐项锁——
 *   「守卫炮静默退化」在这里先红；
 * - spawn 层（与门禁同一进程形态、不绕闸）：净树真仓 exit 0；事故复现夹具
 *   （副本串接的重复二级小节 + 截断表格的列数不齐）exit 1 并逐项点名；
 *   冲突标记 / 围栏未闭合 / 坏 json / 夹具根缺席各一腿。
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECK_SCRIPT = join(REPO_ROOT, 'tools/check-public-docs.mjs');
/** 夹具总根（各腿独立子目录；收口统一清） */
const FIXTURE_ROOT = mkdtempSync(join(tmpdir(), 'check-public-docs-test-'));

afterAll(() => rmSync(FIXTURE_ROOT, { recursive: true, force: true }));

/**
 * 子进程跑检查器。
 * @param {string} [fixture] 夹具根（给定时注入 CHECK_PUBLIC_DOCS_ROOT 缝；缺省真仓）
 * @returns {{ status: number, out: string, err: string }} 退出码 + 标准输出 + 标准错误
 */
function runCheck(fixture) {
  const r = spawnSync(process.execPath, [CHECK_SCRIPT], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...(fixture ? { CHECK_PUBLIC_DOCS_ROOT: fixture } : {}) },
    encoding: 'utf8',
    ...SPAWN_SYNC_CAP,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

/**
 * 造夹具根（docs/ 下按名落文件）。
 * @param {string} tag 夹具标签
 * @param {Record<string, string>} files 文件名 → 全文
 * @returns {string} 夹具根绝对路径
 */
function makeFixture(tag, files) {
  const root = mkdtempSync(join(FIXTURE_ROOT, `${tag}-`));
  mkdirSync(join(root, 'docs'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'docs', name), text);
  return root;
}

/** 事故复现夹具——2026-12-03 `docs/usage.md` 损坏件的结构特征（四份截断副本串接） */
const INCIDENT_TEXT = [
  '# 使用指南',
  '',
  '## 安装',
  '',
  '| 键 | 动作 | 可覆盖 | 说明 |',
  '| --- | --- | --- | --- |',
  '| `ctrl+c` | 中断 | 否 | 中断当前回复 |',
  '| `ctrl+d` | 删后一字 |', // 表在行中截断——列数不齐
  '## 卸载',
  '',
  '## 模型配置',
  '',
  '## 入口命令族',
  '',
  '## 安装', // 第二份副本起头——二级小节重复
  '',
  '## 卸载',
  '',
  '## 模型配置',
  '',
].join('\n');

describe('公开文档结构查项——纯函数层（analyzeMarkdownStructure 六查）', () => {
  it('结构完好：ATX 与 setext 混排的单一一级标题、转义竖线与代码跨度内竖线的表格、json 块、波浪号围栏', () => {
    const text = [
      '指南',
      '=====',
      '',
      '## 用法',
      '',
      '| 键 | 说明 |',
      '| --- | --- |',
      '| `a \\| b` | `x | y` 是代码跨度 |',
      '',
      '```json',
      '{"a": 1}',
      '```',
      '',
      '~~~',
      '```',
      '~~~',
      '',
    ].join('\n');
    expect(analyzeMarkdownStructure(text).errors).toEqual([]);
  });

  it.each([
    ['一级标题恰一个', '# 甲\n\n# 乙\n', ['0: 一级标题应恰有一个，实为 2']],
    ['一级标题缺席', '## 只有二级\n', ['0: 一级标题应恰有一个，实为 0']],
    ['二级小节重复', '# 甲\n\n## 安装\n\n正文\n\n## 安装\n', ['7: 二级小节标题重复「安装」（首现第 3 行）']],
    ['setext 二级重复', '# 甲\n\n安装\n---\n\n安装\n---\n', ['6: 二级小节标题重复「安装」（首现第 3 行）']],
    [
      '冲突标记',
      '# 甲\n\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> 分支\n',
      ['3: 残留合并冲突标记', '5: 残留合并冲突分隔行', '7: 残留合并冲突标记'],
    ],
    ['围栏未闭合', '# 甲\n\n```js\nx\n', ['3: 代码围栏未闭合']],
    ['表格列数不齐', '# 甲\n\n| a | b |\n| --- | --- |\n| 1 |\n', ['5: 表格列数 1 与表头（第 3 行）的 2 不一致']],
    ['json 块不可解析', '# 甲\n\n```json\n{ a: 1 }\n```\n', ['3: json 围栏块不可解析']],
  ])('%s → 红', (_name, text, want) => {
    expect(analyzeMarkdownStructure(text).errors).toEqual(want);
  });

  it('围栏内的标记不计：代码块里的 `# ` 起头行、竖线表、冲突标记样例都是代码', () => {
    const text = ['# 甲', '', '```text', '# 不是标题', '## 不是小节', '| a |', '<<<<<<< HEAD', '```', ''].join('\n');
    expect(analyzeMarkdownStructure(text).errors).toEqual([]);
  });
});

describe('公开文档结构查项——spawn 自测（与门禁同一进程形态，不绕闸）', () => {
  it('净树：真仓 docs/ 逐篇结构完好 → exit 0', () => {
    const r = runCheck();
    expect(r.status).toBe(0);
    expect(r.out).toContain('公开文档结构查项：docs/');
  });

  it('事故复现夹具：副本串接的重复二级小节 + 截断表格的列数不齐 → exit 1 且逐项点名', () => {
    const r = runCheck(makeFixture('incident', { 'usage.md': INCIDENT_TEXT }));
    expect(r.status).toBe(1);
    expect(r.err).toContain('docs/usage.md:8: 表格列数 2 与表头（第 5 行）的 4 不一致');
    expect(r.err).toContain('docs/usage.md:15: 二级小节标题重复「安装」（首现第 3 行）');
    expect(r.err).toContain('二级小节标题重复「卸载」');
    expect(r.err).toContain('二级小节标题重复「模型配置」');
  });

  it.each([
    ['冲突标记残留', '# 甲\n\n<<<<<<< HEAD\na\n>>>>>>> 分支\n', '残留合并冲突标记'],
    ['围栏未闭合', '# 甲\n\n```sh\necho 1\n', '代码围栏未闭合'],
    ['坏 json 块', '# 甲\n\n```json\n[1,\n```\n', 'json 围栏块不可解析'],
  ])('夹具腿：%s → exit 1 + stderr 点名', (_name, text, needle) => {
    const r = runCheck(makeFixture('leg', { 'guide.md': text }));
    expect(r.status).toBe(1);
    expect(r.err).toContain(`docs/guide.md:`);
    expect(r.err).toContain(needle);
  });

  it('夹具根缺席 / 空 docs/ → exit 1（守护炮不静默过期）', () => {
    const emptyRoot = mkdtempSync(join(FIXTURE_ROOT, 'empty-'));
    mkdirSync(join(emptyRoot, 'docs'));
    expect(runCheck(emptyRoot).status).toBe(1);
    const noDocs = mkdtempSync(join(FIXTURE_ROOT, 'nodocs-'));
    expect(runCheck(noDocs).status).toBe(1);
  });
});
