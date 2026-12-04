/**
 * `?` 速查覆盖层（`ShortcutsOverlay`——tui-screen 设计稿 §4 条目 3 / §10 B9）组件级锁：
 * 07 篇 L245〔2026-12-02 B0 批注 + 2026-12-03 3d 规范先行 R158〕与 L278 R158 对端翻档注。
 *
 * - **行集（R158 ②——每次打开现算）**：读键位册生效键集（`Keymap.actions`）+ 忙态；未绑定项隐藏；
 *   键名取键位册单源随改键重建；leader 和弦入「输入」组（R09 保留）；
 * - **排版（对偶 codex `tui/src/shortcut_help.rs`）**：组内键列对齐、列数随宽度三 → 二 → 一、
 *   空条目组不呈现；
 * - **渲染（对偶 `bottom_pane/shortcut_overlay.rs`）**：键名 accent 无 bold（R158 ③）、组头 bold、
 *   左缩进 2 列、高度不足截断 + 提示行、底行命令两段着色。
 *
 * 断言只锁结构与样式类，不断言 AI 生成文本。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { displayLabelChord } from '../keys/hint.js';
import { type ActionView, Keymap } from '../keys/registry.js';
import {
  buildShortcutGroups,
  layoutShortcutGroups,
  ShortcutsOverlay,
  SHORTCUTS_INDENT_COLS,
  type ShortcutGroup,
} from './shortcuts-overlay.js';

/** 16 档暗底缺省主题（accent 缺席回退档） */
const T16 = resolveTheme(DARK_PALETTE, '16');
/** truecolor 暗底主题（accent 在场） */
const TC = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });

const actionsOf = (overrides?: Record<string, string | readonly string[]>): readonly ActionView[] =>
  new Keymap(overrides).actions;

const groupOf = (groups: readonly ShortcutGroup[], title: string): ShortcutGroup => {
  const group = groups.find((g) => g.title === title);
  if (group === undefined) throw new Error(`无分组 ${title}`);
  return group;
};
const entryOf = (group: ShortcutGroup, action: string): { key: string; action: string } | undefined =>
  group.entries.find((e) => e.action === action);
const pair = (keys: readonly string[], platform: NodeJS.Platform = 'win32'): string =>
  keys
    .slice(0, 2)
    .map((k) => displayLabelChord(k, platform))
    .join(' / ');

describe('ShortcutsOverlay 行集（R158 ②——每次打开现算）', () => {
  it('三组固定序「输入 / 会话 / 转录」；字面前缀行（/ @ $ !）恒在输入组之首', () => {
    const groups = buildShortcutGroups({ actions: actionsOf(), isBusy: false, platform: 'win32' });
    expect(groups.map((g) => g.title)).toEqual(['输入', '会话', '转录']);
    expect(groupOf(groups, '输入').entries.slice(0, 4)).toEqual([
      { key: '/', action: '命令' },
      { key: '@', action: '提及文件' },
      { key: '$', action: '技能' },
      { key: '!', action: 'shell 命令' },
    ]);
  });

  it('键名取键位册生效键集：首键主显示、次键备选（a / b）、第三键不入；和弦串不入单键行', () => {
    const actions = actionsOf();
    const groups = buildShortcutGroups({ actions, isBusy: false, platform: 'win32' });
    const byId = new Map(actions.map((a) => [a.id, a.keys]));
    const input = groupOf(groups, '输入');
    expect(byId.get('editor.new-line')!.length).toBeGreaterThan(2);
    expect(entryOf(input, '换行')?.key).toBe(pair(byId.get('editor.new-line')!)); // 五键只取前两键
    expect(entryOf(input, '粘贴图片')?.key).toBe(pair(byId.get('editor.paste-image')!));
    // global.copy-response 键集 = 单键 ctrl+o + 和弦 ctrl+x c——单键行只列单键
    expect(entryOf(groupOf(groups, '会话'), '复制最近回复')?.key).toBe('ctrl+o');
  });

  it('键名平台投影随入参（macOS 符号紧贴 / Linux ^ / 其余加号串接）', () => {
    const key = (platform: NodeJS.Platform): string | undefined =>
      entryOf(groupOf(buildShortcutGroups({ actions: actionsOf(), isBusy: false, platform }), '输入'), '外部编辑器')
        ?.key;
    expect(key('darwin')).toBe('⌃g');
    expect(key('linux')).toBe('^g');
    expect(key('win32')).toBe('ctrl+g');
  });

  it('未绑定项隐藏；不在词表的动作（如 global.open-warnings）不入速查', () => {
    const groups = buildShortcutGroups({ actions: actionsOf({ 'editor.undo': [] }), isBusy: false, platform: 'win32' });
    expect(entryOf(groupOf(groups, '输入'), '撤销')).toBeUndefined();
    const all = groups.flatMap((g) => g.entries.map((e) => e.action));
    expect(all).not.toContain('打开警告视图');
    expect(all).toContain('重做'); // 仅解绑 undo——redo 不受连坐
  });

  it('忙闲双态标签：闲态「发送消息 / 退出」且列 esc esc 编辑上一条；忙态「追加输入 / 排队 / 中断」且不列 esc esc', () => {
    const idle = buildShortcutGroups({ actions: actionsOf(), isBusy: false, platform: 'win32' });
    const busy = buildShortcutGroups({ actions: actionsOf(), isBusy: true, platform: 'win32' });
    const idleActions = groupOf(idle, '会话').entries.map((e) => e.action);
    const busyActions = groupOf(busy, '会话').entries.map((e) => e.action);
    expect(entryOf(groupOf(idle, '会话'), '发送消息')).toMatchObject({ key: 'enter' });
    expect(entryOf(groupOf(idle, '会话'), '退出')).toMatchObject({ key: 'ctrl+c' });
    expect(idleActions).not.toContain('排队');
    expect(idleActions).not.toContain('追加输入');
    expect(entryOf(groupOf(idle, '输入'), '编辑上一条消息')).toMatchObject({ key: 'esc esc' });
    expect(entryOf(groupOf(busy, '会话'), '追加输入')).toMatchObject({ key: 'enter' });
    expect(entryOf(groupOf(busy, '会话'), '排队')).toMatchObject({ key: 'tab' });
    expect(entryOf(groupOf(busy, '会话'), '中断')).toMatchObject({ key: 'ctrl+c' });
    expect(busyActions).not.toContain('发送消息');
    expect(busyActions).not.toContain('退出');
    expect(entryOf(groupOf(busy, '输入'), '编辑上一条消息')).toBeUndefined();
  });

  it('中断行显式取 ctrl+c（键集首键 escape 不作主显示键）', () => {
    const actions = actionsOf();
    expect(actions.find((a) => a.id === 'global.interrupt')?.keys[0]).toBe('escape');
    const groups = buildShortcutGroups({ actions, isBusy: false, platform: 'win32' });
    expect(entryOf(groupOf(groups, '会话'), '退出')?.key).toBe('ctrl+c');
  });

  it('leader 和弦入输入组：键名经和弦串投影、动作词取短词表；未知动作回落键位册标签', () => {
    const groups = buildShortcutGroups({
      actions: actionsOf(),
      isBusy: false,
      platform: 'linux',
      chords: [
        { binding: 'ctrl+x b', actionId: 'global.jobs' },
        { binding: 'ctrl+x m', actionId: 'global.model-picker' },
        { binding: 'ctrl+x q', actionId: 'global.open-warnings' },
      ],
    });
    const input = groupOf(groups, '输入');
    expect(entryOf(input, '后台任务')).toMatchObject({ key: '^x b' });
    expect(entryOf(input, '模型选择')).toMatchObject({ key: '^x m' });
    expect(entryOf(input, '打开警告视图')).toMatchObject({ key: '^x q' });
  });

  it('改键随动：覆盖后键名按生效键集重建（R152 改键后重开自动跟随）', () => {
    const groups = buildShortcutGroups({
      actions: actionsOf({ 'global.open-transcript': 'f4' }),
      isBusy: false,
      platform: 'win32',
    });
    expect(entryOf(groupOf(groups, '转录'), '转录回看')?.key).toBe('f4');
  });
});

describe('ShortcutsOverlay 排版（对偶 shortcut_help.rs group_lines / columns）', () => {
  /** 行集 → 纯文本行（尾空白剔除——列间补齐不计入断言） */
  const plain = (groups: readonly ShortcutGroup[], width: number): string[] =>
    layoutShortcutGroups(groups, width, { theme: T16 }).map((line) =>
      line
        .map((span) => span.text)
        .join('')
        .replace(/\s+$/, ''),
    );

  it('标题 bold 居首 + 空行 + 分组列；组内键列按最宽键右补齐 2 列；列隙 4、行首对齐', () => {
    const groups: readonly ShortcutGroup[] = [
      {
        title: '输入',
        entries: [
          { key: '/', action: '命令' },
          { key: 'enter', action: '换行' },
        ],
      },
      { title: '会话', entries: [{ key: 'enter', action: '发送消息' }] },
      { title: '转录', entries: [{ key: 'ctrl+t', action: '转录回看' }] },
    ];
    const lines = layoutShortcutGroups(groups, 80, { theme: T16 });
    expect(lines[0]).toEqual([{ text: '键盘快捷键', style: expect.objectContaining({ bold: true }) }]);
    expect(lines[1]).toEqual([]);
    expect(plain(groups, 80).slice(2)).toEqual([
      `输入${' '.repeat(11)}会话${' '.repeat(15)}转录`,
      `/${' '.repeat(6)}命令${' '.repeat(4)}enter  发送消息${' '.repeat(4)}ctrl+t  转录回看`,
      'enter  换行', // 行数取各列最大行数——短列以空行补齐
    ]);
  });

  it('组宽取组内最宽行而非末行（最宽行在中间——对偶 shortcut_help.rs Group::lines `.max()`；首轮冷读甲路 F2a 补锁）', () => {
    const groups: readonly ShortcutGroup[] = [
      {
        title: '甲',
        entries: [
          { key: 'a', action: '一' },
          { key: 'b', action: '二二二二二二' },
          { key: 'c', action: '三' },
        ],
      },
      { title: '乙', entries: [{ key: 'd', action: '四' }] },
    ];
    // 甲组最宽行 = `b` + 2 空格 + 6 字 = 15 列（末行仅 5 列）——乙组自 15 + 列隙 4 = 19 列起；
    // 末行最宽的夹具（上例）测不出生效——组宽误取末行时乙组会左移到第 9 列
    expect(plain(groups, 80).slice(2)).toEqual([
      `甲${' '.repeat(17)}乙`,
      `a  一${' '.repeat(14)}d  四`,
      'b  二二二二二二', // 乙组仅 2 行——本行右列为补齐空行（尾空白剔除）
      'c  三',
    ]);
  });

  it('列数随宽度：三列并排（组宽和 + 列隙 × 2 ≤ 宽）→ 两列（甲 | 乙 + 空行 + 丙）→ 单列逐组', () => {
    // 每组行宽：组头 2、条目行 `a` + 2 空格 + 动作词 4 = 7
    const groups: readonly ShortcutGroup[] = [
      { title: '甲', entries: [{ key: 'a', action: '一一' }] },
      { title: '乙', entries: [{ key: 'b', action: '二二' }] },
      { title: '丙', entries: [{ key: 'c', action: '三三' }] },
    ];
    // 三列：7 × 3 + 4 × 2 = 29 ≤ 30
    expect(plain(groups, 30).slice(2)).toEqual([
      `甲${' '.repeat(9)}乙${' '.repeat(9)}丙`,
      `a  一一${' '.repeat(4)}b  二二${' '.repeat(4)}c  三三`,
    ]);
    // 两列（恰等 7 + 4 + 7 = 18 仍两列）：右列 = 乙 + 空行 + 丙；左列短行按「列宽 + 列隙」补空格后接右列
    const two = [
      `甲${' '.repeat(9)}乙`,
      `a  一一${' '.repeat(4)}b  二二`,
      '',
      `${' '.repeat(11)}丙`,
      `${' '.repeat(11)}c  三三`,
    ];
    expect(plain(groups, 22).slice(2)).toEqual(two);
    expect(plain(groups, 18).slice(2)).toEqual(two);
    // 单列：组间空一行
    expect(plain(groups, 17).slice(2)).toEqual(['甲', 'a  一一', '', '乙', 'b  二二', '', '丙', 'c  三三']);
  });

  it('空条目组不呈现；键名取 accent 无 bold（R158 ③）、动作词默认前景、组头 bold', () => {
    const groups: readonly ShortcutGroup[] = [
      { title: '空组', entries: [] },
      { title: '会话', entries: [{ key: 'enter', action: '发送消息' }] },
    ];
    const lines = layoutShortcutGroups(groups, 80, { theme: TC });
    expect(lines).toHaveLength(4); // 标题 + 空行 + 组头 + 条目
    expect(lines[2]![0]).toMatchObject({ text: '会话', style: { bold: true } });
    const [key, pad, action] = lines[3]!;
    expect(key).toMatchObject({ text: 'enter', style: { fg: TC.accent } });
    expect(key!.style.bold).toBeUndefined();
    expect(pad!.text).toBe('  ');
    expect(action).toMatchObject({ text: '发送消息', style: {} });
  });
});

describe('ShortcutsOverlay 渲染（对偶 shortcut_overlay.rs render）', () => {
  const rowText = (grid: CellGrid, row: number): string => {
    let text = '';
    for (let col = 0; col < grid.columns; col++) text += grid.getCell(row, col)?.grapheme ?? ' ';
    return text.replace(/\s+$/, '');
  };
  const render = (overlay: ShortcutsOverlay, width: number, height = overlay.measure(width)): CellGrid => {
    const grid = new CellGrid(width, height);
    overlay.render(grid, { row: 0, col: 0, width, height });
    return grid;
  };
  /** 两组（各 7 宽）：宽屏两列并排 4 行 */
  const GROUPS: readonly ShortcutGroup[] = [
    {
      title: '甲',
      entries: [
        { key: 'a', action: '一一' },
        { key: 'b', action: '二二' },
        { key: 'c', action: '三三' },
      ],
    },
    { title: '乙', entries: [{ key: 'd', action: '四四' }] },
  ];
  const FOOTER = { command: '/keymap', tail: ' 自定义' } as const;
  const INDENT = ' '.repeat(SHORTCUTS_INDENT_COLS);

  it('measure = 标题 + 空行 + 分组行（底行缺席不出）；渲染左缩进 2 列、组头 bold、键名 accent 无 bold', () => {
    const overlay = new ShortcutsOverlay({ groups: GROUPS, theme: TC });
    expect(overlay.measure(80)).toBe(6);
    const grid = render(overlay, 80);
    expect(rowText(grid, 0)).toBe(`${INDENT}键盘快捷键`);
    expect(grid.getCell(0, SHORTCUTS_INDENT_COLS)?.style?.bold).toBe(true);
    expect(rowText(grid, 1)).toBe('');
    expect(rowText(grid, 2)).toBe(`${INDENT}甲${' '.repeat(9)}乙`);
    expect(grid.getCell(2, SHORTCUTS_INDENT_COLS)?.style?.bold).toBe(true);
    expect(rowText(grid, 3)).toBe(`${INDENT}a  一一${' '.repeat(4)}d  四四`);
    expect(grid.getCell(3, SHORTCUTS_INDENT_COLS)).toMatchObject({ grapheme: 'a', style: { fg: TC.accent } });
    expect(rowText(grid, 4)).toBe(`${INDENT}b  二二`);
    expect(rowText(grid, 5)).toBe(`${INDENT}c  三三`);
  });

  it('窄宽 measure 更高（两列 → 单列纵排）；内容宽 = 宽 − 缩进，恰等判宽式仍两列', () => {
    const overlay = new ShortcutsOverlay({ groups: GROUPS, theme: TC });
    expect(overlay.measure(80)).toBe(6);
    // 宽 20 → 内容宽 18 = 7 + 4 + 7（恰等两列）；宽 19 → 内容宽 17 → 单列：标题 + 空 + (甲头 + 3) + 空 + (乙头 + 1)
    expect(overlay.measure(20)).toBe(6);
    expect(overlay.measure(19)).toBe(9);
    expect(overlay.measure(0)).toBe(0);
  });

  it('底行：命令两段着色（命令词 accent、动作词 secondary）；命令缺席不出底行', () => {
    const overlay = new ShortcutsOverlay({ groups: GROUPS, theme: TC, footer: FOOTER });
    expect(overlay.measure(80)).toBe(8); // 分组 6 + 空行 + 底行
    const grid = render(overlay, 80);
    expect(rowText(grid, 6)).toBe('');
    expect(rowText(grid, 7)).toBe(`${INDENT}/keymap 自定义`);
    expect(grid.getCell(7, SHORTCUTS_INDENT_COLS)?.style?.fg).toBe(TC.accent);
    expect(grid.getCell(7, SHORTCUTS_INDENT_COLS + '/keymap'.length + 1)?.style?.fg).toBe(TC.secondary);
  });

  it('高度不足：截断正文 + 提示行「… 放大窗口查看全部」dim，底行命令钉末行', () => {
    const overlay = new ShortcutsOverlay({ groups: GROUPS, theme: TC, footer: FOOTER });
    const grid = render(overlay, 80, 4);
    expect(rowText(grid, 0)).toBe(`${INDENT}键盘快捷键`);
    expect(rowText(grid, 1)).toBe('');
    expect(rowText(grid, 2)).toBe(`${INDENT}… 放大窗口查看全部`);
    expect(grid.getCell(2, SHORTCUTS_INDENT_COLS)?.style?.dim).toBe(true);
    expect(rowText(grid, 3)).toBe(`${INDENT}/keymap 自定义`);
  });

  it('极矮：只余底行（高 1）或提示 + 底行（高 2）；高 0 / 宽 ≤ 缩进零写出', () => {
    const overlay = new ShortcutsOverlay({ groups: GROUPS, theme: TC, footer: FOOTER });
    expect(rowText(render(overlay, 80, 1), 0)).toBe(`${INDENT}/keymap 自定义`);
    expect(rowText(render(overlay, 80, 2), 0)).toBe(`${INDENT}… 放大窗口查看全部`);
    expect(rowText(render(overlay, 80, 2), 1)).toBe(`${INDENT}/keymap 自定义`);
    const zero = render(overlay, 80, 0);
    expect(rowText(zero, 0)).toBe('');
    const narrow = render(overlay, 2, 8);
    for (let row = 0; row < 8; row++) expect(rowText(narrow, row)).toBe('');
  });
});
