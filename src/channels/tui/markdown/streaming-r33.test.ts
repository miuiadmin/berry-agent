/**
 * Wave 2 R33 流式稳定回归锁（07 §4.1 L211 R33——行级稳定、四形回持集、尾行门控与预览抑制、性能回归）。
 *
 * 覆盖：
 * 1. 长开栏代码块（200 行级）流式期逐行升格与闭栏收敛；
 * 2. 段落 / 引用块多源行行级稳定（已换行源行不随后续行到达重排）；
 * 3. 四形回持集（表格 Confirmed / PendingHeader、可变围栏 mermaid、裸列表标记行；显示数学本仓空集）；
 * 4. 尾行门控与预览抑制（表格半截行、半截定界行、围栏内半截行、疑似结构行、表/围栏后恢复预览、有界预览）；
 * 5. 性能回归（开栏代码块逐行增量重渲染不随长度线性增长）。
 */
import { describe, expect, it } from 'vitest';
import { scanCommittedHoldback } from './holdback.js';
import { MarkdownDoc } from './markdown.js';
import { StreamingMarkdown } from './streaming.js';

/** 提取渲染纯文本行（逐行去尾空白） */
function plainRows(
  doc: { rowsFor(width: number): readonly (readonly { readonly grapheme: string }[])[] },
  width: number,
): string[] {
  return doc.rowsFor(width).map((row) =>
    row
      .map((cell) => cell.grapheme)
      .join('')
      .trimEnd(),
  );
}

describe('R33 流式稳定：长开栏代码块行级升格（streaming-020）', () => {
  it('200 行开栏代码块流式中段：稳定行数随已换行行逐行增长，闭栏后全量稳定且与定稿一致', () => {
    const s = new StreamingMarkdown();
    let acc = '```ts\n';
    s.update(acc);
    expect(s.stableLineCount(80)).toBe(0);

    // 逐行喂入 200 行代码（不闭栏）
    for (let i = 0; i < 200; i++) {
      acc += `const v${i} = ${i};\n`;
      s.update(acc);
      if (i === 0 || i === 49 || i === 99 || i === 199) {
        expect(s.measure(80)).toBe(i + 1);
        expect(s.stableLineCount(80)).toBe(i + 1);
      }
    }
    const midRows = plainRows(s, 80);
    expect(midRows).toHaveLength(200);
    expect(midRows[0]).toBe('const v0 = 0;');
    expect(midRows[199]).toBe('const v199 = 199;');

    // 闭栏帧：总行、稳定行、内容均与定稿 MarkdownDoc 逐行全等
    acc += '```\n';
    s.update(acc);
    expect(s.measure(80)).toBe(200);
    expect(s.stableLineCount(80)).toBe(200);
    expect(plainRows(s, 80)).toEqual(plainRows(MarkdownDoc.of(acc), 80));
  });

  it('开栏代码块未换行末行被门控抑制，换行到达后才纳入并升格', () => {
    const s = new StreamingMarkdown();
    s.update('```ts\nconst a = 1;\nconst b = ');
    // 已换行行 const a = 1; 已稳定；未换行行 const b = 被围栏门控抑制不显示
    expect(plainRows(s, 80)).toEqual(['const a = 1;']);
    expect(s.stableLineCount(80)).toBe(1);

    s.update('```ts\nconst a = 1;\nconst b = 2;\n');
    expect(plainRows(s, 80)).toEqual(['const a = 1;', 'const b = 2;']);
    expect(s.stableLineCount(80)).toBe(2);
  });
});

describe('R33 流式稳定：段落与引用行级稳定（streaming-009 / streaming-020）', () => {
  it('多源行段落流式中段：已换行源行入稳定面，未换行末行独立预览且不与前行重排', () => {
    const s = new StreamingMarkdown();
    s.update('alpha\n');
    expect(plainRows(s, 60)).toEqual(['alpha']);
    expect(s.stableLineCount(60)).toBe(1);
    const line0Frame1 = s.rowsFor(60)[0];

    // 未换行次行到达：独立预览，不拼接 'alpha beta'，且第 0 行稳定不变
    s.update('alpha\nbeta');
    expect(plainRows(s, 60)).toEqual(['alpha', 'beta']);
    expect(s.stableLineCount(60)).toBe(1);
    expect(s.rowsFor(60)[0]).toEqual(line0Frame1);

    // 次行换行到达：两行均稳定；第三行未换行独立预览
    s.update('alpha\nbeta\ngamma');
    expect(plainRows(s, 60)).toEqual(['alpha', 'beta', 'gamma']);
    expect(s.stableLineCount(60)).toBe(2);
    expect(s.rowsFor(60)[0]).toEqual(line0Frame1);

    // 第三行换行到达：三行全稳，与定稿一致
    s.update('alpha\nbeta\ngamma\n');
    expect(plainRows(s, 60)).toEqual(plainRows(MarkdownDoc.of('alpha\nbeta\ngamma\n'), 60));
    expect(s.stableLineCount(60)).toBe(3);
  });

  it('引用块多源行同律：已换行引用行入稳定面，未换行引用尾行被抑制', () => {
    const s = new StreamingMarkdown();
    s.update('# 标\n\n> 第一行\n> 第二');
    // '> 第一行\n' 已稳（# 标 / 空 / > 第一行 = 3）；'> 第二' 以 > 起首且未换行 → 抑制预览
    expect(plainRows(s, 40)).toEqual(['# 标', '', '> 第一行']);
    expect(s.stableLineCount(40)).toBe(3);

    s.update('# 标\n\n> 第一行\n> 第二行\n');
    expect(plainRows(s, 40)).toEqual(['# 标', '', '> 第一行', '> 第二行']);
    expect(s.stableLineCount(40)).toBe(4);
  });
});

describe('R33 流式稳定：四形回持集（表格 / 可变围栏 / 裸列表标记行；显示数学为空集）', () => {
  it('回持形①表格（PendingHeader 与 Confirmed）：表头待定及确认表格期回持，空行/后续块后升格', () => {
    const s = new StreamingMarkdown();
    // 表头候选行已换行但未见定界行 → PendingHeader 回持（前缀段仍稳定）
    s.update('前文\n\n| A | B |\n');
    expect(s.stableLineCount(40)).toBe(1); // 仅 '前文' 稳定，表头候选行回持

    // 误报解除：非定界普通行到达 → 离开回持，全部升格
    const nonTable = new StreamingMarkdown();
    nonTable.update('前文\n\n| A | B |\n普通行\n');
    expect(nonTable.stableLineCount(40)).toBe(nonTable.measure(40));

    // 定界行到达 → Confirmed 表格回持
    s.update('前文\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n');
    expect(s.stableLineCount(40)).toBe(1); // 整表回持，前文稳定

    // 空行结束表格 → 离开回持，整表升格稳定
    s.update('前文\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n');
    expect(s.stableLineCount(40)).toBe(s.measure(40));
  });

  it('回持形②可变围栏（快照缺省偏好下仅 mermaid）：开栏与闭栏尾块期回持，后随新块开工后升格', () => {
    const s = new StreamingMarkdown();
    // 开栏 mermaid：不逐行升格，止于前缀
    s.update('# 标\n\n```mermaid\ngraph TD\nA --> B\n');
    expect(s.stableLineCount(40)).toBe(1);

    // 闭栏但仍是尾块：维持回持
    s.update('# 标\n\n```mermaid\ngraph TD\nA --> B\n```\n');
    expect(s.stableLineCount(40)).toBe(1);

    // 后续顶层新块开工：离开回持，全量升格稳定
    s.update('# 标\n\n```mermaid\ngraph TD\nA --> B\n```\n\n后文\n');
    expect(s.stableLineCount(40)).toBe(s.measure(40));
  });

  it('回持形④裸列表标记行（- / + / * / N. / N)）：回持末行不升格，离开后升格', () => {
    for (const marker of ['-', '+', '*', '1.', '12)', '> -']) {
      const s = new StreamingMarkdown();
      s.update(`前文\n\n${marker}\n`);
      expect(s.stableLineCount(40), `marker=${marker}`).toBe(1);

      // 离开回持（后续普通行到达）→ 升格稳定
      s.update(`前文\n\n${marker}\n后续行\n`);
      expect(s.stableLineCount(40), `after marker=${marker}`).toBe(s.measure(40));
    }
  });
});

describe('R33 尾行门控与预览抑制（streaming-013 / streaming-038）', () => {
  it('表格半截数据行与半截定界行从不显示，换行到达后一次性纳入（表外含竖线尾行翻档为单行段落预览）', () => {
    const s = new StreamingMarkdown();
    // 流式节拍律批①翻档（07 篇 L212 ① / L220 ⑥）：空源的半截表头行含 '|'——表外竖线不再抑制，
    // 按单行 paragraph 预览（稳定面不推进；修前红锚 = 返 []）
    s.update('| A | B');
    expect(plainRows(s, 40)).toEqual(['| A | B']);
    expect(s.stableLineCount(40)).toBe(0);

    // 表头换行 + 半截定界行 '| ---' → 不早翻表、不预览半截定界行
    s.update('| A | B |\n| ---');
    expect(plainRows(s, 40)).toEqual(['| A | B |']);
    expect(s.stableLineCount(40)).toBe(0);

    // 完整定界 + 一行数据 + 半截第二行 '| par' → 半截行绝不显示
    s.update('| A | B |\n| --- | --- |\n| 1 | 2 |\n| par');
    const beforeNl = plainRows(s, 40);
    expect(beforeNl.join('\n')).not.toContain('par');
    expect(beforeNl.join('\n')).toContain('━');

    // 换行到达 → 第二行一次性纳入
    s.update('| A | B |\n| --- | --- |\n| 1 | 2 |\n| par | val |\n');
    const afterNl = plainRows(s, 40);
    expect(afterNl.join('\n')).toContain('par');
    expect(afterNl.join('\n')).toContain('val');
  });

  it('疑似结构行（围栏起手、缩进行、引用行、表内 / 围栏内）不预览；裸列表符与含竖线尾行翻档为单行段落预览；表后/围栏后普通散文恢复预览', () => {
    // 流式节拍律批①翻档（07 篇 L212 ① / L220 ⑥）：R33「裸列表标记、含竖线」撤回预览——
    // 表外竖线与裸列表符（含带尾随空白形）改按单行 paragraph 预览（稳定面仍不推进）
    for (const partial of ['| partial header', '-', '- ', '1.', '1. ']) {
      const released = new StreamingMarkdown();
      released.update(partial);
      expect(plainRows(released, 40), `released partial=${JSON.stringify(partial)}`).toEqual([partial.trimEnd()]);
      expect(released.stableLineCount(40)).toBe(0);
    }
    for (const [committed, partial] of [
      ['', '```ts'],
      ['', '~~~py'],
      ['', '`'],
      ['', '``'],
      ['', '  indented'],
      ['', '> quoted'],
      ['```ts\n', 'const x = 1;'],
      ['```markdown\n', 'partial inside md fence'],
      ['| A | B |\n| --- | --- |\n', 'partial row'],
    ] as const) {
      const s = new StreamingMarkdown();
      s.update(committed);
      const baseRows = plainRows(s, 40);
      const baseStable = s.stableLineCount(40);
      s.update(committed + partial);
      expect(plainRows(s, 40), `committed=${JSON.stringify(committed)} partial=${JSON.stringify(partial)}`).toEqual(
        baseRows,
      );
      expect(s.stableLineCount(40)).toBe(baseStable);
    }

    // 表格空行结束后恢复散文预览
    const afterTable = new StreamingMarkdown();
    afterTable.update('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n表后散文');
    expect(plainRows(afterTable, 40).at(-1)).toBe('表后散文');
    expect(afterTable.stableLineCount(40)).toBeLessThan(afterTable.measure(40));

    // 闭栏后恢复散文预览
    const afterFence = new StreamingMarkdown();
    afterFence.update('```ts\nconst x = 1;\n```\n\n栏后散文');
    expect(plainRows(afterFence, 40).at(-1)).toBe('栏后散文');
    expect(afterFence.stableLineCount(40)).toBeLessThan(afterFence.measure(40));
  });

  it('超长未换行散文走有界预览（截尾 + 省略首行）且不推进稳定边界', () => {
    const s = new StreamingMarkdown();
    const longLine = 'word '.repeat(2500) + 'TAIL_MARKER';
    s.update(longLine);
    const rows = plainRows(s, 40);
    expect(rows[0]).toBe('…');
    expect(rows.join(' ')).toContain('TAIL_MARKER');
    expect(s.stableLineCount(40)).toBe(0);
    // 不应把整条 12500 字符全部渲染（有界）
    expect(rows.length).toBeLessThan(260);
  });
});

describe('R33 性能回归：开栏代码块逐行增量重渲染不随长度线性增长', () => {
  it('200 行开栏代码块逐行流式：后段每帧增量渲染行数为常量 O(1) 而非 O(N)', () => {
    const s = new StreamingMarkdown();
    let acc = '```ts\n';
    s.update(acc);
    // 先流到第 100 行
    for (let i = 0; i < 100; i++) {
      acc += `const a${i} = ${i};\n`;
      s.update(acc);
      s.rowsFor(80);
    }
    const before = s.codeLineLayoutCount;
    // 再流 100 行（第 100..199 行）——每行恰好布局 1 次，总增量 = 100，而非 ~15000（O(N²)）
    for (let i = 100; i < 200; i++) {
      acc += `const a${i} = ${i};\n`;
      s.update(acc);
      s.rowsFor(80);
    }
    const delta = s.codeLineLayoutCount - before;
    expect(delta).toBe(100);
    // 闭栏帧：承接账全复用，0 行额外代码重排
    const beforeClose = s.codeLineLayoutCount;
    acc += '```\n';
    s.update(acc);
    s.rowsFor(80);
    expect(s.codeLineLayoutCount - beforeClose).toBe(0);
  });
});

describe('Wave 2 冷读乙路清偿：流式稳定性、缓存链与闭栏回持（阻断 #1 / 须修 #4 / 须修 #7）', () => {
  it('【阻断 #1 修前红】逐 chunk 喂入含行内标记的多行段落时第 0 行稳定面永不突变', () => {
    const s = new StreamingMarkdown();
    const full = '**bold** text\nsecond line\n';
    let acc = '';
    let frozenLine0: string | null = null;
    for (const ch of full) {
      acc += ch;
      s.update(acc);
      const stable = s.stableLineCount(40);
      if (stable >= 1) {
        const line0 = plainRows(s, 40)[0]!;
        if (frozenLine0 === null) {
          frozenLine0 = line0;
          expect(frozenLine0).toBe('bold text');
        } else {
          expect(line0).toBe(frozenLine0);
        }
      }
    }
    expect(plainRows(s, 40)).toEqual(['bold text', 'second line']);
  });

  it('【须修 #4 修前红】20 个历史 ts 代码块 + 末尾表格回持：先 stableLineCount 再 rowsFor 后追加 1 行数据，codeLineLayoutCount 增量恰为 0', () => {
    const s = new StreamingMarkdown();
    const history = Array.from(
      { length: 20 },
      (_, i) => `\`\`\`ts\nconst x${i} = ${i};\nconst y${i} = ${i + 1};\nconst z${i} = ${i + 2};\n\`\`\``,
    ).join('\n\n');
    const frame1 = `${history}\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n`;
    s.update(frame1);
    s.stableLineCount(40);
    s.rowsFor(40);

    const before = s.codeLineLayoutCount;
    const frame2 = `${frame1}| 3 | 4 |\n`;
    s.update(frame2);
    s.stableLineCount(40);
    s.rowsFor(40);
    expect(s.codeLineLayoutCount - before).toBe(0);
  });

  it('【须修 #7 修前红】闭栏清 pendingHeaderLine：md 围栏内仅含竖线行无定界行，闭栏后 tableState 归 none、不再卡死 holdbackLine: 0', () => {
    const scan = scanCommittedHoldback('```md\nfoo | bar\n```\n');
    expect(scan.tableState).toBe('none');
    expect(scan.holdbackLine).toBeNull();
    // 确认含定界行的已确认表格仍保留回持不受伤
    const confirmed = scanCommittedHoldback('```md\nfoo | bar\n--- | ---\n1 | 2\n```\n');
    expect(confirmed.tableState).toBe('confirmed');
    expect(confirmed.holdbackLine).toBe(0);
  });
});
