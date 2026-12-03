/**
 * 自定义主题文件件测试（/themes 批——07 §4.1 R2 挂账解挂批）：主题名合法形
 * 边界、目录清单（缺席空表/仅 .json/名合法过滤/字典序）、载入四色形与坏文件
 * 处置律（整文件拒载不捡拾好键/未知键忽略照载）、overlayBoard 缺键回退合成。
 *
 * 真盘临时目录（文件 IO 件全栈惯例——settings-store.test 同形）。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';
import { ansiColor, color256, colorRgb, rgbChannels } from '../../engine/index.js';
import { DARK_PALETTE, LIGHT_PALETTE } from './palette.js';
import { resolveTheme } from './resolve.js';
import {
  CUSTOM_THEME_DIR,
  isValidCustomThemeName,
  listCustomThemeNames,
  loadCustomThemeColors,
  overlayBoard,
} from './custom.js';

/** 临时数据目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function tmpDataDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** 在数据目录写一个自定义主题文件（父目录自动建） */
function writeTheme(dataDir: string, name: string, content: string): string {
  const themeDir = join(dataDir, CUSTOM_THEME_DIR);
  mkdirSync(themeDir, { recursive: true });
  const path = join(themeDir, `${name}.json`);
  writeFileSync(path, content, 'utf8');
  return path;
}

function captureWarn(): { warnings: string[]; warn: (m: string) => void } {
  const warnings: string[] = [];
  return { warnings, warn: (m) => void warnings.push(m) };
}

describe('isValidCustomThemeName（合法形单段 + 无 traversal）', () => {
  it('合法：字母/数字起头，可含点下划线连字符，帽 64', () => {
    for (const name of ['a', 'A1', 'my-theme', 'My.Theme_2', 'x'.repeat(64)]) {
      expect(isValidCustomThemeName(name)).toBe(true);
    }
  });
  it('非法：路径分隔符/首点/空串/超帽/非 ASCII', () => {
    for (const name of ['', '.hidden', '..', 'a/b', 'a\\b', 'x'.repeat(65), '主题']) {
      expect(isValidCustomThemeName(name)).toBe(false);
    }
  });
});

describe('listCustomThemeNames（目录快照）', () => {
  it('目录缺席 = 空表零负担', () => {
    expect(listCustomThemeNames(tmpDataDir('theme-nodir-'))).toEqual([]);
  });
  it('只收 .json 且名合法形；非 .json 后缀/非法名/子目录滤除；字典序稳定', () => {
    const dir = tmpDataDir('theme-list-');
    const themeDir = join(dir, CUSTOM_THEME_DIR);
    mkdirSync(themeDir, { recursive: true });
    writeFileSync(join(themeDir, 'zeta.json'), '{}');
    writeFileSync(join(themeDir, 'alpha.json'), '{}');
    writeFileSync(join(themeDir, 'readme.txt'), 'x'); // 非 .json
    writeFileSync(join(themeDir, '.hidden.json'), 'x'); // 首点非法名
    mkdirSync(join(themeDir, 'sub.json')); // 同名子目录——isFile 滤除
    expect(listCustomThemeNames(dir)).toEqual(['alpha', 'zeta']);
  });
});

describe('loadCustomThemeColors（四色形 + 坏文件处置律）', () => {
  it('hex 串两形（#rrggbb / #rgb）→ RgbChannels 真彩形', () => {
    const dir = tmpDataDir('theme-hex-');
    writeTheme(dir, 'six', JSON.stringify({ accent: '#8b949e' }));
    writeTheme(dir, 'three', JSON.stringify({ accent: '#f80' }));
    expect(loadCustomThemeColors(dir, 'six')).toEqual({ accent: rgbChannels(colorRgb('#8b949e')) });
    expect(loadCustomThemeColors(dir, 'three')).toEqual({ accent: rgbChannels(colorRgb('#ff8800')) });
  });
  it('数值两档：0-15 = AnsiColor、16-255 = Color256；其余范围坏形', () => {
    const dir = tmpDataDir('theme-num-');
    writeTheme(dir, 'ok', JSON.stringify({ accent: 4, secondary: 200 }));
    expect(loadCustomThemeColors(dir, 'ok')).toEqual({ accent: ansiColor(4), secondary: color256(200) });
    writeTheme(dir, 'neg', JSON.stringify({ accent: -1 }));
    expect(loadCustomThemeColors(dir, 'neg')).toBeNull();
    writeTheme(dir, 'over', JSON.stringify({ accent: 256 }));
    expect(loadCustomThemeColors(dir, 'over')).toBeNull();
  });
  it('ExactColor 对象形（rgb hex 串 / rgb 通道对象 + ansi16）', () => {
    const dir = tmpDataDir('theme-exact-');
    writeTheme(dir, 'hexrgb', JSON.stringify({ accent: { rgb: '#8b949e', ansi16: 6 } }));
    writeTheme(dir, 'chanrgb', JSON.stringify({ accent: { rgb: { r: 139, g: 148, b: 158 }, ansi16: 6 } }));
    const expected = { rgb: rgbChannels(colorRgb('#8b949e')), ansi16: ansiColor(6) };
    expect(loadCustomThemeColors(dir, 'hexrgb')).toEqual({ accent: expected });
    expect(loadCustomThemeColors(dir, 'chanrgb')).toEqual({ accent: expected });
    // ansi16 坏档（16 越界）= 整文件拒载
    writeTheme(dir, 'bad16', JSON.stringify({ accent: { rgb: '#8b949e', ansi16: 16 } }));
    expect(loadCustomThemeColors(dir, 'bad16')).toBeNull();
  });
  it('R08 ExactColor 对象 ansi16 可缺省（`{rgb}` 单键形照载——16 档回退终端缺省前景；修前 = 坏形整文件拒载）', () => {
    const dir = tmpDataDir('theme-no16-');
    writeTheme(dir, 'no16', JSON.stringify({ accent: { rgb: '#63a8f8' } }));
    const colors = loadCustomThemeColors(dir, 'no16');
    expect(colors).toEqual({ accent: { rgb: rgbChannels(colorRgb('#63a8f8')) } });
    // 合成板解析：truecolor 主值直出、16 档键缺席（Reset 语义——不硬映射 ANSI 色位）
    const board = overlayBoard(DARK_PALETTE, colors!);
    expect(resolveTheme(board, 'truecolor').accent).toEqual(colorRgb('#63a8f8'));
    expect(resolveTheme(board, '16').accent).toBeUndefined();
    // ansi16 坏形（非整数 / 越界）仍整文件拒载——可缺省不等于放宽值域
    writeTheme(dir, 'str16', JSON.stringify({ accent: { rgb: '#63a8f8', ansi16: '6' } }));
    expect(loadCustomThemeColors(dir, 'str16')).toBeNull();
    writeTheme(dir, 'neg16', JSON.stringify({ accent: { rgb: '#63a8f8', ansi16: -1 } }));
    expect(loadCustomThemeColors(dir, 'neg16')).toBeNull();
    // rgb 缺席的空对象非 ExactColor 形 → 坏形拒载（防 `{}` 被当成「全缺省」键）
    writeTheme(dir, 'empty', JSON.stringify({ accent: {} }));
    expect(loadCustomThemeColors(dir, 'empty')).toBeNull();
  });
  it('文件缺席/读失败/非法 JSON/顶层非对象 = null + warn 点名', () => {
    const dir = tmpDataDir('theme-bad-');
    const absent = captureWarn();
    expect(loadCustomThemeColors(dir, 'ghost', { warn: absent.warn })).toBeNull();
    expect(absent.warnings.join('\n')).toContain('主题文件不存在');
    const { warnings, warn } = captureWarn();
    writeTheme(dir, 'broken', '{not json');
    expect(loadCustomThemeColors(dir, 'broken', { warn })).toBeNull();
    expect(warnings.join('\n')).toContain('JSON 解析失败');
    writeTheme(dir, 'array', '[1,2]');
    expect(loadCustomThemeColors(dir, 'array', { warn })).toBeNull();
    expect(warnings.join('\n')).toContain('顶层须为对象');
  });
  it('任一色值坏形 = 整文件拒载（好键不捡拾）——坏值点名', () => {
    const dir = tmpDataDir('theme-mixed-');
    writeTheme(dir, 'mixed', JSON.stringify({ accent: '#f80', secondary: 'not-a-color' }));
    const { warnings, warn } = captureWarn();
    expect(loadCustomThemeColors(dir, 'mixed', { warn })).toBeNull();
    expect(warnings.join('\n')).toContain('键 secondary 的色值格式不对');
  });
  it('未知键 warn 忽略照载（非坏值——与色值坏形分立）', () => {
    const dir = tmpDataDir('theme-unknown-');
    writeTheme(dir, 'extra', JSON.stringify({ accent: '#f80', fontFamily: 'x' }));
    const { warnings, warn } = captureWarn();
    expect(loadCustomThemeColors(dir, 'extra', { warn })).toEqual({ accent: rgbChannels(colorRgb('#ff8800')) });
    expect(warnings.join('\n')).toContain('未知键 fontFamily');
  });
  it('空对象 = 空覆盖表（全键回退基板——合成零覆盖）', () => {
    const dir = tmpDataDir('theme-empty-');
    writeTheme(dir, 'blank', '{}');
    expect(loadCustomThemeColors(dir, 'blank')).toEqual({});
  });
  it('R82／R83 三键入册照载（修前红：warning / historyPromptBg / userMessageText 为未知键点名忽略）——合成板解析三档行为', () => {
    const dir = tmpDataDir('theme-r83-');
    writeTheme(
      dir,
      'hist',
      JSON.stringify({ historyPromptBg: '#101820', userMessageText: 255, warning: { rgb: '#c4a767', ansi16: 3 } }),
    );
    const { warnings, warn } = captureWarn();
    const colors = loadCustomThemeColors(dir, 'hist', { warn });
    expect(warnings).toEqual([]); // 无未知键警告
    expect(colors).toEqual({
      historyPromptBg: rgbChannels(colorRgb('#101820')),
      userMessageText: color256(255),
      warning: { rgb: rgbChannels(colorRgb('#c4a767')), ansi16: ansiColor(3) },
    });
    // 合成板：历史带显式值优先（探测在场亦不覆写）、回退前景板值优先、warning 16 档覆写位
    const board = overlayBoard(DARK_PALETTE, colors!);
    const tc = resolveTheme(board, 'truecolor', { r: 18, g: 20, b: 30 });
    expect(tc.historyPromptBg).toEqual(colorRgb('#101820'));
    expect(tc.userMessageText).toEqual(color256(255));
    expect(tc.warning).toEqual(colorRgb('#c4a767'));
    expect(resolveTheme(board, '16').warning).toEqual(ansiColor(3));
    expect(resolveTheme(board, '256').historyPromptBg).toEqual(color256(233)); // (16,24,32) → 灰阶 18
  });
});

describe('overlayBoard（缺键回退合成单源）', () => {
  it('覆盖键胜、缺键回退基板同位键；dark 旗取基板', () => {
    const board = overlayBoard(DARK_PALETTE, { accent: ansiColor(3) });
    expect(board.dark).toBe(true);
    expect(board.colors.accent).toEqual(ansiColor(3)); // 覆盖键
    expect(board.colors.secondary).toEqual(DARK_PALETTE.colors.secondary); // 回退键
  });
  it('空覆盖 = 基板同板（值恒等）', () => {
    expect(overlayBoard(LIGHT_PALETTE, {}).colors).toEqual(LIGHT_PALETTE.colors);
    expect(overlayBoard(LIGHT_PALETTE, {}).dark).toBe(false);
  });
});
