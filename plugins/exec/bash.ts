/**
 * bash 工具件（04 §8 全规格：发现序/超时帽/后台化截获/沙箱消费/失败二分）。
 *
 * 参数面恰 {command, timeoutMs?, cwd?, sandbox_permissions?, justification?}——
 * 无 stdin、无 env 注入、无后台化。升权闭包（会话内审批缓存/粘性）归驱动层，
 * 本件纯逻辑腿只做 allowed-once 语义：审批产物 target 只用于本次 spawn，不写
 * 回会话档（04 §8「只授予当次调用」）。
 *
 * 失败二分的工具面分报：spawn 阶段失败（EXEC_SPAWN_FAILED——bash 不在场/
 * runner 没跑起来）与执行阶段失败（exitCode ≠ 0 → isError）走两条腿；沙箱
 * 策略拒绝（denialSignatures 命中）单独成第三腿——拒绝标记 + 升权提示引导
 * 模型走正道，拒绝是最终的不许投机。
 */
import { accessSync, constants as fsConstants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { BaseError, type AgentToolResult, type ToolDefinition } from '../../src/contracts/index.js';
import { Type } from 'typebox';
import {
  adjudicateToolLegDenial,
  AUTO_APPROVE_ESCALATION_DENIED_REASON,
  autoApproveEscalationDenial,
  canonicalPath,
  deriveWritableRoots,
  escalationHintMarker,
  requestEscalation,
  sandboxDenialMarker,
  validateEscalationArgs,
} from '../../src/safety/index.js';
import type {
  ApprovalOutcome,
  ApprovalPolicyMode,
  ApprovalRequest,
  ConfinedArgv,
  SandboxMode,
  SandboxPolicy,
  SandboxService,
} from '../../src/safety/index.js';
import { BASH_TIMEOUT_DEFAULT_MS, BASH_TIMEOUT_MAX_MS } from './types.js';
import type { ExecResult, SpawnPipeline } from './types.js';
import { createStreamPreview } from './preview.js';
import type { StreamPreviewOptions } from './preview.js';
import { isGitMetadataExempt, worktreeGitDir } from './git-guard.js';

/**
 * bash 发现序（04 §8）：BERRY_AGENT_BASH_PATH > 系统 PATH 逐目录 X_OK 扫描。
 * 候选命中 WSL launcher（win32 的 bash.exe 系 WSL 代跳板——非真 bash）视为
 * 缺席继续扫；全链缺席 fail-loud 抛 EXEC_SPAWN_FAILED（不降级 cmd——降级会
 * 制造半兼容 shell 的静默行为分叉）。
 * @param env 环境源（BERRY_AGENT_BASH_PATH 与 PATH 的读面；缺省 process.env）
 */
export function discoverBash(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.BERRY_AGENT_BASH_PATH;
  if (override !== undefined && override !== '') {
    // 显式指名不可用 = 配置错：fail-loud 带修复提示（不静默回落 PATH——回落
    // 会掩盖配置失效，用户以为在用指定 bash 实则不是）
    assertExecutable(override);
    return override;
  }
  const pathValue = env.PATH ?? '';
  const launcherNames = new Set(['bash.exe', 'wsl.exe', 'wsl']);
  for (const dir of pathValue.split(delimiter)) {
    if (dir === '') continue;
    const candidate = join(dir, 'bash');
    if (!assertExecutable(candidate, true)) continue;
    // WSL launcher 防线：win32 下名为 bash 的实为 WSL 代跳板（basename 族）
    const base = candidate.split(/[\\/]/).pop() ?? '';
    if (process.platform === 'win32' && launcherNames.has(`${base}.exe`)) continue;
    return candidate;
  }
  throw new BaseError(
    'EXEC_SPAWN_FAILED',
    'bash 不存在（PATH 全链无 X_OK 命中；不降级 cmd）——可经 BERRY_AGENT_BASH_PATH 显式指名',
  );
}

/** X_OK 可执行判定（soft 形返回 false；hard 形抛 EXEC_SPAWN_FAILED 带路径提示） */
function assertExecutable(path: string, soft = false): boolean {
  try {
    accessSync(path, fsConstants.X_OK);
    return true;
  } catch (error) {
    if (soft) return false;
    throw new BaseError(
      'EXEC_SPAWN_FAILED',
      `BERRY_AGENT_BASH_PATH 指名的 bash 不可执行：${path}（${error instanceof Error ? error.message : String(error)}）`,
      { cause: error },
    );
  }
}

/**
 * 后台化截获（04 §8「无后台化」：模型不能脱管留后台进程；04 §8 2026-09-14
 * 第四役定形注——拦截面不止尾部单 & 与首 token nohup/disown）：
 *
 *   1. 尾部单 &（不含 && 逻辑与——两字符形是串行算子）；
 *   2. 中位「空格 & 空格」分隔形（`sleep 99999 & echo ok`——中位 & 同为
 *      shell 后台化算子；重定向 devnull 组合形后台子进程不持 stdout 管道、
 *      close 不推迟，完全逃逸管道治理）；
 *   3. 子 shell 后台形（`(长任务 &)`——& 藏在括号内，整串判定够不着）；
 *   4. 命令位 nohup/disown（首 token）：挂断免疫/脱管语义同为后台化面。
 *
 * 判定在结构骨架上做（引号内容/转义序列折叠为空格、行尾注释截断）——只看
 * 结构性 token 不看引号内数据，`echo "a & b"` / `echo a&b`（参数形）/ 注释
 * 里的 & 皆不误伤。
 */
export function assertNoBackgroundCommand(command: string): void {
  const skeleton = structuralSkeleton(command);
  if (rejectBackgroundOperators(skeleton) || rejectInsideParens(skeleton)) {
    throw new BaseError(
      'EXEC_BACKGROUND_REJECTED',
      '后台化命令被拒（尾部/中位单 &、子 shell 后台形或 nohup/disown 脱管）——' +
        '模型不能脱管留后台进程；长任务用 timeoutMs 显式控预算',
    );
  }
}

/**
 * 结构骨架提取（守卫判定专用词法）：单/双引号内容折叠为空格（保留 token 边
 * 界——`'a'&'b'` 折叠后成 ` & ` 仍可判）、反斜杠转义序列折叠为空格（`\&` 字
 * 面形不进判定）、行首或空白后的 `#` 起注释截断。不追求完整 bash 词法——
 * 只消解「& 藏在数据里」的误伤面。
 */
function structuralSkeleton(command: string): string {
  const out: string[] = [];
  const n = command.length;
  let i = 0;
  while (i < n) {
    const ch = command[i]!;
    if (ch === "'") {
      // 单引号全字面：整体折叠为一个空格（未闭合则吞到行尾）
      const close = command.indexOf("'", i + 1);
      out.push(' ');
      i = close === -1 ? n : close + 1;
    } else if (ch === '"') {
      // 双引号：内容折叠（含 \" 一类转义消费）、整体一个空格
      out.push(' ');
      i += 1;
      while (i < n && command[i] !== '"') {
        i += command[i] === '\\' && i + 1 < n ? 2 : 1;
      }
      i += 1; // 越过闭引号（未闭合则吞到行尾）
    } else if (ch === '\\') {
      // 转义序列：两字符折叠为空格（\& 字面 & 不进判定）
      out.push(' ');
      i += 2;
    } else if (ch === '#' && (i === 0 || /\s/.test(command[i - 1]!))) {
      // 注释起点（bash 词法：行首或空白后的 #）——其后全部截断
      break;
    } else {
      out.push(ch);
      i += 1;
    }
  }
  return out.join('');
}

/** 骨架上判后台化算子三形（尾部单 & / 中位空白定界 & / 首 token 脱管词） */
function rejectBackgroundOperators(skeleton: string): boolean {
  const trimmed = skeleton.trim();
  // 尾部单 &（不含 && 逻辑与——两字符形是串行算子）
  if (trimmed.endsWith('&') && !trimmed.endsWith('&&')) return true;
  // 中位「空格 & 空格」分隔形：` && ` 两形皆非空白定界单 &（第一个 & 后是 &、
  // 第二个 & 前是 &），正则天然无交集——`sleep 9 & echo ok` / `... 2>&1 & e` 命中
  if (/\s&\s/.test(skeleton)) return true;
  // 命令位 nohup/disown（首 token）
  const firstToken = trimmed.split(/\s+/)[0] ?? '';
  return firstToken === 'nohup' || firstToken === 'disown';
}

/** 括号组内递归判定——子 shell 后台形 `(cmd &)` 的 & 不在整串判定面 */
function rejectInsideParens(skeleton: string): boolean {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < skeleton.length; i++) {
    const ch = skeleton[i]!;
    if (ch === '(') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false; // 不平衡（bash 语法错形）——组判定放弃，整串判定已做
      if (depth === 0 && start >= 0) {
        // 顶层平衡组：组内容整判 + 嵌套组递归
        const inner = skeleton.slice(start + 1, i);
        if (rejectBackgroundOperators(inner) || rejectInsideParens(inner)) return true;
      }
    }
  }
  return false;
}

/** bash 工具工厂依赖（装配根注入；全可测） */
export interface BashToolDeps {
  /** spawn 管道（执行真身） */
  readonly pipeline: SpawnPipeline;
  /** 工作区根（cwd 缺省腿 + 沙箱策略锚——运行时取值面） */
  readonly workspaceRoot: () => string;
  /**
   * 当前生效沙箱档（三级解析的会话档位腿——运行时取值面；可选 sessionId
   * 形参 = per-session 解档〔2026-09-17 会话档位切换面批 F2 M1 穿线——
   * 闭包侧 fold(toolCtx.sessionId) 现值〕；缺席 = boot 解析值 fallback〔M2〕。
   * 既有零参闭包经签名可选参继续可赋值——向后兼容）。
   */
  readonly currentMode: (sessionId?: string) => SandboxMode;
  /** 沙箱服务（三档一律包装——04 §8 定形②；缺席恒 fail-closed 拒裸跑） */
  readonly sandboxService?: SandboxService;
  /** 升权审批面（缺席则升权请求 fail-closed 拒——不给「无审批静默放行」；policyMode 读面供真沙箱拒绝尾注〔S-B3〕消费） */
  readonly approval?: {
    ask(req: ApprovalRequest): Promise<{ outcome: ApprovalOutcome }>;
    readonly policyMode?: ApprovalPolicyMode;
  };
  /**
   * 会话授予根 live 取值器（六役 A1 复核定形——两道防线同根集，04 §7 补钉①
   * 六役定形注）：在场时 workspace-write 档沙箱可写根并入授予根——与 fs fence
   * 同 live 源（worktree 工具面「后续 fs 写/bash 以该 worktree 为锚」承诺的
   * bash 半句兑现）；缺省无授予面，策略形零变形。
   */
  readonly grantedRoots?: () => string[];
  /** 环境源（发现序读面；测试注入） */
  readonly env?: NodeJS.ProcessEnv;
  /**
   * 活预览参数（04 §8 流式活预览批②——测试注入口：缺省常量形；生产装配
   * 〔open-tools→ExecSessionDeps〕不传）。
   */
  readonly preview?: StreamPreviewOptions;
  /**
   * B1 呈现消毒器（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 本日批注 ③ 配套：升权
   * ask 载荷携 toolCall〔消毒后形〕——与守门 (6) 同一 scrub seam，经本件依赖注入取得：
   * open-tools 装配位把给守门行的同一闭包同时注入本件）。缺席 = 原值透传（消毒降级
   * ——单会话测试形；装配位应注入与管道 update 出口同源的值基腿）。
   */
  readonly scrubForPresentation?: (args: Record<string, unknown>) => Record<string, unknown>;
}

/**
 * bash 工具定义工厂（conversation ExecToolService.bashTool 的直供体——装载
 * 态 scope.provide('exec') 归批 12 装配面后装配批）。
 */
export function createBashTool(deps: BashToolDeps): ToolDefinition {
  // 发现一次即缓存（PATH 扫描有成本；会话期 bash 在场性不变）
  let bashPath: string | undefined;
  const resolveBash = (): string => {
    if (bashPath === undefined) bashPath = discoverBash(deps.env);
    return bashPath;
  };
  // B1 呈现消毒器（seam 缺席 = 原值透传——消毒降级档，见 BashToolDeps 注）
  const scrubForPresentation = deps.scrubForPresentation ?? ((args: Record<string, unknown>) => args);
  return {
    name: 'bash',
    description:
      '在工作区执行 bash 命令（login shell：profile 级工具链可用）。默认 120 秒' +
      '超时（上限 600 秒，到点进程组树杀）；输出保尾 60KiB 合计截断。工作目录' +
      '默认为工作区根。不支持后台化（尾部/中位单 &、子 shell 后台形与 nohup ' +
      '被拒）。受限沙箱模式下写' +
      '工作区外会被拒；确需更高权限时同调用携带 sandbox_permissions（目标模式）与' +
      'justification（理由）发起升权审批。',
    parameters: Type.Object(
      {
        command: Type.String({ description: '要执行的 bash 命令串' }),
        timeoutMs: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: BASH_TIMEOUT_MAX_MS,
            description: `超时预算毫秒（默认 ${BASH_TIMEOUT_DEFAULT_MS}，上限 ${BASH_TIMEOUT_MAX_MS}）`,
          }),
        ),
        cwd: Type.Optional(Type.String({ description: '工作目录（默认工作区根）' })),
        sandbox_permissions: Type.Optional(
          Type.String({ description: '升权目标模式（workspace-write / danger）——须与 justification 成对' }),
        ),
        justification: Type.Optional(Type.String({ description: '升权理由——须与 sandbox_permissions 成对' })),
      },
      { additionalProperties: false },
    ),
    // bash 执行任意 shell 命令 = exec 档（04 §9 定形块①三值扩——v1 升档清单
    // 恰一处即本件：任意进程执行类固有风险位最高，自 write 升 exec 档；批内
    // 调度 write|exec 同串行屏障（03 §2.3 尾注）、审批对照走、write 档免问
    // 授权不覆盖 bash 调用（偏序窄化自限））
    effect: 'exec',
    // 结算帽让位（挖掘 21 轮件5）：显式设 600s 上限，管道缺省 60s 帽让位于
    // bash 自身 120s/600s 结算帽（plugin-tools.ts:298 先例形）——description
    // 承诺「默认 120 秒超时（上限 600 秒）」可达；缺省形下 61-120s 命令会被
    // 管道 60s 先截 TOOL_TIMEOUT，而底层进程带写效应继续跑到自身预算尽、结果
    // 静默弃置（脱管写窗口放大）
    timeoutMs: BASH_TIMEOUT_MAX_MS,
    execute: async (args, toolCtx): Promise<AgentToolResult> => {
      try {
        const command = String(args.command);
        assertNoBackgroundCommand(command);
        const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : BASH_TIMEOUT_DEFAULT_MS;
        const cwd = typeof args.cwd === 'string' ? args.cwd : deps.workspaceRoot();

        // ---- 腿一 / 腿三同源复判（04 §8 腿一〔.git 重定向目标扫描〕与腿三〔git push
        // 外推截获〕——2026-12-05 YOLO 线 Stage 2b-①：判定上提到守门评估序 (3′)
        //「工具腿必拒不问」〔04 §9 L350 本日批注 ④〕，守门位命中即 block 短路、不
        // 产生审批交互；本位保留**同源复判**作纵深——read-only 让棒路不经守门 (3′)
        // 序位，硬拒由本腿兜底）。判定与报文单源 = safety/tool-leg-denial（守门
        // block reason 与本腿抛错 `[码] 报文` 逐字同形）；词法解析锚 = 同一 cwd。
        // 任何档无升权出路（carve-out 路径级直写恒不可写 / git push 恒走危险闸
        // ——发布动作走宿主编排面或人面自跑）；腿三对前缀嵌套超帽形的拒因文案单列
        //（不冒称 git push）。 ----
        const legDenial = adjudicateToolLegDenial(command, cwd);
        if (legDenial !== undefined) {
          throw new BaseError(legDenial.code, legDenial.message);
        }

        const bash = resolveBash();

        // ---- 三级解析本调用腿（04 §8）：工具参数携带升权 → 校验 → 审批 ----
        // per-session 解档（F2 M1）：按本次调用会话锚现取——闭包侧 fold 现值；
        // 缺席 = boot 解析值（M2 fallback 闭包内自处）。坏词 fold 抛经尾
        // catch 编码 isError（SANDBOX_MODE_INVALID 携码拒执行——不裸跑）。
        // 升权单问律（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 本日批注 ③）：守门行
        // 对携升权申请的本腿调用不再产审批对（静态校验不过即 block、过则交棒）——本位
        // 的升权审批是**全链恰一次**问询（修前 workspace-write 档双问）；本位保留同源
        // 静态校验作纵深（read-only 让棒路不经守门升权单问位；校验纯函数同一
        // checkEscalationArgs）。ask 载荷携 toolCall（消毒后形——与守门 (6) 同一 scrub
        // seam）供 escalation 族面板显命令块与 headless 审批行取命令文本。
        let mode = deps.currentMode(toolCtx.sessionId);
        if (args.sandbox_permissions !== undefined || args.justification !== undefined) {
          const valid = validateEscalationArgs({
            current: mode,
            sandboxPermissions: typeof args.sandbox_permissions === 'string' ? args.sandbox_permissions : undefined,
            justification: typeof args.justification === 'string' ? args.justification : undefined,
          });
          if (deps.approval === undefined) {
            return {
              content: [
                {
                  type: 'text',
                  text: `[SANDBOX_UNAVAILABLE] 升权审批不可用——拒绝未经审批的升权执行（${mode} → ${valid.target}）`,
                },
              ],
              isError: true,
            };
          }
          const decision = await requestEscalation(deps.approval, {
            ...valid,
            current: mode,
            toolName: 'bash',
            toolCallId: toolCtx.toolCallId,
            ...(toolCtx.signal !== undefined ? { signal: toolCtx.signal } : {}),
            // tool 级裁决请求（消毒后形——面板命令块 / headless 审批行的命令文本源）
            toolCall: {
              callId: toolCtx.toolCallId,
              toolName: 'bash',
              arguments: scrubForPresentation(args),
            },
          });
          if (decision.outcome !== 'allowed-once') {
            // 用户拒绝/取消/审批面不可用：拒绝是最终的——不带升权提示（不许
            // 投机重试；提示标记只随真实策略拒绝走）；R114 ③ 用户拒绝携结构化
            // 拒绝标记供呈现层落独立简行（仍不铸 durationMs——未起进程诚实缺席）。
            // 策略拒可辨（2026-12-07 全自动审批策略值批——04 §9 L350 主控补充注〔承乙路
            // S11〕⑤）：拒绝来源在场即按来源拼句（policy-auto-approve = 全自动不发起询问、
            // 不授予沙箱外权限——升权拒回执 (ii) 定句，不拼「发起升权」提示；policy-never /
            // policy-auto-approve 策略拒与人拒「结果 rejected」可分辨）；来源缺席 = 既有形
            //（never 形回执不在本批——同病另立题：沿旧「结果 rejected」形不动）
            // 策略拒引 04 §9 L350 收尾注 ①(ii) 定句单源（autoApproveEscalationDenial——与守门升权单问位同件、
            // 逐字；码面冷读甲路 S3：修前为内联第三份文案）；码前缀 [sandbox: escalation denied] 沿守门 block 形
            const text =
              decision.source === 'policy-auto-approve'
                ? autoApproveEscalationDenial()
                : `升权审批未通过（${mode} → ${valid.target}，结果 ${decision.outcome}）——本次调用拒绝执行`;
            return {
              content: [{ type: 'text', text }],
              isError: true,
              ...(decision.outcome === 'rejected' ? { details: { blocked: true, decision: 'reject' } } : {}),
            };
          }
          // allowed-once：目标档只用于本次 spawn，不写回会话档
          mode = valid.target;
        }

        // ---- argv 组装：三档一律 confine（04 §8 定形②「任何档一律」——
        // 2026-09-08 P0①；danger 形 = 最小读 deny profile，后端件分支定形；
        // 沙箱缺席恒 fail-closed 拒裸跑——换档不是绕后端的路） ----
        // -lc login shell：profile 级工具链（nvm 等）在场——承 berry getShellArgs 语义
        const rawArgv = [bash, '-lc', command];
        if (deps.sandboxService === undefined) {
          return {
            content: [
              {
                type: 'text',
                text: `[SANDBOX_UNAVAILABLE] 沙箱服务缺席，拒绝以 ${mode} 模式直跑（不静默无沙箱执行）`,
              },
            ],
            isError: true,
          };
        }
        // ---- 腿二（04 §8 成熟度缺口 #9 落码批）：静态洁净白名单分类 + 策略组装 ----
        // 非豁免形恒携 workspace .git 写 deny（任何档含 danger——底线不交档位；
        // 运行时兜底关 tee/python/sed -i/dd/变量间接等全部非重定向向量；wt 挂账
        // 批：全部授予根的 .git 位同并入——授予扩「批了能成」的域不扩版本史面）；
        // 豁免形不携 deny，且 worktree 锚定时补 backing gitdir 可写根（修
        // worktree 会话 git 命令沙箱断链——backing 在 worktree 根外、缺省
        // 推导不可达；仅 workspace-write 档追加：danger 已全盘、read-only
        // 空根不授予——豁免是 carve-out 面非写权授予）。
        const wsRoot = deps.workspaceRoot();
        const gitExempt = isGitMetadataExempt(command);
        // worktree 授予腿：豁免形 + worktree 锚定 + workspace-write 档 →
        // backing gitdir 入可写根（danger 已全盘不追加、read-only 空根不授予
        // ——豁免是 carve-out 面非写权授予）
        const backing = gitExempt && mode === 'workspace-write' ? worktreeGitDir(wsRoot) : undefined;
        // 授予根并入（六役 A1 复核定形——两道防线同根集，04 §7 补钉① 六役
        // 定形注）：仅 workspace-write 档把授予根 canonical 化去重后并入沙箱
        // 可写根（read-only 空根不授予、danger 已全盘不变形——与 fence
        // createRootsProvider 同「仅 workspace-write」越档无效律）；live 现取
        // （授予起于会话装配后，快照形会漏授予）。非授予语境零变形。
        const grantedWritable =
          mode === 'workspace-write' && deps.grantedRoots !== undefined
            ? [...new Set(deps.grantedRoots().map(canonicalPath))]
            : [];
        // 授予在场时三形统一显式 writableRoots（推导根 + backing + 授予根并集）
        const grantedWritableRoots = () => [
          ...new Set([
            ...deriveWritableRoots(wsRoot, mode),
            ...(backing !== undefined ? [backing] : []),
            ...grantedWritable,
          ]),
        ];
        // 授予根 .git deny 并入（wt 挂账批——授予根 .git 同律遮蔽）：全部授予
        // 根的 `.git` canonical 位与 workspace `.git` 同进 denyWritePaths（Set
        // 去重保序——issue 流授予根 = workspaceRoot 时恒单条不回归）；**不随
        // grantedWritable 的「仅 workspace-write」门**——deny 是 carve-out 面
        // 非写权授予，danger/read-only 非豁免形同携（与 ws .git deny 全档同
        // 律一致）。worktree 形产物根的 `.git` 是 gitdir 指针【文件】，非重定
        // 向向量（tee/sed -i/python/mv 等）可写它 = 重定向该 worktree 全部 git
        // 元数据面（间接改版本史）——重定向向量由腿一词法判拦截，本位补的是
        // 沙箱内非重定向向量。
        const gitDenyPaths = [
          ...new Set([
            canonicalPath(join(wsRoot, '.git')),
            ...(deps.grantedRoots?.() ?? []).map((root) => canonicalPath(join(root, '.git'))),
          ]),
        ];
        const policy: SandboxPolicy = !gitExempt
          ? grantedWritable.length > 0
            ? // 授予在场：显式可写根（授予域可达），.git deny 位照走不因授予豁免
              {
                mode,
                workspaceRoot: wsRoot,
                writableRoots: grantedWritableRoots(),
                denyWritePaths: gitDenyPaths,
              }
            : { mode, workspaceRoot: wsRoot, denyWritePaths: gitDenyPaths }
          : backing !== undefined
            ? { mode, workspaceRoot: wsRoot, writableRoots: grantedWritableRoots() }
            : grantedWritable.length > 0
              ? { mode, workspaceRoot: wsRoot, writableRoots: grantedWritableRoots() }
              : { mode, workspaceRoot: wsRoot };
        const confined: ConfinedArgv = deps.sandboxService.confine(rawArgv, policy);
        // ---- 流式活预览抽头（04 §8 批②）：toolCtx.onUpdate 在场才建（缺席
        // 零行为——抽头不建不炸）；两流增量合并 → 钳尾 2KiB → 节流发
        // AgentToolResult 形（面板零改承接）；终卡/结算路径零改（抽头只读
        // 不进结算）——run() 结算后 finally dispose 清账（已建行冲刷待发窗、
        // 此后零新发射——迟到发射由 loop 侧 accepting 旗兜底丢弃） ----
        const preview =
          toolCtx.onUpdate !== undefined ? createStreamPreview(toolCtx.onUpdate, deps.preview) : undefined;
        let result: ExecResult;
        try {
          result = await deps.pipeline.run({
            argv: confined.argv,
            cwd,
            timeoutMs,
            ...(toolCtx.signal !== undefined ? { signal: toolCtx.signal } : {}),
            owner: toolCtx.toolCallId,
            ...(preview !== undefined ? { onData: preview.onData } : {}),
          });
        } finally {
          preview?.dispose();
        }

        // ---- 结算分类（退出码非工具面异常——数据面分报）----
        // 时长上浮（挖掘 49 轮件 C）：真执行时长 ExecResult.durationMs 经
        // details 铸入（契约既有宽容键位零扩）——transcript 状态行主位消费
        //（07 §4.1 UX 五问题批③ 翻档：主位真值/回退时戳近似双档）
        if (result.outcome === 'timeout') {
          return errorWithTail(
            `[EXEC_TIMEOUT] 命令超时（预算 ${timeoutMs}ms）——已进程组树杀；尾部输出保留下方`,
            result,
            execDurationDetails(result),
          );
        }
        if (result.outcome === 'abort') {
          // R118 ①：协作中止对齐 codex mark_failed——合成 exitCode: 1 + aborted: true
          //（aborted 保留数据位；呈现层消费 exitCode: 1 落 Exited (status 1)）
          return errorWithTail('[EXEC_ABORTED] 命令被打断（协作中止信号）', result, {
            ...execDurationDetails(result),
            exitCode: 1,
            aborted: true,
          });
        }
        // runner 自身失败（runner 没跑起来——区别于策略拒绝生效）：EXEC_SPAWN_FAILED
        // 分类（spawn 阶段失败同族：进程虽 spawn 了但沙箱 runner 未成活）
        if (result.exitCode !== 0) {
          const lower = result.stderr.toLowerCase();
          const fatal = confined.runnerFailureRules.some((rule) =>
            rule.fatalSignatures.some((sig) => lower.includes(sig.toLowerCase())),
          );
          if (fatal) {
            // 二轮乙 #1：runner 自身失败属无码错误族——不上浮 exitCode（与 tool-card 定位一致）
            const fatalDetails = {
              durationMs: result.durationMs,
              ...(result.mergedOutput !== undefined && result.stdout !== '' && result.stderr !== ''
                ? { combinedOutput: result.mergedOutput }
                : {}),
            };
            return errorWithTail(
              `[EXEC_SPAWN_FAILED] 沙箱 runner 未跑起来（后端故障非策略拒绝）——安装对应沙箱后端`,
              result,
              fatalDetails,
            );
          }
          // 策略拒绝（denialSignatures 命中）：拒绝标记 + 真实 stderr + 尾注
          //（04 §9 L350 收尾注〔S-B3〕：auto-approve × 沙箱在座下升权恒被拒，不拼「发起升权」提示，
          // 改拼与回执 (ii) 同源的原因句 AUTO_APPROVE_ESCALATION_DENIED_REASON；其余策略与无沙箱档沿旧拼
          // escalationHintMarker()。时长同铸——进程真跑过真计时；二轮乙 #1：正文刻意不分节，不带
          // combinedOutput 免 stderr 字面分节行触发合并替换吞掉尾注，且不上浮 exitCode 守无码错误族定位）
          const denied = confined.denialSignatures.some((sig) => lower.includes(sig.toLowerCase()));
          if (denied) {
            let currentPolicy: ApprovalPolicyMode | undefined;
            try {
              currentPolicy = deps.approval?.policyMode;
            } catch {
              /* 坏词会话策略 getter 抛——降级按非 auto-approve 读（进程已走完沙箱尾段） */
            }
            const tailNote =
              mode !== 'danger' && currentPolicy === 'auto-approve'
                ? AUTO_APPROVE_ESCALATION_DENIED_REASON
                : escalationHintMarker();
            return {
              content: [
                {
                  type: 'text',
                  text: `${sandboxDenialMarker(mode)}\n${result.stderr.trim()}\n${tailNote}`,
                },
              ],
              isError: true,
              details: { durationMs: result.durationMs },
            };
          }
        }
        // 自然退出：exitCode ≠ 0 = 执行阶段失败（失败二分后者——正常结算 isError）
        const sections: string[] = [`Exit code: ${result.exitCode ?? 'null（信号终止）'}`];
        if (result.stdout !== '') sections.push(`--- stdout ---\n${result.stdout}`);
        if (result.stderr !== '') sections.push(`--- stderr ---\n${result.stderr}`);
        if (result.truncated) {
          sections.push(`（输出超 60KiB 已截尾：实收 ${result.bytes} 字节，保尾部）`);
        }
        const text = sections.join('\n');
        const details = execDurationDetails(result);
        return result.exitCode === 0
          ? { content: [{ type: 'text', text }], details }
          : { content: [{ type: 'text', text }], isError: true, details };
      } catch (error) {
        // 抛出面（EXEC_SPAWN_FAILED/EXEC_BACKGROUND_REJECTED/SANDBOX_* 校验族）
        // 编码为 isError 数据面（03 §2.3）——BaseError 携码前置披露
        const code = error instanceof BaseError ? error.code : undefined;
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: 'text', text: code ? `[${code}] ${message}` : message }],
          isError: true,
        };
      }
    },
  };
}

/**
 * isError + 输出保尾段（超时/打断/runner 失败三形共用——尾部现场须保留）。
 * 可选 details 透传（挖掘 49 轮件 C）——各结算位时长照铸，exitCode /
 * combinedOutput 按错误族在调用位显式给出（非隐式上浮）。
 */
function errorWithTail(
  prefix: string,
  result: ExecResult,
  details?: { durationMs: number; exitCode?: number; aborted?: boolean; combinedOutput?: string },
): AgentToolResult {
  const sections: string[] = [prefix];
  if (result.stdout !== '') sections.push(`--- stdout ---\n${result.stdout}`);
  if (result.stderr !== '') sections.push(`--- stderr ---\n${result.stderr}`);
  if (result.truncated) {
    sections.push(`（输出超 60KiB 已截尾：实收 ${result.bytes} 字节，保尾部）`);
  }
  return {
    content: [{ type: 'text', text: sections.join('\n') }],
    isError: true,
    ...(details !== undefined ? { details } : {}),
  };
}

/**
 * 结算时长、退出码与到达序合流上浮载荷（挖掘 49 轮件 C + R117 + 乙 B2）：
 * - `durationMs` = ExecResult.durationMs（真执行时长）；
 * - `exitCode` = 进程自然退出且退出码非空（`outcome === 'exit' && exitCode !== null`）
 *   时同步上浮（防双流非空携 `combinedOutput` 时渲染面丢失退出码）；
 * - `combinedOutput` = 当 stdout 与 stderr 均非空且 spawn 管道产出到达序合流
 *   `mergedOutput` 时随 details 上浮（R117——呈现层 exec 输出窗按到达序单流渲染；
 *   单流或空输出无需重复携带，模型面分节文本不动）。
 */
function execDurationDetails(result: ExecResult): {
  durationMs: number;
  exitCode?: number;
  combinedOutput?: string;
} {
  return {
    durationMs: result.durationMs,
    ...(result.outcome === 'exit' && result.exitCode !== null ? { exitCode: result.exitCode } : {}),
    ...(result.mergedOutput !== undefined && result.stdout !== '' && result.stderr !== ''
      ? { combinedOutput: result.mergedOutput }
      : {}),
  };
}
