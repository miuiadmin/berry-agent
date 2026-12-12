/**
 * host — 钩子守卫作用域全真装配锁（03 §3.4「执法载体作用域勘正」落码锁 (d)(f)）。
 *
 * 缺陷形（修前）：钩子派发段守卫是进程级深度计数——进程内任一派发在飞期间，
 * 与它没有调用链关系的模型调用一律被拒 `LLM_CALL_IN_HOOK`。全真装配下两种生产
 * 可达形：
 *  - (d) 多会话同进程：会话 A 的 `tools_pre_execute` 守门行（写意图 → `await
 *    capture`：工作区递归遍历 + 逐文件读哈希 + blob / manifest 落库，窗跨 I/O）
 *    在飞时，会话 B 的普通 run 主 loop 请求被拒 → run 直接失败；会话 B 的停靠拍
 *    阈值压缩摘要调用被拒 → `compaction/end{failed}`。
 *  - (f) 单会话背靠背提交：六次 `await submitText` 提交间零让出，阈值压缩排队体
 *    （微任务形）落在结算拍 `llm/usage` 落账所致的 `session/event` 派发窗内 →
 *    摘要调用被拒 → `compaction/end{failed}`。配套不变锁 = 同夹具每次提交后让出
 *    宏任务级间隔（600ms）→ 全 completed。
 * 窗的作用域 = 该次派发的异步语境：与派发无调用链关系的续体读窗外。
 *
 * 夹具（全真装配 `noPlugins: false`；mock 只停在模型层 faux——断言不落在生成
 * 文本上）：会话 A 工作区铺 400 文件（守门 capture 的 walk + 读哈希 + 落库跨多个
 * 宏任务——窗宽百毫秒级，远大于 B 路径的毫秒级时延）、铺一轮已收口 durable 史
 * （守门判据 4 的边界推进前提）；守门瀑布经 `tools_pre_execute` 真入口起跑后固定
 * 短等 20ms 再提交 B（真守卫无在飞只读面）。每次模型请求到达 provider 的时刻经
 * faux 应答工厂记录——断言 B 的模型请求落在守门在飞期内（重叠实证，防空转）。
 * 后台日池置 0（`BERRY_AGENT_BACKGROUND_BUDGET_TOKENS`）：沉淀类后台单发在预算
 * 闸即拒、不占 provider 应答队列。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import { fauxProvider } from '../llm/index.js';
import type { GateInput } from '../contracts/index.js';
import type { GoalService } from '../../plugins/goal/index.js';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** faux 终态消息（用量非零——阈值压缩按 token 判阈） */
const withUsage = (text: string): PiAssistantMessage =>
  ({
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: { input: 2, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3 },
    stopReason: 'stop',
    timestamp: 1,
  }) as unknown as PiAssistantMessage;

/** 模型请求观测：每次请求到达 provider 的时刻（应答工厂在模型层执行） */
interface ModelProbe {
  readonly callTimes: number[];
}
/** 通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规文本——主 loop 与摘要单发共用 */
const VALID_REPLY_TEXT = [
  '1. 任务概述：推进了一步——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接。',
  '2. 关键决策：维持钩子派发作用域按异步语境隔离，不干扰无关会话的主对话请求与停靠拍阈值压缩。',
  '3. 未竟事项：继续验证多会话并发与背靠背提交下的压缩落账顺序，确保全量 compaction/end 均完成。',
  '4. 工具与文件痕迹：已检查钩子守卫、单发补全与压缩服务装配位，确认事件序列与异步上下文绑定正确。',
  '5. 下一步建议：完成全部全真装配回归锁验证并复核所有自动化门禁，确保改动干净可追溯且零回归。',
  '附注：本测试文本严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进。附加核查清单：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸（空拒与截断拒与过短拒与模板拒）、连续失败指数冷却与强制截断最旧轮次降级路均按既定规范保持完整一致性，确保本测试夹具正文稳健满足五段结构与最小字符下限要求且远低于两倍预算上限。',
].join('\n');

function makeFaux(probe: ModelProbe, provider: string): ReturnType<typeof fauxProvider> {
  const faux = fauxProvider({ provider, models: [{ id: 'm1' }] });
  faux.setResponses(
    Array.from({ length: 200 }, () => () => {
      probe.callTimes.push(Date.now());
      return withUsage(VALID_REPLY_TEXT);
    }),
  );
  return faux;
}

/** 守门工作区文件数（capture 的 walk + 读哈希 + 落库时长 = 窗宽） */
const GATE_FILES = 400;
/** 守门起跑后提交 B 前的固定短等（守门 handler 已进入 await capture） */
const GATE_HEAD_START_MS = 20;
/** 压缩排干判据的静默窗（连续该时长无新 compaction 事件 = 队列已空） */
const COMPACTION_QUIET_MS = 600;

/** 铺工作区文件 */
function seedWorkspace(dir: string, files: number): void {
  for (let i = 0; i < files; i += 1) writeFileSync(join(dir, `f${i}.txt`), `x${i}`);
}

/** 铺一轮已收口 durable 史（守门判据 4 的边界推进前提） */
async function primeClosedTurn(assembly: AssemblySuccess, sessionId: string): Promise<void> {
  const log = assembly.stack.driverOf(sessionId)!.session;
  log.append('turn/start', {});
  log.append('user/message', { content: '写前一轮', source: 'user' });
  log.append('assistant/message', {
    content: [{ type: 'text', text: '答' }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
  });
  log.append('turn/end', { reason: 'completed' });
  await assembly.runtime.persistence.flush();
}

/** 起守门瀑布（写意图载荷——生产管道同形入口；不等待整链），记起止时刻 */
function startGate(assembly: AssemblySuccess, sessionId: string): { startedAt: number; settled: Promise<number> } {
  const startedAt = Date.now();
  const settled = assembly.dispatch
    .waterfall<GateInput>('tools_pre_execute', {
      tool: { name: 'probe-write', effect: 'write' } as GateInput['tool'],
      args: {},
      toolCallId: `c-${startedAt}`,
      mutated: false,
      sessionId,
    })
    .then(
      () => Date.now(),
      () => Date.now(),
    );
  return { startedAt, settled };
}

/** 装配（全真——核心件全装；模型层 faux） */
async function assembleScope(
  dataDir: string,
  provider: string,
  probe: ModelProbe,
  extra?: { goalServiceSink: (service: GoalService) => void },
): Promise<AssemblySuccess> {
  const faux = makeFaux(probe, provider);
  const assembly = await assembleHostStack({
    runtime: { dataDir },
    noPlugins: false,
    debug: false,
    version: 'test',
    providers: [faux.provider],
    model: `${provider}/m1`,
    ...(extra?.goalServiceSink ? { goalServiceSink: extra.goalServiceSink } : {}),
    env: { BERRY_AGENT_BACKGROUND_BUDGET_TOKENS: '0' },
  });
  if (!assembly.ok) throw new Error(`装配失败：${assembly.message}`);
  return assembly;
}

/** 日志事件读面（只读位——seq / type / data） */
interface LogEvent {
  readonly seq: number;
  readonly type: string;
  readonly data: unknown;
}
interface CompactionEnd {
  readonly seq: number;
  readonly reason: string;
  readonly error?: string;
}

/** 一段日志事件里的 compaction/end（seq + reason + error） */
function compactionEndsOf(events: readonly LogEvent[]): CompactionEnd[] {
  return events
    .filter((e) => e.type === 'compaction/end')
    .map((e) => ({ seq: e.seq, ...(e.data as { reason: string; error?: string }) }));
}

/** 取一段日志事件后新落的 compaction/end，并等压缩队列排干（静默窗内无新起拍） */
async function compactionEndsAfter(
  log: { events(): readonly LogEvent[] },
  fromIndex: number,
  capMs: number,
): Promise<CompactionEnd[]> {
  const deadline = Date.now() + capMs;
  let lastSeen = -1;
  let quietSince = Date.now();
  for (;;) {
    const fresh = log
      .events()
      .slice(fromIndex)
      .filter((e) => e.type === 'compaction/start' || e.type === 'compaction/end');
    if (fresh.length !== lastSeen) {
      lastSeen = fresh.length;
      quietSince = Date.now();
    }
    const starts = fresh.filter((e) => e.type === 'compaction/start').length;
    const ends = fresh.filter((e) => e.type === 'compaction/end').length;
    if (starts === ends && ends > 0 && Date.now() - quietSince >= COMPACTION_QUIET_MS) break;
    if (Date.now() > deadline) break;
    await sleep(10);
  }
  return compactionEndsOf(log.events().slice(fromIndex));
}

/** 断言一段 compaction/end 全部 completed（笔数不写死；非空转） */
function expectAllCompleted(ends: readonly CompactionEnd[]): void {
  expect(ends.length).toBeGreaterThan(0); // 非空转：确有阈值压缩起拍
  expect(ends.filter((e) => e.reason !== 'completed')).toEqual([]); // 不写死笔数
}

describe('(d) 全真装配：会话 A 守门在飞 × 会话 B（窗的作用域 = 该次派发的异步语境）', () => {
  it('会话 B 普通 run → completed（修前：主 loop 请求被拒 LLM_CALL_IN_HOOK、run failed）', async () => {
    const dataDir = tmpDir('hookguard-d1-');
    const wsA = tmpDir('hookguard-d1-wsA-');
    const wsB = tmpDir('hookguard-d1-wsB-');
    seedWorkspace(wsA, GATE_FILES);
    const probe: ModelProbe = { callTimes: [] };
    const assembly = await assembleScope(dataDir, 'faux-hookguard-d1', probe);
    try {
      const { sessionId: sessionA } = assembly.stack.manager.create({ workspaceRoot: wsA });
      await primeClosedTurn(assembly, sessionA);
      const { sessionId: sessionB } = assembly.stack.manager.create({ workspaceRoot: wsB });
      const gate = startGate(assembly, sessionA);
      await sleep(GATE_HEAD_START_MS);
      // B 的普通 run：与 A 的守门派发没有调用链关系 → 窗外
      const submittedAt = Date.now();
      const result = await assembly.stack.submitText(sessionB, '你好 B', { source: 'user' });
      const gateEndedAt = await gate.settled;
      expect((result as { errorMessage?: string } | undefined)?.errorMessage).toBeUndefined();
      expect(result?.status).toBe('completed');
      // 重叠实证：B 的主 loop 请求（提交后的首个 provider 请求）落在守门在飞期内
      const bCall = probe.callTimes.find((t) => t >= submittedAt);
      expect(bCall).toBeDefined();
      expect(gate.startedAt).toBeLessThan(bCall!);
      expect(bCall!).toBeLessThan(gateEndedAt);
    } finally {
      await assembly.runtime.shutdown();
    }
  }, 60_000);

  it('会话 B 停靠拍阈值压缩 → compaction/end completed（修前：failed）', async () => {
    const dataDir = tmpDir('hookguard-d2-');
    const wsA = tmpDir('hookguard-d2-wsA-');
    const wsB = tmpDir('hookguard-d2-wsB-');
    seedWorkspace(wsA, GATE_FILES);
    const probe: ModelProbe = { callTimes: [] };
    let goalService: GoalService | undefined;
    const assembly = await assembleScope(dataDir, 'faux-hookguard-d2', probe, {
      goalServiceSink: (service) => {
        goalService = service;
      },
    });
    try {
      // —— 会话 B：goal 会话，备到「下一拍即停靠」——
      const { sessionId: sessionB } = assembly.stack.manager.create({ workspaceRoot: wsB });
      await goalService!.activate({ sessionId: sessionB, objective: 'B', schedule: 'every:30m', budgetMessagesCap: 3 });
      const face = assembly.stack.compactionSlots.bindForPlugin({
        pluginId: 'hookguard-probe',
        inLoadWindow: () => true,
      });
      face.setConfig({ thresholdRatio: 10, cooldownMs: 0, tailKeep: 2 }); // 备拍期不触发压缩
      for (let i = 1; i <= 3; i += 1) await assembly.stack.submitText(sessionB, `推进 ${i}`, { source: 'user' });
      face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 }); // 停靠拍即过阈（②1 需同放宽下限）
      const logB = assembly.stack.driverOf(sessionB)!.session;
      const before = logB.events().length;

      // —— 会话 A：守门瀑布起跑（checkpoint gate 开窗 + await capture）——
      const { sessionId: sessionA } = assembly.stack.manager.create({ workspaceRoot: wsA });
      await primeClosedTurn(assembly, sessionA);
      const gate = startGate(assembly, sessionA);
      await sleep(GATE_HEAD_START_MS);

      // —— 会话 B：停靠拍（零模型请求的 pre_step 刹停）→ 结算拍阈值压缩 ——
      const callsBefore = probe.callTimes.length;
      await assembly.stack.submitText(sessionB, '继续推进', { source: 'user' });
      const gateEndedAt = await gate.settled;
      const ends = await compactionEndsAfter(logB, before, 10_000);
      expectAllCompleted(ends);
      // 重叠实证：压缩摘要请求（停靠拍后的首个 provider 请求）落在守门在飞期内
      const compactionCall = probe.callTimes[callsBefore];
      expect(compactionCall).toBeDefined();
      expect(compactionCall!).toBeLessThan(gateEndedAt);
    } finally {
      await assembly.runtime.shutdown();
    }
  }, 60_000);
});

describe('(f) 全真装配：单会话背靠背提交 × 阈值压缩', () => {
  /** 单会话六次提交（gapMs = 提交间让出；0 = 背靠背零让出——提交间不得有任何宏任务级让出） */
  async function runBackToBack(gapMs: number, tag: string): Promise<CompactionEnd[]> {
    const dataDir = tmpDir(`hookguard-f-${tag}-`);
    const workspace = tmpDir(`hookguard-f-${tag}-ws-`);
    const probe: ModelProbe = { callTimes: [] };
    const assembly = await assembleScope(dataDir, `faux-hookguard-f-${tag}`, probe);
    try {
      const { sessionId } = assembly.stack.manager.create({ workspaceRoot: workspace });
      const face = assembly.stack.compactionSlots.bindForPlugin({
        pluginId: 'hookguard-probe',
        inLoadWindow: () => true,
      });
      face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 }); // 自首拍即过阈（②1 需同放宽下限）
      const log = assembly.stack.driverOf(sessionId)!.session;
      const texts = ['推进一', '推进二', '推进三', '推进四', '推进五', '继续推进'];
      for (const text of texts) {
        const result = await assembly.stack.submitText(sessionId, text, { source: 'user' });
        expect(result?.status).toBe('completed'); // 主 loop 请求两形同读不被拒（同步断言——不让出）
        if (gapMs > 0) await sleep(gapMs); // 配套不变锁：宏任务级让出
      }
      return await compactionEndsAfter(log, 0, 15_000);
    } finally {
      await assembly.runtime.shutdown();
    }
  }

  it('六次 await submitText 背靠背、提交间零让出 → 全部 compaction/end 均 completed（修前 failed）', async () => {
    expectAllCompleted(await runBackToBack(0, 'b2b'));
  }, 60_000);

  it('配套不变锁：同夹具每次提交后让出 600ms → 全部 compaction/end 均 completed', async () => {
    expectAllCompleted(await runBackToBack(600, 'gap600'));
  }, 60_000);
});
