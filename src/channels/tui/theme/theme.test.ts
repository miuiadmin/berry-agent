/**
 * 主题面单测（批 10g——07 §4.1 引擎节件 3 R2：语义键 / 色板 / 解析 / 探测）。
 *
 * 锁面：语义键表与 ResolvedTheme 键位对齐（完整性契约）、AnsiColor 全档直通
 * 律、三档降采落点（抽值手推 + 值域全键两律）、DEFAULT_THEME 基线（确定性
 * 锚）、冻结律；色域档探测矩阵（COLORTERM/TERM 组合含 tmux 内层形）；OSC 11
 * 应答位宽归一与诚实拒形；明暗裁定判例。
 *
 * 2026-12-02 TUI 对标 Codex 批 R08（07 篇 L207 翻档注）：accent 两板改精确色
 * 形——truecolor `#63A8F8` / `#1C64C8`、256 档「达标（WCAG 对比 ≥ 4.5 对探测
 * 背景）且感知最近（CIE76）」xterm 固定色、16 档回退终端缺省前景（Reset，
 * 不硬映射 ANSI 色位）；连带 markdown 正文语义键三键（headingText / listMarker
 * / listMarkerOrdered）。
 */
import { describe, expect, it } from 'vitest';
import { ansiColor, color256, colorRgb, rgbChannels, rgbTo256 } from '../../engine/index.js';
import {
  builtinPalette,
  DARK_PALETTE,
  DEFAULT_THEME,
  detectColorDepth,
  diffGutterStyle,
  isDarkBackground,
  LIGHT_PALETTE,
  overlayBoard,
  paletteForBackground,
  parseOsc10Reply,
  parseOsc11Reply,
  resolveTheme,
  selectionFgOn,
  SEMANTIC_KEYS,
} from './index.js';
import type { SemanticKey } from './index.js';

describe('resolveTheme（构造期一次降采 + 冻结）', () => {
  it('R08 accent truecolor 档精确色：dark #63A8F8（对标来源 codex UI_ACCENT）/ light #1C64C8（LIGHT_BG_ACCENT）', () => {
    // 修前形：dark accent = ANSI 6 cyan 色板位直通（R2 旧裁自此不再适用）
    expect(resolveTheme(DARK_PALETTE, 'truecolor').accent).toEqual(colorRgb('#63a8f8'));
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor').accent).toEqual(colorRgb('#1c64c8'));
  });

  it('R08 accent 256 档 = 感知最近 xterm 固定色（探测缺席无对比过滤）：dark 75 / light 26', () => {
    // 手推：#63A8F8 (99,168,248) → cube (95,175,255) = 16+36×1+6×3+5 = 75
    //      #1C64C8 (28,100,200) → cube (0,95,215)   = 16+36×0+6×1+4 = 26
    expect(resolveTheme(DARK_PALETTE, '256').accent).toEqual(color256(75));
    expect(resolveTheme(LIGHT_PALETTE, '256').accent).toEqual(color256(26));
  });

  it('R08 accent 256 档达标过滤：对比 ≥ 4.5 的 xterm 色中取 CIE76 最近——常规暗/亮底落点不变、中亮度底改选可达标色', () => {
    // 常规底：最近邻本就达标（75 对 #0d1117 对比 8.17、26 对白底 5.80）——落点与无探测同
    expect(resolveTheme(DARK_PALETTE, '256', { r: 13, g: 17, b: 23 }).accent).toEqual(color256(75));
    expect(resolveTheme(LIGHT_PALETTE, '256', { r: 255, g: 255, b: 255 }).accent).toEqual(color256(26));
    // 中灰底 (128,128,128)：75 对比 1.70 不达标 → 达标集内最近 = 17 (0,0,95)（对比 4.56）
    expect(resolveTheme(DARK_PALETTE, '256', { r: 128, g: 128, b: 128 }).accent).toEqual(color256(17));
    // light accent 遇黑底：26 对比 3.71 不达标 → 33 (0,135,255)（对比 5.91）
    expect(resolveTheme(LIGHT_PALETTE, '256', { r: 0, g: 0, b: 0 }).accent).toEqual(color256(33));
  });

  it('R08 accent 256 档第四参 contrastBg 独立于混合 bg（自定义板缺 bg 键仍可对比取色）', () => {
    const board = overlayBoard(DARK_PALETTE, { link: { r: 1, g: 2, b: 3 } }); // 覆盖表缺 userMessageBg → 混合门关
    // 第三参缺省（混合门关）→ 无对比过滤 75；第四参喂真探测底 → 中灰底改选 17
    expect(resolveTheme(board, '256').accent).toEqual(color256(75));
    expect(resolveTheme(board, '256', undefined, { r: 128, g: 128, b: 128 }).accent).toEqual(color256(17));
  });

  it('R08 accent 16 档回退终端缺省前景（Reset——不硬映射 ANSI 色位；两板同缺、DEFAULT_THEME 同律）', () => {
    // 修前形：dark = ANSI 6 / light = ANSI 4 色板位直通
    expect(resolveTheme(DARK_PALETTE, '16').accent).toBeUndefined();
    expect(resolveTheme(LIGHT_PALETTE, '16').accent).toBeUndefined();
    expect(DEFAULT_THEME.accent).toBeUndefined();
  });

  it('R08 自定义板缺 accent 键 → 回退基板精确色形（16 档同随基板缺席）；显式带键照常覆写', () => {
    const missing = overlayBoard(DARK_PALETTE, { link: { r: 1, g: 2, b: 3 } });
    expect(resolveTheme(missing, 'truecolor').accent).toEqual(colorRgb('#63a8f8'));
    expect(resolveTheme(missing, '16').accent).toBeUndefined();
    // 显式 ExactColor 带 ansi16 → 16 档覆写位照常（ansi16 可缺省不破既有形）
    const own = overlayBoard(LIGHT_PALETTE, {
      accent: { rgb: rgbChannels(colorRgb('#ff0000')), ansi16: ansiColor(1) },
    });
    expect(resolveTheme(own, 'truecolor').accent).toEqual(colorRgb('#ff0000'));
    expect(resolveTheme(own, '16').accent).toEqual(ansiColor(1));
    // 显式 ansi16 缺省形 → 16 档缺席（文件面 `{rgb}` 单键形——custom 件收）
    const no16 = overlayBoard(LIGHT_PALETTE, { accent: { rgb: rgbChannels(colorRgb('#ff0000')) } });
    expect(resolveTheme(no16, 'truecolor').accent).toEqual(colorRgb('#ff0000'));
    expect(resolveTheme(no16, '16').accent).toBeUndefined();
  });

  it('R08 accent 256 档专腿作用域：RGB 主值源（裸通道 / 包裹形）入对比取色；显式数值色（AnsiColor / Color256）尊重用户选色直通不扩', () => {
    const gray = { r: 128, g: 128, b: 128 }; // 中灰底——#63A8F8 的最近邻 75 不达标
    // 裸 RgbChannels 源与 ExactColor 源同走专腿：落达标集内最近 17
    const bare = overlayBoard(DARK_PALETTE, { accent: { r: 99, g: 168, b: 248 } });
    expect(resolveTheme(bare, '256', gray).accent).toEqual(color256(17));
    const wrapped = overlayBoard(DARK_PALETTE, {
      accent: { rgb: rgbChannels(colorRgb('#63a8f8')), ansi16: ansiColor(9) },
    });
    expect(resolveTheme(wrapped, '256', gray).accent).toEqual(color256(17));
    // 显式 256 索引 / 16 色板位 = 用户显式选色：直通维持（不被对比专腿改写）
    const idx = overlayBoard(DARK_PALETTE, { accent: color256(75) });
    expect(resolveTheme(idx, '256', gray).accent).toEqual(color256(75));
    const slot = overlayBoard(DARK_PALETTE, { accent: ansiColor(3) });
    expect(resolveTheme(slot, '256', gray).accent).toEqual(ansiColor(3));
  });

  it('R08 AnsiColor 源值全档直通律维持（listMarkerOrdered = LightBlue 色板位——accent 退场后的在册载体）', () => {
    for (const depth of ['16', '256', 'truecolor'] as const) {
      expect(resolveTheme(DARK_PALETTE, depth).listMarkerOrdered).toEqual(ansiColor(12));
      expect(resolveTheme(LIGHT_PALETTE, depth).listMarkerOrdered).toEqual(ansiColor(12));
    }
  });

  it('R08 markdown 正文语义键三键三档定值（headingText / listMarker / listMarkerOrdered）', () => {
    // 标题前景 = 对标来源 codex 缺省语法主题 markup.heading（catppuccin-mocha 红 / latte 红）
    expect(resolveTheme(DARK_PALETTE, 'truecolor').headingText).toEqual(colorRgb('#f38ba8'));
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor').headingText).toEqual(colorRgb('#d20f39'));
    // 无序标记 = markup.list（mocha 青 #94e2d5 / latte 青 #148386）
    expect(resolveTheme(DARK_PALETTE, 'truecolor').listMarker).toEqual(colorRgb('#94e2d5'));
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor').listMarker).toEqual(colorRgb('#148386'));
    // 256 档 cube 量化手推：#f38ba8 → (255,135,175) = 211；#94e2d5 → (135,215,215) = 116
    expect(resolveTheme(DARK_PALETTE, '256').headingText).toEqual(color256(211));
    expect(resolveTheme(DARK_PALETTE, '256').listMarker).toEqual(color256(116));
    // 16 档覆写位（最近邻塌缩修正：#f38ba8 与 #94e2d5 最近邻均落 7 亮灰）
    expect(resolveTheme(DARK_PALETTE, '16').headingText).toEqual(ansiColor(9));
    expect(resolveTheme(DARK_PALETTE, '16').listMarker).toEqual(ansiColor(14));
    expect(resolveTheme(LIGHT_PALETTE, '16').headingText).toEqual(ansiColor(1));
    expect(resolveTheme(LIGHT_PALETTE, '16').listMarker).toEqual(ansiColor(6));
  });

  it('text 恒 undefined（终端缺省前景——正文随终端用户配置）', () => {
    for (const depth of ['16', '256', 'truecolor'] as const) {
      expect(resolveTheme(DARK_PALETTE, depth).text).toBeUndefined();
      expect(resolveTheme(LIGHT_PALETTE, depth).text).toBeUndefined();
    }
  });

  it('truecolor 档真彩直出（string brand 往返同值）', () => {
    const t = resolveTheme(DARK_PALETTE, 'truecolor');
    expect(t.secondary).toEqual(colorRgb('#8b949e'));
    expect(t.error).toEqual(colorRgb('#f85149'));
    expect(t.depth).toBe('truecolor');
  });

  it('256 档抽值落点（独立手推——量化段位计算）', () => {
    const t = resolveTheme(DARK_PALETTE, '256');
    expect(t.secondary).toEqual(rgbTo256({ r: 0x8b, g: 0x94, b: 0x9e })); // (2,2,3) → 103
    expect(t.success).toEqual(rgbTo256({ r: 0x3f, g: 0xb9, b: 0x50 })); // (1,3,1) → 71
    expect(t.error).toEqual(rgbTo256({ r: 0xf8, g: 0x51, b: 0x49 })); // (5,1,1) → 203
    const l = resolveTheme(LIGHT_PALETTE, '256');
    expect(l.error).toEqual(rgbTo256({ r: 0xcf, g: 0x22, b: 0x2e })); // (3,0,0) → 124
  });

  it('16 档最近邻抽值落点', () => {
    const t = resolveTheme(DARK_PALETTE, '16');
    expect(t.error).toEqual(ansiColor(9)); // #f85149 → 亮红
    expect(t.secondary).toEqual(ansiColor(8)); // #8b949e → 暗灰（距 128³ 系最小）
  });

  it('16 档高亮五键互离（exactColor 覆写——最近邻塌缩修正，批 10k 遗漏修）', () => {
    const keys = ['codeKeyword', 'codeString', 'codeComment', 'codeNumber', 'codeFunction'] as const;
    for (const setting of ['dark', 'light'] as const) {
      const theme = resolveTheme(builtinPalette(setting), '16');
      const got = keys.map((k) => theme[k]);
      expect(new Set(got).size, `${setting} 16 档五键互离`).toBe(5); // 塌缩形：dark 4/5 键合流 ANSI 7
    }
  });

  it('16 档非高亮塌缩键修正（七役扫描批——ExactColor 覆写扩面）', () => {
    // 修前塌缩形（dark 板最近邻）：link #58a6ff / codeInline #7ee787 → 7 亮灰
    // （与 thinkingText #94a3b8→7 三键合流）、tableRule #30363d → 0 黑（暗底
    // 零对比不可见）——07 §4.1 七役扫描批补笔：覆写面扩至非高亮同域塌缩键。
    // R-3 行内色翻档：link/codeInline 由绿/蓝系迁 cyan 系（codex 行内同构）
    // ——16 档覆写位随迁 6（七役批注①「codeInline→2 复绿」半句随批勘正）
    const d = resolveTheme(DARK_PALETTE, '16');
    expect(d.codeInline).toEqual(ansiColor(14)); // 亮青对位（最近邻落点 + 与 accent 6 互离——纪律锁）
    expect(d.tableRule).toEqual(ansiColor(8)); // 暗灰——暗底可见（≠ 0 黑）
    expect(d.link).toEqual(ansiColor(14)); // cyan + underline 属性位辨链接（codex 同构）
    // thinkingText 维持最近邻：italic 属性位已可辨，不占覆写位（规范笔定裁）
    expect(d.thinkingText).toEqual(ansiColor(7));
    // light 板对位：link/codeInline 迁 cyan 系（#1b7c83 深青——亮底可见；16 档
    // 覆写 6）；tableRule 最近邻恰落 7 亮灰（亮底表格线弱存在感正合真彩源
    // #d0d7de 意图）保留最近邻
    const l = resolveTheme(LIGHT_PALETTE, '16');
    expect(l.link).toEqual(ansiColor(6));
    expect(l.tableRule).toEqual(ansiColor(7));
    expect(l.codeInline).toEqual(ansiColor(6));
  });

  it('R-3 键面扩员：quoteText 三档 + diffAddedBg/diffRemovedBg 三档（ExactBgColor 形）', () => {
    // quoteText（引用块行级基础色——green 档，codex blockquote green 同构）
    const d = resolveTheme(DARK_PALETTE, 'truecolor');
    expect(d.quoteText).toEqual(colorRgb('#3fb950'));
    const l = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(l.quoteText).toEqual(colorRgb('#1a7f37'));
    for (const board of [DARK_PALETTE, LIGHT_PALETTE]) {
      expect(resolveTheme(board, '16').quoteText).toEqual(ansiColor(2)); // 16 档绿对位
    }
    // 256 档最近邻各板各值（饱和度感知量化：dark #3fb950→71 / light #1a7f37→29
    //——两板值域不同落点必分立断言，循环同值断言会永红）
    expect(resolveTheme(DARK_PALETTE, '256').quoteText).toEqual(rgbTo256({ r: 0x3f, g: 0xb9, b: 0x50 }));
    expect(resolveTheme(LIGHT_PALETTE, '256').quoteText).toEqual(rgbTo256({ r: 0x1a, g: 0x7f, b: 0x37 }));
    // diff bg 双键（codex diff 静态定值——非探测混合族）：truecolor 直出、
    // 256 档 22/52 覆写、16 档 undefined（回退纯前景律——低档位宁可无带不错色）
    const dTc = resolveTheme(DARK_PALETTE, 'truecolor');
    expect(dTc.diffAddedBg).toEqual(colorRgb('#213a2b'));
    expect(dTc.diffRemovedBg).toEqual(colorRgb('#4a221d'));
    const lTc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(lTc.diffAddedBg).toEqual(colorRgb('#dafbe1'));
    expect(lTc.diffRemovedBg).toEqual(colorRgb('#ffebe9'));
    for (const board of [DARK_PALETTE, LIGHT_PALETTE]) {
      const v16 = resolveTheme(board, '16');
      expect(v16.diffAddedBg).toBeUndefined();
      expect(v16.diffRemovedBg).toBeUndefined();
    }
    // R115 ①：256 档分板——暗板 22/52 维持、亮板 194/224（codex
    // tui/src/diff_render.rs:73-76；原「256 档 22/52」只对 dark 板成立）
    expect(resolveTheme(DARK_PALETTE, '256').diffAddedBg).toEqual(color256(22));
    expect(resolveTheme(DARK_PALETTE, '256').diffRemovedBg).toEqual(color256(52));
    expect(resolveTheme(LIGHT_PALETTE, '256').diffAddedBg).toEqual(color256(194));
    expect(resolveTheme(LIGHT_PALETTE, '256').diffRemovedBg).toEqual(color256(224));
  });

  it('R115 ② 行号槽派生定值：亮板槽 bg #aceebb/#ffcecb + 槽前景 #1f2328（256 档 157/217/236、16 档前景 ANSI 黑无 bg）；暗板槽 DIM；行 bg 缺席槽 bg 同缺', () => {
    const lightTc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(diffGutterStyle('add', lightTc, lightTc.diffAddedBg)).toEqual({
      fg: colorRgb('#1f2328'),
      bg: colorRgb('#aceebb'),
    });
    expect(diffGutterStyle('del', lightTc, lightTc.diffRemovedBg)).toEqual({
      fg: colorRgb('#1f2328'),
      bg: colorRgb('#ffcecb'),
    });
    const light256 = resolveTheme(LIGHT_PALETTE, '256');
    expect(diffGutterStyle('add', light256, light256.diffAddedBg)).toEqual({ fg: color256(236), bg: color256(157) });
    expect(diffGutterStyle('del', light256, light256.diffRemovedBg)).toEqual({ fg: color256(236), bg: color256(217) });
    const light16 = resolveTheme(LIGHT_PALETTE, '16');
    expect(diffGutterStyle('add', light16, undefined)).toEqual({ fg: ansiColor(0) });
    // ctx 行（无行 bg）：亮板前景仍在、槽 bg 缺席（codex `if line_style.bg.is_none() { gutter_style.bg = None }`）
    expect(diffGutterStyle('ctx', lightTc, undefined)).toEqual({ fg: colorRgb('#1f2328') });
    for (const board of [DARK_PALETTE, LIGHT_PALETTE].slice(0, 1)) {
      const dark = resolveTheme(board, 'truecolor');
      expect(diffGutterStyle('add', dark, dark.diffAddedBg)).toEqual({ dim: true, bg: dark.diffAddedBg });
      expect(diffGutterStyle('ctx', dark, undefined)).toEqual({ dim: true });
    }
  });

  it('值域两律全键遍历：256 档 RGB 源键落 16-255、16 档落 0-15', () => {
    // RGB 源键 = 除 accent（R08 起 16 档合法缺席——回退终端缺省前景）、
    // listMarkerOrdered（AnsiColor 直通）、text（undefined）与动态混合键
    //（userMessageBg / weakRule / toolCardBg / selectionBg——探测缺席恒 undefined，
    //回退腿另册单测）及 diff bg 双键（ExactBgColor 形——16 档合法 undefined 键
    //缺席，R-3 批）外全集
    const ABSENT_16_KEYS = [
      'userMessageBg',
      'weakRule',
      'toolCardBg',
      'selectionBg',
      'diffAddedBg',
      'diffRemovedBg',
    ] as const;
    const rgbKeys = SEMANTIC_KEYS.filter(
      (k) =>
        k !== 'accent' &&
        k !== 'listMarkerOrdered' &&
        k !== 'text' &&
        !(ABSENT_16_KEYS as readonly string[]).includes(k),
    ) as Exclude<SemanticKey, 'accent' | 'listMarkerOrdered' | 'text' | (typeof ABSENT_16_KEYS)[number]>[];
    for (const key of rgbKeys) {
      const v256 = resolveTheme(DARK_PALETTE, '256')[key];
      const v16 = resolveTheme(DARK_PALETTE, '16')[key];
      expect(typeof v256 === 'number' && v256 >= 16 && v256 <= 255).toBe(true);
      expect(typeof v16 === 'number' && v16 >= 0 && v16 <= 15).toBe(true);
    }
  });

  it('dark 旗标随板 id 单源 + 产物冻结（换装走整体换引用）', () => {
    const d = resolveTheme(DARK_PALETTE, 'truecolor');
    const l = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(d.dark).toBe(true);
    expect(l.dark).toBe(false);
    expect(Object.isFrozen(d)).toBe(true);
  });

  it('DEFAULT_THEME = dark@16 且 accent 缺席（R08——16 档回退终端缺省前景，批 10g 前「ANSI 6 字节同源」锚退役）', () => {
    expect(DEFAULT_THEME).toEqual(resolveTheme(DARK_PALETTE, '16'));
    expect(DEFAULT_THEME.accent).toBeUndefined();
    expect(DEFAULT_THEME.depth).toBe('16');
  });
});

describe('语义键面（SEMANTIC_KEYS 单源表）', () => {
  it('表恒 26 键且 ResolvedTheme 全键位定值（完整性契约——编译器不核此处）', () => {
    // 11 核心键批 10g + 高亮键族五键批 10h + userMessageBg 界面美化役 R2 扩键 + weakRule V-3 注⑨
    // + toolCardBg 五件批 C 件 + R-3 批三键（quoteText/diffAddedBg/diffRemovedBg）
    // + selectionBg（R29/spec-12 选中形）+ R08 批三键（headingText/listMarker/listMarkerOrdered——07 篇 L207 翻档注连带件）
    expect(SEMANTIC_KEYS.length).toBe(26);
    const t = resolveTheme(DARK_PALETTE, 'truecolor');
    for (const key of SEMANTIC_KEYS) {
      // text / 四动态键（userMessageBg / weakRule / toolCardBg / selectionBg）合法 undefined；accent 仅 16 档
      // 合法缺席（R08）；余键恒有值——缺值即编程错 fail-loud 于消费
      expect(key in t).toBe(true);
    }
    expect(t.accent).toBeDefined();
    expect(
      ['headingText', 'listMarker', 'listMarkerOrdered'].every((k) => SEMANTIC_KEYS.includes(k as SemanticKey)),
    ).toBe(true);
  });
});

describe('selectionBg 选中填充键（TUI 对标 Codex 批 R29/spec-12——07 篇 L196 翻档注）', () => {
  /** 对标来源色值：codex tui/src/style.rs CHATGPT_BLUE_200 / CHATGPT_BLUE_100 */
  const BLUE_200 = { r: 0x63, g: 0xa8, b: 0xf8 }; // #63A8F8 暗底填充
  const BLUE_100 = { r: 0xa4, g: 0xcd, b: 0xfb }; // #A4CDFB 亮底填充
  const DARK_BG = { r: 30, g: 30, b: 30 };
  const LIGHT_BG = { r: 250, g: 250, b: 250 };

  it('truecolor：填充档按探测背景明暗取色（暗底 Blue 200 / 亮底 Blue 100）', () => {
    expect(resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#63a8f8'));
    expect(resolveTheme(DARK_PALETTE, 'truecolor', LIGHT_BG).selectionBg).toEqual(colorRgb('#a4cdfb'));
    // 亮板暗底 / 暗板亮底：取色只随探测背景（不随板旗标——codex is_light(background) 同构）
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#63a8f8'));
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor', LIGHT_BG).selectionBg).toEqual(colorRgb('#a4cdfb'));
  });

  it('truecolor：与底色对比不足 1.25 换另一档（且仅另一档更优时换）', () => {
    // 底色取 Blue 200 本身：ratio = 1 < 1.25 → 换 Blue 100（其 ratio 更高）
    expect(resolveTheme(DARK_PALETTE, 'truecolor', BLUE_200).selectionBg).toEqual(colorRgb('#a4cdfb'));
    // 底色取 Blue 100 本身：换 Blue 200
    expect(resolveTheme(DARK_PALETTE, 'truecolor', BLUE_100).selectionBg).toEqual(colorRgb('#63a8f8'));
    // 对照：普通暗底与 Blue 200 对比充足 → 不换档
    expect(resolveTheme(DARK_PALETTE, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#63a8f8'));
  });

  it('256 档：填充经 rgbTo256 单源降采（Blue 200 → 75 / Blue 100 → 153）', () => {
    expect(resolveTheme(DARK_PALETTE, '256', DARK_BG).selectionBg).toEqual(rgbTo256(BLUE_200));
    expect(resolveTheme(DARK_PALETTE, '256', LIGHT_BG).selectionBg).toEqual(rgbTo256(BLUE_100));
    // 独立手推（量化段位 48/115/155/195/235）：Blue 200 (99,168,248) → (1,3,5) → 16+36+18+5
    expect(resolveTheme(DARK_PALETTE, '256', DARK_BG).selectionBg).toEqual(color256(75));
    // Blue 100 (164,205,251) → (3,4,5) → 16+108+24+5
    expect(resolveTheme(DARK_PALETTE, '256', LIGHT_BG).selectionBg).toEqual(color256(153));
  });

  it('回退三形全 undefined：16 档 / 探测缺席 / DEFAULT_THEME（消费位回退 inverse + bold）', () => {
    expect(resolveTheme(DARK_PALETTE, '16', DARK_BG).selectionBg).toBeUndefined(); // 低档位色档不可解析
    expect(resolveTheme(DARK_PALETTE, 'truecolor').selectionBg).toBeUndefined(); // 背景未知
    expect(resolveTheme(DARK_PALETTE, '256').selectionBg).toBeUndefined();
    expect(DEFAULT_THEME.selectionBg).toBeUndefined();
  });

  it('内置板本键恒 undefined（动态键无静态定值位——值只由 resolve 件按探测产出）', () => {
    expect(DARK_PALETTE.colors.selectionBg).toBeUndefined();
    expect(LIGHT_PALETTE.colors.selectionBg).toBeUndefined();
  });

  it('自定义板显式带本键 → 板值优先、探测缺席亦在（混合腿不覆写——正常遍历腿已解析）', () => {
    const board = {
      id: 'custom-selection',
      dark: true,
      colors: { ...DARK_PALETTE.colors, selectionBg: { r: 80, g: 40, b: 120 } },
    };
    // 探测在场：板值优先（不被 Blue 200 覆写）
    expect(resolveTheme(board, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#502878'));
    // 探测缺席：板值仍在（自定义板显式带键 = 不依赖探测）
    expect(resolveTheme(board, 'truecolor').selectionBg).toEqual(colorRgb('#502878'));
    // 256 档：板值走 rgbTo256 常规降采
    expect(resolveTheme(board, '256', DARK_BG).selectionBg).toEqual(rgbTo256({ r: 80, g: 40, b: 120 }));
    // 自定义板缺本键 → 回退基板同位键（undefined）→ 动态腿产出（缺键回退）
    const partial = { id: 'custom-partial', dark: true, colors: { ...DARK_PALETTE.colors } };
    expect(resolveTheme(partial, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#63a8f8'));
  });

  it('自定义板缺 userMessageBg（混合传值门关——第三参 undefined）：真探测底经第四参在场仍产出（Wave 1b 冷读闸甲-2——修前红：判据读第三参 → undefined 退反显）', () => {
    const noUserBg = { id: 'custom-no-userbg', dark: true, colors: { ...DARK_PALETTE.colors, accent: ansiColor(3) } };
    const resolved = resolveTheme(noUserBg, 'truecolor', undefined, DARK_BG);
    expect(resolved.userMessageBg).toBeUndefined(); // 背景混合键族仍受传值门统辖
    expect(resolved.toolCardBg).toBeUndefined();
    expect(resolved.selectionBg).toEqual(colorRgb('#63a8f8')); // 选中填充读真探测底
    expect(resolveTheme(noUserBg, '256', undefined, LIGHT_BG).selectionBg).toEqual(color256(153));
    // 仅传第三参（第四参缺省同第三参）→ 旧行为不变：照常产出
    expect(resolveTheme(noUserBg, 'truecolor', DARK_BG).selectionBg).toEqual(colorRgb('#63a8f8'));
    // 第四参缺席（16 档 / 无探测）维持键缺席
    expect(resolveTheme(noUserBg, 'truecolor').selectionBg).toBeUndefined();
    expect(resolveTheme(noUserBg, '16', undefined, DARK_BG).selectionBg).toBeUndefined();
  });

  it('selectionFgOn 缺省前景：两档填充上深藏青 (0,0,46) 对比达标直出 truecolor', () => {
    // 手算 WCAG 对比：Blue 200 上 8.16 / Blue 100 上 12.22——均 ≥ 4.5 不触发校正
    expect(selectionFgOn(colorRgb('#63a8f8'))).toEqual(colorRgb('#00002e'));
    expect(selectionFgOn(colorRgb('#a4cdfb'))).toEqual(colorRgb('#00002e'));
  });

  it('selectionFgOn 256 档：首选色 rgbTo256 量化落 16 黑（两档填充上均对比达标——独立手推）', () => {
    // (0,0,46)：b=46 < 48 → 量化 0 → 三通道 0 → 索引 16；16 在 75 / 153 填充上对比 9.0 / 10.7 ≥ 4.5
    expect(selectionFgOn(color256(75))).toEqual(color256(16));
    expect(selectionFgOn(color256(153))).toEqual(color256(16));
  });

  it('selectionFgOn 256 档校正不足：取对比更高的端点量化（深填充 → 白落灰阶带 255）', () => {
    // 自定义深填充 17 (0,0,95)：首选量化 16 对比仅 1.16 → 端点白经 rgbTo256 单源
    // 量化——无彩走 24 级灰阶带 luma 23 → 232+23 = 255（非 cube 白 231）
    expect(selectionFgOn(color256(17))).toEqual(rgbTo256({ r: 255, g: 255, b: 255 }));
    expect(selectionFgOn(color256(17))).toEqual(color256(255));
  });

  it('selectionFgOn 回退形：16 色板位填充 / 填充缺席 → undefined（终端缺省前景）', () => {
    expect(selectionFgOn(ansiColor(4))).toBeUndefined();
    expect(selectionFgOn(undefined)).toBeUndefined();
  });

  it('selectionFgOn 对比不足触发校正：向更高对比端点混合搜索首个 ≥ 4.5', () => {
    // 填充取深藏青本身：ratio = 1 → 不足；白端点对比更高 → 向白混合
    const bg = colorRgb('#00002e');
    const fg = selectionFgOn(bg);
    expect(fg).toBeDefined();
    expect(typeof fg).toBe('string'); // 真彩形
    // 校正产物必在填充底上达标（对比 ≥ 4.5——与实现判据同式独立复算）
    const lum = (hex: string): number => {
      const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const lin = ch.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
    };
    const a = lum(fg as string);
    const b = lum('#00002e');
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe('userMessageBg 动态混合键（界面美化役批⑦ R2 扩键注）', () => {
  it('探测在场 + 非 16 档 → 按板档混合铸入（dark 白 12% / light 黑 4%）', () => {
    const bg = { r: 100, g: 100, b: 100 };
    // dark：每通道 100 + 0.12×(255−100) = 118.6 → 119（0x77）
    expect(resolveTheme(DARK_PALETTE, 'truecolor', bg).userMessageBg).toEqual(colorRgb('#777777'));
    // light：每通道 100×0.96 = 96（0x60）
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor', bg).userMessageBg).toEqual(colorRgb('#606060'));
    // 256 档照常降采（rgbTo256 单源——背景带低档仍可用）
    expect(resolveTheme(DARK_PALETTE, '256', bg).userMessageBg).toEqual(rgbTo256({ r: 119, g: 119, b: 119 }));
  });

  it('回退三形：16 档降采 / 探测缺席 / 内置板本键恒缺 → 全 undefined（无背景）', () => {
    expect(resolveTheme(DARK_PALETTE, '16', { r: 1, g: 2, b: 3 }).userMessageBg).toBeUndefined(); // 低档位宁可无带不可错色
    expect(resolveTheme(DARK_PALETTE, 'truecolor').userMessageBg).toBeUndefined(); // 探测缺席（OSC 11 未应答/失败）
    expect(DEFAULT_THEME.userMessageBg).toBeUndefined(); // 缺省主题 = dark@16 无探测——无背景
  });

  it('自定义板显式带本键 → 板值优先（混合腿不覆写——正常遍历腿已解析）', () => {
    const board = {
      id: 'custom-bg',
      dark: true,
      colors: { ...DARK_PALETTE.colors, userMessageBg: { r: 16, g: 16, b: 16 } },
    };
    // 探测值在场亦不覆写板值：16,16,16 直出（非混合 118.6 形）
    expect(resolveTheme(board, 'truecolor', { r: 100, g: 100, b: 100 }).userMessageBg).toEqual(colorRgb('#101010'));
  });
});

describe('toolCardBg 动态混合键（TUI 对标 Codex 五件批 C 件 R2——第二背景键）', () => {
  it('探测在场 + 非 16 档 → 按板档混合铸入（dark 白 8% / light 黑 3%——比 userMessageBg 白 12%/黑 4% 弱一档）', () => {
    const bg = { r: 100, g: 100, b: 100 };
    // dark：每通道 100 + 0.08×(255−100) = 112.4 → 112（0x70）——卡面是密集块面弱一档
    expect(resolveTheme(DARK_PALETTE, 'truecolor', bg).toolCardBg).toEqual(colorRgb('#707070'));
    // light：每通道 100×0.97 = 97（0x61）
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor', bg).toolCardBg).toEqual(colorRgb('#616161'));
    // 256 档照常降采（rgbTo256 单源——与 userMessageBg 同链）
    expect(resolveTheme(DARK_PALETTE, '256', bg).toolCardBg).toEqual(rgbTo256({ r: 112, g: 112, b: 112 }));
  });

  it('回退三形：16 档降采 / 探测缺席 / 缺省主题 → 全 undefined（无卡面带）', () => {
    expect(resolveTheme(DARK_PALETTE, '16', { r: 1, g: 2, b: 3 }).toolCardBg).toBeUndefined(); // 低档位宁可无带不可错色
    expect(resolveTheme(DARK_PALETTE, 'truecolor').toolCardBg).toBeUndefined(); // 探测缺席（OSC 11 未应答/失败）
    expect(DEFAULT_THEME.toolCardBg).toBeUndefined(); // 缺省主题 = dark@16 无探测——无卡面
  });

  it('自定义板显式带本键 → 板值优先（混合腿不覆写——探测在场亦不覆写）', () => {
    const board = {
      id: 'custom-card',
      dark: true,
      colors: { ...DARK_PALETTE.colors, toolCardBg: { r: 20, g: 20, b: 20 } },
    };
    expect(resolveTheme(board, 'truecolor', { r: 100, g: 100, b: 100 }).toolCardBg).toEqual(colorRgb('#141414'));
  });
});

describe('weakRule 动态混合键（V-3 注⑨——弱存在感线取色链）', () => {
  /** 自定义板夹具：text 定义（GitHub dark fg #e6edf3）+ bg 键带值（探测传值门放行形） */
  const CUSTOM_FG_BOARD = {
    id: 'custom-fg',
    dark: true,
    colors: { ...DARK_PALETTE.colors, text: { r: 230, g: 237, b: 243 }, userMessageBg: { r: 16, g: 16, b: 16 } },
  };
  const BG = { r: 13, g: 17, b: 23 }; // GitHub dark bg #0d1117

  it('fg @ 20% alpha 混探测 bg：逐通道 round(fg×0.2 + bg×0.8)', () => {
    // r: 230×0.2+13×0.8=56.4→56；g: 237×0.2+17×0.8=61；b: 243×0.2+23×0.8=67
    expect(resolveTheme(CUSTOM_FG_BOARD, 'truecolor', BG).weakRule).toEqual(colorRgb('#383d43'));
  });

  it('256 档照常降采（rgbTo256 饱和度感知量化单源——与 userMessageBg 同链）', () => {
    expect(resolveTheme(CUSTOM_FG_BOARD, '256', BG).weakRule).toEqual(rgbTo256({ r: 56, g: 61, b: 67 }));
  });

  it('自定义板显式带本键 → 板值优先（混合腿不覆写）', () => {
    const board = { ...CUSTOM_FG_BOARD, colors: { ...CUSTOM_FG_BOARD.colors, weakRule: { r: 40, g: 40, b: 40 } } };
    expect(resolveTheme(board, 'truecolor', BG).weakRule).toEqual(colorRgb('#282828'));
  });

  it('回退四形全 undefined：16 档 / 探测缺席 / 主题 fg 缺席（内置板 text 恒缺）/ fg 色板位（AnsiColor RGB 不可知）', () => {
    expect(resolveTheme(CUSTOM_FG_BOARD, '16', BG).weakRule).toBeUndefined(); // 低档位不产半吊混合色
    expect(resolveTheme(CUSTOM_FG_BOARD, 'truecolor').weakRule).toBeUndefined(); // OSC 11 未应答/失败
    expect(resolveTheme(DARK_PALETTE, 'truecolor', BG).weakRule).toBeUndefined(); // text=undefined 终端缺省前景——无混合基即无键
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 255, g: 255, b: 255 }).weakRule).toBeUndefined();
    const ansiFgBoard = {
      id: 'custom-ansi-fg',
      dark: true,
      colors: { ...DARK_PALETTE.colors, text: ansiColor(7), userMessageBg: { r: 16, g: 16, b: 16 } },
    };
    expect(resolveTheme(ansiFgBoard, 'truecolor', BG).weakRule).toBeUndefined(); // 色板位 RGB 随终端用户配置——同缺席诚实回退
    expect(DEFAULT_THEME.weakRule).toBeUndefined(); // 缺省主题 = dark@16 双缺席
  });

  it('亮底安全规则：混合产色与背景逐通道差均值 < 8 → 键缺席（判据定值回填——V-3 注⑨⑤）', () => {
    // bg 恒 13：fg 55 → blend=round(11+10.4)=21 差 8（阈值上可见）；fg 50 → blend=round(10+10.4)=20 差 7（不足回退）
    const boardOf = (fg: number) => ({
      id: `custom-${fg}`,
      dark: true,
      colors: { ...DARK_PALETTE.colors, text: { r: fg, g: fg, b: fg }, userMessageBg: { r: 16, g: 16, b: 16 } },
    });
    const grayBg = { r: 13, g: 13, b: 13 };
    expect(resolveTheme(boardOf(55), 'truecolor', grayBg).weakRule).toEqual(colorRgb('#151515'));
    expect(resolveTheme(boardOf(50), 'truecolor', grayBg).weakRule).toBeUndefined(); // 对比不足 → 消费位回退 fg+dim 既有形
  });
});

describe('shimmer 混色对键（挖掘 35 轮 B0+B3 + Wave 1b 冷读闸甲-1——忙指示扫光真彩档取色链）', () => {
  /** 自定义板夹具：text 定义（GitHub dark fg #e6edf3） */
  const CUSTOM_FG_BOARD = {
    id: 'custom-fg',
    dark: true,
    colors: { ...DARK_PALETTE.colors, text: { r: 230, g: 237, b: 243 } },
  };
  const BG = { r: 13, g: 17, b: 23 }; // GitHub dark bg #0d1117
  const PROBED_FG = { r: 200, g: 210, b: 220 };

  it('truecolor 档 shimmer 恒定值：基色三源（主题 text → 探测前景 → 中性常量 128）与高光两源（真探测底 → 常量 255）', () => {
    // ① 主题 text 可展 + 真探测底在场
    expect(resolveTheme(CUSTOM_FG_BOARD, 'truecolor', BG).shimmer).toEqual({
      base: { r: 230, g: 237, b: 243 },
      highlight: { r: 13, g: 17, b: 23 },
    });
    // ② 主题 text 缺席（内置两板）+ 无探测 → 中性常量基色 (128,128,128) + 白高光 (255,255,255)（修前红：undefined）
    expect(resolveTheme(DARK_PALETTE, 'truecolor').shimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: { r: 255, g: 255, b: 255 },
    });
    expect(resolveTheme(LIGHT_PALETTE, 'truecolor').shimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: { r: 255, g: 255, b: 255 },
    });
    // ③ 内置板 + 探测底在场、前景缺席 → 中性常量基色 + 探测底高光
    expect(resolveTheme(DARK_PALETTE, 'truecolor', BG).shimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: BG,
    });
    // ④ 自定义板缺 userMessageBg（第三参 undefined）但真探测底（第四参）在场 → 高光仍取真探测底
    expect(resolveTheme(CUSTOM_FG_BOARD, 'truecolor', undefined, BG).shimmer).toEqual({
      base: { r: 230, g: 237, b: 243 },
      highlight: BG,
    });
    // ⑤ 自定义板 text 缺席 + 探测底缺席 + 探测前景在场（第五参）
    expect(resolveTheme(DARK_PALETTE, 'truecolor', undefined, undefined, PROBED_FG).shimmer).toEqual({
      base: PROBED_FG,
      highlight: { r: 255, g: 255, b: 255 },
    });
    // ⑥ 主题 text 优先于探测前景
    expect(resolveTheme(CUSTOM_FG_BOARD, 'truecolor', BG, BG, PROBED_FG).shimmer).toEqual({
      base: { r: 230, g: 237, b: 243 },
      highlight: BG,
    });
  });

  it('非 truecolor 档（256 / 16）shimmer 维持 undefined（走阶梯与 600ms 交替回退）', () => {
    expect(resolveTheme(CUSTOM_FG_BOARD, '256', BG).shimmer).toBeUndefined(); // 阶梯档不走混色
    expect(resolveTheme(DARK_PALETTE, '256', BG).shimmer).toBeUndefined();
    expect(resolveTheme(DARK_PALETTE, '16', BG).shimmer).toBeUndefined();
    expect(DEFAULT_THEME.shimmer).toBeUndefined(); // 缺省主题 = dark@16
  });
});

describe('builtinPalette（档 → 板）', () => {
  it('显式档映射恒等返回（dark/light 两板）', () => {
    expect(builtinPalette('dark')).toBe(DARK_PALETTE);
    expect(builtinPalette('light')).toBe(LIGHT_PALETTE);
    expect(DARK_PALETTE.id).toBe('dark');
    expect(LIGHT_PALETTE.id).toBe('light');
  });

  it('板源值构造合法（静态表错值启动即抛——此处锁表值域不抛）', () => {
    for (const palette of [DARK_PALETTE, LIGHT_PALETTE]) {
      expect(palette.colors.accent).toBeDefined();
      expect(palette.colors.text).toBeUndefined();
    }
  });
});

describe('detectColorDepth（env 组合矩阵）', () => {
  it('COLORTERM 真彩标记两形（truecolor / 24bit）', () => {
    expect(detectColorDepth({ COLORTERM: 'truecolor' })).toBe('truecolor');
    expect(detectColorDepth({ COLORTERM: '24bit' })).toBe('truecolor');
  });

  it('COLORTERM 有值非真彩 → 保守 256；无值兜底 16', () => {
    expect(detectColorDepth({ COLORTERM: 'yes' })).toBe('256');
    expect(detectColorDepth({})).toBe('16');
    expect(detectColorDepth({ TERM: 'xterm' })).toBe('16');
  });

  it('TERM 256color 尾判（tmux/screen 内层主流形）', () => {
    expect(detectColorDepth({ TERM: 'xterm-256color' })).toBe('256');
    expect(detectColorDepth({ TERM: 'screen-256color' })).toBe('256');
    expect(detectColorDepth({ TERM: 'tmux-256color' })).toBe('256');
  });

  it('COLORTERM 优先于 TERM（同场组合）', () => {
    expect(detectColorDepth({ COLORTERM: 'truecolor', TERM: 'xterm-256color' })).toBe('truecolor');
    expect(detectColorDepth({ COLORTERM: '', TERM: 'xterm-256color' })).toBe('256');
  });
});

describe('parseOsc11Reply（应答解析——位宽归一与诚实拒）', () => {
  it('四位宽形（xterm/kitty 主流）：ffff → 255、0000 → 0', () => {
    expect(parseOsc11Reply('11;rgb:ffff/ffff/ffff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseOsc11Reply('11;rgb:0000/0000/0000')).toEqual({ r: 0, g: 0, b: 0 });
    expect(parseOsc11Reply('11;rgb:c0c0/c0c0/c0c0')).toEqual({ r: 192, g: 192, b: 192 });
  });

  it('少位宽形归一：一位 [0,15] / 两位 [0,255] / 三位 [0,4095]', () => {
    expect(parseOsc11Reply('11;rgb:0/7/f')).toEqual({ r: 0, g: 119, b: 255 }); // 7/15×255=119
    expect(parseOsc11Reply('11;rgb:af/af/af')).toEqual({ r: 175, g: 175, b: 175 });
    expect(parseOsc11Reply('11;rgb:000/800/fff')).toEqual({ r: 0, g: 128, b: 255 }); // 2048/4095×255≈127.5→128
  });

  it('非 11 码 / 非 rgb 形 / 越界位宽 / 空串 → null 诚实拒', () => {
    expect(parseOsc11Reply('10;rgb:0/0/0')).toBeNull(); // 前景色码归 parseOsc10Reply
    expect(parseOsc11Reply('11;rgb:zz/0/0')).toBeNull();
    expect(parseOsc11Reply('11;rgb:01234/0/0')).toBeNull(); // 5 位越界
    expect(parseOsc11Reply('')).toBeNull();
    expect(parseOsc11Reply('11;rgb:0/0')).toBeNull(); // 两段缺一
  });
});

describe('parseOsc10Reply（前景色应答解析——位宽归一与诚实拒，Wave 1b 冷读闸甲-1）', () => {
  it('一位至四位宽形归一与 OSC 11 同律', () => {
    expect(parseOsc10Reply('10;rgb:ffff/ffff/ffff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseOsc10Reply('10;rgb:0/7/f')).toEqual({ r: 0, g: 119, b: 255 });
    expect(parseOsc10Reply('10;rgb:c8c8/d2d2/dcdc')).toEqual({ r: 200, g: 210, b: 220 });
  });

  it('非 10 码 / 非 rgb 形 / 越界位宽 / 空串 → null 诚实拒', () => {
    expect(parseOsc10Reply('11;rgb:0/0/0')).toBeNull(); // 背景色码归 parseOsc11Reply
    expect(parseOsc10Reply('12;rgb:0/0/0')).toBeNull();
    expect(parseOsc10Reply('10;rgb:zz/0/0')).toBeNull();
    expect(parseOsc10Reply('10;rgb:01234/0/0')).toBeNull();
    expect(parseOsc10Reply('')).toBeNull();
  });
});

describe('isDarkBackground / paletteForBackground（明暗裁定）', () => {
  it('判例三值：黑底暗 / 白底亮 / GitHub dark 底 #0d1117 暗', () => {
    expect(isDarkBackground({ r: 0, g: 0, b: 0 })).toBe(true);
    expect(isDarkBackground({ r: 255, g: 255, b: 255 })).toBe(false);
    expect(isDarkBackground({ r: 0x0d, g: 0x11, b: 0x17 })).toBe(true);
  });

  it('背景 → 板单源（auto 档与 probe 回执路共用）', () => {
    expect(paletteForBackground({ r: 0, g: 0, b: 0 })).toBe(DARK_PALETTE);
    expect(paletteForBackground({ r: 255, g: 255, b: 255 })).toBe(LIGHT_PALETTE);
  });
});
