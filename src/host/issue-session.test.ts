/**
 * host/issue-session 测试——issue headless 会话真工厂（成熟度缺口 #5——
 * 04 §5 停靠/唤醒腿 + 03 §10.7 起会腿）。
 *
 * 真盘真库（临时目录 + 真实 Persistence + 真栈）+ faux provider 走真实
 * streamFn 路径（mock 只停在模型层）；canAfford 窄面注入可翻旗（词面独立律
 * 的测试红利——不碰真实 LlmService 预算态）。钉死六景：
 * ① 起跑全环（origin 'trigger' durable 行 + extraTools 管道注册 + completed
 *    映射 messagesUsed/summary + 首跑 source 'plugin:core:issue'）；
 * ② 起跑前池尽停靠（不 submit 零模型事件）+ budget_extended 唤醒续跑同
 *    会话（durable user/message source 'budget-extended'——05 §3.1 第六
 *    字面量）+ session/paused 落词锁（u-3——04 §5 定形注②，daemon 猝死
 *    后冷启动可恢复呈现）；
 * ③ run 中日池尽 watchdog 协作中止 → 停靠（outcome 悬置）+ 落词 → dispose
 *    收口 paused（retain 语义）+ 终态 dismantle；
 * ④ 鲸鱼循环：连三唤醒后再唤醒 → driver 三帽 wake-refused → failed
 *    『连续后台唤醒超上限』（诚实边界）+ 逐轮落词恰 4 条（第 5 次唤醒被拒
 *    未起跑不落词）；
 * ⑤ 每 issue 消息帽：assistant 计数达帽 → abort → failed『每 issue 预算帽
 *    耗尽』（两层分账的 run 侧执法）；
 * ⑥ needs-human：completed 但存在被拒审批（无审批后端 notify 化到底自报
 *    unavailable——approval/decided 闭集载荷判定）；
 * ⑦ 流停滞纵深（04 §3.8.3 第三判据）：零 durable 推进超帽 → hung →
 *    failed『流停滞 watchdog 收口』（不停靠——停滞非预算语义）；
 * ⑧ 时滞帽治停滞不治总时长：durable 逐段推进（段间隔 < 帽、总时长 >
 *    帽）不误杀（帽停滞不帽时长的 durable 级锁）；
 * ⑬ 排队不计停滞钟（63 轮件 C）：宿主 run 帽 1 下排队未起跑的次 run 越过
 *    时滞帽不被第三判据越域收口（04 §3.8.3 在飞期限域）——首 run 释放后
 *    取位正常起跑结算 completed（修前红：排队等待被误计入停滞钟 → failed
 *    『流停滞 watchdog 收口』）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';

import type { ToolDefinition } from '../contracts/index.js';
import { fauxProvider } from '../llm/index.js';

import {
  createConversationStack,
  type ConversationStack,
  type ConversationStackOptions,
} from './conversation-stack.js';
import { createHostRuntime } from './runtime.js';
import type { HostRuntime } from './runtime.js';
import { createIssueSessionFactory } from './issue-session.js';
import { createBudgetBroadcast, type BudgetBroadcastEntry } from './budget-broadcast.js';

/* ---------------- 测试基建（subagent-factory.test.ts 同款形） ---------------- */

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** 组装指定终态的 assistant 消息（faux 响应脚本用——pi-ai 面形状） */
function messageOf(text = 'ok'): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: NO_USAGE,
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 工具调用 assistant 消息（faux 响应脚本用） */
function toolCallOf(id: string, name: string, args: Record<string, unknown>): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: NO_USAGE,
    stopReason: 'toolUse',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 挂起响应脚本（honor signal——abort 时以 aborted 终态收口） */
function hangHonoringSignal(): (ctx: unknown, opts: unknown) => Promise<PiAssistantMessage> {
  return (_ctx, opts) =>
    new Promise((resolve) => {
      const signal = (opts as { signal?: AbortSignal } | undefined)?.signal;
      if (signal === undefined || signal.aborted) {
        resolve({
          ...messageOf(),
          content: [],
          stopReason: signal?.aborted ? 'aborted' : 'stop',
        } as unknown as PiAssistantMessage);
        return;
      }
      signal.addEventListener(
        'abort',
        () => resolve({ ...messageOf(), content: [], stopReason: 'aborted' } as unknown as PiAssistantMessage),
        {
          once: true,
        },
      );
    });
}

/** 临时目录族 */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 新数据目录 + 真运行时速记 */
function rigRuntime(): { dir: string; rt: HostRuntime } {
  const dir = mkdtempSync(join(tmpdir(), 'issue-session-data-'));
  dirs.push(dir);
  const rt = createHostRuntime({ dataDir: dir });
  return { dir, rt };
}

/** 新工作区目录（非 git——canonical 回退字面 cwd） */
function rigWorkspace(): string {
  const ws = mkdtempSync(join(tmpdir(), 'issue-session-ws-'));
  dirs.push(ws);
  return ws;
}

/** faux provider + 栈组装速记（工作区锚定隔离 ws；overrides 补 toolPolicy 等面） */
function rigStack(rt: HostRuntime, ws: string, overrides: Partial<ConversationStackOptions> = {}) {
  const faux = fauxProvider({ provider: 'faux-issue', models: [{ id: 'm1' }] });
  const stack = createConversationStack({
    runtime: rt,
    providers: [faux.provider],
    model: 'faux-issue/m1',
    env: {},
    workspace: () => ws,
    // 缺省翻档连坐（2026-12-07 全自动审批策略值批——乙路 §3.2 (B) 类：⑥ needs-human 判据等锁倚旧缺省「围禁面内照问→无人应答即拒」；显式注入 ask、不删断言）
    approvalPolicy: 'ask',
    ...overrides,
  });
  return { faux, stack };
}

/** 可翻旗日池判（canAfford 窄面注入——词面独立律的测试红利） */
function mutableAfford(initial: boolean): { canAfford: () => boolean; set: (v: boolean) => void } {
  let ok = initial;
  return { canAfford: () => ok, set: (v) => (ok = v) };
}

/** 测试探针工具（extraTools 管道注册断言位——最小只读形） */
function probeTool(): ToolDefinition {
  return {
    name: 'issue_probe',
    description: '测试探针（extraTools 管道注册断言位）',
    parameters: { type: 'object', properties: {} },
    execute: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** outcome 落定等待（超时即测试失败——停靠悬置景的守卫位在 isPending） */
async function settle<T>(p: Promise<T>, ms = 4000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('测试超时：outcome 未落定')), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** promise 悬置判定（停靠语义的核心断言——04 §5 不落终态） */
async function isPending(p: Promise<unknown>): Promise<boolean> {
  return await Promise.race([Promise.resolve(p).then(() => false), sleep(30).then(() => true)]);
}

/** 等条件真（有界轮询——watchdog/watcher 均为轮询执法，测试注 5ms 档） */
async function until(cond: () => boolean, ms = 4000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error('测试超时：条件未达成');
    await sleep(10);
  }
}

/* ---------------- 真工厂全环（六景） ---------------- */

describe('createIssueSessionFactory（成熟度缺口 #5——真工厂全环）', () => {
  it('① 起跑全环：origin trigger durable 行 + extraTools 管道注册 + completed 映射 + 首跑 source 盖章', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    faux.setResponses([() => messageOf('修好了')]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '修复 issue #1',
      budgetMessages: 50,
      tools: [probeTool()],
    });
    // 在飞期捕获驱动引用（settle 尾 manager.retire 摘登记——05 §7 retire 律，
    // 终态后 driverOf 缺席；断言面改持捕获引用）
    const driver = stack.manager.driverOf(sessionId)!;
    const result = await settle(outcome);
    expect(result).toEqual({ status: 'completed', messagesUsed: 1, summary: '修好了' });

    // durable 行：origin 'trigger' + title（触发谱系归并——SessionOrigin 闭集）
    await rt.persistence.flush();
    const row = stack.manager.list({}).find((r) => r.id === sessionId);
    expect(row?.origin).toBe('trigger');
    // extraTools 经真三段管道注册（模型可见清单恒在律）
    expect(driver.toolNames).toContain('issue_probe');
    // 首跑 source 盖章（03 §2.2 provenance——plugin: 域谱系归 1 跳）
    const userMsg = driver.session.events().find((e) => e.type === 'user/message');
    expect((userMsg?.data as { source?: string } | undefined)?.source).toBe('plugin:core:issue');
    // 终态收口：retire（dismantle 停摆 + 摘活体登记——驱动无界驻留修复）
    expect(driver.dismantled).toBe(true);
    expect(stack.manager.isOpen(sessionId)).toBe(false);
    factory.dispose();
    await rt.shutdown();
  });

  it('② 起跑前池尽停靠（零模型事件不 submit + session/paused 落词）+ budget_extended 唤醒续跑同会话（durable source 第六字面量）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(false); // 起跑前日池尽
    const warns: string[] = [];
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: (m) => warns.push(m),
      pollMs: 5,
    });

    faux.setResponses([() => messageOf('续跑完成')]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '修复 issue #2',
      budgetMessages: 50,
      tools: [],
    });
    // 停靠即刻成立：outcome 悬置 + 零模型事件（未 submit——无 user/message）
    // + session/paused 落词（u-3 锁——04 §5 定形注②：daemon 猝死后冷启动
    // 可恢复呈现；修复前无此词必红）
    expect(await isPending(outcome)).toBe(true);
    const driver = stack.manager.driverOf(sessionId)!; // 停靠态活体（收口前捕获——settle 尾 retire）
    const parkedEvents = driver.session.events();
    expect(parkedEvents.filter((e) => e.type === 'user/message')).toHaveLength(0);
    const paused = parkedEvents.find((e) => e.type === 'session/paused');
    expect((paused?.data as { reason?: string } | undefined)?.reason).toBe('budget');
    expect(warns.join()).toContain('停靠');

    // 唤醒腿：日池恢复（覆盖日池翻转与提额两形的电平判）→ watcher 起跑全部停靠 run
    afford.set(true);
    const result = await settle(outcome);
    expect(result).toEqual({ status: 'completed', messagesUsed: 1, summary: '续跑完成' });
    // 唤醒消息 durable 落账：source 'budget-extended'（05 §3.1 第六字面量）
    const events = driver.session.events();
    const wake = events.find((e) => (e.data as { source?: string } | undefined)?.source === 'budget-extended');
    expect(wake?.type).toBe('user/message');
    // 零 submit 泄漏：首跑 prompt 未落账（起跑前已停靠——只有唤醒消息进日志）
    expect(events.filter((e) => e.type === 'user/message')).toHaveLength(1);
    factory.dispose();
    await rt.shutdown();
  });

  it('⑨ 停靠回调（issue 停靠恢复批）：parkNow 落词后调 onParked(sessionId)——词先行、行随后（durable 真源在前的序）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { stack } = rigStack(rt, ws);
    const afford = mutableAfford(false); // 起跑前日池尽——parkNow 即刻触发
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });
    // 回调时点观测：回调触发时 session/paused 词须已在场（词先行、行随后——
    // 反序即「行在词不在」幽灵行：进程在两笔间猝死时 boot 尾词校验必清行，
    // 恢复义务凭空蒸发；正序 = 撕裂窗落在「词在行不在」，诚实边界⑵管豁）
    const parkedCalls: Array<{ sessionId: string; pausedWordsAtCall: number }> = [];
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '修复 issue #9',
      budgetMessages: 50,
      tools: [],
      onParked: (sid) => {
        const driver = stack.manager.driverOf(sid);
        parkedCalls.push({
          sessionId: sid,
          pausedWordsAtCall:
            driver !== undefined ? driver.session.events().filter((e) => e.type === 'session/paused').length : -1,
        });
      },
    });
    await until(() => parkedCalls.length === 1);
    expect(parkedCalls[0]!.sessionId).toBe(sessionId);
    // 修前红锚：req.onParked 未透传——回调零触发；透传后回调时点词已在场
    expect(parkedCalls[0]!.pausedWordsAtCall).toBe(1);
    expect(await isPending(outcome)).toBe(true); // 停靠悬置照旧（回调不扰语义）
    factory.dispose();
    await rt.shutdown();
  });

  it('③ run 中日池尽：watchdog 协作中止 → 停靠悬置 → dispose 收口 paused（retain 语义）+ 单会话收口 retire', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    faux.setResponses([hangHonoringSignal()]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '长活',
      budgetMessages: 50,
      tools: [],
    });
    const driver = stack.manager.driverOf(sessionId)!; // 在飞期捕获（dispose 收口 retire 后 driverOf 缺席）
    // run 真起跑（在飞）后再翻池尽——watchdog 轮询执法窗内协作中止
    await until(() => driver.running);
    afford.set(false);
    await until(() => !driver.running);
    // 停靠成立：outcome 悬置（04 §5 不落终态）+ 会话上下文保留（driver 活体）
    // + session/paused 落词（u-3——run 中池尽与起跑前池尽同词承载，fold
    // 语义 = 尾条即停靠）
    expect(await isPending(outcome)).toBe(true);
    expect(driver.dismantled).toBe(false);
    const pausedMid = driver.session.events().find((e) => e.type === 'session/paused');
    expect((pausedMid?.data as { reason?: string } | undefined)?.reason).toBe('budget');

    // 停机收口：resolve paused（retain——worktree/授予归 orphanScan 重入）+ 单会话收口
    factory.dispose();
    const result = await settle(outcome);
    expect(result.status).toBe('paused');
    expect(result.status === 'paused' && result.reason).toContain('宿主停机');
    expect(driver.dismantled).toBe(true); // retire 面一：dismantle 停摆
    expect(stack.manager.isOpen(sessionId)).toBe(false); // retire 面二：摘活体登记
    await rt.shutdown();
  });

  it('④ 鲸鱼循环：连三唤醒后再唤醒 → driver 三帽拒收 wake-refused → failed『连续后台唤醒超上限』', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    // 每轮都挂起（honor signal）——run 起跑 → 池尽 abort → 停靠 → 恢复唤醒，
    // 循环四次：第 4 次唤醒件 driver 三帽拒收（04 §4 maxConsecutiveWakes=3）
    faux.setResponses([hangHonoringSignal(), hangHonoringSignal(), hangHonoringSignal(), hangHonoringSignal()]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '鲸鱼任务',
      budgetMessages: 5000,
      tools: [],
    });
    const driver = stack.manager.driverOf(sessionId)!; // 在飞期捕获（wake-refused 收口即 retire）
    for (let round = 0; round < 4; round += 1) {
      await until(() => driver.running); // 本轮起跑
      afford.set(false); // 池尽 → watchdog abort → 停靠
      await until(() => !driver.running);
      afford.set(true); // 恢复 → watcher 唤醒下一轮（第 4 轮 wake-refused 收口）
    }
    const result = await settle(outcome);
    expect(result.status).toBe('failed');
    expect(result.status === 'failed' && result.reason).toContain('连续后台唤醒超上限');
    expect(result.status === 'failed' && result.reason).toContain('人工介入');
    // 逐轮落词恰 4 条：四轮起跑-停靠各落一笔（第 4 次唤醒仍成功起跑——
    // 三帽拒的是循环结束后的第 5 次 submit）；wake-refused 收口未起跑不
    // 落词（词与行为同账）
    expect(driver.session.events().filter((e) => e.type === 'session/paused')).toHaveLength(4);
    factory.dispose();
    await rt.shutdown();
  });

  it('⑤ 每 issue 消息上限：assistant 计数达上限 → abort → failed『issue 消息预算上限已用完』', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    // 首拍工具调用（assistant/message #1 落账）→ 工具执行后二次调用挂起——
    // 在飞窗内计数达帽（budgetMessages=1）→ cap abort
    faux.setResponses([() => toolCallOf('t-read', 'read', { path: 'note.txt' }), hangHonoringSignal()]);
    const { outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '超帽任务',
      budgetMessages: 1,
      tools: [],
    });
    const result = await settle(outcome);
    expect(result.status).toBe('failed');
    expect(result.status === 'failed' && result.reason).toContain('issue 消息预算上限已用完');
    expect(result.status === 'failed' && result.messagesUsed).toBeGreaterThanOrEqual(1);
    factory.dispose();
    await rt.shutdown();
  });

  it('⑦ 流停滞纵深（04 §3.8.3 第三判据）：run 在飞零 durable 推进超帽 → abort 归因 hung → failed『流停滞 watchdog 收口』（不停靠）', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    // 时滞帽注窄值 60ms（流层 idle 帽装配缺省 5min——本景在毫秒尺度独走，
    // 恰验纵深独立于主防的分层语义）；池恒 afford 隔离预算判据
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
      stallTimeoutMs: 60,
    });

    // 挂起响应（honor signal）：种子 user/message 落账后 run 停滞——零 durable
    // 推进超 60ms → 第三判据 abort → hung 归因第四臂
    faux.setResponses([hangHonoringSignal()]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '停滞任务',
      budgetMessages: 50,
      tools: [],
    });
    const driver = stack.manager.driverOf(sessionId)!; // 在飞期捕获（终态 retire 后 driverOf 缺席）
    const result = await settle(outcome);
    expect(result.status).toBe('failed');
    expect(result.status === 'failed' && result.reason).toContain('流停滞 watchdog 收口');
    // 不停靠律：终态 failed 非悬置，单会话收口 retire（与 budget 停靠臂分立）
    expect(driver.dismantled).toBe(true);
    expect(stack.manager.isOpen(sessionId)).toBe(false);
    factory.dispose();
    await rt.shutdown();
  });

  it('⑧ 时滞帽治停滞不治总时长：durable 事件逐段推进（每段 < 帽、总时长 > 帽）不误杀 → completed', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    // 整名族工具无策略表条目 = 照问（04 §9）——headless 无审批后端即答拒会把
    // 本景误判 needs-human，故注 allow 条目免问（非 fs 族 pattern 忽略）
    const { faux, stack } = rigStack(rt, ws, { toolPolicy: [{ tool: 'issue_slow_probe', decision: 'allow' }] });
    const afford = mutableAfford(true);
    // 每段慢工具时长与时滞帽（两常量成对——余量账见下）
    const STEP_MS = 240;
    const STALL_CAP_MS = 840;
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
      // 余量账（2026-10-09 CI run 37813819227 coverage 腿 flake 后 60/120 → 80/200；
      // 2026-12-02 定时 CI run 46917552892 flaky-probe 腿第二轮再破 → 240/840）：
      // 段间隔 ≈ sleep + 管线开销，须 < 帽；总时长 ≥ 4×sleep（四段慢工具，管线
      // 开销只会加长），须 > 帽。两侧不对称：总时长侧由构造恒成立（4×240=960 >
      // 840，余量 120ms 不随机器快慢变），帽可以尽量往总时长侧靠——段间隔侧余量
      // 840−240=600ms（2.5×sleep）全给管线抖动。原「两侧余量等量」通式
      // cap=(段数+1)/2×sleep 把一半余量留给了不需要的一侧：80/200 时段间隔侧只有
      // 120ms，慢机上单段管线开销超它即被误杀（破帽 = 机器慢，不是被测行为错）。
      stallTimeoutMs: STALL_CAP_MS,
    });

    // 四段工具环（每段慢工具 STEP_MS）：种子 → toolCall assistant（durable）→
    // STEP_MS → tool/result（durable）→ toolCall → … ×4 → 终答。
    // 总时长 ≥ 960ms > 帽 840ms，但任意两 durable 事件间隔 ~240ms + 管线开销
    // < 帽——末位事件 time 逐段刷新钟，不误杀（帽停滞不帽时长的 durable 级锁）
    const slowTool = (): ToolDefinition => ({
      name: 'issue_slow_probe',
      description: `慢探针（${STEP_MS}ms——durable 推进间隔制造位）`,
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        await sleep(STEP_MS);
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    });
    faux.setResponses([
      () => toolCallOf('t-slow-1', 'issue_slow_probe', {}),
      () => toolCallOf('t-slow-2', 'issue_slow_probe', {}),
      () => toolCallOf('t-slow-3', 'issue_slow_probe', {}),
      () => toolCallOf('t-slow-4', 'issue_slow_probe', {}),
      () => messageOf('分段推进完成'),
    ]);
    const { outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '分段长活',
      budgetMessages: 50,
      tools: [slowTool()],
    });
    const result = await settle(outcome, 8000);
    // 断言消息带终态 reason——再 flare 时可直接定性是哪一臂收口（watchdog 归因文案 / 其它失败因）
    expect(result.status, `终态 reason：${result.status === 'failed' ? result.reason : '（非 failed）'}`).toBe(
      'completed',
    ); // 总时长超帽不误杀（对照 ⑦ 零推进景）
    factory.dispose();
    await rt.shutdown();
  });

  // ── ⑬ 排队不计停滞钟（63 轮件 C——修前红锚）────────────────────────────
  // watchdog 第三判据（hung）把 kick 排队等待计入停滞钟：宿主 run 帽满时
  // driver.submit 进排队段（queuedKickCount 自增 + await gate.acquire——
  // currentRun 未置位即 driver.running false），种子 durable 落账在起跑后
  // → 排队期 eventsOf() 零增量、lastAdvanceMs() 钉死在 submit 时刻——排队
  // 越帽即被误归因 hung（04 §3.8.3 执法域 = issue 会话在飞期，排队期不在
  // 飞）。修前链：watchdog abort（无在飞 → abortRequestedValue 记忆）→
  // 取位重验①命中记忆 → 零 LLM aborted 终局 → failed『流停滞 watchdog
  // 收口』——从未起跑的 run 被误归因。修后：判据加在飞门（driver.running）
  // ——排队等待不计钟，取位起跑后正常结算。 ──
  it('⑬ 排队不计停滞钟（63 轮件 C——修前红）：宿主 run 帽 1 下次 run 排队越帽 watchdog 不越域收口——取位起跑后正常结算 completed', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    // 宿主 run 并发帽 1（maxConcurrentRuns——宿主级 FIFO 闸单源）：首 run
    // 在飞占位期间，次 issue run 的 submit 必进驱动排队段
    const { faux, stack } = rigStack(rt, ws, {
      maxConcurrentRuns: 1,
      // 占位工具整名 allow 条目（同 ⑧ 注：整名族无条目 = 照问，headless 无
      // 审批后端即答拒会把占位 run 误判 needs-human）
      toolPolicy: [{ tool: 'issue_hold_probe', decision: 'allow' }],
    });
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
      // 时滞帽 400ms：排队等待（八环 × ≥80ms ≥ 640ms）必越帽；而首 run 每
      // 环落 assistant/message + tool/result 两笔 durable 事件、自身停滞钟
      // 逐环刷新不越帽——两侧分离正是本景要证的在飞期限域
      stallTimeoutMs: 400,
    });

    // 首 run（占位方）：八环慢工具 + 终答——占位总时长 ≥640ms > 帽 400ms，
    // 期间自身 durable 逐环推进（pollMs 5ms 下 watchdog 逐帧看钟）
    const HOLD_ROUNDS = 8;
    const holdTool = (): ToolDefinition => ({
      name: 'issue_hold_probe',
      description: '占位探针（80ms——首 run 占位时长制造位）',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        await sleep(80);
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    });
    // faux 响应脚本全局 FIFO：占位方先消费八环 toolCall + 终答（共 9 拍），
    // 次方取位后消费末拍——跨会话消费序与取位序同构（帽 1 下必然）
    faux.setResponses([
      ...Array.from({ length: HOLD_ROUNDS }, (_, i) => () => toolCallOf(`t-hold-${i}`, 'issue_hold_probe', {})),
      () => messageOf('占位完成'),
      () => messageOf('排队后完成'),
    ]);
    const first = await factory.startHeadless({
      cwd: ws,
      prompt: '占位任务',
      budgetMessages: 50,
      tools: [holdTool()],
    });
    const driver1 = stack.manager.driverOf(first.sessionId)!;
    await until(() => driver1.running); // 首 run 真起跑占位（宿主唯一 run 位）

    // 次 run（排队方）：submit 即入排队段——currentRun 未置位（driver.running
    // false）、种子未落账（eventsOf 零增量）→ lastAdvanceMs 钉死在 submit
    // 时刻（修前红的误判锚）
    const second = await factory.startHeadless({
      cwd: ws,
      prompt: '排队任务',
      budgetMessages: 50,
      tools: [],
    });
    const driver2 = stack.manager.driverOf(second.sessionId)!; // 排队期捕获（终态 retire 后 driverOf 缺席）

    // 排队窗实证：首 run 已推进 ≥2 环（≈160ms+，期间次方 watchdog tick 数十
    // 次已跑）而次 run 仍在排队（在飞位缺席）——排队等待越帽的窗口内第三
    // 判据若越域执法（修前形）此刻已落 abort 记忆
    await until(() => driver1.session.events().filter((e) => e.type === 'assistant/message').length >= 2);
    expect(driver2.running).toBe(false); // 排队段在飞位缺席（currentRun 未置位）

    // 释放位 = 首 run 脚本自尽（八环后终答）：占位 run completed → FIFO 取位
    // → 次 run 起跑。修前红锚：排队期 abort 记忆 → 取位重验①零 LLM aborted
    // → 归因 hung → failed『流停滞 watchdog 收口（距上次 durable 事件超
    // 400ms）』；修后：排队不计停滞钟 → 正常起跑结算
    const firstResult = await settle(first.outcome, 8000);
    expect(firstResult.status).toBe('completed'); // 占位方不受连坐（自身 durable 逐环推进）
    const secondResult = await settle(second.outcome, 8000);
    expect(secondResult.status).toBe('completed'); // 修前红位：failed『流停滞 watchdog 收口』
    expect(secondResult.status === 'completed' && secondResult.summary).toBe('排队后完成');
    factory.dispose();
    await rt.shutdown();
  });

  it('⑥ needs-human：completed 但存在被拒审批（无后端 notify 化到底即答 cancel）→ 改判 needs-human', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    // write 需审批 + 零审批后端 → askFace notify 化到底自报 unavailable（无人
    // 值守结构态，2026-09-13 真模型实测批修——修前误答 cancel）→ approval/
    // decided {decision:'unavailable'} durable 落账；拒后模型收口 stop →
    // completed 改判 needs-human（闭集载荷判定不猜文本）
    faux.setResponses([
      () => toolCallOf('t-write', 'write', { path: 'out.txt', content: 'x' }),
      () => messageOf('写不了，收工'),
    ]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '写文件任务',
      budgetMessages: 50,
      tools: [],
    });
    const driver = stack.manager.driverOf(sessionId)!; // 在飞期捕获（终态 retire 后 driverOf 缺席）
    const result = await settle(outcome);
    expect(result.status).toBe('needs-human');
    expect(result.status === 'needs-human' && result.reason).toContain('审批被拒');
    // 判据纯事件载荷：approval/decided decision 'unavailable' 在场（不是文本猜测）
    const decided = driver.session.events().filter((e) => e.type === 'approval/decided');
    expect(decided.length).toBeGreaterThanOrEqual(1);
    expect((decided[0]?.data as { decision?: string } | undefined)?.decision).toBe('unavailable');
    factory.dispose();
    await rt.shutdown();
  });

  it('⑦ 广播注入形（u-3——04 §5 定形注①）：停靠登记入宿主件 + 宿主件唤醒续跑 + 工厂 dispose 不连坐宿主件', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(false); // 起跑前日池尽
    // 宿主级单真身（装配根同构注入——ownsBroadcast=false 形）：与工厂同源
    // canAfford 电平，pollMs 5
    const broadcast = createBudgetBroadcast({ canAfford: afford.canAfford, pollMs: 5 });
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
      broadcast, // 注入形——工厂只持登记面，不自建不代管
    });

    faux.setResponses([() => messageOf('注入形续跑')]);
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '注入形任务',
      budgetMessages: 50,
      tools: [],
    });
    // 停靠成立：登记入宿主件（size 1——三停靠面同播的正位）+ 落词
    expect(await isPending(outcome)).toBe(true);
    await until(() => broadcast.size() === 1);
    expect(
      stack.manager
        .driverOf(sessionId)!
        .session.events()
        .some((e) => e.type === 'session/paused'),
    ).toBe(true);

    // 宿主件电平判唤醒（升格后真源——非工厂私有 watcher）→ 续跑完成
    afford.set(true);
    const result = await settle(outcome);
    expect(result).toEqual({ status: 'completed', messagesUsed: 1, summary: '注入形续跑' });
    expect(broadcast.size()).toBe(0); // 唤醒侧同笔摘——空登记面

    // 工厂 dispose 不连坐宿主件（注入形 ownsBroadcast=false——宿主件归
    // 装配根 registerCloser 收口；缺省形才自建自收）
    factory.dispose();
    expect(() => broadcast.register({ wake: () => {} })).not.toThrow();
    broadcast.dispose(); // 测试自收口
    await rt.shutdown();
  });

  it('⑧ 车道兑现（修前红——04 §5 车道兑现笔射程勘正 + 四役补笔）：首跑与唤醒轮桥接落账 priority=background + 后台日池如实计入', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(true);
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    // 带计量的 faux assistant（桥接窗扫的计量源——usage 非零可断言池计入面）
    const metered = (input: number, output: number): PiAssistantMessage =>
      ({
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        usage: { input, output, cacheRead: 0, cacheWrite: 0, totalTokens: input + output },
        stopReason: 'stop',
        timestamp: 1,
      }) as unknown as PiAssistantMessage;

    // —— 首跑腿（runRound 首跑分支：source plugin:core:issue 不带唤醒位）——
    faux.setResponses([() => metered(30, 12)]);
    const first = await factory.startHeadless({ cwd: ws, prompt: '车道首跑', budgetMessages: 50, tools: [] });
    expect((await settle(first.outcome)).status).toBe('completed');

    // —— 唤醒腿（runRound 唤醒分支全路径：起跑前池尽停靠 → budget_extended
    //    唤醒续跑同会话——backgroundWake:true 腿同置车道）——
    afford.set(false);
    faux.setResponses([() => metered(10, 5)]);
    const second = await factory.startHeadless({ cwd: ws, prompt: '车道唤醒', budgetMessages: 50, tools: [] });
    expect(await isPending(second.outcome)).toBe(true); // 停靠悬置（未 submit）
    afford.set(true); // 日池恢复 → 广播件唤醒续跑
    expect((await settle(second.outcome)).status).toBe('completed');

    // 事件字面锁：两会话流 llm/usage 笔 priority = background（修前红锚：
    // 起跑未声明车道 → 桥接 receipt.backgroundLane 恒 false → foreground——
    // 起跑前池检/watchdog 与预警 ratio 消费的后台日池对 issue 自身消耗失明）
    await rt.persistence.flush();
    const pensOf = (sessionId: string): Record<string, unknown>[] =>
      rt.persistence.store
        .queryEvents({ sessionId, types: ['llm/usage'], sinceMs: 0 })
        .events.map((e) => e.data as Record<string, unknown>);
    const firstPens = pensOf(first.sessionId);
    const secondPens = pensOf(second.sessionId);
    expect(firstPens).toHaveLength(1);
    expect(secondPens).toHaveLength(1);
    for (const pen of [firstPens[0]!, secondPens[0]!]) {
      expect(pen['priority']).toBe('background');
      expect(String(pen['callId'])).toMatch(/^run:.+:\d+$/); // run 路桥接同源
    }

    // 消费面闭环：当日后台池如实计入（修前红锚：spent 恒 0；数值面与转抄笔
    // 同源断言——faux 计量动态取转抄值，不硬编）
    const ledgerTotal = [firstPens[0]!, secondPens[0]!].reduce((sum, pen) => {
      const usage = pen['usage'] as { input: number; output: number };
      return sum + usage.input + usage.output;
    }, 0);
    expect(stack.llm.backgroundUsage().spent).toBe(ledgerTotal);
    expect(stack.llm.backgroundUsage().spent).toBeGreaterThan(0); // 计入面非零（主锁）
    factory.dispose();
    await rt.shutdown();
  });

  it('⑨ 停机窗 inject 回执 = 停靠保持（修前红——03 §10.7 五役定形补笔）：dismantle 态广播唤醒 → inject 收执 → paused-retain 非 failed', async () => {
    const { rt } = rigRuntime();
    const ws = rigWorkspace();
    const { faux, stack } = rigStack(rt, ws);
    const afford = mutableAfford(false); // 起跑前日池尽 → 停靠
    const factory = createIssueSessionFactory({
      stack,
      canAfford: afford.canAfford,
      warn: () => {},
      pollMs: 5,
    });

    faux.setResponses([() => messageOf('不应起跑')]); // 若误起跑即露馅（inject 不起 run 零消费）
    const { sessionId, outcome } = await factory.startHeadless({
      cwd: ws,
      prompt: '停机窗任务',
      budgetMessages: 50,
      tools: [],
    });
    expect(await isPending(outcome)).toBe(true); // 停靠成立（outcome 悬置）
    const driver = stack.manager.driverOf(sessionId)!; // 停靠态捕获（dismantle 后 driverOf 缺席——断言面持引用）

    // 停机 closer drain 窗复刻（装配根注册序即 drain 序的真窗）：conversation-
    // manager closer 已跑（全量 dismantle——driver 停摆）而 budget-broadcast
    // closer 未跑（工厂私有广播件仍活）——正是两 closer 之间的窗
    stack.manager.dispose();
    expect(driver.dismantled).toBe(true);

    // 窗内电平翻真：广播 watcher 唤醒停靠项 → runRound 起跑 → dismantle 态
    // driver.submit 经 inject 通道（04 §4 三通道路由单源）返 {status:'injected'}
    // ——只落 durable 账不起 run
    afford.set(true);
    const result = await settle(outcome);
    // 修前红锚：此形落 failed『提交未起跑（injected——理论不达防御位…）』
    // → issue 服务 failed 收口 = worktree clean + 失败回执——丢失停靠保留
    // 语义；修后 = paused-retain（worktree 与授予保留、orphanScan 再入——
    // issue 服务 paused 分现成承载）
    expect(result.status).toBe('paused');
    expect(result.status === 'paused' && result.reason).toContain('停靠保留');
    // 唤醒输入非丢失（规范笔「随下次启动带入」）：inject 通道 durable 落账
    // user/message（source 'budget-extended'——下次启动 timeline 重播种带入）
    const injected = driver.session
      .events()
      .find((e) => (e.data as { source?: string } | undefined)?.source === 'budget-extended');
    expect(injected?.type).toBe('user/message');
    factory.dispose();
    await rt.shutdown();
  });

  // ── 浮动 promise 三位收口（59 轮件 A-3——58 轮件② goal 停靠 catch 同族）：
  // runRound 的 try 只包 submit 位，parkNow 落词（session.append 写链熔断
  // PERSIST_WRITE_EXHAUSTED 可同步抛）与 finish（manager.retire 排干可同步
  // 重抛）都在 try 外——修前两处 `void runRound(...)` 裸弃置 = 拒面无人接
  // → unhandledRejection（崩溃编舞 exit(1) 杀 daemon）+ outcome 永悬（编排层
  // await 永挂）。mock 只停在 deps 注入位（stack.manager/driver.session 桩
  // ——goal 件 fakeConversationStack 同族先例）；unhandledRejection 探针镜像
  // 58 轮件② 测试形。 ──

  it('⑩ 浮动 promise 收口·首跑位（59 轮件 A-3）：parkNow 落词位抛错（写链熔断形）经 fireRound catch 落 warn + outcome 兜底 failed——零 unhandledRejection', async () => {
    // 首跑位（原 :402）：canAfford false → 起跑前池检 → parkNow 落词位抛
    //（append 桩注入——PERSIST_WRITE_EXHAUSTED 同步抛形的复刻）
    const events: Array<{ type: string; data?: unknown; time: number }> = [
      { type: 'assistant/message', data: { content: [{ type: 'text', text: 'ok' }] }, time: Date.now() },
    ];
    const fakeDriver = {
      session: {
        append: (_type: string, _data: unknown) => {
          throw new Error('写链熔断（测试注入）');
        },
        events: () => events,
      },
      submit: async () => ({ status: 'completed' }),
      abort: () => {},
    };
    const fakeStack = {
      manager: {
        create: () => ({ driver: fakeDriver, sessionId: 's-issue-a3a' }),
        retire: () => {},
      },
    } as unknown as ConversationStack;
    const warns: string[] = [];
    // unhandledRejection 观测位（修前红锚之一：浮动 promise 拒面外漏即捕获）
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    let factory: ReturnType<typeof createIssueSessionFactory> | undefined;
    try {
      factory = createIssueSessionFactory({
        stack: fakeStack,
        canAfford: () => false, // 起跑前池尽——parkNow 即触发（首跑位）
        warn: (m) => warns.push(m),
        pollMs: 5,
      });
      const { outcome } = await factory.startHeadless({
        cwd: '/tmp/ws-a3a',
        prompt: '首跑任务',
        budgetMessages: 50,
        tools: [],
      });
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 拒面传播 + unhandledRejection 判定窗
      expect(unhandled).toEqual([]); // 修前红锚之一：零外漏（daemon exit(1) 触发面清零）
      // 修后绿锚一：warn 留痕（防御位报备 + 拒因如实透传）
      expect(warns.some((m) => m.includes('issue 会话 run 收口异常（防御位）') && m.includes('写链熔断'))).toBe(true);
      // 修后绿锚二：outcome 兜底 failed（修前红锚之二：永悬 → settle 超时）
      const result = await settle(outcome);
      expect(result.status).toBe('failed');
      expect(result.status === 'failed' && result.reason).toContain('会话编排异常（防御位）');
      expect(result.status === 'failed' && result.reason).toContain('写链熔断');
    } finally {
      process.removeListener('unhandledRejection', onUnhandled); // 先解绑防污染其它例
      factory?.dispose();
    }
  });

  it('⑪ 浮动 promise 收口·唤醒位（59 轮件 A-3）：wake() 再停靠落词位抛错同经 fireRound catch——warn + outcome failed + 零外漏', async () => {
    // 唤醒位（原 :391）与首跑位同一 catch 单源：首停靠落词成功 → 广播注入
    // 面捕获 entry → 手动 wake()（watcher 电平判触发形的 seam 复刻）→ 唤醒轮
    // 起跑前池检再停靠 → 复停靠窗落词位抛
    const events: Array<{ type: string; data?: unknown; time: number }> = [];
    let appendBroken = false;
    const fakeDriver = {
      session: {
        append: (type: string, data: unknown) => {
          if (appendBroken) throw new Error('复停靠写链熔断（测试注入）');
          events.push({ type, data, time: Date.now() });
        },
        events: () => events,
      },
      submit: async () => ({ status: 'completed' }),
      abort: () => {},
    };
    const fakeStack = {
      manager: {
        create: () => ({ driver: fakeDriver, sessionId: 's-issue-a3b' }),
        retire: () => {},
      },
    } as unknown as ConversationStack;
    const registered: BudgetBroadcastEntry[] = [];
    const broadcast = {
      register: (entry: BudgetBroadcastEntry) => registered.push(entry),
      unregister: (_entry: BudgetBroadcastEntry) => {},
      size: () => registered.length,
      dispose: () => {},
    };
    const warns: string[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    let factory: ReturnType<typeof createIssueSessionFactory> | undefined;
    try {
      factory = createIssueSessionFactory({
        stack: fakeStack,
        canAfford: () => false, // 恒池尽：首停靠即成立；唤醒轮起跑前池检同判尽 → 复停靠
        warn: (m) => warns.push(m),
        pollMs: 5,
        broadcast, // 注入面（deps 位）：捕获 entry 供手动 wake
      });
      const { outcome } = await factory.startHeadless({
        cwd: '/tmp/ws-a3b',
        prompt: '唤醒任务',
        budgetMessages: 50,
        tools: [],
      });
      await until(() => registered.length === 1); // 首停靠落登记（首笔落词成功）
      appendBroken = true; // 复停靠窗写链熔断 armed
      registered[0]!.wake(); // 唤醒位触发（watcher 电平判同形——先摘登记再 runRound）
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 拒面传播 + 判定窗
      expect(unhandled).toEqual([]); // 修前红锚之一：唤醒位浮动 promise 拒面零外漏
      expect(warns.some((m) => m.includes('issue 会话 run 收口异常（防御位）') && m.includes('复停靠写链熔断'))).toBe(
        true,
      );
      const result = await settle(outcome); // 修前红锚之二：永悬 → settle 超时
      expect(result.status).toBe('failed');
      expect(result.status === 'failed' && result.reason).toContain('会话编排异常（防御位）');
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
      factory?.dispose();
    }
  });

  it('⑫ finish 半程兜底（59 轮件 A-3）：retire 同步重抛（排干炸形）→ outcome 裸 settle 不永悬 + warn + 零外漏', async () => {
    // finish 内 settleOutcome 在 retire 之后——retire 抛则 finished=true 而
    // settleOutcome 未达：修前 outcome promise 永悬（编排层 await 永挂）+
    // unhandledRejection 双漏；fireRound catch 的裸 settleOutcome 兜底
    //（deferred 双 resolve 幂等无害——messagesUsed() 此刻值诚实）
    const events: Array<{ type: string; data?: unknown; time: number }> = [
      { type: 'assistant/message', data: { content: [{ type: 'text', text: 'ok' }] }, time: Date.now() },
    ];
    const fakeDriver = {
      session: {
        append: () => {},
        events: () => events,
      },
      submit: async () => ({ status: 'completed' }),
      abort: () => {},
    };
    let retired = false;
    const fakeStack = {
      manager: {
        create: () => ({ driver: fakeDriver, sessionId: 's-issue-a3c' }),
        retire: (_sessionId: string) => {
          retired = true;
          throw new Error('排干重抛（测试注入）');
        },
      },
    } as unknown as ConversationStack;
    const warns: string[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    let factory: ReturnType<typeof createIssueSessionFactory> | undefined;
    try {
      factory = createIssueSessionFactory({
        stack: fakeStack,
        canAfford: () => true, // 起跑 → completed → finish → retire 重抛（半程形）
        warn: (m) => warns.push(m),
        pollMs: 5,
      });
      const { outcome } = await factory.startHeadless({
        cwd: '/tmp/ws-a3c',
        prompt: '半程收口任务',
        budgetMessages: 50,
        tools: [],
      });
      await new Promise((resolve) => void setTimeout(resolve, 50)); // 拒面传播 + 判定窗
      expect(unhandled).toEqual([]); // 修前红锚之一：retire 拒面零外漏
      const result = await settle(outcome); // 修前红锚之二：settleOutcome 未达 → 永悬 → settle 超时
      expect(result.status).toBe('failed');
      expect(result.status === 'failed' && result.reason).toContain('会话编排异常（防御位）');
      expect(result.status === 'failed' && result.reason).toContain('排干重抛');
      expect(result.status === 'failed' && result.messagesUsed).toBe(1); // 此刻值诚实（事件账现读）
      expect(retired).toBe(true); // finish 前半程已执行（半程形非全弃）
      expect(warns.some((m) => m.includes('issue 会话 run 收口异常（防御位）'))).toBe(true);
    } finally {
      process.removeListener('unhandledRejection', onUnhandled);
      factory?.dispose();
    }
  });
});
