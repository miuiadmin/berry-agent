/**
 * `OwnedRoot` 全屏帧根回归锁（屏幕模型 B6——tui-screen 设计稿 §2.2 `OwnedRoot` 行 /
 * §2.5 owned 帧合成六步 / §5.2 R-j gap 行 / §5.2 R-h 光标三问 / §9.1）。
 *
 * 断言面 = `CellGrid` 行级读回（结构级：行位 / 行高 / 光标声明）：
 * 1. 三步合成锚底：`bottomHeight = min(顺序流高, region.height − 1)`、底部区
 *    `row = region.height − bottomHeight`、转录区高 = `height − bottom − gap`；
 *    全程零调用任何 `measure()`（编排层量高一次——`OwnedRoot` 与 `BottomArea` 都不再自量）；
 * 2. 条件 gap 行：视图栈（按非 `full` 计）空且非只读 → 1 空行；栈非空 / 只读 → 0；
 *    转录区仅 1 行时不画；
 * 3. 瞬时行尾随单元（`TranscriptView.sync(source, { trailingCells })`——B6 对 B5 的最小加法）：
 *    落在 durable 末块之后、末位活槽之前（与 inline「归 durable 末」同序）；
 * 4. 空态引导画转录区中央（行居中 + 列居中）；转录区容不下全组行诚实缺席；顶侧让位按转录区顶在场占行
 *    （会话头卡 4–5 行时引导画在头卡之后——缺陷修复：原固定保留 3 行致引导覆穿头卡末行）；
 * 5. 光标三问：composer 声明 → 用之；转录交互态 → composer 让光标给 footer（期 1 隐）；
 *    栈顶 Inline 视图 → 视图声明；
 * 6. 弹层 `overlay` 开合前后转录区几何零变（覆画在 `composer.row − height` 起、清底）；
 *    R-f 降级映射触发（task 段在场）→ `above-composer` 占流、转录区收缩；
 * 7. B4 `BottomArea` 最小加法锁（owned 接线所需）：ask 提示行按 R29 Codex 序迁编辑器
 *    **上方**后，composer 不被「composer 之下恒保段」账多夹一行；
 * 8. `maxHeight` 夹帽入流：editor 段超帽按 `SurfaceOptions.maxHeight` 收口（流高与之一致）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, type CellBuffer, type Region } from '../../engine/index.js';
import type { TranscriptBlock } from '../backend/transcript.js';
import { builtinPalette, resolveTheme } from '../theme/index.js';
import {
  ViewStack,
  type FixedLayout,
  type FixedSegment,
  type FixedSegmentId,
  type SurfaceView,
} from '../surface/index.js';
import { TranscriptView } from '../surface/transcript-view.js';
import { RenderedBlockCell } from '../surface/transcript-cell.js';
import { bottomFlowHeight, centeredDialogWidth } from '../surface/bottom-area.js';
import { OwnedRoot, ownedSurfaceOptions, type OwnedFramePlan } from './owned-root.js';

const COLS = 40;
const THEME = resolveTheme(builtinPalette('dark'), '16');

/** 读回网格单行文本（去行尾空白；宽字素续格跳过） */
function readRow(grid: CellGrid, row: number): string {
  let out = '';
  for (let c = 0; c < grid.columns; c++) {
    const cell = grid.getCell(row, c);
    if (cell === null) out += ' ';
    else if (cell.width === 0) continue;
    else out += cell.grapheme;
  }
  return out.replace(/\s+$/u, '');
}

function readAll(grid: CellGrid): string[] {
  return Array.from({ length: grid.rows }, (_, r) => readRow(grid, r));
}

/** 文本段夹具（每行写 `<label>-<i>`；可选光标声明——只带 render 闭包，结构上无从 measure） */
function textSeg(
  id: FixedSegmentId,
  height: number,
  label: string = id,
  opts?: { cursor?: { rowOff: number; col: number } },
): FixedSegment {
  return {
    id,
    height,
    cursorOwner: id === 'editor',
    render: (buffer: CellBuffer, region: Region) => {
      for (let r = 0; r < region.height; r++) buffer.writeText(region.row + r, region.col, `${label}-${r}`);
      if (opts?.cursor !== undefined) buffer.setCursor(region.row + opts.cursor.rowOff, region.col + opts.cursor.col);
    },
  };
}

const EDITOR_SEG: FixedSegment = textSeg('editor', 3, 'ed', { cursor: { rowOff: 1, col: 2 } });
const STATUS_SEG: FixedSegment = textSeg('status', 1, 'st');

/** 布局夹具：给定 composer 之前的段序，尾接 editor 3 行 + status 1 行（流高 +4） */
function layoutOf(...before: readonly FixedSegment[]): FixedLayout {
  const segments = [...before, EDITOR_SEG, STATUS_SEG];
  return { columns: COLS, segments, total: segments.reduce((sum, s) => sum + s.height, 0) };
}

/** 常规布局（无前置段）：流高 4 */
const BASIC = layoutOf();

/** 一行一单元的密排 cells 源（逐行可断言——无块间空行） */
function denseCells(count: number, label = 'row'): RenderedBlockCell[] {
  return Array.from(
    { length: count },
    (_, i) =>
      new RenderedBlockCell({
        id: `${label}-${i}`,
        lines: [{ plain: `${label}-${String(i).padStart(2, '0')}`, runs: [] }],
      }),
  );
}

function userBlock(text: string): TranscriptBlock {
  return { kind: 'user', text, theme: THEME };
}

function streamingBlock(text: string): TranscriptBlock {
  return {
    kind: 'streaming',
    epoch: 7,
    text,
    doc: null,
    thinking: '',
    thinkingDoc: null,
    thinkingSettled: true,
    thinkingExpanded: false,
    thinkingStartAt: null,
    thinkingSettledAt: null,
    theme: THEME,
    toggleHint: '',
  };
}

function transientCell(id: string, text: string): RenderedBlockCell {
  return new RenderedBlockCell({ id, lines: [{ plain: text, runs: [] }] });
}

/**
 * 会话头卡夹具（真实块型：前导空行 + 标题行 + 模型行 + 工作区路径行 = 4 行；
 * 带权限词行时 5 行）——owned 空态引导让位锁的数据源。
 */
function sessionHeader(permissionWord?: string): Extract<TranscriptBlock, { kind: 'session-header' }> {
  return {
    kind: 'session-header',
    version: '0.1.1',
    model: 'openai/gpt-4o',
    directory: '~/workspace/demo/project',
    theme: THEME,
    ...(permissionWord !== undefined ? { permissionWord } : {}),
  };
}

/** 空态引导五行星标夹具 */
const LOGO_GUIDE: readonly string[] = [' _', '(_)', ' berry-agent', '', ' 输入消息开始对话'];

/** 头卡占行数 = 无引导帧里「前导空行之后的首个空行」下标（头卡行 0 自带前导空行、其后各行非空） */
function headerRowsOf(bare: readonly string[]): number {
  const at = bare.findIndex((line, i) => i > 0 && line === '');
  expect(at).toBeGreaterThan(0);
  return at;
}

/** 构造 Inline 视图（声明 presentation，可选光标） */
function inlineView(label: string, height: number, cursor?: { rowOff: number; col: number }): SurfaceView {
  return {
    measure: () => height,
    render: (buffer, region) => {
      for (let r = 0; r < region.height; r++) buffer.writeText(region.row + r, region.col, `${label}#${r}`);
      if (cursor !== undefined) buffer.setCursor(region.row + cursor.rowOff, region.col + cursor.col);
    },
    handleEvent: () => true,
    presentation: () => 'inline',
  };
}

function fullView(label: string): SurfaceView {
  return {
    measure: () => 1,
    render: (buffer, region) => buffer.writeText(region.row, region.col, label),
    handleEvent: () => true,
    presentation: () => 'full',
  };
}

const REGION24: Region = { row: 0, col: 0, width: COLS, height: 24 };

/** 渲染一帧到 24 行网格 */
function renderFrame(root: OwnedRoot, rows = 24, region: Region = REGION24): CellGrid {
  const buffer = new CellGrid(COLS, rows);
  root.render(buffer, region);
  return buffer;
}

describe('OwnedRoot 三步合成（§2.5-1/3/4：取段列表 → 锚底 → 转录区）', () => {
  it('底部区锚底：bottomHeight = min(流高, region.height − 1)，转录区高 = height − bottom − gap，绝不自量高', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    const measureSpy = vi.fn(() => 3);
    // 段对象只携带 render 闭包——若 OwnedRoot 自量高，须对段调 measure；以携 spy 的段锁定零调用律
    root.setFixedLayout({
      ...BASIC,
      segments: [{ ...BASIC.segments[0]!, measure: measureSpy } as FixedSegment, ...BASIC.segments.slice(1)],
    });
    const plan = root.plan(REGION24);
    expect(plan.rowsAbove).toBe(20); // 24 − 流高 4
    expect(plan.gap).toBe(1); // 栈空且非只读 → 1 行
    expect(plan.transcript).toEqual({ row: 0, col: 0, width: COLS, height: 19 });
    expect(plan.bottom).toEqual({ row: 20, col: 0, width: COLS, height: 4 });
    expect(plan.hasBottomView).toBe(false);
    expect(measureSpy).not.toHaveBeenCalled();
    const grid = renderFrame(root);
    const rows = readAll(grid);
    expect(rows[23]).toBe('st-0'); // 状态行钉屏底
    expect(rows[22]).toBe('ed-2');
    expect(rows[20]).toBe('ed-0');
    expect(rows[19]).toBe(''); // gap 行（期 1 空行）
    expect(grid.cursor).toMatchObject({ row: 21, col: 2 }); // composer 光标声明原样落帧（引擎帧尾统一落位）
  });

  it('极小终端：流高超 region.height − 1 时 bottomHeight 夹至 height − 1（转录区保底 1 行、gap 不画）', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    root.setFixedLayout(BASIC); // 流高 4
    const plan = root.plan({ row: 0, col: 0, width: COLS, height: 5 });
    expect(plan.bottom).toEqual({ row: 1, col: 0, width: COLS, height: 4 });
    expect(plan.gap).toBe(0); // 转录区仅 1 行 → 不画
    expect(plan.transcript.height).toBe(1);
    // area 短于流高（4 行屏）：BottomArea 退化路径如实落入（编排预算与 area 失配——仅极小屏可达）
    const tight = root.plan({ row: 0, col: 0, width: COLS, height: 4 });
    expect(tight.bottom?.height).toBe(3);
  });

  it('底部区 area.height 与顺序流实占高逐行相等（owned 常态不落 BottomArea 退化路径）', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    root.setFixedLayout(layoutOf(textSeg('tool', 2, 'tool'), textSeg('ask', 1, 'ask')));
    const plan = root.plan(REGION24);
    expect(plan.bottom?.height).toBe(bottomFlowHeight(plan.bottomInput));
    expect(plan.bottom).toEqual({ row: 17, col: 0, width: COLS, height: 7 }); // tool 2 + ask 1 + editor 3 + status 1
    const rows = readAll(renderFrame(root));
    expect(rows[17]).toBe('tool-0');
    expect(rows[18]).toBe('tool-1');
    expect(rows[19]).toBe('ask-0');
    expect(rows[20]).toBe('ed-0');
    expect(rows[23]).toBe('st-0');
  });

  it('首帧前无布局：整屏转录区、无底部区、无 gap（Engine.start 后 renderNow 同步首帧零空白 tick 的空形）', () => {
    const root = new OwnedRoot({ transcriptView: () => null });
    const plan = root.plan(REGION24);
    expect(plan).toMatchObject({ rowsAbove: 24, gap: 0, bottom: null, hasBottomView: false });
    expect(plan.transcript).toEqual(REGION24);
    expect(readAll(renderFrame(root)).every((line) => line === '')).toBe(true);
  });
});

describe('OwnedRoot 条件 gap 行（§5.2 R-j）', () => {
  it('栈空 → 1 行；非 full 视图在场 → 0 行；仅 full 视图在场仍 1 行；只读视图 → 0 行', () => {
    const stack = new ViewStack();
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView(), viewStack: stack });
    root.setFixedLayout(BASIC);
    expect(root.plan(REGION24).gap).toBe(1);
    stack.push(inlineView('iv', 2));
    const withView: OwnedFramePlan = root.plan(REGION24);
    expect(withView.gap).toBe(0);
    expect(withView.hasBottomView).toBe(true);
    expect(withView.transcript.height).toBe(20); // gap 让出 → 转录区吃满
    stack.contents[0]!.completion = () => 'cancelled';
    stack.routeEvent({
      kind: 'key',
      key: 'escape',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    expect(stack.size).toBe(0);
    stack.push(fullView('fv'));
    expect(root.plan(REGION24).gap).toBe(1); // 横幅门 / gap 门只按非 full 视图判
    const ro = new OwnedRoot({
      transcriptView: () => new TranscriptView(),
      viewStack: stack,
      readOnlyView: () => true,
    });
    ro.setFixedLayout(BASIC);
    expect(ro.plan(REGION24).gap).toBe(0);
  });
});

describe('OwnedRoot 转录区渲染与瞬时行尾随（B6 对 B5 的最小加法）', () => {
  it('follow 态贴尾渲染进转录区；视图 render 收到转录区矩形', () => {
    const view = new TranscriptView();
    view.syncCells(denseCells(30));
    const renderSpy = vi.spyOn(view, 'render');
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(BASIC);
    const rows = readAll(renderFrame(root));
    const region = renderSpy.mock.calls[0]![1];
    expect(region).toEqual({ row: 0, col: 0, width: COLS, height: 19 });
    expect(rows[18]).toBe('row-29'); // 超一屏贴尾（gap 行之上）
    expect(rows[0]).toBe('row-11');
    expect(rows[19]).toBe('');
  });

  it('瞬时行尾随单元排在 durable 末块之后、末位活槽之前（与 inline「归 durable 末」同序）', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [userBlock('甲')], offset: 0 }, { trailingCells: [transientCell('t1', '提示：已保存')] });
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(BASIC);
    const linesOf = (): string[] => readAll(renderFrame(root)).filter((line) => line !== '');
    let lines = linesOf();
    const idxA = lines.findIndex((l) => l.includes('甲'));
    const idxT = lines.findIndex((l) => l.includes('提示：已保存'));
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxT).toBe(idxA + 1); // 紧随 durable 末块（无块间空行——瞬时行无前垫）
    // 开槽：瞬时行仍在 durable 末之后、活槽之前
    view.sync(
      { blocks: [userBlock('甲'), streamingBlock('活槽正文')], offset: 0 },
      { trailingCells: [transientCell('t1', '提示：已保存')] },
    );
    lines = linesOf();
    const idxSlot = lines.findIndex((l) => l.includes('活槽正文'));
    expect(idxSlot).toBeGreaterThan(lines.findIndex((l) => l.includes('提示：已保存')));
    // 清空尾随（repaint / resize 权威重建）即退场
    view.sync({ blocks: [userBlock('甲'), streamingBlock('活槽正文')], offset: 0 }, { trailingCells: [] });
    expect(linesOf().some((l) => l.includes('提示：已保存'))).toBe(false);
  });
});

describe('OwnedRoot 空态引导（§6.1：画转录区中央）', () => {
  it('行居中 + 列居中；转录区容不下全组行诚实缺席', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    root.setFixedLayout(BASIC);
    root.setEmptyGuide([' _', '(_)', ' berry-agent', '', ' 输入消息开始对话']);
    const rows = readAll(renderFrame(root)); // 转录区 19 行
    const startRow = Math.floor((19 - 5) / 2); // 7
    const width = 17; // ' 输入消息开始对话' = 1 + 8 × 2
    const startCol = Math.floor((COLS - width) / 2); // 11
    expect(rows[startRow + 2]!.trimStart()).toBe('berry-agent');
    expect(rows[startRow + 2]!.indexOf('berry-agent')).toBe(startCol + 1); // 保留夹具缩进 1
    expect(rows[startRow + 4]!.indexOf('输入消息开始对话')).toBe(startCol + 1);
    expect(rows[startRow - 1]).toBe('');
    // 转录区 1 行（5 行屏）容不下 5 行引导 → 零画出
    expect(readAll(renderFrame(root, 5, { row: 0, col: 0, width: COLS, height: 5 })).join('\n')).not.toContain(
      'berry-agent',
    );
    root.setEmptyGuide(null);
    expect(readAll(renderFrame(root)).join('\n')).not.toContain('输入消息开始对话');
  });

  it('【修前红】头卡占 4 行、转录区缩到 12 行时引导不覆穿头卡：起笔位取转录区顶在场占行之后（原固定保留 3 行）', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [sessionHeader()], offset: 0 });
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(layoutOf(textSeg('task', 7, 'task'))); // 流高 11 → 转录区 12 行（底部面板增高后的实拍几何）
    const bare = readAll(renderFrame(root));
    const headerRows = headerRowsOf(bare);
    expect(headerRows).toBe(4);
    root.setEmptyGuide([...LOGO_GUIDE]);
    const rows = readAll(renderFrame(root));
    // 头卡各行零改写（修前：居中位落在第 4 行，引导顶行覆穿工作区路径行）
    expect(rows.slice(0, headerRows)).toEqual(bare.slice(0, headerRows));
    expect(rows[headerRows]!.trim()).toBe('_'); // 引导紧随头卡之后起笔
    expect(rows[headerRows + 2]!.trimStart()).toBe('berry-agent');
    expect(rows[headerRows + 4]!.indexOf('输入消息开始对话')).toBe(12);
  });

  it('头卡带权限词行占 5 行、转录区 13 行（居中位会落进头卡）：仍画在头卡之后', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [sessionHeader('无沙箱')], offset: 0 });
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(layoutOf(textSeg('task', 6, 'task'))); // 流高 10 → 转录区 13 行
    const bare = readAll(renderFrame(root));
    const headerRows = headerRowsOf(bare);
    expect(headerRows).toBe(5);
    root.setEmptyGuide([...LOGO_GUIDE]);
    const rows = readAll(renderFrame(root));
    expect(rows.slice(0, headerRows)).toEqual(bare.slice(0, headerRows));
    expect(rows[headerRows]!.trim()).toBe('_');
    expect(rows[headerRows + 4]!.indexOf('输入消息开始对话')).toBe(12);
  });

  it('头卡 4 行 + 引导 5 行恰好占满 9 行转录区：紧随头卡画出；转录区再少 1 行诚实缺席', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [sessionHeader()], offset: 0 });
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(BASIC); // 流高 4
    const regionOf = (rows: number): Region => ({ row: 0, col: 0, width: COLS, height: rows });
    const bareNine = readAll(renderFrame(root, 14, regionOf(14))); // rowsAbove 10 → 转录区 9 行
    expect(headerRowsOf(bareNine)).toBe(4);
    root.setEmptyGuide([...LOGO_GUIDE]);
    const nine = readAll(renderFrame(root, 14, regionOf(14)));
    expect(nine.slice(0, 4)).toEqual(bareNine.slice(0, 4));
    expect(nine[4]!.trim()).toBe('_');
    expect(nine[8]!.indexOf('输入消息开始对话')).toBe(12);
    const eight = readAll(renderFrame(root, 13, regionOf(13))); // 转录区 8 行
    expect(eight.slice(0, 4)).toEqual(bareNine.slice(0, 4));
    expect(eight.join('\n')).not.toContain('输入消息开始对话'); // 引导专属文案（头卡标题行自带产品名，不能拿它判缺席）
  });

  it('固定下限 3 行有锁：顶侧占行不足 3 行（无视图 / 头卡仅 2 行）时保留行仍取 3，小屏下引导不贴顶', () => {
    const region13 = { row: 0, col: 0, width: COLS, height: 13 }; // 流高 4 → 转录区 8 行；居中位本应落在第 1 行
    // 无视图（首帧前 / 会话记录未建立）：顶侧 3 行保留，引导自第 4 行起笔
    const noView = new OwnedRoot({ transcriptView: () => null });
    noView.setFixedLayout(BASIC);
    noView.setEmptyGuide([...LOGO_GUIDE]);
    const rows = readAll(renderFrame(noView, 13, region13));
    expect(rows.slice(0, 3)).toEqual(['', '', '']);
    expect(rows[3]!.trim()).toBe('_');
    expect(rows[7]!.indexOf('输入消息开始对话')).toBe(12);
    // 头卡仅 2 行（空模型 / 空目录——前导空行 + 标题行）：保留行同样取下限 3，引导紧接在保留行之后
    const view = new TranscriptView();
    view.sync({ blocks: [{ ...sessionHeader(), model: '', directory: '' }], offset: 0 });
    expect(view.topOccupiedRows(COLS, 8)).toBe(2);
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(BASIC);
    const bare = readAll(renderFrame(root, 13, region13));
    root.setEmptyGuide([...LOGO_GUIDE]);
    const withHeader = readAll(renderFrame(root, 13, region13));
    expect(withHeader.slice(0, 2)).toEqual(bare.slice(0, 2)); // 头卡两行零改写
    expect(withHeader[2]).toBe(''); // 保留行的第 3 行留空
    expect(withHeader[3]!.trim()).toBe('_');
    expect(withHeader[7]!.indexOf('输入消息开始对话')).toBe(12);
  });
});

describe('OwnedRoot 光标三问（§5.2 R-h）', () => {
  function scrolledDenseView(): TranscriptView {
    const view = new TranscriptView();
    view.syncCells(denseCells(30));
    view.setViewport(COLS, 19);
    view.scrollBy(-3);
    return view;
  }

  it('转录交互态在场 → composer 让光标给 footer（期 1 无交互 footer 即隐光标）', () => {
    const view = scrolledDenseView();
    expect(view.interaction?.kind).toBe('scrolled');
    expect(view.isFullyVisible).toBe(false);
    const root = new OwnedRoot({ transcriptView: () => view, transcriptInteraction: () => view.interaction });
    root.setFixedLayout(BASIC);
    expect(renderFrame(root).cursor).toBeNull();
  });

  it('(l) 全量可见离底态：interaction 仍报 scrolled 而 isFullyVisible 为真——驱动裁 null 后无提示、光标回 composer', () => {
    const shrink = new TranscriptView();
    shrink.syncCells(denseCells(30));
    shrink.setViewport(COLS, 19);
    shrink.scrollBy(-3);
    shrink.setViewport(COLS, 200);
    expect(shrink.interaction?.kind).toBe('scrolled');
    expect(shrink.isFullyVisible).toBe(true);
    const root = new OwnedRoot({
      transcriptView: () => shrink,
      transcriptInteraction: () => (shrink.isFullyVisible ? null : shrink.interaction),
    });
    root.setFixedLayout(BASIC);
    expect(renderFrame(root).cursor).toMatchObject({ row: 21, col: 2 });
    // 底随态零变化：follow 态 interaction 恒 null
    const follow = new TranscriptView();
    follow.syncCells(denseCells(3));
    expect(follow.interaction).toBeNull();
    expect(follow.isFullyVisible).toBe(true);
  });

  it('栈顶 Inline 视图声明 → 用之（编辑器出流、草稿不销毁只不呈现；composer 光标不外溢）', () => {
    const stack = new ViewStack();
    const view = inlineView('iv', 2, { rowOff: 1, col: 3 });
    stack.push(view);
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView(), viewStack: stack });
    root.setFixedLayout(
      layoutOf({ id: 'overlay', height: 2, render: (buffer, region) => view.render(buffer, region) }),
    );
    const grid = renderFrame(root);
    expect(grid.cursor).toMatchObject({ row: 22, col: 3 });
    const rows = readAll(grid);
    expect(rows[21]).toBe('iv#0'); // 栈顶 Inline 视图替换 composer 位
    expect(rows[22]).toBe('iv#1');
    expect(rows[23]).toBe('st-0');
    expect(rows.join('\n')).not.toContain('ed-');
  });
});

describe('OwnedRoot 弹层 overlay 与 R-f 降级（§2.5-5 / §5.2 R-f）', () => {
  it('overlay 形：转录区几何零变、弹层覆画在 composer.row − height 起并清底', () => {
    const view = new TranscriptView();
    view.syncCells(denseCells(30));
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(BASIC);
    const before = root.plan(REGION24);
    root.setFixedLayout(layoutOf(textSeg('popup', 4, 'pop')));
    const after = root.plan(REGION24);
    expect(after.transcript).toEqual(before.transcript);
    expect(after.bottom).toEqual(before.bottom);
    expect(after.bottomInput.options.popupPlacement).toBe('overlay');
    const rows = readAll(renderFrame(root));
    expect(rows[16]).toBe('pop-0'); // composer.row 20 − 高 4 = 16
    expect(rows[19]).toBe('pop-3'); // 覆盖 gap 行
    expect(rows[15]).toBe('row-26'); // 覆画顶之上转录行原样
    expect(rows[17]).toBe('pop-1'); // 清底：底层 'row-28' 残字被擦（未清则 'pop-1' + '8'）
    expect(rows[20]).toBe('ed-0');
  });

  it('R-f 降级：task 段在场 → overlay 降 above-composer（弹层占流、转录区收缩）', () => {
    const view = new TranscriptView();
    view.syncCells(denseCells(30));
    const root = new OwnedRoot({ transcriptView: () => view });
    root.setFixedLayout(layoutOf(textSeg('task', 1, 'task'), textSeg('popup', 4, 'pop')));
    const plan = root.plan(REGION24);
    expect(plan.bottomInput.options.popupPlacement).toBe('overlay'); // 声明值
    expect(plan.bottom).toEqual({ row: 15, col: 0, width: COLS, height: 9 }); // task 1 + popup 4 + editor 3 + status 1——弹层进流
    expect(plan.transcript.height).toBe(14); // 24 − 9 − gap 1
    const rows = readAll(renderFrame(root));
    expect(rows[14]).toBe('');
    expect(rows[15]).toBe('task-0');
    expect(rows[16]).toBe('pop-0');
    expect(rows[19]).toBe('pop-3');
    expect(rows[20]).toBe('ed-0');
    expect(rows[0]).toBe('row-16'); // 转录区收缩至 14 行：尾窗自 row-16 起
    expect(rows[13]).toBe('row-29'); // 贴尾
  });

  it('转录交互态 / 失焦 → 弹层 hidden（零高零画）', () => {
    const view = new TranscriptView();
    view.syncCells(denseCells(30));
    const root = new OwnedRoot({ transcriptView: () => view, transcriptInteraction: () => ({ kind: 'scrolled' }) });
    root.setFixedLayout(layoutOf(textSeg('popup', 4, 'pop')));
    const plan = root.plan(REGION24);
    expect(plan.bottomInput.options.popupPlacement).toBe('overlay');
    expect(plan.bottom?.height).toBe(4); // 弹层出流
    expect(readAll(renderFrame(root)).join('\n')).not.toContain('pop-');
    const unfocused = new OwnedRoot({ transcriptView: () => view });
    unfocused.setFixedLayout(layoutOf(textSeg('popup', 4, 'pop')), { unfocused: true });
    expect(unfocused.plan(REGION24).bottom?.height).toBe(4);
    expect(readAll(renderFrame(unfocused)).join('\n')).not.toContain('pop-');
  });
});

describe('OwnedRoot 对 B4 BottomArea 的最小加法锁（owned 接线：ask 提示行迁编辑器上方）', () => {
  it('ask 段在编辑器上方（owned Codex 序）时 composer 不被恒保段账多夹一行', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    root.setFixedLayout({ columns: COLS, total: 5, segments: [textSeg('ask', 1, 'ask'), EDITOR_SEG, STATUS_SEG] });
    const region10: Region = { row: 0, col: 0, width: COLS, height: 10 };
    expect(root.plan(region10).bottom).toEqual({ row: 5, col: 0, width: COLS, height: 5 });
    const rows = readAll(renderFrame(root, 10, region10));
    expect(rows[5]).toBe('ask-0'); // 编辑器上方
    expect(rows[6]).toBe('ed-0');
    expect(rows[8]).toBe('ed-2'); // 编辑器满高 3 行（修前：被 ask 的恒保账夹成 2 行）
    expect(rows[9]).toBe('st-0');
  });

  it('maxHeight 夹帽入流：editor 段超帽按 SurfaceOptions.maxHeight 收口（底部区高随流）', () => {
    const root = new OwnedRoot({ transcriptView: () => new TranscriptView() });
    const cap = 5;
    root.setFixedLayout(
      { columns: COLS, total: 10, segments: [textSeg('editor', 9, 'ed'), STATUS_SEG] },
      { maxHeight: cap },
    );
    const plan = root.plan(REGION24);
    expect(plan.bottom).toEqual({ row: 18, col: 0, width: COLS, height: cap + 1 }); // editor 夹至帽 5 + status 1
    expect(plan.bottomInput.options.maxHeight).toBe(cap);
    const rows = readAll(renderFrame(root));
    expect(rows[18]).toBe('ed-0');
    expect(rows[22]).toBe('ed-4');
    expect(rows[23]).toBe('st-0');
  });

  it('ownedSurfaceOptions：声明值折叠（ownsScreen true / overlay 缺省 / maxHeight = editorHeightCapForMode / composerGap 在场）', () => {
    expect(ownedSurfaceOptions({ mouseReachable: false }, 24)).toMatchObject({
      ownsScreen: true,
      popupPlacement: 'overlay',
      mouseReachable: false,
      maxHeight: 16,
      separateStatusLine: false,
      composerGap: true,
    });
    expect(ownedSurfaceOptions({ mouseReachable: true }, 24).mouseReachable).toBe(true);
    expect(ownedSurfaceOptions({}, 10).maxHeight).toBe(8); // min(rows, max(8, floor(rows × 2/3)))
    expect(centeredDialogWidth(COLS)).toBe(36);
  });
});
