/**
 * L3 safety — ApprovalService（04 §9 审批与动作安全）。
 *
 * 机制全景：
 * - 粘性短路（04 §9 粘性段定形①）：ask 前先查会话粘性表——同指纹（粘性
 *   第 1 款）或子集预批（第 2 款：同目标更严档位请求被既有放行包含）命中
 *   即免问放行，**不产生审批对**（没有问就没有 asked/decided——审计诚实）；
 * - ask 档：经 approval/answer waterfall 派发给已注册 answerer（通道面短路
 *   返回四值答案）；无人应答 fail-closed → unavailable（source=timeout——
 *   headless 无人挂与超时同源）；answerer 自身抛错先落 decided 闭合审计对
 *   再上抛（功能面 fail-closed 由管道守门段承担，本 catch 只护审计对完整）；
 * - never 档：确定性拒绝回执（不发起问询——策略面定死「问都不问」；落
 *   decided 单腿带 source=policy-never，审计可分辨）；
 * - 策略档取值器化（2026-12-05 YOLO 模式对与会话级审批策略规范先行批 Stage 1
 *   ——04 §9 L350 ① / 05 §1.1 `session/approval-policy` 入表行）：`policy` 接受
 *   定值或取值器；`policyMode` 改 getter 现读；`ask` 入口读一次现值供 never
 *   分支与 asked 落账判——会话级审批策略 = 本会话 fold 现值 ?? boot 解析值，
 *   每次工具调用现取、即刻生效于后续工具调用。取值器读失败（fold 坏词抛
 *   APPROVAL_POLICY_INVALID）= 执法位 fail-closed：`ask` 上抛（零审批对）、
 *   `policyMode` 同抛——守门行 (5′) 位直读即守门异常 TOOL_GATE_FAILED 拒执行；
 * - on-request 档（2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190——04 §9 审批
 *   档位值集条：沙箱内 write／exec 免问）：免问**不在本服务执法**——守门行
 *   评估序 (5)(6) 之间增「沙箱内免问」位（gate.ts）直接放行不调 ask；经本
 *   服务的 ask（04 §8 严格变宽升权请求等）在该档下与 ask 档同路照问，升权
 *   请求恒触发审批；
 * - 会话级精确命令粘性（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日批注 ② +
 *   主控补充注 ③）：ask 增第二键 `exactKey`（`bash-exact <命令原文>`，守门以未消毒的
 *   command 组装），粘性查表两键并查；答案 `always + scope: 'session'`（用户选「本会话
 *   不再询问此命令」）只入精确键、不动前缀键、不调写入回调、不落表，decided 落
 *   `always` + `scope: 'session'`（05 §1.1 L68）；危险命令识别命中的 ask 不携两键
 *   ——键缺席即不命中，结构上无从短路（机制层同抑）；
 * - 落表结果位（04 §9 L354 行尾主控裁定注）：写入回调 `persistToolPolicy` 返回
 *   `appended` / `duplicate` / `rejected`——`rejected`（文件坏形期写盘被拒）时 decided
 *   不虚落 `always`、回落 `approve` 且不记粘性。
 *
 * 审批对 durable 落账（05 篇词汇 approval/asked + approval/decided）：经注入
 * sink 接 session.append（装配层接线）——回放时决策已是既成事实，不重问。
 *
 * 升权审批（04 §8 严格变宽条）与守门审批共用本服务，reason 区分。
 */

import { randomUUID } from 'node:crypto';
import type { EventDispatch } from '../context/events.js';
import type { ApprovalDecisionPayload } from '../contracts/index.js';
import type {
  ToolPolicyDraft,
  ToolPolicyPersistResult,
  ApprovalAnswer,
  ApprovalOutcome,
  ApprovalPolicyMode,
  ApprovalRequest,
  DecisionSource,
  SandboxMode,
  StickyKey,
} from './types.js';

/** answerer 监听的活体事件名（waterfall 语义：能答者置 envelope.answer 且不调 next 短路；调 next() = 本行不接） */
export const APPROVAL_ANSWER_EVENT = 'approval/answer';

/**
 * 档位键集表——Record 形编译期双向锁（session-tier-copy 文案表同律）：类型
 * `ApprovalPolicyMode` 多一值而本表缺键即红；表多未知键亦红。
 */
const APPROVAL_POLICY_SET: Readonly<Record<ApprovalPolicyMode, true>> = {
  ask: true,
  'on-request': true,
  'auto-approve': true,
  never: true,
};

/**
 * 审批策略档位的代码常量缺省（04 §9 L317 本日批注 ② 缺省翻档——主人一句话裁决
 * 「对，自动执行」：boot 解析值末位由代码常量 `ask` 翻 **`on-request`**）。**单源**：
 * 全入口（TUI 与 `run` / `serve` / SDK / ACP / MCP）同一常量——装配根四层解析胜者
 * 的末位回落、会话栈取值器与 getter 的回落、本服务位的回落、balanced / open 预设
 * 的 policy 打包同引本值；要回旧姿态 = `-a ask` / settings.json `approvalPolicy: "ask"`。
 */
export const DEFAULT_APPROVAL_POLICY: ApprovalPolicyMode = 'on-request';

/**
 * 审批策略档位值域表（04 §9 审批档位值集条——四值闭集的运行期词法面；序即
 * 呈现序：ask／on-request／auto-approve／never——04 §9 L317 本日批注 ①）。消费位 =
 * `/permissions` 内联实参校验与可用清单回执（host/permissions-args）、settings 读侧
 * 校验（settings-store）、CLI `-a` 取值（cli.ts）、`/approval status` 与 `/permissions`
 * 审批策略行的列举。缺省档不由本表承载（缺省 = DEFAULT_APPROVAL_POLICY 单源常量）。
 * 本服务的 ask：`never`／`auto-approve` 两档直接拒（never 式——04 §9 L350 本日
 * 「服务位判别取乙」补充注）、`ask`／`on-request` 照问；`on-request`／`auto-approve`
 * 的围禁面内免问在守门行评估序（gate.ts）执法、不经本服务。
 */
export const APPROVAL_POLICY_MODES: readonly ApprovalPolicyMode[] = Object.keys(
  APPROVAL_POLICY_SET,
) as ApprovalPolicyMode[];

/**
 * approval/answer 派发信封（与守门段 GateInput.outcome 同构——本仓 waterfall
 * 是同型流经管线，「答案」作为载荷可变字段传播）：answerer 能答则写 answer
 * 并返回（不调 next 即已答短路）；全链无人写 answer = 无应答（fail-closed）。
 */
export interface ApprovalAnswerEnvelope {
  /** 审批请求（只读参考——answerer 呈现面与 signal 桥接的载荷源） */
  readonly req: ApprovalRequest;
  /** 答案（能答的 answerer 置；undefined = 无人应答） */
  answer?: ApprovalAnswer;
  /**
   * 伴行决策袋（B1——04 §9：approve 伴 updatedInput 参数改写 / always 伴
   * suggestionIndex 规则选定；answer 位闭集不动——decision 是伴行载荷非第
   * 二答案）。answerer 就地写；service 消费后折进 ask 返回值（守门改写实参
   * 与选定条目回写）。
   */
  decision?: ApprovalDecisionPayload;
}

/**
 * run 信号桥接（04 §9 run 信号透传条款——answerer 实现共用单源工具）：把
 * ApprovalRequest.signal（发起 run 的取消信号）桥进 answerer 的 per-request
 * controller——abort 同 reason，run abort 与竞速败腿收束汇入同一撤销面。
 * 已 abort 的 signal 同步触发（abort 事件只发一次，只挂监听则死路）。
 * @returns 监听摘除函数（ask 结算时调用——迟到 abort 落在已结算提问上
 * no-op 无害，摘除是「任何结算路径摘监听」不变式纪律非正确性依赖）
 */
export function bridgeApprovalSignal(req: ApprovalRequest, controller: AbortController): () => void {
  const runSignal = req.signal;
  if (runSignal === undefined) return () => {};
  const relay = (): void => controller.abort(runSignal.reason);
  if (runSignal.aborted) relay();
  else runSignal.addEventListener('abort', relay, { once: true });
  return () => runSignal.removeEventListener('abort', relay);
}

/**
 * 审批对落 durable 的形态（与 05 篇会话事件 approval/asked + approval/decided
 * 一一对应；装配层接线 session.append）。
 */
export interface ApprovalDecisionSink {
  /**
   * approval/asked 载荷（落日志时机 = 请求发出时；粘性命中免问不落本腿）。
   * B1 扩（05 §1.1 对端笔 / A-2 收口）：toolCall = tool 级裁决请求〔呈现
   * 消毒后形——gate 组装位消毒后透传〕；suggestions = 持久规则候选集
   * （空格呈现形）。审计位字段——不进投影白名单。
   */
  asked(payload: {
    readonly approvalId: string;
    readonly summary: string;
    readonly toolCall?: {
      readonly callId: string;
      readonly toolName: string;
      readonly arguments: Record<string, unknown>;
    };
    readonly suggestions?: readonly string[];
  }): void;
  /**
   * approval/decided 载荷（落日志时机 = 决议产生时）。decision = durable
   * 决议五值；source = 决策理由来源闭集五值（04 §9 粘性段定形②——审计面
   * 可分辨「谁放的行」）。B1 扩（05 §1.1 / A-2 收口）：updatedInput =
   * approve 伴行改写后参数（执行面同值——审计对账腿）；suggestionIndex =
   * always 伴行选定规则索引。审计位字段——不进投影白名单。
   */
  decided(payload: {
    readonly approvalId: string;
    readonly decision: ApprovalDecisionValue;
    readonly source: DecisionSource;
    readonly updatedInput?: Record<string, unknown>;
    readonly suggestionIndex?: number;
    /**
     * 会话级范围（2026-12-05 YOLO 线 Stage 2b-①——05 §1.1 `approval/decided` 行本日批注）：
     * decision = `always` 且本位 = `session` = 用户选「本会话不再询问此命令」（只入会话
     * 粘性表精确键、未落表）——答案如实、范围随账，审计可分辨会话级与落表级；落表级
     * `always` 维持无本位。非 always 决议不携。
     */
    readonly scope?: 'session';
  }): void;
}

/**
 * durable 决议五值：approve = 批一次、always = 批本次且常驻条目真实写入
 * （审计语义不同不合并）；无草案 always 视同 approve 落账——decision 记
 * 有效行为，'always' 值仅当条目真实写入时使用（2026-12-05 YOLO 线 Stage 2b-①：
 * 写入回调返回 `duplicate` = 条目已在表、同属真实在表；`rejected` = 未落表 →
 * 回落 `approve`）。会话级 always（decision 袋 `scope: 'session'`）落 `always` +
 * `scope: 'session'`——「批本次且本会话粘性真实入账」，未落表由 scope 位分辨。
 */
export type ApprovalDecisionValue = 'approve' | 'reject' | 'cancel' | 'unavailable' | 'always';

/** ask 的返回元数据：outcome 闭集四值 + 决策理由来源（调用方按需消费/透传落账） */
export interface ApprovalAskResult {
  readonly outcome: ApprovalOutcome;
  readonly source: DecisionSource;
  /**
   * approve 伴行改写值（B1——04 §9 S-2：信封 decision.updatedInput 折进
   * 返回值——守门行据此改工具实参 + mutated 旗〔GateInput mutate 语义既有
   * 承载〕）。undefined = 无改写（旧路零漂移）。
   */
  readonly updatedInput?: Record<string, unknown>;
}

/**
 * 策略档取值器（04 §9 L350 ①：`policyMode` 由构造期定值改取值器）——装配位传
 * per-session 闭包 `() => foldSessionApprovalPolicy(session.events(), boot)`（会话
 * fold 现值 ?? boot 解析值，每次调用现取）。读失败上抛 APPROVAL_POLICY_INVALID
 * （执法位 fail-closed 的同一抛源——本服务不吞）。
 */
export type ApprovalPolicyResolver = () => ApprovalPolicyMode;

/** ctx 审批服务面（消费方：守门行 / bash 升权 / host 装配） */
export interface ApprovalService {
  /**
   * 动作级审批：一次请求 → 一个 outcome（闭集，绝不悬空）；粘性命中短路免问。
   * 入口读一次策略现值（2026-12-05 YOLO 线 Stage 1——never 分支与 asked 落账判
   * 同值）；取值器读失败上抛（零审批对——fail-closed 由守门段承担）。
   */
  ask(req: ApprovalRequest): Promise<ApprovalAskResult>;
  /**
   * 当前策略档（诊断/审计输出用；守门行 on-request 免问位的档位判据同读此面）。
   * 取值器形下每次读取现取（getter——会话内切策略后下一工具调用即随动）；
   * 读失败上抛 APPROVAL_POLICY_INVALID（守门行 (5′) 位直读 → 守门异常拒执行）。
   */
  readonly policyMode: ApprovalPolicyMode;
}

/** 组装选项 */
export interface ApprovalServiceOptions {
  /**
   * 策略档（缺省 = DEFAULT_APPROVAL_POLICY〔2026-12-07 缺省翻档 on-request〕；
   * never = 无人值守确定性拒绝；auto-approve = 全自动〔本服务位对到达的问询一律
   * 直接拒〕；on-request = 沙箱内免问〔免问执法位在守门行，本服务只承升权等照问路〕）。
   * 两形：定值（单会话测试形 / 旧调用方——行为与取值器闭包等价）或取值器
   * （per-session 装配——会话级审批策略 `session/approval-policy` 的执法读位，
   * 2026-12-05 YOLO 线 Stage 1：装配位传 `() => foldSessionApprovalPolicy(
   * session.events(), boot)`，settings.json `approvalPolicy` 自此只是 fold 缺席时
   * 的回落值）。
   */
  readonly policy?: ApprovalPolicyMode | ApprovalPolicyResolver;
  /** durable 审批对接线（缺省不落——测试/无会话场景；装配层接 session.append） */
  readonly sink?: ApprovalDecisionSink;
  /** 归属闭包（04 §9 恰一键条款：装配期织入 ask 载荷的 ownership 标签——驱动层传本会话 {sessionId}） */
  readonly ownership?: { readonly sessionId: string };
  /**
   * 「始终允许」条目写入回调（04 §9 粘性段定形③织入位）：answerer 返回
   * 'always' 且载荷带草案时调用——装配层接用户配置层策略表写入（幂等——tool-policy.json）。
   * 缺省不传 = always 面关闭（视同 approve，零副作用）。
   * 返回落表结果（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L354 行尾主控裁定注）：`appended` /
   * `duplicate` = 条目在表（decided 落 `always` + 会话粘性入账）；`rejected` = 未落表
   * （decided 回落 `approve`、不记粘性——文件坏形期不得虚落 `always`）。
   */
  readonly persistToolPolicy?: (draft: ToolPolicyDraft) => ToolPolicyPersistResult;
}

/** 沙箱档宽度偏序秩（read-only ⊂ workspace-write ⊂ danger）——子集预批判定用 */
const TIER_RANK: Readonly<Record<SandboxMode, number>> = {
  'read-only': 0,
  'workspace-write': 1,
  danger: 2,
};

/** 会话粘性表条目（粘性第 1/2 款的机器面：目标 + 已授档宽度） */
interface StickyGrant {
  readonly target: string;
  readonly grantedTier: SandboxMode;
}

/**
 * outcome → durable 决议值映射。allowed-once 落日志记 approve——「批了这
 * 一次」；always 单列（第二参数，条目真实写入时的决议值——与 approve 审计
 * 语义不同）。
 */
function outcomeToDecision(outcome: ApprovalOutcome, alwaysWritten: boolean): ApprovalDecisionValue {
  if (outcome === 'allowed-once') return alwaysWritten ? 'always' : 'approve';
  switch (outcome) {
    case 'rejected':
      return 'reject';
    case 'cancelled':
      return 'cancel';
    case 'unavailable':
      return 'unavailable';
  }
}

/**
 * 组装审批服务。每次 ask 独立 approvalId（randomUUID）——审批对以此为关联
 * 键落日志。构造时注册 approval/answer 事件词汇（幂等跳过——批 19c-1 修正：
 * 「同 dispatch 重复组装是装配 bug」前提随多会话同栈装配废止〔in-process
 * 子代理真工厂首例——每会话各装配一份审批服务共享词汇〕；归属路由恰一键
 * 在 answerer 侧隔离他会话 ask，词汇层不承担装配检测）。
 */
export function createApprovalService(dispatch: EventDispatch, opts: ApprovalServiceOptions = {}): ApprovalService {
  // 策略档读取单源：定值形折常量取值器（旧调用方零破坏）、取值器形原样——两形
  // 在 service 两读位（policyMode getter / ask 入口）同走本闭包
  const policyOption = opts.policy; // 局部常量承载——窄化在闭包内不保持（TS 控制流分析边界）
  const resolvePolicy: ApprovalPolicyResolver =
    typeof policyOption === 'function' ? policyOption : () => policyOption ?? DEFAULT_APPROVAL_POLICY;
  const sink: ApprovalDecisionSink = opts.sink ?? { asked: () => {}, decided: () => {} };
  if (!dispatch.isRegistered(APPROVAL_ANSWER_EVENT)) {
    dispatch.registerEventNames([APPROVAL_ANSWER_EVENT]);
  }
  /** 会话粘性表（粘性第 1/2 款内存面——随服务生命周期即会话生命周期） */
  const stickyGrants = new Map<string, StickyGrant>(); // 键 = target
  /**
   * suggestions 结构快照映射（B1——04 §9 B-2：approvalId → 候选集结构快照，
   * ask 生命周期内单源查回——信封/decide 只传 suggestionIndex 索引、呈现串
   * 不参与还原〔结构真源在进程内存——离线回放凭呈现串+生成器推回，05 §1.1
   * 注记〕。ask 结算即清（悬置 ask 不留残影）。
   */
  const suggestionSnapshots = new Map<string, readonly ToolPolicyDraft[]>();

  const service: ApprovalService = {
    // getter 现读（守门行 (5′) 免问位的档位判据直读本面——会话内切策略后下一
    // 工具调用即随动）；读失败上抛（执法位 fail-closed 的抛源——守门异常拒执行）
    get policyMode(): ApprovalPolicyMode {
      return resolvePolicy();
    },

    async ask(req) {
      // 入口读一次策略现值（2026-12-05 YOLO 线 Stage 1——04 §9 L350 ①「ask 内
      // never 分支与 asked 落账判同读现值」）：单读供下方 never 分支与 asked 落账
      // 判两处消费（一次 ask 不二读——两处判据恒同值）。读失败上抛：此时审批对
      // 尚未开启（无 approvalId / 无 asked），零落账即 fail-closed；读位在粘性短路
      // **之前**——坏词期连粘性命中一并拒（会话策略档未知 = 不可执法）
      const policy = resolvePolicy();
      // 粘性短路（04 §9 粘性段定形①——ask 之前）：同目标命中且请求档宽
      // ≤ 已授档宽（第 1 款同指纹 = 恰等；第 2 款子集预批 = 请求更严被
      // 宽批包含）→ 免问放行。不产生审批对（没有问就没有 asked/decided）。
      // 两键并查（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ③）：
      // 前缀键 stickyKey（词干形 / fs 路径 / 整名）先查，未中再查会话精确键
      // exactKey（`bash-exact <命令原文>`——会话级「本会话不再询问此命令」的入账位）；
      // 粘性表不改动——键缺席即不命中（危险命令命中 ask 不携两键，结构上无从短路）。
      const key = req.stickyKey;
      const exactKey = req.exactKey;
      const stickyHit = (k: StickyKey | undefined): DecisionSource | undefined => {
        if (k === undefined) return undefined;
        const grant = stickyGrants.get(k.target);
        if (grant === undefined || TIER_RANK[k.tier] > TIER_RANK[grant.grantedTier]) return undefined;
        return k.tier === grant.grantedTier ? 'sticky' : 'subset';
      };
      const stickySource = stickyHit(key) ?? stickyHit(exactKey);
      if (stickySource !== undefined) {
        return { outcome: 'allowed-once', source: stickySource };
      }

      const approvalId = randomUUID();

      // 归属织入（恰一键 {sessionId}）+ approvalId——answerer 的消费面载荷
      const enriched: ApprovalRequest = {
        ...req,
        approvalId,
        ...(opts.ownership !== undefined ? { ownership: opts.ownership } : {}),
      };

      // 审批对第一腿：请求落日志（问询真实发生的开头；never 档不问不落——判据
      // = 入口单读的策略现值）；B1 四字段透传（A-2 收口——toolCall 系 gate 组装
      // 位的消毒后形；suggestions 单条空格呈现形与 approval-wiring 投影同源）
      if (policy !== 'never' && policy !== 'auto-approve') {
        sink.asked({
          approvalId,
          summary: req.summary,
          ...(enriched.toolCall !== undefined ? { toolCall: enriched.toolCall } : {}),
          ...(enriched.suggestedEntry !== undefined
            ? { suggestions: [`${enriched.suggestedEntry.tool} ${enriched.suggestedEntry.pattern}`] }
            : {}),
        });
      }

      // B1 suggestions 结构快照入账：suggestedEntry 单条旧形 = 单元素快照
      //（索引 0 语义等价——兼容形不废）；快照 ask 结算即清（finally 位）
      if (enriched.suggestedEntry !== undefined) {
        suggestionSnapshots.set(approvalId, [enriched.suggestedEntry]);
      }

      let outcome: ApprovalOutcome;
      let source: DecisionSource;
      // B1 decision 袋（answerer 伴行载荷——approve 伴 updatedInput / always
      // 伴 suggestionIndex；声明位在 try 外供返回段消费）
      let decision: ApprovalDecisionPayload | undefined;
      // always 的在表形态（决议落账值分流——三值互斥）：
      // 'table' = 落表级 always 且条目在表（appended / duplicate）→ decided 落 'always'；
      // 'session' = 会话级 always（decision 袋 scope: 'session'）且精确键入账 → decided 落
      // 'always' + scope: 'session'；undefined = 无在表事实（无草案 / 键缺席 / 写盘被拒）→
      // decided 落 'approve'
      let alwaysForm: 'table' | 'session' | undefined;
      if (policy === 'never' || policy === 'auto-approve') {
        // never：确定性拒绝，不派发 answerer（无人值守姿态没有「问谁」）；
        // decided 单腿落账（source=policy-never——审计可分辨策略拒与人拒）。
        // auto-approve（2026-12-07 全自动审批策略值批——04 §9 L350 主控补充注〔承乙路
        // B1〕①「服务位判别取乙」）：到达服务的问询**一律直接拒**（工具腿升权审批、
        // read-only 让棒后的工具腿审批——无论载荷是否携工具名、不按名册判：按名册判时
        // toolName 缺席的升权形会漏成照问、应答者批准即授升权），不发起问询、asked
        // 不落账、来源 policy-auto-approve（决策理由来源第六值——04 §9 L338 本日批注）；
        // 粘性短路在前维持（上方）
        outcome = 'rejected';
        source = policy === 'never' ? 'policy-never' : 'policy-auto-approve';
      } else {
        try {
          // ask：waterfall 派发——answerer 能答者写 envelope.answer 且短路
          // （不调 next 即已答）；全链无人写 = answer 字段 undefined
          const envelope = await dispatch.waterfall<ApprovalAnswerEnvelope>(APPROVAL_ANSWER_EVENT, { req: enriched });
          const answer = envelope.answer;
          // B1 decision 袋消费：updatedInput 透传返回值（守门改写实参）；
          // suggestionIndex 在 always 分支查快照回写选定条目
          decision = envelope.decision;
          if (answer === 'always' && decision?.scope === 'session') {
            // 会话级 always（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ③ /
            // 05 §1.1 L68）：用户选「本会话不再询问此命令」——只入会话粘性表的**精确键**
            //（两形同律：有草案形亦然）、不动前缀键、不落表（不调 persistToolPolicy）。
            // 两支分明：
            // - 精确键在场 → 入账、alwaysForm = 'session' → decided 落 'always' +
            //   scope: 'session'（答案如实、范围随账）；
            // - 精确键缺席（非 bash 调用 / 危险命令命中 ask 不携键）= answerer 面本不该
            //   呈现该选项——防御收口：不入账、alwaysForm 不置位 → decided 落 'approve'
            //   （与「无草案 always 视同 approve」同口径，零副作用；不落 scope）。
            if (exactKey !== undefined) {
              stickyGrants.set(exactKey.target, { target: exactKey.target, grantedTier: exactKey.tier });
              alwaysForm = 'session';
            }
            outcome = 'allowed-once';
            source = 'user';
          } else if (answer === 'always') {
            // 落表级「始终允许」：批准本次 + 授权写跨会话条目 + 会话粘性表入账。
            // 载荷无草案或写入回调未装配 = answerer 面本不该呈现该选项，防御
            // 收口视同 approve（零草案零副作用——含粘性表：一次性批准不产生
            // 会话免问面，与「decided 落 approve 而非 always」同口径）。
            // B1：suggestionIndex 在场时以**结构快照查回的选定条目**替代单条
            // suggestedEntry 直用（多档形真源；越界索引 = 防御回落单条——
            // 快照缺席形同旧路）
            if (enriched.suggestedEntry !== undefined && opts.persistToolPolicy !== undefined) {
              const snapshot = suggestionSnapshots.get(approvalId);
              const selectedIndex = decision?.suggestionIndex;
              const selected =
                snapshot !== undefined &&
                selectedIndex !== undefined &&
                selectedIndex >= 0 &&
                selectedIndex < snapshot.length
                  ? (snapshot[selectedIndex] as ToolPolicyDraft)
                  : enriched.suggestedEntry;
              // 落表结果分流（04 §9 L354 行尾主控裁定注）：appended / duplicate = 条目在
              // 表（decided 落 'always' + 粘性入账）；rejected = 写盘被拒、条目未落表
              // ——decided 回落 'approve' 且不记粘性（文件坏形期不得虚落 'always'；
              // 修前回调回 void、服务恒记在表）
              const persisted = opts.persistToolPolicy(selected);
              if (persisted !== 'rejected') {
                alwaysForm = 'table';
                // 粘性表入账（stickyKey 在场时）——会话内同指纹/子集后续免问
                //（粒度差注记 N-5：选定宽档时粘性仍按本次 stickyKey 窄粒度入账
                //——粘性面窄于策略面系保守方向合法）
                if (key !== undefined) {
                  stickyGrants.set(key.target, { target: key.target, grantedTier: key.tier });
                }
              }
            }
            outcome = 'allowed-once';
            source = 'user';
          } else {
            outcome =
              answer === 'approve'
                ? 'allowed-once'
                : answer === 'reject'
                  ? 'rejected'
                  : answer === 'cancel'
                    ? 'cancelled'
                    : // 无人应答 fail-closed：unavailable 不是「稍后再试」，是本次
                      // 不放行（超时/无应答者同归 timeout 源——04 §9 无静默审批条）
                      'unavailable';
            source = 'user';
            if (outcome === 'unavailable') source = 'timeout';
          }
        } catch (cause) {
          // answerer 自身缺陷的错误路收口：先落 decided 闭合审批对
          // （unavailable = 确定收场，不留 asked 无 decided 的悬空审计记录）
          // 再原样上抛——功能面 fail-closed 由管道守门段承担（TOOL_GATE_FAILED
          // block），本 catch 只护审计对完整
          sink.decided({ approvalId, decision: 'unavailable', source: 'timeout' });
          throw cause;
        }
      }

      // 审批对第二腿：决议落日志（never 档 asked 未落但 decided 单腿在——
      // 审计面据 source=policy-never 分辨「问都没问」）
      sink.decided({
        approvalId,
        decision: outcomeToDecision(outcome, alwaysForm !== undefined),
        source,
        // 会话级 always 范围位（05 §1.1 L68——落表级 always 与非 always 决议不携）
        ...(alwaysForm === 'session' ? { scope: 'session' as const } : {}),
        // B1 伴行透传（A-2 收口）：approve 改写值（执行面同值——改写事实
        // durable 可查，回放/转录对账腿闭合）；always 选定索引（结构快照
        // 查回真源在 service 内存——离线回放凭呈现串+生成器推回〔05 §1.1〕）；
        // 非 approve 形伴行不落（纵深——schema 层拒在 decide 入口已拦，此处
        // 双保险：reject/cancel 伴行到达时 decided 载荷不携）
        ...(outcome === 'allowed-once' && decision?.updatedInput !== undefined
          ? { updatedInput: decision.updatedInput }
          : {}),
        ...(decision?.suggestionIndex !== undefined && alwaysForm === 'table'
          ? { suggestionIndex: decision.suggestionIndex }
          : {}),
      });
      // B1：结构快照结算即清（悬置 ask 不留残影——生命周期与审批对对齐）
      suggestionSnapshots.delete(approvalId);
      return {
        outcome,
        source,
        // approve 伴行改写值折入返回值（S-2——守门行据此改实参 + mutated 旗；
        // 非 approve 形伴行无效〔schema 层拒在 decide 入口——纵深防御此归零〕）
        ...(outcome === 'allowed-once' && decision?.updatedInput !== undefined
          ? { updatedInput: decision.updatedInput }
          : {}),
      };
    },
  };

  return service;
}
