/**
 * wrap 件单测（自然文折行段 wrapTextSegments——R28 游程回锚 × R32 词优先引擎的
 * verbatim 不变量）。
 */
import { describe, expect, it } from 'vitest';
import { wrapByGraphemes, wrapTextSegments } from './wrap.js';

describe('wrapTextSegments（engine wrapText 词优先 × 源区间回锚）', () => {
  it('缩进行词折不退化硬折、续行无悬挂补列、行集 verbatim 回锚源串（R32：关 wrapText 悬挂缩进档）', () => {
    // 带缩进的栈迹形（exec 输出常见）：续行若被补悬挂缩进列即不在源串——indexOf 回锚失守
    // 会整体降级 wrapByGraphemes 硬折（弃词边界）；本件关档后行集恒 verbatim
    const text = '    at Object.foo (a/very/long/path/to/some/file.ts:12:34) then more words here';
    const segments = wrapTextSegments(text, 20);
    expect(segments.map((s) => s.text)).toEqual([
      '    at Object.foo',
      '(a/very/long/path/',
      'to/some/',
      'file.ts:12:34) then',
      'more words here',
    ]);
    // 回锚：每段文本是源串 [start, end) 的切片且保序（游程平移的前提）
    let cursor = 0;
    for (const seg of segments) {
      expect(text.slice(seg.start, seg.end)).toBe(seg.text);
      expect(seg.start).toBeGreaterThanOrEqual(cursor);
      cursor = seg.end;
    }
    // 与字素硬折行分立（内容对齐是 diff 的语义——wrapByGraphemes 逐 20 列硬切）
    expect(wrapByGraphemes(text, 20).map((s) => s.text)[0]).toBe('    at Object.foo (a');
  });

  it('折点行尾空格修掉后仍可回锚（行是源串子串——行界处丢的是源串里的空格）', () => {
    const text = 'alpha bravo charlie delta echo foxtrot golf hotel';
    const segments = wrapTextSegments(text, 20);
    expect(segments.map((s) => s.text)).toEqual(['alpha bravo charlie', 'delta echo foxtrot', 'golf hotel']);
    expect(segments[1]!.start).toBe(20); // 'charlie' 后的空格留在源串行界——次段自 'delta' 起
  });

  it('【乙 M2 修前红】R121 wrapTextSegments 与 wrapByGraphemes 承接 startColumn 算 tab 停靠位', () => {
    // startColumn = 4 时 `\t` 推进 4 列（4→8），+ 6 字符 = 10 列恰不折行；起列 0 时推进 8 列会折成两段
    const segs = wrapTextSegments('\tabcdef', 10, 4);
    expect(segs.map((s) => s.text)).toEqual(['\tabcdef']);
    const hardSegs = wrapByGraphemes('\tabcdef', 10, 4);
    expect(hardSegs.map((s) => s.text)).toEqual(['\tabcdef']);
  });
});
