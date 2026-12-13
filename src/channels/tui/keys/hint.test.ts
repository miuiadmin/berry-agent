/**
 * 键位提示行形制单测（R84 两段着色与 `displayLabel` / R168 整段让位——
 * 2026-12-03 TUI 对标 Codex 批 3c/3d 规范先行，07 篇 L467 批注）：
 * - `hintLine` 既有签名与输出零变化（律三回归锁——全载体迁移另批）；
 * - `displayLabel` 三平台投影（macOS `⌃⇧⌥⌘` 紧贴 / Linux `^` / 其余加号串接）；
 * - `keyHintStyle` 降级链（16 档 bold 无 dim / 暗底 Reset / 亮底混 0.85 / 256 降采）；
 * - `fitHintSegments` 整段让位（放不下的整条不出、`…` 收口、不截断半段）；
 * - `styledHintSpans` / `renderHintSpans` 两段着色落格（键名 bold、动作词 secondary、
 *   串接符与 `…` 取 secondary）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, type CellStyle } from '../../engine/index.js';
import { DARK_PALETTE, LIGHT_PALETTE, resolveTheme } from '../theme/index.js';
import {
  displayLabel,
  displayLabelChord,
  fitHintSegments,
  hintLine,
  labelHintStyle,
  measureHintSpans,
  renderHintSpans,
  styledHintSpans,
  type HintSegment,
  type HintStyleEnv,
} from './hint.js';

/** 16 档缺省主题（键名段 bold 无 dim 的降级档） */
const T16 = resolveTheme(DARK_PALETTE, '16');
/** truecolor 暗底板（探测缺席——Reset + bold） */
const TC_DARK = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
/** truecolor 亮底板 */
const TC_LIGHT = resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 255, g: 255, b: 250 });

const SEGMENTS: readonly HintSegment[] = [
  { keys: 'enter', label: '选定' },
  { keys: 'esc', label: '返回' },
];

/** 读回一行纯文本（未写格按空格，宽字素续格跳过，行尾空白裁去） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    if (cell === null) out += ' ';
    else if (cell.width !== 0) out += cell.grapheme;
  }
  return out.trimEnd();
}

describe('hintLine 律三回归锁（既有签名与输出零变化）', () => {
  it('串接符恒「 · 」、空串段跳过、全空返空串', () => {
    expect(hintLine('enter 选定', 'esc 返回')).toBe('enter 选定 · esc 返回');
    expect(hintLine('q/esc 返回', '', 'ctrl+c 返回')).toBe('q/esc 返回 · ctrl+c 返回');
    expect(hintLine('', '')).toBe('');
  });
});

describe('displayLabel 三平台投影（R84——键位册文法原串为真源）', () => {
  it('macOS：修饰键符号紧贴（⌃⇧⌥⌘），键名小写', () => {
    expect(displayLabel('ctrl+x', 'darwin')).toBe('⌃x');
    expect(displayLabel('shift+tab', 'darwin')).toBe('⇧tab');
    expect(displayLabel('alt+shift+z', 'darwin')).toBe('⌥⇧z');
    expect(displayLabel('meta+shift+z', 'darwin')).toBe('⌘⇧z');
    expect(displayLabel('ctrl+alt+meta+shift+k', 'darwin')).toBe('⌃⌥⌘⇧k');
  });

  it('Linux：ctrl 取 ^ 紧贴、其余修饰键词 + 加号', () => {
    expect(displayLabel('ctrl+x', 'linux')).toBe('^x');
    expect(displayLabel('ctrl+shift+x', 'linux')).toBe('^shift+x');
    expect(displayLabel('alt+d', 'linux')).toBe('alt+d');
    expect(displayLabel('shift+tab', 'linux')).toBe('shift+tab');
  });

  it('其余平台：加号串接、修饰键词小写', () => {
    expect(displayLabel('ctrl+x', 'win32')).toBe('ctrl+x');
    expect(displayLabel('shift+tab', 'win32')).toBe('shift+tab');
    expect(displayLabel('meta+shift+z', 'win32')).toBe('meta+shift+z');
  });

  it('具名键显示词（escape → esc、pageup → pgup、方向键 → 箭头）与单字符小写', () => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      expect(displayLabel('escape', platform)).toBe('esc');
      expect(displayLabel('pageup', platform)).toBe('pgup');
      expect(displayLabel('enter', platform)).toBe('enter');
      expect(displayLabel('space', platform)).toBe('space');
      expect(displayLabel('up', platform)).toBe('↑');
      expect(displayLabel('down', platform)).toBe('↓');
      expect(displayLabel('A', platform)).toBe('a');
    }
    expect(displayLabel('ctrl+pageup', 'darwin')).toBe('⌃pgup');
  });

  it('和弦串逐键投影（空格分段——和弦分隔符保留给键名段整体加粗）', () => {
    expect(displayLabelChord('ctrl+x t', 'darwin')).toBe('⌃x t');
    expect(displayLabelChord('ctrl+x t', 'linux')).toBe('^x t');
    expect(displayLabelChord('ctrl+x t', 'win32')).toBe('ctrl+x t');
  });
});

describe('keyHintStyle 降级链（R84 两段着色——键名段 bold + not dim）', () => {
  it('16 档：bold 无 dim 无 fg', () => {
    const style = styledHintSpans([{ keys: 'enter', label: '选定' }], 40, { theme: T16 })[0]!.style;
    expect(style.bold).toBe(true);
    expect(style.dim).toBeUndefined();
    expect(style.fg).toBeUndefined();
  });

  it('暗底（truecolor / 256）：Reset + bold——探测色在场亦不混', () => {
    const style = styledHintSpans([{ keys: 'enter', label: '选定' }], 40, {
      theme: TC_DARK,
      terminalColors: { fg: { r: 200, g: 200, b: 200 }, bg: { r: 30, g: 30, b: 30 } },
    })[0]!.style;
    expect(style.fg).toBeUndefined();
    expect(style.bold).toBe(true);
  });

  it('亮底 ∧ 探测前景 / 背景齐在：fg = blend(fg, bg, 0.85) + bold', () => {
    const style = styledHintSpans([{ keys: 'enter', label: '选定' }], 40, {
      theme: TC_LIGHT,
      terminalColors: { fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 } },
    })[0]!.style;
    // 0 * 0.85 + 255 * 0.15 = 38.25 → 38 → #262626
    expect(style.fg).toBe('#262626');
    expect(style.bold).toBe(true);
    expect(style.dim).toBeUndefined();
  });

  it('亮底但探测色缺席：Reset + bold（诚实回退）', () => {
    const style = styledHintSpans([{ keys: 'enter', label: '选定' }], 40, { theme: TC_LIGHT })[0]!.style;
    expect(style.fg).toBeUndefined();
    expect(style.bold).toBe(true);
  });

  it('256 档亮底混色经 rgbTo256 单源降采（Color256 索引形）', () => {
    const theme256 = resolveTheme(LIGHT_PALETTE, '256', { r: 255, g: 255, b: 255 });
    expect(theme256.depth).toBe('256');
    const style = styledHintSpans([{ keys: 'enter', label: '选定' }], 40, {
      theme: theme256,
      terminalColors: { fg: { r: 0, g: 0, b: 0 }, bg: { r: 255, g: 255, b: 255 } },
    })[0]!.style;
    expect(typeof style.fg).toBe('number');
    expect(style.fg).toBeGreaterThanOrEqual(16);
    expect(style.bold).toBe(true);
  });
});

describe('fitHintSegments 整段让位（R168——放不下的整条不出、… 收口）', () => {
  it('全放下：无溢出、实占宽 = 段宽和 + 串接符（`enter 选定` 10 + ` · ` 3 + `esc 返回` 8）', () => {
    const fit = fitHintSegments(SEGMENTS, 80, 'darwin');
    expect(fit.fitted).toHaveLength(2);
    expect(fit.overflow).toBe(false);
    expect(fit.width).toBe(21);
  });

  it('首段即放不下且有后段：零段 + overflow（… 收口，不出半段）', () => {
    // 首段 10 列 + 后段标记位 2 = 12 > 9——整条不出
    const fit = fitHintSegments(SEGMENTS, 9, 'darwin');
    expect(fit.fitted).toEqual([]);
    expect(fit.overflow).toBe(true);
    expect(fit.width).toBe(0);
  });

  it('首段放下、次段放不下：首段整条在场 + overflow（行尾「 …」收口）', () => {
    // `enter 选定` 宽 10；width 12：首段 + 后段标记位 2 = 12 恰不越；次段起 13 + 8 > 12 让位
    const fit = fitHintSegments(SEGMENTS, 12, 'darwin');
    expect(fit.fitted.map((s) => s.keys)).toEqual(['enter']);
    expect(fit.overflow).toBe(true);
    expect(fit.width).toBe(10);
    // width 11：首段 + 标记位 2 = 12 > 11——首段亦让（标记位须恒可放）
    expect(fitHintSegments(SEGMENTS, 11, 'darwin').fitted).toEqual([]);
  });

  it('宽度 0：全部让位、零字（width ≤ 0 不出标记）', () => {
    const fit = fitHintSegments(SEGMENTS, 0, 'darwin');
    expect(fit.fitted).toEqual([]);
    expect(fit.overflow).toBe(true);
    expect(styledHintSpans(SEGMENTS, 0, { theme: T16 }, 'darwin')).toEqual([]);
  });

  it('末段无后段不留标记位：恰等宽适装不溢出', () => {
    const fit = fitHintSegments([{ keys: 'enter', label: '选定' }], 10, 'darwin');
    expect(fit.overflow).toBe(false);
    expect(fit.fitted).toHaveLength(1);
  });
});

describe('fitHintSegments 优先级整段让位（2026-12-13 设置选择器贴底化批——R168 扩展）', () => {
  // `/model` 页脚形：`↑↓ 移动`(7) · `enter 选定`(10，essential) · `/ 搜索`(6) · `esc 返回`(8，essential)
  // · `s 仅本会话`(10，essential)；串接符 3——全段 53、essential 全保 34
  const MODEL_FOOTER: readonly HintSegment[] = [
    { keys: '↑↓', label: '移动' },
    { keys: 'enter', label: '选定', priority: 'essential' },
    { keys: '/', label: '搜索' },
    { keys: 'esc', label: '返回', priority: 'essential' },
    { keys: 's', label: '仅本会话', priority: 'essential' },
  ];

  it('口诀 (1)：全段放得下原样全出、零溢出', () => {
    const fit = fitHintSegments(MODEL_FOOTER, 53, 'darwin');
    expect(fit.fitted.map((s) => s.keys)).toEqual(['↑↓', 'enter', '/', 'esc', 's']);
    expect(fit.overflow).toBe(false);
    expect(fit.width).toBe(53);
  });

  it('口诀 (3)(4)：窄窗先全保 essential 再按原序试纳 normal——保住 esc 返回与 s 仅本会话（修前左至右让位吞掉两段）', () => {
    const fit = fitHintSegments(MODEL_FOOTER, 40, 'darwin');
    // normal 两段各试纳皆超宽（44+2 / 43+2 > 40）——逐段跳过；essential 三段按原下标序排布
    expect(fit.fitted.map((s) => s.keys)).toEqual(['enter', 'esc', 's']);
    expect(fit.overflow).toBe(true);
    expect(fit.width).toBe(34);
    expect(measureHintSpans(MODEL_FOOTER, 40, 'darwin')).toBe(36); // 34 + 「 …」2
    // 对照：无优先级段的既有律（修前形）——左至右遇首个超宽即止，`esc 返回` 与 `s 仅本会话` 整段丢失
    const legacy = MODEL_FOOTER.map(({ priority: _priority, ...rest }) => rest);
    expect(fitHintSegments(legacy, 40, 'darwin').fitted.map((s) => s.keys)).toEqual(['↑↓', 'enter', '/']);
  });

  it('口诀 (4)：过宽 normal 段跳过、后续更窄段可入选——入选段统一按原输入下标序排布', () => {
    // 宽 45：`↑↓ 移动` 试纳 44+2 > 45 跳过；`/ 搜索` 试纳 43+2 ≤ 45 入选（修前左至右律下它排在前段之后一并丢失）
    const skipWide = fitHintSegments(MODEL_FOOTER, 45, 'darwin');
    expect(skipWide.fitted.map((s) => s.keys)).toEqual(['enter', '/', 'esc', 's']);
    expect(skipWide.width).toBe(43);
    // 宽 46：`↑↓ 移动` 亦入选（44+2 ≤ 46）；`/ 搜索` 全集 53+2 > 46 跳过
    expect(fitHintSegments(MODEL_FOOTER, 46, 'darwin').fitted.map((s) => s.keys)).toEqual(['↑↓', 'enter', 'esc', 's']);
    // 原序交错形：只有靠后的 normal 段放得下时，排布仍按输入下标（normal 居中原位）
    const interleaved: readonly HintSegment[] = [
      { keys: '/', label: '搜索搜索搜索' },
      { keys: 'enter', label: '选定', priority: 'essential' },
      { keys: 'q', label: '查询' },
      { keys: 'esc', label: '返回', priority: 'essential' },
    ];
    const mixed = fitHintSegments(interleaved, 33, 'darwin');
    expect(mixed.fitted.map((s) => s.keys)).toEqual(['enter', 'q', 'esc']);
  });

  it('口诀 (2)：essential 全段超宽时仅在 essential 内从左到右逐段纳入（每段扣 2 列余量、遇首个超宽即止）', () => {
    // 34 + 2 = 36 > 35：退回逐段——enter(10) ✓、esc(10+3+8) ✓、s(21+3+10+2 = 36 > 35) 止
    const partial = fitHintSegments(MODEL_FOOTER, 35, 'darwin');
    expect(partial.fitted.map((s) => s.keys)).toEqual(['enter', 'esc']);
    expect(partial.overflow).toBe(true);
    expect(partial.width).toBe(21);
    // 仅首段可纳：enter + 2 = 12 恰等宽
    expect(fitHintSegments(MODEL_FOOTER, 12, 'darwin').fitted.map((s) => s.keys)).toEqual(['enter']);
    expect(fitHintSegments(MODEL_FOOTER, 12, 'darwin').width).toBe(10);
    // 全丢弃：零段 + overflow；行尾留 1 列 `…`
    const none = fitHintSegments(MODEL_FOOTER, 11, 'darwin');
    expect(none.fitted).toEqual([]);
    expect(none.overflow).toBe(true);
    expect(none.width).toBe(0);
    expect(styledHintSpans(MODEL_FOOTER, 11, { theme: T16 }, 'darwin').map((s) => s.text)).toEqual(['…']);
    expect(measureHintSpans(MODEL_FOOTER, 11, 'darwin')).toBe(1);
    // 宽度 0：零字（既有律）
    expect(fitHintSegments(MODEL_FOOTER, 0, 'darwin')).toEqual({ fitted: [], overflow: true, width: 0 });
  });

  it('落格：窄窗行 = essential 三段 + 「 …」收口，实占不越宽', () => {
    const grid = new CellGrid(40, 1);
    renderHintSpans(grid, 0, 0, MODEL_FOOTER, 40, { theme: T16 }, 'darwin');
    expect(readRow(grid, 0, 40)).toBe('enter 选定 · esc 返回 · s 仅本会话 …');
  });
});

describe('styledHintSpans / renderHintSpans 两段着色落格', () => {
  const env: HintStyleEnv = { theme: T16 };

  it('段结构：键名 bold → 动作词 secondary → 串接符 secondary → …', () => {
    const spans = styledHintSpans(SEGMENTS, 40, env, 'darwin');
    expect(spans.map((s) => s.text)).toEqual(['enter', ' 选定', ' · ', 'esc', ' 返回']);
    expect(spans[0]!.style.bold).toBe(true);
    expect(spans[1]!.style.fg).toBe(T16.secondary);
    expect(spans[1]!.style.bold).toBeUndefined();
    expect(spans[2]!.style.fg).toBe(T16.secondary);
    expect(spans[3]!.style.bold).toBe(true);
  });

  it('R84「动作词段 = secondary 且 not dim」：labelHintStyle 只携 fg、无 dim 无 bold（修前红：加 dim 全绿——锁弱）', () => {
    const style = labelHintStyle({ theme: T16 });
    expect(style.fg).toBe(T16.secondary);
    expect(style.dim).toBeUndefined();
    expect(style.bold).toBeUndefined();
    // 暗底 truecolor / 亮底混色两档同律（动作词段不吃键名段的亮底混色——只有键名段走 keyHintStyle）
    const dark = labelHintStyle({ theme: TC_DARK });
    expect(dark.fg).toBe(TC_DARK.secondary);
    expect(dark.dim).toBeUndefined();
    expect(dark.bold).toBeUndefined();
  });

  it('纯说明段（keys 空）只出动作词段', () => {
    const spans = styledHintSpans([{ keys: '', label: '打字过滤' }], 40, env, 'darwin');
    expect(spans.map((s) => s.text)).toEqual(['打字过滤']);
    expect(spans[0]!.style.fg).toBe(T16.secondary);
  });

  it('溢出：行尾 … 取 secondary（零段 `…` / 有段 ` …`）', () => {
    const none = styledHintSpans(SEGMENTS, 5, env, 'darwin');
    expect(none.map((s) => s.text)).toEqual(['…']);
    expect(none[0]!.style.fg).toBe(T16.secondary);
    const some = styledHintSpans(SEGMENTS, 13, env, 'darwin');
    expect(some.map((s) => s.text)).toEqual(['enter', ' 选定', ' …']);
  });

  it('落格：`enter 选定 · esc 返回` 逐段样式入格（键名格 bold、动作词格 secondary）', () => {
    const grid = new CellGrid(40, 1);
    const end = renderHintSpans(grid, 0, 0, SEGMENTS, 40, env, 'darwin');
    expect(readRow(grid, 0, 40)).toBe('enter 选定 · esc 返回');
    expect(end).toBe(21);
    for (let col = 0; col < 5; col++) expect(grid.getCell(0, col)?.style.bold).toBe(true);
    const label: CellStyle | undefined = grid.getCell(0, 6)?.style;
    expect(label?.fg).toBe(T16.secondary);
    expect(label?.bold).toBeUndefined();
    expect(grid.getCell(0, 11)?.grapheme).toBe('·');
    expect(grid.getCell(0, 11)?.style.fg).toBe(T16.secondary);
  });

  it('量高账：measureHintSpans = 放下段宽 + 溢出标记（恰不越宽）', () => {
    expect(measureHintSpans(SEGMENTS, 40, 'darwin')).toBe(21);
    expect(measureHintSpans(SEGMENTS, 13, 'darwin')).toBe(12); // 首段 10 + 「 …」2
    expect(measureHintSpans(SEGMENTS, 5, 'darwin')).toBe(1);
    expect(measureHintSpans(SEGMENTS, 0, 'darwin')).toBe(0);
  });
});
