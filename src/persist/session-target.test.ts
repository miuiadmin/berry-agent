/**
 * resolveSessionTarget 纯函数锁（07 §5 L563 R178——`sessions` 族目标参「id 或名」
 * 单源解析：UUID 精确 → ≥8 位短 id 前缀 → 人面来源集精确名匹配）。
 */
import { describe, expect, it } from 'vitest';

import {
  HUMAN_SESSION_ORIGINS,
  SESSION_TARGET_MIN_PREFIX,
  resolveSessionTarget,
  type SessionTargetRow,
} from './session-target.js';

const ROW_A: SessionTargetRow = {
  id: '0199a0aa-1111-7000-8000-000000000001',
  origin: 'conversation',
  title: '重构登录页',
};
const ROW_B: SessionTargetRow = {
  id: '0199b0bb-2222-7000-8000-000000000002',
  origin: 'fork',
  title: undefined,
  firstQuestionSummary: '首问快照题',
};
const ROW_C: SessionTargetRow = {
  id: '0199c0cc-3333-7000-8000-000000000003',
  origin: 'delegation',
  title: '子代理专属题',
};
const ROW_D: SessionTargetRow = {
  id: '0199d0dd-4444-7000-8000-000000000004',
  origin: 'conversation',
  title: '重构登录页', // 与 A 同名——多名形
};

describe('resolveSessionTarget（R178——UUID 优先 → ≥8 位短 id 前缀 → 人面来源精确名）', () => {
  it('UUID 精确命中（大小写不敏感）——via uuid；首尾空白容忍', () => {
    expect(resolveSessionTarget(ROW_A.id, [ROW_A, ROW_B, ROW_C])).toEqual({
      status: 'resolved',
      sessionId: ROW_A.id,
      via: 'uuid',
    });
    expect(resolveSessionTarget(`  ${ROW_A.id.toUpperCase()}  `, [ROW_A])).toEqual({
      status: 'resolved',
      sessionId: ROW_A.id,
      via: 'uuid',
    });
  });

  it('≥8 位短 id 前缀唯一命中——via prefix；不足 8 位不作前缀解析（missing）', () => {
    const prefix = ROW_B.id.slice(0, SESSION_TARGET_MIN_PREFIX);
    expect(prefix).toHaveLength(8);
    expect(resolveSessionTarget(prefix, [ROW_A, ROW_B])).toEqual({
      status: 'resolved',
      sessionId: ROW_B.id,
      via: 'prefix',
    });
    // 7 位：短于下限——不解析（防短串误伤）
    expect(resolveSessionTarget(ROW_B.id.slice(0, 7), [ROW_A, ROW_B])).toEqual({ status: 'missing' });
  });

  it('前缀多名 → ambiguous 携候选集（同前缀两 id）', () => {
    const twinA: SessionTargetRow = { id: 'abcdef01-0000-7000-8000-00000000000a', origin: 'conversation' };
    const twinB: SessionTargetRow = { id: 'abcdef01-0000-7000-8000-00000000000b', origin: 'conversation' };
    const out = resolveSessionTarget('abcdef01', [twinA, twinB]);
    expect(out.status).toBe('ambiguous');
    if (out.status !== 'ambiguous') return;
    expect(out.candidates.map((row) => row.id)).toEqual([twinA.id, twinB.id]);
  });

  it('名精确匹配：显式题与首问快照题皆可（展示题单源）；名只认人面来源集——delegation / trigger 同名不中', () => {
    // 与目标**同名**的非人面来源行（冷读首轮 S4：原用例 delegation 行题非目标名——来源过滤
    // 被拆时仍绿；改名行使过滤拆掉即 resolved 红）
    const delegated: SessionTargetRow = {
      id: '0199e0ee-5555-7000-8000-000000000005',
      origin: 'delegation',
      title: '重构登录页',
    };
    const triggered: SessionTargetRow = {
      id: '0199f0ff-6666-7000-8000-000000000006',
      origin: 'trigger',
      title: '重构登录页',
    };
    expect(resolveSessionTarget('重构登录页', [ROW_B, delegated])).toEqual({ status: 'missing' }); // 非人面来源不中
    expect(resolveSessionTarget('重构登录页', [triggered])).toEqual({ status: 'missing' });
    // 人面同名行与非人面同名行同池：只计人面行——唯一即 resolved、不升 ambiguous
    expect(resolveSessionTarget('重构登录页', [ROW_A, delegated, triggered])).toEqual({
      status: 'resolved',
      sessionId: ROW_A.id,
      via: 'name',
    });
    expect(resolveSessionTarget('首问快照题', [ROW_A, ROW_B])).toEqual({
      status: 'resolved',
      sessionId: ROW_B.id,
      via: 'name',
    });
    for (const origin of HUMAN_SESSION_ORIGINS) {
      expect(['conversation', 'fork', 'import']).toContain(origin);
    }
  });

  it('名多名 → ambiguous 携候选（同名两会话——指路 UUID 消歧的判据面）', () => {
    const out = resolveSessionTarget('重构登录页', [ROW_A, ROW_B, ROW_D]);
    expect(out.status).toBe('ambiguous');
    if (out.status !== 'ambiguous') return;
    expect(out.candidates.map((row) => row.id)).toEqual([ROW_A.id, ROW_D.id]);
  });

  it('空串 / 全空白 → missing；候选池空 → missing', () => {
    expect(resolveSessionTarget('', [ROW_A])).toEqual({ status: 'missing' });
    expect(resolveSessionTarget('   ', [ROW_A])).toEqual({ status: 'missing' });
    expect(resolveSessionTarget('重构登录页', [])).toEqual({ status: 'missing' });
  });

  it('解析序：前缀先于名——名与前缀同值时前缀胜出（规范定序，不因名唯一而翻转）', () => {
    // 会话 named 的题恰为 ROW_A id 的 8 位前缀：目标 '0199a0aa' 先在前缀档唯一命中
    // A（named 的 id 不以之前缀起），不再落名匹配——named 不被选中
    const named: SessionTargetRow = {
      id: 'ffffffff-0000-7000-8000-0000000000ff',
      origin: 'conversation',
      title: '0199a0aa',
    };
    expect(resolveSessionTarget('0199a0aa', [ROW_A, named])).toEqual({
      status: 'resolved',
      sessionId: ROW_A.id,
      via: 'prefix',
    });
  });
});
