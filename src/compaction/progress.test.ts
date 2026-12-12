/**
 * compaction 进度事件回归锁（05 §2.1 触发两段式段行尾 2026-12-09 规范先行批注〔上下文
 * 压缩进度呈现〕⑤ 回归锁口径 (a)–(f)；词面与定性真源 04 §2 同日批注；载荷真源 08 §5.2
 * 表末行同日批注）。
 *
 * 锁面：
 *  (a) 发射位——阈值 / 溢出 / 手动三路各一例（受控摘要通道闸挂起期间收到 planning 帧
 *      〔先于通道调用〕与 summarizing 帧）；不发形四例（skip 门 / nothing / 干跑不过
 *      闭段 / veto）零帧；
 *  (b) 帧序与终帧——立即落账形 writing → 四件 append → done（done 晚于 compaction/end
 *      的 append 时刻）；暂存形 deferred 恰一次、durable 零事件；失败形零终帧〔摘要段与
 *      落账段各一例〕；插件算法路只有阶段帧；插件失败回落宿主通道 = 阶段帧后增量帧照发；
 *  (c) 载荷——startedAt 各帧同值；规模两件与 compaction/end 载荷同笔同值；
 *      generatedChars 钳于 targetChars；targetChars = summaryBudgetFor(...)；done 携
 *      前后估算两值、后值落账后现算；
 *  (d) 节流——假钟 + 假回调序列差分锁（≥ 250ms 或比率增量 ≥ 0.02 的或判据〔两判据
 *      边界值各采样——比率判据走整数域比较〕、首枚增量帧即发、无新增文本不发、全文回落
 *      过「无新增」闸而仍受节流、预算非正只按时间节流、阶段帧不受节流）；
 *  (e) 不入日志（守栏——发射后 log.events() 零 compaction_progress、durable 注册表不含）；
 *  (f) seam 异常隔离——回调抛错不反噬压缩路径（四件照常落账、出口值不变）。
 *  (g) 两腿锁在 host/conversation-stack.test.ts（外部汇腿经栈级登记面取用）。
 *
 * 纪律：SessionLog 全真；摘要通道是注入面（可编程替身——纪录 / 屏障 / 回调序列脚本，
 * 非被测机制的替身）；无模型层（通道增量回调的流式消费锁在 llm/complete.test.ts）。
 */
import { describe, expect, it, vi } from 'vitest';
import { CORE_EVENT_TYPE_NAMES } from '../contracts/index.js';
import { SessionLog } from '../session/index.js';
import { createCompactionService, type CompactionServiceOptions } from './service.js';
import { DEFAULT_COMPACTION_CONFIG, type CompactionProgressEvent, type SummaryChannel } from './types.js';
import { estimateTokensOf, summaryBudgetFor } from './policy.js';

/* ---------------- 测试构造件 ---------------- */

/** 通道步骤上下文（替身通道调步骤时供给——增量回调位与本次调用的预算上限） */
interface StepContext {
  readonly onProgress: ((text: string) => void) | undefined;
  readonly maxChars: number;
}

/** 可编程通道步骤：产出摘要文本（可经上下文的回调位逐增量上报）；抛错 = 通道失败 */
type ChannelStep = (ctx: StepContext) => string | Promise<string>;

/** 通道脚本项：固定文本 | 可编程步骤（耗尽后回落固定文本「摘要#N」） */
type ChannelScript = string | ChannelStep;

interface RigOptions extends Partial<CompactionServiceOptions> {
  /** 假钟初值（缺省 1 000） */
  readonly clock?: number;
}

/**
 * 组装服务 + 可编程通道 + 假钟 + 进度帧账。帧账携采样时刻（假钟读数——节流判据的
 * 时间维由测试逐回调设定）；options.onProgress 覆写位在帧账之后尾调（时序锚 / 抛错形
 * 皆经此注入——帧账恒全量）。
 */
/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符；支持自定义最小长度如 summaryMinChars=5100 形）的合规测试摘要 */
function validSummary(tag: string, minLen = 560): string {
  const base = [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次承接。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、进度发射与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
  return base.length >= minLen ? base : `${base}\n${'补'.repeat(minLen - base.length)}`;
}

function makeRig(scripts: ChannelScript[] = [], options: RigOptions = {}) {
  const { clock: initialClock = 1_000, config, onProgress, ...seamOptions } = options;
  const calls: Array<{ maxChars: number; hasProgress: boolean }> = [];
  let clock = initialClock;
  const frames: Array<{ at: number; event: CompactionProgressEvent }> = [];
  const warns: string[] = [];
  const channel: SummaryChannel = {
    complete: async (request, channelOptions) => {
      const item = scripts.shift() ?? validSummary(`摘要#${calls.length + 1}`);
      const step: ChannelStep =
        typeof item === 'string'
          ? () => (item.trim().length >= 500 && item.includes('任务概述') ? item : validSummary(item))
          : item;
      calls.push({ maxChars: request.maxChars, hasProgress: channelOptions?.onProgress !== undefined });
      return { text: await step({ onProgress: channelOptions?.onProgress, maxChars: request.maxChars }) };
    },
  };
  const service = createCompactionService({
    channel,
    now: () => clock,
    warn: (message) => warns.push(message),
    config: { cooldownMs: 0, ...config },
    onProgress: (sessionId, event) => {
      frames.push({ at: clock, event });
      onProgress?.(sessionId, event);
    },
    ...seamOptions,
  });
  return {
    service,
    calls,
    frames,
    warns,
    setClock: (at: number) => (clock = at),
    advance: (ms: number) => (clock += ms),
  };
}

/** 六轮日志（12 条投影消息——tailKeep 6 常规夹具：中段 4 条可遮） */
function sixTurnLog(sessionId = 's-1'): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let i = 1; i <= 6; i++) {
    log.append('turn/start', {});
    log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }] });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/** 真token 触发笔（input 100k / 窗 200k = 50% 达阈） */
const FIRE_USAGE = { input: 100_000, contextWindow: 200_000 };

/** 帧阶段序列速记 */
const stagesOf = (frames: readonly { event: CompactionProgressEvent }[]): string[] => frames.map((f) => f.event.stage);

/** 进程内 durable 压缩事件（start / end / surface / skip / fallback 五词） */
const durableCompactionEvents = (log: SessionLog) =>
  log.events().filter((event) => event.type.startsWith('compaction/'));

/* ---------------- (a) 发射位：三路各一例 + 不发形四例 ---------------- */

describe('进度事件发射位（05 §2.1 同日批注 ①③——fiveStep 进摘要之前起、至终帧止）', () => {
  /** 闸挂起步骤工厂：通道进入即登记（时序锚）、放行前阻塞 */
  function barrierStep(timeline: string[]) {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    const step: ChannelStep = async () => {
      timeline.push('channel');
      enter();
      await gate;
      return validSummary('闸放行后的摘要');
    };
    return { step, entered, release: () => release() };
  }

  it('手动路：通道闸挂起期间已收 planning 帧（先于通道调用）与 summarizing 帧；放行后 writing → done', async () => {
    const timeline: string[] = [];
    const barrier = barrierStep(timeline);
    const rig = makeRig([barrier.step], {
      onProgress: (_sessionId, event) => {
        timeline.push(`frame:${event.stage}`);
      },
    });
    const log = sixTurnLog('s-manual-progress');
    const outcome = rig.service.compactNow(log);
    await barrier.entered;
    // 挂起期：两枚阶段帧已到、且 planning 先于通道调用（发射位 = 调摘要通道之前）
    expect(timeline).toEqual(['frame:planning', 'frame:summarizing', 'channel']);
    barrier.release();
    await expect(outcome).resolves.toBe('compacted');
    expect(timeline.slice(3)).toEqual(['frame:writing', 'frame:done']);
  });

  it('阈值路：同一发射位（fire-and-forget 排队体内——planning / summarizing 先于通道调用）', async () => {
    const timeline: string[] = [];
    const barrier = barrierStep(timeline);
    const rig = makeRig([barrier.step], {
      onProgress: (_sessionId, event) => {
        timeline.push(`frame:${event.stage}`);
      },
    });
    const log = sixTurnLog('s-threshold-progress');
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await barrier.entered;
    expect(timeline).toEqual(['frame:planning', 'frame:summarizing', 'channel']);
    barrier.release();
    await rig.service.drain();
    expect(timeline).toEqual(['frame:planning', 'frame:summarizing', 'channel', 'frame:writing', 'frame:done']);
  });

  it('溢出路：同一发射位（可等待入口——planning / summarizing 先于通道调用）', async () => {
    const timeline: string[] = [];
    const barrier = barrierStep(timeline);
    const rig = makeRig([barrier.step], {
      onProgress: (_sessionId, event) => {
        timeline.push(`frame:${event.stage}`);
      },
    });
    const log = sixTurnLog('s-overflow-progress');
    const outcome = rig.service.compactForOverflow(log);
    await barrier.entered;
    expect(timeline).toEqual(['frame:planning', 'frame:summarizing', 'channel']);
    barrier.release();
    await expect(outcome).resolves.toBe('compacted');
    expect(timeline).toEqual(['frame:planning', 'frame:summarizing', 'channel', 'frame:writing', 'frame:done']);
  });

  it('不发形①：skip 门（cooldown）零帧——一切在 fiveStep 之前收场的路界面不入态', async () => {
    const rig = makeRig(['首压摘要'], { config: { cooldownMs: 600_000 } });
    const log = sixTurnLog('s-skip-gate');
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    const framesAfterFirst = rig.frames.length;
    expect(framesAfterFirst).toBeGreaterThan(0); // 夹具自证：首压确有帧
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE }); // 冷却窗内——skip{cooldown}
    await rig.service.drain();
    expect(log.eventsOfType('compaction/skip').at(-1)?.data).toMatchObject({ gate: 'cooldown' });
    expect(rig.frames).toHaveLength(framesAfterFirst); // 零新帧
  });

  it('不发形②：薄会话 nothing 零帧（手动路 / 溢出路同判——零通道调用）', async () => {
    const rig = makeRig();
    const thin = new SessionLog({ sessionId: 's-thin' });
    thin.append('turn/start', {});
    thin.append('user/message', { content: '只有一轮', source: 'user' });
    thin.append('assistant/message', { content: [{ type: 'text', text: '答' }] });
    thin.append('turn/end', { reason: 'completed' });
    await expect(rig.service.compactNow(thin)).resolves.toBe('nothing');
    await expect(rig.service.compactForOverflow(thin)).resolves.toBe('nothing');
    expect(rig.frames).toEqual([]);
    expect(rig.calls).toEqual([]);
  });

  it('不发形③：干跑不过闭段零帧（start + end{failed} 闭段照常、不调摘要通道）', async () => {
    const rig = makeRig(['不应被调']);
    const log = sixTurnLog('s-gate-reject');
    // 白盒直替干跑位供数源：正门校验器拒（SESSION_SURFACE_OP_INVALID）——区间定案后、调通道前闭段
    log.dryRunSurfaceOp = () => {
      throw Object.assign(new Error('区间未对齐 turn 边界'), { code: 'SESSION_SURFACE_OP_INVALID' });
    };
    await expect(rig.service.compactNow(log)).resolves.toBe('failed');
    expect(rig.frames).toEqual([]);
    expect(rig.calls).toEqual([]);
    expect(
      log
        .events()
        .slice(-2)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
  });

  it('不发形④：接管缝 veto 零帧（start{willRetry:true} + end{vetoed} 对照常落账）', async () => {
    const rig = makeRig([], {
      onBeforeCompact: async (input) => ({ value: { ...input, veto: { reason: '任务进行中不宜压' } } }),
    });
    const log = sixTurnLog('s-veto');
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'vetoed' });
    expect(rig.frames).toEqual([]);
    expect(rig.calls).toEqual([]);
  });
});

/* ---------------- (b) 帧序与终帧 ---------------- */

describe('进度帧序与终帧（05 §2.1 同日批注 ③）', () => {
  it('立即落账形：planning → summarizing → 增量帧 → writing → 四件 append → done（writing 先于 start、done 晚于 compaction/end 的 append）', async () => {
    const log = sixTurnLog('s-written');
    const seenAtFrame: Record<string, { start: number; end: number }> = {};
    const rig = makeRig(
      [
        ({ onProgress }) => {
          onProgress?.('摘要前半');
          onProgress?.('摘要前半后半');
          return validSummary('摘要前半后半');
        },
      ],
      {
        onProgress: (_sessionId, event) => {
          seenAtFrame[event.stage] = {
            start: log.eventsOfType('compaction/start').length,
            end: log.eventsOfType('compaction/end').length,
          };
        },
      },
    );
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'summarizing', 'writing', 'done']);
    // writing 帧：与四件落账同 tick、先于 start（阶段真实性登记在协议面）
    expect(seenAtFrame['writing']).toEqual({ start: 0, end: 0 });
    // done 帧：四件同步落账之后（后值只能落账后算）
    expect(seenAtFrame['done']).toEqual({ start: 1, end: 1 });
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
  });

  it('暂存形（摘要期间起跑 run）：planning → summarizing → 增量帧 → deferred 恰一次、durable 零事件；兑现时四件同步落账、零新帧', async () => {
    let busy = false;
    const rig = makeRig(
      [
        ({ onProgress }) => {
          busy = true; // 摘要期间起跑 run
          onProgress?.('暂存摘要');
          return validSummary('暂存摘要');
        },
      ],
      { isBusy: () => busy },
    );
    const log = sixTurnLog('s-deferred');
    await expect(rig.service.compactNow(log)).resolves.toBe('queued');
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'summarizing', 'deferred']);
    const deferred = rig.frames.filter((f) => f.event.stage === 'deferred');
    expect(deferred).toHaveLength(1);
    // deferred 终帧不携前后估算两值（两值仅 done 在场）
    expect(Object.hasOwn(deferred[0]!.event, 'tokensBefore')).toBe(false);
    expect(Object.hasOwn(deferred[0]!.event, 'tokensAfter')).toBe(false);
    expect(durableCompactionEvents(log)).toEqual([]);
    // 兑现：静默期结算拍——四件同步落账、其时不发进度帧（durable 对按回放形呈现）
    busy = false;
    const framesBefore = rig.frames.length;
    log.append('turn/start', {});
    log.append('user/message', { content: '续', source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: '答' }] });
    log.append('turn/end', { reason: 'completed' });
    rig.service.handleRunSettled({ log });
    await rig.service.drain();
    expect(durableCompactionEvents(log).map((event) => event.type)).toEqual([
      'compaction/start',
      'compaction/surface',
      'compaction/end',
    ]);
    expect(rig.frames).toHaveLength(framesBefore);
  });

  it('失败形：零终帧（planning / summarizing 之后无 writing / done / deferred）——由 start + end{failed} 闭段收尾', async () => {
    const rig = makeRig([
      () => {
        throw new Error('通道断电');
      },
    ]);
    const log = sixTurnLog('s-failed');
    await expect(rig.service.compactNow(log)).resolves.toBe('failed');
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing']);
    expect(
      log
        .events()
        .slice(-2)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'compaction/end']);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed' });
  });

  it('失败形（落账段）：零终帧——四件落账抛错由 start + end{failed} 闭段收尾，writing 之后不发 done / deferred（变异锚——落账抛错仍发 done 即红）', async () => {
    const rig = makeRig(['落账前已就绪的摘要']);
    const log = sixTurnLog('s-failed-write');
    // 落账段注入：遮蔽指令写入位抛错（appendWithSurfaceOp 只在 writeCompaction 内调用——
    // 干跑走 log.dryRunSurfaceOp，不触本桩）；首件 compaction/start 已落、其后抛错
    const writeSpy = vi.spyOn(log, 'appendWithSurfaceOp').mockImplementation(() => {
      throw new Error('落账抛错');
    });
    await expect(rig.service.compactNow(log)).resolves.toBe('failed');
    expect(writeSpy).toHaveBeenCalledTimes(1); // 桩恰中一次（干跑不触——先断言后复原：复原清调用账）
    writeSpy.mockRestore();
    // 阶段序列止于 writing（落账前的阶段帧照发——发射位在通道调用之前、四件落账之前）
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'writing']);
    // durable 闭段 = compaction/start{manual} + compaction/end{failed}（镜像收尾——零终帧形下界面由它
    // 收态）；其间摘要的 user/message 已落、遮蔽指令零条（桩在首个写入位即抛）
    const closure = durableCompactionEvents(log).slice(-2);
    expect(closure.map((event) => event.type)).toEqual(['compaction/start', 'compaction/end']);
    expect(closure[0]!.data).toMatchObject({ reason: 'manual' });
    expect(closure[1]!.data).toMatchObject({ reason: 'failed', error: 'Error: 落账抛错' });
    expect(log.events().at(-1)!.type).toBe('compaction/end');
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0);
  });

  it('插件算法路（SummarizerFn 无回调）：只有阶段帧——planning / summarizing / writing / done、无增量帧', async () => {
    const rig = makeRig(['不应被调'], {
      getProvider: () => ({ pluginId: 'sum-plugin', fn: async () => ({ text: validSummary('插件摘要') }) }),
    });
    const log = sixTurnLog('s-plugin');
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'writing', 'done']);
    expect(rig.frames.every((f) => !Object.hasOwn(f.event, 'generatedChars'))).toBe(true);
    expect(rig.calls).toEqual([]);
  });

  it('插件失败回落宿主通道：阶段帧之后增量帧照发（呈现侧自首枚增量帧转确定形）', async () => {
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig(
      [
        ({ onProgress }) => {
          onProgress?.('回落摘要前段');
          rig.advance(300); // 拨过节流窗——次枚回调照发（节流只辖增量帧，回落形不另设门）
          onProgress?.('回落摘要前段后段');
          return validSummary('回落摘要前段后段');
        },
      ],
      {
        getProvider: () => ({
          pluginId: 'sum-boom',
          fn: async () => {
            throw new Error('插件算法崩了');
          },
        }),
      },
    );
    const log = sixTurnLog('s-fallback');
    rig.service.handleRunSettled({ log, usage: FIRE_USAGE });
    await rig.service.drain();
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'summarizing', 'summarizing', 'writing', 'done']);
    expect(log.eventsOfType('compaction/fallback')).toHaveLength(1);
    const increments = rig.frames.filter((f) => Object.hasOwn(f.event, 'generatedChars'));
    expect(increments.map((f) => f.event.generatedChars)).toEqual(['回落摘要前段'.length, '回落摘要前段后段'.length]);
  });
});

/* ---------------- (c) 载荷 ---------------- */

describe('进度帧载荷（08 §5.2 表末行同日批注——逐字段定义）', () => {
  it('startedAt 为 Unix 毫秒且各帧同值（摘要期间假钟推进不随帧变）；耗时由消费端本地钟渲染', async () => {
    const started = 1_767_000_000_000;
    const rig = makeRig(
      [
        ({ onProgress }) => {
          rig.setClock(started + 4_000);
          onProgress?.('摘要');
          rig.setClock(started + 9_000);
          return validSummary('摘要');
        },
      ],
      { clock: started },
    );
    const log = sixTurnLog('s-started-at');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    expect(rig.frames.length).toBeGreaterThan(2);
    for (const frame of rig.frames) {
      expect(frame.event.startedAt).toBe(started);
      expect(Number.isInteger(frame.event.startedAt)).toBe(true);
    }
    expect(rig.frames.at(-1)!.at).toBe(started + 9_000); // 夹具自证：终帧时假钟已推进
  });

  it('规模两件（occludedMessages / occludedChars）planning 起在场、与 compaction/end 载荷同笔同值', async () => {
    const rig = makeRig(['摘要']);
    const log = sixTurnLog('s-scale');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const end = log.eventsOfType('compaction/end')[0]!.data as { occludedMessages: number; occludedChars: number };
    expect(rig.frames.length).toBeGreaterThan(0);
    for (const frame of rig.frames) {
      expect(frame.event.occludedMessages).toBe(end.occludedMessages);
      expect(frame.event.occludedChars).toBe(end.occludedChars);
    }
  });

  it('generatedChars 钳于 targetChars：回调全文越过预算时读数不越预算（与适配器终值按 maxChars 截断同尺——非截断形与终值 .length 同值）', async () => {
    const long = `${validSummary('钳于预算')}${'x'.repeat(5_000)}`;
    const rig = makeRig([
      ({ onProgress, maxChars }) => {
        onProgress?.(long.slice(0, 1_000));
        onProgress?.(long.slice(0, 3_000));
        onProgress?.(long);
        return long.slice(0, maxChars); // 适配器终值按 maxChars 截断
      },
    ]);
    const log = sixTurnLog('s-clamp');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    expect(increments.length).toBeGreaterThan(0);
    for (const frame of increments) {
      expect(frame.event.targetChars).toBeDefined();
      expect(frame.event.generatedChars!).toBeLessThanOrEqual(frame.event.targetChars!);
    }
    // 末枚增量帧读数 = 钳于预算 = 终值文本长度
    expect(increments.at(-1)!.event.generatedChars).toBe(increments.at(-1)!.event.targetChars);
    const carrier = log.eventsOfType('user/message').at(-1)!.data as { content: string };
    expect(carrier.content).toContain(long.slice(0, rig.calls[0]!.maxChars));
  });

  it('targetChars = summaryBudgetFor(occludedChars, config)：缺省配置钳 2000–12000；设置面可覆盖（min/max/ratio 三值随配置）', async () => {
    const run = async (config: Partial<typeof DEFAULT_COMPACTION_CONFIG>) => {
      // 步骤逐增量上报一次——产出两位随首枚增量帧在场
      const rig = makeRig(
        [
          ({ onProgress }) => {
            onProgress?.('摘要');
            return validSummary('摘要');
          },
        ],
        { config },
      );
      const log = sixTurnLog('s-target');
      await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
      const end = log.eventsOfType('compaction/end')[0]!.data as { occludedChars: number };
      const increment = rig.frames.find((f) => f.event.stage === 'summarizing' && f.event.targetChars !== undefined);
      return { target: increment?.event.targetChars, occludedChars: end.occludedChars };
    };
    const byDefault = await run({});
    expect(byDefault.target).toBe(summaryBudgetFor(byDefault.occludedChars, DEFAULT_COMPACTION_CONFIG));
    expect(byDefault.target).toBe(2_000); // 小日志：钳下限
    const tuned = await run({ summaryRatio: 0.5, summaryMinChars: 500, summaryMaxChars: 600 });
    expect(tuned.target).toBe(
      summaryBudgetFor(tuned.occludedChars, {
        ...DEFAULT_COMPACTION_CONFIG,
        summaryRatio: 0.5,
        summaryMinChars: 500,
        summaryMaxChars: 600,
      }),
    );
    expect(tuned.target).toBeGreaterThanOrEqual(500);
    expect(tuned.target).toBeLessThanOrEqual(600);
  });

  it('done 携前后估算两值：前值取进摘要之前、后值落账后现算（投影字符计数经 estimateTokensOf）；其余帧不携', async () => {
    const rig = makeRig(['短摘要']);
    const log = sixTurnLog('s-tokens');
    const before = estimateTokensOf(log.projectedCharCounts());
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const done = rig.frames.find((f) => f.event.stage === 'done');
    expect(done).toBeDefined(); // 先断言在场——终帧缺席取断言红（不走非空断言解引用的崩溃红）
    expect(done!.event.tokensBefore).toBe(before);
    expect(done!.event.tokensAfter).toBe(estimateTokensOf(log.projectedCharCounts()));
    expect(done!.event.tokensAfter).not.toBe(done!.event.tokensBefore); // 后值确在落账之后算（修前红锚：同值 = 落账前算）
    for (const frame of rig.frames) {
      const carries = Object.hasOwn(frame.event, 'tokensBefore') || Object.hasOwn(frame.event, 'tokensAfter');
      expect(carries).toBe(frame.event.stage === 'done');
    }
  });
});

/* ---------------- (d) 节流（假钟 + 假回调序列差分锁） ---------------- */

describe('增量帧节流（05 §2.1 同日批注 ③——只辖 summarizing 增量帧）', () => {
  it('或判据差分：首枚文本增量即发；其后距上枚增量帧 ≥ 250ms 或比率增量 ≥ 0.02 满足其一即发；无新增文本不发〔含被压读数满 250ms 后原样重报不发——闸基准 = 迄今见过的全文〕；钳于预算后读数不越', async () => {
    const long = 'x'.repeat(2_100);
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig([
      ({ onProgress }) => {
        const report = (at: number, text: string): void => {
          rig.setClock(at);
          onProgress?.(text);
        };
        report(1_000, long.slice(0, 20)); // 首枚文本增量 → 发（比率 0.01 < 0.02、距起点 0ms 亦发——首枚无「上枚」）
        // 闸基准三连（判别力锁——修前修后恒绿）：闸的基准 = 迄今见过的全文（每次回调都前移、被节流
        // 压掉的读数也计入）。变异锚：基准改成「上枚已发帧的全文」→ 被压读数不前移基准 → 其原样
        // 重报被当成新文本、又满足时间判据而误发，即与下方已发序列对撞而红
        report(1_010, long.slice(0, 30)); // Δ10 / 10ms → 被节流压掉（两判据皆未达；基准照常前移到 30 字符全文）
        report(1_300, long.slice(0, 30)); // 被压读数满 290ms 后原样重报 → 不发（无新增文本优先于时间判据）
        report(1_301, long.slice(0, 40)); // 有新增文本 / 距上枚已发帧 301ms → 发（时间判据——闸只拦原样重报、不卡后续新文本）
        report(1_310, long.slice(0, 130)); // 自上枚已发帧〔40〕起 Δ0.045 ≥ 0.02 → 发（比率判据）
        report(1_320, long.slice(0, 171)); // Δ0.0205 ≥ 0.02 → 发
        report(1_330, long.slice(0, 180)); // Δ0.0045 / 10ms → 不发
        report(1_330, long.slice(0, 180)); // 无新增文本 → 不发
        report(1_560, long.slice(0, 184)); // 距上枚 240ms / Δ0.0065 → 不发（时间判据未达 250）
        report(1_569, long.slice(0, 185)); // 距上枚 249ms / Δ0.007 → 不发（有新增文本而时间判据差 1ms）
        report(1_570, long.slice(0, 186)); // 距上枚恰 250ms → 发（时间判据——≥ 非 >）
        report(1_571, long.slice(0, 190)); // 1ms / Δ0.002 → 不发
        report(1_821, long.slice(0, 191)); // 距上枚 251ms → 发
        report(2_100, long.slice(0, 191)); // 无新增文本 → 不发（距上枚 279ms 满足时间判据亦不发——无新增文本优先）
        report(2_101, long.slice(0, 2_100)); // 越预算：钳于 2000 → 发（Δ0.9045）
        report(2_102, long.slice(0, 2_100)); // 无新增文本 → 不发
        report(2_400, long.slice(0, 2_100)); // 越预算后跨 298ms 原样重报 → 不发（闸基准 = 全文 2100，非钳后 2000——变异锚：基准取钳后文本即在此误发而红）
        return validSummary('节流差分');
      },
    ]);
    const log = sixTurnLog('s-throttle');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    // 已发序列头两枚 = 闸基准三连的落点（首枚 + 新文本 301ms 那枚；被压读数与其原样重报皆不在列）
    expect(increments.map((f) => [f.at, f.event.generatedChars, f.event.targetChars])).toEqual([
      [1_000, 20, 2_000],
      [1_301, 40, 2_000],
      [1_310, 130, 2_000],
      [1_320, 171, 2_000],
      [1_570, 186, 2_000],
      [1_821, 191, 2_000],
      [2_101, 2_000, 2_000],
    ]);
    // 阶段帧与终帧不受节流、必发（同一拍内 planning → summarizing 紧连；writing / done 紧随其后）
    expect(stagesOf(rig.frames)).toEqual([
      'planning',
      'summarizing',
      'summarizing',
      'summarizing',
      'summarizing',
      'summarizing',
      'summarizing',
      'summarizing',
      'summarizing',
      'writing',
      'done',
    ]);
  });

  it('比率判据边界（整数域）：恰 0.02 即发——预算 2000 下 20 → 60 字符（Δ40 / 2000；浮点减法在该对读数下得 0.0199…——修前红锚）；差 1 字符即压；基准取上枚已发帧', async () => {
    const long = 'x'.repeat(2_100);
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig([
      ({ onProgress }) => {
        const report = (at: number, text: string): void => {
          rig.setClock(at);
          onProgress?.(text);
        };
        report(1_000, long.slice(0, 20)); // 首枚 → 发（0.01）
        report(1_001, long.slice(0, 59)); // Δ39 / 2000 = 0.0195 < 0.02 / 1ms → 不发
        report(1_002, long.slice(0, 60)); // Δ40 / 2000 恰 0.02 → 发（≥ 非 >——变异锚：比率判据 < 换 <= 即红）
        report(1_003, long.slice(0, 99)); // 自上枚已发帧〔60〕起 Δ39 / 2000 = 0.0195 → 不发
        report(1_004, long.slice(0, 100)); // 自上枚已发帧起 Δ40 / 2000 恰 0.02 → 发
        return validSummary('比率边界');
      },
    ]);
    const log = sixTurnLog('s-throttle-boundary');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    expect(increments.map((f) => [f.at, f.event.generatedChars, f.event.targetChars])).toEqual([
      [1_000, 20, 2_000],
      [1_002, 60, 2_000],
      [1_004, 100, 2_000],
    ]);
  });

  it('比率判据定标（整数域常数逐值）：预算 5100 下 Δ100 / 5100 ≈ 0.0196 → 不发、Δ102 / 5100 恰 0.02 → 发（变异锚——定标常数 50 改 51〔放宽〕或 49〔收紧〕即红；其中 51 在预算 2000 下与 50 同阈〔Δ ≥ 40〕、分辨不出，故换预算 5100）', async () => {
    const long = 'x'.repeat(5_200);
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig(
      [
        ({ onProgress }) => {
          const report = (at: number, text: string): void => {
            rig.setClock(at);
            onProgress?.(text);
          };
          report(1_000, long.slice(0, 2)); // 首枚 → 发
          report(1_001, long.slice(0, 102)); // Δ100 / 5100 ≈ 0.0196 < 0.02 / 1ms → 不发
          report(1_002, long.slice(0, 104)); // 自上枚已发帧〔2〕起 Δ102 / 5100 恰 0.02 → 发
          return validSummary('比率定标', 1_300);
        },
      ],
      { config: { ...DEFAULT_COMPACTION_CONFIG, summaryMinChars: 5_100, summaryMaxChars: 5_100 } },
    );
    const log = sixTurnLog('s-throttle-scale');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    expect(increments.map((f) => [f.at, f.event.generatedChars, f.event.targetChars])).toEqual([
      [1_000, 2, 5_100],
      [1_002, 104, 5_100],
    ]);
  });

  it('预算非正的退化配置（设置面摘要两帽取 0 → 预算 0）：增量帧只按时间节流——同拍多枚文本增量只发首枚、其后距上枚 ≥ 250ms 才发（修前红锚：比率 NaN 致节流失效、逐增量一帧）；载荷成对携 0 / 0', async () => {
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig(
      [
        ({ onProgress }) => {
          for (let i = 1; i <= 8; i++) onProgress?.('z'.repeat(i)); // 同拍 8 枚文本增量 → 只发首枚
          rig.advance(250);
          onProgress?.('z'.repeat(9)); // 距上枚恰 250ms → 发
          rig.advance(1);
          onProgress?.('z'.repeat(10)); // 距上枚 1ms → 不发
          return 'z'.repeat(10);
        },
      ],
      { config: { ...DEFAULT_COMPACTION_CONFIG, summaryMinChars: 0, summaryMaxChars: 0 } },
    );
    const log = sixTurnLog('s-throttle-zero-budget');
    await expect(rig.service.compactNow(log)).resolves.toBe('failed'); // 空预算下摘要产物必被拒收（超预算两倍）
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    expect(increments.map((f) => [f.at, f.event.generatedChars, f.event.targetChars])).toEqual([
      [1_000, 0, 0],
      [1_250, 0, 0],
    ]);
  });

  it('全文回落过「无新增文本」闸、仍受节流（通道 transient 重试续发形——全文自空重起是新尝试的文本，不按「无新增文本」吞；回落帧的比率增量为负——距上枚已发帧不足 250ms 即压）；比率基准随上枚已发帧', async () => {
    const long = 'x'.repeat(2_100);
    let rig!: ReturnType<typeof makeRig>;
    rig = makeRig([
      ({ onProgress }) => {
        const report = (at: number, text: string): void => {
          rig.setClock(at);
          onProgress?.(text);
        };
        report(1_000, long.slice(0, 1_000)); // 0.5 → 发
        report(1_100, 'y'.repeat(30)); // 续发重起：全文自空重起（短于前值）→ 过「无新增」闸、距上枚 100ms → 受节流不发
        report(1_200, 'y'.repeat(60)); // 距上枚 200ms → 仍不发
        report(1_350, 'y'.repeat(70)); // 距上枚 350ms ≥ 250 → 发（回落帧如实上报——只在时间判据满足时）
        report(1_355, 'y'.repeat(110)); // 自上枚已发帧〔70〕起 Δ40 / 2000 = 0.02 / 5ms → 发
        return validSummary('全文回落');
      },
    ]);
    const log = sixTurnLog('s-throttle-restart');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    const increments = rig.frames.filter(
      (f) => f.event.stage === 'summarizing' && Object.hasOwn(f.event, 'generatedChars'),
    );
    expect(increments.map((f) => [f.at, f.event.generatedChars])).toEqual([
      [1_000, 1_000],
      [1_350, 70],
      [1_355, 110],
    ]);
  });
});

/* ---------------- (e) 不入日志（守栏）+ (f) seam 异常隔离 ---------------- */

describe('纯活体与 seam 异常隔离', () => {
  it('seam 缺席 = 零发射零回调（守栏——lib / 测试直装形零行为变）：通道不接增量回调、零 warn、压缩照常', async () => {
    const progressWired: boolean[] = [];
    const warns: string[] = [];
    const channel: SummaryChannel = {
      complete: async (_request, options) => {
        progressWired.push(options?.onProgress !== undefined);
        return { text: validSummary('摘要') };
      },
    };
    const service = createCompactionService({
      channel,
      now: () => 1_000,
      warn: (message) => warns.push(message),
      config: { cooldownMs: 0 },
    });
    const log = sixTurnLog('s-no-seam');
    await expect(service.compactNow(log)).resolves.toBe('compacted');
    expect(progressWired).toEqual([false]);
    expect(warns).toEqual([]);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
  });

  // 标题如实：判据性质（进度帧不入日志 / 不入 durable）修前恒真〔修前零发射〕；本例取在场形
  // 取证——前置「帧账非空」依赖发射器在场，故修前红在该前置（修前红复取实测：expected 0 > 0）。
  it('(e) 不入日志：发射后 log.events() 零 compaction_progress、durable 注册表不含（守栏——判据性质修前恒真；在场形取证故修前红在「帧账非空」前置）', async () => {
    const rig = makeRig(['摘要']);
    const log = sixTurnLog('s-no-durable');
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    expect(rig.frames.length).toBeGreaterThan(0);
    expect(log.events().some((event) => event.type === 'compaction_progress')).toBe(false);
    expect([...CORE_EVENT_TYPE_NAMES]).not.toContain('compaction_progress');
  });

  it('(f) seam 异常隔离：进度回调逐帧抛错不反噬压缩路径——四件照常落账、出口值不变、warn 可观测', async () => {
    const rig = makeRig(['照常落账的摘要'], {
      onProgress: () => {
        throw new Error('进度消费者故障（预期）');
      },
    });
    const log = sixTurnLog('s-seam-boom');
    // 帧账先于抛错覆写落账（rig 头注）——帧数可直断：逐帧抛错逐帧隔离，不因首抛停发
    await expect(rig.service.compactNow(log)).resolves.toBe('compacted');
    expect(stagesOf(rig.frames)).toEqual(['planning', 'summarizing', 'writing', 'done']);
    expect(
      log
        .events()
        .slice(-4)
        .map((event) => event.type),
    ).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    expect(rig.warns.length).toBeGreaterThan(0);
    expect(rig.warns.every((message) => message.includes('[COMPACTION_PROGRESS_EMIT_FAILED]'))).toBe(true);
  });
});
