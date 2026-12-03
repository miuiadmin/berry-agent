/**
 * 选择器分区布局纯函数（R44——2026-12-03 TUI 对标 Codex 批 3a 规范先行；对标 codex
 * tui/src/bottom_pane/selection_picker_layout.rs:18-54 `picker_areas`）。
 *
 * 极短高度降级序：间隙与溢出指示先让 → 列表收至 3 再收至 1 → 头部最后让副标题；
 * 标签／查询／键位行恒保（只要高度容得下各自一行）。返回各段行高（0 = 该段缺席）
 * 与自上而下段序：header / headerGap / tabs / tabGap / search / 溢出指示（上）/
 * rows / 溢出指示（下）/ sideGap / side。零副作用零 IO。
 */

/** 各段想占行高（调用方按弹层形定值——@ 统一弹层：header 2 / gap 1 / tabs 1 / search 1 / rows 8 / side 0） */
export interface PickerLayoutSizes {
  readonly header: number;
  readonly headerGap: number;
  readonly tabs: number;
  readonly search: number;
  readonly rows: number;
  readonly side: number;
}

/** 分区产物（行高——0 表示该段缺席） */
export interface PickerAreas {
  readonly header: number;
  readonly headerGap: number;
  readonly tabs: number;
  readonly tabGap: number;
  readonly search: number;
  readonly indicatorAbove: number;
  readonly rows: number;
  readonly indicatorBelow: number;
  readonly sideGap: number;
  readonly side: number;
}

/** 饱和减（负值钳 0——u16 saturating_sub 对位） */
function sat(a: number, b: number): number {
  return Math.max(0, a - b);
}

/**
 * picker_areas 移植：给定可用高度与各段想占高，按降级序分配。
 */
export function pickerAreas(height: number, sizes: PickerLayoutSizes): PickerAreas {
  const h = Math.max(0, height);
  const tabs = Math.min(sizes.tabs, h);
  const search = Math.min(sizes.search, sat(h, tabs));
  let minimumRows = Math.min(sizes.rows, tabs > 0 ? 1 : 3);
  // 头部下限：容得下 tabs+search 之外再多一行（有列表时）才保一行标题
  const minimumHeader = sizes.header > 0 && sat(h, tabs + search) > (sizes.rows > 0 ? 1 : 0) ? 1 : 0;
  const header = Math.max(Math.min(sizes.header, sat(h, tabs + search + minimumRows)), minimumHeader);
  let remaining = sat(h, header + tabs + search);
  // 溢出指示位：余量容得下 minimumRows + 2 才预留上下两行
  const indicators = remaining >= minimumRows + 2 ? 1 : 0;
  remaining = sat(remaining, indicators * 2);
  minimumRows = Math.min(sizes.rows, 3, remaining);
  const headerGap = header > 0 ? Math.min(sizes.headerGap, sat(remaining, minimumRows)) : 0;
  remaining = sat(remaining, headerGap);
  const tabGap = tabs > 0 && search > 0 && remaining > minimumRows ? 1 : 0;
  remaining = sat(remaining, tabGap);
  const side = Math.min(sizes.side, sat(remaining, minimumRows + 1));
  const sideGap = side > 0 ? 1 : 0;
  const rows = Math.min(sizes.rows, sat(remaining, side + sideGap));
  return {
    header,
    headerGap,
    tabs,
    tabGap,
    search,
    indicatorAbove: indicators,
    rows,
    indicatorBelow: indicators,
    sideGap,
    side,
  };
}
