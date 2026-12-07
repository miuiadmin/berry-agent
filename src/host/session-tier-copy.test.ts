/**
 * host/session-tier-copy 短词两表全键值对直锁（lane-C 件3——值漂移即红）。
 *
 * MODE_SHORT / SANDBOX_MODE_SHORT 的三档值此前只有 workspace-write→Auto 经
 * 真装配被锁（tui-entry.test footer 行1 锚），计划/YOLO 两档全部由测试自注入
 * 绕过换词表——两表值互换全门禁不红。本组直锁两表全键值对（用户口述定词，
 * 07 §4.1 注⑪② 单源）：it.each 逐档一一对应 + 整表 toEqual 双锚（后者兼锁
 * 键集全集——Record<SandboxMode, string> 编译期锁缺键，运行期锁多键/漏键）。
 * 真装配面（MODE_SHORT[danger] → footer 行1）由 tui-entry.test footer 档位段
 * 装配锁补 YOLO 锚承接（07 §4.1 注⑪③「两行都保留原词」的两表示一致性）。
 */
import { describe, expect, it } from 'vitest';

import { MODE_PAIR_APPROVAL_POLICY } from '../conversation/index.js';
import {
  approvalPolicyReceipt,
  modeShortWord,
  SANDBOX_MODE_DETAILS,
  SANDBOX_MODE_SHORT,
  sandboxModeReceipt,
} from './session-tier-copy.js';

describe('档位模式词按「档 × 策略」对取（2026-12-07 YOLO 模式对 Stage 2b-②——07 L278 / L194 本日批注：modeShortWord 单源取值函数 + SANDBOX_MODE_SHORT 原词表）', () => {
  // 逐档一一对应：行1 模式词（取值函数）与行2 沙箱原词（原词表）同档双锁
  it.each([
    ['read-only', '计划', '只读'],
    ['workspace-write', 'Auto', '工作区写'],
  ] as const)(
    '非 danger 档 %s 不看审批策略：modeShortWord=%s + SANDBOX_MODE_SHORT=%s',
    (mode, modeShort, sandboxShort) => {
      for (const policy of ['ask', 'on-request', 'never'] as const) {
        expect(modeShortWord(mode, policy)).toBe(modeShort);
      }
      expect(SANDBOX_MODE_SHORT[mode]).toBe(sandboxShort);
    },
  );

  it('danger × 配对目标 → 「YOLO」；danger × ask / never → 原词「无沙箱」不显 YOLO（词面与机制对齐——配对目标取单源常量）', () => {
    expect(modeShortWord('danger', MODE_PAIR_APPROVAL_POLICY)).toBe('YOLO');
    expect(modeShortWord('danger', 'ask')).toBe(SANDBOX_MODE_SHORT.danger);
    expect(modeShortWord('danger', 'never')).toBe('无沙箱');
  });

  it('SANDBOX_MODE_SHORT 整表全等（原词表——行2 沙箱原词 + picker 档位名单源）', () => {
    expect(SANDBOX_MODE_SHORT).toEqual({ 'read-only': '只读', 'workspace-write': '工作区写', danger: '无沙箱' });
  });
});

describe('沙箱档位行说明定句（07 L322 ⑥——workspace-write 行说明勘正：TUI picker 与 webui 浮层同源消费）', () => {
  it('【修前红】workspace-write 行说明 = 「工作区可写——越界写直接拒绝」（fence 前核必拒的不问——任何审批档零审批交互；修前「越界写须审批」失实）', () => {
    expect(SANDBOX_MODE_DETAILS['workspace-write']).toBe('工作区可写——越界写直接拒绝');
    expect(SANDBOX_MODE_DETAILS['workspace-write']).not.toContain('须审批');
  });

  it('read-only 行与 danger 行钉死句不动', () => {
    expect(SANDBOX_MODE_DETAILS['read-only']).toBe('只读——写与执行全拒');
    expect(SANDBOX_MODE_DETAILS.danger).toBe('无沙箱——任何命令直跑宿主');
  });
});

describe('审批策略回执与切档回执策略半边（2026-12-05 YOLO 线 Stage 1——07 §4.1 L322 本日批注 ③ 回执定句；session-tier-copy 单源）', () => {
  it('approvalPolicyReceipt：条目选定与内联形会话半边同文「审批策略：{策略词}（即刻生效于后续工具调用）」', () => {
    expect(approvalPolicyReceipt('on-request')).toBe('审批策略：on-request（即刻生效于后续工具调用）');
    expect(approvalPolicyReceipt('never')).toBe('审批策略：never（即刻生效于后续工具调用）');
    expect(approvalPolicyReceipt('ask')).toBe('审批策略：ask（即刻生效于后续工具调用）');
  });

  it('sandboxModeReceipt 增可选策略半边：进 danger 形「；审批策略：on-request（同时生效）」/ 离开恢复形「；审批策略恢复为 ask（同时生效）」', () => {
    expect(sandboxModeReceipt('danger', { policy: 'on-request', restored: false })).toBe(
      '沙箱模式：danger（即刻生效于后续工具调用）；审批策略：on-request（同时生效）',
    );
    expect(sandboxModeReceipt('workspace-write', { policy: 'ask', restored: true })).toBe(
      '沙箱模式：workspace-write（即刻生效于后续工具调用）；审批策略恢复为 ask（同时生效）',
    );
  });

  it('【修前红】模式对两形的策略词取单源常量（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 本日批注 ②「切档回执」）：进 danger 配对形与离开恢复形的字面随配对目标常量走', () => {
    expect(sandboxModeReceipt('danger', { policy: MODE_PAIR_APPROVAL_POLICY, restored: false })).toBe(
      `沙箱模式：danger（即刻生效于后续工具调用）；审批策略：${MODE_PAIR_APPROVAL_POLICY}（同时生效）`,
    );
    expect(sandboxModeReceipt('read-only', { policy: 'ask', restored: true })).toBe(
      '沙箱模式：read-only（即刻生效于后续工具调用）；审批策略恢复为 ask（同时生效）',
    );
  });

  it('策略未变不出：不传策略半边 = 既有单轴回执逐字符零变（webui 桥 PUT 应答体同文锁不受扰）', () => {
    expect(sandboxModeReceipt('read-only')).toBe('沙箱模式：read-only（即刻生效于后续工具调用）');
    expect(sandboxModeReceipt('danger')).toBe('沙箱模式：danger（即刻生效于后续工具调用）');
  });
});
