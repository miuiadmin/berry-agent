/**
 * 编辑模型单测：状态机全景——插入 / 字素删除 / 词级 / 行删除 / 移动族
 * （含视觉行 sticky 列——显示列制 CJK 对齐）/ undo 合并 / 输入历史 /
 * IME 预编辑 / jump 词向 / 翻页 / visualLines memo（渲染热路径缓存）。
 * 纯逻辑直测（零渲染依赖）。
 */
import { describe, expect, it, vi } from 'vitest';
import { EditorModel, sanitizePastedText } from './editor-model.js';
import { buildVisualLineMap, type VisualSegment } from './visual-lines.js';

/* ---------------- 计数缝：visualLines memo 观测（零行为替身） ---------------- */

/** buildVisualLineMap 实际执行计数（vi.hoisted——vi.mock 工厂提升到文件顶，计数体必须同步可用） */
const visualBuildCalls = vi.hoisted(() => ({ count: 0 }));

// passthrough 单点包裹：spread 全真导出 + buildVisualLineMap 计数后原样转发——
// 锁「同 state 双调 visualLines() 底层只建一次」（memo 修前每调全量重建：
// view measure/render 每帧双建 + 模型内部移动族 / 翻页判各消费位再建）
vi.mock('./visual-lines.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./visual-lines.js')>();
  return {
    ...actual,
    buildVisualLineMap: (lines: string[], width: number) => {
      visualBuildCalls.count++;
      return actual.buildVisualLineMap(lines, width);
    },
  };
});

/** 便捷：建模型并灌入多行文本（光标归尾） */
function modelWith(text: string, layoutWidth = 80): EditorModel {
  const m = new EditorModel();
  m.setText(text);
  m.setLayoutWidth(layoutWidth);
  return m;
}

describe('EditorModel 插入路', () => {
  it('单段插入：落位与光标', () => {
    const m = new EditorModel();
    m.insertText('abc');
    expect(m.getText()).toBe('abc');
    expect(m.getCursor()).toEqual({ line: 0, col: 3 });
  });

  it('多段插入：拆行落位、光标落插入段尾', () => {
    const m = new EditorModel();
    m.insertText('ab');
    m.insertText('X\nY');
    expect(m.getLines()).toEqual(['abX', 'Y']);
    expect(m.getCursor()).toEqual({ line: 1, col: 1 });
  });

  it('行中插入多段：后缀并入末段', () => {
    const m = modelWith('ab');
    m.moveHome();
    m.insertText('X\nY');
    expect(m.getLines()).toEqual(['X', 'Yab']);
    expect(m.getCursor()).toEqual({ line: 1, col: 1 });
  });

  it('CRLF / CR 规范化为 LF', () => {
    const m = new EditorModel();
    m.insertText('a\r\nb\rc');
    expect(m.getLines()).toEqual(['a', 'b', 'c']);
  });

  it('onChange 携全文通知', () => {
    const m = new EditorModel();
    const spy = vi.fn();
    m.onChange = spy;
    m.insertText('hi');
    expect(spy).toHaveBeenCalledWith('hi');
  });
});

describe('EditorModel 字素删除', () => {
  it('退格删代理对字素（emoji 整删）', () => {
    const m = modelWith('👍');
    m.backspace();
    expect(m.getText()).toBe('');
    expect(m.getCursor().col).toBe(0);
  });

  it('退格删 CJK 字素（BMP 双宽整删）', () => {
    const m = modelWith('中');
    m.backspace();
    expect(m.getText()).toBe('');
  });

  it('行首退格与前行合并（换行删除语义）', () => {
    const m = modelWith('ab\ncd');
    m.moveHome();
    m.backspace();
    expect(m.getText()).toBe('abcd');
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
  });

  it('前删行尾与下一行合并', () => {
    const m = modelWith('ab\ncd');
    m.moveUp(); // 光标上移到行 0 末尾
    m.deleteForward();
    expect(m.getText()).toBe('abcd');
  });

  it('空框行首退格无操作不空通知', () => {
    const m = new EditorModel();
    const spy = vi.fn();
    m.onChange = spy;
    m.backspace();
    expect(spy).not.toHaveBeenCalled();
  });

  it('前删 CJK：一次删整字不落半字', () => {
    const m = modelWith('中a');
    m.moveHome();
    m.deleteForward();
    expect(m.getText()).toBe('a');
  });
});

describe('EditorModel 词级删除', () => {
  it('词级退删：跳尾空白再删词', () => {
    const m = modelWith('foo.bar ');
    m.deleteWordBackward();
    expect(m.getText()).toBe('foo.');
    expect(m.getCursor().col).toBe(4);
  });

  it('词级退删：词内标点切到最近标点后', () => {
    const m = modelWith('foo.bar');
    m.deleteWordBackward();
    expect(m.getText()).toBe('foo.');
  });

  it('词级前删：跳前导空白再删词', () => {
    const m = modelWith('  foo');
    m.moveHome();
    m.deleteWordForward();
    expect(m.getText()).toBe('');
  });

  it('词级退删行首：与前行合并', () => {
    const m = modelWith('ab\ncd');
    m.moveHome();
    m.deleteWordBackward();
    expect(m.getText()).toBe('abcd');
  });
});

describe('EditorModel 行删除', () => {
  it('删至行首：光标前段整删', () => {
    const m = modelWith('abcdef');
    m.moveLeft();
    m.moveLeft();
    m.deleteToLineStart();
    expect(m.getText()).toBe('ef');
    expect(m.getCursor().col).toBe(0);
  });

  it('删至行首在行首：合并前行', () => {
    const m = modelWith('ab\ncd');
    m.moveHome();
    m.deleteToLineStart();
    expect(m.getText()).toBe('abcd');
  });

  it('删至行尾：光标后段整删', () => {
    const m = modelWith('abcdef');
    m.moveHome();
    m.moveRight();
    m.deleteToLineEnd();
    expect(m.getText()).toBe('a');
  });

  it('删至行尾在行尾：合并下一行', () => {
    const m = modelWith('ab\ncd');
    m.moveUp(); // 光标上移到行 0 末尾
    m.deleteToLineEnd();
    expect(m.getText()).toBe('abcd');
  });
});

describe('EditorModel 移动族', () => {
  it('左右移字素边界 + 行首尾 wrap', () => {
    const m = modelWith('ab\ncd');
    m.moveLeft(); // (1,1)
    m.moveLeft(); // (1,0)
    m.moveLeft(); // wrap → (0,2)
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
    m.moveRight(); // wrap → (1,0)
    expect(m.getCursor()).toEqual({ line: 1, col: 0 });
  });

  it('零界 no-op：首行行首左移 / 末行行尾右移', () => {
    const m = modelWith('ab');
    m.moveHome();
    m.moveLeft();
    expect(m.getCursor()).toEqual({ line: 0, col: 0 });
    m.moveEnd();
    m.moveRight();
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
  });

  it('上下移视觉行（折行下移）', () => {
    const m = modelWith('abcdef\ngh', 4);
    m.moveUp(); // 逻辑行 1 末尾 → 逻辑行 0 第二视觉段末（ef|，显示列恰容）
    expect(m.getCursor()).toEqual({ line: 0, col: 6 });
    m.moveDown(); // 回逻辑行 1 末尾
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
  });

  it('sticky 列经典往返：长行夹尾、回程复位', () => {
    const m = modelWith('ab\nx\nabcdefgh');
    m.moveUp(); // 'x'（宽 1）——夹尾 sticky=8
    expect(m.getCursor()).toEqual({ line: 1, col: 1 });
    m.moveUp(); // 'ab'（宽 2）——保持夹尾
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
    m.moveDown(); // 'x'——sticky 仍 8 > 1 夹尾
    expect(m.getCursor()).toEqual({ line: 1, col: 1 });
    m.moveDown(); // 长行放得下——回 sticky 位
    expect(m.getCursor()).toEqual({ line: 2, col: 8 });
  });

  it('sticky 列显示列制：CJK 双宽列不漂移', () => {
    const m = modelWith('中中\nab', 4);
    m.moveUp(); // 先上到行 0（半字防线落 col 1）
    m.moveEnd(); // 行 0 末尾（col 2、显示列 4）
    m.moveDown(); // 目标 'ab' 宽 2 < 4 —— 夹尾 sticky=4
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
    m.moveUp(); // '中中' 恰容 sticky 4 —— 复位到 col 2（非码元差 4）
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
  });

  it('翻页：逻辑行无折行时按行数跳；越界按 R55 落位（上越界 → 文本首、下越界 → 文本末——修前 no-op）', () => {
    const m = modelWith('a\nb\nc\nd\ne'); // 光标 (4,1)
    m.pageUp(2);
    expect(m.getCursor()).toEqual({ line: 2, col: 1 });
    m.pageDown(10); // 下越界 → 末行行尾（修前红：停 (2,1)）
    expect(m.getCursor()).toEqual({ line: 4, col: 1 });
    m.pageUp(10); // 上越界 → 行首 (0,0)（修前红：停 (4,1)）
    expect(m.getCursor()).toEqual({ line: 0, col: 0 });
  });

  it('R55 越界落位：首视觉行再 ↑ 落文本首 (0,0)；末视觉行再 ↓ 落文本末（末行行尾）——sticky 列清零', () => {
    const m = modelWith('ab\ncd'); // 光标 (1,2)
    m.moveUp(); // → (0,2)
    m.moveUp(); // 首视觉行再 ↑ → 文本首
    expect(m.getCursor()).toEqual({ line: 0, col: 0 });
    m.moveDown(); // → (1,0)（sticky 已清——非夹尾）
    expect(m.getCursor()).toEqual({ line: 1, col: 0 });
    m.moveDown(); // 末视觉行再 ↓ → 文本末
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
  });

  it('词向移动 wrap 行界', () => {
    const m = modelWith('ab cd\nef');
    m.moveHome(); // (1,0)
    m.moveWordBackward(); // wrap → 行 0 末尾
    expect(m.getCursor()).toEqual({ line: 0, col: 5 });
    m.moveHome(); // (0,0)
    m.moveWordForward(); // (0,2)
    expect(m.getCursor().col).toBe(2);
    m.moveWordForward(); // 跳空白 + 词 → (0,5)
    expect(m.getCursor().col).toBe(5);
    m.moveWordForward(); // wrap → 行 1 首端
    expect(m.getCursor()).toEqual({ line: 1, col: 0 });
  });

  it('jump 词向：前后跳与无匹配 no-op', () => {
    const m = modelWith('foo bar baz');
    m.moveHome();
    m.jumpToChar('b', 'forward');
    expect(m.getCursor().col).toBe(4);
    m.jumpToChar('b', 'forward');
    expect(m.getCursor().col).toBe(8);
    m.jumpToChar('b', 'backward');
    expect(m.getCursor().col).toBe(4);
    m.jumpToChar('z', 'backward');
    expect(m.getCursor().col).toBe(4); // 光标前无 z——no-op
  });

  it('jump 词向跨行搜索', () => {
    const m = modelWith('ab\ncd');
    m.moveHome();
    m.jumpToChar('d', 'forward');
    expect(m.getCursor()).toEqual({ line: 1, col: 1 });
  });

  it('jump 反向行首停滞：前行同字符可达（lastIndexOf 负位钳 0 防回归）', () => {
    // 修前红实证位：cursorCol===0 时 from = -1，String.lastIndexOf(ch, -1) 按
    // ECMAScript 把负 position 钳 0——当前行首字符等于靶字符时命中「光标当前
    // 位置」原地停滞，前行同字符永不可达。修后反向在行首位当前行不做搜索直
    // 接续 li-1（负 from 不进 lastIndexOf）；forward 向不动。
    const m = modelWith('z1\nz2\nz3');
    m.moveHome(); // 光标 (2,0)——行 3 首字符 'z' === 靶字符
    m.jumpToChar('z', 'backward');
    expect(m.getCursor()).toEqual({ line: 1, col: 0 }); // 修前：原地 (2,0) 停滞
    m.jumpToChar('z', 'backward');
    expect(m.getCursor()).toEqual({ line: 0, col: 0 }); // 再跳落行 1 的 z
    m.jumpToChar('z', 'backward');
    expect(m.getCursor()).toEqual({ line: 0, col: 0 }); // 首行行首——既有语义 no-op（无 wrap）
  });

  it('jumpToChar 落位字素边界校准：中段命中向向分立吸位（backward 起点 / forward 终点）', () => {
    // 修前红实证位（wf laneC ②）：indexOf/lastIndexOf 原始命中下标直写
    // cursorCol——全模型唯一不经字素边界函数的落位原语（模型头注「一切
    // 移动/删除原语经字素边界函数」承诺被破）。靶是组合字素（旗 = 1F3F3
    // FE0F 200D 1F308，字素区间 [1,7)）中段码点时光标落字素内，其上
    // deleteForward 经 nextGraphemeBoundary 定界撕裂字素误删邻字（🌈 与 b
    // 双删 + 悬空 ZWJ 残留）。修后命中非边界位向向分立校准（对称语义：
    // back=跳到字符前 / forward=跳到字符后）：backward 吸所属字素起点、
    // forward 吸所属字素终点——两落位皆完整字素边界，其上删除原语不撕裂。
    const flag = 'a\u{1F3F3}\u{FE0F}\u{200D}\u{1F308}b'; // a + 旗（6 码元单字素）+ b——长 8
    const m = modelWith(flag);
    m.jumpToChar('\u{1F308}', 'backward'); // 命中 idx 5——旗字素中段
    expect(m.getCursor().col).toBe(1); // 修前 5（字素内）——修后吸旗字素起点（跳到字符前）
    m.deleteForward(); // 光标已在完整字素边界（旗首）——整字素定界不撕裂
    expect(m.getText()).toBe('ab'); // 删旗字素整素（d5fb44d 校准恒吸终点形下删的是 b——随起点形翻档）
    expect(m.getCursor().col).toBe(1);
    // forward 向同律：命中变体选择符（FE0F，idx 3）亦为旗字素中段——吸终点
    const m2 = modelWith(flag);
    m2.moveHome(); // modelWith 光标在行尾——forward 搜索前归首
    m2.jumpToChar('\u{FE0F}', 'forward');
    expect(m2.getCursor().col).toBe(7);
  });

  it('jumpToChar backward 中段命中吸起点：重复反向跳恒前进（停滞防回归）', () => {
    // 修前红实证位（wf laneG——d5fb44d 校准自带新缺陷）：backward 命中组合
    // 字素中段校准到所属字素终点 gEnd 后，下轮 from = gEnd-1 仍落同字素内、
    // lastIndexOf 必再命中同位——col 恒 gEnd 永久停滞，更早合法出现被永久
    // 遮蔽（探针场景：'🇸 zz 🇺🇸' 三连 backward col 恒 10、0 位独立 🇸 不可
    // 达）。修后 backward 校准吸字素起点 gStart（与 forward 吸 gEnd 对称：
    // back=跳到字符前 / forward=跳到字符后）——from = gStart-1 结构性跳过
    // 已消费字素，连续反向跳恒前进；gStart 亦字素边界，deleteForward 安全
    // 性不变。
    const m = modelWith('🇸 zz 🇺🇸'); // 独立 🇸 [0,2)；🇺🇸 旗字素 [6,10)——旗内 🇸 命中 idx 8（中段）
    m.jumpToChar('🇸', 'backward');
    expect(m.getCursor().col).toBe(6); // 修前 10（吸旗尾 = 起点位，原地不动）——修后吸旗首
    m.jumpToChar('🇸', 'backward');
    expect(m.getCursor().col).toBe(0); // 修前恒 10（停滞）——修后退达独立 🇸 起点（更早出现可达）
    m.jumpToChar('🇸', 'backward');
    expect(m.getCursor().col).toBe(0); // 行首光标前无出现——no-op（既有语义，无 wrap）
  });
});

describe('EditorModel undo', () => {
  it('连续词字符合并一单元：一次 undo 全撤', () => {
    const m = new EditorModel();
    m.insertText('a');
    m.insertText('b');
    m.insertText('c');
    expect(m.canUndo()).toBe(true);
    m.undo();
    expect(m.getText()).toBe('');
    expect(m.canUndo()).toBe(false);
  });

  it('空白独立成步、词接空白后独立成步', () => {
    const m = new EditorModel();
    m.insertText('a');
    m.insertText('b');
    m.insertText('c');
    m.insertText(' ');
    m.insertText('d');
    m.insertText('e');
    m.undo();
    expect(m.getText()).toBe('abc ');
    m.undo();
    expect(m.getText()).toBe('abc');
    m.undo();
    expect(m.getText()).toBe('');
  });

  it('撤销后光标随快照复位', () => {
    const m = modelWith('abcdef');
    m.moveHome();
    m.insertText('X');
    m.undo();
    expect(m.getText()).toBe('abcdef');
    expect(m.getCursor().col).toBe(0);
  });

  it('undo 上限 100：连续空白步超帽丢最旧', () => {
    const m = new EditorModel();
    for (let i = 0; i < 105; i++) m.insertText(' ');
    let undos = 0;
    while (m.canUndo()) {
      m.undo();
      undos++;
    }
    expect(undos).toBe(100);
    // 每次空白插入独立成步：105 步丢最旧 5 步——余 5 个空格撤不掉
    expect(m.getText()).toBe('     ');
  });

  it('提交全清撤回域', () => {
    const m = modelWith('hello');
    m.submit();
    expect(m.canUndo()).toBe(false);
  });
});

describe('EditorModel 输入历史', () => {
  it('trim 空不入册：翻阅无效果', () => {
    const m = new EditorModel();
    m.addToHistory('   ');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('');
  });

  it('连续重复不入册', () => {
    const m = new EditorModel();
    m.addToHistory('a');
    m.addToHistory('a');
    m.addToHistory('b');
    m.navigateHistory(-1); // → 'b'
    m.navigateHistory(-1); // → 'a'
    m.navigateHistory(-1); // 尽头 no-op
    expect(m.getText()).toBe('a');
    expect(m.isBrowsingHistory()).toBe(true);
  });

  it('R55 翻阅方向光标语义：召回后光标恒归条目末尾（向旧 / 向新同归末——修前向旧归首）', () => {
    const m = new EditorModel();
    m.addToHistory('one');
    m.navigateHistory(-1);
    expect(m.getCursor()).toEqual({ line: 0, col: 3 }); // 归末（R55）
    m.navigateHistory(1);
    // 越过最新——清为空稿并退出浏览态（「↓ 回非空草稿」腿退役，R55）
    expect(m.isBrowsingHistory()).toBe(false);
    expect(m.getText()).toBe('');
  });

  it('R55 闸下暂存恒空稿：非空草稿 canNavigateHistory 返 false；↓ 越过最新清为空稿（「回非空草稿」腿退役）', () => {
    const m = modelWith('draft');
    m.addToHistory('h1');
    expect(m.canNavigateHistory()).toBe(false); // 非空草稿且文本 ≠ 上次召回——闸关
    // 空稿入浏览后 ↓ 越过最新清为空稿
    const m2 = new EditorModel();
    m2.addToHistory('h1');
    expect(m2.canNavigateHistory()).toBe(true);
    expect(m2.navigateHistory(-1)).toBe(true);
    expect(m2.getText()).toBe('h1');
    expect(m2.navigateHistory(1)).toBe(true);
    expect(m2.getText()).toBe('');
    expect(m2.isBrowsingHistory()).toBe(false);
  });

  it('历史帽 100：翻到底恰 100 步', () => {
    const m = new EditorModel();
    for (let i = 0; i <= 110; i++) m.addToHistory(`e${i}`);
    m.navigateHistory(-1); // index 0 = e110
    for (let i = 0; i < 99; i++) m.navigateHistory(-1); // index 99 = e11（帽内最旧）
    expect(m.getText()).toBe('e11');
    expect(m.navigateHistory(-1)).toBe(false); // 越帽 no-op（返 false）
    expect(m.getText()).toBe('e11');
  });

  it('编辑动作退出浏览态并清 lastRecalledText（草稿弃——光标归末后行尾插入）', () => {
    const m = new EditorModel();
    m.addToHistory('h1');
    m.navigateHistory(-1); // 召回 'h1'，光标归末 (0,2)
    m.insertText('!'); // 编辑——退出浏览
    expect(m.isBrowsingHistory()).toBe(false);
    expect(m.getText()).toBe('h1!');
    expect(m.canNavigateHistory()).toBe(false); // 闸关：文本 ≠ 上次召回
  });

  it('多行历史召回归末行行尾（R55——修前归首行行首）', () => {
    const m = new EditorModel();
    m.addToHistory('l1\nl2');
    m.navigateHistory(-1);
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
  });

  it('回搜采编清回搜与浏览账——采编后 ↓ 不以采前 draft 抹稿（挖掘 34 轮；修前红：浏览态开搜不清账，采编后单行条目 ↓ 触发恢复腿以采前空 draft 抹稿且 undo 链不可回）', () => {
    const m = new EditorModel(); // 空稿开浏览——R55 闸下底稿恒空
    m.addToHistory('history-entry-old');
    m.addToHistory('search-target-entry');
    m.navigateHistory(-1); // 开历史浏览（index 0）
    m.beginHistorySearch(); // 浏览态开搜
    m.updateSearchQuery('search-target'); // 命中预览（单行条目）
    m.acceptHistorySearch(); // 采编：预览转工作稿
    expect(m.getText()).toBe('search-target-entry');
    expect(m.isBrowsingHistory()).toBe(false); // 修前红：true（陈旧浏览会话残留）
    expect(m.navigateHistory(1)).toBe(false); // ↓——非浏览态 no-op
    expect(m.getText()).toBe('search-target-entry');
  });

  it('R55 导航闸 canNavigateHistory：空稿恒真；非空稿须光标在全文首／末 ∧ 文本 === 上次召回条目', () => {
    const m = new EditorModel();
    expect(m.canNavigateHistory()).toBe(false); // 无史
    m.addToHistory('h1');
    m.addToHistory('h2');
    expect(m.canNavigateHistory()).toBe(true); // 空稿
    m.navigateHistory(-1); // → 'h2'（光标归末）
    expect(m.canNavigateHistory()).toBe(true); // 文本末 ∧ = 上次召回
    m.moveHome(); // (0,0) 文本首
    expect(m.canNavigateHistory()).toBe(true);
    m.moveRight(); // 移进内部
    expect(m.canNavigateHistory()).toBe(false);
    m.moveEnd(); // 回末
    expect(m.canNavigateHistory()).toBe(true);
    m.navigateHistory(-1); // → 'h1'
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
    m.navigateHistory(1); // → 'h2'
    m.navigateHistory(1); // 越过最新 → 空稿、退浏览
    expect(m.isBrowsingHistory()).toBe(false);
    expect(m.getText()).toBe('');
  });
});

describe('EditorModel 持久化史钩（B1——07 §4.1 呈现面件 2 定形注）', () => {
  it('addToHistory 返值两形：真入册 true；trim 空 / 连续重复 false', () => {
    const m = new EditorModel();
    expect(m.addToHistory('   ')).toBe(false); // trim 空
    expect(m.addToHistory('first')).toBe(true); // 真入册
    expect(m.addToHistory('first')).toBe(false); // 连续重复（top-1 全等）
    expect(m.addToHistory('  second  ')).toBe(true); // trim 后真入册
    // 入册集恒 trim 形（与持久层 record 同语义）
    m.navigateHistory(-1);
    expect(m.getText()).toBe('second');
  });

  it('seedHistory 新→旧序覆盖式注入：翻阅即按种子序召回', () => {
    const m = new EditorModel();
    m.seedHistory(['newest', 'mid', 'oldest']);
    m.navigateHistory(-1);
    expect(m.getText()).toBe('newest');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('mid');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('oldest');
    m.navigateHistory(-1); // 尽头 no-op
    expect(m.getText()).toBe('oldest');
  });

  it('seedHistory 覆盖式：既有内存史整替（非追加）', () => {
    const m = new EditorModel();
    m.addToHistory('runtime-only');
    m.seedHistory(['seed-1']);
    m.navigateHistory(-1);
    expect(m.getText()).toBe('seed-1');
    m.navigateHistory(-1); // 尽头——运行期旧条不残
    expect(m.getText()).toBe('seed-1');
  });

  it('种子满 100 后续入册仍正确帽内 pop（帽交互）', () => {
    const m = new EditorModel();
    // 种子 100 条（新→旧序：seed-99 为最新 .. seed-0 为最旧）
    m.seedHistory(Array.from({ length: 100 }, (_, i) => `seed-${99 - i}`));
    // 运行期再入册两条——帽 100 内最旧两条被 pop
    m.addToHistory('runtime-a');
    m.addToHistory('runtime-b');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('runtime-b');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('runtime-a');
    m.navigateHistory(-1);
    expect(m.getText()).toBe('seed-99'); // 种子最新条仍在帽内
    // 帽边界：seed-99..seed-2 在帽内（98 条），seed-1/seed-0 两条已被运行期
    // 入册挤出（帽 pop 语义对种子史同适用）
    for (let i = 0; i < 98; i++) m.navigateHistory(-1);
    expect(m.getText()).toBe('seed-2');
    m.navigateHistory(-1); // 越帽 no-op（seed-1 已挤出）
    expect(m.getText()).toBe('seed-2');
  });

  it('seedHistory 清浏览态残留：注入后非浏览态', () => {
    const m = new EditorModel();
    m.addToHistory('h1');
    m.navigateHistory(-1);
    expect(m.isBrowsingHistory()).toBe(true);
    m.seedHistory(['fresh']);
    expect(m.isBrowsingHistory()).toBe(false); // 浏览态随覆盖复位
    m.navigateHistory(-1);
    expect(m.getText()).toBe('fresh');
  });

  it('种子入浏览态后越过最新清为空稿（R55——与运行期史同浏览语义）', () => {
    const m = new EditorModel();
    m.seedHistory(['seeded']);
    m.navigateHistory(-1);
    expect(m.getText()).toBe('seeded');
    m.navigateHistory(1);
    expect(m.getText()).toBe(''); // R55 闸下暂存恒空稿，越过最新清为空稿
  });
});

describe('EditorModel 提交与设值', () => {
  it('提交返回 trim 全文并全清', () => {
    const m = modelWith('  hi there  ');
    const text = m.submit();
    expect(text).toBe('hi there');
    expect(m.getText()).toBe('');
    expect(m.getCursor()).toEqual({ line: 0, col: 0 });
    expect(m.isEmpty()).toBe(true);
  });

  it('setText：光标归尾、undo 可回', () => {
    const m = new EditorModel();
    m.setText('ab\ncd');
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
    m.setText('');
    m.undo();
    expect(m.getText()).toBe('ab\ncd');
  });
});

describe('EditorModel 整替世代（R69 七勘②／八勘③／九勘③／十勘——稿整替即清夹高账的清账信号：计 setText 与快照恢复类〔undo／redo、restoreDraft〕、增量路不计）', () => {
  it('初值 0；setText 递增（同稿重设亦计——整体设值语义）、undo／redo 快照恢复各递增一次、空栈 no-op 不计', () => {
    const m = new EditorModel();
    expect(m.getReplaceGeneration()).toBe(0);
    m.undo(); // 空栈 no-op——不计
    m.redo();
    expect(m.getReplaceGeneration()).toBe(0);
    m.setText('a\nb\nc');
    expect(m.getReplaceGeneration()).toBe(1);
    m.setText('a\nb\nc'); // 同稿重设——仍计
    expect(m.getReplaceGeneration()).toBe(2);
    m.insertText('x'); // 增量路——不计（下条快照入 undo 栈供撤销）
    expect(m.getReplaceGeneration()).toBe(2);
    m.undo(); // 快照恢复——计
    expect(m.getReplaceGeneration()).toBe(3);
    m.redo(); // 快照恢复——计
    expect(m.getReplaceGeneration()).toBe(4);
    // 单调不回卷：连续撤销逐次递增（回 'a\nb\nc' → 回空稿快照），空栈后不再计
    m.undo();
    expect(m.getReplaceGeneration()).toBe(5);
    expect(m.getText()).toBe('a\nb\nc');
    m.undo();
    expect(m.getReplaceGeneration()).toBe(6);
    expect(m.getText()).toBe('');
    m.undo();
    m.undo();
    expect(m.getReplaceGeneration()).toBe(6);
  });

  it('增量路不计数：逐字插入 / 粘贴（含标记化）/ 删改键 / 换行 / 移动 / 词删全不动世代', () => {
    const m = new EditorModel();
    m.setText('ab\ncd');
    const base = m.getReplaceGeneration();
    m.insertText('Z');
    m.backspace();
    m.addNewLine();
    m.deleteToLineStart();
    m.insertPaste('pq\nrs');
    m.moveLeft();
    m.moveHome();
    m.deleteWordBackward();
    m.deleteForward();
    // 大粘贴走标记化分支——仍是增量路
    m.insertPaste(Array.from({ length: 30 }, (_, i) => `line-${i}`).join('\n'));
    expect(m.getReplaceGeneration()).toBe(base);
  });

  it('【十勘修前红→回归锁】草稿快照恢复 restoreDraft 属整替（切焦与应答窗关闭两路）：有稿恢复与无账清稿（undefined）各递增一次——与 undo／redo 同律', () => {
    const m = new EditorModel();
    m.setText('主稿');
    m.insertText('行'); // 增量路——不动
    const base = m.getReplaceGeneration();
    const snapshot = m.snapshotDraft(); // 只读快照——零副作用不计
    expect(m.getReplaceGeneration()).toBe(base);
    m.setText('答稿'); // 整替
    const afterReplace = m.getReplaceGeneration();
    m.restoreDraft(snapshot); // 应答窗关闭 / 切焦还原——整替（修前红：不计 → 与 afterReplace 同值）
    expect(m.getReplaceGeneration()).toBe(afterReplace + 1);
    expect(m.getText()).toBe('主稿行');
    m.restoreDraft(undefined); // 切焦到无账会话——清稿亦走 restoreDraft（整体换态）
    expect(m.getReplaceGeneration()).toBe(afterReplace + 2);
    expect(m.getText()).toBe('');
  });

  it('【十勘反例锁】不计三类：提交清稿（清空非换稿）/ 历史翻阅召回 / 回搜预览与取消还原（另有键路、稿面可逆）——世代不动', () => {
    const m = new EditorModel();
    m.seedHistory(['three', 'two', 'one']);
    m.setText(''); // 空稿起手（翻阅闸：空稿恒可翻）
    const base = m.getReplaceGeneration();
    // 历史翻阅召回（↑ 取史目整体换行集、↓ 越过最新回空）——不计
    expect(m.navigateHistory(-1)).toBe(true);
    expect(m.getText()).toBe('three');
    expect(m.navigateHistory(-1)).toBe(true);
    expect(m.navigateHistory(1)).toBe(true);
    expect(m.navigateHistory(1)).toBe(true);
    expect(m.getText()).toBe('');
    expect(m.getReplaceGeneration()).toBe(base);
    // 回搜：开搜 → query 预览史目（整体换行集）→ 步进 → 无命中还原 → 取消还原——全程不计
    m.beginHistorySearch();
    m.updateSearchQuery('t'); // 命中预览 three
    expect(m.getText()).toBe('three');
    m.searchStep(-1); // → two
    expect(m.getText()).toBe('two');
    m.updateSearchQuery('zz'); // 无命中——还原草稿
    expect(m.getText()).toBe('');
    m.updateSearchQuery('o'); // 命中 two
    m.cancelHistorySearch(); // 取消——还原搜索前草稿
    expect(m.isSearchingHistory()).toBe(false);
    expect(m.getReplaceGeneration()).toBe(base);
    // 提交清稿（submit 全清——清空非换稿）——不计
    m.setText('待提交');
    const afterSet = m.getReplaceGeneration();
    expect(m.submit()).toBe('待提交');
    expect(m.getText()).toBe('');
    expect(m.getReplaceGeneration()).toBe(afterSet);
  });
});

describe('EditorModel IME 预编辑', () => {
  it('挂起段不并入正文、空串清除', () => {
    const m = modelWith('ab');
    m.setPreedit('中');
    expect(m.pendingPreedit).toBe('中');
    expect(m.getText()).toBe('ab');
    m.setPreedit('');
    expect(m.pendingPreedit).toBeNull();
  });

  it('组字期视觉列含预编辑宽', () => {
    const m = new EditorModel();
    m.setPreedit('中');
    expect(m.cursorDisplayColumn()).toBe(2);
  });
});

describe('EditorModel 视觉行查询', () => {
  it('首 / 末视觉行判（折行面）', () => {
    const m = modelWith('aaaaaaaa\nb', 4);
    // 光标在第二逻辑行——不在首视觉行
    expect(m.isOnFirstVisualLine()).toBe(false);
    expect(m.isOnLastVisualLine()).toBe(true);
    m.moveUp(); // 折行段上移（视觉行 1）
    m.moveUp(); // 视觉行 0
    expect(m.isOnFirstVisualLine()).toBe(true);
  });
});

/* ---------------- 词边界软折下的光标算术（R30 editor-033——2026-12-02 翻档回归锁） ---------------- */

describe('EditorModel 词边界软折下的光标映射与垂直移动', () => {
  it('上下键按视觉行跨词折段移动：段界随词折点（修前硬折段界下落位不同）', () => {
    // 段 [0,6) 'hello ' / [6,15) 'world foo'（宽 10）
    const m = modelWith('hello world foo', 10);
    // 光标落 'world' 内（wo|rld，col 8）：显示列 = 8 − 6 = 2 → 上移落 'hello' 同列
    m.moveHome();
    m.jumpToChar('r', 'forward');
    expect(m.getCursor()).toEqual({ line: 0, col: 8 });
    expect(m.currentVisualLine(m.visualLines())).toBe(1);
    m.moveUp();
    expect(m.getCursor()).toEqual({ line: 0, col: 2 }); // he|llo（修前：硬折单段内 no-op 留 col 8）
    m.moveDown();
    expect(m.getCursor()).toEqual({ line: 0, col: 8 }); // 回 wo|rld
    // 行首起下移：显示列 3 → 次段同列
    m.moveHome();
    for (let i = 0; i < 3; i++) m.moveRight();
    m.moveDown();
    expect(m.getCursor()).toEqual({ line: 0, col: 9 }); // wor|ld foo（修前 no-op 留 col 3）
  });

  it('悬挂空白内的光标仍属前段（显示列越段宽不换行）、跨过空白即落次段首', () => {
    // 段 [0,6) 'ab    '（宽 2——四空格悬挂）/ [6,8) 'cd'（宽 2）
    const m = modelWith('ab    cd', 4);
    const map = m.visualLines();
    m.moveHome();
    for (let i = 0; i < 3; i++) m.moveRight();
    expect(m.currentVisualLine(map)).toBe(0); // 悬挂空格内 col 3（修前：硬折段界 4 → 行 1）
    for (let i = 0; i < 2; i++) m.moveRight();
    expect(m.getCursor()).toEqual({ line: 0, col: 5 });
    expect(m.currentVisualLine(map)).toBe(0); // 仍属前段（修前行 1）
    m.moveRight();
    expect(m.getCursor()).toEqual({ line: 0, col: 6 });
    expect(m.currentVisualLine(map)).toBe(1); // 跨过空白 → 次段首
    // 悬挂位上下移：源显示列 5 越段宽 2 夹尾 → 目标段尾
    m.moveLeft();
    expect(m.getCursor()).toEqual({ line: 0, col: 5 });
    m.moveDown();
    expect(m.getCursor()).toEqual({ line: 0, col: 8 });
    m.moveUp(); // 回程 sticky 列 5 > 段宽 2 → 夹前段可见尾（'ab' 后）
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
  });

  it('home / end 语义不随折形变：逻辑行首尾（词折多段下仍一步到边）', () => {
    const m = modelWith('hello world foo', 10);
    m.moveHome();
    expect(m.getCursor()).toEqual({ line: 0, col: 0 });
    expect(m.currentVisualLine(m.visualLines())).toBe(0);
    m.moveEnd();
    expect(m.getCursor()).toEqual({ line: 0, col: 15 }); // 行尾属末段
    expect(m.currentVisualLine(m.visualLines())).toBe(1);
    expect(m.cursorDisplayColumn()).toBe(15);
  });

  it('CJK 逐字可断的混排行：上下移显示列对齐（双宽不漂移）', () => {
    // '你好 world' @6：段 [0,3) '你好 '（宽 4）/ [3,8) 'world'（宽 5）
    const m = modelWith('你好 world', 6);
    m.moveUp(); // 行尾（显示列 9）→ 夹尾到前段宽 4 → '你好' 后（col 2）
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
    m.moveDown(); // sticky 9 > 5 → 夹后段尾
    expect(m.getCursor()).toEqual({ line: 0, col: 8 });
  });
});

/* ---------------- kill-ring 集成（R3 批 10j） ---------------- */

describe('EditorModel kill-ring 集成', () => {
  it('三 kill 原语被删段入环（词删 / 行首 / 行尾——行内段形）', () => {
    const m = modelWith('hello world');
    m.moveEnd();
    m.deleteWordBackward(); // kill 'world'（词边界不含前导空格——余 'hello '）
    expect(m.getText()).toBe('hello ');
    expect(m.killRing.current()).toBe('world');
    m.insertText('again'); // 'hello again'（空格已余）
    m.moveEnd();
    m.deleteToLineEnd(); // 行尾无内容 = no-op 不入环
    expect(m.killRing.current()).toBe('world');
    m.deleteToLineStart(); // kill 'hello again'
    expect(m.getText()).toBe('');
    expect(m.killRing.current()).toBe('hello again');
  });

  it('行首/行尾合并形 kill 入环换行段', () => {
    const m = modelWith('ab\ncd'); // 光标 (1,2)——'cd' 行尾
    m.moveHome(); // (1,0)
    m.deleteToLineStart(); // 行首合并前行——kill '\n'
    expect(m.getText()).toBe('abcd');
    expect(m.killRing.current()).toBe('\n');
    const m2 = modelWith('ab\ncd');
    m2.moveHome(); // (1,0)
    m2.moveUp(); // (0,0)
    m2.moveEnd(); // (0,2)——'ab' 行尾
    m2.deleteToLineEnd(); // 行尾合并次行——kill '\n'
    expect(m2.getText()).toBe('abcd');
    expect(m2.killRing.current()).toBe('\n');
  });

  it('yank：环头条目插入光标处、光标落尾、区间账在案', () => {
    const m = modelWith('hello world');
    m.moveEnd();
    m.deleteWordBackward(); // kill 'world' → 'hello '
    m.moveHome();
    m.yank(); // 在行首 yank——插 'world'
    expect(m.getText()).toBe('worldhello ');
    expect(m.getCursor()).toEqual({ line: 0, col: 5 });
    expect(m.killRing.activeSpan).toEqual({ line: 0, start: 0, end: 5, text: 'world' });
  });

  it('yankPop：环游标步进替换刚 yank 的段', () => {
    const m = modelWith('one two');
    m.moveEnd();
    m.deleteWordBackward(); // kill 'two' → 'one '（环 [two]）
    m.insertText(' three'); // 'one  three'（空格叠加）
    m.moveEnd();
    m.deleteWordBackward(); // kill 'three' → 'one  '（环 [three, two]）
    m.moveHome();
    m.yank(); // 插 'three'
    expect(m.getText()).toBe('threeone  ');
    m.yankPop(); // 替换为环下一条 'two'
    expect(m.getText()).toBe('twoone  ');
    m.yankPop(); // 回绕替换回 'three'
    expect(m.getText()).toBe('threeone  ');
  });

  it('yank 恒取环头：yankPop 会话残留游标不复用于新 yank', () => {
    const m = new EditorModel();
    m.insertText('beta');
    m.moveHome();
    m.deleteToLineEnd(); // kill 'beta' → 环 [beta]
    m.insertText('alpha');
    m.moveHome();
    m.deleteToLineEnd(); // kill 'alpha' → 环 [alpha, beta]（环头 alpha）
    m.yank(); // 插环头 'alpha'
    expect(m.getText()).toBe('alpha');
    m.yankPop(); // 替换为次条 'beta'（环游标步进到 1）
    expect(m.getText()).toBe('beta');
    m.insertText('X'); // 打断编辑（区间尾追加不改区间内文本——span 不因此失效；
    // 真正兜底的是下一 yank 的 takeHead 归零环游标 + markYank 重记区间账）
    m.yank(); // 新 yank 恒取环头——插 'alpha'（修前实得游标残留位 'beta'）
    expect(m.getText()).toBe('betaXalpha');
    // 紧随的 yankPop 自环头起步进（次条）——循环序与首 yank 后一致
    m.yankPop();
    expect(m.getText()).toBe('betaXbeta');
  });

  it('yankPop 无在案 yank = no-op；区间被编辑后 = no-op（自校验）', () => {
    const m = modelWith('ab');
    m.deleteToLineStart(); // kill 'ab'
    m.yankPop(); // 无 yank 态
    expect(m.getText()).toBe('');
    m.yank(); // 插 'ab'
    m.insertText('X'); // 编辑劈了 yank 区间
    const before = m.getText();
    m.yankPop(); // 区间账失效——no-op
    expect(m.getText()).toBe(before);
  });

  it('yank / yankPop 不入 undo（undo 直跳 kill 前）；kill 入 undo', () => {
    const m = new EditorModel();
    m.insertText('hello world'); // undo 点①：空框
    m.moveEnd();
    m.deleteWordBackward(); // kill 'world' → 'hello '（undo 点②：全量）
    m.yank(); // 插回 'world'（不入 undo——恢复非破坏）
    expect(m.getText()).toBe('hello world');
    m.undo(); // 直跳 kill 前（跳过 yank——yank 无 undo 点）
    expect(m.getText()).toBe('hello world');
    m.undo(); // 恰两步到底——kill 的 undo 点已耗
    expect(m.getText()).toBe('');
    expect(m.canUndo()).toBe(false);
  });

  it('词删（alt+backspace 同动作）与行删（ctrl+u / ctrl+k）入 undo 正常', () => {
    const m = modelWith('keep drop');
    m.moveEnd();
    m.deleteWordBackward();
    expect(m.getText()).toBe('keep ');
    m.undo();
    expect(m.getText()).toBe('keep drop');
  });
});

/* ---------------- 粘贴标记化（R3 批 10j） ---------------- */

describe('EditorModel 粘贴标记化', () => {
  /** 造超阈粘贴文本（THRESHOLD+1 行） */
  const bigPaste = Array.from({ length: 21 }, (_, i) => `行${i}`).join('\n');
  const smallPaste = 'a\nb\nc';

  it('超阈粘贴：标记恒独占行 + 登记原文 + undo 单步', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]']);
    expect(m.isPasteMarkerLine(0)).toBe(true);
    expect(m.getText()).toBe('[paste #1 +21 lines]'); // 框内只呈现标记
    m.undo();
    expect(m.getText()).toBe('');
    expect(m.isPasteMarkerLine(0)).toBe(false); // 登记随快照回退
  });

  it('阈内小粘贴整段入框（原语义不变）', () => {
    const m = new EditorModel();
    m.insertPaste(smallPaste);
    expect(m.getLines()).toEqual(['a', 'b', 'c']);
    expect(m.isPasteMarkerLine(0)).toBe(false);
  });

  it('R18 双判据边界——行数：恰 20 行整段入框、21 行标记化', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `行${i}`).join('\n');
    const m = new EditorModel();
    m.insertPaste(twenty);
    expect(m.getLines()).toHaveLength(20);
    expect(m.isPasteMarkerLine(0)).toBe(false);
    const m2 = new EditorModel();
    m2.insertPaste(`${twenty}\n行20`);
    expect(m2.getLines()).toEqual(['[paste #1 +21 lines]']);
  });

  it('R18 双判据边界——字符数：单行恰 1000 码点整段入框、1001 码点标记化（修前长单行永不折叠）', () => {
    const m = new EditorModel();
    m.insertPaste('a'.repeat(1000)); // 恰阈——不折叠
    expect(m.getLines()).toEqual(['a'.repeat(1000)]);
    expect(m.isPasteMarkerLine(0)).toBe(false);
    const m2 = new EditorModel();
    m2.insertPaste('a'.repeat(1001)); // 超阈——单行亦折叠
    expect(m2.getLines()).toEqual(['[paste #1 +1 lines]']);
    expect(m2.isPasteMarkerLine(0)).toBe(true);
    // 码点计数（代理对计 1——与提交帽 chars().count() 口径同）：1000 个 emoji（2000 码元）
    // 不折叠、1001 个折叠
    const m3 = new EditorModel();
    m3.insertPaste('😀'.repeat(1000));
    expect(m3.isPasteMarkerLine(0)).toBe(false);
    const m4 = new EditorModel();
    m4.insertPaste('😀'.repeat(1001));
    expect(m4.isPasteMarkerLine(0)).toBe(true);
  });

  it('R18 双判据取或：行数阈内而字符数超阈走标记化——四律维持（原子占位 / 提交展开 / undo 整段 / 光标整段算术）', () => {
    // 10 行 × 100 字符 + 9 换行 = 1009 码点（行数 ≤ 20、字符 > 1000）
    const longLines = Array.from({ length: 10 }, () => 'b'.repeat(100)).join('\n');
    const m = new EditorModel();
    m.insertPaste(longLines);
    expect(m.getLines()).toEqual(['[paste #1 +10 lines]']); // 修前：10 行整段入框
    expect(m.getCursor()).toEqual({ line: 0, col: 20 }); // 光标落标记行尾（整段算术）
    m.moveHome();
    m.backspace(); // 标记行上删除 = 删整行 + 注销登记
    expect(m.getText()).toBe('');
    m.undo(); // undo 单步整段复回
    expect(m.getLines()).toEqual(['[paste #1 +10 lines]']);
    expect(m.isPasteMarkerLine(0)).toBe(true);
    expect(m.submit()).toBe(longLines); // 提交时展开回正文
  });

  it('行中粘贴标记：劈行独占、前后文本保全', () => {
    const m = modelWith('abcdef'); // 光标行尾
    m.moveHome();
    m.moveRight();
    m.moveRight();
    m.moveRight(); // col 3——'abc|def'
    m.insertPaste(bigPaste);
    expect(m.getLines()).toEqual(['abc', '[paste #1 +21 lines]', 'def']);
    expect(m.getCursor()).toEqual({ line: 2, col: 0 });
  });

  it('提交时展开回正文（标记换原文）', () => {
    const m = new EditorModel();
    m.insertText('问：');
    m.insertPaste(bigPaste);
    const out = m.submit();
    expect(out).toBe(`问：\n${bigPaste}`); // trim 后形
    expect(m.getText()).toBe(''); // 全清
  });

  it('getExpandedText 只读展开投影：标记行展开回原文 + 状态零扰动（外编播种面——挖掘 32 轮）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    expect(m.getExpandedText()).toBe(bigPaste); // 标记行 → 登记原文
    expect(m.getText()).toBe('[paste #1 +21 lines]'); // 框内仍只呈现标记（只读不动状态）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]']); // 行集与登记均未动
    // 混合稿面：普通行原样透传（展开只换标记行）
    m.insertText('尾部'); // 守卫开新行（标记不劈——既有测试同形）
    expect(m.getExpandedText()).toBe(`${bigPaste}\n尾部`);
  });

  it('标记行上删除键 = 删整标记行（任意位、六原语同律、undo 单步）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.insertText('尾部'); // 标记行尾打字——守卫开新行（标记不劈）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾部']);
    m.moveUp(); // 回标记行
    m.moveEnd();
    m.backspace(); // 标记行内退格——删整标记行
    expect(m.getLines()).toEqual(['尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(false);
    m.undo();
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾部']); // 整行回退
  });

  it('标记内插入 = 就地展开（原文替换标记行、光标落原文首行首）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste); // lines [marker]，光标 (0,20)
    m.insertText('尾部'); // 行尾守卫 → 后置空行：lines [marker, '尾部']
    m.moveUp(); // sticky 列保持（显示列 4——'尾部' CJK 双宽）→ (0,4)——标记内部
    expect(m.getCursor()).toEqual({ line: 0, col: 4 });
    m.insertText('X'); // 就地展开：登记原文整行替换标记、光标落原文首行首再落字
    expect(m.getLines()).toEqual(['X行0', ...Array.from({ length: 20 }, (_, i) => `行${i + 1}`), '尾部']);
    expect(m.getCursor()).toEqual({ line: 0, col: 1 });
    m.undo(); // 快照在展开前（守卫/undo 共位）——撤输入字并回标记形（登记随快照恢复）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(true); // 登记随快照恢复——submit 仍可取回原文
  });

  it('标记内换行 = 原子换行（行后插空行、标记保全、submit 取回原文）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste); // lines [marker]，光标 (0,20)
    m.insertText('尾部'); // 行尾守卫 → 后置空行：lines [marker, '尾部']
    m.moveUp(); // sticky 列保持（显示列 4——'尾部' CJK 双宽）→ (0,4)——标记内部
    expect(m.getCursor()).toEqual({ line: 0, col: 4 });
    m.addNewLine(); // 标记内部换行——守卫：不劈标记，行后插空行、光标落新行首
    expect(m.getCursor()).toEqual({ line: 1, col: 0 });
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '', '尾部']); // 标记恒完整
    expect(m.isPasteMarkerLine(0)).toBe(true);
    m.undo(); // 原子换行单步可撤——标记形回（登记随快照恢复）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(true);
    m.addNewLine(); // 撤后再换行同律原子
    const out = m.submit(); // 提交照常展开回原文——登记原文不丢
    expect(out).toBe(`${bigPaste}\n\n尾部`);
  });

  it('标记内粘贴（大段）= 标记原子落位（行后落新标记、旧标记保全、submit 双取回）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste); // lines [marker]，光标 (0,20)
    m.insertText('尾部'); // 行尾守卫 → 后置空行：lines [marker, '尾部']
    m.moveUp(); // sticky 列保持（显示列 4——'尾部' CJK 双宽）→ (0,4)——标记内部
    expect(m.getCursor()).toEqual({ line: 0, col: 4 });
    m.insertPaste(bigPaste); // 标记内部大粘贴——守卫：不劈标记，新标记落标记后新行
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '[paste #2 +21 lines]', '尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(true); // 旧标记恒完整（登记可取回）
    expect(m.isPasteMarkerLine(1)).toBe(true);
    m.undo(); // 粘贴原子一步可撤（守卫改行集随本步回退——回标记形）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(true);
    m.insertPaste(bigPaste); // 撤后再粘贴同律原子
    const out = m.submit();
    expect(out).toBe(`${bigPaste}\n${bigPaste}\n尾部`); // 两段登记原文都取回——无静默丢失
  });

  it('标记内粘贴（小段）= 标记原子落位（粘贴落标记后新行、标记保全、submit 取回原文）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.insertText('尾部'); // lines [marker, '尾部']
    m.moveUp(); // → (0,4)——标记内部
    expect(m.getCursor()).toEqual({ line: 0, col: 4 });
    m.insertPaste(smallPaste); // 标记内部小粘贴——守卫：粘贴段落标记后新行（不劈不拼标记）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', 'a', 'b', 'c', '尾部']);
    expect(m.isPasteMarkerLine(0)).toBe(true);
    const out = m.submit();
    expect(out).toBe(`${bigPaste}\na\nb\nc\n尾部`); // 登记原文经标记展开取回
  });

  it('标记行首 / 行尾粘贴守卫：粘贴落标记外新行（标记恒独占、不劈不拼）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste); // lines [marker]，光标 (0,20)——标记行尾（最可达位：粘贴即落此）
    m.insertPaste('追加'); // 单行小粘贴行尾守卫 → 后置空行：粘贴落标记后（直插会并成 '[paste #1 +21 lines]追加' 毁标记）
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '追加']);
    m.undo(); // 回 [marker]（光标 (0,20)）
    m.moveHome(); // (0,0)——标记行首
    m.insertPaste(smallPaste); // 多行小粘贴行首守卫 → 前置空行：粘贴落标记前
    expect(m.getLines()).toEqual(['a', 'b', 'c', '[paste #1 +21 lines]']);
    const out = m.submit();
    expect(out).toBe(`a\nb\nc\n${bigPaste}`);
  });

  it('jumpToChar 落标记内部换行：同律原子不劈标记', () => {
    const m = new EditorModel();
    m.insertText('头');
    m.insertPaste(bigPaste); // 劈行独占 → lines ['头', marker]，光标 (1,20)
    m.insertText('尾'); // 行尾守卫 → lines ['头', marker, '尾']，光标 (2,1)
    m.jumpToChar('a', 'backward'); // 多行搜索无标记原子界——回搜 'a' 命中标记内 col 2
    expect(m.getCursor()).toEqual({ line: 1, col: 2 });
    m.addNewLine();
    expect(m.getLines()).toEqual(['头', '[paste #1 +21 lines]', '', '尾']);
    const out = m.submit(); // 登记原文经标记展开取回
    expect(out).toBe(`头\n${bigPaste}\n\n尾`);
  });

  it('标记行首 / 行尾换行：劈点在标记外——标记恒完整（锁既有边界形）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.insertText('尾'); // lines [marker, '尾部']——'尾' 单 CJK 字
    m.moveUp();
    m.moveEnd(); // (0,20)——标记行尾
    m.addNewLine();
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '', '尾']);
    expect(m.getCursor()).toEqual({ line: 1, col: 0 });
    m.undo(); // 回 [marker, '尾']（光标 (0,20)）
    m.moveHome(); // (0,0)——标记行首
    m.addNewLine();
    expect(m.getLines()).toEqual(['', '[paste #1 +21 lines]', '尾']);
    expect(m.getCursor()).toEqual({ line: 1, col: 0 }); // 光标落劈形的尾段行（标记行首）
    const out = m.submit();
    expect(out).toBe(`${bigPaste}\n尾`);
  });

  it('标记行首 / 行尾插入守卫：前置换行 / 后置空行（标记恒独占）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.moveEnd();
    m.insertText('尾'); // 行尾守卫——后置空行
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾']);
  });

  it('标记行键入 undo 不残留守卫空行（守卫/undo 共位——3ac74f4 insertPaste 形随迁）', () => {
    // 行首键入：守卫前置空行——undo 须连同守卫空行一并撤回（修前快照拍在
    // splice 之后：undo 只撤键入字、残留守卫空行，文本多出前导换行）
    const m = new EditorModel();
    m.insertPaste(bigPaste); // lines [marker]，光标 (0,20)——标记行尾
    m.moveHome(); // (0,0)——标记行首
    m.insertText('x'); // 守卫前置空行再落字 → ['x', marker]
    m.undo();
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]']);
    expect(m.isPasteMarkerLine(0)).toBe(true); // 登记随快照恢复——submit 仍可取回原文
    // 行尾键入：守卫后置空行——同律一并可撤
    m.moveEnd(); // (0,20)——标记行尾
    m.insertText('尾'); // 守卫后置空行再落字 → [marker, '尾']
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '尾']);
    m.undo();
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]']);
  });

  it('undo 恢复标记形：登记表随快照一致（再删可再 undo）', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.deleteToLineStart(); // 标记行整删
    expect(m.getText()).toBe('');
    m.undo(); // 回标记形
    expect(m.isPasteMarkerLine(0)).toBe(true); // 登记随快照恢复
    const out = m.submit();
    expect(out).toBe(bigPaste); // 展开照常
  });

  it('序号从登记表推导（max+1）——多标记并存', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    m.insertText('\n');
    m.insertPaste(bigPaste);
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]', '', '[paste #2 +21 lines]']);
    const out = m.submit();
    expect(out).toBe(`${bigPaste}\n\n${bigPaste}`);
  });

  it('合并邻行是标记行：六删除原语删整标记行不拼接（登记注销、无静默丢失）', () => {
    // 修前红实证位（wf laneC ①）：六删除原语只守光标所在行（markerIdAt(
    // cursorLine) → deleteMarkerLine），行合并支无条件字符串拼接——邻行是
    // 标记行时 '[paste #1 +21 lines]' 被并成 'abc[paste #1 +21 lines]'，
    // parsePasteMarker 严格形不再命中 → submit 取不回登记原文（21 行粘贴
    // 静默丢失）。修后循六原语「标记行上删除 = 删整标记行」律（07 §4.1 R3
    // 删除按整段算术）：合并邻行命中登记 → deleteMarkerLine(邻行)——整行
    // 删除 + 登记注销 + 光标钳到合并后行内合法位。
    // 前向族布置：光标在标记行**前一行**行尾（合并次标记行）
    const setupForward = (): EditorModel => {
      const m = new EditorModel();
      m.insertText('abc'); // lines ['abc']
      m.insertPaste(bigPaste); // 行尾落标记 → lines ['abc', '[paste #1 +21 lines]']
      m.moveUp(); // sticky 夹尾 → (0,3)——'abc' 行尾
      return m;
    };
    // 后向族布置：光标在标记行**次一行**行首（合并前行标记）
    const setupBackward = (): EditorModel => {
      const m = new EditorModel();
      m.insertText('abc');
      m.insertPaste(bigPaste); // lines ['abc', '[paste #1 +21 lines]']
      m.insertText('尾部'); // 标记行尾守卫后置空行 → lines ['abc', marker, '尾部']
      m.moveHome(); // (2,0)——标记行次行行首
      return m;
    };
    // 前向族（光标行尾合并次标记行）：deleteForward / deleteToLineEnd / deleteWordForward
    for (const op of ['deleteForward', 'deleteToLineEnd', 'deleteWordForward'] as const) {
      const m = setupForward();
      m[op]();
      expect(m.getLines()).toEqual(['abc']); // 修前 ['abc[paste #1 +21 lines]']——拼接毁形
      expect(m.getCursor()).toEqual({ line: 0, col: 3 }); // 删末行位——光标留本行行尾
      expect(m.killRing.current()).toBeNull(); // 原子整删不压 kill 环（被删是整标记行非换行段）
      expect(m.submit()).toBe('abc'); // 登记注销无孤儿——行集↔登记一致
    }
    // 后向族（标记行次行行首合并前行）：backspace / deleteToLineStart / deleteWordBackward
    for (const op of ['backspace', 'deleteToLineStart', 'deleteWordBackward'] as const) {
      const m = setupBackward();
      m[op]();
      expect(m.getLines()).toEqual(['abc', '尾部']); // 修前行 1 被并成 '[paste #1 +21 lines]尾部'
      expect(m.getCursor()).toEqual({ line: 1, col: 0 }); // 删中段位——光标落上移后本行首
      expect(m.killRing.current()).toBeNull();
      expect(m.submit()).toBe('abc\n尾部');
    }
  });

  it('合并邻标记行删除 undo 单步回标记形（登记随快照恢复——submit 取回原文）', () => {
    const m = new EditorModel();
    m.insertText('abc');
    m.insertPaste(bigPaste);
    m.insertText('尾部'); // lines ['abc', marker, '尾部']
    m.moveHome(); // (2,0)
    m.backspace(); // 邻行标记整删
    expect(m.getLines()).toEqual(['abc', '尾部']);
    m.undo(); // deleteMarkerLine 单步——undo 回删除前标记形
    expect(m.getLines()).toEqual(['abc', '[paste #1 +21 lines]', '尾部']);
    expect(m.isPasteMarkerLine(1)).toBe(true); // 登记随快照恢复
    expect(m.submit()).toBe(`abc\n${bigPaste}\n尾部`); // 原文经标记展开取回——无丢失
  });

  it('历史翻阅整体换行集清登记：孤儿登记不给手敲同形文本伪原子性', () => {
    // 修前红实证位（wf laneC ③）：翻阅支只写 state.lines 落光标、markers
    // 不动——draft 被浏览替换且用户在浏览态编辑（exitHistoryBrowsing 弃
    // draft）后，登记表残留孤儿条目而行集无对应标记行；markerIdAt 只按
    // 「行文本 parse 命中 + 登记表命中」判原子性 → 用户手敲同形文本行伪获
    // 标记原子性（dim 呈现 + 退格删整行——违 paste-marker「用户手敲同形
    // 文本不获原子性」设计意图）。修后翻阅支同步清 markers。
    // R55 起非空草稿不可入浏览——改经空稿开浏览后编辑弃稿，登记残留面同形
    const m = new EditorModel();
    m.addToHistory('h1');
    m.navigateHistory(-1); // 入浏览——行集整体换 ['h1']（R55：须空稿开浏览）
    m.insertText('!'); // 浏览态编辑——draft 弃置（exitHistoryBrowsing）；光标归末后插 → 'h1!'
    m.addNewLine(); // lines ['h1!', '']、光标 (1,0)
    for (const ch of '[paste #1 +21 lines]') m.insertText(ch); // 手敲同形文本
    expect(m.isPasteMarkerLine(1)).toBe(false); // 修前 true——孤儿登记伪原子
    m.backspace();
    expect(m.getLines()[1]).toBe('[paste #1 +21 lines'); // 修前整行删——修后退格删单字符
    expect(m.getCursor()).toEqual({ line: 1, col: 19 });
  });

  it('历史翻阅清登记不伤恢复路：undo 回浏览前稿登记随快照恢复（submit 取回原文）', () => {
    const m = new EditorModel();
    m.addToHistory('h1');
    m.insertPaste(bigPaste);
    // R55 闸下非空草稿不可入浏览；登记清空的恢复路经 undo 栈兑现：清空草稿
    //（ctrl+c 清稿 setText 路 pushUndo）→ ↑ 浏览（行集 ['h1']、登记清空）→
    // undo 回空稿再 undo 回带标记的原稿——markers 随快照恢复
    m.setText(''); // 清稿（可逆——pushUndo 拍下带标记的稿）
    m.navigateHistory(-1); // pushUndo 拍下空稿，行集 ['h1']、登记清空
    expect(m.isPasteMarkerLine(0)).toBe(false); // 浏览行不是标记行
    m.undo(); // 回空稿
    m.undo(); // 回带标记的原稿
    expect(m.isPasteMarkerLine(0)).toBe(true);
    expect(m.submit()).toBe(bigPaste);
  });
});

/* ---------------- visualLines memo（渲染热路径——每调全量重建 → 同 state 单建） ---------------- */

describe('EditorModel visualLines memo', () => {
  it('同 state 双调命中缓存：底层构建恰一次、返回同引用（修前每调全量重建）', () => {
    const m = modelWith('一二三\nabcd\n末行', 10);
    visualBuildCalls.count = 0;
    const first = m.visualLines();
    const second = m.visualLines();
    expect(second).toBe(first); // 缓存存 VisualSegment[] 引用——双调同数组
    expect(visualBuildCalls.count).toBe(1); // 修前 2
  });

  it('行集变更（单段插入 = 行内 in-place 改）失效：重建且内容与无 memo 直建等价', () => {
    const m = modelWith('abcd', 10);
    m.visualLines(); // 预热缓存
    visualBuildCalls.count = 0;
    m.insertText('中'); // 单段插入走行内原地改（最易漏失效的更新形）
    const map = m.visualLines();
    expect(visualBuildCalls.count).toBe(1); // 缓存已失效——重构建
    expect(map).toEqual(buildVisualLineMap(['abcd中'], 10)); // 内容新鲜非陈旧段
  });

  it('布局宽变更失效：按新宽重折、宽回旧值亦重折（宽键比对不吃陈旧段）', () => {
    const m = modelWith('abcdefgh', 8);
    expect(m.visualLines().length).toBe(1);
    m.setLayoutWidth(3);
    expect(m.visualLines().length).toBe(3); // 3 列字素硬折三段
    m.setLayoutWidth(8);
    expect(m.visualLines().length).toBe(1); // 回旧宽重折——不用首段缓存
  });

  it('纯光标面移动零失效：移动族连击缓存恒命中（修前连击各再建）', () => {
    const m = modelWith('a\nb\nc\nd\ne', 80);
    m.visualLines();
    visualBuildCalls.count = 0;
    m.moveDown();
    m.moveUp();
    m.pageDown(2);
    m.pageUp(2);
    m.moveHome();
    m.moveEnd();
    m.jumpToChar('c', 'forward');
    expect(visualBuildCalls.count).toBe(0); // 光标不改行集——零重构建
  });

  it('undo 恢复（state 整体换引用路）失效：映射随快照新鲜', () => {
    const m = modelWith('ab');
    m.insertText('c');
    m.visualLines(); // 预热 'abc' 缓存
    visualBuildCalls.count = 0;
    m.undo();
    const map = m.visualLines();
    expect(visualBuildCalls.count).toBe(1);
    expect(map).toEqual(buildVisualLineMap(['ab'], 80));
  });

  it('历史翻阅恢复（lines 换引用路）失效：映射随历史条目新鲜', () => {
    const m = new EditorModel();
    m.setText('first');
    m.submit();
    m.addToHistory('first');
    m.insertText('draft');
    m.visualLines(); // 预热 'draft' 缓存
    visualBuildCalls.count = 0;
    m.navigateHistory(-1); // 入浏览态：lines 整体换 ['first']
    const map = m.visualLines();
    expect(visualBuildCalls.count).toBe(1);
    expect(map).toEqual(buildVisualLineMap(['first'], 80));
  });

  it('onChange 回调内读 visualLines 即新鲜（失效先于通知——不留陈旧缓存窗）', () => {
    const m = new EditorModel();
    let observed: VisualSegment[] | null = null;
    m.onChange = () => {
      observed = m.visualLines();
    };
    m.insertText('中');
    expect(observed).toEqual(buildVisualLineMap(['中'], 80));
  });
});

describe('EditorModel 历史回搜态机（挖掘 31 轮 [3]——ctrl+r 增量搜索）', () => {
  /** 播种装置：史新→旧 = three/two/one（unshift 前插——addToHistory 末次最新） */
  function seeded(): EditorModel {
    const m = new EditorModel();
    m.addToHistory('one');
    m.addToHistory('two');
    m.addToHistory('three');
    return m;
  }

  it('三态迁移：idle → match → none → match（query 翻转重算）', () => {
    const m = seeded();
    expect(m.isSearchingHistory()).toBe(false);
    m.beginHistorySearch();
    expect(m.getHistorySearch()).toMatchObject({ query: '', status: 'idle' });
    m.updateSearchQuery('on');
    expect(m.getHistorySearch()).toMatchObject({ query: 'on', status: 'match' });
    m.updateSearchQuery('onx'); // 无命中
    expect(m.getHistorySearch()).toMatchObject({ query: 'onx', status: 'none' });
    expect(m.getText()).toBe(''); // none 态还原草稿（装置空稿）
    m.updateSearchQuery('on');
    expect(m.getHistorySearch()).toMatchObject({ query: 'on', status: 'match' }); // 改回重算
    expect(m.getText()).toBe('one'); // 预览再入稿
  });

  it('去重首见：全文 Set 去重、保留最新位（非连续重复史）', () => {
    const m = new EditorModel();
    m.addToHistory('one');
    m.addToHistory('two');
    m.addToHistory('one'); // 非连续重复（连续去重闸不挡）
    m.beginHistorySearch();
    m.updateSearchQuery('on');
    // matches 恰一条（下标 0 = 最新 one）；步进两端 no-op
    expect(m.getHistorySearch()?.status).toBe('match');
    expect(m.getText()).toBe('one');
    m.searchStep(1);
    m.searchStep(-1);
    expect(m.getText()).toBe('one');
  });

  it('accept 后 undo 回搜前稿：beginHistorySearch 的 pushUndo 一步可回', () => {
    const m = seeded();
    m.insertText('abc'); // 回搜前工作稿
    m.beginHistorySearch();
    m.updateSearchQuery('two');
    expect(m.getText()).toBe('two'); // 预览
    m.acceptHistorySearch();
    expect(m.isSearchingHistory()).toBe(false);
    expect(m.getText()).toBe('two'); // 预览转正
    m.undo();
    expect(m.getText()).toBe('abc'); // 撤回回搜前工作稿
  });

  it('cancel 还原草稿快照（开搜时点的稿件）', () => {
    const m = seeded();
    m.insertText('底稿');
    m.beginHistorySearch();
    m.updateSearchQuery('three'); // 预览占据
    m.cancelHistorySearch();
    expect(m.isSearchingHistory()).toBe(false);
    expect(m.getText()).toBe('底稿');
  });

  it('setText 程序旁路收搜：搜索态连清、草稿不还原（程序面语义优先）', () => {
    const m = seeded();
    m.insertText('底稿');
    m.beginHistorySearch();
    m.updateSearchQuery('two');
    m.setText('程序稿');
    expect(m.isSearchingHistory()).toBe(false);
    expect(m.getText()).toBe('程序稿'); // 不还原 '底稿'——程序设值胜出
  });

  it('空 query / 空命中集步进 no-op 稳定（不炸不越界）', () => {
    const m = new EditorModel(); // 空史
    m.beginHistorySearch();
    m.searchStep(-1); // 空 query 守卫直返
    m.searchStep(1);
    expect(m.getHistorySearch()?.status).toBe('idle');
    m.updateSearchQuery('zz'); // 空史无命中
    m.searchStep(-1); // matches 空守卫直返
    expect(m.getHistorySearch()?.status).toBe('none');
  });

  it('seedHistory 种子史入命中集（持久化史同源可搜）', () => {
    const m = new EditorModel();
    m.seedHistory(['alpha', 'beta']);
    m.beginHistorySearch();
    m.updateSearchQuery('be');
    expect(m.getText()).toBe('beta');
  });
});

/* ================= 模态原语三件（39 池 P4·L——07 §4.1 R5 mode 域） ================= */

describe('EditorModel 模态原语（moveToFirstLine / moveToLastLine / deleteCurrentLine）', () => {
  it('moveToFirstLine：行归 0 + 列夹目标行行尾', () => {
    const m = modelWith('aaa\nbbbb\ncc'); // 光标归尾（末行 col 2）
    m.moveToFirstLine();
    expect(m.getCursor()).toEqual({ line: 0, col: 2 }); // 列夹（原 col 2 ≤ 3 保持）
    m.moveEnd(); // 首行行尾（col 3）
    m.moveToFirstLine();
    expect(m.getCursor()).toEqual({ line: 0, col: 3 }); // 列超目标行不夹（本行即目标）
  });

  it('moveToLastLine：行归末 + 列夹', () => {
    const m = modelWith('aaaa\ncc'); // 末行 col 2
    m.moveHome();
    m.moveUp(); // 首行 col 0
    m.moveToLastLine();
    expect(m.getCursor()).toEqual({ line: 1, col: 0 }); // 列夹末行（0 ≤ 2 保持）
    const n = modelWith('aa\nb');
    n.moveHome(); // 归尾光标先落行首（末行）
    n.moveUp(); // 首行行首
    n.moveEnd(); // 首行行尾 col 2
    n.moveToLastLine();
    expect(n.getCursor()).toEqual({ line: 1, col: 1 }); // 列 2 > 末行长 1 → 夹 1
  });

  it('moveToFirstLine：跨行落位字素校准——源行边界列在目标行落代理对中段时吸所属字素起点（68 轮件 F）', () => {
    // 首行 'a😀b'（表情 [1,3)）、次行 'ab😀'（表情 [2,4)）：次行 col 2 = 表情
    // 起点合法边界；同列位 2 在首行落表情代理对中段——修前 (0,2) 半字落位红
    const m = modelWith('a😀b\nab😀'); // setText 光标 (1,4)
    m.moveLeft(); // (1,2)：次行表情起点（合法字素边界）
    m.moveToFirstLine();
    expect(m.getCursor()).toEqual({ line: 0, col: 1 }); // 吸所属字素起点（表情 [1,3)）
  });

  it('moveToLastLine：跨行落位字素校准——镜像形（68 轮件 F）', () => {
    // 首行 'ab😀'（表情 [2,4)）、次行 'a😀b'（表情 [1,3)）：首行 col 2 = 表情
    // 起点合法边界；同列位 2 在末行落表情代理对中段——修前 (1,2) 半字落位红
    const m = modelWith('ab😀\na😀b'); // setText 光标 (1,4)
    m.moveHome(); // (1,0)
    m.moveUp(); // (0,0)
    m.moveRight(); // (0,1)
    m.moveRight(); // (0,2)：首行表情起点（合法字素边界）
    m.moveToLastLine();
    expect(m.getCursor()).toEqual({ line: 1, col: 1 }); // 吸所属字素起点（表情 [1,3)）
  });

  it('moveToFirstLine/moveToLastLine：钳位值天然边界校准幂等——ASCII 位/字素界/行尾夹取不后缩（68 轮件 F 正锁）', () => {
    // ASCII 行：钳位 col 2 在 'abcd' 是天然边界——校准幂等不后缩（防「过度
    // 校准」回归：裸 prevGraphemeBoundary 形会把 col 2 错缩到 1）
    const m = modelWith('abcd\nab'); // setText 光标 (1,2)
    m.moveToFirstLine();
    expect(m.getCursor()).toEqual({ line: 0, col: 2 });
    // 目标行表情起点边界（'ax😀' 表情 [2,4)、col 2 = 起点）同幂等——不吸前字素
    const n = modelWith('ax😀\nabcdefgh'); // setText 光标 (1,8)
    n.moveHome(); // (1,0)
    n.moveRight(); // (1,1)
    n.moveRight(); // (1,2)
    n.moveToFirstLine();
    expect(n.getCursor()).toEqual({ line: 0, col: 2 });
    // 行尾夹取（钳位值 = 目标行行长 = 天然边界）——既有夹尾语义保持
    const q = modelWith('ab\nabcd'); // setText 光标 (1,4)
    q.moveToFirstLine();
    expect(q.getCursor()).toEqual({ line: 0, col: 2 }); // 夹至首行行尾不后缩
    const p = modelWith('abcd\nab'); // setText 光标 (1,2)
    p.moveToLastLine();
    expect(p.getCursor()).toEqual({ line: 1, col: 2 }); // G 侧同律（列 ≤ 末行行长保持）
  });

  it('deleteCurrentLine：中位行删除光标落删除位行首 + undo 单步回', () => {
    const m = modelWith('aaa\nbbb\nccc'); // 末行
    m.moveToFirstLine();
    m.moveDown(); // 行 1
    const removed = m.deleteCurrentLine();
    expect(removed).toBe('bbb');
    expect(m.getLines()).toEqual(['aaa', 'ccc']);
    expect(m.getCursor()).toEqual({ line: 1, col: 0 }); // 删除位新行首
    m.undo();
    expect(m.getLines()).toEqual(['aaa', 'bbb', 'ccc']);
  });

  it('deleteCurrentLine：末行删除光标落新末行行尾；单行稿删成空行不灭稿', () => {
    const m = modelWith('aaa\nbbb');
    const removed = m.deleteCurrentLine();
    expect(removed).toBe('bbb');
    expect(m.getCursor()).toEqual({ line: 0, col: 3 }); // 新末行行尾
    const single = modelWith('only');
    expect(single.deleteCurrentLine()).toBe('only');
    expect(single.getLines()).toEqual(['']); // 不灭稿
    expect(single.getCursor()).toEqual({ line: 0, col: 0 });
  });

  it('deleteCurrentLine 不入 kill 环（模态寄存器分立律——环账零漂移）', () => {
    const m = modelWith('aaa');
    m.deleteCurrentLine();
    expect(m.killRing.size).toBe(0);
  });
});

/* ---------------- 草稿快照与恢复原语（R37——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252） ---------------- */

describe('EditorModel 草稿快照与恢复（R37 应答窗草稿快照——修前红：无 snapshotDraft / restoreDraft 原语）', () => {
  /** 超阈粘贴文本（THRESHOLD+1 行——标记化形，登记表随快照的观测面） */
  const bigPaste = Array.from({ length: 21 }, (_, i) => `行${i}`).join('\n');

  it('快照 → 清稿 → 恢复：行集、光标位、粘贴标记登记原样回来 + onChange 通知', () => {
    const m = modelWith('第一行\n第二行');
    m.moveToFirstLine();
    m.moveHome();
    m.moveRight(); // 光标停在 {0, 1}——非行尾位（恢复须复原光标位而非归尾）
    expect(m.getCursor()).toEqual({ line: 0, col: 1 });
    m.insertPaste(bigPaste); // 标记行独占（劈行落位——光标位标记行）
    expect(m.isPasteMarkerLine(1)).toBe(true);
    const snapshot = m.snapshotDraft();
    const before = { lines: m.getLines(), cursor: m.getCursor(), expanded: m.getExpandedText() };
    m.setText(''); // 应答车换稿帧
    expect(m.getText()).toBe('');
    const spy = vi.fn();
    m.onChange = spy;
    m.restoreDraft(snapshot);
    expect(m.getLines()).toEqual(before.lines);
    expect(m.getCursor()).toEqual(before.cursor); // 光标位复原（标记行尾整段算术）
    expect(m.getExpandedText()).toBe(before.expanded); // 登记原文随快照回来（展开同值）
    expect(m.isPasteMarkerLine(1)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1); // 恢复是程序换稿——onChange 单源通知（装配层对账锚）
    expect(spy).toHaveBeenCalledWith(before.lines.join('\n'));
  });

  it('快照与模型脱钩（深拷贝）：快照后继续编辑 / 清登记不改快照', () => {
    const m = new EditorModel();
    m.insertPaste(bigPaste);
    const snapshot = m.snapshotDraft();
    m.deleteCurrentLine(); // 删标记行（登记注销）
    expect(m.isPasteMarkerLine(0)).toBe(false);
    m.setText('应答');
    m.restoreDraft(snapshot);
    expect(m.getLines()).toEqual(['[paste #1 +21 lines]']);
    expect(m.getExpandedText()).toBe(bigPaste); // 登记表独立于模型现态
  });

  it('恢复清应答期撤销域：应答车窗内敲的半截不应经 undo 回潮；恢复后新编辑步可撤', () => {
    const m = modelWith('原稿');
    const snapshot = m.snapshotDraft();
    m.setText('');
    m.insertText('半截'); // 应答车窗内键入
    m.setText('');
    expect(m.canUndo()).toBe(true); // 应答期撤销链在场
    m.restoreDraft(snapshot);
    expect(m.canUndo()).toBe(false); // 应答期撤销域随恢复清空（半截不回潮）
    m.undo(); // no-op
    expect(m.getText()).toBe('原稿');
    m.insertText('续写');
    m.undo();
    expect(m.getText()).toBe('原稿'); // 恢复后新编辑步照常可撤
  });

  it('恢复退出历史浏览态与预编辑（程序换稿语义优先——与 setText 同律）', () => {
    const m = modelWith('草稿');
    m.seedHistory(['史一']);
    m.addToHistory('史一');
    const snapshot = m.snapshotDraft();
    m.navigateHistory(-1); // 进浏览态
    expect(m.isBrowsingHistory()).toBe(true);
    m.setPreedit('zu');
    m.restoreDraft(snapshot);
    expect(m.isBrowsingHistory()).toBe(false);
    expect(m.pendingPreedit).toBeNull();
    expect(m.getText()).toBe('草稿');
  });

  it('Wave 2 二轮冷读 #4（修前红）：历史浏览态下 beginHistorySearch 不把预览史目推入 undo 栈——Esc 取消后 undo 不退回未采编史目，采编后 undo 一步回浏览前空稿（R55 闸下浏览前底稿恒空）', () => {
    // 路一：空稿 ↑ 浏览 → ctrl+r 开搜 → Esc 取消 → undo 绝不退回未采编的预览史目
    const m = new EditorModel();
    m.seedHistory(['未采编史目', '较早史目']);
    m.navigateHistory(-1);
    expect(m.getText()).toBe('未采编史目');
    m.beginHistorySearch();
    m.cancelHistorySearch();
    expect(m.getText()).toBe('');
    m.undo();
    expect(m.getText()).not.toBe('未采编史目');
    expect(m.getText()).toBe('');

    // 路二：空稿 ↑ 浏览 → ctrl+r 开搜 → 命中并采编 → undo 一步回到浏览前空稿
    const m2 = new EditorModel();
    m2.seedHistory(['未采编史目', '目标史目']);
    m2.navigateHistory(-1);
    m2.beginHistorySearch();
    m2.updateSearchQuery('目标');
    expect(m2.getText()).toBe('目标史目');
    m2.acceptHistorySearch();
    m2.undo();
    expect(m2.getText()).toBe('');

    // 路三：非空草稿直接 ctrl+r 开搜（R55 下非空草稿走回搜路）→ 采编 → undo 一步回真实原稿
    const m3 = modelWith('真实原稿');
    m3.seedHistory(['未采编史目', '目标史目']);
    m3.beginHistorySearch();
    m3.updateSearchQuery('目标');
    expect(m3.getText()).toBe('目标史目');
    m3.acceptHistorySearch();
    m3.undo();
    expect(m3.getText()).toBe('真实原稿');
  });
});

describe('Wave 3a 冷读清偿回归锁（EditorModel：甲 M1 / 甲 M6 / 甲 M8）', () => {
  it('甲 M1：空 bashMode 按 ↑ 不覆写 shell 态（canNavigateHistory 返回 false），召回 !ls 后仍可续翻', () => {
    const m = new EditorModel();
    m.seedHistory(['!ls', '较早普通消息']);
    // 输入 `!` 进入空 bashMode（正文空，但 bashMode === true）
    m.insertText('!');
    expect(m.isBashMode()).toBe(true);
    expect(m.isBodyEmpty()).toBe(true);
    expect(m.canNavigateHistory()).toBe(false); // 修前红：isBodyEmpty() 为 true 误放行翻阅

    // 退出 bashMode 后从真正空稿翻阅召回 `!ls` → 光标在文尾且 lastRecalledText === '!ls'，仍可继续续翻
    m.exitBashMode();
    expect(m.canNavigateHistory()).toBe(true);
    expect(m.navigateHistory(-1)).toBe(true);
    expect(m.isBashMode()).toBe(true);
    expect(m.getEffectiveText()).toBe('!ls');
    expect(m.canNavigateHistory()).toBe(true);
    expect(m.navigateHistory(-1)).toBe(true);
    expect(m.getEffectiveText()).toBe('较早普通消息');
  });

  it('甲 M6：超阈引用块粘贴——`> ` 行尾直接替换免留悬空空引用且登记原文首行含 `> `；`> 前文` 劈行后登记原文首行亦含 `> `', () => {
    const lines22 = Array.from({ length: 22 }, (_, i) => `L${i + 1}`).join('\n');
    const expectedAllQuoted = Array.from({ length: 22 }, (_, i) => `> L${i + 1}`).join('\n');

    // 场景 1：原行恰为 `> ` 且光标在行尾 → 直接替换该行，不留悬空 `> `，首行带 `> `
    const m1 = new EditorModel();
    m1.insertText('> ');
    m1.insertPaste(lines22);
    expect(m1.getText()).toBe('[paste #1 +22 lines]\n\n');
    expect(m1.getExpandedText()).toBe(`${expectedAllQuoted}\n\n`);

    // 场景 2：原行为 `> 前文` 且光标在行尾 → 劈行独占，登记原文首行同样带 `> `
    const m2 = new EditorModel();
    m2.insertText('> 前文');
    m2.insertPaste(lines22);
    expect(m2.getText()).toBe('> 前文\n[paste #1 +22 lines]\n\n');
    expect(m2.getExpandedText()).toBe(`> 前文\n${expectedAllQuoted}\n\n`);
  });

  it('甲 M8：sanitizePastedText 剥除 C1 控制字符（0x80–0x9f）并保留正常文本与 LF/TAB', () => {
    // 0x80 PAD、0x85 NEL、0x9b 单字节 CSI、0x9f APC 均应剥除；0x7f DEL 亦剥除
    const raw = 'a\u0080b\u0085c\u009bd\u009fe\x7ff\tg\nh中';
    expect(sanitizePastedText(raw)).toBe('abcdef\tg\nh中');
  });

  it('【二轮甲 B1 修前红】R64：程序写回/播种的字面 `!` 草稿在非文首续敲或粘贴不倒吸进 bashMode；文首 `(0,0)` 输入/粘贴 `!` 正常进入', () => {
    // 模拟 seedDraft / restoreInterruptedQueue 禁用吸收写回 `!ls\nqueued` 再恢复开关
    const m = new EditorModel();
    m.setBashModeEnabled(false);
    m.setText('!ls\nqueued');
    m.setBashModeEnabled(true);
    expect(m.isBashMode()).toBe(false);
    // 在第二行末尾续敲字符或粘贴，绝不倒吸进 bashMode
    m.insertText(' edited');
    expect(m.isBashMode()).toBe(false);
    expect(m.getText()).toBe('!ls\nqueued edited');
    m.insertPaste(' more');
    expect(m.isBashMode()).toBe(false);
    expect(m.getText()).toBe('!ls\nqueued edited more');

    // 对照：空稿在文首 (0, 0) 键入或粘贴 `!ls` 仍正常吸收进 bashMode
    const m2 = new EditorModel();
    m2.insertText('!ls');
    expect(m2.isBashMode()).toBe(true);
    expect(m2.getText()).toBe('ls');
    const m3 = new EditorModel();
    m3.insertPaste('!pwd');
    expect(m3.isBashMode()).toBe(true);
    expect(m3.getText()).toBe('pwd');
  });
});
