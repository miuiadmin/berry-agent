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

  it('待续中再按前缀键 = 解除 + 透传（重按续窗由调用位两跳达成——本函数不产 arm）', () => {
    expect(resolveLeaderIntent(armedAt(1000), k('x', { ctrl: true }), 1500, openGates, TABLE)).toEqual({
      kind: 'disarm',
    });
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
