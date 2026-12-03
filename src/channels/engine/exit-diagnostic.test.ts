import { describe, expect, it } from 'vitest';
import { foldExitDiagnostic } from './exit-diagnostic.js';

/** 行分隔符 LS 与段分隔符 PS——码点构造（源码不落裸字面量） */
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

describe('foldExitDiagnostic（N4 R75——硬退诊断折叠消毒单源）', () => {
  it('多行（LF / CRLF / LS / PS）折叠为单空格分隔的单行并裁剪首尾空白', () => {
    expect(foldExitDiagnostic('  line1\nline2\r\nline3  ')).toBe('line1 line2 line3');
    expect(foldExitDiagnostic(`a\rbb${LS}c${PS}d`)).toBe('a bb c d');
    // 连续换行折叠为单空格
    expect(foldExitDiagnostic('x\n\n\ny')).toBe('x y');
  });

  it('剥除 ESC / BEL / NUL / C1 控制字符（防终端执行），TAB 保留', () => {
    expect(foldExitDiagnostic('boom \x1b[2J\x07\x00 end\ttab')).toBe('boom [2J end\ttab');
    expect(foldExitDiagnostic('a\u009b31mb\u0085c\x7fd')).toBe('a31mbcd');
  });

  it('null / 空串 / 纯空白 / 纯控制字符 / 纯换行均返回 undefined（零写出）', () => {
    for (const raw of [null, undefined, '', '   \n\t  ', '\r\n', '\x1b\x07\x00', '\u009c'] as const) {
      expect(foldExitDiagnostic(raw)).toBeUndefined();
    }
  });

  it('正常单行诊断原样透出（零改写）', () => {
    expect(foldExitDiagnostic('[crash] session=s1 phase=running')).toBe('[crash] session=s1 phase=running');
  });
});
