/**
 * spawn 管道真身（04 §11 六条款的执行体：失败二分/进程组树杀/超时归因/
 * 输出保尾/env 白名单/子进程登记）。
 *
 * 编排单入口 run()：空 argv 与预中止两防御 → spawn（detached 独立进程组）
 * → 登记入册 → 三源竞速（自然退出/超时/打断——先到者落归因即封，其余源
 * 结算即摘监听）→ close 结算保尾产出。spawn 'error'（进程从未存在）走
 * BaseError EXEC_SPAWN_FAILED 抛出面——与 exitCode ≠ 0（执行阶段失败，正常
 * 结算进 result）构成失败二分。
 *
 * 树杀纪律：超时/打断即进程组树杀（SIGKILL 直杀不递进 TERM——预算已燃尽，
 * 可捕获信号的优雅退出窗会拉长超时尾；组杀失败〔组不在〕降杀进程本体）；
 * 自然退出腿（close 到达）同杀组——主进程已退而组内残留孙进程 = 脱管泄漏，
 * 只清组内残留、不改写已封归因（04 §8 2026-09-14 第四役定形）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BaseError } from '../../src/contracts/index.js';
import { createLogger } from '../../src/context/index.js';
import type { Logger } from '../../src/context/index.js';
import { buildChildEnv } from './env.js';
import { createProcessRegistry, type RegistryOptions } from './registry.js';
import { OutputTail } from './tail.js';
import type {
  ExecResult,
  ExecOutcome,
  InteractiveChild,
  InteractiveExit,
  InteractiveSpawnRequest,
  SpawnPipeline,
  SpawnRequest,
} from './types.js';

/** 管道构造依赖（全可注入——测试零真终端/真时钟依赖） */
export interface SpawnPipelineOptions extends RegistryOptions {
  /** 宿主环境拷贝源（env 白名单消费；缺省 process.env） */
  readonly hostEnv?: NodeJS.ProcessEnv;
  /**
   * close 宽限毫秒（挖掘 21 轮件4）：超时/打断树杀后等 close 事件（stdio 全
   * 闭）的短宽限——宽限尽 force-resolve（归因已封、保尾终值、登记簿出册）。
   * 防逃组孙进程（detached 自成组、继承管道写端）持写端存活致 close 永不
   * 到达、run() 悬挂。缺省 2000ms。
   */
  readonly closeGraceMs?: number;
  /**
   * 凭证引用形展开器（03 §10.9 注入腿——c-4）：set 面值 `@credentials:<name>`
   * 在 spawn 时刻经本器展开为明文（唯一执法点 = buildChildEnv；真身 =
   * credentials 件 createEnvRefResolver）。缺席 = 引用形 fail-loud 拒
   * （席位缺席律——core:credentials 未装载/禁用）。
   */
  readonly resolveEnvRef?: (name: string) => string;
}

/** run() 内部依赖束（工厂闭包传形——不进公共面） */
interface RunDeps {
  readonly logger: Logger;
  readonly now: () => number;
  readonly hostEnv: NodeJS.ProcessEnv;
  readonly hostPid: number;
  readonly registry: ReturnType<typeof createProcessRegistry>;
  readonly resolveEnvRef: ((name: string) => string) | undefined;
  readonly closeGraceMs: number;
}

/**
 * onData 抽头调用（04 §8 流式活预览批①三律之异常律）：抽头异常管道侧单点
 * 吞掉降 debug 日志——呈现面故障不炸执行（保尾账本与结算产物不受影响）。
 */
function tapOutput(
  onData: ((stream: 'stdout' | 'stderr', chunk: Uint8Array) => void) | undefined,
  stream: 'stdout' | 'stderr',
  chunk: Buffer,
  logger: Logger,
): void {
  if (onData === undefined) return;
  try {
    onData(stream, chunk);
  } catch (error) {
    logger.debug('onData 抽头异常已吞（呈现面故障不炸执行）', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * 建 spawn 管道（登记簿随建——宿主启动期孤儿清扫消费 pipeline.registry）。
 */
export function createSpawnPipeline(options: SpawnPipelineOptions = {}): SpawnPipeline {
  const logger = options.logger ?? createLogger('exec');
  const now = options.now ?? Date.now;
  const hostEnv = options.hostEnv ?? process.env;
  const hostPid = options.hostPid ?? process.pid;
  const registry = createProcessRegistry(options);
  const deps: RunDeps = {
    logger,
    now,
    hostEnv,
    hostPid,
    registry,
    resolveEnvRef: options.resolveEnvRef,
    closeGraceMs: options.closeGraceMs ?? 2_000,
  };
  return {
    registry,
    run: (request) => runSpawn(request, deps),
    spawnInteractive: (request) => spawnInteractiveChild(request, deps),
  };
}

/**
 * 长存活双工子进程真身（三桥 stdio 桥——MCP/LSP 的 spawn 面）。
 *
 * 与 run 的分野：run 跑完即结算（三源竞速 + 保尾产出）；本面桥侧独占
 * stdin/stdout 双工（协议帧往返）、进程退出经 onExit 一次送达（close 语义
 * ——stdio 全闭；spawn 'error'〔进程从未存在〕折 spawnError 位送达，失败
 * 二分信息不丢）。同律不变项：detached 独立进程组（树杀组锚）、env 白名单
 * deny-by-default、登记簿同册（spawn 入册 / close 出册——幂等闸防 error 与
 * close 双计双删）。
 */
function spawnInteractiveChild(request: InteractiveSpawnRequest, deps: RunDeps): InteractiveChild {
  const argv0 = request.argv[0];
  if (argv0 === undefined || argv0 === '') {
    throw new BaseError('EXEC_SPAWN_FAILED', 'argv 为空——无可执行（spawn 阶段失败前置防御）');
  }
  const child = spawn(argv0, request.argv.slice(1), {
    cwd: request.cwd,
    // 独立进程组（posix）——树杀的组锚；win32 语义为 CREATE_NEW_PROCESS_GROUP
    detached: true,
    // 三桥双工面：stdin 必须管道（协议帧写出）；run 管道的 'ignore' 缺省不适用
    stdio: ['pipe', 'pipe', 'pipe'],
    // 引用形展开唯一执法点（注入腿 c-4——两入口同点汇入）
    env: buildChildEnv(request.env, deps.hostEnv, deps.resolveEnvRef),
  });
  if (child.pid !== undefined) {
    deps.registry.add({
      pid: child.pid,
      argv: request.argv,
      owner: request.owner,
      hostPid: deps.hostPid,
      startedAt: deps.now(),
    });
  }

  // 退出一次结算（error/close 竞速同封——先到者送达，迟到源 no-op）
  let exited = false;
  let lastInfo: InteractiveExit | undefined;
  const exitCallbacks: ((info: InteractiveExit) => void)[] = [];
  const finish = (info: InteractiveExit): void => {
    if (exited) return;
    exited = true;
    lastInfo = info;
    if (child.pid !== undefined) deps.registry.remove(child.pid);
    for (const cb of [...exitCallbacks]) cb(info);
  };
  // 失败二分前者：error 事件 = spawn 阶段失败（进程从未存在——ENOENT/EACCES）；
  // 结算后的迟到 error（stdio EPIPE 类）不改写已封事实
  child.on('error', (error) => finish({ code: null, spawnError: error }));
  // close（非 exit）——stdio 全闭才是协议桥的终点事件
  child.on('close', (code) => finish({ code }));
  // stdio 流 error 兜底监听（挖掘 21 轮件3）：child.on('error') 只收 spawn
  // 失败（进程从未存在）；stdio 流自身的 error 事件（主形 stdin EPIPE——对端
  // 退出后残余写缓冲继续 flush）是流对象事件，无监听即 uncaughtException 崩
  // 宿主（crash 编舞 exit(1) 连杀在飞会话——MCP/LSP server 退出竞窗内写大
  // 帧必踩）。对端已退后的管道错是预期 down 信号：降 debug 观测非异常
  child.stdin.on('error', (e) => deps.logger.debug('stdin 写失败（对端已退）', { error: e.message }));
  child.stdout?.on('error', (e) => deps.logger.debug('stdout 读失败（对端已退）', { error: e.message }));
  child.stderr?.on('error', (e) => deps.logger.debug('stderr 读失败（对端已退）', { error: e.message }));

  return {
    pid: child.pid,
    argv: request.argv,
    // stdio 三管道位已定形——此处恒非 null（类型面收窄）
    stdin: child.stdin as NonNullable<typeof child.stdin>,
    stdout: child.stdout as NonNullable<typeof child.stdout>,
    stderr: child.stderr as NonNullable<typeof child.stderr>,
    onExit(callback) {
      // 已退出：即回调（迟到订阅不丢事件）；未退：入队
      if (exited) callback(lastInfo as InteractiveExit);
      else exitCallbacks.push(callback);
    },
    kill() {
      // 幂等（已退出 no-op）；树杀组锚 = pid（子未成组长降杀本体——killProcessTree 内处理）
      if (!exited && child.pid !== undefined) killProcessTree(child.pid, deps.logger);
    },
  };
}

/** 单次执行真身（run 入口的自由函数形——闭包依赖束显式传） */
async function runSpawn(request: SpawnRequest, deps: RunDeps): Promise<ExecResult> {
  const argv0 = request.argv[0];
  if (argv0 === undefined || argv0 === '') {
    throw new BaseError('EXEC_SPAWN_FAILED', 'argv 为空——无可执行（spawn 阶段失败前置防御）');
  }
  // 预中止请求：不造进程直接结算（打断先到——竞速的时序前移态）
  if (request.signal?.aborted) {
    return {
      outcome: 'abort',
      exitCode: null,
      stdout: '',
      stderr: '',
      truncated: false,
      bytes: 0,
      durationMs: 0,
    };
  }
  const start = deps.now();
  const child = spawn(argv0, request.argv.slice(1), {
    cwd: request.cwd,
    // 独立进程组（posix）——树杀的组锚；win32 语义为 CREATE_NEW_PROCESS_GROUP
    detached: true,
    // 04 §8 无 stdin：bash 工具面不喂输入；后续桥件自定 stdio 时不走本管道缺省
    stdio: ['ignore', 'pipe', 'pipe'],
    // 引用形展开唯一执法点（注入腿 c-4——两入口同点汇入）
    env: buildChildEnv(request.env, deps.hostEnv, deps.resolveEnvRef),
  });
  if (child.pid !== undefined) {
    deps.registry.add({
      pid: child.pid,
      argv: request.argv,
      owner: request.owner ?? 'exec',
      hostPid: deps.hostPid,
      startedAt: deps.now(),
    });
  }
  return await new Promise<ExecResult>((resolve, reject) => {
    const tail = new OutputTail();
    let settled = false;
    let outcome: ExecOutcome = 'exit';
    let timer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;

    // 摘源（先到者结算即封后，其余源到达即摘——timer 清除 + abort 摘监听）
    const detachSources = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (onAbort !== undefined && request.signal !== undefined) {
        request.signal.removeEventListener('abort', onAbort);
        onAbort = undefined;
      }
    };
    const settle = (o: ExecOutcome): void => {
      if (settled) return;
      settled = true;
      outcome = o;
      detachSources();
      // 超时/打断即树杀（close 随后到达完成结算——归因已封不改写）
      if (o !== 'exit' && child.pid !== undefined) {
        killProcessTree(child.pid, deps.logger);
        // close 宽限 force-resolve（挖掘 21 轮件4）：树杀后 close（stdio 全闭）
        // 通常随即到达；但逃组孙进程（detached 自成组、继承管道写端）不受组
        // 杀、持写端存活则 close 永不到达——run() Promise 悬挂连带登记簿残留。
        // 起短宽限，宽限尽 force-resolve（归因已封、保尾终值、出册）；close
        // 迟到再 resolve 是 Promise 天然 no-op，迟到路径的 detachSources 也会
        // 清掉本宽限 timer（timer 变量复用——先到者生效）
        timer = setTimeout(() => {
          if (child.pid !== undefined) deps.registry.remove(child.pid);
          const finished = tail.finish();
          resolve({
            outcome,
            exitCode: null,
            ...finished,
            // 到达序合流单流（R117——与 finish 同一账本两投影）
            mergedOutput: tail.finishMerged().merged,
            durationMs: deps.now() - start,
          });
        }, deps.closeGraceMs);
      }
    };

    // data 双喂：保尾账本 + onData 只读抽头（04 §8 流式活预览批①——与保尾
    // 账本同喂点位、互不影响：抽头不进结算；抽头异常管道侧吞掉降 debug——
    // 呈现面故障不炸执行）
    child.stdout?.on('data', (chunk: Buffer) => {
      tail.append('stdout', chunk);
      tapOutput(request.onData, 'stdout', chunk, deps.logger);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      tail.append('stderr', chunk);
      tapOutput(request.onData, 'stderr', chunk, deps.logger);
    });

    // 失败二分前者：error 事件 = spawn 阶段失败（进程从未存在——ENOENT/EACCES）；
    // 结算后的迟到 error（stdio EPIPE 类）不改写已封归因
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      detachSources();
      if (child.pid !== undefined) deps.registry.remove(child.pid);
      reject(
        new BaseError('EXEC_SPAWN_FAILED', `spawn 失败（进程从未存在）：${request.argv.join(' ')}——${error.message}`, {
          cause: error,
        }),
      );
    });

    if (request.timeoutMs !== undefined && request.timeoutMs > 0) {
      timer = setTimeout(() => settle('timeout'), request.timeoutMs);
    }
    if (request.signal !== undefined) {
      onAbort = () => settle('abort');
      request.signal.addEventListener('abort', onAbort);
    }

    // close（非 exit）——stdio 全闭才是输出终值点；自然退出也经 settle 收编
    // （已封则 no-op，归因保留先到者）
    child.on('close', (code) => {
      settle('exit');
      detachSources();
      if (child.pid !== undefined) {
        deps.registry.remove(child.pid);
        // 自然退出腿同杀组（04 §8 2026-09-14 第四役定形）：close 到达即结算，
        // 主进程已退而组内残留孙进程 = 脱管泄漏（模型经管道遗留后台进程的第二
        // 路径——孙进程不持 stdio 管道时 close 不推迟，修前仅超时/打断腿杀组）。
        // 幂等安全：超时/打断腿已杀过组，再杀 ESRCH 静默；组已随主进程消亡同静默；
        // 已封归因（outcome）不因此改写
        killProcessTree(child.pid, deps.logger);
      }
      const finished = tail.finish();
      resolve({
        outcome,
        exitCode: outcome === 'exit' ? (code ?? child.exitCode ?? null) : null,
        ...finished,
        // 到达序合流单流（R117——与 finish 同一账本两投影）
        mergedOutput: tail.finishMerged().merged,
        durationMs: deps.now() - start,
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/* 平台真身（孤儿清扫 SweepDeps 与树杀的平台实现——装配/测试注入桩替身可测） */
/* ------------------------------------------------------------------ */

/**
 * 进程组树杀（04 §11）：posix 负 pid 组杀（SIGKILL 直杀——预算已燃尽不递进
 * TERM，可捕获信号会拉长超时尾）；组不在（子未成组长）降杀本体。win32 走
 * taskkill /T /F（树形递归强杀）。
 */
export function killProcessTree(pid: number, logger: Logger = createLogger('exec')): void {
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    killer.on('error', (error) => logger.warn('taskkill 树杀失败', { pid, error: error.message }));
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // 本体也已不在——树杀幂等语义，静默（close 随后到达）
    }
  }
}

/** pid 判活（posix 惯例 kill(pid, 0)；EPERM = 存在但非本主——仍算活） */
export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * 读进程命令行（pid 复用防线比对源）：linux 走 /proc/<pid>/cmdline（NUL 分隔
 * argv），其余平台走 ps -o command=（同步一次性——仅宿主启动期清扫用，不进
 * 热路径；argv 直传 + 2s 帽形见函数内注释）。读不到返回 null（清扫面视为
 * 不匹配跳过）。
 */
export function readCmdlineSync(pid: number): string | null {
  if (process.platform === 'linux') {
    try {
      const raw = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      return raw.split('\0').filter(Boolean).join(' ').trim();
    } catch {
      return null;
    }
  }
  try {
    // argv 直传形（60 轮件E③——03 §10.3 安全卫生条 2026-10-18 60 轮定形注帽
    // 族）：修前 execSync 模板串经 /bin/sh 壳层——插值位即壳层注入面（pid 数值
    // 形虽无现实注入载体，壳层中介结构性消除为正），且同步腿无帽（悬挂 ps 即
    // 同步冻结调用线程——tools/spawn-sync-cap.mjs 头注同律）。同源化
    // serve-daemon.ts 同查询既有 2s 帽 + SIGKILL 强杀（SIGTERM 可被僵死子进程
    // 忽略）。帽点/非零退/ps 缺席 → null（清扫面视为不匹配跳过——既有语义）。
    const out = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2_000,
      killSignal: 'SIGKILL',
    });
    if (out.status !== 0 || typeof out.stdout !== 'string') return null;
    return out.stdout.trim();
  } catch {
    return null;
  }
}
