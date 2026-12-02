/**
 * 后台任务面板单测（界面美化役批6）：清板语义（终态防御性滤除）/ 行形
 * （kind 图标 + 时长单源）/ 帽 5 + 溢出行指路 / 光标翻页态（激活/移动/
 * 夹取/清除 + › 记与 accent）/ 低段高缩形（先缩后隐梯末位）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import type { JobEntry, JobStatus } from '../../../contracts/index.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { JobPanel, type GoalPanelRow } from './job-panel.js';

const WIDTH = 40;
const NOW = 1_065_000; // 定值钟——时长确定性（起跑后 65s = 1m 05s）

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width = WIDTH): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 渲染到面板量高网格 */
function renderPanel(panel: JobPanel, width = WIDTH): CellGrid {
  const grid = new CellGrid(width, panel.measure(width));
  panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

/** 条目夹具（起跑 1_000_000——NOW 下时长 1m 05s） */
function job(id: string, overrides: Partial<JobEntry> = {}): JobEntry {
  const status: JobStatus = overrides.status ?? 'running';
  return {
    id,
    name: `任务 ${id}`,
    kind: 'subagent',
    owner: 'sess-abcdef1234567890',
    status,
    startedAt: 1_000_000,
    ...overrides,
  };
}

/** 终态条目夹具（settle 于起跑 +40s） */
function settledJob(id: string, status: 'completed' | 'killed' | 'failed'): JobEntry {
  return job(id, { status, terminal: { status, at: 1_040_000 } });
}

function makePanel(): JobPanel {
  return new JobPanel({ now: () => NOW });
}

describe('JobPanel 清板与终态防御性滤除', () => {
  it('初始零行；null / undefined / 空表同为清板', () => {
    const panel = makePanel();
    expect(panel.measure(WIDTH)).toBe(0);
    panel.update([job('job-1')]);
    expect(panel.measure(WIDTH)).toBe(1);
    panel.update(null);
    expect(panel.measure(WIDTH)).toBe(0);
    panel.update([job('job-2')]);
    panel.update(undefined);
    expect(panel.measure(WIDTH)).toBe(0);
    panel.update([job('job-3')]);
    panel.update([]);
    expect(panel.measure(WIDTH)).toBe(0);
  });

  it('终态条目不进段（防闪烁约件内自守——数据面混入不破形）', () => {
    const panel = makePanel();
    panel.update([job('job-1'), settledJob('job-2', 'completed'), settledJob('job-3', 'failed'), job('job-4')]);
    expect(panel.measure(WIDTH)).toBe(2);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toContain('任务 job-1');
    expect(readRow(grid, 1)).toContain('任务 job-4');
  });
});

describe('JobPanel 行形', () => {
  it('`{图标} {名} · {时长}`——kind 图标三符 + 时长 formatElapsedCompact 单源', () => {
    const panel = makePanel();
    panel.update([
      job('job-1'),
      job('job-2', { kind: 'issue', owner: 'cron-nightly' }),
      job('job-3', { kind: 'trigger', owner: 'cron-nightly' }),
    ]);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('◆ 任务 job-1 · 1m 05s');
    expect(readRow(grid, 1)).toBe('■ 任务 job-2 · 1m 05s');
    expect(readRow(grid, 2)).toBe('○ 任务 job-3 · 1m 05s');
  });

  it('长名省略形收口（… 记号——截断省略号全域统一律）', () => {
    const panel = makePanel();
    panel.update([job('job-1', { name: '一'.repeat(60) })]);
    const grid = renderPanel(panel);
    // 宽 40 - 图标 2 = 38 列内容预算 → 37 列整字 + '…' = 18 个汉字 + 省略号
    expect(readRow(grid, 0)).toBe('◆ ' + '一'.repeat(18) + '…');
  });
});

describe('JobPanel 帽 5 与溢出行', () => {
  it('帽 5 行 + 溢出行「+ N 更多 · /jobs 查看」（dim）', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 7 }, (_, i) => job(`job-${i + 1}`)));
    expect(panel.measure(WIDTH)).toBe(6); // 帽 5 + 溢出行
    const grid = renderPanel(panel);
    expect(readRow(grid, 4)).toContain('任务 job-5'); // 帽内末行在场
    expect(readRow(grid, 5)).toBe('+ 2 更多 · /jobs 查看');
    expect(grid.getCell(5, 0)?.style?.dim).toBe(true);
  });

  it('恰帽内无溢出行', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 5 }, (_, i) => job(`job-${i + 1}`)));
    expect(panel.measure(WIDTH)).toBe(5);
    const grid = renderPanel(panel);
    expect(readRow(grid, 4)).toContain('任务 job-5');
  });

  it('低段高缩形（先缩后隐梯末位）：段高容量收行 + 溢出行对截断几何诚实', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 4 }, (_, i) => job(`job-${i + 1}`)));
    const grid = new CellGrid(WIDTH, 2); // 分配段高 2（低于量高 4）
    panel.render(grid, { row: 0, col: 0, width: WIDTH, height: 2 });
    expect(readRow(grid, 0)).toContain('任务 job-1');
    expect(readRow(grid, 1)).toBe('+ 3 更多 · /jobs 查看'); // 帽/段高外未显行数
  });
});

describe('JobPanel 光标翻页态（批6 问题②一期直接做）', () => {
  it('未激活零光标列（无光标帧不缩内容预算）；首按 moveCursor 激活置 0（› 记 + accent）', () => {
    const panel = makePanel();
    panel.update([job('job-1'), job('job-2')]);
    expect(panel.cursorActive).toBe(false);
    let grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('◆ 任务 job-1 · 1m 05s'); // 无光标列——图标直起
    expect(panel.moveCursor(1)).toBe(true);
    grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('› ◆ 任务 job-1 · 1m 05s'); // 光标期 › 记 + 空光标位
    expect(readRow(grid, 1)).toBe('  ◆ 任务 job-2 · 1m 05s');
    expect(panel.selectedId).toBe('job-1');
    // 在选行选中形（R29/spec-14 翻档——缺省 16 档：inverse + bold 整行；修前红：fg accent 无 inverse）
    expect(grid.getCell(0, 0)?.style?.inverse).toBe(true);
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(0, WIDTH - 1)?.style?.inverse).toBe(true);
    expect(grid.getCell(1, 0)?.style?.inverse).toBeUndefined();
    // setTheme 真彩（探测在场）：整行 bg 填充 + fg 可读色 + bold；未选行无 bg
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    panel.setTheme(tc);
    grid = renderPanel(panel);
    for (let c = 0; c < WIDTH; c++) expect(grid.getCell(0, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(0, 0)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 0)?.style?.bg).toBeUndefined();
  });

  it('↑ 首按同激活置 0；激活后按 delta 界夹取（不越帽）', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 3 }, (_, i) => job(`job-${i + 1}`)));
    expect(panel.moveCursor(-1)).toBe(true); // ↑ 首按——激活置 0（首行之上无路）
    expect(panel.selectedId).toBe('job-1');
    panel.moveCursor(5); // 越界夹取到末行
    expect(panel.selectedId).toBe('job-3');
    panel.moveCursor(-5);
    expect(panel.selectedId).toBe('job-1');
  });

  it('空集 moveCursor 返 false 零动作（调用位不劫键——编辑器既有键零让位）', () => {
    const panel = makePanel();
    expect(panel.moveCursor(1)).toBe(false);
    panel.update([job('job-1')]);
    panel.update(null); // 行集收缩清板
    expect(panel.moveCursor(1)).toBe(false);
  });

  it('clearCursor：在场才返 true；清除后恢复无光标帧形', () => {
    const panel = makePanel();
    panel.update([job('job-1')]);
    expect(panel.clearCursor()).toBe(false);
    panel.moveCursor(1);
    expect(panel.clearCursor()).toBe(true);
    expect(panel.cursorActive).toBe(false);
    expect(panel.selectedId).toBeNull();
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('◆ 任务 job-1 · 1m 05s');
  });

  it('行集收缩光标夹取（update 后自守——越界即收到新末行）', () => {
    const panel = makePanel();
    panel.update([job('job-1'), job('job-2'), job('job-3')]);
    panel.moveCursor(1); // 首按激活置 0
    panel.moveCursor(5); // 激活后大 delta——夹取到末行 job-3
    expect(panel.selectedId).toBe('job-3');
    panel.update([job('job-1'), job('job-2')]); // 收缩——夹取到 job-2
    expect(panel.selectedId).toBe('job-2');
    panel.update(null); // 清板——光标收敛 null
    panel.update([job('job-9')]);
    expect(panel.cursorActive).toBe(false); // 清板即光标离场（再激活须再按键）
  });

  it('溢出行不可选（光标域 = 帽内行）', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 8 }, (_, i) => job(`job-${i + 1}`)));
    panel.moveCursor(1); // 首按激活置 0
    panel.moveCursor(99); // 大 delta——夹取到帽内末行 job-5（非溢出行）
    expect(panel.selectedId).toBe('job-5');
  });

  it('光标域随渲染可见窗同源（挖掘 27 轮 [9]）——挤压段高在选不可见分叉收口', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 5 }, (_, i) => job(`job-${i + 1}`)));
    // 段高 2 渲染：可见 1 行（挤压期让位一行给溢出行）——可见窗容量随帧同步
    const grid = new CellGrid(WIDTH, 2);
    panel.render(grid, { row: 0, col: 0, width: WIDTH, height: 2 });
    panel.moveCursor(1); // 首按激活置 0
    panel.moveCursor(99); // 大 delta——须夹在可见窗内 job-1（修前夹到帽内末行 job-5——屏上不可见而 enter 有作用对象）
    expect(panel.selectedId).toBe('job-1');
    const g2 = new CellGrid(WIDTH, 2);
    panel.render(g2, { row: 0, col: 0, width: WIDTH, height: 2 });
    expect(readRow(g2, 0)).toContain('›'); // 在选记落在可见行（修前 cursor 越可见窗——零 › 记）
    // 段高恢复全量：可见窗容量随帧扩容——光标域随动可漫游
    renderPanel(panel);
    panel.moveCursor(99);
    expect(panel.selectedId).toBe('job-5');
  });

  it('先按键后渲染的残窗即帧夹取（render 尾自守）——在选恒可见', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 5 }, (_, i) => job(`job-${i + 1}`)));
    panel.moveCursor(1); // 首按激活置 0（首渲染前光标域 = 帽——既有形）
    panel.moveCursor(99); // 漫游到帽内末行 job-5
    expect(panel.selectedId).toBe('job-5');
    const grid = new CellGrid(WIDTH, 2); // 随后挤压段高渲染——越界光标即帧收到可见窗
    panel.render(grid, { row: 0, col: 0, width: WIDTH, height: 2 });
    expect(panel.selectedId).toBe('job-1');
    expect(readRow(grid, 0)).toContain('›'); // 当帧在选记即在可见首行
  });

  it('挤压段高 1 零可见行——光标失位归 null 非 -1（挖掘 28 轮 [1]——修前红：enter 读 selectedId 抛 TypeError 杀进程）', () => {
    const panel = makePanel();
    panel.update([job('job-1'), job('job-2')]);
    panel.moveCursor(1); // 激活光标置 0（visibleCapacity 尚未随帧同步——初值帽 ≥2）
    // 挤压帧：段高 1 容 1 行但溢出行让位再扣 1 → visibleCount=0（只剩溢出行指路）
    const grid = new CellGrid(WIDTH, 1);
    panel.render(grid, { row: 0, col: 0, width: WIDTH, height: 1 });
    // 修前红锚：render 尾夹取把 cursor 置 -1（非 null）——cursorActive 仍 true，
    // enter 路由读 selectedId 取 entries[-1].id 抛 TypeError 经 crash 编舞杀进程
    expect(panel.cursorActive).toBe(false);
    expect(panel.selectedId).toBeNull();
    expect(readRow(grid, 0)).toContain('+ 2 更多'); // 零可见行帧只剩溢出指路（诚实边界）
  });

  it('setTheme 重建在选行选中形（换装随动——自定义板 selectionBg 覆写）', () => {
    const panel = makePanel();
    panel.update([job('job-1')]);
    panel.moveCursor(1);
    // 自定义板显式带 selectionBg（R29/spec-12：自定义主题板可覆盖）——换装后在选行 bg 随迁
    const custom = resolveTheme(
      { dark: true, colors: { ...DARK_PALETTE.colors, selectionBg: { r: 80, g: 40, b: 120 } } },
      'truecolor',
    );
    panel.setTheme(custom);
    const grid = renderPanel(panel);
    expect(grid.getCell(0, 0)?.style?.bg).toBe('#502878');
    expect(grid.getCell(0, 0)?.style?.inverse).toBeUndefined();
  });
});

describe('JobPanel 重试计数段（TUI 视觉重设计批 V-1——07 §4.1 V-0 注①聚合律）', () => {
  it('retry>0 行形 `◆ 名 · 时长 · 重试 ×N`；零重试无段（缺席形不显 ×0）', () => {
    const panel = makePanel();
    panel.update([job('job-1', { retry: 2 })]);
    expect(readRow(renderPanel(panel), 0)).toBe('◆ 任务 job-1 · 1m 05s · 重试 ×2');
    // 零重试回落既有行形（无段不显「重试 ×0」）
    panel.update([job('job-1')]);
    expect(readRow(renderPanel(panel), 0)).toBe('◆ 任务 job-1 · 1m 05s');
  });
});

/* ---------------- 窄窗宽度收口（panel 固定区族单源——ellipsize） ---------------- */

describe('JobPanel 溢出行窄窗收口', () => {
  it('溢出行窄窗 … 收口（修前硬截断无省略号）', () => {
    const panel = makePanel();
    panel.update(Array.from({ length: 7 }, (_, i) => job(`job-${i + 1}`)));
    const width = 12;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    // '+ 2 更多 · /jobs 查看' 22 列 → 12 列帽：11 列整字 + '…'（修前红锚：'+ 2 更多 · /j' 硬切无 …）
    expect(readRow(grid, 5, width)).toBe('+ 2 更多 · …');
  });
});

/* ---------------- goal 持续段（件 G——挖掘 45 轮：◇ 运行相 / ⏸ 暂停相） ---------------- */

describe('JobPanel goal 持续段（件 G）', () => {
  /** goal 行夹具（镜像 job 夹具形——phase 与预算两字段按例换档） */
  function goalRow(overrides: Partial<GoalPanelRow> = {}): GoalPanelRow {
    return { id: 'g-1', objective: '修 README', phase: 'running', budgetUsed: 3, budgetCap: 10, ...overrides };
  }

  it('运行相行形 `◇ 目标 {名} · 预算 {used}/{cap}`；jobs 段完整在前（活活动先、持续背景后）', () => {
    const panel = makePanel();
    panel.update([job('job-1')]);
    panel.updateGoals([goalRow()]);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('◆ 任务 job-1 · 1m 05s');
    expect(readRow(grid, 1)).toBe('◇ 目标 修 README · 预算 3/10');
  });

  it('暂停相两档——⏸ 记号 + 尾词分档（预算暂停 / 停滞暂停）；运行相无尾词（无段不显律）', () => {
    const panel = makePanel();
    panel.updateGoals([
      goalRow({ id: 'g-1', phase: 'budget-paused' }),
      goalRow({ id: 'g-2', objective: '写周报', phase: 'stalled', budgetUsed: 5, budgetCap: 8 }),
    ]);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('⏸ 目标 修 README · 预算 3/10 · 预算暂停');
    expect(readRow(grid, 1)).toBe('⏸ 目标 写周报 · 预算 5/8 · 停滞暂停');
  });

  it('无帽形——预算段缺席（budgetCap null 无段不显，不显「预算 3/null」假段）', () => {
    const panel = makePanel();
    panel.updateGoals([goalRow({ budgetCap: null })]);
    expect(readRow(renderPanel(panel), 0)).toBe('◇ 目标 修 README');
  });

  it('段帽 2 行 + 溢出行「+ N 目标 · /goal 查看」（dim——jobs 溢出行同款）', () => {
    const panel = makePanel();
    panel.updateGoals([
      goalRow({ id: 'g-1' }),
      goalRow({ id: 'g-2', objective: '写周报' }),
      goalRow({ id: 'g-3', objective: '跑测试' }),
    ]);
    expect(panel.measure(WIDTH)).toBe(3); // 段帽 2 + 溢出行
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toContain('修 README'); // 帽内两行在场
    expect(readRow(grid, 1)).toContain('写周报');
    expect(readRow(grid, 2)).toBe('+ 1 目标 · /goal 查看');
    expect(grid.getCell(2, 0)?.style?.dim).toBe(true);
  });

  it('goal 行不入光标域——夹取止于 job 末行、goal 行恒无 › 记（呈现投影非可操作实体）', () => {
    const panel = makePanel();
    panel.update([job('job-1'), job('job-2')]);
    panel.updateGoals([goalRow({ id: 'g-1' })]);
    panel.moveCursor(1); // 首按激活置 0
    panel.moveCursor(99); // 大 delta——夹到 job-2（goal 行在 jobs 段之外不可选）
    expect(panel.selectedId).toBe('job-2');
    const grid = renderPanel(panel);
    expect(readRow(grid, 1)).toContain('›'); // 在选记落在 job-2
    expect(readRow(grid, 2)).toBe('◇ 目标 修 README · 预算 3/10'); // goal 行零光标记
  });

  it('updateGoals 空数组清段——measure 回落 job 段原值（帧间可逆）', () => {
    const panel = makePanel();
    panel.update([job('job-1')]);
    panel.updateGoals([goalRow()]);
    expect(panel.measure(WIDTH)).toBe(2);
    panel.updateGoals([]);
    expect(panel.measure(WIDTH)).toBe(1);
    expect(readRow(renderPanel(panel), 0)).toBe('◆ 任务 job-1 · 1m 05s');
  });

  it('jobs 空而 goals 在场——早退闸松改后 goal 段仍渲染（修前红：entries 空整帧吞、量高不含 goal 段）', () => {
    const panel = makePanel();
    panel.updateGoals([goalRow()]); // 无 job 条目、仅 goal 段
    expect(panel.measure(WIDTH)).toBe(1);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('◇ 目标 修 README · 预算 3/10');
  });
});
