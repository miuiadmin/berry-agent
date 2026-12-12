/**
 * 非 turn 体事件判定回归锁（05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」
 * 勘正——码面冷读甲路收尾二轮须修 F5）。
 *
 * 修前缺陷（第五形批注首稿 `ee63b23` 引入的回归——未推送）：规划面越过与正门倒扫只认
 * 「结构事件」四类闭集，会话档位等闲态事件划在闭集外——轮间落下的 `session/model` /
 * `session/thinking-level` / `session/notice` 使规划起点停在该位、正门五形皆不满足，
 * 且起点由日志结构固定（会话恒不可压）。修后：非 turn 体事件 = turn 体事件集的补集。
 *
 * 本件锁词面：核心词表逐词分类与码面单源一致——新增核心词必须入表（漏分类即红）。
 * 注意：并入新增核心词的分支时，须在本表给出其分类（会话档位 / 审计 / 通知类词入
 * 「非 turn 体」）。
 */
import { describe, expect, it } from 'vitest';
import { CORE_EVENT_TYPE_NAMES } from '../contracts/index.js';
import { isInterTurnEvent } from './index.js';

/** turn 体事件类型（durable turn 的构件——05 §2.1 第五形批注「非 turn 体事件」勘正①） */
const TURN_BODY_TYPES = [
  'turn/start',
  'turn/end',
  'request/header',
  'assistant/message',
  'tool/call',
  'tool/result',
  'todo/write',
  'approval/asked',
  'approval/decided',
  'gate/decision',
] as const;

/** 非 turn 体核心词（turn 体之外的一切核心词——计量 / 重试 / 压缩族 / 会话档位 / 通知 / 停靠 / 宿主审计） */
const INTER_TURN_TYPES = [
  'session/end-seed',
  'sandbox/mode',
  'session/thinking-level',
  'session/model',
  // 档位族第四员（会话级审批策略）——/permissions 内联形在轮间写档，同 sandbox/mode ·
  // session/model 归「非 turn 体」；本行是与压缩批 B（词表对拍锁）合流时的补分类
  'session/approval-policy',
  'session/notice',
  'session/review',
  'llm/usage',
  'llm/retry',
  'plugin/uninstalled',
  'plugin/opens',
  'doors/updated',
  'capability/used',
  'plugin/installed',
  'plugin/mounted',
  'plugin/unmounted',
  'plugin/toggled',
  'plugin/updated',
  'compaction/start',
  'compaction/surface',
  'compaction/end',
  'compaction/fallback',
  'compaction/skip',
  'hook/registered',
  'kv/written',
  'preset/applied',
  'credentials/changed',
  'session/paused',
  'marketplace/sources',
  'plugin/grants',
  'plugin/server-loaded',
  // ①B Job 账本两枚 log-only 核心词（归非 turn 体，永不进模型上下文）
  'job/start',
  'job/end',
  // ③B 计划准入态四枚 log-only 核心词（归非 turn 体，永不进模型上下文）
  'plan/mode',
  'plan/approved',
  'plan/reviewed',
  'plan/frozen-snapshot',
] as const;

const of = (type: string, data: Record<string, unknown> = {}): { type: string; data: unknown } => ({ type, data });

describe('非 turn 体事件判定（词表对拍锁）', () => {
  it('核心词表逐词分类：表 = 核心词表全列（漏分类 / 表外词即红），判定与分类逐词一致', () => {
    const classified = [...TURN_BODY_TYPES, ...INTER_TURN_TYPES, 'user/message'].sort();
    expect([...CORE_EVENT_TYPE_NAMES].sort()).toEqual(classified);
    for (const type of TURN_BODY_TYPES) expect(isInterTurnEvent(of(type)), type).toBe(false);
    for (const type of INTER_TURN_TYPES) expect(isInterTurnEvent(of(type)), type).toBe(true);
  });

  it('user/message 按 data 判：摘要载体非 turn 体、用户话语是 turn 体（坏形 data 按用户话语读）', () => {
    expect(isInterTurnEvent(of('user/message', { source: 'compaction' }))).toBe(true);
    expect(isInterTurnEvent(of('user/message', { source: 'user' }))).toBe(false);
    expect(isInterTurnEvent(of('user/message'))).toBe(false);
    expect(isInterTurnEvent({ type: 'user/message', data: null })).toBe(false);
  });

  it('插件注册词（非核心）一律非 turn 体；携遮蔽信封的 retry 载体与 retry 终态事实皆非 turn 体', () => {
    expect(isInterTurnEvent(of('acme/custom-event'))).toBe(true);
    expect(isInterTurnEvent(of('llm/retry', { phase: 'scheduled' }))).toBe(true);
    expect(isInterTurnEvent(of('llm/retry', { phase: 'exhausted' }))).toBe(true);
  });
});
