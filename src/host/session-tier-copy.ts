/**
 * host/session-tier-copy — 会话档位文案与回执单源（2026-09-18 webui 档位面
 * 受理批；承 2026-09-17 会话档位切换面批 F1/F2 落码时住 tui-entry 的两表迁出）。
 *
 * **单源律**：本件是档位呈现面文案的唯一宿主——两装配面（TUI picker 装配
 * 〔tui-entry openThinking 行集与 openPermissionsPanel 权限弹层行集——2026-12-02
 * R39 起 /sandbox 位由 /permissions 统一弹层承载〕与 webui 桥〔webui-bridge
 * tiers 注入〕）同源消费，任何一面改文案先改本件（03 §10.4 2026-09-18
 * webui 档位面受理批注：detail 行文案单源服务端、SPA 零硬编码）。回执拼装
 * helper 同律——PUT 应答体 receipt 与 TUI setStatus 回执同文单源（07 §4.1
 * 会话档位切换面批 A4 按档分拆形的两消费位）。
 *
 * 词表单源在 conversation（THINKING_LEVELS）/ safety（SANDBOX_MODES）——
 * 本件只持呈现面文案（detail 行）与回执模板，不复制词表。
 */
import type { ThinkingLevel } from '../contracts/index.js';
import { MODE_PAIR_APPROVAL_POLICY } from '../conversation/index.js';
import type { ApprovalPolicySource } from '../conversation/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';

/**
 * 思考档位行说明（/thinking 贴底设置面板行集与 webui 档位浮层行集——2026-09-17 会话
 * 档位切换面批 F1；2026-09-18 webui 档位面受理批迁本单源）：七档词表单源
 * THINKING_LEVELS（conversation），本表只是呈现面文案；键集编译期锁七档全档
 * （Record<ThinkingLevel, string> 面上缺一键即红）。
 */
export const THINKING_LEVEL_DETAILS: Readonly<Record<ThinkingLevel, string>> = {
  off: '关闭思考',
  minimal: '极简思考',
  low: '低强度思考',
  medium: '中强度思考',
  high: '高强度思考',
  xhigh: '超高强度思考',
  max: '最大思考',
};

/**
 * 沙箱档位行说明（/permissions 统一权限弹层右段〔2026-12-02 R39 起承 /sandbox 位〕
 * 与 webui 档位浮层行集——2026-09-17 会话
 * 档位切换面批 F2；2026-09-18 webui 档位面受理批迁本单源）：三档词表单源
 * SANDBOX_MODES（safety），本表只是呈现面文案；danger 行警示语规范钉死
 * （07 §4.1「danger 档行说明位文案钉死『无沙箱——任何命令直跑宿主』」——
 * 2026-09-18 冷读 F3/CR-TIER-1 补实锚：规范面为唯一引证源，第三档语义不粉
 * 饰）；键集编译期锁三档全档（Record<SandboxMode, string> 面上缺一键即红）。
 *
 * workspace-write 行定句（2026-12-05 YOLO 线 Stage 0——07 §4.1 L322 本日批注 ⑥）：
 * 「工作区可写——越界写直接拒绝」。修前「越界写须审批」失实——workspace-write
 * 下写工作区外由守门评估序 (5) fence 前核「fence 必拒的不问」直接
 * `FS_OUTSIDE_WRITABLE_ROOTS`、零审批交互（04 §9——任何审批档同形）。
 */
export const SANDBOX_MODE_DETAILS: Readonly<Record<SandboxMode, string>> = {
  'read-only': '只读——写与执行全拒',
  'workspace-write': '工作区可写——越界写直接拒绝',
  danger: '无沙箱——任何命令直跑宿主',
};

/**
 * 思考档位短词（2026-12-14 翻档——07 篇 L279 同日批注：取代旧中文「思考关 / … / 思考满」）：
 * footer 行 1 常驻档位段与 /status 模型行括号段同源呈现形，七档统一采用简洁英文等级词
 * （Off / Minimal / Low / Medium / High / XHigh / Max），与同栏 Auto / YOLO 模式词风格一致，
 * 且消除旧「思考中」与思考忙态状态词重名歧义；键集编译期锁七档全档。
 */
export const THINKING_LEVEL_SHORT: Readonly<Record<ThinkingLevel, string>> = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
};

/**
 * 沙箱档位短词（三反馈批B——footer 常驻档位段呈现形）：三档紧凑形，自描述
 * 不缩义（danger 档短词「无沙箱」保留警示义——与 detail 行「无沙箱——任何
 * 命令直跑宿主」同义压缩非粉饰）；键集编译期锁三档全档。
 */
export const SANDBOX_MODE_SHORT: Readonly<Record<SandboxMode, string>> = {
  'read-only': '只读',
  'workspace-write': '工作区写',
  danger: '无沙箱',
};

/**
 * 非 danger 两档的模式词（V-4 注⑪②——footer 行1 模式槽：只读 → 计划 / 工作区写 →
 * Auto；两档不看审批策略）。danger 档的词按「档 × 策略」对取——见 modeShortWord。
 * 键集编译期锁两档（缺一键即红；danger 位由取值函数持——表内不设）。
 */
const MODE_SHORT_BY_TIER: Readonly<Record<Exclude<SandboxMode, 'danger'>, string>> = {
  'read-only': '计划',
  'workspace-write': 'Auto',
};

/**
 * 档位模式词——**按「档 × 策略」对取**（2026-12-07 YOLO 模式对 Stage 2b-②——07 篇 L278 本日批注
 * 「模式词按档 × 策略对取」/ L194 头卡值词同判；对标 codex `has_yolo_permissions` 合取判据；
 * 同日全自动审批策略值批翻档——07 篇 L278 / L322 主控补充注〔承甲路 S9〕② 底栏四态）：
 *  - `read-only` → 「计划」（不看审批策略）；
 *  - `workspace-write` + 配对目标 `auto-approve` → 「**全自动**」（不显「Auto」——主人定义 Auto 是
 *    「工作区内自动执行 + 已知危险命令拦截」，该格不拦危险命令；比既有三词宽两列）；
 *  - `workspace-write` + `ask` / `on-request` / `never` → 「Auto」；
 *  - `danger` + 配对目标（单源常量 MODE_PAIR_APPROVAL_POLICY——经 R03 确认闸成对写入、或
 *    `-s danger -a auto-approve` 启动期显式达成、或会话内显式选定）→ 「YOLO」；
 *  - `danger` + `ask` / `on-request` / `never`（settings 直配、CLI `-s danger` 单轴启动）→ 原词
 *    「无沙箱」**不显 YOLO**（词面与机制对齐）。
 * 与 SANDBOX_MODE_SHORT 分职：本函数**换词**（footer 行 1 模式词 + 会话头卡权限行值词），后者
 * **原词**（行 2 沙箱原词 + picker/webui 档位名——07 §4.1 注⑪③ 用户拍「两行都保留原词」句的行 2 半边）。
 * 改配对目标只动单源常量（本函数零字面量）。
 */
export function modeShortWord(sandbox: SandboxMode, policy: ApprovalPolicyMode): string {
  if (sandbox === 'danger') {
    return policy === MODE_PAIR_APPROVAL_POLICY ? 'YOLO' : SANDBOX_MODE_SHORT.danger;
  }
  if (sandbox === 'workspace-write' && policy === MODE_PAIR_APPROVAL_POLICY) {
    return '全自动'; // 沙箱在座的全自动（围禁面内放行、沙箱外直接拒）——与「Auto」分立
  }
  return MODE_SHORT_BY_TIER[sandbox];
}

/**
 * 思考档位切换回执拼装（单源——TUI setStatus 回执与 webui PUT 应答体
 * receipt 同文）：按档分拆语义 thinking 半边 = 「下一轮对话起生效」+ 随模型
 * 能力诚实句（provider 不支持 thinking 时静默无效不炸——07 §4.1 该批批注；
 * 04 §5「run 内不可变」律维持，档位消费单一位 = run 起）。
 */
export function thinkingLevelReceipt(level: string): string {
  return `思考级别：${level}（下一轮对话起生效；该级别是否生效随模型能力）`;
}

/**
 * 沙箱档位切换回执拼装（单源——两装配面同文消费）：按档分拆语义 sandbox
 * 半边 = 「即刻生效于后续工具调用」（执法闭包 per 工具调用现取 fold 现值，
 * 在飞 run 内下一工具调用起生效——收紧向提前生效无害，回执与生效粒度一致；
 * 07 §4.1 会话档位切换面批 A4 勘正注）。
 */
/**
 * 切档回执的可选策略半边（2026-12-05 YOLO 模式对与会话级审批策略规范先行批——
 * 07 §4.1 L322 本日批注 ②「切档回执：sandboxModeReceipt 形扩策略半边」）：
 * - 进 danger 的成对写入形：policy = 切后值、restored = false →
 *   「；审批策略：on-request（同时生效）」；
 * - 离开 danger 的恢复写入形（策略实际变化时）：policy = 恢复值、restored = true →
 *   「；审批策略恢复为 ask（同时生效）」。
 * 策略未变时调用位不传（律六「无变化不出」——两装配面同文单源）。
 */
export interface SandboxModeReceiptApproval {
  /** 策略词（切后值 / 恢复值） */
  readonly policy: string;
  /** 是否恢复形（离开 danger 的恢复写入——「恢复为」措辞） */
  readonly restored: boolean;
}

/**
 * 沙箱档位切换回执拼装（单源——两装配面同文消费）：按档分拆语义 sandbox
 * 半边 = 「即刻生效于后续工具调用」（执法闭包 per 工具调用现取 fold 现值，
 * 在飞 run 内下一工具调用起生效——收紧向提前生效无害，回执与生效粒度一致；
 * 07 §4.1 会话档位切换面批 A4 勘正注）。可选策略半边（SandboxModeReceiptApproval
 * 在场才出——策略未变不出）。
 */
export function sandboxModeReceipt(mode: string, approval?: SandboxModeReceiptApproval): string {
  const base = `沙箱模式：${mode}（即刻生效于后续工具调用）`;
  if (approval === undefined) return base; // 策略未变不出（调用位不传即不出）
  // 两形定句：进 danger「审批策略：on-request（同时生效）」/ 恢复「审批策略恢复为 ask（同时生效）」
  const policyHalf = approval.restored ? `恢复为 ${approval.policy}` : `：${approval.policy}`;
  return `${base}；审批策略${policyHalf}（同时生效）`;
}

/**
 * 审批策略切换回执（会话半边——07 §4.1 L322 本日批注 ③ 回执定句、与
 * sandboxModeReceipt 同形）：条目选定与内联形会话半边同文
 * 「审批策略：{策略词}（即刻生效于后续工具调用）」——写入的是会话事件，下一
 * 工具调用起生效（守门行 / 审批服务每次工具调用现取本会话 fold 现值）。
 */
export function approvalPolicyReceipt(policy: string): string {
  return `审批策略：${policy}（即刻生效于后续工具调用）`;
}

/**
 * auto-approve 会话内切换的回执尾注（2026-12-07 全自动审批策略值批——07 §9 L322 主控补充注〔承乙路
 * S12〕④：会话内经 `/permissions --approval-policy=auto-approve` 切到 auto-approve 而沙箱档 ≠ danger 时
 * 回执加尾注；启动提示只钉 boot 形、会话内切换由本尾注承。两处同文单源（内联形回执与日后条目选定回执）。
 * 判据纯函数：policy = auto-approve ∧ 沙箱档 ≠ danger；danger（全自动已成立）或其余三值不出。
 */
export function autoApproveSeatedReceiptNote(policy: string, sandboxMode: SandboxMode): string | undefined {
  return policy === 'auto-approve' && sandboxMode !== 'danger' ? AUTO_APPROVE_SEATED_RECEIPT_NOTE : undefined;
}

/** 尾注定句（含前导分号——接在会话半边之后） */
export const AUTO_APPROVE_SEATED_RECEIPT_NOTE = '；沙箱在座——沙箱之外的动作将直接拒绝';

/**
 * 回执拼尾注（单源）：尾注在场 → 插在会话半边「（即刻生效于后续工具调用）」之后、settings 半边之前（三段式）；
 * 缺席 → 原文零变。内联形回执发射器与规划函数拼装位同引。
 */
export function withSeatedReceiptNote(receipt: string, note: string | undefined): string {
  return note === undefined
    ? receipt
    : receipt.replace('（即刻生效于后续工具调用）', `（即刻生效于后续工具调用）${note}`);
}

/**
 * 会话内审批策略来源词（04 §9 L352 本日批注 ①——`/permissions` 与 `/approval status`
 * 的来源词表增两值）：会话事件 `source: explicit` → 「本会话内切换」、
 * `source: mode-pair` → 「随无沙箱模式切换」。无策略事件时沿既有 boot 三来源词
 * （装配根四层解析胜者标注——值位不在本表）。键集编译期锁两值全（Record 形）。
 */
export const APPROVAL_POLICY_SESSION_SOURCE_WORDS: Readonly<Record<ApprovalPolicySource, string>> = Object.freeze({
  explicit: '本会话内切换',
  'mode-pair': '随无沙箱模式切换',
});

/**
 * 审批策略行当前值标记（词面与 channels picker 条目行的 CURRENT_TIER_MARK 同为
 * 「（当前）」——host 不跨目录取 channels 面板件常量〔边表律〕，词面一致由
 * tui-entry 装配测试对 picker 渲染同锁）。
 */
const CURRENT_POLICY_MARK = '（当前）';

/**
 * 统一权限弹层「审批策略行与预设」文案拼装（2026-12-02 TUI 对标 Codex 批 R39
 * ——07 §4.1 L288 R39 批注「审批策略行与预设」；TUI 弹层专用——webui 档位浮层
 * 不随增）：策略值 = 调用位传入的当前值（tui-entry openPermissionsPanel 取数 = 聚焦
 * 会话 fold 现值 ?? stack boot 解析值〔ConversationStack.approvalPolicy——装配根四层
 * 解析胜者、会话无策略事件时的回落值〕；2026-12-05 YOLO 线 Stage 1 取数位扩策略半边
 * ——修前注「= stack boot 解析值…与 approval 服务构造期定值同一入参」自审批服务
 * 取值器化起失实，2026-12-05 码面冷读闸说明级 O9 清偿；本件只拼文案不取数）；
 * 预设名清单 = 调用位自 APPROVAL_PRESETS 取序（本件不 import safety 预设表——只拼
 * 文案）。预设清单空时省预设段（不写空「预设 」）。
 *
 * R190 扩形（2026-12-03 TUI 对标 Codex 批 3b 规范先行——07 §4.1 L322 R190 注
 * 「/permissions 审批策略行列值域」+ 04 §9 审批档位值集条「/permissions 与 /approval status 列值域与来源」
 * ——2026-12-07 闭集四值 ask／on-request／auto-approve／never）：行内列全值域、当前值
 * 带「（当前）」标记（picker 条目行同词），来源段 =
 * 装配根注入的来源词（与 /approval status 的 policySource 同一标注；缺席诚实
 * 省段不臆造）。段序 = 值域 → 来源 → 预设：规范点名的必列项排前，窄窗（< 约
 * 110 列）尾段预设名被 picker fitLine 收口——预设全清单另有 /approval status
 * 可见。值域表缺席（零长度）回落旧单值形。
 */
export function permissionsApprovalLine(
  policy: string,
  presetNames: readonly string[],
  detail: { readonly values: readonly string[]; readonly source?: string },
): string {
  const values = detail.values;
  const head =
    values.length > 0 && values.includes(policy)
      ? `审批策略：${values.map((value) => (value === policy ? `${value}${CURRENT_POLICY_MARK}` : value)).join(' | ')}`
      : // 当前值不在值域表内（装配根与值域表漂移——防御位）：当前值照呈、值域
        // 降为「可选」列举，不冒充「当前在列」
        `审批策略：${policy}${values.length > 0 ? ` · 可选 ${values.join(' | ')}` : ''}`;
  const segments = [head];
  if (detail.source !== undefined) segments.push(`来源：${detail.source}`);
  if (presetNames.length > 0) segments.push(`预设 ${presetNames.join(' / ')}`);
  return segments.join(' · ');
}

/**
 * danger 档确认取消回执（R03——取消留原档；措辞避开「沙箱模式：」回执前缀族
 * ——该前缀是 sandboxModeReceipt 切档回执的测试与呈现锚，取消路不得冒充切档）。
 */
export const DANGER_CONFIRM_CANCELLED_RECEIPT = '已取消——未启用无沙箱模式（沙箱模式保持不变）';
