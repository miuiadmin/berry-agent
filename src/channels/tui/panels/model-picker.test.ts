/**
 * /model 模型选择器测试（B8 迁建 `ListSelectionView`——设计稿 §5.4 / §10 B8；
 * 07 篇 L211 R165–R169 + L336 R166/R167）：
 * - 无 `◆` 头符、标题「切换模型」+ 副标题「N 个模型」+ headerGap 1；
 * - provider 分组头（无编号、不可停光标）+ 编号沟槽 + ` (current)` + 初始预选 current；
 * - `OnDemand('/')` 按需搜索：未激活编号在场、按 `1` 直达首模型；按 `/` 去编号、
 *   搜索行在场、保留原选中、空结果 Enter 取消、`normalizePastedQuery` 粘贴规范化、
 *   Esc 退搜索再 Esc 关面板；
 * - `s` 会话级次要动作（`onSelectSession`、不触发 `onSelect`、页脚自动拼 `s 仅本会话`）；
 * - 8 行帽 + 上下指示位恒预留、`notice` 迁页脚 note 位、选中行整行底色填充。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import { MODEL_ROWS_CAP_MAX, MODEL_ROWS_CAP_MIN, ModelPicker, modelPickerRowCap } from './model-picker.js';
import type { ModelPickerOptions } from './model-picker.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';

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

/** text 事件夹具（kitty 打字轨） */
const t = (text: string): InputEvent => ({ kind: 'text', text }) as InputEvent;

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

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

function dumpLines(picker: ModelPicker, width = 80, height?: number): { grid: CellGrid; lines: string[] } {
  const h = height ?? picker.measure(width);
  const grid = new CellGrid(width, h);
  picker.render(grid, { row: 0, col: 0, width, height: h });
  return { grid, lines: Array.from({ length: h }, (_, r) => readRow(grid, r, width)) };
}

/** 测试条目（三 provider 分组——tui-entry 装配位同构展开形） */
const TEST_ENTRIES: readonly { spec: string; provider: string; model: string; description?: string }[] = [
  { spec: 'zai/glm-5', provider: 'zai', model: 'glm-5', description: '128K 上下文 · 支持思考' },
  { spec: 'zai/glm-4.5', provider: 'zai', model: 'glm-4.5', description: '128K 上下文' },
  { spec: 'openrouter/glm-fast', provider: 'openrouter', model: 'glm-fast', description: '64K 上下文' },
  { spec: 'my-gw/gw-large', provider: 'my-gw', model: 'gw-large', description: 'gw.example.test' },
];

function makePicker(overrides: Partial<ModelPickerOptions> = {}) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const onQuit = vi.fn();
  const picker = new ModelPicker({
    entries: TEST_ENTRIES,
    current: 'zai/glm-5',
    onSelect,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    onInterrupt,
    onQuit,
    ...overrides,
  });
  return { picker, onSelect, onExit, onInterrupt, onQuit };
}

describe('ModelPicker 呈现（B8 迁建 ListSelectionView）', () => {
  it('标题副标题（无 ◆）+ provider 分组头（无编号）+ 编号模型条目 + 描述列 + 底行键路提示', () => {
    const { picker } = makePicker();
    const { lines } = dumpLines(picker, 80);
    expect(lines[0]).toBe('切换模型');
    expect(lines[0]).not.toContain('◆');
    expect(lines[1]).toBe('4 个模型');
    expect(lines[2]).toBe(''); // headerGap = 1
    expect(lines.some((l) => l.includes('── zai ──') && !/\d\./.test(l))).toBe(true);
    expect(lines.some((l) => l.startsWith('› 1. zai/glm-5 (current)') && l.includes('128K 上下文'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  2. zai/glm-4.5'))).toBe(true);
    expect(lines.some((l) => l.includes('── openrouter ──'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  3. openrouter/glm-fast'))).toBe(true);
    expect(lines.some((l) => l.includes('── my-gw ──'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  4. my-gw/gw-large') && l.includes('gw.example.test'))).toBe(true);
    expect(lines[lines.length - 1]).toContain('/ 搜索');
  });

  it('当前模型 ` (current)` 后缀 + 初始预选 current 行（● 退役，R165/R167）', () => {
    const { picker } = makePicker({ current: 'openrouter/glm-fast' });
    const { lines } = dumpLines(picker, 80);
    expect(lines.some((l) => l.includes('●'))).toBe(false);
    expect(lines.some((l) => l.startsWith('› 3. openrouter/glm-fast (current)'))).toBe(true);
    expect(lines.some((l) => l.startsWith('  1. zai/glm-5'))).toBe(true);
  });

  it('在选行填充形（R29/spec-14 + Panel 面）：整行 bg 填充 + fg 可读色 + bold；16 档回退 inverse', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const { grid, lines } = dumpLines(makePicker({ theme: tc }).picker, 80);
    const activeRow = lines.findIndex((l) => l.trimStart().startsWith('› 1. zai/glm-5'));
    expect(activeRow).toBeGreaterThan(0);
    // Panel surface inset(左2/右2) → 内容列 [2, 78)
    expect(grid.getCell(activeRow, 2)?.grapheme).toBe('›');
    for (let c = 2; c < 78; c++) expect(grid.getCell(activeRow, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(activeRow, 2)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(activeRow, 2)?.style?.bold).toBe(true);
    // 16 档回退 inverse + bold
    const { grid: grid16, lines: lines16 } = dumpLines(makePicker().picker, 80);
    const row16 = lines16.findIndex((l) => l.startsWith('› 1. zai/glm-5'));
    expect(grid16.getCell(row16, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(row16, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(row16, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(row16, 79)?.style?.inverse).toBe(true);
  });

  it('窄窗（宽 56）SelectedBelowWhenNarrow{24}：所选模型描述落至页脚说明位并与 notice 并显、名称与头尾不越窗', () => {
    const NOTICE = '仅显示已配置渠道的模型——/setup 添加渠道';
    const { picker } = makePicker({
      notice: NOTICE,
      onSelectSession: () => {},
      entries: [
        {
          spec: 'anthropic/claude-sonnet-4-6-very-long',
          provider: 'anthropic',
          model: 'claude-sonnet-4-6-very-long',
          description: '1M 上下文 · 支持思考',
        },
        { spec: 'zai/glm-5', provider: 'zai', model: 'glm-5', description: '128K 上下文' },
      ],
      current: 'anthropic/claude-sonnet-4-6-very-long',
    });
    const { lines } = dumpLines(picker, 56);
    for (const line of lines) expect(stringWidth(line)).toBeLessThanOrEqual(56);
    expect(lines.some((l) => l.includes('anthropic/claude-sonnet-4-6-very-long'))).toBe(true);
    // 描述列余宽 < 24：所选条目描述折至列表底部说明位，且位于视图 notice 之上、不覆盖 notice
    const descIdx = lines.findIndex((l) => l.includes('1M 上下文 · 支持思考'));
    const noticeIdx = lines.findIndex((l) => l.includes(NOTICE));
    expect(descIdx).toBeGreaterThan(0);
    expect(noticeIdx).toBeGreaterThan(descIdx);
    // 56 列窄窗页脚优先级整段让位：保住 enter / esc / s 仅本会话
    const footer = lines[lines.length - 1]!;
    expect(footer).toContain('enter 选定（记为默认）');
    expect(footer).toContain('esc 返回');
    expect(footer).toContain('s 仅本会话');
  });
});

describe('ModelPicker 按需搜索 OnDemand("/") 与粘贴规范化（R166 / R167）', () => {
  it('未激活时编号在场 + 按 1 直达首模型；按 / 后出搜索行且去编号、1 入词、Esc 退搜索再 Esc 关面板', () => {
    const { picker, onSelect, onExit } = makePicker({ current: 'openrouter/glm-fast' });
    expect(picker.presentation()).toBe('inline');
    const initial = dumpLines(picker, 80).lines;
    expect(initial.some((l) => l.startsWith('  1. zai/glm-5'))).toBe(true);
    expect(initial.some((l) => l.startsWith('› 3. openrouter/glm-fast (current)'))).toBe(true);

    // 按 `/` 进入按需搜索：编号消失、搜索行在场、按 `1` 入查询不选定
    picker.handleEvent(t('/'));
    const searching = dumpLines(picker, 80).lines;
    expect(searching.some((l) => l.includes('搜索 ›'))).toBe(true);
    expect(searching.some((l) => l.startsWith('  1.'))).toBe(false);
    picker.handleEvent(t('1'));
    expect(onSelect).not.toHaveBeenCalled();

    // 首次 Esc 仅退搜索不关面板，编号恢复
    picker.handleEvent(k('escape'));
    expect(onExit).not.toHaveBeenCalled();
    expect(picker.completion()).toBe('active');
    expect(dumpLines(picker, 80).lines.some((l) => l.includes('1. zai/glm-5'))).toBe(true);

    // 再次 Esc 关面板
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(picker.completion()).toBe('cancelled');

    // 未激活搜索时按 `1` 直接选定首模型（key 与 text 双轨）
    const pKey = makePicker({ current: 'openrouter/glm-fast' });
    pKey.picker.handleEvent(k('1'));
    expect(pKey.onExit).toHaveBeenCalledTimes(1);
    expect(pKey.onSelect).toHaveBeenCalledWith('zai/glm-5');

    const pText = makePicker({ current: 'openrouter/glm-fast' });
    pText.picker.handleEvent(t('1'));
    expect(pText.onExit).toHaveBeenCalledTimes(1);
    expect(pText.onSelect).toHaveBeenCalledWith('zai/glm-5');
  });

  it('搜索态打字过滤（key 轨 + kitty text 轨 + 多字符 chunk）+ backspace 删词 + q 仅在非搜索态退出', () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(t('/'));
    picker.handleEvent(k('g'));
    picker.handleEvent(t('w'));
    let lines = dumpLines(picker, 80).lines;
    expect(lines.some((l) => l.includes('搜索 › gw'))).toBe(true);
    expect(lines.some((l) => l.includes('my-gw/gw-large'))).toBe(true);
    expect(lines.some((l) => l.includes('zai/glm-5'))).toBe(false);
    // 搜索态 q 入查询不退出
    picker.handleEvent(t('q'));
    expect(onExit).not.toHaveBeenCalled();
    expect(dumpLines(picker, 80).lines.some((l) => l.includes('无匹配模型'))).toBe(true);
    // backspace 删词回退
    picker.handleEvent(k('backspace'));
    lines = dumpLines(picker, 80).lines;
    expect(lines.some((l) => l.includes('my-gw/gw-large'))).toBe(true);
    // Esc 退出搜索后 q 恢复退出捷键
    picker.handleEvent(k('escape'));
    picker.handleEvent(t('q'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('过滤保留原选中 + 空结果 Enter 取消 + normalizePastedQuery 粘贴规范化', () => {
    const { picker } = makePicker({ current: 'openrouter/glm-fast' });
    picker.handleEvent(t('/'));
    picker.handleEvent({ kind: 'paste', text: '  fast \n ' } as InputEvent);
    const lines = dumpLines(picker, 80).lines;
    expect(lines.some((l) => l.includes('搜索 › fast'))).toBe(true);
    expect(lines.some((l) => l.startsWith('› openrouter/glm-fast (current)'))).toBe(true);
    // 纯空白粘贴零效果
    picker.handleEvent({ kind: 'paste', text: '   \n  ' } as InputEvent);
    expect(dumpLines(picker, 80).lines.some((l) => l.includes('搜索 › fast'))).toBe(true);

    // 空结果 Enter 关面板且零 onSelect
    const p2 = makePicker();
    p2.picker.handleEvent(t('/'));
    p2.picker.handleEvent({ kind: 'paste', text: '  foo \n bar  ' } as InputEvent);
    expect(dumpLines(p2.picker, 80).lines.some((l) => l.includes('搜索 › foo bar'))).toBe(true);
    p2.picker.handleEvent(k('enter'));
    expect(p2.onExit).toHaveBeenCalledTimes(1);
    expect(p2.onSelect).not.toHaveBeenCalled();
    expect(p2.picker.completion()).toBe('cancelled');
  });

  it('搜索态 list 键面：ctrl+n/ctrl+j 下移、ctrl+p/ctrl+k 上移，裸 j/k 在非搜索态导航、搜索态入词', () => {
    const { picker, onSelect } = makePicker({ current: 'zai/glm-5' });
    picker.handleEvent(k('n', { ctrl: true })); // 0 → 1
    picker.handleEvent(k('j', { ctrl: true })); // 1 → 2
    picker.handleEvent(k('p', { ctrl: true })); // 2 → 1
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('zai/glm-4.5');

    // 搜索态裸 k 入词
    const { picker: p2 } = makePicker();
    p2.handleEvent(t('/'));
    p2.handleEvent(t('k'));
    expect(dumpLines(p2, 80).lines.some((l) => l.includes('搜索 › k'))).toBe(true);
  });
});

describe('ModelPicker `s` 仅本会话次要动作 + 选定/退出序律（R167 / R169）', () => {
  it('s 键调用 onSelectSession（先收层再回调）、不触发 onSelect，页脚自动拼 `s 仅本会话`', () => {
    const order: string[] = [];
    const onSelectSession = vi.fn(() => order.push('session'));
    const onSelect = vi.fn(() => order.push('default'));
    const onExit = vi.fn(() => order.push('exit'));
    const { picker } = makePicker({
      current: 'openrouter/glm-fast',
      onSelect,
      onSelectSession,
      onExit,
    });
    const lines = dumpLines(picker, 100).lines;
    const footer = lines[lines.length - 1]!;
    expect(footer).toContain('enter 选定（记为默认）');
    expect(footer).toContain('s 仅本会话');
    picker.handleEvent(t('s'));
    expect(order).toEqual(['exit', 'session']);
    expect(onSelectSession).toHaveBeenCalledWith('openrouter/glm-fast');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('enter 选定：先收层再回调（序律）+ spec 全形回传；搜索态 enter 选定过滤项', () => {
    const order: string[] = [];
    const onExit = vi.fn(() => order.push('exit'));
    const onSelect = vi.fn(() => order.push('select'));
    const { picker } = makePicker({ current: 'zai/glm-5', onExit, onSelect });
    picker.handleEvent(k('down'));
    picker.handleEvent(k('enter'));
    expect(order).toEqual(['exit', 'select']);
    expect(onSelect).toHaveBeenCalledWith('zai/glm-4.5');

    const p2 = makePicker();
    p2.picker.handleEvent(t('/'));
    p2.picker.handleEvent(t('gw'));
    p2.picker.handleEvent(k('enter'));
    expect(p2.onSelect).toHaveBeenCalledWith('my-gw/gw-large');
  });

  it('Ctrl+C 退出选择器不打断（R26）/ Ctrl+D 先收层再退柄 / 闭锁单次 / 滚轮 ±3 行', () => {
    const { picker, onInterrupt, onExit, onQuit } = makePicker();
    picker.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(onQuit).not.toHaveBeenCalled();
    picker.handleEvent(k('enter'));
    expect(onExit).toHaveBeenCalledTimes(1);

    const fresh = makePicker();
    fresh.picker.handleEvent(k('d', { ctrl: true }));
    expect(fresh.onExit).toHaveBeenCalledTimes(1);
    expect(fresh.onQuit).toHaveBeenCalledTimes(1);

    const wheeled = makePicker({ current: 'zai/glm-5' });
    wheeled.picker.handleEvent(wheel('wheel-down'));
    wheeled.picker.handleEvent(k('enter'));
    expect(wheeled.onSelect).toHaveBeenCalledWith('my-gw/gw-large');
  });

  it('过滤态首项 wheel-up / 末项 wheel-down 夹止不环绕跳端（甲 F3）', () => {
    const targetEntries = [
      { spec: 'a/alpha', provider: 'a', model: 'alpha' },
      { spec: 'b/target-1', provider: 'b', model: 'target-1' },
      { spec: 'c/gamma', provider: 'c', model: 'gamma' },
      { spec: 'd/target-2', provider: 'd', model: 'target-2' },
      { spec: 'e/epsilon', provider: 'e', model: 'epsilon' },
    ];
    const { picker, onSelect } = makePicker({ entries: targetEntries, current: 'b/target-1' });
    picker.handleEvent(t('/'));
    picker.handleEvent(t('target'));
    const selected = (): string => dumpLines(picker, 80).lines.find((l) => l.startsWith('›')) ?? '';
    expect(selected()).toContain('b/target-1');
    picker.handleEvent(wheel('wheel-up')); // 首可见项上滚不环绕跳 d/target-2
    expect(selected()).toContain('b/target-1');
    picker.handleEvent(wheel('wheel-down')); // 下滚至末可见项 d/target-2
    expect(selected()).toContain('d/target-2');
    picker.handleEvent(wheel('wheel-down')); // 末可见项下滚不环绕跳 b/target-1
    expect(selected()).toContain('d/target-2');
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('d/target-2');
  });
});

describe('ModelPicker 8 行帽、指示位恒预留与 notice 迁页脚 note 位（R168）', () => {
  const MANY = Array.from({ length: 12 }, (_, i) => ({
    spec: i < 6 ? `p1/m${i}` : `p2/n${i - 6}`,
    provider: i < 6 ? 'p1' : 'p2',
    model: i < 6 ? `m${i}` : `n${i - 6}`,
    description: '128K 上下文',
  }));

  it('12 条目受 8 行帽约束，上下指示位恒预留，滚动全程面板高度稳定', () => {
    const { picker } = makePicker({ entries: MANY, current: 'p1/m0' });
    const h0 = picker.measure(80);
    const topLines = dumpLines(picker, 80).lines;
    expect(topLines.some((l) => l.includes('↓') && l.includes('更多'))).toBe(true);
    const visibleModels = topLines.filter((l) => /p[12]\/[mn]\d+/.test(l));
    expect(visibleModels.length).toBeLessThanOrEqual(8);

    picker.handleEvent(k('end'));
    expect(picker.measure(80)).toBe(h0); // 指示位恒预留，滚动不跳高
    const endLines = dumpLines(picker, 80).lines;
    expect(endLines.some((l) => l.includes('↑') && l.includes('更多'))).toBe(true);
    expect(endLines.some((l) => l.startsWith('›') && l.includes('p2/n5'))).toBe(true);
  });

  it('notice 在场：头部保留标题+副标题，指路与 BERRY_AGENT_MODEL 逃生口迁页脚 note 位', () => {
    const NOTICE = '仅显示已配置渠道的模型——/setup 添加渠道';
    const { picker } = makePicker({ notice: NOTICE });
    const { lines } = dumpLines(picker, 90);
    expect(lines[0]).toBe('切换模型');
    expect(lines[1]).toBe('4 个模型');
    expect(lines.some((l) => l.includes(NOTICE) && l.includes('BERRY_AGENT_MODEL'))).toBe(true);
    // notice 缺席时不占 note 行
    const { picker: plain } = makePicker();
    expect(plain.measure(90)).toBeLessThan(picker.measure(90));
  });
});

describe('ModelPicker 贴底设置面板新契约（2026-12-13 设置选择器贴底化批）', () => {
  const MANY_24 = Array.from({ length: 24 }, (_, i) => ({
    spec: i < 12 ? `alpha/m-${i}` : `beta/n-${i - 12}`,
    provider: i < 12 ? 'alpha' : 'beta',
    model: i < 12 ? `m-${i}` : `n-${i - 12}`,
    description: i < 12 ? '128K 上下文' : '256K 上下文 · 支持思考',
  }));

  it('fixedSlot() 声明 settings-panel；modelPickerRowCap = clamp(floor(rows × 0.4), 8, 16) 且 setViewportRows 动态重算', () => {
    expect(MODEL_ROWS_CAP_MIN).toBe(8);
    expect(MODEL_ROWS_CAP_MAX).toBe(16);
    expect(modelPickerRowCap(16)).toBe(8);
    expect(modelPickerRowCap(20)).toBe(8);
    expect(modelPickerRowCap(24)).toBe(9);
    expect(modelPickerRowCap(30)).toBe(12);
    expect(modelPickerRowCap(40)).toBe(16);
    expect(modelPickerRowCap(60)).toBe(16);
    expect(modelPickerRowCap(0)).toBe(8);
    expect(modelPickerRowCap(Number.NaN)).toBe(8);

    const { picker } = makePicker({ entries: MANY_24, current: 'alpha/m-0', viewportRows: 30 });
    expect(picker.presentation()).toBe('inline');
    expect(picker.fixedSlot()).toBe('settings-panel');
    // 30 行屏 → 行帽 12（含 1 个分组头 + 11 条模型）
    const rows30 = dumpLines(picker, 80).lines.filter((l) => /── alpha ──|alpha\/m-\d+|beta\/n-\d+/.test(l));
    expect(rows30).toHaveLength(12);
    // 在场期 resize 至 45 行 → 行帽升至 16
    picker.setViewportRows(45);
    const rows45 = dumpLines(picker, 80).lines.filter((l) => /── |alpha\/m-\d+|beta\/n-\d+/.test(l));
    expect(rows45).toHaveLength(16);
    // 在场期 resize 回 20 行 → 行帽缩回 8
    picker.setViewportRows(20);
    const rows20 = dumpLines(picker, 80).lines.filter((l) => /── |alpha\/m-\d+|beta\/n-\d+/.test(l));
    expect(rows20).toHaveLength(8);
  });

  it('在场期 resize 增高时窗顶回拉：选中末项（窗停尾段）后由 20 行增至 45 行，量高与实显条目由 8 实扩至 16（冷读第 1 轮清偿）', () => {
    const rowRe = /── |alpha\/m-\d+|beta\/n-\d+/;
    const { picker, onSelect } = makePicker({ entries: MANY_24, current: 'alpha/m-0', viewportRows: 20 });
    picker.handleEvent(k('end')); // 选中末项 beta/n-11 → 窗顶停在尾段、8 行帽下实显末尾 8 条
    const h20 = picker.measure(80);
    const tail = dumpLines(picker, 80).lines.filter((l) => rowRe.test(l));
    expect(tail).toHaveLength(8);
    expect(tail.at(-1)).toContain('beta/n-11');
    // 终端 20 行 → 45 行：行帽 8 → 16，窗顶回拉至 len − 帽——尾段 16 条实显（修前仍只画末尾 8 条）
    picker.setViewportRows(45);
    expect(picker.measure(80) - h20).toBe(8); // 修前：量高按旧窗 8 条计、增量为 0
    const grown = dumpLines(picker, 80).lines.filter((l) => rowRe.test(l));
    expect(grown).toHaveLength(16);
    expect(grown.at(-1)).toContain('beta/n-11');
    expect(grown.some((l) => l.includes('alpha/m-9'))).toBe(true);
    // 回拉窗顶不动选中：末项仍为选中行，Enter 选定即它
    picker.handleEvent(k('enter'));
    expect(onSelect).toHaveBeenCalledWith('beta/n-11');
  });

  it('超过 9 项整表去编号、不留编号槽宽且数字直达 1–9 关闭；≤ 9 项维持编号直达', () => {
    const { picker, onSelect } = makePicker({ entries: MANY_24, current: 'alpha/m-0', viewportRows: 30 });
    const { lines } = dumpLines(picker, 80);
    expect(lines.some((l) => l === '  ── alpha ──')).toBe(true);
    expect(lines.some((l) => l.startsWith('› alpha/m-0 (current)'))).toBe(true);
    expect(lines.some((l) => /^\s*[› ]\s*\d+\./.test(l))).toBe(false);
    // 数字直达关闭：按 2 不选定
    picker.handleEvent(t('2'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(picker.completion()).toBe('active');
  });

  it('搜索激活时仅保留含命中条目的最近前序 provider 分组头，全表零命中不留分组头', () => {
    const { picker } = makePicker({ entries: MANY_24, current: 'alpha/m-0', viewportRows: 30 });
    picker.handleEvent(t('/'));
    picker.handleEvent(t('beta'));
    const hit = dumpLines(picker, 80).lines;
    expect(hit.some((l) => l.includes('── beta ──'))).toBe(true);
    expect(hit.some((l) => l.includes('── alpha ──'))).toBe(false);
    expect(hit.some((l) => l.includes('beta/n-0'))).toBe(true);
    picker.handleEvent(t('zzzz'));
    const empty = dumpLines(picker, 80).lines;
    expect(empty.some((l) => l.includes('──'))).toBe(false);
    expect(empty.some((l) => l.includes('无匹配模型'))).toBe(true);
  });
});
