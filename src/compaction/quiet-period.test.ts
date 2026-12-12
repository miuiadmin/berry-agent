/**
 * 落账静默期律回归锁（05 §2.1 触发两段式段 2026-12-05 批注——码面冷读乙路收尾 C1
 * 与主控真栈实证）。
 *
 * 修前缺陷（基线 `82e13da` 同病）：run 结算触发的压缩在摘要返回后四件落账；若此时
 * 下一 run 已在飞（排队后继 / 新提交 / 后台唤醒在摘要期间起跑），落账改投影而在飞
 * run 的 timeline 活数组仍是入口重播种时的镜像——其下一请求即请求关口总拍红
 * （「模型可见即已记录对拍红」内部错误，run 失败）；块落在某组 tool/call 与
 * tool/result 之间时另劈开配对，该会话自此永不可压。规范原句「压缩本身异步执行，
 * 与下一 turn 并发不竞速」前提不成立，就此勘正。
 *
 * 修后不变式（本件逐条锁；真栈形另见 host/conversation-stack.test.ts）：
 *  - 摘要可与下一 turn 并发产出；四件落账只在静默期（该会话无在飞 run）进行；
 *  - 摘要产出时不在静默期 = 暂存（内存态，durable 零事件）；
 *  - 兑现点两处：该会话下一次结算（handleRunSettled 头部）/ 溢出腿入口；
 *  - 兑现 = 区间重过正门只读干跑，不过即丢弃 + warn；过即四件同步落账、冷却锚自
 *    兑现时刻起、手动路出排队兑现回执；
 *  - 溢出路不暂存；忙判定缺席 = 零行为变；暂存帽先进先出。
 *
 * 纪律：SessionLog 全真；摘要通道是注入面——「摘要期间起跑 run」以通道体内翻忙位
 * 模拟（单线程下等价于「摘要返回时该会话已在飞」）。标记一律为本件自造的固定串。
 */
import { describe, expect, it } from 'vitest';
import { SessionLog } from '../session/index.js';
import { planSegment } from './policy.js';
import { createCompactionService } from './service.js';
import type { ManualQueuedSettledEvent, SummaryChannel } from './types.js';

/* ---------------- 测试构造件 ---------------- */

/** 纯问答回合（真实驱动形：user/message 先落、后起 turn） */
function qaTurn(log: SessionLog, label: string): void {
  log.append('user/message', { content: `任务 ${label}`, source: 'user' });
  log.append('turn/start', {});
  log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${label}` }], stopReason: 'stop' });
  log.append('turn/end', { reason: 'completed' });
}

function sixTurnLog(sessionId: string): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let i = 1; i <= 6; i++) qaTurn(log, `第${i}轮`);
  return log;
}

/** 真 token 触发笔（input 100k / 窗 200k = 50% 达阈） */
const FIRE_USAGE = { input: 100_000, contextWindow: 200_000 };
/** 不触发笔（below——判阈不 fire、零落账） */
const QUIET_USAGE = { input: 1, contextWindow: 200_000 };

const FOUR_EVENT_BLOCK = ['compaction/start', 'user/message', 'compaction/surface', 'compaction/end'];

const compactionEvents = (log: SessionLog) => log.events().filter((event) => event.type.startsWith('compaction/'));

interface RigOptions {
  /** 摘要调用即把会话翻成忙（模拟「摘要期间起跑 run」） */
  readonly busyOnSummary?: boolean;
  /** 注入忙判定（缺省 false = 忙判定缺席形） */
  readonly injectBusy?: boolean;
  readonly config?: { cooldownMs?: number; tailKeep?: number };
  readonly settled?: ManualQueuedSettledEvent[];
  readonly idleStatesCap?: number;
  /** 时钟注入（缺省恒 1 000） */
  readonly now?: () => number;
  /** 插件摘要席（provider 槽）——归因位随暂存件带过兑现 */
  readonly provider?: { pluginId: string };
}

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要 */
function validSummary(tag: string): string {
  return [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次承接。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、静默期兑现与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
}

function makeRig(options: RigOptions = {}) {
  let busy = false;
  let armed = options.busyOnSummary === true; // 摘要即翻忙的开关（测试可中途解除）
  const prompts: string[] = [];
  const warns: string[] = [];
  const channel: SummaryChannel = {
    complete: async (request) => {
      prompts.push(request.prompt);
      if (armed) busy = true;
      return { text: validSummary(`摘要#${prompts.length}`) };
    },
  };
  const service = createCompactionService({
    channel,
    now: options.now ?? (() => 1_000),
    warn: (message) => warns.push(message),
    config: { cooldownMs: 0, ...options.config },
    ...(options.injectBusy ? { isBusy: () => busy } : {}),
    ...(options.settled !== undefined ? { onManualQueuedSettled: (event) => options.settled!.push(event) } : {}),
    ...(options.idleStatesCap !== undefined ? { idleStatesCap: options.idleStatesCap } : {}),
    ...(options.provider !== undefined
      ? {
          getProvider: () => ({
            pluginId: options.provider!.pluginId,
            fn: async () => {
              prompts.push('plugin');
              if (armed) busy = true;
              return { text: validSummary('插件摘要') };
            },
          }),
        }
      : {}),
  });
  return {
    service,
    prompts,
    warns,
    setBusy: (value: boolean) => void (busy = value),
    /** 解除「摘要即翻忙」——其后的摘要调用不再模拟起跑 */
    disarm: () => void (armed = false),
  };
}

/** 一次结算（供笔 + 排干）后新落账的事件类型列 */
async function settle(rig: ReturnType<typeof makeRig>, log: SessionLog, usage = QUIET_USAGE): Promise<string[]> {
  const before = log.events().length;
  rig.service.handleRunSettled({ log, usage });
  await rig.service.drain();
  return log
    .events()
    .slice(before)
    .map((event) => event.type);
}

/* ---------------- 阈值路 ---------------- */

describe('落账静默期律：阈值路（05 §2.1 触发两段式段 2026-12-05 批注）', () => {
  it('摘要期间起跑 run → durable 零事件（暂存）；该 run 结算时四件同步兑现、归因随暂存件带过、冷却锚自兑现时刻起、同次判阈落 cooldown skip（修前红：在飞期落账）', async () => {
    let clock = 1_000;
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      provider: { pluginId: 'acme-sum' },
      config: { cooldownMs: 600_000, tailKeep: 2 },
      now: () => clock,
    });
    const log = sixTurnLog('s-qp-threshold');
    expect(await settle(rig, log, FIRE_USAGE)).toEqual([]); // 暂存——日志面未发生
    expect(rig.prompts).toEqual(['plugin']);
    // 该 run 收场（忙位清零）后的结算：兑现 + 同次判阈被冷却门挡下
    qaTurn(log, '续');
    rig.setBusy(false);
    clock = 61_000;
    const appended = await settle(rig, log, FIRE_USAGE);
    expect(appended).toEqual([...FOUR_EVENT_BLOCK, 'compaction/skip']);
    const events = log.events();
    const start = events.find((event) => event.type === 'compaction/start')!;
    expect(start.data).toMatchObject({ reason: 'threshold', summarizer: 'plugin:acme-sum', willRetry: true });
    expect(events.find((event) => event.type === 'compaction/end')!.data).toMatchObject({ reason: 'completed' });
    // 冷却锚 = 兑现时刻（61 000）——窗余值即整窗（修前红：无暂存形可对照）
    expect(events.find((event) => event.type === 'compaction/skip')!.data).toMatchObject({
      gate: 'cooldown',
      remainMs: 600_000,
    });
    // 区间 = 暂存时的规划（第 1–5 轮——tail 2 保末轮）：兑现不改区间
    expect(events.find((event) => event.type === 'compaction/surface')!.surfaceOp!.end).toBe(19);
    expect(rig.warns).toEqual([]);
  });

  it('兑现点遇会话仍在飞（非结算拍形）→ 保留暂存、零事件；静默后的下一次结算兑现', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { cooldownMs: 600_000, tailKeep: 2 } });
    const log = sixTurnLog('s-qp-keep');
    await settle(rig, log, FIRE_USAGE);
    expect(compactionEvents(log)).toEqual([]);
    // 会话仍忙时的「结算」：不兑现、不推进冷却锚
    expect(await settle(rig, log)).toEqual([]);
    expect(compactionEvents(log)).toEqual([]);
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual(FOUR_EVENT_BLOCK);
    // 暂存位已清：再结算零动作、零 warn（不重复兑现旧件）
    expect(await settle(rig, log)).toEqual([]);
    expect(rig.warns).toEqual([]);
  });

  it('兑现前区间已被他路遮蔽 → 丢弃 + warn，零 durable 事件；暂存位清账', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { cooldownMs: 600_000, tailKeep: 2 } });
    const log = sixTurnLog('s-qp-stale');
    const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 2 })!;
    await settle(rig, log, FIRE_USAGE);
    expect(compactionEvents(log)).toEqual([]);
    // 他路（在飞期落账的旧版本形 / 直接经正门写入）把同一区间遮蔽了
    const carrier = log.append('user/message', { content: '他路摘要', source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = parkedPlan.start; seq <= parkedPlan.end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: parkedPlan.start, end: parkedPlan.end },
      [...seqs, carrier.seq],
    );
    log.append('compaction/end', { reason: 'completed' });
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual([]);
    expect(rig.warns).toHaveLength(1);
    // 区间文本逐区间（压缩批 E——05 §2.1 区间规划防嵌套段行尾 2026-12-06 批注线面句「区间 #k [a, b]
    // （共 N 段）」；单区间案读作 #1 / 共 1 段）：拒绝形定位到具体区间
    expect(
      rig.warns[0]!.startsWith(
        `[COMPACTION_DEFERRED_DROPPED] s-qp-stale: 暂存压缩区间 #1 [${parkedPlan.start}, ${parkedPlan.end}]（共 1 段）未过会话正门干跑：`,
      ),
    ).toBe(true);
    expect(rig.warns[0]).toContain('兑现前已不合法');
    // 日志里只有他路那一块（本夹具的他路形不落 start）——暂存件零 durable 痕迹
    expect(log.events().filter((event) => event.type === 'compaction/start')).toHaveLength(0);
  });
});

/* ---------------- 溢出路 ---------------- */

describe('落账静默期律：溢出腿入口先兑现', () => {
  it('在飞 run 溢出：暂存件零摘要调用即达缩量 → compacted（溢出路自身不暂存）', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { tailKeep: 2 } });
    const log = sixTurnLog('s-qp-overflow');
    await settle(rig, log, FIRE_USAGE);
    expect(compactionEvents(log)).toEqual([]);
    expect(rig.prompts).toHaveLength(1);
    // 会话仍忙（驱动在自身结算序内调用——越过忙判定）
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    expect(rig.prompts).toHaveLength(1); // 零新增摘要调用
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(FOUR_EVENT_BLOCK);
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 暂存位已清：溢出腿再入 = 规划新段、新摘要调用（不重复兑现旧件）
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    expect(rig.prompts).toHaveLength(2);
  });

  it('溢出路自身不暂存：会话忙（驱动在飞）照常四件落账', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { tailKeep: 2 } });
    const log = sixTurnLog('s-qp-overflow-direct');
    rig.setBusy(true);
    expect(await rig.service.compactForOverflow(log)).toBe('compacted');
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(FOUR_EVENT_BLOCK);
  });
});

/* ---------------- 手动路 ---------------- */

describe('落账静默期律：手动路（05 §2.2 第 2 条 / 第 6 条）', () => {
  it('立即形：摘要期间起跑 run → 返 queued（五值闭集不扩）；该 run 结算兑现并出排队兑现回执', async () => {
    const settled: ManualQueuedSettledEvent[] = [];
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      settled,
      config: { cooldownMs: 600_000, tailKeep: 2 },
    });
    const log = sixTurnLog('s-qp-manual-now');
    expect(await rig.service.compactNow(log)).toBe('queued');
    expect(compactionEvents(log)).toEqual([]);
    expect(settled).toEqual([]);
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual(FOUR_EVENT_BLOCK);
    expect(settled).toHaveLength(1);
    expect(settled[0]!.sessionId).toBe('s-qp-manual-now');
    expect(settled[0]!.outcome).toBe('compacted');
    expect(typeof settled[0]!.occludedMessages).toBe('number');
    expect(log.events().find((event) => event.type === 'compaction/start')!.data).toMatchObject({
      reason: 'manual',
      willRetry: false,
    });
    // 排干缺席形：手动路零 skip 词
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(FOUR_EVENT_BLOCK);
  });

  it('排干形：busy 排队 → 排干时排队后继已在飞 → 本次零回执；后继结算兑现并出回执（指引不因暂存丢失）', async () => {
    const settled: ManualQueuedSettledEvent[] = [];
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      settled,
      config: { cooldownMs: 600_000, tailKeep: 2 },
    });
    const log = sixTurnLog('s-qp-manual-queued');
    expect(await rig.service.compactNow(log, { busy: true, instructions: '保留决策依据' })).toBe('queued');
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual([]); // 排干执行：摘要期间起跑 run → 暂存、零回执
    expect(settled).toEqual([]);
    expect(rig.prompts).toHaveLength(1);
    expect(rig.prompts[0]!.includes('保留决策依据')).toBe(true);
    qaTurn(log, '续');
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual(FOUR_EVENT_BLOCK);
    expect(settled.map((event) => event.outcome)).toEqual(['compacted']);
  });

  it('兑现失败形（兑现时区间已不合法）：手动路出 failed 回执——用户不当哑', async () => {
    const settled: ManualQueuedSettledEvent[] = [];
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      settled,
      config: { cooldownMs: 600_000, tailKeep: 2 },
    });
    const log = sixTurnLog('s-qp-manual-stale');
    const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 2 })!;
    expect(await rig.service.compactNow(log)).toBe('queued');
    const carrier = log.append('user/message', { content: '他路摘要', source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = parkedPlan.start; seq <= parkedPlan.end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: parkedPlan.start, end: parkedPlan.end },
      [...seqs, carrier.seq],
    );
    log.append('compaction/end', { reason: 'completed' });
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual([]);
    expect(settled.map((event) => event.outcome)).toEqual(['failed']);
    // 原因句由事件携带（零 durable 事件——无 end 载荷可补读；读日志只会读到陈旧的旧 end）
    expect(settled[0]!.error).toBe('暂存的压缩在兑现前已不再适用');
  });

  it('暂存形冷却锚不动（修前红锚：暂存即推进锚 → 丢弃后同会话立即再触发被冷却门挡下最长 10 分钟）', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { cooldownMs: 600_000, tailKeep: 2 } });
    const log = sixTurnLog('s-qp-anchor');
    await settle(rig, log, FIRE_USAGE); // 暂存
    const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 2 })!;
    const carrier = log.append('user/message', { content: '他路摘要', source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = parkedPlan.start; seq <= parkedPlan.end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: parkedPlan.start, end: parkedPlan.end },
      [...seqs, carrier.seq],
    );
    log.append('compaction/end', { reason: 'completed' });
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual([]); // 兑现丢弃
    // 同会话立即再触发：暂存与丢弃都不推进冷却锚——照常开工（已静默 → 直写）
    rig.disarm();
    expect(await settle(rig, log, FIRE_USAGE)).toEqual(FOUR_EVENT_BLOCK);
  });

  it('立即形遇同会话手动暂存件：不白烧第二次摘要——仍在飞返 pending、静默后兑现并以 compacted 作出口（码面冷读甲路收尾三轮 S3 余项读法乙）', async () => {
    const settled: ManualQueuedSettledEvent[] = [];
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      settled,
      config: { cooldownMs: 600_000, tailKeep: 2 },
    });
    const log = sixTurnLog('s-qp-manual-double');
    expect(await rig.service.compactNow(log)).toBe('queued'); // 第一次：摘要期间起跑 run → 暂存
    // 仍在飞：第二次立即形 → pending（防重入档）、零新增摘要、零顶替告警
    expect(await rig.service.compactNow(log)).toBe('pending');
    expect(rig.prompts).toHaveLength(1);
    expect(rig.warns).toEqual([]);
    expect(compactionEvents(log)).toEqual([]);
    // 静默后：第二次立即形 → 兑现暂存件、以 compacted 作出口；仍零新增摘要；兑现回执恰一条
    rig.setBusy(false);
    expect(await rig.service.compactNow(log)).toBe('compacted');
    expect(rig.prompts).toHaveLength(1);
    expect(settled.map((event) => event.outcome)).toEqual(['compacted']);
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(FOUR_EVENT_BLOCK);
  });

  it('立即形遇同会话手动暂存件且兑现被丢弃：失败回执归排队的那次请求，本次请求照常执行（不报 pending——码面冷读甲路收尾四轮 N1）', async () => {
    const settled: ManualQueuedSettledEvent[] = [];
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      settled,
      config: { cooldownMs: 600_000, tailKeep: 2 },
    });
    const log = sixTurnLog('s-qp-manual-dropped');
    expect(await rig.service.compactNow(log)).toBe('queued'); // 暂存
    const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 2 })!;
    const carrier = log.append('user/message', { content: '他路摘要', source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = parkedPlan.start; seq <= parkedPlan.end; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: carrier.seq },
      { op: 'replace', start: parkedPlan.start, end: parkedPlan.end },
      [...seqs, carrier.seq],
    );
    log.append('compaction/end', { reason: 'completed' }); // 暂存区间自此不合法
    for (let i = 1; i <= 4; i++) qaTurn(log, `续${i}`); // 留出可压的新段
    rig.setBusy(false);
    rig.disarm();
    // 本次请求：兑现丢弃（失败回执 + warn 归排队的那次请求）→ 照常执行一次新压缩
    expect(await rig.service.compactNow(log)).toBe('compacted');
    expect(rig.prompts).toHaveLength(2); // 第二次摘要属于本次请求（非白烧）
    expect(settled.map((event) => event.outcome)).toEqual(['failed']);
    expect(rig.warns.filter((message) => message.startsWith('[COMPACTION_DEFERRED_DROPPED]'))).toHaveLength(1);
    expect(
      log
        .events()
        .filter((event) => event.type === 'compaction/end')
        .map((event) => (event.data as { reason?: string }).reason),
    ).toEqual([
      'completed', // 他路
      'completed', // 本次请求
    ]);
  });

  it('同会话暂存顶替：后到摘要顶替旧件时落 warn（API 直调形——TUI 任务门拦住第二次 /compact）', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: true, config: { cooldownMs: 600_000, tailKeep: 2 } });
    const log = sixTurnLog('s-qp-replace');
    await settle(rig, log, FIRE_USAGE); // 暂存 #1
    expect(await rig.service.compactNow(log)).toBe('queued'); // 兑现位保留（忙）→ 新摘要 → 顶替
    expect(rig.prompts).toHaveLength(2);
    expect(rig.warns.filter((message) => message.includes('暂存位已占——旧件丢弃'))).toHaveLength(1);
    rig.setBusy(false);
    expect(await settle(rig, log)).toEqual(FOUR_EVENT_BLOCK);
  });
});

/* ---------------- 缺席形与帽 ---------------- */

describe('落账静默期律：忙判定缺席与暂存帽', () => {
  it('忙判定缺席（lib / 测试直装形）：零行为变——摘要期间起跑 run 也直接落账（既有行为）', async () => {
    const rig = makeRig({ busyOnSummary: true, injectBusy: false, config: { cooldownMs: 600_000, tailKeep: 2 } });
    const log = sixTurnLog('s-qp-absent');
    expect(await settle(rig, log, FIRE_USAGE)).toEqual(FOUR_EVENT_BLOCK);
  });

  it('暂存帽：超帽先进先出丢弃 + warn；暂存中的会话状态不被空闲逐出（逐出帽 2 下 65 会话）', async () => {
    const rig = makeRig({
      busyOnSummary: true,
      injectBusy: true,
      config: { cooldownMs: 600_000, tailKeep: 2 },
      idleStatesCap: 2,
    });
    const logs: SessionLog[] = [];
    for (let i = 0; i < 65; i++) {
      const log = sixTurnLog(`s-qp-cap-${i}`);
      rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
      logs.push(log);
    }
    await rig.service.drain();
    expect(rig.prompts).toHaveLength(65);
    expect(rig.warns).toHaveLength(1); // 首件（第 0 号）超帽丢弃
    expect(rig.warns[0]!.includes('[COMPACTION_DEFERRED_DROPPED] s-qp-cap-0: 落账暂存帽 64 已满——先进先出丢弃')).toBe(
      true,
    );
    // 逐出帽 2 下再建两个会话态（stateOf 的逐出位触发）：暂存态不被空闲逐出
    for (const other of ['s-qp-other-1', 's-qp-other-2']) {
      rig.setBusy(false);
      expect(await rig.service.compactNow(sixTurnLog(other))).toBe('queued'); // 摘要即翻忙——同样入暂存
    }
    rig.setBusy(false);
    // 其余 64 件仍在（逐出帽 2 不逐暂存态）：末位会话结算即兑现
    expect(await settle(rig, logs[64]!)).toEqual(FOUR_EVENT_BLOCK);
    expect(await settle(rig, logs[63]!)).toEqual(FOUR_EVENT_BLOCK);
    // 被丢弃的那件：结算零动作（只剩 warn 可观测——丢一次无正确性损失，下次触发重做）
    expect(await settle(rig, logs[0]!)).toEqual([]);
  });
});

/* ---------------- 压缩批 E：暂存件携多区间案（05 §2.2 触发两段式段 2026-12-06 批注〔续〕——暂存兑现不重算预算案） ---------------- */

describe('压缩批 E：暂存件携多区间案——兑现即整块、逐区间干跑任一不过丢弃整件、兑现不重算预算案', () => {
  /** 真驱动形问答回合（user 先落；收尾桥接计量笔） */
  function ledgerQaTurn(log: SessionLog, label: string, userHan = 800, assistantHan = 1_200): void {
    log.append('user/message', { content: `任务 ${label}。${'问'.repeat(userHan)}`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', {
      content: [{ type: 'text', text: `回答 ${label}。${'答'.repeat(assistantHan)}` }],
      stopReason: 'stop',
    });
    log.append('turn/end', { reason: 'completed' });
    log.append('llm/usage', {
      callId: `u:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0 },
      priority: 'foreground',
    });
  }

  /** 失败尾 + retry 载体（蒙布孔） */
  function failedTail(log: SessionLog): { maskStart: number; carrier: number } {
    log.append('user/message', { content: '将失败的指令', source: 'user' });
    log.append('turn/start', {});
    log.append('request/header', { config: { model: 'seed/m1' } });
    const corpse = log.append('assistant/message', { content: [], stopReason: 'error', errorMessage: 'x' });
    log.append('turn/end', { reason: 'error' });
    log.append('llm/usage', {
      callId: `u:${log.events().length}`,
      model: 'seed/m1',
      usage: { input: 0, output: 0 },
      priority: 'foreground',
    });
    const maskEnd = log.events().length - 1;
    const seqs: number[] = [];
    for (let seq = corpse.seq; seq <= maskEnd; seq++) seqs.push(seq);
    const carrier = log.appendWithSurfaceOp(
      'llm/retry',
      { attempt: 1, maxAttempts: 5, delayMs: 0, phase: 'scheduled', reason: 'overflow' },
      { op: 'replace', start: corpse.seq, end: maskEnd },
      seqs,
    ).seq;
    return { maskStart: corpse.seq, carrier };
  }

  const blockRanges = (log: SessionLog, before: number) =>
    log
      .events()
      .slice(before)
      .filter((event) => event.type === 'compaction/surface')
      .map((event) => ({ start: event.surfaceOp!.start, end: event.surfaceOp!.end }));

  it('暂存后换窗、兑现原案落账：128K 窗下暂存（单区间案——U = 76.8K 容得下）→ 换 64K 窗（U = 38.4K 本应切分）→ 结算拍兑现：原案原样落账、零新摘要调用、不重算预算案', async () => {
    let window = 128_000;
    let busy = false;
    const prompts: string[] = [];
    const warns: string[] = [];
    const service = createCompactionService({
      channel: {
        complete: async (request) => {
          prompts.push(request.prompt);
          busy = true; // 摘要期间起跑 run
          return { text: validSummary(`摘要#${prompts.length}`) };
        },
      },
      now: () => 1_000,
      warn: (message) => warns.push(message),
      config: { cooldownMs: 0 },
      contextWindowOf: () => window,
      isBusy: () => busy,
    });
    const log = new SessionLog({ sessionId: 's-e-park-window' });
    for (let n = 1; n <= 60; n++) ledgerQaTurn(log, `t${n}`); // 并集 ≈ 69K：128K 窗不切、64K 窗应切分
    service.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 128_000 } }); // 判阈 + 预算案（128K）→ 摘要 → 暂存
    await service.drain();
    expect(prompts).toHaveLength(1);
    expect(log.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]); // durable 零事件
    busy = false;
    window = 64_000; // 换窗——兑现时预算案不重算
    const before = log.events().length;
    service.handleRunSettled({ log, usage: { input: 1, contextWindow: 64_000 } }); // 结算拍：先兑现（below 不再触发）
    await service.drain();
    const ranges = blockRanges(log, before);
    expect(ranges).toHaveLength(1); // 原案（单区间）原样落账——未按 64K 窗重算切分
    expect(log.events().at(-1)!.data).toMatchObject({ reason: 'completed' });
    expect(prompts).toHaveLength(1); // 零新摘要调用
    expect(
      log
        .events()
        .slice(before)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(warns.filter((message) => !message.includes('MATERIAL_DEGRADED'))).toEqual([]);
  });

  it('暂存件携多区间案、兑现即整块（start → 载体 → surface ×N 同 summarySeq → end 同步连写）；逐区间干跑任一不过即丢弃整件（warn 逐区间定位、零 durable 事件）——阈值路与手动排队兑现两形', async () => {
    const build = (sessionId: string) => {
      const log = new SessionLog({ sessionId });
      for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `t${n}`, 40, 40);
      failedTail(log);
      for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `n${n}`, 40, 40);
      return log;
    };
    // 阈值路：多区间案暂存 → 他路遮蔽首区间的一段 → 兑现时逐区间干跑、首区间不过 → 丢弃整件
    {
      let busy = false;
      const prompts: string[] = [];
      const warns: string[] = [];
      const service = createCompactionService({
        channel: {
          complete: async (request) => {
            prompts.push(request.prompt);
            busy = true;
            return { text: validSummary(`摘要#${prompts.length}`) };
          },
        },
        now: () => 1_000,
        warn: (message) => warns.push(message),
        config: { cooldownMs: 0, tailKeep: 4 },
        isBusy: () => busy,
      });
      const log = build('s-e-park-multi-threshold');
      const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
      expect(parkedPlan.ranges).toHaveLength(2); // 蒙布两侧两区间
      service.handleRunSettled({ log, usage: FIRE_USAGE });
      await service.drain();
      expect(prompts).toHaveLength(1);
      expect(log.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]); // 暂存——durable 零事件
      // 他路（在飞期落账的旧版本形）遮蔽首区间的一段 → 兑现时首区间干跑不过
      const first = parkedPlan.ranges[0]!;
      const foreign = log.append('user/message', { content: '他路摘要', source: 'compaction' });
      const seqs: number[] = [];
      for (let seq = first.start; seq <= first.start + 3; seq++) seqs.push(seq);
      log.appendWithSurfaceOp(
        'compaction/surface',
        { summarySeq: foreign.seq },
        { op: 'replace', start: first.start, end: first.start + 3 },
        [...seqs, foreign.seq],
      );
      log.append('compaction/end', { reason: 'completed' });
      busy = false;
      const before = log.events().length;
      service.handleRunSettled({ log, usage: QUIET_USAGE }); // 静默后的结算拍——兑现
      await service.drain();
      expect(log.events().slice(before)).toEqual([]); // 丢弃整件——零 durable 事件
      expect(prompts).toHaveLength(1);
      const dropped = warns.find((message) => message.startsWith('[COMPACTION_DEFERRED_DROPPED]'));
      expect(dropped).toContain(`暂存压缩区间 #1 [${first.start}, ${first.end}]（共 2 段）未过会话正门干跑`);
      expect(dropped).toContain('兑现前已不合法');
    }
    // 手动排队兑现：多区间案暂存 → 兑现即整块（回执数字 = 合计）
    {
      let busy = false;
      const settled: ManualQueuedSettledEvent[] = [];
      const service = createCompactionService({
        channel: {
          complete: async () => {
            busy = true;
            return { text: validSummary('摘要') };
          },
        },
        now: () => 1_000,
        warn: () => undefined,
        config: { cooldownMs: 0, tailKeep: 4 },
        isBusy: () => busy,
        onManualQueuedSettled: (event) => settled.push(event),
      });
      const log = build('s-e-park-multi-manual');
      expect(await service.compactNow(log)).toBe('queued'); // 摘要期间起跑 run → 暂存
      expect(log.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]);
      busy = false;
      const before = log.events().length;
      service.handleRunSettled({ log, usage: QUIET_USAGE });
      await service.drain();
      const appended = log
        .events()
        .slice(before)
        .map((event) => event.type);
      expect(appended).toEqual([
        'compaction/start',
        'user/message',
        'compaction/surface',
        'compaction/surface',
        'compaction/end',
      ]); // 兑现即整块
      const surfaces = log
        .events()
        .slice(before)
        .filter((event) => event.type === 'compaction/surface');
      expect(new Set(surfaces.map((event) => (event.data as { summarySeq: number }).summarySeq)).size).toBe(1);
      expect(settled).toHaveLength(1);
      const endData = log.events().at(-1)!.data as { occludedMessages: number; occludedChars: number };
      expect(settled[0]).toMatchObject({
        outcome: 'compacted',
        occludedMessages: endData.occludedMessages,
        occludedChars: endData.occludedChars,
      });
    }
  });

  it('兑现逐区间干跑覆盖每个区间（不只首区间）：第 2 区间被他路遮蔽、首区间不动 → 同样丢弃整件、warn 定位「区间 #2 …（共 2 段）」、零 durable 事件、零新摘要调用', async () => {
    let busy = false;
    const prompts: string[] = [];
    const warns: string[] = [];
    const service = createCompactionService({
      channel: {
        complete: async (request) => {
          prompts.push(request.prompt);
          busy = true;
          return { text: validSummary(`摘要#${prompts.length}`) };
        },
      },
      now: () => 1_000,
      warn: (message) => warns.push(message),
      config: { cooldownMs: 0, tailKeep: 4 },
      isBusy: () => busy,
    });
    const log = new SessionLog({ sessionId: 's-e-park-multi-second' });
    for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `t${n}`, 40, 40);
    failedTail(log);
    for (let n = 1; n <= 6; n++) ledgerQaTurn(log, `n${n}`, 40, 40);
    const parkedPlan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 4 })!;
    expect(parkedPlan.ranges).toHaveLength(2); // 蒙布两侧两区间
    service.handleRunSettled({ log, usage: FIRE_USAGE });
    await service.drain();
    expect(prompts).toHaveLength(1);
    expect(log.events().filter((event) => event.type.startsWith('compaction/'))).toEqual([]); // 暂存——durable 零事件
    // 他路遮蔽**第 2 区间**的一段（首区间原样可过）——兑现时须逐区间重干跑
    const second = parkedPlan.ranges[1]!;
    const foreign = log.append('user/message', { content: '他路摘要', source: 'compaction' });
    const seqs: number[] = [];
    for (let seq = second.start; seq <= second.start + 3; seq++) seqs.push(seq);
    log.appendWithSurfaceOp(
      'compaction/surface',
      { summarySeq: foreign.seq },
      { op: 'replace', start: second.start, end: second.start + 3 },
      [...seqs, foreign.seq],
    );
    log.append('compaction/end', { reason: 'completed' });
    busy = false;
    const before = log.events().length;
    service.handleRunSettled({ log, usage: QUIET_USAGE }); // 静默后的结算拍——兑现
    await service.drain();
    expect(log.events().slice(before)).toEqual([]); // 丢弃整件——零 durable 事件
    expect(prompts).toHaveLength(1); // 零新摘要调用
    const dropped = warns.find((message) => message.startsWith('[COMPACTION_DEFERRED_DROPPED]'));
    expect(dropped).toContain(`暂存压缩区间 #2 [${second.start}, ${second.end}]（共 2 段）未过会话正门干跑`);
    expect(dropped).toContain('兑现前已不合法');
  });
});
