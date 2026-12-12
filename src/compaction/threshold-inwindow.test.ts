/**
 * compaction 判阈口径回归锁（05 §2.1「阈值」段与「真值供笔定形注」2026-12-05 批注
 * 【批 A·①】–【批 A·④】；用户真机报「上下文满了没有触发自动压缩」——研究工作流
 * 坐实的判据面病灶）。
 *
 * 修前缺陷（dev `ca713a4`）：
 *  - 判阈只比 `usage.input` 单桶——pi-ai 归一化后 input 不含缓存两桶，缓存命中越高
 *    判阈看到的数越小、100% 命中时 input = 0；底栏却按四桶全和显示——「底栏满格
 *    仍不触发」即此缝；
 *  - 供笔从不携带 contextWindow——分母恒取回退值 200K，与底栏读数（目录窗口）脱钩。
 *
 * 修后不变式（本件逐条锁）：判阈 / 呈现 / 估算三面同分子同分母——比较量 = 在窗
 * 四桶全和（契约面 `inWindowTokensOf` 单源），窗口 = 会话当前模型的目录窗口；
 * 判据式 `在窗全和 / 生效窗口 ≥ thresholdRatio`（原始窗口比）。
 *
 * 纪律：SessionLog 全真；摘要通道是注入面（可编程假件）；夹具日志取真实驱动形
 * （user/message 先落、后起 turn）。
 */
import { describe, expect, it } from 'vitest';
import { inWindowTokensOf } from '../contracts/index.js';
import { SessionLog } from '../session/index.js';
import { estimateTokensOf, evaluateThreshold } from './policy.js';
import { createCompactionService, type CompactionServiceOptions } from './service.js';
import { DEFAULT_COMPACTION_CONFIG, type CompactionConfig, type SummaryChannel } from './types.js';

/* ---------------- 测试构造件 ---------------- */

const makeLog = (sessionId = 's-threshold'): SessionLog => new SessionLog({ sessionId });

/** 六轮纯问答日志（tailKeep 6 常规夹具——投影 12 条） */
function sixTurnLog(sessionId = 's-1'): SessionLog {
  const log = makeLog(sessionId);
  for (let i = 1; i <= 6; i++) {
    log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/** 构造通过 ②1 摘要质量闸（五段标题 + ≥500 字符）的合规测试摘要 */
function validSummary(tag: string): string {
  return [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次承接。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、跨窗触发与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，无需重复回放已归档历史原文，必要时可通过检索工具按哈希精准取回。附加核查清单：上下文触发双条件、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按规范保持一致性，本测试夹具正文满足五段结构与最小长度下限要求。',
  ].join('\n');
}

function makeRig(config?: Partial<CompactionServiceOptions['config']>) {
  const calls: { prompt: string }[] = [];
  const channel: SummaryChannel = {
    complete: async (request) => {
      calls.push({ prompt: request.prompt });
      return { text: validSummary(`摘要#${calls.length}`) };
    },
  };
  const warns: string[] = [];
  const service = createCompactionService({
    channel,
    now: () => 1_000,
    warn: (message) => warns.push(message),
    config: { cooldownMs: 0, ...config }, // 缺省冷却 0——结算即触发
  });
  return { service, calls, warns };
}

const CFG: CompactionConfig = { ...DEFAULT_COMPACTION_CONFIG, thresholdRatio: 0.5, fallbackWindowTokens: 200_000 };
const tailTypes = (log: SessionLog, count: number): string[] =>
  log
    .events()
    .slice(-count)
    .map((event) => event.type);

/* ---------------- 判据面（纯函数） ---------------- */

describe('evaluateThreshold 比较量 = 在窗四桶全和（05 §2.1 阈值段批注【批 A·①】）', () => {
  it('缓存命中形：prompt 100K 中 95K 走缓存（归一化后 input 5K）——四桶全和 100K / 窗 200K 达阈触发', () => {
    // 策略层锁直接喂四桶（pi-ai 归一化归 usage-parity 对拍锁）
    const usage = { input: 5_000, output: 0, cacheRead: 95_000, cacheWrite: 0 };
    const verdict = evaluateThreshold({
      usageTokens: inWindowTokensOf(usage),
      contextWindow: 200_000,
      projectedChars: { han: 0, other: 1 },
      config: CFG,
    });
    expect(verdict).toMatchObject({ basis: 'usage', estTokens: 100_000, effectiveWindow: 200_000, fire: true });
    // 对照：只看 input 单桶（修前比较量）——2.5% 不触发
    expect(inWindowTokensOf({ input: usage.input })).toBe(5_000);
  });

  it('inWindowTokensOf 契约面单源：四桶求和、缺桶 / 非数 / 非有限数按 0 计、空入参为 0', () => {
    expect(inWindowTokensOf({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })).toBe(10);
    expect(inWindowTokensOf({ input: 7 })).toBe(7);
    expect(inWindowTokensOf({ cacheRead: 9, cacheWrite: 1 })).toBe(10);
    expect(inWindowTokensOf({ input: 'x', output: 3 } as never)).toBe(3);
    expect(inWindowTokensOf({ input: Number.POSITIVE_INFINITY, output: 3 } as never)).toBe(3);
    expect(inWindowTokensOf({})).toBe(0);
    expect(inWindowTokensOf(undefined)).toBe(0);
    expect(inWindowTokensOf(null)).toBe(0);
  });

  it('判据式维持原始窗口比：同一读数下触发点早于呈现剩余率（12K 基线）的同一数字', () => {
    // 窗 128K、比例 0.5：在窗全和 64K 即触发——此时底栏「剩」= (116K − 52K) / 116K ≈ 55%
    const at = (tokens: number) =>
      evaluateThreshold({
        usageTokens: tokens,
        contextWindow: 128_000,
        projectedChars: { han: 0, other: 1 },
        config: CFG,
      })!.fire;
    expect(at(63_999)).toBe(false);
    expect(at(64_000)).toBe(true);
    // 分母 = 携带的窗口（非回退值）：窗 128K 下 70K 触发、窗 200K 下 70K 不触发
    expect(
      evaluateThreshold({
        usageTokens: 70_000,
        contextWindow: 128_000,
        projectedChars: { han: 0, other: 1 },
        config: CFG,
      })!.fire,
    ).toBe(true);
    expect(
      evaluateThreshold({
        usageTokens: 70_000,
        contextWindow: 200_000,
        projectedChars: { han: 0, other: 1 },
        config: CFG,
      })!.fire,
    ).toBe(false);
    // 无真值 → 估算兜底路不变（chars/4）
    expect(
      evaluateThreshold({
        usageTokens: null,
        contextWindow: 200_000,
        projectedChars: { han: 0, other: 400_000 },
        config: CFG,
      }),
    ).toMatchObject({ basis: 'estimate', estTokens: 100_000, fire: true });
  });
});

/* ---------------- 服务面（入队判定与锁内复评同式） ---------------- */

describe('handleRunSettled 判阈供笔（05 §2.1「真值供笔定形注」批注【批 A·④】【批 A·⑤】）', () => {
  it('缓存命中形触发：usage.input 5K + cacheRead 95K → 压缩落账、basis.estTokens = 在窗全和（修前红：只比 input——2.5% 不触发）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    const before = log.events().length;
    rig.service.handleRunSettled({
      log,
      usage: { input: 5_000, output: 0, cacheRead: 95_000, contextWindow: 200_000 },
    });
    await rig.service.drain();
    expect(log.events().length).toBeGreaterThan(before); // 断言面非空洞：有落账
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    // basis：estTokens = 四桶全和；effectiveWindow = 供笔携带的窗口；cache 两件 = 全和中的缓存占比
    expect(log.events()[before]!.data).toMatchObject({
      reason: 'threshold',
      basis: 'usage',
      estTokens: 100_000,
      effectiveWindow: 200_000,
      cacheRead: 95_000,
    });
    expect(log.events()[before]!.data).not.toHaveProperty('cacheWrite'); // 缺桶不落键（求和侧按 0 计）
    expect(rig.calls).toHaveLength(1);
  });

  it('100% 缓存命中形触发：input 0 + cacheRead 130K → 压缩落账（修前红：input 0 判 below）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: { input: 0, output: 0, cacheRead: 130_000, contextWindow: 200_000 } });
    await rig.service.drain();
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(log.events().at(-4)!.data).toMatchObject({ basis: 'usage', estTokens: 130_000 });
  });

  it('分母 = 供笔携带的目录窗口：input 70K / 窗 128K 触发（修前红：分母恒取回退 200K——35% 不触发）', async () => {
    const rig = makeRig();
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: { input: 70_000, contextWindow: 128_000 } });
    await rig.service.drain();
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(log.events().at(-4)!.data).toMatchObject({ estTokens: 70_000, effectiveWindow: 128_000 });
  });

  it('未携窗时回落 fallbackWindowTokens（配置槽活值）——既有收口式不变', async () => {
    const rig = makeRig({ fallbackWindowTokens: 150_000 });
    const log = sixTurnLog();
    rig.service.handleRunSettled({ log, usage: { input: 80_000 } });
    await rig.service.drain();
    expect(log.events().at(-4)!.data).toMatchObject({ estTokens: 80_000, effectiveWindow: 150_000 });
  });
});

describe('估算路分母 = 顶层携窗（05 §2.1「真值供笔定形注」2026-12-05 主控裁定注——估算路亦取目录窗口）', () => {
  it('真值缺席时以顶层 contextWindow 为分母：目录窗 ≠ 配置槽回退值 → 按目录窗触发、basis.effectiveWindow = 目录窗（修前红：恒回落 200K）', async () => {
    // 构造估算量 ≥ 16_000 token 的中文六轮会话（②1 窗口护栏 W ≥ 12_000 下可安全压缩；
    // 目录窗取 16_384 ≠ 回退值 200K → 16K 窗 triggerAt = 4_915 必触发，回退值 200K 下 triggerAt = 100_000 不触发）
    const makeLargeLog = (sessionId: string): SessionLog => {
      const log = makeLog(sessionId);
      const body = '上下文估算测试正文'.repeat(180);
      for (let i = 1; i <= 6; i++) {
        log.append('user/message', { content: `任务指令 ${i} ${body}`, source: 'user' });
        log.append('turn/start', {});
        log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i} ${body}` }], stopReason: 'stop' });
        log.append('turn/end', { reason: 'completed' });
      }
      return log;
    };
    const estTokens = estimateTokensOf(makeLargeLog('s-est').projectedCharCounts());
    const dirWindow = 16_384;
    const rig = makeRig();
    const log = makeLargeLog('s-est');
    const before = log.events().length;
    rig.service.handleRunSettled({ log, contextWindow: dirWindow });
    await rig.service.drain();
    expect(tailTypes(log, 4)).toEqual(['compaction/start', 'user/message', 'compaction/surface', 'compaction/end']);
    expect(log.events()[before]!.data).toMatchObject({ basis: 'estimate', estTokens, effectiveWindow: dirWindow });
    expect(log.events()[before]!.data).not.toHaveProperty('cacheRead');
    // 对照：不携窗 → 回落配置槽 fallbackWindowTokens（200K）→ below 不落账
    const control = makeRig();
    const controlLog = makeLargeLog('s-est-ctl');
    control.service.handleRunSettled({ log: controlLog });
    await control.service.drain();
    expect(controlLog.events().some((event) => event.type.startsWith('compaction/'))).toBe(false);
  });

  it('真值在场时顶层携窗与随笔携窗同效；两者皆缺回落配置槽', async () => {
    const run = async (input: { usage?: { input: number; contextWindow?: number }; contextWindow?: number }) => {
      const rig = makeRig();
      const log = sixTurnLog();
      const before = log.events().length;
      rig.service.handleRunSettled({ log, ...input });
      await rig.service.drain();
      return (log.events()[before]?.data as { effectiveWindow?: number } | undefined)?.effectiveWindow;
    };
    expect(await run({ usage: { input: 70_000 }, contextWindow: 128_000 })).toBe(128_000); // 顶层携窗
    expect(await run({ usage: { input: 70_000, contextWindow: 128_000 } })).toBe(128_000); // 旧形随笔携窗
    expect(await run({ usage: { input: 150_000 } })).toBe(200_000); // 皆缺 → 回退
  });
});
