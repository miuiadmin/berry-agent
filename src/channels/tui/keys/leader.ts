/**
 * 和弦 / leader 前缀键系——纯态机（2026-10-05 ZCode TUI 对标批 B4——07
 * §4.1 B4 定形注；2026-12-03 Wave 8 R09 ① 翻档为通用和弦匹配器）。
 *
 * 两段前缀键机制：前缀键（缺省 ctrl+x——`global.leader` 可配）入待续态（armed），
 * 窗内分支字母 b/c/m/h/t/o 经注册表和弦表（`ChordTable`——解析归 keys/registry.ts）
 * 命中目标动作：b → global.jobs（后台任务）/ c → global.copy-response（复制最近
 * 一条回复）/ m → global.model-picker（模型选择）/ h → global.help（帮助）/
 * t → thinking.toggle / o → tools.toggle-expand。机制语义照搬 ZCode tui
 * app-sidebar-shortcut.ts 的 leader 态机（惰性窗判无自愈定时器、非匹配任意键
 * 解除 + 透传；分支字母大小写同认——legacy 轨大小写即 shift 载体，shift 形
 * 完成键回落裸字母）；其「提示无定时退场」滞留 wart 不搬（待续退场 = 完成键 /
 * Esc 取消 / 非匹配键解除——leader 前缀持久待续无定时退场；普通和弦 1 秒窗归
 * backend 装排——armLeaderWindow 形）。**重按前缀 = 取消待续**（D6——主人
 * 2026-12-04 拍板，采裁决草案 R159 ⑤；对偶 codex chords.rs `advance`
 * 「pending.persistent 且再按前缀 → Cancelled」）：leader 待续中松开后新按
 * leader 前缀键即取消并消费——上溯「重按续窗经解除 + 重装两跳达成」句自此翻档；
 * 按住前缀键的自动重复不算重按（判据见 REPRESS_CONFIRM_MS）。多 leader 键数组里的
 * **另一键**同样取消并消费——有意分歧于 codex 的换前缀形（codex `advance` 待续中按
 * 另一前缀键即换装武装；berry 须再按一次才以新键武装——07 篇 L253 二轮勘正注 ②）。
 * 上游此面零测试——本仓测试面自建（leader.test.ts 纯锁 + backend 组合锁双面）。
 *
 * R09 ① 和弦文法入注册表（2026-12-03）：本件不再持字母表——分支与完成键全由
 * `ChordTable` 给出（同源不双写）；leader 前缀与普通和弦共用同一待续位，仅
 * 待续窗分立：leader 前缀 = 持久待续（无定时退场——07 篇 L253「leader 前缀持久
 * 待续至完成或取消」；2026-12-04 随屏幕模型 B9 翻档，原 2 秒窗 `LEADER_WINDOW_MS`
 * 退役）、普通和弦 = CHORD_WINDOW_MS（codex tui/src/keymap/chords.rs:6-7「普通
 * 和弦 1 秒过期」）。
 *
 * 分诊意图两调用位（backend routeEvent）：
 *   - 头部（层⓪）：armed 态对每输入事件先判——followup / cancel / disarm
 *     三值在此消费或透传；arm 值在此**不消费**（透传——归层③.4 结构位）。
 *   - 层③.4（overlay/弹层之后、层③.5 之前）：只认 arm 值——层序结构性保
 *     「模态期间不 arm」（模态先消费的键到不了此），门判双保险。
 */

import type { InputEvent } from '../../engine/index.js';
import { splitGraphemes } from '../../engine/index.js';
import { keyEventToBinding, type ChordTable } from './registry.js';

/** leader 分支集（b/c/m/h → 后台任务清单 / 复制最近一条回复 / 模型选择 / 帮助——分发复用装配柄） */
export type LeaderBranch = 'jobs' | 'copy' | 'model' | 'help';

/**
 * 分支动作 id ↔ 分支名映射（单源——backend 把和弦完成解析出的动作 id 译成分支柄
 * 实参；R09 ④ 字母位 b / c / m / h 保留为 berry 特色）。
 */
const BRANCH_BY_ACTION: Readonly<Record<string, LeaderBranch>> = {
  'global.jobs': 'jobs',
  'global.copy-response': 'copy',
  'global.model-picker': 'model',
  'global.help': 'help',
};

/** 动作 id → 分支名（非分支动作返 null——由 backend 自持分发表处理） */
export function leaderBranchOfAction(actionId: string): LeaderBranch | null {
  return BRANCH_BY_ACTION[actionId] ?? null;
}

/**
 * 持久待续哨兵：leader 前缀无定时退场（07 篇 L253 R09 ①——「leader 前缀持久待续至完成或
 * 取消」；2026-12-04 随屏幕模型 B9 翻档，原 2 秒窗 `LEADER_WINDOW_MS` 退役——用户可感差异：
 * 按 leader 前缀键后不再 2 秒自动退场）。`armedUntilMs` 取本值即惰性窗判恒在窗内
 * （`nowMs <= Infinity`），待续至完成键命中 / Esc 取消 / 非匹配键解除；调用位不装退场定时器。
 */
export const PERSISTENT_WINDOW_MS = Number.POSITIVE_INFINITY;

/** 普通和弦待续窗时长（ms——codex KEY_CHORD_TIMEOUT 1 秒：非 leader 前缀的两段和弦过期即解除透传） */
export const CHORD_WINDOW_MS = 1000;

/**
 * 重按取消的连发确认窗（ms——07 篇 L253 D6 落码补充注：按住前缀键的自动重复不算重按）。
 *
 * 现行产线键盘推栈 `>5u` 无 kitty event types 位 2（07 篇 L252 R76 对端注），自动重复
 * 与真按同为 `press` 相、单事件不可分——不设判据则按住 leader 前缀键（系统重复首延时
 * 之后开始连发）第一记重复即取消、下一记又重新武装，待续态随重复节拍逐拍翻转。
 * 解法 = 连发节拍识别（取消延后一窗提交）：同键再按先入「取消待确认」；本窗内再现
 * 同键即判自动重复流（待续维持、流内同键事件全消费）；窗内无后继 → 取消成立。
 *
 * 取值 150ms：高于 macOS 缺省重复间隔（`KeyRepeat` 缺省常引 6 × 15ms ≈ 90ms）与 Windows
 * 快档重复速率（`KeyboardSpeed` 取值 0–31，31 ≈ 30 次／秒），同时把孤立再按的取消延后控制
 * 在不可感范围。慢速档间隔可超过本窗（macOS `KeyRepeat` 滑杆慢端、Windows `KeyboardSpeed`
 * 低档 ≈ 2.5 次／秒即 400ms）——按下住即逐拍翻转，有意边界（07 篇 L253 D6 落码补充注）；
 * 位 2 落地后由 `repeat` 相透明路根治。自动重复节拍须人工真机核校（代理无物理按键）。
 */
export const REPRESS_CONFIRM_MS = 150;

/**
 * 待续态（armedUntilMs = 装排时刻 + 窗时长；null = 未待续）。无自愈定时器——窗判恒
 * 惰性（nowMs <= armedUntilMs），陈锚不碍事（下次 arm 覆写）。armedPrefix = 已武装
 * 的前缀键（完成键按该前缀查表；null = 未待续）。
 */
export interface LeaderState {
  /** 到期锚：普通和弦 = 装排时刻 + 窗时长；leader 前缀 = 持久哨兵 `PERSISTENT_WINDOW_MS`；null = 未待续 */
  readonly armedUntilMs: number | null;
  readonly armedPrefix?: string | null;
  /**
   * 已武装前缀键最近一次再按的时刻（ms；null / 缺席 = 武装后尚无再按）——连发节拍识别的
   * 节拍窗基准（仅 leader 前缀持久待续位使用；武装 / 解除 / 取消时清）。
   */
  readonly repressAtMs?: number | null;
  /**
   * 「取消待确认」在位（true = 最近一记再按是孤立的——等 REPRESS_CONFIRM_MS 内有无同键
   * 后继；调用位持提交定时器）。true 期间任何非透明事件先结算：孤立再按的取消即告
   * 成立（解除 + 透传——本事件按未待续处理）。
   */
  readonly repressPending?: boolean;
}

/** 前缀键的待续窗时长（leader 前缀 = 持久哨兵 PERSISTENT_WINDOW_MS、普通和弦 = CHORD_WINDOW_MS；不在册前缀按普通和弦） */
export function chordWindowMs(prefix: string, table: ChordTable): number {
  return table.prefixes.get(prefix) === true ? PERSISTENT_WINDOW_MS : CHORD_WINDOW_MS;
}

/**
 * 和弦分诊五态（R159 ⑤——2026-12-03 TUI 对标 Codex 批 3a，对标 codex
 * tui/src/keymap/chords.rs:591-596 ChordOutcome 枚举 + app/input.rs:195-223 五值分诊）：
 * PassThrough（透传原语义）/ Pending（入或续待续态）/ Completed（完成动作）/
 * Cancelled（取消待续并消费——含忙态 Esc）/ Ignored（透明忽略——release/mouse/未提交 IME；
 * 另含无位 2 终端连发流内的同键 press——相对草案定义是外延扩大，语义同为吞）。
 */
export type ChordOutcome = 'PassThrough' | 'Pending' | 'Completed' | 'Cancelled' | 'Ignored';

/** LeaderIntent → ChordOutcome 五态映射（R159 ⑤——和弦小层统一观测面） */
export function leaderIntentToChordOutcome(intent: LeaderIntent): ChordOutcome {
  switch (intent.kind) {
    case 'arm':
      return 'Pending';
    case 'followup':
      return 'Completed';
    case 'cancel':
      return 'Cancelled';
    case 'repress':
      // 流内同键事件 = 透明消费（Ignored）；孤立再按（取消待确认）= 取消在路上（Cancelled）
      return intent.stream ? 'Ignored' : 'Cancelled';
    case 'disarm':
      return 'PassThrough';
    case 'none':
      return 'Ignored';
  }
}

/**
 * 事件分诊所需门控聚合（调用位现算——本件零 backend 触感；R159 ③ 翻档）：
 * - armGatesOpen：上下文门（无 overlay / 弹层 / input-ask / 回搜 / jump 待靶即可
 *   arm——去空稿闸与忙态闸，保留模态闸，见 registry leaderContextGate 单源）；
 * - branchGatesOpen：同上下文门；
 * - busy：保留可选位兼容旧调用方（R159 ④ 翻档后待续中 Esc 一律取消不打断，不再消费 busy）。
 */
export interface LeaderGates {
  readonly armGatesOpen: boolean;
  readonly branchGatesOpen: boolean;
  readonly busy?: boolean;
}

/**
 * 分诊意图（五值）。吞零键律：disarm 恒伴透传（本函数只判意图，无「静默吞
 * 非匹配键」形——消费/透传归调用位）。
 */
export type LeaderIntent =
  /** 前缀键入待续态（prefix = 已判定的和弦前缀键；仅层③.4 调用位消费；头部调用位透传） */
  | { kind: 'arm'; prefix: string }
  /** 窗内完成键命中（actionId = 和弦目标动作；rest = 合并游程余字素——交调用位补入稿不丢字，jump 待靶态同律） */
  | { kind: 'followup'; actionId: string; rest: string }
  /** 取消待续并消费（待续中裸 escape；待续中按多 leader 键数组里的**另一** leader 键——D6） */
  | { kind: 'cancel' }
  /**
   * 已武装 leader 前缀键的同键再按（D6——取消待续；按住自动重复不算重按）：stream = false
   * 孤立再按——入「取消待确认」并消费（调用位置 repressAtMs / repressPending、起提交定时器）；
   * stream = true 节拍窗内再现同键——判自动重复流，待续维持、仅顺延 repressAtMs（调用位
   * 清待确认位与提交定时器）。两形均消费（不透传——重按的键不入稿不派发）。
   */
  | { kind: 'repress'; stream: boolean }
  /**
   * 解除 + 透传（非匹配任意键 / 窗过期 / 分支门闭 / 忙态 escape 让路 / 普通和弦前缀重按 /
   * 换装前缀 / 取消待确认位先结算——孤立再按的取消成立，本事件按未待续处理）
   */
  | { kind: 'disarm' }
  /** 零涉（未待续非前缀键 / release·mouse·ime 预编辑透明事件） */
  | { kind: 'none' };

/**
 * 事件 → 单段规范键串（key 事件经 keyEventToBinding；text / ime 提交事件取首
 * 字素——单字符字素大小写即 shift 载体〔legacy 轨无 shift 位〕）。多字素组合
 * （肤质修饰等）与带 ctrl/alt/meta 的 text 不产键串（返 null）。
 */
function eventBinding(ev: InputEvent): string | null {
  if (ev.kind === 'key') return ev.phase === 'release' ? null : keyEventToBinding(ev);
  if (ev.kind === 'text' || (ev.kind === 'ime' && ev.committed)) {
    const head = splitGraphemes(ev.text)[0];
    if (head === undefined || head.length !== 1) return null;
    return keyEventToBinding({ key: head });
  }
  return null;
}

/** 裸 escape 判（无修饰——带修饰 escape 不认取消，归解除透传） */
function isBareEscape(ev: InputEvent): boolean {
  return (
    ev.kind === 'key' && ev.phase !== 'release' && ev.key === 'escape' && !ev.ctrl && !ev.alt && !ev.shift && !ev.meta
  );
}

/**
 * 完成键查表（text 主路 / ime 提交 / key 路三路同语义——jump 待靶态形）：事件键串
 * 恰为前缀下某完成键即命中；shift 形宽容一档——legacy 轨大小写即 shift 的唯一
 * 载体，`shift+b` 无精确项时回落裸 `b`（大写字母同分支；显式 `shift+x` 完成键
 * 精确项优先）。
 */
function completionOf(table: ChordTable, prefix: string, binding: string | null): string | null {
  if (binding === null) return null;
  const under = table.completions.get(prefix);
  if (under === undefined) return null;
  const exact = under.get(binding);
  if (exact !== undefined) return exact;
  const unshifted = binding.startsWith('shift+') && binding.length === 7 ? binding.slice(6) : null;
  return unshifted === null ? null : (under.get(unshifted) ?? null);
}

/**
 * leader 事件分诊（纯函数——状态不内持，调用位持锚回传）。
 *
 * 判序：透明事件（非 press 相 / mouse / ime 预编辑——非用户新意图，零状态变更）→
 * leader 重按取消（同键按连发节拍分孤立再按 / 自动重复流；另一 leader 键即时取消）→
 * 取消待确认位结算 → 前缀键 → 惰性窗判 → 完成键 → escape → 其余任意事件解除 +
 * 透传（吞零键——层①②③先消费的键也经此解除，待续态不滞留成陈态）。
 */
export function resolveLeaderIntent(
  state: LeaderState,
  ev: InputEvent,
  nowMs: number,
  gates: LeaderGates,
  table: ChordTable,
): LeaderIntent {
  // 透明事件：按键非 press 相（release = 松开的影子事件、repeat = 按住自动重复——对偶
  // codex chords.rs `advance`「待续中非 Press 相一律 Ignored」；位 2 终端上「按住不算
  // 重按」由本行根治）、mouse（主屏零鼠标——防御位）、ime 预编辑（组合中非提交——
  // jump 待靶态同律不消费、待续态不随组合进度解除）
  if (ev.kind === 'mouse') return { kind: 'none' };
  if (ev.kind === 'key' && ev.phase !== 'press') return { kind: 'none' };
  if (ev.kind === 'ime' && !ev.committed) return { kind: 'none' };

  const binding = eventBinding(ev);

  // D6 重按取消（主人 2026-12-04 拍板；07 篇 L253 落码补充注）：leader 待续中再按 leader
  // 前缀键 = 取消待续并消费。先于「取消待确认位」结算——同键后继正是待确认位要等的信号。
  // - 已武装前缀是 leader 前缀 ∧ 按下的是 leader 前缀 → 重按；不看门（取消与 Esc 同律）；
  // - 同键：按连发节拍分两形——节拍窗（REPRESS_CONFIRM_MS）内再现同键 = 自动重复流
  //   （stream，待续维持），否则 = 孤立再按（取消待确认）；
  // - 多 leader 键数组里的另一键：不可能是本键连发——即时取消。
  if (state.armedUntilMs !== null && nowMs <= state.armedUntilMs) {
    const armedIsLeader = state.armedPrefix != null && table.prefixes.get(state.armedPrefix) === true;
    const pressedIsLeader = binding !== null && table.prefixes.get(binding) === true;
    if (armedIsLeader && pressedIsLeader) {
      if (binding !== state.armedPrefix) return { kind: 'cancel' };
      const lastMs = state.repressAtMs ?? null;
      return { kind: 'repress', stream: lastMs !== null && nowMs - lastMs <= REPRESS_CONFIRM_MS };
    }
  }

  // 取消待确认位结算：孤立再按之后、提交定时器到点之前来了别的非透明事件——该再按的取消
  // 即告成立（解除 + 透传：本事件按未待续处理——吞零键律；分支字母入稿、Esc 走闲态逃逸分诊）
  if (state.repressPending === true) return { kind: 'disarm' };

  // 前缀键：未待续（或窗过期）+ 门开 → arm；待续中 → 解除 + 透传（普通和弦前缀重按 /
  // 换装前缀——层③.4 随即重装新窗；leader 同键重按与另一 leader 键已在上方 D6 段返回）；
  // 门闭 → 零涉透传（编辑器终局丢弃——零打扰）。窗界口径（冷读甲 g）：本纯函数含端点
  //（nowMs <= armedUntilMs 仍在窗内——「窗界含端点」锁）；backend 装排的退场定时器到点即
  // 收锚（帧内定时器先于输入处理）——实机 @armedUntilMs 恰点的首事件按「窗已收」走解除
  // 透传，与本函数含端点判相差 1ms、用户不可感；两处口径各司其职（纯函数 = 数学窗、
  // 定时器 = 提示退场 + 主动清账半边）
  if (binding !== null && table.prefixes.has(binding)) {
    if (state.armedUntilMs !== null && nowMs <= state.armedUntilMs) return { kind: 'disarm' };
    return gates.armGatesOpen ? { kind: 'arm', prefix: binding } : { kind: 'none' };
  }

  // 惰性窗判：未待续零涉；窗过期（首事件撞上陈锚——严格大于端点才过期，含端点仍在
  // 窗内；backend 定时器到点即收的 1ms 之差见上注）解除 + 透传（锚归调用位清）
  if (state.armedUntilMs === null || state.armedPrefix == null) return { kind: 'none' };
  if (nowMs > state.armedUntilMs) return { kind: 'disarm' };

  // 完成键：四闸开 → 命中消费（字母不入稿——rest 余字素交调用位补入）；
  // 门闭（如 input-ask 应答窗开）→ 解除透传（字母作普通字符入稿）
  const actionId = completionOf(table, state.armedPrefix, binding);
  if (actionId !== null) {
    const rest =
      ev.kind === 'text' || (ev.kind === 'ime' && ev.committed) ? splitGraphemes(ev.text).slice(1).join('') : '';
    return gates.branchGatesOpen ? { kind: 'followup', actionId, rest } : { kind: 'disarm' };
  }

  // escape（R159 ④ 2026-12-03 翻档——codex chords.rs:743-748 Esc → Cancelled）：
  // 待续中 Esc 一律取消待续并消费、不打断（忙态亦 cancel——打断归取消后的下一击，
  // 与 R26「草稿非空首击清稿、次击必达中断」同构）
  if (isBareEscape(ev)) return { kind: 'cancel' };

  // 其余任意事件（含层①②③将先消费的键——ctrl+c/ctrl+d/浮层键）：解除 +
  // 透传（吞零键——待续态对既有路由零侵入，只借道头部解除不滞留）
  return { kind: 'disarm' };
}
