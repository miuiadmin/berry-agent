/**
 * /sessions 会话切换器测试（批 10k R7）：光标模型（移动夹取/翻页/home-end/
 * 视口跟随 clamp）+ 选定序（先收副屏再 onSelect）+ 空表如实 + 行呈现
 * （光标/活跃位/无题/截断/右段时间短 id）+ 副屏键面三件套 + 删除键与
 * 确认位（05 §2.5 会话删除编排定形注①——'d' 破坏性动作必有确认）。
 */
import { describe, expect, it, vi } from 'vitest';
import type { KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import type {
  UiSessionArchiveResult,
  UiSessionDeleteResult,
  UiSessionListQuery,
  UiSessionPreviewLine,
  UiSessionSummary,
} from '../../../contracts/index.js';
import { SessionPicker, fitFooterLine } from './session-picker.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import { formatRelativeStamp } from './session-picker.js';
import { DEFAULT_THEME } from '../theme/index.js';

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

/** 本地时确定时间戳（formatStamp 本地时呈现——构造用本地分量保跨机确定） */
const stamp = (h: number, m: number): number => new Date(2026, 8, 15, h, m).getTime();

/** 会话行夹具 */
const row = (over: Partial<UiSessionSummary> & { id: string }): UiSessionSummary => ({
  title: '标题',
  updatedAt: stamp(10, 30),
  active: false,
  ...over,
});

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, rowNumber: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(rowNumber, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 装配便捷（全回调 vi 记录；extra = Options 可选位覆写——截断披露/删除注入/开史注入/光标复原/分页注入/归档注入/相对钟腿用） */
function makePicker(
  sessions: readonly UiSessionSummary[],
  extra: {
    totalCount?: number;
    onDelete?: (sessionId: string) => Promise<UiSessionDeleteResult>;
    onPreview?: (sessionId: string) => Promise<readonly UiSessionPreviewLine[]>;
    onOpenHistory?: (sessionId: string, cursorAt: number) => void;
    initialCursor?: number;
    onLoadMore?: (cursor: string) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
    }>;
    moreCursor?: string | null;
    onArchive?: (sessionId: string, archive: boolean) => Promise<UiSessionArchiveResult>;
    onSwitchView?: (view: 'active' | 'archived') => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>;
    requestRepaint?: () => void;
    nowMs?: number;
    /** 删除确认预置目标位（R11 /delete 薄壳——/sessions 路恒缺席） */
    confirmTargetId?: string;
    /** 整表重载闭包（R34 工具栏——在场 Filter / Status / Sort / 来源四控件齐现） */
    onReload?: (query: UiSessionListQuery) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>;
    /** Repo 档可用性（R185——true 时 Filter 渲染「仓库」值且环行经 Repo） */
    repoFilterAvailable?: boolean;
    /** 控件初值（R185——与首拉实际查询对齐） */
    initialQuery?: Pick<UiSessionListQuery, 'scope' | 'originScope'>;
    /** 标题行动作题（R34——随入口语境） */
    title?: string;
    /** 加载位转轮三注入（R21）：活钟 / 动效门 / 帧请求柄 */
    now?: () => number;
    animationsEnabled?: boolean;
    scheduleFrame?: (delayMs: number) => void;
    density?: 'normal' | 'dense';
    filterWorkspaceRoot?: string;
    onDensityChange?: (density: 'normal' | 'dense') => boolean | Promise<boolean>;
    homeDir?: string;
  } = {},
) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const picker = new SessionPicker({ sessions, onSelect, onExit, onInterrupt, ...extra });
  return { picker, onSelect, onExit, onInterrupt };
}

describe('SessionPicker 光标与选择模型', () => {
  const sessions = [row({ id: 'aaa111111111' }), row({ id: 'bbb222222222', active: true })];

  it('enter 选定：先收副屏再 onSelect（序断言）+ 终局吞', () => {
    const calls: string[] = [];
    const picker = new SessionPicker({
      sessions,
      onSelect: (id) => calls.push(`select:${id}`),
      onExit: () => calls.push('exit'),
    });
    expect(picker.handleEvent(k('enter'))).toBe(true);
    expect(calls).toEqual(['exit', 'select:aaa111111111']); // 首行默认光标
  });

  it('↓↑ 移动 + 单步环绕（挖掘 35 轮 B6——修前红：越界夹取不循环旧形）；enter 取光标行', () => {
    const { picker, onSelect } = makePicker(sessions);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 尾行再 ↓——单步环绕回首行
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('aaa111111111');
    picker.handleEvent(k('up')); // 首行 ↑——单步环绕回尾行
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('bbb222222222');
  });

  it('home/end/pagedown 快捷移动', () => {
    const many = Array.from({ length: 12 }, (_, i) => row({ id: `id-${i}-00000000` }));
    const { picker, onSelect } = makePicker(many, { density: 'dense' });
    picker.handleEvent(k('end'));
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('id-11-00000000');
    picker.handleEvent(k('home'));
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('id-0-00000000');
    // 翻选幅 = 视口实际容纳会话条目数（render 回写 lastVisibleCount 后生效）——高 16 列表区 6 行，
    // 12 条有下溢出边行占 1 行 → 首屏实际可见 5 条（0..4），PgDn 精确步进 5 落到索引 5（不跳过第 5 条）
    const grid = new CellGrid(60, 16);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 16 });
    picker.handleEvent(k('home'));
    picker.handleEvent(k('pagedown'));
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('id-5-00000000'); // 0 + 5 实际可见条目幅
  });

  it('首渲染前击键的过深视口在 render 回写真实窗高后回拉（maxOffset 上界）', () => {
    // 修前红实证位：同 theme-picker 家族缺陷——面板打开后、首渲染前发 end，
    // viewportHeight 还是构造初值 1，offset 被夹到 cursor 3；首渲染回写真实
    // 窗高 2 后应回拉到「尾行恰贴窗底」位（maxOffset = 4-2 = 2）。修前无上界
    // 分支：cursor=3 仍在 [3, 3+2) 窗内，offset=3 原样保持——首行尾条目、
    // 第二行空窗。
    const four = Array.from({ length: 4 }, (_, i) => row({ id: `id-${i}-00000000`, title: `回拉${i}` }));
    const { picker } = makePicker(four, { density: 'dense' });
    picker.handleEvent(k('end')); // 首渲染前击键（陈窗高夹深位）
    const grid = new CellGrid(60, 4); // 极矮终端（< 7）：标题 + 2 行视口 + 单行键面
    picker.render(grid, { row: 0, col: 0, width: 60, height: 4 });
    expect(readRow(grid, 1, 60)).toContain('回拉2'); // 回拉后首行（offset=2——倒数第二）
    expect(readRow(grid, 2, 60)).toContain('回拉3'); // 尾条目恰贴窗底
  });

  it('Esc 取消退出（不 onSelect）+ 闭锁单次；裸 q 非退出键（R10/R183——归搜索输入）', () => {
    const { picker, onSelect, onExit } = makePicker(sessions);
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁
    picker.handleEvent({ kind: 'text', text: 'q' });
    expect(onExit).toHaveBeenCalledTimes(1); // q 非退出键（B5）
  });

  it('空表：标题行 + 列表区如实「暂无会话」+ 移动族跳过（不炸）+ enter 不选', () => {
    const { picker, onSelect } = makePicker([]);
    const grid = new CellGrid(40, 20);
    picker.render(grid, { row: 0, col: 0, width: 40, height: 20 });
    expect(readRow(grid, 0, 40)).toBe('切换会话'); // R34 标题行（粗体动作题）
    expect(readRow(grid, 6, 40)).toBe('（暂无会话——esc 返回，输入 /new 新建）'); // 列表首行（铬 7 + 空行 3）
    expect(readRow(grid, 17, 40)).toBe('esc 返回 · ctrl+c 返回'); // 键位行 1：无行可选不注 enter 段（不虚报）
    expect(picker.handleEvent(k('down'))).toBe(true); // 吞而不动
    picker.handleEvent(k('enter'));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('SessionPicker 行呈现', () => {
  /** 相对钟基准：fixture 时点 + 8d（≥7d 档——既有绝对断言零变，确定性明示） */
  const ABS_BASE = new Date(2026, 8, 23, 10, 30).getTime();

  it('光标标记 + 活跃位 + 标题 + 元数据行（R174 两行卡片翻档：日期/目录/分支入元数据行）', () => {
    const sessions = [
      row({ id: 'aaa111111111', title: '调 TUI', workspaceRoot: '/tmp/proj', branch: 'dev' }),
      row({ id: 'bbb222222222', title: '旧会话', active: true, updatedAt: stamp(9, 5) }),
    ];
    const { picker } = makePicker(sessions, {
      nowMs: ABS_BASE,
      initialQuery: { scope: 'all', originScope: 'interactive' },
    });
    const grid = new CellGrid(60, 20);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 20 });
    expect(readRow(grid, 0, 60)).toBe('切换会话');
    expect(readRow(grid, 6, 60)).toBe('›   调 TUI');
    expect(readRow(grid, 7, 60)).toContain('09-15 10:30');
    expect(readRow(grid, 7, 60)).toContain('⌁ /tmp/proj');
    expect(readRow(grid, 7, 60)).toContain('⎇ dev');
    expect(readRow(grid, 8, 60)).toBe('  ● 旧会话');
    expect(readRow(grid, 9, 60)).toContain('09-15 09:05');
    expect(readRow(grid, 16, 60)).toBe('─'.repeat(55) + ' 1/2');
    expect(readRow(grid, 17, 60)).toBe('enter 切换 · esc 返回 · ctrl+c 返回');
    expect(readRow(grid, 18, 60)).toContain('↑↓ 移动');
    expect(readRow(grid, 18, 60)).toContain('ctrl+e 展开');
    expect(readRow(grid, 18, 60)).toContain('ctrl+o 紧凑');
    expect(readRow(grid, 19, 60)).toBe('');
  });

  it('在选行填充形（R29/spec-14 翻档）：`› ` 保符 + 整行 bg 到右缘 + fg 可读色 + bold；右段次级段不 bold；16 档回退 inverse', () => {
    const sessions = [
      row({ id: 'aaa111111111', title: '调 TUI' }),
      row({ id: 'bbb222222222', title: '旧会话', active: true, updatedAt: stamp(9, 5) }),
    ];
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const mk = (theme: typeof tc): CellGrid => {
      const picker = new SessionPicker({
        sessions,
        onSelect: vi.fn(),
        onExit: vi.fn(),
        onInterrupt: vi.fn(),
        theme,
        nowMs: ABS_BASE,
      });
      const grid = new CellGrid(60, 6);
      picker.render(grid, { row: 0, col: 0, width: 60, height: 6 });
      return grid;
    };
    const grid = mk(tc);
    // R174 两行卡片：行 1 选中标题行（整行 bg + bold），行 2 选中元数据行（整行 bg + 次级段不 bold），行 3/4 未选卡片
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 60; c++) expect(grid.getCell(1, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, 4)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(1, 4)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 4)?.style?.inverse).toBeUndefined();
    expect(grid.getCell(2, 2)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(2, 2)?.style?.dim).toBeUndefined();
    expect(grid.getCell(2, 2)?.style?.bold).toBeUndefined();
    expect(grid.getCell(3, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(3, 0)?.style?.bg).toBeUndefined();
    expect(grid.getCell(4, 2)?.style?.dim).toBe(true);
    const grid16 = mk(resolveTheme(DARK_PALETTE, '16'));
    expect(grid16.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(1, 59)?.style?.inverse).toBe(true);
    expect(grid16.getCell(2, 2)?.style?.inverse).toBe(true);
    expect(grid16.getCell(2, 2)?.style?.bold).toBeUndefined();
  });

  it('来源位标注（R36 受控子代理会话只读——07 §4.1 L340 批注）：委派来源与 trigger 无头会话行右段加「子代理」dim 标；普通对话 / import / 缺席不标（修前红：行无来源标）', () => {
    const sessions = [
      row({ id: 'aaa111111111', title: '父会话', origin: 'conversation' }),
      row({ id: 'bbb222222222', title: '子会话', origin: 'delegation' }),
      row({ id: 'ccc333333333', title: 'issue（headless）', origin: 'trigger' }),
      row({ id: 'ddd444444444', title: '导入会话', origin: 'import' }),
      row({ id: 'eee555555555', title: '旧装配行' }),
    ];
    const { picker } = makePicker(sessions, { nowMs: ABS_BASE });
    const grid = new CellGrid(70, 24);
    picker.render(grid, { row: 0, col: 0, width: 70, height: 24 });
    // R174 两行卡片：5 条占行 6,8,10,12,14（标题行右段仅来源标）
    expect(readRow(grid, 6, 70)).not.toContain('子代理');
    expect(readRow(grid, 8, 70)).toMatch(/子会话\s+子代理$/);
    expect(readRow(grid, 10, 70)).toMatch(/issue（headless）\s+子代理$/);
    expect(readRow(grid, 12, 70)).not.toContain('子代理');
    expect(readRow(grid, 14, 70)).not.toContain('子代理');
    const tagCol = stringWidth(readRow(grid, 8, 70).slice(0, readRow(grid, 8, 70).indexOf('子代理')));
    expect(grid.getCell(8, tagCol)?.style?.dim).toBe(true);
  });

  it('分叉血缘行后缀（R187——07 §4.1 L220 批注「⟲ 分叉自 <父短id>」）：origin fork 且 parentId 在场的行左段标题后加 dim 后缀；delegation 带 parentId / 非分叉 / parentId 缺席不画（修前红：零后缀）', () => {
    const sessions = [
      row({ id: 'aaa111111111', title: '父会话', origin: 'conversation' }),
      row({ id: 'bbb222222222', title: '分叉会话', origin: 'fork', parentId: 'aaa111111111' }),
      row({ id: 'ccc333333333', title: '子会话', origin: 'delegation', parentId: 'aaa111111111' }),
      row({ id: 'ddd444444444', title: '无父分叉', origin: 'fork' }),
    ];
    const { picker } = makePicker(sessions, { nowMs: ABS_BASE });
    const grid = new CellGrid(70, 24);
    picker.render(grid, { row: 0, col: 0, width: 70, height: 24 });
    const forkRow = readRow(grid, 8, 70);
    expect(forkRow).toMatch(/^\s*分叉会话 ⟲ 分叉自 aaa11111$/); // 左段后缀——紧随标题、短 id = 父 id 8 位前缀（行首 = 未选标记位）
    const suffixCol = stringWidth(forkRow.slice(0, forkRow.indexOf('⟲')));
    expect(grid.getCell(8, suffixCol)?.style?.dim).toBe(true); // dim
    expect(readRow(grid, 10, 70)).not.toContain('分叉自'); // delegation 带 parentId 不画（只认 fork）
    expect(readRow(grid, 12, 70)).not.toContain('分叉自'); // fork 无 parentId 不画
  });

  it('来源标在选行 = 次级段样式（同底去 dim 不 bold）', () => {
    const sessions = [row({ id: 'bbb222222222', title: '子会话', origin: 'delegation' })];
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const picker = new SessionPicker({ sessions, onSelect: vi.fn(), onExit: vi.fn(), theme: tc, nowMs: ABS_BASE });
    const grid = new CellGrid(70, 4);
    picker.render(grid, { row: 0, col: 0, width: 70, height: 4 });
    const text = readRow(grid, 1, 70);
    const col = stringWidth(text.slice(0, text.indexOf('子代理')));
    expect(col).toBeGreaterThan(0);
    expect(grid.getCell(1, col)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, col)?.style?.dim).toBeUndefined();
    expect(grid.getCell(1, col)?.style?.bold).toBeUndefined();
  });

  it('时间列相对时分档 + ≥7d 回退绝对（挖掘 35 轮 B10——分档边界锁）', () => {
    // 边界两侧各锁一档：59s→秒档 / 60s→分钟档 / 59m→分钟档 / 60m→小时档 /
    // 23h→小时档 / 24h→天档 / 6d→天档 / 7d→回退绝对（保日期信息量）
    const base = new Date(2026, 9, 14, 12, 0).getTime();
    const S = 1_000;
    const M = 60 * S;
    const H = 60 * M;
    const D = 24 * H;
    const at = (offset: number) => base - offset;
    const cases: ReadonlyArray<[number, string]> = [
      [0, '0 秒前'],
      [59 * S, '59 秒前'],
      [60 * S, '1 分钟前'],
      [59 * M, '59 分钟前'],
      [60 * M, '1 小时前'],
      [23 * H, '23 小时前'],
      [24 * H, '1 天前'],
      [6 * D, '6 天前'],
      [7 * D, '10-07 12:00'],
      [29 * D, '09-15 12:00'],
    ];
    for (const [offset, expectText] of cases) {
      expect(formatRelativeStamp(at(offset), base)).toBe(expectText);
    }
  });

  it('相对时渲染消费 + 基准构造期定格（重渲染不随真实时钟漂——呈现位确定性）', () => {
    const base = new Date(2026, 9, 14, 12, 0).getTime();
    const sessions = [row({ id: 'aaa111111111', title: '刚聊的', updatedAt: base - 5 * 60_000 })];
    const { picker } = makePicker(sessions, { nowMs: base });
    const grid = new CellGrid(60, 5);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 5 });
    expect(readRow(grid, 2, 60)).toContain('5 分钟前'); // R174：相对时落元数据行（行 2）
    const grid2 = new CellGrid(60, 5);
    picker.render(grid2, { row: 0, col: 0, width: 60, height: 5 });
    expect(readRow(grid2, 2, 60)).toBe(readRow(grid, 2, 60));
  });

  it('工作区目录段（R174 翻档：取代 basename 短名——全路径 home 相对形 + 缺席斜体 no cwd）', () => {
    const base = new Date(2026, 9, 14, 12, 0).getTime();
    const sessions = [
      row({
        id: 'aaa111111111',
        title: '调 TUI',
        workspaceRoot: '/Users/x/code/berry-agent',
        updatedAt: base - 5 * 60_000,
      }),
      row({ id: 'bbb222222222', title: '别仓', workspaceRoot: undefined, updatedAt: base - 5 * 60_000 }),
    ];
    const { picker } = makePicker(sessions, { nowMs: base, homeDir: '/Users/x' });
    const grid = new CellGrid(72, 6);
    picker.render(grid, { row: 0, col: 0, width: 72, height: 6 });
    expect(readRow(grid, 2, 72)).toContain('5 分钟前');
    expect(readRow(grid, 2, 72)).toContain('⌁ ~/code/berry-agent');
    const secondMeta = readRow(grid, 4, 72);
    expect(secondMeta).toContain('5 分钟前');
    expect(secondMeta).toContain('no cwd');
    expect(secondMeta).not.toContain('undefined');
  });

  it('截断披露：totalCount 超清单长 → 头行 N/M 注记（B2——100 窗静默截断不可见）', () => {
    // 修前红：totalCount 位缺席——超窗用户看不到「清单不是全量」这一事实
    const { picker } = makePicker(
      [row({ id: 'aaa111111111', title: '窗内会话一' }), row({ id: 'bbb222222222', title: '窗内会话二' })],
      { totalCount: 5 },
    );
    const grid = new CellGrid(60, 6);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 6 });
    expect(readRow(grid, 0, 60)).toBe('切换会话 · 2/5 会话（仅显示最近）'); // R34：披露尾段随标题行
  });

  it('截断披露不误报：totalCount 不超清单长 → 头行原形（无注记）', () => {
    const { picker } = makePicker([row({ id: 'aaa111111111' })], { totalCount: 1 });
    const grid = new CellGrid(60, 4);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 4 });
    expect(readRow(grid, 0, 60)).toBe('切换会话'); // 全量已呈现——无尾段（codex 标题行原形）
  });

  it('标题缺席（undefined/空串）如实「（无题）」', () => {
    const { picker } = makePicker([row({ id: 'ccc333333333', title: undefined })]);
    const grid = new CellGrid(60, 4);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 4 });
    expect(readRow(grid, 1, 60)).toContain('（无题）');
  });

  it('超宽左段整字截断不撕宽字符 + 右段来源/损坏标按预算 … 收口右对齐', () => {
    const longTitle = '很长'.repeat(20);
    const { picker } = makePicker(
      [row({ id: 'ddd444444444', title: longTitle, origin: 'delegation', corrupted: true })],
      { nowMs: ABS_BASE },
    );
    const grid = new CellGrid(40, 4);
    picker.render(grid, { row: 0, col: 0, width: 40, height: 4 });
    const line = readRow(grid, 1, 40);
    expect(line.startsWith('›')).toBe(true);
    expect(line).toContain('子代理');
    expect(stringWidth(line)).toBeLessThanOrEqual(40);
  });

  it('窄窗右段预算律：极窄宽下右段按预算 … 收口右对齐、不负起列劈毁光标与标题', () => {
    const { picker } = makePicker(
      [row({ id: 'aaa111111111', title: '调 TUI', origin: 'delegation', corrupted: true })],
      { nowMs: ABS_BASE },
    );
    const width = 14;
    const grid = new CellGrid(width, 4);
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    const line = readRow(grid, 1, width);
    expect(line.startsWith('›')).toBe(true);
    expect(line).toContain('调');
    expect(stringWidth(line)).toBeLessThanOrEqual(width);
  });

  it('窄窗非条目行 … 收口（wf_3c8b00b8 组δ X-5）：头行/空态行/底行 raw writeText 硬截断封堵（修前红）', () => {
    // 修前：头行/空态行/底行是 raw buffer.writeText 直写——窄窗超宽时
    // CellGrid 越界静默吸收，行尾硬截断无省略提示（条目行走 fitRowSegments
    // 有 …，非条目行是漏网面）；修后统一 fitLine … 收口
    const { picker } = makePicker([row({ id: 'sess-abcdef1234567890', title: '题' })], { totalCount: 250 });
    const width = 14; // 标题行「切换会话 · 1/250 会话（仅显示最近）」远超
    const grid = new CellGrid(width, 4);
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    const head = readRow(grid, 0, width);
    expect(head.startsWith('切')).toBe(true); // 行首锚存活
    expect(head.endsWith('…')).toBe(true); // 修前红位：硬截断行尾无 …
    expect(stringWidth(head)).toBeLessThanOrEqual(width); // 收口不越窗
    // 键位行（R34 三档降宽）：窄窗按优先级逐段丢弃——enter（priority 0）恒保，
    // esc / ctrl+c 段让位（非 … 截断——codex fit_footer_hints 同构）
    expect(readRow(grid, 3, width)).toBe('enter 切换');
    // 空态行：空清单第二行「（暂无会话——esc 返回，输入 /new 新建）」超宽同收口
    const { picker: empty } = makePicker([]);
    const g2 = new CellGrid(width, 4);
    empty.render(g2, { row: 0, col: 0, width, height: 4 });
    expect(readRow(g2, 1, width).endsWith('…')).toBe(true);
  });

  it('视口跟随：光标移出窗下沿 → 窗口下移（光标恒可见——39 池 P4 件溢出边行随动）', () => {
    const many = Array.from({ length: 10 }, (_, i) => row({ id: `id-${i}-00000000`, title: `行${i}` }));
    const { picker, onSelect } = makePicker(many, { density: 'dense' });
    // 逐渲染新格（边行短于条目行——复用格留旧尾段，theme-picker paint 同形）
    const paint = (): CellGrid => {
      const grid = new CellGrid(40, 5); // 视口 3 行
      picker.render(grid, { row: 0, col: 0, width: 40, height: 5 });
      return grid;
    };
    const first = paint();
    expect(readRow(first, 1, 40)).toContain('行0'); // offset 0
    expect(readRow(first, 3, 40)).toBe('↓ 8 更多'); // 锚顶：下边行（10-2 实占）
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 光标 3 → 收窄窗单行 [3,3]
    const mid = paint();
    expect(readRow(mid, 1, 40)).toBe('↑ 3 更多'); // 行0 出窗——上边行计数
    expect(readRow(mid, 1, 40)).not.toContain('行0');
    expect(readRow(mid, 2, 40)).toContain('›'); // 光标行在收窄窗内（指示不遮在选行）
    expect(readRow(mid, 2, 40)).toContain('行3');
    expect(readRow(mid, 3, 40)).toBe('↓ 6 更多'); // 10-4 实占
    picker.handleEvent(k('up'));
    picker.handleEvent(k('up'));
    picker.handleEvent(k('up')); // 光标 0 → 窗回锚顶 [0,1]
    const back = paint();
    expect(readRow(back, 1, 40)).toContain('行0');
    void onSelect;
  });
});

describe('SessionPicker 副屏键面三件套', () => {
  it('Ctrl+C = 退出选择器回原会话、不打断在飞 run（R26 选择器族——codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且不退屏）', () => {
    const { picker, onInterrupt, onExit } = makePicker([row({ id: 'a' })]);
    expect(picker.handleEvent(k('c', { ctrl: true }))).toBe(true); // 终局吞
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+C 恒退出：搜索态 / 确认视图亦直接收屏（codex「ctrl+c 恒 Exit」——不逐层清搜索、不取消确认再退）', () => {
    // 搜索态：ctrl+c 不清 query 逐步退——直接退出（R10 裸字符即搜索——'/' 归 query）
    const a = makePicker([row({ id: 'a', title: '甲' }), row({ id: 'b', title: '乙' })]);
    a.picker.handleEvent(k('/'));
    a.picker.handleEvent(k('c', { ctrl: true }));
    expect(a.onExit).toHaveBeenCalledTimes(1);
    expect(a.onInterrupt).not.toHaveBeenCalled();
    // 确认视图：ctrl+c 直接退出（不留在确认视图）——ctrl+x 进确认（R10 删除键迁 ctrl 系）
    const b = makePicker([row({ id: 'a' })], { onDelete: async () => ({ status: 'deleted' as const }) });
    b.picker.handleEvent(k('x', { ctrl: true }));
    b.picker.handleEvent(k('c', { ctrl: true }));
    expect(b.onExit).toHaveBeenCalledTimes(1);
    expect(b.onInterrupt).not.toHaveBeenCalled();
  });

  it('页脚提示段含「ctrl+c 返回」（R26——键面如实；R34 起落页脚键位行 1）', () => {
    const { picker } = makePicker([row({ id: 'a', title: '行' })]);
    const grid = new CellGrid(80, 8);
    picker.render(grid, { row: 0, col: 0, width: 80, height: 8 });
    // 高 8 = 铬 7 + 列表 1：分隔线行 4、键位行 1 = 行 5
    expect(readRow(grid, 5, 80)).toContain('ctrl+c 返回');
  });

  it('Ctrl+D 先收副屏再退出柄（序断言）', () => {
    const calls: string[] = [];
    const picker = new SessionPicker({
      sessions: [row({ id: 'a' })],
      onSelect: () => calls.push('select'),
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    picker.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual(['exit', 'quit']);
  });

  it('未消费键终局吞（模态独占）', () => {
    const { picker } = makePicker([row({ id: 'a' })]);
    expect(picker.handleEvent(k('x'))).toBe(true);
    expect(picker.handleEvent({ kind: 'text', text: 'z' })).toBe(true);
  });
});

describe('SessionPicker 滚轮消费', () => {
  it('滚轮 = 光标 ±3 行（经既有夹取与视口跟随——↑↓ 同路；修前红：wheel 零动作）', () => {
    const many = Array.from({ length: 12 }, (_, i) => row({ id: `id-${i}-00000000`, title: `行${i}` }));
    const { picker } = makePicker(many);
    // 逐渲染新格（边行短于条目行——复用格留旧尾段）
    const paint = (): CellGrid => {
      const grid = new CellGrid(40, 5); // 视口 3 行
      picker.render(grid, { row: 0, col: 0, width: 40, height: 5 });
      return grid;
    };
    expect(readRow(paint(), 1, 40)).toContain('行0'); // offset 0
    picker.handleEvent(wheel('wheel-down')); // 光标 0 → 3（夹取同 ↓×3）
    const mid = paint();
    expect(readRow(mid, 1, 40)).toBe('↑ 3 更多'); // 视口跟随 offset 3——修前零动作红锚（边行计数形）
    expect(readRow(mid, 1, 40)).not.toContain('行0');
    expect(readRow(mid, 2, 40)).toContain('›'); // 光标行（行3）在收窄窗内
    expect(readRow(mid, 2, 40)).toContain('行3');
    expect(readRow(mid, 3, 40)).toBe('↓ 8 更多'); // 12-4 实占
    picker.handleEvent(wheel('wheel-up')); // 光标 3 → 0
    expect(readRow(paint(), 1, 40)).toContain('行0'); // 回锚顶
    picker.handleEvent(wheel('wheel-up')); // 越界夹取——停首行不循环
    expect(readRow(paint(), 1, 40)).toContain('行0');
  });

  it('空表滚轮零动作吞（不炸不动作）', () => {
    const { picker, onSelect, onExit } = makePicker([]);
    expect(picker.handleEvent(wheel('wheel-down'))).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });
});

/* ---------------- 删除键与确认位（05 §2.5 会话删除编排定形注①） ---------------- */

describe('SessionPicker 删除键与确认位（05 §2.5 定形注①——破坏性动作必有确认）', () => {
  const sessions = [
    row({ id: 'aaa111111111', title: '甲' }),
    row({ id: 'bbb222222222', title: '乙' }),
    row({ id: 'ccc333333333', title: '丙' }),
  ];

  /** 手控删除回执 rig（deferred——busy/missing/deleted 各态由测试注入落位） */
  function deferredDelete() {
    let settle!: (result: UiSessionDeleteResult) => void;
    const calls: string[] = [];
    const promise = new Promise<UiSessionDeleteResult>((resolve) => {
      settle = resolve;
    });
    return {
      calls,
      onDelete: (sessionId: string) => {
        calls.push(sessionId);
        return promise;
      },
      settle,
    };
  }

  /** 全屏读（确认视图多行断言便捷） */
  function paintAll(picker: SessionPicker, width: number, height: number): string {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const lines: string[] = [];
    for (let r = 0; r < height; r++) {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  }

  it('ctrl+x 进确认视图（R10 删除键迁 ctrl 系）：明示将删除对象与「不可恢复」（含审批记录在内的全部会话史）', () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    expect(picker.handleEvent(k('x', { ctrl: true }))).toBe(true);
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('将删除'); // 删除对象明示（标题 + 短 id）
    expect(text).toContain('甲');
    expect(text).toContain('aaa11111');
    expect(text).toContain('不可恢复'); // 确认文案规范明文（含审批记录在内的全部会话史）
    expect(rig.calls).toEqual([]); // 确认位先行——未确认零回调
  });

  it("R10 翻档：裸字符 'd'（key/text 两轨）归搜索 query 不再进确认——删除键迁 ctrl+x（always-searchable）", () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    picker.handleEvent({ kind: 'text', text: 'd' });
    picker.handleEvent(k('d'));
    expect(paintAll(picker, 70, 20)).not.toContain('不可恢复'); // 不进确认视图
    expect(paintAll(picker, 70, 20)).toContain('搜索: dd'); // 两轨各归 query
    expect(rig.calls).toEqual([]);
  });

  it('矮终端行预算让位（挖掘 34 轮；修前红：height=2 键面行 row+height-1 后写覆写不可逆警示——破坏性确认失警示仍可 enter）', () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    picker.handleEvent(k('x', { ctrl: true }));
    // height=2：删除对象 + 不可逆警示恒在（规范明文案不让位），键面让位
    const two = paintAll(picker, 70, 2).split('\n');
    expect(two[0]).toContain('将删除');
    expect(two[1]).toContain('不可恢复'); // 修前红：此行为键面「enter 确认删除」
    expect(two[1]).not.toContain('enter 确认删除');
    // height=3：警示 + 不可逆 + 键面（状态行让位——键面在底与清单视图同构）
    const three = paintAll(picker, 70, 3).split('\n');
    expect(three[0]).toContain('将删除');
    expect(three[1]).toContain('不可恢复');
    expect(three[2]).toContain('enter 确认删除');
  });

  it('enter 确认 → onDelete 光标行 + deleted 就地滤行回清单（刷新重拉最小形）+ 异步落位请帧', async () => {
    const rig = deferredDelete();
    const repaint = vi.fn();
    const { picker, onSelect } = makePicker(sessions, { onDelete: rig.onDelete, requestRepaint: repaint });
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter'));
    expect(rig.calls).toEqual(['aaa111111111']); // 光标行（首行默认）
    rig.settle({ status: 'deleted' });
    await Promise.resolve(); // 异步落位微任务冲刷（.then 链）
    await Promise.resolve();
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('切换会话'); // 滤行后回 list 视图（R34 标题行）
    expect(text).toContain('乙'); // 次行上位
    expect(text).not.toContain('甲'); // 已删行不再现
    expect(repaint).toHaveBeenCalled(); // 异步落位请帧（面板不自驱重画）
    picker.handleEvent(k('enter')); // 回清单后选择面恢复
    expect(onSelect).toHaveBeenCalledWith('bbb222222222');
  });

  // —— confirmTargetId 预置位（2026-12-02 TUI 对标 Codex 批 R11 批注——/delete
  // 薄壳直达确认：复用本件确认视图，零第二套确认 UI）——
  it('confirmTargetId 预置：开屏即确认视图锚该会话（明示删除对象 = 预置会话非光标首行）；enter 确认删除预置会话（修前红：构造无预置位——开屏恒清单态）', async () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, {
      onDelete: rig.onDelete,
      confirmTargetId: 'ccc333333333', // 预置 = 第三行（非首行默认光标）
    });
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('将删除：丙'); // 确认视图直接开屏——删除对象明示 = 预置会话
    expect(text).toContain('ccc33333');
    expect(text).not.toContain('enter 切换'); // 非清单态（清单底行键面不在场）
    expect(text).toContain('不可恢复'); // 规范明文案照常在场（同一确认视图）
    picker.handleEvent(k('enter'));
    expect(rig.calls).toEqual(['ccc333333333']); // 确认即删预置会话
    rig.settle({ status: 'deleted' });
    await Promise.resolve();
    await Promise.resolve();
    const after = paintAll(picker, 70, 20);
    expect(after).toContain('切换会话'); // 删除后回清单（/sessions ctrl+x 键同路）
    expect(after).not.toContain('丙');
  });

  it('confirmTargetId 预置取消：esc/q 回清单态——光标落预置会话行（取消后可续浏览，零第二套 UI）', () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete, confirmTargetId: 'bbb222222222' });
    picker.handleEvent(k('escape'));
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('切换会话'); // 回清单
    expect(text).toContain('enter 切换');
    expect(rig.calls).toEqual([]); // 未确认零回调
  });

  it('预置守卫：目标不在清单 / onDelete 缺席 → 回落清单态（不虚报确认视图）；/sessions 路恒缺席 = 清单态零变', () => {
    const rig = deferredDelete();
    const missing = makePicker(sessions, { onDelete: rig.onDelete, confirmTargetId: 'zzz999999999' });
    expect(paintAll(missing.picker, 70, 20)).toContain('切换会话'); // 目标不在清单 → 清单态
    const noDelete = makePicker(sessions, { confirmTargetId: 'aaa111111111' }); // onDelete 缺席
    expect(paintAll(noDelete.picker, 70, 20)).toContain('切换会话'); // 无回调不进确认（死端防御）
    const plain = makePicker(sessions, { onDelete: rig.onDelete }); // /sessions 路：无预置位
    expect(paintAll(plain.picker, 70, 20)).toContain('切换会话');
  });

  it('busy/missing 留确认视图：就地状态行明示因（notify 副屏期走停屏缓冲——面板须自带呈现）', async () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    picker.handleEvent(k('down')); // 光标 → 乙
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter'));
    rig.settle({ status: 'busy' });
    await Promise.resolve();
    await Promise.resolve();
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('不可恢复'); // 仍留确认视图（未删——可取消重试）
    expect(text).toContain('正在运行'); // busy 状态行（等待完成或先打断）
  });

  it('删除回调异常防御折状态行（不炸面板——.catch 折面）', async () => {
    const calls: string[] = [];
    const picker = new SessionPicker({
      sessions,
      onSelect: () => undefined,
      onExit: () => undefined,
      onDelete: (id) => {
        calls.push(id);
        return Promise.reject(new Error('库炸了'));
      },
    });
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['aaa111111111']);
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('删除失败'); // 错误状态行（折面呈现于确认视图）
  });

  it('取消（esc/q 两轨）零回调回清单', () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('escape')); // esc 取消
    expect(paintAll(picker, 70, 20)).toContain('切换会话');
    expect(rig.calls).toEqual([]);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent({ kind: 'text', text: 'q' }); // kitty text 轨 q 取消
    expect(paintAll(picker, 70, 20)).toContain('切换会话');
    expect(rig.calls).toEqual([]);
  });

  it('注入缺席 ctrl+x 无效（键行为随注入在场——缺席不虚报，选择面不受影响）', () => {
    const { picker, onSelect } = makePicker(sessions); // 无 onDelete
    expect(picker.handleEvent(k('x', { ctrl: true }))).toBe(true); // 吞而不动作
    expect(paintAll(picker, 70, 20)).toContain('切换会话'); // 清单视图原形
    picker.handleEvent({ kind: 'text', text: 'd' }); // text 轨 'd' 归 query（R10）——非确认
    expect(paintAll(picker, 70, 20)).toContain('搜索: d');
    expect(paintAll(picker, 70, 20)).not.toContain('不可恢复');
    picker.handleEvent(k('escape')); // 清 query 回全表
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('aaa111111111');
  });

  it('在飞守卫：删除回执未落位前 enter 不双发（防双击）', () => {
    const rig = deferredDelete();
    const { picker } = makePicker(sessions, { onDelete: rig.onDelete });
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter')); // 发起（回执悬置）
    picker.handleEvent(k('enter')); // 在飞——不双发
    expect(rig.calls).toEqual(['aaa111111111']);
  });

  it('页脚键位行在场加「ctrl+x 删除」段（R34 行 2；注入在场才注——缺席保持原形）', () => {
    const withDelete = makePicker(sessions, { onDelete: deferredDelete().onDelete });
    expect(paintAll(withDelete.picker, 70, 20)).toContain('ctrl+x 删除');
    const bare = makePicker(sessions);
    expect(paintAll(bare.picker, 70, 20)).not.toContain('删除');
  });

  it('删唯一行后清单如实空态（光标夹取不越界）', async () => {
    const rig = deferredDelete();
    const { picker } = makePicker([row({ id: 'only-000000000', title: '独' })], { onDelete: rig.onDelete });
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter'));
    rig.settle({ status: 'deleted' });
    await Promise.resolve();
    await Promise.resolve();
    expect(paintAll(picker, 70, 20)).toContain('（暂无会话'); // 空态如实（R34：列表区空态行）
    picker.handleEvent(k('enter')); // 空表 enter 不选不炸
  });

  it('删行后 totalCount 同步递减：头行原形不翻假截断注记（修前红——滤行不减 total 造「N/M」新谎）', async () => {
    // 修前红实证位（2026-10-07 会话删除编排批 MAJOR-1 同款裁量）：total ==
    // 清单长（全量在窗原形无注记）→ 删 1 行 → 滤行后 1 < 2，判据
    // 「totalCount > 清单长」翻真——头行凭空现「1/2 会话（仅显示最近）」假
    // 注记（物理删后全量真值已减 1——B2 披露判据造新谎）；修 = 就地滤行
    // 联动 total 递减（webui App 载体同裁量）
    const rig = deferredDelete();
    const { picker } = makePicker(
      [row({ id: 'aaa111111111', title: '甲' }), row({ id: 'bbb222222222', title: '乙' })],
      { totalCount: 2, onDelete: rig.onDelete },
    );
    picker.handleEvent(k('x', { ctrl: true }));
    picker.handleEvent(k('enter'));
    rig.settle({ status: 'deleted' });
    await Promise.resolve();
    await Promise.resolve();
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('切换会话'); // 递减后 1==1 原形（无披露尾段）
    expect(text).not.toContain('仅显示最近'); // 修前红位：假截断注记在场
  });
});

/* ---------------- 尾段预览（挖掘 35 轮 B5——tab 展开键 + 懒加载 + 占位三态） ---------------- */

describe('SessionPicker 尾段预览（挖掘 35 轮 B5——「（无题）」会话成片可辨）', () => {
  const sessions = [row({ id: 'aaa111111111', title: '甲' }), row({ id: 'bbb222222222', title: '乙' })];

  /** 手控预览回执 rig（deferred——ok/empty/error 由测试注入落位；调用账按 id） */
  function deferredPreview() {
    let settle!: (lines: readonly UiSessionPreviewLine[]) => void;
    const calls: string[] = [];
    const promise = new Promise<readonly UiSessionPreviewLine[]>((resolve) => {
      settle = resolve;
    });
    return {
      calls,
      onPreview: (sessionId: string) => {
        calls.push(sessionId);
        return promise;
      },
      settle,
    };
  }

  /** 全屏读（占位/条目行断言便捷——删除 describe paintAll 同形） */
  function paintAll(picker: SessionPicker, width: number, height: number): string {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const lines: string[] = [];
    for (let r = 0; r < height; r++) {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  }

  it('ctrl+e 展开（R10 展开 键迁 ctrl 系）：按键才拉非自动——展开即 loading 占位 + onPreview 首拉；再按收起', () => {
    const rig = deferredPreview();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview });
    const closed = paintAll(picker, 70, 20);
    expect(closed).not.toContain('加载中'); // 收起态零拉零画
    expect(rig.calls).toEqual([]);
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['aaa111111111']); // 展开即拉光标行
    expect(paintAll(picker, 70, 20)).toContain('加载中…'); // 占位诚实
    picker.handleEvent(k('e', { ctrl: true })); // 再 tab 收起
    expect(paintAll(picker, 70, 20)).not.toContain('加载中');
  });

  it('注入缺席 ctrl+e 无效零行为变（吞而不动作——删除键同律）', () => {
    const { picker, onSelect } = makePicker(sessions); // 无 onPreview
    expect(picker.handleEvent(k('e', { ctrl: true }))).toBe(true); // 吞而不动作
    const text = paintAll(picker, 70, 20);
    expect(text).not.toContain('加载中');
    expect(text).not.toContain('预览'); // 键位行缺席不注
    picker.handleEvent(k('enter')); // 选择面不受影响
    expect(onSelect).toHaveBeenCalledWith('aaa111111111');
  });

  it('回执落位：requestRepaint 请帧 + 行内展开详情块树形前缀与 user/assistant 预览行', async () => {
    const rig = deferredPreview();
    const repaint = vi.fn();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview, requestRepaint: repaint });
    picker.handleEvent(k('e', { ctrl: true }));
    rig.settle([
      { speaker: 'user', text: '第一问' },
      { speaker: 'assistant', text: '第一答' },
    ]);
    await Promise.resolve();
    await Promise.resolve();
    expect(repaint).toHaveBeenCalled();
    const text = paintAll(picker, 70, 24);
    expect(text).toContain('│ Session:');
    expect(text).toContain('› 第一问');
    expect(text).toContain('第一答');
    expect(text).toContain('└ ');
  });

  it('单行展开懒加载 + 缓存免重复拉（R174——再按 ctrl+e 展开另一行才拉、回访零二拉）', async () => {
    const rig = deferredPreview();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview });
    picker.handleEvent(k('e', { ctrl: true }));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['aaa111111111', 'bbb222222222']);
    picker.handleEvent(k('up'));
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['aaa111111111', 'bbb222222222']);
  });

  it('占位三态诚实：空组归 empty「（无转录）」/ 失败折面「预览加载失败：…」', async () => {
    // empty 态
    let settleRef!: (lines: readonly UiSessionPreviewLine[]) => void;
    const emptyPicker = makePicker(sessions, {
      onPreview: () =>
        new Promise((resolve) => {
          settleRef = resolve;
        }),
    });
    emptyPicker.picker.handleEvent(k('e', { ctrl: true }));
    settleRef([]);
    await Promise.resolve();
    await Promise.resolve();
    expect(paintAll(emptyPicker.picker, 70, 20)).toContain('（无转录）');
    // error 态
    const errorPicker = makePicker(sessions, {
      onPreview: () => Promise.reject(new Error('库锁')),
    });
    errorPicker.picker.handleEvent(k('e', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(paintAll(errorPicker.picker, 70, 20)).toContain('预览加载失败');
    expect(paintAll(errorPicker.picker, 70, 20)).toContain('库锁'); // foldErrorText 折面非裸 String
  });

  it('尾段 6 条帽：8 条回执只画尾 6（升序旧→新——最旧两条让位）', async () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({
      speaker: 'user' as const,
      text: `第${i + 1}条`,
    }));
    const { picker } = makePicker(sessions, { onPreview: () => Promise.resolve(eight) });
    picker.handleEvent(k('e', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    const text = paintAll(picker, 70, 28);
    expect(text).not.toContain('第1条');
    expect(text).not.toContain('第2条');
    expect(text).toContain('第3条');
    expect(text).toContain('第8条');
  });

  it('页脚键位行 ctrl+e 段（R174——收起「ctrl+e 展开」/ 展开「ctrl+e 收起」）', () => {
    const rig = deferredPreview();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview });
    expect(paintAll(picker, 70, 20)).toContain('ctrl+e 展开');
    picker.handleEvent(k('e', { ctrl: true }));
    expect(paintAll(picker, 70, 20)).toContain('ctrl+e 收起');
  });

  it('measure 一致：展开态量高随行内详情块增长（替换元数据行 1 → 5 详情 + 2 头部 + 预览行数）', async () => {
    const rig = deferredPreview();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview });
    const closed = picker.measure(70); // 铬 7 + 2 张两行卡片 = 11
    picker.handleEvent(k('e', { ctrl: true }));
    const loading = picker.measure(70); // 元数据 1 换 8 行 → +7
    rig.settle([
      { speaker: 'user', text: '问' },
      { speaker: 'assistant', text: '答' },
      { speaker: 'user', text: '再问' },
    ]);
    await Promise.resolve();
    await Promise.resolve();
    const ok = picker.measure(70);
    expect(loading).toBe(closed + 7);
    expect(ok).toBe(loading + 2);
  });
});

/* ---------------- always-searchable（R10——07 §4.1 L237 翻档：裸字符即搜索 + 独立搜索行 + 动作键迁 ctrl 系） ---------------- */

describe('SessionPicker always-searchable（R10——07 §4.1 L237 翻档注；codex resume_picker.rs:1665-1667「always searchable」）', () => {
  // 语料覆盖三过滤字段：title / ws basename / shortId + 无题占位行
  const sessions = [
    row({ id: 'sea111111111', title: '修复登录闪退', workspaceRoot: '/Users/x/code/berry-agent' }),
    row({ id: 'docs22222222', title: '写文档', workspaceRoot: '/Users/x/code/webapp' }),
    row({ id: 'zzz333333333', title: undefined, workspaceRoot: '' }),
  ];

  /** 全屏读（删除/预览 describe paintAll 同形） */
  function paintAll(picker: SessionPicker, width: number, height: number): string {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const lines: string[] = [];
    for (let r = 0; r < height; r++) {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  }

  /** 搜索行起行（R34 五段：高 ≥16 装饰空行满 3 → 行 4；高 15 → 3；其余 ≥7 → 2） */
  const searchRowAt = (height: number): number => (height >= 16 ? 4 : height === 15 ? 3 : 2);
  /** 读搜索行 */
  const searchLine = (picker: SessionPicker, height = 20): string =>
    paintAll(picker, 70, height).split('\n')[searchRowAt(height)] ?? '';

  /** 手控预览回执 rig（预览联动锁用——预览 describe deferredPreview 同形） */
  function deferredPreview() {
    let settle!: (lines: readonly UiSessionPreviewLine[]) => void;
    const calls: string[] = [];
    const promise = new Promise<readonly UiSessionPreviewLine[]>((resolve) => {
      settle = resolve;
    });
    return {
      calls,
      onPreview: (sessionId: string) => {
        calls.push(sessionId);
        return promise;
      },
      settle,
    };
  }

  it('① 空查询：搜索行占位「输入以搜索」dim；裸字符即归 query → 行换「搜索: 词」（修前红：旧键面需 / 显式进态、裸字符被 q/d/a/o/s 命令键占用）', () => {
    const { picker } = makePicker(sessions);
    expect(searchLine(picker)).toBe('输入以搜索');
    const grid = new CellGrid(70, 20);
    picker.render(grid, { row: 0, col: 0, width: 70, height: 20 });
    expect(grid.getCell(searchRowAt(20), 0)?.style?.dim).toBe(true); // 占位 dim
    picker.handleEvent(k('w')); // 裸字符（key 轨）——无需 '/' 起手
    expect(searchLine(picker)).toBe('搜索: w');
    picker.handleEvent(k('/')); // '/' 亦归 query（非进态键）
    expect(searchLine(picker)).toBe('搜索: w/');
  });

  it('② 三字段过滤各自命中 + 大小写不敏感 + basename 不搜全路径', () => {
    const { picker } = makePicker(sessions);
    // title 维
    picker.handleEvent({ kind: 'text', text: '闪退' });
    let text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: 闪退');
    expect(text).toContain('修复登录闪退');
    expect(text).not.toContain('写文档');
    // ws basename 维 + 大小写不敏感（query 大写 / 语料小写）——text 轨是
    // 追加语义：段间 esc 清 query 保位再打
    picker.handleEvent(k('escape'));
    picker.handleEvent({ kind: 'text', text: 'WEBAPP' });
    text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: WEBAPP');
    expect(text).toContain('写文档'); // basename 'webapp' 命中
    expect(text).not.toContain('修复登录闪退');
    // shortId 维（前八位）
    picker.handleEvent(k('escape'));
    picker.handleEvent({ kind: 'text', text: 'zzz33333' });
    text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: zzz33333');
    expect(text).toContain('（无题）'); // shortId 命中的无题行
    // 全路径不搜（basename 之外的字段不进判据）
    picker.handleEvent(k('escape'));
    picker.handleEvent({ kind: 'text', text: 'Users/x' });
    text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: Users/x'); // 路径前缀零命中——basename 维边界
    expect(text).toContain('无匹配会话');
  });

  it('③ 搜索态下 q/d 归输入不抢键面（text 轨 q / key 轨 d 进 query——不退出不进确认）；裸 q 非搜索态亦归 query（B5 R10/R183 勘正：裸 q 退出键退役）', () => {
    const { picker, onExit, onSelect } = makePicker(sessions);
    picker.handleEvent({ kind: 'text', text: 'q' }); // 空查询首字符 q = 搜索输入（修前：退出键）
    expect(onExit).not.toHaveBeenCalled();
    expect(searchLine(picker)).toBe('搜索: q');
    const other = makePicker(sessions, { onDelete: async () => ({ status: 'deleted' as const }) });
    other.picker.handleEvent(k('w')); // 先进搜索态
    other.picker.handleEvent({ kind: 'text', text: 'q' });
    other.picker.handleEvent(k('d')); // key 轨单字符同路
    const text = paintAll(other.picker, 70, 20);
    expect(text).toContain('搜索: wqd'); // 两键均入 query
    expect(other.onExit).not.toHaveBeenCalled(); // q 未退出
    expect(onSelect).not.toHaveBeenCalled();
    expect(text).not.toContain('不可恢复'); // d 未进删除确认
  });

  it('④ esc 先清 query 保位（by id 同行找回——全表 index 断言）+ 再 esc 退出', () => {
    const { picker, onSelect, onExit } = makePicker(sessions);
    picker.handleEvent(k('down')); // 全表 cursor 1（docs 行）
    picker.handleEvent({ kind: 'text', text: 'docs' }); // 过滤后 docs 行仍在光标位（id 相同）
    picker.handleEvent(k('escape')); // 清 query 保位（非退出）
    expect(onExit).not.toHaveBeenCalled();
    expect(searchLine(picker)).toBe('输入以搜索'); // 回空查询占位
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('docs22222222'); // 保位=全表 index 1（若错归 0 则选 sea）
    const other = makePicker(sessions);
    other.picker.handleEvent(k('escape')); // 空查询 esc = 退出
    expect(other.onExit).toHaveBeenCalledTimes(1);
  });

  it('⑤ backspace 删尾逐键 + 空 query 驻留（占位复现）+ 空态再 backspace 无动作不退出', () => {
    const { picker, onExit } = makePicker(sessions);
    picker.handleEvent({ kind: 'text', text: 'docs' });
    picker.handleEvent(k('backspace')); // 'doc'
    expect(searchLine(picker)).toBe('搜索: doc');
    picker.handleEvent(k('backspace'));
    picker.handleEvent(k('backspace'));
    picker.handleEvent(k('backspace')); // → ''
    expect(searchLine(picker)).toBe('输入以搜索'); // 空 query = 占位复现（全表）
    picker.handleEvent(k('backspace')); // 空态再删——无动作不退出
    expect(onExit).not.toHaveBeenCalled();
  });

  it('⑥ query 变更 cursor 归 0 + ctrl+e 展开过滤表光标行（行源 visible 单源）', () => {
    const rig = deferredPreview();
    const { picker, onSelect } = makePicker(sessions, { onPreview: rig.onPreview });
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['sea111111111']);
    picker.handleEvent({ kind: 'text', text: '写' });
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['sea111111111', 'docs22222222']);
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('docs22222222');
  });

  it('⑦ 空结果：「（无匹配会话）」行 + 导航/enter 零动作 + esc 仍可清搜索；键位行不注 enter 段', () => {
    const { picker, onSelect } = makePicker(sessions);
    picker.handleEvent({ kind: 'text', text: 'nomatch' });
    let text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: nomatch');
    expect(text).toContain('无匹配会话');
    expect(text).toContain('esc 清搜索'); // esc 段换「清搜索」
    expect(text).not.toContain('enter 切换'); // 无可选项——切换段退场
    expect(picker.handleEvent(k('down'))).toBe(true); // 吞而不炸
    picker.handleEvent(k('up'));
    picker.handleEvent(k('enter'));
    expect(onSelect).not.toHaveBeenCalled(); // 零匹配 enter 不选
    picker.handleEvent(k('escape'));
    expect(searchLine(picker)).toBe('输入以搜索'); // esc 清 query 回全表
  });

  it('⑧ enter 选定过滤表光标行（非全表行）', () => {
    const { picker, onSelect, onExit } = makePicker(sessions);
    picker.handleEvent({ kind: 'text', text: '写' }); // 过滤后唯一行 docs
    picker.handleEvent(k('enter'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('docs22222222');
  });

  it('⑨ ctrl+e 预览 toggle 仍效 + 导航键走过滤表', () => {
    const rig = deferredPreview();
    const { picker } = makePicker(sessions, { onPreview: rig.onPreview });
    picker.handleEvent({ kind: 'text', text: 'e' }); // 'e' 命中 sea（shortId 'sea11111'）+ docs（basename 'webapp'）
    let text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: e');
    picker.handleEvent(k('down')); // 过滤表 cursor 0→1（docs）
    picker.handleEvent(k('e', { ctrl: true })); // 展开拉过滤表光标行
    expect(rig.calls).toEqual(['docs22222222']); // 走过滤表非全表（全表 cursor 1 也是 docs——down 两次更证）
    picker.handleEvent(k('down'));
    picker.handleEvent(k('e', { ctrl: true }));
    expect(rig.calls).toEqual(['docs22222222', 'sea111111111']);
    text = paintAll(picker, 70, 22);
    expect(text).toContain('加载中…');
    picker.handleEvent(k('e', { ctrl: true }));
    expect(paintAll(picker, 70, 22)).not.toContain('加载中');
  });

  it('⑩ 双轨输入：key 轨单字符与 text 轨续接各达 query；粘贴（paste 事件）空白规整', () => {
    const { picker } = makePicker(sessions);
    picker.handleEvent(k('w')); // key 轨
    picker.handleEvent(k('e')); // key 轨
    picker.handleEvent({ kind: 'text', text: 'bapp' }); // text 轨续接
    expect(searchLine(picker)).toBe('搜索: webapp'); // 三段拼合
    const spaced = makePicker(sessions);
    spaced.picker.handleEvent({ kind: 'paste', text: '  写   文档\n' }); // 粘贴空白规整
    expect(searchLine(spaced.picker)).toBe('搜索: 写 文档');
  });

  it('⑪ 空表仍可打字（codex 空表可打字）：搜索行随打字换面、列表区仍「暂无会话」；空表裸 q 亦归搜索（不退出）', () => {
    const { picker } = makePicker([]);
    picker.handleEvent({ kind: 'text', text: 'x' });
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: x');
    expect(text).toContain('（暂无会话'); // 空表行不因零匹配叠「无匹配」
    const bare = makePicker([]);
    bare.picker.handleEvent({ kind: 'text', text: 'q' }); // 空查询 q = 搜索输入（B5）
    expect(bare.onExit).not.toHaveBeenCalled();
    expect(searchLine(bare.picker)).toBe('搜索: q');
  });

  // —— Wave 2 整分支冷读闸甲路清偿（B5 / M1 / M2 / M10——07 §4.1 L237 R10 勘正注）——
  it('B5 裸 q 归搜索（R10/R183）：空查询键入 q 写入搜索框并过滤出 query optimization、不关闭切换器；确认视图内 q 取消保留', () => {
    const qsessions = [
      row({ id: 'q111111111', title: 'query optimization' }),
      row({ id: 'b222222222', title: '其他会话' }),
    ];
    const { picker, onExit, onSelect } = makePicker(qsessions);
    picker.handleEvent(k('q')); // key 轨（修前红：空查询 q 即关层）
    expect(onExit).not.toHaveBeenCalled();
    expect(searchLine(picker)).toBe('搜索: q');
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('query optimization');
    expect(text).not.toContain('其他会话');
    expect(onSelect).not.toHaveBeenCalled();
    // 确认视图内 q 取消保留（ctrl+x 进确认 → q 回清单、不退出）
    const confirmRig = makePicker(qsessions, { onDelete: async () => ({ status: 'deleted' as const }) });
    confirmRig.picker.handleEvent(k('x', { ctrl: true }));
    expect(paintAll(confirmRig.picker, 70, 20)).toContain('不可恢复');
    confirmRig.picker.handleEvent(k('q'));
    expect(confirmRig.onExit).not.toHaveBeenCalled();
    expect(paintAll(confirmRig.picker, 70, 20).split('\n')[0]).toBe('切换会话');
  });

  it('M1 多词空格搜索：text 轨逐字键入 fix bug 不被 trim 吃掉空格——命中 fix bug in parser', () => {
    const { picker } = makePicker([row({ id: 'f111111111', title: 'fix bug in parser' })]);
    for (const ch of 'fix bug') picker.handleEvent({ kind: 'text', text: ch }); // 逐字到达（含空格）
    expect(searchLine(picker)).toBe('搜索: fix bug'); // 修前红：空格被 trim → 'fixbug'
    expect(paintAll(picker, 70, 20)).toContain('fix bug in parser');
  });

  it('M2 ime 提交与 paste 事件接入：ime committed 文本与粘贴文本均写入 query（预编辑不入；粘贴折叠换行与多空白并 trim）', () => {
    const { picker } = makePicker([row({ id: 'i111111111', title: '修复 parser' })]);
    picker.handleEvent({ kind: 'ime', text: '修', committed: false }); // 预编辑态不入 query
    expect(searchLine(picker)).toBe('输入以搜索');
    picker.handleEvent({ kind: 'ime', text: '修复', committed: true });
    expect(searchLine(picker)).toBe('搜索: 修复'); // 修前红：ime 事件被静默吞掉
    expect(paintAll(picker, 70, 20)).toContain('修复 parser'); // 命中
    // paste 事件：两端空白 trim、换行 / 多空白折叠单空格（追加语义接在既有 query 之后）
    picker.handleEvent({ kind: 'paste', text: '  \n' }); // 纯空白粘贴 = 空增量
    expect(searchLine(picker)).toBe('搜索: 修复');
    const other = makePicker([row({ id: 'p222222222', title: '写 文档' })]);
    other.picker.handleEvent({ kind: 'paste', text: '  写   文档\n' });
    expect(searchLine(other.picker)).toBe('搜索: 写 文档'); // 修前红：paste 事件被静默吞掉
  });

  it('M10 backspace 字素退格不劈 emoji 代理对', () => {
    const { picker } = makePicker([row({ id: 'e111111111', title: 'a😀' })]);
    picker.handleEvent({ kind: 'text', text: 'a😀' });
    picker.handleEvent(k('backspace'));
    expect(searchLine(picker)).toBe('搜索: a'); // 修前红：.slice(0,-1) 劈开代理对——残留孤立高代理
  });
});

/* ---------------- 开史键（挖掘 50 轮件 C——R10 起迁 ctrl+t：光标行完整史两段开合 + 光标复原） ---------------- */

describe('SessionPicker ' + "'o'" + ' 开史（挖掘 50 轮件 C；R10 键迁 ctrl+t）', () => {
  const sessions = [row({ id: 'aaa111111111' }), row({ id: 'bbb222222222', active: true })];

  /** 全屏读（删除/always-searchable describe paintAll 同形） */
  function paintAll(picker: SessionPicker, width: number, height: number): string {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const lines: string[] = [];
    for (let r = 0; r < height; r++) {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  }

  it('① ctrl+t 回调：光标行 id + 当时光标位双参上浮；面板不自杀收屏（收归 backend 包装位）', () => {
    const calls: Array<[string, number]> = [];
    const { picker, onExit } = makePicker(sessions, {
      onOpenHistory: (id, cursorAt) => calls.push([id, cursorAt]),
    });
    picker.handleEvent(k('down')); // 光标 → 1
    expect(picker.handleEvent(k('t', { ctrl: true }))).toBe(true);
    expect(calls).toEqual([['bbb222222222', 1]]); // id + cursorAt 双参（cursorAt 供退出复原切换器）
    expect(onExit).not.toHaveBeenCalled(); // 不自杀——收屏归 backend 透传包装位（即收形）
  });

  it('② 注入缺席 ctrl+t 无效零行为变（吞而不动作——删除键同律）', () => {
    const { picker, onSelect } = makePicker(sessions);
    expect(picker.handleEvent(k('t', { ctrl: true }))).toBe(true); // 吞
    expect(onSelect).not.toHaveBeenCalled(); // 零行为变
    expect(picker.handleEvent(k('enter'))).toBe(true); // 面板仍活——enter 照常
    expect(onSelect).toHaveBeenCalledWith('aaa111111111');
  });

  it('③ initialCursor 复原位：构造后首帧光标 = 复原位行；超界值夹到末行（修前红：构造直赋无夹取——超界 enter 即 TypeError 杀面板）', () => {
    const { picker, onSelect } = makePicker(sessions, { initialCursor: 1 });
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('bbb222222222'); // 复原位生效
    // 超界夹取（冷读清偿 P1——render 路 clampOffset 只夹 offset 从不写 cursor，界内恒定靠变更位自守）
    const far = makePicker(sessions, { initialCursor: 999 });
    expect(far.picker.handleEvent(k('enter'))).toBe(true); // 修前：visible[999]! 越界 undefined TypeError
    expect(far.onSelect).toHaveBeenCalledWith('bbb222222222'); // 夹到末行非越界炸
  });

  it("④ R10 翻档：裸字符 'o'（key/text 两轨）归搜索 query 非触发开史；ctrl+t 在搜索态仍效（走过滤表光标行）", () => {
    const calls: Array<[string, number]> = [];
    const { picker } = makePicker(sessions, {
      onOpenHistory: (id, cursorAt) => calls.push([id, cursorAt]),
    });
    picker.handleEvent({ kind: 'text', text: 'o' }); // text 轨——归 query
    picker.handleEvent(k('o')); // key 轨同律归输入
    expect(calls).toEqual([]); // 非触发
    const text = paintAll(picker, 70, 20);
    expect(text).toContain('搜索: oo'); // 'o' 入 query（语料无 o 命中）
    expect(text).toContain('无匹配会话');
    picker.handleEvent(k('escape')); // 清 query 回全表
    picker.handleEvent(k('t', { ctrl: true })); // ctrl+t 搜索态外照常
    expect(calls).toEqual([['aaa111111111', 0]]);
  });

  it("⑤ 页脚键位行在场律与段序（R34 行 2）：注入在场才显 'ctrl+t 开史'（'ctrl+x 删除' 后 '↑↓ 移动' 前）；零匹配态让位该段", () => {
    const withOpen = makePicker(sessions, { onOpenHistory: vi.fn() });
    expect(paintAll(withOpen.picker, 70, 20)).toContain('ctrl+t 开史');
    const withoutOpen = makePicker(sessions);
    expect(paintAll(withoutOpen.picker, 70, 20)).not.toContain('开史'); // 缺席不注记
    // 段序锁（优先级 ctrl+x 3 < ctrl+t 4 < ↑↓ 5——同档保留序即行序）
    const both = makePicker(sessions, { onDelete: vi.fn(), onOpenHistory: vi.fn() });
    const text = paintAll(both.picker, 70, 20);
    expect(text.indexOf('ctrl+x 删除')).toBeLessThan(text.indexOf('ctrl+t 开史'));
    expect(text.indexOf('ctrl+t 开史')).toBeLessThan(text.indexOf('↑↓ 移动'));
    withOpen.picker.handleEvent({ kind: 'text', text: 'nomatch' }); // 零匹配——无可开之行
    const search = paintAll(withOpen.picker, 70, 20);
    expect(search).toContain('esc 清搜索');
    expect(search).not.toContain('ctrl+t 开史');
  });
});

// ── 分页加载面（挖掘 51 轮件 A——近底续页拉 + 占位行三态；注入缺席零分页零占位）──
describe('SessionPicker 分页加载（续页拉）', () => {
  /** 12 行集（R34 五段下高 19 列表区 8 行，扣除下溢出边行 1 行后首屏实际可见 7 条：距底 12-7=5 恰达阈值、13-7=6 越阈值） */
  const many = Array.from({ length: 12 }, (_, i) => row({ id: `pg-${i}-00000000`, title: `会话${i}` }));

  /** 手控续页回执 rig（deferred——rows/nextCursor 由测试注入落位） */
  function deferredPage() {
    let settle!: (page: { rows: readonly UiSessionSummary[]; nextCursor: string | null }) => void;
    const calls: string[] = [];
    const promise = new Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null }>((resolve) => {
      settle = resolve;
    });
    return {
      calls,
      onLoadMore: (cursor: string) => {
        calls.push(cursor);
        return promise;
      },
      settle,
    };
  }

  /** 定视口渲染（R34 60×19——铬 7 + 空行 3 + 列表 8 + 占位 1；溢出边行占 1 行 → 首屏可见 7 条，lastWindowEnd=7） */
  const paintViewport = (picker: SessionPicker): string => {
    const grid = new CellGrid(60, 19);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 19 });
    const lines: string[] = [];
    for (let r = 0; r < 19; r++) {
      let out = '';
      for (let c = 0; c < 60; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  };

  it('近底触发：视口距底 ≤5 任一导航键发 onLoadMore（cursor 实参 = 首拉续页位）+ 量高恒 +1', () => {
    const rig = deferredPage();
    const { picker } = makePicker(many, { onLoadMore: rig.onLoadMore, moreCursor: 'c-first', density: 'dense' });
    expect(picker.measure(60)).toBe(7 + 12 + 1); // 铬 7 + 全量清单 + 占位（分页在场恒 1 行——R34 量高）
    paintViewport(picker); // viewportHeight 回写（首键判据的窗口账）
    picker.handleEvent(k('down'));
    expect(rig.calls).toEqual(['c-first']); // 正向断言（注入缺席时恒未被调——修前红锚）
  });

  it('占位三态：有续页「↓ 加载更早…」→ 在飞「加载中…」→ 终态「已到最早」', async () => {
    const rig = deferredPage();
    const repaint = vi.fn();
    const { picker } = makePicker(many, {
      onLoadMore: rig.onLoadMore,
      moreCursor: 'c1',
      requestRepaint: repaint,
      density: 'dense',
    });
    expect(paintViewport(picker)).toContain('↓ 加载更早…');
    picker.handleEvent(k('down')); // 触发（在飞）
    expect(rig.calls).toEqual(['c1']);
    expect(paintViewport(picker)).toContain('加载中…');
    rig.settle({ rows: [], nextCursor: null }); // 空页终态
    await Promise.resolve(); // 异步落位微任务冲刷（.then 链）
    await Promise.resolve();
    const text = paintViewport(picker);
    expect(text).toContain('已到最早');
    expect(text).not.toContain('↓ 加载更早…');
    expect(repaint).toHaveBeenCalled(); // 回执落位请帧
  });

  it('回执 append 去重（既有 id 不双入）+ moreCursor 更新后二次触发走新位', async () => {
    const rig = deferredPage();
    const { picker } = makePicker(many, { onLoadMore: rig.onLoadMore, moreCursor: 'c1', density: 'dense' });
    paintViewport(picker);
    picker.handleEvent(k('down'));
    rig.settle({
      rows: [many[0]!, row({ id: 'pg-new-00000000', title: '新页行' })], // 首行重复 + 一新行
      nextCursor: 'c2',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(picker.measure(60)).toBe(7 + 13 + 1); // 12 - 0（去重后只加 1 新行）= 13（量高随 visible 涨）
    const text = paintViewport(picker);
    expect(text).toContain('↓ 加载更早…'); // 续页位 c2 仍在
    picker.handleEvent(k('down')); // 距底 13-7=6 > 阈值——不触发（阈值门诚实）
    expect(rig.calls).toEqual(['c1']);
    picker.handleEvent(k('end')); // 滚到底（距底 0）——二次触发走新位
    expect(rig.calls).toEqual(['c1', 'c2']);
  });

  it('在飞单飞锁：回执落位前再按键不双发', () => {
    const rig = deferredPage();
    const { picker } = makePicker(many, { onLoadMore: rig.onLoadMore, moreCursor: 'c1', density: 'dense' });
    paintViewport(picker);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 在飞再按键
    picker.handleEvent(k('end'));
    expect(rig.calls).toEqual(['c1']);
  });

  it('R175 翻档：搜索态有命中时不盲目触发续页；搜索零命中自动触发续页（查询 token 制）', () => {
    const rig = deferredPage();
    const { picker } = makePicker(many, { onLoadMore: rig.onLoadMore, moreCursor: 'c1', density: 'dense' });
    paintViewport(picker);
    picker.handleEvent(k('0')); // '会话0' 命中（非零命中）→ 不触发搜索续页
    expect(rig.calls).toEqual([]);
    picker.handleEvent(k('/')); // '0/' 零命中 → 自动触发续页
    expect(rig.calls).toEqual(['c1']);
  });

  it('注入缺席零占位零触发（现状锁）+ 标题行截断尾注保留', () => {
    const { picker } = makePicker(many, { totalCount: 20, density: 'dense' });
    expect(picker.measure(60)).toBe(7 + 12); // 无占位行（现状原高）
    const text = paintViewport(picker);
    expect(text).not.toContain('加载更早');
    expect(text).not.toContain('已到最早');
    expect(text).toContain('12/20 会话（仅显示最近）'); // B2 注记保留（注入缺席律）
    picker.handleEvent(k('down'));
    picker.handleEvent(k('end'));
  });

  it('分页在场标题行去截断尾注（更早可达——N/M 披露保真、谎句摘除）', () => {
    const rig = deferredPage();
    const { picker } = makePicker(many, {
      onLoadMore: rig.onLoadMore,
      moreCursor: 'c1',
      totalCount: 20,
    });
    const text = paintViewport(picker);
    expect(text).toContain('12/20 会话');
    expect(text).not.toContain('仅显示最近');
  });
});

describe('SessionPicker 归档与视图切换（53 轮件 B——位翻非删行、归档纯视图性；R10 ctrl+a / R34 Status 控件）', () => {
  /** 三行集（甲乙丙——就地滤行断言用） */
  const three = [
    row({ id: 'ar-a-00000000', title: '甲' }),
    row({ id: 'ar-b-00000000', title: '乙' }),
    row({ id: 'ar-c-00000000', title: '丙' }),
  ];
  /** 已归档行集（归档视图行） */
  const archivedRows = [row({ id: 'ar-x-00000000', title: '旧档' }), row({ id: 'ar-y-00000000', title: '老档' })];

  /** 全屏读（本 describe 内单源） */
  function paint(picker: SessionPicker, width = 70, height = 14): string {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const lines: string[] = [];
    for (let r = 0; r < height; r++) {
      let out = '';
      for (let c = 0; c < width; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return lines.join('\n');
  }

  /** 手控归档回执 rig（deferred——status 由测试注入落位） */
  function deferredArchive() {
    let settle!: (status: UiSessionArchiveResult) => void;
    const calls: Array<[string, boolean]> = [];
    const promise = new Promise<UiSessionArchiveResult>((resolve) => {
      settle = resolve;
    });
    return {
      calls,
      onArchive: (sessionId: string, archive: boolean) => {
        calls.push([sessionId, archive]);
        return promise;
      },
      settle,
    };
  }

  /** 手控视图切换 rig */
  function deferredSwitch(rows: readonly UiSessionSummary[], total: number, nextCursor: string | null = null) {
    let settle!: () => void;
    const calls: string[] = [];
    const promise = new Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null; total: number }>(
      (resolve) => {
        settle = () => resolve({ rows, nextCursor, total });
      },
    );
    return {
      calls,
      onSwitchView: (view: 'active' | 'archived') => {
        calls.push(view);
        return promise;
      },
      settle,
    };
  }

  it('ctrl+a 归档光标行（R10 归档键迁 ctrl 系）：成功就地滤行 + totalCount −1 调账 + 请帧；免确认（删除确认视图族对照）', async () => {
    const rig = deferredArchive();
    const repaint = vi.fn();
    // totalCount 超清单长（M>N 恒走 N/M 披露形——调账经 M 位可断言；M==N
    // 原形「N 会话」无区分度）+ 分页在场档（真装配恒在场——截断尾注让位）
    const { picker } = makePicker(three, {
      onArchive: rig.onArchive,
      totalCount: 5,
      requestRepaint: repaint,
      onLoadMore: () => Promise.resolve({ rows: [], nextCursor: null }),
      moreCursor: null,
    });
    picker.handleEvent(k('down')); // 光标 1（乙）
    expect(picker.handleEvent(k('a', { ctrl: true }))).toBe(true);
    expect(rig.calls).toEqual([['ar-b-00000000', true]]); // 修前红锚：'a' 键零动作
    rig.settle({ status: 'archived' });
    await Promise.resolve();
    await Promise.resolve();
    const text = paint(picker);
    expect(text).not.toContain('乙'); // 就地滤行
    expect(text).toContain('甲');
    expect(text).toContain('丙');
    expect(text).toContain('2/4 会话'); // totalCount 本地 −1 调账（5−1——M 位直读）
    expect(repaint).toHaveBeenCalled();
  });

  it("R10 翻档：裸字符 'a'（text 轨）归搜索 query 不归档；光标夹取：滤行后 cursor clamp 到余表", async () => {
    const rig = deferredArchive();
    const { picker, onSelect } = makePicker(three, { onArchive: rig.onArchive });
    picker.handleEvent(k('end')); // 光标 2（丙——末行）
    picker.handleEvent({ kind: 'text', text: 'a' }); // text 轨 'a' 归 query（非归档）
    expect(rig.calls).toEqual([]); // 修前红锚：text 轨 'a' 即归档
    expect(paint(picker)).toContain('搜索: a');
    picker.handleEvent(k('escape')); // 清 query 保位（query 变更已归 0——保的是过滤表光标行）
    picker.handleEvent(k('end')); // 光标回末行（丙）
    picker.handleEvent(k('a', { ctrl: true }));
    expect(rig.calls).toEqual([['ar-c-00000000', true]]);
    rig.settle({ status: 'archived' });
    await Promise.resolve();
    await Promise.resolve();
    // 末行滤除后光标 clamp 到新末行（乙）——enter 取 clamp 后行
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('ar-b-00000000');
  });

  it('ctrl+a 在飞单飞锁：回执落位前重复吞（不双发）', () => {
    const rig = deferredArchive();
    const { picker } = makePicker(three, { onArchive: rig.onArchive });
    picker.handleEvent(k('a', { ctrl: true }));
    picker.handleEvent(k('a', { ctrl: true }));
    expect(rig.calls).toHaveLength(1);
  });

  it('missing 回执：行不动（warn 归核路由——面板只守行不动）', async () => {
    const rig = deferredArchive();
    const { picker } = makePicker(three, { onArchive: rig.onArchive });
    picker.handleEvent(k('a', { ctrl: true }));
    rig.settle({ status: 'missing' });
    await Promise.resolve();
    await Promise.resolve();
    expect(paint(picker)).toContain('甲');
    expect(paint(picker)).toContain('乙');
  });

  it('归档回调异常防御：吞不炸面板（行不动）；onArchive 注入缺席 ctrl+a 吞零动作', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('库炸了')));
    const { picker } = makePicker(three, { onArchive: failing });
    expect(picker.handleEvent(k('a', { ctrl: true }))).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(paint(picker)).toContain('甲'); // 行不动面板不炸
    const bare = makePicker(three);
    expect(bare.picker.handleEvent(k('a', { ctrl: true }))).toBe(true); // 缺席吞（不炸）
  });

  it("Status 控件（←/→）视图切换（R34 工具栏——'s' 键退役）：行集整替 + total 更新 + 工具栏状态值「已归档」+ cursor 归零；裸字符 's' 归 query 非切换（R10）", async () => {
    const rig = deferredSwitch(archivedRows, 7);
    const { picker } = makePicker(three, {
      onSwitchView: rig.onSwitchView,
      totalCount: 3,
      onLoadMore: () => Promise.resolve({ rows: [], nextCursor: null }),
      moreCursor: null,
    });
    picker.handleEvent(k('down')); // 光标 1
    expect(picker.handleEvent(k('right'))).toBe(true); // 单控件（Status）——←/→ 直改其值
    expect(rig.calls).toEqual(['archived']); // 修前红锚：'s' 键零动作
    rig.settle();
    await Promise.resolve();
    await Promise.resolve();
    const text = paint(picker);
    expect(text).toContain('已归档'); // 工具栏 Status 现值（头行注记退役）
    expect(text).toContain('旧档');
    expect(text).toContain('老档');
    expect(text).not.toContain('甲'); // 行集整替
    expect(text).toContain('2/7 会话'); // 视图域 total（截断披露如实）
    // cursor 归零：光标 › 落归档视图首行（旧档）
    expect(text.split('\n').some((l) => l.includes('›') && l.includes('旧档'))).toBe(true);
    // R10：裸字符 's' 归 query（非切换键）
    picker.handleEvent(k('s'));
    expect(rig.calls).toEqual(['archived']); // 未触发第二次切换
    expect(paint(picker)).toContain('搜索: s');
    // esc 清 query 后 ← 改值切回（stub 回执复用如实呈现——行集整替语义已由首段锁）
    picker.handleEvent(k('escape'));
    picker.handleEvent(k('left'));
    expect(rig.calls).toEqual(['archived', 'active']);
    await Promise.resolve();
    await Promise.resolve();
    const back = paint(picker);
    expect(back).not.toContain('enter 恢复'); // 视图位翻回（enter 语义随视图）
    expect(back).toContain('enter 切换');
  });

  it('归档视图内：a = 恢复（archive=false + 滤行 + total −1）+ enter = 恢复（不 onSelect 不收屏）', async () => {
    const rig = deferredArchive();
    const sw = deferredSwitch(archivedRows, 3);
    const { picker, onSelect, onExit } = makePicker(three, {
      onArchive: rig.onArchive,
      onSwitchView: sw.onSwitchView,
      totalCount: 3,
      onLoadMore: () => Promise.resolve({ rows: [], nextCursor: null }),
      moreCursor: null,
    });
    picker.handleEvent(k('right')); // Status → 已归档
    sw.settle();
    await Promise.resolve();
    await Promise.resolve();
    // 归档视图 ctrl+a = 恢复
    picker.handleEvent(k('a', { ctrl: true }));
    expect(rig.calls).toEqual([['ar-x-00000000', false]]);
    rig.settle({ status: 'unarchived' });
    await Promise.resolve();
    await Promise.resolve();
    expect(paint(picker)).not.toContain('旧档'); // 恢复即滤行（离归档视图）
    expect(paint(picker)).toContain('老档');
    expect(paint(picker)).toContain('1/2 会话'); // 行离当前视图恒 −1（归档域 total 3−1）
    // 归档视图 enter = 恢复（免确认；面板保持开）
    expect(onSelect).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });

  it('归档视图 enter = 恢复（onArchive 在场时；不 onSelect），缺席回落 onSelect 切焦', async () => {
    const rig = deferredArchive();
    const sw = deferredSwitch(archivedRows, 2);
    const { picker, onSelect } = makePicker(three, {
      onArchive: rig.onArchive,
      onSwitchView: sw.onSwitchView,
    });
    picker.handleEvent(k('right')); // Status → 已归档
    sw.settle();
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('enter'));
    expect(rig.calls).toEqual([['ar-x-00000000', false]]); // enter 恢复向（非 onSelect）
    expect(onSelect).not.toHaveBeenCalled();
    rig.settle({ status: 'unarchived' });
    await Promise.resolve();
    await Promise.resolve();
    // 缺席回落：无 onArchive 注入的归档视图 enter 走 onSelect
    const sw2 = deferredSwitch(archivedRows, 2);
    const bare = makePicker(three, { onSwitchView: sw2.onSwitchView });
    bare.picker.handleEvent(k('right')); // Status → 已归档
    sw2.settle();
    await Promise.resolve();
    await Promise.resolve();
    bare.picker.handleEvent(k('enter'));
    expect(bare.onSelect).toHaveBeenCalledWith('ar-x-00000000');
  });

  it("归档视图 ctrl+t 不效（M1 裁——reopen 只携带活跃快照）；页脚键位分档如实（'enter 恢复'/'ctrl+a 恢复'、'ctrl+t 开史' 段摘除）", async () => {
    const openHistory = vi.fn();
    const rig = deferredArchive();
    const sw = deferredSwitch(archivedRows, 2);
    const { picker } = makePicker(three, {
      onArchive: rig.onArchive,
      onSwitchView: sw.onSwitchView,
      onOpenHistory: openHistory,
    });
    picker.handleEvent(k('right')); // Status → 已归档
    sw.settle();
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('t', { ctrl: true }));
    expect(openHistory).not.toHaveBeenCalled(); // 归档视图开史不效
    const text = paint(picker);
    expect(text).toContain('enter 恢复');
    expect(text).toContain('ctrl+a 恢复');
    expect(text).not.toContain('ctrl+t 开史');
  });

  it("页脚键位注记（活跃视图）：'ctrl+a 归档' 段（onArchive 在场）；工具栏 Status 控件（onSwitchView 在场）；两注入缺席不注记不虚报", () => {
    const rig = deferredArchive();
    const sw = deferredSwitch(archivedRows, 2);
    const { picker } = makePicker(three, { onArchive: rig.onArchive, onSwitchView: sw.onSwitchView });
    const text = paint(picker);
    expect(text).toContain('ctrl+a 归档');
    expect(text).toContain('状态: 活跃  已归档'); // R34 工具栏 Status 控件（onSwitchView 在场即现；值段两侧空格——codex 同形）
    expect(text).toContain('enter 切换'); // 活跃视图 enter 语义不变
    const bare = makePicker(three);
    const bareText = paint(bare.picker);
    expect(bareText).not.toContain('归档'); // 两注入缺席：无 ctrl+a 段、无 Status 控件
  });

  it('空表可切视图：活跃空表 Status ←/→ 仍效（归档行可达——工具栏键不受可见门辖）；归档空表工具栏现值「已归档」+ 列表区空态行', async () => {
    const sw = deferredSwitch(archivedRows, 2);
    const { picker } = makePicker([], { onSwitchView: sw.onSwitchView });
    expect(picker.handleEvent(k('right'))).toBe(true); // 空表仍效
    sw.settle();
    await Promise.resolve();
    await Promise.resolve();
    const text = paint(picker);
    expect(text).toContain('旧档'); // 归档行到达
    // 归档空表（切到空归档视图）：hint 含 's 活跃视图' 切回段
    const swEmpty = deferredSwitch([], 0);
    const p2 = makePicker(three, { onSwitchView: swEmpty.onSwitchView });
    p2.picker.handleEvent(k('right'));
    swEmpty.settle();
    await Promise.resolve();
    await Promise.resolve();
    const text2 = paint(p2.picker);
    expect(text2).toContain('已归档');
    expect(text2).toContain('（暂无会话');
  });

  it('视图切换异常防御：吞不炸面板（行集不动回原视图）', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('库炸了')));
    const { picker } = makePicker(three, { onSwitchView: failing });
    picker.handleEvent(k('right'));
    await Promise.resolve();
    await Promise.resolve();
    const text = paint(picker);
    expect(text).toContain('甲'); // 行集不动
    expect(text).toContain('enter 切换'); // 视图未切（enter 语义仍为活跃视图）
    expect(text).not.toContain('enter 恢复');
  });
});

/* ---------------- 视口溢出指示与位置读数（39 池 P4 件——theme-picker 同构对齐；R34 起读数落页脚分隔线右缘） ---------------- */

describe('SessionPicker 视口溢出指示与位置读数（39 池 P4 件）', () => {
  /** 12 行集（R34 60×11——铬 7 + 列表 4；12 > 4 溢出立边行：列表行 3..6、分隔线行 7、键位行 8/9） */
  const many = Array.from({ length: 12 }, (_, i) => row({ id: `vp-${i}-00000000`, title: `行${i}` }));
  /** 列表首行 / 分隔线行 / 键位行 1（60×11 定形） */
  const LIST = 3;
  const SEP = 7;
  const HINT1 = 8;

  /** 定形渲染逐行读（内容断言便捷——readRow 同源 trimEnd） */
  const paintLines = (picker: SessionPicker, width = 60, height = 11): string[] => {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    return Array.from({ length: height }, (_, r) => readRow(grid, r, width));
  };

  it('锚顶：无上边行、下边行「↓ N 更多」dim——条目+边行实占恰满视口', () => {
    const { picker } = makePicker(many, { density: 'dense' });
    const lines = paintLines(picker); // 视口 4：3 条目 + 下边行
    expect(lines[LIST]).toContain('行0'); // 首条目贴视口顶
    expect(lines[LIST + 1]).toContain('行1');
    expect(lines[LIST + 2]).toContain('行2');
    expect(lines[LIST + 3]).toBe('↓ 9 更多'); // 12-3 实占（下边行占视口末行——零行外溢）
    expect(lines[LIST]).not.toContain('更多'); // 锚顶无上边行
    // dim 边行（提示族样式——theme-picker 边行同律）
    const grid = new CellGrid(60, 11);
    picker.render(grid, { row: 0, col: 0, width: 60, height: 11 });
    expect(grid.getCell(LIST + 3, 0)?.style?.dim).toBe(true);
  });

  it('中部：上/下双边行 + 光标行夹在中间恒可见（指示行不遮在选行）', () => {
    const { picker } = makePicker(many, { density: 'dense' });
    paintLines(picker); // 先渲染定窗（首渲染前击键以陈窗高 1 夹取——theme-picker 中部档同序律）
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 光标 5 → 收窄窗 [4,5]
    const lines = paintLines(picker);
    expect(lines[LIST]).toBe('↑ 4 更多');
    expect(lines[LIST + 1]).toContain('行4');
    expect(lines[LIST + 2]).toContain('›'); // 光标行（行5）在收窄窗内
    expect(lines[LIST + 2]).toContain('行5');
    expect(lines[LIST + 3]).toBe('↓ 6 更多');
  });

  it('到底：上边行「↑ N 更多」、下边行撤（窗贴尾——R174 变高窗回填：尾行贴窗底零空窗残行）', () => {
    const { picker } = makePicker(many, { density: 'dense' });
    picker.handleEvent(k('end')); // 光标 11
    const lines = paintLines(picker);
    expect(lines[LIST]).toBe('↑ 9 更多'); // 回填：视口 4 = 上边行 + 行9/10/11 恰满
    expect(lines[LIST + 1]).toContain('行9');
    expect(lines[LIST + 2]).toContain('行10');
    expect(lines[LIST + 3]).toContain('›');
    expect(lines[LIST + 3]).toContain('行11');
  });

  it('不足视口：清单全显零边行（原形——「更多」词零出现）', () => {
    const three = [row({ id: 'fit-a-00000000', title: '甲' }), row({ id: 'fit-b-00000000', title: '乙' })];
    const { picker } = makePicker(three, { density: 'dense' });
    const lines = paintLines(picker); // 视口 4 > 2 行——全显
    expect(lines[LIST]).toContain('甲');
    expect(lines[LIST + 1]).toContain('乙');
    expect(lines.slice(LIST, LIST + 4).join('\n')).not.toContain('更多');
  });

  it('矮窗：视口 <3 行零边行（12 行集溢出但不立——既有矮窗形零漂；极矮终端 <7 收缩形）', () => {
    const { picker } = makePicker(many, { density: 'dense' });
    const lines = paintLines(picker, 60, 4); // 视口 2（标题 + 2 行 + 单行键面）
    expect(lines[1]).toContain('行0');
    expect(lines[2]).toContain('行1');
    expect(lines[1]).not.toContain('更多');
    expect(lines[2]).not.toContain('更多');
  });

  it('读数随光标步进：页脚分隔线右缘 (cursor+1)/n（R34——codex 进度标签位）', () => {
    const { picker } = makePicker(many);
    let lines = paintLines(picker);
    expect(lines[HINT1]).toContain('esc 返回'); // 键位行 1 在分隔线下
    expect(lines[SEP]!).toMatch(/1\/12$/); // 首行光标（分隔线右缘）
    expect(lines[SEP]!.startsWith('─')).toBe(true); // 分隔线整宽 dim ─
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/3\/12$/); // 步进随动
    picker.handleEvent(k('end'));
    lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/12\/12$/); // 尾行
    picker.handleEvent(k('home'));
    lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/1\/12$/); // 回首
  });

  it('空态零读数：空清单单行键面（极矮）/ 搜索零命中分隔线无读数（无行可读）', () => {
    const { picker } = makePicker([]);
    expect(paintLines(picker, 60, 5)[4]).toBe('esc 返回 · ctrl+c 返回'); // 空清单零读数 + 无 enter 段
    const { picker: searching } = makePicker([
      row({ id: 'sea111111111', title: '修复甲' }),
      row({ id: 'docs22222222', title: '写文档' }),
    ]);
    searching.handleEvent({ kind: 'text', text: 'zzz' }); // 零命中
    const lines = paintLines(searching, 60, 11);
    expect(lines[LIST]).toContain('无匹配会话');
    expect(lines[SEP]).not.toMatch(/\d\/\d+$/); // 零命中零读数（整宽分隔线）
  });

  it('搜索过滤后读数随 visibleSessions 单源：分母 = 匹配数、清搜索保位分子回全表序', () => {
    const { picker } = makePicker([
      row({ id: 'sea111111111', title: '修复甲' }),
      row({ id: 'docs22222222', title: '写文档' }),
      row({ id: 'zzz333333333', title: '整理甲' }),
    ]);
    picker.handleEvent({ kind: 'text', text: '甲' }); // 2 命中（修复甲 + 整理甲）
    let lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/1\/2$/); // 分母 = 匹配 2（非全表 3）——visible 单源
    picker.handleEvent(k('down')); // 过滤表光标 1（整理甲）
    lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/2\/2$/);
    picker.handleEvent(k('escape')); // 清搜索保位 by id（整理甲 = 全表序 2）
    lines = paintLines(picker);
    expect(lines[SEP]).toMatch(/3\/3$/); // 回全表：分母 3 + 保位分子 3
  });

  it('窄窗地板退场：宽 20 < 地板 24——读数缺席键面独占（viewer 底行读数同律）', () => {
    const { picker } = makePicker(many);
    const lines = paintLines(picker, 20, 11);
    expect(lines[SEP]).not.toMatch(/\d+\/\d+$/); // 读数退场
    expect(lines[HINT1]).toContain('enter 切换'); // 键位提示独占（不可省铬——priority 0 段存活）
  });
});

/* ---------------- 五段纵向布局与工具栏（R34——07 §4.1 L220 批注；codex resume_picker/layout.rs:23-45 同形） ---------------- */

describe('SessionPicker 五段纵向布局与工具栏（R34——07 §4.1 L220 批注）', () => {
  const rows8 = Array.from({ length: 8 }, (_, i) => row({ id: `L${i}-0000000000`, title: `条${i}` }));
  const reloadPage = { rows: rows8, nextCursor: null, total: 8 };

  /** 全屏逐行读 */
  function paintAll(picker: SessionPicker, width: number, height: number): string[] {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    return Array.from({ length: height }, (_, r) => readRow(grid, r, width));
  }

  /** 工具栏行全称档（Repo 不可用形——R185 起缺省 Cwd + 来源独立位居末） */
  const TOOLBAR_FULL_NO_REPO =
    '过滤: 当前目录  全部    状态: 活跃  已归档    排序: 最近活动  创建时间    来源: 人面  全部来源';
  /** 工具栏行全称档（Repo 可用形——codex filter_control_spans Repo 值条件渲染同构） */
  const TOOLBAR_FULL_REPO =
    '过滤: 当前目录  仓库  全部    状态: 活跃  已归档    排序: 最近活动  创建时间    来源: 人面  全部来源';

  it('高 30：标题 / 空 / 工具栏 / 空 / 搜索 / 空 / 列表 / 分隔线 + 两行键位 + 末空行——固定 chrome 7 行（修前红：旧版「头行 + 清单 + 单行底行」三段形）', () => {
    const { picker } = makePicker(rows8, { onReload: async () => reloadPage, density: 'dense' });
    const lines = paintAll(picker, 100, 30);
    expect(lines[0]).toBe('切换会话');
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe(TOOLBAR_FULL_NO_REPO);
    expect(lines[3]).toBe('');
    expect(lines[4]).toBe('输入以搜索');
    expect(lines[5]).toBe('');
    expect(lines[6]).toContain('›');
    for (let i = 0; i < 8; i++) expect(lines[6 + i]).toContain(`条${i}`);
    expect(lines[26]).toMatch(/^─+ 1\/8$/);
    expect(lines[27]).toContain('enter 切换');
    expect(lines[28]).toContain('↑↓ 移动');
    expect(lines[29]).toBe('');
  });

  it('装饰空行随高度让位（让位律——空行先于列表收缩）：高 16 空行 3 / 15 → 2 / 14 → 1 / 13 → 0，列表恒 6', () => {
    const rows6 = rows8.slice(0, 6);
    const { picker } = makePicker(rows6, { density: 'dense' });
    const at = (h: number): string[] => paintAll(picker, 60, h);
    // gaps=3：标题 | 空 | 工具栏 | 空 | 搜索 | 空 | 列表 6（6..11）| 分隔线 12
    expect(at(16).slice(0, 6)).toEqual(['切换会话', '', '', '', '输入以搜索', '']);
    expect(at(16)[6]).toContain('条0');
    expect(at(16)[11]).toContain('条5');
    expect(at(16)[12]).toMatch(/^─+ 1\/6$/);
    // gaps=2：标题 | 工具栏 | 空 | 搜索 | 空 | 列表（5..10）| 分隔线 11
    expect(at(15).slice(0, 5)).toEqual(['切换会话', '', '', '输入以搜索', '']);
    expect(at(15)[5]).toContain('条0');
    expect(at(15)[10]).toContain('条5');
    expect(at(15)[11]).toMatch(/^─+ 1\/6$/);
    // gaps=1：标题 | 工具栏 | 搜索 | 空 | 列表（4..9）| 分隔线 10
    expect(at(14).slice(0, 4)).toEqual(['切换会话', '', '输入以搜索', '']);
    expect(at(14)[4]).toContain('条0');
    expect(at(14)[9]).toContain('条5');
    expect(at(14)[10]).toMatch(/^─+ 1\/6$/);
    // gaps=0：标题 | 工具栏 | 搜索 | 列表（3..8）| 分隔线 9
    expect(at(13).slice(0, 3)).toEqual(['切换会话', '', '输入以搜索']);
    expect(at(13)[3]).toContain('条0');
    expect(at(13)[8]).toContain('条5'); // 列表保底 6 行
    expect(at(13)[9]).toMatch(/^─+ 1\/6$/);
  });

  it('矮终端（≤7）：标题 + 列表 + 单行键面收缩形；高 2 零键面', () => {
    const { picker } = makePicker(rows8.slice(0, 3), { density: 'dense' });
    const five = paintAll(picker, 60, 5);
    expect(five[0]).toBe('切换会话');
    expect(five[1]).toContain('条0');
    expect(five[3]).toContain('条2'); // 列表 5-1-1 = 3 行
    expect(five[4]).toBe('enter 切换 · esc 返回 · ctrl+c 返回'); // 单行键面（行 1 段）
    const two = paintAll(picker, 60, 2);
    expect(two[0]).toBe('切换会话');
    expect(two[1]).toContain('条0'); // 高 2：标题 + 1 行列表（键面让位）
  });

  it('M5 高 7 不盲屏：height ≤ 固定 chrome 行数进紧凑让位分支——列表 ≥ 1 行（修前红：高 7 列表 0 行）', () => {
    const { picker } = makePicker(rows8.slice(0, 3), { density: 'dense' });
    const seven = paintAll(picker, 60, 7);
    expect(seven[0]).toBe('切换会话');
    expect(seven[1]).toContain('条0'); // 列表起行随紧凑分支上移（修前：行 1 为工具栏、列表 0 行）
    expect(seven[3]).toContain('条2'); // 3 条目行（1..3）；余下列表行（4..5）空
    expect(seven[6]).toBe('enter 切换 · esc 返回 · ctrl+c 返回'); // 单行键面
    // 高 8 回到五段形：列表 1 行（base = 8 − 7）
    const eight = paintAll(picker, 60, 8);
    expect(eight[1]).toBe(''); // 工具栏位（无控件空行）
    expect(eight[2]).toBe('输入以搜索');
    expect(eight[3]).toContain('条0');
    expect(eight[4]).toMatch(/^─+/);
  });

  it('占位行与行内展开让位律（R174 翻档：装饰空行先让 → 占位行保底 6 之外 → 高 13 占位让位）', async () => {
    const lines6 = Array.from({ length: 6 }, (_, i) => ({ speaker: 'user' as const, text: `预${i}` }));
    const { picker } = makePicker(rows8.slice(0, 6), {
      onPreview: () => Promise.resolve(lines6),
      onLoadMore: () => Promise.resolve({ rows: [], nextCursor: null }),
      moreCursor: 'c1',
      density: 'dense',
    });
    const short = paintAll(picker, 60, 14);
    expect(short[3]).toContain('条0');
    expect(short[8]).toContain('条5');
    expect(short[9]).toBe('↓ 加载更早…');
    expect(short[10]).toMatch(/^─+ 1\/6$/);
    const min = paintAll(picker, 60, 13);
    expect(min[3]).toContain('条0');
    expect(min[8]).toContain('条5');
    expect(min[9]).toMatch(/^─+ 1\/6$/);
    expect(min.join('\n')).not.toContain('加载更早');
    picker.handleEvent(k('e', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    const tall = paintAll(picker, 60, 26).join('\n');
    expect(tall).toContain('│ Session:');
    expect(tall).toContain('› 预0');
    expect(tall).toContain('↓ 加载更早…');
  });

  it('工具栏控件在场律：onReload 在场四控件齐现（R185 起缺省 Cwd + 来源居末）、聚焦控件 accent bold；Repo 可用时渲染「仓库」值；onReload 缺席只剩 Status（onSwitchView 在场）；两注入缺席空行不虚报', () => {
    const full = makePicker(rows8, { onReload: async () => reloadPage });
    expect(paintAll(full.picker, 100, 20)[2]).toBe(TOOLBAR_FULL_NO_REPO);
    const repo = makePicker(rows8, { onReload: async () => reloadPage, repoFilterAvailable: true });
    expect(paintAll(repo.picker, 110, 20)[2]).toBe(TOOLBAR_FULL_REPO); // Repo 可用——三态齐现（codex 严格三态）
    const statusOnly = makePicker(rows8, { onSwitchView: async () => ({ rows: rows8, nextCursor: null, total: 8 }) });
    expect(paintAll(statusOnly.picker, 80, 20)[2]).toBe('状态: 活跃  已归档'); // 无 Filter / Sort / 来源（不虚报）
    const bare = makePicker(rows8);
    expect(paintAll(bare.picker, 80, 20)[2]).toBe(''); // 空行（chrome 位保留）
    // 聚焦控件现值 accent bold（主题在场）、非聚焦控件现值 bold、标签 dim、未选值 dim
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const themed = new SessionPicker({
      sessions: rows8,
      onSelect: vi.fn(),
      onExit: vi.fn(),
      theme: tc,
      onReload: async () => reloadPage,
    });
    const grid = new CellGrid(100, 20);
    themed.render(grid, { row: 0, col: 0, width: 100, height: 20 });
    const line = readRow(grid, 2, 100);
    // 聚焦 Filter 现值 = 缺省 scope 'cwd'（「当前目录」）accent bold；Status 现值「活跃」bold 不加色；
    // Filter 另一值「全部」dim
    const focusedCol = stringWidth(line.slice(0, line.indexOf('当前目录')));
    expect(grid.getCell(2, focusedCol)?.style?.fg).toBe(tc.accent);
    expect(grid.getCell(2, focusedCol)?.style?.bold).toBe(true);
    const otherActiveCol = stringWidth(line.slice(0, line.indexOf('活跃')));
    expect(grid.getCell(2, otherActiveCol)?.style?.bold).toBe(true);
    expect(grid.getCell(2, otherActiveCol)?.style?.fg).toBeUndefined(); // 非聚焦现值不加色
    const inactiveCol = stringWidth(line.slice(0, line.indexOf('全部')));
    expect(grid.getCell(2, inactiveCol)?.style?.dim).toBe(true);
  });

  it('Tab / BackTab 环焦 + ←/→ 改值整表重载（onReload 实参 = 查询四元组含 originScope；光标归零；query 保留；在飞锁）', async () => {
    const queries: UiSessionListQuery[] = [];
    const { picker } = makePicker(rows8, {
      onReload: async (query) => {
        queries.push(query);
        return reloadPage;
      },
    });
    // 聚焦缺省 Filter（缺省 cwd）→ 切 scope：Repo 不可用 → all（整表重载）
    picker.handleEvent(k('right'));
    expect(queries).toEqual([{ scope: 'all', view: 'active', sort: 'updated', originScope: 'interactive' }]);
    await Promise.resolve();
    await Promise.resolve();
    // Tab → Status；→ 切视图 = archived → 重载携 all + archived
    picker.handleEvent(k('tab'));
    picker.handleEvent(k('right'));
    expect(queries[1]).toEqual({ scope: 'all', view: 'archived', sort: 'updated', originScope: 'interactive' });
    await Promise.resolve();
    await Promise.resolve();
    // Tab → Sort；→ 排序 = created → 重载携四元组
    picker.handleEvent(k('tab'));
    picker.handleEvent(k('right'));
    expect(queries[2]).toEqual({ scope: 'all', view: 'archived', sort: 'created', originScope: 'interactive' });
    await Promise.resolve();
    await Promise.resolve();
    // Tab → 来源（R185 独立位居末）；→ 放行全部来源 → 重载携 originScope all
    picker.handleEvent(k('tab'));
    expect(paintAll(picker, 100, 20)[2]).toBe(TOOLBAR_FULL_NO_REPO); // 全称行文本不变（聚焦只换样式）
    picker.handleEvent(k('right'));
    expect(queries[3]).toEqual({ scope: 'all', view: 'archived', sort: 'created', originScope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    // BackTab → Sort；← 回 updated
    picker.handleEvent(k('tab', { shift: true }));
    picker.handleEvent(k('left'));
    expect(queries[4]).toEqual({ scope: 'all', view: 'archived', sort: 'updated', originScope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    // BackTab → Status；← 回 active；再 BackTab → Filter；← 从 all 回 cwd（环行 + 反向）
    picker.handleEvent(k('tab', { shift: true }));
    picker.handleEvent(k('left'));
    expect(queries[5]).toEqual({ scope: 'all', view: 'active', sort: 'updated', originScope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('tab', { shift: true }));
    picker.handleEvent(k('left'));
    expect(queries[6]).toEqual({ scope: 'cwd', view: 'active', sort: 'updated', originScope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    // 在飞锁：回执落位前改值吞
    const { picker: locked } = makePicker(rows8, {
      onReload: () => new Promise(() => undefined), // 永不落位
    });
    locked.handleEvent(k('right'));
    locked.handleEvent(k('right'));
    expect(queries).toHaveLength(7);
    // 光标归零 + query 保留：重载前光标在 3、query '条7'——重载后光标 0、query 仍过滤
    const { picker: keep } = makePicker(rows8, { onReload: async () => reloadPage });
    keep.handleEvent(k('down'));
    keep.handleEvent(k('down'));
    keep.handleEvent(k('down'));
    keep.handleEvent({ kind: 'text', text: '条7' });
    keep.handleEvent(k('right'));
    await Promise.resolve();
    await Promise.resolve();
    expect(paintAll(keep, 60, 20)[4]).toBe('搜索: 条7'); // query 保留
    expect(paintAll(keep, 60, 20)[6]).toContain('›'); // 光标归零落过滤表首行
  });

  it('R185 Filter 三态环行：Repo 可用时 cwd → repo → all → cwd、← 反向经 repo；Repo 不可用时 cwd ↔ all 双向直通（codex SessionFilterMode::change 同构）', async () => {
    const queries: UiSessionListQuery[] = [];
    const repo = makePicker(rows8, {
      onReload: async (query) => {
        queries.push(query);
        return reloadPage;
      },
      repoFilterAvailable: true,
    });
    expect(paintAll(repo.picker, 110, 20)[2]).toBe(TOOLBAR_FULL_REPO);
    for (const expected of ['repo', 'all', 'cwd']) {
      repo.picker.handleEvent(k('right'));
      expect(queries.at(-1)?.scope).toBe(expected);
      await Promise.resolve();
      await Promise.resolve();
    }
    for (const expected of ['all', 'repo', 'cwd']) {
      repo.picker.handleEvent(k('left'));
      expect(queries.at(-1)?.scope).toBe(expected);
      await Promise.resolve();
      await Promise.resolve();
    }
    // Repo 不可用：← 从 cwd 直通 all（两向皆直通——← 与 → 同落 all）
    const noRepo = makePicker(rows8, { onReload: async () => reloadPage });
    noRepo.picker.handleEvent(k('left'));
    await Promise.resolve();
    await Promise.resolve();
    const g2 = new CellGrid(100, 20);
    noRepo.picker.render(g2, { row: 0, col: 0, width: 100, height: 20 });
    const l = readRow(g2, 2, 100);
    expect(g2.getCell(2, stringWidth(l.slice(0, l.indexOf('全部'))))?.style?.bold).toBe(true); // 现值 all（← 直通）
    expect(g2.getCell(2, stringWidth(l.slice(0, l.indexOf('当前目录'))))?.style?.dim).toBe(true);
  });

  it('R185 initialQuery：/delete 薄壳以不过滤首拉开屏时控件初值对齐首拉查询（scope all + originScope all）', async () => {
    const queries: UiSessionListQuery[] = [];
    const { picker } = makePicker(rows8, {
      onReload: async (query) => {
        queries.push(query);
        return reloadPage;
      },
      initialQuery: { scope: 'all', originScope: 'all' },
    });
    const grid = new CellGrid(100, 20);
    picker.render(grid, { row: 0, col: 0, width: 100, height: 20 });
    const line = readRow(grid, 2, 100);
    // 现值「全部」加粗、「当前目录」dim——初值 all 已生效；来源现值「全部来源」
    expect(grid.getCell(2, stringWidth(line.slice(0, line.indexOf('当前目录'))))?.style?.dim).toBe(true);
    expect(grid.getCell(2, stringWidth(line.slice(0, line.indexOf('全部'))))?.style?.bold).toBe(true);
    expect(line).toContain('来源: 人面  全部来源');
    const originActiveCol = stringWidth(line.slice(0, line.indexOf('全部来源')));
    expect(grid.getCell(2, originActiveCol)?.style?.bold).toBe(true);
    picker.handleEvent(k('right')); // all → cwd（Repo 不可用）
    expect(queries[0]).toEqual({ scope: 'cwd', view: 'active', sort: 'updated', originScope: 'all' });
  });

  it('Status 控件在 onReload 缺席时回落 onSwitchView（旧装配零扰动）；Filter / Sort / 来源不在场', async () => {
    const views: string[] = [];
    const { picker } = makePicker(rows8, {
      onSwitchView: async (view) => {
        views.push(view);
        return { rows: rows8, nextCursor: null, total: 8 };
      },
    });
    picker.handleEvent(k('right')); // 单控件 Status——聚焦自纠
    expect(views).toEqual(['archived']);
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('tab')); // 单控件自环
    picker.handleEvent(k('left'));
    expect(views).toEqual(['archived', 'active']);
  });

  it('工具栏降宽三档：全称 → 紧凑（每控件只现值）→ 仅聚焦控件（codex toolbar_for_width 同构）', () => {
    const { picker } = makePicker(rows8, { onReload: async () => reloadPage });
    expect(paintAll(picker, 100, 20)[2]).toBe(TOOLBAR_FULL_NO_REPO);
    // 紧凑：全称放不下时——四控件各一现值（Filter 缺省 scope 'cwd' → 「当前目录」；控件间 4 空格，总宽 61）
    expect(paintAll(picker, 64, 20)[2]).toBe('过滤: 当前目录    状态: 活跃    排序: 最近活动    来源: 人面');
    // 极窄：只留聚焦控件（紧凑形）
    expect(paintAll(picker, 40, 20)[2]).toBe('过滤: 当前目录');
    expect(paintAll(picker, 15, 20)[2]).toBe('过滤: 当前目录');
    picker.handleEvent(k('tab'));
    picker.handleEvent(k('tab'));
    expect(paintAll(picker, 15, 20)[2]).toBe('排序: 最近活动'); // 聚焦 Sort——←/→ 改值影响位恒可见（值段两侧空格 15 列）
    // 连聚焦控件紧凑形都放不下 → 整段 … 收口
    expect(paintAll(picker, 12, 20)[2]).toBe('排序: 最近…');
    // 聚焦来源控件（第四位）：紧凑形「来源: 人面」10 列
    picker.handleEvent(k('tab'));
    expect(paintAll(picker, 12, 20)[2]).toBe('来源: 人面');
  });

  it('页脚键位三档降宽（fitFooterLine 纯函数——codex hint_line_for_row 同构）：宽 ≥120 全称 / 紧凑 / 按优先级逐段丢弃至仅键', () => {
    const hints = [
      { key: 'enter', wide: '切换会话', compact: '切换', priority: 0 },
      { key: 'esc', wide: '返回选择器', compact: '返回', priority: 1 },
      { key: 'ctrl+a', wide: '归档光标行', compact: '归档', priority: 2 },
      { key: 'tab', wide: '聚焦工具栏', compact: '工具栏', priority: 7 },
    ];
    expect(fitFooterLine(hints, 120)).toBe('enter 切换会话 · esc 返回选择器 · ctrl+a 归档光标行 · tab 聚焦工具栏');
    expect(fitFooterLine(hints, 60)).toBe('enter 切换 · esc 返回 · ctrl+a 归档 · tab 工具栏'); // <120 直接紧凑（48 列）
    // 紧凑放不下 → 按优先级丢最低（tab 7）→ 放得下即返（35 列）
    expect(fitFooterLine(hints, 36)).toBe('enter 切换 · esc 返回 · ctrl+a 归档');
    expect(fitFooterLine(hints, 30)).toBe('enter 切换 · esc 返回'); // 再丢 ctrl+a（2）
    // 紧凑档自多到少先试尽（codex 同序）：1 段放得下即返——仅键档只在最高优先级段标签亦放不下时达
    expect(fitFooterLine(hints, 20)).toBe('enter 切换');
    expect(fitFooterLine(hints, 9)).toBe('enter'); // 紧凑 1 段 10 > 9 → 仅键档（enter 恒保）
    expect(fitFooterLine(hints, 5)).toBe('enter');
    expect(fitFooterLine(hints, 4)).toBe(''); // 连键名都放不下——空行
    expect(fitFooterLine([], 40)).toBe('');
  });

  it('标题行随入口语境（title 选项——codex action.title() 同构）+ 截断披露 dim 尾段随行', () => {
    const fork = makePicker(rows8, { title: '分叉一个已有会话', totalCount: 20 });
    const lines = paintAll(fork.picker, 60, 20);
    expect(lines[0]).toBe('分叉一个已有会话 · 8/20 会话（仅显示最近）');
    const grid = new CellGrid(60, 20);
    fork.picker.render(grid, { row: 0, col: 0, width: 60, height: 20 });
    const noteCol = stringWidth('分叉一个已有会话');
    expect(grid.getCell(0, noteCol)?.style?.dim).toBe(true); // 披露尾段 dim
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true); // 动作题粗体
  });

  // —— Wave 2 整分支冷读闸甲路清偿（M6 / M7 / M8 / N3）——
  it('M6 effectiveToolbarFocus 钳位：仅传 onSwitchView 时初始聚焦 status、极窄窗不画假 filter 控件', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const picker = new SessionPicker({
      sessions: rows8,
      onSelect: vi.fn(),
      onExit: vi.fn(),
      theme: tc,
      onSwitchView: async () => ({ rows: rows8, nextCursor: null, total: 8 }),
    });
    // 宽窗：状态现值「活跃」应带 accent bold（聚焦）
    const wideGrid = new CellGrid(60, 20);
    picker.render(wideGrid, { row: 0, col: 0, width: 60, height: 20 });
    const wideLine = readRow(wideGrid, 2, 60);
    expect(wideLine).toBe('状态: 活跃  已归档');
    const activeCol = stringWidth(wideLine.slice(0, wideLine.indexOf('活跃')));
    expect(wideGrid.getCell(2, activeCol)?.style?.fg).toBe(tc.accent);
    // 极窄窗（宽 10 < 紧凑宽 11）：仅画聚焦控件「状态: …」，绝不画假「过滤:」控件
    const narrow = paintAll(picker, 10, 20)[2]!;
    expect(narrow).not.toContain('过滤'); // 修前红：toolbarFocus 硬编码 'filter' 画出假过滤控件
    expect(narrow).toContain('状态:');
  });

  it('M7 onReload reject 全量回滚：控件值在失败时回滚至发起前快照', async () => {
    const queries: UiSessionListQuery[] = [];
    let shouldFail = true;
    const { picker } = makePicker(rows8, {
      onReload: async (query) => {
        queries.push(query);
        if (shouldFail) throw new Error('boom');
        return reloadPage;
      },
    });
    const beforeToolbar = paintAll(picker, 100, 20)[2];
    picker.handleEvent(k('right')); // 改 Filter → 触发 onReload（reject）
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(paintAll(picker, 100, 20)[2]).toBe(beforeToolbar); // 修前红：控件值未回滚
    // 再次 → 应发与上次相同的下一档查询（证明内部状态已回滚，非仅视觉）
    shouldFail = false;
    picker.handleEvent(k('right'));
    await Promise.resolve();
    await Promise.resolve();
    expect(queries[1]).toEqual(queries[0]);
  });

  it('M8 listEpoch 代际守卫：maybeLoadMore 晚于 onReload / switchView 回包时乱序丢弃不串页、且 loadingMore 归位', async () => {
    let resolveLoadMore!: (p: { rows: readonly UiSessionSummary[]; nextCursor: string | null }) => void;
    const moreRows = [row({ id: 'stale-row-00', title: '陈旧续页行' })];
    const freshRows = [row({ id: 'fresh-row-00', title: '新查询首行' })];
    const many12 = Array.from({ length: 12 }, (_, i) => row({ id: `ep-${i}-000000`, title: `原行${i}` }));
    const { picker } = makePicker(many12, {
      onLoadMore: () =>
        new Promise((resolve) => {
          resolveLoadMore = resolve;
        }),
      moreCursor: 'c-old',
      onReload: async () => ({ rows: freshRows, nextCursor: 'c-new', total: 20 }),
      density: 'dense',
    });
    paintAll(picker, 60, 19); // 高 19 列表区 8 行，扣除下溢出边行后可见 7 条（距底 12-7=5 ≤ 阈值）
    picker.handleEvent(k('down')); // 发起 maybeLoadMore（epoch 0 在飞）
    picker.handleEvent(k('right')); // 切 Filter → 触发 onReload（epoch 递增并落位 freshRows）
    await Promise.resolve();
    await Promise.resolve();
    // 此时旧 maybeLoadMore 迟到回包
    resolveLoadMore({ rows: moreRows, nextCursor: null });
    await Promise.resolve();
    await Promise.resolve();
    const screen = paintAll(picker, 80, 20).join('\n');
    expect(screen).toContain('新查询首行');
    expect(screen).not.toContain('陈旧续页行'); // 修前红：陈旧回包 append 串入新查询清单
    expect(screen).toContain('↓ 加载更早…'); // moreCursor 与 loadingMore 均归位
  });

  it('N3 replaceRows 置 loadAttempted = false：重载结果不足一页（nextCursor null）时不凭空多占一行「已到最早」', async () => {
    const shortRows = [row({ id: 'short-1-0000', title: '仅一行' })];
    const { picker } = makePicker(rows8, {
      onLoadMore: async () => ({ rows: [], nextCursor: null }),
      moreCursor: 'c1',
      onReload: async () => ({ rows: shortRows, nextCursor: null, total: 1 }),
    });
    picker.handleEvent(k('right')); // 重载返 1 行且 nextCursor = null
    await Promise.resolve();
    await Promise.resolve();
    const screen = paintAll(picker, 80, 20).join('\n');
    expect(screen).toContain('仅一行');
    expect(screen).not.toContain('已到最早'); // 修前红：replaceRows 无条件置 loadAttempted=true 凭空多占一行
  });
});

/* ---------------- 加载位转轮（R21——2026-12-02 TUI 对标 Codex 批：braille 转轮迁加载位） ---------------- */

describe('加载位转轮（R21——续页拉 / 预览拉在飞占位前缀 braille 十帧 100ms；动效关静态 ◌）', () => {
  const many = Array.from({ length: 12 }, (_, i) => row({ id: `id-${i}-00000000` }));

  /** 渲染到 60×rows 网格并读回全屏文本 + 网格（字形样式断言用） */
  // R34 五段布局下占位行在装饰空行之后才让位——矮窗（10 行）只余 3 行时占位不显，须高窗取证
  function paint(picker: SessionPicker, rows = 20): { text: string; grid: CellGrid } {
    const grid = new CellGrid(60, rows);
    picker.render(grid, { row: 0, col: 0, width: 60, height: rows });
    const lines: string[] = [];
    for (let r = 0; r < rows; r++) {
      let out = '';
      for (let c = 0; c < 60; c++) out += grid.getCell(r, c)?.grapheme ?? ' ';
      lines.push(out.trimEnd());
    }
    return { text: lines.join('\n'), grid };
  }

  /** 可步进活钟 */
  function makeClock(start = 5_000): { now: () => number; advance: (ms: number) => void } {
    let t = start;
    return {
      now: () => t,
      advance: (ms) => {
        t += ms;
      },
    };
  }

  it('续页拉在飞：`⠋ 加载中…` 首帧（字形 accent + label dim）→ 钟 100ms 推帧 `⠙`；回执落位转轮退场（修前红：旧形无字形前缀）', async () => {
    const clock = makeClock();
    const schedule = vi.fn();
    let settle: (page: { rows: readonly UiSessionSummary[]; nextCursor: string | null }) => void = () => {};
    const { picker } = makePicker(many, {
      onLoadMore: () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
      moreCursor: 'c1',
      now: clock.now,
      scheduleFrame: schedule,
      density: 'dense',
    });
    paint(picker); // viewportHeight 回写
    picker.handleEvent(k('down')); // 触发续页拉（在飞）
    const first = paint(picker);
    expect(first.text).toContain('⠋ 加载中…'); // 修前红锚：旧形 '加载中…' 无字形
    const loadingRow = first.text.split('\n').findIndex((l) => l.startsWith('⠋ 加载中…'));
    expect(loadingRow).toBeGreaterThan(0);
    expect(first.grid.getCell(loadingRow, 0)?.style?.fg).toBe(DEFAULT_THEME.accent); // 字形 accent
    expect(first.grid.getCell(loadingRow, 2)?.style?.dim).toBe(true); // label dim
    // 帧请求：首帧 elapsed 0 → 到下一帧界 100ms
    expect(schedule).toHaveBeenLastCalledWith(100);
    clock.advance(100);
    expect(paint(picker).text).toContain('⠙ 加载中…');
    clock.advance(100);
    expect(paint(picker).text).toContain('⠹ 加载中…');
    clock.advance(40); // elapsed 240 → 到下一帧界（300）剩 60
    paint(picker);
    expect(schedule).toHaveBeenLastCalledWith(60);
    // 回执落位：转轮退场、占位回终态形
    settle({ rows: [], nextCursor: null });
    await Promise.resolve();
    await Promise.resolve();
    const done = paint(picker);
    expect(done.text).not.toContain('加载中');
    expect(done.text).toContain('已到最早');
  });

  it('预览拉在飞：ctrl+e 展开 → `⠋ 加载中…`；回执落位换装成功态', async () => {
    const clock = makeClock();
    let settle: (lines: readonly UiSessionPreviewLine[]) => void = () => {};
    const { picker } = makePicker(many, {
      onPreview: () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
      now: clock.now,
    });
    picker.handleEvent(k('e', { ctrl: true })); // R34 / R10：预览开关迁 ctrl+e——展开即拉光标行
    expect(paint(picker, 24).text).toContain('⠋ 加载中…'); // 高窗才容纳预览区（chrome 7 + 列表保底 6）
    clock.advance(300);
    expect(paint(picker, 24).text).toContain('⠸ 加载中…'); // 第 4 帧（300ms）
    settle([{ speaker: 'user', text: '你好' }]);
    await Promise.resolve();
    await Promise.resolve();
    const done = paint(picker, 24).text;
    expect(done).not.toContain('加载中');
    expect(done).toContain('› 你好');
  });

  it('动效关：静态 `◌ 加载中…` + 零帧调度（scheduleFrame 不被调）', () => {
    const clock = makeClock();
    const schedule = vi.fn();
    const { picker } = makePicker(many, {
      onLoadMore: () => new Promise(() => {}), // 永不落位（在飞驻留）
      moreCursor: 'c1',
      now: clock.now,
      animationsEnabled: false,
      scheduleFrame: schedule,
      density: 'dense',
    });
    paint(picker);
    picker.handleEvent(k('down'));
    expect(paint(picker).text).toContain('◌ 加载中…');
    clock.advance(1_000);
    expect(paint(picker).text).toContain('◌ 加载中…'); // 静态不随钟换帧
    expect(schedule).not.toHaveBeenCalled();
  });

  it('帧请求柄缺席（未接线装配 / 测试缺省）：字形照常首帧、零调度零抛', () => {
    const { picker } = makePicker(many, {
      onLoadMore: () => new Promise(() => {}),
      moreCursor: 'c1',
      density: 'dense',
    });
    paint(picker);
    picker.handleEvent(k('down'));
    expect(() => paint(picker)).not.toThrow();
    expect(paint(picker).text).toContain('⠋ 加载中…');
  });
});

describe('R174 会话卡片元数据行、ctrl+e 展开详情块、dense 紧凑视图与 show_cwd（07 §4.1 L220/L222/L230 翻档）', () => {
  const renderAll = (picker: SessionPicker, width = 90, height = 22) => {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const rows: string[] = [];
    for (let r = 0; r < height; r++) rows.push(readRow(grid, r, width));
    return { grid, rows, text: rows.join('\n') };
  };

  it('normal 两行卡片：元数据行 = 12 宽相对时 + ⌁ 全路径 home 相对形 + ⎇ 分支；非 git 目录斜体 no branch；窄宽折多行', () => {
    const now = stamp(10, 35);
    const picker = new SessionPicker({
      sessions: [
        row({
          id: 'aaa111111111',
          title: '修补架构',
          workspaceRoot: '/Users/demo/code/berry-agent',
          branch: 'feat/r174',
          updatedAt: stamp(10, 30),
          createdAt: stamp(9, 0),
        }),
        row({
          id: 'bbb222222222',
          title: '非仓目录',
          workspaceRoot: '/tmp/plain',
          updatedAt: stamp(10, 20),
        }),
      ],
      onSelect: () => {},
      onExit: () => {},
      nowMs: now,
      homeDir: '/Users/demo',
      initialQuery: { scope: 'all', originScope: 'interactive' },
    });
    const wide = renderAll(picker, 90, 22);
    expect(wide.text).toContain('修补架构');
    expect(wide.text).toContain('⌁ ~/code/berry-agent');
    expect(wide.text).toContain('⎇ feat/r174');
    expect(wide.text).toContain('⎇ no branch');
    // no branch 段带 italic 样式
    const nbRowIdx = wide.rows.findIndex((l) => l.includes('no branch'));
    expect(nbRowIdx).toBeGreaterThanOrEqual(0);
    const nbCol = stringWidth(wide.rows[nbRowIdx]!.slice(0, wide.rows[nbRowIdx]!.indexOf('no branch')));
    expect(wide.grid.getCell(nbRowIdx, nbCol)?.style.italic).toBe(true);
    // 窄宽（36 列）：三者放不下按段序折成多行，仍含日期与分支
    const narrow = renderAll(picker, 36, 22);
    expect(narrow.text).toContain('5 分钟前');
    expect(narrow.text).toContain('⎇ feat/r174');
  });

  it('show_cwd 律：Filter=cwd 时目录 = 过滤目录省略目录段；linked worktree 目录（≠ 过滤目录）与 Filter=all 保留目录段', () => {
    const now = stamp(10, 35);
    const picker = new SessionPicker({
      sessions: [
        row({ id: 'same11111111', title: '同目录', workspaceRoot: '/Users/demo/repo', branch: 'main', updatedAt: now }),
        row({
          id: 'wt2222222222',
          title: 'worktree',
          workspaceRoot: '/Users/demo/repo-wt',
          branch: 'wt-1',
          updatedAt: now,
        }),
      ],
      onSelect: () => {},
      onExit: () => {},
      nowMs: now,
      homeDir: '/Users/demo',
      filterWorkspaceRoot: '/Users/demo/repo',
      initialQuery: { scope: 'cwd', originScope: 'interactive' },
    });
    const frame = renderAll(picker, 90, 22);
    expect(frame.text).not.toContain('⌁ ~/repo  ');
    expect(frame.text).toContain('⌁ ~/repo-wt');
  });

  it('ctrl+e 行内展开详情块（替换元数据行）：Session/Created/Updated/Directory/Branch 五行 + Conversation 树形预览 + assistant markdown 多行折行；再按收起', async () => {
    const now = stamp(10, 35);
    const onPreview = vi.fn(async () => [
      { speaker: 'user' as const, text: '列一下方案' },
      { speaker: 'assistant' as const, text: '- **要点一**\n- 要点二' },
    ]);
    const picker = new SessionPicker({
      sessions: [
        row({
          id: 'exp111111111',
          title: '展开测试',
          workspaceRoot: '/Users/demo/proj',
          branch: 'dev',
          createdAt: stamp(9, 0),
          updatedAt: stamp(10, 30),
        }),
      ],
      onSelect: () => {},
      onExit: () => {},
      onPreview,
      nowMs: now,
      homeDir: '/Users/demo',
    });
    picker.handleEvent(k('e', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    const expanded = renderAll(picker, 90, 24);
    expect(expanded.text).toContain('⌄'); // 选中且展开标记
    expect(expanded.text).toContain('│ Session:');
    expect(expanded.text).toContain('展开测试 (exp111111111)');
    expect(expanded.text).toContain('│ Created:');
    expect(expanded.text).toContain('│ Updated:');
    expect(expanded.text).toContain('│ Directory:');
    expect(expanded.text).toContain('│ Branch:');
    expect(expanded.text).toContain('│ Conversation:');
    expect(expanded.text).toContain('列一下方案');
    expect(expanded.text).toContain('要点一');
    expect(expanded.text).toContain('要点二');
    expect(expanded.text).toContain('└ ');
    // 再按 ctrl+e 收起
    picker.handleEvent(k('e', { ctrl: true }));
    const collapsed = renderAll(picker, 90, 24);
    expect(collapsed.text).not.toContain('│ Session:');
  });

  it('dense 紧凑视图（ctrl+o 切换）：行形 `› <相对时 pad 12> <标题>` 无目录/分支；持久化回调失败 → 搜索行位内联错误「无法切换视图」', async () => {
    const now = stamp(10, 35);
    const onDensityChange = vi.fn(async () => false);
    const picker = new SessionPicker({
      sessions: [
        row({
          id: 'den111111111',
          title: '紧凑项',
          workspaceRoot: '/Users/demo/proj',
          branch: 'dev',
          updatedAt: stamp(10, 30),
        }),
      ],
      onSelect: () => {},
      onExit: () => {},
      nowMs: now,
      homeDir: '/Users/demo',
      density: 'normal',
      onDensityChange,
    });
    // 按 ctrl+o 切换为 dense
    picker.handleEvent(k('o', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(onDensityChange).toHaveBeenCalledWith('dense');
    const denseFrame = renderAll(picker, 80, 18);
    expect(denseFrame.text).toMatch(/› 5 分钟前\s+紧凑项/);
    expect(denseFrame.text).not.toContain('⌁');
    expect(denseFrame.text).not.toContain('⎇ dev');
    expect(denseFrame.text).toContain('无法切换视图'); // 写盘失败内联错误行
    // 任意下一按键清除内联错误行
    picker.handleEvent(k('down'));
    expect(renderAll(picker, 80, 18).text).not.toContain('无法切换视图');
  });
});

describe('R175 搜索零命中续页、PgDn 挂目标、视口自动补页、内联错误行与损坏标（07 §4.1 L220/L244/L306）', () => {
  const renderAll = (picker: SessionPicker, width = 80, height = 22) => {
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    const rows: string[] = [];
    for (let r = 0; r < height; r++) rows.push(readRow(grid, r, width));
    return { grid, rows, text: rows.join('\n') };
  };

  it('搜索零命中带 query token 续页：翻到命中即停；旧 token 迟到回包丢弃；全翻完零命中显三态空态', async () => {
    let resolveFirst!: (v: { rows: UiSessionSummary[]; nextCursor: string | null }) => void;
    const onLoadMore = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ rows: UiSessionSummary[]; nextCursor: string | null }>((r) => {
            resolveFirst = r;
          }),
      )
      .mockResolvedValueOnce({
        rows: [row({ id: 'hit222222222', title: 'needle-target' })],
        nextCursor: null,
      });
    const picker = new SessionPicker({
      sessions: [row({ id: 'old111111111', title: '无关会话' })],
      onSelect: () => {},
      onExit: () => {},
      onLoadMore,
      moreCursor: 'c1',
    });
    // 输入 'z' → 零命中触发搜索续页，渲染空态为「搜索中…」
    picker.handleEvent(k('z'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(renderAll(picker).text).toContain('搜索中…');
    // 在第一发未回包前改成搜 'needle' → token 递增，触发新一轮续页
    picker.handleEvent(k('backspace'));
    for (const ch of 'needle') picker.handleEvent(k(ch));
    // 第一发旧 token 迟到回包：被丢弃不污染结果
    resolveFirst({ rows: [row({ id: 'stale0000000', title: 'stale-row' })], nextCursor: 'c2' });
    await Promise.resolve();
    await Promise.resolve();
    const afterHit = renderAll(picker);
    expect(afterHit.text).toContain('needle-target');
    // 再输不存在词：翻完后显「无匹配会话——已搜完全部」
    picker.handleEvent(k('x'));
    expect(renderAll(picker).text).toContain('无匹配会话——已搜完全部');
  });

  it('PgDn 越界挂目标：落位超已载末行触发续页，回包后自动补步到目标', async () => {
    const page1 = Array.from({ length: 6 }, (_, i) => row({ id: `p1-${i}-000000`, title: `会话${i}` }));
    const page2 = Array.from({ length: 6 }, (_, i) => row({ id: `p2-${i}-000000`, title: `会话${i + 6}` }));
    const onLoadMore = vi.fn(async () => ({ rows: page2, nextCursor: null }));
    const onSelect = vi.fn();
    const picker = new SessionPicker({
      sessions: page1,
      onSelect,
      onExit: () => {},
      onLoadMore,
      moreCursor: 'c1',
      density: 'dense',
    });
    // height=13 → 固定铬 7 → listRows=6（6 条 dense 恰满窗、无溢出边行，visibleCardCapacity=6）
    // cursor=3，PgDn 步进 6 → target=9 >= 6 → 停末行并挂目标触发续页，回包后落 index 9 (page2[3])
    renderAll(picker, 80, 13);
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('pagedown'));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('p2-3-000000'); // index 9 = page2[3]
  });

  it('视口未填满自动补页（帽 3 页）+ 续页失败内联错误「无法加载更多会话」且清 moreCursor 不再重试', async () => {
    let calls = 0;
    const onLoadMore = vi.fn(async () => {
      calls += 1;
      return { rows: [row({ id: `auto-${calls}-0000`, title: `自动${calls}` })], nextCursor: `c${calls + 1}` };
    });
    const picker = new SessionPicker({
      sessions: [row({ id: 'init-0000000', title: '初始' })],
      onSelect: () => {},
      onExit: () => {},
      onLoadMore,
      moreCursor: 'c1',
      density: 'dense',
    });
    for (let i = 0; i < 6; i++) {
      renderAll(picker, 80, 26); // 列表区充裕，一直未填满
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(calls).toBe(3); // 帽 3 页停

    // 续页 reject → 内联错误「无法加载更多会话」+ 下一按键清除
    const failPicker = new SessionPicker({
      sessions: [row({ id: 'f1-00000000', title: '甲' })],
      onSelect: () => {},
      onExit: () => {},
      onLoadMore: async () => {
        throw new Error('磁盘只读');
      },
      moreCursor: 'c1',
      density: 'dense',
    });
    renderAll(failPicker, 80, 20);
    await Promise.resolve();
    await Promise.resolve();
    const errFrame = renderAll(failPicker, 80, 20);
    expect(errFrame.text).toContain('无法加载更多会话');
    failPicker.handleEvent(k('down'));
    expect(renderAll(failPicker, 80, 20).text).not.toContain('无法加载更多会话');
  });

  it('R175 sessions-082 损坏标：corrupted=true 行显 dim「已损坏」标不移除；R183 裸 d/a/s 归搜索输入不触发删除/归档/切视图', () => {
    const onDelete = vi.fn(async () => ({ status: 'deleted' as const }));
    const onArchive = vi.fn(async () => ({ status: 'archived' as const }));
    const onSwitchView = vi.fn(async () => ({ rows: [], nextCursor: null, total: 0 }));
    const picker = new SessionPicker({
      sessions: [row({ id: 'bad111111111', title: '坏会话', corrupted: true })],
      onSelect: () => {},
      onExit: () => {},
      onDelete,
      onArchive,
      onSwitchView,
    });
    const frame = renderAll(picker, 80, 18);
    expect(frame.text).toContain('坏会话');
    expect(frame.text).toContain('已损坏');
    // R183：列表态裸 d / a / s 全部归搜索输入，不触发删除/归档/视图切换
    picker.handleEvent(k('d'));
    picker.handleEvent(k('a'));
    picker.handleEvent(k('s'));
    expect(onDelete).not.toHaveBeenCalled();
    expect(onArchive).not.toHaveBeenCalled();
    expect(onSwitchView).not.toHaveBeenCalled();
    expect(renderAll(picker, 80, 18).text).toContain('搜索: das');
  });

  it('[丙 M2] R175 搜索扫描帽 1000 双分支：有 moreCursor 返「已搜前 1000 条，可能还有」；无 moreCursor 返「已搜完全部 1000 条」', () => {
    const thousand = Array.from({ length: 1000 }, (_, i) => row({ id: `cap-${i}-000000`, title: `记录${i}` }));
    // 分支 1：已满 1000 条且 moreCursor !== null（非加载中）→ 停在扫描帽，不得永显「搜索中…」
    const capped = new SessionPicker({
      sessions: thousand,
      onSelect: () => {},
      onExit: () => {},
      onLoadMore: vi.fn(async () => ({ rows: [], nextCursor: null })),
      moreCursor: 'c-more',
      density: 'dense',
    });
    capped.handleEvent(k('z')); // 零命中，已达 SEARCH_SCAN_CAP，不再拉页
    const cappedText = renderAll(capped, 80, 18).text;
    expect(cappedText).toContain('无匹配会话——已搜前 1000 条，可能还有');
    expect(cappedText).not.toContain('搜索中…');

    // 分支 2：恰 1000 条但 moreCursor === null（已全库扫完）→ 返「已搜完全部 1000 条」，不误报「可能还有」
    const exhausted = new SessionPicker({
      sessions: thousand,
      onSelect: () => {},
      onExit: () => {},
      onLoadMore: vi.fn(async () => ({ rows: [], nextCursor: null })),
      moreCursor: null,
      density: 'dense',
    });
    exhausted.handleEvent(k('z'));
    const exhaustedText = renderAll(exhausted, 80, 18).text;
    expect(exhaustedText).toContain('无匹配会话——已搜完全部 1000 条');
    expect(exhaustedText).not.toContain('可能还有');
  });

  it('[丙 M3] R157 listActionOf 接入：ctrl+n/ctrl+p 移焦（裸 j/k 留搜索 query）+ ctrl+h/ctrl+l 切换工具栏控件值', async () => {
    const items = [
      row({ id: 'nav-0-000000', title: '甲' }),
      row({ id: 'nav-1-000000', title: '乙' }),
      row({ id: 'nav-2-000000', title: '丙' }),
    ];
    const reloads: UiSessionListQuery[] = [];
    const onSelect = vi.fn();
    const picker = new SessionPicker({
      sessions: items,
      onSelect,
      onExit: () => {},
      onReload: async (q) => {
        reloads.push(q);
        return { rows: items, nextCursor: null, total: items.length };
      },
      density: 'dense',
    });
    renderAll(picker, 100, 20);
    // ctrl+n 下移两步 → 丙；ctrl+p 上移一步 → 乙
    picker.handleEvent(k('n', { ctrl: true }));
    picker.handleEvent(k('n', { ctrl: true }));
    picker.handleEvent(k('p', { ctrl: true }));
    // ctrl+l / ctrl+h 切换工具栏聚焦控件（缺省 Filter: cwd ↔ all）
    picker.handleEvent(k('l', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(reloads[0]?.scope).toBe('all');
    picker.handleEvent(k('h', { ctrl: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(reloads[1]?.scope).toBe('cwd');
    // 裸 j / k 仍进搜索 query，不挪动光标
    picker.handleEvent(k('j'));
    picker.handleEvent(k('k'));
    expect(renderAll(picker, 100, 20).text).toContain('搜索: jk');
    // 清空搜索后用 ctrl+n 下移到乙并回车确认选定
    picker.handleEvent(k('escape'));
    picker.handleEvent(k('n', { ctrl: true }));
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('nav-1-000000');
  });

  it('[丙 M7] R174/R175 变高卡片 PgDn/PgUp 按实际可见卡片数步进：80×24 normal 首屏 6 张按 PgDn 精确落第 6 张（不跳 6..13）', () => {
    const twenty = Array.from({ length: 20 }, (_, i) =>
      row({ id: `card-${String(i).padStart(2, '0')}-0000`, title: `卡片${i}` }),
    );
    const onSelect = vi.fn();
    const picker = new SessionPicker({
      sessions: twenty,
      onSelect,
      onExit: () => {},
      density: 'normal',
    });
    // 80×24：chrome 7 + gaps 3 = 10 → listRows = 14；有下溢出边行留 1 行 → 可用 13 行 → 两行卡片首屏 6 张（0..5）
    const firstFrame = renderAll(picker, 80, 24);
    expect(firstFrame.text).toContain('卡片0');
    expect(firstFrame.text).toContain('卡片5');
    expect(firstFrame.text).not.toContain('卡片6');
    // PgDn 精确落到索引 6（不按 viewportHeight=14 跳到 14 越过 6..13）
    picker.handleEvent(k('pagedown'));
    const afterPgDn = renderAll(picker, 80, 24);
    expect(afterPgDn.text).toContain('7/20');
    // PgUp 精确回退到索引 0
    picker.handleEvent(k('pageup'));
    expect(renderAll(picker, 80, 24).text).toContain('1/20');
    // 再按一次 PgDn 并回车确认选定 card-06-0000
    picker.handleEvent(k('pagedown'));
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('card-06-0000');
  });

  it('[丙 M7] R175 变高卡片近底预取按窗口尾下标 lastWindowEnd 判定（12 张 normal 卡片首屏仅 3 张时不误触发预取）', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => row({ id: `nv-${i}-000000`, title: `卡片${i}` }));
    const onLoadMore = vi.fn(async () => ({ rows: [], nextCursor: null }));
    const picker = new SessionPicker({
      sessions: twelve,
      onSelect: () => {},
      onExit: () => {},
      onLoadMore,
      moreCursor: 'c1',
      density: 'normal',
    });
    // 60×18：listRows=7，下溢出边行占 1 行 → 可用 6 行 → 仅显 3 张两行卡片（win.end=3，距底 12-3=9 > 5）
    renderAll(picker, 60, 18);
    picker.handleEvent(k('down'));
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('[丙 M8] R157/S04 粘贴追加到非空查询补空格（foo + paste "bar" → "foo bar"；尾已有空格不双补）', () => {
    const picker = new SessionPicker({
      sessions: [row({ id: 'ps1-00000000', title: 'foo bar baz' })],
      onSelect: () => {},
      onExit: () => {},
    });
    for (const ch of 'foo') picker.handleEvent(k(ch));
    picker.handleEvent({ kind: 'paste', text: '  bar\n' });
    expect(renderAll(picker, 80, 18).text).toContain('搜索: foo bar');
    // 末尾已有空格时不再双补
    picker.handleEvent(k('space'));
    picker.handleEvent({ kind: 'paste', text: 'baz' });
    expect(renderAll(picker, 80, 18).text).toContain('搜索: foo bar baz');
    // 纯空白粘贴不补尾空格
    picker.handleEvent({ kind: 'paste', text: '   \n\t ' });
    expect(renderAll(picker, 80, 18).text).toContain('搜索: foo bar baz');
    expect(renderAll(picker, 80, 18).text).not.toContain('搜索: foo bar baz ');
  });

  it('[丙 N9] detailLines 纯量高不触发 scheduleFrame；仅 renderSession 实际写出加载行时调度帧', () => {
    const scheduleFrame = vi.fn();
    const picker = new SessionPicker({
      sessions: [row({ id: 'ld1-00000000', title: '加载中会话' })],
      onSelect: () => {},
      onExit: () => {},
      onPreview: () => new Promise(() => {}), // 保持 loading 态
      now: () => 1000,
      animationsEnabled: true,
      scheduleFrame,
    });
    // 展开首行进入 loading 态
    picker.handleEvent(k('e', { ctrl: true }));
    scheduleFrame.mockClear();
    // 纯量高 measure() 不得有 scheduleFrame 副作用
    picker.measure(80);
    expect(scheduleFrame).not.toHaveBeenCalled();
    // 极矮视口（加载行被截断未写出）亦不得触发 scheduleFrame
    renderAll(picker, 80, 5);
    expect(scheduleFrame).not.toHaveBeenCalled();
    // 足够高的视口实际写出加载行 → 触发一次 scheduleFrame
    renderAll(picker, 80, 24);
    expect(scheduleFrame).toHaveBeenCalledTimes(1);
  });
});
