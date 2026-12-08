/**
 * 编辑器视图单测：CellGrid 真身读回——composer 形（V-0 注③ 框退役：`› `
 * 提示符 + 底色染色块 + 框线零占位；› 恒 bold 默认前景 / 失焦·禁用档 dim
 * 〔R-6 翻档——accent/secondary 两态色退役〕+ 空稿占位符 dim）、长行折行
 * 落格（词边界软折 + 超宽词字素硬折——R30 翻档；折点悬挂空白不越 region、
 * 悬挂位光标钳末格）、滚动指示右内衬列（R69——单列 dim ↑/↓ 无计数）、
 * 视口滚动光标恒可视、光标声明（聚焦独占）、IME 预编辑下划线段。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid, tabStopAdvance } from '../../engine/index.js';
import { builtinPalette, DEFAULT_THEME, overlayBoard, resolveTheme } from '../theme/index.js';
import { EditorModel } from './editor-model.js';
import { EditorView } from './editor-view.js';

/** 读回一行（未写格按空格、trimEnd 对齐视觉行） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 便捷：模型灌文 + 建视图 */
function viewOf(
  text: string,
  opts: { maxVisibleLines?: number; layoutWidth?: number } = {},
): { view: EditorView; model: EditorModel } {
  const model = new EditorModel();
  model.setText(text);
  model.setLayoutWidth(opts.layoutWidth ?? 200);
  return { view: new EditorView(model, opts), model };
}

describe('EditorView 量高', () => {
  it('空输入呈现 1 行 + 上下垫 2——量高 3（Phase 0 P0-G：对齐 Codex 3 行空框，五件批双计勘正）', () => {
    const { view } = viewOf('');
    expect(view.measure(20)).toBe(3); // 内容 1（MIN_PRESENTED_LINES = 1）+ 垫 2
  });

  it('视觉行数夹 maxVisibleLines（帽 ≥ 最小高形帽辖内容）', () => {
    const wide = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 4 });
    expect(wide.view.measure(20)).toBe(6); // 内容 5 夹帽 4 + 垫 2
    const narrow = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 2 });
    expect(narrow.view.measure(20)).toBe(4); // 帽 2 辖上限 + 垫 2（page 步幅与帽同源——帽语义不动承重旧不变式）
  });

  it('迟滞带（R3 批 10j）：恰降 1 行保持上次、降 2 行才缩（垫 +2 恒叠加；增量退格路测防抖）', () => {
    const { view, model } = viewOf('a\nb\nc\nd', { maxVisibleLines: 8 });
    expect(view.measure(20)).toBe(6); // 4 行即时 + 垫 2
    // 增量退格（非 setText 整替——整替会复位 lastShownLines 即时落高）：4 → 3 恰降 1 行保持 4
    model.moveEnd();
    model.backspace(); // 删 'd' → 'a\nb\nc\n'（仍 4 行——末行空）
    expect(view.measure(20)).toBe(6);
    model.backspace(); // 删末行换行 → 'a\nb\nc'（3 行：恰降 1——迟滞保持 4）
    expect(view.measure(20)).toBe(6); // 保持 4 + 垫 2
    model.backspace(); // 删 'c' → 'a\nb\n'（仍 3 行——持平）
    expect(view.measure(20)).toBe(6);
    model.backspace(); // 删换行 → 'a\nb'（2 行：相对保持值 4 降 2——跟随缩）
    expect(view.measure(20)).toBe(4); // 2 + 垫 2
    model.backspace(); // 删 'b' → 'a\n'（仍 2 行）
    model.backspace(); // 删换行 → 'a'（1 行：回到 minLines 即刻退出迟滞——P0-9 归底退出律）
    expect(view.measure(20)).toBe(3); // 1 + 垫 2（不死锁 2 行）
  });

  it('迟滞带 3→2 / 2→1 退格链：3 行降 2 保持 3；2 降 1 回到 minLines 即刻缩（P0-9 归底退出律）', () => {
    const { view, model } = viewOf('a\nb\nc', { maxVisibleLines: 8 });
    expect(view.measure(20)).toBe(5); // 3 + 垫 2
    model.moveEnd();
    model.backspace(); // → 'a\nb\n'（3 行持平）
    model.backspace(); // → 'a\nb'（2 行：恰降 1 迟滞保持 3）
    expect(view.measure(20)).toBe(5);
    model.backspace(); // → 'a\n'（2 行持平）
    model.backspace(); // → 'a'（1 行：totalRows === minLines 即刻退出——修前红：永久锁死 3）
    expect(view.measure(20)).toBe(3);
  });

  it('setText 整替即时落高（不迟滞）：4 行稿整替为 2 行稿即显 2（+垫 2 = 4）；清稿立即回 3 行', () => {
    const { view, model } = viewOf('a\nb\nc\nd', { maxVisibleLines: 8 });
    expect(view.measure(20)).toBe(6); // 4 + 垫 2
    model.setText('a\nb'); // 整替（replaceGeneration 递增）——复位 lastShownLines 即时落高
    expect(view.measure(20)).toBe(4); // 2 + 垫 2（修前红：迟滞按 4 行稿保持 3 → 5）
    model.setText(''); // 清稿整替
    expect(view.measure(20)).toBe(3); // 空稿 1 + 垫 2
  });

  it('2 行稿退格 / 提交清稿立即回到 3 行（P0-9 死锁回归锁：不死锁 4 行）', () => {
    const { view, model } = viewOf('a\nb', { maxVisibleLines: 8 });
    expect(view.measure(20)).toBe(4); // 2 + 垫 2
    model.moveEnd();
    model.backspace();
    model.backspace(); // 'a\nb' → 'a\n' → 'a'（2 行 → 1 行）
    expect(view.measure(20)).toBe(3); // 修前红：迟滞 4 行死锁
    model.setText('a\nb');
    expect(view.measure(20)).toBe(4);
    model.submit(); // 提交清稿（replaceGeneration 不变——R69 十勘契约）→ 须靠 isEmpty() 观测复位
    expect(view.measure(20)).toBe(3); // 修前红：4 行死锁
  });

  it('长行折行计入量高（字素硬折——2 行稿 4 行总高）', () => {
    const { view } = viewOf('aaaaaaaaaa', { layoutWidth: 8 });
    expect(view.measure(10)).toBe(4); // 8 列折两行——2 + 垫 2
  });

  it('【sweep23-件1 修前红→回归锁】contentRows 帽内口径：长稿裸行数夹呈现帽（超帽不可呈现——垫行不得借道内容地板保位）', () => {
    const { view } = viewOf('a\nb\nc\nd\ne\nf\ng\nh', { maxVisibleLines: 5 });
    expect(view.measure(20)).toBe(7); // 呈现 5（帽钳）+ 垫 2
    // 修前 8（裸值）：固定区梯「收缩至内容高」目标虚高——极小视口下量高 7
    // 钳位不咬合、2 行垫借「内容行硬地板」地位永不退让 → 固定区超屏触发
    // MainScreen 陈货守卫整段不写（7 行屏长稿实测 ›/状态行全缺席）
    expect(view.contentRows()).toBe(5);
  });

  it('【R69 九勘①修前红→回归锁】contentRows 计入回搜行：帽内视觉行数 + 回搜行 1——分配梯制度位下界 / 夹态判据 / 保底槽三处同取；searchRows 供末位硬夹下界 2 的判据位', () => {
    const { view, model } = viewOf('a\nb\nc\nd\ne\nf\ng\nh', { maxVisibleLines: 5 });
    expect(view.searchRows()).toBe(0); // 未量高过 0
    view.measure(20);
    expect(view.contentRows()).toBe(5);
    expect(view.searchRows()).toBe(0);
    model.beginHistorySearch(); // 回搜行在场
    view.measure(20);
    expect(view.contentRows()).toBe(6); // 修前红：5——回搜行不入内容行数，分配 5 行而视图只容 4 行正文（隐首行画 ↑）
    expect(view.searchRows()).toBe(1);
    model.cancelHistorySearch(); // 回搜关闭——恢复原账
    view.measure(20);
    expect(view.contentRows()).toBe(5);
    expect(view.searchRows()).toBe(0);
    // 无帽形（inline Infinity）：裸视觉行数 + 回搜行
    const inline = viewOf('a\nb\nc', { maxVisibleLines: Infinity });
    inline.model.beginHistorySearch();
    inline.view.measure(20);
    expect(inline.view.contentRows()).toBe(4); // 3 + 1
    expect(inline.view.searchRows()).toBe(1);
  });
});

describe('EditorView 上下空行垫（量高 +2 的渲染侧分档）', () => {
  it('高足全垫：上垫行空白 + › 行落第二行 + 下垫行空白——光标随内容行偏移', () => {
    const { view } = viewOf('ab');
    view.setFocused(true);
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 6, height: 3 }); // 量高恰 3（内容 1 + 垫 2）
    expect(readRow(grid, 0, 10)).toBe(''); // 上垫——空行（呼吸垫，非内容行）
    expect(readRow(grid, 1, 10)).toBe('› ab'); // 内容首行（上垫之下）
    expect(readRow(grid, 2, 10)).toBe(''); // 下垫——空行
    expect(grid.cursor).toEqual({ row: 1, col: 4, visible: true }); // 光标随内容行偏移 +1
  });

  it('底色染色块铺底含垫行（band 整 region——垫行同带一体块面）', () => {
    const theme = resolveTheme(builtinPalette('dark'), '256', { r: 32, g: 32, b: 32 });
    expect(theme.userMessageBg).toBeDefined(); // rig 自证：混合腿确产底色键
    const { view } = viewOf('ab');
    view.setTheme(theme);
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 10, height: 3 });
    expect(grid.getCell(0, 0)?.style?.bg).toEqual(theme.userMessageBg); // 上垫行铺底
    expect(grid.getCell(2, 9)?.style?.bg).toEqual(theme.userMessageBg); // 下垫行铺底
  });

  it('垫让路分档：决议高 +1 单上垫；恰决议高零垫全内容；深截断内容区收窄', () => {
    const { view } = viewOf('a\nb\nc\nd');
    const five = new CellGrid(10, 5);
    view.render(five, { row: 0, col: 0, width: 6, height: 5 }); // 决议高 4 + 1——单上垫（上侧优先）
    expect(readRow(five, 0, 10)).toBe('');
    expect(readRow(five, 1, 10)).toBe('› a');
    const four = new CellGrid(10, 4);
    view.render(four, { row: 0, col: 0, width: 6, height: 4 }); // 恰决议高——垫全让
    expect(readRow(four, 0, 10)).toBe('› a');
    expect(readRow(four, 3, 10)).toBe('  d');
    const one = new CellGrid(10, 1);
    view.render(one, { row: 0, col: 0, width: 6, height: 1 }); // 深截断——内容区 1 行
    expect(readRow(one, 0, 10)).toBe('› d  ↑'); // 光标归尾沉底——上方隐藏 3 行，右内衬列 ↑
  });

  it('多行稿截断（高 < 决议高）：内容区内滚 + 右内衬列指示写首/末内容行（垫已让路）', () => {
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 8 });
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 }); // 决议高 5 > 2——内部滚动
    expect(readRow(grid, 0, 10)).toBe('› d      ↑'); // 光标归尾沉底——首内容行右内衬列 ↑（零垫位；正文列原样）
    expect(readRow(grid, 1, 10)).toBe('  e');
  });
});

describe('EditorView 呈现策略参数化（五件批 A+B——底铬瞬时输入行 opt-out）', () => {
  it('minPresentedLines 1 + padRows 0 + placeholder null：空稿量高恒 1 零铺垫零垫——› 落 region 首行独占（单行档回归旧几何）', () => {
    // viewer 导出/搜索行（单行形设计锁）显式 opt-out——主 composer 呈现最小高
    // + 垫（A+B 时 3+2，Phase 0 P0-G 后 1+2）
    // 辖主 composer 不辖底铬；R-6 占位符同族第三参——功能输入行 null 退役
    // （composer 占位文不辖该位）；此锁钉参数化契约本体（viewer 测试只传递覆盖）
    const model = new EditorModel();
    model.setText('');
    model.setLayoutWidth(200);
    const view = new EditorView(model, {
      maxVisibleLines: 1,
      minPresentedLines: 1,
      padRows: 0,
      placeholder: null,
    });
    expect(view.measure(20)).toBe(1); // 空稿零铺垫（minPresentedLines 1）零垫
    const grid = new CellGrid(10, 3);
    view.setFocused(true);
    view.render(grid, { row: 0, col: 0, width: 6, height: 3 }); // 高足——垫分档退化恒零垫
    expect(readRow(grid, 0, 10)).toBe('›'); // 提示符在 region 首行独占（无上垫无占位符——修前红位：R-6 直合并显「› 输…」）
  });
});

describe('EditorView composer 形（V-0 注③——全宽框退役）', () => {
  it('› 前缀 + 正文落位、region 内零框字符', () => {
    const { view } = viewOf('ab');
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 6, height: 1 }); // 恰决议高（内容 1——Phase 0 P0-G 空框收 3 后 1 行稿决议高 1）
    expect(readRow(grid, 0, 10)).toBe('› ab');
    expect(readRow(grid, 1, 10)).toBe(''); // 框退役——上下边框行零占位
    expect(readRow(grid, 2, 10)).toBe('');
    // 框字符全 region 扫缺席（┌┐└┘─│ 六件）
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 6; c++) {
        expect('┌┐└┘─│').not.toContain(grid.getCell(r, c)?.grapheme ?? ' ');
      }
    }
  });

  it('› 恒 bold 默认前景（聚焦）/ 非聚焦 dim（R-6 翻档——accent/secondary 两态色退役该位）', () => {
    const { view } = viewOf('ab');
    const focused = new CellGrid(10, 5);
    view.setFocused(true);
    view.render(focused, { row: 0, col: 0, width: 6, height: 1 });
    expect(focused.getCell(0, 0)?.grapheme).toBe('›');
    // 修前红位：聚焦 fg = accent；翻档后 = bold + 默认前景（无 fg）
    expect(focused.getCell(0, 0)?.style.bold).toBe(true);
    expect(focused.getCell(0, 0)?.style.fg).toBeUndefined();
    const plain = new CellGrid(10, 5);
    view.setFocused(false);
    view.render(plain, { row: 0, col: 0, width: 6, height: 1 });
    // 修前红位：非聚焦 fg = secondary；翻档后 = dim
    expect(plain.getCell(0, 0)?.style.dim).toBe(true);
    expect(plain.getCell(0, 0)?.style.fg).toBeUndefined();
  });

  it('空稿占位符：› 后同列 dim「输入消息…」；有稿即被正文覆盖（R-6 新增面；R70 起仅聚焦态绘制）', () => {
    // 空稿：占位符与正文同位（列 2 起——无额外缩进）
    const empty = viewOf('');
    empty.view.setFocused(true);
    const grid = new CellGrid(12, 3);
    empty.view.render(grid, { row: 0, col: 0, width: 12, height: 1 });
    expect(readRow(grid, 0, 12)).toBe('› 输入消息…');
    expect(grid.getCell(0, 2)?.style?.dim).toBe(true); // dim 弱提示（非 accent）
    // 有稿：占位符不显（正文覆盖位）
    const filled = viewOf('ab');
    filled.view.setFocused(true);
    const grid2 = new CellGrid(10, 3);
    filled.view.render(grid2, { row: 0, col: 0, width: 10, height: 1 });
    expect(readRow(grid2, 0, 10)).toBe('› ab');
  });

  it('R70 失焦整块 dim：底色带／正文／预编辑同降档，失焦不画占位符；setFocused(true) 复原（修前红：只 › 一格 dim、占位符照画）', () => {
    const theme = resolveTheme(builtinPalette('dark'), '256', { r: 32, g: 32, b: 32 });
    const { view, model } = viewOf('ab');
    view.setTheme(theme);
    view.setFocused(true);
    model.setPreedit('zu');
    // Phase 0 P0-G：1 行稿决议高 1——区域高 1 即恰决议高零垫（内容落行 0，行列表述不变）
    const focused = new CellGrid(12, 3);
    view.render(focused, { row: 0, col: 0, width: 12, height: 1 });
    expect(focused.getCell(0, 0)?.style.dim).toBeUndefined(); // 聚焦 › 无 dim
    expect(focused.getCell(0, 2)?.style.dim).toBeUndefined(); // 聚焦正文无 dim
    expect(focused.getCell(0, 4)?.style.dim).toBeUndefined(); // 聚焦预编辑无 dim
    view.setFocused(false);
    const dimmed = new CellGrid(12, 3);
    view.render(dimmed, { row: 0, col: 0, width: 12, height: 1 });
    expect(dimmed.getCell(0, 0)?.style.dim).toBe(true); // › dim（既有）
    expect(dimmed.getCell(0, 2)?.style.dim).toBe(true); // 修前红：正文无 dim
    expect(dimmed.getCell(0, 4)?.style.dim).toBe(true); // 修前红：预编辑无 dim
    expect(dimmed.getCell(0, 4)?.style.underline).toBe(true); // 预编辑下划线保留（叠 dim）
    // 底色带同降档（铺底格携 dim + bg）
    expect(dimmed.getCell(0, 9)?.style.dim).toBe(true); // 修前红：带格无 dim
    expect(dimmed.getCell(0, 9)?.style.bg).toEqual(theme.userMessageBg);
    // 失焦 + 空稿：不画占位符（修前红：照画）
    const empty = viewOf('');
    const emptyGrid = new CellGrid(12, 3);
    empty.view.render(emptyGrid, { row: 0, col: 0, width: 12, height: 1 });
    expect(readRow(emptyGrid, 0, 12)).toBe('›');
    expect(emptyGrid.getCell(0, 2)).toBeNull(); // 修前红位：占位符格
    empty.view.setFocused(true);
    const refocus = new CellGrid(12, 3);
    empty.view.render(refocus, { row: 0, col: 0, width: 12, height: 1 });
    expect(readRow(refocus, 0, 12)).toBe('› 输入消息…'); // 复原
  });

  it('R70 × R36 禁用占位同组：setDisabled(true, 文案) 聚焦空稿示禁用占位且 › dim、隐光标；失焦不画占位符', () => {
    const { view } = viewOf('');
    view.setFocused(true);
    view.setDisabled(true, '此子代理由父会话控制，直接输入已禁用');
    const grid = new CellGrid(44, 3);
    view.render(grid, { row: 0, col: 0, width: 44, height: 1 });
    expect(readRow(grid, 0, 44)).toBe('› 此子代理由父会话控制，直接输入已禁用');
    expect(grid.getCell(0, 0)?.style.dim).toBe(true); // › dim
    expect(grid.getCell(0, 2)?.style.dim).toBe(true); // 禁用占位 dim
    expect(grid.cursor).toBeNull(); // 禁用空稿隐光标（不声明本帧光标）
    // 失焦时同样不画占位符（R70 统一占位符门）
    view.setFocused(false);
    const unfocused = new CellGrid(44, 3);
    view.render(unfocused, { row: 0, col: 0, width: 44, height: 1 });
    expect(readRow(unfocused, 0, 44)).toBe('›');
  });

  it('R64 bashMode 提示符列画 `!` error 色 bold；bash 态可见空稿不画占位符（07 §4.1 L362 R64 / L211 射程注）', () => {
    const { view, model } = viewOf('git status');
    view.setFocused(true);
    view.setShellMode(true);
    // Phase 0 P0-G：1 行稿决议高 1——区域高 1 即恰决议高零垫（`!` 落行 0，行列表述不变）
    const grid = new CellGrid(20, 3);
    view.render(grid, { row: 0, col: 0, width: 20, height: 1 });
    expect(grid.getCell(0, 0)?.grapheme).toBe('!'); // 修前红：'›'
    expect(grid.getCell(0, 0)?.style.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style.fg).toBeDefined(); // error 语义色（主题键）
    expect(readRow(grid, 0, 20)).toBe('! git status');
    // 光标声明 = 1 + 显示列（› 宽 2 同位——`!` 后仍是 1 空格 + 正文）
    model.moveHome();
    const cursorGrid = new CellGrid(20, 3);
    view.render(cursorGrid, { row: 0, col: 0, width: 20, height: 1 });
    expect(cursorGrid.cursor).toEqual({ row: 0, col: 2, visible: true });
    // bash 态可见空稿：无占位符
    const empty = viewOf('');
    empty.view.setFocused(true);
    empty.view.setShellMode(true);
    const emptyGrid = new CellGrid(12, 3);
    empty.view.render(emptyGrid, { row: 0, col: 0, width: 12, height: 1 });
    expect(readRow(emptyGrid, 0, 12)).toBe('!'); // 修前红：'› 输入消息…'
    expect(emptyGrid.getCell(0, 2)).toBeNull();
    // 退出 bash 态复原
    empty.view.setShellMode(false);
    const back = new CellGrid(12, 3);
    empty.view.render(back, { row: 0, col: 0, width: 12, height: 1 });
    expect(readRow(back, 0, 12)).toBe('› 输入消息…');
  });

  it('shell 提示符走 status 单源工厂 Failure 档（主题 × 状态合流批——字节恒等迁位）：error 键 + bold，失焦叠 dim 不丢（两者并存），自定义板 error 覆写随行', () => {
    // 本位修前已是 `{ bold, fg: error }` / `{ bold, fg: error, dim }`——迁移字节恒等（上锁不翻）；
    // 本锁补三面：失焦 dim 与 bold 并存（R70 整块降档不丢 bold）、自定义板覆写随行、底色合成形
    const custom = resolveTheme(builtinPalette('dark'), 'truecolor'); // error = ANSI 1 全档同值
    const { view } = viewOf('git status');
    view.setTheme(custom);
    view.setShellMode(true);
    view.setFocused(true);
    const focused = new CellGrid(20, 3);
    view.render(focused, { row: 0, col: 0, width: 20, height: 1 });
    expect(focused.getCell(0, 0)?.style).toEqual({ fg: custom.error, bold: true });
    view.setFocused(false);
    const unfocused = new CellGrid(20, 3);
    view.render(unfocused, { row: 0, col: 0, width: 20, height: 1 });
    expect(unfocused.getCell(0, 0)?.grapheme).toBe('!');
    expect(unfocused.getCell(0, 0)?.style).toEqual({ fg: custom.error, bold: true, dim: true });
    // 自定义板 error 显式 rgb：提示符前景随覆写（恒 bold）
    const overridden = resolveTheme(overlayBoard(builtinPalette('dark'), { error: { r: 4, g: 5, b: 6 } }), 'truecolor');
    const customView = viewOf('git status').view;
    customView.setTheme(overridden);
    customView.setShellMode(true);
    customView.setFocused(true);
    const customGrid = new CellGrid(20, 3);
    customView.render(customGrid, { row: 0, col: 0, width: 20, height: 1 });
    expect(customGrid.getCell(0, 0)?.style).toEqual({ fg: overridden.error, bold: true });
    // 底色合成形：探测 terminalBg 使 userMessageBg 在场，聚焦与失焦 shell 提示符均携 bg 合成
    const probed = resolveTheme(builtinPalette('dark'), 'truecolor', { r: 32, g: 32, b: 32 });
    expect(probed.userMessageBg).toBeDefined();
    const bgView = viewOf('git status').view;
    bgView.setTheme(probed);
    bgView.setShellMode(true);
    bgView.setFocused(true);
    const bgFocused = new CellGrid(20, 3);
    bgView.render(bgFocused, { row: 0, col: 0, width: 20, height: 1 });
    expect(bgFocused.getCell(0, 0)?.style).toEqual({ fg: probed.error, bold: true, bg: probed.userMessageBg });
    bgView.setFocused(false);
    const bgUnfocused = new CellGrid(20, 3);
    bgView.render(bgUnfocused, { row: 0, col: 0, width: 20, height: 1 });
    expect(bgUnfocused.getCell(0, 0)?.style).toEqual({
      fg: probed.error,
      bold: true,
      dim: true,
      bg: probed.userMessageBg,
    });
  });

  it('region 平移：起点非零', () => {
    const { view } = viewOf('ab');
    const grid = new CellGrid(12, 5);
    view.render(grid, { row: 1, col: 3, width: 6, height: 1 });
    expect(readRow(grid, 1, 12)).toBe('   › ab');
  });

  it('底色染色块（userMessageBg 在场）：整块铺底全宽带 + 正文/› 携底色', () => {
    // 探测背景在场（OSC 11 混合腿）——resolveTheme 产出 userMessageBg 定值
    //（混合腿入参 = RgbChannels 探测值——transcript.test 同形；256 色深可表底色）
    const theme = resolveTheme(builtinPalette('dark'), '256', { r: 32, g: 32, b: 32 });
    expect(theme.userMessageBg).toBeDefined(); // rig 自证：混合腿确产底色键
    const { view } = viewOf('ab');
    view.setTheme(theme);
    view.setFocused(true);
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(readRow(grid, 0, 10)).toBe('› ab');
    // 全宽带：正文格 / 尾部空白格 / › 前缀格皆携 bg
    expect(grid.getCell(0, 2)?.style?.bg).toEqual(theme.userMessageBg);
    expect(grid.getCell(0, 9)?.style?.bg).toEqual(theme.userMessageBg);
    expect(grid.getCell(0, 0)?.style?.bg).toEqual(theme.userMessageBg);
    // R-6 翻档：聚焦 › = bold + bg 合成（accent 前景退役该位）
    expect(grid.getCell(0, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 0)?.style?.fg).toBeUndefined();
  });

  it('底色缺席（探测缺席/降采形）：零背景带诚实回退—— › 前缀独挑边界', () => {
    const { view } = viewOf('ab');
    view.setFocused(true); // 聚焦态校验正文裸写（失焦态 R70 整块 dim 另锁）
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(grid.getCell(0, 2)?.style).toEqual({}); // 正文裸写（style 空对象——无 fg/bg）
    expect(grid.getCell(0, 9)).toBeNull(); // 尾部格未写（透明——无带可铺）
  });
});

describe('EditorView 长行折行', () => {
  it('超宽逻辑行折入多行（整字下移、续行两空格缩进对齐）', () => {
    // R-1 右缘 1 列：region 7 → 内容宽 7−3 = 4（layoutWidth 直注 4 同宽）
    const { view } = viewOf('中中中中', { layoutWidth: 4 });
    const grid = new CellGrid(7, 5);
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 });
    // 每视觉行恰 2 个 CJK（4 列），共 2 行；续行缩进 2 与 › 前缀同宽对齐
    expect(readRow(grid, 0, 7)).toBe('› 中中');
    expect(readRow(grid, 1, 7)).toBe('  中中');
  });

  it('词边界软折落格（R30 editor-033）：hello world foo @10 → › hello / ␠␠world foo（修前词中断裂）', () => {
    // region 13 → 内容宽 13−3 = 10
    const { view } = viewOf('hello world foo', { layoutWidth: 10 });
    const grid = new CellGrid(13, 5);
    view.render(grid, { row: 0, col: 0, width: 13, height: 2 }); // 恰决议高 2（两视觉行）——零垫
    expect(readRow(grid, 0, 13)).toBe('› hello'); // 修前「› hello worl」
    expect(readRow(grid, 1, 13)).toBe('  world foo'); // 修前「  d foo」
  });

  it('折点悬挂空白不越 region 右界：越界格零写、邻区内容不被空格覆盖', () => {
    // 'ab' + 六空格 + 'cd' @4：段 [0,8) 真宽 8（悬挂六空格）、可见宽 2；region 7 列
    // （内容 4 + 前缀 2 + 右缘 1）——悬挂空白只许落在 region 内，不得写到 col 7 以外
    const { view } = viewOf('ab      cd', { layoutWidth: 4 });
    const grid = new CellGrid(16, 3);
    for (let col = 7; col < 16; col++) grid.setCell(0, col, 'X'); // region 右侧哨兵
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 }); // 恰决议高 2——零垫
    expect(readRow(grid, 0, 7)).toBe('› ab');
    expect(readRow(grid, 1, 7)).toBe('  cd');
    for (let col = 7; col < 16; col++) expect(grid.getCell(0, col)?.grapheme).toBe('X'); // 修前：col 7..9 被空格覆写
  });
});

describe('EditorView 滚动指示右内衬列（R69——inline 无显式帽夹态与 owned 声明帽同形：单列 dim ↑/↓ 无计数；` ↑ N 更多 ` 全形与 `↑N` 紧凑形退役）', () => {
  it('下方溢出：末内容行右内衬列单列 dim ↓，正文列零遮挡（修前红：` ↓ 3 更多 ` 全形覆盖正文行）', () => {
    const { view, model } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 2 });
    model.moveHome(); // 归列
    for (let i = 0; i < 4; i++) model.moveUp(); // 光标归首行行首
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    expect(readRow(grid, 0, 10)).toBe('› a'); // 顶行正文原样（上方无隐藏——无 ↑）
    expect(readRow(grid, 1, 10)).toBe('  b      ↓'); // 末内容行右内衬列 col 9 单列 ↓
    expect(grid.getCell(1, 9)?.grapheme).toBe('↓');
    expect(grid.getCell(1, 9)?.style.dim).toBe(true); // 指示 dim
    expect(readRow(grid, 1, 10)).not.toContain('更多'); // 旧计数全形退役
  });

  it('光标滚出下方沉底 + 上方溢出：顶行右内衬列 dim ↑（宽 10 与宽 24 同列形）', () => {
    // setText 光标归尾（末行 'e'）——渲染须滚到光标可视
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 2 });
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    // 上方溢出 3 行：首内容行 `› d` 原样 + 右内衬列 ↑（修前整行被 ` ↑ 3 更多 ` 覆盖）
    expect(readRow(grid, 0, 10)).toBe('› d      ↑');
    expect(grid.getCell(0, 9)?.style.dim).toBe(true);
    expect(readRow(grid, 1, 10)).toBe('  e');
    const up = new CellGrid(24, 2);
    view.render(up, { row: 0, col: 0, width: 24, height: 2 });
    expect(readRow(up, 0, 24)).toBe(`› d${' '.repeat(20)}↑`); // 内衬列恒 region 末列（col 23）
  });

  it('窄区（宽 8）同取右内衬列：col 7 单列 ↑（修前红：`↑3` 紧凑形占用正文列）', () => {
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: 2 });
    const narrow = new CellGrid(8, 2);
    view.render(narrow, { row: 0, col: 0, width: 8, height: 2 });
    expect(readRow(narrow, 0, 8)).toBe('› d    ↑'); // 前缀 2 + 内容 5 + 内衬 1 = 8
  });

  it('宽 ≤ 3 无右内衬列不写——单列正文不被覆盖（前导字符不被静默吸收左移）', () => {
    // 12 单字符行、maxVisibleLines 2、光标归尾 → 顶行上方溢出 10 行：region 宽 3
    // 内容区仅 1 列、右缘让位守卫已 waiver 该列——无内衬列即不写；修前紧凑
    // ' ↑10'（宽 4）> region 宽 3 → 起列负值、CellGrid 静默吸收前导空格——'↑10'
    // 左移贴 region 左缘整行盖掉内容行（负起列族谱）
    const overflowText = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl';
    const { view } = viewOf(overflowText, { maxVisibleLines: 2, layoutWidth: 40 });
    const grid = new CellGrid(6, 2);
    view.render(grid, { row: 0, col: 0, width: 3, height: 2 });
    expect(readRow(grid, 0, 6)).toBe('› k'); // 顶行 = 首呈现行（指示缺席）
    expect(readRow(grid, 1, 6)).toBe('  l');
    // R69 首轮冷读 F1：上方夹具首内容行末格已有可见字符、被「内容胜出」闸掩蔽——
    // 宽门 `<=` → `<` 突变存活。首内容行为空行时末格空（null）才是宽门的真承重位：
    // 6 行稿（行 3 空行）、帽 3、光标沉底 → 视口提至行 3，上方隐藏 3 行
    const blank = viewOf('a\nb\nc\n\ne\nf', { maxVisibleLines: 3, layoutWidth: 40 });
    const g3 = new CellGrid(6, 3);
    blank.view.render(g3, { row: 0, col: 0, width: 3, height: 3 });
    expect(readRow(g3, 0, 6)).toBe('›'); // 首内容行 = 空行（仅提示符）
    expect(g3.getCell(0, 2)).toBeNull(); // 宽 3 无内衬列——上方隐藏亦不写 ↑
  });

  it('宽 4 恰有右内衬列写 ↑——不覆盖正文列（修前红：` ↑10` 起列 0 恰满覆盖整行）', () => {
    const overflowText = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl';
    const { view } = viewOf(overflowText, { maxVisibleLines: 2, layoutWidth: 40 });
    const grid = new CellGrid(6, 2);
    view.render(grid, { row: 0, col: 0, width: 4, height: 2 });
    expect(readRow(grid, 0, 4)).toBe('› k↑'); // col 3 = 右内衬列；正文单列 col 2 原样
    expect(grid.getCell(0, 3)?.style.dim).toBe(true);
  });
});

describe('EditorView R69 内部滚动指示——右内衬列单列 dim ↑/↓ 无计数（owned 声明帽与 inline 夹态同形）', () => {
  /** 长稿 + maxHeight 在场的便捷构造（owned 形：声明帽即呈现帽） */
  function cappedView(text: string, maxHeight: number): { view: EditorView; model: EditorModel } {
    const { view, model } = viewOf(text, { maxVisibleLines: maxHeight });
    view.setMaxHeight(maxHeight);
    return { view, model };
  }

  it('setMaxHeight 注入即夹呈现帽：量高 = 帽 + 垫、contentRows 夹帽；置 null 回声明帽缺席（呈现帽维持现值）', () => {
    const { view } = viewOf('a\nb\nc\nd\ne\nf', { maxVisibleLines: 8 });
    view.setMaxHeight(3);
    expect(view.measure(20)).toBe(5); // 帽 3 + 垫 2
    expect(view.contentRows()).toBe(3);
    view.setMaxHeight(null);
    expect(view.measure(20)).toBe(5); // 呈现帽维持 3（帽随几何归 setMaxVisibleLines 单源——不回 8）
  });

  it('下方溢出：末内容行右内衬列单列 dim ↓ 无计数，正文列零遮挡（修前红：旧形 ` ↓ 3 更多 ` 覆盖正文）', () => {
    const { view, model } = cappedView('abcdefg\nb\nc\nd\ne', 2);
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveUp(); // 光标归首行行首
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 }); // 前缀 2 + 内容 7 + 右内衬 1 = 10
    expect(readRow(grid, 0, 10)).toBe('› abcdefg'); // 正文满 7 列零遮挡
    expect(readRow(grid, 1, 10)).toBe('  b      ↓'); // 右内衬列 col 9 单列 ↓，无计数无「更多」
    expect(grid.getCell(1, 9)?.grapheme).toBe('↓');
    expect(grid.getCell(1, 9)?.style.dim).toBe(true);
    expect(grid.getCell(0, 9)).toBeNull(); // 顶部无隐藏行——无 ↑
  });

  it('上方溢出：顶行右内衬列 dim ↑；底行无隐藏不画 ↓', () => {
    const { view } = cappedView('a\nb\nc\nd\ne', 2);
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 }); // 光标归尾：显示 d / e
    expect(readRow(grid, 0, 10)).toBe('› d      ↑');
    expect(grid.getCell(0, 9)?.style.dim).toBe(true);
    expect(readRow(grid, 1, 10)).toBe('  e');
    expect(grid.getCell(1, 9)).toBeNull();
  });

  it('双向溢出：顶行 ↑、底行 ↓、中间行右内衬列空白', () => {
    const { view, model } = cappedView('a\nb\nc\nd\ne', 3);
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveUp(); // a
    model.moveDown();
    model.moveDown(); // c → 视口 [a..c]，下方溢出
    model.moveDown(); // d → 滚到 [b..d]，上下同时溢出
    const grid = new CellGrid(10, 3);
    view.render(grid, { row: 0, col: 0, width: 10, height: 3 });
    expect(readRow(grid, 0, 10)).toBe('› b      ↑');
    expect(readRow(grid, 1, 10)).toBe('  c');
    expect(readRow(grid, 2, 10)).toBe('  d      ↓');
    expect(grid.getCell(1, 9)).toBeNull();
  });

  it('底色带连续性：userMessageBg 在场时右内衬列 ↑/↓ 携 dim 与 bg，带不凿洞', () => {
    const theme = resolveTheme(builtinPalette('dark'), '256', { r: 32, g: 32, b: 32 });
    expect(theme.userMessageBg).toBeDefined();
    const { view } = cappedView('a\nb\nc\nd\ne', 2);
    view.setTheme(theme);
    const grid = new CellGrid(10, 4); // 高 4 = 内容 2 + 上下垫 2
    view.render(grid, { row: 0, col: 0, width: 10, height: 4 });
    // 行 0 上垫行（不画指示）、行 1 首内容行（↑）、行 2 末内容行、行 3 下垫行
    expect(grid.getCell(0, 9)?.grapheme).toBe(' ');
    expect(grid.getCell(1, 9)?.grapheme).toBe('↑');
    expect(grid.getCell(1, 9)?.style.dim).toBe(true);
    expect(grid.getCell(1, 9)?.style.bg).toEqual(theme.userMessageBg);
    expect(grid.getCell(2, 9)?.grapheme).toBe(' ');
    expect(grid.getCell(2, 9)?.style.bg).toEqual(theme.userMessageBg);
    expect(grid.getCell(3, 9)?.grapheme).toBe(' ');
  });

  it('不遮挡正文列：右内衬列已被可见字符占用时该行不画指示（内容胜出）', () => {
    const { view, model } = cappedView('a\nb\nc\nd\ne', 2);
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveUp(); // 顶对齐：底行有 ↓
    const grid = new CellGrid(10, 2);
    grid.setCell(1, 9, 'X'); // 哨兵：右内衬列被可见字符占用
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    expect(grid.getCell(1, 9)?.grapheme).toBe('X'); // 指示不覆盖可见内容
  });

  it('无显式帽（inline Infinity + setMaxHeight(null)）矮区域内部滚动同取右内衬形——指示不系于声明帽在场（修前红：维持 ` ↑ 3 更多 ` 计数形）', () => {
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    view.setMaxHeight(null);
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    expect(readRow(grid, 0, 10)).toBe('› d      ↑'); // 右内衬列单列 ↑——正文 `› d` 原样
    expect(readRow(grid, 1, 10)).toBe('  e');
    expect(grid.getCell(0, 9)?.grapheme).toBe('↑');
    expect(grid.getCell(1, 9)).toBeNull(); // 底行无隐藏——无 ↓
    expect(readRow(grid, 0, 10)).not.toContain('更多');
  });

  it('夹态视口跟随光标：光标到首行 → 视口提顶（↑ 消、↓ 现）；移回末行 → 沉底（↑ 回、↓ 消）', () => {
    const { view, model } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    const bottom = new CellGrid(10, 2);
    view.render(bottom, { row: 0, col: 0, width: 10, height: 2 }); // 光标在 e：显示 d/e、上方 3 行隐藏
    expect(readRow(bottom, 0, 10)).toBe('› d      ↑');
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveUp(); // 光标到 a——视口提顶
    const top = new CellGrid(10, 2);
    view.render(top, { row: 0, col: 0, width: 10, height: 2 });
    expect(readRow(top, 0, 10)).toBe('› a');
    expect(readRow(top, 1, 10)).toBe('  b      ↓');
    for (let i = 0; i < 4; i++) model.moveDown(); // 回 e——沉底
    model.moveEnd();
    const back = new CellGrid(10, 2);
    view.render(back, { row: 0, col: 0, width: 10, height: 2 });
    expect(readRow(back, 0, 10)).toBe('› d      ↑');
    expect(readRow(back, 1, 10)).toBe('  e');
  });

  it('夹态边界——只吃垫不画指示：实得高落在内容行数与自然高之间（内容 5 / 自然 7 / 实得 6）→ 单上垫、零内滚、右内衬列空白', () => {
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    expect(view.measure(20)).toBe(7); // 自然高 = 内容 5 + 垫 2
    const grid = new CellGrid(10, 6);
    view.render(grid, { row: 0, col: 0, width: 10, height: 6 }); // 实得 6——夹只吃垫
    expect(readRow(grid, 0, 10)).toBe(''); // 上垫在场（高差 1 单上垫——五件批分档）
    expect(readRow(grid, 1, 10)).toBe('› a');
    expect(readRow(grid, 5, 10)).toBe('  e'); // 末内容行贴底（下垫让路）
    for (let r = 0; r < 6; r++) expect(readRow(grid, r, 10)).not.toMatch(/[↑↓]/); // 不滚动不画指示
    expect(grid.getCell(1, 9)).toBeNull();
    expect(grid.getCell(5, 9)).toBeNull();
  });

  it('无显式帽同律：宽 ≤ 3 无内衬列不画；右内衬列被可见字符占用时该行不画（内容胜出）', () => {
    const overflowText = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl';
    const w3 = viewOf(overflowText, { maxVisibleLines: Infinity, layoutWidth: 40 }).view;
    const g3 = new CellGrid(6, 2);
    w3.render(g3, { row: 0, col: 0, width: 3, height: 2 });
    expect(readRow(g3, 0, 6)).toBe('› k');
    expect(readRow(g3, 1, 6)).toBe('  l');
    // R69 首轮冷读 F1（无显式帽同律）：首内容行为空行——末格空才是宽门的真承重位
    const blank = viewOf('a\nb\nc\n\ne\nf', { maxVisibleLines: Infinity, layoutWidth: 40 }).view;
    const gb = new CellGrid(6, 3);
    blank.render(gb, { row: 0, col: 0, width: 3, height: 3 });
    expect(readRow(gb, 0, 6)).toBe('›');
    expect(gb.getCell(0, 2)).toBeNull(); // 上方隐藏 3 行亦不写 ↑——无内衬列

    const { view, model } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveUp(); // 顶对齐：底行有 ↓
    const grid = new CellGrid(10, 2);
    grid.setCell(1, 9, 'X'); // 哨兵：右内衬列被可见字符占用
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    expect(grid.getCell(1, 9)?.grapheme).toBe('X'); // 指示不覆盖可见内容
    expect(readRow(grid, 0, 10)).toBe('› a');
  });

  it('visibleRows：上次渲染的内容视口高（翻页步幅供数）——未渲染 0、含垫 / 回搜行扣除', () => {
    const { view, model } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    expect(view.visibleRows()).toBe(0); // 未渲染过
    const full = new CellGrid(10, 7);
    view.render(full, { row: 0, col: 0, width: 10, height: 7 }); // 自然高 7：内容 5 + 垫 2
    expect(view.visibleRows()).toBe(5);
    const clamped = new CellGrid(10, 3);
    view.render(clamped, { row: 0, col: 0, width: 10, height: 3 }); // 夹态：内容区 3 行
    expect(view.visibleRows()).toBe(3);
    model.beginHistorySearch(); // 回搜行在场（正文上方 +1 行状态行）——内容区相应再收
    const search = new CellGrid(10, 4);
    view.render(search, { row: 0, col: 0, width: 10, height: 4 });
    expect(view.visibleRows()).toBe(3); // 4 − 回搜行 1 − 垫 0
  });

  it('visibleRows 防御早退复位（R69 首轮冷读 S6(b)——突变 M16 存活位）：渲染过非零视口高后再入零内容区（高 0 / 宽 ≤ 2）即复位 0——翻页步幅不留陈值', () => {
    const { view } = viewOf('a\nb\nc\nd\ne', { maxVisibleLines: Infinity });
    const full = new CellGrid(10, 7);
    view.render(full, { row: 0, col: 0, width: 10, height: 7 }); // 自然高 7：内容 5 + 垫 2
    expect(view.visibleRows()).toBe(5);
    const zeroH = new CellGrid(10, 7);
    view.render(zeroH, { row: 0, col: 0, width: 10, height: 0 }); // 高 0——无内容区（防御早退）
    expect(view.visibleRows()).toBe(0); // 删 render 早退位的 `lastVisibleRows = 0` 复位即红（陈值 5）
    view.render(full, { row: 0, col: 0, width: 10, height: 7 });
    expect(view.visibleRows()).toBe(5);
    const narrow = new CellGrid(2, 7);
    view.render(narrow, { row: 0, col: 0, width: 2, height: 7 }); // 宽 2——内容区 0 列（w ≤ 2 防御位）
    expect(view.visibleRows()).toBe(0);
  });

  it('极窄宽：width 3 无右内衬列不写（单列正文不被覆盖）；width 4 恰有右内衬列写 ↑', () => {
    const overflowText = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl';
    const w3 = cappedView(overflowText, 2);
    const g3 = new CellGrid(6, 2);
    w3.view.render(g3, { row: 0, col: 0, width: 3, height: 2 });
    expect(readRow(g3, 0, 6)).toBe('› k');
    expect(readRow(g3, 1, 6)).toBe('  l');

    const w4 = cappedView(overflowText, 2);
    const g4 = new CellGrid(6, 2);
    w4.view.render(g4, { row: 0, col: 0, width: 4, height: 2 });
    expect(readRow(g4, 0, 4)).toBe('› k↑'); // col 3 = 右内衬列——不覆盖正文列 col 2
    expect(g4.getCell(0, 3)?.style.dim).toBe(true);
  });

  it('无溢出不画：内容恰等于视口高时右内衬列空白', () => {
    const { view } = cappedView('a\nb', 2);
    const grid = new CellGrid(10, 2);
    view.render(grid, { row: 0, col: 0, width: 10, height: 2 });
    expect(grid.getCell(0, 9)).toBeNull();
    expect(grid.getCell(1, 9)).toBeNull();
  });
});

describe('EditorView 光标声明', () => {
  it('聚焦声明本帧光标（前缀 2 + 显示列）', () => {
    const { view } = viewOf('ab');
    view.setFocused(true);
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 6, height: 1 });
    expect(grid.cursor).toEqual({ row: 0, col: 4, visible: true }); // › 前缀 2 + 2 字符
  });

  it('非聚焦不声明', () => {
    const { view } = viewOf('ab');
    view.setFocused(false);
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 6, height: 1 });
    expect(grid.cursor).toBeNull();
  });

  it('CJK 光标落宽字素后（显示列算术）', () => {
    const { view, model } = viewOf('ab中');
    model.moveHome();
    model.moveRight();
    model.moveRight();
    model.moveRight(); // col 3 = '中' 之后（显示列 4）
    view.setFocused(true);
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(grid.cursor).toEqual({ row: 0, col: 6, visible: true }); // 前缀 2 + 显示列 4
  });

  it('词折段上的光标声明：可见尾落本段、次词首落次行；悬挂空白内钳 region 末格不越界', () => {
    // 'ab' + 六空格 + 'cd' @4：段 [0,8)（可见宽 2，六空格悬挂）/ [8,10) 'cd'；region 7 列
    const { view, model } = viewOf('ab      cd', { layoutWidth: 4 });
    view.setFocused(true);
    const grid = new CellGrid(16, 3);
    model.moveHome();
    model.moveRight();
    model.moveRight(); // col 2：'ab' 可见尾 → 行 0 列 2+2
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 }); // 恰决议高 2——零垫
    expect(grid.cursor).toEqual({ row: 0, col: 4, visible: true });
    model.moveEnd(); // col 10：次段 'cd' 尾 → 行 1 列 2+2
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 });
    expect(grid.cursor).toEqual({ row: 1, col: 4, visible: true });
    model.moveHome();
    for (let i = 0; i < 5; i++) model.moveRight(); // col 5：悬挂空格内——显示列 5 越内容宽
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 });
    // 前缀 2 + 显示列 5 = 7 恰在 region 右界外 → 钳到末格 6（修前：越界声明 col 7）
    expect(grid.cursor).toEqual({ row: 0, col: 6, visible: true });
  });
});

describe('EditorView IME 预编辑', () => {
  it('组字段下划线呈现于光标处、不并入正文', () => {
    const { view, model } = viewOf('ab');
    model.moveHome(); // 光标归首
    model.setPreedit('中');
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    const preeditCell = grid.getCell(0, 2); // '中' 占 col 2-3（双宽一格铺续格）
    expect(preeditCell?.grapheme).toBe('中');
    expect(preeditCell?.style.underline).toBe(true);
    expect(grid.getCell(0, 4)?.grapheme).toBe('a'); // 正文后移未删
    expect(grid.getCell(0, 5)?.grapheme).toBe('b');
    expect(model.getText()).toBe('ab'); // 正文不含组字段
  });

  it('组字期光标声明含预编辑宽', () => {
    const { view, model } = viewOf('');
    model.setPreedit('中');
    view.setFocused(true);
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(grid.cursor).toEqual({ row: 0, col: 4, visible: true }); // 前缀 2 + 2 显示列
  });

  it('组字三段路含粘贴 tab：tab 8 列停靠行 aware——与正文路 / 模型账三面同律（R121 翻档；修前红：展开两空格）', () => {
    // 2026-12-03 R121：`› ` 前缀起列 2——tab@3 推到停靠位 8（tabStopAdvance(3) = 5）；
    // 正文路 drawContent 直走 writeText 行 aware 展开；组字三段路 writeTextClamped
    // 同经 tabStopAdvance 入账；模型账（segmentDisplayWidth 承前缀起列）同基——
    // 三面合一：渲染行 / 光标声明列 / 无组字正文路逐列一致（修前展开两空格 '› a  bcx'）
    const { view, model } = viewOf('a\tbc');
    model.setPreedit('x');
    view.setFocused(true);
    const grid = new CellGrid(16, 5);
    view.render(grid, { row: 0, col: 0, width: 14, height: 1 });
    const tabCols = tabStopAdvance(2 + 1); // 前缀 2 + 'a' 1 = tab 所在显示列 3 → 推 5
    expect(readRow(grid, 0, 16)).toBe('› ' + 'a' + ' '.repeat(tabCols) + 'bc' + 'x');
    // 模型账：前缀 2 + a(1) + tab(5) + bc(2) + 预编辑 1——恰缀组字段尾
    expect(grid.cursor).toEqual({ row: 0, col: 2 + 1 + tabCols + 2 + 1, visible: true });
    // 正文路（无组字）同渲染列位——三面对拍
    const plain = viewOf('a\tbc');
    plain.view.setFocused(false);
    const grid2 = new CellGrid(16, 5);
    plain.view.render(grid2, { row: 0, col: 0, width: 14, height: 1 });
    expect(readRow(grid2, 0, 16)).toBe('› ' + 'a' + ' '.repeat(tabCols) + 'bc');
  });
});

describe('EditorView IME 预编辑折点归属（与 findVisualLineAt 同律）', () => {
  it('折点光标组字：预编辑恰呈现一行（归后段视觉行——前段不双呈现）', () => {
    // 'abcd中' 布局宽 5：'中'(2 列) 在段 0 放不下整字下移——段 0 'abcd'(宽 4
    // 留白 1 列) + 段 1 '中'。光标 col 4 = 折点：定位律 findVisualLineAt 对
    // 非行末段末位不收编（col 恒归后段视觉行）——组字分支须同律单源。
    // 修前 `<=` 边界两段同命中：段 0 呈现 'abcd'+preedit（前段留白恰容
    // 'x'——可见）+ 段 1 呈现 preedit+'中'，预编辑双呈现两行
    const { view, model } = viewOf('abcd中', { layoutWidth: 5 });
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveRight(); // 光标 col 4（折点）
    model.setPreedit('x');
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 7, height: 2 }); // 恰决议高 2——零垫（高度 ≥ 决议高 +1 才有上垫）
    // 内容区（两视觉行 × 5 列，前缀 2 起）扫下划线字形——恰一处（后段行首），
    // 修前 [{row:0,col:5},{row:1,col:2}] 双现
    const hits: Array<{ row: number; col: number }> = [];
    for (let r = 0; r <= 1; r++) {
      for (let c = 2; c <= 6; c++) {
        if (grid.getCell(r, c)?.style.underline) hits.push({ row: r, col: c });
      }
    }
    expect(hits).toEqual([{ row: 1, col: 2 }]);
    // 前段行 = 纯文本呈现（无组字混入）——修前 'abcdx'
    expect(readRow(grid, 0, 10)).toBe('› abcd');
    expect(readRow(grid, 1, 10)).toBe('  x中');
  });
});

describe('EditorView IME 预编辑宽度钳制', () => {
  // 网格恒比 region 宽 2 列——region 右界（无右边框列后右界即 region 边）与
  // 界外残迹（网格内）分别可读回
  it('光标近满行尾组字：组字段不越 region 右界（右界整字截断）', () => {
    // 内容区宽 8、正文恰满段 8 字符、光标归段尾——组字 '中'（宽 2）合成宽超界；
    // R-1 右缘 1 列 → region 11（内容宽 11−3 = 8），网格恒比 region 宽 2 列
    const { view, model } = viewOf('abcdefgh');
    model.setPreedit('中');
    const grid = new CellGrid(13, 5);
    view.render(grid, { row: 0, col: 0, width: 11, height: 1 });
    // region 右界外（col 11-12）无组字残迹（续格/越界写均不得落）
    expect(grid.getCell(0, 11)).toBeNull();
    expect(grid.getCell(0, 12)).toBeNull();
    expect(readRow(grid, 0, 13)).toBe('› abcdefgh'); // 组字段放不下整字——整字截断
  });

  it('光标段中组字：prefix 完整 + 预编辑按剩余宽整字截断 + suffix 让位', () => {
    const { view, model } = viewOf('abcdefgh');
    model.moveHome();
    for (let i = 0; i < 4; i++) model.moveRight(); // 光标 col 4（段中）
    model.setPreedit('中中中'); // 宽 6——prefix 后剩余 4 列恰容 '中中'，第三字整字截断；R-1 右缘 → region 11（内容宽 8 同旧几何）
    const grid = new CellGrid(13, 5);
    view.render(grid, { row: 0, col: 0, width: 11, height: 1 });
    expect(readRow(grid, 0, 13)).toBe('› abcd中中e'); // 第三组字整字截断；suffix 'e' 随宽让位入场（region 11 末格）
    expect(grid.getCell(0, 6)?.style.underline).toBe(true); // 呈现的组字段仍是下划线样式
    expect(grid.getCell(0, 8)?.style.underline).toBe(true);
  });

  it('组字期光标声明钳 region 右界（预编辑宽计入后不越界）', () => {
    // 满段尾 + 组字宽 6：未钳制光标列 = 2 + 8 + 6 = 16——越网格右界（12 列）
    const { view, model } = viewOf('abcdefgh');
    model.setPreedit('中中中');
    view.setFocused(true);
    const grid = new CellGrid(12, 5);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(grid.cursor).toEqual({ row: 0, col: 9, visible: true }); // 钳到 region 末格
  });
});

describe('EditorView 焦点提示符随换装（V-0 注③——框退役后焦点载体）', () => {
  it('setTheme 换装后两态 › 恒 bold/dim 不随主题色漂（R-6 翻档——主题无关位）', () => {
    const light = resolveTheme(builtinPalette('light'), DEFAULT_THEME.depth);
    const { view } = viewOf('ab');
    view.setTheme(light);
    view.setFocused(true);
    const focused = new CellGrid(10, 5);
    view.render(focused, { row: 0, col: 0, width: 10, height: 1 });
    expect(focused.getCell(0, 0)?.style.bold).toBe(true); // 修前红位：fg = light.accent
    expect(focused.getCell(0, 0)?.style.fg).toBeUndefined();
    view.setFocused(false);
    const plain = new CellGrid(10, 5);
    view.render(plain, { row: 0, col: 0, width: 10, height: 1 });
    expect(plain.getCell(0, 0)?.style.dim).toBe(true); // 修前红位：fg = light.secondary
    expect(plain.getCell(0, 0)?.style.fg).toBeUndefined();
  });
});

describe('EditorView 回搜行（挖掘 31 轮 [3]——搜索态顶行 +1）', () => {
  it('量高 +1 / 收场复位：搜索态空稿 4（1+2+1）、cancel 回 3（Phase 0 P0-G 空框收 3）', () => {
    const { view, model } = viewOf('');
    expect(view.measure(20)).toBe(3); // 非搜索态基线（空稿 1 + 垫 2）
    model.beginHistorySearch();
    expect(view.measure(20)).toBe(4); // +搜索行（1 + 回搜 1 + 垫 2）
    model.cancelHistorySearch();
    expect(view.measure(20)).toBe(3); // 收场复位
  });

  it('顶行字面：「回搜：」前缀 + query 正文色 + R56 match 键位提示 + 正文预览整体下移一行', () => {
    const { view, model } = viewOf('');
    view.setFocused(true);
    model.addToHistory('beta');
    model.beginHistorySearch();
    model.updateSearchQuery('be');
    const grid = new CellGrid(34, 4);
    view.render(grid, { row: 0, col: 0, width: 34, height: 4 }); // 回搜 1 + 上垫 1 + 内容 1 + 下垫 1
    expect(readRow(grid, 0, 34)).toBe('回搜：be  enter 采编 · esc 取消'); // 顶行搜索行（R56 ② match 态缀键位提示）
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true); // 前缀 dim
    expect(grid.getCell(0, 6)?.style?.dim).toBeUndefined(); // query 正文色（列 6 起——「回搜：」全角三字宽 6）
    expect(readRow(grid, 1, 34)).toBe(''); // 上垫行（搜索行与正文之间）
    expect(readRow(grid, 2, 34)).toBe('› beta'); // 正文预览下移（搜索行 + 上垫共 2 行偏移）
  });

  it('none 态缀：query 后「（未找到）」dim 缀；idle/match 态缺席', () => {
    const { view, model } = viewOf('');
    model.beginHistorySearch();
    model.updateSearchQuery('zz'); // 无命中
    const grid = new CellGrid(22, 4);
    view.render(grid, { row: 0, col: 0, width: 22, height: 4 });
    // 「回搜：」6 + 'zz' 2 + 「（未找到）」10 = 18 列（全角宽算术）
    expect(readRow(grid, 0, 22)).toBe('回搜：zz（未找到）');
    expect(grid.getCell(0, 8)?.style?.dim).toBe(true); // 缀同 dim（列 8 起）
  });

  it('非搜索态零扰动：常态渲染不出现搜索行（显式对照锁）', () => {
    const { view } = viewOf('ab');
    const grid = new CellGrid(10, 5);
    view.render(grid, { row: 0, col: 0, width: 10, height: 1 }); // 恰决议高 1——零垫（正文落首行）
    expect(readRow(grid, 0, 10)).toBe('› ab'); // 正文仍在首行
    expect(readRow(grid, 1, 10)).not.toContain('回搜'); // 无搜索行字面
  });

  it('R56 ① 命中高亮：match 态正文全部出现位 inverse + bold（大小写不敏感、非命中段保持普通样式、采编后清空）', () => {
    const { view, model } = viewOf('');
    view.setFocused(true);
    model.addToHistory('abCD ab');
    model.beginHistorySearch();
    model.updateSearchQuery('ab');
    const grid = new CellGrid(36, 8);
    view.render(grid, { row: 0, col: 0, width: 36, height: 6 });
    // 正文在第 2 行（行 0 回搜行 + 行 1 上垫），内容自 col 2 起：'abCD ab'
    expect(readRow(grid, 2, 36)).toBe('› abCD ab');
    // 第一处命中 'ab'（col 2..3）：inverse + bold（修前红：均为 undefined）
    expect(grid.getCell(2, 2)?.style.inverse).toBe(true);
    expect(grid.getCell(2, 2)?.style.bold).toBe(true);
    expect(grid.getCell(2, 3)?.style.inverse).toBe(true);
    // 非命中 'CD '（col 4..6）：不反显
    expect(grid.getCell(2, 4)?.style.inverse).toBeUndefined();
    expect(grid.getCell(2, 4)?.style.bold).toBeUndefined();
    // 第二处命中 'ab'（col 7..8）：inverse + bold
    expect(grid.getCell(2, 7)?.style.inverse).toBe(true);
    expect(grid.getCell(2, 7)?.style.bold).toBe(true);
    // 采编后清空高亮
    model.acceptHistorySearch();
    const after = new CellGrid(36, 8);
    view.render(after, { row: 0, col: 0, width: 36, height: 5 });
    expect(after.getCell(1, 2)?.style.inverse).toBeUndefined();
  });

  it('R56 ② match 态搜索行尾缀中文键位提示（keyText 单源、超宽右界截断缀先出；none/idle 态不显）', () => {
    const model = new EditorModel();
    const view = new EditorView(model, { keyText: (id) => (id === 'editor.submit' ? 'ctrl+enter' : '') });
    view.setFocused(true);
    model.addToHistory('alpha');
    model.beginHistorySearch();
    model.updateSearchQuery('al');
    const grid = new CellGrid(50, 8);
    view.render(grid, { row: 0, col: 0, width: 50, height: 6 });
    expect(readRow(grid, 0, 50)).toBe('回搜：al  ctrl+enter 采编 · esc 取消'); // 修前红：'回搜：al'
    expect(grid.getCell(0, 10)?.style.dim).toBe(true); // 提示缀 dim
    // 窄宽截断：前缀与 query 优先，提示缀先被右界截断
    const narrow = new CellGrid(10, 8);
    view.render(narrow, { row: 0, col: 0, width: 10, height: 6 });
    expect(readRow(narrow, 0, 10)).toBe('回搜：al');
  });

  it('乙 N4（07 篇 L253 落码注⑥勘正）：注入 keyText 返回空串（editor.submit: []）→ 省键名段只出「esc 取消」、不回退「enter 采编」（修前红）', () => {
    const model = new EditorModel();
    const view = new EditorView(model, { keyText: () => '' });
    view.setFocused(true);
    model.addToHistory('alpha');
    model.beginHistorySearch();
    model.updateSearchQuery('al');
    const grid = new CellGrid(50, 8);
    view.render(grid, { row: 0, col: 0, width: 50, height: 6 });
    const row0 = readRow(grid, 0, 50);
    expect(row0).toBe('回搜：al  esc 取消'); // 修前红：'回搜：al  enter 采编 · esc 取消'
    expect(row0).not.toContain('enter 采编');
    expect(row0).not.toContain('采编');
  });
});

describe('EditorView 提及着色（R63——只对插件/技能类提及着 accent，文件提及不着，宽字素邻接不漂移）', () => {
  it('插件/技能类提及着 accent，文件提及保持正文样式（修前红：无样式区间全同 contentStyle）', () => {
    const theme = resolveTheme(builtinPalette('dark'), 'truecolor');
    const { view } = viewOf('use @plug and @src/a.ts and $review');
    view.setTheme(theme);
    view.setMentionTokens(new Set(['@plug', '$review']));
    const grid = new CellGrid(50, 3);
    view.render(grid, { row: 0, col: 0, width: 50, height: 1 }); // 恰决议高 1——零垫（Phase 0 P0-G 空框收 3）;
    expect(readRow(grid, 0, 50)).toBe('› use @plug and @src/a.ts and $review');
    // col 2+4=6 起为 '@plug' → accent 着色
    expect(grid.getCell(0, 6)?.style?.fg).toBe(theme.accent);
    expect(grid.getCell(0, 10)?.style?.fg).toBe(theme.accent);
    // '@src/a.ts'（col 2+14=16）→ 文件提及不着 accent（fg undefined）
    expect(grid.getCell(0, 16)?.style?.fg).toBeUndefined();
    expect(grid.getCell(0, 20)?.style?.fg).toBeUndefined();
    // '$review'（col 2+28=30）→ 技能提及着 accent
    expect(grid.getCell(0, 30)?.style?.fg).toBe(theme.accent);
    // 提及后正文回默认样式
    expect(grid.getCell(0, 3)?.style?.fg).toBeUndefined();
  });

  it('CJK 与 emoji 宽字素邻接：样式区间按显示列落格、整素不劈半', () => {
    const theme = resolveTheme(builtinPalette('dark'), 'truecolor');
    const { view } = viewOf('看🎉@插件 结束');
    view.setTheme(theme);
    view.setMentionTokens(new Set(['@插件']));
    const grid = new CellGrid(30, 3);
    view.render(grid, { row: 0, col: 0, width: 30, height: 1 }); // 恰决议高 1——零垫（Phase 0 P0-G 空框收 3）;
    expect(readRow(grid, 0, 30)).toBe('› 看🎉@插件 结束');
    // 显示列：›(0) ' '(1) 看(2-3) 🎉(4-5) @(6) 插(7-8) 件(9-10)
    expect(grid.getCell(0, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(0, 4)?.grapheme).toBe('🎉');
    expect(grid.getCell(0, 4)?.style?.fg).toBeUndefined();
    expect(grid.getCell(0, 6)?.grapheme).toBe('@');
    expect(grid.getCell(0, 6)?.style?.fg).toBe(theme.accent);
    expect(grid.getCell(0, 7)?.grapheme).toBe('插');
    expect(grid.getCell(0, 7)?.style?.fg).toBe(theme.accent);
    expect(grid.getCell(0, 9)?.grapheme).toBe('件');
    expect(grid.getCell(0, 9)?.style?.fg).toBe(theme.accent);
  });

  it("sensitive 掩码态零扰动：掩码 '*' 不着 accent（点符回显不泄露提及位）", () => {
    const theme = resolveTheme(builtinPalette('dark'), 'truecolor');
    const { view } = viewOf('@plug x');
    view.setTheme(theme);
    view.setMentionTokens(new Set(['@plug']));
    view.setSensitive(true);
    const grid = new CellGrid(20, 3);
    view.render(grid, { row: 0, col: 0, width: 20, height: 1 }); // 恰决议高 1——零垫（Phase 0 P0-G 空框收 3）;
    expect(readRow(grid, 0, 20)).toBe('› *******'); // 掩码态整稿点符（空白亦掩码——既有 sensitive 律）
    expect(grid.getCell(0, 2)?.style?.fg).toBeUndefined(); // 掩码段不着 accent
  });

  it('甲 M7（R63 × R121）：含 TAB 行内提及着色按 8 列停靠位推进 cursorCol，不列漂移', () => {
    const theme = resolveTheme(builtinPalette('dark'), 'truecolor');
    // 前缀 `› ` 占列 0..1，`a` 在列 2，`\t` 自列 3 推进至列 8（+5 格），`$review` 落列 8..14
    const { view } = viewOf('a\t$review');
    view.setTheme(theme);
    view.setMentionTokens(new Set(['$review']));
    const grid = new CellGrid(30, 3);
    view.render(grid, { row: 0, col: 0, width: 30, height: 1 }); // 恰决议高 1——零垫（Phase 0 P0-G 空框收 3）;
    expect(grid.getCell(0, 2)?.grapheme).toBe('a');
    expect(grid.getCell(0, 8)?.grapheme).toBe('$'); // 修前红：stringWidth('a\t') 偏小导致覆盖在 tab 展开区内
    expect(grid.getCell(0, 8)?.style?.fg).toBe(theme.accent);
    expect(grid.getCell(0, 14)?.grapheme).toBe('w');
    expect(grid.getCell(0, 14)?.style?.fg).toBe(theme.accent);
  });
});

describe('EditorView.setDialogBackdrop（B8——设计稿 §5.2 R-c ③ 独立态五分支）', () => {
  it('focused=true && dialogBackdrop=true：› 与 ! 走 dim、空稿占位符与 disabledText 隐藏、零光标声明、底色带与正文保原', () => {
    const theme = resolveTheme(builtinPalette('dark'), 'truecolor', { r: 24, g: 24, b: 24 });
    // ① 有正文 + 探测底色带：› dim、无光标声明、底色带与正文保原（无 dim）
    const { view } = viewOf('hello');
    view.setTheme(theme);
    view.setFocused(true);
    view.setDialogBackdrop(true);
    const grid = new CellGrid(30, 5);
    view.render(grid, { row: 0, col: 0, width: 30, height: 5 });
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid.getCell(1, 0)?.style?.dim).toBe(true);
    expect(grid.getCell(1, 0)?.style?.bold).toBeUndefined();
    expect(grid.getCell(1, 0)?.style?.bg).toBe(theme.userMessageBg);
    // 底色带与正文保持聚焦原样（不叠 R70 整块 dim）
    expect(grid.getCell(0, 0)?.style?.bg).toBe(theme.userMessageBg);
    expect(grid.getCell(0, 0)?.style?.dim).toBeUndefined();
    expect(grid.getCell(1, 2)?.grapheme).toBe('h');
    expect(grid.getCell(1, 2)?.style?.bg).toBe(theme.userMessageBg);
    expect(grid.getCell(1, 2)?.style?.dim).toBeUndefined();
    // 跳过 drawCursor() 光标声明
    expect(grid.cursor).toBeNull();

    // ② 复原 dialogBackdrop=false：› 恢复 bold、光标声明恢复
    view.setDialogBackdrop(false);
    const restored = new CellGrid(30, 5);
    view.render(restored, { row: 0, col: 0, width: 30, height: 5 });
    expect(restored.getCell(1, 0)?.style?.bold).toBe(true);
    expect(restored.getCell(1, 0)?.style?.dim).toBeUndefined();
    expect(restored.cursor).not.toBeNull();

    // ③ shell 直达态 `!`：focused=true && dialogBackdrop=true 时 `!` 走 dim 提示符样式且零光标
    const shell = viewOf('ls');
    shell.view.setTheme(theme);
    shell.view.setFocused(true);
    shell.view.setShellMode(true);
    shell.view.setDialogBackdrop(true);
    const shellGrid = new CellGrid(30, 5);
    shell.view.render(shellGrid, { row: 0, col: 0, width: 30, height: 5 });
    expect(shellGrid.getCell(1, 0)?.grapheme).toBe('!');
    expect(shellGrid.getCell(1, 0)?.style?.dim).toBe(true);
    expect(shellGrid.getCell(1, 2)?.style?.dim).toBeUndefined();
    expect(shellGrid.cursor).toBeNull();

    // ④ 空稿占位符与 disabledText 均隐藏
    const empty = viewOf('');
    empty.view.setTheme(theme);
    empty.view.setFocused(true);
    empty.view.setDialogBackdrop(true);
    const emptyGrid = new CellGrid(30, 5);
    empty.view.render(emptyGrid, { row: 0, col: 0, width: 30, height: 5 });
    expect(readRow(emptyGrid, 1, 30)).toBe('›');
    expect(emptyGrid.cursor).toBeNull();

    empty.view.setDisabled(true, '此子代理由父会话控制，直接输入已禁用');
    const disabledGrid = new CellGrid(40, 5);
    empty.view.render(disabledGrid, { row: 0, col: 0, width: 40, height: 5 });
    expect(readRow(disabledGrid, 1, 40)).toBe('›');
    expect(disabledGrid.cursor).toBeNull();
  });
});
