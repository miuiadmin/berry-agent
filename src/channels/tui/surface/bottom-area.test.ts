/**
 * `BottomArea` 底部区几何单源回归锁（屏幕模型 B4——tui-screen 设计稿 §2.5 / §5.2 / §6.2 / §9.1）：
 * 1. 六旋钮坐标表全 12 用例（inline / owned 各 6 种：`maxHeight` / `popupPlacement` /
 *    `separateStatusLine` / `transcriptInteraction` / `unfocused` / `mouseReachable`）；
 * 2. Inline 视图替换 composer 帧断言（owned 替换 composer、草稿保留、弹层强制 hidden；
 *    inline 维持编辑器上方段）；
 * 3. Centered 对话框几何断言（宽 `(w-4).max(min(w,8)).min(72)` 覆盖 20/40/80/120、居中坐标、
 *    `isDialogBackdrop` 与背景清光标、前序 Inline 背景、`warningsActive` 闸）；
 * 4. R-f 降级映射表逐段帧断言（5 个触发段 vs 7 个不触发段 + `overlayTop` 钳制 + R-e 横幅门）；
 * 5. §2.5-1 落位全程零调用 `measure()` 断言；
 * 6. `setMaxHeight` 统一注入断言；
 * 7. R-d `'full'` 视图不进入底部区几何断言。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, type CellBuffer, type Region } from '../../engine/index.js';
import { EditorModel } from '../editor/editor-model.js';
import { EditorView } from '../editor/editor-view.js';
import { editorHeightCapForMode } from '../editor/height-cap.js';
import { inlineSurfaceOptions } from '../drivers/index.js';
import {
  BottomArea,
  EMPTY_BOTTOM_STACK,
  bottomFlowHeight,
  centeredDialogWidth,
  createFixedLayout,
  resolvePopupPlacement,
  ViewStack,
  type FixedSegment,
  type FixedSegmentId,
  type SurfaceOptions,
  type SurfaceView,
  type ViewPresentation,
} from './index.js';

/** 读回网格单行文本（trimEnd） */
function readRow(grid: CellGrid, row: number, width = grid.columns): string {
  let out = '';
  for (let c = 0; c < width; c++) {
    out += grid.getCell(row, c)?.grapheme ?? ' ';
  }
  return out.trimEnd();
}

/** 构造简单文本渲染段（每行写出 `<label>-<i>`，可选声明光标） */
function textSeg(
  id: FixedSegmentId,
  height: number,
  label: string = id,
  opts?: { cursor?: { rowOff: number; col: number }; cursorOwner?: boolean },
): FixedSegment {
  return {
    id,
    height,
    cursorOwner: opts?.cursorOwner,
    render: (buffer: CellBuffer, region: Region) => {
      for (let r = 0; r < region.height; r++) {
        buffer.writeText(region.row + r, region.col, `${label}-${r}`);
      }
      if (opts?.cursor !== undefined) {
        buffer.setCursor(region.row + opts.cursor.rowOff, region.col + opts.cursor.col);
      }
    },
  };
}

/** measure 间谍类型（锁定零调用律——被调即抛） */
type MeasureSpy = ReturnType<typeof vi.fn<(width: number) => number>>;

/** 构造带 spy 的 SurfaceView（measure 默认抛错以锁定零调用律） */
function makeView(
  presentation: ViewPresentation,
  label: string,
  opts?: {
    onSetMaxHeight?: (h: number) => void;
    cursor?: { rowOff: number; col: number };
    measureSpy?: MeasureSpy;
  },
): SurfaceView {
  const measureSpy: MeasureSpy =
    opts?.measureSpy ??
    vi.fn<(width: number) => number>(() => {
      throw new Error('BottomArea 不得调用 measure()');
    });
  return {
    presentation: () => presentation,
    measure: measureSpy,
    setMaxHeight: (h: number) => opts?.onSetMaxHeight?.(h),
    render: (buffer: CellBuffer, region: Region) => {
      for (let r = 0; r < region.height; r++) {
        buffer.writeText(region.row + r, region.col, `${label}-${r}`);
      }
      if (opts?.cursor !== undefined) {
        buffer.setCursor(region.row + opts.cursor.rowOff, region.col + opts.cursor.col);
      }
    },
    handleEvent: () => true,
  };
}

/** 构造 inline / owned 基准 SurfaceOptions */
function inlineOptions(overrides: Partial<SurfaceOptions> = {}): SurfaceOptions {
  return {
    ownsScreen: false,
    popupPlacement: 'above-composer',
    mouseReachable: false,
    maxHeight: null,
    separateStatusLine: false,
    unfocused: false,
    ...overrides,
  };
}

function ownedOptions(rows = 24, overrides: Partial<SurfaceOptions> = {}): SurfaceOptions {
  return {
    ownsScreen: true,
    popupPlacement: 'overlay',
    mouseReachable: false,
    maxHeight: editorHeightCapForMode(rows, 'owned'),
    separateStatusLine: false,
    overlayTop: 0,
    unfocused: false,
    ...overrides,
  };
}

/* ============================================================================
 * 1. 六旋钮坐标表全 12 用例（设计稿 §9.1：inline × 6 + owned × 6）
 * ============================================================================ */

describe('BottomArea 六旋钮坐标表（设计稿 §9.1——inline / owned 各 6 种）', () => {
  const W = 80;

  /* ---- 旋钮 1：maxHeight ---- */
  it('1a. [inline] maxHeight 恒 null：composer 不受显式帽夹紧（原样取牺牲梯分配高）', () => {
    const fixed = createFixedLayout(W, [
      textSeg('editor', 14, 'ed', { cursorOwner: true }),
      textSeg('status', 2, 'st'),
    ]);
    const area: Region = { row: 0, col: 0, width: W, height: 16 };
    const ba = new BottomArea({ layout: fixed, options: inlineOptions({ maxHeight: null }) });
    const plan = ba.layout(area);
    expect(plan.above).toBeNull();
    expect(plan.popup).toBeNull();
    expect(plan.composer).toEqual({ row: 0, col: 0, width: W, height: 14 });
    expect(plan.status).toEqual({ row: 14, col: 0, width: W, height: 2 });
    expect(plan.footer).toEqual({ row: 14, col: 0, width: W, height: 2 });
    expect(plan.effectivePopupPlacement).toBe('above-composer');
    expect(plan.cursorHost).toBe('composer');
  });

  it('1b. [owned] maxHeight = composer_height_limit：composer 矩形高夹到帽、超帽开右内衬列 dim ↑', () => {
    // 12 行屏 → owned 帽 = min(12, max(8, floor(12*2/3))) = 8
    const cap = editorHeightCapForMode(12, 'owned');
    expect(cap).toBe(8);
    const model = new EditorModel();
    model.setText(Array.from({ length: 12 }, (_, i) => `line${i + 1}`).join('\n'));
    const editorView = new EditorView(model, { maxVisibleLines: cap, padRows: 0 });
    editorView.setMaxHeight(cap);
    editorView.setFocused(true);

    const fixed = createFixedLayout(W, [
      { id: 'editor', height: 12, cursorOwner: true, render: (buf, reg) => editorView.render(buf, reg) },
      textSeg('status', 2, 'st'),
    ]);
    const grid = new CellGrid(W, 12);
    const area: Region = { row: 2, col: 0, width: W, height: 10 };
    const ba = new BottomArea({ layout: fixed, options: ownedOptions(12, { maxHeight: cap }) });
    const plan = ba.render(grid, area);

    expect(plan.above).toBeNull();
    expect(plan.popup).toBeNull();
    expect(plan.composer).toEqual({ row: 2, col: 0, width: W, height: 8 }); // 夹到帽 8
    expect(plan.status).toEqual({ row: 10, col: 0, width: W, height: 2 });
    expect(plan.footer).toEqual({ row: 10, col: 0, width: W, height: 2 });
    expect(plan.cursorHost).toBe('composer');
    // 超帽开右内衬列单列 dim ↑（col = W - 1 = 79）
    expect(grid.getCell(2, W - 1)?.grapheme).toBe('↑');
    expect(grid.getCell(2, W - 1)?.style.dim).toBe(true);
  });

  /* ---- 旋钮 2：popupPlacement ---- */
  it('2a. [inline] popupPlacement 恒 above-composer：popup 占 above 槽、composer.row = popup.bottom、footer 落底', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 2, 'st'),
    ]);
    const area: Region = { row: 0, col: 0, width: W, height: 9 };
    const ba = new BottomArea({ layout: fixed, options: inlineOptions({ popupPlacement: 'above-composer' }) });
    const plan = ba.layout(area);
    expect(plan.effectivePopupPlacement).toBe('above-composer');
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 3 });
    expect(plan.popup).toEqual({ row: 0, col: 0, width: W, height: 3 });
    expect(plan.composer).toEqual({ row: 3, col: 0, width: W, height: 4 });
    expect(plan.status).toEqual({ row: 7, col: 0, width: W, height: 2 });
    expect(plan.footer).toEqual({ row: 7, col: 0, width: W, height: 2 });
    expect(plan.cursorHost).toBe('composer');
  });

  it('2b. [owned] popupPlacement 三态：overlay 悬浮不占布局高 / 触发降级转 above-composer / hidden 零高零画', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 2, 'st'),
    ]);
    const area: Region = { row: 10, col: 0, width: W, height: 6 };

    // overlay 缺省：不占布局高，浮于 composer.row - 3 = 7 起
    const gridOverlay = new CellGrid(W, 20);
    gridOverlay.writeText(8, 0, 'TRANSCRIPT-UNDERNEATH');
    const overlayPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(20, { popupPlacement: 'overlay', overlayTop: 0 }),
    }).render(gridOverlay, area);
    expect(overlayPlan.effectivePopupPlacement).toBe('overlay');
    expect(overlayPlan.above).toBeNull();
    expect(overlayPlan.composer).toEqual({ row: 10, col: 0, width: W, height: 4 });
    expect(overlayPlan.popup).toEqual({ row: 7, col: 0, width: W, height: 3 });
    expect(overlayPlan.status).toEqual({ row: 14, col: 0, width: W, height: 2 });
    expect(overlayPlan.footer).toEqual({ row: 14, col: 0, width: W, height: 2 });
    expect(readRow(gridOverlay, 8)).toBe('pop-1'); // 清底后覆画，底层转录不透字

    // hidden：零高度零画出
    const gridHidden = new CellGrid(W, 20);
    gridHidden.writeText(8, 0, 'TRANSCRIPT-KEPT');
    const hiddenPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(20, { popupPlacement: 'hidden' }),
    }).render(gridHidden, area);
    expect(hiddenPlan.effectivePopupPlacement).toBe('hidden');
    expect(hiddenPlan.above).toBeNull();
    expect(hiddenPlan.popup).toBeNull();
    expect(hiddenPlan.composer).toEqual({ row: 10, col: 0, width: W, height: 4 });
    expect(readRow(gridHidden, 8)).toBe('TRANSCRIPT-KEPT'); // 零画出

    // R-f 触发降级（todo 在场）→ 转 above-composer 占位
    const downgradedFixed = createFixedLayout(W, [
      textSeg('todo', 2, 'td'),
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 2, 'st'),
    ]);
    const downgradedPlan = new BottomArea({
      layout: downgradedFixed,
      options: ownedOptions(20, { popupPlacement: 'overlay', overlayTop: 0 }),
    }).layout({ row: 5, col: 0, width: W, height: 11 });
    expect(downgradedPlan.effectivePopupPlacement).toBe('above-composer');
    expect(downgradedPlan.above).toEqual({ row: 5, col: 0, width: W, height: 5 });
    expect(downgradedPlan.popup).toEqual({ row: 7, col: 0, width: W, height: 3 });
    expect(downgradedPlan.composer).toEqual({ row: 10, col: 0, width: W, height: 4 });
  });

  /* ---- 旋钮 3：separateStatusLine ---- */
  it('3a. [inline] separateStatusLine 恒 false：status 高即 budget.status(1..2)、行 3 归 JobPanel 段', () => {
    const fixed = createFixedLayout(W, [
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 2, 'st'),
      textSeg('jobs', 1, 'jb'),
    ]);
    const plan = new BottomArea({
      layout: fixed,
      options: inlineOptions({ separateStatusLine: false }),
    }).layout({ row: 0, col: 0, width: W, height: 7 });
    expect(plan.composer).toEqual({ row: 0, col: 0, width: W, height: 4 });
    expect(plan.status).toEqual({ row: 4, col: 0, width: W, height: 2 }); // 高 = 2，不含 jobs
    expect(plan.footer).toEqual({ row: 6, col: 0, width: W, height: 1 }); // 底栈带末段 = jobs
  });

  it('3b. [owned] separateStatusLine 恒 false：与 inline 同享 V-4 三行栈，status 位于 composer 下且高 1..2', () => {
    const fixed = createFixedLayout(W, [
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
      textSeg('jobs', 2, 'jb'),
    ]);
    const plan = new BottomArea({
      layout: fixed,
      options: ownedOptions(24, { separateStatusLine: false }),
    }).layout({ row: 17, col: 0, width: W, height: 7 });
    expect(plan.composer).toEqual({ row: 17, col: 0, width: W, height: 4 });
    expect(plan.status).toEqual({ row: 21, col: 0, width: W, height: 1 });
    expect(plan.footer).toEqual({ row: 22, col: 0, width: W, height: 2 });
  });

  /* ---- 旋钮 4：transcriptInteraction ---- */
  it('4a. [inline] transcriptInteraction 恒 null：弹层不被强制 hidden、光标归 composer', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 2, 'pop'),
      textSeg('editor', 3, 'ed', { cursor: { rowOff: 0, col: 4 }, cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const grid = new CellGrid(W, 6);
    const plan = new BottomArea({
      layout: fixed,
      options: inlineOptions(),
      transcriptInteraction: null,
    }).render(grid, { row: 0, col: 0, width: W, height: 6 });
    expect(plan.effectivePopupPlacement).toBe('above-composer');
    expect(plan.popup).toEqual({ row: 0, col: 0, width: W, height: 2 });
    expect(plan.cursorHost).toBe('composer');
    expect(grid.cursor).toEqual({ row: 2, col: 4, visible: true });
  });

  it('4b. [owned] transcriptInteraction 非空：弹层强制 hidden、光标让位 footer（无列隐光标 / 有列投 footer）', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 3, 'ed', { cursor: { rowOff: 0, col: 5 }, cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const area: Region = { row: 10, col: 0, width: W, height: 4 };

    // 期 1 离底态（无 cursorColumn）：隐光标、弹层 hidden
    const scrolledGrid = new CellGrid(W, 16);
    const scrolledPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(16),
      transcriptInteraction: { kind: 'scrolled' },
    }).render(scrolledGrid, area);
    expect(scrolledPlan.effectivePopupPlacement).toBe('hidden');
    expect(scrolledPlan.popup).toBeNull();
    expect(scrolledPlan.above).toBeNull();
    expect(scrolledPlan.composer).toEqual({ row: 10, col: 0, width: W, height: 3 });
    expect(scrolledPlan.footer).toEqual({ row: 13, col: 0, width: W, height: 1 });
    expect(scrolledPlan.cursorHost).toBe('footer');
    expect(scrolledGrid.cursor).toBeNull();

    // 期 2 查找态（带 cursorColumn）：光标投影到 footer 首行指定列
    const searchGrid = new CellGrid(W, 16);
    const searchPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(16),
      transcriptInteraction: { kind: 'searching', footerText: '/foo', cursorColumn: 4 },
    }).render(searchGrid, area);
    expect(searchPlan.cursorHost).toBe('footer');
    expect(searchGrid.cursor).toEqual({ row: 13, col: 4, visible: true });
  });

  /* ---- 旋钮 5：unfocused ---- */
  it('5a. [inline] unfocused = false：弹层正常 above-composer 呈现', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 2, 'pop'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({
      layout: fixed,
      options: inlineOptions({ unfocused: false }),
    }).layout({ row: 0, col: 0, width: W, height: 6 });
    expect(plan.effectivePopupPlacement).toBe('above-composer');
    expect(plan.popup).toEqual({ row: 0, col: 0, width: W, height: 2 });
  });

  it('5b. [owned] unfocused = true：弹层强制 hidden 零高零画；恢复 false 后弹层立即可恢复', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const area: Region = { row: 10, col: 0, width: W, height: 4 };
    const unfocusedPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(16, { unfocused: true }),
    }).layout(area);
    expect(unfocusedPlan.effectivePopupPlacement).toBe('hidden');
    expect(unfocusedPlan.popup).toBeNull();
    expect(unfocusedPlan.above).toBeNull();
    expect(unfocusedPlan.composer).toEqual({ row: 10, col: 0, width: W, height: 3 });
    expect(unfocusedPlan.footer).toEqual({ row: 13, col: 0, width: W, height: 1 });

    // 复焦后同一 FixedLayout（query/选中未销毁）恢复 overlay
    const focusedPlan = new BottomArea({
      layout: fixed,
      options: ownedOptions(16, { unfocused: false }),
    }).layout(area);
    expect(focusedPlan.effectivePopupPlacement).toBe('overlay');
    expect(focusedPlan.popup).toEqual({ row: 7, col: 0, width: W, height: 3 });
  });

  /* ---- 旋钮 6：mouseReachable ---- */
  it('6a. [inline] mouseReachable 恒 false：不动五矩形坐标', () => {
    const fixed = createFixedLayout(W, [
      textSeg('todo', 2, 'td'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const area: Region = { row: 0, col: 0, width: W, height: 6 };
    const plan = new BottomArea({ layout: fixed, options: inlineOptions({ mouseReachable: false }) }).layout(area);
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 2 });
    expect(plan.composer).toEqual({ row: 2, col: 0, width: W, height: 3 });
    expect(plan.status).toEqual({ row: 5, col: 0, width: W, height: 1 });
    expect(plan.footer).toEqual({ row: 5, col: 0, width: W, height: 1 });
    expect(plan.popup).toBeNull();
  });

  it('6b. [owned] mouseReachable 翻转（false / true）：五矩形坐标完全不变', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 2, 'pop'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const area: Region = { row: 10, col: 0, width: W, height: 4 };
    const off = new BottomArea({ layout: fixed, options: ownedOptions(16, { mouseReachable: false }) }).layout(area);
    const on = new BottomArea({ layout: fixed, options: ownedOptions(16, { mouseReachable: true }) }).layout(area);
    expect(on.above).toEqual(off.above);
    expect(on.composer).toEqual(off.composer);
    expect(on.popup).toEqual(off.popup);
    expect(on.status).toEqual(off.status);
    expect(on.footer).toEqual(off.footer);
    expect(on.effectivePopupPlacement).toBe(off.effectivePopupPlacement);
    expect(on.cursorHost).toBe(off.cursorHost);
  });
});

/* ============================================================================
 * 2. R-b Inline 视图替换 composer 帧断言
 * ============================================================================ */

describe('BottomArea R-b Inline 视图分诊', () => {
  it('owned 模式下栈顶 inline 视图替换 composer 区（不渲染 editor、弹层强制 hidden、光标归视图）', () => {
    const stack = new ViewStack();
    const view = makeView('inline', 'approval', { cursor: { rowOff: 1, col: 3 } });
    stack.push(view);

    let editorRendered = false;
    const fixed = createFixedLayout(60, [
      textSeg('banner', 1, 'ban'),
      textSeg('popup', 2, 'pop'),
      { id: 'approval', height: 4, render: (buf, reg) => view.render(buf, reg) },
      {
        id: 'editor',
        height: 3,
        cursorOwner: true,
        render: () => {
          editorRendered = true;
        },
      },
      textSeg('status', 1, 'st'),
    ]);
    const grid = new CellGrid(60, 10);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(10), stack }).render(grid, {
      row: 2,
      col: 0,
      width: 60,
      height: 5,
    });

    expect(editorRendered).toBe(false); // editor 不画（草稿留在模型不销毁）
    expect(plan.effectivePopupPlacement).toBe('hidden');
    expect(plan.popup).toBeNull();
    expect(plan.above).toBeNull(); // banner 在栈非空时隐藏
    expect(plan.composer).toEqual({ row: 2, col: 0, width: 60, height: 4 });
    expect(plan.status).toEqual({ row: 6, col: 0, width: 60, height: 1 });
    expect(plan.topViewPresentation).toBe('inline');
    expect(plan.cursorHost).toBe('view');
    expect(readRow(grid, 2)).toBe('approval-0');
    expect(readRow(grid, 5)).toBe('approval-3');
    expect(readRow(grid, 6)).toBe('st-0');
    expect(grid.cursor).toEqual({ row: 3, col: 3, visible: true });
  });

  it('inline 模式下栈顶 inline 视图维持编辑器上方段（§6.2 裁定 1：不替换 composer）', () => {
    const stack = new ViewStack();
    const view = makeView('inline', 'select');
    stack.push(view);

    const fixed = createFixedLayout(60, [
      { id: 'overlay', height: 3, render: (buf, reg) => view.render(buf, reg) },
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const grid = new CellGrid(60, 7);
    const plan = new BottomArea({ layout: fixed, options: inlineOptions(), stack }).render(grid, {
      row: 0,
      col: 0,
      width: 60,
      height: 7,
    });

    expect(plan.above).toEqual({ row: 0, col: 0, width: 60, height: 3 });
    expect(plan.composer).toEqual({ row: 3, col: 0, width: 60, height: 3 });
    expect(plan.status).toEqual({ row: 6, col: 0, width: 60, height: 1 });
    expect(plan.cursorHost).toBe('view');
    expect(readRow(grid, 0)).toBe('select-0');
    expect(readRow(grid, 3)).toBe('ed-0');
  });
});

/* ============================================================================
 * 3. R-c Centered 对话框几何断言
 * ============================================================================ */

describe('BottomArea R-c Centered 对话框几何与背景', () => {
  it.each([
    { w: 20, expectedW: 16, expectedCol: 2 },
    { w: 40, expectedW: 36, expectedCol: 2 },
    { w: 80, expectedW: 72, expectedCol: 4 },
    { w: 120, expectedW: 72, expectedCol: 24 },
    { w: 10, expectedW: 8, expectedCol: 1 },
    { w: 6, expectedW: 6, expectedCol: 0 },
  ])('窄宽 $w：dialog 宽 = $expectedW、水平居中 col = $expectedCol', ({ w, expectedW, expectedCol }) => {
    expect(centeredDialogWidth(w)).toBe(expectedW);
    const stack = new ViewStack();
    const dialogView = makeView('centered', 'confirm');
    stack.push(dialogView);

    const fixed = createFixedLayout(w, [
      textSeg('editor', 4, 'ed', { cursor: { rowOff: 0, col: 2 }, cursorOwner: true }),
      textSeg('status', 2, 'st'),
      { id: 'overlay', height: 4, render: (buf, reg) => dialogView.render(buf, reg) },
    ]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(12), stack }).layout({
      row: 2,
      col: 0,
      width: w,
      height: 8,
    });

    expect(plan.isDialogBackdrop).toBe(true);
    expect(plan.topViewPresentation).toBe('centered');
    expect(plan.effectivePopupPlacement).toBe('hidden');
    expect(plan.cursorHost).toBe('view');
    expect(plan.dialog).toEqual({
      row: 2 + Math.floor((8 - 4) / 2), // row 4
      col: expectedCol,
      width: expectedW,
      height: 4,
    });
  });

  it('背景先画（清背景光标）→ 对话框清底居中覆画并接管光标；前序 Inline 视图作背景', () => {
    const stack = new ViewStack();
    const baseInline = makeView('inline', 'picker', { cursor: { rowOff: 0, col: 1 } });
    const confirmDialog = makeView('centered', 'dlg', { cursor: { rowOff: 1, col: 2 } });
    stack.push(baseInline);
    stack.push(confirmDialog);

    const fixed = createFixedLayout(40, [
      { id: 'overlay', height: 6, render: (buf, reg) => baseInline.render(buf, reg) },
      textSeg('editor', 3, 'ed'),
      { id: 'overlay', height: 2, render: (buf, reg) => confirmDialog.render(buf, reg) },
      textSeg('status', 2, 'st'),
    ]);
    const grid = new CellGrid(40, 10);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(10), stack }).render(grid, {
      row: 0,
      col: 0,
      width: 40,
      height: 8,
    });

    expect(plan.isDialogBackdrop).toBe(true);
    expect(plan.composer).toEqual({ row: 0, col: 0, width: 40, height: 6 }); // 前序 Inline 占背景 composer 位
    expect(plan.dialog).toEqual({ row: 3, col: 2, width: 36, height: 2 });
    // 背景可见行未被对话框覆盖
    expect(readRow(grid, 0)).toBe('picker-0');
    // 对话框行：左缘 2 列仍保留背景（'pi'）、对话框区域清底后写 'dlg-0'
    expect(readRow(grid, 3).slice(0, 2)).toBe('pi');
    expect(readRow(grid, 3).slice(2)).toBe('dlg-0');
    // 光标归对话框（row = 3 + 1 = 4, col = 2 + 2 = 4），背景光标不外溢
    expect(grid.cursor).toEqual({ row: 4, col: 4, visible: true });
  });

  it('warningsActive = true 闸：Centered 视图不走居中覆画，dialog 为 null 且 isDialogBackdrop 为 false', () => {
    const stack = new ViewStack();
    const dialogView = makeView('centered', 'confirm');
    stack.push(dialogView);
    const fixed = createFixedLayout(40, [
      textSeg('editor', 3, 'ed'),
      { id: 'overlay', height: 3, render: (buf, reg) => dialogView.render(buf, reg) },
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({
      layout: fixed,
      options: ownedOptions(10),
      stack,
      warningsActive: true,
    }).layout({ row: 0, col: 0, width: 40, height: 8 });
    expect(plan.dialog).toBeNull();
    expect(plan.isDialogBackdrop).toBe(false);
  });
});

/* ============================================================================
 * 4. R-f 降级映射表逐段帧断言（5 个触发段 vs 7 个不触发段）
 * ============================================================================ */

describe('BottomArea R-f 降级映射表逐段帧断言', () => {
  const TRIGGER_SEGMENTS: readonly FixedSegmentId[] = ['banner', 'todo', 'task', 'queue', 'question-summary'];
  const NON_TRIGGER_SEGMENTS: readonly FixedSegmentId[] = [
    'shortcut-hud',
    'overlay',
    'approval',
    'tool',
    'status',
    'jobs',
    'ask',
  ];

  it.each(TRIGGER_SEGMENTS)(
    '触发段 %s（height > 0）→ owned overlay 降级为 above-composer 占位，不覆盖该段',
    (segId) => {
      const fixed = createFixedLayout(60, [
        textSeg(segId, 1, segId),
        textSeg('popup', 2, 'pop'),
        textSeg('editor', 3, 'ed', { cursorOwner: true }),
        textSeg('status', 1, 'st'),
      ]);
      const grid = new CellGrid(60, 12);
      const plan = new BottomArea({
        layout: fixed,
        options: ownedOptions(12, { popupPlacement: 'overlay', overlayTop: 0 }),
      }).render(grid, { row: 4, col: 0, width: 60, height: 7 });

      expect(plan.effectivePopupPlacement).toBe('above-composer');
      expect(plan.popup).toEqual({ row: 5, col: 0, width: 60, height: 2 });
      expect(plan.composer).toEqual({ row: 7, col: 0, width: 60, height: 3 });
      expect(readRow(grid, 4)).toBe(`${segId}-0`); // 触发段完好保留未被弹层覆盖
      expect(readRow(grid, 5)).toBe('pop-0');
    },
  );

  it.each(NON_TRIGGER_SEGMENTS)('不触发段 %s（height > 0）→ owned overlay 维持悬浮覆画不降级', (segId) => {
    const isAbove = segId === 'shortcut-hud' || segId === 'overlay';
    const segments: FixedSegment[] = isAbove
      ? [
          textSeg(segId, 1, segId),
          textSeg('popup', 2, 'pop'),
          textSeg('editor', 3, 'ed', { cursorOwner: true }),
          textSeg('status', 1, 'st'),
        ]
      : [
          textSeg('popup', 2, 'pop'),
          textSeg('editor', 3, 'ed', { cursorOwner: true }),
          ...(segId === 'status'
            ? [textSeg('status', 1, 'st')]
            : [textSeg(segId, 1, segId), textSeg('status', 1, 'st')]),
        ];
    const fixed = createFixedLayout(60, segments);
    const grid = new CellGrid(60, 14);
    grid.writeText(6, 0, 'OLD-TRANSCRIPT');
    const area: Region = { row: 8, col: 0, width: 60, height: 6 };
    const plan = new BottomArea({
      layout: fixed,
      options: ownedOptions(14, { popupPlacement: 'overlay', overlayTop: 0 }),
    }).render(grid, area);

    expect(plan.effectivePopupPlacement).toBe('overlay');
    expect(plan.popup).not.toBeNull();
    expect(plan.popup!.row + plan.popup!.height).toBe(plan.composer!.row);
    expect(readRow(grid, plan.popup!.row)).toBe('pop-0');
  });

  it('overlayTop 钳制：弹层悬浮高超过 composer.row - overlayTop 时夹至可用行，零余量时不画', () => {
    const fixed = createFixedLayout(60, [
      textSeg('popup', 5, 'pop'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const clamped = new BottomArea({
      layout: fixed,
      options: ownedOptions(12, { popupPlacement: 'overlay', overlayTop: 6 }),
    }).layout({ row: 8, col: 0, width: 60, height: 4 });
    expect(clamped.popup).toEqual({ row: 6, col: 0, width: 60, height: 2 });

    const zeroRoom = new BottomArea({
      layout: fixed,
      options: ownedOptions(12, { popupPlacement: 'overlay', overlayTop: 8 }),
    }).layout({ row: 8, col: 0, width: 60, height: 4 });
    expect(zeroRoom.popup).toBeNull();
  });

  it('R-e 横幅门控：任务运行期横幅隐藏且不触发 R-f 降级（无 task 段时）', () => {
    const fixed = createFixedLayout(60, [
      textSeg('banner', 1, 'ban'),
      textSeg('popup', 2, 'pop'),
      textSeg('editor', 3, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const placement = resolvePopupPlacement('overlay', fixed.segments, {
      hasBottomView: false,
      hasTranscriptInteraction: false,
      unfocused: false,
      isTaskRunning: true,
    });
    expect(placement).toBe('overlay');
    const plan = new BottomArea({
      layout: fixed,
      options: ownedOptions(12, { popupPlacement: 'overlay', overlayTop: 0 }),
      isTaskRunning: true,
    }).layout({ row: 6, col: 0, width: 60, height: 4 });
    expect(plan.above).toBeNull();
    expect(plan.effectivePopupPlacement).toBe('overlay');
  });
});

/* ============================================================================
 * 5. §2.5-1 零调用 measure() 断言 + 6. setMaxHeight 统一注入 + 7. R-d full 视图过滤
 * ============================================================================ */

describe('BottomArea 铁律：零 measure() 调用 / setMaxHeight 注入 / R-d full 过滤 / bottomFlowHeight', () => {
  it('落位与渲染全程零调用 measure()（Inline / Centered / full / 常规态全覆盖）', () => {
    const measureSpy = vi.fn<(width: number) => number>(() => {
      throw new Error('BottomArea 禁止调用 measure()');
    });
    const inlineView = makeView('inline', 'iv', { measureSpy });
    const centeredView = makeView('centered', 'cv', { measureSpy });
    const fullView = makeView('full', 'fv', { measureSpy });

    const stack = new ViewStack();
    stack.push(inlineView);
    stack.push(centeredView);
    stack.push(fullView);

    const fixed = createFixedLayout(60, [
      { id: 'overlay', height: 4, render: (buf, reg) => inlineView.render(buf, reg) },
      { id: 'overlay', height: 3, render: (buf, reg) => centeredView.render(buf, reg) },
      textSeg('editor', 3, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const grid = new CellGrid(60, 10);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(10), stack }).render(grid, {
      row: 0,
      col: 0,
      width: 60,
      height: 8,
    });

    expect(measureSpy).not.toHaveBeenCalled();
    expect(plan.topViewPresentation).toBe('centered'); // full 视图被过滤，栈顶底部视图是 centered
    expect(plan.dialog).not.toBeNull();
  });

  it('setMaxHeight 统一注入：area 矮于段量高时注入可用余量；恰等量高时不覆写', () => {
    const inlineCaps: number[] = [];
    const dialogCaps: number[] = [];
    const inlineView = makeView('inline', 'iv', { onSetMaxHeight: (h) => inlineCaps.push(h) });
    const centeredView = makeView('centered', 'cv', { onSetMaxHeight: (h) => dialogCaps.push(h) });

    // 1. Inline 视图：量高 6，area 高 3 扣 status 保留 1 → 余量 2 → 落位前注入 2，status 行保全
    const stack1 = new ViewStack();
    stack1.push(inlineView);
    const fixed1 = createFixedLayout(60, [
      { id: 'overlay', height: 6, render: (buf, reg) => inlineView.render(buf, reg) },
      textSeg('editor', 3, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const shortGrid = new CellGrid(60, 10);
    const shortPlan = new BottomArea({ layout: fixed1, options: ownedOptions(10), stack: stack1 }).render(shortGrid, {
      row: 0,
      col: 0,
      width: 60,
      height: 3,
    });
    expect(inlineCaps).toEqual([2]);
    expect(shortPlan.composer).toEqual({ row: 0, col: 0, width: 60, height: 2 });
    expect(shortPlan.status).toEqual({ row: 2, col: 0, width: 60, height: 1 }); // footer 不被视图挤掉
    expect(readRow(shortGrid, 2)).toBe('st-0');

    // 2. Inline 视图：area 充足（恰等量高 6）→ 不覆写编排层既有帽
    inlineCaps.length = 0;
    new BottomArea({ layout: fixed1, options: ownedOptions(10), stack: stack1 }).render(new CellGrid(60, 10), {
      row: 0,
      col: 0,
      width: 60,
      height: 7,
    });
    expect(inlineCaps).toEqual([]);

    // 3. Centered 对话框：量高 8，area 高仅 5 → 落位前注入 5
    const stack2 = new ViewStack();
    stack2.push(centeredView);
    const fixed2 = createFixedLayout(60, [
      textSeg('editor', 3, 'ed'),
      { id: 'overlay', height: 8, render: (buf, reg) => centeredView.render(buf, reg) },
      textSeg('status', 1, 'st'),
    ]);
    new BottomArea({ layout: fixed2, options: ownedOptions(10), stack: stack2 }).render(new CellGrid(60, 10), {
      row: 0,
      col: 0,
      width: 60,
      height: 5,
    });
    expect(dialogCaps).toEqual([5]);
  });

  it('R-d full 视图：栈内仅有 full 视图时不进入底部区几何，按无视图常态落位', () => {
    const stack = new ViewStack();
    stack.push(makeView('full', 'viewer'));
    const fixed = createFixedLayout(60, [
      textSeg('popup', 2, 'pop'),
      textSeg('editor', 3, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(12), stack }).layout({
      row: 6,
      col: 0,
      width: 60,
      height: 4,
    });
    expect(plan.topViewPresentation).toBeNull();
    expect(plan.dialog).toBeNull();
    expect(plan.effectivePopupPlacement).toBe('overlay');
    expect(plan.cursorHost).toBe('composer');
  });

  it('bottomFlowHeight：above-composer 含弹层、overlay / hidden 扣弹层、maxHeight 夹 editor（与 layout 同流单源）', () => {
    const withBanner = createFixedLayout(60, [
      textSeg('banner', 1, 'ban'),
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 10, 'ed'),
      textSeg('status', 2, 'st'),
    ]);
    const noBanner = createFixedLayout(60, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 10, 'ed'),
      textSeg('status', 2, 'st'),
    ]);
    const base = { stack: EMPTY_BOTTOM_STACK };
    // inline：弹层 above-composer 占位（banner 1 + popup 3 + editor 10 + status 2）
    expect(bottomFlowHeight({ ...base, layout: withBanner, options: inlineOptions() })).toBe(16);
    // owned：banner 在场是 R-f 触发段 → overlay 降级 above-composer（弹层仍占位）
    expect(bottomFlowHeight({ ...base, layout: withBanner, options: ownedOptions(60) })).toBe(16);
    // owned 无触发段：overlay / hidden 弹层出流（editor 10 + status 2）
    expect(bottomFlowHeight({ ...base, layout: noBanner, options: ownedOptions(60) })).toBe(12);
    expect(
      bottomFlowHeight({ ...base, layout: noBanner, options: ownedOptions(60, { popupPlacement: 'hidden' }) }),
    ).toBe(12);
    expect(bottomFlowHeight({ ...base, layout: noBanner, options: ownedOptions(60, { maxHeight: 8 }) })).toBe(10);
    // owned 任务运行期：banner 门控隐藏且不再触发降级 → 弹层出流
    expect(bottomFlowHeight({ ...base, layout: withBanner, options: ownedOptions(60), isTaskRunning: true })).toBe(12);
    expect(
      bottomFlowHeight({
        ...base,
        layout: withBanner,
        options: ownedOptions(60, { maxHeight: 8 }),
        isTaskRunning: true,
      }),
    ).toBe(10);
    expect(EMPTY_BOTTOM_STACK.contents).toEqual([]);
  });
});

/* ============================================================================
 * 8. inline blitter 逐字节等价锁（BottomArea inline 折算 vs 直写 CellGrid 逐格等价）
 * ============================================================================ */

describe('BottomArea inline blitter 逐字节等价（设计稿 §9.3 接缝字节等同锁的组件级对偶）', () => {
  const W = 80;

  /** 直写 CellGrid（B4 前 blitter 形——按段序逐段落位；光标由段内 render 自行声明） */
  function directGrid(segments: readonly FixedSegment[]): CellGrid {
    const total = segments.reduce((sum, seg) => sum + Math.max(0, seg.height), 0);
    const grid = new CellGrid(W, total);
    let row = 0;
    for (const seg of segments) {
      if (seg.height <= 0) continue;
      seg.render(grid, { row, col: 0, width: W, height: seg.height });
      row += seg.height;
    }
    return grid;
  }

  /** 逐格对拍（grapheme + style + cursor） */
  function expectIdentical(a: CellGrid, b: CellGrid): void {
    expect(a.rows).toBe(b.rows);
    for (let r = 0; r < a.rows; r++) {
      for (let c = 0; c < a.columns; c++) {
        const ca = a.getCell(r, c);
        const cb = b.getCell(r, c);
        expect([ca?.grapheme, ca?.style], `cell ${r},${c}`).toEqual([cb?.grapheme, cb?.style]);
      }
    }
    expect(a.cursor).toEqual(b.cursor);
  }

  /** 产出 inline 折算 SurfaceOptions（直取 `InlineDriver.inlineSurfaceOptions` 单源——冷读甲 ⑫） */
  function inlineOpts(): SurfaceOptions {
    return inlineSurfaceOptions();
  }

  it('R29 段序 + R62 ask 例外全段布局：经 BottomArea 渲染与直写 CellGrid 逐格逐字节等价', () => {
    // inline 段序（layoutFixed 现行——2026-12-10 用户令工具进度面板迁底栈带最底行）：
    // todo → task → queue → popup → overlay → editor → ask → status → approval → jobs → tool
    const segments: FixedSegment[] = [
      textSeg('todo', 2, 'td'),
      textSeg('task', 1, 'tk'),
      textSeg('queue', 2, 'qu'),
      textSeg('popup', 3, 'pop'),
      textSeg('overlay', 3, 'ov'),
      textSeg('editor', 5, 'ed', { cursor: { rowOff: 1, col: 7 }, cursorOwner: true }),
      textSeg('ask', 1, 'ask-hint'),
      textSeg('status', 2, 'st'),
      textSeg('approval', 4, 'ap'),
      textSeg('jobs', 1, 'jb'),
      textSeg('tool', 2, 'tool-row'),
    ];
    const fixed = createFixedLayout(W, segments);
    const viaArea = new CellGrid(W, fixed.total);
    const plan = new BottomArea({ layout: fixed, options: inlineOpts() }).render(viaArea, {
      row: 0,
      col: 0,
      width: W,
      height: fixed.total,
    });
    expectIdentical(viaArea, directGrid(segments));
    // 五矩形与段序对位：above = todo..overlay（11 行）、composer = editor（5 行）、status = st、footer = tool
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 11 });
    expect(plan.popup).toEqual({ row: 5, col: 0, width: W, height: 3 });
    expect(plan.composer).toEqual({ row: 11, col: 0, width: W, height: 5 });
    expect(plan.status).toEqual({ row: 17, col: 0, width: W, height: 2 });
    expect(plan.footer).toEqual({ row: 24, col: 0, width: W, height: 2 });
    expect(plan.cursorHost).toBe('composer');
    expect(viaArea.cursor).toEqual({ row: 12, col: 7, visible: true });
  });

  it('栈非空（select 面板在场）：弹层段若残留即按 R-e 强制 hidden 不画不占位，视图段照常', () => {
    // 现行编排层面板开层即收弹层（activateAskLayer → popup.applyResult(null)），本形为
    // 违约退化锁：弹层出流——后续段上移、不画；grid 高仍按 layout.total（尾行留白）
    const stack = new ViewStack();
    const panel = makeView('inline', 'sel');
    stack.push(panel);
    const segments: FixedSegment[] = [
      textSeg('popup', 2, 'pop'),
      { id: 'overlay', height: 3, render: (buf, reg) => panel.render(buf, reg) },
      textSeg('editor', 3, 'ed', { cursor: { rowOff: 0, col: 2 }, cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ];
    const fixed = createFixedLayout(W, segments);
    const grid = new CellGrid(W, fixed.total);
    const plan = new BottomArea({ layout: fixed, options: inlineOpts(), stack }).render(grid, {
      row: 0,
      col: 0,
      width: W,
      height: fixed.total,
    });
    expect(plan.effectivePopupPlacement).toBe('hidden');
    expect(plan.popup).toBeNull();
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 3 });
    expect(readRow(grid, 0)).toBe('sel-0'); // 弹层出流——视图段顶到 area 顶
    expect(readRow(grid, 3)).toBe('ed-0');
    expect(plan.composer).toEqual({ row: 3, col: 0, width: W, height: 3 });
    expect(readRow(grid, 6)).toBe('st-0');
    expect(readRow(grid, 7)).toBe(''); // total 含弹层 2 行——尾行留白
    expect(plan.cursorHost).toBe('view');
  });

  it('零高度段跳过、区域高恰等段总高：零截断零余量注入', () => {
    const caps: number[] = [];
    const stack = new ViewStack();
    const panel = makeView('inline', 'sel', { onSetMaxHeight: (h) => caps.push(h) });
    stack.push(panel);
    const segments: FixedSegment[] = [
      textSeg('todo', 0, 'td'),
      { id: 'overlay', height: 3, render: (buf, reg) => panel.render(buf, reg) },
      textSeg('editor', 2, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ];
    const fixed = createFixedLayout(W, segments);
    const grid = new CellGrid(W, fixed.total);
    const plan = new BottomArea({ layout: fixed, options: inlineOpts(), stack }).render(grid, {
      row: 0,
      col: 0,
      width: W,
      height: fixed.total,
    });
    expectIdentical(grid, directGrid(segments));
    expect(caps).toEqual([]); // 矩形恰等量高——不覆写编排层既有帽
    expect(plan.placements.map((p) => p.segment.id)).toEqual(['overlay', 'editor', 'status']);
  });
});

/* ============================================================================
 * 9. B4 首轮冷读甲路清偿回归锁（bottomFlowHeight 同式 / footer 光标钳右缘 /
 *    composer 只为恒保段让位 / overlayTop 取整）
 * ============================================================================ */

describe('BottomArea 首轮冷读甲路清偿回归锁', () => {
  const W = 40;

  it('【冷读甲 ① 修前红】bottomFlowHeight 与 BottomArea.layout 顺序流实占高同式——对话框出流 / composer 被视图替换 / 栈非空横幅门', () => {
    const options = ownedOptions(24, { popupPlacement: 'overlay' });
    // 视图栈形一：[inline 背景 6, editor 3, centered 对话框 2, status 2] 栈 [inline, centered]
    const stack = new ViewStack();
    const background = makeView('inline', 'bg');
    const dialog = makeView('centered', 'dg');
    stack.push(background);
    stack.push(dialog);
    const fixed = createFixedLayout(W, [
      { id: 'overlay', height: 6, render: (b, r) => background.render(b, r) },
      textSeg('editor', 3, 'ed'),
      { id: 'approval', height: 2, render: (b, r) => dialog.render(b, r) },
      textSeg('status', 2, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options, stack }).layout({ row: 0, col: 0, width: W, height: 13 });
    const occupied = plan.placements.reduce((sum, p) => sum + p.region.height, 0);
    expect(occupied).toBe(8); // 对话框出流（居中覆画）+ editor 出流（composer 被背景视图替换）
    expect(bottomFlowHeight({ layout: fixed, options, stack })).toBe(occupied);

    // 视图栈形二：[banner 1, inline 视图 4, editor 3, status 1] 栈非空 → 横幅门隐、editor 出流
    const stack2 = new ViewStack();
    const view2 = makeView('inline', 'v2');
    stack2.push(view2);
    const fixed2 = createFixedLayout(W, [
      textSeg('banner', 1, 'ban'),
      { id: 'overlay', height: 4, render: (b, r) => view2.render(b, r) },
      textSeg('editor', 3, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const plan2 = new BottomArea({ layout: fixed2, options, stack: stack2 }).layout({
      row: 0,
      col: 0,
      width: W,
      height: 9,
    });
    const occupied2 = plan2.placements.reduce((sum, p) => sum + p.region.height, 0);
    expect(occupied2).toBe(5);
    expect(bottomFlowHeight({ layout: fixed2, options, stack: stack2 })).toBe(occupied2);
  });

  it('【冷读甲 ② 修前红】footer 光标投影钳 footer 右缘——cursorColumn 超宽落末列、footer 零宽不声明', () => {
    const options = ownedOptions(24, { popupPlacement: 'overlay' });
    const fixed = createFixedLayout(6, [textSeg('editor', 3, 'ed', { cursorOwner: true }), textSeg('status', 1, 'st')]);
    const grid = new CellGrid(6, fixed.total);
    new BottomArea({
      layout: fixed,
      options,
      transcriptInteraction: { kind: 'searching', footerText: '/foo', cursorColumn: 9 },
    }).render(grid, { row: 0, col: 0, width: 6, height: fixed.total });
    expect(grid.cursor).toEqual({ row: 3, col: 5, visible: true }); // 钳至 footer 末列（宽 6 → col 5）
    // footer 零宽：不声明光标（越界列不得直写终端）
    const grid0 = new CellGrid(6, fixed.total);
    new BottomArea({
      layout: fixed,
      options,
      transcriptInteraction: { kind: 'searching', footerText: '/foo', cursorColumn: 3 },
    }).render(grid0, { row: 0, col: 0, width: 0, height: fixed.total });
    expect(grid0.cursor).toBeNull();
  });

  it('【冷读甲 ⑦ 修前红】area 短于段总高时 composer 只为恒保段（status / ask / approval）让位——低段（tool / jobs）不挤编辑器', () => {
    // [editor 5, tool 2, status 1] area 高 3：编辑器保 2 行（状态行恒保底 1 行先留），工具面板让位
    const fixed = createFixedLayout(W, [
      textSeg('editor', 5, 'ed', { cursorOwner: true }),
      textSeg('tool', 2, 'tl'),
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(24) }).layout({
      row: 0,
      col: 0,
      width: W,
      height: 3,
    });
    expect(plan.composer).toEqual({ row: 0, col: 0, width: W, height: 2 });
    expect(plan.status).toEqual({ row: 2, col: 0, width: W, height: 1 });
    expect(plan.placements.map((p) => p.segment.id)).toEqual(['editor', 'status']);
    // approval 属恒保底族（R29 inline 底栈带恒保）：仍为它让位
    const fixedApproval = createFixedLayout(W, [
      textSeg('editor', 5, 'ed', { cursorOwner: true }),
      textSeg('approval', 2, 'ap'),
      textSeg('status', 1, 'st'),
    ]);
    const planApproval = new BottomArea({ layout: fixedApproval, options: ownedOptions(24) }).layout({
      row: 0,
      col: 0,
      width: W,
      height: 3,
    });
    expect(planApproval.composer).toBeNull();
    expect(planApproval.placements.map((p) => p.segment.id)).toEqual(['approval', 'status']);
    // composer 之上的低段同律先让：[todo 3, editor 5, status 1] area 高 4 → todo 隐、编辑器保 3 行、状态行 1 行
    const fixedTodo = createFixedLayout(W, [
      textSeg('todo', 3, 'td'),
      textSeg('editor', 5, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    const planTodo = new BottomArea({ layout: fixedTodo, options: ownedOptions(24) }).layout({
      row: 0,
      col: 0,
      width: W,
      height: 4,
    });
    expect(planTodo.placements.map((p) => p.segment.id)).toEqual(['editor', 'status']);
    expect(planTodo.composer).toEqual({ row: 0, col: 0, width: W, height: 3 });
    expect(planTodo.status).toEqual({ row: 3, col: 0, width: W, height: 1 });
  });

  it('【冷读甲 ⑧ 修前红】overlayTop 向下取整——不产分数行号的弹层矩形；NaN / Infinity 视同缺省 0', () => {
    const fixed = createFixedLayout(W, [
      textSeg('popup', 3, 'pop'),
      textSeg('editor', 4, 'ed', { cursorOwner: true }),
      textSeg('status', 1, 'st'),
    ]);
    // 底部区锚底（owned 下 area.row = rows − bottomHeight > 0）：composer.row = 5
    const area: Region = { row: 5, col: 0, width: W, height: 5 };
    const fractional = new BottomArea({
      layout: fixed,
      options: ownedOptions(24, { popupPlacement: 'overlay', overlayTop: 2.9 }),
    }).layout(area);
    // floor(2.9) = 2 → 高 = min(3, 5 − 2) = 3、row = 2（修前：top = 2.9 → 高 2.1、row 2.9）
    expect(fractional.popup).toEqual({ row: 2, col: 0, width: W, height: 3 });
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const plan = new BottomArea({
        layout: fixed,
        options: ownedOptions(24, { popupPlacement: 'overlay', overlayTop: invalid }),
      }).layout(area);
      expect(plan.popup).toEqual({ row: 2, col: 0, width: W, height: 3 }); // 视同缺省 0
    }
  });
});

/* ============================================================================
 * 10. PR-B 首轮冷读乙路 F2 回归锁（owned 上方 ask 不误扣下方状态行保留额）
 * ============================================================================ */

describe('BottomArea PR-B 首轮冷读乙路 F2：owned 上方 ask 的 pendingReserved 门控与槽位归属', () => {
  const W = 40;

  it('Case 2A：[ask:1, editor:1, status:1] 入 area.height = 1 → 状态行恒保底不消失', () => {
    const fixed = createFixedLayout(W, [
      textSeg('ask', 1, 'ask'),
      textSeg('editor', 1, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(2) }).layout({
      row: 1,
      col: 0,
      width: W,
      height: 1,
    });
    expect(plan.status).toEqual({ row: 1, col: 0, width: W, height: 1 }); // 修前红：null（上方 ask 误扣 pendingReserved 吃掉唯一行）
    expect(plan.placements.map((p) => `${p.segment.id}:${p.region.height}@${p.region.row}`)).toEqual(['status:1@1']);
  });

  it('Case 2B：[ask:1, v0:3, v1:3, status:1]（v1 替换 composer）入 area.height = 4 → 状态行恒保底', () => {
    const stack = new ViewStack();
    const v0 = makeView('inline', 'v0');
    const v1 = makeView('inline', 'v1');
    stack.push(v0);
    stack.push(v1);
    const fixed = createFixedLayout(W, [
      textSeg('ask', 1, 'ask'),
      { id: 'overlay', height: 3, render: (b, r) => v0.render(b, r) },
      { id: 'overlay', height: 3, render: (b, r) => v1.render(b, r) },
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(6), stack }).layout({
      row: 1,
      col: 0,
      width: W,
      height: 4,
    });
    expect(plan.status).toEqual({ row: 4, col: 0, width: W, height: 1 }); // 修前红：null（v0 拿满 3 行挤出 status）
    expect(plan.above).toEqual({ row: 1, col: 0, width: W, height: 3 }); // ask(1) + v0 夹至 2
    expect(plan.footer).toEqual({ row: 4, col: 0, width: W, height: 1 });
  });

  it('Case 2C：[ask:1, editor:3] 无 status → 上方 ask 归入 above 槽、不误落入 footer 槽', () => {
    const fixed = createFixedLayout(W, [textSeg('ask', 1, 'ask'), textSeg('editor', 3, 'ed')]);
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(10) }).layout({
      row: 5,
      col: 0,
      width: W,
      height: 4,
    });
    expect(plan.above).toEqual({ row: 5, col: 0, width: W, height: 1 }); // 修前红：null（ask 被落进 else → footer）
    expect(plan.composer).toEqual({ row: 6, col: 0, width: W, height: 3 });
    expect(plan.footer).toBeNull(); // 修前红：{ row: 5, col: 0, width: 40, height: 1 }
  });
});

/* ============================================================================
 * 11. 2026-12-13 设置选择器贴底化批：inline/owned 双模式 settings-panel 槽位
 * ============================================================================ */

describe('BottomArea 贴底设置面板（settings-panel 槽位——双模式替换编辑器，运行期模态维持现状）', () => {
  const W = 60;

  it('inline（ownsScreen=false）下 fixedSlot="settings-panel" 替换编辑器：editor 出流、面板落 composer 位、status/jobs/tool 保底原位', () => {
    const stack = new ViewStack();
    const picker: SurfaceView = {
      ...makeView('inline', 'picker', { cursor: { rowOff: 1, col: 4 } }),
      fixedSlot: () => 'settings-panel',
    };
    stack.push(picker);
    const fixed = createFixedLayout(W, [
      textSeg('task', 1, 'task'),
      { id: 'settings-panel', height: 5, render: (b, r) => picker.render(b, r) },
      textSeg('editor', 3, 'ed'), // 即使上游保留 editor 段，BottomArea 亦令其出流不占位
      textSeg('status', 2, 'st'),
      textSeg('jobs', 1, 'jb'),
      textSeg('tool', 1, 'tl'),
    ]);
    const input = { layout: fixed, options: inlineOptions(), stack };
    expect(bottomFlowHeight(input)).toBe(10); // task(1) + picker(5) + status(2) + jobs(1) + tool(1)，editor(3) 出流
    const grid = new CellGrid(W, 10);
    const plan = new BottomArea(input).render(grid, { row: 0, col: 0, width: W, height: 10 });
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 1 });
    expect(plan.composer).toEqual({ row: 1, col: 0, width: W, height: 5 });
    expect(plan.status).toEqual({ row: 6, col: 0, width: W, height: 2 });
    expect(plan.footer).toEqual({ row: 9, col: 0, width: W, height: 1 }); // tool 最底
    expect(plan.cursorHost).toBe('view');
    expect(plan.effectivePopupPlacement).toBe('hidden');
    expect(plan.placements.some((p) => p.segment.id === 'editor')).toBe(false);
    expect(readRow(grid, 1)).toBe('picker-0');
    expect(grid.cursor).toEqual({ row: 2, col: 4, visible: true });
  });

  it('inline（ownsScreen=false）下运行期模态（overlay / approval）仍不替换编辑器（零回归）', () => {
    const stack = new ViewStack();
    const modal = makeView('inline', 'modal');
    stack.push(modal);
    const fixed = createFixedLayout(W, [
      { id: 'overlay', height: 4, render: (b, r) => modal.render(b, r) },
      textSeg('editor', 3, 'ed'),
      textSeg('status', 1, 'st'),
    ]);
    const plan = new BottomArea({ layout: fixed, options: inlineOptions(), stack }).layout({
      row: 0,
      col: 0,
      width: W,
      height: 8,
    });
    expect(plan.above).toEqual({ row: 0, col: 0, width: W, height: 4 });
    expect(plan.composer).toEqual({ row: 4, col: 0, width: W, height: 3 });
    expect(plan.placements.some((p) => p.segment.id === 'editor')).toBe(true);
  });

  it('owned（ownsScreen=true）下 settings-panel 同替换 composer、status 锚底、低段空间不足按序先让', () => {
    const stack = new ViewStack();
    const picker: SurfaceView = {
      ...makeView('inline', 'picker'),
      fixedSlot: () => 'settings-panel',
    };
    stack.push(picker);
    const fixed = createFixedLayout(W, [
      { id: 'settings-panel', height: 10, render: (b, r) => picker.render(b, r) },
      textSeg('status', 2, 'st'),
      textSeg('jobs', 2, 'jb'),
      textSeg('tool', 2, 'tl'),
    ]);
    // 空间紧（area 12 < 流高 16）：低段 tool(2) + jobs(2) 逆序先让，settings-panel(10) + status(2) 保全
    const plan = new BottomArea({ layout: fixed, options: ownedOptions(20), stack }).layout({
      row: 8,
      col: 0,
      width: W,
      height: 12,
    });
    expect(plan.composer).toEqual({ row: 8, col: 0, width: W, height: 10 });
    expect(plan.status).toEqual({ row: 18, col: 0, width: W, height: 2 });
    expect(plan.placements.some((p) => p.segment.id === 'tool' || p.segment.id === 'jobs')).toBe(false);
  });
});
