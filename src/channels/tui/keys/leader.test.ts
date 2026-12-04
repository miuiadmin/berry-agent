/**
 * leader 前缀键纯态机测试（2026-10-05 ZCode TUI 对标批 B4——07 §4.1 B4 定形注；
 * 2026-12-03 Wave 8 R09 ① 翻档为通用和弦匹配器）。
 *
 * 覆盖：arm 入态（门聚合）/ 六分支字母命中（text 主路 + ime 提交 + key 防御位
 * 三路同语义）/ leader 持久待续与普通和弦窗内窗外惰性判 / 非匹配解除透传（吞零键）/ 带修饰不认 / 大小写
 * 不敏感 / leader 与普通和弦两窗 / release·mouse·ime 预编辑透明 / escape 取消 vs
 * 忙态让路 / 合并游程余字素不丢（jump 待靶态同律）/ 前缀可配（和弦表随 leader 重
 * 铸）。和弦表取自注册表真源（`Keymap.chords`）——本件零字母表。
 * 上游 ZCode 此面零测试——本面为自建锁（机制语义照搬、测试面自持）。
 */
import { describe, expect, it } from 'vitest';
import type { InputEvent } from '../../engine/index.js';
import { Keymap, type ChordTable } from './registry.js';
import {
  CHORD_WINDOW_MS,
  PERSISTENT_WINDOW_MS,
  REPRESS_CONFIRM_MS,
  chordWindowMs,
  leaderBranchOfAction,
  leaderIntentToChordOutcome,
  resolveLeaderIntent,
  type LeaderGates,
  type LeaderState,
} from './leader.js';

/** 键事件构造（phase 缺省 press——release 位显式传） */
const k = (
  key: string,
  mods: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }> = {},
  phase: 'press' | 'repeat' | 'release' = 'press',
): InputEvent => ({
  kind: 'key',
  key,
  ctrl: mods.ctrl === true,
  alt: mods.alt === true,
  shift: mods.shift === true,
  meta: mods.meta === true,
  phase,
});

/** 文本事件构造（裸字母走 text 事件——`?` 教学键同 transport） */
const t = (text: string): InputEvent => ({ kind: 'text', text });

/** ime 事件构造（committed 缺省 true——提交形；预编辑显式传 false） */
const ime = (text: string, committed = true): InputEvent => ({ kind: 'ime', text, committed });

/** 门全开 + 闲态（基线形——各腿单独翻） */
const openGates: LeaderGates = { armGatesOpen: true, branchGatesOpen: true, busy: false };

/** 缺省册和弦表（leader ctrl+x——b/c/m/h/t/o 六分支） */
const TABLE: ChordTable = new Keymap().chords;

/** 装排态构造（t0 时刻 arm——leader 前缀取持久哨兵〔R09 ①：无定时退场〕；非 leader 前缀取 1 秒窗） */
const armedAt = (t0: number, prefix = 'ctrl+x'): LeaderState => ({
  armedUntilMs: prefix === 'ctrl+x' ? PERSISTENT_WINDOW_MS : t0 + CHORD_WINDOW_MS,
  armedPrefix: prefix,
});

describe('leader arm 键判（前缀键取自和弦表——缺省 ctrl+x）', () => {
  it('未待续 + 门开 → arm 入态携前缀键；门闭 → 透传零涉', () => {
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true }), 1000, openGates, TABLE)).toEqual({
      kind: 'arm',
      prefix: 'ctrl+x',
    });
    const closed: LeaderGates = { ...openGates, armGatesOpen: false };
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true }), 1000, closed, TABLE)).toEqual({
      kind: 'none',
    });
  });

  it('带修饰（alt/shift/meta 任一）不认——大写键名经 keyEventToBinding 记 shift 形（legacy 轨 shift 载体律），同样不认', () => {
    // R09 ① 翻档：前缀判经规范键串（keyEventToBinding）——两轨解码器 ctrl+x 恒产
    // 小写键名 'x' + ctrl；键名 'X' 即 shift 载体形（redo 别名律同源），不再视作 ctrl+x
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('X', { ctrl: true }), 1000, openGates, TABLE)).toEqual({
      kind: 'none',
    });
    expect(
      resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true, alt: true }), 1000, openGates, TABLE),
    ).toEqual({ kind: 'none' });
    expect(
      resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true, shift: true }), 1000, openGates, TABLE),
    ).toEqual({ kind: 'none' });
    expect(
      resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true, meta: true }), 1000, openGates, TABLE),
    ).toEqual({
      kind: 'none',
    });
  });

  it('裸 x（无 ctrl）非前缀键——未待续零涉', () => {
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('x'), 1000, openGates, TABLE)).toEqual({ kind: 'none' });
  });

  it('待续中重按 leader 前缀键 = 取消待续并消费（D6——主人 2026-12-04 拍板采草案 R159 ⑤；修前红：解除 + 透传重装）——孤立再按入「取消待确认」；另一 leader 键即时取消；不看门', () => {
    // 武装后首记再按：节拍基准缺席 → 孤立再按（取消待确认——调用位起提交定时器）
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'repress',
      stream: false,
    });
    // 久候后重按同样是重按（持久待续下无「续窗」语义）
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }), 1000 + 3_600_000, openGates, TABLE)).toEqual({
      kind: 'repress',
      stream: false,
    });
    // 多 leader 键数组：待续中按另一 leader 键——不可能是本键连发，即时取消
    const multi = new Keymap({ 'global.leader': ['ctrl+x', 'f5'] }).chords;
    expect(
      resolveLeaderIntent(
        { armedUntilMs: PERSISTENT_WINDOW_MS, armedPrefix: 'ctrl+x' },
        k('f5'),
        1500,
        openGates,
        multi,
      ),
    ).toEqual({ kind: 'cancel' });
    // 反向（f5 武装、按 ctrl+x）同为即时取消
    expect(
      resolveLeaderIntent(
        { armedUntilMs: PERSISTENT_WINDOW_MS, armedPrefix: 'f5' },
        k('x', { ctrl: true }),
        1500,
        openGates,
        multi,
      ),
    ).toEqual({ kind: 'cancel' });
    // 门闭时重按同样入取消待确认（取消不看门——与 Esc 同律）
    const gated: LeaderGates = { armGatesOpen: false, branchGatesOpen: false };
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }), 1500, gated, TABLE)).toEqual({
      kind: 'repress',
      stream: false,
    });
    // 普通和弦前缀（非 leader）重按维持「解除 + 透传」（层③.4 重装——1 秒窗下无可见区别）
    const mixed = new Keymap({ 'thinking.toggle': 'ctrl+q t' }).chords; // ctrl+x（leader）+ ctrl+q（普通和弦）双前缀
    const armedOrdinary: LeaderState = { armedUntilMs: 1000 + CHORD_WINDOW_MS, armedPrefix: 'ctrl+q' };
    expect(resolveLeaderIntent(armedOrdinary, k('q', { ctrl: true }), 1500, openGates, mixed)).toEqual({
      kind: 'disarm',
    });
    // 普通和弦待续中按 leader 键 / leader 待续中按普通和弦前缀 = 解除 + 透传（换装前缀，非「重按」）
    expect(resolveLeaderIntent(armedOrdinary, k('x', { ctrl: true }), 1500, openGates, mixed)).toEqual({
      kind: 'disarm',
    });
    expect(resolveLeaderIntent(armedAt(1000), k('q', { ctrl: true }), 1500, openGates, mixed)).toEqual({
      kind: 'disarm',
    });
    // 带修饰的 ctrl+x 不是前缀键——按「其余任意事件」解除 + 透传（非重按）
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true, shift: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
  });

  it('连发节拍识别（按住前缀键的自动重复不算重按——07 篇 L253 D6 落码补充注）：节拍窗内再现同键 = 自动重复流；超窗再现 = 新的孤立再按', () => {
    // 孤立再按之后（repressAtMs = 1500、待确认在位）节拍窗内再现同键 → 自动重复流
    const pending: LeaderState = { ...armedAt(1000), repressAtMs: 1500, repressPending: true };
    expect(resolveLeaderIntent(pending, k('x', { ctrl: true }), 1500 + REPRESS_CONFIRM_MS, openGates, TABLE)).toEqual({
      kind: 'repress',
      stream: true, // 含端点：窗界恰点仍判连发
    });
    // 待确认已因流识别而清（流进行中——repressAtMs 随每击顺延）：窗内续击仍是流
    const streaming: LeaderState = { ...armedAt(1000), repressAtMs: 1500 + REPRESS_CONFIRM_MS, repressPending: false };
    expect(
      resolveLeaderIntent(streaming, k('x', { ctrl: true }), 1500 + REPRESS_CONFIRM_MS * 2, openGates, TABLE),
    ).toEqual({ kind: 'repress', stream: true });
    // 流停顿超过节拍窗后再按 = 新的孤立再按（松开后真按——重新入取消待确认）
    expect(
      resolveLeaderIntent(streaming, k('x', { ctrl: true }), 1500 + REPRESS_CONFIRM_MS * 2 + 1, openGates, TABLE),
    ).toEqual({ kind: 'repress', stream: false });
    // 待确认在位但节拍窗已过（提交定时器迟到未到点——主线程卡顿形）：仍是孤立再按的重估（不升格为流）
    const overdue: LeaderState = { ...armedAt(1000), repressAtMs: 1500, repressPending: true };
    expect(
      resolveLeaderIntent(overdue, k('x', { ctrl: true }), 1500 + REPRESS_CONFIRM_MS + 1, openGates, TABLE),
    ).toEqual({
      kind: 'repress',
      stream: false,
    });
    // 流内按另一 leader 键：不可能是本键连发——即时取消（流识别只认同键）
    const multi = new Keymap({ 'global.leader': ['ctrl+x', 'f5'] }).chords;
    expect(resolveLeaderIntent(streaming, k('f5'), 1500 + REPRESS_CONFIRM_MS * 2 + 1, openGates, multi)).toEqual({
      kind: 'cancel',
    });
  });

  it('取消待确认位结算：孤立再按后他键先到 → 取消先成立（解除 + 透传——本事件按未待续处理）；透明事件不结算', () => {
    const pending: LeaderState = { ...armedAt(1000), repressAtMs: 1500, repressPending: true };
    // 分支字母：吞零键律——待续已收，字母按普通字符透传入稿（不派发分支）
    expect(resolveLeaderIntent(pending, t('b'), 1600, openGates, TABLE)).toEqual({ kind: 'disarm' });
    // Esc：透传——归闲态逃逸分诊（不是 cancel 消费形）
    expect(resolveLeaderIntent(pending, k('escape'), 1600, openGates, TABLE)).toEqual({ kind: 'disarm' });
    // 其他任意键 / 带修饰 escape 同为结算透传
    expect(resolveLeaderIntent(pending, k('c', { ctrl: true }), 1600, openGates, TABLE)).toEqual({ kind: 'disarm' });
    expect(resolveLeaderIntent(pending, k('escape', { shift: true }), 1600, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
    // IME 提交是真实输入——结算
    expect(resolveLeaderIntent(pending, ime('你'), 1600, openGates, TABLE)).toEqual({ kind: 'disarm' });
    // 透明事件不结算：release 相 / repeat 相 / mouse / ime 预编辑过后待确认位原样（零涉）
    for (const transparent of [
      k('x', { ctrl: true }, 'release'),
      k('x', { ctrl: true }, 'repeat'),
      ime(' ni', false),
    ]) {
      expect(resolveLeaderIntent(pending, transparent, 1600, openGates, TABLE)).toEqual({ kind: 'none' });
    }
    // 流进行中（repressPending = false）他键照常走待续分诊：分支字母仍命中
    const streaming: LeaderState = { ...armedAt(1000), repressAtMs: 1600, repressPending: false };
    expect(resolveLeaderIntent(streaming, t('b'), 1700, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: '',
    });
  });

  it('repeat 相透明（kitty event types 位 2 终端——对偶 codex advance「待续中非 Press 相 Ignored」）：待续中 repeat 不取消不解除了不武装；未待续 repeat 不武装', () => {
    // 修前红：repeat 相被当 press——待续中同键即被当成重按
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }, 'repeat'), 1500, openGates, TABLE)).toEqual({
      kind: 'none',
    });
    expect(
      resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true }, 'repeat'), 1500, openGates, TABLE),
    ).toEqual({
      kind: 'none',
    });
    // repeat 相的分支字母同样不完成（按住 b 的连发不是新击——首击 press 才算）
    expect(resolveLeaderIntent(armedAt(1000), k('b', {}, 'repeat'), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
  });

  it('节拍窗取值锁：150ms（07 篇 L253 D6 落码补充注成文值——高于平台缺省重复间隔量级、把取消延后控制在不可感范围；改值须先改规范）', () => {
    // 机制锁都以符号引用本常量、只锁相对关系（二轮冷读乙路 N4：150 → 400 / 82 / 1000 曾全存活）——此处锁成文值本身
    expect(REPRESS_CONFIRM_MS).toBe(150);
  });
});

describe('leader 分支（b/c/m/h 保留 + R154 增 t/o——完成键查和弦表）', () => {
  it('text 主路六分支 + 大小写不敏感（shift 持字母同认）', () => {
    const cases: Array<[string, string]> = [
      ['b', 'global.jobs'],
      ['c', 'global.copy-response'],
      ['m', 'global.model-picker'],
      ['h', 'global.help'],
      ['t', 'thinking.toggle'],
      ['o', 'tools.toggle-expand'],
    ];
    for (const [letter, actionId] of cases) {
      expect(resolveLeaderIntent(armedAt(1000), t(letter), 1500, openGates, TABLE), letter).toEqual({
        kind: 'followup',
        actionId,
        rest: '',
      });
    }
    expect(resolveLeaderIntent(armedAt(1000), t('B'), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: '',
    });
  });

  it('ime 提交路同语义；预编辑（非 committed）透明零涉', () => {
    expect(resolveLeaderIntent(armedAt(1000), ime('m'), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.model-picker',
      rest: '',
    });
    expect(resolveLeaderIntent(armedAt(1000), ime('预', false), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
  });

  it('key 路防御位（jump 待靶态形——引擎地面态 text 恒达、key 路保底）；shift 形回落裸字母', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('b'), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: '',
    });
    expect(resolveLeaderIntent(armedAt(1000), k('H', { shift: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.help',
      rest: '',
    });
  });

  it('带修饰不认完成键（ctrl+b 等归编辑器语义）→ 解除透传', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('b', { ctrl: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
    expect(resolveLeaderIntent(armedAt(1000), k('b', { alt: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
    expect(resolveLeaderIntent(armedAt(1000), k('b', { meta: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
  });

  it('分支门闭（四闸——如 input-ask 应答窗开）→ 解除透传（字母入稿）', () => {
    const gated: LeaderGates = { ...openGates, branchGatesOpen: false };
    expect(resolveLeaderIntent(armedAt(1000), t('b'), 1500, gated, TABLE)).toEqual({ kind: 'disarm' });
  });

  it('合并游程余字素不丢（jump 同律——首字素作完成键、余字素交调用位补入稿）', () => {
    expect(resolveLeaderIntent(armedAt(1000), t('bm'), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: 'm',
    });
    expect(resolveLeaderIntent(armedAt(1000), t('b字'), 1500, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: '字',
    });
    // 首字素非完成键（如 CJK）——整 run 透传不劈
    expect(resolveLeaderIntent(armedAt(1000), t('字b'), 1500, openGates, TABLE)).toEqual({ kind: 'disarm' });
  });

  it('分支动作 id ↔ 分支名映射单源（b/c/m/h 四分支；非分支动作返 null）', () => {
    expect(leaderBranchOfAction('global.jobs')).toBe('jobs');
    expect(leaderBranchOfAction('global.copy-response')).toBe('copy');
    expect(leaderBranchOfAction('global.model-picker')).toBe('model');
    expect(leaderBranchOfAction('global.help')).toBe('help');
    expect(leaderBranchOfAction('thinking.toggle')).toBeNull();
  });
});

describe('leader 窗判（惰性到期——无自愈定时器位）与两窗分立', () => {
  it('leader 前缀持久待续（R09 ①——07 篇 L253「持久待续至完成或取消」；修前红：2 秒窗后解除）：久候任意时长仍在窗内', () => {
    expect(resolveLeaderIntent(armedAt(1000), t('b'), 1000 + 3_600_000, openGates, TABLE)).toEqual({
      kind: 'followup',
      actionId: 'global.jobs',
      rest: '',
    });
    // 待续中 Esc 恒取消（R159 ④）——持久待续的退场路之一
    expect(resolveLeaderIntent(armedAt(1000), k('escape'), 1000 + 3_600_000, openGates, TABLE)).toEqual({
      kind: 'cancel',
    });
  });

  it('普通和弦窗界含端点（nowMs == armedUntilMs 仍在窗内）、窗外首事件解除', () => {
    const ordinary = new Keymap({ 'thinking.toggle': 'ctrl+q t' }).chords;
    const armed: LeaderState = { armedUntilMs: 1000 + CHORD_WINDOW_MS, armedPrefix: 'ctrl+q' };
    expect(resolveLeaderIntent(armed, t('t'), 1000 + CHORD_WINDOW_MS, openGates, ordinary)).toEqual({
      kind: 'followup',
      actionId: 'thinking.toggle',
      rest: '',
    });
    expect(resolveLeaderIntent(armed, t('t'), 1000 + CHORD_WINDOW_MS + 1, openGates, ordinary)).toEqual({
      kind: 'disarm',
    });
  });

  it('窗定值：leader 前缀持久哨兵（无定时退场——修前红：2 秒定值）、普通和弦 1000（codex 普通过期）、不在册前缀按普通和弦', () => {
    expect(PERSISTENT_WINDOW_MS).toBe(Number.POSITIVE_INFINITY);
    expect(CHORD_WINDOW_MS).toBe(1000);
    expect(chordWindowMs('ctrl+x', TABLE)).toBe(PERSISTENT_WINDOW_MS);
    expect(Number.isFinite(chordWindowMs('ctrl+x', TABLE))).toBe(false);
    const ordinary = new Keymap({ 'thinking.toggle': 'ctrl+q t' }).chords;
    expect(chordWindowMs('ctrl+q', ordinary)).toBe(1000);
    expect(chordWindowMs('f9', TABLE)).toBe(1000);
  });

  it('普通和弦（非 leader 前缀）经同一态机武装与完成（R09 ① 两段和弦可作绑定值）', () => {
    const table = new Keymap({ 'thinking.toggle': 'ctrl+q t' }).chords;
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('q', { ctrl: true }), 1000, openGates, table)).toEqual({
      kind: 'arm',
      prefix: 'ctrl+q',
    });
    expect(
      resolveLeaderIntent(
        { armedUntilMs: 1000 + CHORD_WINDOW_MS, armedPrefix: 'ctrl+q' },
        t('t'),
        1500,
        openGates,
        table,
      ),
    ).toEqual({ kind: 'followup', actionId: 'thinking.toggle', rest: '' });
    // leader 前缀仍在册（同表并存）
    expect(table.prefixes.get('ctrl+x')).toBe(true);
  });
});

describe('leader 解除与透明', () => {
  it('非匹配任意事件 = 解除 + 透传（吞零键——含层①②③先消费键）', () => {
    // 'z' = 未注册字母例（原例 'c' 已入册 copy 分支——挖掘 36 轮批 [2] 锚迁移）
    expect(resolveLeaderIntent(armedAt(1000), t('z'), 1500, openGates, TABLE)).toEqual({ kind: 'disarm' });
    expect(resolveLeaderIntent(armedAt(1000), k('tab'), 1500, openGates, TABLE)).toEqual({ kind: 'disarm' });
    expect(resolveLeaderIntent(armedAt(1000), k('d', { ctrl: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
    expect(resolveLeaderIntent(armedAt(1000), { kind: 'paste', text: 'x' }, 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
  });

  it('release 相 / mouse 透明（kitty 轨按键释放非新意图——零状态变更）', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('b', {}, 'release'), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }, 'release'), 1500, openGates, TABLE)).toEqual({
      kind: 'none',
    });
    expect(
      resolveLeaderIntent(
        armedAt(1000),
        {
          kind: 'mouse',
          phase: 'press',
          button: 'left',
          col: 1,
          row: 1,
          ctrl: false,
          alt: false,
          shift: false,
          meta: false,
        },
        1500,
        openGates,
        TABLE,
      ),
    ).toEqual({ kind: 'none' });
  });

  it('escape 待续中一律取消不打断（R159 ④ 翻档——忙态亦 cancel 不打断，打断归取消后次击）', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('escape'), 1500, openGates, TABLE)).toEqual({ kind: 'cancel' });
    const busy: LeaderGates = { ...openGates, busy: true };
    expect(resolveLeaderIntent(armedAt(1000), k('escape'), 1500, busy, TABLE)).toEqual({ kind: 'cancel' });
  });

  it('escape 带修饰不认取消（归解除透传）', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('escape', { ctrl: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
    expect(resolveLeaderIntent(armedAt(1000), k('escape', { shift: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
  });

  it('未待续非前缀键恒零涉（none——路由零扰动）；无前缀锚的陈态亦零涉', () => {
    expect(resolveLeaderIntent({ armedUntilMs: null }, t('b'), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('escape'), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
    expect(resolveLeaderIntent({ armedUntilMs: 2000 }, t('b'), 1500, openGates, TABLE)).toEqual({ kind: 'none' });
  });

  it('ChordOutcome 五态映射（R159 ⑤ 观测面随新意图形不漂移）', () => {
    expect(leaderIntentToChordOutcome({ kind: 'arm', prefix: 'ctrl+x' })).toBe('Pending');
    expect(leaderIntentToChordOutcome({ kind: 'followup', actionId: 'global.jobs', rest: '' })).toBe('Completed');
    expect(leaderIntentToChordOutcome({ kind: 'cancel' })).toBe('Cancelled');
    // D6 重按：孤立再按（取消待确认）= 取消在路上；流内同键事件 = 透明消费
    expect(leaderIntentToChordOutcome({ kind: 'repress', stream: false })).toBe('Cancelled');
    expect(leaderIntentToChordOutcome({ kind: 'repress', stream: true })).toBe('Ignored');
    expect(leaderIntentToChordOutcome({ kind: 'disarm' })).toBe('PassThrough');
    expect(leaderIntentToChordOutcome({ kind: 'none' })).toBe('Ignored');
  });
});

describe('leader 前缀可配（R09 ②——和弦表随 global.leader 重铸，态机零硬编码）', () => {
  it('global.leader 改 f9：f9 武装、ctrl+x 不再是前缀、册内分支随前缀迁移', () => {
    const table = new Keymap({ 'global.leader': 'f9' }).chords;
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('x', { ctrl: true }), 1000, openGates, table)).toEqual({
      kind: 'none',
    });
    expect(resolveLeaderIntent({ armedUntilMs: null }, k('f9'), 1000, openGates, table)).toEqual({
      kind: 'arm',
      prefix: 'f9',
    });
    expect(resolveLeaderIntent({ armedUntilMs: 3000, armedPrefix: 'f9' }, t('t'), 1500, openGates, table)).toEqual({
      kind: 'followup',
      actionId: 'thinking.toggle',
      rest: '',
    });
    expect(chordWindowMs('f9', table)).toBe(PERSISTENT_WINDOW_MS); // 改配后的 leader 前缀同为持久待续（无定时退场）
  });
});
