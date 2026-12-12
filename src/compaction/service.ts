/**
 * compaction 服务面（05 §2.1 五步骨架 + §2.3 溢出兜底 + §2.2 手动压缩——
 * 编排层）。
 *
 * 四入口（types.CompactionService）：handleRunSettled（阈值路 fire-and-forget；
 * 亦是手动排队位的排干点——settle 先排干手动位再进阈值判定，05 §2.2 第 2 条）、
 * compactForOverflow（溢出应急可等待）、compactNow（手动压缩——五值
 * ManualOutcome）、drain（排空收口）。
 *
 * 并发模型（05 §2.1「多会话分账」）：后台压缩任务并发上限 = 1——全局串行链
 * ⊇ per-session 互斥；溢出路与手动路入同一链（「先排空已排队压缩再执行」由
 * FIFO 天然达成）。per-session 防抖状态（冷却锚/进行中标志/手动排队位）内存态、
 * 重启清零——丢一次压缩无正确性损失（下轮触发补上）；空闲态逐出帽 256（04 篇
 * Job 注册表同款帽值纪律——防长开进程无界累积；冷却窗内锚持态逐出豁免〔05 §2.1
 * 2026-10-19 挖掘 77 轮批注——冷却锚存续位条款〕：锚不得因帽逐出在同进程内
 * 静默丢失）。
 *
 * U4 槽位化（2026-09-09 落码）：三 seam 晚绑定——getConfig（配置槽·阈值/溢出/
 * 手动三路数值同生效）、getProvider（摘要 provider 槽·只作用阈值路）、
 * onBeforeCompact（接管缝·阈值路排队体内区间规划后派发——本模块零 context
 * 边，host 装配把 dispatch.waterfall 接进来）。算法执行段 60s 预算、回落三律、
 * 三振熔断（pluginId 合并计数、任一路成功复位）皆本件执法。手动路（05 §2.2）
 * 恒宿主缺省算法——两 seam 射程维持「只作用阈值路」不扩。
 *
 * 压缩进度事件（05 §2.1 触发两段式段行尾 2026-12-09 规范先行批注〔上下文压缩进度
 * 呈现〕）：组装选项进度 seam `onProgress`——fiveStep 进摘要算法之前起、至终帧止
 * （阈值 / 溢出 / 手动三路共用的唯一发射位），纯活体（不落 durable、不改写序、不
 * 参与恢复）；通道增量回调经 `SummaryChannel.complete` 第二参接入、发射侧节流。与
 * start 后置 / 落账静默期律的关系一字不动——只把算法执行期这段此前 durable 流零
 * 事件的窗口以活体帧呈现。
 */
import { inWindowTokensOf } from '../contracts/index.js';
import { splitCharCounts } from '../session/index.js';
import type { ProjectedCharCounts, ProjectedMessage, SessionLog } from '../session/index.js';
import type {
  BeforeCompactResult,
  CompactionConfig,
  CompactionService,
  ManualCompactOptions,
  ManualOutcome,
  ManualQueuedSettledEvent,
  OverflowOutcome,
  RunUsageFact,
  SegmentPlan,
  SegmentRange,
  SessionBeforeCompactInput,
  SummarizerFn,
  SummaryChannel,
  SummaryCompleteOptions,
  SummaryFinishReason,
  SummaryQualityReason,
  ThresholdBasis,
  CompactionProgressEvent,
} from './types.js';
import { DEFAULT_COMPACTION_CONFIG, DEFAULT_EFFECTIVE_MAX_TOKENS } from './types.js';
import {
  addedToolSchemaTokensOf,
  buildSummaryPrompt,
  clipRangesToOuterBounds,
  computeTriggerPoint,
  degradeImageRefsForMaterial,
  dropProjectionEmptyRanges,
  estimateScaled,
  estimateTokensOf,
  evaluateThreshold,
  imageCountOf,
  normalizeClippedRanges,
  oldestTurnRangeOf,
  planFromRange,
  planFromRanges,
  planSegment,
  prepareTranscript,
  previousSummaryText,
  SUMMARY_PREFIX,
  summaryBudgetFor,
  SUMMARY_OUTPUT_WINDOW_RATIO,
  UNION_BUDGET_RATIO,
  windowGuardBlocked,
  validateAdjustedRange,
  type CompactionReason,
} from './policy.js';
import { ccrDirectoryOf, ccrHashOf, withCcrSection } from './ccr.js';
import { materialBudgetAliasWarnLine, mergeDefinedConfig, resolveMaterialBudgetOverride } from './slots.js';

/** per-session 防抖状态（内存态——重启清零即丢冷却锚，无正确性损失） */
interface SessionCompactionState {
  /** 上次成功压缩时间（冷却锚；null = 尚未压过） */
  lastCompactAt: number | null;
  /** 进行中/已排队标志（防重入——触发层检查，排队体 finally 清） */
  pending: boolean;
  /**
   * 手动排队位（05 §2.2 第 2 条——busy 期 /compact 排队账 + instructions
   * 暂存〔指引不因排队丢失——排干时透传〕；null = 无排队。单席位：已占时
   * 后续手动命令入口即拒 'pending'；消费位 = handleRunSettled 排干路径）。
   */
  manualQueued: { instructions?: string } | null;
  /**
   * 落账暂存件（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注）：摘要已产出、
   * 落账待静默期的压缩；null = 无暂存。兑现点两处（handleRunSettled 头部 / 溢出腿
   * 入口），任一入口先兑现——同会话至多一件（兑现先于该会话一切后续压缩动作）。
   */
  parked: ParkedCompaction | null;
  /**
   * 摘要连续失败计数（05 §2.1 ②1 批——进程内态，重启清零、不 durable）：阈值路与溢出
   * 兜底路共享同一计数；成功一次或用户新输入重置；达 8 即达降级线。
   */
  summaryFailures: number;
  /**
   * 摘要失败冷却窗（以 run 结算拍计的剩余拍数；0 = 无冷却）：第 k 次连续失败后冷却
   * min(2^(k−1), 8) 个 run。阈值路与溢出兜底路共享同一计数与冷却。
   */
  summaryCooldownRunsLeft: number;
  /** 摘要失败冷却 warn 账（每窗至多一条——出窗复位） */
  summaryCooldownWarned: boolean;
  /** 降级不可执行后停止自动摘要尝试（真用户新输入落账后恢复） */
  autoCompactionStopped: boolean;
  /** 降级不可执行告警已落（每会话至多一条——05 §2.1 降级路段） */
  degradeStopWarned: boolean;
  /** 最近一次计入摘要失败时的末条真用户 user/message seq（-1 = 当时无；用于真用户新输入自动重置判定） */
  failureWatermarkUserSeq: number;
}

/** 摘要失败降级线（连续失败达此数即走「强制截断最旧 turn」降级路——05 §2.1 ②1 批 Q3 默认执行） */
const SUMMARY_FAILURE_DEGRADE_AT = 8;

/** 摘要失败冷却拍数上限（指数退避 min(2^(k−1), 8) 的封顶——序列 1 / 2 / 4 / 8 / 8 …） */
const SUMMARY_COOLDOWN_RUNS_CAP = 8;

/** 过短拒长度下限（防小配置把阈值压得过低——05 §2.1 摘要质量闸 ③） */
const SUMMARY_TOO_SHORT_FLOOR = 500;

/** 宿主缺省算法五段标题（模板拒判据——命中不足一半即不中；nudge 重试一次） */
const SUMMARY_SECTION_HEADINGS = ['任务概述', '关键决策', '未竟事项', '工具与文件痕迹', '下一步建议'] as const;

/** nudge 重试时追加的格式提醒块（随本次在飞的第二次 complete 调用、不落 durable） */
const SUMMARY_FORMAT_NUDGE =
  '\n\n## 格式纠正（上一次产出未满足结构要求）\n请严格按五段结构重新输出摘要，每段以如下标题行开头：\n1. 任务概述：\n2. 关键决策：\n3. 未竟事项：\n4. 工具与文件痕迹：\n5. 下一步建议：\n只输出摘要正文，不要输出其他说明。';

/**
 * 摘要质量闸（05 §2.1「摘要质量闸」段——纯函数校验节点）：返回首个命中的拒收分型
 * （undefined = 通过）。受查面：①空拒与③过短拒全算法路；②截断拒仅宿主通道
 * （finishReason 位——SummarizerFn 无此位、契约不扩）；④模板拒仅宿主缺省算法。
 */
function summaryQualityReject(
  text: string,
  input: { finishReason?: SummaryFinishReason; summaryMinChars: number; checkFormat: boolean },
): SummaryQualityReason | undefined {
  const trimmed = text.trim();
  if (trimmed.length === 0) return 'summary-empty';
  if (input.finishReason === 'length') return 'summary-truncated';
  if (trimmed.length < Math.max(SUMMARY_TOO_SHORT_FLOOR, Math.floor(input.summaryMinChars / 4))) {
    return 'summary-too-short';
  }
  if (input.checkFormat) {
    const hits = SUMMARY_SECTION_HEADINGS.filter((heading) => trimmed.includes(heading)).length;
    if (hits < Math.ceil(SUMMARY_SECTION_HEADINGS.length / 2)) return 'summary-format';
  }
  return undefined;
}

/** 过短拒阈值（导出供回归锁断言——与 summaryQualityReject 同源） */
export function summaryTooShortFloor(summaryMinChars: number): number {
  return Math.max(SUMMARY_TOO_SHORT_FLOOR, Math.floor(summaryMinChars / 4));
}

/**
 * 压缩失败 error 位取值（05 §1.1 compaction/end ②1 批注）：质量闸拒收取稳定四型分型串
 * （观测面断言精确串）；其余失败维持人读收形（既有「产物超 maxChars × 2」与通道级失败不变）。
 */
function compactionErrorMessage(err: unknown): string {
  return err instanceof SummaryQualityError ? err.message : String(err);
}

/**
 * 一次压缩的落账素材（摘要已产出——四件落账与暂存共用的形）：区间 + 摘要产物 +
 * 归因 + 触发时判据快照（溢出路 / 手动路 basis 恒缺席——undefined 展开零键）。
 */
interface ProducedCompaction {
  readonly reason: 'threshold' | 'overflow' | 'manual';
  readonly plan: SegmentPlan;
  readonly basis: ThresholdBasis | undefined;
  readonly text: string;
  readonly summarizer: string;
}

/**
 * 落账暂存件（内存态——与「压缩排队状态不 durable」同律：丢一次无正确性损失，
 * 下次触发重做）。溢出路不入暂存（驱动在自身结算序内调用——调用期驱动不落账，
 * 本就是静默点）。
 */
interface ParkedCompaction extends Omit<ProducedCompaction, 'reason'> {
  readonly reason: 'threshold' | 'manual';
  readonly parkedAt: number;
}

/** 空闲态逐出帽（在飞/排队态不逐——只逐空闲；冷却窗内锚持态豁免——77 轮批注） */
const IDLE_STATES_CAP = 256;

/** 三振阈值（05 §2.1 回落三律第 3 律——同一 pluginId 进程级连续 3 次失败停用） */
const STRIKE_LIMIT = 3;

/** fallback 词错误摘要截断长度（防单条爆账——审计面够诊断即可） */
const FALLBACK_ERROR_MAX = 500;

/**
 * 落账暂存帽（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注⑦）：进程级条数——
 * 会话退役而无结算的形不留无界账；超帽先进先出丢弃 + warn（丢一次无正确性损失）。
 */
const PARKED_CAP = 64;

/**
 * 增量帧节流——时间判据（05 §2.1 触发两段式段行尾 2026-12-09 规范先行批注〔上下文压缩
 * 进度呈现〕③：距上枚增量帧 ≥ 250ms 或自上帧起比率增量 ≥ 0.02，二者满足其一即发；
 * 无新增文本不发；阶段帧与终帧不受节流、必发）。
 */
const PROGRESS_INCREMENT_MIN_INTERVAL_MS = 250;

/**
 * 增量帧节流——比率判据（自上枚已发增量帧起的目标比率增量；目标比率 = 已产出字符数 / 摘要预算上限）。
 * 规范句「比率增量 ≥ 0.02」走**整数域**比较：Δ字符数 × 50 ≥ 预算上限（50 = 1 / 0.02）——
 * 浮点减法在恰值处有噪声（60 / 2000 − 20 / 2000 = 0.0199…），整数域下「≥」逐值成立。
 */
const PROGRESS_INCREMENT_MIN_RATIO_SCALE = 50;

/**
 * 单次压缩的进度发射器（同日批注 ①③ 的实现位——fiveStep 进摘要算法之前起、至终帧止；
 * 载荷逐字段真源 08 篇 §5.2 表末行同日批注）。纯活体：不落 durable、不改写序、不参与
 * 恢复——只把「算法执行期」这段此前 durable 流零事件的窗口以活体帧呈现。
 */
interface ProgressTracker {
  /** 阶段帧（planning / summarizing / writing——不受节流、必发；不携产出两位） */
  stage(stage: 'planning' | 'summarizing' | 'writing'): void;
  /**
   * 通道回调迄今全文（增量帧——经节流）。targetChars = 本次宿主通道调用的摘要预算上限
   * （与适配器终值按 maxChars 截断同尺——回调侧同钳，读数不越预算）
   */
  text(fullTextSoFar: string, targetChars: number): void;
  /** 终帧（立即落账形）：四件同步落账**之后**调——后值估算只能落账后算 */
  done(): void;
  /** 终帧（暂存形）：落账待静默期——不携前后估算两值 */
  deferred(): void;
}

/**
 * 当轮算法选择（05 §2.1 竞争裁决——生效序 takeover > provider 槽 > 宿主
 * complete 通道；「回落直达宿主不串联」= 失败回落射界，熔断忽略是资格除名后
 * 重选、不走该条款）。
 */
type Algo = { kind: 'host' } | { kind: 'plugin'; pluginId: string; fn: SummarizerFn };

/** 兑现丢弃形的用户面原因句（回执失败档中段——事件携带，不读日志；07 §4.4 禁内部词） */
const DEFERRED_DROPPED_RECEIPT = '暂存的压缩在兑现前已不再适用';

/** 算法执行段超时标记（fallback stage='timeout' 判型用） */
class AlgoTimeoutError extends Error {}

/** 插件路空文本产物标记（fallback stage='rejected' 判型用——同宿主通道失败律计入三振） */
class AlgoEmptyTextError extends Error {}

/** 插件路产物超预算标记（05 §2.1 行为纪律三条之②——stage='rejected' 计三振，与空文本同族） */
class AlgoOverrunError extends Error {}

/** 摘要质量闸拒收（05 §2.1 ②1 批——四型分型串；message 即稳定分型串，落 compaction/end.error） */
class SummaryQualityError extends Error {}

/** 组装选项（host 装配面） */
export interface CompactionServiceOptions {
  /** 摘要通道（complete 单发注入；缺省缺席——阈值路停用、溢出面恒报 failed） */
  readonly channel?: SummaryChannel;
  /** 配置覆盖（缺省 DEFAULT_COMPACTION_CONFIG） */
  readonly config?: Partial<CompactionConfig>;
  /**
   * 配置取值器（U4 配置槽——晚绑定）：每次判阈/规划/预算现取，boot 后 mount
   * 覆盖 settle、/reload 重跑自然生效。两路同生效（数值是宿主机制参数非策略
   * 算法）。缺省 = options.config 装配时常量合并（host 装配未接配置槽的直装形）。
   */
  readonly getConfig?: () => CompactionConfig;
  /**
   * 摘要 provider 槽容器（U4 算法换装·常设）：host 装配把
   * ctx.compaction.registerSummarizer 的登记容器接进来。只作用阈值路（溢出
   * 兜底恒宿主缺省算法系既有立法，槽不可及）。缺省无槽。
   */
  readonly getProvider?: () => { pluginId: string; fn: SummarizerFn } | undefined;
  /**
   * 接管缝派发 seam（U4 session_before_compact）：只在阈值路排队体内、区间
   * 规划后、start 落账前派发。host 装配包 dispatch.waterfall（pluginId 铸造
   * 覆写与 lastAdjustedBy 逐跳记录在装配层包装）——本模块零 context 边。
   */
  readonly onBeforeCompact?: (input: SessionBeforeCompactInput) => Promise<BeforeCompactResult>;
  /**
   * 排队兑现告知 seam（05 §2.2 第 2 条——排干执行完成回执的事件载荷）：
   * 本域只造载荷（ManualQueuedSettledEvent——成功/薄会话/失败三档 + end 载荷
   * 同笔数字），通道 notify 消费由 host 装配接线（TUI 命令面）。回调异常
   * 隔离（warn 可观测不反噬排干路径——emit 族同律）。缺省无消费者。
   */
  readonly onManualQueuedSettled?: (event: ManualQueuedSettledEvent) => void;
  /**
   * 压缩进度发射 seam（05 §2.1 触发两段式段行尾 2026-12-09 规范先行批注〔上下文压缩进度
   * 呈现〕①——先例 onManualQueuedSettled / warn；本模块零 context 边不变）：每枚进度帧
   * 携压缩会话 id 调一次（载荷 = contracts 活体词汇 `compaction_progress` 的成员形——
   * 逐字段真源 08 篇 §5.2 表末行同日批注）。发射位 = fiveStep 进摘要算法之前起、至终帧
   * 止（阈值 / 溢出 / 手动三路共用）；不发形 = 一切在 fiveStep 之前收场的路（skip 门 /
   * 薄会话 nothing / 干跑不过闭段 / 接管缝 veto）。宿主装配位接活体汇两腿（channels.emit
   * 腿 + 外部汇腿——04 §2 同日批注 ④）。回调异常隔离（warn 可观测、不反噬压缩路径——
   * emit 族同律）。缺省无消费者（通道亦不接增量回调——零观测零开销）。
   */
  readonly onProgress?: (sessionId: string, event: CompactionProgressEvent) => void;
  /** 算法执行段预算毫秒（U4 两帽分立之算法段——缺省 60s；provider 槽同帽） */
  readonly algoTimeoutMs?: number;
  /**
   * 空闲态逐出帽（缺省 IDLE_STATES_CAP 256——04 篇 Job 注册表同款帽值纪律）：
   * 注入小帽加速测试逐出路径（机制参数同源单取——测试勿硬编码复制帽值）。
   */
  readonly idleStatesCap?: number;
  /**
   * 会话忙判定（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注②）：true = 该会话
   * 有在飞 run——阈值路 / 手动路的落账不在此时进行（摘要照常产出、落账暂存，下一次
   * 结算或溢出腿入口兑现）。宿主装配注入（栈级读驱动在飞位）；缺省缺席 = 不设本律
   * （lib / 测试直装形零行为变——与 busy 位「服务层无驱动边」同一归属律）。
   */
  readonly isBusy?: (log: SessionLog) => boolean;
  /**
   * 生效窗口取值器（05 §2.1 装配四件行尾 2026-12-06 批注〔批 E 对端〕——服务组装选项新位、
   * 不在 API 快照面；单向依赖 compaction → session 不变）：返回该会话的上下文窗口 token。
   * 入参路别供取源分叉：阈值路 = 判阈同一窗口（结算供笔携窗优先、缺席回落本缝）；溢出路 =
   * 触发请求的窗口（末条响应实录模型的窗口、缺席回落会话现模型）；手动路 = 会话现模型的窗口。
   * 并集预算 U = UNION_BUDGET_RATIO × 生效窗口（只属阈值路 / 手动路——溢出路不设）、降级序
   * 判据预算 = min(配置 materialBudgetTokens, UNION_BUDGET_RATIO × 生效窗口)（三路）。
   * 宿主装配注入；缺省缺席 = 零行为变（回落配置槽 fallbackWindowTokens、不 warn——lib / 测试
   * 直装形）。回落 warn 口径：抛错 / 坏值〔非有限 / 非正〕= 回落配置槽 + 一条
   * `[COMPACTION_WINDOW_UNRESOLVED]`（每次解析失败各一条、不做 warn-once）；返 undefined =
   * 本路无窗可取的显式缺席——回落、不 warn。
   */
  readonly contextWindowOf?: (log: SessionLog, path: 'threshold' | 'overflow' | 'manual') => number | undefined;
  /**
   * 生效 maxTokens 取值器（②1 批——04 §5「摘要请求的输出预算覆盖例外」与 05 §2.1 触发公式组
   * 「输出预留」件的供数位）：返回会话当前模型的渠道声明输出上限解析值（按模型覆盖 > 渠道级 >
   * 占位 8_192）；缺席 = 无声明信息（输出预留回落占位 8_192、摘要请求预算仅按窗封顶）。
   * host 装配注入；异常/坏值视同缺席。入参路别同 contextWindowOf（溢出路取触发请求的实录模型）。
   */
  readonly effectiveMaxTokensOf?: (log: SessionLog, path: 'threshold' | 'overflow' | 'manual') => number | undefined;
  /** 时钟注入（缺省 Date.now——测试假钟面） */
  readonly now?: () => number;
  /** 失败可观测面（缺省 stderr 直写；装配根接 logger.warn） */
  readonly warn?: (message: string) => void;
}

/** fallback 词统一落账形（05 §1.1——回落三律第 3 律响亮记账；circuit 位末次记三振停用） */
function appendFallback(
  log: SessionLog,
  source: string,
  stage: 'throw' | 'timeout' | 'rejected',
  error: unknown,
  circuit = false,
): void {
  log.append('compaction/fallback', {
    source,
    stage,
    error: String(error).slice(0, FALLBACK_ERROR_MAX),
    ...(circuit ? { circuit: true } : {}),
  });
}

/**
 * obs-b 五门 skip 统一落账形（05 §1.1 compaction/skip + §2.1 判序定形注）：
 * fire 而被门挡才落（below 恒不落）；basis 十二件（②1 批扩形）= fire 判据快照（与 start
 * 同律——触发时刻判据素材）；remainMs 仅 cooldown 门随行（窗余值）；五门
 * 均不动冷却锚（skip 非 completed——下轮触发照常参与判阈）。
 */
function appendSkip(
  log: SessionLog,
  gate: 'pending' | 'cooldown' | 'no-segment' | 'retracted' | 'no-channel',
  basis: ThresholdBasis,
  remainMs?: number,
): void {
  log.append('compaction/skip', {
    gate,
    ...basis,
    ...(remainMs !== undefined ? { remainMs } : {}),
  });
}

/**
 * 正门干跑不过的拒绝形（gateRejectOf 产物）：index = 不过的区间在 plan.ranges 的下标，
 * message = 正门校验器报文（SESSION_SURFACE_OP_INVALID 原文）。多区间案逐区间干跑、任一
 * 不过 = 整案不落——拒绝形定位到具体区间。
 */
interface GateReject {
  readonly index: number;
  readonly message: string;
}

/**
 * 干跑不过的区间文本（05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范先行批注线面句
 * 「闭段 error / 丢弃 warn 的区间文本改逐区间」）：「区间 #k [a, b]（共 N 段）未过会话
 * 正门干跑：…」——单区间案读作「区间 #1 [a, b]（共 1 段）」。
 */
function gateRejectLine(plan: Pick<SegmentPlan, 'ranges'>, reject: GateReject): string {
  const range = plan.ranges[reject.index]!;
  return `区间 #${reject.index + 1} [${range.start}, ${range.end}]（共 ${plan.ranges.length} 段）未过会话正门干跑：${reject.message}`;
}

/**
 * 干跑不过的闭段落账（05 §2.1 五步骨架批注【批 B·②】——start + end{failed} 对）：
 * 不调摘要通道（省掉白烧的摘要模型调用与孤摘要）。其余位按既有失败闭段形：
 * `willRetry` = 阈值路、`basis` 随路（手动 / 溢出路恒缺席）、`summarizer` 记
 * 'host'（干跑不过形无算法调用——闭集不扩）。error 位逐区间定位（gateRejectLine）。
 */
function appendGateRejectedClosure(
  log: SessionLog,
  reason: 'threshold' | 'overflow' | 'manual',
  plan: Pick<SegmentPlan, 'ranges'>,
  basis: ThresholdBasis | undefined,
  reject: GateReject,
): void {
  log.append('compaction/start', {
    reason,
    willRetry: reason === 'threshold',
    ...(basis ?? {}),
    summarizer: 'host',
  });
  log.append('compaction/end', {
    reason: 'failed',
    error: `规划${gateRejectLine(plan, reject)}`,
  });
}

/**
 * 组装压缩服务。五步骨架两事件形（05 §2.1 步 3 勘正）：摘要 user/message
 * 普通 append（不带 surfaceOp——孤儿摘要处置条款依赖此形）；遮蔽指令
 * compaction/surface 经 appendWithSurfaceOp 正门独携信封。
 */
export function createCompactionService(options: CompactionServiceOptions = {}): CompactionService {
  const channel = options.channel;
  const getProvider = options.getProvider;
  const onBeforeCompact = options.onBeforeCompact;
  const onManualQueuedSettled = options.onManualQueuedSettled;
  const onProgress = options.onProgress;
  const algoTimeoutMs = options.algoTimeoutMs ?? 60_000;
  /** 空闲态逐出帽（缺省 IDLE_STATES_CAP；注入缝——测试小帽加速逐出路径） */
  const idleStatesCap = options.idleStatesCap ?? IDLE_STATES_CAP;
  const isBusy = options.isBusy;
  const contextWindowOf = options.contextWindowOf;
  const effectiveMaxTokensOf = options.effectiveMaxTokensOf;
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message: string) => process.stderr.write(`${message}\n`));
  // 配置晚绑定：getConfig seam 优先（U4 配置槽）；缺省 = 装配时常量合并。装配覆盖
  // options.config 经素材预算别名归一（批 D·④ 读法乙——与席位 partial 同一纯函数：
  // 只设退役字段 materialBudgetChars = 原数值读作 token 预算 + 一次 warn 提示迁移；
  // 同设两键新字段胜）——生效面恒以 materialBudgetTokens 表达
  const budgetResolution = resolveMaterialBudgetOverride(options.config ?? {});
  // getConfig seam 在场时 options.config 不参与取值（直装形专用）——别名告警随之不落
  if (options.getConfig === undefined && budgetResolution.aliasValue !== undefined) {
    warn(materialBudgetAliasWarnLine('宿主装配覆盖 config ', budgetResolution.aliasValue));
  }
  // 合并略过显式 undefined 值的键（mergeDefinedConfig——Partial 语义；与席位容器 getConfig 同调）
  const defaultConfig: CompactionConfig = mergeDefinedConfig(DEFAULT_COMPACTION_CONFIG, budgetResolution.override);
  const getConfig = options.getConfig ?? (() => defaultConfig);

  /** per-session 防抖分账（插入序即逐出序——Map 迭代序保真） */
  const states = new Map<string, SessionCompactionState>();
  /** 落账暂存的插入序账（先进先出丢弃的依据——同 Map 迭代序保真律） */
  const parkedOrder: string[] = [];
  /** 全局串行链尾（并发上限 1 的单点；链身永不 reject——尾接吞异常） */
  let chain: Promise<unknown> = Promise.resolve();
  /** 通道缺席告警旗（只告警一次——缺配是装配错误不是运行抖动） */
  let warnedNoChannel = false;
  /**
   * 三振表（进程级）：按 pluginId 合并计数——接管缝声明者与 provider 槽注册
   * 者同账；复位 = 同 pluginId 任一路成功即清（「连续」的合并计数语义）。
   * 熔断复位走进程重启（05 §2.1 回落三律第 3 律）。
   */
  const strikes = new Map<string, number>();
  const isTripped = (pluginId: string): boolean => (strikes.get(pluginId) ?? 0) >= STRIKE_LIMIT;

  /** 全局串行入队：前序成败不阻断后继；result 即刻挂 handler 防 unhandledRejection */
  function enqueue<T>(body: () => Promise<T>): Promise<T> {
    const result = chain.then(body, body);
    chain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** 取（或建）per-session 状态；建前按帽逐出空闲态 */
  function stateOf(sessionId: string): SessionCompactionState {
    let state = states.get(sessionId);
    if (state === undefined) {
      // 帽前逐出：只逐空闲态（在飞/手动排队中的删了会破防重入与排队兑现账）；
      // 全在飞时暂超帽可接受——帽执法不破在飞正确性。
      // 冷却锚逐出豁免（05 §2.1〔2026-10-19 挖掘 77 轮批注——冷却锚存续位条款〕）：
      // lastCompactAt 仍在冷却窗内（now - lastCompactAt < cooldownMs，判据与门③
      // 同式）的态不逐——不变式「冷却锚不得因帽逐出在同进程内静默丢失」。锚唯一
      // 存续位是本 Map（对照：溢出防重入锚 lastEndSeq 是 durable 派生、逐出不失
      // ——两类锚存续位不对称即缝位）。窗内态全豁免的极端形允许超帽驻留（帽是
      // 防空闲态无界账的可用性防线，近期压缩态有界——会话数本身有限；窗过即
      // 恢复可逐）。
      if (states.size >= idleStatesCap) {
        const nowMs = now();
        const cooldownMs = getConfig().cooldownMs; // 配置槽晚绑定现取（与门③同源）
        for (const [key, value] of states) {
          if (states.size < idleStatesCap) break;
          if (value.pending || value.manualQueued !== null || value.parked !== null) continue; // 在飞/排队/暂存态不逐
          // 冷却窗内锚持态 / 摘要失败冷却与降级停机态不逐（锚存续位保护——77 轮批注 + ②1 批）
          if (value.lastCompactAt !== null && nowMs - value.lastCompactAt < cooldownMs) continue;
          if (value.summaryFailures > 0 || value.summaryCooldownRunsLeft > 0 || value.autoCompactionStopped) continue;
          states.delete(key);
        }
      }
      state = {
        lastCompactAt: null,
        pending: false,
        manualQueued: null,
        parked: null,
        summaryFailures: 0,
        summaryCooldownRunsLeft: 0,
        summaryCooldownWarned: false,
        autoCompactionStopped: false,
        degradeStopWarned: false,
        failureWatermarkUserSeq: -1,
      };
      states.set(sessionId, state);
    }
    return state;
  }

  /**
   * 判阈真值比较量（05 §2.1 阈值段批注【批 A·①】）：在窗四桶全和——契约面单源
   * 纯函数（呈现构造位共调）；供笔缺席 = null（兜底路）。供笔四桶为可选位，
   * 缺桶按 0 计（只在求和侧——basis 的 cache 两件维持缺桶不落键）。
   */
  function usageTokensOf(usage: RunUsageFact | undefined): number | null {
    return usage === undefined ? null : inWindowTokensOf(usage);
  }

  /**
   * 真用户输入源白名单（与 persist/store.ts isRealUserSource / contracts EventSource 闭集同源）：
   * 仅认缺省（旧日志/直调形）、'user' 与 'channel:*'；排除 compaction 载体以及 schedule /
   * budget-extended / subagent-settled / subagent-approval-pending / plugin:* / session:* 等
   * 一切无人值守机器注入源（防无人值守机器轮自动清零失败冷却与 8 次降级计数）。
   */
  function isRealUserSource(source: unknown): boolean {
    return source === undefined || source === 'user' || (typeof source === 'string' && source.startsWith('channel:'));
  }

  /** 末条真用户 user/message 的 seq（仅认 isRealUserSource 白名单——排除机器注入与压缩载体）；无则 -1 */
  function lastRealUserMessageSeq(log: SessionLog): number {
    const events = log.events();
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]!;
      if (event.type !== 'user/message') continue;
      const data = event.data as { source?: unknown } | null;
      const source = data !== null && typeof data === 'object' ? data.source : undefined;
      if (!isRealUserSource(source)) continue;
      return event.seq;
    }
    return -1;
  }

  /** 末条 compaction/surface 的 seq（无则 -1——用于判断排队期他路压缩是否已使压前 usage 过期） */
  function lastCompactionSurfaceSeq(log: SessionLog): number {
    const surfaces = log.eventsOfType('compaction/surface');
    return surfaces.length > 0 ? surfaces[surfaces.length - 1]!.seq : -1;
  }

  /**
   * 用户新输入重置（05 §2.1 ②1 批「摘要失败冷却与降级路」段）：自上次失败后若有真用户
   * user/message 落账（仅认 isRealUserSource 白名单——非真用户机器注入源与压缩载体不计），
   * 即重置失败计数、冷却拍数与停机态（自动摘要路恢复尝试；degradeStopWarned 维持每会话至多一条）。
   */
  function maybeResetOnRealUserInput(log: SessionLog): void {
    const state = states.get(log.sessionId);
    if (state === undefined) return;
    if (state.summaryFailures === 0 && state.summaryCooldownRunsLeft === 0 && !state.autoCompactionStopped) return;
    if (lastRealUserMessageSeq(log) <= state.failureWatermarkUserSeq) return;
    state.summaryFailures = 0;
    state.summaryCooldownRunsLeft = 0;
    state.summaryCooldownWarned = false;
    state.autoCompactionStopped = false;
  }

  /**
   * 摘要步失败计入（05 §2.1 ②1 批「摘要失败冷却与降级路」段）：仅自动两路（threshold /
   * overflow）喂入——手动路失败即时回执、不计入。连续失败计数 +1 并置冷却拍数
   * min(2^(k−1), 8)；计数达 8 即达降级线、不再排冷却（紧接着走降级五步）。
   * watermarkUserSeq = 本次压缩开工时的末条真用户 user/message seq（只增不退）：若上轮异步
   * 阈值压缩在飞期间用户已发出新输入并触发新 run，该新输入晚于上轮开工水位，可在新 run
   * 入口按「用户新输入重置」恢复尝试；无新用户输入时两自动路共享同一失败计数与冷却。
   */
  function noteSummaryFailure(log: SessionLog, reason: 'threshold' | 'overflow', watermarkUserSeq: number): void {
    void reason; // 两自动路同账——参数仅供调用点自证射程（手动路不调）
    const state = stateOf(log.sessionId);
    state.summaryFailures += 1;
    state.summaryCooldownWarned = false;
    state.failureWatermarkUserSeq = Math.max(state.failureWatermarkUserSeq, watermarkUserSeq);
    state.summaryCooldownRunsLeft =
      state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT
        ? 0
        : Math.min(2 ** (state.summaryFailures - 1), SUMMARY_COOLDOWN_RUNS_CAP);
  }

  /** 摘要成功一次即重置失败计数、冷却与停机态（降级成功 / 手动成功 / 暂存兑现成功同调） */
  function noteSummarySuccess(log: SessionLog): void {
    const state = states.get(log.sessionId);
    if (state === undefined) return;
    state.summaryFailures = 0;
    state.summaryCooldownRunsLeft = 0;
    state.summaryCooldownWarned = false;
    state.autoCompactionStopped = false;
  }

  /** 降级不可执行 → 停止本会话自动摘要尝试并出一次告警（每会话至多一条） */
  function stopAutoCompactionWithWarn(sessionId: string, why: string): void {
    const state = stateOf(sessionId);
    state.autoCompactionStopped = true;
    state.summaryCooldownRunsLeft = 0;
    if (state.degradeStopWarned) return;
    state.degradeStopWarned = true;
    warn(
      `[COMPACTION_DEGRADE_STOPPED] ${sessionId}: 摘要连续失败达 ${SUMMARY_FAILURE_DEGRADE_AT} 次且降级不可执行（${why}）——停止自动摘要尝试，待用户新输入恢复`,
    );
  }

  /**
   * 降级路「强制截断最旧 turn」（05 §2.1 ②1 批——连续 8 次摘要失败后、接着的一次新的五步
   * 执行）：不调摘要模型，从本次规划区间中取最旧的一个完整可遮 turn（oldestTurnRangeOf），
   * 过正门干跑后以宿主固定占位 user/message（source='compaction'，writeCompaction 自动加
   * SUMMARY_PREFIX 与 CCR 目录段）同步落账四件（start / 占位载体 / surface / end{completed}）。
   * summarizer 记 'host'（闭集不扩）；降级成功即重置失败计数并推进冷却锚。
   * 返回：'written' 同步落账成功 / 'deferred' 在飞静默期暂存 / 'unexecutable' 降级不可执行
   * （无最旧完整 turn 或干跑不过）/ 'failed' 落账抛错（writeCompaction 已落 end{failed}）。
   */
  function degradeOldestTurn(
    log: SessionLog,
    plan: SegmentPlan,
    basis: ThresholdBasis | undefined,
    reason: 'threshold' | 'overflow',
  ): 'written' | 'deferred' | 'unexecutable' | 'failed' {
    const messages = log.projection();
    const singleRange = oldestTurnRangeOf(plan, log.events(), messages);
    if (singleRange === null) return 'unexecutable';
    const degradePlan = planFromRange(singleRange.start, singleRange.end, messages);
    if (degradePlan.occludedMessages < 1) return 'unexecutable';
    if (gateRejectOf(log, degradePlan) !== undefined) return 'unexecutable';
    // 注意：不带 SUMMARY_PREFIX——writeCompaction 统一拼前缀与 CCR 标记段（防双前缀）
    const text =
      `[降级占位] 摘要连续失败达 ${SUMMARY_FAILURE_DEGRADE_AT} 次——已按「强制截断最旧 turn」` +
      `降级处理：本段未生成模型摘要，直接遮蔽最旧一个完整轮次（事件区间 seq ${degradePlan.start}–${degradePlan.end}，` +
      `共 ${degradePlan.occludedMessages} 条消息 / ${degradePlan.occludedChars} 字符）。原文可经 ccr_retrieve 回取。`;
    // 落账静默期律：阈值路在飞期落账破坏 timeline 活数组——走暂存，兑现时落账并重置计数
    if (reason === 'threshold' && isBusy !== undefined && isBusy(log)) {
      park(log.sessionId, { reason, plan: degradePlan, basis, text, summarizer: 'host' });
      return 'deferred';
    }
    try {
      writeCompaction(log, {
        reason,
        plan: degradePlan,
        basis,
        text,
        summarizer: 'host',
      });
    } catch (err) {
      warn(`[COMPACTION_DEGRADE_FAILED] ${log.sessionId}: 降级五步落账异常：${compactionErrorMessage(err)}`);
      return 'failed'; // writeCompaction 已落 end-failed 闭段
    }
    noteSummarySuccess(log);
    return 'written';
  }

  /**
   * 末条 reason=completed 的 compaction/end seq（-1 = 从未成功压缩）——溢出路
   * 「他路已缩量」对账锚。只认 completed：failed（通道败）/vetoed（钩子否决）
   * 闭段零遮蔽零缩量，若也推进锚即假阳性「坐享其成」——溢出腿白烧
   * overflowAttempt 名额、窗口未缩立即再溢出；而 vetoed 形下溢出腿（恒宿主
   * 算法、钩子不作用）本可亲自成功压缩。failed/vetoed 形须诚实走亲自压缩/
   * 报败分支（对账锚收严——倒扫取末条 completed，跳过终因非 completed 的段）。
   */
  function lastEndSeq(log: SessionLog): number {
    const ends = log.eventsOfType('compaction/end');
    for (let i = ends.length - 1; i >= 0; i--) {
      if ((ends[i]!.data as { reason?: unknown }).reason === 'completed') return ends[i]!.seq;
    }
    return -1;
  }

  /**
   * 区间定案后的正门只读干跑（05 §2.1 五步骨架批注【批 B·②】）：以 appendWithSurfaceOp
   * 的同一校验器预检规划区间——零落账零投影步进；返回不过区间（undefined = 全过）。
   * 干跑信封 = 载体类型 `compaction/surface` + 与正式信封逐字相同的 `surfaceOp` +
   * 溯源 = 区间全列（正式信封的摘要 seq 未分配前形——校验器对溯源列的两条判据下
   * 结论与正式落账恒等；data 位通用形不读、传占位）。
   *
   * 多区间案（续接完整性律——05 §2.1 五步之四 2026-12-06 批注）：干跑位**逐区间**
   * （每区间一回——各在未施加前序区间的日志上、以钉 T 为前提：后续段的起点恒在孔或
   * 让位之后，起点对齐律在真实日志上成立）；任一区间不过 = 整案不落（调用方闭段义务
   * 照常）。
   *
   * 三路干跑位（调用方「区间定案」位——fiveStep 本体不做干跑、只承接已过闸的
   * plan）：阈值路 = 宿主原案在派发之前一次、派发后终值 plan 被改写时再一次
   * （dispatchBeforeCompact 调整支）；溢出路 / 手动路 = 规划案定案后一次。
   */
  function gateRejectOf(log: SessionLog, plan: Pick<SegmentPlan, 'ranges'>): GateReject | undefined {
    for (let index = 0; index < plan.ranges.length; index++) {
      const range = plan.ranges[index]!;
      const sourceEventSeqs: number[] = [];
      for (let seq = range.start; seq <= range.end; seq++) sourceEventSeqs.push(seq);
      try {
        log.dryRunSurfaceOp(
          'compaction/surface',
          {},
          { op: 'replace', start: range.start, end: range.end },
          sourceEventSeqs,
        );
      } catch (err) {
        // 只认正门校验器的码——其余异常原样上抛（不被干跑位吞成「区间非法」）
        if (err instanceof Error && (err as { code?: unknown }).code === 'SESSION_SURFACE_OP_INVALID') {
          return { index, message: err.message };
        }
        throw err;
      }
    }
    return undefined;
  }

  /**
   * 宿主通道执行（直选路与回落位共用）：五段结构 prompt + 迭代链前次摘要 +
   * 字符制产物预算 + 补充指引块（05 §2.2 第 7 条——手动路 instructions 透传位，
   * 自动两路恒缺席）。素材超预算先降级再进 prompt（行为纪律三条之③——宿主
   * 缺省算法内政；批 D·④ 起预算 = token 估算制 `materialBudgetTokens`，降级序
   * = 三级〔工具结果逐条截断保头 → 长文本消息截断保头 → 旧结果折叠〕三路同享
   * + 溢出兜底路终级④〔残余剥离 → 旧的非工具结果消息折叠——批 D·④b，只属
   * 溢出路〕；降级档位走 warn 可观测面不立 durable 位，触发低频审计价值低）。
   * `reason` = 调用路（fiveStep 穿线——级④的触发判据与 warn 行 reason= 字段的
   * 取值源）。产物两查：空文本、显著超预算（超 maxChars 两倍——行为纪律三条
   * 之②防「遮五千换一万二」负收益压缩）皆按通道失败收口。
   * `progress` = 本次压缩的进度发射器（在场时通道接增量回调——回调携迄今全文、经发射器
   * 节流后转 `compaction_progress` 增量帧；seam 缺席形不接回调，04 §3.7 同日批注 ①）。
   */
  async function runHost(
    log: SessionLog,
    plan: SegmentPlan,
    reason: CompactionReason,
    windowTokens: number,
    instructions?: string,
    progress?: ProgressTracker,
  ): Promise<string> {
    const maxChars = summaryBudgetFor(plan.occludedChars, getConfig());
    // 降级序判据预算随窗（05 §2.1「摘要参数」行尾 2026-12-06 批注〔批 E 对端〕）：
    // min(配置 materialBudgetTokens, UNION_BUDGET_RATIO × 生效窗口)——窗 ≥ 配置 / 系数
    // （≈ 107K）时取配置值、零变；小窗下级①②③提前介入、溢出路级④折到的量随窗
    //（修前 64K 窗下级④折到 64K 配置预算仍超窗——自救请求必败）
    const material = prepareTranscript(degradeImageRefsForMaterial(plan.occluded), materialBudgetOf(windowTokens), {
      reason,
    });
    if (material.stage !== 'full') {
      // 诊断道 warn 行：stage = policy.MaterialStage 档位词；reason = 调用路（值域取
      // compaction/start{reason} 既有英文值域——溢出路的 exhausted 是否施过级④由此
      // 可辨、不增词）；文案「按序」列四级并注明级④只属溢出路
      warn(
        `[COMPACTION_MATERIAL_DEGRADED] ${log.sessionId}: stage=${material.stage} reason=${reason}（摘要素材超预算已降级——按序四级：工具结果截断保头 → 长文本消息截断保头 → 旧结果折叠 → 旧消息折叠〔先残余剥离、再折叠旧的非工具结果消息；级④只属溢出兜底路〕；重度溢出时防自救调用自身溢出）`,
      );
    }
    // 摘要请求输出预算（04 §5「摘要请求的输出预算覆盖例外」——②1 批）：min(摘要输出预留
    // 生效值, 生效 maxTokens)；只作用于本摘要请求的 maxTokens 请求参数、不参与主请求预算核算
    const maxTokens = summaryRequestMaxTokens(log, reason, windowTokens);
    const basePrompt = buildSummaryPrompt({
      occluded: material.messages,
      previousSummary: previousSummaryText(log.events()),
      maxChars,
      // 补充指引（手动路 /compact 尾参——指引作用于摘要生成非区间规划；
      // 空白视为缺席，自动两路恒 undefined）
      ...(instructions !== undefined && instructions.trim().length > 0 ? { instructions } : {}),
    });
    // 增量回调（04 §3.7 2026-12-09 同日批注 ①——complete 第二参）：进度发射器在场才接
    // （回调全文计长钳于本次调用预算 maxChars——与下方终值截断同尺）；seam 缺席形
    // 通道零回调
    const callOptions: SummaryCompleteOptions | undefined =
      progress === undefined ? undefined : { onProgress: (text) => progress.text(text, maxChars) };
    const cfg = getConfig();
    let response = await callSummaryChannel(log, basePrompt, maxChars, maxTokens, callOptions);
    // 摘要质量闸（05 §2.1 ②1 批——四拒；宿主通道四型全查）：①空 / ②截断 / ③过短 即拒；
    // ④模板拒追加一次 nudge 重试（本次在飞的第二次 complete 调用、不落 durable、不入三振
    // 计数），二次仍不中才落 summary-format
    let rejected = summaryQualityReject(response.text, {
      finishReason: response.finishReason ?? 'stop',
      summaryMinChars: cfg.summaryMinChars,
      checkFormat: false,
    });
    if (rejected === undefined) {
      const formatOnly = summaryQualityReject(response.text, {
        finishReason: 'stop',
        summaryMinChars: cfg.summaryMinChars,
        checkFormat: true,
      });
      if (formatOnly === 'summary-format') {
        // nudge 重试：原 prompt 追加格式纠正块重发一次
        response = await callSummaryChannel(log, basePrompt + SUMMARY_FORMAT_NUDGE, maxChars, maxTokens, callOptions);
        rejected = summaryQualityReject(response.text, {
          finishReason: response.finishReason ?? 'stop',
          summaryMinChars: cfg.summaryMinChars,
          checkFormat: true,
        });
      }
    }
    if (rejected !== undefined) throw new SummaryQualityError(rejected);
    // 显著超预算 = 通道质量异常同族——负收益压缩拒收（遮蔽量 < 摘要量时照常
    // 落账即「压缩越压越长」，两倍线是容忍带而非许可带）；维持人读收形不入四型串
    if (response.text.length > maxChars * 2) {
      throw new Error(`摘要产物超预算两倍（${response.text.length} > ${maxChars * 2} 字符）——按通道失败拒收`);
    }
    return response.text;
  }

  /**
   * 摘要请求输出预算（04 §5 覆盖例外）：min(summaryOutputTokens(生效), 生效 maxTokens)。
   * 生效 maxTokens 取值器缺席 / 抛错 / 坏值时回落占位 8_192（DEFAULT_EFFECTIVE_MAX_TOKENS——
   * 与 computeTriggerPoint 触发公式组同源）。
   */
  function summaryRequestMaxTokens(log: SessionLog, reason: CompactionReason, windowTokens: number): number {
    const cfg = getConfig();
    const capped = Math.min(
      Math.floor(cfg.summaryOutputTokens),
      Math.floor(windowTokens * SUMMARY_OUTPUT_WINDOW_RATIO),
    );
    let effective: number | undefined;
    if (effectiveMaxTokensOf !== undefined) {
      const path = reason === 'threshold' ? 'threshold' : reason === 'overflow' ? 'overflow' : 'manual';
      try {
        effective = effectiveMaxTokensOf(log, path);
      } catch (err) {
        warn(
          `[COMPACTION_MAX_TOKENS_UNRESOLVED] ${log.sessionId}: 生效输出上限取值器抛错——摘要请求预算回落占位值：${String(err)}`,
        );
      }
    }
    const resolvedMaxTokens =
      effective !== undefined && Number.isFinite(effective) && effective > 0
        ? Math.floor(effective)
        : DEFAULT_EFFECTIVE_MAX_TOKENS;
    return Math.max(1, Math.min(capped, resolvedMaxTokens));
  }

  /**
   * 通道调用单点（nudge 重试同调）：异常原样上抛；返回 finishReason='error' 按通道失败收形
   * （05 §2.1 / 04 §3.7 ②1 批注——同抛错落 compaction/end{failed}，不入四型质量串）。
   */
  async function callSummaryChannel(
    log: SessionLog,
    prompt: string,
    maxChars: number,
    maxTokens: number,
    callOptions: SummaryCompleteOptions | undefined,
  ): Promise<{ text: string; finishReason?: SummaryFinishReason }> {
    const response = await channel!.complete(
      {
        prompt,
        maxChars,
        maxTokens,
        // 归因穿线（04 §5 单发计量批 mq）：压缩会话 id 供通道真身落 llm/usage——
        // 「压缩本就是该会话的压缩」归因就近诚实
        sessionId: log.sessionId,
      },
      callOptions,
    );
    if (response.finishReason === 'error') {
      throw new Error('摘要通道返回 finishReason=error——按通道失败收形');
    }
    return response;
  }

  /** 算法执行段预算帽（超时后原 promise 仍在跑——SummarizerFn 无 abort 面，产物弃用不采信） */
  function withTimeout(p: Promise<{ text: string }>, ms: number): Promise<{ text: string }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new AlgoTimeoutError(`算法执行段超预算 ${ms}ms`)), ms);
      p.then(
        (r) => {
          clearTimeout(timer);
          resolve(r);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }

  /**
   * 算法执行（U4）：host 直选失败原样上抛；插件路三段执法——60s 预算 → 失败
   * fallback 记账 + 三振推进 → 回落直达宿主（不串联试下一层）。回落成功记
   * summarizer='host'（谁失败由 fallback 词承载——05 §1.1 词表）；回落失败
   * 上抛（失败终局恒宿主通道失败）。instructions 只进宿主通道（手动路恒
   * host 直选——插件分支仅在阈值路，无指引形）。`reason` = 调用路（fiveStep
   * 穿线至宿主通道——直选与回落两位同传：素材降级终级④的触发判据）。
   * `progress` = 进度发射器：只接宿主通道（插件算法路 SummarizerFn 无回调——只有
   * 阶段帧；插件失败 / 超时回落宿主后增量帧照发，05 §2.1 同日批注 ③）。
   */
  async function runAlgo(
    log: SessionLog,
    plan: SegmentPlan,
    algo: Algo,
    reason: CompactionReason,
    windowTokens: number,
    instructions?: string,
    progress?: ProgressTracker,
  ): Promise<{ text: string; summarizer: string }> {
    if (algo.kind === 'host') {
      return { text: await runHost(log, plan, reason, windowTokens, instructions, progress), summarizer: 'host' };
    }
    try {
      const maxChars = summaryBudgetFor(plan.occludedChars, getConfig());
      const response = await withTimeout(
        algo.fn({
          sessionId: log.sessionId,
          occluded: plan.occluded,
          previousSummary: previousSummaryText(log.events()) ?? undefined,
          maxChars,
          plan,
        }),
        algoTimeoutMs,
      );
      // 空文本 / 过短产物同宿主通道失败律（fiveStep 既有）——计入三振（①空拒与③过短拒
      // 全算法路：插件 ①③ 拒收按 rejected 落 fallback 计次，与空文本 / 超线产物同一计数机制）
      if (response.text.trim().length === 0) throw new AlgoEmptyTextError('插件算法返回空文本');
      if (response.text.trim().length < summaryTooShortFloor(getConfig().summaryMinChars)) {
        throw new AlgoEmptyTextError('插件算法产物过短（summary-too-short——低于过短拒阈值）');
      }
      // 产物收益防线（行为纪律三条之②）全算法路执法：插件产物同查超线——
      // 防插件「照抄原文」式超长产物绕过预算（素材自治 ≠ 产物无界）
      if (response.text.length > maxChars * 2) {
        throw new AlgoOverrunError(`插件算法产物超预算两倍（${response.text.length} > ${maxChars * 2} 字符）`);
      }
      strikes.delete(algo.pluginId); // 复位：同 pluginId 任一路成功即清
      return { text: response.text, summarizer: `plugin:${algo.pluginId}` };
    } catch (err) {
      // 失败三形态判型：超预算 / 空文本或超线产物（rejected 族）/ 抛错（stage 词面 05 §1.1）
      const stage =
        err instanceof AlgoTimeoutError
          ? 'timeout'
          : err instanceof AlgoEmptyTextError || err instanceof AlgoOverrunError
            ? 'rejected'
            : 'throw';
      const count = (strikes.get(algo.pluginId) ?? 0) + 1;
      const circuit = count >= STRIKE_LIMIT;
      strikes.set(algo.pluginId, count);
      appendFallback(log, `plugin:${algo.pluginId}`, stage, err, circuit);
      // 回落不失败：当轮直达宿主通道继续完成（策略可崩、机制不塌——三律第 1 律）
      return { text: await runHost(log, plan, reason, windowTokens, undefined, progress), summarizer: 'host' };
    }
  }

  /**
   * 五步骨架（05 §2.1；手动路 05 §2.2 复用同一漏斗）：算法解析先行 → start
   * （携 summarizer 归因终局值）→ 摘要普通 append → compaction/surface 经正门
   * 携信封 → end。失败即 end-failed 闭段（防孤 start 悬挂）后原样上抛——上层
   * 按路收口（阈值路 warn、溢出路/手动路 'failed'）。start 后置于算法解析：
   * 归因位随执行终局定形（插件路成功记 plugin:<id>、回落后记 'host'；失败
   * 闭段归因恒 'host'——一切失败终局都是宿主通道失败，插件失败已由 fallback
   * 词承载）。manual 路（05 §2.2 第 1 条）：willRetry 恒 false（现式
   * reason==='threshold' 自然覆盖——一次性，重试归用户再发命令）、basis 恒
   * 缺席（不判阈即无判据快照——undefined 展开零键）、algo 恒宿主直选（调用
   * 方不传——两 seam「只作用阈值路」射程维持）。
   */
  /**
   * 一块落账（05 §2.1 步 1 / 3 / 4 / 5——同步连写，中间零让出点）：start → 摘要
   * 载体 → compaction/surface 经正门携信封〔多区间案每区间一条、同一 summarySeq〕→ end。
   * 归因位随执行终局定形（插件路成功记 plugin:<id>、回落后记 'host'）。manual 路
   * （05 §2.2 第 1 条）：willRetry 恒 false（现式 reason==='threshold' 自然覆盖——一次性，
   * 重试归用户再发命令）、basis 恒缺席（不判阈即无判据快照——undefined 展开零键）。
   *
   * 闭段义务（05 §2.1 五步骨架批注【批 B·③】）：start 之后的摘要落账 / 遮蔽指令 /
   * end 三步全段纳入失败收口——start 已落而 end 未落时任一步抛错即补 end{failed}
   * 后原样上抛（修前失败收口只包算法执行一段：遮蔽指令被正门拒写即留孤 start +
   * 孤摘要而无 end）。上层按路收口不变（阈值路 warn、溢出路 / 手动路 'failed'）。
   * 多区间形的半施加（第 k ≥ 2 条遮蔽指令被拒——落账静默期律下实际不可达）：已落区间
   * 遮蔽生效、未落区间原样可见，非孤儿摘要（载体已被引用）、不迁移不回收——未落区间
   * 属「上次遮蔽终点之后」、下一块照常入案（05 §4 未闭合压缩对 2026-12-06 批注）。
   * 理论形：end{completed} 自身追加抛错时补写 end{failed} 亦可能抛——原样外抛
   */
  function writeCompaction(log: SessionLog, produced: ProducedCompaction): void {
    const { reason, plan, basis, text, summarizer } = produced;
    // 步 1：压缩意图与判据快照（basis 十二件仅阈值路落账——②1 批扩形含公式组中间量与 cache 两桶）+ 归因位
    log.append('compaction/start', {
      reason,
      willRetry: reason === 'threshold',
      ...(basis ?? {}),
      summarizer,
    });
    try {
      // 步 3：摘要落账——两事件形：普通 append、不带 surfaceOp（孤儿摘要按普通
      // user/message 同视的处置条款依赖此形）；载体前缀防注入。
      // CCR 标记段（05 §2.1 压缩可逆性）：宿主追加非算法产物——当次标记行 +
      // 目录恒链（此前历次 surface 事件全量：旧载体被遮蔽后历史哈希仍可达）
      const hash = ccrHashOf(plan.occluded);
      const directory = [
        ...ccrDirectoryOf(log.events()),
        { hash, messages: plan.occludedMessages, chars: plan.occludedChars },
      ];
      const summaryEvent = log.append('user/message', {
        content: `${SUMMARY_PREFIX} ${withCcrSection(text, directory)}`,
        source: 'compaction',
      });
      // 步 4：遮蔽指令——正门独携信封；溯源 = 区间全部 seq + 摘要事件 seq；
      // ccrHash = 归档映射位（本事件即「哈希 → 区间原文」映射记录——events 表
      // 即归档 store，检索面 ccr_retrieve 的匹配键）。
      // 多区间单块压缩（05 §2.1 `compaction/surface` 词表行 2026-12-06 批注）：每区间
      // 一条、同一 summarySeq、块内同步连写——首条 = 主遮蔽指令（携 ccrHash 与规模两件
      // **合计**〔各区间并集〕；目录与检索只认主遮蔽指令），其余 = 从遮蔽指令（携
      // summarySeq 与规模两件合计、不携 ccrHash——不入目录、不作检索命中位）。区间互不
      // 相交、各自过正门（干跑位于 start 落账前逐区间做过——此处为唯一执法点）；指令
      // 事件恒在日志尾、区间终点 ≤ 触发时刻 T，防嵌套 / 不二次遮蔽逐条成立。
      for (let index = 0; index < plan.ranges.length; index++) {
        const range: SegmentRange = plan.ranges[index]!;
        const sourceEventSeqs: number[] = [];
        for (let seq = range.start; seq <= range.end; seq++) sourceEventSeqs.push(seq);
        sourceEventSeqs.push(summaryEvent.seq);
        log.appendWithSurfaceOp(
          'compaction/surface',
          {
            summarySeq: summaryEvent.seq,
            occludedMessages: plan.occludedMessages,
            occludedChars: plan.occludedChars,
            ...(index === 0 ? { ccrHash: hash } : {}),
          },
          { op: 'replace', start: range.start, end: range.end },
          sourceEventSeqs,
        );
      }
      // 步 5：完成收尾（载荷 = 规模审计对账面）
      log.append('compaction/end', {
        reason: 'completed',
        occludedMessages: plan.occludedMessages,
        occludedChars: plan.occludedChars,
      });
    } catch (err) {
      log.append('compaction/end', { reason: 'failed', error: String(err) });
      throw err;
    }
  }

  /**
   * 落账暂存（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注③）：摘要产出时该
   * 会话有在飞 run——落账待静默期。durable 零事件；超帽先进先出丢弃 + warn。
   * 同会话已有暂存件 = 先丢旧件（任一入口都先兑现，理论不至——纵深防御）。
   */
  function park(
    sessionId: string,
    produced: Omit<ProducedCompaction, 'reason'> & { readonly reason: 'threshold' | 'manual' },
  ): void {
    const state = stateOf(sessionId);
    if (state.parked !== null) {
      warn(`[COMPACTION_DEFERRED_DROPPED] ${sessionId}: 暂存位已占——旧件丢弃（下次触发重做）`);
    } else {
      parkedOrder.push(sessionId);
    }
    state.parked = { ...produced, parkedAt: now() };
    while (parkedOrder.length > PARKED_CAP) {
      const oldest = parkedOrder.shift()!;
      const oldestState = states.get(oldest);
      if (oldestState !== undefined) oldestState.parked = null;
      warn(`[COMPACTION_DEFERRED_DROPPED] ${oldest}: 落账暂存帽 ${PARKED_CAP} 已满——先进先出丢弃（下次触发重做）`);
    }
  }

  /**
   * 暂存兑现（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注④）：区间重过正门
   * 只读干跑——不过即丢弃（warn，零 durable 事件：该次压缩在日志面未发生，下次
   * 触发重做）；过即四件同步落账、冷却锚自兑现时刻起；手动路出排队兑现回执
   * （与排干形同源——05 §2.2 第 2 条 onManualQueuedSettled）。
   *
   * 两处兑现点的静默期保证：handleRunSettled 头部——该钩子 = run 终态结算拍（run 体已
   * 收场、排队后继尚未起跑；宿主装配的忙判定在该拍豁免），本位仍核忙判定（忙 = 保留
   * 暂存、下次再兑——非结算拍调用形的安全网）；
   * 溢出腿入口——驱动在自身结算序内调用（调用期驱动不落账），force 越过忙判定。
   */
  function flushParked(log: SessionLog, options: { readonly force?: boolean } = {}): 'compacted' | 'none' | 'dropped' {
    const state = states.get(log.sessionId);
    if (state === undefined || state.parked === null) return 'none';
    const parked: ParkedCompaction = state.parked;
    if (options.force !== true && isBusy !== undefined && isBusy(log)) return 'none'; // 不在静默期——保留
    state.parked = null;
    const order = parkedOrder.indexOf(log.sessionId);
    if (order >= 0) parkedOrder.splice(order, 1);
    const emitIfManual = (result: Omit<ManualQueuedSettledEvent, 'sessionId'>): void => {
      if (parked.reason === 'manual') emitManualSettled(log.sessionId, result);
    };
    // 多区间案：暂存件携多区间案、兑现即整块——逐区间重干跑，任一区间不过即丢弃整件
    // （05 §2.2 触发两段式段 2026-12-06 批注〔续〕；warn 区间文本逐区间）
    const gateReject = gateRejectOf(log, parked.plan);
    if (gateReject !== undefined) {
      warn(
        `[COMPACTION_DEFERRED_DROPPED] ${log.sessionId}: 暂存压缩${gateRejectLine(parked.plan, gateReject)} 兑现前已不合法（下次触发重做）`,
      );
      emitIfManual({ outcome: 'failed', error: DEFERRED_DROPPED_RECEIPT });
      return 'dropped';
    }
    try {
      writeCompaction(log, parked);
    } catch (err) {
      // writeCompaction 已补 end{failed} 闭段——此处只落可观测 warn（阈值路失败同律）
      warn(`[COMPACTION_FAILED] ${log.sessionId}: ${String(err)}`);
      emitIfManual({ outcome: 'failed' });
      return 'dropped';
    }
    state.lastCompactAt = now();
    noteSummarySuccess(log);
    emitIfManual({
      outcome: 'compacted',
      occludedMessages: parked.plan.occludedMessages,
      occludedChars: parked.plan.occludedChars,
    });
    return 'compacted';
  }

  /**
   * 起一次压缩的进度发射器（05 §2.1 触发两段式段行尾 2026-12-09 规范先行批注〔上下文压缩
   * 进度呈现〕①③——fiveStep 进摘要算法**之前**调：起点时刻 startedAt 与前值估算在此定格；
   * 区间定案与只读干跑已过、接管缝已派发）。进度 seam 缺席 = 不设发射器（通道亦不接
   * 增量回调——零观测零开销；lib / 测试直装形）。
   * 发射 seam 异常隔离（批注 ①：回调抛错不反噬压缩路径——warn 可观测，emit 族同律）。
   * 前后 token 估算 = 投影字符计数经 estimateTokensOf 现算（08 §5.2 表末行同日批注：
   * 前值取进摘要之前、后值取落账之后——后值只能落账后算，故 done 晚于 compaction/end
   * 的 append 时刻）。
   */
  function startProgress(
    log: SessionLog,
    plan: Pick<SegmentPlan, 'occludedMessages' | 'occludedChars'>,
  ): ProgressTracker | undefined {
    if (onProgress === undefined) return undefined;
    const startedAt = now();
    const tokensBefore = estimateTokensOf(log.projectedCharCounts());
    // 各帧同值的公共位（绝对时刻律：startedAt 每帧携、不传 tick；规模两件与 compaction/end 同笔同值）
    const common = { startedAt, occludedMessages: plan.occludedMessages, occludedChars: plan.occludedChars };
    const emit = (event: CompactionProgressEvent): void => {
      try {
        onProgress(log.sessionId, event);
      } catch (err) {
        warn(`[COMPACTION_PROGRESS_EMIT_FAILED] ${log.sessionId}: 进度事件发射回调异常（已隔离）：${String(err)}`);
      }
    };
    // 增量帧节流账：上枚已发增量帧的采样时刻 / 已产出字符数；lastSeen = 迄今见过的回调全文
    let lastAt: number | undefined;
    let lastGenerated = 0;
    let lastSeen = '';
    return {
      stage(stage) {
        emit({ type: 'compaction_progress', stage, ...common });
      },
      text(fullTextSoFar, targetChars) {
        // 无新增文本不发（全文未变）；全文回落（通道 transient 重试续发——全文自空重起）
        // 是另一次尝试的文本、非「无新增」——过本闸，但**仍受下方节流**（回落帧的比率增量为负：
        // 只在距上枚已发帧 ≥ 250ms 时发；显示侧单调律归消费端）
        if (fullTextSoFar === lastSeen) return;
        lastSeen = fullTextSoFar;
        // 只计文本块（回调携文本块拼接串——thinking 块不计）、钳于预算（与适配器终值
        // 按 maxChars 截断同尺——读数不越预算）
        const generatedChars = Math.min(fullTextSoFar.length, targetChars);
        const at = now();
        // 比率判据（整数域）：自上枚已发帧起的 Δ字符数 × 50 ≥ 预算上限 ⇔ 比率增量 ≥ 0.02；
        // 预算非正（设置面摘要两帽取 0 的退化配置——summaryBudgetFor 随之返回 0）时比率判据
        // 恒不成立、只按时间节流（0 / 0 的 NaN 比率会让「< 0.02」恒假而节流失效）
        const ratioDeltaHit =
          targetChars > 0 && (generatedChars - lastGenerated) * PROGRESS_INCREMENT_MIN_RATIO_SCALE >= targetChars;
        // 或判据（满足其一即发）：首枚增量帧无「上枚」即发；其后距上枚 ≥ 250ms 或
        // 自上枚起比率增量 ≥ 0.02
        if (lastAt !== undefined && at - lastAt < PROGRESS_INCREMENT_MIN_INTERVAL_MS && !ratioDeltaHit) {
          return;
        }
        lastAt = at;
        lastGenerated = generatedChars;
        emit({ type: 'compaction_progress', stage: 'summarizing', ...common, generatedChars, targetChars });
      },
      done() {
        // 后值落账后现算（调用方在四件同步落账之后调）
        emit({
          type: 'compaction_progress',
          stage: 'done',
          ...common,
          tokensBefore,
          tokensAfter: estimateTokensOf(log.projectedCharCounts()),
        });
      },
      deferred() {
        emit({ type: 'compaction_progress', stage: 'deferred', ...common });
      },
    };
  }

  /**
   * 五步骨架（05 §2.1；手动路 05 §2.2 复用同一漏斗）：算法解析先行（摘要产出）
   * → 四件同步落账。失败即 start + end{failed} 闭段（防孤 start 悬挂）后原样
   * 上抛——上层按路收口（阈值路 warn、溢出路/手动路 'failed'）。start 后置于算法
   * 解析：归因位随执行终局定形（插件路成功记 plugin:<id>、回落后记 'host'；失败
   * 闭段归因恒 'host'——一切失败终局都是宿主通道失败，插件失败已由 fallback
   * 词承载）。algo 恒宿主直选形由调用方不传（两 seam「只作用阈值路」射程维持）。
   * windowTokens = 本路生效窗口（降级序判据预算随窗——05 §2.1「摘要参数」行尾
   * 2026-12-06 批注〔批 E 对端〕）：必填、三路调用点显式穿线；不设缺省——缺省走手动路
   * 解析是死码，且留着有漏传时静默取错路窗口的误用面（码面冷读清偿乙 S6）。
   *
   * 落账静默期律（05 §2.1 触发两段式段 2026-12-05 批注②③）：阈值路 / 手动路摘要
   * 产出时该会话有在飞 run（宿主注入忙判定）→ 暂存、返 'deferred'（durable 零
   * 事件——在飞 run 的 timeline 活数组是入口重播种时的投影镜像，在飞期落账即
   * 该 run 下一请求对拍红）；溢出不暂存（驱动在自身结算序内调用——本就是静默点）。
   *
   * 进度事件（05 §2.1 同日批注 ①③——上下文压缩进度呈现）：本位是唯一发射位（三路
   * 共用）——进摘要算法之前起 planning 帧（与 summarizing 首帧同步连发、其间无让出点）
   * → 增量帧（通道回调经发射器节流）→ 终帧二选一：立即落账形 = writing 帧（四件落账
   * 之前）+ done（四件同步落账之后）；暂存形 = deferred（不携前后两值）。失败形不发
   * 终帧（由同步闭段的 start + end{failed} 镜像收尾）。不发形 = 一切在本函数之前收场
   * 的路（skip 门 / nothing / 干跑不过闭段 / veto）。与 start 后置的关系一字不动：
   * 进度事件不落 durable、不改写序、不参与恢复。
   */
  async function fiveStep(
    log: SessionLog,
    reason: 'threshold' | 'overflow' | 'manual',
    plan: SegmentPlan,
    windowTokens: number,
    basis?: ThresholdBasis,
    algo: Algo = { kind: 'host' },
    instructions?: string,
  ): Promise<'written' | 'deferred'> {
    // 进度发射器：进摘要算法之前起（起点时刻 / 前值估算定格）——阶段帧 planning 与
    // summarizing 首帧同步连发（其间无让出点），先于摘要通道调用
    const progress = startProgress(log, plan);
    progress?.stage('planning');
    progress?.stage('summarizing');
    // 步 2 前置（算法解析——U4）：willRetry 语义不变（阈值路失败后下轮触发自然
    // 重做，溢出路/手动路一次性）。windowTokens = 生效窗口（降级序判据预算随窗——
    // 调用方穿线，必填）
    let produced: { readonly text: string; readonly summarizer: string };
    try {
      produced = await runAlgo(log, plan, algo, reason, windowTokens, instructions, progress);
    } catch (err) {
      // 失败即时闭段（防孤 start 悬挂——§4 恢复协议按未完成压缩重做）；失败形不发
      // 进度终帧（由本闭段镜像收尾）
      log.append('compaction/start', {
        reason,
        willRetry: reason === 'threshold',
        ...(basis ?? {}),
        summarizer: 'host',
      });
      log.append('compaction/end', {
        reason: 'failed',
        error: compactionErrorMessage(err),
      });
      throw err;
    }
    if (reason !== 'overflow' && isBusy !== undefined && isBusy(log)) {
      park(log.sessionId, { reason, plan, basis, text: produced.text, summarizer: produced.summarizer });
      progress?.deferred(); // 暂存形终帧——durable 零事件，态在场时界面由本帧收态
      return 'deferred';
    }
    progress?.stage('writing'); // 与四件落账同 tick、先于 start（阶段真实性登记在协议面）
    writeCompaction(log, { reason, plan, basis, text: produced.text, summarizer: produced.summarizer });
    progress?.done(); // 四件同步落账之后（后值估算只能落账后算）；落账抛错即不到此——零终帧
    return 'written';
  }

  /**
   * 接管缝裁决（U4——宿主检查序，05 §2.1 位间裁决）：veto 先检（在场即否决
   * 收场，余位不问）→ takeover 次之（在场即接管；接管输入 = 管线终值 plan，
   * 先行监听者的有效调整自然随值链传入；熔断者忽略 = 资格除名后重选）→
   * 调整位（引用变即校验 + 素材重算；非法调整 = 忽略 + fallback 记账 +
   * 宿主原案续跑）。返回当轮算法与生效区间；veto 收场返回 null。
   */
  async function dispatchBeforeCompact(
    log: SessionLog,
    plan: SegmentPlan,
    basis: ThresholdBasis,
    messages: readonly ProjectedMessage[],
  ): Promise<{ algo: Algo; plan: SegmentPlan } | null> {
    const { value, lastAdjustedBy } = await onBeforeCompact!({
      sessionId: log.sessionId,
      reason: 'threshold',
      plan,
      basis,
    });
    // veto 先检：一票否决收场（判阈触发过是审计面事实——落 start+end 对可查、
    // 无声取消不可观测；意见位无三振）
    if (value.veto !== undefined) {
      log.append('compaction/start', { reason: 'threshold', willRetry: true, ...basis });
      log.append('compaction/end', { reason: 'vetoed' });
      return null;
    }
    let algo: Algo = { kind: 'host' };
    // takeover 次之：熔断者忽略（资格除名——当轮按生效序落 provider/host，
    // 非失败回落不走「直达宿主」条款；钩子本身不停派——veto/调整仍有效）
    if (value.takeover !== undefined) {
      const pid = value.takeover.pluginId ?? 'unknown';
      if (isTripped(pid)) warn(`[COMPACTION_CIRCUIT_IGNORE] takeover 位被熔断忽略: ${pid}`);
      else algo = { kind: 'plugin', pluginId: pid, fn: value.takeover.summarize };
    }
    // 调整位：值链改写必新建对象（引用比较）；生效区间素材三件宿主重算（区间
    // 主权 = 唯一采用面，不信载荷）；越宿主原案界 / 并集无投影消息 = 非法调整。
    // 多区间案（05 §2.1 接管缝第 3 条 2026-12-06 批注——调整 = 收窄外缘）：宿主只读改写值
    // 的 start / end（外缘），宿主原案各区间按调整外缘裁剪、孔不变；监听器自填的 ranges /
    // 素材位不采。素材 / 规模 / 空判**逐裁剪区间取**（各区间自投影重算后按 seq 序拼接——
    // 不按外缘整段取：外缘之内可夹可见投影消息，让位段 / 孤儿载体不入素材与计数）。
    // 次序 = 裁剪 → 配对规范化 → 终点侧块首守卫 → 零投影剔除；剔除后并集无投影消息 = 非法调整
    // （既有律）；调整案干跑 = 逐区间
    if (value.plan !== plan) {
      const inRange = validateAdjustedRange(value.plan, plan);
      const clippedRanges = inRange
        ? dropProjectionEmptyRanges(
            normalizeClippedRanges(
              clipRangesToOuterBounds(plan.ranges, { start: value.plan.start, end: value.plan.end }),
              log.events(),
              messages,
              plan.end,
            ),
            messages,
          )
        : [];
      const clippedPlan = clippedRanges.length > 0 ? planFromRanges(clippedRanges, messages) : undefined;
      const nonEmpty = clippedPlan !== undefined && clippedPlan.occludedMessages >= 1;
      // 派发后的那次干跑落本调整支（05 §2.1 五步骨架主控补充注 ②——终值 plan 不等于
      // 宿主原案时再一次）：「调整值过宿主同一规划校验器」自此含正门只读干跑（逐区间）
      const gateReject = nonEmpty ? gateRejectOf(log, clippedPlan!) : undefined;
      if (nonEmpty && gateReject === undefined) {
        plan = clippedPlan!;
      } else {
        const why = !inRange
          ? '越宿主原案界'
          : !nonEmpty
            ? '区间内无投影消息'
            : `未过会话正门干跑——${gateRejectLine(clippedPlan!, gateReject!)}`;
        appendFallback(
          log,
          lastAdjustedBy !== undefined ? `plugin:${lastAdjustedBy}` : 'host',
          'rejected',
          `非法调整区间 [${value.plan.start}, ${value.plan.end}]（${why}）`,
        );
        // 宿主原案续跑（忽略该调整）
      }
    }
    return { algo, plan };
  }

  /**
   * 手动压缩执行内核（05 §2.2——立即形与排干兑现形共用）：planSegment 单源
   * 区间规划（配置槽数值参数三路同生效）→ 无合法段诚实 'nothing'（薄会话
   * ——head+tail 全兜压无可压，非错误；手动路零 skip 词，用户当面知情回执即
   * 回音）→ fiveStep 恒宿主算法（reason='manual'：不判阈无 basis、willRetry
   * 恒 false、summarizer 恒 'host'）。成功推进冷却锚（防紧随阈值触发对刚压
   * 区间重复开工）；'nothing'/'failed' 不动锚（skip 非 completed 同判）。
   * 返回兑现结果（数字两件与 end 载荷同笔——回执数字源）。
   */
  async function runManualCompact(
    log: SessionLog,
    instructions?: string,
  ): Promise<Omit<ManualQueuedSettledEvent, 'sessionId'> | { outcome: 'deferred' }> {
    // 通道缺席防御（入口已拦；装配期常量缺席下排队位不可能在场——兜底形）
    if (channel === undefined) return { outcome: 'failed' };
    // 暂存件先兑现（落账静默期律——任一入口先兑现；本位在静默期才兑）
    flushParked(log);
    // 手动路 = 会话现模型的窗口（装配缝；缺席回落配置槽）；手动路的宿主原案另受并集预算约束
    // （一块并集估算 ≤ UNION_BUDGET_RATIO × 生效窗口——留待部分可再次 compact 续入）
    const windowTokens = windowOf(log, 'manual');
    const plan = planSegment({
      events: log.events(),
      messages: log.projection(),
      tailKeep: getConfig().tailKeep, // 数值参数三路同生效（05 §2.2 第 4 条）
      unionBudgetTokens: unionBudgetOf(windowTokens),
    });
    if (plan === null) return { outcome: 'nothing' };
    // 规划案即定案处的正门干跑（05 §2.1 五步骨架主控补充注 ②——溢出 / 手动路各
    // 一次）：不过即 start + end(failed) 闭段、不调摘要通道（工具密集会话尾的
    // 规划缺陷由此在烧摘要模型调用之前收口），'failed' 回执由五步骨架之外的
    // 本位给出——上层回执文案同源（end 的 error 位）
    const gateReject = gateRejectOf(log, plan);
    if (gateReject !== undefined) {
      appendGateRejectedClosure(log, 'manual', plan, undefined, gateReject);
      return { outcome: 'failed' };
    }
    try {
      // 手动路：恒宿主缺省算法、不派发接管缝/不走 provider 槽（显式动作的算法
      // 归因应确定——两 seam「只作用阈值路」射程维持）
      const written = await fiveStep(log, 'manual', plan, windowTokens, undefined, { kind: 'host' }, instructions);
      if (written === 'deferred') return { outcome: 'deferred' }; // 暂存——兑现时出回执
    } catch {
      return { outcome: 'failed' }; // fiveStep 已落 end-failed 闭段——诚实报败
    }
    // 成功推进冷却锚并复位摘要失败计数（手动路失败不计入、成功一次即复位）
    stateOf(log.sessionId).lastCompactAt = now();
    noteSummarySuccess(log);
    return { outcome: 'compacted', occludedMessages: plan.occludedMessages, occludedChars: plan.occludedChars };
  }

  /**
   * 排队兑现告知（05 §2.2 第 2 条——排干执行完成回执的事件载荷）：本域只造
   * 载荷，通道 notify 消费由 host 装配接线。回调异常隔离（emit 族同律——单
   * 消费者故障不反噬排干路径，warn 可观测）。
   */
  function emitManualSettled(sessionId: string, result: Omit<ManualQueuedSettledEvent, 'sessionId'>): void {
    if (onManualQueuedSettled === undefined) return;
    try {
      onManualQueuedSettled({ sessionId, ...result });
    } catch (err) {
      warn(`[COMPACTION_MANUAL_SETTLED_FAILED] ${sessionId}: ${String(err)}`);
    }
  }

  /**
   * 手动排队位排干（05 §2.2 第 2 条——排干点 = onRunSettled 既有钩子，即
   * handleRunSettled 头部）：消费 manualQueued 位（同步段清账——双 settle 不
   * 双消费）→ 入全局串行链执行（在飞互斥同账）→ 兑现告知载荷。置 pending
   * 在 enqueue 前同步段（排队期间入口防重入检查同账）。
   */
  async function drainManualQueued(log: SessionLog): Promise<void> {
    const state = stateOf(log.sessionId);
    const queued = state.manualQueued;
    if (queued === null) return; // 防御：并发排干已消费（消费位在同步段）
    state.manualQueued = null; // 消费即清（单席位）
    state.pending = true;
    await enqueue(async () => {
      try {
        // 指引不因排队丢失：暂存 instructions 排干时透传（05 §2.2 第 7 条）。
        // 暂存形（落账静默期律——排干时排队后继已在飞）：本次零回执，兑现时出回执
        const result = await runManualCompact(log, queued.instructions);
        if (result.outcome !== 'deferred') emitManualSettled(log.sessionId, result);
      } finally {
        state.pending = false;
      }
    });
  }

  /**
   * 阈值判定原体（handleRunSettled 拆出的共用段——排干缺席时同步路径零扰动）：
   * obs-b 判序（阈值评估先行、fire 才查门）与五门 skip 词全在此。
   */
  /**
   * 生效窗口解析（05 §2.1 装配四件行尾 2026-12-06 批注〔批 E 对端〕）：阈值路 = 判阈同一窗口
   * （结算供笔携窗〔顶层 contextWindow / usage 随笔位〕优先 → 装配缝 → 配置槽
   * fallbackWindowTokens）；溢出路 / 手动路 = 装配缝（触发请求的窗口 / 会话现模型的窗口）
   * → 配置槽。坏形（非有限 / 非正）逐级回落——供笔坏形视同缺席。
   *
   * 装配缝回落的 warn 口径：未注入 = 零行为变（不 warn——lib / 测试直装形）；抛错 / 坏值
   * 〔非有限 / 非正〕= 回落配置槽 + 一条 `[COMPACTION_WINDOW_UNRESOLVED]`（每次解析失败各
   * 一条、不做 warn-once——不引入 once 态）；返 undefined = 本路无窗可取的显式缺席——回落、
   * 不 warn（与未注入同读）。
   *
   * 末级防御（规范未载——码面冷读清偿乙 S7）：配置槽 fallbackWindowTokens 自身坏形（非有限 /
   * 非正）时回落静态常量 DEFAULT_COMPACTION_CONFIG.fallbackWindowTokens。规范只载到「回落
   * 配置槽」一级；本行为配置槽写坏时的 fail-open 兜底，不让坏配置把判阈窗口解析成 NaN。
   */
  function windowOf(log: SessionLog, path: 'threshold' | 'overflow' | 'manual', supplied?: number): number {
    const valid = (value: number | undefined): value is number =>
      typeof value === 'number' && Number.isFinite(value) && value > 0;
    if (valid(supplied)) return supplied;
    if (contextWindowOf !== undefined) {
      const fromSeam = safeWindowOf(log, path);
      if (valid(fromSeam)) return fromSeam;
      if (fromSeam !== undefined) {
        warn(
          `[COMPACTION_WINDOW_UNRESOLVED] ${log.sessionId}: 生效窗口取值器返坏值（${String(fromSeam)}，${path} 路）——回落配置槽`,
        );
      }
    }
    const fallback = getConfig().fallbackWindowTokens;
    // 规范未载的末级防御：配置槽窗坏形 → 静态常量（见函数头注）
    return valid(fallback) ? fallback : DEFAULT_COMPACTION_CONFIG.fallbackWindowTokens;
  }

  /** 装配缝取值（调用方异常隔离——缝抛错 = 一条 warn〔COMPACTION_WINDOW_UNRESOLVED〕+ 视同缺席、回落配置槽） */
  function safeWindowOf(log: SessionLog, path: 'threshold' | 'overflow' | 'manual'): number | undefined {
    try {
      return contextWindowOf!(log, path);
    } catch (err) {
      warn(`[COMPACTION_WINDOW_UNRESOLVED] ${log.sessionId}: 生效窗口取值器抛错——回落配置槽：${String(err)}`);
      return undefined;
    }
  }

  /** 并集预算 U（只属阈值路 / 手动路——溢出路不设）：UNION_BUDGET_RATIO × 生效窗口（估算 token） */
  function unionBudgetOf(windowTokens: number): number {
    return Math.floor(windowTokens * UNION_BUDGET_RATIO);
  }

  /** 降级序判据预算（三路）：min(配置 materialBudgetTokens, UNION_BUDGET_RATIO × 生效窗口) */
  function materialBudgetOf(windowTokens: number): number {
    return Math.min(getConfig().materialBudgetTokens, Math.floor(windowTokens * UNION_BUDGET_RATIO));
  }

  /** 判阈供笔携窗位（05 §2.1「真值供笔定形注」2026-12-05 主控裁定注——估算路亦取目录窗口）：顶层 contextWindow 优先、usage.contextWindow 随笔位次之 */
  function denominatorOf(input: { usage?: RunUsageFact; contextWindow?: number }): number | undefined {
    return input.contextWindow ?? input.usage?.contextWindow;
  }

  /**
   * 窗口护栏 warn 账（05 §2.1 ②1 批）：每会话每窗口值至多一条——key = sessionId:window；
   * 设进程级上限帽（FIFO 逐出最旧条目，防长跑 daemon 进程多会话下无界累积）。
   */
  const WINDOW_GUARD_WARN_CAP = 1_024;
  const windowGuardWarned = new Set<string>();

  function noteWindowGuardWarned(sessionId: string, windowTokens: number): void {
    const key = `${sessionId}:${windowTokens}`;
    if (windowGuardWarned.has(key)) return;
    if (windowGuardWarned.size >= WINDOW_GUARD_WARN_CAP) {
      const oldest = windowGuardWarned.values().next().value;
      if (oldest !== undefined) windowGuardWarned.delete(oldest);
    }
    windowGuardWarned.add(key);
    warn(
      `[COMPACTION_WINDOW_GUARD] ${sessionId}: 生效窗口 ${windowTokens} 过小或四类预留合计已占满（capacityLimit ≤ 0）——无法安全压缩，阈值路跳过；请核对模型窗口与输出上限声明`,
    );
  }

  /** 锚后投影消息的字符合计（usage 路 trailingTokens 素材——采用笔 seq 之后的全部投影消息） */
  function trailingCharCounts(messages: readonly ProjectedMessage[], anchorSeq: number): ProjectedCharCounts {
    let han = 0;
    let other = 0;
    for (const message of messages) {
      if (message.seq <= anchorSeq) continue;
      const counts = splitCharCounts(JSON.stringify(message));
      han += counts.han;
      other += counts.other;
    }
    return { han, other };
  }

  /**
   * 生效 maxTokens 取值（②1 批——触发公式组「输出预留」件供数）：供笔显式位优先，缺席回落
   * 装配缝取值器（抛错 / 坏值视同缺席 → 占位 8_192，由 computeTriggerPoint 回落）。
   */
  function effectiveMaxTokensValue(
    log: SessionLog,
    supplied?: number,
    path: 'threshold' | 'overflow' | 'manual' = 'threshold',
  ): number | undefined {
    if (supplied !== undefined && Number.isFinite(supplied) && supplied > 0) return supplied;
    if (effectiveMaxTokensOf === undefined) return undefined;
    try {
      const value = effectiveMaxTokensOf(log, path);
      return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
    } catch (err) {
      warn(
        `[COMPACTION_MAX_TOKENS_UNRESOLVED] ${log.sessionId}: 生效输出上限取值器抛错——输出预留回落占位值：${String(err)}`,
      );
      return undefined;
    }
  }

  function runThresholdEvaluation(input: {
    log: SessionLog;
    usage?: RunUsageFact;
    contextWindow?: number;
    maxTokens?: number;
    extraToolTokens?: number;
  }): void {
    // 用户新输入重置（05 §2.1 ②1 批——先于停机 / 冷却门检查：本拍前若有真用户 user/message
    // 落账即恢复自动摘要尝试、清计数与冷却；非真用户机器注入源与压缩载体不计）
    maybeResetOnRealUserInput(input.log);
    if (states.get(input.log.sessionId)?.autoCompactionStopped === true) return;
    // —— obs-b 判序定形（05 §2.1）：阈值评估先行（纯函数零副作用）——
    //    below 不落任何账；fire 而被门挡才落 compaction/skip（五门词 05 §1.1）。
    // 判阈双源（②1 批 estTokens 换形）：usage 路 = 锚 + 锚后边际；estimate 路 = 全投影估算 × 安全系数。
    const cfg = getConfig();
    // 生效窗口（装配缝）：阈值路 = 判阈同一窗口（供笔携窗优先、缺席回落装配缝 / 配置槽）——
    // 并集预算 U 与降级序判据预算同取此窗
    const windowTokens = windowOf(input.log, 'threshold', denominatorOf(input));
    const usageTokens = usageTokensOf(input.usage);
    const anchorSeq = input.usage?.anchorSeq;
    const projection = input.log.projection();
    const addedTools = usageTokens !== null ? addedToolSchemaTokensOf(input.log.events(), anchorSeq) : 0;
    const trailingExtraTools = (input.extraToolTokens ?? 0) + addedTools;
    // 锚后边际：采用笔之后全部投影消息（含图片整块 1_000/图 + 锚后新增工具定义）× 安全系数；
    // 无 anchorSeq 时若显式供入 extraToolTokens 亦经 estimateScaled 折算为边际
    const trailingTokens =
      usageTokens !== null && (anchorSeq !== undefined || trailingExtraTools > 0)
        ? estimateScaled(
            anchorSeq !== undefined ? trailingCharCounts(projection, anchorSeq) : { han: 0, other: 0 },
            anchorSeq !== undefined ? imageCountOf(projection.filter((message) => message.seq > anchorSeq)) : 0,
            trailingExtraTools,
            cfg,
          )
        : undefined;
    const effectiveMaxTokens = effectiveMaxTokensValue(input.log, input.maxTokens, 'threshold');
    const verdict = evaluateThreshold({
      usageTokens,
      contextWindow: windowTokens,
      projectedChars: input.log.projectedCharCounts(),
      ...(trailingTokens !== undefined ? { trailingTokens } : {}),
      imageCount: usageTokens !== null ? 0 : imageCountOf(projection),
      extraToolTokens: usageTokens !== null ? 0 : input.extraToolTokens,
      ...(effectiveMaxTokens !== undefined ? { effectiveMaxTokens } : {}),
      config: cfg,
    });
    if (verdict === null) return;
    // 窗口护栏（05 §2.1 ②1 批——先于 fire 判定：capacityLimit ≤ 0 或 W < 12_000 时窗口小到
    // 无法安全压缩，阈值路显式跳过并出一次 warn〔每会话每窗口值至多一条〕，不落 start / skip 词；
    // 溢出兜底路不受影响）
    if (windowGuardBlocked(verdict, verdict.effectiveWindow)) {
      if ((states.get(input.log.sessionId)?.summaryFailures ?? 0) >= SUMMARY_FAILURE_DEGRADE_AT) {
        stopAutoCompactionWithWarn(input.log.sessionId, `窗口护栏阻断（W=${verdict.effectiveWindow}）`);
      } else {
        noteWindowGuardWarned(input.log.sessionId, verdict.effectiveWindow);
      }
      return;
    }
    if (!verdict.fire) return;
    // basis 十二件（②1 批扩形）：fire 判据快照——触发时刻判据素材（与 start / skip 同律；
    // 剥离 fire 布尔位——只落 ThresholdBasis 十二件；cache 两桶从主 loop 真值笔同笔透传，
    // estimate 兜底路恒缺省不落）
    const { fire: _fire, ...basisFields } = verdict;
    const basis: ThresholdBasis = {
      ...basisFields,
      ...(input.usage?.cacheRead !== undefined ? { cacheRead: input.usage.cacheRead } : {}),
      ...(input.usage?.cacheWrite !== undefined ? { cacheWrite: input.usage.cacheWrite } : {}),
    };
    // 门① no-channel（装配级永久门最先呈报最诊断）：通道缺席——首触落
    // 一条 skip 后静默（与 warn-once 同锚——缺配是装配错误不是运行抖动）
    if (channel === undefined) {
      if (!warnedNoChannel) {
        warnedNoChannel = true;
        warn('[COMPACTION_NO_CHANNEL] 摘要通道缺席——阈值压缩停用（溢出面将报 failed）');
        appendSkip(input.log, 'no-channel', basis);
      }
      return;
    }
    const state = stateOf(input.log.sessionId);
    // 门② pending：防重入挡（进行中/已排队期重复 fire 可观测）
    if (state.pending) {
      appendSkip(input.log, 'pending', basis);
      return;
    }
    // 门③ cooldown：冷却窗挡（判据与 policy.inCooldown 同式就地展开——单一 now() 采样点
    // 保证判据与余值同账，2026-09-13 复盘发现 ⑰）
    const nowMs = now();
    const debounceCooldownLeft =
      state.lastCompactAt !== null ? Math.max(0, cfg.cooldownMs - (nowMs - state.lastCompactAt)) : 0;
    // 摘要失败冷却（②1 批——阈值路与溢出路共享同一计数与冷却；防「摘要失败 → 下轮又压 →
    // 再失败」死循环）：冷却拍数余量 > 0 即窗内，复用既有 cooldown 门（五门闭集不扩）；
    // remainMs 取防抖冷却与摘要失败冷却两源余量的较大者；每窗至多一条 warn（不刷屏）。
    if (state.summaryCooldownRunsLeft > 0) {
      const summaryCooldownRemainMs = Math.max(1, state.summaryCooldownRunsLeft * cfg.cooldownMs);
      state.summaryCooldownRunsLeft -= 1;
      if (!state.summaryCooldownWarned) {
        state.summaryCooldownWarned = true;
        warn(
          `[COMPACTION_SUMMARY_COOLDOWN] ${input.log.sessionId}: 摘要连续失败 ${state.summaryFailures} 次——冷却窗内跳过摘要步（本次跳过后余 ${state.summaryCooldownRunsLeft} 个结算拍）`,
        );
      }
      appendSkip(input.log, 'cooldown', basis, Math.max(debounceCooldownLeft, summaryCooldownRemainMs));
      return;
    }
    state.summaryCooldownWarned = false;
    if (debounceCooldownLeft > 0) {
      appendSkip(input.log, 'cooldown', basis, debounceCooldownLeft);
      return;
    }
    state.pending = true;
    // 采下本次阈值任务开工时的真用户消息水位与已落遮蔽水位（排队期他路压缩落 surface 后，压前 usage 过期）
    const startUserSeq = lastRealUserMessageSeq(input.log);
    const surfaceSeqAtEntry = lastCompactionSurfaceSeq(input.log);
    // fire-and-forget：排队体内部全收口（不外抛）；冷却锚只在成功时推进
    void enqueue(async () => {
      try {
        // 排队期间若有真用户新输入落账，复位失败/冷却/停机态
        maybeResetOnRealUserInput(input.log);
        if (state.autoCompactionStopped) return;
        // 锁内复评（幻影触发闸）：全局串行链排队期间判据面可能已变（投影被他路压缩
        // 改写 / 配置槽翻值）；现取 lockConfig 与 lockEffectiveMaxTokens。
        // 窗口取值严守批 E 既定契约（单次触发只咨询 contextWindowOf 一次，避免重复 warn）：
        // 仅当供笔与装配缝皆缺席（回落配置槽形）时在锁内重读 lockConfig.fallbackWindowTokens。
        // 若排队期间已有新 compaction/surface 落账（或晚于采用笔 anchorSeq），压前 usage 读数
        // 已失效（05 §2.1 回溯界律）——退回按锁内新投影走 estimate 路复评，避免重复压缩。
        const lockConfig = getConfig();
        const lockWindowTokens =
          denominatorOf(input) === undefined && contextWindowOf === undefined
            ? typeof lockConfig.fallbackWindowTokens === 'number' &&
              Number.isFinite(lockConfig.fallbackWindowTokens) &&
              lockConfig.fallbackWindowTokens > 0
              ? lockConfig.fallbackWindowTokens
              : DEFAULT_COMPACTION_CONFIG.fallbackWindowTokens
            : windowTokens;
        const lockEffectiveMaxTokens = effectiveMaxTokensValue(input.log, input.maxTokens, 'threshold');
        const lockProjection = input.log.projection();
        const surfaceSeqNow = lastCompactionSurfaceSeq(input.log);
        const usageStale =
          surfaceSeqNow !== surfaceSeqAtEntry || (anchorSeq !== undefined && surfaceSeqNow > anchorSeq);
        const lockUsageTokens = usageStale ? null : usageTokens;
        const lockAddedTools = lockUsageTokens !== null ? addedToolSchemaTokensOf(input.log.events(), anchorSeq) : 0;
        const lockExtraTools = (input.extraToolTokens ?? 0) + lockAddedTools;
        const lockTrailing =
          lockUsageTokens !== null && (anchorSeq !== undefined || lockExtraTools > 0)
            ? estimateScaled(
                anchorSeq !== undefined ? trailingCharCounts(lockProjection, anchorSeq) : { han: 0, other: 0 },
                anchorSeq !== undefined ? imageCountOf(lockProjection.filter((message) => message.seq > anchorSeq)) : 0,
                lockExtraTools,
                lockConfig,
              )
            : undefined;
        const freshVerdict = evaluateThreshold({
          usageTokens: lockUsageTokens,
          contextWindow: lockWindowTokens,
          projectedChars: input.log.projectedCharCounts(),
          ...(lockTrailing !== undefined ? { trailingTokens: lockTrailing } : {}),
          imageCount: lockUsageTokens !== null ? 0 : imageCountOf(lockProjection),
          extraToolTokens: lockUsageTokens !== null ? 0 : input.extraToolTokens,
          ...(lockEffectiveMaxTokens !== undefined ? { effectiveMaxTokens: lockEffectiveMaxTokens } : {}),
          config: lockConfig,
        });
        if (freshVerdict === null) {
          appendSkip(input.log, 'retracted', basis);
          return;
        }
        if (windowGuardBlocked(freshVerdict, freshVerdict.effectiveWindow)) {
          if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) {
            stopAutoCompactionWithWarn(input.log.sessionId, `窗口护栏阻断（W=${freshVerdict.effectiveWindow}）`);
          } else {
            noteWindowGuardWarned(input.log.sessionId, freshVerdict.effectiveWindow);
          }
          return;
        }
        if (!freshVerdict.fire) {
          // 门④ retracted：入队时 fire、锁内已不 fire——幻影触发可查（basis
          // 用原 verdict 快照——触发时刻判据，非复评时刻）
          appendSkip(input.log, 'retracted', basis);
          return; // 不动冷却锚（skip 非 completed）
        }
        // 锁内新投影（全局串行链 = 互斥锁——排队期间他路压缩可能已改写投影，
        // 规划与落账同账零迟滞窗）
        const messages = lockProjection;
        // 阈值路的宿主原案先经并集预算裁案、再派发接管缝（监听者见到的是预算案——
        // 留待段不在案内、够不到；05 §2.1 接管缝第 3 条 2026-12-06 批注〔续二〕）
        const plan = planSegment({
          events: input.log.events(),
          messages,
          tailKeep: lockConfig.tailKeep,
          unionBudgetTokens: unionBudgetOf(lockWindowTokens),
        });
        if (plan === null) {
          if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) {
            stopAutoCompactionWithWarn(input.log.sessionId, 'no-segment');
          }
          // 门⑤ no-segment：fire 但区间规划无合法段（head+tail 全兜的薄会话形）
          appendSkip(input.log, 'no-segment', basis);
          return; // 不动冷却锚——诚实无操作可观测
        }
        // 已达降级线重入形（如前次降级暂存被丢弃或溢出路推到 8 次后由阈值路接手）：直接走降级五步
        if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) {
          const degraded = degradeOldestTurn(input.log, plan, basis, 'threshold');
          if (degraded === 'written') state.lastCompactAt = now();
          else if (degraded === 'unexecutable' || degraded === 'failed') {
            stopAutoCompactionWithWarn(
              input.log.sessionId,
              degraded === 'failed' ? '降级落账失败' : '无合法最旧 turn 或正门干跑不过',
            );
          }
          return;
        }
        // —— 宿主原案干跑（派发之前——05 §2.1 五步骨架主控裁定注读法甲）：不过即
        // start + end(failed) 闭段、不派发（当轮无合法区间可让渡——veto / 调整 /
        // 接管三途皆无对象）、不调摘要通道；冷却锚不动（失败非完成）
        const hostGateReject = gateRejectOf(input.log, plan);
        if (hostGateReject !== undefined) {
          appendGateRejectedClosure(input.log, 'threshold', plan, basis, hostGateReject);
          warn(`[COMPACTION_FAILED] ${input.log.sessionId}: 规划${gateRejectLine(plan, hostGateReject)}`);
          return;
        }
        // —— 接管缝（U4）：阈值路排队体内、区间规划后、start 落账前派发 ——
        let algo: Algo = { kind: 'host' };
        let effectivePlan = plan;
        if (onBeforeCompact !== undefined) {
          const dispatched = await dispatchBeforeCompact(input.log, plan, basis, messages);
          if (dispatched === null) return; // veto 收场（冷却锚不推进——否决非完成）
          ({ algo, plan: effectivePlan } = dispatched);
        }
        // provider 槽（常设注册——takeover 缺席/被熔断忽略时顶上；熔断视为空；
        // 只作用阈值路——溢出 路 compactForOverflow 不经此段）
        if (algo.kind === 'host' && getProvider !== undefined) {
          const provider = getProvider();
          if (provider !== undefined) {
            if (isTripped(provider.pluginId)) {
              warn(`[COMPACTION_CIRCUIT_IGNORE] provider 槽被熔断视为空: ${provider.pluginId}`);
            } else {
              algo = { kind: 'plugin', pluginId: provider.pluginId, fn: provider.fn };
            }
          }
        }
        // 落账静默期律：暂存形（摘要期间起跑 run）冷却锚不动——兑现时才推进
        try {
          if (
            (await fiveStep(input.log, 'threshold', effectivePlan, lockWindowTokens, basis, algo, undefined)) ===
            'written'
          ) {
            state.lastCompactAt = now();
            noteSummarySuccess(input.log);
          }
        } catch (err) {
          // fiveStep 已落 end-failed 闭段——此处计入摘要失败冷却（阈值路喂入——与溢出路共享同一计数；
          // 手动路不计入）；达 8 次连续失败即接着执行一次新的降级五步（取宿主原案 plan，不受插件裁窄影响）
          noteSummaryFailure(input.log, 'threshold', startUserSeq);
          warn(`[COMPACTION_FAILED] ${input.log.sessionId}: ${compactionErrorMessage(err)}`);
          if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) {
            const degraded = degradeOldestTurn(input.log, plan, basis, 'threshold');
            if (degraded === 'written') state.lastCompactAt = now();
            else if (degraded === 'unexecutable' || degraded === 'failed') {
              stopAutoCompactionWithWarn(
                input.log.sessionId,
                degraded === 'failed' ? '降级落账失败' : '无合法最旧 turn 或正门干跑不过',
              );
            }
          }
        }
      } catch (err) {
        // 五步之外的意外（如规划 / 干跑 / 接管缝抛错）——可观测不静默
        warn(`[COMPACTION_FAILED] ${input.log.sessionId}: ${compactionErrorMessage(err)}`);
      } finally {
        state.pending = false;
      }
    });
  }

  return {
    handleRunSettled(input: {
      log: SessionLog;
      usage?: RunUsageFact;
      contextWindow?: number;
      maxTokens?: number;
      extraToolTokens?: number;
    }): void {
      // 排干路径（05 §2.2 第 2 条）：settle 时先排干手动排队位（用户显式动作
      // 优先）再进阈值判定——手动压缩成功推进冷却锚 → 紧随阈值判定自然被冷却
      // 门挡下（冷却是「值不值得」裁量而手动已裁，锚推进防重复开工非否决用户
      // 意志）。排干缺席时走同步判定路径零扰动（below/skip 词同步落账时序不变）。
      // 暂存兑现（05 §2.1 触发两段式段 2026-12-05 落账静默期律批注③）：本钩子 = run 终态
      // 结算拍（run 体已收场、排队后继尚未起跑——宿主装配的忙判定在此拍豁免）——先兑现
      // 暂存件，后排干手动位、再判阈；兑现成功推进冷却锚 → 紧随的判阈自然被冷却门挡下
      flushParked(input.log);
      const state = states.get(input.log.sessionId);
      if (state !== undefined && state.manualQueued !== null) {
        void (async () => {
          await drainManualQueued(input.log);
          runThresholdEvaluation(input);
        })();
        return;
      }
      runThresholdEvaluation(input);
    },

    async compactForOverflow(log: SessionLog): Promise<OverflowOutcome> {
      // 门三道之三（归驱动执法面）：通道不可用直接终态——无摘要则无压缩
      if (channel === undefined) return 'failed';
      // 用户新输入重置（先于队列——保证入口与锁内同律）
      maybeResetOnRealUserInput(log);
      // 入队锚：等待期间他路压缩若已落账（end reason=completed），缩量已达成
      // （归因不问路——恢复目标是「缩了可续入」，谁压的不重要；FIFO 链保证本任务
      // 在他路之后执行；failed/vetoed 闭段不算缩量达成——锚不动，见 lastEndSeq）
      const endSeqAtEntry = lastEndSeq(log);
      return enqueue(async () => {
        if (lastEndSeq(log) !== endSeqAtEntry) return 'compacted';
        // 暂存件先兑现（落账静默期律）：在飞 run 溢出时，其起跑前结算暂存的压缩正是
        // 所需缩量——零摘要调用即达；驱动在自身结算序内调用（调用期不落账），越过忙判定
        if (flushParked(log, { force: true }) === 'compacted') return 'compacted';
        maybeResetOnRealUserInput(log);
        const startUserSeq = lastRealUserMessageSeq(log);
        const state = stateOf(log.sessionId);
        // 降级不可执行已停止本会话自动摘要尝试（待真用户新输入恢复）
        if (state.autoCompactionStopped) return 'failed';
        // 摘要失败冷却（05 §2.3 ②1 批注——阈值路与溢出路共享同一计数与冷却；「应急档不等冷却」
        // 仅指触发防抖冷却，不含本冷却）：冷却窗内跳过摘要步、返 'failed'（每窗至多一条 warn）
        if (state.summaryCooldownRunsLeft > 0) {
          state.summaryCooldownRunsLeft -= 1;
          if (!state.summaryCooldownWarned) {
            state.summaryCooldownWarned = true;
            warn(
              `[COMPACTION_SUMMARY_COOLDOWN] ${log.sessionId}: 摘要连续失败 ${state.summaryFailures} 次——冷却窗内溢出自救跳过摘要步（本次跳过后余 ${state.summaryCooldownRunsLeft} 个结算拍）`,
            );
          }
          return 'failed';
        }
        state.summaryCooldownWarned = false;
        // 溢出路 = 触发请求的窗口（装配缝——末条响应实录模型的窗口、缺席回落会话现模型）；
        // 不设并集预算——一次自救覆盖全部可压消息是溢出路的既有完成形（05 §2.3 第 2 步），
        // 入窗靠降级序四级 + 判据预算随窗；上限 MAX_SEGMENT_RANGES 仍是结构性背stop
        const windowTokens = windowOf(log, 'overflow');
        const plan = planSegment({
          events: log.events(),
          messages: log.projection(),
          tailKeep: getConfig().tailKeep, // 两路同生效（数值系宿主机制参数非策略算法）
        });
        if (plan === null) {
          if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) {
            stopAutoCompactionWithWarn(log.sessionId, 'no-segment');
            return 'failed';
          }
          return 'nothing'; // 区间不足（应急档也压无可压）
        }
        /** 溢出路降级前窗口护栏判定（05 §2.3 ②1 批：正常溢出路不受护栏影响，仅降级路受护栏约束） */
        const tryOverflowDegrade = (): OverflowOutcome => {
          const cfg = getConfig();
          const point = computeTriggerPoint({
            effectiveWindow: windowTokens,
            config: cfg,
            effectiveMaxTokens: effectiveMaxTokensValue(log, undefined, 'overflow'),
          });
          if (windowGuardBlocked(point, windowTokens)) {
            stopAutoCompactionWithWarn(log.sessionId, `窗口护栏阻断（W=${windowTokens}）`);
            return 'failed';
          }
          const degraded = degradeOldestTurn(log, plan, undefined, 'overflow');
          if (degraded === 'written') {
            state.lastCompactAt = now();
            return 'compacted';
          }
          if (degraded === 'unexecutable' || degraded === 'failed') {
            stopAutoCompactionWithWarn(
              log.sessionId,
              degraded === 'failed' ? '降级落账失败' : '无合法最旧 turn 或正门干跑不过',
            );
          }
          return 'failed';
        };
        // 已达降级线重入形：溢出路直接走降级路（成功返 'compacted' 接重播种重试恰一次；不可执行停机返 'failed'）
        if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) return tryOverflowDegrade();
        // 规划案即定案处的正门干跑（溢出路一次——与手动路同位）：不过即闭段、
        // 不调摘要通道；失败可观测与下方五步失败同律（warn 一条）
        const gateReject = gateRejectOf(log, plan);
        if (gateReject !== undefined) {
          appendGateRejectedClosure(log, 'overflow', plan, undefined, gateReject);
          warn(`[COMPACTION_OVERFLOW_FAILED] ${log.sessionId}: 规划${gateRejectLine(plan, gateReject)}`);
          return 'failed';
        }
        try {
          // 溢出 路：恒宿主缺省算法、不派发接管缝（应急自救通道不让渡策略层）
          await fiveStep(log, 'overflow', plan, windowTokens, undefined, { kind: 'host' }, undefined);
        } catch (err) {
          // 溢出路失败可观测（05 §2.3 批注【批 B·④】）+ 计入摘要失败冷却（与阈值路共享计数）；
          // 计数达 8 紧接着走降级五步（成功 = 返 'compacted' 接重播种与重试恰一次）
          noteSummaryFailure(log, 'overflow', startUserSeq);
          warn(`[COMPACTION_OVERFLOW_FAILED] ${log.sessionId}: ${compactionErrorMessage(err)}`);
          if (state.summaryFailures >= SUMMARY_FAILURE_DEGRADE_AT) return tryOverflowDegrade();
          return 'failed'; // fiveStep 已落 end-failed 闭段——诚实报败，重试编舞归驱动
        }
        // 溢出压缩同样推进冷却锚并重置摘要失败计数
        state.lastCompactAt = now();
        noteSummarySuccess(log);
        return 'compacted';
      });
    },

    async compactNow(log: SessionLog, options?: ManualCompactOptions): Promise<ManualOutcome> {
      // 通道缺席 = 无摘要则无压缩（与溢出路同判；busy 形同拒——排队后排干必败，
      // 诚实立即失败优于排队后失败，不入排队位）
      if (channel === undefined) return 'failed';
      const state = stateOf(log.sessionId);
      // 防重入原子检查（05 §2.2 第 6 条——enqueue 入口即拒，无 handler 前置读面
      // 需求）：两撞位 = 在飞压缩位（阈值路/溢出路/手动路任一在飞）或手动排队位
      // 已占。同步段检查原子成立（单线程——await 前无让出点）
      if (state.pending || state.manualQueued !== null) return 'pending';
      if (options?.busy === true) {
        // 排队形：入手动排队位（busy 判据 = 驱动 running 位——命令 handler 层
        // 执法后随参传入，服务层无驱动边）；排干点 = handleRunSettled 头部
        // （onRunSettled 既有钩子——同一接线位）。instructions 暂存位上，
        // 排干时透传（指引不因排队丢失）
        state.manualQueued = { ...(options.instructions !== undefined ? { instructions: options.instructions } : {}) };
        return 'queued';
      }
      // 立即形：入全局串行链执行（与自动路在飞互斥同账）；置 pending 在 enqueue
      // 前同步段（排队期间后续入口检查同账）
      state.pending = true;
      return enqueue(async () => {
        try {
          // 同会话手动暂存件在场（API 直调形——TUI 任务门拦住忙期第二次 /compact；码面冷读
          // 甲路收尾三轮 S3 余项读法乙）：不白烧第二次摘要——先兑现它：已静默即兑现、以
          // 'compacted' 作本次出口（兑现回执由兑现位出给排队的那次请求——本次调用的指引
          // 不另起摘要，先前请求的指引已在暂存摘要里）；仍在飞则 'pending'（防重入档——
          // 五值闭集内，等其结算兑现）；兑现被丢弃（暂存区间已不合法——失败回执已由兑现位
          // 出给排队的那次请求）则本次请求照常执行（甲路收尾四轮 N1：丢弃形不得报 'pending'
          // ——那会说「已有压缩在进行或排队中」而其实已无）
          if (state.parked?.reason === 'manual') {
            const flushed = flushParked(log);
            if (flushed === 'compacted') return 'compacted';
            if (flushed === 'none') return 'pending';
          }
          const result = await runManualCompact(log, options?.instructions);
          // 暂存形（摘要期间起跑 run）返 'queued'——07 词条「已排队：当前回复结束后
          // 自动压缩」与兑现点语义恰合（ManualOutcome 五值闭集不扩）
          return result.outcome === 'deferred' ? 'queued' : result.outcome;
        } finally {
          state.pending = false;
        }
      });
    },

    async drain(): Promise<void> {
      // 快照语义：等此刻前已入队/在飞的一切（chain 永不 reject——尾接吞异常）；
      // 等待期间新入队的不在本方法承诺内
      await chain;
    },
  };
}
