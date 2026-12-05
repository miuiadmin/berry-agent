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
  INPUT_CTX,
  Keymap,
  chordDispatchableAction,
  ctxClear,
  ctxHas,
  isChordBinding,
  isChordDispatchDomain,
  keyEventToBinding,
  leaderContextGate,
  normalizeBinding,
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

  it('四形拒载之三：畸形键串（修饰在键后/未知具名键；Wave 8 R152 ④ 起修饰序错归一受理不再畸形）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 't+ctrl', 'tools.toggle-expand': 'notakey' });
    expect(r.rejections.map((x) => x.kind)).toEqual(['malformed-binding', 'malformed-binding']);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']); // 回退缺省
  });

  it('四形拒载之四：同键冲突整集对拍（非缺省集拒载、缺省双绑放行）', () => {
    // ctrl+d 缺省册双绑 {global.quit, editor.delete-forward}——分层消解既定形：
    // 把 thinking.toggle 挪到 ctrl+d 会造出新集 {quit, delete-forward, toggle} → 拒
    //（ctrl+d 是主面保留键——主面保留键显式遍先点名 global.quit 持有）
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+d' });
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle', binding: 'ctrl+d' });
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']);
    // 缺省册自身 ctrl+d 双绑不属冲突（无覆盖时零拒载——上一用例已锁）
    const plain = resolveKeybindings({});
    expect(plain.rejections).toEqual([]);
  });

  it('双覆盖互相撞键 → 两条全拒（回退缺省、点名对家）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+q', 'tools.toggle-expand': 'ctrl+q' });
    expect(r.rejections).toHaveLength(2);
    expect(r.rejections.every((x) => x.kind === 'conflict')).toBe(true);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']);
    expect(r.keysByAction.get('tools.toggle-expand')).toEqual(['ctrl+x o']);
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
    // Wave 8 R154：两席缺省改 leader 和弦——keyText 给和弦串（转录键名提示随册）
    expect(map.keyText('thinking.toggle')).toBe('ctrl+x t');
    expect(map.keyText('tools.toggle-expand')).toBe('ctrl+x o');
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
  // 可覆盖（误标「不可覆盖」即回退红）、中断/退出不可覆盖。教学键自 R161 ③
  //（2026-12-03 TUI 对标 Codex 批 3a）改真绑定可配——overridable 翻 true
  it('/help 投影透传 overridable 位——model-cycle / help true、interrupt·quit false', () => {
    const views = new Keymap().actions;
    expect(views.find((v) => v.id === 'global.model-cycle')!.overridable).toBe(true);
    expect(views.find((v) => v.id === 'global.interrupt')!.overridable).toBe(false);
    expect(views.find((v) => v.id === 'global.quit')!.overridable).toBe(false);
    expect(views.find((v) => v.id === 'global.help')!.overridable).toBe(true);
  });
});

describe('挂账解挂批增册（2026-09-15——alt+enter 候跑 / ctrl+p 模型循环）', () => {
  it('册数 50：候跑/模型循环/闲态教学键在册（V-3 注⑦④ global.help 投影位随批入册）+ 档位模式循环（2026-10-05 ZCode 对标批）+ leader 分支投影三席（B4 同批；挖掘 36 轮批 [2] c 扩集）+ 外部编辑器（挖掘 31 轮 [9]）+ 历史回搜两席（挖掘 31 轮 [3]）+ 回看器回溯席（挖掘 36 轮末件 [5]——history 域首枚）+ 真挂起（挖掘 41 轮件 III global.suspend）+ 弹回排队末条（挖掘 47 轮件 A）+ 剪贴板图片直贴（TUI 剪贴板图片直贴批）+ 模态编辑域七席（39 池 P4·L 模态编辑批）+ Tab 提交键与重做两席（R25——2026-12-02 TUI 对标 Codex 批）', () => {
    // 修前红锚：册数 50（3a 键位续批：R156 +3〔chat 两席 + mode-cycle-back〕/
    // R157 list 10 + pager 9 = 72；Wave 8 键位契约泳道 1：+global.leader /
    // global.open-transcript / global.open-warnings 三席 = 75；
    // Wave 3b 审批泳道：+approval.open-fullscreen / approval.open-thread 两席 = 77）
    expect(ACTION_CATALOG).toHaveLength(77);
    // 弹回席（47 轮件 A + 3a R156）：editor 域可覆盖 + alt+up / shift+left 双键（alt+up 居首维持主提示）
    const editLast = ACTION_CATALOG.find((d) => d.id === 'editor.queue-edit-last');
    expect(editLast).toMatchObject({ scope: 'editor', keys: ['alt+up', 'shift+left'], overridable: true });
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
    // 模型循环（终裁 30 ①——ctrl+p 让位后撤下缺省键，动作保留供 keybindings 自绑）
    const modelCycle = ACTION_CATALOG.find((d) => d.id === 'global.model-cycle');
    // R55 让位（终裁 30 ①——07 §4.1 L253 翻档注）：ctrl+p 缺省键撤下让位
    // editor.history-prev / list.move-up；动作保留、可由用户自绑（正门 ctrl+x m 与 /model）
    expect(modelCycle).toMatchObject({ scope: 'global', keys: [], overridable: true });
    // R55 翻阅键 ctrl+p / ctrl+n 入 history-prev / next（codex editor move_up =
    // Up / ctrl+p、move_down = Down / ctrl+n——keymap.rs:1979-1980）
    expect(ACTION_CATALOG.find((d) => d.id === 'editor.history-prev')).toMatchObject({
      keys: ['up', 'ctrl+p'],
      overridable: true,
    });
    expect(ACTION_CATALOG.find((d) => d.id === 'editor.history-next')).toMatchObject({
      keys: ['down', 'ctrl+n'],
      overridable: true,
    });
    // 教学键真绑定可配（R161 ③）：keys ['?', 'shift+/'] 居前、overridable true；Wave 8
    // R09 ① 起 'ctrl+x h' 自投影串复归为真和弦（居末——keyText 首键仍是 '?'）
    const help = ACTION_CATALOG.find((d) => d.id === 'global.help');
    expect(help).toMatchObject({ scope: 'global', keys: ['?', 'shift+/', 'ctrl+x h'], overridable: true });
    // 档位模式循环（R161 ①——改保留位 overridable: false；标签同步改权限档）
    const modeCycle = ACTION_CATALOG.find((d) => d.id === 'global.mode-cycle');
    expect(modeCycle).toMatchObject({
      scope: 'global',
      label: '循环切换权限档（进 danger 档先确认）',
      keys: ['shift+tab'],
      overridable: false,
    });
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
    // 真源 = history-viewer text 路单字符镜像
    const forkEdit = ACTION_CATALOG.find((d) => d.id === 'history.fork-edit');
    expect(forkEdit).toMatchObject({ scope: 'history', keys: ['e'], overridable: true });
    // 剪贴板图片直贴席（R161 ②——改保留位 overridable: false 并补 ctrl+alt+v 别名）
    const pasteImage = ACTION_CATALOG.find((d) => d.id === 'editor.paste-image');
    expect(pasteImage).toMatchObject({
      scope: 'editor',
      keys: ['ctrl+v', 'ctrl+alt+v'],
      overridable: false,
    });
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
    // escape 缺省多域共存：global.interrupt + mode.exit-insert + list.cancel（R157）
    const escapeActions = ACTION_CATALOG.filter((d) => d.keys.includes('escape')).map((d) => d.id);
    expect(escapeActions).toEqual(['global.interrupt', 'mode.exit-insert', 'list.cancel']);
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

  it('R25 ⑤ 键串文法：F 键具名（f1–f24）与 meta 修饰合法；修饰任意序归一受理（Wave 8 R152 ④ 翻档——畸形锚 = 修饰在键后与 f25 越界）', () => {
    const ok = resolveKeybindings({ 'editor.undo': 'f7', 'editor.redo': 'meta+shift+z' });
    expect(ok.rejections).toEqual([]);
    expect(ok.keysByAction.get('editor.undo')).toEqual(['f7']);
    // R152 ④：shift+meta+z 归一为 meta+shift+z 受理（原「修饰序错即畸形」锚退役）
    const reordered = resolveKeybindings({ 'editor.redo': 'shift+meta+z' });
    expect(reordered.rejections).toEqual([]);
    expect(reordered.keysByAction.get('editor.redo')).toEqual(['meta+shift+z']);
    const bad = resolveKeybindings({ 'editor.undo': 'z+shift+meta', 'editor.redo': 'f25' });
    expect(bad.rejections.map((x) => x.kind)).toEqual(['malformed-binding', 'malformed-binding']);
  });

  it('ctrl+p 缺省不再命中模型循环（终裁 30 ① / R55 让位）；用户自绑后命中且不与 history-next 缺省撞车', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('p', { ctrl: true }), 'global.model-cycle')).toBe(false); // 修前红：true
    expect(map.keyText('global.model-cycle')).toBe(''); // 无缺省键——/help 注记「未绑定」
    expect(map.actionMatches(key('p', { ctrl: true }), 'editor.history-prev')).toBe(true); // 让位后归翻阅
    expect(map.actionMatches(key('n', { ctrl: true }), 'editor.history-next')).toBe(true);
    // 用户覆盖合法：自绑 ctrl+n 到模型循环与 history-next 缺省撞车 → conflict 拒载（回退缺省）
    const clashing = new Keymap({ 'global.model-cycle': 'ctrl+n' });
    expect(clashing.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'global.model-cycle')).toBe(true);
    // 自绑到未占用键合法生效
    const remapped = new Keymap({ 'global.model-cycle': 'f8' });
    expect(remapped.rejections).toEqual([]);
    expect(remapped.actionMatches(key('f8'), 'global.model-cycle')).toBe(true);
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

  it('shift+tab 改保留位（R161 ①②——2026-12-03 TUI 对标 Codex 批 3a）：覆盖 mode-cycle → not-overridable 拒载回退缺省', () => {
    // 修前红锚：可覆盖位受理（remapped.rejections 为空且迁离缺省位）
    const remapped = new Keymap({ 'global.mode-cycle': 'f9' });
    expect(remapped.rejections.map((x) => x.kind)).toEqual(['not-overridable']);
    expect(remapped.actionMatches(key('tab', { shift: true }), 'global.mode-cycle')).toBe(true); // 回退缺省
    expect(remapped.actionMatches(key('f9'), 'global.mode-cycle')).toBe(false);
  });
});

describe('leader 前缀键分支（2026-10-05 ZCode TUI 对标批 B4——ctrl+x b/c/m/h；Wave 8 R09 ① 自投影位翻真和弦）', () => {
  it('四分支在册：jobs/model-picker 和弦 + copy 席真绑定单键 ctrl+o 与 ctrl+x c 分支别名 + help 三面键集（? 居首 = keyText 显示单源）', () => {
    const jobs = ACTION_CATALOG.find((d) => d.id === 'global.jobs');
    expect(jobs).toMatchObject({ scope: 'global', keys: ['ctrl+x b'], overridable: false });
    // copy 席（挖掘 36 轮批 [2] 扩集——b/c/m/h 第三分支；Wave 8 R154 ⑥：改真绑定单键
    // ctrl+o〔可覆盖〕，'ctrl+x c' 留为 leader 分支别名——和弦真源在注册表）
    const copy = ACTION_CATALOG.find((d) => d.id === 'global.copy-response');
    expect(copy).toMatchObject({
      scope: 'global',
      label: '复制最近一条回复',
      keys: ['ctrl+o', 'ctrl+x c'],
      overridable: true,
    });
    const picker = ACTION_CATALOG.find((d) => d.id === 'global.model-picker');
    expect(picker).toMatchObject({ scope: 'global', keys: ['ctrl+x m'], overridable: false });
    // 教学键（R161 ③——改真绑定可配）：'?' / 'shift+/' 两形居前；'ctrl+x h' 自 Wave 8
    // R09 ① 起为真和弦（R09 ④ 保留字母位——和弦真源在注册表）
    const help = ACTION_CATALOG.find((d) => d.id === 'global.help');
    expect(help).toMatchObject({ keys: ['?', 'shift+/', 'ctrl+x h'], overridable: true });
    expect(new Keymap().keyText('global.help')).toBe('?'); // 首键显示单源——footer 提示不随和弦漂移
  });

  it('和弦文法入册（Wave 8 R09 ① 翻档——原「键串文法不扩、恒拒复合串」退役）：复合串过文法、撞册内同和弦或遮蔽同批单键 → conflict 拒载；单段 ctrl+x 占用照收（呈报归装配位）', () => {
    // 冷读清偿翻改（Wave 8 泳道 1 首轮——受理面 = 派发面）：原锚 editor.submit（editor 域）
    // 配和弦自本批起在预检按「域外动作不可配和弦」malformed 拒、不再到达冲突遍——冲突
    // 遍的锚迁到域内可覆盖席 global.open-warnings（global 域），被测行为不变（同和弦 / 遮蔽）
    // 'ctrl+x b' 与册内 global.jobs 同和弦 → conflict（修前 malformed-binding）
    const rival = resolveKeybindings({ 'global.open-warnings': 'ctrl+x b' });
    expect(rival.rejections[0]).toMatchObject({
      kind: 'conflict',
      actionId: 'global.open-warnings',
      binding: 'ctrl+x b',
    });
    expect(rival.keysByAction.get('global.open-warnings')).toEqual(['f2']); // 回退缺省
    // 同批另一条把 new-line 挪上 ctrl+x：和弦前缀遮蔽该单键 → 和弦条拒、单键条照收
    const r = resolveKeybindings({ 'global.open-warnings': 'ctrl+x j', 'editor.new-line': 'ctrl+x' });
    expect(r.rejections.map((x) => [x.kind, x.actionId])).toEqual([['conflict', 'global.open-warnings']]);
    expect(r.keysByAction.get('global.open-warnings')).toEqual(['f2']);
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

  it('冲突对拍拒载：与他动作撞键整集对拍拒（回溯席可覆盖位同五形拒载面）', () => {
    // 'e' 与 editor.delete-char 等缺省键无撞；改绑到占用键（enter）→ 缺省集
    // 对拍拒载、回退 'e'
    const r = resolveKeybindings({ 'history.fork-edit': 'enter' });
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'history.fork-edit' });
    expect(r.keysByAction.get('history.fork-edit')).toEqual(['e']); // 拒载回退缺省键
    expect(r.keysByAction.get('editor.submit')).toEqual(['enter']); // 对家缺省形无损
  });
});

/* ---------------- 3a 键位续批（R156 / R157 / R161） ---------------- */

describe('3a 键位续批：R156 chat 推理步进 / shift+left 弹回 / mode-cycle-back', () => {
  it('R156 ① chat.decrease-reasoning-effort 与 increase 命中 alt+, / shift+down 与 alt+. / shift+up', () => {
    const map = new Keymap();
    expect(map.actionMatches(key(',', { alt: true }), 'chat.decrease-reasoning-effort')).toBe(true);
    expect(map.actionMatches(key('down', { shift: true }), 'chat.decrease-reasoning-effort')).toBe(true);
    expect(map.actionMatches(key('.', { alt: true }), 'chat.increase-reasoning-effort')).toBe(true);
    expect(map.actionMatches(key('up', { shift: true }), 'chat.increase-reasoning-effort')).toBe(true);
    // 域 = 'chat' 且不误命中其他动作
    expect(ACTION_CATALOG.find((d) => d.id === 'chat.decrease-reasoning-effort')?.scope).toBe('chat');
    expect(ACTION_CATALOG.find((d) => d.id === 'chat.increase-reasoning-effort')?.scope).toBe('chat');
    expect(map.actionMatches(key(',', { alt: true }), 'chat.increase-reasoning-effort')).toBe(false);
    expect(map.actionMatches(key('down', { shift: true }), 'editor.history-next')).toBe(false);
  });

  it('R156 ② editor.queue-edit-last 补 shift+left 别名（alt+up 居首维持主提示）', () => {
    const map = new Keymap();
    expect(map.keyText('editor.queue-edit-last')).toBe('alt+up');
    expect(map.actionMatches(key('up', { alt: true }), 'editor.queue-edit-last')).toBe(true);
    expect(map.actionMatches(key('left', { shift: true }), 'editor.queue-edit-last')).toBe(true);
  });

  it('R156 ③ global.mode-cycle-back 缺省不绑（keyText 空串）、可覆盖自绑', () => {
    const map = new Keymap();
    expect(ACTION_CATALOG.find((d) => d.id === 'global.mode-cycle-back')).toMatchObject({
      scope: 'global',
      keys: [],
      overridable: true,
    });
    expect(map.keyText('global.mode-cycle-back')).toBe('');
    const custom = new Keymap({ 'global.mode-cycle-back': 'f6' });
    expect(custom.rejections).toEqual([]);
    expect(custom.actionMatches(key('f6'), 'global.mode-cycle-back')).toBe(true);
  });
});

describe('3a 键位续批：R157 list / pager 域单源入册', () => {
  it('list 域 10 席 + pager 域 9 席全列在册（投影位不可覆盖、不污染主面冲突倒排）', () => {
    const listIds = ACTION_CATALOG.filter((d) => d.scope === 'list').map((d) => d.id);
    expect(listIds).toEqual([
      'list.move-up',
      'list.move-down',
      'list.move-left',
      'list.move-right',
      'list.page-up',
      'list.page-down',
      'list.jump-top',
      'list.jump-bottom',
      'list.accept',
      'list.cancel',
    ]);
    const pagerIds = ACTION_CATALOG.filter((d) => d.scope === 'pager').map((d) => d.id);
    expect(pagerIds).toEqual([
      'pager.scroll-up',
      'pager.scroll-down',
      'pager.page-up',
      'pager.page-down',
      'pager.half-page-up',
      'pager.half-page-down',
      'pager.jump-top',
      'pager.jump-bottom',
      'pager.close',
    ]);
    // 作用域隔离：主面覆盖到 list / pager 投影域的键不误判冲突——取 ctrl+l（仅
    // list.move-right 占用；主面 ctrl+n 自 R55 起已归 editor.history-next 缺省位，
    // 自绑 thinking.toggle 到 ctrl+n 属真撞车，另见 editor 域 conflict 锁）
    const ok = resolveKeybindings({ 'thinking.toggle': 'ctrl+l' });
    expect(ok.rejections).toEqual([]);
    // 对照：主面真撞车（ctrl+n 已是 editor.history-next 缺省键）照拒
    const clash = resolveKeybindings({ 'thinking.toggle': 'ctrl+n' });
    expect(clash.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'thinking.toggle')).toBe(true);
  });
});

describe('3a 键位续批：R161 主面保留键表与五形拒载（含 printable-reserved）', () => {
  it('mode-cycle（shift+tab）与 paste-image（ctrl+v / ctrl+alt+v）改保留位：覆盖拒载 not-overridable；ctrl+alt+v 命中 paste-image', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('v', { ctrl: true, alt: true }), 'editor.paste-image')).toBe(true);
    const r1 = resolveKeybindings({ 'global.mode-cycle': 'f8' });
    expect(r1.rejections[0]).toMatchObject({ kind: 'not-overridable', actionId: 'global.mode-cycle' });
    const r2 = resolveKeybindings({ 'editor.paste-image': 'f8' });
    expect(r2.rejections[0]).toMatchObject({ kind: 'not-overridable', actionId: 'editor.paste-image' });
    // 覆盖他动作到保留键 shift+tab / ctrl+v / ctrl+alt+v → conflict 拒载
    const r3 = resolveKeybindings({ 'thinking.toggle': 'shift+tab' });
    expect(r3.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle' });
    const r4 = resolveKeybindings({ 'thinking.toggle': 'ctrl+v' });
    expect(r4.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle' });
    const r5 = resolveKeybindings({ 'thinking.toggle': 'ctrl+alt+v' });
    expect(r5.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle' });
  });

  it('第五形拒载 printable-reserved：主面覆盖单字符（含 shift+字母）拒载并点名「可打印键保留给文本输入」', () => {
    const r1 = resolveKeybindings({ 'thinking.toggle': 'q' });
    expect(r1.rejections[0]).toMatchObject({ kind: 'printable-reserved', actionId: 'thinking.toggle', binding: 'q' });
    expect(r1.rejections[0]?.detail).toContain('可打印键保留给文本输入');
    expect(r1.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']); // 回退缺省（Wave 8 R154 新缺省位）
    // shift+字母同属可打印保留
    const r2 = resolveKeybindings({ 'thinking.toggle': 'shift+a' });
    expect(r2.rejections[0]).toMatchObject({
      kind: 'printable-reserved',
      actionId: 'thinking.toggle',
      binding: 'shift+a',
    });
    // global.help 覆盖 '/' / '!' / '@' / '$' 四前缀触发符 → printable-reserved 拒；
    // 覆盖非前缀单字符 '?' / 'f' 与非单字符 'f1' → 受理且 keyText 随动（07 篇 L253 R161 勘正）
    for (const forbidden of ['/', '!', '@', '$']) {
      const rf = resolveKeybindings({ 'global.help': forbidden });
      expect(rf.rejections[0]).toMatchObject({
        kind: 'printable-reserved',
        actionId: 'global.help',
        binding: forbidden,
      });
    }
    const rHelpQ = resolveKeybindings({ 'global.help': '?' });
    expect(rHelpQ.rejections).toEqual([]);
    expect(new Keymap({ 'global.help': '?' }).keyText('global.help')).toBe('?');
    const rHelpF = resolveKeybindings({ 'global.help': 'f' });
    expect(rHelpF.rejections).toEqual([]);
    expect(new Keymap({ 'global.help': 'f' }).keyText('global.help')).toBe('f');
    // 单字符豁免不绕过冲突对拍：'h' 与 vim mode.motion 投影位撞键 → conflict 拒载回退缺省
    const rHelpH = resolveKeybindings({ 'global.help': 'h' });
    expect(rHelpH.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'global.help', binding: 'h' });
    expect(rHelpH.keysByAction.get('global.help')).toEqual(['?', 'shift+/', 'ctrl+x h']);
    const r4 = resolveKeybindings({ 'global.help': 'f1' });
    expect(r4.rejections).toEqual([]);
    expect(new Keymap({ 'global.help': 'f1' }).keyText('global.help')).toBe('f1');
  });
});

describe('3a 键位续批：R159 InputContext 位集 + ActionDef.when 可用性门', () => {
  // 基线上下文：编辑器在场 + 空稿 + 闲态 + 无任何模态面
  const BASE = INPUT_CTX.EDITOR | INPUT_CTX.DRAFT_EMPTY;

  it('位集判位：ctxHas 全位在 / ctxClear 全位不在', () => {
    expect(ctxHas(BASE, INPUT_CTX.EDITOR)).toBe(true);
    expect(ctxHas(BASE, INPUT_CTX.EDITOR | INPUT_CTX.BUSY)).toBe(false);
    expect(ctxClear(BASE, INPUT_CTX.BUSY, INPUT_CTX.OVERLAY)).toBe(true);
    expect(ctxClear(BASE | INPUT_CTX.POPUP, INPUT_CTX.POPUP)).toBe(false);
  });

  it('global.help when 门（R158 ① 翻档）：空稿 + 无模态面即开、不看任务运行态（忙态照开——修前红：忙态闭）；非空稿 / overlay / 弹层 / input-ask / 回搜 / 待靶各闭一腿', () => {
    const map = new Keymap();
    expect(map.actionAvailable('global.help', BASE)).toBe(true);
    expect(map.actionAvailable('global.help', BASE | INPUT_CTX.BUSY)).toBe(true); // R158 ①：去忙态闸
    for (const bit of [
      INPUT_CTX.INPUT_ASK,
      INPUT_CTX.OVERLAY,
      INPUT_CTX.POPUP,
      INPUT_CTX.JUMP_PENDING,
      INPUT_CTX.SEARCHING_HISTORY,
    ]) {
      expect(map.actionAvailable('global.help', BASE | bit), String(bit)).toBe(false);
    }
    // 非空稿（去 DRAFT_EMPTY 位）闭
    expect(map.actionAvailable('global.help', INPUT_CTX.EDITOR)).toBe(false);
  });

  it('chat 域与 ctrl+g / ctrl+v 同门 noModalSurface：弹层 / 浮层 / input-ask / 回搜闭，忙态与非空稿不闭', () => {
    const map = new Keymap();
    for (const id of [
      'chat.decrease-reasoning-effort',
      'chat.increase-reasoning-effort',
      'editor.external-edit',
      'editor.paste-image',
    ]) {
      expect(map.actionAvailable(id, BASE), id).toBe(true);
      expect(map.actionAvailable(id, INPUT_CTX.EDITOR | INPUT_CTX.BUSY), id).toBe(true); // 忙态非空稿照开
      for (const bit of [INPUT_CTX.POPUP, INPUT_CTX.OVERLAY, INPUT_CTX.INPUT_ASK, INPUT_CTX.SEARCHING_HISTORY]) {
        expect(map.actionAvailable(id, BASE | bit), `${id}:${bit}`).toBe(false);
      }
    }
  });

  it('leader 上下文门：去空稿闸与忙态闸、保留模态闸（忙态 + 非空稿可 arm；overlay / 弹层 / input-ask / 回搜 / 待靶不 arm）', () => {
    expect(leaderContextGate(BASE)).toBe(true);
    expect(leaderContextGate(INPUT_CTX.EDITOR | INPUT_CTX.BUSY)).toBe(true); // 忙态 + 非空稿——开
    for (const bit of [
      INPUT_CTX.OVERLAY,
      INPUT_CTX.POPUP,
      INPUT_CTX.INPUT_ASK,
      INPUT_CTX.SEARCHING_HISTORY,
      INPUT_CTX.JUMP_PENDING,
    ]) {
      expect(leaderContextGate(BASE | bit), String(bit)).toBe(false);
    }
  });

  it('actionMatchesWhen：键命中 ∧ 门开才真；when 缺席动作（thinking.toggle）恒可用', () => {
    const map = new Keymap();
    const altComma = key(',', { alt: true });
    expect(map.actionMatchesWhen(altComma, 'chat.decrease-reasoning-effort', BASE)).toBe(true);
    expect(map.actionMatchesWhen(altComma, 'chat.decrease-reasoning-effort', BASE | INPUT_CTX.POPUP)).toBe(false); // 弹层在场不生效
    expect(map.actionMatches(altComma, 'chat.decrease-reasoning-effort')).toBe(true); // 键命中不随门变——门是派发判据
    expect(map.actionAvailable('thinking.toggle', INPUT_CTX.POPUP)).toBe(true); // 无 when——到达即可用
    expect(map.actionAvailable('no.such-action', 0)).toBe(true);
  });
});

/* ---------------- Wave 8 键位契约泳道 1（R09 机制件 + R152 + R154 + R155 余项 + R160） ---------------- */

describe('Wave 8 R152：值形（数组 / 空数组解绑）与文法别名、f13–f24', () => {
  it('数组值形：多键备选受理且首键主提示（修前 settings-store 丢条 / 注册表 malformed）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': ['f9', 'f8'] });
    expect(r.rejections).toEqual([]);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['f9', 'f8']);
    const map = new Keymap({ 'thinking.toggle': ['f9', 'f8'] });
    expect(map.keyText('thinking.toggle')).toBe('f9');
    expect(map.actionMatches(key('f8'), 'thinking.toggle')).toBe(true);
    expect(map.actionMatches(key('f9'), 'thinking.toggle')).toBe(true);
    // 别名归一后重复条目去重保序（首见序——首键仍是主提示）
    const dedup = resolveKeybindings({ 'thinking.toggle': ['Control-Q', 'ctrl+q', 'f9'] });
    expect(dedup.keysByAction.get('thinking.toggle')).toEqual(['ctrl+q', 'f9']);
  });

  it('空数组 = 显式解绑：keyText 空串、零命中、缺省键让空（configured 在场即权威）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': [] });
    expect(r.rejections).toEqual([]);
    expect(r.keysByAction.get('thinking.toggle')).toEqual([]);
    const map = new Keymap({ 'thinking.toggle': [] });
    expect(map.keyText('thinking.toggle')).toBe('');
    // 解绑后让出的键可被别的动作占用（缺省键 ctrl+x t 已无持有者——同批另一覆盖取之零冲突）
    const freed = resolveKeybindings({ 'thinking.toggle': [], 'tools.toggle-expand': 'ctrl+x t' });
    expect(freed.rejections).toEqual([]);
    expect(freed.keysByAction.get('tools.toggle-expand')).toEqual(['ctrl+x t']);
  });

  it('修饰符任意序 + 别名归一受理（修前 malformed）：control / option / super|cmd|command→meta、`-` 分隔符、键名短别名', () => {
    const superKey = resolveKeybindings({ 'thinking.toggle': 'super+q' });
    expect(superKey.rejections).toEqual([]);
    expect(superKey.keysByAction.get('thinking.toggle')).toEqual(['meta+q']);
    const hyphen = resolveKeybindings({ 'tools.toggle-expand': 'Control-Q' });
    expect(hyphen.rejections).toEqual([]);
    expect(hyphen.keysByAction.get('tools.toggle-expand')).toEqual(['ctrl+q']);
    // 修饰序错不再畸形——归一为固序 ctrl+alt+meta+shift+
    const ordered = resolveKeybindings({ 'global.mode-cycle-back': 'shift+control+f9' });
    expect(ordered.rejections).toEqual([]);
    expect(ordered.keysByAction.get('global.mode-cycle-back')).toEqual(['ctrl+shift+f9']);
    // 键名短别名（反向短名表）与具名 f13–f24
    for (const [raw, canonical] of [
      ['esc', 'escape'],
      ['return', 'enter'],
      ['pgup', 'pageup'],
      ['pgdn', 'pagedown'],
      ['del', 'delete'],
      ['spacebar', 'space'],
      ['f13', 'f13'],
      ['F24', 'f24'],
    ] as const) {
      expect(normalizeBinding(raw), raw).toBe(canonical);
    }
    // 越界与残留畸形：f25、三段和弦、修饰在键后、重复修饰
    expect(normalizeBinding('f25')).toBeNull();
    expect(normalizeBinding('ctrl+x t y')).toBeNull();
    expect(normalizeBinding('a+ctrl')).toBeNull();
    expect(normalizeBinding('ctrl+control+a')).toBeNull();
    const bad = resolveKeybindings({ 'editor.undo': 'f25', 'editor.redo': 't+ctrl' });
    expect(bad.rejections.map((x) => x.kind)).toEqual(['malformed-binding', 'malformed-binding']);
  });

  it('既有 undo 别名 ctrl+- 在 `-` 分隔符文法下不破（键名 `-` 单字符合法）', () => {
    expect(normalizeBinding('ctrl+-')).toBe('ctrl+-');
    expect(normalizeBinding('ctrl--')).toBe('ctrl+-');
    expect(normalizeBinding('ctrl+_')).toBe('ctrl+_');
    expect(resolveKeybindings().rejections).toEqual([]);
  });
});

describe('Wave 8 R152：四遍冲突校验（分域唯一 / 遮蔽 / 主面保留 / 回退复查）', () => {
  it('回退复查：冲突回退后重跑倒排——回退缺省键撞已受理覆盖时一并拒载（修前零拒载）', () => {
    // 单键形：line-start 挪 ctrl+y 撞 yank 缺省位被拒 → 回退缺省 ctrl+a → 与已受理的
    // line-end→ctrl+a 撞车 → line-end 须一并拒载回退 ctrl+e（修前：line-end 受理生效）
    const single = resolveKeybindings({ 'editor.line-start': 'ctrl+y', 'editor.line-end': 'ctrl+a' });
    expect(single.rejections.map((x) => [x.kind, x.actionId, x.binding])).toEqual([
      ['conflict', 'editor.line-start', 'ctrl+y'],
      ['conflict', 'editor.line-end', 'ctrl+a'],
    ]);
    expect(single.keysByAction.get('editor.line-start')).toEqual(['home', 'ctrl+a', 'meta+left']);
    expect(single.keysByAction.get('editor.line-end')).toEqual(['end', 'ctrl+e', 'meta+right']);
    // 和弦形（裁决锁原例随缺省键迁新位）：thinking.toggle→ctrl+y 撞 yank 被拒 → 回退缺省
    // 和弦 ctrl+x t → 与已受理的 tools.toggle-expand→ctrl+x t 同和弦 → 一并拒载回退 ctrl+x o
    const chord = resolveKeybindings({ 'thinking.toggle': 'ctrl+y', 'tools.toggle-expand': 'ctrl+x t' });
    expect(chord.rejections.some((x) => x.kind === 'conflict' && x.actionId === 'tools.toggle-expand')).toBe(true);
    expect(chord.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']);
    expect(chord.keysByAction.get('tools.toggle-expand')).toEqual(['ctrl+x o']);
  });

  it('分域唯一：同域两动作覆盖到同键 → 两条全拒（表驱动——editor / chat / global 三域各一例）', () => {
    const pairs: Array<[string, string]> = [
      ['editor.line-start', 'editor.line-end'],
      ['chat.decrease-reasoning-effort', 'chat.increase-reasoning-effort'],
      ['global.open-transcript', 'global.open-warnings'],
    ];
    for (const [a, b] of pairs) {
      const r = resolveKeybindings({ [a]: 'f9', [b]: 'f9' });
      expect(r.rejections.map((x) => x.actionId).sort(), `${a}/${b}`).toEqual([a, b].sort());
      expect(
        r.rejections.every((x) => x.kind === 'conflict'),
        `${a}/${b}`,
      ).toBe(true);
      // 回退缺省
      expect(r.keysByAction.get(a)).toEqual(ACTION_CATALOG.find((d) => d.id === a)!.keys);
      expect(r.keysByAction.get(b)).toEqual(ACTION_CATALOG.find((d) => d.id === b)!.keys);
    }
  });

  it('遮蔽：editor.move-left → escape 拒（浮层收屏键不裸让）；editor.new-line → enter 放行（R25 ④ 裸 Enter 唯一放行重叠不动）', () => {
    const shadow = resolveKeybindings({ 'editor.move-left': 'escape' });
    expect(shadow.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'editor.move-left', binding: 'escape' });
    expect(shadow.keysByAction.get('editor.move-left')).toEqual(['left', 'ctrl+b']);
    const allowed = resolveKeybindings({ 'editor.new-line': 'enter' });
    expect(allowed.rejections).toEqual([]);
    expect(allowed.keysByAction.get('editor.new-line')).toEqual(['enter']);
    // 主面保留键显式遍：覆盖落 RESERVED_KEYS 六键之一 → conflict 点名保留键（非仅整集对拍侧证）
    for (const reserved of ['ctrl+c', 'ctrl+d', 'ctrl+v', 'ctrl+alt+v', 'shift+tab', 'escape']) {
      const r = resolveKeybindings({ 'global.open-warnings': reserved });
      expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'global.open-warnings', binding: reserved });
      expect(r.rejections[0]!.detail).toContain('保留键');
      expect(r.keysByAction.get('global.open-warnings')).toEqual(['f2']);
    }
  });

  it('即时生效：Keymap.rebind 原地重算键集与拒载清单（修前无 rebind 面——构造期只读）', () => {
    const map = new Keymap({ 'thinking.toggle': 'f9' });
    expect(map.keyText('thinking.toggle')).toBe('f9');
    map.rebind({ 'thinking.toggle': 'ctrl+y' }); // yank 缺省位——拒载回退
    expect(map.rejections.map((x) => x.kind)).toEqual(['conflict']);
    expect(map.keyText('thinking.toggle')).toBe('ctrl+x t');
    map.rebind({ 'thinking.toggle': ['f6', 'f5'] });
    expect(map.rejections).toEqual([]);
    expect(map.keyText('thinking.toggle')).toBe('f6');
    map.rebind(); // 无覆盖 = 回缺省册
    expect(map.keyText('thinking.toggle')).toBe('ctrl+x t');
    expect(map.rejections).toEqual([]);
  });
});

describe('Wave 8 R09：和弦文法入注册表 + leader 前缀可配', () => {
  it('两段和弦可作绑定值（修前 malformed）：ctrl+x t 受理且经和弦表解析命中 thinking.toggle', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+x t' });
    expect(r.rejections).toEqual([]);
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']);
    const map = new Keymap();
    // 和弦真源在注册表：leader 字母位 b/c/m/h 保留 + R154 增 o/t
    const underLeader = map.chords.completions.get('ctrl+x')!;
    expect(underLeader.get('b')).toBe('global.jobs');
    expect(underLeader.get('c')).toBe('global.copy-response');
    expect(underLeader.get('m')).toBe('global.model-picker');
    expect(underLeader.get('h')).toBe('global.help');
    expect(underLeader.get('t')).toBe('thinking.toggle');
    expect(underLeader.get('o')).toBe('tools.toggle-expand');
    expect(map.chords.prefixes.get('ctrl+x')).toBe(true); // leader 前缀位
    expect(map.leaderKeys()).toEqual(['ctrl+x']);
    // 单键事件恒不命中和弦（keyText 给和弦串作主提示）
    expect(map.keyText('thinking.toggle')).toBe('ctrl+x t');
    expect(map.actionMatches(key('t', { ctrl: true }), 'thinking.toggle')).toBe(false);
  });

  it('leader 前缀可配：global.leader 在册（缺省 ctrl+x、可覆盖）；改前缀后册内 leader 和弦随之重前缀', () => {
    const leader = ACTION_CATALOG.find((d) => d.id === 'global.leader')!;
    expect(leader).toMatchObject({ scope: 'global', keys: ['ctrl+x'], overridable: true });
    const moved = new Keymap({ 'global.leader': 'f9' });
    expect(moved.rejections).toEqual([]);
    expect(moved.leaderKeys()).toEqual(['f9']);
    expect(moved.keyText('thinking.toggle')).toBe('f9 t');
    expect(moved.chords.prefixes.get('f9')).toBe(true);
    expect(moved.chords.prefixes.has('ctrl+x')).toBe(false); // 旧前缀不再武装
    expect(moved.chords.completions.get('f9')!.get('t')).toBe('thinking.toggle');
    expect(moved.keyText('global.copy-response')).toBe('ctrl+o'); // 单键主提示不随 leader 动
  });

  it('leader 校验：单段前缀键 / 禁可打印字符与 AltGr / 主面保留键与既有键位拒（冲突回退缺省 ctrl+x）', () => {
    expect(resolveKeybindings({ 'global.leader': 'q' }).rejections[0]).toMatchObject({
      kind: 'printable-reserved',
      actionId: 'global.leader',
      binding: 'q',
    });
    expect(resolveKeybindings({ 'global.leader': 'ctrl+alt+q' }).rejections[0]).toMatchObject({
      kind: 'printable-reserved',
      actionId: 'global.leader',
    });
    expect(resolveKeybindings({ 'global.leader': 'ctrl+x t' }).rejections[0]).toMatchObject({
      kind: 'malformed-binding',
      actionId: 'global.leader',
    });
    for (const occupied of ['ctrl+z', 'ctrl+c', 'ctrl+t', 'f2']) {
      const r = resolveKeybindings({ 'global.leader': occupied });
      expect(r.rejections[0], occupied).toMatchObject({ kind: 'conflict', actionId: 'global.leader' });
      expect(r.keysByAction.get('global.leader'), occupied).toEqual(['ctrl+x']);
      // 回退缺省 leader 后，册内 leader 和弦仍挂 ctrl+x 前缀
      expect(new Keymap({ 'global.leader': occupied }).keyText('thinking.toggle'), occupied).toBe('ctrl+x t');
    }
  });

  it('arm 键占用既有律不翻：他动作挪上缺省 leader 键零拒载、占用者可点名（fail-loud 归装配位）；leader 显式改键落同键则两条全拒', () => {
    const occupied = new Keymap({ 'editor.move-left': 'ctrl+x' });
    expect(occupied.rejections).toEqual([]);
    expect(occupied.leaderArmOccupant()).toMatchObject({ id: 'editor.move-left' });
    expect(occupied.actionOccupying('ctrl+x')).toMatchObject({ id: 'editor.move-left' });
    expect(new Keymap().leaderArmOccupant()).toBeNull();
    expect(new Keymap().actionOccupying('ctrl+x')).toBeNull(); // global.leader 自身不算占用者
    // 显式 leader 与他动作同落 f9：两条全拒
    const both = resolveKeybindings({ 'global.leader': 'f9', 'editor.move-left': 'f9' });
    expect(both.rejections.map((x) => x.actionId).sort()).toEqual(['editor.move-left', 'global.leader']);
    expect(both.keysByAction.get('global.leader')).toEqual(['ctrl+x']);
  });

  it('和弦冲突校验：前缀遮蔽单键 / 完成键撞保留键 / 重复前缀 / 同和弦两动作 → 拒载点名', () => {
    // 前缀 ctrl+t 遮蔽 global.open-transcript 缺省单键
    expect(resolveKeybindings({ 'thinking.toggle': 'ctrl+t t' }).rejections[0]).toMatchObject({
      kind: 'conflict',
      actionId: 'thinking.toggle',
      binding: 'ctrl+t t',
    });
    // 完成键撞主面保留键（ctrl+c 中断）
    expect(resolveKeybindings({ 'thinking.toggle': 'ctrl+x ctrl+c' }).rejections[0]).toMatchObject({
      kind: 'conflict',
      actionId: 'thinking.toggle',
    });
    // 完成键 = 前缀（重按前缀保留给取消 / 续窗）
    expect(resolveKeybindings({ 'thinking.toggle': 'ctrl+x ctrl+x' }).rejections[0]).toMatchObject({
      kind: 'malformed-binding',
      actionId: 'thinking.toggle',
    });
    // 同和弦两动作：tools.toggle-expand 挪上 thinking.toggle 缺省和弦
    expect(resolveKeybindings({ 'tools.toggle-expand': 'ctrl+x t' }).rejections[0]).toMatchObject({
      kind: 'conflict',
      actionId: 'tools.toggle-expand',
    });
    // 可打印前缀（无修饰单字符）拒
    expect(resolveKeybindings({ 'thinking.toggle': 'q f9' }).rejections[0]).toMatchObject({
      kind: 'printable-reserved',
      actionId: 'thinking.toggle',
    });
    // 普通和弦（非 leader 前缀）合法受理：ctrl+y 不在册（yank 是 ctrl+y——换 ctrl+q 前缀例）
    const ordinary = resolveKeybindings({ 'thinking.toggle': 'ctrl+q t' });
    expect(ordinary.rejections).toEqual([]);
    const map = new Keymap({ 'thinking.toggle': 'ctrl+q t' });
    expect(map.chords.prefixes.get('ctrl+q')).toBe(false); // 普通和弦前缀位
    expect(map.chords.completions.get('ctrl+q')!.get('t')).toBe('thinking.toggle');
  });
});

describe('Wave 8 R154：global 作用域缺省键分流与 ctrl+o 真绑定', () => {
  it('册数 72 → 75 → 77（+global.leader / global.open-transcript / global.open-warnings + Wave 3b approval 两席）', () => {
    expect(ACTION_CATALOG).toHaveLength(77);
  });

  it('ctrl+t 命中 global.open-transcript 不命中 thinking.toggle；ctrl+x t 和弦命中 thinking.toggle、ctrl+x o 命中 tools.toggle-expand', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('t', { ctrl: true }), 'global.open-transcript')).toBe(true);
    expect(map.actionMatches(key('t', { ctrl: true }), 'thinking.toggle')).toBe(false);
    expect(map.chords.completions.get('ctrl+x')!.get('t')).toBe('thinking.toggle');
    expect(map.chords.completions.get('ctrl+x')!.get('o')).toBe('tools.toggle-expand');
    expect(ACTION_CATALOG.find((d) => d.id === 'global.open-transcript')).toMatchObject({
      scope: 'global',
      keys: ['ctrl+t'],
      overridable: true,
    });
    expect(ACTION_CATALOG.find((d) => d.id === 'thinking.toggle')).toMatchObject({
      keys: ['ctrl+x t'],
      overridable: true,
    });
    expect(ACTION_CATALOG.find((d) => d.id === 'tools.toggle-expand')).toMatchObject({
      keys: ['ctrl+x o'],
      overridable: true,
    });
  });

  it('global.copy-response 改真绑定单键 ctrl+o（可覆盖）+ ctrl+x c leader 分支别名；ctrl+o 不再命中工具卡开关', () => {
    const copy = ACTION_CATALOG.find((d) => d.id === 'global.copy-response')!;
    expect(copy).toMatchObject({ scope: 'global', keys: ['ctrl+o', 'ctrl+x c'], overridable: true });
    const map = new Keymap();
    expect(map.actionMatches(key('o', { ctrl: true }), 'global.copy-response')).toBe(true);
    expect(map.actionMatches(key('o', { ctrl: true }), 'tools.toggle-expand')).toBe(false);
    expect(map.keyText('global.copy-response')).toBe('ctrl+o');
    expect(map.chords.completions.get('ctrl+x')!.get('c')).toBe('global.copy-response');
    // 可改键：覆盖到空位生效、缺省键位 ctrl+o 让空
    const remapped = new Keymap({ 'global.copy-response': 'f5' });
    expect(remapped.rejections).toEqual([]);
    expect(remapped.keyText('global.copy-response')).toBe('f5');
    // 复制与转录两席带无模态面门（弹层 / 浮层 / 应答窗 / 回搜在场让位）
    expect(map.actionAvailable('global.copy-response', INPUT_CTX.EDITOR)).toBe(true);
    expect(map.actionAvailable('global.copy-response', INPUT_CTX.EDITOR | INPUT_CTX.POPUP)).toBe(false);
    expect(map.actionAvailable('global.open-transcript', INPUT_CTX.EDITOR | INPUT_CTX.OVERLAY)).toBe(false);
  });

  it('global.open-warnings 入册：缺省 f2、可覆盖；入册过多遍校验（他动作挪上 f2 拒、改绑空位生效）', () => {
    const warnings = ACTION_CATALOG.find((d) => d.id === 'global.open-warnings')!;
    expect(warnings).toMatchObject({ scope: 'global', keys: ['f2'], overridable: true });
    const map = new Keymap();
    expect(map.actionMatches(key('f2'), 'global.open-warnings')).toBe(true);
    // 新默认不让位（新默认让位机制后置）：他动作挪上 f2 → conflict 拒
    const taken = resolveKeybindings({ 'editor.move-left': 'f2' });
    expect(taken.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'editor.move-left', binding: 'f2' });
    expect(taken.keysByAction.get('editor.move-left')).toEqual(['left', 'ctrl+b']);
    expect(taken.keysByAction.get('global.open-warnings')).toEqual(['f2']);
    const moved = new Keymap({ 'global.open-warnings': 'f3' });
    expect(moved.rejections).toEqual([]);
    expect(moved.keyText('global.open-warnings')).toBe('f3');
  });
});

describe('Wave 8 R155 余项：编辑器族键集别名补齐款', () => {
  it('meta+left / meta+right 命中 line-start / line-end', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('left', { meta: true }), 'editor.line-start')).toBe(true);
    expect(map.actionMatches(key('right', { meta: true }), 'editor.line-end')).toBe(true);
    expect(map.actionMatches(key('left', { meta: true }), 'editor.move-word-left')).toBe(false); // meta ≠ alt
  });

  it('ctrl+h / shift+backspace 命中 delete-backward（兼修 legacy 0x08 ^H 退格丢失）', () => {
    const map = new Keymap();
    expect(map.actionMatches(key('h', { ctrl: true }), 'editor.delete-backward')).toBe(true);
    expect(map.actionMatches(key('backspace', { shift: true }), 'editor.delete-backward')).toBe(true);
  });

  it('ctrl+backspace / ctrl+shift+backspace / ctrl+alt+h 命中 delete-word-backward；ctrl+delete / ctrl+shift+delete 命中 delete-word-forward；shift+delete 命中 delete-forward；meta+backspace 命中 delete-to-line-start', () => {
    const map = new Keymap();
    for (const ev of [
      key('backspace', { ctrl: true }),
      key('backspace', { ctrl: true, shift: true }),
      key('h', { ctrl: true, alt: true }),
    ]) {
      expect(map.actionMatches(ev, 'editor.delete-word-backward')).toBe(true);
    }
    for (const ev of [key('delete', { ctrl: true }), key('delete', { ctrl: true, shift: true })]) {
      expect(map.actionMatches(ev, 'editor.delete-word-forward')).toBe(true);
    }
    expect(map.actionMatches(key('delete', { shift: true }), 'editor.delete-forward')).toBe(true);
    expect(map.actionMatches(key('backspace', { meta: true }), 'editor.delete-to-line-start')).toBe(true);
  });
});

describe('Wave 8 R160：拒载 detail 三段式（事实 + 出路）', () => {
  it('malformed 附示例；unknown-action / not-overridable / printable-reserved / conflict 各给出路', () => {
    const malformed = resolveKeybindings({ 'thinking.toggle': 'notakey' }).rejections[0]!;
    expect(malformed.detail).toContain('ctrl+a');
    expect(malformed.detail).toContain('page-down');
    expect(resolveKeybindings({ 'no.such': 'f9' }).rejections[0]!.detail).toContain('/help');
    expect(resolveKeybindings({ 'global.quit': 'f9' }).rejections[0]!.detail).toContain('不可覆盖');
    expect(resolveKeybindings({ 'thinking.toggle': 'q' }).rejections[0]!.detail).toContain('文本输入');
    expect(resolveKeybindings({ 'thinking.toggle': 'ctrl+d' }).rejections[0]!.detail).toContain('global.quit');
  });
});

describe('Wave 8 键位契约泳道 1 首轮冷读清偿（07 篇 L253 落码注——受理面 = 派发面 / 同前缀和弦冲突 / 值形与 AltGr 锁）', () => {
  it('F1 受理面 = 派发面：域外动作配两段和弦拒载并给出路（改单键）——editor.undo / editor.submit / history.fork-edit 三形（修前：受理且缺省键整体丢失、按下前缀后完成键入稿）', () => {
    const cases: Array<readonly [string, string, readonly string[]]> = [
      ['editor.undo', 'ctrl+x u', ACTION_CATALOG.find((d) => d.id === 'editor.undo')!.keys],
      ['editor.submit', 'ctrl+x enter', ['enter']],
      ['history.fork-edit', 'ctrl+x e', ['e']],
    ];
    for (const [actionId, chord, defaultKeys] of cases) {
      const r = resolveKeybindings({ [actionId]: chord });
      expect(r.rejections, actionId).toHaveLength(1);
      expect(r.rejections[0], actionId).toMatchObject({ kind: 'malformed-binding', actionId, binding: chord });
      expect(r.rejections[0]!.detail, actionId).toContain('单键'); // 出路（R160 三段式——事实 + 出路）
      expect(r.keysByAction.get(actionId), actionId).toEqual(defaultKeys); // 缺省键集原样（修前整体替换成和弦）
    }
    // 域内和弦照常受理（对照——预检按域判、非一律拒和弦）
    const inDomain = resolveKeybindings({
      'global.open-warnings': 'ctrl+x w',
      'chat.decrease-reasoning-effort': 'ctrl+q ,',
      'thinking.toggle': 'ctrl+q t',
      'tools.toggle-expand': 'ctrl+q o',
    });
    expect(inDomain.rejections).toEqual([]);
    expect(inDomain.keysByAction.get('thinking.toggle')).toEqual(['ctrl+q t']);
    expect(inDomain.keysByAction.get('global.open-warnings')).toEqual(['ctrl+x w']);
  });

  it('甲 b 同动作「单键 + 同前缀和弦」= 冲突拒（规范落码注②——codex its prefix shadows 同律；修前自遮蔽豁免致受理、单键成死键）', () => {
    const r = resolveKeybindings({ 'thinking.toggle': ['f6', 'f6 t'] });
    expect(r.rejections).toHaveLength(1);
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'thinking.toggle', binding: 'f6 t' });
    expect(r.rejections[0]!.detail).toContain('遮蔽');
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']); // 整条回退缺省
    // 数组序无关：和弦在前、单键在后同拒
    expect(resolveKeybindings({ 'thinking.toggle': ['f6 t', 'f6'] }).rejections[0]).toMatchObject({
      kind: 'conflict',
      actionId: 'thinking.toggle',
      binding: 'f6 t',
    });
    // 跨动作形既有律不翻（对照）：他动作单键在前缀位同拒、单键席照收
    const cross = resolveKeybindings({ 'tools.toggle-expand': 'f6 t', 'thinking.toggle': 'f6' });
    expect(cross.rejections.map((x) => [x.kind, x.actionId])).toEqual([['conflict', 'tools.toggle-expand']]);
    expect(cross.keysByAction.get('thinking.toggle')).toEqual(['f6']);
  });

  it('甲 须修 3 leader 值形两形锁：`[]` 解绑 → 册内 leader 和弦键集空、和弦表前缀空；多前缀数组 → 册内和弦逐前缀展开', () => {
    const unbound = new Keymap({ 'global.leader': [] });
    expect(unbound.rejections).toEqual([]);
    expect(unbound.leaderKeys()).toEqual([]);
    expect(unbound.actions.find((v) => v.id === 'thinking.toggle')!.keys).toEqual([]);
    expect(unbound.actions.find((v) => v.id === 'global.jobs')!.keys).toEqual([]);
    expect(unbound.keyText('thinking.toggle')).toBe('');
    expect(unbound.chords.prefixes.size).toBe(0);
    // 单键席不随 leader 解绑动（copy-response 单键 ctrl+o 照在、和弦别名失锚）
    expect(unbound.actions.find((v) => v.id === 'global.copy-response')!.keys).toEqual(['ctrl+o']);
    const multi = new Keymap({ 'global.leader': ['ctrl+x', 'f5'] });
    expect(multi.rejections).toEqual([]);
    expect(multi.leaderKeys()).toEqual(['ctrl+x', 'f5']);
    expect(multi.actions.find((v) => v.id === 'thinking.toggle')!.keys).toEqual(['ctrl+x t', 'f5 t']);
    expect(multi.chords.prefixes.get('ctrl+x')).toBe(true);
    expect(multi.chords.prefixes.get('f5')).toBe(true);
    expect(multi.keyText('thinking.toggle')).toBe('ctrl+x t'); // 首键主提示 = 首前缀
    expect(multi.chords.completions.get('f5')!.get('t')).toBe('thinking.toggle');
  });

  it('甲 a 和弦前缀 AltGr 拒（codex validate_binding_shape 同律——冷读 M5 存活位补锁）：ctrl+alt+x 前缀 → printable-reserved 回退缺省', () => {
    const r = resolveKeybindings({ 'thinking.toggle': 'ctrl+alt+x t' });
    expect(r.rejections[0]).toMatchObject({
      kind: 'printable-reserved',
      actionId: 'thinking.toggle',
      binding: 'ctrl+alt+x t',
    });
    expect(r.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']);
  });

  it('乙 S4 「主面保留键」conflict 形 detail 补出路句（R160 三段式——与其余四支同形；修前该支独缺出路）', () => {
    const r = resolveKeybindings({ 'global.open-warnings': 'ctrl+c' });
    expect(r.rejections[0]).toMatchObject({ kind: 'conflict', actionId: 'global.open-warnings', binding: 'ctrl+c' });
    expect(r.rejections[0]!.detail).toContain('保留键');
    expect(r.rejections[0]!.detail).toContain('请换一个键');
  });

  it('乙 S12 显式 leader 与他动作同键两条全拒（规范落码注④——主面唯一律；有意分歧于 codex 显式配置优先形）', () => {
    const both = resolveKeybindings({ 'global.leader': 'f9', 'thinking.toggle': 'f9' });
    expect(both.rejections.map((x) => x.actionId).sort()).toEqual(['global.leader', 'thinking.toggle']);
    expect(both.rejections.every((x) => x.kind === 'conflict')).toBe(true);
    expect(both.keysByAction.get('global.leader')).toEqual(['ctrl+x']);
    expect(both.keysByAction.get('thinking.toggle')).toEqual(['ctrl+x t']); // 回退缺省——册内和弦仍挂缺省前缀
    // 对照：对家不落同键时 leader 可落 f9（全拒只针对同键）
    expect(resolveKeybindings({ 'global.leader': 'f9', 'thinking.toggle': 'f6' }).rejections).toEqual([]);
  });
});

describe('Wave 8 泳道 1 冷读清偿：可和弦派发域单源判据与用户受理和弦动作', () => {
  it('F1 册内缺省和弦全落可和弦派发域（判据不变式——缺省席若迁出域即 backend 可派发过滤静默剔除）；前缀键自身与 editor / history / mode / list / pager 域外', () => {
    for (const def of ACTION_CATALOG) {
      for (const key of def.keys) {
        if (isChordBinding(key)) expect(isChordDispatchDomain(def), `${def.id} ${key}`).toBe(true);
      }
    }
    expect(isChordDispatchDomain(ACTION_CATALOG.find((d) => d.id === 'global.leader')!)).toBe(false); // 前缀键非和弦目标
    for (const def of ACTION_CATALOG) {
      if (
        def.scope === 'editor' ||
        def.scope === 'history' ||
        def.scope === 'mode' ||
        def.scope === 'list' ||
        def.scope === 'pager'
      ) {
        expect(isChordDispatchDomain(def), def.id).toBe(false);
      }
      if (def.scope === 'global' || def.scope === 'chat') {
        expect(isChordDispatchDomain(def), def.id).toBe(def.id !== 'global.leader');
      }
    }
    expect(chordDispatchableAction('thinking.toggle')).toBe(true);
    expect(chordDispatchableAction('editor.undo')).toBe(false);
    expect(chordDispatchableAction('no.such')).toBe(false); // 未知动作诚实 false
  });

  it('stagedChordActions：只列用户受理且含和弦的动作（缺省和弦不入列；冲突被拒者不入列；rebind 随动）', () => {
    expect(new Keymap().stagedChordActions()).toEqual([]); // 缺省册六条 leader 和弦不入列
    const map = new Keymap({ 'global.open-warnings': 'ctrl+x w', 'thinking.toggle': 'f6' });
    expect(map.stagedChordActions()).toEqual(['global.open-warnings']);
    // 与缺省同形的显式和弦仍是用户覆盖——入列（受理面 = 派发面按用户配置判）
    expect(new Keymap({ 'thinking.toggle': 'ctrl+x t' }).stagedChordActions()).toEqual(['thinking.toggle']);
    // 被冲突遍拒载者回退缺省、不入列
    const rejected = resolveKeybindings({ 'tools.toggle-expand': 'ctrl+x t' }); // 撞 thinking.toggle 缺省和弦
    expect(rejected.stagedChordActions).toEqual([]);
    map.rebind({ 'global.copy-response': ['ctrl+o', 'ctrl+q c'] });
    expect(map.stagedChordActions()).toEqual(['global.copy-response']);
    map.rebind();
    expect(map.stagedChordActions()).toEqual([]);
  });
});

describe('Wave 3b 审批域键位入册（R145 / R148(a)：册数 75 → 77，scope approval 隔离）', () => {
  it('approval.open-fullscreen（ctrl+a / ctrl+shift+a）与 approval.open-thread（o）入册且不与主面冲突', () => {
    expect(ACTION_CATALOG).toHaveLength(77);
    const full = ACTION_CATALOG.find((d) => d.id === 'approval.open-fullscreen');
    const thread = ACTION_CATALOG.find((d) => d.id === 'approval.open-thread');
    expect(full).toMatchObject({
      scope: 'approval',
      keys: ['ctrl+a', 'ctrl+shift+a'],
      overridable: true,
    });
    expect(thread).toMatchObject({
      scope: 'approval',
      keys: ['o'],
      overridable: true,
    });
    // 缺省解析零冲突（ctrl+a 与 editor.line-start 按 scope 隔离；o 与 mode.enter-insert 按 scope 隔离）
    const resolved = resolveKeybindings();
    expect(resolved.rejections).toEqual([]);
    expect(resolved.keysByAction.get('approval.open-fullscreen')).toEqual(['ctrl+a', 'ctrl+shift+a']);
    expect(resolved.keysByAction.get('approval.open-thread')).toEqual(['o']);
    // 可覆盖且审批域允许改绑单字符（如 't'）或修饰键（如 'ctrl+g' 不与主面撞）；域内撞键拒载
    expect(resolveKeybindings({ 'approval.open-fullscreen': 'ctrl+g' }).rejections).toEqual([]);
    expect(resolveKeybindings({ 'approval.open-thread': 't' }).rejections).toEqual([]);
    const innerConflict = resolveKeybindings({ 'approval.open-fullscreen': 'o' });
    expect(innerConflict.rejections).toHaveLength(1);
    expect(innerConflict.rejections[0]?.kind).toBe('conflict');
    // approval 域非和弦派发域
    expect(isChordDispatchDomain(full!)).toBe(false);
    expect(isChordDispatchDomain(thread!)).toBe(false);
  });
});
