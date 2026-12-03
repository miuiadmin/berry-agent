/**
 * host/permissions-args 件测试（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1 L288
 * R39 批注：内联 `/permissions <档> [--approval-policy=<策略>]`，校验失败回执带
 * 可用清单）。对标来源（只作注释引证）：codex tui/src/chatwidget/
 * permission_discovery.rs:20-77（parse_approval_policy / parse_permission_
 * profile_args——Usage 行 / Unknown approval policy 行 / Unexpected argument）。
 */
import { describe, expect, it } from 'vitest';
import { parsePermissionsArgs, PERMISSIONS_USAGE } from './permissions-args.js';
import { permissionsApprovalLine } from './session-tier-copy.js';

describe('parsePermissionsArgs——合法形', () => {
  it('空参 = 无档无策略（零参开弹层由 run() 位承载——validate 空集恒放行）', () => {
    expect(parsePermissionsArgs([])).toEqual({ ok: true, value: {} });
  });

  it('恰一档位词（三档闭集逐名）', () => {
    for (const tier of ['read-only', 'workspace-write', 'danger'] as const) {
      expect(parsePermissionsArgs([tier])).toEqual({ ok: true, value: { tier } });
    }
  });

  it('档位 + 审批策略（策略闭集 ask|never 逐名；--approval-policy=<值> 形）', () => {
    expect(parsePermissionsArgs(['danger', '--approval-policy=never'])).toEqual({
      ok: true,
      value: { tier: 'danger', policy: 'never' },
    });
    expect(parsePermissionsArgs(['read-only', '--approval-policy=ask'])).toEqual({
      ok: true,
      value: { tier: 'read-only', policy: 'ask' },
    });
  });

  it('只给审批策略不给档位 = 合法（只写策略键，档位不动）', () => {
    expect(parsePermissionsArgs(['--approval-policy=never'])).toEqual({ ok: true, value: { policy: 'never' } });
  });

  it('参数序无关：策略参在前档位在后同解', () => {
    expect(parsePermissionsArgs(['--approval-policy=ask', 'workspace-write'])).toEqual({
      ok: true,
      value: { tier: 'workspace-write', policy: 'ask' },
    });
  });

  it('R68 共享分词器接入：--approval-policy <值> 空格形与 = 形等值；支持原始串入参', () => {
    expect(parsePermissionsArgs(['danger', '--approval-policy', 'never'])).toEqual({
      ok: true,
      value: { tier: 'danger', policy: 'never' },
    });
    expect(parsePermissionsArgs('danger --approval-policy="never"')).toEqual({
      ok: true,
      value: { tier: 'danger', policy: 'never' },
    });
  });
});

describe('parsePermissionsArgs——非法形（回执带可用清单 + 用法行）', () => {
  it('未知档位词：回执带三档清单 + 用法行', () => {
    const out = parsePermissionsArgs(['bogus']);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('unreachable');
    expect(out.message).toContain('未知权限档「bogus」');
    expect(out.message).toContain('read-only | workspace-write | danger'); // 可用清单
    expect(out.message).toContain(PERMISSIONS_USAGE); // 用法行
  });

  it('未知审批策略：回执带策略闭集清单 + 用法行', () => {
    const out = parsePermissionsArgs(['danger', '--approval-policy=yolo']);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('unreachable');
    expect(out.message).toContain('未知审批策略「yolo」');
    expect(out.message).toContain('ask | never');
    expect(out.message).toContain(PERMISSIONS_USAGE);
  });

  it('--approval-policy 缺值（无 = 段 / 空值）= 用法错', () => {
    for (const argv of [['--approval-policy'], ['danger', '--approval-policy'], ['danger', '--approval-policy=']]) {
      const out = parsePermissionsArgs(argv);
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.message).toContain('--approval-policy=');
    }
  });

  it('未知旗标 = 用法错；多余位置参数 = 用法错（codex Unexpected permission argument 同义）', () => {
    const flag = parsePermissionsArgs(['danger', '--reviewer=auto']);
    expect(flag.ok).toBe(false);
    if (!flag.ok) expect(flag.message).toContain('--reviewer');
    const extra = parsePermissionsArgs(['danger', 'read-only']);
    expect(extra.ok).toBe(false);
    if (!extra.ok) expect(extra.message).toContain('read-only');
  });

  it('同一策略参重复出现 = 用法错（不取后者覆盖——歧义输入不猜）', () => {
    const out = parsePermissionsArgs(['--approval-policy=ask', '--approval-policy=never']);
    expect(out.ok).toBe(false);
  });

  it('大写档位词不匹配（档位词 = 机器面枚举字面，大小写敏感——不猜不归一）', () => {
    expect(parsePermissionsArgs(['Danger']).ok).toBe(false);
  });

  it('R68 原始串入参引号不闭合命中 unclosed-quote 中文拒载并附用法行（D-4）', () => {
    const out = parsePermissionsArgs('danger --approval-policy "never');
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.message).toContain('引号不闭合');
      expect(out.message).toContain(PERMISSIONS_USAGE);
    }
  });
});

describe('permissionsApprovalLine——审批策略行文案（host 单源）', () => {
  it('形 = 审批策略：<值> · 预设 <名 / 名 / 名>（预设名单源 APPROVAL_PRESETS 序）', () => {
    expect(permissionsApprovalLine('ask', ['conservative', 'balanced', 'open'])).toBe(
      '审批策略：ask · 预设 conservative / balanced / open',
    );
  });

  it('预设清单空 = 省预设段（不写空「预设 」）', () => {
    expect(permissionsApprovalLine('never', [])).toBe('审批策略：never');
  });
});
