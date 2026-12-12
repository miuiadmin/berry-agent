/**
 * L3 safety — 守门固定行（04 §7 守门段 + §8 carve-out 条 + §9 审批对）。
 *
 * 本行装在 tools_pre_execute 守门段首位，评估序七步（04 §9 定形块④——
 * 2026-09-11 审批分档批重排定形；read-only 档让棒位 2026-12-03 清偿二批下移到
 * (1) deny 之后、只辖围禁面〔04 L350 四／五／六追注〕——修前「让棒沿旧保持一切
 * 判定之前」自此作废；2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190：policy
 * `on-request` 档下在 (5) 与 (6) 之间增「沙箱内免问」位——下称 (5′)）：
 * 1. **(1) 工具策略表 deny 面**——命中即 block **硬拒**最先短路（reason
 *    `policy-deny:<条目序>`，**不可被任何后续面翻转**：sticky always /
 *    allow 命中 / policy never / policy on-request 免问 / sandbox danger 全
 *    不豁免——deny 是用户主权裁决；deny 可拦 read 档工具，(1) 先于 (3)；
 *    read-only 档下同样执法——让棒位在本步之后，围禁面与宿主侧工具的 deny
 *    条目在 read-only 下皆硬拒、不产生审批交互）；
 *    ——**(1′) read-only 档让棒**（让棒位在 (1) 之后、只辖围禁面：fs 写族与
 *    沙箱 exec 腿 `bash`——名册单源 isSandboxConfinedTool；fence 以空根拒全量
 *    写、bash 受只读围禁、升权申请经工具腿审批照问。围禁面之外的宿主侧
 *    write／exec 档工具**不让棒**、照走下序——(3) read 放行／(4) allow 免问／
 *    其余入 (6)）；
 * 2. **(2) carve-out 判定**（04 §8 2026-09-06 定形）：fs 写路径在根内但命中
 *    carve-out 例外（.git / .env 族 + 数据目录族）→ block **硬拒**——denial
 *    marker 回执、无升权出路（不存在「升到哪档能写 .git」，任何档含 danger
 *    恒不可写——底线不交模型裁决。与 berry 分叉：berry 把命中做成升权审批面
 *    不承）；数据目录条（04 §7 宿主状态根）无条件恒追加、不可经 entries=[]
 *    关闭（恒 = 平台底线，不交装配裁量——2026-09-06 遗漏审计批补钉）；
 * 3. **(3) read 档放行**（显式声明 read 才有宽档；未声明经注册面归一 exec
 *    不经此位——04 §9 ②未知缺省最危律）；
 * 4. **(4) allow 命中免问**（策略表 allow 条目 + 偏序档位判——advisory：只
 *    影响问不问，fence/执行段照走；carve-out 硬拒面与之无交叉命中面）；
 * 5. **(5) fence 前核**（§7 outside-roots 不问直接拒，沿旧）；
 * 6. **(5′) on-request 沙箱内免问**（R190——审批策略档 `on-request` 专属位：
 *    本调用**落在围禁面**〔名册单源——fs 写族 ∪ 沙箱 exec 腿 `bash`，见
 *    sandbox.ts SANDBOX_CONFINED_SURFACE〕且**无升权申请**且非危险命令识别
 *    命中（判据四——2026-12-05 YOLO 线 Stage 2b-① 已就位，见位内注释）→ 放行 reason
 *    `policy-on-request` 落 gate/decision，**不产审批对**；围禁面之外的
 *    宿主侧 write／exec 档工具与携升权申请的调用**不入本位**、照入 (6)
 *    ——宿主侧工具与 `ask` 档同形、升权请求恒触发审批。判据是纯函数
 *    adjudicateOnRequestExemption——与 /approval explain 干跑共用，非第二
 *    实现。`ask`／`never` 两档不经本位、行为零变。**判据四**（2026-12-05 YOLO
 *    线 Stage 2b-①——04 §9 L350 本日批注 ②）：危险命令识别命中不免问、照入 (6)）；
 * 7. **(6) write/exec 审批对 ask**（03 §2.3「write|exec 触发审批对」——粘性
 *    短路在 ApprovalService 内；policy never → 直接拒沿旧）。
 *
 * 2026-12-05 YOLO 线 Stage 2b-① 新序位（04 §9 L350 本日批注 ④ + 主控补充注 (p)——
 * 新序全图：(1) → read-only 让棒 → (2) → (3) → **(3′)** → **(3″)** → (4) → (5) →
 * fs 零目标早返 → (5′) → 升权单问律 → (6)）：
 * - **(3′) 工具腿必拒不问**（紧随 (3) read 放行、先于 (4) allow）：04 §8 腿一（.git
 *   重定向目标扫描）与腿三（git push 外推截获）的判定上提到本位——命中 → block
 *   短路整链、reason = `[码] 报文`（码前缀形同工具腿抛错编码形；报文与工具腿同源
 *   ——safety/tool-leg-denial 单源）、**不产生审批交互**、不落粘性、不盖免问标注、
 *   不叠沙箱拒绝标记、不带升权提示（任何档无升权出路）。词法解析锚 = 工具实参
 *   `cwd`（缺席 = 工作区根，与工具腿同一入参）。read-only 让棒路在本位之前交棒
 *   ——硬拒由工具腿同源复判兜底（零变）。连带：`git push` 自此不入 (6)（无审批
 *   对）、既有落表的 `bash git push` 类条目恒不命中（(3′) 先于 (4)）；
 * - **(3″) 危险命令识别命中不被 (4) allow 免问**：同词干良性命令落表的允许条目
 *   （如对 `git stash` 选「总是批准」所落的 `bash git stash`）不得覆盖危险形
 *   （`git stash drop` / `git stash clear`）——命中即越过 (4) 照入后续序位。
 *
 * 分工（防重复拦截）：粗粒度根 containment 在 tools/fs 的 fence——路径在可
 * 写根外（outside-roots）是 fence 的拒绝面，本行不拦不问（问了 fence 也会
 * 拒——审批对为可执行动作而设）；read-only 档 fence 拒全量写（空根），围禁面
 * 在 (1′) 让棒、本行不产生审批交互；宿主侧工具不在围禁模型内，read-only 下
 * 不让棒、照走评估序（deny 执法、allow 免问、ask／on-request 照问、never 拒）。
 *
 * on-request 免问的边界（04 §9 ④ 评估序定形块 R190 对端注 + 追注「免问射界
 * 口径」——免问的受托方是沙箱围禁，确定性机制；射界 = 围禁面名册：fs 写族
 * 与沙箱 exec 腿。宿主侧工具不在围禁模型内，其 write／exec 调用在 on-request
 * 下照问——免问只免「沙箱替用户看着」的动作，不卸宿主侧工具的唯一护栏；
 * 升权／危险命令识别／elicitation 仍由用户裁决）：(1) deny 与 (2) carve-out
 * 两硬拒面在本位之前、恒不受免问影响；04 §8 腿一／腿三硬拒自在守门序位 (3′)
 * （2026-12-05 YOLO 线 Stage 2b-①——先于 (5′) 与 (4)）：`git push` 不再先落
 * `policy-on-request` 放行章；read-only 让棒路围禁面在 (1′) 交棒、不经 (3′)，
 * 该路的硬拒由工具腿同源复判给出（读审计账以工具腿回执为准——限读为让棒路）；
 * read-only 档围禁面在 (1′) 让棒（fence 拒全量写、升权申请经 bash 工具审批腿
 * 照问——「沙箱内只读放行、写申请照问」），宿主侧工具在 read-only 下照入本位
 * 之后 (6)、与 ask 档同形（免问位不辖围禁面之外）；危险命令识别命中＝判据四
 * （就位——命中即照入 (6)，04 §9 L350 本日批注 ②）。「无静默审批」律不破：
 * 决策理由来源仍是用户配置的策略档（非机器审核源）。
 *
 * 链续约定：放行必须 return next(input)（waterfall 委托——不调 next 即短路
 * 会吞掉链上后续守门者）；block 置 input.outcome 后返回（不调 next）。
 * 装配纪律：本仓 EventDispatch 无 prepend 选项、链序 = 注册序——装配根必须
 * **先装本行**再装其余守门者（安全栈固定占守门段首位）。
 */

import { DANGEROUS_COMMAND_MEMBER_NAMES, TOOL_PRE_EXECUTE_EVENT } from '../contracts/index.js';
import type { DangerousCommandMember, GateInput, ToolDefinition } from '../contracts/index.js';
import type { EventDispatch } from '../context/events.js';
import { join } from 'node:path';
import { parseApplyPatch } from '../tools/index.js';
import type { ApprovalService } from './approval.js';
import type { ApprovalPolicyMode, SandboxMode } from './types.js';
import {
  absolutize,
  buildCarveOutTable,
  canonicalPath,
  deriveWritableRoots,
  resolveWritability,
  type CarveOutEntry,
  type CarveOutNode,
} from './roots.js';
import { commandStem, matchToolPolicy, policyHitNote, type ToolPolicyEntry } from './tool-policy.js';
// 围禁面名册单源（fs 写族面 + 沙箱 exec 腿）与升权申请判定——免问判据的
// 两个取值位同出 sandbox.ts；fs 写族集与 `bash` 名在本行不另写字面量
import {
  autoApproveEscalationDenial,
  autoApproveOutsideDenial,
  SANDBOX_CONFINED_SURFACE,
  carriesEscalationRequest,
  checkEscalationArgs,
  isSandboxConfinedTool,
  isSandboxExecLeg,
  sandboxDenialMarker,
} from './sandbox.js';
// 危险命令识别 v1 闭集（04 §9 L350 本日批注 ②——判据四 / (3″) 的纯函数判；词法层
// 已落 safety，本行只调用）与工具腿必拒不问判定（04 §9 L350 本日批注 ④——(3′)）
import { recognizeDangerousCommand, type DangerousCommandRecognition } from './dangerous-command.js';
import { adjudicateToolLegDenial, toolLegDenialText } from './tool-leg-denial.js';

/**
 * on-request 沙箱内免问的放行来源标注（04 §9 ④ 评估序 R190 对端注：gate
 * reason 值域增 `policy-on-request`——落 GateInput.allowReason，管道 recordGate
 * 承接进 gate/decision 的 reason 位；与 `policy-allow:<条目序>` 同一审计面，
 * 可分辨「谁放的行」= 用户配置的 on-request 策略档）。
 */
export const POLICY_ON_REQUEST_REASON = 'policy-on-request';

/**
 * auto-approve 全自动免问的放行来源标注（04 §9 L350 本日批注 ①：放行章词两值分立——
 * `on-request` → policy-on-request、`auto-approve` → **policy-auto-approve**；审计账可
 * 分辨两种免问；本行 ④ 值域注的放行 reason 值域增此一值）。
 */
export const POLICY_AUTO_APPROVE_REASON = 'policy-auto-approve';
/**
 * 危险命令识别命中的 ask 理由行前缀（07 篇 §4.1 L417 本日批注 ②——定句逐字：ask 载荷
 * `reason` 位携「已知危险命令：<成员名>」供面板「理由：」行呈现；成员名 = 04 L350 /
 * L352 成员人面词表十员逐字定稿，映射单源 contracts/approval.ts）。多成员命中以
 * 顿号连接（落码自定——规范只钉单成员形字面）。
 */
export const DANGEROUS_COMMAND_REASON_PREFIX = '已知危险命令：';

/**
 * 仅超帽命中形（前缀嵌套深度 > 8、无十员归属——04 §9 L350 行尾主控裁定注 A）的 ask
 * 理由定句：不携 `dangerousCommand` 结构位、不进成员级粘性，reason 取本句（逐字）。
 */
export const DANGEROUS_COMMAND_NESTED_TOO_DEEP_REASON = '命令嵌套层级超过 8 层，无法判定安全性——按危险命令处理';

/** 危险命令识别命中的 ask 载荷增量位（reason + 结构位——两者同出本函数，面板不复判） */
export interface DangerousCommandAskFields {
  /** 理由行（人面句——面板「理由：」标签 + 斜体理由直用） */
  readonly reason: string;
  /** 结构位（仅超帽命中形缺席——无成员可归） */
  readonly dangerousCommand?: { readonly member: DangerousCommandMember };
}

/**
 * 危险命令识别结论 → ask 载荷增量位（守门 (6) 装配位与 /approval explain 干跑同源取词）：
 * 有成员 → reason「已知危险命令：<成员人面词>」+ 结构位携 D 序首员（面板只消费「是否
 * 命中」）；仅超帽 → reason 取超帽定句、结构位缺席。
 */
export function dangerousCommandAskFields(recognition: DangerousCommandRecognition): DangerousCommandAskFields {
  if (recognition.members.length === 0) {
    return { reason: DANGEROUS_COMMAND_NESTED_TOO_DEEP_REASON };
  }
  const names = recognition.members.map((member) => DANGEROUS_COMMAND_MEMBER_NAMES[member]).join('、');
  return {
    reason: `${DANGEROUS_COMMAND_REASON_PREFIX}${names}`,
    dangerousCommand: { member: recognition.members[0]! },
  };
}

/**
 * on-request 免问判据的输入（守门行 (5′) 位与 /approval explain 干跑共用的
 * 纯函数入参——两处不得各写一份判据）。
 */
export interface OnRequestExemptionInput {
  /**
   * 当前审批策略档（守门行取 approval.policyMode 现值——取值器形下每次工具调用
   * 现取本会话 fold 现值 ?? boot；干跑取当前态注入值〔/approval explain——聚焦
   * 会话现值 ?? boot〕）
   */
  readonly policyMode: ApprovalPolicyMode;
  /**
   * 沙箱档现值（2026-12-07 全自动审批策略值批——04 §9 L350 主控补充注〔承甲路 A1–A3〕①：
   * 免问纯函数入参携沙箱档现值，守门行与 explain 同读会话 fold 现值 ?? boot 解析值
   * ——与档位轴同律）。**只有 `auto-approve` 分支读本位**（围禁面之外的工具仅当
   * 沙箱档 = danger 放行）；ask / on-request / never 三档不读——缺席按「沙箱在座」读
   * （旧调用形零变：三档结论不因本位缺席而变）。
   */
  readonly sandboxMode?: SandboxMode;
  /** 工具名（宿主面统一词汇——围禁面名册按名判，名级） */
  readonly toolName: string;
  /**
   * 工具实参（undefined = 无实参语境——explain 干跑「按无升权申请判」与无
   * 会话语境的管道调用同形：视同无升权申请）
   */
  readonly args: Record<string, unknown> | undefined;
  /**
   * 危险命令识别结论（04 §9 L350 本日批注 ② 判据四——2026-12-05 YOLO 线 Stage 2b-①
   * 就位）：在场 = 命中（含仅超帽命中形——members 空集而 depthCapped 真）；缺席 =
   * 未命中或非 bash 调用。守门行携 recognizeDangerousCommand 现值；explain 干跑携
   * 对命令原文的识别结论。判据四只看「是否命中」，不消费成员集。
   */
  readonly dangerousCommand?: DangerousCommandRecognition;
}

/**
 * 免问判据未免的原因闭集（/approval explain 档位分支的呈现依据——explain
 * 不另写判据，只按本值选结论行；守门行不消费本值、照入 (6) 即可）。
 */
export type OnRequestAskCause =
  /** 当前档 = ask：无命中照问照审（沿旧） */
  | 'policy-ask'
  /** 当前档 = never：直接拒、不发起问询 */
  | 'policy-never'
  /**
   * 工具不在围禁面名册（宿主侧 write／exec 档工具）：on-request 档——照问、与 ask 档
   * 同形；auto-approve 档——沙箱在座时不免（守门 (6) 恒拒位直接拒、不问）
   */
  | 'outside-confinement-surface'
  /** on-request 档且在围禁面，但携升权申请——升权请求恒触发审批 */
  | 'escalation-request'
  /**
   * on-request 档 × 围禁面 × 无升权申请，但危险命令识别命中（判据四——04 §9 L350
   * 本日批注 ②：保守多问方向，命中照入 (6)；ask 载荷携「已知危险命令」理由）
   */
  | 'dangerous-command';

/** 免问判据结论：免问（携放行来源标注）或未免（携原因） */
export type OnRequestExemption =
  | { readonly exempt: true; readonly reason: typeof POLICY_ON_REQUEST_REASON | typeof POLICY_AUTO_APPROVE_REASON }
  | { readonly exempt: false; readonly cause: OnRequestAskCause };

/**
 * on-request 免问判据（纯函数——04 §9 ④ 评估序定形块 R190 对端注 + 追注「免问
 * 射界口径」、⑤ explain 追注「explain 与免问位共用，非第二实现」）：当前档 +
 * 工具名 + 实参 → 是否免问及原因。判据四条（全真才免）：
 * 1. 策略档 = on-request（ask／never 两档不经免问位——行为零变）；
 * 2. 本调用落在围禁面（**名级**——sandbox.ts SANDBOX_CONFINED_SURFACE 名册：
 *    fs 写族 ∪ 沙箱 exec 腿）；宿主侧 write／exec 档工具（插件安装／装载／
 *    卸除／开关／更新、技能管理、会话控制、浏览器、记忆、工作树等——不在围禁
 *    模型内）不在受托范围，照入 (6)、与 ask 档同形；要免问走策略表 allow 条目；
 * 3. 无升权申请（携 sandbox_permissions／justification 意图离开沙箱，不在
 *    「沙箱内」受托范围——升权请求恒触发审批；成对残缺坏形同样按「携申请」
 *    处理，fail-closed 方向）；
 * 4. 非危险命令识别命中（终裁 1 判据 (b)——2026-12-05 YOLO 线 Stage 2b-① 就位，
 *    04 §9 L350 本日批注 ②：危险命令识别 v1 闭集〔safety/dangerous-command〕命中
 *    即不免问、照入 (6)；保守多问方向——误判 = 多问、漏判 = 免问直跑）。
 * 消费位两处：守门行 (5′) 位（携真实实参与识别现值）与 /approval explain 干跑
 * （实参缺席 = 按无升权申请判；识别结论按命令原文现算）。免问位之前的评估序步
 * （deny／carve-out／read 放行／工具腿必拒 (3′)／危险命令越过 allow (3″)／策略表
 * allow／fence 前核／fs 零目标）不在本函数——那是前序步，守门行执法、explain 按
 * 命中呈现；本函数只答「无前序命中时当前档放不放行」。
 */
export function adjudicateOnRequestExemption(input: OnRequestExemptionInput): OnRequestExemption {
  // —— auto-approve 档（2026-12-07 全自动审批策略值批——04 §9 L317 本日「沙箱说了算」
  // 补充注 ①：不发起任何审批问询；围禁面内一律放行〔含已知危险命令——判据四只辖
  // on-request〕；围禁面之外——无沙箱放行、沙箱在座不免）——
  if (input.policyMode === 'auto-approve') {
    // 判据三保留（唯一保留的判据）：携升权申请 → 不免（升权单问位 / 工具腿问询处置——
    // auto-approve 不授沙箱外权限）；成对残缺坏形同样按「携申请」处理
    if (carriesEscalationRequest(input.args)) {
      return { exempt: false, cause: 'escalation-request' };
    }
    if (isSandboxConfinedTool(input.toolName)) {
      return { exempt: true, reason: POLICY_AUTO_APPROVE_REASON };
    }
    // 围禁面之外（宿主侧 write / exec 档工具、MCP 动态面）：仅当沙箱档 = danger 放行
    return input.sandboxMode === 'danger'
      ? { exempt: true, reason: POLICY_AUTO_APPROVE_REASON }
      : { exempt: false, cause: 'outside-confinement-surface' };
  }
  // 判据一：策略档 = on-request（其余两档按档位给因——explain 的 never 分支
  // 与 ask 分支据此选结论行）
  if (input.policyMode !== 'on-request') {
    return { exempt: false, cause: input.policyMode === 'never' ? 'policy-never' : 'policy-ask' };
  }
  // 判据二：本调用落在围禁面（名册判、名级——宿主侧工具不享免问）
  if (!isSandboxConfinedTool(input.toolName)) {
    return { exempt: false, cause: 'outside-confinement-surface' };
  }
  // 判据三：无升权申请（携申请意图离开沙箱——照入 (6)）
  if (carriesEscalationRequest(input.args)) {
    return { exempt: false, cause: 'escalation-request' };
  }
  // 判据四：非危险命令识别命中（命中 = 识别结论在场——含仅超帽命中形）
  if (input.dangerousCommand !== undefined) {
    return { exempt: false, cause: 'dangerous-command' };
  }
  return { exempt: true, reason: POLICY_ON_REQUEST_REASON };
}

/** 内置默认 carve-out 条目（04 §8 例示：.git 转只读 + .env 族遮罩——含单层 glob 两形） */
export const DEFAULT_CARVE_OUT_ENTRIES: readonly CarveOutEntry[] = [
  { pattern: '.git', effect: 'deny', note: '版本库元数据默认只读' },
  { pattern: '.env', effect: 'deny', note: '环境变量敏感文件' },
  { pattern: '*.env', effect: 'deny', note: '环境变量敏感文件（glob）' },
  { pattern: '.env.*', effect: 'deny', note: '环境变量敏感文件（glob）' },
];

/** 守门行选项 */
export interface SafetyGateOptions {
  /** 审批服务（fs 写审批与升权审批共用，summary 区分） */
  readonly approval: ApprovalService;
  /**
   * B1 呈现消毒器（04 §9 ①呈现消毒律——04 §7 出口治理③ 值基腿同蒙）：
   * toolCall.arguments 组装进 ask 载荷前过本消毒器（敏感值遮蔽）。缺席 =
   * 原值透传（**消毒降级**——值基面不可及的单会话测试形；装配位应注入与
   * 工具管道 update 出口同源的值基腿，消毒诚实律同款）。
   */
  readonly scrubForPresentation?: (args: Record<string, unknown>) => Record<string, unknown>;
  /**
   * 本行执法归属会话（批 19c-1 会话归属过滤）：守门行是 per-session 装配
   * （assembleOpenTools 每会话各装一行，经共享 dispatch 全局订阅本词）——
   * 归属位在场时，他会话的工具调用本行让棒（调 next 交棒，不执法不产生
   * 审批交互）。缺省缺席 = 不过滤（单会话测试形 / 无会话语境——判据缺席
   * 不歧视）。in-process 子代理真工厂首例：同栈父子两会话并存，无本位则
   * 同一 write toolCall 被父子两行各问一次（双审批对缺陷——19c-1 修复）。
   */
  readonly sessionId?: string;
  /** 工作区根（会话不可变 cwd；相对路径锚点） */
  readonly workspace: string;
  /**
   * 当前生效档位取值器（三级解析产物；每次预检取最新——会话 override 即时
   * 生效；可选 sessionId 形参 = per-session 解档〔2026-09-17 会话档位切换
   * 面批 F2 M1 穿线——闭包侧 fold(input.sessionId)〕；缺席 = boot 解析值
   * fallback〔M2〕。既有零参闭包经签名可选参继续可赋值——向后兼容）。
   */
  readonly mode: (sessionId?: string) => SandboxMode;
  /**
   * 同源可写根提供器（六役 A1 复核 blocker 收口——守门行与 fence 同根集
   * 单源）：在场时评估序 (2) carve-out 判定与 (5) fence 前核改走本提供器
   * （grantedRoots 已在其中并入——授予域写按「在根内」判定、不被误判
   * outside-roots 交棒〔防「守门判 outside 交棒、fence 却放行」的审批旁路〕
   * ：ask／never 档照走审批对，on-request 档授予域属可写根、其 fs 写入 (5′)
   * 免问位——围禁面内）；缺省回落 deriveWritableRoots 推导（单会话测试形 /
   * 无授予语境行为不变）。装配位应传与 fs fence 完全同一的 createRootsProvider
   * 产物（同闭包同 live 源）。可选 sessionId 形参同 mode 位（F2 M1 穿线——
   * provider 内部转 mode(sessionId)）。
   */
  readonly writableRoots?: (sessionId?: string) => string[];
  /**
   * 会话授予根 live 取值器（wt 挂账批——授予根 `.git` 同律遮蔽）：worktree
   * 产物根随会话 create/grant 动态到场，快照形会漏授予，故 live 现取。在场
   * 时每次预检按授予根构造 `.git` 动态 carve-out 节点（canonical
   * join(授予根, `.git`)）并入 (2)/(5) 判定表——worktree 形产物根的 `.git`
   * 是 gitdir 指针**文件**（非目录），篡改指针 = 重定向该 worktree 全部 git
   * 元数据面（间接改版本史），与 workspace 锚 `.git` 节点同律恒不可写（任何
   * 档含 danger；授予扩「批了能成」的域、不扩版本史面）。缺省缺席 = 无授予
   * 面行为不变（单会话测试形）。装配位应传与 fence/bash 工具同一 live 源。
   */
  readonly grantedRoots?: () => string[];
  /** carve-out 例外条目（缺省内置 .git/.env 条目；传 [] 显式关闭——只关例示面，数据目录条恒在） */
  readonly entries?: readonly CarveOutEntry[];
  /**
   * 数据目录恒排除位（04 §7/§8 遗漏审计批补钉——2026-09-06）：宿主状态根
   * （~/.berry-agent/ 或 env 覆盖位），任何档含 danger 恒不可写（danger 档
   * 根 = 路径分隔符全盘，数据目录恒在根内——防「写 enabled.yaml 自授开关」
   * 的 04 §14 信任锚绕过）。路径单源 persist.resolveDataDir()，host 装配批
   * （批 12）接线注入；safety 不 import persist（DAG 边表），故必填注入而非
   * 自取——漏接 = typecheck 红，fail-loud 不留静默洞。不可经 entries=[] 关闭。
   */
  readonly dataDir: string;
  /**
   * 跨会话工具策略表（04 §9 粘性第 3 款 + 2026-09-11 审批分档批定形块③④
   * ——双面 advisory：allow 条目免问 / deny 条目硬拒）：deny 命中硬拒 block
   * （评估序 (1) 最先短路——reason `policy-deny:<条目序>`，不可被任何后续
   * 面翻转：sticky always / allow 命中 / policy never / sandbox danger 全
   * 不豁免）；allow 命中即跳过写审批直接放行本行（评估序 (4)——只影响
   * 「问不问」：fence/根推导/执行段照走，carve-out 硬拒面不受影响〔硬拒
   * 判定序 (2) 在后但两序位无交叉命中面〕）。条目落用户配置层
   * （tool-policy.json——存储读写接线在 host 件，装配注入活数组引用——TTL
   * 过期由引擎逐调用判定）。缺省无 = 功能关闭。
   */
  readonly toolPolicy?: readonly ToolPolicyEntry[];
  /**
   * 计划准入态写门回调（③B 批，04 §9 ⑧——插入评估序 (2) carve-out 之后、(3) read 放行之前）：
   *  - 返回 `{ action: 'exempt', allowReason }`：计划专用工具按 id 白名单豁免写门且不入审批队列；
   *  - 返回 `{ action: 'block', reason }`：非 Inactive 态拦截 write / exec 及未申报 effect 工具
   *    （YOLO 与各审批档不豁免，硬拒落 `gate/decision`）；
   *  - 返回 `undefined`：不干预，继续走 (3) read 放行及后续审批序。
   */
  readonly planWriteGate?: (input: {
    readonly tool: ToolDefinition;
    readonly sessionId?: string;
  }) =>
    | { readonly action: 'exempt'; readonly allowReason: string }
    | { readonly action: 'block'; readonly reason: string }
    | undefined;
}

/**
 * 从写类工具参数提取目标路径集合（相对路径保持原样，统一由本行锚 workspace）。
 * 未知工具返回空（本行的路径语义只覆盖 fs 写族；其余 write-effect 工具走
 * 整名审批，无路径可提取）。
 */
function extractWritePaths(toolName: string, args: Record<string, unknown>): string[] {
  if (toolName === 'write') {
    // write 工具：单目标 path 参数
    return typeof args.path === 'string' ? [args.path] : [];
  }
  if (toolName === 'edit') {
    // edit 工具：apply_patch 补丁文本（多文件操作段，逐段提取路径）；Move to
    // 段的 dest 同入写集（写 dest 是物理写——审批/沙箱面不可漏）；补丁格式
    // 错不在本行的管辖面——放行给 edit 工具自身报 FS_PATCH_FAILED
    const patch = typeof args.patch === 'string' ? args.patch : '';
    try {
      return parseApplyPatch(patch).flatMap((op) =>
        op.kind === 'update' && op.moveTo !== undefined ? [op.path, op.moveTo] : [op.path],
      );
    } catch {
      return [];
    }
  }
  return [];
}

/** bash ask 摘要命令文本截断帽（字符数——长命令不刷屏审批面板；超帽截断加省略号披露） */
const BASH_SUMMARY_COMMAND_CAP = 80;

/**
 * bash ask 摘要的命令文本整形（64 轮件 E）：内部空白（含换行——heredoc/多段
 * 命令）折叠为单空格（摘要位是人可读一行，非审计原文——命令原文的 durable
 * 载体在工具调用参数，不因摘要整形丢失），超帽（BASH_SUMMARY_COMMAND_CAP）
 * 截断加省略号披露——非静默截断。
 */
function commandTextForSummary(command: string): string {
  const collapsed = command.replace(/\s+/g, ' ').trim();
  // 超帽截断：首帽长字符 + 省略号（截断事实可见，读者知有下文）
  return collapsed.length > BASH_SUMMARY_COMMAND_CAP ? `${collapsed.slice(0, BASH_SUMMARY_COMMAND_CAP)}…` : collapsed;
}

/**
 * 安装安全守门行（tools_pre_execute 守门段首位——装配根先于其余守门者注册）。
 * @returns 退订闭包（装配层经 scope.effect 组合生命周期）
 *
 * carve-out 判定表在装配期钉死（glob「先展开再遮罩」的展开时刻在此）——
 * 会话中途新建的 .env 新文件不追溯遮罩（诚实语义；要再遮罩须换条目重装）。
 */
export function installSafetyGate(dispatch: EventDispatch, opts: SafetyGateOptions): () => void {
  const workspace = canonicalPath(opts.workspace);
  // 数据目录恒排除条（04 §7）：无条件追加于用户 entries 之后——entries=[] 关
  // 闭的是 .git/.env 例示面，本条不随装配裁量关闭（恒 = 平台底线）。pattern
  // 为绝对路径（resolveDataDir 产物），buildCarveOutTable 内展开即其自身
  const entries: readonly CarveOutEntry[] = [
    ...(opts.entries ?? DEFAULT_CARVE_OUT_ENTRIES),
    { pattern: opts.dataDir, effect: 'deny', note: '数据目录（04 §7——宿主状态根，任何模式含 danger 恒不可写）' },
  ];
  const carveTable = buildCarveOutTable(workspace, entries);
  const approval = opts.approval;
  // B1 呈现消毒器（seam 缺席 = 原值透传——消毒降级档，见 SafetyGateOptions 注）
  const scrubForPresentation = opts.scrubForPresentation ?? ((args: Record<string, unknown>) => args);

  const handler = async (input: GateInput, next: (value: GateInput) => Promise<GateInput>): Promise<GateInput> => {
    // 会话归属过滤（批 19c-1）：归属位与调用位双在场且相异 = 他会话的工具
    // 调用——本行让棒（不执法不产生审批交互，交棒给归属行）。双缺席任一 =
    // 无会话判据语境（单会话测试形 / 无会话管道调用），不过滤保持旧行为。
    if (opts.sessionId !== undefined && input.sessionId !== undefined && input.sessionId !== opts.sessionId) {
      return next(input);
    }
    // per-session 解档（F2 M1）：本行归属过滤后按调用方会话锚取档——闭包侧
    // fold(input.sessionId) 现值；缺席 = boot 解析值（M2 fallback 闭包内自处）
    const mode = opts.mode(input.sessionId);
    const tool: ToolDefinition = input.tool;

    // fs 写族判定与沙箱 exec 腿判定同取围禁面名册单源（SANDBOX_CONFINED_SURFACE
    // ——fs 写族面即策略引擎 FS_WRITE_TOOLS 同一对象；`bash` 名唯一处在名册
    // execLegs）：本行不另写工具名字面量，免问判据（名册）与族分派（取参／
    // 路径提取）同源不漂移
    const isFsFamily = SANDBOX_CONFINED_SURFACE.fsFamily.has(tool.name);
    // canonical 写目标集一次提取（fs 族）：deny 匹配 / fence 前核 / 粘性指纹
    // 三消费点共用（相对路径锚 workspace、符号链解析与 fence 同源）
    const canonicalWritePaths = isFsFamily
      ? extractWritePaths(tool.name, input.args).map((p) => absolutize(workspace, p))
      : [];
    // bash 命令原文单源提取（64 轮件 E）：策略表执法穿线（(1)）/ 词干草案 /
    // ask 摘要三消费点共用（取参位 = args.command——与 plugins/exec/bash.ts
    // 参数面同源，呈现/执法/落表不漂移）。非沙箱 exec 腿工具或坏参（非字符
    // 串）= undefined：策略表 bash 面恒 miss、无草案照问（fail-closed 方向无害）
    const bashCommand =
      isSandboxExecLeg(tool.name) && typeof input.args?.command === 'string' ? input.args.command : undefined;

    /* ---- (1) 工具策略表 deny 面（04 §9 定形块④评估序①——最先短路） ---- */
    // 匹配一次全表持有：引擎 deny 优先律（首个 deny 命中即终局返回）——deny
    // 序位在 carve-out / read 放行 / allow 免问 / ask 全部之前，**不可被任何
    // 后续面翻转**（sticky always / allow 命中 / policy never / sandbox danger
    // 全不豁免——deny 是用户主权裁决，其余面无权翻案）。deny 可拦 read 档
    // 工具（(1) 先于 (3)：「此工具永拒」的用户主权语义自然覆盖只读工具——
    // read 档免审 ≠ 免策略表）。deny 拒不产生 approval 对（短路在 ask 之前
    // ——粘性命中无审批对同律），reason policy-deny:<条目序> 落 gate/decision。
    const hit =
      opts.toolPolicy !== undefined && opts.toolPolicy.length > 0
        ? matchToolPolicy(
            opts.toolPolicy,
            isFsFamily
              ? {
                  tool: tool.name,
                  // 档位取值：注册面归一（04 §9 定形块②反转）后应恒在场；类型
                  // 位缺省兜底 = exec（未知缺省最危律同律——守门行自身防御与
                  // 注册面归一同向，双保险）
                  effect: tool.effect ?? 'exec',
                  writePaths: canonicalWritePaths,
                  workspace,
                }
              : {
                  tool: tool.name,
                  effect: tool.effect ?? 'exec',
                  // bash 族执法穿线（04 §9 定形块③ bash 词干条目）：非 fs 分支
                  // 携命令原文（bashCommand 单源——上方一次提取，执法/草案/摘要
                  // 三消费位同源不漂移），bash 条目（allow/deny 双向）经剥壳词干
                  // 判定命中。缺席不携带：引擎按空命令恒 miss → 照问照审
                  // （fail-closed 方向无害——与 explain 干跑面〔approval-cmd〕
                  // 的 bashCommand 输入形同裁决，呈现面与执法面不漂移）
                  ...(bashCommand !== undefined ? { bashCommand } : {}),
                },
            Date.now(),
          )
        : undefined;
    if (hit !== undefined && hit.entry.decision === 'deny') {
      input.outcome = {
        action: 'block',
        reason: `${sandboxDenialMarker(mode)} ${tool.name} 命中工具策略表 deny 条目 ${policyHitNote(hit)}${hit.entry.reason !== undefined ? `（${hit.entry.reason}）` : ''}——用户主权硬拒，任何面不可翻转（解除唯手删条目）。`,
      };
      return input; // 不调 next：短路整链（deny 优先律——硬拒）
    }

    /* ---- read-only 档让棒（04 §9 ④ 评估序定形块 L350 四／五／六追注——2026-12-03 清偿二批） ---- */
    // 让棒位**下移到 (1) deny 之后**、且**只辖围禁面**（fs 写族 ∪ 沙箱 exec 腿——名册
    // 单源 isSandboxConfinedTool）。修前位在一切判定之前、不辨工具：read-only 下
    // 宿主侧 write／exec 档工具（插件安装、会话控制等）即便命中策略表 deny 条目
    // 也不拦、不问、照达——让棒即无审放行。让棒的正当性来自「fence 替用户拦着」，
    // 宿主侧工具不在围禁模型内，不在受让范围。
    // 让棒后：fence 以空根拒全量写、bash 受只读围禁；携升权申请的 bash 交工具腿
    // 审批照问。(2) carve-out / (5) fence 前核对围禁面在 read-only 下不在本序内
    // 跑（交棒后由工具腿与 fence 自己拒）——保持零审批交互。
    if (mode === 'read-only' && isSandboxConfinedTool(tool.name)) {
      // 计划准入态防绕过（04 §9 ⑧）：read-only 让棒的正当性来自「fence 空根 / 只读围禁替用户拦着」；
      // 携升权申请的围禁面调用（如 read-only 下 bash 携 sandbox_permissions 试图升权写）意图离开
      // read-only 围禁，不得借让棒绕过计划写门
      if (opts.planWriteGate !== undefined && carriesEscalationRequest(input.args)) {
        const planVerdict = opts.planWriteGate({ tool, sessionId: input.sessionId });
        if (planVerdict?.action === 'block') {
          input.outcome = { action: 'block', reason: planVerdict.reason };
          return input;
        }
      }
      return next(input);
    }

    /* ---- (2) carve-out 判定（fs 族写路径；任何档含 danger 照走——硬拒） ---- */
    // 授予根 .git 动态 carve-out 节点（wt 挂账批——授予根 .git 同律遮蔽）：
    // 授予根随会话 grant 动态到场，装配期表不可见——每次预检 live 现取追加，
    // (2) 硬拒位与 (5) fence 前核位同表消费（同一次预检一张表）。追加位安全
    // 性两依据：① entries 模式恒 workspace 锚（相对 pattern 展开 / 绝对
    // dataDir），而生产授予根 = worktree 服务「仓同级 <仓目录名>-worktrees/」
    // 派生位——两锚域不相交，静态表不可能产生命中授予根 .git 的（更浅 allow）
    // 节点把动态 deny 短路（resolveWritability 按数组序首命中——动态节点尾
    // 追加不参与重排序，安全性以「静态表无同域节点」为前提而非排序位）；②
    // 生产唯一装配位（conversation-stack → assembleOpenTools）不注入 entries
    // ——entries 是测试/扩展预留面，生产恒缺席。两依据下无需参与
    // buildCarveOutTable 的最具体优先重排序。缺省无授予面零变形（直接持静态表引用）。
    const liveCarveTable: readonly CarveOutNode[] =
      opts.grantedRoots !== undefined
        ? [
            ...carveTable,
            ...opts.grantedRoots().map((root) => {
              const gitPath = canonicalPath(join(root, '.git'));
              return {
                path: gitPath,
                effect: 'deny' as const,
                entry: {
                  pattern: gitPath,
                  effect: 'deny' as const,
                  note: '授予根版本库元数据默认只读（worktree 形 = gitdir 指针文件）',
                },
              };
            }),
          ]
        : carveTable;
    if (isFsFamily) {
      // 同源可写根（六役 A1——SafetyGateOptions.writableRoots 注）：与 fence
      // 同一 provider，授予根并入后两序判定同根集；缺省回落推导。
      // sessionId 穿线（F2 M1）——provider 内部转 mode(sessionId) 同源解档
      const roots =
        opts.writableRoots !== undefined ? opts.writableRoots(input.sessionId) : deriveWritableRoots(workspace, mode);
      // 逐路径独立判定：任一 deny 命中即整调用硬拒（多文件补丁不部分放行）
      for (const rawPath of extractWritePaths(tool.name, input.args)) {
        // 与 fence 同源的 canonical 化（相对锚 workspace、最近存在祖先解析符号链）
        const absPath = absolutize(workspace, rawPath);
        const verdict = resolveWritability(absPath, roots, liveCarveTable);
        if (!verdict.allowed && verdict.kind === 'carve-out') {
          const node = verdict.matched!;
          // 硬拒回执（04 §8 定形）：denial marker + 命中条目——无升权 hint
          // （不存在「升到哪档能写」，任何档恒不可写——引导升权即引导徒劳）
          input.outcome = {
            action: 'block',
            reason: `${sandboxDenialMarker(mode)} ${rawPath} 命中 carve-out 恒排除条目 ${node.entry.pattern}${node.entry.note ? `（${node.entry.note}）` : ''}——任何档（含 danger）恒不可写，无升权出路。`,
          };
          return input; // 不调 next：短路整链（守门段 block 语义）
        }
      }
    }

    /* ---- (2.5) 计划准入态写门（04 §9 ⑧ ③B 批——评估序 (2) carve-out 之后、(3) read 放行之前） ---- */
    // (3) read 放行与 (5′) 沙箱内免问位均在它之后，均不能绕过计划门；硬 deny 与 carve-out 仍优先。
    // 计划专用工具按白名单返回 exempt（不入审批队列，审计仍落 gate/decision）；其余 write/exec/未申报
    // effect 在非 Inactive 三态硬拒 block（YOLO 与各审批档不豁免）。
    if (opts.planWriteGate !== undefined) {
      const planVerdict = opts.planWriteGate({ tool, sessionId: input.sessionId });
      if (planVerdict !== undefined) {
        if (planVerdict.action === 'exempt') {
          input.allowReason = planVerdict.allowReason;
          return next(input);
        }
        input.outcome = { action: 'block', reason: planVerdict.reason };
        return input; // 不调 next：短路整链（计划写门硬拒，不进入审批队列）
      }
    }

    /* ---- (3) read 档放行（04 §9 定形块④评估序③：显式声明 read 才有宽档） ---- */
    // 本行只管写/执行意图（03 §2.3 effect 面）：write/exec 同走审批链——
    // exec 档不留审批旁路；未声明效果面工具经注册面归一（04 §9 ②缺省反转
    // ?? 'exec'）已恒为 exec 档，不经本位放行
    if (tool.effect === 'read') return next(input);

    /* ---- (3′) 工具腿必拒不问（04 §9 L350 本日批注 ④——2026-12-05 YOLO 线 Stage 2b-①） ---- */
    // 04 §8 腿一（.git 重定向目标扫描）与腿三（git push 外推截获）的判定上提到本位
    //（紧随 (3) read 放行、先于 (4) allow 免问——先于一切审批交互）：修前两腿只在
    // bash 工具腿（晚于守门 (6)——`ask` 档先弹审批、批准后始遭硬拒，空耗审批对）。
    // 命中 → block 短路整链：reason = `[码] 报文`（码前缀形同工具腿抛错编码形，报文
    // 与工具腿同源——safety/tool-leg-denial 单源）；不叠沙箱拒绝标记、不带升权提示
    //（任何档无升权出路）；不调 approval.ask、不落粘性、不盖免问标注。词法解析锚 =
    // 工具实参 `cwd`（缺席 = 工作区根——与工具腿同一入参）。工具腿保留同源复判
    //（纵深——read-only 让棒路在 (1′) 已交棒、不经本位，硬拒由工具腿兜底）。
    // 连带：`git push` 自此不入 (6)；既有落表的 `bash git push` 类死条目恒不命中
    //（不清理——04 §9 L354「文件即用户资产」律）。
    if (bashCommand !== undefined) {
      const cwdAnchor = typeof input.args?.cwd === 'string' ? input.args.cwd : workspace;
      const legDenial = adjudicateToolLegDenial(bashCommand, cwdAnchor);
      if (legDenial !== undefined) {
        input.outcome = { action: 'block', reason: toolLegDenialText(legDenial) };
        return input; // 不调 next：短路整链（工具腿必拒——不产生审批交互）
      }
    }

    // 危险命令识别（04 §9 L350 本日批注 ② v1 闭集——词法层纯函数现算；非 bash 调用
    // 或坏参 = 未命中）：两个消费位——(3″) 越过 (4) allow 免问、(5′) 判据四。
    // 命中含「仅超帽命中」形（members 空集而 depthCapped 真——深度帽 8 fail-closed）
    const dangerousCommand = bashCommand !== undefined ? recognizeDangerousCommand(bashCommand) : undefined;

    /* ---- (3″) 危险命令识别命中不被 (4) allow 免问（04 §9 L350 主控补充注 (p)） ---- */
    // 命中调用越过 (4)：同词干良性命令落表的允许条目（如对 `git stash` 选「总是
    // 批准」所落的 `bash git stash`）不得覆盖危险形（`git stash drop` / `git stash
    // clear`）——不同此则判据四形同虚设（(4) 先于 (5′)，落表条目一命中即免问）。
    // (1) deny、(2) carve-out、read-only 让棒仍在其前（危险命令的 deny 条目照常硬拒）。

    /* ---- (4) allow 命中免问（评估序④：策略表 allow 条目 + 偏序档位判） ---- */
    // 命中审计（04 §9 ④）：放行来源标注 policy-allow:<条目序> 落 GateInput
    // ——管道 recordGate 承接进 gate/decision 的 reason 位（免问放行仍可审计
    // ——不产生 approval 事件对，来源在此标注）
    // (3″) 只辖 ask / on-request（2026-12-07 全自动审批策略值批——04 §9 L350 本日批注 ②
    // + 主控补充注〔承乙路 S5〕③）：auto-approve 下该步不出——危险命令命中而落表
    // allow 命中时 (4) 照放行、章词 policy-allow:<条目序>（前序步同形）
    const autoApprove = approval.policyMode === 'auto-approve';
    if (hit !== undefined && (dangerousCommand === undefined || autoApprove)) {
      input.allowReason = policyHitNote(hit);
      return next(input);
    }

    /* ---- (5) fence 前核（审批对与免问位同为「可执行动作」而设——fence 必拒的不问） ---- */
    // 审批前先核 fence 面：任一写目标在可写根外 = fence 必拒（本行不问——
    // 审批对为可执行动作而设，防「批了又被 fence 拒」的空转交互）
    if (isFsFamily) {
      // 同源可写根（六役 A1——同 (2) 位）：授予根在根集内 = 不属 fence 拒绝
      // 面 → 照走后续序位（根集并入只扩「批了能成」的域）：ask／never 两档
      // 授予域写仍必问（入 (6) 审批对）；on-request 档授予域属可写根——其
      // fs 写落在围禁面内、由 (5′) 免问位放行（04 §9 ④ L350 再追注 ⑤：
      // 「授予域写仍过审批对」自此限 ask／never 两档读）。
      // sessionId 穿线（F2 M1）——(2) 位同源同参
      const roots =
        opts.writableRoots !== undefined ? opts.writableRoots(input.sessionId) : deriveWritableRoots(workspace, mode);
      const outside = canonicalWritePaths.some((p) => {
        const verdict = resolveWritability(p, roots, liveCarveTable);
        return !verdict.allowed && verdict.kind === 'outside-roots';
      });
      // fence 的拒绝面，本行不重复拦、亦不盖免问标注（免问位只放行「批了能
      // 成」的沙箱内动作——fence 面与可写根判定不因 on-request 改变）
      if (outside) return next(input);
    }

    // fs 族零目标不变量（04 §9 2026-10-19 挖掘 68 轮件 D 批注）：审批对为可执行
    // 动作而设——edit 坏补丁等解析失败折零写集时动作必败（工具自报
    // FS_PATCH_FAILED；上方 extractWritePaths 既有管辖面句：补丁格式错不在
    // 本行的管辖面——放行给 edit 工具自身报），立审批对既呈失实摘要
    // （「写入 0 个目标」）又是批亦无用的空转交互（批了工具也报解析失败）。
    // 写集空即旁路 next 交工具自报：不 ask、不落粘性指纹（空 target 键
    // 无授权语义，不入账即不污染粘性面）。R190 起本早返上移到免问位之前
    // ——免问位同受「可执行动作」辖：零写集调用不盖 policy-on-request 标注
    // （动作必败，免问标注会失实为「策略放行了它」）；对 ask／never 两档
    // 是无副作用的纯前移（原位置之前的词干／草案计算零副作用）。
    if (isFsFamily && canonicalWritePaths.length === 0) return next(input);

    /* ---- (5′) on-request 沙箱内免问（04 §9 ④ 评估序 R190 对端注 + 追注「免问射界口径」） ---- */
    // 判据是纯函数 adjudicateOnRequestExemption（上方定义——与 /approval
    // explain 干跑共用，非第二实现）。判据四条全真才免：
    // 一、策略档 = on-request（ask／never 两档不经本位——行为零变）；
    // 二、本调用落在围禁面（名册判、名级——fs 写族 ∪ 沙箱 exec 腿）：宿主侧
    //     write／exec 档工具不在受托范围，照入 (6)、与 ask 档同形（免问只免
    //     「沙箱替用户看着」的动作，不卸宿主侧工具的唯一护栏；要免问走策略
    //     表 allow 条目——(4) 位已在前短路）；
    // 三、无升权申请——携 sandbox_permissions／justification 的调用意图离开
    //     沙箱，不在「沙箱内」受托范围，照入 (6) ask（升权请求恒触发审批；
    //     04 §8 严格变宽升权的工具腿审批照常在后）。成对残缺的坏形同样按
    //     「携申请」处理——入 (6) 问询而非免问（fail-closed 方向）。
    // 四、非危险命令识别命中（终裁 1 判据 (b)——2026-12-05 YOLO 线 Stage 2b-①
    //     就位，04 §9 L350 本日批注 ②）：危险命令识别 v1 闭集命中即照入 (6)
    //     （保守多问方向——无沙箱下免问直跑是 YOLO 固有风险，判据四收之）。
    // 已入硬拒表的动作（04 §8 腿一 / 腿三 git push 等）：自在 (3′) 先于本位硬拒
    //（不再先落放行章再被工具腿拒）；read-only 让棒路不经本序位，硬拒由工具腿
    // 同源复判给出。
    // 放行：不调 approval.ask、不产审批对（无 asked／decided——审计诚实）；
    // 来源标注落 allowReason → gate/decision reason 位（可分辨「谁放的行」）。
    // 策略档输入 = approval.policyMode **现值**（2026-12-05 YOLO 线 Stage 1——04
    // §9 L350 ①：取值器形下每次工具调用现取本会话 fold 现值 ?? boot 解析值，
    // 修前为构造期常量；读失败〔fold 坏词抛 APPROVAL_POLICY_INVALID〕在此直抛
    // → 管道守门异常 TOOL_GATE_FAILED fail-closed 拒执行——执法位读失败不降级）。
    const exemption = adjudicateOnRequestExemption({
      policyMode: approval.policyMode,
      sandboxMode: mode,
      toolName: tool.name,
      args: input.args,
      ...(dangerousCommand !== undefined ? { dangerousCommand } : {}),
    });
    if (exemption.exempt) {
      input.allowReason = exemption.reason;
      return next(input); // 放行交棒（fence／执行段照走——免问只免「问」）
    }

    /* ---- 升权单问律（04 §9 L350 本日批注 ③——2026-12-05 YOLO 线 Stage 2b-①） ---- */
    // 对沙箱 exec 腿（围禁面名册 execLegs——现恰 `bash`）携升权申请的调用：全链恰一次问询。
    // (a) 先按 04 §8 严格变宽规则做静态校验（与工具腿同一纯函数 checkEscalationArgs：
    //     成对非空 / 目标合法 / 严格变宽）——不过 → **直接 block 不问**，reason =
    //     `[SANDBOX_ESCALATION_INVALID] <报文>`（码前缀形、不叠沙箱拒绝标记——与 (3′)
    //     同律；现档 danger 下「已是最高模式」即此形——修前先弹审批、批准后工具腿抛错）；
    // (b) 过 → 交棒 next **不产审批对**，由工具腿升权审批问恰一次（修前 workspace-write 档
    //     双问——守门「执行命令」+ 工具腿「沙箱升权」）。
    // 不变量：升权恒问（任何审批档下有效升权申请恒触发恰一次审批——`never` 档该次问询
    // 落直接拒，由工具腿经审批服务执法）；策略表 allow 不免升权审批（升权审批在工具腿、
    // 晚于本行）；read-only 让棒路不变（让棒在 (1) 之后、本律之前——工具腿照旧恰一次问）。
    // 围禁面之外携升权参数的工具（现无）维持照入 (6)。本位不读审批策略档——任何档同形。
    // 2026-12-07 全自动审批策略值批（04 §9 L350 主控收尾注 ①）：静态校验位自「沙箱 exec 腿」
    // 外扩到**全体围禁面工具**（fs 写族携升权键的形同受 04 §8 严格变宽校验——现码只在
    // exec 腿；danger 下携升权申请的围禁面调用沿升权单问律同形 block 不问、不出回执 ii）
    if (isSandboxConfinedTool(tool.name) && carriesEscalationRequest(input.args)) {
      const check = checkEscalationArgs({
        current: mode,
        sandboxPermissions:
          typeof input.args?.sandbox_permissions === 'string' ? input.args.sandbox_permissions : undefined,
        justification: typeof input.args?.justification === 'string' ? input.args.justification : undefined,
      });
      if (!check.ok) {
        input.outcome = { action: 'block', reason: `[SANDBOX_ESCALATION_INVALID] ${check.message}` };
        return input; // 不调 next：短路整链（静态校验不过——不产生审批交互）
      }
      // auto-approve × 沙箱在座：携升权申请的围禁面调用直接拒（不发起问询、不授沙箱外
      // 权限）——回执 (ii)；danger 下有效申请不存在（上方静态校验已拦「已是最高模式」）
      if (approval.policyMode === 'auto-approve' && mode !== 'danger') {
        input.outcome = { action: 'block', reason: autoApproveEscalationDenial() };
        return input;
      }
      // 沙箱 exec 腿：交棒——升权审批由工具腿恰一次问（auto-approve 下服务位直接拒）。
      // fs 写族（外扩位）：工具腿无升权审批——非 auto-approve 档下携申请的写照入 (6) 问询
      //（外扩前同形；fs 写审批无升权出路，问了亦按普通审批裁决——不因外扩而放宽）
      if (isSandboxExecLeg(tool.name)) return next(input);
    }

    /* ---- (6) write/exec 审批对 ask（03 §2.3；粘性短路在 ApprovalService 内） ---- */
    // 剥壳词干（tool-policy commandStem 单源——草案生成与策略表判定同实现，
    // 双实现漂移结构性不可能）：剥出干净词干（≤2 词）才有草案；管道/串接/
    // 引号/flag 等不可判定形无草案照问（「始终允许」选项不呈现——04 §9
    // 定形③：剥不出干净词干即无草案）
    const bashStem = bashCommand !== undefined ? commandStem(bashCommand) : undefined;
    // 粘性指纹目标摘要（04 §9 粘性第 1/2 款）：fs 族 = 写目标路径（单目标 =
    // 该路径；多目标 = 排序去重拼接——同集合才谈得上免问）；bash = 工具名 +
    // 空格 + 剥壳词干（词干形键，64 轮件 E——三面同 Scope：粘性目标 / 草案
    // pattern / 落表条目 pattern 一致，用户选 always 批的是面板呈现的
    // 「bash <词干>」，会话免问面不得宽于呈现面——整名键会使一次词干 always
    // 膨胀为会话级 bash 白板。`bash ` 前缀使词干键与整名族键〔裸工具名〕/
    // fs 路径键〔绝对路径形〕三键空间分立——裸词干可与工具名撞键〔单词命令
    // 形〕，前缀隔离下授权结构上不跨工具族〔04 §9 定形块①键空间分立不变量
    // 同律〕。剥不出词干 = 无草案 → 落表级 always 防御收口视同 approve 不落前缀
    // 粘性；无词干 bash 的 sticky target 自 2026-12-05 YOLO 线 Stage 2b-① 起取会话
    // 精确键〔见下注〕——修前惰性回退整名形 `bash`〔永不命中的形保底〕）；其余
    // write/exec 工具 = 工具名（整名族语义——同工具的后续调用免问）
    //
    // 会话级精确命令目标（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日批注 ② +
    // 主控补充注 ③）：键 = `bash-exact <命令原文>`（command 参数字符串原样、仅去首尾
    // 空白——精确命令语义、无前缀；`bash-exact ` 前缀使本族键与词干形「bash <词干>」、
    // 整名族裸工具名、fs 族绝对路径三方键空间继续互斥）。键源 = **未消毒**的 command
    // 实参（toolCall.arguments 是呈现消毒后形不可作键源）。无词干 bash 的 sticky
    // target 取本键（两键同值——会话级答案只入精确键、查表两键并查，同值无害）。
    const bashExactTarget = bashCommand !== undefined ? `bash-exact ${bashCommand.trim()}` : undefined;
    const targets = isFsFamily
      ? [...new Set(canonicalWritePaths)].sort()
      : bashStem !== undefined
        ? [`bash ${bashStem}`]
        : bashExactTarget !== undefined
          ? [bashExactTarget]
          : [tool.name];
    // （fs 族零目标早返已上移至 (5′) 免问位之前——见该位上方不变量注）
    // 草案（04 §9 定形③）：fs 族仅在单目标时携带（精确 canonical 路径——批
    // 这一次不升格批全仓）；多目标无单一路径可代表即无草案；bash 族 = 剥壳
    // 词干（≤2 词「命令 [子命令]」——同条款明文，剥不出即无草案照问）；其余
    // 整名族无路径/命令语义无草案（整名草案随真实消费者出现再裁）
    const draft =
      isFsFamily && targets.length === 1
        ? { tool: tool.name, pattern: targets[0]! }
        : bashStem !== undefined
          ? { tool: 'bash', pattern: bashStem }
          : undefined;
    // 摘要档位措辞（04 §9 定形块①呈现面句：ask 摘要与 gate 决策行携带档位、
    // 审批文案分级）：fs 族 = 写入目标；bash = 「执行命令」+ 命令文本（截断
    // 帽防刷屏——命令原文是审批判据的第一信息，零命令文本的「写动作」既无
    // 内容又档位失实〔exec 档非写〕）；其余整名族 = 工具名 + 档位如实措辞
    // （exec 档「执行动作」/ write 档「写动作」——exec 档不称写）
    const summary = isFsFamily
      ? targets.length === 1
        ? `写入 ${targets[0]}`
        : `写入 ${targets.length} 个目标（${targets[0]} 等）`
      : bashCommand !== undefined
        ? `执行命令 ${commandTextForSummary(bashCommand)}`
        : tool.effect === 'exec'
          ? `${tool.name} 执行动作`
          : `${tool.name} 写动作`;

    // 危险命令识别命中的 ask 载荷（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控
    // 补充注 ①②③ + 04 L350 主控补充注 (p) 补全）：**机制层同抑**——命中时 ask 不携
    // `suggestedEntry`（`approval/asked` 无 suggestions）、不携 `stickyKey`／`exactKey`
    // （会话前缀粘性与精确粘性因键缺席无从生效）：全部应答者面（TUI / ACP / SDK /
    // webui）同律，不靠面板自觉——仅靠面板则 ACP 等应答者仍可 `always +
    // suggestionIndex` 落表前缀规则绕过判据四；服务既有防御收口使 `always` 视同
    // `approve`、decided 落 `approve`。`reason` 携人面句（面板「理由：」行直用）+
    // `dangerousCommand` 结构位（面板知「命中」——不出「总是批准」与「本会话不再询问
    // 此命令」）；仅超帽命中形不携结构位、reason 取定句（04 L350 行尾主控裁定注 A）。
    // (6) 恒拒位（2026-12-07 全自动审批策略值批——04 §9 L350 主控补充注〔承甲路 A1–A3〕②：
    // `auto-approve` 下 (6) 恒为拒位〔同 never 的入口形〕：凡未被 (5′) 放行而到达本位的
    // 调用〔围禁面之外且沙箱在座〕一律直接拒、不发起问询、asked 不落账、来源
    // policy-auto-approve——回执 (i) 三段式〔04 §9 L350 主控收尾注 ①〕；never 形回执沿旧）
    if (approval.policyMode === 'auto-approve') {
      // 经服务 ask 走 never 式拒（decided 单腿落账 source=policy-auto-approve——审计账与
      // 升权拒同域可辨；服务位不派发 answerer、asked 不落账），守门按来源拼回执 (i)
      await approval.ask({
        summary,
        toolName: tool.name,
        toolCallId: input.toolCallId,
        toolCall: { callId: input.toolCallId, toolName: tool.name, arguments: scrubForPresentation(input.args) },
      });
      input.outcome = { action: 'block', reason: autoApproveOutsideDenial(mode, summary) };
      return input;
    }
    const { outcome, updatedInput } = await approval.ask({
      summary,
      toolName: tool.name,
      toolCallId: input.toolCallId,
      // 粘性指纹（tier = 当前档——子集偏序维度：更严档的重复请求被既有宽批包含）；
      // 危险命令识别命中时不携（机制层同抑——见上注）
      ...(dangerousCommand === undefined ? { stickyKey: { target: targets.join('\n'), tier: mode } } : {}),
      ...(draft !== undefined && dangerousCommand === undefined ? { suggestedEntry: draft } : {}),
      ...(dangerousCommand !== undefined ? dangerousCommandAskFields(dangerousCommand) : {}),
      // 会话精确键（两形同律——有草案形与无草案形都携；危险命令识别命中不携）
      ...(bashExactTarget !== undefined && dangerousCommand === undefined
        ? { exactKey: { target: bashExactTarget, tier: mode } }
        : {}),
      // B1 tool 级裁决请求（04 §9 ①）：参数明细呈现位——**呈现消毒后形**
      //（出口治理③同律——本行不透传原始执行值进呈现面；消毒 = 敏感值遮蔽
      // 值基位〔sensitiveValueScrubber seam——装配注入，缺席 = 原值透传〕）
      toolCall: {
        callId: input.toolCallId,
        toolName: tool.name,
        arguments: scrubForPresentation(input.args),
      },
      // run 取消信号随 ask 载荷透传（interrupt 链——answerer 桥接撤销；
      // undefined = 无 run 语境不携带）
      ...(input.signal !== undefined ? { signal: input.signal } : {}),
    });
    if (outcome === 'allowed-once') {
      // B1 approve 伴行改写（04 §9 ③）：改写后参数**整值替换** + mutated 旗
      //（GateInput mutate 语义既有承载——守门改参的判据位；执行面与审计面
      // 同值：管道以改写后 args 执行且 gate/decision 落账即此值）
      if (updatedInput !== undefined) {
        input.args = updatedInput;
        input.mutated = true;
      }
      return next(input); // 放行交棒（仅本次调用——改写值随 input 沿链传播）
    }
    // 拒绝族 block：cancelled 是用户取消审批非拒绝（04 §9 R143 勘正句——回执
    // 「审批已取消」；修前缀「——run 已打断」失实误导：headless 实测模型读成
    // run 已终止连试；2026-12-05 YOLO 线 Stage 0 码面清偿〔04 L350 主控裁定注〕
    // ——下游 tools-batch 按子串「审批已取消」判被阻，子串保留即不受影响）；
    // rejected/unavailable 不带升权 hint（fs 写审批无升权出路——用户已当面
    // 说否，引导绕路违背 04 §8「拒绝是最终的」）
    if (outcome === 'cancelled') {
      input.outcome = {
        action: 'block',
        reason: `${sandboxDenialMarker(mode)} ${summary}未执行（审批已取消）。`,
      };
      return input;
    }
    input.outcome = {
      action: 'block',
      reason: `${sandboxDenialMarker(mode)} ${summary}被拒（审批结果：${outcome}${outcome === 'unavailable' ? '——无人应答，fail-closed 拒执行' : ''}）。`,
    };
    return input;
  };

  // 无 prepend 选项的装配纪律见文件头注——调用方（装配根）保证本行先注册
  return dispatch.onWaterfall<GateInput>(TOOL_PRE_EXECUTE_EVENT, handler);
}
