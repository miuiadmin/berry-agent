/**
 * 模式消解内核与 Apple Terminal over SSH 探测件（屏幕模型 B6 + B10——tui-screen 设计稿
 * §2.2「模式消解」行 / §7.4 消解律与运行时降级追注；对偶 codex `tui/src/transcript_mode.rs:7-23`、
 * `tui/src/terminal_probe.rs:313-331`、`tui/src/terminal_probe/terminal_identity.rs:1-31`）。
 *
 * 纯函数零副作用消解：启动期一次性解析 `CLI > env > settings > 缺省`，再过终端限制闸
 * （终端限制优先于配置偏好——codex `resolve(owned_enabled, alternate_screen_enabled)`
 * 同义：win32 期 3 前恒 inline，Apple Terminal over SSH 降级回 inline 并告知用户）。
 * 运行时不切换（「The launch-time mode survives session changes」——避免 scrollback 与
 * 行缓冲间的运行时迁移），本件只管启动期消解与探测。
 *
 * B10 探测形（设计稿 §7.4 运行时降级行 v0.1.6 追注；规范对端 07 篇 L210 同日批注）：
 * - **触发门**两段——宿主位：配置偏好经 `resolveTranscriptModeDetail` 消解为 owned 才探（接线在
 *   `tui-entry`）；环境位 `shouldProbeAppleTerminalOverSsh(env)`：经 SSH 连入且无复用器（tmux 两键 /
 *   zellij 三键任一非空、`STY` 在场、`TERM` 为 `dumb` 或以 screen / tmux 起头——四判与 R105 探测件
 *   逐形同判）——不用 `TERM_PROGRAM`（远端登录环境常缺失）；
 * - **探针** `probeAppleTerminalOverSsh(io)`：先切 raw 再写 DA1（`CSI c`）+ DA2（`CSI > c`），
 *   结算后复原 raw 态并撤监听；**单边应答到场不触发结算**——成对应答（真假皆然）到齐才落定，
 *   其余到截止到点落否（非 Apple 终端不因 DA1 单独到场提前判否——提前收口会让仍在其后的
 *   DA2 应答落在 raw 复原之后被内核 ECHOCTL 回显上屏）；写出异常与缓冲超限两形即刻保守判否；
 *   **两段截止**——快截止 250ms 时已见完整应答却不成对即判否，窗内零应答则延到慢截止
 *   1000ms（慢链路应答在途）；已知边界见 `probeAppleTerminalOverSsh` 件注；
 * - **判别** `isAppleTerminalDeviceAttributes(input)`（三态）：跳过 bracketed paste 内文本，
 *   主备设备属性成对匹配 `?1;2c` 与 `>1;95;0c` 才判真（xterm 的 DA1 同为 `1;2` 而 DA2 如
 *   `0;95;0`）；残缺返未知、截止落否——降级须正面证据；
 * - **窗内与持有期字节回放** `withReplayedInput`：探针窗内收到的按键、粘贴与他源回传
 *   （应答段已剔除）与持有期字节回放给首个输入订阅者——启动期键入不丢；内层是真终端适配器
 *   时取其子类壳以保持 `instanceof ProcessTerminalIO` 身份（硬退复原钩的武装判据）。
 */
import { ProcessTerminalIO, type TerminalIO } from '../../engine/index.js';

/** 转录模式两分（inline 驻主屏 / owned 全屏转录） */
export type TranscriptMode = 'inline' | 'owned';

/** env 键名（07 篇 L194 R02 口径——`BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT=0|1`，沿 berry 惯例 `BERRY_AGENT_*` 前缀） */
export const TRANSCRIPT_MODE_ENV = 'BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT';

/** settings 持久键名（对偶 codex `tui.fullscreen_transcript`——Codex 键为布尔，对偶取布尔） */
export const TRANSCRIPT_MODE_SETTING_KEY = 'fullscreenTranscript';

/** 终端限制降级原因（仅当配置偏好本为 owned 但被终端限制闸压回 inline 时落值） */
export type TranscriptModeDegradeReason = 'win32' | 'apple-terminal-over-ssh';

/** 模式消解详情（单源产最终模式与降级原因，供 tui-entry 与 dump-config 共同消费） */
export interface TranscriptModeResolution {
  readonly mode: TranscriptMode;
  /** 非 undefined 仅当配置偏好本为 owned，但被终端限制闸压回 inline */
  readonly degradedReason?: TranscriptModeDegradeReason;
}

/**
 * Apple Terminal over SSH 自动降级时的启动期提示文案（07 §4.4 用户面话术律——事实 + 原因 + 结果）。
 * 「全屏视图不可靠」的依据：codex 在同一环境缺省改用原生 scrollback（`tui/src/lib.rs:2386-2401`
 * `determine_alt_screen_mode` 的 auto 档），并在清屏与滚动历史清理两处注明 Terminal.app 行为不稳
 * （`custom_terminal.rs:628`、`app/history_ui.rs:397`）。
 */
export const APPLE_TERMINAL_SSH_DEGRADE_NOTICE =
  '检测到经 SSH 连接的 Apple Terminal——该环境下全屏视图不可靠，本次已改用终端原生滚动';

/** 探针快截止（ms；与 codex `terminal_probe::DEFAULT_TIMEOUT` 同值——窗内已见应答却不成对即判否） */
export const APPLE_TERMINAL_PROBE_FAST_TIMEOUT_MS = 250;

/** 探针慢截止（ms；窗内零应答时的最终上限——慢链路上应答在途） */
export const APPLE_TERMINAL_PROBE_SLOW_TIMEOUT_MS = 1000;

/** 探针查询串：DA1（主设备属性）+ DA2（备设备属性） */
export const TERMINAL_IDENTITY_QUERY = '\x1b[c\x1b[>c';

/** 探针读入缓冲上限（字符——与 codex `MAX_STARTUP_PROBE_BYTES` 同值 64 KiB；超限即判否，防巨量粘贴撑爆窗） */
const MAX_PROBE_BUFFER_CHARS = 64 * 1024;

/** 单条设备属性载荷扫描上限（与 codex `MAX_TERMINAL_CSI_BYTES` 同值 64——超长即非应答） */
const MAX_DA_PAYLOAD_CHARS = 64;

/** 消解输入（全可选——缺席即该级不参与） */
export interface TranscriptModeInputs {
  /** CLI 旗：`--no-alt-screen` 布尔旗显式给出即强制 inline（与 Codex 同名——期 3 后成为逃生口） */
  readonly cli?: { readonly noAltScreen?: boolean };
  /** env 面（宿主装配位显式传入 `options.env ?? process.env`——内核零隐式读） */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** settings 持久键（只存取与形校验：非 boolean 忽略点名——`animations` 律同形） */
  readonly settings?: { readonly fullscreenTranscript?: unknown };
  /** 平台（`process.platform`——终端限制闸判据；win32 期 3 前恒 inline） */
  readonly platform?: string;
  /** 启动探针判得的 Apple Terminal over SSH 标志（true 时终端限制闸压回 inline） */
  readonly appleTerminalOverSsh?: boolean;
}

/** env 原值四分类（无效值点名 warn 的判定位——B10 接线消费；`animations` env 同律「无效值 warn 点名走持久」） */
export type TranscriptModeEnvClass = 'owned' | 'inline' | 'unset' | 'invalid';

/** 非空环境变量判（去首尾空白后长度 > 0） */
function hasNonEmptyEnv(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

/**
 * env 原值分类：`'1'` → owned、`'0'` → inline、缺席 / 空串 → unset（视同未设走下一级）、
 * 其余 → invalid（不消费、落 settings——点名 warn 归装配位）。
 */
export function classifyTranscriptModeEnv(raw: string | undefined): TranscriptModeEnvClass {
  if (raw === undefined || raw === '') return 'unset';
  if (raw === '1') return 'owned';
  if (raw === '0') return 'inline';
  return 'invalid';
}

/**
 * 模式消解详情（优先级：配置偏好 `CLI > env > settings > 缺省 inline`，再过终端限制闸）。
 *
 * 终端限制优先于配置偏好（codex `transcript_mode.rs:13-19`）：
 * 1. `platform === 'win32'` 恒 inline（偏好为 owned 时记 `degradedReason: 'win32'`）；
 * 2. `appleTerminalOverSsh === true` 恒 inline（偏好为 owned 时记
 *    `degradedReason: 'apple-terminal-over-ssh'`，由宿主首画后发一次性告知）；
 * 3. 配置偏好本为 inline（缺省、env=0、settings false 或 `--no-alt-screen`）时不记降级原因
 *    ——用户已主动选择原生滚动，不发多余降级提示。
 */
export function resolveTranscriptModeDetail(input: TranscriptModeInputs = {}): TranscriptModeResolution {
  let configuredMode: TranscriptMode = 'inline';
  if (input.cli?.noAltScreen === true) {
    configuredMode = 'inline';
  } else {
    const envClass = classifyTranscriptModeEnv(input.env?.[TRANSCRIPT_MODE_ENV]);
    if (envClass === 'owned') {
      configuredMode = 'owned';
    } else if (envClass === 'inline') {
      configuredMode = 'inline';
    } else {
      const setting = input.settings?.fullscreenTranscript;
      configuredMode = typeof setting === 'boolean' && setting ? 'owned' : 'inline';
    }
  }

  if (input.platform === 'win32') {
    return configuredMode === 'owned' ? { mode: 'inline', degradedReason: 'win32' } : { mode: 'inline' };
  }
  if (input.appleTerminalOverSsh === true) {
    return configuredMode === 'owned'
      ? { mode: 'inline', degradedReason: 'apple-terminal-over-ssh' }
      : { mode: 'inline' };
  }
  return { mode: configuredMode };
}

/**
 * 模式消解（优先级：终端限制闸 > CLI > env > settings > 缺省 inline）。
 *
 * 复用 `resolveTranscriptModeDetail` 单源，只返最终模式。
 */
export function resolveTranscriptMode(input: TranscriptModeInputs = {}): TranscriptMode {
  return resolveTranscriptModeDetail(input).mode;
}

/**
 * 是否应发起 Apple Terminal over SSH 设备属性探针（环境前置门，零 IO）。
 *
 * 对偶 codex `terminal_probe.rs:313-317`（SSH 在场 ∧ 无复用器），复用器判法取 berry 既有口径：
 * 1. 经 SSH 连接（`SSH_TTY` 或 `SSH_CONNECTION` 任一非空）；
 * 2. 无复用器——tmux（`TMUX` / `TMUX_PANE` 任一非空）与 zellij（`ZELLIJ` / `ZELLIJ_SESSION_NAME` /
 *    `ZELLIJ_VERSION` 任一非空）两族、`STY` 在场、`TERM` 为 `dumb` 或以 `screen` / `tmux` 起头——
 *    四判与 R105 `detectHyperlinkCarrier`（`backend/terminal-detection.ts`）逐形同判（判据分表、
 *    各持一份——驱动层不反向 import `backend/`）；较 codex `detect_multiplexer` 为超集。
 *    复用器内应答来自复用器而非真终端，判别无意义；`dumb` 终端不应答设备属性，探了只白等。
 * 显式不依赖 `TERM_PROGRAM`（经 SSH 登录远端时常缺失或非真值）。
 */
export function shouldProbeAppleTerminalOverSsh(env: Readonly<Record<string, string | undefined>>): boolean {
  const ssh = hasNonEmptyEnv(env.SSH_TTY) || hasNonEmptyEnv(env.SSH_CONNECTION);
  if (!ssh) return false;
  if (hasNonEmptyEnv(env.TMUX) || hasNonEmptyEnv(env.TMUX_PANE)) return false;
  if (env.STY !== undefined) return false;
  if (hasNonEmptyEnv(env.ZELLIJ) || hasNonEmptyEnv(env.ZELLIJ_SESSION_NAME) || hasNonEmptyEnv(env.ZELLIJ_VERSION)) {
    return false;
  }
  const term = env.TERM ?? '';
  if (term === 'dumb' || term.startsWith('screen') || term.startsWith('tmux')) return false;
  return true;
}

/**
 * 从原始终端回传中抽取首个匹配前缀的**完整**设备属性载荷（对偶 codex
 * `terminal_identity.rs:10-31`）：按 ESC 切段逐段判，跳过 bracketed paste
 * （`ESC[200~` 至 `ESC[201~`）内的段落——防粘贴文本冒充终端回传；前缀后 64 字符内
 * 首个终结字节（`0x40`–`0x7e`）须为 `c` 才算应答，否则本段非应答、继续看后续段。
 */
function extractDeviceAttributesPayload(input: string, prefix: '[?' | '[>'): string | null {
  let insidePaste = false;
  const parts = input.split('\x1b');
  for (let i = 1; i < parts.length; i++) {
    const seq = parts[i]!;
    if (seq.startsWith('[200~')) {
      insidePaste = true;
      continue;
    }
    if (seq.startsWith('[201~')) {
      insidePaste = false;
      continue;
    }
    if (insidePaste || !seq.startsWith(prefix)) continue;
    const payload = seq.slice(prefix.length);
    const limit = Math.min(payload.length, MAX_DA_PAYLOAD_CHARS);
    for (let j = 0; j < limit; j++) {
      const code = payload.charCodeAt(j);
      if (code >= 0x40 && code <= 0x7e) {
        // 终结字节非 c（如 `?7u`、`>4;2m`）——本段不是设备属性应答，继续看后续段
        //（同段内其后的字节不算新应答起点：codex 用例「unrelated_csi_replies_cannot_consume_typed_text」）
        if (code === 0x63 /* 'c' */) return payload.slice(0, j);
        break;
      }
    }
  }
  return null;
}

/** 主备设备属性载荷对（`null` = 该属性缺席或残缺） */
function deviceAttributePayloads(input: string): {
  readonly primary: string | null;
  readonly secondary: string | null;
} {
  return {
    primary: extractDeviceAttributesPayload(input, '[?'),
    secondary: extractDeviceAttributesPayload(input, '[>'),
  };
}

/**
 * 判别原始终端输入中是否为 Apple Terminal 的设备属性签名（三态；匹配律对偶 codex
 * `terminal_identity.rs:4-8`，用例表照搬 `terminal_identity_tests.rs`）：
 * - 主设备属性 DA1（`ESC[?<载荷>c`）为 `1;2` 且备设备属性 DA2（`ESC[><载荷>c`）为 `1;95;0` → `true`；
 * - 两者齐全但值不符 → `false`（xterm 的 DA1 同为 `1;2` 而 DA2 如 `0;95;0`——成对才不误判）；
 * - 任一缺失或残缺 → `null`（未知——探针继续等待，截止落否由探针件裁）。
 */
export function isAppleTerminalDeviceAttributes(input: string): boolean | null {
  const { primary, secondary } = deviceAttributePayloads(input);
  if (primary === null || secondary === null) return null;
  return primary === '1;2' && secondary === '1;95;0';
}

/**
 * 若 `seq`（ESC 之后的内容）以本探针的 DA1 / DA2 **完整**应答起头，返回应答终结字节之后的
 * 残余字节（应答与按键同段到达时不丢按键）；否则返回 `null`（非应答——调用方原样保留）。
 */
function stripDaReplyPrefix(seq: string): string | null {
  const prefix = seq.startsWith('[?') ? '[?' : seq.startsWith('[>') ? '[>' : null;
  if (prefix === null) return null;
  const payload = seq.slice(prefix.length);
  const limit = Math.min(payload.length, MAX_DA_PAYLOAD_CHARS);
  for (let j = 0; j < limit; j++) {
    const code = payload.charCodeAt(j);
    if (code >= 0x40 && code <= 0x7e) return code === 0x63 /* 'c' */ ? payload.slice(j + 1) : null;
  }
  return null; // 未闭合的残缺应答不属本探针可判范围——原样保留
}

/**
 * 剔除探针窗内收到的**本探针应答**（DA1 / DA2 完整形，bracketed paste 内不剔），其余字节
 * 原序保留——产物即待回放给主输入路的字节（启动期键入不丢；对偶 codex `startup_replay.rs`）。
 */
export function stripDeviceAttributeReplies(input: string): string {
  const parts = input.split('\x1b');
  let out = parts[0] ?? '';
  let insidePaste = false;
  for (let i = 1; i < parts.length; i++) {
    const seq = parts[i]!;
    if (seq.startsWith('[200~')) insidePaste = true;
    else if (seq.startsWith('[201~')) insidePaste = false;
    else if (!insidePaste) {
      const remainder = stripDaReplyPrefix(seq);
      if (remainder !== null) {
        out += remainder;
        continue;
      }
    }
    out += '\x1b' + seq;
  }
  return out;
}

/** 探针选项（时长注入面——测试用短值） */
export interface ProbeAppleTerminalOptions {
  /** 快截止（ms；缺省 250）——窗内已见任一完整设备属性应答却不成对即在此刻判否 */
  readonly fastTimeoutMs?: number;
  /** 慢截止（ms；缺省 1000；不小于快截止）——窗内零应答时的最终上限 */
  readonly slowTimeoutMs?: number;
}

/** 探针回执 */
export interface AppleTerminalProbeOutcome {
  /** 仅当窗内收齐 Apple Terminal 主备设备属性对才为 true；其余（他牌终端成对应答 / 超时 / 异常）均为 false */
  readonly appleTerminal: boolean;
  /** 窗内收到、不属于本探针应答的字节（原序——按键、粘贴与他源回传；须回放给主输入路） */
  readonly replay: string;
}

/**
 * 启动期一次性短探针：向 TTY 发 DA1 + DA2，判定是否为 Apple Terminal over SSH。
 *
 * 契约：
 * - 仅在主循环尚未起跑、`io` 无并发 `onInput` 监听时由宿主调用；
 * - 先切 raw 再写查询（防 cooked 态 ECHOCTL 把应答回显上屏），结算后在 `finally` 复原先验
 *   raw 态，监听与定时器必然清理；
 * - 结算点五类：成对应答（无论真假）到齐即刻落定；快截止时已有完整应答却不成对即判否；窗内
 *   零应答延到慢截止判否（慢截止自探针起算，不随快定时器迟到漂移）；写出异常与窗内缓冲超
 *   64 KiB 即刻保守判否（失败形全量回放窗内字节）——任何失败形态都不炸启动。
 * - 已知边界（登记不修）：任一形收口时仍在途的尾随应答——落在 `backend.start()` 前的 cooked 窗
 *   则先被内核回显一行、进屏后仍送达主输入路（DA1 形可能令键盘协议哨兵误落 legacy 轨），落在
 *   进屏后则只入主输入路。不取「探针起 raw 恒持到后端接管」——那须让后端 `start` 记到的先验
 *   raw 态失真。
 */
export async function probeAppleTerminalOverSsh(
  io: TerminalIO,
  options: ProbeAppleTerminalOptions = {},
): Promise<AppleTerminalProbeOutcome> {
  const fastMs = Math.max(0, options.fastTimeoutMs ?? APPLE_TERMINAL_PROBE_FAST_TIMEOUT_MS);
  const slowMs = Math.max(fastMs, options.slowTimeoutMs ?? APPLE_TERMINAL_PROBE_SLOW_TIMEOUT_MS);
  let wasRaw = false;
  let rawTouched = false;
  try {
    wasRaw = io.isRaw();
    io.setRawMode(true);
    rawTouched = true;
    return await new Promise<AppleTerminalProbeOutcome>((resolve) => {
      const startedAt = Date.now();
      let settled = false;
      let buffer = '';
      let timer: NodeJS.Timeout | undefined;
      let unsubscribe: (() => void) | undefined;
      const finish = (appleTerminal: boolean): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        // 退订与 resolve 必达：退订柄抛错也不得令探针悬死（raw 复原在 finally——产线退订不抛，防御位）
        try {
          unsubscribe?.();
        } finally {
          resolve({ appleTerminal, replay: stripDeviceAttributeReplies(buffer) });
        }
      };
      unsubscribe = io.onInput((chunk) => {
        if (settled) return;
        buffer += chunk;
        // 单边应答到场不触发结算——非 Apple 终端若见 DA1 即判否，其后的 DA2 应答会落在 raw 复原
        // 之后、被内核 ECHOCTL 回显上屏（07 篇 L210 进屏序律同一病灶）
        const { primary, secondary } = deviceAttributePayloads(buffer);
        if (primary !== null && secondary !== null) {
          finish(primary === '1;2' && secondary === '1;95;0');
          return;
        }
        // 缓冲超限即刻判否（防巨量粘贴撑爆窗——失败形全量回放）
        if (buffer.length >= MAX_PROBE_BUFFER_CHARS) finish(false);
      });
      timer = setTimeout(() => {
        timer = undefined;
        // 快截止：已有完整应答（终点字节 c 已到）却不成对 → 判否（不应答 DA2 的终端不受罚；
        // 残缺序列按零应答计——不计「已见」）
        const { primary, secondary } = deviceAttributePayloads(buffer);
        if (primary !== null || secondary !== null) {
          finish(false);
          return;
        }
        // 窗内零应答：慢链路（应答在途）或不应答终端——延到慢截止再收口
        //（慢截止自探针起算：扣掉快定时器迟到的部分，快窗被拖长不多等）
        timer = setTimeout(
          () => {
            timer = undefined;
            finish(false);
          },
          Math.max(0, slowMs - (Date.now() - startedAt)),
        );
      }, fastMs);
      try {
        io.write(TERMINAL_IDENTITY_QUERY);
      } catch {
        // 写出异常即刻保守判否（终端在探针窗内断开等）
        finish(false);
      }
    });
  } catch {
    // 订阅 / 几何等同步位抛错——保守判否、零回放（未能起监听即无窗内字节可还）
    return { appleTerminal: false, replay: '' };
  } finally {
    if (rawTouched) {
      try {
        io.setRawMode(wasRaw);
      } catch {
        // 终端在探针窗内断开时恢复 raw 失败静默忽略——主启动失败路自会收口
      }
    }
  }
}

/**
 * 回放状态机（两种适配器壳共用）：探针窗内字节 + **持有期**字节一并回放给**首个**输入订阅者
 * （投递资格记在「当前订阅者」上：同一同步段内多订阅并存时由后订阅者接管、回放只投一次——产线
 * `onInput` 订阅者唯一〔引擎与终退排空吞处理器不同挂〕，「首个」与「当前」两读法同义）。
 *
 * 持有期 = 适配器构造起到首个输入订阅之间。构造即挂内层监听（持有监听），期间收到的字节
 * 并入待回放——探针期 stdin 已进入 flowing 态，撤监听后到达的字节若无监听接会被直接丢弃
 * （Node 流语义——真 pty 实测：撤 `data` 监听后写入的字节永不送达后续订阅者）；持有监听
 * 消除「探针撤监听 → 后端订阅」之间的字节丢失窗（启动期键入不丢）。首订阅时撤持有监听、
 * 直连内层，待回放字节经微任务先行投递（微任务先于下一轮 I/O 回调——窗内字节恒先于实时
 * 字节到账）；首个订阅者在投递前已撤则留待下一个订阅者。
 *
 * 已知边界（登记不修）：剔除应答后左邻余量与右邻余量直接相接——左邻恰以未配对的 lone-ESC
 * 结尾、应答后又紧跟键入时，回放串里 lone-ESC 与其后键入粘连（解码为 alt 修饰键，Esc 丢失）。
 * 成因是窗内毫秒级竞窗（用户按 Esc 与应答到达同拍），任何剔除形都须改写字节序才能规避。
 */
class ReplayState {
  /** 待回放字节（探针窗内字节 + 持有期字节，原序累计） */
  private pending: string;
  /** 持有监听退订柄（构造即挂——首订阅时撤） */
  private holderUnsubscribe: (() => void) | null;
  private armed = false;
  /** 当前订阅者（订阅即换手；撤订且无后继即置空——投递微任务只认它） */
  private current: { readonly listener: (data: string) => void } | null = null;

  constructor(inner: TerminalIO, replay: string) {
    this.pending = replay;
    this.holderUnsubscribe = inner.onInput((chunk) => {
      this.pending += chunk;
    });
  }

  /** 订阅输入：首订阅先撤持有监听再直连内层（同一同步段内无 I/O 回调——两监听无同挂期，零重复投递） */
  subscribe(inner: TerminalIO, listener: (data: string) => void): () => void {
    // 每次订阅一枚独立令牌（同一函数重复订阅也各算各的——先撤的一笔不得清掉后继的投递资格）
    const entry = { listener };
    this.current = entry;
    this.holderUnsubscribe?.();
    this.holderUnsubscribe = null;
    const unsubscribe = inner.onInput(listener);
    this.armReplay();
    return () => {
      if (this.current === entry) this.current = null;
      unsubscribe();
    };
  }

  /** 排一次微任务投递（同一同步段内至多排一次；投递时无订阅者或无待回放字节即空转——无人接则留待下次订阅再排） */
  private armReplay(): void {
    if (this.armed) return;
    this.armed = true;
    queueMicrotask(() => {
      this.armed = false;
      const target = this.current;
      if (target === null || this.pending === '') return;
      const head = this.pending;
      this.pending = '';
      target.listener(head);
    });
  }
}

/**
 * 通用回放适配器壳：七动词原样委托内层 `io`，`onInput` 走回放状态机。
 * 仅供内层**不是**真终端适配器时使用（注入 IO 的测试形）。
 */
class ReplayingTerminalIO implements TerminalIO {
  private readonly replay: ReplayState;

  constructor(
    private readonly inner: TerminalIO,
    replay: string,
  ) {
    this.replay = new ReplayState(inner, replay);
  }

  write(data: string): void {
    this.inner.write(data);
  }

  size(): { columns: number; rows: number } {
    return this.inner.size();
  }

  setRawMode(enable: boolean): void {
    this.inner.setRawMode(enable);
  }

  isRaw(): boolean {
    return this.inner.isRaw();
  }

  pause(): void {
    this.inner.pause();
  }

  resume(): void {
    this.inner.resume();
  }

  onResize(listener: () => void): () => void {
    return this.inner.onResize(listener);
  }

  onInput(listener: (data: string) => void): () => void {
    return this.replay.subscribe(this.inner, listener);
  }
}

/**
 * 真终端回放适配器壳：内层是 `ProcessTerminalIO` 时用本壳——**必须保持 instanceof 身份**。
 *
 * 引擎与两枚驱动的四处硬退复原钩（`Engine.armExitRestore`、`InlineDriver.armExitRestore` /
 * `armSuspendExitRestore`、`OwnedDriver.armSuspendExitRestore`）以 `instanceof ProcessTerminalIO`
 * 判「真终端 / 注入 io」，通用包装器会令四处守卫一律按注入 io 早退——崩溃与硬退（`exit(1)`、
 * SIGINT 二击 `exit(130)`）不经 closer 时终端留在备屏与模式态（07 篇 L210 process exit 兜底
 * 执法位；落码冷读首轮 S1，真 pty 实证）。七动词全部直委托内层实例。
 */
class ReplayingProcessTerminalIO extends ProcessTerminalIO {
  private readonly replay: ReplayState;

  constructor(
    private readonly inner: ProcessTerminalIO,
    replay: string,
  ) {
    super();
    this.replay = new ReplayState(inner, replay);
  }

  override write(data: string): void {
    this.inner.write(data);
  }

  override size(): { columns: number; rows: number } {
    return this.inner.size();
  }

  override setRawMode(enable: boolean): void {
    this.inner.setRawMode(enable);
  }

  override isRaw(): boolean {
    return this.inner.isRaw();
  }

  override pause(): void {
    this.inner.pause();
  }

  override resume(): void {
    this.inner.resume();
  }

  override onResize(listener: () => void): () => void {
    return this.inner.onResize(listener);
  }

  override onInput(listener: (data: string) => void): () => void {
    return this.replay.subscribe(this.inner, listener);
  }
}

/**
 * 包一层输入回放（探针跑过之后恒包——窗内无键入亦然：持有监听本身即防丢失窗）：
 * 后端经本适配器订阅输入时，先收到探针窗内与持有期字节，再收实时字节。
 * 内层是真终端适配器时取其子类壳——保 `instanceof` 身份（硬退复原钩可武装，见壳注）。
 */
export function withReplayedInput(io: TerminalIO, replay: string): TerminalIO {
  return io instanceof ProcessTerminalIO
    ? new ReplayingProcessTerminalIO(io as ProcessTerminalIO, replay)
    : new ReplayingTerminalIO(io, replay);
}
