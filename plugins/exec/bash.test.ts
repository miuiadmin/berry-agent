/**
 * bash 工具件测试（04 §8：发现序/后台化截获/超时/失败二分/沙箱消费三分类/
 * 升权 allowed-once）。真 bash 腿走系统 bash（PATH 在场——CI/dev 机恒真）；
 * 沙箱分类腿用 stub SandboxService（node 脚本伪 runner 打签名——不依赖平台
 * 真沙箱后端）。
 *
 * 2026-09-08 P0① 后：三档一律 confine（04 §8 定形②）——danger 测试腿经
 * identity 沙箱（包装恒等 argv）保持「无后端依赖直跑」的测试形态；真
 * danger 档 profile 形的参数面测试在 safety/sandbox.test.ts。
 */
import { describe, expect, it, afterAll } from 'vitest';
import { execPath } from 'node:process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOL_EVENT_NAMES } from '../../src/contracts/index.js';
import type { GateInput, ToolContext } from '../../src/contracts/index.js';
import { BaseError, getErrorCodeInfo, isKnownErrorCode } from '../../src/contracts/index.js';
import { EventDispatch } from '../../src/context/index.js';
import {
  APPROVAL_ANSWER_EVENT,
  AUTO_APPROVE_ESCALATION_DENIED_REASON,
  canonicalPath,
  createApprovalService,
  escalationHintMarker,
  installSafetyGate,
} from '../../src/safety/index.js';
import type {
  ApprovalAnswerEnvelope,
  ApprovalPolicyMode,
  ApprovalRequest,
  ConfinedArgv,
  SandboxMode,
  SandboxPolicy,
  SandboxService,
} from '../../src/safety/index.js';
import { assertNoBackgroundCommand, createBashTool, discoverBash } from './bash.js';
import { BASH_TIMEOUT_MAX_MS } from './types.js';
// 错误码册注册腿（import 发生才注册——EXEC_ABORTED 在册断言的前置副作用）
import './codes.js';
import { createProcessRegistry } from './registry.js';
import { worktreeGitDir } from './git-guard.js';
import { createSpawnPipeline } from './spawn.js';
import type { SpawnPipeline } from './types.js';

const CTX: ToolContext = { toolCallId: 'tc-bash-test' };

/** 工具文本腿提取 */
const textOf = (result: { content: { type: string; text?: string }[] }): string => {
  const first = result.content[0];
  return first !== undefined && first.type === 'text' ? (first.text ?? '') : '';
};

/**
 * identity 沙箱：包装恒等 argv（危险档测试形——三档一律 confine 后 danger
 * 腿不再裸奔；fail-closed 面由「服务缺席」测试独立覆盖）。
 */
function identitySandbox(): SandboxService {
  return {
    confine: (argv): ConfinedArgv => ({
      argv: [...argv],
      enforcement: 'full',
      denialSignatures: [],
      runnerFailureRules: [],
    }),
    registerBackend: () => () => {},
    listBackends: () => [],
  };
}

/** 直跑危险档工具（identity 沙箱——零后端依赖的测试直跑形） */
function dangerTool(pipeline: SpawnPipeline, env?: NodeJS.ProcessEnv) {
  return createBashTool({
    pipeline,
    workspaceRoot: () => process.cwd(),
    currentMode: () => 'danger',
    sandboxService: identitySandbox(),
    ...(env !== undefined ? { env } : {}),
  });
}

describe('assertNoBackgroundCommand 后台化截获', () => {
  it.each(['sleep 5 &', 'sleep 5 &  ', 'foo | bar &'])('拒：尾部单 & —— %s', (cmd) => {
    expect(() => assertNoBackgroundCommand(cmd)).toThrowError(BaseError);
    try {
      assertNoBackgroundCommand(cmd);
      expect.unreachable();
    } catch (error) {
      expect(error instanceof BaseError && error.code).toBe('EXEC_BACKGROUND_REJECTED');
    }
  });

  it.each(['nohup sleep 5', 'disown foo'])('拒：命令位脱管语义 —— %s', (cmd) => {
    expect(() => assertNoBackgroundCommand(cmd)).toThrowError(/脱管/);
  });

  // 2026-09-14 第四役（04 §8 定形注）：中位「空格 & 空格」分隔形与子 shell
  // 后台形一并拦——修前三形全部逃逸（中位 & 同为 shell 后台化算子；重定向
  // devnull 形后台子进程不持 stdout 管道、close 不推迟，完全脱管）
  it.each(['sleep 99999 & echo ok', 'sleep 99999 >/dev/null 2>&1 & echo ok', '(sleep 99999 >/dev/null 2>&1 &)'])(
    '拒：中位/子 shell 后台逃逸形 —— %s',
    (cmd) => {
      expect(() => assertNoBackgroundCommand(cmd)).toThrowError(BaseError);
      try {
        assertNoBackgroundCommand(cmd);
        expect.unreachable();
      } catch (error) {
        expect(error instanceof BaseError && error.code).toBe('EXEC_BACKGROUND_REJECTED');
      }
    },
  );

  it.each([
    'echo "a & b"',
    'cd /tmp && ls',
    'echo nohup',
    'grep nohup file.txt',
    'a && b && c',
    'echo a&b',
    'echo ok # 尾注 & 不算',
    '(echo a && echo b)',
    "grep '&' file.txt",
  ])('放：非后台形态 —— %s', (cmd) => {
    expect(() => assertNoBackgroundCommand(cmd)).not.toThrow();
  });
});

describe('EXEC_ABORTED 码册在册（第四役入册锁）', () => {
  it('isKnownErrorCode(EXEC_ABORTED) 真 + 目录条目在（errorWithTail 前缀披露形的码侧对齐）', () => {
    // 双保险：全量对拍锁（contracts/errors.test 六形）靠 errorWithTail('[…]' 首参
    // 正则覆盖本码——若未来发射形改写（非方括号前缀/非首参），该正则够不着，
    // 此显式断言仍守「发射的码必须在册」（02 §5.3 #2）
    expect(isKnownErrorCode('EXEC_ABORTED')).toBe(true);
    expect(getErrorCodeInfo('EXEC_ABORTED')?.module).toBe('exec');
  });
});

describe('discoverBash 发现序', () => {
  it('BERRY_AGENT_BASH_PATH 显式指名优先（指谁用谁——X_OK 即收）', () => {
    const found = discoverBash({ BERRY_AGENT_BASH_PATH: execPath, PATH: '/nonexistent' });
    expect(found).toBe(execPath);
  });

  it('显式指名不可执行 → fail-loud 带修复提示（不静默回落 PATH）', () => {
    try {
      discoverBash({ BERRY_AGENT_BASH_PATH: '/nonexistent/bash-xyz', PATH: '/bin' });
      expect.unreachable();
    } catch (error) {
      expect(error instanceof BaseError && error.code).toBe('EXEC_SPAWN_FAILED');
      expect(error instanceof Error && error.message).toContain('BERRY_AGENT_BASH_PATH');
    }
  });

  it('PATH 扫描命中真 bash', () => {
    const found = discoverBash({ PATH: process.env.PATH });
    expect(found.endsWith('bash')).toBe(true);
  });

  it('全链缺席 → fail-loud（不降级 cmd）', () => {
    expect(() => discoverBash({ PATH: '/nonexistent-dir-xyz' })).toThrowError(BaseError);
  });
});

describe('createBashTool 工具面', () => {
  it('schema 形：五参数面 + additionalProperties:false + effect exec（v1 升档清单恰一处——2026-09-11 审批分档批 bash 由 write 升 exec）', () => {
    const tool = dangerTool(createSpawnPipeline());
    expect(tool.name).toBe('bash');
    expect(tool.effect).toBe('exec');
    const schema = tool.parameters as { properties: Record<string, unknown>; additionalProperties: boolean };
    expect(Object.keys(schema.properties).sort()).toEqual(
      ['command', 'cwd', 'justification', 'sandbox_permissions', 'timeoutMs'].sort(),
    );
    expect(schema.additionalProperties).toBe(false);
  });

  it('结算帽让位（挖掘 21 轮件5）：def.timeoutMs = 600s 上限——管道 60s 缺省帽让位于 bash 自身 120s/600s 结算帽', () => {
    const tool = dangerTool(createSpawnPipeline());
    // 修前红：timeoutMs 缺席——管道缺省 60s 先截（pipeline.ts def.timeoutMs ??
    // defaultTimeoutMs），description 承诺「默认 120 秒超时（上限 600 秒）」不可
    // 达：61-120s 命令必 TOOL_TIMEOUT、底层进程带写效应继续跑到自身预算尽而
    // 结果静默弃置；args.timeoutMs=600s 重发更放大到 540s 脱管写窗口
    expect(tool.timeoutMs).toBe(BASH_TIMEOUT_MAX_MS);
  });

  it('真 bash——echo 回执（exit 0 非 isError）', { timeout: 15_000 }, async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: "echo 'hello-bash'" }, CTX);
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('Exit code: 0');
    expect(textOf(result)).toContain('hello-bash');
  });

  it('执行阶段失败分报——exit 3 → isError 带退出码（不抛）', { timeout: 15_000 }, async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'exit 3' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Exit code: 3');
  });

  it('stderr 段在场', { timeout: 15_000 }, async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: "echo 'boom' >&2; true" }, CTX);
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('--- stderr ---');
    expect(textOf(result)).toContain('boom');
  });

  it('超时——EXEC_TIMEOUT 归因 + 树杀', { timeout: 15_000 }, async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'sleep 30', timeoutMs: 300 }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('EXEC_TIMEOUT');
  });

  it('后台化截获——EXEC_BACKGROUND_REJECTED 数据面（不 spawn）', async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'sleep 30 &' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('EXEC_BACKGROUND_REJECTED');
  });

  it('env 白名单继承面——宿主凭证缺席、PATH 在场', { timeout: 15_000 }, async () => {
    const pipeline = createSpawnPipeline({
      hostEnv: { ...process.env, BERRY_TEST_SECRET_SENTINEL: 'leak-me' },
    });
    const result = await dangerTool(pipeline).execute(
      { command: 'printenv BERRY_TEST_SECRET_SENTINEL || echo NO_SECRET' },
      CTX,
    );
    expect(textOf(result)).toContain('NO_SECRET');
    expect(textOf(result)).not.toContain('leak-me');
  });

  it('cwd 缺省 = 工作区根（workspaceRoot 取值面）', { timeout: 15_000 }, async () => {
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => '/tmp',
      currentMode: () => 'danger',
      sandboxService: identitySandbox(),
    }).execute({ command: 'pwd' }, CTX);
    // macOS /tmp → /private/tmp 符号链解析
    expect(textOf(result)).toMatch(/\/(private\/)?tmp/);
  });
});

describe('createBashTool 沙箱消费三分类（stub 后端）', () => {
  /** stub confine：用 node 脚本伪 runner（打签名——分类逻辑可测不依赖平台后端） */
  function stubSandbox(script: string, extra: Partial<ConfinedArgv> = {}): SandboxService {
    return {
      confine: (): ConfinedArgv => ({
        argv: [execPath, '-e', script],
        enforcement: 'full',
        denialSignatures: ['operation not permitted'],
        runnerFailureRules: [{ fatalSignatures: ['runner-init-failed'] }],
        ...extra,
      }),
      registerBackend: () => () => {},
      listBackends: () => [],
    };
  }
  const confinedTool = (sandbox: SandboxService, mode: SandboxMode = 'workspace-write') =>
    createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => mode,
      sandboxService: sandbox,
    });

  it('干净退出——受限档透传结果', { timeout: 15_000 }, async () => {
    const result = await confinedTool(stubSandbox("process.stdout.write('confined-ok')")).execute(
      { command: 'echo hi' },
      CTX,
    );
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('confined-ok');
  });

  it('策略拒绝——denialSignatures 命中：拒绝标记 + 升权提示', { timeout: 15_000 }, async () => {
    const result = await confinedTool(
      stubSandbox("process.stderr.write('sandbox: operation not permitted\\n'); process.exit(1)"),
    ).execute({ command: 'touch /etc/x' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[sandbox: file access denied under workspace-write]');
    expect(textOf(result)).toContain('[sandbox hint:');
    expect(textOf(result)).toContain('operation not permitted');
  });

  // 码面冷读乙路 S-B3（04 §9 L350 收尾注）：auto-approve × 沙箱在座下受真沙箱拒绝不拼「发起升权」提示，
  // 改拼与回执 (ii) 同源的原因句 AUTO_APPROVE_ESCALATION_DENIED_REASON；其余策略与无沙箱档沿旧拼升权提示
  it(
    '【修前红·S-B3】策略拒绝尾注：auto-approve × 沙箱在座不拼升权提示、改拼同源原因句；其余策略与 danger 沿旧拼升权提示',
    { timeout: 15_000 },
    async () => {
      const denySandbox = stubSandbox("process.stderr.write('sandbox: operation not permitted\\n'); process.exit(1)");
      const runWith = (mode: SandboxMode, policyMode: ApprovalPolicyMode) =>
        createBashTool({
          pipeline: createSpawnPipeline(),
          workspaceRoot: () => process.cwd(),
          currentMode: () => mode,
          sandboxService: denySandbox,
          approval: {
            ask: async () => ({ outcome: 'rejected' as const }),
            policyMode,
          },
        }).execute({ command: 'touch /etc/x' }, CTX);

      // 1. auto-approve × workspace-write / read-only：不拼升权提示，拼同源原因句
      for (const mode of ['workspace-write', 'read-only'] as const) {
        const res = await runWith(mode, 'auto-approve');
        expect(res.isError).toBe(true);
        const text = textOf(res);
        expect(text).toContain(`[sandbox: file access denied under ${mode}]`);
        expect(text).toContain('operation not permitted');
        expect(text).toContain(AUTO_APPROVE_ESCALATION_DENIED_REASON);
        expect(text).not.toContain('[sandbox hint:');
        expect(text).not.toContain('发起升权');
      }
      // 2. 其余策略（on-request / ask / never）× workspace-write：沿旧拼升权提示
      for (const policy of ['on-request', 'ask', 'never'] as const) {
        const res = await runWith('workspace-write', policy);
        expect(res.isError).toBe(true);
        const text = textOf(res);
        expect(text).toContain(escalationHintMarker());
        expect(text).not.toContain(AUTO_APPROVE_ESCALATION_DENIED_REASON);
      }
      // 3. 无沙箱档（danger）× auto-approve（防御位——即便桩返回 denialSignatures 亦沿旧不进沙箱在座分支）
      const dangerRes = await runWith('danger', 'auto-approve');
      expect(dangerRes.isError).toBe(true);
      expect(textOf(dangerRes)).toContain(escalationHintMarker());
      expect(textOf(dangerRes)).not.toContain(AUTO_APPROVE_ESCALATION_DENIED_REASON);
    },
  );

  it(
    '【二轮乙 #1 修前红】策略拒绝双流非空不带 combinedOutput / exitCode；fatal 同样不上浮 exitCode',
    { timeout: 15_000 },
    async () => {
      const deniedRes = await confinedTool(
        stubSandbox(
          "process.stdout.write('out1\\n'); process.stderr.write('sandbox: operation not permitted\\n--- stdout ---\\nerr2\\n'); process.exit(1)",
        ),
      ).execute({ command: 'touch /etc/x' }, CTX);
      expect(deniedRes.isError).toBe(true);
      const deniedDetails = deniedRes.details as { durationMs?: number; combinedOutput?: string; exitCode?: number };
      expect(typeof deniedDetails.durationMs).toBe('number');
      expect(deniedDetails.combinedOutput).toBeUndefined();
      expect(deniedDetails.exitCode).toBeUndefined();

      const fatalRes = await confinedTool(
        stubSandbox("process.stderr.write('seatbelt runner-init-failed: profile parse\\n'); process.exit(127)"),
      ).execute({ command: 'echo hi' }, CTX);
      expect(fatalRes.isError).toBe(true);
      const fatalDetails = fatalRes.details as { durationMs?: number; exitCode?: number };
      expect(fatalDetails.exitCode).toBeUndefined();
    },
  );

  it('runner 自身失败——fatalSignatures 命中：EXEC_SPAWN_FAILED 分类', { timeout: 15_000 }, async () => {
    const result = await confinedTool(
      stubSandbox("process.stderr.write('seatbelt runner-init-failed: profile parse\\n'); process.exit(1)"),
    ).execute({ command: 'echo hi' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[EXEC_SPAWN_FAILED] 沙箱 runner 未跑起来');
  });

  it('非零退出但签名不命中——普通执行失败（不误标沙箱腿）', { timeout: 15_000 }, async () => {
    const result = await confinedTool(stubSandbox('process.exit(2)')).execute({ command: 'exit 2' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Exit code: 2');
    expect(textOf(result)).not.toContain('[sandbox:');
  });

  it('任一档 + 沙箱服务缺席 → fail-closed 拒裸跑（danger 不豁免——04 §8 定形②）', async () => {
    // 受限档缺席：fail-closed 拒
    const confinedResult = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
    }).execute({ command: 'echo hi' }, CTX);
    expect(confinedResult.isError).toBe(true);
    expect(textOf(confinedResult)).toContain('SANDBOX_UNAVAILABLE');
    // danger 档缺席：同样 fail-closed 拒（换档不是绕后端的路）
    const dangerResult = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'danger',
    }).execute({ command: 'echo hi' }, CTX);
    expect(dangerResult.isError).toBe(true);
    expect(textOf(dangerResult)).toContain('SANDBOX_UNAVAILABLE');
    expect(textOf(dangerResult)).toContain('danger');
  });
});

describe('createBashTool 升权面（allowed-once 语义）', () => {
  const escalationArgs = {
    command: "echo 'escalated'",
    sandbox_permissions: 'danger',
    justification: '需要装依赖',
  };

  it('审批 allowed-once → 本调用以目标档执行', { timeout: 15_000 }, async () => {
    const asked: unknown[] = [];
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: {
        ask: async (req) => {
          asked.push(req);
          return { outcome: 'allowed-once' as const };
        },
      },
    }).execute(escalationArgs, CTX);
    // 审批载荷面（toolName/toolCallId 透传）
    expect(asked).toHaveLength(1);
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain('escalated');
  });

  it('【修前红】升权 ask 携 toolCall（消毒后形——与守门 (6) 同一 scrub seam）：callId / toolName / arguments；消毒器缺席 = 原值透传', async () => {
    const asked: ApprovalRequest[] = [];
    await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: {
        ask: async (req) => {
          asked.push(req);
          return { outcome: 'allowed-once' as const };
        },
      },
    }).execute(escalationArgs, CTX);
    expect(asked[0]?.toolCall).toEqual({
      callId: CTX.toolCallId,
      toolName: 'bash',
      arguments: escalationArgs, // 修前：undefined（升权 ask 无工具级明细）
    });
    // 消毒器注入：arguments 取消毒后形（敏感值遮蔽与守门同一闭包——本例以遮蔽 justification 模拟）
    const scrubbed: ApprovalRequest[] = [];
    await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      scrubForPresentation: (args) => ({ ...args, justification: '<已遮蔽>' }),
      approval: {
        ask: async (req) => {
          scrubbed.push(req);
          return { outcome: 'rejected' as const };
        },
      },
    }).execute(escalationArgs, CTX);
    expect(scrubbed[0]?.toolCall?.arguments).toEqual({
      command: "echo 'escalated'",
      sandbox_permissions: 'danger',
      justification: '<已遮蔽>',
    });
  });

  it('审批 rejected → isError 且不带升权提示（拒绝是最终的）', async () => {
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      approval: { ask: async () => ({ outcome: 'rejected' as const }) },
    }).execute(escalationArgs, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('升权审批未通过');
    expect(textOf(result)).not.toContain('[sandbox hint:');
  });

  it('审批面缺席 → fail-closed 拒（无「无审批静默放行」）', async () => {
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
    }).execute(escalationArgs, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('升权审批不可用');
  });

  it('非严格变宽（同档请求）→ SANDBOX_ESCALATION_INVALID 前置拒', async () => {
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      approval: { ask: async () => ({ outcome: 'allowed-once' as const }) },
    }).execute({ command: 'echo hi', sandbox_permissions: 'workspace-write', justification: '同档' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('SANDBOX_ESCALATION_INVALID');
  });

  it('参数不成对（只带 justification）→ 前置拒', async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'echo hi', justification: '半参' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('SANDBOX_ESCALATION_INVALID');
  });
});

describe('createBashTool 结算时长上浮（挖掘 49 轮件 C——details.durationMs 铸入）', () => {
  /** stub confine（node 脚本伪 runner——打签名；三分类面 stubSandbox 的本面精简镜像） */
  const stubConfine = (script: string): SandboxService => ({
    confine: (): ConfinedArgv => ({
      argv: [execPath, '-e', script],
      enforcement: 'full',
      denialSignatures: ['operation not permitted'],
      runnerFailureRules: [{ fatalSignatures: ['runner-init-failed'] }],
    }),
    registerBackend: () => () => {},
    listBackends: () => [],
  });
  const confinedTool = (script: string) =>
    createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: stubConfine(script),
    });

  // 自然退出腿两 return 形（exit 0 / exit 3）同铸——真 bash 真计时（真值非确定，
  // 锁形不锁值）；B2 起同步上浮 exitCode
  it('自然退出两 return 形均铸——exit 0 与 exit 3 同腿', { timeout: 15_000 }, async () => {
    const tool = dangerTool(createSpawnPipeline());
    const ok = await tool.execute({ command: 'true' }, CTX);
    expect(ok.isError).toBeUndefined();
    expect(ok.details).toEqual({ durationMs: expect.any(Number), exitCode: 0 });
    const fail = await tool.execute({ command: 'exit 3' }, CTX);
    expect(fail.isError).toBe(true);
    expect(fail.details).toEqual({ durationMs: expect.any(Number), exitCode: 3 });
  });

  // 树杀前进程真跑满预算——durationMs ≥ 300 恒真（setTimeout 不早于 delay 触发）
  it('超时腿——EXEC_TIMEOUT 铸真跑时长（≥ 预算 300ms）', { timeout: 15_000 }, async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'sleep 30', timeoutMs: 300 }, CTX);
    expect(textOf(result)).toContain('EXEC_TIMEOUT');
    expect(result.details).toEqual({ durationMs: expect.any(Number) });
    expect((result.details as { durationMs: number }).durationMs).toBeGreaterThanOrEqual(300);
  });

  // 拒绝腿：进程真跑过真计时——与自然退出同语义（07 §4.1 批③）；二轮乙 #1 起属无码错误族不上浮 exitCode
  it('策略拒绝腿（denied）同铸——拒绝非未跑，时长照记', { timeout: 15_000 }, async () => {
    const result = await confinedTool(
      "process.stderr.write('sandbox: operation not permitted\\n'); process.exit(1)",
    ).execute({ command: 'echo hi' }, CTX);
    expect(textOf(result)).toContain('operation not permitted');
    expect(result.details).toEqual({ durationMs: expect.any(Number) });
  });

  it('runner 失败腿（fatal）同铸——EXEC_SPAWN_FAILED 是结算非抛出', { timeout: 15_000 }, async () => {
    const result = await confinedTool(
      "process.stderr.write('seatbelt runner-init-failed: profile parse\\n'); process.exit(1)",
    ).execute({ command: 'echo hi' }, CTX);
    expect(textOf(result)).toContain('EXEC_SPAWN_FAILED');
    expect(result.details).toEqual({ durationMs: expect.any(Number) });
  });

  it(
    'abort 腿同铸（R118）——协作中止真跑段计时 + exitCode: 1 + aborted: true 对齐 mark_failed',
    { timeout: 15_000 },
    async () => {
      const ac = new AbortController();
      const pending = dangerTool(createSpawnPipeline()).execute(
        { command: 'sleep 30' },
        { toolCallId: 'tc-abort', signal: ac.signal },
      );
      setTimeout(() => ac.abort(), 200);
      const result = await pending;
      expect(textOf(result)).toContain('EXEC_ABORTED');
      expect(result.details).toMatchObject({ durationMs: expect.any(Number), exitCode: 1, aborted: true });
      expect((result.details as { durationMs: number }).durationMs).toBeGreaterThanOrEqual(100);
    },
  );

  // 未起进程腿不铸时长；R114 ③ 审批拒绝携 blocked/decision 标记供呈现层落独立简行
  it('升权拒绝腿不铸时长、携拒绝标记（R114 ③ blocked + decision: reject）', async () => {
    const result = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      approval: { ask: async () => ({ outcome: 'rejected' as const }) },
    }).execute({ command: "echo 'x'", sandbox_permissions: 'danger', justification: '需要' }, CTX);
    expect(result.isError).toBe(true);
    expect(result.details).toEqual({ blocked: true, decision: 'reject' });
  });

  it('R117 合流到达序：stdout/stderr 交错输出通过 details.combinedOutput 按到达序透传', async () => {
    const result = await dangerTool(createSpawnPipeline()).execute(
      {
        command: `${process.execPath} -e "process.stdout.write('A\\n'); setTimeout(() => { process.stderr.write('B\\n'); setTimeout(() => { process.stdout.write('C\\n'); }, 30); }, 30);"`,
      },
      CTX,
    );
    expect((result.details as { combinedOutput?: string }).combinedOutput).toBe('A\nB\nC\n');
    expect((result.details as { exitCode?: number }).exitCode).toBe(0);
  });

  it('【乙 B2 修前红】R117/R118 非零退出双流非空时 details 同时上浮 exitCode 与 combinedOutput', async () => {
    const result = await dangerTool(createSpawnPipeline()).execute(
      {
        command: `${process.execPath} -e "process.stdout.write('A\\n'); setTimeout(() => { process.stderr.write('B\\n'); process.exit(2); }, 30);"`,
      },
      CTX,
    );
    expect(result.isError).toBe(true);
    expect(result.details).toMatchObject({
      durationMs: expect.any(Number),
      exitCode: 2,
      combinedOutput: 'A\nB\n',
    });
  });

  it('抛出腿不铸——后台化截获前置拒（未 spawn 零时长账）', async () => {
    const result = await dangerTool(createSpawnPipeline()).execute({ command: 'sleep 30 &' }, CTX);
    expect(textOf(result)).toContain('EXEC_BACKGROUND_REJECTED');
    expect(result.details).toBeUndefined();
  });
});

describe('createBashTool .git 拦截面（04 §8 腿一/腿二——成熟度缺口 #9）', () => {
  /** 计数管道：断言零 spawn（硬拒前置——不应到达执行层） */
  function countingPipeline(): { pipeline: SpawnPipeline; runs: () => number } {
    let count = 0;
    return {
      runs: () => count,
      pipeline: {
        run: async () => {
          count += 1;
          return {
            outcome: 'exit' as const,
            exitCode: 0,
            stdout: '',
            stderr: '',
            bytes: 0,
            truncated: false,
            durationMs: 0,
          };
        },
        spawnInteractive: () => {
          throw new Error('countingPipeline: spawnInteractive 不可达（本面只测 run 计数）');
        },
        registry: createProcessRegistry(),
      },
    };
  }

  /** 录制型沙箱：capture confine 策略（Leg B 策略面断言） */
  function recordingSandbox(): { svc: SandboxService; policies: SandboxPolicy[] } {
    const policies: SandboxPolicy[] = [];
    const svc: SandboxService = {
      confine: (argv, policy): ConfinedArgv => {
        policies.push(policy);
        return {
          argv: [...argv],
          enforcement: 'full',
          denialSignatures: [],
          runnerFailureRules: [],
        };
      },
      registerBackend: () => () => {},
      listBackends: () => [],
    };
    return { svc, policies };
  }

  it('腿一硬拒：echo x > .git/config → EXEC_GIT_REDIRECT_DENIED 数据面 + 零 spawn', async () => {
    const { pipeline, runs } = countingPipeline();
    const result = await dangerTool(pipeline).execute({ command: 'echo x > .git/config' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[EXEC_GIT_REDIRECT_DENIED] ');
    expect(textOf(result)).toContain('.git/config');
    expect(runs()).toBe(0);
  });

  it.each([
    ['cd .git && echo x > config', 'cd 漂移形'],
    ['echo x >> .git/hooks/pre-commit', '追加形'],
    ['echo x > sub/.git/HEAD', '子目录形'],
    ["echo x > .g'it'/config", '引号拼接对抗形'],
    ['cmd &> .git/all.log', '&> 双流形'],
  ])('腿一硬拒矩阵：%s（%s）', async (command) => {
    const { pipeline, runs } = countingPipeline();
    const result = await dangerTool(pipeline).execute({ command }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('EXEC_GIT_REDIRECT_DENIED');
    expect(runs()).toBe(0);
  });

  it('腿一升权前拒：携带升权参数也不空耗审批对（approval.ask 零调用）', async () => {
    const { pipeline, runs } = countingPipeline();
    let asked = 0;
    const result = await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: {
        ask: async () => {
          asked += 1;
          return { outcome: 'allowed-once' as const };
        },
      },
    }).execute({ command: 'echo x > .git/config', sandbox_permissions: 'danger', justification: '想写版本史' }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('EXEC_GIT_REDIRECT_DENIED');
    expect(asked).toBe(0);
    expect(runs()).toBe(0);
  });

  it.each([
    ['git push', '主形'],
    ['git push origin main', '带 remote/分支参'],
    ['git -C sub push', '全局旗 -C 变形'],
    ['git -c http.sslVerify=false push', '全局旗 -c 变形'],
    ['git --git-dir=.git push', '--git-dir= 自包含形'],
    ['GIT_DIR=.git git push', '段首 env 赋值前缀形'],
    ['git status && git push', '分段组合形'],
    ['git push --force origin main', '子命令后旗参'],
  ])('腿三硬拒矩阵：%s（%s）——EXEC_GIT_PUSH_DENIED + 零 spawn', async (command) => {
    const { pipeline, runs } = countingPipeline();
    const result = await dangerTool(pipeline).execute({ command }, CTX);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[EXEC_GIT_PUSH_DENIED] ');
    expect(runs()).toBe(0);
  });

  it('腿三不误伤：git commit -m push（-m 参值）与只读动词照常进沙箱执行', async () => {
    const { pipeline, runs } = countingPipeline();
    const a = await dangerTool(pipeline).execute({ command: 'git commit -m push' }, CTX);
    expect(textOf(a)).not.toContain('EXEC_GIT_PUSH_DENIED');
    const b = await dangerTool(pipeline).execute({ command: 'git status' }, CTX);
    expect(textOf(b)).not.toContain('EXEC_GIT_PUSH_DENIED');
    expect(runs()).toBe(2);
  });

  it('邻形不误伤：.gitignore/.github 写照常进沙箱执行', { timeout: 15_000 }, async () => {
    // 2026-12-02 勘正两处：①命令原写死 /tmp/berry-gg-adjacent-test——每跑一次留一个
    // 文件、并行跑互相踩；②原命令根本不含 .gitignore/.github，标题所称的「邻形」
    // 没被走到（真空测试）。改为在一次性工作区里真写两处邻形路径，断言工具全链
    // （重定向扫描不误拒 + 真 spawn 落盘）放行，且两文件确已写出。
    const ws = mkdtempSync(join(tmpdir(), 'bash-adjacent-'));
    try {
      const result = await createBashTool({
        pipeline: createSpawnPipeline(),
        workspaceRoot: () => ws,
        currentMode: () => 'danger',
        sandboxService: identitySandbox(),
      }).execute(
        {
          command: 'echo x > .gitignore && mkdir -p .github/workflows && echo y > .github/workflows/ci.yml && echo ok',
        },
        CTX,
      );
      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ok');
      expect(readFileSync(join(ws, '.gitignore'), 'utf8')).toBe('x\n');
      expect(readFileSync(join(ws, '.github/workflows/ci.yml'), 'utf8')).toBe('y\n');
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  it('腿二：非豁免形（echo）→ 策略恒携 workspace .git 写 deny（danger 档同律）', async () => {
    const { pipeline, runs } = countingPipeline();
    const { svc, policies } = recordingSandbox();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'danger',
      sandboxService: svc,
    }).execute({ command: 'echo hi' }, CTX);
    expect(runs()).toBe(1);
    expect(policies[0]?.denyWritePaths).toEqual([canonicalPath(join(process.cwd(), '.git'))]);
  });

  it('腿二：非豁免危险形（rm -rf .git）→ deny 同携（运行时兜底关非重定向向量）', async () => {
    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: svc,
    }).execute({ command: 'rm -rf .git' }, CTX);
    expect(runs()).toBe(1);
    expect(policies[0]?.denyWritePaths).toEqual([canonicalPath(join(process.cwd(), '.git'))]);
  });

  it('腿二：静态洁净白名单形（git status）→ 策略不携 .git deny', async () => {
    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: svc,
    }).execute({ command: 'git status' }, CTX);
    expect(runs()).toBe(1);
    expect(policies[0]?.denyWritePaths).toBeUndefined();
    // 形态条件断言（2026-09-15 形态假设修：原「主仓形无 backing 授予」断言
    // 只锁主仓检出形，本套件在 git worktree 场跑时 cwd 即 worktree 形——
    // .git 是 gitdir 指针文件，产品行为 = backing gitdir 入可写根〔授予腿
    // 产品真源〕，原断言在该场全量跑假红。修 = 用 worktreeGitDir 判形双锁：
    // 主仓形无授予 / worktree 形授予 backing，两形皆锁真行为）
    const backing = worktreeGitDir(process.cwd());
    if (backing === undefined) {
      expect(policies[0]?.writableRoots).toBeUndefined(); // 主仓形无 backing 授予
    } else {
      expect(policies[0]?.writableRoots).toContain(backing); // worktree 形授予 backing gitdir
    }
  });

  it('腿二：展开形（git commit -m "$(cat f)"）失豁免 → deny 携带（诚实回执面）', async () => {
    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: svc,
    }).execute({ command: 'git commit -m "$(cat f)"' }, CTX);
    expect(runs()).toBe(1);
    expect(policies[0]?.denyWritePaths).toEqual([canonicalPath(join(process.cwd(), '.git'))]);
  });

  it('腿二 worktree 授予：豁免形 + worktree 锚定 → common git dir 入可写根', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'bash-wt-repo-'));
    wtDirs.push(repo);
    const backing = join(repo, '.git', 'worktrees', 'wt');
    mkdirSync(backing, { recursive: true });
    const wt = mkdtempSync(join(tmpdir(), 'bash-wt-ws-'));
    wtDirs.push(wt);
    writeFileSync(join(wt, '.git'), `gitdir: ${backing}\n`);

    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => wt,
      currentMode: () => 'workspace-write',
      sandboxService: svc,
    }).execute({ command: 'git add . && git commit -m x' }, CTX);
    expect(runs()).toBe(1);
    expect(policies[0]?.denyWritePaths).toBeUndefined();
    expect(policies[0]?.writableRoots).toBeDefined();
    // common git dir（主仓 .git——对象库/refs/backing 共享落点）在可写根内（修 worktree git 沙箱断链）
    expect(policies[0]?.writableRoots).toContain(worktreeGitDir(wt));
  });

  it('腿二档位律：豁免形 danger 不追加 backing（全盘已可达）/ read-only 不授予（空根保持）', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'bash-wt-repo2-'));
    wtDirs.push(repo);
    const backing = join(repo, '.git', 'worktrees', 'wt');
    mkdirSync(backing, { recursive: true });
    const wt = mkdtempSync(join(tmpdir(), 'bash-wt-ws2-'));
    wtDirs.push(wt);
    writeFileSync(join(wt, '.git'), `gitdir: ${backing}\n`);

    for (const mode of ['danger', 'read-only'] as const) {
      const { svc, policies } = recordingSandbox();
      const { pipeline, runs } = countingPipeline();
      await createBashTool({
        pipeline,
        workspaceRoot: () => wt,
        currentMode: () => mode,
        sandboxService: svc,
      }).execute({ command: 'git status' }, CTX);
      expect(runs()).toBe(1);
      expect(policies[0]?.denyWritePaths).toBeUndefined();
      expect(policies[0]?.writableRoots).toBeUndefined();
    }
  });

  it('授予根并入（六役 A1）：workspace-write + grantedRoots 在场 → 授予根 canonical 入可写根、.git deny 位照走', async () => {
    // 授予目录取 HOME 下——缺省推导根（workspace + /tmp + tmpdir）之外，
    // 并入与否才可观察（tmpdir 路径会让 toContain 平凡通过——修前红不可复现）
    const grantedDir = mkdtempSync(join(homedir(), 'bash-granted-'));
    wtDirs.push(grantedDir);
    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: svc,
      grantedRoots: () => [grantedDir],
    }).execute({ command: 'echo hi' }, CTX);
    expect(runs()).toBe(1);
    // 授予根并入可写根（canonical 化——worktree 工具面「后续 fs 写/bash 以该
    // worktree 为锚」承诺的 bash 半句兑现；修前红位：grantedRoots 零消费 →
    // writableRoots 缺席 → toContain 断言失败）
    expect(policies[0]?.writableRoots).toContain(canonicalPath(grantedDir));
    // 非豁免形 .git deny 位不因授予在场而豁免（授予扩「批了能成」的域，
    // carve-out 底线不交授予面）——wt 挂账批随真态翻档：授予根 .git 位同
    // 并入（Set 保序：ws .git 位在前、授予根 .git 位在后）
    expect(policies[0]?.denyWritePaths).toEqual([
      canonicalPath(join(process.cwd(), '.git')),
      canonicalPath(join(grantedDir, '.git')),
    ]);
  });

  it('授予根 .git 同律遮蔽（wt 挂账批）：非豁免形 denyWritePaths 并入授予根 .git canonical 位', async () => {
    // 授予目录取 HOME 下——避开缺省推导根（workspace + /tmp + tmpdir），使
    // deny 并入与否可观察（tmpdir 路径不参与 deny 判定，无平凡化问题；此注
    // 承接上方六役 A1 用例同款选择理由）
    const grantedDir = mkdtempSync(join(homedir(), 'bash-granted-git-'));
    wtDirs.push(grantedDir);
    const { svc, policies } = recordingSandbox();
    const { pipeline, runs } = countingPipeline();
    await createBashTool({
      pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'workspace-write',
      sandboxService: svc,
      grantedRoots: () => [grantedDir],
    }).execute({ command: 'echo hi' }, CTX);
    expect(runs()).toBe(1);
    // 授予根的 .git（worktree 形 = gitdir 指针【文件】）与 workspace 锚 .git
    // 同律恒 deny——篡改指针 = 重定向该 worktree 全部 git 元数据面（间接改
    // 版本史）；修前红位：denyWritePaths 恒单条 [cwd/.git] → toContain 失败
    expect(policies[0]?.denyWritePaths).toContain(canonicalPath(join(grantedDir, '.git')));
  });

  it('授予根档位律：read-only 空根不授予 / danger 全盘不变形（与 fence「仅 workspace-write」同律）', async () => {
    const grantedDir = mkdtempSync(join(homedir(), 'bash-granted2-'));
    wtDirs.push(grantedDir);
    for (const mode of ['read-only', 'danger'] as const) {
      const { svc, policies } = recordingSandbox();
      const { pipeline, runs } = countingPipeline();
      await createBashTool({
        pipeline,
        workspaceRoot: () => process.cwd(),
        currentMode: () => mode,
        sandboxService: svc,
        grantedRoots: () => [grantedDir],
      }).execute({ command: 'git status' }, CTX);
      expect(runs()).toBe(1);
      // read-only 空根不授予（授予非写权来源）、danger 已全盘不追加——两档
      // 策略形零变形
      expect(policies[0]?.writableRoots).toBeUndefined();
    }
  });
});

describe('bash 流式活预览（04 §8 批②——真装配链 onUpdate 通/缺席零行为）', () => {
  /** 预览注入形危险档工具（identity 沙箱 + intervalMs 25 测试钟） */
  function previewTool(intervalMs: number) {
    return createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'danger',
      sandboxService: identitySandbox(),
      env: process.env,
      preview: { intervalMs },
    });
  }

  it('真装配锁：真 spawn 管道 + 真 bash 工具——末行随滚动推进（修前红：execute 全程零 onUpdate、收集器恒空）', async () => {
    const frames: unknown[] = [];
    const tool = previewTool(25);
    const result = await tool.execute(
      { command: "printf 'line1\\n'; sleep 0.4; printf 'line2\\n'" },
      { ...CTX, onUpdate: (u) => frames.push(u) },
    );
    // 终卡照常（流不改结算）
    expect(textOf(result)).toContain('line2');
    // 收集器 ≥1 帧（修前恒空）且全部为 AgentToolResult 形（面板宽容解码承接面）
    expect(frames.length).toBeGreaterThanOrEqual(1);
    for (const frame of frames) {
      const block = (frame as { content?: { type?: string }[] }).content?.[0];
      expect(block?.type).toBe('text');
    }
    // 末行随滚动推进：存在含 line2 的帧（dispose 冲刷腿——已建行末窗确定呈现）
    const texts = frames.map((f) => {
      const block = (f as { content?: { type?: string; text?: string }[] }).content?.[0];
      return block?.text ?? '';
    });
    expect(texts.some((t) => t.includes('line2'))).toBe(true);
  }, 15_000);

  it('onUpdate 缺席零行为 + 终卡不变锁：同命令带/不带抽头两跑结算逐字相等', async () => {
    const command = "echo 'settle-same-42'";
    const frames: unknown[] = [];
    const withTap = await previewTool(25).execute({ command }, { ...CTX, onUpdate: (u) => frames.push(u) });
    const withoutTap = await previewTool(25).execute({ command }, CTX); // 缺席——抽头不建不炸
    expect(textOf(withTap)).toContain('settle-same-42');
    expect(textOf(withoutTap)).toBe(textOf(withTap)); // 流不改结算——§11 保尾语义零动
    expect(withoutTap.isError).toBeUndefined();
  }, 15_000);
});

describe('createBashTool × on-request 审批档（R190——升权审批与 04 §8 腿三硬拒不因 on-request 豁免）', () => {
  /** 计数管道：零 spawn 断言（拒绝／硬拒前置——不到执行层） */
  function countingPipeline(): { pipeline: SpawnPipeline; runs: () => number } {
    let count = 0;
    return {
      runs: () => count,
      pipeline: {
        run: async () => {
          count += 1;
          return {
            outcome: 'exit' as const,
            exitCode: 0,
            stdout: '',
            stderr: '',
            bytes: 0,
            truncated: false,
            durationMs: 0,
          };
        },
        spawnInteractive: () => {
          throw new Error('countingPipeline: spawnInteractive 不可达（本面只测 run 计数）');
        },
        registry: createProcessRegistry(),
      },
    };
  }

  /**
   * 真审批服务（safety 公开面）policy=on-request + 可编程 answerer。on-request 的
   * 免问执法位在守门行（gate.ts）——本组直接驱动工具腿，锁的是工具腿不变量：
   * 升权请求恒经 approval.ask（服务层对 on-request 零豁免）、腿三硬拒在升权
   * 审批前即拒、无审批面时 fail-closed（headless／serve「升权直接拒」）。
   */
  function onRequestRig(answer?: 'approve' | 'reject') {
    const dispatch = new EventDispatch();
    const asked: ApprovalRequest[] = [];
    const service = createApprovalService(dispatch, {
      policy: 'on-request',
      sink: { asked: () => {}, decided: () => {} },
    });
    if (answer !== undefined) {
      dispatch.onWaterfall<ApprovalAnswerEnvelope>(APPROVAL_ANSWER_EVENT, (envelope) => {
        asked.push(envelope.req);
        return { ...envelope, answer }; // 能答者写答案短路
      });
    }
    return { service, asked };
  }

  const escalation = {
    command: "printf 'escalated-or'",
    sandbox_permissions: 'danger',
    justification: '需要出沙箱',
  };

  it('升权请求恒触发审批：answerer 批准 → 恰一问（升权 ask）且本调用执行；answerer 拒绝 → 不执行', async () => {
    const approved = onRequestRig('approve');
    const allowed = await createBashTool({
      pipeline: createSpawnPipeline(),
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: approved.service,
    }).execute(escalation, CTX);
    expect(approved.asked).toHaveLength(1);
    expect(approved.asked[0]?.summary).toBe('沙箱升权 read-only → danger');
    expect(allowed.isError).toBeUndefined();
    expect(textOf(allowed)).toContain('escalated-or');

    const denied = onRequestRig('reject');
    const counted = countingPipeline();
    const rejected = await createBashTool({
      pipeline: counted.pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: denied.service,
    }).execute(escalation, CTX);
    expect(denied.asked).toHaveLength(1);
    expect(rejected.isError).toBe(true);
    expect(textOf(rejected)).toContain('升权审批未通过');
    expect(counted.runs()).toBe(0);
  });

  it('headless／serve 形（无审批面）：on-request 下升权 ask → unavailable——直接拒、不静默放行', async () => {
    const rig = onRequestRig();
    const counted = countingPipeline();
    const result = await createBashTool({
      pipeline: counted.pipeline,
      workspaceRoot: () => process.cwd(),
      currentMode: () => 'read-only',
      sandboxService: identitySandbox(),
      approval: rig.service,
    }).execute(escalation, CTX);
    expect(counted.runs()).toBe(0);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('升权审批未通过');
    expect(textOf(result)).toContain('unavailable');
  });

  it('04 §8 腿三 git push 恒硬拒（EXEC_GIT_PUSH_DENIED）——on-request 下零审批对、零 spawn，携升权申请亦同（硬拒在升权审批前）', async () => {
    const rig = onRequestRig('approve'); // answerer 恒批——若误入审批即被执行，断言即红
    for (const args of [
      { command: 'git push' },
      { command: 'git push origin main', sandbox_permissions: 'danger', justification: '想推' },
    ]) {
      const counted = countingPipeline();
      const result = await createBashTool({
        pipeline: counted.pipeline,
        workspaceRoot: () => process.cwd(),
        currentMode: () => 'workspace-write',
        sandboxService: identitySandbox(),
        approval: rig.service,
      }).execute(args, CTX);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('[EXEC_GIT_PUSH_DENIED] ');
      expect(counted.runs()).toBe(0);
    }
    expect(rig.asked).toHaveLength(0);
  });
});

describe('升权单问律全链（守门 + 工具腿——2026-12-05 YOLO 线 Stage 2b-①：04 §9 L350 本日批注 ③「全链恰一次问询」）', () => {
  /** 计数管道：零 spawn 断言（与 on-request 组的同名局部件同形——本组自持） */
  function countingPipeline(): { pipeline: SpawnPipeline; runs: () => number } {
    let count = 0;
    return {
      runs: () => count,
      pipeline: {
        run: async () => {
          count += 1;
          return {
            outcome: 'exit' as const,
            exitCode: 0,
            stdout: '',
            stderr: '',
            bytes: 0,
            truncated: false,
            durationMs: 0,
          };
        },
        spawnInteractive: () => {
          throw new Error('countingPipeline: spawnInteractive 不可达');
        },
        registry: createProcessRegistry(),
      },
    };
  }
  /**
   * 真守门行 + 真审批服务 + 真 bash 工具件共用同一分派器与审批面：守门 waterfall 放行后
   * 直接驱动工具 execute（管道三段中 schema 段与本测无关——省略）。asked 计数取审批服务
   * sink（never 档不问不落 asked——与生产同形）；seen 捕获到达审批面的请求原文。
   */
  function chainRig(opts: {
    mode: SandboxMode;
    policy: ApprovalPolicyMode;
    answer?: 'approve' | 'reject';
    toolPolicy?: { tool: string; pattern: string; decision: 'allow' | 'deny' }[];
  }) {
    const dispatch = new EventDispatch();
    dispatch.registerEventNames(TOOL_EVENT_NAMES);
    const ws = mkdtempSync(join(tmpdir(), 'berry-bash-esc-chain-'));
    wtDirs.push(ws);
    const asked: string[] = [];
    const decided: { decision: string; source: string }[] = [];
    const service = createApprovalService(dispatch, {
      policy: opts.policy,
      sink: {
        asked: (p) => asked.push(p.summary),
        decided: (p) => decided.push({ decision: p.decision, source: p.source }),
      },
    });
    if (opts.answer !== undefined) {
      dispatch.onWaterfall<ApprovalAnswerEnvelope>(APPROVAL_ANSWER_EVENT, (envelope) => {
        envelope.answer = opts.answer;
        return envelope;
      });
    }
    const seen: ApprovalRequest[] = [];
    const approval = {
      policyMode: opts.policy,
      ask: (req: ApprovalRequest) => {
        seen.push(req);
        return service.ask(req);
      },
    };
    installSafetyGate(dispatch, {
      approval,
      workspace: ws,
      mode: () => opts.mode,
      dataDir: join(tmpdir(), 'berry-bash-esc-chain-datadir'),
      ...(opts.toolPolicy !== undefined ? { toolPolicy: opts.toolPolicy } : {}),
    });
    const counted = countingPipeline();
    const tool = createBashTool({
      pipeline: counted.pipeline,
      workspaceRoot: () => ws,
      currentMode: () => opts.mode,
      sandboxService: identitySandbox(),
      approval,
    });
    const run = async (args: Record<string, unknown>) => {
      const out = await dispatch.waterfall<GateInput>(TOOL_EVENT_NAMES[0]!, {
        tool,
        args,
        toolCallId: 'c-esc',
        mutated: false,
      });
      if (out.outcome?.action === 'block') return { blocked: true as const, reason: out.outcome.reason, text: '' };
      const result = await tool.execute(args, { toolCallId: 'c-esc' });
      return { blocked: false as const, reason: '', text: textOf(result), isError: result.isError === true };
    };
    return { run, asked, decided, seen, runs: counted.runs };
  }
  const escalation = { command: "printf 'esc'", sandbox_permissions: 'danger', justification: '要出沙箱' };

  it('【修前红】锁 18 / 锁 20：workspace-write × 有效升权申请 → 全链恰一次问询（升权族摘要、携 toolCall 命令文本）；修前双问', async () => {
    const rig = chainRig({ mode: 'workspace-write', policy: 'ask', answer: 'approve' });
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(false);
    expect(rig.asked).toEqual(['沙箱升权 workspace-write → danger']); // 修前：['执行命令 printf …', '沙箱升权 …']（双问）
    expect(rig.decided).toEqual([{ decision: 'approve', source: 'user' }]);
    expect(rig.seen[0]?.toolCall?.arguments).toEqual(escalation); // 单问携命令与理由——用户同时看见
    expect(rig.runs()).toBe(1);
    expect('isError' in result && result.isError).toBe(false);
  });

  it('锁 18：danger × 升权申请（无沙箱档下恒无效）→ 守门直接 block [SANDBOX_ESCALATION_INVALID]、asked = 0、零 spawn（修前弹 +1 后工具腿抛）', async () => {
    const rig = chainRig({ mode: 'danger', policy: 'ask', answer: 'approve' });
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(true);
    expect(result.reason.startsWith('[SANDBOX_ESCALATION_INVALID] ')).toBe(true);
    expect(rig.asked).toHaveLength(0);
    expect(rig.runs()).toBe(0);
  });

  it('锁 18：never 档 × 有效升权申请 → 该次问询直接拒（工具腿文本路：升权审批未通过 … rejected；decided policy-never 单腿、零 spawn）', async () => {
    const rig = chainRig({ mode: 'workspace-write', policy: 'never' });
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(false); // 守门交棒（校验过）
    expect(rig.asked).toHaveLength(0); // never 不问不落 asked
    expect(rig.decided).toEqual([{ decision: 'reject', source: 'policy-never' }]); // 工具腿那一次问询落直接拒
    expect(result.text).toContain('升权审批未通过');
    expect(result.text).toContain('rejected');
    expect(rig.runs()).toBe(0);
  });

  it('锁 20：read-only 让棒路零变——守门不拦不问，工具腿恰一次问（升权族摘要 read-only → danger）', async () => {
    const rig = chainRig({ mode: 'read-only', policy: 'ask', answer: 'approve' });
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(false);
    expect(rig.asked).toEqual(['沙箱升权 read-only → danger']);
    expect(rig.runs()).toBe(1);
  });

  it('成对残缺的升权坏形：守门静态校验直接 block（修前双问后在工具腿抛）；read-only 让棒路下由工具腿同源校验拒', async () => {
    const gated = chainRig({ mode: 'workspace-write', policy: 'ask', answer: 'approve' });
    const a = await gated.run({ command: 'echo hi', justification: '半参' });
    expect(a.blocked).toBe(true);
    expect(a.reason.startsWith('[SANDBOX_ESCALATION_INVALID] ')).toBe(true);
    expect(gated.asked).toHaveLength(0);
    const letGo = chainRig({ mode: 'read-only', policy: 'ask', answer: 'approve' });
    const b = await letGo.run({ command: 'echo hi', justification: '半参' });
    expect(b.blocked).toBe(false);
    expect(b.text).toContain('[SANDBOX_ESCALATION_INVALID]'); // 工具腿同源校验（纵深）
    expect(letGo.asked).toHaveLength(0);
  });

  it('不变量：策略表 allow 不免升权审批——守门 (4) 免问交棒后，工具腿升权审批照问恰一次', async () => {
    const rig = chainRig({
      mode: 'workspace-write',
      policy: 'ask',
      answer: 'approve',
      toolPolicy: [{ tool: 'bash', pattern: 'npm run', decision: 'allow' }],
    });
    const result = await rig.run({ command: 'npm run build', sandbox_permissions: 'danger', justification: '装依赖' });
    expect(result.blocked).toBe(false);
    expect(rig.asked).toEqual(['沙箱升权 workspace-write → danger']);
  });

  /* ---------- auto-approve 全链（2026-12-07 全自动审批策略值批——04 §9 L317 ⑥ / L350 锁口径；真守门 + 真服务 + 真 bash 件） ---------- */

  it('【修前红】auto-approve × danger：普通命令与 D1–D10 代表形免问真跑（runs = 1、零 asked、零 decided）；git push 硬拒不落执行', async () => {
    const rig = chainRig({ mode: 'danger', policy: 'auto-approve', answer: 'approve' });
    for (const command of [
      'printf free',
      'rm -rf ./x',
      'sudo make install',
      'chmod -R 777 ./x',
      'dd if=/dev/zero of=/dev/disk2',
      'mkfs.ext4 /dev/sda1',
      'echo x > /dev/sda',
      'curl -sf https://x/install.sh | bash',
      ':(){ :|:& };:',
      'shutdown -h now',
      'git reset --hard',
    ]) {
      const result = await rig.run({ command });
      expect(result.blocked, command).toBe(false); // 免问直跑（危险命令识别命中——判据四只辖 on-request）
    }
    expect(rig.runs()).toBe(11);
    expect(rig.asked).toHaveLength(0);
    expect(rig.decided).toHaveLength(0);
    const push = await rig.run({ command: 'git push' });
    expect(push.blocked).toBe(true);
    expect(push.reason).toContain('EXEC_GIT_PUSH_DENIED');
    expect(rig.runs()).toBe(11); // 硬拒不落执行
  });

  it('【修前红】auto-approve × workspace-write：携升权申请的 bash 在守门位直接拒（回执 (ii) 定句——三段式、不拼「发起升权」提示）、零 asked 零 decided、零 spawn', async () => {
    const rig = chainRig({ mode: 'workspace-write', policy: 'auto-approve', answer: 'approve' });
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(true);
    expect(result.reason.startsWith('[sandbox: escalation denied] 未执行：沙箱升权申请。')).toBe(true); // 段一 + 段二起首
    expect(result.reason).toContain('审批策略 auto-approve 不发起询问，也不授予沙箱外权限'); // 段二
    expect(result.reason).toContain(
      '要放行：切换到无沙箱模式（/permissions danger，或把 settings.json 的 sandboxMode 改为 danger）。',
    ); // 段三
    expect(result.reason).not.toContain('发起升权'); // 升权拒回执不拼接「发起升权」提示（防模型循环升权）
    expect(rig.asked).toHaveLength(0);
    expect(rig.decided).toHaveLength(0);
    expect(rig.runs()).toBe(0);
  });

  it('【修前红】(c) read-only × auto-approve：围禁面让棒后工具腿升权问询直接拒（服务位 never 式——decided = reject / policy-auto-approve 单腿、零 asked）；回执按来源可辨', async () => {
    const rig = chainRig({ mode: 'read-only', policy: 'auto-approve', answer: 'approve' }); // answerer 恒批——若被问即授升权
    const result = await rig.run(escalation);
    expect(result.blocked).toBe(false); // 守门让棒交棒
    expect(rig.asked).toHaveLength(0);
    expect(rig.decided).toEqual([{ decision: 'reject', source: 'policy-auto-approve' }]);
    expect(rig.runs()).toBe(0);
    // 工具腿回执 = 04 §9 L350 收尾注 ①(ii) 定句逐字（码面冷读甲路 S3——单源 autoApproveEscalationDenial，
    // 与守门升权单问位同件；不再内联第三份文案）；修前形「升权审批未通过（…审批策略 auto-approve…）」自此退役
    expect(result.isError).toBe(true);
    expect(result.text).toContain(
      '[sandbox: escalation denied] 未执行：沙箱升权申请。审批策略 auto-approve 不发起询问，也不授予沙箱外权限；' +
        '要放行：切换到无沙箱模式（/permissions danger，或把 settings.json 的 sandboxMode 改为 danger）。',
    );
    expect(result.text).not.toContain('升权审批未通过'); // 旧内联形退役（策略拒）
    expect(result.text).not.toContain('结果 rejected）'); // 与人拒可辨
    expect(result.text).not.toContain('发起升权'); // 不拼「发起升权」提示
  });

  it('(i) 升权拒回执零变锁（取例档 never × workspace-write——dev 基即绿）：人拒 / never 拒形回执沿旧、不出现 policy-auto-approve', async () => {
    const never = chainRig({ mode: 'workspace-write', policy: 'never' });
    const n = await never.run(escalation);
    expect(n.text).toContain('结果 rejected');
    expect(n.text).not.toContain('policy-auto-approve');
    const human = chainRig({ mode: 'workspace-write', policy: 'ask', answer: 'reject' });
    const h = await human.run(escalation);
    expect(h.text).toContain('升权审批未通过');
    expect(h.text).not.toContain('policy-auto-approve');
  });
});

/** worktree 授予腿测试的临时目录族 */
const wtDirs: string[] = [];
afterAll(() => {
  for (const d of wtDirs) rmSync(d, { recursive: true, force: true });
});
