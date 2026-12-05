/**
 * approval-rule 单元测试（Wave 3b——R41 / R145 ④ / R148(a) 规则人类可读单源与四族分类器）。
 */
import { describe, expect, it } from 'vitest';
import {
  APPROVAL_SESSION_SCOPE_VALUE,
  buildApprovalOptions,
  classifyApprovalRequest,
  defaultApprovalQuestion,
  formatEscalationRule,
  parseEscalationSummary,
  renderRuleHint,
  renderSuggestedEntryHint,
} from './approval-rule.js';

describe('renderRuleHint / formatEscalationRule 规则人类可读单源（R145 ④）', () => {
  it('bash 命令前缀模式 → 「以 `npm` 开头的命令」', () => {
    expect(renderRuleHint('bash', 'npm')).toBe('以 `npm` 开头的命令');
    expect(renderRuleHint('bash', 'git push')).toBe('以 `git push` 开头的命令');
  });

  it('文件写类工具模式 → 「文件 `/abs/path`」', () => {
    expect(renderRuleHint('write', '/abs/path')).toBe('文件 `/abs/path`');
    expect(renderRuleHint('edit', '/ws/src/a.ts')).toBe('文件 `/ws/src/a.ts`');
    expect(renderRuleHint('apply_patch', '/ws/b.ts')).toBe('文件 `/ws/b.ts`');
  });

  it('renderSuggestedEntryHint 解析空格形与裸绝对路径', () => {
    expect(renderSuggestedEntryHint('bash npm')).toBe('以 `npm` 开头的命令');
    expect(renderSuggestedEntryHint('write /tmp/a.ts')).toBe('文件 `/tmp/a.ts`');
    expect(renderSuggestedEntryHint('/tmp/x')).toBe('文件 `/tmp/x`');
    expect(renderSuggestedEntryHint('custom rule')).toBe('custom rule');
  });

  it('升权整档词形与摘要解析', () => {
    expect(formatEscalationRule('read-only', 'workspace-write')).toBe('沙箱 read-only → workspace-write（整档）');
    expect(parseEscalationSummary('沙箱升权 read-only → workspace-write')).toEqual({
      from: 'read-only',
      to: 'workspace-write',
    });
    expect(parseEscalationSummary('执行命令')).toBeNull();
  });
});

describe('classifyApprovalRequest 四族分类与源头全文不截（R41 / R145 ②）', () => {
  it('exec 族保留 toolCall.arguments.command 多行全文不截并分离辅助参数（≤ 3 行）', () => {
    const longCmd = Array.from({ length: 20 }, (_, i) => `echo line-${i + 1}`).join('\n');
    const classified = classifyApprovalRequest({
      summary: '执行短摘要',
      reason: '需要批量检查日志',
      toolName: 'bash',
      toolCall: {
        callId: 'c-1',
        toolName: 'bash',
        arguments: { command: longCmd, cwd: '/ws', timeout: 5000, a: 1, b: 2 },
      },
    });
    expect(classified.kind).toBe('exec');
    expect(classified.question).toBe('要运行下面的命令吗？');
    expect(classified.command).toBe(longCmd);
    expect(classified.reason).toBe('需要批量检查日志');
    expect(classified.params).toHaveLength(3);
    expect(classified.params![0]).toEqual({ label: '目录', value: '/ws' });
  });

  it('apply-patch 族抽取逐文件目标并排序去重、构造 diffText', () => {
    const patch = '*** Update File: src/b.ts\n-old\n+new\n*** Add File: src/a.ts\n+hello';
    const classified = classifyApprovalRequest({
      summary: '修改文件',
      toolName: 'apply_patch',
      toolCall: { callId: 'c-2', toolName: 'apply_patch', arguments: { patch } },
    });
    expect(classified.kind).toBe('apply-patch');
    expect(classified.question).toBe('要进行以下修改吗？');
    expect(classified.destinations).toEqual(['src/a.ts', 'src/b.ts']);
    expect(classified.diffText).toBe(patch);
  });

  it('escalation 族产出权限规则整档行', () => {
    const classified = classifyApprovalRequest({
      summary: '沙箱升权 read-only → workspace-write',
      reason: '需要运行测试并写入临时文件',
      toolName: 'bash',
    });
    expect(classified.kind).toBe('escalation');
    expect(classified.question).toBe('要授予这些权限吗？');
    expect(classified.permissionRule).toBe('沙箱 read-only → workspace-write（整档）');
    expect(classified.reason).toBe('需要运行测试并写入临时文件');
    expect(classified.command).toBeUndefined(); // 无工具级明细（旧调用形）不出命令块
  });

  it('【修前红】族判序 = 升权族判先（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 本日批注 ③）：携 arguments.command 的升权 ask 归升权族并出命令块（修前按 command 在场误归 exec 族）', () => {
    const classified = classifyApprovalRequest({
      summary: '沙箱升权 workspace-write → danger',
      reason: '目标模式 danger；理由：要出沙箱',
      toolName: 'bash',
      toolCall: {
        callId: 'c-esc',
        toolName: 'bash',
        arguments: { command: 'npm install', sandbox_permissions: 'danger', justification: '要出沙箱', cwd: '/ws' },
      },
    });
    expect(classified.kind).toBe('escalation'); // 修前：'exec'
    expect(classified.question).toBe('要授予这些权限吗？');
    expect(classified.permissionRule).toBe('沙箱 workspace-write → danger（整档）');
    expect(classified.command).toBe('npm install'); // 命令块（exec 族同形）
    // 参数副行：command 由命令块专位承载不重复；升权两参沿旧省略；其余参数照列
    expect(classified.params).toEqual([{ label: '目录', value: '/ws' }]);
  });

  it('危险命令识别命中位透传（结构位原样——面板不复判）', () => {
    const classified = classifyApprovalRequest({
      summary: '执行命令 git stash drop',
      reason: '已知危险命令：git 破坏性操作',
      toolName: 'bash',
      dangerousCommand: { member: 'D10' },
      toolCall: { callId: 'c-d', toolName: 'bash', arguments: { command: 'git stash drop' } },
    });
    expect(classified.kind).toBe('exec');
    expect(classified.dangerousCommand).toEqual({ member: 'D10' });
    expect(classified.reason).toBe('已知危险命令：git 破坏性操作');
  });

  it('mcp-elicitation 预留族问句派生', () => {
    expect(defaultApprovalQuestion({ kind: 'mcp-elicitation', serverName: 'github-mcp' })).toBe(
      'github-mcp 需要你的批准',
    );
  });
});

describe('buildApprovalOptions 单键直选各族子集（R41）', () => {
  it('exec 族（呈现层未声明会话级答案——缺省）：y / d / p(有草案) / n 在场，a 缺席；无草案时 p 缺席（既有选项集零变）', () => {
    const withDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test' }, 'bash npm');
    expect(withDraft.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'p', 'n']);
    expect(withDraft.find((o) => o.value === 'always')?.hint).toBe('以 `npm` 开头的命令');

    const withoutDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test' });
    expect(withoutDraft.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'n']);
  });

  it('【修前红】exec 族「本会话不再询问此命令」（键 a）——呈现层声明 sessionScopeAnswer 时两形都出（04 §9 L344 主控裁定注 ①：有草案形五项 / 无草案形四项）', () => {
    const withDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test' }, 'bash npm', {
      sessionScopeAnswer: true,
    });
    expect(withDraft.map((o) => ({ label: o.label, key: o.displayShortcut, value: o.value }))).toEqual([
      { label: '批准', key: 'y', value: 'approve' },
      { label: '拒绝并告知', key: 'd', value: 'reject' },
      { label: '总是批准', key: 'p', value: 'always' },
      { label: '本会话不再询问此命令', key: 'a', value: APPROVAL_SESSION_SCOPE_VALUE },
      { label: '取消', key: 'n', value: 'cancel' },
    ]);
    const withoutDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test --silent' }, undefined, {
      sessionScopeAnswer: true,
    });
    expect(withoutDraft.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'a', 'n']);
    // 会话级 token 不是应答闭集值（闭集五值不扩——编排层映射为结构形答案后上行）
    expect(APPROVAL_SESSION_SCOPE_VALUE).not.toBe('always');
    expect(APPROVAL_SESSION_SCOPE_VALUE).toBe('always-session');
    // 声明位缺席 / 为假：不出该项（未映射的 token 不得上行）
    expect(
      buildApprovalOptions({ kind: 'exec', command: 'npm test' }, 'bash npm', { sessionScopeAnswer: false }),
    ).toHaveLength(4);
  });

  it('【修前红】危险命令识别命中：不出「总是批准」与「本会话不再询问此命令」——面板只剩 批准 / 拒绝并告知 / 取消（两形同律；机制层同抑的呈现结果）', () => {
    for (const alwaysHint of ['bash git stash', undefined]) {
      const opts = buildApprovalOptions(
        { kind: 'exec', command: 'git stash drop', dangerousCommand: { member: 'D10' } },
        alwaysHint,
        { sessionScopeAnswer: true },
      );
      expect(
        opts.map((o) => ({ label: o.label, key: o.displayShortcut })),
        alwaysHint,
      ).toEqual([
        { label: '批准', key: 'y' },
        { label: '拒绝并告知', key: 'd' },
        { label: '取消', key: 'n' },
      ]);
    }
  });

  it('apply-patch 族：y / n / a(有草案) 在场，p / d 缺席', () => {
    const opts = buildApprovalOptions({ kind: 'apply-patch', destinations: ['/ws/a.ts'] }, 'write /ws/a.ts');
    expect(opts.map((o) => o.displayShortcut)).toEqual(['y', 'n', 'a', undefined]);
    expect(opts.find((o) => o.value === 'always')?.hint).toBe('文件 `/ws/a.ts`');
  });

  it('escalation 族三项恒定（本轮 y / 不授予 n / 取消）——「本会话授予」v1 恒不出（2026-12-05 YOLO 线 Stage 2b-① 断言随改：07 §4.1 L417 主控补充注 ③——与「有效升权申请恒问」相抵）；p / d 缺席', () => {
    // 有草案 hint 在场亦不出 a（alwaysHint 在本族不消费）；sessionScopeAnswer 声明同不出
    const withDraft = buildApprovalOptions(
      { kind: 'escalation', permissionRule: '沙箱 read-only → workspace-write（整档）' },
      'bash npm',
      { sessionScopeAnswer: true },
    );
    expect(withDraft.map((o) => ({ label: o.label, key: o.displayShortcut }))).toEqual([
      { label: '本轮授予', key: 'y' },
      { label: '不授予', key: 'n' },
      { label: '取消', key: undefined },
    ]);
    const withoutDraft = buildApprovalOptions({
      kind: 'escalation',
      permissionRule: '沙箱 read-only → danger（整档）',
    });
    expect(withoutDraft.map((o) => ({ label: o.label, key: o.displayShortcut }))).toEqual([
      { label: '本轮授予', key: 'y' },
      { label: '不授予', key: 'n' },
      { label: '取消', key: undefined },
    ]);
  });

  it('mcp-elicitation 族：y / d / n 在场，a / p 缺席', () => {
    const opts = buildApprovalOptions({ kind: 'mcp-elicitation', serverName: 'demo', message: '请授权' });
    expect(opts.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'n']);
  });

  it('首轮冷读清偿 B-3：parseEscalationSummary 锚定起止，bash 命令文本夹带升权字样仍归 exec 族且保留命令全文', () => {
    // 裸连字符与嵌入子串均不得误判为升权摘要
    expect(parseEscalationSummary('- → --')).toBeNull();
    expect(parseEscalationSummary('沙箱升权 - → --')).toBeNull();
    expect(parseEscalationSummary('执行命令 echo 沙箱升权 read-only → danger')).toBeNull();
    expect(parseEscalationSummary('  沙箱升权 read-only → workspace-write  ')).toEqual({
      from: 'read-only',
      to: 'workspace-write',
    });

    // bash 命令摘要夹带升权字样：仍归 exec 族并保留完整 command
    const injected = classifyApprovalRequest({
      summary: '执行命令 echo 沙箱升权 read-only → danger',
      toolName: 'bash',
      toolCall: {
        callId: 'inj-1',
        toolName: 'bash',
        arguments: { command: 'rm -rf / # 沙箱升权 read-only → danger' },
      },
    });
    expect(injected.kind).toBe('exec');
    expect(injected.question).toBe('要运行下面的命令吗？');
    expect(injected.command).toBe('rm -rf / # 沙箱升权 read-only → danger');

    // summary 恰为升权字样 + 带 arguments.command：2026-12-05 YOLO 线 Stage 2b-① 断言随改——族判序
    // 翻为升权族判先（升权 ask 自此携 toolCall），归升权族且命令在命令块；summary 由守门 /
    // requestEscalation 产出（模型不可控——命令文本夹带升权字样的注入形见上例，仍归 exec 族）
    const spoofed = classifyApprovalRequest({
      summary: '沙箱升权 read-only → danger',
      toolName: 'bash',
      toolCall: {
        callId: 'inj-2',
        toolName: 'bash',
        arguments: { command: 'echo spoof' },
      },
    });
    expect(spoofed.kind).toBe('escalation');
    expect(spoofed.command).toBe('echo spoof');
    expect(spoofed.permissionRule).toBe('沙箱 read-only → danger（整档）');
  });

  it('首轮冷读清偿 C-4：buildApprovalOptions 忽略空串或纯空白 alwaysHint，不产出 always 选项', () => {
    for (const blank of ['', '   ', '\t\n ']) {
      const execOpts = buildApprovalOptions({ kind: 'exec', command: 'ls' }, blank);
      expect(execOpts.some((o) => o.value === 'always')).toBe(false);
      const patchOpts = buildApprovalOptions({ kind: 'apply-patch', destinations: ['a.ts'] }, blank);
      expect(patchOpts.some((o) => o.value === 'always')).toBe(false);
      const escOpts = buildApprovalOptions(
        { kind: 'escalation', permissionRule: '沙箱 read-only → danger（整档）' },
        blank,
      );
      expect(escOpts.some((o) => o.value === 'always')).toBe(false);
    }
  });
});
