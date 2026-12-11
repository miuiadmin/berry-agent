/**
 * persist — SQLite 物理层 Store（05 篇 §6 物理存储 / §9 schema 的落码面）。
 *
 * 职责边界：本文件只做「表的读写与库的治理」——事件批写（含 FTS 同批对账与
 * sessions 行 upsert）/ 读原语（loadEvents 撕裂尾 heal、queryEvents 过滤维）/
 * store_state·credentials·model_catalog·incidents 四小面 / FTS 重建与抽样审计 /
 * 开库门禁序（版本链 + 备份 + 权限）。队列编舞（节流/退避/毒丸分类）在
 * write-behind.ts——两文件经 WriteTarget 窄接口耦合。
 */
import Database from 'better-sqlite3';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BaseError, getEventTypeMeta, type SessionEvent, type SessionOrigin } from '../contracts/index.js';
import { snapshotJsonValue } from '../session/index.js';
import { normalizeMigrations, type MigrationSpec } from './migrations.js';
import { ensureDataDir, MEMORY_DB_PATH, repairFileMode, resolveDataDir } from './paths.js';
import {
  decryptSecret,
  encryptSecret,
  ephemeralSecretKey,
  loadOrCreateSecretKey,
  loadSecretKey,
  SECRET_KEY_BASENAME,
  SECRET_KEY_LENGTH,
} from './secret-box.js';
import { APPLICATION_ID, CANONICAL_DDL, SCHEMA_VERSION } from './schema.js';

/** 会话登记信息（sessions 行身份列——enqueue 时快照，首登为准不回改） */
export interface SessionRegistration {
  /** 血缘形态（origin 闭集四值） */
  readonly origin: SessionOrigin;
  /** 血缘父会话（根会话 = undefined） */
  readonly parentId: string | undefined;
  /** 种子前缀长度 */
  readonly seedLength: number;
  /** 工作区根（「按 cwd 取最新会话」选取键；无工作区会话 = undefined） */
  readonly workspaceRoot: string | undefined;
  /** 标题（可空——显式题 only〔05 §9 v13 分家：registration 首登（headless 起源）/ updateSessionTitle 人面；首问快照在专列 first_question_summary，见 firstQuestionSummaryOf〕） */
  readonly title: string | undefined;
}

/** 写队列条目（write-behind → Store 的窄载荷：事件 + 所属会话登记快照） */
export interface EventWrite {
  readonly sessionId: string;
  readonly event: SessionEvent;
  readonly registration: SessionRegistration;
}

/** 毒丸隔离 durable 标记条目（persist_incidents 行——§6.3） */
export interface IncidentEntry {
  readonly time: number;
  readonly sessionId?: string;
  readonly seq?: number;
  readonly type?: string;
  readonly reason: string;
}

/**
 * write-behind 的写入目标窄接口（注入缝——测试用假目标编排断言；Store 是
 * 唯一真身实现）。
 */
export interface WriteTarget {
  /** 批写：单事务写一组条目（events + fts 同批 + sessions upsert + 连续性校验） */
  writeEvents(writes: readonly EventWrite[]): void;
  /** 行写：毒丸诊断模式下单条独立事务（失败原样抛，分类归 write-behind） */
  writeEventSingle(write: EventWrite): void;
  /** 毒丸记账：不落行但推进该会话游标（seq 连续律账面对齐——后续事件可续写） */
  accountDropped(sessionId: string, seq: number): void;
  /** 毒丸 durable 标记落账（persist_incidents 只增不删） */
  recordIncident(entry: IncidentEntry): void;
}

/** queryEvents 过滤维（05 §3.4：会话 id / 时间窗 / 类型 / seq 窗口 + 游标） */
export interface QueryEventsFilter {
  readonly sessionId?: string;
  readonly types?: readonly string[];
  readonly sinceMs?: number;
  readonly untilMs?: number;
  readonly fromSeq?: number;
  readonly toSeq?: number;
  /** 上限（缺省 1000，硬帽 10000——越帽值截到帽） */
  readonly limit?: number;
  /** 分页游标（上页 nextCursor 原样回传；null/undefined = 首页） */
  readonly cursor?: string | null;
}

/** queryEvents 结果（游标 = 下一页起点的不透明令牌；null = 无更多） */
export interface QueryEventsResult {
  readonly events: SessionEvent[];
  readonly nextCursor: string | null;
}

/** sessions 行读形态 */
export interface SessionRow {
  readonly id: string;
  /** 显式题 only（05 §9 v13 分家——registration.title 首登〔headless 起源〕/ updateSessionTitle 人面；首登不回改） */
  readonly title: string | undefined;
  /** 首问快照档案列（05 §9——写路物化〔v13 专列承载〕；读面合并见 sessionDisplayTitleOf） */
  readonly firstQuestionSummary: string | undefined;
  readonly origin: SessionOrigin;
  readonly parentId: string | undefined;
  readonly seedLength: number;
  readonly workspaceRoot: string | undefined;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly lastSeq: number;
  /** 归档时刻（53 轮件 B——v15 专列；undefined = 活跃；位翻非删行） */
  readonly archivedAt: number | undefined;
}

/** store_state 读形态 */
export interface StoreStateEntry {
  readonly key: string;
  readonly value: unknown;
  readonly kind: string;
  readonly expiresAt: number | undefined;
}

/** credentials 读形态（api_key 已解密——持有面在内存，勿外泄日志） */
export interface CredentialEntry {
  /** 归属域（'host' | 'plugin:<id>'——值域词面单源在 core:credentials 件，物理层不执法） */
  readonly namespace: string;
  readonly provider: string;
  readonly apiKey: string;
  readonly meta: unknown;
  readonly updatedAt: number;
}

/** model_catalog 行读形态 */
export interface ModelRow {
  readonly id: string;
  readonly provider: string;
  readonly label: string | undefined;
  readonly meta: unknown;
  readonly updatedAt: number;
}

/** FTS 抽样审计结果（05 §9 对账第三档——启动时抽样；发现缺口即全量重建） */
export interface FtsAuditResult {
  readonly checked: number;
  readonly mismatches: readonly { sessionId: string; expected: number; actual: number }[];
}

/** FTS 全量重建结果（派生物不修不补——重建即修复） */
export interface FtsRebuildResult {
  readonly sessions: number;
  readonly events: number;
}

/** 跨会话 FTS 命中行（05 §9 追记①——查询面限定解除：无 session 过滤；body 为索引投影原文，消费侧自切 snippet） */
export interface FtsGlobalHit {
  readonly sessionId: string;
  readonly seq: number;
  readonly body: string;
}

/**
 * 首问扫描观测注入位的回调载荷（scanProbe——测试诊断面，05 §9 67 轮批注
 * 负缓存锁的实扫记账形态）。
 */
export interface QuestionScanProbeInfo {
  /** 实扫所属会话 */
  readonly sessionId: string;
  /** 实扫起点：null = 全量形（负缓存 watermark 缺席——存量库首写 / fork 种子
   *  前缀首扫）；number = 增量形（自该 seq 之后扫——watermark 生效） */
  readonly afterSeq: number | null;
}

/** openStore 选项 */
export interface OpenStoreOptions {
  /** 库文件路径（':memory:' = 内存库——诊断形态；缺省 :memory:——host 装配根才落梯子） */
  readonly dbPath?: string;
  /** 数据目录（secret.key 归属地与 0700 治理位；缺省 resolveDataDir()） */
  readonly dataDir?: string;
  /** 聚合迁移链（host 装配根机械聚合 core: 插件声明；本批恒空） */
  readonly migrations?: readonly MigrationSpec[];
  /** 告警面（权限修复/撕裂尾 heal 等——缺省 console.error） */
  readonly warn?: (message: string) => void;
  /** 时间注入（缺省 Date.now——测试假钟） */
  readonly clock?: () => number;
  /** 凭证密钥注入（测试位；缺省：文件库 = 数据目录 loadOrCreateSecretKey，内存库 = 临时密钥） */
  readonly secretKey?: Buffer;
  /** 首问扫描观测注入位（测试诊断面——每次实扫回调 afterSeq 形；缺省无回调
   *  零开销。mock 只停注入位纪律的合法消费位——生产装配不接） */
  readonly scanProbe?: (info: QuestionScanProbeInfo) => void;
}

/** queryEvents 缺省页帽与硬帽 */
const QUERY_LIMIT_DEFAULT = 1000;
const QUERY_LIMIT_MAX = 10000;

/** store_state LRU 帽（05 §6.2） */
const STORE_STATE_LRU_CAP = 256;

// ── 首问快照派生（05 §9 档案列 first_question_summary——v13 专列承载）──────

/**
 * sessions 档案两列迁移项（05 §9 专列兑现注——v13，2026-09-21）：
 * `first_question_summary`（首问快照）+ `model_summary`（模型侧摘要——题 16
 * 裁决列先占位，回填时点随 04 呈现面另批，本迁移只加列零读写逻辑）。
 *
 * **只经迁移加列、正典 DDL 有意不折此两列**：开库序（bootstrap 事务）对新库
 * 先建正典七表并置 user_version=SCHEMA_VERSION(=1)，随即与旧库同路逐跑
 * v2..head 迁移链——若 DDL 折列，新库首启跑到本项 ALTER 即撞 duplicate
 * column name 炸库。两列只出现在本迁移项（新旧库同路获得），schema.ts
 * sessions 段有对应不折列注。ALTER ADD COLUMN 系迁移链首例（正典表形变
 * 先例 = credentials v7 重建四步舞，非 ADD COLUMN）。
 */
export const SESSION_ARCHIVE_MIGRATION: MigrationSpec = {
  version: 13,
  name: 'session-archive-columns',
  sql: `
    ALTER TABLE sessions ADD COLUMN first_question_summary TEXT;
    ALTER TABLE sessions ADD COLUMN model_summary TEXT;
  `,
};

/**
 * sessions 归档位迁移项（53 轮件 B——05 §9 archived_at 专列兑现注，v15）：
 * `archived_at`（INTEGER——NULL = 活跃；位翻非删行，归档纯视图性）。与 v13
 * SESSION_ARCHIVE_MIGRATION（首问快照两列）撞名分立故全名 ARCHIVED_AT。
 * 同律：只经迁移加列、正典 DDL 有意不折（新库首启 bootstrap 后逐跑迁移链，
 * DDL 折列会撞 duplicate column name）。
 */
export const SESSION_ARCHIVED_AT_MIGRATION: MigrationSpec = {
  version: 15,
  name: 'session-archived-at',
  sql: `
    ALTER TABLE sessions ADD COLUMN archived_at INTEGER;
  `,
};

/**
 * 首问快照字符帽（05 §9 档案两列拍板〔2026-09-05 题 16〕：first_question_summary
 * 首版 **200 字符**上限，超长截断加尾标记）。
 */
export const FIRST_QUESTION_SUMMARY_MAX_CHARS = 200;

/** 截断尾标记（§1.2 裁腿同式——N = 截掉字符数） */
function firstQuestionMarker(truncatedChars: number): string {
  return `…[truncated ${truncatedChars} chars]`;
}

/**
 * ANSI 逃逸序列形（整段剥除集）：CSI（ESC [ + 参数/中间码 + final 0x40–0x7E）/
 * OSC（ESC ] + 至 BEL 或 ST，截尾无终止符吞到串尾）/ 传统式（ESC + 中间码
 * 0x20–0x2F* + final 0x30–0x7E——字符集选择等）。三形覆盖对齐 TUI 呈现面
 * 消毒单源（channels/engine/width.ts sanitizeDisplayText）的 ESC 三形。
 */
const ANSI_ESCAPE_PATTERN = /\x1b(?:\[[\x20-\x3f]*[\x40-\x7e]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[\x20-\x2f]*[\x30-\x7e])/g;

/**
 * 控制字节与零宽字素剥除集：C0 非空白段（0x00–0x08/0x0e–0x1f，含残余裸
 * ESC）/ DEL（0x7f）/ C1（0x80–0x9f，JS \s 不含 NEL 等——LineTerminator 只
 * 四值）+ 零宽族六点 ZWSP/ZWNJ/ZWJ/SHY/WJ/BOM（与 width.ts 孤立零宽码点集
 * 同源）。空白类 C0（\t\n\v\f\r）不入此集——归第三步 \s 折叠（保「多行首问
 * 折叠为单空格」的既有 join 语义不回退）。
 */
const CONTROL_AND_ZERO_WIDTH_PATTERN = /[\x00-\x08\x0e-\x1f\x7f-\x9f\u00ad\u200b-\u200d\u2060\ufeff]/g;

/**
 * 标题/快照文本净化纯函数（首问物化写路与 CLI 清单渲染位共消费的单一真源）：
 *  1. 剥 ANSI 逃逸序列（三形整段——序列须先于控制字节剥除，ESC 标记在位才
 *     认得出整段；先剥字节会毁标记漏出参数残段）；
 *  2. 剥非空白 C0/C1/DEL 控制字节与零宽字素族（零宽-only 输入由此归空 →
 *     不物化不可见标题）；
 *  3. 空白折叠单空格去首尾（清单面单行承载）。
 * 本地实现不 import channels（DAG 无此边——物理层与呈现面同律不同体；呈现
 * 面 tab 有展开语义，物理层标题快照无列宽概念只剥除）。
 */
export function sanitizeTitleText(text: string): string {
  return text.replace(ANSI_ESCAPE_PATTERN, '').replace(CONTROL_AND_ZERO_WIDTH_PATTERN, '').replace(/\s+/g, ' ').trim();
}

/**
 * 真用户源判据（05 §9 字面 + §3.1 闭集用户侧）：source ∈ 'user' ∪ 'channel:<id>'。
 * schedule/budget-extended/subagent-* 等机器注入位与 plugin:/session: 受控注入
 * 位虽投影可能同视 user，均非「真用户输入」不入首问列；source 缺席同不入列
 * （新写事件经 driver 归因恒带 source——缺席只出现在历史残卷，保守跳过）。
 */
function isRealUserSource(source: unknown): boolean {
  return source === 'user' || (typeof source === 'string' && source.startsWith('channel:'));
}

/** user/message 载荷 → 拼接文本（块形态取 text 块以空格拼、image 块不入文字快照） */
function userTextOf(content: unknown): string | undefined {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return undefined;
  const parts: string[] = [];
  for (const block of content) {
    if (block !== null && typeof block === 'object' && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string' && text.length > 0) parts.push(text);
    }
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/**
 * 事件 → 首问快照（05 §9 first_question_summary 的派生纯函数）：
 * 真用户输入（user/message 且 source ∈ user/channel:*）的截断快照——
 *  - 200 字符帽，超长截头加尾标 `…[truncated N chars]`（§1.2 裁腿同式；
 *    截断界劈开 UTF-16 代理对时退一位切齐码点边界——防孤立代理落库成替换符）；
 *  - 先经 sanitizeTitleText 净化（ANSI 逃逸序列/非空白控制字节/零宽字素剥除
 *    + 空白折叠单空格去首尾——TUI grid 零控制字节律：控制字节与不可见字素
 *    不进 title；零宽-only 输入归空即无快照）；
 *  - 无文本可取（纯 image 消息 / 净化后为空）→ undefined（快照无从截起）。
 * 非真用户输入（非 user/message 词、机器源、受控注入源）→ undefined。
 */
export function firstQuestionSummaryOf(event: Pick<SessionEvent, 'type' | 'data'>): string | undefined {
  if (event.type !== 'user/message') return undefined;
  const data = event.data;
  if (data === null || typeof data !== 'object') return undefined;
  const record = data as Record<string, unknown>;
  if (!isRealUserSource(record.source)) return undefined;
  const text = userTextOf(record.content);
  if (text === undefined) return undefined;
  const collapsed = sanitizeTitleText(text);
  if (collapsed.length === 0) return undefined;
  // 帽截断共核（clampHead——与 clampTitleText 同一截断界）；首问快照独有尾标
  // `…[truncated N chars]`（§1.2 裁腿同式）；N = 实际截掉字符数（退位形按
  // head 真长计，非名义帽值）
  const { head, dropped } = clampHead(collapsed);
  return dropped === 0 ? head : head + firstQuestionMarker(dropped);
}

/**
 * 帽截断共核（05 §9 2026-09-30 人面改名批提取）：净化后文本超
 * FIRST_QUESTION_SUMMARY_MAX_CHARS 帽时截头，截断界劈开 UTF-16 代理对
 * （head 末位高代理 + 帽位低代理）时退一位保整对——孤立高代理经
 * better-sqlite3 落库成 U+FFFD，内存派生值与落库 title 不一致（清单标题
 * 呈现替换符）。返回截头与截掉字符数（未超帽 dropped=0）——首问快照
 * （firstQuestionSummaryOf，加尾标）与人面显式题（clampTitleText，硬截）
 * 两消费面共享同一截断界。
 */
function clampHead(collapsed: string): { head: string; dropped: number } {
  if (collapsed.length <= FIRST_QUESTION_SUMMARY_MAX_CHARS) return { head: collapsed, dropped: 0 };
  let head = collapsed.slice(0, FIRST_QUESTION_SUMMARY_MAX_CHARS);
  if (
    isHighSurrogateUnit(head.charCodeAt(head.length - 1)) &&
    isLowSurrogateUnit(collapsed.charCodeAt(FIRST_QUESTION_SUMMARY_MAX_CHARS))
  ) {
    head = head.slice(0, -1);
  }
  return { head, dropped: collapsed.length - head.length };
}

/**
 * 人面显式题净化+帽组合单源（05 §9 2026-09-30 人面改名批——/rename 通道
 * 命令与 CLI `sessions rename` 第七动词两载体共享）：sanitizeTitleText 净化
 * （ANSI 逃逸序列/非空白控制字节/零宽字素剥除 + 空白折叠单空格去首尾——
 * TUI grid 零控制字节律）+ 200 帽码点对齐硬截（与首问快照同帽同界、不加
 * 截断尾标——人给的显式名直接截）。净化归空返回空串（拒绝落库的判据）。
 */
export function clampTitleText(text: string): string {
  const { head } = clampHead(sanitizeTitleText(text));
  return head;
}

/** UTF-16 高代理码元判据（0xd800..0xdbff——代理对劈界的左半） */
function isHighSurrogateUnit(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

/** UTF-16 低代理码元判据（0xdc00..0xdfff——代理对劈界的右半） */
function isLowSurrogateUnit(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/**
 * 会话展示题读路合并单源（05 §9 v13 分家③）：显式题优先、首问快照兜底——
 * 装配位（channels/webui/serve/CLI/export/obs/tui 八面）一律经本函数合并，
 * 禁各自手写 `??`（单源防漂移）。两列均缺席 → undefined（消费面自定兜底
 * 呈现，如「无题会话」占位）。空串视同缺席（净化写路已保非空落库，此判
 * 系历史残留防御）。
 *
 * 参数取结构可选形而非 `Pick<SessionRow, …>`：消费位结构不全等（obs 的
 * ObsSessionRow 无专列键、export 的 RowLike 两键皆 optional）——本函数只
 * 读两键的「在场与否」，缺键即缺席语义，天然兼容一切结构子集。
 */
export function sessionDisplayTitleOf(row: {
  readonly title?: string | undefined;
  readonly firstQuestionSummary?: string | undefined;
}): string | undefined {
  if (row.title !== undefined && row.title.length > 0) return row.title;
  return row.firstQuestionSummary !== undefined && row.firstQuestionSummary.length > 0
    ? row.firstQuestionSummary
    : undefined;
}

/**
 * 读侧 JSON 列解码单源（十六役补扫 N11——05 §6.4「读侧 JSON 列解析失败 →
 * fail-loud 拒误读」）：裸 JSON.parse 抛无码 SyntaxError（词面只剩
 * "Unexpected token"——调用方无从分类、进程编舞无从折码），此处统一折
 * PERSIST_DATA_CORRUPT 带 `where` 行定位（表.列 + 键位），store_state /
 * credentials / model_catalog 四读位共用。宁拒勿猜——坏值不静默替默认
 * （吞坏即误读：插件读回残卷 value 当 undefined 用是静默数据丢失形）。
 */
function parseJsonColumn(raw: string, where: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch (err) {
    throw new BaseError(
      'PERSIST_DATA_CORRUPT',
      `库内 JSON 列损坏（${where}）：${err instanceof Error ? err.message : String(err)}——宁拒勿猜，请人工检视`,
    );
  }
}

/**
 * 打开库（门禁序，05 §6.4/§6.5/§6.6）：
 * 目录确保（数据目录 0700 + 库父目录存在）→ 开库 → WAL 编舞（busy_timeout +
 * 探测 + 同步退避）→ 库文件 0600 自检修复 → 版本门禁（全新库单事务建链 /
 * 高于 head 拒开 / 低于 head 备份后逐版迁移）→ 密钥装配。
 * @returns 就绪的 Store（调用方负责 close——退出 checkpoint 编舞在 close 内）
 */
/**
 * 只读开库面（2026-12-11 模型配置对抗审查清偿批——05 §6.6「只读诊断例外」
 * 条款的具体契约承载）：
 * - readonly 连接（不建目录、不跑迁移链、不修文件权限、不以 loadOrCreate 造
 *   密钥、不开活跃标记）；
 * - 密钥缺席 → 返 undefined（调用方如实呈报「绑定态未初始化」——**不降级为
 *   写开**：诊断面不得触碰被诊断物）；
 * - 只读打开失败（WAL 残卷缺 -shm 等形）→ warn 后返 undefined（调用方指路
 *   开一次 berry 进程即恢复）；
 * - close 的 checkpoint 在 readonly 连接上 warn 收卷失败不炸（既有防御）。
 * 消费位 = CLI 只读动词族（models status/list/discover/test——绑定行扫描与
 * 解密均为 SELECT，无写路径）。
 */
export interface OpenStoreReadonlyOptions {
  /** 库文件路径（须在场——调用位先 existsSync；缺席形调用方直接不开） */
  readonly dbPath: string;
  /** 数据目录（密钥定位；缺省 resolveDataDir()） */
  readonly dataDir?: string;
  readonly warn?: (message: string) => void;
  /** 凭证密钥注入（测试位；缺省 = 数据目录 loadSecretKey 在场才读） */
  readonly secretKey?: Buffer;
}

/**
 * 只读开库（契约见 OpenStoreReadonlyOptions 头注）：undefined = 只读面不可用
 * （密钥缺席 / 坏长度 / 只读打开失败——**三形**都由调用方如实呈报，不静默降级；
 * 前两形 warn 分句对症指路〔终审 M1〕）。
 */
export function openStoreReadonly(options: OpenStoreReadonlyOptions): Store | undefined {
  const warn = options.warn ?? ((message) => console.error(message));
  const dataDir = options.dataDir ?? resolveDataDir();
  // 密钥读取包 try（冷读 N2 清偿）：EACCES 等极端读取错修前穿透到调用方顶层
  // catch——退 1 兑现但文案走错面；只读面边界内折 warn + undefined
  let secretLoad: ReturnType<typeof loadSecretKey>;
  try {
    secretLoad =
      options.secretKey !== undefined ? ({ kind: 'key', key: options.secretKey } as const) : loadSecretKey(dataDir);
  } catch (err) {
    warn(
      `[persist] 凭证密钥只读读取失败（${join(dataDir, SECRET_KEY_BASENAME)}）：` +
        `${err instanceof Error ? err.message : String(err)}——绑定态按未初始化呈报`,
    );
    return undefined;
  }
  if (secretLoad.kind !== 'key') {
    // 密钥两形分立指路（终审 M1 清偿——修前合一文案「开一次 berry 即恢复」
    // 对坏长度形是错误指路：写开路径 loadOrCreateSecretKey 会 fail-loud 拒开）
    if (secretLoad.kind === 'absent') {
      warn(
        `[persist] 凭证密钥缺席（${join(dataDir, SECRET_KEY_BASENAME)}）——绑定态按未初始化呈报` +
          '（开一次 berry 进程即自举新钥；既有密文行随之作废，需重录凭证恢复）',
      );
    } else {
      warn(
        `[persist] 凭证密钥坏长度（${join(dataDir, SECRET_KEY_BASENAME)}：${secretLoad.length} 字节 ≠ ${SECRET_KEY_LENGTH}）——` +
          '移除该密钥文件并重录凭证可恢复（开进程不修复——写开路径将拒开）',
      );
    }
    return undefined;
  }
  const secretKey = secretLoad.key;
  let db: Database.Database;
  try {
    db = new Database(options.dbPath, { readonly: true });
  } catch (err) {
    warn(
      `[persist] 凭证库只读打开失败（${options.dbPath}）：` +
        `${err instanceof Error ? err.message : String(err)}——绑定态按未初始化呈报（开一次 berry 进程通常即恢复）`,
    );
    return undefined;
  }
  // 最小读验证（增量审查 MINOR 1 清偿）：打开成功但首查不可读（WAL 侧车缺
  // 失且目录不可写等 SQLITE_READONLY_DIRECTORY 形）在边界内发现并关句柄——
  // 修前该形返句柄、首次扫描才炸，调用方把「库不可读」误报成「零绑定」
  try {
    db.prepare('SELECT count(*) FROM credentials').get();
  } catch (err) {
    db.close();
    warn(
      `[persist] 凭证库只读首查失败（${options.dbPath}）：` +
        `${err instanceof Error ? err.message : String(err)}——绑定态按未初始化呈报`,
    );
    return undefined;
  }
  // 版本记账按库内实际 user_version（增量审查 MINOR 5 清偿——修前冒用基线
  // SCHEMA_VERSION=1，公开属性 headVersion 谎报；只读面不迁移，低于链头的旧
  // 库查询失败由调用方逐查询 catch 兜底，与绑定行扫描的 fail-open 律一致）
  const actualVersion = db.pragma('user_version', { simple: true }) as number;
  return new Store(db, options.dbPath, actualVersion, secretKey, warn, () => Date.now(), undefined, true);
}

export function openStore(options: OpenStoreOptions = {}): Store {
  const warn = options.warn ?? ((message) => console.error(message));
  const dbPath = options.dbPath ?? MEMORY_DB_PATH;
  const dataDir = options.dataDir ?? resolveDataDir();
  const inMemory = dbPath === MEMORY_DB_PATH;
  const chain = normalizeMigrations(options.migrations ?? [], SCHEMA_VERSION);
  const headVersion = chain.length > 0 ? chain[chain.length - 1]!.version : SCHEMA_VERSION;

  if (!inMemory) {
    // 库父目录须在场（better-sqlite3 不代建目录）；0700 治理只打数据目录——
    // tier-2（DB_PATH 指库文件到别处）时库父目录不是数据目录，不越权改权限
    mkdirSync(dirname(dbPath), { recursive: true });
    // 数据目录自建仅文件库形态（75 轮件2 写侧门控清单位——run --ephemeral
    // 「零落盘单发——不建数据目录」批注）：:memory: 同构诊断形主库零落盘、
    // 凭证密钥走临时密钥（下方 :447——库亡密亡），数据目录无须自建——目录
    // 已在则读侧照常（enabled.yaml/settings 等缺席语义读），不在则不代建
    ensureDataDir(dataDir, warn);
  }

  const db = new Database(dbPath);
  prepareWal(db, warn);

  if (!inMemory) {
    // 库文件 0600 自检修复（05 §6.6——credentials 表所在库文件；库文件族
    // 含 WAL/SHM 侧车）
    repairFileMode(dbPath, '库文件', warn);
    // 侧车同律修复（63 轮件 E——侧车明文窗收口）：崩溃残卷侧车在场 +
    // 外部权限漂移（0644）时，WAL 窗承载的已提交事件明文他户可读——
    // 「仅属主可读写」不能只辖主库本尊。SQLite 采纳含真帧的原侧车时不
    // 重建不改模式（唯零长空侧车重建才承袭主库模式），须自检补呼；
    // repairMode 对缺席目标 no-op——常态零成本
    repairFileMode(`${dbPath}-wal`, '库 WAL 侧车', warn);
    repairFileMode(`${dbPath}-shm`, '库 SHM 侧车', warn);
  }

  // 版本门禁 + 迁移链（两段形——锁外首读 fast-path + 写锁内复读：05 §6.4
  // 2026-10-19 挖掘 70 轮件B 批注〔闸 P2 帽修勘正——初笔「全序收进」过宽〕；
  // 编舞与判据全注见 migrateUnderWriteLock 头注）
  migrateUnderWriteLock(db, dbPath, headVersion, chain, inMemory, warn);

  // 凭证密钥：注入位 > 数据目录自举（文件库）/ 临时密钥（内存库——库亡密亡，
  // 不在盘上留无主密钥文件）
  const secretKey = options.secretKey ?? (inMemory ? ephemeralSecretKey() : loadOrCreateSecretKey(dataDir, warn));
  return new Store(db, dbPath, headVersion, secretKey, warn, options.clock ?? (() => Date.now()), options.scanProbe);
}

/** busy_timeout 单源常量（ms）——锁等待面三写位共用（版本门禁折档文案、
 * 迁移前备份只读连接、prepareWal 主连接），改值只动一处防字面漂移 */
const BUSY_TIMEOUT_MS = 5000;

/** SQLITE_BUSY 判别（结构化判据是 code 字符串——@types 的 SqliteError
 *  instanceof 收窄面失真，与 prepareWal 同式） */
function isSqliteBusyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 'SQLITE_BUSY';
}

/** busy_timeout 耗尽折档（05 §6.4 70 轮件B——可重试语义不裸抛 SqliteError） */
function migrationBusyError(dbPath: string, cause: unknown): BaseError {
  return new BaseError(
    'PERSIST_MIGRATION_BUSY',
    `库 ${dbPath} 写锁等待超时（busy_timeout ${BUSY_TIMEOUT_MS}ms）——他实例正在迁移，稍候重试`,
    { cause },
  );
}

/**
 * PERSIST_SCHEMA_TOO_NEW 同源构造（两段形两拒位共用——闸 P2 帽修勘正后
 * 锁外 fast-path 拒位与锁内防御位两处同文案同码，单源防漂移）。
 */
function schemaTooNewError(dbPath: string, version: number, headVersion: number): BaseError {
  return new BaseError(
    'PERSIST_SCHEMA_TOO_NEW',
    `库 ${dbPath} 的 user_version=${version} 高于宿主迁移链 head=${headVersion}（降级运行拒开——先升级宿主再开此库）`,
  );
}

/**
 * 版本门禁与迁移链的两段形编舞（05 §6.4 版本门禁 bullet 尾 2026-10-19 挖掘
 * 70 轮件B 批注——多进程迁移竞窗收口；闸 P2 帽修勘正：初笔「全序收进」过宽，
 * 定形为「锁外首读 fast-path + 锁内全序」两段）。
 *
 * 修前竞窗（版本读/备份/迁移链三段全在一切锁外）：零装配 CLI 动词族
 * （sessions/credentials 等直 Persistence.open 携全迁移链、不经单活跃标记）
 * 与常驻宿主（或互相）并发开旧库即双迁移者——
 *  - 败者裸撞胜者已提交 DDL 抛非 BaseError 的 SqliteError（误导性崩溃、
 *    重试即愈）；
 *  - 备份腿 rmSync 可摘胜者在飞 VACUUM INTO 目标（已宣告备份静默消失）；
 *  - 全新库变体败者 databaseIsEmpty 见表非空而陈旧 version 仍 0 → 健康新库
 *    误诊 PERSIST_SCHEMA_UNRECOGNIZED。
 *
 * 本编舞两段形（闸 P2 帽修勘正——批注定形句）：
 *  - **fast-path 段（锁外首读）**：BEGIN IMMEDIATE 之前先锁外读 user_version
 *    ——head 系末步迁移事务内 pragma、COMMIT 后方可见，锁外读到 head 即迁移
 *    彻底完成无中间态，直通返回不开写锁（head 常态库每次开库抢写锁，会把
 *    零装配 CLI 只读开库拉进他实例任意写事务的 busy 等待、可折「他实例正在
 *    迁移」误导错——他实例只是在写数据）；> head 锁外即拒 TOO_NEW（版本只升
 *    不降——> head 不可能是迁移中残影）；唯 === 0 或 < head 才进锁内段；
 *  - **锁内段（BEGIN IMMEDIATE 全序收进）**：「bootstrap 判 + 备份 + 迁移链」：
 *  1. 锁内复读 user_version——判据以锁内真值为准（fast-path 读与进锁间他
 *     实例可已推版）：已 head 即 COMMIT 直通（败者愈合位，不再裸撞已提交
 *     DDL；锁内 TOO_NEW 判保留为防御位——fast-path 先拒后进锁者锁外读已
 *     ≤ head 且同链唯一写者，锁内复读值域 ≤ head 常态不可达）；仍需迁移者
 *     唯我独占（备份腿互删窗随闭——唯锁持有者达备份位，他实例 rmSync 摘
 *     不掉本连接在飞备份目标）；
 *  2. busy_timeout 耗尽形（他实例持写锁超时——缺省 5000ms，prepareWal 拍①）
 *     折可重试 BaseError PERSIST_MIGRATION_BUSY（「他实例正在迁移，稍候重试」）
 *     不裸抛 SqliteError；
 *  3. VACUUM INTO 不得在事务内跑（SQLite 禁）——备份腿经第二只读连接执行：
 *     本库 journal_mode 已 WAL（prepareWal 拍②，降级腿 warn 续跑不受影响），
 *     只读连接经 WAL 快照隔离见最后已提交面 = 迁移前态（本连接锁内未提交
 *     DDL 对其不可见——备份即手工回滚对象，不含任何迁移产物）；内存库/
 *     全新库豁免腿语义不变（十六役 N10）；
 *  4. 逐版步原子性不破：步事务（db.transaction）在写锁内嵌套跑——亲验
 *     better-sqlite3 连接已 inTransaction 时 transaction() 走 SAVEPOINT：败步
 *     回滚自身不殃及成步，成步随终 COMMIT 落定，败链保「已落成步 + 败步
 *     回滚」既有粒度（「v2 已落 v3 回滚」谱/修复宿主后重开续升谱不破）。
 *
 * @param db 已过 WAL 编舞与权限自检的库连接（本函数接管其事务态并负责收尾）
 * @param dbPath 库文件路径（诊断文案 + 备份路径基）
 * @param headVersion 迁移链 head（归一化后）
 * @param chain 归一化迁移链（严格递增）
 * @param inMemory 内存库判（备份腿豁免位）
 * @param warn 告警面
 */
function migrateUnderWriteLock(
  db: Database.Database,
  dbPath: string,
  headVersion: number,
  chain: readonly MigrationSpec[],
  inMemory: boolean,
  warn: (message: string) => void,
): void {
  // —— fast-path 段（头注两段形·闸 P2 帽修勘正）：锁外首读 user_version——
  // head 系末步迁移事务内 pragma、COMMIT 后方可见，锁外读到 head 即迁移彻底
  // 完成无中间态：直通返回不开写锁不关库（head 常态库开库不再抢写锁——零
  // 装配 CLI 只读开库不被拉进他实例任意写事务的 busy 等待、不折「他实例正在
  // 迁移」误导错）；> head 锁外即拒 TOO_NEW（版本只升不降——> head 不可能是
  // 迁移中残影，与锁内防御位同源构造同文案）；唯 === 0 或 < head 才进锁内段
  const initialVersion = readUserVersion(db);
  if (initialVersion === headVersion) return; // 直通：不开锁不关库——正常继续构造 Store
  if (initialVersion > headVersion) {
    db.close();
    throw schemaTooNewError(dbPath, initialVersion, headVersion);
  }
  // 写锁获取位：BEGIN IMMEDIATE 立即取写锁——他实例持锁时在 busy_timeout 窗内
  // 同步等待，耗尽 SQLITE_BUSY 折 PERSIST_MIGRATION_BUSY（头注 2）
  try {
    db.exec('BEGIN IMMEDIATE');
  } catch (err) {
    db.close();
    if (isSqliteBusyError(err)) throw migrationBusyError(dbPath, err);
    throw err;
  }
  try {
    // —— 锁内复读 user_version（头注 1：判据以锁内真值为准——fast-path 锁外
    //    读与进锁间他实例可已推版；胜者已升 head 的败者在此愈合）——
    let version = readUserVersion(db);
    // 全新库标记（十六役补扫 N10）：bootstrap 分支置位——备份腿据此豁免（见下）
    let bootstrapped = false;
    if (version > headVersion) {
      // 防御位（常态不可达——头注 1）：fast-path 已在锁外拒 > head，进锁者
      // 锁外读已 ≤ head 且本链此刻唯一写者（写锁独占），锁内复读值域 ≤ head；
      // 保留同判防未来形漂移裸抛 SqliteError（文案与锁外拒位同源）
      throw schemaTooNewError(dbPath, version, headVersion);
    }
    if (version === 0) {
      // 空判与复读同锁（70 轮件B）：胜者 bootstrap 已提交后败者不再见「表在场
      // 而陈旧 version 仍 0」的竞窗残影——健康新库误诊 UNRECOGNIZED 随闭；
      // 真外来文件（锁内复判仍非空）照旧拒（两门语义不变）
      if (!databaseIsEmpty(db)) {
        throw new BaseError(
          'PERSIST_SCHEMA_UNRECOGNIZED',
          `库 ${dbPath} 非空但 user_version=0（外来 SQLite 文件或损坏残卷）——宁拒绝不误读`,
        );
      }
      const bootstrap = db.transaction(() => {
        db.exec(CANONICAL_DDL);
        db.pragma(`application_id = ${APPLICATION_ID}`);
        db.pragma(`user_version = ${SCHEMA_VERSION}`);
      });
      bootstrap();
      version = SCHEMA_VERSION;
      bootstrapped = true;
    }
    if (version < headVersion) {
      // 低于 head：迁移前备份库文件（用户数据主权，05 §6.4）——内存库无从备份；
      // 全新库豁免（十六役补扫 N10 定形注，语义不变）：bootstrap 刚建链置 v1，
      // 库内无用户数据、备份对象只是空库（.bak-v1 残留纯噪音），「从 v1 升到
      // head」warn 实为首次建库非升版（误导）。豁免仅及备份与 warn，迁移链
      // 照跑——新库同路获得迁移项（正典 DDL 有意不折列，见链尾 v13 注）
      if (!inMemory && !bootstrapped) {
        // 迁移前备份 = VACUUM INTO 单文件一致快照（05 §6.4 挖掘 18 轮 W-2
        // 定形注——不受并发读者影响、无 -wal 伴随〔手工回滚前置条件不破〕、
        // 失败 fail-loud 抛出〔磁盘满等〕）。70 轮件B（头注 3）：VACUUM INTO
        // 不得在事务内跑（SQLite 禁）——改经第二只读连接执行；备份承载全量
        // 操作者数据，权限面与主库一致（05 §6.6）：VACUUM INTO 走 SQLite
        // open(2) 以 0644 & ~umask 建新文件，宽 umask 下裸落他户可读（「原件
        // 上锁、副本敞开」倒挂且备份长期留存）——repair 紧随写后，重跑覆盖
        // 重建仍被修复（与主库/派生库/密钥同式）。前置 rm 保重跑覆盖语义：
        // VACUUM INTO 拒已存在目标（升级失败修码重跑不得卡备份位）；路径
        // 单引号翻倍转义防注入
        const backupPath = `${dbPath}.bak-v${version}`;
        rmSync(backupPath, { force: true });
        const backupConn = new Database(dbPath, { readonly: true });
        // 只读连接同设 busy_timeout（闸 P4 顺手——与 prepareWal 拍①同值 5000
        // 显式钉扎，不依赖驱动缺省）：WAL 常态下快照读不撞锁无感；prepareWal
        // 降级腿（库滞留 delete 日志模式）或第三方 EXCLUSIVE 锁极端窗下，
        // VACUUM INTO 的读面撞锁在 busy_timeout 窗内等待重试免裸抛 SqliteError
        //（readonly 连接设此 pragma 合法——连接级配置非库写）
        backupConn.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
        try {
          backupConn.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);
        } finally {
          backupConn.close();
        }
        repairFileMode(backupPath, '迁移前备份文件', warn);
        warn(`[persist] 迁移前备份：${dbPath} → ${backupPath}（从 v${version} 升到 v${headVersion}）`);
      }
      for (const migration of chain) {
        if (migration.version <= version) continue;
        // 步事务在写锁内嵌套跑（头注 4——SAVEPOINT）：坏 SQL 原样上抛
        // （fail-loud 非 BaseError 包装非吞），败步回滚自身
        const step = db.transaction(() => {
          db.exec(migration.sql);
          db.pragma(`user_version = ${migration.version}`);
        });
        step();
      }
    }
    // 已 head 直通位（头注 1 败者愈合）与迁移完成位同收口：终 COMMIT
    db.exec('COMMIT');
  } catch (err) {
    if (isSqliteBusyError(err)) {
      // BUSY（锁内段撞他实例持锁——降级日志模式下 COMMIT 位可遇）：整体回滚
      // 不半提交（重开者自原版本续升、备份面仍 = 已提交迁移前态）后折档关库
      rollbackQuietly(db);
      db.close();
      throw migrationBusyError(dbPath, err);
    }
    if (err instanceof BaseError) {
      // 门禁拒绝形（TOO_NEW/UNRECOGNIZED——零写入门，回滚即空转）：拒不受理
      rollbackQuietly(db);
      db.close();
      throw err;
    }
    // 其余（步 SQL 失败/备份 IO 失败等）原样上抛前保住成步成果：败步已被自身
    // savepoint 回滚（步原子性不破），成步保持「逐版落定」既有粒度 COMMIT；
    // 终 COMMIT 自身失败（SQLITE_FULL 等）则退回滚后原样上抛（不吞不改写）
    if (db.inTransaction) {
      try {
        db.exec('COMMIT');
      } catch {
        rollbackQuietly(db);
      }
    }
    db.close();
    throw err;
  }
}

/** 尽力回滚（连接已不在事务态则 no-op——catch 面兜底腿，不遮蔽原始异常） */
function rollbackQuietly(db: Database.Database): void {
  if (!db.inTransaction) return;
  try {
    db.exec('ROLLBACK');
  } catch {
    // 连接残态（底层已断等）——close 兜底收卷，此处不越权抛出
  }
}

/** 读 user_version（PRAGMA 读 simple 形态直回数值） */
function readUserVersion(db: Database.Database): number {
  const row = db.pragma('user_version', { simple: true });
  return typeof row === 'number' ? row : 0;
}

/** 空库判定：无用户表（sqlite_% 内部对象不算；影子表属用户域但新库必无） */
function databaseIsEmpty(db: Database.Database): boolean {
  const row = db
    .prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .get() as { n: number };
  return row.n === 0;
}

/**
 * WAL 编舞（承 berry prepareWalConnection 三拍）：
 * ① busy_timeout 5000（跨进程短锁等待面）→ ② journal_mode=WAL 幂等探测
 * （换模被并发连接占住时 SQLITE_BUSY——同步退避重试 5 轮）→ ③ synchronous=FULL
 * （批落事务的落盘语义是「flush 返回 = 已持久」）。
 *
 * 件内导出（非公开面）：aux.ts 开派生库复用同一卫生拍——主库与派生库
 * 连接治理单源（批 18b openAuxDatabase 消费位）。
 */
export function prepareWal(db: Database.Database, warn: (message: string) => void): void {
  db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  for (let attempt = 0; ; attempt++) {
    try {
      db.pragma('journal_mode = WAL');
      break;
    } catch (err) {
      // 结构化判别 SQLITE_BUSY（@types 的 SqliteError instanceof 收窄面失真——
      // 稳定契约是 code 字符串）
      const code =
        typeof err === 'object' && err !== null && 'code' in err ? (err as { code: unknown }).code : undefined;
      if (code !== 'SQLITE_BUSY' || attempt >= 5) {
        warn(`[persist] journal_mode=WAL 设置失败（继续以缺省日志模式运行）：${String(err)}`);
        break;
      }
      syncSleep(Math.min(20 * 3 ** attempt, 500));
    }
  }
  db.pragma('synchronous = FULL');
}

/** 同步睡眠（主线程 Atomics.wait——busy 退避等锁场景专用，勿作通用 sleep 用） */
function syncSleep(ms: number): void {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(cell, 0, 0, ms);
}

/** 退出前 checkpoint（TRUNCATE——干净退出不留 -wal 残卷，05 §6.5） */
function checkpointTruncate(db: Database.Database, warn: (message: string) => void): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch (err) {
    warn(`[persist] wal_checkpoint(TRUNCATE) 失败（残卷由下次打开自动恢复——WAL 设计内行为）：${String(err)}`);
  }
}

/**
 * Store——库级单例（进程内多会话共用，05 §6.1 律 2）。
 *
 * 写路径 per-session 游标（cursors Map）做连续性断言：期望 seq = 游标 + 1，
 * 不符即 PERSIST_DATA_CORRUPT（入队序 = 事务序的结构性违约——bug 指示器，
 * fail-loud 不猜）。游标首遇从 sessions.last_seq 初始化（seeded 会话续写衔接）。
 * 游标推进时机 = 事务成功返回后（批内以局部批 Map 承前条推进供断言）——事务
 * 失败回滚时内存游标保持事务前值，重试不再被误诊写序违约（诊断遮蔽缺陷）。
 */
export class Store implements WriteTarget {
  readonly dbPath: string;
  readonly headVersion: number;
  private readonly db: Database.Database;
  private readonly secretKey: Buffer;
  private readonly warn: (message: string) => void;
  private readonly clock: () => number;
  /** per-session 已落账最大 seq（含毒丸 accountDropped 的跳记账） */
  private readonly cursors = new Map<string, number>();
  /**
   * 首问扫描负缓存 watermark（05 §9 67 轮批注——全机器源长存会话收口）：
   * 会话 → 已扫空 seq 上界（「seq ≤ 上界的 user/message 行已扫且无真用户源」）。
   * 已物化短路（专列非 NULL）对全机器源会话（issue/trigger 族——user/message
   * 皆 plugin:/compaction 等机器源）永不触发，修前每写全量扫尽累计 O(n²) 且
   * 同步事务内自放大；watermark 使后续写增量扫（WHERE seq > 上界）每写只扫
   * 新增行。events append-only 行内容不变式下恒正确；出册三点与 cursors 同
   * 生命周期——deleteSession 物理删（id 复用形旧界误吞新会话首问）/ retireCursor
   * 退役（内存治理）/ loadEvents 撕裂尾 heal（append-only 破例路——游标回退
   * 后重写行落在旧界内会被零扫臂误吞）。
   */
  private readonly questionScanMarks = new Map<string, number>();
  /** 首问实扫观测注入位（openStore 构造传入——测试诊断面；缺省 undefined 零开销） */
  private readonly scanProbe: ((info: QuestionScanProbeInfo) => void) | undefined;
  /** 预编译语句缓存（热路径免重复 prepare） */
  private readonly statements = new Map<string, Database.Statement>();
  private closed = false;
  /** 只读开库标记（openStoreReadonly 位——close 跳 checkpoint） */
  private readonly readonlyOpen: boolean;

  constructor(
    db: Database.Database,
    dbPath: string,
    headVersion: number,
    secretKey: Buffer,
    warn: (message: string) => void,
    clock: () => number,
    scanProbe?: (info: QuestionScanProbeInfo) => void,
    /** 只读开库标记（openStoreReadonly 位）：close 跳过 checkpoint——readonly 连接上 checkpoint 必失败（纯白噪告警） */
    readonlyOpen = false,
  ) {
    this.db = db;
    this.readonlyOpen = readonlyOpen;
    this.dbPath = dbPath;
    this.headVersion = headVersion;
    this.secretKey = secretKey;
    this.warn = warn;
    this.clock = clock;
    this.scanProbe = scanProbe;
  }

  /** 语句缓存取用（同 SQL 全生命期一个 prepared 对象） */
  private stmt(sql: string): Database.Statement {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  /**
   * 同实例 better-sqlite3 句柄窄面（core: 插件 DAO 接线位——批 15a 起生效；
   * 03 §3.2 `berry-agent/sqlite` SqliteFace 同源同律：宿主 core: 件建自有表走
   * 同一实例、better-sqlite3 裸导入仍只准 persist——消费侧以类型导入取得
   * `SqliteDatabase` 形、零运行时依赖）。
   *
   * 调用方纪律：只建自有表族/只读写自有表——主库七表（schema.ts CANONICAL_DDL）
   * 的读写恒走 Store 方法面，本面不为绕开写链门禁而开。
   */
  sqlite(): Database.Database {
    this.ensureOpen();
    return this.db;
  }

  /** 关库守卫（调用序 bug——编程错误面，非注册码语义） */
  private ensureOpen(): void {
    if (this.closed) throw new Error('persist Store 已关闭（close 后不得再读写——调用序 bug）');
  }

  // ── 写路径（write-behind 消费面）──────────────────────────────────────────

  /** 批写：单事务（events + FTS 同批 + sessions upsert + 连续性断言） */
  writeEvents(writes: readonly EventWrite[]): void {
    this.ensureOpen();
    if (writes.length === 0) return;
    const now = this.clock();
    // 事务内有效游标（局部批 Map）：首值承内存真值、批内逐条推进，供连续性
    // 断言用；真推进（this.cursors）留到 tx() 成功返回后——事务失败（如
    // SQLITE_FULL 落 COMMIT 边界、批内后续条违约）时库内回滚而游标若已走，
    // 重试即被连续性断言误诊写序违约（真因被遮蔽——见 store.test.ts 回归锁）
    const batchCursors = new Map<string, number>();
    // 首问负缓存 pending 批 Map（承 batchCursors 同例）：事务内
    // firstQuestionOfferOf 记扫空 watermark，事务成功返回后统一合并进
    // this.questionScanMarks——事务回滚自然弃（库行不落，内存负缓存不得先行，
    // 否则回滚重写被负缓存零扫臂误吞首问物化）
    const pendingQuestionMarks = new Map<string, number>();
    // BEGIN IMMEDIATE（非缺省 deferred）：写锁在事务顶一次性获取——
    // busy_timeout 在锁获取位生效（他连接持写锁窗内等待重试）；deferred 形下
    // 事务内先读后写（行在册检查/cursorFor 的 SELECT 先行）会钉住读快照再升
    // 级写锁，撞他连接持锁时升级位可立即返回 SQLITE_BUSY 不走 busy_timeout
    //（71 轮批注检查引入后全量写路径暴露此升级缝——含此前 cursorFor 首遇
    // 读的潜伏缝，一律收口）
    const tx = this.db.transaction(() => {
      for (const write of writes) this.writeTuple(write, now, batchCursors, pendingQuestionMarks);
    });
    tx.immediate();
    for (const [sessionId, seq] of batchCursors) this.cursors.set(sessionId, seq);
    for (const [sessionId, seq] of pendingQuestionMarks) this.questionScanMarks.set(sessionId, seq);
  }

  /** 行写：毒丸诊断模式（单条独立事务——失败原样抛，分类归 write-behind） */
  writeEventSingle(write: EventWrite): void {
    this.ensureOpen();
    const now = this.clock();
    const batchCursors = new Map<string, number>();
    // 首问负缓存 pending（writeEvents 同例——事务成功点合并、回滚自然弃）
    const pendingQuestionMarks = new Map<string, number>();
    // BEGIN IMMEDIATE 同 writeEvents（写锁事务顶获取——快照升级缝收口，见彼注）
    const tx = this.db.transaction(() => {
      this.writeTuple(write, now, batchCursors, pendingQuestionMarks);
    });
    tx.immediate();
    for (const [sessionId, seq] of batchCursors) this.cursors.set(sessionId, seq);
    for (const [sessionId, seq] of pendingQuestionMarks) this.questionScanMarks.set(sessionId, seq);
  }

  /** 单事件元组写（批/行两模式共用体：events 行 + fts 对账 + sessions 推进） */
  private writeTuple(
    write: EventWrite,
    now: number,
    batchCursors: Map<string, number>,
    pendingQuestionMarks: Map<string, number>,
  ): void {
    const { sessionId, event, registration } = write;
    // 连续性断言游标：批内局部值优先（同批前条），否则内存真值（首遇仍经
    // cursorFor 从 sessions.last_seq 初始化）
    const cursor = batchCursors.get(sessionId) ?? this.cursorFor(sessionId);
    // 前置行在册检查——跨进程删除竞窗拒笔（05 §2.5 2026-10-19 挖掘 71 轮批注）：
    // 本进程常驻持有会话于内存（游标/队列），他进程（CLI 删会话）删尽该会话
    // sessions/events 行后，此处的迟到笔若放行则两害形——①行重建腿（upsert
    // 的 INSERT 分支）复活已删行并携带旧 last_seq，随后 loadEvents 读出
    // 「events 行在、首条前的游标语义越位」形误诊中段损坏；②续性断言先炸
    // PERSIST_DATA_CORRUPT（写序违误报），write-behind 退避三耗尽熔断进程。
    // 推理链：正常生命周期 sessions 行恒先在册（registerSessionRow 先行律 +
    // createSession 零 I/O 行随首事件落库，05 §5.2）⇒ 本检查位行缺席 ⟺ 已被
    // 删。豁免腿：无先在游标（cursorFor 对无行会话初始化 -1）且 seq=0 = 新
    // 会话首笔合法建行（行由下方 upsert 落），缺席放行；此外一切缺席即拒。
    // 确定性失败（行不回来重试必再败）——write-behind 按本码分类收敛不进
    // 退避。检查跑在批事务内：与批写同锁序，他进程删行与本检查无 TOCTOU
    // 放大（事务开始后才见的删除照常命中拒笔）。
    if (!(cursor < 0 && event.seq === 0)) {
      const rowPresent = this.stmt(`SELECT 1 FROM sessions WHERE id = ? LIMIT 1`).get(sessionId) !== undefined;
      if (!rowPresent) {
        throw new BaseError(
          'PERSIST_SESSION_ABSENT',
          `会话 ${sessionId} 的 sessions 行缺席（已被他进程删除——迟到笔拒写；确定性失败不重试）`,
        );
      }
    }
    const expected = cursor + 1;
    if (event.seq !== expected) {
      throw new BaseError(
        'PERSIST_DATA_CORRUPT',
        `会话 ${sessionId} 写序违约：期望 seq=${expected} 实得 ${event.seq}（入队序 = 事务序被破坏——bug 指示器）`,
      );
    }
    this.stmt(
      `INSERT INTO events (session_id, seq, type, time, data, ignorable, surface_op, source_event_seqs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      sessionId,
      event.seq,
      event.type,
      event.time,
      JSON.stringify(event.data),
      event.ignorable ? 1 : 0,
      event.surfaceOp ? JSON.stringify(event.surfaceOp) : null,
      event.sourceEventSeqs ? JSON.stringify(event.sourceEventSeqs) : null,
    );
    // FTS 写入对账（同批同事务）：surface 类别入索引；遮蔽指令同步删区间行
    const body = ftsBodyOf(event);
    if (body !== null) {
      this.stmt(`INSERT INTO session_fts (session_id, seq, body) VALUES (?, ?, ?)`).run(sessionId, event.seq, body);
    }
    if (event.surfaceOp) {
      this.stmt(`DELETE FROM session_fts WHERE session_id = ? AND seq BETWEEN ? AND ?`).run(
        sessionId,
        event.surfaceOp.start,
        event.surfaceOp.end,
      );
    }
    // sessions 行：身份列首登为准（冲突只推进），updated_at/last_seq 批写推进。
    // title/first_question_summary 两列各自独立物化（05 §9 v13 分家①——2026-09-21）：
    //  - title = 显式题 only（登记快照——headless 起源传入；updateSessionTitle
    //    人面）；
    //  - first_question_summary = 首问快照写路物化位（本仓派生 offer——
    //    firstQuestionOfferOf 扫本会话最早真用户输入）。
    // 冲突分支 title 取 COALESCE(sessions.title, excluded.title)：显式题晚到可
    // 补位、已在场恒胜出（excluded.title 值域 = 显式题首登源 + loadSession 回传
    // 库行现值——残留值回传恒等无害；防御性定形）。快照列同律首登不回改——已
    // 物化值恒胜出，后续消息零覆盖。
    const questionOffer = this.firstQuestionOfferOf(sessionId, event, pendingQuestionMarks);
    this.stmt(
      `INSERT INTO sessions (id, title, first_question_summary, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, last_seq = MAX(last_seq, excluded.last_seq),
         title = COALESCE(sessions.title, excluded.title),
         first_question_summary = COALESCE(sessions.first_question_summary, excluded.first_question_summary)`,
    ).run(
      sessionId,
      registration.title ?? null,
      questionOffer ?? null,
      registration.origin,
      registration.parentId ?? null,
      registration.seedLength,
      registration.workspaceRoot ?? null,
      now,
      now,
      event.seq,
    );
    // 批内推进（局部批 Map——真推进 this.cursors 由调用方在事务成功后统一落）
    batchCursors.set(sessionId, event.seq);
  }

  /**
   * 首问快照写路派生（05 §9 读模型物化的查询腿）：扫本会话 user/message 行
   * 取**最早真用户输入**——events 行已在 writeTuple 先行落账（含本事件），故
   * 命中即本会话真首条：新会话 = 本事件；fork/导入 = 种子前缀内首条；存量库
   * （旧版不物化、专列 NULL）在下次用户消息写时惰性回填真首条（§9「可从
   * 日志重新派生回填」律的写路兑现）。机器源行（compaction 载体等）逐行跳过。
   * 非用户消息事件短路零查；first_question_summary 已在场（非 NULL）同样短路
   * 零扫——COALESCE 必保持现值，扫描结果无人消费。**短路只收口已物化会话**
   * （05 §9 67 轮批注勘正——修前注释宣称「短路即 O(n²) 收口」系谎言）：全机器
   * 源长存会话（issue/trigger 族——user/message 皆 plugin:/compaction 等机器
   * 源，真用户源判据恒拒）专列恒 NULL、短路永不触发，修前每写全量扫尽累计
   * O(n²)；由**扫描负缓存 watermark** 收口——会话内已扫空 seq 上界（seq ≤
   * 上界的 user/message 行已扫且无真用户源），后续写增量扫（WHERE seq >
   * 上界）每写只扫新增行；watermark 只在扫空记（命中即物化、专列短路接管
   * 后续写），经批 Map pending 暂记、事务成功收敛点合并（承 batchCursors
   * 先例——回滚自然弃）；fork/导入种子前缀首写全量扫一遍后 watermark 生效
   * （语义不变仅重复扫消失）。v13 分家后 title 在场**不再阻断**扫描——显式
   * 题行照样待快照回填，过渡期 title 残留（旧版快照物化）行同路回填真首问，
   * 专列值与残留值同派生函数同真源恒同，双份同值零危害。
   */
  private firstQuestionOfferOf(
    sessionId: string,
    event: SessionEvent,
    pendingQuestionMarks: Map<string, number>,
  ): string | undefined {
    if (event.type !== 'user/message') return undefined;
    // 已物化短路：行在场且专列非 NULL 即返回——与 COALESCE(专列, offer) 语义
    // 等价（非 NULL 恒胜出）。命中路零扫描零记账（物化落专列后本短路接管后续写）
    const existing = this.stmt(`SELECT first_question_summary FROM sessions WHERE id = ?`).get(sessionId) as
      { first_question_summary: string | null } | undefined;
    if (existing !== undefined && existing.first_question_summary !== null) return undefined;
    // 负缓存 watermark（67 轮批注）：批内 pending 优先（同批前条已扫空——批内
    // 增量同效）、内存真值次之（既往事务成功点已合并的扫空界）。event.seq ≤
    // 上界 = 本事件已落在已扫空区间，零扫描直接弃（append-only 常流不触此臂
    // ——上界恒由更早写立而 seq 单调递增；系非 append-only 形的防御臂，彼路
    // 〔撕裂尾 heal 重写等〕已在各自出册点清界）
    const mark = pendingQuestionMarks.get(sessionId) ?? this.questionScanMarks.get(sessionId);
    if (mark !== undefined && event.seq <= mark) return undefined;
    // 实扫观测注入位（测试诊断面——mock 只停注入位；afterSeq null = 全量形
    // 〔watermark 缺席：存量库首写 / fork 种子前缀首扫〕，number = 增量形起点）
    this.scanProbe?.({ sessionId, afterSeq: mark ?? null });
    // 增量扫描：WHERE seq > 上界（缺席以 -1 直通全量形——seq 域自 0 起，复合
    // 主键 (session_id, seq) 上同为索引界扫描零残价）；本事件行已先行落账
    // （含在扫描域内），命中即会话真首条
    const rows = this.stmt(
      `SELECT data FROM events WHERE session_id = ? AND type = 'user/message' AND seq > ? ORDER BY seq`,
    ).iterate(sessionId, mark ?? -1) as Iterable<{ data: string }>;
    for (const row of rows) {
      let data: unknown;
      try {
        data = JSON.parse(row.data);
      } catch {
        continue; // 坏行跳过（撕裂尾 heal 是 loadEvents 的执法域——此处只取首问不执法）
      }
      const summary = firstQuestionSummaryOf({ type: 'user/message', data });
      // 命中不记账——物化落专列后由已物化短路接管后续写
      if (summary !== undefined) return summary;
    }
    // 扫空：记 pending watermark = 本事件 seq（「seq ≤ 此值的 user/message 已扫
    // 无真用户源」）——批 Map 暂记，事务成功收敛点合并（回滚自然弃）
    pendingQuestionMarks.set(sessionId, event.seq);
    return undefined;
  }

  /** 毒丸记账：不落行但推进游标（后续事件 seq 续账不撞连续性断言） */
  accountDropped(sessionId: string, seq: number): void {
    const current = this.cursorFor(sessionId);
    if (seq > current) this.cursors.set(sessionId, seq);
  }

  /** 游标取用（首遇从库内 sessions.last_seq 初始化） */
  private cursorFor(sessionId: string): number {
    let cursor = this.cursors.get(sessionId);
    if (cursor === undefined) {
      const row = this.stmt(`SELECT last_seq FROM sessions WHERE id = ?`).get(sessionId) as
        { last_seq: number } | undefined;
      cursor = row ? row.last_seq : -1;
      this.cursors.set(sessionId, cursor);
    }
    return cursor;
  }

  /** 毒丸 durable 标记落账（只增不删——审计面 select 即阅） */
  recordIncident(entry: IncidentEntry): void {
    this.ensureOpen();
    this.stmt(`INSERT INTO persist_incidents (time, session_id, seq, type, reason) VALUES (?, ?, ?, ?, ?)`).run(
      entry.time,
      entry.sessionId ?? null,
      entry.seq ?? null,
      entry.type ?? null,
      entry.reason,
    );
  }

  /** 审计读面（诊断/CLI 消费——倒序最新在前） */
  listIncidents(limit = 100): (IncidentEntry & { id: number })[] {
    this.ensureOpen();
    const rows = this.stmt(
      `SELECT id, time, session_id, seq, type, reason FROM persist_incidents ORDER BY id DESC LIMIT ?`,
    ).all(limit) as RawIncidentRow[];
    return rows.map((row) => ({
      id: row.id,
      time: row.time,
      sessionId: row.session_id ?? undefined,
      seq: row.seq ?? undefined,
      type: row.type ?? undefined,
      reason: row.reason,
    }));
  }

  // ── events 读原语 ──────────────────────────────────────────────────────────

  /**
   * 全量读会话事件（恢复重放面）：
   *  - 中段损坏（坏位之后仍有好行）→ PERSIST_DATA_CORRUPT fail-loud（宁拒勿删）；
   *  - 撕裂尾（坏位之后无行 = 尾部残卷）→ heal：删除坏位起的 events+fts 行、
   *    sessions.last_seq 回退 + warn，返回干净前缀（§4 步 1）。
   */
  loadEvents(sessionId: string): SessionEvent[] {
    this.ensureOpen();
    const rows = this.stmt(
      `SELECT seq, type, time, data, ignorable, surface_op, source_event_seqs FROM events WHERE session_id = ? ORDER BY seq`,
    ).all(sessionId) as RawEventRow[];
    const events: SessionEvent[] = [];
    let firstBadSeq: number | null = null;
    for (const row of rows) {
      if (row.seq !== events.length) {
        firstBadSeq = events.length; // 洞：期望位缺行
        break;
      }
      try {
        events.push(parseEventRow(row));
      } catch {
        firstBadSeq = row.seq; // 坏行：JSON 残卷
        break;
      }
    }
    if (firstBadSeq !== null) {
      if (rows.some((row) => row.seq > firstBadSeq!)) {
        throw new BaseError(
          'PERSIST_DATA_CORRUPT',
          `会话 ${sessionId} 日志中段损坏（首个坏位 seq=${firstBadSeq}，其后仍有行）——宁拒勿删，请人工检视`,
        );
      }
      // 撕裂尾 heal（§2.5 例外一：尾部残卷截断）
      const heal = this.db.transaction(() => {
        this.stmt(`DELETE FROM events WHERE session_id = ? AND seq >= ?`).run(sessionId, firstBadSeq!);
        this.stmt(`DELETE FROM session_fts WHERE session_id = ? AND seq >= ?`).run(sessionId, firstBadSeq!);
        this.stmt(`UPDATE sessions SET last_seq = ? WHERE id = ? AND last_seq >= ?`).run(
          firstBadSeq! - 1,
          sessionId,
          firstBadSeq!,
        );
      });
      heal();
      this.cursors.set(sessionId, firstBadSeq - 1);
      // 首问负缓存出册：heal 删行 + 游标回退是 events append-only 的破例路——
      // 残界 watermark 若高于 heal 位，重写行（seq ≤ 旧界）会被负缓存零扫臂
      // 误吞首问物化；出册退全量扫（恢复路径一次性成本，语义无损）
      this.questionScanMarks.delete(sessionId);
      this.warn(
        `[persist] 会话 ${sessionId} 撕裂尾截断：seq>=${firstBadSeq} 的 ${rows.length - events.length} 行残卷已清（恢复按干净前缀重放）`,
      );
    }
    return events;
  }

  /** 跨会话事件查询（05 §3.4——过滤维 + 游标分页；坏行跳过 + warn） */
  queryEvents(filter: QueryEventsFilter): QueryEventsResult {
    this.ensureOpen();
    const limit = Math.min(Math.max(1, filter.limit ?? QUERY_LIMIT_DEFAULT), QUERY_LIMIT_MAX);
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter.sessionId !== undefined) {
      clauses.push('session_id = ?');
      params.push(filter.sessionId);
    }
    if (filter.types !== undefined && filter.types.length > 0) {
      clauses.push(`type IN (${filter.types.map(() => '?').join(', ')})`);
      params.push(...filter.types);
    }
    if (filter.sinceMs !== undefined) {
      clauses.push('time >= ?');
      params.push(filter.sinceMs);
    }
    if (filter.untilMs !== undefined) {
      clauses.push('time <= ?');
      params.push(filter.untilMs);
    }
    if (filter.fromSeq !== undefined) {
      clauses.push('seq >= ?');
      params.push(filter.fromSeq);
    }
    if (filter.toSeq !== undefined) {
      clauses.push('seq <= ?');
      params.push(filter.toSeq);
    }
    if (filter.cursor) {
      // 游标 = 上一页末行 (time, session_id, seq) 的不透明令牌——行值比较续页
      clauses.push('(time, session_id, seq) > (?, ?, ?)');
      params.push(...decodeCursor(filter.cursor));
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.stmt(
      `SELECT seq, session_id, type, time, data, ignorable, surface_op, source_event_seqs
       FROM events ${where} ORDER BY time, session_id, seq LIMIT ?`,
    ).all(...params, limit + 1) as (RawEventRow & { session_id: string })[];
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const events: SessionEvent[] = [];
    let last: (RawEventRow & { session_id: string }) | undefined;
    for (const row of page) {
      try {
        events.push(parseEventRow(row));
        last = row;
      } catch (err) {
        // 查询面不做 heal（那是 loadEvents 的恢复语义）——坏行跳过 + warn
        this.warn(`[persist] queryEvents 跳过坏行（${row.session_id}#${row.seq}）：${String(err)}`);
      }
    }
    // 游标基行：整页坏行（last 未推进）时回退本页末原始行——hasMore 下游标
    // 恒推进越过坏行，否则 nextCursor=null 被调用方视作流已尽，坏行后的完好
    // 事件经本 API 永久不可达（违「坏行跳过 + warn 继续服务」自述契约）。
    // 基行取 SQL 取回的原始行（含坏行）而非解析成功的 events；且只推进到
    // 本页窗口内——多取的 hasMore 探针行留给下一页，不跳事件。末页
    // （hasMore=false）仍诚实 null（无更多行）
    const cursorRow = last ?? page[page.length - 1];
    return {
      events,
      nextCursor: hasMore && cursorRow ? encodeCursor(cursorRow.time, cursorRow.session_id, cursorRow.seq) : null,
    };
  }

  // ── sessions 行面 ──────────────────────────────────────────────────────────

  /** 会话视图谓词（53 轮件 B——归档纯视图性：位翻非删行，清单按视图过滤；
   *  'all' = 无谓词（缺省同形——既有消费面零行为变），'active' = 未归档，
   *  'archived' = 已归档） */
  private static viewClause(view: 'active' | 'archived' | 'all' | undefined): string | undefined {
    if (view === 'active') return 'archived_at IS NULL';
    if (view === 'archived') return 'archived_at IS NOT NULL';
    return undefined; // 'all' / 缺省——无过滤
  }

  /** 会话行查询（loadSession 的登记信息源） */
  getSessionRow(sessionId: string): SessionRow | undefined {
    this.ensureOpen();
    const row = this.stmt(
      `SELECT id, title, first_question_summary, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq, archived_at
       FROM sessions WHERE id = ?`,
    ).get(sessionId) as RawSessionRow | undefined;
    return row ? parseSessionRow(row) : undefined;
  }

  /**
   * 会话列表（updated_at 倒序；workspaceRoot / workspaceRoots 过滤 = 「按 cwd / 同仓
   * 多 worktree 取会话」选取面；origins 过滤 = R185 人面来源限定；view 视图过滤缺省
   * all——既有消费面零行为变）。workspaceRoots 与 origins 传空数组安全返空不拼非法
   * SQL `IN ()`。
   */
  listSessions(
    options: {
      workspaceRoot?: string;
      workspaceRoots?: readonly string[];
      origins?: readonly string[];
      limit?: number;
      view?: 'active' | 'archived' | 'all';
    } = {},
  ): SessionRow[] {
    this.ensureOpen();
    if (options.workspaceRoots?.length === 0 || options.origins?.length === 0) return [];
    const limit = options.limit ?? 100;
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (options.workspaceRoots !== undefined) {
      clauses.push(`workspace_root IN (${options.workspaceRoots.map(() => '?').join(', ')})`);
      params.push(...options.workspaceRoots);
    } else if (options.workspaceRoot !== undefined) {
      clauses.push('workspace_root = ?');
      params.push(options.workspaceRoot);
    }
    if (options.origins !== undefined) {
      clauses.push(`origin IN (${options.origins.map(() => '?').join(', ')})`);
      params.push(...options.origins);
    }
    const viewSql = Store.viewClause(options.view);
    if (viewSql !== undefined) clauses.push(viewSql);
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.stmt(
      `SELECT id, title, first_question_summary, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq, archived_at
       FROM sessions ${where} ORDER BY updated_at DESC LIMIT ?`,
    ).all(...params, limit) as RawSessionRow[];
    return rows.map(parseSessionRow);
  }

  /**
   * 会话全量读面（R178 目标解析候选池——07 §5 L563：resolveSessionTarget 的池须
   * 全量，listSessions 默认 100 窗会让窗外会话按名寻址恒不中）。只带 view 视图
   * 谓词（active / archived / all 缺省）、不截断、updated_at 倒序同 listSessions；
   * 不承载 workspaceRoot / origins 过滤（解析池按定义是「全库找这一个」——目录
   * 过滤会把同名邻仓会话藏成「不存在」，与 CLI 寻址语义相悖）。
   */
  listSessionsAll(options: { view?: 'active' | 'archived' | 'all' } = {}): SessionRow[] {
    this.ensureOpen();
    const viewSql = Store.viewClause(options.view);
    const where = viewSql !== undefined ? `WHERE ${viewSql}` : '';
    const rows = this.stmt(
      `SELECT id, title, first_question_summary, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq, archived_at
       FROM sessions ${where} ORDER BY updated_at DESC, id DESC`,
    ).all() as RawSessionRow[];
    return rows.map(parseSessionRow);
  }

  /**
   * 会话全量计数（B2 截断披露单源——不受 listSessions limit 窗影响；清单消费位
   * 〔切换器/CLI/webui〕据此向用户披露「所见非全量」；view 视图过滤缺省 all——
   * TUI 清单与总数同视图〔分母一致〕；workspaceRoot / workspaceRoots / origins
   * 谓词同 listSessionsPage——R34 / R185「清单与总数同过滤」）。
   */
  countSessions(
    options: {
      view?: 'active' | 'archived' | 'all';
      workspaceRoot?: string;
      workspaceRoots?: readonly string[];
      origins?: readonly string[];
    } = {},
  ): number {
    this.ensureOpen();
    if (options.workspaceRoots?.length === 0 || options.origins?.length === 0) return 0;
    const viewSql = Store.viewClause(options.view);
    const clauses: string[] = [];
    const params: string[] = [];
    if (viewSql !== undefined) clauses.push(viewSql);
    // workspaceRoots / workspaceRoot 谓词（R34 / R185「清单与总数同过滤」——多 worktree IN 优先）
    if (options.workspaceRoots !== undefined) {
      clauses.push(`workspace_root IN (${options.workspaceRoots.map(() => '?').join(', ')})`);
      params.push(...options.workspaceRoots);
    } else if (options.workspaceRoot !== undefined) {
      clauses.push('workspace_root = ?');
      params.push(options.workspaceRoot);
    }
    if (options.origins !== undefined) {
      clauses.push(`origin IN (${options.origins.map(() => '?').join(', ')})`);
      params.push(...options.origins);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    return (this.stmt(`SELECT COUNT(*) AS n FROM sessions ${where}`).all(...params) as { n: number }[])[0]!.n;
  }

  /**
   * 会话清单游标分页（挖掘 51 轮件 A——切换器超窗老会话可达；07 §4.1 R7
   * 分页注）：复合序 `updated_at DESC, id DESC`（同刻并列 id 决序——两页同序
   * 是游标防跨页重复/跳行的前提，**首拉腿与续页腿同复合序**）；续页谓词 =
   * 行值比较降序形 `(updated_at, id) < (?, ?)`（queryEvents 升序行值谓词
   * `:858` 的降序镜像）；多取 1 行探针判 hasMore（loadEventsPage 同构），
   * 末页诚实 null。cursor 串自持 `${updatedAt}:${id}` 透明形（解析
   * lastIndexOf 切两段——id 尾段无冒号；坏令牌 fail-loud）。
   * view 视图过滤（53 轮件 B）与游标谓词同 WHERE 合取——分页域=视图域，
   * 不越视图借行；缺省 all 零行为变。
   * sort 排序键（R34 工具栏 Sort——2026-12-02 TUI 对标 Codex 批 07 §4.1 L220
   * 批注）：缺省 'updated'（既有复合序零变）；'created' = `created_at DESC, id DESC`
   * ——ORDER BY、续页谓词列、游标串时间戳段三处随键换列（两页同序是游标防重的
   * 前提；游标串自持 `${ts}:${id}` 透明形对两键同形，调用侧按当前排序键解释）。
   * workspaceRoots / origins 谓词（R185——多 worktree 同仓 IN 谓词 + 来源独立过滤）：
   * 与游标谓词同 WHERE 合取，空数组安全返空不拼非法 SQL。
   * 旧 listSessions 原样保留（CLI/obs/webui/serve/SDK 消费面零动）。
   */
  listSessionsPage(
    options: {
      workspaceRoot?: string;
      workspaceRoots?: readonly string[];
      origins?: readonly string[];
      limit?: number;
      cursor?: string;
      view?: 'active' | 'archived' | 'all';
      sort?: 'updated' | 'created';
    } = {},
  ): {
    rows: SessionRow[];
    nextCursor: string | null;
  } {
    this.ensureOpen();
    if (options.workspaceRoots?.length === 0 || options.origins?.length === 0) {
      return { rows: [], nextCursor: null };
    }
    const limit = options.limit ?? 100;
    // 排序键 → 列名（R34）：两键同形复合序，游标与 ORDER BY 同列
    const sortColumn = options.sort === 'created' ? 'created_at' : 'updated_at';
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (options.workspaceRoots !== undefined) {
      clauses.push(`workspace_root IN (${options.workspaceRoots.map(() => '?').join(', ')})`);
      params.push(...options.workspaceRoots);
    } else if (options.workspaceRoot !== undefined) {
      clauses.push('workspace_root = ?');
      params.push(options.workspaceRoot);
    }
    if (options.origins !== undefined) {
      clauses.push(`origin IN (${options.origins.map(() => '?').join(', ')})`);
      params.push(...options.origins);
    }
    const viewSql = Store.viewClause(options.view);
    if (viewSql !== undefined) clauses.push(viewSql);
    if (options.cursor !== undefined) {
      // 游标 = 上一页末行 (排序键, id)——行值比较续页（降序镜像）
      const [sortKey, id] = decodeSessionsCursor(options.cursor);
      clauses.push(`(${sortColumn}, id) < (?, ?)`);
      params.push(sortKey, id);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.stmt(
      `SELECT id, title, first_question_summary, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq, archived_at
       FROM sessions ${where} ORDER BY ${sortColumn} DESC, id DESC LIMIT ?`,
    ).all(...params, limit + 1) as RawSessionRow[];
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    return {
      rows: page.map(parseSessionRow),
      // nextCursor 取探针前末行（多取行留给下一页不跳行）——时间戳段随排序键
      nextCursor:
        hasMore && last ? `${options.sort === 'created' ? last.created_at : last.updated_at}:${last.id}` : null,
    };
  }

  /**
   * 归档位翻（53 轮件 B——05 §9 archived_at 兑现）：at = 归档时刻（位落）/
   * null = 恢复（位清）。位翻非删行——**不触 updated_at**（归档纯视图性：
   * 清单序不因归档跳动）、零事件写（归档不产日志行）。返回位翻命中
   * （false = id 缺席——诚实不造行）。
   */
  setSessionArchived(sessionId: string, at: number | null): boolean {
    this.ensureOpen();
    return this.stmt(`UPDATE sessions SET archived_at = ? WHERE id = ?`).run(at, sessionId).changes > 0;
  }

  /** 会话登记先行落行（空种子形态——last_seq=-1 无事件语义，与游标起点一致；
   *  有事件走写路径。0 是「seq 0 已落」——空档若记 0，首事件 seq 0 会被连续性
   *  断言当跳号拒写，恰成毒丸） */
  registerSessionRow(sessionId: string, registration: SessionRegistration): void {
    this.ensureOpen();
    const now = this.clock();
    this.stmt(
      `INSERT INTO sessions (id, title, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, -1)
       ON CONFLICT(id) DO NOTHING`,
    ).run(
      sessionId,
      registration.title ?? null,
      registration.origin,
      registration.parentId ?? null,
      registration.seedLength,
      registration.workspaceRoot ?? null,
      now,
      now,
    );
  }

  /** 标题独立更新（auto-title 面——非事件路径，同步小写） */
  updateSessionTitle(sessionId: string, title: string): boolean {
    this.ensureOpen();
    return this.stmt(`UPDATE sessions SET title = ? WHERE id = ?`).run(title, sessionId).changes > 0;
  }

  /** 会话删除（§2.5 物理删除：events + fts + 行 三删同事务——FTS 删除对账第二档） */
  deleteSession(sessionId: string): boolean {
    this.ensureOpen();
    const tx = this.db.transaction(() => {
      this.stmt(`DELETE FROM events WHERE session_id = ?`).run(sessionId);
      this.stmt(`DELETE FROM session_fts WHERE session_id = ?`).run(sessionId);
      // gone 锚 sessions 行（会话身份所在表——挖掘 21 轮件2）：零事件已登记
      // 会话（registerSessionRow 预落行、events 零行）删行真实发生而 events
      // 计数恒 0——修前谎报「未删除」误导三消费面（CLI exit 1 / webui 404 /
      // manager missing 路漏 deleted 正路）；幂等腿行已不在 changes=0 诚实 false
      return this.stmt(`DELETE FROM sessions WHERE id = ?`).run(sessionId).changes > 0;
    });
    const gone = tx();
    this.cursors.delete(sessionId);
    // 首问负缓存同笔出册（cursors 同律）：会话行已物理删——同 id 复用形下旧
    // watermark 会令新会话首写落在「已扫空区间」被零扫臂误吞首问物化
    this.questionScanMarks.delete(sessionId);
    return gone;
  }

  /**
   * 会话退役游标出册（05 retire 清账律——第十一轮深扫定形注）：retire 收口
   * （durable 面保留——行/事件不删、open 可复续）后的 per-session 写序游标
   * 死键清账，防进程级单调滞留（daemon tick 用户行逐会话 retire 高频累积；
   * 修前仅 deleteSession 物理删路出册，retire 路键成死键）。经
   * Persistence.retireEntries 同笔调用（排干屏障后——在飞写笔事务成功即回写
   * 游标键，排干前出册会被在队写复活）。续写安全性：游标缺席后首遇自
   * sessions.last_seq 重新初始化（cursorFor 既有 seeded 续写衔接形）——排干
   * 后 last_seq 已含全部在队事件，续写 seq 连续性断言不破。幂等——缺席键
   * 零动作（deleteSession 路同键 double-delete 无害）。首问负缓存 watermark
   * 同笔出册（同律内存治理——daemon tick 逐会话 retire 高频累积同害；出册只
   * 损增量形，复续首写退全量扫一遍，语义无损）。
   */
  retireCursor(sessionId: string): void {
    this.ensureOpen();
    this.cursors.delete(sessionId);
    this.questionScanMarks.delete(sessionId);
  }

  // ── session_fts 面（对账三档：写入档在写路径 / 删除档在 deleteSession）──────

  /** 会话内全文检索（首发口径：查询面限定 session_id——06 §10 引此为源） */
  searchSessionFts(sessionId: string, pattern: string, limit = 50): number[] {
    this.ensureOpen();
    // 检索式消毒：整体作为 FTS5 字符串字面量（内嵌引号双写）——任意用户输入
    // 都成合法查询且语义 = 子串匹配（trigram）；<3 字符 trigram 无从匹配返回空
    const literal = `"${pattern.replace(/"/g, '""')}"`;
    const rows = this.stmt(
      `SELECT seq FROM session_fts WHERE session_fts MATCH ? AND session_id = ? ORDER BY seq LIMIT ?`,
    ).all(literal, sessionId, limit) as { seq: number }[];
    return rows.map((row) => row.seq);
  }

  /** 跨会话全文检索（05 §9 追记①——查询面限定解除、索引面同源同索引；bm25 序；
   *  返回命中行原文供消费侧切 snippet；消毒同会话内变体（字符串字面量引号双写）） */
  searchFtsGlobal(pattern: string, limit = 50): FtsGlobalHit[] {
    this.ensureOpen();
    const literal = `"${pattern.replace(/"/g, '""')}"`;
    return this.stmt(
      `SELECT session_id AS sessionId, seq, body FROM session_fts
       WHERE session_fts MATCH ? ORDER BY rank LIMIT ?`,
    ).all(literal, limit) as FtsGlobalHit[];
  }

  /** 全量重建（派生物不修不补——重建即修复；CLI 手动命令与审计缺口共用腿）。
   *  遮蔽感知（与写路径「遮蔽指令同步删区间行」同律）：落入 surfaceOp 遮蔽
   *  区间的行不入索引——被遮内容不因重建复活（遮蔽即不可检索不变式跨重建保持）。 */
  rebuildFts(): FtsRebuildResult {
    this.ensureOpen();
    let sessions = 0;
    let events = 0;
    const tx = this.db.transaction(() => {
      this.stmt(`DELETE FROM session_fts`).run();
      const rows = this.stmt(
        `SELECT session_id, seq, type, data, surface_op FROM events ORDER BY session_id, seq`,
      ).all() as FtsScanRow[];
      // 先按会话累计遮蔽区间并集：遮蔽指令事件在区间行之后（seq 更大），
      // 单遍前向扫描无法在命中被遮行时预知——两遍走（先并集、后重建）
      const masked = maskedSpansBySession(rows);
      const insert = this.stmt(`INSERT INTO session_fts (session_id, seq, body) VALUES (?, ?, ?)`);
      let currentSession: string | undefined;
      for (const row of rows) {
        if (row.session_id !== currentSession) {
          currentSession = row.session_id;
          sessions++;
        }
        // 落入遮蔽区间的行跳过（写路径同批已删——重建不得复活）
        if (seqMasked(masked.get(row.session_id), row.seq)) continue;
        // 坏 data 行 warn（含行定位）+ 视作无 body——不阻断重建主流程
        const body = ftsBodyOfRaw(row.type, row.data, (m) => this.warn(`${m}（${row.session_id}#${row.seq}）`));
        if (body !== null) {
          insert.run(row.session_id, row.seq, body);
          events++;
        }
      }
    });
    tx();
    return { sessions, events };
  }

  /** 启动抽样对账（随机 N 会话行数比对——发现缺口由调用方触发全量重建）。
   *  期望计数遮蔽感知（与 rebuildFts 同一模型）：落入 surfaceOp 遮蔽区间的行
   *  不计入期望——被遮会话不报伪缺口（否则每次启动误触发全局重建）。 */
  auditFts(sampleCount = 8): FtsAuditResult {
    this.ensureOpen();
    const sampled = this.stmt(`SELECT DISTINCT session_id FROM events ORDER BY RANDOM() LIMIT ?`).all(sampleCount) as {
      session_id: string;
    }[];
    const mismatches: { sessionId: string; expected: number; actual: number }[] = [];
    for (const { session_id } of sampled) {
      const rows = this.stmt(
        `SELECT session_id, seq, type, data, surface_op FROM events WHERE session_id = ? ORDER BY seq`,
      ).all(session_id) as FtsScanRow[];
      // 本会话遮蔽区间并集（surface_op 列随读——期望计数扣区间）
      const spans: Array<[number, number]> = [];
      for (const row of rows) {
        const span = maskedSpanOf(row.surface_op);
        if (span !== null) spans.push(span);
      }
      let expected = 0;
      for (const row of rows) {
        if (seqMasked(spans, row.seq)) continue; // 被遮行不入期望
        // 坏 data 行 warn（含行定位）+ 视作无 body——不阻断审计主流程（与
        // 重建同一容忍模型，期望计数与重建产物一致才不报伪缺口）
        if (ftsBodyOfRaw(row.type, row.data, (m) => this.warn(`${m}（${row.session_id}#${row.seq}）`)) !== null)
          expected++;
      }
      const actual = (
        this.stmt(`SELECT count(*) AS n FROM session_fts WHERE session_id = ?`).get(session_id) as { n: number }
      ).n;
      if (expected !== actual) mismatches.push({ sessionId: session_id, expected, actual });
    }
    return { checked: sampled.length, mismatches };
  }

  // ── store_state 面（插件持久键值统一面——受理执法在装载层，此处只供表与治理）──

  /** 键值读（过期即视为缺 + 顺手清扫；读触达刷新 last_accessed_at——LRU 依据） */
  getStoreState(key: string): StoreStateEntry | undefined {
    this.ensureOpen();
    this.sweepExpiredState();
    const row = this.stmt(`SELECT key, value, expires_at, kind FROM store_state WHERE key = ?`).get(key) as
      RawStoreStateRow | undefined;
    if (!row) return undefined;
    if (row.expires_at !== null && row.expires_at <= this.clock()) {
      // 竞速兜底（清扫窗口后又到点——读路径当场删）
      this.stmt(`DELETE FROM store_state WHERE key = ?`).run(key);
      return undefined;
    }
    this.stmt(`UPDATE store_state SET last_accessed_at = ? WHERE key = ?`).run(this.clock(), key);
    return {
      key: row.key,
      value: parseJsonColumn(row.value, `store_state.value[${row.key}]`),
      kind: row.kind,
      expiresAt: row.expires_at ?? undefined,
    };
  }

  /** 键值写（upsert + LRU 帽执法 + 过期清扫三治一体，05 §6.2） */
  setStoreState(key: string, value: unknown, options: { ttlMs?: number; kind?: string } = {}): void {
    this.ensureOpen();
    const safeValue = snapshotJsonValue(value, 'store_state.value');
    const now = this.clock();
    const expiresAt = options.ttlMs !== undefined ? now + options.ttlMs : null;
    this.stmt(
      `INSERT INTO store_state (key, value, expires_at, kind, last_accessed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at,
         kind = excluded.kind, last_accessed_at = excluded.last_accessed_at`,
    ).run(key, JSON.stringify(safeValue), expiresAt, options.kind ?? 'kv', now);
    this.sweepExpiredState();
    // LRU 帽：超帽即逐出最久未触达（新写键永不在逐出集——刚 touch 过）
    const total = (this.stmt(`SELECT count(*) AS n FROM store_state`).get() as { n: number }).n;
    if (total > STORE_STATE_LRU_CAP) {
      this.stmt(
        `DELETE FROM store_state WHERE key IN (
           SELECT key FROM store_state ORDER BY last_accessed_at ASC, key ASC LIMIT ?
         ) AND key != ?`,
      ).run(total - STORE_STATE_LRU_CAP, key);
    }
  }

  /** 键值删（终态删除面——job 条目结算即删的物理腿） */
  deleteStoreState(key: string): boolean {
    this.ensureOpen();
    return this.stmt(`DELETE FROM store_state WHERE key = ?`).run(key).changes > 0;
  }

  /** 过期清扫（顺手腿——读写路径捎带，无独立定时器） */
  private sweepExpiredState(): void {
    this.stmt(`DELETE FROM store_state WHERE expires_at IS NOT NULL AND expires_at <= ?`).run(this.clock());
  }

  // ── credentials 面（密文盒消费——api_key 列只存密文；namespace 归属维
  //    2026-09-08 c-2 扩容——03 §10.9/05 §9；'host' 宿主域 = 模型 key 与
  //    静态人面凭证，'plugin:<id>' 插件域经 c-3 读腿受理位写入）────────────

  /** 凭证写（加密 upsert；meta 须纯 JSON；namespace 归属域显式传）。
   *  空明文 apiKey 在加密原语层即拒（secret-box encryptSecret——写入侧
   *  拦截，不留「写入侧接受、读取侧永久拒绝」的死凭证行） */
  setCredential(namespace: string, provider: string, entry: { apiKey: string; meta?: unknown }): void {
    this.ensureOpen();
    const meta = entry.meta !== undefined ? snapshotJsonValue(entry.meta, 'credentials.meta') : null;
    this.stmt(
      `INSERT INTO credentials (namespace, provider, api_key, meta, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(namespace, provider) DO UPDATE SET api_key = excluded.api_key, meta = excluded.meta,
         updated_at = excluded.updated_at`,
    ).run(
      namespace,
      provider,
      encryptSecret(this.secretKey, entry.apiKey),
      meta === null ? null : JSON.stringify(meta),
      this.clock(),
    );
  }

  /** 凭证读（解密——密钥丢失/不匹配 fail-loud PERSIST_SECRET_UNREADABLE） */
  getCredential(namespace: string, provider: string): CredentialEntry | undefined {
    this.ensureOpen();
    const row = this.stmt(
      `SELECT namespace, provider, api_key, meta, updated_at FROM credentials
       WHERE namespace = ? AND provider = ?`,
    ).get(namespace, provider) as RawCredentialRow | undefined;
    if (!row) return undefined;
    return {
      namespace: row.namespace,
      provider: row.provider,
      apiKey: decryptSecret(this.secretKey, row.api_key),
      meta:
        row.meta === null ? undefined : parseJsonColumn(row.meta, `credentials.meta[${row.namespace}/${row.provider}]`),
      updatedAt: row.updated_at,
    };
  }

  /** 凭证删（撤销唯一路径 = 人面 rm / 插件 revoke——保留律的对面） */
  deleteCredential(namespace: string, provider: string): boolean {
    this.ensureOpen();
    return (
      this.stmt(`DELETE FROM credentials WHERE namespace = ? AND provider = ?`).run(namespace, provider).changes > 0
    );
  }

  /** 凭证清单（不回 api_key——枚举面零密文零明文；全域列示：人面命令恒可
   *  列示/撤销一切域——03 §10.9，namespace 分权不进治理面。meta 随行回
   *  〔parsed JSON——c-5 人面 list 来源列 / expired 呈现位消费；写侧
   *  snapshotJsonValue 保证纯 JSON 可解析〕） */
  listCredentialProviders(): { namespace: string; provider: string; meta: unknown; updatedAt: number }[] {
    this.ensureOpen();
    return (
      this.stmt(`SELECT namespace, provider, meta, updated_at FROM credentials ORDER BY namespace, provider`).all() as {
        namespace: string;
        provider: string;
        meta: string | null;
        updated_at: number;
      }[]
    ).map((row) => ({
      namespace: row.namespace,
      provider: row.provider,
      meta:
        row.meta === null ? undefined : parseJsonColumn(row.meta, `credentials.meta[${row.namespace}/${row.provider}]`),
      updatedAt: row.updated_at,
    }));
  }

  // ── model_catalog 面 ────────────────────────────────────────────────────────

  /** 模型目录写（06/07 篇消费的物理 CRUD 面） */
  upsertModel(model: { id: string; provider: string; label?: string; meta?: unknown }): void {
    this.ensureOpen();
    const meta = model.meta !== undefined ? snapshotJsonValue(model.meta, 'model.meta') : null;
    this.stmt(
      `INSERT INTO model_catalog (id, provider, label, meta, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, label = excluded.label,
         meta = excluded.meta, updated_at = excluded.updated_at`,
    ).run(model.id, model.provider, model.label ?? null, meta === null ? null : JSON.stringify(meta), this.clock());
  }

  /** 模型目录读（provider 过滤可选） */
  listModels(provider?: string): ModelRow[] {
    this.ensureOpen();
    const rows =
      provider !== undefined
        ? (this.stmt(
            `SELECT id, provider, label, meta, updated_at FROM model_catalog WHERE provider = ? ORDER BY id`,
          ).all(provider) as RawModelRow[])
        : (this.stmt(
            `SELECT id, provider, label, meta, updated_at FROM model_catalog ORDER BY id`,
          ).all() as RawModelRow[]);
    return rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      label: row.label ?? undefined,
      meta: row.meta === null ? undefined : parseJsonColumn(row.meta, `model_catalog.meta[${row.id}]`),
      updatedAt: row.updated_at,
    }));
  }

  /** 模型目录删 */
  deleteModel(id: string): boolean {
    this.ensureOpen();
    return this.stmt(`DELETE FROM model_catalog WHERE id = ?`).run(id).changes > 0;
  }

  // ── 生命周期 ────────────────────────────────────────────────────────────────

  /** 关库（flush 由调用方先行——persistence.close 编舞；此处只管收尾） */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    // 只读句柄跳 checkpoint（readonly 连接上必失败——SQLITE_IOERR_WRITE 白噪）
    if (this.dbPath !== MEMORY_DB_PATH && !this.readonlyOpen) {
      checkpointTruncate(this.db, this.warn);
    }
    this.db.close();
  }

  /** 原生连接（宿主内消费位 = assembly createAuditFace〔audit_events 单写者〕；跨件勿散用——走 Store 方法面） */
  get connection(): Database.Database {
    return this.db;
  }

  /** 内存库判别（:memory: 形态的执法位消费——createSeededSession 拒绝面） */
  get inMemory(): boolean {
    return this.dbPath === MEMORY_DB_PATH;
  }
}

// ── 行形态与解析 ─────────────────────────────────────────────────────────────

interface RawEventRow {
  seq: number;
  type: string;
  time: number;
  data: string;
  ignorable: number;
  surface_op: string | null;
  source_event_seqs: string | null;
}

interface RawSessionRow {
  id: string;
  title: string | null;
  first_question_summary: string | null;
  origin: string;
  parent_id: string | null;
  seed_length: number;
  workspace_root: string | null;
  created_at: number;
  updated_at: number;
  last_seq: number;
  archived_at: number | null;
}

interface RawStoreStateRow {
  key: string;
  value: string;
  expires_at: number | null;
  kind: string;
}

interface RawCredentialRow {
  namespace: string;
  provider: string;
  api_key: string;
  meta: string | null;
  updated_at: number;
}

interface RawModelRow {
  id: string;
  provider: string;
  label: string | null;
  meta: string | null;
  updated_at: number;
}

interface RawIncidentRow {
  id: number;
  time: number;
  session_id: string | null;
  seq: number | null;
  type: string | null;
  reason: string;
}

/** 事件行 → 事件信封（JSON 列解析——失败即抛，调用方决定截断/跳过） */
function parseEventRow(row: RawEventRow): SessionEvent {
  const data = JSON.parse(row.data) as unknown;
  const surfaceOp = row.surface_op === null ? undefined : (JSON.parse(row.surface_op) as SessionEvent['surfaceOp']);
  const sourceEventSeqs = row.source_event_seqs === null ? undefined : (JSON.parse(row.source_event_seqs) as number[]);
  return {
    type: row.type,
    seq: row.seq,
    time: row.time,
    data,
    ...(row.ignorable ? { ignorable: true } : {}),
    ...(surfaceOp ? { surfaceOp } : {}),
    ...(sourceEventSeqs ? { sourceEventSeqs } : {}),
  };
}

/** sessions 原始行 → 读形态（NULL 列归一 undefined） */
function parseSessionRow(row: RawSessionRow): SessionRow {
  return {
    id: row.id,
    title: row.title ?? undefined,
    firstQuestionSummary: row.first_question_summary ?? undefined,
    origin: row.origin as SessionOrigin,
    parentId: row.parent_id ?? undefined,
    seedLength: row.seed_length,
    workspaceRoot: row.workspace_root ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSeq: row.last_seq,
    archivedAt: row.archived_at ?? undefined,
  };
}

// ── FTS body 抽取（索引面：全部 surface 类别事件——词汇注册表 category 判据）──

/** 事件信封 → FTS body（非 surface 类别返回 null 不入索引） */
function ftsBodyOf(event: SessionEvent): string | null {
  return ftsBodyOfRaw(event.type, JSON.stringify(event.data));
}

/** 行形态直达抽取（重建/审计面复用——避免先 parse 整信封再 stringify）。
 *  坏 JSON 与 maskedSpanOf 同律：warn + 视作无 body（不入索引、不入期望），
 *  不阻断重建/审计主流程——rebuildFts 是坏库场景的唯一修复腿（CLI
 *  sessions reindex），恰在唯一需要它的场景不得裸崩；ensureFtsIndex 的
 *  启动对账同理（整体 catch 吞异常 = 对账永久静默降级）。触发面限于
 *  surface 类别行（非 surface 类提前 return 不 parse）。
 * @param warn 坏行告警面（可选——写路径 ftsBodyOf 消费内存事件，其 data
 *  恒为合法 JSON 序列化产物，无坏形面） */
function ftsBodyOfRaw(type: string, dataJson: string, warn?: (message: string) => void): string | null {
  const meta = getEventTypeMeta(type);
  if (!meta || meta.category !== 'surface') return null;
  const parts: string[] = [];
  try {
    collectStringValues(JSON.parse(dataJson), parts, 0);
  } catch (err) {
    // 坏 data 行视作无 body 继续主流程（与 maskedSpanOf「坏 JSON 视作无遮蔽」同律）
    warn?.(`[persist] fts 抽体跳过坏 data 行（${type}）：${String(err)}`);
    return null;
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

/** 递归收集字符串值（只收值不收键——键名污染匹配面；深度帽防恶意嵌套） */
function collectStringValues(value: unknown, out: string[], depth: number): void {
  if (depth > 8) return;
  if (typeof value === 'string') {
    if (value.length > 0) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStringValues(item, out, depth + 1);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectStringValues(item, out, depth + 1);
  }
}

// ── 遮蔽区间感知（重建/审计与写路径同律：遮蔽指令同步删区间行）────────────────
//
// 写路径 writeTuple 在事件携带 surfaceOp 时同批 DELETE 区间行——「遮蔽即
// 不可检索」的执法语义。重建/审计若盲数全部 events 行（不读 surface_op 列），
// 被遮会话在抽样审计时即报伪缺口 {expected > actual}，调用方（memory 件
// ensureFtsIndex）随之触发全局 rebuildFts——重建把所有会话的被遮行整批
// 复活回索引。故两腿与写路径同一模型：落入遮蔽区间并集的行不计期望、不入索引。

/** 重建/审计的 FTS 扫描行形态（surface_op 列随读——遮蔽感知的判据源） */
interface FtsScanRow {
  session_id: string;
  seq: number;
  type: string;
  data: string;
  surface_op: string | null;
}

/** surface_op 列 JSON → 遮蔽区间 [start, end]；坏值/形状不全 → null（此处只
 *  做感知不执法——坏行的 fail 域在 loadEvents/queryEvents） */
function maskedSpanOf(surfaceOpJson: string | null): [number, number] | null {
  if (surfaceOpJson === null) return null;
  try {
    const op = JSON.parse(surfaceOpJson) as { start?: unknown; end?: unknown };
    if (typeof op.start === 'number' && typeof op.end === 'number') return [op.start, op.end];
  } catch {
    // 坏 JSON 视作无遮蔽（不阻断重建/审计主流程）
  }
  return null;
}

/** 按会话累计遮蔽区间表（重建的全库扫描腿——surfaceOp 区间并集） */
function maskedSpansBySession(rows: readonly FtsScanRow[]): Map<string, Array<[number, number]>> {
  const map = new Map<string, Array<[number, number]>>();
  for (const row of rows) {
    const span = maskedSpanOf(row.surface_op);
    if (span === null) continue;
    let spans = map.get(row.session_id);
    if (spans === undefined) map.set(row.session_id, (spans = []));
    spans.push(span);
  }
  return map;
}

/** seq 判属遮蔽区间并集（区间数 = 遮蔽指令事件数，量级远小于事件数——线性扫描即可） */
function seqMasked(spans: ReadonlyArray<readonly [number, number]> | undefined, seq: number): boolean {
  if (spans === undefined) return false;
  for (const [start, end] of spans) {
    if (seq >= start && seq <= end) return true;
  }
  return false;
}

// ── 游标编解码（queryEvents 分页令牌——不透明：base64url(JSON)）──────────────

/** 游标编码（上一页末行三元组） */
function encodeCursor(time: number, sessionId: string, seq: number): string {
  return Buffer.from(JSON.stringify({ t: time, s: sessionId, q: seq }), 'utf8').toString('base64url');
}

/** 游标解码（坏令牌 = 面向调用方的输入错误，fail-loud） */
function decodeCursor(cursor: string): [number, string, number] {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      t: number;
      s: string;
      q: number;
    };
    if (typeof parsed.t !== 'number' || typeof parsed.s !== 'string' || typeof parsed.q !== 'number') {
      throw new Error('shape');
    }
    return [parsed.t, parsed.s, parsed.q];
  } catch {
    throw new BaseError('PERSIST_DATA_CORRUPT', `queryEvents 游标不可解码：${cursor.slice(0, 32)}…`);
  }
}

// ── 会话分页游标解码（listSessionsPage 令牌——自持 `updatedAt:id` 透明形）──

/** 会话分页游标解码（lastIndexOf 切两段——id 尾段无冒号；坏令牌 fail-loud，
 *  decodeCursor 同律） */
function decodeSessionsCursor(cursor: string): [number, string] {
  const idx = cursor.lastIndexOf(':');
  const bad = (): never => {
    throw new BaseError('PERSIST_DATA_CORRUPT', `会话分页游标不可解码：${cursor.slice(0, 32)}…`);
  };
  if (idx <= 0) bad();
  const ts = Number(cursor.slice(0, idx));
  const id = cursor.slice(idx + 1);
  if (!Number.isFinite(ts) || id.length === 0) bad();
  return [ts, id];
}
