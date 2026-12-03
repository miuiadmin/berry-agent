/**
 * approval-rule 单元测试（Wave 3b——R41 / R145 ④ / R148(a) 规则人类可读单源与四族分类器）。
 */
import { describe, expect, it } from 'vitest';
import {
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
  });

  it('mcp-elicitation 预留族问句派生', () => {
    expect(defaultApprovalQuestion({ kind: 'mcp-elicitation', serverName: 'github-mcp' })).toBe(
      'github-mcp 需要你的批准',
    );
  });
});

describe('buildApprovalOptions 单键直选各族子集（R41）', () => {
  it('exec 族：y / d / p(有草案) / n 在场，a 缺席；无草案时 p 缺席', () => {
    const withDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test' }, 'bash npm');
    expect(withDraft.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'p', 'n']);
    expect(withDraft.find((o) => o.value === 'always')?.hint).toBe('以 `npm` 开头的命令');

    const withoutDraft = buildApprovalOptions({ kind: 'exec', command: 'npm test' });
    expect(withoutDraft.map((o) => o.displayShortcut)).toEqual(['y', 'd', 'n']);
  });

  it('apply-patch 族：y / n / a(有草案) 在场，p / d 缺席', () => {
    const opts = buildApprovalOptions({ kind: 'apply-patch', destinations: ['/ws/a.ts'] }, 'write /ws/a.ts');
    expect(opts.map((o) => o.displayShortcut)).toEqual(['y', 'n', 'a', undefined]);
    expect(opts.find((o) => o.value === 'always')?.hint).toBe('文件 `/ws/a.ts`');
  });

  it('escalation 族：三值（本轮 y / 本会话 a[有草案] / 不授予 n），p / d 缺席', () => {
    const withDraft = buildApprovalOptions(
      { kind: 'escalation', permissionRule: '沙箱 read-only → workspace-write（整档）' },
      'bash npm',
    );
    expect(withDraft.map((o) => ({ label: o.label, key: o.displayShortcut }))).toEqual([
      { label: '本轮授予', key: 'y' },
      { label: '本会话授予', key: 'a' },
      { label: '不授予', key: 'n' },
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

    // 即使 summary 恰好为升权字样，带 arguments.command 的 bash exec 请求仍归 exec 族
    const spoofed = classifyApprovalRequest({
      summary: '沙箱升权 read-only → danger',
      toolName: 'bash',
      toolCall: {
        callId: 'inj-2',
        toolName: 'bash',
        arguments: { command: 'echo spoof' },
      },
    });
    expect(spoofed.kind).toBe('exec');
    expect(spoofed.command).toBe('echo spoof');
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
