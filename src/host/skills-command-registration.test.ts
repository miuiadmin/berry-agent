/**
 * host/skills-command-registration 组合锁（R49 `/skill:name` 隐藏命令注册 + R50 用户侧禁用集三处同滤）。
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembleHostStack } from './assembly.js';
import { mergeCommandItems } from './command-order.js';
import { resolveSkillMentionsInText } from './skill-mentions.js';
import { createLoadSkillTool, renderAvailableSkills, type SkillsRegistry } from '../../plugins/skills/index.js';
import { writeHostSettings } from './settings-store.js';

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function makeTmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

describe('skills 插件 mount 注册 skill:<name> 隐藏命令与 skillsDisabled 三处同滤（R49 / R50）', () => {
  it('mount 后 listCommands() 含 skill:<name> 且 hidden=true（含 disable-model-invocation 件），/ 弹层空查询不列 skill:*', async () => {
    const cwd = makeTmp('berry-sk-cmd-cwd-');
    const dataDir = makeTmp('berry-sk-cmd-data-');
    const homeDir = makeTmp('berry-sk-cmd-home-');
    // 在 user 层建两件技能：一件常规、一件 disable-model-invocation，以及一件被用户禁用的技能
    const normalDir = join(dataDir, 'skills', 'code-check');
    const hiddenDir = join(dataDir, 'skills', 'secret-flow');
    const disabledDir = join(dataDir, 'skills', 'muted-tool');
    mkdirSync(normalDir, { recursive: true });
    mkdirSync(hiddenDir, { recursive: true });
    mkdirSync(disabledDir, { recursive: true });
    writeFileSync(join(normalDir, 'SKILL.md'), '---\nname: code-check\ndescription: 代码检查\n---\n检查正文');
    writeFileSync(
      join(hiddenDir, 'SKILL.md'),
      '---\nname: secret-flow\ndescription: 隐藏流程\ndisable-model-invocation: true\n---\n隐藏正文',
    );
    writeFileSync(join(disabledDir, 'SKILL.md'), '---\nname: muted-tool\ndescription: 已禁用工具\n---\n禁用正文');
    writeHostSettings(dataDir, { skillsDisabled: [disabledDir] });

    const prevCwd = process.cwd();
    const prevHome = process.env.HOME;
    process.chdir(cwd);
    process.env.HOME = homeDir;
    const assembly = await assembleHostStack({
      runtime: { dataDir, memory: true },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`assembleHostStack failed: ${JSON.stringify(assembly)}`);
    try {
      const cmds = assembly.stack.channels.listCommands();
      const normalCmd = cmds.find((c) => c.name === 'skill:code-check');
      const hiddenCmd = cmds.find((c) => c.name === 'skill:secret-flow');
      expect(normalCmd?.hidden).toBe(true);
      expect(hiddenCmd?.hidden).toBe(true); // disable-model-invocation 件同样注册

      // `/` 弹层空查询滤除 hidden，不列任何 skill:*
      const popupItems = mergeCommandItems(cmds, '');
      expect(popupItems.some((item) => item.label.startsWith('/skill:'))).toBe(false);

      // R50 用户侧禁用集三处同滤：renderAvailableSkills / load_skill / resolveSkillMentionsInText
      const registry = assembly.scope.tryGet<SkillsRegistry>('skills')!;
      expect(registry.isDisabled(registry.get('muted-tool')!)).toBe(true);
      expect(registry.list().some((s) => s.name === 'muted-tool')).toBe(true); // 开关视图恒全列
      expect(registry.listEnabled().some((s) => s.name === 'muted-tool')).toBe(false); // 清单与补全同滤
      const manifest = renderAvailableSkills(registry.list(), { isDisabled: (s) => registry.isDisabled(s) }).text;
      expect(manifest).toContain('<name>code-check</name>');
      expect(manifest).not.toContain('<name>muted-tool</name>');
      expect(manifest).not.toContain('<name>secret-flow</name>'); // 作者侧隐藏同样不入模型清单

      const loadTool = createLoadSkillTool({ registry });
      const loadRes = await loadTool.execute({ name: 'muted-tool' }, { toolCallId: 't1' });
      expect(loadRes.isError).toBe(true);
      expect((loadRes.content[0] as { text: string }).text).toContain('已被用户禁用');

      const mentionRes = resolveSkillMentionsInText('$muted-tool test', registry);
      expect(mentionRes.disabled).toEqual(['muted-tool']);
      expect(mentionRes.resolved).toEqual([]);
    } finally {
      await assembly.runtime.shutdown();
      process.chdir(prevCwd);
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
    }
  });
});
