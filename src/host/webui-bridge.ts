/**
 * host/webui-bridge — `--port` webui 统一 HTTP 面装配桥（批 12f-2c 落、
 * 18a-3' 三入口咬合归一定形；03 §10.4 host 接线义务：`--port <n>` 开面 +
 * token 一次性披露 + 生命周期收口）。18a-2' 起件零自持监听——路由经 sdk
 * HTTP 面承載（mountWebui 注册 face.register——面注册器直注）。
 *
 * **三入口两段形（18a-3' 兑现——12f-2c 期「过渡期桥自持面」挂账注销）**：
 * - mountWebuiOnFace：**共用挂载段**——桥真身映射 + 路由注册进任意 sdk 面 +
 *   channels backend 挂接（信封扇出与审批腿接线——12f-2c 期注记「addBackend
 *   归调用方」而调用方缺席 = TUI 形真缺陷〔SSE 死流〕，本段收编修前必红
 *   例锁死）+ detach 摘挂（幂等——closer 归调用方接线）；
 * - openWebuiFace：**前台自持面开面**（TUI / serve 前台 `--port` 形）——
 *   自起统一 HTTP 面 TCP 人面（恒回环；SPA + /api/* + /v1/* 三族同面；
 *   bridge 走 createServeBridge 零第二套映射）+ face.backend 挂通道核
 *   （SDK 线信封回流——12f-2c 同族姊妹位，第八轮深扫 C1 补挂）+ 披露
 *   两行 + closer 整体收口；daemon 常驻面 `--port` 侧不起本面——
 *   serve-daemon 件内组态人面监听后走共用挂载段（面归 daemon 单源）。
 *
 * 批 19e 件在场分档：openWebuiFace 挂载改经 mountKit（core:webui 件
 * provide 'webui-face-mount' 的 kit——入口装配根 tryGet 后注入）；kit
 * 缺席 = 件禁用/零装载——面仍开（/v1/* 程序调用族在场）而 /api/* 与
 * SPA 404，披露分档诚实不虚报（sdk/webui 两件禁用语义族——03 §10.4）。
 *
 * 职责（装配桥五面）：conversation 栈五动词 → WebuiDeps 三窄面映射（词面
 * 独立律的装配侧互证——compat 互证 18a-3' 两方向例锁死，见测试件）+
 * staticDir 探测（dist/plugins/webui 共生形；缺席诚实 API-only 不虚报）+ token
 * 一次性披露（stderr 缺省——「监听 ⇒ 鉴权」面本体保证恒在场，令牌只此
 * 一次显示；token 生成归面）+ backend 通道挂接（UiBackend 第四实装 claim
 * 桥——共用挂载段接线）+ stop 进运行时退出序 closer（注册序在
 * plugin-unload 之后、tui-backend 之前——网络面先关再出屏）。
 *
 * 桥映射注记：createSession 走 manager.create 零 I/O（行随首事件落库——
 * 浏览器会话无 cwd 锚，workspaceRoot 缺省全局态）；sessionStateOf 三档
 * 判据 = isOpen 内存册（open）∪ 持久 list（closed）∪ 余（missing）；
 * submitPrompt 受理门自带前置复检（挖掘 20 轮：先决门只保到判时——与受理
 * 之间有删除竞窗，isOpen 再判 + submitText 返 undefined 双锚
 * SESSION_NOT_FOUND fail-loud）；todoOf 无驱动回 undefined（服务端
 * `items ?? null` 诚实空）。completion 面 workspaceFiles 已接——TUI 同源 FileMentionSource
 * 经 channels 公开面（@ 文件段补全；锚 = 挂载 cwd 缺省全局态，canonical 化
 * .git 上溯同 TUI mention 源律）；workspaceSymbols 诚实缺席——全仓零实现
 * 零消费、无规范语义，非欠账，有真实需求先立题再接线。
 * exportMarkdown = renderSessionMarkdown 第三消费位（2026-09-17 TUI 余量
 * 收官批②——exportSource seam 注入双事实源 + 行面元数据，拼装真源本件
 * 单源；缺席 seam = 端点 501 诚实缺席）。
 * tiers = 会话档位面桥真身（2026-09-18 webui 档位面受理批——GET tiers
 * 现值/行集 + 两 PUT 走 conversation append 单源；行文案/回执与 TUI 装配
 * 面同源〔session-tier-copy〕；成功尾 setStatus 扇出 CR-TIER-3 两向对称）。
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASK_SETTLED_EVENT, FileMentionSource } from '../channels/index.js';
import type { AskSettledNotice } from '../channels/index.js';
import { BaseError, type SessionEvent } from '../contracts/index.js';
import type { TextContent, UserMessage } from '../contracts/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import {
  foldSessionSandboxMode,
  foldSessionThinkingLevel,
  foldTodoTable,
  setSessionMode,
  setSessionThinkingLevel,
  THINKING_LEVELS,
} from '../conversation/index.js';
import { sanitizeTitleText, sessionDisplayTitleOf } from '../persist/index.js';
import { SANDBOX_MODES } from '../safety/index.js';
import { createSdkHttpFace } from '../../plugins/sdk/index.js';
import type { SdkHttpFaceHandle } from '../../plugins/sdk/index.js';
import { WEBUI_DEFAULT_HOST, WEBUI_DEFAULT_PORT, mountWebui } from '../../plugins/webui/index.js';
import type { WebuiDeps, WebuiMountHandle } from '../../plugins/webui/index.js';

import type { ConversationStack } from './conversation-stack.js';
import { createServeBridge } from './serve-entry.js';
import { renderSessionJsonl, renderSessionMarkdown } from './session-export.js';
import type { SessionExportRowLike } from './session-export.js';
import {
  SANDBOX_MODE_DETAILS,
  THINKING_LEVEL_DETAILS,
  sandboxModeReceipt,
  thinkingLevelReceipt,
} from './session-tier-copy.js';
import type { HostRuntime } from './runtime.js';
import type { PluginRouteRegistry } from '../../plugins/sdk/index.js';
import { admitPasteImages } from './attachment-intake.js';

/** 开面选项（TUI 入口注入面——port 即 `--port` 旗标值） */
export interface WebuiBridgeOptions {
  /** 对话栈（桥真身的五动词源：manager/submitText/interrupt/projectionOf/driverOf） */
  readonly stack: ConversationStack;
  /** 宿主运行时（退出序 closer 注册位） */
  readonly runtime: HostRuntime;
  /** 监听端口（缺省 7860 恒回环——WEBUI_DEFAULT_PORT） */
  readonly port?: number;
  /** 静态面目录覆盖（测试注入；缺省探测 dist/plugins/webui——缺席 API-only） */
  readonly staticDir?: string;
  /**
   * 新会话工作区根锚点（缺省 process.cwd()）。CL-A2 补位：与 serve/mcp/
   * daemon 三入口的 cwd 注入面同形——测试可注入非 canonical 形锚（symlink
   * 别名等）；登记键 canonical 化在 createServeBridge 内单源执法（本件只
   * 透传 raw 锚，不自造 canonical 化）。注意本键**只锚会话登记键**——@
   * 补全列举锚不随本键、恒挂载缺省全局态（两锚分立律，见
   * WebuiFaceMountOptions.cwd 注；openWebuiFace 有意不向 mountKit.mountOnFace
   * 透传本键——分立律行为锁在测试件 CL-A2 describe）。
   */
  readonly cwd?: string;
  /** 开面披露行（缺省 stderr——token 一次性显示面） */
  readonly disclose?: (line: string) => void;
  /**
   * webui 挂载 kit（批 19e——core:webui 件在场性消费位：scope tryGet
   * 'webui-face-mount' 产物）。在场 = 件装载（路由挂载走件 kit）；
   * 缺席 = 件禁用/零装载——面仍开（/v1/* 在场）而 /api/* 与 SPA 404，
   * 披露分档诚实不虚报（两件禁用语义族——03 §10.4/07 §4.2）。
   */
  readonly mountKit?: WebuiMountKit;
  /**
   * 插件道路由受理器（U5-2——core:sdk 件 kit 透传位）：开面时 snapshot
   * 注入 routes 位（构造期 replay）+ start 后 attachFace（面开后受理走
   * face.register 晚注册位——/reload 换代重注册路）；stop 收口对称
   * detachFace。缺席 = 测试替身/诊断形（零插件道路由）。
   */
  readonly pluginRoutes?: PluginRouteRegistry;
  /**
   * 全局面工具名锚（B2——03 §10.6 hello 能力公告位）：本面 webuiFace 恒
   * true（面即统一 HTTP 面本体）；toolsOf 缺席 = tools 诚实空（快照语义
   * 允许滞后——调用方持 boot 者注入现值锚）。
   */
  readonly toolsOf?: () => readonly string[];
}

/**
 * webui 挂载 kit 形（core:webui 件 provide 'webui-face-mount' 的结构——
 * 与 CorePluginHostDeps.webuiFaceMount 同签名，装配闭包真身 =
 * mountWebuiOnFace；返回挂载产物全量——webui/deps 供 compat 互证面消费）。
 */
export interface WebuiMountKit {
  mountOnFace(face: SdkHttpFaceHandle, options?: { staticDir?: string }): WebuiFaceMount;
}

/** 开面回执（onWebuiOpen 结构化披露位——测试与 main 编舞消费） */
export interface WebuiOpenInfo {
  readonly host: string;
  readonly port: number;
  readonly token: string;
}

/** 装配桥产物（面 + webui mount 本体 + 桥真身——compat 互证面） */
export interface WebuiBridgeHandle {
  /** webui mount 本体（backend/detach——零监听零 start/stop；件缺席 = 面开而无挂载，undefined 诚实） */
  readonly webui: WebuiMountHandle | undefined;
  /** 承载面（sdk HTTP 面——token/start/stop 生命周期与 /v1 过渡端点） */
  readonly face: SdkHttpFaceHandle;
  /** 桥真身（三窄面——compat 互证的消费位；件缺席形 undefined） */
  readonly deps: WebuiDeps | undefined;
  /** 收口（幂等）：webui detach（在场时）+ 面 stop——closer 与测试直调共用 */
  stop(): Promise<void>;
}

/**
 * 前台自持面开面（async——监听绑定；TUI / serve 前台 `--port` 形）。
 * 开面即披露（token 只此一次）+ stop 挂退出序；开面失败（如端口占用
 * EADDRINUSE）时先摘挂载再抛——不留半挂 backend。
 */
export async function openWebuiFace(
  options: WebuiBridgeOptions & { readonly onOpen?: (info: WebuiOpenInfo) => void },
): Promise<WebuiBridgeHandle> {
  // 开面披露写位先取（挖掘 15 轮 ASM-2——warn 注入消费同位：SDK 面传输级
  // 诊断〔sock/tcp 异常、挂载警示〕不再生产静默，随开面披露道出走）
  const disclose = options.disclose ?? ((line) => process.stderr.write(`${line}\n`));
  const face = createSdkHttpFace({
    config: { tcp: { host: WEBUI_DEFAULT_HOST, port: options.port ?? WEBUI_DEFAULT_PORT } },
    // cwd 锚透传（CL-A2——缺省全局态 process.cwd 不变；raw 锚直传，canonical
    // 化归 createServeBridge 登记位单源，本面不自造第二套归一）；B2 能力
    // 公告：webuiFace 恒 true（面即统一 HTTP 面本体）+ toolsOf 锚透传
    bridge: createServeBridge(options.stack, options.runtime, {
      cwd: options.cwd ?? process.cwd(),
      webuiFace: true,
      ...(options.toolsOf !== undefined ? { toolsOf: options.toolsOf } : {}),
    }),
    // U5-2 构造期 replay：装载序已受理的插件道路由快照注入 routes 位
    // （受理与挂载两时点解耦——03 §10.6 时序缝定形）
    ...(options.pluginRoutes !== undefined ? { routes: options.pluginRoutes.snapshot() } : {}),
    // 传输级 warn 面（挖掘 15 轮 ASM-2——缺省静默在真开面装配位恒注入：
    // daemon 位同款 writeErr，两位词法锁在案）
    warn: (message) => disclose(message),
  });
  // 件在场分档（批 19e）：kit 在场 → 挂载走件 kit（真身 = 共用挂载段）；
  // 缺席 → 面开而无 webui 路由（/api/* 404——件禁用语义族，诚实披露）
  const mount =
    options.mountKit !== undefined
      ? options.mountKit.mountOnFace(
          face,
          options.staticDir !== undefined ? { staticDir: options.staticDir } : undefined,
        )
      : undefined;
  let info: Awaited<ReturnType<SdkHttpFaceHandle['start']>>;
  try {
    info = await face.start();
  } catch (err) {
    mount?.detach(); // 监听未成——backend 与路由不留半挂
    throw err;
  }
  const { host, port } = info.tcp[0]!;
  // U5-2 晚注册路挂接：此后受理（/reload 换代重注册）走 face.register——
  // 构造期已注入 snapshot，此处不重放（双注册 throw 防线）
  options.pluginRoutes?.attachFace(face);
  // 信封回流自动馈送（conversation-stack onEvent → emit）——12f-2c 同族
  // 姊妹位：daemon（serve-daemon）/mcp（mcp-entry）/stdio（serve-entry）三
  // 装配位均显式挂 face.backend，本面修前只经 mountKit 挂 webui.backend
  // （claim 桥）而 face.backend（SDK 线信封回流 + 审批腿）从未入通道核——
  // /v1/events 直播零帧、ask 不达、decide 恒 superseded（第八轮深扫 C1）
  options.stack.channels.addBackend(face.backend);
  const stop = async (): Promise<void> => {
    mount?.detach(); // 幂等（backend 摘除 + 全路由摘除 + 全流收口 + 审批清槽丢弃性）
    options.pluginRoutes?.detachFace(); // 受理账回 pending 态（活面解挂——收口对称）
    // face.backend 对称位自查：daemon 装配位收口同形——无 removeBackend 面，
    // face.stop → handle.dispose（core.close 后续全静默）幂等收口承载（通道
    // 核随 runtime 同寿，不摘 backend 无泄漏面）
    await face.stop(); // 幂等（全流收口 + 关监听）
  };
  if (mount !== undefined) {
    disclose(`Web 界面已开启：http://${host}:${port}/`);
  } else {
    disclose(
      `HTTP 服务已开启（webui 插件未安装——Web 界面与 /api/* 未提供，/v1/* 程序调用接口仍开放）：http://${host}:${port}/`,
    );
  }
  disclose(`访问令牌（仅此一次显示）：${face.token}`);
  options.onOpen?.({ host, port, token: face.token });
  options.runtime.registerCloser({ label: 'webui-server', fn: () => stop() });
  return { webui: mount?.webui, face, deps: mount?.deps, stop };
}

/** 面挂载选项（共用挂载段——daemon 常驻面走本段，不起前台自持面） */
export interface WebuiFaceMountOptions {
  /** 对话栈（桥真身五动词源 + channels backend 挂接位） */
  readonly stack: ConversationStack;
  /** 承载面（sdk HTTP 面——路由经 face.register 直注；daemon 形即 daemon face） */
  readonly face: SdkHttpFaceHandle;
  /** 静态面目录覆盖（测试注入；缺省探测 dist/plugins/webui——缺席 API-only） */
  readonly staticDir?: string;
  /**
   * @ 文件段补全锚（缺省 process.cwd()——与浏览器会话 workspaceRoot 缺省
   * 全局态同锚，本件头注既述）。canonical 化 .git 上溯取仓库根（TUI mention
   * 源同律）；测试注入隔离工作区形。注意与 WebuiBridgeOptions.cwd（CL-A2
   * 会话登记键锚）分立——两锚各自缺省全局态，互不串流。
   */
  readonly cwd?: string;
  /**
   * 会话导出源 seam（2026-09-17 TUI 余量收官批②——/export 端点拼装注入位）：
   * 装配根注入双事实源取值器 + 行面元数据读（assembly webuiFaceMount 闭包
   * 同构）；桥真身据此调 renderSessionMarkdown（拼装真源 host 单源——
   * 第三消费位）。缺席 = exportMarkdown 键不注入（端点 501 诚实缺席——
   * API-only 形，WebuiCompletionFace? 缺席诚实空同精神）。
   */
  readonly exportSource?: WebuiExportSource;
  /**
   * 最近回复取文 seam（挖掘 37 轮件 5——/copy SPA 复制径腿 1）：GET
   * last-response 端点的供文真身（末条带正文 assistant 正文——与 channels
   * 核 /copy 命令的 lastResponse 注入同源同形）。真身 = 装配根闭包
   * projectionWithSeqOf → lastResponseMarkdownOf（assembly webuiFaceMount
   * 同构）；缺席 = readFace 键不注入（端点 501 诚实缺席——exportSource
   * 同款注入形）。
   */
  readonly lastResponseSource?: (sessionId: string) => Promise<string | null>;
}

/**
 * 会话导出源 seam（rowOf/eventsOf 两闭包 + 可选测试钟——shape 与 TUI /export
 * 命令的 SessionExportCommandDeps 同族；装配根从 persistence 真源投影）。
 */
export interface WebuiExportSource {
  /** 行面元数据读（SessionExportRowLike 结构子集——文档头行面投影） */
  rowOf(sessionId: string): SessionExportRowLike | undefined;
  /** 事件双事实源取值器（驱动活体优先〔write-behind 未 flush 也在场〕→ 库行回退 loadSession；undefined = 会话不在场 → 端点 404） */
  eventsOf(sessionId: string): readonly SessionEvent[] | undefined;
  /** 时钟（缺省 Date.now——测试确定性注入位） */
  now?(): number;
}

/** 面挂载产物（共用挂载段——closer 接线归调用方） */
export interface WebuiFaceMount {
  /** webui mount 本体（backend/detach——零监听零 start/stop） */
  readonly webui: WebuiMountHandle;
  /** 桥真身（三窄面——compat 互证的消费位） */
  readonly deps: WebuiDeps;
  /** 摘挂（幂等）：channels 摘 backend + webui detach（全路由摘除+流收口+审批清槽） */
  detach(): void;
}

/**
 * 共用挂载段（18a-3' 三入口咬合真源）：桥真身映射 + webui 路由族注册进
 * 承载面 + channels backend 挂接。TUI/serve 前台经 openWebuiFace 间接受益；
 * daemon 常驻面直调本段（面归 daemon 单源，零第二套映射）。挂载即活——
 * 信封扇出（SSE display/session 族）与审批腿（claim 桥）由 backend 挂接
 * 接线；closer 注册与 token 披露归调用方按入口形各自编排。
 */
export function mountWebuiOnFace(options: WebuiFaceMountOptions): WebuiFaceMount {
  const deps = bridgeDeps(
    options.stack,
    options.staticDir,
    options.exportSource,
    options.cwd,
    options.lastResponseSource,
  );
  // 面注册器直注（WebuiRouteDescriptor → SdkRouteDescriptor 方向性结构兼容）
  const webui = mountWebui({ ...deps, register: options.face.register });
  // 通道挂接（UiBackend 第四实装 claim 桥）——12f-2c 期注记「addBackend 归
  // 调用方」而 TUI 调用方缺席 = SSE 死流真缺陷，本段收编（修前必红例锁死）
  options.stack.channels.addBackend(webui.backend);
  let detached = false;
  return {
    webui,
    deps,
    detach: () => {
      if (detached) return;
      detached = true;
      options.stack.channels.removeBackend(webui.backend.id); // 未注册位 no-op（件内幂等）
      webui.detach();
    },
  };
}

/**
 * durable 查重（serve 桥 lookupDedupeKey 同族判据——本桥局部复刻）：会话
 * 日志扫 user/message 的 data.dedupeKey，命中回原内容串（admit 同键异内容
 * 判定源）。在册驱动内存日志即权威源（含 write-behind 在飞）。驱动不恒
 * 在场：submit 端点先决门只保到判时，受理内前置复检后仍有残余微窗（挖掘
 * 20 轮）——驱动缺席回 undefined = 查重 miss 走受理原路（submitText 返
 * undefined 由受理尾双锚收口，非静默成功）。
 */
function lookupDedupeContent(stack: ConversationStack, sessionId: string, messageId: string): string | undefined {
  const events = stack.driverOf(sessionId)?.session.events();
  if (events === undefined) return undefined;
  for (const event of events) {
    if (event.type !== 'user/message') continue;
    const data = event.data as { dedupeKey?: string; content?: unknown };
    if (data.dedupeKey !== messageId) continue;
    return typeof data.content === 'string' ? data.content : (JSON.stringify(data.content) ?? '');
  }
  return undefined;
}

/**
 * 在飞幂等账帽（十六役补扫 N2）：在飞窗 admit 账条目总数上限——与 SDK 线
 * known 账同值（wire-core DEFAULT_ADMIT_ACCOUNT_CAP）；插满 FIFO 最旧让位
 * （连发 4096+ 幂等键不回失去重保护是可接受上界——重发窗是秒级，帽只防
 * 长寿桥实例内存无界增长）。
 */
const WEBUI_INFLIGHT_DEDUPE_CAP = 4_096;

/**
 * 桥真身：conversation 栈五动词 → WebuiDeps 三窄面（词面独立律——本侧
 * 只做映射不造新词；结构兼容由 face.register 直注与 e2e 双向互证）。
 */
function bridgeDeps(
  stack: ConversationStack,
  staticDirOverride?: string,
  exportSource?: WebuiExportSource,
  cwd?: string,
  lastResponseSource?: (sessionId: string) => Promise<string | null>,
): WebuiDeps {
  // @ 文件段补全源（挂载期单实例——锚随面恒定、源零状态；裸段走全库异步腿
  // （索引缓存归 sharedRepoFileIndex 单例，锚恒定 → per-root 缓存全程命中）、
  // 段导航形态同步毫秒级；TUI per-query 新铸是因其锚随聚焦会话变，此处锚恒定不必仿）
  const fileSource = new FileMentionSource({ basePath: canonicalWorkspaceRoot(cwd ?? process.cwd()) });
  // —— 在飞幂等账（十六役补扫 N2）——
  // durable 查重只覆盖已 append 的 user/message；busy/steer 窗口内消息先进
  // 驱动内存队列、在飞 run 消费时才落账——此窗内同 messageId 重发（HTTP 编程
  // 调用方 POST /api/sessions/:id/submit 的超时重试——05 §3.5「误判超时重试
  // 零副作用」契约的目标场景）会 miss durable 而双发入模型。受理即记本账；
  // durable 命中即淘汰（durable 是真相，本账只是其前置窗的缓存）；条目帽
  // FIFO 让位与 SDK 线 known 账同式（trimAdmitAccounts 同语义）。桥实例级
  // 生命周期（随 mountWebuiOnFace/openWebuiFace 铸）——非连接级（SPA 每次
  // submit 新铸 UUID，重试面是编程调用方，连接级账盖不住 HTTP 层重发）。
  const inflightDedupe = new Map<string, Map<string, string>>();
  const trimInflightDedupe = (): void => {
    let total = 0;
    for (const record of inflightDedupe.values()) total += record.size;
    for (const [ownerId, record] of inflightDedupe) {
      if (total <= WEBUI_INFLIGHT_DEDUPE_CAP) break;
      for (const key of record.keys()) {
        if (total <= WEBUI_INFLIGHT_DEDUPE_CAP) break;
        record.delete(key);
        total -= 1;
      }
      if (record.size === 0) inflightDedupe.delete(ownerId);
    }
  };
  return {
    sessions: {
      createSession: () => stack.manager.create().sessionId,
      listSessions: () =>
        stack.manager.list().map((row) => ({
          id: row.id,
          // 标题净化（第五役 G6 存量行双保险）：写路物化已源头净化，此面兜旧码
          // 落库的脏值——先读路合并（05 §9 v13 分家③：显式题优先/首问快照兜底）
          // 再剥控制字节/逃逸序列外发 webui JSON 面；净化归空（不可见形态）
          // 诚实退 null（不造占位串）
          title: (() => {
            const merged = sessionDisplayTitleOf(row);
            return merged === undefined ? null : sanitizeTitleText(merged) || null;
          })(),
          lastActivityAt: row.updatedAt,
        })),
      // B2 截断披露：清单默认 100 窗，total 独立单源（manager.countSessions）
      countSessions: () => stack.manager.countSessions(),
      sessionStateOf: (sessionId) => {
        if (stack.manager.isOpen(sessionId)) return 'open';
        // 持久册可见 = 已闭（open 态由内存册先判——零 I/O 承诺下新建未落库行
        // 也在内存册，不漏判）。点查经 manager.exists（records ∪ persistence
        // .hasSession WHERE id=?——56eb53e「listSessions 反查反模式族」清剿位：
        // 持久 list 默认 100 行截断窗外已闭会话会被误判 missing，/api 会话族
        // 六门连锁错档）
        return stack.manager.exists(sessionId) ? 'closed' : 'missing';
      },
      submitPrompt: (input) => {
        // —— 提交前置复检（挖掘 20 轮竞窗收口）：服务端先决门
        // （sessionStateOf）与本受理之间有删除竞窗（同会话 DELETE 并发先
        // 落——05 §2.5 编排与 submit 无跨请求互斥）。isOpen 再判失败 =
        // SESSION_NOT_FOUND fail-loud（setThinkingLevel 姊妹守卫同码同文；
        // server 窄 catch 折 404 not_found 与先决门同档）——前置在受理链
        // （admitPasteImages）之前：拒路径零附件落盘次生害
        if (!stack.manager.isOpen(input.sessionId)) {
          throw new BaseError('SESSION_NOT_FOUND', `会话已结束（${input.sessionId}）——请刷新页面或重新打开会话`);
        }
        // —— 剪贴板附件受理链前置（03 §10.4 ②）：images 在场非空先过链逐件
        // 校验（能力门→数量帽→base64→字节帽→魔数四族→MIME 核验→尺寸帽→
        // 内容寻址落盘）铸 image-ref 引用块族；拒 = 受理拒异常上抛（status
        // 400——件侧窄 catch 折 400 bad_request，零新注册码）。链先于幂等
        // admit：拒路径零副作用辖 durable 会话面；空数组/缺席早退零漂移。
        const imageBlocks = admitPasteImages({
          sessionId: input.sessionId,
          images: input.images ?? [],
          store: stack.attachments,
          capability: {
            modelOf: (sessionId) => stack.sessionModelOf(sessionId),
            modelInfoOf: (modelId) => stack.llm.getModel(modelId),
          },
        });
        // 提交内容组装：无图 = 原样 string（既有提交流零漂移）；有图 = 文本块
        // 先行（空文本不铸空块——image-only 合法形 03 §10.4 ②）+ 引用块随后
        const submitContent: UserMessage['content'] =
          imageBlocks.length === 0
            ? input.content
            : [
                ...(input.content.length > 0 ? [{ type: 'text', text: input.content } as TextContent] : []),
                ...imageBlocks,
              ];
        // admit 判据单源：块数组形走 JSON 序列化——与 durable 落账形同构
        // （lookupDedupeContent 非串腿同 JSON.stringify；同键同文同图幂等回执）
        const admitContent = typeof submitContent === 'string' ? submitContent : JSON.stringify(submitContent);
        // —— 幂等 admit（第六役转交 webui-face#2 + 8572ccd 拍板收敛落地 +
        // 十六役补扫 N2 两档化）：SPA 重试以同 messageId 再发 → durable
        // data.dedupeKey 同族查重（同键同内容幂等回执不重跑 / 同键异内容
        // fail-loud 拒收 SDK_MESSAGE_CONFLICT——判据族与 SDK 线 admit 同源，
        // HTTP 面经 server 件窄 catch 折 409）。durable miss 后在飞窗查本桥
        // 在飞账（busy/steer 队列窗：submit → 消费 append 前的重发 durable
        // 不可见——两档 admit 与 SDK 线 known/durable 同构）。
        // messageId 选填：缺席（undefined 透传——件侧不补生成）= 无幂等不落账
        // （SDK 线同律）；任何非空 messageId 都是客户端自选键——生成键形判别
        // （webui-N 旁路）已随收敛退役（24001ef 件侧删生成，本批桥侧删判别）。
        // ——
        const idempotent = input.messageId !== undefined;
        if (idempotent) {
          const known = lookupDedupeContent(stack, input.sessionId, input.messageId);
          if (known !== undefined) {
            // durable 已覆盖——在飞账淘汰（此后由 durable 档直查，账内旧键只
            // 白占帽位）
            inflightDedupe.get(input.sessionId)?.delete(input.messageId);
            if (known !== admitContent) {
              throw new BaseError(
                'SDK_MESSAGE_CONFLICT',
                `messageId=${input.messageId} 同键异内容（webui 幂等 admit 冲突档）`,
              );
            }
            return { sessionId: input.sessionId }; // 幂等重收执——回执即既存受理态，不重跑
          }
          const pending = inflightDedupe.get(input.sessionId)?.get(input.messageId);
          if (pending !== undefined) {
            // 在飞窗命中（durable 尚未见）——判据族与 durable 档同源
            if (pending !== admitContent) {
              throw new BaseError(
                'SDK_MESSAGE_CONFLICT',
                `messageId=${input.messageId} 同键异内容（webui 幂等受理——消息未落库窗口内收到异文重发）`,
              );
            }
            return { sessionId: input.sessionId }; // 在飞窗幂等重收执——不重入队不重跑
          }
        }
        // submitText 对未开会话返 undefined（goal 唤醒闭包自愈链契约——
        // 05:291；受理面不可拿它当成功）。复检后残余微窗（isOpen 判真后、
        // submitText 调用前删除先落）由此收口：返 undefined 同抛
        // SESSION_NOT_FOUND（在飞账记录之前——拒路径零账面残留）
        const run = stack.submitText(input.sessionId, submitContent, {
          // 具名通道归因（05 §3.1 channel: 前缀——投影同视 user）+ 幂等键落账
          source: 'channel:webui',
          ...(idempotent ? { dedupeKey: input.messageId } : {}),
        });
        if (run === undefined) {
          throw new BaseError('SESSION_NOT_FOUND', `会话已结束（${input.sessionId}）——请刷新页面或重新打开会话`);
        }
        // fire-and-forget——回执经信封回流（run 不弃接面：仅不 await）
        if (idempotent) {
          // 受理即记在飞账（durable 落账前的重发窗由此账接住）+ 帽执法
          const record = inflightDedupe.get(input.sessionId) ?? new Map<string, string>();
          record.set(input.messageId, admitContent);
          inflightDedupe.set(input.sessionId, record);
          trimInflightDedupe();
        }
        return { sessionId: input.sessionId };
      },
      interruptSession: (sessionId) => stack.interrupt(sessionId), // 未知 id 静默幂等（栈内建）
      // 删除会话（2026-10-07 会话删除编排批）：直达 manager.deleteSession——
      // 六步编排单源全复用（busy 守卫/channels 收口/登记拆除/物理三删/授予
      // 回收/焦点处置——05 §2.5 定形注②；会话删除编排立题批 manager 侧已
      // 在册）。webui 后端注销位幂等不双收口；回执三态（deleted/busy/
      // missing）由服务端 DELETE 端点分账为 200/409/404
      deleteSession: (sessionId) => stack.manager.deleteSession(sessionId),
    },
    read: {
      // 卡② 腿①：GET 读面换腿带 seq 投影（副本位贴 seq 恒在场——共享输出
      // projectionOf 与 Message 契约形零改动）。压缩分隔行判据位 compactionSurfaceApplied
      // 随同一拉取腿带出（批 D·⑤——桥侧 enrich 的真身：栈投影拉取腿为生效摘要载体
      // 贴位〔取集经 session 公开面 effectiveSummarySeqsOf〕；桥与 webui 件零 session
      // 触感，本位零第二套取集逻辑）
      fetchMessages: (sessionId) => stack.projectionWithSeqOf(sessionId),
      // 无驱动（closed 会话）回 undefined——服务端 null 诚实空；fold 空事件得 []
      todoOf: (sessionId) => {
        const driver = stack.driverOf(sessionId);
        return driver === undefined ? undefined : foldTodoTable(driver.session.events());
      },
      // 附件字节读回（2026-10-08 剪贴板附件批 ④——types.ts WebuiReadFace
      // 注释面即声明「桥内直达 persist attachment-store.read」；store 与
      // intake 受理同源在手，恒注入非条件键〔与 exportSource 分立〕）。
      // ref 词法先验在端点判序 ①（400 先于注入判）——到 read 的 ref 恒合形
      // 零 throw 路径；mimeType 由读回记录单源派生（ext→MIME 在 persist
      // 单源——件侧不查扩展名不二次判）。内存模式无库（attachments 缺席）
      // → null → 端点 404 诚实空（无库即无在场附件，非 501 能力谎）
      readAttachment: (ref) => stack.attachments?.read(ref) ?? null,
      // 最近回复取文键（挖掘 37 轮件 5——/copy SPA 复制径）：seam 直注
      //（闭包无中间分档——与 exportSource 的两渲染器分档不同形：取文单一
      // 渲染面无 rowOf/eventsOf 拆位必要）；缺席 = 键不注入 → 端点 501
      ...(lastResponseSource !== undefined ? { lastResponseSource } : {}),
      // /export markdown 拼装真身（2026-09-17 TUI 余量收官批②——renderSessionMarkdown
      // 第三消费位：TUI /export 与 CLI berry sessions export 之外新增 web 直出腿；
      // 不落盘——web 面消费语义 = 浏览器/curl 直接取文）。缺席语义双档：
      // seam 缺席 = 键不注入（端点 501）；eventsOf undefined = 会话不在场
      // （端点 404 not_found）。已闭会话近史兜底（loadSession 回退）在 seam
      // 的 eventsOf 内——closed 照常返体（读面语义同 fetchMessages）。
      ...(exportSource !== undefined
        ? {
            exportMarkdown: (sessionId: string): string | undefined => {
              const events = exportSource.eventsOf(sessionId);
              if (events === undefined) return undefined; // 会话不在场——404 归端点判
              const row = exportSource.rowOf(sessionId);
              // 展示题读路合并单源（05 §9 v13 分家③——与 /export 命令腿同律：
              // 显式题优先/首问快照兜底；合并值空串或两列均缺席不造行）
              const displayTitle = row !== undefined ? sessionDisplayTitleOf(row) : undefined;
              return renderSessionMarkdown({
                events,
                meta: {
                  sessionId,
                  ...(displayTitle !== undefined && displayTitle !== '' ? { title: displayTitle } : {}),
                  ...(row?.workspaceRoot !== undefined ? { workspaceRoot: row.workspaceRoot } : {}),
                  ...(row?.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
                },
                now: exportSource.now?.() ?? Date.now(),
              });
            },
            // jsonl 直出真身（对偶面第三载体批——renderSessionJsonl 第二消费
            // 位：事件级金样 JSONL，与 markdown 真身同 seam 两渲染器分档）。
            // 与 markdown 真身的 rowOf 消费分立：jsonl 形零消费行面元数据
            // （_meta 只有 format/version/exportedAt——保真射界 = 事件流 +
            // 投影，行面列不入产物；05 §5.1 对偶条款同句）
            exportJsonl: (sessionId: string): string | undefined => {
              const events = exportSource.eventsOf(sessionId);
              if (events === undefined) return undefined; // 会话不在场——404 归端点判
              return renderSessionJsonl({
                events,
                meta: { sessionId },
                now: exportSource.now?.() ?? Date.now(),
              });
            },
          }
        : {}),
    },
    // 卡② 腿②信封取值 seam（03 §10.4 卡② 定谳版「信封载荷腿」）：emit
    // 时刻会话内存日志视图尾 seq——append 先于扇出的既有发射序（channels.emit
    // 同步回调 onEnvelope 时内存日志尾 seq 即 message_end 自身 seq），服务端
    // 取值零第二账。非 sessions 行 last_seq（彼系 write-behind 排干后值、
    // boot 期库读专用）——此处恒活体视图：无驱动/空日志诚实 undefined。
    tailSeqOf: (sessionId) => {
      const log = stack.driverOf(sessionId)?.session;
      if (log === undefined) return undefined;
      const tail = log.events().length - 1;
      return tail >= 0 ? tail : undefined;
    },
    // 问答收场订阅 seam（挖掘 37 轮件 4——ask/settled 总线→SSE 单播的桥
    // 真身）：词注册在 conversation-stack 幂等单点（isRegistered 恒真——
    // 防御位同 job_settled/tui-entry 腿同律）；TUI 腿聚焦过滤（非聚焦会话
    // 零本屏呈现），webui 腿按 sessionId 定向单播（每会话各自的 SSE 流——
    // 无聚焦概念，全量订阅按位分拣）。退订闭包 = seam 返回值（server 侧
    // 进 mount detachers，随 webui.detach 收口——桥与通道同寿命）。
    askSettled: (listener) =>
      stack.dispatch.isRegistered(ASK_SETTLED_EVENT)
        ? stack.dispatch.on(ASK_SETTLED_EVENT, (data) => {
            listener(data as AskSettledNotice & { sessionId: string });
          })
        : () => {},
    // 会话档位面（2026-09-18 webui 档位面受理批——/thinking //sandbox webui
    // 受路）：WebuiSessionTierFace 桥真身（词面独立律的装配侧兑现）。写入
    // 单源 = conversation 件档位切换面 append（setSessionThinkingLevel /
    // setSessionMode——05 §1.1 两行单写者律，webui 侧零第二写入位）；行集 =
    // 词表单源（THINKING_LEVELS / SANDBOX_MODES）× host 档位文案表
    // （session-tier-copy——TUI picker 装配同源消费）；回执 = 单源拼装
    // helper（PUT 应答体 receipt 与 TUI setStatus 回执同文）。stack 恒在场
    // → 本面恒注入（501 缺席形只在件侧 deps 装配位产生，桥真身无缺席腿）。
    tiers: {
      tiersOf: (sessionId) => {
        // 行集恒全量（驱动在否不影响——SPA 词表/文案零硬编码的服务端真源；
        // 词序即 picker 行序）
        const thinkingLevels = THINKING_LEVELS.map((level) => ({ level, detail: THINKING_LEVEL_DETAILS[level] }));
        const sandboxModes = SANDBOX_MODES.map((mode) => ({ mode, detail: SANDBOX_MODE_DETAILS[mode] }));
        const driver = stack.driverOf(sessionId);
        if (driver === undefined) {
          // 缺席防御：现值退栈基线（thinking 可无锚 null / sandbox 恒 boot 锚
          // ——05 §1.1 落码注记同律）；会话存在性分账归服务端 404（open 态
          // 恒有驱动，此形 = 边界防御位）
          return {
            thinkingLevel: stack.thinkingLevel ?? null,
            sandboxMode: stack.sandboxMode,
            thinkingLevels,
            sandboxModes,
          };
        }
        // fold 坏词直接上抛（冷读 CR-TIER-2：GET 走面级 500——TUI 开屏
        // notify 降级形分立如实，此处不套 try/catch）；thinking 现值 =
        // fold ?? 栈基线 ?? null（两级缺席 = 诚实无锚）；sandbox 现值 =
        // fold（fallback 必填恒 boot 值——M2 裁决，tui-entry 同调用形）
        return {
          thinkingLevel: foldSessionThinkingLevel(driver.session.events()) ?? stack.thinkingLevel ?? null,
          sandboxMode: foldSessionSandboxMode(driver.session.events(), stack.sandboxMode),
          thinkingLevels,
          sandboxModes,
        };
      },
      setThinkingLevel: (sessionId, level) => {
        const driver = stack.driverOf(sessionId);
        if (driver === undefined) {
          // 驱动缺席 fail-loud（服务端前置 open 检查与读体之间的退役竞速窗——
          // 桥侧防御位，既有错误码族复用；文案直白化：用户动作 = 刷新或重开，
          // 不透内部术语，十六役补扫 #16）
          throw new BaseError('SESSION_NOT_FOUND', `会话已结束（${sessionId}）——请刷新页面或重新打开会话`);
        }
        // 坏词 BaseError 自然上抛（THINKING_LEVEL_INVALID——服务端 400 码族
        // 词面呈现不吞码；校验在 append 之前坏词不入账）
        setSessionThinkingLevel(driver.session, level);
        const receipt = thinkingLevelReceipt(level);
        // 成功尾 setStatus 扇出（冷读 CR-TIER-3 裁决①：session-scoped SSE
        // status 帧达他通道观众——TUI 切档→webui 可见 / webui 切档→TUI 状态
        // 行可见，两向对称；发起方 SPA 同时收应答体 receipt 与 status 帧，
        // 两位呈现幂等）
        stack.channels.setStatus(sessionId, receipt);
        return receipt;
      },
      setSandboxMode: (sessionId, mode) => {
        const driver = stack.driverOf(sessionId);
        if (driver === undefined) {
          throw new BaseError('SESSION_NOT_FOUND', `会话已结束（${sessionId}）——请刷新页面或重新打开会话`);
        }
        // 坏词 SANDBOX_MODE_INVALID 同律上抛（append 面词法校验单源）。会话基线
        // = 两轴 boot 解析值（活读栈基线 getter——2026-12-07 YOLO 模式对 Stage 2b-②：
        // setSessionMode 第三参必填）。**webui 档位切换只切沙箱轴、不配对、无确认闸**
        //（07 篇 L322 本日批注 ⑤ / 04 §9 L315 ③：无确认闸的入口不得静默放宽审批——
        // 不传配对位）；离开 danger 的恢复腿由同一入口自带（凡写者同律），恢复值 =
        // 最近一条 explicit ?? boot，等于现值不写
        const change = setSessionMode(driver.session, mode, {
          sandboxMode: stack.sandboxMode,
          approvalPolicy: stack.approvalPolicy,
        });
        // 切档回执扩策略半边（07 篇 L322 本日批注 ②——PUT 应答体 receipt 与 TUI setStatus 回执同文单源）：
        // 离开 danger 的恢复写入在场才出「；审批策略恢复为 {策略词}（同时生效）」；webui 进 danger 不配对 → 无半边
        const receipt = sandboxModeReceipt(mode, change.approvalPolicy);
        // 成功尾扇出同 thinking 律（CR-TIER-3 两向对称）
        stack.channels.setStatus(sessionId, receipt);
        return receipt;
      },
    },
    // 补全族：workspaceFiles = TUI 同源 @ 文件段源（replacement 形直出——
    // 条目即完整 token 代换单位，含 @ 前缀与引号形，客户端零路径知识零引号
    // 知识）；workspaceSymbols 不注入（全仓零实现零消费——服务端 ?? [] 诚实空）
    completion: {
      workspaceFiles: async (query) => (await fileSource.get(query)).map((item) => item.replacement),
    },
    ...(staticDirOverride !== undefined ? { staticDir: staticDirOverride } : { staticDir: resolveStaticDir() }),
  };
}

/**
 * 静态面目录探测：构建共生形件区产物位 dist/plugins/webui（2026-10-17
 * ④试点件迁移落码批 rootDir 仓根化产物布局；④批量迁移 D 腿 webui 迁
 * plugins/ 后——本模块产物位仍在 dist/src/host，改跨区上探两级入 dist/
 * 再下探 plugins/webui〔07 §2.3 钉定位〕；SPA index.html 在场才启用；
 * 缺席 = API-only 形——/ 与未知路径 404，诚实不虚报）。测试态（tsx 直跑
 * src）仓内两区均无 index.html 自动落 API-only。
 */
function resolveStaticDir(): string | undefined {
  const candidate = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'plugins', 'webui');
  return existsSync(join(candidate, 'index.html')) ? candidate : undefined;
}
