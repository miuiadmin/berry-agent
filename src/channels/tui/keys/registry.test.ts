/**
 * 键位注册表测试（批 10i R5——纯函数直锁）。
 *
 * 覆盖：keyEventToBinding 规范串形、缺省册四形拒载（未知动作/不可覆盖/
 * 畸形键串/冲突）、缺省双绑放行（ctrl+d 分层消解既定形）、Keymap 匹配面
 * （meta 不入门、shift+enter 具名形）与 keyText 缺省回退。
 */
import { describe, expect, it } from 'vitest';
import {
  ACTION_CATALOG,
  Keymap,
  keyEventToBinding,
  redoDefaultKeys,
  resolveKeybindings,
  undoDefaultKeys,
  type KeyInput,
} from './registry.js';

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, ...mods });

describe('keyEventToBinding 规范串', () => {
  it('修饰序恒 ctrl+alt+meta+shift+ + 键名小写', () => {
    expect(keyEventToBinding(key('t', { ctrl: true }))).toBe('ctrl+t');
    expect(keyEventToBinding(key(']', { alt: true, ctrl: true }))).toBe('ctrl+alt+]');
    expect(keyEventToBinding(key('enter', { shift: true }))).toBe('shift+enter');
  });

  it('大写字母 = shift 形（R25 ⑤——legacy 轨无 shift 位，大小写即 shift 的唯一载体：ESC Z = alt+shift+z 重做键可达）', () => {
    // 修前红锚：keyEventToBinding(key('T')) 裸小写化返 't'——shift 形丢失，
    // redo 的 alt+shift+z 在 legacy 轨（\x1bZ）落成 alt+z 误触 undo
    expect(keyEventToBinding(key('T'))).toBe('shift+t');
    expect(keyEventToBinding(key('Z', { alt: true }))).toBe('alt+shift+z');
    expect(keyEventToBinding(key('z', { alt: true }))).toBe('alt+z'); // 小写无 shift——两形可分辨
    // 非 ASCII 字母（功能键名 / 数字 / 符号）不受大小写判定波及
    expect(keyEventToBinding(key('f7', { shift: true }))).toBe('shift+f7');
    expect(keyEventToBinding(key(']'))).toBe(']');
  });

  it('meta 修饰入门（R25 ⑤——macOS cmd+z 入册：文法扩第四修饰 meta，固序 ctrl+alt+meta+shift+）', () => {
    // 修前红锚：meta 修饰返回 null（「cmd 家族留终端」旧律）——cmd+z 撤销键无从表达
    expect(keyEventToBinding(key('z', { meta: true }))).toBe('meta+z');
    expect(keyEventToBinding(key('z', { meta: true, shift: true }))).toBe('meta+shift+z');
    expect(keyEventToBinding(key('t', { ctrl: true, meta: true }))).toBe('ctrl+meta+t');
  });
});

describe('resolveKeybindings 缺省与覆盖校验', () => {
  it('无覆盖 = 缺省册直拷 + 零拒载', () => {
    const r = resolveKeybindings();
    expect(r.rejections).toEqual([]);
    expect(r.keysByAction.get('global.interrupt')).toEqual(['escape', 'ctrl+c']);
    // undo 键集（R25 ⑤）：ctrl+- / ctrl+_ 两别名保留（legacy 轨两键同发 0x1f——
    // 同入 undo 集方能两轨同义），alt+z 与 F7 随批入册；平台位另锁于下
    const undo = r.keysByAction.get('editor.undo')!;
    expect(undo).toContain('alt+z');
    expect(undo).toContain('f7');
    expect(undo).toContain('ctrl+-');
    expect(undo).toContain('ctrl+_');
  });

  it('合法覆盖生效（动作键位整替）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+q' });
    expect(r.rejections).toEqual([]);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+q']);
  });

  it('四形拒载之一：未知动作点名拒（其余照常）', () => {
    const r = resolveKeybindings({ 'no.such-action': 'ctrl+z', 'thinking.toggle': 'ctrl+q' });
    expect(r.rejections).toHaveLength(1);
    expect(r.rejections[0]).toMatchObject({ kind: 'unknown-action', actionId: 'no.such-action' });
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+q']); // 无辜条目不受连坐
  });

  it('四形拒载之二：不可覆盖动作（全局键生命线）', () => {
    const r = resolveKeybindings({ 'global.interrupt': 'ctrl+x' });
    expect(r.rejections[0]).toMatchObject({ kind: 'not-overridable', actionId: 'global.interrupt' });
    expect(r.keysByAction.get('global.interrupt')).toEqual(['escape', 'ctrl+c']); // 回退缺省
  });

  it('四形拒载之三：畸形键串（修饰序错/未知具名键）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'shift+ctrl+t', 'tools.toggle-expand': 'notakey' });
    expect(r.rejections.map((x) => x.kind)).toEqual(['malformed-binding', 'malformed-binding']);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+t']); // 回退缺省
  });

  it('四形拒载之四：同键冲突整集对拍（非缺省集拒载、缺省双绑放行）', () => {
    // ctrl+d 缺省册双绑 {global.quit, editor.delete-forward}——分层消解既定形：
    // 把 thinking.toggle 挪到 ctrl+d 会造出新集 {quit, delete-forward, toggle} → 拒
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+d' });
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle', binding: 'ctrl+d' });
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+t']);
    // 缺省册自身 ctrl+d 双绑不属冲突（无覆盖时零拒载——上一用例已锁）
    const plain = resolveKeybindings({});
    expect(plain.rejections).toEqual([]);
  });

  it('双覆盖互相撞键 → 两条全拒（回退缺省、点名对家）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+q', 'tools.toggle-expand': 'ctrl+q' });
    expect(r.rejections).toHaveLength(2);
    expect(r.rejections.every((x) => x.kind === 'conflict')).toBe(true);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+t']);
    expect(r.keysByAction.get('tools.toggle-expand')).toEqual(['ctrl+o']);
  });

  it('把动作挪离缺省键不构成冲突（原键位让空）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+q' });
    expect(r.rejections).toEqual([]);
    // ctrl+t 上不再有任何动作（thinking.toggle 已迁走）——倒排无越集
    const holders = ACTION_CATALOG.filter((def) => def.keys.includes('ctrl+t'));
    expect(holders).toHaveLength(1); // 册定义仍在（缺省源），解析面已迁
  });
});

describe('Keymap 消费面', () => {
  it('actionMatches 按当前键集命中（覆盖后随动）', () => {
    const map = new Keymap({ 'thinking.toggle': 'ctrl+q' });
    expect(map.actionMatches(key('t', { ctrl: true }), 'thinking.toggle')).toBe(false); // 旧键已迁（样例键自 ctrl+g 迁 ctrl+q——ctrl+g 自挖掘 31 轮 [9] 起册占 external-edit）
    expect(map.actionMatches(key('q', { ctrl: true }), 'thinking.toggle')).toBe(true);
    expect(map.actionMatches(key('q', { ctrl: true, meta: true }), 'thinking.toggle')).toBe(false); // meta 入串（ctrl+meta+q ≠ ctrl+q）——带 cmd 的组合不误命中裸 ctrl 键
  });

  it('keyText 首键名单源（显示面消费；覆盖后随动）', () => {
    const map = new Keymap();
    expect(map.keyText('thinking.toggle')).toBe('ctrl+t');
    expect(map.keyText('tools.toggle-expand')).toBe('ctrl+o');
    expect(map.keyText('no.such')).toBe(''); // 未知动作诚实空串
    const remapped = new Keymap({ 'thinking.toggle': 'ctrl+q' });
    expect(remapped.keyText('thinking.toggle')).toBe('ctrl+q');
  });

  it('中断键集双键（界面美化役批 2——escape + ctrl+c 均命中；escape 居首 = 显示单源）', () => {
    const map = new Keymap();
    // 两键都命中中断动作（路由层 escape 自带让路判据——动作面不做分诊）
    expect(map.actionMatches(key('escape'), 'global.interrupt')).toBe(true);
    expect(map.actionMatches(key('c', { ctrl: true }), 'global.interrupt')).toBe(true);
    // escape 居首：keyText 首键显示单源返回 escape（提示文案「按 ESC 取消对话」）
    expect(map.keyText('global.interrupt')).toBe('escape');
  });
});

describe('Keymap.actions 投影（批 10k——/help 键位册消费源）', () => {
  it('全册投影：id/scope/label/keys 四键齐 + 册序保持', () => {
    const views = new Keymap().actions;
    expect(views).toHaveLength(ACTION_CATALOG.length);
    expect(views.map((v) => v.id)).toEqual(ACTION_CATALOG.map((d) => d.id));
    const first = views[0]!;
    expect(first).toMatchObject({
      id: 'global.interrupt',
      scope: 'global',
      // R26 起标签带 ctrl+c 三态说明（非空稿先清稿 / 闲态空稿退出）
      label: '中断当前 run（Ctrl+C：非空稿先清稿，闲态空稿退出）',
      keys: ['escape', 'ctrl+c'],
    });
  });

  it('覆盖生效形随动（keys = 解析后键集非缺省）', () => {
    const views = new Keymap({ 'thinking.toggle': 'ctrl+q' }).actions;
    const toggle = views.find((v) => v.id === 'thinking.toggle')!;
    expect(toggle.keys).toEqual(['ctrl+q']);
  });

  it('拒载覆盖回退缺省键集（投影只见生效形）', () => {
    const views = new Keymap({ 'global.interrupt': 'ctrl+x' }).actions; // 不可覆盖拒载
    const interrupt = views.find((v) => v.id === 'global.interrupt')!;
    expect(interrupt.keys).toEqual(['escape', 'ctrl+c']);
  });
});

describe('jump 族标签对拍锁（2026-09-20 TUI 战役定谳——两态字符靶语义）', () => {
  // 实装真源：editor/editor.ts 头注「jump 词向两态（ctrl+] / ctrl+alt+] 进入
  // 待靶态、下一可打印字符为靶）」+ editor-model.ts jumpToChar（跳至靶字符的
  // 下/上一出现）。册标签此前误写「跳至下一/上一空行」（与实装零交集——疑
  // 段落跳转功能标签残拷）；/help 副屏键位册直取册 label 上屏（Keymap.actions
  // 投影），用户按表操作会得到完全不同的行为。此锁防标签与实装再漂移。
  it('jump-forward/backward 标签 = 字符靶两态语义（非「空行」漂移词）', () => {
    const forward = ACTION_CATALOG.find((d) => d.id === 'editor.jump-forward');
    const backward = ACTION_CATALOG.find((d) => d.id === 'editor.jump-backward');
    expect(forward).toMatchObject({ label: '跳至下一指定字符', keys: ['ctrl+]'] });
    expect(backward).toMatchObject({ label: '跳至上一指定字符', keys: ['ctrl+alt+]'] });
  });

  it('/help 投影随册——ActionView.label 原文上屏（失真面即此投影）', () => {
    const views = new Keymap().actions;
    const forward = views.find((v) => v.id === 'editor.jump-forward')!;
    expect(forward.label).toBe('跳至下一指定字符');
  });

  // 2026-10-03 三轮深扫批：投影透传可覆盖性（/help 注记判据真源）——ctrl+p
  // 可覆盖（误标「不可覆盖」即回退红）、中断/退出/教学键不可覆盖
  it('/help 投影透传 overridable 位——ctrl+p true / interrupt·quit·help false', () => {
    const views = new Keymap().actions;
    expect(views.find((v) => v.id === 'global.model-cycle')!.overridable).toBe(true);
    expect(views.find((v) => v.id === 'global.interrupt')!.overridable).toBe(false);
    expect(views.find((v) => v.id === 'global.quit')!.overridable).toBe(false);
    expect(views.find((v) => v.id === 'global.help')!.overridable).toBe(false);
  });
});

describe('挂账解挂批增册（2026-09-15——alt+enter 候跑 / ctrl+p 模型循环）', () => {
  it('册数 50：候跑/模型循环/闲态教学键在册（V-3 注⑦④ global.help 投影位随批入册）+ 档位模式循环（2026-10-05 ZCode 对标批）+ leader 分支投影三席（B4 同批；挖掘 36 轮批 [2] c 扩集）+ 外部编辑器（挖掘 31 轮 [9]）+ 历史回搜两席（挖掘 31 轮 [3]）+ 回看器回溯席（挖掘 36 轮末件 [5]——history 域首枚）+ 真挂起（挖掘 41 轮件 III global.suspend）+ 弹回排队末条（挖掘 47 轮件 A）+ 剪贴板图片直贴（TUI 剪贴板图片直贴批）+ 模态编辑域七席（39 池 P4·L 模态编辑批）+ Tab 提交键与重做两席（R25——2026-12-02 TUI 对标 Codex 批）', () => {
    // 修前红锚：册数 48（R25 增册前）
    expect(ACTION_CATALOG).toHaveLength(50);
    // 弹回席（47 轮件 A）：editor 域可覆盖 + alt+up 单键
    const editLast = ACTION_CATALOG.find((d) => d.id === 'editor.queue-edit-last');
    expect(editLast).toMatchObject({ scope: 'editor', keys: ['alt+up'], overridable: true });
    // 真挂起席（41 轮件 III）：安全位族不可覆盖 + ctrl+z 单键
    const suspend = ACTION_CATALOG.find((d) => d.id === 'global.suspend');
    expect(suspend).toMatchObject({ scope: 'global', keys: ['ctrl+z'], overridable: false });
    // 候跑席（R25 ②③）：动作保留、无缺省键（alt+enter 让位换行键集——可由
    // 键位覆盖位自绑）；可覆盖位维持
    const followUp = ACTION_CATALOG.find((d) => d.id === 'editor.queue-followup');
    expect(followUp).toMatchObject({ scope: 'editor', keys: [], overridable: true });
    // Tab 提交键（R25 ①——editor.queue 新席）
    const queue = ACTION_CATALOG.find((d) => d.id === 'editor.queue');
    expect(queue).toMatchObject({ scope: 'editor', keys: ['tab'], overridable: true });
    const modelCycle = ACTION_CATALOG.find((d) => d.id === 'global.model-cycle');
    expect(modelCycle).toMatchObject({ scope: 'global', keys: ['ctrl+p'], overridable: true });
    // 教学键投影位：不可覆盖（text 路分诊真源在 backend——绑定永不命中）；
    // B4 扩 leader 复合面（精确形另锁于下 leader 投影 describe）
    const help = ACTION_CATALOG.find((d) => d.id === 'global.help');
    expect(help).toMatchObject({ scope: 'global', keys: ['?', 'ctrl+x h'], overridable: false });
    // 档位模式循环（2026-10-05 ZCode TUI 对标批——shift+tab；可覆盖位——
    // 非「打断永可达」安全位族，ctrl+p 同构循环族）
    const modeCycle = ACTION_CATALOG.find((d) => d.id === 'global.mode-cycle');
    expect(modeCycle).toMatchObject({ scope: 'global', keys: ['shift+tab'], overridable: true });
    // 外部编辑器（挖掘 31 轮 [9]——codex ctrl+g 对标位；可覆盖位）
    const externalEdit = ACTION_CATALOG.find((d) => d.id === 'editor.external-edit');
    expect(externalEdit).toMatchObject({ scope: 'editor', keys: ['ctrl+g'], overridable: true });
    // 历史回搜两席（挖掘 31 轮 [3]——ctrl+r 开搜兼向旧步进 / ctrl+s 向新步进；可覆盖位）
    const searchPrev = ACTION_CATALOG.find((d) => d.id === 'editor.history-search');
    expect(searchPrev).toMatchObject({ scope: 'editor', keys: ['ctrl+r'], overridable: true });
    const searchNext = ACTION_CATALOG.find((d) => d.id === 'editor.history-search-next');
    expect(searchNext).toMatchObject({ scope: 'editor', keys: ['ctrl+s'], overridable: true });
    // 回看器回溯席（挖掘 36 轮末件 [5]——session-rewind-fork）：history 域
    // 首枚、可覆盖；'e' 是可打印字符——绑定仅供 keyText/冲突面投影，分诊
    // 真源 = history-viewer text 路单字符镜像（'?' help 投影位同构）
    const forkEdit = ACTION_CATALOG.find((d) => d.id === 'history.fork-edit');
    expect(forkEdit).toMatchObject({ scope: 'history', keys: ['e'], overridable: true });
    // 剪贴板图片直贴席（TUI 剪贴板图片直贴批——ctrl+v；可覆盖位，文本粘贴走
    // bracketed paste 通道零争键）
    const pasteImage = ACTION_CATALOG.find((d) => d.id === 'editor.paste-image');
    expect(pasteImage).toMatchObject({ scope: 'editor', keys: ['ctrl+v'], overridable: true });
    // 模态编辑域七席（39 池 P4·L 模态编辑批）：mode 域全投影位（可打印字符
    // 走 text 事件、复合串单段文法不产——键路恒不命中，分诊真源 = editor
    // 模态拦截层）；全不可覆盖（dispatch 硬编在模态层——覆盖不生效即诚实关门）
    const modalEnter = ACTION_CATALOG.find((d) => d.id === 'mode.enter-insert');
    expect(modalEnter).toMatchObject({ scope: 'mode', keys: ['i', 'a', 'I', 'A', 'o', 'O'], overridable: false });
    const modalExit = ACTION_CATALOG.find((d) => d.id === 'mode.exit-insert');
    expect(modalExit).toMatchObject({ scope: 'mode', keys: ['escape'], overridable: false });
    const modalMotion = ACTION_CATALOG.find((d) => d.id === 'mode.motion');
    expect(modalMotion).toMatchObject({
      scope: 'mode',
      keys: ['h', 'l', 'w', 'b', '0', '$', 'g', 'G'],
      overridable: false,
    });
    const modalDelete = ACTION_CATALOG.find((d) => d.id === 'mode.delete');
    expect(modalDelete).toMatchObject({ scope: 'mode', keys: ['x', 'dd', 'dw', 'db', 'd0', 'd$'], overridable: false });
    const modalYank = ACTION_CATALOG.find((d) => d.id === 'mode.yank');
    expect(modalYank).toMatchObject({ scope: 'mode', keys: ['yy', 'yw', 'yb', 'y0', 'y$'], overridable: false });
    const modalPaste = ACTION_CATALOG.find((d) => d.id === 'mode.paste');
    expect(modalPaste).toMatchObject({ scope: 'mode', keys: ['p', 'P'], overridable: false });
    const modalUndo = ACTION_CATALOG.find((d) => d.id === 'mode.undo');
    expect(modalUndo).toMatchObject({ scope: 'mode', keys: ['u'], overridable: false });
    // escape 与 global.interrupt 同键分层消解：缺省册两集恒等——覆盖冲突面
    // 放行（ctrl+d 双绑同构先例；resolveKeybindings 整集对拍律）
    const escapeActions = ACTION_CATALOG.filter((d) => d.keys.includes('escape')).map((d) => d.id);
    expect(escapeActions).toEqual(['global.interrupt', 'mode.exit-insert']);
  });

  it('R25 ③ alt+enter 归换行键集（候跑缺省键让位 Tab）：alt+enter 命中 new-line 不命中候跑；Tab 命中 editor.queue', () => {
    const map = new Keymap();
    // 修前红锚：alt+enter 命中候跑动作且不入换行键集
    expect(map.actionMatches(key('enter', { alt: true }), 'editor.new-line')).toBe(true);
    expect(map.actionMatches(key('enter', { alt: true }), 'editor.queue-followup')).toBe(false);
    expect(map.actionMatches(key('enter'), 'editor.queue-followup')).toBe(false);
    // Tab 提交键：命中 editor.queue，不误触 shift+tab 档位循环与候跑席
    expect(map.actionMatches(key('tab'), 'editor.queue')).toBe(true);
    expect(map.actionMatches(key('tab', { shift: true }), 'editor.queue')).toBe(false);
    // 候跑席无缺省键：keyText 诚实空串（显示面可据此注记「未绑定」）
    expect(map.keyText('editor.queue-followup')).toBe('');
  });

  it('R25 ③ 换行键集全列：ctrl+j / ctrl+m / shift+enter / alt+enter 逐键命中；裸 Enter 与提交键共键（路由序提交先判归编辑器层）', () => {
    const map = new Keymap();
    const cases: Array<[string, KeyInput]> = [
      ['ctrl+j', key('j', { ctrl: true })],
      ['ctrl+m', key('m', { ctrl: true })],
      ['shift+enter', key('enter', { shift: true })],
      ['alt+enter', key('enter', { alt: true })],
    ];
    for (const [binding, ev] of cases) {
      expect(map.actionMatches(ev, 'editor.new-line'), binding).toBe(true);
      expect(map.actionMatches(ev, 'editor.submit'), binding).toBe(false); // 修饰形 Enter 不提交
    }
    // 裸 Enter 同时在提交键集与换行键集（共键放行重叠——规范 R25 ③④）
    expect(map.actionMatches(key('enter'), 'editor.submit')).toBe(true);
    expect(map.actionMatches(key('enter'), 'editor.new-line')).toBe(true);
  });

  it('R25 ④ 冲突校验：submit 与 new-line 共键唯一放行重叠 = 裸 Enter；其余共键配置拒载点名', () => {
    // 缺省共键（裸 Enter）零拒载
    expect(resolveKeybindings().rejections).toEqual([]);
    // 用户把 new-line 显式绑回 enter（集恰等缺省集）——放行
    const same = resolveKeybindings({ 'editor.new-line': 'enter' });
    expect(same.rejections).toEqual([]);
    // 改绑提交键后 Enter 回归换行：submit 迁 ctrl+enter（与 new-line 缺省集无共键）
    const moved = resolveKeybindings({ 'editor.submit': 'ctrl+enter' });
    expect(moved.rejections).toEqual([]);
    expect(moved.keysByAction.get('editor.submit')).toEqual(['ctrl+enter']);
    // 其余共键拒载：submit 挪上 shift+enter（new-line 缺省位）——集不等于缺省集
    const shadow = resolveKeybindings({ 'editor.submit': 'shift+enter' });
    expect(shadow.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'editor.submit')).toBe(true);
    expect(shadow.keysByAction.get('editor.submit')).toEqual(['enter']); // 回退缺省
    // Tab 提交键同律：他动作挪上 tab 拒载
    const tab = resolveKeybindings({ 'editor.submit': 'tab' });
    expect(tab.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'editor.submit')).toBe(true);
    // 候跑席无缺省键：用户自绑 alt+enter 与换行键集撞——拒载（须先迁走换行键）
    const followUp = resolveKeybindings({ 'editor.queue-followup': 'alt+enter' });
    expect(followUp.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'editor.queue-followup')).toBe(true);
    // 自绑到位形：换行键迁 ctrl+j 后 alt+enter 候跑生效（规范「随键位可配机制自配」）
    const both = resolveKeybindings({ 'editor.queue-followup': 'alt+enter', 'editor.new-line': 'ctrl+j' });
    expect(both.rejections).toEqual([]);
    expect(both.keysByAction.get('editor.queue-followup')).toEqual(['alt+enter']);
  });

  it('R25 ⑤ undo / redo 缺省键（平台矩阵显式注入）：alt+z + F7 + ctrl+- / ctrl+_ 别名；redo = shift 形；macOS 另加 cmd+z / cmd+shift+z', () => {
    // 修前红锚：册无 editor.redo 席、undo 仅两 ctrl 别名
    const redo = ACTION_CATALOG.find((d) => d.id === 'editor.redo');
    expect(redo).toMatchObject({ scope: 'editor', overridable: true });
    expect(redo!.label).not.toBe('');
    // 非 macOS：alt+z / F7 + 两 ctrl 别名；redo = alt+shift+z / shift+F7
    expect(undoDefaultKeys('linux')).toEqual(['alt+z', 'f7', 'ctrl+-', 'ctrl+_']);
    expect(redoDefaultKeys('linux')).toEqual(['alt+shift+z', 'shift+f7']);
    // Windows 档不采 ctrl+z（berry ctrl+z = global.suspend 不可覆盖位——见返回报告）
    expect(undoDefaultKeys('win32')).toEqual(['alt+z', 'f7', 'ctrl+-', 'ctrl+_']);
    // macOS：另加 cmd+z（册面 meta+z，居首 = keyText 显示单源）；redo 另加 cmd+shift+z
    expect(undoDefaultKeys('darwin')).toEqual(['meta+z', 'alt+z', 'f7', 'ctrl+-', 'ctrl+_']);
    expect(redoDefaultKeys('darwin')).toEqual(['meta+shift+z', 'alt+shift+z', 'shift+f7']);
    // 缺省册与宿主平台一致（运行时平台档——CI 矩阵两档各自成立）
    expect(ACTION_CATALOG.find((d) => d.id === 'editor.undo')!.keys).toEqual(undoDefaultKeys());
    expect(ACTION_CATALOG.find((d) => d.id === 'editor.redo')!.keys).toEqual(redoDefaultKeys());
  });

  it('R25 ⑤ 键串文法：F 键具名（f1–f12）与 meta 修饰合法；修饰序错即畸形', () => {
    const ok = resolveKeybindings({ 'editor.undo': 'f7', 'editor.redo': 'meta+shift+z' });
    expect(ok.rejections).toEqual([]);
    expect(ok.keysByAction.get('editor.undo')).toEqual(['f7']);
    const bad = resolveKeybindings({ 'editor.undo': 'shift+meta+z', 'editor.redo': 'f13' });
    expect(bad.rejections.map((x) => x.kind)).toEqual(['malformed-binding', 'malformed-binding']);
  });

  it('ctrl+p 命中模型循环动作（可覆盖——不与全局两键同拒载面）', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('p', { ctrl: true }), 'global.model-cycle')).toBe(true);
    // 用户覆盖合法：迁走不冲突
    const remapped = new Keymap({ 'global.model-cycle': 'ctrl+n' });
    expect(remapped.rejections).toEqual([]);
    expect(remapped.actionMatches(key('n', { ctrl: true }), 'global.model-cycle')).toBe(true);
  });

  it('ctrl+v 命中剪贴板图片直贴（裸 v 不误触——编辑器打字零扰动；文本粘贴走 bracketed paste 通道不争键）', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('v', { ctrl: true }), 'editor.paste-image')).toBe(true);
    expect(map.actionMatches(key('v'), 'editor.paste-image')).toBe(false); // 裸 v 是打字
  });

  it('他动作挪上 alt+enter 撞换行缺省位 → conflict 拒载（R25 ③ 起 alt+enter 属换行键集——缺省位不裸让）', () => {
    const r = resolveKeybindings({ 'editor.submit': 'alt+enter' });
    expect(r.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'editor.submit')).toBe(true);
    expect(r.keysByAction.get('editor.submit')).toEqual(['enter']); // 回退缺省
  });
});

describe('档位模式循环增册（2026-10-05 ZCode TUI 对标批——shift+tab / global.mode-cycle）', () => {
  it('shift+tab 命中档位模式循环（裸 tab 不误触——编辑器键面零扰动）', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('tab', { shift: true }), 'global.mode-cycle')).toBe(true);
    expect(map.actionMatches(key('tab'), 'global.mode-cycle')).toBe(false); // 裸 tab 不属循环
  });

  it('用户覆盖合法：迁走不冲突（可覆盖位——ctrl+p 同形，不与不可覆盖键同拒载面）', () => {
    const remapped = new Keymap({ 'global.mode-cycle': 'ctrl+n' });
    expect(remapped.rejections).toEqual([]);
    expect(remapped.actionMatches(key('n', { ctrl: true }), 'global.mode-cycle')).toBe(true);
    expect(remapped.actionMatches(key('tab', { shift: true }), 'global.mode-cycle')).toBe(false); // 迁离缺省位
  });
});

describe('leader 前缀键分支投影位（2026-10-05 ZCode TUI 对标批 B4——ctrl+x b/c/m/h 复合串）', () => {
  it('四投影在册：jobs/copy-response/model-picker 复合串 + help 双面键集（? 居首 = keyText 显示单源）', () => {
    const jobs = ACTION_CATALOG.find((d) => d.id === 'global.jobs');
    expect(jobs).toMatchObject({ scope: 'global', keys: ['ctrl+x b'], overridable: false });
    // copy 席（挖掘 36 轮批 [2] 扩集——b/c/m/h 第三分支；复合投影位绑定永不命中）
    const copy = ACTION_CATALOG.find((d) => d.id === 'global.copy-response');
    expect(copy).toMatchObject({ scope: 'global', label: '复制最近一条回复', keys: ['ctrl+x c'], overridable: false });
    const picker = ACTION_CATALOG.find((d) => d.id === 'global.model-picker');
    expect(picker).toMatchObject({ scope: 'global', keys: ['ctrl+x m'], overridable: false });
    const help = ACTION_CATALOG.find((d) => d.id === 'global.help');
    expect(help).toMatchObject({ keys: ['?', 'ctrl+x h'], overridable: false });
    expect(new Keymap().keyText('global.help')).toBe('?'); // 首键显示单源——footer 提示不随双面漂移
  });

  it('键串文法不扩：用户覆盖表恒拒复合串（malformed-binding 形）——分诊真源在 backend 态机', () => {
    const r = resolveKeybindings({ 'editor.submit': 'ctrl+x b', 'editor.new-line': 'ctrl+x' });
    expect(r.rejections.map((x) => x.kind)).toEqual(['malformed-binding']);
    expect(r.keysByAction.get('editor.submit')).toEqual(['enter']); // 回退缺省
    expect(r.keysByAction.get('editor.new-line')).toEqual(['ctrl+x']); // 单段合法照收（占用呈报归装配位）
  });

  it('投影条目不可覆盖（overridable: false——not-overridable 拒载面）', () => {
    const r = resolveKeybindings({ 'global.jobs': 'ctrl+j' });
    expect(r.rejections[0]).toMatchObject({ kind: 'not-overridable', actionId: 'global.jobs' });
  });

  it('actionOccupying 占用判定：缺省 ctrl+x 零占用；用户覆盖占用后点名（复合投影串不误咬）', () => {
    expect(new Keymap().actionOccupying('ctrl+x')).toBeNull(); // 缺省册无单段 ctrl+x——复合串恒不等
    const occupied = new Keymap({ 'editor.move-left': 'ctrl+x' });
    const occupant = occupied.actionOccupying('ctrl+x');
    expect(occupant).toMatchObject({ id: 'editor.move-left' }); // 占用者可点名（fail-loud warn 判据）
    expect(new Keymap({ 'editor.move-left': 'ctrl+x' }).actionOccupying('ctrl+b')).toBeNull(); // 迁离后原键位零占用
  });
});

/* ---------------- 回溯席增册（挖掘 36 轮末件 [5]——session-rewind-fork） ---------------- */

describe('回溯席增册（挖掘 36 轮末件——history 域首枚）', () => {
  it("ActionScope 扩 'history' 第五域 + keyText 'e' 单字符形（viewer text 路镜像消费判据）+ 覆盖随动", () => {
    // 域面：第五域随册扩（SCOPE_LABELS 强类型伴生位在 help-viewer 侧锁）
    const scopes = new Set(ACTION_CATALOG.map((d) => d.scope));
    expect(scopes.has('history')).toBe(true);
    // keyText 单字符形：viewer text 路镜像判据（forkKey.length === 1 才开镜像）
    const map = new Keymap();
    expect(map.keyText('history.fork-edit')).toBe('e');
    expect(map.actionMatches(key('e'), 'history.fork-edit')).toBe(true); // key 路同命中（双路合围）
    // 覆盖随动：改键 'f' 后两路随新键
    const remapped = new Keymap({ 'history.fork-edit': 'f' });
    expect(remapped.keyText('history.fork-edit')).toBe('f');
    expect(remapped.actionMatches(key('e'), 'history.fork-edit')).toBe(false);
    expect(remapped.actionMatches(key('f'), 'history.fork-edit')).toBe(true);
  });

  it('冲突对拍拒载：与他动作撞键整集对拍拒（回溯席可覆盖位同四形拒载面）', () => {
    // 'e' 与 editor.delete-char 等缺省键无撞；改绑到占用键（enter）→ 缺省集
    // 对拍拒载、回退 'e'
    const r = resolveKeybindings({ 'history.fork-edit': 'enter' });
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'history.fork-edit' });
    expect(r.keysByAction.get('history.fork-edit')).toEqual(['e']); // 拒载回退缺省键
    expect(r.keysByAction.get('editor.submit')).toEqual(['enter']); // 对家缺省形无损
  });
});
