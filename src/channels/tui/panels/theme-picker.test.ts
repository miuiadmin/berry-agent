/**
 * /themes 主题切换副屏件测试（07 §4.1 R2 挂账解挂批 + 命令面增补批）：条目
 * 呈现（当前档 ● 标记 / 坏文件 ⚠ 标注）、键面（移动/翻页/home/end/enter 选定
 * 先收副屏再回调——SessionPicker 同序律）、退出族（q 双轨/esc/Ctrl+C 打断/
 * Ctrl+D 先收屏再退柄）、闭锁单次、空条目诚实形。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid, color256, colorRgb, colorRgbOf, stringWidth, type ColorValue } from '../../engine/index.js';
import { bandSwatchOf, previewThemeOf, ThemePicker, swatchOf } from './theme-picker.js';
import type { ThemePickEntry, ThemePickerOptions } from './theme-picker.js';
import { builtinPalette, DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import { overlayBoard } from '../theme/custom.js';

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

/** 条目夹具：内置三档 + 自定义两枚（其一坏文件） */
const ENTRIES: readonly ThemePickEntry[] = [
  { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false },
  { name: 'dark', detail: '内置暗色', broken: false },
  { name: 'light', detail: '内置亮色', broken: false },
  { name: 'my-theme', detail: '自定义（themes/<名>.json）', broken: false },
  { name: 'broken-one', detail: '自定义（themes/<名>.json）', broken: true },
];

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

function makePicker(overrides: Partial<ThemePickerOptions> = {}) {
  const onSelect = vi.fn();
  const onExit = vi.fn();
  const picker = new ThemePicker({
    entries: ENTRIES,
    current: 'dark',
    onSelect,
    onExit,
    sessionId: 'sess-abcdef1234567890',
    ...overrides,
  });
  return { picker, onSelect, onExit };
}

describe('ThemePicker 呈现', () => {
  it('头行计数 + 条目行（当前档 ● 标记 / 坏文件 ⚠ 标注）+ 底行提示', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 0, width)).toBe('◆ 主题切换 · 5 个主题');
    expect(readRow(grid, 1, width)).toContain('auto');
    // dark = 当前档——● 标记位（预选律 48C：现档行 = 初光标行——› 与 ● 同行）
    const darkRow = readRow(grid, 2, width);
    expect(darkRow.startsWith('› ●')).toBe(true);
    expect(darkRow).toContain('dark');
    // 坏文件条目——⚠ 标注
    expect(readRow(grid, 5, width)).toContain('⚠');
    expect(readRow(grid, grid.rows - 1, width)).toContain('enter 选定');
  });

  it('窄窗非条目行 … 收口（wf_3c8b00b8 组δ X-5 补漏）：头行/空条目行/底行 raw writeText 硬截断封堵（修前红）', () => {
    // 修前：头行/空条目行/底行 raw writeText 直写——窄窗越界静默吸收硬截断
    // 无提示（条目行走 fitRowSegments 有 …，非条目行是漏网面）
    const { picker } = makePicker();
    const width = 8; // 「（无条目）」10 列亦超——空条目行同红
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 0, width).endsWith('…')).toBe(true); // 头行（修前红位）
    expect(readRow(grid, grid.rows - 1, width).endsWith('…')).toBe(true); // 底行提示
    const { picker: empty } = makePicker({ entries: [] });
    const g2 = new CellGrid(width, empty.measure(width));
    empty.render(g2, { row: 0, col: 0, width, height: g2.rows });
    expect(readRow(g2, 1, width).endsWith('…')).toBe(true); // 空条目行同律
  });

  it('非当前档行首无 ●（光标 › 与当前标记分立）', () => {
    const { picker } = makePicker({ current: 'auto' });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 2, width).startsWith('  ●')).toBe(false); // dark 非当前（当前 auto 在行 1）
    expect(readRow(grid, 1, width)).toContain('›'); // 光标在首行（auto）
    expect(readRow(grid, 1, width)).toContain('●'); // auto 兼当前档——两标记同行
  });

  it('空条目 = 诚实空态行', () => {
    const { picker } = makePicker({ entries: [] });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 0, width)).toBe('◆ 主题切换 · 无条目');
    expect(readRow(grid, 1, width)).toContain('（无条目）');
  });

  it('height=2 极小窗：零内容行只头行+底行（守卫族语义——修前 viewHeight 下限 1，首内容行被底行覆写留残段红）', () => {
    // 手卷家族守卫统一锚（jobs/diff/rewind/theme/sandbox/thinking/model/
    // market/skills/session 十件同形收编——对齐 ScrollView 守卫族六件
    // debug/status/usage/help/guide/feedback：height=2 时零内容行，头行 +
    // 底行两行即全帧）。修前：Math.max(1, height-2) 强立 1 行内容——首内容行
    // 先写后又被底行提示覆写（右对齐 detail 段越提示行宽残留在帧上）
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, 2);
    picker.render(grid, { row: 0, col: 0, width, height: 2 });
    expect(readRow(grid, 0, width)).toBe('◆ 主题切换 · 5 个主题'); // 头行在场
    // 底行 = 键面提示独占整行（修前残留首条目右段「跟随终端明暗（自动检测）」红）
    expect(readRow(grid, 1, width)).toBe('↑↓ 移动 · enter 选定（立即生效并保存） · q/esc 返回 · ctrl+c 返回'); // R26：ctrl+c 返回段随增

    // 空条目同律：空态行不写（写了也被底行覆写留残段）
    const { picker: empty } = makePicker({ entries: [] });
    const g2 = new CellGrid(width, 2);
    empty.render(g2, { row: 0, col: 0, width, height: 2 });
    expect(readRow(g2, 1, width)).toBe('q/esc 返回 · ctrl+c 返回'); // 修前残留「（无条目）」尾段红
  });

  it('窄窗右段预算律：右段先按预算 … 截断再右对齐——负起列劈毁档名坏形封堵（修前红）', () => {
    // current:'auto' = 光标预选律（48 轮件 C）下保「光标在首行」前置——it 主旨
    // 是右段预算非光标位，预选面另锁（样例区 describe 预选 it）
    const { picker } = makePicker({ current: 'auto' });
    // 窗 20 < auto 行右段宽 27——修前 rightCol = 20-27 = -7：CellGrid 吸收负列
    // 首段后余段从行首覆写，光标标记与档名 'auto' 全毁（finding 实证坏形）
    const width = 20;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const line = readRow(grid, 1, width); // auto 行（光标行 + 最宽 detail）
    expect(line.startsWith('›')).toBe(true); // 行首光标标记不被右段尾覆写
    expect(line).toContain('auto'); // 档名存活（左段保留位 ≥ 半窗下限）
    expect(line).toContain('…'); // 右段按预算 … 收口（不再原宽右对齐）
    expect(stringWidth(line)).toBeLessThanOrEqual(width); // 行宽不越窗
  });
});

describe('ThemePicker 语义色样段（界面美化役 2026-10-01 美学批）', () => {
  it('内置 dark/light 档行尾画真色块（resolve 管线现算；R08 16 档 accent 缺席段诚实不画→三段）；auto/坏文件/未注入自定义诚实不画', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    // 期望色 = 复用 resolve 管线现算（accent/success/error/secondary 四段；accent 在
    // DEFAULT_THEME.depth=16 档合法缺席〔R08 回退终端缺省前景〕→ 无色可画段过滤）
    const dark = resolveTheme(builtinPalette('dark'), DEFAULT_THEME.depth);
    expect(dark.accent).toBeUndefined();
    const expected = [dark.accent, dark.success, dark.error, dark.secondary].filter((c) => c !== undefined);
    expect(expected).toHaveLength(3);
    expect(swatchOf(ENTRIES[1]!)).toEqual(expected); // 取值面：builtin 回退路径
    // 渲染面：dark 行（行 2）尾三列 ■ 逐块着色
    for (let i = 0; i < expected.length; i++) {
      const cell = grid.getCell(2, width - expected.length + i);
      expect(cell?.grapheme).toBe('■');
      expect(cell?.style?.fg).toEqual(expected[i]);
    }
    // 真彩档四段齐（accent #63A8F8 在场——R08）：swatchOf 随 depth 定段数
    expect(resolveTheme(builtinPalette('dark'), 'truecolor').accent).toEqual(colorRgbOf(0x63, 0xa8, 0xf8));
    // auto（探测依赖）/my-theme（未注入）/broken-one（坏文件）不画
    expect(swatchOf(ENTRIES[0]!)).toBeNull();
    expect(swatchOf(ENTRIES[3]!)).toBeNull();
    expect(swatchOf(ENTRIES[4]!)).toBeNull();
    expect(readRow(grid, 1, width)).not.toContain('■');
    expect(readRow(grid, 5, width)).not.toContain('■');
  });

  it('装配位注入色样优先（自定义板 resolve 后真色直用）；窄于色带+1 列整幅让给文本', () => {
    // ColorRgb 是品牌 hex 串（#rrggbb）——经 colorRgbOf 通道构造入 ColorValue 面
    const swatch: readonly ColorValue[] = [
      colorRgbOf(1, 2, 3),
      colorRgbOf(4, 5, 6),
      colorRgbOf(7, 8, 9),
      colorRgbOf(10, 11, 12),
    ];
    const { picker } = makePicker({ entries: [{ name: 'mine', detail: '自定义', broken: false, swatch }] });
    const width = 72;
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(grid.getCell(1, width - 1)?.grapheme).toBe('■');
    expect(grid.getCell(1, width - 1)?.style?.fg).toEqual(swatch[3]);
    expect(grid.getCell(1, width - 4)?.style?.fg).toEqual(swatch[0]);
    // 窄窗（宽 5 ≤ 色带 4 + 1 → 不留）：色样缺席、文本占满
    const narrow = new CellGrid(5, picker.measure(5));
    picker.render(narrow, { row: 0, col: 0, width: 5, height: narrow.rows });
    expect(readRow(narrow, 1, 5)).not.toContain('■');
  });
});

describe('ThemePicker 长清单滚动位置指示（界面美化役 2026-10-01 美学批）', () => {
  /** 八条目夹具（无色样——指示断言面纯净） */
  const MANY: readonly ThemePickEntry[] = Array.from({ length: 8 }, (_, i) => ({
    name: `t${i}`,
    detail: '档',
    broken: false,
  }));
  const paint = (picker: ThemePicker, height: number): CellGrid => {
    const width = 40;
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    return grid;
  };

  it('锚顶：无上指示、下指示「↓ N 更多」dim（视口 ≥3 行且溢出才立）', () => {
    const { picker } = makePicker({ entries: MANY });
    const grid = paint(picker, 5); // viewHeight 3、8 条溢出
    expect(readRow(grid, 1, 40)).toContain('t0'); // 首条目
    expect(readRow(grid, 2, 40)).toContain('t1');
    expect(readRow(grid, 3, 40)).toBe('↓ 6 更多'); // 8-2 实占
    expect(grid.getCell(3, 0)?.style?.dim).toBe(true); // dim 边行
    expect(readRow(grid, 1, 40)).not.toContain('更多'); // 锚顶无上指示
  });

  it('中部：上/下双指示 + 在选行夹在中间恒可见', () => {
    const { picker } = makePicker({ entries: MANY });
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down'));
    picker.handleEvent(k('down')); // 光标 t3
    const grid = paint(picker, 5);
    expect(readRow(grid, 1, 40)).toBe('↑ 3 更多');
    expect(readRow(grid, 2, 40).startsWith('›')).toBe(true); // 在选行 t3
    expect(readRow(grid, 2, 40)).toContain('t3');
    expect(readRow(grid, 3, 40)).toBe('↓ 4 更多');
  });

  it('到底：上指示「↑ N 更多」、下指示撤（窗贴尾）', () => {
    const { picker } = makePicker({ entries: MANY });
    picker.handleEvent(k('end'));
    const grid = paint(picker, 5);
    expect(readRow(grid, 1, 40)).toBe('↑ 7 更多');
    expect(readRow(grid, 2, 40)).toContain('t7');
    expect(readRow(grid, 3, 40)).not.toContain('更多'); // 贴尾无下指示
  });

  it('矮窗（视口 <3 行）不立指示——既有单条目窗形零漂', () => {
    const { picker } = makePicker({ entries: MANY });
    const grid = paint(picker, 4); // viewHeight 2
    expect(readRow(grid, 1, 40)).toContain('t0');
    expect(readRow(grid, 2, 40)).toContain('t1');
    expect(readRow(grid, 1, 40)).not.toContain('更多');
    expect(readRow(grid, 2, 40)).not.toContain('更多');
  });
});

describe("ThemePicker 复制主题名（56 轮件 3——'c' 双轨 + onCopy 注入缺席零行为变）", () => {
  /** 全高渲染夹具（底行提示断言面——measure 网格） */
  const paintFull = (picker: ThemePicker, width = 72): CellGrid => {
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    return grid;
  };

  it("key 轨 'c'：复制在选主题名（不退屏面板驻留）+ 跟随光标步进", () => {
    const onCopy = vi.fn();
    // current:'auto' = 预选律下保「初光标首位 auto」前置
    const { picker, onSelect, onExit } = makePicker({ current: 'auto', onCopy });
    expect(picker.handleEvent(k('c'))).toBe(true);
    expect(onCopy).toHaveBeenCalledWith('auto'); // 初光标 = 预选现档
    expect(onExit).not.toHaveBeenCalled(); // 复制不收副屏（连选连贴）
    expect(onSelect).not.toHaveBeenCalled(); // 与选定分立
    picker.handleEvent(k('down')); // → dark
    picker.handleEvent(k('c'));
    expect(onCopy).toHaveBeenLastCalledWith('dark'); // 复制名跟随光标
    expect(onExit).not.toHaveBeenCalled();
  });

  it("text 轨 'c'（kitty disambiguate 纯键打字）同复制——双轨同判据", () => {
    const onCopy = vi.fn();
    const { picker } = makePicker({ current: 'auto', onCopy });
    picker.handleEvent({ kind: 'text', text: 'c' } as InputEvent);
    expect(onCopy).toHaveBeenCalledWith('auto');
  });

  it('空条目 text 轨零动作（无条目可复制——key 轨同闸 entries.length > 0 块内）', () => {
    const onCopy = vi.fn();
    const { picker } = makePicker({ entries: [], onCopy });
    picker.handleEvent({ kind: 'text', text: 'c' } as InputEvent);
    expect(onCopy).not.toHaveBeenCalled();
  });

  it('onCopy 缺席：双轨零动作（注入缺席键无效零行为变）+ 底行提示不含复制段（缺席保持原形不虚报）', () => {
    const { picker, onExit } = makePicker({ current: 'auto' }); // 未注入 onCopy
    expect(picker.handleEvent(k('c'))).toBe(true); // 终局吞（模态独占）零动作
    expect(picker.handleEvent({ kind: 'text', text: 'c' } as InputEvent)).toBe(true);
    const hint = readRow(paintFull(picker), 12, 72); // 底行（measure 13 = 1+5+6+1）
    expect(hint).not.toContain('复制');
    expect(hint).toContain('q/esc 返回'); // 既有键段原形
    expect(onExit).not.toHaveBeenCalled();
  });

  it('onCopy 在场：底行提示含「c 复制名」段（键面诚实呈现——段序在选定段后、返回段前）', () => {
    const { picker } = makePicker({ current: 'auto', onCopy: vi.fn() });
    const hint = readRow(paintFull(picker), 12, 72);
    expect(hint).toContain('c 复制名');
    expect(hint.indexOf('c 复制名')).toBeGreaterThan(hint.indexOf('enter 选定')); // 段序锁
    expect(hint.indexOf('c 复制名')).toBeLessThan(hint.indexOf('q/esc 返回'));
  });
});

describe('ThemePicker 样例区即时预览（48 轮件 C——样例区随在选档换色）', () => {
  /** 全高渲染夹具：measure 网格（条目全量在场——无滚动指示扰位） */
  const paintFull = (picker: ThemePicker, width = 72): CellGrid => {
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    return grid;
  };
  /** 样例区标签行号（头行 1 + 条目全量 N 后——全高网格算术） */
  const labelRowOf = (entries: readonly unknown[]): number => 1 + entries.length;

  it('dark 在选（预选 current）：标签「预览 · dark」+ 用户行 accent 真色（resolve 管线现算）', () => {
    const { picker } = makePicker(); // current:'dark' 缺省——预选律开屏即 dark 在选
    const grid = paintFull(picker);
    const labelRow = labelRowOf(ENTRIES); // 6
    expect(readRow(grid, labelRow, 72)).toBe('◆ 预览 · dark');
    // 用户样例行（标签 +1）'› ' 前缀以在选档 accent 着色——真色断言（非 16 档名）
    const expected = resolveTheme(builtinPalette('dark'), DEFAULT_THEME.depth);
    const cell = grid.getCell(labelRow + 1, 0);
    expect(cell?.grapheme).toBe('›');
    expect(cell?.style?.fg).toEqual(expected.accent);
  });

  it('自定义 overlay 在选：样例以合成板着色（overlayBoard 后 accent 真值——非基板值）', () => {
    // overlay 值形 = loadCustomThemeColors 产物同源（parseColorValue hex 腿产
    // RgbChannels 对象——resolve 管线消费面；colorRgbOf hex 串是 swatch 直用面）
    const overlay = { accent: { r: 9, g: 8, b: 7 } };
    const entries: readonly ThemePickEntry[] = [
      { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false },
      { name: 'dark', detail: '内置暗色', broken: false },
      { name: 'mine', detail: '自定义（themes/<名>.json）', broken: false, overlay },
    ];
    const { picker } = makePicker({ entries }); // current:'dark' 预选 → down 到 mine
    picker.handleEvent(k('down'));
    const grid = paintFull(picker);
    const labelRow = labelRowOf(entries); // 4
    expect(readRow(grid, labelRow, 72)).toBe('◆ 预览 · mine');
    const expected = resolveTheme(overlayBoard(builtinPalette('dark'), overlay), DEFAULT_THEME.depth);
    const base = resolveTheme(builtinPalette('dark'), DEFAULT_THEME.depth);
    expect(expected.accent).not.toEqual(base.accent); // overlay 真改色（锁非恒真）
    expect(grid.getCell(labelRow + 1, 0)?.style?.fg).toEqual(expected.accent);
  });

  it('auto 在选：标签「预览缺席」+ 样例行维持基样（options.theme 注入基准——诚实缺席）', () => {
    const light = resolveTheme(builtinPalette('light'), DEFAULT_THEME.depth);
    const { picker } = makePicker({ current: 'auto', theme: light });
    const grid = paintFull(picker);
    const labelRow = labelRowOf(ENTRIES);
    const label = readRow(grid, labelRow, 72);
    expect(label).toContain('预览缺席');
    expect(label).toContain('跟随终端明暗'); // 缺席原因 = 条目右段单源（detail）
    // 双态行 '✓' 段维持基样 success（预览缺席不瞎猜——基样 = options.theme）
    expect(grid.getCell(labelRow + 4, 0)?.style?.fg).toEqual(light.success);
  });

  it('坏文件条目在选：同缺席锁（原因词「坏文件」）', () => {
    const { picker } = makePicker(); // 预选 dark → end 到 broken-one
    picker.handleEvent(k('end'));
    const grid = paintFull(picker);
    const label = readRow(grid, labelRowOf(ENTRIES), 72);
    expect(label).toContain('预览缺席');
    expect(label).toContain('坏文件');
  });

  it('光标移动样例随在选行变：dark → mine 标签换档名（值变锁）', () => {
    const entries: readonly ThemePickEntry[] = [
      { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false },
      { name: 'dark', detail: '内置暗色', broken: false },
      { name: 'mine', detail: '自定义（themes/<名>.json）', broken: false, overlay: { accent: { r: 9, g: 8, b: 7 } } },
    ];
    const { picker } = makePicker({ entries });
    const labelRow = labelRowOf(entries);
    expect(readRow(paintFull(picker), labelRow, 72)).toBe('◆ 预览 · dark'); // 初帧 = 预选现档
    picker.handleEvent(k('down'));
    expect(readRow(paintFull(picker), labelRow, 72)).toBe('◆ 预览 · mine'); // 值变
  });

  it('measure 增高锁：非空恰 +6（标签 1 + 样例 5）；空条目零增', () => {
    const { picker } = makePicker();
    expect(picker.measure(72)).toBe(13); // 1 + 5 + 6 + 1（修前 7——红锚）
    const { picker: empty } = makePicker({ entries: [] });
    expect(empty.measure(72)).toBe(3); // 空集不立样例区（既有 3 不变）
  });

  it('极小终端守卫（height=8 < 9）：样例区整区缺席零残段、底行仍恒在', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, 8);
    picker.render(grid, { row: 0, col: 0, width, height: 8 });
    for (let row = 1; row < 7; row++) {
      expect(readRow(grid, row, width)).not.toContain('预览'); // 样例区不写（零挤压残段）
    }
    expect(readRow(grid, 7, width)).toContain('enter 选定'); // 底行恒在（既有律）
  });

  it('光标预选 current（跟 codex initial_selected_idx）：开屏 › 与 ● 同行；不在清单 row 0 兜底', () => {
    const { picker } = makePicker(); // current:'dark'
    const grid = paintFull(picker);
    const row2 = readRow(grid, 2, 72);
    expect(row2.startsWith('›')).toBe(true); // 光标预选到现档行
    expect(row2).toContain('●'); // 两标记同行（现档 = 初光标）
    // current 不在清单 → findIndex -1 → 0 兜底（长清单族形）
    const MANY: readonly ThemePickEntry[] = [
      { name: 't0', detail: '档', broken: false },
      { name: 't1', detail: '档', broken: false },
    ];
    const { picker: alien } = makePicker({ entries: MANY }); // current 'dark' 不在
    expect(readRow(paintFull(alien), 1, 72).startsWith('›')).toBe(true);
  });
});

describe('ThemePicker 键面', () => {
  it('光标移动：down/up 单步环绕 + home/end 跳位（› 位随行——渲染面断言；挖掘 35 轮 B6）', () => {
    // current:'auto' = 预选律（48 轮件 C）下保「初光标首位 auto」前置
    const { picker } = makePicker({ current: 'auto' });
    const width = 72;
    const paint = (): CellGrid => {
      const grid = new CellGrid(width, picker.measure(width));
      picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
      return grid;
    };
    expect(readRow(paint(), 1, width).startsWith('›')).toBe(true); // 首位 auto
    picker.handleEvent(k('down'));
    expect(readRow(paint(), 2, width).startsWith('›')).toBe(true); // → dark
    picker.handleEvent(k('end'));
    expect(readRow(paint(), 5, width).startsWith('›')).toBe(true); // → 尾条目
    picker.handleEvent(k('down')); // 尾行再 down——单步环绕回首
    expect(readRow(paint(), 1, width).startsWith('›')).toBe(true);
    picker.handleEvent(k('up')); // 首行 up——单步环绕回尾
    expect(readRow(paint(), 5, width).startsWith('›')).toBe(true);
  });

  it('enter 选定：先收副屏（onExit）再回调（onSelect 名）——同序律；onExit 闭锁单次', () => {
    const calls: string[] = [];
    let exits = 0;
    // current:'auto' = 预选律（48 轮件 C）下保「down → dark」前置
    const { picker } = makePicker({
      current: 'auto',
      onSelect: (name) => calls.push(`select:${name}`),
      onExit: () => {
        exits += 1;
        calls.push('exit');
      },
    });
    picker.handleEvent(k('down')); // → dark（当前档再选 = 重落同档幂等）
    picker.handleEvent(k('enter'));
    expect(calls).toEqual(['exit', 'select:dark']);
    // onExit 闭锁（exit 收口单次）；onSelect 不经闭锁——SessionPicker 件族同律
    picker.handleEvent(k('q'));
    expect(exits).toBe(1);
    expect(calls).toEqual(['exit', 'select:dark']);
  });

  it('光标驱动滚动：光标滚出视口提窗（首行随窗换——渲染面断言）', () => {
    const { picker } = makePicker();
    const width = 72;
    const grid = new CellGrid(width, 4); // 头 + 2 行视口 + 提示（矮窗）
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid, 1, width)).toContain('auto'); // 首窗锚顶
    picker.handleEvent(k('end')); // 光标到尾——提窗
    const grid2 = new CellGrid(width, 4);
    picker.render(grid2, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid2, 1, width)).not.toContain('auto'); // 首行换（窗已提）
    expect(readRow(grid2, 2, width)).toContain('broken-one'); // 尾条目在窗内
    picker.handleEvent(k('home')); // 光标回首——压窗
    const grid3 = new CellGrid(width, 4);
    picker.render(grid3, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid3, 1, width)).toContain('auto'); // 回锚顶
  });

  it('首渲染前击键的过深视口在 render 回写真实窗高后回拉（maxOffset 上界）', () => {
    // 修前红实证位：面板打开后、首渲染前发 end——此时 viewportHeight 还是
    // 构造初值 1，offset 被夹到 cursor 4；首渲染回写真实窗高 2 后应回拉到
    // 「尾行恰贴窗底」位（maxOffset = 5-2 = 3）。修前无上界分支：cursor=4
    // 仍在 [4, 4+2) 窗内，offset=4 原样保持——首行 broken-one、第二行空窗。
    const { picker } = makePicker();
    const width = 72;
    picker.handleEvent(k('end')); // 首渲染前击键（陈窗高夹深位）
    const grid = new CellGrid(width, 4); // 头 + 2 行视口 + 提示
    picker.render(grid, { row: 0, col: 0, width, height: 4 });
    expect(readRow(grid, 1, width)).toContain('my-theme'); // 回拉后首行（offset=3）
    expect(readRow(grid, 2, width)).toContain('broken-one'); // 尾条目恰贴窗底
  });

  it('q 退出（key 轨 + text 轨两形）——闭锁单次', () => {
    const { picker, onExit } = makePicker();
    expect(picker.handleEvent(k('q'))).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
    picker.handleEvent({ kind: 'text', text: 'q' } as InputEvent);
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁
  });

  it('Esc 同 q 退出', () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C = 退出选择器不打断（R26 选择器族——退出选择器回原会话、不打断在飞 run（codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且留屏））', () => {
    const onInterrupt = vi.fn();
    const { picker, onExit } = makePicker({ onInterrupt });
    picker.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+D = 先收副屏再转退出柄（两柄都到、序 = exit 先）', () => {
    const calls: string[] = [];
    const { picker } = makePicker({
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    picker.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual(['exit', 'quit']);
  });

  it('未消费键终局吞（模态独占）', () => {
    const { picker } = makePicker();
    expect(picker.handleEvent(k('x'))).toBe(true);
  });

  it('空条目形：移动/enter 不动作（无条目可循），q 退出照常', () => {
    const { picker, onSelect, onExit } = makePicker({ entries: [] });
    expect(picker.handleEvent(k('down'))).toBe(true);
    expect(picker.handleEvent(k('enter'))).toBe(true);
    expect(onSelect).not.toHaveBeenCalled();
    picker.handleEvent(k('q'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('滚轮 = 光标 ±3 行（经既有夹取与视口跟随——↑↓ 同路；修前红：wheel 零动作）+ 空条目零动作吞', () => {
    // current:'auto' = 预选律（48 轮件 C）下保「初光标首位」前置
    const { picker, onSelect } = makePicker({ current: 'auto' });
    const width = 72;
    const paint = (): CellGrid => {
      const grid = new CellGrid(width, 4); // 头 + 2 行视口 + 提示（矮窗）
      picker.render(grid, { row: 0, col: 0, width, height: 4 });
      return grid;
    };
    expect(readRow(paint(), 1, width)).toContain('auto'); // 首窗锚顶
    picker.handleEvent(wheel('wheel-down')); // 光标 0 → 3（my-theme——夹取同 ↓×3）
    const grid = paint();
    expect(readRow(grid, 1, width)).toContain('light'); // 视口跟随提窗 offset 2——修前零动作红锚
    expect(readRow(grid, 1, width)).not.toContain('auto');
    expect(readRow(grid, 2, width)).toContain('›'); // 光标行（my-theme）在窗内末行
    expect(readRow(grid, 2, width)).toContain('my-theme');
    picker.handleEvent(wheel('wheel-up')); // 光标 3 → 0——回锚顶
    expect(readRow(paint(), 1, width)).toContain('auto');
    expect(onSelect).not.toHaveBeenCalled(); // 滚轮只挪光标不选定
    // 空条目滚轮零动作吞（不炸不动作）
    const empty = makePicker({ entries: [] });
    expect(empty.picker.handleEvent(wheel('wheel-down'))).toBe(true);
    expect(empty.onSelect).not.toHaveBeenCalled();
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
    const grid = paintSelectionFrame(makePicker({ theme: tc }).picker);
    // 色样带（右缘贴齐）：预览按 baseTheme.depth 解析（主题泳道二轮窄审 N-1 接线——此前
    // 选择器渲染调用未传色深、恒按 16 档三段）：真彩基样下五段（accent / warning 两段
    // 在场）+ 带格，列位按段数现算
    const swatch = swatchOf(ENTRIES[1]!, tc.depth)!; // 在选行 = 预选 current 'dark' 条目
    expect(swatch.length).toBe(5);
    const bandCol = 72 - swatch.length - 1; // 带格列（前景段之左）
    // 在选行（行 2）：首格 `›`；整行每格 bg = 填充（含右缘尾垫格与色样带五格——codex
    // 「bg 统一填充、各 span 保自身 fg」）、fg = 深藏青可读色（非 accent）、bold、
    // 无 inverse（修前红：fg accent 无 bg）。唯一例外 = 带格：语义底色优先于在选行填充
    // （R83 带样律）——N-1 接线后带格在生产可达，本断言自「全 72 格」收窄为「除带格外」
    expect(grid.getCell(2, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 72; c++) {
      if (c !== bandCol) expect(grid.getCell(2, c)?.style?.bg).toBe(tc.selectionBg);
    }
    expect(grid.getCell(2, 0)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(2, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(2, 0)?.style?.inverse).toBeUndefined();
    // 色样段：保语义前景色（不参与覆写）、携整行 bg
    for (let i = 0; i < swatch.length; i++) {
      expect(grid.getCell(2, 72 - swatch.length + i)?.style?.fg).toEqual(swatch[i]);
      expect(grid.getCell(2, 72 - swatch.length + i)?.style?.bg).toBe(tc.selectionBg);
    }
    // 带格：bg = 回退带 #444444（非 selectionBg）、fg = 回退前景 #EEEEEE
    const bandCell = grid.getCell(2, bandCol);
    expect(bandCell?.grapheme).toBe('■');
    expect(bandCell?.style?.bg).toBe(colorRgb('#444444'));
    expect(bandCell?.style?.fg).toBe(colorRgb('#eeeeee'));
    // 未选中行（行 3）：两空格缩进、无 bg、无 inverse
    expect(grid.getCell(3, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(3, 0)?.style?.bg).toBeUndefined();
    expect(grid.getCell(3, 0)?.style?.inverse).toBeUndefined();
    // 缺省 16 档主题：在选行回退 inverse + bold 到色样带前（col 0-68）；色样带三段（accent
    // 在 16 档合法缺席）语义前景不参与覆写、无带格
    const grid16 = paintSelectionFrame(makePicker({ theme: DEFAULT_THEME }).picker);
    expect(grid16.getCell(2, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(2, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(2, 0)?.style?.bold).toBe(true);
    const swatch16 = swatchOf(ENTRIES[1]!, DEFAULT_THEME.depth)!; // 16 档既有期望零变（三段）
    expect(swatch16.length).toBe(3);
    expect(grid16.getCell(2, 72 - swatch16.length - 1)?.style?.inverse).toBe(true); // 色样带前一格仍反显（无带格）
    for (let i = 0; i < swatch16.length; i++) {
      expect(grid16.getCell(2, 72 - swatch16.length + i)?.style?.fg).toEqual(swatch16[i]);
      expect(grid16.getCell(2, 72 - swatch16.length + i)?.style?.inverse).toBeUndefined();
    }
  });
});

describe('色深接线（主题泳道二轮窄审 N-1——色样 / 带样 / 样例区预览按 baseTheme.depth 解析）', () => {
  /** 条目全量夹具下 dark 在选（预选 current）的样例区标签行号（头行 1 + 条目 5） */
  const DARK_LABEL_ROW = 1 + ENTRIES.length;
  /** 全高渲染夹具（measure 网格——条目全量在场、样例区在场） */
  const paintFull = (picker: ThemePicker, width = 72): CellGrid => {
    const grid = new CellGrid(width, picker.measure(width));
    picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
    return grid;
  };
  /** 语义色样段期望值（与 swatchOf 实现同构的独立重算——五段滤缺席） */
  const expectSwatch = (resolved: ReturnType<typeof resolveTheme>): readonly ColorValue[] =>
    [resolved.accent, resolved.success, resolved.error, resolved.warning, resolved.secondary].filter(
      (c): c is ColorValue => c !== undefined,
    );

  it('真彩 baseTheme：样例区与色样段按真彩解析（accent / warning 在场——非 16 档缺席形）、带格在场（修前红：选择器三处调用未传色深恒按 16 档解析）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor'); // 真彩解析的基样（backend 注入 theme 同形）
    expect(tc.depth).toBe('truecolor');
    const { picker } = makePicker({ theme: tc }); // current:'dark' 预选 → dark 在选
    const grid = paintFull(picker);
    const expected = resolveTheme(builtinPalette('dark'), 'truecolor');
    // 样例区：用户行 '› ' 前缀 = 真彩 accent（16 档 undefined——修前无 fg）；代码行关键字 /
    // 弱提示行 secondary 同按真彩档值
    expect(typeof expected.accent).toBe('string'); // 真彩 hex 值形（非 256 下标 / 色板位）
    expect(grid.getCell(DARK_LABEL_ROW + 1, 0)?.style?.fg).toEqual(expected.accent);
    expect(grid.getCell(DARK_LABEL_ROW + 3, 0)?.style?.fg).toEqual(expected.codeKeyword);
    expect(grid.getCell(DARK_LABEL_ROW + 5, 2)?.style?.fg).toEqual(expected.secondary);
    // 色样段：dark 行（行 2）右缘五段（accent / success / error / warning / secondary——
    // 真彩档 accent 与 warning 两段在场；16 档为三段）
    const swatch = swatchOf(ENTRIES[1]!, tc.depth)!;
    expect(swatch).toEqual(expectSwatch(expected));
    expect(swatch).toHaveLength(5);
    for (let i = 0; i < swatch.length; i++) {
      const cell = grid.getCell(2, 72 - swatch.length + i);
      expect(cell?.grapheme).toBe('■');
      expect(cell?.style?.fg).toEqual(swatch[i]);
    }
    // 带格在前景段之左：探测缺席回退带真彩形（#444444 底 + #EEEEEE 字）
    const band = grid.getCell(2, 72 - swatch.length - 1);
    expect(band?.grapheme).toBe('■');
    expect(band?.style?.bg).toEqual(colorRgb('#444444'));
    expect(band?.style?.fg).toEqual(colorRgb('#eeeeee'));
  });

  it('256 baseTheme：样例区与色样段落最近邻下标形（38;5 索引）、带格 238 / 255', () => {
    const c256 = resolveTheme(DARK_PALETTE, '256');
    expect(c256.depth).toBe('256');
    const { picker } = makePicker({ theme: c256 });
    const grid = paintFull(picker);
    const expected = resolveTheme(builtinPalette('dark'), '256');
    expect(expected.accent).toBe(color256(75)); // #63A8F8 真表最近邻
    expect(grid.getCell(DARK_LABEL_ROW + 1, 0)?.style?.fg).toBe(color256(75));
    expect(grid.getCell(DARK_LABEL_ROW + 3, 0)?.style?.fg).toEqual(expected.codeKeyword);
    expect(grid.getCell(DARK_LABEL_ROW + 5, 2)?.style?.fg).toEqual(expected.secondary);
    const swatch = swatchOf(ENTRIES[1]!, c256.depth)!;
    expect(swatch).toEqual(expectSwatch(expected));
    expect(swatch).toHaveLength(5);
    for (let i = 0; i < swatch.length; i++) {
      const cell = grid.getCell(2, 72 - swatch.length + i);
      expect(cell?.grapheme).toBe('■');
      expect(cell?.style?.fg).toEqual(swatch[i]);
    }
    const band = grid.getCell(2, 72 - swatch.length - 1);
    expect(band?.grapheme).toBe('■');
    expect(band?.style?.bg).toBe(color256(238));
    expect(band?.style?.fg).toBe(color256(255));
  });

  it('带宽与色样同参（同色深）：整带 = 带格 1 + 五段紧邻贴右缘、带外一格非带（色深错配即带宽多算 / 少算一格）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor');
    const { picker } = makePicker({ theme: tc });
    const grid = paintFull(picker);
    // 在选行（dark，行 2）：带格列 66 + 五段列 67–71；列 65 在带外（在选行填充格——非 ■）
    for (let c = 66; c < 72; c++) expect(grid.getCell(2, c)?.grapheme).toBe('■');
    expect(grid.getCell(2, 65)?.grapheme).not.toBe('■');
    // 非在选行（light，行 3）同带宽：带格 bg = 回退带、五段 = light 档真彩五段
    for (let c = 66; c < 72; c++) expect(grid.getCell(3, c)?.grapheme).toBe('■');
    expect(grid.getCell(3, 66)?.style?.bg).toEqual(colorRgb('#444444'));
    const light = resolveTheme(builtinPalette('light'), 'truecolor');
    const lightSwatch = swatchOf(ENTRIES[2]!, tc.depth)!;
    expect(lightSwatch).toEqual(expectSwatch(light));
    expect(lightSwatch).toHaveLength(5);
    for (let i = 0; i < lightSwatch.length; i++) {
      expect(grid.getCell(3, 72 - lightSwatch.length + i)?.style?.fg).toEqual(lightSwatch[i]);
    }
  });

  it('swatchOf / bandSwatchOf / previewThemeOf 色深透传同源：同 depth 同板同值（三档遍历；16 档无带）', () => {
    const entry = ENTRIES[1]!; // dark
    for (const depth of ['16', '256', 'truecolor'] as const) {
      const preview = previewThemeOf(entry, depth)!;
      expect(preview.depth).toBe(depth);
      expect(swatchOf(entry, depth)).toEqual(expectSwatch(preview));
      expect(bandSwatchOf(entry, depth)).toEqual(
        preview.historyPromptBg === undefined ? null : { bg: preview.historyPromptBg, fg: preview.userMessageText },
      );
    }
    // 装配位注入色样优先律不随色深变（注入值照用——装配位按自身色深现算）
    const injected: readonly ColorValue[] = [colorRgbOf(1, 2, 3)];
    expect(swatchOf({ ...entry, swatch: injected }, 'truecolor')).toEqual(injected);
  });
});

describe('bandSwatchOf（R83 历史 user 块底色带色样——主题泳道首轮冷读 D-3 补锁）', () => {
  it('缺省 16 档无带 → null；256 档与真彩档的探测缺席回退带 → 单格 { bg, fg }', () => {
    const dark = ENTRIES[1]!;
    // 缺省不传色深时随 DEFAULT_THEME（16 档）解析——带样诚实缺席（选择器渲染时另传 baseTheme.depth）
    expect(bandSwatchOf(dark)).toBeNull();
    // 显式给定色深：探测缺席走色深回退带（256 档 238 + 255；真彩 #444444 + #EEEEEE）
    expect(bandSwatchOf(dark, '256')).toEqual({ bg: color256(238), fg: color256(255) });
    expect(bandSwatchOf(dark, 'truecolor')).toEqual({ bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') });
  });

  it('坏文件条目与 auto 条目（无真值）→ null；自定义板同管线、显式带键优先', () => {
    expect(bandSwatchOf(ENTRIES[4]!, '256')).toBeNull(); // broken-one
    expect(bandSwatchOf(ENTRIES[0]!, '256')).toBeNull(); // auto
    const custom: ThemePickEntry = {
      name: 'custom-x',
      detail: '自定义',
      broken: false,
      overlay: { accent: { r: 120, g: 160, b: 220 } },
    };
    expect(bandSwatchOf(custom, '256')).toEqual({ bg: color256(238), fg: color256(255) });
    const explicit: ThemePickEntry = { ...custom, overlay: { historyPromptBg: { r: 1, g: 2, b: 3 } } };
    // 显式带键：带色取板值（256 档降采最近邻；真彩原值）；回退前景只随「探测缺席回退带」给——
    // 板显式带键形下 userMessageText 未给即终端缺省前景（undefined）
    expect(bandSwatchOf(explicit, '256')).toEqual({ bg: color256(16), fg: undefined });
    expect(bandSwatchOf(explicit, 'truecolor')).toEqual({ bg: colorRgbOf(1, 2, 3), fg: undefined });
  });
});
