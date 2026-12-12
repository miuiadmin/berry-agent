/**
 * AgentEvent 活体事件词汇锁（04 §2 E-0 扩型注 + E-1 落码批——2026-09-30
 * UX 五问题批）。锁三面：
 * 1. **联合成员名**——retry_wait_start/retry_wait_end 两型在册（修前红锚：
 *    扩型前本处构造即 tsc 红——「两名并存词汇门禁必炸」的反面锁：无
 *    agent_retry 名）；字段形（attempt/maxAttempts/nextAt 绝对时刻律、
 *    outcome 三值闭集）逐位点名；
 * 2. **durable 零新词红线**——活体新词不得泄入 durable 词汇注册表
 *    （05 §7 分层不变式：活体呈现与 durable 真相永不合流）；
 * 3. **agent_end 载荷扩**——durationMs/usage/cost 可选带出形（A-3 唯一
 *    真源语义：在场必用、缺席零迁移——可选字段不强制铸造方携带）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './agent-events.js';
import {
  CLOSURE_WORD_STATUSES,
  FINISH_CHECK_NAMES,
  FINISH_EVIDENCE_KINDS,
  formatFinishGateGapSummary,
  type FinishGateReport,
} from './finish-gate.js';
import { CORE_EVENT_TYPE_NAMES } from './events.js';

/**
 * AgentEvent 联合成员名闭集（词汇清单——与 agent-events.ts 源码联合机械联动，见下方闭集锁：
 * 新词入册漏登本清单即红）。
 */
const KNOWN_AGENT_EVENT_TYPES = [
  'agent_start',
  'agent_end',
  'turn_start',
  'turn_end',
  'message_start',
  'message_update',
  'message_end',
  'tool_execution_start',
  'tool_execution_update',
  'tool_execution_admitted',
  'tool_execution_end',
  'retry_wait_start',
  'retry_wait_end',
  'context_usage',
  'compaction_progress',
] as const;

/** 样例构造（编译面即词汇锁——联合外成员名 tsc 红） */
const retryStart: AgentEvent = { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: 1_767_000_000_000 };
const retryEnd: AgentEvent = { type: 'retry_wait_end', outcome: 'resumed' };

describe('AgentEvent 活体词汇（E-1 落码批——重试窗口两型）', () => {
  it('retry_wait_start 在册：attempt/maxAttempts/nextAt 三字段点名（绝对时刻律——nextAt 是 Unix 毫秒非 tick）', () => {
    expect(retryStart).toMatchObject({ type: 'retry_wait_start', attempt: 2, maxAttempts: 3 });
    expect(typeof (retryStart as { nextAt: number }).nextAt).toBe('number');
  });

  it('retry_wait_end 在册：outcome 三值闭集（resumed/aborted/exhausted）', () => {
    const outcomes = ['resumed', 'aborted', 'exhausted'] as const;
    for (const outcome of outcomes) {
      const ev: AgentEvent = { type: 'retry_wait_end', outcome };
      expect(ev).toMatchObject({ type: 'retry_wait_end', outcome });
    }
    expect(retryEnd).toMatchObject({ type: 'retry_wait_end', outcome: 'resumed' });
  });

  it('无 agent_retry 名（E-0 定名消歧锁——两名并存词汇门禁必炸）', () => {
    // 联合面穷举成员名（模块级清单——与源码联合机械联动，见「联合成员闭集」锁）
    const knownTypes: readonly string[] = KNOWN_AGENT_EVENT_TYPES;
    expect(knownTypes).not.toContain('agent_retry');
    expect(knownTypes).toContain('retry_wait_start');
    expect(knownTypes).toContain('retry_wait_end');
  });

  it('durable 零新词红线：活体重试词不入 durable 词汇注册表', () => {
    for (const word of ['retry_wait_start', 'retry_wait_end', 'context_usage']) {
      expect([...CORE_EVENT_TYPE_NAMES], `活体词 ${word} 不得泄入 durable 注册表`).not.toContain(word);
    }
  });

  it('agent_end 载荷扩：durationMs/usage/cost 可选带出形（A-3——在场必用、缺席零迁移）', () => {
    // 缺席形：既有 10 型调用位零迁移（不携带新字段即合法）
    const bare: AgentEvent = { type: 'agent_end', status: 'completed' };
    expect(bare).toMatchObject({ type: 'agent_end', status: 'completed' });
    // 在场形：run 累计值三件（durationMs 毫秒数 / usage 用量 / cost 货币额）
    const enriched: AgentEvent = {
      type: 'agent_end',
      status: 'completed',
      durationMs: 90_000,
      usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3 },
      cost: { total: 0.01, currency: 'USD' },
    };
    expect(enriched).toMatchObject({ durationMs: 90_000, cost: { currency: 'USD' } });
  });
});

describe('AgentEvent 活体词汇（E-4 落码批——上下文占用单发型）', () => {
  /** 样例构造（编译面即词汇锁——联合外成员名 tsc 红） */
  const full: AgentEvent = { type: 'context_usage', usedTokens: 12_000, maxTokens: 1_000_000 };
  const bare: AgentEvent = { type: 'context_usage' };

  it('context_usage 在册：usedTokens/maxTokens 双可选（缺席 = 未知不显示——codex 语义）', () => {
    expect(full).toMatchObject({ type: 'context_usage', usedTokens: 12_000, maxTokens: 1_000_000 });
    // 双缺席形合法（零账/目录缺席——事件本体恒发、载荷各自可选）
    expect(bare).toMatchObject({ type: 'context_usage' });
    expect(Object.hasOwn(bare, 'usedTokens')).toBe(false);
    expect(Object.hasOwn(bare, 'maxTokens')).toBe(false);
  });
});

describe('AgentEvent 活体词汇（04 §2 2026-12-03 ACP 挂账清零批丁③——守门放行型）', () => {
  it('tool_execution_admitted 在册（编译期词汇锁——运行期零断言面）：携 toolCallId；缺字段 / 多余字段 / 未知成员名 tsc 即红', () => {
    const admitted: AgentEvent = { type: 'tool_execution_admitted', toolCallId: 'call-1' };
    // @ts-expect-error 缺 toolCallId 不属联合
    const missingField: AgentEvent = { type: 'tool_execution_admitted' };
    // @ts-expect-error 多余字段不属联合（判别联合字面量余属性检查）
    const extraField: AgentEvent = { type: 'tool_execution_admitted', toolCallId: 'c', extra: 1 };
    // @ts-expect-error 未知事件名不属联合
    const unknownType: AgentEvent = { type: 'tool_execution_admitted_v2', toolCallId: 'c' };
    void admitted;
    void missingField;
    void extraField;
    void unknownType;
  });

  it('联合成员闭集（机械联动——落码冷读清偿）：agent-events.ts 源码联合的成员名集 == 词汇清单（新词入册漏登清单即红）', () => {
    const source = readFileSync(fileURLToPath(new URL('./agent-events.ts', import.meta.url)), 'utf8');
    const unionStart = source.indexOf('export type AgentEvent =');
    expect(unionStart, '联合声明位缺席（源码结构漂移——本锁须随更）').toBeGreaterThan(-1);
    // 联合以缩进的 `};` 收尾（不是顶格 `;` 也不是顶格 `};`——首版以 '\n;' 找终点恒 -1、切片到
    // 文件尾，只因后方无 type 字面才绿；落码冷读二轮坐实）
    const unionTail = source.slice(unionStart).match(/\n[ \t]*\};/);
    expect(unionTail, '联合终点缺席（源码结构漂移——本锁须随更）').not.toBeNull();
    const unionEnd = unionStart + unionTail!.index!;
    const members = [...source.slice(unionStart, unionEnd).matchAll(/type:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(members.length).toBeGreaterThan(0); // 解析面自检锚
    expect([...members].sort()).toEqual([...KNOWN_AGENT_EVENT_TYPES].sort());
  });

  it('durable 零新词红线：守门放行词不入 durable 词汇注册表（纯活体——与 retry_wait_* 同红线）', () => {
    expect([...CORE_EVENT_TYPE_NAMES], '活体词 tool_execution_admitted 不得泄入 durable 注册表').not.toContain(
      'tool_execution_admitted',
    );
  });
});

describe('AgentEvent 活体词汇（04 §2 2026-12-09 上下文压缩进度呈现批注——压缩进度单发型）', () => {
  /** 样例构造（编译面即词汇锁——联合外成员名 tsc 红） */
  const planning: AgentEvent = { type: 'compaction_progress', stage: 'planning', startedAt: 1_767_000_000_000 };
  const increment: AgentEvent = {
    type: 'compaction_progress',
    stage: 'summarizing',
    startedAt: 1_767_000_000_000,
    occludedMessages: 4,
    occludedChars: 900,
    generatedChars: 300,
    targetChars: 2_000,
  };
  const done: AgentEvent = {
    type: 'compaction_progress',
    stage: 'done',
    startedAt: 1_767_000_000_000,
    occludedMessages: 4,
    occludedChars: 900,
    tokensBefore: 205_000,
    tokensAfter: 81_200,
  };

  it('compaction_progress 在册：stage 闭集五值（planning / summarizing / writing / done / deferred——前三执行阶段、后二终帧）', () => {
    for (const stage of ['planning', 'summarizing', 'writing', 'done', 'deferred'] as const) {
      const ev: AgentEvent = { type: 'compaction_progress', stage, startedAt: 1 };
      expect(ev).toMatchObject({ type: 'compaction_progress', stage });
    }
    expect(planning).toMatchObject({ type: 'compaction_progress', stage: 'planning' });
  });

  it('载荷可选性：startedAt 必携、其余六位各自可选（缺席缩位——阶段帧不携产出两位、deferred 不携前后估算）', () => {
    // 阶段帧最小形：只携 stage + startedAt
    expect(Object.keys(planning).sort()).toEqual(['stage', 'startedAt', 'type']);
    // 增量帧：产出两位成对在场
    expect(increment).toMatchObject({ generatedChars: 300, targetChars: 2_000 });
    expect(Object.hasOwn(increment, 'tokensBefore')).toBe(false);
    // 终帧 done：前后估算两位在场、产出两位缺席
    expect(done).toMatchObject({ tokensBefore: 205_000, tokensAfter: 81_200 });
    expect(Object.hasOwn(done, 'generatedChars')).toBe(false);
    expect(Object.hasOwn(done, 'targetChars')).toBe(false);
  });

  it('编译期词汇锁（运行期零断言面）：缺 stage / 缺 startedAt / 闭集外 stage / 多余字段 / 未知成员名 tsc 即红', () => {
    // @ts-expect-error 缺 stage 不属联合
    const missingStage: AgentEvent = { type: 'compaction_progress', startedAt: 1 };
    // @ts-expect-error 缺 startedAt 不属联合（各帧必携——绝对时刻律）
    const missingStartedAt: AgentEvent = { type: 'compaction_progress', stage: 'planning' };
    // @ts-expect-error 闭集外 stage 不属联合
    const unknownStage: AgentEvent = { type: 'compaction_progress', stage: 'failed', startedAt: 1 };
    // @ts-expect-error 多余字段不属联合（判别联合字面量余属性检查）
    const extraField: AgentEvent = { type: 'compaction_progress', stage: 'done', startedAt: 1, extra: 1 };
    // @ts-expect-error 未知事件名不属联合
    const unknownType: AgentEvent = { type: 'compaction_progress_v2', stage: 'done', startedAt: 1 };
    void missingStage;
    void missingStartedAt;
    void unknownStage;
    void extraField;
    void unknownType;
  });

  it('durable 零新词红线（护栏——修前修后恒绿）：压缩进度词不入 durable 词汇注册表（纯活体——compaction/* 五词零增零改）', () => {
    expect([...CORE_EVENT_TYPE_NAMES], '活体词 compaction_progress 不得泄入 durable 注册表').not.toContain(
      'compaction_progress',
    );
  });
});

describe('AgentEvent 载荷扩（①A finish gate——agent_end.finishGate）', () => {
  it('三套闭集常量精准锁：五检查 / 三收口态 / 四证据锚型（防死值与第五型混入）', () => {
    expect(FINISH_CHECK_NAMES).toEqual([
      'inflight-jobs',
      'undelivered-settled',
      'claims-observation',
      'closure-words',
      'goal-open',
    ]);
    expect(CLOSURE_WORD_STATUSES).toEqual(['confirmed', 'ruled_out', 'open_proof_gap']);
    expect(FINISH_EVIDENCE_KINDS).toEqual(['tool', 'file', 'cmd', 'job']);
  });

  it('agent_end.finishGate 可选带出：禁用骨架形（checks 为空、无 warn、无 error）与异常诊断形均合法', () => {
    const disabledReport: FinishGateReport = {
      enabled: false,
      instructionInjected: false,
      checks: [],
      inFlightJobs: [],
      undelivered: [],
      closure: [],
      gaps: [],
    };
    const endDisabled: AgentEvent = { type: 'agent_end', status: 'completed', finishGate: disabledReport };
    expect(endDisabled).toMatchObject({
      type: 'agent_end',
      status: 'completed',
      finishGate: { enabled: false, checks: [] },
    });
    expect(Object.hasOwn(disabledReport, 'error')).toBe(false);

    const erroredReport: FinishGateReport = {
      enabled: true,
      instructionInjected: true,
      checks: [],
      inFlightJobs: [],
      undelivered: [],
      closure: [],
      gaps: [],
      error: '观测源超时',
    };
    const endErrored: AgentEvent = { type: 'agent_end', status: 'completed', finishGate: erroredReport };
    expect(endErrored).toMatchObject({ status: 'completed', finishGate: { error: '观测源超时' } });
  });

  it('formatFinishGateGapSummary：仅对 error 与 warn 级缺口出单行摘要，禁用态与纯 info 返 null', () => {
    expect(formatFinishGateGapSummary(undefined)).toBeNull();
    expect(
      formatFinishGateGapSummary({
        enabled: false,
        instructionInjected: false,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [{ check: 'closure-words', severity: 'warn', message: '禁用态不展示' }],
      }),
    ).toBeNull();
    expect(
      formatFinishGateGapSummary({
        enabled: true,
        instructionInjected: false,
        checks: [{ name: 'closure-words', status: 'info' }],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [{ check: 'closure-words', severity: 'info', message: '仅提示' }],
      }),
    ).toBeNull();
    expect(
      formatFinishGateGapSummary({
        enabled: true,
        instructionInjected: true,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [
          { check: 'inflight-jobs', severity: 'warn', message: '仍有 1 个后台任务正在运行' },
          { check: 'goal-open', severity: 'warn', message: '活跃目标尚有 2 项未完成' },
          { check: 'closure-words', severity: 'warn', message: '缺少收口词行' },
        ],
      }),
    ).toBe('⚠ 收口核对发现 3 项缺口：仍有 1 个后台任务正在运行；活跃目标尚有 2 项未完成（另有 1 项）');
    expect(
      formatFinishGateGapSummary({
        enabled: true,
        instructionInjected: false,
        checks: [],
        inFlightJobs: [],
        undelivered: [],
        closure: [],
        gaps: [],
        error: '读表失败\n次行详情',
      }),
    ).toBe('⚠ 收口核对执行异常（已保留完成状态）：读表失败 次行详情');
  });

  it('durable 零新词红线：finishGate 活体载荷扩不新增 durable 核心事件词', () => {
    for (const word of ['finish_gate', 'finish/gate', 'agent_end']) {
      expect([...CORE_EVENT_TYPE_NAMES]).not.toContain(word);
    }
  });
});
