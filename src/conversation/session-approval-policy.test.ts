/**
 * 会话级审批策略档位 append + fold 测试（2026-12-05 YOLO 模式对与会话级审批策略
 * 规范先行批 Stage 1——05 §1.1 `session/approval-policy` 入表行的兑现；档位族
 * 第四员，sandbox 半边 session-mode.test 同形模板）。
 *
 * 纪律：纯逻辑层（SessionLog 真实现——组合根口径）；词法判据与 fold 全量正扫
 * fail-loud 两律由本件直锁（SANDBOX_MODE_INVALID / THINKING_LEVEL_INVALID 同律）。
 *
 * 覆盖锁（修前必红——契约先行：本件先于实现落、对「无校验直写 + 倒扫取尾」
 * 的 fail-open 实现形实跑红）：
 *  - 选定 → durable 事件 append（词 session/approval-policy + 载荷 {policy, source}）；
 *  - append 坏词 fail-loud（APPROVAL_POLICY_INVALID——三值闭集外不入账、零入账）；
 *  - fold 末条胜出 + **fallback 必填 = 显式传入 boot 解析值**（无事件回落 boot）；
 *  - fold 坏词 fail-loud（任一位置坏词抛 APPROVAL_POLICY_INVALID——全量正扫非倒扫）；
 *  - `source` 读侧：缺席 / 值域外按 `mode-pair` 保守读、不铸码；
 *  - lastExplicitApprovalPolicy 取最近一条 `source: explicit` 的值（无则 undefined）；
 *  - resume 重放恢复（事件前缀 seed 形）+ fork 双向隔离 + 各会话独立 fold；
 *  - 错误码注册对拍（conversation/codes.ts 注册位——APPROVAL_ 族首码、module 段
 *    conversation）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BaseError, getErrorCodeInfo, isKnownErrorCode } from '../contracts/index.js';
import { SessionLog, forkPrefix } from '../session/index.js';
import {
  APPROVAL_POLICY_SOURCES,
  foldSessionApprovalPolicy,
  lastExplicitApprovalPolicy,
  lastSessionApprovalPolicyEntry,
  setSessionApprovalPolicy,
} from './session-approval-policy.js';
// 注册纪律：conversation/codes.ts 由模块公开面 index.ts 引入（import 发生才注册）——
// 本件只取 fold 面故显式引入注册位，对拍锁才有注册侧可对
import './codes.js';

/** 抓错误码（session-mode.test 同款——BaseError 码位断言形） */
function catchCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof BaseError ? e.code : `非 BaseError：${String(e)}`;
  }
  return undefined;
}

/** 直接落一条事件（模拟持久层坏行 / 异源写入形——绕过 append 面校验） */
function appendRaw(log: SessionLog, data: unknown): void {
  log.append('session/approval-policy', data as Record<string, unknown>);
}

/** 递归收集 src 下产码 .ts/.tsx（*.test.* 豁免——测试面以直接 append 构造坏词事件属正当） */
function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listSourceFiles(path, out);
    else if (/\.tsx?$/.test(name) && !name.includes('.test.') && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

describe('写位唯一性（函数级单写者——2026-12-05 承内仓 08 篇 §4.2 内核入口函数名占位 setSessionApprovalPolicy）', () => {
  it("全仓非测试源码零直接 append('session/approval-policy' 字面；落账只在 setSessionApprovalPolicy 内恰一处（写位唯一性从「宿主文件唯一」升级为「函数唯一」）", () => {
    const root = fileURLToPath(new URL('../../src/', import.meta.url));
    const direct = listSourceFiles(root).filter((path) =>
      /append\(\s*['"]session\/approval-policy['"]/.test(readFileSync(path, 'utf8')),
    );
    expect(direct.map((path) => relative(root, path))).toEqual([]);
    const own = readFileSync(new URL('./session-approval-policy.ts', import.meta.url), 'utf8');
    expect(own.split('session.append(EVENT_TYPE').length - 1).toBe(1); // 落账恰一处——词法校验在其前
    expect(own).toContain('export function setSessionApprovalPolicy(');
    // 公开面导出在册（跨模块消费走 index 三名——host 装配位即经此面）
    const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(index.split('setSessionApprovalPolicy,').length - 1).toBe(1);
  });
});

describe('会话级审批策略档位 · append 面（conversation 件档位切换面——单写者）', () => {
  it('【契约】选定 → durable 事件 append：词 session/approval-policy + 载荷 {policy, source}（两路来源词各自照写）', () => {
    const log = new SessionLog({ sessionId: 's-ap-append' });
    expect(setSessionApprovalPolicy(log, 'on-request', 'explicit')).toBe('on-request');
    expect(setSessionApprovalPolicy(log, 'never', 'mode-pair')).toBe('never');
    const appended = log.events().filter((event) => event.type === 'session/approval-policy');
    expect(appended.map((event) => event.data)).toEqual([
      { policy: 'on-request', source: 'explicit' },
      { policy: 'never', source: 'mode-pair' },
    ]);
  });

  it('【修前红】append 坏词 fail-loud：APPROVAL_POLICY_INVALID（三值闭集外不入账——零入账）', () => {
    const log = new SessionLog({ sessionId: 's-ap-bad-append' });
    // 码面冷读甲路 S5：auto_approve / always 两坏词补锁（04 §9 L317 ④——auto_approve / yolo / always 仍是坏词）
    for (const bad of ['yolo', 'auto_approve', 'always', 'ON-REQUEST', 'ask ', '', null, undefined, 1]) {
      expect(
        catchCode(() => setSessionApprovalPolicy(log, bad as string, 'explicit')),
        `坏词 ${String(bad)}`,
      ).toBe('APPROVAL_POLICY_INVALID');
    }
    // 坏词不入账——日志零 session/approval-policy 事件
    expect(log.events().filter((event) => event.type === 'session/approval-policy')).toHaveLength(0);
  });

  it('【修前红】append 来源坏值 fail-loud：source 闭集外（含缺席）同抛 APPROVAL_POLICY_INVALID、零入账（写入者恒写 source）', () => {
    const log = new SessionLog({ sessionId: 's-ap-bad-source' });
    expect(catchCode(() => setSessionApprovalPolicy(log, 'ask', 'user' as never))).toBe('APPROVAL_POLICY_INVALID');
    expect(catchCode(() => setSessionApprovalPolicy(log, 'ask', undefined as never))).toBe('APPROVAL_POLICY_INVALID');
    expect(log.events().filter((event) => event.type === 'session/approval-policy')).toHaveLength(0);
    // 闭集表锁：恰两值（05 §1.1 该行 `source`（explicit／mode-pair））
    expect([...APPROVAL_POLICY_SOURCES]).toEqual(['explicit', 'mode-pair']);
  });
});

describe('会话级审批策略档位 · fold 读面（全量正扫、末条胜出、坏词 fail-loud、无事件回落 boot）', () => {
  it('fold 末条胜出；无事件回落显式传入的 boot 解析值（fallback 必填——不是代码常量缺省）', () => {
    const log = new SessionLog({ sessionId: 's-ap-fold' });
    expect(foldSessionApprovalPolicy(log.events(), 'never')).toBe('never');
    expect(foldSessionApprovalPolicy(log.events(), 'on-request')).toBe('on-request');
    expect(foldSessionApprovalPolicy(log.events(), 'ask')).toBe('ask');
    setSessionApprovalPolicy(log, 'never', 'explicit');
    setSessionApprovalPolicy(log, 'on-request', 'mode-pair');
    expect(foldSessionApprovalPolicy(log.events(), 'ask')).toBe('on-request'); // 尾值胜
  });

  it('【修前红】fold 坏词 fail-loud：任一位置坏词抛 APPROVAL_POLICY_INVALID（全量正扫非倒扫——倒扫静默取合法尾档属 fail-open）', () => {
    const log = new SessionLog({ sessionId: 's-ap-bad-fold' });
    setSessionApprovalPolicy(log, 'ask', 'explicit');
    appendRaw(log, { policy: 'SUPER', source: 'explicit' }); // 中段坏词
    // 码面冷读甲路 S5：闭集外形近词（auto_approve / always）在 fold 面同为坏词——fail-loud 不静默取尾档
    const nearMiss = new SessionLog({ sessionId: 's-ap-bad-near' });
    appendRaw(nearMiss, { policy: 'auto_approve', source: 'explicit' });
    expect(catchCode(() => foldSessionApprovalPolicy(nearMiss.events(), 'ask'))).toBe('APPROVAL_POLICY_INVALID');
    const alwaysBad = new SessionLog({ sessionId: 's-ap-bad-always' });
    appendRaw(alwaysBad, { policy: 'always', source: 'explicit' });
    expect(catchCode(() => foldSessionApprovalPolicy(alwaysBad.events(), 'ask'))).toBe('APPROVAL_POLICY_INVALID');
    setSessionApprovalPolicy(log, 'never', 'mode-pair');
    expect(catchCode(() => foldSessionApprovalPolicy(log.events(), 'ask'))).toBe('APPROVAL_POLICY_INVALID');
    // 尾段坏词同样抛（载荷缺 policy / 非对象同归坏词）
    const tailBad = new SessionLog({ sessionId: 's-ap-bad-tail' });
    setSessionApprovalPolicy(tailBad, 'ask', 'explicit');
    appendRaw(tailBad, { source: 'explicit' });
    expect(catchCode(() => foldSessionApprovalPolicy(tailBad.events(), 'ask'))).toBe('APPROVAL_POLICY_INVALID');
    const nullBad = new SessionLog({ sessionId: 's-ap-bad-null' });
    appendRaw(nullBad, null);
    expect(catchCode(() => foldSessionApprovalPolicy(nullBad.events(), 'ask'))).toBe('APPROVAL_POLICY_INVALID');
  });

  it('source 读侧：缺席 / 值域外按 mode-pair 保守读、不铸码（policy 合法即照取）', () => {
    const missing = new SessionLog({ sessionId: 's-ap-src-missing' });
    appendRaw(missing, { policy: 'on-request' });
    expect(foldSessionApprovalPolicy(missing.events(), 'ask')).toBe('on-request');
    expect(lastSessionApprovalPolicyEntry(missing.events())).toEqual({ policy: 'on-request', source: 'mode-pair' });
    const alien = new SessionLog({ sessionId: 's-ap-src-alien' });
    appendRaw(alien, { policy: 'never', source: 'user' });
    expect(lastSessionApprovalPolicyEntry(alien.events())).toEqual({ policy: 'never', source: 'mode-pair' });
  });

  it('lastSessionApprovalPolicyEntry：末条合法事件的 {policy, source}；无事件 undefined', () => {
    const log = new SessionLog({ sessionId: 's-ap-entry' });
    expect(lastSessionApprovalPolicyEntry(log.events())).toBeUndefined();
    setSessionApprovalPolicy(log, 'ask', 'mode-pair');
    setSessionApprovalPolicy(log, 'never', 'explicit');
    expect(lastSessionApprovalPolicyEntry(log.events())).toEqual({ policy: 'never', source: 'explicit' });
  });
});

describe('会话级审批策略档位 · 显式选择读面（离开 danger 恢复规则的取值位——最近一条 explicit ?? boot）', () => {
  it('lastExplicitApprovalPolicy：取最近一条 source: explicit 的值；其后 mode-pair 条目不改写恢复基线', () => {
    const log = new SessionLog({ sessionId: 's-ap-last-explicit' });
    expect(lastExplicitApprovalPolicy(log.events())).toBeUndefined(); // 无显式选择 = 回落 boot（调用位 ?? boot）
    setSessionApprovalPolicy(log, 'never', 'explicit');
    setSessionApprovalPolicy(log, 'on-request', 'mode-pair');
    expect(lastExplicitApprovalPolicy(log.events())).toBe('never'); // 恢复基线仍是用户的显式选择
    setSessionApprovalPolicy(log, 'ask', 'explicit');
    setSessionApprovalPolicy(log, 'on-request', 'mode-pair');
    expect(lastExplicitApprovalPolicy(log.events())).toBe('ask'); // 最近一条显式
    // 等值选定照写（07 L322 主控补充注 ③）：显式值与现值相等仍入账、恢复基线随之改写
    setSessionApprovalPolicy(log, 'on-request', 'explicit');
    expect(lastExplicitApprovalPolicy(log.events())).toBe('on-request');
  });

  it('【修前红】lastExplicit 同受全量正扫 fail-loud：坏词事件即抛 APPROVAL_POLICY_INVALID（恢复值读失败先于任何 append 算出）', () => {
    const log = new SessionLog({ sessionId: 's-ap-last-explicit-bad' });
    setSessionApprovalPolicy(log, 'never', 'explicit');
    appendRaw(log, { policy: 'SUPER', source: 'mode-pair' });
    expect(catchCode(() => lastExplicitApprovalPolicy(log.events()))).toBe('APPROVAL_POLICY_INVALID');
  });

  it('source 缺席 / 值域外的事件不算显式选择（保守向——不被当作恢复基线）', () => {
    const log = new SessionLog({ sessionId: 's-ap-last-explicit-src' });
    appendRaw(log, { policy: 'never' }); // 缺 source → mode-pair 读
    appendRaw(log, { policy: 'never', source: 'user' }); // 值域外 → mode-pair 读
    expect(lastExplicitApprovalPolicy(log.events())).toBeUndefined();
  });
});

describe('会话级审批策略档位 · 重放恢复与会话隔离', () => {
  it('resume 重放恢复：事件前缀 seed 新 SessionLog → 策略随事件流回来（重启形——无独立配置存储）', () => {
    const original = new SessionLog({ sessionId: 's-ap-resume' });
    setSessionApprovalPolicy(original, 'on-request', 'explicit');
    const replayed = new SessionLog({ sessionId: 's-ap-resume-2', seed: [...original.events()] });
    expect(foldSessionApprovalPolicy(replayed.events(), 'ask')).toBe('on-request');
    expect(lastExplicitApprovalPolicy(replayed.events())).toBe('on-request');
  });

  it('fork 事件面隔离：forkPrefix 前缀双日志各自 append 互不影响（各会话独立 fold）', () => {
    const parent = new SessionLog({ sessionId: 's-ap-parent' });
    setSessionApprovalPolicy(parent, 'on-request', 'mode-pair');
    const child = new SessionLog({
      sessionId: 's-ap-child',
      seed: forkPrefix(parent.events(), parent.events().length - 1),
    });
    expect(foldSessionApprovalPolicy(child.events(), 'ask')).toBe('on-request'); // 继承种子段
    // 双向隔离：各自切策略互不影响
    setSessionApprovalPolicy(parent, 'never', 'explicit');
    setSessionApprovalPolicy(child, 'ask', 'explicit');
    expect(foldSessionApprovalPolicy(parent.events(), 'ask')).toBe('never');
    expect(foldSessionApprovalPolicy(child.events(), 'ask')).toBe('ask');
    // 各会话独立 fold：无策略事件的会话回落同一 boot 值（子代理会话不继承父会话策略事件）
    const stranger = new SessionLog({ sessionId: 's-ap-stranger' });
    expect(foldSessionApprovalPolicy(stranger.events(), 'on-request')).toBe('on-request');
    expect(foldSessionApprovalPolicy(stranger.events(), 'never')).toBe('never');
  });
});

describe('错误码注册对拍（02 §5.3——APPROVAL_ 族首码入册，注册位 conversation/codes.ts）', () => {
  it('APPROVAL_POLICY_INVALID 在册：module 段 conversation', () => {
    expect(isKnownErrorCode('APPROVAL_POLICY_INVALID')).toBe(true);
    expect(getErrorCodeInfo('APPROVAL_POLICY_INVALID')?.module).toBe('conversation');
  });
});
