/**
 * stamp 测试——manifest 条目 stat 签名串编解码回归锁（05 §5.3 2026-12-08
 * 批注：编码单源 `s=<size>;m=<mtimeMs>;c=<ctimeMs>;i=<ino>`，读侧校验与
 * 写侧编码同源——编码即校验）。
 */
import { describe, expect, it } from 'vitest';
import { ENTRY_STAMP_RE, encodeStamp, parseStamp } from './stamp.js';

describe('encodeStamp（编码即校验）', () => {
  it('标准形编码：size / mtimeMs / ctimeMs / ino 十进制', () => {
    expect(encodeStamp({ size: 12, mtimeMs: 1_700_000_000_123.456, ctimeMs: 1_700_000_000_789, ino: 98_765 })).toBe(
      's=12;m=1700000000123.456;c=1700000000789;i=98765',
    );
  });

  it('负 mtimeMs / ctimeMs 合法（1970 前时间戳——APFS 实测 touch -t 196001010000）', () => {
    expect(encodeStamp({ size: 0, mtimeMs: -315_648_000_000, ctimeMs: -1, ino: 1 })).toBe(
      's=0;m=-315648000000;c=-1;i=1',
    );
  });

  it('任一位非有限数或非法 → undefined（不铸——不引入新的 fail-closed 面）', () => {
    const ok = { size: 1, mtimeMs: 2, ctimeMs: 3, ino: 4 };
    expect(encodeStamp({ ...ok, size: Number.NaN })).toBeUndefined();
    expect(encodeStamp({ ...ok, size: -1 })).toBeUndefined();
    expect(encodeStamp({ ...ok, mtimeMs: 1e-7 })).toBeUndefined();
    expect(encodeStamp({ ...ok, size: 1.5 })).toBeUndefined();
    expect(encodeStamp({ ...ok, mtimeMs: Number.POSITIVE_INFINITY })).toBeUndefined();
    expect(encodeStamp({ ...ok, ctimeMs: Number.NaN })).toBeUndefined();
    expect(encodeStamp({ ...ok, ino: Number.NaN })).toBeUndefined();
    expect(encodeStamp({ ...ok, ino: -5 })).toBeUndefined();
    expect(encodeStamp({ ...ok, ino: 1.5 })).toBeUndefined();
    expect(encodeStamp({ ...ok, size: 1e25 })).toBeUndefined();
  });
});

describe('parseStamp（与 ENTRY_STAMP_RE 同源）', () => {
  it('标准形解码', () => {
    expect(parseStamp('s=12;m=1700000000123.456;c=1700000000789;i=98765')).toEqual({
      size: 12,
      mtimeMs: 1_700_000_000_123.456,
      ctimeMs: 1_700_000_000_789,
      ino: 98765,
    });
  });

  it('负值形解码', () => {
    expect(parseStamp('s=0;m=-315648000000;c=-1;i=1')).toEqual({
      size: 0,
      mtimeMs: -315_648_000_000,
      ctimeMs: -1,
      ino: 1,
    });
  });

  it('格式异常 → undefined：字段缺 / 多字符 / 空串 / 分隔符错', () => {
    for (const bad of [
      '',
      's=1;m=2;c=3',
      's=1;m=2;c=3;i=4;j=5',
      's=1;m=2;c=3;i=4;',
      'S=1;m=2;c=3;i=4',
      's=1; m=2;c=3;i=4',
      's=1;m=2.5.1;c=3;i=4',
      's=1;m=+2;c=3;i=4',
      's=1;m=2;c=3;i=-4',
      's=1;m=2;c=3;i=4x',
      's=1;m=0x10;c=3;i=4',
      's=1;m=1e3;c=3;i=4',
      's=;m=2;c=3;i=4',
      's=1;m=;c=3;i=4',
    ]) {
      expect(parseStamp(bad), bad).toBeUndefined();
    }
  });

  it('编解码往返恒等（ENTRY_STAMP_RE 与 parseStamp 同源——正则放行即解析成真）', () => {
    const samples = [
      { size: 0, mtimeMs: 0, ctimeMs: 0, ino: 0 },
      { size: 4096, mtimeMs: 1_700_000_000_000, ctimeMs: 1_700_000_000_999.101_112, ino: 123 },
      { size: 50 * 1024 * 1024, mtimeMs: -0.5, ctimeMs: 2_147_483_647_000, ino: Number.MAX_SAFE_INTEGER },
    ];
    for (const st of samples) {
      const encoded = encodeStamp(st);
      expect(encoded).toBeDefined();
      expect(ENTRY_STAMP_RE.test(encoded!)).toBe(true);
      expect(parseStamp(encoded!)).toEqual(st);
    }
  });
});
