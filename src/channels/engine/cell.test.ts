/**
 * cell 缓冲件测试（07 引擎节件 3——三元网格 / 宽字符续格 / 覆写摘痕 /
 * 字素面差分自证 / 光标声明 / 越界吸收）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, cellEquals, EMPTY_STYLE, styleEquals } from './cell.js';
import { stringWidth } from './width.js';

describe('三元网格与宽字符续格', () => {
  it('常规字素：单格三元（码点面 + 样式 + 列宽 1）', () => {
    const grid = new CellGrid(10, 3);
    grid.setCell(0, 0, 'a');
    const cell = grid.getCell(0, 0);
    expect(cell).not.toBeNull();
    expect(cell?.grapheme).toBe('a');
    expect(cell?.width).toBe(1);
  });

  it('宽字符：首格 width 2 + 续格空字素 width 0（与主流终端续格形同构）', () => {
    const grid = new CellGrid(10, 3);
    grid.setCell(0, 2, '中');
    expect(grid.getCell(0, 2)?.width).toBe(2);
    const cont = grid.getCell(0, 3);
    expect(cont?.grapheme).toBe('');
    expect(cont?.width).toBe(0);
  });

  it('writeText 字素级推进：返回推进后列位（双宽字素占双列）', () => {
    const grid = new CellGrid(10, 3);
    expect(grid.writeText(0, 0, 'a中b')).toBe(4); // 1 + 2 + 1
    expect(grid.getCell(0, 3)?.grapheme).toBe('b');
    expect(grid.writeText(1, 0, '')).toBe(0); // 空串零推进
  });

  // 2026-09-17 TUI 余量收官批（tmux e2e /help 副屏真缺陷回归锁）：多行
  // description 的内嵌 \n 直穿 writeText 落 cell → diff 原样发射 → 终端把
  // LF 当行进执行（pty ONLCR 再翻 \r\n）→ 行错位 + 底行滚屏、帧永久漂移。
  // 锁：控制字素不落 cell、不占列宽（行模型拆分归面板语义层，本位只兜底）。
  it('writeText 控制字素防御位：\\n/\\r 不入 cell 零占宽（grid 零控制字节律）', () => {
    const grid = new CellGrid(10, 3);
    expect(grid.writeText(0, 0, 'a\r\nb')).toBe(2); // CR/LF 均跳过——推进只算可呈现字素
    expect(grid.getCell(0, 0)?.grapheme).toBe('a');
    expect(grid.getCell(0, 1)?.grapheme).toBe('b');
    // 全格扫描：grid 内零控制字素
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 10; c++) {
        const g = grid.getCell(r, c)?.grapheme;
        if (g !== undefined) expect(/[\x00-\x1f]/.test(g)).toBe(false);
      }
  });

  it('多码点字素整串入格（ZWJ 家庭 = 一格 + 一续格）', () => {
    const grid = new CellGrid(10, 3);
    grid.setCell(0, 0, '👨‍👩‍👧');
    expect(grid.getCell(0, 0)?.grapheme).toBe('👨‍👩‍👧'); // 整素串入格
    expect(grid.getCell(0, 1)?.width).toBe(0);
  });
});

describe('writeText tab 展开（模型账/落格账单源对齐——2026-09-21 TUI 第四役批二；2026-12-03 R121 翻 8 列停靠）', () => {
  it('tab 8 列停靠展开（行 aware）：a\tbc @0 → a + 7 空格 + bc、推进 10；控制字节仍不落 cell（修前红：展开两空格推进 5）', () => {
    const grid = new CellGrid(16, 3);
    expect(grid.writeText(0, 0, 'a\tbc')).toBe(10); // 1 + tabStopAdvance(1)=7 + 2
    expect(grid.getCell(0, 1)?.grapheme).toBe(' '); // 展开空格位 1（col 1…7）
    expect(grid.getCell(0, 6)?.grapheme).toBe(' ');
    expect(grid.getCell(0, 7)?.grapheme).toBe(' '); // 停靠位 col 8 前
    expect(grid.getCell(0, 8)?.grapheme).toBe('b');
    expect(grid.getCell(0, 9)?.grapheme).toBe('c');
    // 零控制字节律保持：tab 以空格呈现，控制字节本身不落 cell
    for (let c = 0; c < 16; c++) {
      const g = grid.getCell(0, c)?.grapheme;
      if (g !== undefined) expect(/[\x00-\x1f]/.test(g)).toBe(false);
    }
  });

  it('起列承接 gutter：自 col 3 起写 a\tbc → tab 推到 col 8（advance 4）、返回 10；行尾钳制不越网格右缘', () => {
    const grid = new CellGrid(10, 3);
    expect(grid.writeText(0, 3, 'a\tbc')).toBe(10); // 'a'@3、tab@4 → 8、bc@8-9
    expect(grid.getCell(0, 7)?.grapheme).toBe(' ');
    expect(grid.getCell(0, 8)?.grapheme).toBe('b');
    // 行尾钳制（codex (8 - col % 8).min(width - col) 同律）：col 9 的 tab 只推 1 列到右缘
    expect(grid.writeText(1, 9, '\t')).toBe(10);
    expect(grid.getCell(1, 9)?.grapheme).toBe(' ');
    expect(grid.writeText(2, 10, '\t')).toBe(10); // 已在右缘：零推进
  });

  it('对拍锁：含 tab 串的模型宽度账（stringWidth 行 aware）=== 落格推进（writeText 返回列）——含起列形', () => {
    // 编辑器粘贴路 tab 原样入模型——模型侧 stringWidth（tab 经 tabStopAdvance 行 aware）
    // 与落格推进在此对任意含 tab 串恒等（四面一致律：graphemeWidth 记 0 / writeText /
    // sanitizeDisplayText / 发射面统一到 8 列停靠）
    for (const t of ['a\tbc', '\t', 'x\ty\tz', 'ab\t\tcd', '  \t  ', '中\t文']) {
      const grid = new CellGrid(80, 1);
      expect(grid.writeText(0, 0, t), `t=${JSON.stringify(t)}`).toBe(stringWidth(t));
      const off = 2;
      const grid2 = new CellGrid(80, 1);
      expect(grid2.writeText(0, off, t), `t=${JSON.stringify(t)} @${off}`).toBe(off + stringWidth(t, off));
    }
  });
});

describe('越界吸收与几何', () => {
  it('越界写静默吸收（渲染契约：越界写由缓冲吸收）', () => {
    const grid = new CellGrid(4, 2);
    expect(() => grid.setCell(0, 99, 'x')).not.toThrow();
    expect(() => grid.setCell(99, 0, 'x')).not.toThrow();
    expect(() => grid.setCell(0, -1, 'x')).not.toThrow();
    expect(grid.getCell(0, 99)).toBeNull();
  });

  it('宽字符右界越界：首格入格、续格界外截断（双保险兜底）', () => {
    const grid = new CellGrid(4, 2);
    grid.setCell(0, 3, '中'); // 末列写双宽——续格在界外
    expect(grid.getCell(0, 3)?.grapheme).toBe('中');
  });

  it('clear 摘格清屏（零分配语义——内容清、几何不变）', () => {
    const grid = new CellGrid(4, 2);
    grid.writeText(0, 0, 'ab');
    grid.clear();
    expect(grid.getCell(0, 0)).toBeNull();
    expect(grid.columns).toBe(4);
  });

  it('resize 唯一重分配点：内容弃置不搬运（弃旧换新归编排重绘）', () => {
    const grid = new CellGrid(4, 2);
    grid.writeText(0, 0, 'ab');
    grid.setCursor(0, 1);
    grid.resize(6, 4);
    expect(grid.getCell(0, 0)).toBeNull(); // 不搬运
    expect(grid.columns).toBe(6);
    expect(grid.rows).toBe(4);
    expect(grid.cursor).toBeNull(); // 光标声明随弃置
  });
});

describe('覆写摘痕（多码点 / 宽字素防新旧混叠）', () => {
  it('窄字覆写宽字首格：续格一并摘净（无残影）', () => {
    const grid = new CellGrid(10, 2);
    grid.setCell(0, 0, '中'); // 占 [0,1]
    grid.setCell(0, 0, 'a');
    expect(grid.getCell(0, 0)?.grapheme).toBe('a');
    expect(grid.getCell(0, 1)).toBeNull(); // 旧续格摘净
  });

  it('覆写落在旧宽字续格位：回溯首格整字摘除', () => {
    const grid = new CellGrid(10, 2);
    grid.setCell(0, 0, '中');
    grid.setCell(0, 1, 'b'); // 写在续格位——旧「中」整字摘
    expect(grid.getCell(0, 0)).toBeNull(); // 首格被摘
    expect(grid.getCell(0, 1)?.grapheme).toBe('b');
    expect(grid.getCell(0, 2)).toBeNull();
  });

  it('新宽字覆写旧宽字：旧右续格不残留（续格经首格顺摘——摘痕区间半开）', () => {
    const grid = new CellGrid(10, 2);
    grid.writeText(0, 0, '中x'); // 中占 [0,1] x 在 2
    grid.setCell(0, 1, '文'); // 覆在旧续格位——摘旧「中」再写「文」占 [1,2]
    expect(grid.getCell(0, 0)).toBeNull();
    expect(grid.getCell(0, 1)?.grapheme).toBe('文');
    expect(grid.getCell(0, 2)?.width).toBe(0); // 「文」的续格（旧 x 位被占）
    expect(grid.getCell(0, 3)).toBeNull();
  });

  // —— 上界半开区间律（批 C 码面冷读首轮清偿：乙 F2——基线既有缺陷、批 C 新向导字段带进新面）
  // 修前循环上界 `i <= col + span` 含端点：[col, col+span) 之外的右邻格若是紧随其后的宽字素
  // 首格即被多摘。端点确无必要：与覆写区间相交的既有宽字素，首格必在 [col−1, col+span−1]
  // ——首格在区间内由「首格顺摘续格」处理（含首格在末格、续格恰落端点的形），首格在 col−1
  // 时其续格在区间内由「续格回溯首格」处理；首格恰在端点 col+span 的宽字素整体在区间外。
  it('宽字覆写：被覆字素之后紧邻的宽字素不被摘（修前红：右邻首格被多摘）', () => {
    const grid = new CellGrid(10, 2);
    grid.writeText(0, 0, '甲乙丙'); // 甲 [0,1] 乙 [2,3] 丙 [4,5]
    grid.setCell(0, 0, '文'); // 覆 [0,2)——乙 [2,3] 整体在区间外
    expect(grid.getCell(0, 0)?.grapheme).toBe('文');
    expect(grid.getCell(0, 1)?.width).toBe(0); // 文的续格
    expect(grid.getCell(0, 2)?.grapheme).toBe('乙'); // 修前红锚：被多摘成 null
    expect(grid.getCell(0, 2)?.width).toBe(2);
    expect(grid.getCell(0, 3)?.width).toBe(0);
    expect(grid.getCell(0, 4)?.grapheme).toBe('丙');
  });

  it('窄字覆写：被覆字素之后紧邻的宽字素不被摘（修前红：右邻首格被多摘）', () => {
    const grid = new CellGrid(10, 2);
    grid.writeText(0, 0, 'ab中'); // a b 中[2,3]
    grid.setCell(0, 1, 'B'); // 覆 [1,2)——中 [2,3] 整体在区间外
    expect(grid.getCell(0, 0)?.grapheme).toBe('a');
    expect(grid.getCell(0, 1)?.grapheme).toBe('B');
    expect(grid.getCell(0, 2)?.grapheme).toBe('中'); // 修前红锚
    expect(grid.getCell(0, 2)?.width).toBe(2);
    expect(grid.getCell(0, 3)?.width).toBe(0);
  });

  it('对照两形（上界改半开后维持）：首格在覆写区间末格、续格恰落端点 → 续格仍被顺摘；续格在区间首位 → 回溯摘首格', () => {
    const tail = new CellGrid(10, 2);
    tail.writeText(0, 0, 'ab中'); // 中 [2,3]
    tail.setCell(0, 2, 'X'); // 覆 [2,3)——首格在区间内、续格 3 在端点
    expect(tail.getCell(0, 2)?.grapheme).toBe('X');
    expect(tail.getCell(0, 3)).toBeNull(); // 顺摘续格（端点格经首格处理，无需访问端点）
    const lead = new CellGrid(10, 2);
    lead.writeText(0, 0, '中x'); // 中 [0,1] x 在 2
    lead.setCell(0, 1, 'B'); // 覆 [1,2)——落在旧续格位
    expect(lead.getCell(0, 0)).toBeNull(); // 回溯摘首格
    expect(lead.getCell(0, 1)?.grapheme).toBe('B');
    expect(lead.getCell(0, 2)?.grapheme).toBe('x'); // 端点之外的邻格不动
  });
});

describe('字素面差分自证', () => {
  it('同首码点不同字素不得判等（VS16 呈现形与裸基字符）', () => {
    const plain = { grapheme: '✓', style: EMPTY_STYLE, width: 1 as const };
    const emojiForm = { grapheme: '✓️', style: EMPTY_STYLE, width: 2 as const };
    expect(cellEquals(plain, emojiForm)).toBe(false); // 字素串不同 → 不等
  });

  it('null 与「缺省空格格」语义归一判等（不产假变更帧）', () => {
    const blankCell = { grapheme: ' ', style: EMPTY_STYLE, width: 1 as const };
    expect(cellEquals(null, blankCell)).toBe(true);
    expect(cellEquals(null, null)).toBe(true);
  });

  it('续格与空格格判不等（宽字素占位语义不可丢）', () => {
    const cont = { grapheme: '', style: EMPTY_STYLE, width: 0 as const };
    const blank = { grapheme: ' ', style: EMPTY_STYLE, width: 1 as const };
    expect(cellEquals(cont, blank)).toBe(false);
  });

  it('样式参与格相等（同字素异样式判变）', () => {
    const a = { grapheme: 'a', style: EMPTY_STYLE, width: 1 as const };
    const b = { grapheme: 'a', style: { bold: true }, width: 1 as const };
    expect(cellEquals(a, b)).toBe(false);
    expect(styleEquals(EMPTY_STYLE, { bold: undefined })).toBe(true); // 缺省归一
  });
});

describe('本帧光标声明（竞声明以末次为准）', () => {
  it('多次声明取末次', () => {
    const grid = new CellGrid(10, 3);
    grid.setCursor(0, 0);
    grid.setCursor(2, 5);
    expect(grid.cursor).toEqual({ row: 2, col: 5, visible: true });
  });

  it('clearCursor 清除本帧声明', () => {
    const grid = new CellGrid(10, 3);
    grid.setCursor(0, 0);
    grid.clearCursor();
    expect(grid.cursor).toBeNull();
  });

  it('clear 后声明归零', () => {
    const grid = new CellGrid(10, 3);
    grid.setCursor(1, 1);
    grid.clear();
    expect(grid.cursor).toBeNull();
  });
});

describe('Cell.href 超链接元数据（R131——双维切游程与缺省归一）', () => {
  it('cellEquals 比较 href：同字素同样式异 href 判不等，缺省与 undefined 判等', () => {
    const plain = { grapheme: 'a', style: EMPTY_STYLE, width: 1 as const };
    const linkedA = { grapheme: 'a', style: EMPTY_STYLE, width: 1 as const, href: 'https://a.example' };
    const linkedB = { grapheme: 'a', style: EMPTY_STYLE, width: 1 as const, href: 'https://b.example' };
    const linkedA2 = { grapheme: 'a', style: EMPTY_STYLE, width: 1 as const, href: 'https://a.example' };
    expect(cellEquals(plain, linkedA)).toBe(false);
    expect(cellEquals(linkedA, linkedB)).toBe(false);
    expect(cellEquals(linkedA, linkedA2)).toBe(true);
    // 带链空格与未写格（null）判不等，确保链段空格不被误吞为缺省空白
    const linkedSpace = { grapheme: ' ', style: EMPTY_STYLE, width: 1 as const, href: 'https://a.example' };
    expect(cellEquals(null, linkedSpace)).toBe(false);
  });

  it('setCell 与 writeText 支持可选 href：普通字素、宽字素续格与 tab 展开均携链，空串归一为 undefined', () => {
    const grid = new CellGrid(16, 3);
    grid.setCell(0, 0, 'a', EMPTY_STYLE, 'https://example.com');
    expect(grid.getCell(0, 0)?.href).toBe('https://example.com');

    // 宽字素首格与续格同携 href（悬停命中宽字素任一列皆可读到链接目标）
    grid.setCell(0, 1, '中', EMPTY_STYLE, 'https://example.com/zh');
    expect(grid.getCell(0, 1)?.href).toBe('https://example.com/zh');
    expect(grid.getCell(0, 2)?.width).toBe(0);
    expect(grid.getCell(0, 2)?.href).toBe('https://example.com/zh');

    // writeText 逐格传 href（含 tab 展开空格）
    const endCol = grid.writeText(1, 0, 'a\tb', { underline: true }, 'https://docs.example');
    expect(endCol).toBe(9);
    expect(grid.getCell(1, 0)?.href).toBe('https://docs.example');
    expect(grid.getCell(1, 1)?.href).toBe('https://docs.example');
    expect(grid.getCell(1, 8)?.href).toBe('https://docs.example');

    // 空串 href 归一为 undefined（不留空链元数据）
    grid.setCell(2, 0, 'x', EMPTY_STYLE, '');
    expect(grid.getCell(2, 0)?.href).toBeUndefined();

    // 冷读乙说明 #2：纯控制字符 href 在格写入位即清洗归 undefined——写入的缺省空格
    // 与未写格判等，不触发无视觉变化的重画；含控制字符的合法目标在写入位剥除
    grid.setCell(0, 5, ' ', EMPTY_STYLE, '\x1b\x07\x00');
    expect(grid.getCell(0, 5)?.href).toBeUndefined();
    expect(cellEquals(grid.getCell(0, 5), null)).toBe(true);
    grid.setCell(0, 6, 'y', EMPTY_STYLE, 'https://a.example/\x1b[2Jx');
    expect(grid.getCell(0, 6)?.href).toBe('https://a.example/[2Jx');
  });

  it('空格覆写 / clear 复原 href 为 undefined（不残留旧链）', () => {
    const grid = new CellGrid(10, 2);
    grid.writeText(0, 0, 'link', EMPTY_STYLE, 'https://example.com');
    expect(grid.getCell(0, 0)?.href).toBe('https://example.com');

    // 无 href 空格覆写：该格 href 归 undefined
    grid.setCell(0, 1, ' ');
    expect(grid.getCell(0, 1)?.href).toBeUndefined();
    expect(cellEquals(grid.getCell(0, 1), null)).toBe(true);

    // clear 整屏复原
    grid.clear();
    expect(grid.getCell(0, 0)).toBeNull();
  });
});
