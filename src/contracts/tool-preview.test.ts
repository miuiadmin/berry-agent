/**
 * contracts/tool-preview 测试——lastPreviewLineOf 三档 + 对拍锁（挖掘 37 轮件 2；
 * 2026-12-02 R22 改拍——TUI 解码面改 decodeUpdateLines 行序列形〔宿主行末 3 行〕，
 * 对拍域改为「TUI 行序列末行 = webui 尾行」）。
 *
 * 对拍锁（临时——若 TUI 面迁移本 leaf 时随销注）：AgentToolResult 档与文本缺席档
 * 与 TUI decodeUpdateLines 对拍——末行同值、缺席同 null；string 档自 R22 起
 * 两面同为行序列（TUI 旧「直显折叠空格」形随多行预览退役——07 L280 挖掘 37
 * 轮 [2] 扩注的分立定谳对 TUI 侧不再成立，webui leaf 维持末条非空行）。
 */
import { describe, expect, it } from 'vitest';

import { lastPreviewLineOf } from './tool-preview.js';
// 对拍锁对端：TUI 进度面板宿主行解码（*.test.* 豁免边表——contracts→channels
// import 只在对拍测试出现，产码零边）
import { decodeUpdateLines } from '../channels/tui/panels/tool-progress-panel.js';

/** TUI 行序列末行（null 对 null——缺席同形） */
function tuiLastLine(update: unknown): string | null {
  const lines = decodeUpdateLines(update);
  return lines === null ? null : lines[lines.length - 1]!;
}

describe('lastPreviewLineOf（三档取文）', () => {
  it('string 档：多行 → 倒扫末条非空行（尾行预览语义）', () => {
    expect(lastPreviewLineOf('第一行\n第二行\n第三行')).toBe('第三行');
    // 尾随空行跳过——末条非空行非末行物理位
    expect(lastPreviewLineOf('only\n\n  \n')).toBe('only');
    // 全空（含纯空白行）→ null
    expect(lastPreviewLineOf('\n  \n\t\n')).toBeNull();
    expect(lastPreviewLineOf('')).toBeNull();
    // 单行带前后空白 → trim 形
    expect(lastPreviewLineOf('  tail  ')).toBe('tail');
  });

  it('AgentToolResult 档：content 文本块行序列倒扫末条非空行', () => {
    const result = {
      content: [
        { type: 'text', text: '头段\n次行' },
        { type: 'thinking', text: '思考不入预览' }, // 非文本块跳过
        { type: 'text', text: '尾段' },
      ],
    };
    expect(lastPreviewLineOf(result)).toBe('尾段');
    // 尾块多行 → 块内倒扫
    expect(lastPreviewLineOf({ content: [{ type: 'text', text: 'a\nb\n  ' }] })).toBe('b');
    // 无文本块 / content 非数组 → null
    expect(lastPreviewLineOf({ content: [{ type: 'toolCall', name: 'x' }] })).toBeNull();
    expect(lastPreviewLineOf({ content: 'not-array' })).toBeNull();
  });

  it('其余形：数字/布尔/undefined/无 content 对象 → null（文本缺席）', () => {
    expect(lastPreviewLineOf(42)).toBeNull();
    expect(lastPreviewLineOf(true)).toBeNull();
    expect(lastPreviewLineOf(undefined)).toBeNull();
    expect(lastPreviewLineOf({ foo: 'bar' })).toBeNull();
  });

  it('对拍锁（R22 行序列形）：AgentToolResult 档与文本缺席档——TUI 末行 = webui 尾行、缺席同 null', () => {
    // AgentToolResult 档：同输入两面末行同值（对拍域①）
    const result = { content: [{ type: 'text', text: 'a\nb\nc' }] };
    expect(lastPreviewLineOf(result)).toBe(tuiLastLine(result));
    expect(decodeUpdateLines(result)).toEqual(['a', 'b', 'c']); // TUI 携行序列（末 3 行预览）
    const multiBlock = {
      content: [
        { type: 'text', text: 'x' },
        { type: 'text', text: 'y\n' },
      ],
    };
    expect(lastPreviewLineOf(multiBlock)).toBe(tuiLastLine(multiBlock));
    // 文本缺席档：两面同 null（对拍域②）
    for (const absent of [42, true, undefined, null, { foo: 1 }, { content: [{ type: 'x' }] }, { content: 's' }]) {
      expect(lastPreviewLineOf(absent)).toBeNull();
      expect(decodeUpdateLines(absent)).toBeNull();
    }
    // string 档（R22 起同为行序列——旧「直显折叠」分立锚退役）：末行同值
    expect(lastPreviewLineOf('a\nb')).toBe('b');
    expect(tuiLastLine('a\nb')).toBe('b');
  });
});
