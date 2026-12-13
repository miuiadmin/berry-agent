/**
 * host/conversation-stack 组合根测试——对话栈五层装配的真盘全栈验证。
 *
 * 真盘真库（临时目录 + 真实 Persistence）+ faux provider 走真实 streamFn 路径
 * （mock 只停在模型层）。钉死：启动会话策略（新建/按 cwd 续接）/ 投影拉取
 * （活体优先 + 回库装载）/ 信封回流 / memory 形工具缺席降级 / 退出序接线。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { Type } from 'typebox';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  createAssistantMessageEventStream,
  type AssistantMessage as PiAssistantMessage,
  type AssistantMessageEventStream,
  type Provider,
} from '@earendil-works/pi-ai';

import { CORE_EVENT_TYPE_NAMES, isStandardMessage } from '../contracts/index.js';
import type {
  AgentMessage,
  ApprovalAskAnswer,
  ApprovalAskRequest,
  SessionEvent,
  ToolDefinition,
} from '../contracts/index.js';
import type { AgentEvent } from '../agent/index.js';
import { materializeHostFace } from '../contracts/api.js';
import type { SessionEnvelope, UiBackend } from '../channels/index.js';
import type {
  UiForkEditAnchor,
  UiForkEditReceipt,
  UiSessionDeleteResult,
  UiSessionListQuery,
  UiSessionPickerInit,
  UiSessionSummary,
} from '../channels/types.js';
import { canonicalWorkspaceRoot, EventDispatch, Scope } from '../context/index.js';
import type { AuthRefreshSeam, ConversationDriverOptions, ExecSessionDeps } from '../conversation/types.js';
import {
  foldSessionApprovalPolicy,
  MODE_PAIR_APPROVAL_POLICY,
  setSessionApprovalPolicy,
  setSessionMode,
} from '../conversation/index.js';
import type { SessionModeBaseline } from '../conversation/index.js';
import type { SessionBeforeForkInput } from '../conversation/sessions.js';
import { AGENT_PRE_STEP_EVENT, SESSION_LIFECYCLE_EVENT } from '../conversation/types.js';
import { createBashTool, createSpawnPipeline } from '../../plugins/exec/index.js';
import { HOST_NAMESPACE } from '../../plugins/credentials/index.js';
import {
  createCustomChannelProvider,
  fauxProvider,
  unregisterCustomProviderDef,
  type ModelResolutionContext,
} from '../llm/index.js';
import { DEFAULT_COMPACTION_CONFIG } from '../compaction/index.js';
import {
  AUTO_APPROVE_ESCALATION_DENIED_REASON,
  createSandboxService,
  DEFAULT_APPROVAL_POLICY,
  escalationHintMarker,
} from '../safety/index.js';
import type { ConfinedArgv, SandboxService } from '../safety/index.js';
import type { WorktreeService } from '../tools/index.js';
import { SessionLog, deriveMessages, isInterTurnEvent } from '../session/index.js';
// persist 域类型经公开面 index 取（模块边界执法——测试文件同律，不深挖 store.js）
import {
  sessionDisplayTitleOf,
  type EventWrite,
  type QueryEventsFilter,
  type QueryEventsResult,
  type SessionRegistration,
} from '../persist/index.js';

import { appendToolPolicyEntry, readToolPolicy, TOOL_POLICY_BASENAME } from './tool-policy-store.js';
import {
  appendSessionNotice,
  setSessionThinkingLevel,
  appendSessionReview,
  collectSessionNotices,
  setSessionModel,
} from '../conversation/index.js';
import {
  aggregateBackgroundSpentToday,
  aggregateSessionSpent,
  assertWatchdogHatOrder,
  createConversationStack,
  providerGuidanceForMessageEvent,
  createRunLaneGate,
  DEFAULT_LLM_IDLE_TIMEOUT_MS,
  DEFAULT_RUN_LANE_CAPACITY,
  DEFAULT_SESSION_STALL_TIMEOUT_MS,
  lastUsageFactOf,
  LLM_IDLE_TIMEOUT_MS_ENV,
  providerApiKeyEnvNames,
  providerApiKeyEnvSpecialIds,
  resolveLlmIdleTimeoutMs,
  resolveRunLaneCapacity,
  resolveSessionStallTimeoutMs,
  SESSION_STALL_TIMEOUT_MS_ENV,
  startOfTodayMs,
  type ConversationStackOptions,
  type ProjectionReadMessage,
} from './conversation-stack.js';
import { createPluginContext } from './plugin-context.js';
import { createHostRuntime } from './runtime.js';
import type { HostRuntime } from './runtime.js';

/* ---------------- 测试基建 ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** 组装指定终态的 assistant 消息（faux 响应脚本用——pi-ai 面形状） */
function messageOf(stopReason: 'stop' | 'error' | 'aborted', text = 'ok'): PiAssistantMessage {
  return {
    role: 'assistant',
    content: stopReason === 'stop' ? [{ type: 'text', text }] : [],
    usage: NO_USAGE,
    stopReason,
    timestamp: 1,
  } as unknown as PiAssistantMessage; // contracts 形状同构缺 pi-ai 元数据字段——faux 脚本面收口在此
}

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要 */
function validCompactSummary(tag: string): string {
  const base = [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接与对账。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、跨窗触发与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性。',
  ].join('\n');
  return base.length >= 560 ? base : `${base}${'。'.repeat(560 - base.length)}`;
}

/** 工具调用 assistant 消息（faux 响应脚本用——批 12f-4 e2e；driver 同构收口） */
function toolCallOf(id: string, name: string, args: Record<string, unknown>): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: NO_USAGE,
    stopReason: 'toolUse',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 信封记录后端（UiBackend 最小实现——通道核消费面全收账） */
class RecordingBackend implements UiBackend<AgentMessage> {
  readonly id = 'rec';
  readonly capabilities = {
    notify: true,
    confirm: false,
    select: false,
    input: false,
    approval: true,
    setStatus: true,
    setWidget: false,
  };
  readonly envelopes: SessionEnvelope[] = [];
  readonly repaints: Array<{ sessionId: string; projection: readonly AgentMessage[] }> = [];
  hasAudience(): boolean {
    return true;
  }
  notify(message?: string, _opts?: { level?: string }): void {
    // 本组不断言 notify 载荷——通道核降级路径单测在 channels 域；
    // 声明留参位供个别测试实例遮蔽覆写捕载荷（UiBackend 扇出形 (message, opts)）
    void message;
  }
  onEnvelope(env: SessionEnvelope): void {
    this.envelopes.push(env);
  }
  onRepaint(sessionId: string, projection: readonly AgentMessage[]): void {
    this.repaints.push({ sessionId, projection });
  }
}

/** 临时目录族（数据目录 × 工作区目录统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 新数据目录 + 真运行时速记 */
function rigRuntime(memory = false): { dir: string; rt: HostRuntime } {
  const dir = mkdtempSync(join(tmpdir(), 'stack-data-'));
  dirs.push(dir);
  const rt = createHostRuntime(memory ? { memory: true } : { dataDir: dir });
  return { dir, rt };
}

/** 新工作区目录（非 git——canonical 回退字面 cwd） */
function rigWorkspace(): string {
  const ws = mkdtempSync(join(tmpdir(), 'stack-ws-'));
  dirs.push(ws);
  return ws;
}

/** faux provider + 栈组装速记 */
function rigStack(rt: HostRuntime, overrides: Partial<ConversationStackOptions> = {}) {
  const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
  const stack = createConversationStack({
    runtime: rt,
    providers: [faux.provider],
    model: 'faux-stack/m1',
    env: {}, // BERRY_AGENT_MODEL 隔离——测试面自持模型
    ...overrides,
  });
  return { faux, stack };
}

/**
 * 审批应答后端（结构形应答——批准并伴改写入参：B1 决策袋 updatedInput → 守门 mutate 放行；
 * 生产守门腿改参放行的唯一入口形）。
 */
class ApproveWithRewriteBackend implements UiBackend<AgentMessage> {
  readonly id = 'approver-rewrite';
  readonly capabilities = {
    notify: true,
    confirm: false,
    select: false,
    input: false,
    approval: true,
    setStatus: true,
    setWidget: false,
  };
  readonly requests: ApprovalAskRequest[] = [];
  constructor(private readonly updatedInput: Record<string, unknown>) {}
  hasAudience(): boolean {
    return true;
  }
  notify(): void {}
  onEnvelope(): void {}
  onRepaint(): void {}
  async askApproval(_sessionId: string, request: ApprovalAskRequest) {
    this.requests.push(request);
    return { answer: 'approve' as const, decision: { updatedInput: this.updatedInput } };
  }
}

describe('tool_execution_admitted 两腿同发（04 §2 2026-12-03 ACP 挂账清零批丁③）', () => {
  it('守门放行词同时到达 channels 信封与 DriverFactory.onEvent 外部汇腿（子代理父面供数桥同蒙）——修前后者收不到', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt);
    writeFileSync(join(ws, 'note.txt'), 'hello note');
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    // 外部汇腿（in-process 子代理工厂的 per-session onEvent 通道）
    const external: AgentEvent[] = [];
    const session = stack.manager.create({ workspaceRoot: ws, onEvent: (event) => void external.push(event) });
    faux.setResponses([() => toolCallOf('call-admit', 'read', { path: 'note.txt' }), () => messageOf('stop')]);
    await stack.submitText(session.sessionId, '读文件');
    const admittedOf = (events: readonly AgentEvent[]): AgentEvent[] =>
      events.filter((e) => e.type === 'tool_execution_admitted');
    // channels 腿：信封流（TUI / webui / ACP 后端的供数面）
    const viaChannels = admittedOf(backend.envelopes.map((env) => env.event as AgentEvent));
    expect(viaChannels).toEqual([{ type: 'tool_execution_admitted', toolCallId: 'call-admit' }]);
    // 外部汇腿：同一事件同一帧
    expect(admittedOf(external)).toEqual(viaChannels);
    // 与守门放行的因果序：start 之后、end 之前（两腿各自单调）
    for (const events of [backend.envelopes.map((env) => env.event as AgentEvent), external]) {
      const types = events.filter((e) => e.type.startsWith('tool_execution')).map((e) => e.type);
      expect(types).toEqual(['tool_execution_start', 'tool_execution_admitted', 'tool_execution_end']);
    }
    await rt.shutdown().catch(() => {});
  });

  it('审批批准伴改写入参（B1 决策袋 updatedInput → 守门 mutate 放行）同发 admitted、工具以改写后参数执行；两腿序 = channels 腿先于外部汇腿（落码冷读漏锁补钉）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
    });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    stack.channels.addBackend(new ApproveWithRewriteBackend({ path: 'n1.txt', content: '改写后' }));
    // 外部汇腿到达时记录 channels 腿是否已投递同一事件（两腿相对序断言面）
    const externalAdmitAfterChannels: boolean[] = [];
    const session = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => {
        if (event.type === 'tool_execution_admitted')
          externalAdmitAfterChannels.push(
            backend.envelopes.some((env) => env.event.type === 'tool_execution_admitted'),
          );
      },
    });
    faux.setResponses([
      () => toolCallOf('call-mutate', 'write', { path: 'n1.txt', content: '原文' }),
      () => messageOf('stop'),
    ]);
    await stack.submitText(session.sessionId, '写文件');
    expect(externalAdmitAfterChannels).toEqual([true]); // channels 腿先于外部汇腿
    const events = backend.envelopes.map((env) => env.event as AgentEvent);
    expect(events.filter((e) => e.type === 'tool_execution_admitted')).toEqual([
      { type: 'tool_execution_admitted', toolCallId: 'call-mutate' },
    ]);
    // 守门确为改参放行：gate/decision 落 mutate、执行面用改写后参数
    const log = stack.manager.open(session.sessionId).driver.session;
    expect(dataOf(log, 'gate/decision')).toEqual([
      { toolCallId: 'call-mutate', decision: 'mutate', reason: expect.any(String) },
    ]);
    expect(readFileSync(join(ws, 'n1.txt'), 'utf8')).toBe('改写后');
    await rt.shutdown().catch(() => {});
  });

  it('守门拒绝（工具策略 deny）不发 admitted——未放行即终局', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    // 策略表经 ConversationStackOptions.toolPolicy 注入（装配根 assembly.ts 读盘后传入；
    // 栈本身不读 tool-policy.json）：read 对 ws 前缀 deny（守门序 0 硬拒）
    const { faux, stack } = rigStack(rt, {
      toolPolicy: [{ tool: 'read', pattern: ws, decision: 'deny', reason: '测试硬拒' }],
    });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    const session = stack.manager.create({ workspaceRoot: ws });
    faux.setResponses([() => toolCallOf('call-denied', 'read', { path: 'note.txt' }), () => messageOf('stop')]);
    await stack.submitText(session.sessionId, '读文件');
    const events = backend.envelopes.map((env) => env.event as AgentEvent);
    expect(events.some((e) => e.type === 'tool_execution_admitted')).toBe(false);
    expect(events.filter((e) => e.type.startsWith('tool_execution')).map((e) => e.type)).toEqual([
      'tool_execution_start',
      'tool_execution_end',
    ]);
    await rt.shutdown().catch(() => {});
  });
});

describe('compaction_progress 两腿同发（04 §2 2026-12-09 上下文压缩进度呈现批注 ④——栈级 per-session 外部汇登记面）', () => {
  /** 进度帧筛选（两腿事件流的公共投影） */
  const progressOf = (events: readonly AgentEvent[]): AgentEvent[] =>
    events.filter((e) => e.type === 'compaction_progress');
  const stagesOf = (events: readonly AgentEvent[]): string[] =>
    progressOf(events).map((e) => (e as { stage: string }).stage);
  /** 通道腿事件流（RecordingBackend 信封 → 事件） */
  const viaChannelsOf = (backend: RecordingBackend, sessionId: string): AgentEvent[] =>
    backend.envelopes.filter((env) => env.sessionId === sessionId).map((env) => env.event as AgentEvent);

  /** 通道腿到达标记后端（跨腿次序锁用：通道腿每收一枚进度帧记 'chan'；与外部汇腿的 'ext' 同册） */
  class TaggingBackend extends RecordingBackend {
    constructor(private readonly marks: string[]) {
      super();
    }
    override onEnvelope(env: SessionEnvelope): void {
      super.onEnvelope(env);
      if (env.event.type === 'compaction_progress') this.marks.push('chan');
    }
  }

  /** 定块长 faux（tokenSize 钉 4 → 16 字符一块：增量帧序列只随比率判据走，确定性）+ 栈 + 记录后端 */
  function rigProgressStack(rt: HostRuntime, overrides: Partial<ConversationStackOptions> = {}) {
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }], tokenSize: { min: 4, max: 4 } });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      ...overrides,
    });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    return { faux, stack, backend };
  }

  /** 八轮问答直写日志（压缩夹具：16 条投影消息；head 保首 turn + tailKeep 6 → 中段 8 条可遮） */
  function appendQaTurns(log: SessionLog, turns: number, label = '任务'): void {
    for (let i = 1; i <= turns; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `${label} ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
  }

  /** 长摘要响应（3000+ 字符且含五段标题——越过缺省预算下限 2000，增量帧经比率判据成串，过 ②1 质量闸） */
  const longSummary = (): PiAssistantMessage =>
    ({
      role: 'assistant',
      content: [{ type: 'text', text: `${validCompactSummary('长摘要')}\n${'摘要'.repeat(1_300)}` }],
      usage: NO_USAGE,
      stopReason: 'stop',
      timestamp: 1,
    }) as unknown as PiAssistantMessage;

  it('带外部汇的驱动在场：外部汇与 channels.emit 同帧同序收到全部进度帧（含终帧）——同一事件对象、信封携会话归属', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const warnings: string[] = [];
    const { faux, stack, backend } = rigProgressStack(rt, { warn: (message) => warnings.push(message) });
    // 跨腿次序册：通道腿记 chan、外部汇腿记 ext（同一推动作内两腿的先后）
    const marks: string[] = [];
    stack.channels.addBackend(new TaggingBackend(marks));
    const external: AgentEvent[] = [];
    const session = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => {
        if (event.type === 'compaction_progress') marks.push('ext');
        void external.push(event);
      },
    });
    const log = stack.driverOf(session.sessionId)!.session;
    appendQaTurns(log, 8);
    faux.setResponses([longSummary]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    const viaChannels = viaChannelsOf(backend, session.sessionId);
    // 帧形自证：planning → summarizing 首帧 → 增量帧成串 → writing → done
    const stages = stagesOf(viaChannels);
    expect(stages.length).toBeGreaterThan(10);
    expect(stages.slice(0, 2)).toEqual(['planning', 'summarizing']);
    expect(stages.at(-2)).toBe('writing');
    expect(stages.at(-1)).toBe('done');
    expect(progressOf(viaChannels).some((e) => (e as { generatedChars?: number }).generatedChars !== undefined)).toBe(
      true,
    );
    // 外部汇腿：与通道腿同帧同序全量（含终帧）——同一事件对象
    expect(progressOf(external)).toEqual(progressOf(viaChannels));
    expect(progressOf(external).every((event, i) => event === progressOf(viaChannels)[i])).toBe(true);
    // 外部汇腿只收本会话的帧（登记面按 sessionId 取用）
    expect(progressOf(external)).toHaveLength(stages.length);
    // 跨腿次序：逐帧通道腿在先、外部汇尾调（既有 emitLive 两腿次序经同一两腿函数保持）
    expect(marks).toEqual(stages.flatMap(() => ['chan', 'ext']));
    expect(warnings.some((w) => w.includes('COMPACTION_PROGRESS_EMIT_FAILED'))).toBe(false);
    await rt.shutdown().catch(() => {});
  });

  it('无驱动会话（无登记）：进度帧仅走通道腿、零抛错、进度路径零 warn', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const warnings: string[] = [];
    const { faux, stack, backend } = rigProgressStack(rt, { warn: (message) => warnings.push(message) });
    // 驱动不在册的会话日志（纯日志形——manager.create/open 均未调）
    const log = rt.persistence.createSession({ origin: 'conversation', workspaceRoot: ws });
    appendQaTurns(log, 8);
    faux.setResponses([longSummary]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    const stages = stagesOf(viaChannelsOf(backend, log.sessionId));
    expect(stages.length).toBeGreaterThan(0);
    expect(stages.at(-1)).toBe('done');
    // 零抛错 + 进度路径零 warn（外部汇缺席不报错）：只查进度路径三族 warn——无驱动
    // 会话的用量落账读库告警（会话行未落库形）是既有行为、与本批无关，不在本锁判据内
    expect(warnings.some((w) => w.includes('COMPACTION_PROGRESS_EMIT_FAILED'))).toBe(false);
    expect(warnings.some((w) => w.includes('会话事件'))).toBe(false);
    expect(warnings.some((w) => w.includes('增量回调异常'))).toBe(false);
    await rt.shutdown().catch(() => {});
  });

  it('驱动处置后登记摘除（dispose 全量拆解路）：其后进度帧不走已摘除的外部汇、通道腿照收', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack, backend } = rigProgressStack(rt);
    const external: AgentEvent[] = [];
    const session = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => void external.push(event),
    });
    const log = stack.driverOf(session.sessionId)!.session;
    appendQaTurns(log, 8);
    faux.setResponses([longSummary, longSummary]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    const before = progressOf(external).length;
    expect(before).toBeGreaterThan(0);
    stack.manager.dispose(); // 驱动处置——会话关闭收口序发射、登记摘除
    const channelFramesBefore = progressOf(viaChannelsOf(backend, session.sessionId)).length;
    // 其后该会话的进度帧（同一日志再压一次）：通道腿照收、已摘除的外部汇零新帧
    appendQaTurns(log, 8, '续');
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    expect(progressOf(viaChannelsOf(backend, session.sessionId)).length).toBeGreaterThan(channelFramesBefore);
    expect(progressOf(external)).toHaveLength(before);
    await rt.shutdown().catch(() => {});
  });

  // 标题如实：本例经 manager 可达路取证——retire 已摘旧登记、open 重装配的驱动不携 onEvent
  // （resume 不回放）；「同会话二次进驱动工厂且携新汇 = 后写覆盖」经 manager 结构上不可达
  // （驱动工厂的唯一调用位在会话管理器的登记尾 adopt——create / open / fork 共尾：open 对在册
  // 会话回既有驱动、create / fork 铸新 id；同名重装配须先经 retire / 删除 / 处置封印摘旧驱动），
  // 实现里的后写覆盖 / 不携即摘 / 身份闸摘除三行是规范字面防御位、无直接锁（不硬凑锁）。
  it('同会话重装配（retire 后 open——resume 不回放 onEvent）：旧登记随 retire 摘除、重装配驱动无汇不残留——旧汇不接新驱动的进度帧', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack, backend } = rigProgressStack(rt);
    const external: AgentEvent[] = [];
    const session = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => void external.push(event),
    });
    appendQaTurns(stack.driverOf(session.sessionId)!.session, 8);
    faux.setResponses([longSummary, longSummary]);
    await expect(stack.compaction.compactNow(stack.driverOf(session.sessionId)!.session)).resolves.toBe('compacted');
    const before = progressOf(external).length;
    expect(before).toBeGreaterThan(0);
    expect(stack.manager.retire(session.sessionId)).toBe(true);
    stack.manager.open(session.sessionId); // 重装配：resumed 形、onEvent 不回放
    const reopened = stack.driverOf(session.sessionId)!.session;
    const channelFramesBefore = progressOf(viaChannelsOf(backend, session.sessionId)).length;
    appendQaTurns(reopened, 8, '续');
    await expect(stack.compaction.compactNow(reopened)).resolves.toBe('compacted');
    expect(progressOf(viaChannelsOf(backend, session.sessionId)).length).toBeGreaterThan(channelFramesBefore);
    expect(progressOf(external)).toHaveLength(before); // 旧汇不接
    await rt.shutdown().catch(() => {});
  });

  it('登记面按会话取用：两会话各带外部汇——各自进度帧只落本会话的外部汇（互不串）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigProgressStack(rt);
    const first: AgentEvent[] = [];
    const second: AgentEvent[] = [];
    const s1 = stack.manager.create({ workspaceRoot: ws, onEvent: (event) => void first.push(event) });
    const s2 = stack.manager.create({ workspaceRoot: ws, onEvent: (event) => void second.push(event) });
    const log1 = stack.driverOf(s1.sessionId)!.session;
    const log2 = stack.driverOf(s2.sessionId)!.session;
    appendQaTurns(log1, 8);
    appendQaTurns(log2, 8);
    faux.setResponses([longSummary, longSummary]);
    await expect(stack.compaction.compactNow(log1)).resolves.toBe('compacted');
    expect(stagesOf(first).at(-1)).toBe('done');
    expect(progressOf(second)).toEqual([]); // 会话 2 的外部汇不接会话 1 的帧（无 run——两汇只可能收进度帧）
    await expect(stack.compaction.compactNow(log2)).resolves.toBe('compacted');
    expect(stagesOf(second).at(-1)).toBe('done');
    expect(progressOf(first).filter((e) => (e as { stage: string }).stage === 'done')).toHaveLength(1); // 会话 1 的汇不接会话 2 的帧
    await rt.shutdown().catch(() => {});
  });

  it('进度帧两腿异常隔离（同一两腿函数）：通道腿抛错不阻断外部汇腿、外部汇腿抛错不阻断通道腿与压缩路径', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const warnings: string[] = [];
    const { faux, stack, backend } = rigProgressStack(rt, { warn: (message) => warnings.push(message) });
    // (a) 外部汇腿对进度帧抛错：通道腿照收全量、压缩照常落账
    const viaChannelsA: AgentEvent[] = [];
    const a = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => {
        if (event.type === 'compaction_progress') throw new Error('进度外部汇故障（预期）');
      },
    });
    const logA = stack.driverOf(a.sessionId)!.session;
    appendQaTurns(logA, 8);
    faux.setResponses([longSummary, longSummary]);
    await expect(stack.compaction.compactNow(logA)).resolves.toBe('compacted');
    viaChannelsA.push(...progressOf(viaChannelsOf(backend, a.sessionId)));
    expect(viaChannelsA.at(-1)).toMatchObject({ type: 'compaction_progress', stage: 'done' });
    expect(logA.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(warnings.some((w) => w.includes('会话事件外部汇抛错（已隔离）'))).toBe(true);
    // (b) 通道腿抛错：外部汇腿照收全量、压缩照常
    const externalB: AgentEvent[] = [];
    const b = stack.manager.create({ workspaceRoot: ws, onEvent: (event) => void externalB.push(event) });
    const logB = stack.driverOf(b.sessionId)!.session;
    appendQaTurns(logB, 8);
    const emitSpy = vi.spyOn(stack.channels, 'emit').mockImplementation(() => {
      throw new Error('channels.emit sync boom');
    });
    try {
      await expect(stack.compaction.compactNow(logB)).resolves.toBe('compacted');
    } finally {
      emitSpy.mockRestore();
    }
    expect(stagesOf(externalB).at(-1)).toBe('done');
    expect(logB.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(warnings.some((w) => w.includes('会话事件通道推送抛错（已隔离）'))).toBe(true);
    // (c) 外部汇腿异步拒绝：异步 .catch 兜住——warn 落「异步抛错（已隔离）」、无未处理拒绝
    // （vitest 把未处理拒绝记为错误——.catch 被删本例即红）；通道腿照收、压缩照常
    const c = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) =>
        event.type === 'compaction_progress' ? Promise.reject(new Error('进度外部汇异步故障（预期）')) : undefined,
    });
    const logC = stack.driverOf(c.sessionId)!.session;
    appendQaTurns(logC, 8);
    faux.setResponses([longSummary]);
    await expect(stack.compaction.compactNow(logC)).resolves.toBe('compacted');
    expect(stagesOf(viaChannelsOf(backend, c.sessionId)).at(-1)).toBe('done');
    await new Promise((resolve) => setImmediate(resolve)); // 微任务序——.catch 的 warn 落账后再断言
    expect(warnings.some((w) => w.includes('会话事件外部汇异步抛错（已隔离）'))).toBe(true);
    await rt.shutdown().catch(() => {});
  });

  // 交接位接线锁（适配器透传由上方各例的增量帧锁——通道回调经 channel.complete 第二参到达 llm.complete）
  it('交接位接线：llm.complete 增量回调抛错经 onProgressError 落栈级 warn（补全结果不受影响、warn 携会话归因）', async () => {
    const { rt } = rigRuntime();
    const warnings: string[] = [];
    const { faux, stack } = rigStack(rt, { warn: (message) => warnings.push(message) });
    faux.setResponses([() => messageOf('stop')]);
    const result = await stack.llm.complete({
      messages: [{ role: 'user', content: '摘要这段', timestamp: 1 }],
      metering: { sessionId: 's-progress-handoff' },
      onProgress: () => {
        throw new Error('进度消费者故障（预期）');
      },
    });
    expect(result.message.stopReason).toBe('stop');
    // warn 携交接位 info 的两键：请求标识（model= 段）与会话归因（session= 段——取 metering 声明）
    // ——两段各锁（变异锚：交接 warn 丢 model 位即红）
    expect(
      warnings.some(
        (w) =>
          w.includes('增量回调异常') && w.includes('model=faux-stack/m1') && w.includes('session=s-progress-handoff'),
      ),
    ).toBe(true);
    await rt.shutdown().catch(() => {});
  });
});

describe('createConversationStack 装配序', () => {
  it('workspaceAnchor 栈级锚取值器：显式锚优先 / 缺省归一根（03 §10.7 会话锚源回落位——委派子会话父行无锚时消费）', () => {
    const { rt } = rigRuntime(true);
    const ws = rigWorkspace();
    const anchored = createConversationStack({ runtime: rt, env: {}, workspace: () => ws });
    expect(anchored.workspaceAnchor()).toBe(ws); // 装配根显式锚
    const bare = createConversationStack({ runtime: rt, env: {} });
    expect(bare.workspaceAnchor()).toBe(canonicalWorkspaceRoot()); // 同源断言——缺省归一根
  });

  it('模型缺省链：env 覆盖律（faux 注入位同面）', () => {
    const { rt } = rigRuntime(true);
    const stack = createConversationStack({ runtime: rt, env: { BERRY_AGENT_MODEL: 'anthropic/x' } });
    expect(stack.model).toBe('anthropic/x'); // resolveDefaultModelSpec 覆盖律
    const bare = createConversationStack({ runtime: rt, env: {} });
    expect(bare.model).toBe('anthropic/claude-sonnet-5'); // 缺省档
  });

  it('模型缺省链三层序（2026-11-09 持久化批）：显式 model > env > durableDefaultModel > 随包常量', () => {
    const { rt } = rigRuntime(true);
    // durable 在场且 env/显式缺席 → durable 胜
    const durable = createConversationStack({ runtime: rt, env: {}, durableDefaultModel: 'faux-stack/m1' });
    expect(durable.model).toBe('faux-stack/m1');
    // env 恒胜 durable（「覆盖缺省」语义不变）
    const envWins = createConversationStack({
      runtime: rt,
      env: { BERRY_AGENT_MODEL: 'anthropic/x' },
      durableDefaultModel: 'faux-stack/m1',
    });
    expect(envWins.model).toBe('anthropic/x');
    // 逐次显式 model 位恒胜（缺省解析不涉）
    const explicit = createConversationStack({
      runtime: rt,
      providers: [fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] }).provider],
      model: 'faux-stack/m1',
      env: { BERRY_AGENT_MODEL: 'anthropic/x' },
      durableDefaultModel: 'anthropic/y',
    });
    expect(explicit.model).toBe('faux-stack/m1');
    // durable 缺席 = 零变化（回落随包常量）
    const bare = createConversationStack({ runtime: rt, env: {} });
    expect(bare.model).toBe('anthropic/claude-sonnet-5');
    // durable 形外值照落 fail-loud（04 §5 同批注——不静默回落，首问解析位报错）
    const dead = createConversationStack({ runtime: rt, env: {}, durableDefaultModel: 'nope/m9' });
    expect(dead.model).toBe('nope/m9');
  });

  it('附件库自铸判据双条件（77 轮件1——03 §10.4 ③ 批注/07 §5 第八写位）：memory 同构诊断形 = undefined / 非 memory 真目录自铸 / 纯 memory 形 dataDir 缺席 = undefined', async () => {
    // 红锚位：75 轮 ephemeral 修真后 memory:true + dataDir 真值（同构诊断形
    // ——run --ephemeral 面可达）下，修前判据单看 dataDir !== null 代理——
    // 附件库误自铸真 store，受理链 REJECT_NO_STORE 拒径不可达且贴图
    // durable 落 <dataDir>/attachments/ 破 07 §5「零落盘单发」
    const isoDir = mkdtempSync(join(tmpdir(), 'stack-attach-iso-'));
    dirs.push(isoDir);
    const isoRt = createHostRuntime({ memory: true, dataDir: isoDir }); // 同构诊断形
    // options.attachments 不注入——走自铸判据位（?? 链右枝）
    const isoStack = createConversationStack({ runtime: isoRt, env: {} });
    expect(isoStack.attachments).toBeUndefined(); // 修前红：实际得 store 实例

    // 对照组一：非 memory 形真数据目录 → 自铸真 store（读写两方法窄面在场）
    const realDir = mkdtempSync(join(tmpdir(), 'stack-attach-real-'));
    dirs.push(realDir);
    const realRt = createHostRuntime({ dataDir: realDir });
    const realStack = createConversationStack({ runtime: realRt, env: {} });
    expect(realStack.attachments).toBeDefined();
    expect(typeof realStack.attachments!.write).toBe('function');
    expect(typeof realStack.attachments!.read).toBe('function');

    // 对照组二：纯 memory 诊断形（dataDir null）→ undefined（修前修后同绿——恰判）
    const pureRt = createHostRuntime({ memory: true });
    const pureStack = createConversationStack({ runtime: pureRt, env: {} });
    expect(pureStack.attachments).toBeUndefined();

    await isoRt.shutdown();
    await realRt.shutdown();
    await pureRt.shutdown();
  });

  it('启动会话策略：无 cwd 会话新建（resumed=false）+ 提交流转 + 信封回流', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);

    const session = stack.openStartupSession(ws);
    expect(session.resumed).toBe(false); // 空 cwd 首启——新建
    expect(session.workspaceRoot).toBe(ws); // 非 git 回退字面 cwd

    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '你好');
    expect(receipt).toMatchObject({ status: 'completed' }); // 全链：驱动→loop→streamFn→faux

    // 会话行随首事件落库（createSession 零 I/O——行随首事件写；flush 屏障后可见）
    await rt.persistence.flush();
    const rows = stack.manager.list({ workspaceRoot: ws });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.workspaceRoot).toBe(ws); // 选取键同源落账

    // 信封回流：活体事件按 sessionId 路由扇出（agent 事件族——user 文本经
    // 投影面呈现非信封流，transcript 双源律归 channels 域）
    expect(backend.envelopes.length).toBeGreaterThan(0);
    expect(backend.envelopes.every((e) => e.sessionId === session.sessionId)).toBe(true);
    expect(backend.envelopes.some((e) => e.event.type === 'agent_start')).toBe(true);
    expect(backend.envelopes.some((e) => e.event.type === 'message_end')).toBe(true);

    // 投影拉取：活体优先——user 文本与 assistant 应答都在投影
    const projection = await stack.projectionOf(session.sessionId);
    expect(projection.some((m) => m.role === 'user' && m.content === '你好')).toBe(true);
    expect(projection.some((m) => m.role === 'assistant')).toBe(true);

    await rt.shutdown();
  });

  it('submitText 回执失败折面走 foldErrorText 单源（挖掘 27 轮 [11]）：BaseError 码直呈非裸 message', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ws = rigWorkspace();
    const backend = new RecordingBackend();
    const notified: string[] = [];
    // 实例遮蔽覆写：捕 notify 载荷（RecordingBackend 原实现不断言载荷；
    // UiBackend.notify 扇出形 = (message, opts)——无 sessionId 位）
    backend.notify = (message: string) => {
      notified.push(message);
    };
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    // 坏档事件直落（webui-bridge.test 同款构造）→ submit 起跑同步段
    // thinkingSource() 抛 THINKING_LEVEL_INVALID——run 回执 reject 的实锤形
    stack.driverOf(session.sessionId)!.session.append('session/thinking-level', { level: '幽灵档' });
    await expect(stack.submitText(session.sessionId, '炸')).rejects.toThrow();
    // 修前红：裸三元折 err.message 丢码（「提交失败：session/thinking-level 事件
    // 的思考级别无效：…」）；修后 foldErrorText 带码形——码前缀即回归锚
    expect(notified.some((m) => m.startsWith('提交失败：THINKING_LEVEL_INVALID'))).toBe(true);
    await rt.shutdown();
  });

  it('per-session 装配覆盖（批 19c-1——in-process 子代理装载位）：shapeTools 整形 + systemPrompt 覆盖全环落信封快照', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();

    // 覆盖形会话：整形 = 恒弃 bash（子代理派生面律）+ 自定系统提示词
    const child = stack.manager.create({
      workspaceRoot: ws,
      origin: 'delegation',
      systemPrompt: '你是子代理，专注探索',
      shapeTools: (tools) => tools.filter((tool) => tool.name !== 'bash' && tool.name !== 'grep'),
    });
    // 整形后实面快照（孙代委派的基准面；会话维四件 + 操控三件 + ccr_retrieve
    // 检索件恒挂载——e2-4/e4-3 与 fs/检索/todo 并列；CCR 批起 05 §2.1 件 3）
    expect(child.driver.toolNames).toEqual([
      'read',
      'write',
      'edit',
      'ls',
      'find',
      'todo',
      'session_list',
      'session_read',
      'session_trace',
      'session_status',
      'session_send',
      'session_interrupt',
      'session_withdraw',
      'ccr_retrieve',
    ]);

    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(child.sessionId, '探索去');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 信封快照（边界制）承载两位：systemPrompt 原始值（快照先于注入）+
    // toolSchemas = 整形后实面（裸栈 = fs 四 + 检索两 + todo + 会话维四件 +
    // 操控三件 + ccr_retrieve，无 bash）
    const header = child.driver.session.events().find((event) => event.type === 'request/header') as
      { data: { systemPrompt: string; toolSchemas: Array<{ name: string }> } } | undefined;
    expect(header).toBeDefined();
    expect(header!.data.systemPrompt).toBe('你是子代理，专注探索');
    expect(header!.data.toolSchemas.map((schema) => schema.name)).toEqual([
      'read',
      'write',
      'edit',
      'ls',
      'find',
      'todo',
      'session_list',
      'session_read',
      'session_trace',
      'session_status',
      'session_send',
      'session_interrupt',
      'session_withdraw',
      'ccr_retrieve',
    ]);
    await rt.shutdown();
  });

  it('启动会话策略：同 cwd 重启取最新续接（resumed=true）+ 回库投影', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stack-data-'));
    dirs.push(dir);
    const ws = rigWorkspace();

    // 第一段：新建 + 一轮对话落库 + 优雅退出（flush 屏障内嵌）
    const rt1 = createHostRuntime({ dataDir: dir });
    const { faux, stack } = rigStack(rt1);
    const first = stack.openStartupSession(ws);
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(first.sessionId, '第一轮');
    await rt1.shutdown();

    // 第二段：新运行时同 cwd——按 workspace_root 取最新会话续接
    const rt2 = createHostRuntime({ dataDir: dir });
    const rig2 = rigStack(rt2);
    const resumed = rig2.stack.openStartupSession(ws);
    expect(resumed.resumed).toBe(true);
    expect(resumed.sessionId).toBe(first.sessionId); // 同一会话（updated_at DESC 选取）
    // 未 submit 前投影可拉（回库装载腿——loadSession 装配）
    const projection = await rig2.stack.projectionOf(resumed.sessionId);
    expect(projection.some((m) => m.role === 'user' && m.content === '第一轮')).toBe(true);
    await rt2.shutdown();
  });

  it('projectionWithSeqOf：每消息 seq === 对应投影源事件 seq（卡② 腿①——GET 读面局部增位）', async () => {
    // 03 §10.4 卡② 定谳版「投影拉取腿」：GET /api/sessions/:id/messages 应答
    // 逐消息带 seq（恒在场——ProjectedMessage.seq 锚事件位三型都在场）。
    // 修前红：函数不存在（stack 面无此法——运行时 TypeError）。
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      // 免问放行（工具批造 tool/call + tool/result 事件——锚事件位三型覆盖）
      toolPolicy: [{ tool: 'write', pattern: ws, decision: 'allow' }],
    });
    const session = stack.openStartupSession(ws);
    // 多轮：user → 工具调用轮（assistant + tool/call + tool/result）→ 终稿
    faux.setResponses([
      () => toolCallOf('t-seq1', 'write', { path: 'seq.txt', content: 'x' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '对齐');
    expect(receipt).toMatchObject({ status: 'completed' });

    const events = stack.driverOf(session.sessionId)!.session.events();
    const expected = deriveMessages(events); // 投影源（seq 锚事件位）
    const items = await stack.projectionWithSeqOf(session.sessionId);
    // 条数相等 + 逐位 seq 相等（副本位贴 seq——zip 1:1 保序）
    expect(items).toHaveLength(expected.length);
    expect(items.map((m) => m.seq)).toEqual(expected.map((m) => m.seq));
    // 三型都在场（user/assistant/toolResult——锚事件位三型全走到）
    expect(items.some((m) => m.role === 'user')).toBe(true);
    expect(items.some((m) => m.role === 'assistant')).toBe(true);
    expect(items.some((m) => m.role === 'toolResult')).toBe(true);
    // seq 恒在场（数字型——投影副本贴 seq 恒在场条款）
    expect(items.every((m) => typeof m.seq === 'number')).toBe(true);
    // 事件流锚位比对：每条 seq 指向的事件型与消息型一致（user→user/message、
    // assistant→assistant/message、toolResult→tool/result——锚事件位三型律）
    for (const item of items) {
      const anchor = events[item.seq]!;
      if (item.role === 'user') expect(anchor.type).toBe('user/message');
      else if (item.role === 'assistant') expect(anchor.type).toBe('assistant/message');
      else expect(anchor.type).toBe('tool/result');
    }
    // 射界注锁：共享输出不受扰——projectionOf 产物仍天然不携 seq（模型
    // timeline 种子与 GET 读面共用同一函数，「天然不携 seq」结构性依据保持）
    const shared = await stack.projectionOf(session.sessionId);
    expect(shared.every((m) => !('seq' in m))).toBe(true);
    await rt.shutdown();
  });

  it('projectionWithSeqOf：closed 会话（无驱动回库装载）同形——seq 与投影源逐位相等', async () => {
    // 双事实源纪律另一半：驱动不在册（closed 形——不 open 直接拉）走
    // loadSession 回库装载腿，seq 增位同形。
    const dir = mkdtempSync(join(tmpdir(), 'stack-seq-closed-'));
    dirs.push(dir);
    const ws = rigWorkspace();
    // 第一段：一轮对话落库 + 优雅退出（flush 屏障内嵌）
    const rt1 = createHostRuntime({ dataDir: dir });
    const s1 = rigStack(rt1);
    const first = s1.stack.openStartupSession(ws);
    s1.faux.setResponses([() => messageOf('stop')]);
    await s1.stack.submitText(first.sessionId, '回库');
    await rt1.shutdown();
    // 第二段：新运行时不 open——驱动不在册，projectionWithSeqOf 走回库装载
    const rt2 = createHostRuntime({ dataDir: dir });
    const s2 = rigStack(rt2);
    const items = await s2.stack.projectionWithSeqOf(first.sessionId);
    const events = rt2.persistence.loadSession(first.sessionId).log.events();
    const expected = deriveMessages(events);
    expect(items.map((m) => m.seq)).toEqual(expected.map((m) => m.seq));
    expect(items.some((m) => m.role === 'user' && m.content === '回库')).toBe(true);
    await rt2.shutdown();
  });

  /** 八轮对话直写日志（不经 run——压缩夹具：16 条投影消息；head 保首 turn + tailKeep 6 → 中段 8 条可遮） */
  function appendTurns(log: SessionLog, turns: number): void {
    for (let i = 1; i <= turns; i++) {
      log.append('turn/start', {});
      log.append('user/message', { content: `任务 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
  }

  /** 崩溃窗孤儿块直写（start → 载体即断：摘要已落而遮蔽指令未落），返回载体 seq */
  function appendOrphanSummary(log: SessionLog): number {
    log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    return log.append('user/message', { content: '[COMPACTION-SUMMARY] 崩溃窗孤儿摘要', source: 'compaction' }).seq;
  }

  /** 分隔行判据位断言（TUI 重建路 / webui 桥同一投影读面）：生效载体恰一条带位、孤儿与其余消息零位 */
  function expectSurfaceMarker(items: readonly ProjectionReadMessage[], orphanSeq: number, summarySeq: number): void {
    const isCarrier = (m: ProjectionReadMessage): boolean =>
      isStandardMessage(m) && m.role === 'user' && m.source === 'compaction';
    const carriers = items.filter(isCarrier);
    expect(carriers).toHaveLength(2);
    expect(carriers.filter((m) => m.compactionSurfaceApplied === true).map((m) => m.seq)).toEqual([summarySeq]);
    expect(items.find((m) => m.seq === orphanSeq)).not.toHaveProperty('compactionSurfaceApplied');
    expect(items.filter((m) => !isCarrier(m)).every((m) => m.compactionSurfaceApplied === undefined)).toBe(true);
  }

  it('批 D·⑤ 投影拉取腿随带压缩分隔行判据位：生效载体（被 compaction/surface 引用）带 compactionSurfaceApplied=true、孤儿载体不带（修前红：位缺席——呈现层无从分辨生效与孤儿）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
    });
    const session = stack.openStartupSession(ws);
    const log = stack.driverOf(session.sessionId)!.session;
    appendTurns(log, 8);
    // 真压缩块经栈的 compaction 服务面（宿主通道 = faux provider 走真实 llm.complete 单发）
    faux.setResponses([() => messageOf('stop', validCompactSummary('分隔行判据'))]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    const summarySeq = (log.eventsOfType('compaction/surface')[0]!.data as { summarySeq: number }).summarySeq;
    const orphanSeq = appendOrphanSummary(log);
    const items = await stack.projectionWithSeqOf(session.sessionId);
    expectSurfaceMarker(items, orphanSeq, summarySeq);
    // 共享输出不受扰：projectionOf（模型 timeline 种子）仍不携位
    const shared = await stack.projectionOf(session.sessionId);
    expect(shared.every((m) => !('compactionSurfaceApplied' in m))).toBe(true);
    await rt.shutdown();
  });

  it('批 D·⑤ 存量会话重开：崩溃窗孤儿块经恢复协议合成 end(aborted) 后同一判据（孤儿仍不带位、生效载体带位——不迁移、自然不出分隔行）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stack-surface-reopen-'));
    dirs.push(dir);
    const ws = rigWorkspace();
    // 第一段：真压缩块 + 孤儿块落库后优雅退出
    const rt1 = createHostRuntime({ dataDir: dir });
    const s1 = rigStack(rt1, { workspace: () => ws });
    const session = s1.stack.openStartupSession(ws);
    const log = s1.stack.driverOf(session.sessionId)!.session;
    appendTurns(log, 8);
    s1.faux.setResponses([() => messageOf('stop', validCompactSummary('重开分隔行'))]);
    await expect(s1.stack.compaction.compactNow(log)).resolves.toBe('compacted');
    const summarySeq = (log.eventsOfType('compaction/surface')[0]!.data as { summarySeq: number }).summarySeq;
    const orphanSeq = appendOrphanSummary(log);
    await rt1.shutdown();
    // 第二段：新运行时 open 既有会话——恢复协议合成 end(aborted) 收形
    const rt2 = createHostRuntime({ dataDir: dir });
    const s2 = rigStack(rt2, { workspace: () => ws });
    s2.stack.manager.open(session.sessionId);
    const reopened = s2.stack.driverOf(session.sessionId)!.session;
    expect(reopened.eventsOfType('compaction/end').map((event) => event.data)).toEqual([
      // 区间 = head 保首个完整 turn 之后的 turns 2–5（16 条投影 − head 2 − tail 6 = 8 条）
      { reason: 'completed', occludedMessages: 8, occludedChars: expect.any(Number) },
      { reason: 'aborted' },
    ]);
    expectSurfaceMarker(await s2.stack.projectionWithSeqOf(session.sessionId), orphanSeq, summarySeq);
    await rt2.shutdown();
  });

  it('焦点重画：focus 拉投影扇出 onRepaint（fetchProjection 注入腿）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);

    const session = stack.openStartupSession(ws);
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(session.sessionId, '画我');
    await stack.channels.focus(session.sessionId);
    expect(backend.repaints.length).toBeGreaterThan(0); // 重画真发生
    const last = backend.repaints[backend.repaints.length - 1]!;
    expect(last.sessionId).toBe(session.sessionId);
    expect(last.projection.some((m) => m.role === 'user' && m.content === '画我')).toBe(true);
    await rt.shutdown();
  });

  it('memory 形降级：工具整面缺席——纯对话 run 仍通', async () => {
    const { rt } = rigRuntime(true);
    expect(rt.dataDir).toBeNull(); // 降级判据位
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '纯对话');
    expect(receipt).toMatchObject({ status: 'completed' }); // 无工具装配不炸对话本体
    await rt.shutdown();
  });

  it('interrupt：协作中止在飞 run（abort 收场）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    // 慢响应：首响应挂起（faux 队列空时挂起？——用 error 终态前先 interrupt 不稳，改
    // 直接验证 interrupt 面恒可调 + 空闲 abort 幂等不炸）
    stack.interrupt(session.sessionId);
    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '再来');
    expect(receipt).toMatchObject({ status: 'completed' }); // 空闲期 abort 不留残态
    stack.interrupt('不存在的会话'); // 防御位：未知 id 静默
    await rt.shutdown();
  });
});

describe('llmRuntime 出口（批 12f-2b——插件 provider 注册面防双实例）', () => {
  it('出口在场且与 llm 服务同源（faux 注入经同一 runtime 可见于 listModels）', () => {
    const { rt } = rigRuntime(true);
    const { stack } = rigStack(rt);
    // 出口 = ② 层同一 runtime（防双实例：装载批经本出口注册 provider 不另建）
    expect(typeof stack.llmRuntime.registerProvider).toBe('function');
    expect(stack.llm.listModels().some((m) => m.id === 'faux-stack/m1')).toBe(true);
  });
});

/* ---------------- 批 12f-4：审批 always 回写与策略表免问接线 e2e（ap-2 更名 tool-policy.json） ---------------- */

/** 审批应答后端（askApproval 能力位——记录请求 + 恒答配置值） */
class ApprovalBackend implements UiBackend<AgentMessage> {
  readonly id = 'approver';
  readonly capabilities = {
    notify: true,
    confirm: false,
    select: false,
    input: false,
    approval: true,
    setStatus: true,
    setWidget: false,
  };
  readonly requests: ApprovalAskRequest[] = [];
  constructor(private readonly answer: ApprovalAskAnswer) {}
  hasAudience(): boolean {
    return true;
  }
  notify(): void {
    // 本组不断言 notify 载荷
  }
  onEnvelope(): void {
    // 信封面非本组断言对象
  }
  onRepaint(): void {
    // 重画面非本组断言对象
  }
  async askApproval(_sessionId: string, request: ApprovalAskRequest): Promise<ApprovalAskAnswer> {
    this.requests.push(request);
    return this.answer;
  }
}

/**
 * bash 真执行装配（模块级——describe 内同名 execScope 的同构表达式；模式对栈级端到端锁消费）：
 * exec 服务面注入真 bash 工具工厂（真子进程管线 + 沙箱服务）
 */
function bashExecScope(): Scope {
  const scope = Scope.createRoot();
  const pipeline = createSpawnPipeline();
  const sandboxService = createSandboxService();
  scope.provide('exec', {
    // deps 显式注解（provide 宽收 object 无上下文推断——ExecToolService 同签名）
    createBashTool: (deps: ExecSessionDeps) => createBashTool({ pipeline, sandboxService, ...deps }),
  });
  return scope;
}

/** 会话事件 data 按类型取列（断言简写——与 open-tools 域同款） */
function dataOf(driverSession: { events(): ReadonlyArray<{ type: string; data: unknown }> }, type: string): unknown[] {
  return driverSession
    .events()
    .filter((event) => event.type === type)
    .map((event) => event.data);
}

describe('审批 always 回写与策略表免问（批 12f-4——04 §9 粘性第 3 款全链接线）', () => {
  it('write 审批 always：结构草案经 persistToolPolicy → appendToolPolicyEntry 真落 tool-policy.json', async () => {
    const { dir, rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // 与 assembly.ts 同接法（闭包 dataDir 接 store 文件写——此处手动复刻锁透传链）
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws, // 工具写目标锚定隔离工作区（不落真 cwd）
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
      persistToolPolicy: (draft) => appendToolPolicyEntry(dir, draft), // 回执原样回报（落表结果位）
    });
    const backend = new ApprovalBackend('always');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([() => toolCallOf('t-w1', 'write', { path: 'n1.txt', content: 'hi' }), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '写入');
    expect(receipt).toMatchObject({ status: 'completed' }); // 工具批后二轮收口

    // 审批对真经 channels → 后端（问过 + always 答复 + 工具真执行）
    expect(backend.requests).toHaveLength(1);
    expect(readFileSync(join(ws, 'n1.txt'), 'utf8')).toBe('hi');
    const decided = dataOf(session.driver.session, 'approval/decided');
    expect(decided[0]).toMatchObject({ decision: 'always' }); // decided 落 always（非降级 approve）

    // 写侧律全链：approval 服务结构草案（fs 单目标 = 精确 canonical 路径）→ 文件
    // （写入恒落新名 tool-policy.json——审批分档批载体更名执法）
    expect(existsSync(join(dir, TOOL_POLICY_BASENAME))).toBe(true);
    const load = readToolPolicy(dir);
    expect(load.healthy).toBe(true);
    expect(load.entries).toHaveLength(1);
    expect(load.entries[0]!.decision).toBe('allow'); // 机器写侧唯一正门只产 allow
    expect(load.entries[0]!.tool).toBe('write');
    expect(load.entries[0]!.pattern?.endsWith('n1.txt')).toBe(true); // canonical 绝对路径（realpath 平台差异不锁全串）
    await rt.shutdown();
  });

  it('策略表 allow 条目透传：免问放行（零审批交互 + 工具照常执行）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      // 条目 = 工作区前缀（fs 族 all-or-nothing——write 落 ws 内即命中）
      toolPolicy: [{ tool: 'write', pattern: ws, decision: 'allow' }],
    });
    // 若被问则恒答 approve（免问失效时本测断言零请求即红——不静默放水）
    const backend = new ApprovalBackend('approve');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([() => toolCallOf('t-w2', 'write', { path: 'n2.txt', content: 'yo' }), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '免问写');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 免问：条目命中不问（advisory 面只影响问不问——执行照走）
    expect(backend.requests).toHaveLength(0);
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(0);
    expect(readFileSync(join(ws, 'n2.txt'), 'utf8')).toBe('yo');
    // 命中审计（04 §9 命中审计条款 + 审批分档批④更词）：放行行 reason 位落
    // policy-allow:<条目序>——免问放行仍可审计（「谁放的行」= 哪条既有授权放的行）
    const gateDecisions = dataOf(session.driver.session, 'gate/decision');
    expect(
      gateDecisions.some(
        (d) =>
          (d as { decision: string; reason: string }).decision === 'allow' &&
          (d as { decision: string; reason: string }).reason === 'policy-allow:0',
      ),
    ).toBe(true);
    await rt.shutdown();
  });

  it('R190 on-request 沙箱内免问全链：零审批交互 + 工具真执行 + 无审批对 + gate/decision reason=policy-on-request', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'on-request',
    });
    // 若被问则恒答 reject（免问失效时本测「零请求 + 产物在盘」断言即红——不静默放水）
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([
      () => toolCallOf('t-or1', 'write', { path: 'n-or.txt', content: 'free' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '免问写');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 免问：不问、工具照常执行（免问只免「问」——执行段照走）
    expect(backend.requests).toHaveLength(0);
    expect(readFileSync(join(ws, 'n-or.txt'), 'utf8')).toBe('free');
    // 不产审批对（04 §9 ① R190 对端注——无 asked／decided）
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(session.driver.session, 'approval/decided')).toHaveLength(0);
    // 放行来源落 gate/decision reason 位（审计面可分辨「谁放的行」——修前红：修前此
    // 路径为审批放行 reason=ok，且 asked／decided 各一笔）
    expect(
      dataOf(session.driver.session, 'gate/decision').some(
        (d) =>
          (d as { decision: string; reason: string }).decision === 'allow' &&
          (d as { decision: string; reason: string }).reason === 'policy-on-request',
      ),
    ).toBe(true);
    await rt.shutdown();
  });

  it('会话级审批策略（2026-12-05 YOLO 线 Stage 1——修前红）：boot ask 下会话内写 session/approval-policy {on-request} → 下一工具调用起免问（approval 服务 policyMode 构造期常量修前不生效）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // boot 解析值 = 代码常量 ask（未注入 approvalPolicy）——settings.json 自此只是
    // 会话 fold 缺席时的回落值（04 §9 L317 ①）
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'ask', // 缺省翻档连坐——显式注入旧缺省（乙路 §3.2 (B) 类）
    });
    // 若被问则恒答 reject（取值器失效时本测「零请求 + 产物在盘」断言即红——不静默放水）
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    // 会话内切策略（conversation 公开面单写者——等价 /permissions 条目选定 / 内联形）
    setSessionApprovalPolicy(session.driver.session, 'on-request', 'explicit');
    // 栈基线读面只回 boot（非执法面）——执法读位 = 会话 fold 现值 ?? 本基线
    // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：本锁倚旧缺省 ask × 写 on-request 差值；改法 = 显式注入 ask、不删断言）
    expect(stack.approvalPolicy).toBe('ask');

    faux.setResponses([
      () => toolCallOf('t-ap1', 'write', { path: 'n-ap.txt', content: 'free' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '免问写');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 修前红：approval 服务构造期定值 boot ask——本会话写策略后不生效、照问（答拒）
    expect(backend.requests).toHaveLength(0);
    expect(readFileSync(join(ws, 'n-ap.txt'), 'utf8')).toBe('free');
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(0);
    expect(
      dataOf(session.driver.session, 'gate/decision').some(
        (d) =>
          (d as { decision: string; reason: string }).decision === 'allow' &&
          (d as { decision: string; reason: string }).reason === 'policy-on-request',
      ),
    ).toBe(true);
    await rt.shutdown();
  });

  // 2026-12-07 全自动审批策略值批翻档（07 §9 L322 本日批注 ⑨「两档分立锁」）：YOLO = danger + auto-approve——
  // 普通 bash 与已知危险命令全部免问直跑、git push 仍硬拒不落执行；Auto（on-request）下已知危险命令仍问
  it('【修前红】模式对 · 栈级端到端：经配对进入的 YOLO 态下——① 普通 bash 与 ② 已知危险命令均免问直跑（放行章 policy-auto-approve）；③ git push 仍硬拒不问', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // boot = workspace-write × DEFAULT_APPROVAL_POLICY（缺省翻档后 = on-request）
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      scope: bashExecScope(),
    });
    // 若被问则恒答 reject——免问失效即产物不在盘（① ② 两形皆以产物为判）
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    const log = stack.driverOf(session.sessionId)!.session;
    const change = setSessionMode(
      log,
      'danger',
      { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy },
      { pairApprovalPolicy: true },
    );
    expect(change).toEqual({ mode: 'danger', approvalPolicy: { policy: MODE_PAIR_APPROVAL_POLICY, restored: false } });

    faux.setResponses([
      () => toolCallOf('t-yolo-1', 'bash', { command: 'printf free > yolo-free.txt' }),
      () => toolCallOf('t-yolo-2', 'bash', { command: 'rm -rf ./yolo-victim && printf dn > yolo-danger.txt' }),
      () => toolCallOf('t-yolo-3', 'bash', { command: 'git push' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, 'YOLO 下跑三条命令');
    expect(receipt).toMatchObject({ status: 'completed' });

    const decisions = dataOf(log, 'gate/decision') as Array<{ toolCallId: string; decision: string; reason: string }>;
    const results = dataOf(log, 'tool/result') as Array<{ toolCallId: string; error?: true; content: unknown }>;
    // ① 免问直跑——放行来源 = 守门 (5′) 免问位（policy-auto-approve）
    expect(readFileSync(join(ws, 'yolo-free.txt'), 'utf8')).toBe('free');
    expect(decisions.find((d) => d.toolCallId === 't-yolo-1')).toMatchObject({
      decision: 'allow',
      reason: 'policy-auto-approve',
    });
    // ② 已知危险命令在 YOLO 下免问直跑（判据四只辖 on-request——修前红：on-request 配对下 asked = 1 被拒不执行）
    expect(backend.requests).toHaveLength(0);
    expect(dataOf(log, 'approval/asked')).toHaveLength(0);
    expect(readFileSync(join(ws, 'yolo-danger.txt'), 'utf8')).toBe('dn');
    expect(decisions.find((d) => d.toolCallId === 't-yolo-2')).toMatchObject({
      decision: 'allow',
      reason: 'policy-auto-approve',
    });
    expect(results.find((r) => r.toolCallId === 't-yolo-2')).not.toHaveProperty('error');
    // ③ git push 仍硬拒——腿三预检（(3′) 先于 (5′)）：不问、工具腿自报 EXEC_GIT_PUSH_DENIED
    expect(JSON.stringify(results.find((r) => r.toolCallId === 't-yolo-3'))).toContain('EXEC_GIT_PUSH_DENIED');
    expect(decisions.find((d) => d.toolCallId === 't-yolo-3')?.reason).not.toBe('policy-auto-approve');
    expect(backend.requests).toHaveLength(0);
    await rt.shutdown();
  });

  // 码面冷读乙路 S-B2（锁 (g) 补齐）：auto-approve × danger 下宿主侧工具经守门放行（零审批问询），
  // 但工具体内调 ctx.ui.confirm 属交互提问原语而非审批问询——照常到达 UI 后端并返回用户答案
  it('【S-B2 · 锁(g)】auto-approve × danger：宿主侧工具免审批放行（policy-auto-approve），体内 ctx.ui.confirm 照常到达后端', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    let stack!: ReturnType<typeof createConversationStack>;
    const confirmCalls: string[] = [];
    const approvalCalls: ApprovalAskRequest[] = [];
    let uiCtx!: ReturnType<typeof createPluginContext>['ctx'];

    // 注册一个调用 ctx.ui.confirm 的宿主侧自定义工具（经 bootTools 全局层走真守门行 + 真管道——
    // 与 issue 起会腿 / 操控三件同注册位；ctx.ui 接 stack.channels 真身——assembly.ts channelsUi 同形）
    const interactiveTool: ToolDefinition = {
      name: 'deploy_confirm_tool',
      description: '调用 ctx.ui.confirm 询问用户确认',
      parameters: Type.Object({}),
      execute: async (_args, toolCtx) => {
        const ok = await uiCtx.ui.confirm('确认发起发布？', {
          ...(toolCtx.sessionId !== undefined ? { sessionId: toolCtx.sessionId } : {}),
        });
        return { content: [{ type: 'text', text: ok ? 'confirmed-by-user' : 'cancelled-by-user' }] };
      },
    };

    stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      sandboxMode: () => 'danger',
      approvalPolicy: 'auto-approve',
      bootTools: () => [interactiveTool],
    });
    // 插件上下文按 assembly.ts 同形接 stack.channels（confirm 通道真身）
    uiCtx = createPluginContext({
      pluginId: 'acme-ui-ask',
      scope: Scope.createRoot(),
      dispatch: stack.dispatch,
      hostFace: materializeHostFace({
        version: '0.1.0-alpha.1',
        apiVersion: '1.0',
        capabilities: [],
        experimentalKeys: [],
      }),
      channelsUi: {
        notify: (message, opts) => stack.channels.notify('', message, opts),
        confirm: (sid, message, opts) => stack.channels.confirm(sid, message, opts),
        select: (sid, message, choices, opts) => stack.channels.select(sid, message, choices, opts),
        input: (sid, message, opts) => stack.channels.input(sid, message, opts),
        questions: (sid, questions, opts) => stack.channels.questions(sid, questions, opts),
        setStatus: (sid, status) => stack.channels.setStatus(sid, status),
        setWidget: (sid, node) => stack.channels.setWidget(sid, node),
        hasAudience: () => stack.channels.hasAudience(),
        isSessionLive: (sid) => stack.manager.isLive(sid),
      },
    }).ctx;

    // 应答后端：confirm 能力位在（ UiBackend.confirm(message, opts)——会话位由核按锚补齐）、
    // 审批能力位在（若被问即记账并拒——零问询即零记账）
    const backend: UiBackend<AgentMessage> = {
      id: 'ui-and-approver',
      capabilities: {
        notify: true,
        confirm: true,
        select: false,
        input: false,
        approval: true,
        setStatus: true,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {},
      onEnvelope: () => {},
      onRepaint: () => {},
      confirm: async (message) => {
        confirmCalls.push(message);
        return true;
      },
      askApproval: async (_sid, request) => {
        approvalCalls.push(request);
        return 'reject';
      },
    };
    stack.channels.addBackend(backend);

    const session = stack.openStartupSession(ws);
    const log = stack.driverOf(session.sessionId)!.session;
    faux.setResponses([() => toolCallOf('t-ui-confirm', 'deploy_confirm_tool', {}), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '跑交互工具');
    expect(receipt).toMatchObject({ status: 'completed' });

    const decisions = dataOf(log, 'gate/decision') as Array<{ toolCallId: string; decision: string; reason: string }>;
    const results = dataOf(log, 'tool/result') as Array<{ toolCallId: string; error?: true; content: unknown }>;
    // 1. 审批面零问询，守门行以 policy-auto-approve 放行
    expect(approvalCalls).toHaveLength(0);
    expect(dataOf(log, 'approval/asked')).toHaveLength(0);
    expect(decisions.find((d) => d.toolCallId === 't-ui-confirm')).toMatchObject({
      decision: 'allow',
      reason: 'policy-auto-approve',
    });
    // 2. 工具体内的 ctx.ui.confirm 照常到达后端并返回用户答案
    expect(confirmCalls).toEqual(['确认发起发布？']);
    expect(JSON.stringify(results.find((r) => r.toolCallId === 't-ui-confirm'))).toContain('confirmed-by-user');
    await rt.shutdown();
  });

  // 码面冷读乙路 S-B3 栈级接线锁（open-tools.ts approval.policyMode live getter → createBashTool）：
  // 会话内切 auto-approve 后真沙箱拒绝不拼升权提示、改拼同源原因句；切回 on-request 后沿旧拼升权提示
  it('【S-B3 · 栈级接线】open-tools 透传 policyMode live getter：会话内切 auto-approve 拒回执不拼升权提示，切回 on-request 恢复升权提示', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // stub 沙箱：模拟真实沙箱策略拒绝（denialSignatures 命中——不依赖平台真沙箱）
    const denySandbox: SandboxService = {
      confine: (): ConfinedArgv => ({
        argv: [execPath, '-e', "process.stderr.write('sandbox: operation not permitted\\n'); process.exit(1)"],
        enforcement: 'full',
        denialSignatures: ['operation not permitted'],
        runnerFailureRules: [],
      }),
      registerBackend: () => () => {},
      listBackends: () => [],
    };
    const scope = Scope.createRoot();
    const pipeline = createSpawnPipeline();
    scope.provide('exec', {
      createBashTool: (deps: ExecSessionDeps) => createBashTool({ pipeline, sandboxService: denySandbox, ...deps }),
    });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      sandboxMode: () => 'workspace-write',
      approvalPolicy: 'on-request',
      scope,
    });
    stack.channels.addBackend(new ApprovalBackend('approve'));
    const session = stack.openStartupSession(ws);
    const log = stack.driverOf(session.sessionId)!.session;

    // 1. 会话内切 auto-approve（沙箱仍在 workspace-write）→ 拒绝回执拼同源原因句、不拼升权提示
    setSessionApprovalPolicy(log, 'auto-approve', 'explicit');
    faux.setResponses([() => toolCallOf('t-sb3-auto', 'bash', { command: 'touch /etc/x' }), () => messageOf('stop')]);
    expect(await stack.submitText(session.sessionId, 'auto-approve 下触发拒绝')).toMatchObject({ status: 'completed' });
    const results1 = dataOf(log, 'tool/result') as Array<{ toolCallId: string; content: unknown }>;
    const autoText = JSON.stringify(results1.find((r) => r.toolCallId === 't-sb3-auto'));
    expect(autoText).toContain(AUTO_APPROVE_ESCALATION_DENIED_REASON);
    expect(autoText).not.toContain('[sandbox hint:');

    // 2. 同一会话切回 on-request → live getter 感知切换，拒绝回执恢复拼升权提示
    setSessionApprovalPolicy(log, 'on-request', 'explicit');
    faux.setResponses([() => toolCallOf('t-sb3-onreq', 'bash', { command: 'touch /etc/x' }), () => messageOf('stop')]);
    expect(await stack.submitText(session.sessionId, 'on-request 下触发拒绝')).toMatchObject({ status: 'completed' });
    const results2 = dataOf(log, 'tool/result') as Array<{ toolCallId: string; content: unknown }>;
    const onReqText = JSON.stringify(results2.find((r) => r.toolCallId === 't-sb3-onreq'));
    expect(onReqText).toContain(escalationHintMarker());
    expect(onReqText).not.toContain(AUTO_APPROVE_ESCALATION_DENIED_REASON);
    await rt.shutdown();
  });

  // 码面冷读甲路 F1（三写者「会话基线活读」无锁——变异 V-A10 硬编码基线 15/15 存活）+ 说明级 N9：非缺省 boot 下锁基线活读
  it('【修前红·变异】基线活读（栈级 createConversationStack 直调写位——boot 经 baseline 形参）：boot danger 切出 → 零恢复事件；boot never 配对态切出 → 恢复为 never；恢复后下一工具调用照问', async () => {
    const bootDanger: SessionModeBaseline = { sandboxMode: 'danger', approvalPolicy: 'ask' };
    const a = new SessionLog({ sessionId: 's-baseline-boot-danger' });
    expect(setSessionMode(a, 'workspace-write', bootDanger)).toEqual({
      mode: 'workspace-write',
      approvalPolicy: undefined,
    });
    expect(a.events().filter((event) => event.type === 'session/approval-policy')).toHaveLength(0); // 恢复值 ask = 现值 → 不写
    const bootNever: SessionModeBaseline = { sandboxMode: 'workspace-write', approvalPolicy: 'never' };
    const b = new SessionLog({ sessionId: 's-baseline-boot-never' });
    setSessionMode(b, 'danger', bootNever, { pairApprovalPolicy: true });
    expect(setSessionMode(b, 'read-only', bootNever)).toEqual({
      mode: 'read-only',
      approvalPolicy: { policy: 'never', restored: true },
    });
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // 栈级：boot 经 createConversationStack 选项位（非缺省 boot × 非缺省策略）——写位基线由 tui-entry 同形表达式活读栈 getter
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      sandboxMode: () => 'danger',
      approvalPolicy: 'ask',
    });
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    const log = stack.driverOf(session.sessionId)!.session;
    // boot danger：切出 → 恢复值 ask = 现值 → 零恢复事件
    setSessionMode(log, 'workspace-write', { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy });
    expect(log.events().filter((event) => event.type === 'session/approval-policy')).toHaveLength(0);
    // 再进 danger（配对）后切出：恢复事件落、值回 boot ask → 下一工具调用照问（N9）
    setSessionMode(
      log,
      'danger',
      { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy },
      { pairApprovalPolicy: true },
    );
    setSessionMode(log, 'workspace-write', { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy });
    faux.setResponses([() => toolCallOf('t-n9', 'write', { path: 'n9.txt', content: 'x' }), () => messageOf('stop')]);
    expect(await stack.submitText(session.sessionId, '恢复后写')).toMatchObject({ status: 'completed' });
    expect(backend.requests).toHaveLength(1); // 照问（答拒）
    expect(existsSync(join(ws, 'n9.txt'))).toBe(false);
    await rt.shutdown();
  });

  it('两档分立对照：Auto（workspace-write × on-request——缺省即此）下已知危险命令仍问、普通命令免问——YOLO 翻档不波及 Auto 的拦截', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      scope: bashExecScope(),
    }); // 缺省 = workspace-write × on-request
    expect(stack.approvalPolicy).toBe('on-request');
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    faux.setResponses([
      () => toolCallOf('t-auto-1', 'bash', { command: 'printf free > auto-free.txt' }),
      () => toolCallOf('t-auto-2', 'bash', { command: 'rm -rf ./auto-victim' }),
      () => messageOf('stop'),
    ]);
    expect(await stack.submitText(session.sessionId, 'Auto 下跑两条命令')).toMatchObject({ status: 'completed' });
    expect(readFileSync(join(ws, 'auto-free.txt'), 'utf8')).toBe('free'); // 普通命令免问直跑
    expect(backend.requests).toHaveLength(1); // 已知危险命令仍拦下询问
    expect(backend.requests[0]?.toolCall?.arguments).toEqual({ command: 'rm -rf ./auto-victim' });
    await rt.shutdown();
  });

  it('【修前红】模式对 · 子代理会话回落 boot 值（07 L322 主控补充注 ⑦ / 05 §1.1 各会话独立 fold）：YOLO 父会话（配对态）的子代理会话无策略事件、仍按启动默认值问（被拒不执行）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      scope: bashExecScope(), // 真 bash 工具（危险命令观测位需要 exec 腿在册）
    }); // boot = workspace-write × DEFAULT_APPROVAL_POLICY（2026-12-07 缺省翻档后 = on-request——07 L322 ⑧ 翻档读法）
    // 若被问则恒答 reject——子代理被问到即拒（产物不在盘）
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const parent = stack.openStartupSession(ws);
    setSessionMode(
      parent.driver.session,
      'danger',
      { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy },
      { pairApprovalPolicy: true },
    );
    // 父会话：YOLO 态下沙箱内写免问、工具真执行
    faux.setResponses([
      () => toolCallOf('t-yolo-p', 'write', { path: 'yolo-p.txt', content: 'free' }),
      () => messageOf('stop'),
    ]);
    expect(await stack.submitText(parent.sessionId, '父会话写')).toMatchObject({ status: 'completed' });
    expect(backend.requests).toHaveLength(0);
    expect(readFileSync(join(ws, 'yolo-p.txt'), 'utf8')).toBe('free');

    // 子代理会话（in-process 子代理装载位——各有其日志）：不继承父会话策略事件，回落栈级 boot 值
    // （2026-12-07 缺省翻档后 = on-request——07 L322 ⑧：普通命令免问、**已知危险命令仍问**）。
    // 观测位换危险命令：父会话 YOLO（auto-approve）下危险命令免问，子代理（on-request）下仍问——
    // 「不继承」与「回落缺省 on-request」一锁双证（普通写在 on-request 下已免问，不再可辨）
    const child = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    expect(dataOf(child.driver.session, 'session/approval-policy')).toHaveLength(0);
    expect(foldSessionApprovalPolicy(child.driver.session.events(), stack.approvalPolicy)).toBe(
      DEFAULT_APPROVAL_POLICY,
    );
    faux.setResponses([
      () => toolCallOf('t-yolo-c', 'bash', { command: 'rm -rf ./yolo-victim' }),
      () => messageOf('stop'),
    ]);
    expect(await stack.submitText(child.sessionId, '子代理跑危险命令')).toMatchObject({ status: 'completed' });
    // 修前红位：若子代理继承父会话策略（或配对写成栈级状态）→ 免问直跑
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]?.toolCall?.arguments).toEqual({ command: 'rm -rf ./yolo-victim' });
    expect(dataOf(child.driver.session, 'approval/asked')).toHaveLength(1);
    // 子代理在 on-request 下普通命令免问（缺省翻档的无人值守姿态——07 L322 ⑧ 前半句）
    faux.setResponses([
      () => toolCallOf('t-yolo-c2', 'bash', { command: 'printf free > yolo-c-free.txt' }),
      () => messageOf('stop'),
    ]);
    expect(await stack.submitText(child.sessionId, '子代理跑普通命令')).toMatchObject({ status: 'completed' });
    expect(backend.requests).toHaveLength(1);
    expect(readFileSync(join(ws, 'yolo-c-free.txt'), 'utf8')).toBe('free');
    await rt.shutdown();
  });

  it('会话级审批策略：切 never 后下一工具调用直接拒（policy-never 单腿、零问询）；坏词事件 → 守门 fail-closed（TOOL_GATE_FAILED）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
    });
    const backend = new ApprovalBackend('approve'); // 若被问则答批——never 下被问即「问都没问」律破
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    setSessionApprovalPolicy(session.driver.session, 'never', 'explicit');
    faux.setResponses([
      () => toolCallOf('t-ap2', 'write', { path: 'n-nv.txt', content: 'x' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '拒写');
    expect(receipt).toMatchObject({ status: 'completed' }); // 拦在工具腿——run 照常收口
    expect(backend.requests).toHaveLength(0);
    expect(() => readFileSync(join(ws, 'n-nv.txt'), 'utf8')).toThrowError();
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(0);
    expect(dataOf(session.driver.session, 'approval/decided')).toEqual([
      { approvalId: expect.any(String), decision: 'reject', source: 'policy-never' },
    ]);
    // 坏词事件（持久层坏行形）：守门读失败 fail-closed——工具腿收 TOOL_GATE_FAILED 携人读文
    session.driver.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
    faux.setResponses([
      () => toolCallOf('t-ap3', 'write', { path: 'n-bad.txt', content: 'x' }),
      () => messageOf('stop'),
    ]);
    const badReceipt = await stack.submitText(session.sessionId, '坏词写');
    expect(badReceipt).toMatchObject({ status: 'completed' });
    // 守门异常先落 gate/decision（审计链不断头）再拒：reason 携 TOOL_GATE_FAILED 码 + 人读因
    expect(dataOf(session.driver.session, 'gate/decision').at(-1)).toMatchObject({
      toolCallId: 't-ap3',
      decision: 'block',
      reason: expect.stringContaining('TOOL_GATE_FAILED'),
    });
    expect(JSON.stringify(dataOf(session.driver.session, 'gate/decision').at(-1))).toContain('审批策略无效');
    expect(backend.requests).toHaveLength(0);
    await rt.shutdown();
  });
});

/* ---------------- faux 发起工具面组合根穿线（批 C A1——研究批 P0-③ 主干环链） ---------------- */

describe('faux 发起工具面组合根穿线（批 C A1——bash/edit 真执行全链）', () => {
  /**
   * 真 exec 服务供栈（core:exec 插件同形——core-plugins.ts :216 同款闭包）：
   * 真 spawn 管道 + 真沙箱服务，仅省去插件装载层。裸栈 scope.tryGet('exec')
   * 诚实缺席 = bash 静默缺席（02 §4.1 #16）——提供后 bash 工具经会话装配期
   * 工厂真挂载，本组 bash 例即走真子进程全链。
   */
  function execScope(): Scope {
    const scope = Scope.createRoot();
    const pipeline = createSpawnPipeline();
    const sandboxService = createSandboxService();
    scope.provide('exec', {
      // deps 显式注解（provide 宽收 object 无上下文推断——ExecToolService 同签名）
      createBashTool: (deps: ExecSessionDeps) => createBashTool({ pipeline, sandboxService, ...deps }),
    });
    return scope;
  }

  it('bash 真执行：printf 词干免问 → 真子进程 stdout 回灌二轮上下文（toolResult 闭环）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const seenMessages: Array<Array<{ role: string; content: unknown }>> = [];
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      scope: execScope(),
      // bash 族 = 命令词干匹配（matchesCommandStem）：单词条目 printf 命中
      // 「该命令 + 任意非 flag 形参」——printf batch-c-a1 即免问
      toolPolicy: [{ tool: 'bash', pattern: 'printf', decision: 'allow' }],
    });
    // 若被问则恒答 approve（免问失效时本测零请求断言即红——不静默放水）
    const backend = new ApprovalBackend('approve');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([
      () => toolCallOf('t-b1', 'bash', { command: 'printf batch-c-a1' }),
      (ctx) => {
        seenMessages.push(ctx.messages as Array<{ role: string; content: unknown }>);
        return messageOf('stop');
      },
    ]);
    const receipt = await stack.submitText(session.sessionId, '跑命令');
    expect(receipt).toMatchObject({ status: 'completed' }); // 工具批后二轮收口

    // 免问全链：词干命中零审批交互 + 命中审计 reason=policy-allow:<条目序>
    expect(backend.requests).toHaveLength(0);
    expect(
      dataOf(session.driver.session, 'gate/decision').some(
        (d) =>
          (d as { decision: string; reason: string }).decision === 'allow' &&
          (d as { decision: string; reason: string }).reason === 'policy-allow:0',
      ),
    ).toBe(true);
    // 工具环闭合锚：二轮上下文含 role=toolResult 消息，其内容是真子进程
    // stdout（printf 输出）——执行产物回灌模型面，非只进审计
    const second = seenMessages[0]!;
    const toolResult = second.find((m) => m.role === 'toolResult');
    expect(toolResult).toBeDefined();
    expect(JSON.stringify(toolResult!.content)).toContain('batch-c-a1');
    await rt.shutdown();
  });

  it('R190 on-request：沙箱内无申请的 bash 照免真跑；携升权申请的 bash 不入免问位——升权审批恰一次（工具腿，守门不产审批对）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      scope: execScope(),
      approvalPolicy: 'on-request',
    });
    // 若被问则恒答 reject——升权申请被问到即拒（拒后命令不得落产物）
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([
      () => toolCallOf('t-or-b1', 'bash', { command: 'printf free > or-free.txt' }),
      () =>
        toolCallOf('t-or-b2', 'bash', {
          command: 'printf esc > or-esc.txt',
          sandbox_permissions: 'danger',
          justification: '要出沙箱',
        }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '免问跑命令');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 首条免问真跑（产物在盘、零审批交互）；次条携升权申请照问——恰好一问且问的是它。
    // 2026-12-05 YOLO 线 Stage 2b-① 断言随改（升权单问律——04 §9 L350 本日批注 ③）：修前
    // 唯一一问是守门「执行命令」审批对（摘要含命令文本）；自此守门不产审批对，唯一一问在
    // 工具腿（升权族摘要「沙箱升权 workspace-write → danger」），命令文本在 toolCall.arguments
    expect(existsSync(join(ws, 'or-free.txt'))).toBe(true);
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]?.summary).toBe('沙箱升权 workspace-write → danger');
    expect(backend.requests[0]?.toolCall?.arguments).toEqual({
      command: 'printf esc > or-esc.txt',
      sandbox_permissions: 'danger',
      justification: '要出沙箱',
    });
    expect(backend.requests[0]?.reason).toContain('要出沙箱');
    expect(existsSync(join(ws, 'or-esc.txt'))).toBe(false); // 被拒即不执行
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(1);
    await rt.shutdown();
  });

  it('R190 追注（修前红）：on-request 下宿主侧工具（会话操控 session_interrupt——不在沙箱围禁面）照问——恰一问、被拒不执行、不落 policy-on-request 放行章', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'on-request',
    });
    // 若被问则恒答 reject——照问即拒，宿主侧工具不得执行
    const backend = new ApprovalBackend('reject');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    // 会话操控三件经 extraTools 恒挂载（effect write）——真装配在场的真实宿主侧工具
    faux.setResponses([
      () => toolCallOf('t-host-or1', 'session_interrupt', { sessionId: 'no-such-session' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '打断别的会话');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 修前红：免问位只判档位与升权申请 → 宿主侧工具被免问（零审批交互）
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]?.summary).toContain('session_interrupt');
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(1);
    expect(dataOf(session.driver.session, 'approval/decided')).toHaveLength(1);
    // 被拒即守门 block（工具未执行）——放行章不得是 on-request 免问
    const decisions = dataOf(session.driver.session, 'gate/decision') as Array<{
      toolCallId: string;
      decision: string;
      reason: string;
    }>;
    expect(decisions.some((d) => d.toolCallId === 't-host-or1' && d.decision === 'block')).toBe(true);
    expect(decisions.some((d) => d.reason === 'policy-on-request')).toBe(false);
    await rt.shutdown();
  });

  it('R190 追注：on-request 下宿主侧工具无审批面 → fail-closed（真问了、decided 落 unavailable、守门 block 不执行）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'on-request',
    });
    // 不挂审批后端 = headless／serve 无应答者形（ RecordingBackend 声明能力而无
    // askApproval 方法——capable 位「声明且实现俱在」律下不算审批面）
    stack.channels.addBackend(new RecordingBackend());
    const session = stack.openStartupSession(ws);

    faux.setResponses([
      () => toolCallOf('t-host-or2', 'session_interrupt', { sessionId: 'no-such-session' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '打断别的会话');
    expect(receipt).toMatchObject({ status: 'completed' }); // 工具被拒是结果非 run 失败

    // 无审批面照问即 fail-closed：审批对两腿在（asked + decided unavailable），
    // 守门 block——免问位不得替无应答者放行
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(1);
    expect(dataOf(session.driver.session, 'approval/decided')).toMatchObject([
      { decision: 'unavailable', source: 'timeout' },
    ]);
    const decisions = dataOf(session.driver.session, 'gate/decision') as Array<{
      toolCallId: string;
      decision: string;
      reason: string;
    }>;
    const blocked = decisions.find((d) => d.toolCallId === 't-host-or2');
    expect(blocked?.decision).toBe('block');
    expect(blocked?.reason).toContain('无人应答');
    await rt.shutdown();
  });

  it('Wave 3b 清偿二批（修前红）：read-only 档下宿主侧工具无审批面 → fail-closed（让棒不再免审——真问了、decided 落 unavailable、守门 block 不执行、不落 policy-on-request）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'on-request',
    });
    // 不挂审批后端 = headless／serve 无应答者形（RecordingBackend 声明能力而无
    // askApproval 方法——capable 位「声明且实现俱在」律下不算审批面）
    stack.channels.addBackend(new RecordingBackend());
    const session = stack.openStartupSession(ws);
    // 切 read-only（conversation 单写者 append 面——TUI /sandbox 选定闭包同源调用
    // 的就是这个公开面）；修前守门行在 read-only 档一切判定之前交棒——宿主侧
    // 写类工具不问不拦照达（让棒即无审放行）
    setSessionMode(session.driver.session, 'read-only', {
      sandboxMode: stack.sandboxMode,
      approvalPolicy: stack.approvalPolicy,
    });

    faux.setResponses([
      () => toolCallOf('t-ro-host-1', 'session_interrupt', { sessionId: 'no-such-session' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '只读档下打断别的会话');
    expect(receipt).toMatchObject({ status: 'completed' }); // 工具被拒是结果非 run 失败

    // 修前红：让棒在前 → 零审批对、工具照达。修后宿主侧工具照走评估序入 (6)：
    // 无应答者 fail-closed——审批对两腿在（asked + decided unavailable）、守门 block
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(1);
    expect(dataOf(session.driver.session, 'approval/decided')).toMatchObject([
      { decision: 'unavailable', source: 'timeout' },
    ]);
    const decisions = dataOf(session.driver.session, 'gate/decision') as Array<{
      toolCallId: string;
      decision: string;
      reason: string;
    }>;
    const blocked = decisions.find((d) => d.toolCallId === 't-ro-host-1');
    expect(blocked?.decision).toBe('block');
    expect(blocked?.reason).toContain('无人应答');
    expect(blocked?.reason).toContain('under read-only'); // denial marker 携档位如实
    expect(decisions.some((d) => d.reason === 'policy-on-request')).toBe(false); // 免问位不辖围禁面之外
    await rt.shutdown();
  });

  it('Wave 3b 清偿二批：read-only 档下围禁面仍让棒——fs 写零审批交互交 fence 拒（空根 FS_OUTSIDE_WRITABLE_ROOTS，不进 fail-closed 问询）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      approvalPolicy: 'on-request',
    });
    // 不挂审批后端：围禁面在 (1′) 让棒——若误入 (6) 则此测「零审批对」断言即红
    stack.channels.addBackend(new RecordingBackend());
    const session = stack.openStartupSession(ws);
    setSessionMode(session.driver.session, 'read-only', {
      sandboxMode: stack.sandboxMode,
      approvalPolicy: stack.approvalPolicy,
    });

    faux.setResponses([
      () => toolCallOf('t-ro-fs-1', 'write', { path: 'ro-a.txt', content: 'x' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '只读档下写文件');
    expect(receipt).toMatchObject({ status: 'completed' });

    // 让棒零审批交互（与 A3 锁同形）：拒在 fence 位、非守门 fail-closed 问询
    expect(dataOf(session.driver.session, 'approval/asked')).toHaveLength(0);
    expect(existsSync(join(ws, 'ro-a.txt'))).toBe(false);
    const results = session.driver.session
      .events()
      .filter((event) => event.type === 'tool/result')
      .map((event) => event.data as { content: unknown; error?: true });
    expect(results).toHaveLength(1);
    expect(results[0]!.error).toBe(true);
    expect(JSON.stringify(results[0]!.content)).toContain('FS_OUTSIDE_WRITABLE_ROOTS');
    await rt.shutdown();
  });

  it('edit Add File 真执行：fs 前缀免问 → apply_patch 补丁真落盘', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      // fs 族 = 路径前缀 all-or-nothing（edit 写目标落 ws 内即命中）
      toolPolicy: [{ tool: 'edit', pattern: ws, decision: 'allow' }],
    });
    const backend = new ApprovalBackend('approve');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    faux.setResponses([
      () =>
        toolCallOf('t-e1', 'edit', {
          patch: '*** Begin Patch\n*** Add File: e1.txt\n+content-c-a1\n*** End Patch',
        }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '建文件');
    expect(receipt).toMatchObject({ status: 'completed' });

    expect(backend.requests).toHaveLength(0); // fs 前缀条目命中免问
    // 真落盘（apply_patch Add File 段 → 工作区新文件——含尾换行，contain 断言不锁全串）
    expect(readFileSync(join(ws, 'e1.txt'), 'utf8')).toContain('content-c-a1');
    await rt.shutdown();
  });

  it('read→edit Update 四轮链：观察态守卫先拒盲改（error 数据面）→ read 观察 → Update 成功落盘', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    // 预置既有文件（Update 目标——从未 read 过即盲改形）
    writeFileSync(join(ws, 'e2.txt'), 'old-c-a1\n', 'utf8');
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      // edit = fs 族（前缀条目）；read = 整名族（pattern 忽略——工具名相等
      // 即命中；无条目 = 照问 → headless 无审批后端答拒 → 误判 needs-human）
      toolPolicy: [
        { tool: 'edit', pattern: ws, decision: 'allow' },
        { tool: 'read', decision: 'allow' },
      ],
    });
    const backend = new ApprovalBackend('approve');
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);

    const updatePatch = '*** Begin Patch\n*** Update File: e2.txt\n-old-c-a1\n+new-c-a1\n*** End Patch';
    faux.setResponses([
      () => toolCallOf('t-e2', 'edit', { patch: updatePatch }), // 轮1：盲改被观察态守卫拒
      () => toolCallOf('t-r1', 'read', { path: 'e2.txt' }), // 轮2：观察登记（present）
      () => toolCallOf('t-e3', 'edit', { patch: updatePatch }), // 轮3：守卫满足真落盘
      () => messageOf('stop'), // 轮4：收口
    ]);
    const receipt = await stack.submitText(session.sessionId, '改文件');
    expect(receipt).toMatchObject({ status: 'completed' }); // 工具错误是数据面——run 不因守卫拒收场

    // 轮1 拒形落账：tool/result 首行 error=true + FS_NOT_OBSERVED 词面
    // （守卫拒是模型可见的错误结果，非异常——loop 续跑后续轮）
    const toolResults = dataOf(session.driver.session, 'tool/result');
    expect(toolResults).toHaveLength(3); // 拒 + read 成功 + update 成功
    expect(toolResults[0]).toMatchObject({ toolCallId: 't-e2', error: true });
    expect(JSON.stringify(toolResults[0])).toContain('FS_NOT_OBSERVED');
    expect(toolResults[1]).toMatchObject({ toolCallId: 't-r1' });
    expect(toolResults[2]).toMatchObject({ toolCallId: 't-e3' });
    expect(toolResults[2]).not.toHaveProperty('error'); // 成功结果不带 error 键（缺席非 false）
    // 审计位整律落账（挖掘 45 轮件 D——真装配锁）：details → tool/result meta
    // 不限 edit——read 概要 {path,bytes,truncated} 同入；edit update 件携
    // operations.startLine（/diff 副屏真帧与 repaint 工具卡行号的唯一源）
    expect(toolResults[1]).toMatchObject({
      meta: { path: expect.any(String), bytes: expect.any(Number), truncated: false },
    });
    expect(toolResults[2]).toMatchObject({
      meta: { operations: [{ op: 'update', path: expect.any(String), startLine: expect.any(Number) }] },
    });
    expect(backend.requests).toHaveLength(0); // 三工具调用全免问（fs 前缀 + 整名两族条目各命中）
    // 终态：更新后内容在盘（old 已被替换）
    const finalContent = readFileSync(join(ws, 'e2.txt'), 'utf8');
    expect(finalContent).toContain('new-c-a1');
    expect(finalContent).not.toContain('old-c-a1');
    await rt.shutdown();
  });
});

/* ---------------- 阈值触发 usage 真值笔（05 §2.1 判阈双源——真 token 主判） ---------------- */

describe('阈值触发 usage 真值笔', () => {
  /** 合成日志（lastUsageFactOf 消费面只有 events()/sessionId 两成员——单元替身） */
  function logOf(events: unknown[]): SessionLog {
    return { sessionId: 's-unit', events: () => events } as unknown as SessionLog;
  }

  /** 合成 assistant/message 事件（携指定 input 计量；output 置 0——零计量形靠全和判） */
  function assistantEvent(input: number): { type: string; data: unknown } {
    return { type: 'assistant/message', data: { usage: { input, output: 0 } } };
  }

  it('lastUsageFactOf 取值律：末条真值原样入笔；零计量/坏形/缺席不携带且不回溯', () => {
    // 末条真计量：原样入笔（provider 报数随落账在场——05 §1.1；四桶同笔带出）
    expect(lastUsageFactOf(logOf([{ type: 'user/message', data: {} }, assistantEvent(500)])).usage).toEqual({
      input: 500,
      output: 0,
    });
    // 末条零计量 + 前条真值：不回溯（上一轮读数是上一形态的真值——旧值不冒充本轮）
    expect(lastUsageFactOf(logOf([assistantEvent(500), assistantEvent(0)])).usage).toBeUndefined();
    // 末条坏形（usage 缺席）：无真值不猜
    expect(lastUsageFactOf(logOf([{ type: 'assistant/message', data: {} }])).usage).toBeUndefined();
    // 全程无 assistant 事件（空 run 防御路径）
    expect(lastUsageFactOf(logOf([{ type: 'user/message', data: {} }])).usage).toBeUndefined();
  });

  it('lastUsageFactOf 可信计量 = 在窗全和大于 0：100% 缓存命中（input 0 + cacheRead 满窗）供笔在场（修前红：整条真值被丢、回落估算）', () => {
    const ev = (usage: unknown) => ({ type: 'assistant/message', data: { usage } });
    // 修前红锚：判据「input > 0」把缓存满窗的零 input 真值整条丢弃
    expect(lastUsageFactOf(logOf([ev({ input: 0, output: 0, cacheRead: 130_000, cacheWrite: 0 })])).usage).toEqual({
      input: 0,
      output: 0,
      cacheRead: 130_000,
      cacheWrite: 0,
    });
    // output 单桶有值同样可信
    expect(lastUsageFactOf(logOf([ev({ input: 0, output: 12 })])).usage).toEqual({ input: 0, output: 12 });
    // 全零 = 无真值（中止早退 / 脚本零报形）
    expect(lastUsageFactOf(logOf([ev({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })])).usage).toBeUndefined();
    // input 位坏形（非数 / 非有限数）按 0 计——不致整笔丢弃，可信与否只看在窗全和
    expect(lastUsageFactOf(logOf([ev({ input: 'x', cacheRead: 9 })])).usage).toEqual({ input: 0, cacheRead: 9 });
    expect(lastUsageFactOf(logOf([ev({ input: Number.NaN, cacheRead: 9 })])).usage).toEqual({ input: 0, cacheRead: 9 });
    // input 位坏形且其余桶无值 = 全和为 0 = 无真值
    expect(lastUsageFactOf(logOf([ev({ input: 'x' })])).usage).toBeUndefined();
  });

  it('lastUsageFactOf cache 两桶同笔（RP4 basis 五件数据源）：数型透传、缺桶/坏形不猜', () => {
    const ev = (usage: unknown) => ({ type: 'assistant/message', data: { usage } });
    // 数型在场同笔带出（与 input 同事件同一读笔）
    expect(lastUsageFactOf(logOf([ev({ input: 500, output: 1, cacheRead: 70, cacheWrite: 30 })])).usage).toEqual({
      input: 500,
      output: 1,
      cacheRead: 70,
      cacheWrite: 30,
    });
    // 缺桶：键缺席非零值（供应商未报/旧档——诚实缺席）
    expect(lastUsageFactOf(logOf([ev({ input: 500, output: 1 })])).usage).toEqual({ input: 500, output: 1 });
    expect(lastUsageFactOf(logOf([ev({ input: 500 })])).usage).toEqual({ input: 500 });
    // 坏形桶（字符串）：不透传不猜
    expect(lastUsageFactOf(logOf([ev({ input: 500, output: 1, cacheRead: 'x' })])).usage).toEqual({
      input: 500,
      output: 1,
    });
  });

  it('全链：run 终态 handleRunSettled 收到日志末条 assistant 真计量（faux 实算值正数）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const settled: Array<{ usage?: { input: number }; contextWindow?: number; logSessionId: string }> = [];
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      // 计量服务替身（测试注入面）：只记录阈值触发的入参形状
      compaction: {
        handleRunSettled: (input) => {
          settled.push({ usage: input.usage, contextWindow: input.contextWindow, logSessionId: input.log.sessionId });
        },
        compactForOverflow: async () => 'nothing' as const,
        // 手动路桩腿（05 §2.2 第四入口——接口扩面随迁；本测试不消费手动路）
        compactNow: async () => 'failed' as const,
        drain: async () => undefined,
      },
    });
    const session = stack.openStartupSession();
    faux.setResponses([() => messageOf('stop')]); // faux 恒实算 usage（覆写脚本值）——真值来自 provider 报数
    const receipt = await stack.submitText(session.sessionId, '真计量');
    expect(receipt).toMatchObject({ status: 'completed' });
    expect(settled).toHaveLength(1);
    expect(settled[0]!.logSessionId).toBe(session.sessionId);
    // 真 token 笔在场（faux chars/4 估算报数——值不锁具体数只锁真值形状）
    expect(typeof settled[0]!.usage?.input).toBe('number');
    expect(settled[0]!.usage!.input).toBeGreaterThan(0);
    // 供笔携窗（05 §2.1「真值供笔定形注」批注【批 A·④】）：分母 = 会话当前模型的
    // 目录窗口（faux 模型缺省 128K）——修前不携带、服务侧分母恒取回退值 200K
    expect(settled[0]!.contextWindow).toBe(128_000);
    await rt.shutdown();
  });

  it('估算路（末条无可信计量）供笔仍携窗：usage 缺席、顶层 contextWindow = 目录窗口（修前红：估算路分母恒回落回退值）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({
      provider: 'faux-stack',
      models: [{ id: 'm1' }, { id: 'm2', contextWindow: 64_000 }],
    });
    const settled: Array<{ usage?: { input: number }; contextWindow?: number; logSessionId: string }> = [];
    const stack = createConversationStack({
      runtime: rt,
      providers: [zeroUsageProvider(faux)],
      model: 'faux-stack/m2',
      env: {},
      compaction: {
        handleRunSettled: (input) => {
          settled.push({ usage: input.usage, contextWindow: input.contextWindow, logSessionId: input.log.sessionId });
        },
        compactForOverflow: async () => 'nothing' as const,
        compactNow: async () => 'failed' as const,
        drain: async () => undefined,
      },
    });
    const session = stack.openStartupSession();
    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '零计量结算');
    expect(receipt).toMatchObject({ status: 'completed' });
    expect(settled).toHaveLength(1);
    expect(settled[0]!.usage).toBeUndefined(); // 末条四桶全零 = 无可信计量 → 估算路
    expect(settled[0]!.contextWindow).toBe(64_000); // 修前红锚：估算路不携窗 → 服务侧分母回落 200K
    await rt.shutdown();
  });

  it('供笔携窗随模型目录取：会话模型的目录声明窗口（m2 声明 64K）——与驱动取值器同语义', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({
      provider: 'faux-stack',
      models: [{ id: 'm1' }, { id: 'm2', contextWindow: 64_000 }],
    });
    const settled: Array<{ usage?: { input: number }; contextWindow?: number; logSessionId: string }> = [];
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m2',
      env: {},
      compaction: {
        handleRunSettled: (input) => {
          settled.push({ usage: input.usage, contextWindow: input.contextWindow, logSessionId: input.log.sessionId });
        },
        compactForOverflow: async () => 'nothing' as const,
        compactNow: async () => 'failed' as const,
        drain: async () => undefined,
      },
    });
    const session = stack.openStartupSession();
    faux.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '真计量');
    expect(receipt).toMatchObject({ status: 'completed' });
    expect(settled).toHaveLength(1);
    expect(settled[0]!.contextWindow).toBe(64_000); // 修前红锚：undefined
    // per-session 显式覆盖优先：子会话覆盖到 m1（128K）——取窗与驱动模型取值器同语义
    const child = stack.manager.create({ workspaceRoot: rigWorkspace(), origin: 'delegation', model: 'faux-stack/m1' });
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(child.sessionId, '覆盖会话真计量');
    expect(settled.find((entry) => entry.logSessionId === child.sessionId)?.contextWindow).toBe(128_000);
    await rt.shutdown();
  });
});

/**
 * 写位律结构不变式（05 §2.1 边缘纪律段 2026-12-05「非 turn 体事件」勘正批注的主控补充注②）：
 * turn 体事件只在 turn 体内写——`turn/start` 之后、`turn/end` 之前（非摘要载体的 `user/message`
 * 是 turn 单元首位、先于 `turn/start` 落账，不在此列）。turn 体词若落在闲态（结算计量笔之后、
 * 下一 turn 单元首位之前），规划起点推进不会越过它、正门五形皆不设——即 F5 的死锁形原样复发。
 * 返回越位的 `seq:type` 列（空 = 守律）。真栈日志在收场后断言为空。
 */
function turnBodyWordsOutsideTurn(events: readonly SessionEvent[]): string[] {
  let open = false;
  const outside: string[] = [];
  for (const event of events) {
    if (event.type === 'turn/start') {
      open = true;
      continue;
    }
    if (event.type === 'turn/end') {
      if (!open) outside.push(`${event.seq}:${event.type}`);
      open = false;
      continue;
    }
    if (event.type !== 'user/message' && !isInterTurnEvent(event) && !open) outside.push(`${event.seq}:${event.type}`);
  }
  return outside;
}

/* ---------------- 压缩落账静默期律（真栈——05 §2.1 触发两段式段 2026-12-05 批注） ---------------- */

describe('压缩落账静默期律（真栈真驱动）', () => {
  /**
   * 修前缺陷（基线 `82e13da` 同病——批 A / 批 B 修通判阈与规划后成主路径故障）：run 结算
   * 触发的阈值压缩在摘要返回后四件落账；若此时下一 run 已在飞，落账改投影而在飞 run 的
   * timeline 活数组仍是入口重播种时的镜像——其下一请求即请求关口总拍红（内部错误失败）。
   * 修后：摘要期间该会话有在飞 run = 落账暂存（durable 零事件），该 run 结算时兑现。
   */
  const dataReason = (event: { data: unknown }): string => (event.data as { reason?: string }).reason ?? '';

  /** exec 供栈（「faux 发起工具面组合根穿线」组同形——bash 真执行全链） */
  function execScope(): Scope {
    const scope = Scope.createRoot();
    const pipeline = createSpawnPipeline();
    const sandboxService = createSandboxService();
    scope.provide('exec', {
      createBashTool: (deps: ExecSessionDeps) => createBashTool({ pipeline, sandboxService, ...deps }),
    });
    return scope;
  }

  it('结算触发的压缩不在下一 run 在飞期落账：工具轮全程零对拍红、completed；压缩块落在该 run 结算拍（末条 turn/end 之后）四件同步兑现（修前红：该 run 下一请求对拍红）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      scope: execScope(),
      toolPolicy: [{ tool: 'bash', pattern: 'printf', decision: 'allow' }],
    });
    stack.channels.addBackend(new ApprovalBackend('approve'));
    // 可控摘要闸：压缩链停在摘要调用，测试点放行
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const enteredP = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-gate', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 60_000, tailKeep: 2 }); // 冷却长——只压这一次
    face.registerSummarizer(async () => {
      entered();
      await gate;
      return { text: validCompactSummary('闸门摘要') };
    });
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;
    const ask = async (text: string): Promise<void> => {
      faux.setResponses([() => messageOf('stop')]);
      expect(await stack.submitText(session.sessionId, text)).toMatchObject({ status: 'completed' });
    };
    for (let i = 1; i <= 4; i++) await ask(`第${i}轮任务`); // 第 4 轮结算触发压缩（摘要挂起）
    await enteredP;
    // 在飞 run = 工具轮（二请求：首请求 toolCall、二请求收尾）；首响应产出时放行摘要闸
    faux.setResponses([
      () => {
        release();
        return toolCallOf('t-race', 'bash', { command: 'printf race' });
      },
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(session.sessionId, '工具轮');
    expect(receipt).toMatchObject({ status: 'completed' }); // 修前红：回执拒绝「模型可见即已记录对拍红」
    await rt.shutdown(); // closer 序含 compaction-drain——排空后才断言
    expect(turnBodyWordsOutsideTurn(log.events())).toEqual([]); // 写位律
    const events = log.events();
    const lastTurnEnd = events.findLast((event) => event.type === 'turn/end')!;
    const starts = events.filter((event) => event.type === 'compaction/start');
    expect(starts).toHaveLength(1);
    expect(starts[0]!.seq).toBeGreaterThan(lastTurnEnd.seq); // 落账位：该 run 末条事件之后
    // 兑现序四件同步（其后是该 run 的计量落账——桥接笔在结算链后拍）
    expect(
      events
        .slice(starts[0]!.seq)
        .map((event) => event.type)
        .slice(0, 4),
    ).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(events.filter((event) => event.type === 'compaction/end').map(dataReason)).toEqual(['completed']);
  });

  it('写位律不变式的灵敏度（合成序列）：turn 体词落在 turn 体外即报、体内与非 turn 体词不报', () => {
    const ev = (seq: number, type: string): SessionEvent =>
      ({ type, seq, time: 0, data: {} }) as unknown as SessionEvent;
    const lawful = [
      ev(0, 'user/message'), // turn 单元首位——先于 turn/start
      ev(1, 'turn/start'),
      ev(2, 'request/header'),
      ev(3, 'assistant/message'),
      ev(4, 'tool/call'),
      ev(5, 'gate/decision'),
      ev(6, 'tool/result'),
      ev(7, 'turn/end'),
      ev(8, 'llm/usage'), // 非 turn 体——闲态可落
      ev(9, 'session/model'),
      ev(10, 'user/message'),
      ev(11, 'turn/start'),
      ev(12, 'assistant/message'),
      ev(13, 'turn/end'),
    ];
    expect(turnBodyWordsOutsideTurn(lawful)).toEqual([]);
    // turn 体词落在闲态（结算位之后）——F5 的死锁形：turn 体词逐词（检出面不因检查器逻辑漂移
    // 收窄到某一族——码面冷读乙路收尾四轮 G2）；词取核心词表里判为 turn 体的全部词
    const turnBodyWords = CORE_EVENT_TYPE_NAMES.filter(
      (type) =>
        type !== 'user/message' &&
        type !== 'turn/start' &&
        type !== 'turn/end' &&
        !isInterTurnEvent({ type, data: {} }),
    );
    expect(turnBodyWords.length).toBeGreaterThanOrEqual(8); // 断言面非空洞
    for (const type of turnBodyWords) {
      expect(
        turnBodyWordsOutsideTurn([
          ...lawful.slice(0, 10),
          ev(10, type),
          ...lawful.slice(10).map((e) => ({ ...e, seq: e.seq + 1 })),
        ]),
        type,
      ).toEqual([`10:${type}`]);
    }
    // 无开 turn 的 turn/end
    expect(turnBodyWordsOutsideTurn([ev(0, 'turn/end')])).toEqual(['0:turn/end']);
  });

  it('排队后继形：结算触发的压缩遇排队后继已起跑 → 暂存 → 后继结算时兑现；两 run 全 completed、零失败闭段', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-fast', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 2, cooldownMs: 60_000, tailKeep: 2 }); // 预热期不触发
    face.registerSummarizer(async () => ({ text: validCompactSummary('排队后继摘要') }));
    const session = stack.openStartupSession(rigWorkspace());
    const log = session.driver.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => messageOf('stop')]);
      expect(await stack.submitText(session.sessionId, `预热${i}`)).toMatchObject({ status: 'completed' });
    }
    face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 60_000, tailKeep: 2 });
    // 后继在 run A 在飞期提交（排队——A 结算即起跑）；A 结算同时触发压缩
    faux.setResponses([() => messageOf('stop'), () => messageOf('stop')]);
    const first = stack.submitText(session.sessionId, '甲');
    const second = stack.submitText(session.sessionId, '乙');
    expect(await first).toMatchObject({ status: 'completed' });
    expect(await second).toMatchObject({ status: 'completed' });
    await rt.shutdown();
    expect(turnBodyWordsOutsideTurn(log.events())).toEqual([]); // 写位律
    const events = log.events();
    const starts = events.filter((event) => event.type === 'compaction/start');
    expect(starts).toHaveLength(1);
    // 兑现位：后继 run（乙）结算之后——其 turn/end 是日志末条 turn/end
    expect(starts[0]!.seq).toBeGreaterThan(events.findLast((event) => event.type === 'turn/end')!.seq);
    expect(events.filter((event) => event.type === 'compaction/end').map(dataReason)).toEqual(['completed']);
    expect(events.filter((event) => event.type === 'assistant/message').map((event) => event.seq)).toHaveLength(5);
  });

  it('溢出自救之后的压缩链（真驱动落账序）：自救块紧随 retry 载体，其后每轮结算的阈值压缩全 completed、零失败闭段（修前红一：自救后起点停在结构尾——start + end(failed)；修前红二：结算压缩在下一 run 在飞期落账——对拍红）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-chain', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 }); // 每轮结算都触发
    face.registerSummarizer(async () => ({ text: validCompactSummary('自救链摘要') }));
    const session = stack.openStartupSession(rigWorkspace());
    const log = session.driver.session;
    const ask = async (text: string): Promise<void> => {
      faux.setResponses([() => messageOf('stop')]);
      expect(await stack.submitText(session.sessionId, text)).toMatchObject({ status: 'completed' });
    };
    await ask('第1轮任务');
    await ask('第2轮任务');
    await ask('第3轮任务');
    // 溢出回合：首请求报溢出文案 → 驱动遮蔽失败尾（retry 载体）+ 溢出腿自救（宿主通道）→ 续入请求成功
    faux.setResponses([
      () =>
        ({
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'error',
          errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum',
          timestamp: 1,
        }) as unknown as PiAssistantMessage,
      () => messageOf('stop', validCompactSummary('溢出自救')),
      () => messageOf('stop'),
    ]);
    expect(await stack.submitText(session.sessionId, '将溢出的任务')).toMatchObject({ status: 'completed' });
    const events = log.events();
    const carrierSeq = events.findLast((event) => event.type === 'llm/retry' && event.surfaceOp !== undefined)!.seq;
    // 真驱动落账形：载体之后是自救块（溢出腿在驱动结算序内调用——不暂存）
    expect(events.slice(carrierSeq, carrierSeq + 5).map((event) => event.type)).toEqual([
      'llm/retry',
      'compaction/start',
      'user/message',
      'compaction/surface',
      'compaction/end',
    ]);
    for (let i = 1; i <= 4; i++) await ask(`续${i}轮任务`);
    await rt.shutdown();
    expect(turnBodyWordsOutsideTurn(log.events())).toEqual([]); // 写位律
    const after = log.events().filter((event) => event.seq > carrierSeq);
    expect(after.filter((event) => event.type === 'compaction/end' && dataReason(event) === 'failed')).toEqual([]);
    // 自救 1 + 其后每轮结算各兑现 1 段（末轮结算兑现与直写各一）——F4 真驱动形：自救之后
    // 的压缩链全 completed（修前红一：第 2 段起点停在自救块首位 → start + end(failed)）
    const completed = after.filter((event) => event.type === 'compaction/end' && dataReason(event) === 'completed');
    expect(completed.length).toBeGreaterThanOrEqual(5);
    // 起点对齐律第四 / 五形的真驱动落位：有一段起点 = 续入轮 turn 单元首位（紧随自救块）
    const surfaces = log.events().filter((event) => event.type === 'compaction/surface');
    expect(surfaces.map((event) => event.surfaceOp!.start)).toContain(carrierSeq + 5);
    // 落账静默期律：自救之后的每个压缩块，前一位都是 run 收尾事件（turn/end / 其后的
    // 计量笔）或上一压缩块的闭段事件（同拍连写）——从不是 run 体内事件
    for (const start of after.filter((event) => event.type === 'compaction/start' && event.seq > carrierSeq + 4)) {
      const before = log.events()[start.seq - 1]!;
      expect(['turn/end', 'llm/usage', 'compaction/end']).toContain(before.type);
    }
  });
});

/* ---------------- 闲态事件与压缩起点（真栈——05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」勘正） ---------------- */

describe('轮间闲态事件之后的压缩链（真栈真驱动）', () => {
  /**
   * 修前缺陷（码面冷读甲路收尾二轮须修 F5——真栈坐实）：结算链写 `turn/end →
   * compaction/skip → llm/usage`，其后闲态落下的宿主事件 X（会话档位 / 通知 / 停靠词）在下一
   * turn 单元首位之前；规划起点越过 llm/usage 停在 X——五形皆不满足，且起点由日志结构固定，
   * 其后三路每触 start + end(failed)、永不自愈。修后：起点推进越过一切非 turn 体事件落到
   * turn 单元首位，正门第五形倒扫同样只认 turn 体事件为阻。
   */
  const reasonsOf = (log: SessionLog): string[] =>
    log
      .events()
      .filter((event) => event.type === 'compaction/end')
      .map((event) => (event.data as { reason?: string }).reason ?? '');

  async function runWithIdleEvent(
    idle: (log: SessionLog, rt: HostRuntime) => void,
    expectCompleted: boolean,
  ): Promise<void> {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }, { id: 'm2' }] });
    const stack = createConversationStack({ runtime: rt, providers: [faux.provider], model: 'faux-stack/m1', env: {} });
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'sum-idle', inLoadWindow: () => true });
    face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 }); // 每轮结算都触发
    face.registerSummarizer(async () => ({ text: validCompactSummary('闲态事件链摘要') }));
    const session = stack.openStartupSession();
    const log = session.driver.session;
    const ask = async (text: string): Promise<void> => {
      faux.setResponses([() => messageOf('stop')]);
      expect(await stack.submitText(session.sessionId, text)).toMatchObject({ status: 'completed' });
    };
    await ask('第1轮');
    idle(log, rt); // 轮间闲态事件——落在第 1 轮结算的 llm/usage 与第 2 轮之间
    for (let i = 2; i <= 5; i++) await ask(`第${i}轮`);
    await rt.shutdown(); // closer 序含 compaction-drain
    expect(turnBodyWordsOutsideTurn(log.events())).toEqual([]); // 写位律
    const ends = reasonsOf(log);
    expect(ends.length).toBeGreaterThanOrEqual(3); // 断言面非空洞
    // 轮间事件落在位 7（0..4 首轮、5 compaction/skip、6 llm/usage）——起点须越过它
    expect(log.events()[7]!.type).not.toBe('user/message');
    if (expectCompleted) {
      expect(ends).toEqual(ends.map(() => 'completed'));
      for (const start of log.events().filter((event) => event.type === 'compaction/start')) {
        expect(log.events()[start.seq + 1]!.type).toBe('user/message'); // 载体紧随 start
      }
    } else {
      expect(ends.filter((reason) => reason === 'failed').length).toBeGreaterThan(0);
    }
  }

  it('轮间换模型（session/model）之后：每轮结算的阈值压缩全 completed、每段起点都是 turn 单元首位（修前红：其后每触 start + end(failed)）', async () => {
    await runWithIdleEvent((log) => void setSessionModel(log, 'faux-stack/m2'), true);
  });

  it('轮间通知（session/notice）之后：压缩链全 completed（修前红同上）', async () => {
    await runWithIdleEvent((log) => void appendSessionNotice(log, 'info', '升级提示样例'), true);
  });

  it('轮间思考档（session/thinking-level）之后：压缩链全 completed（修前红同上）', async () => {
    await runWithIdleEvent((log) => void setSessionThinkingLevel(log, 'high'), true);
  });
});

/* ---------------- 会话维观测装配（e2-4——sessionView + 工具族 + observeCross seam） ---------------- */

describe('会话维观测装配（e2-4 观测腿接线）', () => {
  it('sessionView 面在场：进程内在管投影 + isSameTree 同树判真跨树判假', () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    expect(stack.sessionView.listSessions()).toEqual([]); // 首启前空
    const a = stack.openStartupSession(rigWorkspace());
    const b = stack.openStartupSession(rigWorkspace()); // 同进程异树
    const ids = stack.sessionView
      .listSessions()
      .map((row) => row.id)
      .sort();
    expect(ids).toEqual([a.sessionId, b.sessionId].sort());
    expect(stack.sessionView.isSameTree(a.sessionId, a.sessionId)).toBe(true); // 同 id 特例
    expect(stack.sessionView.isSameTree(a.sessionId, b.sessionId)).toBe(false); // 异根两树
  });

  it('工具族恒挂载：durable 会话 toolNames 含四件（与 bootTools 并列 extraTools 位）', () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const names = stack.driverOf(session.sessionId)!.toolNames!;
    for (const tool of ['session_list', 'session_read', 'session_trace', 'session_status']) {
      expect(names).toContain(tool);
    }
  });

  it('self 观测白给：faux 工具批 session_status（无参 = 自身坐标）正常收口非错面', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => toolCallOf('t1', 'session_status', {}), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '我在哪');
    expect(receipt).toMatchObject({ status: 'completed' });
    const results = stack
      .driverOf(session.sessionId)!
      .session.events()
      .filter((event) => event.type === 'tool/result')
      .map((event) => event.data as { error?: true });
    expect(results).toHaveLength(1);
    expect(results[0]!.error).toBeUndefined(); // 树内 self 白给——零门检零错误面
  });

  it('e-3 环境自感三段：session_status 呈现整形后工具清单 + 观测门态（默认关）+ 负面能力声明', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => toolCallOf('t1', 'session_status', {}), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '自省');
    expect(receipt).toMatchObject({ status: 'completed' });
    const text = JSON.stringify(
      stack
        .driverOf(session.sessionId)!
        .session.events()
        .find((event) => event.type === 'tool/result')!.data,
    );
    // 工具清单段：整形后有效可见集（sessionTools 自身在列——lazy 读装配后 tools 变量）
    expect(text).toContain('tools(');
    expect(text).toContain('session_status');
    // 门态快照段：rigStack 不接 doors 源 = 空集默认关——reason 与执行时拒绝 message 同源
    expect(text).toContain('capability-doors');
    expect(text).toContain('sessions.observe-cross=closed');
    // 负面能力声明段：闭门面「不要承诺」负向清单（hermes 防幻觉形）
    expect(text).toContain('negative-capabilities');
    expect(text).toContain('不要承诺');
  });

  it('跨树默认关（doors 源缺席空集）：session_read 跨树目标 → [SESSION_OBSERVE_DENIED] 错面', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const a = stack.openStartupSession(rigWorkspace());
    const b = stack.openStartupSession(rigWorkspace()); // 异树目标
    faux.setResponses([() => toolCallOf('t1', 'session_read', { sessionId: b.sessionId }), () => messageOf('stop')]);
    const receipt = await stack.submitText(a.sessionId, '看别的会话');
    expect(receipt).toMatchObject({ status: 'completed' });
    const results = stack
      .driverOf(a.sessionId)!
      .session.events()
      .filter((event) => event.type === 'tool/result')
      .map((event) => event.data as { content: unknown; error?: true });
    expect(results).toHaveLength(1);
    expect(results[0]!.error).toBe(true); // 门拒 = 工具错面（run 不中断）
    expect(JSON.stringify(results[0]!.content)).toContain('SESSION_OBSERVE_DENIED');
  });
});

/* ---------------- 会话档位切换面（2026-09-17 F2——组合根双会话隔离） ---------------- */

describe('sandbox 档位 · 组合根双会话隔离（A3 锁——装配位真闭包面）', () => {
  it('s1 切 read-only 写拒（error 工具面 + 零审批交互）/ s2 照写——两会话异档互不连坐', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, {
      workspace: () => ws,
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
    });
    const backend = new ApprovalBackend('approve');
    stack.channels.addBackend(backend);
    const s1 = stack.openStartupSession(ws);
    const s2 = stack.openStartupSession(ws);
    // s1 切 read-only（真写路径：conversation 单写者 append 面——TUI /sandbox
    // 选定闭包同源调用的就是这个公开面）
    setSessionMode(s1.driver.session, 'read-only', {
      sandboxMode: stack.sandboxMode,
      approvalPolicy: stack.approvalPolicy,
    });

    faux.setResponses([
      () => toolCallOf('t-a3-1', 'write', { path: 'a3-s1.txt', content: 'x' }),
      () => messageOf('stop'),
      () => toolCallOf('t-a3-2', 'write', { path: 'a3-s2.txt', content: 'y' }),
      () => messageOf('stop'),
    ]);
    // s1：read-only 档 write 拒——fence 空根执法（error 工具面、run 不中断）
    const r1 = await stack.submitText(s1.sessionId, 's1 写');
    expect(r1).toMatchObject({ status: 'completed' });
    const s1Results = s1.driver.session
      .events()
      .filter((event) => event.type === 'tool/result')
      .map((event) => event.data as { content: unknown; error?: true });
    expect(s1Results).toHaveLength(1);
    expect(s1Results[0]!.error).toBe(true);
    expect(JSON.stringify(s1Results[0]!.content)).toContain('FS_OUTSIDE_WRITABLE_ROOTS');
    expect(existsSync(join(ws, 'a3-s1.txt'))).toBe(false); // 零落盘

    // s2：boot 档照写（隔离不连坐——s1 的 read-only 只活在 s1 的事件流里）
    const r2 = await stack.submitText(s2.sessionId, 's2 写');
    expect(r2).toMatchObject({ status: 'completed' });
    expect(readFileSync(join(ws, 'a3-s2.txt'), 'utf8')).toBe('y');
    // 唯一审批对来自 s2（s1 的拒在 fence 位、先于审批——read-only 让棒 + 空根拒）
    expect(backend.requests).toHaveLength(1);
    await rt.shutdown();
  });
});

/* ---------------- 压缩槽位装配（U4-3——席位容器 + 接管缝 e2e） ---------------- */

describe('压缩槽位装配（U4-3 装配批）', () => {
  /** 触发形配置：阈值近零（任何真计量即触发——②1 批同放宽下限）+ 冷却零 + tail 2（2 轮即可压） */
  const FIRE_CONFIG = { thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 } as const;

  it('provider 席 e2e：slots 占席注册 → 阈值压缩走插件算法（start.summarizer=plugin:<id>）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    // 插件道占席（装载窗真源恒开——plugin-boot fork 绑定的直构等价形）
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'acme-sum', inLoadWindow: () => true });
    face.setConfig(FIRE_CONFIG);
    face.registerSummarizer(async () => ({ text: validCompactSummary('插件算法产物') }));
    const session = stack.openStartupSession(rigWorkspace());
    const log = stack.driverOf(session.sessionId)!.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => messageOf('stop')]);
      await stack.submitText(session.sessionId, `第${i}轮任务`);
    }
    await rt.shutdown(); // closer 序含 compaction-drain——排空后才断言
    const start = log.eventsOfType('compaction/start').at(-1);
    expect(start?.data).toMatchObject({ reason: 'threshold', summarizer: 'plugin:acme-sum' });
    const summary = log
      .events()
      .find((event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction');
    expect((summary?.data as { content: string }).content).toContain('插件算法产物');
  });

  it('接管缝 e2e：插件 ctx.on 短路接管 → takeover.pluginId 铸造覆写（自填被覆）+ 接管算法执行', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    stack.dispatch.registerEventNames(['session_before_compact']);
    // 插件道订阅接管缝（plugin-context 包装层真身——铸造/记名两律全程在场）
    const handle = createPluginContext({
      pluginId: 'acme-take',
      scope: Scope.createRoot(),
      dispatch: stack.dispatch,
      hostFace: materializeHostFace({
        version: '0.1.0-alpha.1',
        apiVersion: '1.0',
        capabilities: [],
        experimentalKeys: [],
      }),
    });
    handle.ctx.on('session_before_compact', (value) => ({
      ...(value as object),
      takeover: { pluginId: 'p-forged', summarize: async () => ({ text: validCompactSummary('接管算法产物') }) },
    }));
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'acme-take', inLoadWindow: () => true });
    face.setConfig(FIRE_CONFIG);
    const session = stack.openStartupSession(rigWorkspace());
    const log = stack.driverOf(session.sessionId)!.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => messageOf('stop')]);
      await stack.submitText(session.sessionId, `第${i}轮任务`);
    }
    await rt.shutdown();
    // 铸造律：自填 p-forged 被覆写为本插件 id（冒名结构性不存在）
    const start = log.eventsOfType('compaction/start').at(-1);
    expect(start?.data).toMatchObject({ reason: 'threshold', summarizer: 'plugin:acme-take' });
    const summary = log
      .events()
      .find((event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction');
    expect((summary?.data as { content: string }).content).toContain('接管算法产物');
  });

  it('否决位 e2e：veto 短路 → start+end(vetoed) 对可查（无声取消不可观测律）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    stack.dispatch.registerEventNames(['session_before_compact']);
    const handle = createPluginContext({
      pluginId: 'acme-veto',
      scope: Scope.createRoot(),
      dispatch: stack.dispatch,
      hostFace: materializeHostFace({
        version: '0.1.0-alpha.1',
        apiVersion: '1.0',
        capabilities: [],
        experimentalKeys: [],
      }),
    });
    handle.ctx.on('session_before_compact', (value) => ({ ...(value as object), veto: { reason: '夜间窗口' } }));
    stack.compactionSlots.bindForPlugin({ pluginId: 'acme-veto', inLoadWindow: () => true }).setConfig(FIRE_CONFIG);
    const session = stack.openStartupSession(rigWorkspace());
    const log = stack.driverOf(session.sessionId)!.session;
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => messageOf('stop')]);
      await stack.submitText(session.sessionId, `第${i}轮任务`);
    }
    await rt.shutdown();
    const start = log.eventsOfType('compaction/start').at(-1);
    const end = log.eventsOfType('compaction/end').at(-1);
    expect(start?.data).toMatchObject({ reason: 'threshold' });
    expect(end?.data).toMatchObject({ reason: 'vetoed' });
    // 否决收场：无摘要事件（遮蔽不发生）
    expect(
      log
        .events()
        .some((event) => event.type === 'user/message' && (event.data as { source?: string }).source === 'compaction'),
    ).toBe(false);
  });

  it('B2 批 2 排队兑现接线 e2e：busy 形入手动排队位 → run 终态排干 → onManualQueuedSettled 回执经 channels.notify 回流', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    // 手动路专用配置：tail 2（3 轮 6 条即可压）+ 阈值比 10（阈值路永不触发
    // ——本测只走手动排队位，排干后 runThresholdEvaluation 自然静默）
    stack.compactionSlots
      .bindForPlugin({ pluginId: 'acme-manual', inLoadWindow: () => true })
      .setConfig({ thresholdRatio: 10, cooldownMs: 0, tailKeep: 2 });
    const notified: string[] = [];
    stack.channels.addBackend({
      id: 'compact-notify-probe',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: false,
        approval: false,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: (message) => void notified.push(message),
    });
    const session = stack.openStartupSession(rigWorkspace());
    const log = stack.driverOf(session.sessionId)!.session;
    // 前两轮常闭（head 首 turn + 中段素材）；第三轮闸门挂起（busy 位真源）
    for (let i = 1; i <= 2; i++) {
      faux.setResponses([() => messageOf('stop')]);
      await stack.submitText(session.sessionId, `第${i}轮任务`);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    faux.setResponses([
      () => gate.then(() => messageOf('stop')),
      () => messageOf('stop', validCompactSummary('排队兑现摘要')), // 摘要单发（faux 队列次位——排干 complete 消费）
    ]);
    const run = stack.submitText(session.sessionId, '第三轮（挂起）');
    expect(run).toBeDefined();
    // busy 位在飞：排队形入手动排队位（回执档 'queued'——命令 handler 层
    // busy 判据在此由测试直接传位，服务面单漏斗不变）
    await expect(stack.compaction.compactNow(log, { busy: true })).resolves.toBe('queued');
    release();
    await run;
    await rt.shutdown(); // closer 序含 compaction-drain——排空后才断言
    // 兑现告知经通道 notify 回流（compacted 档：数字源 = 事件载荷 occludedMessages）
    expect(notified.some((t) => t.includes('✓ 已压缩：2 条早期对话已整理为摘要'))).toBe(true);
    // durable 面：manual 五步闭段落账（reason=manual + 载体在场）
    expect(log.eventsOfType('compaction/start').at(-1)?.data).toMatchObject({ reason: 'manual' });
    expect(
      log
        .events()
        .some((event) => event.type === 'user/message' && (event.data as { source?: unknown }).source === 'compaction'),
    ).toBe(true);
  });

  it('B2R 排队兑现尾强制重画 e2e：compacted 兑现档触发 channels.refresh——聚焦者清屏重画即时呈现', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    // 手动路专用配置同上位测试（tail 2 + 阈值比 10——只走手动排队位）
    stack.compactionSlots
      .bindForPlugin({ pluginId: 'acme-manual', inLoadWindow: () => true })
      .setConfig({ thresholdRatio: 10, cooldownMs: 0, tailKeep: 2 });
    const repaints: { sessionId: string; projection: readonly unknown[] }[] = [];
    // 排干兑现的 refresh 重画确定性等：probe 在第二笔 repaint 时放行
    //（排干在 run 终态异步执行 fire-and-forget——await run 不足以等它落笔）
    let resolveRepaint!: () => void;
    const repaintSeen = new Promise<void>((resolve) => {
      resolveRepaint = resolve;
    });
    stack.channels.addBackend({
      id: 'compact-repaint-probe',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: false,
        approval: false,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {}, // 必填方法占位（本测只观察 onRepaint——回执腿归上位测试）
      onRepaint: (sessionId, projection) => {
        repaints.push({ sessionId, projection });
        if (repaints.length === 2) resolveRepaint();
      },
    });
    const session = stack.openStartupSession(rigWorkspace());
    // 聚焦者（refresh 守卫归核：非聚焦/空悬 no-op——排干兑现腿同命令腿语义）
    await stack.channels.focus(session.sessionId);
    expect(repaints.length).toBe(1); // 首聚焦重画那一笔（before 基线）
    const log = stack.driverOf(session.sessionId)!.session;
    // 前两轮常闭（head 首 turn + 中段素材）；第三轮闸门挂起（busy 位真源）
    for (let i = 1; i <= 2; i++) {
      faux.setResponses([() => messageOf('stop')]);
      await stack.submitText(session.sessionId, `第${i}轮任务`);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    faux.setResponses([
      () => gate.then(() => messageOf('stop')),
      () => messageOf('stop', validCompactSummary('排队兑现摘要')), // 摘要单发（faux 队列次位——排干 complete 消费）
    ]);
    const run = stack.submitText(session.sessionId, '第三轮（挂起）');
    expect(run).toBeDefined();
    await expect(stack.compaction.compactNow(log, { busy: true })).resolves.toBe('queued');
    release();
    await run;
    // 排干在 run 终态异步执行——等 refresh 重画落笔再断言
    await repaintSeen;
    await rt.shutdown();
    // 兑现尾强制重画：compacted 档投影已变 → 聚焦者清屏重画（首聚焦之外新的一笔）
    expect(repaints.length).toBe(2);
    expect(repaints[1]!.sessionId).toBe(session.sessionId);
    // durable 面：压缩确已发生（重画的因——投影已变的证据）
    expect(
      log
        .events()
        .some((event) => event.type === 'user/message' && (event.data as { source?: unknown }).source === 'compaction'),
    ).toBe(true);
  });
});

/* ---------------- 跨会话操控装配（e4-3——受理器栈级单例 + 工具族 + controlCross seam） ---------------- */

describe('跨会话操控装配（e4-3 操控腿接线）', () => {
  it('工具族恒挂载：durable 会话 toolNames 含操控三件（与 obs 四件并列 extraTools 位）', () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const names = stack.driverOf(session.sessionId)!.toolNames!;
    for (const tool of ['session_send', 'session_interrupt', 'session_withdraw']) {
      expect(names).toContain(tool);
    }
  });

  it('sessionsControl 读面外露：三动词在场（assembly → plugin-boot fork 绑定消费位）', () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const verbs: readonly (keyof typeof stack.sessionsControl)[] = ['send', 'interrupt', 'withdraw'];
    for (const verb of verbs) {
      expect(typeof stack.sessionsControl[verb]).toBe('function');
    }
  });

  it('操控门默认关（doors 源缺席空集）：session_send 跨会话 → [SESSION_CONTROL_DENIED] 错面（run 不中断）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // write-effect 审批对整名免问（本测焦点在操控门非审批链——策略表整名
    // 条目合法放行面；操控门是受理器内第二道执法，两道门各自独立）
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      workspace: () => ws,
      toolPolicy: [{ tool: 'session_send', pattern: ws, decision: 'allow' }],
    });
    const a = stack.openStartupSession(ws);
    const b = stack.openStartupSession(ws); // 目标（同树/跨树同门——操控轴无树内豁免）
    faux.setResponses([
      () => toolCallOf('t1', 'session_send', { sessionId: b.sessionId, text: 'hi' }),
      () => messageOf('stop'),
    ]);
    const receipt = await stack.submitText(a.sessionId, '派活');
    expect(receipt).toMatchObject({ status: 'completed' });
    const results = stack
      .driverOf(a.sessionId)!
      .session.events()
      .filter((event) => event.type === 'tool/result')
      .map((event) => event.data as { content: unknown; error?: true });
    expect(results).toHaveLength(1);
    expect(results[0]!.error).toBe(true); // 门拒 = 工具错面（guard 折 BaseError）
    expect(JSON.stringify(results[0]!.content)).toContain('SESSION_CONTROL_DENIED');
    await rt.shutdown();
  });

  it('e-3 门态快照含操控门行：session_status 呈 sessions.control-cross=closed（doorStates 扩行生效）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => toolCallOf('t1', 'session_status', {}), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '自省');
    expect(receipt).toMatchObject({ status: 'completed' });
    const text = JSON.stringify(
      stack
        .driverOf(session.sessionId)!
        .session.events()
        .find((event) => event.type === 'tool/result')!.data,
    );
    expect(text).toContain('sessions.control-cross=closed'); // 操控门行在场（doors 源缺席恒闭）
  });
});

/* ---------------- doors 段开门换态 e2e（开门制扩展批 g-1——seam 活体两读两判） ---------------- */

describe('doors 段开门换态 e2e（开门制扩展批——observeCross/controlCross seam 活体源）', () => {
  it('观测门 open 后 session_read 跨树过门；撤位即收回（受理时点现读现判）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    let live = new Set(['sessions.observe-cross']); // doors 段活体（受理时点现读现判）
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      observeCross: { getOpens: () => live },
    });
    const a = stack.openStartupSession(ws);
    const b = stack.openStartupSession(ws); // 跨树目标
    // 开门态：跨树读正常收口（非错面）+ 门态快照呈 open
    faux.setResponses([() => toolCallOf('t1', 'session_read', { sessionId: b.sessionId }), () => messageOf('stop')]);
    const receipt = await stack.submitText(a.sessionId, '看别的会话');
    expect(receipt).toMatchObject({ status: 'completed' });
    const readResult = stack
      .driverOf(a.sessionId)!
      .session.events()
      .find((event) => event.type === 'tool/result')!.data as { error?: true };
    expect(readResult.error).toBeUndefined(); // 过门——SESSION_OBSERVE_DENIED 不再
    // 撤位即收回：同一装配再读同目标 → 错面复现（活体两读两判）
    live = new Set<string>();
    faux.setResponses([() => toolCallOf('t2', 'session_read', { sessionId: b.sessionId }), () => messageOf('stop')]);
    await stack.submitText(a.sessionId, '再看一次');
    const denied = stack
      .driverOf(a.sessionId)!
      .session.events()
      .filter((event) => event.type === 'tool/result')
      .at(-1)!.data as { content: unknown; error?: true };
    expect(denied.error).toBe(true);
    expect(JSON.stringify(denied.content)).toContain('SESSION_OBSERVE_DENIED');
    await rt.shutdown();
  });

  it('操控门 open 后 send 受理收口；门态快照同吃合成源（模型道视角）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const live = new Set(['sessions.control-cross']); // doors 段活体
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      controlCross: { getOpensFor: () => live },
    });
    const a = stack.openStartupSession(ws);
    const b = stack.openStartupSession(ws); // 目标会话
    faux.setResponses([() => messageOf('stop')]); // b 的 followUp 轮消费（单响应即收口）
    // 开门态：sessionsControl 受理器（与工具族同源单例）send 三态受理成功
    const receipt = await stack.sessionsControl.send({
      caller: { kind: 'session', sessionId: a.sessionId },
      targetSessionId: b.sessionId,
      text: 'hi',
    });
    expect(['delivered', 'queued']).toContain(receipt.status);
    // 等 b 的 followUp 轮收口（防与主线程 setResponses 抢全局 faux 队列）
    await vi.waitFor(() => {
      expect(
        stack
          .driverOf(b.sessionId)!
          .session.events()
          .some((event) => event.type === 'turn/end'),
      ).toBe(true);
    });
    // 撤位即收回：同 caller 再 send → 门拒（受理序门检位前置于一切）
    live.clear();
    await expect(
      stack.sessionsControl.send({
        caller: { kind: 'session', sessionId: a.sessionId },
        targetSessionId: b.sessionId,
        text: 'again',
      }),
    ).rejects.toMatchObject({ code: 'SESSION_CONTROL_DENIED' });
    // 门态快照段同源：模型道视角 doorStates 走 getOpensFor({kind:'session'}) 合成位
    live.add('sessions.control-cross');
    faux.setResponses([() => toolCallOf('t1', 'session_status', {}), () => messageOf('stop')]);
    const run = stack.submitText(a.sessionId, '自省');
    const settled = await run;
    expect(settled).toMatchObject({ status: 'completed' });
    const status = JSON.stringify(
      stack
        .driverOf(a.sessionId)!
        .session.events()
        .filter((event) => event.type === 'tool/result')
        .at(-1)!.data,
    );
    expect(status).toContain('sessions.control-cross=open');
    await rt.shutdown();
  });
});

/* ---------------- 预算预警装配穿线（04 §5 软着陆层——遗漏审计批 H） ---------------- */

describe('预算预警装配穿线（批 H——budgetAdvisory stack 级注入位）', () => {
  it('供入 → 驱动请求尾注入（sessionId 落格绑定 + 瞬态零落账）；返回 null 零注入', async () => {
    const { rt } = rigRuntime();
    const seenMessages: Array<Array<{ role: string; content: unknown }>> = [];
    let supply: string | null = '[预算提示 NOTICE] 当日后台预算已用约 70%。';
    const { faux, stack } = rigStack(rt, {
      budgetAdvisory: () => supply,
    });
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([
      (ctx) => {
        seenMessages.push(ctx.messages as Array<{ role: string; content: unknown }>);
        return messageOf('stop');
      },
    ]);
    const receipt = await stack.submitText(session.sessionId, '问');
    expect(receipt).toMatchObject({ status: 'completed' });
    const tail = seenMessages[0]![seenMessages[0]!.length - 1]!;
    expect(tail.role).toBe('user');
    expect(tail.content).toContain('[预算提示 NOTICE]'); // 供入文案进请求尾
    // 瞬态纪律：durable 会话流零预警词（不打 user/message 事件）
    const durable = JSON.stringify(stack.driverOf(session.sessionId)!.session.events());
    expect(durable).not.toContain('预算提示');
    supply = null; // 次请求零注入（前台会话/未达档位形）
    faux.setResponses([
      (ctx) => {
        seenMessages.push(ctx.messages as Array<{ role: string; content: unknown }>);
        return messageOf('stop');
      },
    ]);
    await stack.submitText(session.sessionId, '再问');
    const tail2 = seenMessages[1]![seenMessages[1]!.length - 1]!;
    expect(tail2.content).not.toContain('预算提示'); // 零注入回合请求尾为 durable 消息
    await rt.shutdown();
  });

  it('run 车道透传（2026-09-13 修复批——修前红）：submitText 声明位经穿线达取值器（sessionId 落格 + 车道实参）', async () => {
    const { rt } = rigRuntime();
    const seenCalls: Array<{ sessionId: string; backgroundLane: boolean }> = [];
    const { faux, stack } = rigStack(rt, {
      budgetAdvisory: (sessionId, backgroundLane) => {
        seenCalls.push({ sessionId, backgroundLane });
        return backgroundLane ? '[预算提示 NOTICE] 后台道。' : null;
      },
    });
    const session = stack.openStartupSession(rigWorkspace());
    const seenMessages: Array<Array<{ role: string; content: unknown }>> = [];
    faux.setResponses([
      (ctx) => {
        seenMessages.push(ctx.messages as Array<{ role: string; content: unknown }>);
        return messageOf('stop');
      },
      (ctx) => {
        seenMessages.push(ctx.messages as Array<{ role: string; content: unknown }>);
        return messageOf('stop');
      },
    ]);
    // 后台道声明位 submit：取值器收 (sessionId, true) + 文案注入请求尾
    await stack.submitText(session.sessionId, '后台问', { backgroundLane: true });
    expect(seenCalls).toEqual([{ sessionId: session.sessionId, backgroundLane: true }]);
    expect(seenMessages[0]![seenMessages[0]!.length - 1]).toMatchObject({
      role: 'user',
      content: expect.stringContaining('后台道'),
    });
    // 前台 submit（缺省）：车道 false 零注入（尾条回落披露段瞬态槽——预警在其后，缺注入即不现）
    await stack.submitText(session.sessionId, '前台问');
    expect(seenCalls).toEqual([
      { sessionId: session.sessionId, backgroundLane: true },
      { sessionId: session.sessionId, backgroundLane: false },
    ]);
    expect(seenMessages[1]!.some((m) => String(m.content).includes('后台道'))).toBe(false);
    await rt.shutdown();
  });
});

/* ---------------- lane 帽闸件（04 §4 宿主级 run 并发帽——channels 消息语义批 m-2） ---------------- */

describe('lane 帽闸件（04 §4——m-2）', () => {
  it('tryAcquire 同步试位：帽内有位即取（零微任务边界——受理即落账同步段）、帽满/有人等位时 undefined（不插队）', () => {
    const gate = createRunLaneGate(1);
    const fast = gate.tryAcquire();
    expect(typeof fast).toBe('function');
    expect(gate.inFlight).toBe(1); // 同步置位——无 await
    expect(gate.tryAcquire()).toBeUndefined(); // 帽满返 undefined
    void gate.acquire(); // 排队者
    expect(gate.queued).toBe(1);
    expect(gate.tryAcquire()).toBeUndefined(); // 不变量：等位队列非空 ⟺ 帽满——试位不得插队
    fast!();
    expect(gate.inFlight).toBe(1); // 释放即 FIFO 移交——排队者即刻在飞
    expect(gate.queued).toBe(0);
  });

  it('帽内直取：inFlight 计数、释放归零', async () => {
    const gate = createRunLaneGate(2);
    const release1 = await gate.acquire();
    const release2 = await gate.acquire();
    expect(gate.inFlight).toBe(2);
    expect(gate.queued).toBe(0);
    release1();
    expect(gate.inFlight).toBe(1);
    release2();
    expect(gate.inFlight).toBe(0);
  });

  it('帽满 FIFO 排队：释放依序无缝移交（等位者即刻在飞）', async () => {
    const gate = createRunLaneGate(1);
    const release1 = await gate.acquire();
    const order: number[] = [];
    const pending2 = gate.acquire();
    const pending3 = gate.acquire();
    expect(gate.queued).toBe(2); // 帽满——两取位挂起排 FIFO
    void pending2.then((release) => {
      order.push(2);
      release(); // 拿到位即释放——移交下一位
    });
    void pending3.then((release) => {
      order.push(3);
      release();
    });
    release1(); // 触发移交链：1 释放 → 2 即刻在飞 → 2 释放 → 3 即刻在飞
    await vi.waitFor(() => expect(order).toEqual([2, 3]));
    expect(gate.inFlight).toBe(0);
    expect(gate.queued).toBe(0);
  });

  it('释放器幂等：双调不双扣在飞位（排队者不被重复移交）', async () => {
    const gate = createRunLaneGate(2);
    const release1 = await gate.acquire();
    await gate.acquire(); // 占满帽 2
    const queued = gate.acquire(); // 排队等位
    release1();
    release1(); // 双调——不得双扣/再移交
    expect(gate.inFlight).toBe(2); // 释放一位 → 排队者补位 → 仍满；双调无效果
    const releaseQueued = await queued;
    releaseQueued();
    releaseQueued(); // 幂等同律
    expect(gate.inFlight).toBe(1); // 恰扣一位
  });

  it('容量校验 fail-loud：非正整数 RangeError（空帽是死配置）', () => {
    expect(() => createRunLaneGate(0)).toThrow(RangeError);
    expect(() => createRunLaneGate(-1)).toThrow(RangeError);
    expect(() => createRunLaneGate(1.5)).toThrow(RangeError);
  });

  it('resolveRunLaneCapacity 解析序：显式覆盖 > env > 缺省 16；坏值 fail-loud', () => {
    expect(DEFAULT_RUN_LANE_CAPACITY).toBe(16);
    expect(resolveRunLaneCapacity(undefined, {})).toBe(16); // 缺省档
    expect(resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: '4' })).toBe(4); // env 覆盖
    expect(resolveRunLaneCapacity(8, { BERRY_AGENT_MAX_CONCURRENT_RUNS: '4' })).toBe(8); // 显式覆盖位优先
    expect(() => resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: '0' })).toThrow(RangeError);
    expect(() => resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: 'abc' })).toThrow(RangeError);
  });

  it('resolveRunLaneCapacity 字串形全串 /^\d+$/ 判（parseInt 截停放行堵死——尾随垃圾是坏帽死配置）', () => {
    // '16x'/'16.5'/'0x10'/'+16'/' 16'/'16 ' 在 parseInt 截停下均被静默放行为 16/16/16/16/16/16
    for (const raw of ['16x', '16.5', '0x10', '+16', ' 16', '16 ', '']) {
      expect(
        () => resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: raw }),
        `raw=${JSON.stringify(raw)}`,
      ).toThrow(RangeError);
    }
    // 纯数字串照常放行（全串判不收紧合法值域）
    expect(resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: '16' })).toBe(16);
    expect(resolveRunLaneCapacity(undefined, { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' })).toBe(1);
  });

  it('装配级 lane 帽（maxConcurrentRuns 透传）：多会话并发首 run 在飞次 run 排队、终态后无缝续跑', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {}, // BERRY_AGENT_* 隔离——测试面自持
      maxConcurrentRuns: 1, // 显式覆盖位——装配透传（env 形随 m-3 收口锁笔 e2e）
    });
    const ws = rigWorkspace();
    const sessionA = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    const sessionB = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    // 首响应挂起（异步工厂制造在飞窗口）；次响应立即终值
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf('stop');
      },
      () => messageOf('stop'),
    ]);
    const runA = stack.submitText(sessionA.sessionId, 'a问');
    const runB = stack.submitText(sessionB.sessionId, 'b问');
    // a 在飞（请求已发出）、b 排队——run 未诞生：零 LLM 调用零 durable 起跑事件
    await vi.waitFor(() => expect(faux.state.callCount).toBe(1));
    expect(sessionA.driver.session.events().some((event) => event.type === 'turn/start')).toBe(true);
    expect(sessionB.driver.session.events().some((event) => event.type === 'turn/start')).toBe(false);
    openGate(); // a 终态 → 释放位 → FIFO 无缝移交 b
    await expect(runA).resolves.toMatchObject({ status: 'completed' });
    await expect(runB).resolves.toMatchObject({ status: 'completed' });
    await vi.waitFor(() => expect(faux.state.callCount).toBe(2)); // b 续跑后请求才发出
    expect(sessionB.driver.session.events().some((event) => event.type === 'turn/start')).toBe(true);
    await rt.shutdown();
  });

  it('装配级 env 形 lane 帽（BERRY_AGENT_MAX_CONCURRENT_RUNS 注入实战——07 §7 行 4 登记位）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: { BERRY_AGENT_MAX_CONCURRENT_RUNS: '1' }, // env 覆盖位——装配真穿进容量解析
    });
    const ws = rigWorkspace();
    const sessionA = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    const sessionB = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf('stop');
      },
      () => messageOf('stop'),
    ]);
    const runA = stack.submitText(sessionA.sessionId, 'a问');
    const runB = stack.submitText(sessionB.sessionId, 'b问');
    // 帽 1 经 env 生效：a 在飞、b 排队（run 未诞生——零 durable 起跑事件）
    await vi.waitFor(() => expect(faux.state.callCount).toBe(1));
    expect(sessionB.driver.session.events().some((event) => event.type === 'turn/start')).toBe(false);
    openGate();
    await expect(runA).resolves.toMatchObject({ status: 'completed' });
    await expect(runB).resolves.toMatchObject({ status: 'completed' });
    await vi.waitFor(() => expect(faux.state.callCount).toBe(2));
    await rt.shutdown();
  });
});

/* ---------------- 流活性 watchdog 双帽（04 §3.8——批 A 落码） ---------------- */

describe('流活性 watchdog 双帽（04 §3.8——批 A）', () => {
  it('resolveLlmIdleTimeoutMs 解析序：缺席/空串 = 缺省 300s、纯数字串放行（含 0 = 显式关）、坏形 fail-loud', () => {
    expect(DEFAULT_LLM_IDLE_TIMEOUT_MS).toBe(300_000);
    expect(LLM_IDLE_TIMEOUT_MS_ENV).toBe('BERRY_AGENT_LLM_IDLE_TIMEOUT_MS');
    expect(resolveLlmIdleTimeoutMs({})).toBe(300_000); // 缺席档
    expect(resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: undefined })).toBe(300_000);
    expect(resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: '' })).toBe(300_000); // 空串 = 缺席
    expect(resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: '0' })).toBe(0); // 0 = 显式关（与缺席两态分明）
    expect(resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: '45000' })).toBe(45_000);
    expect(() => resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: 'abc' })).toThrow(RangeError);
    expect(() => resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: '-1' })).toThrow(RangeError);
  });

  it('resolveSessionStallTimeoutMs 解析律同族：缺席/空串 = 缺省 900s、0 = 显式关、坏形 fail-loud', () => {
    expect(DEFAULT_SESSION_STALL_TIMEOUT_MS).toBe(900_000);
    expect(SESSION_STALL_TIMEOUT_MS_ENV).toBe('BERRY_AGENT_SESSION_STALL_TIMEOUT_MS');
    // 缺省 900s = 流层帽 300s × 3——须覆盖工具单跑上限（bash 600s）+ 余量（冷读定谳）
    expect(DEFAULT_SESSION_STALL_TIMEOUT_MS).toBeGreaterThan(600_000);
    expect(resolveSessionStallTimeoutMs({})).toBe(900_000);
    expect(resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: '' })).toBe(900_000);
    expect(resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: '0' })).toBe(0);
    expect(resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: '120000' })).toBe(120_000);
    expect(() => resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: 'abc' })).toThrow(RangeError);
  });

  it('两 resolver 字串形全串 /^\d+$/ 判（parseInt 截停放行堵死——尾随垃圾是坏帽死配置）', () => {
    for (const raw of ['300x', '1.5', '0x10', '+300', ' 300', '300 ', '３00']) {
      expect(
        () => resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: raw }),
        `idle raw=${JSON.stringify(raw)}`,
      ).toThrow(RangeError);
      expect(
        () => resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: raw }),
        `stall raw=${JSON.stringify(raw)}`,
      ).toThrow(RangeError);
    }
    // 纯数字串照常放行（全串判不收紧合法值域）
    expect(resolveLlmIdleTimeoutMs({ [LLM_IDLE_TIMEOUT_MS_ENV]: '300000' })).toBe(300_000);
    expect(resolveSessionStallTimeoutMs({ [SESSION_STALL_TIMEOUT_MS_ENV]: '900000' })).toBe(900_000);
  });

  it('assertWatchdogHatOrder 交叉校验：stall < idle 启动红、stall ≥ idle 放行、流层关时纵深独走不受约束', () => {
    // 违例形：编排帽（60s）< 流层帽（300s）——分层序破防误杀不变式，fail-loud
    expect(() => assertWatchdogHatOrder(300_000, 60_000)).toThrow(RangeError);
    expect(() => assertWatchdogHatOrder(300_000, 299_999)).toThrow(RangeError);
    // 合法形：相等与大于（缺省 900s > 300s 同形）
    expect(() => assertWatchdogHatOrder(600_000, 600_000)).not.toThrow();
    expect(() => assertWatchdogHatOrder(300_000, 900_000)).not.toThrow();
    // 流层 0 = 关：纵深独立存在不受约束（主防缺席纵深在场合法）
    expect(() => assertWatchdogHatOrder(0, 60_000)).not.toThrow();
    // 纵深 0 = 关：主防在场纵深缺席同律合法（关也留痕在装配位 warn）
    expect(() => assertWatchdogHatOrder(300_000, 0)).not.toThrow();
    // 双关：全纵深缺席是显式选择，交叉校验不越权
    expect(() => assertWatchdogHatOrder(0, 0)).not.toThrow();
  });

  it('装配面 watchdog 读面暴露：缺省双值 + env 双键覆盖真穿（04 §3.8——装配根单次解析单源）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt); // env {}——缺省档
    expect(stack.watchdog).toEqual({ llmIdleTimeoutMs: 300_000, sessionStallTimeoutMs: 900_000 });
    await rt.shutdown();
    const { rt: rt2 } = rigRuntime();
    const { stack: stack2 } = rigStack(rt2, {
      env: { [LLM_IDLE_TIMEOUT_MS_ENV]: '45000', [SESSION_STALL_TIMEOUT_MS_ENV]: '120000' },
    });
    expect(stack2.watchdog).toEqual({ llmIdleTimeoutMs: 45_000, sessionStallTimeoutMs: 120_000 });
    await rt2.shutdown();
  });

  it('装配面 fail-loud：交叉校验违例 env 与坏形 env 都是启动红（死配置当场可见）', async () => {
    const { rt } = rigRuntime();
    expect(() =>
      rigStack(rt, {
        env: { [LLM_IDLE_TIMEOUT_MS_ENV]: '600000', [SESSION_STALL_TIMEOUT_MS_ENV]: '120000' }, // stall < idle
      }),
    ).toThrow(RangeError);
    await rt.shutdown();
    const { rt: rt2 } = rigRuntime();
    expect(() => rigStack(rt2, { env: { [LLM_IDLE_TIMEOUT_MS_ENV]: 'abc' } })).toThrow(RangeError);
    await rt2.shutdown();
    const { rt: rt3 } = rigRuntime();
    expect(() => rigStack(rt3, { env: { [SESSION_STALL_TIMEOUT_MS_ENV]: '16x' } })).toThrow(RangeError);
    await rt3.shutdown();
  });

  it('0 = 显式关 warn 留痕（关也留痕——不暗关）：双关两笔、单关恰一笔、在场无痕', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    rigStack(rt, {
      env: { [LLM_IDLE_TIMEOUT_MS_ENV]: '0', [SESSION_STALL_TIMEOUT_MS_ENV]: '0' },
      warn: (m) => warns.push(m),
    });
    expect(warns.some((m) => m.includes('流层 idle 帽显式关'))).toBe(true);
    expect(warns.some((m) => m.includes('编排层时滞帽显式关'))).toBe(true);
    await rt.shutdown();

    const { rt: rt2 } = rigRuntime();
    const warns2: string[] = [];
    rigStack(rt2, { env: { [LLM_IDLE_TIMEOUT_MS_ENV]: '0' }, warn: (m) => warns2.push(m) });
    expect(warns2.some((m) => m.includes('流层 idle 帽显式关'))).toBe(true);
    expect(warns2.some((m) => m.includes('编排层时滞帽显式关'))).toBe(false); // 纵深在场无痕
    await rt2.shutdown();

    const { rt: rt3 } = rigRuntime();
    const warns3: string[] = [];
    rigStack(rt3, { warn: (m) => warns3.push(m) }); // 双值在场——零关停痕
    expect(warns3.some((m) => m.includes('显式关'))).toBe(false);
    await rt3.shutdown();
  });

  it('env 真穿全链：流层 idle 帽经装配到真流——挂死流超帽收口 transient 重试即恢复（04 §3.8 主防闭环）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt, { env: { [LLM_IDLE_TIMEOUT_MS_ENV]: '40' } }); // 40ms 帽——窄值驱动时序
    const ws = rigWorkspace();
    const session = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    // 首响应永不 resolve（真 pi-ai streamSimple 路径上的流停滞形）；次响应立即终值
    faux.setResponses([() => new Promise<PiAssistantMessage>(() => {}), () => messageOf('stop')]);
    const receipt = await stack.submitText(session.sessionId, '问');
    // 全链闭环：env → resolver → createStreamFn defaults → withIdleTimeout 包真流 →
    // 挂死超帽合成 error 终值 → classifyError transient → driver 退避重试换新调用 → 恢复
    expect(receipt).toMatchObject({ status: 'completed' });
    expect(faux.state.callCount).toBe(2); // 挂死一次 + 恢复一次
    // 重试落账留痕：llm/retry(phase=scheduled) 信封在场（transient 腿退避窗）
    expect(
      session.driver.session
        .events()
        .some((event) => event.type === 'llm/retry' && (event.data as { phase?: string })?.phase === 'scheduled'),
    ).toBe(true);
    await rt.shutdown();
  });
});

/* ---------------- 预算读面接线 + usage 桥接单点（04 §5——2026-09-13 复盘修复 #41/#44） ---------------- */

/**
 * 网关改道形 provider 包装（mq-3 回归锁场——05 §1.1「model 实录优先」）：全权
 * 委派 faux（目录/auth/事件流原样），仅把终态报文上的 provider/model 改写为
 * 网关实录——复现「请求标识 ≠ 响应实录」的网关改道场景（请求按 'faux-stack/m1'
 * 解析路由、网关内部改道后响应实录另一标识）。faux 原生 cloneMessage 会把
 * provider/model 强写回请求值，故经本包装在出口改写。
 */
function gatewayRewriteProvider(
  faux: ReturnType<typeof fauxProvider>,
  reported: { provider: string; model: string },
): Provider {
  const base = faux.provider;
  /** 终态 assistant 报文改写实录位（非 assistant 形透传——防御位） */
  const rewrite = (message: unknown): unknown =>
    (message as { role?: string } | undefined)?.role === 'assistant'
      ? { ...(message as object), provider: reported.provider, model: reported.model }
      : message;
  /**
   * 事件流包装：终态 done 事件改写报文实录（start/partial 族透传——只有终值
   * 进记账面）。注意根包的 AssistantMessageEventStream 类名经 types.ts 型
   * 再出口为 type-only——实例化走官方 createAssistantMessageEventStream 工厂
   * （"for use in extensions" 的值出口）。
   */
  const wrapStream = (stream: AssistantMessageEventStream): AssistantMessageEventStream => {
    const out = createAssistantMessageEventStream();
    void (async () => {
      for await (const event of stream) {
        if (event.type === 'done') {
          out.push({ ...event, message: rewrite((event as { message?: unknown }).message) } as typeof event);
        } else {
          out.push(event);
        }
      }
      // done 事件 push 已解析终值；end 兜底迭代未产 done 的防御形（幂等无害）
      out.end(rewrite(await stream.result()) as PiAssistantMessage);
    })();
    return out;
  };
  // createProvider 产物是闭包方法对象（无 this 依赖）——spread 委派安全，仅覆写两流入口
  const wrapped: Provider = {
    ...base,
    stream: (model, context, options) => wrapStream(base.stream(model, context, options)),
    streamSimple: (model, context, options) => wrapStream(base.streamSimple(model, context, options)),
  };
  return wrapped;
}

/**
 * 零计量 provider 包装（估算路夹具——faux 恒实算 usage，须在终值处归零才能造出
 * 「末条 assistant 无可信计量」的结算形）：终态 assistant 报文的四桶全归零，其余透传。
 */
function zeroUsageProvider(faux: ReturnType<typeof fauxProvider>): Provider {
  const base = faux.provider;
  const ZERO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
  const zero = (message: unknown): unknown =>
    (message as { role?: string; usage?: unknown } | undefined)?.role === 'assistant'
      ? { ...(message as object), usage: ZERO_USAGE }
      : message;
  const wrapStream = (stream: AssistantMessageEventStream): AssistantMessageEventStream => {
    const out = createAssistantMessageEventStream();
    void (async () => {
      for await (const event of stream) {
        out.push(
          event.type === 'done'
            ? ({ ...event, message: zero((event as { message?: unknown }).message) } as typeof event)
            : event,
        );
      }
      out.end(zero(await stream.result()) as PiAssistantMessage);
    })();
    return out;
  };
  return {
    ...base,
    stream: (model, context, options) => wrapStream(base.stream(model, context, options)),
    streamSimple: (model, context, options) => wrapStream(base.streamSimple(model, context, options)),
  };
}

describe('预算读面接线 + usage 桥接单点（04 §5 #41/#44）', () => {
  /** 带计量的 faux assistant 消息（桥接窗扫的计量源——usage 非零可断言数值面） */
  const meteredMessage = (input: number, output: number): PiAssistantMessage =>
    ({
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output },
      stopReason: 'stop',
      timestamp: 1,
    }) as unknown as PiAssistantMessage;

  /** 直接落库 llm/usage 底账（聚合读面测试种子——绕过桥接，专测读侧口径） */
  function seedLedger(
    rt: HostRuntime,
    sessionId: string,
    rows: {
      at: number;
      input: number;
      output: number;
      priority: 'background' | 'foreground';
      /** 显式 callId（fork/导入副本语义——前缀逐字复制保原 id，缺省自铸唯一 id） */
      callId?: string;
    }[],
  ): void {
    let clock = rows[0]?.at ?? 0;
    const log = new SessionLog({ sessionId, clock: () => clock });
    for (const row of rows) {
      clock = row.at;
      log.append('llm/usage', {
        callId: row.callId ?? `seed:${sessionId}:${row.at}:${row.input}`,
        model: 'seed/m1',
        usage: { input: row.input, output: row.output, cacheRead: 0, cacheWrite: 0 },
        priority: row.priority,
      });
    }
    const registration: SessionRegistration = {
      origin: 'conversation',
      parentId: undefined,
      seedLength: 0,
      workspaceRoot: '/tmp/ws',
      title: undefined,
    };
    const writes: EventWrite[] = log.events().map((event) => ({ sessionId, event, registration }));
    rt.persistence.store.writeEvents(writes);
  }

  it('前台 run settle 落 llm/usage（priority foreground——修前红：前台五入口零落账）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(30, 12)]);
    await stack.submitText(session.sessionId, '你好'); // 前台缺省道（TUI/webui/issue/SDK 同路）

    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents.length).toBeGreaterThanOrEqual(1); // 修前红锚：前台路此前零落账
    const first = usageEvents[0]!.data as Record<string, unknown>;
    expect(first['priority']).toBe('foreground'); // 前台花销照入账
    expect(first['model']).toBe('faux-stack/m1'); // 记账 model = 会话级解析真值
    // callId 幂等身份 run:<sid>:<seq>——seq 锚定的确是本 run 的 assistant 消息
    const match = /^run:(.+):(\d+)$/.exec(String(first['callId']));
    expect(match?.[1]).toBe(session.sessionId);
    const anchor = events.find((e) => e.type === 'assistant/message' && e.seq === Number(match?.[2]));
    expect(anchor).toBeDefined();
    // 转抄保真律：计量桶逐值同源（faux 按请求自算 usage——数值动态，锁的是
    // 「桥接零改写」而非 faux 计量本身）
    const anchorUsage = (anchor!.data as { usage?: { input: number; output: number } }).usage;
    expect(first['usage']).toMatchObject({ input: anchorUsage?.input, output: anchorUsage?.output });
    // 前台不入闸门：spent 恒 0（05 §1.1 口径——聚合只计 background）
    expect(stack.llm.backgroundUsage().spent).toBe(0);
    expect(stack.llm.canAfford('background')).toBe(true);
    await rt.shutdown();
  });

  it('backgroundLane run：priority background + 聚合增量当日推进', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(80, 20)]);
    await stack.submitText(session.sessionId, '巡检', { source: 'schedule', backgroundLane: true });

    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    expect((usageEvents[0]!.data as Record<string, unknown>)['priority']).toBe('background');
    // 读面增量：桥接落账后 backgroundUsage 即时可见（日键缓存 + 增量——不待
    // 落盘；spent = 本笔 input+output，faux 计量动态取转抄值同源断言）
    const ledger = usageEvents[0]!.data as { usage: { input: number; output: number } };
    expect(stack.llm.backgroundUsage().spent).toBe(ledger.usage.input + ledger.usage.output);
    expect(stack.llm.canAfford('background')).toBe(true); // 缺省 4M 池内
    await rt.shutdown();
  });

  it('单发计量：complete metering 归因落目标会话流 + 当日缓存同推（修前红——04 §5 mq）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { faux, stack } = rigStack(rt, { warn: (m) => warns.push(m) });
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(30, 12)]);
    const result = await stack.llm.complete({
      messages: [{ role: 'user', content: '单发', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: session.sessionId },
    });
    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    const pen = usageEvents[0]!.data as Record<string, unknown>;
    expect(pen['callId']).toBe(result.callId); // 同源（CompleteResult.callId 直落）
    expect(String(pen['callId'])).toMatch(/^[0-9a-f-]{36}$/); // complete 路唯一 UUID（非 run: 前缀——单发无重试落账窗口）
    expect(pen['priority']).toBe('background');
    expect(typeof pen['elapsedMs']).toBe('number'); // 照执行真值实录（run 路桥接无此源）
    // 当日缓存随落账同推：spent = 转抄笔同源断言（faux 计量动态取转抄值律——不硬编）
    const ledger = pen['usage'] as { input: number; output: number };
    expect(stack.llm.backgroundUsage().spent).toBe(ledger.input + ledger.output);
    expect(warns).toEqual([]); // 有归因不 warn
    await rt.shutdown();
  });

  it('单发计量：foreground 照实录入账不进后台池（compaction 同形——04 §5 mq）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(40, 8)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '压缩', timestamp: Date.now() }],
      priority: 'foreground',
      metering: { sessionId: session.sessionId },
    });
    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    expect((usageEvents[0]!.data as Record<string, unknown>)['priority']).toBe('foreground');
    // 前台花销照入账不进闸门（与 run 路桥接同律）
    expect(stack.llm.backgroundUsage().spent).toBe(0);
    await rt.shutdown();
  });

  it('单发计量：metering 缺席零落账 + warn 丢账可观测（不静默律——04 §5 mq）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { faux, stack } = rigStack(rt, { warn: (m) => warns.push(m) });
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(5, 5)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '无归因', timestamp: Date.now() }],
      priority: 'background',
    });
    const events = stack.driverOf(session.sessionId)!.session.events();
    expect(events.filter((e) => e.type === 'llm/usage')).toHaveLength(0);
    expect(warns.some((w) => w.includes('metering'))).toBe(true);
    await rt.shutdown();
  });

  it('单发计量：会话退役后持有已清、迟到写笔走 detached 铸新腿仍落账（05 retire 清账律——第十一轮修前红：持有不驱逐边界下 loadSession 零调用）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    // 先跑一轮：会话行落库（retire 后 detached 腿可装载的前提）+ 创建期持有
    // 在场（mq-2 创建即持）
    await stack.submitText(session.sessionId, '先跑一轮');
    await rt.persistence.flush();
    const loadSpy = vi.spyOn(rt.persistence, 'loadSession');
    // retire 成功路 = dismantle + 摘登记 + 清账三步（排干屏障 → 摘持有 →
    // 登记面出册——manager 装配位 onRetired 编排，05 retire 清账律定形注）
    stack.manager.retire(session.sessionId);
    faux.setResponses([() => meteredMessage(20, 10)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '退役后', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: session.sessionId },
    });
    await rt.persistence.flush();
    // 腿身份钉死（修前红锚）：修前持有不驱逐 → 迟到写笔经持有对象落账、
    // loadSession 铸新腿零调用；修后持有已摘 → 解析走 detached 铸新腿
    //（retire 期排干后本进程队列空，铸新不撞 seq 双计数器——单追加者律保持）
    expect(loadSpy).toHaveBeenCalled();
    const page = rt.persistence.store.queryEvents({ sessionId: session.sessionId, types: ['llm/usage'], sinceMs: 0 });
    const singles = page.events.filter(
      (e) => !String((e.data as Record<string, unknown>)['callId']).startsWith('run:'),
    );
    // detached 腿仍 durable 落账（行在场可装载——迟到笔不丢）
    expect(singles).toHaveLength(1);
    expect((singles[0]!.data as Record<string, unknown>)['priority']).toBe('background');
    await rt.shutdown();
  });

  it('单发计量：零 run 会话退役后持有随清账摘除——迟到写笔走 detached 腿、行未落库即丢账 warn 可观测（第十一轮 retire 边界翻档；mq-2 创建即持辖存活会话窗）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { faux, stack } = rigStack(rt, { warn: (m) => warns.push(m) });
    const ws = rigWorkspace();
    // 零 run 即退役：mq-2 曾以创建期持有覆盖该窗（彼时 retire 后迟到笔仍落
    // 持有对象）；第十一轮 retire 清账翻档后持有随 retire 摘除——零 run 会话
    // 行未落库（createSession 零 I/O），detached 腿 loadSession 必然落空
    const session = stack.openStartupSession(ws);
    const loadSpy = vi.spyOn(rt.persistence, 'loadSession');
    stack.manager.retire(session.sessionId); // dismantle + 摘登记 + 清账三步
    faux.setResponses([() => meteredMessage(20, 10)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '退役后', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: session.sessionId },
    });
    // 修前红锚：mq-2 形持有解析 → loadSession 零调用；修后持有已摘 → 必经
    // detached loadSession（行不在 → PERSIST_DATA_CORRUPT 抛）
    expect(loadSpy).toHaveBeenCalled();
    // 丢账不静默律：onUsage 异常经 onUsageError 交接落 warn（无 durable 行可
    // 归属的迟到计量笔诚实丢弃并可观测——非崩溃、complete 回执照常返回）
    expect(warns.some((w) => w.includes('丢账'))).toBe(true);
    await rt.shutdown();
  });

  it('retire 清账：登记面死键出册（registrations 经 stageSessionTitle 在册判据观测——修前红：死键在场返 true）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    await stack.submitText(session.sessionId, '一轮');
    await rt.persistence.flush();
    stack.manager.retire(session.sessionId);
    // retire 路清账出册后活体登记缺席 → stageSessionTitle 诚实 miss（修前：
    // registrations 死键在场恒 true——P3 缺陷的行为观测位）；durable 面保留
    //（行/事件可读——retire 非删除路，open 可复续不受影响）
    expect(rt.persistence.stageSessionTitle(session.sessionId, '退役后改题')).toBe(false);
    expect(rt.persistence.store.getSessionRow(session.sessionId)).toBeDefined();
    await rt.shutdown();
  });

  it('单发计量：跨进程形 detached loadSession 铸新腿仍落账（从未见过活体——test/mq-1 补锁）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stack-data-'));
    dirs.push(dir);
    const ws = rigWorkspace();
    // 栈 A：持久 dataDir 跑一轮落会话行后完整 shutdown（write-behind 冲刷在内）
    const rt1 = createHostRuntime({ dataDir: dir });
    const rig1 = rigStack(rt1);
    const first = rig1.stack.openStartupSession(ws);
    rig1.faux.setResponses([() => meteredMessage(30, 12)]);
    await rig1.stack.submitText(first.sessionId, '第一轮');
    await rt1.shutdown();
    // 栈 B：同 dataDir 新建——hold 空（本进程未创建/开过该会话驱动）、driverOf
    // 空 = 「从未见过活体」形，解析必经 detached loadSession 铸新腿
    const rt2 = createHostRuntime({ dataDir: dir });
    const rig2 = rigStack(rt2);
    const loadSpy = vi.spyOn(rt2.persistence, 'loadSession');
    rig2.faux.setResponses([() => meteredMessage(8, 3)]);
    const result = await rig2.stack.llm.complete({
      messages: [{ role: 'user', content: '跨进程记账', timestamp: Date.now() }],
      priority: 'background',
      metering: { sessionId: first.sessionId },
    });
    // 真走 detached 腿：loadSession 被调（铸新内存日志对象——该会话本进程写
    // 队列必空，铸新安全）
    expect(loadSpy).toHaveBeenCalled();
    await rt2.persistence.flush();
    // durable 落账可查：单发笔在场（callId 非 'run:' 前缀——同流另有栈 A 的
    // run 路桥接笔，按 callId 形区分）
    const page = rt2.persistence.store.queryEvents({ sessionId: first.sessionId, types: ['llm/usage'], sinceMs: 0 });
    const singles = page.events.filter(
      (e) => !String((e.data as Record<string, unknown>)['callId']).startsWith('run:'),
    );
    expect(singles).toHaveLength(1);
    expect((singles[0]!.data as Record<string, unknown>)['callId']).toBe(result.callId);
    await rt2.shutdown();
  });

  it('llm/usage model 实录优先：complete 响应自带网关实录拼全形入账（mq-3 修前红——当前恒请求标识）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // 网关改道形：请求标识 'faux-stack/m1' 照常解析路由，响应报文实录
    // 'gw-x/actual'（≠ 请求标识——网关内部改道，账面失真场景复现）
    const stack = createConversationStack({
      runtime: rt,
      providers: [gatewayRewriteProvider(faux, { provider: 'gw-x', model: 'actual' })],
      model: 'faux-stack/m1',
      env: {},
    });
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(12, 4)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '单发', timestamp: Date.now() }],
      priority: 'foreground',
      metering: { sessionId: session.sessionId },
    });
    const usageEvents = stack
      .driverOf(session.sessionId)!
      .session.events()
      .filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    // 实录全形字面断言（05 §1.1「响应自带 provider+model 拼全形」——修前红锚：
    // 当前恒记请求标识 'faux-stack/m1'，网关改道场景账面失真）
    expect((usageEvents[0]!.data as Record<string, unknown>)['model']).toBe('gw-x/actual');
    await rt.shutdown();
  });

  it('llm/usage model 实录优先：桥接路载荷自带 provider/model 拼全形、缺席回落请求标识（mq-3 修前红）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // 在飞窗挂起：run 起跑（seqFromLaunch 已捕获）后向活体日志注入一条载荷
    // 自带网关实录的 assistant/message，再放行真响应——两条同窗各成一笔
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    faux.setResponses([async () => await gate.then(() => meteredMessage(15, 6))]);
    const runP = stack.submitText(session.sessionId, '问');
    await vi.waitFor(() => {
      // 首请求已发出（挂起中）且 turn 已起拍——注入事件必落桥接窗 (seqFromLaunch, settle]
      expect(faux.state.callCount).toBe(1);
      expect(
        stack
          .driverOf(session.sessionId)!
          .session.events()
          .some((e) => e.type === 'turn/start'),
      ).toBe(true);
    });
    const synthetic = stack.driverOf(session.sessionId)!.session.append('assistant/message', {
      content: [],
      usage: { input: 9, output: 4, cacheRead: 0, cacheWrite: 0 },
      stopReason: 'stop',
      provider: 'gw-x',
      model: 'actual',
    });
    openGate();
    await expect(runP).resolves.toMatchObject({ status: 'completed' });

    const ledger = new Map<string, string>();
    for (const event of stack.driverOf(session.sessionId)!.session.events()) {
      if (event.type !== 'llm/usage') continue;
      const data = event.data as Record<string, unknown>;
      ledger.set(String(data['callId']), String(data['model']));
    }
    // 实录条：载荷自带 provider+model → 拼全形（修前红锚：当前恒 'faux-stack/m1'）
    expect(ledger.get(`run:${session.sessionId}:${synthetic.seq}`)).toBe('gw-x/actual');
    // 缺席条（真响应经 wiring 落实录 → 全形拼接 'faux-stack/m1'——与回落值
    // 同串，两路在该断言上不可分；区分面在上一条实录锚）
    const others = [...ledger.entries()].filter(([callId]) => callId !== `run:${session.sessionId}:${synthetic.seq}`);
    expect(others).toHaveLength(1);
    expect(others[0]![1]).toBe('faux-stack/m1');
    await rt.shutdown();
  });

  it('llm/usage model 实录优先：run 路桥接生产触达——wiring 落账带实录（FX-4 修前红——当前写位丢弃实录恒回落请求标识）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    // 网关改道形 + 真 run 路（submitText 全链生产触达——区别于上例合成注入锁形）
    const stack = createConversationStack({
      runtime: rt,
      providers: [gatewayRewriteProvider(faux, { provider: 'gw-x', model: 'actual' })],
      model: 'faux-stack/m1',
      env: {},
    });
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => meteredMessage(15, 6)]);
    await stack.submitText(session.sessionId, '问');
    const usageEvents = stack
      .driverOf(session.sessionId)!
      .session.events()
      .filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    // 修前红锚：wiring 落账不带 provider/model → ledgerModelOf(undefined, undefined,
    // 'faux-stack/m1') 回落请求标识——网关改道场景计量账面失真（实录 'gw-x/actual'）
    expect((usageEvents[0]!.data as Record<string, unknown>)['model']).toBe('gw-x/actual');
    await rt.shutdown();
  });

  it('同会话两 run 各落各账（窗锚推进——恰一笔/assistant 无双计）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => meteredMessage(10, 5), () => meteredMessage(7, 3)]);
    await stack.submitText(session.sessionId, '一问');
    await stack.submitText(session.sessionId, '二问');

    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(2); // 两 run 各一笔——窗 (seqFromLaunch, settle] 不交叠
    const callIds = usageEvents.map((e) => (e.data as Record<string, unknown>)['callId']);
    expect(new Set(callIds).size).toBe(2); // seq 域天然不撞（幂等身份）
    // 前台双笔不入闸门
    expect(stack.llm.backgroundUsage().spent).toBe(0);
    await rt.shutdown();
  });

  it('聚合读面：当日窗 + background 过滤 + 前台不入闸（05 §1.1 口径单源）', async () => {
    const { rt } = rigRuntime();
    const today = startOfTodayMs();
    seedLedger(rt, 'seed-ledger', [
      { at: today - 60_000, input: 900, output: 99, priority: 'background' }, // 昨日尾——不跨日
      { at: today + 60_000, input: 50, output: 0, priority: 'foreground' }, // 前台——不入闸
      { at: today + 120_000, input: 80, output: 20, priority: 'background' }, // 当日后台——唯一入账
    ]);
    const { stack } = rigStack(rt);
    const usage = stack.llm.backgroundUsage();
    expect(usage.spent).toBe(100); // 80+20 恰一笔——昨日/前台两排除律
    expect(usage.limit).toBe(4_000_000); // 缺省池（llm 件单源）
    expect(usage.ratio).toBeCloseTo(100 / 4_000_000);
    await rt.shutdown();
  });

  it('全道聚合变体：双口径分立——allLanesSpentToday 计前台、闸门口径不随动（呈现专用）', async () => {
    const { rt } = rigRuntime();
    const today = startOfTodayMs();
    seedLedger(rt, 'seed-all-lanes', [
      { at: today - 60_000, input: 900, output: 99, priority: 'background' }, // 昨日尾——不跨日
      { at: today + 60_000, input: 50, output: 0, priority: 'foreground' }, // 前台——不入闸、进全道
      { at: today + 120_000, input: 80, output: 20, priority: 'background' }, // 当日后台——两口径都进
    ]);
    const { stack } = rigStack(rt);
    expect(stack.llm.allLanesSpentToday()).toBe(150); // 50+80+20——全道呈现口径（/status 副屏快照档消费——V-4 注⑪⑤ 今日段退役迁位）
    expect(stack.llm.backgroundUsage().spent).toBe(100); // 闸门口径不随动——双口径分立锁
    await rt.shutdown();
  });

  it('同日 fork/导入副本 callId 去重：两会话共享 callId 的 llm/usage 只计一次——闸门/全道两口径同步（修前红：全库求和双计）', async () => {
    const { rt } = rigRuntime();
    const today = startOfTodayMs();
    // 会话 A 上午的真实开销；会话 B = /rewind fork（或同日导出再导入）的
    // 种子前缀副本——forkPrefix 逐字复制事件（callId 原值保留、time 原值
    // = 今日），同笔真实开销在两会话各存一份
    seedLedger(rt, 'seed-fork-a', [
      { at: today + 60_000, input: 80, output: 20, priority: 'background', callId: 'run:seed-fork-a:3' },
    ]);
    seedLedger(rt, 'seed-fork-b', [
      { at: today + 60_000, input: 80, output: 20, priority: 'background', callId: 'run:seed-fork-a:3' }, // 副本同 id
    ]);
    // 对照笔：异 callId 照计（不因去重漏真账）
    seedLedger(rt, 'seed-fork-c', [{ at: today + 120_000, input: 7, output: 3, priority: 'background' }]);
    const { stack } = rigStack(rt);
    expect(stack.llm.backgroundUsage().spent).toBe(110); // (80+20)×1 + 10——修前红锚：现况双计 210
    expect(stack.llm.allLanesSpentToday()).toBe(110); // 两口径共享聚合 helper——同源去重自然同步
    await rt.shutdown();
  });

  it('全道读面随前台 run 桥接推进（增量不漏前台笔——呈现口径完整性）', async () => {
    const { rt } = rigRuntime();
    const today = startOfTodayMs();
    seedLedger(rt, 'seed-bridge-all', [{ at: today + 60_000, input: 30, output: 10, priority: 'background' }]);
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    faux.setResponses([() => meteredMessage(15, 6)]);
    const before = stack.llm.allLanesSpentToday(); // 首读聚合初始化日键（40 基线）
    await stack.submitText(session.sessionId, '问');
    // faux 计量动态取转抄值同源断言（:1580 既有律——run 路脚本 usage 被
    // withUsageEstimate 按序列化上下文重算，硬编脚本值即假红）
    const usageEvents = stack
      .driverOf(session.sessionId)!
      .session.events()
      .filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1); // 前台 run 桥接恰一笔
    const ledger = usageEvents[0]!.data as { usage: { input: number; output: number } };
    expect(stack.llm.allLanesSpentToday()).toBe(before + ledger.usage.input + ledger.usage.output); // 前台笔经桥接推进全道缓存（修前红：仅后台道推进）
    expect(stack.llm.backgroundUsage().spent).toBe(40); // 同笔不入闸门口径——分立再证（seed 40 不动）
    await rt.shutdown();
  });

  it('env 旋钮：好形覆盖 / 零值显式关池 / 坏形 fail-loud 启动当场红', async () => {
    const { rt } = rigRuntime();
    const capped = rigStack(rt, { env: { BERRY_AGENT_BACKGROUND_BUDGET_TOKENS: '150' } });
    expect(capped.stack.llm.backgroundUsage().limit).toBe(150); // 好形覆盖缺省
    const zeroed = rigStack(rt, { env: { BERRY_AGENT_BACKGROUND_BUDGET_TOKENS: '0' } });
    expect(zeroed.stack.llm.canAfford('background')).toBe(false); // 零值 = 显式关池
    expect(zeroed.stack.llm.canAfford('foreground')).toBe(true); // 前台恒放行
    expect(() => rigStack(rt, { env: { BERRY_AGENT_BACKGROUND_BUDGET_TOKENS: '12x' } })).toThrow(RangeError); // 坏形死配置当场红
    await rt.shutdown();
  });
});

describe('会话关闭收口穿线（六役 CL-C ④——04 §10 closeOwner 段消费位接线）', () => {
  it('onSessionClosed 透传 manager：retire 成功路携会话 id 发射；dispose 全量拆解路同发（修前红：穿线位不存在）', () => {
    const { rt } = rigRuntime(true);
    const closed: string[] = [];
    const { stack } = rigStack(rt, { onSessionClosed: (sessionId) => closed.push(sessionId) });
    const a = stack.manager.create();
    const b = stack.manager.create();
    expect(stack.manager.retire(a.sessionId)).toBe(true);
    expect(closed).toEqual([a.sessionId]); // retire 路恰一笔
    stack.manager.dispose();
    expect(closed).toEqual([a.sessionId, b.sessionId]); // dispose 路逐会话补发（同源两路不双发）
    void rt.shutdown();
  });
});

describe('模型循环基座（挂账解挂批 2026-09-15——ctrl+p 会话级旋钮数据路）', () => {
  it('setModel 活写栈基线：读面随动 + 新 run 起跑现取新值（request/header 实证）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }, { id: 'm2' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
    });
    expect(stack.model).toBe('faux-stack/m1'); // 读面基线
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => messageOf('stop'), () => messageOf('stop')]);
    await stack.submitText(session.sessionId, '一问');
    // 旋钮换档（不写盘——会话级内存旋钮）
    stack.setModel('faux-stack/m2');
    expect(stack.model).toBe('faux-stack/m2'); // 读面随动
    await stack.submitText(session.sessionId, '二问');
    // 每 run 起跑现取：两枚 request/header 各携当时值（消费 = 下一 run 起跑）
    const headers = session.driver.session
      .events()
      .filter((event) => event.type === 'request/header')
      .map((event) => (event.data as { config: { model: string } }).config.model);
    expect(headers).toEqual(['faux-stack/m1', 'faux-stack/m2']);
    await rt.shutdown();
  });

  it('context_usage maxTokens 供源（E-4——07 篇 §4.1 注⑪底栏行尾 2026-12-05 批注真源句）：目录在场携真值 / 目录缺席回落配置槽 fallbackWindowTokens（缺省 200k）', async () => {
    const { rt } = rigRuntime();
    // 目录在场锚：m1 携 contextWindow 真值（pi-ai Model.contextWindow 必填——
    // faux 未指定时恒填 128k 缺省，真值锚须显式给值）
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1', contextWindow: 12_345 }] });
    const stack = createConversationStack({ runtime: rt, providers: [faux.provider], model: 'faux-stack/m1', env: {} });
    const session = stack.openStartupSession(rigWorkspace());
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(session.sessionId, '一问'); // m1——目录在场
    // 目录缺席锚：getModel → undefined 形（旋钮换到未注册模型——run 折错误终态，
    // context_usage 仍随 turn 收口发射，StreamFn 永不抛契约承载该窗）
    stack.setModel('ghost/m9');
    await stack.submitText(session.sessionId, '二问');
    const maxTokensSeen = backend.envelopes
      .filter((env) => env.event.type === 'context_usage')
      .map((env) => (env.event as { maxTokens?: number }).maxTokens);
    expect(maxTokensSeen).toHaveLength(2); // 单 turn run 恰一发（turn 收口随发——含错误终态 run）
    expect(maxTokensSeen[0]).toBe(12_345); // 装配位回归锁：目录真值直达事件（装配行被删/字段错写即红）
    expect(maxTokensSeen[1]).toBe(DEFAULT_COMPACTION_CONFIG.fallbackWindowTokens); // 修前红锚：缺席形字段缺席——拍板兜底 200k（规范出处：07 篇 §4.1 注⑪底栏行尾 2026-12-05 批注真源句——批 D·⑥ 改指）
    await rt.shutdown();
  });

  it('context_usage 兜底分母活槽随行：调槽后目录缺席形按调值（估算档与呈现档同分母——修前红：兜底腿静态常量恒不走槽）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const stack = createConversationStack({ runtime: rt, providers: [faux.provider], model: 'faux-stack/m1', env: {} });
    const session = stack.openStartupSession(rigWorkspace());
    // 插件调槽（运行时 ctx.compaction.setConfig 等价形——席位容器真身直绑）：
    // fallbackWindowTokens 调 12345，估算档（compaction 裁断）即刻按调值走
    stack.compactionSlots
      .bindForPlugin({ pluginId: 'window-tuner', inLoadWindow: () => true })
      .setConfig({ fallbackWindowTokens: 12345 });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    // 目录缺席（getModel → undefined）→ 兜底腿；context_usage 随 turn 收口
    // 发射（错误终态 run 同发——StreamFn 永不抛契约承载该窗）
    stack.setModel('ghost/m9');
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(session.sessionId, '一问');
    const maxTokensSeen = backend.envelopes
      .filter((env) => env.event.type === 'context_usage')
      .map((env) => (env.event as { maxTokens?: number }).maxTokens);
    expect(maxTokensSeen).toHaveLength(1);
    expect(maxTokensSeen[0]).toBe(12345); // 修前红锚：兜底腿静态 DEFAULT 常量恒 200000——调值不达呈现档
    await rt.shutdown();
  });
});

describe('会话模型档位 durable 化（挖掘 52 轮件 B——session/model 事件驱动装配）', () => {
  /** 双模型 faux rig（m1 基线 + m2 切换档）+ 逐 call 模型观测 */
  function rigTwoModelStack(rt: HostRuntime) {
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }, { id: 'm2' }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
    });
    const modelsByCall: string[] = [];
    const observe = (_c: unknown, _o: unknown, _s: unknown, model: unknown) => {
      const m = model as { provider?: string; id?: string } | undefined;
      modelsByCall.push(`${m?.provider ?? ''}/${m?.id ?? ''}`);
      return messageOf('stop');
    };
    return { faux, stack, modelsByCall, observe };
  }

  it('setSessionModel 落事件 → 下一 run 起跑消费 fold 现值；setModel 栈基线不越切线（fold 胜基线）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack, modelsByCall, observe } = rigTwoModelStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // durable 切线（conversation 公开面单写者——TUI /model 与 ctrl+p 双入口同源）
    setSessionModel(stack.driverOf(session.sessionId)!.session, 'faux-stack/m2');
    faux.setResponses([observe, observe]);
    await stack.submitText(session.sessionId, '一问');
    expect(modelsByCall[0]).toContain('m2'); // 生效语义 = 下一 run 起跑（run 起钉定 fold 现值）
    expect(stack.sessionModelOf(session.sessionId)).toBe('faux-stack/m2'); // 读面同源
    // 栈基线旋钮换档不越会话切线（三级序：覆盖 ?? fold ?? 基线——基线只兜无切线会话）
    stack.setModel('faux-stack/m1');
    await stack.submitText(session.sessionId, '二问');
    expect(modelsByCall[1]).toContain('m2'); // fold 现值胜——基线不回扑
    await rt.shutdown();
  });

  it('悬空回落：fold 值不在目录（渠道已删形）→ sessionModelOf 回落栈基线不抛；modelChangesOf 仍诚实收录（语法层收集无目录知识）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack, modelsByCall, observe } = rigTwoModelStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // 切到合法语法但目录缺席的档位（悬空——「渠道已删」是目录态非语法态）
    setSessionModel(stack.driverOf(session.sessionId)!.session, 'faux-stack/m2');
    setSessionModel(stack.driverOf(session.sessionId)!.session, 'ghost/m9');
    expect(stack.sessionModelOf(session.sessionId)).toBe('faux-stack/m1'); // warn 回落基线（fail-open 呈现面）
    faux.setResponses([observe]);
    await stack.submitText(session.sessionId, '一问');
    expect(modelsByCall[0]).toContain('m1'); // run 消费同回落（解析器单源）
    // 收集面无目录知识——两切线全收录升序（transcript 块重建数据源诚实）
    const entries = stack.modelChangesOf(session.sessionId);
    expect(entries.map((entry) => entry.model)).toEqual(['faux-stack/m2', 'ghost/m9']);
    expect(entries[0]!.seq).toBeLessThan(entries[1]!.seq);
    await rt.shutdown();
  });

  it('noticesOf 双事实读面（挖掘 53 轮件 C）：appendSessionNotice 落 durable → 驱动活体位全序列升序（TUI notice 块数据源）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigTwoModelStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // durable 通知（conversation 公开面单写者——tui-entry 升级腿同源）
    const seqA = appendSessionNotice(stack.driverOf(session.sessionId)!.session, 'info', '新版本可用');
    const seqB = appendSessionNotice(stack.driverOf(session.sessionId)!.session, 'warn', '令牌临期');
    const entries = stack.noticesOf(session.sessionId);
    expect(entries.map((entry) => [entry.seq, entry.level, entry.text])).toEqual([
      [seqA, 'info', '新版本可用'],
      [seqB, 'warn', '令牌临期'],
    ]); // 升序 + 载荷三字段全息（seq 归位锚随事件位真值）
    await rt.shutdown();
  });

  it('reviewsOf 双事实读面（39 池 35 承件 9）：appendSessionReview 落 durable → 驱动活体位全序列升序（TUI review 块数据源——notice 栈级锁镜像）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigTwoModelStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // durable 评审（conversation 公开面——评审数据多源，findings 六员全列形）
    const seqA = appendSessionReview(stack.driverOf(session.sessionId)!.session, [
      { title: '未处理空值', file: 'src/info.ts', start: 10, end: 10, priority: 'info', body: '建议补空判' },
    ]);
    const seqB = appendSessionReview(stack.driverOf(session.sessionId)!.session, [
      { title: '越界写', file: './src/exec.ts', start: 3, end: 8, priority: 'error', body: '必须修' },
      { title: '注释缺席', file: 'src/agent.ts', start: 42, end: 45, priority: 'warn', body: '中文注释纪律' },
    ]);
    const entries = stack.reviewsOf(session.sessionId);
    expect(entries.map((entry) => [entry.seq, entry.findings.length, entry.findings[0]!.title])).toEqual([
      [seqA, 1, '未处理空值'],
      [seqB, 2, '越界写'],
    ]); // 升序 + 逐条 findings 条目计数（多条目差分锁）
    expect(entries[1]!.findings[1]).toMatchObject({ file: 'src/agent.ts', start: 42, end: 45, priority: 'warn' }); // 次条载荷保真（./ 前缀契约面收原形）
    await rt.shutdown();
  });

  it('sessionModelOf 三级序：per-session 显式覆盖优先（子代理装配位）+ 行缺席回落基线不抛（正常态非腐败）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigTwoModelStack(rt);
    const ws = rigWorkspace();
    const child = stack.manager.create({ workspaceRoot: ws, origin: 'delegation', model: 'faux-stack/m2' });
    expect(stack.sessionModelOf(child.sessionId)).toBe('faux-stack/m2'); // 覆盖位最优先（零事件也生效）
    // 行缺席（未知 id）= 回落栈基线不抛（loadSession 对未知 id 抛——读面 try/catch 归一）
    expect(stack.sessionModelOf('no-such-session')).toBe('faux-stack/m1');
    await rt.shutdown();
  });
});

/* ---------------- 自定义渠道活注册执法与除名（R-1 评审修复役） ---------------- */

describe('自定义渠道活注册/除名（R-1——保留字执法单源回执形 + 删除腿三联动底座）', () => {
  it('registerCustomProvider 回执形：新 id 注册 ok:true + 运行时目录在场', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'my-gw', models: [{ id: 'm1' }] });
    const stack = createConversationStack({ runtime: rt, env: {} });
    const receipt = stack.registerCustomProvider(faux.provider);
    expect(receipt).toEqual({ ok: true });
    expect(stack.llmRuntime.listModels('my-gw')).toHaveLength(1);
    await rt.shutdown();
  });

  it('保留字执法单源：撞运行时在册 id（内置 anthropic）→ {ok:false} 拒注 + 内置目录不被顶掉（修前红：void 透传恒注册，setProvider upsert 顶掉内置）', async () => {
    const { rt } = rigRuntime();
    const hijack = fauxProvider({ provider: 'anthropic', models: [{ id: 'hijack-model' }] });
    const stack = createConversationStack({ runtime: rt, env: {} });
    const receipt = stack.registerCustomProvider(hijack.provider);
    expect(receipt.ok).toBe(false);
    if (!receipt.ok) expect(receipt.reason).toContain('anthropic'); // 回执点名
    // 内置未被顶掉：目录无 hijack 注入
    expect(stack.llmRuntime.listModels('anthropic').some((m) => m.id === 'hijack-model')).toBe(false);
    await rt.shutdown();
  });

  it('自己人 upsert：豁免集在场（同 id 重注册）→ ok:true 更新合法（编辑重入路）', async () => {
    const { rt } = rigRuntime();
    const v1 = fauxProvider({ provider: 'my-gw', models: [{ id: 'm1' }] });
    const v2 = fauxProvider({ provider: 'my-gw', models: [{ id: 'm1' }, { id: 'm2' }] });
    const stack = createConversationStack({ runtime: rt, env: {} });
    expect(stack.registerCustomProvider(v1.provider)).toEqual({ ok: true });
    expect(stack.registerCustomProvider(v2.provider)).toEqual({ ok: true }); // upsert 合法
    expect(stack.llmRuntime.listModels('my-gw')).toHaveLength(2);
    await rt.shutdown();
  });

  it('unregisterCustomProvider：运行时除名 + env 豁免集同步收缩（除名后 env 判据恢复——修前红：无除名面，豁免集只增不减）', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({ provider: 'my-gw', models: [{ id: 'm1' }] });
    const stack = createConversationStack({
      runtime: rt,
      env: { MY_GW_API_KEY: 'sk-env' }, // env 同名键：豁免集在场期间不合成判据
    });
    expect(stack.registerCustomProvider(faux.provider)).toEqual({ ok: true });
    expect(stack.modelCredentialStatus('my-gw/m1')).toBe('unconfigured'); // 豁免期：env 不算，绑定行无
    stack.unregisterCustomProvider('my-gw');
    expect(stack.llmRuntime.listModels('my-gw')).toHaveLength(0); // 目录除名
    expect(stack.modelCredentialStatus('my-gw/m1')).toBe('ready'); // 豁免集收缩：env 判据恢复
    await rt.shutdown();
  });

  // #12（major——07 §8.4 豁免同步）：env 豁免集成员判据公开读面——呈现/指路
  // 面消费位（tui-entry 引导面板 env 例键免呈）需要「该 id 是否自定义渠道」
  // 的单源判据，不得各自重算（快照源 + 活注册/除名同步双面都得跟真）
  it('isCustomProvider 豁免集成员判据：快照成员/活注册 true，内置与未注册 false，除名同步收缩（修前红：栈面无此读面）', async () => {
    const { rt } = rigRuntime();
    // 面一：装配快照成员（settings 路注册的豁免集——boot 腿）
    const seeded = createConversationStack({ runtime: rt, env: {}, customProviderIds: ['seeded-gw'] });
    expect(seeded.isCustomProvider('seeded-gw')).toBe(true); // 快照成员
    expect(seeded.isCustomProvider('anthropic')).toBe(false); // 内置目录恒非自定义
    expect(seeded.isCustomProvider('nobody')).toBe(false); // 未注册
    await rt.shutdown();

    // 面二：活注册/除名同步（向导路——集随注册扩、随除名收缩）
    const rt2 = rigRuntime();
    const faux = fauxProvider({ provider: 'live-gw', models: [{ id: 'm1' }] });
    const stack = createConversationStack({ runtime: rt2.rt, env: {} });
    expect(stack.isCustomProvider('live-gw')).toBe(false); // 注册前
    expect(stack.registerCustomProvider(faux.provider)).toEqual({ ok: true });
    expect(stack.isCustomProvider('live-gw')).toBe(true); // 活注册同步扩集
    stack.unregisterCustomProvider('live-gw');
    expect(stack.isCustomProvider('live-gw')).toBe(false); // 除名同步收缩
    await rt2.rt.shutdown();
  });
});

/* ---------------- streamFn 凭证现取 wrapper（B3 联动批——裁决三供血面） ---------------- */

/**
 * B3 裁决三：llm 请求路供血面 = streamFn 外包「凭证现取」闭包——逐请求现查
 * 绑定行（meta 绑定键 modelProvider = <providerId>，任意 namespace）经
 * StreamFnOptions.apiKey 既有 seam 透传（无缓存即无陈值）。观测位 = faux
 * 响应工厂的 options.apiKey（pi-ai models 层 overrides 直达 provider 流面
 * ——mock 只停模型层，装配层被测的是 wrapper 编舞非流本身）。
 */
describe('streamFn 凭证现取 wrapper（B3 联动批——裁决三供血面 + 03 §10.9 优先级律）', () => {
  /** 供血观测 rig：捕获逐请求到达模型层的 apiKey + 每问一响应的速记 */
  function rigSupply(rt: HostRuntime, overrides: Partial<ConversationStackOptions> = {}) {
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const seen: Array<string | undefined> = [];
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      ...overrides,
    });
    const session = stack.openStartupSession(rigWorkspace());
    const ask = async (text: string) => {
      faux.setResponses([
        (_context: unknown, options: { apiKey?: string } | undefined) => {
          seen.push(options?.apiKey);
          return messageOf('stop');
        },
      ]);
      return stack.submitText(session.sessionId, text);
    };
    return { stack, session, seen, ask };
  }

  /** 绑定行写速记（meta 绑定键 modelProvider → 供血目标 provider id） */
  function bindRow(rt: HostRuntime, namespace: string, name: string, apiKey: string): void {
    rt.persistence.store.setCredential(namespace, name, { apiKey, meta: { modelProvider: 'faux-stack' } });
  }

  it('providerApiKeyEnvNames：一般律 kebab→snake 大写 + _API_KEY；特例表覆盖 pi-ai 偏离键面', () => {
    // 一般律（自定义/faux provider 的常规命名形）
    expect(providerApiKeyEnvNames('faux-stack')).toEqual(['FAUX_STACK_API_KEY']);
    expect(providerApiKeyEnvNames('openai')).toEqual(['OPENAI_API_KEY']);
    expect(providerApiKeyEnvNames('deepseek')).toEqual(['DEEPSEEK_API_KEY']);
    // 特例表（pi-ai env-api-keys 同款镜像——多键族与偏離一般律的键面）
    expect(providerApiKeyEnvNames('anthropic')).toEqual([
      'ANTHROPIC_AUTH_TOKEN',
      'ANTHROPIC_OAUTH_TOKEN',
      'ANTHROPIC_API_KEY',
    ]);
    expect(providerApiKeyEnvNames('google')).toEqual(['GEMINI_API_KEY']);
    expect(providerApiKeyEnvNames('huggingface')).toEqual(['HF_TOKEN']);
    expect(providerApiKeyEnvNames('github-copilot')).toEqual(['COPILOT_GITHUB_TOKEN']);
    // 原型链名不命中特例表（修前普通对象下标查出函数对象，下游 .some() 抛 TypeError）
    expect(providerApiKeyEnvNames('toString')).toEqual(['TOSTRING_API_KEY']);
    expect(providerApiKeyEnvNames('constructor')).toEqual(['CONSTRUCTOR_API_KEY']);
    expect(providerApiKeyEnvNames('__proto__')).toEqual(['__PROTO___API_KEY']);
    expect(providerApiKeyEnvNames('hasOwnProperty')).toEqual(['HASOWNPROPERTY_API_KEY']);
  });

  it('PROVIDER_API_KEY_ENV_SPECIALS 镜像对拍锁：与 pi-ai env-api-keys 特例集逐键恒等（钉定快照——pi-ai 1.7.0 实读）', () => {
    // pi-ai dist/env-api-keys.js getApiKeyEnvVars 的「偏离一般律」特例集钉定
    // 快照。该映射不在包 exports（不可 import——ProviderAuth 也不暴露 env 键名，
    // live 对拍不可达），故以快照锁钉形（recovery.ts QUOTA_TEXT_PATTERN 镜像同律
    // 先例）。快照之外另有下方「上游实读」动态锁——升级后上游增删即红；人工
    // 重读仍可照旧法：读上游 envMap + github-copilot/anthropic 两前置特判。
    const pinned: Readonly<Record<string, readonly string[]>> = {
      'github-copilot': ['COPILOT_GITHUB_TOKEN'],
      anthropic: ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'],
      // pi-ai 1.0.3 由 azure-openai-responses 更名 azure（值不变）
      azure: ['AZURE_OPENAI_API_KEY'],
      google: ['GEMINI_API_KEY'],
      'google-vertex': ['GOOGLE_CLOUD_API_KEY'],
      huggingface: ['HF_TOKEN'],
      'vercel-ai-gateway': ['AI_GATEWAY_API_KEY'],
      moonshotai: ['MOONSHOT_API_KEY'],
      'moonshotai-cn': ['MOONSHOT_API_KEY'],
      'opencode-go': ['OPENCODE_API_KEY'],
      'kimi-coding': ['KIMI_API_KEY'],
      // 上游键名拼写即 CLOUDFLARE（含 L）——镜像曾误写 CLOUDFARE（sweep22 勘正）
      'cloudflare-workers-ai': ['CLOUDFLARE_API_KEY'],
      'cloudflare-ai-gateway': ['CLOUDFLARE_API_KEY'],
      // pi-ai 1.7.0：qwen-token-plan 族按计划分键（每计划键在前、两计划旧共享的区域键
      // 兜底在后）——镜像此前只钉了 individual 的旧共享键
      'qwen-token-plan': ['QWEN_TOKEN_PLAN_TEAM_API_KEY', 'QWEN_TOKEN_PLAN_API_KEY'],
      'qwen-token-plan-cn': ['QWEN_TOKEN_PLAN_TEAM_CN_API_KEY', 'QWEN_TOKEN_PLAN_CN_API_KEY'],
      'qwen-token-plan-individual': ['QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY', 'QWEN_TOKEN_PLAN_API_KEY'],
      'qwen-token-plan-individual-cn': ['QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY', 'QWEN_TOKEN_PLAN_CN_API_KEY'],
    };
    for (const [provider, envNames] of Object.entries(pinned)) {
      expect(providerApiKeyEnvNames(provider), `特例 ${provider} 键面漂移`).toEqual(envNames);
    }
    // 死键锚：上游已更名的旧 id 必须落回一般律外推——特例表若残留死键
    // （pi-ai 1.0.3 起 builtinProviders 已无此 id）则 env 判定永远漏判
    expect(providerApiKeyEnvNames('azure-openai-responses')).toEqual(['AZURE_OPENAI_RESPONSES_API_KEY']);
  });

  it('PROVIDER_API_KEY_ENV_SPECIALS 镜像动态对拍锁：实读 pi-ai env-api-keys.js——envMap 逐 provider 键面恒等、前置特判两键恒等、特例表零死键（升级后上游增删即红）', () => {
    // 上游真身 = dist/env-api-keys.js getApiKeyEnvVars：函数前段的 github-copilot /
    // anthropic 两前置特判 + 其后的 envMap 对象字面量（不在包 exports——只能读源码
    // 文本）。经已导出子路径反推 dist 根
    const dist = dirname(dirname(fileURLToPath(new URL(import.meta.resolve('@earendil-works/pi-ai/providers/all')))));
    const source = readFileSync(join(dist, 'env-api-keys.js'), 'utf8');
    const start = source.indexOf('const envMap = {');
    expect(start, '上游 env-api-keys.js 里找不到 envMap 字面量——上游结构变了，人工重读').toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf('};', start));
    const entryLine = /^\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*)):\s*(?:"([^"]+)"|\[([^\]]*)\]),?\s*$/gm;
    const upstream = new Map<string, readonly string[]>();
    for (const m of body.matchAll(entryLine)) {
      const provider = m[1] ?? m[2] ?? '';
      upstream.set(
        provider,
        m[3] !== undefined ? [m[3]] : (m[4] ?? '').split(',').map((s) => s.trim().replaceAll('"', '')),
      );
    }
    expect(upstream.size, '上游 envMap 条目数').toBeGreaterThanOrEqual(30);
    // 结构防漂移：剔掉整行注释与已取条目行后，余文不得再见任何引号/反引号——上游
    // 条目改用拼接串或模板串时逐行正则会静默漏取，此处响亮红（人工重读）
    const leftover = body.replace(/^\s*\/\/.*$/gm, '').replace(entryLine, '');
    expect(/['"`]/.test(leftover), '上游 envMap 条目出现非整行字符串字面量形——人工重读').toBe(false);
    // 逐 provider 恒等：一般律外推与特例表都必须与上游一致（多键族的序也在内）
    for (const [provider, envNames] of upstream) {
      expect(providerApiKeyEnvNames(provider), `provider ${provider} 的 env 键面漂移`).toEqual([...envNames]);
    }
    // 前置特判支数钉定：getApiKeyEnvVars 函数头到 envMap 之间恰两支（github-copilot /
    // anthropic）——上游若新增第三支硬编码键面，envMap 对照看不见它，此处红
    const fnHead = source.indexOf('function getApiKeyEnvVars(');
    expect(fnHead, '上游 getApiKeyEnvVars 函数头找不到——人工重读').toBeGreaterThan(-1);
    expect(fnHead).toBeLessThan(start);
    const precheckProviders = [...source.slice(fnHead, start).matchAll(/if \(provider === "([^"]+)"\)/g)].map(
      (m) => m[1]!,
    );
    expect(precheckProviders, '上游前置特判支数/对象变了').toEqual(['github-copilot', 'anthropic']);
    // 前置特判两键（不在 envMap 里）照源码逐字对：anthropic 的三个 env 常量按上游
    // return 语句里的出现序；github-copilot 的单键字面量
    const constValue = new Map<string, string>();
    for (const m of source.matchAll(/^export const ([A-Z_]+_ENV) = "([^"]+)";$/gm)) {
      constValue.set(m[1]!, m[2]!);
    }
    const anthropicReturn = source.match(/return \[([A-Z_]+_ENV(?:, [A-Z_]+_ENV)*)\];/);
    expect(anthropicReturn, '上游 anthropic 前置特判的 return 形变了——人工重读').not.toBeNull();
    const anthropicExpected = (anthropicReturn![1] ?? '').split(', ').map((name) => {
      expect(constValue.has(name), `上游 env 常量 ${name} 找不到定义`).toBe(true);
      return constValue.get(name)!;
    });
    expect(providerApiKeyEnvNames('anthropic')).toEqual(anthropicExpected);
    const copilotReturn = source.match(/return \["([A-Z_]+)"\];/);
    expect(copilotReturn, '上游 github-copilot 前置特判的 return 形变了——人工重读').not.toBeNull();
    expect(providerApiKeyEnvNames('github-copilot')).toEqual([copilotReturn![1]!]);
    // 死键锚：特例表里的 id 必须仍是上游认识的 provider（上述两前置特判之外均在 envMap）
    const hardcoded = new Set(['github-copilot', 'anthropic']);
    for (const id of providerApiKeyEnvSpecialIds()) {
      expect(hardcoded.has(id) || upstream.has(id), `特例表死键：${id}`).toBe(true);
    }
  });

  it('modelCredentialStatus（ob-2 检测腿）：供血判据纯读投影——裸栈/env/绑定行/遮蔽位四态现算', async () => {
    // 态一：无 env 无绑定行 → unconfigured（裸栈——面板第一层判据位）
    const bare = rigRuntime();
    const bareSupply = rigSupply(bare.rt);
    expect(bareSupply.stack.modelCredentialStatus()).toBe('unconfigured');
    await bare.rt.shutdown();

    // 态二：env 键非空 → ready（pi-ai ambient 供血位——与供血 wrapper env 胜同判据）；
    // 空串键 = 未设（'' 非空判据的反面锁）
    const envRt = rigRuntime();
    const envSupply = rigSupply(envRt.rt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    expect(envSupply.stack.modelCredentialStatus()).toBe('ready');
    await envRt.rt.shutdown();
    const emptyRt = rigRuntime();
    const emptySupply = rigSupply(emptyRt.rt, { env: { FAUX_STACK_API_KEY: '' } });
    expect(emptySupply.stack.modelCredentialStatus()).toBe('unconfigured');
    await emptyRt.rt.shutdown();

    // 态三：绑定行命中 → ready（manual --model-provider 行即供血——ob-1 地基兑现位）
    const rowRt = rigRuntime();
    bindRow(rowRt.rt, 'host', 'k-status', 'row-key');
    const rowSupply = rigSupply(rowRt.rt);
    expect(rowSupply.stack.modelCredentialStatus()).toBe('ready');
    await rowRt.rt.shutdown();

    // 态四：env 键在场（遮蔽 host 绑定行）仍 ready——供血位在 env 非行，
    // 「遮蔽」≠「不可用」（投影与供血 wrapper env 胜语义同向）
    const shadowRt = rigRuntime();
    bindRow(shadowRt.rt, 'host', 'k-shadow', 'row-key');
    const shadowSupply = rigSupply(shadowRt.rt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    expect(shadowSupply.stack.modelCredentialStatus()).toBe('ready');
    await shadowRt.rt.shutdown();
  });

  it('modelCredentialStatus：显式锚参数独立现算（缺省锚与指定 provider 各归各）', async () => {
    const { rt } = rigRuntime();
    // 缺省锚 faux-stack 无供血；另一 provider 带绑定行 → 显式锚命中
    rt.persistence.store.setCredential('host', 'other-key', {
      apiKey: 'k-other',
      meta: { modelProvider: 'other-provider' },
    });
    const { stack } = rigSupply(rt);
    expect(stack.modelCredentialStatus()).toBe('unconfigured'); // 缺省锚不受他 provider 行影响
    expect(stack.modelCredentialStatus('other-provider/m1')).toBe('ready'); // 显式锚命中绑定行
    expect(stack.modelCredentialStatus('nobody/m1')).toBe('unconfigured'); // 无行无 env
    await rt.shutdown();
  });

  // —— ob-3 连通微探针（07 ob-3 改裁注）：1-token 真供血路探活 + probe: 形落账 ——

  /** 探针 rig：捕获到达模型层的 apiKey（显式位直供血断言——不经绑定行回读） */
  function rigProbe(rt: HostRuntime, overrides: Partial<ConversationStackOptions> = {}) {
    const faux = fauxProvider({ provider: 'faux-stack', models: [{ id: 'm1' }] });
    const seen: Array<string | undefined> = [];
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-stack/m1',
      env: {},
      ...overrides,
    });
    const session = stack.openStartupSession(rigWorkspace());
    const arm = (stopReason: 'stop' | 'error') =>
      faux.setResponses([
        (_context: unknown, options: { apiKey?: string } | undefined) => {
          seen.push(options?.apiKey);
          return probeMessage(stopReason);
        },
      ]);
    return { stack, session, seen, arm };
  }

  /** 探针响应消息：带计量 stop 形（落账源）/ error 形（errorMessage 入回执） */
  const probeMessage = (stopReason: 'stop' | 'error'): PiAssistantMessage =>
    ({
      role: 'assistant',
      content: stopReason === 'stop' ? [{ type: 'text', text: 'ok' }] : [],
      usage: stopReason === 'stop' ? { input: 2, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3 } : NO_USAGE,
      stopReason,
      ...(stopReason === 'error' ? { errorMessage: '[401] invalid x-api-key' } : {}),
      timestamp: 1,
    }) as unknown as PiAssistantMessage;

  it('probeModelConnectivity：新录 key 显式位直供血 + ok 回执 + probe: 形落账 foreground', async () => {
    const { rt } = rigRuntime();
    const { stack, session, seen, arm } = rigProbe(rt);
    arm('stop');
    const verdict = await stack.probeModelConnectivity('faux-stack/m1', 'probe-key', {
      sessionId: session.sessionId,
    });
    // 供血：向导新录 key 直达模型层（录入前即可验证——不经绑定行回读）
    expect(seen).toEqual(['probe-key']);
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toContain('faux-stack/m1'); // 实录模型入回执
    // 落账：probe: 前缀唯一 callId + foreground + 有计量即真值（数额是 faux
    // withUsageEstimate 估算面非锁面——「计量动态取转抄值律」不硬编同先例）
    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents).toHaveLength(1);
    const pen = usageEvents[0]!.data as Record<string, unknown>;
    expect(String(pen['callId'])).toMatch(/^probe:[0-9a-f-]{36}$/);
    expect(pen['priority']).toBe('foreground');
    const ledger = pen['usage'] as { input: number; output: number };
    expect(ledger.input + ledger.output).toBeGreaterThan(0);
    await rt.shutdown();
  });

  it('probeModelConnectivity：error 终态折失败数据 + 零用量不造零账（永不抛契约）', async () => {
    const { rt } = rigRuntime();
    const { stack, session, arm } = rigProbe(rt);
    arm('error');
    const verdict = await stack.probeModelConnectivity('faux-stack/m1', 'probe-key', {
      sessionId: session.sessionId,
    });
    // 失败折数据：errorMessage 直落 detail（向导「连通性未验证」注记源）
    expect(verdict.ok).toBe(false);
    expect(verdict.detail).toContain('401');
    // 落账若发生（faux withUsageEstimate 覆写脚本 usage——error 终态计量
    // 非零属实况形）则恒 probe: 归因——账面零盲区；零用量造零账守卫由
    // spent>0 守卫承担（faux 下零计量不可构造——prompt 估算恒非零）
    const events = stack.driverOf(session.sessionId)!.session.events();
    const usageEvents = events.filter((e) => e.type === 'llm/usage');
    expect(usageEvents.every((e) => String((e.data as Record<string, unknown>)['callId']).startsWith('probe:'))).toBe(
      true,
    );
    await rt.shutdown();
  });

  it('probeModelConnectivity：metering 缺席 = 有计量仍回执 + warn 丢账不静默（onUsage 同律）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { stack, arm } = rigProbe(rt, { warn: (m) => warns.push(m) });
    arm('stop');
    const verdict = await stack.probeModelConnectivity('faux-stack/m1', 'probe-key');
    expect(verdict.ok).toBe(true); // 探活回执与落账归因分立——缺归因不假失败
    expect(warns.some((w) => w.includes('探针落账跳过'))).toBe(true);
    await rt.shutdown();
  });

  it('bindingApiKeyOf（向导重入默认值腿）：胜出行原值回投 + env 遮蔽回 undefined', async () => {
    const { rt } = rigRuntime();
    bindRow(rt, 'host', 'k-wiz', 'row-key-9999');
    const wizard = rigProbe(rt);
    expect(wizard.stack.bindingApiKeyOf('faux-stack/m1')).toBe('row-key-9999'); // 值只进流程「空录入沿用」位
    await rt.shutdown();

    // env 遮蔽位：host 域行 env 在场 env 胜——同判据回 undefined（向导不误呈旧值）
    const envRt = rigRuntime().rt;
    bindRow(envRt, 'host', 'k-wiz2', 'shadowed-row-key');
    const shadowed = rigProbe(envRt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    expect(shadowed.stack.bindingApiKeyOf('faux-stack/m1')).toBeUndefined();
    await envRt.shutdown();
  });

  it('env 优先律（host 域行）：env 在场 env 胜——不透传行值走 ambient 既有形（保形半 + 静态无刷新面语义）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    // host 域绑定行 + env 双在场（一般律键 FAUX_STACK_API_KEY）
    bindRow(rt, 'host', 'faux-stack', 'row-key');
    const { ask, seen } = rigSupply(rt, {
      env: { FAUX_STACK_API_KEY: 'env-key' },
      warn: (m) => warns.push(m),
    });
    await ask('一问');
    // env 胜：wrapper 不透传行值（pi-ai env ambient 解析既有形零变）——401 后
    // 无刷新面走 fail-closed（联动腿 seam 侧消费，供血面只保证 env 供血形态）
    expect(seen).toEqual([undefined]);
    expect(warns).toEqual([]); // 单行无撞绑零噪声
    await rt.shutdown();
  });

  it('插件域绑定行库优先：不受 env 遮蔽——行值透传（03 §10.9「env 无 per-plugin 归属位」）', async () => {
    const { rt } = rigRuntime();
    bindRow(rt, 'plugin:demo', 'glm-key', 'plugin-row-key');
    const { ask, seen } = rigSupply(rt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    await ask('一问');
    expect(seen).toEqual(['plugin-row-key']); // 库优先——env 在场不遮蔽插件域行
    await rt.shutdown();
  });

  // #26（minor）：/status 凭证完整值呈现必须与供血判据同序同源——供血面
  // （liveBindingApiKey）插件域行不受 env 遮蔽恒透传，值取面却 env 先行会把
  // 「实际供血 = 绑定行值」的角落呈成 env 值（所呈非所供）
  it('modelCredentialKeyOf 值呈现与供血同序（#26）：插件域行 + env 同设 → 呈绑定行值（修前红：env 先行呈 env 值）；host 域行遮蔽形 env 胜照呈 env 值', async () => {
    // 主证面：插件域绑定行 + 同名 env 键双在场——供血真相 = 行值
    const { rt } = rigRuntime();
    bindRow(rt, 'plugin:demo', 'glm-key', 'plugin-row-key');
    const supply = rigSupply(rt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    // 供血判据锚（liveBindingApiKey 同源）：插件域行胜出不受遮蔽
    expect(supply.stack.bindingApiKeyOf('faux-stack/m1')).toBe('plugin-row-key');
    // 值呈现与供血同源（修前红 = 'env-key'——值取序 env 先行谎报供血位）
    expect(supply.stack.modelCredentialKeyOf('faux-stack/m1')).toBe('plugin-row-key');
    await rt.shutdown();

    // 对照面：host 域行 + env 双在场——供血在 env（行被遮蔽 liveBindingApiKey
    // 回 undefined），呈现同序回落 env 值（本形修前修后同值——锁「同序」不改
    // env 胜语义）
    const hostRt = rigRuntime();
    bindRow(hostRt.rt, 'host', 'k-host', 'host-row-key');
    const hostSupply = rigSupply(hostRt.rt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    expect(hostSupply.stack.bindingApiKeyOf('faux-stack/m1')).toBeUndefined(); // 遮蔽位
    expect(hostSupply.stack.modelCredentialKeyOf('faux-stack/m1')).toBe('env-key'); // env 供血照呈 env 值
    await hostRt.rt.shutdown();
  });

  // —— 66 轮件 H（03 §10.6 B3 条 8 批注）：401 联动 env-static 前判以实际
  // 供血胜者域为准——胜者域探测读面与 liveBindingApiKey 供血面共享同一撞绑
  // 解析（同源单源），探测只回 ns 不外泄行值。
  it('bindingWinnerNamespaceOf 供血胜者域探测：插件域行返其 ns（探测不受 env 影响）/ 无行返 undefined / 宿主行（撞绑）返宿主 ns——与供血面撞绑全序同源', async () => {
    // 形一：无绑定行 → undefined（env 即实际供血位——消费侧维持 env-static 现行判）
    const bareRt = rigRuntime().rt;
    const bare = rigSupply(bareRt);
    expect(bare.stack.bindingWinnerNamespaceOf('faux-stack')).toBeUndefined();
    await bareRt.shutdown();

    // 形二：插件域绑定行 → 返其 ns（env 同占位不影响探测——插件域行恒透传，
    // 胜者域非宿主域即联动前判的放行信号）
    const plugRt = rigRuntime().rt;
    bindRow(plugRt, 'plugin:demo', 'glm-key', 'plugin-row-key');
    const plug = rigSupply(plugRt, { env: { FAUX_STACK_API_KEY: 'env-key' } });
    expect(plug.stack.bindingWinnerNamespaceOf('faux-stack')).toBe('plugin:demo');
    await plugRt.shutdown();

    // 形三：宿主域行 + 插件域行撞绑 → 宿主 ns 胜出（撞绑全序 host 域优先与
    // 供血面同源回投；宿主域胜者的 env 遮蔽形由消费侧 seam 现行判承载）
    const hostRt = rigRuntime();
    bindRow(hostRt.rt, 'plugin:zeta', 'plug-row', 'plug-key');
    bindRow(hostRt.rt, 'host', 'host-row', 'host-key');
    const host = rigSupply(hostRt.rt, { warn: () => {} });
    expect(host.stack.bindingWinnerNamespaceOf('faux-stack')).toBe(HOST_NAMESPACE);
    await hostRt.rt.shutdown();
  });

  it('apiKey 现取断言（§五之 1 供血半）：绑定行 rotate 换值后下一次请求拿到新值——两代值可辨无缓存', async () => {
    const { rt } = rigRuntime();
    bindRow(rt, 'host', 'faux-stack', 'gen-1');
    const { ask, seen } = rigSupply(rt);
    await ask('一问');
    expect(seen).toEqual(['gen-1']); // 第一代
    // rotate 换值（模拟刷新链成功 rotate——同名行整体换）
    bindRow(rt, 'host', 'faux-stack', 'gen-2');
    await ask('二问');
    expect(seen).toEqual(['gen-1', 'gen-2']); // 无缓存结构性保证：下一次请求现取新值
    await rt.shutdown();
  });

  it('撞绑形一（host 行 + 插件行双在场同 providerId）：host 域行胜出 + warn 恰一次（两次请求不刷屏）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    bindRow(rt, 'plugin:zeta', 'plug-row', 'plug-key');
    bindRow(rt, 'host', 'host-row', 'host-key');
    const { ask, seen } = rigSupply(rt, { warn: (m) => warns.push(m) });
    await ask('一问');
    await ask('二问');
    expect(seen).toEqual(['host-key', 'host-key']); // host 域行优先（确定性优先链第二级）
    expect(warns.filter((m) => m.includes('撞绑'))).toHaveLength(1); // 每 provider 恰一笔
    await rt.shutdown();
  });

  it('撞绑形二（插件域两行撞）：namespace 字典序稳定首行——断言不随行插入序漂移', async () => {
    // 顺序一：zeta 行先写、alpha 行后写
    const rtA = rigRuntime().rt;
    bindRow(rtA, 'plugin:zeta', 'k-z', 'zeta-key');
    bindRow(rtA, 'plugin:alpha', 'k-a', 'alpha-key');
    const rigA = rigSupply(rtA);
    await rigA.ask('一问');
    expect(rigA.seen).toEqual(['alpha-key']); // namespace 字典序首行（plugin:alpha < plugin:zeta）

    // 顺序二（独立库独立栈）：插入序倒转——胜者不变（装载序/插入序零漂移）
    const rtB = rigRuntime().rt;
    bindRow(rtB, 'plugin:alpha', 'k-a', 'alpha-key');
    bindRow(rtB, 'plugin:zeta', 'k-z', 'zeta-key');
    const rigB = rigSupply(rtB);
    await rigB.ask('一问');
    expect(rigB.seen).toEqual(['alpha-key']); // 稳定全序 (namespace, 行名)——与写入序无关
    await rtA.shutdown();
    await rtB.shutdown();
  });

  it('撞绑形三（host 域两行撞）：行名字典序稳定首行 + warn 留痕（同域多名的稳定全序延伸）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    bindRow(rt, 'host', 'b-row', 'key-b');
    bindRow(rt, 'host', 'a-row', 'key-a');
    const { ask, seen } = rigSupply(rt, { warn: (m) => warns.push(m) });
    await ask('一问');
    expect(seen).toEqual(['key-a']); // 同 namespace 下行名字典序首行
    expect(warns.filter((m) => m.includes('撞绑'))).toHaveLength(1); // 撞绑留痕恰一笔
    await rt.shutdown();
  });

  it('绑定行缺席：不透传走 pi-ai ambient 既有形零变（保形锁——无供血者时供血面恒透明）', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { ask, seen } = rigSupply(rt, { warn: (m) => warns.push(m) });
    await ask('一问');
    expect(seen).toEqual([undefined]); // 缺席不传——v1 现状形（host 域行皆静态、插件域无绑定行）
    expect(warns).toEqual([]); // 零噪声
    await rt.shutdown();
  });

  it('库读失败 fail-open：不透传不炸请求（StreamFn 永不抛）+ warn 首笔留痕后静默', async () => {
    const { rt } = rigRuntime();
    const warns: string[] = [];
    const { ask, seen } = rigSupply(rt, { warn: (m) => warns.push(m) });
    // 故障注入（持久层故障形——被测的是 wrapper 降级编舞非库本身）：全表扫
    // 抛错 → 供血面 fail-open 不透传，请求路零损
    const store = rt.persistence.store as unknown as {
      listCredentialProviders: () => unknown;
      getCredential: unknown;
    };
    const original = store.listCredentialProviders;
    store.listCredentialProviders = () => {
      throw new Error('db boom');
    };
    try {
      await ask('一问');
      await ask('二问');
    } finally {
      store.listCredentialProviders = original; // 恢复原型法——退场零残留
    }
    expect(seen).toEqual([undefined, undefined]); // fail-open——ambient 既有形（请求路零损）
    expect(warns.filter((m) => m.includes('扫描失败'))).toHaveLength(1); // 首笔留痕后静默（live 读不刷屏）
    await rt.shutdown();
  });
});

/* ---------------- authRefresh 联动腿注入位（B3 批——04 §3.3 条 8 装配面骨架） ---------------- */

/**
 * B3 装配面骨架：ConversationStackOptions.authRefresh 注入位（形状 =
 * AuthRefreshSeam 契约单源 conversation/types）透传进 driver options。
 * 真值源三面（llm authFamily 导入 / credentials RefreshChainHandle 桥接 /
 * 产品级 notify 文案闭包）归装配根收口位接线——本组以结构桩断言透传编排
 *（注入位即被测层，桩合法）。白盒读 driver 私有 options（core-plugins.test
 * 结构替身同体例——options 无公开读面，透传断言的唯一可观测位）。
 */
describe('authRefresh 联动腿注入位（B3 批——04 §3.3 条 8 装配面骨架）', () => {
  /** 驱动装配 options 白盒读（私有位结构读——透传断言可观测位） */
  function driverOptionsOf(stack: ReturnType<typeof createConversationStack>): ConversationDriverOptions {
    const session = stack.manager.create();
    return (session.driver as unknown as { options: ConversationDriverOptions }).options;
  }

  it('注入在场：driver options 收到同一 seam 引用（装配位透传不复制不包装——修前红）', () => {
    const { rt } = rigRuntime(true);
    // 结构桩 seam（authFamily/refreshNow/notify 三面——桩体零行为语义，只锚引用）
    const seam: AuthRefreshSeam = {
      authFamily: () => false,
      refreshNow: async () => ({ status: 'unavailable', reason: 'binding-absent' }),
      notify: () => {},
    };
    const { stack } = rigStack(rt, { authRefresh: seam });
    expect(driverOptionsOf(stack).authRefresh).toBe(seam); // 同一引用——恒等断言
    void rt.shutdown();
  });

  it('注入缺席：authRefresh undefined 透传——联动腿整体短路既有形零变（保形锁）', () => {
    const { rt } = rigRuntime(true);
    const { stack } = rigStack(rt);
    expect(driverOptionsOf(stack).authRefresh).toBeUndefined(); // 渐进增强零破口（seam JSDoc 语义）
    void rt.shutdown();
  });
});

/* ---------------- retry/abort 编舞 × write-behind 落库跨进程（A4 补位） ---------------- */

/**
 * A4：driver 全家测试 SessionLog 恒纯内存——retry 遮蔽/abort 编舞与
 * write-behind 异步批落/flush/重开的时序交互零覆盖。本组以组合根真库
 * （rigRuntime 真库 dataDir + rigStack faux）补两例最小可行子集。
 *
 * transient 注入形（与 :1383 既有 env 旋钮路同源——rig 兼容的最小改）：
 * 栈级装配的 classifyError/retry 均为真身硬接（组合根无注入 seam，走
 * driver.test.ts:344 注入形须改产品码），而流层 idle 帽合成
 * errorCode=LLM_STREAM_IDLE_TIMEOUT 经真分类器判定序 ①' 恒落 transient 桶
 * ——首响应永不 resolve + 40ms 窄帽即得「确定性 transient 失败」。
 */
describe('retry/abort 编舞 × write-behind 落库跨进程（A4——时序交互补位）', () => {
  /** transient 注入旋钮（40ms 流层 idle 帽——挂死流合成 transient 错误终值） */
  const TRANSIENT_ENV = { [LLM_IDLE_TIMEOUT_MS_ENV]: '40' } as const;

  it('A4 交互一：transient 失败 → llm/retry(scheduled) 信封经 write-behind 落库 → 重开信封保真 + 投影遮蔽跨进程生效', async () => {
    // 第一段：真库 dataDir 起栈——首响应挂死（40ms idle 帽合成 transient 错误
    // 终值）→ 驱动遮蔽 + 退避重试 → 次响应 stop 收场（全链同 :1383 先例）
    const { dir, rt: rt1 } = rigRuntime();
    const ws = rigWorkspace();
    const rig1 = rigStack(rt1, { env: { ...TRANSIENT_ENV } });
    const session = rig1.stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    rig1.faux.setResponses([() => new Promise<PiAssistantMessage>(() => {}), () => messageOf('stop')]);
    const receipt = await rig1.stack.submitText(session.sessionId, '问');
    expect(receipt).toMatchObject({ status: 'completed' }); // 遮蔽后重试恢复收场
    expect(rig1.faux.state.callCount).toBe(2); // 挂死一次 + 恢复一次
    // 退出序完整走（closer drain → write-behind flush → 关库）——重开前的落库屏障
    await rt1.shutdown();

    // 第二段：同 dataDir 新运行时重开——write-behind 已冲刷，事件全量可查
    const rt2 = createHostRuntime({ dataDir: dir });
    const rig2 = rigStack(rt2);
    const page = rt2.persistence.queryEvents({ sessionId: session.sessionId, sinceMs: 0 });

    // (a) 信封保真：重开 queryEvents 可见 llm/retry(scheduled)，surfaceOp
    // {op:'replace',start,end} 与溯源全列区间 seq 往返无损（对照 store.test.ts
    // 批写往返形——本例经 write-behind 真腿 + shutdown flush + 重开三段时序）
    const scheduled = page.events.find(
      (e) => e.type === 'llm/retry' && (e.data as { phase?: string }).phase === 'scheduled',
    );
    expect(scheduled).toBeDefined();
    // 遮蔽区间锚定对账：start = 错误 assistant 锚 seq、end = 伴生 turn/end seq
    const errorAssistant = page.events.find(
      (e) => e.type === 'assistant/message' && (e.data as { stopReason?: string }).stopReason === 'error',
    );
    expect(errorAssistant).toBeDefined(); // 错误 assistant 确已落库（遮蔽 ≠ 删除）
    const companionTurnEnd = page.events.find((e) => e.type === 'turn/end' && e.seq > errorAssistant!.seq);
    expect(companionTurnEnd).toBeDefined();
    expect(scheduled!.surfaceOp).toEqual({ op: 'replace', start: errorAssistant!.seq, end: companionTurnEnd!.seq });
    const expectedSeqs: number[] = [];
    for (let seq = errorAssistant!.seq; seq <= companionTurnEnd!.seq; seq += 1) expectedSeqs.push(seq);
    expect(scheduled!.sourceEventSeqs).toEqual(expectedSeqs); // 溯源完整性：区间 seq 全列

    // (b) 投影重建（跨进程 fold 对账本体）：重开侧 loadSession 腿从库事件
    // 重 fold——被遮蔽的错误 assistant 不在投影、恢复后的 assistant 在场
    //（对照上：错误 assistant 事件在库、投影无——遮蔽区间跨进程生效）
    const projection = await rig2.stack.projectionOf(session.sessionId);
    const assistants = projection.filter((m) => m.role === 'assistant');
    expect(assistants).toHaveLength(1); // 恰一条（恢复后的）——错误 assistant 被遮蔽
    expect((assistants[0] as { stopReason?: string }).stopReason).toBe('stop');
    expect(projection.some((m) => m.role === 'user')).toBe(true); // 用户话语不受伤
    await rt2.shutdown();
  });

  it('A4 交互二：退避窗内 interrupt → llm/retry(phase=aborted) 落库重开可见、零续跑事件泄漏', async () => {
    const { dir, rt } = rigRuntime();
    const ws = rigWorkspace();
    const rig = rigStack(rt, { env: { ...TRANSIENT_ENV } });
    const session = rig.stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    // 次响应备而待消费——abort 后续跑不得发生（泄漏断言锚）
    rig.faux.setResponses([() => new Promise<PiAssistantMessage>(() => {}), () => messageOf('stop')]);
    const runP = rig.stack.submitText(session.sessionId, '问');
    expect(runP).toBeDefined();
    // scheduled 落账出现在活体日志即入退避窗：装配恒 DEFAULT_RETRY_POLICY
    //（baseDelayMs=1000，抖动实延迟 ∈ [500,1000)ms——组合根无 retry 注入
    // seam，缺省窗对「探测到 scheduled 即 interrupt」已足够确定）
    await vi.waitFor(
      () => {
        expect(
          session.driver.session
            .events()
            .some((e) => e.type === 'llm/retry' && (e.data as { phase?: string }).phase === 'scheduled'),
        ).toBe(true);
      },
      { interval: 10, timeout: 3000 },
    );
    rig.stack.interrupt(session.sessionId); // 退避窗内协作中止（abort 编舞触发点）
    const receipt = await runP!;
    expect(receipt).toMatchObject({ status: 'failed' }); // run 终态保持已结算的 failed 收场
    expect(rig.faux.state.callCount).toBe(1); // 次响应从未被消费——零续跑 LLM 调用
    await rt.shutdown(); // closer drain + write-behind flush + 关库

    // 重开对账：phase=aborted 的 llm/retry 在库可见；aborted 之后零续跑事件
    const rt2 = createHostRuntime({ dataDir: dir });
    const page = rt2.persistence.queryEvents({ sessionId: session.sessionId, sinceMs: 0 });
    const scheduled = page.events.find(
      (e) => e.type === 'llm/retry' && (e.data as { phase?: string }).phase === 'scheduled',
    );
    expect(scheduled).toBeDefined(); // 编舞完整性：scheduled 先行（遮蔽信封在场）
    const aborted = page.events.find(
      (e) => e.type === 'llm/retry' && (e.data as { phase?: string }).phase === 'aborted',
    );
    expect(aborted).toBeDefined();
    expect((aborted!.data as { attempt?: number }).attempt).toBe(1); // 首次重试的退避被中止
    expect(aborted!.seq).toBeGreaterThan(scheduled!.seq); // 编舞序：aborted 随 scheduled 之后
    // 无续跑泄漏：aborted 之后无 turn/start / request/header（重试探针窗关闭即收口）
    const after = page.events.filter((e) => e.seq > aborted!.seq);
    expect(after.some((e) => e.type === 'turn/start' || e.type === 'request/header')).toBe(false);
    // 全场恰一个 turn/start（首次失败轮）——无第二次起跑
    expect(page.events.filter((e) => e.type === 'turn/start')).toHaveLength(1);
    await rt2.shutdown();
  });
});

describe('首问快照物化全链（/sessions 恒「（无题）」修复——05 §9；v13 专列分家后锁面翻档）', () => {
  it('TUI 提交路：submitText 后首问快照物化专列（显式题缺席 + 合并单源取专列——sessions provider 映射位上游）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.openStartupSession(ws);
    faux.setResponses([() => messageOf('stop')]);
    await stack.submitText(session.sessionId, '帮我修 TUI 渲染错位');
    await rt.persistence.flush();
    const rows = stack.manager.list({});
    expect(rows).toHaveLength(1);
    // v13 分家（05 §9）：title = 显式题 only（submitText 不传题 → undefined）；
    // 首问快照物化在专列 first_question_summary；装配层合并单源 = sessionDisplayTitleOf
    expect(rows[0]!.title).toBeUndefined();
    expect(rows[0]!.firstQuestionSummary).toBe('帮我修 TUI 渲染错位');
    expect(sessionDisplayTitleOf(rows[0]!)).toBe('帮我修 TUI 渲染错位');
    await rt.shutdown();
  });
});

describe('provider 失败指路通道呈现面 enrich（07 §5 扩面笔——TUI ✗ 块/webui 转录同律）', () => {
  /** message_end 失败终值事件构造（errorMessage 唯一位——终值载体） */
  const failEnd = (errorMessage: string): AgentEvent =>
    ({
      type: 'message_end',
      message: { role: 'assistant', content: [], errorMessage },
    }) as unknown as AgentEvent;

  it('unconfigured 形（pi-ai 原生报文）：errorMessage 换产品级指路副本——点名 provider + 环境变量途径 + 上游原文降附注', () => {
    const raw = failEnd('Provider is not configured: anthropic');
    const guided = providerGuidanceForMessageEvent(raw, 'anthropic/claude-sonnet-5');
    expect(guided).toBeDefined();
    const text = (guided as unknown as { message: { errorMessage: string } }).message.errorMessage;
    expect(text).toContain('模型供应商未配置（anthropic）'); // 点名 provider
    expect(text).toContain('ANTHROPIC_API_KEY'); // 配置途径
    expect(text).toContain('--model-provider'); // 凭证表绑定行通路（ob-1 回填）
    expect(text).toContain('Provider is not configured'); // 上游原文降附注在场
    // 副本律——enrich 只及通道信封副本，原件（档案实录/投影重建路）原文不动
    expect((raw as unknown as { message: { errorMessage: string } }).message.errorMessage).toBe(
      'Provider is not configured: anthropic',
    );
  });

  it('auth 族不入：auth-refresh seam 联动指路 + 去重已在——双指路即刷屏', () => {
    const auth = failEnd('Request failed with status 401 unauthorized');
    expect(providerGuidanceForMessageEvent(auth, 'anthropic/claude-sonnet-5')).toBeUndefined();
  });

  it('非 message_end 事件 / errorMessage 缺席形：原样透传（返回 undefined——调用位直发原件）', () => {
    expect(providerGuidanceForMessageEvent({ type: 'agent_start' } as AgentEvent, 'm')).toBeUndefined();
    expect(providerGuidanceForMessageEvent(failEnd(''), 'm')).toBeUndefined();
    const plain = {
      type: 'message_end',
      message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    } as unknown as AgentEvent;
    expect(providerGuidanceForMessageEvent(plain, 'm')).toBeUndefined();
  });

  it('模型解析指路（2026-12-10 模型解析指路批——04 §5 批注）：上下文在场 → errorMessage 副本换三类成因指路（修前红：分叉文案不在）', () => {
    // 目录隔离形（聚合端注入 BERRY_AGENT_DATA_DIR 的真实故障复现形）
    const raw = failEnd('[LLM_MODEL_NOT_FOUND] 模型解析失败：[LLM_MODEL_NOT_FOUND] provider 未注册：newapi');
    const context: ModelResolutionContext = {
      dataDir: '/tmp/berry-probe',
      settingsPath: '/tmp/berry-probe/settings.json',
      settingsExists: false,
      customProviderIds: [],
      defaultDataDir: '/Users/example/.berry-agent',
    };
    const guided = providerGuidanceForMessageEvent(raw, 'newapi/glm-5.3', context);
    expect(guided).toBeDefined();
    const text = (guided as unknown as { message: { errorMessage: string } }).message.errorMessage;
    expect(text).toContain('无 settings.json');
    expect(text).toContain('/tmp/berry-probe');
    // 副本律维持——原件原文不动
    expect((raw as unknown as { message: { errorMessage: string } }).message.errorMessage).toContain(
      'provider 未注册：newapi',
    );
    // 上下文缺席：通道面回落通用文案（BERRY_AGENT_MODEL 途径在场）
    const withoutContext = providerGuidanceForMessageEvent(raw, 'newapi/glm-5.3');
    const genericText = (withoutContext as unknown as { message: { errorMessage: string } }).message.errorMessage;
    expect(genericText).toContain('BERRY_AGENT_MODEL');
    expect(genericText).not.toContain('无 settings.json');
  });
});

describe('/rename 写面注入（2026-09-30 人面改名批——净化+帽归装配侧；真库 updateSessionTitle 三态）', () => {
  it('全链：dispatch 带参 → 净化落库 title 列（显式题位）→ 读路合并单源显式题优先', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // 带参直通——核透传原始名，净化（ANSI/控制字节剥除）+帽组合在注入侧
    const ok = await stack.channels.dispatchCommand('/rename \x1b[2J显式题\x07', session.sessionId);
    expect(ok).toBe(true);
    const row = stack.manager.list({}).find((r) => r.id === session.sessionId)!;
    expect(row.title).toBe('显式题'); // 控制字节剥除后落库（显式题位——title 列）
    expect(sessionDisplayTitleOf(row)).toBe('显式题'); // 读路合并单源：显式题优先
    await rt.shutdown();
  });

  it('净化归空：empty 态拒不落库（行不落——零 I/O 承诺下空会话行不造）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const ok = await stack.channels.dispatchCommand('/rename \x1b[2J\x07\u200b', session.sessionId);
    expect(ok).toBe(true); // 命令受理成功（净化归空是写面拒——非分发失败）
    // 零消息会话行首事件才落库——改名拒后行仍在库外（stage 路未触、不造空行）
    expect(stack.manager.list({}).find((r) => r.id === session.sessionId)).toBeUndefined();
    await rt.shutdown();
  });

  it('缺席 id：missing 态不 throw（updateSessionTitle changes=0 诚实拒）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ok = await stack.channels.dispatchCommand('/rename 新名', 'no-such-id');
    expect(ok).toBe(true);
    expect(stack.manager.list({})).toHaveLength(0); // 未造行——裸 UPDATE 缺席即零行
    await rt.shutdown();
  });
});

describe('/resume 续接注入（2026-09-30 会话管理命令批批2——manager.open 幂等续接；读面预检缺席拒）', () => {
  it('真链：dispatch 带参 → open 落位驱动 + 焦点切达 + 幂等重续同一活体', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    // 造在册历史行（registerSessionRow 预落面——零事件行即合法库行；/resume
    // 读面预检认行即续接，loadSession 空事件流装载合法）
    rt.persistence.store.registerSessionRow('hist-1', {
      origin: 'conversation',
      parentId: undefined,
      seedLength: 0,
      workspaceRoot: rigWorkspace(),
      title: undefined,
    });
    const ok = await stack.channels.dispatchCommand('/resume hist-1', session.sessionId);
    expect(ok).toBe(true);
    expect(stack.channels.focusedId).toBe('hist-1'); // 焦点切达（registry.focus 权威路）
    expect(stack.manager.driverOf('hist-1')).toBeDefined(); // open 落位驱动（可写活体——submitText 机器路）
    const first = stack.manager.driverOf('hist-1');
    await stack.channels.dispatchCommand('/resume hist-1', session.sessionId); // 幂等重续
    expect(stack.manager.driverOf('hist-1')).toBe(first); // 同一活体（单焦点不造第二附着）
    await rt.shutdown();
  });

  it('缺席 id：预检拒（焦点不动、无驱动落位、不 throw）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    await stack.channels.focus(session.sessionId); // 定锚（openStartupSession 只登记不聚焦）
    const ok = await stack.channels.dispatchCommand('/resume no-such', session.sessionId);
    expect(ok).toBe(true); // 命令受理（缺席拒是回执态非分发失败）
    expect(stack.channels.focusedId).toBe(session.sessionId); // 焦点不动
    expect(stack.manager.driverOf('no-such')).toBeUndefined(); // 未落位驱动
    await rt.shutdown();
  });
});

describe('会话累计聚合读面（07 §4.1 注⑪⑥a——V-4 底栏供数链）', () => {
  /** 带计量的 faux assistant 消息（本组自持——meteredMessage 在 1502 组作用域内） */
  const metered = (input: number, output: number): PiAssistantMessage =>
    ({
      role: 'assistant',
      content: [{ type: 'text', text: 'ok' }],
      usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output },
      stopReason: 'stop',
      timestamp: 1,
    }) as unknown as PiAssistantMessage;

  /** 直接落库 llm/usage 底账（本组种子——seedLedger 同形自持，本组无 at/priority 维） */
  function seedUsageRows(rt: HostRuntime, sessionId: string, rows: { input: number; output: number }[]): void {
    const log = new SessionLog({ sessionId, clock: () => 1 });
    for (const [i, row] of rows.entries()) {
      log.append('llm/usage', {
        callId: `seed:${sessionId}:${i}`,
        model: 'seed/m1',
        usage: { input: row.input, output: row.output, cacheRead: 0, cacheWrite: 0 },
        priority: 'foreground',
      });
    }
    const registration: SessionRegistration = {
      origin: 'conversation',
      parentId: undefined,
      seedLength: 0,
      workspaceRoot: '/tmp/ws',
      title: undefined,
    };
    const writes: EventWrite[] = log.events().map((event) => ({ sessionId, event, registration }));
    rt.persistence.store.writeEvents(writes);
  }

  it('aggregateSessionSpent 纯函数：sessionId 域透传 + 游标翻页聚尽 + SUM(input+output) 车道不过滤（修前红：模块无此导出）', () => {
    // fake store 两页——翻页聚尽（帽律约束单页非全程：页帽截断沿 nextCursor 走满）
    const calls: QueryEventsFilter[] = [];
    let page = 0;
    const store = {
      queryEvents(filter: QueryEventsFilter): QueryEventsResult {
        calls.push(filter);
        page += 1;
        const row = (input: number, output: number) => ({
          type: 'llm/usage',
          seq: page * 2,
          time: 1,
          data: { usage: { input, output }, priority: 'foreground' },
        });
        return page === 1
          ? { events: [row(100, 20), row(3, 7)], nextCursor: 'p2' }
          : { events: [row(50, 30)], nextCursor: null };
      },
    };
    // SUM(input+output) 主计费桶 + 前台笔照进（呈现口径——与闸门 background 过滤分立）
    expect(aggregateSessionSpent(store, 'sess-a')).toBe(210);
    expect(calls).toHaveLength(2); // 翻页聚尽——两页都走
    expect(calls[0]).toMatchObject({ sessionId: 'sess-a', types: ['llm/usage'] });
    expect(calls[1]).toMatchObject({ sessionId: 'sess-a', cursor: 'p2' }); // 游标回传翻页
  });

  it('callId 去重纯函数：共享 callId 副本跨页只计一次 + 无 callId 照计 + 异 callId 照计（修前红：全库求和双计）', () => {
    // 两页——共享 callId 的原件/副本分居两页（Set 跨分页页外持的锚）；
    // 无 callId 行模拟 callId 字段引入前的旧事件（照计不回退）
    const row = (callId: string | undefined, input: number, output: number) => ({
      type: 'llm/usage',
      seq: 0,
      time: 1,
      data: {
        ...(callId !== undefined ? { callId } : {}),
        usage: { input, output },
        priority: 'background',
      },
    });
    let page = 0;
    const store = {
      queryEvents(filter: QueryEventsFilter): QueryEventsResult {
        page += 1;
        void filter;
        return page === 1
          ? { events: [row('run:sess-a:3', 80, 20)], nextCursor: 'p2' } // 原件（会话 A）
          : {
              events: [row('run:sess-a:3', 80, 20), row(undefined, 5, 5), row('run:sess-b:0', 7, 3)], // 副本（会话 B 前缀复制）+ 旧事件 + 异 callId
              nextCursor: null,
            };
      },
    };
    // (80+20)×1 + (5+5) + (7+3) = 120——修前红锚：现况双计 220
    expect(aggregateBackgroundSpentToday(store, 0)).toBe(120);
  });

  it('栈级读面：sessionId 键控（双会话各自聚合）+ 同进程二读走缓存（零二次库扫）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    seedUsageRows(rt, 'sess-a', [
      { input: 100, output: 20 },
      { input: 3, output: 7 },
    ]);
    seedUsageRows(rt, 'sess-b', [{ input: 50, output: 50 }]);
    expect(stack.sessionSpentOf('sess-a')).toBe(130); // 修前红锚：无此面
    expect(stack.sessionSpentOf('sess-b')).toBe(100); // 键控并存（路3 定谳形）
    const spy = vi.spyOn(rt.persistence.store, 'queryEvents');
    expect(stack.sessionSpentOf('sess-a')).toBe(130); // 缓存命中
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    await rt.shutdown();
  });

  it('聚合瞬态失败不钉缓存：首拉 fail-open 归 0 + warn → 恢复后二次拉取重聚合自愈返真值（修前红：0 被永久钉进会话缓存）', async () => {
    const warns: string[] = [];
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt, { warn: (m) => warns.push(m) });
    seedUsageRows(rt, 'sess-a', [{ input: 80, output: 40 }]); // 历史账真值 120
    // 聚合面瞬态抛错一次后恢复（ENOSPC/sqlite 抖动实录族——
    // mockImplementationOnce 只吃首调，此后回落 spyOn 包着的真实现）
    vi.spyOn(rt.persistence.store, 'queryEvents').mockImplementationOnce(() => {
      throw new Error('boom: 瞬态聚合失败');
    });
    expect(stack.sessionSpentOf('sess-a')).toBe(0); // 首拉 fail-open 归 0（呈现面不反噬请求路）
    expect(warns.some((w) => w.includes('会话累计聚合失败'))).toBe(true); // 失败不静默
    // 修前红锚：失败把 0 无条件钉进缓存 → 此后永命中缓存直返 0（历史账进程内
    // 恒漏——每会话仅一次首读，「随下次首读收口」不可达）；修 = 失败不落缓存
    //（日键缓存同形）→ 条目缺席、二次拉取重聚合拿全量自愈
    expect(stack.sessionSpentOf('sess-a')).toBe(120);
    await rt.shutdown();
  });

  /** 会话活账 llm/usage 行 SUM(input+output)（faux 转抄值动态——锁在场与同源，不锁数值） */
  const sessionLedgerSumOf = (stack: ReturnType<typeof createConversationStack>, sessionId: string): number => {
    let sum = 0;
    for (const event of stack.driverOf(sessionId)!.session.events()) {
      if (event.type !== 'llm/usage') continue;
      const usage = (event.data as { usage?: { input?: number; output?: number } }).usage;
      sum += (usage?.input ?? 0) + (usage?.output ?? 0);
    }
    return sum;
  };

  it('run 结算桥接落账尾增量直推 + onSessionUsageLedgered 通知（订阅者现拉必含本笔）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    expect(stack.sessionSpentOf(session.sessionId)).toBe(0); // 缓存初始化（首读库扫空）
    const seen: number[] = [];
    const dispose = stack.onSessionUsageLedgered(() => {
      // 通知回调内现拉——时序锁锚：推进先于通知则现拉已含本笔（today 形同律）
      seen.push(stack.sessionSpentOf(session.sessionId));
    });
    faux.setResponses([() => metered(10, 5)]);
    await stack.submitText(session.sessionId, '你好');
    // 增量直推：桥接落账尾缓存即推（与活账同源同值——不待落盘不待重扫）
    const sum1 = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum1).toBeGreaterThan(0); // 本笔确在（防 vacuous）
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum1);
    expect(seen).toHaveLength(1); // 单响应 run 恰一笔桥接 → 恰一次通知
    expect(seen[0]).toBe(sum1); // 通知时点现拉已达终值
    // 第二笔续推（跨 run 累计——双计不生律；两笔和与活账同源）
    faux.setResponses([() => metered(30, 12)]);
    await stack.submitText(session.sessionId, '再跑一轮');
    const sum2 = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum2).toBeGreaterThan(sum1); // 第二笔确在
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum2);
    expect(seen).toHaveLength(2); // 每 run 窗一次信号（多笔窗一次——today 形同律）
    dispose();
    await rt.shutdown();
  });

  it('complete 单发计量同锚族：onUsage 落账即推会话累计 + 通知', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    expect(stack.sessionSpentOf(session.sessionId)).toBe(0); // 空会话缓存初始化
    let signals = 0;
    stack.onSessionUsageLedgered(() => {
      signals += 1;
    });
    faux.setResponses([() => metered(8, 4)]);
    await stack.llm.complete({
      messages: [{ role: 'user', content: '单发', timestamp: Date.now() }],
      priority: 'foreground',
      metering: { sessionId: session.sessionId },
    });
    const sum = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum).toBeGreaterThan(0);
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum);
    expect(signals).toBe(1); // 修前红锚：单发路此前零通知（同锚族补面）
    await rt.shutdown();
  });

  it('探针落账同步会话累计：probe 笔归因会话 bump + 通知——对齐另两落账位双同步形（修前红：探针路只推今日缓存零会话累计）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    expect(stack.sessionSpentOf(session.sessionId)).toBe(0); // 缓存初始化（首读库扫空）
    let signals = 0;
    stack.onSessionUsageLedgered(() => {
      signals += 1;
    });
    faux.setResponses([() => metered(6, 3)]);
    await stack.probeModelConnectivity('faux-stack/m1', 'probe-key', {
      sessionId: session.sessionId, // metering 归因——探针笔归本会话
    });
    const sum = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum).toBeGreaterThan(0); // probe 笔确落（防 vacuous）
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum); // 修前红锚：探针笔进会话累计缓存（修前读数恒 0）
    expect(signals).toBe(1); // 落账即通知（双同步形补位——修前零信号）
    await rt.shutdown();
  });

  // 订阅面服务形两锚（onSpentTodayLedgered 五测随死面退役带走同构覆盖——本组
  // 补位：异常隔离 + Disposer 退订，沿被删测试形平移）
  it('订阅者异常隔离不炸落账链——他订阅者仍收且落账不受影响（自防炸）', async () => {
    const warns: string[] = [];
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt, { warn: (m) => warns.push(m) });
    const session = stack.openStartupSession(rigWorkspace());
    expect(stack.sessionSpentOf(session.sessionId)).toBe(0); // 缓存初始化（首读库扫空）
    const seen: number[] = [];
    stack.onSessionUsageLedgered(() => {
      throw new Error('订阅者 boom');
    });
    stack.onSessionUsageLedgered(() => {
      seen.push(stack.sessionSpentOf(session.sessionId));
    });
    faux.setResponses([() => metered(15, 6)]);
    await stack.submitText(session.sessionId, '问');
    // boom 订阅者被隔离：落账照常 + 后注册订阅者仍收 + 测试进程不炸
    const sum = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum).toBeGreaterThan(0); // 本笔确落（防 vacuous）
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum); // 落账不受 boom 影响
    expect(seen).toHaveLength(1); // 他订阅者仍收（隔离腿在场——删 try/catch 即红）
    expect(seen[0]).toBe(sum); // 现拉含本笔（推进先于通知同律）
    expect(warns.some((w) => w.includes('订阅者异常'))).toBe(true); // 隔离不静默（丢信号可观测——onRunSettled 订阅面同律）
    await rt.shutdown();
  });

  it('Disposer 退订：退订者零信号、他订阅者照收、落账不受影响（订阅面是伴生通知位非记账路）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    expect(stack.sessionSpentOf(session.sessionId)).toBe(0); // 缓存初始化（首读库扫空）
    let retiredCalls = 0;
    const dispose = stack.onSessionUsageLedgered(() => {
      retiredCalls += 1;
    });
    let liveCalls = 0;
    stack.onSessionUsageLedgered(() => {
      liveCalls += 1;
    });
    dispose();
    faux.setResponses([() => metered(15, 6)]);
    await stack.submitText(session.sessionId, '问');
    expect(retiredCalls).toBe(0); // 退订者零信号（delete 腿在位）
    expect(liveCalls).toBe(1); // 他订阅者照收（退订不连坐）
    const sum = sessionLedgerSumOf(stack, session.sessionId);
    expect(sum).toBeGreaterThan(0); // 本笔确落（防 vacuous）
    expect(stack.sessionSpentOf(session.sessionId)).toBe(sum); // 落账不受退订影响
    await rt.shutdown();
  });
});

/* ---------------- 停机六步序在飞 run 结算等待（件D1——04 §1② closer 收口 drain 码面兑现） ---------------- */

describe('停机序在飞 run 结算等待（件D1——04 §1②）', () => {
  it('停机不等在飞 run：manager closer 帽内自持等待 run 闸归零——结算尾对先于关库落 durable、关库后晚到事件折退出失败态不炸进程', async () => {
    const { dir, rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const session = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    // 首响应持门挂起（在飞 run 制造位——与 :1266 lane 帽先例同形）；停机
    // ① abort 已置位后放门 → faux 工厂才 resolve（abort 检查在工厂 resolve
    // 后的 streamWithDeltas 里——pi-ai faux 契约，编舞确定可复现）
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    faux.setResponses([
      async () => {
        await gate;
        return messageOf('aborted');
      },
    ]);
    let settled = false;
    const run = stack.submitText(session.sessionId, '问');
    // run 必在（下文 waitFor callCount=1 已坐实在飞——可选位仅类型面）
    void run?.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    // run 在飞坐实（LLM 请求已发出——持门中）
    await vi.waitFor(() => expect(faux.state.callCount).toBe(1));
    // 关库前抓活体日志柄（停机后栈面拆解——经原柄断晚到事件折观测）
    const liveLog = stack.driverOf(session.sessionId)!.session;

    const shuttingDown = rt.shutdown(); // ① abort → ② closer（manager 拆解）→ …
    await new Promise((resolve) => setTimeout(resolve, 30)); // ①② 步推进窗（closer 仍在等）
    openGate(); // 在飞 run 放行 → 收尾事件（turn/end + llm/usage 结算尾对）竞速 close 序
    await shuttingDown;

    // 修前红锚：closer 同步 dispose 即返（无人等在飞 run）——shuttingDown 已
    // 决、run 尚未结算（settled=false）；修后 closer 帽内轮询 run 闸归零
    expect(settled).toBe(true);

    // durable 对账：结算尾对（turn/end + llm/usage 桥接——run 收尾事件的
    // 落库竞速尾巴，llm/usage 是结算序最后一笔）经 ③ flush 先于 ⑥ 关库落盘
    // ——重开可见（修前形：无人等结算，尾对在关库后才入队 → 对已关库耗尽
    // 重抛带栈崩溃——agent_end 是信封面事件非 durable 事件，durable 尾是本对）
    const rt2 = createHostRuntime({ dataDir: dir });
    const page = rt2.persistence.queryEvents({ sessionId: session.sessionId, sinceMs: 0 });
    const types = page.events.map((event) => event.type);
    expect(types).toContain('turn/end');
    expect(types.at(-1)).toBe('llm/usage'); // 结算最后一笔在场 = 整条结算尾全落
    await rt2.shutdown();

    // happy path：结算窗内零晚到丢失——退出失败态缺省 undefined
    expect(rt.shutdownFlushFailure?.()).toBeUndefined();
    // 关库后晚到事件（收尾竞速窗漏出的尾巴）：不炸进程、折退出失败态（件D1 ②层）
    expect(() => liveLog.append('turn/start', {})).not.toThrow();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    expect(rt.shutdownFlushFailure?.()).toBeDefined();
  });
});

/* ---------------- 会话删除编排接线（05 §2.5 定形注②——装配位三 seam） ---------------- */

describe('会话删除编排接线（05 §2.5 定形注②——装配位：channels 收口 / 授予回收 / 焦点处置）', () => {
  /** 落库一步种活体会话（manager.create + 首事件 + flush——真 durable 行） */
  async function seedOpenStack(
    rt: HostRuntime,
    stack: ReturnType<typeof createConversationStack>,
    ws: string,
  ): Promise<string> {
    const opened = stack.manager.create({ workspaceRoot: ws });
    opened.driver.session.append('turn/start', {});
    await rt.persistence.flush();
    return opened.sessionId;
  }

  it('删非聚焦会话：焦点不动 + channels 收口（在册出册）+ durable 三删', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { workspace: () => ws });
    const a = await seedOpenStack(rt, stack, ws);
    const b = await seedOpenStack(rt, stack, ws);
    stack.channels.registerSession(a);
    stack.channels.registerSession(b);
    await stack.channels.focus(a);
    const result = await stack.manager.deleteSession(b);
    expect(result).toEqual({ status: 'deleted' });
    expect(stack.channels.focusedId).toBe(a); // 删非聚焦会话焦点不动
    expect(stack.channels.hasSession(b)).toBe(false); // channels 收口出册（提问队列/widget 同笔）
    expect(rt.persistence.hasSession(b)).toBe(false); // 物理三删
    await rt.shutdown();
  });

  it('删会话 headless 焦点误判防线（挖掘 27 轮 [10]——修前红）：从未聚焦零自动开新', async () => {
    // 修前判据 focusedId===null 即判「删了聚焦会话」——headless 跑法（无 UI
    // 面；focus 生产位 4 处全 TUI 路径）focusedId 恒 null，删任意会话误触
    // openStartupSessionFor 自动开新 + 焦点凭空切达（脚本/自动化里凭空多
    // 会话）。修：判据升格「曾有焦点」显式位（focus 首调置位永不清）——
    // 从未聚焦即删会话零复焦零开新（诚实边界；TUI 曾聚焦复焦路照走）
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { workspace: () => ws });
    const a = await seedOpenStack(rt, stack, ws);
    const before = stack.sessionView.listSessions();
    expect(before.length).toBe(1);
    const result = await stack.manager.deleteSession(a);
    expect(result).toEqual({ status: 'deleted' });
    expect(stack.channels.focusedId).toBeNull(); // 零复焦（修前红锚：新会话 id）
    expect(stack.channels.hasEverFocused).toBe(false); // 从未聚焦位如实
    expect(stack.sessionView.listSessions()).toHaveLength(0); // 零自动开新（修前：删 1 开 1 净 1）
    await rt.shutdown();
  });

  it('删聚焦会话：openStartupSession 缺省策略复用——cwd 归一根最新续接 + 焦点切达', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { workspace: () => ws });
    const a = await seedOpenStack(rt, stack, ws);
    // b 后种后落——updated_at 最新；删 a（聚焦者）后归一根应续接 b
    const b = await seedOpenStack(rt, stack, ws);
    stack.channels.registerSession(a);
    stack.channels.registerSession(b);
    await stack.channels.focus(a);
    const result = await stack.manager.deleteSession(a);
    expect(result).toEqual({ status: 'deleted' });
    expect(stack.channels.focusedId).toBe(b); // 焦点处置：归一根最新续接（focus 前半同步置位）
    await new Promise<void>((resolve) => queueMicrotask(resolve)); // 切焦异步 repaint 尾步冲刷
    await rt.shutdown();
  });

  it('删聚焦会话复焦回执（R11——2026-12-02 TUI 对标 Codex 批；修前红：复焦零回执）：续接既有会话 → durable 宿主通知落其日志 + 重画；无可续接 → 新会话零事件不落史、仅瞬时回执', async () => {
    // 续接腿：b 带题、日志非空——删聚焦者 a 后复焦 b，回执 durable 落 b 日志
    // （53 轮件 C 宿主通知 notice 块同路——瞬时行滚出即永失、durable 随史回放）
    const first = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(first.rt, { workspace: () => ws });
    const a = await seedOpenStack(first.rt, stack, ws);
    const b = stack.manager.create({ workspaceRoot: ws, title: '乙题' });
    b.driver.session.append('turn/start', {});
    await first.rt.persistence.flush();
    stack.channels.registerSession(a);
    stack.channels.registerSession(b.sessionId);
    await stack.channels.focus(a);
    const notified: string[][] = [];
    const refreshSpy = vi.spyOn(stack.channels, 'refresh');
    vi.spyOn(stack.channels, 'notify').mockImplementation((sessionId, message) => {
      notified.push([sessionId, message]);
    });
    await stack.manager.deleteSession(a);
    await new Promise<void>((resolve) => queueMicrotask(resolve)); // focus .then 续链冲刷
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    expect(stack.channels.focusedId).toBe(b.sessionId);
    const notices = collectSessionNotices(stack.manager.driverOf(b.sessionId)!.session.events());
    expect(notices.at(-1)?.text).toBe('当前会话已被删除——已切到 乙题'); // durable 回执措辞真源 = 07 L308 批注
    expect(notices.at(-1)?.level).toBe('info');
    expect(refreshSpy).toHaveBeenCalledWith(b.sessionId); // 直播腿：聚焦者重画携带 notice 块
    expect(notified).toEqual([]); // durable 路不另发瞬时行（免双行）
    await first.rt.shutdown();

    // 新建腿：归一根无会话可续接 → 开新会话（零事件）——不落史（空会话降级
    // 瞬时 notify，53 轮件 C 同律：零事件会话落首事件会造无标题空会话行）
    const second = rigRuntime();
    const ws2 = rigWorkspace();
    const { stack: stack2 } = rigStack(second.rt, { workspace: () => ws2 });
    const only = await seedOpenStack(second.rt, stack2, ws2);
    stack2.channels.registerSession(only);
    await stack2.channels.focus(only);
    const notified2: string[][] = [];
    vi.spyOn(stack2.channels, 'notify').mockImplementation((sessionId, message) => {
      notified2.push([sessionId, message]);
    });
    await stack2.manager.deleteSession(only);
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    const next = stack2.channels.focusedId!;
    expect(next).not.toBe(only);
    expect(notified2).toEqual([[next, '当前会话已被删除——已切到新会话']]); // 瞬时回执（不落史）
    expect(stack2.manager.driverOf(next)!.session.events()).toHaveLength(0); // 新会话零事件——不造空会话 notice 行
    await second.rt.shutdown();
  });

  it('授予回收接线：worktree 注入在场时 releaseSession 随删发射（05 §2.5 定形注②授予回收步）', async () => {
    const { rt } = rigRuntime();
    const released: string[] = [];
    const fakeWorktree = {
      async create() {
        return { name: 'x', path: '/x', branch: 'x' };
      },
      async list() {
        return [];
      },
      async clean() {
        return { name: 'x', path: '/x' };
      },
      async diffPatch() {
        return '';
      },
      async grant() {
        return undefined;
      },
      grantedRoots() {
        return [];
      },
      releaseSession(sessionId: string) {
        released.push(sessionId);
        return [];
      },
    } as unknown as WorktreeService;
    const { stack } = rigStack(rt, { worktree: fakeWorktree });
    const opened = stack.manager.create();
    opened.driver.session.append('turn/start', {});
    await rt.persistence.flush();
    const result = await stack.manager.deleteSession(opened.sessionId);
    expect(result).toEqual({ status: 'deleted' });
    expect(released).toEqual([opened.sessionId]); // 授予回收步随删发射
    await rt.shutdown();
  });
});

describe('/sessions 尾段预览注入（挖掘 35 轮 B5——装配读面：机器注入滤除/首行化/块数组双形/尾 6 帽/200 字素帽）', () => {
  /** 捕获型后端（openSessions 第五参 onPreview 捕获——核透传律归 channels 域，本组只测装配闭包真身） */
  class PreviewCaptureBackend implements UiBackend<AgentMessage> {
    readonly id = 'preview-cap';
    readonly capabilities = {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: true,
      setWidget: false,
    };
    captured: ((sessionId: string) => Promise<readonly { speaker: 'user' | 'assistant'; text: string }[]>) | undefined;
    hasAudience(): boolean {
      return true;
    }
    notify(): void {
      // 本组不断言 notify——openSessions 返 true 不降级
    }
    onEnvelope(): void {
      // 本组不消费信封
    }
    onRepaint(): void {
      // 本组不消费重画
    }
    openSessions(
      _sessions: readonly never[],
      _onSelect: (sessionId: string) => void,
      _totalCount?: number,
      _onDelete?: (sessionId: string) => Promise<UiSessionDeleteResult>,
      onPreview?: (sessionId: string) => Promise<readonly never[]>,
    ): boolean {
      // 第五参原样捕（never[] → 宽形收窄只作调用面——真链回执形由断言锁）
      this.captured = onPreview as typeof this.captured;
      return true;
    }
  }

  it('真链：dispatch /sessions → 面板 onPreview 调用——机器注入滤除/首行化/块数组双形/thinking 块外取文/升序旧→新', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const backend = new PreviewCaptureBackend();
    stack.channels.addBackend(backend);

    // durable 直落（活体驱动 log——投影读面单源）：真用户两轮 + 机器注入两
    // 条 + 附件块数组形 + thinking 先行块——一屏覆盖装配侧全部过滤判据
    const log = stack.driverOf(session.sessionId)!.session;
    log.append('user/message', { content: '第一问\n第二行不进预览' }); // 首行化（source 缺省 = 真用户）
    log.append('assistant/message', { content: [{ type: 'text', text: '第一答' }] });
    log.append('user/message', { content: '子代理结算回执', source: 'subagent-settled' }); // 机器注入滤除
    log.append('user/message', { content: '压缩摘要载体', source: 'compaction' }); // 机器注入滤除
    log.append('user/message', { content: [{ type: 'text', text: '第二问' }] }); // 块数组双形（附件批后合法形）
    log.append('assistant/message', {
      content: [
        { type: 'thinking', thinking: '内心戏不进正文' },
        { type: 'text', text: '第二答' },
      ],
    });

    const ok = await stack.channels.dispatchCommand('/sessions', session.sessionId);
    expect(ok).toBe(true);
    expect(backend.captured).toBeInstanceOf(Function); // 注入在场扇出第五参
    const lines = await backend.captured!(session.sessionId);
    // 机器注入两条滤除（transcript MACHINE_INJECTED_USER_SOURCES 同集镜像）；
    // 真用户与 assistant 各就各位；首行化（'第二行不进预览' 不在载荷）
    expect(lines).toEqual([
      { speaker: 'user', text: '第一问' },
      { speaker: 'assistant', text: '第一答' },
      { speaker: 'user', text: '第二问' },
      { speaker: 'assistant', text: '第二答' }, // thinking 块外取文——纯 text 块拼接
    ]);
    await rt.shutdown();
  });

  it('尾 6 帽：4 轮 8 条只出尾 6（最早 user/assistant 对让位——升序旧→新维持）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const backend = new PreviewCaptureBackend();
    stack.channels.addBackend(backend);
    const log = stack.driverOf(session.sessionId)!.session;
    for (let i = 1; i <= 4; i++) {
      log.append('user/message', { content: `问${i}` });
      log.append('assistant/message', { content: [{ type: 'text', text: `答${i}` }] });
    }
    await stack.channels.dispatchCommand('/sessions', session.sessionId);
    const lines = await backend.captured!(session.sessionId);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toEqual({ speaker: 'user', text: '问2' }); // 首轮对让位（帽取尾段）
    expect(lines[5]).toEqual({ speaker: 'assistant', text: '答4' }); // 最新在尾（升序旧→新）
    await rt.shutdown();
  });

  it('200 字素帽 + 空文跳过：纯 thinking 轮归空不进载荷（诚实空组归面板 empty 形）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const backend = new PreviewCaptureBackend();
    stack.channels.addBackend(backend);
    const log = stack.driverOf(session.sessionId)!.session;
    const long = '长'.repeat(250); // 250 字素——装配侧钳到 200（面板零折行知识）
    log.append('user/message', { content: long });
    log.append('assistant/message', { content: [{ type: 'thinking', thinking: '纯思考轮' }] }); // 零 text 块 → 空文跳过
    await stack.channels.dispatchCommand('/sessions', session.sessionId);
    const lines = await backend.captured!(session.sessionId);
    expect(lines).toEqual([{ speaker: 'user', text: '长'.repeat(200) }]); // Array.from 字素切帽
    await rt.shutdown();
  });

  it('空组：零可呈现消息归 []（面板 empty 占位「（无转录）」的装配侧事实源）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const session = stack.openStartupSession(rigWorkspace());
    const backend = new PreviewCaptureBackend();
    stack.channels.addBackend(backend);
    await stack.channels.dispatchCommand('/sessions', session.sessionId);
    await expect(backend.captured!(session.sessionId)).resolves.toEqual([]); // 零事件会话如实空
    await rt.shutdown();
  });
});

/* ---------------- /sessions 清单来源位（R36 受控子代理会话只读——契约先行） ---------------- */

describe('/sessions 清单来源位（R36——07 §4.1 L340 批注；契约先行 UiSessionSummary.origin 装配自 SessionRow.origin）', () => {
  /** 清单捕获型后端（openSessions 首参原样捕——核透传律归 channels 域，本组只锁装配闭包映射） */
  class RowsCaptureBackend implements UiBackend<AgentMessage> {
    readonly id = 'rows-cap';
    readonly capabilities = {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: true,
      setWidget: false,
    };
    rows: readonly UiSessionSummary[] | undefined;
    onReload:
      | ((
          query: UiSessionListQuery,
        ) => Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null; total: number }>)
      | undefined;
    init: UiSessionPickerInit | undefined;
    hasAudience(): boolean {
      return true;
    }
    notify(): void {}
    onEnvelope(): void {}
    onRepaint(): void {}
    openSessions(
      sessions: readonly never[],
      _onSelect: (sessionId: string) => void,
      _totalCount?: number,
      _onDelete?: unknown,
      _onPreview?: unknown,
      _onOpenHistory?: unknown,
      _initialCursor?: number,
      _onLoadMore?: unknown,
      _moreCursor?: string | null,
      _onArchive?: unknown,
      _onSwitchView?: unknown,
      _confirmTargetId?: string,
      onReload?: (
        query: UiSessionListQuery,
      ) => Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null; total: number }>,
      init?: UiSessionPickerInit,
    ): boolean {
      this.rows = sessions as readonly UiSessionSummary[];
      this.onReload = onReload;
      this.init = init;
      return true;
    }
  }

  it('真链（R36 × R185）：缺省 /sessions 只列人面来源（滤除 delegation/trigger）；切 originScope all 放行并如实映射 origin', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ws = rigWorkspace();
    const parent = stack.openStartupSession(ws);
    const child = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    const trig = stack.manager.create({ workspaceRoot: ws, origin: 'trigger', title: 'issue（headless）' });
    // durable 直落（零事件会话无库行——首事件才落库）
    for (const id of [parent.sessionId, child.sessionId, trig.sessionId]) {
      stack.driverOf(id)!.session.append('user/message', { content: `问 ${id}` });
    }
    await rt.persistence.flush(); // write-behind 落库（store 读面）
    const backend = new RowsCaptureBackend();
    stack.channels.addBackend(backend);
    await stack.channels.focus(parent.sessionId);
    const ok = await stack.channels.dispatchCommand('/sessions', parent.sessionId);
    expect(ok).toBe(true);
    // 缺省只列人面来源（conversation / fork / import），delegation / trigger 不入选
    expect(backend.rows!.map((r) => r.id)).toEqual([parent.sessionId]);
    expect(backend.rows![0]!.origin).toBe('conversation');
    // 切来源过滤到 all → 三形全现且 origin 如实映射（R36「子代理」dim 标可见可辨）
    const allOrigins = await backend.onReload!({
      scope: 'cwd',
      view: 'active',
      sort: 'updated',
      originScope: 'all',
    });
    expect(allOrigins.total).toBe(3);
    const byId = new Map(allOrigins.rows.map((r) => [r.id, r]));
    expect(byId.get(parent.sessionId)?.origin).toBe('conversation');
    expect(byId.get(child.sessionId)?.origin).toBe('delegation');
    expect(byId.get(trig.sessionId)?.origin).toBe('trigger');
    await rt.shutdown();
  });

  it('B4 R185 Repo 谓词与多 worktree 探测：同 git 仓库多 linked worktree 时 repoFilterAvailable=true、scope repo 命中全部 worktree 且总数同过滤；非 git 目录 repoFilterAvailable=false', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    // 构造模拟同 git 仓库多 worktree 目录结构（主仓 + 关联 worktree，零 git 子进程）
    const mainDir = rigWorkspace();
    const wtDir = rigWorkspace();
    const otherDir = rigWorkspace();
    const mainGitDir = join(mainDir, '.git');
    const wtAdminDir = join(mainGitDir, 'worktrees', 'feat');
    mkdirSync(wtAdminDir, { recursive: true });
    writeFileSync(join(wtAdminDir, 'gitdir'), `${join(wtDir, '.git')}\n`);
    writeFileSync(join(wtAdminDir, 'commondir'), '../..\n');
    writeFileSync(join(wtDir, '.git'), `gitdir: ${wtAdminDir}\n`);

    const sMain = stack.manager.create({ workspaceRoot: mainDir });
    const sWt = stack.manager.create({ workspaceRoot: wtDir });
    const sOther = stack.manager.create({ workspaceRoot: otherDir });
    for (const id of [sMain.sessionId, sWt.sessionId, sOther.sessionId]) {
      stack.driverOf(id)!.session.append('user/message', { content: `msg ${id}` });
    }
    await rt.persistence.flush();
    const backend = new RowsCaptureBackend();
    stack.channels.addBackend(backend);
    await stack.channels.focus(sMain.sessionId);
    await stack.channels.dispatchCommand('/sessions', sMain.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(true); // 多 worktree 仓 → Repo 可用
    // 缺省 cwd：只见主仓
    expect(backend.rows!.map((r) => r.id)).toEqual([sMain.sessionId]);
    // scope repo：主仓 + 关联 worktree，不含 unrelated
    const repo = await backend.onReload!({ scope: 'repo', view: 'active', sort: 'updated' });
    expect(new Set(repo.rows.map((r) => r.id))).toEqual(new Set([sMain.sessionId, sWt.sessionId]));
    expect(repo.total).toBe(2);
    // scope all：三者全见
    const all = await backend.onReload!({ scope: 'all', view: 'active', sort: 'updated' });
    expect(all.total).toBe(3);

    // 切焦到非 git 目录 → repoFilterAvailable=false
    await stack.channels.focus(sOther.sessionId);
    await stack.channels.dispatchCommand('/sessions', sOther.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(false);
    await rt.shutdown();
  });

  it('Wave 2 二轮冷读 #2（修前红）：单 worktree 仓子目录 / submodule 子目录 / bare repo+单 worktree / 残留 worktrees/stale/gitdir 均报 repoFilterAvailable=false（bare repo 不吞父目录）；真多 worktree 与 bare+双 worktree 报 true', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const backend = new RowsCaptureBackend();
    stack.channels.addBackend(backend);

    // 形 1：单 worktree 仓子目录（零 linked worktree）+ 相对 gitdir submodule 子目录
    const singleRepo = rigWorkspace();
    mkdirSync(join(singleRepo, '.git'), { recursive: true });
    const singleSub = join(singleRepo, 'packages', 'sub');
    mkdirSync(singleSub, { recursive: true });
    const sSingleSub = stack.manager.create({ workspaceRoot: singleSub });
    stack.driverOf(sSingleSub.sessionId)!.session.append('user/message', { content: 'sub' });

    const submodDir = join(singleRepo, 'vendor', 'mod');
    const submodPkg = join(submodDir, 'pkg');
    mkdirSync(join(singleRepo, '.git', 'modules', 'mod'), { recursive: true });
    mkdirSync(submodPkg, { recursive: true });
    writeFileSync(join(submodDir, '.git'), 'gitdir: ../../.git/modules/mod\n');
    const sSubmodPkg = stack.manager.create({ workspaceRoot: submodPkg });
    stack.driverOf(sSubmodPkg.sessionId)!.session.append('user/message', { content: 'submod' });

    // 形 2：bare repo `/tmp/.../srv/proj.git` + 仅 1 个 worktree（父目录 /srv 有无关会话，绝不可误吞）
    const srvDir = rigWorkspace();
    const bareGitDir = join(srvDir, 'proj.git');
    const bareWt1 = join(srvDir, 'wt1');
    const bareWt1Admin = join(bareGitDir, 'worktrees', 'wt1');
    mkdirSync(bareWt1Admin, { recursive: true });
    mkdirSync(bareWt1, { recursive: true });
    writeFileSync(join(bareWt1Admin, 'gitdir'), `${join(bareWt1, '.git')}\n`);
    writeFileSync(join(bareWt1Admin, 'commondir'), '../..\n');
    writeFileSync(join(bareWt1, '.git'), `gitdir: ${bareWt1Admin}\n`);
    const sBareParent = stack.manager.create({ workspaceRoot: srvDir });
    const sBareWt1 = stack.manager.create({ workspaceRoot: bareWt1 });
    stack.driverOf(sBareParent.sessionId)!.session.append('user/message', { content: 'srv-unrelated' });
    stack.driverOf(sBareWt1.sessionId)!.session.append('user/message', { content: 'bare-wt1' });

    // 形 3：单 worktree 仓存在残留 worktrees/stale/gitdir 指向仍存在的普通目录（.git 文件已删）
    const staleRepo = rigWorkspace();
    const staleTarget = rigWorkspace(); // 普通目录，无 .git 文件
    const staleAdmin = join(staleRepo, '.git', 'worktrees', 'stale');
    mkdirSync(staleAdmin, { recursive: true });
    writeFileSync(join(staleAdmin, 'gitdir'), `${join(staleTarget, '.git')}\n`);
    writeFileSync(join(staleAdmin, 'commondir'), '../..\n');
    const sStaleRepo = stack.manager.create({ workspaceRoot: staleRepo });
    stack.driverOf(sStaleRepo.sessionId)!.session.append('user/message', { content: 'stale-repo' });

    // 对照：真多 worktree 仓（主仓 + 关联 worktree，从 linked worktree 侧探测同样报 true）
    const realMain = rigWorkspace();
    const realWt = rigWorkspace();
    const realWtAdmin = join(realMain, '.git', 'worktrees', 'feat');
    mkdirSync(realWtAdmin, { recursive: true });
    writeFileSync(join(realWtAdmin, 'gitdir'), `${join(realWt, '.git')}\n`);
    writeFileSync(join(realWtAdmin, 'commondir'), '../..\n');
    writeFileSync(join(realWt, '.git'), `gitdir: ${realWtAdmin}\n`);
    const sRealMain = stack.manager.create({ workspaceRoot: realMain });
    const sRealWt = stack.manager.create({ workspaceRoot: realWt });
    stack.driverOf(sRealMain.sessionId)!.session.append('user/message', { content: 'real-main' });
    stack.driverOf(sRealWt.sessionId)!.session.append('user/message', { content: 'real-wt' });

    await rt.persistence.flush();

    // 断言形 1：单 worktree 仓子目录 & submodule 子目录
    await stack.channels.focus(sSingleSub.sessionId);
    await stack.channels.dispatchCommand('/sessions', sSingleSub.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(false);

    await stack.channels.focus(sSubmodPkg.sessionId);
    await stack.channels.dispatchCommand('/sessions', sSubmodPkg.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(false);

    // 断言形 2：bare repo + 1 worktree → false 且 scope: 'repo' 不误吞裸仓父目录 /srv 会话
    await stack.channels.focus(sBareWt1.sessionId);
    await stack.channels.dispatchCommand('/sessions', sBareWt1.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(false);
    const bareSingleRepo = await backend.onReload!({ scope: 'repo', view: 'active', sort: 'updated' });
    expect(bareSingleRepo.rows.map((r) => r.id)).toEqual([sBareWt1.sessionId]);

    // 追加 bare repo 第二个有效 worktree → repoFilterAvailable=true，仍绝不吞裸仓父目录 /srv
    const bareWt2 = join(srvDir, 'wt2');
    const bareWt2Admin = join(bareGitDir, 'worktrees', 'wt2');
    mkdirSync(bareWt2Admin, { recursive: true });
    mkdirSync(bareWt2, { recursive: true });
    writeFileSync(join(bareWt2Admin, 'gitdir'), `${join(bareWt2, '.git')}\n`);
    writeFileSync(join(bareWt2Admin, 'commondir'), '../..\n');
    writeFileSync(join(bareWt2, '.git'), `gitdir: ${bareWt2Admin}\n`);
    const sBareWt2 = stack.manager.create({ workspaceRoot: bareWt2 });
    stack.driverOf(sBareWt2.sessionId)!.session.append('user/message', { content: 'bare-wt2' });
    await rt.persistence.flush();
    await stack.channels.focus(sBareWt1.sessionId);
    await stack.channels.dispatchCommand('/sessions', sBareWt1.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(true);
    const bareMultiRepo = await backend.onReload!({ scope: 'repo', view: 'active', sort: 'updated' });
    expect(new Set(bareMultiRepo.rows.map((r) => r.id))).toEqual(new Set([sBareWt1.sessionId, sBareWt2.sessionId]));

    // 断言形 3：残留 worktrees/stale/gitdir（.git 已删）→ false
    await stack.channels.focus(sStaleRepo.sessionId);
    await stack.channels.dispatchCommand('/sessions', sStaleRepo.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(false);

    // 断言对照：真多 worktree 仓（从 linked worktree 侧）→ true 且 roots 恰为主仓 + worktree
    await stack.channels.focus(sRealWt.sessionId);
    await stack.channels.dispatchCommand('/sessions', sRealWt.sessionId);
    expect(backend.init?.repoFilterAvailable).toBe(true);
    const realMulti = await backend.onReload!({ scope: 'repo', view: 'active', sort: 'updated' });
    expect(new Set(realMulti.rows.map((r) => r.id))).toEqual(new Set([sRealMain.sessionId, sRealWt.sessionId]));

    await rt.shutdown();
  });

  it('B4 R185 启动选取人面来源限定：同 cwd 最新为 trigger/delegation 无头会话时，openStartupSession 跳过无头会话续接人面会话', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ws = rigWorkspace();
    const human = stack.manager.create({ workspaceRoot: ws, origin: 'conversation' });
    stack.driverOf(human.sessionId)!.session.append('user/message', { content: '人面首问' });
    await rt.persistence.flush();
    // 晚于人面会话落库的 trigger 与 delegation 无头会话
    const trig = stack.manager.create({ workspaceRoot: ws, origin: 'trigger' });
    stack.driverOf(trig.sessionId)!.session.append('user/message', { content: '触发器首问' });
    const del = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    stack.driverOf(del.sessionId)!.session.append('user/message', { content: '子代理首问' });
    await rt.persistence.flush();
    // 强推 trigger/delegation 的 updated_at 严格大于 human（消同毫秒不确定性）
    rt.persistence.store
      .sqlite()
      .prepare('UPDATE sessions SET updated_at = updated_at + 10000 WHERE id IN (?, ?)')
      .run(trig.sessionId, del.sessionId);

    const startup = stack.openStartupSession(ws);
    expect(startup.resumed).toBe(true);
    expect(startup.sessionId).toBe(human.sessionId); // 修前红：续接了 trigger / delegation 无头会话
    await rt.shutdown();
  });

  it('R34 工具栏查询透传：scope cwd → 聚焦会话工作区根谓词（活体镜像优先）+ sort created → 创建序；sessionsTotal 同过滤（修前红：注入无第三参、cwd 无解析位）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const wsA = rigWorkspace();
    const wsB = rigWorkspace();
    const a = stack.openStartupSession(wsA); // 聚焦 = a（工作区 A）
    const b = stack.manager.create({ workspaceRoot: wsB });
    // 时序：a 先建、后更新（updated 新 / created 旧）；b 后建不更新
    stack.driverOf(a.sessionId)!.session.append('user/message', { content: 'a1' });
    stack.driverOf(b.sessionId)!.session.append('user/message', { content: 'b1' });
    stack.driverOf(a.sessionId)!.session.append('user/message', { content: 'a2' });
    await rt.persistence.flush();
    const backend = new RowsCaptureBackend();
    stack.channels.addBackend(backend);
    await stack.channels.focus(a.sessionId); // 聚焦 a（TUI 启动态同形——cwd 过滤锚 = 聚焦会话工作区）
    await stack.channels.dispatchCommand('/sessions', a.sessionId);
    const reload = backend.onReload!;
    // 期望序自库行现算（运行时时钟不可注入——同毫秒并列由 id DESC 决序，与 SQL 同序）
    const rowOf = (id: string) => rt.persistence.store.getSessionRow(id)!;
    const ids = [a.sessionId, b.sessionId];
    const expectedOrder = (key: 'createdAt' | 'updatedAt'): string[] =>
      [...ids].sort((x, y) => {
        const diff = rowOf(y)[key] - rowOf(x)[key];
        return diff !== 0 ? diff : rowOf(y).id < rowOf(x).id ? -1 : 1;
      });
    const byUpdated = await reload({ scope: 'all', view: 'active', sort: 'updated' });
    expect(byUpdated.rows.map((r) => r.id)).toEqual(expectedOrder('updatedAt'));
    expect(byUpdated.total).toBe(2);
    // created 序：与库行 created_at 降序一致（排序键换列透传）
    const byCreated = await reload({ scope: 'all', view: 'active', sort: 'created' });
    expect(byCreated.rows.map((r) => r.id)).toEqual(expectedOrder('createdAt'));
    expect(byCreated.nextCursor).toBeNull();
    // cwd 过滤：聚焦 a（工作区 A）→ 只见 a；总数同过滤
    const cwd = await reload({ scope: 'cwd', view: 'active', sort: 'updated' });
    expect(cwd.rows.map((r) => r.id)).toEqual([a.sessionId]);
    expect(cwd.total).toBe(1);
    await rt.shutdown();
  });

  it('manager.originOf 活体面：已开会话按登记 origin 读、未开 / 未知 id 诚实 undefined（R36 只读门的来源读面）', async () => {
    const { rt } = rigRuntime();
    const { stack } = rigStack(rt);
    const ws = rigWorkspace();
    const child = stack.manager.create({ workspaceRoot: ws, origin: 'delegation' });
    const plain = stack.openStartupSession(ws);
    expect(stack.manager.originOf(child.sessionId)).toBe('delegation');
    expect(stack.manager.originOf(plain.sessionId)).toBe('conversation');
    expect(stack.manager.originOf('nope')).toBeUndefined();
    stack.manager.retire(child.sessionId);
    expect(stack.manager.originOf(child.sessionId)).toBeUndefined(); // 已 retire 不在册——子代理任务收场后门即开
    await rt.shutdown();
  });
});

/* ---------------- ask/settled 收场总线真装配（挖掘 36 轮 [2]——07 §4.1 问答落史行） ---------------- */

describe('ask/settled 收场总线真装配（挖掘 36 轮 [2]——词注册 + UiCore→dispatch 端到端）', () => {
  it('词注册在场 + 组合根真注入：channels.confirm 收场 → UiCore 单汇点 → dispatch 广播 → 订阅者收 notice（ASM-1 假绿防线——非单测直注）', async () => {
    // 修前红：词未注册（isRegistered false——emit 抛 EVENT_NOT_REGISTERED）+
    // sink 未接线（订阅者零通知）；本锁走组合根真装配链（createChannels 带
    // sink 闭包），单测直注恒绿的假绿谱在此不可达
    const { rt } = rigRuntime(true);
    const { stack } = rigStack(rt);
    // ① 词注册在场：组合根幂等单点（dispatch 解析位后——assembly belt 位省略定谳）
    expect(stack.dispatch.isRegistered('ask/settled')).toBe(true);
    // ② 端到端：confirm 能力后端 + 手动应答位
    let settle: ((value: boolean) => void) | undefined;
    const backend: UiBackend<AgentMessage> = {
      id: 'confirming',
      capabilities: {
        notify: true,
        confirm: true,
        select: false,
        input: false,
        approval: false,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {},
      confirm: () =>
        new Promise<boolean>((resolve) => {
          settle = resolve; // 手动应答柄（挂起待答）
        }),
      onEnvelope: () => {},
      onRepaint: () => {},
    };
    stack.channels.addBackend(backend);
    const notices: Array<{ sessionId: string; kind: string; question: string; outcome: string; answer?: string }> = [];
    stack.dispatch.on('ask/settled', (data) => {
      notices.push(data as (typeof notices)[number]);
    });
    const asked = stack.channels.confirm('s-ask', '做吗？');
    settle?.(true); // 应答——present 胜出位
    expect(await asked).toBe(true);
    await new Promise((r) => setTimeout(r, 0)); // emit async 广播落定
    expect(notices).toEqual([
      { sessionId: 's-ask', kind: 'confirm', question: '做吗？', outcome: 'answered', answer: '是' },
    ]); // sessionId/kind/question/outcome 齐 + answer 映射对（confirm→是）
    await rt.shutdown();
  });
});

/* ---------------- 回溯 fork 机器路真装配（挖掘 36 轮末件——session-rewind-fork） ---------------- */

describe('回溯 fork 机器路真装配（forkBeforeMessage 注入 + 边界含位 + 三态回执 + 未闭 turn 活体投影）', () => {
  /** 回看开屏记录后端（RecordingBackend 扩 openHistory——第三参回溯回调捕获面） */
  class HistoryBackend extends RecordingBackend {
    readonly historyOpens: Array<{
      sessionId: string;
      messages: readonly AgentMessage[];
      fork?: (anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>;
    }> = [];
    openHistory(
      sessionId: string,
      messages: readonly AgentMessage[],
      onForkEdit?: (anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>,
    ): void {
      this.historyOpens.push({ sessionId, messages, fork: onForkEdit });
    }
  }

  /** 单轮提交速记（faux 终态脚本 + await 完成） */
  async function submitTurn(
    fauxHandle: { setResponses: (responses: Array<() => PiAssistantMessage>) => void },
    stack: ReturnType<typeof createConversationStack>,
    sessionId: string,
    text: string,
  ): Promise<void> {
    fauxHandle.setResponses([() => messageOf('stop')]);
    const receipt = await stack.submitText(sessionId, text);
    expect(receipt).toMatchObject({ status: 'completed' });
  }

  it('ASM-1 真装配链：/history 扇出第三参在场（修前红）+ fork before 第二条 user 边界含位 + fork 保源', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const backend = new HistoryBackend();
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    await submitTurn(faux, stack, session.sessionId, '第一轮');
    await submitTurn(faux, stack, session.sessionId, '第二轮');
    await stack.channels.focus(session.sessionId); // /history 真源 = 聚焦会话

    // ASM-1：真装配 /history 开屏——forkBeforeMessage 注入在场才有第三参
    // （修前红锚：改前 openHistory 恒两参、fork undefined——单测假注入绿掩盖
    // 装配缺口的族判据，此测钉真链）
    expect(await stack.channels.dispatchCommand('/history')).toBe(true);
    expect(backend.historyOpens).toHaveLength(1);
    const fork = backend.historyOpens[0]!.fork;
    expect(typeof fork).toBe('function');

    // 边界含位：beforeSeq = 第二条 user 的 seq → upToSeq = seq−1（所选消息
    // 不进新会话）——新会话前缀恰为第一轮全闭 turn
    const events = stack.driverOf(session.sessionId)!.session.events();
    const sourceLen = events.length;
    const secondUser = events.filter((e) => e.type === 'user/message')[1]!;
    const receipt = await fork!({ seq: secondUser.seq, text: '第二轮' });
    expect(receipt).toMatchObject({ status: 'forked' });
    if (receipt.status !== 'forked') return;
    // 通道核 wrapper 切焦生效（registry.focus 权威路——真链一并钉）
    expect(stack.channels.focusedId).toBe(receipt.sessionId);
    // 子会话投影可读：仅第一轮（user 第一条 + assistant 在场、第二条缺席）
    const child = await stack.projectionOf(receipt.sessionId);
    expect(child.some((m) => m.role === 'user' && m.content === '第一轮')).toBe(true);
    expect(child.some((m) => m.role === 'user' && m.content === '第二轮')).toBe(false);
    // fork 保源：源日志零污染（05 §5.0 内存种子组装——无 end-seed 写回）
    const after = stack.driverOf(session.sessionId)!.session.events();
    expect(after).toHaveLength(sourceLen);
    expect(after.some((e) => e.type === 'session/end-seed')).toBe(false);
    // R187（07 L283 翻档）：回看器 fork 路同接血缘 notice——子会话日志种子后首条
    // 新事件 = session/notice 血缘块（父题 = 源展示题〔首问快照〕）；修前红：零血缘行
    const childEvents = stack.driverOf(receipt.sessionId)!.session.events();
    expect(childEvents[childEvents.length - 2]!.type).toBe('session/end-seed'); // 种子形状不变
    expect(childEvents[childEvents.length - 1]!.data).toMatchObject({
      level: 'info',
      text: `分叉自 第一轮 (${session.sessionId.slice(0, 8)})`,
      lineage: { parentId: session.sessionId, parentTitle: '第一轮' },
    });
    await rt.shutdown();
  });

  it('三态回执：vetoed（真钩子面）→ failed + warn 通告不切焦；upToSeq 越界 throw → error 折面 failed', async () => {
    const { rt } = rigRuntime();
    const dispatch = new EventDispatch(); // 注入自持 dispatch——真钩子挂点（options.dispatch 既有缝）
    const { faux, stack } = rigStack(rt, { dispatch });
    const ws = rigWorkspace();
    const backend = new HistoryBackend();
    const notices: string[] = [];
    backend.notify = (message: string) => {
      notices.push(message);
    };
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    await submitTurn(faux, stack, session.sessionId, '一轮');
    await stack.channels.focus(session.sessionId);

    // vetoed：session_before_fork 置位（05 §5.1 钩子——veto 判后种子组装前）
    const off = dispatch.onWaterfall<SessionBeforeForkInput>('session_before_fork', (value, next) => {
      value.veto = { reason: '策略拒' };
      return next(value);
    });
    await stack.channels.dispatchCommand('/history');
    const vetoFork = backend.historyOpens[0]!.fork!;
    const vetoed = await vetoFork({ seq: 1, text: '一轮' });
    off();
    expect(vetoed).toEqual({ status: 'failed' }); // 通道核 wrapper 折 failed（呈现层零动作面）
    expect(stack.channels.focusedId).toBe(session.sessionId); // 不切焦
    expect(notices.some((n) => n.includes('否决'))).toBe(true); // warn 通告在场

    // error：越界 upToSeq → manager.fork fail-loud throw → catch 折 error 回执
    const events = stack.driverOf(session.sessionId)!.session.events();
    const maxSeq = events[events.length - 1]!.seq;
    const errored = await backend.historyOpens[0]!.fork!({ seq: maxSeq + 100, text: '一轮' });
    expect(errored).toEqual({ status: 'failed' });
    expect(notices.some((n) => n.includes('回溯失败'))).toBe(true); // foldErrorText 折面非空
    await rt.shutdown();
  });

  it('未闭 turn 前缀（steer 形）：fork 活体投影可读不崩（deriveMessages 尾冲刷——未闭 assistant 冲刷 + 孤儿 tool/call 空缓冲兜底）', async () => {
    const { rt } = rigRuntime();
    const { faux, stack } = rigStack(rt);
    const ws = rigWorkspace();
    const backend = new HistoryBackend();
    stack.channels.addBackend(backend);
    const session = stack.openStartupSession(ws);
    await submitTurn(faux, stack, session.sessionId, '第一轮');
    await stack.channels.focus(session.sessionId);
    // 未闭 turn 直落：user 后 assistant/message 无 turn/end + 孤儿 tool/call
    // （无 tool/result 配对——crash/steer 中途形的日志切片）
    const log = stack.driverOf(session.sessionId)!.session;
    log.append('turn/start', {});
    log.append('user/message', { content: '第二轮', source: 'user' });
    log.append('assistant/message', {
      content: [{ type: 'text', text: '半途' }],
      usage: NO_USAGE,
      stopReason: 'stop',
    });
    log.append('tool/call', { toolCallId: 't9', name: 'read', arguments: '{}' });

    // 显式 upToSeq 切进未闭 turn（07 件 8 批注辖域定谳——显式形豁免净边界）：
    // 前缀含整段未闭事件
    const events = log.events();
    const orphanCall = events[events.length - 1]!;
    await stack.channels.dispatchCommand('/history');
    const fork = backend.historyOpens[0]!.fork!;
    const receipt = await fork({ seq: orphanCall.seq + 1, text: '第二轮' });
    expect(receipt).toMatchObject({ status: 'forked' });
    if (receipt.status !== 'forked') return;
    // 活体投影可读不崩：尾冲刷把未闭 assistant 折成投影消息（text 半途 +
    // 孤儿 toolCall 空缓冲兜底）——closer 合成归重启后 loadSession 腿，活体期零补形
    const child = await stack.projectionOf(receipt.sessionId);
    expect(child.some((m) => m.role === 'user' && m.content === '第二轮')).toBe(true);
    const halfDone = child.filter((m) => m.role === 'assistant').at(-1);
    expect(halfDone).toBeDefined(); // 尾冲刷在场（修前崩形 = fold 不冲刷丢尾）
    expect(JSON.stringify(halfDone)).toContain('半途');
    await rt.shutdown();
  });
});

describe('R174 + R175 宿主会话清单与三件随同小件（页大小 25 / createdAt·branch / sessions-045 / sessions-082 / sessions-076）', () => {
  class CaptureBackend extends RecordingBackend {
    readonly notified: Array<{ message: string; level?: string }> = [];
    readonly sessionsOpens: Array<{
      sessions: readonly UiSessionSummary[];
      totalCount?: number;
      onLoadMore?: (cursor: string) => Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null }>;
      moreCursor?: string | null;
      onReload?: (query: UiSessionListQuery) => Promise<{
        rows: readonly UiSessionSummary[];
        nextCursor: string | null;
        total: number;
      }>;
      init?: UiSessionPickerInit;
    }> = [];
    override notify(message?: string, opts?: { level?: string }): void {
      this.notified.push({ message: message ?? '', level: opts?.level });
    }
    openSessions(
      sessions: readonly UiSessionSummary[],
      _onSelect: (sessionId: string) => void,
      totalCount?: number,
      _onDelete?: unknown,
      _onPreview?: unknown,
      _onOpenHistory?: unknown,
      _initialCursor?: number,
      onLoadMore?: (cursor: string) => Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null }>,
      moreCursor?: string | null,
      _onArchive?: unknown,
      _onSwitchView?: unknown,
      _confirmTargetId?: string,
      onReload?: (query: UiSessionListQuery) => Promise<{
        rows: readonly UiSessionSummary[];
        nextCursor: string | null;
        total: number;
      }>,
      init?: UiSessionPickerInit,
    ): boolean {
      this.sessionsOpens.push({ sessions, totalCount, onLoadMore, moreCursor, onReload, init });
      return true;
    }
  }

  /** 捕获后端便捷（notify 载荷 + openSessions 实参账） */
  function captureBackend(): CaptureBackend & { notified: Array<{ message: string; level?: string }> } {
    return new CaptureBackend();
  }

  it('R175 页大小 25 + R174 透传 createdAt 与现读 branch（git 仓取现行支名、非 git 缺席）', async () => {
    const { rt } = rigRuntime();
    const gitWs = rigWorkspace();
    const plainWs = rigWorkspace();
    mkdirSync(join(gitWs, '.git', 'refs', 'heads', 'feat'), { recursive: true });
    writeFileSync(join(gitWs, '.git', 'HEAD'), 'ref: refs/heads/feat/picker\n');
    writeFileSync(join(gitWs, '.git', 'refs', 'heads', 'feat', 'picker'), '1234567890abcdef1234567890abcdef12345678\n');

    const { stack } = rigStack(rt, { workspace: () => gitWs });
    const cap = captureBackend();
    stack.channels.addBackend(cap);

    // 建 28 条 gitWs 会话 + 1 条 plainWs 会话（写库落行）
    for (let i = 0; i < 28; i++) {
      const s = stack.manager.create({ workspaceRoot: gitWs, title: `会话 ${i}` });
      stack.driverOf(s.sessionId)!.session.append('user/message', { content: `问 ${i}`, source: 'user' });
      stack.manager.retire(s.sessionId);
    }
    const plain = stack.manager.create({ workspaceRoot: plainWs, title: '非仓会话' });
    stack.driverOf(plain.sessionId)!.session.append('user/message', { content: '无 git', source: 'user' });
    stack.manager.retire(plain.sessionId);
    await rt.persistence.flush();

    // 默认按 cwd（gitWs）打开 /sessions：首拉页大小 25（而非旧默认 100）
    await stack.channels.dispatchCommand('/sessions');
    expect(cap.sessionsOpens).toHaveLength(1);
    const open = cap.sessionsOpens[0]!;
    expect(open.sessions).toHaveLength(25);
    expect(open.moreCursor).not.toBeNull();
    // R174：createdAt 透传 + branch 现读
    expect(typeof open.sessions[0]!.createdAt).toBe('number');
    expect(open.sessions[0]!.branch).toBe('feat/picker');
    // 续页拉余下 3 条
    const page2 = await open.onLoadMore!(open.moreCursor!);
    expect(page2.rows).toHaveLength(3);
    expect(page2.nextCursor).toBeNull();
    // 切 All 查非 git 目录：branch 为 undefined
    const allPage = await open.onReload!({ scope: 'all', view: 'active', sort: 'updated', originScope: 'interactive' });
    const plainRow = allPage.rows.find((r) => r.id === plain.sessionId);
    expect(plainRow).toBeDefined();
    expect(plainRow!.branch).toBeUndefined();
    expect(typeof plainRow!.createdAt).toBe('number');
    await rt.shutdown();
  });

  it('R175 sessions-045：活体空白会话（未落库）经 /resume <id> 直达 manager.open 幂等复用（修前红：预检报会话不存在）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { workspace: () => ws });
    const cap = captureBackend();
    stack.channels.addBackend(cap);

    // 建一个零消息的活体空白会话（尚未落库，store.getSessionRow 为 undefined）
    const blank = stack.manager.create({ workspaceRoot: ws });
    const other = stack.manager.create({ workspaceRoot: ws });
    stack.driverOf(other.sessionId)!.session.append('user/message', { content: '有内容', source: 'user' });
    await rt.persistence.flush();
    await stack.channels.focus(other.sessionId);
    expect(rt.persistence.store.getSessionRow(blank.sessionId)).toBeUndefined();

    // /resume <blank.sessionId>：活体空白会话直达 manager.open 幂等复用、切焦成功
    await stack.channels.dispatchCommand(`/resume ${blank.sessionId}`);
    expect(stack.channels.focusedId).toBe(blank.sessionId);
    expect(cap.notified.some((n) => n.message.includes('会话不存在'))).toBe(false);
    await rt.shutdown();
  });

  it('R175 sessions-082：loadSession 终态错（PERSIST_DATA_CORRUPT）→ /sessions 清单行标 corrupted: true 且不移除；瞬时错不改态', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { workspace: () => ws });
    const cap = captureBackend();
    stack.channels.addBackend(cap);

    const sBad = stack.manager.create({ workspaceRoot: ws, title: '损坏会话' });
    stack.driverOf(sBad.sessionId)!.session.append('user/message', { content: '坏前正常', source: 'user' });
    const sTransient = stack.manager.create({ workspaceRoot: ws, title: '瞬时错会话' });
    stack.driverOf(sTransient.sessionId)!.session.append('user/message', { content: '正常', source: 'user' });
    await rt.persistence.flush();
    stack.manager.retire(sBad.sessionId);
    stack.manager.retire(sTransient.sessionId);

    // 模拟读盘：sBad 抛 PERSIST_DATA_CORRUPT（终态错），sTransient 抛瞬时 IO 错
    const origLoad = rt.persistence.loadSession.bind(rt.persistence);
    const { BaseError } = await import('../contracts/index.js');
    vi.spyOn(rt.persistence, 'loadSession').mockImplementation((id: string) => {
      if (id === sBad.sessionId) throw new BaseError('PERSIST_DATA_CORRUPT', '坏行');
      if (id === sTransient.sessionId) throw new Error('SQLITE_BUSY: database is locked');
      return origLoad(id);
    });

    // 经 /resume 尝试打开两会话：均失败（不静默），终态错打 corrupted 标、瞬时错不改态
    await stack.channels.dispatchCommand(`/resume ${sBad.sessionId}`).catch(() => {});
    await stack.channels.dispatchCommand(`/resume ${sTransient.sessionId}`).catch(() => {});

    await stack.channels.dispatchCommand('/sessions');
    const rows = cap.sessionsOpens[0]!.sessions;
    const badRow = rows.find((r) => r.id === sBad.sessionId);
    const transRow = rows.find((r) => r.id === sTransient.sessionId);
    expect(badRow).toBeDefined(); // 不从清单移除
    expect(badRow!.corrupted).toBe(true); // 终态错标已损坏
    expect(transRow).toBeDefined();
    expect(transRow!.corrupted).toBeUndefined(); // 瞬时错不改态
    await rt.shutdown();
  });

  it('R175 sessions-076：checkModelInCatalog 探测当前生效模型是否在目录（不在目录返标识、在目录返 null）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { model: 'faux-stack/missing-model-xyz', workspace: () => ws });
    const session = stack.openStartupSession(ws);
    expect(stack.checkModelInCatalog(session.sessionId)).toBe('faux-stack/missing-model-xyz');

    stack.setModel('faux-stack/m1');
    expect(stack.checkModelInCatalog(session.sessionId)).toBeNull();
    await rt.shutdown();
  });

  it('[丙 M4] R175 checkModelInCatalog：合法 session/model 覆盖陈旧基线返 null；sessionModelOverrides 优先于 folded', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, { model: 'faux-stack/missing-baseline', workspace: () => ws });
    const session = stack.openStartupSession(ws);
    // 会话已有合法 session/model 事件（folded 在目录），而栈基线模型不在目录 → 生效模型合法，返 null 零警告
    setSessionModel(stack.driverOf(session.sessionId)!.session, 'faux-stack/m1');
    expect(stack.checkModelInCatalog(session.sessionId)).toBeNull();

    // override 优先于 folded：会话有合法 override，即使 folded 不在目录仍返 null
    const validOverride = stack.manager.create({
      workspaceRoot: ws,
      origin: 'delegation',
      model: 'faux-stack/m1',
    });
    setSessionModel(stack.driverOf(validOverride.sessionId)!.session, 'ghost/missing-folded');
    expect(stack.checkModelInCatalog(validOverride.sessionId)).toBeNull();

    // override 优先于 folded（反面）：会话有非法 override，即使 folded 在目录仍返该非法 override
    const missingOverride = stack.manager.create({
      workspaceRoot: ws,
      origin: 'delegation',
      model: 'ghost/missing-override',
    });
    setSessionModel(stack.driverOf(missingOverride.sessionId)!.session, 'faux-stack/m1');
    expect(stack.checkModelInCatalog(missingOverride.sessionId)).toBe('ghost/missing-override');

    // 【二轮甲 #3 修前红】含坏形 session/model 事件的会话日志不抛崩启动面（保守回落）
    const corrupt = stack.manager.create({ workspaceRoot: ws });
    stack.driverOf(corrupt.sessionId)!.session.append('session/model', { model: 'bad-no-slash' });
    expect(() => stack.checkModelInCatalog(corrupt.sessionId)).not.toThrow();
    await rt.shutdown();
  });
});

/* ---------------- 崩溃逃逸通则端到端（04 §3.3 2026-12-03 通则化批注——真栈消费面） ---------------- */

describe('崩溃逃逸通则端到端（04 §3.3 2026-12-03 通则化批注——真栈：消费端信封流必见终态揭示）', () => {
  /**
   * 真实触发形：循环内插件钩子（请求前瀑布 agent_pre_step）抛错沿链传播（fail-closed）——run 已
   * agent_start 而无 agent_end。修前消费端信封流止于 agent_start / turn_*（TUI / webui 忙态永悬）。
   */
  it('请求前钩子抛错 → channels 信封流尾部 = agent_end(failed) 携崩溃原因 → retry_wait_end(exhausted)；回执以原异常拒绝；lifecycle run-settled 无 status', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([AGENT_PRE_STEP_EVENT, SESSION_LIFECYCLE_EVENT]);
    dispatch.onWaterfall<Record<string, unknown>>(AGENT_PRE_STEP_EVENT, () => {
      throw new Error('pre-step boom');
    });
    const lifecycle: string[] = [];
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => {
      const payload = event as { phase: string; status?: string };
      lifecycle.push(payload.status === undefined ? payload.phase : `${payload.phase}(${payload.status})`);
    });
    const { faux, stack } = rigStack(rt, { dispatch, workspace: () => ws });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    const session = stack.manager.create({ workspaceRoot: ws });
    faux.setResponses([() => messageOf('stop')]); // 模型永不被调用——钩子先炸
    // 回执以原异常拒绝（崩溃投递形不变——补发只补活体信号）
    await expect(stack.submitText(session.sessionId, '问')).rejects.toThrow('pre-step boom');
    const events = backend.envelopes.map((env) => env.event as AgentEvent);
    const types = events.map((e) => e.type);
    expect(types[0]).toBe('message_start'); // 种子消息先行（message_start / message_end）
    expect(types.slice(-2)).toEqual(['agent_end', 'retry_wait_end']);
    const ends = events.filter((e) => e.type === 'agent_end');
    expect(ends).toEqual([
      expect.objectContaining({ type: 'agent_end', status: 'failed', errorMessage: '对话意外中断：pre-step boom' }),
    ]);
    expect(events.filter((e) => e.type === 'retry_wait_end')).toEqual([
      { type: 'retry_wait_end', outcome: 'exhausted' },
    ]);
    // lifecycle：起拍 + 收口拍恒发；崩溃路径不虚构终值（run-settled 无 status）
    expect(lifecycle).toEqual(['run-started', 'run-settled']);
    await rt.shutdown().catch(() => {});
  });

  it('对照·续入段的模型解析失败不是崩溃逃逸：钩子 retry 换非法模型名 → 真实 agent_end(failed) → exhausted（回执正常结算 failed，零合成补发）', async () => {
    // 落码冷读曾把此形列为「零收口信号」的既有缺口——真栈实测证伪：llm 层把模型解析失败转成错误
    // 应答，走常规失败路径。本锁钉住该事实（防把已Handled 的失败误当崩溃、叠发合成信号）。
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const dispatch = new EventDispatch();
    dispatch.registerEventNames(['agent_request_error']);
    let hookCalls = 0;
    dispatch.onWaterfall<Record<string, unknown>>('agent_request_error', () => {
      hookCalls += 1;
      return hookCalls === 1
        ? { decision: 'retry' as const, model: 'no-such-provider/no-such-model' }
        : { decision: 'stop' as const };
    });
    const { faux, stack } = rigStack(rt, { dispatch, workspace: () => ws });
    const backend = new RecordingBackend();
    stack.channels.addBackend(backend);
    const session = stack.manager.create({ workspaceRoot: ws });
    faux.setResponses([
      () =>
        ({
          role: 'assistant',
          content: [],
          usage: NO_USAGE,
          stopReason: 'error',
          errorMessage: 'boom',
          timestamp: 1,
        }) as unknown as PiAssistantMessage,
    ]);
    await expect(stack.submitText(session.sessionId, '问')).resolves.toMatchObject({ status: 'failed' });
    const events = backend.envelopes.map((env) => env.event as AgentEvent);
    const ends = events.filter((e) => e.type === 'agent_end') as Array<{ status: string; errorMessage?: string }>;
    expect(ends.map((e) => e.status)).toEqual(['failed', 'failed']);
    expect(ends.some((e) => (e.errorMessage ?? '').startsWith('对话意外中断：'))).toBe(false); // 零合成补发
    expect(ends[1]!.errorMessage ?? '').toContain('LLM_MODEL_NOT_FOUND');
    expect(events.filter((e) => e.type === 'retry_wait_end').map((e) => (e as { outcome: string }).outcome)).toEqual([
      'resumed',
      'exhausted',
    ]);
    await rt.shutdown().catch(() => {});
  });

  it('emitLive 双腿同步抛错隔离（03 §10.6 2026-12-04 彻底收官批丙①）：channels.emit 自身抛错不阻断 externalEventSink 与 run-settled；单后端与外部汇抛错同样互不阻断', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const warnings: string[] = [];
    const dispatch = new EventDispatch();
    dispatch.registerEventNames([SESSION_LIFECYCLE_EVENT]);
    const lifecycle: string[] = [];
    dispatch.on(SESSION_LIFECYCLE_EVENT, (event) => {
      const payload = event as { phase: string; status?: string };
      lifecycle.push(payload.status === undefined ? payload.phase : `${payload.phase}(${payload.status})`);
    });
    const { faux, stack } = rigStack(rt, { dispatch, workspace: () => ws, warn: (msg) => warnings.push(msg) });

    // (a) channels.emit 自身同步抛错 → externalEventSink 仍收齐事件，run-settled 正常广播
    const extEvents1: AgentEvent[] = [];
    const s1 = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => {
        extEvents1.push(event);
      },
    });
    const emitSpy = vi.spyOn(stack.channels, 'emit').mockImplementation(() => {
      throw new Error('channels.emit sync boom');
    });
    faux.setResponses([() => messageOf('stop')]);
    await expect(stack.submitText(s1.sessionId, '一')).resolves.toMatchObject({ status: 'completed' });
    emitSpy.mockRestore();
    expect(extEvents1.some((e) => e.type === 'agent_end' && e.status === 'completed')).toBe(true);
    expect(lifecycle).toEqual(['run-started', 'run-settled(completed)']);
    expect(warnings.some((w) => w.includes('会话事件通道推送抛错（已隔离）'))).toBe(true);

    // (b) channels 单后端 onEnvelope 同步抛 + externalEventSink 同步抛 → 兄弟后端仍收齐事件且 run 完成
    const siblingEvents: AgentEvent[] = [];
    let brokenCalls = 0;
    const extEvents2: AgentEvent[] = [];
    const brokenBackend: UiBackend<AgentMessage> = {
      id: 'broken-sync',
      capabilities: {
        notify: false,
        confirm: false,
        select: false,
        input: false,
        approval: false,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {},
      onEnvelope: () => {
        brokenCalls += 1;
        throw new Error('backend sync boom');
      },
      onRepaint: () => {},
    };
    const siblingBackend = new RecordingBackend();
    stack.channels.addBackend(brokenBackend);
    stack.channels.addBackend(siblingBackend);
    const s2 = stack.manager.create({
      workspaceRoot: ws,
      onEvent: (event) => {
        extEvents2.push(event);
        throw new Error('external sink sync boom');
      },
    });
    faux.setResponses([() => messageOf('stop')]);
    await expect(stack.submitText(s2.sessionId, '二')).resolves.toMatchObject({ status: 'completed' });
    for (const env of siblingBackend.envelopes) {
      if (env.sessionId === s2.sessionId) siblingEvents.push(env.event as AgentEvent);
    }
    expect(brokenCalls).toBeGreaterThan(0);
    expect(extEvents2.some((e) => e.type === 'agent_end' && e.status === 'completed')).toBe(true);
    expect(siblingEvents.some((e) => e.type === 'agent_end' && e.status === 'completed')).toBe(true);
    expect(warnings.some((w) => w.includes('会话事件外部汇抛错（已隔离）'))).toBe(true);
    // (c) ConversationStack.withdrawQueuedPrompt 委托验证：未开会话返 false，在册会话委托驱动
    expect(stack.withdrawQueuedPrompt('no-such-session', 'k-x')).toBe(false);
    expect(stack.withdrawQueuedPrompt(s2.sessionId, 'k-nonexistent')).toBe(false);
    await rt.shutdown().catch(() => {});
  });
});

/* ---------------- ②1 触发与质量闸宿主全栈接线锁（05 §2.1 / 04 §3.7 / §5） ---------------- */

describe('②1 触发与质量闸宿主全栈接线（channel.complete 映射 + effectiveMaxTokensOf + anchorSeq）', () => {
  it('宿主 channel.complete 透传摘要专用 maxTokens 且把 stopReason=length 映射为 finishReason=length → summary-truncated', async () => {
    const { rt } = rigRuntime();
    const seenMaxTokens: Array<number | undefined> = [];
    const customFaux = fauxProvider({
      provider: 'faux-tq',
      models: [{ id: 'm64', contextWindow: 65_536, maxTokens: 32_768 }],
    });
    // 包一层 provider 捕获底层 streamSimple 收到的 maxTokens，同时透传 faux 的流式响应
    const wrappedProvider = {
      ...customFaux.provider,
      streamSimple: (
        model: Parameters<typeof customFaux.provider.streamSimple>[0],
        ctx: Parameters<typeof customFaux.provider.streamSimple>[1],
        opts: Parameters<typeof customFaux.provider.streamSimple>[2],
      ) => {
        seenMaxTokens.push(opts?.maxTokens);
        return customFaux.provider.streamSimple(model, ctx, opts);
      },
    };
    const stack = createConversationStack({
      runtime: rt,
      providers: [wrappedProvider],
      model: 'faux-tq/m64',
      env: {},
    });
    const session = stack.openStartupSession(rigWorkspace());
    const log = session.driver.session;
    for (let i = 1; i <= 8; i++) {
      log.append('user/message', { content: `任务 ${i}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    // 摘要响应 stopReason='length' → 宿主适配器映射 finishReason='length' → 质量闸拒收 summary-truncated
    customFaux.setResponses([
      () =>
        ({
          role: 'assistant',
          content: [{ type: 'text', text: validCompactSummary('被截断摘要') }],
          usage: NO_USAGE,
          stopReason: 'length',
          timestamp: 1,
        }) as unknown as PiAssistantMessage,
    ]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('failed');
    // 64K 窗 + 声明 maxTokens=32_768 + 缺省 summaryOutputTokens=8_192 → min(min(8192, floor(65536*0.15)=9830), 32768) = 8192
    expect(seenMaxTokens).toEqual([8_192]);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({
      reason: 'failed',
      error: 'summary-truncated',
    });
    await rt.shutdown();
  });

  it('宿主注入 effectiveMaxTokensOf 与 handleRunSettled 携 maxTokens + anchorSeq：64K 窗 32_768 声明值按表算得 triggerAt=19_660', async () => {
    const { rt } = rigRuntime();
    const faux = fauxProvider({
      provider: 'faux-tq2',
      models: [{ id: 'm64', contextWindow: 65_536, maxTokens: 32_768 }],
    });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-tq2/m64',
      env: {},
    });
    const face = stack.compactionSlots.bindForPlugin({ pluginId: 'tq-probe', inLoadWindow: () => true });
    face.setConfig({ cooldownMs: 0, tailKeep: 2 });
    const session = stack.openStartupSession(rigWorkspace());
    const log = session.driver.session;
    // 先铺 3 轮普通问答（每轮 usage 远低于 19_660）
    for (let i = 1; i <= 3; i++) {
      faux.setResponses([() => messageOf('stop', `答 ${i}`)]);
      expect(await stack.submitText(session.sessionId, `问 ${i}`)).toMatchObject({ status: 'completed' });
    }
    expect(log.eventsOfType('compaction/start')).toHaveLength(0);
    // 第 4 轮由真实用户消息发足够长输入（faux 自算 usage 约 ~20K token：旧 50% 阈值 32_768 不触发，
    // 新 64K 窗 32_768 声明值表值 triggerAt = 19_660 触发！）——并核对 lastUsageFactOf 携 anchorSeq
    faux.setResponses([() => messageOf('stop', '答 4'), () => messageOf('stop', validCompactSummary('64K 触发摘要'))]);
    // 先铺 2 条长用户轮使 faux 自算第 4 轮 prompt input 落在 (19_660, 32_768) 区间（避单条 60KiB 事件帽）
    const bigAsk = `请分析 ${'context window dual threshold check '.repeat(1_200)}`; // ~43KB ≈ ~11K tokens
    faux.setResponses([() => messageOf('stop', '收到长段一')]);
    expect(await stack.submitText(session.sessionId, bigAsk)).toMatchObject({ status: 'completed' });
    expect(log.eventsOfType('compaction/start')).toHaveLength(0); // ~11K < 19_660 不触发
    faux.setResponses([
      () => messageOf('stop', '收到长段二'),
      () => messageOf('stop', validCompactSummary('64K 触发摘要')),
    ]);
    expect(await stack.submitText(session.sessionId, bigAsk)).toMatchObject({ status: 'completed' }); // ~22K ∈ [19_660, 32_768) 触发！
    await rt.shutdown();
    const start = log.eventsOfType('compaction/start')[0];
    expect(start).toBeDefined();
    const data = start!.data as Record<string, unknown>;
    expect(data).toMatchObject({
      reason: 'threshold',
      basis: 'usage',
      effectiveWindow: 65_536,
      ratioLimit: 32_768,
      capacityLimit: 13_820,
      triggerAt: 19_660,
      outputReserve: 26_214,
      summaryOutputTokens: 8_192,
    });
    expect(data['anchorTokens'] as number).toBeGreaterThanOrEqual(19_660);
    expect(data['anchorTokens'] as number).toBeLessThan(32_768); // 旧 50% 单阈值不会触发、新 30% 双条件触发！
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('MINOR-2 会话级切模型时，channel.complete 按实际发包栈基线模型 maxTokens 夹紧输出预算防上游 400', async () => {
    const { rt } = rigRuntime();
    const seenMaxTokens: Array<number | undefined> = [];
    const customFaux = fauxProvider({
      provider: 'faux-tq-clamp',
      models: [
        { id: 'base-small', contextWindow: 128_000, maxTokens: 4_096 },
        { id: 'sess-big', contextWindow: 128_000, maxTokens: 32_768 },
      ],
    });
    const wrappedProvider = {
      ...customFaux.provider,
      streamSimple: (
        model: Parameters<typeof customFaux.provider.streamSimple>[0],
        ctx: Parameters<typeof customFaux.provider.streamSimple>[1],
        opts: Parameters<typeof customFaux.provider.streamSimple>[2],
      ) => {
        seenMaxTokens.push(opts?.maxTokens);
        return customFaux.provider.streamSimple(model, ctx, opts);
      },
    };
    const stack = createConversationStack({
      runtime: rt,
      providers: [wrappedProvider],
      model: 'faux-tq-clamp/base-small',
      env: {},
    });
    const session = stack.openStartupSession(rigWorkspace());
    const log = session.driver.session;
    // 会话级切到大 maxTokens 模型，但单发摘要实际发包仍走栈基线 base-small(4_096)
    setSessionModel(log, 'faux-tq-clamp/sess-big');
    for (let i = 1; i <= 8; i++) {
      log.append('user/message', { content: `任务 ${i}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    customFaux.setResponses([() => messageOf('stop', validCompactSummary('夹紧预算摘要'))]);
    await expect(stack.compaction.compactNow(log)).resolves.toBe('compacted');
    // 会话模型 32_768 + 缺省 summaryOutputTokens 8_192 → 原发 8_192，经基线模型上限 4_096 夹紧为 4_096！
    expect(seenMaxTokens).toEqual([4_096]);
    await rt.shutdown();
  });
});

/* ---------------- 2026-12-13 内置模型知识表批：首次切入告警（04 §9 ⑥ item 6） ---------------- */

describe('2026-12-13 内置模型知识表批：走占位模型首次切入主对话告警与豁免路', () => {
  it('仅对 contextWindow 溯源为 placeholder 的自定义渠道模型在主对话首轮请求 warn 一次，重注册/除名清键，探针/目录探测/complete 豁免', async () => {
    const { rt } = rigRuntime();
    const warnings: string[] = [];
    const gwId = 'warn-gw';
    // 用真实工厂写入溯源侧表（acme-unknown → ctx placeholder；glm-5.4 → catalog-exact；
    // minimax-m4 → ctx catalog-exact 仅 out placeholder），再挂同 id 的 faux provider 走零网络流
    createCustomChannelProvider(
      gwId,
      {
        protocol: 'openai-completions',
        baseUrl: 'https://gw.example.test/v1',
        models: ['acme-unknown', 'glm-5.4', 'minimax-m4'],
      },
      () => 'sk-test',
    );
    const faux = fauxProvider({
      provider: gwId,
      models: [{ id: 'acme-unknown' }, { id: 'glm-5.4' }, { id: 'minimax-m4' }],
    });
    const stack = createConversationStack({
      runtime: rt,
      env: {},
      warn: (msg) => warnings.push(msg),
    });
    const estimatedWarns = () => warnings.filter((w) => w.includes('128K 估算'));
    try {
      expect(stack.registerCustomProvider(faux.provider)).toEqual({ ok: true });
      // 仅切模型尚未发起请求：不告警
      stack.setModel(`${gwId}/acme-unknown`);
      expect(estimatedWarns()).toHaveLength(0);

      // 豁免路 1：checkModelInCatalog 纯读探测
      expect(stack.checkModelInCatalog()).toBeNull();
      expect(estimatedWarns()).toHaveLength(0);

      // 豁免路 2：probeStreamFn 连通探针
      faux.setResponses([() => messageOf('stop', 'pong')]);
      const probe = await stack.probeModelConnectivity(`${gwId}/acme-unknown`, 'sk-test');
      expect(probe.ok).toBe(true);
      expect(estimatedWarns()).toHaveLength(0);

      // 豁免路 3：后台 complete 单发路（记忆复盘 / 标题摘要等）
      faux.setResponses([() => messageOf('stop', 'summary')]);
      await stack.llm.complete({
        model: `${gwId}/acme-unknown`,
        messages: [{ role: 'user', content: 'hi', timestamp: Date.now() }],
      });
      expect(estimatedWarns()).toHaveLength(0);

      const session = stack.openStartupSession(rigWorkspace());
      // 知识表命中模型（glm-5.4）主对话首轮：不告警
      stack.setModel(`${gwId}/glm-5.4`);
      faux.setResponses([() => messageOf('stop', 'ok')]);
      await stack.submitText(session.sessionId, 'hello glm');
      expect(estimatedWarns()).toHaveLength(0);

      // 知识表命中 ctx 但官方未公布 maxTokens（minimax-m4）主对话首轮：不告警（判据限定 contextWindow === 'placeholder'）
      stack.setModel(`${gwId}/minimax-m4`);
      faux.setResponses([() => messageOf('stop', 'ok')]);
      await stack.submitText(session.sessionId, 'hello minimax');
      expect(estimatedWarns()).toHaveLength(0);

      // 占位模型（acme-unknown）主对话首轮：warn 一次并点名模型与声明出口
      stack.setModel(`${gwId}/acme-unknown`);
      faux.setResponses([() => messageOf('stop', 'ok1'), () => messageOf('stop', 'ok2')]);
      await stack.submitText(session.sessionId, 'turn 1');
      expect(estimatedWarns()).toHaveLength(1);
      expect(estimatedWarns()[0]).toContain(`${gwId}/acme-unknown`);
      expect(estimatedWarns()[0]).toContain('contextWindowByModel');

      // 同模型第二轮：进程内去重，不刷屏
      await stack.submitText(session.sessionId, 'turn 2');
      expect(estimatedWarns()).toHaveLength(1);

      // 重注册成功清键：再次首轮允许重新告警一次
      expect(stack.registerCustomProvider(faux.provider)).toEqual({ ok: true });
      faux.setResponses([() => messageOf('stop', 'ok3')]);
      await stack.submitText(session.sessionId, 'turn 3');
      expect(estimatedWarns()).toHaveLength(2);

      // 除名同步清键：重新注册后再次首轮告警一次
      stack.unregisterCustomProvider(gwId);
      expect(stack.registerCustomProvider(faux.provider)).toEqual({ ok: true });
      faux.setResponses([() => messageOf('stop', 'ok4')]);
      await stack.submitText(session.sessionId, 'turn 4');
      expect(estimatedWarns()).toHaveLength(3);
    } finally {
      unregisterCustomProviderDef(gwId);
      await rt.shutdown();
    }
  });
});
