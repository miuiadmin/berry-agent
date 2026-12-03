/**
 * host/permissions-args — `/permissions` 内联实参解析件（2026-12-02 TUI 对标
 * Codex 批 R39——07 §4.1 L288 R39 批注：内联 `/permissions <档>
 * [--approval-policy=<策略>]`，校验失败回执带可用清单并还原草稿）。
 *
 * 纯逻辑件零 fs 直连（contract-first：解析与校验在此单源，TUI 装配位把
 * validate / run 两段分别接到 TuiLocalCommand.inlineArgs 的清稿前 / 清稿后两位；
 * 还原草稿的机制真身在 backend 提交前门）。
 *
 * 语义（两旋钮分立——04 §9 两闸独立）：
 * - `<档>` = 会话档位（SANDBOX_MODES 三档闭集）——即刻生效于后续工具调用
 *   （setSessionMode 单写者，05 §1.1）；进 danger 经 R03 确认闸（装配位）；
 * - `--approval-policy=<ask|on-request|never>` = 审批策略**持久写**（settings.json
 *   键——与 `/approval preset` 的 policy 键同一正门 writeHostSettings，下次启动/
 *   新装配生效）。策略闭集三值——2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190
 *   （07 §4.1 L322 R190 注：内联形 `/permissions <档>
 *   --approval-policy=on-request` 同批受理；`on-request` = 沙箱内 write／exec
 *   免问，升权请求与 `git push` 预检硬拒不豁免）。berry 无会话级审批策略切换
 *   机制（approval 服务构造期定值、05 §1.1 无 session/approval-policy 事件——
 *   approvals-049「需规范先行新事件」未采纳；终裁 37 ④：会话级事件立题为终态），
 *   故不承诺即时生效，回执诚实句由装配位发（「下次启动／新装配生效」——
 *   生效时点诚实，三值对称）。
 *
 * 对标来源（只作注释引证——标识符零品牌词）：codex tui/src/chatwidget/
 * permission_discovery.rs:20-77（parse_approval_policy「Unknown approval policy」
 * 行 / parse_permission_profile_args「Usage:」行与「Unexpected … argument」行；
 * 失败 retain_input_after_failed_permission_selection）。
 */
import { parseCommandArgs } from '../contracts/index.js';
import { APPROVAL_POLICY_MODES, SANDBOX_MODES } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';

/**
 * 审批策略闭集（04 §9 三值——值域单源 safety APPROVAL_POLICY_MODES，与
 * settings-store 校验表编译期同锁；本件只列合法值供回执清单与校验）
 */
const APPROVAL_POLICY_VALUES: readonly ApprovalPolicyMode[] = APPROVAL_POLICY_MODES;

/** 内联实参旗标名（恰一枚——`--approval-policy=<值>` 形，值经 = 段携带） */
const POLICY_FLAG = '--approval-policy';

/**
 * 用法说明（用法错回执尾行单源——/help 词条与用法错回执同文）：无档位 = 开弹层；
 * 档位三档闭集；策略闭集三值（表驱动词序——与 APPROVAL_POLICY_VALUES 单源）与
 * 生效时点诚实句。
 */
export const PERMISSIONS_USAGE = `用法：/permissions [档] [--approval-policy=<${APPROVAL_POLICY_VALUES.join('|')}>]
  档                      read-only | workspace-write | danger（不填 = 打开权限设置页；进 danger 须确认）
  --approval-policy=<策略> 审批策略持久写（settings.json，下次启动/新装配生效；当前进程不变）`;

/** 合法内联形（两旋钮各自可选——缺省键不入对象） */
export interface PermissionsInline {
  /** 会话档位（未给 = 档位不动） */
  readonly tier?: SandboxMode;
  /** 审批策略持久写（未给 = 策略键不动） */
  readonly policy?: ApprovalPolicyMode;
}

/** 解析结算形 */
export type PermissionsArgsParse =
  { readonly ok: true; readonly value: PermissionsInline } | { readonly ok: false; readonly message: string };

/**
 * 内联实参解析 + 校验（纯函数）：位置参数至多一枚 = 档位（SANDBOX_MODES 闭集，
 * 大小写敏感——机器面枚举字面不猜不归一）；旗标恰 `--approval-policy=<值>` 或
 * `--approval-policy <值>` 形（缺值 / 空值 / 重复出现 / 未知旗标皆用法错——歧义
 * 输入不取后者覆盖）。支持原始串 `string`（激活 `unclosed-quote` 严格切词）或
 * 已切词数组 `readonly string[]`（兼容既有单测与调用方）。
 * 失败回执 = 一句事实 + 可用清单 + 用法行（规范「校验失败回执带可用清单」）。
 */
export function parsePermissionsArgs(argv: readonly string[] | string): PermissionsArgsParse {
  // 共享分词器（R68——03 §2.2 批注）：统一处理原始串引号闭合、`--approval-policy=<值>` /
  // `--approval-policy <值>`、未知旗标、重复选项与裸 `--` 终结符；保留可用清单与用法行回执
  const parsed = parseCommandArgs(argv, { value: ['approval-policy'] });
  if (!parsed.ok) {
    if (parsed.kind === 'missing-value') {
      return {
        ok: false,
        message: `缺少审批策略值——可用：${APPROVAL_POLICY_VALUES.join(' | ')}（形：${POLICY_FLAG}=<策略>）\n${PERMISSIONS_USAGE}`,
      };
    }
    return { ok: false, message: `${parsed.message}\n${PERMISSIONS_USAGE}` };
  }
  const rawPolicy = parsed.args.values['approval-policy'];
  let policy: ApprovalPolicyMode | undefined;
  if (rawPolicy !== undefined) {
    if (!APPROVAL_POLICY_VALUES.includes(rawPolicy as ApprovalPolicyMode)) {
      return {
        ok: false,
        message: `未知审批策略「${rawPolicy}」——可用：${APPROVAL_POLICY_VALUES.join(' | ')}（形：${POLICY_FLAG}=<策略>）\n${PERMISSIONS_USAGE}`,
      };
    }
    policy = rawPolicy as ApprovalPolicyMode;
  }
  let tier: SandboxMode | undefined;
  for (const token of parsed.args.positionals) {
    // 位置参数：首枚 = 档位；再多 = 多余（codex「Unexpected permission argument」同义）
    if (tier !== undefined) {
      return { ok: false, message: `多余参数「${token}」——档只给一个\n${PERMISSIONS_USAGE}` };
    }
    if (!(SANDBOX_MODES as readonly string[]).includes(token)) {
      return {
        ok: false,
        message: `未知权限档「${token}」——可用：${SANDBOX_MODES.join(' | ')}\n${PERMISSIONS_USAGE}`,
      };
    }
    tier = token as SandboxMode;
  }
  return {
    ok: true,
    value: {
      ...(tier !== undefined ? { tier } : {}),
      ...(policy !== undefined ? { policy } : {}),
    },
  };
}
