/**
 * 工具实时进度面板单测（07 §4.1 呈现面件 5）：首 update 建行（begin 只建档）/
 * 宽容解码三形（string 直显 / AgentToolResult 倒扫末条非空行 / 缺席退化 …）/
 * end 摘行 / clear 清板 / 帽 4 行 + 溢出行、renderCall 消费（2026-09-17 TUI
 * 余量收官批③——行集整体替换面板行 / 回落恒在 / 零 update 不触发 / 多行
 * 行集按视觉行计入帽 4 行）+ edit 在飞预览行（39 池 P4——fs apply 开始一次
 * update 携一行摘要，宿主行直显 / end 摘行）。
 *
 * 2026-12-02 R22（07 篇 L280 批注——在飞可见性之一）：宿主行由「末 1 行」改
 * **末 3 行各占一视觉行**（行形与 R28 折叠预览同轴：`  └ ` 首行 + 4 空格
 * 续行 dim，计入帽 4）；解码面改 decodeUpdateLines（行序列——string 形按
 * 换行拆行，不再折叠空格）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { registerToolRenderer } from '../../renderers.js';
import { decodeUpdateLines, ToolProgressPanel } from './tool-progress-panel.js';

const WIDTH = 60;

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width = WIDTH): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 渲染到面板量高网格 */
function renderPanel(panel: ToolProgressPanel, width = WIDTH): CellGrid {
  const grid = new CellGrid(width, panel.measure(width));
  panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

describe('decodeUpdateLines 宽容解码（R22 行序列形）', () => {
  it('string 形按换行拆行（修前红：旧 decodeUpdateText 折叠空格「第一行 第二行」单行）', () => {
    expect(decodeUpdateLines('扫描中 42%')).toEqual(['扫描中 42%']);
    expect(decodeUpdateLines('第一行\n第二行')).toEqual(['第一行', '第二行']);
  });

  it('AgentToolResult 形：content 块数组取文本块行序列（块间行序拼接、空行剔除）', () => {
    const result = {
      content: [
        { type: 'text', text: '头部\n\n命中 3 处\n\n' },
        { type: 'image', data: 'x' },
      ],
    };
    expect(decodeUpdateLines(result)).toEqual(['头部', '命中 3 处']);
  });

  it('其余形态视为文本缺席（null）——数字/布尔/无文本块对象/全空白', () => {
    expect(decodeUpdateLines(42)).toBeNull();
    expect(decodeUpdateLines(true)).toBeNull();
    expect(decodeUpdateLines(null)).toBeNull();
    expect(decodeUpdateLines({ content: [{ type: 'image', data: 'x' }] })).toBeNull();
    expect(decodeUpdateLines({ content: [{ type: 'text', text: '  \n \n' }] })).toBeNull(); // 全空白行
  });

  /* ---- S2 宽度账族（2026-09-21 第六役修复组 2）：构造位消毒单源收口 ---- */

  it('string 形构造位消毒：CR 剥除 + ESC 序列整段剥除（逐行）', () => {
    expect(decodeUpdateLines('AB\r\nCD')).toEqual(['AB', 'CD']); // CR 剥除（修前 'AB\r CD'）
    expect(decodeUpdateLines('扫\u001b[31m42%')).toEqual(['扫42%']); // 修前 ESC 序列原样存活
    expect(decodeUpdateLines('\u001b[0m')).toBeNull(); // 纯 ESC 序列 = 呈现文本缺席
  });

  it('AgentToolResult 形逐行同律消毒（ESC 序列剥除）', () => {
    expect(decodeUpdateLines({ content: [{ type: 'text', text: 'x\u001b[31m 完成' }] })).toEqual(['x 完成']);
  });
});

describe('ToolProgressPanel 行生命周期', () => {
  it('begin 只建档不建行（首个 update 才建行）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    expect(panel.measure(WIDTH)).toBe(0);
    panel.applyUpdate('t1', '扫描中');
    expect(panel.measure(WIDTH)).toBe(2);
    expect(readRow(renderPanel(panel), 0)).toBe('0  • 搜索文本');
    expect(readRow(renderPanel(panel), 1)).toBe('    └ 扫描中');
  });

  it('行首行号列（挂账 c 兑现——Codex tools 行号列）：工具序 0 基 dim 右对齐槽、内容列右移 1 空格；预览续行空槽对齐', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', '扫描中');
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • 搜索文本');
    expect(grid.getCell(0, 0)?.style?.dim).toBe(true); // 序槽 dim（弱存在感——diff 行号槽同律）
    expect(grid.getCell(0, 2)?.style?.dim).toBeUndefined(); // 头行内容列默认前景
    // 预览行：空槽对齐 + `  └ ` 槽前缀 dim + 整行 dim（R28 折叠预览同轴）
    expect(readRow(grid, 1)).toBe('    └ 扫描中');
    expect(grid.getCell(1, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(1, 2)?.style?.dim).toBe(true); // '  └ ' 的首格
    expect(grid.getCell(1, 6)?.style?.dim).toBe(true); // 文本格
  });

  it('行号列多工具递增 + 溢出行无号空槽（单行预览形 2 视觉行/工具）', () => {
    const panel = new ToolProgressPanel();
    for (const name of ['a', 'b', 'c']) {
      panel.begin(`t-${name}`, name);
      panel.applyUpdate(`t-${name}`, `${name} 跑着`);
    }
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • a');
    expect(readRow(grid, 1)).toBe('    └ a 跑着');
    expect(readRow(grid, 2)).toBe('1  • b');
    expect(readRow(grid, 3)).toBe('    └ b 跑着');
    expect(readRow(grid, 4)).toBe('  + 2 更多'); // c 的头行 + 预览行帽外（溢出按视觉行计——既有语义）
  });

  it('R22 末 3 行各占一视觉行：`  └ ` 首行 + 4 空格续行 dim（修前红：旧形单行「 • 名 · 末行」）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', { content: [{ type: 'text', text: 'l1\nl2\nl3\nl4\nl5\n' }] });
    expect(panel.measure(WIDTH)).toBe(4); // 头行 + 尾 3 行 = 恰满帽 4
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • 搜索文本');
    expect(readRow(grid, 1)).toBe('    └ l3'); // 末 3 行 = l3/l4/l5（l1/l2 溢尾窗不入预览）
    expect(readRow(grid, 2)).toBe('      l4');
    expect(readRow(grid, 3)).toBe('      l5');
    expect(readRow(grid, 3)).not.toContain('l1'); // 修前红锚：旧形 ' • 搜索文本 · l5'
    // 续行 dim + 头行默认前景
    expect(grid.getCell(2, 6)?.style?.dim).toBe(true);
    expect(grid.getCell(3, 6)?.style?.dim).toBe(true);
    expect(grid.getCell(0, 2)?.style?.dim).toBeUndefined();
  });

  it('尾行不足 3：1 行 → 头行 + `  └ `；2 行 → 头行 + `  └ ` + 4 空格续行（空行剔除不占位）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', { content: [{ type: 'text', text: '\n\nonly\n\n' }] });
    expect(panel.measure(WIDTH)).toBe(2);
    expect(readRow(renderPanel(panel), 1)).toBe('    └ only');
    panel.applyUpdate('t1', { content: [{ type: 'text', text: 'a\n\nb\n' }] });
    expect(panel.measure(WIDTH)).toBe(3);
    const grid = renderPanel(panel);
    expect(readRow(grid, 1)).toBe('    └ a');
    expect(readRow(grid, 2)).toBe('      b');
  });

  it('后续 update 原位换行（尾行行集随最新快照）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', '第一段');
    panel.applyUpdate('t1', '第二段');
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • 搜索文本');
    expect(readRow(grid, 1)).toBe('    └ 第二段');
  });

  it('文本缺席退化形：头行 ` • 名 …`（无预览行）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'search');
    panel.applyUpdate('t1', { progress: 0.5 }); // 非解码形
    expect(panel.measure(WIDTH)).toBe(1);
    expect(readRow(renderPanel(panel), 0)).toBe('0  • search …');
  });

  it('end 即摘行；迟到 update 无档退 toolCallId 名（防御路径）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', '扫');
    panel.end('t1');
    expect(panel.measure(WIDTH)).toBe(0);
    panel.applyUpdate('t1', '迟到进度'); // 档已随 end 摘——名退 id
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • t1');
    expect(readRow(grid, 1)).toBe('    └ 迟到进度');
  });

  it('clear 清板（行与建档同清——瞬时面律）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', '扫');
    panel.clear();
    expect(panel.measure(WIDTH)).toBe(0);
    panel.applyUpdate('t1', '清板后'); // 无档退 id 名——建档确已清
    expect(readRow(renderPanel(panel), 0)).toBe('0  • t1');
  });

  it('多工具并行（建档序）；帽 4 行 + 溢出行（单行预览 2 视觉行/工具——溢出按视觉行计）', () => {
    const panel = new ToolProgressPanel();
    for (const name of ['a', 'b', 'c', 'd', 'e']) {
      panel.begin(`t-${name}`, name);
      panel.applyUpdate(`t-${name}`, `${name} 跑着`);
    }
    expect(panel.measure(WIDTH)).toBe(5); // 4 视觉行 + 溢出行
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • a');
    expect(readRow(grid, 3)).toBe('    └ b 跑着');
    expect(readRow(grid, 4)).toBe('  + 6 更多'); // c/d/e 三工具 × 2 视觉行帽外
  });

  it('宿主行窄宽省略形收口（界面美化役①——超宽 … 记号）：头行与预览行各自收口', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'grep');
    panel.applyUpdate('t1', 'x'.repeat(80));
    const width = 24;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    expect(readRow(grid, 0, width)).toBe('0  • 搜索文本');
    // 预览行：空槽 2 + '  └ ' 4 + 内容帽 18（x×17 + … = 24 列恰满）
    expect(readRow(grid, 1, width)).toBe('    └ ' + 'x'.repeat(17) + '…');
  });
});

/* ---------------- 2026-09-17 TUI 余量收官批③：renderCall 消费（07 §4.1 钉位注） ---------------- */

describe('renderCall 消费（插件面板行——回落恒在律）', () => {
  // 模块级注册表——逐笔 dispose 防跨用例串扰（afterEach 收口）
  const disposers: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('行集整体替换面板行（宿主头行 + 尾 3 行形让位）＋ renderCall 收在飞期快照', () => {
    const received: unknown[] = [];
    disposers.push(
      registerToolRenderer('plug_scan', {
        renderCall: (call) => {
          received.push(call);
          return [[{ text: '扫描 ', tone: 'success' }, { text: '42%' }]];
        },
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_scan', { depth: 3 });
    panel.applyUpdate('t1', '进度文本'); // 行集替换——update 文本不进呈现面
    expect(panel.measure(WIDTH)).toBe(1);
    expect(readRow(renderPanel(panel), 0)).toBe('0 扫描 42%'); // 非宿主头行 + `  └ 进度文本` 形
    // 在飞期快照 = start 面事实（toolCallId/toolName/arguments——无 update 载荷）
    expect(received).toEqual([{ toolCallId: 't1', toolName: 'plug_scan', arguments: { depth: 3 } }]);
  });

  it('tone 语义键直取着色（面板行同卡体律——text/缺省无前景）', () => {
    disposers.push(
      registerToolRenderer('plug_tone', {
        renderCall: () => [
          [
            { text: '红', tone: 'error' },
            { text: '灰', tone: 'secondary' },
          ],
        ],
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_tone', {});
    panel.applyUpdate('t1', 'x');
    const grid = renderPanel(panel);
    // 行号列让位：插件段 col 2 起笔（col 0 = 序槽 '0'）——红 col 2 / 灰 col 3
    expect(grid.getCell(0, 2)?.style.fg).toBe(DEFAULT_THEME.error);
    expect(grid.getCell(0, 4)?.style.fg).toBe(DEFAULT_THEME.secondary); // 红宽字占 col2-3、灰 col4
  });

  it('回落恒在律三形：抛错 / 空行集 / 未注册——恒宿主形（头行 + `  └ ` 尾行）', () => {
    disposers.push(
      registerToolRenderer('plug_throw', {
        renderCall: () => {
          throw new Error('插件炸了');
        },
      }),
    );
    disposers.push(registerToolRenderer('plug_empty', { renderCall: () => [] }));
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_throw');
    panel.applyUpdate('t1', '进度');
    panel.begin('t2', 'plug_empty');
    panel.applyUpdate('t2', '进度');
    panel.begin('t3', 'plug_miss');
    panel.applyUpdate('t3', '进度');
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • plug_throw');
    expect(readRow(grid, 1)).toBe('    └ 进度');
    expect(readRow(grid, 2)).toBe('1  • plug_empty');
    expect(readRow(grid, 3)).toBe('    └ 进度');
    expect(readRow(grid, 4)).toBe('  + 2 更多'); // t3 头行 + 预览行帽外（视觉行计）
  });

  it('回落恒在律段坏形两形：字符串当段 / 段缺 text——恒宿主形（修前穿透校验致渲染帧 TypeError 沿无守卫链杀进程——挖掘 34 轮）', () => {
    // JS 插件动态拼行集零宿主侧类型拦截——受理不拒面（jiti 运行时装载）
    disposers.push(
      registerToolRenderer('plug_segstr', {
        renderCall: () => [['文本当段']] as unknown as never,
      }),
    );
    disposers.push(
      registerToolRenderer('plug_missText', {
        renderCall: () => [[{ tone: 'error' }]] as unknown as never,
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_segstr', {});
    panel.applyUpdate('t1', '进度');
    panel.begin('t2', 'plug_missText', {});
    panel.applyUpdate('t2', '进度');
    const grid = renderPanel(panel); // 修前红：render 内 sanitizeLineText(undefined) 抛 TypeError
    expect(readRow(grid, 0)).toBe('0  • plug_segstr');
    expect(readRow(grid, 1)).toBe('    └ 进度');
    expect(readRow(grid, 2)).toBe('1  • plug_missText');
  });

  it('零 update 的静默工具：renderCall 不触发（有进无面板行——在飞可见性归件 3）', () => {
    let invoked = 0;
    disposers.push(
      registerToolRenderer('plug_quiet', {
        renderCall: () => {
          invoked++;
          return [[{ text: '不该出现' }]];
        },
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_quiet', {});
    expect(panel.measure(WIDTH)).toBe(0); // 建档不建行
    expect(invoked).toBe(0); // 消费缝 = 行建行/换行时——零 update 无缝无现调
  });

  it('原位换行重调（tool_execution_update 驱动既律——每 update 以当下快照现调）', () => {
    let invoked = 0;
    disposers.push(
      registerToolRenderer('plug_live', {
        renderCall: () => {
          invoked++;
          return [[{ text: `第 ${invoked} 帧` }]];
        },
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_live', {});
    panel.applyUpdate('t1', '一');
    expect(readRow(renderPanel(panel), 0)).toBe('0 第 1 帧');
    panel.applyUpdate('t1', '二'); // 原位换行——重现调替换行集
    expect(invoked).toBe(2);
    expect(readRow(renderPanel(panel), 0)).toBe('0 第 2 帧');
    expect(panel.measure(WIDTH)).toBe(1); // 行集替换非追加
  });

  it('多行行集按视觉行计入面板帽 4 行（+ 溢出行）——宿主缺席退化形（无文本）单视觉行对照', () => {
    disposers.push(
      registerToolRenderer('plug_multi', {
        renderCall: () => [[{ text: '甲行' }], [{ text: '乙行' }], [{ text: '丙行' }]],
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_multi', {});
    panel.applyUpdate('t1', 'x'); // 3 视觉行
    panel.begin('t2', 'b');
    panel.applyUpdate('t2', { progress: 0.5 }); // 宿主缺席退化形 1 视觉行——合计 4 恰满帽
    expect(panel.measure(WIDTH)).toBe(4);
    panel.begin('t3', 'c');
    panel.applyUpdate('t3', '溢出'); // 头行 + 预览行 2 视觉行——帽外
    expect(panel.measure(WIDTH)).toBe(5); // 4 + 溢出行
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0 甲行');
    expect(readRow(grid, 2)).toBe('  丙行');
    expect(readRow(grid, 3)).toBe('1  • b …');
    expect(readRow(grid, 4)).toBe('  + 2 更多');
  });

  it('迟到 update 无档退 id 名时查表仍按 id 名（防御路径同回落律）', () => {
    disposers.push(registerToolRenderer('t9', { renderCall: () => [[{ text: '命中' }]] }));
    const panel = new ToolProgressPanel();
    panel.applyUpdate('t9', '迟到'); // 无档——名退 id（与注册表撞名的防御路径）
    expect(readRow(renderPanel(panel), 0)).toBe('0 命中');
  });

  /* ---- S2 宽度账族（2026-09-21 第六役修复组 2）：插件行段文本构造位消毒 ---- */

  it('插件行段文本构造位消毒：LF 归空格——计宽 1/落格 0 的段间幽灵列封堵（tool-card pluginLineToStyled 同源族标准）', () => {
    disposers.push(
      registerToolRenderer('plug_ctrl', {
        renderCall: () => [[{ text: 'AB\nCD' }, { text: 'Z', tone: 'accent' }]],
      }),
    );
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_ctrl', {});
    panel.applyUpdate('t1', 'x');
    const grid = renderPanel(panel);
    // 族标准：LF → 空格位（修前红：LF 被 writeText 吞——C 落 col 2）
    expect(grid.getCell(0, 4)?.grapheme).toBe(' ');
    // 修前红：'ABCD Z'（LF 吞 + stringWidth 计入 LF 致 col 4 幽灵洞）；修后 'AB CDZ'
    expect(readRow(grid, 0)).toBe('0 AB CDZ');
  });

  it('插件行段 ESC 序列整段剥除（修前红：writeText 只跳控制字节——ESC 后可打印载荷 [31m 落屏伪残留）', () => {
    disposers.push(registerToolRenderer('plug_esc', { renderCall: () => [[{ text: 'A\u001b[31mB' }]] }));
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_esc', {});
    panel.applyUpdate('t1', 'x');
    expect(readRow(renderPanel(panel), 0)).toBe('0 AB'); // 修前 'A[31mB'
  });

  it('R120 face 建议位：无 renderCall 时面板头行消费 face.verb 与 targetArg 渲染动作化文案', () => {
    disposers.push(registerToolRenderer('plug_face', { face: { verb: '打开', targetArg: 'url' } }));
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_face', { url: 'https://example.com' });
    panel.applyUpdate('t1', '读取中');
    expect(readRow(renderPanel(panel), 0)).toBe('0  • 打开 https://example.com');
  });

  it('【乙 M5 修前红】R120 并发同工具 face.targetArg 按各自 toolCallId 取值，不错取首个调用参数', () => {
    disposers.push(registerToolRenderer('plug_face_concurrent', { face: { verb: '打开', targetArg: 'url' } }));
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'plug_face_concurrent', { url: 'https://a.example' });
    panel.begin('t2', 'plug_face_concurrent', { url: 'https://b.example' });
    panel.applyUpdate('t1', '读取 A');
    panel.applyUpdate('t2', '读取 B');
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • 打开 https://a.example');
    expect(readRow(grid, 2)).toBe('1  • 打开 https://b.example');
  });
});

/* ---------------- 窄窗宽度收口（panel 固定区族单源——ellipsize） ---------------- */

describe('ToolProgressPanel 溢出行窄窗收口', () => {
  it('溢出行窄窗 … 收口（修前硬截断无省略号）', () => {
    const panel = new ToolProgressPanel();
    for (const name of ['a', 'b', 'c', 'd', 'e']) {
      panel.begin(`t-${name}`, name);
      panel.applyUpdate(`t-${name}`, `${name} 跑着`);
    }
    const width = 6;
    const grid = new CellGrid(width, panel.measure(width));
    panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
    // 行号列让位后内容帽 4 列：'+ 6 更多' → '+ 6…'（空槽 2 + 4 = 6 列恰满；
    // 修前红锚：'+ 6 更' 硬切满无 …）——R22 后 5 工具 × 2 视觉行 = 10，帽 4 溢出 6
    expect(readRow(grid, 4, width)).toBe('  + 6…');
  });
});

/* ---------------- edit 在飞预览行（39 池 P4——fs apply 开始一次 update 携一行摘要） ---------------- */

describe('edit 在飞预览行（update 携补丁摘要 string——宿主形直显；R22 起头行 + `  └ ` 单尾行）', () => {
  it('有 update 即行：摘要载荷宿主形直显 ` • 编辑文件` + `  └ N 文件：…`（无 update 即无行——既有零行行为对照锁）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'edit', { patch: '*** Begin Patch' });
    expect(panel.measure(WIDTH)).toBe(0); // 建档不建行（edit 与他工具同律——零 update 零行）
    // 载荷 = fs 件 apply 开始经 tool_execution_update 发出的一行摘要
    //（真源 summarizePatch——字面在此钉呈现形；R22 起单行摘要落 `  └ ` 尾行槽 dim）
    panel.applyUpdate('t1', '2 文件：a.ts +2 -1，c.md 删除');
    expect(panel.measure(WIDTH)).toBe(2);
    const grid = renderPanel(panel);
    expect(readRow(grid, 0)).toBe('0  • 编辑文件');
    expect(readRow(grid, 1)).toBe('    └ 2 文件：a.ts +2 -1，c.md 删除');
  });

  it('end 即摘行：预览行生命周期 = 工具在飞期（终态归三态卡——面板零残留）', () => {
    const panel = new ToolProgressPanel();
    panel.begin('t1', 'edit', {});
    panel.applyUpdate('t1', '1 文件：a.ts +1 -1');
    expect(panel.measure(WIDTH)).toBe(2); // 在飞期可见（头行 + 尾行）
    panel.end('t1'); // tool_execution_end——预览行让位终态三态卡
    expect(panel.measure(WIDTH)).toBe(0);
  });
});
