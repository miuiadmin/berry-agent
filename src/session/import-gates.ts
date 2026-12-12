/**
 * 导入四闸（05 篇 §5.1——金样导入/外部会话导入的统一门）。
 *
 * 身份闸（自描述格式）→ 词汇闸（逐事件过注册表）+ 消息形状闸（核心消息族
 * data 形状——词汇闸形状半句）→ 配对闸（离线 closer 预检）→ 洪水闸（会话
 * 增生限流）。四闸全过才允许建会话；洪水闸是进程态限速器，其余三闸是文件
 * 内容的纯校验。
 */
import { BaseError, isKnownEventType, type SessionEvent } from '../contracts/index.js';

/** 导入文件自描述头（JSONL 首行 _meta——格式身份与版本） */
export interface ImportMeta {
  /** 格式身份（本实现认识的闭集：'berry-agent/session'） */
  readonly format: string;
  /** 格式版本（整数递增；高于本实现支持版 = 降级运行拒开） */
  readonly version: number;
  readonly exportedAt?: number;
}

/**
 * 本实现认识的格式身份与支持版本（身份闸判据单源；导出面同源共享——
 * 05 §5.1 导出/导入对偶动词面：产物 _meta 的 format/version 与身份闸单源，
 * round-trip 身份闭环的结构性保证）。
 */
export const KNOWN_FORMAT = 'berry-agent/session';
export const SUPPORTED_VERSION = 1;

/** 解析出的导入物（meta + 事件体——供后续闸与建会话面消费） */
export interface ParsedImport {
  readonly meta: ImportMeta;
  readonly events: readonly SessionEvent[];
}

/**
 * 身份闸 + 解析：导入文件文本（JSONL——首行 _meta，其后每行一条 SessionEvent）。
 * 不认识的自描述拒载（SESSION_IMPORT_BAD_FORMAT，fail-loud 宁拒勿吞）；
 * 行级 JSON 解析失败同码（撕裂导出文件不可静默截半）。
 */
export function parseImportFile(text: string): ParsedImport {
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    throw new BaseError('SESSION_IMPORT_BAD_FORMAT', '导入文件为空（缺 _meta 自描述首行）');
  }
  let meta: unknown;
  try {
    meta = JSON.parse(lines[0]!);
  } catch (err) {
    throw new BaseError('SESSION_IMPORT_BAD_FORMAT', `_meta 首行非 JSON：${String(err)}`);
  }
  const header = meta as { format?: unknown; version?: unknown } | null;
  if (!header || typeof header !== 'object' || header.format !== KNOWN_FORMAT || header.version !== SUPPORTED_VERSION) {
    throw new BaseError(
      'SESSION_IMPORT_BAD_FORMAT',
      `导入文件自描述不认识：format=${String(header?.format)} version=${String(header?.version)}（本实现认识 ${KNOWN_FORMAT} v${SUPPORTED_VERSION}）`,
    );
  }
  const events: SessionEvent[] = [];
  for (let i = 1; i < lines.length; i++) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(lines[i]!);
    } catch (err) {
      throw new BaseError('SESSION_IMPORT_BAD_FORMAT', `第 ${i + 1} 行非 JSON（撕裂文件）：${String(err)}`);
    }
    const event = parsed as SessionEvent | null;
    if (!event || typeof event !== 'object' || typeof event.type !== 'string' || typeof event.seq !== 'number') {
      throw new BaseError('SESSION_IMPORT_BAD_FORMAT', `第 ${i + 1} 行非 SessionEvent 信封（缺 type/seq）`);
    }
    events.push(event);
  }
  return {
    meta: { format: KNOWN_FORMAT, version: SUPPORTED_VERSION },
    events,
  };
}

/**
 * 词汇闸：逐事件类型过词汇注册表——未知类型且未标 ignorable 的拒整批
 * （宁拒勿吞；ignorable 事件向前兼容放行）。
 */
export function vocabularyGate(events: readonly SessionEvent[]): void {
  for (const event of events) {
    if (isKnownEventType(event.type)) continue;
    if (event.ignorable === true) continue;
    throw new BaseError(
      'SESSION_UNKNOWN_EVENT_TYPE',
      `导入事件 seq#${event.seq} 类型 ${event.type} 未注册且未标 ignorable（拒整批）`,
    );
  }
}

/**
 * 消息形状闸（05 §5.1 词汇闸形状校验半句——规范笔 056ff25 已落 + 2026-10-04
 * 第十轮补笔射界扩 + 同日第十一轮补笔射界再扩三位）：词汇闸只认 type 注册面
 * 不看 data——外部文件坏形数据若过闸，重建/请求组装/导出消费位的错误现场
 * 远离导入位难归因。本闸把拦截钉在导入位（射界 = 核心消息族 + 工具族四词）：
 *  - assistant/message：content 须为块数组（Array.isArray）。**空数组放行**
 *    ——生产落账面（conversation wiring appendMessage）对 tool-only 响应
 *    filter 掉 toolCall 块后合法产空数组，金样回环不得误拒；崩溃判据是
 *    「非数组不可展开」非「空数组」（derive 自身在 tool/call 无缓冲兜底位
 *    同用空数组）。块数组元素细校（第十一轮补笔①——修前只查「是数组」块
 *    元素零校验）与 user/message 同判，见 assertContentBlocks。
 *  - user/message：content 须在场且为 string 或块数组（契约双形——string
 *    直通、块数组直通）；块数组同闸细校元素——每块须对象且 type 须字符串，
 *    text 块的 text 须字符串（消费面实读定粒度：导出面 textOf →
 *    sanitizeBodyText 的 .replace 位与预算刀 blockBytes 的字符串帽位对
 *    非字符串 text 裸 TypeError；块内其余键不预铺）。
 *  - tool/call：data 须对象（非 null 非数组——derive stepFold 展开位读
 *    data.toolCallId/name/arguments）且 name 须字符串（事件 data 实键名
 *    = name——derive 投影 toolName 位；钉形文「toolName」指投影位键）；
 *    arguments 须字符串（第十一轮补笔②——修前注将 arguments 概括在
 *    「其余键判形不预铺」内系错误事实锚：导出面 session-export.ts:123
 *    工具卡简行 foldLine(call.arguments, 160) 即字符串方法消费位，
 *    非字符串 arguments 在 .replace 链裸 TypeError，随批勘正）。
 *  - tool/result：data 须对象（非 null 非数组——derive 配对位读
 *    data.toolCallId）；content 须在场且为 string 或块数组（第十一轮补笔
 *    ③——契约双形；消费面 = 导出面 textOf(message.output) 字符串直通消毒、
 *    块数组遍历读块，缺席/非两形在遍历位裸 TypeError；块数组元素细校同
 *    assertContentBlocks 同判，粒度随消费面实读）。
 * 坏形抛 SESSION_IMPORT_BAD_FORMAT（消息携 seq 与词面——现场钉导入位）。
 */
export function messageShapeGate(events: readonly SessionEvent[]): void {
  for (const event of events) {
    if (event.type === 'assistant/message') {
      const content = (event.data as { content?: unknown } | null | undefined)?.content;
      if (!Array.isArray(content)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} assistant/message 的 data.content 须为块数组（实得 ${describeValue(content)}——重建消费面不可展开，导入位先拒）`,
        );
      }
      // 块数组元素细校（第十一轮补笔①——修前块元素零校验：坏形过全闸后
      // 导出面 renderSessionMarkdown 逐块 block.type 分派 + text 块
      // sanitizeBodyText(block.text) 的 .replace 位裸 TypeError；判粒度对齐
      // user/message 既有同判）
      assertContentBlocks(event, 'assistant/message', content);
    } else if (event.type === 'user/message') {
      const content = (event.data as { content?: unknown } | null | undefined)?.content;
      if (typeof content !== 'string' && !Array.isArray(content)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} user/message 的 data.content 须为字符串或块数组（实得 ${describeValue(content)}）`,
        );
      }
      // 块数组元素细校（第十轮补笔②——修前只查「是数组」不查元素形）
      if (Array.isArray(content)) {
        assertContentBlocks(event, 'user/message', content);
      }
    } else if (event.type === 'tool/call') {
      // 工具族射界扩（第十轮补笔①——修前四闸全过后 derive 展开位裸 TypeError）
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} tool/call 的 data 须为对象（实得 ${describeValue(event.data)}——derive 消费面展开位不可读）`,
        );
      }
      const name = (event.data as { name?: unknown }).name;
      if (typeof name !== 'string') {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} tool/call 的 data.name 须为字符串（实得 ${describeValue(name)}——投影 toolName 位）`,
        );
      }
      // arguments 字符串判（第十一轮补笔②——契约必填键；消费面 = 导出面
      // session-export.ts:123 工具卡简行 foldLine(call.arguments, 160) 的
      // 字符串方法链，非字符串裸 TypeError——修前此位零校验）
      const args = (event.data as { arguments?: unknown }).arguments;
      if (typeof args !== 'string') {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} tool/call 的 data.arguments 须为字符串（实得 ${describeValue(args)}——导出面 foldLine 折叠位 string 方法裸 TypeError）`,
        );
      }
    } else if (event.type === 'tool/result') {
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} tool/result 的 data 须为对象（实得 ${describeValue(event.data)}——derive 消费面配对位不可读）`,
        );
      }
      // content 判（第十一轮补笔③——修前零校验：契约双形 string | 块数组；
      // 消费面 = 导出面 textOf(message.output)——字符串直通消毒、块数组遍历
      // 读块，缺席/null/非两形在遍历位裸 TypeError）
      const content = (event.data as { content?: unknown }).content;
      if (typeof content !== 'string' && !Array.isArray(content)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} tool/result 的 data.content 须为字符串或块数组（实得 ${describeValue(content)}——导出面 textOf 不可读，导入位先拒）`,
        );
      }
      // 块数组元素细校（粒度随消费面 textOf 实读——同消息族同判）
      if (Array.isArray(content)) {
        assertContentBlocks(event, 'tool/result', content);
      }
    } else if (event.type === 'plan/mode') {
      // 计划准入态载荷形状校（05 §5.1 ③B 批：导入文件内 plan/* 事件照常经词汇闸与形状校载入——
      // 禁坏 state 词落库后致打开会话 foldPlanMode 永久抛错无法恢复）
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/mode 的 data 须为对象（实得 ${describeValue(event.data)}）`,
        );
      }
      const state = (event.data as { state?: unknown }).state;
      if (state !== 'inactive' && state !== 'pending' && state !== 'active' && state !== 'exit-pending') {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/mode 的 data.state 须为四值闭集之一（实得 ${describeValue(state)}）`,
        );
      }
    } else if (event.type === 'plan/reviewed') {
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/reviewed 的 data 须为对象（实得 ${describeValue(event.data)}）`,
        );
      }
      const outcome = (event.data as { outcome?: unknown }).outcome;
      if (outcome !== 'approve' && outcome !== 'keep' && outcome !== 'unknown') {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/reviewed 的 data.outcome 须为三值闭集之一（实得 ${describeValue(outcome)}）`,
        );
      }
    } else if (event.type === 'plan/approved') {
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/approved 的 data 须为对象（实得 ${describeValue(event.data)}）`,
        );
      }
      const sha256 = (event.data as { sha256?: unknown }).sha256;
      if (typeof sha256 !== 'string' || !PLAN_SHA256_RE.test(sha256)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/approved 的 data.sha256 须为 64 位小写 hex（实得 ${describeValue(sha256)}）`,
        );
      }
    } else if (event.type === 'plan/frozen-snapshot') {
      if (!isJsonObject(event.data)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/frozen-snapshot 的 data 须为对象（实得 ${describeValue(event.data)}）`,
        );
      }
      const sha256 = (event.data as { sha256?: unknown }).sha256;
      const bytes = (event.data as { bytes?: unknown }).bytes;
      if (typeof sha256 !== 'string' || !PLAN_SHA256_RE.test(sha256)) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/frozen-snapshot 的 data.sha256 须为 64 位小写 hex（实得 ${describeValue(sha256)}）`,
        );
      }
      if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 0) {
        throw new BaseError(
          'SESSION_IMPORT_BAD_FORMAT',
          `导入事件 seq#${event.seq} plan/frozen-snapshot 的 data.bytes 须为非负整数（实得 ${describeValue(bytes)}）`,
        );
      }
    }
  }
}

/** 计划快照 64 位小写十六进制 SHA-256 校验正则（05 §1.1 载荷闭集） */
const PLAN_SHA256_RE = /^[0-9a-f]{64}$/;

/**
 * 块数组元素细校（user/message 第十轮补笔 + assistant/tool-result 第十一轮
 * 补笔共用同判单源）：每块须对象且 type 须字符串（消费面按 type 分派——
 * 导出面 renderSessionMarkdown 逐块 block.type 位与 textOf 的 block.type
 * 比对位，null/非对象块读取即炸），text 块的 text 须字符串（消费面实读定
 * 粒度：导出面 textOf → sanitizeBodyText 的 .replace 位与预算刀 blockBytes
 * 的字符串帽位对非字符串 text 裸 TypeError）；块内其余键不预铺。
 */
function assertContentBlocks(event: SessionEvent, word: string, content: readonly unknown[]): void {
  for (let i = 0; i < content.length; i++) {
    const block: unknown = content[i];
    if (!isJsonObject(block)) {
      throw new BaseError(
        'SESSION_IMPORT_BAD_FORMAT',
        `导入事件 seq#${event.seq} ${word} 的 data.content 第 ${i} 块须为对象（实得 ${describeValue(block)}——重建消费面不可读）`,
      );
    }
    const typed = block as { type?: unknown; text?: unknown };
    if (typeof typed.type !== 'string') {
      throw new BaseError(
        'SESSION_IMPORT_BAD_FORMAT',
        `导入事件 seq#${event.seq} ${word} 的 data.content 第 ${i} 块的 type 须为字符串（实得 ${describeValue(typed.type)}——消费面按 type 分派）`,
      );
    }
    // text 块 text 键字符串判（消费面实读定粒度——见本函数 JSDoc）
    if (typed.type === 'text' && typeof typed.text !== 'string') {
      throw new BaseError(
        'SESSION_IMPORT_BAD_FORMAT',
        `导入事件 seq#${event.seq} ${word} 的 data.content 第 ${i} 块为 text 块但 text 须为字符串（实得 ${describeValue(typed.text)}——导出/预算消费位 string 方法裸 TypeError）`,
      );
    }
  }
}

/** JSON 对象判（非 null 非数组的 object——外部文件 data/块形状的判据基） */
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 坏形值人读（诊断面——缺席/null/数组/类型名四形） */
function describeValue(value: unknown): string {
  if (value === undefined) return '缺席';
  if (value === null) return 'null';
  return Array.isArray(value) ? '数组' : typeof value;
}

/**
 * 配对闸：turn/tool 配对完整性预检——导入前离线跑 closer 语义的反面：
 * 「缺闭合」可合成收形（recoverClosers 能处置）；「多余闭合」（end 无 start /
 * result 无 call / seq 断号）无法合成——拒载。seq 连续性同检（firstSeqBreak）。
 */
export function pairingGate(events: readonly SessionEvent[]): void {
  const breakAt = (() => {
    for (let i = 0; i < events.length; i++) {
      if (events[i]!.seq !== i) return i;
    }
    return null;
  })();
  if (breakAt !== null) {
    throw new BaseError(
      'SESSION_IMPORT_BAD_FORMAT',
      `导入事件 seq 不连续：位置 ${breakAt} 期望 seq ${breakAt} 实得 ${events[breakAt]!.seq}`,
    );
  }
  let turnDepth = 0;
  const seenCalls = new Set<string>();
  for (const event of events) {
    switch (event.type) {
      case 'turn/start':
        turnDepth += 1;
        break;
      case 'turn/end':
        turnDepth -= 1;
        if (turnDepth < 0) {
          throw new BaseError(
            'SESSION_IMPORT_BAD_FORMAT',
            `导入事件 seq#${event.seq} turn/end 无对应 start（多余闭合不可合成）`,
          );
        }
        break;
      case 'tool/call': {
        const id = (event.data as { toolCallId?: unknown } | null)?.toolCallId;
        if (typeof id === 'string') seenCalls.add(id);
        break;
      }
      case 'tool/result': {
        const id = (event.data as { toolCallId?: unknown } | null)?.toolCallId;
        if (typeof id === 'string' && !seenCalls.has(id)) {
          throw new BaseError(
            'SESSION_IMPORT_BAD_FORMAT',
            `导入事件 seq#${event.seq} tool/result 无前置 call（${id}——多余闭合不可合成）`,
          );
        }
        break;
      }
      default:
        break;
    }
  }
}

/**
 * 洪水闸（会话增生限流）：单进程滑动时间窗内导入/fork 新建会话数限速——防
 * 失控脚本（插件 bug 或用户脚本）以 fork 洪水填库。首版 100/分钟（05 §5.1）。
 * 超限抛 SESSION_SPAWN_RATE_LIMIT。时钟注入（测试假钟）；窗口态纯内存。
 */
export class SessionSpawnLimiter {
  private readonly windowMs: number;
  private readonly max: number;
  private readonly clock: () => number;
  /** 窗口内新建时间戳（滑动窗账本） */
  private readonly stamps: number[] = [];

  constructor(options?: { windowMs?: number; max?: number; clock?: () => number }) {
    this.windowMs = options?.windowMs ?? 60_000;
    this.max = options?.max ?? 100;
    this.clock = options?.clock ?? (() => Date.now());
  }

  /** 尝试占一个名额（超限抛；成功即记账） */
  acquire(): void {
    const now = this.clock();
    // 清窗：只留窗口内时间戳
    while (this.stamps.length > 0 && now - this.stamps[0]! >= this.windowMs) {
      this.stamps.shift();
    }
    if (this.stamps.length >= this.max) {
      throw new BaseError(
        'SESSION_SPAWN_RATE_LIMIT',
        `会话增生限流：窗口 ${this.windowMs}ms 内新建已达 ${this.max}（防 fork 洪水填库）`,
      );
    }
    this.stamps.push(now);
  }
}

/** 便捷面：导入文件全闸校验（身份 → 词汇 → 形状 → 配对；洪水闸由调用方在建会话位点执法） */
export function runImportGates(text: string): ParsedImport {
  const parsed = parseImportFile(text);
  vocabularyGate(parsed.events);
  messageShapeGate(parsed.events);
  pairingGate(parsed.events);
  return parsed;
}
