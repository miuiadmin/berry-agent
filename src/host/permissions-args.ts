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
 * - `--approval-policy=<ask|on-request|auto-approve|never>` = 审批策略**两路并写**（2026-12-05
 *   YOLO 模式对与会话级审批策略规范先行批 Stage 1——07 §4.1 L322 本日批注 ③ +
 *   主控补充注 ①③；04 §9 L317 ① / L354 ② 生效时点翻档）：先写会话事件
 *   `session/approval-policy {policy, source: explicit}`——即刻生效于后续工具
 *   调用（守门行 / 审批服务每次工具调用现取本会话 fold 现值 ?? boot）；再写
 *   settings.json 键（与 `/approval preset` 的 policy 键同一正门 writeHostSettings）
 *   ——以后启动的默认值。策略闭集三值（2026-12-03 R190 同批受理；`on-request` =
 *   沙箱内 write／exec 免问，升权请求与 `git push` 预检硬拒不豁免）。本件只管
 *   解析校验与 settings 半边的回执规划（纯函数零 fs 直连）；会话事件的写入在
 *   TUI 装配位（conversation 公开面单写者）。
 *
 * 对标来源（只作注释引证——标识符零品牌词）：codex tui/src/chatwidget/
 * permission_discovery.rs:20-77（parse_approval_policy「Unknown approval policy」
 * 行 / parse_permission_profile_args「Usage:」行与「Unexpected … argument」行；
 * 失败 retain_input_after_failed_permission_selection）。
 */
import { parseCommandArgs } from '../contracts/index.js';
import { APPROVAL_POLICY_MODES, SANDBOX_MODES } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';
import { approvalPolicyReceipt } from './session-tier-copy.js';
import type { HostSettingsWriteFailure, HostSettingsWriteResult } from './settings-store.js';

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
 * 生效时点新句（07 §4.1 L322 主控补充注 ②：「审批策略即刻生效于后续工具调用，并
 * 写入 settings.json 作为以后启动的默认值」——修前「持久写…下次启动/新装配生效；
 * 当前进程不变」退役）。
 */
export const PERMISSIONS_USAGE = `用法：/permissions [档] [--approval-policy=<${APPROVAL_POLICY_VALUES.join('|')}>]
  档                      read-only | workspace-write | danger（不填 = 打开权限设置面板；进 danger 须确认）
  --approval-policy=<策略> 审批策略即刻生效于后续工具调用，并写入 settings.json 作为以后启动的默认值`;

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

/** 内联形 settings 半边回执（装配位按 level 呈报——text 为定句全文） */
export interface ApprovalPolicySettingsWritePlan {
  readonly text: string;
  readonly level: 'info' | 'warn' | 'error';
}

/** planApprovalPolicySettingsWrite 入参（纯函数零 fs 直连——写盘腿由装配位注入） */
export interface ApprovalPolicySettingsWriteInput {
  /** 策略值（解析面已校验四值闭集） */
  readonly policy: ApprovalPolicyMode;
  /** 本次命令给的档位（重试句档位段的数据源——未给则省略档位段） */
  readonly tier?: SandboxMode;
  /** 数据目录（null = 纯 memory 诊断形——无落点） */
  readonly dataDir: string | null;
  /**
   * 写盘腿（装配位接不抛包装 tryWriteHostSettings——2026-12-09 宿主写盘 I/O 异常收敛律：
   * 生产腿不再抛，I/O 异常以 'failed' 折面形回传、由本函数收为第三形回执；仍可抛的
   * 注入腿〔测试形 / 他装配方〕由下方防御 try/catch 同收第三形——纯函数「异常不外泄」
   * 契约不因包装面引入而放宽）
   */
  readonly writeSettings: (policy: ApprovalPolicyMode) => HostSettingsWriteResult | HostSettingsWriteFailure;
}

/**
 * 内联形 settings.json 半边的回执规划（2026-12-05 YOLO 线 Stage 1——07 §4.1 L322
 * 主控补充注 ①「内联形回执补形」③「settings.json 写盘抛错的回执形」；纯函数：
 * 会话半边须已由调用位先行写入并生效——本函数只规划 settings 半边，回执四形
 * 恒以会话半边「审批策略：{策略词}（即刻生效于后续工具调用）」起首（律二三段式
 * ——会话半边已生效须如实说）。会话半边取 session-tier-copy 的 approvalPolicyReceipt
 * （07 §4.1 L322 主控补充注 ③ 括注「sandboxModeReceipt 同形，session-tier-copy.ts
 * 单源」——2026-12-05 码面冷读闸说明级 S-1 / O3 清偿：修前本件另持一份字面、
 * approvalPolicyReceipt 导出零生产消费位，规范「单源」句名实不符）：
 *  1. 写盘成功 → 「…；已写入 settings.json，作为以后启动的默认值」（info）；
 *  2. 写盘被拒（settings.json 格式异常）→ 「…；settings.json 格式异常，未保存为
 *     默认值——修复该文件后重试 /permissions {档} --approval-policy={策略词}」
 *     （error；未给档位 = 省略档位段「修复该文件后重试 /permissions
 *     --approval-policy={策略词}」）；
 *  3. 写盘 I/O 异常 → 「…；settings.json 写入失败，未保存为默认值」（error）——两形同文：
 *     注入腿返 'failed' 折面形（生产腿 = 不抛包装 tryWriteHostSettings，2026-12-09 宿主写盘
 *     I/O 异常收敛律）或注入腿同步抛（防御层收）；
 *  4. 无数据目录 → 「…；当前运行环境没有数据目录，未保存为默认值」（warn；不调
 *     写盘腿）。
 */
export function planApprovalPolicySettingsWrite(
  input: ApprovalPolicySettingsWriteInput,
): ApprovalPolicySettingsWritePlan {
  const sessionHalf = approvalPolicyReceipt(input.policy);
  if (input.dataDir === null) {
    // 无数据目录（纯 memory 诊断形）：会话事件已写、无处保存默认值——不调写盘腿
    return { text: `${sessionHalf}；当前运行环境没有数据目录，未保存为默认值`, level: 'warn' };
  }
  let write: HostSettingsWriteResult | HostSettingsWriteFailure;
  try {
    write = input.writeSettings(input.policy);
  } catch {
    // 写被拒之外的第三形：I/O 异常（权限 / 磁盘）——异常不外泄，落定句回执。
    // 生产腿已经不抛包装（'failed' 折面走下方同形分支）；本 catch 是对仍可抛的注入腿
    // （测试形 / 他装配方）的防御层——纯函数契约不因包装面引入而放宽
    return { text: `${sessionHalf}；settings.json 写入失败，未保存为默认值`, level: 'error' };
  }
  if (typeof write === 'object') {
    // 第三形（不抛包装折面）：'failed' = 写盘 I/O 异常已被宿主包装面折叠——回执定句维持
    // （映射因不入回执，07 篇 L322 行尾批注「/permissions 内联形写盘腿：定句维持」）
    return { text: `${sessionHalf}；settings.json 写入失败，未保存为默认值`, level: 'error' };
  }
  if (write === 'rejected') {
    // 重试句档位段随本次命令：给了档位带档位、未给省略
    const retryTier = input.tier !== undefined ? ` ${input.tier}` : '';
    return {
      text: `${sessionHalf}；settings.json 格式异常，未保存为默认值——修复该文件后重试 /permissions${retryTier} --approval-policy=${input.policy}`,
      level: 'error',
    };
  }
  return { text: `${sessionHalf}；已写入 settings.json，作为以后启动的默认值`, level: 'info' };
}
