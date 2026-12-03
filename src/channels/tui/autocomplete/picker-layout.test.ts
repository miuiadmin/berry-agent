/**
 * picker-layout 单测（R44——picker_areas 移植的降级序锁）。
 */
import { describe, expect, it } from 'vitest';
import { pickerAreas } from './picker-layout.js';

const SIZES = { header: 2, headerGap: 1, tabs: 1, search: 1, rows: 8, side: 0 } as const;

describe('pickerAreas（R44——codex picker_areas 降级序）', () => {
  it('满高 16：标题两行 + 间隙 + 标签 + 标签间隙 + 查询 + 上下溢出位 + 8 行列表', () => {
    expect(pickerAreas(16, SIZES)).toEqual({
      header: 2,
      headerGap: 1,
      tabs: 1,
      tabGap: 1,
      search: 1,
      indicatorAbove: 1,
      rows: 8,
      indicatorBelow: 1,
      sideGap: 0,
      side: 0,
    });
  });

  it('降级序：先让间隙与溢出位，列表收至 3 再收至 1，头部最后让副标题；标签/查询恒保', () => {
    // 高 11：间隙全保、指示位保、列表收至 3
    expect(pickerAreas(11, SIZES)).toMatchObject({ header: 2, headerGap: 1, tabGap: 1, indicatorAbove: 1, rows: 3 });
    // 高 9：间隙先让（指示位仍保——列表恰 3 行）
    expect(pickerAreas(9, SIZES)).toMatchObject({ header: 2, headerGap: 0, tabGap: 0, indicatorAbove: 1, rows: 3 });
    // 高 6：指示位让、列表收至 2
    expect(pickerAreas(6, SIZES)).toMatchObject({ header: 2, headerGap: 0, indicatorAbove: 0, rows: 2 });
    // 高 4：列表收至 1、头部让副标题（只保一行标题）
    expect(pickerAreas(4, SIZES)).toMatchObject({ header: 1, tabs: 1, search: 1, rows: 1 });
    // 高 2：只余标签与查询
    expect(pickerAreas(2, SIZES)).toMatchObject({ header: 0, tabs: 1, search: 1, rows: 0 });
  });
});
