/**
 * L3 safety — 沙箱 seam（04 §8 执行 seam 与 fail-closed 条）。
 *
 * confine(argv, policy) → ConfinedArgv 是纯包装接口：后端无状态、策略逐调用
 * 携带、消费方（bash 工具等）自行 spawn——沙箱不造进程，只约束进程。后端
 * 差异数据化下发（denialSignatures / runnerFailureRules），消费方零后端知识。
 * 无可用后端抛 SANDBOX_UNAVAILABLE——fail-closed，绝不静默裸跑。
 *
 * 本文件同时持有：effective mode 三级解析的 fold 半边（显式档是调用方的
 * 事，会话 override 事件与部署缺省在此折叠）+ 升权词汇（严格变宽阶梯 /
 * 成对必填校验 / 统一拒绝标记）——bash 与 fs 两族工具共享同一 home，防文
 * 案与顺序漂移。
 *
 * 与 berry 分叉注记：①第三档定名 `danger`（短名——04 §8 拍板）；②折叠
 * 缺省档 = workspace-write（04 §8「个人开发机形态的实用缺省」；berry 的
 * read-only 兜底不承）。
 */

import { BaseError } from '../contracts/index.js';
import type {
  ApprovalOutcome,
  ApprovalPolicyMode,
  ApprovalRequest,
  DecisionSource,
  SandboxBackend,
  SandboxMode,
  ToolPolicyDraft,
} from './types.js';
import { canonicalPath, deriveWritableRoots } from './roots.js';
import { sensitiveReadFiles } from './sensitive.js';
// 围禁面名册的 fs 写族面取自策略引擎同一名集（FS_WRITE_TOOLS——fs 写族定义唯一处）
import { FS_WRITE_TOOLS } from './tool-policy.js';
// 平台链引用（函数体内才调用，无顶层互调——与后端文件的双向引用安全）
import { createSeatbeltBackend } from './seatbelt.js';
import { createBwrapBackend } from './bwrap.js';

/* ------------------------------------------------------------------ */
/* 策略与结果类型                                                       */
/* ------------------------------------------------------------------ */

/**
 * 沙箱策略（逐调用携带）。三档一律进 confine（04 §8 定形②「任何档一律」
 * 字面执法——2026-09-08 P0①）：danger 档同过最小读 deny profile（受限两
 * 档额外叠拒写与根允许），无「不进沙箱」的档位。
 */
export interface SandboxPolicy {
  /** 请求档位（三档全词汇；danger 形 = 最小读 deny——后端件分支定形） */
  readonly mode: SandboxMode;
  /** 工作区根（canonical 绝对路径；可写根推导锚点） */
  readonly workspaceRoot: string;
  /** 可写根显式覆盖（缺省 deriveWritableRoots(workspaceRoot, mode)——与 fs fence 同源） */
  readonly writableRoots?: readonly string[];
  /**
   * 读 deny 集显式覆盖（canonical 绝对路径；缺省由服务侧 dataDir 派生
   * enrich——调用方零敏感集知识。空数组 = 显式无读 deny；与 undefined
   * 「未携带」语义分立）。
   */
  readonly denyReadFiles?: readonly string[];
  /**
   * 写 deny 集显式覆盖（canonical 绝对路径——04 §8 腿二：bash 非白名单
   * 形的 workspace `.git` 写遮蔽等）。服务侧 dataDir 在场时**恒并入**数据
   * 目录条（04 §7「任何档恒不可写」的 bash 腿——与读侧「未携带才补位」
   * 不同：写侧是平台底线不可关，调用方携带值与 enrich 取并集去重）。
   */
  readonly denyWritePaths?: readonly string[];
}

/**
 * 策略实际生效的可写根列表（缺省按档位推导；两个后端与 fs fence 共用同一
 * 来源。read-only 档空根——Seatbelt read-only profile 本就全拒写（不吃根列
 * 表）、Bwrap 空根即无 rw bind）。
 */
export function resolvePolicyRoots(policy: SandboxPolicy): readonly string[] {
  return policy.writableRoots ?? deriveWritableRoots(policy.workspaceRoot, policy.mode);
}

/** 后端强制完整性（04 §8：如实上报，上层裁决——runner 在场且策略全装 = full；缺席/部分装 = partial 回声拒绝） */
export type SandboxEnforcement = 'full' | 'partial';

/** runner 自身失败分类规则：fatalSignatures 命中 = runner 没跑起来（区别于策略拒绝生效） */
export interface RunnerFailureRule {
  readonly fatalSignatures: readonly string[];
}

/** confine 产物：受限 argv + 后端差异元数据（消费方 spawn 后据此分类 stderr） */
export interface ConfinedArgv {
  /** 包装后的 argv（含 runner 前缀；消费方直接 spawn） */
  readonly argv: string[];
  /** 所用后端的强制完整性 */
  readonly enforcement: SandboxEnforcement;
  /** 本后端「策略拒绝了」的 stderr 识别特征（大小写不敏感子串） */
  readonly denialSignatures: readonly string[];
  /** runner 自身失败的分类规则 */
  readonly runnerFailureRules: readonly RunnerFailureRule[];
}

/* ------------------------------------------------------------------ */
/* 三级解析的 fold 半边（04 §8 策略三级解析条）。                          */
/* 实况注记（2026-09-17 会话档位切换面批 F2 销账改写）：词先锚定的读位     */
/* 半边已接线——sandbox/mode 落账词在册（05 §1.1），本函数 = fold 读点     */
/* （conversation foldSessionSandboxMode 预过滤后委托本函数；守门行/      */
/* fs fence/bash currentMode 三面单源闭包 + 披露段第六件四消费位经        */
/* ToolContext.sessionId 穿线 per-session 解档）；append 写点 =           */
/* conversation 件档位切换面 setSessionMode（TUI /permissions 弹层选定回调 */
/* ——/sandbox 为其隐藏别名；进 danger 先经 R03 确认闸——单写者律，        */
/* 插件零写入位）。                                                      */
/* ------------------------------------------------------------------ */

/** 三档词汇表单源（2026-09-17 会话档位切换面批 F2——picker 行集序同此；contracts SandboxMode 的运行期词法面） */
export const SANDBOX_MODES: readonly SandboxMode[] = ['read-only', 'workspace-write', 'danger'];

/** 三档词汇守卫（fold 与配置解析共用；拼错档位必须响亮失败）——词表单源派生 */
export function isSandboxMode(value: string): value is SandboxMode {
  return (SANDBOX_MODES as readonly string[]).includes(value);
}

/**
 * 折叠会话 sandbox/mode 事件序列 → 生效档（最后一条胜出）。缺省档 =
 * workspace-write（04 §8「个人开发机形态的实用缺省」——与 berry 的
 * read-only 兜底分叉）。载荷不在三档词汇内直接抛 SANDBOX_MODE_INVALID——
 * 静默跳过坏事件会沿用旧档，是 fail-open。
 */
export function resolveEffectiveMode(
  events: readonly { readonly mode: string }[],
  fallback: SandboxMode = 'workspace-write',
): SandboxMode {
  let mode = fallback;
  for (const event of events) {
    if (!isSandboxMode(event.mode)) {
      throw new BaseError(
        'SANDBOX_MODE_INVALID',
        `sandbox/mode 事件模式非法：${JSON.stringify(event.mode)}（三种取值：read-only / workspace-write / danger）`,
      );
    }
    mode = event.mode;
  }
  return mode;
}

/* ------------------------------------------------------------------ */
/* 沙箱服务（confine fail-closed；后端链可替换）                        */
/* ------------------------------------------------------------------ */

/** 沙箱服务面（消费方：bash 工具件 / host 装配） */
export interface SandboxService {
  /** 纯包装：三档一律（04 §8 定形②）把消费方 argv 变为受限 argv（消费方自行 spawn） */
  confine(argv: readonly string[], policy: SandboxPolicy): ConfinedArgv;
  /** 注册沙箱后端（后端可替换面；返回注销器，幂等） */
  registerBackend(backend: SandboxBackend): () => void;
  /** 当前后端链快照（诊断/审计输出用） */
  listBackends(): readonly SandboxBackend[];
}

/** 沙箱服务选项 */
export interface SandboxServiceOptions {
  /** 初始后端链（缺省 createDefaultBackends() 平台链；传 [] 显式空链 = 测试用） */
  readonly backends?: readonly SandboxBackend[];
  /**
   * 数据目录（敏感件读集派生源——04 §7 读侧 carve-out）。缺省 null = 无敏
   * 感集（诊断形 :memory:：confine 零读 deny 行）。与 gate.dataDir 同注入
   * 律（safety 不 import persist——DAG 边表，装配层必填真 dataDir）。
   */
  readonly dataDir?: string | null;
}

/**
 * 组装沙箱服务。选后端规则（单候选链不预探测）：
 * - 空链 → confine 抛 SANDBOX_UNAVAILABLE（fail-closed）；
 * - 单候选 → 直接使用不预探测（探测有 spawn 开销，且坏了 spawn 会响亮
 *   失败，runnerFailureRules 负责分类）；
 * - 多候选 → 按注册序找首个 probe 通过者（无 probe 视为可用）——探测结果
 *   按后端缓存一次，探测失败的候选不重试。
 */
export function createSandboxService(opts: SandboxServiceOptions = {}): SandboxService {
  /** 后端链（注册序即优先序） */
  const chain: SandboxBackend[] = [...(opts.backends ?? createDefaultBackends())];
  /** probe 结果缓存（backend.id → 布尔；注销即清除） */
  const probeCache = new Map<string, boolean>();

  /**
   * 策略 enrich：读 deny 单源补位 + 数据目录写 deny 恒并入。
   * - 读侧（04 §7）：未显式携带 denyReadFiles 且装配持有 dataDir 时，以敏
   *   感件集单源补位。显式携带（含空数组）恒胜出——测试/宿主覆盖位不与
   *   单源打架。
   * - 写侧（04 §7/§14「模型不可自授」的 bash 腿）：dataDir 在场即无条件
   *   并入 denyWritePaths——danger 档 allow-default 下 `> ~/.berry-agent/
   *   tool-policy.json`〔原 allowlist.json——更名批同笔〕自授面此前敞门，本条封死；恒 = 平台底线不交装配
   *   裁量，调用方携带值与 enrich 取并集去重。
   */
  const enrichPolicy = (policy: SandboxPolicy): SandboxPolicy => {
    let enriched = policy;
    if (enriched.denyReadFiles === undefined && opts.dataDir != null) {
      enriched = { ...enriched, denyReadFiles: sensitiveReadFiles(opts.dataDir) };
    }
    if (opts.dataDir != null) {
      const dataDirCanonical = canonicalPath(opts.dataDir);
      const existing = enriched.denyWritePaths ?? [];
      if (!existing.includes(dataDirCanonical)) {
        enriched = { ...enriched, denyWritePaths: [...existing, dataDirCanonical] };
      }
    }
    return enriched;
  };

  /** 单个后端的可用性判定（无 probe = 视为可用；结果缓存一次） */
  const isAvailable = (backend: SandboxBackend): boolean => {
    if (!backend.probe) return true;
    if (!probeCache.has(backend.id)) {
      // 功能性探测：真跑一次 read-only 包装（后端实现负责），status 0 才证明内核确实执行
      probeCache.set(backend.id, backend.probe(PROBE_TIMEOUT_MS));
    }
    return probeCache.get(backend.id)!;
  };

  const service: SandboxService = {
    confine(argv, policy) {
      if (chain.length === 0) {
        // fail-closed：没有后端就拒绝执行，绝不静默裸跑（04 §8——任何档一律，
        // danger 不豁免：换档不是绕后端的路）
        throw new BaseError(
          'SANDBOX_UNAVAILABLE',
          `无可用沙箱后端，拒绝裸跑（后端链为空；${policy.mode} 模式一律经沙箱——可安装沙箱后端）`,
        );
      }
      // 单候选直接用；多候选按 probe 仲裁
      const backend = chain.length === 1 ? chain[0]! : (chain.find((b) => isAvailable(b)) ?? undefined);
      if (!backend) {
        throw new BaseError(
          'SANDBOX_UNAVAILABLE',
          `后端链全部探测失败（${chain.map((b) => b.id).join(' → ')}），拒绝以 ${policy.mode} 模式直跑`,
        );
      }
      return {
        argv: backend.wrap(argv, enrichPolicy(policy)),
        enforcement: backend.enforcement,
        denialSignatures: backend.denialSignatures,
        runnerFailureRules: backend.runnerFailureRules,
      };
    },

    registerBackend(backend) {
      chain.push(backend);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        // 同位注销护栏：仅当链尾仍是本后端时弹出（防误撤他者注册的同 id 后端）
        if (chain[chain.length - 1] === backend) {
          chain.pop();
          probeCache.delete(backend.id);
        }
      };
    },

    listBackends() {
      return [...chain];
    },
  };
  return service;
}

/** 功能性探测超时（毫秒）：真跑一次包装不该超过这个时长，超过视为不可用 */
const PROBE_TIMEOUT_MS = 5_000;

/** 平台默认后端链（04 §8：macOS Seatbelt / Linux bwrap；其余平台无后端——confine fail-closed，如实空链不假装覆盖） */
export function createDefaultBackends(): SandboxBackend[] {
  if (process.platform === 'darwin') return [createSeatbeltBackend()];
  if (process.platform === 'linux') return [createBwrapBackend()];
  return [];
}

/* ------------------------------------------------------------------ */
/* 升权词汇（04 §8 严格变宽升权条；bash 与 fs 共享同一 home）            */
/* ------------------------------------------------------------------ */

/** 严格变宽阶梯：只许变宽不许变窄绕行（read-only→两档 / workspace-write→danger / danger 无更宽） */
export const WIDER_MODES: Readonly<Record<SandboxMode, readonly SandboxMode[]>> = {
  'read-only': ['workspace-write', 'danger'],
  'workspace-write': ['danger'],
  danger: [],
};

/** 可请求的升权目标档（= 比受限两档更宽的「两档受限/全放」词汇中更宽者） */
export const ESCALATION_TARGETS: readonly SandboxMode[] = ['workspace-write', 'danger'];

/** 升权请求参数（模型经工具参数携带；current 由运行时注入防伪造） */
export interface EscalationArgs {
  /** 当前生效档（运行时注入——不是模型自报的「我现在什么档」） */
  readonly current: SandboxMode;
  /** 工具参数 sandbox_permissions（目标档；模型填写） */
  readonly sandboxPermissions: string | undefined;
  /** 工具参数 justification（升权理由；模型填写） */
  readonly justification: string | undefined;
}

/** 校验通过的升权请求 */
export interface ValidEscalation {
  readonly target: SandboxMode;
  readonly justification: string;
}

/** 升权参数校验结论（非抛出形——守门评估序「升权单问律」(a) 位与工具腿同源消费） */
export type EscalationCheck =
  { readonly ok: true; readonly value: ValidEscalation } | { readonly ok: false; readonly message: string };

/**
 * 升权参数校验（非抛出形——2026-12-05 YOLO 线 Stage 2b-① 升权单问律：守门行 (a) 静态校验
 * 位与工具腿前置校验同一纯函数，判据与报文单源）：sandbox_permissions 与 justification
 * 强制成对非空（空句同非法）；目标必须是合法升权档；必须严格变宽（非变宽请求不弹窗
 * 直接拒，防窄绕行与同档重试噪音）。抛出形见 validateEscalationArgs（同源——报文逐字同）。
 */
export function checkEscalationArgs(args: EscalationArgs): EscalationCheck {
  const perm = args.sandboxPermissions?.trim();
  const just = args.justification?.trim();
  // 成对非空：一边有一边无 = 参数残缺，不给问询机会（04 §8「拒在 schema 段」）
  if (!perm && !just) {
    return {
      ok: false,
      message: '升权请求缺 sandbox_permissions 与 justification（两者必须成对提供）',
    };
  }
  if (!perm || !just) {
    return {
      ok: false,
      message: `升权参数不成对：sandbox_permissions=${JSON.stringify(perm ?? '')} justification=${JSON.stringify(just ?? '')}（两者必须成对非空）`,
    };
  }
  if (!isSandboxMode(perm) || !ESCALATION_TARGETS.includes(perm)) {
    return {
      ok: false,
      message: `升权目标模式非法：${perm}（合法目标：${ESCALATION_TARGETS.join(' / ')}）`,
    };
  }
  if (!WIDER_MODES[args.current].includes(perm)) {
    // 非严格变宽（变窄或同档）：不问询直接拒——变窄绕行与无意义重试都不进审批。
    // 无沙箱档报文（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 主控补充注末「残句随
    // Stage 2 顺手修」）：已是最高模式不再拼「只可升至 （已是最高模式）」双括号残句
    const wider = WIDER_MODES[args.current];
    return {
      ok: false,
      message: `升权请求非严格变宽：${args.current} → ${perm}（${
        wider.length > 0 ? `当前模式只可升至 ${wider.join(' / ')}` : '当前模式已是最高模式'
      }）`,
    };
  }
  return { ok: true, value: { target: perm, justification: just } };
}

/**
 * 升权参数校验（抛出形——04 §8 严格变宽条：工具腿前置校验的既有消费位；判据与报文
 * 经 checkEscalationArgs 单源，本函数只把不过结论折为 SANDBOX_ESCALATION_INVALID）。
 */
export function validateEscalationArgs(args: EscalationArgs): ValidEscalation {
  const check = checkEscalationArgs(args);
  if (!check.ok) {
    throw new BaseError('SANDBOX_ESCALATION_INVALID', check.message);
  }
  return check.value;
}

/* ------------------------------------------------------------------ */
/* 围禁面名册（04 §9 ④ 评估序定形块 R190 对端注 + 追注「免问射界口径」）    */
/* ------------------------------------------------------------------ */

/**
 * 围禁面名册——on-request「沙箱内免问」位的受托范围单源（04 §9 ④ 评估序定形
 * 块 L350 追注：免问只辖围禁面，围禁面 = fs 写族 ∪ 沙箱 exec 腿）。两面：
 * - `fsFamily`：fs 写族（fence 在进程内围禁的写工具——write／edit）。**引用
 *   即策略引擎的 FS_WRITE_TOOLS 同一对象**（fs 写族定义唯一处——守门行
 *   `isFsFamily` 判定、策略表三族分派与本名册同集，三处不双写）；
 * - `execLegs`：沙箱 exec 腿（经 confine 围禁的执行工具——现仅 `bash`）。
 *
 * 不在名册内的 write／exec 档工具（宿主侧——插件安装／装载／卸除／开关／
 * 更新、技能管理、会话控制、浏览器、记忆、工作树等，不在围禁模型内）在
 * `on-request` 档下照入 (6) ask、与 `ask` 档同形；要免问走策略表 allow 条目
 * （评估序 (4)）。**新增沙箱腿先入册再享免问，缺省不在围禁面**（加法方向：
 * 入册 = 显式把该腿的执行托付给沙箱围禁）。OS 沙箱在座与否不改名册语义
 * （后端缺席时 confine 抛 SANDBOX_UNAVAILABLE——免问但工具腿拒执行，同
 * danger 档律）。read 档工具不经免问位（评估序 (3) 在前放行），名册只收
 * write／exec 档的围禁工具。
 */
export const SANDBOX_CONFINED_SURFACE: {
  readonly fsFamily: ReadonlySet<string>;
  readonly execLegs: ReadonlySet<string>;
} = {
  fsFamily: FS_WRITE_TOOLS,
  execLegs: new Set(['bash']),
};

/** 围禁面成员判定（名级——on-request 免问位的「本调用落在围禁面」判据） */
export function isSandboxConfinedTool(toolName: string): boolean {
  return SANDBOX_CONFINED_SURFACE.fsFamily.has(toolName) || SANDBOX_CONFINED_SURFACE.execLegs.has(toolName);
}

/** 沙箱 exec 腿判定（守门行命令原文取参与 /approval explain bash 族分派共用——`bash` 名唯一处） */
export function isSandboxExecLeg(toolName: string): boolean {
  return SANDBOX_CONFINED_SURFACE.execLegs.has(toolName);
}

/**
 * 升权申请携带判定（2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190——守门
 * 评估序「沙箱内免问」位的豁免判据）：工具实参携 `sandbox_permissions` 或
 * `justification` 任一键即视为升权申请（与 plugins/exec/bash.ts 升权触发条件
 * 同判——成对残缺形亦算「携申请」：参数校验与拒绝归 validateEscalationArgs 与
 * bash 工具自身，本判定只答「是否意图升权」）。工具名不限定：升权参数面现仅
 * bash 声明，判定按参数键通配——他日另有工具接入升权面时守门行免问位自动不
 * 失守；误判方向 = 多问（fail-closed 方向无害）。`on-request` 档下携升权申请
 * 的调用**不入免问位**、照走 (6) ask 审批对——升权请求恒触发审批（04 §9
 * 审批档位值集条 R190 注；免问的受托方是沙箱围禁，意图离开沙箱的调用不在
 * 受托范围内）。实参缺席（无会话语境的管道调用）= 无申请。
 */
export function carriesEscalationRequest(args: Record<string, unknown> | undefined): boolean {
  if (args === undefined) return false;
  return args.sandbox_permissions !== undefined || args.justification !== undefined;
}

/** 统一拒绝标记：被策略拒绝时回给模型的固定句式（工具结果与守门 block 共用） */
export function sandboxDenialMarker(mode: SandboxMode): string {
  return `[sandbox: file access denied under ${mode}]`;
}

/** `auto-approve` 档升权拒回执前缀（守门升权单问位与 bash 腿升权审批拒回执共用——码前缀形、与 (3′) 同律不叠沙箱拒绝标记） */
export const AUTO_APPROVE_ESCALATION_DENIED_PREFIX = '[sandbox: escalation denied]';

/**
 * `auto-approve` 档不发起升权原因句（单源——回执 (ii) `autoApproveEscalationDenial` 与 bash 腿
 * 真沙箱拒绝尾注同引；04 §9 L350 2026-12-07 主控收尾注〔S-B3〕：`auto-approve` × 沙箱在座下
 * 受真沙箱拒绝不拼 `escalationHintMarker()`，改拼本句，防模型循提示申请必拒升权白走一轮）。
 */
export const AUTO_APPROVE_ESCALATION_DENIED_REASON = '审批策略 auto-approve 不发起询问，也不授予沙箱外权限';

/**
 * `auto-approve` 档「围禁面之外的动作被拒」回执（`mode` = 当前沙箱档——拒收前缀沿既有
 * `sandboxDenialMarker(mode)` 形；04 §9 L350 主控收尾注 ①(i) 定句逐字
 * ——2026-12-07 全自动审批策略值批；07 §4.4 律二三段式：未执行 / 原因 / 出路；出路句
 * 兼写 `/permissions` 与 settings.json 两路、不分入口形——「改 on-request」是恢复询问
 * 不是放行，分两半如实）。**单源**：守门 (6) 恒拒位按本函数拼句；与拒收前缀同件。
 */
export function autoApproveOutsideDenial(mode: SandboxMode, summary: string): string {
  return (
    `${sandboxDenialMarker(mode)} 未执行：${summary}。审批策略 auto-approve 不发起询问；沙箱在座时沙箱之外的动作不放行。` +
    '要放行：切换到无沙箱模式（/permissions danger，或把 settings.json 的 sandboxMode 改为 danger）；' +
    '要改为询问：/permissions --approval-policy=on-request，或把 settings.json 的 approvalPolicy 改为 on-request。'
  );
}

/**
 * `auto-approve` 档「携升权申请的围禁面调用被拒」回执（04 §9 L350 主控收尾注 ①(ii)
 * 定句逐字——只在沙箱档 ≠ danger 时出；danger 下沿升权单问律同形处置、不出本句）。
 * 升权拒回执不拼接「发起升权」提示（防模型循环升权——既有「拒绝是最终的」律同向）。
 */
export function autoApproveEscalationDenial(): string {
  return (
    `${AUTO_APPROVE_ESCALATION_DENIED_PREFIX} 未执行：沙箱升权申请。${AUTO_APPROVE_ESCALATION_DENIED_REASON}；` +
    '要放行：切换到无沙箱模式（/permissions danger，或把 settings.json 的 sandboxMode 改为 danger）。'
  );
}

/**
 * `auto-approve` 启动提示（04 §9 L350 主控收尾注 ②——boot 解析值 = auto-approve 且沙箱档 ≠ danger
 * 时出一行；按沙箱档两形定句逐字；文案单源——TUI 走既有启动诊断行、无人值守入口写 stderr
 * 一行同引）。返回 undefined = 不出形（沙箱档 = danger：全自动已成立）。
 */
export function autoApproveStartupNotice(sandboxMode: SandboxMode): string | undefined {
  switch (sandboxMode) {
    case 'workspace-write':
      return '审批策略 auto-approve：沙箱在座（工作区写）——沙箱内动作免问直跑，沙箱之外的动作直接拒绝；要完全允许请切换到无沙箱模式。';
    case 'read-only':
      return '审批策略 auto-approve：沙箱在座（只读）——写入、执行与沙箱之外的动作一律直接拒绝；要完全允许请切换到无沙箱模式。';
    default:
      return undefined; // danger：全自动已成立——不出
  }
}

/** 启动提示判据（锁 (k)：boot 策略 = auto-approve ∧ 沙箱档 ≠ danger——两入口同判同文案） */
export function autoApproveStartupNoticeFor(policy: ApprovalPolicyMode, sandboxMode: SandboxMode): string | undefined {
  return policy === 'auto-approve' ? autoApproveStartupNotice(sandboxMode) : undefined;
}

/** 升权提示标记：拒绝后引导模型基于真实 denial 走正道（明确不许投机） */
export function escalationHintMarker(): string {
  return '[sandbox hint: 若确需本次访问，在同一工具调用中同时提供 sandbox_permissions（workspace-write 或 danger）与 justification 发起升权；拒绝是最终的——不许绕路、不许无真实拒绝依据的投机升权]';
}

/** 升权审批请求输入（ask 载荷组装源；allowed-once 只授予当次调用） */
export interface EscalationApprovalInput extends ValidEscalation {
  /** 升权起点档（审批 reason 注明） */
  readonly current: SandboxMode;
  /** 发起升权的工具名/调用 id（有则随审批记录） */
  readonly toolName?: string;
  readonly toolCallId?: string;
  /**
   * 推荐规则候选（04 §9 粘性段定形③）：bash 升权的「始终允许」草案（命令
   * 词干），仅 workspace-write 目标携带——danger 是 safety 高位，恒不带
   * 草案（「始终允许」选项不呈现）。
   */
  readonly suggestedEntry?: ToolPolicyDraft;
  /** 发起 run 的取消信号（调用方语境字段——answerer 桥接消费，机制不按它分支） */
  readonly signal?: AbortSignal;
  /**
   * tool 级裁决请求（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 本日批注 ③ 配套：升权
   * ask 载荷自此携 toolCall〔消毒后形——与守门 (6) 同一 scrub seam、经 exec 件依赖注入
   * 取得〕；escalation 族面板增命令块——单问必须让用户同时看见命令与理由；headless
   * stderr 审批行取命令文本）。缺席 = 无工具级明细的调用形（旧调用方——面板不显命令块）。
   */
  readonly toolCall?: {
    readonly callId: string;
    readonly toolName: string;
    readonly arguments: Record<string, unknown>;
  };
}

/** 升权审批结论：outcome + 拒绝来源（bash 腿按来源拼回执——policy-auto-approve / policy-never 策略拒与人拒可辨） */
export interface EscalationDecision {
  readonly outcome: ApprovalOutcome;
  readonly source?: DecisionSource;
}

/**
 * 走审批的升权序列：校验产物 → approval.ask（reason 注明目标档与理由）→
 * 原样返回结果元数据（含 source——04 §9 L350 主控补充注〔承乙路 S11〕⑤：工具腿升权
 * 审批的返回值须携拒绝来源，bash 腿按来源拼回执）。allowed-once 的「只授予当次
 * 调用」由调用方保证（把返回的 target 仅用于本次 spawn，不写回会话 override）。
 */
export function requestEscalation(
  approval: { ask(req: ApprovalRequest): Promise<{ outcome: ApprovalOutcome; source?: DecisionSource }> },
  input: EscalationApprovalInput,
): Promise<EscalationDecision> {
  return approval.ask({
    summary: `沙箱升权 ${input.current} → ${input.target}`,
    reason: `目标模式 ${input.target}；理由：${input.justification}`,
    toolName: input.toolName,
    toolCallId: input.toolCallId,
    // run 取消信号随 ask 载荷透传（undefined 不携带）
    ...(input.signal !== undefined ? { signal: input.signal } : {}),
    ...(input.suggestedEntry !== undefined ? { suggestedEntry: input.suggestedEntry } : {}),
    // tool 级裁决请求（消毒后形——undefined 不携带）
    ...(input.toolCall !== undefined ? { toolCall: input.toolCall } : {}),
  });
}
