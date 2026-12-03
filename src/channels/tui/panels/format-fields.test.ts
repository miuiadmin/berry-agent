/**
 * 字段卡排版共享纯函数单测（R87——Codex FieldFormatter 形）。
 */
import { describe, expect, it } from 'vitest';
import { stringWidth } from '../../engine/index.js';
import { FIELD_INDENT, formatFields } from './format-fields.js';

describe('formatFields（R87——标签列随本卡最长标签现算 + per-line 续行偏移）', () => {
  const sections = [
    {
      head: '── 运行时 ──',
      rows: [
        { label: '版本', value: '0.2.0' },
        { label: '模型凭证', value: 'ready · sk-x' },
      ],
    },
    { head: '── 会话 ──', rows: [{ label: '会话', value: 'sess-1234567890abcdef' }] },
  ];

  it('【修前红】两行标签「版本」「模型凭证」同卡时值列同起止列且随最长标签现算（原固定 10 列——右凸即红）', () => {
    const out = formatFields({ sections });
    const version = out.lines.find((line) => line.startsWith(`${FIELD_INDENT}版本:`))!;
    const cred = out.lines.find((line) => line.startsWith(`${FIELD_INDENT}模型凭证:`))!;
    const colOf = (line: string, value: string): number => stringWidth(line.slice(0, line.indexOf(value)));
    expect(colOf(version, '0.2.0')).toBe(colOf(cred, 'ready'));
    // 最长标签「模型凭证」宽 8 → 值列 = 2 + 8 + 1 + 2 = 13（固定 10 列修前形右凸即红）
    expect(colOf(cred, 'ready')).toBe(13);
    expect(out.fieldAt(out.lines.indexOf(cred))?.valueCol).toBe(13);
    expect(version).toBe('  版本:      0.2.0'); // 冒号后补齐 2 + (8 − 4) = 6 空格（`  版本:` 7 列 + 6 = 值列 13）
  });

  it('段头保留 + 段间恰 1 空行；env 键名即标签并入同排版；text = 行集纯文本', () => {
    const out = formatFields({
      sections: [
        ...sections,
        {
          head: '── 环境 ──',
          rows: [
            { label: 'BERRY_AGENT_MODEL', value: 'faux/m' },
            { label: '主题', value: 'dark' },
          ],
        },
      ],
      preamble: ['口径注记'],
      epilogue: ['尾注'],
    });
    expect(out.lines[0]).toBe('口径注记');
    expect(out.lines[1]).toBe('── 运行时 ──');
    const sessHead = out.lines.indexOf('── 会话 ──');
    expect(out.lines[sessHead - 1]).toBe(''); // 段间 1 空行
    // env 键宽 17 > 8 → 标签列随本卡最长（17）现算——全部值列同起
    const valueCol = 2 + 17 + 1 + 2;
    for (const line of out.lines) {
      const geo = out.fieldAt(out.lines.indexOf(line));
      if (geo !== undefined) expect(geo.valueCol).toBe(valueCol);
    }
    expect(out.lines[out.lines.length - 1]).toBe('尾注');
    expect(out.text).toBe(out.lines.join('\n'));
    // 标签 span 终点（写出位 dim 分段写消费）
    const theme = out.lines.find((line) => line.startsWith('  主题:'))!;
    expect(theme.slice(out.fieldAt(out.lines.indexOf(theme))!.labelEnd)).toBe('dark');
  });

  it('续行偏移 provider：值列可用宽 ≥ 4 → 值列对齐；< 4 → 退回 2 空格外缩进；非字段行 2', () => {
    const out = formatFields({ sections });
    const credLine = out.lines.findIndex((line) => line.startsWith('  模型凭证:'));
    const headLine = out.lines.indexOf('── 运行时 ──');
    expect(out.continuationIndent(credLine, 40)).toBe(13); // 40 − 13 ≥ 4
    expect(out.continuationIndent(credLine, 17)).toBe(13); // 恰 4 列可用
    expect(out.continuationIndent(credLine, 16)).toBe(2); // 3 列可用 → 退回
    expect(out.continuationIndent(headLine, 40)).toBe(2);
  });

  it('空卡（零字段行）值列 = 缩进 + 1 + 2；CJK 标签宽账按显示宽', () => {
    const out = formatFields({ sections: [{ head: '── 空 ──', rows: [] }] });
    expect(out.lines).toEqual(['── 空 ──']);
    const cjk = formatFields({
      sections: [
        {
          rows: [
            { label: '数据目录', value: '/x' },
            { label: '主题', value: 'dark' },
          ],
        },
      ],
    });
    const dir = cjk.lines[0]!;
    expect(stringWidth(dir.slice(0, dir.indexOf('/x')))).toBe(2 + 8 + 1 + 2);
  });
});
