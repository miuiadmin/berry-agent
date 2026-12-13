/**
 * MainScreen 单行正文区（贴底设置面板占满外硬帽）与收层非清屏回填回归锁
 * （2026-12-13 冷读第 2 轮清偿——07 篇 L220 ①「双转录模式固定区总高上限 rows − 1、
 * 保转录区至少 1 行、面板高小于终端高时上方对话转录区保持可见」与间隔行让路条款）。
 *
 * 修前缺陷（分支 `feat/pickers-bottom-panel` 冷读第 2 轮坐实）：
 *  - 间隔行恒留不让位——面板 + 状态行占满 rows − 1 后转录区 0 行（第 1 行是空白间隔行），
 *    且 DECSTBM `1;1r` 在 tmux 3.7c / xterm 族不生效：滚动区「恰为间隔行本身」，面板在场期
 *    回执直接覆写间隔行、连写两行即覆写面板顶行；与全屏转录（保 1 行转录可见）不同形；
 *  - 收层后收缩支只 EL 擦除——面板在场期被推入 scrollback 的对话末段留在屏外，输入框
 *    上方只剩空洞（相对基线「1049 收屏全量重建」是可见回归）。
 *
 * 断言面 = `@xterm/headless` 回放 `MemoryTerminalIO` 写出字节后的全缓冲
 * （scrollback + 视口）——语义断言（标记按序零丢行 / 末行可见 / 面板行零污染 /
 * 收层末段紧邻固定区），不做逐字节金样。标记行一律为本件自造的固定串（不涉模型生成文本）。
 */
import { Terminal } from '@xterm/headless';
import { describe, expect, it } from 'vitest';
import { CellGrid, MemoryTerminalIO } from '../../engine/index.js';
import { MainScreen } from './main-screen.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import { DEFAULT_THEME } from '../theme/index.js';
import type { TranscriptBlock } from './transcript.js';

const COLS = 56;
/** 收层后常态固定区（输入框 1 + 状态行 2） */
const NORMAL_FIXED = 3;

/** 主屏装置：56 列 × rows 行、初始固定区 NORMAL_FIXED（start + 固定区首装配已完成） */
function makeRig(rows: number): { io: MemoryTerminalIO; screen: MainScreen; rows: number } {
  const io = new MemoryTerminalIO(COLS, rows);
  const screen = new MainScreen(io, { fixedHeight: NORMAL_FIXED });
  screen.start();
  screen.setFixed(fixedGrid('base', NORMAL_FIXED));
  return { io, screen, rows };
}

/** 固定区网格（逐行带标签——回放后可辨认每一固定区行；光标声明落首行首列） */
function fixedGrid(label: string, height: number): CellGrid {
  const grid = new CellGrid(COLS, height);
  for (let row = 0; row < height; row++) grid.writeText(row, 0, `[${label} r${row}]`);
  grid.setCursor(0, 0);
  return grid;
}

const md = (text: string): TranscriptBlock => ({ kind: 'markdown', doc: MarkdownDoc.of(text) });

/** 流式槽块（doc 携 StreamingMarkdown；思考面缺席位——既有 main-screen-grow.test.ts 同形） */
function slot(text: string, doc: StreamingMarkdown, epoch = 1): TranscriptBlock {
  return {
    kind: 'streaming',
    epoch,
    text,
    doc,
    thinking: '',
    thinkingDoc: null,
    thinkingSettled: false,
    thinkingExpanded: false,
    thinkingStartAt: null,
    thinkingSettledAt: null,
    theme: DEFAULT_THEME,
    toggleHint: 'ctrl+t',
  };
}

/** 回放全部写出字节 → 全缓冲行（scrollback + 视口；视口恒为末 rows 行） */
async function bufferOf(io: MemoryTerminalIO, rows: number): Promise<string[]> {
  const term = new Terminal({ cols: COLS, rows, allowProposedApi: true, scrollback: 4000 });
  for (const chunk of io.frames) await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
  const active = term.buffer.active;
  return Array.from({ length: active.length }, (_, y) => active.getLine(y)?.translateToString(true) ?? '');
}

/** 视口行（全缓冲的末 rows 行） */
const viewOf = (lines: readonly string[], rows: number): string[] => lines.slice(Math.max(0, lines.length - rows));

const countOf = (lines: readonly string[], marker: string): number =>
  lines.filter((line) => line.includes(marker)).length;

const line = (view: readonly string[], row: number): string => view[row] ?? '';

/** 满屏对话史：12 块（首块无垫 + 其余每块 = 首垫 1 + 正文 1，共 23 物理行 > 15 行正文区） */
const FULL_HISTORY: TranscriptBlock[] = Array.from({ length: 12 }, (_, i) => md(`#D${i}# 对话行 ${i}`));

describe('MainScreen 单行正文区——贴底设置面板占满外硬帽（07 篇 L220 ①）', () => {
  const ROWS = 20;
  /** 贴底设置面板占满外硬帽（rows − 1）：间隔让出后正文区恰 1 行（row 0）、固定区 1..19 */
  const PANEL_FIXED = ROWS - 1;

  it('进入单行正文区：末行驻留 row 0 可见、被遮行按序各恰一次入 scrollback、固定区行零污染（修前红：间隔行恒留致转录 0 行）', async () => {
    const { io, screen } = makeRig(ROWS);
    screen.present(FULL_HISTORY);
    const before = await bufferOf(io, ROWS);
    expect(line(viewOf(before, ROWS), 14)).toContain('#D11#'); // 断言面非空洞：开面板前末行在正文区底

    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    const opened = await bufferOf(io, ROWS);
    const view = viewOf(opened, ROWS);
    // 间隔行让出：row 0 = 对话末行（面板上方对话可见，与全屏转录 1 行转录区同形）
    expect(view[0]).toContain('#D11#');
    // 固定区自 row 1 起——面板行零污染、无空白间隔行
    expect(view[1]).toBe('[panel r0]');
    expect(view[19]).toBe('[panel r18]');
    // 全部 12 块按序各恰一次（前 11 块在 scrollback、末块驻留 row 0——零丢行零重复）
    for (let i = 0; i < 12; i++) expect(countOf(opened, `#D${i}#`)).toBe(1);
    const order = Array.from({ length: 12 }, (_, i) => opened.findIndex((l) => l.includes(`#D${i}#`)));
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]!);
    // 字节面：间隔让出后 DECSTBM 重设为 1;1r（既有「视口 − 1 行固定区」字节形不变）
    expect(io.frames.join('')).toContain('\x1b[1;1r');
  });

  it('面板在场期回执落转录行（row 0）且面板行零污染；同帧连写回执不覆写面板顶行、前条恰一次入 scrollback（修前红：回执覆写间隔行 / 连写第二行落面板顶行）', async () => {
    const { io, screen } = makeRig(ROWS);
    screen.present(FULL_HISTORY);
    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    const opened = await bufferOf(io, ROWS);

    // 异帧两条回执：row 0 恒为最新一条，前条按序入 scrollback 恰一次
    screen.appendTransient(['• 回执甲']);
    screen.appendTransient(['• 回执乙']);
    let lines = await bufferOf(io, ROWS);
    let view = viewOf(lines, ROWS);
    expect(view[0]).toContain('回执乙');
    expect(countOf(lines, '回执甲')).toBe(1);
    expect(countOf(lines, '回执乙')).toBe(1);
    // 同帧连写两条：第二条落 row 0、第一条入 scrollback（修前：第二条落面板顶行）
    screen.appendTransient(['• 回执丙', '• 回执丁']);
    lines = await bufferOf(io, ROWS);
    view = viewOf(lines, ROWS);
    expect(view[0]).toContain('回执丁');
    expect(countOf(lines, '回执丙')).toBe(1);
    expect(countOf(lines, '回执丁')).toBe(1);
    // 对话行按序零丢失、面板行全程零污染
    for (let i = 0; i < 12; i++) expect(countOf(lines, `#D${i}#`)).toBe(1);
    for (let row = 1; row <= 19; row++) expect(view[row]).toBe(`[panel r${row - 1}]`);
    // scrollback 净增 = 驻留末行让位 1 行 + 三条被顶替的回执 = 4 行（开面板后基线之上）
    expect(lines.length - opened.length).toBe(4);
  });

  it('单行正文区流式槽：尾窗行原位重写零残卷（同内容两帧 scrollback 零增）、定稿后标记恰一次', async () => {
    const { io, screen } = makeRig(ROWS);
    screen.present(FULL_HISTORY);
    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    const opened = await bufferOf(io, ROWS);

    const doc = new StreamingMarkdown();
    const mark = '#SINGLE# 这一行输出只应出现一次';
    doc.update(mark);
    screen.present([...FULL_HISTORY, slot(mark, doc)]);
    const streamed = await bufferOf(io, ROWS);
    // 首帧：驻留的对话末行让位入 scrollback（恰一次），流式行驻留 row 0 可见
    expect(countOf(streamed, '#D11#')).toBe(1);
    expect(viewOf(streamed, ROWS)[0]).toContain('#SINGLE#');
    // 同内容再呈现一帧：尾窗行原位重写——scrollback 零增（修前风险：每帧滚转把陈尾窗行推入 scrollback）
    screen.present([...FULL_HISTORY, slot(mark, doc)]);
    const again = await bufferOf(io, ROWS);
    expect(again.length).toBe(streamed.length);
    expect(countOf(again, '#SINGLE#')).toBe(1);
    expect(again.length).toBeGreaterThan(opened.length);

    // 定稿：定稿块覆写尾窗行位，标记仍恰一次、末行驻留 row 0
    const mark2 = `${mark}（完毕）`;
    doc.update(mark2);
    screen.present([...FULL_HISTORY, slot(mark2, doc)]);
    screen.present([...FULL_HISTORY, md(mark2)]);
    const done = await bufferOf(io, ROWS);
    expect(countOf(done, '#SINGLE#')).toBe(1);
    expect(viewOf(done, ROWS)[0]).toContain('（完毕）');
    for (let row = 1; row <= 19; row++) expect(line(viewOf(done, ROWS), row)).toBe(`[panel r${row - 1}]`);
  });

  it('收层非清屏回填：让出的正文区重写对话末段（末行紧邻固定区）、零清屏零清 scrollback、后续输出紧接其后（修前红：收层后输入框上方只剩空洞）', async () => {
    const { io, screen } = makeRig(ROWS);
    screen.present(FULL_HISTORY);
    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    screen.appendTransient(['• 回执甲']);
    const opened = await bufferOf(io, ROWS);

    // Esc 收层：固定区收缩——同帧自回填环非清屏重写可见窗
    const frameCountBefore = io.frames.length;
    screen.setFixed(fixedGrid('back', NORMAL_FIXED));
    const closed = await bufferOf(io, ROWS);
    const view = viewOf(closed, ROWS);
    // 零清屏、零清滚动缓冲（收层帧字节面）
    const closeBytes = io.frames.slice(frameCountBefore).join('');
    expect(closeBytes).not.toContain('\x1b[2J');
    expect(closeBytes).not.toContain('\x1b[3J');
    // 正文区行 0..14 = 对话末段 15 行（末行「• 回执甲」在行 14，紧邻区底空行与间隔行），
    // 行 15 = 区底空行（稳态：下一落笔位），行 16 = 间隔行（素空），行 17..19 = 固定区
    expect(view[14]).toContain('回执甲');
    expect(view[15]?.trim()).toBe('');
    expect(view[16]?.trim()).toBe('');
    expect(view[17]).toBe('[back r0]');
    expect(view[19]).toBe('[back r2]');
    // 末段按落屏序回屏：#D11#..#D5# 依次落在行 13、11、9、7、5、3、1（块间垫行隔开）
    for (let i = 5; i <= 11; i++) expect(line(view, 13 - 2 * (11 - i))).toContain(`#D${i}#`);
    // 标记守恒：scrollback 零丢失（#D0#..#D11# 全在）、回执甲恰一份、回填不额外推 scrollback
    for (let i = 0; i < 12; i++) expect(countOf(closed, `#D${i}#`)).toBeGreaterThanOrEqual(1);
    expect(countOf(closed, '回执甲')).toBe(1);
    expect(closed.length).toBe(opened.length);

    // 收层后的新输出紧接对话末段（区底触滚 1 行、落在间隔行之上）
    screen.appendTransient(['• 收层后新输出']);
    const after = await bufferOf(io, ROWS);
    const afterView = viewOf(after, ROWS);
    expect(afterView[14]).toContain('收层后新输出');
    expect(afterView[13]).toContain('回执甲');
    expect(afterView[16]?.trim()).toBe('');
    expect(countOf(after, '收层后新输出')).toBe(1);
  });

  it('短对话开合：小屏推滚后收层顶锚定回位；宽屏零推滚收层零重写零重复；空对话开合后正文区清净', async () => {
    // 1) 小屏（20 行）：两块占 3 行，开 19 行面板推滚 2 行，收层非清屏回填回到顶锚定原位
    const { io, screen } = makeRig(ROWS);
    screen.present([md('#S0# 首行'), md('#S1# 次行')]);
    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    expect(line(viewOf(await bufferOf(io, ROWS), ROWS), 0)).toContain('#S1#');
    screen.setFixed(fixedGrid('back', NORMAL_FIXED));
    let lines = await bufferOf(io, ROWS);
    let view = viewOf(lines, ROWS);
    expect(view[0]).toContain('#S0#');
    expect(view[2]).toContain('#S1#');
    expect(view[3]?.trim()).toBe('');
    expect(view[16]?.trim()).toBe('');
    // 新输出自 durable 末续写（不覆写已有对话）
    screen.appendTransient(['• 短对话续写']);
    lines = await bufferOf(io, ROWS);
    view = viewOf(lines, ROWS);
    expect(view[2]).toContain('#S1#');
    expect(view[3]).toContain('短对话续写');

    // 2) 宽屏（30 行）零推滚：两块仅占 3 行 <= 面板期 11 行正文区 → 零推滚、收层零回填零重复
    const wide = makeRig(30);
    wide.screen.present([md('#W0# 首行'), md('#W1# 次行')]);
    const wideBefore = await bufferOf(wide.io, 30);
    wide.screen.setFixed(fixedGrid('panel', 19), { suppressGap: true });
    wide.screen.setFixed(fixedGrid('back', NORMAL_FIXED));
    const wideAfter = await bufferOf(wide.io, 30);
    expect(wideAfter.length).toBe(wideBefore.length);
    expect(countOf(wideAfter, '#W0#')).toBe(1);
    expect(countOf(wideAfter, '#W1#')).toBe(1);
    expect(viewOf(wideAfter, 30)[0]).toContain('#W0#');
    expect(viewOf(wideAfter, 30)[2]).toContain('#W1#');

    // 3) 空对话：开合后正文区清净（row 0 不残留面板期内容），引导/新输出自区顶起笔
    const empty = makeRig(ROWS);
    empty.screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    empty.screen.setFixed(fixedGrid('back', NORMAL_FIXED));
    const emptyLines = viewOf(await bufferOf(empty.io, ROWS), ROWS);
    for (let row = 0; row <= 16; row++) expect(emptyLines[row]?.trim()).toBe('');
    expect(emptyLines[17]).toBe('[back r0]');
  });

  it('面板占满外硬帽时终端缩行：retakeGeometry + 新几何 setFixed 零负行 / 零 row-0 定位废字节（修前：收缩擦除自负行起笔，tmux 把 `ESC[0;1H` 当 home 误擦 row 0）', async () => {
    const { io, screen } = makeRig(ROWS);
    screen.present(FULL_HISTORY);
    screen.setFixed(fixedGrid('panel', PANEL_FIXED), { suppressGap: true });
    expect(line(viewOf(await bufferOf(io, ROWS), ROWS), 0)).toContain('#D11#');

    // 终端自 20 行缩至 18 行：旧固定区高 19 > 新屏高——即刻几何收敛 + 按新几何落 17 行面板
    const io18 = io as unknown as { rows: number };
    io18.rows = 18;
    (screen as unknown as { io: { rows: number } }).io.rows = 18;
    const frameStart = io.frames.length;
    screen.retakeGeometry();
    screen.setFixed(fixedGrid('panel18', ROWS - 3), { suppressGap: true });
    const bytes = io.frames.slice(frameStart).join('');
    expect(bytes).not.toMatch(/\x1b\[0;\d+H/); // 零 row-0 相对定位废字节
    expect(bytes).not.toMatch(/\x1b\[-\d+;\d+H/); // 零负行定位
    // 新几何面板仍锚底占满外硬帽（单行正文区）：row 1 起为面板行
    const term = new Terminal({ cols: COLS, rows: 18, allowProposedApi: true, scrollback: 4000 });
    for (const chunk of io.frames) await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
    const view18 = Array.from({ length: 18 }, (_, y) =>
      term.buffer.active.getLine(term.buffer.active.length - 18 + y)?.translateToString(true),
    );
    expect(view18[1]).toBe('[panel18 r0]');
    expect(view18[17]).toBe('[panel18 r16]');
  });

  it('多行正文区（面板未占满外硬帽，30 行屏）：间隔让出后末段可见、在场期回执落正文区、收层全段回屏', async () => {
    const ROWS30 = 30;
    const { io, screen } = makeRig(ROWS30);
    // 写 16 块（31 物理行 > 25 行常态正文区）
    const many = Array.from({ length: 16 }, (_, i) => md(`#M${i}# 多行对话 ${i}`));
    screen.present(many);
    // 固定区 3 → 19（无间隔行：正文区 11 行 0..10、面板 11..29）
    screen.setFixed(fixedGrid('panel', 19), { suppressGap: true });
    let lines = await bufferOf(io, ROWS30);
    let view = viewOf(lines, ROWS30);
    expect(view[9]).toContain('#M15#'); // 末段末行落行 9
    expect(view[10]?.trim()).toBe(''); // 区底留空（稳态）
    expect(view[11]).toBe('[panel r0]'); // 对话区紧邻面板顶行——无空白间隔行
    expect(view[29]).toBe('[panel r18]');
    for (let i = 0; i < 16; i++) expect(countOf(lines, `#M${i}#`)).toBe(1);

    // 在场期回执：落区底触滚 1 行、面板行零污染
    screen.appendTransient(['• 宽屏回执']);
    lines = await bufferOf(io, ROWS30);
    view = viewOf(lines, ROWS30);
    expect(view[9]).toContain('宽屏回执');
    expect(view[11]).toBe('[panel r0]');

    // 收层：让出的 25 行（0..24）重写对话末段 + 宽屏回执、零空洞、全缓冲每条对话至少一份
    screen.setFixed(fixedGrid('back', NORMAL_FIXED));
    lines = await bufferOf(io, ROWS30);
    view = viewOf(lines, ROWS30);
    for (let i = 0; i < 16; i++) expect(countOf(lines, `#M${i}#`)).toBeGreaterThanOrEqual(1);
    expect(countOf(lines, '宽屏回执')).toBeGreaterThanOrEqual(1);
    expect(view[24]).toContain('宽屏回执');
    expect(view[25]?.trim()).toBe(''); // 区底空行
    expect(view[26]?.trim()).toBe(''); // 常态间隔行素空
    expect(view[27]).toBe('[back r0]');
    expect(view[29]).toBe('[back r2]');
    expect(view[23]).toContain('#M15#');
  });
});
