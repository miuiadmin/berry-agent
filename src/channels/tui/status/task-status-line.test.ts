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
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, colorRgbOf } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import { formatElapsedCompact } from '../../../contracts/index.js';
import { TaskStatusLine, shimmerIntensity, type TaskStatusProviders } from './task-status-line.js';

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

describe('shimmerIntensity（扫光带纯函数——挖掘 35 轮 B0+B3 单源锁形）', () => {
  it('余弦带形：带心 1 / 带中点 0.5 / 带缘 0（含界）/ 带外 0', () => {
    // textCols=10 → span=30；nowMs=1000 → phase 0.5 → pos=15（带心落列位 5）
    expect(shimmerIntensity(5, 10, 1000)).toBe(1); // dist 0
    expect(shimmerIntensity(7.5, 10, 1000)).toBe(0.5); // dist 2.5 → cos(π/2)=0
    expect(shimmerIntensity(10, 10, 1000)).toBe(0); // dist 5（带缘含界归 0）
    expect(shimmerIntensity(0, 10, 0)).toBe(0); // pos 0 → dist 10 带外
  });

  it('周期环绕：相隔整周期同相位同强度（2s 周期 mod 复现）', () => {
    expect(shimmerIntensity(4, 10, 2000)).toBe(shimmerIntensity(4, 10, 0));
  });
});

describe('TaskStatusLine 忙态文案段扫光（挖掘 35 轮 B0+B3）', () => {
  it('非真彩三档阶梯：带外 dim / 带中无样式 / 带心 bold——相位随注入钟推进', () => {
    const p = makeProviders(); // now=1_000_000（mod 2000 = 0 → 带全外）
    const line = new TaskStatusLine(p);
    line.enterWorking();
    // 相位 0：整段 t=0 → 阶梯 dim 档（codex color_for_level 同形——带外也恒样式）
    let grid = renderLine(line);
    expect(grid.getCell(0, 2)?.style.dim).toBe(true);
    // advance 1000 → phase 0.5 → pos 15：文案「正在对话中」10 列（列位 0/2/4/6/8）
    // 正(dist5)→t=0 dim / 在(dist3)→t≈0.345 无样式 / 对(dist1)→t≈0.905 bold
    p.advance(1000);
    grid = renderLine(line);
    expect(grid.getCell(0, 2)?.style.dim).toBe(true); // 正
    expect(grid.getCell(0, 4)?.style.dim).toBeUndefined(); // 在——中档无样式
    expect(grid.getCell(0, 4)?.style.bold).toBeUndefined();
    expect(grid.getCell(0, 6)?.style.bold).toBe(true); // 对——带心升 bold
  });

  it('真彩档混色：base=主题 fg 向探测 bg 混 t×0.9 恒 bold（theme.shimmer 供血）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    const theme = resolveTheme(
      { ...DARK_PALETTE, colors: { ...DARK_PALETTE.colors, text: { r: 216, g: 222, b: 233 } } },
      'truecolor',
      { r: 30, g: 30, b: 30 },
    );
    expect(theme.shimmer).toEqual({ base: { r: 216, g: 222, b: 233 }, highlight: { r: 30, g: 30, b: 30 } });
    line.setTheme(theme);
    line.enterWorking();
    // 相位 0（t=0 → a=0）：全段 fg=base 恒 bold（codex 真彩档带外恒样式——无 dim 阶梯）
    let grid = renderLine(line);
    expect(grid.getCell(0, 2)?.style.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style.fg).toEqual(colorRgbOf(216, 222, 233));
    // advance 1200 → phase 0.6 → pos 18：'中'（列位 8，dist 0）t=1 → a=0.9
    // fg = round(highlight×0.9 + base×0.1)——裁决强度 0.9 的手工算术锁
    p.advance(1200);
    grid = renderLine(line);
    expect(grid.getCell(0, 10)?.style.fg).toEqual(colorRgbOf(49, 49, 50));
    expect(grid.getCell(0, 10)?.style.bold).toBe(true);
    // 带外 '正'（列位 0，dist 8）维持 base——真彩档不落 dim 档
    expect(grid.getCell(0, 2)?.style.fg).toEqual(colorRgbOf(216, 222, 233));
    expect(grid.getCell(0, 2)?.style.dim).toBeUndefined();
  });

  it('动效门辖扫光：禁用形文案纯文本（零 dim/bold/fg）；态③ 例外保整段 dim（注⑩ 静态语义）', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.enterWorking();
    line.setAnimations(false);
    const grid = renderLine(line);
    expect(grid.getCell(0, 2)?.style.dim).toBeUndefined();
    expect(grid.getCell(0, 2)?.style.bold).toBeUndefined();
    expect(grid.getCell(0, 2)?.style.fg).toBeUndefined();
    // 态③ 整段 dim 是降存在感静态语义非动效——门辖外保留
    line.enterRetry(1, 3, p.now() + 3_000);
    const grid2 = renderLine(line);
    expect(readRow(grid2, 0, 60)).toContain('重试中');
    expect(grid2.getCell(0, 2)?.style.dim).toBe(true);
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

  it('braille 可选样式（setActivityIndicatorStyle——settings 键装配位）：accent 转轮帧 + tick 推帧', () => {
    const p = makeProviders();
    const line = new TaskStatusLine(p);
    line.setActivityIndicatorStyle('braille');
    line.enterWorking();
    let grid = renderLine(line);
    expect(readRow(grid, 0, 40)).toBe('⠋ 正在对话中');
    expect(grid.getCell(0, 0)?.style?.fg).toBe(DEFAULT_THEME.accent);
    line.tick();
    grid = renderLine(line);
    expect(line.frame).toBe('⠙');
    expect(readRow(grid, 0, 40)).toBe('⠙ 正在对话中');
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
