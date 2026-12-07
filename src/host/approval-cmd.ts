/**
 * host/approval-cmd — 审批分档人面命令件（04 §9 定形块⑤ explain 人面 +
 * ⑥ 预设打包——2026-09-11 审批分档批 ap-3）。`/approval` TUI 命令（assembly
 * 直挂——与 /reload、/doors 同位，机制宿主有、不随插件换代卸除）。
 *
 * 四动词（无参 = status 缺省）：
 *  - `status`——当前态：sandbox 档 + 审批 policy 各自值与来源（读当前会话现值
 *    ?? 启动期四层解析胜者——装配根注入；无会话事件时来源词沿四层解析胜者标注
 *    〔2026-12-05 YOLO 线 Stage 1：04 §9 L352 ①〕；policy 行并列值域四值（2026-12-07 增 auto-approve）
 *    ask／on-request／never——2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190：
 *    07 §4.1 L322 R190注「/approval status 列值域与来源」——2026-12-07 闭集四值）+ 三档预设一览；
 *  - `entries`——策略表全列（**活体现读** tool-policy.json——执法面的活表 =
 *    启动加载 + 本进程追加并入〔04 §9 L354 主控裁定注读法乙 热载〕，手编条目须
 *    重启才入表；含文件路径与命中序说明：deny 命中恒最先终局、allow 取首个）；
 *  - `explain <tool> [pattern]`——真 adjudication 干跑：与守门行同一
 *    matchToolPolicy 纯函数（04 §9 ⑤定形），条目=活体现读、pattern=用户
 *    给定实参模拟；只读零副作用。**档位感知**（04 §9 ⑤ 追注）：无命中时的
 *    结论携当前审批档、按无升权申请判——免问判据与守门行 (5′) 位同一纯函数
 *    （safety adjudicateOnRequestExemption，非第二实现）：`ask` 照问照审、
 *    `on-request` × 围禁面内免问放行（policy-on-request）+ 升权尾注、围禁面
 *    之外照问照审、`never` 直接拒（policy-never——不发起问询）；策略表 allow／
 *    deny 命中仍先于档位分支呈现（评估序 (1)／(4) 在前）。**bash 族新序位结论行**
 *    （2026-12-05 YOLO 线 Stage 2b-①——04 §9 L352 本日批注 ② + 主控补充注 R7 / S-a）：
 *    结论行次序 = deny 命中行 → (3′) 工具腿必拒硬拒行（safety adjudicateToolLegDenial
 *    同源——先于 allow 命中行，落表 allow 条目对硬拒命令不生效、allow 行不出）→
 *    (3″) 危险命令命中行「照问照审（已知危险命令：<成员名>——落表允许条目与粘性
 *    不免问）」（命中时 allow 行不出）→ allow 命中行 → 档位分支；`never` 档的危险命令
 *    命中行文案「直接拒绝（已知危险命令：<成员名>——当前审批策略下不问）」；档位分支
 *    增判据四形「照问照审（已知危险命令：<成员名>——on-request 下不免问）」；
 *  - `preset <名>`——预设写盘（settings.json 两键 + tool-policy.json 建议
 *    集 append；半应用防护=坏形全拒；切换不清不删既有条目）；成功尾经
 *    onPresetApplied 落 preset/applied 审计（恰一笔——包装方 warn 不阻塞）。
 *    建议条目每条入表成功即经 onToolPolicyAppended 回调（always 回写热载——
 *    2026-12-05 YOLO 线 Stage 1：装配根接以并入活策略表，同进程新会话即刻按
 *    新表执法；04 §9 L354 主控裁定注读法乙）。
 *
 * 无 CLI 入口（07 §5：CLI 面只有 `--preset <名>` 逐次旗标——逐次生效不写
 * 盘，与写盘动词生效语义分立，04 §9 ⑥ ap-3 定形补充）。
 */
import { join, resolve as resolvePath } from 'node:path';

import {
  APPROVAL_POLICY_MODES,
  adjudicateOnRequestExemption,
  adjudicateToolLegDenial,
  canonicalPath,
  dangerousCommandAskFields,
  FS_WRITE_TOOLS,
  isSandboxConfinedTool,
  isSandboxExecLeg,
  matchToolPolicy,
  policyHitNote,
  recognizeDangerousCommand,
} from '../safety/index.js';
import type { DangerousCommandRecognition } from '../safety/index.js';
import type { ToolPolicyEntry } from '../safety/index.js';
import { approvalPresetOf, APPROVAL_PRESETS, presetSuggestedEntries } from '../safety/index.js';
import type { ApprovalPresetName } from '../safety/index.js';
import type { ApprovalPolicyMode, SandboxMode } from '../safety/index.js';

import { appendToolPolicyEntry, readToolPolicy, TOOL_POLICY_BASENAME, toolPolicyEntryOf } from './tool-policy-store.js';
import { writeHostSettings } from './settings-store.js';

/**
 * TUI 子动词册（R6 批 10j——补全源名集单源；增删动词同步 parseApprovalArgv
 * 与 APPROVAL_USAGE）。
 */
export const APPROVAL_SUBVERBS = ['status', 'entries', 'explain', 'preset'] as const;

/**
 * 用法说明（TUI 命令描述位 + 解析错回执共用单源）。
 *
 * 生效时点句（2026-12-05 码面冷读闸须修 N2 清偿——04 §9 L354 主控裁定注读法乙「热载落地后
 * 该句辖域收窄——toolPolicy 一件自此热载」+ F6 ③ 同句族连坐）：热载后策略表两路的本进程写入
 * （审批 always 回写 / preset 建议条目展开）入表即并入执法面的活表——entries 行与 preset 行的
 * 策略表半边取 F6 ③ 定句字面「本进程写入的条目即刻生效，手编文件的改动须重启生效」；preset 行
 * 两旋钮半边取「以后启动的默认值；当前会话不变（会话内经 /permissions 切换）」（修前
 * 「下次启动/新装配生效」对已热载的建议条目是假句、且属 F6 ③ 明令退役的措辞）。三句的连接
 * 框架为主控追认的自拟（码面冷读二轮 裁定 ①），半边措辞逐字取定句；preset 行半边标点与
 * status 预设行 / preset 回执同形取「；」（码面冷读三轮 裁定 ⑦）。
 */
export const APPROVAL_USAGE = `/approval [status] | entries | explain <tool> [pattern] | preset <名>
  status                 当前态：sandbox 模式 + 审批 policy（值 + 来源）+ 三种预设一览
  entries                策略表全列（立即读取 tool-policy.json 的当前内容——本进程写入的条目即刻生效，手编文件的改动须重启生效）
  explain <tool> [pattern]  真裁决干跑（守门行同一 matchToolPolicy）：fs 族须带路径前缀参数、bash 须带命令原文、整名族三种并列
  preset <名>            预设写盘（conservative|balanced|open——sandbox 模式与审批策略写入 settings.json，作为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）；建议集追加的条目即刻生效）
（CLI 面无本命令——「berry run --preset <名>」为逐次生效不写盘）`;

/** 子命令形（TUI parseApprovalArgv 产物——tagged union） */
export type ApprovalSub =
  | { readonly sub: 'status' }
  | { readonly sub: 'entries' }
  | { readonly sub: 'explain'; readonly tool: string; readonly pattern?: string }
  | { readonly sub: 'preset'; readonly name: string };

/** 命令结算（TUI 装配面消费 text 呈现；ok 位测试面断言用） */
export interface ApprovalCommandOutcome {
  readonly ok: boolean;
  readonly text: string;
}

/**
 * 当前态注入面（装配根**每次命令调用现取**注入——2026-12-05 YOLO 线 Stage 1 读面：
 * 04 §9 L352 ①「(a) 当前态行的策略值与 sandbox 模式行 = 聚焦会话 fold 现值 ?? boot
 * 解析值」；修前为装配期四层解析胜者快照——同屏 /status 与 footer 已读会话现值而本面
 * 两行异源）。读失败（会话 fold 坏词抛）由装配位上抛——落点 = 命令腿通用「命令异常：」
 * 回执（05 §1.1 session/approval-policy 行主控补充注 ②）。
 */
export interface ApprovalStatusFace {
  /** 当前沙箱档（聚焦会话 sandbox/mode fold 现值 ?? boot 解析值） */
  readonly mode: SandboxMode;
  /** 当前审批策略档（聚焦会话 session/approval-policy fold 现值 ?? boot 解析值） */
  readonly policy: ApprovalPolicyMode;
  /**
   * 档位来源标注：无切档事件时沿 boot 来源词（如「CLI --read-only」/「CLI --preset open」/
   * 「settings.json」/「默认（代码内置）」）；会话内切档后 = 「本会话内切换」
   * （sandbox/mode 事件无 source 位——档位轴一律取该词）
   */
  readonly modeSource: string;
  /**
   * policy 来源标注：无策略事件时沿 boot 三来源词；会话内切换后随策略事件 source 取词
   * （04 §9 L352 ①——explicit → 「本会话内切换」、mode-pair → 「随无沙箱模式切换」）
   */
  readonly policySource: string;
}

/** 命令面 deps（装配面注入——纯逻辑件零 fs 直连） */
export interface ApprovalCommandDeps {
  /** 数据目录（null = 纯 memory 诊断形——entries/explain 放行空面、preset 写动词拒） */
  readonly dataDir: string | null;
  /**
   * 策略表条目入表回调（always 回写热载——2026-12-05 YOLO 线 Stage 1，04 §9 L354
   * 主控裁定注读法乙 + F6 ①「两条写路同律」）：preset 建议集展开每条经写侧正门
   * `appendToolPolicyEntry` 返回 `appended` 即回调一次（携落表行形——与文件逐字
   * 同），装配根接以并入活策略表（同进程新会话即刻按新表执法）；`duplicate` /
   * `rejected` 不回调。缺省不传 = 不并入（独立装配 / 单测形）。
   */
  readonly onToolPolicyAppended?: (entry: ToolPolicyEntry) => void;
  /** 当前态（status 段呈现——装配根注入四层解析胜者） */
  readonly status: ApprovalStatusFace;
  /** 工作区根取值器（preset 建议集 pattern 锚点 + explain fs 族 canonical 模拟） */
  readonly workspace: () => string;
  /**
   * preset/applied 落账 seam（写盘成功尾恰一次——载荷 {preset, sandboxMode,
   * approvalPolicy, appended}；approvalPolicy 值域随 ApprovalPolicyMode 四值
   * 扩——R190，现三预设打包恒 `ask`；落账失败由包装方 warn 不阻塞——写盘已生效）。
   */
  readonly onPresetApplied?: (
    preset: ApprovalPresetName,
    sandboxMode: SandboxMode,
    approvalPolicy: ApprovalPolicyMode,
    appended: number,
  ) => void;
}

/**
 * TUI 面 argv 解析（零旗标面——本命令族无旗标）。无参 = status 缺省动词。
 */
export function parseApprovalArgv(
  argv: readonly string[],
): { ok: true; sub: ApprovalSub } | { ok: false; message: string } {
  const [verb, ...rest] = argv as string[];
  if (verb === undefined) return { ok: true, sub: { sub: 'status' } };
  if (verb.startsWith('--')) return { ok: false, message: `本命令族无旗标。\n${APPROVAL_USAGE}` };
  if (rest.some((tok) => tok.startsWith('--'))) return { ok: false, message: `本命令族无旗标。\n${APPROVAL_USAGE}` };
  if (verb === 'status') {
    if (rest.length > 0) return { ok: false, message: `status 不收位置参数。\n${APPROVAL_USAGE}` };
    return { ok: true, sub: { sub: 'status' } };
  }
  if (verb === 'entries') {
    if (rest.length > 0) return { ok: false, message: `entries 不收位置参数。\n${APPROVAL_USAGE}` };
    return { ok: true, sub: { sub: 'entries' } };
  }
  if (verb === 'explain') {
    if (rest.length < 1 || rest.length > 2 || (rest[0] as string) === '') {
      return {
        ok: false,
        message: `explain 须带 <tool> 一至两参（fs 族须带路径前缀、bash 须带命令原文）。\n${APPROVAL_USAGE}`,
      };
    }
    return {
      ok: true,
      sub: { sub: 'explain', tool: rest[0] as string, ...(rest[1] !== undefined ? { pattern: rest[1] } : {}) },
    };
  }
  if (verb === 'preset') {
    if (rest.length !== 1 || (rest[0] as string) === '') {
      return { ok: false, message: `preset 须带 <名> 一参数（conservative|balanced|open）。\n${APPROVAL_USAGE}` };
    }
    return { ok: true, sub: { sub: 'preset', name: rest[0] as string } };
  }
  return {
    ok: false,
    message: `未知子命令：${verb}（合法：${APPROVAL_SUBVERBS.join('/')}）。\n${APPROVAL_USAGE}`,
  };
}

/** 策略表条目单行渲染（entries 与 explain 命中行共用——六字段全列） */
function renderEntry(entry: ToolPolicyEntry, index: number): string {
  const bits = [`tool=${entry.tool}`];
  if (entry.pattern !== undefined) bits.push(`pattern=${entry.pattern}`);
  bits.push(`decision=${entry.decision}`);
  if (entry.effect !== undefined) bits.push(`effect=${entry.effect}`);
  if (entry.reason !== undefined) bits.push(`reason=${entry.reason}`);
  if (entry.expiresAt !== undefined) bits.push(`expiresAt=${new Date(entry.expiresAt).toISOString()}`);
  return `  [${index}] ${bits.join(' ')}`;
}

/** status 渲染（当前态两旋钮 + 来源 + 三档预设一览——纯读零副作用；值与来源读会话现值） */
function renderStatus(deps: ApprovalCommandDeps): ApprovalCommandOutcome {
  const lines: string[] = [];
  // 首行限定读为**启动期回落值**的来源序（04 §9 L352 F4）——会话内切换后的来源词以
  // 注入面两值为准（本会话内切换 / 随无沙箱模式切换）
  lines.push('当前态（四层解析胜者——工具参数 > 会话策略 > CLI 旗标 > settings.json > 代码常量）：');
  lines.push(`  sandbox 模式 = ${deps.status.mode}（来源：${deps.status.modeSource}）`);
  // 审批 policy 行（R190——07 §4.1 L322 R190 注「/approval status 列值域与来源」——2026-12-07 四值）：
  // 当前值 + 来源 + 值域四值列举（词序单源 safety APPROVAL_POLICY_MODES——2026-12-07 缺省 on-request、
  // auto-approve 为合法可选档）；当前值 / 来源 = 注入面会话现值
  //（04 §9 L352 ①）
  lines.push(
    `  审批 policy = ${deps.status.policy}（来源：${deps.status.policySource}；值域 ${APPROVAL_POLICY_MODES.join(' | ')}）`,
  );
  // 邻句（2026-12-05 YOLO 线 Stage 1——04 §9 L352 F4 定句 + L354 F6 ③ / R6）：修前
  // 「本面为启动时加载的副本——…」自 /approval 读面改会话现值起失实，整句改述为
  // 「sandbox 模式与审批策略读当前会话现值；策略表经本进程写入的条目即刻生效——手编
  // 文件的改动须重启生效；/approval entries 与 explain 立即读取文件」（「即刻生效」句
  // 以 always 回写热载已落为前提——同线前序笔）
  lines.push(
    '  （sandbox 模式与审批策略读当前会话现值；策略表经本进程写入的条目即刻生效——手编文件的改动须重启生效；/approval entries 与 explain 立即读取文件）',
  );
  // 预设行（04 §9 L354 F6 ③ + R1 辖句收窄——「以后启动的默认值；当前会话不变（会话内
  // 经 /permissions 切换）」只辖预设写盘两句）：写盘动词改持久缺省、不翻当前会话。
  // 半边标点取规范逐字（2026-12-05 码面冷读二轮 S-4 清偿——07 §4.1 L322 主控裁定注 ② /
  // 04 §9 L352 主控裁定注 ②「两处同形」给字面）：落码自拟的「默认值，」改回「默认值；」
  //（外层分句以「；」并列不构成歧义）
  lines.push(
    '预设三种（preset <名> 写盘——sandbox 模式与审批策略为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）；策略表本进程写入的条目即刻生效，手编文件的改动须重启生效）：',
  );
  for (const preset of APPROVAL_PRESETS) {
    lines.push(`  ${preset.name}: ${preset.description}`);
  }
  return { ok: true, text: lines.join('\n') };
}

/**
 * entries 渲染（现读文件全列——含手编条目；执法面的活表 = 启动加载 + 本进程追加并入〔04 §9
 * L354 主控裁定注读法乙 热载〕，手编条目须重启才入表；含命中序说明）
 */
function renderEntries(deps: ApprovalCommandDeps): ApprovalCommandOutcome {
  if (deps.dataDir === null) {
    return { ok: true, text: '纯 memory 诊断形无数据目录——策略表缺失（空清单）。' };
  }
  const load = readToolPolicy(deps.dataDir);
  const path = join(deps.dataDir, TOOL_POLICY_BASENAME);
  if (!load.healthy) {
    // 坏形真源随载（发现 #26）：升格语境下真源可以是旧名 allowlist.json——
    // 指错文件会把用户引去修一个不存在的新名文件
    const badPath = load.unhealthyPath ?? path;
    return { ok: false, text: `策略表文件格式异常（${badPath}）——本次按空策略表处理；修复该文件前 preset 拒绝执行。` };
  }
  const lines: string[] = [];
  // 段头生效时点句（2026-12-05 码面冷读闸须修 N2——04 §9 L354 主控裁定注读法乙 + F6 ③ 同句族
  // 连坐）：修前「启动时加载的是当时副本，两时点可能不同」是读 / 执不同步时代的披露句——热载后
  // 本进程写入的条目即刻入活表，与文件之间只剩手编条目的时差；策略表半边取 F6 ③ 定句字面
  lines.push(`策略表（立即读取 ${path} 的当前内容——本进程写入的条目即刻生效，手编文件的改动须重启生效）：`);
  if (load.entries.length === 0) {
    lines.push('  （空——无任何条目）');
  } else {
    load.entries.forEach((entry, index) => lines.push(renderEntry(entry, index)));
  }
  lines.push('命中序：deny 命中恒最先且终局（硬拒，任何面不可翻转）；无 deny 命中时取首个未过期 allow（免问）。');
  return { ok: true, text: lines.join('\n') };
}

/**
 * 无命中的档位分支结论行尾（04 §9 ⑤ explain 追注「档位感知」——免问判据与守门
 * 行共用纯函数 adjudicateOnRequestExemption，非第二实现）：干跑携当前档、按
 * **无升权申请**判（实参缺席）。围禁面按名册判、名级——fs 写族的 carve-out／
 * fence／可写根三位与沙箱 read-only 让棒不在干跑面（`carryNote` 沿各族 allow
 * 行既有「……照走」形如实尾注）。cause → 结论：
 * - 免问（on-request × 围禁面内）→「免问放行（policy-on-request——沙箱内免
 *   问）」+「携升权申请时由工具腿升权审批恰一次问询」尾注（04 §9 L352 本日批注 ②
 *   ——升权单问后旧尾注「照入审批」读作恰一次问询）；
 * - auto-approve 四档分支（2026-12-07 全自动审批策略值批——04 §9 L352 本日批注 + 主控
 *   补充注〔承甲路 A1〕〔承乙路 B2 / S3 / S4〕）：围禁面内且无升权申请 →「免问放行
 *   （policy-auto-approve——全自动，含已知危险命令）」；围禁面之外 → 沙箱档 danger
 *   「免问放行（policy-auto-approve——全自动，含宿主侧工具）」/ 沙箱在座「直接拒
 *   （policy-auto-approve——沙箱在座，不授沙箱外权限）」；该档下 explain 任一处不出
 *   「照问照审」；免问放行行尾注「携升权申请时直接拒、不发起询问」（干跑恒无实参——
 *   升权形结构性不可达，只作尾注）；
 * - policy-never →「直接拒（policy-never——不发起问询）」（「无审批面」专指
 *   headless 无应答者，不在此用）；
 * - dangerous-command（判据四——04 §9 L352 本日批注 ②：on-request × 围禁面 × 无
 *   升权申请 × 危险命令识别命中）→「照问照审（已知危险命令：<成员名>——on-request
 *   下不免问）」（成员人面词经 dangerousCommandAskFields 单源取句；仅超帽形取定句）；
 * - policy-ask／围禁面外／携申请 →「照问照审」（沿旧；围禁面外注明与 ask 档
 *   同形）。
 *
 * `dangerous` = 调用方对命令原文的识别结论（非 bash 族 / 未命中 = undefined——
 * 守门行 (5′) 位同携；2026-12-05 YOLO 线 Stage 2b-①）。
 */
function renderPolicyVerdict(
  policy: ApprovalPolicyMode,
  sandboxMode: SandboxMode,
  toolName: string,
  carryNote?: string,
  dangerous?: DangerousCommandRecognition,
): string {
  const verdict = adjudicateOnRequestExemption({
    policyMode: policy,
    sandboxMode,
    toolName,
    args: undefined,
    ...(dangerous !== undefined ? { dangerousCommand: dangerous } : {}),
  });
  if (verdict.exempt) {
    // auto-approve 免问放行行（括注按调用位两形——围禁面内「含已知危险命令」/ 围禁面之外
    // 「含宿主侧工具」；呈现位按名册判，名册判据单源）：升权尾注 = 直接拒、不发起询问
    if (verdict.reason === 'policy-auto-approve') {
      const scopeNote = isSandboxConfinedTool(toolName) ? '全自动，含已知危险命令' : '全自动，含宿主侧工具';
      return `免问放行（${verdict.reason}——${scopeNote}${carryNote !== undefined ? `；${carryNote}` : ''}）——携升权申请时直接拒、不发起询问`;
    }
    return `免问放行（${verdict.reason}——沙箱内免问${carryNote !== undefined ? `；${carryNote}` : ''}）——携升权申请时由工具腿升权审批恰一次问询`;
  }
  if (verdict.cause === 'outside-confinement-surface' && policy === 'auto-approve') {
    return '直接拒（policy-auto-approve——沙箱在座，不授沙箱外权限）';
  }
  switch (verdict.cause) {
    case 'policy-never':
      return '直接拒（policy-never——不发起问询）';
    case 'outside-confinement-surface':
      return '照问照审（回落审批——不在沙箱围禁面，on-request 档下与 ask 档同形）';
    case 'dangerous-command': {
      // 仅超帽形（无成员）的定句自带破折号——其后以分号接尾注（码面冷读乙 S5：不双破折号连排）
      const reason = dangerousCommandAskFields(dangerous!);
      return `照问照审（${reason.reason}${reason.dangerousCommand === undefined ? '；' : '——'}on-request 下不免问）`;
    }
    default:
      return '照问照审（回落审批）';
  }
}

/**
 * explain 干跑（04 §9 ⑤——真 adjudication 纯函数，与守门行同一
 * matchToolPolicy + policyHitNote 三面同源；无命中结论走 renderPolicyVerdict
 * ——档位分支与守门行同判同源）：
 *  - fs 族（write/edit）：只试 write 档 + pattern 参数必填（作为写目标
 *    canonical 路径模拟——相对则锚 workspace）；
 *  - 沙箱 exec 腿（bash）：只试 exec 档 + pattern 参数必填（作为命令原文——
 *    剥壳词干判定）；
 *  - 其余整名族：read/write/exec 三档并列（无实参依赖，三档各自成行）——
 *    read 档行任何审批档都走 (3) 放行、不进档位分支。
 * 策略表 allow／deny 命中先于档位分支呈现（评估序 (1)／(4) 在前——命中行沿旧，
 * 不叠档位结论）。条目 = 活体现读；只读零副作用。
 */
function renderExplain(
  sub: { readonly tool: string; readonly pattern?: string },
  deps: ApprovalCommandDeps,
): ApprovalCommandOutcome {
  if (deps.dataDir === null) {
    return { ok: true, text: '纯 memory 诊断形无数据目录——策略表缺失（空清单），无条目可判。' };
  }
  const load = readToolPolicy(deps.dataDir);
  if (!load.healthy) {
    // 坏形真源随载（发现 #26——同 renderEntries 注）
    const badPath = load.unhealthyPath ?? join(deps.dataDir, TOOL_POLICY_BASENAME);
    return { ok: false, text: `策略表文件格式异常（${badPath}）——已按空策略表处理，干跑判定不可用。` };
  }
  const now = Date.now();
  const workspaceRoot = deps.workspace();
  const policy = deps.status.policy;
  const lines: string[] = [];
  lines.push(
    `explain ${sub.tool}${sub.pattern !== undefined ? ` ${sub.pattern}` : ''}（干跑——条目立即读取 ${join(deps.dataDir, TOOL_POLICY_BASENAME)}；无命中的结论按当前审批档 ${policy} 判）：`,
  );

  // fs 族：pattern 必填（写目标路径模拟——canonical 化同守门行语义）
  if (FS_WRITE_TOOLS.has(sub.tool)) {
    if (sub.pattern === undefined) {
      return {
        ok: false,
        text: `${sub.tool} 属 fs 写族——explain 须带路径前缀第二参（写目标模拟：/approval explain ${sub.tool} <路径>）。\n${APPROVAL_USAGE}`,
      };
    }
    // 相对路径锚 workspace 后 canonical 化（macOS /var 符号链→/private/var
    // 等陷阱——与守门行 extractWritePaths 产物的 canonical 绝对形同语义；
    // canonicalPath 自带父目录递归解析，不存在路径亦得稳定绝对形）
    const target = canonicalPath(resolvePath(workspaceRoot, sub.pattern));
    const hit = matchToolPolicy(
      load.entries,
      { tool: sub.tool, effect: 'write', writePaths: [target], workspace: workspaceRoot },
      now,
    );
    lines.push(
      hit === undefined
        ? `  write 级别（写目标 ${target}）：无命中——${renderPolicyVerdict(policy, deps.status.mode, sub.tool, 'fence/可写根照走')}`
        : `  write 级别（写目标 ${target}）：命中 ${policyHitNote(hit)} → ${hit.entry.decision === 'deny' ? '硬拒（用户主权，任何面不可翻转）' : '免问放行（advisory——fence/可写根照走）'}`,
    );
    if (hit !== undefined) lines.push(renderEntry(hit.entry, hit.index));
    return { ok: true, text: lines.join('\n') };
  }

  // 沙箱 exec 腿：pattern 必填（命令原文——剥壳词干判定；exec 腿名取围禁面
  // 名册单源——`bash` 名不在此另写）
  if (isSandboxExecLeg(sub.tool)) {
    if (sub.pattern === undefined) {
      return {
        ok: false,
        text: `${sub.tool} explain 须带命令原文第二参（/approval explain ${sub.tool} <命令>）。\n${APPROVAL_USAGE}`,
      };
    }
    const hit = matchToolPolicy(
      load.entries,
      { tool: sub.tool, effect: 'exec', bashCommand: sub.pattern, workspace: workspaceRoot },
      now,
    );
    const execHead = `  exec 级别（命令「${sub.pattern}」）：`;
    // 结论行次序（04 §9 L352 本日批注 ② + 主控补充注 R7 / S-a——与守门评估序同序）：
    // deny 命中行 → (3′) 工具腿必拒硬拒行 → (3″) 危险命令命中行 → allow 命中行 → 档位分支
    // ① deny 命中（(1) 最先——任何面不可翻转）
    if (hit !== undefined && hit.entry.decision === 'deny') {
      lines.push(`${execHead}命中 ${policyHitNote(hit)} → 硬拒（用户主权，任何面不可翻转）`);
      lines.push(renderEntry(hit.entry, hit.index));
      return { ok: true, text: lines.join('\n') };
    }
    // ② (3′) 工具腿必拒不问（safety adjudicateToolLegDenial——与守门行同一纯函数；解析锚 =
    //    工作区根〔explain 无 cwd 实参〕）：先于 allow 命中行——落表 allow 条目对硬拒命令
    //    恒不生效，allow 命中行不出（S-a 对 (3″) 的同向处置）
    const legDenial = adjudicateToolLegDenial(sub.pattern, workspaceRoot);
    if (legDenial !== undefined) {
      lines.push(`${execHead}硬拒（${legDenial.code}——任何模式恒拒、不发起问询）`);
      return { ok: true, text: lines.join('\n') };
    }
    // ③ (3″) 危险命令识别命中（04 §9 L350 主控补充注 (p)）——不被 (4) allow 免问
    const dangerous = recognizeDangerousCommand(sub.pattern);
    if (dangerous !== undefined) {
      const reason = dangerousCommandAskFields(dangerous).reason; // 「已知危险命令：<成员名>」/ 仅超帽定句
      // 尾注连接符：成员形用破折号；仅超帽形的定句自带破折号——改用分号（码面冷读乙 S5：不双破折号连排）
      const joiner = dangerous.members.length === 0 ? '；' : '——';
      if (policy === 'never') {
        // S-a：never 档的命中行文案——(6) 入口即拒，不呈「照问照审」
        lines.push(`${execHead}直接拒绝（${reason}${joiner}当前审批策略下不问）`);
        return { ok: true, text: lines.join('\n') };
      }
      if (policy === 'auto-approve') {
        // auto-approve（2026-12-07）：(3″) 只辖 ask / on-request——危险命令命中行不出。与守门同判
        //（04 §9 L350 承乙路 B1/B4 注 ③——码面冷读甲路 F1）：危险命令命中而落表 allow 命中时 (4) 照放行、
        // 章词 policy-allow:<条目序>（先判 allow 命中——deny 命中已在 ① 先出）；无 allow 命中才到 (5′)
        // 落 policy-auto-approve 免问放行行
        if (hit !== undefined && hit.entry.decision === 'allow') {
          lines.push(`${execHead}命中 ${policyHitNote(hit)} → 免问放行（advisory——confine/沙箱面照走）`);
          lines.push(renderEntry(hit.entry, hit.index));
          return { ok: true, text: lines.join('\n') };
        }
        lines.push(
          `${execHead}无命中——${renderPolicyVerdict(policy, deps.status.mode, sub.tool, 'confine/沙箱面照走', dangerous)}`,
        );
        return { ok: true, text: lines.join('\n') };
      }
      // (3″) 命中行；其后 allow 命中行不出（该条目对本命令不免问——S-a）
      lines.push(`${execHead}照问照审（${reason}${joiner}落表允许条目与粘性不免问）`);
      // 档位分支（判据四形 / ask 档沿旧）
      lines.push(
        `  （当前审批档 ${policy}：${renderPolicyVerdict(policy, deps.status.mode, sub.tool, 'confine/沙箱面照走', dangerous)}）`,
      );
      return { ok: true, text: lines.join('\n') };
    }
    // ④ allow 命中行（(4)）→ ⑤ 档位分支（无命中）
    lines.push(
      hit === undefined
        ? `${execHead}无命中——${renderPolicyVerdict(policy, deps.status.mode, sub.tool, 'confine/沙箱面照走')}`
        : `${execHead}命中 ${policyHitNote(hit)} → 免问放行（advisory——confine/沙箱面照走）`,
    );
    if (hit !== undefined) lines.push(renderEntry(hit.entry, hit.index));
    return { ok: true, text: lines.join('\n') };
  }

  // 整名族：三档并列（pattern 忽略——整名匹配形条目不收实参）
  if (sub.pattern !== undefined) {
    lines.push(`  （${sub.tool} 属整名族——第二参忽略〔条目命中不依赖调用实参〕）`);
  }
  let any = false;
  for (const effect of ['read', 'write', 'exec'] as const) {
    const hit = matchToolPolicy(load.entries, { tool: sub.tool, effect, workspace: workspaceRoot }, now);
    if (hit === undefined) {
      // read 档行：任何审批档都走 (3) 放行，不进档位分支（ deny 可拦 read 档
      // 工具——那是命中行，已在上方呈现）；write／exec 档行进档位分支
      lines.push(
        `  ${effect} 级别：无命中——${effect === 'read' ? 'read 档放行（只读不经审批对，任何审批档同形）' : renderPolicyVerdict(policy, deps.status.mode, sub.tool)}`,
      );
      continue;
    }
    any = true;
    lines.push(
      `  ${effect} 级别：命中 ${policyHitNote(hit)} → ${hit.entry.decision === 'deny' ? '硬拒（用户主权，任何面不可翻转）' : '免问放行（advisory）'}`,
    );
    lines.push(renderEntry(hit.entry, hit.index));
  }
  if (!any) {
    // 汇总行同档位感知（write／exec 档结论与各档位行同源同判——不再以「照问
    // 照审」一语概括 never／on-request 两档）
    const verdict = adjudicateOnRequestExemption({
      policyMode: policy,
      sandboxMode: deps.status.mode,
      toolName: sub.tool,
      args: undefined,
    });
    const tail = !verdict.exempt
      ? verdict.cause === 'policy-never'
        ? 'write／exec 档直接拒（policy-never——不发起问询）'
        : verdict.cause === 'outside-confinement-surface' && policy === 'auto-approve'
          ? // auto-approve × 沙箱在座（2026-12-07——乙路 B2：汇总行按同一纯函数取尾句，修前「照问照审」误呈）
            'write／exec 档直接拒（policy-auto-approve——沙箱在座，不授沙箱外权限）'
          : '该工具照问照审'
      : verdict.reason === 'policy-auto-approve'
        ? 'write／exec 档免问放行（policy-auto-approve——全自动，含宿主侧工具）'
        : '该工具免问放行（policy-on-request）';
    lines.push(`  （无任何命中——${tail}）`);
  }
  return { ok: true, text: lines.join('\n') };
}

/**
 * preset 写盘（04 §9 ⑥——展开式非引用式；序 = 预设名解析 → 策略表健康前置
 * 〔半应用防护：坏形全拒，settings 不写〕 → settings.json 两键合并写 →
 * 建议集逐条经写侧唯一正门 append〔幂等去重〕 → 审计恰一笔 → 诚实回执）。
 */
function runPreset(name: string, deps: ApprovalCommandDeps): ApprovalCommandOutcome {
  const preset = approvalPresetOf(name);
  if (preset === undefined) {
    return {
      ok: false,
      text: `未知预设名：${name}（合法：${APPROVAL_PRESETS.map((p) => p.name).join('|')}）。\n${APPROVAL_USAGE}`,
    };
  }
  if (deps.dataDir === null) {
    return { ok: false, text: '纯 memory 诊断形无数据目录——preset 写动词不可用（无落点）。' };
  }
  // 半应用防护第一闸：策略表坏形期全拒（档位与条目两文件原子性不可得，宁全
  // 拒不留半应用态——04 §9 ⑥ ap-3 定形补充）
  const load = readToolPolicy(deps.dataDir);
  if (!load.healthy) {
    // 坏形真源随载（发现 #26——同 renderEntries 注）
    const badPath = load.unhealthyPath ?? join(deps.dataDir, TOOL_POLICY_BASENAME);
    return {
      ok: false,
      text: `策略表文件格式异常（${badPath}）——preset 整体拒绝（防改到一半：settings.json 未写、条目也未追加）；修复该文件后重试。`,
    };
  }
  // 两旋钮合并写（保留未知键——用户手编面不因预设切换损毁）
  const write = writeHostSettings(deps.dataDir, {
    sandboxMode: preset.sandboxMode,
    approvalPolicy: preset.approvalPolicy,
  });
  if (write === 'rejected') {
    return { ok: false, text: 'settings.json 格式异常期间拒绝写入——preset 未完成（修复该文件后重试）。' };
  }
  // 建议集展开 append（写侧唯一正门——幂等去重；conservative/balanced 空集零写入）
  const drafts = presetSuggestedEntries(preset.name, deps.workspace());
  let appended = 0;
  for (const draft of drafts) {
    const result = appendToolPolicyEntry(deps.dataDir, draft);
    if (result === 'appended') {
      appended += 1;
      // 热载（04 §9 L354 F6 ①——与装配根 persistToolPolicy 回调同走写侧正门）：入表
      // 成功即回调（行形单源 toolPolicyEntryOf——与文件逐字同）；duplicate / rejected 不回调
      deps.onToolPolicyAppended?.(toolPolicyEntryOf(draft));
    }
    if (result === 'rejected') {
      return {
        ok: false,
        text: `条目追加被拒（策略表格式异常期间拒写）——settings.json 两键已写（${preset.sandboxMode}/${preset.approvalPolicy}）、已追加 ${appended} 条后中止；修复 tool-policy.json 后重试补齐。`,
      };
    }
  }
  // 审计恰一笔（成功尾——包装方 warn 不阻塞）
  deps.onPresetApplied?.(preset.name, preset.sandboxMode, preset.approvalPolicy, appended);
  const lines: string[] = [];
  lines.push(`已切换预设：${preset.name}——${preset.description}`);
  lines.push(
    `  settings.json ← sandboxMode=${preset.sandboxMode} + approvalPolicy=${preset.approvalPolicy}（合并写，未知键保留）`,
  );
  lines.push(
    appended > 0
      ? `  tool-policy.json ← 建议集追加 ${appended} 条（幂等去重——重复条目不二写）`
      : '  tool-policy.json ← 建议集空，零写入',
  );
  lines.push('  切换不清不删既有条目（含从 open 切回——撤除建议条目归手删）；既有会话粘性与在身审批不受影响。');
  // 生效时点诚实句（2026-12-05 YOLO 线 Stage 1 热载翻档——04 §9 L354 主控裁定注读法乙
  // + F6 ③ + R1 辖句收窄）：两旋钮写盘只改持久缺省（以后启动的默认值；当前会话不变，
  // 会话内切换走 /permissions；不写「或新会话」——同进程新会话不重读 settings）；策略表
  // 自热载落地点起本进程写入的条目即刻生效（修前「均为启动时加载的副本——当前进程
  // 不变」对策略表失实），手编文件的改动仍须重启生效。两旋钮半边标点取规范逐字
  //（2026-12-05 码面冷读二轮 S-4 清偿——07 §4.1 L322 主控裁定注 ②：落码自拟的破折号
  // 「默认值——」改回「默认值；」，与 /approval status 预设行同形）
  lines.push(
    '生效时点（诚实）：sandbox 模式与审批策略为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）；策略表本进程写入的条目即刻生效，手编文件的改动须重启生效；/approval entries 与 explain 立即读取文件，改动即时可见。',
  );
  return { ok: true, text: lines.join('\n') };
}

/** `/approval` 命令面主入口（sub → 结算形；写动词失败零审计） */
export function runApprovalCommand(sub: ApprovalSub, deps: ApprovalCommandDeps): ApprovalCommandOutcome {
  switch (sub.sub) {
    case 'status':
      return renderStatus(deps);
    case 'entries':
      return renderEntries(deps);
    case 'explain':
      return renderExplain(sub, deps);
    case 'preset':
      return runPreset(sub.name, deps);
  }
}
