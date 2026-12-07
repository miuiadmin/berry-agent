/**
 * 会话事件日志（05 篇 §1-§3——SessionLog：append 流水线/遮蔽校验/投影增量/读原语）。
 *
 * 纯逻辑层：物理落盘经构造注入的 onAppend 回调（write-behind 入队面——persist
 * 实现注入，append 热路径零 I/O）；缺省回调 = 纯内存会话（CLI :memory: 诊断形态）。
 * seq 连续性由「只在 append 尾部追加」结构保证（无独立序号分配器）。
 */
import {
  BaseError,
  getEventTypeMeta,
  isKnownEventType,
  type SessionEvent,
  type SessionLineage,
  type SurfaceOp,
} from '../contracts/index.js';
import { applyEventBudget } from './budget.js';
import {
  applyOcclusion,
  createFoldState,
  projectedCharCountsOf,
  snapshotProjection,
  stepFold,
  type ProjectedCharCounts,
  type ProjectedMessage,
} from './derive.js';
import type { SyntheticDraft } from './recover.js';
import { deepFreeze, snapshotJsonValue } from './snapshot.js';

/** SessionLog 构造面 */
export interface SessionLogOptions {
  /** 会话 id（host/persist 侧分配） */
  readonly sessionId: string;
  /** fork/导入种子前缀（ensureSeeded 校验尾条锚定，05 §5.1） */
  readonly seed?: readonly SessionEvent[];
  /** 血缘三元组（根会话 = undefined） */
  readonly lineage?: SessionLineage;
  /**
   * write-behind 入队回调（persist 注入）：append 尾部追加后回调（热路径零 I/O——
   * 队列/批落/重试在 persist 侧）。缺省 = 纯内存会话。
   */
  readonly onAppend?: (event: SessionEvent) => void;
  /** 时间注入（缺省 Date.now；测试假钟/恢复合成复用最后真实 time 用 appendSynthetic） */
  readonly clock?: () => number;
  /** 预算刀截断 warn 面（装配根接 logger.warn；缺省 stderr——可观测降级不静默） */
  readonly warn?: (message: string) => void;
  /**
   * 会话工作区锚（durable 行 workspaceRoot 的活体载体——03 §10.7 六役定形注）：
   * persist attachSession 从登记行透传。createSession 零 I/O（行首事件才落库），
   * 驱动工厂起会时库中行尚不可见——锚经本字段随日志活体直达（纯内存通道律
   * 不破：值源仍是 durable 登记行，非新增内存通道）。缺省 undefined = 普通
   * 会话（工具装配回落栈级 canonical 缺省锚）。
   */
  readonly workspaceRoot?: string;
}

/** append 选项（信封扩展位——surfaceOp/sourceEventSeqs 仅调用方显式传入时携带，05 §1.2 步 2） */
export interface AppendOptions {
  readonly surfaceOp?: SurfaceOp;
  readonly sourceEventSeqs?: readonly number[];
  /** 显式 time 覆写（恢复合成复用最后真实 time——appendSynthetic 专用面） */
  readonly time?: number;
  /** true = 读侧可以不认识此类型（向前兼容；词汇闸对 ignorable 事件放行） */
  readonly ignorable?: boolean;
}

/**
 * turn 体事件类型（05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」勘正——
 * durable turn 的构件：必位于 `turn/start` 之后、`turn/end` 之前）。非摘要载体的
 * `user/message` 是 turn 单元首位（同属 turn 体），其判定涉 data 位，另行处理。
 * 核心词表新增 turn 体词时同步入集——`session-structure.test.ts` 的词表对拍锁执法。
 */
const TURN_BODY_EVENT_TYPES: ReadonlySet<string> = new Set([
  'turn/start',
  'turn/end',
  'request/header',
  'assistant/message',
  'tool/call',
  'tool/result',
  'todo/write',
  'approval/asked',
  'approval/decided',
  'gate/decision',
]);

/**
 * 非 turn 体事件判定（05 §2.1 边缘纪律段 2026-12-05 第五形批注——码面单源：正门
 * 起点对齐律第五形与压缩区间规划的起点推进共调，两处口径恒同）。
 *
 * 非 turn 体事件 = 不属任何 durable turn 的事件——turn 体事件集的补集：计量笔
 * （`llm/usage`）、重试编舞事实（`llm/retry`——含携遮蔽信封的 retry 载体）、
 * `compaction/` 族、会话档位 / 通知 / 停靠词（`session/*`）、插件生命周期 / 开门 /
 * 预设等宿主审计词、插件注册词，以及摘要载体（source = compaction 的
 * `user/message`——事件类型虽是 user/message，但不是 turn 体）。
 *
 * 缘由（码面冷读甲路收尾二轮须修 F5）：结算链写 `turn/end → compaction/skip →
 * llm/usage`，其后闲态落下的宿主事件（如轮间 `/model` 的 `session/model`）在下一
 * turn 单元首位之前——若只越过「结构事件」四类，规划起点会停在该位而正门五形皆不
 * 满足，且起点由日志结构固定、其后三路每触必败（会话恒不可压）。越过一切非 turn 体
 * 事件落到 turn 体事件位，被越过的事件零投影（读面各按事件 fold，不受遮蔽影响）。
 */
export function isInterTurnEvent(event: Pick<SessionEvent, 'type' | 'data'>): boolean {
  if (event.type === 'user/message') {
    const data = event.data as { source?: unknown } | null;
    return typeof data === 'object' && data !== null && data.source === 'compaction';
  }
  return !TURN_BODY_EVENT_TYPES.has(event.type);
}

/**
 * 摘要载体事件判定（`source:'compaction'` 的 `user/message`——压缩块的摘要载体）：
 * 起点对齐律第六形「压缩块首」的两事件形判据之一（start + 1 须为本块载体）。
 * 只读事件 type / data 两位。
 */
function isSummaryCarrierEvent(event: Pick<SessionEvent, 'type' | 'data'>): boolean {
  if (event.type !== 'user/message') return false;
  const data = event.data as { source?: unknown } | null;
  return typeof data === 'object' && data !== null && data.source === 'compaction';
}

/**
 * 生效摘要载体 seq 集（批 D·⑤——07 篇 §4.1 分隔行词条行尾 2026-12-05 批注「分隔行只为
 * 生效摘要载体呈现」+ 主控裁定注「读法甲并单源化」）：全日志 `compaction/surface` 事件
 * `data.summarySeq` 的集合——呈现层分隔行判据的**唯一输入**（TUI 重建路 / TUI 直播路 /
 * webui 桥三消费位共调，一事实一归属；channels 与本模块间无 DAG 边——呈现层经宿主
 * 注入取集。TUI 直播路消费位随批 D-② 接线——承载位 `LiveTranscript.appendCompactionSeparator`
 * 已落、编排层包装位未落，现只有重建路与 webui 桥在生产调用）。
 *
 * 载体被一条 compaction/surface 引用 = 五步之四已落账、遮蔽已生效（生效摘要载体）；
 * 孤儿摘要载体（摘要已落而遮蔽指令未落——05 §2.1 成对写序崩溃窗 / 规划缺陷致正门
 * 拒写形）不在集内——存量孤摘要不迁移（05 §4 既定条款），依本判据自然不出分隔行。
 * 纯函数：只读事件 type / data 两位；坏形（data 缺席 / summarySeq 非非负整数）跳过
 * ——判据不因坏形抛错（呈现面 fail-open）。
 */
export function effectiveSummarySeqsOf(events: readonly Pick<SessionEvent, 'type' | 'data'>[]): ReadonlySet<number> {
  const seqs = new Set<number>();
  for (const event of events) {
    if (event.type !== 'compaction/surface') continue;
    const data = event.data as { summarySeq?: unknown } | null;
    const summarySeq = typeof data === 'object' && data !== null ? data.summarySeq : undefined;
    if (typeof summarySeq === 'number' && Number.isInteger(summarySeq) && summarySeq >= 0) seqs.add(summarySeq);
  }
  return seqs;
}

/**
 * 会话事件日志实例（per-session）。三类写入口：
 *  - append：普通追加（七步流水线）；
 *  - appendSynthetic：恢复合成收形（time 复用最后真实事件——确定性标记）；
 *  - appendWithSurfaceOp：装载面改投影历史的唯一正门（边缘纪律五条执法）。
 */
export class SessionLog {
  readonly sessionId: string;
  readonly lineage: SessionLineage | undefined;
  /**
   * 会话工作区锚（登记行 workspaceRoot——03 §10.7 六役定形注）：驱动工厂
   * 每次起会自本活体取锚传入工具装配；undefined = 普通会话（回落栈级缺省）。
   */
  readonly workspaceRoot: string | undefined;
  /** 日志本体（append-only；data 冻结态——外部拿到也改不动） */
  private readonly log: SessionEvent[] = [];
  /** 增量投影状态（FoldState——投影的缓存而非第二事实源，可全量重放对账） */
  private readonly fold = createFoldState();
  private readonly onAppend: (event: SessionEvent) => void;
  private readonly clock: () => number;
  private readonly warn: (message: string) => void;

  constructor(options: SessionLogOptions) {
    this.sessionId = options.sessionId;
    this.lineage = options.lineage;
    // 工作区锚直传（durable 登记行 workspaceRoot 的活体载体——见 options 同名 JSDoc）
    this.workspaceRoot = options.workspaceRoot;
    this.onAppend = options.onAppend ?? (() => undefined);
    this.clock = options.clock ?? (() => Date.now());
    this.warn = options.warn ?? ((message) => console.error(message));
    if (options.seed && options.seed.length > 0) {
      // 种子前缀：重放折叠（投影增量与日志同建）；seq 连续性顺带断言。
      // 遮蔽处置与 appendWithSurfaceOp 增量路同律（第十三役 session-compaction#1）：
      // 重放遇携带 surfaceOp 的事件即 applyOcclusion 回溯摘除——否则经 seed
      // 构造的日志（loadSession 重开 / createSeededSession fork）fold 投影会
      // 重新包含已遮蔽消息（被遮整段原始历史重回模型上下文 + projectedChars
      // 虚高误触阈值），与 deriveMessages 全量路（occludedSeqs 预滤）永久不一致。
      // 区间内事件必先于指令事件重放（正门校验保证 surfaceOp 只引用更早 seq），
      // 故按序摘除与全量预滤等价；重放不重验遮蔽合法性（宽容度与全量路对齐）。
      for (const event of options.seed) {
        if (event.seq !== this.log.length) {
          throw new BaseError(
            'SESSION_SURFACE_OP_INVALID',
            `种子前缀 seq 不连续：期望 ${this.log.length} 实得 ${event.seq}（裸拷贝不走正门）`,
          );
        }
        this.log.push(event);
        stepFold(this.fold, event);
        // 指令事件自身在区间外（载体类型 stepFold 为 no-op）——摘除的是此前
        // 已折入 fold 的被遮消息（messages 摘除 + openAssistant 清理 + chars 回退）
        if (event.surfaceOp) {
          applyOcclusion(this.fold, event.surfaceOp);
        }
      }
    }
  }

  /**
   * append 七步流水线（05 §1.2）：
   * ① 词汇检查（SESSION_UNKNOWN_EVENT_TYPE fail-loud）→ ② 信封注入（seq =
   * log.length / time = clock / ignorable = options 显式值优先、注册表 meta
   * 兜底——见注入位行内注释）→ ③ data 单遍校验 + 快照拷贝 → ④ 预算刀裁腿
   * （60KiB 内容帽 + errorMessage 2KiB 小帽；截断 warn 落账带码名义）→ ⑤ 事件
   * 目录断言（运行测试面——两账当前合一于词汇注册表，07 篇门禁接线时拆静态
   * 目录账，本步留结构位）→ ⑥ 尾部追加 → ⑦ write-behind 入队回调。
   */
  append(type: string, data: unknown, options?: AppendOptions): SessionEvent {
    // ① 词汇检查
    if (!isKnownEventType(type)) {
      throw new BaseError(
        'SESSION_UNKNOWN_EVENT_TYPE',
        `事件类型 ${type} 未注册（词汇注册表单源——先经核心表或 registerEventType）`,
      );
    }
    // ③-a 单遍校验 + 快照拷贝（非法载荷 fail-loud）
    const snapshot = snapshotJsonValue(data, 'data');
    // ④ 预算刀（裁腿产新对象；原 data 不动——纯函数面）
    const budgeted = applyEventBudget(type, snapshot);
    if (budgeted.truncated) {
      this.warn(`[SESSION_EVENT_OVER_BUDGET] ${this.sessionId} seq#${this.log.length} ${type} 超预算截断降级`);
    }
    // ③-b 冻结（裁后终态冻结——「写入后不可变」；步序上冻结在裁后语义等价）
    const frozen = deepFreeze(budgeted.data);
    // ② 信封注入（ignorable 落章：options 显式值优先、词汇注册表 meta 兜底——
    // 03 §4.3「插件注册事件类型必须标 ignorable 语义」（2026-09-05 拍板回写句）
    // + 05 词汇闸对偶——写入时落章，导出→导入 round-trip 闭合。修复前只看
    // options，而 AppendFn 调用链（插件流事件词——如 memory/diff 的
    // MEMORY_DIFF_EVENT_META 已声明 ignorable:true）不传 options：落库行
    // ignorable 恒缺章，JSONL 导出再导入被词汇闸（isKnownEventType=false 且
    // ignorable!==true）整批拒。核心词表 ignorable 零赋值——注册表兜底对
    // 核心事件信封/导出形零变（兜底值 undefined 时不落键）。存量断层（诚实
    // 断层——不做迁移）：存量库行与既有导出件 ignorable 已缺位者回导仍拒，
    // 新写事件起闭合。）
    const ignorable = options?.ignorable ?? getEventTypeMeta(type)?.ignorable;
    const event: SessionEvent = {
      type,
      seq: this.log.length,
      time: options?.time ?? this.clock(),
      data: frozen,
      ...(ignorable !== undefined ? { ignorable } : {}),
      ...(options?.surfaceOp ? { surfaceOp: options.surfaceOp } : {}),
      ...(options?.sourceEventSeqs ? { sourceEventSeqs: [...options.sourceEventSeqs] } : {}),
    };
    // ⑥ 尾部追加 + 投影增量步进
    this.log.push(event);
    stepFold(this.fold, event);
    // ⑦ write-behind 入队
    this.onAppend(event);
    return event;
  }

  /**
   * 恢复合成收形（05 §4）：recoverClosers 产出的草稿经此入口 append——time
   * 复用最后真实事件（确定性标记的合成面）。其余流水线与 append 同（词汇/
   * 校验/冻结——合成物同权入日志）。
   */
  appendSynthetic(draft: SyntheticDraft): SessionEvent {
    return this.append(draft.type, draft.data, { time: draft.time });
  }

  /**
   * 遮蔽指令只读干跑（05 §2.1 五步骨架批注【批 B·②】——start 落账前正门干跑）：
   * 与 appendWithSurfaceOp **同一校验器同一码**——零落账、零投影步进，不过即抛
   * `SESSION_SURFACE_OP_INVALID`（报文与正式落账被拒时逐字相同）。执法点仍是
   * 正式落账——本口是同一校验器的只读调用，不构成第二校验面。
   *
   * 只为通用形载体服务（唯一消费位 = compaction 五步骨架）：干跑信封 = 载体类型
   * `compaction/surface` + 与正式信封逐字相同的 `surfaceOp` + 溯源 = 区间全列
   * （正式信封的摘要 seq 未分配前形——校验器对溯源列只有「覆盖区间」与「只引用
   * 更早 seq」两条判据，data 位通用形不读；结论与正式落账恒等，前提是两者之间
   * 日志只增不改）。传 `llm/retry` 会走 retry 形分支——只读无害，但不是本口的
   * 设计用法。
   */
  dryRunSurfaceOp(type: string, data: unknown, surfaceOp: SurfaceOp, sourceEventSeqs?: readonly number[]): void {
    this.validateSurfaceOp(type, data, surfaceOp, sourceEventSeqs);
  }

  /**
   * 装载面改投影历史的唯一正门（05 §2.1 appendWithSurfaceOp / §2.4 retry 形）：
   * 与 compaction 内部同一校验同一码（SESSION_SURFACE_OP_INVALID）——不是绕道口。
   * 两形在载体上分流（05 §2.4 retry 区间合法规约）：载体 = `llm/retry` 走
   * retry 形分支（三判据换轨——起点=失败 assistant〔stopReason error 或
   * length——批 C·③ 扩认〕/ call 尸体豁免 / 尾=高水位+含 turn/end）；其余载体
   * 走通用形。共用前置四条两形同执法
   * （成对写序由调用方编排——compaction 五步骨架）：
   *  - 区间合法 + 溯源完整（sourceEventSeqs 覆盖区间全部 seq 且只引用更早 seq）；
   *  - 不遮带 surfaceOp 的事件（防嵌套遮蔽）；
   *  - 同一位置不二次遮蔽（与既有遮蔽区间不相交）；
   * 通用形另执法两条：
   *  - 不遮进行中 turn（tool 配对完整性表检查——区间内每个 call 的配对 result
   *    也在区间内、反之亦然；无对可切、放行）；
   *  - 区间起点对齐 turn 边界（start = 0 / 首条为 turn/start / 紧接上次遮蔽终点 /
   *    紧随上一压缩块的闭段事件 / 结构尾之后的 turn 单元首位 / 压缩块首〔前件 = 非
   *    turn 体尾内携 surfaceOp 的事件〕——六形详见校验器）。
   */
  appendWithSurfaceOp(
    type: string,
    data: unknown,
    surfaceOp: SurfaceOp,
    sourceEventSeqs?: readonly number[],
  ): SessionEvent {
    this.validateSurfaceOp(type, data, surfaceOp, sourceEventSeqs);
    const event = this.append(type, data, { surfaceOp, sourceEventSeqs });
    // 增量遮蔽摘除（chars 减法腿）——指令事件自身在区间外（半开区间语义，
    // 「遮蔽者不可被自己遮蔽」由不遮带 surfaceOp 事件条保证）
    applyOcclusion(this.fold, surfaceOp);
    return event;
  }

  /**
   * 遮蔽指令校验（边缘纪律执法——appendWithSurfaceOp 与 compaction 内部共用）。
   * 两形分流（05 §2.4）：载体 `llm/retry` 走 retry 形（三判据换轨，通用形
   * 的起点对齐与 call 侧配对两判据对其豁免；起点认 stopReason error / length
   * ——批 C·③ length 终值进判桶的必要配套）；其余载体走通用形。共用前置
   * 四条（区间合法 / 溯源完整 / 防嵌套 / 不二次遮蔽）在分流前同执法。
   */
  private validateSurfaceOp(
    type: string,
    data: unknown,
    op: SurfaceOp,
    sourceEventSeqs: readonly number[] | undefined,
  ): void {
    if (!(
      Number.isInteger(op.start) &&
      Number.isInteger(op.end) &&
      op.start >= 0 &&
      op.start <= op.end &&
      op.end < this.log.length
    )) {
      throw new BaseError(
        'SESSION_SURFACE_OP_INVALID',
        `遮蔽区间非法：[${op.start},${op.end}]（当前日志长度 ${this.log.length}）`,
      );
    }
    // 溯源完整：sourceEventSeqs 须覆盖 [start,end] 全部 seq，且只能引用更早 seq
    const nextSeq = this.log.length;
    const required = new Set<number>();
    for (let seq = op.start; seq <= op.end; seq++) required.add(seq);
    for (const seq of sourceEventSeqs ?? []) {
      if (!(Number.isInteger(seq) && seq >= 0 && seq < nextSeq)) {
        throw new BaseError('SESSION_SURFACE_OP_INVALID', `溯源引用了非法 seq：${seq}（须为 0..${nextSeq - 1}）`);
      }
      required.delete(seq);
    }
    if (required.size > 0) {
      throw new BaseError(
        'SESSION_SURFACE_OP_INVALID',
        `溯源不完整：sourceEventSeqs 未覆盖被遮蔽区间 seq ${[...required].sort((a, b) => a - b).join(', ')}`,
      );
    }
    // 防嵌套 + 不二次遮蔽：区间内事件不得携带 surfaceOp，且与既有遮蔽区间不相交
    const occluded = new Set<number>();
    for (const event of this.log) {
      if (event.surfaceOp) {
        for (let seq = event.surfaceOp.start; seq <= event.surfaceOp.end; seq++) occluded.add(seq);
      }
    }
    for (let seq = op.start; seq <= op.end; seq++) {
      if (occluded.has(seq)) {
        throw new BaseError('SESSION_SURFACE_OP_INVALID', `seq ${seq} 已被遮蔽（不二次遮蔽/不嵌套遮蔽）`);
      }
      if (this.log[seq]!.surfaceOp) {
        throw new BaseError('SESSION_SURFACE_OP_INVALID', `seq ${seq} 自身携带 surfaceOp（遮蔽者不可被遮蔽——防嵌套）`);
      }
    }
    // tool 配对位置表（两形的配对执法共用）：按 toolCallId 建 call/result
    // 全日志位置表
    const callAt = new Map<string, number>();
    const resultAt = new Map<string, number>();
    for (let i = 0; i < this.log.length; i++) {
      const data = this.log[i]!.data as { toolCallId?: unknown } | null;
      const id = data && typeof data === 'object' && typeof data.toolCallId === 'string' ? data.toolCallId : undefined;
      if (id === undefined) continue;
      if (this.log[i]!.type === 'tool/call') callAt.set(id, i);
      else if (this.log[i]!.type === 'tool/result') resultAt.set(id, i);
    }
    const inRange = (seq: number) => seq >= op.start && seq <= op.end;

    // —— retry 形分支（05 §2.4 retry 区间合法规约：载体限定 llm/retry，三判据换轨）——
    if (type === 'llm/retry') {
      // 相位限定：surfaceOp 只许 phase=scheduled 携带（aborted/exhausted 是
      // 事后事实事件，不携遮蔽指令）
      const phase = (data as { phase?: unknown } | null)?.phase;
      if (phase !== 'scheduled') {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `llm/retry 携带 surfaceOp 须 phase=scheduled（当前 ${String(phase)}）`,
        );
      }
      // 起点判据：区间首条为 stopReason ∈ {error, length} 的 assistant/message——失败
      // turn 的尸体起点不是 turn 边界（通用形起点对齐对本形豁免）。length 一值随
      // 批 C·③ 扩认（05 §2.4「起点判据」2026-12-05 批注——length 终值进判桶后，判
      // overflow 的截断填满形同样走「遮蔽失败尾 → 压缩 → 续入」，其失败尾遮蔽的起点
      // 是 stopReason=length 的 assistant/message；本扩认是该批的必要配套、不可拆
      // ——不扩则溢出腿的失败尾遮蔽被正门拒、驱动抛错）。射界仅此一值：配对尸体
      // 豁免（call 侧单向）、尾 = 高水位、区间含 turn/end 三判据与载体限定不变；
      // 非 overflow 的 length 终值不进重试编舞（04 §3.5 主控裁定注读法甲），不会有
      // 其它路以 length 消息起遮蔽
      const first = this.log[op.start]!;
      const firstData = first.data as { stopReason?: unknown } | null;
      if (
        first.type !== 'assistant/message' ||
        (firstData?.stopReason !== 'error' && firstData?.stopReason !== 'length')
      ) {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `retry 遮蔽区间起点须为 stopReason=error 或 length 的 assistant/message（seq ${op.start} 是 ${first.type}）`,
        );
      }
      // 尾=高水位：区间尾为追加时点日志末条 seq——盖住失败 turn 一切残余
      // （伴生尸体与垫底的 turn/end、零笔 llm/usage）
      if (op.end !== this.log.length - 1) {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `retry 遮蔽区间尾须为日志高水位 ${this.log.length - 1}（当前 ${op.end}）`,
        );
      }
      // 区间含 turn/end：未结算 turn 不可遮（turn 已收形是重试判定的前置）
      let settled = false;
      for (let seq = op.start; seq <= op.end; seq++) {
        if (this.log[seq]!.type === 'turn/end') {
          settled = true;
          break;
        }
      }
      if (!settled) {
        throw new BaseError('SESSION_SURFACE_OP_INVALID', 'retry 遮蔽区间内未含 turn/end（未结算 turn 不可遮）');
      }
      // 配对执法（单向）：result 侧照旧——区间内 result 的配对 call 不得在
      // 区间外（起点不得切在配对中间）；call 侧豁免——区间内未配对 tool/call
      // 是流中断尸体，恰是要盖住的对象
      for (const [id, resultSeq] of resultAt) {
        const callSeq = callAt.get(id);
        if (inRange(resultSeq) && callSeq !== undefined && !inRange(callSeq)) {
          throw new BaseError(
            'SESSION_SURFACE_OP_INVALID',
            `tool 配对被切断：result@${resultSeq}（${id}）的 call@${callSeq} 在区间外`,
          );
        }
      }
      return;
    }

    // —— 通用形：tool 配对完整性（不遮进行中 turn——切点永不落在配对中间）——
    // 区间内每个 call 的配对 result 必在区间内、区间内每个 result 的配对
    // call 必在区间内
    for (const [id, callSeq] of callAt) {
      const resultSeq = resultAt.get(id);
      if (inRange(callSeq) && resultSeq !== undefined && !inRange(resultSeq)) {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `tool 配对被切断：call@${callSeq}（${id}）的 result@${resultSeq} 在区间外`,
        );
      }
    }
    for (const [id, resultSeq] of resultAt) {
      const callSeq = callAt.get(id);
      if (inRange(resultSeq) && callSeq !== undefined && !inRange(callSeq)) {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `tool 配对被切断：result@${resultSeq}（${id}）的 call@${callSeq} 在区间外`,
        );
      }
    }
    // 区间起点对齐 turn 单元边界：start = 0 / 首条为 turn/start（合成形）/
    // start-1 为 turn/end（真实 driver 形——提交先落 user/message 后起 turn，
    // 紧随闭合 turn 的切点即次 turn 单元首位；U4-3 装配批集成勘正——原两形
    // 在真实日志形下永假致阈值路不可落账）/ 紧接上次遮蔽终点（连续压缩切点
    // ——判据是既存遮蔽区间终点恰为 start-1，全日志扫描；prev 事件自身携带
    // surfaceOp 的旧判据是死码：被遮蔽节点永不带遮蔽）/ 第四形「紧随上一压缩
    // 块的闭段事件」（2026-12-05——05 §2.1 边缘纪律段批注：start-1 为
    // compaction/end、start-2 为携信封的 compaction/surface。H1 形〔上一段终点 =
    // 前次摘要载体 seq〕之后块的 surface / end 两件结构事件紧贴遮蔽终点之后，
    // 起点推进越过两件落到块后首个事件——修前三形皆不满足、连续压缩第三段起
    // 每触必拒。判据只认块尾两件：孤儿闭段对〔vetoed / failed 的两件形〕与其前
    // 无遮蔽指令的 end 不设第四形）/ 第五形「结构尾之后的 turn 单元首位」
    // （2026-12-05——同段第五形批注：start 位是 turn 单元首位〔user/message
    // （source 非 compaction）或 turn/start〕，且自其前最近一条 turn/end 到
    // start−1 之间只有非 turn 体事件〔isInterTurnEvent——turn 体事件集的补集〕。溢出腿在 retry 载体
    // 〔携信封的 llm/retry〕与续入轮之间写入零笔 llm/usage 与自救块 / 失败闭段对
    // / llm/retry{exhausted}——起点落到其后的 turn 单元首位时前三形皆不满足
    // 〔前一位不是 turn/end〕；第四形是其特例。闭集外事件夹在其间 = 不设本形）
    if (op.start !== 0) {
      const first = this.log[op.start]!;
      const afterTurnEnd = this.log[op.start - 1]?.type === 'turn/end';
      const afterOcclusion = this.log.some((event) => event.surfaceOp?.end === op.start - 1);
      const afterCompactionBlock =
        this.log[op.start - 1]?.type === 'compaction/end' &&
        this.log[op.start - 2]?.type === 'compaction/surface' &&
        this.log[op.start - 2]?.surfaceOp !== undefined;
      const afterInterTurnTail = this.landsOnUserHeadAfterInterTurnTail(op.start);
      // 第六形「压缩块首」（05 §2.1 边缘纪律「遮蔽区间起点对齐 turn 边界」行尾 2026-12-06
      // 规范先行批注〔批 E 续接完整性律：多区间单块压缩〕——定读句）：start 位事件 =
      // compaction/start、start + 1 = 该块 source:'compaction' 载体、自前最近 turn/end
      // 到 start − 1 只有非 turn 体事件且其中含携 surfaceOp 的事件、区间终点 = 载体 seq
      // ——判据见 landsOnCompactionBlockHead。溢出自救块恒紧随 retry 载体写入、背靠背块
      // 紧随上一压缩块结构尾写入——修前其载体落在孔内常驻投影，正门对块首区间的判词
      // 是「区间起点未对齐 turn 边界」；其余五形零变、零新增判据面（块无载体的闭段对
      // 不成段——其事件可作区间内零投影事件被覆盖）
      const compactionBlockHead = this.landsOnCompactionBlockHead(op.start, op.end);
      if (
        first.type !== 'turn/start' &&
        !afterTurnEnd &&
        !afterOcclusion &&
        !afterCompactionBlock &&
        !afterInterTurnTail &&
        !compactionBlockHead
      ) {
        throw new BaseError(
          'SESSION_SURFACE_OP_INVALID',
          `区间起点 ${op.start} 未对齐 turn 边界（首条 ${first.type}；须 start=0 / turn/start / 紧随 turn/end / 紧接上次遮蔽终点 / 紧随上一压缩块的闭段事件 / 非 turn 体事件尾之后的 turn 单元首位 / 压缩块首〔前件为携 surfaceOp 的事件〕）`,
        );
      }
    }
  }

  /**
   * 起点对齐律第六形「压缩块首」判定（05 §2.1 边缘纪律段 2026-12-06 规范先行批注——
   * 与压缩区间规划的块首落位〔compaction 规划面 compactionBlockHeadAt〕同判据）：
   * start 位事件是 `compaction/start`、紧随其后（start + 1）是 `source:'compaction'`
   * 摘要载体（写入序恒两事件），自其前最近一条 `turn/end` 到 start − 1 之间只有非
   * turn 体事件且**其中含携 surfaceOp 的事件**（倒扫先遇 turn 体事件即不成立；其前
   * 无 turn/end = 不设本形），且区间恰为块首两事件〔start, 载体〕。
   *
   * 前件 = 事件自身携 surfaceOp：携信封的 `llm/retry`（溢出自救块恒是）、上一压缩块
   * 的 `compaction/surface`（背靠背块——两块之间零 turn 体事件、只夹摘要调用的
   * `llm/usage`）、或插件经通用形写的遮蔽（有利——其后的宿主块首成段）。前件标记取
   * 「事件自身携 surfaceOp」而非「compaction/end」：后者会把无 surface 的孤儿闭段对
   * （vetoed / failed）的 end 也算前件——与第四形「其前无遮蔽指令的 end 不设」同读。
   *
   * 区间终点 = 载体 seq：块首区间只遮 start 与载体两事件。有 surface 的块其 surface
   * 恒在载体后一位、防嵌套条本已禁含；终点钉载体 seq 把无 surface 的孤儿闭段形的
   * `compaction/end` 同收在区间外——恢复协议的压缩对计数不预滤遮蔽（遍历全部事件），
   * end 事件留在孔内原样可见、start / end 成对计数不破。
   */
  private landsOnCompactionBlockHead(start: number, end: number): boolean {
    const head = this.log[start]!;
    if (head.type !== 'compaction/start') return false;
    const carrier = this.log[start + 1];
    if (carrier === undefined || !isSummaryCarrierEvent(carrier)) return false;
    if (end !== carrier.seq) return false; // 块首区间 = [start, 载体]——不越结构尾、不只遮 start
    let sawOccluder = false;
    for (let i = start - 1; i >= 0; i--) {
      const event = this.log[i]!;
      if (event.type === 'turn/end') return sawOccluder;
      if (!isInterTurnEvent(event)) return false;
      if (event.surfaceOp !== undefined) sawOccluder = true; // 携信封的 llm/retry / 上一压缩块的 compaction/surface / 插件通用形遮蔽
    }
    return false; // 其前无 turn/end = 不设本形
  }

  /**
   * 起点对齐律第五形判定（05 §2.1 边缘纪律段 2026-12-05 第五形批注「非 turn 体事件」
   * 勘正）：start 位是 turn 单元首位的 `user/message`（source 非 compaction——摘要
   * 载体虽是 user/message 但不是 turn 体），且自其前最近一条 `turn/end` 到 start − 1
   * 之间只有非 turn 体事件。倒扫遇 turn/end 即成立；先遇 turn 体事件即不成立；倒扫
   * 到日志起点仍无 turn/end = 不设本形。规范句的另一首位形 `turn/start` 由第一形
   * （首条为 turn/start）直接放行，不在本判定内重复。
   */
  private landsOnUserHeadAfterInterTurnTail(start: number): boolean {
    const first = this.log[start]!;
    if (first.type !== 'user/message') return false;
    const firstData = first.data as { source?: unknown } | null;
    if (typeof firstData === 'object' && firstData !== null && firstData.source === 'compaction') return false;
    for (let i = start - 1; i >= 0; i--) {
      const event = this.log[i]!;
      if (event.type === 'turn/end') return true;
      if (!isInterTurnEvent(event)) return false;
    }
    return false;
  }

  /** 日志只读视图（外部不可 push——冻结数组视图语义由约定 + append-only 纪律保） */
  events(): readonly SessionEvent[] {
    return this.log;
  }

  /** 按类型过滤读（含 fromSeq 窗口参数）——插件只读面 ctx.sessions 的底层原语（05 §3.2） */
  eventsOfType(type: string, opts?: { fromSeq?: number }): readonly SessionEvent[] {
    const from = opts?.fromSeq ?? 0;
    return this.log.filter((event) => event.type === type && event.seq >= from);
  }

  /**
   * 最后一条完整 turn 边界的 seq（05 §3.2——「进行中 turn」判定的单源：工具
   * 配对、遮蔽边界、fork 边界共用）。词级过滤下标不得冒充位置——返回值必是
   * 真实事件 seq；无闭合 turn 返回 -1。
   */
  lastClosedBoundary(): number {
    for (let i = this.log.length - 1; i >= 0; i--) {
      if (this.log[i]!.type === 'turn/end') return this.log[i]!.seq;
    }
    return -1;
  }

  /** 投影快照（活缓冲折入拷贝尾——调用方可安全持有的独立数组） */
  projection(): ProjectedMessage[] {
    return snapshotProjection(this.fold);
  }

  /**
   * 投影字符数——单尺（逐消息紧凑 JSON 的 UTF-16 长度和；审计面读出：区间字符量 /
   * CCR 标记行「N 字符」与之同尺）。批 C·④ 起阈值兜底换算改走下方双道读面，本尺
   * 语义不动（持久化兼容——标记行格式串不改）。
   */
  projectedChars(): number {
    return this.fold.chars;
  }

  /**
   * 投影字符双道读面（批 C·④——05 §3.1 批注：汉字字符数 / 其余字符数，码点制）
   * ——阈值兜底判据的换算源（compaction 策略面 `ceil(汉字 × 0.6 + 其余 / 4)`）。
   * 与 projectedChars 同一可加律（append 加、遮蔽减），增量与全量重算一致。
   */
  projectedCharCounts(): ProjectedCharCounts {
    return projectedCharCountsOf(this.fold);
  }

  /** 事件类型元信息查询透传（诊断面——类别/归属消费） */
  metaOf(type: string) {
    return getEventTypeMeta(type);
  }
}
