/**
 * /skills 技能清单副屏件测试（07 §4.1 命令面增补批）：行呈现（光标 / 隐藏
 * 标记 / 来源层右段）+ 光标选择模型（移动 / 翻选 / 夹取）+ enter 回填序律
 * （先收副屏再 onSelect——回填不执行）+ 副屏键面三件套。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import { SkillsViewer } from './skills-viewer.js';
import type { SkillListEntry } from './skills-viewer.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';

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

/** mouse 滚轮事件夹具 */
const wheel = (dir: 'wheel-up' | 'wheel-down'): MouseEvent => ({
  kind: 'mouse',
  phase: 'press',
  button: dir,
  col: 0,
  row: 1,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
});

/** 清单夹具（含隐藏件——含入不滤标记呈现） */
const ENTRIES: readonly SkillListEntry[] = [
  { name: 'commit-style', description: '提交信息风格', layer: 'project', hidden: false },
  { name: 'dataviz', description: '图表建议', layer: 'user', hidden: true },
  { name: 'review', description: '代码评审', layer: 'plugin:demo', hidden: false },
];

describe('SkillsViewer 副屏件', () => {
  /** 读回一行（trimEnd） */
  function readRow(grid: CellGrid, row: number, width: number): string {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  }

  /** 渲染夹具：指定视口高落位 */
  function render(viewer: SkillsViewer, height: number, width = 60): CellGrid {
    const grid = new CellGrid(width, Math.max(3, viewer.measure(width), height));
    viewer.render(grid, { row: 0, col: 0, width, height: Math.min(height, grid.rows) });
    return grid;
  }

  it('落位：头行计数 + 首行光标标记 + 隐藏件层名前缀 + 底行提示', () => {
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    const grid = render(viewer, 6);
    expect(readRow(grid, 0, 60)).toBe('◆ 技能清单 · 3 个');
    // 首行 = 光标（›）+ 名 + 描述 + 右段层名
    expect(readRow(grid, 1, 60)).toContain('› commit-style');
    expect(readRow(grid, 1, 60)).toContain('提交信息风格');
    expect(readRow(grid, 1, 60)).toContain('project');
    expect(readRow(grid, 1, 60)).not.toContain('››'); // 光标唯一
    // 非光标行两空格缩进；隐藏件行右段 = 隐 · 层名
    expect(readRow(grid, 2, 60).startsWith('  dataviz')).toBe(true);
    expect(readRow(grid, 2, 60)).toContain('隐 · user');
    expect(readRow(grid, 3, 60)).toContain('plugin:demo'); // 插件层名原样
    expect(readRow(grid, 5, 60)).toBe('↑↓ 移动 · enter 填入输入框 · q/esc 返回 · ctrl+c 返回'); // R26：ctrl+c 返回段随增
  });

  it('空清单：无技能行 + 提示缩位（q/esc 返回）', () => {
    const viewer = new SkillsViewer({ entries: [], onSelect: () => {}, sessionId: 's', onExit: () => {} });
    const grid = render(viewer, 4);
    expect(readRow(grid, 0, 60)).toBe('◆ 技能清单 · 无技能');
    expect(readRow(grid, 1, 60)).toContain('未安装提供技能的插件');
    expect(readRow(grid, 3, 60)).toBe('q/esc 返回 · ctrl+c 返回');
  });

  it('窄窗右段预算律：插件层 id 右段先按预算 … 截断再右对齐——负起列劈毁技能名坏形封堵（修前红）', () => {
    // 层 id 无界（插件 id 自由文本）——窗 20 < 层 id 宽 31：修前 rightCol = -11，
    // CellGrid 吸收负列首段后余段从行首覆写，光标标记与技能名全毁
    const entries: readonly SkillListEntry[] = [
      { name: 'commit-style', description: '提交信息风格', layer: 'plugin:demo-plugin-with-long-id', hidden: false },
    ];
    const viewer = new SkillsViewer({ entries, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    const width = 20;
    const grid = new CellGrid(width, viewer.measure(width));
    viewer.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const line = readRow(grid, 1, width);
    expect(line.startsWith('›')).toBe(true); // 行首光标标记不被右段尾覆写
    expect(line).toContain('commit'); // 技能名前段存活（左段保留位 ≥ 半窗下限）
    expect(line).toContain('…'); // 右段按预算 … 收口
    expect(stringWidth(line)).toBeLessThanOrEqual(width); // 行宽不越窗
  });

  it('光标移动：↓ 下移、↑ 夹首、end 到尾 + 光标驱动视口夹取', () => {
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    viewer.handleEvent(k('down'));
    let grid = render(viewer, 4); // 视口 2 行（头 + 提示占 2）——初测视口高 1 时已夹窗到光标
    expect(readRow(grid, 1, 60)).toContain('› dataviz'); // 光标下移一行——提窗跟随
    expect(readRow(grid, 2, 60).startsWith('  review')).toBe(true); // 非光标行缩进
    viewer.handleEvent(k('end'));
    grid = render(viewer, 4);
    expect(readRow(grid, 2, 60)).toContain('› review'); // 光标到尾——末条恒可见
    viewer.handleEvent(k('up'));
    viewer.handleEvent(k('up'));
    viewer.handleEvent(k('up')); // 越界夹首不循环
    grid = render(viewer, 6);
    expect(readRow(grid, 1, 60)).toContain('› commit-style');
  });

  it('首渲染前击键的过深视口在 render 回写真实窗高后回拉（maxOffset 上界）', () => {
    // 修前红实证位：同 theme-picker 家族缺陷——面板打开后、首渲染前发 end，
    // viewportHeight 还是构造初值 1，offset 被夹到 cursor 3；首渲染回写真实
    // 窗高 2 后应回拉到「尾行恰贴窗底」位（maxOffset = 4-2 = 2）。修前无上界
    // 分支：cursor=3 仍在 [3, 3+2) 窗内，offset=3 原样保持——首行尾条目、
    // 第二行空窗。
    const four = [...ENTRIES, { name: 'writer', description: '写作风格', layer: 'project', hidden: false }];
    const viewer = new SkillsViewer({ entries: four, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    viewer.handleEvent(k('end')); // 首渲染前击键（陈窗高夹深位）
    const grid = render(viewer, 4); // 头 + 2 行视口 + 提示
    expect(readRow(grid, 1, 60)).toContain('review'); // 回拉后首行（offset=2——倒数第二）
    expect(readRow(grid, 2, 60)).toContain('writer'); // 尾条目恰贴窗底
  });

  it('enter 选定：先收副屏再 onSelect（索引位透传——回填文本装配位铸）', () => {
    const calls: string[] = [];
    const viewer = new SkillsViewer({
      entries: ENTRIES,
      onSelect: (index) => calls.push(`select:${index}`),
      sessionId: 's',
      onExit: () => calls.push('exit'),
    });
    viewer.handleEvent(k('down'));
    viewer.handleEvent(k('enter'));
    expect(calls).toEqual(['exit', 'select:1']); // 序 = exit 先（收屏）再回填回调
  });

  it('q 退出（key 轨 + text 轨两形）——闭锁单次；选定后竞发不再回调', () => {
    const onExit = vi.fn();
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 's', onExit });
    expect(viewer.handleEvent(k('q'))).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(viewer.handleEvent({ kind: 'text', text: 'q' } as InputEvent)).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁——竞发防御
  });

  it('Esc 同 q 退出', () => {
    const onExit = vi.fn();
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 's', onExit });
    viewer.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C = 退出选择器不打断（R26 选择器族——退出选择器回原会话、不打断在飞 run（codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且留屏））', () => {
    const onExit = vi.fn();
    const onInterrupt = vi.fn();
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 'sess-9', onExit, onInterrupt });
    viewer.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+D = 先收副屏再转退出柄（两柄都到、序 = exit 先）', () => {
    const calls: string[] = [];
    const viewer = new SkillsViewer({
      entries: ENTRIES,
      onSelect: () => {},
      sessionId: 's',
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    viewer.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual(['exit', 'quit']);
  });

  it('未消费键终局吞（模态独占）——左右字母键不逃逸', () => {
    const viewer = new SkillsViewer({ entries: ENTRIES, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    expect(viewer.handleEvent(k('x'))).toBe(true);
    expect(viewer.handleEvent({ kind: 'text', text: 'x' } as InputEvent)).toBe(true);
  });

  it('滚轮 = 光标 ±3 行（经既有夹取与视口跟随——↑↓ 同路；修前红：wheel 零动作）+ 空清单零动作吞', () => {
    const many: readonly SkillListEntry[] = Array.from({ length: 12 }, (_, i) => ({
      name: `sk${i}`,
      description: '描述',
      layer: 'project',
      hidden: false,
    }));
    const viewer = new SkillsViewer({ entries: many, onSelect: () => {}, sessionId: 's', onExit: () => {} });
    let grid = render(viewer, 5); // 视口 3 行
    expect(readRow(grid, 1, 60)).toContain('sk0'); // offset 0
    viewer.handleEvent(wheel('wheel-down')); // 光标 0 → 3（夹取同 ↓×3）
    grid = render(viewer, 5);
    expect(readRow(grid, 1, 60)).toContain('sk1'); // 视口跟随 offset 1——修前零动作红锚
    expect(readRow(grid, 3, 60)).toContain('› sk3'); // 光标行在窗内末行
    viewer.handleEvent(wheel('wheel-up')); // 光标 3 → 0——回锚顶
    grid = render(viewer, 5);
    expect(readRow(grid, 1, 60)).toContain('sk0');
    // 空清单滚轮零动作吞（不炸不动作）
    const empty = new SkillsViewer({ entries: [], onSelect: () => {}, sessionId: 's', onExit: () => {} });
    expect(empty.handleEvent(wheel('wheel-down'))).toBe(true);
  });
});

/** 渲染一帧（按面板量高满高——选中形组夹具） */
function paintSelectionFrame(
  picker: {
    measure(width: number): number;
    render(buffer: CellGrid, region: { row: number; col: number; width: number; height: number }): void;
  },
  width = 72,
): CellGrid {
  const grid = new CellGrid(width, picker.measure(width));
  picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

describe('选中形（TUI 对标 Codex 批 R29/spec-14——› 保符 + 填充形）', () => {
  /** truecolor 主题（探测在场 → selectionBg 动态取色腿产出） */
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });

  it('在选行：`› ` 保符 + 整行 bg 填充到右缘 + fg 可读色 + bold；未选中行无 bg；16 档回退 inverse', () => {
    const grid = paintSelectionFrame(
      new SkillsViewer({ entries: ENTRIES, theme: tc, onSelect: () => {}, sessionId: 's', onExit: () => {} }),
      60,
    );
    // 在选行（行 1）：首格 `›`；整行每格 bg = 填充（含右缘尾垫格——截断行亦补齐）、
    // fg = 深藏青可读色（非 accent）、bold、无 inverse（修前红：fg accent 无 bg）
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 60; c++) expect(grid.getCell(1, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, 0)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 0)?.style?.inverse).toBeUndefined();
    // 未选中行（行 2）：两空格缩进、无 bg、无 inverse
    expect(grid.getCell(2, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(2, 0)?.style?.bg).toBeUndefined();
    expect(grid.getCell(2, 0)?.style?.inverse).toBeUndefined();
    // 缺省 16 档主题：在选行回退 inverse + bold 整行（修前红：无 inverse）
    const grid16 = paintSelectionFrame(
      new SkillsViewer({
        entries: ENTRIES,
        theme: DEFAULT_THEME,
        onSelect: () => {},
        sessionId: 's',
        onExit: () => {},
      }),
      60,
    );
    expect(grid16.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(1, 59)?.style?.inverse).toBe(true);
  });

  it('丙 M3（R157）：SkillsViewer 消费 listActionOf（ctrl+n/ctrl+p/ctrl+j/ctrl+k 与 j/k 双轨导航）', () => {
    const picked: number[] = [];
    const viewer = new SkillsViewer({
      entries: ENTRIES,
      onSelect: (idx) => picked.push(idx),
      sessionId: 's',
      onExit: () => {},
    });
    viewer.handleEvent(k('n', { ctrl: true })); // 0 → 1
    viewer.handleEvent({ kind: 'text', text: 'j' }); // 1 → 2
    viewer.handleEvent(k('p', { ctrl: true })); // 2 → 1
    viewer.handleEvent(k('enter'));
    expect(picked).toEqual([1]); // 修前红：未接 listActionOf，停在 0
  });
});
