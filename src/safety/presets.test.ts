/**
 * safety/presets 测试——权限预设打包纯数据半边（04 §9 定形块⑥·RP5——ap-3）。
 *
 * 覆盖四块：三档对拍（两旋钮值 + balanced=现状打包零变化）、建议集形状
 * （open 七条 = fs 两件工作区根前缀 + bash 五词干；conservative/balanced
 * 空集）、网络族排除（push/pull/fetch 恒不入集——§13 不因预设翻转）、
 * 机器条目形（decision 恒 allow 经正门草案两字段自证——无 reason/effect/
 * expiresAt 键）。
 */
import { describe, expect, it } from 'vitest';

import { APPROVAL_PRESETS, APPROVAL_PRESET_NAMES, approvalPresetOf, presetSuggestedEntries } from './presets.js';
import { APPROVAL_POLICY_MODES, DEFAULT_APPROVAL_POLICY } from './approval.js';

describe('三档打包对拍（04 §9 ⑥定名——两旋钮静态单源）', () => {
  it('三档名册恰 conservative|balanced|open', () => {
    expect(APPROVAL_PRESET_NAMES).toEqual(['conservative', 'balanced', 'open']);
    expect(APPROVAL_PRESETS.map((p) => p.name)).toEqual([...APPROVAL_PRESET_NAMES]);
  });
  it('conservative = read-only + ask', () => {
    const preset = approvalPresetOf('conservative');
    expect(preset?.sandboxMode).toBe('read-only');
    expect(preset?.approvalPolicy).toBe('ask');
  });
  // 2026-12-07 全自动审批策略值批（04 §9 L354 本日批注——预设翻档）：balanced / open 的 policy 由 ask 翻 on-request
  it('【修前红】balanced = workspace-write + on-request（缺省档——04 §9 L354 本日批注：balanced 的 policy 翻 on-request）', () => {
    const preset = approvalPresetOf('balanced');
    expect(preset?.sandboxMode).toBe('workspace-write');
    expect(preset?.approvalPolicy).toBe('on-request');
    expect(preset?.approvalPolicy).toBe(DEFAULT_APPROVAL_POLICY); // 缺省档的两旋钮与代码常量缺省同值
  });
  it('【修前红】open = workspace-write + on-request（三预设均不含 auto-approve——auto-approve 只经 R03 配对或显式选定到达）', () => {
    const preset = approvalPresetOf('open');
    expect(preset?.sandboxMode).toBe('workspace-write');
    expect(preset?.approvalPolicy).toBe('on-request');
  });
  it('未知名返 undefined（不抛——错误面归调用方）', () => {
    expect(approvalPresetOf('yolo')).toBeUndefined();
    expect(approvalPresetOf('')).toBeUndefined();
  });
  it('三档 description 均非空（人面呈现面）', () => {
    for (const preset of APPROVAL_PRESETS) expect(preset.description.length).toBeGreaterThan(0);
  });
  it('值域四值（04 §9 L317 本日批注 ①——序即呈现序 ask / on-request / auto-approve / never）；三预设每值在闭集内且无一预设打包 auto-approve', () => {
    expect(APPROVAL_POLICY_MODES).toEqual(['ask', 'on-request', 'auto-approve', 'never']);
    for (const preset of APPROVAL_PRESETS) {
      expect(APPROVAL_POLICY_MODES).toContain(preset.approvalPolicy);
      expect(preset.approvalPolicy).not.toBe('auto-approve');
    }
  });

  // 07 L807 主控补充注（承规范冷读乙路 CAP_FIX B5 与说明级 S6）：预设三句描述在 dev 零测试锁——字面锁（04 §9 L354 本日批注定句逐字）
  it('【修前红】三预设描述句字面锁（04 §9 L354 本日批注定句——conservative 失实句勘正 / balanced 缺省 / open 建议集）', () => {
    expect(approvalPresetOf('conservative')?.description).toBe('只读沙箱——文件写入与命令执行一律拦截（最严格）');
    expect(approvalPresetOf('balanced')?.description).toBe('工作区可写 + 工作区内自动执行（默认）');
    expect(approvalPresetOf('open')?.description).toBe('工作区可写 + 工作区内自动执行 + git 本地只读命令免问建议集');
  });
});

describe('建议集展开（展开式非引用式——草案经写侧正门落盘）', () => {
  const root = '/workspace/demo';
  it('conservative/balanced 空集（零写入——切换不清不删既有条目）', () => {
    expect(presetSuggestedEntries('conservative', root)).toEqual([]);
    expect(presetSuggestedEntries('balanced', root)).toEqual([]);
  });
  it('open 七条：fs 两件工作区根前缀 + bash 五词干', () => {
    const drafts = presetSuggestedEntries('open', root);
    expect(drafts).toHaveLength(7);
    expect(drafts.filter((d) => d.tool === 'write')).toEqual([{ tool: 'write', pattern: root }]);
    expect(drafts.filter((d) => d.tool === 'edit')).toEqual([{ tool: 'edit', pattern: root }]);
    expect(drafts.filter((d) => d.tool === 'bash').map((d) => d.pattern)).toEqual([
      'git status',
      'git log',
      'git diff',
      'git show',
      'git branch',
    ]);
  });
  it('网络写动词族恒不入集（push/pull/fetch——§13 不因预设翻转，git push 恒走危险闸）', () => {
    const patterns = presetSuggestedEntries('open', root).map((d) => d.pattern);
    for (const banned of ['git push', 'git pull', 'git fetch', 'push', 'pull', 'fetch']) {
      expect(patterns).not.toContain(banned);
    }
  });
  it('机器草案形：恰两字段（tool/pattern——无 reason/effect/expiresAt 键）', () => {
    for (const draft of presetSuggestedEntries('open', root)) {
      expect(Object.keys(draft).sort()).toEqual(['pattern', 'tool']);
    }
  });
});
