/**
 * 会话维视图服务测试（03 §10.8 会话维扩展——e-2 观测腿）。
 *
 * 纯逻辑层：假 deps 内存实现（零真库零挂钟），四数据面 + 尾条推导映射
 * 全分支 + 树判定 fail-closed + 查询帽值锁（03 §10.8 e-2 定形注的回归
 * 锁载体——帽值/映射表变更先改规范再改本测试）。粗状态读法自 2026-12-06 起
 * 为「状态由状态决定词定档」一般形（03 §10.8 obs-b 例外注行尾批注④——文末组：中性事件
 * 同集真值表 / 决定行 / 上下文行 / 窗尽兜底 / 读耗 / 段内序无关 / 分叉子会话 / 段读行数）；
 * 「run 收场后落账的尾事件」组（llm/retry 终相 / approval/decided）是其特例。唯一例外：
 * 该组的崩溃逃逸与工具超时两例走真 driver + 真 wireSessionApproval
 * （半真栈——durable 序事实只能由真落账序给出）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { CORE_EVENT_TYPE_NAMES } from '../../src/contracts/index.js';
import type { SessionEvent } from '../../src/contracts/index.js';
import { isInterTurnEvent, recoverClosers } from '../../src/session/index.js';
import { createSessionView } from './session-view.js';
import type { ObsLiveSessionInfo, ObsSessionRow, SessionViewDeps } from './types.js';
// —— 崩溃逃逸锁（半真栈）装配件：真 driver + 真 wireSessionApproval（测试件豁免模块边——
// 用例证据只计产码 import；mock 只停 streamFn 注入位——组合根口径同 driver.test.ts）——
import type { AgentEvent } from '../../src/agent/index.js';
import type {
  AgentTool,
  AssistantMessage,
  AssistantStream,
  AssistantStreamEvent,
  LlmContext,
  Message,
  StreamFn,
  StreamFnOptions,
  TextContent,
  ToolDefinition,
} from '../../src/contracts/index.js';
import { isStandardMessage, TOOL_EVENT_NAMES } from '../../src/contracts/index.js';
import { EventDispatch, Scope } from '../../src/context/index.js';
import { SessionLog } from '../../src/session/index.js';
import {
  appendSessionNotice,
  ConversationDriver,
  SessionManager,
  wireSessionApproval,
} from '../../src/conversation/index.js';
import type { DriverFactory } from '../../src/conversation/index.js';
import {
  ephemeralSecretKey,
  Persistence,
  SESSION_ARCHIVE_MIGRATION,
  SESSION_ARCHIVED_AT_MIGRATION,
} from '../../src/persist/index.js';
import { createToolPipeline, toAgentTool } from '../../src/tools/index.js';

/** 内存假 deps 构造（queryEvents 语义对齐 store：fromSeq/toSeq 含边界、升序 limit） */
function fakeDeps(init?: {
  sessions?: readonly ObsSessionRow[];
  events?: readonly { sessionId: string; event: SessionEvent }[];
  active?: readonly ObsLiveSessionInfo[];
  workspaceRoot?: () => string | undefined;
}): SessionViewDeps & { sessionsMap: Map<string, ObsSessionRow> } {
  const sessionsMap = new Map((init?.sessions ?? []).map((row) => [row.id, row]));
  const events = init?.events ?? [];
  return {
    sessionsMap,
    sessions: {
      getSessionRow: (sessionId) => sessionsMap.get(sessionId),
    },
    events: {
      queryEvents: (filter) => {
        let rows = events.filter((entry) => entry.sessionId === filter.sessionId);
        if (filter.types !== undefined && filter.types.length > 0) {
          rows = rows.filter((entry) => filter.types!.includes(entry.event.type));
        }
        if (filter.fromSeq !== undefined) {
          rows = rows.filter((entry) => entry.event.seq >= filter.fromSeq!);
        }
        if (filter.toSeq !== undefined) {
          rows = rows.filter((entry) => entry.event.seq <= filter.toSeq!);
        }
        rows = [...rows].sort((a, b) => a.event.seq - b.event.seq);
        const limit = Math.min(Math.max(1, filter.limit ?? 1000), 10_000);
        return { events: rows.slice(0, limit).map((entry) => entry.event), nextCursor: null };
      },
    },
    liveSessions: {
      listActive: () => init?.active ?? [],
    },
    ...(init?.workspaceRoot !== undefined ? { workspaceRoot: init.workspaceRoot } : {}),
  };
}

/** 会话行速构 */
function row(overrides: Partial<ObsSessionRow> & { id: string }): ObsSessionRow {
  return {
    title: undefined,
    origin: 'conversation',
    parentId: undefined,
    updatedAt: 1_000,
    lastSeq: -1,
    ...overrides,
  };
}

/** 事件速构 */
function ev(type: string, seq: number, data: unknown = {}): SessionEvent {
  return { type, seq, time: seq * 10, data };
}

describe('尾条推导映射（03 §10.8 e-2 定形注单源——「状态决定词定档」一般形的尾条位读数）', () => {
  // 前一条是 turn/start@0（开 turn 内）：决定词按其映射、中性词回扫落到 turn/start → running
  it.each([
    ['turn/end', 'idle'],
    ['approval/asked', 'waiting-approval'],
    ['session/paused', 'paused'],
    ['turn/start', 'running'],
    ['user/message', 'running'],
    ['assistant/message', 'running'],
    ['tool/call', 'running'],
    ['tool/result', 'running'],
    ['request/header', 'running'],
    ['todo/write', 'running'],
    ['llm/usage', 'running'],
    ['gate/decision', 'running'],
    ['approval/decided', 'running'],
    ['custom/word', 'running'],
  ])('尾条 %s → %s', (tailType, expected) => {
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 3 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev(tailType, 3) },
      ],
    });
    expect(createSessionView(deps).trace('s1').live).toBe(expected);
  });

  it('turn/end 各 reason 全归 idle（粗状态不分终态细分档）', () => {
    for (const reason of ['completed', 'aborted', 'error', 'interrupted']) {
      const deps = fakeDeps({
        sessions: [row({ id: 's1', lastSeq: 1 })],
        events: [{ sessionId: 's1', event: ev('turn/end', 1, { reason }) }],
      });
      expect(createSessionView(deps).trace('s1').live).toBe('idle');
    }
  });

  it('u-3 停靠翻位：session/paused 尾条 → paused；唤醒消息落账（尾条翻位）→ running——恢复不设对称词的推导侧表达', () => {
    const parked = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('session/paused', 2, { reason: 'budget' }) },
      ],
    });
    expect(createSessionView(parked).trace('s1').live).toBe('paused');
    const woken = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 3 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('session/paused', 2, { reason: 'budget' }) },
        { sessionId: 's1', event: ev('user/message', 3, { source: 'budget-extended' }) },
      ],
    });
    expect(createSessionView(woken).trace('s1').live).toBe('running'); // 尾条翻位即恢复
  });

  it('obs-b 压缩族尾条回扫：skip/end 尾条 → 回扫前一条非压缩族事件定档（idle 仍 idle）——修前恒 running 误报', () => {
    // 场景写照：run 收场（turn/end）→ handleRunSettled → skip 落账成尾条
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('turn/end', 1, { reason: 'completed' }) },
        { sessionId: 's1', event: ev('compaction/skip', 2, { gate: 'cooldown' }) },
      ],
    });
    expect(createSessionView(deps).trace('s1').live).toBe('idle'); // 修前：尾条 skip → running（红）
    // 真压缩收尾同律：compaction/end 尾条回扫 turn/end → idle
    const compacted = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 3 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('turn/end', 1, { reason: 'completed' }) },
        { sessionId: 's1', event: ev('compaction/start', 2, { reason: 'threshold' }) },
        { sessionId: 's1', event: ev('compaction/end', 3, { reason: 'completed' }) },
      ],
    });
    expect(createSessionView(compacted).trace('s1').live).toBe('idle'); // 修前：尾条 end → running（红）
    // 真四件块形（多区间单块压缩——摘要载体居 compaction/start 与 surface 之间；03 §10.8 obs-b
    // 例外注行尾批注①）：载体属压缩块结构事件，回扫越过 → turn/end → idle
    // （修前：回扫止于载体 → running）
    const fourPiece = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 5 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('turn/end', 1, { reason: 'completed' }) },
        { sessionId: 's1', event: ev('compaction/start', 2, { reason: 'threshold' }) },
        { sessionId: 's1', event: ev('user/message', 3, { content: '摘要', source: 'compaction' }) },
        { sessionId: 's1', event: ev('compaction/surface', 4, { summarySeq: 3 }) },
        { sessionId: 's1', event: ev('compaction/end', 5, { reason: 'completed' }) },
      ],
    });
    expect(createSessionView(fourPiece).trace('s1').live).toBe('idle');
  });

  it('obs-b 回扫按映射定档非恒 idle：skip 尾条回扫 approval/asked → waiting-approval；paused 不受例外影响', () => {
    const asked = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events: [
        { sessionId: 's1', event: ev('approval/asked', 1, {}) },
        { sessionId: 's1', event: ev('compaction/skip', 2, { gate: 'pending' }) },
      ],
    });
    expect(createSessionView(asked).trace('s1').live).toBe('waiting-approval');
    // session/paused 非压缩族——例外不及（paused 档照旧）
    const parked = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events: [
        { sessionId: 's1', event: ev('turn/start', 0) },
        { sessionId: 's1', event: ev('session/paused', 2, { reason: 'budget' }) },
      ],
    });
    expect(createSessionView(parked).trace('s1').live).toBe('paused');
    // 防御兜底：全流皆压缩族（真实流不可能形）→ idle
    const allCompaction = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 1 })],
      events: [
        { sessionId: 's1', event: ev('compaction/start', 0, {}) },
        { sessionId: 's1', event: ev('compaction/skip', 1, { gate: 'cooldown' }) },
      ],
    });
    expect(createSessionView(allCompaction).trace('s1').live).toBe('idle');
  });

  it('零事件会话（lastSeq=-1）→ idle', () => {
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: -1 })],
      active: [{ sessionId: 's1', origin: 'trigger' }],
    });
    expect(createSessionView(deps).trace('s1').live).toBe('idle');
  });

  it('行缺席但进程内在管 → exists=true 且 idle（零事件新会话形）', () => {
    const deps = fakeDeps({ active: [{ sessionId: 'fresh', origin: 'delegation' }] });
    const trace = createSessionView(deps).trace('fresh');
    expect(trace.exists).toBe(true);
    expect(trace.live).toBe('idle');
  });
});

describe('listSessions', () => {
  it('进程内记录为锚 join durable 行元数据', () => {
    const deps = fakeDeps({
      sessions: [
        row({ id: 'a', title: '主线', origin: 'conversation', parentId: undefined, updatedAt: 42, lastSeq: 5 }),
      ],
      events: [
        { sessionId: 'a', event: ev('request/header', 0, { config: { model: 'model-x' }, reason: 'initial' }) },
        { sessionId: 'a', event: ev('request/header', 3, { config: { model: 'model-y' }, reason: 'change' }) },
      ],
      active: [{ sessionId: 'a', origin: 'conversation' }],
    });
    const [summary] = createSessionView(deps).listSessions();
    expect(summary).toMatchObject({
      id: 'a',
      title: '主线',
      origin: 'conversation',
      model: 'model-y', // 尾条 request/header 胜出
      updatedAt: 42,
      live: 'idle', // 尾条 turn/end 缺——lastSeq=5 但 events 里尾是 seq 3？不：lastSeq=5 无 seq5 事件 → 尾取 undefined → idle
    });
  });

  it('行缺席（零事件新会话）：origin 兜底进程内记录、updatedAt=0、model=undefined', () => {
    const deps = fakeDeps({ active: [{ sessionId: 'fresh', origin: 'trigger' }] });
    const [summary] = createSessionView(deps).listSessions();
    expect(summary).toMatchObject({ id: 'fresh', origin: 'trigger', title: undefined, model: undefined, updatedAt: 0 });
  });

  it('进程内清单帽 100（第 101 条起不列）', () => {
    const active = Array.from({ length: 150 }, (_, i) => ({ sessionId: `s${i}`, origin: 'conversation' }));
    const deps = fakeDeps({ active });
    expect(createSessionView(deps).listSessions()).toHaveLength(100);
  });
});

describe('model 尾查（最后一条 request/header 单源——尾读道）', () => {
  /** request/header 事件速构（model=undefined 时落无 config 载荷形——防御读取面） */
  const header = (seq: number, model: string | undefined): SessionEvent =>
    ev('request/header', seq, model === undefined ? { reason: 'change' } : { config: { model }, reason: 'change' });

  it('超 100 条 request/header 长会话：model 列取真·最后一条 header（修前头窗冻结第 100 条旧值）', () => {
    const events: { sessionId: string; event: SessionEvent }[] = [];
    // 头窗恰装满：前 100 条 header 全 model-a（修前冻结源）
    for (let seq = 0; seq < 100; seq += 1) events.push({ sessionId: 's1', event: header(seq, 'model-a') });
    // 第 101..105 条落窗外：model-b（真·最后一条 = seq 104）
    for (let seq = 100; seq < 105; seq += 1) events.push({ sessionId: 's1', event: header(seq, 'model-b') });
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 104 })],
      events,
      active: [{ sessionId: 's1', origin: 'conversation' }],
    });
    // 修前红：types 过滤 SQL 侧生效 + LIMIT 100 升序 → 取到的是前 100 条 → model-a
    expect(createSessionView(deps).listSessions()[0]!.model).toBe('model-b');
  });

  it('最后一条 header 落中段（距会话尾数百事件）仍被取到——seq 域定位全程精确，非尾窗近似', () => {
    const events: { sessionId: string; event: SessionEvent }[] = [];
    for (let seq = 0; seq < 100; seq += 1) events.push({ sessionId: 's1', event: header(seq, 'model-a') });
    for (let seq = 100; seq < 150; seq += 1) events.push({ sessionId: 's1', event: ev('tool/call', seq) });
    events.push({ sessionId: 's1', event: header(150, 'model-c') }); // 真·最后一条距尾 400 条
    for (let seq = 151; seq <= 550; seq += 1) events.push({ sessionId: 's1', event: ev('tool/result', seq) });
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 550 })],
      events,
      active: [{ sessionId: 's1', origin: 'conversation' }],
    });
    // 修前红：头窗前 100 条 → model-a；尾窗近似形修法也会 miss（最后一条距尾 400+）
    expect(createSessionView(deps).listSessions()[0]!.model).toBe('model-c');
  });

  it('无 request/header 的会话 → model=undefined（存在性快路径，一探测即返）', () => {
    const events = [0, 1, 2].map((seq) => ({ sessionId: 's1', event: ev('user/message', seq) }));
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events,
      active: [{ sessionId: 's1', origin: 'conversation' }],
    });
    expect(createSessionView(deps).listSessions()[0]!.model).toBeUndefined();
  });

  it('尾条 header 坏 model（无 config 载荷/空串）向下续搜前一条有效值——防御读取语义不回归', () => {
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 2 })],
      events: [
        { sessionId: 's1', event: header(0, 'model-a') },
        { sessionId: 's1', event: header(1, undefined) }, // 无 config 载荷
        { sessionId: 's1', event: header(2, '') }, // 空串 model
      ],
      active: [{ sessionId: 's1', origin: 'conversation' }],
    });
    expect(createSessionView(deps).listSessions()[0]!.model).toBe('model-a');
  });
});

describe('readTail 尾窗', () => {
  it('从 lastSeq 起回数缺省 50 条、升序', () => {
    const events = Array.from({ length: 80 }, (_, i) => ({
      sessionId: 's1',
      event: ev(i === 79 ? 'turn/end' : 'tool/call', i),
    }));
    const deps = fakeDeps({ sessions: [row({ id: 's1', lastSeq: 79 })], events });
    const window = createSessionView(deps).readTail('s1');
    expect(window.exists).toBe(true);
    expect(window.items).toHaveLength(50);
    expect(window.items[0]!.seq).toBe(30); // 79 - 50 + 1
    expect(window.items[49]!.seq).toBe(79);
  });

  it('limit 越硬帽 200 截到帽', () => {
    const events = Array.from({ length: 300 }, (_, i) => ({ sessionId: 's1', event: ev('tool/call', i) }));
    const deps = fakeDeps({ sessions: [row({ id: 's1', lastSeq: 299 })], events });
    expect(createSessionView(deps).readTail('s1', { limit: 999 }).items).toHaveLength(200);
  });

  it('目标双缺席（无行无进程内）→ exists=false 空窗——「查无此档」不冒充「空档案」', () => {
    const deps = fakeDeps();
    expect(createSessionView(deps).readTail('ghost')).toEqual({ exists: false, items: [] });
  });

  it('摘要事件型感知提取：文本截断 200 字符、name 优先、JSON 兜底', () => {
    const long = 'x'.repeat(500);
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: 3 })],
      events: [
        { sessionId: 's1', event: ev('user/message', 0, { content: long }) },
        { sessionId: 's1', event: ev('tool/call', 1, { name: 'fs_read' }) },
        { sessionId: 's1', event: ev('turn/end', 2, { reason: 'completed' }) },
        { sessionId: 's1', event: ev('custom/x', 3, { odd: { nested: true } }) },
      ],
    });
    const items = createSessionView(deps).readTail('s1', { limit: 4 }).items;
    expect(items[0]!.summary).toBe(`${'x'.repeat(200)}…`);
    expect(items[1]!.summary).toBe('name=fs_read');
    expect(items[2]!.summary).toBe('reason=completed');
    expect(items[3]!.summary).toContain('nested');
  });
});

describe('trace 在飞进行态', () => {
  it('尾窗定值 20；call/result 配对收敛——未闭合 tool/call 呈报在飞', () => {
    const events: { sessionId: string; event: SessionEvent }[] = [];
    for (let i = 0; i < 25; i += 1) {
      events.push({ sessionId: 's1', event: ev('assistant/message', i, {}) });
    }
    events.push({ sessionId: 's1', event: ev('tool/call', 25, { toolCallId: 't1', name: 'fs_read' }) });
    events.push({ sessionId: 's1', event: ev('tool/result', 26, { toolCallId: 't1' }) });
    events.push({ sessionId: 's1', event: ev('tool/call', 27, { toolCallId: 't2', name: 'bash' }) });
    const deps = fakeDeps({ sessions: [row({ id: 's1', lastSeq: 27 })], events });
    const report = createSessionView(deps).trace('s1');
    expect(report.recent).toHaveLength(20); // 8..27
    expect(report.recent[0]!.seq).toBe(8);
    expect(report.inflightTools).toEqual(['bash']); // t2 未闭合
    expect(report.live).toBe('running');
  });
});

describe('selfStatus 自身坐标', () => {
  it('id/origin/parentId/workspaceRoot/live/model 全列', () => {
    const deps = fakeDeps({
      sessions: [row({ id: 'me', origin: 'delegation', parentId: 'root', lastSeq: 1 })],
      events: [
        { sessionId: 'me', event: ev('request/header', 0, { config: { model: 'm-1' }, reason: 'initial' }) },
        { sessionId: 'me', event: ev('turn/start', 1) },
      ],
      active: [{ sessionId: 'me', origin: 'delegation' }],
      workspaceRoot: () => '/work/root',
    });
    expect(createSessionView(deps).selfStatus('me')).toEqual({
      sessionId: 'me',
      origin: 'delegation',
      parentId: 'root',
      workspaceRoot: '/work/root',
      live: 'running',
      model: 'm-1',
    });
  });

  it('无 workspaceRoot 注入 → undefined；行缺席 origin 兜底进程内', () => {
    const deps = fakeDeps({ active: [{ sessionId: 'me', origin: 'fork' }] });
    const status = createSessionView(deps).selfStatus('me');
    expect(status.workspaceRoot).toBeUndefined();
    expect(status.origin).toBe('fork');
  });
});

describe('isSameTree 树内判定（parent_id 链同根单源）', () => {
  /** 三会话小树：root ← child ← grand；他树 other-root ← other-child */
  function treeDeps(): ReturnType<typeof fakeDeps> {
    return fakeDeps({
      sessions: [
        row({ id: 'root' }),
        row({ id: 'child', parentId: 'root' }),
        row({ id: 'grand', parentId: 'child' }),
        row({ id: 'other-root' }),
        row({ id: 'other-child', parentId: 'other-root' }),
      ],
    });
  }

  it('同 id 特例（self 天然含）', () => {
    expect(createSessionView(treeDeps()).isSameTree('child', 'child')).toBe(true);
  });

  it('同根父子链与兄弟子树皆同树', () => {
    const view = createSessionView(treeDeps());
    expect(view.isSameTree('grand', 'root')).toBe(true); // 祖先方向
    expect(view.isSameTree('root', 'grand')).toBe(true); // 对称
    expect(view.isSameTree('grand', 'child')).toBe(true);
    expect(view.isSameTree('child', 'other-root')).toBe(false); // 跨根
    expect(view.isSameTree('grand', 'other-child')).toBe(false);
  });

  it('链中段行缺席 → 不可判 = false（fail-closed 跨树）', () => {
    const deps = treeDeps();
    deps.sessionsMap.delete('child'); // grand 的父链断
    expect(createSessionView(deps).isSameTree('grand', 'root')).toBe(false);
  });

  it('行缺席的一侧 → false', () => {
    expect(createSessionView(treeDeps()).isSameTree('ghost', 'root')).toBe(false);
  });

  it('超帽深 64 → 不可判 = false', () => {
    const sessions: ObsSessionRow[] = [];
    for (let i = 0; i <= 70; i += 1) {
      sessions.push(row({ id: `n${i}`, parentId: i === 0 ? undefined : `n${i - 1}` }));
    }
    const deps = fakeDeps({ sessions });
    expect(createSessionView(deps).isSameTree('n70', 'n0')).toBe(false); // 链长 71 超帽
    expect(createSessionView(deps).isSameTree('n63', 'n0')).toBe(true); // 链长 64 恰在帽内
  });

  it('环链（脏数据）→ 超帽收场不吊死', () => {
    const deps = fakeDeps({
      sessions: [row({ id: 'a', parentId: 'b' }), row({ id: 'b', parentId: 'a' })],
    });
    expect(createSessionView(deps).isSameTree('a', 'b')).toBe(false);
  });
});

/**
 * run 收场后落账的尾事件（03 §10.8 obs-b 例外注行尾批注④——「状态由状态决定词定档」一般形的特例，
 * 读数全部归一般形覆盖——本组保留为特例锁，一般形锁见下一组）：「回合内事件一律 running」的旧读法与
 * durable 落账序不符的两形——
 *  (i) `llm/retry` 终相（phase = aborted / exhausted）落在失败尝试的 `turn/end` 之后、run 已收场
 *      （driver.ts runTurns 各腿 break 位：达帽 / 退避中被打断 / 钩子 stop / 溢出自救未成 / 刷新后
 *      再 401），属中性事件——回扫越过落到 `turn/end` → idle；`scheduled` 相 = 退避窗在飞（窗未闭），
 *      维持 running。落账序注（真栈读数——非「终相其下即 turn/end」单形）：aborted 紧邻其前的是
 *      **同一次尝试的 scheduled**（退避中被取消——scheduled 先落、aborted 后落），溢出腿 failed 形
 *      两相位之间还夹自救块的审计词——故「其后只隔审计词、且自尾回扫至今见过终相」的 scheduled
 *      同属已闭窗，一并越过。
 *  (ii) 收口位结算词 `approval/decided`：runTurns finally 先补偿 `turn/end{error}`（agent_end 安全网）
 *      后才 settleApprovals → 悬挂 ask 全链无答落 `decided{unavailable,timeout}`。尾条为
 *      approval/decided 时回扫：中性越过——其前 turn/end → idle；session/paused → paused；
 *      否则（回合内形——其前是仅回合内词）→ running。工具超时后悬挂审批问是同一 durable 序形的
 *      生产可达路（见本组真工具管道一例）。
 * durable 序事实的生产者锁在 driver 侧（driver.test.ts「turn 级 auto-retry」族 / approval-wiring
 * 「收口」组）；本组只锁读法。修前红锚见各例尾注。
 */
describe('run 收场后落账的尾事件（规则 ④ 特例——llm/retry 终相 / approval/decided）', () => {
  /** 词元组（[type, data]） */
  type Word = readonly [string, unknown];
  /** 词序速构：按给定序落 seq 0..n−1 → obs 读面粗状态 */
  const liveOfWords = (...words: readonly Word[]): string => {
    const events = words.map(([type, data], seq) => ev(type, seq, data));
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: events.length - 1 })],
      events: events.map((event) => ({ sessionId: 's1', event })),
    });
    return createSessionView(deps).trace('s1').live;
  };
  /** 失败尝试的 turn 闭合（错误 assistant 已结算） */
  const END_ERROR: Word = ['turn/end', { reason: 'error' }];
  /** 宿主桥接计量笔（run 结算后转抄——压尾形） */
  const USAGE: Word = [
    'llm/usage',
    { callId: 'run:s1:3', model: 'm', usage: { input: 1, output: 1 }, priority: 'foreground' },
  ];
  /** 宿主 transient 腿两相位（scheduled 带 decidedBy=host；exhausted 不携 reason） */
  const SCHEDULED: Word = ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'scheduled', decidedBy: 'host' }];
  const ABORTED: Word = ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'aborted' }];
  const EXHAUSTED: Word = ['llm/retry', { attempt: 1, maxAttempts: 1, delayMs: 0, phase: 'exhausted' }];
  /** 审批对两腿（全链无答形——settlePending 收口） */
  const ASKED: Word = ['approval/asked', { approvalId: 'ap-1', summary: '写 x' }];
  const DECIDED_UNAVAILABLE: Word = [
    'approval/decided',
    { approvalId: 'ap-1', decision: 'unavailable', source: 'timeout' },
  ];
  /** 崩溃逃逸形的 durable 全序（真 driver 落账序同形——见本组末例）：悬挂 ask 的调用 A 在批内、turn 闭合、decided 收口 */
  const CRASH_ESCAPE: readonly Word[] = [
    ['turn/start', {}],
    ['assistant/message', {}],
    ['tool/call', { toolCallId: 'a', name: 'probe_ask', arguments: '{}' }],
    ['tool/call', { toolCallId: 'b', name: 'probe_plain', arguments: '{}' }],
    ASKED,
    END_ERROR,
    DECIDED_UNAVAILABLE,
  ];

  it.each([
    ['宿主 transient 腿达帽', { attempt: 1, maxAttempts: 1, delayMs: 0, phase: 'exhausted', errorMessage: 'x' }],
    ['钩子 stop', { attempt: 0, maxAttempts: 3, delayMs: 0, phase: 'exhausted', reason: 'hook-stop' }],
    [
      '钩子 retry 达帽',
      { attempt: 2, maxAttempts: 2, delayMs: 0, phase: 'exhausted', reason: 'hook', decidedBy: 'hook' },
    ],
    [
      '溢出自救未成',
      { attempt: 1, maxAttempts: 3, delayMs: 0, phase: 'exhausted', reason: 'overflow', rescue: 'nothing' },
    ],
    [
      '刷新后再 401',
      { attempt: 1, maxAttempts: 3, delayMs: 0, phase: 'exhausted', reason: 'auth-refresh', decidedBy: 'host' },
    ],
  ])('llm/retry{exhausted} 尾（%s）→ 回扫落到 turn/end → idle（修前红：running）', (_label, data) => {
    expect(liveOfWords(['turn/start', {}], END_ERROR, ['llm/retry', data])).toBe('idle');
  });

  it('exhausted 尾压 run 收场后的审计词（宿主桥接 llm/usage ×N / 压缩 skip）→ idle（修前红：running）', () => {
    expect(liveOfWords(['turn/start', {}], END_ERROR, EXHAUSTED, USAGE, USAGE, USAGE)).toBe('idle');
    expect(liveOfWords(['turn/start', {}], END_ERROR, EXHAUSTED, ['compaction/skip', { gate: 'cooldown' }])).toBe(
      'idle',
    );
  });

  /** aborted 两形（真栈落账序：driver.ts 退避中取消位——scheduled 先落、aborted 后落） */
  const abortedForms: ReadonlyArray<readonly [string, Word, Word]> = [
    ['transient 退避中被打断', ABORTED, SCHEDULED],
    [
      '刷新腿退避中被打断',
      ['llm/retry', { attempt: 1, maxAttempts: 3, phase: 'aborted', reason: 'auth-refresh', decidedBy: 'host' }],
      ['llm/retry', { attempt: 1, maxAttempts: 3, phase: 'scheduled', reason: 'auth-refresh', decidedBy: 'host' }],
    ],
  ];
  it.each(abortedForms)(
    'llm/retry{aborted} 尾（%s）——其前紧邻同次尝试的 scheduled：已闭窗两相位一并越过 → idle（修前红：running）',
    (_label, aborted, scheduled) => {
      expect(liveOfWords(['turn/start', {}], END_ERROR, scheduled, aborted)).toBe('idle');
      // 桥接计量笔压尾同理（真栈序：turn/end → scheduled → aborted → llm/usage）
      expect(liveOfWords(['turn/start', {}], END_ERROR, scheduled, aborted, USAGE)).toBe('idle');
    },
  );

  it('溢出腿 failed 形：scheduled 与 exhausted 之间夹自救块审计词 → 整段越过落到 turn/end → idle（修前红：回扫止于 scheduled → running）', () => {
    expect(
      liveOfWords(
        ['turn/start', {}],
        END_ERROR,
        ['llm/retry', { attempt: 1, maxAttempts: 3, phase: 'scheduled', reason: 'overflow' }],
        USAGE,
        ['compaction/start', { reason: 'overflow', willRetry: false }],
        ['compaction/end', { reason: 'failed' }],
        [
          'llm/retry',
          { attempt: 1, maxAttempts: 3, delayMs: 0, phase: 'exhausted', reason: 'overflow', rescue: 'failed' },
        ],
      ),
    ).toBe('idle');
  });

  it('scheduled 相维持 running：退避窗在飞（尾 = scheduled 或其上压审计词）；终相之后新 run 起跑 → running（不变锁）', () => {
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED)).toBe('running'); // 退避窗在飞
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED, USAGE)).toBe('running'); // 窗内只落审计词
    // 终相落账后新 run：种子先落（尾 = user/message）或已起跑（尾 = turn/start）
    expect(liveOfWords(['turn/start', {}], END_ERROR, EXHAUSTED, ['user/message', { content: '再问' }])).toBe(
      'running',
    );
    expect(liveOfWords(['turn/start', {}], END_ERROR, EXHAUSTED, ['user/message', {}], ['turn/start', {}])).toBe(
      'running',
    );
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED, ABORTED, ['turn/start', {}])).toBe('running');
    // 已闭窗判定不跨 run：前窗已闭（aborted）、新 run 的窗开着（尾 = 新 scheduled 压审计词）
    expect(
      liveOfWords(
        ['turn/start', {}],
        END_ERROR,
        SCHEDULED,
        ABORTED,
        ['turn/start', {}],
        END_ERROR,
        ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'scheduled' }],
        USAGE,
      ),
    ).toBe('running');
  });

  it('崩溃逃逸形 turn/end → approval/decided{unavailable} → 回看命中 turn/end → idle（修前红：running）', () => {
    expect(liveOfWords(...CRASH_ESCAPE)).toBe('idle');
  });

  it('崩溃逃逸形回看越过审计词与已闭重试窗：decided 尾压 llm/usage / 其前夹 llm/usage / 其前是 aborted → idle（修前红：running）', () => {
    expect(liveOfWords(...CRASH_ESCAPE, USAGE)).toBe('idle');
    expect(liveOfWords(...CRASH_ESCAPE.slice(0, -1), USAGE, DECIDED_UNAVAILABLE)).toBe('idle');
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED, ABORTED, DECIDED_UNAVAILABLE)).toBe('idle');
  });

  it('结算词落在停靠词之后（结算拍 parkForBudget 先落 session/paused、settle 链微任务后落 decided）→ 回看命中停靠词 → paused（修前红：running）', () => {
    expect(
      liveOfWords(['turn/start', {}], END_ERROR, ['session/paused', { reason: 'budget' }], DECIDED_UNAVAILABLE),
    ).toBe('paused');
    // 对照：停靠词居尾（decided 未落）——既有 paused 映射不变
    expect(liveOfWords(['turn/start', {}], END_ERROR, ['session/paused', { reason: 'budget' }])).toBe('paused');
  });

  it('回合内形不变（decided 落在开 turn 内——其前是 asked 或批内词）：写链滞后窗 / headless / 放行后 / never 档单腿 → running（不变锁）', () => {
    expect(liveOfWords(['turn/start', {}], ASKED, DECIDED_UNAVAILABLE)).toBe('running'); // 尾恰 decided、turn 开
    expect(
      liveOfWords(
        ['turn/start', {}],
        ['assistant/message', {}],
        ['tool/call', { toolCallId: 'a', name: 'write', arguments: '{}' }],
        ASKED,
        DECIDED_UNAVAILABLE,
        ['gate/decision', { toolCallId: 'a', decision: 'block', reason: '无人应答' }],
        ['tool/result', { toolCallId: 'a', content: 'x', error: true }],
      ),
    ).toBe('running');
    expect(
      liveOfWords(
        ['turn/start', {}],
        ASKED,
        ['approval/decided', { approvalId: 'ap-1', decision: 'approve', source: 'user' }],
        ['gate/decision', { toolCallId: 'a', decision: 'mutate', reason: 'ok' }],
      ),
    ).toBe('running');
    expect(
      liveOfWords(
        ['turn/start', {}],
        ['approval/decided', { approvalId: 'ap-2', decision: 'reject', source: 'policy-never' }],
      ),
    ).toBe('running');
  });

  it('重启合成 closer 后翻 idle：开 turn 内的审批对之后合成孤儿 tool/result + turn/end{interrupted}（尾 = turn/end）', () => {
    expect(
      liveOfWords(
        ['turn/start', {}],
        ['tool/call', { toolCallId: 'a', name: 'write', arguments: '{}' }],
        ASKED,
        DECIDED_UNAVAILABLE,
        [
          'tool/result',
          { toolCallId: 'a', content: 'TOOL_OUTCOME_UNKNOWN: session recovered before completion', error: true },
        ],
        ['turn/end', { reason: 'interrupted' }],
      ),
    ).toBe('idle');
  });

  it('防御位：decided 之前只有审计事件直至日志起点 → 窗尽兜底 idle（与「窗内全中性 → idle」同律）', () => {
    expect(liveOfWords(['compaction/skip', { gate: 'cooldown' }], USAGE, DECIDED_UNAVAILABLE)).toBe('idle');
  });

  it('回扫防御帽计入重试终相：停靠词后 2,047 条审计事件（llm/usage 与 llm/retry{exhausted} 交替）→ paused；2,048 条 → 累计达帽兜底 idle（帽边界不变）', () => {
    const auditAt = (seq: number): Word =>
      seq % 2 === 0 ? USAGE : ['llm/retry', { attempt: 1, maxAttempts: 1, delayMs: 0, phase: 'exhausted' }];
    const build = (auditCount: number): Word[] => {
      const words: Word[] = [
        ['turn/start', {}],
        ['session/paused', { reason: 'budget' }],
      ];
      for (let i = 0; i < auditCount; i += 1) words.push(auditAt(words.length));
      return words;
    };
    expect(liveOfWords(...build(2_047))).toBe('paused');
    expect(liveOfWords(...build(2_048))).toBe('idle');
  });

  /**
   * 崩溃逃逸一例（半真栈）：真 ConversationDriver + 真 wireSessionApproval
   * （审批对落本会话日志、settlePending 经 settleApprovals 注入——conversation-stack 装配位同形）+
   * 真 tools-batch（read 段并发）。崩溃注入位 = 驱动 onEvent 外部汇在 B 调用的 tool_execution_start
   * 上同步抛（驱动文档语义：同步抛沿链传播）。生产装配下本形不可达（守门行在工具管道内
   * fail-closed、loop 级钩子生产未接线——03 §10.8 obs-b 例外注行尾批注④(ii)）；本例锁读法与
   * durable 序形。
   */
  function crashEscapeSession(): { driver: ConversationDriver; session: SessionLog } {
    const dispatch = new EventDispatch();
    const session = new SessionLog({ sessionId: 's-crash' });
    const wiring = wireSessionApproval({
      sessionId: session.sessionId,
      dispatch,
      session,
      askApproval: () => new Promise<never>(() => {}), // 呈现面不答
    });
    const text = (value: string): TextContent => ({ type: 'text', text: value });
    const tools: AgentTool[] = [
      {
        name: 'probe_ask',
        description: '测试工具 A——执行体内发审批问',
        parameters: { type: 'object' },
        effect: 'read',
        execute: async (toolCallId) => {
          await wiring.approval.ask({ summary: 'probe_ask 请求', toolName: 'probe_ask', toolCallId }); // 悬挂至 run 终态收口
          return { content: [text('asked')] };
        },
      },
      {
        name: 'probe_plain',
        description: '测试工具 B——平凡只读调用',
        parameters: { type: 'object' },
        effect: 'read',
        execute: async () => ({ content: [text('ok')] }),
      },
    ];
    const final: AssistantMessage = {
      role: 'assistant',
      content: [
        { type: 'toolCall', id: 'a', name: 'probe_ask', arguments: {} },
        { type: 'toolCall', id: 'b', name: 'probe_plain', arguments: {} },
      ],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'toolUse',
      timestamp: 0,
    };
    const passthrough = (m: import('../../src/contracts/index.js').AgentMessage): Message | null =>
      isStandardMessage(m) ? m : null;
    const streamFn: StreamFn = (_context: LlmContext, _options: StreamFnOptions): AssistantStream => ({
      async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
        yield { type: 'start', partial: final };
        yield { type: 'done', reason: 'stop', message: final };
      },
      result: async () => final,
    });
    const driver = new ConversationDriver({
      session,
      scope: Scope.createRoot(),
      dispatch,
      streamFn,
      convertToLlm: passthrough,
      model: 'test/model',
      tools,
      // 崩溃注入：B 调用起跑即抛（A 的审批问已落 asked 并悬挂）
      onEvent: (event: AgentEvent) => {
        if (event.type === 'tool_execution_start' && event.toolCallId === 'b') throw new Error('probe sink boom');
      },
      settleApprovals: wiring.settlePending,
      warn: () => {},
    });
    return { driver, session };
  }

  /**
   * 工具超时后悬挂审批问一例（半真栈·真工具管道）：审批问在工具执行体内（bash 升权同路——
   * plugins/exec/bash.ts 的 requestEscalation 位在 def.execute 内、受管道 timeoutMs 竞速辖），竞速超时
   * 弃置执行体后审批问仍悬挂（pipeline.ts「不强杀 promise」），run 续跑至收场、settlePending 才落
   * decided——「decided 落 turn/end 之后」的生产可达形（非崩溃）。测试工具 timeoutMs 取 30ms
   * （生产 bash 件级帽 600s——读数等价）。
   */
  function timedOutAskSession(): { driver: ConversationDriver; session: SessionLog } {
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([...TOOL_EVENT_NAMES]);
    const session = new SessionLog({ sessionId: 's-timeout-ask' });
    const wiring = wireSessionApproval({
      sessionId: session.sessionId,
      dispatch,
      session,
      askApproval: () => new Promise<never>(() => {}), // 呈现面不答
    });
    const pipeline = createToolPipeline(dispatch, {
      onGateDecision: (gateRecord) => void session.append('gate/decision', gateRecord), // open-tools 装配同形
    });
    const escalationTool = {
      name: 'probe_escalate',
      description: '测试——执行体内发升权审批问',
      parameters: { type: 'object' },
      effect: 'exec',
      timeoutMs: 30,
      execute: async (_args: Record<string, unknown>, toolCtx: { toolCallId: string; signal?: AbortSignal }) => {
        await wiring.approval.ask({ summary: '沙箱升权', toolName: 'probe_escalate', toolCallId: toolCtx.toolCallId });
        return { content: [{ type: 'text', text: 'escalated' }] };
      },
    } satisfies ToolDefinition;
    const final: AssistantMessage = {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'e', name: 'probe_escalate', arguments: {} }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'toolUse',
      timestamp: 0,
    };
    const passthrough = (m: import('../../src/contracts/index.js').AgentMessage): Message | null =>
      isStandardMessage(m) ? m : null;
    const done: AssistantMessage = { ...final, content: [], stopReason: 'stop' };
    // 脚本化流：首请求 = 升权工具调用、次请求 = 纯文本收场（mock 只停 streamFn 注入位）
    const scripts = [final, done];
    const streamFn: StreamFn = (): AssistantStream => {
      const message = scripts.shift()!;
      return {
        async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
          yield { type: 'start', partial: message };
          yield { type: 'done', reason: 'stop', message };
        },
        result: async () => message,
      };
    };
    const driver = new ConversationDriver({
      session,
      scope: Scope.createRoot(),
      dispatch,
      streamFn,
      convertToLlm: passthrough,
      model: 'test/model',
      tools: [toAgentTool(escalationTool, pipeline)],
      settleApprovals: wiring.settlePending,
      warn: () => {},
    });
    return { driver, session };
  }

  it('崩溃逃逸形（半真栈·真 driver 日志）：run 以原异常拒绝 → durable 尾 turn/end{error} → approval/decided{unavailable} → obs idle（修前红：running）', async () => {
    const { driver, session } = crashEscapeSession();
    await expect(driver.submit('q')).rejects.toThrow('probe sink boom');
    await new Promise((resolve) => setTimeout(resolve, 0)); // 结算链（settlePending → decided）在 run 拒绝后的微任务段落账
    // durable 序事实（driver 侧真值——与 obs 实现无关）：种子 user/message 先落 → turn/start → 首请求
    // request/header（initial）→ 其后即 CRASH_ESCAPE 自 assistant/message 起的词序
    expect(session.events().map((event) => event.type)).toEqual([
      'user/message',
      'turn/start',
      'request/header',
      ...CRASH_ESCAPE.slice(1).map(([type]) => type),
    ]);
    expect(session.events().at(-2)!.data).toEqual({ reason: 'error' });
    expect(session.events().at(-1)!.data).toMatchObject({ decision: 'unavailable', source: 'timeout' });
    // 读法：回看命中 turn/end → idle
    const deps = fakeDeps({
      sessions: [row({ id: session.sessionId, lastSeq: session.events().length - 1 })],
      events: session.events().map((event) => ({ sessionId: session.sessionId, event })),
    });
    expect(createSessionView(deps).trace(session.sessionId).live).toBe('idle');
  });

  it('工具超时后悬挂审批问（半真栈·真工具管道——bash 升权同路）：run 正常收场 → durable 尾 turn/end{completed} → approval/decided{unavailable} → obs idle（修前红：running）', async () => {
    const { driver, session } = timedOutAskSession();
    expect((await driver.submit('q')).status).toBe('completed');
    await new Promise((resolve) => setTimeout(resolve, 0)); // 结算链（settlePending → decided）在 run 结算后的微任务段落账
    // durable 序事实（driver / 管道侧真值——与 obs 实现无关）：执行体被竞速超时弃置（isError 回执）后
    // 审批问仍悬挂——run 收场的 settlePending 才落 decided
    expect(session.events().map((event) => event.type)).toEqual([
      'user/message',
      'turn/start',
      'request/header',
      'assistant/message',
      'tool/call',
      'gate/decision',
      'approval/asked',
      'tool/result',
      'assistant/message',
      'turn/end',
      'approval/decided',
    ]);
    expect(JSON.stringify(session.events().find((event) => event.type === 'tool/result')!.data)).toContain(
      'TOOL_TIMEOUT',
    );
    expect(session.events().at(-1)!.data).toMatchObject({ decision: 'unavailable', source: 'timeout' });
    // 读法：回看命中 turn/end → idle
    const deps = fakeDeps({
      sessions: [row({ id: session.sessionId, lastSeq: session.events().length - 1 })],
      events: session.events().map((event) => ({ sessionId: session.sessionId, event })),
    });
    expect(createSessionView(deps).trace(session.sessionId).live).toBe('idle');
  });

  it('管道守门形：decided 之后落 gate/decision{block}（收口位守门决策）→ 中性越过 → idle（修前红：running）', () => {
    expect(
      liveOfWords(...CRASH_ESCAPE, ['gate/decision', { toolCallId: 'a', decision: 'block', reason: '被拒' }]),
    ).toBe('idle');
  });

  it('崩溃逃逸重开形（真 recoverClosers）：已闭 turn 零合成、孤儿 call 合成 tool/result 落 decided 之后 → 中性越过 → idle（修前红：尾 tool/result 读 running）', async () => {
    const { driver, session } = crashEscapeSession();
    await expect(driver.submit('q')).rejects.toThrow('probe sink boom');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const before = session.events();
    // 真恢复协议（session/recover.ts——sessions.open 的 closer 合成单源）：turn 已闭零 turn/end，
    // 两条孤儿 tool/call 各合成一条占位 tool/result（合成序 result 们 → compaction/end 们 → turn/end 们）
    const drafts = recoverClosers(before);
    expect(drafts.map((draft) => draft.type)).toEqual(['tool/result', 'tool/result']);
    const reopened = [
      ...before,
      ...drafts.map((draft, index) => ({ ...ev(draft.type, before.length + index, draft.data), time: draft.time })),
    ];
    expect(reopened.slice(-3).map((event) => event.type)).toEqual(['approval/decided', 'tool/result', 'tool/result']);
    const deps = fakeDeps({
      sessions: [row({ id: session.sessionId, lastSeq: reopened.length - 1 })],
      events: reopened.map((event) => ({ sessionId: session.sessionId, event })),
    });
    expect(createSessionView(deps).trace(session.sessionId).live).toBe('idle');
  });
});

/**
 * 粗状态一般形（03 §10.8 obs-b 例外注行尾批注④——状态由状态决定词定档；boot 重挂回扫侧同批注、同集）：
 * 自尾回扫至最近一条状态决定词——
 *  - **仅回合内词**（turn/start · request/header · assistant/message · tool/call · todo/write——只可能落在开
 *    turn 内）→ running，免回扫（长回合在飞不得为找 turn/start 回扫到帽；回扫途中遇之同律即定 running）；
 *  - **中性事件**（越过）= 一切非状态决定词：审计事件（llm/usage · compaction/* · 摘要载体 · llm/retry 终相）、
 *    闲态宿主词与其余非 turn 体词（按「非 turn 体事件 − 状态词」取——新核心词自动入集，行为对拍锁见本组）、
 *    approval/decided（收口位结算词——记 approvalId 供配对）、已配对的 approval/asked（其后见过同 approvalId
 *    的 decided）、已闭窗的 llm/retry{scheduled}（其后见过终相）、自定义词，以及回扫途中遇到的 tool/result ·
 *    gate/decision（恢复合成 closer / 收口位守门决策两形的收尾词——它们所在 turn 的 start / end 定档）；
 *  - **状态决定词**：turn/end → idle；session/end-seed → idle（分叉种子边界）；turn/start → running；
 *    session/paused → paused；user/message（非载体）→ running；approval/asked（未配对）→ waiting-approval；
 *    llm/retry{scheduled}（窗未闭）→ running；
 *  - **窗尽**（至日志起点或达防御帽 2,048 条中性事件）：回扫途中越过 `tool/result` → running 兜底（审批对
 *    与守门决策是 log-only 词、不计）；否则 idle 兜底。
 * 读法注：tool/result 与 gate/decision 不在免回扫集、按中性回扫——它们是除 `approval/decided` 外唯二能落在
 * turn/end 之后的回合体词（恢复合成 closer / 收口位守门决策）；在飞回合内回扫一段内即遇仅回合内词
 * （tool/call 等——批内 2N 行内）定 running，不为找 turn/start 回扫到帽（读耗锁见本组）。
 * 两侧同集：中性事件行两侧逐字同表（boot 侧表见 src/host/core-plugins.test.ts「中性词同集真值表」）；
 * 决定行与上下文行按侧不同。经公开面 createSessionView（不触私有谓词）。
 */
describe('粗状态一般形（状态由状态决定词定档）', () => {
  type Word = readonly [string, unknown];

  /** 词序速构 → 读数 + 查询计数（读耗锁） */
  const probeOfWords = (...words: readonly Word[]): { live: string; queries: number } => {
    const events = words.map(([type, data], seq) => ev(type, seq, data));
    const base = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: events.length - 1 })],
      events: events.map((event) => ({ sessionId: 's1', event })),
    });
    let queries = 0;
    const deps: SessionViewDeps = {
      ...base,
      events: {
        queryEvents: (filter) => {
          // 只计粗状态推导的读（精确尾读 limit 1 + 分段读携 toSeq）——trace 自身的尾窗读不计
          if (filter.toSeq !== undefined || filter.limit === 1) queries += 1;
          return base.events.queryEvents(filter);
        },
      },
    };
    return { live: createSessionView(deps).trace('s1').live, queries };
  };
  const liveOfWords = (...words: readonly Word[]): string => probeOfWords(...words).live;

  // —— 词元 ——
  const END_COMPLETED: Word = ['turn/end', { reason: 'completed' }];
  const END_ERROR: Word = ['turn/end', { reason: 'error' }];
  const PARKED: Word = ['session/paused', { reason: 'budget' }];
  const USAGE: Word = [
    'llm/usage',
    { callId: 'run:s1:3', model: 'm', usage: { input: 1, output: 1 }, priority: 'foreground' },
  ];
  const SCHEDULED: Word = ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'scheduled', decidedBy: 'host' }];
  const ABORTED: Word = ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'aborted' }];
  const ASKED: Word = ['approval/asked', { approvalId: 'ap-1', summary: '写 x' }];
  const DECIDED: Word = ['approval/decided', { approvalId: 'ap-1', decision: 'unavailable', source: 'timeout' }];
  const CALL_A: Word = ['tool/call', { toolCallId: 'a', name: 'read', arguments: '{}' }];
  const RESULT_A: Word = ['tool/result', { toolCallId: 'a', content: 'ok' }];
  const GATE_A: Word = ['gate/decision', { toolCallId: 'a', decision: 'allow', reason: 'ok' }];
  /** 已收场会话的 durable 全序（一问一答） */
  const SETTLED: readonly Word[] = [
    ['user/message', { content: '问', source: 'user' }],
    ['turn/start', {}],
    ['request/header', { config: { model: 'm' } }],
    ['assistant/message', { content: [{ type: 'text', text: '答' }], stopReason: 'stop' }],
    END_COMPLETED,
  ];

  /**
   * 中性事件行（16 行）——两侧逐字同表（boot 侧同表见 src/host/core-plugins.test.ts「中性词同集真值表」；自定义
   * 词行两侧各取测试件内可达形——本侧是合成词 custom/word〔假读面不过词汇闸〕、boot 侧是测试件内注册词）。
   * 每行在两语境下读：停靠词后落 → 命中 session/paused；已收场会话后落 → 落到 turn/end。
   * 晚于真值表成表入册的核心非 turn 体词（如 session/approval-policy）不单列——由本组「核心词表行为对拍」
   * 逐词覆盖并显式点名。
   */
  const NEUTRAL_ROWS: ReadonlyArray<readonly [string, unknown]> = [
    ['llm/usage', {}],
    ['llm/usage', { callId: 'probe:x' }],
    ['compaction/start', { reason: 'threshold' }],
    ['compaction/surface', { summarySeq: 1 }],
    ['compaction/end', { reason: 'completed' }],
    ['compaction/skip', { gate: 'cooldown' }],
    ['compaction/fallback', { source: 'host', stage: 'rejected', error: 'x' }],
    ['user/message', { content: '摘要', source: 'compaction' }],
    // 重试终相（中性事件——批注④）
    ['llm/retry', { phase: 'aborted' }],
    ['llm/retry', { phase: 'exhausted' }],
    // 闲态宿主词（非 turn 体核心词——按「非 turn 体事件 − 状态词」取，不逐词列举于实现）
    ['sandbox/mode', { mode: 'read-only' }],
    ['session/thinking-level', { level: 'high' }],
    ['session/model', { model: 'p/m' }],
    ['session/notice', { level: 'info', text: 'n' }],
    ['session/review', { findings: [] }],
    // session/end-seed 不在中性集——分叉种子边界是状态决定词（见决定行）
    ['custom/word', {}],
  ];
  const neutralCases = NEUTRAL_ROWS.map((c) => [c[0], JSON.stringify(c[1])] as const);

  it.each(neutralCases)(
    '中性：%s %s —— 停靠词后落 → 回扫越过命中 session/paused → paused（闲态宿主词修前红：running）',
    (type, data) => {
      expect(liveOfWords(['turn/start', {}], END_COMPLETED, PARKED, [type, JSON.parse(data)])).toBe('paused');
    },
  );

  it.each(neutralCases)(
    '中性：%s %s —— 已收场会话后落 → 回扫落到 turn/end → idle（闲态宿主词修前红：running）',
    (type, data) => {
      expect(liveOfWords(...SETTLED, [type, JSON.parse(data)])).toBe('idle');
    },
  );

  /** 决定行（obs 侧——尾条即决定词：尾条翻位） */
  const DECIDER_ROWS: ReadonlyArray<readonly [string, unknown, string]> = [
    ['turn/start', {}, 'running'],
    ['turn/end', { reason: 'completed' }, 'idle'],
    ['session/paused', { reason: 'budget' }, 'paused'],
    ['user/message', { content: '唤醒', source: 'budget-extended' }, 'running'],
    ['user/message', { content: '问', source: 'user' }, 'running'],
    ['user/message', { content: '问' }, 'running'],
    ['request/header', { config: { model: 'm' } }, 'running'],
    ['assistant/message', { content: [{ type: 'text', text: 'a' }], stopReason: 'stop' }, 'running'],
    ['tool/call', { toolCallId: 't1', name: 'read', arguments: '{}' }, 'running'],
    ['todo/write', { items: [] }, 'running'],
    // 分叉种子边界——子会话从未起跑，无论种子前缀末态词是什么 → idle（修前红：读作中性、落到停靠词 paused）
    ['session/end-seed', {}, 'idle'],
  ];

  it.each(DECIDER_ROWS.map((c) => [c[0], JSON.stringify(c[1]), c[2]] as const))(
    '决定词：%s %s 居停靠词之后 → 尾条翻位 → %s（不变锁）',
    (type, data, expected) => {
      expect(liveOfWords(['turn/start', {}], END_COMPLETED, PARKED, [type, JSON.parse(data)])).toBe(expected);
    },
  );

  it('上下文行 llm/retry{scheduled}：窗未闭居尾 → running；已闭窗（其后见过终相）→ 中性', () => {
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED)).toBe('running');
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED, USAGE)).toBe('running');
    expect(liveOfWords(['turn/start', {}], END_ERROR, SCHEDULED, ABORTED)).toBe('idle');
    expect(liveOfWords(['turn/start', {}], PARKED, SCHEDULED, ABORTED)).toBe('paused');
  });

  it('上下文行 approval/asked：未配对 → waiting-approval；已配对（其后见过同 approvalId 的 decided）→ 中性', () => {
    expect(liveOfWords(['turn/start', {}], ASKED)).toBe('waiting-approval');
    expect(liveOfWords(['turn/start', {}], ASKED, USAGE)).toBe('waiting-approval'); // 未配对 asked 是决定词
    expect(liveOfWords(['turn/start', {}], ASKED, DECIDED, USAGE)).toBe('running'); // 已配对 → 落到 turn/start
    expect(liveOfWords(['turn/start', {}], PARKED, ASKED, DECIDED)).toBe('paused');
    // 两问一决：ap-2 已决、ap-1b 仍悬挂 → waiting-approval（修前红：不辨配对读 running）
    expect(
      liveOfWords(
        ['turn/start', {}],
        ['approval/asked', { approvalId: 'ap-1b', summary: '写 y' }],
        ['approval/asked', { approvalId: 'ap-2', summary: '写 z' }],
        ['approval/decided', { approvalId: 'ap-2', decision: 'approve', source: 'user' }],
        USAGE,
      ),
    ).toBe('waiting-approval');
  });

  it('上下文行 approval/decided：收口位结算词——中性；其前 turn/end → idle、session/paused → paused、开 turn → running', () => {
    expect(liveOfWords(['turn/start', {}], ASKED, DECIDED)).toBe('running');
    expect(liveOfWords(['turn/start', {}], END_ERROR, DECIDED)).toBe('idle');
    expect(liveOfWords(['turn/start', {}], PARKED, DECIDED)).toBe('paused');
  });

  it('上下文行 tool/result · gate/decision：回合内（回扫遇仅回合内词）→ running；turn 闭合后的收尾词 → 中性 → idle / paused', () => {
    expect(liveOfWords(['turn/start', {}], CALL_A, GATE_A)).toBe('running');
    expect(liveOfWords(['turn/start', {}], CALL_A, RESULT_A)).toBe('running');
    expect(liveOfWords(['turn/start', {}], END_ERROR, DECIDED, RESULT_A, RESULT_A)).toBe('idle'); // 恢复合成 closer 重开形
    expect(liveOfWords(['turn/start', {}], END_ERROR, DECIDED, GATE_A)).toBe('idle'); // 收口位守门决策形
    expect(liveOfWords(['turn/start', {}], PARKED, DECIDED, RESULT_A)).toBe('paused');
  });

  it('核心词表行为对拍（中性集 = 非 turn 体事件 − 状态词——isInterTurnEvent 单源；新核心非 turn 体词自动入中性集，新 turn 体词须补读法）', () => {
    const dataOf = (type: string): unknown => (type === 'user/message' ? { content: '问' } : {});
    // turn 体词（session.ts TURN_BODY_EVENT_TYPES + 非载体 user/message）的停靠词后读法：仅回合内词 running、
    // 其余中性落到停靠词——词表新增 turn 体词而读法未补即红
    const turnUnitReading: Readonly<Record<string, string>> = {
      'user/message': 'running',
      'turn/start': 'running',
      'turn/end': 'idle',
      'request/header': 'running',
      'assistant/message': 'running',
      'tool/call': 'running',
      'tool/result': 'paused',
      'todo/write': 'running',
      'approval/asked': 'waiting-approval',
      'approval/decided': 'paused',
      'gate/decision': 'paused',
    };
    const stateWordsOfNonBody = new Set(['session/paused', 'user/message', 'llm/retry', 'session/end-seed']);
    const neutralTypes: string[] = [];
    for (const type of CORE_EVENT_TYPE_NAMES) {
      const live = liveOfWords(['turn/start', {}], PARKED, [type, dataOf(type)]);
      if (isInterTurnEvent({ type, data: dataOf(type) })) {
        if (stateWordsOfNonBody.has(type)) continue; // 状态词（停靠 / 唤醒消息 / 重试）另有决定行与上下文行
        expect(live, type).toBe('paused'); // 非 turn 体非状态词 = 中性
        neutralTypes.push(type);
      } else {
        expect(live, type).toBe(turnUnitReading[type]);
      }
    }
    // 词表演进：晚于真值表成表入册的核心非 turn 体词（档位族第四员 session/approval-policy 等）不在表内、
    // 须由本锁逐词覆盖——显式点名，防「行为对拍只跑旧词」的空转
    expect(neutralTypes).toContain('session/approval-policy');
    expect(neutralTypes).toContain('sandbox/mode');
    expect(neutralTypes.length).toBeGreaterThanOrEqual(16); // 核心词表过半是非 turn 体中性词（词表演进的哨兵下界）
  });

  it('闲态宿主词混合尾：turn/end > llm/usage ×3 > session/model > compaction/skip → idle；turn/end{error} > llm/retry{exhausted} > session/model → idle（修前红：running）', () => {
    expect(
      liveOfWords(
        ...SETTLED,
        USAGE,
        USAGE,
        USAGE,
        ['session/model', { model: 'p/m2' }],
        ['compaction/skip', { gate: 'cooldown' }],
      ),
    ).toBe('idle');
    expect(
      liveOfWords(
        ['user/message', { content: '问' }],
        ['turn/start', {}],
        END_ERROR,
        ['llm/retry', { attempt: 1, maxAttempts: 1, delayMs: 0, phase: 'exhausted', decidedBy: 'host' }],
        ['session/model', { model: 'p/m2' }],
      ),
    ).toBe('idle');
    // 真压缩块居尾后落闲态词同理（块结构事件皆中性）
    expect(
      liveOfWords(
        ...SETTLED,
        ['compaction/start', { reason: 'threshold' }],
        ['user/message', { content: '摘要', source: 'compaction' }],
        ['compaction/surface', { summarySeq: 6 }],
        ['compaction/end', { reason: 'completed' }],
        ['session/notice', { level: 'info', text: 'n' }],
      ),
    ).toBe('idle');
  });

  it('在飞回合内落闲态宿主词（run 在飞时用户切档）→ running（不变）', () => {
    expect(
      liveOfWords(
        ['user/message', { content: '问' }],
        ['turn/start', {}],
        ['request/header', { config: { model: 'm' } }],
        ['assistant/message', { content: [{ type: 'text', text: '答' }], stopReason: 'toolUse' }],
        ['sandbox/mode', { mode: 'read-only' }],
      ),
    ).toBe('running');
    expect(
      liveOfWords(['user/message', { content: '问' }], ['turn/start', {}], ['session/model', { model: 'p/m2' }]),
    ).toBe('running');
  });

  it('新建分叉子会话从未起跑（尾 session/end-seed）→ idle（修前红：running）', () => {
    expect(liveOfWords(...SETTLED, ['session/end-seed', {}])).toBe('idle');
    // 分叉后落血缘通知（fork-lineage.ts appendForkLineageNotice）同读
    expect(
      liveOfWords(...SETTLED, ['session/end-seed', {}], ['session/notice', { level: 'info', text: '分叉自 x' }]),
    ).toBe('idle');
  });

  it('窗尽兜底两形：中性事件直至日志起点 → idle；长回合在飞（2,049 条回合体事件）+ 回合内中性尾 → running', () => {
    expect(liveOfWords(USAGE, ['compaction/skip', { gate: 'cooldown' }])).toBe('idle');
    const assistant: Word = ['assistant/message', { content: [{ type: 'text', text: 'a' }], stopReason: 'toolUse' }];
    const longTurn = (bodyAt: (index: number) => Word): Word[] => {
      const words: Word[] = [['turn/start', {}]];
      for (let index = 0; index < 2_049; index += 1) words.push(bodyAt(index));
      words.push(USAGE);
      return words;
    };
    // 写实形：回合体事件含仅回合内词——回扫一段内即遇之定 running（不为找 turn/start 回扫到帽）
    const realistic = probeOfWords(
      ...longTurn((index) => (index % 3 === 0 ? assistant : index % 3 === 1 ? CALL_A : RESULT_A)),
    );
    expect(realistic.live).toBe('running');
    expect(realistic.queries).toBe(2); // 1 精确尾读 + 1 段读
    // 病理形（真实流不可达）：帽内 2,048 条皆无可定档词（gate/decision 与 tool/result 交替）→ 达帽 running 兜底
    // 守门决策不计入窗尽兜底判据（批注④(3)——审批对与守门决策是 log-only 词、不证回合在飞）：帽内只越过
    // gate/decision（无 tool/result）→ idle 兜底（开 turn 内帽内皆守门决策——同属真实流不可达的病理形，读法仍钉）
    const gatesOnly = probeOfWords(['turn/start', {}], ...Array.from({ length: 2_048 }, (): Word => GATE_A), USAGE);
    expect(gatesOnly).toEqual({ live: 'idle', queries: 23 });
    const pathological = probeOfWords(...longTurn((index) => (index % 2 === 0 ? GATE_A : RESULT_A)));
    expect(pathological.live).toBe('running');
    expect(pathological.queries).toBe(23); // 1 精确尾读 + ⌈2,048 / 96⌉ = 22 段读（帽 = 精确累计中性事件数）
  });

  it('读耗：上下文无关的决定词居尾 → 免回扫（恰 1 读）；tool/result · gate/decision / 中性词居尾 → 1 精确 + 段读', () => {
    const fastWords: readonly Word[] = [
      ['turn/start', {}],
      ['request/header', { config: { model: 'm' } }],
      ['assistant/message', { content: [] }],
      CALL_A,
      ['todo/write', { items: [] }],
    ];
    for (const word of fastWords) {
      const probe = probeOfWords(['user/message', { content: '问' }], word);
      expect(probe.live, word[0]).toBe('running');
      expect(probe.queries, word[0]).toBe(1);
    }
    expect(probeOfWords(['turn/start', {}], CALL_A, RESULT_A)).toEqual({ live: 'running', queries: 2 });
    expect(probeOfWords(['turn/start', {}], CALL_A, GATE_A)).toEqual({ live: 'running', queries: 2 });
    // 上下文无关的决定词居尾同免回扫（一问一答收场 / 停靠 / 唤醒消息 / 等审批 / 退避在飞——常见尾形读耗不变）
    expect(probeOfWords(...SETTLED)).toEqual({ live: 'idle', queries: 1 });
    expect(probeOfWords(['turn/start', {}], END_COMPLETED, PARKED)).toEqual({ live: 'paused', queries: 1 });
    expect(probeOfWords(...SETTLED, ['user/message', { content: '再问' }])).toEqual({ live: 'running', queries: 1 });
    expect(probeOfWords(['turn/start', {}], ASKED)).toEqual({ live: 'waiting-approval', queries: 1 });
    expect(probeOfWords(['turn/start', {}], END_ERROR, SCHEDULED)).toEqual({ live: 'running', queries: 1 });
    // 分叉种子尾（状态决定词——批注④(1)）同免回扫
    expect(probeOfWords(...SETTLED, ['session/end-seed', {}])).toEqual({ live: 'idle', queries: 1 });
    // 中性词居尾（审计词 / 闲态宿主词）= 1 精确 + 段读
    expect(probeOfWords(...SETTLED, USAGE)).toEqual({ live: 'idle', queries: 2 });
    expect(probeOfWords(...SETTLED, ['session/model', { model: 'p/m2' }])).toEqual({ live: 'idle', queries: 2 });
  });

  it('回扫防御帽边界（中性词混排：llm/usage 与 session/model 交替）：停靠词后 2,047 条 → paused；2,048 条 → 累计达帽兜底 idle', () => {
    const neutralAt = (seq: number): Word => (seq % 2 === 0 ? USAGE : ['session/model', { model: `p/m${seq}` }]);
    const build = (neutralCount: number): Word[] => {
      const words: Word[] = [['turn/start', {}], PARKED];
      for (let index = 0; index < neutralCount; index += 1) words.push(neutralAt(words.length));
      return words;
    };
    expect(liveOfWords(...build(2_047))).toBe('paused');
    expect(liveOfWords(...build(2_048))).toBe('idle');
  });

  it('回扫防御帽边界（审计事件混排：compaction/skip · llm/usage · compaction/end）：停靠词后 2,047 条 → paused；2,048 条 → 累计达帽兜底 idle', () => {
    const auditAt = (seq: number): Word =>
      seq % 3 === 0
        ? ['compaction/skip', { gate: 'cooldown' }]
        : seq % 3 === 1
          ? ['llm/usage', { callId: `c${seq}`, model: 'm', usage: { input: 1, output: 1 }, priority: 'foreground' }]
          : ['compaction/end', { reason: 'completed' }];
    const build = (auditCount: number): Word[] => {
      const words: Word[] = [['turn/start', {}], PARKED];
      for (let i = 0; i < auditCount; i += 1) words.push(auditAt(words.length));
      return words;
    };
    expect(liveOfWords(...build(2_047))).toBe('paused');
    expect(liveOfWords(...build(2_048))).toBe('idle');
  });

  it('在飞（不变锁）：turn/start → llm/usage / assistant/message → llm/usage / todo/write → llm/usage → running；gate/decision 尾条（回合内）→ running', () => {
    expect(liveOfWords(['turn/start', {}], USAGE)).toBe('running');
    expect(liveOfWords(['turn/start', {}], ['assistant/message', { content: [] }], USAGE)).toBe('running');
    expect(liveOfWords(['turn/start', {}], ['todo/write', { items: [] }], USAGE)).toBe('running');
    expect(liveOfWords(['turn/start', {}], CALL_A, GATE_A)).toBe('running');
  });

  it('分段回扫越过段界：桥接计量笔 ×28 + 摘要计量笔 + 64 条 surface 的真块（96 事件）其前 session/paused → paused（定窗 96 时兜底 idle——修前红）；背靠背两块各 64 条 surface（停靠词距尾 134）→ paused', () => {
    const surfaceBlock: Word[] = [
      ['compaction/start', { reason: 'threshold' }],
      ['user/message', { content: '摘要', source: 'compaction' }],
      ...Array.from({ length: 64 }, (_, i): Word => ['compaction/surface', { summarySeq: 1, occludedMessages: i }]),
      ['compaction/end', { reason: 'completed' }],
    ];
    // 窄审形：停靠词之后 = run 桥接计量笔扇出 ×28 + 摘要计量笔 + 块（start + 载体 + surface ×64 + end = 67）
    // = 96 条中性事件——定窗 96 把停靠词挤出窗
    const bridging: Word[] = Array.from({ length: 28 }, (_, i): Word => [
      'llm/usage',
      { callId: `run:s1:${i}`, model: 'm', usage: { input: 1, output: 1 }, priority: 'background' },
    ]);
    expect(bridging.length + 1 + surfaceBlock.length).toBe(96);
    expect(liveOfWords(['turn/start', {}], END_COMPLETED, PARKED, ...bridging, USAGE, ...surfaceBlock)).toBe('paused');
    expect(liveOfWords(['turn/start', {}], END_COMPLETED, PARKED, ...surfaceBlock, ...surfaceBlock)).toBe('paused');
    // 对照：同形其后落唤醒消息 → 回扫首条决定词是 user/message → running（唤醒词是状态决定词）
    expect(
      liveOfWords(
        ['turn/start', {}],
        END_COMPLETED,
        PARKED,
        ...bridging,
        USAGE,
        ...surfaceBlock,
        ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }],
        ...surfaceBlock,
      ),
    ).toBe('running');
  });
});

/**
 * 段内 time 序无关（03 §10.8 obs-b 例外注行尾批注②④——每段读出后先按 seq 升序排序再自尾回溯）：store 段内按
 * `ORDER BY time, session_id, seq` 返回（src/persist/store.ts queryEvents）；回扫若自返回数组尾端回溯，时钟
 * 回拨落在两相之间（asked↔decided / scheduled↔终相 / 停靠词↔唤醒词或回合体）时上下文旗读数落保守档
 * （修前症状：回合内审批对读 waiting-approval、退避中被打断读 running、停靠后被唤醒读 paused、停靠词被
 * 回拨词挤到后位读 running）。裁定：每段读出后先按 seq 升序排序再自尾回溯——段读与段内序皆不依赖 time。
 * 两组读面各立锁：
 *  - 真 store 同构 time 序读面（夹具形：time / session_id / seq 排序、LIMIT 施于原始行、逐词可覆写 time）；
 *  - 真 persist（Persistence + append(type, data, { time })——缺省 time 与夹具同律 1_000 + seq，回拨是相对回拨）。
 * 上下文旗跨段携带（跨段配对 / 跨段闭窗）一并锁；回拨残差只剩坏行面（坏行跳过致配对 / 闭窗对断裂——见文末
 * 「段读行数与时钟回拨形」组的坏行注锁）。
 */
describe('段内 time 序无关（每段读出后先按 seq 升序排序再回溯）', () => {
  type TimedWord = readonly [type: string, data: unknown, time?: number];

  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  const USAGE_DATA = { callId: 'c', model: 'm', usage: { input: 1, output: 1 }, priority: 'foreground' };

  /** 回合内审批对（事实 running）——回拨落在 asked↔decided 之间 */
  const askPair = (skew: boolean): TimedWord[] => [
    ['user/message', { content: '问', source: 'user' }],
    ['turn/start', {}],
    ['request/header', { config: { model: 'm' } }],
    ['assistant/message', { content: [], stopReason: 'toolUse' }],
    ['tool/call', { toolCallId: 'a', name: 'write', arguments: '{}' }],
    ['approval/asked', { approvalId: 'ap-1', summary: '写 x' }, skew ? 9_000 : undefined],
    ['approval/decided', { approvalId: 'ap-1', decision: 'approve', source: 'user' }, skew ? 4_000 : undefined],
    ['tool/result', { toolCallId: 'a', content: 'ok' }],
    ['llm/usage', USAGE_DATA],
  ];
  /** 失败尝试退避中被打断（事实 idle）——回拨落在 scheduled↔终相之间 */
  const retryInterrupted = (skew: boolean): TimedWord[] => [
    ['user/message', { content: '问', source: 'user' }],
    ['turn/start', {}],
    ['request/header', { config: { model: 'm' } }],
    ['assistant/message', { content: [], stopReason: 'error' }],
    ['turn/end', { reason: 'error' }],
    ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'scheduled', decidedBy: 'host' }, skew ? 9_000 : undefined],
    ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'aborted' }, skew ? 4_000 : undefined],
    ['llm/usage', USAGE_DATA],
  ];
  /** 停靠后被唤醒（事实 running）——回拨落在停靠词↔唤醒词之间 */
  const wokenAfterPark = (skew: boolean): TimedWord[] => [
    ['turn/start', {}],
    ['session/paused', { reason: 'budget' }, skew ? 9_000 : undefined],
    ['user/message', { content: '预算恢复续跑', source: 'budget-extended' }, skew ? 8_000 : undefined],
    ['llm/usage', USAGE_DATA, skew ? 10_000 : undefined],
  ];
  /** 停靠后新 run 已收场（事实 idle）——回拨落在停靠词↔回合体之间 */
  const newRunAfterPark = (skew: boolean): TimedWord[] => [
    ['turn/start', {}],
    ['session/paused', { reason: 'budget' }, skew ? 9_900 : undefined],
    ['turn/start', {}, skew ? 8_000 : undefined],
    ['assistant/message', { content: [], stopReason: 'stop' }, skew ? 8_500 : undefined],
    ['turn/end', { reason: 'completed' }, skew ? 9_000 : undefined],
    ['llm/usage', USAGE_DATA, skew ? 10_000 : undefined],
  ];
  /** 回拨落在停靠词↔其前回合体之间（事实 paused——修前被回拨词挤出读 running） */
  const skewAroundPark = (skew: boolean): TimedWord[] => [
    ['turn/start', {}, skew ? 8_000 : undefined],
    ['session/paused', { reason: 'budget' }, skew ? 5_000 : undefined],
    ['llm/usage', USAGE_DATA, skew ? 9_000 : undefined],
  ];
  const cases: ReadonlyArray<readonly [string, (skew: boolean) => TimedWord[], string]> = [
    ['回合内审批对', askPair, 'running'],
    ['退避中被打断', retryInterrupted, 'idle'],
    ['停靠后被唤醒', wokenAfterPark, 'running'],
    ['停靠后新 run 已收场', newRunAfterPark, 'idle'],
    ['回拨落在停靠词↔其前回合体之间', skewAroundPark, 'paused'],
  ];

  /** 真 store 同构 time 序读面（夹具形）：seq 按词序 0..n−1、缺省 time = 1_000 + seq */
  const timedDeps = (words: readonly TimedWord[]): SessionViewDeps => {
    const rows = words.map(([type, data, time], seq) => ({ type, data, seq, time: time ?? 1_000 + seq }));
    return {
      events: {
        queryEvents: (filter) => {
          const raw = rows
            .filter(
              (row) =>
                (filter.fromSeq === undefined || row.seq >= filter.fromSeq) &&
                (filter.toSeq === undefined || row.seq <= filter.toSeq),
            )
            .sort((a, b) => a.time - b.time || a.seq - b.seq); // 单会话——ORDER BY time, session_id, seq 退化为 time, seq
          return {
            events: raw.slice(0, Math.min(Math.max(1, filter.limit ?? 1000), 10_000)), // LIMIT 施于原始行
            nextCursor: null,
          };
        },
      },
      sessions: {
        getSessionRow: (sessionId) =>
          sessionId === 's1'
            ? {
                id: sessionId,
                title: undefined,
                origin: 'conversation',
                parentId: undefined,
                updatedAt: 0,
                lastSeq: words.length - 1,
              }
            : undefined,
      },
      liveSessions: { listActive: () => [] },
    };
  };
  const liveOfTimed = (words: readonly TimedWord[]): string => createSessionView(timedDeps(words)).trace('s1').live;

  /** 真 persist 读面（append(type, data, { time }) → write-behind → Store.queryEvents 的 time 序） */
  const liveOfPersisted = async (words: readonly TimedWord[]): Promise<string> => {
    const dir = mkdtempSync(join(tmpdir(), 'obs-skew-'));
    dirs.push(dir);
    const persistence = Persistence.open({
      dbPath: join(dir, 'main.db'),
      dataDir: join(dir, 'data'),
      secretKey: ephemeralSecretKey(),
      migrations: [SESSION_ARCHIVE_MIGRATION, SESSION_ARCHIVED_AT_MIGRATION],
    });
    try {
      const log = persistence.createSession({ origin: 'conversation' });
      words.forEach(([type, data, time], seq) => log.append(type, data, { time: time ?? 1_000 + seq }));
      await persistence.flush();
      return createSessionView({
        events: { queryEvents: (filter) => persistence.queryEvents(filter) },
        sessions: { getSessionRow: (sessionId) => persistence.store.getSessionRow(sessionId) },
        liveSessions: { listActive: () => [] },
      }).trace(log.sessionId).live;
    } finally {
      await persistence.close().catch(() => undefined);
    }
  };

  it.each(cases.map((c) => [c[0], c[2]] as const))(
    '夹具形 time 序读面：%s——回拨形与无回拨对照同读 %s（修前红：回拨形落保守档）',
    (label, expected) => {
      const words = cases.find((c) => c[0] === label)![1];
      expect(liveOfTimed(words(false)), `${label} 对照`).toBe(expected);
      expect(liveOfTimed(words(true)), `${label} 回拨`).toBe(expected);
    },
  );

  it.each(cases.map((c) => [c[0], c[2]] as const))(
    '真 persist：%s——回拨形与无回拨对照同读 %s（修前红：回拨形落保守档）',
    async (label, expected) => {
      const words = cases.find((c) => c[0] === label)![1];
      expect(await liveOfPersisted(words(false)), `${label} 对照`).toBe(expected);
      expect(await liveOfPersisted(words(true)), `${label} 回拨`).toBe(expected);
    },
  );

  it('上下文旗跨段携带（跨段配对 / 跨段闭窗——回拨无关的不变锁）', () => {
    const usage = (count: number): TimedWord[] => Array.from({ length: count }, () => ['llm/usage', USAGE_DATA]);
    // 跨段配对：asked 与 decided 隔 200 条审计词（三段）——已配对 → 中性 → 落到 turn/start
    expect(
      liveOfTimed([
        ['user/message', { content: '问', source: 'user' }],
        ['turn/start', {}],
        ['approval/asked', { approvalId: 'ap-1', summary: '写 x' }],
        ...usage(200),
        ['approval/decided', { approvalId: 'ap-1', decision: 'approve', source: 'user' }],
        ['llm/usage', USAGE_DATA],
      ]),
    ).toBe('running');
    // 跨段闭窗：scheduled 与 aborted 隔 200 条审计词——已闭窗 → 中性 → 落到 turn/end
    expect(
      liveOfTimed([
        ['user/message', { content: '问', source: 'user' }],
        ['turn/start', {}],
        ['turn/end', { reason: 'error' }],
        ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'scheduled' }],
        ...usage(200),
        ['llm/retry', { attempt: 1, maxAttempts: 1, phase: 'aborted' }],
        ['llm/usage', USAGE_DATA],
      ]),
    ).toBe('idle');
  });
});

/**
 * 分叉子会话（03 §10.8 obs-b 例外注行尾批注④(1)(iv)——`session/end-seed` 是状态决定词 → idle）：分叉子会话从未起跑，
 * 无论种子前缀末态词是什么（已收场 / 停靠父会话 / 开 turn〔回看器回溯编辑的生产可达链路：
 * src/channels/tui/backend/transcript.ts forkEditAnchorsOf 锚 = 按用户块渲染的消息、src/host/conversation-stack.ts
 * forkBeforeMessage → fork(upToSeq = 锚 − 1)、steer 消息经 src/agent/loop.ts 回合顶 pushAll 落在开 durable turn 内〕）
 * → idle；其后落闲态词 / 血缘通知（session/notice）→ 回扫遇 end-seed 定 idle；首个 run 起跑后由其后的词定档
 * （user/message / 回合体词 → running，收场 → idle）；重开（recoverClosers 对开 turn 前缀合成 turn/end{interrupted}）
 * → idle。修前红：开 turn 前缀读 running、停靠父会话前缀读 paused（继承种子前缀末态词）。
 */
describe('分叉子会话（session/end-seed 状态决定词）', () => {
  type Word = readonly [string, unknown];

  const liveOfWords = (...words: readonly Word[]): string => {
    const events = words.map(([type, data], seq) => ev(type, seq, data));
    const deps = fakeDeps({
      sessions: [row({ id: 's1', lastSeq: events.length - 1 })],
      events: events.map((event) => ({ sessionId: 's1', event })),
    });
    return createSessionView(deps).trace('s1').live;
  };
  const END_SEED: Word = ['session/end-seed', {}];
  const NOTICE: Word = ['session/notice', { level: 'info', text: '分叉自 父' }];
  const MODEL: Word = ['session/model', { model: 'p/m' }];
  const CLOSED_PREFIX: readonly Word[] = [
    ['user/message', { content: '问', source: 'user' }],
    ['turn/start', {}],
    ['turn/end', { reason: 'completed' }],
  ];
  const PARKED_PREFIX: readonly Word[] = [...CLOSED_PREFIX, ['session/paused', { reason: 'budget' }]];
  const OPEN_PREFIX: readonly Word[] = [
    ['user/message', { content: '问', source: 'user' }],
    ['turn/start', {}],
    ['request/header', { config: { model: 'm' } }],
    ['assistant/message', { content: [], stopReason: 'toolUse' }],
    ['tool/call', { toolCallId: 'c1', name: 'read', arguments: '{}' }],
    ['tool/result', { toolCallId: 'c1', content: 'ok' }],
  ];

  it('三种前缀的分叉子会话（尾 session/end-seed）→ idle（开 turn 前缀修前红：running；停靠父会话前缀修前红：paused）', () => {
    expect(liveOfWords(...CLOSED_PREFIX, END_SEED)).toBe('idle');
    expect(liveOfWords(...PARKED_PREFIX, END_SEED)).toBe('idle');
    expect(liveOfWords(...OPEN_PREFIX, END_SEED)).toBe('idle');
  });

  it('end-seed 后落闲态词 / 血缘通知（session/notice）→ 回扫遇 end-seed 定 idle（停靠 / 开 turn 前缀修前红）', () => {
    expect(liveOfWords(...PARKED_PREFIX, END_SEED, NOTICE)).toBe('idle');
    expect(liveOfWords(...OPEN_PREFIX, END_SEED, NOTICE)).toBe('idle');
    expect(liveOfWords(...PARKED_PREFIX, END_SEED, MODEL)).toBe('idle');
    expect(liveOfWords(...OPEN_PREFIX, END_SEED, MODEL, ['compaction/skip', { gate: 'cooldown' }])).toBe('idle');
  });

  it('子会话首个 run：起跑后由其后的词定档——在飞（继承开 turn：无新 turn/start）→ running；收场 → idle；重开追加 turn/end{interrupted} → idle（不变锁）', () => {
    expect(liveOfWords(...OPEN_PREFIX, END_SEED, NOTICE, ['user/message', { content: '子问' }])).toBe('running');
    expect(
      liveOfWords(
        ...OPEN_PREFIX,
        END_SEED,
        NOTICE,
        ['user/message', { content: '子问' }],
        ['request/header', { config: { model: 'm' } }],
      ),
    ).toBe('running');
    expect(
      liveOfWords(
        ...OPEN_PREFIX,
        END_SEED,
        ['user/message', { content: '子问' }],
        ['request/header', { config: { model: 'm' } }],
        ['assistant/message', { content: [], stopReason: 'stop' }],
        ['turn/end', { reason: 'completed' }],
      ),
    ).toBe('idle');
    expect(liveOfWords(...OPEN_PREFIX, END_SEED, ['turn/end', { reason: 'interrupted' }])).toBe('idle');
    // 子会话自身其后停靠 → paused（它自己的停靠）
    expect(
      liveOfWords(
        ...CLOSED_PREFIX,
        END_SEED,
        ['user/message', { content: '子问' }],
        ['turn/end', { reason: 'completed' }],
        ['session/paused', { reason: 'budget' }],
      ),
    ).toBe('paused');
  });

  /** 真库 + 真管理器（「崩溃 → 重启 → open」同款测试台） */
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const assistantOf = (stopReason: 'stop' | 'toolUse', content: AssistantMessage['content']): AssistantMessage => ({
    role: 'assistant',
    content,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason,
    timestamp: 0,
  });
  const streamOf = (final: AssistantMessage, gate?: Promise<void>): AssistantStream => ({
    async *[Symbol.asyncIterator](): AsyncIterator<AssistantStreamEvent> {
      if (gate !== undefined) await gate;
      yield { type: 'start', partial: final };
      yield { type: 'done', reason: 'stop', message: final };
    },
    result: async () => final,
  });
  const liveOfLog = (log: SessionLog): string => {
    const deps = fakeDeps({
      sessions: [row({ id: log.sessionId, lastSeq: log.events().length - 1 })],
      events: log.events().map((event) => ({ sessionId: log.sessionId, event })),
    });
    return createSessionView(deps).trace(log.sessionId).live;
  };

  it('真 driver steer 锚形 → 真 fork（SessionManager.fork upToSeq = steer − 1）→ 真 sessions.open：尾 end-seed → idle；血缘通知后 → idle；首个 run 在飞 → running；收场 → idle；重开 → idle（修前红：idle 位读 running）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'obs-fork-'));
    dirs.push(dir);
    const persistence = Persistence.open({
      dbPath: join(dir, 'main.db'),
      dataDir: join(dir, 'data'),
      secretKey: ephemeralSecretKey(),
      migrations: [SESSION_ARCHIVE_MIGRATION, SESSION_ARCHIVED_AT_MIGRATION],
    });
    let releaseTool!: () => void;
    const toolGate = new Promise<void>((resolve) => {
      releaseTool = resolve;
    });
    let releaseChild!: () => void;
    const childGate = new Promise<void>((resolve) => {
      releaseChild = resolve;
    });
    // 脚本（调用序跨会话共享——同一 streamFn 实例注入每个会话的驱动）：父 run ①工具调用 → 父 run ②收场 →
    // 子会话首个 run（挂起，放行后收场）
    const scripts: AssistantMessage[] = [
      assistantOf('toolUse', [{ type: 'toolCall', id: 'c1', name: 'probe_slow', arguments: {} }]),
      assistantOf('stop', []),
      assistantOf('stop', []),
    ];
    const gates: Array<Promise<void> | undefined> = [undefined, undefined, childGate];
    let callIndex = 0;
    const streamFn: StreamFn = (): AssistantStream => {
      const index = callIndex;
      callIndex += 1;
      const final = scripts[index]!;
      return streamOf(final, gates[index]);
    };
    const text = (value: string): TextContent => ({ type: 'text', text: value });
    const tools: AgentTool[] = [
      {
        name: 'probe_slow',
        description: '测试——执行期挂起的只读工具',
        parameters: { type: 'object' },
        effect: 'read',
        execute: async () => {
          await toolGate; // 首次执行期挂起（父 run——用户此时 steer）；其后已放行
          return { content: [text('ok')] };
        },
      },
    ];
    const passthrough = (m: import('../../src/contracts/index.js').AgentMessage): Message | null =>
      isStandardMessage(m) ? m : null;
    const dispatch1 = new EventDispatch();
    const makeDriver = (session: SessionLog, dispatch: EventDispatch): ConversationDriver =>
      new ConversationDriver({
        session,
        scope: Scope.createRoot(),
        dispatch,
        streamFn,
        convertToLlm: passthrough,
        model: 'test/model',
        tools,
      });
    const manager = new SessionManager({
      persistence,
      dispatch: dispatch1,
      createDriver: ({ session }) => makeDriver(session, dispatch1),
    });
    try {
      const parent = manager.create();
      const run = parent.driver.submit('首问');
      await vi.waitFor(() => {
        expect(parent.driver.session.events().some((event) => event.type === 'tool/call')).toBe(true);
      });
      const steer = parent.driver.submit('追加一句'); // busy → steer（回合内 user/message——落开 durable turn 内）
      releaseTool();
      await run;
      await steer;
      const events = parent.driver.session.events();
      const steerSeq = events.findIndex((event, index) => index > 0 && event.type === 'user/message');
      // durable 事实（与读面实现无关）：steer 的 user/message 在 turn/start 之后、turn/end 之前——回看器回溯编辑锚集含之
      expect(steerSeq).toBeGreaterThan(events.findIndex((event) => event.type === 'turn/start'));
      expect(events.slice(steerSeq + 1).some((event) => event.type === 'turn/end')).toBe(true);
      // 子会话 A：forkBeforeMessage 同形（conversation-stack.ts forkBeforeMessage → fork(upToSeq = 锚 − 1)）
      const childA = await manager.fork(parent.sessionId, { upToSeq: steerSeq - 1 });
      if (childA.status !== 'forked') throw new Error(`分叉未成：${childA.status}`);
      expect(childA.driver.session.events().at(-1)!.type).toBe('session/end-seed');
      expect(liveOfLog(childA.driver.session)).toBe('idle'); // 修前红：running（前缀开 turn）
      appendSessionNotice(childA.driver.session, 'info', '分叉自 父'); // fork 入口血缘通知同写位
      expect(liveOfLog(childA.driver.session)).toBe('idle');
      // 子会话首个 run：请求已落、模型流挂起 → running；放行收场 → idle
      const before = childA.driver.session.events().length;
      const childRun = childA.driver.submit('子会话首问');
      await vi.waitFor(() => {
        expect(
          childA.driver.session
            .events()
            .slice(before)
            .some((event) => event.type === 'request/header'),
        ).toBe(true);
      });
      expect(
        childA.driver.session
          .events()
          .slice(before)
          .some((event) => event.type === 'turn/start'),
      ).toBe(false); // 继承开 turn——不落新 turn/start
      expect(liveOfLog(childA.driver.session)).toBe('running');
      releaseChild();
      expect((await childRun).status).toBe('completed');
      expect(liveOfLog(childA.driver.session)).toBe('idle');
      // 子会话 B（同边界）：重启后 open——recoverClosers 对前缀开 turn 合成 turn/end{interrupted} → idle
      const childB = await manager.fork(parent.sessionId, { upToSeq: steerSeq - 1 });
      if (childB.status !== 'forked') throw new Error(`分叉未成：${childB.status}`);
      await persistence.flush();
      manager.dispose();
      const dispatch2 = new EventDispatch();
      const plainFactory: DriverFactory = ({ session }) =>
        new ConversationDriver({
          session,
          scope: Scope.createRoot(),
          dispatch: dispatch2,
          streamFn: () => {
            throw new Error('重开面不起 run');
          },
          convertToLlm: passthrough,
          model: 'test/model',
        });
      const reopenedManager = new SessionManager({ persistence, dispatch: dispatch2, createDriver: plainFactory });
      const reopened = reopenedManager.open(childB.sessionId).driver.session;
      expect(reopened.events().at(-1)!.data).toEqual({ reason: 'interrupted' });
      expect(liveOfLog(reopened)).toBe('idle');
      reopenedManager.dispose();
    } finally {
      manager.dispose();
      await persistence.close().catch(() => undefined);
    }
  });
});

/**
 * 段读行数与时钟回拨形（03 §10.8 obs-b 例外注行尾批注②——段读对 seq 区间精确、帽是精确的累计中性事件数、
 * 末段按实际行数取；批注④——每段读出后先按 seq 升序排序再回溯）。真 persist（Store.queryEvents 按
 * `ORDER BY time, session_id, seq` 返回）下逐词覆写 time：时钟回拨不得把段首行挤出 LIMIT、不得改变读数；
 * 读行数按规范读数口径锁——距尾 96 → 3 读 193 行、距尾 200 → 4 读 203 行、距尾 300 → 5 读 303 行、
 * 帽尽形 → 23 读 2,049 行（含尾条 1 行）；段外行恒 0、读行数去重后 = 应读（段读零重读）。
 */
describe('段读行数与时钟回拨形（真 persist）', () => {
  type TimedWord = readonly [type: string, data: unknown, time?: number];
  const USAGE_DATA = { callId: 'c', model: 'm', usage: { input: 1, output: 1 }, priority: 'foreground' };
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * 真 persist 读面探针：只计粗状态推导的读（精确尾读 limit 1 + 段读携 toSeq）——trace 自身的尾窗读不计；
   * 段读逐行核区间（段外行计数）与去重（重读检测）。warn 面收集留痕（坏行注锁用）；corrupt = 落库后直改
   * events 行制造坏 data 行（真读面的坏行跳过面）。
   */
  const probe = async (
    words: readonly TimedWord[],
    corrupt?: (db: ReturnType<Persistence['store']['sqlite']>, sessionId: string) => void,
  ) => {
    const dir = mkdtempSync(join(tmpdir(), 'obs-segread-'));
    dirs.push(dir);
    const warns: string[] = [];
    const persistence = Persistence.open({
      dbPath: join(dir, 'main.db'),
      dataDir: join(dir, 'data'),
      secretKey: ephemeralSecretKey(),
      migrations: [SESSION_ARCHIVE_MIGRATION, SESSION_ARCHIVED_AT_MIGRATION],
      warn: (message) => warns.push(message),
    });
    try {
      const log = persistence.createSession({ origin: 'conversation' });
      words.forEach(([type, data, time], seq) => log.append(type, data, { time: time ?? 1_000 + seq }));
      await persistence.flush();
      corrupt?.(persistence.store.sqlite(), log.sessionId);
      const reads = { queries: 0, rows: 0, outOfRange: 0, segmentSeqs: new Set<number>() };
      const live = createSessionView({
        events: {
          queryEvents: (filter) => {
            const page = persistence.queryEvents(filter);
            if (filter.toSeq === undefined && filter.limit !== 1) return page; // trace 尾窗读——不计
            reads.queries += 1;
            reads.rows += page.events.length;
            if (filter.toSeq !== undefined) {
              const from = filter.fromSeq ?? 0;
              for (const event of page.events) {
                reads.segmentSeqs.add(event.seq);
                if (event.seq < from || event.seq > filter.toSeq) reads.outOfRange += 1;
              }
            }
            return page;
          },
        },
        sessions: { getSessionRow: (sessionId) => persistence.store.getSessionRow(sessionId) },
        liveSessions: { listActive: () => [] },
      }).trace(log.sessionId).live;
      const { segmentSeqs, ...rest } = reads;
      return { live, ...rest, distinctSegmentSeqs: segmentSeqs.size, warns };
    } finally {
      await persistence.close().catch(() => undefined);
    }
  };

  /** 时钟回拨形夹具（距尾 96）：turn/start@0 · 计量笔 ×95 · 停靠词@96 · 计量笔 ×96——回拨行由参数指定 */
  const parkedAt96 = (skewSeqs: readonly number[], allSameTime = false): TimedWord[] => {
    const words: TimedWord[] = [['turn/start', {}]];
    for (let seq = 1; seq <= 95; seq += 1) words.push(['llm/usage', USAGE_DATA]);
    words.push(['session/paused', { reason: 'budget' }]);
    for (let seq = 97; seq <= 192; seq += 1) words.push(['llm/usage', USAGE_DATA]);
    if (allSameTime) return words.map((word) => [word[0], word[1], 7] as TimedWord); // 全同 time 并列
    for (const seq of skewSeqs) words[seq] = [words[seq]![0], words[seq]![1], 1]; // 回拨行 time 钉 1
    return words;
  };

  it.each([
    ['单行（seq 150——首段）', [150]],
    ['多行（seq 150、151——首段）', [150, 151]],
    ['每段都有（seq 150、50）', [150, 50]],
    ['落末段（seq 50）', [50]],
  ] as const)(
    '时钟回拨形·%s：读数 paused、3 读 193 行、段外行 0、段读零重读（修前红：running——fromSeq + limit 形把段首行挤出）',
    async (_label, skewSeqs) => {
      const reading = await probe(parkedAt96(skewSeqs));
      expect(reading.live).toBe('paused');
      expect({ queries: reading.queries, rows: reading.rows }).toEqual({ queries: 3, rows: 193 });
      expect(reading.outOfRange).toBe(0);
      expect(reading.distinctSegmentSeqs).toBe(192);
      // 坏行 warn 零条（开库期的权限修复提示与本锁无关——只滤坏行注的 warn 文案）
      expect(reading.warns.filter((message) => message.includes('跳过坏行'))).toEqual([]);
    },
  );

  it('时钟回拨形·全同 time 并列：读数 paused、3 读 193 行（并列由 session_id、seq 决胜——与 seq 序同）', async () => {
    const reading = await probe(parkedAt96([], true));
    expect(reading.live).toBe('paused');
    expect({ queries: reading.queries, rows: reading.rows }).toEqual({ queries: 3, rows: 193 });
    expect(reading.distinctSegmentSeqs).toBe(192);
  });

  it('读行数：距尾 200 → 4 读 203 行；距尾 300 → 5 读 303 行；帽尽形（回合体 2,049 条 + 计量笔尾）→ 23 读 2,049 行（含尾条 1 行）达帽 running 兜底', async () => {
    const parkedAt = (distance: number): TimedWord[] => [
      ['turn/start', {}],
      ['session/paused', { reason: 'budget' }],
      ...Array.from({ length: distance }, (): TimedWord => ['llm/usage', USAGE_DATA]),
    ];
    const at200 = await probe(parkedAt(200));
    expect(at200.live).toBe('paused');
    expect({ queries: at200.queries, rows: at200.rows }).toEqual({ queries: 4, rows: 203 });
    expect(at200.distinctSegmentSeqs).toBe(202); // 96 + 96 + 10——尾条精确读的 1 行另计
    const at300 = await probe(parkedAt(300));
    expect(at300.live).toBe('paused');
    expect({ queries: at300.queries, rows: at300.rows }).toEqual({ queries: 5, rows: 303 });
    expect(at300.distinctSegmentSeqs).toBe(302); // 96 × 3 + 14
    // 帽尽形（真实流不可达的病理形）：帽内 2,048 条皆无可定档词（gate/decision 与 tool/result 交替）
    const bodyAt = (index: number): TimedWord =>
      index % 2 === 0
        ? ['gate/decision', { toolCallId: 'a', decision: 'allow', reason: 'ok' }]
        : ['tool/result', { toolCallId: 'a', content: 'ok' }];
    const capped = await probe([
      ['turn/start', {}],
      ...Array.from({ length: 2_049 }, (_, i) => bodyAt(i)),
      ['llm/usage', USAGE_DATA],
    ]);
    expect(capped.live).toBe('running');
    expect({ queries: capped.queries, rows: capped.rows }).toEqual({ queries: 23, rows: 2_049 });
    expect(capped.outOfRange).toBe(0);
    expect(capped.distinctSegmentSeqs).toBe(2_048); // 21 段 × 96 + 末段 32——恰读满帽、零重读
  });

  it('坏行注：坏 data 行被读面跳过（warn 留痕）——段衔接由 seq 定、不由返回行数定；整段皆坏行读面给空亦续接前段，读到更早态词', async () => {
    const words: TimedWord[] = [
      ['turn/start', {}],
      ['session/paused', { reason: 'budget' }],
    ];
    for (let seq = 2; seq <= 194; seq += 1) words.push(['llm/usage', USAGE_DATA]);
    // 坏行：seq 100（首段内单行）与 seq 3..98（恰是第二段 96 行——读面给空；段界：〔99..194〕/〔3..98〕/〔0..2〕）
    const reading = await probe(words, (db, sessionId) => {
      db.prepare('UPDATE events SET data = ? WHERE session_id = ? AND seq = ?').run('{bad', sessionId, 100);
      db.prepare('UPDATE events SET data = ? WHERE session_id = ? AND seq BETWEEN ? AND ?').run(
        '{bad',
        sessionId,
        3,
        98,
      );
    });
    expect(reading.warns.filter((message) => message.includes('跳过坏行')).length).toBe(97); // 96 + 1 坏行皆留痕
    expect(reading.live).toBe('paused'); // 整段坏行不致窗尽——续接前段落到停靠词
    expect(reading.outOfRange).toBe(0);
    // 坏行恰为态词时读到更早态词（数据损坏面）：停靠词自身坏 → 落到 turn/start → running
    const corruptPark = await probe(words, (db, sessionId) => {
      db.prepare('UPDATE events SET data = ? WHERE session_id = ? AND seq = ?').run('{bad', sessionId, 1);
    });
    expect(corruptPark.live).toBe('running');
    expect(corruptPark.warns.filter((message) => message.includes('跳过坏行')).length).toBeGreaterThanOrEqual(1);
  });

  it('帽计已读行数——坏行不耗帽：2,000 条中性行 + 一整段坏行之后的停靠词仍在帽内 → paused、24 读 2,003 行（帽按段宽计则 2,048 达帽、误落 idle）', async () => {
    // seq 0 turn/start · 1 paused · 2..97 中性词〔装载前整段改坏——读面跳过〕· 98..2097 中性词（2,000 行）
    const words: TimedWord[] = [
      ['turn/start', {}],
      ['session/paused', { reason: 'budget' }],
    ];
    for (let seq = 2; seq <= 2_097; seq += 1) words.push(['llm/usage', USAGE_DATA]);
    const reading = await probe(words, (db, sessionId) => {
      db.prepare('UPDATE events SET data = ? WHERE session_id = ? AND seq BETWEEN ? AND ?').run(
        '{bad',
        sessionId,
        2,
        97,
      );
    });
    expect(reading.live).toBe('paused');
    expect({ queries: reading.queries, rows: reading.rows }).toEqual({ queries: 24, rows: 2_003 }); // 1 精确尾读 + 23 段读 2,002 行（2,000 中性行 + turn/start + 停靠词）
    expect(reading.outOfRange).toBe(0);
    expect(reading.distinctSegmentSeqs).toBe(2_002);
  });
});
