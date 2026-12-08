/**
 * 编辑组件单测（事件分发端到端）：四路事件 → handleEvent 消费裁决——
 * 键位表（提交 / 换行 / 移动 / 删除族 / undo 双绑）、ctrl+c 透传、
 * ↑/↓ 历史触发判据、jump 两态、IME / paste 路、release 相忽略。
 */
import { describe, expect, it, vi } from 'vitest';
import { CellGrid, InputDecoder } from '../../engine/index.js';
import { Keymap } from '../keys/registry.js';
import { Editor, type EditorSubmitOptions } from './editor.js';

/** 键事件便捷构造 */
function key(
  k: string,
  mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; phase?: 'press' | 'repeat' | 'release' } = {},
): {
  kind: 'key';
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  phase: 'press' | 'repeat' | 'release';
} {
  return {
    kind: 'key',
    key: k,
    ctrl: mods.ctrl ?? false,
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    meta: mods.meta ?? false,
    phase: mods.phase ?? 'press',
  };
}

/** 文本事件 */
function text(t: string): { kind: 'text'; text: string } {
  return { kind: 'text', text: t };
}

describe('Editor 文本 / 键基础路', () => {
  it('text 事件插入 + onChange 携全文', () => {
    const editor = new Editor();
    const spy = vi.fn();
    editor.model.onChange = spy;
    expect(editor.handleEvent(text('hello'))).toBe(true);
    expect(editor.getText()).toBe('hello');
    expect(spy).toHaveBeenCalledWith('hello');
  });

  it('enter 提交：onSubmit 携 trim 文、框全清、入册历史', () => {
    const submitted: string[] = [];
    const editor = new Editor({ onSubmit: (t) => submitted.push(t) });
    editor.handleEvent(text('  hi  '));
    expect(editor.handleEvent(key('enter'))).toBe(true);
    expect(submitted).toEqual(['hi']);
    expect(editor.getText()).toBe('');
    // ↑ 回溯历史——证明已入册
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('hi');
  });

  it('空框 enter：消费但不回调', () => {
    const spy = vi.fn();
    const editor = new Editor({ onSubmit: spy });
    expect(editor.handleEvent(key('enter'))).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it('shift+enter 与 ctrl+j 换行', () => {
    const editor = new Editor();
    editor.handleEvent(text('ab'));
    editor.handleEvent(key('enter', { shift: true }));
    editor.handleEvent(key('j', { ctrl: true }));
    expect(editor.getText()).toBe('ab\n\n');
  });

  it('ctrl+c 透传不消费（归上层 abort 路）', () => {
    const editor = new Editor();
    editor.handleEvent(text('ab'));
    expect(editor.handleEvent(key('c', { ctrl: true }))).toBe(false);
    expect(editor.getText()).toBe('ab');
  });

  it('release 相忽略不消费', () => {
    const editor = new Editor();
    expect(editor.handleEvent(key('enter', { phase: 'release' }))).toBe(false);
  });

  it('未绑定键不消费（escape / tab / f1）', () => {
    const editor = new Editor();
    expect(editor.handleEvent(key('escape'))).toBe(false);
    expect(editor.handleEvent(key('tab'))).toBe(false);
    expect(editor.handleEvent(key('f1'))).toBe(false);
  });
});

describe('Editor 编辑键位', () => {
  it('backspace 删字符、ctrl+w 删词', () => {
    const editor = new Editor();
    editor.handleEvent(text('foo bar'));
    editor.handleEvent(key('backspace'));
    expect(editor.getText()).toBe('foo ba');
    editor.handleEvent(key('w', { ctrl: true }));
    expect(editor.getText()).toBe('foo ');
  });

  it('ctrl+u 删至行首、ctrl+k 删至行尾', () => {
    const editor = new Editor();
    editor.handleEvent(text('abcdef'));
    editor.handleEvent(key('left'));
    editor.handleEvent(key('left')); // col 4
    editor.handleEvent(key('u', { ctrl: true }));
    expect(editor.getText()).toBe('ef');
    editor.handleEvent(key('e', { ctrl: true }));
    editor.handleEvent(key('k', { ctrl: true }));
    expect(editor.getText()).toBe('ef');
  });

  it('undo 双绑：kitty 轨 ctrl+- 与 legacy 轨 ctrl+_', () => {
    const editor = new Editor();
    editor.handleEvent(text('abc'));
    expect(editor.handleEvent(key('-', { ctrl: true }))).toBe(true);
    expect(editor.getText()).toBe('');
    editor.handleEvent(text('xy'));
    expect(editor.handleEvent(key('_', { ctrl: true }))).toBe(true);
    expect(editor.getText()).toBe('');
  });

  it('词向移动 alt+b / alt+f', () => {
    const editor = new Editor();
    editor.handleEvent(text('ab cd'));
    editor.handleEvent(key('b', { alt: true }));
    expect(editor.model.getCursor().col).toBe(3);
    editor.handleEvent(key('b', { alt: true }));
    expect(editor.model.getCursor().col).toBe(0);
    editor.handleEvent(key('f', { alt: true }));
    expect(editor.model.getCursor().col).toBe(2);
  });

  it('pageup / pagedown 消费', () => {
    const editor = new Editor();
    editor.handleEvent(text('a\nb\nc\nd\ne'));
    expect(editor.handleEvent(key('pageup'))).toBe(true);
    expect(editor.handleEvent(key('pagedown'))).toBe(true);
  });
});

describe('Editor 历史触发判据（↑/↓）', () => {
  function editorWithHistory(): Editor {
    const editor = new Editor();
    editor.handleEvent(text('one'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('two'));
    editor.handleEvent(key('enter'));
    return editor;
  }

  it('空框 ↑ 回溯、连按向旧、↓ 回新、末回草稿', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('up')); // → 'two'（最新）
    expect(editor.getText()).toBe('two');
    editor.handleEvent(key('up')); // → 'one'
    expect(editor.getText()).toBe('one');
    editor.handleEvent(key('up')); // 尽头 no-op
    expect(editor.getText()).toBe('one');
    editor.handleEvent(key('down')); // → 'two'
    expect(editor.getText()).toBe('two');
    editor.handleEvent(key('down')); // → 草稿（空框）
    expect(editor.getText()).toBe('');
  });

  it('非首视觉行 ↑ 为移动非历史', () => {
    const editor = editorWithHistory();
    editor.handleEvent(text('hello'));
    editor.handleEvent(key('up')); // 单视觉行——R55 越界落位：落文本首 (0,0)（修前 no-op）
    expect(editor.getText()).toBe('hello');
    expect(editor.model.isBrowsingHistory()).toBe(false);
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 0 });
  });

  it('R55 导航闸：fresh 非空草稿行首 ↑ 不翻历史（修前红：col===0 判据翻到史目）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(text('draft'));
    editor.handleEvent(key('a', { ctrl: true })); // 行首
    expect(editor.model.getCursor().col).toBe(0);
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('draft'); // 修前红：'two'
    expect(editor.model.isBrowsingHistory()).toBe(false);
  });

  it('R55 导航闸：空框 ↑ 回溯 + 召回后光标恒归条目末尾（多行条目归末行行尾）', () => {
    const editor = new Editor();
    editor.handleEvent(text('l1\nl2\nl3'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(key('up')); // 空框 ↑ → 召回
    expect(editor.getText()).toBe('l1\nl2\nl3');
    expect(editor.model.getCursor()).toEqual({ line: 2, col: 2 }); // 归末（修前红：归首 (0,0)）
  });

  it('R55 导航闸：召回条目后光标移进内部再按 ↓ 只做普通移动（「已在浏览态即翻」退役——修前红：末视觉行即翻回草稿）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('up')); // 空框 → 'two'（光标归末 (0,3)）
    editor.handleEvent(key('left')); // 移进内部 (0,2)
    editor.handleEvent(key('down'));
    expect(editor.getText()).toBe('two'); // 修前红：''（翻回草稿）
    expect(editor.model.isBrowsingHistory()).toBe(true);
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 3 }); // 单视觉行 ↓ 越界 → 落文本末 (0,3)
  });

  it('R55 导航闸：多行召回条目内部 ↑/↓ 是视觉行移动、首/末视觉行再按落文本首/末', () => {
    const editor = new Editor();
    editor.handleEvent(text('aa\nbb'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(key('up')); // → 'aa\nbb'，光标归末 (1,2)
    editor.handleEvent(key('up')); // 已在最旧端（navigateHistory 返 false）→ 落普通 moveUp 到 (0,2)
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 2 });
    editor.handleEvent(key('up')); // 光标在内部 (0,2) 闸关 → 首视觉行再 ↑ 落文本首 (0,0)
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 0 });
    expect(editor.getText()).toBe('aa\nbb');
    editor.handleEvent(key('right')); // 移进内部 (0,1)
    editor.handleEvent(key('down')); // 视觉行下移 → (1,1)
    expect(editor.model.getCursor()).toEqual({ line: 1, col: 1 });
    editor.handleEvent(key('down')); // 末视觉行再 ↓ → 落文本末 (1,2)
    expect(editor.model.getCursor()).toEqual({ line: 1, col: 2 });
    editor.handleEvent(key('down')); // 光标在文本末 ∧ 文本 = 上次召回 → 越过最新清为空稿
    expect(editor.getText()).toBe('');
    expect(editor.model.isBrowsingHistory()).toBe(false);
  });

  it('R55 导航闸：还原草稿后再按 ↑ 不翻（文本 ≠ 上次召回条目——draft 恒非空已不可达，此处锁 lastRecalledText 清账律）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('up')); // → 'two'
    editor.handleEvent(key('down')); // → 草稿（空）——lastRecalledText 清账
    editor.handleEvent(text('new draft'));
    editor.handleEvent(key('a', { ctrl: true })); // 行首（文本首）
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('new draft'); // 不翻——非空且 ≠ 上次召回
    editor.handleEvent(key('e', { ctrl: true })); // 行尾（文本末）
    editor.handleEvent(key('down'));
    expect(editor.getText()).toBe('new draft'); // 不翻
  });

  it('R55 导航闸：在召回条目上编辑后 ↑/↓ 拒翻（任何编辑动作清 lastRecalledText——修前红：浏览态即翻）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('up')); // → 'two'（光标归末）
    editor.handleEvent(text('!')); // 编辑 → 退出浏览、清 lastRecalledText
    editor.handleEvent(key('e', { ctrl: true })); // 文本末
    editor.handleEvent(key('down'));
    expect(editor.getText()).toBe('two!');
    expect(editor.model.isBrowsingHistory()).toBe(false);
    editor.handleEvent(key('a', { ctrl: true })); // 文本首
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('two!'); // 修前红：被换成史目
  });

  it('R55 翻阅键 ctrl+p / ctrl+n（model-cycle 让位）：ctrl+p 同 ↑、ctrl+n 同 ↓', () => {
    const editor = editorWithHistory();
    expect(editor.handleEvent(key('p', { ctrl: true }))).toBe(true); // 空框翻阅
    expect(editor.getText()).toBe('two');
    expect(editor.handleEvent(key('p', { ctrl: true }))).toBe(true);
    expect(editor.getText()).toBe('one');
    editor.handleEvent(key('left')); // 移进内部 (0,2)——闸关
    editor.handleEvent(key('n', { ctrl: true })); // ↓ 语义 = 普通移动（单行越界落文本末 (0,3)）
    expect(editor.getText()).toBe('one');
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 3 });
    editor.handleEvent(key('n', { ctrl: true })); // 文本末 ∧ = 上次召回 → 'two'
    expect(editor.getText()).toBe('two');
    editor.handleEvent(key('n', { ctrl: true })); // 越过最新 → 空稿
    expect(editor.getText()).toBe('');
  });
});

describe('Editor jump 词向两态', () => {
  it('ctrl+] 进入待靶、下一字符为跳转靶（text 路）', () => {
    const editor = new Editor();
    editor.handleEvent(text('foo bar baz'));
    editor.model.moveHome();
    expect(editor.handleEvent(key(']', { ctrl: true }))).toBe(true);
    expect(editor.handleEvent(text('b'))).toBe(true);
    expect(editor.model.getCursor().col).toBe(4);
    expect(editor.getText()).toBe('foo bar baz'); // 靶字符未入正文
  });

  it('escape 取消待靶、后续字符正常入文', () => {
    const editor = new Editor();
    editor.handleEvent(key(']', { ctrl: true }));
    editor.handleEvent(key('escape'));
    editor.handleEvent(text('x'));
    expect(editor.getText()).toBe('x');
  });

  it('ctrl+alt+] 反向跳', () => {
    const editor = new Editor();
    editor.handleEvent(text('foo bar'));
    editor.handleEvent(key(']', { ctrl: true, alt: true }));
    editor.handleEvent(text('f'));
    expect(editor.model.getCursor().col).toBe(0);
  });

  it('多字符 text 事件（legacy 轨游程合并形）：首字符为靶、余字符完整入文不丢', () => {
    // legacy 轨 input.ts textRun 同 chunk 连续可打印合并单 text 事件——快打/
    // 忙帧攒批真实可达（kitty 轨逐事件无此形）。首字素作跳靶后余字素须经
    // insertText 补入正文（修前余字素无去向——丢字跑红实证）。
    const editor = new Editor();
    editor.handleEvent(text('foo bar baz'));
    editor.model.moveHome();
    expect(editor.handleEvent(key(']', { ctrl: true }))).toBe(true);
    expect(editor.handleEvent(text('bcd'))).toBe(true); // 单事件三字符
    // 靶 'b'（bar 的 b，col 4）作跳转消费 + 余 'cd' 落靶位后 → 光标 4+2=6
    expect(editor.model.getCursor().col).toBe(6);
    // 首字符未入文（文本仅长 +2）、余字符完整入文（修前余字符丢——11 字不变）
    expect(editor.getText()).toBe('foo cdbar baz');
  });

  it('jump 待靶态组合字素整素作靶（肤质修饰不劈不产悬空残段）', () => {
    // legacy 轨 textRun 同 chunk 连续可打印合并单 text 事件且不按字素切分——
    // 组合字素（emoji+肤质修饰）作为首输入到达时，码点切分把「👍🏽」（2 码点
    // 1 字素）劈成「靶+残段」：残段（悬空肤质修饰符）被 insertText 插入正文
    // 产生文本污染（修前 'hi👍🏽!' 变 'hi🏽👍🏽!'——修饰符凭空插到靶位前）。
    const editor = new Editor();
    editor.setText('hi👍🏽!');
    editor.model.moveHome(); // 光标归首——前向跳可命中靶（setText 光标归尾）
    expect(editor.handleEvent(key(']', { ctrl: true }))).toBe(true);
    expect(editor.handleEvent(text('👍🏽'))).toBe(true); // 单事件整字素（2 码点 1 字素）
    // 整字素作靶：正文不变（修前悬空修饰符插入 → 'hi🏽👍🏽!'）
    expect(editor.getText()).toBe('hi👍🏽!');
    // 光标落靶字素首列（'hi' 后）
    expect(editor.model.getCursor().col).toBe(2);
  });

  it('kitty 轨 astral 可打印走 ime 提交路：待靶态仍消费跳靶（真解码器全链）', () => {
    // input.ts plain 判据 text.length === 1 使 astral 码点（UTF-16 长 2）恒
    // false → dispatchImeText → ime committed 事件到达 editor。修前 ime 分支
    // 不查 jumpPending：emoji 被当普通提交插入正文 + 待靶态残留误吃下一普通
    // 字符（修前 'x' 被吃作靶、正文不见 x）。
    const decoder = new InputDecoder();
    const editor = new Editor();
    editor.setText('a👉b');
    editor.model.moveHome(); // 光标归首——前向跳可命中靶（setText 光标归尾）
    const pump = (): void => {
      for (const ev of decoder.take()) editor.handleEvent(ev);
    };
    expect(editor.handleEvent(key(']', { ctrl: true }))).toBe(true);
    // kitty CSI u 携 astral 文本（👉 = U+1F449 = 128073）→ ime committed 路
    decoder.feed('\x1b[128073;;128073u');
    pump();
    // emoji 被 jump 消费：不入正文、光标落靶位（'a' 后）
    expect(editor.getText()).toBe('a👉b');
    expect(editor.model.getCursor().col).toBe(1);
    // 待靶态已清：紧随普通 'x' 不被误吃（正常入文）
    editor.handleEvent(text('x'));
    expect(editor.getText()).toBe('ax👉b');
  });

  it('setText 整稿替换清待靶态：外部清稿后首字符不被吞作跳靶（挖掘 26 轮 [2]——修前红）', () => {
    // 外部清稿/回填路（ctrl+d 清空腿 / inputAsk 激活与 abort 残稿清 / 斜杠
    // 命令回填）经 setText 绕 handleEvent 单源锚——修前待靶态残留，用户下一
    // 首字素被静默吞作靶（清稿后稿空 jumpToChar 无命中，净效果纯丢首字符）
    const editor = new Editor();
    editor.handleEvent(text('hello world'));
    expect(editor.handleEvent(key(']', { ctrl: true }))).toBe(true);
    editor.setText(''); // 外部清稿（tui-backend 三处清稿路同形）
    editor.handleEvent(text('abc'));
    expect(editor.getText()).toBe('abc'); // 修前 'bc'——首字符被吞
    // 斜杠命令回填变体：待靶后整稿回填同律清态（回填稿上首输入正常入文）
    editor.handleEvent(key(']', { ctrl: true }));
    editor.setText('/rename');
    editor.handleEvent(text(' x'));
    expect(editor.getText()).toBe('/rename x'); // 修前空格被吞作靶——'x' 顶前成 '/renamex'
  });
});

describe('Editor IME 与粘贴', () => {
  it('组字增量挂预编辑、提交落正文清预编辑', () => {
    const editor = new Editor();
    editor.handleEvent({ kind: 'ime', text: '中', committed: false });
    expect(editor.model.pendingPreedit).toBe('中');
    expect(editor.getText()).toBe('');
    expect(editor.handleEvent({ kind: 'ime', text: '中文', committed: true })).toBe(true);
    expect(editor.model.pendingPreedit).toBeNull();
    expect(editor.getText()).toBe('中文');
  });

  it('I5 锁② IME 穿透回归锁：预编辑期非提交键先冲刷再派发（decoder 层 input.ts 冲刷执法 + editor 组合实证）', () => {
    // 真解码器 → editor 全链（冲刷执法在 InputDecoder.emitKey——预编辑挂起时
    // 键事件先冲刷为提交再入队，键效后达）。流式组字节拍：主流终端 CSI 0 首
    // 发单发提交、跟随窗内再发构成前缀链 → 回溯开 session 转组字中。
    const decoder = new InputDecoder();
    const editor = new Editor();
    const pump = (): void => {
      for (const ev of decoder.take()) editor.handleEvent(ev);
    };
    // 一拍：单发提交「中」（无 session——立即交付零延迟）
    decoder.feed('\x1b[0;;20013u');
    pump();
    expect(editor.getText()).toBe('中');
    // 二拍：跟随窗内前缀链「中国」（20013=中 22269=国）→ 回溯开 session 组字中
    decoder.feed('\x1b[0;;20013:22269u');
    pump();
    expect(decoder.composing).toBe(true); // 预编辑在途
    expect(editor.model.pendingPreedit).toBe('中国'); // editor 侧挂起渲染
    expect(editor.getText()).toBe('中'); // 组字不落正文
    // 三拍：预编辑期到达非提交键（left）——冲刷先于键派发（事件序单源断言）
    decoder.feed('\x1b[D');
    const events = decoder.take();
    expect(events).toEqual([
      { kind: 'ime', text: '中国', committed: true }, // 先冲刷为提交
      { kind: 'key', key: 'left', ctrl: false, alt: false, shift: false, meta: false, phase: 'press' }, // 键效后达
    ]);
    for (const ev of events) editor.handleEvent(ev);
    expect(decoder.composing).toBe(false); // session 收口
    // 已知边界（input.ts 注释在案）：流式首块「中」已交付不可撤，冲刷全文
    // 「中国」致前缀重复——文档化行为，非缺陷
    expect(editor.getText()).toBe('中中国');
    expect(editor.model.pendingPreedit).toBeNull();
    // 键效后达实证：冲刷插入后光标在 3，left 后到 → 2（若键先达则插入位点不同）
    expect(editor.model.getCursor().col).toBe(2);
    expect(editor.model.getCursor().line).toBe(0);
  });

  it('粘贴整段入正文（多行直接呈现）', () => {
    const editor = new Editor();
    expect(editor.handleEvent({ kind: 'paste', text: 'a\r\nb' })).toBe(true);
    expect(editor.model.getLines()).toEqual(['a', 'b']);
  });

  it('R57 ① 粘贴专用消毒：剥 CSI 整段与除 LF / TAB 外控制字（OSC 只剥 ESC；TAB 原样入稿不展开）', () => {
    const editor = new Editor();
    editor.handleEvent({ kind: 'paste', text: '\x1b[31m红\x1b[0m\x07\x00\x7f\t下\r\n行' });
    expect(editor.getText()).toBe('红\t下\n行'); // 修前红：带 CSI 与控制字
    const editor2 = new Editor();
    editor2.handleEvent({ kind: 'paste', text: '前\x1b]0;title\x07后' });
    expect(editor2.getText()).toBe('前]0;title后'); // OSC 只剥 ESC（+ BEL 控制字）
  });

  it('R57 ② 引用块续写：`> ` 行非 `!` 稿多行粘贴逐行续 `> `、尾补两换行（单尾 LF 不续、空行续 `> `）', () => {
    const editor = new Editor();
    editor.handleEvent(text('> 引用'));
    editor.handleEvent({ kind: 'paste', text: 'a\nb\n' });
    expect(editor.getText()).toBe('> 引用a\n> b\n\n'); // 修前红：'> 引用a\nb\n'
    const editor2 = new Editor();
    editor2.handleEvent(text('> '));
    editor2.handleEvent({ kind: 'paste', text: '第一\n\n第二' });
    expect(editor2.getText()).toBe('> 第一\n> \n> 第二\n\n');
    // 单行粘贴不触发续写
    const editor3 = new Editor();
    editor3.handleEvent(text('> '));
    editor3.handleEvent({ kind: 'paste', text: '单行' });
    expect(editor3.getText()).toBe('> 单行');
  });

  it('R57 ② 引用块续写边界：`!` 稿不续；超阈大粘贴续写在阈值判定前预处理，登记原文保留引用前缀且尾补两换行', () => {
    const bang = new Editor();
    bang.handleEvent(text('!echo'));
    bang.handleEvent(key('enter', { shift: true }));
    bang.handleEvent(text('> '));
    bang.handleEvent({ kind: 'paste', text: 'a\nb' });
    expect(bang.getText()).toContain('> a\nb');
    expect(bang.getText()).not.toContain('> b\n\n');
    // 超阈粘贴（>20 行）：续写在阈值判定前预处理，原行恰为 `> ` 在行尾直接替换免留悬空空引用，登记原文每行含引用前缀且尾补两换行
    const big = new Editor();
    big.handleEvent(text('> '));
    const lines22 = Array.from({ length: 22 }, (_, i) => `L${i + 1}`).join('\n');
    big.handleEvent({ kind: 'paste', text: lines22 });
    const expectedQuoted = Array.from({ length: 22 }, (_, i) => `> L${i + 1}`).join('\n');
    expect(big.getText()).toMatch(/^\[paste #1 \+22 lines\]\n\n$/);
    expect(big.getExpandedText()).toBe(`${expectedQuoted}\n\n`);
  });
});

describe('Editor 帽随几何重算（批 10k 遗漏修——resize 重接线）', () => {
  it('setMaxVisibleLines：呈现帽随动 + page 键步幅随动', () => {
    const editor = new Editor({ maxVisibleLines: 5 });
    for (const ch of 'abcdef') editor.handleEvent(text(ch)); // 单行 6 字符（宽 80 不折行）
    editor.handleEvent(key('enter', { shift: true })); // 第二行
    expect(editor.measure(80)).toBe(4); // 内容 2 + 垫 2（Phase 0 P0-G：呈现最小高 1——V-0 注③ 框退役零占位）
    editor.setMaxVisibleLines(1); // 终端缩窗——帽随几何收紧
    expect(editor.measure(80)).toBe(3); // 帽 1 辖上限 + 垫 2
    const at = (): number => editor.model.currentVisualLine(editor.model.visualLines());
    editor.model.moveUp(); // 回首行——步幅可观测（光标本在末行时任何步幅都落末行）
    expect(at()).toBe(0);
    // 键名取册面真名 pageup / pagedown（R69 落码批勘正：原写 'page-down' 与册面
    // 'pagedown' 不匹配、handleEvent 空转——断言恒真属假绿锁）
    editor.handleEvent(key('pageup'));
    expect(at()).toBe(0); // 首行再翻不越界
    editor.handleEvent(key('pagedown')); // page-down 步幅 = 帽（1 行视口整页）
    expect(at()).toBe(1);
  });

  it('翻 Infinity 后 page 步幅有限且翻页不越界（R69 inline 无显式帽——修前红：步幅与呈现帽同源 = Infinity，pagedown 直跳稿尾 / pageup 直跳稿首）', () => {
    const editor = new Editor({ maxVisibleLines: Infinity });
    editor.handleEvent({ kind: 'paste', text: Array.from({ length: 18 }, (_, i) => `L${i}`).join('\n') }); // 18 行阈内整段入框
    const at = (): number => editor.model.currentVisualLine(editor.model.visualLines());
    editor.model.moveHome();
    for (let i = 0; i < 17; i++) editor.model.moveUp(); // 光标到首行
    expect(at()).toBe(0);
    editor.handleEvent(key('pageup'));
    expect(at()).toBe(0); // 稿首再翻不越界
    editor.handleEvent(key('pagedown')); // 未渲染过——步幅退有限缺省
    const afterFirst = at();
    expect(Number.isFinite(afterFirst)).toBe(true);
    expect(afterFirst).toBeGreaterThan(0);
    expect(afterFirst).toBeLessThan(17); // 修前：Infinity 步幅直跳末行 17
    for (let i = 0; i < 20; i++) editor.handleEvent(key('pagedown')); // 连翻到尾
    expect(at()).toBe(17); // 末行再翻不越界（停在末行）
    // 步幅 = 上次渲染的内容视口高（夹态 5 行视口 → 整页 5 行——帽非有限时不翻过头 / 不足）
    const grid = new CellGrid(80, 5);
    editor.render(grid, { row: 0, col: 0, width: 80, height: 5 });
    editor.model.moveHome();
    for (let i = 0; i < 17; i++) editor.model.moveUp(); // 回首行
    editor.handleEvent(key('pagedown'));
    expect(at()).toBe(5);
    editor.handleEvent(key('pageup'));
    expect(at()).toBe(0); // 5 − 5 = 0
    editor.handleEvent(key('pagedown'));
    editor.handleEvent(key('pagedown'));
    expect(at()).toBe(10);
  });
});

describe('Editor 候跑提交（挂账解挂批——动作保留；R25 ③ 起缺省键让位 Tab、alt+enter 归换行键集）', () => {
  it('alt+enter 换行不提交（R25 ③——codex insert_newline 同列；修前红锚：alt+enter 候跑提交）', () => {
    const calls: Array<[string, { queueFollowUp?: boolean } | undefined]> = [];
    const editor = new Editor({ onSubmit: (t, opts) => calls.push([t, opts]) });
    editor.handleEvent(text('候跑文'));
    expect(editor.handleEvent(key('enter', { alt: true }))).toBe(true);
    expect(calls).toEqual([]); // 未提交
    expect(editor.getText()).toBe('候跑文\n'); // 换行入稿
  });

  it('候跑动作用户自绑键（ctrl+enter）仍携候跑标记提交；enter 提交无标记', () => {
    const calls: Array<[string, { queueFollowUp?: boolean } | undefined]> = [];
    const editor = new Editor({
      onSubmit: (t, opts) => calls.push([t, opts]),
      keymap: new Keymap({ 'editor.queue-followup': 'ctrl+enter' }),
    });
    editor.handleEvent(text('候跑文'));
    expect(editor.handleEvent(key('enter', { ctrl: true }))).toBe(true);
    editor.handleEvent(text('普通文'));
    expect(editor.handleEvent(key('enter'))).toBe(true);
    // 两提交互异可观测：候跑形带标记、普通形不带
    expect(calls).toHaveLength(2);
    expect(calls[0]!).toEqual(['候跑文', { queueFollowUp: true }]);
    expect(calls[1]!).toEqual(['普通文', undefined]);
    expect(editor.getText()).toBe(''); // 两形都清框入册
  });

  it('空框候跑自绑键：消费但不回调（与 enter 同判据）', () => {
    const spy = vi.fn();
    const editor = new Editor({ onSubmit: spy, keymap: new Keymap({ 'editor.queue-followup': 'ctrl+enter' }) });
    expect(editor.handleEvent(key('enter', { ctrl: true }))).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('Editor `!` 前导空格逃逸旗（R18 翻档——07 §4.1 L362：shell 直达判据改裸 startsWith）', () => {
  it("原稿以空白起头、trim 后以 '!' 起头 → onSubmit 携 literalBang=true；行首直接 '!' 与普通文不携（opts 保持 undefined）", () => {
    const calls: Array<[string, EditorSubmitOptions | undefined]> = [];
    const editor = new Editor({ onSubmit: (t, opts) => calls.push([t, opts]) });
    editor.handleEvent(text(' !x'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('!y'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('z'));
    editor.handleEvent(key('enter'));
    // 换行起头同理（trim 剥前导换行）；裸 '!' 两侧空白——剥后是用法稿，旗仍真
    editor.handleEvent(text('\n !'));
    editor.handleEvent(key('enter'));
    expect(calls).toEqual([
      // 合并后（斜杠泳道 R06）：原稿空白起头同时携 leadingWhitespace 位——两位并立
      ['!x', { leadingWhitespace: true, literalBang: true }],
      ['!y', undefined],
      ['z', undefined],
      ['!', { leadingWhitespace: true, literalBang: true }],
    ]);
  });

  it("多行稿的 '!' 不在行首（行中起头）不携旗——与 shell 态判据同形（整稿首字符）", () => {
    const calls: Array<[string, EditorSubmitOptions | undefined]> = [];
    const editor = new Editor({ onSubmit: (t, opts) => calls.push([t, opts]) });
    editor.handleEvent(text('a\n!b'));
    editor.handleEvent(key('enter'));
    expect(calls).toEqual([['a\n!b', undefined]]);
  });
});

describe('Editor Tab 提交键（R25 ① Tab 分职——editor.queue 册位；入队判据归宿主闭包）', () => {
  it('Tab 命中 editor.queue → 转宿主 onQueueKey 闭包（编辑器只司键分发）；闭包返 true 即消费', () => {
    const calls: string[] = [];
    const editor = new Editor({ onQueueKey: () => (calls.push('tab'), true) });
    editor.handleEvent(text('稿'));
    expect(editor.handleEvent(key('tab'))).toBe(true);
    expect(calls).toEqual(['tab']);
    expect(editor.getText()).toBe('稿'); // 分发本身不动稿——提交本体归闭包经 submit() 回调
  });

  it('闭包缺席（裸构）= Tab 无绑定归终局（返 false 不消费——旧行为零扰动）', () => {
    const editor = new Editor();
    expect(editor.handleEvent(key('tab'))).toBe(false);
  });

  it('闭包经 editor.submit() 回调提交本体：入册 + 清框 + onSubmit（候跑标记随 opts 透传）', () => {
    const calls: Array<[string, { queueFollowUp?: boolean } | undefined]> = [];
    const editor: Editor = new Editor({
      onSubmit: (t, opts) => calls.push([t, opts]),
      onQueueKey: () => editor.submit({ queueFollowUp: true }),
    });
    editor.handleEvent(text('Tab 稿'));
    expect(editor.handleEvent(key('tab'))).toBe(true);
    expect(calls).toEqual([['Tab 稿', { queueFollowUp: true }]]);
    expect(editor.getText()).toBe('');
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('Tab 稿'); // 已入册——↑ 可召回
  });

  it('shift+tab 不属提交键（档位循环键空间不争——册面只收裸 tab）', () => {
    const calls: string[] = [];
    const editor = new Editor({ onQueueKey: () => (calls.push('tab'), true) });
    expect(editor.handleEvent(key('tab', { shift: true }))).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe('Editor 换行键集（R25 ③——ctrl+j / ctrl+m / shift+enter / alt+enter 逐键；裸 Enter 提交先判）', () => {
  it('四键逐键换行；裸 enter 仍提交（共键路由序提交先判）', () => {
    const submitted: string[] = [];
    const editor = new Editor({ onSubmit: (t) => submitted.push(t) });
    for (const ev of [
      key('j', { ctrl: true }),
      key('m', { ctrl: true }),
      key('enter', { shift: true }),
      key('enter', { alt: true }),
    ]) {
      editor.handleEvent(ev);
    }
    expect(editor.getText()).toBe('\n\n\n\n');
    expect(submitted).toEqual([]);
    editor.handleEvent(text('尾'));
    editor.handleEvent(key('enter'));
    expect(submitted).toEqual(['尾']); // submit 取 trim 全文（前导空行剥除——既有律）
  });

  it('改绑提交键后 Enter 回归换行（规范 R25 ③ 括注——共键放行的路由面兑现）', () => {
    const submitted: string[] = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      keymap: new Keymap({ 'editor.submit': 'ctrl+enter' }),
    });
    editor.handleEvent(text('a'));
    editor.handleEvent(key('enter'));
    expect(editor.getText()).toBe('a\n'); // enter 换行
    editor.handleEvent(key('enter', { ctrl: true }));
    expect(submitted).toEqual(['a']); // 提交取 trim 全文（尾换行剥除——既有律）
  });
});

describe('Editor undo / redo 键（R25 ⑤——alt+z / F7 / ctrl 别名；redo = shift 形；macOS cmd 形经 meta 入册）', () => {
  /** 带.meta 形键事件（本文件 key() 助手不含 meta——cmd 族专用构造） */
  const metaKey = (k: string, mods: { shift?: boolean } = {}): Parameters<Editor['handleEvent']>[0] => ({
    kind: 'key',
    key: k,
    ctrl: false,
    alt: false,
    shift: mods.shift ?? false,
    meta: true,
    phase: 'press',
  });

  it('undo 键逐键：alt+z / F7 / ctrl+- / ctrl+_ 均撤销上一步', () => {
    for (const ev of [key('z', { alt: true }), key('f7'), key('-', { ctrl: true }), key('_', { ctrl: true })]) {
      const editor = new Editor();
      editor.handleEvent(text('abc'));
      expect(editor.handleEvent(ev)).toBe(true);
      expect(editor.getText(), `undo via ${ev.key}`).toBe('');
    }
  });

  it('redo 键逐键：alt+shift+z / shift+F7 重做已撤销步（修前红锚：册无 redo 席——键落终局不消费）', () => {
    for (const ev of [key('z', { alt: true, shift: true }), key('f7', { shift: true })]) {
      const editor = new Editor();
      editor.handleEvent(text('ab'));
      editor.handleEvent(key('z', { alt: true })); // undo → 空
      expect(editor.getText()).toBe('');
      expect(editor.handleEvent(ev), `redo via ${ev.key}`).toBe(true);
      expect(editor.getText(), `redo via ${ev.key}`).toBe('ab');
    }
  });

  it('macOS cmd+z / cmd+shift+z（册面 meta+z / meta+shift+z——平台档显式注入 keymap 覆盖位控矩阵）', () => {
    const editor = new Editor({
      keymap: new Keymap({ 'editor.undo': 'meta+z', 'editor.redo': 'meta+shift+z' }),
    });
    editor.handleEvent(text('ab'));
    expect(editor.handleEvent(metaKey('z'))).toBe(true);
    expect(editor.getText()).toBe('');
    expect(editor.handleEvent(metaKey('z', { shift: true }))).toBe(true);
    expect(editor.getText()).toBe('ab');
  });

  it('redo 线性语义：新编辑后 redo 不可达；undo→redo→undo 链各步时点正确；提交清两域', () => {
    const editor = new Editor();
    editor.handleEvent(text('a'));
    editor.handleEvent(text('b')); // 'ab'（词游程合并——'ab' 一步）
    editor.model.undo();
    expect(editor.getText()).toBe('');
    editor.handleEvent(key('z', { alt: true, shift: true })); // redo
    expect(editor.getText()).toBe('ab');
    editor.handleEvent(key('z', { alt: true })); // undo
    expect(editor.getText()).toBe('');
    editor.handleEvent(text('x')); // 新编辑——redo 域弃
    expect(editor.handleEvent(key('z', { alt: true, shift: true }))).toBe(true); // 消费但无可重做
    expect(editor.getText()).toBe('x');
    editor.handleEvent(key('enter'));
    expect(editor.model.canRedo()).toBe(false);
    expect(editor.model.canUndo()).toBe(false);
  });

  it('legacy 轨真字节链：\\x1bz（alt+z）撤销、\\x1bZ（alt+shift+z）重做——经 InputDecoder 两形可分辨（R25 ⑤ shift 形在 legacy 轨可达）', () => {
    const editor = new Editor();
    const decoder = new InputDecoder();
    const feed = (bytes: string): void => {
      decoder.feed(bytes);
      for (const ev of decoder.take()) editor.handleEvent(ev);
    };
    feed('ab');
    feed('\x1bz'); // alt+z → undo
    expect(editor.getText()).toBe('');
    feed('\x1bZ'); // alt+shift+z → redo（修前红锚：解码 key 'Z' 无 shift 位——落 alt+z 再撤一次空转，稿不回）
    expect(editor.getText()).toBe('ab');
  });

  it('ctrl+c 在 redo 后仍透传上层（生命线不夺）；redo 不改 undo 栈之外的 kill 环语义', () => {
    const editor = new Editor();
    editor.handleEvent(text('ab'));
    editor.handleEvent(key('z', { alt: true }));
    editor.handleEvent(key('z', { alt: true, shift: true }));
    expect(editor.handleEvent(key('c', { ctrl: true }))).toBe(false);
    expect(editor.getText()).toBe('ab');
  });
});

describe('Editor 整替世代读面（R69 七勘②——编排层清夹高账的信号；模型本体计数、本件只委托）', () => {
  it('setText / undo / redo 键路递增；逐字插入与粘贴不动；vim normal `u` 经模态层直调 model.undo() 同计（模型本体递增——组件层计数会漏此路）', () => {
    const ed = new Editor();
    expect(ed.replaceGeneration()).toBe(0);
    ed.handleEvent(text('ab')); // 增量路——不动
    ed.handleEvent({ kind: 'paste', text: 'cd' }); // 粘贴——增量路不动
    expect(ed.replaceGeneration()).toBe(0);
    ed.setText('xy'); // 整替
    const g = ed.replaceGeneration();
    expect(g).toBe(1);
    ed.handleEvent(key('z', { alt: true })); // alt+z undo——快照恢复
    expect(ed.replaceGeneration()).toBe(g + 1);
    ed.handleEvent(key('z', { alt: true, shift: true })); // redo——快照恢复
    expect(ed.replaceGeneration()).toBe(g + 2);
    expect(ed.getText()).toBe('xy');
    ed.setModalEditing(true); // vim normal 态——`u` 由模态层直调 model.undo()（不经 handleKey）
    expect(ed.modalMode).toBe('normal');
    ed.handleEvent(text('u'));
    expect(ed.getText()).toBe('abcd'); // 撤回 setText 前稿
    expect(ed.replaceGeneration()).toBe(g + 3);
  });
});

describe('Editor 持久化史两键（B1——07 §4.1 呈现面件 2 定形注⑧）', () => {
  it('onHistoryAdd 镜像触发形：真入册提交先镜像后 onSubmit（trim 形入参）', () => {
    const order: string[] = [];
    const editor = new Editor({
      onSubmit: () => order.push('onSubmit'),
      onHistoryAdd: (t) => order.push(`onHistoryAdd:${t}`),
    });
    editor.handleEvent(text('  hello  '));
    editor.handleEvent(key('enter'));
    // 镜像在 onSubmit 先（addToHistory 先于 onSubmit 回调——既有入册序不变）
    expect(order).toEqual(['onHistoryAdd:hello', 'onSubmit']);
  });

  it('onHistoryAdd 去重不触发形：连续同文提交第二笔不镜像（onSubmit 照发）', () => {
    const mirrored: string[] = [];
    const submitted: string[] = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onHistoryAdd: (t) => mirrored.push(t),
    });
    editor.handleEvent(text('same'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('same'));
    editor.handleEvent(key('enter'));
    // onSubmit 两笔照发（提交通道不因去重短路）；镜像只随真入册一笔
    expect(submitted).toEqual(['same', 'same']);
    expect(mirrored).toEqual(['same']);
  });

  it('historySeed 构造期播种：↑ 召回种子条（跨进程史存活位）', () => {
    const editor = new Editor({ historySeed: ['prev-1', 'prev-2'] });
    editor.handleEvent(key('up')); // 空框 ↑ 直入历史回溯
    expect(editor.getText()).toBe('prev-1');
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('prev-2');
  });

  it('两键缺席 = 纯内存旧形零扰动（确定性测试基线不破）', () => {
    // 缺席形：onSubmit 照发、入册照旧（既有测试全集即本形的行为锁——此处
    // 锁构造与提交无异常路径）
    const submitted: string[] = [];
    const editor = new Editor({ onSubmit: (t) => submitted.push(t) });
    editor.handleEvent(text('plain'));
    editor.handleEvent(key('enter'));
    expect(submitted).toEqual(['plain']);
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('plain');
  });

  it('种子 + 运行期入册衔接：种子在场时连续去重以种子 top-1 为判（跨进程首条衔接）', () => {
    const mirrored: string[] = [];
    const editor = new Editor({ historySeed: ['seeded-top'], onHistoryAdd: (t) => mirrored.push(t) });
    // 首提交与种子 top-1 同文 → 连续去重闸下（内存史 top-1 = 种子条）不镜像
    editor.handleEvent(text('seeded-top'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual([]);
    // 隔笔异文再录同文 → 真入册镜像
    editor.handleEvent(text('other'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('seeded-top'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual(['other', 'seeded-top']);
  });

  it('historyText 入史变换缝（56 轮件 1e——修前红：镜像钩原样收原稿）：内存册/镜像同源净稿 + onSubmit 恒原稿 + 空变换不入册', () => {
    // 缝契约：变换只及入史面（内存册 + B1 镜像钩单值）——onSubmit 恒收原稿
    //（词面分诊归调用方）；变换后空串与 trim 空同语义——不入册不镜像
    //（image-only 稿零空史目）；缺席 = 恒等旧形零扰动
    const mirrored: string[] = [];
    const submitted: string[] = [];
    const editor = new Editor({
      // 仿 backend 装配形：剥 `[图片]` 独占行（真源 splitImageMarkerLines 在
      // channels 侧——编辑器层测试以同语义替身锁缝契约不跨层 import）
      historyText: (t) =>
        t
          .split('\n')
          .filter((line) => line.trim() !== '[图片]')
          .join('\n')
          .replace(/^\n+/, '')
          .replace(/\n+$/, ''),
      onHistoryAdd: (t) => mirrored.push(t),
      onSubmit: (t) => submitted.push(t),
    });
    editor.handleEvent(text('看这张\n[图片]'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual(['看这张']); // 修前红位：原样收「看这张\n[图片]」——净稿化后占位不入册
    expect(submitted).toEqual(['看这张\n[图片]']); // 提交流恒原稿（剥除归调用方 54D 既有）
    editor.handleEvent(key('up')); // ↑ 召回——回灌净稿
    expect(editor.getText()).toBe('看这张');
    editor.handleEvent(key('down')); // ↓ 回今态清框
    editor.handleEvent(text('[图片]')); // image-only 形：变换后空串
    editor.handleEvent(key('enter'));
    expect(submitted).toHaveLength(2); // 提交照发（空稿路由归调用方）
    expect(mirrored).toHaveLength(1); // 空变换不入册不镜像
    editor.handleEvent(key('up')); // ↑ top-1 仍是首笔净稿（空史目未占位）
    expect(editor.getText()).toBe('看这张');
  });
});

describe('Editor 敏感形双跳第一跳（挖掘 37 轮件 3——07 §4.1 两集分立律）', () => {
  it('setSensitive(true)：提交 → 内存册不入（↑ 召回零原词）+ 镜像钩携位仍发（第二跳归持久回调自判）+ onSubmit 携位', () => {
    const events: string[] = [];
    const editor = new Editor({
      onSubmit: (t, opts) => events.push(`submit:${t}:${String(opts?.sensitive)}`),
      onHistoryAdd: (t, opts) => events.push(`mirror:${t}:${String(opts?.sensitive)}`),
      historySeed: ['seeded-top'],
    });
    // 修前红：setSensitive 方法缺位（TS2339 + 运行 TypeError）
    editor.setSensitive(true);
    editor.handleEvent(text('topsecret-key'));
    editor.handleEvent(key('enter'));
    // 双跳第一跳（内存册）：不入册——↑ 召回顶位仍是种子条非敏感词
    expect(editor.getText()).toBe('');
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('seeded-top'); // 修前红：召回 topsecret-key（明文入册）
    // 镜像钩仍发（携 sensitive 位——持久侧跳位自判；onSubmit 携位同拍）
    expect(events).toEqual(['mirror:topsecret-key:true', 'submit:topsecret-key:true']);
  });

  it('sensitive 形不受连续去重闸：同文两笔都携位镜像（去重判在内存史——sensitive 形从不入册无从去重）', () => {
    const mirrored: string[] = [];
    const editor = new Editor({
      onSubmit: () => {},
      onHistoryAdd: (t) => mirrored.push(t),
    });
    editor.setSensitive(true);
    editor.handleEvent(text('same-secret'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('same-secret'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual(['same-secret', 'same-secret']); // 每笔都镜像（无去重可判——对照 B1 去重测试）
  });

  it('setSensitive(false) 复位：普通形全链回归（入册 + 镜像无位 + 提交无位——应答窗收口退役位）', () => {
    const mirrored: string[] = [];
    const optsSeen: Array<boolean | undefined> = [];
    const editor = new Editor({
      onSubmit: (_t, opts) => optsSeen.push(opts?.sensitive),
      onHistoryAdd: (t) => mirrored.push(t),
    });
    editor.setSensitive(true);
    editor.setSensitive(false); // 复位（continueInputQueue 队列空退役位同拍）
    editor.handleEvent(text('normal'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('normal'); // 照常入册召回
    expect(mirrored).toEqual(['normal']); // 镜像无位（普通形恒等律）
    expect(optsSeen).toEqual([undefined]); // 提交无位
  });
});

describe('Editor 载密 argv 双闭锁（61 轮件 C——谓词真两跳全跳）', () => {
  it('谓词真：addToHistory 与 onHistoryAdd 双不调 + onSubmit 照发（↑ 召回零原词）', () => {
    const mirrored: string[] = [];
    const submitted: string[] = [];
    const editor = new Editor({
      // 仿宿主装配形：真源 isSecretArgvSubmission 在 plugins 域——编辑器层
      // 测试以同判替身锁 options 位契约不跨层 import（channels 禁 import
      // plugins——拓扑边表）
      secretSubmission: (t) => t.startsWith('/credentials '),
      onSubmit: (t) => submitted.push(t),
      onHistoryAdd: (t) => mirrored.push(t),
      historySeed: ['seeded-top'],
    });
    editor.handleEvent(text('/credentials add anthropic sk-plain-leak-9f2a'));
    editor.handleEvent(key('enter'));
    // 双跳全跳（较 sensitive 双跳更严：镜像钩也不发——明文不出编辑器组件）
    expect(mirrored).toEqual([]); // 修前红位：镜像照发收全文
    expect(submitted).toEqual(['/credentials add anthropic sk-plain-leak-9f2a']); // 提交通道不因跳史短路
    // 第一跳（内存册）：↑ 召回顶位仍是种子条——载密全文零入册（进程内回灌同防）
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('seeded-top'); // 修前红位：召回载密全文
  });

  it('mixed 草稿（占位行 + 命令行）：判据位在入史净稿——占位剥除后判载密、双跳全跳（61 轮闸 P2 清偿）', () => {
    const mirrored: string[] = [];
    const editor = new Editor({
      // 两缝同真源装配形（tui-backend 供 historyText 占位剥除、host 供谓词）
      secretSubmission: (t) => t.startsWith('/credentials add'),
      historyText: (t) => (t.startsWith('[图片]\n') ? t.slice('[图片]\n'.length) : t),
      onHistoryAdd: (t) => mirrored.push(t),
    });
    // 分派序实证：占位行剥除在先、startsWith('/') 判在后——mixed 草稿命令真
    // 执行（图随稿弃）；修前判据在原稿（words[0]='[图片]'）漏判 → 净稿全文
    // （载密 argv）入两册
    editor.handleEvent(text('[图片]\n/credentials add anthropic sk-plain-leak-9f2a'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual([]); // 修前红位：镜像收剥占位后的载密净稿
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe(''); // 内存册同零入（↑ 空史不召回）
  });

  it('谓词假：普通提交旧行为不动（入册 + 镜像照旧——非载密形零扰动）', () => {
    const mirrored: string[] = [];
    const editor = new Editor({
      secretSubmission: (t) => t.startsWith('/credentials '),
      onHistoryAdd: (t) => mirrored.push(t),
    });
    editor.handleEvent(text('/help'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual(['/help']); // 照常入册镜像
    editor.handleEvent(key('up'));
    expect(editor.getText()).toBe('/help'); // 照常召回
  });

  it('谓词缺席 = 旧行为零扰动（无载密判别面——全部提交照常两跳）', () => {
    const mirrored: string[] = [];
    const editor = new Editor({ onHistoryAdd: (t) => mirrored.push(t) });
    editor.handleEvent(text('/credentials list'));
    editor.handleEvent(key('enter'));
    expect(mirrored).toEqual(['/credentials list']); // 缺席形照常（确定性测试基线不破）
  });
});

describe('Editor 历史回搜（ctrl+r——挖掘 31 轮 [3]）', () => {
  /** 播种史装置：three 条新→旧（one/two/three 提交入册） */
  function editorWithHistory(): Editor {
    const editor = new Editor();
    editor.handleEvent(text('one'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('two'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('three'));
    editor.handleEvent(key('enter'));
    return editor;
  }

  it('修前红锚：ctrl+r 开搜被消费（键位册未收录修前终局丢弃返 false）', () => {
    const editor = editorWithHistory();
    // 修前：ctrl+r 无绑定走完 handleKey 全部 hit → false（未绑定键终局丢弃）
    expect(editor.handleEvent(key('r', { ctrl: true }))).toBe(true);
  });

  it('修前红锚：搜索态 text 入 query（命中预览入稿——修前 text 直接入稿）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true })); // 开搜
    editor.handleEvent(text('on'));
    // 修前：无搜索门——'on' 直接入稿得 'on'；搜索态：'on' 入 query、命中史
    // 'one' 整条预览入稿（预览形）——两态判别器恰在此
    expect(editor.getText()).toBe('one');
  });

  it('开搜进场：搜索态在场 + 空行量高承诺 +1（编辑器组件透传 view 量高）', () => {
    const editor = editorWithHistory();
    expect(editor.isSearchingHistory()).toBe(false);
    expect(editor.handleEvent(key('r', { ctrl: true }))).toBe(true);
    expect(editor.isSearchingHistory()).toBe(true);
    // 空稿量高：最小高 1 + 上下垫 2 + 搜索行 1 = 4（Phase 0 P0-G 空框收 3；呈现最小高只铺正文——contentRows 自 R69 九勘①起同计回搜行）
    expect(editor.measure(40)).toBe(4);
    expect(editor.contentRows()).toBe(2); // 视觉 1（铺垫不计）+ 回搜 1——九勘①单源
    expect(editor.searchRows()).toBe(1);
  });

  it('命中预览：query 子串命中整条入稿（大小写不敏感）+ 光标归位形', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('T')); // 大写查询小写史命中（toLowerCase 对拍）
    expect(editor.getText()).toBe('three'); // 新→旧首见（three 含 t 先于 two）
  });

  it('无命中还原：none 态稿面还原草稿（打点稿非空形）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(text('打点草稿'));
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('zz')); // 无命中——还原草稿（打点稿回显）
    expect(editor.getText()).toBe('打点草稿');
    expect(editor.isSearchingHistory()).toBe(true); // 搜索态仍在（可改 query 再搜）
  });

  it('步进双向：ctrl+r 向旧 / ctrl+s 与 ↑↓ 册位步进 + 边界 no-op（挖掘 32 轮修——公式镜像 navigateHistory 的 -direction）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('t')); // matches=[three,two] cursor=0（three 最新命中——开搜即最新位）
    expect(editor.getText()).toBe('three');
    expect(editor.handleEvent(key('s', { ctrl: true }))).toBe(true); // ctrl+s 向新——最新端 no-op
    expect(editor.getText()).toBe('three');
    expect(editor.handleEvent(key('down'))).toBe(true); // ↓ 册位同向新——最新端仍 no-op
    expect(editor.getText()).toBe('three');
    editor.handleEvent(key('r', { ctrl: true })); // 搜索态 ctrl+r 向旧：three→two
    expect(editor.getText()).toBe('two');
    expect(editor.model.getCursor().col).toBe(3); // R55 召回归末（'two'.length——修前向旧归首 0）
    expect(editor.handleEvent(key('up'))).toBe(true); // ↑ 册位同向旧——最旧端 no-op
    expect(editor.getText()).toBe('two');
    expect(editor.handleEvent(key('s', { ctrl: true }))).toBe(true); // ctrl+s 向新：two→three
    expect(editor.getText()).toBe('three');
    expect(editor.model.getCursor().col).toBe(5); // 召回归末（'three'.length）
  });

  it('enter 采编退场：预览转工作稿 + 搜索态收场', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('tw'));
    expect(editor.getText()).toBe('two');
    expect(editor.handleEvent(key('enter'))).toBe(true);
    expect(editor.isSearchingHistory()).toBe(false);
    expect(editor.getText()).toBe('two'); // 预览转正不丢
  });

  it('esc 还原草稿退场', () => {
    const editor = editorWithHistory();
    editor.handleEvent(text('留稿'));
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('one')); // 命中预览 'one' 入稿
    expect(editor.getText()).toBe('one');
    expect(editor.handleEvent(key('escape'))).toBe(true);
    expect(editor.isSearchingHistory()).toBe(false);
    expect(editor.getText()).toBe('留稿'); // 草稿快照还原
  });

  it('backspace 字素退格：query 尾字素退（重算命中）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('tw'));
    expect(editor.getText()).toBe('two');
    expect(editor.handleEvent(key('backspace'))).toBe(true);
    expect(editor.getText()).toBe('three'); // query 't' 重算——最新命中 three
  });

  it('ctrl+u 清空 query：idle 态 + 还原草稿', () => {
    const editor = editorWithHistory();
    editor.handleEvent(text('底稿'));
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('one'));
    editor.handleEvent(key('u', { ctrl: true })); // delete-to-line-start 清 query
    expect(editor.getText()).toBe('底稿'); // 空 query → idle + 还原草稿
    expect(editor.isSearchingHistory()).toBe(true); // 搜索态仍在
  });

  it('去重唯一命中：非连续重复史条 Set 按全文去重（首见=最新位保留）', () => {
    const editor = new Editor();
    editor.handleEvent(text('one'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('two'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('one')); // 非连续重复（连续去重闸不挡——真实重发形）
    editor.handleEvent(key('enter'));
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('on'));
    expect(editor.getText()).toBe('one');
    // 去重后唯一命中——步进两端 no-op 稳定不炸
    expect(editor.handleEvent(key('s', { ctrl: true }))).toBe(true);
    expect(editor.getText()).toBe('one');
  });

  it('historySeed 可搜：构造期种子史同样入回搜命中集', () => {
    const editor = new Editor({ historySeed: ['alpha', 'beta'] });
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('al'));
    expect(editor.getText()).toBe('alpha');
    expect(editor.handleEvent(key('enter'))).toBe(true); // 采编
    expect(editor.getText()).toBe('alpha');
  });

  it('release 相归上层 + 其余键消费丢弃（alt+enter 不采编）', () => {
    const editor = editorWithHistory();
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('one'));
    expect(editor.handleEvent(key('r', { ctrl: true, phase: 'release' }))).toBe(false); // 释放相透传
    expect(editor.handleEvent(key('enter', { alt: true }))).toBe(true); // 候跑键序分立——不命中采编
    expect(editor.isSearchingHistory()).toBe(true); // 搜索态仍在（alt+enter 消费丢弃）
    expect(editor.handleEvent(key('enter'))).toBe(true); // 恰 enter 才采编
    expect(editor.isSearchingHistory()).toBe(false);
  });

  it('R56 搜索态 paste 追加到 query（换行／制表规范化为空格并重算命中；翻旧「paste 丢弃」测试锁——07 §4.1 L276 R56 ③）', () => {
    const editor = new Editor({ historySeed: ['foo bar baz', 'other'] });
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('foo'));
    expect(editor.getText()).toBe('foo bar baz');
    // 粘贴含换行与制表符 → 规范化为空格追加到 query（'foo' + ' bar baz'）
    expect(editor.handleEvent({ kind: 'paste', text: '\tbar\nbaz' })).toBe(true);
    expect(editor.model.getHistorySearch()?.query).toBe('foo bar baz'); // 修前红：'foo'（paste 丢弃）
    expect(editor.model.getHistorySearch()?.status).toBe('match');
    expect(editor.getText()).toBe('foo bar baz');
    // 粘贴含 CSI / 控制字：先经 R57 消毒再追加
    editor.handleEvent(key('u', { ctrl: true })); // 清 query
    editor.handleEvent({ kind: 'paste', text: '\x1b[31moth\x1b[0m\x07er' });
    expect(editor.model.getHistorySearch()?.query).toBe('other');
    expect(editor.getText()).toBe('other');
  });

  it('R56 回搜命中高亮区间（highlightRanges）：match 态返全部大小写不敏感出现位，采编 / 取消 / none 态清空', () => {
    const editor = new Editor({ historySeed: ['Foo bar FOO baz'] });
    editor.handleEvent(key('r', { ctrl: true }));
    editor.handleEvent(text('foo'));
    const search = editor.model.getHistorySearch();
    expect(search?.status).toBe('match');
    expect(search?.highlightRanges).toEqual([
      { start: 0, end: 3 },
      { start: 8, end: 11 },
    ]); // 修前红：undefined
    // 采编后搜索态收场、高亮清零
    editor.handleEvent(key('enter'));
    expect(editor.model.getHistorySearch()).toBeNull();
  });
});

/* ---------------- 提交帽（件 B——挖掘 46 轮：1 MiB 码点帽） ---------------- */

describe('Editor 提交帽（件 B——挖掘 46 轮）', () => {
  it('超帽拒交——onSubmit 零触发 + 草稿全量保留（修前红：无帽判照常提交清稿）', () => {
    const submitted: string[] = [];
    const rejected: Array<{ cap: number; actual: number }> = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onSubmitRejected: (info) => rejected.push(info),
    });
    editor.model.setText('a'.repeat((1 << 20) + 1)); // 超帽 1 码点
    expect(editor.handleEvent(key('enter'))).toBe(true); // enter 仍消费（拒非吞键）
    expect(submitted).toEqual([]); // 不下发
    expect(rejected).toEqual([{ cap: 1 << 20, actual: (1 << 20) + 1 }]); // 反馈回调参值
    expect(editor.model.getText()).toBe('a'.repeat((1 << 20) + 1)); // 草稿全量保留
  });

  it('恰等帽通过——正常提交清稿（codex > 同向：超才拒）', () => {
    const submitted: string[] = [];
    const rejected: Array<{ cap: number; actual: number }> = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onSubmitRejected: (info) => rejected.push(info),
    });
    editor.model.setText('a'.repeat(1 << 20));
    editor.handleEvent(key('enter'));
    expect(submitted).toEqual(['a'.repeat(1 << 20)]);
    expect(editor.getText()).toBe('');
    expect(rejected).toEqual([]);
  });

  it('码点计数——代理对文本按码点非 UTF-16（误实现检测锁：落码误用 .length 则红）', () => {
    const submitted: string[] = [];
    const editor = new Editor({ onSubmit: (t) => submitted.push(t) });
    // '𝕏'（U+1D54F）两 UTF-16 单元：600000 码点 < 帽，但 string.length = 1200000 > 帽
    const s = '𝕏'.repeat(600000);
    expect(s.length).toBeGreaterThan(1 << 20); // 误用 .length 会在帽判被拒
    editor.model.setText(s);
    editor.handleEvent(key('enter'));
    expect(submitted).toEqual([s]); // 码点计数通过提交
  });

  it('帽后删改再交——复原语义闭环（拒后编辑→提交通；修前红：第一步即被清稿）', () => {
    const submitted: string[] = [];
    const rejected: Array<{ cap: number; actual: number }> = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onSubmitRejected: (info) => rejected.push(info),
    });
    editor.model.setText('a'.repeat((1 << 20) + 5));
    editor.handleEvent(key('enter')); // 拒（草稿保留）
    editor.model.setText('a'.repeat(1 << 20)); // 删至帽内（setText 等价代删改）
    editor.handleEvent(key('enter'));
    expect(rejected).toHaveLength(1); // 只拒过一次
    expect(submitted).toEqual(['a'.repeat(1 << 20)]); // 删后全文提交通
  });

  it('回调缺席静默拒——裸构零异常（修前红：无帽判照常提交）', () => {
    const submitted: string[] = [];
    const editor = new Editor({ onSubmit: (t) => submitted.push(t) });
    editor.model.setText('a'.repeat((1 << 20) + 1));
    expect(() => editor.handleEvent(key('enter'))).not.toThrow();
    expect(submitted).toEqual([]);
    expect(editor.getText()).toBe('a'.repeat((1 << 20) + 1));
  });

  it('粘贴标记展开计入帽——expanded 单源（修前红：展开照常提交）', () => {
    const submitted: string[] = [];
    const rejected: Array<{ cap: number; actual: number }> = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onSubmitRejected: (info) => rejected.push(info),
    });
    // 超阈粘贴（> 20 行）自动标记化：稿内只占标记行，展开 25×50000 + 24 换行 = 1250024 码点超帽
    editor.model.insertPaste(Array.from({ length: 25 }, () => 'x'.repeat(50000)).join('\n'));
    expect(editor.model.getText()).toContain('[paste #'); // 标记形在稿（未撑爆布局）
    editor.handleEvent(key('enter'));
    expect(submitted).toEqual([]); // 计展开后拒交
    expect(rejected).toEqual([{ cap: 1 << 20, actual: 1250024 }]);
    expect(editor.model.getText()).toContain('[paste #'); // 草稿（标记形）保留
  });
});

/* ---------------- 提交前门（2026-12-02 TUI 对标 Codex 批 R06/R27——未识别命令与任务门两拒形的草稿保全位） ---------------- */

describe('Editor 提交前门 blockedSubmission（R06 未识别命令 / R27 任务门——拒即草稿全量保留、不入册、onSubmit 不触发）', () => {
  it('判真拒交——草稿全文与光标位保留 + 不入历史册（↑ 无可召回）+ 镜像钩不发 + onSubmit 零达（修前红：无门照常清稿提交入册）', () => {
    const submitted: string[] = [];
    const mirrored: string[] = [];
    const drafts: string[] = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onHistoryAdd: (t) => mirrored.push(t),
      blockedSubmission: (draft) => {
        drafts.push(draft);
        return true; // 拒
      },
    });
    editor.model.setText('/claer');
    editor.model.moveLeft(); // 光标离尾——复原语义含光标位
    const cursorBefore = editor.model.getCursor();
    expect(editor.handleEvent(key('enter'))).toBe(true); // enter 仍消费（拒非吞键）
    expect(drafts).toEqual(['/claer']); // 判别收到提交前原稿（展开全文）
    expect(submitted).toEqual([]); // 不下发
    expect(mirrored).toEqual([]); // 不入册（内存册 addToHistory 跳过——镜像钩同源不发）
    expect(editor.model.getText()).toBe('/claer'); // 草稿全量保留
    expect(editor.model.getCursor()).toEqual(cursorBefore); // 光标位不动
    // ↑ 无可召回（未识别词不入召回史——07 §4.1 R06 批注）
    editor.model.moveHome();
    editor.handleEvent(key('up'));
    expect(editor.model.getText()).toBe('/claer'); // 首行行首 ↑ 触发历史回溯——史空则稿不动
  });

  it('判假放行——照常提交清稿入册；门缺席零扰动（既有提交路零改）', () => {
    const submitted: string[] = [];
    const gated = new Editor({
      onSubmit: (t) => submitted.push(t),
      blockedSubmission: () => false,
    });
    gated.model.setText('/status');
    gated.handleEvent(key('enter'));
    expect(submitted).toEqual(['/status']);
    expect(gated.model.getText()).toBe('');
    const bare = new Editor({ onSubmit: (t) => submitted.push(t) });
    bare.model.setText('普通稿');
    bare.handleEvent(key('enter'));
    expect(submitted).toEqual(['/status', '普通稿']);
  });

  it('判别入参 = 未 trim 的展开原稿（行首空白判据的真源——submit 返文已 trim，门须看原文）', () => {
    const drafts: string[] = [];
    const editor = new Editor({
      onSubmit: () => undefined,
      blockedSubmission: (draft) => {
        drafts.push(draft);
        return draft.startsWith(' '); // 行首空白起手 → 本测试约定为拒
      },
    });
    editor.model.setText('  /vim');
    editor.handleEvent(key('enter'));
    expect(drafts).toEqual(['  /vim']); // 原文含行首空白
    expect(editor.model.getText()).toBe('  /vim'); // 拒 → 保留
  });

  it('序：提交帽先于门——超帽稿走帽拒（门不触达）；候跑形（Tab 入队判据命中的 submit 携旗形）同受门辖', () => {
    const drafts: string[] = [];
    const rejected: Array<{ cap: number; actual: number }> = [];
    const submitted: string[] = [];
    const editor = new Editor({
      onSubmit: (t) => submitted.push(t),
      onSubmitRejected: (info) => rejected.push(info),
      blockedSubmission: (draft) => {
        drafts.push(draft);
        return true;
      },
    });
    editor.model.setText('a'.repeat((1 << 20) + 1));
    editor.handleEvent(key('enter'));
    expect(rejected).toHaveLength(1); // 帽拒在先
    expect(drafts).toEqual([]); // 门未触达
    editor.model.setText('/gated');
    editor.submit({ queueFollowUp: true }); // 候跑形同受门辖（排队也不是出路）——R25 起 alt+enter 归换行键集，候跑形经 Tab 闭包回调 submit 携旗
    expect(drafts).toEqual(['/gated']);
    expect(submitted).toEqual([]);
    expect(editor.model.getText()).toBe('/gated');
  });
});

/* ---------------- 提交选项 leadingWhitespace 注入（R06 裁定——原稿以空白起头不作命令；编辑器是唯一见得到清稿前原稿的位） ---------------- */

describe('Editor 提交选项 leadingWhitespace（2026-12-02 R06 裁定：行首空白起手一律不视为命令——编辑器自动注入位，sensitive 同形）', () => {
  it('原稿以空白起头 → onSubmit opts 携 leadingWhitespace:true；行首即命令字符 / 普通稿不携（opts 形零变——无位即 undefined）（修前红：无注入位）', () => {
    const seen: Array<[string, EditorSubmitOptions | undefined]> = [];
    const editor = new Editor({
      onSubmit: (t, opts) => seen.push([t, opts]),
    });
    editor.model.setText('  /vim');
    editor.handleEvent(key('enter'));
    editor.model.setText('/vim');
    editor.handleEvent(key('enter'));
    editor.model.setText('  普通稿');
    editor.handleEvent(key('enter'));
    expect(seen[0]).toEqual(['/vim', { leadingWhitespace: true }]); // 提交文本仍 trim（现行提交语义）
    expect(seen[1]).toEqual(['/vim', undefined]); // 行首即 '/'：零位零扰动
    expect(seen[2]).toEqual(['普通稿', { leadingWhitespace: true }]); // 空白起头的普通稿同样携位（位只陈述事实，处置归宿主）
  });

  it('与既有注入位并立：候跑形（submit 携 queueFollowUp——R25 起经 Tab 闭包回调）+ 空白起头 → queueFollowUp 与 leadingWhitespace 同携', () => {
    const seen: Array<EditorSubmitOptions | undefined> = [];
    const editor = new Editor({
      onSubmit: (_t, opts) => seen.push(opts),
    });
    editor.model.setText(' /status');
    editor.submit({ queueFollowUp: true });
    expect(seen[0]).toEqual({ queueFollowUp: true, leadingWhitespace: true });
  });
});

/* ================= 模态拦截层（39 池 P4·L——07 §4.1 R5 mode 域） ================= */

describe('Editor 模态编辑拦截层', () => {
  it('默认关零漂移：text 照插入、escape 不消费、modalMode 恒 null', () => {
    const ed = new Editor();
    expect(ed.modalMode).toBe(null); // 关态观测面
    expect(ed.isModalEditing()).toBe(false);
    expect(ed.handleEvent(text('x'))).toBe(true);
    expect(ed.getText()).toBe('x'); // 命令字符照常入稿（非命令面）
    expect(ed.handleEvent(key('escape'))).toBe(false); // escape 归上层（非模态消费）
  });

  it('开后 normal 态：text 字素是命令非入稿；i 进 insert 后字素入稿', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    expect(ed.modalMode).toBe('normal');
    expect(ed.handleEvent(text('x'))).toBe(true); // 消费（作命令）
    expect(ed.getText()).toBe(''); // x 是删字符命令——空稿无操作零入稿
    expect(ed.handleEvent(text('i'))).toBe(true); // i 进 insert
    expect(ed.modalMode).toBe('insert');
    ed.handleEvent(text('hello'));
    expect(ed.getText()).toBe('hello');
  });

  it('insert 态 escape 归 normal 且左移不施（gap 隙位语义）；normal 态 escape 不消费', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    ed.handleEvent(text('i'));
    ed.handleEvent(text('ab'));
    expect(ed.handleEvent(key('escape'))).toBe(true); // insert 归 normal——消费
    expect(ed.modalMode).toBe('normal');
    expect(ed.model.getCursor().col).toBe(2); // 不左移（隙位语义——已知分歧注）
    expect(ed.handleEvent(key('escape'))).toBe(false); // normal 态不消费（归全局中断路）
    expect(ed.modalMode).toBe('normal');
  });

  it('insert 态 emacs 键全保留：ctrl+a 行首 / ctrl+k 删至行尾照旧', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    ed.handleEvent(text('i'));
    ed.handleEvent(text('hello'));
    expect(ed.handleEvent(key('a', { ctrl: true }))).toBe(true); // ctrl+a 行首
    expect(ed.model.getCursor().col).toBe(0);
    expect(ed.handleEvent(key('k', { ctrl: true }))).toBe(true); // ctrl+k 删至行尾
    expect(ed.getText()).toBe('');
  });

  it('normal 态 ctrl 族与具名键放行既有 dispatch：ctrl+c 透传 / enter 提交照旧', () => {
    const submitted: string[] = [];
    const ed = new Editor({ onSubmit: (t) => submitted.push(t) });
    ed.setModalEditing(true);
    expect(ed.handleEvent(key('c', { ctrl: true }))).toBe(false); // ctrl+c 生命线透传
    ed.handleEvent(text('i'));
    ed.handleEvent(text('hi'));
    ed.handleEvent(key('escape'));
    expect(ed.handleEvent(key('enter'))).toBe(true); // normal 态 enter 提交照旧
    expect(submitted).toEqual(['hi']);
  });

  it('pending 态 escape 取消即消费（不外泄作全局中断）；无效续接重处理', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    ed.handleEvent(text('i'));
    ed.handleEvent(text('ab'));
    ed.handleEvent(key('escape'));
    ed.handleEvent(text('0')); // 行首
    ed.handleEvent(text('d')); // pending d
    expect(ed.modalMode).toBe('pending');
    expect(ed.handleEvent(key('escape'))).toBe(true); // 取消——消费
    expect(ed.modalMode).toBe('normal');
    expect(ed.getText()).toBe('ab'); // 稿未动
    ed.handleEvent(text('d'));
    ed.handleEvent(text('x')); // x 非 d 续接——取消重处理成 x 命令（删首字符）
    expect(ed.getText()).toBe('b');
  });

  it('jump 待靶让位：normal 态 ctrl+] 武装、下一字符作跳靶非命令', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    ed.handleEvent(text('i'));
    ed.handleEvent(text('axbx'));
    ed.handleEvent(key('escape'));
    ed.handleEvent(text('0')); // 行首
    expect(ed.handleEvent(key(']', { ctrl: true }))).toBe(true); // ctrl+] 武装待靶（键路不拦）
    expect(ed.handleEvent(text('x'))).toBe(true); // 跳靶消费（非模态命令）
    expect(ed.model.getCursor().col).toBe(1); // 跳至靶字符位（jumpToChar 语义——靶前隙位）
    expect(ed.getText()).toBe('axbx'); // 稿未动
  });

  it('paste 放行：normal 态粘贴照既有路原子入稿（不进命令面）', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    expect(ed.handleEvent({ kind: 'paste', text: 'pasted' })).toBe(true);
    expect(ed.getText()).toBe('pasted');
    expect(ed.modalMode).toBe('normal');
  });

  it('开关翻转重置：off 后 text 照插入；再 on 回 normal fresh 态', () => {
    const ed = new Editor();
    ed.setModalEditing(true);
    ed.handleEvent(text('i')); // insert 态
    ed.setModalEditing(false);
    expect(ed.modalMode).toBe(null);
    expect(ed.handleEvent(text('x'))).toBe(true);
    expect(ed.getText()).toBe('x'); // 关后字素入稿（零拦截）
    ed.setModalEditing(true);
    expect(ed.modalMode).toBe('normal'); // fresh 重开（非续 insert 态）
  });

  it('onModalChange 态翻转通知：insert↔normal 与 pending 进出均触发（观测装配联动）', () => {
    const flips: (string | null)[] = [];
    const ed = new Editor({ onModalChange: () => flips.push(ed.modalMode) });
    ed.setModalEditing(true); // 开——null→normal 一翻
    ed.handleEvent(text('i')); // normal→insert
    ed.handleEvent(key('escape')); // insert→normal
    ed.handleEvent(text('d')); // normal→pending
    ed.handleEvent(key('escape')); // pending→normal
    expect(flips).toEqual(['normal', 'insert', 'normal', 'pending', 'normal']);
  });
});

describe('Editor R60 提交预检钩（preflight）', () => {
  it('preflight 返回拒因：不入史、草稿原地保留、不触发 onSubmit、回调 onPreflightRejected', () => {
    const submitted: string[] = [];
    const historyAdded: string[] = [];
    const rejected: string[] = [];
    const ed = new Editor({
      onSubmit: (t) => submitted.push(t),
      onHistoryAdd: (t) => historyAdded.push(t),
      preflight: (t, imgs) => (t.includes('bad') || (imgs?.length ?? 0) > 0 ? '凭证未就绪，请先运行 /setup' : null),
      onPreflightRejected: (reason) => rejected.push(reason),
    });
    ed.setText('bad prompt');
    expect(ed.handleEvent(key('enter'))).toBe(true);
    expect(submitted).toEqual([]);
    expect(historyAdded).toEqual([]);
    expect(rejected).toEqual(['凭证未就绪，请先运行 /setup']);
    expect(ed.getText()).toBe('bad prompt'); // 原稿原地保留
    // 历史册未入（清空后按 ↑ 无可召回）
    ed.setText('');
    ed.handleEvent(key('up'));
    expect(ed.getText()).toBe('');
  });

  it('preflight 返回 null 时正常入史并触发 onSubmit', () => {
    const submitted: string[] = [];
    const historyAdded: string[] = [];
    const ed = new Editor({
      onSubmit: (t) => submitted.push(t),
      onHistoryAdd: (t) => historyAdded.push(t),
      preflight: () => null,
    });
    ed.setText('ok prompt');
    expect(ed.handleEvent(key('enter'))).toBe(true);
    expect(submitted).toEqual(['ok prompt']);
    expect(historyAdded).toEqual(['ok prompt']);
    expect(ed.getText()).toBe('');
  });
});

describe('Wave 3a 冷读清偿回归锁（Editor：甲 M4 recordCurrentDraftToHistory 保留 bashMode 前缀 !）', () => {
  it('甲 M4：bashMode 稿 recordCurrentDraftToHistory 入史保留前导 !，空 bashMode 不入史', () => {
    const historyAdded: string[] = [];
    const ed = new Editor({ onHistoryAdd: (t) => historyAdded.push(t) });
    // 空 bashMode（仅 `!` 无正文）：不入史
    ed.handleEvent(text('!'));
    expect(ed.isBashMode()).toBe(true);
    ed.recordCurrentDraftToHistory();
    expect(historyAdded).toEqual([]);

    // 非空 bashMode（`!ls -la`）：入史保留 `!` 前缀
    ed.handleEvent(text('ls -la'));
    ed.recordCurrentDraftToHistory();
    expect(historyAdded).toEqual(['!ls -la']); // 修前红：['ls -la']
    // 清稿后按 ↑ 召回仍是 bashMode 命令 `!ls -la`
    ed.setText('');
    ed.handleEvent(key('up'));
    expect(ed.isBashMode()).toBe(true);
    expect(ed.getEffectiveExpandedText()).toBe('!ls -la');
  });
});

/* ---------------- Wave 8 键位契约泳道 1：R155 编辑器族别名补齐款（07 §4.1 L253 R155 翻档批注） ---------------- */

describe('Wave 8 R155：ctrl+p 多行稿翻史 / 视觉行上移 + 编辑器族键集别名补齐款', () => {
  /** 多行召回条目在稿（两条史目：新 = 多行、旧 = 单行），光标归末 */
  function multiLineRecalled(): Editor {
    const editor = new Editor();
    editor.handleEvent(text('旧条目'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(text('第一行\n第二行\n第三行'));
    editor.handleEvent(key('enter'));
    editor.handleEvent(key('up')); // 空稿 ↑ → 召回多行条目（光标归末行行尾）
    expect(editor.getText()).toBe('第一行\n第二行\n第三行');
    return editor;
  }

  it('多行稿：文本末 / 逻辑行首（∧ 文本 = 上次召回条目）ctrl+p 翻史（R55 导航闸）；非首行内部 ctrl+p → 视觉行上移', () => {
    const multi = '第一行\n第二行\n第三行';
    const editor = multiLineRecalled(); // 稿 = multi、光标 (2,3)、lastRecalledText = multi
    // 文本末 ∧ = 上次召回 → ctrl+p 翻史到旧条目
    editor.handleEvent(key('p', { ctrl: true }));
    expect(editor.getText()).toBe('旧条目');
    editor.handleEvent(key('n', { ctrl: true })); // ctrl+n 翻回多行条目（光标归末）
    expect(editor.getText()).toBe(multi);
    expect(editor.model.getCursor()).toEqual({ line: 2, col: 3 });
    // 移进内部（非文本首末）→ 闸关：ctrl+p 是视觉行上移
    editor.handleEvent(key('left')); // (2,2)
    editor.handleEvent(key('p', { ctrl: true })); // 第三行 → 第二行（同列）
    expect(editor.model.getCursor()).toEqual({ line: 1, col: 2 });
    editor.handleEvent(key('p', { ctrl: true })); // 第二行 → 第一行
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 2 });
    expect(editor.getText()).toBe(multi); // 两步都是移动非翻史
    // 首行内部（非逻辑行首）ctrl+p：R55 首视觉行再按落文本首（非翻史——光标不在 (0,0)）
    editor.handleEvent(key('p', { ctrl: true }));
    expect(editor.model.getCursor()).toEqual({ line: 0, col: 0 });
    expect(editor.getText()).toBe(multi);
    // 逻辑行首 (0,0) ∧ 文本 = 上次召回 → ctrl+p 翻史到旧条目
    editor.handleEvent(key('p', { ctrl: true }));
    expect(editor.getText()).toBe('旧条目');
  });

  it('别名补齐款：meta+left / meta+right 行首尾；ctrl+h / shift+backspace 删字符（含 legacy 0x08 ^H 真字节链）', () => {
    const editor = new Editor();
    editor.handleEvent(text('abc def'));
    editor.handleEvent(key('left', { meta: true })); // 行首
    expect(editor.model.getCursor().col).toBe(0);
    editor.handleEvent(key('right', { meta: true })); // 行尾
    expect(editor.model.getCursor().col).toBe(7);
    editor.handleEvent(key('backspace', { shift: true })); // shift+backspace → 删 'f'
    expect(editor.getText()).toBe('abc de');
    editor.handleEvent(key('h', { ctrl: true })); // ctrl+h → 删 'e'
    expect(editor.getText()).toBe('abc d');
    // legacy 轨 0x08（^H）真字节链：InputDecoder → key 'h' + ctrl → 退格（修前零绑定丢键）
    const wired = new Editor();
    const decoder = new InputDecoder();
    const feed = (bytes: string): void => {
      decoder.feed(bytes);
      for (const ev of decoder.take()) wired.handleEvent(ev);
    };
    feed('xy');
    feed('\x08');
    expect(wired.getText()).toBe('x');
  });

  it('别名补齐款：ctrl+backspace / ctrl+shift+backspace / ctrl+alt+h 删前词；ctrl+delete / ctrl+shift+delete 删后词；shift+delete 删后字；meta+backspace 删至行首', () => {
    const cases: Array<[Parameters<typeof key>[1], string]> = [
      [{ ctrl: true }, 'ctrl+backspace'],
      [{ ctrl: true, shift: true }, 'ctrl+shift+backspace'],
    ];
    for (const [mods, label] of cases) {
      const editor = new Editor();
      editor.handleEvent(text('one two'));
      editor.handleEvent(key('backspace', mods));
      expect(editor.getText(), label).toBe('one ');
    }
    {
      const editor = new Editor();
      editor.handleEvent(text('one two'));
      editor.handleEvent(key('h', { ctrl: true, alt: true }));
      expect(editor.getText()).toBe('one ');
    }
    for (const mods of [{ ctrl: true }, { ctrl: true, shift: true }]) {
      const editor = new Editor();
      editor.handleEvent(text('one two'));
      for (let i = 0; i < 4; i += 1) editor.handleEvent(key('left')); // 光标落 'one ' 之后（词首前）
      expect(editor.model.getCursor().col).toBe(3);
      editor.handleEvent(key('delete', mods)); // 删后词 → 间隔空白随 'two' 整词删（模型 deleteWordForward 既有语义）
      expect(editor.getText()).toBe('one');
    }
    {
      const editor = new Editor();
      editor.handleEvent(text('ab'));
      editor.handleEvent(key('home'));
      editor.handleEvent(key('delete', { shift: true })); // 删后字 'a'
      expect(editor.getText()).toBe('b');
    }
    {
      const editor = new Editor();
      editor.handleEvent(text('abc def'));
      for (let i = 0; i < 3; i += 1) editor.handleEvent(key('left')); // 光标落 'def' 前
      editor.handleEvent(key('backspace', { meta: true })); // 删至行首 → 'abc ' 整段
      expect(editor.getText()).toBe('def');
    }
  });
});
