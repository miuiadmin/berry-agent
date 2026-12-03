/**
 * Store 测试——开库门禁序（版本链/备份/权限）/ schema 基线 / 事件写读 /
 * queryEvents 过滤维与游标 / FTS 对账三档 / store_state·credentials·
 * model_catalog·incidents 四小面（05 篇 §6/§9）。
 *
 * 分层纪律：真 better-sqlite3 临时目录库（非 mock 物理层——门禁序与事务
 * 语义只在真库上可断言）；词汇注册表用测试插件词补 FTS 索引面样本。
 */
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseError, registerEventType, type SessionEvent } from '../contracts/index.js';
import { CREDENTIALS_MIGRATION } from '../../plugins/credentials/index.js';
import { SessionLog } from '../session/index.js';
import { ephemeralSecretKey } from './secret-box.js';
import type { MigrationSpec } from './migrations.js';
import {
  FIRST_QUESTION_SUMMARY_MAX_CHARS,
  SESSION_ARCHIVED_AT_MIGRATION,
  SESSION_ARCHIVE_MIGRATION,
  clampTitleText,
  firstQuestionSummaryOf,
  openStore,
  prepareWal,
  sessionDisplayTitleOf,
  type EventWrite,
  type QuestionScanProbeInfo,
  type SessionRegistration,
  type Store,
} from './store.js';

/** 仓根目录（子进程 require('better-sqlite3') 的解析位——无需 tsx，只用到物理层依赖） */
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// 测试用 surface 类别插件词（FTS 索引面样本——词汇注册表 category 判据）
registerEventType({
  type: 'persist.test/note',
  category: 'surface',
  owner: 'persist.test',
  tier: 'stable',
  description: '测试用 surface 类别事件',
});

/** 断言抛指定码 */
function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable('未拒绝');
  } catch (err) {
    expect(err).toBeInstanceOf(BaseError);
    expect((err as BaseError).code).toBe(code);
  }
}

/**
 * 独立代理检测（高代理无低代理伴位 / 裸低代理均算独立——ES2023 lib 无
 * isWellFormed 类型面，手扫 UTF-16 码元配对；断言「无独立代理」即 well-formed）。
 */
function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++; // 成对——跳过低代理伴位
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true; // 低代理不在成对第二位即独立
    }
  }
  return false;
}

const REG: SessionRegistration = {
  origin: 'conversation',
  parentId: undefined,
  seedLength: 0,
  workspaceRoot: '/tmp/ws',
  title: undefined,
};

/** 造真事件（SessionLog 纯内存形态——信封形状与 seq 由 SessionLog 结构保证） */
function makeEvents(...specs: string[]): readonly SessionEvent[] {
  const log = new SessionLog({ sessionId: 'synthetic' });
  for (const text of specs) {
    log.append('turn/start', {});
    log.append('user/message', { content: text, source: 'user' });
  }
  return log.events();
}

/** 事件 → 写队列条目 */
function writesFor(
  sessionId: string,
  events: readonly SessionEvent[],
  registration: SessionRegistration = REG,
): EventWrite[] {
  return events.map((event) => ({ sessionId, event, registration }));
}

/**
 * v1 旧版库数据对照物（旧宿主写形直插）：本版 writeTuple 的 sessions upsert
 * 已依赖 v13 专列（05 §9——裸链库上不可写），而「升级日现场」的既有数据本就
 * 是旧宿主写的——以旧 SQL 直插才是诚实模拟。产物形与 writeEvents 等价：
 * events 4 行（seq 0..3）+ sessions 行（last_seq=3）。
 */
function seedLegacyRows(store: Store, sessionId: string): void {
  const db = store.connection;
  db.prepare(
    `INSERT INTO sessions (id, title, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq)
     VALUES (?, NULL, 'conversation', NULL, 0, NULL, 0, 0, 3)`,
  ).run(sessionId);
  const insert = db.prepare(
    `INSERT INTO events (session_id, seq, time, type, data, ignorable) VALUES (?, ?, 0, ?, ?, 0)`,
  );
  for (let seq = 0; seq < 4; seq++) {
    insert.run(sessionId, seq, 'persist.test/note', JSON.stringify({ text: `pre-${seq}` }));
  }
}

let dir: string;
let stores: Store[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-agent-store-test-'));
  stores = [];
});

afterEach(() => {
  for (const store of stores) store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** 开库助手（登记待关面 + 固定密钥注入避免测试目录撒密钥文件——secret-box 自有专测）。
 *  migrations 缺省带 SESSION_ARCHIVE_MIGRATION（v13）：writeTuple 的 sessions
 *  upsert 硬依赖专列（05 §9 专列兑现注——只经迁移加列、DDL 有意不折，与
 *  credentials v7 先例同形），件级测试库基线即含 v13；显式传参覆盖（BAD_CHAIN
 *  /换代链等自有链测试不受影响）。 */
function open(options: {
  dbPath: string;
  migrations?: readonly MigrationSpec[];
  warn?: (m: string) => void;
  clock?: () => number;
  /** 首问扫描观测注入位（67 轮批注——负缓存锁的实扫记账诊断面） */
  scanProbe?: (info: QuestionScanProbeInfo) => void;
}): Store {
  const store = openStore({
    dbPath: options.dbPath,
    dataDir: join(dir, 'data'),
    secretKey: ephemeralSecretKey(),
    migrations: options.migrations ?? [SESSION_ARCHIVE_MIGRATION, SESSION_ARCHIVED_AT_MIGRATION],
    warn: options.warn,
    clock: options.clock,
    scanProbe: options.scanProbe,
  });
  stores.push(store);
  return store;
}

describe('开库门禁序（05 §6.4/§6.5）', () => {
  it('全新库：单事务建链——七对象在场 + user_version=1 + application_id 印记', () => {
    // 裸链基线（migrations: []）——本测断言 v1 直通形，不享 helper 缺省 v13
    const store = open({ dbPath: join(dir, 'fresh.db'), migrations: [] });
    expect(store.headVersion).toBe(1);
    const names = (
      store.connection
        .prepare(
          `SELECT name FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' ORDER BY name`,
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    for (const expected of [
      'events',
      'sessions',
      'store_state',
      'credentials',
      'model_catalog',
      'session_fts',
      'persist_incidents',
      'idx_events_type',
      'idx_sessions_workspace',
      'idx_model_catalog_provider',
    ]) {
      expect(names).toContain(expected);
    }
    expect(store.connection.pragma('user_version', { simple: true })).toBe(1);
    expect(store.connection.pragma('application_id', { simple: true })).toBe(0x62616765);
  });

  it('重复打开：v=head 直通（无迁移无备份）', () => {
    const path = join(dir, 'reopen.db');
    // 裸链基线（同上——v=head 直通断言锚 v1）
    const a = open({ dbPath: path, migrations: [] });
    a.close();
    const b = open({ dbPath: path, migrations: [] });
    expect(b.headVersion).toBe(1);
  });

  it('高于 head → PERSIST_SCHEMA_TOO_NEW 拒开', () => {
    const path = join(dir, 'future.db');
    const foreign = new Database(path);
    foreign.exec(`CREATE TABLE t (x); PRAGMA user_version = 99;`);
    foreign.close();
    expectCode(() => open({ dbPath: path }), 'PERSIST_SCHEMA_TOO_NEW');
  });

  it('非空库但 user_version=0 → PERSIST_SCHEMA_UNRECOGNIZED（宁拒绝不误读）', () => {
    const path = join(dir, 'foreign.db');
    const foreign = new Database(path);
    foreign.exec(`CREATE TABLE someone_elses (x TEXT);`);
    foreign.close();
    expectCode(() => open({ dbPath: path }), 'PERSIST_SCHEMA_UNRECOGNIZED');
  });

  it('缺口迁移：迁移前备份库文件 + 逐版升到 head（旧版库 → 升级 → 断言）', () => {
    const path = join(dir, 'migrate.db');
    const first = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形（同三段剧 base）
    first.close();
    // 「v1 基线 + 迁移链头 2」模拟旧版库（v=1 < head=2 → 走迁移路）
    const migration = {
      version: 2,
      name: 'test-add-table',
      sql: `CREATE TABLE migrated_marker (id INTEGER PRIMARY KEY); INSERT INTO migrated_marker (id) VALUES (7);`,
    };
    const second = open({ dbPath: path, migrations: [migration] });
    expect(second.headVersion).toBe(2);
    expect(second.connection.pragma('user_version', { simple: true })).toBe(2);
    expect((second.connection.prepare(`SELECT id FROM migrated_marker`).get() as { id: number }).id).toBe(7);
    // 迁移前备份在场（.bak-v1）
    expect(existsSync(`${path}.bak-v1`)).toBe(true);
  });

  it('迁移前备份文件权限 0600（05 §6.6——备份承载全量操作者数据，权限面与主库一致）', () => {
    const path = join(dir, 'migrate-bak-mode.db');
    // v1 基线旧版库形（同缺口迁移测两段开库法）
    const first = open({ dbPath: path, migrations: [] });
    first.close();
    // 钉宽 umask：VACUUM INTO 走 SQLite open(2) 以 0644 & ~umask 建新文件——
    // 显式钉 022 防 CI 窄 umask（077）环境下修前形恰好 0600 假绿
    const prevUmask = process.umask(0o022);
    try {
      const second = open({
        dbPath: path,
        migrations: [
          { version: 2, name: 'test-bak-mode', sql: `CREATE TABLE bak_mode_marker (id INTEGER PRIMARY KEY);` },
        ],
      });
      expect(second.headVersion).toBe(2);
      const backupPath = `${path}.bak-v1`;
      expect(existsSync(backupPath)).toBe(true);
      // 修前形：备份裸落 0644（「原件上锁、副本敞开」权限倒挂——全量对话史+
      // 凭证密文快照他户可读且长期留存暴露）；修后 repairFileMode 补 0600
      expect(statSync(backupPath).mode & 0o777).toBe(0o600);
    } finally {
      process.umask(prevUmask);
    }
  });

  it('库文件 0600 自检修复辖 WAL/SHM 侧车（63 轮件 E——崩溃残卷宽权限侧车明文窗收口）', () => {
    const path = join(dir, 'sidecar-mode.db');
    const walPath = `${path}-wal`;
    const shmPath = `${path}-shm`;
    // 第一段：建库到 head。净退出 close 会 checkpoint 收卷并删除侧车——
    // 崩溃残卷形须以「raw 连接写一帧后悬置不 close」构造：-wal 含真实帧
    // 在场（4KB+）、-shm 在场，正是进程崩溃后磁盘上的标准残卷形
    const seed = open({ dbPath: path });
    seed.close();
    const raw = new Database(path);
    raw.exec(
      `INSERT INTO events (session_id, seq, type, time, data, ignorable) VALUES ('s-residue', 0, 'user/message', 1, '{}', 0)`,
    );
    expect(statSync(walPath).size).toBeGreaterThan(0); // 残卷帧真在场（空侧车会被 sqlite 重建承袭主库模式——假绿形，见下注）
    // 外部权限漂移：两侧车 chmod 0644（显式钉宽不随 umask）。侧车承载 WAL
    // 窗已提交事件明文，宽权限即他户可读——05 §6.6 库文件族「仅属主可读写」
    // 承诺不能只辖主库本尊
    chmodSync(walPath, 0o644);
    chmodSync(shmPath, 0o644);
    // 第二段：head 版重开（纯读路径——无 bootstrap/迁移写；实测注：零长空
    // 侧车会被 SQLite 重建且模式承袭已修复的主库（0600），恰好掩盖漏网；
    // 唯含真帧的在场侧车才呈漏网裸形——SQLite 采纳原文件不重建不改模式）
    const store = open({ dbPath: path });
    expect(store.headVersion).toBe(15);
    // 修前红：自检修复只呼主库路径——两 0644 侧车原样漏网（WAL 窗明文敞开）
    expect(statSync(walPath).mode & 0o777).toBe(0o600);
    expect(statSync(shmPath).mode & 0o777).toBe(0o600);
    // 主库本尊同拍修复在位（并位确认——既有单呼不被分心）
    expect(statSync(path).mode & 0o777).toBe(0o600);
    // 残卷帧经恢复可读（侧车被修复不碍 wal 采纳——数据零损）
    expect(store.loadEvents('s-residue')).toHaveLength(1);
    raw.close();
  });

  it('全新库豁免迁移前备份（十六役补扫 N10）：带链首开零 .bak 残留零误导 warn，迁移链照跑', () => {
    const path = join(dir, 'fresh-chain.db');
    const warns: string[] = [];
    // 全新库 + 迁移链首开 = 生产形（bootstrap 置 v1 → v1 < head=15）
    const store = open({ dbPath: path, warn: (m) => warns.push(m) }); // 缺省链 = v13 档案两列 + v15 归档位
    expect(store.headVersion).toBe(15);
    // 迁移链照跑（豁免仅及备份与 warn）：user_version 到 head + v13/v15 专列建就
    expect(store.connection.pragma('user_version', { simple: true })).toBe(15);
    const cols = store.connection.prepare(`SELECT name FROM pragma_table_info('sessions')`).all() as {
      name: string;
    }[];
    expect(cols.map((c) => c.name)).toContain('first_question_summary');
    expect(cols.map((c) => c.name)).toContain('archived_at');
    // 零 .bak-v1 残留 + 零「迁移前备份」warn——刚建链的库无用户数据可备份
    expect(existsSync(`${path}.bak-v1`)).toBe(false);
    expect(warns.some((m) => m.includes('迁移前备份'))).toBe(false);
  });

  it('数据跨开库存活（WAL 落盘语义 + 退出 checkpoint 收卷）', () => {
    const path = join(dir, 'durable.db');
    const a = open({ dbPath: path });
    a.writeEvents(writesFor('s1', makeEvents('hello durable')));
    a.close();
    const b = open({ dbPath: path });
    expect(b.loadEvents('s1')).toHaveLength(2);
  });
});

describe('事件写读（05 §6.3 批写 + §4 完整性）', () => {
  it('批写落库 + loadEvents 全量往返（信封字段保真：surfaceOp/sourceEventSeqs）', () => {
    const store = open({ dbPath: join(dir, 'rw.db') });
    const log = new SessionLog({ sessionId: 'x' });
    log.append('turn/start', {});
    log.append('user/message', { content: 'hi', source: 'user' });
    log.appendWithSurfaceOp('persist.test/note', { text: '摘要' }, { op: 'replace', start: 0, end: 1 }, [0, 1]);
    store.writeEvents(writesFor('s-env', log.events()));
    const back = store.loadEvents('s-env');
    expect(back).toHaveLength(3);
    expect(back[2]!.surfaceOp).toEqual({ op: 'replace', start: 0, end: 1 });
    expect(back[2]!.sourceEventSeqs).toEqual([0, 1]);
  });

  it('写序违约 → PERSIST_DATA_CORRUPT（seq 跳号 fail-loud；71 轮批注后行在册形专测——行缺席形归 PERSIST_SESSION_ABSENT，见跨进程删除拒笔 describe）', () => {
    const store = open({ dbPath: join(dir, 'order.db') });
    const events = makeEvents('a', 'b'); // seq 0..3
    // 先建行 + 游标（71 轮批注「行缺席 ⟺ 已被删」拒笔后，无行直写 seq>0 的
    // 旧签名改判缺席码——写序违约锁以行在册形承载，语义面不变）
    store.writeEvents(writesFor('s-order', [events[0]!])); // seq 0 落库（游标 → 0）
    expectCode(() => store.writeEvents(writesFor('s-order', [events[2]!])), 'PERSIST_DATA_CORRUPT'); // 跳 seq 1
  });

  it('游标后被占的 seq → SQLITE_CONSTRAINT 原样抛（writeEvents 面——毒丸分类归 write-behind）', () => {
    const path = join(dir, 'dupe.db');
    const store = open({ dbPath: path });
    const events = makeEvents('a', 'b'); // seq 0..3
    store.writeEvents(writesFor('s-dupe', events.slice(0, 2))); // 0..1 落库（游标推进到 1）
    // 外部连接抢占 seq=2（多连接竞速的最小形——单写者纪律靠 host 装配保证）
    const raw = new Database(path);
    raw.exec(
      `INSERT INTO events (session_id, seq, type, time, data, ignorable) VALUES ('s-dupe', 2, 'user/message', 0, '{}', 0)`,
    );
    raw.close();
    // Store 续写 seq=2：连续性断言通过（期望 2）但 PK 撞外部行 → 约束违例原样抛
    expect(() => store.writeEvents(writesFor('s-dupe', [events[2]!]))).toThrowError(/UNIQUE|CONSTRAINT/i);
  });

  it('撕裂尾 heal：末行 data 损坏 → 截断残卷 + warn + 前缀可读；追加续写不撞', () => {
    const path = join(dir, 'torn.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-torn', makeEvents('a', 'b'))); // seq 0..3
    store.close();
    // 外因损坏末行 data（模拟断电半写残卷）——坏位之后无行 = 撕裂尾
    const raw = new Database(path);
    raw.exec(`UPDATE events SET data = '{not-json' WHERE session_id = 's-torn' AND seq = 3`);
    raw.close();
    const warns: string[] = [];
    const healed = open({ dbPath: path, warn: (m) => warns.push(m) });
    const back = healed.loadEvents('s-torn');
    expect(back).toHaveLength(3); // seq 0..2 保留，3 号残卷截断
    expect(back.map((e) => e.seq)).toEqual([0, 1, 2]);
    expect(warns.join('\n')).toContain('撕裂尾截断');
    // 截断后续写 seq=3 不撞（游标已回退 + 行已删）
    const cont = new SessionLog({ sessionId: 's-torn', seed: back });
    cont.append('user/message', { content: 'after heal', source: 'user' });
    expect(() => healed.writeEvents(writesFor('s-torn', cont.events().slice(3)))).not.toThrow();
    expect(healed.loadEvents('s-torn')).toHaveLength(4);
  });

  it('中段损坏（坏行后仍有好行）→ PERSIST_DATA_CORRUPT 宁拒勿删', () => {
    const path = join(dir, 'midcorrupt.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-mid', makeEvents('a', 'b', 'c')));
    store.close();
    const raw = new Database(path);
    raw.exec(`UPDATE events SET data = '{bad' WHERE session_id = 's-mid' AND seq = 1`);
    raw.close();
    const reopened = open({ dbPath: path });
    expectCode(() => reopened.loadEvents('s-mid'), 'PERSIST_DATA_CORRUPT');
  });

  it('seq 洞（中段缺行）同样宁拒勿删', () => {
    const path = join(dir, 'hole.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-hole', makeEvents('a', 'b')));
    store.close();
    const raw = new Database(path);
    raw.exec(`DELETE FROM events WHERE session_id = 's-hole' AND seq = 1`);
    raw.close();
    const reopened = open({ dbPath: path });
    expectCode(() => reopened.loadEvents('s-hole'), 'PERSIST_DATA_CORRUPT');
  });

  it('写失败游标不推进：批内失败事务回滚后，内存游标保持在事务前值（重试不被误诊写序违约）', () => {
    const store = open({ dbPath: join(dir, 'cursor-rollback.db') });
    // 蓄底：一笔成功批写（sessions 行 + 内存游标推进至前缀尾 1）
    store.writeEvents(writesFor('s-rollback', makeEvents('seed')));
    // 批写中段失败构造（确定性，不依赖注入落点）：A 合法（seq2 先落库并
    // 推进游标）+ B 违约（seq99 撞连续性断言）→ better-sqlite3 事务整体
    // 回滚——库内 A 行消失，但缺陷形下游标已被 A 推进到 2（cursors.set
    // 在事务回调内、不随回滚撤销）。等价于 SQLITE_FULL 落 COMMIT 边界的
    // 物理形（enospc.test.ts hdiutil 真注入实测的 b 形——语句已过、COMMIT
    // 失败、库回滚而游标已走）。
    const good = (seq: number): SessionEvent => ({
      type: 'user/message',
      seq,
      time: 42_000 + seq,
      data: { content: `row-${seq}`, source: 'user' },
    });
    const bad: SessionEvent = { ...good(99), seq: 99 };
    expectCode(
      () => store.writeEvents(writesFor('s-rollback', [good(2), bad])),
      'PERSIST_DATA_CORRUPT', // 真违约 fail-loud（既有行为——本 it 锁的是回滚后的游标面）
    );
    // 库内已随事务回滚：仅余前缀（A 行不在）
    const seqsAfterRollback = store.connection
      .prepare(`SELECT seq FROM events WHERE session_id = ? ORDER BY seq`)
      .all('s-rollback') as { seq: number }[];
    expect(seqsAfterRollback.map((r) => r.seq)).toEqual([0, 1]);
    // 缺陷关键断言：重试合法批写（seq2 续接前缀）必须成功。修复前游标
    // 停在 2（库内却无该行），此处撞连续性断言误诊 PERSIST_DATA_CORRUPT
    // ——真因（前批整体回滚）被「写序违约 bug 指示器」遮蔽，与真违约
    // 不可分辨；修复后游标随事务回滚保持事务前值，重试即成功。
    store.writeEvents(writesFor('s-rollback', [good(2), good(3)]));
    const seqsFinal = store.connection
      .prepare(`SELECT seq FROM events WHERE session_id = ? ORDER BY seq`)
      .all('s-rollback') as { seq: number }[];
    expect(seqsFinal.map((r) => r.seq)).toEqual([0, 1, 2, 3]);
    expect(store.connection.prepare(`SELECT last_seq FROM sessions WHERE id = ?`).get('s-rollback')).toEqual({
      last_seq: 3,
    });
  });

  it('SQLITE_FULL 语句中段失败：首写与重试均诚实磁盘满码，解帽后同条落账 seq 连续', () => {
    const store = open({ dbPath: join(dir, 'cursor-full.db') });
    const seeded = makeEvents('seed');
    store.writeEvents(writesFor('s-full', seeded));
    // 帽注入：max_page_count 钉当前页数 + 64KiB 大载荷下一条必申新页 →
    // SQLITE_FULL（进程内纯注入、免物理挂载——落点为语句中段页分配受检）
    const pages = store.connection.pragma('page_count', { simple: true }) as number;
    store.connection.pragma(`max_page_count = ${pages}`);
    const fat: SessionEvent = {
      type: 'user/message',
      seq: seeded.length,
      time: 42_000,
      data: { content: 'x'.repeat(64 * 1024), source: 'user' },
    };
    const fatWrite = { sessionId: 's-full', event: fat, registration: REG };
    // 首写失败 + 同条重试（帽未解）均诚实 SQLITE_FULL——不因游标状态变形
    for (const label of ['首写', '重试']) {
      let err: { code?: string } | undefined;
      try {
        store.writeEventSingle(fatWrite);
      } catch (thrown) {
        err = thrown as { code?: string };
      }
      expect(err?.code, label).toBe('SQLITE_FULL');
    }
    // 解帽重试同条：成功落账——seq 续接前缀无跳号、sessions.last_seq 对齐
    store.connection.pragma('max_page_count = 1073741823');
    store.writeEventSingle(fatWrite);
    const seqs = store.connection.prepare(`SELECT seq FROM events WHERE session_id = ? ORDER BY seq`).all('s-full') as {
      seq: number;
    }[];
    expect(seqs.map((r) => r.seq)).toEqual([0, 1, seeded.length]);
    expect(store.connection.prepare(`SELECT last_seq FROM sessions WHERE id = ?`).get('s-full')).toEqual({
      last_seq: seeded.length,
    });
  });
});

describe('sessions 行面', () => {
  it('首写登记身份列 + 后续只推进（血缘首登为准不回改）', () => {
    const store = open({ dbPath: join(dir, 'sessions.db') });
    const reg: SessionRegistration = { ...REG, parentId: 'p-1', seedLength: 3, origin: 'fork', title: '初名' };
    // 同一日志分两批写（seq 连续——批界不是会话界）
    const log = new SessionLog({ sessionId: 'row' });
    log.append('turn/start', {});
    log.append('user/message', { content: 'a', source: 'user' });
    store.writeEvents(writesFor('s-row', log.events(), reg));
    // 后续批以不同登记快照写——身份列不被覆盖
    const reg2: SessionRegistration = { ...REG, title: '改名' };
    log.append('turn/start', {});
    log.append('user/message', { content: 'b', source: 'user' });
    store.writeEvents(writesFor('s-row', log.events().slice(2), reg2));
    const row = store.getSessionRow('s-row');
    expect(row?.origin).toBe('fork');
    expect(row?.parentId).toBe('p-1');
    expect(row?.seedLength).toBe(3);
    expect(row?.title).toBe('初名');
    expect(row?.lastSeq).toBe(3);
    // 标题独立更新面
    expect(store.updateSessionTitle('s-row', '新标题')).toBe(true);
    expect(store.getSessionRow('s-row')?.title).toBe('新标题');
    expect(store.updateSessionTitle('s-ghost', 'x')).toBe(false);
  });

  it('registerSessionRow 先行落行（空种子形态）+ 不与后续写冲突', () => {
    const store = open({ dbPath: join(dir, 'reg.db') });
    store.registerSessionRow('s-reg', { ...REG, title: '先行' });
    const row = store.getSessionRow('s-reg');
    expect(row?.title).toBe('先行');
    expect(row?.lastSeq).toBe(-1); // -1 = 无事件（与游标起点一致——首事件 seq 0 可直写）
    // 后续事件写沿用写路径 upsert（身份列不被覆盖、last_seq 推进）
    store.writeEvents(writesFor('s-reg', makeEvents('a').slice(0, 1)));
    expect(store.getSessionRow('s-reg')?.lastSeq).toBe(0);
    expect(store.getSessionRow('s-reg')?.title).toBe('先行');
  });

  it('listSessions workspaceRoot 过滤 + updated_at 倒序', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'list.db'), clock: () => clock });
    const regA: SessionRegistration = { ...REG, workspaceRoot: '/ws/a' };
    const regB: SessionRegistration = { ...REG, workspaceRoot: '/ws/b' };
    s.writeEvents(writesFor('sa', makeEvents('a1'), regA));
    clock = 2_000;
    s.writeEvents(writesFor('sb', makeEvents('b1'), regB));
    clock = 3_000;
    s.writeEvents(writesFor('sa2', makeEvents('a2'), regA));
    const inA = s.listSessions({ workspaceRoot: '/ws/a' });
    expect(inA.map((r) => r.id)).toEqual(['sa2', 'sa']); // 最新写在前
    expect(s.listSessions()).toHaveLength(3);
    expect(s.listSessions()[0]!.id).toBe('sa2');
  });

  it('listSessionsAll 全量读面（R178 目标解析候选池——不受 listSessions 100 窗截断）：view 三态过滤（修前红：方法不存在——名解析落 100 窗会让窗外会话按名寻址恒不中）', () => {
    const s = open({ dbPath: join(dir, 'list-all.db') });
    for (let i = 0; i < 130; i += 1) {
      s.registerSessionRow(`s-${String(i).padStart(3, '0')}`, { ...REG, title: `t${i}` });
    }
    expect(s.listSessions()).toHaveLength(100); // 既有默认窗（零变）
    expect(s.listSessionsAll()).toHaveLength(130); // 全量——解析池不截断
    s.setSessionArchived('s-000', 1);
    const active = s.listSessionsAll({ view: 'active' });
    expect(active).toHaveLength(129);
    expect(active.some((r) => r.id === 's-000')).toBe(false);
    expect(s.listSessionsAll({ view: 'archived' }).map((r) => r.id)).toEqual(['s-000']);
    expect(s.listSessionsAll({ view: 'all' })).toHaveLength(130);
  });

  // ── listSessionsPage 游标分页（挖掘 51 轮件 A——切换器超窗老会话可达）──
  // 五行集：sa(3000) / 同刻 2000 sb+sb2 / 同刻 1000 sc+sz——复合序
  // updated_at DESC, id DESC 全序 = sa → sb2 → sb → sz → sc
  const pageStore = (name: string): ReturnType<typeof open> => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, name), clock: () => clock });
    s.writeEvents(writesFor('sc', makeEvents('c1')));
    s.writeEvents(writesFor('sz', makeEvents('z1')));
    clock = 2_000;
    s.writeEvents(writesFor('sb', makeEvents('b1')));
    s.writeEvents(writesFor('sb2', makeEvents('b2')));
    clock = 3_000;
    s.writeEvents(writesFor('sa', makeEvents('a1')));
    return s;
  };

  it('listSessionsPage 三页游走 + 同刻并列 id 决序 + 末页诚实 null', () => {
    const s = pageStore('page.db');
    // 页1（首拉腿——cursor 缺席同复合序）：同刻 2000 组 id desc 先 sb2 后 sb
    const p1 = s.listSessionsPage({ limit: 2 });
    expect(p1.rows.map((r) => r.id)).toEqual(['sa', 'sb2']);
    expect(p1.nextCursor).toBe('2000:sb2');
    // 页2（续页腿——行值谓词 (updated_at, id) < (2000, sb2)）
    const p2 = s.listSessionsPage({ limit: 2, cursor: p1.nextCursor! });
    expect(p2.rows.map((r) => r.id)).toEqual(['sb', 'sz']);
    expect(p2.nextCursor).toBe('1000:sz');
    // 页3（末页——探针不足诚实 null，无跨页重复无跳行）
    const p3 = s.listSessionsPage({ limit: 2, cursor: p2.nextCursor! });
    expect(p3.rows.map((r) => r.id)).toEqual(['sc']);
    expect(p3.nextCursor).toBeNull();
  });

  it('listSessionsPage workspaceRoot 过滤腿 + limit 缺省 100 + 坏游标 fail-loud', () => {
    const s = open({ dbPath: join(dir, 'page-ws.db') });
    const regA: SessionRegistration = { ...REG, workspaceRoot: '/ws/a' };
    const regB: SessionRegistration = { ...REG, workspaceRoot: '/ws/b' };
    s.writeEvents(writesFor('wa', makeEvents('a1'), regA));
    s.writeEvents(writesFor('wb', makeEvents('b1'), regB));
    // 过滤腿：ws/a 只见 wa
    const filtered = s.listSessionsPage({ workspaceRoot: '/ws/a' });
    expect(filtered.rows.map((r) => r.id)).toEqual(['wa']);
    expect(filtered.nextCursor).toBeNull();
    // 过滤 + 续页组合：cursor 越界（早于全部行）→ 空页诚实 null
    const beyond = s.listSessionsPage({ workspaceRoot: '/ws/a', cursor: '500:xx' });
    expect(beyond.rows).toEqual([]);
    expect(beyond.nextCursor).toBeNull();
    // limit 缺省 100（探针形不变——2 行集全呈现）
    expect(s.listSessionsPage().rows).toHaveLength(2);
    // 坏游标 fail-loud（decodeSessionsCursor——无冒号形拒解）
    expect(() => s.listSessionsPage({ cursor: 'garbage' })).toThrow(/游标不可解码/);
  });

  it('listSessionsPage sort 排序键（R34 工具栏 Sort——2026-12-02 TUI 对标 Codex 批 07 §4.1 L220 批注）：缺省 updated 既有复合序零变；created = created_at DESC, id DESC，续页游标时间戳段随键换列（两页同序防重）；countSessions workspaceRoot 谓词同过滤（修前红：无 sort 位、count 无目录谓词）', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'page-sort.db'), clock: () => clock });
    const logOld = new SessionLog({ sessionId: 'old' });
    logOld.append('turn/start', {});
    logOld.append('user/message', { content: 'o1', source: 'user' });
    s.writeEvents(writesFor('old', logOld.events())); // created 1000
    clock = 2_000;
    s.writeEvents(writesFor('mid', makeEvents('m1'))); // created 2000
    clock = 3_000;
    s.writeEvents(writesFor('new', makeEvents('n1'))); // created 3000
    clock = 9_000;
    logOld.append('turn/start', {}); // 续写（seq 递增——写序律）
    logOld.append('user/message', { content: 'o2', source: 'user' });
    s.writeEvents(writesFor('old', logOld.events().slice(2))); // old 后续写——updated 9000
    // 缺省 updated：old(9000) → new → mid（既有零变）
    expect(s.listSessionsPage().rows.map((r) => r.id)).toEqual(['old', 'new', 'mid']);
    expect(s.listSessionsPage({ sort: 'updated' }).rows.map((r) => r.id)).toEqual(['old', 'new', 'mid']);
    // created：new(3000) → mid(2000) → old(1000)；续页游标时间戳段 = created_at
    const c1 = s.listSessionsPage({ sort: 'created', limit: 2 });
    expect(c1.rows.map((r) => r.id)).toEqual(['new', 'mid']);
    expect(c1.nextCursor).toBe('2000:mid');
    const c2 = s.listSessionsPage({ sort: 'created', limit: 2, cursor: c1.nextCursor! });
    expect(c2.rows.map((r) => r.id)).toEqual(['old']);
    expect(c2.nextCursor).toBeNull();
    // countSessions workspaceRoot 谓词（R34 Filter——「清单与总数同过滤」）
    const regA: SessionRegistration = { ...REG, workspaceRoot: '/ws/sort-a' };
    const regB: SessionRegistration = { ...REG, workspaceRoot: '/ws/sort-b' };
    s.writeEvents(writesFor('wa', makeEvents('wa1'), regA));
    s.writeEvents(writesFor('wb', makeEvents('wb1'), regB));
    s.writeEvents(writesFor('wc', makeEvents('wc1'), regA));
    expect(s.countSessions({ workspaceRoot: '/ws/sort-a' })).toBe(2);
    expect(s.countSessions({ workspaceRoot: '/ws/sort-b' })).toBe(1);
    expect(s.countSessions()).toBe(6);
  });

  it('countSessions 全量计数（不受清单 limit 窗影响——B2 截断披露单源）', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'count.db'), clock: () => clock });
    for (const id of ['ca', 'cb', 'cc']) {
      clock += 1_000;
      s.writeEvents(writesFor(id, makeEvents(`${id}-ev`)));
    }
    // 修前红：countSessions 缺席——清单窗截 2 行而全量计数应 3（截断披露的真源）
    expect(s.listSessions({ limit: 2 })).toHaveLength(2);
    expect(s.countSessions()).toBe(3);
  });

  // ── 会话归档面（53 轮件 B——v15 archived_at 专列 + 视图过滤 + 位翻非删行）──

  it('setSessionArchived 位翻非删行：archivedAt 落列/清位、updated_at 不动、缺 id 诚实 false', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'arch.db'), clock: () => clock });
    s.writeEvents(writesFor('sa1', makeEvents('a')));
    clock = 2_000;
    s.writeEvents(writesFor('sa2', makeEvents('b')));
    const updatedBefore = s.getSessionRow('sa1')!.updatedAt;
    // 归档：位落（时间戳入列）
    expect(s.setSessionArchived('sa1', 9_000)).toBe(true);
    expect(s.getSessionRow('sa1')!.archivedAt).toBe(9_000);
    // 位翻不触 updated_at（归档纯视图性——清单序不因归档跳动）
    expect(s.getSessionRow('sa1')!.updatedAt).toBe(updatedBefore);
    // 未归档行 archivedAt 缺席
    expect(s.getSessionRow('sa2')!.archivedAt).toBeUndefined();
    // 恢复：位清（NULL = 活跃）
    expect(s.setSessionArchived('sa1', null)).toBe(true);
    expect(s.getSessionRow('sa1')!.archivedAt).toBeUndefined();
    // 缺 id 诚实 false（不造行）
    expect(s.setSessionArchived('s-ghost', 9_000)).toBe(false);
  });

  it('view 三态过滤：active/archived/all——listSessions/listSessionsPage/countSessions 同过滤，缺省 all 零行为变', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'view.db'), clock: () => clock });
    for (const id of ['va', 'vb', 'vc']) {
      clock += 1_000;
      s.writeEvents(writesFor(id, makeEvents(`${id}-ev`)));
    }
    s.setSessionArchived('vb', 9_000);
    // active：只见未归档
    expect(s.listSessions({ view: 'active' }).map((r) => r.id)).toEqual(['vc', 'va']);
    // archived：只见归档
    expect(s.listSessions({ view: 'archived' }).map((r) => r.id)).toEqual(['vb']);
    // all（缺省同形）：全量——既有消费面（CLI/webui/SDK/obs）零行为变
    expect(s.listSessions().map((r) => r.id)).toEqual(['vc', 'vb', 'va']);
    expect(s.listSessions({ view: 'all' }).map((r) => r.id)).toEqual(['vc', 'vb', 'va']);
    // 计数同过滤（TUI 清单与总数同视图——分母一致）
    expect(s.countSessions({ view: 'active' })).toBe(2);
    expect(s.countSessions({ view: 'archived' })).toBe(1);
    expect(s.countSessions()).toBe(3);
    // 分页同过滤
    expect(s.listSessionsPage({ view: 'archived' }).rows.map((r) => r.id)).toEqual(['vb']);
    expect(s.listSessionsPage({ view: 'active', limit: 1 }).rows.map((r) => r.id)).toEqual(['vc']);
  });

  it('B4 R185 workspaceRoots IN 谓词与 origins 过滤谓词（listSessions / listSessionsPage / countSessions 同过滤；空数组返回空不炸 SQL；缺省零行为变）', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'r185.db'), clock: () => clock });
    const write = (id: string, workspaceRoot: string, origin: SessionRegistration['origin']) => {
      clock += 1_000;
      s.writeEvents(writesFor(id, makeEvents(`${id}-ev`), { ...REG, workspaceRoot, origin }));
    };
    write('m-conv', '/repo/main', 'conversation');
    write('w-fork', '/repo/wt1', 'fork');
    write('w-imp', '/repo/wt1', 'import');
    write('m-del', '/repo/main', 'delegation');
    write('w-trig', '/repo/wt1', 'trigger');
    write('other', '/elsewhere', 'conversation');

    // ① workspaceRoots IN 谓词（同仓多 worktree 根）
    const repoOpts = { workspaceRoots: ['/repo/main', '/repo/wt1'] };
    expect(s.listSessions(repoOpts).map((r) => r.id)).toEqual(['w-trig', 'm-del', 'w-imp', 'w-fork', 'm-conv']);
    expect(s.listSessionsPage(repoOpts).rows.map((r) => r.id)).toEqual([
      'w-trig',
      'm-del',
      'w-imp',
      'w-fork',
      'm-conv',
    ]);
    expect(s.countSessions(repoOpts)).toBe(5);
    // 空数组安全返回空 / 0（不拼非法 SQL IN ()）
    expect(s.listSessions({ workspaceRoots: [] })).toEqual([]);
    expect(s.listSessionsPage({ workspaceRoots: [] })).toEqual({ rows: [], nextCursor: null });
    expect(s.countSessions({ workspaceRoots: [] })).toBe(0);

    // ② origins 过滤谓词（人面来源 vs 全部来源）
    const human = ['conversation', 'fork', 'import'] as const;
    expect(s.listSessions({ origins: human }).map((r) => r.id)).toEqual(['other', 'w-imp', 'w-fork', 'm-conv']);
    expect(s.listSessionsPage({ origins: human }).rows.map((r) => r.id)).toEqual([
      'other',
      'w-imp',
      'w-fork',
      'm-conv',
    ]);
    expect(s.countSessions({ origins: human })).toBe(4);
    expect(s.listSessions({ origins: [] })).toEqual([]);
    expect(s.countSessions({ origins: [] })).toBe(0);

    // ③ 复合：workspaceRoots + origins + 分页游标
    const p1 = s.listSessionsPage({ workspaceRoots: ['/repo/main', '/repo/wt1'], origins: human, limit: 2 });
    expect(p1.rows.map((r) => r.id)).toEqual(['w-imp', 'w-fork']);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = s.listSessionsPage({
      workspaceRoots: ['/repo/main', '/repo/wt1'],
      origins: human,
      limit: 2,
      cursor: p1.nextCursor!,
    });
    expect(p2.rows.map((r) => r.id)).toEqual(['m-conv']);
    expect(p2.nextCursor).toBeNull();
    expect(s.countSessions({ workspaceRoots: ['/repo/main', '/repo/wt1'], origins: human })).toBe(3);

    // ④ 缺省无过滤（既有消费面零行为变）
    expect(s.countSessions()).toBe(6);
  });

  it('listSessionsPage view 腿与游标分页正交：archived 视图分页不漏不重', () => {
    let clock = 1_000;
    const s = open({ dbPath: join(dir, 'view-page.db'), clock: () => clock });
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      clock += 1_000;
      s.writeEvents(writesFor(id, makeEvents(`${id}-ev`)));
    }
    s.setSessionArchived('p2', 9_000);
    s.setSessionArchived('p4', 9_000);
    // active 全序 = p3 → p1；分页（limit 1）走两页不漏不重
    const a1 = s.listSessionsPage({ view: 'active', limit: 1 });
    expect(a1.rows.map((r) => r.id)).toEqual(['p3']);
    expect(a1.nextCursor).not.toBeNull();
    const a2 = s.listSessionsPage({ view: 'active', limit: 1, cursor: a1.nextCursor! });
    expect(a2.rows.map((r) => r.id)).toEqual(['p1']);
    expect(a2.nextCursor).toBeNull(); // active 域尽——不越视图借行
  });

  it('deleteSession 三删同事务（events/fts/行）', () => {
    const store = open({ dbPath: join(dir, 'del.db') });
    store.writeEvents(writesFor('s-del', makeEvents('findme')));
    expect(store.searchSessionFts('s-del', 'findme')).toHaveLength(1);
    expect(store.deleteSession('s-del')).toBe(true);
    expect(store.getSessionRow('s-del')).toBeUndefined();
    expect(store.queryEvents({ sessionId: 's-del' }).events).toHaveLength(0);
    expect(store.searchSessionFts('s-del', 'findme')).toHaveLength(0);
    expect(store.deleteSession('s-del')).toBe(false);
  });

  it('零事件已登记会话删除如实返 true（挖掘 21 轮件2——gone 锚 sessions 行非 events 计数）', () => {
    const store = open({ dbPath: join(dir, 'del-empty.db') });
    // 预落行形态（/rename stageSessionTitle 路真实产物）：sessions 行在场、events 零行
    store.registerSessionRow('s-reg-del', { ...REG, title: '空会话' });
    expect(store.getSessionRow('s-reg-del')?.lastSeq).toBe(-1);
    // 行删除真实发生（幂等腿照 false）——修前红：gone 锚 events 计数恒 0 谎报
    // 「未删除」误导 CLI exit 1 / webui 404（行已不可逆消失，回执谎称缺席）
    expect(store.deleteSession('s-reg-del')).toBe(true);
    expect(store.getSessionRow('s-reg-del')).toBeUndefined();
    expect(store.deleteSession('s-reg-del')).toBe(false); // 双删幂等诚实缺席
  });

  it('retireCursor：retire 路游标出册后续写自 sessions.last_seq 重初始化（连续性断言不破——05 retire 清账律，第十一轮修前红：面不存在即 TypeError）', () => {
    const store = open({ dbPath: join(dir, 'retire-cursor.db') });
    const events = makeEvents('a', 'b'); // seq 0..3
    store.writeEvents(writesFor('s-retire', events.slice(0, 2))); // 0..1 落库（游标推进到 1）
    // retire 路出册（修前红锚：面不存在 → TypeError；修后真清账——durable 行保留）
    store.retireCursor('s-retire');
    // 续写 seq 2：游标缺席自 sessions.last_seq（=1）重初始化——期望 seq 恰 2，
    // 连续性断言通过（retire→迟到写笔单追加者律的结构性前提）
    expect(() => store.writeEvents(writesFor('s-retire', [events[2]!]))).not.toThrow();
    expect(store.loadEvents('s-retire')).toHaveLength(3);
    // durable 面保留（retire 非删除路——行在场）
    expect(store.getSessionRow('s-retire')).toBeDefined();
    // 幂等：缺席/在场键再删均零副作用（double-delete 无害——deleteSession 路同键）
    expect(() => store.retireCursor('s-retire')).not.toThrow();
  });
});

describe('跨进程删除拒笔（writeTuple 行缺席——05 §2.5 2026-10-19 挖掘 71 轮批注）', () => {
  /** 迟到笔构造：既有前缀（seq 0..1）之后的高位续笔（time 抬升免同刻） */
  function lateEvents(): readonly SessionEvent[] {
    return makeEvents('a').map((event, i) => ({ ...event, seq: i + 2, time: event.time + 100 }));
  }

  it('迟到笔拒笔（有内存游标形）：行缺席抛 PERSIST_SESSION_ABSENT、sessions 行不复活（修前红：复活形落笔成功）', () => {
    const path = join(dir, 'cross-del.db');
    // 常驻进程（实例 B——同库双 Store 演跨进程）：登记行 + 写事件建内存游标
    const holder = open({ dbPath: path });
    holder.registerSessionRow('s-late', REG);
    holder.writeEvents(writesFor('s-late', makeEvents('a'))); // seq 0..1（游标 → 1）
    // CLI 直删进程（实例 A）：三删同事务移行——实例 B 的内存游标无从感知
    const cli = open({ dbPath: path });
    expect(cli.deleteSession('s-late')).toBe(true);
    // 实例 B 迟到笔（seq 2..3——连续性断言本可通过的形）：修前 upsert INSERT
    // 分支复活 sessions 行 + events 迟到高位行落库；修后确定性拒笔
    expectCode(() => holder.writeEvents(writesFor('s-late', lateEvents())), 'PERSIST_SESSION_ABSENT');
    // 行不复活（修前红锚：sessions 行回库——「占空间无语义污染」实测失真的实害面）
    expect(holder.getSessionRow('s-late')).toBeUndefined();
    // events 迟到行不落（事务整体回滚）
    expect(holder.queryEvents({ sessionId: 's-late' }).events).toHaveLength(0);
  });

  it('复活误诊收口：拒笔后读面干净——loadEvents 空返不撞「中段损坏」（修前红：抛 PERSIST_DATA_CORRUPT 首个坏位 seq=0）', () => {
    const path = join(dir, 'cross-del-misdiag.db');
    const holder = open({ dbPath: path });
    holder.registerSessionRow('s-late', REG);
    holder.writeEvents(writesFor('s-late', makeEvents('a'))); // seq 0..1
    const cli = open({ dbPath: path });
    expect(cli.deleteSession('s-late')).toBe(true);
    // 迟到笔（码面已由上 it 锁——此处吞码验读面）：修前落笔成功 → sessions 行
    // 复活（last_seq=3）+ events 仅迟到高位行（seq 2..3）→ loadEvents 首行
    // seq=2 ≠ 0 判洞、其后仍有行 → 「中段损坏（首个坏位 seq=0）」读面全拒
    // 且归因误导（「库损坏请人工检视」实为 CLI 删过）
    try {
      holder.writeEvents(writesFor('s-late', lateEvents()));
    } catch {
      // 修后形：拒笔（PERSIST_SESSION_ABSENT）
    }
    expect(holder.loadEvents('s-late')).toEqual([]); // 修前红锚：上句即抛中段损坏
    expect(holder.getSessionRow('s-late')).toBeUndefined(); // 修前红锚：行复活在场
  });

  it('迟到笔拒笔（无内存游标形——重启后未写过该会话）：行缺席先于写序断言抛 PERSIST_SESSION_ABSENT（修前红：撞写序违约 PERSIST_DATA_CORRUPT）', () => {
    const path = join(dir, 'cross-del-nocursor.db');
    // 蓄底：先行进程建行 + 前缀（seq 0..1）后关库
    const seed = open({ dbPath: path });
    seed.registerSessionRow('s-nl', REG);
    seed.writeEvents(writesFor('s-nl', makeEvents('a')));
    seed.close();
    // 重启形常驻进程（实例 B——装载后未写过该会话：Store 内存无游标）
    const holder = open({ dbPath: path });
    const cli = open({ dbPath: path });
    expect(cli.deleteSession('s-nl')).toBe(true);
    // 修前红锚：无游标形首遇自 sessions.last_seq 初始化 → 行缺席 cursor=-1 →
    // expected=0 与迟到笔高位 seq 撞 PERSIST_DATA_CORRUPT 写序违约 →
    // write-behind 退避耗尽熔断整个常驻进程；修后行缺席检查先行 → 确定性
    // PERSIST_SESSION_ABSENT（不进退避）
    expectCode(() => holder.writeEvents(writesFor('s-nl', lateEvents())), 'PERSIST_SESSION_ABSENT');
  });

  it('新会话建行腿不受拒笔误伤：无行无游标的首笔（seq=0）照常经 upsert 建行（createSession 零 I/O——行随首事件落库，05 §5.2）', () => {
    const store = open({ dbPath: join(dir, 'cross-del-fresh.db') });
    // 未 registerSessionRow 直写（createSession 零 I/O 路的真实形态——行由
    // 首事件 upsert 建行）：首笔 seq=0 放行，拒笔面不误伤合法建行腿
    expect(() => store.writeEvents(writesFor('s-fresh', makeEvents('first')))).not.toThrow();
    expect(store.getSessionRow('s-fresh')?.lastSeq).toBe(1);
    expect(store.loadEvents('s-fresh')).toHaveLength(2);
  });
});

describe('首问快照物化（05 §9 档案列 first_question_summary——v13 专列承载 + title 显式题分家）', () => {
  it('firstQuestionSummaryOf 判据面：真用户源两形入列 / 机器源与缺席不入列', () => {
    const summaryOf = (data: unknown) => firstQuestionSummaryOf({ type: 'user/message', data });
    // 真用户源两形（05 §9 字面 + §3.1 闭集用户侧）
    expect(summaryOf({ content: '你好', source: 'user' })).toBe('你好');
    expect(summaryOf({ content: '来自网页', source: 'channel:webui' })).toBe('来自网页');
    // 机器注入位（投影可同视 user 但非真用户输入）不入列
    expect(summaryOf({ content: 'x', source: 'schedule' })).toBeUndefined();
    expect(summaryOf({ content: 'x', source: 'budget-extended' })).toBeUndefined();
    expect(summaryOf({ content: 'x', source: 'subagent-settled' })).toBeUndefined();
    expect(summaryOf({ content: 'x', source: 'compaction' })).toBeUndefined();
    // 受控/操控注入位不入列
    expect(summaryOf({ content: 'x', source: 'plugin:demo' })).toBeUndefined();
    expect(summaryOf({ content: 'x', source: 'session:s1' })).toBeUndefined();
    // source 缺席不入列（判据字面：source ∈ user/channel:<id>——历史残卷保守跳过）
    expect(summaryOf({ content: 'x' })).toBeUndefined();
    // 非 user/message 词不入列
    expect(firstQuestionSummaryOf({ type: 'turn/start', data: {} })).toBeUndefined();
  });

  it('firstQuestionSummaryOf 截断与块形态：200 字符帽恰界 + 尾标同式 + text 块拼接', () => {
    const summaryOf = (data: unknown) => firstQuestionSummaryOf({ type: 'user/message', data });
    expect(FIRST_QUESTION_SUMMARY_MAX_CHARS).toBe(200); // 05 §9 首版定值锁
    // 帽下原文直通（恰 200 无尾标）
    const exact = 'a'.repeat(200);
    expect(summaryOf({ content: exact, source: 'user' })).toBe(exact);
    // 超帽：头 200 字符 + 尾标（N = 截掉字符数——§1.2 裁腿同式）
    expect(summaryOf({ content: 'b'.repeat(253), source: 'user' })).toBe('b'.repeat(200) + '…[truncated 53 chars]');
    // 块形态：text 块空格拼接、image 块不入文字快照
    expect(
      summaryOf({
        content: [
          { type: 'text', text: '看这张图' },
          { type: 'image', data: 'AAAA', mimeType: 'image/png' },
          { type: 'text', text: '为什么失败' },
        ],
        source: 'user',
      }),
    ).toBe('看这张图 为什么失败');
    // 纯 image 消息无文本可截 → 不入列
    expect(summaryOf({ content: [{ type: 'image', data: 'AAAA' }], source: 'user' })).toBeUndefined();
    // 折叠后为空 → 不入列
    expect(summaryOf({ content: ' \n\t ', source: 'user' })).toBeUndefined();
  });

  it('写路物化：首条真用户输入落专列 + title 恒显式题位（v13 分家）+ 后续消息不回改（首登为准）', () => {
    const store = open({ dbPath: join(dir, 'fq.db') });
    const log = new SessionLog({ sessionId: 'fq' });
    log.append('turn/start', {});
    log.append('user/message', { content: '第一个问题', source: 'user' });
    store.writeEvents(writesFor('s-fq', log.events()));
    // 修前红：v13 分家前快照物化进 title 承载位（title='第一个问题'、无专列）
    expect(store.getSessionRow('s-fq')?.firstQuestionSummary).toBe('第一个问题');
    expect(store.getSessionRow('s-fq')?.title).toBeUndefined();
    // 第二轮消息：首问已物化不回改（后续用户消息不覆盖）
    log.append('turn/start', {});
    log.append('user/message', { content: '第二个问题', source: 'user' });
    store.writeEvents(writesFor('s-fq', log.events().slice(2)));
    expect(store.getSessionRow('s-fq')?.firstQuestionSummary).toBe('第一个问题');
  });

  it('写路物化：超长首问 200 字符截断 + 尾标（§1.2 裁腿同式）', () => {
    const store = open({ dbPath: join(dir, 'fq-long.db') });
    const long = '问'.repeat(253);
    store.writeEvents(writesFor('s-fq-long', makeEvents(long)));
    expect(store.getSessionRow('s-fq-long')?.firstQuestionSummary).toBe('问'.repeat(200) + '…[truncated 53 chars]');
  });

  it('截断界劈开代理对退一位：派生值 well-formed + 落库专列无替换符（内存与落库一致）', () => {
    // 199 个 a + emoji（代理对恰跨第 200/201 码元位）+ 尾串——缺陷形下
    // slice(0,200) 末位劈出孤立高代理（0xd83d），经 better-sqlite3 落库成 U+FFFD
    const text = 'a'.repeat(199) + '😀' + 'bbbbbbbb';
    const summary = firstQuestionSummaryOf({ type: 'user/message', data: { content: text, source: 'user' } });
    expect(summary).toBeDefined();
    // 修前红①：返回值含孤立高代理（isWellFormed 等价断言——手扫码元配对）
    expect(hasLoneSurrogate(summary!)).toBe(false);
    // 修前红②：落库后专列呈现替换符（Node 字符串绑定孤立代理 → U+FFFD），
    // 内存派生值与落库值不一致
    const store = open({ dbPath: join(dir, 'fq-surrogate.db') });
    const log = new SessionLog({ sessionId: 'fq-s' });
    log.append('user/message', { content: text, source: 'user' });
    store.writeEvents(writesFor('s-fq-s', log.events()));
    const archived = store.getSessionRow('s-fq-s')?.firstQuestionSummary ?? '';
    expect(archived.includes('\u{fffd}')).toBe(false);
    expect(archived).toBe(summary);
  });

  it('clampTitleText 人面显式题组合（2026-09-30 人面改名批）：净化 + 200 帽硬截无尾标 + 码点对齐 + 归空判据', () => {
    // 净化组合：ANSI 逃逸/控制字节剥除 + 空白折叠单空格 trim（与 sanitizeTitleText 同律）
    expect(clampTitleText('\x1b[2J  甲\x07  ')).toBe('甲');
    expect(clampTitleText('第一行\n\t第二行')).toBe('第一行 第二行');
    // 帽下直通（恰 200 无截断）
    expect(clampTitleText('a'.repeat(200))).toBe('a'.repeat(200));
    // 超帽硬截 200——不加截断尾标（人给的显式名直接截；首问快照尾标形分立两消费面）
    expect(clampTitleText('b'.repeat(253))).toBe('b'.repeat(200));
    // 截断界码点对齐：帽位劈开代理对退一位（与 firstQuestionSummaryOf 同一
    // clampHead 截断界——退位形 dropped=201 亦同源）
    const text = 'a'.repeat(199) + '😀' + 'bbbbbbbb';
    const clamped = clampTitleText(text);
    expect(clamped).toBe('a'.repeat(199)); // 帽 200 劈开 😀 对——退一位保整对，全弃尾串
    expect(hasLoneSurrogate(clamped)).toBe(false);
    // 净化归空返空串（/rename 与 CLI rename 拒绝落库的判据——零宽-only 同归空）
    expect(clampTitleText('\x1b[2J\x07\u200b')).toBe('');
    expect(clampTitleText(' \n\t ')).toBe('');
  });

  it('写路物化：多行首问空白折叠单行（清单面单行承载 + 零控制字节）', () => {
    const store = open({ dbPath: join(dir, 'fq-ws.db') });
    const log = new SessionLog({ sessionId: 'fq-ws' });
    log.append('user/message', { content: '  第一行\n\t第二行\n\n  尾部  ', source: 'user' });
    store.writeEvents(writesFor('s-fq-ws', log.events()));
    expect(store.getSessionRow('s-fq-ws')?.firstQuestionSummary).toBe('第一行 第二行 尾部');
  });

  it('写路物化：机器注入 user/message 不入列（compaction/schedule/plugin），真用户输入随后物化', () => {
    const store = open({ dbPath: join(dir, 'fq-machine.db') });
    const log = new SessionLog({ sessionId: 'fq-machine' });
    // compaction 摘要载体走 user/message 词形——非真用户输入不入列
    log.append('user/message', { content: '[summary] 旧会话摘要正文', source: 'compaction' });
    store.writeEvents(writesFor('s-fq-m', log.events()));
    expect(store.getSessionRow('s-fq-m')?.firstQuestionSummary).toBeUndefined();
    // schedule 机器注入同不入列
    log.append('user/message', { content: '到点自动起跑', source: 'schedule' });
    store.writeEvents(writesFor('s-fq-m', log.events().slice(1)));
    expect(store.getSessionRow('s-fq-m')?.firstQuestionSummary).toBeUndefined();
    // 真用户输入到达——首问物化（跳过机器注入行取真首条）
    log.append('user/message', { content: '真问题', source: 'user' });
    store.writeEvents(writesFor('s-fq-m', log.events().slice(2)));
    expect(store.getSessionRow('s-fq-m')?.firstQuestionSummary).toBe('真问题');
  });

  it('显式题与首问快照独立共存（v13 分家）+ updateSessionTitle 人面更新仍胜出', () => {
    const store = open({ dbPath: join(dir, 'fq-title.db') });
    const reg: SessionRegistration = { ...REG, title: 'issue #42 自动处理' };
    const log = new SessionLog({ sessionId: 'fq-title' });
    log.append('user/message', { content: 'headless 起跑输入', source: 'schedule' });
    log.append('user/message', { content: '操作者的真输入', source: 'user' });
    store.writeEvents(writesFor('s-fq-t', log.events(), reg));
    expect(store.getSessionRow('s-fq-t')?.title).toBe('issue #42 自动处理');
    // 修前红：过渡承载期显式题互斥占先——快照被 COALESCE(title, offer) 丢弃不物化；
    // v13 分家后两列独立物化（快照列恒 = 首问真值）
    expect(store.getSessionRow('s-fq-t')?.firstQuestionSummary).toBe('操作者的真输入');
    // 人面显式改名（updateSessionTitle 独立面——title 直写位）不被后续物化回卷
    expect(store.updateSessionTitle('s-fq-t', '人面改名')).toBe(true);
    log.append('user/message', { content: '改名后的新消息', source: 'user' });
    store.writeEvents(writesFor('s-fq-t', log.events().slice(2)));
    expect(store.getSessionRow('s-fq-t')?.title).toBe('人面改名');
    // 快照恒首问（改名与新消息均不覆盖专列——首登为准）
    expect(store.getSessionRow('s-fq-t')?.firstQuestionSummary).toBe('操作者的真输入');
  });

  it('专列 NULL 惰性回填：存量行（旧代码写入形）后续写真首条回填', () => {
    const store = open({ dbPath: join(dir, 'fq-legacy.db') });
    const log = new SessionLog({ sessionId: 'fq-legacy' });
    log.append('user/message', { content: '历史首问', source: 'user' });
    store.writeEvents(writesFor('s-fq-l', log.events()));
    expect(store.getSessionRow('s-fq-l')?.firstQuestionSummary).toBe('历史首问');
    // 模拟存量未回填形：v13 迁移后专列 NULL 的等价形（直清列复现）
    store.connection.exec(`UPDATE sessions SET first_question_summary = NULL`);
    expect(store.getSessionRow('s-fq-l')?.firstQuestionSummary).toBeUndefined();
    // 新消息写：回填真首条（历史首问）而非本条——「可从日志重新派生回填」律
    log.append('user/message', { content: '后来的消息', source: 'user' });
    store.writeEvents(writesFor('s-fq-l', log.events().slice(1)));
    expect(store.getSessionRow('s-fq-l')?.firstQuestionSummary).toBe('历史首问');
  });

  it('firstQuestionSummaryOf 净化面：ANSI 序列/C0/DEL/C1 控制字节剥除（m10——专列零控制字节）', () => {
    const summaryOf = (data: unknown) => firstQuestionSummaryOf({ type: 'user/message', data });
    // CSI 形（色码）整段剥除——可打印残段（[31m 等）不残留（JS \s 不含 ESC，
    // 修前 ESC 原样穿透物化进 title）
    expect(summaryOf({ content: '\x1b[31m日志\x1b[0m 贴终端输出', source: 'user' })).toBe('日志 贴终端输出');
    // OSC 形（改窗题）剥至 BEL——正文不误伤
    expect(summaryOf({ content: '\x1b]0;窗题\x07正文', source: 'user' })).toBe('正文');
    // C0（BEL/NUL）与 DEL 剥除——不引入空格（贴身剥除）
    expect(summaryOf({ content: '警\x07报\x00与\x7f杂音', source: 'user' })).toBe('警报与杂音');
    // C1（U+0085 NEL 等 0x80-0x9f 段）剥除——JS \s 不含 NEL（LineTerminator 只四值）
    expect(summaryOf({ content: '左\u0085右', source: 'user' })).toBe('左右');
    // 混合脏输入字节形总断言：返回值零控制字节（修前 ESC 在场必红）
    const dirty = summaryOf({ content: '带\x1b[2J清屏\x1b]0;t\x07的输入', source: 'user' });
    expect(dirty).toBe('带清屏的输入');
    expect(/[\u0000-\u001f\u007f-\u009f]/.test(dirty ?? '')).toBe(false);
  });

  it('firstQuestionSummaryOf 零宽字素族剥除：零宽-only 归空不物化（i2——不可见标题）', () => {
    const summaryOf = (data: unknown) => firstQuestionSummaryOf({ type: 'user/message', data });
    // 零宽族不在 JS \s 类（修前折叠后非空照常物化为不可见标题）——剥除后归空。
    // ZWSP/ZWNJ/ZWJ/BOM/SHY/WJ 六点（与 width.ts 孤立零宽码点集同源）
    expect(summaryOf({ content: '\u200b\u200c\u200d', source: 'user' })).toBeUndefined();
    expect(summaryOf({ content: '\ufeff', source: 'user' })).toBeUndefined();
    expect(summaryOf({ content: '\u00ad\u2060', source: 'user' })).toBeUndefined();
    // 零宽夹真文本——剥除不误伤正文（贴身剥除不引空格）
    expect(summaryOf({ content: 'a\u200b\u200c\u200db', source: 'user' })).toBe('ab');
  });

  it('写路物化：含逃逸序列/控制字节首问落库 title 零控制字节（m10 存储级锁——字节形断言）', () => {
    const store = open({ dbPath: join(dir, 'fq-ctrl.db') });
    const log = new SessionLog({ sessionId: 'fq-ctrl' });
    log.append('user/message', { content: '\x1b[31m日志\x1b[0m 贴终端输出', source: 'user' });
    store.writeEvents(writesFor('s-fq-ctrl', log.events()));
    const archived = store.getSessionRow('s-fq-ctrl')?.firstQuestionSummary ?? '';
    // 修前红：专列含 ESC 原样物化（每次 sessions list 复发外发终端）
    expect(/[\u0000-\u001f\u007f-\u009f]/.test(archived)).toBe(false);
    expect(archived).toBe('日志 贴终端输出');
  });

  it('已物化短路：专列在场后后续 user/message 写零重扫（i1——首问扫描语句计数形）', () => {
    const store = open({ dbPath: join(dir, 'fq-short.db') });
    // 拦截 Database：只包首问扫描语句（SQL 形唯一锚定——67 轮负缓存形带
    // `AND seq > ?` 增量谓词）的 iterate 计数，其余语句原样透传——写路语义零干扰
    const db = store.connection;
    let scanIterations = 0;
    const rawPrepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      const statement = rawPrepare(sql);
      if (sql.includes("AND type = 'user/message' AND seq > ?")) {
        const rawIterate = statement.iterate.bind(statement);
        statement.iterate = ((...bindParameters: unknown[]) => {
          scanIterations += 1;
          return rawIterate(...(bindParameters as []));
        }) as typeof statement.iterate;
      }
      return statement;
    }) as typeof db.prepare;
    // 同一新会话连写三条 user/message：v13 分家后首写物化专列即短路（计数 1
    // ——已物化专列使 COALESCE 必保持现值，扫描无人消费；修前形系看 title 短路）
    const log = new SessionLog({ sessionId: 'fq-short' });
    log.append('user/message', { content: '第一条真输入', source: 'user' });
    store.writeEvents(writesFor('s-fq-short', log.events()));
    expect(store.getSessionRow('s-fq-short')?.firstQuestionSummary).toBe('第一条真输入');
    log.append('user/message', { content: '第二条', source: 'user' });
    store.writeEvents(writesFor('s-fq-short', log.events().slice(1)));
    log.append('user/message', { content: '第三条', source: 'user' });
    store.writeEvents(writesFor('s-fq-short', log.events().slice(2)));
    expect(scanIterations).toBe(1);
    // 短路不得破首登为准语义（COALESCE 值面不变——专列恒首问）
    expect(store.getSessionRow('s-fq-short')?.firstQuestionSummary).toBe('第一条真输入');
  });

  // ── 首问扫描负缓存（05 §9 67 轮批注——全机器源长存会话每写全量扫 O(n²) 收口）──

  it('负缓存增量锁：连写机器源 user/message——首写全量扫、后两写增量扫（scanProbe 观测形；修前红：probe 零记账——无观测位且每写全量扫）', () => {
    const records: QuestionScanProbeInfo[] = [];
    const store = open({ dbPath: join(dir, 'fq-negcache.db'), scanProbe: (info) => records.push(info) });
    const log = new SessionLog({ sessionId: 'fq-negcache' });
    // 三条机器源 user/message（compaction/plugin:/schedule——真用户源判据恒拒形，
    // 即 issue/trigger 族全机器源会话的最小形：专列永不物化、已物化短路永不触发）
    log.append('user/message', { content: '[summary] 第一轮摘要', source: 'compaction' });
    store.writeEvents(writesFor('s-fq-neg', log.events()));
    log.append('user/message', { content: '插件注入的输入', source: 'plugin:issue' });
    store.writeEvents(writesFor('s-fq-neg', log.events().slice(1)));
    log.append('user/message', { content: '到点自动起跑', source: 'schedule' });
    store.writeEvents(writesFor('s-fq-neg', log.events().slice(2)));
    // 全机器源：专列恒不物化（67 轮批注病灶面——短路条件对该类会话永不成立）
    expect(store.getSessionRow('s-fq-neg')?.firstQuestionSummary).toBeUndefined();
    // 修前红：openStore 无 scanProbe 注入位 → records 空（每写全量扫但无观测位）；
    // 修后确定性形：首写全量（afterSeq null）+ 后两写增量（起点 = 前写 seq——
    // 每写只扫新增行，O(n²) 累计收口）
    expect(records.map((r) => r.afterSeq)).toEqual([null, 0, 1]);
    expect(records.every((r) => r.sessionId === 's-fq-neg')).toBe(true);
  });

  it('负缓存不吞真首问：watermark 已立后真用户源到达——增量扫（seq > watermark）命中物化专列', () => {
    const store = open({ dbPath: join(dir, 'fq-neg-real.db') });
    const log = new SessionLog({ sessionId: 'fq-neg-real' });
    // 两写机器源 user/message：负缓存 watermark 已立（seq ≤ 1 已扫空）
    log.append('user/message', { content: '机器注入一', source: 'compaction' });
    log.append('user/message', { content: '机器注入二', source: 'plugin:issue' });
    store.writeEvents(writesFor('s-fq-nr', log.events()));
    expect(store.getSessionRow('s-fq-nr')?.firstQuestionSummary).toBeUndefined();
    // 真用户源到达（seq 2 > watermark 1）：增量扫必覆盖本条——负缓存不得把
    // watermark 之后的新真用户输入误吞（首问快照正确性锁）
    log.append('user/message', { content: '真用户的问题', source: 'user' });
    store.writeEvents(writesFor('s-fq-nr', log.events().slice(2)));
    expect(store.getSessionRow('s-fq-nr')?.firstQuestionSummary).toBe('真用户的问题');
  });

  it('存量库惰性回填不破锁：NULL 专列 + 真用户源事件行（旧版直插形）——新写全量形扫描回填真首条', () => {
    const records: QuestionScanProbeInfo[] = [];
    const store = open({ dbPath: join(dir, 'fq-legacy-null.db'), scanProbe: (info) => records.push(info) });
    // 旧版写入形直插（seedLegacyRows 同式——writeTuple 之外的行不立 watermark）：
    // sessions 行（专列 NULL、last_seq=0）+ 真用户源 user/message 行 seq 0
    const db = store.connection;
    db.prepare(
      `INSERT INTO sessions (id, title, origin, parent_id, seed_length, workspace_root, created_at, updated_at, last_seq)
       VALUES ('s-fq-l2', NULL, 'conversation', NULL, 0, NULL, 0, 0, 0)`,
    ).run();
    db.prepare(
      `INSERT INTO events (session_id, seq, time, type, data, ignorable) VALUES ('s-fq-l2', 0, 0, 'user/message', ?, 0)`,
    ).run(JSON.stringify({ content: '存量时代的首问', source: 'user' }));
    // 新写（seed 前缀衔接 seq 1——机器源）：watermark 缺席必全量形扫描
    const log = new SessionLog({
      sessionId: 'fq-l2',
      seed: [{ type: 'user/message', seq: 0, time: 0, data: { content: '存量时代的首问', source: 'user' } }],
    });
    log.append('user/message', { content: '升级后的首条新写', source: 'compaction' });
    store.writeEvents(writesFor('s-fq-l2', log.events().slice(1)));
    // 防过修面（修前修后同绿）：回填真首条（直插存量行）而非本条——「可从日志
    // 重新派生回填」律（:727-729 注释承诺）在负缓存形下不破
    expect(store.getSessionRow('s-fq-l2')?.firstQuestionSummary).toBe('存量时代的首问');
    // 观测面（修前红——同锁1 根因 scanProbe 未接线）：watermark 缺席 → 全量形
    // （afterSeq null）
    expect(records.map((r) => r.afterSeq)).toEqual([null]);
  });

  it('过渡残留 title 不阻断专列回填（v13 惰性腿翻新——修前短路条件看 title 非 NULL 不扫描）', () => {
    const store = open({ dbPath: join(dir, 'fq-residue.db') });
    const log = new SessionLog({ sessionId: 'fq-r' });
    log.append('user/message', { content: '第一个问题', source: 'user' });
    store.writeEvents(writesFor('s-fq-r', log.events()));
    // 模拟 title 承载期残留：快照曾物化进 title（直写复现）+ 专列未回填
    //（v13 迁移后存量形——迁移只加列零搬数）
    store.connection.exec(`UPDATE sessions SET title = '第一个问题'`);
    store.connection.exec(`UPDATE sessions SET first_question_summary = NULL`);
    // 新用户消息写：回填腿扫真源写专列（修前：title 非 NULL 短路零扫描——专列恒 NULL）
    log.append('user/message', { content: '后续消息', source: 'user' });
    store.writeEvents(writesFor('s-fq-r', log.events().slice(1)));
    expect(store.getSessionRow('s-fq-r')?.firstQuestionSummary).toBe('第一个问题');
    // title 残留不动（双份同值零危害——读面合并后恒显同值）
    expect(store.getSessionRow('s-fq-r')?.title).toBe('第一个问题');
  });

  it('迁移链锁：SESSION_ARCHIVE_MIGRATION v13 开库即得两列（user_version=13 + model_summary 占位在场）', () => {
    const store = open({ dbPath: join(dir, 'fq-v13.db'), migrations: [SESSION_ARCHIVE_MIGRATION] });
    expect(store.headVersion).toBe(13);
    expect(SESSION_ARCHIVE_MIGRATION.version).toBe(13);
    const cols = (store.connection.pragma('table_info(sessions)') as Array<{ name: string }>).map((col) => col.name);
    expect(cols).toContain('first_question_summary');
    // model_summary 列先占位（题 16——回填时点随 04 呈现面另批）
    expect(cols).toContain('model_summary');
  });

  it('读面合并单源：sessionDisplayTitleOf——显式题优先、专列兜底（八装配位共消费形）', () => {
    expect(sessionDisplayTitleOf({ title: '显式题', firstQuestionSummary: '首问' })).toBe('显式题');
    expect(sessionDisplayTitleOf({ title: undefined, firstQuestionSummary: '首问' })).toBe('首问');
    expect(sessionDisplayTitleOf({ title: '显式题', firstQuestionSummary: undefined })).toBe('显式题');
    expect(sessionDisplayTitleOf({ title: undefined, firstQuestionSummary: undefined })).toBeUndefined();
    // 空串视同缺席（历史残留防御——净化写路已保非空落库）
    expect(sessionDisplayTitleOf({ title: '', firstQuestionSummary: '首问' })).toBe('首问');
    expect(sessionDisplayTitleOf({ title: undefined, firstQuestionSummary: '' })).toBeUndefined();
  });
});

describe('queryEvents（05 §3.4 过滤维 + 游标）', () => {
  it('全维过滤 + 分页游标续页', () => {
    const store = open({ dbPath: join(dir, 'query.db') });
    store.writeEvents(writesFor('s-q', makeEvents('one', 'two', 'three'))); // 6 条
    store.writeEvents(writesFor('s-o', makeEvents('other'), { ...REG, workspaceRoot: '/ws/2' })); // 2 条
    // 类型维
    expect(store.queryEvents({ types: ['user/message'] }).events).toHaveLength(4);
    // 会话维 + seq 窗
    const window = store.queryEvents({ sessionId: 's-q', fromSeq: 2, toSeq: 3 });
    expect(window.events.map((e) => e.seq)).toEqual([2, 3]);
    // 分页：limit 3 → 三页收齐（8 条），游标 null 终
    const page1 = store.queryEvents({ limit: 3 });
    expect(page1.events).toHaveLength(3);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = store.queryEvents({ limit: 3, cursor: page1.nextCursor });
    expect(page2.nextCursor).not.toBeNull();
    const page3 = store.queryEvents({ limit: 3, cursor: page2.nextCursor });
    expect(page3.nextCursor).toBeNull();
    const rest = page1.events.concat(page2.events, page3.events);
    expect(rest).toHaveLength(8);
    // 全量与无过滤查询对齐（次序一致）
    expect(store.queryEvents({}).events).toEqual(rest);
    // 坏游标 fail-loud
    expectCode(() => store.queryEvents({ cursor: 'garbage!' }), 'PERSIST_DATA_CORRUPT');
  });

  it('时间窗过滤（sinceMs/untilMs 闭区间语义）', () => {
    let clock = 1_000;
    const store = open({ dbPath: join(dir, 'time.db'), clock: () => clock });
    const log = new SessionLog({ sessionId: 't', clock: () => clock });
    log.append('user/message', { content: 'early', source: 'user' }); // t=1000
    clock = 2_000;
    log.append('user/message', { content: 'mid', source: 'user' }); // t=2000
    clock = 3_000;
    log.append('user/message', { content: 'late', source: 'user' }); // t=3000
    store.writeEvents(writesFor('s-time', log.events()));
    const mid = store.queryEvents({ sessionId: 's-time', sinceMs: 2_000, untilMs: 2_000 });
    expect(mid.events).toHaveLength(1);
    expect((mid.events[0]!.data as { content: string }).content).toBe('mid');
  });

  it('整页坏行时游标不静默归 null——回退页尾原始行推进，坏行后完好事件经翻页可达', () => {
    const path = join(dir, 'badpage.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-bad', makeEvents('good-after-bad'))); // seq 0..1 两行
    store.close();
    // 外因坏行：首行 data 改坏（queryEvents 面 = 坏行跳过 + warn 继续服务契约）
    const raw = new Database(path);
    raw.exec(`UPDATE events SET data = 'not-json' WHERE session_id = 's-bad' AND seq = 0`);
    raw.close();
    const warns: string[] = [];
    const reopened = open({ dbPath: path, warn: (m) => warns.push(m) });
    // limit 1：取回 2 行（limit+1）、页窗恰为整页坏行——修前 last 未推进致
    // nextCursor=null（调用方视流已尽），坏行后的完好事件经本 API 永久不可达
    const page1 = reopened.queryEvents({ sessionId: 's-bad', limit: 1 });
    expect(page1.events).toEqual([]);
    expect(page1.nextCursor).not.toBeNull();
    // 经游标续页：第 2 行完好事件可达（修前红位——修前到不了这一步）
    const page2 = reopened.queryEvents({ sessionId: 's-bad', limit: 1, cursor: page1.nextCursor });
    expect(page2.events).toHaveLength(1);
    expect(page2.events[0]!.seq).toBe(1);
    expect((page2.events[0]!.data as { content: string }).content).toBe('good-after-bad');
    expect(warns.join('\n')).toContain('跳过坏行');
  });
});

describe('session_fts 对账三档（05 §9）', () => {
  it('写入档：surface 事件入索引 + 遮蔽指令同批删区间行', () => {
    const store = open({ dbPath: join(dir, 'fts.db') });
    const log = new SessionLog({ sessionId: 'f' });
    log.append('turn/start', {});
    log.append('user/message', { content: '唯一可搜文本 needle-in-haystack', source: 'user' });
    store.writeEvents(writesFor('s-fts', log.events()));
    expect(store.searchSessionFts('s-fts', 'needle-in-haystack')).toEqual([1]);
    // 遮蔽 [0,1] → fts 区间行删除（含被遮事件）
    log.appendWithSurfaceOp(
      'persist.test/note',
      { text: 'replacement summary' },
      { op: 'replace', start: 0, end: 1 },
      [0, 1],
    );
    store.writeEvents(writesFor('s-fts', [log.events()[2]!]));
    expect(store.searchSessionFts('s-fts', 'needle-in-haystack')).toEqual([]);
    expect(store.searchSessionFts('s-fts', 'replacement summary')).toEqual([2]);
  });

  it('log-only 类别不入索引（索引面 = surface 判据）', () => {
    const store = open({ dbPath: join(dir, 'ftscat.db') });
    const log = new SessionLog({ sessionId: 'f' });
    log.append('approval/asked', { prompt: 'audit-only-text-should-not-index' });
    store.writeEvents(writesFor('s-cat', log.events()));
    expect(store.searchSessionFts('s-cat', 'audit-only-text-should-not-index')).toEqual([]);
  });

  it('重建档：手删 fts 行 → 抽样审计报缺口 → 全量重建即修复', () => {
    const path = join(dir, 'rebuild.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-rb', makeEvents('rebuildable-token-one', 'rebuildable-token-two')));
    store.close();
    const raw = new Database(path);
    raw.exec(`DELETE FROM session_fts WHERE seq = 1`);
    raw.close();
    const reopened = open({ dbPath: path });
    expect(reopened.auditFts(4).mismatches).toHaveLength(1);
    const result = reopened.rebuildFts();
    expect(result.events).toBeGreaterThanOrEqual(2);
    expect(reopened.auditFts(4).mismatches).toHaveLength(0);
    expect(reopened.searchSessionFts('s-rb', 'rebuildable-token-two')).toEqual([3]);
  });

  it('遮蔽×审计×重建交叉：auditFts 无伪缺口 + rebuildFts 不复活被遮行（会话内与跨会话两面）', () => {
    const store = open({ dbPath: join(dir, 'fts-mask.db') });
    const log = new SessionLog({ sessionId: 'm' });
    log.append('turn/start', {});
    log.append('user/message', { content: 'compacted-away-secret', source: 'user' }); // seq 1（将被遮）
    log.append('turn/start', {});
    log.append('user/message', { content: 'keep-visible-text', source: 'user' }); // seq 3
    store.writeEvents(writesFor('s-mask', log.events()));
    // 压缩遮蔽指令（surfaceOp replace [0,1]——写路径同批删区间 fts 行，写入档既有锁）
    log.appendWithSurfaceOp(
      'persist.test/note',
      { text: 'replacement summary' },
      { op: 'replace', start: 0, end: 1 },
      [0, 1],
    );
    store.writeEvents(writesFor('s-mask', [log.events()[4]!]));
    // 写路删行（既有执法语义——遮蔽即不可检索）
    expect(store.searchSessionFts('s-mask', 'compacted-away-secret')).toEqual([]);
    // 修前红①：审计期望计数不感知 surface_op 列 → 被遮会话报伪缺口 {expected:3, actual:2}
    expect(store.auditFts(8).mismatches).toEqual([]);
    // 修前红②：全量重建盲重放全部 events 行 → 被遮行复活（searchSessionFts 与 searchFtsGlobal 两读面）
    store.rebuildFts();
    expect(store.searchSessionFts('s-mask', 'compacted-away-secret')).toEqual([]);
    expect(store.searchFtsGlobal('compacted-away-secret')).toEqual([]);
    // 未遮蔽行照常在索引（重建修真缺口的职能不因遮蔽感知缺位）
    expect(store.searchSessionFts('s-mask', 'keep-visible-text')).toEqual([3]);
    expect(store.searchSessionFts('s-mask', 'replacement summary')).toEqual([4]);
    // 重建后再审计仍零缺口（审计期望与重建产物同一遮蔽感知模型）
    expect(store.auditFts(8).mismatches).toEqual([]);
  });

  it('坏 data 行不炸重建/审计——warn + 视作无 body（reindex 唯一修复腿恒可用）', () => {
    const path = join(dir, 'ftsbad.db');
    const store = open({ dbPath: path });
    store.writeEvents(writesFor('s-ftsbad', makeEvents('fts-bad-row-token', 'fts-good-token'))); // seq 0..3
    store.close();
    // 外因坏行：surface 类事件行（user/message）data 改坏——与 maskedSpanOf
    // 「坏 JSON 视作无遮蔽」同律处置：不阻断 rebuildFts/auditFts 主流程
    const raw = new Database(path);
    raw.exec(`UPDATE events SET data = 'not-json' WHERE session_id = 's-ftsbad' AND type = 'user/message' AND seq = 1`);
    raw.close();
    const warns: string[] = [];
    const reopened = open({ dbPath: path, warn: (m) => warns.push(m) });
    // 修前红：rebuildFts 裸 JSON.parse 即 SyntaxError——CLI sessions reindex
    // 唯一修复腿恰在唯一需要它的场景崩溃；启动抽样对账（auditFts）同炸
    expect(() => reopened.rebuildFts()).not.toThrow();
    expect(() => reopened.auditFts(8)).not.toThrow();
    // 坏行视作无 body：不入索引（好行照常）+ 不入期望（审计零缺口）
    expect(reopened.searchSessionFts('s-ftsbad', 'fts-good-token')).toEqual([3]);
    expect(reopened.auditFts(8).mismatches).toHaveLength(0);
    expect(warns.join('\n')).toContain('坏 data 行');
  });

  it('检索式消毒：含 FTS5 语法字符的用户输入按子串匹配', () => {
    const store = open({ dbPath: join(dir, 'sanitize.db') });
    store.writeEvents(writesFor('s-san', makeEvents('a OR b AND NOT c')));
    expect(store.searchSessionFts('s-san', 'OR b AND')).toEqual([1]);
    expect(store.searchSessionFts('s-san', '"quotes')).toEqual([]);
  });

  it('searchFtsGlobal（05 §9 追记①——查询面限定解除）：跨会话命中 + 引号消毒 + <3 字符空 + 删除会话行随删', () => {
    const store = open({ dbPath: join(dir, 'global.db') });
    store.writeEvents(writesFor('s-a', makeEvents('shared-token alpha')));
    store.writeEvents(writesFor('s-b', makeEvents('shared-token beta')));
    store.writeEvents(writesFor('s-c', makeEvents('unrelated text')));
    // 跨会话：两会话各一行命中（无 session 过滤）——返回 sessionId+seq+body 三位
    const hits = store.searchFtsGlobal('shared-token');
    expect(hits).toHaveLength(2);
    expect(new Set(hits.map((h) => h.sessionId))).toEqual(new Set(['s-a', 's-b']));
    for (const hit of hits) {
      expect(hit.seq).toBeGreaterThan(0);
      expect(hit.body).toContain('shared-token');
    }
    // 消毒：语法字符按子串匹配（与会话内变体同款）
    expect(store.searchFtsGlobal('"shared')).toEqual([]);
    expect(store.searchFtsGlobal('a OR b')).toHaveLength(0); // 无该子串
    // trigram 下界：<3 字符无从匹配返回空
    expect(store.searchFtsGlobal('sh')).toEqual([]);
    // 删除会话 → fts 行随删（对账第二档在跨会话面同样成立）
    store.deleteSession('s-a');
    expect(store.searchFtsGlobal('shared-token').map((h) => h.sessionId)).toEqual(['s-b']);
    // 行帽：limit 钳制命中数
    expect(store.searchFtsGlobal('shared-token', 1)).toHaveLength(1);
  });
});

describe('store_state 面（05 §6.2 LRU + ttl）', () => {
  it('键值往返 + kind + 删除', () => {
    const store = open({ dbPath: join(dir, 'state.db') });
    store.setStoreState('k1', { n: 1 }, { kind: 'job' });
    expect(store.getStoreState('k1')?.value).toEqual({ n: 1 });
    expect(store.getStoreState('k1')?.kind).toBe('job');
    expect(store.deleteStoreState('k1')).toBe(true);
    expect(store.getStoreState('k1')).toBeUndefined();
    expect(store.deleteStoreState('k1')).toBe(false);
  });

  it('ttl 到期即缺（读路径清扫）', () => {
    let clock = 1_000;
    const store = open({ dbPath: join(dir, 'ttl.db'), clock: () => clock });
    store.setStoreState('k-ttl', 'v', { ttlMs: 100 });
    expect(store.getStoreState('k-ttl')?.value).toBe('v');
    clock = 1_200;
    expect(store.getStoreState('k-ttl')).toBeUndefined();
  });

  it('LRU 帽 256：超帽逐出最久未触达', () => {
    let clock = 1_000;
    const store = open({ dbPath: join(dir, 'lru.db'), clock: () => clock });
    for (let i = 0; i < 300; i++) {
      clock++;
      store.setStoreState(`k${i}`, i);
    }
    expect((store.connection.prepare(`SELECT count(*) AS n FROM store_state`).get() as { n: number }).n).toBe(256);
    // 最老的 k0..k43 被逐出（访问序最旧）；k299 在场
    expect(store.getStoreState('k0')).toBeUndefined();
    expect(store.getStoreState('k44')).toBeDefined();
    expect(store.getStoreState('k299')?.value).toBe(299);
  });

  it('非 JSON 值（函数）fail-loud（纯 JSON 值域执法）', () => {
    const store = open({ dbPath: join(dir, 'badval.db') });
    expectCode(() => store.setStoreState('k-bad', () => 1), 'SESSION_EVENT_DATA_INVALID');
  });
});

describe('credentials 与 model_catalog 面', () => {
  it('凭证加密往返 + 密文列不明文 + 清单零密文 + 密钥不匹配 fail-loud', () => {
    const path = join(dir, 'cred.db');
    // 迁移链带 CREDENTIALS_MIGRATION（v7 namespace 扩容——c-2 存储腿）：
    // 双键 (namespace, provider) 物理形由迁移建立，基线 v1 是单键旧形
    const store = open({ dbPath: path, clock: () => 1_000, migrations: [CREDENTIALS_MIGRATION] });
    store.setCredential('host', 'anthropic', { apiKey: 'sk-secret-value', meta: { region: 'us' } });
    const got = store.getCredential('host', 'anthropic');
    expect(got?.namespace).toBe('host');
    expect(got?.apiKey).toBe('sk-secret-value');
    expect(got?.meta).toEqual({ region: 'us' });
    // 物理列只存密文（v1: 前缀）+ namespace 归属列在场——明文永不落盘
    const raw = store.connection
      .prepare(`SELECT namespace, api_key FROM credentials WHERE provider = 'anthropic'`)
      .get() as { namespace: string; api_key: string };
    expect(raw.namespace).toBe('host');
    expect(raw.api_key.startsWith('v1:')).toBe(true);
    expect(raw.api_key).not.toContain('sk-secret-value');
    // 换密钥重开：解密失败 fail-loud（重录即恢复）；链必须与运行时全同
    // （不带链的短链开真库会被同库降级拒开——HOST_MIGRATION_TAIL 同源律）
    store.close();
    const reopened = openStore({
      dbPath: path,
      dataDir: join(dir, 'data2'),
      secretKey: ephemeralSecretKey(),
      migrations: [CREDENTIALS_MIGRATION],
    });
    stores.push(reopened);
    expectCode(() => reopened.getCredential('host', 'anthropic'), 'PERSIST_SECRET_UNREADABLE');
    reopened.setCredential('host', 'anthropic', { apiKey: 'sk-new', meta: { source: 'manual' } });
    expect(reopened.getCredential('host', 'anthropic')?.apiKey).toBe('sk-new');
    // 清单不回 api_key（namespace+provider 双键全域列示）+ meta 随行回 parsed
    // JSON（c-5 人面 list 来源列消费——零密文零明文律不破）
    expect(reopened.listCredentialProviders()).toEqual([
      { namespace: 'host', provider: 'anthropic', meta: { source: 'manual' }, updatedAt: expect.any(Number) },
    ]);
    expect(reopened.deleteCredential('host', 'ghost')).toBe(false);
  });

  it('namespace 域分立——同名 provider 两域共存互不覆写，删改只动本域', () => {
    const store = open({ dbPath: join(dir, 'ns.db'), clock: () => 2_000, migrations: [CREDENTIALS_MIGRATION] });
    store.setCredential('host', 'gh', { apiKey: 'host-token' });
    store.setCredential('plugin:demo', 'gh', { apiKey: 'plugin-token' });
    // 同名 provider 两行独立——读各归各域（物理行数即证）
    expect(store.getCredential('host', 'gh')?.apiKey).toBe('host-token');
    expect(store.getCredential('plugin:demo', 'gh')?.apiKey).toBe('plugin-token');
    expect((store.connection.prepare(`SELECT count(*) AS n FROM credentials`).get() as { n: number }).n).toBe(2);
    // 覆写只动本域（plugin 域重录不动 host 域行）
    store.setCredential('plugin:demo', 'gh', { apiKey: 'plugin-token-2' });
    expect(store.getCredential('plugin:demo', 'gh')?.apiKey).toBe('plugin-token-2');
    expect(store.getCredential('host', 'gh')?.apiKey).toBe('host-token');
    expect(store.deleteCredential('plugin:demo', 'gh')).toBe(true);
    expect(store.getCredential('plugin:demo', 'gh')).toBeUndefined();
    expect(store.getCredential('host', 'gh')?.apiKey).toBe('host-token');
    // 全域清单按 (namespace, provider) 序——人面命令恒可列示/撤销一切域（03 §10.9）
    expect(store.listCredentialProviders()).toEqual([
      { namespace: 'host', provider: 'gh', updatedAt: expect.any(Number) },
    ]);
  });

  it('空明文凭证写入即拒——不留「写入侧接受、读取侧永久拒绝」的死凭证行', () => {
    const store = open({ dbPath: join(dir, 'emptycred.db'), migrations: [CREDENTIALS_MIGRATION] });
    // 修前红：空 apiKey 落库成功（iv+tag+0 字节 ct 的 28 字节密文），此后
    // getCredential 恒抛 PERSIST_SECRET_UNREADABLE（读侧长度下限拒空 ct）——
    // 死凭证行 + 「重录凭证即恢复」话术误导（外因链：OAuth 端点 200+空
    // access_token 经 strField 判形过闸）。修后写入侧即拦：行不落库
    expect(() => store.setCredential('host', 'p', { apiKey: '' })).toThrowError(/为空/);
    expect(store.getCredential('host', 'p')).toBeUndefined();
    expect((store.connection.prepare(`SELECT count(*) AS n FROM credentials`).get() as { n: number }).n).toBe(0);
  });

  it('模型目录 CRUD', () => {
    const store = open({ dbPath: join(dir, 'models.db') });
    store.upsertModel({
      id: 'anthropic/claude-sonnet-5',
      provider: 'anthropic',
      label: 'Sonnet',
      meta: { ctx: 200_000 },
    });
    store.upsertModel({ id: 'openai/gpt-6', provider: 'openai' });
    expect(store.listModels('anthropic')).toHaveLength(1);
    expect(store.listModels().map((m) => m.id)).toEqual(['anthropic/claude-sonnet-5', 'openai/gpt-6']);
    expect(store.listModels('anthropic')[0]!.meta).toEqual({ ctx: 200_000 });
    expect(store.deleteModel('openai/gpt-6')).toBe(true);
    expect(store.listModels()).toHaveLength(1);
  });
});

describe('读侧 JSON 列 fail-loud（十六役补扫 N11——05 §6.4 PERSIST_DATA_CORRUPT）', () => {
  it('四读位坏 JSON 列折码拒读——宁拒勿猜不静默替默认（修前裸 SyntaxError 无码裸抛）', () => {
    const store = open({ dbPath: join(dir, 'corrupt.db'), migrations: [CREDENTIALS_MIGRATION] });
    // 先写真值（行形合法——只脏 JSON 列），再直插坏 JSON 模拟残卷/外写形
    store.setStoreState('k1', { a: 1 });
    store.setCredential('host', 'anthropic', { apiKey: 'sk-x', meta: { r: 'us' } });
    store.upsertModel({ id: 'p/m', provider: 'p', meta: { ctx: 1 } });
    const db = store.connection;
    db.prepare(`UPDATE store_state SET value = ? WHERE key = 'k1'`).run('{"a":');
    db.prepare(`UPDATE credentials SET meta = ? WHERE namespace = 'host' AND provider = 'anthropic'`).run('[bad');
    db.prepare(`UPDATE model_catalog SET meta = ? WHERE id = 'p/m'`).run('nope');
    // 四读位统一折 PERSIST_DATA_CORRUPT（坏值不静默替 undefined/null——吞坏
    // 即误读：插件读回残卷 value 当缺席用是静默数据丢失形）
    expectCode(() => store.getStoreState('k1'), 'PERSIST_DATA_CORRUPT');
    expectCode(() => store.getCredential('host', 'anthropic'), 'PERSIST_DATA_CORRUPT');
    expectCode(() => store.listCredentialProviders(), 'PERSIST_DATA_CORRUPT');
    expectCode(() => store.listModels(), 'PERSIST_DATA_CORRUPT');
  });
});

describe('persist_incidents（毒丸 durable 标记）', () => {
  it('只增不删 + 倒序审计读', () => {
    const store = open({ dbPath: join(dir, 'inc.db') });
    store.recordIncident({ time: 1, sessionId: 's1', seq: 5, type: 'user/message', reason: 'SQLITE_CONSTRAINT: test' });
    store.recordIncident({ time: 2, reason: 'batch fail' });
    const list = store.listIncidents();
    expect(list).toHaveLength(2);
    expect(list[0]!.reason).toBe('batch fail'); // 最新在前
    expect(list[1]!.seq).toBe(5);
    expect(list[1]!.sessionId).toBe('s1');
  });
});

describe('accountDropped 游标跳记账', () => {
  it('毒丸跳账后：同会话后续 seq 不撞连续性断言', () => {
    const store = open({ dbPath: join(dir, 'skip.db') });
    const events = makeEvents('a', 'b'); // seq 0..3
    store.writeEvents(writesFor('s-skip', events.slice(0, 2))); // 落 0..1
    store.accountDropped('s-skip', 2); // seq 2 被毒丸吃掉——游标跳账
    // seq 3 直写：游标已到 2，期望 3
    expect(() => store.writeEvents(writesFor('s-skip', [events[3]!]))).not.toThrow();
    expect(store.getSessionRow('s-skip')?.lastSeq).toBe(3);
  });
});

describe('真库双连接竞争（WAL 并发窗）', () => {
  /**
   * 子进程持锁脚本（plain node + require——只碰物理层依赖无需 tsx）。
   * 行协议：stdout 打 LOCKED 后持写锁 holdMs 毫秒再 COMMIT 退出——父进程
   * 据此在「写锁确已被他连接持有」的窗口内发起同步竞争写。
   */
  const LOCK_HOLDER_SCRIPT = `
    const Database = require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.pragma('busy_timeout = 5000');
    db.exec('BEGIN IMMEDIATE');
    console.log('LOCKED');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, Number(process.argv[2]));
  `;

  /**
   * 子进程持读锁脚本（BEGIN + SELECT → SHARED 在场——WAL 换模的占锁形）。
   * 行协议同上：LOCKED 后持 holdMs 毫秒再 COMMIT 退出（子进程自己的事件
   * 循环负责定时——父线程被同步阻塞时仍可释锁）。
   */
  const READ_HOLDER_SCRIPT = `
    const Database = require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.pragma('busy_timeout = 5000');
    db.exec('BEGIN');
    db.prepare('SELECT count(*) AS c FROM probe').get();
    console.log('LOCKED');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, Number(process.argv[2]));
  `;

  /** 等子进程 stdout 出现指定词（持锁确认后才发竞争写——否则测的是无锁直过） */
  function waitMarker(child: ChildProcess, marker: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let seen = false;
      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (chunk: string) => {
        if (chunk.includes(marker)) {
          seen = true;
          resolve();
        }
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (!seen) reject(new Error(`持锁子进程未打标先退（code=${code}）`));
      });
    });
  }

  it('双连接写锁窗：他连接 BEGIN IMMEDIATE 持写锁期内，writeEvents 在 busy_timeout 窗内等锁、锁释后续接落账（seq 连续无 BUSY 逃逸）', async () => {
    const path = join(dir, 'race.db');
    const store = open({ dbPath: path });
    // 蓄底 seq 0..1（会话行在库 + 游标到 1）——竞争批 seq 2..3 续接
    const events = makeEvents('seed-a', 'seed-b');
    store.writeEvents(writesFor('s-race', events.slice(0, 2)));
    // 真跨进程持锁：better-sqlite3 同步 API 下同线程持锁方永无机会提交——
    // busy_timeout 退避等待只在真并发连接间可观测
    const child = spawn(process.execPath, ['-e', LOCK_HOLDER_SCRIPT, path, '400'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitMarker(child, 'LOCKED');
      const t0 = Date.now();
      // 同步竞争写：写锁被持 → busy_timeout 窗内阻塞重试 → 子进程 COMMIT 后落账
      store.writeEvents(writesFor('s-race', events.slice(2)));
      const waited = Date.now() - t0;
      // 真等了持锁窗（≥300ms 余量——非无锁直过假绿）
      expect(waited).toBeGreaterThanOrEqual(300);
      // 落账完整：seq 0..3 连续、内容保真
      expect(store.loadEvents('s-race').map((event) => event.seq)).toEqual([0, 1, 2, 3]);
      expect(store.getSessionRow('s-race')?.lastSeq).toBe(3);
    } finally {
      child.kill();
    }
  });

  it('prepareWal 三拍与降级腿：busy_timeout=5000 / journal_mode=wal / synchronous=FULL 生效；换模失败 warn 降级继续跑 + BUSY 重试环真走', async () => {
    // 拍直证：干净库上三拍全生效
    const clean = new Database(join(dir, 'wal-clean.db'));
    clean.exec('CREATE TABLE probe (x INTEGER)');
    prepareWal(clean, () => undefined);
    expect(clean.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(clean.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(clean.pragma('synchronous', { simple: true })).toBe(2); // FULL
    clean.close();
    // 降级腿（即断形）：readonly 连接上换模必败（非 BUSY 错）→ 不重试直接 warn
    // 降级继续跑。注：真并发占锁的 BUSY 全穷尽形 = 6 拍 × busy_timeout 5000ms
    // + 退避 ≈ 31s——成本不进常规套件；降级行为（warn + 卫生拍不跳 + 缺省
    // 日志模式继续）由此即断形锁定，BUSY 分支的重试环由下一腿锁定。
    const roPath = join(dir, 'wal-ro.db');
    const roSeed = new Database(roPath);
    roSeed.exec('CREATE TABLE probe (x INTEGER)');
    roSeed.close();
    const ro = new Database(roPath, { readonly: true });
    const roWarns: string[] = [];
    prepareWal(ro, (m) => roWarns.push(m));
    expect(roWarns.join('\n')).toContain('journal_mode=WAL 设置失败');
    expect(ro.pragma('journal_mode', { simple: true })).toBe('delete'); // 换模未成
    // 卫生两拍不因换模失败跳过
    expect(ro.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(ro.pragma('synchronous', { simple: true })).toBe(2);
    ro.close();
    // BUSY 重试腿（真并发连接形·轻量）：delete 模式库 + 子进程持读事务跨过
    // 首个 busy 窗（5500ms > 5000ms）→ 首拍 BUSY 退避后次拍锁释换模成功。
    // 持锁方必须是子进程：prepareWal 同步阻塞主线程（busy 等待 + Atomics 退避
    // 都不让出事件循环）——同线程 setTimeout 永无机会 COMMIT。
    const busyPath = join(dir, 'wal-busy.db');
    const seed = new Database(busyPath);
    seed.exec('CREATE TABLE probe (x INTEGER)');
    seed.close();
    const holder = spawn(process.execPath, ['-e', READ_HOLDER_SCRIPT, busyPath, '5500'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitMarker(holder, 'LOCKED');
      const contender = new Database(busyPath);
      const busyWarns: string[] = [];
      const t0 = Date.now();
      prepareWal(contender, (m) => busyWarns.push(m));
      const elapsed = Date.now() - t0;
      // 首拍吃满一个 busy 窗（≥5000ms）后重试成功——重试环真走且不误报降级
      expect(busyWarns).toHaveLength(0);
      expect(elapsed).toBeGreaterThanOrEqual(5000);
      expect(elapsed).toBeLessThan(15_000);
      expect(contender.pragma('journal_mode', { simple: true })).toBe('wal');
      contender.close();
    } finally {
      holder.kill();
    }
  });

  it('同库双 Store 交替写：不同会话 seq 域互不冲突且跨连接互见；同会话撞号诚实抛（连续性断言 + 主键约束两形）', () => {
    const path = join(dir, 'two.db');
    const a = open({ dbPath: path });
    const b = open({ dbPath: path }); // 第二 Store 同库（CLI 惰性开库与常驻进程并存的结构形）
    // 交替写不同会话：per-session 游标各账各的，seq 域独立推进（每会话单 log
    // 造 0..3 再分两批——seq 域跨批连续，写权在两连接间交替）
    const eventsA = makeEvents('a0', 'a1'); // seq 0..3
    const eventsB = makeEvents('b0', 'b1'); // seq 0..3
    a.writeEvents(writesFor('sa', eventsA.slice(0, 2)));
    b.writeEvents(writesFor('sb', eventsB.slice(0, 2)));
    a.writeEvents(writesFor('sa', eventsA.slice(2)));
    b.writeEvents(writesFor('sb', eventsB.slice(2)));
    expect(a.loadEvents('sa')).toHaveLength(4);
    expect(b.loadEvents('sb')).toHaveLength(4);
    // WAL 下已提交事务跨连接立即可见（双连接互见）
    expect(a.queryEvents({ sessionId: 'sb' }).events).toHaveLength(4);
    expect(b.queryEvents({ sessionId: 'sa' }).events).toHaveLength(4);
    // 同会话撞号形一：陈旧 seq 重放（b 的游标首遇从库 last_seq 初始化 → 期望续接位）
    // → 连续性断言 fail-loud（PERSIST_DATA_CORRUPT）
    a.writeEvents(writesFor('sc', makeEvents('c0', 'c1').slice(0, 1))); // sc seq0 经 a
    expectCode(() => b.writeEvents(writesFor('sc', makeEvents('c0', 'c1').slice(0, 1))), 'PERSIST_DATA_CORRUPT');
    // 同会话撞号形二：内存游标滞后于库（a 不知情 b 已写 seq1）→ 连续性断言通过
    // 但行已在场 → 主键约束原样上抛（非吞非改写）
    b.writeEvents(writesFor('sc', makeEvents('c0', 'c1').slice(1, 2))); // sc seq1 经 b
    let thrown: unknown;
    try {
      a.writeEvents(writesFor('sc', makeEvents('c0', 'c1').slice(1, 2))); // a 的 sc 游标仍停在 0
    } catch (err) {
      thrown = err;
    }
    expect((thrown as { code?: string }).code).toMatch(/^SQLITE_CONSTRAINT/);
  });
});

describe('迁移执行中失败（升级日现场）', () => {
  /** 坏链：v2 合法（建 mig_ok 表）+ v3 坏 SQL（语法错）——失败点在链中段 */
  const BAD_CHAIN: readonly MigrationSpec[] = [
    { version: 2, name: 'test-mig-ok', sql: 'CREATE TABLE mig_ok (id INTEGER PRIMARY KEY) STRICT' },
    { version: 3, name: 'test-mig-bad', sql: 'THIS IS NOT VALID SQL' },
  ];

  it('坏 SQL 原样上抛（非 BaseError 包装非吞）+ user_version 不半推进（v2 已落 v3 回滚）+ 迁移前备份在场', () => {
    const path = join(dir, 'migfail.db');
    // v1 基线库 + 升级前数据行（升级日现场的用户数据对照物）
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形（不享 helper 缺省 v13 链）
    seedLegacyRows(base, 's-pre');
    base.close();
    // 坏链开库：v2 事务已提交、v3 事务内坏 SQL 抛 SqliteError 上抛
    let thrown: unknown;
    try {
      open({ dbPath: path, migrations: BAD_CHAIN });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).not.toBeInstanceOf(BaseError); // 原样 SqliteError——不吞不改写（fail-loud）
    // 版本不半推进：v3 的 user_version 赋值随其事务回滚——重开 raw 断言停在 2
    const probe = new Database(path);
    expect(probe.pragma('user_version', { simple: true })).toBe(2);
    // 迁移前备份在场（.bak-v1——升级行为先于任何迁移已拷）
    expect(existsSync(`${path}.bak-v1`)).toBe(true);
    probe.close();
  });

  it('bak-v1 手工回滚路径真实可用：v1 基线表全在 + 无 -wal 伴随（checkpoint 收卷快照）+ 升级前数据行全量可读', () => {
    const path = join(dir, 'migrollback.db');
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形（不享 helper 缺省 v13 链）
    seedLegacyRows(base, 's-pre');
    base.close();
    expect(() => open({ dbPath: path, migrations: BAD_CHAIN })).toThrow();
    expect(existsSync(`${path}.bak-v1`)).toBe(true);
    // 拷贝件是 checkpoint 收卷后快照：无 -wal 伴随（独立可开——手工回滚的前置条件）
    expect(existsSync(`${path}.bak-v1-wal`)).toBe(false);
    const bak = new Database(`${path}.bak-v1`);
    const tables = (
      bak.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all() as {
        name: string;
      }[]
    ).map((row) => row.name);
    // v1 基线核心七表全在 + 迁移对象不在（拷贝先于任何迁移——回滚后旧宿主可直开）
    for (const table of [
      'events',
      'sessions',
      'session_fts',
      'store_state',
      'credentials',
      'model_catalog',
      'persist_incidents',
    ]) {
      expect(tables).toContain(table);
    }
    expect(tables).not.toContain('mig_ok');
    // 升级前写入的数据行全量可读（4 条 seq 连续 + 会话游标账同步）
    const rows = bak.prepare(`SELECT seq FROM events WHERE session_id = 's-pre' ORDER BY seq`).all() as {
      seq: number;
    }[];
    expect(rows.map((row) => row.seq)).toEqual([0, 1, 2, 3]);
    expect(
      (bak.prepare(`SELECT last_seq FROM sessions WHERE id = 's-pre'`).get() as { last_seq: number }).last_seq,
    ).toBe(3);
    bak.close();
  });

  it('迁移前备份并发旧快照读者窗：备份仍全量（busy=1 不静默缺帧——05 §6.4 挖掘 18 轮 W-2 定形注 VACUUM INTO 一致快照）', () => {
    const path = join(dir, 'migbusy.db');
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形
    seedLegacyRows(base, 's-pre');
    base.close(); // 无读者在场——close 收卷成功，主库含 s-pre 全量
    // 读者 R：持旧快照读事务（BEGIN+读——WAL 读锁钉住快照点）
    const reader = new Database(path);
    try {
      reader.exec('BEGIN');
      reader.prepare('SELECT count(*) AS c FROM events').get();
      // 写者 W：写 s-post 帧（WAL）后 close——checkpoint 遇旧读者 busy=1 不抛
      // （返回行被弃），尾帧不收卷进主库
      const writer = open({ dbPath: path, migrations: [] });
      seedLegacyRows(writer, 's-post');
      writer.close();
      // 迁移开库（坏链抛）——备份腿先于任何迁移执行
      expect(() => open({ dbPath: path, migrations: BAD_CHAIN })).toThrow();
      const bak = new Database(`${path}.bak-v1`);
      try {
        expect(existsSync(`${path}.bak-v1-wal`)).toBe(false); // 单文件快照（无 -wal 伴随——手工回滚前置条件不破）
        // 修前红锚：copyFileSync 主库缺 s-post 尾帧（busy checkpoint 未收卷）
        // ——0 行；VACUUM INTO 一致快照含全部已提交帧
        const n = bak.prepare(`SELECT count(*) AS c FROM events WHERE session_id = 's-post'`).get() as {
          c: number;
        };
        expect(n.c).toBe(4);
      } finally {
        bak.close();
      }
    } finally {
      reader.close();
    }
  });

  it('修复宿主后重开续升：只带合法 v3 的换代链再开同库 → 升到 head 且 v2 成果保留、原数据不丢（升级日三段剧收口）', () => {
    const path = join(dir, 'migrepair.db');
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形（不享 helper 缺省 v13 链）
    seedLegacyRows(base, 's-pre');
    base.close();
    expect(() => open({ dbPath: path, migrations: BAD_CHAIN })).toThrow();
    // 修复形：换代宿主只带合法 v3（normalizeMigrations 无连续性要求——链头 3 合法）
    const repaired = open({
      dbPath: path,
      migrations: [
        { version: 3, name: 'test-mig-fixed', sql: 'CREATE TABLE mig_fixed (id INTEGER PRIMARY KEY) STRICT' },
      ],
    });
    expect(repaired.headVersion).toBe(3);
    expect(repaired.connection.pragma('user_version', { simple: true })).toBe(3);
    // v2 成果保留（失败现场已落的部分迁移产物随库存活——续升不重跑已落版本）
    expect(repaired.connection.prepare(`SELECT count(*) AS c FROM mig_ok`).get()).toEqual({ c: 0 });
    expect(repaired.connection.prepare(`SELECT count(*) AS c FROM mig_fixed`).get()).toEqual({ c: 0 });
    // 升级前数据全程不丢
    expect(repaired.loadEvents('s-pre')).toHaveLength(4);
  });
});

describe('多进程迁移竞窗收口（两段形——锁外首读 fast-path + 写锁内复读；05 §6.4 2026-10-19 挖掘 70 轮件B 批注闸 P2 帽修勘正）', () => {
  /**
   * 子进程持写锁脚本（承「真库双连接竞争」describe 的 LOCK_HOLDER_SCRIPT
   * 同形）：stdout 打 LOCKED 后持写锁 holdMs 毫秒再 COMMIT 退出——父进程
   * 据此在「写锁确已被他实例持有」的窗口内发起开库（模拟他实例门禁/迁移
   * 在途/普通写事务的零装配 CLI 动词与常驻宿主并发形）。
   */
  const GATE_HOLDER_SCRIPT = `
    const Database = require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.pragma('busy_timeout = 5000');
    db.exec('BEGIN IMMEDIATE');
    console.log('LOCKED');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, Number(process.argv[2]));
  `;

  /** 等子进程 stdout 出现 LOCKED（持锁确认后才发起开库——否则测的是无锁直过） */
  function waitLocked(child: ChildProcess): Promise<void> {
    return new Promise((resolve, reject) => {
      let seen = false;
      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (chunk: string) => {
        if (chunk.includes('LOCKED')) {
          seen = true;
          resolve();
        }
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        if (!seen) reject(new Error(`持锁子进程未打标先退（code=${code}）`));
      });
    });
  }

  /** 等子进程真退出（kill 后锁才归还 OS——退出前重开会再吃 busy 窗） */
  async function waitExit(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null) return;
    await new Promise<void>((resolve) => child.once('exit', () => resolve()));
  }

  it('他实例持写锁跨过 busy_timeout → PERSIST_MIGRATION_BUSY（非裸 SqliteError）+ 备份位不可达（互删窗闭）+ 锁释后重开即升 head（可重试语义）', async () => {
    const path = join(dir, 'mig-gate-busy.db');
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形
    seedLegacyRows(base, 's-pre');
    base.close();
    const chain: readonly MigrationSpec[] = [
      { version: 2, name: 'test-mig-gate', sql: 'CREATE TABLE mig_gate_marker (id INTEGER PRIMARY KEY) STRICT' },
    ];
    // 他实例持写锁 12s（跨过 busy_timeout 5000ms——开库在锁上真等满一窗后才折档）
    const child = spawn(process.execPath, ['-e', GATE_HOLDER_SCRIPT, path, '12000'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitLocked(child);
      let thrown: unknown;
      try {
        open({ dbPath: path, migrations: chain });
      } catch (err) {
        thrown = err;
      }
      // 修前红锚：裸 SqliteError（SQLITE_BUSY——版本读/备份/迁移步全在锁外，
      // 迁移步写撞他实例写锁裸抛非 BaseError，误导性崩溃重试即愈）；修后绿：
      // 折可重试 BaseError PERSIST_MIGRATION_BUSY（「他实例正在迁移，稍候重试」）
      expect(thrown).toBeInstanceOf(BaseError);
      expect((thrown as BaseError).code).toBe('PERSIST_MIGRATION_BUSY');
      // 备份位不可达（互删窗闭）：修前备份腿在锁外先行（.bak-v1 已建——胜者
      // 在飞备份目标可被他实例 rmSync 摘除）；修后唯写锁持有者达备份位——
      // BUSY 折档下零残留
      expect(existsSync(`${path}.bak-v1`)).toBe(false);
    } finally {
      child.kill();
      await waitExit(child);
    }
    // 「稍候重试」兑现：锁释后同库同链再开直通迁移到 head，升级前数据不丢
    //（BUSY 整体回滚不半提交——s-pre 全量在）
    const retry = open({ dbPath: path, migrations: chain });
    expect(retry.headVersion).toBe(2);
    expect(retry.connection.pragma('user_version', { simple: true })).toBe(2);
    expect(retry.loadEvents('s-pre')).toHaveLength(4);
  }, 20_000);

  /**
   * 子进程「胜者在途迁移」脚本（锁内复读愈合位的深腿专用形）：持写锁后**在
   * 锁内完成迁移推版**（DDL + user_version=head，未提交）→ 打 LOCKED → 持
   * holdMs 毫秒后 COMMIT 退出。与 GATE_HOLDER_SCRIPT 的差别在「持锁窗内库
   * 版本真被推到 head」——父进程（败者）开库时锁外首读仍见旧版（未提交不
   * 可见），必经 BEGIN IMMEDIATE 等锁；锁释进锁后复读方见 head → 愈合直通。
   */
  const WINNER_MIGRATION_SCRIPT = `
    const Database = require('better-sqlite3');
    const db = new Database(process.argv[1]);
    db.pragma('busy_timeout = 5000');
    db.exec('BEGIN IMMEDIATE');
    db.exec(process.argv[3]);
    db.pragma('user_version = ' + process.argv[4]);
    console.log('LOCKED');
    setTimeout(() => { db.exec('COMMIT'); db.close(); }, Number(process.argv[2]));
  `;

  it('锁内复读愈合（两段形深腿）：败者锁外读 < head 进锁等锁，胜者持锁窗内推版 head，败者进锁复读见 head → COMMIT 直通零再迁移零备份', async () => {
    const path = join(dir, 'mig-reread-heal.db');
    const chain: readonly MigrationSpec[] = [
      { version: 2, name: 'test-mig-reread', sql: 'CREATE TABLE mig_reread_marker (id INTEGER PRIMARY KEY) STRICT' },
    ];
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形
    seedLegacyRows(base, 's-pre');
    base.close();
    // 胜者持写锁并在锁内推版（1000ms 窗内 COMMIT——败者必在锁上真等过窗）
    const ddl = 'CREATE TABLE mig_reread_marker (id INTEGER PRIMARY KEY) STRICT';
    const winner = spawn(process.execPath, ['-e', WINNER_MIGRATION_SCRIPT, path, '1000', ddl, '2'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitLocked(winner);
      const t0 = Date.now();
      const warns: string[] = [];
      // 败者开库：锁外首读见 v1（胜者未提交不可见）→ 进锁段 BEGIN IMMEDIATE
      // 在 busy_timeout 窗内等锁 → 胜者 COMMIT 推版 head → 败者进锁复读见
      // head → 愈合直通（不再跑迁移链/备份腿——重跑 DDL 即撞 duplicate table）
      const loser = open({ dbPath: path, migrations: chain, warn: (m) => warns.push(m) });
      const waited = Date.now() - t0;
      // 深腿坐实：真等过持锁窗（≥700ms 余量——非锁外 fast-path 直过假愈合）
      expect(waited).toBeGreaterThanOrEqual(700);
      // 开库成功 + 版本面收敛 head
      expect(loser.headVersion).toBe(2);
      expect(loser.connection.pragma('user_version', { simple: true })).toBe(2);
      // 零再迁移：胜者 DDL 成果在场可查（败者若重跑链即撞 duplicate table
      // 开库失败——能开至此即零重跑；marker 表存在且空）
      expect(loser.connection.prepare(`SELECT count(*) AS c FROM mig_reread_marker`).get()).toEqual({ c: 0 });
      // 零备份腿：败者不复跑备份（.bak-v1 不在场 + warn 面无「迁移前备份」）
      expect(existsSync(`${path}.bak-v1`)).toBe(false);
      expect(warns.some((m) => m.includes('迁移前备份'))).toBe(false);
      // 数据连续性：迁移前用户数据在愈合直通后照常可读
      expect(loser.loadEvents('s-pre')).toHaveLength(4);
      loser.close();
    } finally {
      winner.kill();
      await waitExit(winner);
    }
  }, 10_000);

  it('锁外首读愈合（更浅——连锁都不开）：胜者已升 head 后，他实例持写锁窗内开库直通（零 DDL 零备份零裸撞）', async () => {
    const path = join(dir, 'mig-gate-heal.db');
    const chain: readonly MigrationSpec[] = [
      { version: 2, name: 'test-mig-heal', sql: 'CREATE TABLE mig_heal_marker (id INTEGER PRIMARY KEY) STRICT' },
    ];
    const base = open({ dbPath: path, migrations: [] }); // v1 基线旧版库形
    base.close();
    // 胜者先行全链开库升 head（备份腿正常走——.bak-v1 在场是胜者成果）
    const winner = open({ dbPath: path, migrations: chain });
    expect(winner.headVersion).toBe(2);
    winner.close();
    expect(existsSync(`${path}.bak-v1`)).toBe(true);
    // 败者形：他实例持写锁短窗（600ms < busy_timeout 5000ms），败者开库经
    // 锁外首读 fast-path 已见 head=2 → 直通返回（闸 P2 帽修勘正后愈合位更浅
    // ——连锁都不开，无等锁窗；直通零 DDL 零备份零裸撞断言面不变）
    const holder = spawn(process.execPath, ['-e', GATE_HOLDER_SCRIPT, path, '600'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitLocked(holder);
      const warns: string[] = [];
      const loser = open({ dbPath: path, migrations: chain, warn: (m) => warns.push(m) });
      expect(loser.headVersion).toBe(2);
      expect(loser.connection.pragma('user_version', { simple: true })).toBe(2);
      // 胜者 DDL 成果在场可查（败者直通零再迁移——重跑即撞 duplicate table）
      expect(loser.connection.prepare(`SELECT count(*) AS c FROM mig_heal_marker`).get()).toEqual({ c: 0 });
      // 直通零备份（warn 面无「迁移前备份」——败者不复跑备份腿）
      expect(warns.some((m) => m.includes('迁移前备份'))).toBe(false);
    } finally {
      holder.kill();
      await waitExit(holder);
    }
  });

  it('锁外首读 fast-path：head 常态库 + 他实例持普通写事务锁跨过 busy_timeout → 直通开库零等待（05 §6.4 70 轮件B 批注闸 P2 帽修勘正·两段形）', async () => {
    const path = join(dir, 'mig-fastpath.db');
    const chain: readonly MigrationSpec[] = [
      { version: 2, name: 'test-mig-fast', sql: 'CREATE TABLE mig_fast_marker (id INTEGER PRIMARY KEY) STRICT' },
    ];
    // head 常态库：先行全链开库升 head（版本面已 === head——后续开库即常驻
    // 宿主/零装配 CLI 的常态开库形）
    const winner = open({ dbPath: path, migrations: chain });
    expect(winner.headVersion).toBe(2);
    winner.close();
    // 他实例持普通写事务锁 12s（跨过 busy_timeout 5000ms——注意他实例只是在
    // 写数据、并非迁移）：head 库开库若仍无条件 BEGIN IMMEDIATE 抢写锁，将
    // busy 等满一窗后折 PERSIST_MIGRATION_BUSY「他实例正在迁移」误导错
    const child = spawn(process.execPath, ['-e', GATE_HOLDER_SCRIPT, path, '12000'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      await waitLocked(child);
      const t0 = Date.now();
      // 修前红锚：PERSIST_MIGRATION_BUSY（head 库开库被拉进他实例写事务的
      // busy 等待）；修后绿：锁外首读见 head 直通返回——不开写锁零等待
      let reopened: Store | undefined;
      let thrown: unknown;
      const warns: string[] = [];
      try {
        reopened = open({ dbPath: path, migrations: chain, warn: (m) => warns.push(m) });
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeUndefined();
      // 零等待直通（≪ busy_timeout 5000ms——非等满折档形、也非锁释续接形）
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(reopened).toBeDefined();
      expect(reopened!.headVersion).toBe(2);
      expect(reopened!.connection.pragma('user_version', { simple: true })).toBe(2);
      // 胜者 DDL 成果在场可查（直通零再迁移——重跑即撞 duplicate table）
      expect(reopened!.connection.prepare(`SELECT count(*) AS c FROM mig_fast_marker`).get()).toEqual({ c: 0 });
      // 直通零备份（warn 面无「迁移前备份」——fast-path 段不触任何迁移腿）
      expect(warns.some((m) => m.includes('迁移前备份'))).toBe(false);
    } finally {
      child.kill();
      await waitExit(child);
    }
  }, 20_000);
});
