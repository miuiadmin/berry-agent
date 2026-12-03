/**
 * 多问题提问面板（`QuestionsPanel`——R141 / R143，07 篇 §4.3 L415）回归锁。
 *
 * 覆盖：
 * - R141 ① 三问组首帧含进度行「问题 1/3（3 未答）」与页脚「enter 提交全部 · ⌃p／⌃n 切换问题 · esc 取消」；
 * - R141 ② 长标签按宽折行且续行缩进对齐标签列（不截断）；
 * - R141 ③ 数字 2 直选即提交并前进到「问题 2/3」；
 * - R141 ④ Tab 进备注行（「添加备注」占位）、输入并 Enter 提交后结果含 note；
 * - R141 ⑤ 窄高帧让位序（问句先截保 1 行选项 → 选项窗收缩 → 页脚）；
 * - R141 ⑦ isOther 面板末项帧「N. 以上都不是 · 可在备注中说明（tab）」；
 * - R141 ⑧ 选「以上都不是」按 Enter 焦点进备注行、再 Enter 提交结果含「以上都不是」与 note；
 * - R141 ⑨ 备注非空 esc 一次只清备注（面板仍在）、二次才取消收 `{}`；
 * - R143 ① esc 整组取消取 `{}`；② 末题带未答 Enter → 未答二次确认两值；
 *   ③ 选「返回」回到首个未答题、选「继续」提交 answers 含空问；
 * - isSecret 题目在备注 / 自由文本输入态遮蔽回显（不泄明文），提交原值照常返回；
 * - ctrl+c（R26 ②）：备注非空首击只清备注面板仍在、二次（或空备注）整组取消收 `{}`。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, type InputEvent } from '../../engine/index.js';
import type { UiQuestion, UiQuestionsResult } from '../../../contracts/index.js';
import { Keymap } from '../keys/registry.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { QuestionsPanel, OTHER_OPTION_LABEL } from './questions-panel.js';

/** 构造按键事件（可打印字符若无修饰可经 text 或单字符 key 发送） */
function key(
  k: string,
  mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; text?: string } = {},
): InputEvent {
  if (mods.text !== undefined && !mods.ctrl && !mods.alt && !mods.shift && !mods.meta) {
    return { kind: 'text', text: mods.text };
  }
  return {
    kind: 'key',
    key: k,
    ctrl: mods.ctrl ?? false,
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    meta: mods.meta ?? false,
    phase: 'press',
  };
}

/** 读回网格单行纯文本（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 按面板量高渲染并返回所有行文本 */
function renderPanel(panel: QuestionsPanel, width: number, maxHeight?: number): string[] {
  if (maxHeight !== undefined) panel.setMaxHeight(maxHeight);
  const height = panel.measure(width);
  const grid = new CellGrid(width, Math.max(1, height));
  panel.render(grid, { row: 0, col: 0, width, height });
  return Array.from({ length: height }, (_, r) => readRow(grid, r, width));
}

/** 三问标准夹具 */
function threeQuestions(): UiQuestion[] {
  return [
    {
      id: 'q1',
      header: '构建',
      question: '选择偏好的构建工具',
      options: [
        { label: 'Vite', description: '冷启快' },
        { label: 'esbuild', description: '极速打包' },
      ],
    },
    {
      id: 'q2',
      header: '测试',
      question: '选择测试框架',
      options: [
        { label: 'Vitest', description: '原生 ESM' },
        { label: 'Node test', description: '零依赖' },
      ],
    },
    {
      id: 'q3',
      header: '规范',
      question: '是否开启严格类型检查',
      options: [
        { label: '开启', description: '严格模式' },
        { label: '保持现状', description: '兼容存量' },
      ],
    },
  ];
}

describe('QuestionsPanel 多问题提问面板（R141 / R143）', () => {
  it('R141 ①：三问组首帧含进度行「问题 1/3（3 未答）」与 keyText 页脚「enter 提交全部 · ⌃p／⌃n 切换问题 · esc 取消」', () => {
    const panel = new QuestionsPanel({
      questions: threeQuestions(),
      theme: DEFAULT_THEME,
      keymap: new Keymap(),
      platform: 'darwin',
    });
    const lines = renderPanel(panel, 80);
    expect(lines[0]).toContain('问题 1/3（3 未答）');
    expect(lines.join('\n')).toContain('选择偏好的构建工具');
    expect(lines.join('\n')).toContain('› 1. Vite');
    expect(lines.join('\n')).toContain('2. esbuild');
    expect(lines[lines.length - 1]).toBe('enter 提交全部 · ⌃p／⌃n 切换问题 · esc 取消');
  });

  it('R141 ②：长标签按宽折行且续行缩进对齐标签列（不截断）', () => {
    const longLabel = '这是一个非常非常长且绝不应被中途省略截断的选项标签完整尾部标记Z';
    const panel = new QuestionsPanel({
      questions: [
        {
          id: 'wrap',
          header: '折行',
          question: '测试长选项折行',
          options: [{ label: longLabel, description: '补充说明' }],
        },
      ],
      theme: DEFAULT_THEME,
    });
    const lines = renderPanel(panel, 32);
    const optionLines = lines.filter((l) => l.includes('› 1.') || /^\s+\S/.test(l));
    // 至少折成两行，且完整尾部标记仍在（未被 … 截断）
    expect(optionLines.length).toBeGreaterThanOrEqual(2);
    expect(optionLines.map((l) => l.trimStart()).join('')).toContain('完整尾部标记Z');
    // 续行缩进宽等于 `› 1. ` 的显示宽（5 列），精确对齐标签列
    const contLine = optionLines[1]!;
    const leadingSpaces = contLine.length - contLine.trimStart().length;
    expect(leadingSpaces).toBe(5);
  });

  it('R141 ③：数字 2 直选即提交当前题并前进到「问题 2/3（2 未答）」', () => {
    const panel = new QuestionsPanel({ questions: threeQuestions(), theme: DEFAULT_THEME });
    panel.handleEvent(key('2', { text: '2' }));
    const lines = renderPanel(panel, 80);
    expect(lines[0]).toContain('问题 2/3（2 未答）');
    expect(lines.join('\n')).toContain('选择测试框架');
  });

  it('R141 ④：Tab 进备注行（占位「添加备注」）、键入备注后 Enter 提交结果含 answer 与 note', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: [
        {
          id: 'q1',
          header: '风格',
          question: '选择构建工具',
          options: [{ label: 'Vite' }, { label: 'esbuild' }],
        },
      ],
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    // Tab 进备注行
    panel.handleEvent(key('tab'));
    const notesFrame = renderPanel(panel, 80).join('\n');
    expect(notesFrame).toContain('添加备注');
    // 键入备注文本并 Enter 提交
    for (const ch of '偏好冷启快') panel.handleEvent(key(ch, { text: ch }));
    panel.handleEvent(key('enter'));
    expect(settled).toEqual({ q1: { answer: 'Vite', note: '偏好冷启快' } });
    expect(panel.completion()).toBe('accepted');
  });

  it('R141 ⑤：窄高帧让位序——问句先截保 1 行选项 → 选项窗收缩 → 页脚让位', () => {
    const panel = new QuestionsPanel({
      questions: [
        {
          id: 'narrow',
          header: '窄高',
          question: '第一行非常长的问句内容会在窄宽终端下自动折成多行以便测试让位序是否正确截断问句',
          options: [{ label: '选项甲' }, { label: '选项乙' }, { label: '选项丙' }, { label: '选项丁' }],
        },
      ],
      theme: DEFAULT_THEME,
    });
    // 在 30 列 × 4 行极矮视口下：恒 ≤ 4 行、必保至少 1 行选项、页脚已让位
    const lines4 = renderPanel(panel, 30, 4);
    expect(lines4.length).toBeLessThanOrEqual(4);
    expect(lines4.some((l) => l.includes('› 1. 选项甲'))).toBe(true);
    // 在 30 列 × 2 行极端视口下：问句被截、页脚让位，但仍保 1 行选项
    const lines2 = renderPanel(panel, 30, 2);
    expect(lines2.length).toBeLessThanOrEqual(2);
    expect(lines2.some((l) => l.includes('› 1. 选项甲'))).toBe(true);
    expect(lines2.some((l) => l.includes('esc 取消'))).toBe(false);
  });

  it('R141 ⑦⑧：isOther 末项帧「N. 以上都不是 · 可在备注中说明（tab）」；选它 Enter 进备注、再 Enter 提交含「以上都不是」与 note', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: [
        {
          id: 'other_q',
          header: '方案',
          question: '请选择方案',
          options: [{ label: '方案 A' }, { label: '方案 B' }],
          isOther: true,
        },
      ],
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    const frame = renderPanel(panel, 80).join('\n');
    expect(frame).toContain(`3. ${OTHER_OPTION_LABEL} · 可在备注中说明（tab）`);
    // 向下移两次到「以上都不是」并按 Enter → 不直接提交，而是聚焦进备注行
    panel.handleEvent(key('down'));
    panel.handleEvent(key('down'));
    panel.handleEvent(key('enter'));
    expect(settled).toBeUndefined();
    expect(panel.completion()).toBe('active');
    expect(renderPanel(panel, 80).join('\n')).toContain('添加备注');
    // 输入自定义说明后再 Enter → 提交结果含「以上都不是」与 note
    for (const ch of '自定义方案 C') panel.handleEvent(key(ch, { text: ch }));
    panel.handleEvent(key('enter'));
    expect(settled).toEqual({ other_q: { answer: OTHER_OPTION_LABEL, note: '自定义方案 C' } });
  });

  it('R141 ⑨ + R143 ①：备注非空 esc 一次只清备注（面板仍在）、二次才整组取消收 {}', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: threeQuestions(),
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    panel.handleEvent(key('tab'));
    for (const ch of '草稿备注') panel.handleEvent(key(ch, { text: ch }));
    // 第一次 esc：只清备注并回选项态，面板仍在
    panel.handleEvent(key('escape'));
    expect(settled).toBeUndefined();
    expect(panel.completion()).toBe('active');
    expect(renderPanel(panel, 80).join('\n')).not.toContain('草稿备注');
    // 第二次 esc：整组取消收 {}
    panel.handleEvent(key('escape'));
    expect(settled).toEqual({});
    expect(panel.completion()).toBe('cancelled');
  });

  it('R143 ②③：末题带未答 Enter → 二次确认两值；「返回」回到首个未答题、「继续」提交含空问', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: threeQuestions(),
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    // 跳过 q1（未答），用 ctrl+n 到 q2 选 1（自动前进到 q3），再按 enter 提交 q3 → 此时 q1 仍未答
    panel.handleEvent(key('n', { ctrl: true }));
    panel.handleEvent(key('1', { text: '1' })); // 回答 q2，自动到 q3
    panel.handleEvent(key('enter')); // 回答 q3（末题），但 q1 未答 → 弹出未答二次确认
    expect(settled).toBeUndefined();
    const confirmFrame = renderPanel(panel, 80).join('\n');
    expect(confirmFrame).toContain('继续');
    expect(confirmFrame).toContain('带 1 个未答提交');
    expect(confirmFrame).toContain('返回');
    expect(confirmFrame).toContain('回到首个未答题');

    // 选「返回」（向下移到项 2 再 Enter）→ 回到首个未答题 q1（问题 1/3）
    panel.handleEvent(key('down'));
    panel.handleEvent(key('enter'));
    expect(settled).toBeUndefined();
    expect(renderPanel(panel, 80)[0]).toContain('问题 1/3（1 未答）');

    // 再次切回末题 q3 按 Enter → 再次弹出二次确认，这次选默认项「继续」→ 提交含空问 q1
    panel.handleEvent(key('p', { ctrl: true })); // 环绕到 q3
    panel.handleEvent(key('enter'));
    panel.handleEvent(key('enter')); // 确认「继续」
    expect(settled).toEqual({
      q1: {},
      q2: { answer: 'Vitest' },
      q3: { answer: '开启' },
    });
    expect(panel.completion()).toBe('accepted');
  });

  it('isSecret 题目：面板输入态遮蔽回显不露明文，提交原值照常返回', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: [{ id: 'sec', header: '密钥', question: '请输入密钥', isSecret: true }],
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    for (const ch of 'my-secret') panel.handleEvent(key(ch, { text: ch }));
    const frame = renderPanel(panel, 80).join('\n');
    expect(frame).not.toContain('my-secret');
    expect(frame).toContain('•••••••••');
    panel.handleEvent(key('enter'));
    expect(settled).toEqual({ sec: { note: 'my-secret' } });
  });

  it('R26 ② ctrl+c：备注非空首击只清备注面板仍在、次击整组取消收 {}', () => {
    let settled: UiQuestionsResult | undefined;
    const panel = new QuestionsPanel({
      questions: threeQuestions(),
      theme: DEFAULT_THEME,
    });
    panel.onFinish = (r) => {
      settled = r;
    };
    panel.handleEvent(key('tab'));
    for (const ch of '半截备注') panel.handleEvent(key(ch, { text: ch }));
    // 首击 onInterruptKey：清备注，面板仍在 active 态
    expect(panel.onInterruptKey()).toBe('handled');
    expect(panel.completion()).toBe('active');
    expect(settled).toBeUndefined();
    expect(renderPanel(panel, 80).join('\n')).not.toContain('半截备注');
    // 次击 onInterruptKey：整组取消收 {}
    expect(panel.onInterruptKey()).toBe('handled');
    expect(panel.completion()).toBe('cancelled');
    expect(settled).toEqual({});
  });
});
