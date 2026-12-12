/**
 * Job 注册表机器（04 §10——ctx.jobs 的注册表面，①B 批升级为 Job 账本投影）。
 *
 * 持久真源：`job/start` / `job/end` 落 owner 会话日志（trigger 无会话日志载体不落）；
 * 本注册表维持进程内投影视图：状态机 running →（可选 stopping）→ 唯一终态 completed/killed/failed；
 * first-wins：首个终态落定即封（durable 与内存共享同一 first-wins 锁），后续结算静默弃；
 * 运行期任何 settle / recordEnd 路径严禁写 lost（lost 仅允许由重启恢复对账合成）；
 * done promise 永不 reject；终态条目保序保留帽 256 FIFO（进程内投影有界）。
 */
import {
  BaseError,
  type JobEndEventData,
  type JobEntry,
  type JobKind,
  type JobSettledEvent,
  type JobTerminal,
} from '../../src/contracts/index.js';

/** 终态条目保序保留帽（04 §10——进程内投影面 FIFO 截断） */
export const JOB_RETENTION_CAP = 256;

/** 起跑排干屏障超时常量（04 §10 ①B 批——内部常量，不设环境变量） */
export const JOB_START_DRAIN_TIMEOUT_MS = 5_000;

/** 结算 / 退出排干超时常量（04 §10 ①B 批——内部常量，不设环境变量） */
export const JOB_END_DRAIN_TIMEOUT_MS = 5_000;

/**
 * 宿主席归属标记（五役 d3-1）：宿主直调 registerKind = 宿主位归属；
 * bindForPlugin fork 绑定面注入插件 id 为生态归属。
 */
export const JOB_KIND_HOST_OWNER = 'HOST';

/** registerKind def 形 */
export interface JobKindDef {
  /** per-kind 并行帽（与构造期 options.parallelLimits 同表并入） */
  readonly parallelLimits?: number;
}

/** parallelLimits 值域校验单点（非负有限数，违例拒 JOB_DEF_INVALID） */
function assertParallelLimit(value: number, source: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new BaseError(
      'JOB_DEF_INVALID',
      `parallelLimits 值域违例拒（${source} = ${String(value)}）——须非负有限数（03 §2.2 第九面六役 CL-C ③；02 §5.3）`,
    );
  }
}

/** 运行期终态三值守卫：严禁运行期写入对账专用值 lost */
function assertRuntimeTerminalStatus(status: string): asserts status is JobTerminal['status'] {
  if (status !== 'completed' && status !== 'failed' && status !== 'killed') {
    throw new Error(`运行期严禁写入非三态终值「${status}」（lost 仅允许由重启恢复核对合成）`);
  }
}

/** job_settled 活体通知注入位（装配根接 context 总线——词汇预注册归装配） */
export type JobSettledEmitter = (event: JobSettledEvent) => Promise<void> | void;

/** 排干屏障三态结果（精确区分成功 / 超时降级 / 写入异常，避免把异常误报为超时） */
export type JobLedgerDrainResult = 'ok' | 'timeout' | 'failed';

/**
 * Job 账本持久化适配面（①B 批——组合根经闭包注入，保持 subagent 席零 persist/conversation 边）：
 * - owner 为会话 id 形（subagent 父会话 / issue 绑定会话）走本面落 `job/start` 与 `job/end`；
 * - owner 为插件 id 形（trigger）hasLedger 返 false，维持进程内自铸 jobId。
 */
export interface JobLedgerAdapter {
  /** 判别该 (kind, owner) 是否具备会话日志载体 */
  hasLedger(kind: JobKind, owner: string): boolean;
  /**
   * 同步向 owner 会话日志追加 `job/start`，返回 `job-<seq>` 形式 jobId。
   * 载体不可用时必须抛出 `BaseError('JOB_LEDGER_UNAVAILABLE', ...)`（fail-closed 拒起跑）。
   */
  appendStart(input: {
    readonly kind: JobKind;
    readonly name: string;
    readonly owner: string;
    readonly startedAt: number;
  }): string;
  /**
   * 排干 owner 会话日志（有界 timeoutMs）：返回 `'ok'` / `'timeout'` / `'failed'`（亦兼容旧布尔返回 true/false）。
   * 超时与排干异常均降级返回，绝不抛 JOB_LEDGER_UNAVAILABLE。
   */
  drainOwner(owner: string, timeoutMs: number): Promise<JobLedgerDrainResult | boolean>;
  /**
   * 同步向 owner 会话日志追加 `job/end`（仅运行期三态，严禁写 lost）。
   */
  appendEnd(owner: string, data: JobEndEventData): void;
}

/** Job 注册表构造选项 */
export interface JobRegistryOptions {
  /** 时钟（epoch ms——缺省 Date.now；测试可注固定钟） */
  readonly now?: () => number;
  /** Job 并行帽（按 kind 分帽） */
  readonly parallelLimits?: Partial<Record<JobKind, number>>;
  /** job_settled 活体通知发射位（缺省零动作——纯逻辑腿无总线） */
  readonly emit?: JobSettledEmitter;
  /** Job 账本持久适配面（①B 批——组合根注入；缺省为纯内存测试形） */
  readonly ledger?: JobLedgerAdapter;
  /** warn 面（缺省 console.warn） */
  readonly warn?: (message: string) => void;
}

/** 终态落账附加元（子会话对账锚等） */
export interface JobEndRecordOptions {
  readonly childSessionId?: string;
}

/** 在飞 Job 句柄（起跑屏障 / 延后会话绑定 / durable 终态 / settle / stop 操作面 + done 等待面） */
export interface JobHandle {
  /** 条目快照（状态随生命周期演进；终态后不可变） */
  readonly entry: JobEntry;
  /** 终值等待（永不 reject——04 §10） */
  readonly done: Promise<JobTerminal>;
  /** 协作停止请求（running → stopping；已终态零动作） */
  stop(): void;
  /**
   * 延后绑定真实 owner 会话为账本载体（①B 批——供 issue 预占位合成键在 headless 会话就绪后落 job/start，
   * 后续 settle / closeOwner 自动向该会话落 job/end；已绑定或无账本适配器时幂等无动作）。
   */
  attachOwnerSession?(sessionId: string): void;
  /**
   * 起跑排干屏障等待（①B 拍①）：有账本载体时返回 Promise（5s 超时记 warn 降级放行，绝不抛错）；
   * 无账本载体时返回 undefined（零微任务开销，保持同步 fast-path）。
   */
  waitStartDrain?(): Promise<void> | undefined;
  /**
   * 写 `job/end` 持久账（①B 拍②第一步，first-wins 单点）：
   * 首个调用锁定终态并同步落 `job/end` 返回 true；已被抢先封口则静默弃返回 false。
   * 运行期严禁传入 `lost`。
   */
  recordEnd?(terminal: Omit<JobTerminal, 'at'>, opts?: JobEndRecordOptions): boolean;
  /**
   * 排干 `job/end` 落盘屏障（①B 拍②第二步，5s 有界）：按时落盘返 true，超时或异常降级返 false。
   */
  drainEnd?(): Promise<boolean>;
  /**
   * 结算（first-wins 内存 finalize）：若尚未调用 recordEnd 则同步补落 `job/end`，
   * 随后以首胜终态改条目、移保留列、resolve done、发射 job_settled；后续调用静默弃。
   */
  settle(terminal: Omit<JobTerminal, 'at'>, opts?: JobEndRecordOptions): boolean;
}

/** Job 注册表（ctx.jobs 服务面本体） */
export interface JobRegistry {
  /** 登记种类型（装载期调用——subagent/issue 各消费件自登） */
  registerKind(kind: JobKind, def?: JobKindDef): void;
  /** 种类是否已登记（装配断言/诊断面） */
  hasKind(kind: JobKind): boolean;
  /** 注册在飞 Job（并行帽按 kind 计在飞数；owner 围栏由收口面执法） */
  register(input: { kind: JobKind; name: string; owner: string; onStop?: () => void }): JobHandle;
  /** 按 owner 收口在飞 Job（会话关闭——打断/杀并落 killed；返回收口条目） */
  closeOwner(owner: string): Promise<readonly JobEntry[]>;
  /** 条目总览（在飞 + 保留终态，注册序；终态帽 256 FIFO） */
  list(): readonly JobEntry[];
  /** 在飞（running/stopping）清单（finish gate 核对面） */
  running(): readonly JobEntry[];
  /** 单条目查（在飞与保留均查；跨会话同号 job-<seq> 形下传 owner 精确消歧） */
  get(id: string, owner?: string): JobEntry | undefined;
  /**
   * 重试计数递增（仅 running 可更；跨会话同号 job-<seq> 形下传 owner 精确消歧）。
   */
  bumpRetry(id: string, owner?: string): boolean;
}

/**
 * 插件可见 jobs 窄面（除名 closeOwner / bindForPlugin，get 按绑定 pluginId 隔离防跨会话同号越界）。
 */
export interface JobsPluginFace {
  /** 登记种类型（fork 绑定携本插件 id 入 kind 归属记录——starter 谱系闸判籍面；exec 子进程治理不走 Job 表、无自有 kind——六役勘正笔） */
  registerKind(kind: JobKind, def?: JobKindDef): void;
  /** 种类是否已登记（装配断言/诊断面） */
  hasKind(kind: JobKind): boolean;
  /** kind 归属查询（谱系执法读面）：宿主直调 = 宿主席、fork 绑定 = 插件 id；未登记 undefined */
  ownerOfKind(kind: JobKind): string | undefined;
  /**
   * 注册在飞 Job 得句柄（并行帽按 kind 计在飞数）。input.owner 参数保留在
   * 签名里但语义 = 宿主绑定闭包固化注入——自报值不采信（六役 CL-C ②）。
   */
  register(input: {
    kind: JobKind;
    name: string;
    owner: string;
    /** 协作中止路由（04 §10 定形：stop 置 stopping 后调用——路由到该 Job 托管 run 的中止真源；异常 warn 隔离） */
    onStop?: () => void;
  }): JobHandle;
  /** 条目总览（在飞 + 保留终态，注册序；终态帽 256 FIFO） */
  list(): readonly JobEntry[];
  /** 在飞（running/stopping）清单（finish gate 对账①核对面） */
  running(): readonly JobEntry[];
  /** 单条目查（在飞与保留均查——结算对账面，按绑定插件归属隔离防跨会话同号越界） */
  get(id: string): JobEntry | undefined;
}

/** 谱系执法扩展面（createJobRegistry 产物独有） */
export interface KindOwningJobRegistry extends JobRegistry {
  ownerOfKind(kind: JobKind): string | undefined;
  bindForPlugin(pluginId: string): JobsPluginFace;
}

/** 机器内部条目（句柄的私产——外部只见快照） */
interface LiveJob {
  entry: JobEntry;
  resolveDone: (terminal: JobTerminal) => void;
  onStop?: () => void;
  /** 该条目是否已绑定会话日志账本载体 */
  hasLedger: boolean;
  /** 账本载体归属会话 id（默认同 entry.owner；issue 延后绑定时为真实 headless sessionId） */
  ledgerOwner: string;
  /** 账本载体中的 jobId（默认同 entry.id；issue 延后绑定时为 headless 日志 seq 形 job-<seq>） */
  ledgerJobId: string;
  /** 首胜持久终态锁（recordEnd 一次写入不可变，保证 durable 与内存终态一致） */
  recordedEnd?: {
    readonly terminal: JobTerminal;
    readonly childSessionId?: string;
  };
  /** 起跑排干屏障单飞句柄（仅 hasLedger === true 时按需创建） */
  startDrainPromise?: Promise<void>;
}

/**
 * 建 Job 注册表（产物 = 谱系执法扩展面 KindOwningJobRegistry）。
 * 并发语义：单进程 JS 单线执行保证 register / recordEnd / settle / closeOwner 检查-落定原子；
 * 账本落账通过可选 JobLedgerAdapter 同步写入 owner 会话日志并走有界排干屏障。
 */
export function createJobRegistry(options: JobRegistryOptions = {}): KindOwningJobRegistry {
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const ledger = options.ledger;
  const kindOwners = new Map<JobKind, string>();
  const kindLimits = new Map<JobKind, number>();
  if (options.parallelLimits !== undefined) {
    for (const kind of Object.keys(options.parallelLimits) as JobKind[]) {
      const limit = options.parallelLimits[kind];
      if (limit !== undefined) {
        assertParallelLimit(limit, `options.parallelLimits[${kind}]`);
        kindLimits.set(kind, limit);
      }
    }
  }
  /** 构造在飞表复合键（05 §1.1：jobId = job-<seq> 跨会话可同号，复合键彻底防跨会话撞键覆写） */
  const liveKey = (owner: string, id: string): string => `${owner}\0${id}`;
  const live = new Map<string, LiveJob>();
  const settledHistory: JobEntry[] = [];
  let idSeq = 0;

  const registerKindOwned = (owner: string, kind: JobKind, def?: JobKindDef): void => {
    if (def?.parallelLimits !== undefined) assertParallelLimit(def.parallelLimits, `def[${kind}]`);
    const existing = kindOwners.get(kind);
    if (existing === undefined) {
      kindOwners.set(kind, owner);
    } else if (existing !== owner) {
      warn(`Job kind「${kind}」已归属 ${existing}——${owner} 重登不夺籍（首登者定籍，03 §2.2 五役执法补笔）`);
      return;
    }
    if (def?.parallelLimits !== undefined) kindLimits.set(kind, def.parallelLimits);
  };

  const countRunning = (kind: JobKind): number => {
    let n = 0;
    for (const job of live.values()) if (job.entry.kind === kind) n += 1;
    return n;
  };

  /**
   * 写 `job/end` 持久账（first-wins 单点）：
   * 首个胜出者锁定 `job.recordedEnd` 并同步落 `job/end`；后续任何结算或 closeOwner 竞速静默弃。
   */
  const recordEndInternal = (job: LiveJob, terminal: Omit<JobTerminal, 'at'>, opts?: JobEndRecordOptions): boolean => {
    assertRuntimeTerminalStatus(terminal.status);
    if (job.recordedEnd !== undefined) {
      warn(
        `Job ${job.entry.id} 已锁定终态 ${job.recordedEnd.terminal.status}——后续结算 ${terminal.status} 静默弃（first-wins）`,
      );
      return false;
    }
    const full: JobTerminal = { ...terminal, at: now() };
    const childSessionId =
      opts?.childSessionId !== undefined && opts.childSessionId !== '' ? opts.childSessionId : undefined;
    job.recordedEnd = { terminal: full, ...(childSessionId !== undefined ? { childSessionId } : {}) };
    if (job.hasLedger && ledger !== undefined) {
      const endData: JobEndEventData = {
        jobId: job.ledgerJobId,
        status: full.status,
        at: full.at,
        ...(full.detail !== undefined && full.detail !== '' ? { detail: full.detail } : {}),
        ...(job.entry.retry !== undefined && job.entry.retry > 0 ? { retry: job.entry.retry } : {}),
        ...(childSessionId !== undefined ? { childSessionId } : {}),
      };
      try {
        ledger.appendEnd(job.ledgerOwner, endData);
      } catch (err) {
        warn(
          `Job ${job.ledgerJobId} 终态账本落账失败（不反卷收口，由重启核对兜底）：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return true;
  };

  /** 排干 owner 日志（带三态精确告警，绝不抛出、绝不把异常误报为超时） */
  const drainOwnerSafe = async (
    owner: string,
    jobId: string,
    phase: 'start' | 'end',
    timeoutMs: number,
  ): Promise<boolean> => {
    if (ledger === undefined) return true;
    const label = phase === 'start' ? '起跑' : '结算';
    try {
      const res = await ledger.drainOwner(owner, timeoutMs);
      if (res === true || res === 'ok') return true;
      if (res === false || res === 'timeout') {
        warn(`Job ${jobId} ${label}账本排干超时（${timeoutMs}ms，降级继续并后台补排干）`);
        return false;
      }
      warn(`Job ${jobId} ${label}账本排干失败（降级继续，由重启核对兜底）`);
      return false;
    } catch (err) {
      warn(`Job ${jobId} ${label}账本排干异常（降级继续）：${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  };

  /** 落内存终态（first-wins 单点）：以 recordedEnd 为真值更新快照、resolve done、移保留列、发射通知 */
  const finalize = (job: LiveJob, terminal: Omit<JobTerminal, 'at'>, opts?: JobEndRecordOptions): boolean => {
    assertRuntimeTerminalStatus(terminal.status);
    if (job.entry.terminal !== undefined) {
      warn(`Job ${job.entry.id} 已终态 ${job.entry.terminal.status}——后续结算 ${terminal.status} 静默弃（first-wins）`);
      return false;
    }
    if (job.recordedEnd === undefined) {
      recordEndInternal(job, terminal, opts);
    }
    const full = job.recordedEnd!.terminal;
    job.entry = { ...job.entry, status: full.status, terminal: full };
    live.delete(liveKey(job.entry.owner, job.entry.id));
    settledHistory.push(job.entry);
    if (settledHistory.length > JOB_RETENTION_CAP) settledHistory.shift();
    job.resolveDone(full);
    void Promise.resolve(options.emit?.({ entry: job.entry })).catch(() => undefined);
    return true;
  };

  const stopInternal = (job: LiveJob): void => {
    if (job.entry.status !== 'running') return;
    job.entry = { ...job.entry, status: 'stopping' };
    if (job.onStop !== undefined) {
      try {
        job.onStop();
      } catch (err) {
        warn(
          `Job ${job.entry.id} 协作中止路由抛错（已置 stopping 继续收口）：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  };

  const registry: KindOwningJobRegistry = {
    registerKind(kind, def) {
      registerKindOwned(JOB_KIND_HOST_OWNER, kind, def);
    },
    hasKind(kind) {
      return kindOwners.has(kind);
    },
    ownerOfKind(kind) {
      return kindOwners.get(kind);
    },
    bindForPlugin(pluginId) {
      return {
        registerKind: (kind, def) => registerKindOwned(pluginId, kind, def),
        hasKind: (kind) => kindOwners.has(kind),
        ownerOfKind: (kind) => kindOwners.get(kind),
        register: (input) => registry.register({ ...input, owner: pluginId }),
        list: () => registry.list(),
        running: () => registry.running(),
        // 与 register 强制绑定 pluginId 对称，防止跨会话同号 job-1 越界读取他会话条目
        get: (id) => registry.get(id, pluginId),
      };
    },
    register(input) {
      if (!kindOwners.has(input.kind)) {
        throw new BaseError(
          'JOB_KIND_UNKNOWN',
          `Job kind「${input.kind}」未登记——装载期先 registerKind（词汇注册表纪律）`,
        );
      }
      const limit = kindLimits.get(input.kind);
      if (limit !== undefined && countRunning(input.kind) >= limit) {
        throw new BaseError(
          'JOB_LIMIT_REACHED',
          `Job kind「${input.kind}」运行中的作业数已达并行上限 ${limit}——拒新注册（04 §10 注册表面口）`,
        );
      }
      const startedAt = now();
      const useLedger = ledger !== undefined && ledger.hasLedger(input.kind, input.owner);
      let id: string;
      if (useLedger) {
        // ①B 拍①：同步 append job/start；载体不可用 fail-closed 抛 JOB_LEDGER_UNAVAILABLE（不入 live、不占名额）
        try {
          id = ledger.appendStart({ kind: input.kind, name: input.name, owner: input.owner, startedAt });
        } catch (err) {
          if (err instanceof BaseError && err.code === 'JOB_LEDGER_UNAVAILABLE') throw err;
          throw new BaseError(
            'JOB_LEDGER_UNAVAILABLE',
            `后台任务起跑账本写入失败（owner ${input.owner}）：${err instanceof Error ? err.message : String(err)}`,
          );
        }
      } else {
        id = `job-${++idSeq}`;
      }
      const entry: JobEntry = {
        id,
        name: input.name,
        kind: input.kind,
        owner: input.owner,
        status: 'running',
        startedAt,
      };
      let resolveDone!: (terminal: JobTerminal) => void;
      const done = new Promise<JobTerminal>((resolve) => {
        resolveDone = resolve;
      });
      const job: LiveJob = {
        entry,
        resolveDone,
        hasLedger: useLedger,
        ledgerOwner: input.owner,
        ledgerJobId: id,
        ...(input.onStop !== undefined ? { onStop: input.onStop } : {}),
      };
      live.set(liveKey(input.owner, id), job);

      const ensureStartDrain = (): Promise<void> | undefined => {
        if (!job.hasLedger || ledger === undefined) return undefined;
        if (job.startDrainPromise === undefined) {
          job.startDrainPromise = drainOwnerSafe(
            job.ledgerOwner,
            job.ledgerJobId,
            'start',
            JOB_START_DRAIN_TIMEOUT_MS,
          ).then(() => undefined);
        }
        return job.startDrainPromise;
      };
      if (useLedger) {
        void ensureStartDrain();
      }

      return {
        get entry() {
          return job.entry;
        },
        done,
        stop() {
          stopInternal(job);
        },
        attachOwnerSession(sessionId: string) {
          if (job.hasLedger || job.recordedEnd !== undefined || ledger === undefined) return;
          if (!ledger.hasLedger(job.entry.kind, sessionId)) return;
          try {
            const ledgerJobId = ledger.appendStart({
              kind: job.entry.kind,
              name: job.entry.name,
              owner: sessionId,
              startedAt: job.entry.startedAt,
            });
            job.hasLedger = true;
            job.ledgerOwner = sessionId;
            job.ledgerJobId = ledgerJobId;
            void ensureStartDrain();
          } catch (err) {
            warn(
              `Job ${job.entry.id} 延后绑定账本会话 ${sessionId} 失败（维持内存态继续）：${err instanceof Error ? err.message : String(err)}`,
            );
          }
        },
        waitStartDrain() {
          return ensureStartDrain();
        },
        recordEnd(terminal, opts) {
          return recordEndInternal(job, terminal, opts);
        },
        drainEnd() {
          if (!job.hasLedger || ledger === undefined) return Promise.resolve(true);
          return drainOwnerSafe(job.ledgerOwner, job.ledgerJobId, 'end', JOB_END_DRAIN_TIMEOUT_MS);
        },
        settle(terminal, opts) {
          return finalize(job, terminal, opts);
        },
      };
    },
    async closeOwner(owner) {
      const owned = [...live.values()].filter((job) => job.entry.owner === owner || job.ledgerOwner === owner);
      const drainOwners = new Set<string>();
      for (const job of owned) {
        if (job.hasLedger) drainOwners.add(job.ledgerOwner);
        // 若 recordEnd 已锁定首胜终态（如 completed 正在排干/发通知），不再重复触发 onStop
        if (job.recordedEnd === undefined) {
          stopInternal(job);
        }
        finalize(job, { status: 'killed', detail: `归属围栏收口（owner ${owner}）` });
      }
      if (ledger !== undefined) {
        for (const ledgerOwner of drainOwners) {
          await drainOwnerSafe(ledgerOwner, `closeOwner:${ledgerOwner}`, 'end', JOB_END_DRAIN_TIMEOUT_MS);
        }
      }
      return owned.map((job) => job.entry);
    },
    list() {
      return [...[...live.values()].map((job) => job.entry), ...settledHistory];
    },
    running() {
      return [...live.values()]
        .filter((job) => job.entry.status === 'running' || job.entry.status === 'stopping')
        .map((job) => job.entry);
    },
    get(id, owner) {
      if (owner !== undefined) {
        const hit = live.get(liveKey(owner, id))?.entry;
        if (hit !== undefined) return hit;
        for (let i = settledHistory.length - 1; i >= 0; i -= 1) {
          const item = settledHistory[i]!;
          if (item.id === id && item.owner === owner) return item;
        }
        return undefined;
      }
      for (const job of live.values()) {
        if (job.entry.id === id) return job.entry;
      }
      for (let i = settledHistory.length - 1; i >= 0; i -= 1) {
        const item = settledHistory[i]!;
        if (item.id === id) return item;
      }
      return undefined;
    },
    bumpRetry(id, owner) {
      let job: LiveJob | undefined;
      if (owner !== undefined) {
        job = live.get(liveKey(owner, id));
      } else {
        for (const candidate of live.values()) {
          if (candidate.entry.id === id) {
            job = candidate;
            break;
          }
        }
      }
      if (job === undefined || job.entry.status !== 'running') return false;
      job.entry = { ...job.entry, retry: (job.entry.retry ?? 0) + 1 };
      return true;
    },
  };
  return registry;
}
