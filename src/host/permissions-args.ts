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
 * - `--approval-policy=<ask|never>` = 审批策略**持久写**（settings.json 键——与
 *   `/approval preset` 的 policy 键同一正门 writeHostSettings，下次启动/新装配
 *   生效）。berry 无会话级审批策略切换机制（approval 服务构造期定值、05 §1.1
 *   无 session/approval-policy 事件——approvals-049「需规范先行新事件」未采纳），
 *   故不承诺即时生效，回执诚实句由装配位发。
 *
 * 对标来源（只作注释引证——标识符零品牌词）：codex tui/src/chatwidget/
 * permission_discovery.rs:20-77（parse_approval_policy「Unknown approval policy」
 * 行 / parse_permission_profile_args「Usage:」行与「Unexpected … argument」行；
 * 失败 retain_input_after_failed_permission_selection）。
 */
import { SANDBOX_MODES } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';

/** 审批策略闭集（04 §9——与 settings-store 校验表同值；本件只列合法值供回执清单与校验） */
const APPROVAL_POLICY_VALUES: readonly ApprovalPolicyMode[] = ['ask', 'never'];

/** 内联实参旗标名（恰一枚——`--approval-policy=<值>` 形，值经 = 段携带） */
const POLICY_FLAG = '--approval-policy';

/**
 * 用法说明（用法错回执尾行单源——/help 词条与用法错回执同文）：无档位 = 开弹层；
 * 档位三档闭集；策略闭集与生效时点诚实句。
 */
export const PERMISSIONS_USAGE = `用法：/permissions [档] [--approval-policy=<ask|never>]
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
 * 大小写敏感——机器面枚举字面不猜不归一）；旗标恰 `--approval-policy=<值>` 形
 * （缺 = 段 / 空值 / 重复出现 / 未知旗标皆用法错——歧义输入不取后者覆盖）。
 * 失败回执 = 一句事实 + 可用清单 + 用法行（规范「校验失败回执带可用清单」）。
 */
export function parsePermissionsArgs(argv: readonly string[]): PermissionsArgsParse {
  let tier: SandboxMode | undefined;
  let policy: ApprovalPolicyMode | undefined;
  for (const token of argv) {
    if (token.startsWith('--')) {
      // 旗标分派：恰 --approval-policy 一枚；值经 = 段携带
      const eq = token.indexOf('=');
      const flag = eq === -1 ? token : token.slice(0, eq);
      if (flag !== POLICY_FLAG) {
        return {
          ok: false,
          message: `未知参数「${token}」——可用参数：${POLICY_FLAG}=<ask|never>\n${PERMISSIONS_USAGE}`,
        };
      }
      if (policy !== undefined) {
        return { ok: false, message: `参数重复：「${POLICY_FLAG}」只给一次\n${PERMISSIONS_USAGE}` };
      }
      const value = eq === -1 ? '' : token.slice(eq + 1);
      if (!APPROVAL_POLICY_VALUES.includes(value as ApprovalPolicyMode)) {
        return {
          ok: false,
          message: `未知审批策略「${value}」——可用：${APPROVAL_POLICY_VALUES.join(' | ')}（形：${POLICY_FLAG}=<策略>）\n${PERMISSIONS_USAGE}`,
        };
      }
      policy = value as ApprovalPolicyMode;
      continue;
    }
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
