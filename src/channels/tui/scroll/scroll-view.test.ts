/**
 * 滚动视口单测：量高 / 尾随语义（贴尾-破随-复随）/ 键盘滚动（单行 / 翻页 /
 * 首尾）/ 滚动条按需显隐（溢出 thumb 比例 / 不溢出空列）/ 长行字素硬折
 * 计入视觉行 / onScroll 通知 / 悬挂缩进与分段头 dim 两可选档（界面美化役
 * 2026-10-01 美学批——contract-first：选项契约先于消费位落码）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, colorRgb, stringWidth, type InputEvent, type MouseEvent } from '../../engine/index.js';
import { ScrollView } from './scroll-view.js';

/** 键事件便捷构造 */
function key(
  k: string,
  mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; phase?: 'press' | 'repeat' | 'release' } = {},
): {
  kind: 'key';
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  phase: 'press' | 'repeat' | 'release';
} {
  return {
    kind: 'key',
    key: k,
    ctrl: mods.ctrl ?? false,
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    meta: false,
    phase: mods.phase ?? 'press',
  };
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

/** 行集便捷（'L0'..'Ln-1'） */
function linesOf(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `L${i}`);
}

describe('ScrollView 量高', () => {
  it('行数不超帽返全量', () => {
    const view = new ScrollView();
    view.setLines(['a', 'b', 'c']);
    expect(view.measure(20)).toBe(3);
  });

  it('超帽夹帽', () => {
    const view = new ScrollView({ maxHeight: 2 });
    view.setLines(linesOf(5));
    expect(view.measure(20)).toBe(2);
  });

  it('长行折行计入视觉行数（量高以折后行数计）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(['a'.repeat(45)]); // 20 列宽折 3 行
    expect(view.measure(20)).toBe(3);
  });
});

describe('ScrollView 尾随语义', () => {
  it('开屏贴尾（follow 初始 true——回看器显尾）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(readRow(grid, 0, 20)).toBe('L20');
    expect(readRow(grid, 9, 20)).toBe('L29                ┃'); // 末行恰在 thumb 段（offset 贴尾）
    expect(view.scrollOffset).toBe(20);
    expect(view.isFollowing).toBe(true);
  });

  it('上滚破随、再滚到底复随', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    view.render(new CellGrid(20, 10), { row: 0, col: 0, width: 20, height: 10 }); // offset=20
    view.scrollBy(-1);
    expect(view.scrollOffset).toBe(19);
    expect(view.isFollowing).toBe(false);
    view.scrollToTop();
    expect(view.scrollOffset).toBe(0);
    expect(view.isFollowing).toBe(false);
    view.scrollToEnd();
    expect(view.scrollOffset).toBe(20);
    expect(view.isFollowing).toBe(true);
  });

  it('follow 态 setLines 新行集贴尾；破随后 setLines 不动偏移（夹取自愈除外）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    view.render(new CellGrid(20, 10), { row: 0, col: 0, width: 20, height: 10 });
    view.setLines(linesOf(40)); // 尾随 → 贴新尾
    expect(view.scrollOffset).toBe(30);
    view.scrollBy(-5); // 破随
    view.setLines(linesOf(50));
    expect(view.scrollOffset).toBe(25); // 破随不追新——保持原位
  });
});

describe('ScrollView 键盘滚动', () => {
  function rig(): ScrollView {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    view.render(new CellGrid(20, 10), { row: 0, col: 0, width: 20, height: 10 }); // offset=20、页高 10 回写
    return view;
  }

  it('↑/↓ 单行', () => {
    const view = rig();
    expect(view.handleEvent(key('up'))).toBe(true);
    expect(view.scrollOffset).toBe(19);
    view.handleEvent(key('down'));
    expect(view.scrollOffset).toBe(20);
  });

  it('PgUp/PgDn 按视口高翻页', () => {
    const view = rig();
    view.handleEvent(key('pageup'));
    expect(view.scrollOffset).toBe(10);
    view.handleEvent(key('pagedown'));
    expect(view.scrollOffset).toBe(20);
  });

  it('Home/End 首尾（End 复随）', () => {
    const view = rig();
    view.handleEvent(key('home'));
    expect(view.scrollOffset).toBe(0);
    view.handleEvent(key('end'));
    expect(view.scrollOffset).toBe(20);
    expect(view.isFollowing).toBe(true);
  });

  it('repeat 相动作、release 与修饰组合不消费', () => {
    const view = rig();
    expect(view.handleEvent(key('up', { phase: 'repeat' }))).toBe(true);
    expect(view.scrollOffset).toBe(19);
    expect(view.handleEvent(key('up', { phase: 'release' }))).toBe(false);
    expect(view.handleEvent(key('up', { ctrl: true }))).toBe(false);
    expect(view.handleEvent(key('down', { shift: true }))).toBe(false);
    expect(view.scrollOffset).toBe(19);
  });

  it('未绑定键与文本事件不消费', () => {
    const view = rig();
    expect(view.handleEvent(key('escape'))).toBe(false);
    expect(view.handleEvent(key('tab'))).toBe(false);
    expect(view.handleEvent({ kind: 'text', text: 'a' })).toBe(false);
  });

  it('onScroll 在显式滚动时通知', () => {
    const view = rig();
    const spy = vi.fn();
    view.onScroll = spy;
    view.handleEvent(key('up'));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('ScrollView 滚动条（按需显隐）', () => {
  it('溢出显 thumb（dim + 比例定位）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 }); // offset=20 → thumb 顶格
    // thumb：h=10、total=30 → size=floor(100/30)=3、start=round(20/20*(10-3))=7
    expect(grid.getCell(6, 19)).toBeNull(); // thumb 段之外不写
    expect(grid.getCell(7, 19)?.grapheme).toBe('┃');
    expect(grid.getCell(8, 19)?.grapheme).toBe('┃');
    expect(grid.getCell(9, 19)?.grapheme).toBe('┃');
    expect(grid.getCell(7, 19)?.style.dim).toBe(true);
    // 滚到顶：thumb 归顶
    view.scrollToTop();
    const grid2 = new CellGrid(20, 10);
    view.render(grid2, { row: 0, col: 0, width: 20, height: 10 });
    expect(grid2.getCell(0, 19)?.grapheme).toBe('┃');
    expect(grid2.getCell(2, 19)?.grapheme).toBe('┃');
    expect(grid2.getCell(3, 19)?.grapheme ?? ' ').toBe(' ');
  });

  it('不溢出右列空（无 thumb）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(['a', 'b']);
    const grid = new CellGrid(6, 4);
    view.render(grid, { row: 0, col: 0, width: 6, height: 4 });
    expect(readRow(grid, 0, 6)).toBe('a');
    expect(grid.getCell(0, 5)).toBeNull(); // 滚动条列未写
  });

  it('CJK 双宽行按显示列折（字素硬折）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(['中'.repeat(15)]); // 20 列 → 每视觉行 10 个中
    const grid = new CellGrid(21, 3);
    view.render(grid, { row: 0, col: 0, width: 21, height: 3 });
    expect(readRow(grid, 0, 21)).toBe('中'.repeat(10));
    expect(readRow(grid, 1, 21)).toBe('中'.repeat(5));
  });
});

describe('ScrollView scrollToLine（批 10f-4——回看器搜索跳转消费）', () => {
  it('逻辑行对齐视口顶（单视觉行场景）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    view.render(new CellGrid(20, 10), { row: 0, col: 0, width: 20, height: 10 }); // offset=20、页高回写
    view.scrollToLine(3);
    expect(view.scrollOffset).toBe(3); // 逻辑行 3 即视觉行 3 → 对齐视口顶
    expect(view.isFollowing).toBe(false); // 显式滚动路——破随
  });

  it('折行 col 判段：定位处所在视觉行（溢出档折宽与呈现一致——滚动条让列）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    const lines = ['a'.repeat(25), ...linesOf(29)]; // 首行折 3 视觉行（溢出档折宽 9）
    view.setLines(lines);
    view.render(new CellGrid(10, 10), { row: 0, col: 0, width: 10, height: 10 });
    view.scrollToLine(0, 10); // col 10 落第二折段 [9,18)
    expect(view.scrollOffset).toBe(1);
    view.scrollToLine(1); // 逻辑行 1 起于视觉行 3
    expect(view.scrollOffset).toBe(3);
  });

  it('内容不溢出归零（maxOffset 0）', () => {
    const view = new ScrollView();
    view.setLines(['a', 'b', 'c']);
    view.render(new CellGrid(10, 10), { row: 0, col: 0, width: 10, height: 10 });
    view.scrollToLine(2);
    expect(view.scrollOffset).toBe(0);
  });
});

/* ---------------- 显式滚动夹取口径（挖掘 26 轮 [1]——clampNow 分槽勘正） ---------------- */

describe('ScrollView 显式滚动夹取口径（挖掘 26 轮 [1]——即时夹取用呈现口径两遍折叠）', () => {
  /**
   * H0≠H1 折行行集：'a'×20 @10 列全宽折 2 段、让列折宽 9 折 3 段——双折叠行
   * 时 H0=2×2+3=7 / H1=3×2+3=9，maxOffset0=4 < maxOffset1=6（10×3 视口），
   * 带 (4,6) 内偏移在全宽口径下不可达（↑ 视觉无效 + 错误复随 + 跳转贴底）。
   */
  const foldLines = ['a'.repeat(20), 'a'.repeat(20), 'b', 'c', 'd'];
  const renderInto = (view: ScrollView, grid: CellGrid): void => {
    view.render(grid, { row: 0, col: 0, width: 10, height: 3 });
  };

  it('↑ 单行视觉有效：带内偏移可达 + 破随不误复随（修前红：全宽口径夹回误置 follow）', () => {
    const view = new ScrollView();
    view.setLines(foldLines);
    const grid = new CellGrid(10, 3);
    renderInto(view, grid); // 贴尾 offset=6（呈现口径 H1）
    expect(view.scrollOffset).toBe(6);
    view.handleEvent(key('up')); // ↑ → applyOffset(5)——带内
    expect(view.scrollOffset).toBe(5); // 修前红：夹回 maxOffset0=4
    expect(view.isFollowing).toBe(false); // 修前红：4>=maxOffset0 误置复随——下帧贴尾回 6
    renderInto(view, grid);
    expect(view.scrollOffset).toBe(5); // 钉住（修前红：follow 贴尾——↑ 视觉无效）
  });

  it('破随后 setLines 新内容钉住不跳底（头注「上滚破随；再滚到底复随」——修前红：误复随跳底）', () => {
    const view = new ScrollView();
    view.setLines(foldLines);
    const grid = new CellGrid(10, 3);
    renderInto(view, grid);
    view.handleEvent(key('up')); // 破随（offset 5）
    view.setLines([...foldLines, 'e', 'f']); // 回看期新内容到达
    renderInto(view, grid);
    expect(view.scrollOffset).toBe(5); // 钉住原位（修前红：误复随贴新尾 8）
  });

  it('scrollToLine 带内落点不贴底：目标折段对齐视口顶（修前红：夹回 maxOffset0 误复随贴尾脱屏）', () => {
    const view = new ScrollView();
    view.setLines(foldLines);
    const grid = new CellGrid(10, 3);
    renderInto(view, grid);
    // 第二逻辑行 col 18 落第三折段（让列折宽 9 段界 [0,9)/[9,18)/[18,20)）→
    // 视觉行 5——带内 (4,6)
    view.scrollToLine(1, 18);
    renderInto(view, grid);
    expect(view.scrollOffset).toBe(5); // 修前红：夹回 4 误复随贴尾 6
    expect(readRow(grid, 0, 10)).toBe('aa'); // 目标折段（chars 18-19）在视口顶——修前红：贴尾显 'b'
  });
});

/* ---------------- 滚轮（mu-2——07 件 6 条款） ---------------- */

describe('ScrollView 滚轮（mu-2：缺省三视觉行 · 显式滚动路 · 复随判据同键盘）', () => {
  /** mouse 事件便捷构造（滚轮以 press 相为主——终端只报此相） */
  function mouse(
    button: 'left' | 'middle' | 'right' | 'wheel-up' | 'wheel-down',
    phase: 'press' | 'motion' | 'release' = 'press',
  ): MouseEvent {
    return { kind: 'mouse', button, phase, col: 0, row: 0, ctrl: false, alt: false, shift: false, meta: false };
  }

  /** 装配：30 行入 10 高视口（溢出档——offset 贴尾 20） */
  function wheelRig() {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(linesOf(30));
    view.render(new CellGrid(20, 10), { row: 0, col: 0, width: 20, height: 10 });
    return { view };
  }

  it('wheel-up 破随上滚三行（WHEEL_LINES=3 缺省档锁）', () => {
    const { view } = wheelRig();
    expect(view.scrollOffset).toBe(20); // 开屏贴尾
    expect(view.handleEvent(mouse('wheel-up'))).toBe(true);
    expect(view.scrollOffset).toBe(17); // 20-3
    expect(view.isFollowing).toBe(false); // 显式滚动路——破随
  });

  it('wheel-down 在底夹取不动 + 到底复随（同 PgDn 到底复随律）', () => {
    const { view } = wheelRig();
    expect(view.handleEvent(mouse('wheel-down'))).toBe(true);
    expect(view.scrollOffset).toBe(20); // 已在底——夹取
    expect(view.isFollowing).toBe(true); // 夹取落底 = 复随保持
  });

  it('连滚到顶夹 0（负向夹取——顶后再滚不动）', () => {
    const { view } = wheelRig();
    for (let i = 0; i < 8; i++) view.handleEvent(mouse('wheel-up')); // 7 次到顶（20-7*3=-1 夹 0）
    expect(view.scrollOffset).toBe(0);
    view.handleEvent(mouse('wheel-up'));
    expect(view.scrollOffset).toBe(0); // 顶上夹取
  });

  it('修饰位照常滚动（终端侧多截留改道——报文到达即按垂直滚消费）', () => {
    const { view } = wheelRig();
    const shifted: InputEvent = { ...mouse('wheel-up'), shift: true };
    expect(view.handleEvent(shifted)).toBe(true);
    expect(view.scrollOffset).toBe(17);
  });

  it('release/motion 相不消费（返 false——解码器不产此形，防御位）', () => {
    const { view } = wheelRig();
    expect(view.handleEvent(mouse('wheel-up', 'release'))).toBe(false);
    expect(view.handleEvent(mouse('wheel-down', 'motion'))).toBe(false);
    expect(view.scrollOffset).toBe(20); // 零滚动副作用
  });

  it('非滚轮 mouse 不消费（返 false 归子类选区路）', () => {
    const { view } = wheelRig();
    expect(view.handleEvent(mouse('left'))).toBe(false);
    expect(view.handleEvent(mouse('left', 'motion'))).toBe(false);
    expect(view.handleEvent(mouse('right'))).toBe(false);
  });
});

/* ---------------- 悬挂缩进档 + 分段头 dim 档（界面美化役 2026-10-01） ---------------- */

describe('ScrollView 悬挂缩进档（hangingIndent——续行 2 空格悬挂；R32 起统一到 foldLine subsequentIndent 原语：首段满宽、续段折宽 −2）', () => {
  it('续行前置 2 空格、首段满宽顶格（续段折宽预算 −2——修前全段统一 −2 致首段丢 2 列）', () => {
    const view = new ScrollView({ maxHeight: 10, hangingIndent: true });
    view.setLines(['a'.repeat(22)]); // 首段宽 20 → 段 [0,20)；续段宽 18 容余 4 → 段 [20,22)
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(readRow(grid, 0, 20)).toBe('a'.repeat(20)); // 首段顶格满宽
    expect(readRow(grid, 1, 20)).toBe('  ' + 'a'.repeat(2)); // 续行悬挂 2 空格
  });

  it('续段按 −2 宽重折：首段放不下的整词在续段按 18 列再切', () => {
    const view = new ScrollView({ maxHeight: 10, hangingIndent: true });
    view.setLines(['a'.repeat(20) + ' ' + 'b'.repeat(19)]); // 首段 20 个 a（空格悬挂）；b 词 19 > 续段 18 → 18 + 1
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(readRow(grid, 0, 20)).toBe('a'.repeat(20));
    expect(readRow(grid, 1, 20)).toBe('  ' + 'b'.repeat(18));
    expect(readRow(grid, 2, 20)).toBe('  ' + 'b');
  });

  it('缺省关：既有折行帧零漂（首段满宽、续行顶格）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(['a'.repeat(22)]);
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(readRow(grid, 0, 20)).toBe('a'.repeat(20));
    expect(readRow(grid, 1, 20)).toBe('a'.repeat(2));
  });

  it('滚动条让列与悬挂扣列并存（让列后首段 19、续段 17——续行不出视口）', () => {
    const view = new ScrollView({ maxHeight: 2, hangingIndent: true });
    view.setLines(['a'.repeat(40)]); // 溢出 → 让列后首段 19、续段 17 → 3 段 [0,19) [19,36) [36,40)
    const grid = new CellGrid(20, 2);
    view.render(grid, { row: 0, col: 0, width: 20, height: 2 });
    // follow 贴尾 → 视口显段 [19,36) + [36,40)，末列 thumb
    expect(readRow(grid, 0, 19)).toBe('  ' + 'a'.repeat(17));
    expect(readRow(grid, 1, 19)).toBe('  ' + 'a'.repeat(4));
    expect(grid.getCell(1, 19)?.grapheme).toBe('┃');
  });

  it('量高以悬挂档折后行数计', () => {
    const view = new ScrollView({ maxHeight: 10, hangingIndent: true });
    view.setLines(['a'.repeat(22)]); // 首段 20 + 续段 2 → 2 视觉行
    expect(view.measure(20)).toBe(2);
  });
});

describe('ScrollView 行样式档（lineStyle——predicate 命中行整行着样式；V-3 注⑨ 取色链承接位）', () => {
  it('命中行整行着给定样式、未命中行无样式', () => {
    const view = new ScrollView({
      maxHeight: 10,
      lineStyle: (line) => (line.startsWith('──') ? { dim: true } : undefined),
    });
    view.setLines(['── 分段 ──', '正文行']);
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('─');
    expect(grid.getCell(0, 1)?.style.dim).toBe(true); // 命中行整行 dim
    expect(grid.getCell(0, 6)?.style.dim).toBe(true); // 行中段同律（整行一致）
    expect(grid.getCell(1, 0)?.style?.dim).toBeUndefined(); // 未命中行裸样式
  });

  it('fg 着色形（weakRule 承接）：命中行整行 fg、dim 不入场', () => {
    const weakFg = colorRgb('#383d43'); // (56,61,67)——fg @ 20% 混 GitHub dark bg 期望值
    const view = new ScrollView({
      maxHeight: 10,
      lineStyle: (line) => (line.startsWith('──') ? { fg: weakFg } : undefined),
    });
    view.setLines(['── 分段 ──', '正文行']);
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(grid.getCell(0, 0)?.style.fg).toEqual(weakFg); // 命中行整行弱线色
    expect(grid.getCell(0, 6)?.style.fg).toEqual(weakFg);
    expect(grid.getCell(0, 0)?.style.dim).toBeUndefined(); // 弱线色在场 dim 不叠加
    expect(grid.getCell(1, 0)?.style?.fg).toBeUndefined(); // 未命中行裸样式
  });

  it('缺省关：裸文本写出零漂（无样式落格）', () => {
    const view = new ScrollView({ maxHeight: 10 });
    view.setLines(['── 分段 ──']);
    const grid = new CellGrid(20, 10);
    view.render(grid, { row: 0, col: 0, width: 20, height: 10 });
    expect(grid.getCell(0, 0)?.style?.dim).toBeUndefined();
  });
});

describe('ScrollView 滚动位置读数（挖掘 31 轮 [5]——viewer 底行 NN% 数据源）', () => {
  it('未溢出返 null（无滚动即无位置可读）', () => {
    const view = new ScrollView();
    view.setLines(['a', 'b']);
    const grid = new CellGrid(10, 4);
    view.render(grid, { row: 0, col: 0, width: 10, height: 4 });
    expect(view.scrollPercent()).toBeNull();
  });

  it('溢出比例：贴尾 100 / 顶 0 / 中位 50', () => {
    const view = new ScrollView();
    view.setLines(linesOf(30));
    const grid = new CellGrid(10, 10);
    view.render(grid, { row: 0, col: 0, width: 10, height: 10 }); // 贴尾（尾随）
    expect(view.scrollPercent()).toBe(100);
    view.handleEvent(key('home'));
    view.render(grid, { row: 0, col: 0, width: 10, height: 10 });
    expect(view.scrollPercent()).toBe(0);
    view.scrollTo(10); // maxOffset=20 中位
    view.render(grid, { row: 0, col: 0, width: 10, height: 10 });
    expect(view.scrollPercent()).toBe(50);
  });

  it('呈现口径两遍折叠（修前红：全宽一遍口径 H0 算出 75≠50）', () => {
    // 挖掘 26 轮 [1] foldLines 夹具：H0=7/H1=9、maxOffset0=4/maxOffset1=6
    //（10×3 视口）——offset 3 在呈现口径（H1）= 3/6=50%；全宽口径（H0）
    // 误算 3/4=75%。契约序：先 render（几何回写 + 贴尾）再显式 scrollTo
    //（render 前调 scrollTo 走缺省几何——夹到底并复随，非本测语义）
    const view = new ScrollView();
    view.setLines(['a'.repeat(20), 'a'.repeat(20), 'b', 'c', 'd']);
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 10, height: 3 }); // 贴尾 offset=6（呈现口径）
    view.scrollTo(3); // 显式破随（几何已真——clampNow 呈现口径 3 带内保留）
    view.render(grid, { row: 0, col: 0, width: 10, height: 3 });
    expect(view.scrollPercent()).toBe(50);
  });

  it('【须修 #9 修前红】极窄宽 hangingIndent 不吞字：width=2, height=6 渲染 ["abcdef"] 网格完整含 a..f', () => {
    const view = new ScrollView({ hangingIndent: true });
    view.setLines(['abcdef']);
    const grid = new CellGrid(2, 6);
    view.render(grid, { row: 0, col: 0, width: 2, height: 6 });
    const rendered = Array.from({ length: 6 }, (_, r) => readRow(grid, r, 2))
      .join('')
      .replace(/\s+/g, '');
    expect(rendered).toBe('abcdef');
  });
});

/* ---------------- 3a R157：副屏 ScrollView 键面扩 codex PagerKeymap 全列 ---------------- */

describe('ScrollView pager 键面（3a R157——2026-12-03 TUI 对标 Codex 批；codex tui/src/keymap.rs:2159-2181）', () => {
  /** 30 行行集 + 10 行视口（maxOffset 20）——render 回写几何后按键 */
  function rigged(): ScrollView {
    const view = new ScrollView();
    view.setLines(linesOf(30));
    const grid = new CellGrid(10, 10);
    view.render(grid, { row: 0, col: 0, width: 10, height: 10 });
    view.scrollTo(10); // 中位（破随）
    return view;
  }

  it('j / k 单行滚动（key 轨 + text 轨双判——修前：六键表外终局不消费）', () => {
    const view = rigged();
    expect(view.handleEvent(key('j'))).toBe(true);
    expect(view.scrollOffset).toBe(11);
    expect(view.handleEvent(key('k'))).toBe(true);
    expect(view.scrollOffset).toBe(10);
    // kitty disambiguate 轨纯键打字走 text 事件——同义消费
    expect(view.handleEvent({ kind: 'text', text: 'j' } as InputEvent)).toBe(true);
    expect(view.scrollOffset).toBe(11);
    expect(view.handleEvent({ kind: 'text', text: 'k' } as InputEvent)).toBe(true);
    expect(view.scrollOffset).toBe(10);
    // 非滚动字母 text 不消费（归上层——可搜索面入 query）
    expect(view.handleEvent({ kind: 'text', text: 'z' } as InputEvent)).toBe(false);
  });

  it('space / shift+space 翻页、ctrl+b / ctrl+f 翻页（修前：修饰组合一律 false）', () => {
    const view = rigged();
    expect(view.handleEvent(key(' '))).toBe(true); // space 翻页下（page = 视口高 10）
    expect(view.scrollOffset).toBe(20);
    expect(view.handleEvent(key(' ', { shift: true }))).toBe(true); // shift+space 翻页上
    expect(view.scrollOffset).toBe(10);
    expect(view.handleEvent(key('f', { ctrl: true }))).toBe(true); // ctrl+f 整页下
    expect(view.scrollOffset).toBe(20);
    expect(view.handleEvent(key('b', { ctrl: true }))).toBe(true); // ctrl+b 整页上
    expect(view.scrollOffset).toBe(10);
  });

  it('ctrl+u / ctrl+d 半页（半页 = floor((高 + 1) / 2)——10 行视口 = 5）', () => {
    const view = rigged();
    expect(view.handleEvent(key('d', { ctrl: true }))).toBe(true);
    expect(view.scrollOffset).toBe(15);
    expect(view.handleEvent(key('u', { ctrl: true }))).toBe(true);
    expect(view.scrollOffset).toBe(10);
  });

  it('home / end 直达首尾；release 相与其余修饰组合不消费（归上层）', () => {
    const view = rigged();
    expect(view.handleEvent(key('end'))).toBe(true);
    expect(view.scrollOffset).toBe(20);
    expect(view.handleEvent(key('home'))).toBe(true);
    expect(view.scrollOffset).toBe(0);
    expect(view.handleEvent(key('d', { ctrl: true, phase: 'release' }))).toBe(false);
    expect(view.handleEvent(key('x', { ctrl: true }))).toBe(false);
    expect(view.handleEvent(key('j', { alt: true }))).toBe(false);
  });
});

describe('ScrollView per-line 续行偏移（R87——字段卡按值列对齐续行）', () => {
  it('【修前红】continuationIndent：逐逻辑行取续段缩进（值列对齐）；measure/render 同账、不越宽', () => {
    const view = new ScrollView({ continuationIndent: (line) => (line === 0 ? 4 : 0) });
    view.setLines(['版本:      0.2.0-alpha.10 很长的版本号继续写', '短行']);
    const width = 20;
    const total = view.measure(width);
    expect(total).toBeGreaterThan(2); // 行 0 折多视觉行 + 行 1
    const grid = new CellGrid(width, total);
    view.render(grid, { row: 0, col: 0, width, height: total });
    const rows = Array.from({ length: total }, (_, r) => readRow(grid, r, width));
    expect(rows[0]!.startsWith('版本:')).toBe(true);
    // 行 0 的每个续行自值列（第 4 列）起——前缀 4 空格、有正文
    for (let r = 1; r < total - 1; r++) {
      expect(rows[r]!.startsWith('    ')).toBe(true);
      expect(rows[r]!.trimStart()).not.toBe('');
    }
    for (const row of rows) expect(stringWidth(row)).toBeLessThanOrEqual(width);
    expect(rows[total - 1]).toBe('短行'); // 行 1 零缩进不折
  });

  it('值列宽 ≤ 阈值时续行退回 2 空格外缩进（provider 自持判据——foldWidth 入参）；宽屏回值列', () => {
    const view = new ScrollView({ continuationIndent: (_line, foldWidth) => (foldWidth - 12 < 4 ? 2 : 12) });
    view.setLines(['权限:      只读（ask）——工作区外写入须审批的说明文字继续写下去']);
    const narrow = 14;
    expect(view.measure(narrow)).toBeGreaterThan(1);
    let grid = new CellGrid(narrow, view.measure(narrow));
    view.render(grid, { row: 0, col: 0, width: narrow, height: grid.rows });
    const narrowRows = Array.from({ length: grid.rows }, (_, r) => readRow(grid, r, narrow));
    expect(narrowRows[1]!.startsWith('  ')).toBe(true); // 退回 2 空格外缩进
    expect(narrowRows[1]!.startsWith('   ')).toBe(false);
    for (const row of narrowRows) expect(stringWidth(row)).toBeLessThanOrEqual(narrow); // 不溢出
    const wide = 30;
    grid = new CellGrid(wide, view.measure(wide));
    view.render(grid, { row: 0, col: 0, width: wide, height: grid.rows });
    const wideRows = Array.from({ length: grid.rows }, (_, r) => readRow(grid, r, wide));
    expect(wideRows[1]!.startsWith(' '.repeat(12))).toBe(true); // 值列 12 对齐续行
    for (const row of wideRows) expect(stringWidth(row)).toBeLessThanOrEqual(wide);
  });

  it('per-line 档在场时取代 hangingIndent 档（两档分立）；宽字素装不下回退无续行重排（任一行不越宽）', () => {
    const view = new ScrollView({
      hangingIndent: true,
      continuationIndent: (line, foldWidth) => (line === 0 ? Math.max(0, foldWidth - 1) : 0),
    });
    // 行 0 续段缩进钳到 foldWidth − 1：仅剩 1 列正文——宽字素装不下 → 回退无续行重排
    view.setLines(['ab' + '漢'.repeat(10), '尾行']);
    const width = 8;
    const rows = view.measure(width);
    const grid = new CellGrid(width, rows);
    view.render(grid, { row: 0, col: 0, width, height: rows });
    for (let r = 0; r < rows; r++) expect(stringWidth(readRow(grid, r, width))).toBeLessThanOrEqual(width);
    expect(readRow(grid, rows - 1, width)).toBe('尾行'); // 行 1 零缩进（per-line 档胜出——悬挂 2 列不出现）
  });
});
