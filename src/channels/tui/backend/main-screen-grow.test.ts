/**
 * MainScreen 固定区增高推送与行账对账回归锁（R133 落码细则——07 篇 L219 主屏条
 * 2026-12-05 批注；用户真机报「流式输出期间一行显示成两行」）。
 *
 * 修前缺陷（dev `ca713a4`）：
 *  - `setFixed` 增高支零写出——被占的滚动区底行带着正文或流式槽残片落入新间隔行
 *    （该行不在任何清除域内 = 同一行在屏上两份且永驻），或 durable 末行被硬钳到
 *    已占行（后块首垫行覆写正文末行 = 吞行）；
 *  - `setFixed` 任意高度变化无条件清零槽行账——下一帧余行清除够不到旧槽尾
 *    （槽回缩后旧折行尾巴滞屏）；
 *  - 余行清除循环 `cud(1)` 不回写光标行账——空态引导档切换时引导整体下坠。
 *
 * 断言面 = `@xterm/headless` 回放 `MemoryTerminalIO` 写出字节后的全缓冲
 * （scrollback + 视口）——语义断言（标记恰一次 / 间隔行素空 / 推送字节形），
 * 不做逐字节金样。标记行一律为本件自造的固定串（不涉模型生成文本）。
 */
import { Terminal } from '@xterm/headless';
import { describe, expect, it } from 'vitest';
import { CellGrid, MemoryTerminalIO } from '../../engine/index.js';
import { CR, cup, EL_TO_EOL, LF, SGR_RESET } from './ansi-rows.js';
import { MainScreen } from './main-screen.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import { DEFAULT_THEME } from '../theme/index.js';
import type { TranscriptBlock } from './transcript.js';

interface Rig {
  readonly io: MemoryTerminalIO;
  readonly screen: MainScreen;
  readonly rows: number;
}

/** 主屏装置：cols × rows、初始固定区高 fixedHeight（start + 固定区首装配已完成） */
function makeRig(fixedHeight: number, rows: number, cols: number): Rig {
  const io = new MemoryTerminalIO(cols, rows);
  const screen = new MainScreen(io, { fixedHeight });
  screen.start();
  screen.setFixed(fixedGrid('base', fixedHeight, cols));
  return { io, screen, rows };
}

/** 固定区网格（首末行带标签——回放后可辨认固定区行集；光标声明落首行首列） */
function fixedGrid(label: string, height: number, cols: number): CellGrid {
  const grid = new CellGrid(cols, height);
  grid.writeText(0, 0, `[FIXED ${label} ${height}]`);
  grid.writeText(height - 1, 0, `footer-${label}`);
  grid.setCursor(0, 0);
  return grid;
}

const md = (text: string): TranscriptBlock => ({ kind: 'markdown', doc: MarkdownDoc.of(text) });

/** 流式槽块（doc 携 StreamingMarkdown；思考面缺席位——既有 main-screen.test.ts 同形） */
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

/**
 * 回放全部写出字节 → 全缓冲行（scrollback + 视口；视口恒为末 rows 行）。
 * 标记计数一律在全缓冲上做——吞行 = 标记自全缓冲消失，重影 = 同一标记出现两次。
 */
async function bufferOf(io: MemoryTerminalIO, cols: number, rows: number): Promise<string[]> {
  const term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 2000 });
  for (const chunk of io.frames) await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
  const active = term.buffer.active;
  return Array.from({ length: active.length }, (_, y) => active.getLine(y)?.translateToString(true) ?? '');
}

/** markdown 段落行呈「• 正文」形——剥项目符与首尾空白后比对（断言内容而非呈现装饰） */
const plain = (line: string | undefined): string => (line ?? '').trim().replace(/^• /u, '');

/** 视口行（全缓冲的末 rows 行——行号 0 基的屏面断言一律经此取行） */
const viewOf = (lines: readonly string[], rows: number): string[] => lines.slice(Math.max(0, lines.length - rows));

/** 自某帧序起的新写出字节（单次调用的字节面断言用） */
const bytesSince = (io: MemoryTerminalIO, frameIndex: number): string => io.frames.slice(frameIndex).join('');

const countOf = (lines: readonly string[], marker: string): number =>
  lines.filter((line) => line.includes(marker)).length;

describe('MainScreen 固定区增高推送（R133 落码细则——07 篇 L219 2026-12-05 批注）', () => {
  const COLS = 60;
  const ROWS = 14;
  /** 固定区 4 行 → 滚动区 0 基行 0..8、间隔行 9、固定区 10..13 */
  const regionBottomOf = (fixedHeight: number, rows = ROWS): number => rows - fixedHeight - 1 - 1;
  const gapRowOf = (fixedHeight: number, rows = ROWS): number => rows - fixedHeight - 1;

  /** 贴底流式态装置：4 块历史 + 流式槽（槽末行落行 7——旧滚动区底 8 的上一行） */
  function bottomStreamingRig(): {
    io: MemoryTerminalIO;
    screen: MainScreen;
    history: TranscriptBlock[];
    doc: StreamingMarkdown;
    mark: string;
  } {
    const { io, screen } = makeRig(4, ROWS, COLS);
    const history = [1, 2, 3, 4].map((i) => md(`#D${i}# 历史行 ${i}`));
    screen.present(history);
    const doc = new StreamingMarkdown();
    const mark = '#SINGLE# 这一行输出只应出现一次';
    doc.update(mark);
    screen.present([...history, slot(mark, doc)]);
    return { io, screen, history, doc, mark };
  }

  it('贴底流式态固定区 4→6：增高瞬间新间隔行素空；续写、定稿、缩回后标记恰一物理行（修前红：旧槽末行落入新间隔行 = 同一行两份永驻）', async () => {
    const growTo = 6;
    const { io, screen, history, doc, mark } = bottomStreamingRig();
    expect(countOf(await bufferOf(io, COLS, ROWS), '#SINGLE#')).toBe(1); // 断言面非空洞：槽末行在屏

    screen.setFixed(fixedGrid('grown', growTo, COLS));
    // 增高瞬间：新间隔行必须素空（旧槽残片不得滞留——它不在任何清除域内）
    const grown = await bufferOf(io, COLS, ROWS);
    // 推送 1 行（durable 末行 7 越出新区底 6）：旧槽末行随滚动上移至行 6，新间隔行（7）= 原区底空行
    expect(grown.length).toBe(ROWS + 1);
    expect(viewOf(grown, ROWS)[gapRowOf(growTo)]?.trim()).toBe('');
    expect(grown.some((line) => line.includes('[FIXED grown'))).toBe(true); // 固定区已按新高落位（断言面非空洞）

    const mark2 = `${mark}（完毕）`;
    doc.update(mark2);
    screen.present([...history, slot(mark2, doc)]);
    screen.present([...history, md(mark2)]); // 定稿
    screen.setFixed(fixedGrid('back', 4, COLS)); // 缩回
    const lines = await bufferOf(io, COLS, ROWS);
    expect(countOf(lines, '#SINGLE#')).toBe(1); // 修前红锚：屏上相邻两行同文，定稿后随滚动进入 scrollback
    for (const i of [1, 2, 3, 4]) expect(countOf(lines, `#D${i}#`)).toBe(1);
    expect(viewOf(lines, ROWS)[gapRowOf(4)]?.trim()).toBe('');
  });

  it('贴底流式态固定区 4→5（增高 1 行对照）：增高前后屏面恒净、续写定稿缩回后标记恰一物理行（修前亦净——锁「不引入」）', async () => {
    const growTo = 5;
    const { io, screen, history, doc, mark } = bottomStreamingRig();
    const before = await bufferOf(io, COLS, ROWS);
    expect(countOf(before, '#SINGLE#')).toBe(1); // 断言面非空洞：槽末行在屏
    screen.setFixed(fixedGrid('grown', growTo, COLS));
    const grown = await bufferOf(io, COLS, ROWS);
    expect(grown.slice(0, 8)).toEqual(before.slice(0, 8)); // 旧滚动区内容零位移（durable 末行未越出新区——零推送）
    expect(grown.length).toBe(ROWS);
    const mark2 = `${mark}（完毕）`;
    doc.update(mark2);
    screen.present([...history, slot(mark2, doc)]);
    screen.present([...history, md(mark2)]);
    screen.setFixed(fixedGrid('back', 4, COLS));
    const lines = await bufferOf(io, COLS, ROWS);
    expect(countOf(lines, '#SINGLE#')).toBe(1);
    for (const i of [1, 2, 3, 4]) expect(countOf(lines, `#D${i}#`)).toBe(1);
    expect(lines[gapRowOf(4)]?.trim()).toBe('');
  });

  it('贴底流式态固定区 4→6 而 durable 末行恰落新区底（零推送）：新间隔行 = 旧槽末行位，增高瞬间必须素空；续写定稿缩回后标记恰一物理行（修前红：零推送形下旧槽末行滞留新间隔行 = 同一行两份永驻）', async () => {
    const growTo = 6;
    const { io, screen } = makeRig(4, ROWS, COLS);
    // 历史 6 行（1 + 2 + 3）：durable 末行 = 6；槽「垫 + 正文」2 物理行经尾窗
    // （W = 8 − 6 = 2）写到行 6、7——槽末行在行 7
    const history = [md('#D1# 甲'), md('#D2# 乙'), md('#D3# 丙一\n丙二')];
    screen.present(history);
    const doc = new StreamingMarkdown();
    const mark = '#SINGLE# 这一行输出只应出现一次';
    doc.update(mark);
    screen.present([...history, slot(mark, doc)]);
    const before = await bufferOf(io, COLS, ROWS);
    expect(viewOf(before, ROWS)[7]).toContain('#SINGLE#'); // 断言面非空洞：槽末行在行 7（增高后的新间隔行位）
    expect(before.length).toBe(ROWS);

    screen.setFixed(fixedGrid('grown', growTo, COLS)); // 新区底 6 = durable 末行 → 零推送；新间隔行 7 = 旧槽末行位
    const grown = await bufferOf(io, COLS, ROWS);
    expect(grown.length).toBe(ROWS); // 零推送：scrollback 零增
    expect(grown.slice(0, 6)).toEqual(before.slice(0, 6)); // durable 内容零位移
    expect(viewOf(grown, ROWS)[gapRowOf(growTo)]?.trim()).toBe(''); // 修前红锚：间隔行滞留旧槽末行（擦除与推送量无关）

    const mark2 = `${mark}（完毕）`;
    doc.update(mark2);
    screen.present([...history, slot(mark2, doc)]);
    screen.present([...history, md(mark2)]); // 定稿
    screen.setFixed(fixedGrid('back', 4, COLS)); // 缩回
    const lines = await bufferOf(io, COLS, ROWS);
    expect(countOf(lines, '#SINGLE#')).toBe(1);
    for (const i of [1, 2, 3]) expect(countOf(lines, `#D${i}#`)).toBe(1);
    expect(viewOf(lines, ROWS)[gapRowOf(4)]?.trim()).toBe('');
  });

  it('durable 末行贴滚动区底 + 固定区 +2：按实际越界量推送（字节 = cup(旧区底) + CRLF×2）、scrollback 恰多 2 行序保持、后块首垫行不覆写正文（修前红：吞正文行）', async () => {
    const { io, screen } = makeRig(4, ROWS, COLS);
    screen.present([md('#D1# 首行'), md('#D2# 第二块'), md('#D3# 第三块')]);
    const before = await bufferOf(io, COLS, ROWS);
    expect(before.length).toBe(ROWS); // 尚未触滚（1 + 2 + 2 = 5 行）
    screen.present([md('#D1# 首行'), md('#D2# 第二块'), md('#D3# 第三块'), md('#D4# 第四块'), md('#D5# 第五块')]); // 行集恒全量（追加块按绝对位对账只写新块）——再 4 行 → 第 9 行触滚一次：末行落行 7、下一落笔行 = 区底 8
    const filled = await bufferOf(io, COLS, ROWS);
    expect(filled.length).toBe(ROWS + 1); // scrollback 恰 1 行（首行）
    expect(countOf(filled, '#D5#')).toBe(1);

    const from = io.frames.length;
    screen.setFixed(fixedGrid('grown', 6, COLS)); // 区底 8 → 6：durable 末行越界 2 行
    const bytes = bytesSince(io, from);
    // Phase 0 P0-A：帧首包 DEC 2026 + ?25l，紧随其后即推送字节（仍在重设滚动区之前、于旧区底）
    expect(bytes.startsWith('\x1b[?2026h\x1b[?25l' + cup(regionBottomOf(4), 0) + (CR + LF).repeat(2))).toBe(true);
    expect(bytes).toContain(cup(gapRowOf(6), 0) + SGR_RESET + EL_TO_EOL); // 新间隔行显式擦除

    const pushed = await bufferOf(io, COLS, ROWS);
    expect(pushed.length).toBe(ROWS + 3); // scrollback 再多 2 行
    expect(pushed.slice(0, 3).map(plain)).toEqual(['#D1# 首行', '', '#D2# 第二块']); // 序保持、零丢失
    expect(viewOf(pushed, ROWS).slice(0, 6).map(plain)).toEqual([
      '',
      '#D3# 第三块',
      '',
      '#D4# 第四块',
      '',
      '#D5# 第五块',
    ]);
    for (const i of [1, 2, 3, 4, 5]) expect(countOf(pushed, `#D${i}#`)).toBe(1);

    screen.present([
      md('#D1# 首行'),
      md('#D2# 第二块'),
      md('#D3# 第三块'),
      md('#D4# 第四块'),
      md('#D5# 第五块'),
      md('#D6# 第六块'),
    ]);
    const lines = await bufferOf(io, COLS, ROWS);
    // 修前红锚：durable 末行被钳到已占行 → 第六块首垫行（CR + EL + LF）擦掉第五块正文再滚走
    for (const i of [1, 2, 3, 4, 5, 6]) expect(countOf(lines, `#D${i}#`)).toBe(1);
    // 推送后滚动区仍满（下一落笔行 = 区底）——续写的垫行与正文各触滚一次：scrollback 再增 2 行
    expect(lines.length).toBe(ROWS + 5);
    expect(lines.slice(0, 5).map(plain)).toEqual(['#D1# 首行', '', '#D2# 第二块', '', '#D3# 第三块']);
    expect(lines.slice(5, 11).map(plain)).toEqual(['', '#D4# 第四块', '', '#D5# 第五块', '', '#D6# 第六块']);
    expect(viewOf(lines, ROWS)[gapRowOf(6)]?.trim()).toBe('');
  });

  it('短对话（durable 远离区底）固定区 +3：零推送（无 CRLF、内容零位移、scrollback 零增），间隔行擦除字节在场', async () => {
    const { io, screen } = makeRig(4, ROWS, COLS);
    screen.present([md('#D1# 首行'), md('#D2# 第二块')]);
    const before = await bufferOf(io, COLS, ROWS);
    const from = io.frames.length;
    screen.setFixed(fixedGrid('grown', 7, COLS));
    const bytes = bytesSince(io, from);
    expect(bytes).not.toContain(CR + LF); // 按增高量盲推会在这里推 3 行——细则定形为零推送
    expect(bytes).toContain(cup(gapRowOf(7), 0) + SGR_RESET + EL_TO_EOL); // 修前红锚：增高支零写出
    const after = await bufferOf(io, COLS, ROWS);
    expect(after.length).toBe(ROWS);
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3)); // 内容行零位移
    screen.present([md('#D1# 首行'), md('#D2# 第二块'), md('#D3# 第三块')]);
    const lines = await bufferOf(io, COLS, ROWS);
    expect(lines.slice(0, 5).map(plain)).toEqual(['#D1# 首行', '', '#D2# 第二块', '', '#D3# 第三块']);
  });

  it.each([3, 5])(
    '固定区 4→%i（两向）不清零槽行账：槽回缩后余行清除够到旧槽尾，旧折行尾巴不滞屏（修前红）',
    async (to) => {
      const cols = 38;
      const { io, screen } = makeRig(4, ROWS, cols);
      const doc = new StreamingMarkdown();
      const label = `${'文'.repeat(17)}尾`; // 18 字 = 36 列
      const open = `[${label}](https://example.com/very/long/path/abcdef/ghijklmnopqrstu`;
      doc.update(open);
      // 流式节拍律批①（07 篇 L220 ⑥）：未闭合行内链接截停保留壳 [label]——目的串不呈现（修前按原文
      // 直写软折 2 行）；长标签壳恰越折行界（doc 宽 36：[ + 36 列 + ]）占 2 物理行（行 0–1）
      screen.present([slot(open, doc)]);
      expect((await bufferOf(io, cols, ROWS))[1]).toContain('尾]');

      screen.setFixed(fixedGrid('changed', to, cols));
      const closed = `${open})`;
      doc.update(closed); // 闭合 → 渲染为链接标签，槽回缩为 1 行
      screen.present([slot(closed, doc)]);
      screen.present([md(closed)]);
      const lines = await bufferOf(io, cols, ROWS);
      expect(lines[0]?.trim()).not.toBe(''); // 定稿行在位（断言面非空洞）
      expect(lines[0]).not.toContain('path/abcdef'); // 链接标签渲染形（地址不外显）
      expect(lines[1]?.trim()).toBe(''); // 修前红锚：旧折行尾巴「path/abcdef…」滞屏
      expect(lines[gapRowOf(to)]?.trim()).toBe('');
    },
  );

  it('畸形几何（固定区高 = 行数 − 1）：不崩、正文尽入 scrollback、缩回后可续写且各标记恰一次', async () => {
    const cols = 40;
    const rows = 12;
    const { io, screen } = makeRig(2, rows, cols);
    screen.present([md('#D1# 首行'), md('#D2# 第二块'), md('#D3# 第三块')]); // 5 行、尚未触滚
    expect(() => screen.setFixed(fixedGrid('max', rows - 1, cols))).not.toThrow(); // 新区底为负——取 0 为下限、推送量 = durable 末行
    // 行账下限 0（结构化穿透——draftTextOf 先例）：新区底为负的畸形几何下「下一落笔行」不为负
    expect((screen as unknown as { durableEndRow: number }).durableEndRow).toBe(0);
    const pushed = await bufferOf(io, cols, rows);
    expect(pushed.length).toBe(rows + 5); // 5 行全部推入 scrollback
    expect(pushed.slice(0, 5).map(plain)).toEqual(['#D1# 首行', '', '#D2# 第二块', '', '#D3# 第三块']);

    screen.setFixed(fixedGrid('back', 2, cols));
    screen.present([md('#D1# 首行'), md('#D2# 第二块'), md('#D3# 第三块'), md('#D4# 第四块')]);
    const lines = await bufferOf(io, cols, rows);
    expect(lines.slice(0, 7).map(plain)).toEqual([
      '#D1# 首行',
      '',
      '#D2# 第二块',
      '',
      '#D3# 第三块',
      '',
      '#D4# 第四块',
    ]);
  });

  it('余行清除后同步光标行账：空态引导 4 行 → 5 行档切换，引导自 durable 末行起笔不下坠（修前红）', async () => {
    const cols = 40;
    const rows = 10;
    const { io, screen } = makeRig(2, rows, cols);
    screen.setEmptyGuide(['G1', 'G2', 'G3', 'G4']);
    screen.present([]);
    expect((await bufferOf(io, cols, rows)).slice(0, 4)).toEqual(['G1', 'G2', 'G3', 'G4']);
    screen.setEmptyGuide(['H1', 'H2', 'H3', 'H4', 'H5']);
    screen.present([]);
    const lines = await bufferOf(io, cols, rows);
    expect(lines.slice(0, 6).map(plain)).toEqual(['H1', 'H2', 'H3', 'H4', 'H5', '']); // 修前红锚：引导整体下坠
    expect(lines[rows - 2 - 1]?.trim()).toBe(''); // 间隔行素空
  });

  it('瞬时行路余行清除后同步光标行账：空态引导在场时瞬时行到达，引导自新 durable 末行重归位（紧随瞬时行、不下坠）', async () => {
    const cols = 40;
    const rows = 10;
    const { io, screen } = makeRig(2, rows, cols);
    screen.setEmptyGuide(['G1', 'G2', 'G3', 'G4']);
    screen.present([]);
    screen.appendTransient(['通知行']);
    const lines = await bufferOf(io, cols, rows);
    expect(lines.slice(0, 6)).toEqual(['通知行', 'G1', 'G2', 'G3', 'G4', '']); // 修前红锚：引导落到被清除的旧尾行位（行 4–7）
    expect(lines[rows - 2 - 1]?.trim()).toBe(''); // 间隔行素空
  });

  it('下游直冻无第二套释放账：上游逐拍喂入溢出多行 + 定稿换装，每条标记恰 1 份且间隔行恒素空', async () => {
    const cols = 40;
    const rows = 10;
    const { io, screen } = makeRig(2, rows, cols);
    const doc = new StreamingMarkdown();
    let text = '';
    for (let i = 1; i <= 14; i++) {
      text += `#G${String(i).padStart(2, '0')}# 逐拍行 ${i}\n`;
      doc.update(text);
      screen.present([slot(text, doc)]);
    }
    screen.present([md(text)]);
    const lines = await bufferOf(io, cols, rows);
    const joined = lines.map(plain).join('\n');
    for (let i = 1; i <= 14; i++) {
      const tag = `#G${String(i).padStart(2, '0')}#`;
      expect(joined.split(tag).length - 1, `${tag} 须恰出现一次`).toBe(1);
    }
    expect(lines[lines.length - 2 - 1]?.trim()).toBe(''); // 视口间隔行素空
  });
});
