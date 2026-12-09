/**
 * 补全三合一单测：token 判据（引号感知提取）+ 三源路由（@ 优先 → 命令名 →
 * 参数段；源空 null；union 快路 / 异步源微task 交付；priorArgs 深位判据）
 * + 弹层（键面 / 整 token 代换 / 引号形防尾空格击穿 / escape 关后重开 /
 * 候选窗口滚动 / 陈旧窗守卫——R6 批 10j）。
 */
import { describe, expect, it } from 'vitest';
import { CellGrid } from '../../engine/index.js';
import { EditorModel } from '../editor/editor-model.js';
import { tokenAtCursor } from './token.js';
import { CombinedAutocompleteProvider } from './autocomplete.js';
import type { AutocompleteItem, AutocompleteOutcome, AutocompleteResult } from './provider.js';
import { AutocompletePopup } from './popup.js';

/** Promise 形判别（union 收窄用类型守卫） */
function isPromiseOutcome(value: AutocompleteOutcome): value is Promise<AutocompleteResult | null> {
  return typeof (value as Promise<AutocompleteResult | null> | null)?.then === 'function';
}

/**
 * union 快路展开：同步源同步交付（测试 rig 全同步源——Promise 形即测试自身
 * 写错，fail-loud）。异步源形用 await 直取（本文件仅一处）。
 */
function syncOf(outcome: AutocompleteOutcome): AutocompleteResult | null {
  if (isPromiseOutcome(outcome)) throw new Error('同步源 rig 不应返 Promise');
  return outcome;
}

/** 键事件便捷构造 */
function key(
  k: string,
  mods: { ctrl?: boolean } = {},
): {
  kind: 'key';
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  phase: 'press' | 'release';
} {
  return {
    kind: 'key',
    key: k,
    ctrl: mods.ctrl ?? false,
    alt: false,
    shift: false,
    meta: false,
    phase: 'press',
  };
}

/** 候选便捷构造 */
function item(label: string, replacement: string = label, detail?: string): AutocompleteItem {
  return detail === undefined ? { label, replacement } : { label, replacement, detail };
}

/** 读回一行（未写格按空格、trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) {
    const cell = grid.getCell(row, col);
    out += cell ? cell.grapheme : ' ';
  }
  return out.trimEnd();
}

/* ---------------- token 判据（引号感知） ---------------- */

describe('tokenAtCursor 引号感知提取', () => {
  it('基本提取：光标前至最近空白', () => {
    expect(tokenAtCursor('hello wor', 9)).toEqual({ start: 6, end: 9, text: 'wor' });
  });

  it('行中段提取（前有内容）', () => {
    expect(tokenAtCursor('a /mo', 5)).toEqual({ start: 2, end: 5, text: '/mo' });
  });

  it('引号内空白不断 token（防击穿核心）', () => {
    expect(tokenAtCursor('see @"my fi', 11)).toEqual({ start: 4, end: 11, text: '@"my fi' });
  });

  it('光标紧邻空白 / 行首 → null', () => {
    expect(tokenAtCursor('hello ', 6)).toBeNull();
    expect(tokenAtCursor('hello', 0)).toBeNull();
  });

  it('闭合引号整段属 token（引号字符含在区间内）', () => {
    expect(tokenAtCursor('@"a b"', 6)).toEqual({ start: 0, end: 6, text: '@"a b"' });
  });
});

/* ---------------- 三源路由 ---------------- */

describe('CombinedAutocompleteProvider 三源路由', () => {
  it('行首 / 前缀 token → 命令名源（query 去斜杠）', () => {
    const queries: string[] = [];
    const provider = new CombinedAutocompleteProvider({
      commands: (q) => {
        queries.push(q);
        return [item('/model')];
      },
    });
    const result = syncOf(provider.getCompletions({ lines: ['/mo'], cursorLine: 0, cursorCol: 3 }));
    expect(queries).toEqual(['mo']);
    expect(result?.items[0]?.replacement).toBe('/model');
    expect(result?.replaceStart).toBe(0);
    expect(result?.replaceEnd).toBe(3);
    expect(result?.query).toBe('mo'); // 修前红（批 C 件 a）：result 无 query 位——弹层命中 bold 无供数
  });

  it('命令名已终结后的 token → 参数源（带命令名）', () => {
    const calls: Array<[string, string]> = [];
    const provider = new CombinedAutocompleteProvider({
      commandArguments: (cmd, q) => {
        calls.push([cmd, q]);
        return [item('sonnet')];
      },
    });
    const result = syncOf(provider.getCompletions({ lines: ['/model sn'], cursorLine: 0, cursorCol: 9 }));
    expect(calls).toEqual([['model', 'sn']]);
    expect(result?.replaceStart).toBe(7);
    expect(result?.replaceEnd).toBe(9);
    expect(result?.query).toBe('sn'); // 参数路由 query = token 原文（批 C 件 a）
  });

  it('priorArgs 第三参：命令名与光标 token 之间的已定参数序（深位判据）', () => {
    const calls: Array<[string, string, readonly string[]]> = [];
    const provider = new CombinedAutocompleteProvider({
      commandArguments: (cmd, q, prior) => {
        calls.push([cmd, q, prior]);
        return [item('x')];
      },
    });
    const result = syncOf(provider.getCompletions({ lines: ['/model sonnet la'], cursorLine: 0, cursorCol: 16 }));
    expect(calls).toEqual([['model', 'la', ['sonnet']]]); // 光标 token 'la' 前已定 'sonnet'
    expect(result?.replaceStart).toBe(14);
    // 首参位（无前参）——空序非 undefined
    syncOf(provider.getCompletions({ lines: ['/approval pre'], cursorLine: 0, cursorCol: 13 }));
    expect(calls[1]).toEqual(['approval', 'pre', []]);
  });

  it('异步源（Promise 形）→ 微task 交付同形结果（union 协议）', async () => {
    const provider = new CombinedAutocompleteProvider({
      commands: (q) => Promise.resolve([item(`/x-${q}`)]),
    });
    const outcome = provider.getCompletions({ lines: ['/q'], cursorLine: 0, cursorCol: 2 });
    expect(outcome).toBeInstanceOf(Promise); // 异步源不经快路
    const result = await outcome;
    expect(result?.items[0]?.replacement).toBe('/x-q');
    expect(result?.replaceStart).toBe(0);
    expect(result?.query).toBe('q'); // 异步腿 collect 同收口（批 C 件 a——then 收口同形）
    // 异步空条目 → 空态透传同形（修前红：异步腿与同步腿同归一 null——
    // 「无匹配」生产链两腿皆不可达）
    const empty = new CombinedAutocompleteProvider({ commands: () => Promise.resolve([]) });
    const emptyResult = await empty.getCompletions({ lines: ['/z'], cursorLine: 0, cursorCol: 2 });
    expect(emptyResult).not.toBeNull(); // 有词位无匹配——弹空态行非隐层
    expect(emptyResult?.items).toEqual([]);
  });

  it('@ 前缀 token → mention 源（query 去 @）', () => {
    const queries: string[] = [];
    const provider = new CombinedAutocompleteProvider({
      mentions: (q) => {
        queries.push(q);
        return [item('docs/', '@/docs/')];
      },
    });
    const result = syncOf(provider.getCompletions({ lines: ['see @par'], cursorLine: 0, cursorCol: 8 }));
    expect(queries).toEqual(['par']);
    expect(result?.items[0]?.replacement).toBe('@/docs/');
    expect(result?.query).toBe('par'); // mention 路由 query 去 @（批 C 件 a）
  });

  it('@ 优先于参数段（命令参数内也可 mention）', () => {
    const provider = new CombinedAutocompleteProvider({
      commandArguments: () => [item('wrong')],
      mentions: () => [item('right', '@right')],
    });
    const result = syncOf(provider.getCompletions({ lines: ['/read @par'], cursorLine: 0, cursorCol: 10 }));
    expect(result?.items[0]?.replacement).toBe('@right');
  });

  it('行首非命令 token → null；非首行 / → null（命令判据限首行）', () => {
    const provider = new CombinedAutocompleteProvider({
      commands: () => [item('/x')],
      commandArguments: () => [item('y')],
    });
    expect(syncOf(provider.getCompletions({ lines: ['hello wo'], cursorLine: 0, cursorCol: 8 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['line0', '/mo'], cursorLine: 1, cursorCol: 3 }))).toBeNull();
  });

  it('行首空白起手的 `/` token → 命令名源与参数源皆 null（Wave 1a 冷读闸清偿——codex command_under_cursor 要求首行以 `/` 起头；修前红：前导空白后首 token 被判命令段、` /vi` 出弹层）', () => {
    const queries: string[] = [];
    const argCalls: string[] = [];
    const provider = new CombinedAutocompleteProvider({
      commands: (q) => {
        queries.push(q);
        return [item('/vim')];
      },
      commandArguments: (cmd) => {
        argCalls.push(cmd);
        return [item('y')];
      },
    });
    // 命令名段：` /vi`（前导空格 + 斜杠 token）——首 token 不起于列 0 → null
    expect(syncOf(provider.getCompletions({ lines: [' /vi'], cursorLine: 0, cursorCol: 4 }))).toBeNull();
    // 参数段：` /vim sn`——首 token（/vim）不起于列 0 → null
    expect(syncOf(provider.getCompletions({ lines: [' /vim sn'], cursorLine: 0, cursorCol: 9 }))).toBeNull();
    expect(queries).toEqual([]); // 命令名源零触达（修前红锚：query 'vi' 到达源）
    expect(argCalls).toEqual([]);
    // 对照：顶格 `/vi` 照常路由命令名源（既有律不动）
    const hit = syncOf(provider.getCompletions({ lines: ['/vi'], cursorLine: 0, cursorCol: 3 }));
    expect(queries).toEqual(['vi']);
    expect(hit?.items[0]?.replacement).toBe('/vim');
  });

  it('无 token / 源缺席 → null（词位无补全语义——弹层不显）', () => {
    const provider = new CombinedAutocompleteProvider({});
    expect(syncOf(provider.getCompletions({ lines: [''], cursorLine: 0, cursorCol: 0 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['/mo'], cursorLine: 0, cursorCol: 3 }))).toBeNull(); // 无命令源
  });

  it('源在场空条目 → 空态透传形 { items: [] }（修前红：collect 归一 null——「无匹配」生产链不可达）', () => {
    const empty = new CombinedAutocompleteProvider({ commands: () => [] });
    const result = syncOf(empty.getCompletions({ lines: ['/zzz'], cursorLine: 0, cursorCol: 4 }));
    expect(result).not.toBeNull(); // 源在场而零匹配 = 有词位无匹配——弹空态行
    expect(result?.items).toEqual([]);
    expect(result?.replaceStart).toBe(0);
    expect(result?.replaceEnd).toBe(4);
  });

  it('空 query（刚输入触发前缀）→ 源收全量（前缀空串）', () => {
    const queries: string[] = [];
    const provider = new CombinedAutocompleteProvider({
      commands: (q) => {
        queries.push(q);
        return [item('/help'), item('/model')];
      },
    });
    const result = syncOf(provider.getCompletions({ lines: ['/'], cursorLine: 0, cursorCol: 1 }));
    expect(queries).toEqual(['']);
    expect(result?.items.length).toBe(2);
  });

  it('路由位收口注入（R38——修前红：result 无 route 位，弹层键面分职无从判别）：三路由各自命名言 + 异步腿同收口', async () => {
    const provider = new CombinedAutocompleteProvider({
      commands: () => [item('/model')],
      commandArguments: () => [item('sn')],
      mentions: () => [item('docs/', '@/docs/')],
    });
    expect(syncOf(provider.getCompletions({ lines: ['/mo'], cursorLine: 0, cursorCol: 3 }))?.route).toBe('command');
    expect(syncOf(provider.getCompletions({ lines: ['/model sn'], cursorLine: 0, cursorCol: 9 }))?.route).toBe(
      'argument',
    );
    expect(syncOf(provider.getCompletions({ lines: ['/model @do'], cursorLine: 0, cursorCol: 10 }))?.route).toBe(
      'mention', // @ 优先于参数段——路由位同判
    );
    const asyncMention = new CombinedAutocompleteProvider({ mentions: () => Promise.resolve([item('x')]) });
    const outcome = asyncMention.getCompletions({ lines: ['see @'], cursorLine: 0, cursorCol: 5 });
    expect(isPromiseOutcome(outcome)).toBe(true);
    expect(((await outcome) as AutocompleteResult | null)?.route).toBe('mention');
  });

  it('发查行号收口注入（2026-12-09 落码冷读乙路 F1——弹层锚行单源）：三路由 + 异步腿 + 等待态占位的 line = 发查 token 所在行（修前红：result 无行位——弹层锚只能取光标现行）', async () => {
    const provider = new CombinedAutocompleteProvider({
      commands: () => [item('/model')],
      commandArguments: () => [item('sn')],
      mentions: () => [item('docs/', '@/docs/')],
    });
    // 多行稿：mention 可在任意行——line 即发查 token 所在行（光标在行 1 发查）
    expect(syncOf(provider.getCompletions({ lines: ['第一行', '@do'], cursorLine: 1, cursorCol: 3 }))?.line).toBe(1);
    // 等待态占位同携行位（R51——在途期先落层的占位与真结果同锚）
    expect(provider.describePending({ lines: ['第一行', '@'], cursorLine: 1, cursorCol: 1 })?.line).toBe(1);
    // 命令名段 / 参数段限首逻辑行——line 恒 0
    expect(syncOf(provider.getCompletions({ lines: ['/mo'], cursorLine: 0, cursorCol: 3 }))?.line).toBe(0);
    expect(syncOf(provider.getCompletions({ lines: ['/model sn'], cursorLine: 0, cursorCol: 9 }))?.line).toBe(0);
    // 异步腿同收口（`@` 文件提及源恒异步——F1 触发形正是异步腿）
    const asyncMention = new CombinedAutocompleteProvider({ mentions: () => Promise.resolve([item('x')]) });
    const awaited = await asyncMention.getCompletions({ lines: ['第一行', '@x'], cursorLine: 1, cursorCol: 2 });
    expect(awaited?.line).toBe(1);
  });
});

/* ---------------- 弹层 ---------------- */

describe('AutocompletePopup', () => {
  /** 装配：真模型 + 三源 provider + 弹层（R6 形：弹层只收结果，refresh 闭包模拟 backend 调度器同步快路交付） */
  function rig(lines: string[], cursorLine = 0, cursorCol?: number) {
    const model = new EditorModel();
    model.setText(lines.join('\n'));
    if (cursorLine > 0 || cursorCol !== undefined) {
      // setText 光标归尾——需移动光标的用例手动移
    }
    void cursorLine;
    void cursorCol;
    // 候选台账（显式元组类型——noUncheckedIndexedAccess 下解构不 undefined 化）
    const commands: Array<[string, string]> = [
      ['/help', '查看帮助'],
      ['/model', '切换模型'],
      ['/memory', '记忆'],
    ];
    const mentions: Array<[string, string]> = [
      ['docs/', '@/docs/'],
      ['src/', '@/src/'],
    ];
    const provider = new CombinedAutocompleteProvider({
      commands: (q) =>
        commands.filter(([name]) => name.startsWith(`/${q}`)).map(([name, detail]) => item(name, name, detail)),
      mentions: (q) =>
        mentions.filter(([label]) => label.startsWith(q)).map(([label, replacement]) => item(label, replacement)),
    });
    const popup = new AutocompletePopup(model);
    /** 模拟 backend 调度器：fire 时自取模型现态 → 同步快路交付（union 收口） */
    const refresh = (): void => {
      const cursor = model.getCursor();
      popup.applyResult(
        syncOf(provider.getCompletions({ lines: model.getLines(), cursorLine: cursor.line, cursorCol: cursor.col })),
      );
    };
    return { model, popup, refresh };
  }

  it('结果落位可见、无补全语义词位不显（普通文本路由 null——弹层不显）', () => {
    const { model, popup, refresh } = rig(['/mo']);
    refresh();
    expect(popup.visible).toBe(true);
    // 2026-10-04 空态反馈批翻档：修前本相位用 '/zz'（源空→null 断不显）——
    // 空条目改透传后 '/zz' 是「有词位无匹配」弹空态行（见下件），不显相位
    // 改用非命令词位锁 null 语义
    model.setText('普通文本');
    refresh();
    expect(popup.visible).toBe(false);
  });

  // —— 空态反馈生产链打通（2026-10-04 空态反馈批——修前红族）：collect 空条目
  // 归一 null 使 f9995d9 的 popup measure/render 空态分支在生产链结构性不可达
  // （直喂 applyResult 测试是夹具假锁——本族经 provider→applyResult→render 真
  // 链锁用户面行为：打错前缀弹「无匹配」行，空态在场 enter 穿透提交） ——

  it('空匹配生产链：provider 空条目 → 弹层在场「无匹配」行（修前红：collect 空→null——静默无反馈）', () => {
    const { popup, refresh } = rig(['/zz']); // 命令源 filter 后零候选（打错前缀）
    refresh();
    expect(popup.visible).toBe(true); // 修前红位：collect 空条目归 null → applyResult(null) 弹层不在场
    expect(popup.measure(80)).toBe(1); // 空态行占 1 高（预算链放行——measure 空条目锁的生产消费面）
    const grid = new CellGrid(10, 1);
    popup.render(grid, { row: 0, col: 0, width: 10, height: 1 });
    expect(readRow(grid, 0, 10)).toContain('无匹配'); // 空态行上屏（修前静默无反馈）
  });

  it('空态在场键面：enter/tab/↑/↓ 穿透（修前红：applySelection/moveActive 空转吞键）、escape 消费关层', () => {
    const { popup, refresh } = rig(['/zz']);
    refresh();
    expect(popup.visible).toBe(true); // 空态在场
    let dismissed = 0;
    popup.onDismiss = () => {
      dismissed += 1;
    };
    expect(popup.handleEvent(key('enter'))).toBe(false); // 修前红位：enter 被 applySelection 空转吞（true）——提交须二次回车
    expect(popup.handleEvent(key('tab'))).toBe(false); // 空态无可选可应用——tab 回编辑器键面
    expect(popup.handleEvent(key('up'))).toBe(false); // 空态无候选可导航——箭头归编辑器（历史回溯/光标移动）
    expect(popup.handleEvent(key('down'))).toBe(false);
    expect(popup.visible).toBe(true); // 穿透键不关层（弹层随下次落位重算）
    expect(popup.handleEvent(key('escape'))).toBe(true); // escape 显式收层（空态行也是信息层）
    expect(popup.visible).toBe(false);
    expect(dismissed).toBe(1); // 关层联动通知（backend 撤防抖窗）
  });

  it('↑/↓ 循环换高亮 + enter 应用整 token 代换（光标落代换尾）', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh();
    popup.handleEvent(key('down')); // 0 → 1（/m 前缀两条：/model、/memory）
    popup.handleEvent(key('enter'));
    expect(model.getText()).toBe('/memory');
    expect(model.getCursor()).toEqual({ line: 0, col: 7 });
    expect(popup.visible).toBe(false); // 应用即隐
  });

  it('tab 同 enter 应用', () => {
    const { model, popup, refresh } = rig(['/h']);
    refresh();
    expect(popup.handleEvent(key('tab'))).toBe(true);
    expect(model.getText()).toBe('/help');
  });

  it('↑ wrap 回到末项（循环）', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh();
    popup.handleEvent(key('up')); // 0 → 2（/memory——循环）
    popup.handleEvent(key('enter'));
    expect(model.getText()).toBe('/memory');
  });

  it('escape 关本轮、后续输入重发新查重开', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh();
    expect(popup.handleEvent(key('escape'))).toBe(true);
    expect(popup.visible).toBe(false);
    model.insertText('o'); // '/mo'
    refresh();
    expect(popup.visible).toBe(true);
  });

  it('编辑键穿透（backspace / 字符键不消费——归输入件继续编辑）', () => {
    const { popup, refresh } = rig(['/mo']);
    refresh();
    expect(popup.handleEvent(key('backspace'))).toBe(false);
    expect(popup.handleEvent({ kind: 'text', text: 'd' })).toBe(false);
    expect(popup.handleEvent(key('left', { ctrl: true }))).toBe(false);
    expect(popup.visible).toBe(true); // 未关——随下次落位重算
  });

  it('release 相不消费、不可见时不挡键', () => {
    const { popup } = rig(['/mo']);
    expect(popup.handleEvent(key('enter', { phase: 'release' } as never))).toBe(false);
    expect(popup.handleEvent(key('enter'))).toBe(false); // 不可见（未落位）
  });

  // —— 全量输入穿透律（2026-09-13 真模型五轮实测定罪：完整输入 /plugins 后
  // 弹层照开，enter 被「应用」吞键而无净代换——提交被吞须二次 enter，命令
  // 粘连进模型）——恰在全量输入时 enter 穿透提交、tab 专职填充恒应用 ——

  it('高亮项已全量输入：enter 穿透不消费（提交归编辑器——修前吞键实证红）', () => {
    const { model, popup, refresh } = rig(['/help']);
    refresh();
    expect(popup.visible).toBe(true); // 全量输入弹层照开（唯一候选 = 自身）
    expect(popup.handleEvent(key('enter'))).toBe(false); // 穿透——修前 applySelection 无净代换仍返 true
    expect(model.getText()).toBe('/help'); // 无代换发生
  });

  it('高亮项已全量输入：tab 仍消费应用（键面分离——tab 无提交歧义）', () => {
    const { model, popup, refresh } = rig(['/help']);
    refresh();
    expect(popup.handleEvent(key('tab'))).toBe(true);
    expect(model.getText()).toBe('/help'); // 幂等代换——文本不变但键被消费
  });

  it('半输入前缀形：R38 翻档——命令路 enter 应用高亮首项后即派发（onEnterDispatch 恰一次；修前红锚：只应用不派发、须二次回车——补全流「照常应用」旧锁自此翻档）', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh();
    const dispatched: string[] = [];
    popup.onEnterDispatch = () => dispatched.push(model.getText());
    expect(popup.handleEvent(key('enter'))).toBe(true);
    expect(model.getText()).toBe('/model'); // 前缀两候选（/model、/memory）——应用高亮首项
    expect(dispatched).toEqual(['/model']); // 补全并执行——同拍派发（代换先于派发）
  });

  // —— 全量输入穿透律·尾空格铸造形（2026-10-02 e2e Enter 间歇丢失定罪修复）：
  // 活体/静态参数位（/resume|/export 会话 id、/rewind 检查点、/plugins、/goal、
  // 静态子动词枚举）铸造 replacement 惯携尾空格——应用后直进下一 token 位。
  // typed token 与 replacement 精确比对被这一个尾空格击穿 → enter 被「无净代换
  // 的应用」吞掉（代换仅追加不可见尾空格，视觉零变化），命令永不提交 ——
  it('高亮项已全量输入且 replacement 带尾空格：enter 穿透不消费（修前吞键实证红——尾空格差一击穿全量判定）', () => {
    const model = new EditorModel();
    model.setText('/resume e2ehist');
    const popup = new AutocompletePopup(model);
    // live-completions 位判三铸造形：label 短形、replacement 全 id 尾空格
    popup.applyResult({
      items: [item('e2ehist', 'e2ehist ', '测试会话')],
      query: '',
      replaceStart: 8,
      replaceEnd: 15,
      route: 'argument',
    });
    expect(popup.visible).toBe(true);
    expect(popup.handleEvent(key('enter'))).toBe(false); // 穿透——修前 'e2ehist' !== 'e2ehist ' 判非全量 → applySelection 吞键
    expect(model.getText()).toBe('/resume e2ehist'); // 无代换发生（修前追加不可见尾空格）
  });

  it('高亮项已全量输入且 replacement 带尾空格：tab 仍消费应用（补尾空格进续打位——键面分离不破）', () => {
    const model = new EditorModel();
    model.setText('/resume e2ehist');
    const popup = new AutocompletePopup(model);
    popup.applyResult({
      items: [item('e2ehist', 'e2ehist ', '测试会话')],
      query: '',
      replaceStart: 8,
      replaceEnd: 15,
      route: 'argument',
    });
    expect(popup.handleEvent(key('tab'))).toBe(true);
    expect(model.getText()).toBe('/resume e2ehist '); // 尾空格补齐（应用后直进下一 token 位）
  });

  // —— 陈旧窗守卫（R6 批 10j）：20ms 防抖窗内弹层可持上轮 result——输入已
  // 变更、新查未发，enter/tab 按陈旧区间代换会劈坏文本（'/help l' 形）。守卫
  // 对拍 token 现区间，失配即收层穿透（enter 走提交语义、tab 回编辑器） ——

  it('陈旧窗：防抖窗内输入变更后 enter 穿透不代换（守卫收层——R6 修前劈坏实证位）', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh(); // result 区间 [0,2)（'/m' 轮）
    model.insertText('o'); // '/mo'——模拟防抖窗内连打（新查未发，弹层仍持上轮 result）
    expect(popup.handleEvent(key('enter'))).toBe(false); // 守卫：token 现区间 [0,3) ≠ [0,2)——收层穿透
    expect(popup.visible).toBe(false);
    expect(model.getText()).toBe('/mo'); // 无代换发生（修前按 [0,2) 代换 = '/memoryo' 劈坏形）
  });

  it('陈旧窗：tab 同守卫穿透；新查落位后照常应用（守卫不误伤新鲜轮）', () => {
    const { model, popup, refresh } = rig(['/m']);
    refresh();
    model.insertText('o'); // '/mo'
    expect(popup.handleEvent(key('tab'))).toBe(false); // 陈旧——同守卫收层穿透
    refresh(); // 防抖窗到——新查落位（result 区间 [0,3)）
    expect(popup.visible).toBe(true);
    popup.handleEvent(key('enter'));
    expect(model.getText()).toBe('/model'); // 新鲜轮照常代换
  });

  it('陈旧窗：光标退到空白段（无 token）也判陈旧收层', () => {
    const { model, popup, refresh } = rig(['/mo']);
    refresh();
    model.insertText(' '); // '/mo '——光标紧邻空白无 token
    expect(popup.handleEvent(key('enter'))).toBe(false); // 收层穿透（提交 '/mo '）
    expect(popup.visible).toBe(false);
  });

  it('全量输入穿透：@ 文件段源同律（label 与 replacement 异形时不穿透）——R38 提及路应用尾补分隔符', () => {
    // mentions 源 label 'docs/' replacement '@/docs/'——输入 '@' 后 token '@'
    // 与候选 replacement '@/docs/' 异形 → enter 仍应用（异形不穿透）；R38：提及路
    // 行尾形尾补一个空格（光标落空格后——下一键入是新 token）
    const { model, popup, refresh } = rig(['see @']);
    refresh();
    expect(popup.handleEvent(key('enter'))).toBe(true);
    expect(model.getText()).toBe('see @/docs/ ');
  });

  it('引号形 replacement：代换后行内引号形 + 后续空格不再触发（防尾空格击穿）', () => {
    const { model, popup, refresh } = rig(['see @doc']);
    refresh();
    popup.handleEvent(key('enter')); // 选中 docs/ → replacement '@/docs/'（R38：行尾尾补空格）
    expect(model.getText()).toBe('see @/docs/ ');
    // 引号形演示：label 含空格的源给引号形 replacement（分隔符补在闭引号后——token 整体仍是引号形）
    const model2 = new EditorModel();
    const provider2 = new CombinedAutocompleteProvider({
      mentions: () => [item('my file.txt', '@"my file.txt"')],
    });
    const popup2 = new AutocompletePopup(model2);
    const refresh2 = (): void => {
      const cursor = model2.getCursor();
      popup2.applyResult(
        syncOf(provider2.getCompletions({ lines: model2.getLines(), cursorLine: cursor.line, cursorCol: cursor.col })),
      );
    };
    model2.setText('see @"my fi');
    refresh2();
    expect(popup2.visible).toBe(true); // 引号内空格未断 token——补全仍触发
    popup2.handleEvent(key('enter'));
    expect(model2.getText()).toBe('see @"my file.txt" '); // 引号形防尾空格击穿（R38 尾补分隔符在闭引号后）
  });

  it('渲染：候选行 + 选中行 `› ` 沟槽填充形（16 档 inverse 回退）+ desc 列对齐 dim + 铺底遮蔽（R29/spec-34 翻档）', () => {
    const { popup, refresh } = rig(['/']);
    refresh();
    const grid = new CellGrid(22, 5);
    grid.writeText(0, 0, '______________________'); // 下层文字
    popup.render(grid, { row: 0, col: 0, width: 22, height: 3 });
    // R46 翻档：70% 帽改为压起列（maxAutoDescCol = ⌊22×0.7⌋ = 15），descCol = min(11, 15) = 11，
    // 描述可用宽 = 22 − 11 = 11，'查看帮助'（宽 8 ≤ 11）完整呈现不越界
    expect(readRow(grid, 0, 22)).toBe('› /help    查看帮助'); // 选中行 › 沟槽
    // 选中行（item 0）：缺省 16 档主题 → inverse + bold 整行回退（selectionBg 缺席）、
    // 无 fg/bg；desc 段走次级段样式（inverse 不 bold）
    expect(grid.getCell(0, 0)?.grapheme).toBe('›');
    expect(grid.getCell(0, 2)?.style?.inverse).toBe(true);
    expect(grid.getCell(0, 2)?.style?.bold).toBe(true);
    expect(grid.getCell(0, 2)?.style?.fg).toBeUndefined();
    expect(grid.getCell(0, 2)?.style?.bg).toBeUndefined();
    expect(grid.getCell(0, 21)?.style?.inverse).toBe(true); // 整行到右缘
    expect(grid.getCell(0, 11)?.style?.inverse).toBe(true); // desc 段同底
    expect(grid.getCell(0, 11)?.style?.bold).toBeUndefined(); // 次级段不 bold
    expect(grid.getCell(0, 11)?.style?.dim).toBeUndefined(); // 去 dim
    expect(readRow(grid, 1, 22)).toBe('  /model   切换模型');
    expect(grid.getCell(1, 2)?.style?.fg).toBeUndefined(); // 未选中行默认前景
    expect(grid.getCell(1, 11)?.style?.dim).toBe(true); // desc 段 dim（列对齐制 col 11——修前右对齐 col 14 起）
    expect(grid.getCell(0, 9)?.grapheme).toBe(' '); // 铺底空格遮蔽（非内容格已写空格非 null）
  });

  it('候选窗口 8 行帽 + 高亮跟随滚动（R-6 翻档——帽 10→8 弹层族一致律）', () => {
    const model = new EditorModel();
    const many = Array.from({ length: 12 }, (_, i) => item(`opt${i}`));
    const provider = new CombinedAutocompleteProvider({ commands: () => many });
    const popup = new AutocompletePopup(model);
    model.setText('/');
    const refresh = (): void => {
      const cursor = model.getCursor();
      popup.applyResult(
        syncOf(provider.getCompletions({ lines: model.getLines(), cursorLine: cursor.line, cursorCol: cursor.col })),
      );
    };
    refresh();
    expect(popup.measure(20)).toBe(8); // 12 条夹 8（修前红位：帽 10 → measure 10）
    for (let i = 0; i < 11; i++) popup.handleEvent(key('down')); // activeIndex 0 → 11
    const grid = new CellGrid(20, 8);
    popup.render(grid, { row: 0, col: 0, width: 20, height: 8 });
    expect(readRow(grid, 0, 20)).toBe('  opt4'); // 窗口滚到 [4,12)（修前 [2,12)——帽 8 下 activeIndex 11 沉窗末）
    expect(readRow(grid, 7, 20)).toBe('› opt11'); // 高亮行入窗末（R29/spec-34：选中行 › 沟槽）
    expect(grid.getCell(7, 2)?.style?.bold).toBe(true); // 选中行（16 档 inverse 回退 + bold）
    expect(grid.getCell(7, 2)?.style?.inverse).toBe(true);
  });
});

describe('R49 `$` 技能提及路由与五分支仲裁 + R51 参数位空集关层', () => {
  it('R51 参数位空集返回 null 关层（修前红：参数源空数组返回 { items: [] } 弹「无匹配」）', () => {
    const provider = new CombinedAutocompleteProvider({
      commands: () => [],
      commandArguments: () => [],
      mentions: () => [],
    });
    // 参数位空集 → null（不显空态层）
    expect(syncOf(provider.getCompletions({ lines: ['/rename x'], cursorLine: 0, cursorCol: 9 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['/plugins zz'], cursorLine: 0, cursorCol: 11 }))).toBeNull();
    // 对照：命令名位与 @ 位源在场空集仍透传 { items: [] }
    expect(syncOf(provider.getCompletions({ lines: ['/zzz'], cursorLine: 0, cursorCol: 4 }))?.items).toEqual([]);
    expect(syncOf(provider.getCompletions({ lines: ['@zzz'], cursorLine: 0, cursorCol: 4 }))?.items).toEqual([]);
  });

  it('R49 `$` 路由技能源 + 环境变量/数字/特殊参数/歧义/冒号限定五分支仲裁（修前红：无 `$` 路由恒返 null）', () => {
    const skillQueries: string[] = [];
    const provider = new CombinedAutocompleteProvider({
      skills: (q) => {
        skillQueries.push(q);
        if (q === '1a') return [item('1a-skill', '$1a-skill')];
        if (q === '1b') return [];
        return [item('review', '$review'), item('home', '$home'), item('plug:sk', '$plug:sk')];
      },
      mentions: (q) => [item(`m:${q}`, `@${q}`)],
    });
    // 空查询 $ 与普通技能名可补
    const empty = syncOf(provider.getCompletions({ lines: ['$'], cursorLine: 0, cursorCol: 1 }));
    expect(empty?.route).toBe('skill');
    expect(empty?.source).toBe('skill');
    // 全大写常见 env 名不弹，小写 $home 弹
    expect(syncOf(provider.getCompletions({ lines: ['$HOME'], cursorLine: 0, cursorCol: 5 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['$PATH'], cursorLine: 0, cursorCol: 5 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['$home'], cursorLine: 0, cursorCol: 5 }))?.route).toBe('skill');
    // 全数字 / $- / $_ 不弹
    expect(syncOf(provider.getCompletions({ lines: ['$1'], cursorLine: 0, cursorCol: 2 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['$-'], cursorLine: 0, cursorCol: 2 }))).toBeNull();
    expect(syncOf(provider.getCompletions({ lines: ['$_'], cursorLine: 0, cursorCol: 2 }))).toBeNull();
    // 行内数学闭合 $ 不弹（与 R07 防互吃）
    expect(syncOf(provider.getCompletions({ lines: ['$x$'], cursorLine: 0, cursorCol: 3 }))).toBeNull();
    // 歧义形 $1a 有候选才弹、$1b 无候选返 null
    expect(syncOf(provider.getCompletions({ lines: ['$1a'], cursorLine: 0, cursorCol: 3 }))?.items[0]?.label).toBe(
      '1a-skill',
    );
    expect(syncOf(provider.getCompletions({ lines: ['$1b'], cursorLine: 0, cursorCol: 3 }))).toBeNull();
    // plugin:skill 冒号限定可补
    expect(syncOf(provider.getCompletions({ lines: ['$plug:sk'], cursorLine: 0, cursorCol: 8 }))?.route).toBe('skill');
    // @$a 与 $@a 邻接取起点更靠右者
    const atDollar = syncOf(provider.getCompletions({ lines: ['see @$a'], cursorLine: 0, cursorCol: 7 }));
    expect(atDollar?.route).toBe('skill');
    expect(atDollar?.replaceStart).toBe(5);
    expect(atDollar?.query).toBe('a');
    const dollarAt = syncOf(provider.getCompletions({ lines: ['see $@a'], cursorLine: 0, cursorCol: 7 }));
    expect(dollarAt?.route).toBe('mention');
    expect(dollarAt?.replaceStart).toBe(5);
    expect(dollarAt?.query).toBe('a');
  });
});
