/**
 * 跨通道时刻/耗时格式单源（07 §4.1 V-0 注④整秒定值——任务行括号段 / turn
 * 收尾行 / 工具超时人读形三面真同源零分叉；formatClockHM 取消形时刻段同族
 * 收编）。原居 channels/tui/status/task-status-line，2026-10-02 TUI 视觉重设计
 * 批 V-2 笔 1 迁入：webui 客户端（DOM 类型面——不可拉 TUI engine/theme 图）
 * 与 tools（DAG 不邻 channels）双消费面所需，env-ref / redact 同律零新边纯件。
 *
 * 2026-10-04 收尾行段拼装双站单源化批扩域：run 收尾行段集/整行构造 + 用户面
 * 段串接（『 · 』间隔号）自本件供出——webui frames（runCloseLine）与
 * tui-backend（appendClosingLine）原为逐字同构双拷贝（连「段形随规范真源」
 * 注释都双份），自此段形知识单源。2026-10-06 部分观察加注升位收编：计数段
 * 尾注「（自本次接入起算）」的加注知识自 webui 段级 map 副本迁入
 * partialObserved 位（两通道零本地加注副本——判据归调用侧、词面归本件）。
 *
 * 2026-12-02 TUI 对标 Codex 批 R29/spec-95 翻档（07 篇 L302 真源段 + L345；
 * 03 §10.4 SPA 对端同笔）：成功形收尾行取对标来源形——`用时 <时长> · <完成
 * 时刻> · 工具 N 次 · 重试 N` 裸词面：①加回完成时刻段（formatCompletedClock
 * 三档 + 时制随系统钟设置 detectHourCycle）；②时长取 formatElapsedRecap（秒
 * 不补零、亚秒 `<1s`——formatElapsedCompact 的补零形仍是任务行括号段 /
 * 件卡耗时等其余消费面的既有格式，两者分职）；③文案标签门 >60s 两级制退役
 * （已知时长恒显标签）；④全宽 `──` 补齐形退役——缩进与 dim 归 TUI 渲染位
 * turnRecapLine、居中弱化归 SPA Transcript，本件只出词面。
 *
 * 2026-12-03 R99 收尾行残量（TUI 对标 Codex 批 3c 规范先行——07 篇 L302／L345
 * 与 03 篇 §10.4 同笔；对标来源 history_cell/separators.rs:102-141 `join(" • ")`
 * 与 :173-200 指标段）：成功形段间串接符 ` · ` 改 **` • `**；工具段携累计时长
 * `工具 N 次（<累计时长>）`，新增模型调用段 `模型 N 次（<累计时长>）`——
 * 段序 用时 / 完成时刻 / 工具 / 模型 / 重试；累计时长在场才出括号段（缺席 /
 * 零值不虚报）。WebSocket／TTFT／TBT 不做。
 */

/**
 * 紧凑耗时格式：0s（亚秒）/ Ns / Nm NNs / Nh NNm NNs——秒位两位补零
 * （1m 02s）、分级段不补（1h 00m 00s）。消费面 = 任务行括号段、件卡耗时、
 * 工具超时人读形（补零形是这些面的既有格式——R21「格式维持」）；收尾行
 * 自 2026-12-02 起改走 formatElapsedRecap。
 */
export function formatElapsedCompact(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 1) return '0s';
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (totalMin < 60) return `${totalMin}m ${String(sec).padStart(2, '0')}s`;
  const hours = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  return `${hours}h ${String(min).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

/**
 * 收尾行耗时格式（R29/spec-95——对标来源 separators.rs:112-120 `Worked for`
 * 形）：亚秒 `<1s` / `Ns` / `Nm Ns` / `Nh Nm Ns`——秒位**不补零**（1m 2s）、整分
 * 秒位 0 仍在场（1m 0s）、进时档分位不补零（1h 0m 5s）。整秒档（毫秒余数
 * 向下取整——durationMs 整秒定值）。
 */
export function formatElapsedRecap(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  if (seconds === 0) return '<1s';
  return `${seconds}s`;
}

/**
 * Unix 毫秒 → 24 小时制 HH:MM（本地时区——取消形收尾行时刻段双通道同源）。
 * 原两处逐字克隆（channels/tui/backend 收尾行 / webui 客户端取消回执），
 * 2026-10-03 V-4 扫描处置批收编单源（formatElapsedCompact 同族位）——
 * 双消费面（tui-backend 收尾行 / webui frames 取消回执）均已改引本源。
 * 取消形 `⏹ 对话已取消——14:32` 恒 24 小时制（R29/spec-95：取消回执非记账
 * 行、时刻段保留形维持——不随时制探测）。
 */
export function formatClockHM(unixMs: number): string {
  const d = new Date(unixMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 时制（完成时刻段消费——系统钟设置探测单源；取消形不涉） */
export type ClockHourCycle = 'h12' | 'h23';

/** 系统时制探测的 env 面（Node 侧传 process.env；浏览器侧不传——运行时缺省 locale） */
export interface HourCycleEnv {
  readonly LC_ALL?: string;
  readonly LC_TIME?: string;
  readonly LANG?: string;
}

/**
 * 系统时制探测（R29/spec-95「时制随系统钟设置」——对标来源 clock_format.rs
 * `ClockFormat::system()` 同义）：①env 优先序 LC_ALL → LC_TIME → LANG 取首个
 * 非空；C / POSIX / C.UTF-8 族 → 24 小时制（detect_time_locale 同判）；②其余
 * env locale 串归一 BCP 47（`en_US.UTF-8` → `en-US`：`_` 转连字符、剥
 * `@修饰` 与 `.编码`）交 Intl 解析 hourCycle；③env 全缺席 → 运行时缺省
 * locale 的 hourCycle。**未知偏好回退 24 小时制**（对标来源回退 12 小时制
 * ——本仓取消形 formatClockHM 恒 24 小时制，同屏两种制式并置失读，故取既有
 * 形承接）；Intl 拒收的坏形串同走回退不抛。JS 运行时只读得到 locale 级
 * 偏好（系统「24 小时制」开关位不进 Node Intl——诚实边界，呈现层不越权探测）。
 */
export function detectHourCycle(env: HourCycleEnv = {}): ClockHourCycle {
  const name = env.LC_ALL || env.LC_TIME || env.LANG || '';
  if (/^(c|posix)(\.|$)/i.test(name)) return 'h23';
  const locale = name === '' ? undefined : name.split('@')[0]!.split('.')[0]!.replace(/_/g, '-');
  try {
    // 合法但未知的 locale（如 xx_YY / und——Intl 无匹配条目时 Node 回落到宿主默认
    // 或根语言 und，ICU 根档是 12 小时制；Wave 1b 冷读闸甲-5）：supportedLocalesOf
    // 判空或解析结果落 und 均视同未知偏好，回退 24 小时制
    if (locale !== undefined && Intl.DateTimeFormat.supportedLocalesOf([locale]).length === 0) {
      return 'h23';
    }
    const resolved = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions();
    if (resolved.locale === 'und') return 'h23';
    return resolved.hourCycle === 'h11' || resolved.hourCycle === 'h12' ? 'h12' : 'h23';
  } catch {
    return 'h23'; // 坏形 locale 串（Intl RangeError）——回退既有 24 小时制
  }
}

/**
 * 完成时刻段（R29/spec-95——对标来源 separators.rs:123-135 三档）：当日只显
 * 时刻、同年非当日带月日、跨年带年；日期段取本仓既有数值形（MM-DD /
 * YYYY-MM-DD——会话选择器 / 调用记录时间戳同族）。时制：h23 = `HH:MM`
 * （formatClockHM 同形）；h12 = `h:MM AM/PM`（`%-I:%M %p` 同形——小时不补零、
 * 午夜与正午皆为 12）。nowMs = 「当日」判读基准钟（调用侧注入——TUI 注入钟
 * / SPA 到达时刻 now；缺席以完成时刻自身为基准 = 恒当日形）。
 */
export function formatCompletedClock(unixMs: number, nowMs?: number, hourCycle: ClockHourCycle = 'h23'): string {
  const d = new Date(unixMs);
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const time =
    hourCycle === 'h12'
      ? `${((d.getHours() + 11) % 12) + 1}:${pad2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`
      : formatClockHM(unixMs);
  const base = new Date(nowMs ?? unixMs);
  const sameDay =
    d.getFullYear() === base.getFullYear() && d.getMonth() === base.getMonth() && d.getDate() === base.getDate();
  if (sameDay) return time;
  const monthDay = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return d.getFullYear() === base.getFullYear() ? `${monthDay} ${time}` : `${d.getFullYear()}-${monthDay} ${time}`;
}

/**
 * 用户面段串接：各段以「 · 」（前后各一空格的全角间隔号）串接，空串段跳过
 * （调用侧按态拼段时守卫省写）。跨通道状态/数值段拼装单源——键位提示行域
 * （keys/hint.ts hintLine，07 §4.4 律三）语义独立不共用本件：律三钉的是
 * 「键名+动作词」行族，本件管数值/状态段族，两域各自单源。
 */
export function joinSegments(...segments: string[]): string {
  return segments.filter((segment) => segment !== '').join(' · ');
}

/** run 收尾行段集输入（耗时终值或诚实缺席 null——真源序折取在调用侧） */
export interface RunRecapInput {
  readonly durationMs: number | null;
  readonly toolCount: number;
  readonly retryCount: number;
  /**
   * 部分观察旗（收尾行中途附着计数段加注形——口径披露律）：true = 工具/重试
   * 计数是接入点起算的部分观察值（本屏未亲见 run 开头——切焦/页面加载中途
   * 接入）——计数段逐段尾注「（自本次接入起算）」不冒充整 run 口径；耗时/
   * 时刻段恒不加注（durationMs 载荷在场即服务端整 run 真值、缺席即诚实缺段
   * ——口径分立）。判据归调用侧（部分观察旗：计数在未见 agent_start 的窗内
   * 累加即置位、fresh agent_start 清位——TUI/webui 两通道同律），本件只收加注
   * 词面单源。缺席 = false（完整观察整 run 口径——向后兼容形）。
   */
  readonly partialObserved?: boolean;
  /**
   * 完成时刻（R29/spec-95——Unix 毫秒，本地时区呈现）：在场即出时刻段；null /
   * 缺席 = 时刻段诚实缺席（无终点时戳形）。真源 = run 终点时刻（TUI
   * runEndedAt / SPA agent_end 到达时刻）。
   */
  readonly completedAt?: number | null;
  /** 「当日」判读基准钟（Unix 毫秒；缺席 = 以 completedAt 自身为基准——恒当日形） */
  readonly nowMs?: number;
  /** 时制（缺席 = 24 小时制；系统钟设置随行由调用侧 detectHourCycle 探测后传入——本件纯函数零 env 读） */
  readonly hourCycle?: ClockHourCycle;
  /**
   * 工具累计时长毫秒（R99——`tool_execution_start/end` durationMs 的 run 级累计；
   * TUI 侧本地观察账〔注入钟起止差〕）：在场（> 0）即出 `工具 N 次（<累计时长>）`；
   * null / 缺席 / ≤0 = 括号段省（诚实缺席不虚报 0s）。
   */
  readonly toolDurationMs?: number | null;
  /**
   * 模型调用计数（R99——`llm/usage` 的 run 级次数；TUI 侧按 assistant 消息
   * message_end 计）：> 0 才出模型调用段。
   */
  readonly modelCallCount?: number;
  /** 模型调用累计时长毫秒（R99——`llm/usage` elapsedMs 的 run 级累计；TUI 侧本地观察账）：在场才出括号段 */
  readonly modelDurationMs?: number | null;
}

/** 收尾行段间串接符（R99——对标来源 separators.rs `join(" • ")`） */
const RECAP_SEGMENT_JOINER = ' • ';

/** 累计时长括号段（在场且 > 0 才出——缺席不虚报） */
function recapDurationParen(durationMs: number | null | undefined): string {
  return typeof durationMs === 'number' && durationMs > 0 ? `（${formatElapsedRecap(durationMs)}）` : '';
}

/**
 * run 收尾行段集构造（07 §4.1 V-0 注④族 + R29/spec-95——收尾行三面真同源）：
 * 用时/完成时刻/工具次数/重试四段序，段形随规范真源——**重试段无「次」
 * 字**；耗时/时刻/工具/重试各段缺席形（null / 零计数段省——「纯对话轮整行
 * 缺席」的双零判据在调用侧——本函数只管段集，双零入参返回其余在场段）。
 * 双站逐字同构收编：webui frames runCloseLine / tui-backend appendClosingLine
 * （2026-10-04）。部分观察加注（partialObserved 位）：计数段逐段尾注「（自
 * 本次接入起算）」（2026-10-06 自 webui 段级 map 加注副本升位收编——两通道
 * 零本地加注副本，词面单源自此）。
 */
export function runRecapSegments(input: RunRecapInput): string[] {
  // 部分观察尾注（口径披露律）：词面用「接入」——用户面直白词（内部机制词
  // 「附着」不入用户面正文）；耗时/时刻段恒不加注（口径分立——见字段注）
  const partialNote = input.partialObserved === true ? '（自本次接入起算）' : '';
  const segments: string[] = [];
  if (input.durationMs !== null) segments.push(`用时 ${formatElapsedRecap(input.durationMs)}`);
  if (typeof input.completedAt === 'number') {
    segments.push(formatCompletedClock(input.completedAt, input.nowMs, input.hourCycle ?? 'h23'));
  }
  // R99：工具段携累计时长括号段（在场才出）、模型调用段（计数 > 0 才出）——
  // 段序 用时 / 完成时刻 / 工具 / 模型 / 重试
  if (input.toolCount > 0)
    segments.push(`工具 ${input.toolCount} 次${recapDurationParen(input.toolDurationMs)}${partialNote}`);
  if ((input.modelCallCount ?? 0) > 0) {
    segments.push(`模型 ${input.modelCallCount} 次${recapDurationParen(input.modelDurationMs)}${partialNote}`);
  }
  if (input.retryCount > 0) segments.push(`重试 ${input.retryCount}${partialNote}`); // 段形随规范真源：重试段无「次」字
  return segments;
}

/**
 * run 收尾行整行（R29/spec-95 裸词面 → R99 段间 ` • `：`用时 1m 2s • 14:32 •
 * 工具 3 次（12s） • 模型 2 次（8s） • 重试 1`——`── ` 段头段尾壳与 >60s
 * 文案标签门两形退役）：缩进（2 列）与 dim 归 TUI
 * 渲染位 turnRecapLine（turn-recap 块载体）、居中弱化归 SPA Transcript；webui
 * 侧无色直用。已知时长恒显标签（≤60s 不再返回空串纯线——对标来源
 * separators.rs:37-47 只要有时长或完成时刻即出标签）。段集空时返回空串（调用
 * 侧双零判据已拦，此形仅防御）。
 */
export function runRecapLine(input: RunRecapInput): string {
  // R99：段间串接符 ` • `（对标来源 separators.rs join(" • ")）——与 joinSegments 的
  // 「 · 」串接族（括号段／键位提示行等）分域
  return runRecapSegments(input).join(RECAP_SEGMENT_JOINER);
}
