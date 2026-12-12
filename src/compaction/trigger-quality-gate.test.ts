/**
 * compaction ②1 批「触发与质量闸」回归锁（规范笔 3——05 §2.1「触发双条件 / 窗口护栏 /
 * 摘要质量闸 / 摘要失败冷却与降级路 / 配置槽六键」、05 §1.1 十二件 basis 与四型 error、
 * 05 §2.3 溢出路共享失败冷却与降级路、04 §3.7 / §5 摘要输出预算覆盖例外）。
 *
 * 锁面覆盖：
 *  1. 触发双条件公式组与六窗期望表全格（16K/32K/64K/128K/200K/1M × 32_768 声明值 +
 *     占位 8_192 + 低声明 16_000 / 1_024 + 高于 32_768 三边界阈值 35_684 / 59_808 / 356_810 +
 *     自定义 thresholdRatio 与 triggerFloorRatio 0.50 回退形）；
 *  2. 比较量 estTokens 扩形：锚后追加大工具结果旧不触发新触发、图片整块 1_000/图、
 *     锚后新增工具定义、estimateSafetyFactor、basis 十二件（无 fire 泄漏）；
 *  3. 窗口护栏（W < 12_000 或 capacityLimit <= 0）：阈值路跳过 + 每会话每窗口至多一条 warn、
 *     零 start/skip；溢出路不受阻断；
 *  4. 配置槽六键数值域闸（COMPACTION_CONFIG_INVALID：0 合法 vs 0 必拒 vs 开区间 (0, 1)）；
 *  5. 摘要质量闸四拒（summary-empty / summary-truncated / summary-too-short / summary-format）、
 *     nudge 重试一次、插件算法路 ①③ 入三振且模板自治、finishReason 缺席='stop'/'error'按通道败、
 *     摘要请求输出预算 min(summaryOutputTokens(生效), 生效 maxTokens)；
 *  6. 摘要失败冷却序列（1/2/4/8）、每窗至多一条 warn、remainMs 两源取大、阈值/溢出共享、
 *     手动路同闸不计入失败但成功复位、真用户新输入复位（source='compaction' 不复位）；
 *  7. 连续 8 次失败 → 降级路「强制截断最旧 turn」（新五步 start/单前缀占位/surface/end，
 *     仅遮最旧单 turn、CCR 可回取、溢出路返 compacted、降级不可执行停机与每会话一条告警、
 *     真用户新输入恢复尝试）。
 */
import { describe, expect, it } from 'vitest';
import { SessionLog } from '../session/index.js';
import {
  addedToolSchemaTokensOf,
  computeTriggerPoint,
  estimateScaled,
  evaluateThreshold,
  imageCountOf,
  oldestTurnRangeOf,
  planSegment,
  SUMMARY_PREFIX,
  windowGuardBlocked,
} from './policy.js';
import { createCompactionSlots } from './slots.js';
import { createCompactionService, summaryTooShortFloor } from './service.js';
import { createCcrRetrieveTool } from './ccr-tools.js';
import {
  DEFAULT_COMPACTION_CONFIG,
  DEFAULT_EFFECTIVE_MAX_TOKENS,
  MIN_COMPACTION_WINDOW_TOKENS,
  type CompactionConfig,
  type SummaryChannel,
  type SummaryFinishReason,
} from './types.js';

/* ---------------- 测试夹具 ---------------- */

function validSummary(tag: string, minLen = 560): string {
  const base = [
    `1. 任务概述：${tag}——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接与对账。`,
    '2. 关键决策：维持契约单一真相源与模块单向依赖边界，所有变更均以确定性纯函数与回归锁覆盖，不引入隐式状态迁移。',
    '3. 未竟事项：继续推进后续轮次验证与边界回归测试，核对异常恢复、跨窗触发与长期运行稳定性，并在收尾前复核门禁。',
    '4. 工具与文件痕迹：已检查相关源码、配置与测试夹具，确认路径映射、接口契约与事件落账顺序一致，关键标识符逐字保留。',
    '5. 下一步建议：按既定计划继续完成余下测试用例并执行类型检查、拓扑门禁与全仓测试，确保改动干净可追溯且符合全部工程纪律。',
    '附注：本摘要严格遵循五段结构与保真纪律，逐字保留文件路径、错误码、配置键与关键决策要点以便后续轮次无缝续接，同时避免冗余复述大段原始日志输出，确保持续压缩后信息完整、语义连贯且体积严格受控。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进，必要时可通过检索工具按哈希精准取回。',
  ].join('\n');
  return base.length >= minLen ? base : `${base}${'。'.repeat(minLen - base.length)}`;
}

function turnsLog(turns: number, sessionId = 's-tq'): SessionLog {
  const log = new SessionLog({ sessionId });
  for (let i = 1; i <= turns; i++) {
    log.append('user/message', { content: `任务指令 ${i}`, source: 'user' });
    log.append('turn/start', {});
    log.append('assistant/message', { content: [{ type: 'text', text: `回答 ${i}` }], stopReason: 'stop' });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

const FIRE_200K = { input: 100_000, contextWindow: 200_000 };

/* ---------------- 1. 触发双条件公式组 & 六窗期望表 ---------------- */

describe('触发双条件公式组与六窗期望表（05 §2.1 ②1 批）', () => {
  const cfg: CompactionConfig = { ...DEFAULT_COMPACTION_CONFIG };

  it('六窗期望表（六键缺省 + 生效 maxTokens=32,768）：16K/32K/64K/128K/200K/1M 逐格对齐', () => {
    const cases: Array<{
      window: number;
      ratioLimit: number;
      capacityLimit: number;
      triggerAt: number;
      outputReserve: number;
      summaryOutputTokens: number;
    }> = [
      {
        window: 16_384,
        ratioLimit: 8_192,
        capacityLimit: 2_951,
        triggerAt: 4_915,
        outputReserve: 6_553,
        summaryOutputTokens: 2_457,
      },
      {
        window: 32_768,
        ratioLimit: 16_384,
        capacityLimit: 5_899,
        triggerAt: 9_830,
        outputReserve: 13_107,
        summaryOutputTokens: 4_915,
      },
      {
        window: 65_536,
        ratioLimit: 32_768,
        capacityLimit: 13_820,
        triggerAt: 19_660,
        outputReserve: 26_214,
        summaryOutputTokens: 8_192,
      },
      {
        window: 131_072,
        ratioLimit: 65_536,
        capacityLimit: 68_452,
        triggerAt: 65_536,
        outputReserve: 32_768,
        summaryOutputTokens: 8_192,
      },
      {
        window: 200_000,
        ratioLimit: 100_000,
        capacityLimit: 127_040,
        triggerAt: 100_000,
        outputReserve: 32_768,
        summaryOutputTokens: 8_192,
      },
      {
        window: 1_048_576,
        ratioLimit: 524_288,
        capacityLimit: 848_330,
        triggerAt: 524_288,
        outputReserve: 32_768,
        summaryOutputTokens: 8_192,
      },
    ];
    for (const c of cases) {
      const point = computeTriggerPoint({ effectiveWindow: c.window, config: cfg, effectiveMaxTokens: 32_768 });
      expect(point.ratioLimit, `W=${c.window} ratioLimit`).toBe(c.ratioLimit);
      expect(point.capacityLimit, `W=${c.window} capacityLimit`).toBe(c.capacityLimit);
      expect(point.triggerAt, `W=${c.window} triggerAt`).toBe(c.triggerAt);
      expect(point.outputReserve, `W=${c.window} outputReserve`).toBe(c.outputReserve);
      expect(point.summaryOutputTokens, `W=${c.window} summaryOutputTokens`).toBe(c.summaryOutputTokens);
    }
  });

  it('生效 maxTokens 占位 8_192 / 低声明 16_000 / 极低声明 1_024 与三高阈值临界（35_684 / 59_808 / 356_810）', () => {
    expect(DEFAULT_EFFECTIVE_MAX_TOKENS).toBe(8_192);
    // 占位 8_192：32K / 64K 变大为 10_814 / 31_842，其余四窗 triggerAt 不变
    expect(computeTriggerPoint({ effectiveWindow: 16_384, config: cfg }).triggerAt).toBe(4_915);
    expect(computeTriggerPoint({ effectiveWindow: 32_768, config: cfg }).triggerAt).toBe(10_814);
    expect(computeTriggerPoint({ effectiveWindow: 65_536, config: cfg }).triggerAt).toBe(31_842);
    expect(computeTriggerPoint({ effectiveWindow: 131_072, config: cfg }).triggerAt).toBe(65_536);
    expect(computeTriggerPoint({ effectiveWindow: 200_000, config: cfg }).triggerAt).toBe(100_000);
    expect(computeTriggerPoint({ effectiveWindow: 1_048_576, config: cfg }).triggerAt).toBe(524_288);
    // 低声明 16_000：32K 9_830 / 64K 24_034；极低声明 1_024：16K 回到旧 50% 8_192
    expect(computeTriggerPoint({ effectiveWindow: 32_768, config: cfg, effectiveMaxTokens: 16_000 }).triggerAt).toBe(
      9_830,
    );
    expect(computeTriggerPoint({ effectiveWindow: 65_536, config: cfg, effectiveMaxTokens: 16_000 }).triggerAt).toBe(
      24_034,
    );
    expect(computeTriggerPoint({ effectiveWindow: 16_384, config: cfg, effectiveMaxTokens: 1_024 }).triggerAt).toBe(
      8_192,
    );
    // 高于 32_768 的三窗临界：恰等不提前、越过 +1 即提前
    expect(computeTriggerPoint({ effectiveWindow: 131_072, config: cfg, effectiveMaxTokens: 35_684 }).triggerAt).toBe(
      65_536,
    );
    expect(computeTriggerPoint({ effectiveWindow: 131_072, config: cfg, effectiveMaxTokens: 35_685 }).triggerAt).toBe(
      65_535,
    );
    expect(computeTriggerPoint({ effectiveWindow: 200_000, config: cfg, effectiveMaxTokens: 59_808 }).triggerAt).toBe(
      100_000,
    );
    expect(computeTriggerPoint({ effectiveWindow: 200_000, config: cfg, effectiveMaxTokens: 59_809 }).triggerAt).toBe(
      99_999,
    );
    expect(
      computeTriggerPoint({ effectiveWindow: 1_048_576, config: cfg, effectiveMaxTokens: 356_810 }).triggerAt,
    ).toBe(524_288);
    expect(
      computeTriggerPoint({ effectiveWindow: 1_048_576, config: cfg, effectiveMaxTokens: 356_811 }).triggerAt,
    ).toBe(524_287);
  });

  it('自定义 thresholdRatio 与 Q2 回退形（triggerFloorRatio=0.50）', () => {
    // 64K、r=0.25：被 30% 下限抬到 19_660（晚于旧 16_384）
    expect(
      computeTriggerPoint({
        effectiveWindow: 65_536,
        config: { ...cfg, thresholdRatio: 0.25 },
        effectiveMaxTokens: 32_768,
      }).triggerAt,
    ).toBe(19_660);
    // 128K、r=0.70：超过 capacityLimit/W（≈0.522）→ 容量线 68_452 接管
    expect(
      computeTriggerPoint({
        effectiveWindow: 131_072,
        config: { ...cfg, thresholdRatio: 0.7 },
        effectiveMaxTokens: 32_768,
      }).triggerAt,
    ).toBe(68_452);
    // Q2 回退形：triggerFloorRatio 改回 0.50 → 16K/32K/64K 回到旧 50% 触发点
    const legacyCfg = { ...cfg, triggerFloorRatio: 0.5 };
    expect(
      computeTriggerPoint({ effectiveWindow: 16_384, config: legacyCfg, effectiveMaxTokens: 32_768 }).triggerAt,
    ).toBe(8_192);
    expect(
      computeTriggerPoint({ effectiveWindow: 32_768, config: legacyCfg, effectiveMaxTokens: 32_768 }).triggerAt,
    ).toBe(16_384);
    expect(
      computeTriggerPoint({ effectiveWindow: 65_536, config: legacyCfg, effectiveMaxTokens: 32_768 }).triggerAt,
    ).toBe(32_768);
  });
});

/* ---------------- 2. 比较量 estTokens 扩形 & 十二件 basis ---------------- */

describe('比较量 estTokens 扩形与十二件 basis（锚后追加大工具结果旧不触发、新触发）', () => {
  it('回归锁：锚值 below、锚后追加大工具结果 → 锚 + 锚后越过 triggerAt 触发并落十二件 basis（零 fire 泄漏）', async () => {
    const log = turnsLog(6, 's-trailing');
    // 末轮追加工具调用 + 大工具结果（锚 = 该 assistant/message 的 seq，工具结果在其后）
    log.append('user/message', { content: '读取大日志', source: 'user' });
    log.append('turn/start', {});
    const anchor = log.append('assistant/message', {
      content: [{ type: 'text', text: '读取中' }],
      toolCalls: [{ id: 'tc-big', name: 'read', arguments: '{}' }],
      usage: { input: 90_000, output: 1_000, cacheRead: 0, cacheWrite: 0 },
      stopReason: 'toolUse',
    });
    log.append('tool/call', { toolCallId: 'tc-big', toolName: 'read', arguments: {} });
    // ~50_000 ASCII chars → ~12_500 trailing tokens；锚 91_000 + 锚后 ~12_500 > 100_000 (200K triggerAt)
    log.append('tool/result', { toolCallId: 'tc-big', content: 'A'.repeat(50_000), error: false });
    log.append('turn/end', { reason: 'completed' });

    const service = createCompactionService({
      channel: { complete: async () => ({ text: validSummary('锚后触发') }) },
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    // 对照：不携 anchorSeq 时仅比锚值 91_000 < 100_000（旧行为不触发）
    const controlVerdict = evaluateThreshold({
      usageTokens: 91_000,
      contextWindow: 200_000,
      projectedChars: log.projectedCharCounts(),
      config: DEFAULT_COMPACTION_CONFIG,
    });
    expect(controlVerdict?.fire).toBe(false);

    // 携 anchorSeq：锚后大工具结果计入 trailingTokens → 触发！
    service.handleRunSettled({
      log,
      usage: { input: 90_000, output: 1_000, cacheRead: 0, cacheWrite: 0, anchorSeq: anchor.seq },
      contextWindow: 200_000,
      maxTokens: 32_768,
    });
    await service.drain();

    const start = log.eventsOfType('compaction/start')[0];
    expect(start).toBeDefined();
    const data = start!.data as Record<string, unknown>;
    expect(data).toMatchObject({
      reason: 'threshold',
      basis: 'usage',
      anchorTokens: 91_000,
      effectiveWindow: 200_000,
      ratioLimit: 100_000,
      capacityLimit: 127_040,
      triggerAt: 100_000,
      outputReserve: 32_768,
      summaryOutputTokens: 8_192,
    });
    expect(typeof data['trailingTokens']).toBe('number');
    expect(data['trailingTokens'] as number).toBeGreaterThan(10_000);
    expect(data['estTokens']).toBe(91_000 + (data['trailingTokens'] as number));
    // 十二件 basis 不得泄漏 fire 布尔位
    expect('fire' in data).toBe(false);
  });

  it('估算器扩尺两件（图片整块 1_000/图 + 锚后新增工具定义）与 estimateSafetyFactor', () => {
    const log = new SessionLog({ sessionId: 's-scale' });
    log.append('request/header', {
      config: {},
      systemPrompt: '',
      toolSchemas: [{ name: 'read', desc: 'r' }],
      reason: 'initial',
    });
    log.append('user/message', {
      content: [
        { type: 'text', text: '看图' },
        { type: 'image-ref', id: 'img-1', mimeType: 'image/png', bytes: 1000 },
      ],
      source: 'user',
    });
    const anchor = log.append('assistant/message', { content: [{ type: 'text', text: '收到' }], stopReason: 'stop' });
    // 锚后新增 2 枚工具定义 + 1 张工具返回图
    log.append('request/header', {
      config: {},
      systemPrompt: '',
      toolSchemas: [
        { name: 'read', desc: 'r' },
        { name: 'mcp_alpha', description: 'X'.repeat(400) },
        { name: 'mcp_beta', description: 'Y'.repeat(400) },
      ],
      reason: 'change',
    });
    log.append('tool/call', { toolCallId: 'tc-img', toolName: 'snap', arguments: {} });
    log.append('tool/result', {
      toolCallId: 'tc-img',
      content: [{ type: 'image', data: 'abc', mimeType: 'image/png' }],
      error: false,
    });

    expect(imageCountOf(log.projection())).toBe(2); // 1 张 user image-ref + 1 张 toolResult image
    const addedTools = addedToolSchemaTokensOf(log.events(), anchor.seq);
    expect(addedTools).toBeGreaterThan(180); // ~850 ASCII / 4 ≈ 213 tokens
    // 无锚或锚后无新 header 时 = 0
    expect(addedToolSchemaTokensOf(log.events(), undefined)).toBe(0);

    // estimateSafetyFactor 放大估算结果
    const base = estimateScaled({ han: 100, other: 400 }, 2, 300, { estimateSafetyFactor: 1.0 });
    const safe = estimateScaled({ han: 100, other: 400 }, 2, 300, { estimateSafetyFactor: 1.25 });
    expect(base).toBe(Math.ceil(100 * 0.6 + 400 / 4) + 2_000 + 300);
    expect(safe).toBe(Math.ceil(base * 1.25));
  });
});

/* ---------------- 3. 窗口护栏 ---------------- */

describe('窗口护栏（capacityLimit <= 0 或 W < 12_000——05 §2.1 ②1 批）', () => {
  it('W < 12_000 阈值路显式跳过、每会话每窗口至多一条 warn、不落 start/skip；换窗值再出一条；溢出路不受阻断', async () => {
    expect(MIN_COMPACTION_WINDOW_TOKENS).toBe(12_000);
    const warns: string[] = [];
    let channelCalls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          channelCalls += 1;
          return { text: validSummary('溢出不受阻') };
        },
      },
      config: { cooldownMs: 0 },
      warn: (m) => warns.push(m),
    });
    const log = turnsLog(6, 's-wguard');
    // W=10_000 < 12_000：连调两次只 warn 一次、零 start/skip、零通道调用
    service.handleRunSettled({ log, usage: { input: 9_000, contextWindow: 10_000 } });
    service.handleRunSettled({ log, usage: { input: 9_000, contextWindow: 10_000 } });
    await service.drain();
    expect(warns.filter((w) => w.includes('COMPACTION_WINDOW_GUARD'))).toHaveLength(1);
    expect(log.eventsOfType('compaction/start')).toHaveLength(0);
    expect(log.eventsOfType('compaction/skip')).toHaveLength(0);
    expect(channelCalls).toBe(0);
    // 换窗口值 W=8_000：再出一条 warn（每会话每窗口值至多一条）
    service.handleRunSettled({ log, usage: { input: 7_000, contextWindow: 8_000 } });
    await service.drain();
    expect(warns.filter((w) => w.includes('COMPACTION_WINDOW_GUARD'))).toHaveLength(2);
    // 溢出路不受窗口护栏阻断
    const overflowService = createCompactionService({
      channel: {
        complete: async () => {
          channelCalls += 1;
          return { text: validSummary('溢出不受阻') };
        },
      },
      contextWindowOf: () => 10_000,
      config: { cooldownMs: 0 },
      warn: (m) => warns.push(m),
    });
    expect(await overflowService.compactForOverflow(turnsLog(6, 's-wguard-of'))).toBe('compacted');
    expect(channelCalls).toBe(1);
  });

  it('capacityLimit <= 0（四类预留合计占满窗口）同样触发窗口护栏跳过', async () => {
    const point = computeTriggerPoint({
      effectiveWindow: 16_384,
      config: { ...DEFAULT_COMPACTION_CONFIG, reserveRatio: 0.9 },
      effectiveMaxTokens: 32_768,
    });
    expect(point.capacityLimit).toBeLessThanOrEqual(0);
    expect(windowGuardBlocked(point, 16_384)).toBe(true);

    const warns: string[] = [];
    const service = createCompactionService({
      channel: { complete: async () => ({ text: validSummary('不应触发') }) },
      config: { cooldownMs: 0, reserveRatio: 0.9 },
      warn: (m) => warns.push(m),
    });
    const log = turnsLog(6, 's-cap-zero');
    service.handleRunSettled({ log, usage: { input: 15_000, contextWindow: 16_384 }, maxTokens: 32_768 });
    await service.drain();
    expect(warns.filter((w) => w.includes('COMPACTION_WINDOW_GUARD'))).toHaveLength(1);
    expect(log.eventsOfType('compaction/start')).toHaveLength(0);
    expect(log.eventsOfType('compaction/skip')).toHaveLength(0);
  });
});

/* ---------------- 4. 配置槽六键数值域闸 ---------------- */

describe('配置槽六键数值域闸（COMPACTION_CONFIG_INVALID——05 §2.1 ②1 批）', () => {
  const expectInvalid = (fn: () => void) => {
    try {
      fn();
      throw new Error('预期抛 COMPACTION_CONFIG_INVALID 未抛');
    } catch (err) {
      expect((err as { code?: string }).code).toBe('COMPACTION_CONFIG_INVALID');
    }
  };

  it('正数域（reserveRatio / summaryOutputTokens / estimateSafetyFactor）0 必拒；≥0 域（reserveMinTokens / safetyMarginTokens）0 合法负值拒；triggerFloorRatio 开区间 (0, 1) 两端皆拒', () => {
    const slots = createCompactionSlots({ warn: () => undefined });
    const face = slots.bindForPlugin({ pluginId: 'p-domain', inLoadWindow: () => true });

    // 正数域：0 / 负 / NaN / Infinity 拒
    for (const bad of [0, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectInvalid(() => face.setConfig({ reserveRatio: bad }));
      expectInvalid(() => face.setConfig({ summaryOutputTokens: bad }));
      expectInvalid(() => face.setConfig({ estimateSafetyFactor: bad }));
    }
    // ≥0 域：负值拒，0 合法
    expectInvalid(() => face.setConfig({ reserveMinTokens: -1 }));
    expectInvalid(() => face.setConfig({ safetyMarginTokens: -1 }));
    face.setConfig({ reserveMinTokens: 0, safetyMarginTokens: 0 });
    expect(slots.getConfig()).toMatchObject({ reserveMinTokens: 0, safetyMarginTokens: 0 });
    // 开区间 (0, 1)：0 与 1 两端皆拒
    for (const bad of [0, 1, -0.01, 1.01, Number.NaN]) {
      expectInvalid(() => face.setConfig({ triggerFloorRatio: bad }));
    }
    // 全合法落席
    face.setConfig({
      reserveRatio: 0.2,
      reserveMinTokens: 8_000,
      summaryOutputTokens: 4_096,
      estimateSafetyFactor: 1.15,
      safetyMarginTokens: 1_000,
      triggerFloorRatio: 0.5,
    });
    expect(slots.getConfig()).toMatchObject({
      reserveRatio: 0.2,
      reserveMinTokens: 8_000,
      summaryOutputTokens: 4_096,
      estimateSafetyFactor: 1.15,
      safetyMarginTokens: 1_000,
      triggerFloorRatio: 0.5,
    });
  });
});

/* ---------------- 5. 摘要质量闸四拒 + nudge + 插件三振 + 输出预算 ---------------- */

describe('摘要质量闸四拒、nudge 重试、插件三振与输出预算（05 §2.1 & 04 §3.7/§5）', () => {
  it('四拒稳定分型串：①summary-empty / ②summary-truncated / ③summary-too-short / ④summary-format（含 nudge 重试一次）', async () => {
    // ① 空拒
    {
      const log = turnsLog(6, 's-q-empty');
      const service = createCompactionService({
        channel: { complete: async () => ({ text: '   ' }) },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'failed', error: 'summary-empty' });
    }
    // ② 截断拒（finishReason === 'length'）
    {
      const log = turnsLog(6, 's-q-trunc');
      const service = createCompactionService({
        channel: { complete: async () => ({ text: validSummary('截断'), finishReason: 'length' }) },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({
        reason: 'failed',
        error: 'summary-truncated',
      });
    }
    // finishReason='error' 按通道失败收形，不入四型串
    {
      const log = turnsLog(6, 's-q-chanerr');
      const service = createCompactionService({
        channel: { complete: async () => ({ text: validSummary('通道错误'), finishReason: 'error' }) },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      const error = (log.eventsOfType('compaction/end')[0]!.data as { error: string }).error;
      expect(['summary-empty', 'summary-truncated', 'summary-too-short', 'summary-format']).not.toContain(error);
    }
    // ③ 过短拒：下限 500 兜住小 summaryMinChars；大 summaryMinChars 取 floor(min/4)
    expect(summaryTooShortFloor(2_000)).toBe(500);
    expect(summaryTooShortFloor(400)).toBe(500);
    expect(summaryTooShortFloor(4_000)).toBe(1_000);
    {
      const log = turnsLog(6, 's-q-short');
      const service = createCompactionService({
        channel: { complete: async () => ({ text: '任务概述 关键决策 未竟事项 工具与文件痕迹 下一步建议'.repeat(5) }) },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({
        reason: 'failed',
        error: 'summary-too-short',
      });
    }
    // ④ 模板拒 + nudge 重试：首次命中 2/5 标题 → 追发一次 nudge → 二次补齐则成功（仅落一块完成）
    {
      const prompts: string[] = [];
      const log = turnsLog(6, 's-q-nudge-ok');
      const service = createCompactionService({
        channel: {
          complete: async (req) => {
            prompts.push(req.prompt);
            if (prompts.length === 1) {
              // 长度 > 500，但仅含 2 个标题（缺 3 个 > 一半）
              return { text: `任务概述与关键决策：${'细节内容展开说明。'.repeat(70)}` };
            }
            return { text: validSummary('nudge 纠正后') };
          },
        },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('compacted');
      expect(prompts).toHaveLength(2);
      expect(prompts[1]).toContain('格式纠正');
      expect(log.eventsOfType('compaction/end')).toHaveLength(1);
      expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
    }
    // ④ 模板拒二次仍不中 → 落 summary-format（且最多只重试一次）
    {
      let calls = 0;
      const log = turnsLog(6, 's-q-nudge-fail');
      const service = createCompactionService({
        channel: {
          complete: async () => {
            calls += 1;
            return { text: `无标题纯正文展开描述：${'过程要点记录说明。'.repeat(70)}` };
          },
        },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      expect(calls).toBe(2);
      expect(log.eventsOfType('compaction/end')[0]!.data).toMatchObject({
        reason: 'failed',
        error: 'summary-format',
      });
    }
    // 恰中 3/5 标题（缺 2 个不超一半）→ 一次过、不触发 nudge
    {
      let calls = 0;
      const log = turnsLog(6, 's-q-3of5');
      const service = createCompactionService({
        channel: {
          complete: async () => {
            calls += 1;
            return { text: `任务概述 关键决策 下一步建议：${'上下文详细摘要说明正文。'.repeat(55)}` };
          },
        },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('compacted');
      expect(calls).toBe(1);
    }
  });

  it('插件算法路：①空拒与③过短拒按 rejected 记三振并回落宿主；模板自治（≥500 字无五段标题直通）', async () => {
    // 模板自治：插件产出 ≥500 字但不含五段标题 → 直接通过，不调宿主
    let hostCalls = 0;
    const autoService = createCompactionService({
      channel: {
        complete: async () => {
          hostCalls += 1;
          return { text: validSummary('宿主兜底') };
        },
      },
      getProvider: () => ({
        pluginId: 'p-free-template',
        fn: async () => ({ text: 'custom plugin summary payload '.repeat(25) }),
      }),
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const logOk = turnsLog(6, 's-p-auto');
    autoService.handleRunSettled({ log: logOk, usage: FIRE_200K });
    await autoService.drain();
    expect(hostCalls).toBe(0);
    expect(logOk.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'plugin:p-free-template' });

    // 插件过短拒：按 rejected 落 fallback 并回落宿主，连错 3 次熔断（circuit: true）
    const shortService = createCompactionService({
      channel: { complete: async () => ({ text: validSummary('宿主回落') }) },
      getProvider: () => ({
        pluginId: 'p-too-short',
        fn: async () => ({ text: '太短了' }),
      }),
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const logs: SessionLog[] = [];
    for (let i = 0; i < 3; i++) {
      const l = turnsLog(6, `s-p-short-${i}`);
      logs.push(l);
      shortService.handleRunSettled({ log: l, usage: FIRE_200K });
      await shortService.drain();
      expect(l.eventsOfType('compaction/end')[0]!.data).toMatchObject({ reason: 'completed' });
      expect(l.eventsOfType('compaction/start')[0]!.data).toMatchObject({ summarizer: 'host' });
    }
    const fbs = logs.flatMap((l) => l.eventsOfType('compaction/fallback'));
    expect(fbs).toHaveLength(3);
    expect(fbs.every((f) => (f.data as { stage: string }).stage === 'rejected')).toBe(true);
    expect(fbs[2]!.data).toMatchObject({ circuit: true });
  });

  it('摘要请求输出预算 = min(min(summaryOutputTokens, floor(W*0.15)), effectiveMaxTokens)', async () => {
    const seenMaxTokens: Array<number | undefined> = [];
    const run = async (windowTokens: number, summaryOutputTokens: number, effectiveMaxTokens?: number) => {
      const service = createCompactionService({
        channel: {
          complete: async (req) => {
            seenMaxTokens.push(req.maxTokens);
            return { text: validSummary('预算测试') };
          },
        },
        contextWindowOf: () => windowTokens,
        ...(effectiveMaxTokens !== undefined ? { effectiveMaxTokensOf: () => effectiveMaxTokens } : {}),
        config: { cooldownMs: 0, summaryOutputTokens },
        warn: () => undefined,
      });
      expect(await service.compactNow(turnsLog(6, `s-mt-${windowTokens}`))).toBe('compacted');
    };
    await run(16_384, 8_192, 32_768); // floor(16384*0.15)=2457 < 8192 & 32768 → 2457
    await run(200_000, 8_192, 32_768); // min(8192, 30000, 32768) → 8192
    await run(200_000, 16_000, 4_096); // min(16000, 30000, 4096) → 4096
    await run(200_000, 16_000); // effectiveMaxTokensOf 缺席回落占位 8_192 → 8192
    expect(seenMaxTokens).toEqual([2_457, 8_192, 4_096, 8_192]);
  });
});

/* ---------------- 6. 摘要失败冷却（1/2/4/8）、两路共享、手动不计、用户新输入复位 ---------------- */

describe('摘要失败冷却（1/2/4/8）、两路共享、手动路不计入与真用户新输入复位', () => {
  it('连续失败退避序列 1 / 2 / 4 / 8，每冷却窗至多一条 warn，remainMs 取两源较大者', async () => {
    let channelCalls = 0;
    const warns: string[] = [];
    const service = createCompactionService({
      channel: {
        complete: async () => {
          channelCalls += 1;
          return { text: '' }; // 稳定触发 summary-empty
        },
      },
      config: { cooldownMs: 1_000 },
      warn: (m) => warns.push(m),
    });
    const log = turnsLog(6, 's-cool-seq');
    const fire = async () => {
      service.handleRunSettled({ log, usage: FIRE_200K });
      await service.drain();
    };

    const expectedSkips = [1, 2, 4, 8];
    for (let k = 0; k < expectedSkips.length; k++) {
      const callsBefore = channelCalls;
      const warnsBefore = warns.filter((w) => w.includes('COMPACTION_SUMMARY_COOLDOWN')).length;
      const skipsBefore = log.eventsOfType('compaction/skip').length;
      await fire(); // 第 k+1 次真实失败
      expect(channelCalls).toBe(callsBefore + 1);
      // 接下来的 expectedSkips[k] 拍全部被冷却门挡下，零新通道调用，且该冷却窗恰出 1 条 warn
      for (let s = 0; s < expectedSkips[k]!; s++) {
        await fire();
      }
      expect(channelCalls).toBe(callsBefore + 1);
      const addedSkips = log.eventsOfType('compaction/skip').slice(skipsBefore);
      expect(addedSkips).toHaveLength(expectedSkips[k]!);
      for (const sk of addedSkips) {
        expect(sk.data).toMatchObject({ gate: 'cooldown' });
        expect((sk.data as { remainMs: number }).remainMs).toBeGreaterThanOrEqual(1_000);
        // skip 同携十二件 basis
        expect(sk.data).toMatchObject({ triggerAt: 100_000, ratioLimit: 100_000, capacityLimit: 151_616 });
      }
      // 每窗至多一条 warn（不刷屏）
      const warnsAfter = warns.filter((w) => w.includes('COMPACTION_SUMMARY_COOLDOWN')).length;
      expect(warnsAfter - warnsBefore).toBe(1);
    }
  });

  it('阈值路与溢出路共享失败冷却；手动路失败不计入、成功一次复位；真用户新输入复位（source=compaction 不复位）', async () => {
    let fail = true;
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: fail ? '' : validSummary('恢复成功') };
        },
      },
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const log = turnsLog(6, 's-share');

    // 手动路失败 3 次：不计入自动计数、不建自动冷却
    for (let i = 0; i < 3; i++) expect(await service.compactNow(log)).toBe('failed');
    expect(calls).toBe(3);
    // 自动阈值路第 1 次立刻放行（未被手动路污染）→ 失败（计数=1，冷却=1）
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(4);
    // 溢出路共享同一冷却窗 → 跳过摘要调用、返 'failed'（消耗掉这 1 拍）
    expect(await service.compactForOverflow(log)).toBe('failed');
    expect(calls).toBe(4);
    // 出窗后溢出路再败（计数=2，冷却=2）
    expect(await service.compactForOverflow(log)).toBe('failed');
    expect(calls).toBe(5);
    // 落一条宿主载体 user/message{source:'compaction'} → 不可复位冷却！
    log.append('user/message', { content: `${SUMMARY_PREFIX} 载体不应复位`, source: 'compaction' });
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(5); // 仍在冷却窗内（跳过 1 拍、余 1 拍）
    // 真用户新输入落账 → 立即复位计数与冷却！
    log.append('user/message', { content: '用户新提问', source: 'user' });
    fail = false;
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(6);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });
});

/* ---------------- 7. 连续 8 次失败 → 降级路「强制截断最旧 turn」+ 停机 ---------------- */

describe('连续 8 次失败 → 降级路「强制截断最旧 turn」与不可执行停机（05 §2.1 & §2.3）', () => {
  it('阈值路第 8 次失败后紧接新五步降级：仅遮最旧一个完整可遮 turn、不调模型、单前缀占位 + CCR 可回取、计数归零', async () => {
    let calls = 0;
    let shouldFail = true;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: shouldFail ? '' : validSummary('降级后正常恢复') };
        },
      },
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: () => undefined,
    });
    // 6 轮对话：turn 1 (head保) | turn 2, 3, 4, 5 (可遮中段) | turn 6 (tail保)
    const log = turnsLog(6, 's-degrade-th');
    const fire = async () => {
      service.handleRunSettled({ log, usage: FIRE_200K });
      await service.drain();
    };
    // 第 1..7 次失败各自过冷却（1, 2, 4, 8, 8, 8, 8 拍跳过）→ 再发第 8 次触发失败 + 立即降级
    const skipsPerFailure = [1, 2, 4, 8, 8, 8, 8];
    for (const skips of skipsPerFailure) {
      await fire();
      for (let s = 0; s < skips; s++) await fire();
    }
    expect(calls).toBe(7);
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0);

    // 第 8 次失败：落 end{failed, error:'summary-empty'}，紧接着不调模型执行一次新的降级五步！
    await fire();
    expect(calls).toBe(8); // 降级不调模型

    const ends = log.eventsOfType('compaction/end');
    expect(ends).toHaveLength(9); // 8 次 failed + 第 9 条降级 completed
    expect(ends[7]!.data).toMatchObject({ reason: 'failed', error: 'summary-empty' });
    expect(ends[8]!.data).toMatchObject({ reason: 'completed', occludedMessages: 2 }); // 仅遮最旧 1 个完整 turn（2 条消息）

    const starts = log.eventsOfType('compaction/start');
    expect(starts.at(-1)!.data).toMatchObject({
      reason: 'threshold',
      willRetry: true,
      summarizer: 'host',
      basis: 'usage',
      triggerAt: 100_000,
    });

    // 占位载体：单前缀 [COMPACTION-SUMMARY]（无双前缀）、含降级词头与 CCR 段
    const carrier = log
      .events()
      .findLast((e) => e.type === 'user/message' && (e.data as { source?: string }).source === 'compaction')!;
    const carrierText = (carrier.data as { content: string }).content;
    expect(carrierText.startsWith(`${SUMMARY_PREFIX} [降级占位]`)).toBe(true);
    expect(carrierText.includes(`${SUMMARY_PREFIX} ${SUMMARY_PREFIX}`)).toBe(false);
    expect(carrierText).toContain('<<ccr:');

    // 精确只遮 turn 2（最旧可遮 turn）；head turn 1 与未遮中段 turn 3..5 与 tail turn 6 仍在投影！
    const projJson = JSON.stringify(log.projection());
    expect(projJson).toContain('任务指令 1');
    expect(projJson).not.toContain('任务指令 2');
    expect(projJson).toContain('任务指令 3');
    expect(projJson).toContain('任务指令 4');
    expect(projJson).toContain('任务指令 6');

    // 原文可经 ccr_retrieve 按 ccrHash 完整取回
    const hash = (log.eventsOfType('compaction/surface')[0]!.data as { ccrHash: string }).ccrHash;
    const [ccrTool] = createCcrRetrieveTool({ events: () => log.events() });
    const retrieved = await ccrTool!.execute({ hash }, { toolCallId: 'tc-ccr-deg' });
    expect((retrieved.content[0] as { text: string }).text).toContain('任务指令 2');

    // 降级成功已重置计数：下一窗回到正常摘要路（无冷却阻挡）
    shouldFail = false;
    await fire();
    expect(calls).toBe(9);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('溢出路第 8 次失败走降级五步：compactForOverflow 返回 compacted 且不落 basis', async () => {
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: '' };
        },
      },
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: () => undefined,
    });
    const log = turnsLog(6, 's-degrade-of');
    const skipsPerFailure = [1, 2, 4, 8, 8, 8, 8];
    for (const skips of skipsPerFailure) {
      expect(await service.compactForOverflow(log)).toBe('failed');
      for (let s = 0; s < skips; s++) expect(await service.compactForOverflow(log)).toBe('failed');
    }
    expect(calls).toBe(7);
    // 第 8 次溢出失败紧接降级成功 → 返回 'compacted'！
    expect(await service.compactForOverflow(log)).toBe('compacted');
    expect(calls).toBe(8);
    const degradeStart = log.eventsOfType('compaction/start').at(-1)!.data as Record<string, unknown>;
    expect(degradeStart).toEqual({ reason: 'overflow', willRetry: false, summarizer: 'host' });
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed', occludedMessages: 2 });
  });

  it('降级不可执行（溢出路第 8 次遇窗口护栏）→ 停止自动摘要尝试 + 每会话至多一条告警；真用户新输入恢复尝试', async () => {
    let calls = 0;
    let fail = true;
    const warns: string[] = [];
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: fail ? '' : validSummary('用户新输入后恢复') };
        },
      },
      contextWindowOf: () => 10_000, // 正常溢出路不受窗口护栏阻断，但降级路受窗口护栏阻断（05 §2.3）
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: (m) => warns.push(m),
    });
    const log = turnsLog(6, 's-degrade-stop');
    const skipsPerFailure = [1, 2, 4, 8, 8, 8, 8];
    for (const skips of skipsPerFailure) {
      expect(await service.compactForOverflow(log)).toBe('failed');
      for (let s = 0; s < skips; s++) expect(await service.compactForOverflow(log)).toBe('failed');
    }
    // 第 8 次失败后进入降级 → 窗口护栏阻断降级 → 返 'failed'、停机、落 1 条告警
    expect(await service.compactForOverflow(log)).toBe('failed');
    expect(calls).toBe(8);
    expect(warns.filter((w) => w.includes('COMPACTION_DEGRADE_STOPPED'))).toHaveLength(1);
    // 停机后重复触发（溢出 / 阈值）：零通道调用、不再增告警
    expect(await service.compactForOverflow(log)).toBe('failed');
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(8);
    expect(warns.filter((w) => w.includes('COMPACTION_DEGRADE_STOPPED'))).toHaveLength(1);
    // 真用户新输入落账 → 恢复自动摘要尝试！
    log.append('user/message', { content: '用户发出新指示', source: 'user' });
    fail = false;
    expect(await service.compactForOverflow(log)).toBe('compacted');
    expect(calls).toBe(9);
  });

  it('oldestTurnRangeOf 纯函数：多 turn 首区间只裁第一完整 turn，单段块首原样返', () => {
    const log = turnsLog(6, 's-oldest-unit');
    const plan = planSegment({ events: log.events(), messages: log.projection(), tailKeep: 2 })!;
    expect(plan.occludedMessages).toBe(8); // turns 2..5 共 8 条
    const firstTurn = oldestTurnRangeOf(plan, log.events(), log.projection())!;
    expect(firstTurn).toEqual({ start: 4, end: 7 }); // 恰只覆盖 turn 2（seq 4..7）
  });

  it('finishReason 类型闭集仅含 stop / length / error，缺席按 stop 处理', async () => {
    const check = async (finishReason?: SummaryFinishReason) => {
      const log = turnsLog(6, `s-fr-${finishReason ?? 'absent'}`);
      const channel: SummaryChannel = {
        complete: async () => ({ text: validSummary('finishReason'), ...(finishReason ? { finishReason } : {}) }),
      };
      const service = createCompactionService({ channel, config: { cooldownMs: 0 }, warn: () => undefined });
      return service.compactNow(log);
    };
    expect(await check(undefined)).toBe('compacted');
    expect(await check('stop')).toBe('compacted');
    expect(await check('length')).toBe('failed');
    expect(await check('error')).toBe('failed');
  });
});

/* ---------------- 8. 轮一冷读清偿专项回归锁（MF-1/2/3 + MINOR-1/3/4/5/6） ---------------- */

describe('冷读清偿专项回归锁（MF-1/2/3 与 MINOR 闭环）', () => {
  it('MF-1 无人值守机器注入源不复位失败冷却与降级计数；真用户源（user / channel:* / 缺省）复位；手动路成功复位', async () => {
    let fail = true;
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: fail ? '' : validSummary('成功恢复') };
        },
      },
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const log = turnsLog(6, 's-mf1-sources');
    // 第 1 次失败（计数=1，冷却 1 拍）
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(1);
    // 各类无人值守机器注入源全部不得复位冷却：先落全部机器源，紧接触发仍命中冷却跳过
    const machineSources = [
      'schedule',
      'budget-extended',
      'subagent-settled',
      'subagent-approval-pending',
      'compaction',
      'plugin:watcher',
      'session:peer-1',
    ];
    for (const source of machineSources) {
      log.append('user/message', { content: `机器注入 ${source}`, source });
    }
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(1); // 仍被冷却挡住（消耗 1 拍）
    // 出窗后第 2 次失败（计数=2，冷却 2 拍）
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(2);
    // 再写机器源，仍挡住（余 1 拍）
    log.append('user/message', { content: '定时唤醒', source: 'schedule' });
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(2);
    // 手动路成功一次立即复位自动失败计数与余下冷却拍！
    fail = false;
    expect(await service.compactNow(log)).toBe('compacted');
    expect(calls).toBe(3);
    // 紧接自动阈值路立即可运行（未被剩余 1 拍冷却挡住——删除手动路 noteSummarySuccess 即红！）
    for (let i = 10; i <= 13; i++) {
      log.append('user/message', { content: `新机器轮 ${i}`, source: 'schedule' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `答 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(4);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 验证 channel:* 与缺省 source: undefined 均视作真用户复位
    fail = true;
    const log2 = turnsLog(6, 's-mf1-channel');
    const s2 = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: fail ? '' : validSummary('channel 复位') };
        },
      },
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const baseCalls = calls;
    s2.handleRunSettled({ log: log2, usage: FIRE_200K });
    await s2.drain();
    expect(calls).toBe(baseCalls + 1);
    // 真用户 channel:telegram 立即复位冷却
    log2.append('user/message', { content: '来自 Telegram 的真用户指令', source: 'channel:telegram' });
    fail = false;
    s2.handleRunSettled({ log: log2, usage: FIRE_200K });
    await s2.drain();
    expect(calls).toBe(baseCalls + 2);
    expect(log2.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
    // 真用户 source 缺省（旧日志/直调形）同样复位冷却
    fail = true;
    const log3 = turnsLog(6, 's-mf1-undef');
    s2.handleRunSettled({ log: log3, usage: FIRE_200K });
    await s2.drain();
    expect(calls).toBe(baseCalls + 3);
    log3.append('user/message', { content: '缺省源真用户消息' });
    fail = false;
    s2.handleRunSettled({ log: log3, usage: FIRE_200K });
    await s2.drain();
    expect(calls).toBe(baseCalls + 4);
    expect(log3.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });
  });

  it('MF-2a 连续压缩后降级不吞前次摘要载体（turn/end → llm/usage → compaction/start → carrier 布局）', async () => {
    let fail = false;
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          return { text: fail ? '' : validSummary('首轮珍贵前史摘要') };
        },
      },
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: () => undefined,
    });
    const log = turnsLog(4, 's-mf2-preserve-carrier');
    // 第 1 次正常压缩：落账 [compaction/start, carrier, compaction/surface, compaction/end]
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    const firstCarrier = log
      .events()
      .find((e) => e.type === 'user/message' && (e.data as { source?: string }).source === 'compaction')!;
    expect(firstCarrier).toBeDefined();
    // 续写 3 轮真实对话（规划区间首段为「前次 tail + 前次载体」，次段为新 bulk）
    for (let i = 5; i <= 7; i++) {
      log.append('user/message', { content: `续写任务 ${i}`, source: 'user' });
      log.append('turn/start', {});
      log.append('assistant/message', { content: [{ type: 'text', text: `续写回答 ${i}` }], stopReason: 'stop' });
      log.append('turn/end', { reason: 'completed' });
    }
    // 连续 8 次摘要失败触发降级
    fail = true;
    const fire = async () => {
      service.handleRunSettled({ log, usage: FIRE_200K });
      await service.drain();
    };
    for (const skips of [1, 2, 4, 8, 8, 8, 8]) {
      await fire();
      for (let s = 0; s < skips; s++) await fire();
    }
    await fire(); // 第 8 次失败 + 紧接降级五步
    expect(calls).toBe(9); // 1 次成功 + 8 次失败（降级不调模型）
    // 关键断言：前次珍贵摘要载体完好保留在投影中，绝未被降级吞掉销毁！
    expect(log.projection().some((m) => m.seq === firstCarrier.seq)).toBe(true);
    // 降级确实遮掉了最旧的真实 turn（任务指令 4，即前次保留的 tail）
    const projJson = JSON.stringify(log.projection());
    expect(projJson).not.toContain('任务指令 4');
    expect(projJson).toContain('首轮珍贵前史摘要');
  });

  it('MF-2b 块首纯载体段在 plan.ranges[0] 时降级跳过纯载体段、只遮后续真实 turn；全纯载体段返回 null', () => {
    const log = new SessionLog({ sessionId: 's-mf2-blockhead' });
    // 构造多区间规划案：ranges[0] 为纯载体块首段 [0, 1]，ranges[1] 为真实 turn [4, 7]
    log.append('compaction/start', { reason: 'overflow', willRetry: false, summarizer: 'host' }); // 0
    log.append('user/message', { content: `${SUMMARY_PREFIX} 旧摘要`, source: 'compaction' }); // 1
    log.append('compaction/end', { reason: 'aborted' }); // 2
    log.append('llm/usage', { callId: 'c1', priority: 'foreground' }); // 3
    log.append('user/message', { content: '真实问题', source: 'user' }); // 4
    log.append('turn/start', {}); // 5
    log.append('assistant/message', { content: [{ type: 'text', text: '真实回答' }], stopReason: 'stop' }); // 6
    log.append('turn/end', { reason: 'completed' }); // 7

    const picked = oldestTurnRangeOf(
      {
        ranges: [
          { start: 0, end: 1 },
          { start: 4, end: 7 },
        ],
      },
      log.events(),
      log.projection(),
    );
    expect(picked).toEqual({ start: 4, end: 7 });

    // 仅含纯载体段时返 null（不可执行）
    expect(oldestTurnRangeOf({ ranges: [{ start: 0, end: 1 }] }, log.events(), log.projection())).toBeNull();
  });

  it('MF-2c 阈值路第 8 次失败降级使用宿主原案 plan，不受插件调整裁窄范围影响', async () => {
    const log = turnsLog(6, 's-mf2-host-plan');
    const service = createCompactionService({
      channel: { complete: async () => ({ text: '' }) },
      config: { cooldownMs: 0, tailKeep: 2 },
      // 插件每轮把区间收窄到后段 [8, 19]（跳过最旧可遮 turn 2 [4, 7]）
      onBeforeCompact: async (input) => ({
        value: { ...input, plan: { start: 8, end: input.plan.end } },
      }),
      warn: () => undefined,
    });
    const fire = async () => {
      service.handleRunSettled({ log, usage: FIRE_200K });
      await service.drain();
    };
    for (const skips of [1, 2, 4, 8, 8, 8, 8]) {
      await fire();
      for (let s = 0; s < skips; s++) await fire();
    }
    await fire();
    // 降级按宿主原案遮最旧 turn 2（seq 4..7），而非插件裁窄后的 turn 3（seq 8..11）
    const surface = log.eventsOfType('compaction/surface')[0]!;
    expect(surface.surfaceOp).toEqual({ op: 'replace', start: 4, end: 7 });
  });

  it('MF-3 锁内复评现取窗口/maxTokens，且排队期间他路压缩落 compaction/surface 后 usage 路复评正确 retracted', async () => {
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          if (calls === 1) await gate;
          return { text: validSummary(`锁内复评#${calls}`) };
        },
      },
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: () => undefined,
    });
    const logA = turnsLog(6, 's-mf3-blocker');
    const logB = turnsLog(6, 's-mf3-target');
    // 会话 A 占住全局串行链
    const pA = service.compactNow(logA);
    // 排队期间：先排会话 B 的溢出压缩，紧接着排会话 B 的阈值压缩（带高 usage 锚）
    const pOverflowB = service.compactForOverflow(logB);
    const anchorB = logB.events().findLast((e) => e.type === 'assistant/message')!.seq;
    service.handleRunSettled({
      log: logB,
      usage: { input: 120_000, contextWindow: 200_000, anchorSeq: anchorB },
    });
    releaseFirst();
    expect(await pA).toBe('compacted');
    expect(await pOverflowB).toBe('compacted');
    await service.drain();
    // 溢出已落 surface：后排的阈值任务锁内复评识别到压前 usage 过期，按新投影走 estimate 路判 below → retracted，零二次压缩！
    expect(logB.eventsOfType('compaction/start')).toHaveLength(1);
    expect(logB.eventsOfType('compaction/skip').at(-1)!.data).toMatchObject({ gate: 'retracted' });

    // 同步锁：排队期间动态抬大配置槽 fallbackWindowTokens 与调小 effectiveMaxTokensOf，锁内复评现取新值 → retracted
    let dynFallbackWindow = 65_536;
    let dynMaxTokens = 32_768;
    let releaseGate2!: () => void;
    const gate2 = new Promise<void>((resolve) => {
      releaseGate2 = resolve;
    });
    let calls2 = 0;
    const dynService = createCompactionService({
      channel: {
        complete: async () => {
          calls2 += 1;
          if (calls2 === 1) await gate2;
          return { text: validSummary(`动态复评#${calls2}`) };
        },
      },
      getConfig: () => ({ ...DEFAULT_COMPACTION_CONFIG, cooldownMs: 0, fallbackWindowTokens: dynFallbackWindow }),
      effectiveMaxTokensOf: () => dynMaxTokens,
      warn: () => undefined,
    });
    const blocker2 = turnsLog(6, 's-mf3-dyn-a');
    const target2 = turnsLog(6, 's-mf3-dyn-b');
    const pBlocker2 = dynService.compactNow(blocker2);
    // 入队时 64K 窗 + 32_768 → triggerAt=19_660，input=22_000 触发入队；排队期间翻为 200K + 8_192 → triggerAt=100_000
    dynService.handleRunSettled({ log: target2, usage: { input: 22_000 } });
    dynFallbackWindow = 200_000;
    dynMaxTokens = 8_192;
    releaseGate2();
    expect(await pBlocker2).toBe('compacted');
    await dynService.drain();
    expect(target2.eventsOfType('compaction/start')).toHaveLength(0);
    expect(target2.eventsOfType('compaction/skip').at(-1)!.data).toMatchObject({ gate: 'retracted' });
  });

  it('MINOR-1 小数配置值（summaryOutputTokens / safetyMarginTokens / reserveMinTokens）按 floor 截断为整数且 maxTokens 为整数', async () => {
    const point = computeTriggerPoint({
      effectiveWindow: 200_000,
      config: {
        ...DEFAULT_COMPACTION_CONFIG,
        summaryOutputTokens: 4_096.9,
        safetyMarginTokens: 1_500.7,
        reserveMinTokens: 12_000.8,
      },
      effectiveMaxTokens: 32_768.6,
    });
    expect(Number.isInteger(point.summaryOutputTokens)).toBe(true);
    expect(Number.isInteger(point.safetyMarginTokens)).toBe(true);
    expect(Number.isInteger(point.capacityLimit)).toBe(true);
    expect(Number.isInteger(point.triggerAt)).toBe(true);
    expect(point.summaryOutputTokens).toBe(4_096);
    expect(point.safetyMarginTokens).toBe(1_500);

    let seenMaxTokens: number | undefined;
    const service = createCompactionService({
      channel: {
        complete: async (req) => {
          seenMaxTokens = req.maxTokens;
          return { text: validSummary('整数 maxTokens') };
        },
      },
      config: { cooldownMs: 0, summaryOutputTokens: 4_096.9 },
      warn: () => undefined,
    });
    expect(await service.compactNow(turnsLog(6, 's-int-mt'))).toBe('compacted');
    expect(seenMaxTokens).toBe(4_096);
    expect(Number.isInteger(seenMaxTokens)).toBe(true);
  });

  it('MINOR-4 addedToolSchemaTokensOf 捕获锚后同名工具 schema 参数扩容净增量', () => {
    const log = new SessionLog({ sessionId: 's-tool-grow' });
    log.append('request/header', {
      config: {},
      systemPrompt: '',
      toolSchemas: [{ name: 'bash', description: 'run', parameters: { type: 'object' } }],
      reason: 'initial',
    });
    const anchor = log.append('assistant/message', { content: [{ type: 'text', text: 'ok' }], stopReason: 'stop' });
    log.append('request/header', {
      config: {},
      systemPrompt: '',
      toolSchemas: [
        { name: 'bash', description: 'run'.repeat(200), parameters: { type: 'object', extra: 'X'.repeat(400) } },
      ],
      reason: 'change',
    });
    expect(addedToolSchemaTokensOf(log.events(), anchor.seq)).toBeGreaterThan(200);
  });

  it('MINOR-6a nudge 二次结果过全部四拒与超两倍检查（length→summary-truncated / error→通道失败 / 过短→summary-too-short / 超两倍→人读）', async () => {
    const badFormatFirst = `无标题纯正文：${'内容展开描述记录要点。'.repeat(65)}`;
    const runNudgeSecond = async (second: { text: string; finishReason?: SummaryFinishReason }) => {
      let step = 0;
      const log = turnsLog(6, 's-nudge-2nd');
      const service = createCompactionService({
        channel: {
          complete: async () => {
            step += 1;
            return step === 1 ? { text: badFormatFirst } : second;
          },
        },
        config: { cooldownMs: 0 },
        warn: () => undefined,
      });
      expect(await service.compactNow(log)).toBe('failed');
      expect(step).toBe(2);
      return (log.eventsOfType('compaction/end')[0]!.data as { error: string }).error;
    };
    expect(await runNudgeSecond({ text: validSummary('截断'), finishReason: 'length' })).toBe('summary-truncated');
    expect(await runNudgeSecond({ text: '太短' })).toBe('summary-too-short');
    const chanErr = await runNudgeSecond({ text: validSummary('通道错'), finishReason: 'error' });
    expect(['summary-empty', 'summary-truncated', 'summary-too-short', 'summary-format']).not.toContain(chanErr);
    const overrunErr = await runNudgeSecond({ text: `${validSummary('超长')}${'z'.repeat(4_500)}` });
    expect(overrunErr).toContain('超预算两倍');
  });

  it('MINOR-6b 阈值路第 8 次失败降级在飞静默期暂存 → 结算兑现后计数归零；空闲逐出帽不逐失败/停机态；remainMs 双向取大', async () => {
    // 1) 在飞静默期降级暂存 + 兑现复位
    let busy = false;
    let shouldFail = true;
    let calls = 0;
    const service = createCompactionService({
      channel: {
        complete: async () => {
          calls += 1;
          if (calls === 8) busy = true; // 第 8 次失败返回时模拟新 run 已起跑
          return { text: shouldFail ? '' : validSummary('兑现后恢复') };
        },
      },
      isBusy: () => busy,
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: () => undefined,
    });
    const log = turnsLog(6, 's-degrade-park');
    const fire = async () => {
      service.handleRunSettled({ log, usage: FIRE_200K });
      await service.drain();
    };
    for (const skips of [1, 2, 4, 8, 8, 8, 8]) {
      await fire();
      for (let s = 0; s < skips; s++) await fire();
    }
    await fire(); // 第 8 次失败 → 降级因 busy 暂存（零新 surface）
    expect(log.eventsOfType('compaction/surface')).toHaveLength(0);
    // 静默后结算：flushParked 兑现降级块并复位失败计数；再追发一拍立即可走正常摘要路（非降级/非停机）
    busy = false;
    shouldFail = false;
    service.handleRunSettled({ log, usage: { input: 1, contextWindow: 200_000 } });
    await service.drain();
    expect(log.eventsOfType('compaction/surface')).toHaveLength(1);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed', occludedMessages: 2 });
    const callsBeforeResume = calls;
    service.handleRunSettled({ log, usage: FIRE_200K });
    await service.drain();
    expect(calls).toBe(callsBeforeResume + 1);
    expect(log.eventsOfType('compaction/end').at(-1)!.data).toMatchObject({ reason: 'completed' });

    // MINOR-5：降级五步写盘抛错 → 落 [COMPACTION_DEGRADE_FAILED] 与 [COMPACTION_DEGRADE_STOPPED] 告警并停机
    let degErrCalls = 0;
    const degErrWarns: string[] = [];
    const degErrService = createCompactionService({
      channel: {
        complete: async () => {
          degErrCalls += 1;
          return { text: '' };
        },
      },
      config: { cooldownMs: 0, tailKeep: 2 },
      warn: (m) => degErrWarns.push(m),
    });
    const degErrLog = turnsLog(6, 's-degrade-write-err');
    for (const skips of [1, 2, 4, 8, 8, 8, 8]) {
      expect(await degErrService.compactForOverflow(degErrLog)).toBe('failed');
      for (let s = 0; s < skips; s++) expect(await degErrService.compactForOverflow(degErrLog)).toBe('failed');
    }
    // 第 8 次溢出失败后进入降级落账：注入 appendWithSurfaceOp 抛错模拟写盘异常
    const origAppendSurface = degErrLog.appendWithSurfaceOp.bind(degErrLog);
    degErrLog.appendWithSurfaceOp = () => {
      throw new Error('模拟降级写盘故障');
    };
    expect(await degErrService.compactForOverflow(degErrLog)).toBe('failed');
    degErrLog.appendWithSurfaceOp = origAppendSurface;
    expect(degErrCalls).toBe(8);
    expect(degErrWarns.some((w) => w.includes('COMPACTION_DEGRADE_FAILED'))).toBe(true);
    expect(degErrWarns.filter((w) => w.includes('COMPACTION_DEGRADE_STOPPED'))).toHaveLength(1);
    // 已停机：再次调用不再调通道也不再重复告警
    expect(await degErrService.compactForOverflow(degErrLog)).toBe('failed');
    expect(degErrCalls).toBe(8);
    expect(degErrWarns.filter((w) => w.includes('COMPACTION_DEGRADE_STOPPED'))).toHaveLength(1);

    // 2) 空闲态逐出帽（idleStatesCap=2）豁免失败冷却态
    let evictCalls = 0;
    const evictService = createCompactionService({
      channel: {
        complete: async () => {
          evictCalls += 1;
          return { text: '' };
        },
      },
      idleStatesCap: 2,
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    const failLog = turnsLog(6, 's-evict-keep');
    evictService.handleRunSettled({ log: failLog, usage: FIRE_200K });
    await evictService.drain();
    expect(evictCalls).toBe(1);
    // 灌 5 个薄会话触发空闲态逐出扫
    for (let i = 0; i < 5; i++) {
      const thin = new SessionLog({ sessionId: `s-thin-${i}` });
      thin.append('user/message', { content: '薄', source: 'user' });
      evictService.handleRunSettled({ log: thin, usage: FIRE_200K });
    }
    await evictService.drain();
    // failLog 的冷却态未被逐出，仍跳过 1 拍！
    evictService.handleRunSettled({ log: failLog, usage: FIRE_200K });
    await evictService.drain();
    expect(evictCalls).toBe(1);

    // 3) remainMs 双向取大：防抖余量 > 失败冷却，以及 失败冷却 > 防抖余量
    let nowMs = 10_000;
    let failStep = false;
    let dynCooldownMs = 5_000;
    const rmService = createCompactionService({
      channel: {
        complete: async () => ({ text: failStep ? '' : validSummary('双向 remainMs') }),
      },
      now: () => nowMs,
      getConfig: () => ({ ...DEFAULT_COMPACTION_CONFIG, cooldownMs: dynCooldownMs, tailKeep: 2 }),
      warn: () => undefined,
    });
    const rmLog = turnsLog(8, 's-remain-both');
    // 先成功一次建防抖锚 lastCompactAt = 10_000
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K });
    await rmService.drain();
    // 方向 A（防抖余量 > 失败冷却）：在防抖窗内先通过溢出路失败 1 次（冷却 1 拍），
    // 将 cooldownMs 调为 1_000 使失败冷却估算 = 1_000，再调回 10_000、nowMs=11_000 → 防抖余量 9_000 vs 失败冷却 1*10_000；
    // 为直接构造「防抖余量 > 失败冷却」：lastCompactAt=10_000、nowMs=11_000、cooldownMs=10_000（防抖余 9_000）——
    // 失败冷却 1 拍 = 1 * cooldownMs = 10_000 ≥ 9_000，故当 cooldownMs 较小时（如 2_000）防抖余量 0 < 2_000；
    // 若单测覆盖「失败 2 拍（10_000 > 防抖 0）」与「防抖窗内无失败冷却（4_000 > 0）」即可双向验证！
    nowMs = 11_000; // 防抖余量 4_000（无失败冷却）
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K });
    await rmService.drain();
    expect((rmLog.eventsOfType('compaction/skip').at(-1)!.data as { remainMs: number }).remainMs).toBe(4_000);
    // 推进到 16_000（出防抖窗）失败 2 次 → 冷却 2 拍（2 * 5_000 = 10_000 > 防抖 0）
    nowMs = 16_000;
    failStep = true;
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K }); // 败 1（冷却 1 拍）
    await rmService.drain();
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K }); // 跳过（remainMs = 5_000）
    await rmService.drain();
    expect((rmLog.eventsOfType('compaction/skip').at(-1)!.data as { remainMs: number }).remainMs).toBe(5_000);
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K }); // 败 2（冷却 2 拍 → 10_000）
    await rmService.drain();
    rmService.handleRunSettled({ log: rmLog, usage: FIRE_200K });
    await rmService.drain();
    expect((rmLog.eventsOfType('compaction/skip').at(-1)!.data as { remainMs: number }).remainMs).toBe(10_000);
    // 另验同时在场（防抖余量 4_000 vs 失败冷却 1 拍 × 5_000 = 5_000 → 取大 5_000）
    dynCooldownMs = 5_000;
    const bothLog = turnsLog(8, 's-remain-overlap');
    failStep = false;
    nowMs = 20_000;
    rmService.handleRunSettled({ log: bothLog, usage: FIRE_200K }); // 成功：lastCompactAt = 20_000
    await rmService.drain();
    failStep = true;
    expect(await rmService.compactForOverflow(bothLog)).toBe('failed'); // 溢出失败 1 次：summaryCooldownRunsLeft = 1
    nowMs = 21_000; // 防抖余量 = 4_000，失败冷却 = 5_000 → 取较大者 5_000
    rmService.handleRunSettled({ log: bothLog, usage: FIRE_200K });
    await rmService.drain();
    expect((bothLog.eventsOfType('compaction/skip').at(-1)!.data as { remainMs: number }).remainMs).toBe(5_000);
  });
});
