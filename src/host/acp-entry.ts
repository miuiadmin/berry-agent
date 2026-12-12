/**
 * host/acp-entry — `berry acp` 入口（07 §5 命令族·ACP server 包装形态——
 * 03 §10.6 第四形态·CLI/SDK 进化批 A3 2026-11-09）。
 *
 * 组合根形态承 mcp-entry 同族：装配公共段（assembly——与 TUI 同一合成代码
 * 路径）→ 装配桥（createServeBridge——三形态共用）→ runAcpFace（plugins/sdk
 * acp 件承载：行帧 JSON-RPC v1 agent 位 + session/update 直播 + 审批双向）
 * → 后端注册（信封回流自动馈送）→ 终局走六步退出序。
 *
 * 与 mcp-entry 的两处分立：
 *  - **面亡执法（「sdk 禁 ⇒ 面亡」族第四入口——07 §5 族扩容注）**：装配后
 *    查 core:sdk plan 行（boot.report.activated——plugin-boot 判式同源语义），
 *    缺席/禁用即拒启退 2（daemon 形同码）；mcp-entry 第五入口同批补齐同
 *    判式（两 stdio 包装入口行为一致化——03 §10.6 MCP 形同批批注）。
 *  - **createSession 注入（session/new cwd 受理律）**：ACP 会话铸造位 =
 *    stack.manager.create + canonicalWorkspaceRoot 归一（与 run/tick cwdAnchor
 *    同族——A4 宿主项目上下文段的发现锚由此而来）。
 *
 * CLI 零旗标面（07 §5：`acp` 同 mcp 形——stdio 线不落日志噪音）；stdout =
 * 协议线（一行一 JSON-RPC），诊断走 stderr。
 *
 * 多连接复用（ACP 多连接复用批——03 §10.6 撞锁代理形）：首进程持锁后顺带
 * 听数据目录内 acp.sock（每 socket 连接 spawn 独立 face——后端 id
 * `acp-sock-<n>` 唯一档）；后到 spawn 撞 HOST_DATA_DIR_BUSY 自动代理
 * stdio↔socket（零装配纯字节搬运）；进程退场条件 = 全部连接退场（非仅
 * stdio EOF）——单活跃不变式不动（多连接入同一进程内多 face 承载）。
 */
import type { Readable, Writable } from 'node:stream';
import type { Socket } from 'node:net';
import { stdin, stdout, stderr } from 'node:process';

import { runAcpFace, type AcpFaceHandle, type AcpFaceOptions, type PromptSettled } from '../../plugins/sdk/index.js';
import { canonicalWorkspaceRoot } from '../context/index.js';
import { setSessionMode, setSessionModel } from '../conversation/index.js';
import type { SandboxMode } from '../safety/index.js';
import { parseModelSpec, type Provider } from '../llm/index.js';
import { BaseError } from '../contracts/index.js';
import { resolveDataDir, sanitizeTitleText, sessionDisplayTitleOf } from '../persist/index.js';

import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import { createServeBridge } from './serve-entry.js';
import type { PromptSettledInfo } from './serve-entry.js';
import type { HostRuntime } from './runtime.js';
import { listenAcpShare, proxyAcpShare, type AcpShareServer } from './acp-share.js';

/** acp 入口选项（main 分派接线 + 测试注入面——承 McpEntryOptions 同族，零旗标） */
export interface AcpEntryOptions {
  /** 传输流对（缺省 process stdin/stdout——ACP stdio 形态本体） */
  readonly io?: { readonly input: Readable; readonly output: Writable };
  /**
   * 仅透传 createServeBridge 的 anchors.cwd（其唯一消费位是 submitPrompt 的
   * sessionId 缺席新建路——ACP 面 prompt 恒携 sessionId，故在 ACP 面不可达）；
   * 不影响 stack.workspaceAnchor() 与 session/list 无根行的 cwd（均取进程 cwd 归一）。
   */
  readonly cwd?: string;
  /** 数据目录（缺省 resolveDataDir()（env > 缺省两级）） */
  readonly dataDir?: string;
  /** :memory: 同构形态（诊断测试） */
  readonly memory?: boolean;
  /** 初始 provider 集（测试注入 faux provider） */
  readonly providers?: readonly Provider[];
  /** 模型标识（组合根透传；缺省 BERRY_AGENT_MODEL 覆盖律） */
  readonly model?: string;
  /** 沙箱档位取值器（透传组合根） */
  readonly sandboxMode?: () => SandboxMode;
  /** env 面（缺省 process.env；测试隔离） */
  readonly env?: Record<string, string | undefined>;
  /** 运行时组装后回调（main.ts attachRuntime——信号/崩溃编舞切运行时本体） */
  readonly onRuntime?: (runtime: HostRuntime) => void;
  /** agentInfo 版本真值（缺省 0.0.0-unknown——main 接线传 readVersion()） */
  readonly version?: string;
  /**
   * 复用 socket 监听器工厂（测试注入位——缺省 = listenAcpShare；03 §10.6 2026-12-03 挂账清零批丙）。
   * 持有者收尾竞窗的两分支——集空置 draining 后迟到连接被显式销毁、stdio face 在 listen 途中
   * 退场时 listen 就绪即关监听——此前面级不可确定性注入、只由代码审读覆盖；伪听者捕获
   * onConnection 与就绪时点后两分支皆可确定性上锁。
   */
  readonly listenShare?: typeof listenAcpShare;
}

/**
 * 逐条提交回执扇出（桥锚载荷 → 面监听集；03 §10.6 2026-12-03 挂账清零批乙 + 2026-12-04 彻底收官批
 * 的宿主侧折算位，四分支）：
 *  - `preSettled` 在场（`interruptSession` 作废尚在 `queueMicrotask` 的在途提交）→ 同步按该状态字面扇出；
 *  - `run` 缺席（提交前会话已收口——stack.submitText 的未开会话位）→ 同步折 `error` 档「提交前会话已收口」；
 *  - `run` 拒绝（launch 同步抛转拒绝 / runTurns 内崩溃）→ `error` 档携原异常文案；
 *  - `run` 结算 → 驱动 SubmitResult 的 status 原词转发（不另造归一词）。
 *
 * 监听器逐个隔离：单个监听抛错经 `warn` 诊断吞掉——不遮蔽其余监听，也不让 `void` 掉的
 * then 链变成未处理拒绝。生产实参为活体 `Set`（ECMA-262 保证迭代中因 EPIPE 收口摘除不跳项、
 * 亦不再调用已退订死面；调用方勿传会在回调内原地 `splice` 的可变数组）。
 *
 * 导出供单测直锁四分支与隔离律：入口组合级对「run 缺席」分支无确定性注入口——该分支只在
 * submitPrompt 受理与微任务起跑之间会话被收口的竞窗内可达。
 */
export function fanOutPromptSettled(
  listeners: Iterable<(settled: PromptSettled) => void>,
  info: PromptSettledInfo,
  warn: (message: string) => void,
): void {
  const notify = (settled: Omit<PromptSettled, 'sessionId' | 'messageId'>): void => {
    for (const listener of listeners) {
      try {
        listener({ sessionId: info.sessionId, messageId: info.messageId, ...settled });
      } catch (err) {
        warn(`逐条提交回执监听异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
  // 同步预结算通道（03 §10.6 2026-12-04 彻底收官批乙②）：interruptSession 作废微任务提交时
  // 同步扇出 aborted，不经额外微任务（消除跨连接 idle 微任务窗与 agent_end(aborted) 竞态）
  if (info.preSettled !== undefined) {
    notify({ status: info.preSettled });
    return;
  }
  const run = info.run;
  if (run === undefined) {
    notify({ status: 'error', message: '提交前会话已收口' });
    return;
  }
  void run.then(
    (result) => notify({ status: result.status }),
    (err: unknown) => notify({ status: 'error', message: err instanceof Error ? err.message : String(err) }),
  );
}

/**
 * 会话中断协同撤回扇出纯函数（03 §10.6 2026-12-04 彻底收官批乙②）：
 * `createServeBridge.interruptSession` 步骤 (3) 调用，逐监听 `try/catch` 隔离通知全部活体 face，
 * 各 face 仅扫描自身未消费挂起桶调 `withdrawQueuedPrompt` 并即时以 `cancelled` 收口（生产实参为
 * `Set`，迭代中摘除安全且跳过已退订死面）。
 */
export function fanOutSessionInterrupted(
  listeners: Iterable<(sessionId: string) => void>,
  sessionId: string,
  warn: (message: string) => void,
): void {
  for (const listener of listeners) {
    try {
      listener(sessionId);
    } catch (err) {
      warn(`会话中断广播监听异常（已隔离）：${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/**
 * acp 主入口。阻塞至调用方收线（stdin EOF = 客户端退出）/ 信号（经 main
 * 编舞 → runtime.shutdown → closer → face.dispose）/ 传输面坏死；返回进程
 * 退出码。
 */
export async function runAcpEntry(options: AcpEntryOptions): Promise<number> {
  // —— 装配公共段（批 19a-3 迁 assembly 件——与 TUI 同一合成代码路径；
  // debug 恒 false：零旗标律〔07 §5〕，日志级只走 env）——
  const assembly = await assembleHostStack({
    runtime: {
      ...(options.dataDir !== undefined ? { dataDir: options.dataDir } : {}),
      ...(options.memory === true ? { memory: true } : {}),
    },
    noPlugins: false,
    debug: false,
    version: options.version ?? '0.0.0-unknown',
    ...(options.providers !== undefined ? { providers: options.providers } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.env !== undefined ? { env: options.env } : {}),
    ...(options.sandboxMode !== undefined ? { sandboxMode: options.sandboxMode } : {}),
    ...(options.onRuntime !== undefined ? { onRuntime: options.onRuntime } : {}),
  });
  if (!assembly.ok) {
    // 撞锁代理路（多连接复用批）：HOST_DATA_DIR_BUSY 且非 memory 形时先探测
    // 数据目录内复用 socket——通即纯字节代理接管本进程剩余生命（零装配零锁
    // 触碰）；不通回落既有 fail-loud 呈报（锁持有者非 ACP 形态〔TUI 等〕即
    // 此形——诚实拒入非隐式降级）。memory 形无锁无忙恒不代理。
    if (assembly.code === 'HOST_DATA_DIR_BUSY' && options.memory !== true) {
      const proxied = await proxyAcpShare({
        dataDir: options.dataDir ?? resolveDataDir(),
        input: options.io?.input ?? stdin,
        output: options.io?.output ?? stdout,
        warn: (message) => stderr.write(`${message}\n`),
      });
      if (proxied !== null) return proxied;
    }
    stderr.write(`${assembly.crashed ? `acp 运行失败：${assembly.message}` : assembly.message}\n`);
    return assembly.exitCode;
  }
  const { runtime, stack, logger }: AssemblySuccess = assembly;
  // auto-approve 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：无人值守入口写 stderr 一行（stdout = ACP 线协议通道，纯净律；文案与 TUI 诊断行同源）
  if (assembly.approvalPolicyNotice !== undefined) stderr.write(`${assembly.approvalPolicyNotice}\n`);

  // —— 面亡执法（「sdk 禁 ⇒ 面亡」族第四入口——03 §10.6 A3 条：core:sdk
  // plan 行缺席/禁用即拒启退 2，daemon 形同码。判式 = boot.report.activated
  // 含 core:sdk（plugin-boot 席位判式的 report 侧同源语义：装载失败形也在
  // activated 缺席中如实呈现——拒启文案覆盖禁用/失败两形）——
  const sdkSeatActive = assembly.boot.report.activated.some((row) => row.id === 'core:sdk');
  if (!sdkSeatActive) {
    stderr.write(
      'core:sdk 插件未装载（被禁用或装载失败）——ACP 面随件缺席（「sdk 禁 ⇒ 面亡」语义族：daemon/TCP/sock/stdio 包装入口同蒙）。恢复：从启用清单移除禁用行或排查装载失败后重试\n',
    );
    await runtime.shutdown().catch(() => {});
    return 2;
  }

  let exitCode = 0;
  try {
    // session/new 的会话铸造位（cwd 受理律——manager.create + canonical 归一，
    // run/tick cwdAnchor 同族；A4 宿主项目上下文段的发现锚由此而来）
    const fallbackCwd = options.cwd ?? process.cwd();
    // 逐条提交回执扇出（03 §10.6 2026-12-03 挂账清零批乙）：桥锚 → 全部活体 face 的
    // subscribePromptSettled 监听（各 face 只按自身挂起桶内精确 messageId 命中——铸它的 face
    // 才有同键条目，扇出全 face 不串台）。折算三分支与监听隔离见 fanOutPromptSettled
    const promptSettledListeners = new Set<(settled: PromptSettled) => void>();
    const sessionInterruptedListeners = new Set<(sessionId: string) => void>();
    const bridge = createServeBridge(stack, runtime, {
      cwd: fallbackCwd,
      onPromptSettled: (info) => fanOutPromptSettled(promptSettledListeners, info, (message) => logger.warn(message)),
      onSessionInterrupted: (sessionId) =>
        fanOutSessionInterrupted(sessionInterruptedListeners, sessionId, (message) => logger.warn(message)),
      warn: (message) => logger.warn(message),
    });
    const log = (message: string) => logger.warn(message);
    const serverInfo = { name: 'berry-agent', version: options.version ?? '0.0.0-unknown' }; // 对外声明值位

    // face 注入面单源（多连接复用形下 stdio 与 socket 连接共享同一桥/铸造位/
    // 聚合端扩展腿——分立点只在传输对与后端 id）
    const faceOptionsOf = (
      io: { readonly input: Readable; readonly output: Writable },
      backendId: string,
    ): AcpFaceOptions => ({
      io,
      bridge,
      backendId,
      createSession: (cwd) => stack.manager.create({ workspaceRoot: canonicalWorkspaceRoot(cwd) }).sessionId,
      serverInfo,
      log,
      // 逐条提交回执订阅位（乙）——退订即离集
      subscribePromptSettled: (listener) => {
        promptSettledListeners.add(listener);
        return () => promptSettledListeners.delete(listener);
      },
      // 按幂等键撤回排队 / 等位 / 微任务在途输入（03 §10.6 2026-12-04 彻底收官批乙①②）
      withdrawQueuedPrompt: (sessionId, messageId) => bridge.withdrawQueuedPrompt(sessionId, messageId),
      subscribeSessionInterrupted: (listener) => {
        sessionInterruptedListeners.add(listener);
        return () => sessionInterruptedListeners.delete(listener);
      },
      // 附件库只读读腿（03 §10.6 2026-12-03 挂账清零批甲——session/load 重放 image-ref 再水化；
      // memory 形无附件库诚实缺席，面降级为「[图片附件不可用]」占位）
      ...(stack.attachments !== undefined ? { readAttachment: (ref: string) => stack.attachments!.read(ref) } : {}),
      // 聚合端契约六注入位（2026-11-10 深度适配批 + 2026-12-04 彻底收官批甲）：模型目录（凭证瘦身）/
      // 生效模型 / 会话级切模型 / 切沙箱 / 续接 / 清单——session/new·load·resume 响应只携官方根字段
      // configOptions 与反域名 _meta 镜像（撤除旧根级 models）、session/set_config_option 与反域名
      // _io.github.miuiadmin.berry-agent/set_model 走 durable 事件落账、session/set_mode 走沙箱档轴、
      // resumeSession / listSessions 两腿见下（装配恒注入）
      modelCatalog: () =>
        stack.llm
          .listModels()
          .filter((model) => stack.modelCredentialStatus(model.id) === 'ready')
          .map((model) => ({ id: model.id, name: model.name })),
      modelOf: (sessionId) => stack.sessionModelOf(sessionId),
      setModelSpec: (sessionId, spec) => {
        // 设置位凭证就绪闸（07 ux-4 批注② / 04 篇模型标识解析细则同批注——
        // 2026-11-09 ACP 接入修批，随 dev 重写面兑现）：校验序 = 会话解析 →
        // 语法段 → 就绪闸 → 落账。
        // - 会话解析：未开但库面在册的 id 经 manager.open 回库装载（未知 id 已由面在
        //   触达本位前拒——03 篇 2026-12-01 设置位专门律①；setSandboxMode·resumeSession
        //   两腿自 2026-12-02 会话动词错误面专门律起同蒙前置查）
        // - 语法段：parseModelSpec 同源执法——坏形抛 LLM_MODEL_SPEC_INVALID，先于
        //   就绪闸（坏形报语法码而非凭证码）
        // - 就绪闸：判据 = modelCredentialStatus 单点（/model 面板、ctrl+p 循环、
        //   /status 计数、models 块同源——env 键 ∨ 凭证绑定行命中，自定义渠道天然
        //   走绑定行）；只认 provider 段凭证面——目录层不在此路执法（目录外 spec
        //   凭证就绪即落账合法，fold 单源律）
        // - 逃生口律不受涉：闸只在 ACP 客户端面——TUI 面与 BERRY_AGENT_MODEL /
        //   settings 直达行为零改
        const session = (stack.driverOf(sessionId) ?? stack.manager.open(sessionId).driver).session;
        parseModelSpec(spec);
        if (stack.modelCredentialStatus(spec) !== 'ready') {
          throw new BaseError(
            'LLM_CREDENTIAL_UNCONFIGURED',
            `模型 ${spec} 凭证未就绪（env 键与凭证绑定行均缺席）——ACP 模型列表只含已就绪模型；先配置该渠道凭证（TUI /setup 向导或 berry credentials add <渠道> <key> --model-provider <渠道>）再切换`,
          );
        }
        setSessionModel(session, spec);
      },
      setSandboxMode: (sessionId, mode) => {
        // 会话基线 = 两轴 boot 解析值（活读栈基线 getter——2026-12-07 YOLO 模式对 Stage 2b-②：
        // setSessionMode 第三参必填）。**ACP session/set_mode 只切沙箱轴、不配对、无确认闸**
        //（05 §1.1 session/approval-policy 行 / 07 篇 L322 本日批注 ⑤：配对位协议面占位
        // 未落码——无确认闸的入口不得静默放宽审批，不传配对位）；离开 danger 的恢复腿由
        // 同一入口自带（凡写者同律）
        setSessionMode((stack.driverOf(sessionId) ?? stack.manager.open(sessionId).driver).session, mode, {
          sandboxMode: stack.sandboxMode,
          approvalPolicy: stack.approvalPolicy,
        });
      },
      resumeSession: (sessionId) => {
        stack.manager.open(sessionId);
      },
      listSessions: ({ cwd, cursor }) => {
        // 过滤比对律（03 篇 §10.6 2026-12-02 能力位转报批注戊）：请求 cwd 经与会话铸造
        // 时同一的归一后与会话工作区根等值比对——与 run --continue 的选取面同源。归一
        // 探测抛出 = 请求侧坏形（换一个 cwd 即解锁），不外泄成服务端故障
        let workspaceRoot: string | undefined;
        if (cwd !== undefined) {
          try {
            workspaceRoot = canonicalWorkspaceRoot(cwd);
          } catch (err) {
            // 消息只带错误码——OS 错误原文含由客户端 cwd 与 .git 文件内容推出的路径，
            // 对本地 stdio 客户端不是越权面，但没有必要外发
            const code = (err as { code?: unknown }).code;
            return {
              ok: false,
              reason: 'cwd',
              message: `cwd 无法解析为工作区根（${typeof code === 'string' ? code : '探测抛出'}）——换一个 cwd 即可`,
            } as const;
          }
        }
        let page: ReturnType<typeof stack.manager.listPage>;
        try {
          page = stack.manager.listPage({
            ...(workspaceRoot !== undefined ? { workspaceRoot } : {}),
            ...(cursor !== undefined ? { cursor } : {}),
          });
        } catch (err) {
          // 游标不可解码：库面按解码 fail-loud 律抛 PERSIST_DATA_CORRUPT——本读路内该码
          // 只可能出自游标解码（已关闭抛裸 Error、库异常非注册码）。携游标的请求上折成
          // 请求侧坏形，不外泄存储损坏码
          if (cursor !== undefined && err instanceof BaseError && err.code === 'PERSIST_DATA_CORRUPT') {
            return {
              ok: false,
              reason: 'cursor',
              message: '会话清单游标不可解码——须原样回传上一页的 nextCursor',
            } as const;
          }
          throw err;
        }
        // 无根行的工作区锚每页至多取一次（惰性求值——本页无无根行则不取）：锚是
        // 进程 cwd 的归一值，逐行重算既无必要，也会把 holder 进程 cwd 目录被删这类
        // 进程级故障放大到每一行
        let anchor: string | undefined;
        const anchorOf = (): string => {
          anchor ??= stack.workspaceAnchor();
          return anchor;
        };
        return {
          ok: true,
          sessions: page.rows.map((row) => ({
            id: row.id,
            // 展示题读路单源（05 §9 v13 分家③：显式题优先/首问快照兜底经
            // sessionDisplayTitleOf 合并——装配位禁各自手写 ?? 链）+ 外发净化
            // （sanitizeTitleText 剥控制字节/逃逸序列，兜旧码落库的脏值；净化归空
            // 诚实退 null——与 serve 面 sessions 投影同式）
            title: (() => {
              const merged = sessionDisplayTitleOf(row);
              return merged === undefined ? null : sanitizeTitleText(merged) || null;
            })(),
            lastActivityAt: row.updatedAt,
            // 官方 SessionInfo.cwd 必携：有根行 = 会话工作区根（归一后的值）；无根行
            // （webui 会话 / 导入会话）= 本进程工作区锚——无自有根的会话在本进程续接时
            // 工具实际使用的目录。带 cwd 过滤时无根行不出现（等值谓词天然排除）
            cwd: row.workspaceRoot ?? anchorOf(),
          })),
          nextCursor: page.nextCursor,
        };
      },
    });

    // —— faces 集（多连接复用编排——stdio + socket 各一 face，后端 id 唯一档）——
    // 退场条件 = 集空（全部连接退场）；任一 face 非零终值感染退出码。
    interface LiveFace {
      readonly handle: AcpFaceHandle;
      readonly socket?: Socket; // socket 形独有——face 收口即 end 连接（代理侧见 end 收场）
    }
    const liveFaces = new Map<string, LiveFace>(); // key = 后端 id（唯一档——净除义务）
    let draining = false; // 集空瞬间置位：拒新连接（迟到连接显式销毁——收尾竞窗收口）
    let nextSocketSeq = 0;
    let worstExit = 0;
    let shareServer: AcpShareServer | null = null;
    let settleDrained!: () => void;
    const allDrained = new Promise<void>((resolve) => {
      settleDrained = resolve;
    });

    const spawnFace = (
      io: { readonly input: Readable; readonly output: Writable },
      backendId: string,
      socket?: Socket,
    ): void => {
      const handle = runAcpFace(faceOptionsOf(io, backendId));
      stack.channels.addBackend(handle.backend); // 信封回流自动馈送（conversation-stack onEvent → emit）
      liveFaces.set(backendId, { handle, socket });
      void handle.done.then((code) => {
        worstExit = Math.max(worstExit, code);
        liveFaces.delete(backendId);
        stack.channels.removeBackend(backendId); // id 唯一档净除（removeBackend 按 id 首匹配）
        socket?.end();
        if (liveFaces.size === 0 && !draining) {
          draining = true;
          shareServer?.close();
          settleDrained();
        }
      });
    };

    spawnFace(options.io ?? { input: stdin, output: stdout }, 'acp');

    // holder 听域内 socket（memory 形无真数据目录不挂；listen 失败降级单连接）
    if (options.memory !== true) {
      shareServer = await (options.listenShare ?? listenAcpShare)({
        dataDir: options.dataDir ?? resolveDataDir(),
        onConnection: (socket) => {
          if (draining) {
            socket.destroy(); // 收尾竞窗：迟到连接显式销毁（聚合端见「进程退出」重试自愈）
            return;
          }
          spawnFace({ input: socket, output: socket }, `acp-sock-${++nextSocketSeq}`, socket);
        },
        warn: log,
      });
      if (draining) shareServer?.close(); // stdio face 在 listen 途中已退场的补收口
    }

    // 信号路优雅档：六步退出序经 closer 收口全部 face（幂等）；EOF 路径各 face 自决
    runtime.registerCloser({
      label: 'acp-faces',
      fn: () => {
        for (const { handle } of liveFaces.values()) handle.dispose();
        return Promise.resolve();
      },
    });

    await allDrained; // 全部连接退场（EOF 0 / 传输面坏死 1——感染位取 max）
    exitCode = worstExit;
    await runtime.shutdown().catch(() => {}); // 六步退出序（closer 内已 dispose——幂等双保险）
    // 退出序落盘失败折非零（05 §6.3#6「flush 失败 = 退出非零码」——03 §10.6 2026-12-03
    // 背压与退出码批乙）：run / tui / serve / main 信号路均已接此位，本入口原漏——
    // 落盘失败仍退 0 是吞错假绿形。零码只在落盘两步（③ flush / ⑥ close）皆净时成立；
    // 非零终值保持（传输面坏死感染 1 不被覆写）。观测位的失败态在 shutdown() 收场
    // 后才完整，须在 await 之后读
    if (exitCode === 0 && runtime.shutdownFlushFailure?.() !== undefined) exitCode = 1;
  } catch (err) {
    runtime.writeCrashLog(err); // 崩溃取证先行（memory 形跳过——件内语义）
    stderr.write(`acp 运行失败：${err instanceof Error ? err.message : String(err)}\n`);
    exitCode = 1;
  }
  return exitCode;
}
