/**
 * GitHub Actions 工作流 YAML 语法与结构门禁（07 §7.5 2026-12-04 ACP 彻底收官批）。
 *
 * 针对测试件入轨闭集律收官时登记的未覆盖面：`.github/workflows/*.yml` 此前无本地与 PR
 * 门禁校验，坏缩进、重复键、未解析别名或断 `needs` 仅在推送远端后由 GitHub 解析器暴露。
 * 复用仓内既有 `yaml` 依赖（零新增依赖），由 `vitest.config.ts` 点名入轨并受
 * `tools/test-roster.test.mjs` 入轨律与 `node --check` 原生语法律双管。
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOWS_DIR = join(ROOT, '.github', 'workflows');

/** 非数组普通对象判定（原型为 Object.prototype 或 null——拒 Uint8Array / Date / Set 等 YAML 标签实例） */
function isPlainObject(value) {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** 非空字符串判定（去首尾空白后非空） */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/** 长度 >= 1 且每项皆为非空字符串的数组 */
function isNonEmptyStringArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString);
}

/**
 * 校验单个 GitHub Actions 工作流 YAML 原文。
 * 返回问题清单（空数组 = 通过）：
 *  1. `parseDocument(raw, { uniqueKeys: true })` 严格解析——零解析错误与零重复键；
 *  2. 捕获 `doc.toJS()` 异常（例如未解析别名 `*nope` 在 yaml v2 下 `doc.errors` 为空而在 `toJS()` 抛出）；
 *  3. 根值须为非数组普通对象（拒空文件 / 纯注释文件 `toJS() === null`）；
 *  4. 顶层必填：非空字符串 `name`（本仓收紧纪律）、合法 `on` 三形（非空字符串 / 长度 >= 1 非空字符串数组 /
 *     至少含一个键的普通映射〔值可为 null，如 `workflow_dispatch:`〕）与非空普通映射 `jobs`；
 *  5. 每个 job 须为普通对象且必含合法 `runs-on`（非空字符串 / 长度 >= 1 非空字符串数组 / 非空普通对象）
 *     或合法 `uses`（非空字符串，reusable workflow）；
 *  6. 每个 `needs`（在场时须为非空字符串或长度 >= 1 非空字符串数组）引用的目标 job 须经
 *     `Object.hasOwn(jobs, dep)` 存在于 `jobs`（防原型链绕过），且 `needs` 依赖图经三色 DFS 判无环。
 *
 * @param {string} raw YAML 原文
 * @param {string} label 诊断文件名标签
 * @returns {string[]} 错误消息列表
 */
export function validateWorkflowYaml(raw, label) {
  const doc = parseDocument(raw, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    return doc.errors.map((err) => `${label}: YAML 解析错误：${err.message}`);
  }
  let root;
  try {
    root = doc.toJS();
  } catch (err) {
    return [`${label}: YAML 物化失败：${err instanceof Error ? err.message : String(err)}`];
  }
  if (!isPlainObject(root)) {
    return [`${label}: 根文档须为非空 YAML 映射（空文件或非映射根值非法）`];
  }

  const errors = [];
  // 顶层 name（GitHub Actions 语法可选，本仓收紧为必填非空字符串）
  if (!Object.hasOwn(root, 'name') || !isNonEmptyString(root.name)) {
    errors.push(`${label}: 顶层缺少非空字符串 name`);
  }
  // 顶层 on：合法三形——非空字符串 / 长度 >= 1 非空字符串数组 / 至少含一个键的普通映射（值可为 null）
  if (!Object.hasOwn(root, 'on')) {
    errors.push(`${label}: 顶层缺少触发器 on`);
  } else {
    const onVal = root.on;
    const validOn =
      isNonEmptyString(onVal) ||
      isNonEmptyStringArray(onVal) ||
      (isPlainObject(onVal) && Object.keys(onVal).length > 0 && Object.keys(onVal).every(isNonEmptyString));
    if (!validOn) {
      errors.push(`${label}: 顶层 on 须为非空字符串、非空字符串数组或非空映射`);
    }
  }
  // 顶层 jobs：非空普通映射（每个 jobId 须为非空字符串）
  if (!Object.hasOwn(root, 'jobs') || !isPlainObject(root.jobs) || Object.keys(root.jobs).length === 0) {
    errors.push(`${label}: 顶层缺少非空 jobs 映射`);
    return errors;
  }

  const jobs = root.jobs;
  const jobNames = Object.keys(jobs);
  for (const jobId of jobNames) {
    if (!isNonEmptyString(jobId)) {
      errors.push(`${label}: jobs 含空字符串或空白 jobId`);
    }
  }
  /** @type {Map<string, string[]>} */
  const depsByJob = new Map();

  for (const jobId of jobNames) {
    const job = jobs[jobId];
    if (!isPlainObject(job)) {
      errors.push(`${label}: job "${jobId}" 须为 YAML 映射`);
      continue;
    }
    const hasRunsOnKey = Object.hasOwn(job, 'runs-on');
    const hasUsesKey = Object.hasOwn(job, 'uses');
    const validRunsOn =
      hasRunsOnKey &&
      (isNonEmptyString(job['runs-on']) ||
        isNonEmptyStringArray(job['runs-on']) ||
        (isPlainObject(job['runs-on']) && Object.keys(job['runs-on']).length > 0));
    const validUses = hasUsesKey && isNonEmptyString(job.uses);
    if (hasRunsOnKey && !validRunsOn) {
      errors.push(`${label}: job "${jobId}" 的 runs-on 形非法（须为非空字符串、非空字符串数组或非空映射）`);
    }
    if (hasUsesKey && !validUses) {
      errors.push(`${label}: job "${jobId}" 的 uses 须为非空字符串`);
    }
    if (!hasRunsOnKey && !hasUsesKey) {
      errors.push(`${label}: job "${jobId}" 缺少 runs-on 或 uses`);
    }

    const deps = [];
    if (Object.hasOwn(job, 'needs')) {
      const needsVal = job.needs;
      if (isNonEmptyString(needsVal)) {
        deps.push(needsVal);
      } else if (isNonEmptyStringArray(needsVal)) {
        deps.push(...needsVal);
      } else {
        errors.push(`${label}: job "${jobId}" 的 needs 须为非空字符串或非空字符串数组`);
      }
      for (const dep of deps) {
        // Object.hasOwn 防原型链键绕过（如 needs: toString / constructor）
        if (!Object.hasOwn(jobs, dep)) {
          errors.push(`${label}: job "${jobId}" 的 needs 引用不存在的 job "${dep}"`);
        }
      }
    }
    depsByJob.set(jobId, deps);
  }

  // 三色 DFS 环检测（0 = 未访 / 1 = 在栈 / 2 = 已完——合法菱形 DAG 不误杀）
  /** @type {Map<string, number>} */
  const color = new Map();
  const visit = (node, trail) => {
    color.set(node, 1);
    for (const dep of depsByJob.get(node) ?? []) {
      if (!Object.hasOwn(jobs, dep)) continue;
      const state = color.get(dep) ?? 0;
      if (state === 1) {
        const cycleStart = trail.indexOf(dep);
        const chain = [...trail.slice(cycleStart >= 0 ? cycleStart : 0), dep].join(' -> ');
        errors.push(`${label}: jobs.needs 存在环依赖：${chain}`);
      } else if (state === 0) {
        visit(dep, [...trail, dep]);
      }
    }
    color.set(node, 2);
  };
  for (const jobId of jobNames) {
    if ((color.get(jobId) ?? 0) === 0) visit(jobId, [jobId]);
  }
  return errors;
}

const workflowFiles = readdirSync(WORKFLOWS_DIR)
  .filter((name) => /\.ya?ml$/i.test(name))
  .sort();

describe('GitHub Actions 工作流 YAML 门禁（07 §7.5）——真仓巡检', () => {
  it('工作流目录非空且核心三件（ci / release / golden-refresh）在列（扫描面自检锚）', () => {
    expect(workflowFiles.length).toBeGreaterThanOrEqual(3);
    for (const core of ['ci.yml', 'release.yml', 'golden-refresh.yml']) {
      expect(workflowFiles, core).toContain(core);
    }
  });

  it.each(workflowFiles)('.github/workflows/%s 语法严格合法且结构闭环', (file) => {
    const raw = readFileSync(join(WORKFLOWS_DIR, file), 'utf8');
    expect(validateWorkflowYaml(raw, file)).toEqual([]);
  });
});

describe('GitHub Actions 工作流 YAML 门禁（07 §7.5）——纯函数夹具单测', () => {
  it('合法对照：workflow_dispatch null 值、字符串与数组 on、runs-on 矩阵/数组/映射、uses 复用工作流、菱形 DAG 全部通过', () => {
    const diamond = [
      'name: Diamond CI',
      'on:',
      '  push:',
      '    branches: [dev]',
      '  workflow_dispatch:',
      'jobs:',
      '  base:',
      '    runs-on: ${{ matrix.os }}',
      '  left:',
      '    needs: base',
      '    runs-on: [self-hosted, linux]',
      '  right:',
      '    needs: [base]',
      '    runs-on:',
      '      group: default',
      '  join:',
      '    needs: [left, right]',
      '    uses: org/repo/.github/workflows/deploy.yml@v1',
    ].join('\n');
    expect(validateWorkflowYaml(diamond, 'diamond.yml')).toEqual([]);
    expect(
      validateWorkflowYaml('name: StrOn\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n', 'str-on.yml'),
    ).toEqual([]);
    expect(
      validateWorkflowYaml(
        'name: ArrOn\non: [push, pull_request]\njobs:\n  a:\n    runs-on: ubuntu-latest\n',
        'arr-on.yml',
      ),
    ).toEqual([]);
  });

  it('拒空文件 / 纯注释文件 / 坏 YAML 语法 / 重复键 / 未解析别名（doc.toJS 抛出）', () => {
    expect(validateWorkflowYaml('', 'empty.yml').length).toBeGreaterThan(0);
    expect(validateWorkflowYaml('# only comment\n', 'comment.yml').length).toBeGreaterThan(0);
    expect(
      validateWorkflowYaml('name: Bad\non: [push\njobs:\n  a:\n    runs-on: ubuntu-latest\n', 'syntax.yml').length,
    ).toBeGreaterThan(0);
    const dupKey = [
      'name: Dup',
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '  a:',
      '    runs-on: macos-latest',
    ].join('\n');
    expect(validateWorkflowYaml(dupKey, 'dup.yml').length).toBeGreaterThan(0);
    const badAlias = ['name: Alias', 'on: push', 'jobs:', '  a:', '    runs-on: *nope'].join('\n');
    expect(validateWorkflowYaml(badAlias, 'alias.yml').length).toBeGreaterThan(0);
  });

  it('拒缺顶层 name / on / jobs 及坏 on 形（null / 空串 / 空数组 / 含空串数组 / 空映射 / 布尔 / 数字）', () => {
    expect(
      validateWorkflowYaml('on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n', 'no-name.yml').length,
    ).toBeGreaterThan(0);
    expect(
      validateWorkflowYaml('name: X\njobs:\n  a:\n    runs-on: ubuntu-latest\n', 'no-on.yml').length,
    ).toBeGreaterThan(0);
    expect(validateWorkflowYaml('name: X\non: push\njobs: {}\n', 'empty-jobs.yml').length).toBeGreaterThan(0);
    for (const badOn of ['null', '""', '[]', '[""]', '{}', 'true', '42', '[123]', '!!binary R0lGODlh']) {
      expect(
        validateWorkflowYaml(`name: X\non: ${badOn}\njobs:\n  a:\n    runs-on: ubuntu-latest\n`, `bad-on-${badOn}`)
          .length,
        badOn,
      ).toBeGreaterThan(0);
    }
    // 拒空键映射（on: { "": null } 与 jobs: { "": ... }）及 YAML 标签实例（!!timestamp / !!set）
    expect(
      validateWorkflowYaml('name: X\non:\n  "": null\njobs:\n  a:\n    runs-on: ubuntu-latest\n', 'empty-on-key.yml')
        .length,
    ).toBeGreaterThan(0);
    expect(
      validateWorkflowYaml('name: X\non: push\njobs:\n  "":\n    runs-on: ubuntu-latest\n', 'empty-job-key.yml').length,
    ).toBeGreaterThan(0);
    expect(
      validateWorkflowYaml('name: X\non: push\njobs:\n  a: !!timestamp 2026-01-01\n', 'ts-job.yml').some((e) =>
        e.includes('须为 YAML 映射'),
      ),
    ).toBe(true);
  });

  it('拒缺 runs-on·uses 及坏 runs-on / uses 数组与空值形', () => {
    expect(
      validateWorkflowYaml('name: X\non: push\njobs:\n  a:\n    steps: []\n', 'no-runner.yml').length,
    ).toBeGreaterThan(0);
    for (const badRunsOn of ['""', '[]', '[""]', '[123]', '{}', 'null', '!!binary R0lGODlh']) {
      expect(
        validateWorkflowYaml(`name: X\non: push\njobs:\n  a:\n    runs-on: ${badRunsOn}\n`, `runs-on-${badRunsOn}`)
          .length,
        badRunsOn,
      ).toBeGreaterThan(0);
    }
    expect(
      validateWorkflowYaml('name: X\non: push\njobs:\n  a:\n    uses: ""\n', 'empty-uses.yml').length,
    ).toBeGreaterThan(0);
  });

  it('拒坏 needs（空数组 / 空串 / 含空串 / 非字符串）、断 needs、原型链键（toString / constructor）及环依赖（自环与多节点环）', () => {
    for (const badNeeds of ['[]', '""', '[""]', '[123]', '[[a]]', 'null']) {
      expect(
        validateWorkflowYaml(
          `name: X\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    needs: ${badNeeds}\n`,
          `bad-needs-${badNeeds}`,
        ).length,
        badNeeds,
      ).toBeGreaterThan(0);
    }
    for (const missingDep of ['no-such', 'toString', 'constructor', '__proto__']) {
      expect(
        validateWorkflowYaml(
          `name: X\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    needs: ${missingDep}\n`,
          `missing-${missingDep}`,
        ).length,
        missingDep,
      ).toBeGreaterThan(0);
    }
    // 自环
    expect(
      validateWorkflowYaml(
        'name: Self\non: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    needs: a\n',
        'self.yml',
      ).some((e) => e.includes('环依赖')),
    ).toBe(true);
    // 二节点环
    const cycle2 = [
      'name: Cycle2',
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    needs: b',
      '  b:',
      '    runs-on: ubuntu-latest',
      '    needs: a',
    ].join('\n');
    expect(validateWorkflowYaml(cycle2, 'cycle2.yml').some((e) => e.includes('环依赖'))).toBe(true);
  });
});
