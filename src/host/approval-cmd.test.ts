/**
 * host/approval-cmd 测试——审批分档人面命令件（04 §9 定形块⑤⑥——ap-3）。
 *
 * 覆盖五块：parseApprovalArgv（无参 status 缺省/四动词/旗标拒/动词语数检）、
 * status（两旋钮 + 来源呈现 + 预设一览）、entries（活体现读全列 + 坏形拒）、
 * explain（fs 族 pattern 必填 + 前缀命中 / bash 词干命中 / 整名族三档并列
 * + 与守门行同源 policy 命中标注）、preset（写盘两键 + 建议集 append 幂等
 * 去重 + 半应用防护坏形全拒 + memory 形拒 + 未知名拒 + 审计恰一笔 + 切回
 * 不删条目）。真盘临时目录（tool-policy-store.test 同形）；禁断言 AI 生成
 * 文本——本件全人面文案，断言锚子串。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { APPROVAL_USAGE, parseApprovalArgv, runApprovalCommand } from './approval-cmd.js';
import type { ApprovalCommandDeps, ApprovalStatusFace } from './approval-cmd.js';
import { adjudicateOnRequestExemption, installSafetyGate } from '../safety/index.js';
import type { ApprovalPolicyMode } from '../safety/index.js';
import { TOOL_EVENT_NAMES } from '../contracts/index.js';
import type { GateInput, ToolDefinition, ToolEffect } from '../contracts/index.js';
import { EventDispatch } from '../context/index.js';
import { readToolPolicy, TOOL_POLICY_BASENAME, LEGACY_ALLOWLIST_BASENAME } from './tool-policy-store.js';
import type { ToolPolicyEntry } from '../safety/index.js';
import { SETTINGS_BASENAME } from './settings-store.js';

/** 临时数据目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** 基准 deps（status 快照 + 固定 workspace——测试面注入） */
function baseDirs(overrides: Partial<ApprovalCommandDeps> = {}): ApprovalCommandDeps {
  const status: ApprovalStatusFace = {
    mode: 'workspace-write',
    policy: 'ask',
    modeSource: '默认（代码内置）',
    policySource: '默认（代码内置）',
  };
  return {
    dataDir: null,
    status,
    workspace: () => '/workspace/demo',
    ...overrides,
  };
}

describe('parseApprovalArgv（TUI 裸 argv 解析律）', () => {
  it('无参 = status 缺省动词', () => {
    const parsed = parseApprovalArgv([]);
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.sub).toEqual({ sub: 'status' });
  });
  it('四动词各形受理', () => {
    expect(parseApprovalArgv(['status']).ok).toBe(true);
    expect(parseApprovalArgv(['entries']).ok).toBe(true);
    const explain = parseApprovalArgv(['explain', 'bash', 'git status']);
    expect(explain.ok && explain.sub).toEqual({ sub: 'explain', tool: 'bash', pattern: 'git status' });
    const explainOne = parseApprovalArgv(['explain', 'web_search']);
    expect(explainOne.ok && explainOne.sub).toEqual({ sub: 'explain', tool: 'web_search' });
    const preset = parseApprovalArgv(['preset', 'open']);
    expect(preset.ok && preset.sub).toEqual({ sub: 'preset', name: 'open' });
  });
  it('未知子命令/旗标/语数各拒（附用法单源）', () => {
    expect(parseApprovalArgv(['yolo']).ok).toBe(false);
    expect(parseApprovalArgv(['--flag']).ok).toBe(false);
    expect(parseApprovalArgv(['status', 'extra']).ok).toBe(false);
    expect(parseApprovalArgv(['preset']).ok).toBe(false);
    expect(parseApprovalArgv(['preset', 'a', 'b']).ok).toBe(false);
    const missing = parseApprovalArgv(['explain']);
    expect(missing.ok).toBe(false);
    // 字面常量名不漏出（用法文本经 APPROVAL_USAGE 常量拼接进 message——非占位符）
    expect(!missing.ok && missing.message.includes('APPROVAL_USAGE')).toBe(false);
    expect(!missing.ok && missing.message.includes('explain')).toBe(true);
  });
});

describe('status（当前态呈现——两旋钮 + 来源 + 预设一览）', () => {
  it('值与来源同面呈现 + 预设三档全列', () => {
    const outcome = runApprovalCommand({ sub: 'status' }, baseDirs());
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('sandbox 模式 = workspace-write');
    expect(outcome.text).toContain('默认（代码内置）');
    expect(outcome.text).toContain('审批 policy = ask');
    for (const name of ['conservative', 'balanced', 'open']) {
      expect(outcome.text).toContain(name);
    }
  });
  it('CLI 来源标注透传（--preset open 形）', () => {
    const outcome = runApprovalCommand(
      { sub: 'status' },
      baseDirs({
        status: {
          mode: 'workspace-write',
          policy: 'ask',
          modeSource: 'CLI --preset open',
          policySource: 'CLI --preset open',
        },
      }),
    );
    expect(outcome.text).toContain('CLI --preset open');
  });
  // 2026-12-07 缺省翻档连坐（乙路 §3.2 (A) 类——断言翻值）：值域四值（闭集扩 auto-approve）
  it('R190：policy 行列值域与来源——四值各作当前值时「当前值 + 来源 + 值域四值」同面呈现', () => {
    for (const policy of ['ask', 'on-request', 'auto-approve', 'never'] as const) {
      const outcome = runApprovalCommand(
        { sub: 'status' },
        baseDirs({
          status: {
            mode: 'workspace-write',
            policy,
            modeSource: 'CLI --preset open',
            policySource: 'settings.json（保存的默认值）',
          },
        }),
      );
      // 修前红：旧形只呈当前值与来源、无值域列举（07 §4.1 L322 R190 注「列三值与来源」）
      expect(outcome.text).toContain(
        `审批 policy = ${policy}（来源：settings.json（保存的默认值）；值域 ask | on-request | auto-approve | never）`,
      );
    }
  });
});

describe('entries（活体现读全列）', () => {
  it('空表诚实呈现 + 命中序说明', () => {
    const dir = tmpDir('approval-entries-empty-');
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('（空——无任何条目）');
    expect(outcome.text).toContain('deny 命中恒最先且终局');
  });
  it('六字段全列 + 载体路径注明', () => {
    const dir = tmpDir('approval-entries-full-');
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({
        entries: [
          { tool: 'bash', pattern: 'git status', decision: 'allow', reason: '看仓库状态不用问' },
          { tool: 'web_search', decision: 'deny' },
          { tool: 'write', pattern: '/tmp/x', decision: 'allow', effect: 'write', expiresAt: 1893456000000 },
        ],
      }),
    );
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('[0] tool=bash pattern=git status decision=allow reason=看仓库状态不用问');
    expect(outcome.text).toContain('[1] tool=web_search decision=deny');
    expect(outcome.text).toContain('[2] tool=write pattern=/tmp/x decision=allow effect=write');
    expect(outcome.text).toContain('expiresAt=');
    expect(outcome.text).toContain(TOOL_POLICY_BASENAME);
  });
  it('文件级坏形 = 拒 + 指名（preset 写动词同拒的前置证据）', () => {
    const dir = tmpDir('approval-entries-bad-');
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), '{broken');
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toContain('格式异常');
  });
  it('升格语境坏形指名真源（2026-09-13 复盘发现 #26）：唯旧 allowlist.json 坏形 → 回执点名旧名文件，不指错 tool-policy.json', () => {
    // 修前病灶：坏形回执一律手拼 join(dataDir, tool-policy.json)——升格语境
    // （新名缺席 + 唯旧名在场且坏形）下真源是 allowlist.json，指错文件会把
    // 用户引去修一个不存在的新名文件
    const dir = tmpDir('approval-entries-legacy-bad-');
    writeFileSync(join(dir, LEGACY_ALLOWLIST_BASENAME), '{broken');
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toContain(LEGACY_ALLOWLIST_BASENAME); // 指名真源（坏形旧名文件）
    expect(outcome.text).not.toContain(TOOL_POLICY_BASENAME); // 不指错文件（新名文件缺席）
  });
  it('memory 形 = 空面诚实（dataDir null）', () => {
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs());
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('策略表缺失');
  });
});

describe('explain（真裁决干跑——与守门行同一 matchToolPolicy/policyHitNote）', () => {
  /** 干跑夹具：deny 在前（序 0）+ allow（序 1）+ fs 前缀条目（序 2） */
  function seedPolicy(dir: string): void {
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({
        entries: [
          { tool: 'web_search', decision: 'deny', reason: '不想被搜' },
          { tool: 'bash', pattern: 'git status', decision: 'allow' },
          { tool: 'write', pattern: dir, decision: 'allow' },
        ],
      }),
    );
  }

  it('整名族 deny 命中：三档并列 + policy-deny:<序> 标注（与 gate 硬拒 reason 同源串）', () => {
    const dir = tmpDir('approval-explain-deny-');
    seedPolicy(dir);
    const outcome = runApprovalCommand({ sub: 'explain', tool: 'web_search' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('policy-deny:0');
    expect(outcome.text).toContain('硬拒');
    // 三档并列各占行
    expect(outcome.text).toContain('read 级别');
    expect(outcome.text).toContain('write 级别');
    expect(outcome.text).toContain('exec 级别');
  });

  it('bash 命令原文词干命中 allow：policy-allow:<序>（与 gate allowReason 同源串）', () => {
    const dir = tmpDir('approval-explain-bash-');
    seedPolicy(dir);
    // 环境变量前缀剥壳 → 词干 'git status' 命中（剥壳语义与守门行同源；
    // flag 形如 'git status --short' 属不可判定 miss——引擎「任何 flag 即 miss」律）
    const outcome = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: 'FOO=1 git status' },
      baseDirs({ dataDir: dir }),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('policy-allow:1');
    expect(outcome.text).toContain('免问放行');
  });

  it('bash 剥壳不可判定（管道）= 无命中照问', () => {
    const dir = tmpDir('approval-explain-pipe-');
    seedPolicy(dir);
    const outcome = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: 'git status | head' },
      baseDirs({ dataDir: dir }),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('无命中');
  });

  it('fs 族 pattern 必填（缺席 = 用法错）', () => {
    const dir = tmpDir('approval-explain-fsmiss-');
    seedPolicy(dir);
    const outcome = runApprovalCommand({ sub: 'explain', tool: 'write' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toContain('fs 写族');
  });

  it('fs 族前缀命中：写目标锚 workspace 解析 + 前缀条目 allow', () => {
    const dir = tmpDir('approval-explain-fs-');
    seedPolicy(dir);
    // 条目前缀 = dir 本身；相对 pattern 锚 workspace（/workspace/demo）
    const outcome = runApprovalCommand(
      { sub: 'explain', tool: 'write', pattern: join(dir, 'a.txt') },
      baseDirs({ dataDir: dir }),
    );
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('policy-allow:2');
  });

  it('无条目命中 = 无命中呈现（照问照审——不假报）', () => {
    const dir = tmpDir('approval-explain-none-');
    seedPolicy(dir);
    const outcome = runApprovalCommand({ sub: 'explain', tool: 'todo' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('无任何命中');
  });
});

describe('explain 新序位结论行（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L352 本日批注 ② + 主控补充注 R7 / S-a）', () => {
  /** 策略表夹具：指定条目 + 指定审批档下 explain bash <命令> 的全文 */
  function explainBash(command: string, policy: ApprovalPolicyMode, entries: unknown[] = []): string {
    const dir = tmpDir('approval-explain-order-');
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), JSON.stringify({ entries }));
    const outcome = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: command },
      baseDirs({
        dataDir: dir,
        status: { mode: 'workspace-write', policy, modeSource: 'CLI --preset', policySource: 'CLI --preset' },
      }),
    );
    expect(outcome.ok).toBe(true);
    return outcome.text;
  }
  /** exec 级别结论行（首行）与其后各行 */
  function linesOf(text: string): string[] {
    return text
      .split('\n')
      .filter((l) => !l.startsWith('explain '))
      .map((l) => l.trim());
  }

  it('锁 21 修前红：(3′) 命中 → 硬拒结论行（任何模式恒拒、不发起问询）——三审批档同形；不呈「免问放行」亦不呈「照问照审」', () => {
    for (const policy of ['ask', 'on-request', 'never'] as const) {
      const push = explainBash('git push origin main', policy);
      expect(linesOf(push)[0], policy).toBe(
        'exec 级别（命令「git push origin main」）：硬拒（EXEC_GIT_PUSH_DENIED——任何模式恒拒、不发起问询）',
      );
      expect(push).not.toContain('免问放行');
      expect(push).not.toContain('照问照审');
      const redirect = explainBash('echo hi > .git/HEAD', policy);
      expect(redirect).toContain('硬拒（EXEC_GIT_REDIRECT_DENIED——任何模式恒拒、不发起问询）');
    }
  });

  it('锁 21：(3′) 先于 allow 命中行——落表的 `bash git push` 类允许条目对该命令恒不命中（allow 命中行与条目行皆不出）', () => {
    const text = explainBash('git push', 'ask', [{ tool: 'bash', pattern: 'git push', decision: 'allow' }]);
    expect(linesOf(text)).toEqual([
      'exec 级别（命令「git push」）：硬拒（EXEC_GIT_PUSH_DENIED——任何模式恒拒、不发起问询）',
    ]);
    expect(text).not.toContain('policy-allow');
    expect(text).not.toContain('免问放行');
  });

  it('序：deny 命中行沿旧最先——`bash git push` deny 条目在场时呈 policy-deny 硬拒行（非 (3′) 行）', () => {
    const text = explainBash('git push', 'ask', [
      { tool: 'bash', pattern: 'git push', decision: 'deny', reason: '禁推' },
    ]);
    expect(text).toContain('policy-deny:0');
    expect(text).toContain('硬拒（用户主权，任何面不可翻转）');
    expect(text).not.toContain('EXEC_GIT_PUSH_DENIED');
  });

  it('锁 21b 修前红：(3″) 命中行先于 allow 命中行——同词干良性允许条目在场，`git stash drop` 仍「照问照审（已知危险命令：git 破坏性操作——落表允许条目与粘性不免问）」；allow 行不出', () => {
    const text = explainBash('git stash drop', 'ask', [{ tool: 'bash', pattern: 'git stash', decision: 'allow' }]);
    const lines = linesOf(text);
    expect(lines[0]).toBe(
      'exec 级别（命令「git stash drop」）：照问照审（已知危险命令：git 破坏性操作——落表允许条目与粘性不免问）',
    ); // 修前：免问放行（policy-allow:0）
    expect(lines[1]).toBe('（当前审批档 ask：照问照审（回落审批））');
    expect(text).not.toContain('policy-allow');
    expect(text).not.toContain('免问放行');
    // 对照：同条目对良性 `git stash` 照常免问（allow 命中行沿旧）
    const benign = explainBash('git stash', 'ask', [{ tool: 'bash', pattern: 'git stash', decision: 'allow' }]);
    expect(benign).toContain('policy-allow:0');
    expect(benign).toContain('免问放行（advisory——confine/沙箱面照走）');
  });

  it('锁 21 修前红：判据四命中（on-request × 围禁面 × 无升权申请 × 危险命令）→ 档位分支「照问照审（已知危险命令：<成员名>——on-request 下不免问）」', () => {
    const text = explainBash('rm -rf ./x', 'on-request');
    const lines = linesOf(text);
    expect(lines[0]).toBe(
      'exec 级别（命令「rm -rf ./x」）：照问照审（已知危险命令：递归或强制删除——落表允许条目与粘性不免问）',
    );
    expect(lines[1]).toBe('（当前审批档 on-request：照问照审（已知危险命令：递归或强制删除——on-request 下不免问））'); // 修前：免问放行（policy-on-request——…）
    expect(text).not.toContain('免问放行');
    expect(text).not.toContain('policy-on-request');
    // 对照：同档良性命令照免（既有免问行零变，尾注读作恰一次问询）
    const benign = explainBash('npm test', 'on-request');
    expect(benign).toContain(
      '免问放行（policy-on-request——沙箱内免问；confine/沙箱面照走）——携升权申请时由工具腿升权审批恰一次问询',
    );
  });

  it('S-a：never 档的危险命令命中行文案「直接拒绝（已知危险命令：<成员名>——当前审批策略下不问）」——不呈「照问照审」、不呈 policy-never 档位行', () => {
    const text = explainBash('rm -rf ./x', 'never');
    expect(linesOf(text)).toEqual([
      'exec 级别（命令「rm -rf ./x」）：直接拒绝（已知危险命令：递归或强制删除——当前审批策略下不问）',
    ]);
    expect(text).not.toContain('照问照审');
    expect(text).not.toContain('policy-never');
  });

  it('仅超帽命中形：成员名位取定句「命令嵌套层级超过 8 层，无法判定安全性——按危险命令处理」（定句逐字）；定句自带破折号——其后以分号接尾注（乙 S5：不双破折号连排）；多成员顿号连接', () => {
    const cappedCommand = `${'time '.repeat(9)}echo hi`;
    const capped = explainBash(cappedCommand, 'ask');
    expect(linesOf(capped)[0]).toBe(
      'exec 级别（命令「time time time time time time time time time echo hi」）：照问照审（命令嵌套层级超过 8 层，无法判定安全性——按危险命令处理；落表允许条目与粘性不免问）',
    );
    // 三档文案同律：on-request 判据四形 / never 命中行——定句后皆分号
    expect(linesOf(explainBash(cappedCommand, 'on-request'))[1]).toBe(
      '（当前审批档 on-request：照问照审（命令嵌套层级超过 8 层，无法判定安全性——按危险命令处理；on-request 下不免问））',
    );
    expect(linesOf(explainBash(cappedCommand, 'never'))[0]).toBe(
      'exec 级别（命令「time time time time time time time time time echo hi」）：直接拒绝（命令嵌套层级超过 8 层，无法判定安全性——按危险命令处理；当前审批策略下不问）',
    );
    const multi = explainBash('dd if=/dev/zero of=/dev/sda', 'ask');
    expect(linesOf(multi)[0]).toContain('已知危险命令：磁盘镜像写、写设备文件');
  });
});

describe('explain 档位感知（04 §9 ⑤ 追注——干跑携当前档、按无升权申请判；三档 × 围禁面内外 × 三族逐格）', () => {
  /** 三档闭集（逐格矩阵的一维——与 safety APPROVAL_POLICY_MODES 同序） */
  const POLICIES = ['ask', 'on-request', 'never'] as const;
  /** 空策略表数据目录（无命中——档位分支面） */
  function emptyPolicyDir(): string {
    const dir = tmpDir('approval-explain-mode-');
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), JSON.stringify({ entries: [] }));
    return dir;
  }
  function explainUnder(policy: ApprovalPolicyMode, tool: string, pattern?: string): string {
    const outcome = runApprovalCommand(
      { sub: 'explain', tool, ...(pattern !== undefined ? { pattern } : {}) },
      baseDirs({
        dataDir: emptyPolicyDir(),
        status: { mode: 'workspace-write', policy, modeSource: 'CLI --preset', policySource: 'CLI --preset' },
      }),
    );
    expect(outcome.ok).toBe(true);
    return outcome.text;
  }
  /** 整名族三档并列——取指定档位行做结论断言（不锁整行文案） */
  function levelLine(text: string, level: 'read' | 'write' | 'exec'): string {
    const line = text.split('\n').find((l) => l.trimStart().startsWith(`${level} 级别`));
    expect(line, `缺 ${level} 级别行`).toBeDefined();
    return line!;
  }
  /** 围禁面内族的结论行（fs = write 级别行；bash = exec 级别行） */
  function insideLine(policy: ApprovalPolicyMode, tool: 'write' | 'bash'): string {
    return levelLine(
      explainUnder(policy, tool, tool === 'write' ? join(tmpdir(), 'explain-mode-b.txt') : 'npm test'),
      tool === 'write' ? 'write' : 'exec',
    );
  }

  it('ask 档沿旧：三族无命一律「照问照审」——无免问、无直接拒', () => {
    for (const tool of ['write', 'bash'] as const) {
      const line = insideLine('ask', tool);
      expect(line).toContain('无命中');
      expect(line).toContain('照问照审');
      expect(line).not.toContain('免问放行');
      expect(line).not.toContain('直接拒');
      expect(line).not.toContain('policy-on-request');
      expect(line).not.toContain('policy-never');
    }
    const text = explainUnder('ask', 'todo');
    for (const level of ['write', 'exec'] as const) {
      expect(levelLine(text, level)).toContain('照问照审');
    }
    // ask 档汇总行沿旧
    expect(text).toContain('无任何命中——该工具照问照审');
  });

  it('on-request × 围禁面内（fs 写族／bash）：免问放行（policy-on-request——沙箱内免问）+ 升权尾注 + 各自「照走」尾注', () => {
    const fsLine = insideLine('on-request', 'write');
    expect(fsLine).toContain('免问放行');
    expect(fsLine).toContain('policy-on-request');
    expect(fsLine).toContain('沙箱内免问');
    expect(fsLine).toContain('携升权申请时由工具腿升权审批恰一次问询');
    // carve-out／fence／可写根三位不在干跑面——沿 allow 行既有「fence／可写根照走」形
    expect(fsLine).toContain('fence');
    expect(fsLine).toContain('可写根');
    expect(fsLine).not.toContain('照问照审');
    expect(fsLine).not.toContain('直接拒');

    const bashLine = insideLine('on-request', 'bash');
    expect(bashLine).toContain('免问放行');
    expect(bashLine).toContain('policy-on-request');
    expect(bashLine).toContain('沙箱内免问');
    expect(bashLine).toContain('携升权申请时由工具腿升权审批恰一次问询');
    // 沙箱 read-only 让棒不在干跑面——沿 allow 行既有「confine／沙箱面照走」形
    expect(bashLine).toContain('confine');
    expect(bashLine).not.toContain('照问照审');
    expect(bashLine).not.toContain('直接拒');
  });

  it('on-request × 围禁面外（整名族）：照问照审——与 ask 档同形，不冒 policy-on-request 免问', () => {
    const text = explainUnder('on-request', 'todo');
    for (const level of ['write', 'exec'] as const) {
      const line = levelLine(text, level);
      expect(line).toContain('无命中');
      expect(line).toContain('照问照审');
      expect(line).not.toContain('免问放行');
      expect(line).not.toContain('policy-on-request');
      expect(line).not.toContain('直接拒');
    }
  });

  it('never 档：三族无命一律「直接拒（policy-never——不发起问询）」——不写「照问照审」、不写「无审批面」', () => {
    for (const tool of ['write', 'bash'] as const) {
      const line = insideLine('never', tool);
      expect(line).toContain('无命中');
      expect(line).toContain('直接拒');
      expect(line).toContain('policy-never');
      expect(line).toContain('不发起问询');
      expect(line).not.toContain('照问照审');
      expect(line).not.toContain('无审批面');
      expect(line).not.toContain('免问放行');
    }
    const text = explainUnder('never', 'todo');
    for (const level of ['write', 'exec'] as const) {
      const line = levelLine(text, level);
      expect(line).toContain('直接拒');
      expect(line).toContain('policy-never');
      expect(line).toContain('不发起问询');
      expect(line).not.toContain('照问照审');
      expect(line).not.toContain('无审批面');
    }
    // 汇总行同档位感知——不得再以「照问照审」概括 write／exec 档
    expect(text).toContain('无任何命中');
    expect(text).not.toContain('该工具照问照审');
  });

  it('整名族 read 档行：任何审批档都走 read 放行，不进档位分支（三档逐档）', () => {
    for (const policy of POLICIES) {
      const line = levelLine(explainUnder(policy, 'todo'), 'read');
      expect(line).toContain('无命中');
      expect(line).toContain('放行');
      expect(line).toContain('read');
      expect(line).not.toContain('照问照审');
      expect(line).not.toContain('直接拒');
      expect(line).not.toContain('policy-on-request');
      expect(line).not.toContain('policy-never');
    }
  });

  it('策略表 allow／deny 命中仍先于档位分支呈现（评估序 (1)／(4) 在前）', () => {
    const dir = tmpDir('approval-explain-mode-hit-');
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({
        entries: [
          { tool: 'bash', pattern: 'npm test', decision: 'allow' },
          { tool: 'write', pattern: dir, decision: 'deny', reason: '禁写' },
        ],
      }),
    );
    const run = (policy: ApprovalPolicyMode, tool: string, pattern: string): string => {
      const outcome = runApprovalCommand(
        { sub: 'explain', tool, pattern },
        baseDirs({ dataDir: dir, status: { mode: 'workspace-write', policy, modeSource: 'x', policySource: 'x' } }),
      );
      expect(outcome.ok).toBe(true);
      return outcome.text;
    };
    // never + allow 命中：呈现命中（免问放行 advisory），不呈现档位分支的直接拒
    const allowUnderNever = run('never', 'bash', 'npm test');
    expect(allowUnderNever).toContain('policy-allow:0');
    expect(allowUnderNever).toContain('免问放行');
    expect(allowUnderNever).not.toContain('直接拒');
    // on-request + allow 命中：来源是策略表条目，不冒 policy-on-request
    const allowUnderOnRequest = run('on-request', 'bash', 'npm test');
    expect(allowUnderOnRequest).toContain('policy-allow:0');
    expect(allowUnderOnRequest).not.toContain('policy-on-request');
    // on-request + deny 命中：硬拒行在前，不呈现免问放行
    const denyUnderOnRequest = run('on-request', 'write', join(dir, 'a.txt'));
    expect(denyUnderOnRequest).toContain('policy-deny:1');
    expect(denyUnderOnRequest).toContain('硬拒');
    expect(denyUnderOnRequest).not.toContain('policy-on-request');
  });

  it('同判同源锁：三档 × 三族逐格——守门行 (5′) 免问位与 explain 干跑结论同判（同一纯函数，非第二实现）', async () => {
    const dir = emptyPolicyDir();
    const ws = tmpDir('approval-explain-sync-');
    /** 三族：fs 写族（write）／沙箱 exec 腿（bash）／整名族宿主侧（todo，write 档） */
    const cases: ReadonlyArray<{
      readonly tool: string;
      readonly effect: ToolEffect;
      readonly args: Record<string, unknown>;
      readonly pattern?: string;
      readonly level: 'write' | 'exec';
    }> = [
      { tool: 'write', effect: 'write', args: { path: join(ws, 'a.txt') }, pattern: join(ws, 'a.txt'), level: 'write' },
      { tool: 'bash', effect: 'exec', args: { command: 'npm test' }, pattern: 'npm test', level: 'exec' },
      { tool: 'todo', effect: 'write', args: {}, level: 'exec' },
    ];
    for (const policy of POLICIES) {
      // 守门行真派发（可编程审批恒拒——免问位放行时零审批交互，照入 (6) 时恰一问）
      const dispatch = new EventDispatch();
      dispatch.registerEventNames(TOOL_EVENT_NAMES);
      let asks = 0;
      installSafetyGate(dispatch, {
        approval: {
          policyMode: policy,
          ask: async () => {
            asks += 1;
            return { outcome: 'rejected', source: 'user' };
          },
        },
        workspace: ws,
        mode: () => 'workspace-write',
        dataDir: join(dir, 'host-data'),
      });
      for (const c of cases) {
        asks = 0;
        const tool: ToolDefinition = {
          name: c.tool,
          description: '同步对拍工具',
          parameters: {},
          effect: c.effect,
          execute: async () => ({ content: [] }),
        };
        const out = await dispatch.waterfall<GateInput>(TOOL_EVENT_NAMES[0]!, {
          tool,
          args: c.args,
          toolCallId: 'sync-call',
          mutated: false,
        });
        const gateExempt = out.allowReason === 'policy-on-request';
        // 守门行免问 ⇔ 零审批交互；未免 ⇔ 照入 (6) 恰一问
        expect(asks, `${policy} × ${c.tool}：守门行`).toBe(gateExempt ? 0 : 1);
        // explain 干跑同一格的结论行（携当前档、按无升权申请判）
        const outcome = runApprovalCommand(
          { sub: 'explain', tool: c.tool, ...(c.pattern !== undefined ? { pattern: c.pattern } : {}) },
          baseDirs({
            dataDir: dir,
            status: { mode: 'workspace-write', policy, modeSource: 'x', policySource: 'x' },
          }),
        );
        expect(outcome.ok).toBe(true);
        const line = levelLine(outcome.text, c.level);
        const explainExempt = line.includes('policy-on-request');
        expect(explainExempt, `${policy} × ${c.tool}：explain 与守门行同判`).toBe(gateExempt);
        // 结论行选路同因：never → 直接拒；其余未免格 → 照问照审
        if (!gateExempt) {
          expect(line).toContain(policy === 'never' ? '直接拒' : '照问照审');
        }
      }
    }
  });
});

describe('explain 四档分支 auto-approve（2026-12-07 全自动审批策略值批——04 §9 L352 本日批注 + 主控补充注〔承乙路 B2 / S3 / S4〕三处同改）', () => {
  const AA = 'auto-approve' as const;
  function emptyPolicyDir(): string {
    const dir = tmpDir('approval-explain-auto-');
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), JSON.stringify({ entries: [] }));
    return dir;
  }
  function explainUnder2(mode: 'danger' | 'workspace-write', tool: string, pattern?: string): string {
    const outcome = runApprovalCommand(
      { sub: 'explain', tool, ...(pattern !== undefined ? { pattern } : {}) },
      baseDirs({
        dataDir: emptyPolicyDir(),
        status: { mode, policy: AA, modeSource: 'CLI --sandbox', policySource: 'CLI --approval' },
      }),
    );
    expect(outcome.ok).toBe(true);
    return outcome.text;
  }
  function levelLine(text: string, level: 'read' | 'write' | 'exec'): string {
    const line = text.split('\n').find((l) => l.trimStart().startsWith(`${level} 级别`));
    expect(line, `缺 ${level} 级别行`).toBeDefined();
    return line!;
  }

  it('【修前红】auto-approve × danger：围禁面内免问放行（policy-auto-approve——全自动，含已知危险命令）；围禁面之外免问放行（——全自动，含宿主侧工具）；任一处不出「照问照审」', () => {
    const inside = explainUnder2('danger', 'bash', 'rm -rf ./x');
    expect(levelLine(inside, 'exec')).toContain('免问放行（policy-auto-approve——全自动，含已知危险命令'); // 括注后接「照走」尾注（沿旧式）
    expect(inside).not.toContain('照问照审');
    expect(inside).not.toContain('照问照审（已知危险命令'); // 危险命令命中行不出（(3″) 只辖 ask / on-request）
    expect(inside).not.toContain('落表允许条目与粘性不免问');
    const fs = explainUnder2('danger', 'write', join(tmpdir(), 'explain-auto-a.txt'));
    expect(levelLine(fs, 'write')).toContain('免问放行（policy-auto-approve——全自动，含已知危险命令');
    const host = explainUnder2('danger', 'plugin_install');
    for (const level of ['write', 'exec'] as const) {
      expect(levelLine(host, level)).toContain('免问放行（policy-auto-approve——全自动，含宿主侧工具）');
    }
    expect(host).not.toContain('照问照审');
  });

  it('【修前红】auto-approve × workspace-write：围禁面内免问放行（含已知危险命令）；围禁面之外直接拒（policy-auto-approve——沙箱在座，不授沙箱外权限）；整名族汇总行同判；任一处不出「照问照审」', () => {
    const inside = explainUnder2('workspace-write', 'bash', 'rm -rf ./x');
    expect(levelLine(inside, 'exec')).toContain('免问放行（policy-auto-approve——全自动，含已知危险命令');
    const host = explainUnder2('workspace-write', 'plugin_install');
    for (const level of ['write', 'exec'] as const) {
      expect(levelLine(host, level)).toContain('直接拒（policy-auto-approve——沙箱在座，不授沙箱外权限）');
    }
    expect(host).not.toContain('照问照审');
    expect(host).toContain('（无任何命中——write／exec 档直接拒（policy-auto-approve——沙箱在座，不授沙箱外权限））'); // 汇总行按同一纯函数取尾句
    // read 档行任何审批档都走 (3) 放行——不进档位分支（零变）
    expect(levelLine(host, 'read')).toContain('read 档放行');
  });

  // 码面冷读甲路 F1：explain 在「auto-approve × 危险命令命中 × 落表 allow 命中」须与守门同判——先判 allow 命中
  //（04 L350 承乙路 B1/B4 注 ③：allow 命中时 (4) 照放行、章词 policy-allow:<序>；无 allow 命中才到 (5′)）
  it('【修前红】auto-approve × 危险命令命中 × 落表 allow 命中 → explain 出「命中 policy-allow:0 → 免问放行」+ 条目行、不含「无命中」；与守门 allowReason 同判（同源锁）', async () => {
    const dir = tmpDir('approval-explain-auto-allow-');
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({ entries: [{ tool: 'bash', pattern: 'git stash', decision: 'allow' }] }),
    );
    const text = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: 'git stash drop' },
      baseDirs({
        dataDir: dir,
        status: { mode: 'danger', policy: AA, modeSource: 'CLI --sandbox', policySource: 'CLI --approval' },
      }),
    );
    expect(text.ok).toBe(true);
    const execLine = text.text.split('\n').find((l) => l.trimStart().startsWith('exec 级别'))!;
    expect(execLine).toContain('命中 policy-allow:0');
    expect(execLine).toContain('免问放行（advisory——confine/沙箱面照走）');
    expect(execLine).not.toContain('无命中'); // 头句「无命中的结论按…判」是条件从句——只判结论行
    expect(text.text).not.toContain('policy-auto-approve'); // (4) 在前——章词是 policy-allow，不落 (5′)
    // 条目行特征串（码面冷读甲路闭合确认 N1——修前 toContain('git stash') 被结论行的命令原文满足：弱锁）
    expect(text.text).toContain('[0] tool=bash pattern=git stash decision=allow');
    // 无 allow 命中（空表）才到 (5′)——既有读数零变
    const noHit = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: 'git stash drop' },
      baseDirs({
        dataDir: emptyPolicyDir(),
        status: { mode: 'danger', policy: AA, modeSource: 'CLI --sandbox', policySource: 'CLI --approval' },
      }),
    );
    expect(noHit.text).toContain('无命中——免问放行（policy-auto-approve');
    // 同源锁：守门真派发同输入——allowReason = policy-allow:0、零审批调用（explain 的结论行与守门章词同源）
    const dispatch = new EventDispatch();
    dispatch.registerEventNames(TOOL_EVENT_NAMES);
    let asks = 0;
    installSafetyGate(dispatch, {
      approval: {
        policyMode: AA,
        ask: async () => {
          asks += 1;
          return { outcome: 'rejected' as const, source: 'policy-auto-approve' as const };
        },
      },
      workspace: '/workspace/demo',
      mode: () => 'danger',
      dataDir: dir,
      toolPolicy: [{ tool: 'bash', pattern: 'git stash', decision: 'allow' }],
    });
    const out = await dispatch.waterfall<GateInput>(TOOL_EVENT_NAMES[0]!, {
      tool: { name: 'bash', description: '', parameters: {}, effect: 'exec', execute: async () => ({ content: [] }) },
      args: { command: 'git stash drop' },
      toolCallId: 'c',
      mutated: false,
    });
    expect(out.allowReason).toBe('policy-allow:0');
    expect(out.outcome).toBeUndefined();
    expect(asks).toBe(0);
  });

  it('对照（零变）：on-request × 同输入（危险命令命中 × 落表 allow 命中）——(3″) 命中行 + 档位分支照问照审，allow 命中行不出（S-a）', () => {
    const dir = tmpDir('approval-explain-or-allow-');
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({ entries: [{ tool: 'bash', pattern: 'git stash', decision: 'allow' }] }),
    );
    const text = runApprovalCommand(
      { sub: 'explain', tool: 'bash', pattern: 'git stash drop' },
      baseDirs({
        dataDir: dir,
        status: { mode: 'danger', policy: 'on-request', modeSource: 'CLI', policySource: 'CLI' },
      }),
    );
    expect(text.text).toContain('照问照审（已知危险命令');
    expect(text.text).toContain('落表允许条目与粘性不免问');
    expect(text.text).not.toContain('免问放行（advisory');
  });

  it('免问放行行的升权尾注（干跑恒无实参——结构性不可达，只作尾注）：「携升权申请时直接拒、不发起询问」', () => {
    const inside = explainUnder2('danger', 'bash', 'npm test');
    expect(levelLine(inside, 'exec')).toContain('携升权申请时直接拒、不发起询问');
  });

  it('同判同源锁：auto-approve 四格——守门行 (5′) 免问位与 explain 干跑结论同判（同一纯函数、同读沙箱档现值）', async () => {
    for (const mode of ['danger', 'workspace-write'] as const) {
      const dispatch = new EventDispatch();
      dispatch.registerEventNames(TOOL_EVENT_NAMES);
      let answererAsks = 0; // answerer 侧问询（asked 落账位）——恒拒位经服务走 decided 单腿不计入
      let serviceCalls = 0;
      installSafetyGate(dispatch, {
        approval: {
          policyMode: AA,
          ask: async () => {
            serviceCalls += 1;
            return { outcome: 'rejected' as const, source: 'policy-auto-approve' as const };
          },
        },
        workspace: '/workspace/demo',
        mode: () => mode,
        dataDir: join(tmpdir(), 'approval-explain-auto-datadir'),
      });
      const verdict = adjudicateOnRequestExemption({
        policyMode: AA,
        sandboxMode: mode,
        toolName: 'todo',
        args: undefined,
      });
      const out = await dispatch.waterfall<GateInput>(TOOL_EVENT_NAMES[0]!, {
        tool: {
          name: 'todo',
          description: '',
          parameters: {},
          effect: 'write',
          execute: async () => ({ content: [] }),
        },
        args: {},
        toolCallId: 'c',
        mutated: false,
      });
      expect(verdict.exempt, mode).toBe(mode === 'danger');
      if (verdict.exempt) expect(out.outcome).toBeUndefined();
      else expect(out.outcome?.action).toBe('block');
      expect(answererAsks, mode).toBe(0);
      expect(serviceCalls, mode).toBe(mode === 'danger' ? 0 : 1); // 沙箱在座：恒拒位经服务落 decided 单腿（审计）
    }
  });
});

describe('status 邻句（2026-12-05 YOLO 线 Stage 1 热载——04 §9 L354 F6 ③ 用户面句连坐）', () => {
  it('【修前红】策略表半边改述「本进程写入的条目即刻生效，手编文件的改动须重启生效」；预设行两旋钮半边 = 以后启动的默认值、当前会话不变（会话内经 /permissions 切换）', () => {
    const outcome = runApprovalCommand({ sub: 'status' }, baseDirs());
    expect(outcome.ok).toBe(true);
    // 两轴读面半句终形（04 §9 L352 F4——/approval 读面批：读当前会话现值）
    expect(outcome.text).toContain('sandbox 模式与审批策略读当前会话现值');
    expect(outcome.text).not.toContain('为启动时加载的副本');
    // 策略表半边（旧句「本面为启动时加载的副本」对策略表失实——热载后本进程写入即刻生效）
    expect(outcome.text).toContain('策略表经本进程写入的条目即刻生效');
    expect(outcome.text).toContain('手编文件的改动须重启生效');
    expect(outcome.text).not.toContain('本面为启动时加载的副本');
    // 预设行：写盘动词辖两旋钮——半边标点取规范逐字（2026-12-05 码面冷读二轮 S-4 清偿——07 §4.1
    // L322 主控裁定注 ② / 04 §9 L352 主控裁定注 ②「两处同形」给字面）：「以后启动的默认值；当前会话
    // 不变（会话内经 /permissions 切换）」；落码自拟的「默认值，」改回「默认值；」（not.toContain 防回潮）
    expect(outcome.text).toContain(
      'sandbox 模式与审批策略为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）',
    );
    expect(outcome.text).not.toContain('默认值，当前会话不变');
    // 嵌套括注取规范定句字面的圆括号形（04 §9 L352 主控裁定注 ②——43bf687 裁定；嵌套括注不入批注体〔〕）
    expect(outcome.text).toContain('当前会话不变（会话内经 /permissions 切换）');
    expect(outcome.text).not.toContain('〔会话内经 /permissions 切换〕');
    expect(outcome.text).toContain('策略表本进程写入的条目即刻生效，手编文件的改动须重启生效');
    expect(outcome.text).not.toContain('下次启动/新装配生效');
    expect(outcome.text).not.toContain('当前进程不变');
  });
});

describe('用法文本与 entries 段头的生效时点句（2026-12-05 码面冷读闸须修 N2——04 §9 L354 主控裁定注读法乙 + F6 ③ 同句族连坐；三句规范无定句，连接框架为自拟、半边措辞取 F6 ③ 定句字面）', () => {
  it('【修前红】APPROVAL_USAGE 两行随热载改述：entries 行不再写「启动时加载副本之外的实际内容」、preset 行不再写「下次启动/新装配生效」', () => {
    // entries 行：策略表半边 = F6 ③ 定句「本进程写入的条目即刻生效，手编文件的改动须重启生效」
    expect(APPROVAL_USAGE).toContain(
      '策略表全列（立即读取 tool-policy.json 的当前内容——本进程写入的条目即刻生效，手编文件的改动须重启生效）',
    );
    expect(APPROVAL_USAGE).not.toContain('启动时加载副本');
    // preset 行：两旋钮半边 =「以后启动的默认值；当前会话不变（会话内经 /permissions 切换）」；
    // 策略表半边 = 建议集追加的条目即刻生效（热载后同进程即执法——修前句对建议条目是假句）。
    // 半边标点与 status 预设行 / preset 回执同形取「；」（2026-12-05 码面冷读三轮——主控裁定 ⑦）
    expect(APPROVAL_USAGE).toContain(
      '预设写盘（conservative|balanced|open——sandbox 模式与审批策略写入 settings.json，作为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）；建议集追加的条目即刻生效）',
    );
    expect(APPROVAL_USAGE).not.toContain('默认值，当前会话不变');
    expect(APPROVAL_USAGE).not.toContain('下次启动/新装配生效');
    expect(APPROVAL_USAGE).not.toContain('新装配');
    // 改措辞不丢行：四动词行齐 + 尾注（CLI 面对照句）在
    expect(APPROVAL_USAGE.split('\n').filter((line) => /^  (status|entries|explain|preset)/.test(line))).toHaveLength(
      4,
    );
    expect(APPROVAL_USAGE).toContain('（CLI 面无本命令——「berry run --preset <名>」为逐次生效不写盘）');
  });

  it('【修前红】entries 段头不再写「启动时加载的是当时副本，两时点可能不同」——热载后执法面 = 启动加载 + 本进程追加，手编条目须重启才入表', () => {
    const dir = tmpDir('approval-entries-head-');
    const outcome = runApprovalCommand({ sub: 'entries' }, baseDirs({ dataDir: dir }));
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain(
      `策略表（立即读取 ${join(dir, TOOL_POLICY_BASENAME)} 的当前内容——本进程写入的条目即刻生效，手编文件的改动须重启生效）：`,
    );
    expect(outcome.text).not.toContain('启动时加载的是当时副本');
    expect(outcome.text).not.toContain('两时点可能不同');
    // 段体与命中序说明不受措辞改动影响（全列 + 命中序两锚在）
    expect(outcome.text).toContain('（空——无任何条目）');
    expect(outcome.text).toContain('deny 命中恒最先且终局');
  });
});

describe('preset（写盘动词——两旋钮 + 建议集 + 审计恰一笔）', () => {
  it('open 首切：两键落盘 + 七条建议集 append + 审计恰一笔（载荷四值）', () => {
    const dir = tmpDir('approval-preset-open-');
    const applied: Array<{ preset: string; sandboxMode: string; approvalPolicy: string; appended: number }> = [];
    const outcome = runApprovalCommand(
      { sub: 'preset', name: 'open' },
      baseDirs({
        dataDir: dir,
        onPresetApplied: (p, m, pol, a) =>
          void applied.push({ preset: p, sandboxMode: m, approvalPolicy: pol, appended: a }),
      }),
    );
    expect(outcome.ok).toBe(true);
    // settings 两键
    const settings = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(settings).toEqual({ sandboxMode: 'workspace-write', approvalPolicy: 'on-request' }); // 预设翻档（balanced / open 配 on-request——乙路 §3.2 (A) 类断言翻值）
    // 建议集七条（fs 两件 pattern=workspace 根 + bash 五词干）
    const load = readToolPolicy(dir);
    expect(load.healthy).toBe(true);
    expect(load.entries).toHaveLength(7);
    expect(load.entries.filter((e) => e.tool === 'bash')).toHaveLength(5);
    // 审计恰一笔 + 载荷
    expect(applied).toEqual([
      { preset: 'open', sandboxMode: 'workspace-write', approvalPolicy: 'on-request', appended: 7 },
    ]);
    // 回执生效时点句（2026-12-05 YOLO 线 Stage 1 热载翻档——04 §9 L354 主控裁定注
    // 读法乙 + F6 ③ / R1 辖句收窄）：两旋钮 = 以后启动的默认值、当前会话不变（会话内经
    // /permissions 切换）；策略表本进程写入的条目即刻生效、手编文件的改动须重启生效。
    // 旧句「下次启动/新装配生效」「当前进程不变」退役（not.toContain 防回潮）；
    // 「或新会话」旧词锁维持（两旋钮位不因新会话重读）
    expect(outcome.text).toContain('以后启动的默认值');
    // 两旋钮半边标点取规范逐字（2026-12-05 码面冷读二轮 S-4 清偿——07 §4.1 L322 主控裁定注 ② / 04 §9
    // L352 主控裁定注 ②「两处同形」给字面）：落码自拟的破折号「默认值——」改回「默认值；」
    expect(outcome.text).toContain(
      'sandbox 模式与审批策略为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）',
    );
    expect(outcome.text).not.toContain('默认值——当前会话不变');
    expect(outcome.text).toContain('策略表本进程写入的条目即刻生效，手编文件的改动须重启生效');
    expect(outcome.text).not.toContain('下次启动/新装配生效');
    expect(outcome.text).not.toContain('当前进程不变');
    expect(outcome.text).not.toContain('或新会话');
  });

  it('【修前红】always 回写热载——preset 建议条目展开同律：每条 appended 即回调 onToolPolicyAppended（携与文件逐字同的落表行形）；duplicate / 整体拒绝零回调', () => {
    const dir = tmpDir('approval-preset-hot-');
    const merged: ToolPolicyEntry[] = [];
    const deps = baseDirs({ dataDir: dir, onToolPolicyAppended: (entry) => void merged.push(entry) });
    const first = runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    expect(first.ok).toBe(true);
    // 七条——行形与文件逐字同（活表与文件不脱钩的结构保证：行形单源 toolPolicyEntryOf）
    expect(merged).toHaveLength(7);
    expect(merged).toEqual(readToolPolicy(dir).entries);
    // 重复切 open：七条全 duplicate（文件未变）——零回调（活表不动）
    runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    expect(merged).toHaveLength(7);
    // balanced：建议集空——零回调
    runApprovalCommand({ sub: 'preset', name: 'balanced' }, deps);
    expect(merged).toHaveLength(7);
    // 策略表坏形期整体拒绝：零条目追加——零回调
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), '{broken');
    const rejected = runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    expect(rejected.ok).toBe(false);
    expect(merged).toHaveLength(7);
  });

  it('重复切 open：幂等去重 appended=0 + 审计仍一笔', () => {
    const dir = tmpDir('approval-preset-dup-');
    const applied: number[] = [];
    const deps = baseDirs({ dataDir: dir, onPresetApplied: (_p, _m, _pol, a) => void applied.push(a) });
    runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    const second = runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    expect(second.ok).toBe(true);
    expect(readToolPolicy(dir).entries).toHaveLength(7); // 不二写
    expect(applied).toEqual([7, 0]); // 两笔各恰一次——第二笔 appended=0
  });

  it('balanced 切换：两键落盘 + 零条目写入 + 不删既有条目（切回不清账律）', () => {
    const dir = tmpDir('approval-preset-balanced-');
    const applied: number[] = [];
    const deps = baseDirs({ dataDir: dir, onPresetApplied: (_p, _m, _pol, a) => void applied.push(a) });
    runApprovalCommand({ sub: 'preset', name: 'open' }, deps);
    const second = runApprovalCommand({ sub: 'preset', name: 'balanced' }, deps);
    expect(second.ok).toBe(true);
    const settings = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(settings).toEqual({ sandboxMode: 'workspace-write', approvalPolicy: 'on-request' }); // 预设翻档（balanced / open 配 on-request——乙路 §3.2 (A) 类断言翻值）
    expect(readToolPolicy(dir).entries).toHaveLength(7); // 建议条目是已生效授权，撤除归手删
    expect(applied).toEqual([7, 0]);
  });

  it('半应用防护：策略表坏形全拒（settings 不写 + 零审计）', () => {
    const dir = tmpDir('approval-preset-half-');
    writeFileSync(join(dir, TOOL_POLICY_BASENAME), '{broken');
    const applied: number[] = [];
    const outcome = runApprovalCommand(
      { sub: 'preset', name: 'open' },
      baseDirs({ dataDir: dir, onPresetApplied: (_p, _m, _pol, a) => void applied.push(a) }),
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toContain('整体拒绝');
    expect(applied).toEqual([]); // 失败零落账
  });

  it('未知名拒 + memory 形拒（零副作用零审计）', () => {
    const applied: number[] = [];
    const unknown = runApprovalCommand(
      { sub: 'preset', name: 'yolo' },
      baseDirs({ dataDir: '/nonexistent', onPresetApplied: (_p, _m, _pol, a) => void applied.push(a) }),
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.text).toContain('未知预设名');
    const memory = runApprovalCommand(
      { sub: 'preset', name: 'open' },
      baseDirs({ onPresetApplied: (_p, _m, _pol, a) => void applied.push(a) }),
    );
    expect(memory.ok).toBe(false);
    expect(memory.text).toContain('纯 memory');
    expect(applied).toEqual([]);
  });
});
