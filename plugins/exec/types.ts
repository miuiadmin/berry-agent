/**
 * exec 件公共类型（04 §11 spawn 管道 + 04 §8 bash 工具件）。
 *
 * 本件是 core:exec 插件的纯逻辑腿：spawn 管道（失败二分/进程组树杀/超时
 * 归因/保尾/env 白名单）+ 子进程登记簿 + bash 工具件工厂 + environment
 * 披露段的 git 摘要件。装载态集成（scope.provide('exec', …) 供给
 * conversation 的 ExecToolService 结构契约——见 conversation/types.ts，本件
 * 刻意不 import 对端：conversation 边表不可达 exec，契约单源在对端）归
 * 批 12 装载面后装配批。
 */
import type { Readable, Writable } from 'node:stream';

/** 输出保尾预算（04 §11：stdout/stderr 合计 60KiB 截尾保后半——尾部才有失败现场） */
export const OUTPUT_TAIL_BYTES = 60 * 1024;

/** bash 工具超时缺省与上限（04 §8：缺省 120s、上限 600s） */
export const BASH_TIMEOUT_DEFAULT_MS = 120_000;
export const BASH_TIMEOUT_MAX_MS = 600_000;

/**
 * 结算归因（04 §11 超时归因先到先得）：timeout / 打断（abort）/ 自然退出
 * （exit）三源竞速，先到者落归因即封——result 只带一个归因，不双报。
 */
export type ExecOutcome = 'exit' | 'timeout' | 'abort';

/** 子进程登记簿条目（04 §11：pid/命令/归属；hostPid 供孤儿清扫判活） */
export interface ProcessEntry {
  /** 子进程 pid */
  readonly pid: number;
  /** 完整 argv（登记即审计面——杀前验命令行的比对源） */
  readonly argv: readonly string[];
  /** 归属（工具调用 id / 桥名——「谁开的」） */
  readonly owner: string;
  /** 发起方（berry-agent 宿主进程）pid——孤儿清扫判活锚 */
  readonly hostPid: number;
  /** 发起时刻（epoch ms） */
  readonly startedAt: number;
}

/** env 白名单策略（04 §11 deny-by-default：默认零继承，声明式变更表） */
export interface EnvPolicy {
  /** allow 白名单——仅这些变量从宿主环境继承（缺省见 DEFAULT_ENV_ALLOW） */
  readonly allow?: readonly string[];
  /** deny 覆盖——deny 命中 allow/set 任一面即抛 EXEC_ENV_FORBIDDEN（拒静默继承） */
  readonly deny?: readonly string[];
  /**
   * 显式注入（内部调用方——桥接进程协议变量等；仍受 deny 封死）。值可为
   * 凭证引用形 `@credentials:<name>`（03 §10.9 注入腿——宿主 spawn 时刻单点
   * 展开，明文只进子进程环境；消费面 v1 = MCP/LSP server config env）
   */
  readonly set?: Readonly<Record<string, string>>;
}

/** spawn 请求（管道唯一入口形；bash 工具与后续桥件共用） */
export interface SpawnRequest {
  /** 完整 argv（含可执行；受沙箱时为 confine 产物） */
  readonly argv: readonly string[];
  /** 工作目录（缺省进程 cwd） */
  readonly cwd?: string;
  /** 超时预算 ms（缺省无超时——bash 工具面有缺省 120s；到点进程组树杀） */
  readonly timeoutMs?: number;
  /** 外部中止信号（协作面——三源竞速的打断源；结算即摘监听） */
  readonly signal?: AbortSignal;
  /** env 白名单策略（缺省 DEFAULT_ENV_ALLOW、零继承宿主其余变量） */
  readonly env?: EnvPolicy;
  /** 登记簿归属（缺省 'exec'；bash 工具传工具调用 id） */
  readonly owner?: string;
  /**
   * 只读输出抽头（04 §8 流式活预览批①）：stdout/stderr 每个 data 块随到随调
   * （到达序——与 OutputTail 保尾账本同喂点位、互不影响）。三律：不进结算
   * （保尾账本/结算产物不受抽头影响）/ 抽头异常管道侧吞掉降 debug 日志（呈现
   * 面故障不炸执行）/ 缺席无行为。只挂 run() 面（spawnInteractive 三桥面不接
   * ——桥侧输出流式挂真实需求再立题）。
   */
  readonly onData?: (stream: 'stdout' | 'stderr', chunk: Uint8Array) => void;
}

/** spawn 结算产物（失败二分：spawn 阶段失败走 BaseError 抛出，不走本形） */
export interface ExecResult {
  /** 结算归因（先到先得唯一值） */
  readonly outcome: ExecOutcome;
  /** 退出码（outcome ≠ 'exit' 时为 null——被杀无有意义的退出码） */
  readonly exitCode: number | null;
  /** stdout 保尾段（UTF-8 宽容解码——诊断面非数据面，见 tail.ts 注记） */
  readonly stdout: string;
  /** stderr 保尾段 */
  readonly stderr: string;
  /** 两流合计是否有丢弃（触 60KiB 帽） */
  readonly truncated: boolean;
  /** 两流合计实收字节数（含已丢弃——真实体量，超帽披露用） */
  readonly bytes: number;
  /** 存续时长 ms（结算时钟差） */
  readonly durationMs: number;
  /**
   * 到达序合流输出（R117——两流按到达序交织的单流文本；spawn 管道结算随
   * finishMerged 同产）。bash 工具面经 details.mergedOutput 上浮供 exec 输出窗
   * 消费（模型面 content 分节文本不动）；tail/spawn 单测桩可缺席（undefined =
   * 消费位回落分节文本）。
   */
  readonly mergedOutput?: string;
}

/**
 * 子进程登记簿面（04 §11：全部 spawn 子进程入册；写面容错——登记失败降
 * warn 不抛，登记丢失不损执行正确性）。
 */
export interface ProcessRegistry {
  /** 入册（spawn 成功后调用；内部容错） */
  add(entry: ProcessEntry): void;
  /** 出册（进程结算后调用；幂等） */
  remove(pid: number): void;
  /** 当前在册快照（孤儿清扫与诊断面消费） */
  list(): readonly ProcessEntry[];
}

/**
 * 登记簿面 + 回填腿（74 轮件1——回填零持久化专用扩展面）。
 * createProcessRegistry 实际返回形即此面（SpawnPipeline.registry 契约随之）。
 */
export interface RegistryWithBackfill extends ProcessRegistry {
  /**
   * 回填条目进内存账（零持久化）：孤儿清扫读到的残留册回填用——回填即
   * 持久化会以本进程（近乎空的）快照重写文件、误抹并发活实例的账本。
   */
  backfill(entry: ProcessEntry): void;
}

/* ------------------------------------------------------------------ */
/* 长存活双工子进程（三桥 stdio 面——MCP/LSP 桥的消费原语；04 §11 三桥   */
/* 挂点表「stdio 子进程 = spawn 管道 + 登记簿同册」的承载腿）            */
/* ------------------------------------------------------------------ */

/** 长存活交互 spawn 请求（run 跑完即结算；本面是协议桥的双工长存活形） */
export interface InteractiveSpawnRequest {
  /** 完整 argv（含可执行） */
  readonly argv: readonly string[];
  /** 工作目录（缺省进程 cwd） */
  readonly cwd?: string;
  /** env 白名单策略（缺省 DEFAULT_ENV_ALLOW、零继承宿主其余变量——同 run） */
  readonly env?: EnvPolicy;
  /** 登记簿归属（桥名如 `mcp:<server>` / `lsp:<server>`——「谁开的」审计面；必填） */
  readonly owner: string;
}

/** 长存活子进程退出信息（close 语义一次结算） */
export interface InteractiveExit {
  /** 退出码（null = 被杀——无有意义退出码） */
  readonly code: number | null;
  /** spawn 阶段失败（进程从未存在——ENOENT/EACCES；缺席 = 进程跑过后退出/被杀） */
  readonly spawnError?: Error;
}

/**
 * 长存活子进程句柄（协议桥消费面：stdin 写协议帧 / stdout 读协议帧 /
 * stderr 转 logger debug / onExit 收 crash 检测 / kill 兜底树杀）。
 * 超时与协议化关停归桥侧编舞（两钟接力、shutdown→exit 告别序）——本面只给
 * 原语；桥侧 kill() 即进程组树杀。
 */
export interface InteractiveChild {
  /** 子进程 pid（spawn error 前无 pid——本面不抛 spawn 失败，经 onExit 送达） */
  readonly pid: number | undefined;
  /** 完整 argv 回显（登记/诊断面） */
  readonly argv: readonly string[];
  /** 标准输入（协议帧写出面——桥侧独占写） */
  readonly stdin: Writable;
  /** 标准输出（协议帧读入面——桥侧独占读） */
  readonly stdout: Readable;
  /** 标准错误（日志面——桥侧转发 debug） */
  readonly stderr: Readable;
  /** 退出回调注册（一次性事件；已退出时注册即回调——迟到订阅不丢事件） */
  onExit(callback: (info: InteractiveExit) => void): void;
  /** 进程组树杀（SIGKILL 直杀同 run 管道；已退出 no-op——幂等） */
  kill(): void;
}

/** 孤儿清扫依赖面（判活/命令行读取/树杀——注入桩可测） */
export interface SweepDeps {
  /** pid 判活（posix 惯例 kill(pid, 0)） */
  readonly isAlive: (pid: number) => boolean;
  /** 读进程命令行（杀前验命令行——pid 复用防线；读不到返回 null 视为不匹配） */
  readonly readCmdline: (pid: number) => string | null;
  /** 进程组树杀（posix kill(-pgid)；win32 taskkill /T） */
  readonly killTree: (pid: number) => void;
}

/** spawn 管道面（bash 工具与后续 MCP/LSP/browser 三桥共用的执行真身） */
export interface SpawnPipeline {
  /** 唯一入口：spawn → 登记 → 三源竞速结算 → 保尾产出（04 §11 编排序全腿） */
  run(request: SpawnRequest): Promise<ExecResult>;
  /** 长存活双工子进程（三桥 stdio 桥——同册登记、同律 env 白名单与进程组） */
  spawnInteractive(request: InteractiveSpawnRequest): InteractiveChild;
  /** 子进程登记簿（宿主启动期孤儿清扫消费——含回填腿的实际面） */
  readonly registry: RegistryWithBackfill;
}
