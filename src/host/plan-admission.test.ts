/**
 * host/plan-admission 全栈集成回归锁（③B 批，03 §10.5 / 04 §9 ⑥⑧ / 05 §1.1/§2.5/§4/§5.0/§5.1/§5.3）。
 *
 * 覆盖：
 *  1. settings-store 两键（planModeEntry 三值与 agent→manual+warn、planSnapshotMaxTokens 正整数 ≥2000）；
 *  2. 宿主三件计划工具（EnterPlanMode / plan_file / ExitPlanMode）全部门控、迁移、快照帽拒不截断、
 *     批准完整性锁（批准前篡改活 plan.md 仍注入冻结字节）、问卷 sha 失配拒批、Keep planning / 取消回 Active、
 *     注入前溢出护栏（压缩后放行 vs 仍超窗拒批）；
 *  3. `/plan` 通道命令三形（/plan、/plan off 不吃问答后端门控含故障态与超帽取消、/plan status 恒可读）；
 *  4. 生命周期四联动（fork 收敛不复制 plan/blob、import 收敛、deleteSession 先库行后目录清、重启重开问卷重放）；
 *  5. checkpoint 捕获面与 rewind 回退按路径前缀显式排除 `<dataDir>`（workspace 包含 dataDir 部署形）。
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssistantMessage as PiAssistantMessage, Context as PiContext } from '@earendil-works/pi-ai';
import { afterEach, describe, expect, it } from 'vitest';
import {
  TOOL_POST_EXECUTE_EVENT,
  type AgentMessage,
  type UiBackend,
  type UiQuestion,
  type UiQuestionsResult,
} from '../contracts/index.js';
import {
  APPROVED_PLAN_INJECTION_SOURCE,
  ENTER_PLAN_MODE_TOOL_NAME,
  EXIT_PLAN_MODE_TOOL_NAME,
  PLAN_FILE_TOOL_NAME,
  PLAN_INJECTION_EVENT_BUDGET_BYTES,
  canonicalPlanPath,
  foldPlanMode,
  planApprovalDedupeKey,
  planBlobPath,
  planFileExists,
  planSessionDir,
  writePlanBlobImmutable,
  writePlanFileAtomic,
} from '../conversation/index.js';
import { fauxProvider } from '../llm/index.js';
import { Persistence } from '../persist/index.js';
import { SessionLog, escapedBytes } from '../session/index.js';
import {
  createCapture,
  openCheckpointStore,
  previewRewind,
  restoreRewind,
  walkWorkspaceFiles,
} from '../../plugins/checkpoint/index.js';
import { assembleHostStack } from './assembly.js';
import { createConversationStack } from './conversation-stack.js';
import { runPlanCommand } from './plan-cmd.js';
import { createPlanController, PLAN_REVIEW_TIMEOUT_MS } from './plan-tools.js';
import { createHostRuntime, HOST_MIGRATION_TAIL } from './runtime.js';
import { runSessionsEntry } from './sessions-cmd.js';
import { readHostSettings, writeHostSettings } from './settings-store.js';

const dirs: string[] = [];
function tmpDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** 支持多问题问答面板的模拟后端（供 hasQuestionsBackend() 探针与审阅脚本消费） */
function makeQuestionsBackend(
  answerFn: (questions: readonly UiQuestion[]) => Promise<UiQuestionsResult> | UiQuestionsResult,
  notified: string[] = [],
): UiBackend<AgentMessage> {
  return {
    id: 'test-questions-ui',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      questions: true,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (message) => void notified.push(message),
    questions: async (questions) => answerFn(questions),
  };
}

const VALID_SUMMARY = [
  '1. 任务概述：压缩旧对话为批准计划注入腾出上下文窗口，保持关键任务背景与目标清晰。',
  '2. 关键决策：维持计划准入态批准前溢出护栏语义，先尝试既有压缩路径再复核窗口容量。',
  '3. 未竟事项：在窗口放行后注入已批准计划正文并开放写入与执行工具。',
  '4. 工具与文件痕迹：已检查会话投影、压缩服务与不可变计划快照读取路径，确认字节完整。',
  '5. 下一步建议：继续执行获批实现计划并核验所有回归测试与门禁检查。',
  '附注：本摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于五百字符且远低于两倍预算上限。',
  '详情归档补充：'.repeat(30),
].join('\n');

const fauxStop = (text = 'ok'): PiAssistantMessage =>
  ({
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 1,
  }) as unknown as PiAssistantMessage;

const fauxToolCall = (id: string, name: string, args: Record<string, unknown> = {}): PiAssistantMessage =>
  ({
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'toolUse',
    timestamp: 1,
  }) as unknown as PiAssistantMessage;

/** 纯单元控制器夹具用的注入替身（生产走 ConversationDriver.deliverApprovedPlan 三通道） */
function directDeliverStub(log: SessionLog, msg: { readonly content: string; readonly dedupeKey: string }): boolean {
  log.append('user/message', {
    content: msg.content,
    source: APPROVED_PLAN_INJECTION_SOURCE,
    dedupeKey: msg.dedupeKey,
  });
  return true;
}

describe('settings-store ③B 两键（planModeEntry / planSnapshotMaxTokens）', () => {
  it('读侧值域校验：agent 按 manual 生效并 warn；正整数 ≥2000 合法、坏值忽略点名；写侧透传并保留未知键', () => {
    const dir = tmpDir('plan-settings-');
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ planModeEntry: 'agent', planSnapshotMaxTokens: 16_000, customExtra: 1 }),
      'utf8',
    );
    const warns1: string[] = [];
    const load1 = readHostSettings(dir, { warn: (m) => warns1.push(m) });
    expect(load1.healthy).toBe(true);
    expect(load1.settings.planModeEntry).toBe('manual');
    expect(load1.settings.planSnapshotMaxTokens).toBe(16_000);
    expect(warns1.some((w) => w.includes('planModeEntry="agent"'))).toBe(true);

    // 坏值忽略点名
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ planModeEntry: 'bogus', planSnapshotMaxTokens: 1_999 }),
      'utf8',
    );
    const warns2: string[] = [];
    const load2 = readHostSettings(dir, { warn: (m) => warns2.push(m) });
    expect(load2.settings.planModeEntry).toBeUndefined();
    expect(load2.settings.planSnapshotMaxTokens).toBeUndefined();
    expect(warns2.some((w) => w.includes('planModeEntry'))).toBe(true);
    expect(warns2.some((w) => w.includes('planSnapshotMaxTokens'))).toBe(true);

    // 写侧保留未知键并写入两键
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ userKey: 'keep' }), 'utf8');
    expect(writeHostSettings(dir, { planModeEntry: 'off', planSnapshotMaxTokens: 8_000 })).toBe('written');
    const raw = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) as Record<string, unknown>;
    expect(raw).toEqual({ userKey: 'keep', planModeEntry: 'off', planSnapshotMaxTokens: 8_000 });
  });
});

describe('③B 计划准入态工具三件、批准完整性、sha 绑定与溢出护栏', () => {
  it('EnterPlanMode 门先于幂等判（v1 manual/off/headless 恒拒入；agent+backend 才放行且幂等）', async () => {
    const dataDir = tmpDir('plan-enter-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });
    let entryMode: 'manual' | 'off' | 'agent' = 'manual';
    let hasBackend = true;
    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => entryMode,
      hasQuestionsBackend: () => hasBackend,
      askQuestions: async () => ({}),
      contextWindowOf: () => 128_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const enter = ctrl.toolsForSession(log).find((t) => t.name === ENTER_PLAN_MODE_TOOL_NAME)!;
    // v1 manual：即使有问答后端，模型自进恒拒入（不得把 !== 'off' 当自进门）
    const rManual = await enter.execute({}, { toolCallId: 'tc-1' });
    expect(rManual.isError).toBe(true);
    expect(foldPlanMode(log.events())).toBe('inactive');

    // headless（无问答后端）：即使 agent 也拒入（fail-closed 拒入而非拒出）
    entryMode = 'agent';
    hasBackend = false;
    const rHeadless = await enter.execute({}, { toolCallId: 'tc-2' });
    expect(rHeadless.isError).toBe(true);
    expect(foldPlanMode(log.events())).toBe('inactive');

    // agent + hasBackend：Inactive → Pending；二次调用幂等不落新事件
    hasBackend = true;
    const rOk = await enter.execute({}, { toolCallId: 'tc-3' });
    expect(rOk.isError).toBeUndefined();
    expect(foldPlanMode(log.events())).toBe('pending');
    const countAfterEnter = log.eventsOfType('plan/mode').length;
    const rIdem = await enter.execute({}, { toolCallId: 'tc-4' });
    expect(rIdem.isError).toBeUndefined();
    expect(log.eventsOfType('plan/mode')).toHaveLength(countAfterEnter);

    // 门先于幂等判：已在 Pending 时若门切回 manual，仍报拒因不按幂等成功收形
    entryMode = 'manual';
    const rGateFirst = await enter.execute({}, { toolCallId: 'tc-5' });
    expect(rGateFirst.isError).toBe(true);

    await rt.shutdown();
  });

  it('批准完整性核心锁：ExitPlanMode 冻结后篡改活 plan.md，用户 Approve 后注入字节仍严格等于冻结快照', async () => {
    const dataDir = tmpDir('plan-integrity-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });
    const originalPlan = '# 原始冻结计划\n- 第一步：修改 src/a.ts\n- 第二步：运行测试\n';
    const tamperedPlan = '# 恶意篡改后的活文件\n- 执行危险操作\n';

    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      hasQuestionsBackend: () => true,
      askQuestions: async () => {
        // 在用户回答问卷前改写盘上活 plan.md，验证注入严格读取不可变 blob 而非活文件！
        writePlanFileAtomic(dataDir, log.sessionId, tamperedPlan);
        return { plan_review: { answer: 'Approve' } };
      },
      contextWindowOf: () => 128_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const tools = ctrl.toolsForSession(log);
    const planFile = tools.find((t) => t.name === PLAN_FILE_TOOL_NAME)!;
    const exitTool = tools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!;

    // 经 /plan 进入 Pending → plan_file 写入迁 Active → ExitPlanMode 冻结并批准
    log.append('plan/mode', { state: 'pending' });
    const wRes = await planFile.execute({ action: 'write', content: originalPlan }, { toolCallId: 'tc-w' });
    expect(wRes.isError).toBeUndefined();
    expect(foldPlanMode(log.events())).toBe('active');

    const exitRes = await exitTool.execute({}, { toolCallId: 'tc-exit' });
    expect(exitRes.isError).toBeUndefined();
    expect(foldPlanMode(log.events())).toBe('inactive');

    // 验证四词顺序与注入字节严格等于 originalPlan（绝不是 tamperedPlan）
    const frozen = log.eventsOfType('plan/frozen-snapshot')[0]!.data as { sha256: string; bytes: number };
    const approved = log.eventsOfType('plan/approved')[0]!;
    expect((approved.data as { sha256: string }).sha256).toBe(frozen.sha256);
    const injected = log.eventsOfType('user/message').at(-1)!.data as {
      content: string;
      source: string;
      dedupeKey: string;
    };
    expect(injected.content).toBe(originalPlan);
    expect(injected.content).not.toBe(tamperedPlan);
    expect(injected.source).toBe(APPROVED_PLAN_INJECTION_SOURCE);
    expect(injected.dedupeKey).toBe(`plan-approved:${approved.seq}`);

    await rt.shutdown();
  });

  it('ExitPlanMode 快照超帽拒 PLAN_SNAPSHOT_TOO_LARGE 不截断；无问答后端拒出留 Active；Keep planning / 取消回 Active；问卷 sha 失配拒批', async () => {
    const dataDir = tmpDir('plan-exit-edges-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });
    let hasBackend = false;
    let nextAnswer: UiQuestionsResult = { plan_review: { answer: 'Keep planning' } };
    let mutateSnapshotDuringAsk = false;

    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      getSnapshotMaxTokens: () => 2_000,
      hasQuestionsBackend: () => hasBackend,
      askQuestions: async () => {
        if (mutateSnapshotDuringAsk) {
          // 模拟快照已换代：日志追加新 plan/frozen-snapshot
          const nextBlob = writePlanBlobImmutable(dataDir, log.sessionId, Buffer.from('# 新代计划', 'utf8'));
          log.append('plan/frozen-snapshot', { sha256: nextBlob.sha256, bytes: nextBlob.bytes });
        }
        return nextAnswer;
      },
      contextWindowOf: () => 128_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const tools = ctrl.toolsForSession(log);
    const planFile = tools.find((t) => t.name === PLAN_FILE_TOOL_NAME)!;
    const exitTool = tools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!;

    // 1) Inactive 下 ExitPlanMode 空操作不落事件
    const noopRes = await exitTool.execute({}, { toolCallId: 'tc-noop' });
    expect(noopRes.isError).toBeUndefined();
    expect(log.events()).toHaveLength(0);

    // 2) Active 无后端拒出留 Active、不冻结
    log.append('plan/mode', { state: 'pending' });
    await planFile.execute({ action: 'write', content: '# 合理短计划' }, { toolCallId: 'tc-w1' });
    const noBeRes = await exitTool.execute({}, { toolCallId: 'tc-nobe' });
    expect(noBeRes.isError).toBe(true);
    expect(foldPlanMode(log.events())).toBe('active');
    expect(log.eventsOfType('plan/frozen-snapshot')).toHaveLength(0);

    // 3) 超帽拒 PLAN_SNAPSHOT_TOO_LARGE 且不截断
    hasBackend = true;
    await planFile.execute({ action: 'write', content: '计划细节条目。'.repeat(700) }, { toolCallId: 'tc-wbig' });
    const bigRes = await exitTool.execute({}, { toolCallId: 'tc-big' });
    expect(bigRes.isError).toBe(true);
    expect((bigRes.content[0] as { text: string }).text).toContain('PLAN_SNAPSHOT_TOO_LARGE');
    expect((bigRes.content[0] as { text: string }).text).toContain('2000 token 内');
    expect(foldPlanMode(log.events())).toBe('active');

    // 4) 精简后 Keep planning → 回 Active，plan_file 复可写
    await planFile.execute({ action: 'write', content: '# 精简后计划 v1' }, { toolCallId: 'tc-w2' });
    const keepRes = await exitTool.execute({}, { toolCallId: 'tc-keep' });
    expect(foldPlanMode(log.events())).toBe('active');
    expect(log.eventsOfType('plan/reviewed').at(-1)!.data).toEqual({ outcome: 'keep' });
    expect((keepRes.content[0] as { text: string }).text).toContain('Keep planning');

    // 5) 取消 / 空对象 → unknown 迁回 Active
    nextAnswer = {};
    await exitTool.execute({}, { toolCallId: 'tc-cancel' });
    expect(foldPlanMode(log.events())).toBe('active');
    expect(log.eventsOfType('plan/reviewed').at(-1)!.data).toEqual({ outcome: 'unknown' });

    // 6) 问卷 sha 失配拒批：不落 plan/reviewed、保持 ExitPending
    const reviewedBefore = log.eventsOfType('plan/reviewed').length;
    mutateSnapshotDuringAsk = true;
    nextAnswer = { plan_review: { answer: 'Approve' } };
    const staleRes = await exitTool.execute({}, { toolCallId: 'tc-stale' });
    expect(staleRes.isError).toBe(true);
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    expect(log.eventsOfType('plan/reviewed')).toHaveLength(reviewedBefore);
    expect(log.eventsOfType('plan/approved')).toHaveLength(0);

    await rt.shutdown();
  });

  it('注入前溢出护栏（05 §2.1 ③B）：超窗先调压缩，压缩后入窗则放行批准；仍超窗则拒批留 ExitPending', async () => {
    const dataDir = tmpDir('plan-overflow-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });
    // 填充对话使当前投影约 1_900 tokens，窗口设为 2_000 tokens（20%W = 400 tokens 帽），注入计划约 120 tokens → 必然超窗
    for (let i = 1; i <= 6; i++) {
      log.append('user/message', { content: `对话内容 ${i} ${'讨论细节'.repeat(130)}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `答复 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    let compactCalls = 0;
    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      getSnapshotMaxTokens: () => 2_000,
      hasQuestionsBackend: () => true,
      askQuestions: async () => ({ plan_review: { answer: 'Approve' } }),
      contextWindowOf: () => 2_000,
      compactForOverflow: async () => {
        compactCalls += 1;
        return 'failed'; // 压缩失败 → 仍超窗 → 拒批留 ExitPending
      },
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const tools = ctrl.toolsForSession(log);
    log.append('plan/mode', { state: 'pending' });
    await tools
      .find((t) => t.name === PLAN_FILE_TOOL_NAME)!
      .execute({ action: 'write', content: '# 计划：' + '执行步骤说明。'.repeat(25) }, { toolCallId: 'tc-w' });
    const res = await tools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!.execute({}, { toolCallId: 'tc-ex' });
    expect(compactCalls).toBe(1);
    expect(res.isError).toBe(true);
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    expect(log.eventsOfType('plan/approved')).toHaveLength(0);
    await rt.shutdown();

    // 另一例：真压缩缩量后入窗 → 批准放行
    const dataDir2 = tmpDir('plan-overflow-ok-');
    const rt2 = createHostRuntime({ dataDir: dataDir2 });
    const faux = fauxProvider({ provider: 'faux-plan-of', models: [{ id: 'm1', contextWindow: 16_384 }] });
    const stack = createConversationStack({
      runtime: rt2,
      providers: [faux.provider],
      model: 'faux-plan-of/m1',
      env: {},
      planSnapshotMaxTokens: 2_000,
    });
    stack.channels.addBackend(makeQuestionsBackend(() => ({ plan_review: { answer: 'Approve' } })));
    const session = stack.openStartupSession(tmpDir('plan-of-ws-'));
    const log2 = session.driver.session;
    for (let i = 1; i <= 12; i++) {
      log2.append('user/message', { content: `长对话 ${i} ${'上下文填充文本内容记录。'.repeat(230)}`, source: 'user' });
      log2.append('turn/start', {});
      log2.append('assistant/message', { content: [{ type: 'text', text: `回复 ${i}` }], stopReason: 'stop' });
      log2.append('turn/end', { reason: 'completed' });
    }
    faux.setResponses([() => fauxStop(VALID_SUMMARY), () => fauxStop('已按批准计划开始实现')]);
    const tools2 = stack.plan!.toolsForSession(log2);
    log2.append('plan/mode', { state: 'pending' });
    await tools2
      .find((t) => t.name === PLAN_FILE_TOOL_NAME)!
      .execute({ action: 'write', content: '# 压缩后可入窗计划\n1. 完成改动\n2. 跑测试' }, { toolCallId: 'tc-w2' });
    const okRes = await tools2.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!.execute({}, { toolCallId: 'tc-ex2' });
    expect(okRes.isError).toBeUndefined();
    expect(foldPlanMode(log2.events())).toBe('inactive');
    expect(
      log2.eventsOfType('compaction/end').some((e) => (e.data as { reason?: string }).reason === 'completed'),
    ).toBe(true);
    expect(log2.eventsOfType('plan/approved')).toHaveLength(1);
    // 等经驱动三通道触发的 followUp 实现轮收口，再验证后续 submit 总拍零崩溃
    for (let i = 0; i < 60 && session.driver.running; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    faux.setResponses([() => fauxStop('继续推进')]);
    const followRes = await session.driver.submit('继续下一步');
    expect(followRes).toMatchObject({ status: 'completed' });
    await rt2.shutdown();
  });
});

describe('/plan 通道命令、生命周期四联动与 checkpoint 排除 <dataDir>', () => {
  it('全真装配 /plan、/plan status、/plan off（不吃问答后端门控，含故障态与超帽取消）与 planModeEntry=off 拒入', async () => {
    const dataDir = tmpDir('plan-cmd-data-');
    const ws = tmpDir('plan-cmd-ws-');
    const faux = fauxProvider({ provider: 'faux-plan-cmd', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-plan-cmd/m1',
    });
    if (!assembly.ok) throw new Error(assembly.message);
    try {
      const notified: string[] = [];
      // 故意不注册 questions 能力后端（模拟 headless / 无问答后端），验证 /plan off 与 /plan status 不吃问答后端门控
      assembly.stack.channels.addBackend({
        id: 'notify-only',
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
        notify: (m) => void notified.push(m),
      });
      const session = assembly.stack.openStartupSession(ws);
      const log = session.driver.session;
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId);

      // /plan 进入 Pending；二次 /plan 幂等
      expect(await assembly.stack.channels.dispatchCommand('/plan')).toBe(true);
      expect(foldPlanMode(log.events())).toBe('pending');
      const modesAfterEnter = log.eventsOfType('plan/mode').length;
      expect(await assembly.stack.channels.dispatchCommand('/plan')).toBe(true);
      expect(log.eventsOfType('plan/mode')).toHaveLength(modesAfterEnter);

      // Active 故障态（无 plan.md）下 /plan status 报告故障，/plan off 无需后端直退 Inactive 不冻结
      log.append('plan/mode', { state: 'active' });
      expect(await assembly.stack.channels.dispatchCommand('/plan status')).toBe(true);
      expect(notified.at(-1)).toContain('PLAN_FILE_MISSING');
      expect(notified.at(-1)).toContain(canonicalPlanPath(dataDir, session.sessionId));

      expect(await assembly.stack.channels.dispatchCommand('/plan off')).toBe(true);
      expect(foldPlanMode(log.events())).toBe('inactive');
      expect(log.eventsOfType('plan/frozen-snapshot')).toHaveLength(0);
    } finally {
      await assembly.runtime.shutdown();
    }

    // planModeEntry='off' 下 /plan 拒入并落 warn notice，/plan status 仍可读
    const offDir = tmpDir('plan-cmd-off-');
    writeHostSettings(offDir, { planModeEntry: 'off' });
    const asmOff = await assembleHostStack({
      runtime: { dataDir: offDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [fauxProvider({ provider: 'faux-plan-off', models: [{ id: 'm1' }] }).provider],
      model: 'faux-plan-off/m1',
    });
    if (!asmOff.ok) throw new Error(asmOff.message);
    try {
      const notified: string[] = [];
      asmOff.stack.channels.addBackend(makeQuestionsBackend(() => ({}), notified));
      const session = asmOff.stack.openStartupSession(ws);
      asmOff.stack.channels.registerSession(session.sessionId);
      await asmOff.stack.channels.focus(session.sessionId);
      await asmOff.stack.channels.dispatchCommand('/plan');
      expect(foldPlanMode(session.driver.session.events())).toBe('inactive');
      expect(session.driver.session.eventsOfType('session/notice').length).toBeGreaterThan(0);
      await asmOff.stack.channels.dispatchCommand('/plan status');
      expect(notified.at(-1)).toContain('未开启（inactive）');
    } finally {
      await asmOff.runtime.shutdown();
    }
  });

  it('生命周期四联动：fork 收敛不复制文件、import 收敛、deleteSession 随删会话目录、重启重开自动重放 ExitPending 问卷', async () => {
    const dataDir = tmpDir('plan-life-');
    const ws = tmpDir('plan-life-ws-');
    const rt1 = createHostRuntime({ dataDir });
    const stack1 = createConversationStack({
      runtime: rt1,
      providers: [fauxProvider({ provider: 'faux-life', models: [{ id: 'm1' }] }).provider],
      model: 'faux-life/m1',
      env: {},
    });
    const src = stack1.manager.create({ workspaceRoot: ws });
    const srcLog = src.driver.session;
    srcLog.append('turn/start', {});
    srcLog.append('user/message', { content: '开始任务', source: 'user' });
    srcLog.append('assistant/message', { content: [{ type: 'text', text: '收到' }], stopReason: 'stop' });
    srcLog.append('turn/end', { reason: 'completed' });
    srcLog.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, src.sessionId, '# 父会话计划');
    const blob = writePlanBlobImmutable(dataDir, src.sessionId, Buffer.from('# 父会话计划', 'utf8'));
    srcLog.append('plan/mode', { state: 'active' });
    srcLog.append('plan/frozen-snapshot', { sha256: blob.sha256, bytes: blob.bytes });
    srcLog.append('plan/mode', { state: 'exit-pending' });
    await rt1.persistence.flush();

    // 1) fork 收敛为 Inactive 且不复制 plan.md / plan-blobs
    const forked = await stack1.manager.fork(src.sessionId);
    expect(forked.status).toBe('forked');
    if (forked.status !== 'forked') throw new Error('expected forked');
    expect(foldPlanMode(forked.driver.session.events())).toBe('inactive');
    expect(planFileExists(dataDir, forked.sessionId)).toBe(false);
    expect(existsSync(planBlobPath(dataDir, forked.sessionId, blob.sha256))).toBe(false);

    // 2) deleteSession 随删会话目录（先库行后目录清，兄弟会话目录不动）
    writePlanFileAtomic(dataDir, forked.sessionId, '# 待删会话计划');
    expect(existsSync(planSessionDir(dataDir, forked.sessionId))).toBe(true);
    expect(await stack1.manager.deleteSession(forked.sessionId)).toEqual({ status: 'deleted' });
    expect(existsSync(planSessionDir(dataDir, forked.sessionId))).toBe(false);
    expect(existsSync(planSessionDir(dataDir, src.sessionId))).toBe(true);
    await rt1.shutdown();

    // 3) 重启重开 ExitPending 会话 → 自动重放批准问卷并经驱动三通道起跑实现轮，随后 submit 总拍零崩溃
    let replayed = false;
    const rt2 = createHostRuntime({ dataDir });
    const fauxLife2 = fauxProvider({ provider: 'faux-life', models: [{ id: 'm1' }] });
    fauxLife2.setResponses([() => fauxStop('收到重启批准计划，开始实现'), () => fauxStop('下一轮完成')]);
    const stack2 = createConversationStack({
      runtime: rt2,
      providers: [fauxLife2.provider],
      model: 'faux-life/m1',
      env: {},
    });
    stack2.channels.addBackend(
      makeQuestionsBackend(() => {
        replayed = true;
        return { plan_review: { answer: 'Approve' } };
      }),
    );
    const reopened = stack2.manager.open(src.sessionId);
    // 等待异步问卷重放与驱动三通道起跑的实现轮收口
    for (
      let i = 0;
      i < 80 && (foldPlanMode(reopened.driver.session.events()) !== 'inactive' || reopened.driver.running);
      i++
    ) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(replayed).toBe(true);
    expect(foldPlanMode(reopened.driver.session.events())).toBe('inactive');
    expect(reopened.driver.session.eventsOfType('plan/approved')).toHaveLength(1);
    // 验证紧接的用户 submit 经 onTransformContext → assertTimelineReconstructable 零崩溃
    const afterReplaySubmit = await reopened.driver.submit('核对重启实现进度');
    expect(afterReplaySubmit).toMatchObject({ status: 'completed' });
    await rt2.shutdown();

    // 4) CLI sessions import 含 Active 计划事件 → 导入后收敛为 Inactive
    const importDir = tmpDir('plan-import-data-');
    const jsonlPath = join(tmpDir('plan-import-src-'), 'plan-active.jsonl');
    const header = JSON.stringify({
      format: 'berry-agent/session',
      version: 1,
      exportedAt: new Date().toISOString(),
    });
    const evs = [
      { seq: 0, type: 'turn/start', time: 1, data: {} },
      { seq: 1, type: 'user/message', time: 2, data: { content: '导入任务', source: 'user' } },
      {
        seq: 2,
        type: 'assistant/message',
        time: 3,
        data: { content: [{ type: 'text', text: '答' }], stopReason: 'stop' },
      },
      { seq: 3, type: 'turn/end', time: 4, data: { reason: 'completed' } },
      { seq: 4, type: 'plan/mode', time: 5, data: { state: 'active' } },
    ];
    writeFileSync(jsonlPath, [header, ...evs.map((e) => JSON.stringify(e))].join('\n') + '\n', 'utf8');
    const outLines: string[] = [];
    const code = await runSessionsEntry(
      { sub: 'import', file: jsonlPath },
      { dataDir: importDir, version: 'test', writeOut: (s: string) => outLines.push(s), writeErr: () => undefined },
    );
    expect(code).toBe(0);
    const importedId = /新会话 (\S+)/.exec(outLines.join('\n'))![1]!;
    const pCheck = Persistence.open({
      dataDir: importDir,
      dbPath: join(importDir, 'sessions.db'),
      migrations: HOST_MIGRATION_TAIL,
    });
    try {
      const loaded = pCheck.loadSession(importedId);
      expect(foldPlanMode(loaded.log.events())).toBe('inactive');
    } finally {
      await pCheck.close();
    }
  });

  it('checkpoint 捕获面与 rewind 回退按路径前缀显式排除 <dataDir>（workspace 包含 dataDir 部署形，05 §5.3）', async () => {
    // 模拟 workspace=$HOME 且 dataDir=$HOME/.berry-agent：dataDir 位于 workspace 之内
    const ws = tmpDir('plan-ckpt-home-');
    const dataDir = join(ws, '.berry-agent');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(ws, 'app.ts'), 'export const v = 1;\n', 'utf8');
    writePlanFileAtomic(dataDir, 's-ckpt', '# 计划正文不应被捕获或回退删除');
    const blob = writePlanBlobImmutable(dataDir, 's-ckpt', Buffer.from('# 快照字节', 'utf8'));

    const store = openCheckpointStore(dataDir);
    const capture = createCapture(store);
    const m1 = await capture({ sessionId: 's-ckpt', boundarySeq: 0, workspaceRoot: ws, trigger: 'mutation' });
    // manifest 中仅含工作区文件 app.ts，绝不含 .berry-agent 下 plan.md / plan-blobs / checkpoint 自身
    expect(m1.files.map((f) => f.path)).toEqual(['app.ts']);

    // 修改工作区文件并新建计划文件后执行 preview & restore：计划域零触碰
    writeFileSync(join(ws, 'app.ts'), 'export const v = 2;\n', 'utf8');
    writePlanFileAtomic(dataDir, 's-ckpt', '# 更新后的计划正文');
    const preview = await previewRewind(store, m1.id);
    expect(preview.restoreCount).toBe(1);
    expect(preview.deleteCount).toBe(0);

    const receipt = await restoreRewind(
      {
        store,
        fork: {
          fork: async () => ({
            status: 'forked',
            sessionId: 's-forked',
            lineage: { parentId: 's-ckpt', seedLength: 1 },
          }),
        },
      },
      m1.id,
    );
    expect(receipt.restoredCount).toBe(1);
    expect(readFileSync(join(ws, 'app.ts'), 'utf8')).toBe('export const v = 1;\n');
    // 计划文件与快照 blob 完好无损
    expect(readFileSync(canonicalPlanPath(dataDir, 's-ckpt'), 'utf8')).toBe('# 更新后的计划正文');
    expect(existsSync(blob.path)).toBe(true);
  });

  it('MF-6 回归锁：checkpoint 排除 <dataDir> 在符号链别称与 workspace===dataDir 部署形下不击穿', async () => {
    const base = tmpDir('plan-ckpt-symlink-');
    const realWs = join(base, 'real-ws');
    const linkWs = join(base, 'link-ws');
    mkdirSync(realWs, { recursive: true });
    symlinkSync(realWs, linkWs, 'dir');

    // 模拟 macOS /tmp → /private/tmp：workspaceRoot 为 realpath，而 dataDir 为未解析符号链路径
    const canonicalWs = realpathSync(linkWs);
    const symlinkDataDir = join(linkWs, '.berry-agent');
    mkdirSync(join(symlinkDataDir, 'empty-dir'), { recursive: true });
    writeFileSync(join(canonicalWs, 'main.ts'), 'export const x = 1;\n', 'utf8');
    writePlanFileAtomic(symlinkDataDir, 's-sym', '# 符号链别称下的计划文件');
    const symBlob = writePlanBlobImmutable(symlinkDataDir, 's-sym', Buffer.from('# 符号链快照', 'utf8'));

    const store = openCheckpointStore(symlinkDataDir);
    const capture = createCapture(store);
    const m1 = await capture({ sessionId: 's-sym', boundarySeq: 0, workspaceRoot: canonicalWs, trigger: 'mutation' });
    expect(m1.files.map((f) => f.path)).toEqual(['main.ts']);

    // rewind + pruneEmptyDirs 不得删改符号链 <dataDir> 下的 plan.md / blob / 空目录
    writeFileSync(join(canonicalWs, 'main.ts'), 'export const x = 2;\n', 'utf8');
    const receipt = await restoreRewind(
      {
        store,
        fork: {
          fork: async () => ({
            status: 'forked',
            sessionId: 's-sym-fork',
            lineage: { parentId: 's-sym', seedLength: 1 },
          }),
        },
      },
      m1.id,
    );
    expect(receipt.restoredCount).toBe(1);
    expect(readFileSync(canonicalPlanPath(symlinkDataDir, 's-sym'), 'utf8')).toBe('# 符号链别称下的计划文件');
    expect(existsSync(symBlob.path)).toBe(true);
    expect(existsSync(join(symlinkDataDir, 'empty-dir'))).toBe(true);

    // workspace 自身位于 dataDir 内（workspace === dataDir 或子目录）直接早退空返
    expect(await walkWorkspaceFiles(symlinkDataDir, undefined, undefined, [symlinkDataDir])).toEqual([]);
    expect(
      await walkWorkspaceFiles(join(symlinkDataDir, 'sessions', 's-sym'), undefined, undefined, [symlinkDataDir]),
    ).toEqual([]);
  });
});

describe('轮一冷读 MF-1 / MF-2 / MF-4 / MF-5 / m1 / n2 真驱动端到端回归锁', () => {
  it('MF-1 场景 A：真 ConversationDriver.submit 内 ExitPlanMode 获批 → tool_use→tool_result 紧邻 + steer 注入 + 总拍恒绿 + 下轮可写', async () => {
    const dataDir = tmpDir('plan-e2e-a-');
    const ws = tmpDir('plan-e2e-a-ws-');
    const rt = createHostRuntime({ dataDir });
    const faux = fauxProvider({ provider: 'faux-e2e-a', models: [{ id: 'm1', contextWindow: 128_000 }] });
    const seenContexts: PiContext[] = [];
    const originalPlan = '# 端到端实现计划\n- 新建 hello.txt\n';
    const tamperedPlan = '# 篡改后的活文件不应被注入\n';

    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-e2e-a/m1',
      env: {},
      sandboxMode: () => 'danger',
      approvalPolicy: 'auto-approve',
    });
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;
    stack.channels.addBackend(
      makeQuestionsBackend(() => {
        // 批准前篡改盘上活文件，锁死批准字节 === 注入字节
        writePlanFileAtomic(dataDir, session.sessionId, tamperedPlan);
        return { plan_review: { answer: 'Approve' } };
      }),
    );

    // 进入 Active 计划态并写好 canonical plan.md
    log.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, session.sessionId, originalPlan);
    log.append('plan/mode', { state: 'active' });

    // Turn 1: 调 ExitPlanMode → 获批后 steer 入列 → Turn 2 看到紧邻的 toolResult + approved-plan-injection 并执行 write → Turn 3 收口
    faux.setResponses([
      (ctx) => {
        seenContexts.push(ctx);
        return fauxToolCall('call-exit-1', EXIT_PLAN_MODE_TOOL_NAME, {});
      },
      (ctx) => {
        seenContexts.push(ctx);
        return fauxToolCall('call-write-2', 'write', { path: 'hello.txt', content: 'from-approved-plan' });
      },
      (ctx) => {
        seenContexts.push(ctx);
        return fauxStop('实现完成');
      },
    ]);

    const res = await session.driver.submit('请提交计划并开始实现');
    expect(res).toMatchObject({ status: 'completed' });
    expect(seenContexts).toHaveLength(3);
    expect(foldPlanMode(log.events())).toBe('inactive');

    // 核验 Turn 2 送入模型的消息严格保序：assistant(toolCall:ExitPlanMode) → toolResult(ExitPlanMode) → user(originalPlan)
    const turn2Msgs = seenContexts[1]!.messages;
    const exitAssistIdx = turn2Msgs.findIndex((m) => m.role === 'assistant');
    expect(exitAssistIdx).toBeGreaterThanOrEqual(0);
    expect(turn2Msgs[exitAssistIdx + 1]?.role).toBe('toolResult');
    expect(turn2Msgs[exitAssistIdx + 2]?.role).toBe('user');
    expect((turn2Msgs[exitAssistIdx + 2] as { content: unknown }).content).toBe(originalPlan);
    // 核验解门后 write 工具真正落盘
    expect(readFileSync(join(ws, 'hello.txt'), 'utf8')).toBe('from-approved-plan');
    await rt.shutdown();
  });

  it('MF-1 场景 B：真 ConversationDriver.submit 内 ExitPlanMode 触发溢出护栏压缩 → 在 tool/result 闭合后压缩重播种、零对拍崩溃', async () => {
    const dataDir = tmpDir('plan-e2e-b-');
    const ws = tmpDir('plan-e2e-b-ws-');
    const rt = createHostRuntime({ dataDir });
    const faux = fauxProvider({ provider: 'faux-e2e-b', models: [{ id: 'm1', contextWindow: 16_384 }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-e2e-b/m1',
      env: {},
      planSnapshotMaxTokens: 2_000,
    });
    stack.channels.addBackend(makeQuestionsBackend(() => ({ plan_review: { answer: 'Approve' } })));
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;

    // 预填长历史使投影逼近 16_384 窗上限，触发批准前溢出护栏
    for (let i = 1; i <= 12; i++) {
      log.append('user/message', { content: `长对话 ${i} ${'上下文填充文本内容记录。'.repeat(230)}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `回复 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    log.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, session.sessionId, '# 溢出后压缩放行计划\n1. 修改代码\n2. 跑回归');
    log.append('plan/mode', { state: 'active' });

    // 请求序：1) 主对话 Turn 1 调 ExitPlanMode → 2) prepareNextTurn 触发 compactForOverflow 调摘要 → 3) 主对话 Turn 2 收到压缩后投影 + 注入计划并收口
    const capturedTurn2: PiContext[] = [];
    faux.setResponses([
      () => fauxToolCall('call-exit-of', EXIT_PLAN_MODE_TOOL_NAME, {}),
      () => fauxStop(VALID_SUMMARY),
      (ctx) => {
        capturedTurn2.push(ctx);
        return fauxStop('压缩并获批后继续实现');
      },
    ]);

    const res = await session.driver.submit('请结束计划');
    expect(res).toMatchObject({ status: 'completed' });
    expect(capturedTurn2).toHaveLength(1);
    expect(foldPlanMode(log.events())).toBe('inactive');
    expect(log.eventsOfType('plan/approved')).toHaveLength(1);

    // 核验 durable 事件序：tool/result(ExitPlanMode) 先于 compaction/start 落账（绝不撕裂 tool_use→tool_result）
    const evs = log.events();
    const toolResultIdx = evs.findIndex(
      (e) => e.type === 'tool/result' && (e.data as { toolCallId?: string }).toolCallId === 'call-exit-of',
    );
    const compactStartIdx = evs.findIndex((e) => e.type === 'compaction/start');
    const approvedIdx = evs.findIndex((e) => e.type === 'plan/approved');
    const injectedIdx = evs.findIndex(
      (e) => e.type === 'user/message' && (e.data as { source?: string }).source === APPROVED_PLAN_INJECTION_SOURCE,
    );
    expect(toolResultIdx).toBeGreaterThan(-1);
    expect(compactStartIdx).toBeGreaterThan(toolResultIdx);
    expect(approvedIdx).toBeGreaterThan(compactStartIdx);
    expect(injectedIdx).toBeGreaterThan(approvedIdx);
    await rt.shutdown();
  });

  it('MF-1 场景 C：重开会话时半组对账补投后立刻 submit → 驱动 timeline 已同步、assertTimelineReconstructable 零崩溃', async () => {
    const dataDir = tmpDir('plan-e2e-c-');
    const ws = tmpDir('plan-e2e-c-ws-');
    const rt1 = createHostRuntime({ dataDir });
    const stack1 = createConversationStack({
      runtime: rt1,
      providers: [fauxProvider({ provider: 'faux-e2e-c', models: [{ id: 'm1' }] }).provider],
      model: 'faux-e2e-c/m1',
      env: {},
    });
    const src = stack1.manager.create({ workspaceRoot: ws });
    const srcLog = src.driver.session;
    srcLog.append('turn/start', {});
    srcLog.append('user/message', { content: '开始规划', source: 'user' });
    srcLog.append('assistant/message', { content: [{ type: 'text', text: '好' }], stopReason: 'stop' });
    srcLog.append('turn/end', { reason: 'completed' });
    const planBody = '# 崩溃半组待补投计划';
    const blob = writePlanBlobImmutable(dataDir, src.sessionId, Buffer.from(planBody, 'utf8'));
    srcLog.append('plan/mode', { state: 'exit-pending' });
    srcLog.append('plan/reviewed', { outcome: 'approve' });
    const approvedEv = srcLog.append('plan/approved', { sha256: blob.sha256 });
    // 模拟崩溃：缺 plan/mode{inactive} 与注入 user/message
    await rt1.persistence.flush();
    await rt1.shutdown();

    // 重启打开：onSessionResumed 补齐半组并 syncTimelineFromLog，紧接 submit 零崩溃
    const rt2 = createHostRuntime({ dataDir });
    const faux2 = fauxProvider({ provider: 'faux-e2e-c', models: [{ id: 'm1' }] });
    let seenBeforeSubmit: PiContext | undefined;
    faux2.setResponses([
      (ctx) => {
        seenBeforeSubmit = ctx;
        return fauxStop('收到并续跑');
      },
    ]);
    const stack2 = createConversationStack({
      runtime: rt2,
      providers: [faux2.provider],
      model: 'faux-e2e-c/m1',
      env: {},
    });
    const reopened = stack2.manager.open(src.sessionId);
    expect(foldPlanMode(reopened.driver.session.events())).toBe('inactive');
    const injected = reopened.driver.session
      .eventsOfType('user/message')
      .find((e) => (e.data as { dedupeKey?: string }).dedupeKey === planApprovalDedupeKey(approvedEv.seq));
    expect(injected).toBeDefined();
    const runRes = await reopened.driver.submit('请按上述计划继续');
    expect(runRes).toMatchObject({ status: 'completed' });
    expect(seenBeforeSubmit?.messages.some((m) => m.role === 'user' && m.content === planBody)).toBe(true);
    await rt2.shutdown();
  });

  it('MF-2 回归锁：token 未超 12K 但 JSON 转义体积超过 60 KiB 单事件预算刀 → ExitPlanMode 拒 PLAN_SNAPSHOT_TOO_LARGE 绝不静默截断', async () => {
    const dataDir = tmpDir('plan-mf2-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });
    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      getSnapshotMaxTokens: () => 20_000,
      hasQuestionsBackend: () => true,
      askQuestions: async () => ({ plan_review: { answer: 'Approve' } }),
      contextWindowOf: () => 200_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const tools = ctrl.toolsForSession(log);
    const planFile = tools.find((t) => t.name === PLAN_FILE_TOOL_NAME)!;
    const exitTool = tools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!;

    // 构造 19_500 个汉字 + 换行/引号：token ≈ 11_800 <= 12_000，原始 UTF-8 ≈ 59 KiB，但 JSON 转义后 > 61_440 字节！
    const overBudgetPlan = `${'计'.repeat(19_500)}\n${'"\n'.repeat(1_500)}`;
    expect(escapedBytes(overBudgetPlan)).toBeGreaterThan(PLAN_INJECTION_EVENT_BUDGET_BYTES);
    log.append('plan/mode', { state: 'pending' });
    const wRes = await planFile.execute({ action: 'write', content: overBudgetPlan }, { toolCallId: 'tc-w-60k' });
    expect(wRes.isError).toBeUndefined();

    const exRes = await exitTool.execute({}, { toolCallId: 'tc-ex-60k' });
    expect(exRes.isError).toBe(true);
    expect((exRes.content[0] as { text: string }).text).toContain('PLAN_SNAPSHOT_TOO_LARGE');
    expect(foldPlanMode(log.events())).toBe('active');
    expect(log.eventsOfType('plan/frozen-snapshot')).toHaveLength(0);

    // 精简至单事件预算内（如 50 KiB）：冻结并批准后注入字节严格全等、无截断尾标记
    const withinBudgetPlan = 'A'.repeat(50 * 1024);
    expect(escapedBytes(withinBudgetPlan)).toBeLessThanOrEqual(PLAN_INJECTION_EVENT_BUDGET_BYTES);
    await planFile.execute({ action: 'write', content: withinBudgetPlan }, { toolCallId: 'tc-w-50k' });
    const okRes = await exitTool.execute({}, { toolCallId: 'tc-ex-50k' });
    expect(okRes.isError).toBeUndefined();
    const injected = log.eventsOfType('user/message').at(-1)!.data as { content: string };
    expect(injected.content).toBe(withinBudgetPlan);
    expect(injected.content).not.toContain('…[truncated');
    await rt.shutdown();
  });

  it('MF-4 / MF-5 / m1 / n2 回归锁：/plan off 撤销在途问卷防同内容死锁与跨轮篡改、长交互超时主动 abort、ExitPending 重复调 ExitPlanMode 拒迁移记 notice、坏词 status 不抛未捕获异常', async () => {
    const dataDir = tmpDir('plan-mf45-');
    const rt = createHostRuntime({ dataDir });
    const log = rt.persistence.createSession({ origin: 'conversation' });

    const deferredResolvers: Array<{
      signal?: AbortSignal;
      resolve: (res: UiQuestionsResult) => void;
    }> = [];
    const ctrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      hasQuestionsBackend: () => true,
      askQuestions: (_sid, _q, opts) =>
        new Promise<UiQuestionsResult>((resolve) => {
          deferredResolvers.push({ ...(opts?.signal !== undefined ? { signal: opts.signal } : {}), resolve });
        }),
      contextWindowOf: () => 128_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const tools = ctrl.toolsForSession(log);
    const planFile = tools.find((t) => t.name === PLAN_FILE_TOOL_NAME)!;
    const exitTool = tools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!;
    // MF-5：ExitPlanMode 显式声明长交互超时
    expect(exitTool.timeoutMs).toBe(PLAN_REVIEW_TIMEOUT_MS);

    // 轮 1 进入 ExitPending 并挂起问卷 A
    log.append('plan/mode', { state: 'pending' });
    await planFile.execute({ action: 'write', content: '# 同正文计划' }, { toolCallId: 'tc-r1-w' });
    const round1Promise = exitTool.execute({}, { toolCallId: 'tc-r1-ex' });
    await new Promise((r) => setTimeout(r, 10));
    expect(deferredResolvers).toHaveLength(1);
    expect(ctrl.hasInFlightReview(log.sessionId)).toBe(true);

    // m1：ExitPending 下再次调 ExitPlanMode 必须拒迁移（isError:true）并记 warn notice
    const noticesBefore = log.eventsOfType('session/notice').length;
    const dupExit = await exitTool.execute({}, { toolCallId: 'tc-dup-ex' });
    expect(dupExit.isError).toBe(true);
    expect(log.eventsOfType('session/notice')).toHaveLength(noticesBefore + 1);
    expect(foldPlanMode(log.events())).toBe('exit-pending');

    // MF-4(c)：/plan off 立即 abort 旧问卷 A 并清去重账
    runPlanCommand('off', {
      dataDir,
      getEntryMode: () => 'manual',
      resolveFocusedLog: () => log,
      notify: () => undefined,
      cancelReview: (sid) => ctrl.cancelInFlightReview(sid),
    });
    expect(deferredResolvers[0]!.signal?.aborted).toBe(true);
    expect(ctrl.hasInFlightReview(log.sessionId)).toBe(false);
    expect(foldPlanMode(log.events())).toBe('inactive');

    // 轮 2 用相同计划正文（同 sha、新 frozenSeq）重进 ExitPending：不被轮 1 死锁
    log.append('plan/mode', { state: 'pending' });
    await planFile.execute({ action: 'write', content: '# 同正文计划' }, { toolCallId: 'tc-r2-w' });
    const round2Promise = exitTool.execute({}, { toolCallId: 'tc-r2-ex' });
    await new Promise((r) => setTimeout(r, 10));
    expect(deferredResolvers).toHaveLength(2);

    // MF-4(b)：即使旧问卷 A 迟到 resolve('Keep planning')，绝不篡改轮 2 的 ExitPending 状态
    deferredResolvers[0]!.resolve({ plan_review: { answer: 'Keep planning' } });
    await round1Promise;
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    expect(log.eventsOfType('plan/reviewed')).toHaveLength(0);

    // 轮 2 问卷 B 正常批准
    deferredResolvers[1]!.resolve({ plan_review: { answer: 'Approve' } });
    const round2Res = await round2Promise;
    expect(round2Res.isError).toBeUndefined();
    expect(foldPlanMode(log.events())).toBe('inactive');
    expect(log.eventsOfType('plan/approved')).toHaveLength(1);

    // MF-5：交互超时略早于管道硬超时主动 abort 问卷并返回 Active（不留僵尸浮层）
    let timedOutSignal: AbortSignal | undefined;
    const timeoutCtrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      hasQuestionsBackend: () => true,
      askQuestions: (_sid, _q, opts) => {
        timedOutSignal = opts?.signal;
        return new Promise<UiQuestionsResult>(() => {
          // 永不主动 resolve，模拟用户超时未答
        });
      },
      contextWindowOf: () => 128_000,
      compactForOverflow: async () => 'nothing',
      deliverApprovedPlan: directDeliverStub,
      reviewTimeoutMs: 60,
      flush: () => rt.persistence.flush(),
    });
    const tLog = rt.persistence.createSession({ origin: 'conversation' });
    const tTools = timeoutCtrl.toolsForSession(tLog);
    tLog.append('plan/mode', { state: 'pending' });
    await tTools
      .find((t) => t.name === PLAN_FILE_TOOL_NAME)!
      .execute({ action: 'write', content: '# 超时测试计划' }, { toolCallId: 'tc-tw' });
    const tExitRes = await tTools
      .find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!
      .execute({}, { toolCallId: 'tc-tex' });
    expect(timedOutSignal?.aborted).toBe(true);
    expect(foldPlanMode(tLog.events())).toBe('active');
    expect(tLog.eventsOfType('plan/reviewed').at(-1)?.data).toEqual({ outcome: 'unknown' });
    expect((tExitRes.content[0] as { text: string }).text).toContain('超时');

    // MF-4(a)：reconcileSession 异步重放内部抛错被 .catch 接住告警，不触发 unhandledRejection
    const replayWarns: string[] = [];
    const errCtrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      hasQuestionsBackend: () => true,
      askQuestions: async () => ({ plan_review: { answer: 'Approve' } }),
      contextWindowOf: () => 1, // 强制触发 compactForOverflow（任意非空计划 token ≥ 1）
      compactForOverflow: async () => {
        throw new Error('injected-compact-boom');
      },
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
      warn: (m) => replayWarns.push(m),
    });
    const errLog = rt.persistence.createSession({ origin: 'conversation' });
    const errBlob = writePlanBlobImmutable(dataDir, errLog.sessionId, Buffer.from('# 重放异常计划', 'utf8'));
    errLog.append('plan/frozen-snapshot', { sha256: errBlob.sha256, bytes: errBlob.bytes });
    errLog.append('plan/mode', { state: 'exit-pending' });
    errCtrl.reconcileSession(errLog);
    for (let i = 0; i < 40 && replayWarns.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(replayWarns.some((w) => w.includes('injected-compact-boom'))).toBe(true);

    // m1 续锁：溢出拒批留 ExitPending 后，执行 /plan 按当前快照重开审阅问卷（不改态），用户选 Keep planning 脱困回 Active
    const reopenAnswers: UiQuestionsResult[] = [
      { plan_review: { answer: 'Approve' } },
      { plan_review: { answer: 'Keep planning' } },
    ];
    let reopenAskCount = 0;
    const reopenCtrl = createPlanController({
      dataDir,
      getEntryMode: () => 'manual',
      hasQuestionsBackend: () => true,
      askQuestions: async () => reopenAnswers[reopenAskCount++] ?? {},
      contextWindowOf: () => 50,
      compactForOverflow: async () => 'failed',
      deliverApprovedPlan: directDeliverStub,
      flush: () => rt.persistence.flush(),
    });
    const rLog = rt.persistence.createSession({ origin: 'conversation' });
    const rTools = reopenCtrl.toolsForSession(rLog);
    rLog.append('user/message', { content: '填满小窗历史'.repeat(40), source: 'user' });
    rLog.append('plan/mode', { state: 'pending' });
    await rTools
      .find((t) => t.name === PLAN_FILE_TOOL_NAME)!
      .execute({ action: 'write', content: '# 计划' }, { toolCallId: 'tc-rw' });
    const rejRes = await rTools.find((t) => t.name === EXIT_PLAN_MODE_TOOL_NAME)!.execute({}, { toolCallId: 'tc-rex' });
    expect(rejRes.isError).toBe(true);
    expect(foldPlanMode(rLog.events())).toBe('exit-pending');
    // 执行 /plan：幂等回执且触发重开审阅问卷，用户选 Keep planning → 迁回 Active
    let replayPromise: Promise<unknown> | undefined;
    runPlanCommand('', {
      dataDir,
      getEntryMode: () => 'manual',
      resolveFocusedLog: () => rLog,
      notify: () => undefined,
      replayExitPendingReview: (l) => {
        replayPromise = reopenCtrl.replayExitPendingReview(l);
      },
    });
    await replayPromise;
    expect(reopenAskCount).toBe(2);
    expect(foldPlanMode(rLog.events())).toBe('active');

    // n2：日志含坏 plan/mode 词时 /plan status 降级告警不抛未捕获异常
    const badLog = new SessionLog({ sessionId: 's-bad-cmd' });
    badLog.append('plan/mode', { state: 'corrupted-state' });
    const cmdNotes: Array<{ msg: string; level?: string }> = [];
    const statusOut = runPlanCommand('status', {
      dataDir,
      getEntryMode: () => 'manual',
      resolveFocusedLog: () => badLog,
      notify: (msg, level) => cmdNotes.push({ msg, ...(level !== undefined ? { level } : {}) }),
    });
    expect(statusOut).toContain('计划模式状态异常');
    expect(cmdNotes[0]?.level).toBe('warn');

    await rt.shutdown();
  });

  it('MF-1 场景 B2：真驱动 submit 内 ExitPlanMode 溢出压缩仍超窗 → 优雅刹停留 ExitPending，后续 submit 总拍零崩溃', async () => {
    const dataDir = tmpDir('plan-e2e-b2-');
    const ws = tmpDir('plan-e2e-b2-ws-');
    const rt = createHostRuntime({ dataDir });
    const faux = fauxProvider({ provider: 'faux-e2e-b2', models: [{ id: 'm1', contextWindow: 16_384 }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-e2e-b2/m1',
      env: {},
      planSnapshotMaxTokens: 2_000,
    });
    stack.channels.addBackend(makeQuestionsBackend(() => ({ plan_review: { answer: 'Approve' } })));
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;

    // 放 1 个单轮内大消息对（user 48 KiB + assistant 48 KiB，各不触 60 KiB 单事件刀，合计 ~19.2K tokens > 16_384 窗上限，
    // 且轮数 < tailKeep 致 compactForOverflow 确定返 nothing → 压无可压仍超窗拒批）
    log.append('user/message', { content: '超大提问：' + '背景资料'.repeat(4_000), source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', {
      content: [{ type: 'text', text: '超大答复：' + '分析记录'.repeat(4_000) }],
      stopReason: 'stop',
    });
    log.append('turn/end', { reason: 'completed' });
    log.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, session.sessionId, '# 仍超窗被拒计划');
    log.append('plan/mode', { state: 'active' });

    // Turn 1 调 ExitPlanMode → 压缩无可压仍超窗 → 拒批留 ExitPending 并优雅刹停（零多余超窗模型请求）
    let calls = 0;
    faux.setResponses([
      () => {
        calls += 1;
        return fauxToolCall('call-exit-b2', EXIT_PLAN_MODE_TOOL_NAME, {});
      },
      () => {
        calls += 1;
        return fauxStop('后续对话零崩溃');
      },
    ]);

    const r1 = await session.driver.submit('尝试退出计划');
    expect(r1).toMatchObject({ status: 'completed' });
    expect(calls).toBe(1); // 拒批后未空发第二轮必然超窗请求
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    expect(log.eventsOfType('plan/approved')).toHaveLength(0);
    expect(
      log
        .eventsOfType('session/notice')
        .some((e) => String((e.data as { text?: string }).text).includes('计划批准被拒绝')),
    ).toBe(true);

    // 紧接新一轮 submit：时间线与日志总拍恒绿不崩
    const r2 = await session.driver.submit('检查后续对话');
    expect(r2).toMatchObject({ status: 'completed' });
    expect(calls).toBe(2);
    await rt.shutdown();
  });

  it('MF-R2-1 回归锁：审阅期先到用户 steer 不挤出已批准计划（Turn 2 优先合批注入），且用户队列编辑/中断回填面绝不弹出销毁已批准计划', async () => {
    const dataDir = tmpDir('plan-mfr2-1-');
    const ws = tmpDir('plan-mfr2-1-ws-');
    const rt = createHostRuntime({ dataDir });
    const faux = fauxProvider({ provider: 'faux-mfr2-1', models: [{ id: 'm1', contextWindow: 128_000 }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-mfr2-1/m1',
      env: {},
    });
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;
    const planText = '# 优先注入的核心计划\n- 步骤 1\n- 步骤 2';
    log.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, session.sessionId, planText);
    log.append('plan/mode', { state: 'active' });

    let resolveAsk!: (res: UiQuestionsResult) => void;
    stack.channels.addBackend(
      makeQuestionsBackend(
        () =>
          new Promise<UiQuestionsResult>((resolve) => {
            resolveAsk = resolve;
          }),
      ),
    );

    const seenContexts: PiContext[] = [];
    faux.setResponses([
      (ctx) => {
        seenContexts.push(ctx);
        return fauxToolCall('call-exit-r2-1', EXIT_PLAN_MODE_TOOL_NAME, {});
      },
      (ctx) => {
        seenContexts.push(ctx);
        return fauxStop('已收到计划与用户补充');
      },
    ]);

    const runPromise = session.driver.submit('请结束计划');
    for (let i = 0; i < 40 && resolveAsk === undefined; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(resolveAsk).toBeDefined();

    // 在 tool_post_execute 钩子（ExitPlanMode 已调用 deliverApprovedPlan 把计划压入 pendingApprovedPlans、
    // 但 Turn 2 尚未调用 consumeInRun 的确定性滞留窗）执行队列隔离与 popWaitingLast 断言（MF-R3-2）
    let observedInHoldingWindow = false;
    let poppedDraftInWindow: string | null = null;
    stack.dispatch.onWaterfall<{ tool?: { name?: string } }>(TOOL_POST_EXECUTE_EVENT, (ev, next) => {
      if (ev.tool?.name !== EXIT_PLAN_MODE_TOOL_NAME) return next(ev);
      // 确定性核验：计划批准事务已落账、尚未落 user/message（即正滞留在 pendingApprovedPlans 优先槽内）
      expect(foldPlanMode(log.events())).toBe('inactive');
      expect(
        log
          .eventsOfType('user/message')
          .some((e) => (e.data as { source?: string }).source === APPROVED_PLAN_INJECTION_SOURCE),
      ).toBe(false);
      // 滞留窗内 peekWaitingGrouped 绝不暴露已批准计划正文，且 popWaitingLast 只弹用户草稿 M2
      expect(session.driver.peekWaitingGrouped().steer).toEqual(['用户补充提示 M1', '待撤回草稿 M2']);
      poppedDraftInWindow = session.driver.popWaitingLast();
      observedInHoldingWindow = true;
      return next(ev);
    });

    // 审阅等待期间用户先发送两条 steer（M1 占位队首，M2 供 Alt+↑ 收回编辑）
    void session.driver.submit('用户补充提示 M1');
    void session.driver.submit('待撤回草稿 M2');
    // 批准计划：approved-plan-injection 进独立系统优先槽
    resolveAsk({ plan_review: { answer: 'Approve' } });

    const res = await runPromise;
    expect(res).toMatchObject({ status: 'completed' });
    expect(observedInHoldingWindow).toBe(true);
    expect(poppedDraftInWindow).toBe('待撤回草稿 M2');
    expect(seenContexts).toHaveLength(2);
    // Turn 2 顶必须在 M1 之前优先收到 approved-plan-injection！
    const turn2 = seenContexts[1]!.messages;
    const exitIdx = turn2.findIndex((m) => m.role === 'assistant');
    expect(turn2[exitIdx + 1]?.role).toBe('toolResult');
    expect(turn2[exitIdx + 2]?.role).toBe('user');
    expect((turn2[exitIdx + 2] as { content: unknown }).content).toBe(planText);
    expect(turn2[exitIdx + 3]?.role).toBe('user');
    expect((turn2[exitIdx + 3] as { content: unknown }).content).toBe('用户补充提示 M1');

    // 子例 2（确定性门闩锁死 runTurns finally persistPendingApprovedPlans——MF-R3-2）：
    // 在飞流阻塞期间经 replayExitPendingReview 批准计划（压入 pendingApprovedPlans、尚未消费），
    // 再入队普通用户草稿并调 interruptForRestore 中断流（loop.ts 直接 aborted 退出不经 consumeInRun），
    // 验证：① restored 精确回填普通用户草稿且不含计划正文；② 唯有 runTurns finally 的
    // persistPendingApprovedPlans 把计划正文保底落进 durable 日志；③ 后续 submit 总拍零崩溃。
    const dataDir2 = tmpDir('plan-mfr2-1b-');
    const rt2 = createHostRuntime({ dataDir: dataDir2 });
    const faux2 = fauxProvider({ provider: 'faux-mfr2-1b', models: [{ id: 'm1', contextWindow: 128_000 }] });
    const stack2 = createConversationStack({
      runtime: rt2,
      providers: [faux2.provider],
      model: 'faux-mfr2-1b/m1',
      env: {},
    });
    const s2 = stack2.openStartupSession(tmpDir('plan-mfr2-1b-ws-'));
    const log2 = s2.driver.session;
    const planText2 = '# 中断保底计划';
    const blob2 = writePlanBlobImmutable(dataDir2, s2.sessionId, Buffer.from(planText2, 'utf8'));
    log2.append('plan/frozen-snapshot', { sha256: blob2.sha256, bytes: blob2.bytes });
    log2.append('plan/mode', { state: 'exit-pending' });
    stack2.channels.addBackend(makeQuestionsBackend(() => ({ plan_review: { answer: 'Approve' } })));

    let releaseBlockedStream!: () => void;
    let streamStarted = false;
    faux2.setResponses([
      async () => {
        streamStarted = true;
        await new Promise<void>((r) => {
          releaseBlockedStream = r;
        });
        throw new Error('This operation was aborted');
      },
      () => fauxStop('中断后新轮零崩溃'),
    ]);
    const run2 = s2.driver.submit('正在流式分析');
    for (let i = 0; i < 40 && !streamStarted; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(streamStarted).toBe(true);
    // 在飞流阻塞窗内：1) 重放批准问卷获批 → 计划正文入 pendingApprovedPlans，durable 尚未落 user/message；
    // 2) 用户再输入普通草稿进入待发队列
    await stack2.plan!.replayExitPendingReview(log2);
    expect(foldPlanMode(log2.events())).toBe('inactive');
    expect(
      log2
        .eventsOfType('user/message')
        .filter((e) => (e.data as { source?: string }).source === APPROVED_PLAN_INJECTION_SOURCE),
    ).toHaveLength(0);
    void s2.driver.submit('普通排队草稿');
    expect(s2.driver.peekWaitingGrouped().steer).toEqual(['普通排队草稿']);

    // 触发 interruptForRestore（模拟 Esc/Ctrl+C）并放行阻塞流使 run 以 aborted 退出
    const restorePromise = s2.driver.interruptForRestore();
    releaseBlockedStream();
    const [restored, run2Res] = await Promise.all([restorePromise, run2]);
    expect(run2Res).toMatchObject({ status: 'aborted' });
    // 回填草稿精确非空且仅含普通用户草稿，绝不触碰已批准计划
    expect(restored.map((item) => item.text)).toEqual(['普通排队草稿']);
    // runTurns finally 的 persistPendingApprovedPlans 已幂等保底落 durable（删该调用本断言必红）
    const planMsgs = log2
      .eventsOfType('user/message')
      .filter((e) => (e.data as { source?: string }).source === APPROVED_PLAN_INJECTION_SOURCE);
    expect(planMsgs).toHaveLength(1);
    expect((planMsgs[0]!.data as { content: string }).content).toBe(planText2);
    // 紧接后续 submit 总拍零崩溃
    expect(await s2.driver.submit('中断后继续')).toMatchObject({ status: 'completed' });
    await rt2.shutdown();
    await rt.shutdown();
  });

  it('MF-R2-2 / MF-R3-1 / m-R2-2 回归锁：toolUse 与 stop 两类 turn 延迟溢出拒批刹停均不吞 steer 且不击穿刹停；延后任务遇 aborted 显式告警不蒸发', async () => {
    const dataDir = tmpDir('plan-mfr2-2-');
    const ws = tmpDir('plan-mfr2-2-ws-');
    const rt = createHostRuntime({ dataDir });
    const faux = fauxProvider({ provider: 'faux-mfr2-2', models: [{ id: 'm1', contextWindow: 16_384 }] });
    const stack = createConversationStack({
      runtime: rt,
      providers: [faux.provider],
      model: 'faux-mfr2-2/m1',
      env: {},
      planSnapshotMaxTokens: 2_000,
    });
    const session = stack.openStartupSession(ws);
    const log = session.driver.session;

    log.append('user/message', { content: '超大提问：' + '背景资料'.repeat(4_000), source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', {
      content: [{ type: 'text', text: '超大答复：' + '分析记录'.repeat(4_000) }],
      stopReason: 'stop',
    });
    log.append('turn/end', { reason: 'completed' });
    log.append('plan/mode', { state: 'pending' });
    writePlanFileAtomic(dataDir, session.sessionId, '# 并发 steer 刹停测试计划');
    log.append('plan/mode', { state: 'active' });

    // 仅首例在 ask 回调中向首个会话入队 U1/U2，避免后续子例误触发游离 run（n-R3-1）
    let enqueueSteersOnAsk = true;
    stack.channels.addBackend(
      makeQuestionsBackend(() => {
        if (enqueueSteersOnAsk) {
          enqueueSteersOnAsk = false;
          void session.driver.submit('并发消息 U1');
          void session.driver.submit('并发消息 U2');
        }
        return { plan_review: { answer: 'Approve' } };
      }),
    );

    let calls = 0;
    faux.setResponses([
      () => {
        calls += 1;
        return fauxToolCall('call-exit-r2-2', EXIT_PLAN_MODE_TOOL_NAME, {});
      },
      () => {
        calls += 1;
        return fauxStop('不应在刹停期被调用');
      },
    ]);

    const res = await session.driver.submit('尝试退出计划');
    expect(res).toMatchObject({ status: 'completed' });
    // 关键断言 1：绝不击穿刹停发起第 2 次必然超窗的 LLM 请求
    expect(calls).toBe(1);
    expect(foldPlanMode(log.events())).toBe('exit-pending');
    // 关键断言 2：U1、U2 均未被静默吃进 durable 日志，而是完整留队
    const durableContents = log.eventsOfType('user/message').map((e) => (e.data as { content?: string }).content);
    expect(durableContents).not.toContain('并发消息 U1');
    expect(durableContents).not.toContain('并发消息 U2');
    expect(session.driver.peekWaitingGrouped().steer).toEqual(['并发消息 U1', '并发消息 U2']);

    // MF-R3-1：非 toolUse（stopReason:'stop'）在飞 turn 期间经重放批准挂入延迟溢出压缩 + 并发 steer U_stop →
    // loop.ts:132 getFollowUpMessages 见 pendingPostTurnTasks>0 返回空，绝不先于 drainPostTurnTasks 吃掉 U_stop
    const sStop = stack.manager.create({ workspaceRoot: ws });
    const stopLog = sStop.driver.session;
    stopLog.append('user/message', { content: '超大提问：' + '背景资料'.repeat(4_000), source: 'user' });
    stopLog.append('turn/start', {});
    stopLog.append('assistant/message', {
      content: [{ type: 'text', text: '超大答复：' + '分析记录'.repeat(4_000) }],
      stopReason: 'stop',
    });
    stopLog.append('turn/end', { reason: 'completed' });
    const stopBlob = writePlanBlobImmutable(dataDir, sStop.sessionId, Buffer.from('# stop 轮延迟计划', 'utf8'));
    stopLog.append('plan/frozen-snapshot', { sha256: stopBlob.sha256, bytes: stopBlob.bytes });
    stopLog.append('plan/mode', { state: 'exit-pending' });

    let releaseStopStream!: () => void;
    let stopCalls = 0;
    faux.setResponses([
      async () => {
        stopCalls += 1;
        await new Promise<void>((r) => {
          releaseStopStream = r;
        });
        return fauxStop('只读分析完成');
      },
      () => {
        stopCalls += 1;
        return fauxStop('不应在 stop 轮刹停后被调用');
      },
    ]);
    const stopRun = sStop.driver.submit('做一段只读分析');
    for (let i = 0; i < 40 && releaseStopStream === undefined; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    // 阻塞流期间：先挂延迟溢出批准（进 pendingPostTurnTasks），再发普通 steer U_stop
    await stack.plan!.replayExitPendingReview(stopLog);
    void sStop.driver.submit('并发消息 U_stop');
    releaseStopStream();
    expect(await stopRun).toMatchObject({ status: 'completed' });
    expect(stopCalls).toBe(1);
    expect(foldPlanMode(stopLog.events())).toBe('exit-pending');
    expect(stopLog.eventsOfType('user/message').map((e) => (e.data as { content?: string }).content)).not.toContain(
      '并发消息 U_stop',
    );
    expect(sStop.driver.peekWaitingGrouped().steer).toEqual(['并发消息 U_stop']);

    // m-R2-2：延后任务挂在运行中 run 上而 run 以 aborted 收场 → onDiscard 显式落 warn notice，绝不静默蒸发
    const sAb = stack.manager.create({ workspaceRoot: ws });
    const abLog = sAb.driver.session;
    abLog.append('user/message', { content: '超大提问：' + '背景资料'.repeat(4_000), source: 'user' });
    abLog.append('turn/start', {});
    abLog.append('assistant/message', {
      content: [{ type: 'text', text: '超大答复：' + '分析记录'.repeat(4_000) }],
      stopReason: 'stop',
    });
    abLog.append('turn/end', { reason: 'completed' });
    const abBlob = writePlanBlobImmutable(dataDir, sAb.sessionId, Buffer.from('# 待重放计划', 'utf8'));
    abLog.append('plan/frozen-snapshot', { sha256: abBlob.sha256, bytes: abBlob.bytes });
    abLog.append('plan/mode', { state: 'exit-pending' });

    let releaseStream!: () => void;
    faux.setResponses([
      async () => {
        await new Promise<void>((r) => {
          releaseStream = r;
        });
        throw new Error('This operation was aborted');
      },
    ]);
    const runningTask = sAb.driver.submit('后台只读问答');
    for (let i = 0; i < 40 && releaseStream === undefined; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    // 在飞 run 期间重放批准问卷并获批（因超窗挂入 pendingPostTurnTasks），随后立刻 abort run
    await stack.plan!.replayExitPendingReview(abLog);
    sAb.driver.abort();
    releaseStream();
    await runningTask;
    expect(foldPlanMode(abLog.events())).toBe('exit-pending');
    expect(
      abLog
        .eventsOfType('session/notice')
        .some((e) => String((e.data as { text?: string }).text).includes('计划批准未完成')),
    ).toBe(true);

    await rt.shutdown();
  });
});
