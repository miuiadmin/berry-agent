/**
 * 件 8 /history 回看器单测（批 10f-4 特性腿）。
 *
 * 覆盖：行集构建（同一渲染管线——user 前缀 / markdown 样式 / ⚙ dim 段）、
 * 快照档 v1（构造后静态——外数组变更不进副屏）、开屏贴尾与键盘滚动、
 * 搜索三动作（开 / 跳匹配循环 / 关——查询保留续搜 + 不区分大小写 + 当前
 * 匹配反色高亮）、退出让位判据（搜索在场 q 不退出）、副屏键面补丁
 * （Ctrl+C 打断滤 release / Ctrl+D 先收副屏再退 + 空框闸）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, type CellBuffer, type InputEvent, type MouseEvent } from '../../engine/index.js';
import { HistoryViewer, HISTORY_AUTO_LOAD_MAX_PAGES, type HistoryViewerOptions } from './history-viewer.js';
import { Keymap } from '../keys/registry.js';
import type { AgentMessage } from '../../../contracts/index.js';
import type { LinkRenderContext } from '../markdown/link-display.js';
import { sessionColor, DARK_PALETTE, LIGHT_PALETTE, resolveTheme, DEFAULT_THEME } from '../theme/index.js';

/* ---------------- 工厂与便捷 ---------------- */

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
const SESSION = 'sess-aaaaaaaaaa';

function userMsg(text: string): AgentMessage {
  return { role: 'user', content: text, timestamp: 1 };
}

function assistantMsg(
  text: string,
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [],
): AgentMessage {
  return {
    role: 'assistant',
    content: [
      ...(text !== '' ? [{ type: 'text' as const, text }] : []),
      ...toolCalls.map((call) => ({ type: 'toolCall' as const, ...call })),
    ],
    usage,
    stopReason: 'stop',
    timestamp: 1,
  };
}

/** 键事件便捷构造（kitty disambiguate 轨形） */
function key(
  k: string,
  mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; phase?: 'press' | 'repeat' | 'release' } = {},
): InputEvent {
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

/** 文本事件（纯键打字在 kitty 轨走 text 事件） */
function text(t: string): InputEvent {
  return { kind: 'text', text: t };
}

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellBuffer, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/** 读回正文行（剔除滚动条列——溢出档右列 thumb 不入断言面） */
function readBody(grid: CellBuffer, row: number): string {
  return readRow(grid, row, COLS - 1).trimEnd();
}

const COLS = 40;
const ROWS = 10;

/** 装配：事件副作用经 log 串账（exit / interrupt / quit 三柄时序可断言）+ onCopy 捕获（选区复制断言面） */
function rig(
  messages: readonly AgentMessage[],
  rows = ROWS,
  keybindings?: Readonly<Record<string, string>>,
  linkContext?: LinkRenderContext,
) {
  const log: string[] = [];
  const copies: string[] = [];
  const viewer = new HistoryViewer({
    sessionId: SESSION,
    messages,
    columns: COLS,
    onExit: () => log.push('exit'),
    onInterrupt: (id) => log.push(`interrupt:${id}`),
    onQuit: () => log.push('quit'),
    onCopy: (text) => copies.push(text),
    ...(keybindings !== undefined ? { keymap: new Keymap(keybindings) } : {}),
    ...(linkContext !== undefined ? { linkContext } : {}),
  });
  const render = (): CellGrid => {
    const grid = new CellGrid(COLS, rows);
    viewer.render(grid, { row: 0, col: 0, width: COLS, height: rows });
    return grid;
  };
  return { viewer, log, copies, render };
}

/** n 条 user 消息（行集 n 行：m0..m(n-1)） */
function manyUsers(n: number): AgentMessage[] {
  return Array.from({ length: n }, (_, i) => userMsg(`m${i}`));
}

/* ---------------- 行集构建 ---------------- */

describe('回看器行集构建（同一渲染管线——零第二渲染器）', () => {
  it('头行 = 档名 + 会话短 id；正文 = user 前缀 + markdown 定稿（同主屏形）', () => {
    const { render } = rig([userMsg('甲'), assistantMsg('# 标题')]);
    const grid = render();
    expect(readRow(grid, 0, COLS)).toContain('↩ 历史回看 · sess-aaa'); // 会话短 id 在头行
    // user 块三明治（界面美化役批⑦）+ R-1 块前垫（回看器行集缺省 leadingGap——
    // 副屏自有头行隔开，首块也垫）：垫 + 前置空行 + '› ' 前缀正文 + 后置空行
    expect(readRow(grid, 1, COLS)).toBe(''); // R-1 块前垫
    expect(readRow(grid, 2, COLS)).toBe(''); // 三明治前置空行
    expect(readRow(grid, 3, COLS)).toBe('› 甲'); // user 块 '› ' 前缀
    expect(readRow(grid, 4, COLS)).toBe(''); // 三明治尾空行
    expect(readRow(grid, 5, COLS)).toBe(''); // R-1 markdown 块前垫
    expect(readRow(grid, 6, COLS)).toContain('标题'); // markdown 定稿块
    expect(readRow(grid, ROWS - 1, COLS)).toContain('q/ctrl+c/ctrl+t 返回'); // 底行键面提示
  });

  it('⚙ 工具行 dim 样式段进副屏（带样式写出的 cell 级证据）', () => {
    const { render } = rig([assistantMsg('', [{ id: 't1', name: 'read', arguments: { path: 'x' } }])]);
    const grid = render();
    const row = readRow(grid, 2, COLS); // R-1 块前垫后工具行落屏行 2
    // 白名单键值短显（UX 五问题批②）：路径=x 形（键位用户面中文化 V-0 注⑤）
    expect(row).toContain('⚙ 读取文件(路径=x)');
    // 「 ⚙」起首即 dim 段（run 覆写经 writeSlice 落 cell 样式）
    const cell = grid.getCell(2, row.indexOf('⚙'));
    expect(cell?.style.dim).toBe(true);
  });

  it('markdown H1 bold 样式保留（样式段经 gridRowToStyled 全程不丢）', () => {
    const { render } = rig([assistantMsg('# 标题')]);
    const grid = render();
    const row = readRow(grid, 2, COLS); // R-1 块前垫后 H1 落屏行 2
    const cell = grid.getCell(2, row.indexOf('标'));
    expect(cell?.style.bold).toBe(true);
  });

  it('R-2 全宽带（viewer 载体）：userMessageBg 在场 → user 行染底到右缘（fillBg 补底腿）；无主题形零染', () => {
    // 探测形主题（缺省板 userMessageBg undefined——零染回退形）
    const probed = resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 32, g: 32, b: 32 });
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages: [userMsg('帮我看下')],
      columns: COLS,
      theme: probed,
      onExit: () => {},
    });
    const grid = new CellGrid(COLS, ROWS);
    viewer.render(grid, { row: 0, col: 0, width: COLS, height: ROWS });
    const bg = probed.historyPromptBg; // R83：历史 user 块带改取 historyPromptBg（回看器走同一管线）
    // 行 2 三明治前置空行：整行染（col 0 到右缘——空行补底腿）
    expect(grid.getCell(2, 0)?.style.bg).toBe(bg);
    expect(grid.getCell(2, COLS - 1)?.style.bg).toBe(bg);
    // 行 3 正文行：前缀段在染（游程面）、正文末列后残区补底到右缘（尾腿）
    //（'帮我看下' 5 全宽字 = 10 列 + 前缀 2 = 文本末列 11 → 列 12 起为补底区）
    expect(grid.getCell(3, 0)?.style.bg).toBe(bg);
    expect(grid.getCell(3, 11)?.style.bg).toBe(bg);
    expect(grid.getCell(3, 12)?.style.bg).toBe(bg);
    expect(grid.getCell(3, COLS - 1)?.style.bg).toBe(bg);
    // 行 4 三明治尾空行整行染；行 1 R-1 块前垫 = 外素行不染（外素内染）
    expect(grid.getCell(4, 0)?.style.bg).toBe(bg);
    expect(grid.getCell(4, COLS - 1)?.style.bg).toBe(bg);
    expect(grid.getCell(1, 0)).toBeNull(); // 未写格（getCell 未写位返回 null）
    // 无主题（缺省板）形：零染——补底腿缺席、文本格无 bg
    const plain = rig([userMsg('帮我看下')]);
    const plainGrid = plain.render();
    expect(plainGrid.getCell(3, 12)).toBeNull();
    expect(plainGrid.getCell(3, 0)?.style.bg).toBeUndefined();
    expect(plainGrid.getCell(2, 0)).toBeNull();
  });

  it('快照档 v1：构造后静态——外数组再变更不进副屏（回看期新事件不进副屏）', () => {
    const messages = [userMsg('甲')];
    const { viewer, render } = rig(messages);
    messages.push(userMsg('乙')); // 构造后追加——行集是构造时快照
    const grid = render();
    expect(readRow(grid, 3, COLS)).toBe('› 甲'); // R-1 垫 + 三明治前置后正文落屏行 3
    viewer.handleEvent(key('home'));
    expect(readRow(render(), 3, COLS)).toBe('› 甲'); // 全档滚动也只有快照行
    for (let r = 0; r < ROWS; r++) expect(readRow(render(), r, COLS)).not.toContain('乙'); // 乙不在场（全屏扫）
  });
});

/* ---------------- 开屏贴尾与键盘滚动 ---------------- */

describe('回看器滚动（ScrollView 装载——开屏贴尾 / 破随 / 翻页）', () => {
  it('开屏贴尾（follow 初始 true），↑ 破随、Home 到顶', () => {
    const { viewer, render } = rig(manyUsers(30));
    let grid = render(); // 120 行（R-1 块前垫 + user 三明治 4 行/条）、视口 8（ROWS-2）→ offset 112
    expect(readBody(grid, 3)).toBe('› m28');
    expect(readBody(grid, 7)).toBe('› m29');
    expect(viewer.handleEvent(key('up'))).toBe(true);
    grid = render(); // offset 111——行 112 = m28 块前垫，m28 正文让位至屏行 4
    expect(readBody(grid, 4)).toBe('› m28');
    expect(viewer.handleEvent(key('home'))).toBe(true);
    grid = render(); // offset 0——行 0 = 块前垫、行 1 = 三明治前置空行、行 2 = m0 正文
    expect(readBody(grid, 1)).toBe('');
    expect(readBody(grid, 2)).toBe('');
    expect(readBody(grid, 3)).toBe('› m0');
    expect(viewer.handleEvent(key('end'))).toBe(true); // End 复随贴尾
    expect(readBody(render(), 3)).toBe('› m28');
  });

  it('PgUp/PgDn 按视口高翻页', () => {
    const { viewer, render } = rig(manyUsers(30));
    render(); // offset 112、页高 8 回写
    viewer.handleEvent(key('home'));
    viewer.handleEvent(key('pagedown'));
    expect(readBody(render(), 3)).toBe('› m2'); // offset 8：行 8 = m2 块前垫、行 9 空行、行 10 = m2 正文
    viewer.handleEvent(key('pageup'));
    expect(readBody(render(), 3)).toBe('› m0'); // 回顶：行 0 垫、行 1 空行、行 2 = m0 正文
  });

  it('未消费键层内终局吞（模态——无穿透位）', () => {
    const { viewer } = rig(manyUsers(3));
    expect(viewer.handleEvent(text('x'))).toBe(true); // 常态文本键吞（非 q）
    expect(viewer.handleEvent(key('tab'))).toBe(true); // 未绑定键吞
  });
});

/* ---------------- 搜索三动作 ---------------- */

describe('回看器搜索（开 / 跳匹配 / 关——件 8 条款锁能力不锁键位）', () => {
  function searchRig() {
    const r = rig(manyUsers(30)); // m2 与 m20..m29 共 11 处含 'm2'
    return r;
  }

  it('开：搜索框在场（composer 单行 › 形——V-0 注③ 框退役）+ 计数 0/0 如实', () => {
    const { viewer, render } = searchRig();
    expect(viewer.handleEvent(key('f', { ctrl: true, shift: true }))).toBe(true);
    const grid = render();
    expect(grid.getCell(ROWS - 1, 0)?.grapheme).toBe('›'); // 底铬搜索输入行提示符（单行）
    expect(readRow(grid, ROWS - 1, COLS)).toBe('›'); // 空查询——提示符独占（框线零占位）
    expect(readRow(grid, 0, COLS)).toContain('0/0'); // 空查询零匹配如实
  });

  it('跳：Enter 下一 / Shift+Enter 上一 / 循环（尾后回首）；视口对齐匹配行', () => {
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2')); // 查询 'm2' → 11 匹配、首匹配 m2
    let grid = render();
    expect(readRow(grid, 0, COLS)).toContain('1/11');
    expect(readBody(grid, 1)).toBe('› m2'); // 首匹配对齐视口顶（匹配行 10 = m2 正文——R-1 4 行/块）
    viewer.handleEvent(key('enter')); // 下一 → m20
    grid = render();
    expect(readRow(grid, 0, COLS)).toContain('2/11');
    expect(readBody(grid, 1)).toBe('› m20');
    viewer.handleEvent(key('enter', { shift: true })); // 上一 → m2
    grid = render();
    expect(readRow(grid, 0, COLS)).toContain('1/11');
    viewer.handleEvent(key('enter', { shift: true })); // 首前往尾 → m29
    grid = render();
    expect(readRow(grid, 0, COLS)).toContain('11/11');
    // 末行匹配：偏移夹底——匹配行 118 在视口内可见（搜索框在场视口 8：
    // 偏移夹底 112，m28/m29 皆入窗——R-1 4 行/块下 120 行行集）
    expect(readBody(grid, 3)).toBe('› m28');
    expect(readBody(grid, 7)).toBe('› m29');
  });

  it('当前匹配反色高亮（writeSlice 样式叠加——段边界切割的 cell 级证据）', () => {
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2'));
    const grid = render();
    const row = readBody(grid, 1);
    expect(row).toBe('› m2');
    const m2At = row.indexOf('m2');
    expect(grid.getCell(1, m2At)?.style.inverse).toBe(true); // 匹配段反色
    expect(grid.getCell(1, m2At + 1)?.style.inverse).toBe(true);
    expect(grid.getCell(1, 0)?.style.inverse).toBeUndefined(); // 匹配外不染
  });

  it('变长小写坐标系对齐（挖掘 28 轮 [5]——修前红：İ 使高亮右漂一列）', () => {
    // İ（U+0130）toLowerCase 1 码元→2（i+U+0307）——匹配区间在小写副本坐标
    // indexOf、原文坐标消费，每 İ 右漂一列（高亮/跳转同漂）。修：长度保形
    // 小写副本（等长全串快路 + 变长逐码点保形回退——变长位保原字，副本与
    // 原文逐下标对齐；查询同源保形——İ 查询照匹配 İ 原字）
    const { viewer, render } = rig([...manyUsers(9), userMsg('İ xyz')]); // İ 行唯一含 xyz——首匹配对齐视口顶
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    for (const ch of ['x', 'y', 'z']) viewer.handleEvent(text(ch));
    const grid = render();
    expect(readRow(grid, 0, COLS)).toContain('1/1');
    // 行位随块间距布局——按内容找 İ 行（不对绝对行号断言）
    let rowIdx = -1;
    let row = '';
    for (let r = 1; r < ROWS - 1; r++) {
      const candidate = readBody(grid, r);
      if (candidate.includes('İ')) {
        rowIdx = r;
        row = candidate;
        break;
      }
    }
    expect(row).toBe('› İ xyz');
    const at = row.indexOf('xyz');
    expect(grid.getCell(rowIdx, at)?.style.inverse).toBe(true); // x 位反色（修前红锚：undefined——漂至 at+1 起）
    expect(grid.getCell(rowIdx, at + 1)?.style.inverse).toBe(true);
    expect(grid.getCell(rowIdx, at + 2)?.style.inverse).toBe(true);
    expect(grid.getCell(rowIdx, at - 1)?.style.inverse).toBeUndefined(); // 匹配外不染
  });

  it('不区分大小写匹配', () => {
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('M'));
    viewer.handleEvent(text('2'));
    expect(readRow(render(), 0, COLS)).toContain('1/11');
  });

  it('逐击键重算收窄→放宽双向一致（比对面缓存副本不随击键陈化）', () => {
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2')); // 'm2' → 11 处（m2 + m20..m29）
    expect(readRow(render(), 0, COLS)).toContain('1/11');
    viewer.handleEvent(key('backspace')); // 删词 → 'm' → 30 行全命中（放宽向）
    expect(readRow(render(), 0, COLS)).toContain('1/30');
    viewer.handleEvent(text('2')); // 重打 '2' → 回 11（收窄向往返等价）
    expect(readRow(render(), 0, COLS)).toContain('1/11');
  });

  it('关：Esc 关搜索（不退副屏）+ 高亮清 + 查询保留续搜（重开即匹配）', () => {
    const { viewer, render, log } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2'));
    viewer.handleEvent(key('escape')); // 关搜索——让位判据的 Esc 面
    expect(log).toEqual([]); // 不退出
    const grid = render();
    expect(readRow(grid, ROWS - 1, COLS)).toContain('q/ctrl+c/ctrl+t 返回'); // 底铬回提示行（R183：Esc 归回溯二态，退出走 q/ctrl+c/ctrl+t）
    expect(readRow(grid, 0, COLS)).not.toContain('/11'); // 计数退场
    // 重开：查询保留（续搜）——立即 1/11 不必重打
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    expect(readRow(render(), 0, COLS)).toContain('1/11');
  });

  it('alt+enter 归并跳匹配：候跑习惯键不清空已输入查询（挖掘 26 轮 [3]——修前红）', () => {
    // 修前：alt+enter 穿透让位守卫（!alt 判）直入 searchEditor——命中册内
    // queue-followup 提交路，model.submit() 全清（子编辑器无 onSubmit 消费
    // 者）——查询静默消失、计数与高亮随 onChange 重算归零（'0/0'）
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2'));
    expect(readRow(render(), 0, COLS)).toContain('1/11');
    viewer.handleEvent(key('enter', { alt: true })); // 主框候跑键习惯带入
    let grid = render();
    expect(readRow(grid, ROWS - 1, COLS)).toContain('m2'); // 查询词仍在框内（修前清空）
    expect(readRow(grid, 0, COLS)).toContain('2/11'); // 同语义跳下一（修前 '0/0'）
    viewer.handleEvent(key('enter', { alt: true, shift: true })); // alt+shift 上一同律
    grid = render();
    expect(readRow(grid, 0, COLS)).toContain('1/11');
  });

  it('ctrl+j 单行框吞（挖掘 27 轮 [5]——修前红）：换行缺省键不插不可见 LF、查询不被污染', () => {
    // 修前：ctrl+j（editor.new-line 缺省键，key='j'）穿透字面守卫直入
    // searchEditor 命中 addNewLine——单行框插入不可见 LF：查询被 LF 污染对
    // 无 LF 行集 indexOf 恒失败 → 计数 '0/0'、高亮全灭、已输文本滚出
    // 1 行视口仅剩「↑1 更多」
    const { viewer, render } = searchRig();
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2'));
    expect(readRow(render(), 0, COLS)).toContain('1/11');
    viewer.handleEvent(key('j', { ctrl: true }));
    const grid = render();
    expect(readRow(grid, ROWS - 1, COLS)).toContain('m2'); // 查询词 intact（修前 LF 污染）
    expect(readRow(grid, 0, COLS)).toContain('1/11'); // 计数不归零（修前 '0/0'）
  });

  it('改键面提交键归并跳匹配（挖掘 27 轮 [6]——修前红）：Slack 形 ctrl+enter 不清空查询', () => {
    // 修前：用户改键（editor.submit→ctrl+enter / new-line→enter）后习惯提交
    // 键穿透字面守卫（ctrl 修饰不拦）命中 handleSubmit——model.submit() 全清
    // 取文（连 undoStack 一并清空）→ 查询整行消失、计数 0/0、无跳转无回执
    const { viewer, render } = rig(manyUsers(30), ROWS, {
      'editor.submit': 'ctrl+enter',
      'editor.new-line': 'enter',
    });
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m'));
    viewer.handleEvent(text('2'));
    expect(readRow(render(), 0, COLS)).toContain('1/11');
    viewer.handleEvent(key('enter', { ctrl: true })); // 习惯提交键（改键面）
    const grid = render();
    expect(readRow(grid, ROWS - 1, COLS)).toContain('m2'); // 查询 intact（修前静默清空）
    expect(readRow(grid, 0, COLS)).toContain('2/11'); // 册驱动确认同义跳下一（修前 '0/0'）
  });
});

/* ---------------- 让位判据与退出键 ---------------- */

describe('回看器退出（让位判据——搜索在场时不消费 q/Esc 退出义）', () => {
  it('搜索在场：q 落搜索框（打出字母 q）不退出；关搜索后 q 才退出', () => {
    const { viewer, log } = rig(manyUsers(5));
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('q')); // 让位判据：q 进框
    expect(log).toEqual([]);
    viewer.handleEvent(key('escape')); // 关搜索
    viewer.handleEvent(text('q')); // 常态 q → 退出
    expect(log).toEqual(['exit']);
    viewer.handleEvent(text('q')); // 闭锁——单次
    expect(log).toEqual(['exit']);
  });

  it('搜索关态：Esc 直接退出（闭锁单次）', () => {
    const { viewer, log } = rig(manyUsers(5));
    viewer.handleEvent(key('escape'));
    viewer.handleEvent(key('escape'));
    expect(log).toEqual(['exit']);
  });
});

/* ---------------- 副屏键面补丁（与主屏同键面） ---------------- */

describe('回看器副屏键面补丁', () => {
  it('Ctrl+C 收屏回主屏、不打断在飞 run（R183 / R157 只读 viewer 族——修前红锚：改前 onInterrupt 打断且留屏；release 相滤）', () => {
    const { viewer, log } = rig(manyUsers(5));
    viewer.handleEvent(key('c', { ctrl: true, phase: 'release' })); // release 滤——未收屏
    expect(log).toEqual([]);
    viewer.handleEvent(key('c', { ctrl: true }));
    expect(log).toEqual(['exit']); // 收屏（闭锁单次）——零 interrupt
    viewer.handleEvent(key('c', { ctrl: true, phase: 'repeat' }));
    expect(log).toEqual(['exit']);
  });

  it('Ctrl+T 关闭回看器（R183——退出键之一；浏览态同关闭〔R125 落地前期前让位〕）', () => {
    const { viewer, log } = rig(manyUsers(5));
    viewer.handleEvent(key('t', { ctrl: true }));
    expect(log).toEqual(['exit']);
    // 搜索在场：ctrl+t 让位编辑器（不收屏）
    const r2 = rig(manyUsers(5));
    r2.viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    r2.viewer.handleEvent(key('t', { ctrl: true }));
    expect(r2.log).toEqual([]);
  });

  it('Ctrl+D 半页下不退出（R157——onExit/onQuit 均未调，视口推进半页）', () => {
    const { viewer, log, render } = rig(manyUsers(20));
    render();
    viewer.scrollToTop();
    expect(viewer.scrollOffset).toBe(0);
    viewer.handleEvent(key('d', { ctrl: true }));
    expect(log).toEqual([]);
    expect(viewer.scrollOffset).toBeGreaterThan(0);
  });

  it('搜索框在场 Ctrl+D 归搜索框编辑（不退屏、不退进程）', () => {
    const { viewer, log } = rig(manyUsers(5));
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('x'));
    viewer.handleEvent(key('d', { ctrl: true }));
    viewer.handleEvent(key('backspace'));
    viewer.handleEvent(key('d', { ctrl: true }));
    expect(log).toEqual([]);
  });
});

/* ---------------- 鼠标选区 + 滚轮（mu-2——07 件 8 细则） ---------------- */

describe('回看器鼠标选区（press 锚定 → motion 扩展 → release 复制）', () => {
  /** mouse 事件便捷构造（at = 全屏 region 行列——头行 0 / 视口 1..height-2 / 底铬末行） */
  function mouse(
    button: 'left' | 'middle' | 'right' | 'wheel-up' | 'wheel-down',
    at: { row: number; col: number } = { row: 1, col: 0 },
    phase: 'press' | 'motion' | 'release' = 'press',
  ): MouseEvent {
    return {
      kind: 'mouse',
      button,
      phase,
      col: at.col,
      row: at.row,
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    };
  }

  /** 拖选三连（press → motion → release——多数用例的驱动骨架） */
  function drag(viewer: HistoryViewer, from: { row: number; col: number }, to: { row: number; col: number }): void {
    viewer.handleEvent(mouse('left', from, 'press'));
    viewer.handleEvent(mouse('left', to, 'motion'));
    viewer.handleEvent(mouse('left', to, 'release'));
  }

  it('线性选区全链：release 行间拼 LF 复制（中间行全文 · 首尾行按列切）', () => {
    // 40 行（R-1 块前垫 + user 三明治 4 行/条）/ 视口 8 高——offset 贴尾 32：屏行 1..8 = 逻辑行 32..39
    const { viewer, copies, render } = rig(manyUsers(10));
    render(); // 视口几何回写（screenToLogical 的前提）
    drag(viewer, { row: 3, col: 2 }, { row: 7, col: 4 });
    // 行 34 从列 2（剥 '› ' 前缀）、行 35-37 空行全文（三明治尾 + 块前垫 + 前置）、行 38 到列 4（含前缀列切）
    expect(copies).toEqual(['m8\n\n\n\n› m9']);
  });

  it('反向拖选规范化（锚在焦点后——升序两端点同一明文）', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render();
    drag(viewer, { row: 7, col: 4 }, { row: 3, col: 2 });
    expect(copies).toEqual(['m8\n\n\n\n› m9']);
  });

  it('R121 tab 行 aware 列反查：user 行 `› a\\tbc` tab@3 推到 8——列位 / 选区以投影后坐标为准（修前红：tab 展开两空格 b@5）', () => {
    // 行 3 = '› a\tbc'：› 0 / 空格 1 / a 2 / tab 展开区 3-7 / b 8 / c 9（user 块 wrapText 承 `› ` 起列 2）
    const { viewer, copies, render } = rig([userMsg('a\tbc')]);
    const grid = render();
    expect(readRow(grid, 3, COLS)).toBe('› a     bc'); // 落格展开（CellGrid writeText 行 aware）：b 落 col 8
    expect(grid.getCell(3, 8)?.grapheme).toBe('b');
    // hit-test：col 8 = b 首 → 自 b 拖到行尾复制 'bc'
    drag(viewer, { row: 3, col: 8 }, { row: 3, col: 10 });
    expect(copies).toEqual(['bc']);
    // tab 展开区内命中（col 5）归 tab 字素首（下标 3）——复制含原 tab（源文坐标）
    copies.length = 0;
    drag(viewer, { row: 3, col: 5 }, { row: 3, col: 10 });
    expect(copies).toEqual(['\tbc']);
  });

  it('R121 折行续段 tab 停靠位按新行起列重算：user 续行 `  \\taaaaa` tab@2 推到 8（修前红：展开两空格 a@4）', () => {
    // 36 个 x 填满首行（› @0-1 + x@2-37）、tab@37 停靠位 40 越宽 → tab 前断落续行；
    // 续行前缀 `  ` 后 tab@2 → 停靠位 8（起列承接 gutter）→ aaaaa@8-12
    const { viewer, copies, render } = rig([userMsg('x'.repeat(36) + '\taaaaa')]);
    const grid = render();
    expect(readRow(grid, 3, COLS)).toBe('› ' + 'x'.repeat(36));
    expect(readRow(grid, 4, COLS)).toBe('        aaaaa'); // 8 列空白后 aaaaa（tab 推到停靠位 8）
    expect(grid.getCell(4, 7)?.grapheme).toBe(' ');
    expect(grid.getCell(4, 8)?.grapheme).toBe('a');
    // 续行 hit-test：col 8 = a 首 → 拖到行尾复制 'aaaaa'
    drag(viewer, { row: 4, col: 8 }, { row: 4, col: 13 });
    expect(copies).toEqual(['aaaaa']);
  });

  it('CJK 双宽列反查：半格命中归字素首（与折叠算术同源）', () => {
    const { viewer, copies, render } = rig([userMsg('中文字')]); // 行 3 '› 中文字'（R-1 垫 + 三明治前置后）：中 2-3 / 文 4-5 / 字 6-7（列位不随行迁移——前缀恒 2 列）
    render();
    drag(viewer, { row: 3, col: 3 }, { row: 3, col: 6 }); // col3 = 中的右半格 → 逻辑 2；col6 = 字首 → 逻辑 6
    expect(copies).toEqual(['中文']);
  });

  it('拖选中滚动坐标不漂：锚存逻辑位，滚后 motion 命中新逻辑行（渲染无关坐标系）', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render(); // offset 32
    viewer.handleEvent(mouse('left', { row: 1, col: 0 }, 'press')); // 锚 = 逻辑行 32 列 0（m8 块前垫行首）
    viewer.handleEvent(mouse('wheel-up')); // offset 32-3 → 29（破随）
    viewer.handleEvent(mouse('left', { row: 1, col: 0 }, 'motion')); // 同屏位已是逻辑行 29（m7 三明治尾）
    viewer.handleEvent(mouse('left', { row: 1, col: 0 }, 'release'));
    // 行 29-31 全文（空 / '› m7' / 空）+ 行 32 列 0 空——锚逻辑位跨滚不漂
    expect(copies).toEqual(['\n› m7\n\n']);
  });

  it('选区高亮反色：press+motion 后视口内 inverse + release 后保留 + 下次 press 清除', () => {
    const { viewer, render } = rig(manyUsers(10));
    render();
    viewer.handleEvent(mouse('left', { row: 3, col: 2 }, 'press'));
    viewer.handleEvent(mouse('left', { row: 7, col: 4 }, 'motion')); // 焦点 = 逻辑行 38（'› m9'）
    const grid = render();
    expect(grid.getCell(3, 2)?.style.inverse).toBe(true); // 行 34 选中段（列 2 起至行尾）
    expect(grid.getCell(3, 0)?.style.inverse).toBeUndefined(); // 行 34 前缀未选
    expect(grid.getCell(4, 0)?.style.inverse).toBeUndefined(); // 包夹空行族无字可染（R-1 4 行/块——中间皆空行）
    expect(grid.getCell(5, 0)?.style.inverse).toBeUndefined(); // 同上（块前垫行）
    expect(grid.getCell(7, 3)?.style.inverse).toBe(true); // 行 38 选中段（列 0..3）
    viewer.handleEvent(mouse('left', { row: 7, col: 4 }, 'release'));
    expect(render().getCell(3, 2)?.style.inverse).toBe(true); // release 后高亮保留
    viewer.handleEvent(mouse('left', { row: 5, col: 2 }, 'press')); // 新选区起手 = 清除位
    const grid2 = render();
    expect(grid2.getCell(3, 2)?.style.inverse).toBeUndefined(); // 旧选区已清
    expect(grid2.getCell(5, 2)?.style.inverse).toBeUndefined(); // 新锚零宽不高亮
  });

  it('选区帽 64 KiB：超帽拒复制 + 底行提示常显至选区清除（拖选中滚轮扩选达帽）', () => {
    // 三条 30000 字符长行（行集经 40 列预折——让列 39 折宽下多数行 39+1 折两
    // 视觉行，贴尾 offset ≈ 4735）——锚在尾屏、滚到顶再扩焦点，中间行全文
    // 计入 → 总量 ~87 KiB 越帽（纯视口内拖选受折宽约束达不到帽）。滚轮次数
    // 取 ⌈4735/3⌉ 上取整的 1600：呈现口径夹取（挖掘 26 轮 [1]）下诚实滚到顶
    // ——旧全宽夹取首滚即把带内偏移跳夹回半程，800 次够到顶纯靠该 bug。
    const long = (ch: string): AgentMessage => userMsg(ch.repeat(30000));
    const { viewer, copies, render } = rig([long('x'), long('y'), long('z')]);
    render(); // 贴尾 offset ≈ 4735
    viewer.handleEvent(mouse('left', { row: 1, col: 0 }, 'press')); // 锚 = 消息 2 尾段
    for (let i = 0; i < 1600; i++) viewer.handleEvent(mouse('wheel-up')); // 诚实滚到顶（3 视觉行/次）
    viewer.handleEvent(mouse('left', { row: 8, col: 3 }, 'motion')); // 焦点 = 消息 0 首段
    viewer.handleEvent(mouse('left', { row: 8, col: 3 }, 'release'));
    expect(copies).toEqual([]); // 超帽拒复制
    expect(readRow(render(), ROWS - 1, COLS)).toContain('选区过大未复制'); // 底行提示
    viewer.handleEvent(mouse('left', { row: 1, col: 2 }, 'press')); // 下次 press = 清除位
    expect(readRow(render(), ROWS - 1, COLS)).toContain('q/ctrl+c/ctrl+t 返回'); // 回常态键面提示
    expect(copies).toEqual([]); // 全程零复制
  });

  it('搜索框在场拖选禁用（输入模态优先）——滚轮仍照常滚', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render(); // offset 22
    viewer.handleEvent(key('f', { ctrl: true, shift: true })); // 开搜索
    drag(viewer, { row: 1, col: 2 }, { row: 4, col: 4 });
    expect(copies).toEqual([]); // 禁拖选
    for (let i = 0; i < 12; i++) viewer.handleEvent(mouse('wheel-up')); // 32-36 夹 0（R-1 4 行/块 → 贴尾 32）
    expect(viewer.handleEvent(mouse('wheel-up'))).toBe(true); // 滚轮仍滚（走 super 消费路）
    expect(viewer.scrollOffset).toBe(0); // 搜索在场不拦滚动
  });

  it('视口外命中零动作：头行 / 底铬 / 滚动条列不建锚（后续 motion/release 零复制）', () => {
    const { viewer, copies, render } = rig(manyUsers(10)); // 溢出档——末列 39 为滚动条
    render();
    // 头行（row 0）
    drag(viewer, { row: 0, col: 2 }, { row: 1, col: 2 });
    // 底铬（row 9 = 提示行）
    drag(viewer, { row: 9, col: 2 }, { row: 1, col: 2 });
    // 滚动条列（col 39）
    drag(viewer, { row: 1, col: 39 }, { row: 1, col: 2 });
    expect(copies).toEqual([]);
  });

  it('中 / 右键零动作吞（v1 选区只有左键——返回 true 模态独占）', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render();
    expect(viewer.handleEvent(mouse('middle', { row: 1, col: 2 }))).toBe(true);
    expect(viewer.handleEvent(mouse('right', { row: 1, col: 2 }))).toBe(true);
    drag(viewer, { row: 3, col: 2 }, { row: 7, col: 4 }); // 中/右未建锚——左键拖选照常
    expect(copies).toEqual(['m8\n\n\n\n› m9']);
  });

  it('零宽选区 release 零复制（press 即 release 同点）', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render();
    viewer.handleEvent(mouse('left', { row: 1, col: 2 }, 'press'));
    viewer.handleEvent(mouse('left', { row: 1, col: 2 }, 'release'));
    expect(copies).toEqual([]);
  });

  it('motion 拖出视口保焦点不扩（头行/底铬命中不移动焦点——释放按已存焦点）', () => {
    const { viewer, copies, render } = rig(manyUsers(10));
    render();
    viewer.handleEvent(mouse('left', { row: 3, col: 2 }, 'press'));
    viewer.handleEvent(mouse('left', { row: 7, col: 4 }, 'motion')); // 有效焦点
    viewer.handleEvent(mouse('left', { row: 0, col: 5 }, 'motion')); // 头行——焦点不动
    viewer.handleEvent(mouse('left', { row: 9, col: 5 }, 'motion')); // 底铬——焦点不动
    viewer.handleEvent(mouse('left', { row: 9, col: 5 }, 'release')); // 释放坐标不更新焦点
    expect(copies).toEqual(['m8\n\n\n\n› m9']);
  });

  it('onCopy 缺席安全（装配可不接——选区路不炸）', () => {
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages: manyUsers(10),
      columns: COLS,
      onExit: () => {},
    });
    const grid = new CellGrid(COLS, ROWS);
    viewer.render(grid, { row: 0, col: 0, width: COLS, height: ROWS });
    expect(() => drag(viewer, { row: 1, col: 2 }, { row: 3, col: 4 })).not.toThrow();
  });
});

/* ---------------- 窄窗宽度收口（头行 / 搜索计数 / 底行三面） ---------------- */

describe('回看器窄窗宽度收口', () => {
  /** 窄窗 rig：列宽可注入（行集构建列宽同步窄——三面共用） */
  function narrowRig(cols: number, rows = 8) {
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages: manyUsers(30),
      columns: cols,
      onExit: () => {},
    });
    const render = (): CellGrid => {
      const grid = new CellGrid(cols, rows);
      viewer.render(grid, { row: 0, col: 0, width: cols, height: rows });
      return grid;
    };
    return { viewer, render };
  }

  it('头行窄窗 … 收口（整行拼好过 fitLine——修前裸直写硬截断无省略号、短 id 整段吞）', () => {
    const { render } = narrowRig(10);
    const grid = render();
    // '↩ 历史回看 · sess-aaa' 21 列 → 10 列帽：9 列整字 + '…'（修前红锚：
    // 头行 = '↩ 历史回看' 硬切满 10 列、无 … 且 sess-aaa 起列 13 越界被吞）
    expect(readRow(grid, 0, 10)).toBe('↩ 历史回…');
  });

  it('头行宽窗常态回归：整行不收口 + 短 id 段仍携会话区分色（收口重构不丢着色）', () => {
    const { render } = rig(manyUsers(3));
    const grid = render();
    expect(readRow(grid, 0, COLS)).toBe('↩ 历史回看 · ' + SESSION.slice(0, 8));
    // 前缀 '↩ 历史回看 · ' 13 列——短 id 首格着会话色（裸前缀段无前景）
    expect(grid.getCell(0, 13)?.style?.fg).toBe(sessionColor(SESSION.slice(0, 8)));
    expect(grid.getCell(0, 0)?.style?.fg).toBeUndefined();
  });

  it('底行提示窄窗 … 收口（修前 ≈69 列提示行硬截断无省略号）', () => {
    const { render } = narrowRig(10);
    const grid = render();
    expect(readRow(grid, 7, 10)).toContain('…');
  });

  it('搜索计数窄窗守卫：计数区放不下干脆不写（修前负起列 CellGrid 静默吸收——首字符吞、余段左漂）', () => {
    const { viewer, render } = narrowRig(4);
    viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    viewer.handleEvent(text('m')); // 30 匹配 → 计数 '1/30' 宽 4 > 4−1（末列留白）
    const grid = render();
    // 修前红锚：起列 = 4−1−4 = −1 → '1' 落 −1 被吞、'/30' 左漂行首
    expect(readRow(grid, 0, 4)).not.toContain('/');
  });
});

describe('底行滚动位置读数（挖掘 31 轮 [5]——NN% 右缘 + 窄窗地板退场）', () => {
  /** 窄窗 rig（头行窄窗族 narrowRig 系他 describe 块内函数不达——同形自建） */
  function narrowRigLocal(cols: number, rows = 8) {
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages: manyUsers(30),
      columns: cols,
      onExit: () => {},
    });
    const render = (): CellGrid => {
      const grid = new CellGrid(cols, rows);
      viewer.render(grid, { row: 0, col: 0, width: cols, height: rows });
      return grid;
    };
    return { viewer, render };
  }

  it('溢出档贴尾 100% / 顶 0%（与键面提示同行右对齐双段形）', () => {
    const { viewer, render } = rig(manyUsers(30));
    const grid = render(); // 贴尾（尾随）
    expect(readRow(grid, ROWS - 1, COLS)).toMatch(/100%$/);
    expect(readRow(grid, ROWS - 1, COLS)).toContain('q/ctrl+c/ctrl+t 返回');
    viewer.handleEvent(key('home'));
    expect(readRow(render(), ROWS - 1, COLS)).toMatch(/0%$/);
  });

  it('窄窗地板退场：行宽 10 < 地板 24——读数缺席提示独占', () => {
    const { render } = narrowRigLocal(10);
    const grid = render();
    expect(readRow(grid, 7, 10)).not.toContain('%');
  });
});

/* ---------------- 回溯选择态（挖掘 36 轮件 8——session-rewind-fork） ---------------- */

describe('回溯选择态（挖掘 36 轮件 8——session-rewind-fork）', () => {
  /** mouse 事件便捷构造（选区 describe 局部件同形——跨 describe 不可见故就地复制） */
  function mouse(
    button: 'left' | 'middle' | 'right' | 'wheel-up' | 'wheel-down',
    at: { row: number; col: number } = { row: 1, col: 0 },
    phase: 'press' | 'motion' | 'release' = 'press',
  ): MouseEvent {
    return {
      kind: 'mouse',
      button,
      phase,
      col: at.col,
      row: at.row,
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    };
  }

  /** 带 seq 的 user 消息（fork 锚判据要求 seq 在场——rig 既有工厂无 seq） */
  function seqUser(textValue: string, seq: number): AgentMessage {
    // 序位增标 cast：AgentMessage 联合型不含 seq——fork 锚判据要求 seq 在场
    // （transcript.test seqMsg 工厂同形）
    return { ...userMsg(textValue), seq } as unknown as AgentMessage;
  }

  /** 全屏找含 needle 的行（屏外返 -1——可见性断言面） */
  function rowOf(grid: CellBuffer, needle: string): number {
    for (let row = 0; row < ROWS; row++) {
      if (readRow(grid, row, COLS).includes(needle)) return row;
    }
    return -1;
  }

  /** 回溯装配：rig 同形 + onForkEdit 捕获（fire-and-forget 锚账）；extra = 其余可选项覆写（R10 initialForkSelect） */
  function forkRig(
    messages: readonly AgentMessage[],
    keybindings?: Readonly<Record<string, string>>,
    extra: { initialForkSelect?: boolean } = {},
  ) {
    const log: string[] = [];
    const copies: string[] = [];
    const forks: Array<{ seq: number; text: string }> = [];
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages,
      columns: COLS,
      onExit: () => log.push('exit'),
      onInterrupt: (id) => log.push(`interrupt:${id}`),
      onQuit: () => log.push('quit'),
      onCopy: (text) => copies.push(text),
      onForkEdit: (anchor) => forks.push({ seq: anchor.seq, text: anchor.text }),
      ...(keybindings !== undefined ? { keymap: new Keymap(keybindings) } : {}),
      ...extra,
    });
    const render = (): CellGrid => {
      const grid = new CellGrid(COLS, ROWS);
      viewer.render(grid, { row: 0, col: 0, width: COLS, height: ROWS });
      return grid;
    };
    return { viewer, log, copies, forks, render };
  }

  // 3 user 块 = 12 body 行（块 4 行/块）；视口 8——初始贴尾 offset 4（m0 屏外）
  const THREE = [seqUser('m0', 3), seqUser('m1', 7), seqUser('m2', 11)];

  it('R10 esc esc 回溯入口：initialForkSelect 开屏即进选择态、高亮最近用户消息（尾锚）+ ←/→ 步进别名 + 提示行换装（codex app_backtrack.rs:10-15）（修前红：无开屏选择态位）', () => {
    const { viewer, render, forks } = forkRig(THREE, undefined, { initialForkSelect: true });
    const g0 = render(); // 贴尾——最近用户消息 m2 在屏
    expect(g0.getCell(rowOf(g0, '› m2'), 0)?.style.inverse).toBe(true); // 开屏即高亮尾锚（最近提问）
    expect(readRow(g0, ROWS - 1, COLS)).toContain('↵ 回溯'); // 选择态提示换装（无需按 e——R183 页脚键位行）
    expect(readRow(g0, ROWS - 1, COLS)).toContain('浏览转录'); // accent 标签在场
    expect(readRow(g0, ROWS - 1, COLS)).toContain('←→/hl'); // ←/→ 别名入提示
    // ← = 向旧一步（↑ 同义）：m2 → m1
    viewer.handleEvent(key('left'));
    const g1 = render();
    expect(g1.getCell(rowOf(g1, '› m1'), 0)?.style.inverse).toBe(true);
    // → = 向新一步：回 m2
    viewer.handleEvent(key('right'));
    const g2 = render();
    expect(g2.getCell(rowOf(g2, '› m2'), 0)?.style.inverse).toBe(true);
    // Enter 确认 = 尾锚投递（最近提问前回溯——还原其稿）
    viewer.handleEvent(key('enter'));
    expect(forks).toEqual([{ seq: 11, text: 'm2' }]);
  });

  it('进入/步进/整块反位（R183 翻档）：e 进入落最近一条（尾锚）+ ←/→ 步进反色迁移 + 端点 clamp + ↑↓ 滚动不改选中（修前红：进入落首锚、↑↓ 步进）', () => {
    const { viewer, render } = forkRig(THREE);
    const g0 = render(); // 贴尾 offset 4——m0 在屏外
    expect(rowOf(g0, '› m0')).toBe(-1);
    expect(readRow(g0, ROWS - 1, COLS)).toContain('e/esc 回溯'); // 常态键面 + 回溯段（回调在场注入——Esc 同为进入键）
    // 修前红锚：改前 e 落滚动路零选择态
    expect(viewer.handleEvent(text('e'))).toBe(true);
    const g1 = render(); // 进入落尾锚 m2（最近一条用户消息——R183 进入位）
    expect(rowOf(g1, '› m2')).toBe(7); // body 10 - offset 4 + 1 = grid 7
    expect(g1.getCell(7, 0)?.style.inverse).toBe(true); // 选中块整行反位
    expect(g1.getCell(7, 3)?.style.inverse).toBe(true);
    expect(readRow(g1, ROWS - 1, COLS)).toContain('浏览转录'); // 选择态页脚换装
    // → 端点 clamp：仍在尾锚（不循环）
    viewer.handleEvent(key('right'));
    const g2 = render();
    expect(g2.getCell(rowOf(g2, '› m2'), 0)?.style.inverse).toBe(true);
    // ↑ 滚动一步：不改选中锚（R183——↑↓ 滚动）、反位随渲染保持
    viewer.handleEvent(key('up'));
    const gUp = render();
    expect(gUp.getCell(rowOf(gUp, '› m2'), 0)?.style.inverse).toBe(true);
    // ← 步进锚 1：反色迁移到 m1 + 滚至块首（offset 4 → grid 3）
    viewer.handleEvent(key('left'));
    const g3 = render();
    expect(rowOf(g3, '› m1')).toBe(3); // body 6 - offset 4 + 1
    expect(g3.getCell(3, 3)?.style.inverse).toBe(true);
    expect(g3.getCell(3, 0)?.grapheme).toBe('›'); // 反位行确系 m1 文行（'› m1' 占 0..3 列）
    // ←← 至首锚 m0（滚至块首 offset 0）+ 再 ← clamp
    viewer.handleEvent(key('left'));
    viewer.handleEvent(key('left'));
    viewer.handleEvent(key('left'));
    const g4 = render();
    expect(rowOf(g4, '› m0')).toBe(3); // body 2 - offset 0 + 1 = grid 3
    expect(g4.getCell(3, 0)?.style.inverse).toBe(true);
    expect(g4.getCell(rowOf(g4, '› m1'), 0)?.style.inverse).toBeUndefined();
    // → 回锚 1 + pagedown 滚动共存：选择态不退、反位随渲染保持
    viewer.handleEvent(key('right'));
    viewer.handleEvent(key('pagedown'));
    const g5 = render();
    const r1 = rowOf(g5, '› m1');
    expect(r1).toBeGreaterThan(0); // 仍在屏（pagedown 夹底）
    expect(g5.getCell(r1, 0)?.style.inverse).toBe(true); // 滚动后反位保持（选中块跨滚不丢）
  });

  it('Enter 确认 = 先收屏再回调（exit 恰一次 + 当前锚投递）；Esc/q 退选择不退屏（修前红）', () => {
    // 确认尾锚（R183：e 进入即最近一条用户消息）
    const r1 = forkRig(THREE);
    r1.viewer.handleEvent(text('e'));
    expect(r1.viewer.handleEvent(key('enter'))).toBe(true);
    expect(r1.log).toEqual(['exit']); // 先收屏——恰一次
    expect(r1.forks).toEqual([{ seq: 11, text: 'm2' }]); // 后回调——当前锚投递
    // 步进后确认：投递步进位锚
    const r2 = forkRig(THREE);
    r2.viewer.handleEvent(text('e'));
    r2.viewer.handleEvent(key('left'));
    r2.viewer.handleEvent(key('enter'));
    expect(r2.forks).toEqual([{ seq: 7, text: 'm1' }]);
    expect(r2.log).toEqual(['exit']);
    // Esc 退选择不退屏（让位判据——选择态在场退出义被消费）
    const r3 = forkRig(THREE);
    r3.viewer.handleEvent(text('e'));
    r3.viewer.handleEvent(key('escape'));
    expect(r3.log).toEqual([]);
    expect(r3.forks).toEqual([]);
    const g3 = r3.render();
    expect(g3.getCell(rowOf(g3, '› m2'), 0)?.style.inverse).toBeUndefined(); // 反位随选择态退场
    r3.viewer.handleEvent(text('q')); // 退选择后 q 恢复退出义
    expect(r3.log).toEqual(['exit']);
    // q 文本路（kitty 轨纯键打字）同律：首 q 退选择、次 q 退屏
    const r4 = forkRig(THREE);
    r4.viewer.handleEvent(text('e'));
    r4.viewer.handleEvent(text('q'));
    expect(r4.log).toEqual([]);
    r4.viewer.handleEvent(text('q'));
    expect(r4.log).toEqual(['exit']);
  });

  it('缺席注入律与模态互斥：回调缺席 e 零行为；全机器注入降级禁用；搜索在场 e 落框；选择态被 ctrl+f 收口', () => {
    // 回调缺席（rig 无 onForkEdit）：e 不进选择态——判据 = 随后 q 直退屏 + 底行无回溯段
    const r1 = rig(THREE);
    r1.viewer.handleEvent(text('e'));
    expect(readRow(r1.render(), ROWS - 1, COLS)).not.toContain('回溯'); // 提示面同缺席
    r1.viewer.handleEvent(text('q'));
    expect(r1.log).toEqual(['exit']); // 若 e 进了选择态，首 q 只退选择——此键不会退屏
    // 全机器注入投影：真 user 锚 0 ≠ user 块 2 → 1:1 对账降级禁用（e 无效）
    const machine = THREE.map((m) => ({ ...m, source: 'subagent-settled' as never }));
    const r2 = forkRig(machine);
    r2.viewer.handleEvent(text('e'));
    r2.viewer.handleEvent(text('q'));
    expect(r2.log).toEqual(['exit']); // e 未被消费
    expect(r2.forks).toEqual([]);
    // 搜索在场：text('e') 落搜索框（查询 'e'）不进选择态
    const r3 = forkRig(THREE);
    r3.viewer.handleEvent(key('f', { ctrl: true, shift: true }));
    r3.viewer.handleEvent(text('e'));
    const g3 = r3.render();
    expect(readRow(g3, ROWS - 1, COLS)).toContain('› e'); // 底行 = 搜索输入行（composer '› ' 形——查询在场）
    expect(readRow(g3, ROWS - 1, COLS)).not.toContain('回溯');
    r3.viewer.handleEvent(key('escape')); // 关搜索（不退副屏）
    expect(r3.log).toEqual([]);
    // 选择态在场 ctrl+shift+f：先收选择态再开搜索（互斥——搜索优先）
    const r4 = forkRig(THREE);
    r4.viewer.handleEvent(text('e')); // 进选择态
    r4.viewer.handleEvent(key('f', { ctrl: true, shift: true })); // 开搜索（选择态收口）
    const g4 = r4.render();
    expect(readRow(g4, ROWS - 1, COLS)).toContain('›'); // 底行 = 搜索框（非选择态提示）
    expect(readRow(g4, ROWS - 1, COLS)).not.toContain('浏览转录');
    // Esc 关搜索 → 底行回常态提示（选择态已被 ctrl+f 收口——否则 R183 下底行仍为「浏览转录」页脚）
    r4.viewer.handleEvent(key('escape'));
    expect(readRow(r4.render(), ROWS - 1, COLS)).not.toContain('浏览转录');
    expect(r4.log).toEqual([]);
    r4.viewer.handleEvent(text('q'));
    expect(r4.log).toEqual(['exit']);
  });

  it('同 inverse 载体叠加幂等（选中块 ∩ 拖选区）+ 册驱动改键（f 进入 / e 让位）+ 提示随动', () => {
    // 册驱动改键：history.fork-edit → 'f'——text('f') 进入、text('e') 无效
    const r1 = forkRig(THREE, { 'history.fork-edit': 'f' });
    const g0 = r1.render();
    expect(readRow(g0, ROWS - 1, COLS)).toContain('f/esc 回溯'); // 提示随动（keyText 单源）
    expect(readRow(g0, ROWS - 1, COLS)).not.toContain('e/esc 回溯');
    r1.viewer.handleEvent(text('e')); // 旧键无效
    r1.viewer.handleEvent(text('q')); // e 未进选择态 → q 直退屏
    expect(r1.log).toEqual(['exit']);
    const r2 = forkRig(THREE, { 'history.fork-edit': 'f' });
    expect(r2.viewer.handleEvent(text('f'))).toBe(true);
    const g2 = r2.render();
    expect(g2.getCell(rowOf(g2, '› m2'), 0)?.style.inverse).toBe(true); // f 进入同形（R183：落尾锚）
    // 叠加幂等：选中块反位 + 拖选高亮同行重叠——inverse 布尔载体不双反
    const r3 = forkRig(THREE);
    r3.viewer.handleEvent(text('e')); // m2 块选中
    const gPre = r3.render(); // 先渲染回写 viewportGeometry，再定位 m2 行
    const m2Row = rowOf(gPre, '› m2');
    r3.viewer.handleEvent(mouse('left', { row: m2Row, col: 0 }, 'press'));
    r3.viewer.handleEvent(mouse('left', { row: m2Row, col: 2 }, 'motion'));
    const g3 = r3.render();
    expect(g3.getCell(m2Row, 0)?.style.inverse).toBe(true); // 重叠区（选区∩选中块）仍单反
    expect(g3.getCell(m2Row, 1)?.style.inverse).toBe(true);
    expect(g3.getCell(m2Row, 3)?.style.inverse).toBe(true); // 选区外·块内段保持反位
    r3.viewer.handleEvent(mouse('left', { row: m2Row, col: 2 }, 'release'));
    expect(r3.copies).toEqual(['› ']); // 拖选复制照常（选中块内拖选不受选择态干扰——press col0→motion col2 段）
  });
});

/* ---------------- 分页加载（挖掘 52 轮件 A——上滚到顶 prepend 更早页） ---------------- */

describe('回看器分页加载（onLoadOlder 注入——占位四态 / 到顶触发 / 锚定不跳 / 页帽）', () => {
  /** 带 seq 的 user 消息工厂（页产物契约 = AgentMessage & seq——生产投影恒带） */
  function seqUser(text: string, seq: number): AgentMessage & { seq: number } {
    return { role: 'user', content: text, timestamp: 1, seq };
  }

  /** 分页装配：onLoadOlder + 首窗游标 + requestRepaint 串账（页切窗归 transcript 单测——此处只测 viewer 分页态机） */
  function pagerRig(
    first: readonly AgentMessage[],
    onLoadOlder: (
      beforeSeq: number,
    ) => Promise<{ messages: readonly (AgentMessage & { seq: number })[]; nextBeforeSeq: number | null }>,
    opts: { rows?: number; onForkEdit?: () => void } = {},
  ) {
    const log: string[] = [];
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages: first,
      columns: COLS,
      onExit: () => log.push('exit'),
      onLoadOlder,
      nextBeforeSeq: 42, // 非空即 more 态（值面归装配——真身 = 首窗首消息 seq）
      requestRepaint: () => log.push('repaint'),
      ...(opts.onForkEdit !== undefined ? { onForkEdit: opts.onForkEdit } : {}),
    });
    const rows = opts.rows ?? ROWS;
    const render = (): CellGrid => {
      const grid = new CellGrid(COLS, rows);
      viewer.render(grid, { row: 0, col: 0, width: COLS, height: rows });
      return grid;
    };
    return { viewer, log, render, rows };
  }

  /** 微任务排空（onLoadOlder 回执 .then 落位——Promise.resolve 真身也走微任务） */
  async function flush(): Promise<void> {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }

  /** mouse 事件便捷构造（滚轮触发路） */
  function mouse(button: 'wheel-up' | 'wheel-down'): MouseEvent {
    return {
      kind: 'mouse',
      button,
      phase: 'press',
      col: 0,
      row: 1,
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    };
  }

  it('占位行四态前两态（more / loading）+ 注入缺席零占位（nextBeforeSeq 误传不点燃——双保险）', async () => {
    // 双保险：nextBeforeSeq 传了但 onLoadOlder 缺席 → 零占位（视口仍在行 1）
    const bare = new HistoryViewer({
      sessionId: SESSION,
      messages: manyUsers(3),
      columns: COLS,
      nextBeforeSeq: 7, // 误传——loader 缺席不点燃
      onExit: () => {},
    });
    const g0 = new CellGrid(COLS, ROWS);
    bare.render(g0, { row: 0, col: 0, width: COLS, height: ROWS });
    expect(readRow(g0, 1, COLS)).not.toContain('加载'); // 行 1 = 视口首行（零占位）
    // more 态：游标非空 → 「↑ 上滚加载更早」占位 + 视口下移行 2
    const pending = pagerRig(manyUsers(3), () => new Promise(() => {})); // 永不回执——loading 态钉住
    let grid = pending.render();
    expect(readRow(grid, 1, COLS)).toContain('上滚加载更早');
    expect(readRow(grid, 2, COLS)).not.toContain('上滚加载更早'); // 视口在占位行下
    // loading 态：到顶触发后回执未落 → 「正在加载更早…」
    pending.viewer.handleEvent(key('home'));
    grid = pending.render();
    expect(readRow(grid, 1, COLS)).toContain('正在加载更早');
    expect(pending.log).toContain('repaint'); // 换装请帧（requestRepaint 串账）
  });

  it('加载行微光（R77——07 篇 L283：`↑ ` accent 前缀 + 通用微光文案；braille 为可选样式）：缺省形非真彩整段 dim 零帧；truecolor 带内样式随 now 变 + 32ms 请帧；动效关纯文本', () => {
    let t = 9_000;
    const schedule = vi.fn();
    const mk = (opts: Partial<HistoryViewerOptions> = {}): { viewer: HistoryViewer; render: () => CellGrid } => {
      const viewer = new HistoryViewer({
        sessionId: SESSION,
        messages: manyUsers(3),
        columns: COLS,
        onExit: () => {},
        onLoadOlder: () => new Promise(() => {}), // 永不回执——loading 态钉住
        nextBeforeSeq: 7,
        now: () => t,
        scheduleFrame: schedule,
        ...opts,
      });
      const render = (): CellGrid => {
        const grid = new CellGrid(COLS, ROWS);
        viewer.render(grid, { row: 0, col: 0, width: COLS, height: ROWS });
        return grid;
      };
      return { viewer, render };
    };
    // 缺省 bullet 形（DEFAULT_THEME 16 档——shimmer 缺席）：`↑ ` accent + 文案整段 dim、零帧调度
    const plain = mk();
    plain.viewer.handleEvent(key('home'));
    let grid = plain.render();
    expect(readRow(grid, 1, COLS)).toContain('↑ 正在加载更早…'); // 修前红锚：旧形 `⠋ 正在加载更早…`
    expect(grid.getCell(1, 0)?.grapheme).toBe('↑');
    expect(grid.getCell(1, 0)?.style?.fg).toBe(DEFAULT_THEME.accent);
    expect(grid.getCell(1, 2)?.style?.dim).toBe(true);
    expect(schedule).not.toHaveBeenCalled(); // 非真彩整段静态 dim——零帧
    // truecolor 档：文案经通用扫光——带外基色恒 bold、带内样式随 now 变；渲染期 32ms 请帧
    const theme = resolveTheme(
      { ...DARK_PALETTE, colors: { ...DARK_PALETTE.colors, text: { r: 216, g: 222, b: 233 } } },
      'truecolor',
      { r: 30, g: 30, b: 30 },
    );
    const shiny = mk({ theme });
    shiny.viewer.handleEvent(key('home'));
    grid = shiny.render();
    expect(readRow(grid, 1, COLS)).toContain('↑ 正在加载更早…');
    expect(grid.getCell(1, 0)?.style?.fg).toBe(theme.accent); // 前缀仍 accent（主题派生——truecolor 档 #63a8f8）
    expect(grid.getCell(1, 2)?.style?.bold).toBe(true); // 带外基色恒 bold
    const before = grid.getCell(1, 8)?.style?.fg;
    expect(schedule).toHaveBeenLastCalledWith(32);
    t += 1000; // 通用扫光 2s 周期——相位 0.5 → 带过境
    grid = shiny.render();
    expect(grid.getCell(1, 8)?.style?.fg).not.toBe(before);
    expect(schedule).toHaveBeenLastCalledWith(32);
    // 动效关：`↑ ` accent 静态 + 文案纯文本（零 dim / 零 bold）、零帧调度
    const quietCalls = schedule.mock.calls.length;
    const quiet = mk({ animationsEnabled: false });
    quiet.viewer.handleEvent(key('home'));
    grid = quiet.render();
    expect(readRow(grid, 1, COLS)).toContain('↑ 正在加载更早…');
    expect(grid.getCell(1, 0)?.style?.fg).toBe(DEFAULT_THEME.accent);
    expect(grid.getCell(1, 2)?.style?.dim).toBeUndefined();
    expect(grid.getCell(1, 2)?.style?.bold).toBeUndefined();
    expect(schedule.mock.calls.length).toBe(quietCalls);
    // braille 可选样式（settings activityIndicator=braille）：R21 原形维持——转轮帧 accent + 文案 dim + 帧界对齐请帧
    const wheel = mk({ activityIndicator: 'braille' });
    wheel.viewer.handleEvent(key('home'));
    grid = wheel.render();
    expect(readRow(grid, 1, COLS)).toContain('⠋ 正在加载更早…');
    expect(grid.getCell(1, 0)?.style?.fg).toBe(DEFAULT_THEME.accent);
    expect(grid.getCell(1, 2)?.style?.dim).toBe(true);
    expect(schedule).toHaveBeenLastCalledWith(100); // elapsed 0 → 下一帧界 100ms
    t += 100;
    expect(readRow(wheel.render(), 1, COLS)).toContain('⠙ 正在加载更早…');
    t += 250;
    wheel.render();
    expect(schedule).toHaveBeenLastCalledWith(50); // elapsed 350 → 帧界 400 剩 50
  });

  it('到顶触发 prepend：done 占位 + 更早页上方就位 + 视口锚定不跳 + 游标收账', async () => {
    const calls: number[] = [];
    const older = [seqUser('old0', 0), seqUser('old1', 1), seqUser('old2', 2)];
    const first = [seqUser('new0', 3), seqUser('new1', 4), seqUser('new2', 5)];
    const r = pagerRig(first, (beforeSeq) => {
      calls.push(beforeSeq);
      return Promise.resolve({ messages: older, nextBeforeSeq: null });
    });
    r.viewer.handleEvent(key('home')); // 到顶即触发（home 含在到顶判据——spec ③）
    const loading = r.render(); // loading 态快照（视口 = 首窗顶部）
    // 快照面 = 视口内容行（readBody 剥滚动条列——thumb 位随总行数变非锚定面；
    // 不含底铬行——scrollPercent 读数合法变面）
    const snapRows = Array.from({ length: r.rows - 3 }, (_, i) => readBody(loading, i + 2));
    await flush();
    const done = r.render();
    expect(calls).toEqual([42]); // 游标透传
    expect(readRow(done, 1, COLS)).toContain('已到最早'); // done 占位（游标 null + 曾拉取）
    // 视口锚定不跳：loading→done 转换视口内容行零漂（prepend 后 scrollToLine 锚回原视觉位）
    expect(Array.from({ length: r.rows - 3 }, (_, i) => readBody(done, i + 2))).toEqual(snapRows);
    // 更早页上方就位：再 home 见 old0（前插在首窗之上）
    r.viewer.handleEvent(key('home'));
    const top = r.render();
    expect(
      [readRow(top, 2, COLS), readRow(top, 3, COLS), readRow(top, 4, COLS), readRow(top, 5, COLS)].join('\n'),
    ).toContain('old0');
    // 游标 null 后到顶不再发（calls 不增）
    r.viewer.handleEvent(key('up'));
    await flush();
    expect(calls).toEqual([42]);
  });

  it('失败态可重试：failed 占位 + 游标不动 + 再到顶重发同游标后转正', async () => {
    const calls: number[] = [];
    let failedOnce = false;
    const older = [seqUser('old0', 0)];
    // 首窗 3 条 = 12 行溢出——防 render 尾 auto-fill 在不溢出形抢跑重试（页帽收敛属 it 4 面）
    const r = pagerRig([seqUser('new0', 1), seqUser('new1', 2), seqUser('new2', 3)], (beforeSeq) => {
      calls.push(beforeSeq);
      if (!failedOnce) {
        failedOnce = true;
        return Promise.reject(new Error('boom'));
      }
      return Promise.resolve({ messages: older, nextBeforeSeq: null });
    });
    r.viewer.handleEvent(key('home'));
    await flush();
    expect(readRow(r.render(), 1, COLS)).toContain('加载失败，上滚重试');
    expect(calls).toEqual([42]);
    r.viewer.handleEvent(key('up')); // 到顶重发（游标不动可重试）
    await flush();
    expect(calls).toEqual([42, 42]); // 同游标重试
    expect(readRow(r.render(), 1, COLS)).toContain('已到最早'); // 转正清失败旗
  });

  it('不溢出一屏自动续拉——页帽 HISTORY_AUTO_LOAD_MAX_PAGES 后停（手动上滚续）', async () => {
    const calls: number[] = [];
    const r = pagerRig(
      [seqUser('p-0', 0), seqUser('p-1', 1)],
      (beforeSeq) => {
        calls.push(beforeSeq);
        const at = calls.length;
        return Promise.resolve({
          messages: [seqUser(`o${at}-0`, 0), seqUser(`o${at}-1`, 1)],
          nextBeforeSeq: 42 - at, // 恒非空——页帽是唯一停因（非到最早非溢出）
        });
      },
      { rows: 60 }, // 高视口：12 条 user ≈ 48 行 < 57 视口——恒不溢出
    );
    for (let i = 0; i < 8; i++) {
      r.render(); // render 尾自动续拉一页（帧驱动）
      await flush();
    }
    expect(HISTORY_AUTO_LOAD_MAX_PAGES).toBe(5); // 页帽定值锁
    expect(calls.length).toBe(5); // 帽后 render 帧零再发
    expect(readRow(r.render(), 1, COLS)).toContain('上滚加载更早'); // more 态保持（游标仍在——手动上滚续）
  });

  it('fork 回溯锚随 prepend 前插保序——首锚 = 更早页最早块', async () => {
    const older = [seqUser('old0', 0), seqUser('old1', 1)];
    const first = [seqUser('new0', 2), seqUser('new1', 3), seqUser('new2', 4)];
    const r = pagerRig(first, () => Promise.resolve({ messages: older, nextBeforeSeq: null }), {
      onForkEdit: () => {},
    });
    r.viewer.handleEvent(key('home')); // 到顶触发 prepend
    await flush();
    r.viewer.handleEvent(key('home')); // 回顶（prepend 后锚定在旧内容区）
    r.render();
    r.viewer.handleEvent(text('e')); // 进入选择态（R183 落尾锚 new2）
    for (let i = 0; i < 4; i++) r.viewer.handleEvent(key('left')); // 步到首锚——滚至块首
    const grid = r.render();
    const head = [readRow(grid, 2, COLS), readRow(grid, 3, COLS), readRow(grid, 4, COLS), readRow(grid, 5, COLS)].join(
      '\n',
    );
    expect(head).toContain('old0'); // 首锚 = 更早页最早块（前插保序；修前首锚 = new0）
    expect(readRow(grid, r.rows - 1, COLS)).toContain('浏览转录'); // 选择态底行提示在场
  });

  it('搜索域随 prepend 增长 + 当前匹配保持（header 计数当前位随平移再定位）', async () => {
    const older = [seqUser('o0alpha', 0), seqUser('o1alpha', 1)];
    const first = Array.from({ length: 12 }, (_, i) => seqUser(`n${i}alpha`, 2 + i));
    const r = pagerRig(first, () => Promise.resolve({ messages: older, nextBeforeSeq: null }));
    r.render(); // 贴尾（48 行溢出——auto-fill 不扰）
    r.viewer.handleEvent(key('f', { ctrl: true, shift: true })); // 开搜索
    for (const ch of 'alpha') r.viewer.handleEvent(text(ch));
    expect(readRow(r.render(), 0, COLS)).toContain('1/12'); // 首窗域 12 匹配、当前 = 首个（n0）
    // 搜索在场滚轮照常滚——到顶触发（滚轮向上路）
    for (let i = 0; i < 20; i++) r.viewer.handleEvent(mouse('wheel-up'));
    await flush();
    const grid = r.render();
    expect(readRow(grid, 0, COLS)).toContain('3/14'); // 域增 14；当前 n0 随平移再定位到 3（o0/o1 插队在前）
  });
});

describe('R183 回看器 Esc 二态、选择态键位、书签恢复、页脚分级降级与首锚续拉（07 §4.1 L283 翻档）', () => {
  const seqUser = (content: string, seq: number): AgentMessage & { readonly seq: number } =>
    ({ role: 'user', content, timestamp: 1, seq }) as unknown as AgentMessage & { readonly seq: number };

  it('Esc 二态切换（非浏览→进回溯浏览高亮最近用户块、浏览中→退浏览并恢复进入前滚动位书签）；退出走 q / ctrl+c / ctrl+t', () => {
    const msgs = Array.from({ length: 12 }, (_, i) => seqUser(`第${i}问`, i * 2 + 1));
    const log: string[] = [];
    const viewer = new HistoryViewer({
      sessionId: 'sess-r183',
      messages: msgs,
      columns: COLS,
      onExit: () => log.push('exit'),
      onInterrupt: () => log.push('interrupt'),
      onForkEdit: () => {},
    });
    const renderAt = (w = COLS, h = 10) => {
      const g = new CellGrid(w, h);
      viewer.render(g, { row: 0, col: 0, width: w, height: h });
      return g;
    };
    renderAt();
    // 滚到中间位置并记录书签前 offset
    viewer.handleEvent(key('home'));
    viewer.handleEvent(key('down'));
    viewer.handleEvent(key('down'));
    const beforeOffset = viewer.scrollOffset;
    expect(beforeOffset).toBe(2);
    // 非浏览态按 Esc → 进入回溯浏览（不退屏）并高亮最近一条用户消息（第11问）
    viewer.handleEvent(key('escape'));
    expect(log).toEqual([]);
    const browseGrid = renderAt();
    expect(readRow(browseGrid, 9, COLS)).toContain('浏览转录');
    expect(viewer.scrollOffset).not.toBe(beforeOffset);
    // 浏览态按 Esc → 退出浏览并恢复进入前滚动位书签（offset 归 2），不退屏
    viewer.handleEvent(key('escape'));
    expect(log).toEqual([]);
    expect(viewer.scrollOffset).toBe(beforeOffset);
    // 退出走 ctrl+c（收屏不打断）
    viewer.handleEvent(key('c', { ctrl: true }));
    expect(log).toEqual(['exit']);
    // 退出走 ctrl+t（非浏览态关闭）
    const log2: string[] = [];
    const v2 = new HistoryViewer({
      sessionId: 'sess-r183-2',
      messages: msgs,
      columns: COLS,
      onExit: () => log2.push('exit'),
    });
    v2.handleEvent(key('t', { ctrl: true }));
    expect(log2).toEqual(['exit']);
  });

  it('选择态键位：←/→（h/l 别名）在用户消息块间步进，↑/↓（j/k 别名）滚动不改变选中锚', () => {
    const msgs = Array.from({ length: 6 }, (_, i) => seqUser(`问${i}`, i * 2 + 1));
    const forks: Array<{ seq: number; text: string }> = [];
    const viewer = new HistoryViewer({
      sessionId: 'sess-r183-nav',
      messages: msgs,
      columns: COLS,
      onExit: () => {},
      onForkEdit: (a) => forks.push({ seq: a.seq, text: a.text }),
    });
    const renderAt = () => {
      const g = new CellGrid(COLS, 8);
      viewer.render(g, { row: 0, col: 0, width: COLS, height: 8 });
      return g;
    };
    renderAt();
    // 进入选择态 → 落最近一条（问5, seq=11）
    viewer.handleEvent(text('e'));
    // ↑/k 向上滚动，不改变选中锚
    const offAfterEnter = viewer.scrollOffset;
    viewer.handleEvent(key('up'));
    expect(viewer.scrollOffset).toBe(Math.max(0, offAfterEnter - 1));
    viewer.handleEvent(text('k'));
    // ← 与 h 各向旧步进一步（问5 → 问4 → 问3, seq=7）；→ / l 向新一步（问3 → 问4, seq=9）
    viewer.handleEvent(key('left'));
    viewer.handleEvent(text('h'));
    viewer.handleEvent(text('l'));
    viewer.handleEvent(key('enter'));
    expect(forks).toEqual([{ seq: 9, text: '问4' }]);
  });

  it('选择态页脚：accent 标签「浏览转录」+ 键位分级降级（宽屏全项 → 40 列紧缩 → 10 列仅「浏览转录」）', () => {
    const msgs = [seqUser('问0', 1), seqUser('问1', 3)];
    const viewer = new HistoryViewer({
      sessionId: 'sess-r183-footer',
      messages: msgs,
      columns: COLS,
      theme: DEFAULT_THEME,
      onExit: () => {},
      onForkEdit: () => {},
    });
    viewer.handleEvent(text('e'));
    const renderFooter = (w: number) => {
      const g = new CellGrid(w, 8);
      viewer.render(g, { row: 0, col: 0, width: w, height: 8 });
      return { text: readRow(g, 7, w), firstCell: g.getCell(7, 0) };
    };
    const wide = renderFooter(100);
    expect(wide.text).toContain('浏览转录');
    expect(wide.text).toContain('↑↓/jk');
    expect(wide.text).toContain('←→/hl');
    expect(wide.text).toContain('回溯');
    expect(wide.text).toContain('esc');
    expect(wide.firstCell?.style.fg).toBe(DEFAULT_THEME.accent);
    const narrow = renderFooter(10);
    expect(narrow.text).toBe('浏览转录');
    expect(narrow.firstCell?.style.fg).toBe(DEFAULT_THEME.accent);
  });

  it('步进落位到首锚且滚到顶 → 触发 maybeLoadOlder 续拉（⑨ 第三挂点）；锚空按 e → info「没有可编辑的早先消息」', async () => {
    const older = [seqUser('早问0', 0)];
    const first = [seqUser('近问1', 2), seqUser('近问2', 4)];
    const loadOlder = vi.fn(() => Promise.resolve({ messages: older, nextBeforeSeq: null }));
    const viewer = new HistoryViewer({
      sessionId: 'sess-r183-page',
      messages: first,
      columns: COLS,
      onExit: () => {},
      onForkEdit: () => {},
      onLoadOlder: loadOlder,
      nextBeforeSeq: 2,
    });
    const renderAt = () => {
      const g = new CellGrid(COLS, 6);
      viewer.render(g, { row: 0, col: 0, width: COLS, height: 6 });
      return g;
    };
    renderAt(); // 溢出态：不触发 auto-fill
    expect(loadOlder).toHaveBeenCalledTimes(0);
    viewer.handleEvent(text('e')); // 进入落尾锚（近问2）
    viewer.handleEvent(key('left')); // 步进到首锚（近问1）且滚到顶 → 触发续拉
    expect(loadOlder).toHaveBeenCalledWith(2);
    await Promise.resolve();
    await Promise.resolve();

    // 锚空按 e → info「没有可编辑的早先消息」
    const notices: string[] = [];
    const emptyViewer = new HistoryViewer({
      sessionId: 'sess-r183-empty',
      messages: [],
      columns: COLS,
      onExit: () => {},
      onForkEdit: () => {},
      onNotice: (msg) => notices.push(msg),
    });
    emptyViewer.handleEvent(text('e'));
    expect(notices).toEqual(['没有可编辑的早先消息']);
  });
});

describe('HistoryViewer 只读副屏显示消费位（07 篇 L253 落码注⑥勘正——乙 N3）', () => {
  it('乙 N3：回看器帧内思考标签与工具卡省略行均不含「展开」提示段及册缺省键名（修前红：未注入 keyText 回退册缺省 ctrl+x t / ctrl+x o）', () => {
    const messages: AgentMessage[] = [
      userMsg('问一下'),
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想一下' },
          { type: 'toolCall', id: 'tc-n3', name: 'bash', arguments: { command: 'ls' } },
        ],
        usage,
        stopReason: 'toolUse',
        timestamp: 2,
      },
      {
        role: 'toolResult',
        toolCallId: 'tc-n3',
        toolName: 'bash',
        content: [
          {
            type: 'text',
            text: 'Exit code: 0\n--- stdout ---\n' + Array.from({ length: 8 }, (_, i) => `输出${i + 1}`).join('\n'),
          },
        ],
        isError: false,
        timestamp: 3,
      },
      assistantMsg('答复正文'),
    ];
    const viewer = new HistoryViewer({
      sessionId: SESSION,
      messages,
      columns: 80,
      onExit: () => {},
    });
    const grid = new CellGrid(80, 24);
    viewer.render(grid, { row: 0, col: 0, width: 80, height: 24 });
    const body = Array.from({ length: 22 }, (_, i) => readRow(grid, i + 1, 79)).join('\n');
    expect(body).toContain('思考'); // 思考标签在场
    expect(body).toContain('先想一下'); // 思考内容预览照出
    expect(body).toContain('+5 行'); // 工具卡省略行在场（8 − 3 = 5）
    expect(body).not.toContain('展开'); // 修前红：思考标签与工具卡省略行均带「（ctrl+x t/o 展开）」
    expect(body).not.toContain('ctrl+x t');
    expect(body).not.toContain('ctrl+x o');
  });
});

/* ---------------- R105 链接呈现上下文（回看器路——2026-12-03 07 篇 L274 ①② 三路同注） ---------------- */

describe('回看器链接呈现档（R105——页级 LiveTranscript 构造注入，与主屏流式 / 定稿两路同注）', () => {
  const LINK_TEXT = '见 [文档](https://e.com/p) 尾';

  it('WithDestination 注入：回看器行集显 `label (url)`；缺席注入沿进程级槽缺省只出 label', () => {
    const withDest = rig([assistantMsg(LINK_TEXT)], ROWS, undefined, { linkDisplay: 'with-destination' });
    const lines = Array.from({ length: ROWS }, (_, r) => readBody(withDest.render(), r));
    expect(lines).toContain('• 见 文档 (https://e.com/p) 尾');
    const dflt = rig([assistantMsg(LINK_TEXT)]);
    const plain = Array.from({ length: ROWS }, (_, r) => readBody(dflt.render(), r));
    expect(plain).toContain('• 见 文档 尾');
    expect(plain.join('\n')).not.toContain('https://e.com/p');
  });
});
