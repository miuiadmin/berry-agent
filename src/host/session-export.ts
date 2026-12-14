/**
 * host/session-export —— 会话导出拼装单源（07 §4.1 命令面增补批 C2；
 * 07 §5 sessions 行 CLI 对等位——05 §3.4 点名 CLI 导出为 queryEvents 宿主面
 * 消费者。05 §5.1 导出/导入对偶动词面批扩第二形态：`--format jsonl` 事件级
 * 金样形——事件信封原样全量流，import 第九动词的对偶产物）。
 *
 * 两消费面同一函数：TUI `/export` 通道命令（assembly 宿主级直注册）与 CLI
 * `berry sessions export <id>`——拼装/落盘/回执文本三面同源，消费腿
 * {@link runSessionExportCommand} 只差装配位注入的 seam（数据目录/行面
 * 读/事件源/焦点位）。
 *
 * 两形态分账（缺省 markdown 呈现形完全不变——最小扩面）：
 *  - **markdown（呈现形）**：durable 事件日志投影（与 /history 同源族——
 *    deriveMessages 纯函数 fold，纯文本拼装零 TUI 渲染依赖）：轮次（user
 *    消息开节、assistant/toolResult 归节）+ thinking 折叠行 + 工具卡简行；
 *    **空会话 = 仅文档头骨架照落盘**（不拒——空壳导出亦是真答复）。
 *  - **jsonl（事件级金样形）**：首行 `_meta` 本体（裸对象——非
 *    `{"_meta":{…}}` 包裹形；导入身份闸对首行 header 直判 format，包裹形必
 *    拒——导出侧不得自产拒载形）`{format, version, exportedAt}`（epoch 毫
 *    秒；format/version 与身份闸 KNOWN_FORMAT/SUPPORTED_VERSION 单源共享），
 *    其后每行一条 SessionEvent 信封原样（type/seq/time/data/ignorable/
 *    surfaceOp/sourceEventSeqs——含被遮蔽历史的保真射界：surfaceOp 遮蔽载
 *    体随流走，不折叠不净化不重编；round-trip 经 import 四闸重建投影等价）。
 *
 * 落盘律（07 §4.1 逐件语义 7；两形态同形异扩展名）：
 * `数据目录/exports/<会话id>-<时间戳>.md|.jsonl`（时间戳 ISO 压形——冒号/点
 * 替换连字符，文件名安全）；回执 = 路径一行（/memory-export 同形）。会话 id
 * 恒为宿主铸 id（uuid v7 形——CLI/TUI 两腿均先判在场才落盘，用户串不可达
 * 文件名位）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SessionEvent } from '../contracts/index.js';
import { BaseError, isStandardMessage } from '../contracts/index.js';
import type { AgentMessage } from '../contracts/index.js';
import { sanitizeTitleText, sessionDisplayTitleOf } from '../persist/index.js';
import type { ContentBlock } from '../session/index.js';
import { KNOWN_FORMAT, SUPPORTED_VERSION, deriveMessages } from '../session/index.js';

/** /export 参数错误回执用法说明（旗标知识与本件旗标扫描同源位；菜单短描述见 assembly.ts） */
export const SESSION_EXPORT_USAGE =
  '用法：/export [会话id] [--format markdown|jsonl] —— 会话导出（不带 --format 即 markdown 形；jsonl = 事件级金样 JSONL，sessions import 的对偶产物；无参 = 当前会话；落盘 数据目录/exports/<会话id>-<时间戳>.md|.jsonl）';

/** 文档头行面元数据（窄面结构形——两消费面从 SessionRow 投影；零事件新会话无行 = 全缺席） */
export interface SessionExportMeta {
  readonly sessionId: string;
  /** 行面标题（缺席不落行） */
  readonly title?: string | undefined;
  /** 行面工作区根（缺席不落行） */
  readonly workspaceRoot?: string | undefined;
  /** 行面创建时刻（ms epoch；缺席不落行） */
  readonly createdAt?: number | undefined;
}

/** 导出输入（事件真源 + 行面元数据 + 导出时刻） */
export interface SessionExportInput {
  readonly events: readonly SessionEvent[];
  readonly meta: SessionExportMeta;
  /** 导出时刻（ms epoch——文档头「导出时间」与落盘文件名时间戳双消费；注入位 = 测试确定性） */
  readonly now: number;
}

/** 命令腿结果（ok=false 携人读失败文本——命令面是用户面不是异常面，/memory-export 同律） */
export interface SessionExportOutcome {
  readonly ok: boolean;
  readonly text: string;
}

/** 导出格式（05 §5.1 对偶动词面：markdown 呈现形既有缺省 / jsonl 事件级金样形本批新增） */
export type SessionExportFormat = 'markdown' | 'jsonl';

/**
 * markdown 拼装（纯函数——CLI/TUI 两消费面单源；测试直锁格式）。
 * 空事件 = 仅文档头骨架 + 尾换行（空壳导出亦是真答复）。
 */
export function renderSessionMarkdown(input: SessionExportInput): string {
  const lines: string[] = [];
  // —— 文档头骨架（行面元数据缺席不造行——零事件新会话同形）
  lines.push(`# 会话导出 \`${input.meta.sessionId}\``);
  // 标题净化（第五役 G6 存量行双保险）：写路物化已源头净化（firstQuestionSummaryOf
  // 经 sanitizeTitleText），此面兜旧码落库的脏 title——markdown 是终端外又一
  // 落屏载体（less/cat 呈看导出文件时逃逸序列可被终端解释）；净化归空
  //（不可见形态）诚实退行缺席（与 titleOf 兜底同族单源律）
  const cleanTitle = input.meta.title === undefined ? '' : sanitizeTitleText(input.meta.title);
  if (cleanTitle !== '') lines.push(`- 标题：${cleanTitle}`);
  if (input.meta.workspaceRoot !== undefined) lines.push(`- 工作区：${input.meta.workspaceRoot}`);
  if (input.meta.createdAt !== undefined) lines.push(`- 创建时间：${isoOf(input.meta.createdAt)}`);
  lines.push(`- 导出时间：${isoOf(input.now)}`);
  lines.push(`- 事件数：${input.events.length}`);

  const messages = deriveMessages(input.events);
  if (messages.length === 0) return `${lines.join('\n')}\n`; // 空会话——仅文档头照落盘
  lines.push('', '---', '');

  // —— 轮次分节：user 消息开新节；首条 user 前的先导消息（fork 种子缺失形/
  // 注入序）归「开头段」不编号（轮次语义 = 用户起问）
  let turn = 0;
  let sectionOpen = false;
  const openSection = (title: string): void => {
    if (sectionOpen) lines.push('');
    lines.push(`## ${title}`, '');
    sectionOpen = true;
  };
  for (const message of messages) {
    if (message.type === 'user') {
      turn += 1;
      openSection(`轮次 ${turn}`);
      // 注入归因注记（source 非 user 形——schedule/channel 等来源可辨）
      const sourceNote =
        message.source !== undefined && message.source !== '' && message.source !== 'user'
          ? `（source：${message.source}）`
          : '';
      lines.push(`**用户**${sourceNote}`, '', textOf(message.content), '');
      continue;
    }
    if (message.type === 'assistant') {
      if (!sectionOpen) openSection('开头段（先导用户消息前）');
      lines.push('**助手**', '');
      // 内容块按序：thinking 折叠行 / text 正文段（正文位同 title 消毒——见
      // foldLine/textOf 注记；text 块经 sanitizeBodyText 剥逃逸序列/控制字节）
      for (const block of message.content) {
        if (block.type === 'thinking') {
          lines.push(foldNote('thinking', block.thinking), '');
        } else if (block.type === 'text') {
          lines.push(sanitizeBodyText(block.text), '');
        } else {
          lines.push('（图像块——不落导出正文）', '');
        }
      }
      // 错误终态轮（stopReason=error 的失败说明——投影透传位）
      if (message.errorMessage !== undefined && message.errorMessage !== '') {
        lines.push(foldNote('错误', message.errorMessage), '');
      }
      // 工具卡简行（同一响应内发起的调用——参数折叠呈现）
      for (const call of message.toolCalls) {
        lines.push(`- 工具 \`${call.toolName}\`：${foldLine(call.arguments, 160)}`);
      }
      if (message.toolCalls.length > 0) lines.push('');
      continue;
    }
    // toolResult：简行（工具名来自配对补齐；错误结果带标记）
    if (!sectionOpen) openSection('开头段（先导用户消息前）');
    const mark = message.isError ? '（错误）' : '';
    lines.push(`- ◂ \`${message.toolName}\` 结果${mark}：${foldLine(textOf(message.output), 160)}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * jsonl 拼装（事件级金样形——05 §5.1 导出/导入对偶动词面；纯函数单源，
 * 测试直锁格式）。行律：
 *  - 首行 = `_meta` 本体（**裸对象**，非 `{"_meta":{…}}` 包裹形——导入身份
 *    闸 parseImportFile 对首行 header 直判 format，包裹形必拒，导出侧不得
 *    自产拒载形）；format/version 与身份闸常量单源共享（KNOWN_FORMAT /
 *    SUPPORTED_VERSION——round-trip 身份闭环的结构性保证），exportedAt =
 *    导出时刻 epoch 毫秒；
 *  - 其后每行一条 SessionEvent 信封**原样**（JSON.stringify 序列化——可选
 *    位 ignorable/surfaceOp/sourceEventSeqs 缺席天然省略）：含被遮蔽历史的
 *    保真射界（surfaceOp 遮蔽载体随流走，不折叠不净化不重编——markdown 形
 *    的呈现投影不携带遮蔽史，金样形以信封原样保真）；
 *  - 空会话 = 仅 _meta 首行（零事件行——空壳导出亦是真答复，同 markdown 形）。
 */
export function renderSessionJsonl(input: SessionExportInput): string {
  const lines: string[] = [];
  lines.push(JSON.stringify({ format: KNOWN_FORMAT, version: SUPPORTED_VERSION, exportedAt: input.now }));
  for (const event of input.events) {
    lines.push(JSON.stringify(event));
  }
  return `${lines.join('\n')}\n`;
}

/**
 * 落盘腿：`数据目录/exports/<会话id>-<时间戳>.md|.jsonl`（目录递归建；覆写同刻
 * 同名文件——时间戳含毫秒，实战不可撞）。返回落盘路径（回执/CLI 输出共用）。
 * format 缺省 markdown——既有调用面（TUI /export 与缺省 CLI）行为完全不变。
 *
 * 落盘律（05 §6.6 敏感产物落盘 0600——58 轮 L3-1）：会话导出明文承载操作者
 * 数据，建即 0600（与 diagnostics/ 姊妹族 {@link writeDiagnosticsFile} 同律）。
 */
export function writeSessionExport(
  dataDir: string,
  input: SessionExportInput,
  format: SessionExportFormat = 'markdown',
): string {
  const dir = join(dataDir, 'exports');
  mkdirSync(dir, { recursive: true });
  const body = format === 'jsonl' ? renderSessionJsonl(input) : renderSessionMarkdown(input);
  const path = join(dir, `${input.meta.sessionId}-${fileStampOf(input.now)}.${format === 'jsonl' ? 'jsonl' : 'md'}`);
  // 05 §6.6：mode 显式 0600（umask 022 下缺省 0644——敏感产物族仅属主可读写）
  writeFileSync(path, body, { encoding: 'utf8', mode: 0o600 });
  return path;
}

/**
 * 诊断反馈包落盘腿（05 §6.6 敏感产物落盘 0600——58 轮 L3-1）：
 * `数据目录/diagnostics/feedback-<时间戳>.md`（目录递归建；时间戳 = exports/
 * 同一 ISO 压形律 {@link fileStampOf}）。tui-entry /feedback 面 writeFile 闭包
 * 消费（原内联同形拷贝收口单源——fileStampOf 单源先例延伸）；诊断包明文承载
 * 操作者数据（会话事件快照/环境摘要/日志尾），建即 0600——与 writeSessionExport
 * （exports/）姊妹族同律。返回落盘路径（回执串在 tui-entry 侧拼装）。
 */
export function writeDiagnosticsFile(dataDir: string, content: string, now: number): string {
  const dir = join(dataDir, 'diagnostics');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `feedback-${fileStampOf(now)}.md`);
  // 05 §6.6：mode 显式 0600（umask 022 下缺省 0644——敏感产物族仅属主可读写）
  writeFileSync(path, content, { encoding: 'utf8', mode: 0o600 });
  return path;
}

/* ---------------- 命令腿（TUI /export 与 CLI sessions export 单源） ---------------- */

/**
 * 旗标扫描结果（05 §5.1 载体射界批——CLI 解析层与 TUI 装配位两解析层共调）：
 * ok=true 携剥后位置词 rest（命令腿只判「至多一位会话 id」）与可选 format 位；
 * ok=false 携人读错误句（与 cli.ts scanFlags 错误句面逐字一致——CLI 侧子串
 * 断言零迁移的结构性保证）。
 */
export type SessionExportFlagScan =
  | { readonly ok: true; readonly rest: readonly string[]; readonly format?: SessionExportFormat }
  | { readonly ok: false; readonly errorText: string };

/**
 * `--format` 值旗标扫描纯函数（05 §5.1 载体射界条款——旗标知识归命令件单源，
 * 与 SESSION_EXPORT_USAGE 同源位；**CLI 解析层专用**——TUI 装配位自 R68 起改走
 * 共享分词器 parseCommandArgs，CLI 层 `--` 解析与通道命令面分立不合并——双面
 * 分立随既有 --namespace 先例）。
 *
 * - 只认 `--format` 值旗标：消费下一词为值（不以 `--` 起头且非空串）；重复
 *   出现 last-wins；剥后其余词（含其他 `--` 词与裸 `--`）原样留 rest——本
 *   工具不做未知旗标执法（CLI 侧 scanFlags 二道执法、TUI 侧命令腿的「至多
 *   一位 id」既有判兜底）；
 * - 错误句面与 cli.ts scanFlags 逐字一致：缺值形 / 值域外两形（错误句是
 *   用户面——用户面禁替词不入句）。
 */
export function scanSessionExportFlags(argv: readonly string[]): SessionExportFlagScan {
  const rest: string[] = [];
  let format: SessionExportFormat | undefined;
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i] as string;
    if (tok !== '--format') {
      rest.push(tok); // 非 --format 词原样留（含未知 -- 词与裸 --）
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next === '' || next.startsWith('--')) {
      return { ok: false, errorText: '--format 须带值（后面要跟一个参数，空串不算）' };
    }
    if (next !== 'markdown' && next !== 'jsonl') {
      return { ok: false, errorText: `--format 值域外：${next}（合法值：markdown|jsonl）` };
    }
    format = next; // last-wins：重复出现取后者
    i++; // 值词已消费——跳过
  }
  return { ok: true, rest, ...(format !== undefined ? { format } : {}) };
}

/** 行面读窄面（SessionRow 结构子集——装配位从各自真源投影） */
export interface SessionExportRowLike {
  /** 显式题（05 §9 v13——与 firstQuestionSummary 两列独立，消费位经 sessionDisplayTitleOf 合并） */
  readonly title?: string | undefined;
  /** 首问快照档案列（05 §9 v13 专列） */
  readonly firstQuestionSummary?: string | undefined;
  readonly workspaceRoot?: string | undefined;
  readonly createdAt?: number | undefined;
}

/** /export 命令腿依赖（assembly / sessions-cmd 两装配位注入——seam 与 /plugins 命令同形） */
export interface SessionExportCommandDeps {
  /** 数据目录（null = 纯 memory 形无落盘位——诚实拒） */
  readonly dataDir: string | null;
  /** 行面元数据读（缺席 = 零事件新会话——文档头元数据行缺席照导出） */
  readonly rowOf: (sessionId: string) => SessionExportRowLike | undefined;
  /**
   * 事件真源取值器（双事实源序归装配位单源：驱动活体优先〔write-behind
   * 未 flush 事件也在场〕、库行回退 loadSession；undefined = 会话不在场）
   */
  readonly eventsOf: (sessionId: string) => readonly SessionEvent[] | undefined;
  /** 焦点会话现取（无参形真源——TUI 装配位注入；CLI 恒 null） */
  readonly focusedId: () => string | null;
  /** 导出格式（缺省 markdown——呈现形既有行为完全不变；jsonl = 事件级金样形） */
  readonly format?: SessionExportFormat;
  /** 时钟（缺省 Date.now——测试确定性注入位） */
  readonly now?: () => number;
}

/**
 * /export 命令腿（argv + 命令锚会话 → 回执文本；TUI / CLI 两消费单源）。
 * 会话解析序：显式 id 参 > 命令锚会话（args.sessionId——ix-2 dispatch 锚 =
 * 聚焦会话 ?? 启动会话）> focusedId 现取；三源皆空 = 无参形无焦点诚实拒。
 * 会话不在场 = SESSION_NOT_FOUND fail-loud 回执（既有错误码族——BaseError
 * 折文本同 /memory-export 律）。
 */
export async function runSessionExportCommand(
  argv: readonly string[],
  anchorSessionId: string | undefined,
  deps: SessionExportCommandDeps,
): Promise<SessionExportOutcome> {
  if (argv.length > 1) {
    return { ok: false, text: `参数过多（${argv.length} 个——至多一个会话 id）。\n${SESSION_EXPORT_USAGE}` };
  }
  const sessionId = argv[0] ?? anchorSessionId ?? deps.focusedId();
  if (sessionId === undefined || sessionId === null) {
    // 无参形诚实拒（07 §4.4 律七②机制词零入面——/compact 无焦点拒同族同构直白形）
    return {
      ok: false,
      text: `当前没有可导出的会话——/export 无参时作用于当前会话，先切换或选中会话再试。\n${SESSION_EXPORT_USAGE}`,
    };
  }
  const events = deps.eventsOf(sessionId);
  if (events === undefined) {
    // fail-loud 回执（既有错误码族——BaseError 码与人读原因直呈）
    const err = new BaseError(
      'SESSION_NOT_FOUND',
      `会话不存在（${sessionId}）——用 /sessions 查现有 id；新会话发出首条消息后才会保存`,
    );
    return { ok: false, text: `${err.code}：${err.message}` };
  }
  if (deps.dataDir === null) {
    return { ok: false, text: '数据目录缺席（纯 memory 形）——导出需要落盘位，此形不可用' };
  }
  const row = deps.rowOf(sessionId);
  // 展示题读路合并单源（05 §9 v13 分家③）：显式题优先、首问快照兜底——
  // 空串/两列均缺席视缺席不造行（零事件新会话同形）；jsonl 形不消费行面
  // 元数据（_meta 只有 format/version/exportedAt——保真射界 = 事件流 + 投影，
  // 行面 created/updated/title 不纳入），markdown 形沿用文档头三行
  const displayTitle = row !== undefined ? sessionDisplayTitleOf(row) : undefined;
  const path = writeSessionExport(
    deps.dataDir,
    {
      events,
      meta: {
        sessionId,
        ...(displayTitle !== undefined && displayTitle !== '' ? { title: displayTitle } : {}),
        ...(row?.workspaceRoot !== undefined ? { workspaceRoot: row.workspaceRoot } : {}),
        ...(row?.createdAt !== undefined ? { createdAt: row.createdAt } : {}),
      },
      now: deps.now?.() ?? Date.now(),
    },
    deps.format ?? 'markdown',
  );
  return { ok: true, text: `已导出 ${events.length} 事件 → ${path}` };
}

/* ---------------- 私用工具 ---------------- */

/**
 * ANSI 逃逸序列形（整段剥除集）——与 persist/store.ts 消毒单源同形（CSI /
 * OSC〔至 BEL 或 ST，截尾无终止符吞到串尾〕/ 传统式三形）。本地复制不共享
 * 常量：persist 公开面只出 sanitizeTitleText（title 单行折叠形），正文保形
 * 消毒是本件消费面——同律不同体（与 persist 件自注「物理层与呈现面同律
 * 不同体」同族）。
 */
const ANSI_ESCAPE_PATTERN = /\x1b(?:\[[\x20-\x3f]*[\x40-\x7e]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[\x20-\x2f]*[\x30-\x7e])/g;

/**
 * 控制字节与零宽字素剥除集（非空白 C0/C1/DEL + 零宽族六点——与
 * persist/store.ts 同形）：空白类 C0（\t\n\v\f\r）不入此集——正文多行保形
 * （\n 段落结构保留），与 title 位的空白折叠语义分立。
 */
const CONTROL_AND_ZERO_WIDTH_PATTERN = /[\x00-\x08\x0e-\x1f\x7f-\x9f\u00ad\u200b-\u200d\u2060\ufeff]/g;

/**
 * 导出正文消毒（title 位 sanitizeTitleText 的正文保形对应位——markdown 是
 * 终端外又一落屏载体，正文位与 title 位同载体同数据类：模型生成文本/用户
 * 输入/工具输出读的任意文件内容皆可内嵌逃逸序列，cat/less 呈看导出文件时
 * OSC 52 写剪贴板 / OSC 0 改窗题 / CSI 清屏可被终端解释）：
 *  1. 剥 ANSI 逃逸序列（三形整段——序列先于控制字节剥除，ESC 标记在位才
 *     认得出整段；先剥字节会毁标记漏出参数残段）；
 *  2. 剥非空白 C0/C1/DEL 控制字节与零宽字素族。
 * 空白全保形（不折叠）——正文是多行 markdown 段落，消毒只剥不可见形。
 */
function sanitizeBodyText(text: string): string {
  return text.replace(ANSI_ESCAPE_PATTERN, '').replace(CONTROL_AND_ZERO_WIDTH_PATTERN, '');
}

/** ISO 时间形态（ms epoch → 确定性串——测试可断言） */
function isoOf(ms: number): string {
  return new Date(ms).toISOString();
}

/** 落盘文件名时间戳（ISO 压形——冒号/点替换连字符，文件名安全） */
export function fileStampOf(ms: number): string {
  return isoOf(ms).replace(/[:.]/g, '-');
}

/**
 * 折叠行（消毒 → 空白折单行 + 帽 N 字符截断——thinking/错误说明/工具参数
 * 与结果简行共用；JS \s 不含 ESC/BEL/NUL/C1，故消毒须在 \s 折叠前显式做——
 * 帽也按消毒后可见字数计，隐形字节不占帽不计数）。
 */
function foldLine(text: string, cap: number): string {
  const flat = sanitizeBodyText(text).replace(/\s+/g, ' ').trim();
  return flat.length > cap ? `${flat.slice(0, cap)}…` : flat;
}

/**
 * 折叠注记行（`> [标记] 折叠文本` + 截断时长度注记——内容帽外全隐藏的诚实
 * 呈现；长度判据与注记数均按消毒后可见字数计——原始长含隐形字节时可见面
 * 未超帽即不注记，不虚报隐藏量）。
 */
function foldNote(mark: string, text: string): string {
  const clean = sanitizeBodyText(text);
  const folded = foldLine(clean, 120);
  return clean.length > 120 ? `> [${mark}] ${folded}（共 ${clean.length} 字）` : `> [${mark}] ${folded}`;
}

/**
 * 图片占位行文案构造（03 §10.4 剪贴板附件批注⑦ + 07 §4.1 L194 R67 编号形——
 * markdown 导出与 TUI transcript joinTextBlocks 两面同律）：image/image-ref 块
 * 按该消息内图序 1 起降 `[图片 #N]` 占位行——每块一行、图序保留、与文本段按
 * content 块序交织（导出正文 = 可读对话面，图以占位在场非静默丢失）。
 */
function imagePlaceholderLine(index: number): string {
  return `[图片 #${index}]`;
}

/**
 * 内容块数组 → 正文文本（text 块逐段消毒、thinking 不入正文；image/image-ref
 * 块降「[图片 #N]」占位行〔03 §10.4 剪贴板附件批注⑦ + R67——markdown 导出占位
 * 形与 TUI joinTextBlocks 同律〕；消毒保 \n\n 段落拼接形）。
 */
function textOf(content: string | readonly ContentBlock[]): string {
  if (typeof content === 'string') return sanitizeBodyText(content);
  const parts: string[] = [];
  let imageSeq = 0; // 该消息内图序（1 起——R67 同律）
  for (const block of content) {
    if (block.type === 'text') parts.push(sanitizeBodyText(block.text));
    // 图块占位：image 与 image-ref 引用块同降「[图片 #N]」占位行〔03 §10.4
    // 剪贴板附件批注⑦ + R67——markdown 导出占位形与 TUI joinTextBlocks 同律〕
    else if (block.type === 'image' || block.type === 'image-ref') {
      imageSeq += 1;
      parts.push(imagePlaceholderLine(imageSeq));
    }
  }
  return parts.join('\n\n');
}

/**
 * 末条 assistant 回复正文（挖掘 36 轮批 [2] `/copy` 数据源；2026-12-14 04 §2 L86 ④ 续写链拼接律）：
 * 与 /export 文档面单源 textOf 同律：text 块 '\n\n' 段连接 + 图块占位 + sanitizeBodyText 消毒。
 * 取末条**带正文** assistant 回复（纯 thinking/toolCall 轮空文跳过归更早轮；全空返 null 诚实缺席）；
 * 若同一回复因单次输出达到上限经 `source === 'length-continuation'` 串联多段 assistant，按正序无缝拼接
 * 整条续写链文本（纯思考截断起链视为空串、绝不混入前轮回复；工具调用截断经 toolResult 衔接不与残缺前文拼接）。
 */
export function lastResponseMarkdownOf(messages: readonly AgentMessage[]): string | null {
  let last: string | null = null;
  let chainText = '';
  let pendingContinuation = false;
  for (const message of messages) {
    if (!isStandardMessage(message)) continue;
    if (message.role === 'user') {
      if (message.source === 'length-continuation') {
        pendingContinuation = true;
      } else {
        pendingContinuation = false;
        chainText = '';
      }
      continue;
    }
    if (message.role !== 'assistant') {
      // toolResult 标志工具批衔接：下一条 assistant 属独立新轮，不与前文拼接
      pendingContinuation = false;
      chainText = '';
      continue;
    }
    const text = textOf(message.content as string | readonly ContentBlock[]);
    if (pendingContinuation) {
      pendingContinuation = false;
      chainText += text;
    } else {
      chainText = text;
    }
    if (chainText !== '') last = chainText; // 空文轮（无 text/图块）不算带正文——不覆盖前轮
  }
  return last;
}
