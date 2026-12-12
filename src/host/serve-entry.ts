/**
 * host/serve-entry — serve 常驻宿主装配（批 13c；07 §5 serve 子命令 =
 * stdio JSONL 传输的缺省形态）。
 *
 * 装配序（批 19a-3 迁 assembly 公共段——与 TUI 同一合成代码路径）：--daemon
 * 诚实拒（HTTP 面归 core:sdk 件 13e，不可静默吞）→ assembleHostStack
 * （运行时→logger→共享根→conversation 栈→**插件装载**〔批 19a 起 core
 * 注册表 + enabled.yaml 读侧真跑——serve 无人值守主通道装载面与 TUI 同构，
 * :memory: 同构纪律的码面单源〕→ jobs/triggers/subagents 宿主侧服务面）→
 * 装配桥（把 ConversationStack 映射成 SdkWireDeps——05 §3.5 serve 外推三腿
 * 的桥接位）→ createSdkBackend → channels.addBackend（信封回流经
 * conversation-stack onEvent → emit 自动馈送——桥零订阅代码）→ stdio 传输环
 * + 心跳定时 → EOF/信号/过载三路收场。
 *
 * 传输环（03 §10.6 件身份条：stdio JSONL 归宿主 serve）：入站
 * splitWireLines 分帧 → decodeWireLine → core.handleRequest（坏行 warn 跳过
 * 不杀连接；受理段注册码 BaseError 按请求收容折 error 帧续答——66 轮件 D，
 * 非注册码异常维持崩溃编排 fail-loud）；出站 sink = stdout 直写，`write`
 * 返回 false 即背压（帧入线核有界队列），'drain' 事件 → core.drain()；
 * ENOBUFS/EAGAIN 族按瞬时拥塞退避重试（pi output-guard 三件套执法位——
 * 宿主 serve 即执法宿主），其余写错传输面坏死收场退 1。
 *
 * 旗标：--no-delta 作连接缺省 noDelta（07 §5——hello 显式携值胜出）；
 * --port 开统一 HTTP 面 TCP 人面（18a-3' 三入口咬合——stdio 线与 TCP 面
 * 并存双活；dump-config 同构诊断命令忽略该旗标不起监听维持）；--debug
 * logger 提级（env 已设时让位）。
 *
 * 退出码（07 §5 三态）：0 = EOF/信号优雅收场；1 = 组装失败 / 传输面坏死 /
 * 过载断连（SDK_OVERLOADED 已尽力直写后关传输——错误必及时非零退出）。
 *
 * 13c 边界注：serve status / serve stop 管理动词语义钉在 daemon 形态
 * （13e 随 HTTP 面落码）——13c 前台 stdio 形不装配两动词（dispatch 诚实
 * 退 1「尚未装配」）。routedChannel 由桥按受理时刻驱动 running 态推导
 * （03 §10.6 注记——观察非控制）；closed 档 v1 = 进程内 dismantle 态
 * （无用户面 close 动词，跨重启闭态承载随需再裁）。
 */
import type { Writable } from 'node:stream';
import { Readable } from 'node:stream';
import { stdin, stdout, stderr } from 'node:process';

import type { Provider } from '../llm/index.js';
import type { SandboxMode } from '../safety/index.js';
import { createSdkBackend, decodeWireLine, encodeWireLine, isSdkRequest, splitWireLines } from '../channels/index.js';
import { admitKeyFromStored } from '../channels/index.js';
import type {
  SdkCapabilities,
  SdkDurableEntry,
  SdkOutboundSink,
  SdkSessionState,
  SdkSubmitInput,
  SdkSubmitOutcome,
  SdkWireDeps,
  SdkWireFrame,
} from '../channels/index.js';
import { BaseError, type SessionEvent } from '../contracts/index.js';
import type { SubmitResult } from '../conversation/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import { sanitizeTitleText, sessionDisplayTitleOf } from '../persist/index.js';

import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import { admitPasteImages } from './attachment-intake.js';
import type { ServeFlags } from './cli.js';
import { startSchedulerClock } from './core-plugins.js';
import type { ConversationStack } from './conversation-stack.js';
import type { HostRuntime } from './runtime.js';
import { openWebuiFace } from './webui-bridge.js';
import type { WebuiMountKit, WebuiOpenInfo } from './webui-bridge.js';
import type { PluginRouteRegistry } from '../../plugins/sdk/index.js';

/** stdio 注入面（缺省 process stdin/stdout——测试以 PassThrough 驱动全环） */
export interface ServeIo {
  readonly input: Readable;
  readonly output: Writable;
}

/** serve 入口选项（main 分派接线 + 测试注入面——承 TuiEntryOptions 同族） */
export interface ServeEntryOptions {
  readonly flags: ServeFlags;
  /** 传输流对（缺省 process stdin/stdout） */
  readonly io?: ServeIo;
  /** 新会话工作区根锚点（缺省 process.cwd()——落库前经 canonicalWorkspaceRoot canonical 化〔CL-A2〕） */
  readonly cwd?: string;
  /** 数据目录（HostRuntimeOptions 透传；缺省 resolveDataDir()（env > 缺省两级）） */
  readonly dataDir?: string;
  /** :memory: 同构形态（诊断测试） */
  readonly memory?: boolean;
  /** 初始 provider 集（测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（组合根透传；缺省 BERRY_AGENT_MODEL 覆盖律） */
  readonly model?: string;
  /** 沙箱档位取值器（透传组合根） */
  readonly sandboxMode?: () => SandboxMode;
  /** env 面（缺省 process.env；测试隔离 BERRY_AGENT_MODEL） */
  readonly env?: Record<string, string | undefined>;
  /** 版本串（HostFace 物化位——批 19a-3 与 TUI 同源；缺席 = 裸 0.0.0-unknown） */
  readonly version?: string;
  /** 运行时组装后回调（main.ts attachRuntime——信号/崩溃编舞切运行时本体） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** 心跳节拍毫秒（线核静默判据与装配层定时共用——测试提速注入位；缺省 5000） */
  readonly heartbeatIntervalMs?: number;
  /** webui 开面回执（`--port` 在场时开面后回调——测试拿实配端口与 token） */
  readonly onWebuiOpen?: (info: WebuiOpenInfo) => void;
  /**
   * 逐条提交回执锚（03 §10.6 2026-12-03 挂账清零批乙——ACP 面消费；其余桥消费者缺省缺席零行为变）：
   * submitPrompt 发起 stack.submitText 时回调（携该条 messageId 与它的 run promise——种子件
   * 搭自己起的 run〔含并发帽排队等待〕、busy steer 件搭在飞 run、候跑件搭续跑链；`undefined` =
   * 提交前会话已收口）。宿主原样转发 SubmitResult 的 status——不另造归一词。
   */
  readonly onPromptSettled?: (info: PromptSettledInfo) => void;
}

/**
 * 逐条提交回执锚载荷（{@link ServeEntryOptions.onPromptSettled} / createServeBridge anchors 的
 * 共用形——acp-entry 的扇出位 fanOutPromptSettled 同型消费）：`run` = 该条 prompt 自己的 run
 * promise（driver.submit 原引用——装配层只另挂 .catch 走 notify 面、不换引用）；`undefined` =
 * 提交前会话已收口（stack.submitText 的未开会话位）。
 */
export interface PromptSettledInfo {
  readonly sessionId: string;
  readonly messageId: string;
  readonly run: Promise<SubmitResult> | undefined;
  /**
   * 同步预结算状态（03 §10.6 2026-12-04 彻底收官批乙②）：`interruptSession` 作废尚在
   * `queueMicrotask` 的在途提交时携 `'aborted'`，由 `fanOutPromptSettled` 同步扇出——
   * 消除跨连接 idle 微任务窗漏撤与「异步回执晚于 agent_end(aborted)」的竞态。
   */
  readonly preSettled?: 'aborted';
}

/**
 * 会话事件 → durable 平铺投影（双轨律重放段载体——type/seq/time/data 四字段
 * 原样平铺，词汇零二校验〔05 §3.5 第一腿〕）。
 */
function toDurableEntry(event: SessionEvent): SdkDurableEntry {
  return { type: event.type, seq: event.seq, time: event.time, data: event.data };
}

/** 装配桥注入面（SdkWireDeps 除 decideApproval/onSubscribed〔后端自持〕与 sink〔传输环自持〕） */
export type ServeBridgeDeps = Omit<SdkWireDeps, 'decideApproval' | 'onSubscribed' | 'sink'> & {
  /**
   * 按会话与幂等键撤回尚未进入模型的排队输入（03 §10.6 / 04 §4 2026-12-04 彻底收官批乙①）：
   * 先查本桥 `queueMicrotask` 在途提交表（命中即置作废并删键，微任务跳过 `stack.submitText`——
   * 零 durable 落账、零 run 起跑、不发回执），未命中再委派 `stack.withdrawQueuedPrompt`（覆盖
   * 驱动待发队列与 `waitingKicks` 并发帽等位台账）。不清线协议连接级 `known` 幂等账——调用方重发
   * 须换新 `messageId`（ACP 面每问自铸随机 UUID）。复用本桥的嵌入式宿主若需微任务窗撤回结算，
   * 须同时注入 `anchors.onPromptSettled` / `subscribePromptSettled`（否则 `interruptSession` 作废
   * 微任务后无回执送达）。返回 `true` 仅当确已撤出。
   */
  withdrawQueuedPrompt(sessionId: string, messageId: string): boolean;
};

/**
 * 装配桥：ConversationStack → SdkWireDeps 桥接（05 §3.5 serve 外推三腿的
 * 桥接位；导出面供 serve-entry 传输环消费与组装级测试直测）。
 *
 * 映射律（在册会话内存日志优先——write-behind 在飞事件的权威源；未开会话
 * 走库面纯读不 attach）：
 * - submitPrompt：sessionId 缺席 manager.create 新建（workspaceRoot 锚 cwd）、
 *   显式携带 manager.open 落驱动（幂等续接；missing/closed 已被线核先决门
 *   拦截）；routedChannel 按受理时刻 driver.running 推导（03 §10.6 注记）；
 *   归因 `channel:sdk` + messageId→dedupeKey 落账（05 §3.5 两词一字段两面）。
 *   登记键律（CL-A2）：workspaceRoot 同过 canonicalWorkspaceRoot（context
 *   单源——06 §3 canonical 解析律）落库。四桥（serve stdio / mcp / webui / daemon）
 *   全经本桥登记，canonical 化在此单源执法——查询侧（openStartupSession /
 *   scheduler-tick / sessions 命令族）已同键同律；raw cwd（symlink 别名、
 *   子目录启动等非 canonical 形）直落会致 store 精确串匹配 miss——续接
 *   miss 缺陷的修位。
 * - queryEntries：单页全窗（重放腿跟尽 nextCursor 义务由桥并页兑现——cursor
 *   形参 v1 无第二页可续）。
 * - highWaterOf：在册 = 内存日志长度；未开 = 行 lastSeq + 1（= 事件数 = 高水位）。
 */
export function createServeBridge(
  stack: ConversationStack,
  runtime: HostRuntime,
  anchors: {
    cwd: string;
    toolsOf?: () => readonly string[];
    webuiFace?: boolean;
    onPromptSettled?: (info: PromptSettledInfo) => void;
    /** 会话中断协同撤回钩（03 §10.6 2026-12-04 彻底收官批乙②——供 ACP 入口扇出全活体 face） */
    onSessionInterrupted?: (sessionId: string) => void;
    /** 桥侧可选诊断告警位（回调异常隔离留痕——缺席静默，绝不向外抛错） */
    warn?: (message: string) => void;
  },
): ServeBridgeDeps {
  const warnBridge = (message: string): void => {
    try {
      anchors.warn?.(message);
    } catch {
      // 诊断位自身异常不反噬主路径
    }
  };
  const emitPromptSettledSafe = (info: PromptSettledInfo): void => {
    if (anchors.onPromptSettled === undefined) return;
    try {
      anchors.onPromptSettled(info);
    } catch (err) {
      warnBridge(`提交回执锚回调异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const emitSessionInterruptedSafe = (sessionId: string): void => {
    if (anchors.onSessionInterrupted === undefined) return;
    try {
      anchors.onSessionInterrupted(sessionId);
    } catch (err) {
      warnBridge(`会话中断锚回调异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
    }
  };
  /**
   * 尚在 `queueMicrotask` 中等待调用 `stack.submitText` 的在途提交表（复合键 `${sessionId}\0${messageId}`）：
   * 正常微任务执行时按引用比对 `pendingMicrotasks.get(key) === entry` 删键（防长驻泄漏与同键重入误删）；
   * `withdrawQueuedPrompt` 或 `interruptSession` 命中即置 `entry.cancelled = true` 并删键。
   */
  const pendingMicrotasks = new Map<
    string,
    { readonly sessionId: string; readonly messageId: string; cancelled: boolean }
  >();
  const pendingKey = (sessionId: string, messageId: string): string => `${sessionId}\0${messageId}`;

  /** 会话日志权威读（在册走内存——含 write-behind 在飞；未开走库面纯读） */
  const logOf = (sessionId: string): readonly SessionEvent[] => {
    const driver = stack.driverOf(sessionId);
    if (driver !== undefined) return driver.session.events();
    return runtime.persistence.store.loadEvents(sessionId);
  };

  // 能力公告供源（B2——03 §10.6 hello 能力公告位）：models 取 llm 目录面
  // 现值、tools 取调用方 toolsOf 锚（boot 全局面——缺席诚实空〔快照语义：
  // core:mcp 异步发现在途本就允许滞后〕）、features 逐值判定式单源
  //（acp/mcp-server/images 安装级/栈级恒在 + webui 本进程面可开位）
  const capabilitiesOf = (): SdkCapabilities => ({
    models: stack.llm.listModels().map((model) => model.id),
    tools: anchors.toolsOf?.() ?? [],
    features: ['acp', 'mcp-server', 'images', ...(anchors.webuiFace === true ? ['webui'] : [])],
  });

  return {
    capabilitiesOf,
    submitPrompt: (input: SdkSubmitInput): SdkSubmitOutcome => {
      // —— 剪贴板附件受理链前置（03 §10.4 ② serve 线同批——webui-bridge 镜像
      // 受理序）：images 在场非空先过链逐件校验（能力门→数量帽→base64→字节帽
      // →魔数四族→MIME 核验→尺寸帽→内容寻址落盘）铸 image-ref 引用块族；
      // 拒 = AttachmentIntakeRejectionError 上抛（status 400——线核鸭定折
      // SDK_SUBMIT_REJECTED 错误帧）。链先于 manager.create：拒路径零副作用
      // 辖 durable 会话面。能力门查面：显式会话取其生效模型；缺席（新建形）
      // 取栈缺省模型——恰为新建会话将跑的模型
      const imageBlocks = admitPasteImages({
        sessionId: input.sessionId ?? '',
        images: input.images ?? [],
        store: stack.attachments,
        capability: {
          modelOf: (sessionId) => stack.sessionModelOf(sessionId),
          modelInfoOf: (modelId) => stack.llm.getModel(modelId),
        },
      });
      let sessionId = input.sessionId;
      if (sessionId === undefined) {
        // 登记键 canonical 化（CL-A2）：raw cwd 锚过 canonicalWorkspaceRoot
        // （context 单源）再落 sessions.workspace_root——查询侧同键同律，非
        // canonical 形（symlink 别名/子目录启动）不再裂键（探测按 cwd 进程内
        // 缓存——长驻 daemon 形零重复打 fs）
        sessionId = stack.manager.create({ workspaceRoot: canonicalWorkspaceRoot(anchors.cwd) }).sessionId;
      }
      // 显式会话可能仅库面在册——open 幂等落驱动（线核先决门已拦 missing/closed）
      const driver = stack.driverOf(sessionId) ?? stack.manager.open(sessionId).driver;
      // routedChannel 观察推导（03 §10.6 注记：受理时刻在飞 run → steer、否则
      // followUp——驱动侧单源路由的受理时刻投影，非控制位）
      const routedChannel = driver.running ? ('steer' as const) : ('followUp' as const);
      // 提交内容组装（webui-bridge 同式）：无图 = 原样 string（既有提交流零
      // 漂移）；有图 = 文本块先行（空文本不铸空块——image-only 合法形 03
      // §10.4 ②）+ image-ref 引用块随后（投影恒引用形——原始 base64 不落
      // durable）
      const submitContent: Parameters<ConversationStack['submitText']>[1] =
        imageBlocks.length === 0
          ? input.content
          : [...(input.content.length > 0 ? [{ type: 'text' as const, text: input.content }] : []), ...imageBlocks];
      // 起跑让位一拍（queueMicrotask）：线核在 submitPrompt 返回后才同步挂
      // 自动订阅——同步起跑会让 agent_start 先于订阅点入空（首帧丢）。让位
      // 一拍保证订阅点先落、直播自 agent_start 起。回执经信封回流；回执面
      // 错误经 submitText 内部 notify 收口（无未处理拒绝）
      const key = pendingKey(sessionId, input.messageId);
      const entry = { sessionId, messageId: input.messageId, cancelled: false };
      pendingMicrotasks.set(key, entry);
      queueMicrotask(() => {
        if (pendingMicrotasks.get(key) === entry) pendingMicrotasks.delete(key);
        if (entry.cancelled) return;
        const run = stack.submitText(sessionId, submitContent, {
          source: 'channel:sdk',
          dedupeKey: input.messageId,
        });
        // 逐条提交回执锚（2026-12-03 挂账清零批乙；2026-12-04 落码冷读 A-M2 补隔离防未捕获微任务异常）
        emitPromptSettledSafe({ sessionId, messageId: input.messageId, run });
      });
      return { sessionId, routedChannel };
    },
    withdrawQueuedPrompt: (sessionId: string, messageId: string): boolean => {
      const key = pendingKey(sessionId, messageId);
      const pending = pendingMicrotasks.get(key);
      if (pending !== undefined) {
        pending.cancelled = true;
        pendingMicrotasks.delete(key);
        return true;
      }
      return stack.withdrawQueuedPrompt(sessionId, messageId);
    },
    lookupDedupeKey: (sessionId: string, messageId: string): string | undefined => {
      // durable 档查重（05 §3.5 第二腿）：内容经 admitKeyFromStored 重建为
      // admit canonical 键（ref 形——03 §10.4 ① serve 线收口）——与线核
      // admitContentKey 受理键同源恒等，跨重启同键同文同图重发 = duplicate
      // 不误判 conflict（原始 base64 不落 durable，重建唯有 ref 形可同源）
      for (const event of logOf(sessionId)) {
        if (event.type !== 'user/message') continue;
        const data = event.data as { dedupeKey?: string; content?: unknown };
        if (data.dedupeKey !== messageId) continue;
        return admitKeyFromStored(data.content);
      }
      return undefined;
    },
    interruptSession: (sessionId: string): void => {
      // 严格四步序（03 §10.6 2026-12-04 彻底收官批乙②——落码冷读首轮 A-M1 / A-M2 清偿）：
      // (1) 先调 stack.interrupt：若同步抛错直接上抛不误删 pendingMicrotasks（杜绝永久悬挂），
      //     若测试桩同步递送 agent_end(aborted) 时 pendingMicrotasks 仍在册可命中；
      stack.interrupt(sessionId);
      // (2) 纯内存收集、置作废并删除同会话全部剩余 pendingMicrotasks（零 I/O）；
      const cancelledMessageIds: string[] = [];
      for (const [key, entry] of pendingMicrotasks) {
        if (entry.sessionId !== sessionId) continue;
        entry.cancelled = true;
        pendingMicrotasks.delete(key);
        cancelledMessageIds.push(entry.messageId);
      }
      // (3) 先广播 onSessionInterrupted（异常隔离）：令各活体 face 先完成 driver.queue 与
      //     waitingKicks 撤回再写出——杜绝先写微任务应答遇同步 EPIPE 退订后漏撤同面在队/等位件，
      //     且自然保持老排队件先于新微任务件的 FIFO 应答序；
      emitSessionInterruptedSafe(sessionId);
      // (4) 最后逐条同步扇出微任务作废的 aborted 预结算（逐条异常隔离，不阻断余下条目）
      for (const messageId of cancelledMessageIds) {
        emitPromptSettledSafe({ sessionId, messageId, run: undefined, preSettled: 'aborted' });
      }
    },
    queryEntries: (sessionId: string, since: number): { entries: SdkDurableEntry[] } => {
      const log = logOf(sessionId);
      // (since, 高水位) 窗口（高水位 = 日志长度 = 下一 seq——线核同式）
      return { entries: log.filter((e) => e.seq > since && e.seq < log.length).map(toDurableEntry) };
    },
    listSessions: () =>
      stack.manager.list().map((row) => ({
        id: row.id,
        // 标题净化（第五役 G6 存量行双保险）：写路物化已源头净化，此面兜旧码
        // 落库的脏值——先读路合并（05 §9 v13 分家③：显式题优先/首问快照兜底）
        // 再剥控制字节/逃逸序列外发 JSON 面（SDK 消费端可直印终端）；净化归空
        // （不可见形态）诚实退 null（03 §10.6 sessions 词面——无占位串语义含此形）
        title: (() => {
          const merged = sessionDisplayTitleOf(row);
          return merged === undefined ? null : sanitizeTitleText(merged) || null;
        })(),
        lastActivityAt: row.updatedAt,
      })),
    // B2 截断披露：total 独立单源（manager.countSessions）——webui-bridge 同批同款
    countSessions: (): number => stack.manager.countSessions(),
    highWaterOf: (sessionId: string): number | undefined => {
      const driver = stack.driverOf(sessionId);
      if (driver !== undefined) return driver.session.events().length;
      const row = runtime.persistence.store.getSessionRow(sessionId);
      // 未开 = 行 lastSeq + 1（= 事件数 = 高水位——挖掘 21 轮件1 勘正：lastSeq
      // 是既存末条 seq 非事件数，直返使 after=lastSeq 的完全追平客户端被判
      // beyond-high-water 误拒；cursor.ts 单源契约——高水位 = 下一将分配 seq）
      return row === undefined ? undefined : row.lastSeq + 1;
    },
    sessionStateOf: (sessionId: string): SdkSessionState => {
      // 活体腿委派 manager.isLive 单源化（07 §4.3 锚时效活集真源批）：与
      // ctx.ui 受理门同门真源（判据单源非判定域同一——两门对「未开库面在册」
      // 判定恒反：彼拒本放行续接）；closed 档 v1 = 进程内 dismantle 态钉位
      // 维持（在册已 dismantle 的终态停摆驱动仍报 closed）。
      if (stack.manager.isLive(sessionId)) return 'open';
      if (stack.driverOf(sessionId) !== undefined) return 'closed';
      // 库面在册 = 可续（prompt/订阅经 manager.open 落驱动——未开但行在库
      // 的可续腿不动；manager.open 复续重造活体是 SDK 续接主路径）
      return runtime.persistence.store.getSessionRow(sessionId) === undefined ? 'missing' : 'open';
    },
    retryProbeOf: (sessionId: string) => stack.driverOf(sessionId)?.retryState ?? null,
  };
}

/**
 * serve 主入口。阻塞至调用方收线（stdin EOF）/ 信号（经 main 编舞 →
 * runtime.shutdown → closer）/ 传输面坏死 / 过载断连；返回进程退出码。
 */
export async function runServeEntry(options: ServeEntryOptions): Promise<number> {
  // —— daemon 防御拒（13e-3 起 daemon 编舞归 main 分派层 → serve-daemon 件：
  // spawner spawn 自镜像 + HTTP 面常驻。本入口只承载 stdio 前台形态——直调
  // 传 daemon:true = 绕过分派层的编程误用，诚实拒不静默降级。占标记前拒——
  // 不留半开场）——
  if (options.flags.daemon) {
    stderr.write('--daemon 归 main 分派层（serve-daemon 编舞件）——serve-entry 只承载 stdio 前台形态\n');
    return 1;
  }

  // —— 装配公共段（批 19a-3 迁 assembly 件——与 TUI 同一合成代码路径：
  // 运行时→logger→共享根→栈→**插件装载**〔core 注册表 + enabled.yaml 真跑〕；
  // 单活跃机/开库/清单损坏失败档归一 {ok:false}——干净退出不写 crash.log）——
  const assembly = await assembleHostStack({
    runtime: {
      ...(options.dataDir !== undefined ? { dataDir: options.dataDir } : {}),
      ...(options.memory === true ? { memory: true } : {}),
    },
    noPlugins: false,
    debug: options.flags.debug,
    version: options.version ?? '0.0.0-unknown',
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.sandboxMode !== undefined ? { sandboxMode: options.sandboxMode } : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
  });
  if (!assembly.ok) {
    // 两档呈报：crashed = 意外异常（crash.log 已在装配件内写）；干净退出档
    // = 启动失败（单活跃机/开库/启用清单损坏——消息自带前缀）
    stderr.write(`${assembly.crashed ? `serve 运行失败：${assembly.message}` : assembly.message}\n`);
    return assembly.exitCode;
  }
  const { runtime, stack, logger, scope }: AssemblySuccess = assembly;
  // auto-approve 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：无人值守入口写 stderr 一行（stdout 纯净律；文案与 TUI 诊断行同源）
  if (assembly.approvalPolicyNotice !== undefined) stderr.write(`${assembly.approvalPolicyNotice}\n`);

  let exitCode = 0;
  try {
    // —— scheduler 挂钟起钟（批 20c——长驻形编舞）：stdio 前台长驻同 TUI 律
    // （件在场即起 + 停钟挂 closer——engine 真身定时器非 unref 不挂会拖活
    // 进程；件缺席 no-op）——
    startSchedulerClock(scope, runtime);

    // —— --port 统一 HTTP 面 TCP 人面（18a-3' 三入口咬合；03 §10.4 host
    // 接线）：stdio 线与 TCP 面并存双活——面承载 SPA + /api/* + /v1/* 三族
    // （bridge 同走 createServeBridge 零第二套映射）；披露两行走 stderr
    // （serve 前台披露通道）；closer 挂运行时退出序——EOF/信号/过载三路
    // 收场同享面收口（HTTP 面 closer 在 serve-backend 之前注册——drain 序
    // = 注册序 FIFO：网络面先关，stdio 线收口在后）。批 19e 件在场执法：sdk
    // 件缺席 = 面本体件禁用
    // 语义族——warn 一行不开面（daemon 形拒启退 2 同族，前台形降级——
    // stdio 传输本体不受累）；webui 件缺席 = 面开而 /api/* 404（mountKit
    // 缺席形——openWebuiFace 内分档披露）——
    if (options.flags.port !== undefined) {
      const sdkKit = scope.tryGet<{ readonly createFace: unknown; readonly pluginRoutes?: PluginRouteRegistry }>(
        'sdk-http-face',
      );
      if (sdkKit === undefined) {
        stderr.write('warn：Web 界面组件未安装——--port 不生效（不影响命令行传输本身）\n');
      } else {
        const mountKit = scope.tryGet<WebuiMountKit>('webui-face-mount');
        await openWebuiFace({
          stack,
          runtime,
          port: options.flags.port,
          // B-3（A-4/B2 收口）：toolsOf 同 stdio 线桥（serve-entry:378 同款锚）
          toolsOf: () => assembly.boot.tools.definitions().map((definition) => definition.name),
          // cwd 锚与 stdio 线同源（CL-A2——同进程两面〔stdio 线/webui 桥〕
          // **会话登记键**一致；缺省 process.cwd() 维持既有全局态缺省）。
          // 本键只锚会话登记——@ 补全列举锚不随本键、恒挂载缺省全局态
          // （两锚分立律，见 webui-bridge WebuiFaceMountOptions.cwd 注）
          cwd: options.cwd ?? process.cwd(),
          ...(mountKit !== undefined ? { mountKit } : {}),
          // U5-2：插件道路由受理器经 core:sdk kit 透传（snapshot/attachFace）
          ...(sdkKit.pluginRoutes !== undefined ? { pluginRoutes: sdkKit.pluginRoutes } : {}),
          ...(options.onWebuiOpen !== undefined ? { onOpen: options.onWebuiOpen } : {}),
        });
      }
    }

    const io = options.io ?? { input: stdin, output: stdout };
    const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 5_000;

    // —— 传输环状态（收场单次性由 settled 门保证）——
    let settled = false;
    let remainder = '';
    let resolveExit!: (code: number) => void;
    const exited = new Promise<number>((resolve) => {
      resolveExit = resolve;
    });

    // 出站 sink：stdout 直写，false = 背压（帧入线核有界队列待 drain）
    const sink: SdkOutboundSink = {
      write: (frame: SdkWireFrame) => {
        try {
          return io.output.write(encodeWireLine(frame));
        } catch {
          // 同步写异常（ENOBUFS 族）按背压处理——'error' 事件位统一退避重试
          return false;
        }
      },
    };

    // 桥（B2：toolsOf = boot 全局面工具名锚〔hello 能力公告快照源〕；
    // webuiFace = --port 可开位——统一 HTTP 面本进程在场判定的 serve 形）
    const bridge = createServeBridge(stack, runtime, {
      cwd: options.cwd ?? process.cwd(),
      toolsOf: () => assembly.boot.tools.definitions().map((definition) => definition.name),
      webuiFace: options.flags.port !== undefined,
    });
    const handle = createSdkBackend(
      { ...bridge, sink, onOverload: () => shutdown(1) }, // 过载直写后宿主关传输（错误档退 1）
      {
        heartbeatIntervalMs,
        initialConnectionNoDelta: options.flags.noDelta, // 07 §5 --no-delta 宿主立场缺省
      },
    );
    stack.channels.addBackend(handle.backend); // 信封回流自动馈送（conversation-stack onEvent → emit）

    // 心跳：装配层定时驱动（线核零自驱时钟——13b 纪律）；drain 同拍 belt
    //（'drain' 事件为主路，定时兜底防事件丢失挂队列）
    const heartbeatTimer = setInterval(() => {
      handle.core.heartbeatTick();
      handle.core.drain();
    }, heartbeatIntervalMs);

    // 收场序：清定时 → dispose（在飞 ask 收口 unavailable + core.close——
    // 2026-09-13 edf2e83 起 ask 收口语义分立：dispose 腿通道消失 = unavailable，
    // 用户主动打断走 abort 路的 cancel）→ runtime 六步
    // 退出序（幂等——EOF 路径与信号路径同享，closer 保证信号路径同样执行）；
    // 落盘失败折非零（05 §6.3#6「flush 失败 = 退出非零码」；十六役补扫 N3
    // ——③ flush / ⑥ close 吞错续行后由失败态观测位如实上报）
    const shutdown = (code: number): void => {
      if (settled) return;
      settled = true;
      clearInterval(heartbeatTimer);
      handle.dispose();
      void runtime
        .shutdown()
        .catch(() => {}) // 六步退出序内部已 fail-loud 记账——收场不二次抛
        .then(() => resolveExit(code === 0 && runtime.shutdownFlushFailure?.() !== undefined ? 1 : code));
    };
    runtime.registerCloser({ label: 'serve-backend', fn: () => shutdown(0) }); // 信号路径优雅档（settled 门幂等——过载/坏死路径自带 1 不被覆写）

    // —— 入站环：分帧 → 解码 → 线核受理 ——
    io.input.setEncoding?.('utf8');
    io.input.on('data', (chunk: string) => {
      if (settled) return;
      const split = splitWireLines(chunk, remainder);
      remainder = split.remainder;
      for (const line of split.lines) {
        if (settled) break; // 首行触发过载断连（onOverload → shutdown(1) 同步置 settled）后余行不再分派
        let decoded: unknown;
        try {
          decoded = decodeWireLine(line);
        } catch (err) {
          // 坏行不杀连接（fail-loud 诊断在 stderr——协议鲁棒位）
          logger.warn(`行解码失败跳过：${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
        if (!isSdkRequest(decoded)) {
          logger.warn('收到帧形行（服务端只受理请求行）——跳过');
          continue;
        }
        // —— 受理段注册码收容（03 §10.6 66 轮件 D 批注「stdio 面请求受理
        // 异常收容律——已识故障态按请求收容」）：handleRequest 经装配桥触达
        // 库面读——损坏会话日志的中段残卷在 loadEvents 抛注册码族 BaseError
        // （PERSIST_DATA_CORRUPT 宁拒勿删；hello/getEntries 重放腿与 prompt
        // 查重腿皆触达）。此类已识故障态按请求收容：折 error 帧直写（帧形 =
        // wire-core SdkErrorFrame；码直出 contracts 注册表——⑥ 单源律勿造
        // 新码），连接存活续答后续动词——与 HTTP 面逐请求收容（64 轮件 C
        // 面级兜底）对称，同故障两传输同结局；单会话日志损坏只拒该请求，
        // 不逃逸成 uncaughtException 击杀整宿主连坐其余健康会话与在飞连接
        //（「宁拒勿删请人工检视」意图 = 单会话响亮拒识非宿主自杀）。
        // logger.error 带栈保留 fail-loud 诊断面（收容非静默）；非注册码
        // 异常（真 bug 面）原样上抛维持崩溃编排 fail-loud——收容律辖已识
        // 故障态不辖未知 bug ——
        try {
          handle.core.handleRequest(decoded);
        } catch (err) {
          if (!(err instanceof BaseError)) throw err; // 未知 bug：不吞栈不折帧——崩溃编排腿
          logger.error(`请求受理注册码收容（连接存活续答）：${err.code} ${err.message}`, {
            code: err.code,
            stack: err.stack,
          });
          sink.write({
            kind: 'error',
            sessionId: 'sessionId' in decoded ? decoded.sessionId : undefined,
            code: err.code,
            message: err.message,
          });
          continue; // 续答本 chunk 后续行与后续请求
        }
      }
    });
    // EOF = 调用方收线——优雅收场；管道断裂同语义（无对端可写即服务终了）
    io.input.on('end', () => shutdown(0));
    io.input.on('close', () => shutdown(0));
    io.input.on('error', (err: Error) => {
      if (settled) return; // 收口后迟到的 stdin error 不再留痕（shutdown 幂等——本守卫只防重复日志）
      logger.warn(`stdin 异常：${err.message}`);
      shutdown(1);
    });

    // —— 出站背压恢复与传输面健康 ——
    io.output.on('drain', () => {
      if (!settled) handle.core.drain();
    });
    io.output.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      // ENOBUFS/EAGAIN 族 = 管道瞬时拥塞（pi output-guard 三件套执法位——
      // 宿主 serve 即执法宿主）：退避重试 drain；其余 = 传输面坏死收场退 1
      if (err.code === 'ENOBUFS' || err.code === 'EAGAIN') {
        setTimeout(() => {
          if (!settled) handle.core.drain();
        }, 50);
        return;
      }
      logger.warn(`stdout 异常：${err.message}`);
      shutdown(1);
    });

    exitCode = await exited;
  } catch (err) {
    runtime.writeCrashLog(err); // 崩溃取证先行（memory 形跳过——件内语义）
    stderr.write(`serve 运行失败：${err instanceof Error ? err.message : String(err)}\n`);
    exitCode = 1;
  }
  return exitCode;
}
