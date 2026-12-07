/**
 * obs — 会话维视图服务（03 §10.8 会话维扩展——e-2 观测腿落码批）。
 *
 * 纯派生读面：零自管库零状态（与 rollup ObsService 分立——会话维不是
 * 度量聚合是原档读取 + 推导），一切数据经 deps 三窄面注入。
 *
 * **粗状态推导单源**（03 §10.8——e-2 定形注：append-only 流自尾回扫推导，无锁无心跳无
 * 中心注册；u-1 定形注 paused 第四值〔u-3 落码〕；obs-b 例外注行尾 2026-12-06 批注④
 * 「状态由状态决定词定档」——取代「尾条类型映射 + 审计词例外」列举）：
 *  (1) 尾条是**上下文无关的状态决定词** → 直接定档、免回扫（恰 1 读）：仅回合内词
 *      （`turn/start`、`request/header`、`assistant/message`、`tool/call`、`todo/write`——必位于
 *      开 turn 内）→ `running`；`turn/end` → `idle`（回合闭合——reason 全值归 idle，粗状态不分
 *      终态细分档）；`session/end-seed`（分叉种子尾——子会话从未起跑，无论种子前缀末态）→
 *      `idle`；`session/paused` → `paused`（预算停靠——04 §5 定形注②；恢复不设对称词：唤醒消息
 *      〔user/message source=budget-extended〕落账尾条翻位即恢复 running）；`user/message`（非载体）
 *      → `running`；`approval/asked`（尾条即它——其 decided 尚未落账）→ `waiting-approval`；
 *      `llm/retry{scheduled}`（窗未闭）→ `running`；
 *  (2) 否则自尾**分段回扫**（段长 96、防御帽 2,048 条中性事件、每段读对 seq 区间精确、每段读出后
 *      先按 seq 升序排序再回溯——见 scanBackForState）越过**中性事件** = 一切非状态决定词：审计事件
 *      （`llm/usage`、`compaction/*`、摘要载体、`llm/retry` 终相）、闲态宿主词与其余一切非 turn 体词
 *      （按「非 turn 体事件 − 状态词」取，状态词 = `session/paused`、非载体 `user/message`、
 *      `session/end-seed`〔`llm/retry` 另按上下文行读法〕——未列读法的词缺省中性；词表新增非 turn 体
 *      词自动中性，新增 turn 体词时核心词表行为对拍锁即红、须先在规范补其读法）、`approval/decided`
 *      （收口位结算词——记 approvalId 供配对，缺 / 坏 id 时 asked 按未配对）、已配对的 `approval/asked`、
 *      已闭窗的 `llm/retry{scheduled}`（回扫途中见过终相）、自定义词、`tool/result` 与 `gate/decision`
 *      （除 `approval/decided` 外唯二能落在 `turn/end` 之后的回合体词——恢复合成的占位
 *      `tool/result`、管道守门段的决策）；回扫途中遇仅回合内词即定 `running`（不为找 `turn/start`
 *      回扫到帽）。未识别的 `llm/retry` 相位读法同 `scheduled`（前向兼容、缺省视为在飞）；
 *  (3) **窗尽**（至日志起点或达帽）：回扫途中越过 `tool/result` → `running` 兜底（收尾词居尾的
 *      形——审批对与守门决策是 log-only 词、不证回合在飞，不计入）；否则 `idle` 兜底；
 *  - 零事件会话 → `idle`（回合未开）。
 * 推导消费 durable 流：write-behind 滞后窗内粗状态偏旧（保守方向——显示 idle 实际刚起跑），
 * 无锁无心跳的代价，如实注记。
 *
 * **树内判定单源**（03 §10.8 可见性分轴——e-2 定形注）：sessions.parent_id
 * 链（05 §9）自目标逐跳上溯（帽深 64 防环防长链）至无父行 = 根；同根即
 * 同树（self 同 id 特例天然含）；origin 五值不分判（fork/import/
 * delegation/trigger 的 parent_id 同链同律）；行缺席/链断/超帽 = 不可判
 * = 跨树（fail-closed——「不可判 = 跨树」既有句细则兑现）。
 *
 * **model 列单源**：最后一条 `request/header` 事件的 config.model（请求
 * 信封快照——wiring.noteRequest 写点）；防御读取缺席 undefined。尾读道（65 轮件 F）：persist 查询面恒升序
 *   无倒序原语，头取（前 HEADER_SCAN_LIMIT 条 header）在超帽长会话冻结
 *   旧值——真·最后一条落头窗外；改 seq 域二分定位全程精确（见 lastModel 注）。
 */
import type { SessionEvent } from '../../src/contracts/index.js';
import { sessionDisplayTitleOf } from '../../src/persist/index.js';
import type {
  ObsLiveSessionInfo,
  ObsSessionRow,
  SessionLiveState,
  SessionSelfStatus,
  SessionSummaryRow,
  SessionTailItem,
  SessionTailWindow,
  SessionTraceReport,
  SessionView,
  SessionViewDeps,
} from './types.js';

/** 树判定上溯帽深（防环/防长链——超帽 = 不可判 = 跨树 fail-closed） */
const LINEAGE_MAX_DEPTH = 64;

/** session_list 进程内清单帽（装配侧投影帽之外的服务侧二道帽） */
const LIST_CAP = 100;

/** session_read 尾窗缺省条数与硬帽（03 §10.8 e-2 定形注） */
const TAIL_LIMIT_DEFAULT = 50;
const TAIL_LIMIT_MAX = 200;

/** session_trace 尾窗定值（「当前进行态」固定窗——无参数面） */
const TRACE_WINDOW = 20;

/**
 * 粗状态回扫段长（03 §10.8 obs-b 例外注行尾批注②）：不改变粗状态的中性事件（run 收场后的后台任务
 * 审计面：压缩块结构事件、计量笔）居尾时自尾分段回扫至最近一条状态决定词。不设固定窗，
 * **自尾分段回扫**——段长 96、逐段向前、至日志起点止（钉到日志起点的末段段长收为余量）。定窗的
 * 漏判形：run 桥接的计量笔扇出（每条带计量的 assistant/message 结算后转抄一笔 llm/usage）+ 摘要
 * 计量笔 + 64 条 surface 的块共 96 条审计事件即把其前的 session/paused 挤出窗、误落兜底 idle。
 * 单段 96 ≥ 单块事件上界 67 加余量——典型尾一段即到位，读耗与定窗相同。
 */
const STATE_SCAN_SEGMENT = 96;

/**
 * 粗状态回扫防御帽（条）：自尾回扫累计读到的中性事件数达帽即止——超出按窗尽处置（回扫途中
 * 越过 tool/result → running 兜底；否则 idle 兜底）。≈ 三十个满块——审计尾超帽（如单 run 桥接笔
 * > 1,980 的停靠形）仍落窗尽处置，人工道 /goal wake、外部活动重触发兜底；真实流的中性尾远小于帽。
 */
const STATE_SCAN_LIMIT = 2_048;

/**
 * 仅回合内词（03 §10.8 obs-b 例外注行尾批注④(1)）：只可能落在开 turn 内的回合体词——durable 写位
 * 全在 turn/start 与 turn/end 之间（wiring.ts：request/header = 请求前快照、assistant/message =
 * 消息级终值、tool/call 随 assistant 落账；todo/write = todo 工具执行位）。居尾 → running 免回扫；
 * 回扫途中遇之亦即定 running（其所在 turn 自该词至尾无 turn/end = 尾时仍开——与续扫到 turn/start
 * 或达帽同值：长回合在飞不为找 turn/start 回扫到帽）。
 */
const IN_TURN_ONLY_TYPES: ReadonlySet<string> = new Set([
  'turn/start',
  'request/header',
  'assistant/message',
  'tool/call',
  'todo/write',
]);

/**
 * 摘要载体（回扫越过——03 §10.8 obs-b 例外注行尾批注①）：`user/message` source=compaction
 * ——压缩块结构第二件，写位紧随 compaction/start；非压缩族词，不越过则回扫止于载体、真块居尾
 * 恒误报 running。非载体的 user/message 是状态决定词（running）。
 */
function isSummaryCarrier(event: SessionEvent): boolean {
  if (event.type !== 'user/message') return false;
  const data = event.data as { source?: unknown } | null;
  return data !== null && typeof data === 'object' && data.source === 'compaction';
}

/**
 * `llm/retry` 终相判定（03 §10.8 obs-b 例外注行尾批注④(i)——phase ∈ {aborted, exhausted}）：达帽放弃 / 退避中
 * 被取消 / 钩子 stop / 溢出自救未成 / 刷新后再 401 的事后事实——落账位在失败尝试的 turn/end
 * 之后、runTurns 各腿的 break 位之前；其后同一 run 内不再续跑（零 turn/start / assistant /
 * tool 事件），仅 run 收口位的结算词 approval/decided 可随 settleApprovals 落在其后。
 * `scheduled` 相是退避窗在飞的开窗词——不属本判定（窗未闭 = 状态决定词 running；已闭窗 = 中性）。
 */
function isTerminalRetry(event: SessionEvent): boolean {
  if (event.type !== 'llm/retry') return false;
  const data = event.data as { phase?: unknown } | null;
  return data !== null && typeof data === 'object' && (data.phase === 'aborted' || data.phase === 'exhausted');
}

/** 审批对关联键防御读取（坏形 undefined——配对判据失效时 asked 按未配对处置） */
function approvalIdOf(event: SessionEvent): string | undefined {
  const data = event.data as { approvalId?: unknown } | null;
  const approvalId = data !== null && typeof data === 'object' ? data.approvalId : undefined;
  return typeof approvalId === 'string' ? approvalId : undefined;
}

/** 呈现摘要文本截断帽（单行 200 字符——模型消费面有界） */
const SUMMARY_MAX_CHARS = 200;

/** request/header 尾查防御帽（坏 model 向下续搜的逐条验坏上限——对齐旧头窗帽量） */
const HEADER_SCAN_LIMIT = 100;

/** createSessionView 工厂（装载面/测试唯一入口） */
export function createSessionView(deps: SessionViewDeps): SessionView {
  const workspaceRoot = deps.workspaceRoot ?? (() => undefined);

  /**
   * 自尾分段回扫至最近一条状态决定词（03 §10.8 obs-b 例外注行尾批注②④）：每段取
   * [segmentTop − 段长 + 1, segmentTop]（升序窄读：fromSeq + toSeq + limit——段读对 seq 区间精确、
   * 不依赖 time 序），**段内先按 seq 升序排序**再自段尾回溯，逐词判档（step）：状态决定词即返；
   * 中性词越过并就地更新上下文。整段皆中性则向前再取一段，至日志起点或防御帽止 = 窗尽
   * （回扫途中越过回合体载荷词 tool/result → running 兜底；否则 idle 兜底）。末段取
   * min(段长, 帽 − 已读) 条——帽是精确的累计中性事件数。
   *
   * 段内序无关：store 段内按 `ORDER BY time, session_id, seq` 返回（src/persist/store.ts queryEvents），
   * 自返回数组尾端回溯则上下文旗（审批配对 / 重试闭窗）对段内 time 序敏感——时钟回拨落在两相之间
   * （asked↔decided、scheduled↔终相、停靠词↔唤醒词 / 回合体）时先撞见回拨词，读数落保守档（修前
   * 症状：回合内审批对读 waiting-approval、退避中被打断读 running、停靠后被唤醒读 paused、停靠词被
   * 回拨词挤到后位读 running）。段读（闭区间 + limit = 区间宽）取回的是区间内全部行，只差次序——
   * 排序后段读与段内序皆不依赖 time。
   *
   * 坏行注：坏 data 行被读面跳过（warn 留痕）——不影响段衔接（衔接位由 seq 定、不由返回行数定）；
   * 整段皆坏行时读面给空亦续接前段；坏行恰为态词时读到更早态词（数据损坏面、一切读面既有）。
   *
   * 上下文判据（同一词随上下文读法不同）：
   *  - 已闭重试窗：`llm/retry{scheduled}` 单独居尾是退避窗在飞（状态决定词 running）；但自起点
   *    回扫至今**见过终相**（aborted / exhausted）时它就是那次已闭窗的开窗词——真栈落账序
   *    `turn/end → scheduled → aborted`（退避中被取消：occludeFailedTail 先落 scheduled、break 位后
   *    落 aborted）与溢出腿 failed 形 `scheduled → [自救块审计词] → exhausted` 两形都靠这一笔落到
   *    turn/end。判定不跨 run：每次回扫自清旗；
   *  - 审批配对：`approval/asked` 未配对是状态决定词（waiting-approval）；其后（回扫途中）见过同
   *    approvalId 的 `approval/decided` 即已配对 → 中性（两问一决形：未决者仍 waiting-approval）。
   *
   * @param tail 尾条（已过免回扫快路——非上下文无关的决定词，见 tailFastState）；回扫自尾条自身起
   */
  const scanBackForState = (sessionId: string, tail: SessionEvent): SessionLiveState => {
    let retryWindowClosed = false; // 自起点回扫至今见过 llm/retry 终相
    const settledAsks = new Set<string>(); // 回扫途中已决的 approvalId
    let sawTurnPayload = false; // 回扫途中越过回合体载荷词 tool/result（窗尽兜底判据——见文末）
    /** 单词判档：非 undefined = 状态决定词（定档返出）；undefined = 中性（越过，上下文就地更新） */
    const step = (event: SessionEvent): SessionLiveState | undefined => {
      if (IN_TURN_ONLY_TYPES.has(event.type)) return 'running';
      switch (event.type) {
        case 'turn/end':
          return 'idle';
        case 'session/end-seed':
          return 'idle'; // 分叉种子边界——子会话从未起跑；不继承种子前缀的末态
        case 'session/paused':
          return 'paused';
        case 'user/message':
          return isSummaryCarrier(event) ? undefined : 'running'; // 摘要载体中性；非载体 = 状态决定词
        case 'approval/asked': {
          const approvalId = approvalIdOf(event);
          return approvalId !== undefined && settledAsks.has(approvalId) ? undefined : 'waiting-approval';
        }
        case 'approval/decided': {
          // run 收口位结算词——中性；记 approvalId 供配对
          const approvalId = approvalIdOf(event);
          if (approvalId !== undefined) settledAsks.add(approvalId);
          return undefined;
        }
        case 'tool/result':
          sawTurnPayload = true; // 回合体载荷词——中性（所在 turn 定档）；留作窗尽兜底判据
          return undefined;
        case 'gate/decision':
          return undefined; // log-only 守门决策——中性（turn 闭合后的收口位收尾词同此）；不证回合在飞
        case 'llm/retry':
          if (isTerminalRetry(event)) {
            retryWindowClosed = true; // 终相 = 中性——越过并记旗
            return undefined;
          }
          return retryWindowClosed ? undefined : 'running'; // 已闭窗的开窗词中性；窗未闭 = 退避在飞
        default:
          return undefined; // 其余一切非 turn 体词（审计词 / 闲态宿主词 / 自定义词）——中性
      }
    };
    let examined = 0;
    let segmentTop = tail.seq;
    while (segmentTop >= 0 && examined < STATE_SCAN_LIMIT) {
      // 钉到日志起点的末段按实际行数取（不重读、examined 不多计）；帽按累计中性事件数精确
      const size = Math.min(STATE_SCAN_SEGMENT, STATE_SCAN_LIMIT - examined, segmentTop + 1);
      const fromSeq = Math.max(0, segmentTop - size + 1);
      // 段读对 seq 区间精确：store 按 time 排序，fromSeq + limit 形在时钟回拨时会把段首行挤出 LIMIT
      // ——闭区间上界钉住
      const window = deps.events.queryEvents({ sessionId, fromSeq, toSeq: segmentTop, limit: size });
      // 读面给空（该段行皆坏——坏行跳过）：衔接位由 seq 定、不由返回行数定——续接前段，不按窗尽处置
      // 段内按 seq 升序（段内序不依赖 time；拷贝后排序，不改读面返回数组）
      const ordered = window.events.length > 1 ? [...window.events].sort((a, b) => a.seq - b.seq) : window.events;
      for (let i = ordered.length - 1; i >= 0; i -= 1) {
        const event = ordered[i]!;
        if (event.seq > segmentTop) continue; // 读面多给（防御）
        const state = step(event);
        if (state !== undefined) return state;
      }
      examined += window.events.length;
      segmentTop = fromSeq - 1;
    }
    // 窗尽兜底：回扫途中越过 tool/result（回合体载荷词——仅回合内词遇之即返，故它是窗尽前唯一可能
    // 越过的载荷词）= 长回合在飞、尾条是回合内落的中性词 → running；否则（只越过审计词 / 闲态宿主词 /
    // 审批对 / 守门决策——log-only 词不证回合在飞）→ idle（与「窗内全中性 → idle 兜底」同律）
    return sawTurnPayload ? 'running' : 'idle';
  };

  /**
   * 尾条位免回扫快路（恰 1 读——03 §10.8 obs-b 例外注行尾批注④(1)：无此快路则一问一答收场形由 1 读
   * 涨到 2 读）：尾条自身即上下文无关的状态决定词——仅回合内词 / turn/end / session/end-seed /
   * session/paused / 非载体 user/message / approval/asked（尾条即最新一问，其后无 decided 可配对）/
   * 窗未闭的 llm/retry（其后无终相）。返回 undefined = 尾条是中性词或上下文相关词（审计词 / 闲态
   * 宿主词 / 自定义词 / approval/decided / tool/result / gate/decision / 重试终相 / 摘要载体）→ 须回扫。
   */
  const tailFastState = (tail: SessionEvent): SessionLiveState | undefined => {
    if (IN_TURN_ONLY_TYPES.has(tail.type)) return 'running';
    switch (tail.type) {
      case 'turn/end':
        return 'idle';
      case 'session/end-seed':
        return 'idle';
      case 'session/paused':
        return 'paused';
      case 'user/message':
        return isSummaryCarrier(tail) ? undefined : 'running';
      case 'approval/asked':
        return 'waiting-approval';
      case 'llm/retry':
        return isTerminalRetry(tail) ? undefined : 'running';
      default:
        return undefined;
    }
  };

  /**
   * 会话粗状态（文件头推导单源的执法位）：lastSeq 精确定位尾行（fromSeq 含边界取 1 条）——尾条是
   * 上下文无关的状态决定词 → 免回扫（恰 1 读：一问一答收场 / 停靠 / 唤醒消息 / 等审批 / 退避在飞 /
   * 回合在飞的常见尾形读耗与旧读法一致）；否则自尾回扫至最近一条状态决定词（见
   * scanBackForState——审计词 / 闲态宿主词 / decided / tool/result / gate/decision 居尾时 1 精确 +
   * 段读）。尾行缺席（读面给空——坏行防御）→ idle；write-behind 滞后窗内粗状态偏旧（保守语义不变）。
   */
  const liveStateOfRow = (row: ObsSessionRow): SessionLiveState => {
    if (row.lastSeq < 0) return 'idle'; // 零事件会话
    const exact = deps.events.queryEvents({ sessionId: row.id, fromSeq: row.lastSeq, limit: 1 });
    const tail = exact.events.at(-1);
    if (tail === undefined) return 'idle';
    const fast = tailFastState(tail);
    return fast !== undefined ? fast : scanBackForState(row.id, tail);
  };

  /** 会话行 + 粗状态合并态（list/selfStatus/trace 共用） */
  const derivedState = (sessionId: string): { row: ObsSessionRow | undefined; live: SessionLiveState } => {
    const row = deps.sessions.getSessionRow(sessionId);
    if (row === undefined) return { row: undefined, live: 'idle' }; // 零事件新会话（进程内在管无 durable 行）
    return { row, live: liveStateOfRow(row) };
  };

  /**
   * model 尾查（最后一条 request/header 的 config.model——03 §10.8 单源）。
   *
   * 尾读道（65 轮件 F）：persist queryEvents 恒升序（ORDER BY time, session_id,
   * seq）无倒序原语、禁扩 persist 公开面——头取（前 HEADER_SCAN_LIMIT 条
   * header）在超帽长会话冻结旧值（真·最后一条落头窗外；header 落点 =
   * initial/resume/change 三边界〔wiring.noteRequest〕，llm/retry 遮蔽与压缩
   * 均置 resume——长时无人值守会话可累积超帽）。改 seq 域二分定位最后一条：
   * 探测「[fromSeq, toSeq] 闭区间内存否 header」（limit 1 空性判定——空性与
   * 行序无关，时钟回拨不破不变量），收敛点即最后一条 header 的 seq（PK
   * (session_id, seq) 保证该 seq 至多一行，终探测取回该行）。探测次数
   * 对数量级 ~log2(lastSeq)，每次 LIMIT 1——规避倒序拉全页的载荷放大
   * （header 载体含完整请求信封快照，整页 materialize 昂贵）。
   */
  const lastModel = (sessionId: string, lastSeq: number): string | undefined => {
    if (lastSeq < 0) return undefined; // 零事件会话——无 header 可言
    /** 存在性探测：[fromSeq, toSeq] 闭区间内第一条 request/header（缺席 = 区间无 header） */
    const probe = (fromSeq: number, toSeq: number): SessionEvent | undefined =>
      deps.events.queryEvents({ sessionId, types: ['request/header'], fromSeq, toSeq, limit: 1 }).events.at(0);
    /** seq 域二分：[0, upper] 内最后一条 header（区间空 = undefined） */
    const lastHeaderWithin = (upper: number): SessionEvent | undefined => {
      if (probe(0, upper) === undefined) return undefined; // 全区间无 header——快路径一探测即返
      let lo = 0;
      let hi = upper;
      while (lo < hi) {
        const mid = lo + Math.floor((hi - lo + 1) / 2); // 上取整——mid ≥ lo+1 防死循环
        if (probe(mid, hi) !== undefined)
          lo = mid; // 后半 [mid, hi] 有 header——最后一条在其中
        else hi = mid - 1; // 后半空——最后一条在 [lo, mid-1]
      }
      return probe(lo, hi); // 收敛点：[lo, hi] 内 header 唯一（该 seq 至多一行）
    };
    /** header 载荷取 model（防御读取——缺席/非串/空串皆 undefined） */
    const modelOf = (event: SessionEvent): string | undefined => {
      const data = event.data as { config?: { model?: unknown } } | null;
      const model = data !== null && typeof data === 'object' ? data.config?.model : undefined;
      return typeof model === 'string' && model.length > 0 ? model : undefined;
    };
    // 尾条 header 坏 model（防御读取面）向下续搜前一条有效值——旧头窗内倒扫同义；
    // 逐条验坏帽 = HEADER_SCAN_LIMIT（连续坏 header 超帽放弃——对齐旧防御帽量）
    let upper = lastSeq;
    for (let examined = 0; examined < HEADER_SCAN_LIMIT; examined += 1) {
      const header = lastHeaderWithin(upper);
      if (header === undefined) return undefined; // 有效 header 之下再无 header
      const model = modelOf(header);
      if (model !== undefined) return model;
      upper = header.seq - 1; // 该条验坏——下轮在其下方续搜
    }
    return undefined;
  };

  /** 尾窗读（fromSeq 精确定位——升序取帽值条，零全表扫） */
  const tailWindow = (row: ObsSessionRow, count: number): readonly SessionEvent[] => {
    const from = Math.max(0, row.lastSeq - count + 1);
    const result = deps.events.queryEvents({ sessionId: row.id, fromSeq: from, limit: count });
    return result.events;
  };

  /** 单事件呈现摘要（事件型感知提取——text/name/reason 优先，兜底 JSON 截断） */
  const summarize = (event: SessionEvent): string => {
    const data = event.data;
    if (data !== null && typeof data === 'object') {
      const record = data as Record<string, unknown>;
      // 消息类：content 块数组或裸文本——取文本块拼接
      const content = record.content ?? record.text;
      if (typeof content === 'string') return clip(content);
      if (Array.isArray(content)) {
        const text = content
          .map((block) =>
            block !== null && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
              ? (block as { text: string }).text
              : '',
          )
          .join(' ')
          .trim();
        if (text.length > 0) return clip(text);
      }
      // 工具类：name 优先（tool/call 携工具名）
      if (typeof record.name === 'string') return clip(`name=${record.name}`);
      // turn 边界：reason
      if (typeof record.reason === 'string') return clip(`reason=${record.reason}`);
    }
    return clip(safeJson(data));
  };

  const toTailItem = (event: SessionEvent): SessionTailItem => ({
    seq: event.seq,
    time: event.time,
    type: event.type,
    summary: summarize(event),
  });

  /** 进程内在管判定（exists 语义：进程内 ∪ durable 任一在场） */
  const inActive = (sessionId: string): ObsLiveSessionInfo | undefined =>
    deps.liveSessions.listActive().find((info) => info.sessionId === sessionId);

  return {
    listSessions(): readonly SessionSummaryRow[] {
      const active = deps.liveSessions.listActive().slice(0, LIST_CAP);
      return active.map((info) => {
        const { row, live } = derivedState(info.sessionId);
        return {
          id: info.sessionId,
          // 行缺席（零事件新会话）：origin 兜底进程内记录、updatedAt 兜底 0；
          // 展示题读路合并单源（05 §9 v13 分家③——显式题优先/首问快照兜底）
          title: row === undefined ? undefined : sessionDisplayTitleOf(row),
          origin: row?.origin ?? info.origin,
          parentId: row?.parentId,
          live,
          model: row === undefined ? undefined : lastModel(info.sessionId, row.lastSeq),
          updatedAt: row?.updatedAt ?? 0,
        };
      });
    },

    readTail(sessionId: string, opts?: { readonly limit?: number }): SessionTailWindow {
      const limit = Math.min(Math.max(1, opts?.limit ?? TAIL_LIMIT_DEFAULT), TAIL_LIMIT_MAX);
      const row = deps.sessions.getSessionRow(sessionId);
      const exists = row !== undefined || inActive(sessionId) !== undefined;
      if (row === undefined) return { exists, items: [] }; // 零事件或不在场——空窗
      return { exists, items: tailWindow(row, limit).map(toTailItem) };
    },

    trace(sessionId: string): SessionTraceReport {
      const row = deps.sessions.getSessionRow(sessionId);
      const exists = row !== undefined || inActive(sessionId) !== undefined;
      if (row === undefined) {
        return { sessionId, exists, live: 'idle', recent: [], inflightTools: [] };
      }
      const window = tailWindow(row, TRACE_WINDOW);
      // 在飞工具 = 尾窗内 tool/call 无后续同 toolCallId 的 tool/result
      // （call → result 配对收敛；result 按到达序覆盖——后见胜出）
      const settled = new Set<string>();
      const calls = new Map<string, string>(); // toolCallId → name
      for (const event of window) {
        const data = event.data as { toolCallId?: unknown; name?: unknown } | null;
        const callId =
          data && typeof data === 'object' && typeof data.toolCallId === 'string' ? data.toolCallId : undefined;
        if (event.type === 'tool/result') {
          if (callId !== undefined) settled.add(callId);
        } else if (event.type === 'tool/call') {
          const name =
            data && typeof data === 'object' && typeof data.name === 'string' ? data.name : (callId ?? 'unknown');
          if (callId !== undefined) calls.set(callId, name);
        }
      }
      const inflightTools = [...calls.entries()].filter(([callId]) => !settled.has(callId)).map(([, name]) => name);
      return {
        sessionId,
        exists,
        live: liveStateOfRow(row), // 与 list / selfStatus 同一推导单源（状态决定词定档）
        recent: window.map(toTailItem),
        inflightTools,
      };
    },

    selfStatus(sessionId: string): SessionSelfStatus {
      const { row, live } = derivedState(sessionId);
      const info = inActive(sessionId);
      return {
        sessionId,
        origin: row?.origin ?? info?.origin ?? 'conversation',
        parentId: row?.parentId,
        workspaceRoot: workspaceRoot(),
        live,
        model: row === undefined ? undefined : lastModel(sessionId, row.lastSeq),
      };
    },

    isSameTree(a: string, b: string): boolean {
      if (a === b) return true; // self 特例（同 id 天然含）
      const rootA = rootOf(a);
      const rootB = rootOf(b);
      return rootA !== undefined && rootA === rootB;
    },
  };

  /** 根求解（parent_id 链上溯——帽深 64；行缺席/链断/超帽 = undefined） */
  function rootOf(sessionId: string): string | undefined {
    let current = sessionId;
    for (let depth = 0; depth < LINEAGE_MAX_DEPTH; depth += 1) {
      const row = deps.sessions.getSessionRow(current);
      if (row === undefined) return undefined; // 链中段缺席——不可判
      if (row.parentId === undefined) return row.id; // 无父 = 根
      current = row.parentId;
    }
    return undefined; // 超帽——不可判（fail-closed 跨树）
  }
}

/** 文本截断（含省略号——单行有界） */
function clip(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > SUMMARY_MAX_CHARS ? `${normalized.slice(0, SUMMARY_MAX_CHARS)}…` : normalized;
}

/** JSON 兜底摘要（坏形不炸——截断呈现） */
function safeJson(data: unknown): string {
  try {
    const text = JSON.stringify(data) ?? String(data);
    return text;
  } catch {
    return '(unserializable)';
  }
}
