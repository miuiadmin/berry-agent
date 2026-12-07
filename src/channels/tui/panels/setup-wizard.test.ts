/**
 * /setup 配置向导副屏件测试（onboarding ob-3 + 2026-09-28 模型渠道批 C-3
 * v2）：六相呈现与键路由直锁——select（光标/翻选/enter 选定/esc 与 q 双轨
 * 取消/desc 次行）、multiselect（空格双轨勾选/enter 回保序清单/空选合法/
 * preselect/q 取消）、text（**明文回显翻裁锁**、追加、backspace、enter 回值、
 * 字母 q 可录入非捷键）、confirm（y/n 直答/enter 取缺省/esc 取消/lines 附呈
 * 行）、outro（任意键收屏）、Ctrl+C 打断不退屏、Ctrl+D 撤题退出（text 相
 * 有文不退——主屏空框闸让路同律）、退出闭锁后 prompter 法即时回值；外部
 * 收屏路（OverlayContent onClosed——AltScreenHost.close 单源调）悬题
 * settle；滚轮相态分派（select/multiselect 相滚清单、text/confirm 相零动作）；
 * 评审修复三件（2026-09-29）：#21 视口窗口化物理行预算（desc 次行在场条目
 * 占 2 行——尾条目含「＋ 新建」可达、光标条目+desc 完整入窗）、#22 paste
 * 剥所有换行（单行字段无换行语义）、#23 confirm 相 q kitty text 轨取消
 * （与 key 轨双轨同收——select/multiselect 同律）。
 */
import { describe, expect, it, vi } from 'vitest';
import type { ImeEvent, KeyEvent, MouseEvent, TextInputEvent } from '../../engine/index.js';
import { CellGrid, stringWidth } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import { MemoryTerminalIO } from '../../engine/memory-io.js';
import { AltScreenHost, type AltScreenPrimary } from '../overlay/alt-screen.js';
import { WIZARD_BACK } from '../../wizard-prompter.js';
import { SetupWizardPanel, caretWindow } from './setup-wizard.js';

/** key 事件夹具 */
const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

/** text 事件夹具 */
const t = (text: string): TextInputEvent => ({ kind: 'text', text });

/** ime 事件夹具（committed 提交相 / 预编辑增量两形） */
const ime = (text: string, committed: boolean): ImeEvent => ({ kind: 'ime', text, committed });

/** promise 结算态判（悬挂 promise 测试律——断言 settle 形而非 await 挂死） */
async function settleState(p: Promise<unknown>): Promise<'pending' | 'fulfilled' | 'rejected'> {
  let s: 'pending' | 'fulfilled' | 'rejected' = 'pending';
  void p.then(
    () => {
      s = 'fulfilled';
    },
    () => {
      s = 'rejected';
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 0)); // 宏任务一拍让 then 链跑
  return s;
}

/** 面板夹具（repaint 计数 + 退出/打断/退出柄 spy） */
function makePanel() {
  const requestRepaint = vi.fn();
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const onQuit = vi.fn();
  const panel = new SetupWizardPanel({
    sessionId: 's1',
    requestRepaint,
    onExit,
    onInterrupt,
    onQuit,
  });
  return { panel, requestRepaint, onExit, onInterrupt, onQuit };
}

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 渲染一帧（按面板量高满高） */
function paint(panel: SetupWizardPanel, width = 72): CellGrid {
  const grid = new CellGrid(width, Math.max(4, panel.measure(width)));
  panel.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

describe('select 相（provider 选择）', () => {
  const SELECT_REQ = {
    title: '选择模型 provider',
    items: [
      { id: 'anthropic', label: 'anthropic' },
      { id: 'openai', label: 'openai' },
      { id: '__manual_provider__', label: '✎ 手录自定义 provider id（不限于清单）' },
    ],
    note: '清单 = 内置 provider 目录',
  } as const;

  it('渲染条目（编号前缀 `N. `——R193）+ 首项光标 + 尾注', () => {
    const { panel } = makePanel();
    void panel.select(SELECT_REQ); // 悬置渲染帧（不答——相呈现直锁）
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toContain('› 1. anthropic');
    expect(readRow(grid, 2, 72)).toBe('  2. openai');
    expect(readRow(grid, 4, 72)).toContain('内置 provider 目录');
  });

  it('在选行填充形（R29/spec-14 翻档）：`› ` 保符 + 整行 bg 到右缘 + fg 可读色 + bold；desc 次行不吃选中底；16 档回退 inverse', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const requestRepaint = vi.fn();
    const panel = new SetupWizardPanel({ sessionId: 's1', requestRepaint, onExit: vi.fn(), theme: tc });
    void panel.select({
      title: 'T',
      items: [
        { id: 'a', label: '甲', desc: '次行说明' },
        { id: 'b', label: '乙' },
      ],
    });
    const grid = paint(panel);
    // 在选行（行 1）：首格 `›`、整行 bg 填充到右缘、fg 可读色 + bold、无 inverse
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 72; c++) expect(grid.getCell(1, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, 2)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(1, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 2)?.style?.inverse).toBeUndefined();
    // desc 次行（行 2）是辅助行非光标行：dim 维持、不吃选中底
    expect(readRow(grid, 2, 72)).toBe('    次行说明');
    expect(grid.getCell(2, 4)?.style?.dim).toBe(true);
    expect(grid.getCell(2, 4)?.style?.bg).toBeUndefined();
    // 项后空行（行 3——R193 宽裕版）+ 未选行（行 4）：两空格、无 bg
    expect(readRow(grid, 3, 72)).toBe('');
    expect(readRow(grid, 4, 72)).toBe('  2. 乙');
    expect(grid.getCell(4, 0)?.style?.bg).toBeUndefined();
    // 缺省 16 档：回退 inverse + bold（修前红：fg accent 无 inverse）
    const p16 = makePanel().panel;
    void p16.select(SELECT_REQ);
    const grid16 = paint(p16);
    expect(grid16.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(1, 71)?.style?.inverse).toBe(true);
  });

  it('↓ 移动 + enter 选定回 id', async () => {
    const { panel, requestRepaint } = makePanel();
    const pending = panel.select(SELECT_REQ);
    panel.handleEvent(k('down'));
    expect(requestRepaint).toHaveBeenCalled();
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('openai');
  });

  it('preselect 光标初始位（重入默认值）', async () => {
    const { panel } = makePanel();
    const pending = panel.select({ ...SELECT_REQ, preselect: 'openai' });
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('openai');
  });

  it('desc 次行渲染（v2 分桶选单渠道元信息位——baseUrl 次行 dim）+ desc 项后空一行（R193 宽裕版）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择模型渠道',
      items: [
        { id: 'official:anthropic', label: 'Anthropic ✓', desc: '已配置 · https://api.anthropic.com' },
        { id: '__new_custom__', label: '＋ 自定义网关' },
      ],
      note: '官方渠道 + 自定义渠道分桶',
    });
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toContain('1. Anthropic ✓');
    expect(readRow(grid, 2, 72)).toContain('已配置 · https://api.anthropic.com'); // desc 次行
    expect(readRow(grid, 3, 72)).toBe(''); // desc 项后空一行
    expect(readRow(grid, 4, 72)).toContain('2. ＋ 自定义网关'); // 无 desc 不占次行
    expect(readRow(grid, 5, 72)).toContain('分桶');
  });

  it('esc 回 WIZARD_BACK（R193 逐级返回——翻既有「esc 取消回 undefined」锁）；q 双轨同收回 undefined（key 轨 + kitty text 轨）', async () => {
    const a = makePanel();
    const pa = a.panel.select(SELECT_REQ);
    a.panel.handleEvent(k('escape'));
    await expect(pa).resolves.toBe(WIZARD_BACK); // 修前红锚：undefined

    const b = makePanel();
    const pb = b.panel.select(SELECT_REQ);
    b.panel.handleEvent(k('q'));
    await expect(pb).resolves.toBeUndefined();

    const c = makePanel();
    const pc = c.panel.select(SELECT_REQ);
    c.panel.handleEvent(t('q'));
    await expect(pc).resolves.toBeUndefined();
  });

  it('Ctrl+C 退出向导回原会话不打断（R26 选择器族——退出选择器回原会话、不打断在飞 run（codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且留屏）——撤悬题 + 闭锁收屏，流程侧按取消收场）；Ctrl+D 撤题 + 退出柄', async () => {
    const a = makePanel();
    const pa = a.panel.select(SELECT_REQ); // 悬题——Ctrl+C 撤题（undefined 形）
    a.panel.handleEvent(k('c', { ctrl: true }));
    await expect(pa).resolves.toBeUndefined();
    expect(a.onExit).toHaveBeenCalledTimes(1);
    expect(a.onInterrupt).not.toHaveBeenCalled();
    expect(a.onQuit).not.toHaveBeenCalled(); // 不退进程

    const b = makePanel();
    const pb = b.panel.select(SELECT_REQ);
    b.panel.handleEvent(k('d', { ctrl: true }));
    expect(b.onExit).toHaveBeenCalled();
    expect(b.onQuit).toHaveBeenCalled();
    await expect(pb).resolves.toBeUndefined();
  });
});

describe('multiselect 相（v2——模型清单勾选）', () => {
  const MULTI_REQ = {
    title: '勾选该渠道要用的模型',
    items: [
      { id: 'gw-large', label: 'gw-large' },
      { id: 'gw-small', label: 'gw-small' },
      { id: 'gw-mini', label: 'gw-mini' },
    ],
    note: '空格勾选 · 全不选 = 转手填',
  } as const;

  it('空格双轨勾选（key 轨 space 命名形/字符形）+ ◉/○ 标记对生渲染', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect(MULTI_REQ);
    panel.handleEvent(k('space')); // 光标在 gw-large——key 轨命名形勾选
    panel.handleEvent(k('down'));
    panel.handleEvent(k(' ')); // key 轨字符形勾 gw-small（引擎双形防御）
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toContain('◉ gw-large'); // 勾选留痕（光标已下移）
    expect(readRow(grid, 2, 72)).toContain('› ◉ gw-small'); // 光标 + 勾选同帧
    expect(readRow(grid, 3, 72)).toContain('○ gw-mini'); // 未勾标记对生
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual(['gw-large', 'gw-small']);
  });

  it('kitty text 轨空格同判（打字轨勾选——market-picker 双轨同形）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect(MULTI_REQ);
    panel.handleEvent(k('down'));
    panel.handleEvent(t(' ')); // text 轨空格勾 gw-small
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual(['gw-small']);
  });

  it('enter 回 items 序保序清单（勾选序无关——Set 无序，呈现序即回值序）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect(MULTI_REQ);
    panel.handleEvent(k('down'));
    panel.handleEvent(k('down'));
    panel.handleEvent(k('space')); // 先勾尾项 gw-mini
    panel.handleEvent(k('up'));
    panel.handleEvent(k('up'));
    panel.handleEvent(k('space')); // 后勾首项 gw-large
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual(['gw-large', 'gw-mini']); // items 序非勾选序
  });

  it('空清单合法（直接 enter 回 []——流程侧解释转手填）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect(MULTI_REQ);
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual([]);
  });

  it('preselect 预选集（编辑重入勾选初始态）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect({ ...MULTI_REQ, preselect: ['gw-mini'] });
    const grid = paint(panel);
    expect(readRow(grid, 3, 72)).toContain('◉ gw-mini'); // 初始态即勾选渲染
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual(['gw-mini']);
  });

  it('空格再按撤销勾选（Set 增删幂等）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect(MULTI_REQ);
    panel.handleEvent(k('space'));
    panel.handleEvent(k('space')); // 再按撤销
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual([]);
  });

  it('esc 回 WIZARD_BACK（R193）；q 取消回 undefined（key 轨 + kitty text 轨）', async () => {
    const a = makePanel();
    const pa = a.panel.multiselect(MULTI_REQ);
    a.panel.handleEvent(k('escape'));
    await expect(pa).resolves.toBe(WIZARD_BACK); // R193 逐级返回（翻既有 undefined 锁）

    const b = makePanel();
    const pb = b.panel.multiselect(MULTI_REQ);
    b.panel.handleEvent(k('q'));
    await expect(pb).resolves.toBeUndefined();

    const c = makePanel();
    const pc = c.panel.multiselect(MULTI_REQ);
    c.panel.handleEvent(t('q'));
    await expect(pc).resolves.toBeUndefined();
  });
});

describe('text 相（key 录入——全明文翻裁 2026-09-28）', () => {
  const TEXT_REQ = { title: 'anthropic API key', hint: '整行粘贴可带前缀' } as const;

  it('明文回显（全明文翻裁锁——v1 掩码 ● 相退役，帧即所录）', async () => {
    const { panel } = makePanel();
    const pending = panel.text(TEXT_REQ);
    panel.handleEvent(t('sk-secret-value'));
    const grid = paint(panel);
    const frame = [1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('sk-secret-value'); // 明文入帧（人面所见即所录——用户拍板翻裁）
    expect(frame).not.toContain('●'); // 掩码符退役（修前红：v1 此帧为 ● 重复）
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('sk-secret-value');
  });

  it('普通文本同律原文呈现', async () => {
    const { panel } = makePanel();
    const pending = panel.text({ title: 'provider id' });
    panel.handleEvent(t('my-gateway'));
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toContain('my-gateway_');
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('my-gateway');
  });

  it('字母 q 是内容非捷键（key 轨 + text 轨双收）', async () => {
    const { panel } = makePanel();
    const pending = panel.text(TEXT_REQ);
    panel.handleEvent(k('q'));
    panel.handleEvent(t('ue'));
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('que');
  });

  it('backspace 删尾（代理对整字删）', async () => {
    const { panel } = makePanel();
    const pending = panel.text({ title: 'x' });
    panel.handleEvent(t('ab'));
    panel.handleEvent(k('backspace'));
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('a');
  });

  it('粘贴整段追加（paste 轨剥尾换行）', async () => {
    const { panel } = makePanel();
    const pending = panel.text(TEXT_REQ);
    panel.handleEvent({ kind: 'paste', text: 'export K=sk-p\n' });
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('export K=sk-p');
  });

  it('粘贴内嵌换行全剥（#22——单行字段无换行语义；修前红：仅剥尾换行，内嵌 \\n 入值所见≠所录）', async () => {
    const a = makePanel();
    const pa = a.panel.text(TEXT_REQ);
    a.panel.handleEvent({ kind: 'paste', text: 'sk-1\nsk-2' }); // 内嵌 \n——修前入 buffer
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('sk-1sk-2'); // 无 \n（回显与存值同源）

    // CRLF 形同律（Windows 复制整段）
    const b = makePanel();
    const pb = b.panel.text(TEXT_REQ);
    b.panel.handleEvent({ kind: 'paste', text: 'sk-a\r\nsk-b\r\n' });
    b.panel.handleEvent(k('enter'));
    await expect(pb).resolves.toBe('sk-ask-b');
  });

  it('粘贴控制字节消毒（挖掘 34 轮——修前红：只剥 \\r\\n，ESC 序列/BEL 等 C0 原样入 buffer：回显伪残留（cell 零控制字节律跳 ESC、载荷照落屏——所见≠所录）+ 落库值不可见污染）', async () => {
    // 剪贴残留形：从含 SGR 残留的终端日志复制 key——ESC[31m 载荷 + BEL
    const a = makePanel();
    const pa = a.panel.text(TEXT_REQ);
    a.panel.handleEvent({ kind: 'paste', text: 'sk-\u001b[31mkey\u0007tail' });
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('sk-keytail'); // 修前红：'sk-\u001b[31mkey\u0007tail'（原始控制字节入值）

    // tab 展开两空格——值域消毒（R121 后显示面缺省保留 tab，输入值归一仍显式 2：落库值不含制表符）
    const b = makePanel();
    const pb = b.panel.text(TEXT_REQ);
    b.panel.handleEvent({ kind: 'paste', text: 'sk-a\tb' });
    b.panel.handleEvent(k('enter'));
    await expect(pb).resolves.toBe('sk-a  b');
  });

  it('ime 轨提交相收字（修前红：kind ime 落不到 text/paste 分支被终局吞——组字期输入全丢）+ 预编辑增量零动作不双写', async () => {
    // 编辑器轨道消费先例 editor.ts:122 case 'ime'：committed=true 才落正文。
    // 本面板同律：提交相声同 text 处理；预编辑增量（committed=false）零动作
    // （面板无预编辑呈现面——增量入 buffer 会在提交相双写）
    const a = makePanel();
    const pa = a.panel.text(TEXT_REQ);
    a.panel.handleEvent(ime('北', false)); // 组字预编辑增量——不落录入值
    let grid = paint(a.panel);
    expect(readRow(grid, 1, 72)).toBe('_'); // buffer 仍空（光标位独占行）
    a.panel.handleEvent(ime('北京', false)); // 增量更替（前缀增长）
    a.panel.handleEvent(ime('北京', true)); // 组字提交——整词落录入值
    grid = paint(a.panel);
    expect(readRow(grid, 1, 72)).toContain('北京_');
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('北京'); // 修前红位：ime 被吞 → ''（非 '北京'）
  });

  it('preview 行呈现（当前值完整显示——全明文同律）', () => {
    const { panel } = makePanel();
    void panel.text({ ...TEXT_REQ, preview: 'sk-old-value-9999' });
    const grid = paint(panel);
    expect(readRow(grid, 2, 72)).toContain('sk-old-value-9999');
  });

  it('esc 回 WIZARD_BACK（R193——翻既有 undefined 锁）', async () => {
    const { panel } = makePanel();
    const pending = panel.text(TEXT_REQ);
    panel.handleEvent(k('escape'));
    await expect(pending).resolves.toBe(WIZARD_BACK);
  });

  it('Ctrl+D 有文不退（主屏空框闸让路同律——修前红：无条件退出）——悬题仍在、缓冲不清', async () => {
    const a = makePanel();
    const pa = a.panel.text(TEXT_REQ);
    a.panel.handleEvent(t('sk-live'));
    a.panel.handleEvent(k('d', { ctrl: true })); // 录入有文——仅不退（不发明「首按清缓冲」）
    expect(a.onExit).not.toHaveBeenCalled();
    expect(a.onQuit).not.toHaveBeenCalled();
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('sk-live'); // 悬题未被 Ctrl+D 撤——录入照常回值
  });

  it('Ctrl+D 空缓冲照常退出（逃生舱不锁死——修后锁：清空后退出路恒在）', async () => {
    const b = makePanel();
    const pb = b.panel.text(TEXT_REQ);
    b.panel.handleEvent(t('x'));
    b.panel.handleEvent(k('backspace')); // 清空缓冲
    b.panel.handleEvent(k('d', { ctrl: true }));
    expect(b.onExit).toHaveBeenCalled();
    expect(b.onQuit).toHaveBeenCalled();
    await expect(pb).resolves.toBeUndefined();
  });
});

describe('confirm 相', () => {
  it('y/n 直答（双轨）', async () => {
    const a = makePanel();
    const pa = a.panel.confirm({ title: '写?', defaultYes: false });
    a.panel.handleEvent(k('y'));
    await expect(pa).resolves.toBe(true);

    const b = makePanel();
    const pb = b.panel.confirm({ title: '写?', defaultYes: true });
    b.panel.handleEvent(t('n'));
    await expect(pb).resolves.toBe(false);
  });

  it('enter 取当前态（初始 = 缺省）', async () => {
    const { panel } = makePanel();
    const pending = panel.confirm({ title: '验证?', defaultYes: false });
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe(false);
  });

  it('←/→ 退役零动作（UX 对标批——箭头定向赋值自创形退役；吞键不改默认，enter 仍取缺省）', async () => {
    const { panel } = makePanel();
    const pending = panel.confirm({ title: '验证?', defaultYes: false });
    panel.handleEvent(k('left'));
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe(false); // 修前红锚：← 切换态被 enter 结算为 true（箭头轨退役后恒取缺省）
  });

  it('esc 回 WIZARD_BACK（R193 r-091 翻档——confirm 形 esc = 返回上一级，非 undefined 中止；y/n/enter 维持）', async () => {
    const { panel } = makePanel();
    const pending = panel.confirm({ title: '写?', defaultYes: true });
    panel.handleEvent(k('escape'));
    await expect(pending).resolves.toBe(WIZARD_BACK);
  });

  it('q 双轨同收取消（#23——kitty text 轨 q 与 key 轨 q/esc 同律；修前红：text 轨 q 被吞悬置）', async () => {
    // key 轨 q（既有面——绿锁防回退）
    const a = makePanel();
    const pa = a.panel.confirm({ title: '写?', defaultYes: true });
    a.panel.handleEvent(k('q'));
    await expect(pa).resolves.toBeUndefined();

    // kitty text 轨 q（#23 修——与 select/multiselect 两键轨同收对齐）
    const b = makePanel();
    const pb = b.panel.confirm({ title: '写?', defaultYes: true });
    b.panel.handleEvent(t('q'));
    expect(await settleState(pb)).toBe('fulfilled'); // 修前红锚：q 被吞永 pending
    await expect(pb).resolves.toBeUndefined();
  });

  it('lines 附呈行（v2 全值回执位——confirm 前直呈所录值，明文翻裁同律）', () => {
    const { panel } = makePanel();
    void panel.confirm({
      title: '保存自定义渠道？',
      lines: ['渠道：my-gateway', 'key：sk-live-1234', '模型：gw-large, gw-small'],
      defaultYes: true,
    });
    const grid = paint(panel);
    expect(readRow(grid, 2, 72)).toContain('my-gateway');
    expect(readRow(grid, 3, 72)).toContain('sk-live-1234'); // key 全值入帧（掩码符退役同律）
    expect(readRow(grid, 4, 72)).toContain('gw-large, gw-small');
    expect(readRow(grid, 5, 72)).toContain('Y 是 / n 否'); // 附呈行不挤选择行（默认大写前置——UX 对标批形）
  });

  it('呈现恒随 defaultYes（UX 对标批——箭头切换轨退役后屏示静态；默认项大写前置）', () => {
    // defaultYes:true → Y 大写前置 + 括注 enter = 是；箭头键零动作不改呈现
    const a = makePanel();
    void a.panel.confirm({ title: '验证?', defaultYes: true });
    a.panel.handleEvent(k('right'));
    const gridA = paint(a.panel);
    expect(readRow(gridA, 2, 72)).toContain('Y 是 / n 否');
    expect(readRow(gridA, 2, 72)).toContain('enter = 是');

    // 对称向：defaultYes:false → N 大写 + enter = 否
    const b = makePanel();
    void b.panel.confirm({ title: '验证?', defaultYes: false });
    b.panel.handleEvent(k('left'));
    const gridB = paint(b.panel);
    expect(readRow(gridB, 2, 72)).toContain('y 是 / N 否');
    expect(readRow(gridB, 2, 72)).toContain('enter = 否');
  });
});

describe('outro / static 相与退出闭锁', () => {
  it('outro 任意键收屏（resolve + onExit）', async () => {
    const { panel, onExit } = makePanel();
    const pending = panel.outro('配置完成', ['已录入凭证 host/anthropic']);
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toContain('已录入凭证');
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBeUndefined();
    expect(onExit).toHaveBeenCalled();
  });

  it('退出闭锁后 prompter 法即时回值（流程自然收场）', async () => {
    const { panel } = makePanel();
    void panel.outro('配置完成', []);
    panel.handleEvent(k('enter')); // 收屏终局
    await expect(panel.select({ title: 'x', items: [{ id: 'a', label: 'a' }] })).resolves.toBeUndefined();
    await expect(panel.text({ title: 'x' })).resolves.toBeUndefined();
    await expect(panel.confirm({ title: 'x', defaultYes: true })).resolves.toBeUndefined();
    await expect(panel.outro('x', [])).resolves.toBeUndefined();
  });

  it('intro 非阻塞——static 相渲染行集', () => {
    const { panel } = makePanel();
    panel.intro('模型凭证配置向导', ['三步轻向导']);
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).toContain('配置向导');
    expect(readRow(grid, 1, 72)).toContain('三步轻向导');
  });
});

describe('外部收屏路（OverlayContent onClosed——AltScreenHost.close 单源调）', () => {
  /** 悬挂 promise 判据（悬挂 promise 测试律——断言 settle 形而非 await 挂死） */
  async function settleForm(p: Promise<unknown>): Promise<'pending' | 'fulfilled' | 'rejected'> {
    const state = { s: 'pending' as 'pending' | 'fulfilled' | 'rejected' };
    void p.then(
      () => {
        state.s = 'fulfilled';
      },
      () => {
        state.s = 'rejected';
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 0)); // 宏任务一拍让 then 链跑
    return state.s;
  }

  /** 主屏假件（AltScreenPrimary 窄介面最小替身——挂起/复起纯记账） */
  class FakePrimary implements AltScreenPrimary {
    state: 'idle' | 'running' | 'suspended' | 'disposed' = 'idle';
    get lifecycle(): 'idle' | 'running' | 'suspended' | 'disposed' {
      return this.state;
    }
    suspendMain(): void {
      this.state = 'suspended';
    }
    resumeMain(): void {
      this.state = 'running';
    }
  }

  /** 副屏宿主 rig：共享 MemoryTerminalIO + 主屏假件（open 前置 running 态） */
  function altRig() {
    const io = new MemoryTerminalIO(40, 6);
    const primary = new FakePrimary();
    primary.state = 'running';
    const host = new AltScreenHost(primary, io);
    return { io, primary, host };
  }

  it('closeAlt 直调后悬题 settle（undefined 形）——修前永 pending（悬垂泄漏）', async () => {
    const { host } = altRig();
    const { panel } = makePanel();
    const handle = host.open(panel);
    expect(handle).not.toBeNull();
    const pending = panel.select({
      title: '选择模型 provider',
      items: [
        { id: 'anthropic', label: 'anthropic' },
        { id: 'openai', label: 'openai' },
      ],
    });
    expect(await settleForm(pending)).toBe('pending'); // 悬置基线（close 前）
    handle!.close(); // 外部收屏路（ask 收屏扇出 / collapseAltScreen 同一 handle.close）
    expect(await settleForm(pending)).toBe('fulfilled'); // 修前红锚：外部收屏后永 pending
    await expect(pending).resolves.toBeUndefined(); // 取消形——流程侧 abortOut 诚实收场
  });

  it('外部收屏后闭锁——后续 prompter 法即时回值（流程自然收场）', async () => {
    const { host } = altRig();
    const { panel } = makePanel();
    const handle = host.open(panel);
    expect(handle).not.toBeNull();
    handle!.close();
    await expect(panel.select({ title: 'x', items: [{ id: 'a', label: 'a' }] })).resolves.toBeUndefined();
    await expect(panel.text({ title: 'x' })).resolves.toBeUndefined();
    await expect(panel.confirm({ title: 'x', defaultYes: true })).resolves.toBeUndefined();
    await expect(panel.outro('x', [])).resolves.toBeUndefined();
  });
});

describe('滚轮消费（C5——相态机内分派）', () => {
  /** mouse 滚轮事件夹具 */
  const wheel = (dir: 'wheel-up' | 'wheel-down'): MouseEvent => ({
    kind: 'mouse',
    phase: 'press',
    button: dir,
    col: 0,
    row: 1,
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
  });

  it('select 相滚清单（±3 行光标路——经既有夹取；修前红：wheel 零动作）', async () => {
    const { panel } = makePanel();
    const pending = panel.select({
      title: '选择模型 provider',
      items: [
        { id: 'anthropic', label: 'anthropic' },
        { id: 'openai', label: 'openai' },
        { id: '__manual_provider__', label: '✎ 手录自定义 provider id' },
      ],
    });
    panel.handleEvent(wheel('wheel-down')); // ±3 夹取到尾项（3 条表）
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('__manual_provider__');
  });

  it('multiselect 相滚清单（与 select 同路 ±3 夹取——v2 相并入滚轮分派）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect({
      title: '勾选模型',
      items: [
        { id: 'm1', label: 'm1' },
        { id: 'm2', label: 'm2' },
        { id: 'm3', label: 'm3' },
        { id: 'm4', label: 'm4' },
      ],
    });
    panel.handleEvent(wheel('wheel-down')); // +3 夹取到尾项 m4
    panel.handleEvent(k('space')); // 滚轮移位后光标位勾选
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual(['m4']);
  });

  it('text 相滚轮零动作（录入态滚动无义——缓冲不受扰）+ confirm 相零动作', async () => {
    const a = makePanel();
    const pa = a.panel.text({ title: 'provider id' });
    a.panel.handleEvent(t('ab'));
    a.panel.handleEvent(wheel('wheel-down'));
    a.panel.handleEvent(wheel('wheel-up'));
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('ab'); // 缓冲原样——滚轮零扰动

    const b = makePanel();
    const pb = b.panel.confirm({ title: '验证?', defaultYes: true });
    b.panel.handleEvent(wheel('wheel-up')); // 确认态零动作（yes 态不被滚轮改写）
    b.panel.handleEvent(k('enter'));
    await expect(pb).resolves.toBe(true);
  });
});

describe('busy 相（R-3 忙等指示——非阻塞 + 幂等清除）', () => {
  it('busy 呈现 ⏳ 行非阻塞（立即返回清除函数）+ repaint 触发', () => {
    const { panel, requestRepaint } = makePanel();
    const clear = panel.busy('正在拉取模型清单...');
    expect(typeof clear).toBe('function');
    expect(requestRepaint).toHaveBeenCalled(); // 呈现即重绘
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).toContain('⏳ 正在拉取模型清单...'); // 头行位（⚙ 前缀 + 忙行）
    // 非阻塞证明：busy 相上叠 select——相被下一步立即接管（无悬置）
    const pending = panel.select({ title: '选模型', items: [{ id: 'm1', label: 'm1' }] });
    panel.handleEvent(k('enter'));
    return expect(pending).resolves.toBe('m1');
  });

  it('清除函数幂等（二次调零副作用）+ 清后空 static 相', () => {
    const { panel, requestRepaint } = makePanel();
    const clear = panel.busy('正在探测 my-gw…');
    requestRepaint.mockClear();
    clear();
    expect(requestRepaint).toHaveBeenCalledTimes(1); // 清除即一次重绘
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).not.toContain('⏳'); // 头行清回常驻前缀——忙行不再呈
    requestRepaint.mockClear();
    clear(); // 二次调：幂等零副作用
    expect(requestRepaint).not.toHaveBeenCalled();
  });

  it('退出闭锁后 busy no-op + 迟到清除函数 no-op（exited 短路）', async () => {
    const { panel, requestRepaint } = makePanel();
    // 引导退出：text 相 Ctrl+D 撤题（既有退出路）
    const pending = panel.text({ title: '任意步' });
    panel.handleEvent(k('d', { ctrl: true }));
    await expect(pending).resolves.toBeUndefined();
    requestRepaint.mockClear();
    const clear = panel.busy('迟到的忙行');
    expect(requestRepaint).not.toHaveBeenCalled(); // exited：不呈现不重绘
    clear(); // 迟到清除：同样 no-op 不炸
    expect(requestRepaint).not.toHaveBeenCalled();
  });
});

describe('视口窗口化物理行预算（#21——desc 次行在场条目占 2 物理行）', () => {
  /** 定高渲染帧（区域高约束构行预算窗口——不按 measure 满高；宽 72 同 paint） */
  function paintFixed(panel: SetupWizardPanel, height: number, width = 72): CellGrid {
    const grid = new CellGrid(width, height);
    panel.render(grid, { row: 0, col: 0, width, height });
    return grid;
  }

  /** 4 条目全带 desc（每条目 2 物理行——分桶官方桶全带 baseUrl desc 主路径形） */
  const DESC_ITEMS = [
    { id: 'gw-a', label: '渠道 A', desc: 'https://a.example.com/v1' },
    { id: 'gw-b', label: '渠道 B', desc: 'https://b.example.com/v1' },
    { id: 'gw-c', label: '渠道 C', desc: 'https://c.example.com/v1' },
    { id: 'gw-d', label: '渠道 D', desc: 'https://d.example.com/v1' },
  ] as const;

  it('select：区域高 5（行预算 3）光标到底——尾条目 label 可见（修前红：条目数当行数，尾条目滚出屏不可见）；R193 紧凑版：desc 让位', () => {
    const { panel } = makePanel();
    void panel.select({ title: '选择模型渠道', items: [...DESC_ITEMS] });
    panel.handleEvent(k('down'));
    panel.handleEvent(k('down'));
    panel.handleEvent(k('down')); // 光标到尾条目 gw-d
    const grid = paintFixed(panel, 5); // 头行 + 3 内容行 + 键面行 = 行预算 3
    const frame = [1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('› 4. 渠道 D'); // 光标尾条目 label 入帧（紧凑版编号前缀）
    expect(frame).not.toContain('https://d.example.com/v1'); // R193：高不足自动退紧凑版——desc 缺席
  });

  it('select：「＋ 新建」尾条目可达（大量 desc 条目后 end 到底——修前红：尾段条目视觉不可达；R193 紧凑版 desc 让位）', () => {
    const { panel } = makePanel();
    const items = [
      { id: 'ch-1', label: '渠道 1', desc: 'https://1.example.com/v1' },
      { id: 'ch-2', label: '渠道 2', desc: 'https://2.example.com/v1' },
      { id: 'ch-3', label: '渠道 3', desc: 'https://3.example.com/v1' },
      { id: 'ch-4', label: '渠道 4', desc: 'https://4.example.com/v1' },
      { id: 'ch-5', label: '渠道 5', desc: 'https://5.example.com/v1' },
      { id: 'ch-6', label: '渠道 6', desc: 'https://6.example.com/v1' },
      { id: '__new_custom__', label: '＋ 新建自定义渠道', desc: '手录网关与 key' },
    ];
    void panel.select({ title: '选择模型渠道', items });
    panel.handleEvent(k('end')); // 直达尾条目
    const grid = paintFixed(panel, 6); // 头行 + 4 内容行 + 键面行 = 行预算 4
    const frame = [1, 2, 3, 4].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('7. ＋ 新建自定义渠道'); // 尾条目可达（label 入帧——紧凑版编号）
    expect(frame).not.toContain('手录网关与 key'); // R193：预算不足退紧凑版——desc 缺席
  });

  it('multiselect：同律（共用 clampOffset——行预算窗口化两相一致；修前红同形）', () => {
    const { panel } = makePanel();
    void panel.multiselect({ title: '勾选该渠道要用的模型', items: [...DESC_ITEMS] });
    panel.handleEvent(k('down'));
    panel.handleEvent(k('down'));
    panel.handleEvent(k('down')); // 光标到尾条目 gw-d
    const grid = paintFixed(panel, 5); // 行预算 3
    const frame = [1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('› ○ 渠道 D'); // 光标尾条目（未勾标记）label 入帧
    expect(frame).toContain('https://d.example.com/v1'); // desc 次行同帧完整可见
  });

  it('无 desc 条目回退 1 行/条目（行预算窗口化对既有无 desc 选单零回退）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择模型 provider',
      items: [
        { id: 'p1', label: 'provider-1' },
        { id: 'p2', label: 'provider-2' },
        { id: 'p3', label: 'provider-3' },
      ],
    });
    const grid = paintFixed(panel, 5); // 行预算 3 恰容 3 条目
    const frame = [1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('provider-1');
    expect(frame).toContain('provider-3');
  });
});

describe('窄宽省略形收口（界面美化役 2026-10-01 ①——截断省略号全域统一律）', () => {
  /** 窄宽渲染帧（24 列——引导文本族普遍越帽的窄窗形） */
  function paintNarrow(panel: SetupWizardPanel, width = 24): CellGrid {
    return paint(panel, width);
  }

  it('select 相：头行/条目标签/desc 次行/尾注/键面底行全部 … 收口（修前红：硬切无记号）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择模型渠道',
      items: [{ id: 'a', label: '渠道'.repeat(10), desc: `https://${'a'.repeat(40)}.example.com/v1` }],
      note: '官方渠道 + 自定义渠道分桶',
    });
    const grid = paintNarrow(panel);
    const width = 24;
    const head = readRow(grid, 0, width);
    expect(head).toContain('⚙ 配置向导'); // 头部前缀保真（截断只咬尾部）
    expect(head.endsWith('…')).toBe(true); // 修前红锚：'选择模型渠道' 硬切无 …
    const label = readRow(grid, 1, width);
    expect(label.startsWith('› 1. 渠道')).toBe(true); // 光标 + 编号 + 首词保真
    expect(label.endsWith('…')).toBe(true);
    expect(readRow(grid, 2, width).endsWith('…')).toBe(true); // desc 次行同律
    expect(readRow(grid, 3, width)).toBe(''); // 项后空行（R193）
    expect(readRow(grid, 4, width).endsWith('…')).toBe(true); // 尾注同律
    expect(readRow(grid, 5, width).endsWith('…')).toBe(true); // 键面底行同律
  });

  it('text 相：录入回显超宽保尾截头（尾锚形——… 前缀记号 + 尾随 _ 光标恒可见；修前红：保头截尾把 _ 与尾段全截光，打字零可见反馈）', () => {
    const { panel } = makePanel();
    void panel.text({ title: 'anthropic API key' });
    panel.handleEvent(t('k-'.repeat(20)));
    const grid = paintNarrow(panel);
    const row = readRow(grid, 1, 24);
    expect(row.startsWith('…')).toBe(true); // 前缀省略号 = 截头记号（保尾形——被切可辨）
    expect(row.endsWith('_')).toBe(true); // 修前红锚：尾随光标位被保头截尾吞掉
    expect(row).toBe(`…${'k-'.repeat(11)}_`); // 预算恰满：'…' 1 列 + 尾段 23 列（最新录入保真入帧）
  });

  it('宽窗适装位零扰动（… 只在超帽时出现——适装帧与修前逐字相同）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选渠道',
      items: [{ id: 'a', label: '渠道甲' }],
      note: '短尾注',
    });
    const grid = paintNarrow(panel);
    const width = 24;
    expect(readRow(grid, 1, width)).toBe('› 1. 渠道甲'); // 适装位无 …（无 desc——尾注紧随条目行）
    expect(readRow(grid, 2, width)).toBe('短尾注');
  });
});

describe('滚动溢出指示（窗上/下方被裁条目计数入键面行——用户真机反馈「光标看不到还有多少」）', () => {
  /** 定高渲染帧（同 #21 段 paintFixed 形） */
  function paintFixed(panel: SetupWizardPanel, height: number, width = 72): CellGrid {
    const grid = new CellGrid(width, height);
    panel.render(grid, { row: 0, col: 0, width, height });
    return grid;
  }

  /** 20 条目全带 desc（行预算 4 = 2 条目/窗——远超视口的真实长清单形） */
  const LONG_ITEMS = Array.from({ length: 20 }, (_, i) => ({
    id: `ch-${i + 1}`,
    label: `渠道 ${i + 1}`,
    desc: `https://${i + 1}.example.com/v1`,
  }));

  it('select：窗下溢出计数入键面行（初始帧「↓16 项」；到底帧「↑16 项」无↓——修前红：键面行恒静态无计数；R193 紧凑版 1 行/条目）', () => {
    const { panel } = makePanel();
    void panel.select({ title: '选择模型渠道', items: LONG_ITEMS });
    const first = paintFixed(panel, 6); // 头 1 + 内容 4（紧凑版 =4 条目）+ 键面 1
    const firstHint = readRow(first, 5, 72);
    expect(firstHint).toContain('↓16 项'); // 窗下还有 16 条目被裁
    expect(firstHint).not.toMatch(/↑\d+ 项/); // 窗上无溢出（首帧窗在条目 0）
    // 连按 down 到底（19 次）——窗口随滚，尾窗=条目 16..19，上方 16 条被裁
    for (let i = 0; i < 19; i++) panel.handleEvent(k('down'));
    const last = paintFixed(panel, 6);
    const lastHint = readRow(last, 5, 72);
    expect(lastHint).toContain('↑16 项');
    expect(lastHint).not.toMatch(/↓\d+ 项/); // 到底无窗下溢出
  });

  it('select：逐键光标条目恒在帧内（用户操作序列——20 条连续 down 每帧光标 label 可见；#21 行为扩展锁）', () => {
    const { panel } = makePanel();
    void panel.select({ title: '选择模型渠道', items: LONG_ITEMS });
    for (let step = 1; step <= 19; step++) {
      panel.handleEvent(k('down'));
      const grid = paintFixed(panel, 6); // 行预算 4
      const frame = [1, 2, 3, 4].map((row) => readRow(grid, row, 72)).join('\n');
      expect(frame).toContain(`› ${step + 1}. 渠道 ${step + 1}`); // 每步光标条目 label 恒可见（R193 编号前缀）
    }
  });

  it('multiselect：同律（键面行含窗下溢出计数；修前红同形）', () => {
    const { panel } = makePanel();
    void panel.multiselect({ title: '勾选要用的模型', items: LONG_ITEMS });
    const grid = paintFixed(panel, 6); // 行预算 4 = 2 条目
    expect(readRow(grid, 5, 72)).toContain('↓18 项');
  });

  it('全清单入窗零指示（短清单键面行不掺溢出计数）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择 provider',
      items: [
        { id: 'p1', label: 'provider-1' },
        { id: 'p2', label: 'provider-2' },
      ],
    });
    const grid = paintFixed(panel, 6);
    const hint = readRow(grid, 5, 72);
    expect(hint).not.toContain('项');
    expect(hint).toContain('↑↓ 移动');
  });
});

/* ---------------- 3a R94：向导激活键守卫（onboarding OB-03 同件） ---------------- */

describe('SetupWizardPanel 激活键守卫（3a R94 / OB-03——repeat 相不结算 + 1s 回退窗）', () => {
  it('repeat 相 enter 不结算；press enter → repeat enter 序列只结算一次（修前红）', async () => {
    const { panel } = makePanel();
    const p1 = panel.select({
      title: '第一问',
      items: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
    });
    // 独立 repeat 相 enter 不结算
    panel.handleEvent(k('enter', { phase: 'repeat' }));
    expect(await settleState(p1)).toBe('pending');
    // press enter 正常结算第一问
    panel.handleEvent(k('enter', { phase: 'press' }));
    await expect(p1).resolves.toBe('a');
    // 紧接第二问 confirm：立即 repeat enter 与 1s 内 press enter 均被守卫吞
    const p2 = panel.confirm({ title: '第二问确认', defaultYes: true });
    panel.handleEvent(k('enter', { phase: 'repeat' }));
    expect(await settleState(p2)).toBe('pending');
    panel.handleEvent(k('enter', { phase: 'press' }));
    expect(await settleState(p2)).toBe('pending');
    // release 清守卫后，新 press enter 正常结算
    panel.handleEvent(k('enter', { phase: 'release' }));
    panel.handleEvent(k('enter', { phase: 'press' }));
    await expect(p2).resolves.toBe(true);
  });

  it('丙 B1（d）：text 相 enter 结算与 confirm 相 y/n/escape（key + text 轨）结算均武装 1s 守卫', async () => {
    const { panel } = makePanel();
    // 1. text 相 enter 结算 → 紧接 confirm 1s 内连发 enter 被守卫吞
    const pt = panel.text({ title: '输入' });
    panel.handleEvent(t('ok'));
    panel.handleEvent(k('enter'));
    await expect(pt).resolves.toBe('ok');
    const pc1 = panel.confirm({ title: '确认一', defaultYes: true });
    panel.handleEvent(k('enter'));
    expect(await settleState(pc1)).toBe('pending'); // 修前红：text 相未武装，confirm 立即结算
    // 用 key 轨 'y' 结算 confirm一（他键即解守卫）→ 紧接 confirm二 1s 内连发 'y'（含 text 轨）被吞
    panel.handleEvent(k('y'));
    await expect(pc1).resolves.toBe(true);
    const pc2 = panel.confirm({ title: '确认二', defaultYes: false });
    panel.handleEvent(k('y'));
    expect(await settleState(pc2)).toBe('pending');
    panel.handleEvent(t('y'));
    expect(await settleState(pc2)).toBe('pending');
    // 用 text 轨 'n' 结算 confirm二 → 紧接 confirm三 1s 内连发 text 'n' 被吞
    panel.handleEvent(t('n'));
    await expect(pc2).resolves.toBe(false);
    const pc3 = panel.confirm({ title: '确认三', defaultYes: true });
    panel.handleEvent(t('n'));
    expect(await settleState(pc3)).toBe('pending');
    // 用 escape 结算 confirm三 → 紧接 confirm四 1s 内连发 escape 被吞
    panel.handleEvent(k('escape'));
    await expect(pc3).resolves.toBe(WIZARD_BACK); // R193：esc 结算 = 返回上一级（守卫同武装）
    const pc4 = panel.confirm({ title: '确认四', defaultYes: true });
    panel.handleEvent(k('escape'));
    expect(await settleState(pc4)).toBe('pending');
    panel.handleEvent(k('escape', { phase: 'release' }));
    panel.handleEvent(k('escape'));
    await expect(pc4).resolves.toBe(WIZARD_BACK);
    // confirm('y') 紧接 text 录入相：1s 内输入 "yes\r" 首字 'y' 不被守卫误吞
    const pc5 = panel.confirm({ title: '确认五', defaultYes: true });
    panel.handleEvent(k('escape', { phase: 'release' }));
    panel.handleEvent(t('y'));
    await expect(pc5).resolves.toBe(true);
    const pt2 = panel.text({ title: '录入' });
    panel.handleEvent(t('y'));
    panel.handleEvent(t('e'));
    panel.handleEvent(t('s'));
    panel.handleEvent(k('enter'));
    await expect(pt2).resolves.toBe('yes');
  });

  it('丙 M3（R157）：select 与 multiselect 相消费 listActionOf（ctrl+n/ctrl+p/ctrl+j/ctrl+k/j/k）', async () => {
    const { panel } = makePanel();
    const ps = panel.select({
      title: '单选',
      items: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
    });
    panel.handleEvent(k('n', { ctrl: true })); // → b
    panel.handleEvent(k('j')); // → c
    panel.handleEvent(k('p', { ctrl: true })); // → b
    panel.handleEvent(k('enter'));
    await expect(ps).resolves.toBe('b');

    const pm = panel.multiselect({
      title: '多选',
      items: [
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
        { id: 'z', label: 'Z' },
      ],
    });
    panel.handleEvent(k('enter', { phase: 'release' }));
    panel.handleEvent(k('j', { ctrl: true })); // → y
    panel.handleEvent(k('n', { ctrl: true })); // → z
    panel.handleEvent(k('k', { ctrl: true })); // → y
    panel.handleEvent(k('space')); // 勾选 y
    panel.handleEvent(k('enter'));
    await expect(pm).resolves.toEqual(['y']);
  });

  it('【二轮甲 #4 修前红】R94/OB-03：select / multiselect 相经 escape / q 取消结算同样武装 1s 守卫，防穿透下一级菜单', async () => {
    const { panel } = makePanel();
    // select 按 escape 取消 → 紧接下一级 select 再收 escape 必须被守卫吞掉不结算
    const p1 = panel.select({ title: '选 1', items: [{ id: 'a', label: 'A' }] });
    panel.handleEvent(k('escape'));
    await expect(p1).resolves.toBe(WIZARD_BACK); // R193：esc 逐级返回（守卫同武装）
    const p2 = panel.select({ title: '选 2', items: [{ id: 'b', label: 'B' }] });
    panel.handleEvent(k('escape'));
    expect(await settleState(p2)).toBe('pending');
    panel.handleEvent(k('escape', { phase: 'release' }));
    panel.handleEvent(k('escape'));
    await expect(p2).resolves.toBe(WIZARD_BACK);

    // multiselect text 轨 'q' 取消 → 紧接下一级 select 再收 'q' 必须被守卫吞掉不结算
    panel.handleEvent(k('escape', { phase: 'release' }));
    const pm1 = panel.multiselect({ title: '多选 1', items: [{ id: 'x', label: 'X' }] });
    panel.handleEvent(t('q'));
    await expect(pm1).resolves.toBeUndefined();
    const p3 = panel.select({ title: '选 3', items: [{ id: 'c', label: 'C' }] });
    panel.handleEvent(t('q'));
    expect(await settleState(p3)).toBe('pending');
    panel.handleEvent(k('q', { phase: 'release' }));
    panel.handleEvent(k('escape'));
    await expect(p3).resolves.toBe(WIZARD_BACK);
  });
});

/* ---------------- R193 导航键面定形（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注） ---------------- */

describe('R193 导航键面定形（select 相——环绕 / j·k / 数字直达 / 激活键守卫 / 编号与 description / 紧凑版 / 底行随层）', () => {
  /** 定高渲染帧（#21 段同形——区域高约束行预算窗口） */
  function paintFixed(panel: SetupWizardPanel, height: number, width = 72): CellGrid {
    const grid = new CellGrid(width, height);
    panel.render(grid, { row: 0, col: 0, width, height });
    return grid;
  }

  /** 末行读回（键面底行——paint() 有 4 行地板，底行 = 网格末行） */
  function lastRow(panel: SetupWizardPanel, width = 72): string {
    const grid = paint(panel, width);
    return readRow(grid, grid.rows - 1, width);
  }

  const ITEMS = [
    { id: 'a', label: '甲' },
    { id: 'b', label: '乙' },
    { id: 'c', label: '丙' },
  ];

  it('环绕：末项 ↓ 绕回首项、首项 ↑ 绕到末项（stepCursorWrap 单源——修前红：首末夹取）；大步（end/home/翻页）仍夹取', async () => {
    const a = makePanel();
    const pa = a.panel.select({ title: '选', items: ITEMS });
    a.panel.handleEvent(k('down'));
    a.panel.handleEvent(k('down'));
    a.panel.handleEvent(k('down')); // 末项再 ↓ → 绕回首项
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('a');
    const b = makePanel();
    const pb = b.panel.select({ title: '选', items: ITEMS });
    b.panel.handleEvent(k('up')); // 首项 ↑ → 绕到末项
    b.panel.handleEvent(k('enter'));
    await expect(pb).resolves.toBe('c');
    // 大步不环绕（夹取维持）：首项 page-up（整页 = 视口高 3）留首项——先 paint 定视口高
    const c = makePanel();
    const pc = c.panel.select({ title: '选', items: ITEMS });
    paint(c.panel);
    c.panel.handleEvent(k('pageup'));
    c.panel.handleEvent(k('enter'));
    await expect(pc).resolves.toBe('a');
  });

  it('k / j 移动（key 轨 listActionOf + kitty text 轨——R157 既有，基线锁防回退）', async () => {
    const a = makePanel();
    const pa = a.panel.select({ title: '选', items: ITEMS });
    a.panel.handleEvent(k('j')); // → 乙
    a.panel.handleEvent(k('j')); // → 丙
    a.panel.handleEvent(k('k')); // → 乙
    a.panel.handleEvent(k('enter'));
    await expect(pa).resolves.toBe('b');
    const b = makePanel();
    const pb = b.panel.select({ title: '选', items: ITEMS });
    b.panel.handleEvent(t('j'));
    b.panel.handleEvent(t('k'));
    b.panel.handleEvent(t('j'));
    b.panel.handleEvent(k('enter'));
    await expect(pb).resolves.toBe('b');
  });

  it('数字 1–9 即时激活：press 2 结算第二项；仅 Press 相（repeat 不结算）；越界 9 零动作不动光标（修前红：数字被吞）；kitty text 轨同收', async () => {
    const a = makePanel();
    const pa = a.panel.select({ title: '选', items: ITEMS });
    a.panel.handleEvent(k('2'));
    await expect(pa).resolves.toBe('b');
    const b = makePanel();
    const pb = b.panel.select({ title: '选', items: ITEMS });
    b.panel.handleEvent(k('2', { phase: 'repeat' })); // repeat 相不激活
    expect(await settleState(pb)).toBe('pending');
    b.panel.handleEvent(k('9')); // 越界忽略——悬置且光标不动
    expect(await settleState(pb)).toBe('pending');
    const grid = paint(b.panel);
    expect(readRow(grid, 1, 72)).toBe('› 1. 甲');
    expect(readRow(grid, 2, 72)).toBe('  2. 乙');
    b.panel.handleEvent(k('3'));
    await expect(pb).resolves.toBe('c');
    const c = makePanel();
    const pc = c.panel.select({ title: '选', items: ITEMS });
    c.panel.handleEvent(t('2'));
    await expect(pc).resolves.toBe('b');
  });

  it('数字 0 / 多位数字串不激活（仅 1–9 单键）', async () => {
    const a = makePanel();
    const pa = a.panel.select({ title: '选', items: ITEMS });
    a.panel.handleEvent(k('0'));
    a.panel.handleEvent(t('12'));
    expect(await settleState(pa)).toBe('pending');
    a.panel.handleEvent(k('1'));
    await expect(pa).resolves.toBe('a');
  });

  it('数字结算武装激活键守卫：结算后 1s 内同数字 press 吞、release 清后新 press 结算（修前红：数字结算未武装——穿透下一问误选）', async () => {
    const { panel } = makePanel();
    const p1 = panel.select({ title: '一', items: ITEMS });
    panel.handleEvent(k('2'));
    await expect(p1).resolves.toBe('b');
    const p2 = panel.select({ title: '二', items: ITEMS });
    panel.handleEvent(k('2'));
    expect(await settleState(p2)).toBe('pending'); // 1s 窗内同数字 press 被吞
    panel.handleEvent(k('2', { phase: 'release' }));
    panel.handleEvent(k('2'));
    await expect(p2).resolves.toBe('b');
  });

  it('multiselect 不加数字直达（数字零动作——规范「multiselect 不加」）', async () => {
    const { panel } = makePanel();
    const pending = panel.multiselect({ title: '多', items: ITEMS });
    panel.handleEvent(k('2'));
    panel.handleEvent(t('2'));
    expect(await settleState(pending)).toBe('pending');
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual([]);
  });

  it('宽裕版行集：description 行在头行下一行 + 块后空行；条目 `› 1. ` 编号前缀；desc 项后空一行；尾注随后', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择模型渠道',
      description: ['第一行说明', '第二行说明'],
      items: [
        { id: 'a', label: '甲', desc: '说明甲' },
        { id: 'b', label: '乙' },
      ],
      note: '尾注',
    });
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).toContain('⚙ 配置向导 · 选择模型渠道');
    expect(readRow(grid, 1, 72)).toBe('第一行说明'); // 头行下一行（修前红：description 字段不存在）
    expect(readRow(grid, 2, 72)).toBe('第二行说明');
    expect(grid.getCell(1, 0)?.style?.dim).toBe(true); // dim 呈
    expect(readRow(grid, 3, 72)).toBe(''); // 块后空行
    expect(readRow(grid, 4, 72)).toBe('› 1. 甲');
    expect(readRow(grid, 5, 72)).toBe('    说明甲');
    expect(readRow(grid, 6, 72)).toBe(''); // desc 项后空一行
    expect(readRow(grid, 7, 72)).toBe('  2. 乙');
    expect(readRow(grid, 8, 72)).toBe('尾注');
    expect(readRow(grid, 9, 72)).toContain('enter 选定');
  });

  it('高不足自动退紧凑版（三档）：预算恰容 label+desc → 保 desc 退空行；再不足 → 只留编号 label；desc 与溢出计数互斥在场', () => {
    const items = [
      { id: 'gw-a', label: '渠道 A', desc: 'https://a.example.com/v1' },
      { id: 'gw-b', label: '渠道 B', desc: 'https://b.example.com/v1' },
      { id: 'gw-c', label: '渠道 C', desc: 'https://c.example.com/v1' },
      { id: 'gw-d', label: '渠道 D', desc: 'https://d.example.com/v1' },
    ];
    // 中档：预算 8 容 4×(label+desc)——desc 在场、空行退
    const mid = makePanel();
    void mid.panel.select({ title: '选择模型渠道', items });
    const midGrid = paintFixed(mid.panel, 10); // 头 1 + 内容 8 + 键面 1
    expect(readRow(midGrid, 1, 72)).toBe('› 1. 渠道 A');
    expect(readRow(midGrid, 2, 72)).toContain('https://a.example.com/v1');
    expect(readRow(midGrid, 3, 72)).toBe('  2. 渠道 B'); // 空行退（紧随 desc）
    expect(readRow(midGrid, 8, 72)).toContain('https://d.example.com/v1');
    // 紧凑版：预算 3（区域高 5）——desc 缺席 + 溢出计数在场
    const compact = makePanel();
    void compact.panel.select({ title: '选择模型渠道', items });
    const grid = paintFixed(compact.panel, 5);
    const frame = [1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).not.toContain('https://'); // desc 缺席
    expect(frame).toContain('› 1. 渠道 A');
    expect(frame).toContain('  3. 渠道 C');
    expect(readRow(grid, 4, 72)).toContain('↓1 项'); // 溢出计数在场
  });

  it('description 块极小窗整块让位（预算容不下全部说明行 + 至少一条目行 → 省略说明保条目，不呈半截）', () => {
    const { panel } = makePanel();
    void panel.select({
      title: '选择模型渠道',
      description: ['说明一', '说明二'],
      items: [{ id: 'a', label: '甲' }],
    });
    const grid = paintFixed(panel, 4); // 头 1 + 内容 2 + 键面 1——容不下两行说明 + 条目
    const frame = [1, 2].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('› 1. 甲'); // 条目恒在
    expect(frame).not.toContain('说明'); // 说明整块省略（非半截）
    // 容得下（头 1 + 说明 2 + 空行 1 + 条目 1 + 键面 1 = 高 6）→ 说明在场
    const roomy = paintFixed(panel, 6);
    expect(readRow(roomy, 1, 72)).toBe('说明一');
    expect(readRow(roomy, 2, 72)).toBe('说明二');
    expect(readRow(roomy, 3, 72)).toBe('');
    expect(readRow(roomy, 4, 72)).toBe('› 1. 甲');
  });

  it('底行随层：顶层「esc 退出（保存前零改动）」/ 子层 nested「esc 返回」（select / multiselect / text / confirm 四相同律）', () => {
    const { panel } = makePanel();
    void panel.select({ title: '顶层', items: ITEMS });
    expect(readRow(paint(panel), 4, 72)).toBe('↑↓ 移动 · enter 选定 · esc 退出（保存前零改动）');
    void panel.select({ title: '子层', items: ITEMS, nested: true });
    expect(readRow(paint(panel), 4, 72)).toBe('↑↓ 移动 · enter 选定 · esc 返回');
    void panel.multiselect({ title: '顶层', items: ITEMS });
    expect(readRow(paint(panel), 4, 72)).toBe('↑↓ 移动 · space 勾选 · enter 确认 · esc 退出（保存前零改动）');
    void panel.multiselect({ title: '子层', items: ITEMS, nested: true });
    expect(readRow(paint(panel), 4, 72)).toBe('↑↓ 移动 · space 勾选 · enter 确认 · esc 返回');
    void panel.text({ title: '顶层' });
    expect(lastRow(panel)).toContain('esc 退出（保存前零改动）');
    void panel.text({ title: '子层', nested: true });
    expect(lastRow(panel)).toContain('esc 返回');
    void panel.confirm({ title: '顶层', defaultYes: true });
    expect(lastRow(panel)).toContain('esc 退出（保存前零改动）');
    void panel.confirm({ title: '子层', defaultYes: true, nested: true });
    expect(lastRow(panel)).toContain('esc 返回');
  });

  it('text 相 req.value 初值入缓冲（返回上一级重问保留已录值——修前红：恒空缓冲）；enter 回完整值', async () => {
    const { panel } = makePanel();
    const pending = panel.text({ title: '渠道 id', value: 'my-relay', nested: true });
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toBe('my-relay_'); // 修前红锚：'_'
    panel.handleEvent(t('-2')); // 续录——初值可编辑
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('my-relay-2');
  });

  it('req.error 红字在键面行之上一行（select 相重问——R194 error 位同形）；导航一键后清除', () => {
    const { panel } = makePanel();
    void panel.select({ title: '选', items: ITEMS, error: '上次错因', nested: true });
    const grid = paint(panel);
    expect(readRow(grid, 4, 72)).toBe(''); // 内容后空一行
    expect(readRow(grid, 5, 72)).toBe('上次错因'); // 红字行
    expect(readRow(grid, 6, 72)).toBe('↑↓ 移动 · enter 选定 · esc 返回'); // 键面行紧随
    expect(grid.getCell(5, 0)?.style?.fg).toBe(DEFAULT_THEME.error); // 红字 = theme.error（makePanel 缺省主题）
    panel.handleEvent(k('down')); // 任一导航清除
    const after = paint(panel);
    expect([1, 2, 3, 4].map((row) => readRow(after, row, 72)).join('\n')).not.toContain('上次错因');
    expect(readRow(after, 4, 72)).toContain('enter 选定'); // 键面行随 error 退位上移
  });
});

/* ---------------- R194 API key 录入屏与结果态（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注「录入屏定形」「结果态定形」） ---------------- */

describe('R194 API key 录入屏（圆角录入盒）与结果态（outro success tone）', () => {
  /** 录入屏请求（placeholder 在场 = 圆角录入盒形——API key 录入屏字段级载体） */
  const KEY_REQ = {
    title: 'anthropic API key',
    placeholder: '粘贴或输入 API key',
    required: true,
    nested: true,
  } as const;

  /** truecolor 主题面板（accent / success 取色断言位） */
  function makePanelTc() {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const requestRepaint = vi.fn();
    const panel = new SetupWizardPanel({ sessionId: 's1', requestRepaint, onExit: vi.fn(), theme: tc });
    return { panel, requestRepaint, tc };
  }

  it('空 buffer：圆角录入盒（╭╮╰╯ accent 边 + 盒内标题「API key」）+ 占位 dim「粘贴或输入 API key」（修前红：裸 _ 无盒）', () => {
    const { panel, tc } = makePanelTc();
    void panel.text(KEY_REQ);
    const grid = paint(panel);
    const top = readRow(grid, 1, 72);
    expect(top.startsWith('╭─ API key')).toBe(true); // 盒顶 + 盒内标题
    expect(top.endsWith('╮')).toBe(true);
    expect(readRow(grid, 3, 72).startsWith('╰')).toBe(true); // 盒底
    expect(readRow(grid, 3, 72).endsWith('╯')).toBe(true);
    const body = readRow(grid, 2, 72);
    expect(body.startsWith('│ ')).toBe(true); // 盒体两侧竖边
    expect(body.endsWith('│')).toBe(true);
    expect(body).toContain('粘贴或输入 API key');
    expect(grid.getCell(2, 2)?.style?.dim).toBe(true); // 占位 dim
    expect([1, 2, 3].map((row) => readRow(grid, row, 72)).join('\n')).not.toContain('_'); // 空值不呈裸光标
    expect(grid.getCell(1, 0)?.style?.fg).toBe(tc.accent); // 边框 accent
    expect(grid.getCell(3, 0)?.style?.fg).toBe(tc.accent);
  });

  it('录入一字符后占位退、明文值 + 尾随 _ 入盒（全明文回显维持）；底行 = hintLine(enter 保存 · esc 返回 · backspace 删尾)', async () => {
    const { panel } = makePanelTc();
    const pending = panel.text(KEY_REQ);
    panel.handleEvent(t('sk-live'));
    const grid = paint(panel);
    const body = readRow(grid, 2, 72);
    expect(body.startsWith('│ sk-live_')).toBe(true);
    expect(body).not.toContain('粘贴或输入');
    expect(readRow(grid, 4, 72)).toBe('enter 保存 · esc 返回 · backspace 删尾');
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toBe('sk-live');
  });

  it('req.error 在键面行之上一行红字（内容与红字间空一行）；录入一字符后清除（修前红：无 error 位）', () => {
    const { panel, tc } = makePanelTc();
    void panel.text({ ...KEY_REQ, error: 'API key 不能为空' });
    const grid = paint(panel);
    expect(readRow(grid, 4, 72)).toBe(''); // 空一行
    expect(readRow(grid, 5, 72)).toBe('API key 不能为空'); // 红字
    expect(grid.getCell(5, 0)?.style?.fg).toBe(tc.error);
    expect(readRow(grid, 6, 72)).toBe('enter 保存 · esc 返回 · backspace 删尾');
    panel.handleEvent(t('x')); // 任一录入清除
    const after = paint(panel);
    expect([1, 2, 3, 4].map((row) => readRow(after, row, 72)).join('\n')).not.toContain('不能为空');
    expect(readRow(after, 4, 72)).toBe('enter 保存 · esc 返回 · backspace 删尾'); // 键面行随 error 退位上移
  });

  it('env 提示：envName 在场 → 盒下 dim「检测到环境变量 <NAME>」+ 只读 preview；env 值不入 buffer（面板不识值）', () => {
    const { panel } = makePanelTc();
    void panel.text({ ...KEY_REQ, envName: 'ANTHROPIC_API_KEY', preview: 'sk-old-value' });
    const grid = paint(panel);
    const frame = [4, 5].map((row) => readRow(grid, row, 72)).join('\n');
    expect(frame).toContain('检测到环境变量 `ANTHROPIC_API_KEY`');
    expect(frame).toContain('当前：sk-old-value'); // 只读 preview（当前值完整显示）
    expect(readRow(grid, 2, 72)).toContain('粘贴或输入 API key'); // buffer 仍空——env 值不预填
    expect(grid.getCell(5, 0)?.style?.dim).toBe(true);
  });

  it('窄窗：录入盒随宽收口（边框完整、值尾锚省略）；极窄退裸单行', () => {
    const { panel } = makePanelTc();
    void panel.text(KEY_REQ);
    panel.handleEvent(t('k-'.repeat(20)));
    const grid = paint(panel, 24);
    expect(readRow(grid, 1, 24)).toBe(`╭─ API key ${'─'.repeat(12)}╮`); // 盒标题 10 列 + 填充 12 + 两角 = 24
    expect(readRow(grid, 2, 24).startsWith('│ …')).toBe(true);
    expect(readRow(grid, 2, 24).endsWith('_ │')).toBe(true);
    expect(readRow(grid, 3, 24)).toBe(`╰${'─'.repeat(22)}╯`);
  });

  it('outro tone success：首行 ✓ 起首着 success 色、说明行 dim；无 tone 维持中性（修前红：无 tone 位）', () => {
    const { panel, tc } = makePanelTc();
    void panel.outro('✓ anthropic API key 已配置', ['已录入凭证 host/anthropic', '提醒一'], 'success');
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).toContain('✓ anthropic API key 已配置');
    expect(grid.getCell(0, 13)?.grapheme).toBe('✓'); // 前缀「⚙ 配置向导 · 」= 13 列（CJK 双宽）
    expect(grid.getCell(0, 13)?.style?.fg).toBe(tc.success);
    expect(grid.getCell(1, 0)?.style?.dim).toBe(true); // 说明 dim
    expect(readRow(grid, 3, 72)).toBe('任意键关闭');
    void panel.outro('配置完成', ['说明']);
    const plain = paint(panel);
    expect(plain.getCell(1, 0)?.style?.dim).toBeUndefined(); // 中性维持
  });
});

/* ---------------- R195 自定义渠道表单相（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注「八法 form」） ---------------- */

describe('R195 form 相（七法扩八法——同屏多字段 / Tab·↑↓ 切字段 / 字段内编辑 / 必填与 error / esc 返回）', () => {
  /** 五字段表单（三必填 + 协议闭集字段）——自定义渠道表单相字段集 */
  const FORM_REQ = {
    title: '自定义渠道',
    nested: true,
    fields: [
      { id: 'id', label: '渠道 id', required: true, placeholder: 'my-relay' },
      {
        id: 'protocol',
        label: '协议',
        required: true,
        options: [
          { id: 'anthropic-messages', label: 'Anthropic 兼容' },
          { id: 'openai-completions', label: 'OpenAI 兼容' },
        ],
      },
      { id: 'baseUrl', label: 'Base URL', required: true, placeholder: 'https://gw.example.com/v1' },
      { id: 'apiKey', label: 'API key', placeholder: 'sk-…' },
      { id: 'name', label: '名称' },
    ],
  } as const;

  /** 定高渲染帧 */
  function paintFixed(panel: SetupWizardPanel, height: number, width = 72): CellGrid {
    const grid = new CellGrid(width, height);
    panel.render(grid, { row: 0, col: 0, width, height });
    return grid;
  }

  it('行集：字段行 `› ` 焦点 + label bold + `*` 必填 + 占位 dim；末字段后「保存」行；底行 tab/enter/esc（修前红：无 form 相）', () => {
    const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });
    const panel = new SetupWizardPanel({ sessionId: 's1', requestRepaint: vi.fn(), onExit: vi.fn(), theme: tc });
    void panel.form(FORM_REQ);
    const grid = paint(panel);
    expect(readRow(grid, 0, 72)).toContain('⚙ 配置向导 · 自定义渠道');
    expect(readRow(grid, 1, 72)).toBe('› 渠道 id*  my-relay'); // 首字段聚焦 + 必填星标 + 占位
    expect(grid.getCell(1, 2)?.style?.bold).toBe(true); // label bold
    expect(grid.getCell(1, 13)?.style?.dim).toBe(true); // 占位 dim（值起点第 12 列；首格被光标块叠写，次格 dim）
    expect(readRow(grid, 2, 72)).toBe('  协议*  Anthropic 兼容'); // 闭集字段呈选项标签
    expect(readRow(grid, 3, 72)).toBe('  Base URL*  https://gw.example.com/v1');
    expect(readRow(grid, 4, 72)).toBe('  API key  sk-…');
    expect(readRow(grid, 5, 72)).toBe('  名称'); // 可选无星标、无占位
    expect(readRow(grid, 6, 72)).toBe('  保存');
    expect(readRow(grid, 7, 72)).toBe('* 必填'); // N1：存在必填字段时出 dim 图例行
    expect(grid.getCell(7, 0)?.style?.dim).toBe(true);
    expect(readRow(grid, 8, 72)).toBe('tab/↑↓ 切字段 · enter 下一字段/保存 · esc 返回');
  });

  it('Tab / shift+tab 切字段（末字段 → 保存行 → 环绕回首字段；保存行 ← 末字段）；↑↓ 同律', async () => {
    const { panel } = makePanel();
    const pending = panel.form(FORM_REQ);
    const focusRow = (): string => {
      const grid = paint(panel);
      return [1, 2, 3, 4, 5, 6].map((row) => readRow(grid, row, 72)).find((row) => row.startsWith('›')) ?? '';
    };
    expect(focusRow()).toContain('渠道 id');
    panel.handleEvent(k('tab'));
    expect(focusRow()).toContain('协议');
    panel.handleEvent(k('down'));
    expect(focusRow()).toContain('Base URL');
    panel.handleEvent(k('up'));
    expect(focusRow()).toContain('协议');
    panel.handleEvent(k('tab', { shift: true }));
    expect(focusRow()).toContain('渠道 id');
    // 跳到保存行：末字段 tab → 保存行；再 tab 环绕回首字段；保存行 shift+tab → 末字段
    panel.handleEvent(k('tab'));
    panel.handleEvent(k('tab'));
    panel.handleEvent(k('tab'));
    panel.handleEvent(k('tab'));
    panel.handleEvent(k('tab'));
    expect(focusRow()).toBe('› 保存');
    panel.handleEvent(k('tab'));
    expect(focusRow()).toContain('渠道 id');
    panel.handleEvent(k('tab', { shift: true }));
    expect(focusRow()).toBe('› 保存');
    panel.handleEvent(k('tab', { shift: true }));
    expect(focusRow()).toContain('名称');
    expect(await settleState(pending)).toBe('pending');
  });

  it('字段内完整单行编辑：录入插光标位、←/→ 移光标、home/end 跳首尾、backspace 删前一字、delete 删后一字；enter 下一字段', async () => {
    const { panel } = makePanel();
    const pending = panel.form(FORM_REQ);
    panel.handleEvent(t('abc'));
    panel.handleEvent(k('left'));
    panel.handleEvent(t('X')); // 插在 c 前 → abXc
    panel.handleEvent(k('delete')); // 删后一字 c → abX
    panel.handleEvent(k('home'));
    panel.handleEvent(k('delete')); // 删首字 a → bX
    panel.handleEvent(k('end'));
    panel.handleEvent(k('backspace')); // 删尾 X → b
    panel.handleEvent(t('c'));
    panel.handleEvent(k('enter')); // 下一字段（协议）
    expect(await settleState(pending)).toBe('pending');
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toBe('  渠道 id*  bc');
    expect(readRow(grid, 2, 72).startsWith('› 协议*')).toBe(true);
  });

  it('闭集字段上 enter 前进到下一字段、esc 返回上一级（←/→ 切换不吞通用键——修前红：闭集分支对任意键早退）', async () => {
    const a = makePanel();
    const pa = a.panel.form(FORM_REQ);
    a.panel.handleEvent(k('enter')); // id → 协议
    a.panel.handleEvent(k('enter')); // 协议 → Base URL
    expect(readRow(paint(a.panel), 3, 72)).toBe('› Base URL*  https://gw.example.com/v1');
    a.panel.handleEvent(k('tab', { shift: true })); // → 协议
    a.panel.handleEvent(k('escape'));
    await expect(pa).resolves.toBe(WIZARD_BACK);
  });

  it('闭集字段：←/→ 与空格切换选项（环绕）；字母录入零动作', async () => {
    const { panel } = makePanel();
    const pending = panel.form({ ...FORM_REQ, values: { protocol: 'anthropic-messages' } });
    panel.handleEvent(k('tab')); // → 协议
    expect(readRow(paint(panel), 2, 72)).toContain('Anthropic 兼容');
    panel.handleEvent(k('right'));
    expect(readRow(paint(panel), 2, 72)).toContain('OpenAI 兼容');
    panel.handleEvent(t('x')); // 字母零动作
    expect(readRow(paint(panel), 2, 72)).toContain('OpenAI 兼容');
    panel.handleEvent(k('right')); // 环绕回 Anthropic
    expect(readRow(paint(panel), 2, 72)).toContain('Anthropic 兼容');
    panel.handleEvent(k(' ')); // 空格同切
    expect(readRow(paint(panel), 2, 72)).toContain('OpenAI 兼容');
    expect(await settleState(pending)).toBe('pending');
  });

  it('提交必填空 → error 行 + 焦点跳该字段、不结算（修前红：无 form 相）；补齐后再提交回值表（五字段全键）', async () => {
    const { panel } = makePanel();
    const pending = panel.form(FORM_REQ);
    panel.handleEvent(t('my-relay'));
    panel.handleEvent(k('tab')); // → 协议
    panel.handleEvent(k('tab')); // → Base URL（必填、留空）
    panel.handleEvent(k('tab')); // → API key
    panel.handleEvent(t('sk-k'));
    panel.handleEvent(k('tab')); // → 名称
    panel.handleEvent(k('tab')); // → 保存行
    panel.handleEvent(k('enter')); // 提交——Base URL 必填空
    expect(await settleState(pending)).toBe('pending');
    let grid = paint(panel);
    expect(readRow(grid, 3, 72)).toBe('› Base URL*  https://gw.example.com/v1'); // 焦点跳首坏字段
    expect(readRow(grid, 4, 72)).toBe('  Base URL 不能为空'); // 表单内红字（字段行下一行）
    expect(grid.getCell(4, 2)?.style?.fg).toBe(DEFAULT_THEME.error);
    // 补齐后提交（焦点在 Base URL：录入 → 三次 tab 经 API key / 名称 到保存行 → enter）
    panel.handleEvent(t('https://gw.test/v1'));
    expect(readRow(paint(panel), 4, 72)).not.toContain('不能为空'); // 录入清除该字段红字
    for (let i = 0; i < 3; i++) panel.handleEvent(k('tab'));
    grid = paint(panel);
    expect(readRow(grid, 6, 72)).toBe('› 保存');
    panel.handleEvent(k('enter'));
    await expect(pending).resolves.toEqual({
      id: 'my-relay',
      protocol: 'anthropic-messages',
      baseUrl: 'https://gw.test/v1',
      apiKey: 'sk-k',
      name: '',
    });
  });

  it('values 初值回填（编辑重入 / 返回重问携已录值）；errors 重问 → 焦点跳首坏字段 + 红字', () => {
    const { panel } = makePanel();
    void panel.form({
      ...FORM_REQ,
      values: { id: 'my-relay', protocol: 'openai-completions', baseUrl: 'bad', apiKey: 'sk-k', name: '中转站' },
      errors: { baseUrl: '须是完整 http(s) 地址' },
    });
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toBe('  渠道 id*  my-relay');
    expect(readRow(grid, 2, 72)).toBe('  协议*  OpenAI 兼容');
    expect(readRow(grid, 3, 72)).toBe('› Base URL*  bad'); // 焦点跳首坏字段
    expect(readRow(grid, 4, 72)).toBe('  须是完整 http(s) 地址');
    expect(readRow(grid, 5, 72)).toBe('  API key  sk-k');
    expect(readRow(grid, 6, 72)).toBe('  名称  中转站');
    expect(readRow(grid, 7, 72)).toBe('  保存');
  });

  it('esc 回 WIZARD_BACK；ctrl+d 有文不退（任一字段有值——主屏空框闸让路同律）、全空照常退出', async () => {
    const a = makePanel();
    const pa = a.panel.form(FORM_REQ);
    a.panel.handleEvent(t('x'));
    a.panel.handleEvent(k('d', { ctrl: true }));
    expect(a.onExit).not.toHaveBeenCalled(); // 有文不退
    a.panel.handleEvent(k('escape'));
    await expect(pa).resolves.toBe(WIZARD_BACK);
    const b = makePanel();
    const pb = b.panel.form(FORM_REQ);
    b.panel.handleEvent(k('d', { ctrl: true }));
    expect(b.onExit).toHaveBeenCalled();
    await expect(pb).resolves.toBeUndefined();
  });

  it('粘贴剥换行 + 控制字节消毒（单行字段同律——text 相 #22 / 挖掘 34 轮同律）', async () => {
    const { panel } = makePanel();
    const pending = panel.form(FORM_REQ);
    panel.handleEvent({ kind: 'paste', text: 'sk-1\nsk-2\u001b[31m' });
    const grid = paint(panel);
    expect(readRow(grid, 1, 72)).toBe('› 渠道 id*  sk-1sk-2');
    panel.handleEvent(k('escape')); // 收口：esc 返回上一级
    await expect(pending).resolves.toBe(WIZARD_BACK);
  });

  it('窄窗光标可见窗：超宽值以光标为锚取窗（首 / 中 / 尾三光标位文本 + 反显光标格坐标精确落界，M8 突变必红）', () => {
    const { panel } = makePanel();
    void panel.form(FORM_REQ);
    // 24 列窗口下「› 渠道 id*」占 10 列 + 2 空格 → valueCol = 12，avail = 12 列（格 12..23）
    const text = '0123456789abcdefghijABCDEFGHIJ'; // 30 字符
    panel.handleEvent(t(text));

    const inverseColsOf = (grid: CellGrid): number[] => {
      const cols: number[] = [];
      for (let col = 0; col < 24; col++) {
        if (grid.getCell(1, col)?.style?.inverse === true) cols.push(col);
      }
      return cols;
    };

    // 1. 尾光标（at = 30）：左截 '…' + 末 10 字 + 尾反显空格格在 col 23（严格入界，修前 col 24 越界导致零反显格）
    const endGrid = paintFixed(panel, 10, 24);
    expect(readRow(endGrid, 1, 24)).toBe('› 渠道 id*  …ABCDEFGHIJ'); // 行尾反显空格由 readRow 裁尾部空格，格坐标另锁
    expect(endGrid.getCell(1, 12)?.grapheme).toBe('…');
    expect(endGrid.getCell(1, 22)?.grapheme).toBe('J');
    expect(endGrid.getCell(1, 23)?.grapheme).toBe(' ');
    expect(inverseColsOf(endGrid)).toEqual([23]); // 尾光标严格可见

    // 2. 首光标（at = 0）：右截 '…' 在 col 23、首字 '0' 在 col 12 反显
    panel.handleEvent(k('home'));
    const startGrid = paintFixed(panel, 10, 24);
    expect(readRow(startGrid, 1, 24)).toBe('› 渠道 id*  0123456789a…');
    expect(startGrid.getCell(1, 12)?.grapheme).toBe('0');
    expect(startGrid.getCell(1, 23)?.grapheme).toBe('…');
    expect(inverseColsOf(startGrid)).toEqual([12]);

    // 3. 中光标（at = 15，落在 'f'）：双端截断——左 '…' 在 col 12、右 '…' 在 col 23（修前宽达 avail+1 裁掉右 '…'），'f' 处反显
    for (let i = 0; i < 15; i++) panel.handleEvent(k('right'));
    const midGrid = paintFixed(panel, 10, 24);
    const midRow = readRow(midGrid, 1, 24);
    expect(midGrid.getCell(1, 12)?.grapheme).toBe('…');
    expect(midGrid.getCell(1, 23)?.grapheme).toBe('…'); // 双端截断右省略号不越界
    expect(midRow.endsWith('…')).toBe(true);
    const midInv = inverseColsOf(midGrid);
    expect(midInv).toHaveLength(1);
    expect(midGrid.getCell(1, midInv[0]!)?.grapheme).toBe('f');
  });

  it('S1 保存行上 ↑ / ↓ 方向键照常环绕（不因 !onSaveRow 锁死）', async () => {
    const { panel } = makePanel();
    const pending = panel.form(FORM_REQ);
    const focusRow = (): string => {
      const grid = paint(panel);
      return [1, 2, 3, 4, 5, 6].map((row) => readRow(grid, row, 72)).find((row) => row.startsWith('›')) ?? '';
    };
    // 首字段按 ↑ 绕到「保存」行
    panel.handleEvent(k('up'));
    expect(focusRow()).toBe('› 保存');
    // 保存行按 ↓ 环绕回首字段
    panel.handleEvent(k('down'));
    expect(focusRow()).toContain('渠道 id');
    // 回到保存行后再按 ↑ 退到末字段「名称」
    panel.handleEvent(k('up'));
    expect(focusRow()).toBe('› 保存');
    panel.handleEvent(k('up'));
    expect(focusRow()).toContain('名称');
    expect(await settleState(pending)).toBe('pending');
  });

  it('S5 闭集字段：切换选项清除该字段红字；kitty text 轨空格 t(" ") 同切选项', async () => {
    const { panel } = makePanel();
    const pending = panel.form({
      ...FORM_REQ,
      values: { protocol: 'anthropic-messages' },
      errors: { protocol: '协议不合法' },
    });
    // 初始焦点在首坏字段「协议」，红字在场
    let grid = paint(panel);
    expect(readRow(grid, 2, 72)).toBe('› 协议*  Anthropic 兼容');
    expect(readRow(grid, 3, 72)).toBe('  协议不合法');
    // key 轨 right 切换选项 → 切到 OpenAI 兼容且红字清除
    panel.handleEvent(k('right'));
    grid = paint(panel);
    expect(readRow(grid, 2, 72)).toBe('› 协议*  OpenAI 兼容');
    expect([1, 2, 3, 4, 5, 6].map((r) => readRow(grid, r, 72)).join('\n')).not.toContain('协议不合法');
    // kitty text 轨空格 t(' ') 切换选项（环绕回 Anthropic 兼容）
    panel.handleEvent(t(' '));
    grid = paint(panel);
    expect(readRow(grid, 2, 72)).toBe('› 协议*  Anthropic 兼容');
    expect(await settleState(pending)).toBe('pending');
  });

  it('N1 存在必填字段时在 note 之上出一行 dim `* 必填` 图例；全可选表单不出该行', () => {
    const { panel } = makePanel();
    void panel.form({ ...FORM_REQ, note: '补充说明' });
    const grid = paint(panel);
    expect(readRow(grid, 6, 72)).toBe('  保存');
    expect(readRow(grid, 7, 72)).toBe('* 必填');
    expect(grid.getCell(7, 0)?.style?.dim).toBe(true);
    expect(readRow(grid, 8, 72)).toBe('补充说明');
    expect(readRow(grid, 9, 72)).toContain('tab/↑↓ 切字段');

    // 无必填字段：不呈 `* 必填`
    const opt = makePanel();
    void opt.panel.form({
      title: '全可选',
      nested: true,
      fields: [{ id: 'name', label: '名称' }],
      note: '补充说明',
    });
    const optGrid = paint(opt.panel);
    expect(readRow(optGrid, 2, 72)).toBe('  保存');
    expect(readRow(optGrid, 3, 72)).toBe('补充说明');
    expect([0, 1, 2, 3, 4].map((r) => readRow(optGrid, r, 72)).join('\n')).not.toContain('* 必填');
  });

  it('批 C·① 字段级 hint 行（WizardFormField.hint）：携 hint 的字段在其行下出一行 dim 输入提示（缩进两列、居保存行与红字之上）；measure 同计；无 hint 字段零行扰动（修前红：hint 不渲染）', () => {
    const { panel } = makePanel();
    void panel.form({
      ...FORM_REQ,
      fields: [
        ...FORM_REQ.fields,
        { id: 'contextWindow', label: '上下文窗口', placeholder: '可选', hint: '不确定请留空' },
      ],
    });
    const grid = paint(panel);
    expect(readRow(grid, 6, 72)).toBe('  上下文窗口  可选');
    expect(readRow(grid, 7, 72)).toBe('  不确定请留空'); // hint 行：缩进两列
    expect(grid.getCell(7, 2)?.style?.dim).toBe(true);
    expect(readRow(grid, 8, 72)).toBe('  保存'); // 保存行随 hint 行下移一行
    expect(panel.measure(72)).toBe(1 + (6 + 1 + 1 + 1) + 1); // 头 + 字段 6 + hint 1 + 保存 1 + 图例 1 + 键面
    // 红字行在 hint 行之下（字段级 error 与 hint 并呈时的行序）
    void panel.form({
      ...FORM_REQ,
      fields: [...FORM_REQ.fields, { id: 'contextWindow', label: '上下文窗口', hint: '不确定请留空' }],
      errors: { contextWindow: '上下文窗口须为正整数' },
    });
    const withError = paint(panel);
    expect(readRow(withError, 7, 72)).toBe('  不确定请留空');
    expect(readRow(withError, 8, 72)).toBe('  上下文窗口须为正整数');
    // 无 hint 字段：零行扰动（原行集不变）
    const plain = makePanel();
    void plain.panel.form(FORM_REQ);
    expect(readRow(paint(plain.panel), 6, 72)).toBe('  保存');
  });

  it('须修-3 kitty text 轨数字直达武装激活键守卫：t("2") 结算后 1s 内同数字 t("2") 保持 pending，release 或超窗后才结算（M9 突变必红）', async () => {
    let clock = 1000;
    const panel = new SetupWizardPanel({
      sessionId: 's1',
      requestRepaint: vi.fn(),
      onExit: vi.fn(),
      now: () => clock,
    });
    const items = [
      { id: 'a', label: '甲' },
      { id: 'b', label: '乙' },
      { id: 'c', label: '丙' },
    ];
    const p1 = panel.select({ title: '一', items });
    panel.handleEvent(t('2'));
    await expect(p1).resolves.toBe('b');

    const p2 = panel.select({ title: '二', items });
    clock += 200; // 1s 窗内
    panel.handleEvent(t('2'));
    expect(await settleState(p2)).toBe('pending'); // 窗内同数字被守卫吞

    // 超出 1s 窗（含续窗后）放行
    clock += 1500;
    panel.handleEvent(t('2'));
    await expect(p2).resolves.toBe('b');
  });

  it('说明-3 select 相 description 为空数组 [] 时不占空行，measure 与无 description 一致', () => {
    const empty = makePanel();
    void empty.panel.select({
      title: '选',
      description: [],
      items: [
        { id: 'a', label: '甲' },
        { id: 'b', label: '乙' },
      ],
    });
    const plain = makePanel();
    void plain.panel.select({
      title: '选',
      items: [
        { id: 'a', label: '甲' },
        { id: 'b', label: '乙' },
      ],
    });
    expect(empty.panel.measure(72)).toBe(plain.panel.measure(72));
    const grid = paint(empty.panel);
    expect(readRow(grid, 1, 72)).toBe('› 1. 甲'); // 无多余空行
  });

  it('二轮阻断：闭集字段（协议*）阻断 key 轨 backspace / delete / legacy 字符键，不腐坏选项 id', async () => {
    // 路径 A：Tab 切入闭集字段（openai-completions）后按 backspace / delete / legacy 字符键
    const { panel } = makePanel();
    const pending = panel.form({
      ...FORM_REQ,
      values: {
        id: 'my-relay',
        protocol: 'openai-completions',
        baseUrl: 'https://relay.example.com',
        apiKey: 'sk-relay',
        name: 'Relay',
      },
    });
    panel.handleEvent(k('tab')); // 焦点落「协议*」
    panel.handleEvent(k('backspace'));
    panel.handleEvent(k('delete'));
    panel.handleEvent(k('x'));
    // 跳至保存行提交
    for (let i = 0; i < 4; i++) panel.handleEvent(k('tab'));
    panel.handleEvent(k('enter'));
    // 修前红：backspace / x 直接改坏 slot.value → 'openai-completionx'
    expect(await pending).toEqual({
      id: 'my-relay',
      protocol: 'openai-completions',
      baseUrl: 'https://relay.example.com',
      apiKey: 'sk-relay',
      name: 'Relay',
    });

    // 路径 B：编辑表单首焦点直接落闭集字段（caret = 0）→ delete / legacy 字符键不改值
    const edit = makePanel();
    const editPending = edit.panel.form({
      title: '编辑',
      values: { protocol: 'openai-completions' },
      fields: [
        {
          id: 'protocol',
          label: '协议',
          required: true,
          options: [
            { id: 'anthropic-messages', label: 'Anthropic 兼容' },
            { id: 'openai-completions', label: 'OpenAI 兼容' },
          ],
        },
      ],
    });
    edit.panel.handleEvent(k('delete'));
    edit.panel.handleEvent(k('a'));
    edit.panel.handleEvent(k('tab')); // 保存行
    edit.panel.handleEvent(k('enter'));
    expect(await editPending).toEqual({ protocol: 'openai-completions' });
  });

  it('二轮须修-2：caretWindow 在 CJK 双宽字与极窄列（cols = 2 / 3 / 奇偶宽）下首 / 中 / 尾光标均不越界', () => {
    const narrowForm = {
      title: '窄',
      fields: [{ id: 'name', label: '名称', value: '' }],
    };
    const assertInverseInBounds = (grid: CellGrid, width: number, valueCol: number): number => {
      const inv: number[] = [];
      for (let col = 0; col < width; col++) {
        if (grid.getCell(1, col)?.style?.inverse === true) inv.push(col);
      }
      expect(inv.length, `width=${width}`).toBeGreaterThanOrEqual(1);
      expect(inv[0]!, `width=${width}`).toBeGreaterThanOrEqual(valueCol);
      expect(inv.at(-1)!, `width=${width}`).toBeLessThan(width);
      return inv[0]!;
    };

    // 1. cols === 3（名称行「› 名称」占 6 列 + 2 空格 → valueCol = 8，width = 11 ⇒ avail = 3）配双宽中光标 'a一b'
    const p3 = makePanel();
    void p3.panel.form(narrowForm);
    p3.panel.handleEvent(t('a一b'));
    p3.panel.handleEvent(k('left')); // 光标在 'b'
    p3.panel.handleEvent(k('left')); // 光标在双宽字 '一'（at = 1）
    const g3 = paintFixed(p3.panel, 6, 11);
    const inv3 = assertInverseInBounds(g3, 11, 8);
    expect(g3.getCell(1, inv3)?.grapheme).toBe('一');
    // 修前红：返回 '…一…'（宽 4 > cols 3），尾省略号写出右缘或截坏光标格
    expect(readRow(g3, 1, 11)).toBe('› 名称  …一');

    // 2. cols === 2（width = 10 ⇒ avail = 2）短值 'a' 正常呈现不退空
    const p2 = makePanel();
    void p2.panel.form(narrowForm);
    p2.panel.handleEvent(t('a'));
    const g2 = paintFixed(p2.panel, 6, 10);
    expect(readRow(g2, 1, 10)).toBe('› 名称  a');
    expect(assertInverseInBounds(g2, 10, 8)).toBe(9);

    // 3. CJK 长串在奇列宽（width = 19 ⇒ avail = 11）首 / 中 / 尾三光标位全入界
    const pcjk = makePanel();
    void pcjk.panel.form(narrowForm);
    pcjk.panel.handleEvent(t('一二三四五六七八九十'));
    // 尾光标
    const gTail = paintFixed(pcjk.panel, 6, 19);
    const invTail = assertInverseInBounds(gTail, 19, 8);
    expect(gTail.getCell(1, invTail)?.grapheme).toBe(' ');
    expect(gTail.getCell(1, 8)?.grapheme).toBe('…');
    // 首光标
    pcjk.panel.handleEvent(k('home'));
    const gHead = paintFixed(pcjk.panel, 6, 19);
    expect(assertInverseInBounds(gHead, 19, 8)).toBe(8);
    expect(gHead.getCell(1, 8)?.grapheme).toBe('一');
    expect(readRow(gHead, 1, 19).endsWith('…')).toBe(true);
    // 中光标（at = 3 → '四'）
    for (let i = 0; i < 3; i++) pcjk.panel.handleEvent(k('right'));
    const gMid = paintFixed(pcjk.panel, 6, 19);
    const invMid = assertInverseInBounds(gMid, 19, 8);
    expect(gMid.getCell(1, invMid)?.grapheme).toBe('四');
    expect(gMid.getCell(1, 8)?.grapheme).toBe('…');
    expect(readRow(gMid, 1, 19).endsWith('…')).toBe(true);

    // 4. 函数级不变式扫查（绕过 CellBuffer 裁切）：cols=1..12 × 混合/纯宽/纯窄 × 全部光标位，零越界
    expect(caretWindow('a一b', 1, 3)).toEqual({ view: '…一', caretCol: 1 }); // 修前红：view='…一…'（宽 4 > 3）
    expect(caretWindow('a一b', 1, 2)).toEqual({ view: '一', caretCol: 0 });
    for (const sample of ['a', '一', 'a一b', '一二三四五', '0123456789']) {
      const len = [...sample].length;
      for (let cols = 1; cols <= 12; cols++) {
        for (let caret = 0; caret <= len; caret++) {
          const res = caretWindow(sample, caret, cols);
          const w = stringWidth(res.view);
          expect(w, `${sample} caret=${caret} cols=${cols}`).toBeLessThanOrEqual(cols);
          expect(res.caretCol, `${sample} caret=${caret} cols=${cols}`).toBeGreaterThanOrEqual(0);
          if (caret === len) {
            expect(res.caretCol + 1, `${sample} tail cols=${cols}`).toBeLessThanOrEqual(cols);
          } else {
            expect(res.caretCol, `${sample} mid cols=${cols}`).toBeLessThan(cols);
          }
        }
      }
    }
  });
});

/* ---------------- 聚焦空占位整句渲染锁（批 C 码面冷读首轮清偿：乙 F2——引擎摘痕原语上界含端点） ---------------- */

describe('批 C·① 聚焦空字段的占位整句渲染（摘痕原语半开上界——乙 F2 带出的引擎既有缺陷）', () => {
  /** 六字段表单（自定义渠道新建腿字段集同形——占位 / hint 字面同 host 向导） */
  const SIX_FORM = {
    title: '自定义渠道',
    nested: true,
    fields: [
      { id: 'id', label: '渠道 id', required: true, placeholder: 'my-relay' },
      {
        id: 'protocol',
        label: '协议',
        required: true,
        options: [
          { id: 'anthropic-messages', label: 'Anthropic 兼容' },
          { id: 'openai-completions', label: 'OpenAI 兼容' },
        ],
      },
      { id: 'baseUrl', label: 'Base URL', required: true, placeholder: 'https://gw.example.com/v1' },
      { id: 'apiKey', label: 'API key', placeholder: 'sk-…（可留空——以后再录）' },
      { id: 'name', label: '名称', placeholder: '可选——展示名' },
      {
        id: 'contextWindow',
        label: '上下文窗口',
        placeholder: '可选——不确定就留空',
        hint: '填模型的真实上下文窗口（token）；不确定请留空。填得过小会截断模型输出，过大会让自动压缩偏晚。',
      },
    ],
  } as const;

  it('聚焦且为空的「上下文窗口」行占位整句在场（修前红：首字之后被多摘成「可  ——不确定就留空」）；「名称」字段同形', () => {
    const { panel } = makePanel();
    void panel.form(SIX_FORM);
    for (let i = 0; i < 4; i++) panel.handleEvent(k('tab')); // 焦点：id → 协议 → Base URL → API key → 名称
    expect(readRow(paint(panel), 5, 72)).toBe('› 名称  可选——展示名');
    panel.handleEvent(k('tab')); // → 上下文窗口
    const grid = paint(panel);
    expect(readRow(grid, 6, 72)).toBe('› 上下文窗口  可选——不确定就留空'); // 修前红锚：可  ——不确定就留空
    // hint 行 72 列下超宽 … 收口（尾注同律）——只锁前段在场
    expect(readRow(grid, 7, 72)).toMatch(/^  填模型的真实上下文窗口（token）；不确定请留空。/);
  });
});
