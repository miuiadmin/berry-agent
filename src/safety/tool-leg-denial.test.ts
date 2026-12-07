/**
 * safety/tool-leg-denial 测试——工具腿必拒不问位（守门评估序 (3′)）的判定与报文单源
 * （2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 本日批注 ④ / 04 §8 L300 本日批注）。
 *
 * 锁三面：①判定与词法层两判同裁决（parity——本件只调用不改命中面）；②守门 reason 与
 * 工具腿抛错同码同文的报文单源（腿一 / 腿三报文逐字、`[码] 报文` 前缀形）；③腿三超帽
 * 形文案单列（不冒称 git push——04 L350 行尾主控裁定注 B）。
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findGitRedirectViolations, isGitPushAttempt } from './git-guard.js';
import {
  adjudicateToolLegDenial,
  gitPushDeniedMessage,
  hasConcretePushHit,
  gitRedirectDeniedMessage,
  nestedTooDeepDeniedMessage,
  toolLegDenialText,
} from './tool-leg-denial.js';

describe('adjudicateToolLegDenial——判定与词法层两判同裁决（只调用、不改命中面）', () => {
  const cwd = join(tmpdir(), 'berry-tool-leg-cwd');

  it('腿一命中 → EXEC_GIT_REDIRECT_DENIED（违例词面入报文）；未命中零结论', () => {
    const denial = adjudicateToolLegDenial('echo hi > .git/HEAD', cwd);
    expect(denial?.code).toBe('EXEC_GIT_REDIRECT_DENIED');
    expect(denial?.message).toContain('.git/HEAD');
    expect(denial?.depthCapped).toBe(false);
    // 同裁决：违例词面 = findGitRedirectViolations 产物
    expect(denial?.message).toContain(findGitRedirectViolations('echo hi > .git/HEAD', cwd).join('、'));
    expect(adjudicateToolLegDenial('echo hi > notes.txt', cwd)).toBeUndefined();
    expect(adjudicateToolLegDenial('echo hi > .gitignore', cwd)).toBeUndefined(); // .gitignore 不误伤
  });

  it('腿三命中 → EXEC_GIT_PUSH_DENIED；两判同false时零结论', () => {
    for (const command of [
      'git push',
      'git push origin main',
      'git -C sub push',
      'GIT_DIR=.git git push',
      'git status && git push',
      'if true; then git push; fi', // (q) 同施——控制流包裹形
    ]) {
      expect(adjudicateToolLegDenial(command, cwd)?.code, command).toBe('EXEC_GIT_PUSH_DENIED');
      expect(adjudicateToolLegDenial(command, cwd)?.depthCapped, command).toBe(false);
    }
    for (const command of ['git commit -m push', 'git status', 'echo git push', 'git fetch origin']) {
      expect(adjudicateToolLegDenial(command, cwd), command).toBeUndefined();
    }
  });

  it('腿一先于腿三（与工具腿修前两步序一致）：同时命中取腿一码', () => {
    // `cd .git && git push`：git push 段命中腿三；重定向目标不在场——构造两判同真形
    // 需重定向落 .git 且含 push 段
    const both = 'echo x > .git/config; git push';
    expect(findGitRedirectViolations(both, cwd)).toEqual(['.git/config']);
    expect(isGitPushAttempt(both)).toBe(true);
    expect(adjudicateToolLegDenial(both, cwd)?.code).toBe('EXEC_GIT_REDIRECT_DENIED');
  });

  it('parity 锁：任一命令的截获结论 = 腿一违例非空 ∨ 腿三截获（词法层漂移即红）', () => {
    const vectors = [
      'git push',
      'git push --force origin main',
      'git -c k=v push',
      'git $(echo push)',
      'echo x > .git/config',
      'cd .git && > config',
      'echo "$(git push)"', // 引号内不是段界——腿三不截获（已登记边界）
      'echo git push',
      'npm test',
      '',
    ];
    for (const command of vectors) {
      const expected = findGitRedirectViolations(command, cwd).length > 0 || isGitPushAttempt(command);
      expect(adjudicateToolLegDenial(command, cwd) !== undefined, JSON.stringify(command)).toBe(expected);
    }
  });

  it('词法解析锚随 cwd：符号链目录下的相对重定向目标经锚解析后命中 / 换锚不命中', () => {
    const root = mkdtempSync(join(tmpdir(), 'berry-tool-leg-anchor-'));
    try {
      const real = join(root, 'real');
      mkdirSync(join(real, '.git'), { recursive: true });
      // link 是指向 .git 目录的符号链（名不含 .git）
      symlinkSync(join(real, '.git'), join(root, 'link'), 'dir');
      // `cd link && > config`：词面 resolved = <root>/link/config（无 .git 组件）；
      // canonical 经符号链解析 = <root>/real/.git/config——锚 = link 的父目录才命中；
      // 换锚到 real（其下无 link）即零结论
      expect(findGitRedirectViolations('cd link && > config', root)).toEqual(['config']);
      expect(adjudicateToolLegDenial('cd link && > config', root)?.code).toBe('EXEC_GIT_REDIRECT_DENIED');
      expect(adjudicateToolLegDenial('cd link && > config', real)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('拒因报文单源（守门 reason 与工具腿抛错同码同文）', () => {
  it('腿一报文逐字（工具腿修前字面原样——报文迁移单源零改写）', () => {
    expect(gitRedirectDeniedMessage(['.git/HEAD'])).toBe(
      'bash 重定向目标落在 .git 版本史内（.git/HEAD）——carve-out 平台底线：任何模式恒不可写、无升权出路（04 §8 carve-out 条款）；git 元数据操作请走 git 命令白名单形（add/commit/branch 等直陈命令，不带命令替换/子壳）',
    );
    expect(gitRedirectDeniedMessage(['a', 'b'])).toContain('（a、b）'); // 多违例顿号连接
  });

  it('腿三报文逐字（工具腿修前字面原样）', () => {
    expect(gitPushDeniedMessage()).toBe(
      'git push 外推动作全模式截获（EXEC_GIT_PUSH_DENIED——04 §8 腿三）：发布动作走宿主编排面（issue 场景经危险闸 deliver 腿预授权执法）或人面自跑；本地工作（commit/branch 等）不受影响',
    );
  });

  it('`[码] 报文` 前缀形（回模型面同工具腿抛错编码形；不叠沙箱拒绝标记、不带升权提示）', () => {
    const text = toolLegDenialText({
      code: 'EXEC_GIT_PUSH_DENIED',
      message: gitPushDeniedMessage(),
      depthCapped: false,
    });
    expect(text).toBe(`[EXEC_GIT_PUSH_DENIED] ${gitPushDeniedMessage()}`);
    expect(text).not.toContain('[sandbox:'); // 不叠 sandboxDenialMarker
    expect(text).not.toContain('[sandbox hint:'); // 不带 escalationHintMarker
  });
});

describe('腿三超帽形——fail-closed 截获、拒因文案单列（不冒称 git push）', () => {
  const cwd = join(tmpdir(), 'berry-tool-leg-cwd');

  it('深度帽 8：恰 8 层不截获、第 9 层超帽截获且 depthCapped 旗真', () => {
    const eight = `${'! '.repeat(8)}echo hi`;
    const nine = `${'! '.repeat(9)}echo hi`;
    expect(adjudicateToolLegDenial(eight, cwd)).toBeUndefined();
    expect(isGitPushAttempt(nine)).toBe(true); // 词法层：超帽即截获
    const denial = adjudicateToolLegDenial(nine, cwd);
    expect(denial?.code).toBe('EXEC_GIT_PUSH_DENIED');
    expect(denial?.depthCapped).toBe(true);
    expect(denial?.message).toBe(nestedTooDeepDeniedMessage());
  });

  it('超帽报文单列一句：含层级与上限字样、不以「git push 外推动作全模式截获」冒称', () => {
    const message = nestedTooDeepDeniedMessage();
    expect(message).toContain('超过 8 层');
    expect(message.startsWith('git push 外推动作全模式截获')).toBe(false);
    expect(message).toContain('EXEC_GIT_PUSH_DENIED'); // 码仍在报文内（模型面可据码自救）
  });

  it('真 git push 形不受超帽分档影响（文案 = 腿三报文、depthCapped 假）', () => {
    const denial = adjudicateToolLegDenial('git push origin main', cwd);
    expect(denial).toEqual({ code: 'EXEC_GIT_PUSH_DENIED', message: gitPushDeniedMessage(), depthCapped: false });
  });
});

/* ---------------- 腿三拒因文案判序（码面冷读甲 N1 / 乙 S10 清偿——命中码先于超帽句） ---------------- */

describe('腿三拒因文案判序：命令同时含具体截获与超帽段时先报命中码（更具体），仅超帽才报超帽句', () => {
  const cwd = join(tmpdir(), 'berry-tool-leg-cwd');
  /** 9 层花括号包裹（层间带空格——`{ { … } }`） */
  const nine = (inner: string): string => `${'{ '.repeat(9)}${inner}${' }'.repeat(9)}`;

  it('【清偿——修前红】git push; { {×9 echo hi } }：含真 push → 腿三报文、depthCapped 假（修前：任一段超帽即报超帽句——文案误归）', () => {
    expect(adjudicateToolLegDenial(`git push; ${nine('echo hi')}`, cwd)).toEqual({
      code: 'EXEC_GIT_PUSH_DENIED',
      message: gitPushDeniedMessage(),
      depthCapped: false,
    });
    // 超帽段在前亦同
    expect(adjudicateToolLegDenial(`${nine('echo hi')}; git push`, cwd)?.message).toBe(gitPushDeniedMessage());
    // 全局旗变形 / env 前缀形的具体 push 同报腿三报文
    expect(adjudicateToolLegDenial(`GIT_DIR=.git git -C sub push; ${nine('echo hi')}`, cwd)?.message).toBe(
      gitPushDeniedMessage(),
    );
  });

  it('仅超帽（无任何具体 push 单元）→ 超帽句、depthCapped 真（裁定注 B 维持）', () => {
    expect(adjudicateToolLegDenial(nine('echo hi'), cwd)).toEqual({
      code: 'EXEC_GIT_PUSH_DENIED',
      message: nestedTooDeepDeniedMessage(),
      depthCapped: true,
    });
    expect(adjudicateToolLegDenial(`${'! '.repeat(9)}echo hi`, cwd)?.message).toBe(nestedTooDeepDeniedMessage());
    // 9 层花括号内的 git push：规范化在第 9 层超帽、未达命令词——静态不可判，报超帽句（不冒称）
    expect(adjudicateToolLegDenial(nine('git push'), cwd)?.depthCapped).toBe(true);
  });

  it('腿一命中与超帽并存 → 先报腿一码（腿一先于腿三——既有序不变）', () => {
    const denial = adjudicateToolLegDenial(`echo x > .git/config; ${nine('echo hi')}`, cwd);
    expect(denial?.code).toBe('EXEC_GIT_REDIRECT_DENIED');
    expect(denial?.message).toContain('.git/config');
  });

  it('引号载荷内的 push 与超帽段并存（trap 载荷）→ 载荷内具体单元命中即报腿三报文', () => {
    expect(adjudicateToolLegDenial(`trap 'git push; ${nine('echo hi')}' EXIT`, cwd)?.message).toBe(
      gitPushDeniedMessage(),
    );
    // 对照：载荷内只有良性单元 + 超帽段（整段带超帽旗但无 push）→ 仍报超帽句
    //（判据按**单元**而非整段——整段带超帽旗不得冒称 push：变异「以段文本代单元文本判」在此可观测）
    expect(adjudicateToolLegDenial(`trap 'echo hi; ${nine('echo hi')}' EXIT`, cwd)).toEqual({
      code: 'EXEC_GIT_PUSH_DENIED',
      message: nestedTooDeepDeniedMessage(),
      depthCapped: true,
    });
    // 补锁（码面冷读收尾确认轮甲路说明级 1）：push 单元不在载荷首单元——良性单元在前、
    // push 单元在后，另有超帽段；两形（超帽段在 push 后 / 在 push 前）都须报腿三报文。
    // 变异「hasConcretePushHit 每段只看首单元」在此可观测（修锁前存活——误报超帽句）。
    expect(adjudicateToolLegDenial(`trap 'echo hi; git push; ${nine('echo hi')}' EXIT`, cwd)?.message).toBe(
      gitPushDeniedMessage(),
    );
    expect(adjudicateToolLegDenial(`trap 'echo hi; ${nine('echo hi')}; git push' EXIT`, cwd)?.message).toBe(
      gitPushDeniedMessage(),
    );
  });

  it('hasConcretePushHit：任一非超帽命令单元为 push 截获形即真；仅超帽 / 无 push 为假', () => {
    expect(hasConcretePushHit('git push')).toBe(true);
    expect(hasConcretePushHit('git status && git -C sub push')).toBe(true);
    expect(hasConcretePushHit(`git status; ${nine('echo hi')}`)).toBe(false);
    expect(hasConcretePushHit(nine('echo hi'))).toBe(false);
    expect(hasConcretePushHit('echo hi')).toBe(false);
    expect(hasConcretePushHit('')).toBe(false);
  });
});
