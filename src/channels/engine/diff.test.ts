/**
 * diff 行差分件测试（07 引擎节件 3——EL 纪律 / 双零 / 未变行零写出 /
 * 光标帧尾落位去重）。纯函数层：CellGrid 双帧比对、字面 ANSI 断言。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid } from './cell.js';
import { renderFrameDiff } from './diff.js';
import { ansiColor, color256, colorRgb } from './types.js';

const EL = '\x1b[K';
const SGR_RESET = '\x1b[0m';
const HIDE = '\x1b[?25l';
const SHOW = '\x1b[?25h';

/** 快捷建帧：给定行文本数组写入同几何网格 */
function frameOf(lines: string[], cols = 20, rows = 6): CellGrid {
  const grid = new CellGrid(cols, rows);
  lines.forEach((text, row) => grid.writeText(row, 0, text));
  return grid;
}

describe('零写出纪律', () => {
  it('双零：内容与光标均零变更 → 整帧零写出', () => {
    const a = frameOf(['hello', 'world']);
    const b = frameOf(['hello', 'world']);
    expect(renderFrameDiff(a, b)).toBe('');
  });

  it('未变行零写出：只变一行则其余行内容不出现', () => {
    const a = frameOf(['first', 'second', 'third']);
    const b = frameOf(['first', 'SECOND', 'third']);
    const out = renderFrameDiff(a, b);
    expect(out).toContain('SECOND');
    expect(out).not.toContain('first');
    expect(out).not.toContain('third');
  });
});

describe('行差分与 EL 纪律', () => {
  it('新写行：定位 + 内容直写、无 EL（旧帧无残留可清）', () => {
    const a = new CellGrid(20, 6);
    const b = frameOf(['hi']);
    const out = renderFrameDiff(a, b);
    expect(out).toContain('\x1b[1;1H'); // CUP(0,0)
    expect(out).toContain('hi');
    expect(out).not.toContain(EL); // 无残留——不发 EL
  });

  it('行缩短：内容末残留 → SGR 复位 + EL（BCE 前置复位）', () => {
    const a = frameOf(['hello']);
    const b = frameOf(['he']);
    const out = renderFrameDiff(a, b);
    expect(out).toContain('he');
    expect(out).toContain(SGR_RESET + EL); // 复位紧邻 EL
    // EL 纪律负断言：擦除不走空格填充（输出无 ≥2 连续空格游程）
    expect(out).not.toMatch(/ {2,}/);
  });

  it('行清空：整行变空白 → 定位行首 + 复位 + EL、零空格填充', () => {
    const a = frameOf(['hello']);
    const b = frameOf(['']);
    const out = renderFrameDiff(a, b);
    expect(out).toContain('\x1b[1;1H' + SGR_RESET + EL);
    expect(out).not.toMatch(/ {2,}/);
  });

  it('行中内容洞：空格写字面（绝对列位不漂移）、尾洞交 EL', () => {
    const a = frameOf(['abc']);
    const b = frameOf(['a c']); // 中洞空格
    const out = renderFrameDiff(a, b);
    expect(out).toContain('a c');
  });

  it('样式行：属性 + 16 色经 SGR 序列落字节', () => {
    const grid = new CellGrid(20, 4);
    grid.writeText(0, 0, 'red', { fg: ansiColor(1), bold: true });
    const out = renderFrameDiff(new CellGrid(20, 4), grid);
    expect(out).toContain('\x1b[1;31m'); // bold(1) + fg red(31)
    expect(out).toContain('red');
  });
});

describe('帧尾光标统一落位（显隐态跨帧去重）', () => {
  it('隐 → 显：先定位后 SHOW（防无 2026 终端旧位闪现，P0-7）', () => {
    const a = frameOf(['x']);
    const b = frameOf(['x']);
    b.setCursor(0, 1);
    const out = renderFrameDiff(a, b);
    expect(out.endsWith('\x1b[1;2H' + SHOW)).toBe(true);
  });

  it('显 → 隐：HIDE', () => {
    const a = frameOf(['x']);
    a.setCursor(0, 0);
    const b = frameOf(['x']);
    const out = renderFrameDiff(a, b);
    expect(out).toBe(HIDE);
  });

  it('同态去重：声明值全等且内容零变 → 光标零序列', () => {
    const a = frameOf(['x']);
    a.setCursor(0, 1);
    const b = frameOf(['x']);
    b.setCursor(0, 1);
    expect(renderFrameDiff(a, b)).toBe('');
  });

  it('同态但内容有写出：帧首抑制 + 帧尾先定位后恢复显示（配对，P0-7）', () => {
    const a = frameOf(['x']);
    a.setCursor(0, 1);
    const b = frameOf(['y']); // 内容变、光标同态
    b.setCursor(0, 1);
    const out = renderFrameDiff(a, b);
    expect(out.startsWith(HIDE)).toBe(true); // 帧首抑制
    expect(out.endsWith('\x1b[1;2H' + SHOW)).toBe(true); // 帧尾先定位后恢复
  });

  it('光标位置迁移：帧尾先定位后显示（P0-7）', () => {
    const a = frameOf(['x']);
    a.setCursor(0, 0);
    const b = frameOf(['x']);
    b.setCursor(2, 3);
    const out = renderFrameDiff(a, b);
    expect(out.endsWith('\x1b[3;4H' + SHOW)).toBe(true);
  });
});

describe('前置条件执法', () => {
  it('两帧几何不同 → fail-loud（resize 路径不走帧差分）', () => {
    const a = new CellGrid(20, 4);
    const b = new CellGrid(21, 4);
    expect(() => renderFrameDiff(a, b)).toThrow(/几何不同/);
  });
});

describe('OSC-8 超链接双维切游程（R131——(style, href) 与无链帧零字节变）', () => {
  const OSC8_OPEN = (url: string) => `\x1b]8;;${url}\x1b\\`;
  const OSC8_CLOSE = '\x1b]8;;\x1b\\';

  it('单链段发射 ST 终界 OSC-8，段前与段尾裸文本不入链，行尾必闭合', () => {
    const a = new CellGrid(30, 3);
    const b = new CellGrid(30, 3);
    b.writeText(0, 0, 'see ');
    b.writeText(0, 4, 'docs', { underline: true }, 'https://example.com');
    b.writeText(0, 8, ' ok');
    const out = renderFrameDiff(a, b);
    expect(out).toBe(
      `${HIDE}\x1b[1;1H${SGR_RESET}see ${SGR_RESET}\x1b[4m${OSC8_OPEN('https://example.com')}docs${OSC8_CLOSE}${SGR_RESET} ok`,
    );
  });

  it('行尾未闭链在 EL 擦除与下下行前闭合（不留悬垂链、不包裹 EL）', () => {
    const a = frameOf(['old content here', 'second'], 20, 3);
    const b = new CellGrid(20, 3);
    b.writeText(0, 0, 'link', { fg: ansiColor(4) }, 'https://a.example');
    b.writeText(1, 0, 'second');
    const out = renderFrameDiff(a, b);
    expect(out).toBe(
      `${HIDE}\x1b[1;1H${SGR_RESET}${SGR_RESET}\x1b[34m${OSC8_OPEN('https://a.example')}link${OSC8_CLOSE}${SGR_RESET}${EL}`,
    );
  });

  it('同样式异 href 切换先闭旧链再开新链；同 href 换样式不断链', () => {
    const a = new CellGrid(30, 2);
    const b = new CellGrid(30, 2);
    const ul = { underline: true };
    const ulBold = { underline: true, bold: true };
    // A → B（同样式异链）：先闭 A 再开 B，不重复复位 SGR
    b.writeText(0, 0, 'AA', ul, 'https://a.example');
    b.writeText(0, 2, 'BB', ul, 'https://b.example');
    // B → B（同链异样式）：仅切 SGR，不闭不开链
    b.writeText(0, 4, 'CC', ulBold, 'https://b.example');
    const out = renderFrameDiff(a, b);
    expect(out).toBe(
      `${HIDE}\x1b[1;1H${SGR_RESET}${SGR_RESET}\x1b[4m${OSC8_OPEN('https://a.example')}AA${OSC8_CLOSE}${OSC8_OPEN('https://b.example')}BB${SGR_RESET}\x1b[1;4mCC${OSC8_CLOSE}`,
    );
  });

  it('仅 href 变更触发增量重画（同字素同样式、不同链目标）', () => {
    const a = new CellGrid(20, 2);
    const b = new CellGrid(20, 2);
    a.writeText(0, 0, 'go', { underline: true }, 'https://old.example');
    b.writeText(0, 0, 'go', { underline: true }, 'https://new.example');
    const out = renderFrameDiff(a, b);
    expect(out).toContain(OSC8_OPEN('https://new.example'));
    expect(out).toContain(OSC8_CLOSE);
  });

  it('URL 控制字符清洗防 OSC 逃逸注入；全控制字符 href 视同无链', () => {
    const a = new CellGrid(30, 3);
    const b = new CellGrid(30, 3);
    // 含 ESC / BEL / LF / C1 ST(\x9c) 的恶意 URL
    b.writeText(0, 0, 'bad', undefined, 'https://ex.com/\x1b\\evil\x07\n\x9c');
    // 纯控制字符：清洗后为空，不发射 OSC-8
    b.writeText(1, 0, 'none', undefined, '\x1b\x07\x9c');
    const out = renderFrameDiff(a, b);
    expect(out).toContain(`${OSC8_OPEN('https://ex.com/\\evil')}bad${OSC8_CLOSE}`);
    // 除预期 OSC-8 与常规 SGR/CUP/HIDE 外，清洗后 URL 不得提前闭合或注入 BEL/LF/C1
    expect(out).not.toContain('\x07');
    expect(out).not.toContain('\n');
    expect(out).not.toContain('\x9c');
    // 第 2 行 'none' 前后不得出现 OSC-8
    expect(out).toContain(`\x1b[2;1H${SGR_RESET}none`);
  });

  it('无链帧逐字节零变化基线锁（与改造前实测逐字节 100% 相等）', () => {
    // 空→空
    expect(renderFrameDiff(new CellGrid(20, 6), new CellGrid(20, 6))).toBe('');

    // 多行多档色首帧
    const b1 = new CellGrid(20, 6);
    b1.writeText(0, 0, 'hello 中文世界');
    b1.writeText(1, 0, 'flag 🇨🇳 tone 👍🏿 ok');
    b1.writeText(2, 0, 'styled', { inverse: true, underline: true });
    b1.writeText(3, 0, '16/256/rgb', { fg: ansiColor(1), bg: color256(17), bold: true });
    b1.writeText(4, 0, 'rgb', { fg: colorRgb('#ff8800'), dim: true, strikethrough: true });
    b1.writeText(5, 0, 'tail');
    expect(renderFrameDiff(new CellGrid(20, 6), b1)).toBe(
      '\u001b[?25l\u001b[1;1H\u001b[0mhello 中文世界\u001b[2;1H\u001b[0mflag 🇨🇳 tone 👍🏿 ok\u001b[3;1H\u001b[0m\u001b[0m\u001b[4;7mstyled\u001b[4;1H\u001b[0m\u001b[0m\u001b[1;31;48;5;17m16/256/rgb\u001b[5;1H\u001b[0m\u001b[0m\u001b[2;9;38;2;255;136;0mrgb\u001b[6;1H\u001b[0mtail',
    );

    // 缩短 + 残留 EL + 光标
    const a2 = new CellGrid(20, 6);
    a2.writeText(0, 0, 'hello world 中文', { fg: ansiColor(3) });
    a2.writeText(1, 0, 'x');
    const b2 = new CellGrid(20, 6);
    b2.writeText(0, 0, 'hi', { fg: ansiColor(3), bold: true });
    b2.writeText(1, 0, 'x');
    b2.setCursor(1, 0);
    expect(renderFrameDiff(a2, b2)).toBe(
      '\u001b[?25l\u001b[1;1H\u001b[0m\u001b[0m\u001b[1;33mhi\u001b[0m\u001b[K\u001b[2;1H\u001b[?25h',
    );

    // 清行 + 中洞 + 光标迁移
    const a3 = new CellGrid(20, 6);
    a3.writeText(0, 0, 'abc', { underline: true });
    a3.writeText(1, 0, 'gone');
    a3.setCursor(0, 2);
    const b3 = new CellGrid(20, 6);
    b3.writeText(1, 0, 'a');
    b3.writeText(1, 2, 'c');
    b3.setCursor(1, 1);
    expect(renderFrameDiff(a3, b3)).toBe(
      '\u001b[?25l\u001b[1;1H\u001b[0m\u001b[K\u001b[2;1H\u001b[0ma c\u001b[0m\u001b[K\u001b[2;2H\u001b[?25h',
    );
  });
});
