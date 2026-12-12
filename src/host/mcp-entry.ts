/**
 * host/mcp-entry — `berry mcp` 入口（07 §5 命令族·MCP server 包装形态）。
 *
 * 组合根形态承 serve-entry 同族：装配公共段（批 19a-3 迁 assembly 件——
 * 运行时→logger→共享根→栈→**插件装载**，与 TUI 同一合成代码路径）→ 装配桥
 * （createServeBridge——三形态共用）→ runMcpFace（plugins/sdk/mcp 件承载：
 * 行帧 JSON-RPC 反向位 + 工具面收窄两件 `berry-agent`/`berry-agent-reply`）
 * → 后端注册（信封回流自动馈送）→ 终局走六步退出序。
 *
 * CLI 零旗标面（07 §5：`mcp` 不收 --debug 等——MCP stdio 面不落日志噪音）；
 * stdout = 协议线（一行一 JSON-RPC），诊断走 stderr。审批 v1 无应答通道
 * （工具面不含 decide）：ask 无订阅者 fail-closed unavailable（连接收口
 * 语义——2026-09-13 edf2e83 起 cancel 与 unavailable 分立：通道消失=
 * unavailable、用户主动打断=cancel）——04 §9 headless 律不豁免（03 §10.6
 * 批 13f 落码定形）。
 */
import type { Readable, Writable } from 'node:stream';
import { stdin, stdout, stderr } from 'node:process';

import { runMcpFace } from '../../plugins/sdk/index.js';
import type { SandboxMode } from '../safety/index.js';
import type { Provider } from '../llm/index.js';

import { assembleHostStack } from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import { createServeBridge } from './serve-entry.js';
import type { HostRuntime } from './runtime.js';

/** mcp 入口选项（main 分派接线 + 测试注入面——承 ServeEntryOptions 同族，零旗标） */
export interface McpEntryOptions {
  /** 传输流对（缺省 process stdin/stdout——MCP stdio 形态本体） */
  readonly io?: { readonly input: Readable; readonly output: Writable };
  /** 新会话工作区根锚点（缺省 process.cwd()——落库前经 canonicalWorkspaceRoot canonical 化〔CL-A2〕） */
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
  /** serverInfo 版本真值（缺省 0.0.0-unknown——main 接线传 readVersion()） */
  readonly version?: string;
}

/**
 * mcp 主入口。阻塞至调用方收线（stdin EOF = 对端 agent 退出）/ 信号（经
 * main 编舞 → runtime.shutdown → closer → face.dispose）/ 传输面坏死；
 * 返回进程退出码。
 */
export async function runMcpEntry(options: McpEntryOptions): Promise<number> {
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
    stderr.write(`${assembly.crashed ? `mcp 运行失败：${assembly.message}` : assembly.message}\n`);
    return assembly.exitCode;
  }
  const { runtime, stack, logger }: AssemblySuccess = assembly;
  // auto-approve 启动提示（2026-12-07 全自动审批策略值批——04 §9 L350 主控收尾注 ②）：无人值守入口写 stderr 一行（stdout 纯净律；文案与 TUI 诊断行同源）
  if (assembly.approvalPolicyNotice !== undefined) stderr.write(`${assembly.approvalPolicyNotice}\n`);

  // —— 面亡执法补齐（「sdk 禁 ⇒ 面亡」族第五入口——03 §10.6 MCP 形 2026-11-09
  // A3 批注：mcp-entry 先行直调恒活形就此收口，与 acp-entry 第四入口同批同
  // 判式——两 stdio 包装入口行为一致化；core:sdk plan 行缺席/禁用即拒启退 2
  //（daemon 形同码；boot.report.activated 判式 = plugin-boot 席位判式的 report
  // 侧同源语义，装载失败形也在 activated 缺席中如实呈现）——
  const sdkSeatActive = assembly.boot.report.activated.some((row) => row.id === 'core:sdk');
  if (!sdkSeatActive) {
    stderr.write(
      'core:sdk 插件未装载（被禁用或装载失败）——MCP 面随件缺席（「sdk 禁 ⇒ 面亡」语义族：daemon/TCP/sock/stdio 包装入口同蒙）。恢复：从启用清单移除禁用行或排查装载失败后重试\n',
    );
    await runtime.shutdown().catch(() => {});
    return 2;
  }

  let exitCode = 0;
  try {
    // 登记键 canonical 化归 createServeBridge 内单源执法（CL-A2）——本位只传 raw cwd 锚
    const bridge = createServeBridge(stack, runtime, { cwd: options.cwd ?? process.cwd() });
    const face = runMcpFace({
      io: options.io ?? { input: stdin, output: stdout },
      bridge,
      serverInfo: { name: 'berry-agent', version: options.version ?? '0.0.0-unknown' }, // 对外声明值位
      log: (message) => logger.warn(message),
    });
    stack.channels.addBackend(face.backend); // 信封回流自动馈送（conversation-stack onEvent → emit）

    // 信号路优雅档：六步退出序经 closer 收口 face（幂等）；EOF 路径 face 自决
    runtime.registerCloser({ label: 'mcp-face', fn: () => Promise.resolve(face.dispose()) });

    exitCode = await face.done; // EOF 0 / 传输面坏死 1
    await runtime.shutdown().catch(() => {}); // 六步退出序（closer 内已 dispose——幂等双保险）
    // 退出序落盘失败折非零（05 §6.3#6「flush 失败 = 退出非零码」——2026-12-03 存量同类位
    // 清偿，与 run / tui / serve / acp / main 信号路同律：仅退出码为 0 时折 1，非零保持）
    if (exitCode === 0 && runtime.shutdownFlushFailure?.() !== undefined) exitCode = 1;
  } catch (err) {
    runtime.writeCrashLog(err); // 崩溃取证先行（memory 形跳过——件内语义）
    stderr.write(`mcp 运行失败：${err instanceof Error ? err.message : String(err)}\n`);
    exitCode = 1;
  }
  return exitCode;
}
