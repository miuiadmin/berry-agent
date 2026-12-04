/**
 * /help 帮助副屏件测试（批 10k R7）：buildHelpLines 双源行集（命令册对齐 /
 * 键位册按域分组 + 不可覆盖注记随册位）直锁 + 副屏键面三件套（Ctrl+C 打断 /
 * Ctrl+D 先收屏再退出柄 / q 双轨退出闭锁）。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import type { ActionView } from '../keys/registry.js';
import { buildHelpLines, HelpViewer } from './help-viewer.js';

/** key 事件夹具 */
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

/** 键位册投影夹具（两域四条——分组头与注记断言用；ctrl+p = 可覆盖全局键） */
const ACTIONS: readonly ActionView[] = [
  { id: 'global.interrupt', scope: 'global', label: '中断当前 run', keys: ['ctrl+c'], overridable: false },
  { id: 'global.quit', scope: 'global', label: '退出（空框时）', keys: ['ctrl+d'], overridable: false },
  {
    id: 'global.model-cycle',
    scope: 'global',
    label: '切换模型（下一轮对话起生效）',
    keys: ['ctrl+p'],
    overridable: true,
  },
  { id: 'thinking.toggle', scope: 'thinking', label: '思考块折叠/展开', keys: ['ctrl+t'], overridable: true },
];

describe('buildHelpLines 行集构造（纯函数）', () => {
  it('命令册段：/name 对齐 + 描述；空册如实（无在册命令）', () => {
    const lines = buildHelpLines(
      [
        { name: 'help', description: '帮助面' },
        { name: 'exit', description: '退出' },
      ],
      [],
    );
    const cmdIndex = lines.indexOf('── 命令 ──');
    expect(cmdIndex).toBe(0);
    expect(lines[1]).toBe('/help 帮助面'); // 名列宽 = max(4,4)+2 = 6 → '/help' + 1 空格
    expect(lines[2]).toBe('/exit 退出');
    // 空册形
    const empty = buildHelpLines([], []);
    expect(empty[1]).toBe('（暂无可用命令）');
  });

  it('隐藏位过滤（R06/R27 批注——hidden 命令只从命令册类消费面隐去）：hidden 条目不进命令册；非隐藏条目照常（修前红：无按位过滤照常列）', () => {
    const lines = buildHelpLines(
      [
        { name: 'exit', description: '退出' },
        { name: 'quit', description: '隐藏别名', hidden: true },
        { name: 'status', description: '状态', hidden: false },
      ],
      [],
    );
    const has = (name: string, desc: string): boolean =>
      lines.some((line) => line.startsWith(`/${name}`) && line.includes(desc));
    expect(has('exit', '退出')).toBe(true);
    expect(has('status', '状态')).toBe(true);
    expect(lines.some((line) => line.startsWith('/quit'))).toBe(false); // 隐藏条目不列
    // 全隐藏形 = 空册如实（「（暂无可用命令）」——不虚报空段）
    const allHidden = buildHelpLines([{ name: 'quit', hidden: true }], []);
    expect(allHidden[1]).toBe('（暂无可用命令）');
    // 名列宽按过滤后的可见集计算（隐藏长名不撑宽对齐列）
    const width = buildHelpLines(
      [
        { name: 'a-very-long-hidden-name', hidden: true },
        { name: 'go', description: '走' },
      ],
      [],
    );
    expect(width[1]).toBe('/go 走');
  });

  it('键位册段：按域分组头 + 不可覆盖注记随可覆盖性（ctrl+p 可覆盖不标）', () => {
    const lines = buildHelpLines([], ACTIONS);
    const keyIndex = lines.indexOf('── 键位 ──');
    expect(keyIndex).toBeGreaterThan(0);
    // 三全局条目共享一个组头（interrupt/quit 不可覆盖带注记、model-cycle
    // 可覆盖〔resolveKeybindings 受理其覆盖〕不标），thinking 域换组头
    expect(lines.slice(keyIndex + 1)).toEqual([
      '· 全局',
      'ctrl+c  中断当前 run（不可覆盖）',
      'ctrl+d  退出（空框时）（不可覆盖）',
      'ctrl+p  切换模型（下一轮对话起生效）',
      '· 思考块',
      'ctrl+t  思考块折叠/展开',
    ]);
  });

  it('无缺省键动作（R25 ③ 候跑席 keys=[]）：键段注记「未绑定」不呈空段（修前红锚：裸标签无键段——读者无从知其可自绑）', () => {
    const lines = buildHelpLines(
      [],
      [
        {
          id: 'editor.queue',
          scope: 'editor',
          label: '提交（任务运行中则排队候跑）',
          keys: ['tab'],
          overridable: true,
        },
        { id: 'editor.queue-followup', scope: 'editor', label: '候跑提交', keys: [], overridable: true },
      ],
    );
    const keyIndex = lines.indexOf('── 键位 ──');
    expect(lines.slice(keyIndex + 1)).toEqual(['· 编辑器', 'tab  提交（任务运行中则排队候跑）', '未绑定  候跑提交']);
  });

  it('命令描述缺席 = 裸名行（trimEnd 不留尾随空格）', () => {
    const lines = buildHelpLines([{ name: 'usage' }], []);
    expect(lines[1]).toBe('/usage');
  });

  // 2026-09-17 TUI 余量收官批（tmux e2e /help 副屏真缺陷回归锁）：/goal
  // 用法 description 是五行 join('\n') 串——修前拼成单条行，内嵌 \n 字素
  // 直穿 cell 落终端被执行（行错位 + 底行滚屏、标题行出屏）。锁：行集元素
  // 零内嵌换行（每元素一视觉逻辑行——面板行模型契约）；首行挂 /name 名列、
  // 续行独立成行。
  // 界面美化役 2026-10-01：续行缩进责任归本呈现件（源侧全角空格前缀已剥
  // ——goal/checkpoint/credentials usage 常量只留纯续行文本）；锁随新观感
  // 翻档——续行按动态 nameCol 空格缩进对齐描述列（真实对齐缺陷修复）。
  it('多行描述拆行：行集零内嵌换行 + 首行挂名列 + 续行按 nameCol 缩进', () => {
    const lines = buildHelpLines(
      [
        {
          name: 'goal',
          description: [
            '用法：/goal create <schedule 串> —— 建续跑 goal',
            '/goal list —— 全部 goal',
            '/goal wake <goalId> —— 手动起闹',
          ].join('\n'),
        },
      ],
      [],
    );
    // 行集契约：任何元素不含裸换行
    for (const line of lines) expect(line.includes('\n')).toBe(false);
    const cmdIndex = lines.indexOf('── 命令 ──');
    expect(lines[cmdIndex + 1]).toBe('/goal 用法：/goal create <schedule 串> —— 建续跑 goal');
    // nameCol = max(4)+2 = 6 → 续行 6 空格缩进对齐首行描述列
    expect(lines[cmdIndex + 2]).toBe('      /goal list —— 全部 goal');
    expect(lines[cmdIndex + 3]).toBe('      /goal wake <goalId> —— 手动起闹');
  });
});

describe('HelpViewer 键位行两段着色（R158 ③——07 篇 L245 3d 规范先行）', () => {
  const rowText = (grid: CellGrid, row: number): string => {
    let text = '';
    for (let col = 0; col < grid.columns; col++) text += grid.getCell(row, col)?.grapheme ?? ' ';
    return text;
  };

  it('键帽段 bold、「（不可覆盖）」dim、动作词默认前景；可覆盖条目行尾无 dim 段；分组头与命令册行不受扰', () => {
    const viewer = new HelpViewer({
      commands: [{ name: 'help', description: '帮助面' }],
      actions: ACTIONS,
      sessionId: 'sess-aaaaaaaaaa',
      onExit: () => {},
    });
    const grid = new CellGrid(80, 16);
    viewer.render(grid, { row: 0, col: 0, width: 80, height: 16 });
    const rows = Array.from({ length: 16 }, (_, row) => rowText(grid, row));
    const interruptRow = rows.findIndex((text) => text.includes('ctrl+c'));
    expect(interruptRow).toBeGreaterThan(0);
    const keyCol = rows[interruptRow]!.indexOf('ctrl+c');
    expect(grid.getCell(interruptRow, keyCol)?.style?.bold).toBe(true); // 键帽 bold
    expect(grid.getCell(interruptRow, keyCol + 6)?.style?.bold).toBeUndefined(); // 键串之后的补齐空格不入键帽段
    const labelCol = rows[interruptRow]!.indexOf('中断当前 run');
    expect(grid.getCell(interruptRow, labelCol)?.style?.bold).toBeUndefined(); // 动作词默认前景
    expect(grid.getCell(interruptRow, labelCol)?.style?.dim).toBeUndefined();
    // 格列 = 显示列（码元下标经 stringWidth 换算——中间的动作词含宽字素）
    const noteCol = stringWidth(rows[interruptRow]!.slice(0, rows[interruptRow]!.indexOf('（不可覆盖）')));
    expect(noteCol).toBeGreaterThan(labelCol);
    expect(grid.getCell(interruptRow, noteCol)?.style?.dim).toBe(true); // 注记 dim
    expect(grid.getCell(interruptRow, noteCol)?.style?.bold).toBeUndefined();
    // 可覆盖条目：键帽 bold、行内零 dim 格
    const cycleRow = rows.findIndex((text) => text.includes('ctrl+p'));
    expect(cycleRow).toBeGreaterThan(0);
    const cycleKeyCol = rows[cycleRow]!.indexOf('ctrl+p');
    expect(grid.getCell(cycleRow, cycleKeyCol)?.style?.bold).toBe(true);
    for (let col = 0; col < 80; col++) expect(grid.getCell(cycleRow, col)?.style?.dim).toBeUndefined();
    // 命令册行不受扰（/help 名列无键帽 bold）
    const helpRow = rows.findIndex((text) => (text.startsWith('◉') ? false : text.includes('/help 帮助面')));
    expect(helpRow).toBeGreaterThan(0);
    const nameCol = rows[helpRow]!.indexOf('/help');
    expect(grid.getCell(helpRow, nameCol)?.style?.bold).toBeUndefined();
  });

  it('窄宽折行续段：悬挂缩进 2 列在场、「（不可覆盖）」整段落独立续段且 dim（首轮冷读甲路 S4 补锁——变异「续段悬挂缩进丢失」红）', () => {
    const viewer = new HelpViewer({
      commands: [],
      actions: ACTIONS,
      sessionId: 'sess-aaaaaaaaaa',
      onExit: () => {},
    });
    // 宽 22：`ctrl+c  中断当前 run` 20 列 + 注记 12 列超宽——注记整段折到独立续段（悬挂缩进
    // 2 列起、占 2–13 列 dim）；条目首行不缩进（宽 24–30 是注记中途折行形——缩进同为 2 列）
    const grid = new CellGrid(22, 24);
    viewer.render(grid, { row: 0, col: 0, width: 22, height: 24 });
    const rows = Array.from({ length: 24 }, (_, row) => rowText(grid, row));
    const noteRow = rows.findIndex((text) => text.trim() === '（不可覆盖）');
    expect(noteRow).toBeGreaterThan(0);
    expect(rows[noteRow]!.trimEnd()).toBe('  （不可覆盖）'); // 悬挂缩进 2 列——行首两格空白
    expect(rows[noteRow - 1]!.trimEnd()).toBe('ctrl+c  中断当前 run'); // 条目首行（不缩进）
    expect(grid.getCell(noteRow, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(noteRow, 1)?.grapheme).toBe(' ');
    // 注记段逐格 dim、非 bold
    for (let col = 2; col < 2 + stringWidth('（不可覆盖）'); col += 1) {
      expect(grid.getCell(noteRow, col)?.style?.dim).toBe(true);
      expect(grid.getCell(noteRow, col)?.style?.bold).toBeUndefined();
    }
    // 宽 30（注记中途折行形）：首行 `ctrl+c  中断当前 run（不可覆`、续段 `  盖）`——续段同为
    // 2 列悬挂缩进，注记余段 dim 自第 2 列起（修前红锚：变异去续段缩进后注记贴第 0 列）
    const wide = new CellGrid(30, 24);
    viewer.render(wide, { row: 0, col: 0, width: 30, height: 24 });
    const wideRows = Array.from({ length: 24 }, (_, row) => rowText(wide, row));
    const headRow = wideRows.findIndex((text) => text.trimEnd() === 'ctrl+c  中断当前 run（不可覆');
    expect(headRow).toBeGreaterThan(0);
    expect(wideRows[headRow + 1]!.trimEnd()).toBe('  盖）');
    expect(wide.getCell(headRow + 1, 0)?.grapheme).toBe(' ');
    expect(wide.getCell(headRow + 1, 1)?.grapheme).toBe(' ');
    expect(wide.getCell(headRow + 1, 0)?.style?.dim).toBeUndefined(); // 缩进格不着注记样式
    expect(wide.getCell(headRow + 1, 2)?.style?.dim).toBe(true);
    expect(wide.getCell(headRow + 1, 5)?.style?.dim).toBe(true);
  });

  it('buildHelpLines 行集契约零变（纯文本行同前——样式边界不进字符串）', () => {
    const lines = buildHelpLines([], ACTIONS);
    expect(lines.filter((line) => line.includes('（不可覆盖）'))).toHaveLength(2);
    expect(lines.some((line) => line.includes('\x1b'))).toBe(false);
  });
});

describe('HelpViewer 副屏件', () => {
  /** 读回一行（trimEnd） */
  function readRow(grid: CellGrid, row: number, width: number): string {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  }

  it('落位：头行（会话短 id）+ 视口行集 + 底行提示', () => {
    const viewer = new HelpViewer({
      commands: [{ name: 'help', description: '帮助面' }],
      actions: ACTIONS,
      sessionId: '1234567890abcdef',
      onExit: () => {},
    });
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    expect(readRow(grid, 0, 60)).toBe('◉ 命令与键位帮助 · 会话 12345678'); // ◉ 查看族头符（美学注④——❓ emoji 弃用）
    expect(readRow(grid, 1, 60)).toBe('── 命令 ──');
    expect(readRow(grid, grid.rows - 1, 60)).toBe('q/esc 返回 · ↑↓/pgup/pgdn/home/end 滚动');
  });

  it('q 退出（key 轨 + text 轨两形）——闭锁单次', () => {
    const onExit = vi.fn();
    const viewer = new HelpViewer({ commands: [], actions: [], sessionId: 's', onExit });
    expect(viewer.handleEvent(k('q'))).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(viewer.handleEvent({ kind: 'text', text: 'q' } as InputEvent)).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁——竞发防御
  });

  it('Esc 同 q 退出', () => {
    const onExit = vi.fn();
    const viewer = new HelpViewer({ commands: [], actions: [], sessionId: 's', onExit });
    viewer.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C = 收屏不打断（R157 只读 viewer 族定值——onExit 调、onInterrupt 未调；修前红：打断不退屏）', () => {
    const onExit = vi.fn();
    const onInterrupt = vi.fn();
    const viewer = new HelpViewer({ commands: [], actions: [], sessionId: 'sess-1', onExit, onInterrupt });
    viewer.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+D = 半页下不退出（R157 只读 viewer 族定值——onExit/onQuit 均未调、scrollOffset 前进；修前红：先收屏再退出）', () => {
    const calls: string[] = [];
    const many = Array.from({ length: 30 }, (_, i): ActionView => ({
      id: `a${i}`,
      scope: 'editor',
      label: `动作${i}`,
      keys: [`ctrl+${i}`],
      overridable: true,
    }));
    const viewer = new HelpViewer({
      commands: [],
      actions: many,
      sessionId: 's',
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    const grid = new CellGrid(60, 12); // 视口 10 行 → 半页 = 5
    viewer.render(grid, { row: 0, col: 0, width: 60, height: 12 });
    expect(viewer.scrollOffset).toBe(0);
    viewer.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual([]);
    expect(viewer.scrollOffset).toBe(5);
  });

  it('未消费键终局吞（模态独占）——enter 不逃逸', () => {
    const viewer = new HelpViewer({ commands: [], actions: [], sessionId: 's', onExit: () => {} });
    expect(viewer.handleEvent(k('enter'))).toBe(true);
  });
});

describe('HelpViewer 底行滚动位置读数（挖掘 31 轮 [5]）', () => {
  /** 读回一行（副屏件 describe 内 readRow 系局部函数不达——同形自建） */
  function readRowLocal(grid: CellGrid, row: number, width: number): string {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  }

  /** 30 条动作册溢出形装置（CellGrid 定高 8——视口 6 行装不下行集） */
  const manyActions = Array.from({ length: 30 }, (_, i): ActionView => ({
    id: `a${i}`,
    scope: 'editor',
    label: `动作${i}`,
    keys: [`ctrl+${i}`],
    overridable: true,
  }));

  it('溢出档底行 0% 与键面提示共存（宽 60——左段 + 右段不收口）', () => {
    const viewer = new HelpViewer({ commands: [], actions: manyActions, sessionId: 's', onExit: () => {} });
    const grid = new CellGrid(60, 8);
    viewer.render(grid, { row: 0, col: 0, width: 60, height: 8 });
    const bottom = readRowLocal(grid, 7, 60);
    expect(bottom).toContain('q/esc 返回');
    expect(bottom).toMatch(/0%$/);
  });

  it('窄窗地板退场：宽 20 < 地板 24——读数缺席', () => {
    const viewer = new HelpViewer({ commands: [], actions: manyActions, sessionId: 's', onExit: () => {} });
    const grid = new CellGrid(20, 8);
    viewer.render(grid, { row: 0, col: 0, width: 20, height: 8 });
    expect(readRowLocal(grid, 7, 20)).not.toContain('%');
  });
});
