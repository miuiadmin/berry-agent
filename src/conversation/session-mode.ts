/**
 * conversation 件档位切换面——sandbox 半边（2026-09-17 会话档位切换面批 F2
 * ——立项档 DO；05 §1.1 `sandbox/mode` 行「写入者 = conversation 件档位切换
 * 面」的兑现；04 §8 策略三级解析的会话档位腿）。
 *
 * 三面：
 *  - **append 面** setSessionMode：词法校验 fail-loud（三档词表外抛
 *    SANDBOX_MODE_INVALID——错误码在册既有复用），合法才 append durable
 *    事件 `sandbox/mode {mode}`（词汇闸只查注册不查 owner 域——事件词已在
 *    册 contracts/events.ts owner=safety，conversation 写该词无障碍）；
 *  - **fold 读面** foldSessionSandboxMode：**零新 fold 实现**——预过滤
 *    sandbox/mode 事件后委托 safety resolveEffectiveMode（全量正扫、任一
 *    位置坏词抛 SANDBOX_MODE_INVALID 的 fail-loud 律单源承袭）；fallback
 *    形参**必填**（M2 裁决：fallback 恒 = boot 解析值〔settings 显式
 *    danger 属用户显式授权〕——resolveEffectiveMode 形参缺省
 *    workspace-write，本面必填强制装配位显式传 boot，缺省误用即编译红）；
 *  - **坏词两处置分位**：工具位（守门行/bash 折叠抛 → fail-closed 拒执行）
 *    与披露位（warn 降级省略沙箱行不炸请求）分职——本面只提供同一个抛源。
 *
 * **模式对（2026-12-07 YOLO 模式对 Stage 2b-②——04 §9 L315 本日批注 ①②③ /
 * 07 §4.1 L322 本日批注 ②⑤ / 08 篇 L333 `session/setSandboxMode`）**：
 *  - **配对位是该入口的显式选项**（`options.pairApprovalPolicy`）——只在进
 *    danger（现值非 danger 而目标为 danger）时生效：携 `true` 表示本次调用
 *    出自有确认闸的入口（TUI 的 R03 确认回调），先落 `sandbox/mode {danger}`、
 *    后落 `session/approval-policy {policy: auto-approve, source: mode-pair}`。
 *    **无确认闸的入口不得静默放宽审批**——其余取值与缺席一律只切沙箱轴
 *    （CLI `-s danger`、`--preset`、webui 与 ACP 的档位切换同律）；**非进档
 *    不配对**（已在 danger 再选 danger 只写 `sandbox/mode`——等值选定照写）。
 *  - **离开 danger 的恢复腿内聚于本入口、不以配对位为前提**（凡写者同律
 *    ——TUI / webui / ACP 一切经本入口的写入）：恢复值 = 最近一条
 *    `source: explicit` 事件的值 ?? boot 解析值；不等于会话现值时**先**写
 *    `session/approval-policy {policy: 恢复值, source: mode-pair}`、**后**写
 *    档位事件（收紧向在前——两写之间被截断时留在「无沙箱 + 旧策略」的多问
 *    侧，而不是「工作区写 + auto-approve 滞留」）；等于现值时不写（零变化零
 *    落账）。
 *  - **恢复值先于任何 append 算出**：现值读取（两轴 fold——坏词 fail-loud）
 *    全部发生在第一次 append 之前，不产生「档位已切、策略未恢复」的半写形；
 *    坏词零入账（目标档位词、会话既有坏词事件两路同律）。
 *  - **不铸第三轴**：无新事件词、无新策略值——「模式对」只是写入动作的成对
 *    性，两轴执法各读各的会话 fold 现值 ?? boot（04 §9 L350 ⑤：模式对只改
 *    (5′) 免问位的输入来源，不改评估序任何序位）。
 *
 * 单写者律（05 §1.1）：本面不注册 ctx.get 服务面——插件零写入位，宿主装配
 * （TUI picker 选定回调 / webui 桥 / ACP 面）独占。策略半边的落账经
 * session-approval-policy 的 setSessionApprovalPolicy（函数唯一写位——本面零
 * 内联 append）。冷启动恢复零独立存储：resume 重放事件流 → fold 投影自然恢复
 * （05 行「无独立配置存储」字面）。
 */
import { BaseError } from '../contracts/index.js';
import type { SessionEvent } from '../contracts/index.js';
import type { SessionLog } from '../session/index.js';
import { isSandboxMode, resolveEffectiveMode } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';
import {
  foldSessionApprovalPolicy,
  lastExplicitApprovalPolicy,
  setSessionApprovalPolicy,
} from './session-approval-policy.js';

/** `sandbox/mode` 事件载荷形（append 面 fold 面共用） */
export interface SandboxModeEventData {
  readonly mode: SandboxMode;
}

/**
 * 折叠会话 sandbox/mode 事件序列 → 生效档（最后一条胜出）。
 *
 * 预过滤 + 委托 safety resolveEffectiveMode（零新 fold 实现——全量正扫坏词
 * 抛 SANDBOX_MODE_INVALID 的律单源承袭；倒扫静默取合法尾档属 fail-open）。
 * **fallback 必填**：恒 = boot 解析值（M2——settings 显式 danger 属用户显式
 * 授权不被缺省吞；调用方〔conversation-stack 装配位 / 披露源〕显式传
 * `sandboxMode()` 解析值）。
 */
export function foldSessionSandboxMode(events: readonly SessionEvent[], fallback: SandboxMode): SandboxMode {
  return resolveEffectiveMode(
    events
      .filter((event) => event.type === 'sandbox/mode')
      .map((event) => {
        const data = event.data as Partial<SandboxModeEventData> | null;
        // 非字符串载荷防御归 ''（resolveEffectiveMode 坏词律收口——持久层
        // 异源写入形与手改库形同归 fail-loud）
        return { mode: typeof data?.mode === 'string' ? data.mode : '' };
      }),
    fallback,
  );
}

/**
 * 档位切换的会话基线（两轴 boot 解析值——会话无对应事件时的回落值；
 * 05 §1.1 `sandbox/mode` / `session/approval-policy` 两行「fallback 形参必填」
 * 的同形承载）。**必填**：离开 danger 的判定须读档位现值、恢复值须读策略
 * 现值与 boot 回落值——缺省误用即编译红（缺省回落会算出错误的恢复值，属
 * fail-open 方向）。装配位取 `stack.sandboxMode` / `stack.approvalPolicy`
 * （四层解析胜者）。
 */
export interface SessionModeBaseline {
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicyMode;
}

/**
 * 随档位实际写入的策略半边（切档回执拼装的数据源——session-tier-copy
 * `sandboxModeReceipt` 第二参同形）：
 * - 非恢复形（进 danger 的配对写入）：policy = 配对目标 MODE_PAIR_APPROVAL_POLICY、restored = false；
 * - 恢复形（离开 danger 的恢复写入）：policy = 恢复值、restored = true。
 */
export interface SessionModePolicyChange {
  readonly policy: ApprovalPolicyMode;
  /** 是否恢复形（离开 danger 的恢复写入——回执取「恢复为」措辞） */
  readonly restored: boolean;
}

/**
 * 档位切换结果：目标档 + 本次随档位**实际写入**的策略事件（未写 = undefined
 * ——无配对 / 非进档 / 恢复值等于现值；回执据此决定是否出策略半边）。
 */
export interface SessionModeChange {
  readonly mode: SandboxMode;
  readonly approvalPolicy: SessionModePolicyChange | undefined;
}

/** 档位切换的可选位 */
export interface SetSessionModeOptions {
  /**
   * 配对位（08 篇 L333 `pairApprovalPolicy`）——只在进 danger（现值非 danger
   * 而目标为 danger）时生效：`true` = 本次调用出自有确认闸的入口，请求把审批
   * 策略轴与沙箱轴成对写入；其余取值与缺席一律只切沙箱轴。
   */
  readonly pairApprovalPolicy?: boolean;
}

/**
 * 模式对的配对目标策略值（**单源**——YOLO = danger + auto-approve：2026-12-07 全自动审批
 * 策略值批翻档〔04 §9 L315 本日批注 ② / 07 §9 L322 本日批注 ①〕；修前 danger + on-request
 * 自此归「值词维持原词『无沙箱』」一格）：进 danger 经有确认闸的入口成对写入的审批策略
 * 值。写入面（本件 append 面）
 * 与呈现面（R03 确认面板的策略词与次行 / 切档回执的策略半边 / footer 与头卡的
 * 「档 × 策略 → 模式词」映射）同引本常量——改配对目标只动此一处；闭集字面量，词法
 * 合法性由类型承载（ApprovalPolicyMode）。
 */
export const MODE_PAIR_APPROVAL_POLICY: ApprovalPolicyMode = 'auto-approve';

/** 模式对的写入来源（05 §1.1 `session/approval-policy` 行 `source` 位——配对写入与恢复写入同记 mode-pair） */
const PAIR_SOURCE = 'mode-pair';

/**
 * 档位切换 append 面（单写者律：宿主装配独占——TUI picker / webui 桥 / ACP 面
 * 消费；不注册 ctx.get 服务面，插件结构性不可达）。
 *
 * 执行序：
 *  1. 目标档位词法校验 fail-loud（三档词表外抛 SANDBOX_MODE_INVALID——坏词
 *     不入账）；
 *  2. 读档位现值（fold 现值 ?? baseline.sandboxMode——与执法位同一读面；会话
 *     既有坏词事件抛 SANDBOX_MODE_INVALID）。至此零 append；
 *  3. **离开 danger**（现值 danger 而目标非 danger）：恢复值 = 最近一条
 *     `source: explicit` 的值 ?? baseline.approvalPolicy（读面坏词抛
 *     APPROVAL_POLICY_INVALID——先于任何 append）；不等于策略现值时先写恢复
 *     事件、后写档位事件；等于现值只写档位事件；
 *  4. **进 danger 且携配对位**：先写档位事件、后写配对事件
 *     `session/approval-policy {auto-approve, mode-pair}`；
 *  5. 其余：只写档位事件（两轴执法各读各的——行为零变）。
 *
 * 生效时机：执法消费（守门行 / fs fence / bash currentMode 三面单源闭包）
 * 每次工具调用现取 fold——下一工具调用起生效；披露消费每请求重算。策略半边
 * 同律（守门行 (5′) 免问位每次工具调用现取会话 fold 现值 ?? boot）。
 */
export function setSessionMode(
  session: SessionLog,
  mode: string,
  baseline: SessionModeBaseline,
  options?: SetSessionModeOptions,
): SessionModeChange {
  if (!isSandboxMode(mode)) {
    throw new BaseError(
      'SANDBOX_MODE_INVALID',
      `沙箱模式无效：${JSON.stringify(mode)}（可选值：read-only / workspace-write / danger）`,
    );
  }
  // —— 词法守卫之后 mode 已收窄为 SandboxMode；以下读取全在第一次 append 之前（恢复值先于任何 append 算出）——
  const events = session.events();
  const current = foldSessionSandboxMode(events, baseline.sandboxMode);
  if (current === 'danger' && mode !== 'danger') {
    // 离开 danger：恢复腿（不以配对位为前提——凡写者同律）
    const restore = lastExplicitApprovalPolicy(events) ?? baseline.approvalPolicy;
    const currentPolicy = foldSessionApprovalPolicy(events, baseline.approvalPolicy);
    if (restore !== currentPolicy) {
      // 先策略恢复（收紧向在前——经函数唯一写位，恢复值与来源先过词法校验）、后档位
      setSessionApprovalPolicy(session, restore, PAIR_SOURCE);
      session.append('sandbox/mode', { mode } satisfies SandboxModeEventData);
      return { mode, approvalPolicy: { policy: restore, restored: true } };
    }
  }
  // 先档位（等值选定照写——幂等律沿旧）
  session.append('sandbox/mode', { mode } satisfies SandboxModeEventData);
  // 进 danger 且携配对位：后策略（成对写两条会话事件——两词分立、不并词）
  if (mode === 'danger' && current !== 'danger' && options?.pairApprovalPolicy === true) {
    setSessionApprovalPolicy(session, MODE_PAIR_APPROVAL_POLICY, PAIR_SOURCE);
    return { mode, approvalPolicy: { policy: MODE_PAIR_APPROVAL_POLICY, restored: false } };
  }
  return { mode, approvalPolicy: undefined };
}
