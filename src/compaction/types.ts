/**
 * compaction 类型面（05 §2.1 长会话压缩——契约先行；机制承 berry 同名模块，
 * 码面新写）。
 *
 * 本文件持本模块全部对外类型与缺省配置：
 *  - SummaryChannel：complete 单发通道的结构注入面（host 装配经 llm provide，
 *    本模块零 llm import——拓扑边仅 contracts + session 的关键）；
 *  - CompactionConfig：阈值/区间/冷却/摘要参数全量（05 §2.1 摘要参数段定值）；
 *  - SegmentPlan：区间规划产物（policy.planSegment 输出——五步骨架的区间输入）；
 *  - CompactionService：服务面四入口（阈值触发 / 溢出应急 / 手动压缩 / 排空收口）。
 */
import type { ProjectedMessage, SessionLog } from '../session/index.js';
import type { AgentEvent } from '../contracts/index.js';

/**
 * 压缩进度帧载荷（04 §2 2026-12-09 上下文压缩进度呈现批注——活体词汇 `compaction_progress`
 * 的 contracts 类型提取形；逐字段定义真源 = 08 篇 §5.2 表末行同日批注）。本域不持第二份
 * 定义——发射 seam 以 contracts 类型注入宿主装配位。
 */
export type CompactionProgressEvent = Extract<AgentEvent, { type: 'compaction_progress' }>;

/**
 * `SummaryChannel.complete` 第二参（04 §3.7 同日批注 ①——options 袋自此设立、本批只入
 * 增量回调位；既有单参调用位零迁移——可选带出形）。
 */
export interface SummaryCompleteOptions {
  /**
   * 增量回调：携**迄今全文**（文本块拼接串，thinking 块不计）。只读观测位——产物仍以
   * 终值为准，回调内容不截断不采信。只在首枚文本增量后出现（不设「流已建立」空回调）；
   * transient 重试续发时全文自空重起、如实上报；非流式通道零回调。发射侧（service）
   * 把它接入进度事件并节流。回调异常由通道真身隔离（进度是观测面——不拖垮补全）。
   */
  readonly onProgress?: (fullTextSoFar: string) => void;
}

/** 摘要通道完成原因（04 §3.7 ②1 批扩形；旧实现缺席按 'stop' 缺省处理） */
export type SummaryFinishReason = 'stop' | 'length' | 'error';

/**
 * 摘要质量闸四型稳定拒绝分型串闭集（05 §2.1 / §1.1 ②1 批）：
 * - summary-empty：trim 后为空（全算法路）；
 * - summary-truncated：finishReason === 'length'（仅宿主通道）；
 * - summary-too-short：trim 后短于 max(500, floor(summaryMinChars / 4))（全算法路）；
 * - summary-format：宿主缺省算法五段标题命中不足一半且 nudge 重试一次仍不中。
 */
export const SUMMARY_QUALITY_REASONS = [
  'summary-empty',
  'summary-truncated',
  'summary-too-short',
  'summary-format',
] as const;

/** 摘要质量闸四型拒绝分型联合 */
export type SummaryQualityReason = (typeof SUMMARY_QUALITY_REASONS)[number];

/** 未声明渠道输出上限时的默认占位值（与渠道定义占位 8_192 同源） */
export const DEFAULT_EFFECTIVE_MAX_TOKENS = 8_192;

/** 窗口护栏下界：生效窗口小于此值无法安全压缩（05 §2.1 ②1 批） */
export const MIN_COMPACTION_WINDOW_TOKENS = 12_000;

/**
 * 摘要通道（complete 单发——04 篇 §3.7）：结构注入而非模块依赖，host 装配
 * 时经 llm provide 接线。请求带 maxChars（字符预算）与可选 maxTokens（摘要
 * 专用输出预算覆盖例外）；返回可选 finishReason（缺席按 'stop' 处理）。
 */
export interface SummaryChannel {
  /**
   * 单发补全：prompt 进、text 与可选 finishReason 出（失败抛错——五步骨架落 end-failed 闭段）。
   * maxTokens 可选（摘要专用输出预算 = min(summaryOutputTokens(生效), 生效 maxTokens)）；
   * sessionId 可选归因穿线；第二参 = 增量回调袋（可选）。
   */
  complete(
    request: { prompt: string; maxChars: number; maxTokens?: number; sessionId?: string },
    options?: SummaryCompleteOptions,
  ): Promise<{ text: string; finishReason?: SummaryFinishReason }>;
}

/** SummarizerFn 输入（05 §2.1 U4 provider 槽——素材给足、输出只要文本） */
export interface SummarizerInput {
  /** 目标会话（归因与诊断面） */
  readonly sessionId: string;
  /** 遮蔽区间消息本体（与 plan.occluded 同源——素材便捷入口，算法最常用件） */
  readonly occluded: readonly ProjectedMessage[];
  /** 上次压缩的摘要文本（无前次则 undefined——续摘素材） */
  readonly previousSummary: string | undefined;
  /** 摘要预算字符上限（宿主 policy 单源——与宿主通道同一预算口径） */
  readonly maxChars: number;
  /** 区间规划全形（SegmentPlan——宿主 policy 单源，provider 槽只换算法不换区间策略） */
  readonly plan: SegmentPlan;
}

/**
 * 摘要算法位（05 §2.1 U4——签名定名 SummarizerFn）：provider 槽常设注册与
 * takeover 逐次声明共用此签名（两路失败按 pluginId 同账三振）。空文本产物
 * 同宿主通道失败律（fiveStep 既有——计入三振）。
 */
export type SummarizerFn = (input: SummarizerInput) => Promise<{ text: string }>;

/**
 * session_before_compact 钩子载荷（05 §2.1 U4 接管缝——waterfall 值链）。
 * 位制四途（宿主只认位——置位后不调 next〔短路〕或置位照常 next 等价，
 * session_before_fork veto 位同律）；宿主检查序 = veto 先检 → takeover 次之
 * → 两位皆空时终值 plan 生效（先行监听者的有效调整随值链传入）。
 */
export interface SessionBeforeCompactInput {
  /** 目标会话 */
  readonly sessionId: string;
  /** 触发路径（U4 溢出应急路不派发——恒宿主缺省算法） */
  readonly reason: 'threshold';
  /**
   * 宿主规划器产出的区间（调整途改写此位后 next）。类型 = `Pick<SegmentPlan, 'start' | 'end'>`
   * 与**只读可选**的 `ranges` / `occluded` / 规模两件（05 §2.1 区间规划防嵌套段行尾
   * 2026-12-06 规范先行批注〔批 E 续接完整性律：多区间单块压缩〕线面句）：
   *  - `start` / `end` = **外缘**（首区间起点 / 末区间终点）——多区间案下调整 = 收窄
   *    外缘：宿主只读改写值的 `start` / `end`，宿主原案各区间按调整外缘裁剪、孔不变；
   *    监听器自填的 `ranges` / 素材位宿主不采；
   *  - `ranges` / `occluded` / `occludedMessages` / `occludedChars` 运行期恒在场（宿主派发
   *    传 SegmentPlan 全形）、类型面可选——监听器读并集与区间表走可选位（把
   *    `plan.start..plan.end` 当连续区间用的监听器须改读 `ranges` / `occluded`：外缘之内
   *    可夹孔与让位段）；以对象字面量构造调整值 `{ ...value, plan: { start, end } }`
   *    只需 `start` / `end`，不因 `ranges` 必填而类型层破坏。
   */
  plan: Pick<SegmentPlan, 'start' | 'end'> &
    Readonly<Partial<Pick<SegmentPlan, 'ranges' | 'occluded' | 'occludedMessages' | 'occludedChars'>>>;
  /** 触发判据快照（阈值路必在——evaluateThreshold 产物） */
  readonly basis?: ThresholdBasis;
  /** 否决位（意见位无三振——落 start{willRetry:true} + end{vetoed} 对） */
  veto?: { reason: string };
  /**
   * 接管位（携 summarize——当次压缩算法由该函数执行；60s 后台任务段预算）。
   * pluginId 由宿主钩子包装层强制覆写（e-4 caller 闭包同律——插件自填被
   * 覆写，冒名结构性不存在）。
   */
  takeover?: { pluginId?: string; summarize: SummarizerFn };
}

/**
 * 派发 seam 返回形（U4 接管缝——service 的 onBeforeCompact 出口）：value =
 * 值链终值（veto/takeover/plan 位照位制）；lastAdjustedBy = 最后改写 plan 的
 * 监听者 pluginId（装配层逐跳记录——非法调整的 fallback 记账归因面；全程
 * 无调整则缺席）。
 */
export interface BeforeCompactResult {
  readonly value: SessionBeforeCompactInput;
  readonly lastAdjustedBy?: string;
}

/** 压缩配置（05 §2.1 各参数段单源；全字段可经 host 覆盖） */
export interface CompactionConfig {
  /** 阈值比例：真 token 计量（缺席时估算）达窗口此比例触发（缺省 0.5） */
  readonly thresholdRatio: number;
  /** tail 保留投影消息条数（缺省 6——最近交互原文保留） */
  readonly tailKeep: number;
  /** 冷却：两次压缩最小间隔毫秒（缺省 10 分钟——防连续触发抖动） */
  readonly cooldownMs: number;
  /** 摘要目标压缩率（缺省 0.2——目标长度 = 被遮蔽字符数 × 此率） */
  readonly summaryRatio: number;
  /** 摘要长度下限字符（缺省 2000） */
  readonly summaryMinChars: number;
  /** 摘要长度上限字符（缺省 12000） */
  readonly summaryMaxChars: number;
  /** 兜底窗口 token 数：真 contextUsage 缺席时的换算分母（缺省 200_000） */
  readonly fallbackWindowTokens: number;
  /**
   * 宿主缺省算法摘要素材预算——**token 估算值**（批 D·④：05 §2.1「摘要参数」行尾
   * 2026-12-05 批注【批 D·④】⑴ + 主控裁定注读法乙）：素材（遮蔽区间投影 pretty JSON）
   * 经 CJK 分道估算折 token（policy.estimateTokensOf——与阈值兜底估算同分道函数同
   * 系数）后超此值先降级再进 prompt——降级序三级（工具结果逐条截断保头 → 长文本
   * 消息截断保头 → 旧结果折叠；三路同享）+ 溢出兜底路终级（残余剥离 → 旧的非
   * 工具结果消息折叠——只属溢出路，批 D·④b；档位词见 policy.MaterialStage），防
   * 重度溢出时自救压缩请求自身超窗。**属宿主缺省算法内政**：插件算法素材自治，
   * 不受此约束（05 §2.1 行为纪律三条之③）；溢出兜底路同享。
   *
   * 缺省 64_000 的实测定推导（2026-12-05 落码批；参照 = 研究档校准系数 glm-5.4
   * 每汉字 ≈ 0.58 token / ASCII 4 字每 token，零真模型调用）：
   *  - 约束窗 = 最小主流窗 128K（自定义渠道占位值同）：摘要调用的非素材开销最坏 =
   *    固定指令头 161 + 前次摘要上限 7_200 + 产物两倍拒收线 14_400 ≈ 21.8K token
   *    （典型 ≈ 5.7K）；
   *  - 64K + 最坏开销 = 85.8K = 128K 的 67%；折算估误差 ×1.35 下 110.7K = 86.5%
   *    （72K → 94.9%、80K → 103% 超窗——否决）；对 128K / 200K / 1M 三窗占比 =
   *    50% / 32% / 6.4%；
   *  - 修前字符制缺省 200K 字符对纯中文 / 纯 ASCII / 中英混合素材约合 106K / 50K /
   *    78K token（128K 窗的 83% / 39% / 61%）——中文形已近占满、防线失准。
   * 「首版定值，实测后调」律维持。
   */
  readonly materialBudgetTokens: number;
  /**
   * **兼容别名（退役）**——批 D·④ 前的字符制字段名。自批 D·④ 起只在**设置面**被认
   * （`ctx.compaction.setConfig` 的 partial 与宿主装配覆盖 `options.config`）：
   *  - 只设本键 = 原数值直接读作 token 预算（`materialBudgetTokens` 取同值）并落一次
   *    warn 提示迁移（主控裁定注——别名风险：旧缺省 200k 下设过本键的插件预算面放宽，
   *    属有意取舍）；
   *  - 与 `materialBudgetTokens` 同设 = 新字段胜（本键忽略）；
   *  - 生效配置（缺省常量与 `getConfig()` 产物）**恒不带本键**——一律以 `materialBudgetTokens`
   *    表达（归一单源 slots.resolveMaterialBudgetOverride）。到期移除另立题。
   */
  readonly materialBudgetChars?: number;
  /** 滚动预留比例（②1 批：缺省 0.15，正数；与 reserveMinTokens(生效) 取大） */
  readonly reserveRatio: number;
  /** 滚动预留下限上限（②1 批：缺省 16_000，≥ 0；生效值按 25% 窗封顶） */
  readonly reserveMinTokens: number;
  /** 摘要请求输出预算上限（②1 批：缺省 8_192，正数 > 0；生效值按 15% 窗封顶） */
  readonly summaryOutputTokens: number;
  /** 估算安全系数（②1 批：缺省 1.0，正数；乘于锚后边际或全估算值） */
  readonly estimateSafetyFactor: number;
  /** 安全余量上限（②1 批：缺省 2_000，≥ 0；生效值按 2% 窗封顶） */
  readonly safetyMarginTokens: number;
  /** 触发下限比例（②1 批：缺省 0.30，∈ (0, 1) 开区间——防小窗退化，回退旧 50% 可设为 0.50） */
  readonly triggerFloorRatio: number;
}

/** 缺省配置（05 §2.1 全部参数段单源——含 ②1 批新增六键） */
export const DEFAULT_COMPACTION_CONFIG: CompactionConfig = {
  thresholdRatio: 0.5,
  tailKeep: 6,
  cooldownMs: 600_000,
  summaryRatio: 0.2,
  summaryMinChars: 2000,
  summaryMaxChars: 12000,
  fallbackWindowTokens: 200_000,
  materialBudgetTokens: 64_000,
  reserveRatio: 0.15,
  reserveMinTokens: 16_000,
  summaryOutputTokens: 8_192,
  estimateSafetyFactor: 1.0,
  safetyMarginTokens: 2_000,
  triggerFloorRatio: 0.3,
};

/**
 * 阈值判据快照（compaction/start 与 compaction/skip 的 basis 十二件——仅阈值路落账，
 * 05 §1.1 / §2.1 ②1 批由五件扩十二件，溢出路与手动路不落）。
 */
export interface ThresholdBasis {
  /** 判据来源：真 token 计量主判（usage）或全投影估算兜底（estimate） */
  readonly basis: 'usage' | 'estimate';
  /** 实际参与比较的 token 值（usage 路 = anchorTokens + trailingTokens；estimate 路 = 全投影估算 × estimateSafetyFactor） */
  readonly estTokens: number;
  /** 锚点采用笔四桶全和（仅 usage 路在场） */
  readonly anchorTokens?: number;
  /** 锚后边际投影估算（已乘 estimateSafetyFactor，仅 usage 路在场） */
  readonly trailingTokens?: number;
  /** 实际生效的窗口大小 W（目录窗口或回退窗口） */
  readonly effectiveWindow: number;
  /** 比例窗上限 floor(W × thresholdRatio) */
  readonly ratioLimit: number;
  /** 容量窗安全线 W − reserveTokens − outputReserve − summaryOutputTokens − safetyMarginTokens */
  readonly capacityLimit: number;
  /** 实际触发点 max(floor(W × triggerFloorRatio), min(ratioLimit, capacityLimit)) */
  readonly triggerAt: number;
  /** 生效输出预留 min(生效 maxTokens, floor(W × 0.40)) */
  readonly outputReserve: number;
  /** 生效摘要输出预留 min(config.summaryOutputTokens, floor(W × 0.15)) */
  readonly summaryOutputTokens: number;
  /** 触发时点主 loop 最近计量的 cacheRead 桶（毁前缓存成本快照；estimate 路缺省） */
  readonly cacheRead?: number;
  /** 同上 cacheWrite 桶（同笔同源） */
  readonly cacheWrite?: number;
}

/**
 * 单个遮蔽区间（事件 seq 闭区间）——多区间案的元素形（05 §2.1 区间规划防嵌套段行尾
 * 2026-12-06 规范先行批注〔批 E 续接完整性律：多区间单块压缩〕线面句：
 * `SegmentRange = { start, end }`；本区间规模由宿主自投影重算、不入 durable）。
 */
export interface SegmentRange {
  /** 本区间起始 seq（含）——起点对齐 turn 边界（起点对齐律六形之一） */
  readonly start: number;
  /** 本区间结束 seq（含）——不越触发时刻 tail 界、不越孔界、配对完整 */
  readonly end: number;
}

/**
 * 区间规划产物（policy.planSegment 输出；start/end 为事件 seq 闭区间）。
 *
 * 续接完整性律（多区间单块压缩——05 §2.1 区间规划防嵌套段行尾 2026-12-06 规范
 * 先行批注）：一次压缩覆盖「上次压缩遮蔽终点之后、至触发时刻 tail 界为止」的全部
 * 可压消息，落为一个块——每区间一条遮蔽指令（同一 `summarySeq`）、一个摘要载体、
 * 一次摘要调用。线面：
 *  - `ranges` = 入案区间表（seq 升序、互不相交）；
 *  - `start` / `end` = **外缘**（首区间起点 / 末区间终点——只作端点位：素材、规模
 *    两件、哈希、检索原文、调整空判一律逐区间取；外缘之内可夹可见投影消息——让位段、
 *    孤儿载体）；
 *  - `occluded` = 各区间并集按 seq 序；规模两件 = 各区间合计。
 * 单区间案 `ranges.length === 1`（首次压缩与一切无孔形零变）。
 */
export interface SegmentPlan {
  /** 外缘起点 seq（含）= 首区间起点——对齐 turn 边界（head 保首个完整 turn / 紧接上次遮蔽终点） */
  readonly start: number;
  /** 外缘终点 seq（含）= 末区间终点——不越触发时刻 tail 界、不侵入 tail */
  readonly end: number;
  /** 入案区间表（seq 升序、互不相交；同一块内每区间一条遮蔽指令、同一 summarySeq） */
  readonly ranges: readonly SegmentRange[];
  /** 各区间并集内投影消息条数（审计面——compaction/surface 载荷与 end 载荷取合计） */
  readonly occludedMessages: number;
  /** 各区间并集内投影字符量（与 fold.chars 同尺：逐消息 JSON 长度和——审计面） */
  readonly occludedChars: number;
  /** 各区间并集内投影消息本体（摘要提示词的素材——按 seq 序；纯内存，不入账） */
  readonly occluded: readonly ProjectedMessage[];
}

/** 溢出兜底出口三值（05 §2.3——门三道归驱动执法，服务面只如实报结果） */
export type OverflowOutcome = 'compacted' | 'nothing' | 'failed';

/**
 * 手动压缩出口五值（05 §2.2 第 6 条——五值 ManualOutcome）：立即形三值
 * 'compacted'|'nothing'|'failed'（OverflowOutcome 同形）+ 排队形 'queued'
 * （busy 期入手动排队位、run 终态排干自动执行）+ 防重入形 'pending'（撞
 * 在飞压缩位或手动排队位已占——服务侧入口原子检查即拒）。07 词条回执五档
 * 与本闭集一一映射（成功/薄会话/失败/排队/防重入）。
 */
export type ManualOutcome = 'compacted' | 'nothing' | 'failed' | 'queued' | 'pending';

/**
 * compactNow 入参（05 §2.2 第 6/7 条）：instructions = 摘要指引参（用户
 * 拍板——承 ZCode `/compact <instructions>`；透传至摘要 prompt「补充指引：」
 * 块，不入 compaction/start 载荷）；busy = 目标会话 run 在飞位（服务层无
 * 驱动边，DAG 不为 busy 判断新边——由调用方判定后传入；true = 排队形入手动
 * 排队位、false/缺席 = 立即形入全局串行链执行）。2026-12-02 TUI 对标 Codex
 * 批 R27 让位注：TUI `/compact` 命令腿不再传 busy（聚焦会话 run 在飞时 TUI
 * 提交路由任务门先行报错留稿，命令腿恒立即形）；位保留供服务层排队形。
 */
export interface ManualCompactOptions {
  /** 摘要指引（/compact 尾参全文 join 复原；空串/缺席 = 无指引） */
  readonly instructions?: string;
  /** busy 位（调用方判定后传入；缺省 false——TUI 命令腿自 R27 让位后不传） */
  readonly busy?: boolean;
}

/**
 * 排队兑现告知载荷（05 §2.2 第 2 条——排干执行完成回执的事件载荷形）：本域
 * 只造载荷，通道 notify 消费由 host 装配接线（TUI 命令面）。outcome 三值 =
 * 立即形三值（排队兑现不可能是 'queued'/'pending' 入口档）；数字两件与
 * compaction/end 载荷同笔（回执数字源 = end 载荷同笔——执行体内同一 plan
 * 对象同刻携带，'nothing'/'failed' 档缺席）。
 */
export interface ManualQueuedSettledEvent {
  /** 兑现的会话（多会话并存下的信封位） */
  readonly sessionId: string;
  /** 兑现结果（成功 / 薄会话 / 失败） */
  readonly outcome: 'compacted' | 'nothing' | 'failed';
  /** 已压缩消息条数（end 载荷同笔——outcome='compacted' 在场） */
  readonly occludedMessages?: number;
  /** 已压缩字符量（end 载荷同笔——outcome='compacted' 在场） */
  readonly occludedChars?: number;
  /**
   * 失败原因句（outcome='failed' 可在场）——落账静默期律的「兑现丢弃」形专用：该形
   * 零 durable 事件、无 end 载荷可补读，原因句由事件携带；在场时消费位优先取之
   * （05 §2.2 compactNow 条 2026-12-05 手动路回执形批注）。其余 failed 形缺席——
   * 消费位经日志末条 end 补读（载荷与出口同笔）。
   */
  readonly error?: string;
}

/**
 * run 结算计量事实（handleRunSettled 入参——主 loop 的真 token 笔）。判阈比较量
 * 不是 `input` 单桶而是**在窗四桶全和**（05 篇 §2.1 阈值段 2026-12-05 批注
 * 【批 A·①】）：pi-ai 归一化后 `input` 不含缓存两桶，长会话缓存命中时只看
 * input 会系统性低估——服务侧以契约面 `inWindowTokensOf` 求和，缺桶按 0 计。
 */
export interface RunUsageFact {
  /** 本轮请求的 input token 真值（provider 报数——归一化后不含缓存两桶） */
  readonly input: number;
  /** 同笔 output 桶（缺省按 0 计——计量事件未带该桶） */
  readonly output?: number;
  /**
   * 模型上下文窗口——供笔随真值笔携带的旧形位（会话当前模型的目录窗口；05 篇 §2.1
   * 「真值供笔定形注」批注【批 A·④】）。装配位现行形 = `handleRunSettled` 入参
   * 顶层 `contextWindow`（真值缺席的估算路也携——同日主控裁定注），本位兼容保留；
   * 两者皆缺 = 服务侧回落 fallbackWindowTokens。
   */
  readonly contextWindow?: number;
  /**
   * 同笔 cacheRead 桶（RP4——basis 五件的数据源；与 input 同一事件同一读笔，
   * 快照同源自洽。缺省 = 计量事件未带该桶）。
   */
  readonly cacheRead?: number;
  /** 同上 cacheWrite 桶 */
  readonly cacheWrite?: number;
  /** 采用笔在会话日志中的 seq（②1 批：供计算锚后边际 trailingTokens；缺席时锚后边际按 0 计） */
  readonly anchorSeq?: number;
}

/** 压缩服务面（三入口——阈值触发 fire-and-forget / 溢出应急可等待 / 排空收口） */
export interface CompactionService {
  /**
   * 阈值触发面（05 §2.1 触发两段式段 1）：run 结算钩子里判阈（真 token 主判 + 锚后边际、
   * 投影估算兜底），超过触发点 triggerAt 则排队压缩。异步执行与下一 turn 不竞速——本方法
   * 同步返回（fire-and-forget；失败面在内部收口不外抛）。
   */
  handleRunSettled(input: {
    log: SessionLog;
    usage?: RunUsageFact;
    contextWindow?: number;
    maxTokens?: number;
    extraToolTokens?: number;
  }): void;
  /**
   * 溢出应急面（05 §2.3——恒提供，agent 缺席同）：不等冷却、不等 onRunSettled；
   * 与阈值路共享全局串行队列（在飞互斥；排空语义=先排完已排队压缩再执行）。
   * 返回三值：compacted=已缩量（含排队期间他路已压——归因不问路）/
   * nothing=区间不足无可压 / failed=摘要通道失败（已落 end-failed 闭段）。
   */
  compactForOverflow(log: SessionLog): Promise<OverflowOutcome>;
  /**
   * 手动压缩面（05 §2.2 第四入口——TUI /compact 服务侧单漏斗）：立即形
   * （busy 缺省/false）入全局串行链执行返三值；排队形（busy=true）入手动
   * 排队位返 'queued'（run 终态排干自动执行——兑现告知经 onManualQueuedSettled
   * 载荷）；防重入形返 'pending'（撞在飞压缩位或手动排队位已占——入口原子
   * 检查即拒，无 handler 前置读面需求）。恒宿主缺省算法（不派发接管缝、
   * 不走 provider 槽）；不判阈、不等冷却（用户显式动作无机裁量面）；薄会话
   * （planSegment 无合法段）诚实 'nothing'。
   */
  compactNow(log: SessionLog, options?: ManualCompactOptions): Promise<ManualOutcome>;
  /** 排空收口面：等此刻前已入队/在飞的一切压缩完成（快照语义；进程收口用） */
  drain(): Promise<void>;
}
