/**
 * /skills 三项动作菜单与启停开关视图单测（R50——2026-12-03 TUI 对标 Codex 批 3a）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, type KeyEvent } from '../../engine/index.js';
import {
  formatSkillsToggleSummary,
  SkillsActionMenu,
  SkillsToggleView,
  type SkillsMenuAction,
  type SkillsToggleSummary,
  type SkillToggleEntry,
} from './skills-menu.js';

const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let c = 0; c < width; c++) out += grid.getCell(row, c)?.grapheme ?? ' ';
  return out.trimEnd();
}

describe('SkillsActionMenu 三项动作菜单（R50）', () => {
  it('渲染三项（技能清单 / 启用·禁用技能 / 完整清单），enter 先收屏再回调对应动作', () => {
    const actions: SkillsMenuAction[] = [];
    const order: string[] = [];
    const menu = new SkillsActionMenu({
      onAction: (action) => {
        order.push(`action:${action}`);
        actions.push(action);
      },
      onExit: () => order.push('exit'),
    });
    const grid = new CellGrid(60, 8);
    menu.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(grid, 0, 60)).toContain('技能');
    expect(readRow(grid, 2, 60)).toContain('› 技能清单');
    expect(readRow(grid, 2, 60)).toContain('提示：$ 可直接打开');
    expect(readRow(grid, 3, 60)).toContain('启用·禁用技能');
    expect(readRow(grid, 4, 60)).toContain('完整清单');
    // ↓ 选中「启用·禁用技能」并 enter
    menu.handleEvent(k('down'));
    menu.handleEvent(k('enter'));
    expect(actions).toEqual(['toggle']);
    expect(order).toEqual(['exit', 'action:toggle']);
  });
});

describe('SkillsToggleView 启停开关视图（R50）', () => {
  const ENTRIES: readonly SkillToggleEntry[] = [
    { name: 'alpha', displayName: 'alpha', description: '代码审查', baseDir: '/s/alpha', enabled: true },
    {
      name: 'beta',
      displayName: 'beta',
      description: '隐藏件',
      baseDir: '/s/beta',
      enabled: false,
      authorHidden: true,
    },
  ];

  it('头两行 + 搜索行 + [x]/[ ] 行 + 底行提示；作者侧隐藏件恒在列可切换（两集分立锁）', () => {
    const toggled: Array<[string, boolean]> = [];
    const summaries: SkillsToggleSummary[] = [];
    const view = new SkillsToggleView({
      entries: ENTRIES,
      onToggle: (dir, on) => {
        toggled.push([dir, on]);
      },
      onClose: (s) => summaries.push(s),
      onExit: () => {},
    });
    const grid = new CellGrid(60, 8);
    view.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(grid, 0, 60)).toContain('启用·禁用技能');
    expect(readRow(grid, 1, 60)).toContain('技能开或关。更改会自动保存');
    expect(readRow(grid, 3, 60)).toContain('› [x] alpha');
    expect(readRow(grid, 4, 60)).toContain('[ ] beta');
    expect(readRow(grid, 7, 60)).toBe('space/enter 切换 · esc 关闭');

    // space 禁用 alpha，↓ enter 启用作者隐藏件 beta
    view.handleEvent({ kind: 'text', text: ' ' });
    view.handleEvent(k('down'));
    view.handleEvent(k('enter'));
    expect(toggled).toEqual([
      ['/s/alpha', false],
      ['/s/beta', true],
    ]);

    // 关闭摘要
    view.handleEvent(k('escape'));
    expect(summaries).toEqual([{ enabledCount: 1, disabledCount: 1 }]);
  });

  it('打字搜索过滤 + backspace 删字 + 无匹配显「无匹配」', () => {
    const view = new SkillsToggleView({
      entries: ENTRIES,
      onToggle: () => {},
      onExit: () => {},
    });
    view.handleEvent({ kind: 'text', text: 'zzz' });
    const g1 = new CellGrid(60, 6);
    view.render(g1, { row: 0, col: 0, width: 60, height: 6 });
    expect(readRow(g1, 3, 60)).toContain('无匹配');
    view.handleEvent(k('backspace'));
    view.handleEvent(k('backspace'));
    view.handleEvent(k('backspace'));
    const g2 = new CellGrid(60, 6);
    view.render(g2, { row: 0, col: 0, width: 60, height: 6 });
    expect(readRow(g2, 3, 60)).toContain('alpha');
  });

  it('formatSkillsToggleSummary 三形 + 无变化返回 null', () => {
    expect(formatSkillsToggleSummary({ enabledCount: 0, disabledCount: 0 })).toBeNull();
    expect(formatSkillsToggleSummary({ enabledCount: 2, disabledCount: 0 })).toBe('已启用 2 个技能');
    expect(formatSkillsToggleSummary({ enabledCount: 0, disabledCount: 1 })).toBe('已禁用 1 个技能');
    expect(formatSkillsToggleSummary({ enabledCount: 2, disabledCount: 1 })).toBe('已启用 2 个技能，已禁用 1 个技能');
  });

  it('甲 M5 + N3：未选中行 CJK 名称与（隐）描述列不覆盖主列；退格按字素删代理对不留残码', () => {
    const view = new SkillsToggleView({
      entries: [
        { name: 'first', displayName: 'first', description: '首项', baseDir: '/s/1', enabled: true },
        {
          name: 'cn',
          displayName: '中文技能名',
          description: '描述正文',
          baseDir: '/s/2',
          enabled: false,
          authorHidden: true,
        },
      ],
      onToggle: () => {},
      onExit: () => {},
    });
    const grid = new CellGrid(60, 8);
    view.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    // 第 4 行（未选中第二项）：'  [ ] 中文技能名（隐）' 与 '描述正文' 之间留两空格、不覆盖 '（隐）'
    const row4 = readRow(grid, 4, 60);
    expect(row4).toBe('  [ ] 中文技能名（隐）  描述正文'); // 修前红：headCut.length 偏小致描述覆写主列尾

    // 退格删代理对 emoji：一次退格完整清除 '🎉'，不留孤立高代理项
    view.handleEvent({ kind: 'text', text: '🎉' });
    view.handleEvent(k('backspace'));
    const g2 = new CellGrid(60, 8);
    view.render(g2, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(g2, 2, 60)).toContain('输入关键词搜索技能'); // query 已清空回到占位提示
    expect(readRow(g2, 3, 60)).toContain('first');
  });

  it('丙 M3（R157）：SkillsActionMenu 与 SkillsToggleView 消费 listActionOf（可搜索面保留裸 j/k 入搜索）', () => {
    // 1. SkillsActionMenu：ctrl+n / j 下移、ctrl+p / k 上移
    const actions: SkillsMenuAction[] = [];
    const menu = new SkillsActionMenu({ onAction: (a) => actions.push(a), onExit: () => {} });
    menu.handleEvent(k('n', { ctrl: true })); // → toggle
    menu.handleEvent(k('j')); // → full
    menu.handleEvent(k('p', { ctrl: true })); // → toggle
    menu.handleEvent(k('enter'));
    expect(actions).toEqual(['toggle']);

    // 2. SkillsToggleView（可搜索面）：ctrl+n 移到第二项，裸 'j' 入搜索词不移动光标
    const toggled: Array<[string, boolean]> = [];
    const view = new SkillsToggleView({
      entries: [
        { name: 'alpha', displayName: 'alpha', description: 'a', baseDir: '/s/a', enabled: true },
        { name: 'jolly', displayName: 'jolly', description: 'j', baseDir: '/s/j', enabled: false },
      ],
      onToggle: (dir, on) => {
        toggled.push([dir, on]);
      },
      onExit: () => {},
    });
    view.handleEvent(k('n', { ctrl: true })); // 光标移到 jolly
    view.handleEvent(k('enter'));
    expect(toggled).toEqual([['/s/j', true]]);
    // 裸 key 轨 'j' 入搜索词过滤出 jolly（而非把光标移走）
    view.handleEvent(k('j'));
    const g = new CellGrid(60, 8);
    view.render(g, { row: 0, col: 0, width: 60, height: 8 });
    expect(readRow(g, 2, 60)).toContain('j');
    expect(readRow(g, 3, 60)).toContain('jolly');
    expect(readRow(g, 4, 60)).toBe('');
  });

  it('onToggle 契约扩为返回写盘结果（2026-12-09 宿主写盘 I/O 异常收敛律——面板透传不解释：failed 形不自行收层，收层编排归编排层包装层）+ closeWithSummary 公开面（编排层面板自身收层路——摘要回调恰一次、幂等）', () => {
    const exits: string[] = [];
    const summaries: SkillsToggleSummary[] = [];
    const view = new SkillsToggleView({
      entries: ENTRIES,
      onToggle: () => ({ status: 'failed', reason: '临时文件被占用' }),
      onClose: (s) => summaries.push(s),
      onExit: () => exits.push('exit'),
    });
    view.handleEvent({ kind: 'text', text: ' ' }); // 翻转 alpha → 宿主写盘折 failed
    expect(exits).toEqual([]); // 面板不因 failed 自行收层（收层编排归编排层包装层）
    expect(summaries).toEqual([]);
    // 编排层走面板自身收层路：先 onExit（收层）后摘要回调（相对初始态恰一条）——恰一次
    view.closeWithSummary();
    expect(exits).toEqual(['exit']);
    expect(summaries).toEqual([{ enabledCount: 0, disabledCount: 1 }]);
    // 幂等：再调 / 已收层后按键零动作
    view.closeWithSummary();
    view.handleEvent(k('escape'));
    view.handleEvent({ kind: 'text', text: ' ' });
    expect(exits).toEqual(['exit']);
    expect(summaries).toEqual([{ enabledCount: 0, disabledCount: 1 }]);
  });
});
