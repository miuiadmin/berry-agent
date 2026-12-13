/**
 * 任务状态行单测（V-4 底栏重做批笔 2——件 12 翻档：态② 细分 + 本轮 N + 速度退役）。
 *
 * 锁面：四态呈现形（活动指示/工具段/思考中·生成中细分/重试倒计时/红 ✗）、闲态
 * 零高度缺席律、统一括号段（耗时 · 按 ESC 取消对话——dim）、供数器段缺席缩位
 * （无起点耗时/本轮/提示各自缺席不虚报）、倒计时本地钟现算（绝对时刻律——
 * nextAt 注入、now 推进随动）、忙态推帧闸（终态/离场零推帧）。
 *
 * 本批翻档（07 §4.1 注⑪⑦）：态② streaming 拆 thinking「思考中」/
 * generating「生成中」（message_update 尾块分诊——零新事件型）；速度段退役
 * （taskLine speedText 尾拼 + agent_end completed 尾注速段双撤——速度面归
 * 行1 笔 3），任务行新增「本轮 N」段（位 = 状态词后括号段前——态①②，流中
 * 估值器 ⑥c 供数）。
 *
 * 2026-12-02 R21（07 篇 L271 翻档——忙态指示改活动指示形）：活动指示位缺省
 * `bullet` 样式——truecolor 档微光 `•`（复用 shimmer 混色）、非 truecolor 档
 * 600ms `•` / `◦` dim 交替、动效关 dim `•` 静态；braille 转轮降为可选样式
 * （setActivityIndicatorStyle('braille')——settings 键装配位注入）。
 *
 * 2026-12-03 R77 / R81 / R78 / R79（07 篇 L271 批 3c 规范先行——Wave 1b 状态）：
 * 忙态 header 词扫光翻 summary_shimmer 节拍（600ms 起扫、4s 周期、无 bold；括号段
 * 与本轮段恒 dim；RTL／非真彩整段 dim；动效关纯文本）、转轮帧按墙钟推导（tick
 * 不推帧）、态③携因（`⚠ 原因 · 重试中 …`——⚠ 与原因段 dim、倒计时段先让）、
 * 状态详情行（`  └ ` 首行 + 4 空格续行、按词折、帽 3 行末行 …）与内联消息位、
 * 第五态「压缩中」与守恒律。
 *
 * 2026-12-09 思考相位任务行稳定呈现律（07 篇 L271 批注——用户真机报「思考中」随实时
 * 输出行数逐 delta 闪烁）：律一 思考相位量高恒 1（详情行 / 内联溢出行不受理）；律二
 * 活头整行（`splitThinkingSummary` 删除——其用例随删）；律三 活头先让两判据（差分
 * 扫描 + 与原四级让位链的逐字等价推论）；顺带勘正原让位链末级尾段残片。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, colorRgb, colorRgbOf, ellipsize, stringWidth } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, overlayBoard, resolveTheme } from '../theme/index.js';
import { formatElapsedCompact } from '../../../contracts/index.js';
import { formatTokensCompactFixed } from '../panels/usage-viewer.js';
import { COMPACTION_SETTLE_MAX_MS } from './compaction-progress.js';
import {
  TaskStatusLine,
  STATUS_DETAILS_MAX_LINES,
  STATUS_DETAILS_PREFIX_FIRST,
  STATUS_DETAILS_PREFIX_REST,
  type TaskStatusProviders,
} from './task-status-line.js';

/** 可变供数器（测试注入面——渲染期现拉语义同生产闭包） */
function makeProviders(overrides: Partial<TaskStatusProviders> = {}): TaskStatusProviders & {
  setElapsed(value: number | null): void;
  setTurnTokens(value: string): void;
  setHint(value: string): void;
  advance(ms: number): void;
} {
  let elapsed: number | null = null;
  let turnTokens = '';
  let hint = '';
  let now = 1_000_000;
  const base: TaskStatusProviders = {
    elapsedMs: () => elapsed,
    turnTokensText: () => turnTokens,
    interruptHint: () => hint,
    now: () => now,
    ...overrides,
  };
  return Object.assign(base, {
    setElapsed(value: number | null) {
      elapsed = value;
    },
    setTurnTokens(value: string) {
      turnTokens = value;
    },
    setHint(value: string) {
      hint = value;
    },
    advance(ms: number) {
      now += ms;
    },
  });
}

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 渲染到单行网格（宽 60——全形态文案 + dim 括号段的完整呈现位；窄形显式传宽） */
function renderLine(line: TaskStatusLine, width = 60): CellGrid {
  const grid = new CellGrid(width, 1);
  line.render(grid, { row: 0, col: 0, width, height: 1 });
  return grid;
}

describe('formatElapsedCompact（任务行与收尾行共单源）', () => {
  it('紧凑梯：亚秒 0s / 秒 / 分两位秒 / 时两位分秒', () => {
    expect(formatElapsedCompact(0)).toBe('0s');
    expect(formatElapsedCompact(999)).toBe('0s');
    expect(formatElapsedCompact(5_000)).toBe('5s');
    expect(formatElapsedCompact(59_999)).toBe('59s');
    expect(formatElapsedCompact(62_000)).toBe('1m 02s');
    expect(formatElapsedCompact(90_000)).toBe('1m 30s');
    expect(formatElapsedCompact(3_600_000)).toBe('1h 00m 00s');
    expect(formatElapsedCompact(3_723_000)).toBe('1h 02m 03s');
  });
});

describe('TaskStatusLine 忙态 header 扫光（R77——summary_shimmer 节拍翻档，三档阶梯退役）', () => {
  /** 真彩档主题（主题 text 可展 + 探测 bg 在场 → theme.shimmer 混色对） */
  const truecolorTheme = (): ReturnType<typeof resolveTheme> =>
    resolveTheme(
      { ...DARK_PALETTE, colors: { ...DARK_PALETTE.colors, text: { r: 216, g: 222, b: 233 } } },
      'truecolor',
      { r: 30, g: 30, b: 30 },
    );
  const BASE = colorRgbOf(216, 222, 233);
  const HALF = colorRgbOf(123, 126, 132); // 带外：基色向探测底半混（逐通道 round(基色×.5+底×.5)：216→123 / 222→126 / 233→132）

  /** 忙态行 + 真彩主题（header 起点 = 首帧渲染时刻 = now） */
  const shimmerLine = (p: ReturnType<typeof makeProviders>): TaskStatusLine => {
    const line = new TaskStatusLine(p);
    line.setTheme(truecolorTheme());
    line.enterWorking();
    return line;
  };
  /** header「正在对话中」四字素起列（屏上 col 2 起——指示位 1 列 + 间隔 1 列） */
  const HEADER_COLS = [2, 4, 6, 8];

  it('header 起扫前 600ms 无带、600ms 后带出现、每 4s 周期复现（修前红：旧形 2s 周期 0ms 起扫）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    let grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('• 正在对话中');
    // 首帧（elapsed 0）与 +599：带未起——header 全半混（alpha 0.5）
    expect(HEADER_COLS.every((col) => grid.getCell(0, col)?.style?.fg === HALF)).toBe(true);
    p.advance(599);
    grid = renderLine(line);
    expect(HEADER_COLS.every((col) => grid.getCell(0, col)?.style?.fg === HALF)).toBe(true);
    // +1100（since 500 → sweep 0.5 → 带心落列 5 =「话」中心）：带心回到全前景基色
    p.advance(501);
    grid = renderLine(line);
    expect(grid.getCell(0, 6)?.style?.fg).toBe(BASE);
    expect(grid.getCell(0, 2)?.style?.fg).toBe(HALF); // 带外仍半混
    // 4s 周期：+5100 与 +1100 同相位
    p.advance(4000);
    grid = renderLine(line);
    expect(grid.getCell(0, 6)?.style?.fg).toBe(BASE);
    expect(grid.getCell(0, 2)?.style?.fg).toBe(HALF);
  });

  it('带心 fg 无 bold（alpha 只变亮度——修前红：旧形恒 bold）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    p.advance(1100);
    const grid = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(grid.getCell(0, col)?.style?.bold).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.dim).toBeUndefined();
    }
  });

  it('同文本两帧相位连续不重置：带随注入钟推进、重渲同一时刻同帧', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    renderLine(line);
    p.advance(1100);
    const at1100 = renderLine(line).getCell(0, 6)?.style?.fg;
    expect(at1100).toBe(BASE); // 带心在「话」
    p.advance(250); // +1350：sweep 0.75 → 带心落列 9（「中」右侧）——「话」退亮、「中」升亮
    const grid = renderLine(line);
    expect(grid.getCell(0, 6)?.style?.fg).not.toBe(BASE);
    expect(grid.getCell(0, 8)?.style?.fg).not.toBe(HALF);
    // 回拨到 +1100 重渲：相位是「自 header 出现起」的函数、不因渲染次数重置
    p.advance(-250);
    expect(renderLine(line).getCell(0, 6)?.style?.fg).toBe(at1100);
  });

  it('括号段与本轮段格样式恒 dim 不随 now 变（修前红：本轮段随文案段逐格扫光）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    p.setElapsed(62_000);
    p.setTurnTokens('本轮 350');
    p.setHint('按 ESC 取消对话');
    // 行形 `• 正在对话中 · 本轮 350 (1m 02s · 按 ESC 取消对话)`：本轮段起 col 12（header 10 列 + ` · ` 3 列）
    const dimsAt = (): (boolean | undefined)[] => {
      const grid = renderLine(line);
      const cols = [];
      for (let col = 12; col < 40; col++) cols.push(grid.getCell(0, col)?.style?.dim);
      return cols;
    };
    const a = dimsAt();
    expect(a.length).toBe(28);
    expect(a.every((dim) => dim === true)).toBe(true); // 本轮段 + 括号段全 dim
    p.advance(1100);
    expect(dimsAt()).toEqual(a);
    p.advance(250);
    expect(dimsAt()).toEqual(a);
  });

  it('RTL header 整段 dim（活头含希伯来／阿拉伯数字——逐格着色退单一稳定 span）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    line.enterThinking();
    p.advance(1100);
    line.setThinkingHeader('שלום עולם');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toContain('שלום עולם');
    for (let col = 2; col < 11; col++) {
      // 九格（五字母 + 空格 + ... 共 9 列）整段 dim、零 fg——单一稳定 span
      expect(grid.getCell(0, col)?.style?.dim).toBe(true);
      expect(grid.getCell(0, col)?.style?.fg).toBeUndefined();
    }
    line.setThinkingHeader('查看 ١٢-٣٤ 行');
    const grid2 = renderLine(line);
    expect(grid2.getCell(0, 2)?.style?.dim).toBe(true);
  });

  it('非 truecolor 整段静态 dim（三档阶梯退役——修前红：旧形 dim／无样式／bold 随相位升档）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p); // DEFAULT_THEME = 16 档——shimmer 缺席
    line.enterWorking();
    p.advance(1000); // 旧形相位 0.5 → 带心 bold
    const grid = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(grid.getCell(0, col)?.style?.dim).toBe(true);
      expect(grid.getCell(0, col)?.style?.bold).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.fg).toBeUndefined();
    }
  });

  it('【B-F2 修前红】truecolor 档探测缺席（如显式内置档不发 OSC 10/11）summary_shimmer 整段退静态 dim（不吃通用中性回退、不现暗底反色灰带）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    // 显式内置板 + truecolor + 无探测：theme.shimmer 有通用中性回退，但 summaryShimmer 缺席
    line.setTheme(resolveTheme(DARK_PALETTE, 'truecolor'));
    line.enterWorking();
    const at0 = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(at0.getCell(0, col)?.style).toEqual({ dim: true });
    }
    p.advance(1100); // 扫光窗内仍整段静态 dim（不现 #c0c0c0 / #808080 反色带）
    const at1100 = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(at1100.getCell(0, col)?.style).toEqual({ dim: true });
    }
    // 仅探测底在场但前景仍缺席（内置板 text=undefined 且无 OSC 10）同样退静态 dim
    line.setTheme(resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 }));
    const bgOnly = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(bgOnly.getCell(0, col)?.style).toEqual({ dim: true });
    }
    // 仅探测前景在场但无探测底同样退静态 dim
    line.setTheme(resolveTheme(DARK_PALETTE, 'truecolor', undefined, undefined, { r: 216, g: 222, b: 233 }));
    const fgOnly = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(fgOnly.getCell(0, col)?.style).toEqual({ dim: true });
    }
    // 探测前景 + 探测底双齐才扫光
    line.setTheme(
      resolveTheme(
        DARK_PALETTE,
        'truecolor',
        { r: 30, g: 30, b: 30 },
        { r: 30, g: 30, b: 30 },
        { r: 216, g: 222, b: 233 },
      ),
    );
    const both = renderLine(line);
    expect(both.getCell(0, 6)?.style?.fg).toBe(BASE);
  });

  it('【B-F3 修前红】goIdle / enterError 清 headerKey 与 headerSinceMs：跨回合再入同 header 0ms 仍处 600ms 起扫延迟（无带）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    renderLine(line); // 回合 1 首帧钉 headerSinceMs = 1000
    p.advance(8600); // 早已过 600ms 延迟
    line.goIdle();
    p.advance(500);
    line.enterWorking(); // 回合 2 再次「正在对话中」——第 0ms 须重新起 600ms 延迟（全半混 HALF）
    const r2At0 = renderLine(line);
    expect(HEADER_COLS.every((col) => r2At0.getCell(0, col)?.style?.fg === HALF)).toBe(true);
    // 经 enterError 离场后回合 3 同律
    p.advance(1100);
    expect(renderLine(line).getCell(0, 6)?.style?.fg).toBe(BASE); // 确认回合 2 已起扫
    line.enterError('失败');
    p.advance(500);
    line.enterWorking();
    const r3At0 = renderLine(line);
    expect(HEADER_COLS.every((col) => r3At0.getCell(0, col)?.style?.fg === HALF)).toBe(true);
  });

  it('动效门辖扫光：禁用形文案纯文本（零 dim/bold/fg）；态③ 例外保整段 dim（注⑩ 静态语义）', () => {
    const p = makeProviders();
    const line = shimmerLine(p);
    line.setAnimations(false);
    p.advance(1100);
    const grid = renderLine(line);
    for (const col of HEADER_COLS) {
      expect(grid.getCell(0, col)?.style?.dim).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.bold).toBeUndefined();
      expect(grid.getCell(0, col)?.style?.fg).toBeUndefined();
    }
    // 态③ 整段 dim 是降存在感静态语义非动效——门辖外保留
    line.enterRetry(1, 3, p.now() + 3_000);
    const grid2 = renderLine(line);
    expect(readRow(grid2, 0, 60)).toContain('重试中');
    for (const col of HEADER_COLS) expect(grid2.getCell(0, col)?.style?.dim).toBe(true);
  });
});

describe('TaskStatusLine 活动指示位三形（R21——Codex activity indicator 形）', () => {
  /** 真彩档主题（fg 可展 + 探测 bg 在场 → theme.shimmer 定值） */
  const truecolorTheme = (): ReturnType<typeof resolveTheme> =>
    resolveTheme(
      { ...DARK_PALETTE, colors: { ...DARK_PALETTE.colors, text: { r: 216, g: 222, b: 233 } } },
      'truecolor',
      { r: 30, g: 30, b: 30 },
    );

  it('非 truecolor 档：600ms `•` / `◦` dim 交替（修前红：旧形 braille 转轮帧）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking(); // 忙态起点 = now（1_000_000）
    // elapsed 0 → 段 0 偶 → `•` 默认前景（无 dim / 无 accent——对标来源 "•".into() 裸 Span）
    let grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('• 正在对话中');
    expect(grid.getCell(0, 0)?.grapheme).toBe('•');
    expect(grid.getCell(0, 0)?.style?.dim).toBeUndefined();
    expect(grid.getCell(0, 0)?.style?.fg).toBeUndefined();
    // 599ms 仍在偶段；600ms 翻奇段 → `◦` dim
    p.advance(599);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('•');
    p.advance(1);
    grid = renderLine(line);
    expect(grid.getCell(0, 0)?.grapheme).toBe('◦');
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true);
    // 1200ms 回偶段
    p.advance(600);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('•');
  });

  it('truecolor 档：微光 `•`——shimmer 混色 + 恒 bold（单字素扫光带：带外基色、带心向 bg 混 t×0.9）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setTheme(truecolorTheme());
    line.enterWorking();
    // 相位 0（now mod 2000 = 0 → pos 0 → dist 10 带外 t=0）：fg = base 恒 bold
    let grid = renderLine(line);
    expect(grid.getCell(0, 0)?.grapheme).toBe('•');
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style?.fg).toEqual(colorRgbOf(216, 222, 233));
    expect(grid.getCell(0, 0)?.style?.dim).toBeUndefined();
    // advance 1000 → phase 0.5 → pos 10.5 → dist 0.5 → t = 0.5(1+cos(0.1π)) ≈ 0.9755 → a ≈ 0.878
    p.advance(1000);
    grid = renderLine(line);
    expect(grid.getCell(0, 0)?.style?.fg).toEqual(colorRgbOf(53, 53, 55));
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
  });

  it('truecolor 档内置板（text 缺席）：缺省活动指示仍为微光 `•`（非 600ms 交替——Wave 1b 冷读闸甲-1 修前红）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setTheme(resolveTheme(DARK_PALETTE, 'truecolor'));
    line.enterWorking();
    // 推进 600ms：若退化为非真彩 600ms 交替会出 `◦` dim；微光形恒 `•` + bold + RGB fg
    p.advance(600);
    const grid = renderLine(line);
    expect(grid.getCell(0, 0)?.grapheme).toBe('•');
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(typeof grid.getCell(0, 0)?.style?.fg).toBe('string');
    expect(grid.getCell(0, 0)?.style?.dim).toBeUndefined();
  });

  it('goIdle 后直入态③（enterRetry）/ 态②（enterThinking / enterGenerating）：忙态起点缺席即补——推进 600ms 翻 `◦`（Wave 1b 冷读闸甲-3 修前红）', () => {
    // 复原态③（切焦往返 onRepaint: goIdle → enterRetry）
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.goIdle();
    line.enterRetry(1, 3, p.now() + 5_000);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('•');
    p.advance(600);
    const retryGrid = renderLine(line);
    expect(retryGrid.getCell(0, 0)?.grapheme).toBe('◦'); // 修前红：busySinceMs 仍 null，恒停在 `•`
    expect(retryGrid.getCell(0, 0)?.style?.dim).toBe(true);
    // 同律：goIdle → enterThinking / enterGenerating 亦补起点
    line.goIdle();
    line.enterThinking();
    p.advance(600);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('◦');
    line.goIdle();
    line.enterGenerating();
    p.advance(600);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('◦');
  });

  it('动效关：dim `•` 静态符——tick 零推帧零通知（静止回退，三档同形）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setTheme(truecolorTheme());
    line.enterWorking();
    line.setAnimations(false);
    const grid = renderLine(line);
    expect(grid.getCell(0, 0)?.grapheme).toBe('•');
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true);
    expect(grid.getCell(0, 0)?.style?.bold).toBeUndefined();
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(0);
  });

  it('braille 可选样式（setActivityIndicatorStyle——settings 键装配位）：accent 转轮帧按墙钟推导——tick 不推帧、32ms 节拍下 100ms 帧距不变（R77）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setActivityIndicatorStyle('braille');
    line.enterWorking(); // 忙态起点 = now
    let grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('⠋ 正在对话中');
    expect(grid.getCell(0, 0)?.style?.fg).toBe(DEFAULT_THEME.accent);
    // tick 只通知重绘、不推帧（修前红：旧形 tick 自增帧位——32ms 节拍下转轮快 2.5 倍）
    line.tick();
    grid = renderLine(line);
    expect(line.frame).toBe('⠋');
    expect(readRow(grid, 0, 40)).toBe('⠋ 正在对话中');
    // 墙钟推进 100ms → 第 2 帧；再过 3 个 32ms 节拍（96ms）仍在第 2 帧——帧距恒 100ms
    p.advance(100);
    grid = renderLine(line);
    expect(line.frame).toBe('⠙');
    expect(readRow(grid, 0, 40)).toBe('⠙ 正在对话中');
    for (let i = 0; i < 3; i++) {
      line.tick();
      p.advance(32);
    }
    expect(line.frame).toBe('⠙');
    p.advance(4); // 200ms 整 → 第 3 帧
    line.tick();
    expect(line.frame).toBe('⠹');
    // 换回缺省 bullet 样式：转轮退场
    line.setActivityIndicatorStyle('bullet');
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('•');
  });

  it('bullet 样式 tick：仍通知重绘（微光/闪烁相位随钟推进）但不推转轮帧', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(1);
    expect(line.frame).toBe('⠋');
  });

  it('忙态起点跨 retry 续入不清（整 run 口径——闪烁相位不跳）；goIdle/enterError 清起点', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    p.advance(600);
    line.enterRetry(1, 3, p.now() + 3_000);
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('◦'); // elapsed 600 仍奇段
    line.enterWorking(); // resumed 续入
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('◦');
    line.goIdle();
    line.enterWorking(); // 新 run：起点重钉 → elapsed 0 → `•`
    expect(renderLine(line).getCell(0, 0)?.grapheme).toBe('•');
  });
});

describe('TaskStatusLine', () => {
  it('闲态零高度缺席（measure 0 + render 零写出——不占固定区预算）', () => {
    const line = new TaskStatusLine(makeProviders());
    expect(line.measure(80)).toBe(0);
    expect(line.taskState).toBe('idle');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('');
  });

  it('态① 正在对话中：活动指示 + 基础文案 + 本轮段 + dim 括号段（速度段退役）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    expect(line.measure(80)).toBe(1);
    p.setElapsed(62_000);
    p.setTurnTokens('本轮 350');
    p.setHint('按 ESC 取消对话');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('• 正在对话中 · 本轮 350 (1m 02s · 按 ESC 取消对话)');
    // 速度段退役锁（注⑪⑦——任务行与收尾尾注双撤，速度面归行1 笔 3）
    expect(readRow(grid, 0, 60)).not.toContain('tok/s');
    // 文案段不着色；括号段 dim（文案宽 21 → '(' 落 col 23）
    expect(grid.getCell(0, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(0, 23)?.style.dim).toBe(true);
  });

  it('态① 工具段优先（⚙ 名 … 顶替基础文案）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setTool('grep');
    p.setElapsed(0);
    p.setHint('按 ESC 取消对话');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('• ⚙ grep … (0s · 按 ESC 取消对话)');
  });

  it('态② 细分：思考中（thinking 尾块）→ 生成中（text 尾块）+ 本轮段（注⑪⑦）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.enterThinking();
    p.setElapsed(2_000);
    p.setTurnTokens('本轮 120');
    p.setHint('按 ESC 取消对话');
    expect(line.taskState).toBe('thinking');
    expect(line.isBusy).toBe(true); // 双细分态皆忙（指示闸在开）
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('• 思考中 · 本轮 120 (2s · 按 ESC 取消对话)');
    // text 尾块到达 → 生成中（词面迁移一次、状态词随流相位走）
    line.enterGenerating();
    p.setTurnTokens('本轮 180');
    expect(line.taskState).toBe('generating');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 生成中 · 本轮 180 (2s · 按 ESC 取消对话)');
    expect(readRow(renderLine(line), 0, 60)).not.toContain('获取响应中'); // 旧词退役
  });

  it('态② 思考活状态头（挖掘 31 轮 [2]）：活头替位/缺席兜底/态迁移连清/同值零通知', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    let notified = 0;
    line.onChange = () => {
      notified += 1;
    };
    line.enterWorking();
    line.enterThinking();
    p.setElapsed(2_000);
    p.setTurnTokens('本轮 120');
    p.setHint('按 ESC 取消对话');
    // 活头在场替「思考中」（backend 已消毒单行化——组件零呈现知识）
    line.setThinkingHeader('解析用户意图');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 解析用户意图 · 本轮 120 (2s · 按 ESC 取消对话)');
    // 空串与 null 同缺席（setter 归一）——回兜底词面
    line.setThinkingHeader('');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 思考中 · 本轮 120 (2s · 按 ESC 取消对话)');
    line.setThinkingHeader('旧头');
    // 态迁移连清：enterGenerating 归位「生成中」+ 活头清（text 相位活头退场）
    line.enterGenerating();
    expect(readRow(renderLine(line), 0, 60)).toBe('• 生成中 · 本轮 120 (2s · 按 ESC 取消对话)');
    expect(readRow(renderLine(line), 0, 60)).not.toContain('旧头');
    // thinking 重入（enterThinking 重置——新段起步语义）→ 旧头不残留走兜底
    line.enterThinking();
    expect(readRow(renderLine(line), 0, 60)).toBe('• 思考中 · 本轮 120 (2s · 按 ESC 取消对话)');
    // enterWorking / enterError / goIdle 连清（工具段与终态不残留活头）
    line.setThinkingHeader('驻留头');
    line.enterWorking();
    line.setThinkingHeader('驻留头');
    line.enterError('超时');
    expect(readRow(renderLine(line), 0, 60)).not.toContain('驻留头');
    line.goIdle();
    // 同值零通知（同词零重绘律——流中逐 delta 重提、恒头一零重绘）
    const before = notified;
    line.enterThinking();
    const afterEnter = notified;
    line.setThinkingHeader('同一个头');
    line.setThinkingHeader('同一个头');
    expect(notified).toBe(afterEnter + 1); // 第二次同值零通知
    expect(afterEnter).toBe(before + 1); // enterThinking 自身一次通知
  });

  it('态③ 重试中：dim 整段 + 倒计时本地钟现算（绝对时刻律）+ 活动指示不停不闪 ✗', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    // nextAt = now + 3s（事件面只携绝对时刻——倒计时消费端渲染）
    line.enterRetry(2, 3, 1_000_000 + 3_000);
    p.setElapsed(8_000);
    p.setHint('按 ESC 取消对话');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('• 重试中 第 2/3 次 · 3s 后 (8s · 按 ESC 取消对话)');
    // 整段 dim（活动指示不停——仅文案降存在感）；本轮段缺席（态③ 由倒计时顶替）
    expect(grid.getCell(0, 2)?.style.dim).toBe(true);
    expect(readRow(grid, 0, 60)).not.toContain('✗');
    // 倒计时随本地钟推进（渲染期现算——同窗重渲随动）
    p.advance(2_500);
    const grid2 = renderLine(line);
    expect(readRow(grid2, 0, 60)).toContain('1s 后');
    // 窗尽 clamp 0s（resumed 事件随后续到达）
    p.advance(1_000);
    expect(readRow(renderLine(line), 0, 60)).toContain('0s 后');
    // 活动指示仍在（退避窗内忙态闸在开——tick 通知重绘）
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(1);
  });

  it('【R81 修前红】态③携因：enterRetry(2, 3, nextAt, reason) → `⚠ 原因 · 重试中 第 n/N 次 · Ns 后`——⚠ 与原因段 dim、原因缺席兜底现行形', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.enterRetry(2, 3, 1_000_000 + 3_000, 'rate limited');
    p.setElapsed(8_000);
    p.setHint('按 ESC 取消对话');
    const grid = renderLine(line, 70);
    expect(readRow(grid, 0, 70)).toBe('• ⚠ rate limited · 重试中 第 2/3 次 · 3s 后 (8s · 按 ESC 取消对话)');
    // ⚠ 与原因段 dim（非真彩档 header 亦整段 dim——R77）；无 ✗
    for (let col = 2; col < 18; col++) expect(grid.getCell(0, col)?.style?.dim).toBe(true);
    expect(readRow(grid, 0, 70)).not.toContain('✗');
    // 空白原因 = 缺席兜底现行形
    line.enterRetry(2, 3, 1_000_000 + 3_000, '   ');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 重试中 第 2/3 次 · 3s 后 (8s · 按 ESC 取消对话)');
  });

  it('【R81】让位律：窄宽下倒计时段先让、原因段保真；再窄原因段帽截断、header 核心词保整', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterRetry(2, 3, 1_000_000 + 3_000, 'rate limited');
    p.setElapsed(8_000);
    p.setHint('按 ESC 取消对话');
    const paren = ' (8s · 按 ESC 取消对话)';
    const header = '重试中 第 2/3 次';
    // 宽 = 指示 2 + 原因段 + header + 括号段：倒计时 ` · 3s 后` 让位、括号段与原因段保真
    const keepParen = 2 + stringWidth('⚠ rate limited · ') + stringWidth(header) + stringWidth(paren);
    const g1 = renderLine(line, keepParen);
    expect(readRow(g1, 0, keepParen)).toBe(`• ⚠ rate limited · ${header}${paren}`);
    expect(readRow(g1, 0, keepParen)).not.toContain('s 后');
    // 宽 = 指示 2 + 原因段 + header：括号段整段退场、原因与 header 仍完整
    const bare = 2 + stringWidth('⚠ rate limited · ') + stringWidth(header);
    expect(readRow(renderLine(line, bare), 0, bare)).toBe(`• ⚠ rate limited · ${header}`);
    // 再窄 3 列：header 核心词保整、原因段经 ellipsize 帽截断（`ra…`）
    const tight = bare - stringWidth('rate limited') + 3;
    expect(readRow(renderLine(line, tight), 0, tight)).toBe(`• ⚠ ra… · ${header}`);
    // 宽到连 ⚠ · header 都装不下 → 整段 ellipsize（含 …）
    const tiny = 2 + stringWidth(header) + 1;
    const tinyRow = readRow(renderLine(line, tiny), 0, tiny);
    expect(tinyRow).toContain('…');
    expect(stringWidth(tinyRow)).toBeLessThanOrEqual(tiny);
  });

  it('【R81】resumed 续入清原因（enterWorking 连清）——再次 enterRetry 无因不残留陈因', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.enterRetry(1, 3, p.now() + 3_000, '第一次的原因');
    expect(readRow(renderLine(line), 0, 60)).toContain('第一次的原因');
    line.enterWorking(); // retry_wait_end resumed
    line.enterRetry(2, 3, p.now() + 3_000);
    expect(readRow(renderLine(line), 0, 60)).not.toContain('第一次的原因');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 重试中 第 2/3 次 · 3s 后');
  });

  it('态④ 错误终态：红 ✗ 无活动指示无括号（用量归 footer 尾注——速度段已退役）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.enterError();
    p.setElapsed(5_000);
    p.setTurnTokens('本轮 90');
    p.setHint('按 ESC 取消对话');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('✗ 失败');
    expect(grid.getCell(0, 0)?.style?.fg).toBe(DEFAULT_THEME.error);
    // 终态不推帧（指示闸关闭）
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(0);
    expect(line.isBusy).toBe(false);
  });

  it('【主题 × 状态合流批修前红】态④ 走 status 单源工厂 Failure 档：error 键 + 恒 bold（07 篇 L196 符号册「件 12 态④」✗ 词条 + L207「status 消费位恒 bold」）；自定义板 error 覆写随行', () => {
    // 修前：errorStyle = `{ fg: error }` 无 bold——本锁红
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterError('超时');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('✗ 失败 · 超时');
    expect(grid.getCell(0, 0)?.style).toEqual({ fg: DEFAULT_THEME.error, bold: true });
    expect(grid.getCell(0, 1)?.style).toEqual({ fg: DEFAULT_THEME.error, bold: true }); // 整行同一样式
    const custom = resolveTheme(overlayBoard(DARK_PALETTE, { error: { r: 4, g: 5, b: 6 } }), 'truecolor');
    expect(custom.warning).toBeDefined();
    line.setTheme(custom);
    line.enterError();
    expect(renderLine(line).getCell(0, 0)?.style).toEqual({ fg: colorRgb('#040506'), bold: true });
  });

  it('态③ ⚠ 与原因段维持 dim 不换 warning 色（07 篇 L271 态③着色句 R82 加注「可按警告语义着位」为许可非律——合流批取舍：规范写 dim 就维持 dim）', () => {
    // 真彩板 warning 键在场——⚠ 与原因段仍 dim 无 fg（不按「警告语义」自行改色）
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setTheme(resolveTheme(DARK_PALETTE, 'truecolor'));
    line.enterRetry(2, 3, p.now() + 3_000, 'rate limited');
    const grid = renderLine(line);
    expect(readRow(grid, 0, 60)).toBe('• ⚠ rate limited · 重试中 第 2/3 次 · 3s 后');
    expect(grid.getCell(0, 2)?.style).toEqual({ dim: true }); // ⚠ 格（指示 1 列 + 间隔 1 列起）
    expect(grid.getCell(0, 4)?.style).toEqual({ dim: true }); // 原因段首字
  });

  it('段缺席缩位：无起点耗时 → 仅提示；本轮缺席 → 无段；双缺席 → 无括号', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    p.setHint('按 ESC 取消对话');
    // 切焦中途附着形：无 runStartedAt——耗时段诚实缺席、提示段仍显
    expect(readRow(renderLine(line), 0, 40)).toBe('• 正在对话中 (按 ESC 取消对话)');
    // 提示也缺席（防御形）——整括号退场
    p.setHint('');
    expect(readRow(renderLine(line), 0, 40)).toBe('• 正在对话中');
    // 耗时在场提示缺席 → 括号只括耗时
    p.setElapsed(120_000);
    expect(readRow(renderLine(line), 0, 40)).toBe('• 正在对话中 (2m 00s)');
  });

  it('超宽让位：文案段截断加省略号；括号段装不下整段退场（不截半括号）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setTool('超长工具名 ABCDEF');
    p.setElapsed(5_000);
    p.setHint('按 ESC 取消对话');
    // 宽 20：括号段「 (5s · 按 ESC 取消对话)」宽 23 > 剩余 18 → 整段退场，
    // 文案段独享 18 列预算——截断加省略号、不越帽
    const grid = renderLine(line, 20);
    const text = readRow(grid, 0, 20);
    expect(text).toContain('…');
    expect(text).not.toContain('ABCDEF'); // 截断不越帽
    expect(text).not.toContain('取消对话'); // 括号段整段退场（非截半）
  });

  it('goIdle 离场 + 状态迁移通知面（onChange 触发重绘请求）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.enterWorking();
    line.setTool('grep');
    line.goIdle();
    expect(line.measure(80)).toBe(0);
    expect(changes).toBe(3);
    // 再入工作态工具名已清（离场连清）
    line.enterWorking();
    const grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('• 正在对话中');
  });

  it('动效门禁用形（挖掘 35 轮 B2+B4）：指示位退 • dim 静态符 + tick 零推帧零通知（静止回退）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    p.setElapsed(62_000);
    line.setAnimations(false);
    const grid = renderLine(line);
    // 行首 • 静态符 dim（非 braille 帧、非闪烁）；文案照常在场
    expect(readRow(grid, 0, 60)).toBe('• 正在对话中 (1m 02s)');
    expect(grid.getCell(0, 0)?.style.dim).toBe(true);
    expect(grid.getCell(0, 0)?.style.fg).toBeUndefined();
    // tick 零推帧零通知（禁用形忙态不自重排——态变/供数变才触重绘）
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    const frameBefore = line.frame;
    line.tick();
    expect(changes).toBe(0);
    expect(line.frame).toBe(frameBefore);
    // 恢复启用形：tick 通知回归（门可逆——运行期换装同源）；指示回缺省 bullet 闪烁档
    line.setAnimations(true);
    line.tick();
    expect(changes).toBe(1);
    const grid2 = renderLine(line);
    expect(readRow(grid2, 0, 40)).toBe('• 正在对话中 (1m 02s)'); // elapsed 供数仍在（62s）
    expect(grid2.getCell(0, 0)?.style.dim).toBeUndefined();
  });
});

describe('R80 流式尾在场隐藏律（07 §4.1 L219 批注——measure 三态单元锁）', () => {
  it('流式尾在场 → 量高 0 零写出（纯思考期在场量高 1）；endStream 无 tool_call 挂「待恢复」位仍隐藏', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.enterThinking();
    expect(line.measure(80)).toBe(1); // 纯思考期——状态行在场显活头
    line.setStreamTailHidden(true); // 文本尾行落屏
    expect(line.measure(80)).toBe(0);
    expect(readRow(renderLine(line), 0, 60)).toBe('');
    // message_end 摘槽：本消息零 tool_call ∧ 排队空 → 态① 但保持隐藏（待恢复位——由下一事件分诊）
    line.endStream(false);
    expect(line.taskState).toBe('working');
    expect(line.measure(80)).toBe(0);
    // 下一事件分诊：tool_execution_start（setTool 非空）→ 恢复态①可见
    line.setTool('搜索');
    expect(line.measure(80)).toBe(1);
    expect(readRow(renderLine(line), 0, 60)).toContain('搜索');
  });

  it('message_end 携 tool_call → 立即恢复态①量高 1；retry_wait_start / enterError 强制可见；tick 隐藏期零通知', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterThinking();
    line.setStreamTailHidden(true);
    expect(line.measure(80)).toBe(0);
    line.endStream(true); // tool_call ∨ 排队非空
    expect(line.measure(80)).toBe(1);
    expect(readRow(renderLine(line), 0, 60)).toContain('正在对话中');
    // 隐藏期 tick 零重绘（量高 0——帧无可见变化）
    line.enterGenerating();
    line.setStreamTailHidden(true);
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(0);
    // retry_wait_start 强制可见
    line.enterRetry(1, 3, p.now() + 3_000);
    expect(line.measure(80)).toBe(1);
    // 隐藏 → agent_end failed 期强制可见（setStreamTailHidden(false)）
    line.enterGenerating();
    line.setStreamTailHidden(true);
    line.setStreamTailHidden(false);
    expect(line.measure(80)).toBe(1);
    // enterError / goIdle / enterThinking 连清隐藏位
    line.setStreamTailHidden(true);
    line.enterError('超时');
    expect(line.measure(80)).toBe(1);
    line.enterGenerating();
    line.setStreamTailHidden(true);
    line.goIdle();
    expect(line.measure(80)).toBe(0); // idle——非隐藏位所致
    line.enterThinking();
    expect(line.measure(80)).toBe(1);
  });
});

/** 多行渲染（详情行断言面——高度随 measure 取；未写格按空格） */
function renderRows(line: TaskStatusLine, width: number, height?: number): CellGrid {
  const rows = height ?? Math.max(1, line.measure(width));
  const grid = new CellGrid(width, rows);
  line.render(grid, { row: 0, col: 0, width, height: rows });
  return grid;
}

describe('R78 状态详情行（07 篇 L271 批注——`  └ ` 首行 + 4 空格续行、按词折、帽 3 行末行 …）', () => {
  it('【修前红】detailsText 非空时 measure = 1 + min(行数, 3)；null 零占行', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    expect(line.measure(40)).toBe(1); // null 零占行
    line.setDetailsText('短句');
    expect(line.measure(40)).toBe(2);
    // 40 列（内容宽 36）：30 字（60 列）折 2 行 → 3；超长句折 ≥3 行 → 钳 4
    line.setDetailsText('先读取配置文件再核对迁移脚本与数据库连接串的取值是否一致然后');
    expect(line.measure(40)).toBe(3);
    line.setDetailsText(
      Array.from({ length: 12 }, (_, i) => `第${i + 1}个步骤需要仔细核对每一个细节才可以继续推进`).join(' '),
    );
    expect(line.measure(40)).toBe(1 + STATUS_DETAILS_MAX_LINES);
    line.setDetailsText(null);
    expect(line.measure(40)).toBe(1);
  });

  it('首行前缀 `  └ ` dim、续行 4 空格 dim、正文 dim；行数随 measure', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setDetailsText('先读取配置文件再核对迁移脚本与数据库连接串的取值是否一致然后');
    const grid = renderRows(line, 40);
    expect(grid.rows).toBe(3);
    const row1 = readRow(grid, 1, 40);
    const row2 = readRow(grid, 2, 40);
    expect(row1.startsWith(`${STATUS_DETAILS_PREFIX_FIRST}先读取配置文件`)).toBe(true);
    expect(row2.startsWith(STATUS_DETAILS_PREFIX_REST)).toBe(true);
    for (let col = 0; col < 4; col++) {
      expect(grid.getCell(1, col)?.style?.dim).toBe(true);
      expect(grid.getCell(2, col)?.style?.dim).toBe(true);
    }
    expect(grid.getCell(1, 4)?.style?.dim).toBe(true); // 正文 dim
    expect(grid.getCell(2, 4)?.style?.dim).toBe(true);
    // 续行内容 = 拘留在值列（4 列）起——不悬挂
    expect(row2.slice(4).trim()).not.toBe('');
  });

  it('40 列长句折多行且 ≤ 3 行、末行 `…`（帽 = STATUS_DETAILS_MAX_LINES）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setDetailsText(
      Array.from({ length: 12 }, (_, i) => `第${i + 1}个步骤需要仔细核对每一个细节才可以继续推进`).join(' '),
    );
    const grid = renderRows(line, 40);
    expect(grid.rows).toBe(1 + STATUS_DETAILS_MAX_LINES);
    const last = readRow(grid, STATUS_DETAILS_MAX_LINES, 40);
    expect(last.startsWith(STATUS_DETAILS_PREFIX_REST)).toBe(true);
    expect(last.endsWith('…')).toBe(true);
    expect(stringWidth(last)).toBeLessThanOrEqual(40);
    // 不越帽：第 4 详情行不存在
    expect(line.measure(40)).toBe(1 + STATUS_DETAILS_MAX_LINES);
  });

  it('同值零通知 + 态迁移连清（enterWorking／enterThinking／enterGenerating／enterRetry／endStream／goIdle）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    let notified = 0;
    line.onChange = () => {
      notified += 1;
    };
    line.enterWorking();
    const before = notified;
    line.setDetailsText('详情');
    expect(notified).toBe(before + 1);
    line.setDetailsText('详情');
    expect(notified).toBe(before + 1); // 同值零通知
    line.setDetailsText('   ');
    expect(line.measure(40)).toBe(1); // 空白归一缺席
    line.setDetailsText('详情');
    line.enterGenerating();
    expect(line.measure(40)).toBe(1);
    line.setDetailsText('详情');
    line.enterRetry(1, 3, p.now() + 3_000);
    expect(line.measure(40)).toBe(1);
    line.setDetailsText('详情');
    line.endStream(false);
    line.setStreamTailHidden(false);
    expect(line.measure(40)).toBe(1);
  });

  it('行尾内联消息位 `(…) · msg` dim；装不下同行时转 `  └ ` 另起一行（measure +1）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    p.setElapsed(62_000);
    p.setHint('按 ESC 取消对话');
    line.setInlineMessage('正在等待后台任务');
    // 宽 60：同行可容 → `• 正在对话中 (1m 02s · 按 ESC 取消对话) · 正在等待后台任务`（39 + 19 = 58 ≤ 60）
    expect(line.measure(60)).toBe(1);
    const grid = renderLine(line, 60);
    expect(readRow(grid, 0, 60)).toBe('• 正在对话中 (1m 02s · 按 ESC 取消对话) · 正在等待后台任务');
    expect(grid.getCell(0, 39)?.style?.dim).toBe(true); // ` · ` 起位 dim（header 10 + 括号 27 + 起列 2）
    expect(grid.getCell(0, 45)?.style?.dim).toBe(true);
    // 宽 44：header + 括号 39 列装得下、消息同行装不下 → 另起 `  └ ` 行、同行无消息
    expect(line.measure(44)).toBe(2);
    const grid2 = renderRows(line, 44);
    expect(readRow(grid2, 0, 44)).toBe('• 正在对话中 (1m 02s · 按 ESC 取消对话)');
    expect(readRow(grid2, 1, 44)).toBe('  └ 正在等待后台任务');
    expect(grid2.getCell(1, 0)?.style?.dim).toBe(true);
    // 窄到连 `  └ ` 前缀都放不下（宽 ≤ 前缀 4 列）→ 消息整段退场不溢出
    expect(line.measure(4)).toBe(1);
    line.setInlineMessage(null);
    expect(line.measure(44)).toBe(1);
  });

  it('region 高度不足时详情行不越界（只给 1 行——固定区布局按 measure 给行前的不越界形）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setDetailsText('详情一行');
    const grid = new CellGrid(40, 1);
    line.render(grid, { row: 0, col: 0, width: 40, height: 1 });
    expect(readRow(grid, 0, 40)).toBe('• 正在对话中');
    expect(line.measure(40)).toBe(2); // 量高诚实——布局须按此给行
  });
});

describe('R79 第五态「压缩中」与守恒律（07 篇 L271 批注——Codex compaction.rs 同位）', () => {
  it('enterCompacting 后 measure 2 且文案含「正在压缩上下文」、括号段只括耗时、计时起点 = 注入时刻、闲态也可入', () => {
    const p = makeProviders(); // now = 1_000_000
    const line = new TaskStatusLine(p);
    p.setHint('按 ESC 取消对话');
    line.enterCompacting(1_000_000 - 5_000); // 压缩起点 = 5s 前（事件时刻）
    expect(line.taskState).toBe('compacting');
    expect(line.isBusy).toBe(true);
    expect(line.measure(60)).toBe(2); // header + 进度详情（恒单行）
    const grid = renderRows(line, 60);
    // 括号段耗时自压缩起点独立计时（5s），不读 run 耗时供数器；压缩不可取消——
    // 中断提示对态⑤不咨询（v16 翻档：去「按 esc 取消对话」）
    expect(readRow(grid, 0, 60)).toBe('• 正在压缩上下文 (5s)');
    // 无进度视图 = 防御形：不定形条纹 + 阶段词（不造比率；条纹相位按 5s 起算位移）
    expect(readRow(grid, 1, 60)).toBe(`  └ [${'░█░░'.repeat(5)}] 生成摘要`);
    p.advance(3_000);
    expect(readRow(renderRows(line, 60), 0, 60)).toContain('(8s)');
  });

  it('守恒律：压缩在场时 enterWorking／enterThinking／enterGenerating／enterRetry／setTool／流式隐藏位 不改头，enterError 覆盖', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterCompacting();
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.enterWorking();
    line.enterThinking();
    line.enterGenerating();
    line.enterRetry(1, 3, p.now() + 3_000, 'x');
    line.setTool('grep');
    line.setThinkingHeader('活头');
    line.setDetailsText('外部详情');
    line.setStreamTailHidden(true);
    expect(line.taskState).toBe('compacting');
    expect(changes).toBe(0); // 守恒——零改写零通知
    expect(line.measure(60)).toBe(2);
    const grid = renderRows(line, 60);
    expect(readRow(grid, 0, 60)).toContain('正在压缩上下文');
    expect(readRow(grid, 1, 60)).toBe(`  └ [${'█░░░'.repeat(5)}] 生成摘要`);
    // 终态④不被压缩头覆盖——enterError 覆盖
    line.enterError('压缩失败');
    expect(line.taskState).toBe('error');
    expect(readRow(renderLine(line), 0, 60)).toBe('✗ 失败 · 压缩失败');
  });

  it('结束 goIdle + onChange 恰一次；结束后态①②③ 恢复可写', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterCompacting();
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.goIdle();
    expect(changes).toBe(1);
    expect(line.measure(60)).toBe(0);
    line.enterWorking();
    expect(line.taskState).toBe('working');
    expect(readRow(renderLine(line), 0, 60)).toBe('• 正在对话中');
  });
});

describe('态⑤ 压缩进度呈现律（v16——07 篇 L271 批注 ⑤⑥ 组件半边）', () => {
  /** 确定形视图夹具（缺省 3.2K / 12K → 27%） */
  const V = (over: Record<string, unknown> = {}) =>
    ({
      startedAt: 1_000_000,
      phase: 'active',
      determinate: true,
      reachedRatio: 0.27,
      doneArrivedAt: null,
      r0: null,
      generatedChars: 3_200,
      targetChars: 12_000,
      ...over,
    }) as Parameters<TaskStatusLine['setCompactionProgress']>[0];
  const FULL_BAR = `[${'█'.repeat(20)}]`;

  it('确定形详情行逐字（20 格、Math.round 格数、定宽已产出、量纲「字」）与括号段只括耗时', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    p.setHint('按 ESC 取消对话');
    line.setCompactionProgress(V({ startedAt: p.now() - 12_000 }));
    expect(line.measure(60)).toBe(2);
    const grid = renderRows(line, 60);
    expect(readRow(grid, 0, 60)).toBe('• 正在压缩上下文 (12s)'); // 无中断提示
    expect(readRow(grid, 1, 60)).toBe('  └ [█████░░░░░░░░░░░░░░░] 生成摘要 ·  3.2K / 12K 字');
  });

  it('不定形 → 首枚增量帧转确定形：显示比率自 0 起缓动（同拍 0 格），读数即落', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V({ determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null }));
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ [${'█░░░'.repeat(5)}] 生成摘要`);
    p.advance(32);
    line.setCompactionProgress(V({ reachedRatio: 0.02, generatedChars: 240 }));
    // 锚点 = 迁移前显示值 0；32ms 后仍不足半格 → 0 格（自 0 起缓动，不跳 1 格）
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ [${'░'.repeat(20)}] 生成摘要 · 240 / 12K 字`);
    // 达到 27% 帧后远拍趋近：3.2K / 12K ≈ 27% → 5 格（Math.round(5.4)）
    p.advance(32);
    line.setCompactionProgress(V());
    p.advance(10_000);
    expect(readRow(renderRows(line, 60), 1, 60)).toBe('  └ [█████░░░░░░░░░░░░░░░] 生成摘要 ·  3.2K / 12K 字');
  });

  it('active → closing 迁移拍文本逐字相同（显示比率连续——变异锚：迁移拍重置为已达比率即红）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V({ reachedRatio: 0.95, generatedChars: 11_400 }));
    p.advance(32); // 缓动滞后拍（远未贴顶）
    const before = readRow(renderRows(line, 60), 1, 60);
    line.setCompactionProgress(V({ phase: 'closing', reachedRatio: 0.95, generatedChars: 11_400 }));
    const after = readRow(renderRows(line, 60), 1, 60);
    expect(after).toBe(before);
    expect(after).not.toContain(FULL_BAR); // 迁移拍未跳满
  });

  it('done 拍采样返回值 = 迁移前显示比率（无上跳）；扫满在缓动延后上限前到满；读数定格', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    // 入态不定形 → 首枚增量帧 27%（锚 0）→ 缓动滞后拍后 done
    line.setCompactionProgress(V({ determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null }));
    p.advance(32);
    line.setCompactionProgress(V());
    p.advance(288);
    const before = readRow(renderRows(line, 60), 1, 60);
    const sampled = line.setCompactionProgress(V({ phase: 'easing', doneArrivedAt: p.now() }));
    // 迁移拍：渲染文本逐字连续（`easing` 自 r0 = 采样值扫满）
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(before);
    expect(sampled).toBeGreaterThan(0);
    expect(sampled).toBeLessThan(0.27);
    // 上限常量 − 一个 32ms 帧距：已满格；读数定格末枚增量帧值
    p.advance(COMPACTION_SETTLE_MAX_MS - 32);
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ ${FULL_BAR} 生成摘要 ·  3.2K / 12K 字`);
  });

  it('done 到达拍仍不定形：转确定形自空格扫满、读数段缺席', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V({ determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null }));
    p.advance(64);
    line.setCompactionProgress(
      V({
        phase: 'easing',
        determinate: false,
        reachedRatio: 0,
        generatedChars: null,
        targetChars: null,
        doneArrivedAt: p.now(),
      }),
    );
    // done 拍：确定形条形自 0 格起
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ [${'░'.repeat(20)}] 生成摘要`);
    p.advance(COMPACTION_SETTLE_MAX_MS - 32);
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ ${FULL_BAR} 生成摘要`);
  });

  it('动效关：逐档跳变（确定形即显已达比率）、不定形条形段缺席、done 即满', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setAnimations(false);
    line.setCompactionProgress(V({ determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null }));
    expect(readRow(renderRows(line, 60), 1, 60)).toBe('  └ 生成摘要');
    line.setCompactionProgress(V());
    expect(readRow(renderRows(line, 60), 1, 60)).toBe('  └ [█████░░░░░░░░░░░░░░░] 生成摘要 ·  3.2K / 12K 字');
    p.advance(32);
    line.setCompactionProgress(V({ phase: 'easing', doneArrivedAt: p.now() }));
    expect(readRow(renderRows(line, 60), 1, 60)).toBe(`  └ ${FULL_BAR} 生成摘要 ·  3.2K / 12K 字`);
  });

  it('量高恒 2 与详情恒单行：屏宽 5–160 × 两形 × 两相位（active/easing）× 动效开关（批量断言）；width ≤ 4 守卫形量高 1', () => {
    // 屏宽全量（非采样档）：5–160 逐宽断言——量高恒 2、详情行恒单行且以 `  └ ` 前缀在位
    const widths = Array.from({ length: 156 }, (_, i) => i + 5);
    for (const animations of [true, false]) {
      for (const determinate of [true, false]) {
        for (const phase of ['active', 'easing'] as const) {
          const p = makeProviders();
          const line = new TaskStatusLine(p);
          line.setAnimations(animations);
          const shape = determinate
            ? {}
            : { determinate: false, reachedRatio: 0, generatedChars: null, targetChars: null };
          // easing 相位（done 后缓动收尾）同锁量高恒 2——条形扫满态不破详情行单行律
          line.setCompactionProgress(
            phase === 'easing' ? V({ ...shape, phase: 'easing', doneArrivedAt: p.now(), r0: 0 }) : V(shape),
          );
          for (const width of widths) {
            expect(line.measure(width)).toBe(2);
            const grid = renderRows(line, width);
            expect(grid.rows).toBe(2);
            // 详情行以 `  └ ` 前缀在位且恒单行（让位梯收口——不折第二行）
            expect(readRow(grid, 1, width).startsWith('  └ ')).toBe(true);
            expect(stringWidth(readRow(grid, 1, width))).toBeLessThanOrEqual(width);
          }
          expect(line.measure(4)).toBe(1); // 屏宽下界 = 5 的守卫形（前缀 4 列 + 至少 1 列）
          expect(line.measure(0)).toBe(0);
        }
      }
    }
  });

  it('态⑤ 内联溢出行不受理：内联消息同行装不下即整段缺席、量高恒 2（对照：态① 溢出行 +1 量高 2）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V());
    line.setInlineMessage('正在等待后台任务');
    // 宽 30：头行（`• 正在压缩上下文 (0s)` ≈ 21 列）+ 内联消息（≈ 19 列）装不下——
    // 修前形会另起 `  └ ` 溢出行改写量高（3）；态⑤ 同律思考相位：溢出行整段缺席
    expect(line.measure(30)).toBe(2);
    const grid = renderRows(line, 30);
    expect(grid.rows).toBe(2);
    expect(readRow(grid, 0, 30)).not.toContain('正在等待后台任务');
    // 详情行仍在位（进度读数，而非内联溢出行）
    expect(readRow(grid, 1, 30).startsWith('  └ ')).toBe(true);
    expect(readRow(grid, 1, 30)).toContain('生成摘要');
    // 对照：态① 同供数溢出行在场（量高 2 = 头行 + 溢出行；自证断言不空转）
    line.enterGenerating();
    line.setInlineMessage(null);
    line.enterWorking();
    line.setInlineMessage('正在等待后台任务');
    expect(line.measure(30)).toBe(2);
  });

  it('推帧：动效开下态⑤逐拍通知（缓动 / 条纹驱动）；动效关零通知（秒针拍由后端定时器承载）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V());
    let changes = 0;
    line.onChange = () => {
      changes += 1;
    };
    line.tick();
    expect(changes).toBe(1);
    line.setAnimations(false);
    line.tick();
    expect(changes).toBe(1); // 动效关早退——秒针拍不在组件 tick
  });

  it('换装：新件视图使计时与条形自新件起算（旧件锚点不承接）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setCompactionProgress(V({ startedAt: p.now() - 30_000, reachedRatio: 0.9, generatedChars: 10_800 }));
    p.advance(60_000);
    // 新件：同一 now，startedAt 不同 → 入场（括号耗时自新件起点；条形取新件已达比率）
    const startedAt = p.now();
    line.setCompactionProgress(V({ startedAt, reachedRatio: 0.15, generatedChars: 1_800 }));
    const grid = renderRows(line, 60);
    expect(readRow(grid, 0, 60)).toBe('• 正在压缩上下文 (0s)');
    expect(readRow(grid, 1, 60)).toBe('  └ [███░░░░░░░░░░░░░░░░░] 生成摘要 ·  1.8K / 12K 字');
  });
});

describe('思考相位任务行稳定呈现律（07 篇 L271 批注 2026-12-09——量高恒一 / 活头先让两判据）', () => {
  const TRAILER = ' · 本轮 120';
  const PAREN = ' (1m 02s · 按 ESC 取消对话)';
  const H = 16; // 活头保段余量（件内常量 THINKING_HEADER_KEEP_COLS 的规范值）
  const w = stringWidth;

  /** 思考相位速构：活头在场 + 计时 + 本轮段 + 中断提示（各段按需覆写成缺席 / 他形） */
  function thinkingLine(
    header: string,
    over: { turnTokens?: string; elapsed?: number | null; hint?: string } = {},
  ): { line: TaskStatusLine; p: ReturnType<typeof makeProviders> } {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterThinking();
    p.setElapsed(over.elapsed === undefined ? 62_000 : over.elapsed);
    p.setTurnTokens(over.turnTokens === undefined ? '本轮 120' : over.turnTokens);
    p.setHint(over.hint === undefined ? '按 ESC 取消对话' : over.hint);
    line.setThinkingHeader(header);
    return { line, p };
  }

  /** 律三两判据的规范字面参考实现（批注 ④ (a)(b)(c) 逐条转写——差分对拍基准） */
  function specRow(header: string, trailer: string, paren: string, width: number): string {
    const avail = Math.max(0, width - 2);
    const keepRoom = Math.min(H, w(header));
    const keepParen = avail - w(paren) >= keepRoom;
    const keepTrailer = avail - w(trailer) - (keepParen ? w(paren) : 0) >= keepRoom;
    const room = avail - (keepParen ? w(paren) : 0) - (keepTrailer ? w(trailer) : 0);
    return `• ${ellipsize(header, room)}${keepTrailer ? trailer : ''}${keepParen ? paren : ''}`;
  }

  /**
   * 修前让位链参考实现（四级：全装 → 尾段先让 → 括号段退场尾段保留 → 活头独占 ellipsize、
   * 尾段让）——律三「活头显示宽 ≤ H 时逐字等价」推论的对拍基准（按修前 `layout()` 字面手写；
   * 末级取规范语义「括号与尾段皆让」，现码该级漏清尾段的残片另锁）。
   */
  function legacyRow(header: string, trailer: string, paren: string, width: number): string {
    const avail = Math.max(0, width - 2);
    const total = (segs: string[]): number => segs.reduce((sum, seg) => sum + w(seg), 0);
    if (total([header, trailer, paren]) <= avail) return `• ${header}${trailer}${paren}`;
    if (total([header, paren]) <= avail) return `• ${header}${paren}`;
    if (total([header, trailer]) <= avail) return `• ${header}${trailer}`;
    return `• ${ellipsize(header, avail)}`;
  }

  const rowOf = (line: TaskStatusLine, width: number): string => readRow(renderLine(line, width), 0, width);

  /** 布局判定的私有读取面（measure 与 render 的单源 `layout()`——白盒直读） */
  interface LayoutLike {
    readonly leading: string;
    readonly header: string;
    readonly trailer: string;
    readonly paren: string;
    readonly inline: string;
    readonly overflowLine: string | null;
    readonly details: readonly string[];
  }

  it('【修前红·律一】思考相位详情行不受理：setDetailsText 供数后量高仍 1、无 `  └ `、零通知；出相位无陈详情复现；态① 同供数量高 2（对照）', () => {
    const { line } = thinkingLine('先看配置');
    let notified = 0;
    line.onChange = () => {
      notified += 1;
    };
    line.setDetailsText('然后核对迁移脚本');
    expect(line.measure(60)).toBe(1);
    const grid = renderRows(line, 60);
    expect(grid.rows).toBe(1);
    expect(readRow(grid, 0, 60)).toBe('• 先看配置 · 本轮 120 (1m 02s · 按 ESC 取消对话)');
    expect(notified).toBe(0); // 不存不留零通知
    // 「不存」直读位：供数被拒后详情位仍为空（态迁移连清对此断言不敏感——此处才是「不存」的锁）
    expect((line as unknown as { detailsText: string | null }).detailsText).toBeNull();
    // 纵深防御（layout 闸）：绕过 setter 直写详情——量高单源处仍不出行
    // （与 setDetailsText 闸互为兜底；直写形本身由文末态① 对照自证——私有字段改名重构不空转）
    (line as unknown as { detailsText: string | null }).detailsText = '绕过 setter 的详情';
    expect(line.measure(60)).toBe(1);
    expect(readRow(renderRows(line, 60), 0, 60)).toBe('• 先看配置 · 本轮 120 (1m 02s · 按 ESC 取消对话)');
    (line as unknown as { detailsText: string | null }).detailsText = null;
    // 思考相位供数后出相位：态迁移连清详情——量高 1、无 `  └ `（enterGenerating / enterWorking 两形）
    line.setDetailsText('思考相位供数');
    line.enterGenerating();
    expect(line.measure(60)).toBe(1);
    expect(readRow(renderRows(line, 60), 0, 60)).not.toContain('  └ ');
    line.enterThinking();
    line.setDetailsText('思考相位供数');
    line.enterWorking();
    expect(line.measure(60)).toBe(1);
    expect(readRow(renderRows(line, 60), 0, 60)).not.toContain('  └ ');
    // enterWorking 自身清详情：态① 带详情 → enterWorking（重入态①）——量高 1
    line.setDetailsText('态① 的详情');
    expect(line.measure(60)).toBe(2);
    line.enterWorking();
    expect(line.measure(60)).toBe(1);
    // 对照：态① 受理详情行（供数位只在思考相位关闭）
    line.setDetailsText('然后核对迁移脚本');
    expect(line.measure(60)).toBe(2);
    // 直写形自证：态① 同一直写形量高 2（上方思考相位的直写锁因而不是空转）
    line.setDetailsText(null);
    (line as unknown as { detailsText: string | null }).detailsText = '态① 直写';
    expect(line.measure(60)).toBe(2);
    (line as unknown as { detailsText: string | null }).detailsText = null;
    line.setDetailsText('态① 带详情');
    expect(line.measure(60)).toBe(2);
    // 反向：态① 带详情 → enterThinking（态迁移连清）——详情位为空（直读——清位本身上锁）、量高 1、无详情行
    line.enterThinking();
    expect((line as unknown as { detailsText: string | null }).detailsText).toBeNull();
    expect(line.measure(60)).toBe(1);
    expect(readRow(renderRows(line, 60), 0, 60)).not.toContain('  └ ');
  });

  it('【修前红·律一】思考相位内联溢出行不出：内联消息同行装不下量高仍 1（态① 对照 +1）', () => {
    const { line } = thinkingLine('先看配置');
    line.setInlineMessage('正在等待后台任务');
    // 宽 44：活头 + 括号段同行、内联消息装不下——修前转 `  └ ` 另起一行（measure 2）
    expect(line.measure(44)).toBe(1);
    const grid = renderRows(line, 44);
    expect(grid.rows).toBe(1);
    expect(readRow(grid, 0, 44)).not.toContain('正在等待后台任务');
    expect(readRow(grid, 0, 44)).toContain('(1m 02s · 按 ESC 取消对话)');
    // 对照：态① 同供数溢出行在场
    line.enterGenerating();
    line.setInlineMessage(null);
    line.enterWorking();
    line.setInlineMessage('正在等待后台任务');
    expect(line.measure(44)).toBe(2);
  });

  it('【修前红·律三】长活头先让：尾段与括号段保整、活头截到余量（修前长活头把两段整段挤掉）', () => {
    const long = 'Let me list 18 frontend frameworks: React, Vue, Angular, Svelte, Solid.js, Next';
    expect(w(long)).toBeGreaterThan(H);
    const { line } = thinkingLine(long);
    const width = 80;
    const room = width - 2 - w(TRAILER) - w(PAREN); // 78 − 11 − 27 = 40
    expect(room).toBeGreaterThanOrEqual(H);
    expect(line.measure(width)).toBe(1);
    expect(rowOf(line, width)).toBe(`• ${ellipsize(long, room)}${TRAILER}${PAREN}`);
    // 修前形（修前红锚）：同活头同宽下括号段整段退场
    expect(legacyRow(long, TRAILER, PAREN, width)).toBe(`• ${ellipsize(long, width - 2)}`);
  });

  it('【修前红·律三】两判据阈值边界（长活头 wH = 120 > H）：括号段界（宽 45 / 44）、括号段在场时尾段界（宽 56 / 55）、括号段退场后尾段界（宽 29 / 28）', () => {
    const long = 'x'.repeat(120);
    const rowAt = (width: number): string => rowOf(thinkingLine(long).line, width);
    // (a) 括号段保整 ⇔ avail − w(括号段) ≥ H：宽 45 → 43 − 27 = 16 恰保整；宽 44 → 15 退场
    expect(rowAt(45)).toBe(`• ${ellipsize(long, H)}${PAREN}`);
    expect(rowAt(44)).not.toContain('取消对话');
    // (b) 括号段在场时尾段保整 ⇔ avail − w(尾段) − w(括号段) ≥ H：宽 56 → 54 − 38 = 16 恰保整；宽 55 → 15 让
    expect(rowAt(56)).toBe(`• ${ellipsize(long, H)}${TRAILER}${PAREN}`);
    expect(rowAt(55)).toBe(`• ${ellipsize(long, 26)}${PAREN}`); // 活头余量 = avail − 括号段
    // (c) 括号段退场后尾段保整 ⇔ avail − w(尾段) ≥ H：宽 29 → 27 − 11 = 16 恰保整；宽 28 → 15 让
    expect(rowAt(29)).toBe(`• ${ellipsize(long, H)}${TRAILER}`);
    expect(rowAt(28)).toBe(`• ${ellipsize(long, 26)}`);
    // 括号段退场、尾段在场带宽内（宽 44）：活头余量 = avail − 尾段
    expect(rowAt(44)).toBe(`• ${ellipsize(long, 31)}${TRAILER}`);
  });

  /** 批量扫描失配上报帽（条） */
  const MISMATCH_REPORT_CAP = 40;

  /** 网格级交叉核对抽样：每 16 列取一点（自宽 8 起） */
  const gridSample = (width: number): boolean => (width - 8) % 16 === 0;

  /** 扫描组合的供数参数（括号段四形 × 尾段三形——耗时位宽随括号段形） */
  const scanParens = [PAREN, ' (9s · 按 ESC 取消对话)', ' (1h 00m 00s · 按 ESC 取消对话)', ''] as const;
  const scanTrailers = [TRAILER, ' · 本轮 5', ''] as const;
  const elapsedOf = (paren: string): number | null =>
    paren === '' ? null : paren.includes('1h') ? 3_600_000 : paren.includes('9s') ? 9_000 : 62_000;

  /**
   * 布局直读比对（批量）：对 (活头 × 括号段 × 尾段 × 屏宽) 全域逐点调私有 `layout()` 拼行，与参考
   * 实现逐点比对，失配与律一不变量破坏累进 `mismatches` 后**只断言一次**——逐点 `expect` 在覆盖率
   * 插桩下会使上万点的扫描撞 15s 用例超时（CI 实红过）；每点只调一次 `layout()`、定位标签惰性拼接。
   * 每 16 列抽一点走网格渲染与 `measure()` 本尊交叉核对「布局直读 ≡ 渲染屏面」（屏面断言仍以
   * 渲染为准，直读只是省成本的全域载体）。
   */
  function scanThinkingLayout(
    reference: (header: string, trailer: string, paren: string, width: number) => string,
    headers: readonly string[],
    widths: readonly (readonly [number, number])[],
  ): number {
    const mismatches: string[] = [];
    let compared = 0;
    for (const paren of scanParens) {
      for (const trailer of scanTrailers) {
        for (const header of headers) {
          const { line } = thinkingLine(header, {
            turnTokens: trailer.slice(3),
            elapsed: elapsedOf(paren),
            hint: paren === '' ? '' : '按 ESC 取消对话',
          });
          const probe = line as unknown as { layout(w: number): LayoutLike };
          for (const [from, to] of widths) {
            for (let width = from; width <= to; width += 1) {
              // 每点只调一次 layout()：量高由同一次直读推出（与 measure 同式——header 1 行 + 内联
              // 溢出行 + 详情行数）；定位标签与失配描述按需惰性拼接（逐点拼串在插桩下是主要成本）
              const layout = probe.layout(width);
              const height = 1 + (layout.overflowLine !== null ? 1 : 0) + layout.details.length;
              const actual = `• ${layout.leading}${layout.header}${layout.trailer}${layout.paren}${layout.inline}`;
              const expected = reference(header, trailer, paren, width);
              const sampled = gridSample(width);
              const gridRow = sampled ? rowOf(line, width) : null;
              if (
                height !== 1 ||
                actual !== expected ||
                w(actual) > width ||
                (gridRow !== null && (gridRow !== actual || line.measure(width) !== 1))
              ) {
                mismatches.push(
                  `paren=${paren === '' ? '∅' : 'Y'} trailer=${trailer === '' ? '∅' : 'Y'} hdr=${w(header)} w=${width}: 量高=${height} |${actual}| ≠ |${expected}|${gridRow === null ? '' : gridRow === actual ? '' : ' 直读≠渲染屏面'}`,
                );
              }
              compared += 1;
            }
          }
        }
      }
    }
    // 系统性失配时只报前 40 条加总数（逐条全打在插桩下可达数万条——CI 真红日志失控）
    expect(
      mismatches.length > MISMATCH_REPORT_CAP
        ? [...mismatches.slice(0, MISMATCH_REPORT_CAP), `…共 ${mismatches.length} 条`]
        : mismatches,
    ).toEqual([]);
    return compared;
  }

  it('【修前红·律三】差分扫描：思考相位整行 ≡ 两判据规范字面（五形活头——宽 2 / 6 / 120 / 160 / 260 × 屏宽 8–160 × 尾段 / 括号段在缺席 × 耗时位宽）', () => {
    const compared = scanThinkingLayout(
      specRow,
      [
        'x'.repeat(120),
        '思'.repeat(80),
        'Let me list 18 种前端框架各自最大的一个优点和一个缺点，每个一行。'.repeat(4),
        'OK',
        '思考中',
      ],
      [[8, 160]],
    );
    expect(compared).toBe(5 * 4 * 3 * 153);
  });

  it('【修前红（末级尾段残片）·律三推论不变锁】活头显示宽 ≤ H 时三段去留与修前让位链逐字等价（活头宽 1–16 × 屏宽 8–120 × 尾段 / 括号段在缺席 × 耗时位宽）', () => {
    const headers: string[] = [];
    for (let hw = 1; hw <= H; hw++) {
      for (const header of [
        'x'.repeat(hw),
        '思'.repeat(Math.ceil(hw / 2)),
        `ab${'思'.repeat(Math.max(0, Math.floor((hw - 2) / 2)))}`,
      ]) {
        if (w(header) <= H) headers.push(header);
      }
    }
    const compared = scanThinkingLayout(legacyRow, headers, [[8, 120]]);
    expect(compared).toBeGreaterThan(10_000);
  });

  it('【修前红·顺带勘正】让位链末级尾段残片：态① 长工具名 / 态③ 携短因窄宽形——末级「括号与尾段皆让」后零半尾段', () => {
    // 态①：活头 30 列（`⚙ ` + 27 + ` …`）在宽 40（avail 38）下四级皆装不下 → 末级；修前 trailerOut 未清
    // → ` · 本轮 1` 接在占满余量的活头后越帽，被网格截成半尾段
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    p.setElapsed(62_000);
    p.setTurnTokens('本轮 1');
    p.setHint('按 ESC 取消对话');
    const toolHeader = `⚙ ${'x'.repeat(26)} …`; // 态① header 词 `⚙ 名 …`
    line.setTool('x'.repeat(26));
    // 活头单独装得下 avail（38）、连同尾段装不下——落末级
    expect(w(toolHeader)).toBeLessThanOrEqual(38);
    expect(w(toolHeader) + w(' · 本轮 1')).toBeGreaterThan(38);
    let row = rowOf(line, 40);
    expect(w(row)).toBeLessThanOrEqual(40);
    expect(row).toBe(`• ${toolHeader}`);
    expect(row).not.toContain('本轮');
    // 态③携长因 + 窄宽 → 末级（原因段帽截断恰占满余量——倒计时段整段落行外、修前亦无残片；守成断言）
    line.enterRetry(2, 3, p.now() + 3_000, 'r'.repeat(80));
    row = rowOf(line, 40);
    expect(w(row)).toBeLessThanOrEqual(40);
    expect(row).not.toContain('后'); // 零半倒计时段
    expect(row).toContain('重试中 第 2/3 次');
    // 态③携短因窄宽——残片实际可见形（修前行尾出 `第 2/3 次 ·` / ` · 3s` 半倒计时段）
    line.enterRetry(2, 3, p.now() + 3_000, 'x');
    expect(rowOf(line, 26)).toBe('• ⚠ x · 重试中 第 2/3 次');
    expect(rowOf(line, 30)).toBe('• ⚠ x · 重试中 第 2/3 次');
    // 态① 默认头窄宽（修前行尾 ` · 本`）/ 态② generating 窄宽（修前 ` · 本` 同形）/ 态③ 无因窄宽
    // （修前行尾 ` · ` / ` · 3s`）——规范 ⑦(d) 点名的其余可见形
    line.enterWorking();
    expect(rowOf(line, 16)).toBe('• 正在对话中');
    line.enterGenerating();
    expect(rowOf(line, 12)).toBe('• 生成中');
    line.enterRetry(1, 3, p.now() + 3_000);
    expect(rowOf(line, 22)).toBe('• 重试中 第 1/3 次');
  });
});

describe('活读数位定宽律（07 篇 L278 批注 2026-12-09 token 计数一律紧凑形 ①′——「本轮」尾段定宽）', () => {
  const HEAD = '正在对话中';
  /** 思考相位长活头（40 个 CJK 字 = 80 列 > 保整阈——律三「活头先让」形） */
  const LONG_HEAD = '先梳理调用链再核对边界条件与并发窗口下的状态迁移逐项验证后给出结论与遗留风险清单';
  const PAREN = ' (1m 02s · 按 ESC 取消对话)';
  const PREFIX = ' · 本轮 ';
  const H = 16; // 思考相位活头保整阈（律三——件内常量 THINKING_HEADER_KEEP_COLS 的规范值）
  const w = stringWidth;

  /** 三段读数位宽（①′）：<1K 档 3 列；舍入后 < 3 位段 5 列；舍入后 ≥ 3 位段 4 列 */
  const SEGMENTS = [
    { name: '<1K 档', width: 3, tokens: [1, 50, 350, 999] },
    { name: '舍入后 < 3 位段', width: 5, tokens: [1_000, 1_100, 1_234, 12_345, 99_949] },
    { name: '舍入后 ≥ 3 位段', width: 4, tokens: [99_950, 123_000, 384_000, 999_499] },
  ] as const;

  /** 临界宽 W*（恰容该位宽的定宽尾段——按结构定义算术现算，不由实现输出反推）：
   *  工作态 = 2 + 头宽 + 尾段宽 + 括号段宽；思考态 = 2 + H + 尾段宽 + 括号段宽 */
  const criticalWidth = (thinking: boolean, digitWidth: number): number =>
    2 + (thinking ? H : w(HEAD)) + w(PREFIX) + digitWidth + w(PAREN);

  interface LayoutLike {
    readonly leading: string;
    readonly header: string;
    readonly trailer: string;
    readonly paren: string;
  }
  /** 速构：可变读数的供数器（与后端 turnTokensText 同式——`本轮 ` + 定宽读数） */
  function lineOf(thinking: boolean): { line: TaskStatusLine; setTokens(n: number): void } {
    let tokens = 0;
    const line = new TaskStatusLine(
      makeProviders({
        elapsedMs: () => 62_000,
        interruptHint: () => '按 ESC 取消对话',
        turnTokensText: () => `本轮 ${formatTokensCompactFixed(tokens)}`,
      }),
    );
    if (thinking) {
      line.enterThinking();
      line.setThinkingHeader(LONG_HEAD);
    } else {
      line.enterWorking();
    }
    return {
      line,
      setTokens(n) {
        tokens = n;
      },
    };
  }
  const layoutOf = (line: TaskStatusLine, width: number): LayoutLike =>
    (line as unknown as { layout(w: number): LayoutLike }).layout(width);
  const parenStart = (l: LayoutLike): number => w(`• ${l.leading}${l.header}${l.trailer}`);

  it('夹具自证：活头宽 > 保整阈；括号段 27 列；三段临界宽 50/51/52（工作态）与 56/57/58（思考态）', () => {
    expect(w(LONG_HEAD)).toBeGreaterThan(H);
    expect(w(PAREN)).toBe(27);
    expect([3, 5, 4].map((d) => criticalWidth(false, d))).toEqual([50, 52, 51]);
    expect([3, 5, 4].map((d) => criticalWidth(true, d))).toEqual([56, 58, 57]);
  });

  it('【修前红·定宽律】括号段起点在位内恒定：两相位 × 各段临界宽与宽屏 80 × 三段读数逐值（批量断言 + 在场形自证）', () => {
    const bad: string[] = [];
    for (const thinking of [false, true]) {
      const { line, setTokens } = lineOf(thinking);
      for (const seg of SEGMENTS) {
        const star = criticalWidth(thinking, seg.width);
        for (const width of [star, 80]) {
          const starts = new Set<number>();
          for (const tokens of seg.tokens) {
            setTokens(tokens);
            const layout = layoutOf(line, width);
            // 在场形自证（防空转）：临界宽与宽屏处尾段、括号段皆在
            if ((layout.trailer === '' || layout.paren === '') && bad.length < 8)
              bad.push(
                `${thinking ? '思考' : '工作'}态 w=${width} tokens=${tokens}：尾段${layout.trailer === '' ? '缺' : '在'} 括号段${layout.paren === '' ? '缺' : '在'}`,
              );
            starts.add(parenStart(layout));
          }
          if (starts.size !== 1)
            bad.push(
              `${thinking ? '思考' : '工作'}态 w=${width} ${seg.name}：括号段起点 ${[...starts].join('/')}（须恰 1 个）`,
            );
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('三段起点互异（档切换与跨分位界各一次性变化）+ 跨分位界处尾段在临界宽 W*−1 回场是律文允许的一次性翻转', () => {
    const startsAt = (thinking: boolean, tokens: number, width: number): number =>
      parenStart(
        layoutOf(
          (() => {
            const l = lineOf(thinking);
            l.setTokens(tokens);
            return l.line;
          })(),
          width,
        ),
      );
    expect(startsAt(false, 350, 80)).toBe(startsAt(false, 999, 80));
    expect(startsAt(false, 1_234, 80)).toBe(startsAt(false, 99_949, 80));
    expect(startsAt(false, 123_000, 80)).toBe(startsAt(false, 999_499, 80));
    expect(startsAt(false, 999, 80)).toBeLessThan(startsAt(false, 1_234, 80));
    expect(startsAt(false, 123_000, 80)).toBeLessThan(startsAt(false, 1_234, 80));
    // 跨分位界：99,949 → `99.9K`（补到 5 列，尾段 13）→ 99,950 `100K`（4 列，尾段 12）；
    // 工作态宽 51（= 5 列位临界宽 52 − 1）处前者尾段让、后者回场——一次性翻转，非抖动
    const { line, setTokens } = lineOf(false);
    setTokens(99_949);
    expect(layoutOf(line, 51).trailer).toBe('');
    expect(layoutOf(line, 51).paren).not.toBe('');
    setTokens(99_950);
    expect(layoutOf(line, 51).trailer).toBe(` · 本轮 100K`);
  });

  it('【守栏·防空转】在场形：临界宽 W*−1 处舍入后 < 3 位段读数下尾段缺而括号段在；<1K 档与舍入后 ≥ 3 位段读数下尾段仍在（两相位）', () => {
    for (const thinking of [false, true]) {
      const { line, setTokens } = lineOf(thinking);
      const star = criticalWidth(thinking, 5);
      expect(star).toBe(thinking ? 58 : 52);
      setTokens(12_345);
      expect(layoutOf(line, star).trailer).not.toBe('');
      expect(layoutOf(line, star).paren).not.toBe('');
      expect(layoutOf(line, star - 1).trailer).toBe('');
      expect(layoutOf(line, star - 1).paren).not.toBe('');
      setTokens(350);
      expect(layoutOf(line, star - 1).trailer).not.toBe('');
      expect(layoutOf(line, star - 1).paren).not.toBe('');
      setTokens(123_000);
      expect(layoutOf(line, star - 1).trailer).not.toBe('');
      expect(layoutOf(line, star - 1).paren).not.toBe('');
    }
  });

  it('【守栏·18 格补】各段自身临界宽 W*−1：该段读数下尾段缺而括号段在（两相位 × 三段——补齐 ⑤(e) 18 格中此前未入锁的 4 格）', () => {
    // ⑤(e) 18 格 = 两相位 × 三段 × {临界宽 W*、宽屏 80、临界宽 W*−1}：
    // 「修前红·定宽律」覆盖前两列（12 格）、「守栏·防空转」覆盖 5 列位段 W*−1（2 格），
    // 余 4 格（<1K 档与舍入后 ≥ 3 位段各自的 W*−1 × 两相位）由本测补齐；
    // 并按段内全部夹具读数逐值断言——同段读数格式化宽相等，让位行为必须一致。
    const bad: string[] = [];
    for (const thinking of [false, true]) {
      for (const seg of SEGMENTS) {
        const { line, setTokens } = lineOf(thinking);
        const star = criticalWidth(thinking, seg.width);
        for (const tokens of seg.tokens) {
          setTokens(tokens);
          const layout = layoutOf(line, star - 1);
          // 段内任一读数在自身 W*−1 处：定宽尾段让位（缺）、括号段仍在（括号段不参与让位）
          if (layout.trailer !== '' || layout.paren === '')
            bad.push(
              `${thinking ? '思考' : '工作'}态 ${seg.name} w=${star - 1} tokens=${tokens}：` +
                `尾段${layout.trailer === '' ? '缺' : `在（${layout.trailer}）`} ` +
                `括号段${layout.paren === '' ? '缺' : '在'}`,
            );
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('尾段文本 = ` · 本轮 ` + 定宽读数（与后端 turnTokensText 同式）', () => {
    const { line, setTokens } = lineOf(false);
    for (const [tokens, trailer] of [
      [350, ' · 本轮 350'],
      [50, ' · 本轮  50'],
      [1_100, ' · 本轮  1.1K'],
      [12_000, ' · 本轮   12K'],
      [100_000, ' · 本轮 100K'],
      [999_500, ' · 本轮    1M'],
    ] as const) {
      setTokens(tokens);
      expect(layoutOf(line, 80).trailer, `tokens=${tokens}`).toBe(trailer);
    }
  });
});

describe('enterThinking(streamTailHidden?) 原子隐藏位（07 篇 L220 ⑦ & L272 ②）', () => {
  it('【修前红】交错重入思考传 true：onChange 瞬间 isStreamTailHidden 恒 true 且 measure 恒 0（零 0↔1 中间帧）；无参仍清隐藏位', () => {
    const observed: Array<{ hidden: boolean; height: number; state: string }> = [];
    const line = new TaskStatusLine({
      now: () => 0,
      elapsedMs: () => 1000,
      turnTokensText: () => '',
      interruptHint: () => 'esc 取消',
    });
    line.onChange = () => {
      observed.push({
        hidden: line.isStreamTailHidden,
        height: line.measure(80),
        state: line.taskState,
      });
    };
    line.enterGenerating(true);
    observed.length = 0;

    // 交错重入思考且 R80 槽内单调锁已生效 → 原子承接隐藏位，绝不可先清 false 再改回 true
    line.enterThinking(true);
    expect(line.taskState).toBe('thinking');
    expect(line.isStreamTailHidden).toBe(true);
    expect(line.measure(80)).toBe(0);
    expect(observed).toEqual([{ hidden: true, height: 0, state: 'thinking' }]);

    // 无参调用维持旧语义：清隐藏位恢复可见
    observed.length = 0;
    line.enterThinking();
    expect(line.isStreamTailHidden).toBe(false);
    expect(line.measure(80)).toBe(1);
    expect(observed).toEqual([{ hidden: false, height: 1, state: 'thinking' }]);
  });
});
