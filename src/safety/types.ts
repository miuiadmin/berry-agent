/**
 * L3 safety — 公共类型词汇（04 §8 沙箱栈 / §9 审批与动作安全）。
 *
 * 两个正交旋钮（04 §9）：sandbox 档（三档文件效果）× 审批策略档（ask /
 * on-request / never——2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190：闭集
 * 2 → 3，加法先行、缺省维持 `ask`）——两闸独立，不合成一个「安全级别」
 * 糊面。预设只是用户面打包，组合逻辑不进执行路径。
 *
 * 与 berry 分叉注记：三档第三席本仓定名 `danger`（04 §8 拍板句「机器面
 * 枚举字面以短名为准」——berry 的 `danger-full-access` 不承，两名并存已
 * 于 2026-09-06 终结）；审批请求归属恰一键 `{sessionId}`（立项改造裁决：
 * 承 berry 删插件位）。
 */

import type { DangerousCommandMember } from '../contracts/index.js';
import type { RunnerFailureRule, SandboxEnforcement, SandboxPolicy } from './sandbox.js';

/** 三档文件效果词汇（04 §8）：只管文件效果——网络与进程可见性显式排除在词汇外 */
export type SandboxMode = 'read-only' | 'workspace-write' | 'danger';

/**
 * 审批策略档位闭集四值（04 §9 审批档位值集条——2026-12-03 TUI 对标 Codex
 * 批 3b 规范先行 R190：原「闭集恰两值」翻三值增 `on-request`；2026-12-07
 * 全自动审批策略值批〔主人一句话裁决〕再翻**四值**增 `auto-approve`、**缺省翻
 * `on-request`**——04 §9 L317 本日批注 ①②；序即呈现序）：
 * - `ask` = write／exec 一律走审批对发起用户问询（悬置待决；无人应答
 *   fail-closed）；
 * - `ask` = write／exec 一律走审批对发起用户问询（悬置待决；无人应答
 *   fail-closed）；
 * - `on-request` = **沙箱围禁面免问**（04 L350 追注——围禁面 = fs 写族与沙箱
 *   exec 腿，名册单源 `sandbox.ts`；宿主侧 write／exec 档工具不在受托范围、照问
 *   与 ask 档同形）——守门评估序 (5) fence 前核与 (6) ask 之间增「沙箱内免问」位：
 *   落在围禁面的工具调用无升权申请、非危险命令识别命中
 *   （判据四——2026-12-05 YOLO 线 Stage 2b-① 就位：危险命令识别 v1 闭集命中即
 *   不免问、照入 (6)）→ 放行 reason `policy-on-request`
 *   （落 gate/decision，审计面可分辨「谁放的行」），**不产审批对**。免问的
 *   受托方是沙箱围禁（确定性机制），边界恒在：升权请求（04 §8 严格变宽）
 *   照常弹审批、04 §8 腿三 `git push` 等预检硬拒恒硬拒、headless／serve 无
 *   审批面时升权 fail-closed 拒。read-only 档下（04 L350 四／五／六追注——
 *   2026-12-03 清偿二批）：围禁面在守门 (1) deny 之后让棒（fence 以空根拒全量
 *   写、bash 受只读围禁）；宿主侧 write／exec 档工具**不让棒**、照走评估序
 *   ——deny 硬拒、allow 免问、本档下照问（免问位不辖围禁面之外）、无人应答
 *   fail-closed。对标来源（只作注释引证）：codex AskForApproval::OnRequest
 *   （protocol/src/protocol.rs:1205-1228）；
 * - `auto-approve` = **全自动——不发起任何审批问询**（04 §9 L317 本日主控补充注
 *   〔承规范冷读甲路 A1–A6〕①「沙箱说了算」终形）：围禁面内（fs 写族 ∪ 沙箱
 *   exec 腿）一律放行、**含已知危险命令识别命中**（判据四只辖 `on-request`）；
 *   围禁面之外（宿主侧 write／exec 档工具、MCP 动态面工具）——**无沙箱（danger）
 *   放行、沙箱在座（workspace-write / read-only）直接拒并回执**；携升权申请与
 *   read-only 让棒后的工具腿问询任何档直接拒（不授沙箱外权限）。放行 reason 与
 *   拒绝来源各落 `policy-auto-approve`（审计两域各在一字段）。前序步（策略表
 *   deny、carve-out、工具腿必拒 (3′)、fence 前核）零让步；`ask`／`on-request`／
 *   `never` 三值语义零变；
 * - `never` = 确定性拒绝回执（不发起问询——策略面定死「问都不问」）。
 * 「无第三档」原句的 always 语义维持：粘性放行是答案侧效果，非策略档位。
 */
export type ApprovalPolicyMode = 'ask' | 'on-request' | 'auto-approve' | 'never';

/** 审批结局闭集恰四值（04 §9 审批对条款；allowed-once 只授予当次调用） */
export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable';

/**
 * 审批决策理由来源闭集六值（04 §9 粘性段 2026-09-06 定形②「恰五值、无第六值」
 * ——2026-12-07 全自动审批策略值批翻六值：04 §9 L338 本日批注增 `policy-auto-approve`
 * ——`auto-approve` 档的策略拒来源，与 `policy-never` 同族〔策略档确定性拒绝，
 * 非机器审核源——R149 不破〕）：审计面可分辨「谁放的行」；粘性/子集命中短路在
 * ask 之前（无审批对），
 * 本字段出现在 ask 返回元数据与 approval/decided 落账载荷两处。
 * 边界注（2026-12-03 TUI 对标 Codex 批 3b R190）：`on-request` 档的沙箱内
 * 免问**不产审批对**（04 §9 ① 工具档三值条 R190 对端注），本闭集不增值——
 * 其放行来源经 gate/decision 的 reason 位（`policy-on-request`）承载，与
 * `policy-allow:<条目序>` 同一审计面；「决策理由来源闭集不增机器审核源」
 * （04 §9 ⑥ 预设段 R190 对端注——R149 同判）不变。
 */
export type DecisionSource =
  | 'user' // 用户按键裁决（approve / reject / cancel / always 四值答案）
  | 'sticky' // 会话键缓存命中（粘性第 1 款——同指纹 always 后免问）
  | 'subset' // 子集预批命中（粘性第 2 款——同目标更严档位请求被既有放行包含）
  | 'timeout' // 超时或无应答者收口（headless 无人挂同归此源——fail-closed）
  | 'policy-never' // never 档确定性拒绝（策略面定死「问都不问」）
  | 'policy-auto-approve'; // auto-approve 档确定性拒绝（不发起问询——沙箱外动作 / 升权与让棒问询；04 §9 L338 本日批注）

/**
 * answerer（审批应答者）的答案闭集（04 §9）——经 approval/answer
 * waterfall 短路返回。`always` = 该指纹粘性放行：批准本次 + 经装配注入的
 * 写入回调落跨会话 allowlist 条目（04 §9 粘性段定形③草案条款）；载荷必须
 * 携带 suggestedEntry 草案才呈现该选项——无草案的 always 防御收口视同
 * approve（零草案零副作用）。`'unavailable'`（2026-09-13 真模型实测批增）=
 * 呈现面自报结构性无人可答（零 approval capability 后端——headless 形态；
 * 通道核降级到底的答案）——与 answer 缺席（全链无人应答）同归 outcome
 * unavailable + source timeout（04 §9 无应答者收口），与 'cancel'（用户
 * 主动终止）分立。
 */
export type ApprovalAnswer = 'approve' | 'reject' | 'cancel' | 'always' | 'unavailable';

/**
 * 审批推荐规则候选（04 §9 粘性段定形③草案条款）：由请求动作生成的
 * 策略表 **allow 条目**草案——用户选 always 即按此形状写用户配置层
 * （tool-policy.json——机器写侧唯一正门只产 allow 条目，deny 唯用户手写：
 * 2026-09-11 审批分档批定形块③）。生成规则：
 * fs 族 = 该次写目标的精确 canonical 路径（不取公共目录——批这一次不升格
 * 批全仓）；bash 族 = 剥壳命令词干（≤2 词「命令 [子命令]」，剥不出干净
 * 词干即无草案）；升权目标为 danger 的高位动作恒不携带（选项不呈现）。
 */
export interface ToolPolicyDraft {
  /** 目标工具名（宿主面统一词汇——与 ToolPolicyEntry.tool 同源） */
  readonly tool: string;
  /** 条目模式：fs = 精确 canonical 路径 / bash = 剥壳词干 */
  readonly pattern: string;
}

/**
 * 策略表落表结果闭集（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L354 行尾主控裁定注
 * 「`persistToolPolicy` 回调返回结果位」）：`appended` = 条目已追加落表（文件已变）；
 * `duplicate` = 同 tool+pattern 的 allow 条目已在文件（文件未变）；`rejected` = 写盘被拒
 * （文件级坏形期拒写等——条目未落表）。三值与 host 侧写侧正门 `appendToolPolicyEntry`
 * 的回执同义（tool-policy-store `ToolPolicyAppendResult` 即本类型别名——两处一个闭集）。
 * 审批服务 `always` 分支据此决定 decided 落 `always`（条目在表）还是回落 `approve`
 * （文件坏形期不得虚落 `always`——审计面与落表事实一致）。
 */
export type ToolPolicyPersistResult = 'appended' | 'duplicate' | 'rejected';

/**
 * 粘性动作指纹（04 §9 粘性第 1/2 款的键形）：策略 + 沙箱档 + 目标摘要的
 * 结构化形——调用方组装（gate/exec 各自的目标语义），ApprovalService 据此
 * 查会话键缓存与子集预批。目标字符串语义由调用方定义（fs = canonical 路径
 * / bash = 命令词干 / 升权 = 目标档词）；tier 参与子集判定（偏序：
 * read-only ⊂ workspace-write ⊂ danger——更严=更窄的请求被更宽的既有
 * 放行包含）。
 */
export interface StickyKey {
  /** 目标摘要（canonical 路径 / 命令词干等——同目标才谈得上免问） */
  readonly target: string;
  /** 请求档位（子集预批的偏序维度） */
  readonly tier: SandboxMode;
}

/**
 * 审批请求（04 §9：含 reason、请求方、目标动作摘要——审计自包含）。
 * 归属 ownership 由 approval 服务在装配闭包织入（恰一键 {sessionId}——
 * 子代理在父会话内发起的审批落回父会话呈现面）；approvalId 由服务 ask
 * 织入。
 */
export interface ApprovalRequest {
  /** 目标动作摘要（人可读一行；升权场景含目标档与理由） */
  readonly summary: string;
  /** 请求方/理由（升权审批注明目标档与 justification） */
  readonly reason?: string;
  /** 发起审批的工具名（有则记录） */
  readonly toolName?: string;
  /** 关联的工具调用 id（有则记录） */
  readonly toolCallId?: string;
  /** 挂起身份（服务 ask 织入——多驱动单输入框下 TUI 弹窗显示短形防串答） */
  readonly approvalId?: string;
  /** 归属标签（装配期闭包织入——恰一键 sessionId，answerer 渲染归属前缀的载荷源） */
  readonly ownership?: { readonly sessionId: string };
  /** 粘性指纹（在场则 ask 前先查会话键缓存/子集预批——命中免问放行） */
  readonly stickyKey?: StickyKey;
  /**
   * 推荐规则候选（04 §9 粘性段定形③）：在场时 answerer 呈现「始终允许」
   * 选项；用户选 always → 按此草案经写入回调落跨会话工具策略表（allow 条目）。高位动作
   * （升权目标 danger）不携带。
   */
  readonly suggestedEntry?: ToolPolicyDraft;
  /**
   * tool 级裁决请求（B1——04 §9 ①：callId/toolName/arguments〔呈现消毒后
   * 形〕——守门行组装、呈现面投影消费；04 §9 S-1：在场时呈现面以本块为
   * 准、toolName/toolCallId 既有键维持守门行兼容填法〔双载过渡期〕）。
   */
  readonly toolCall?: {
    readonly callId: string;
    readonly toolName: string;
    readonly arguments: Record<string, unknown>;
  };
  /**
   * 发起 run 的取消信号（04 §9 run 信号透传条款）：调用方语境字段——
   * answerer 桥接消费（run abort 即撤销在身提问，保守收场落 cancelled——
   * 打断非拒绝的诚实落账），守门/执行机制不按它分支。
   */
  readonly signal?: AbortSignal;
  /**
   * 危险命令识别命中位（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ②：
   * 面板知「命中」的结构载体，经装配层映射进呈现载荷 contracts/approval.ts
   * `ApprovalAskRequest.dangerousCommand`〔channels 与 safety 均可引，面板不复判〕）。
   * member = 机面成员标识 D1–D10；多成员命中取 D 序首员（面板只消费「是否命中」）；
   * **仅超帽命中形**（前缀嵌套深度 > 8——无十员归属）不携本位，理由位取定句
   * （04 L350 行尾主控裁定注 A）。在场即：守门 ask 不携 `suggestedEntry` /
   * `stickyKey` / `exactKey`（机制层同抑——全部应答者面同律，不靠面板自觉）。
   */
  readonly dangerousCommand?: { readonly member: DangerousCommandMember };
  /**
   * 会话级精确命令粘性键（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ③：
   * `{ target: 'bash-exact <命令原文>', tier }`，由守门以**未消毒**的 `command` 实参组装
   * ——`toolCall.arguments` 是消毒后形不可作键源）。与 `stickyKey`（前缀键 / fs 路径键 /
   * 整名键）两键并查；答案 `always + scope: 'session'` 只入本键、不动前缀键、不落表。
   * 审计位字段——不进呈现载荷（toAskRequest 不透传）。危险命令识别命中时不携。
   */
  readonly exactKey?: StickyKey;
}

/** 沙箱后端统一接口（04 §8：后端可替换；seam 与强制点在宿主，后端是数据+包装） */
export interface SandboxBackend {
  /** 后端标识（'seatbelt' / 'bwrap' / 自定义） */
  readonly id: string;
  /** 本后端的强制完整性（如实上报——runner 在场且策略全装 = full；上层裁决 partial 的回声拒绝面） */
  readonly enforcement: SandboxEnforcement;
  /** 本后端被策略拒绝时的 stderr 识别特征（大小写不敏感子串） */
  readonly denialSignatures: readonly string[];
  /** runner 自身失败的分类规则（区别「runner 没跑起来」与「策略拒绝生效」） */
  readonly runnerFailureRules: readonly RunnerFailureRule[];
  /** 纯包装：消费方 argv → 受限 argv（消费方自行 spawn——沙箱不造进程） */
  wrap(argv: readonly string[], policy: SandboxPolicy): string[];
  /** 功能性探测：真跑一次 read-only 包装验证内核确实执行（可选；单候选链不预探测） */
  probe?(timeoutMs: number): boolean;
}

/** 可写根推导输入（04 §8 deriveWritableRoots 表：mode 一等输入——read-only 档空根才真拦写） */
export interface WritableRootsInput {
  /** 工作区根（会话锚定的工作目录） */
  readonly workspace: string;
  /**
   * 当前生效档位取值器（与守门行同款 getter 形态——每次 fence 检查取最新；
   * 可选 sessionId 形参 = per-session 解档消费位〔2026-09-17 会话档位切换
   * 面批 F2 M1 穿线——闭包侧 fold(sessionId)〕；缺席 = 调用方语境无会话
   * 锚 = boot 解析值 fallback〔M2〕。既有零参闭包经签名可选参继续可赋值
   * ——向后兼容）。
   */
  readonly mode: (sessionId?: string) => SandboxMode;
  /**
   * 会话授予根 live 取值器（04 §7 补钉①——worktree 产物可写根并入口）：
   * 每次可写根推导现取（授予起于装配后——issue 编排在会话起后才 grant，
   * 快照形会漏授予）。可选 sessionId 形参 = 调用方会话锚透传（mode 位同律
   * ——provider 侧按同一 sessionId 分发 per-session 授予集；缺席 = boot 语境
   * 无会话锚，取值器自处）。仅 workspace-write 档并入（授予不越档：
   * read-only 恒空根、danger 恒全盘）；缺省 undefined = 无授予面（既有调用
   * 方零破坏——零参闭包经可选参继续可赋值，向后兼容）。
   */
  readonly grantedRoots?: (sessionId?: string) => readonly string[];
}
