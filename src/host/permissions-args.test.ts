/**
 * host/permissions-args 件测试（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1 L288
 * R39 批注：内联 `/permissions <档> [--approval-policy=<策略>]`，校验失败回执带
 * 可用清单）。对标来源（只作注释引证）：codex tui/src/chatwidget/
 * permission_discovery.rs:20-77（parse_approval_policy / parse_permission_
 * profile_args——Usage 行 / Unknown approval policy 行 / Unexpected argument）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePermissionsArgs, planApprovalPolicySettingsWrite, PERMISSIONS_USAGE } from './permissions-args.js';
import { approvalPolicyReceipt, permissionsApprovalLine } from './session-tier-copy.js';

describe('parsePermissionsArgs——合法形', () => {
  it('空参 = 无档无策略（零参开弹层由 run() 位承载——validate 空集恒放行）', () => {
    expect(parsePermissionsArgs([])).toEqual({ ok: true, value: {} });
  });

  it('恰一档位词（三档闭集逐名）', () => {
    for (const tier of ['read-only', 'workspace-write', 'danger'] as const) {
      expect(parsePermissionsArgs([tier])).toEqual({ ok: true, value: { tier } });
    }
  });

  it('档位 + 审批策略（策略闭集三值 ask|on-request|never 逐名；--approval-policy=<值> 形）', () => {
    expect(parsePermissionsArgs(['danger', '--approval-policy=never'])).toEqual({
      ok: true,
      value: { tier: 'danger', policy: 'never' },
    });
    expect(parsePermissionsArgs(['read-only', '--approval-policy=ask'])).toEqual({
      ok: true,
      value: { tier: 'read-only', policy: 'ask' },
    });
    // R190（07 §4.1 L322 R190 注：内联形 /permissions <档> --approval-policy=on-request
    // 同批受理）——修前红：旧值域两值，on-request 落「未知审批策略」用法错
    expect(parsePermissionsArgs(['workspace-write', '--approval-policy=on-request'])).toEqual({
      ok: true,
      value: { tier: 'workspace-write', policy: 'on-request' },
    });
  });

  it('只给审批策略不给档位 = 合法（只写策略键，档位不动）——三值对称', () => {
    expect(parsePermissionsArgs(['--approval-policy=never'])).toEqual({ ok: true, value: { policy: 'never' } });
    expect(parsePermissionsArgs(['--approval-policy=on-request'])).toEqual({
      ok: true,
      value: { policy: 'on-request' },
    });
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

  it('auto-approve 受理（2026-12-07 闭集四值）：--approval-policy=auto-approve 两路并写形解析通过、tier 与 policy 如值', () => {
    const out = parsePermissionsArgs(['danger', '--approval-policy=auto-approve']);
    expect(out).toEqual({ ok: true, value: { tier: 'danger', policy: 'auto-approve' } });
    const pure = parsePermissionsArgs(['--approval-policy=auto-approve']);
    expect(pure).toEqual({ ok: true, value: { policy: 'auto-approve' } });
  });

  it('未知审批策略：回执带策略闭集清单（四值——2026-12-07 闭集扩 auto-approve，值域单源 APPROVAL_POLICY_MODES）+ 用法行', () => {
    // 码面冷读甲路 S5：auto_approve / always 两坏词同拦（04 §9 L317 ④）
    for (const bad of ['yolo', 'auto_approve', 'always']) {
      const rejected = parsePermissionsArgs(['danger', `--approval-policy=${bad}`]);
      expect(rejected.ok, bad).toBe(false);
      if (!rejected.ok) expect(rejected.message, bad).toContain(`未知审批策略「${bad}」`);
    }
    const out = parsePermissionsArgs(['danger', '--approval-policy=yolo']);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error('unreachable');
    expect(out.message).toContain('未知审批策略「yolo」');
    expect(out.message).toContain('ask | on-request | auto-approve | never'); // 可用清单四值（值域单源 APPROVAL_POLICY_MODES）
    expect(out.message).toContain(PERMISSIONS_USAGE);
  });

  it('用法行策略闭集四值 + 生效时点新句（2026-12-05 YOLO 线 Stage 1——07 §4.1 L322 主控补充注 ②：即刻生效 + 写入 settings.json 作以后启动的默认值；修前「持久写…下次启动/新装配生效；当前进程不变」退役）', () => {
    expect(PERMISSIONS_USAGE).toContain('--approval-policy=<ask|on-request|auto-approve|never>'); // 2026-12-07 四值
    expect(PERMISSIONS_USAGE).toContain('审批策略即刻生效于后续工具调用，并写入 settings.json 作为以后启动的默认值');
    // not.toContain 旧句锁防回潮
    expect(PERMISSIONS_USAGE).not.toContain('下次启动/新装配生效');
    expect(PERMISSIONS_USAGE).not.toContain('当前进程不变');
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

describe('planApprovalPolicySettingsWrite——内联形 settings.json 半边回执四形（2026-12-05 YOLO 线 Stage 1——07 §4.1 L322 主控补充注 ①③；纯函数零 fs 直连）', () => {
  const SESSION_HALF = '审批策略：never（即刻生效于后续工具调用）';

  it('【契约】写盘成功 = 两段：「审批策略：{策略词}（即刻生效于后续工具调用）；已写入 settings.json，作为以后启动的默认值」', () => {
    const calls: string[] = [];
    const plan = planApprovalPolicySettingsWrite({
      policy: 'never',
      dataDir: '/tmp/x',
      writeSettings: (policy) => {
        calls.push(policy);
        return 'written';
      },
    });
    expect(plan).toEqual({ text: `${SESSION_HALF}；已写入 settings.json，作为以后启动的默认值`, level: 'info' });
    expect(calls).toEqual(['never']); // 写盘腿恰调一次、携同一策略值
  });

  it('写盘被拒（settings.json 格式异常）= 会话半边已生效如实说 + 重试句带档位段（给了档位）', () => {
    const plan = planApprovalPolicySettingsWrite({
      policy: 'never',
      tier: 'workspace-write',
      dataDir: '/tmp/x',
      writeSettings: () => 'rejected',
    });
    expect(plan).toEqual({
      text: `${SESSION_HALF}；settings.json 格式异常，未保存为默认值——修复该文件后重试 /permissions workspace-write --approval-policy=never`,
      level: 'error',
    });
  });

  it('写盘被拒、无档位形 = 重试句省略档位段「修复该文件后重试 /permissions --approval-policy={策略词}」', () => {
    const plan = planApprovalPolicySettingsWrite({
      policy: 'on-request',
      dataDir: '/tmp/x',
      writeSettings: () => 'rejected',
    });
    expect(plan.text).toBe(
      '审批策略：on-request（即刻生效于后续工具调用）；settings.json 格式异常，未保存为默认值——修复该文件后重试 /permissions --approval-policy=on-request',
    );
    expect(plan.level).toBe('error');
  });

  it('写盘抛错（I/O 异常——写被拒之外的第三形）= 「…；settings.json 写入失败，未保存为默认值」（异常不外泄）', () => {
    const plan = planApprovalPolicySettingsWrite({
      policy: 'ask',
      dataDir: '/tmp/x',
      writeSettings: () => {
        throw new Error('EACCES: permission denied');
      },
    });
    expect(plan).toEqual({
      text: '审批策略：ask（即刻生效于后续工具调用）；settings.json 写入失败，未保存为默认值',
      level: 'error',
    });
  });

  it('【修前红·2026-12-09 宿主写盘 I/O 异常收敛律】写盘腿返 failed 折面形（注入腿经不抛包装 tryWriteHostSettings）= 第三形同文（不变锁：与抛错形回执逐字节同；映射因不入回执——定句维持；修前非 rejected 即落「已写入」info 形失实）', () => {
    const plan = planApprovalPolicySettingsWrite({
      policy: 'ask',
      dataDir: '/tmp/x',
      writeSettings: () => ({ status: 'failed', reason: '临时文件被占用' }),
    });
    expect(plan).toEqual({
      text: '审批策略：ask（即刻生效于后续工具调用）；settings.json 写入失败，未保存为默认值',
      level: 'error',
    });
  });

  it('无数据目录（纯 memory 诊断形）= 「…；当前运行环境没有数据目录，未保存为默认值」（不调写盘腿）', () => {
    let called = 0;
    const plan = planApprovalPolicySettingsWrite({
      policy: 'never',
      dataDir: null,
      writeSettings: () => {
        called += 1;
        return 'written';
      },
    });
    expect(plan).toEqual({ text: `${SESSION_HALF}；当前运行环境没有数据目录，未保存为默认值`, level: 'warn' });
    expect(called).toBe(0);
  });

  it('会话半边单源锁（2026-12-05 码面冷读闸说明级 S-1 / O3 清偿——07 §4.1 L322 主控补充注 ③ 括注「session-tier-copy.ts 单源」）：四形回执都以 approvalPolicyReceipt(策略词) 起首，本件不再另持字面', () => {
    // 行为面：四形回执的会话半边 = session-tier-copy 的 approvalPolicyReceipt 逐字（三值各走一遍）
    for (const policy of ['ask', 'on-request', 'never'] as const) {
      const half = approvalPolicyReceipt(policy);
      const forms = [
        planApprovalPolicySettingsWrite({ policy, dataDir: null, writeSettings: () => 'written' }),
        planApprovalPolicySettingsWrite({
          policy,
          tier: 'danger',
          dataDir: '/tmp/x',
          writeSettings: () => 'rejected',
        }),
        planApprovalPolicySettingsWrite({
          policy,
          dataDir: '/tmp/x',
          writeSettings: () => {
            throw new Error('io');
          },
        }),
        planApprovalPolicySettingsWrite({ policy, dataDir: '/tmp/x', writeSettings: () => 'written' }),
      ];
      for (const form of forms) {
        expect(form.text.startsWith(`${half}；`)).toBe(true); // 会话半边起首 + 分号接 settings 半边
      }
    }
    // 源码面（单源律——防回潮另持字面）：approvalPolicyReceipt 调用恰一处、内联模板「审批策略：${」零在场
    const source = readFileSync(new URL('./permissions-args.ts', import.meta.url), 'utf8');
    expect(source.split('approvalPolicyReceipt(').length - 1).toBe(1);
    expect(source).not.toContain('审批策略：${');
    expect(source).toContain("from './session-tier-copy.js'");
  });
});

describe('permissionsApprovalLine——审批策略行文案（host 单源）', () => {
  const VALUES = ['ask', 'on-request', 'never'];
  const PRESETS = ['conservative', 'balanced', 'open'];

  it('R190 形 = 审批策略：<当前值>（当前） | <其余值域> · 来源：<来源> · 预设 <名 / 名 / 名>（三值与来源同列；预设名单源 APPROVAL_PRESETS 序）', () => {
    expect(permissionsApprovalLine('ask', PRESETS, { values: VALUES, source: '默认（代码内置）' })).toBe(
      '审批策略：ask（当前） | on-request | never · 来源：默认（代码内置） · 预设 conservative / balanced / open',
    );
    // 当前值标记随值走（三值对称——07 §4.1 L322 R190 注「审批策略行列三值」）
    expect(
      permissionsApprovalLine('on-request', PRESETS, { values: VALUES, source: 'settings.json（保存的默认值）' }),
    ).toBe(
      '审批策略：ask | on-request（当前） | never · 来源：settings.json（保存的默认值） · 预设 conservative / balanced / open',
    );
  });

  it('来源缺席 = 省来源段（诚实缺席不臆造）；预设清单空 = 省预设段（不写空「预设 」）', () => {
    expect(permissionsApprovalLine('never', [], { values: VALUES })).toBe('审批策略：ask | on-request | never（当前）');
    expect(permissionsApprovalLine('never', [], { values: VALUES, source: 'CLI --preset open' })).toBe(
      '审批策略：ask | on-request | never（当前） · 来源：CLI --preset open',
    );
  });

  it('值域表缺席回落旧单值形；当前值不在值域表内 = 当前值照呈、值域降「可选」（不冒充当前在列）', () => {
    expect(permissionsApprovalLine('ask', PRESETS, { values: [] })).toBe(
      '审批策略：ask · 预设 conservative / balanced / open',
    );
    expect(permissionsApprovalLine('yolo', [], { values: VALUES })).toBe(
      '审批策略：yolo · 可选 ask | on-request | never',
    );
  });
});
