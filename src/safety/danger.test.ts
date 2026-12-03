/**
 * 危险工具闸测试（04 §13 四要素全谱——真文件系统 tmp 目录，零网络）：
 * - canonicalJson 规范化（键字典序/无空白/undefined 跳过/数组保序）；
 * - normalizeDangerMandate 缺省填充与坏形拒（空帽即坏形律）；
 * - targets 保序即身份（同集异序 = 漂移即死——哈希面承载）；
 * - 闸序 0-6 各拒径：链 tamper 三形（改行/坏 JSON/删行）、HALT 三形（在场/
 *   内容损坏/stat 不可达）+ latch 首笔保持、consent 缺席/过期/漂移/坏文件、
 *   值域（action 闭集 + target 精确与 glob）、日帽（allow-failed 不计 +
 *   UTC 翻日 now 注入）；
 * - verdict 三值记账 + seq/prevHash/recordHash 链形手工重算；
 * - 链坏拒续写的零追加半面（字节快照全等）+ 记账/落盘失败 warn 降级四例族
 *   （步 6 两腿 + deny 腿 + latch 腿——04 §13「记账失败降级律（全域对称）」）；
 * - 并发互斥（maxPerDay=1 双 deliver 恰一过——串行段回归锁）；
 * - approve 三律（默认 30 天/坏 ttlDays 拒/他 consumer 保留）；
 * - status 各态（链坏 cap.used=null、HALT 删后 latch 痕迹独立呈现）；
 * - dangerTargetMatches vs repoMatchesGlob 对拍矩阵（词面独立律漂移锁——
 *   sdk/security 对拍同款先例）。
 */
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseError } from '../contracts/index.js';
import { repoMatchesGlob } from '../../plugins/issue/index.js';
import {
  canonicalJson,
  createDangerGate,
  dangerTargetMatches,
  DANGER_CONSENT_FILE,
  DANGER_GENESIS_HASH,
  DANGER_HALT_FILE,
  DANGER_HALT_LATCH_FILE,
  DANGER_LEDGER_FILE,
  normalizeDangerMandate,
  type DangerGate,
  type DangerLedgerRecord,
} from './danger.js';

/** 可注入挂钟（翻日/过期测试的时基面） */
function makeClock(startMs = Date.UTC(2026, 8, 9, 12, 0, 0)): { now: () => number; advance: (ms: number) => void } {
  let t = startMs;
  return { now: () => t, advance: (ms) => (t += ms) };
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-danger-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** 组闸（缺省 targets ['o/r'] 帽 10——逐测试覆写） */
function makeGate(opts?: {
  targets?: string[];
  actions?: readonly string[];
  maxPerDay?: number;
  now?: () => number;
  warn?: (m: string) => void;
}): DangerGate {
  return createDangerGate({
    consumerId: 'test:consumer',
    mandate: {
      actions: opts?.actions ?? ['push', 'create-pr'],
      targets: opts?.targets ?? ['o/r'],
      maxPerDay: opts?.maxPerDay ?? 10,
    },
    dataDir: dir,
    now: opts?.now,
    warn: opts?.warn ?? (() => undefined),
  });
}

/** 读账本文件全行（解析形） */
async function readLedger(): Promise<DangerLedgerRecord[]> {
  const text = await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8');
  return text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as DangerLedgerRecord);
}

/** 期拒码（BaseError 携 DANGER_ 族码上抛断言） */
async function expectDeny(p: Promise<unknown>, code: string): Promise<BaseError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(BaseError);
    const e = err as BaseError;
    expect(e.code).toBe(code);
    return e;
  }
  throw new Error(`期望拒 ${code}——实际放行`);
}

describe('canonicalJson（规范化哈希底座）', () => {
  it('键递归字典序 + 无空白', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it('undefined 键跳过（缺席即不在身份里）', () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalJson(undefined)).toBe('null');
  });
  it('数组保序（元素序是值的一部分）', () => {
    expect(canonicalJson(['x', 'y'])).not.toBe(canonicalJson(['y', 'x']));
    expect(canonicalJson(['x', 'y'])).toBe('["x","y"]');
  });
  it('标量经 JSON.stringify', () => {
    expect(canonicalJson('s')).toBe('"s"');
    expect(canonicalJson(3)).toBe('3');
    expect(canonicalJson(null)).toBe('null');
  });
});

describe('normalizeDangerMandate（缺省填充 + 坏形拒）', () => {
  it('缺省填充：actions v1 闭集 + maxPerDay 10；targets 保序不重排', () => {
    const r = normalizeDangerMandate({ targets: ['b/y', 'a/x'] });
    expect(r).toEqual({
      ok: true,
      mandate: { actions: ['push', 'create-pr'], targets: ['b/y', 'a/x'], maxPerDay: 10 },
    });
  });
  it('actions 坏形三则：非数组/空数组/越闭集', () => {
    expect(normalizeDangerMandate({ targets: ['o/r'], actions: 'push' }).ok).toBe(false);
    expect(normalizeDangerMandate({ targets: ['o/r'], actions: [] }).ok).toBe(false);
    expect(normalizeDangerMandate({ targets: ['o/r'], actions: ['deploy'] }).ok).toBe(false);
  });
  it('targets 坏形三则：缺席/空数组/空串元素', () => {
    expect(normalizeDangerMandate({}).ok).toBe(false);
    expect(normalizeDangerMandate({ targets: [] }).ok).toBe(false);
    expect(normalizeDangerMandate({ targets: [''] }).ok).toBe(false);
  });
  it('maxPerDay 空帽即坏形（0 拒——彻底关停走 HALT 或撤 consent）', () => {
    const r = normalizeDangerMandate({ targets: ['o/r'], maxPerDay: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain('HALT');
  });
  it('maxPerDay 值域界：1 与 100000 过、100001 拒、小数拒', () => {
    expect(normalizeDangerMandate({ targets: ['o/r'], maxPerDay: 1 }).ok).toBe(true);
    expect(normalizeDangerMandate({ targets: ['o/r'], maxPerDay: 100_000 }).ok).toBe(true);
    expect(normalizeDangerMandate({ targets: ['o/r'], maxPerDay: 100_001 }).ok).toBe(false);
    expect(normalizeDangerMandate({ targets: ['o/r'], maxPerDay: 1.5 }).ok).toBe(false);
  });
});

describe('targets 保序即身份（同集异序 = 漂移即死）', () => {
  it('序不同 → mandateHash 不同', () => {
    const a = makeGate({ targets: ['o/r', 'p/q'] });
    const b = makeGate({ targets: ['p/q', 'o/r'] });
    expect(a.mandateHash).not.toBe(b.mandateHash);
  });
  it('序不同 → approve 后互换即漂移拒（DANGER_CONSENT_INVALID）', async () => {
    const a = makeGate({ targets: ['o/r', 'p/q'] });
    const b = makeGate({ targets: ['p/q', 'o/r'] });
    await a.approve();
    await expectDeny(
      b.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_INVALID',
    );
  });
});

describe('闸序 3：consent 三查', () => {
  it('缺席 = fail-closed 缺省（闸落地零配置零行为变化）——零外联', async () => {
    const gate = makeGate();
    let executed = 0;
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => (executed += 1)),
      'DANGER_CONSENT_ABSENT',
    );
    expect(executed).toBe(0); // 先查后执行——拒径 execute 不被调用
    const ledger = await readLedger();
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ verdict: 'deny', code: 'DANGER_CONSENT_ABSENT', action: 'push', target: 'o/r' });
  });

  it('approve 后放行 + allow-succeeded 记账', async () => {
    const gate = makeGate();
    await gate.approve();
    const out = await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'done');
    expect(out).toBe('done');
    const ledger = await readLedger();
    expect(ledger.at(-1)).toMatchObject({ verdict: 'allow-succeeded', seq: 1 }); // 首笔即 allow（approve 先行——无拒前史）
  });

  it('过期即死（不自动续、不静默宽限——now 注入推进）', async () => {
    const clock = makeClock();
    const gate = makeGate({ now: clock.now });
    await gate.approve(1); // 1 天
    clock.advance(2 * 86_400_000);
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_INVALID',
    );
    const s = await gate.status();
    expect(s.consent.state).toBe('expired');
  });

  it('consent 文件坏 JSON / 本条目坏形 → 按缺席（fail-closed 向 + warn）', async () => {
    const warns: string[] = [];
    const gate = makeGate({ warn: (m) => warns.push(m) });
    await gate.approve();
    await writeFile(join(dir, DANGER_CONSENT_FILE), '{oops', 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_ABSENT',
    );
    expect(warns.length).toBeGreaterThan(0);
    // 条目坏形路（approvedAt 串形）：好 JSON 坏条目
    await writeFile(
      join(dir, DANGER_CONSENT_FILE),
      JSON.stringify({ consumers: { 'test:consumer': { mandateHash: 'h', approvedAt: 'x', expiresAt: 1 } } }),
      'utf8',
    );
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_ABSENT',
    );
  });
});

describe('敏感产物落盘 0600（05 §6.6——59 轮 L3 批扩列危险闸产物族）', () => {
  it('consent（tmp+rename 终名承袭）与账本（append 建即）两写位建即仅属主可读写', async () => {
    // 修前红：tmp 写位/append 开位缺省 mode（umask 022 下 0644）——consent 是
    // 预授权凭证面、账本是全量审计面，05 §6.6 敏感产物族恒 0600；consent 走
    // tmp+rename（mode 落 tmp 写位、随 rename 承袭终名——58 轮件④ 同律）。
    const gate = makeGate();
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_ABSENT',
    ); // 首笔 deny 记账 → 账本建（append 开位）
    await gate.approve(); // consent 建（tmp+rename 原子写）
    expect((await stat(join(dir, DANGER_CONSENT_FILE))).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, DANGER_LEDGER_FILE))).mode & 0o777).toBe(0o600);
  });
});

describe('闸序 1：HALT 哨兵（kill switch 最优先呈报）', () => {
  it('在场即全拒 + latch 落盘首笔保持（不自动删）', async () => {
    const clock = makeClock();
    const gate = makeGate({ now: clock.now });
    await gate.approve();
    await writeFile(join(dir, DANGER_HALT_FILE), '', 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_HALTED',
    );
    const latch1 = JSON.parse(await readFile(join(dir, DANGER_HALT_LATCH_FILE), 'utf8')) as { firstFiredAt: string };
    // 二次拒不重写首笔（观测位语义）——时钟推进后再拒，firstFiredAt 不动
    clock.advance(3_600_000);
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_HALTED',
    );
    const latch2 = JSON.parse(await readFile(join(dir, DANGER_HALT_LATCH_FILE), 'utf8')) as { firstFiredAt: string };
    expect(latch2.firstFiredAt).toBe(latch1.firstFiredAt);
    // 删 HALT 即恢复；latch 痕迹独立呈现（status 仍见「曾拦过」）
    await rm(join(dir, DANGER_HALT_FILE));
    const out = await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'ok');
    expect(out).toBe('ok');
    const s = await gate.status();
    expect(s.halt.tripped).toBe(false);
    expect(s.halt.firstFiredAt).toBe(latch1.firstFiredAt);
  });

  it('内容损坏仍 tripped（存在性判、内容不解析）', async () => {
    const gate = makeGate();
    await gate.approve();
    await writeFile(join(dir, DANGER_HALT_FILE), '不是 JSON 也不影响', 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_HALTED',
    );
  });

  it('stat 不可达按在场（halt 路径 symlink 入不可读目录——EACCES 非 ENOENT）', async () => {
    const hidden = join(dir, 'hidden');
    await mkdir(hidden);
    await writeFile(join(hidden, 'f'), '', 'utf8');
    await chmod(hidden, 0o000);
    await symlink(join(hidden, 'f'), join(dir, DANGER_HALT_FILE));
    const gate = makeGate();
    await gate.approve();
    try {
      await expectDeny(
        gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
        'DANGER_HALTED',
      );
    } finally {
      await chmod(hidden, 0o755); // 还权——afterEach rm 可清
    }
  });
});

describe('闸序 0：账本链健康（前置不变式）', () => {
  it('改历史行 → 哈希传播破坏 → DANGER_LEDGER_CORRUPT 拒续写', async () => {
    const gate = makeGate();
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1);
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 2);
    // 篡改第 2 行的 target 位
    const text = await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8');
    const lines = text.split('\n').filter((l) => l.trim() !== '');
    const row = JSON.parse(lines[1]!) as DangerLedgerRecord;
    lines[1] = JSON.stringify({ ...row, target: 'evil/r' }); // readonly 经副本绕（测试改写位）
    const tampered = `${lines.join('\n')}\n`;
    await writeFile(join(dir, DANGER_LEDGER_FILE), tampered, 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 3),
      'DANGER_LEDGER_CORRUPT',
    );
    // 零追加半面（04 §13 闸序 0 账本链健康前置不变式「链坏拒续写」——账本完整性先于可用性）：拒续写 = 拒码
    // 半面 + 不向坏链追加任何行半面，二者缺一即伪。字节级快照全等断言——
    // 若步 0 失败被改走路由 denyAndThrow（会 appendRecord 一笔 deny 行），
    // 本断言即红（2026-09-11 遗漏扫描批 test-gap-1 补锁——注入实证 36 例全
    // 绿漏网，拒码锁不防追加回归）。
    expect(await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8')).toBe(tampered);
    // status 诚实呈现：链坏 + cap 不可派生
    const s = await gate.status();
    expect(s.ledger.healthy).toBe(false);
    expect(s.cap.used).toBeNull();
  });

  it('坏 JSON 行 / 删历史行 两形同拒', async () => {
    const gate = makeGate();
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1);
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 2); // 两笔在链（删行腿的前提）
    // 坏 JSON：截断尾行
    const text = await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8');
    const truncated = `${text.slice(0, -5)}`;
    await writeFile(join(dir, DANGER_LEDGER_FILE), truncated, 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 3),
      'DANGER_LEDGER_CORRUPT',
    );
    expect(await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8')).toBe(truncated); // 零追加（同上）
    // 删行：还原后删首笔（余行 seq=2 与期望 seq=1 错位——seq/prevHash 双红）
    await writeFile(join(dir, DANGER_LEDGER_FILE), `${text}`, 'utf8'); // 还原
    const lines = (await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8')).split('\n').filter((l) => l.trim() !== '');
    const deleted = `${lines.slice(1).join('\n')}\n`;
    await writeFile(join(dir, DANGER_LEDGER_FILE), deleted, 'utf8');
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 4),
      'DANGER_LEDGER_CORRUPT',
    );
    expect(await readFile(join(dir, DANGER_LEDGER_FILE), 'utf8')).toBe(deleted); // 零追加（同上）
  });
});

describe('闸序 4：值域（action 闭集 + target 匹配）', () => {
  it('action 越闭集拒（DANGER_TARGET_DENIED）', async () => {
    const gate = makeGate();
    await gate.approve();
    await expectDeny(
      gate.runGuarded({ action: 'comment', target: 'o/r' }, async () => 'x'),
      'DANGER_TARGET_DENIED',
    );
  });
  it('actions 子集授权（只授 push——create-pr 拒）', async () => {
    const gate = makeGate({ actions: ['push'] });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1);
    await expectDeny(
      gate.runGuarded({ action: 'create-pr', target: 'o/r' }, async () => 2),
      'DANGER_TARGET_DENIED',
    );
  });
  it('target 精确不匹配拒 / glob 段级通配命中', async () => {
    const gate = makeGate({ targets: ['o/*', 'p/q'] });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1); // glob 命中
    await gate.runGuarded({ action: 'push', target: 'p/q' }, async () => 2); // 精确命中
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'x/r' }, async () => 3),
      'DANGER_TARGET_DENIED',
    );
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/a/b' }, async () => 4),
      'DANGER_TARGET_DENIED',
    ); // * 不越段
  });
});

describe('闸序 5：日帽（账本派生无第二状态）', () => {
  it('满帽拒（used >= maxPerDay——DANGER_CAP_EXCEEDED）', async () => {
    const gate = makeGate({ maxPerDay: 1 });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1);
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 2),
      'DANGER_CAP_EXCEEDED',
    );
    const s = await gate.status();
    expect(s.cap).toMatchObject({ used: 1, max: 1 });
  });

  it('execute 抛 = allow-failed 记账 + 原错误直传 + 失败不计帽（防烧帽与虚计数两向失真）', async () => {
    const gate = makeGate({ maxPerDay: 1 });
    await gate.approve();
    await expect(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => {
        throw new Error('git push 失败');
      }),
    ).rejects.toThrow('git push 失败');
    const ledger = await readLedger();
    expect(ledger.at(-1)).toMatchObject({ verdict: 'allow-failed' });
    // 失败不计帽：次日（同日）再试成功仍可过
    const out = await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'recovered');
    expect(out).toBe('recovered');
  });

  it('UTC 翻日恢复（now 注入跨 UTC 日界）', async () => {
    const clock = makeClock(Date.UTC(2026, 8, 9, 23, 59, 0));
    const gate = makeGate({ maxPerDay: 1, now: clock.now });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 1);
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 2),
      'DANGER_CAP_EXCEEDED',
    );
    clock.advance(2 * 60_000); // 跨 UTC 日界（23:59 → 次日 00:01）
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 3); // 次日新帽
    const s = await gate.status();
    expect(s.cap.used).toBe(1);
    expect(s.cap.day).toBe('2026-09-10');
  });
});

describe('verdict 三值与链形（手工重算 recordHash）', () => {
  it('deny/allow-failed/allow-succeeded 三值全记 + seq/prevHash/recordHash 全链', async () => {
    const clock = makeClock();
    const gate = makeGate({ maxPerDay: 5, now: clock.now });
    // deny（consent 缺席）
    await expectDeny(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
      'DANGER_CONSENT_ABSENT',
    );
    await gate.approve();
    // allow-failed
    await expect(
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    // allow-succeeded
    await gate.runGuarded({ action: 'push', target: 'o/r', detail: 'branch=issue-7' }, async () => 'v');
    const records = await readLedger();
    expect(records.map((r) => r.verdict)).toEqual(['deny', 'allow-failed', 'allow-succeeded']);
    expect(records.map((r) => r.code)).toEqual(['DANGER_CONSENT_ABSENT', undefined, undefined]);
    // 链形手工重算：recordHash = SHA-256(`${seq}|${prevHash}|${canonicalJson(payload)}`)
    let prev = DANGER_GENESIS_HASH;
    records.forEach((r, i) => {
      expect(r.seq).toBe(i + 1);
      expect(r.prevHash).toBe(prev);
      const payload = {
        at: r.at,
        consumer: r.consumer,
        action: r.action,
        target: r.target,
        verdict: r.verdict,
        ...(r.code !== undefined ? { code: r.code } : {}),
        ...(r.detail !== undefined ? { detail: r.detail } : {}),
      };
      const expectHash = createHash('sha256')
        .update(`${r.seq}|${prev}|${canonicalJson(payload)}`, 'utf8')
        .digest('hex');
      expect(r.recordHash).toBe(expectHash);
      expect(r.consumer).toBe('test:consumer');
      prev = r.recordHash;
    });
  });
});

describe('并发互斥（串行段回归锁——防并发双过步 5）', () => {
  it('maxPerDay=1 双并发 deliver：恰一过一拒（DANGER_CAP_EXCEEDED）', async () => {
    const gate = makeGate({ maxPerDay: 1 });
    await gate.approve();
    let executed = 0;
    const results = await Promise.allSettled([
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => (executed += 1)),
      gate.runGuarded({ action: 'push', target: 'o/r' }, async () => (executed += 1) * 10),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(BaseError);
    expect(((rejected[0] as PromiseRejectedResult).reason as BaseError).code).toBe('DANGER_CAP_EXCEEDED');
    // 拒的一腿零外联
    expect(executed).toBe(1);
  });
});

describe('approve 三律（人面唯写）', () => {
  it('默认 30 天（expiresAt - approvedAt = 30 * 86400000）', async () => {
    const gate = makeGate();
    const r = await gate.approve();
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.expiresAt - r.approvedAt).toBe(30 * 86_400_000);
  });
  it('坏 ttlDays 拒（0/负/小数/越 3650 上界）', async () => {
    const gate = makeGate();
    for (const bad of [0, -1, 1.5, 3651]) {
      const r = await gate.approve(bad);
      expect(r.ok).toBe(false);
    }
    const ok = await gate.approve(3650);
    expect(ok.ok).toBe(true); // 上界含
  });
  it('他 consumer 条目保留（map 形——签发只覆写本条目）', async () => {
    const gate = makeGate();
    await writeFile(
      join(dir, DANGER_CONSENT_FILE),
      JSON.stringify({ consumers: { 'other:x': { mandateHash: 'h0', approvedAt: 1, expiresAt: 2 } } }),
      'utf8',
    );
    await gate.approve(7);
    const file = JSON.parse(await readFile(join(dir, DANGER_CONSENT_FILE), 'utf8')) as {
      consumers: Record<string, { mandateHash: string }>;
    };
    expect(file.consumers['other:x']).toMatchObject({ mandateHash: 'h0' }); // 保留
    expect(file.consumers['test:consumer']).toMatchObject({ mandateHash: gate.mandateHash }); // 本条目绑活体哈希
  });
});

describe('status 五呈各态', () => {
  it('新闸：consent absent / HALT 不在场 / 帽 0 / 链健康 0 笔', async () => {
    const s = await makeGate().status();
    expect(s).toMatchObject({
      consumer: 'test:consumer',
      consent: { state: 'absent' },
      halt: { tripped: false },
      cap: { used: 0, max: 10 },
      ledger: { healthy: true, total: 0 },
    });
    expect(s.mandate).toEqual({ actions: ['push', 'create-pr'], targets: ['o/r'], maxPerDay: 10 });
    expect(s.mandateHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('approve 后 valid（ISO 双呈）', async () => {
    const gate = makeGate();
    await gate.approve();
    const s = await gate.status();
    expect(s.consent.state).toBe('valid');
    expect(s.consent.approvedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(s.consent.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('对拍：dangerTargetMatches vs repoMatchesGlob（词面独立律漂移锁）', () => {
  it('矩阵同值（精确/glob 段级/正则元字符/多段全形）', () => {
    const pairs: readonly [string, string][] = [
      ['o/r', 'o/r'],
      ['o/r', 'p/q'],
      ['o/*', 'o/r'],
      ['o/*', 'o/a'],
      ['o/*', 'x/r'],
      ['o/*', 'o/a/b'], // * 不越段
      ['*/r', 'o/r'],
      ['*/*', 'o/r'],
      ['*/*', 'anything/goes'],
      ['o/.r', 'o/.r'], // 点字面（正则元字符须转义）
      ['o/.r', 'o/Xr'],
      ['o/a+b', 'o/a+b'], // 加号字面
      ['o/r', 'o/r2'],
    ];
    for (const [pattern, target] of pairs) {
      expect(dangerTargetMatches(target, pattern)).toBe(repoMatchesGlob(pattern, target));
    }
  });
});

describe('记账/落盘失败 warn 降级（04 §13「记账失败降级律（全域对称）」四例族——决策已成立后观测位 IO 失败不改回执语义）', () => {
  it('成功尾记账失败：runGuarded 仍返执行结果 + warn 恰一笔（外部写已发生不可折假失败）', async () => {
    const warns: string[] = [];
    const gate = makeGate({ warn: (m) => warns.push(m) });
    await gate.approve();
    // 首笔成功——账本就位（含首建目录 fsync）
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'first');
    // 账本去写位——次笔 execute 成功但 appendRecord IO 失败（EACCES）
    const ledgerPath = join(dir, DANGER_LEDGER_FILE);
    await chmod(ledgerPath, 0o444);
    try {
      await expect(gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'second')).resolves.toBe('second');
      expect(warns.filter((m) => m.includes('allow-succeeded 记账失败'))).toHaveLength(1);
    } finally {
      await chmod(ledgerPath, 0o644); // 还权——afterEach rm 可清
    }
  });

  it('执行失败腿记账失败：原错误直传不被顶替（记账错误不上抛）+ warn 恰一笔', async () => {
    const warns: string[] = [];
    const gate = makeGate({ warn: (m) => warns.push(m) });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'ok');
    const ledgerPath = join(dir, DANGER_LEDGER_FILE);
    await chmod(ledgerPath, 0o444);
    try {
      await expect(
        gate.runGuarded({ action: 'push', target: 'o/r' }, async () => {
          throw new Error('EXEC_BLOWN');
        }),
      ).rejects.toThrow('EXEC_BLOWN');
      expect(warns.filter((m) => m.includes('allow-failed 记账失败'))).toHaveLength(1);
    } finally {
      await chmod(ledgerPath, 0o644);
    }
  });

  it('deny 腿记账失败：拒码照抛不被吞 + warn 恰一笔（177ca03 只锁步 6 两腿——本例补规范明文对称的第三腿）', async () => {
    const warns: string[] = [];
    const gate = makeGate({ warn: (m) => warns.push(m) });
    await gate.approve();
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'first'); // 账本就位（chmod 0444 前提）
    const ledgerPath = join(dir, DANGER_LEDGER_FILE);
    await chmod(ledgerPath, 0o444);
    try {
      // 值域越闭集拒（闸序 4——denyAndThrow 路径）：appendRecord EACCES →
      // catch 降级 warn 后照抛拒码。若有人把 catch 改成吞拒或 rethrow 顶替
      // 拒码，本例即红（04 §13「记账失败降级律」deny 路径同律对称明文）。
      await expectDeny(
        gate.runGuarded({ action: 'comment', target: 'o/r' }, async () => 'x'),
        'DANGER_TARGET_DENIED',
      );
      expect(warns.filter((m) => m.includes('deny 记账失败'))).toHaveLength(1);
    } finally {
      await chmod(ledgerPath, 0o644); // 还权——afterEach rm 可清
    }
  });

  it('HALT latch 落盘失败：DANGER_HALTED 照抛 + warn 恰一笔（观测位尽力而为——拒已成立不受累）', async () => {
    const warns: string[] = [];
    const gate = makeGate({ warn: (m) => warns.push(m) });
    await gate.approve();
    // 账本先就位：appendRecord 追加既有文件只吃文件写位（不吃目录写位）——
    // 隔离出「唯 latch 新建失败」形
    await gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'first');
    await writeFile(join(dir, DANGER_HALT_FILE), '', 'utf8');
    await chmod(dir, 0o555); // 目录去写位——latch tmp 新建 EACCES（writeLatchOnce catch 分支）
    try {
      // 若有人把 catch 改成 rethrow（EACCES 顶掉拒码）或让拒回执受累，本例即红
      await expectDeny(
        gate.runGuarded({ action: 'push', target: 'o/r' }, async () => 'x'),
        'DANGER_HALTED',
      );
      expect(warns.filter((m) => m.includes('latch 落盘失败'))).toHaveLength(1);
      // 拒记账照常追加（账本侧不受目录去写位影响——append 只吃文件写位）
      expect((await readLedger()).at(-1)).toMatchObject({ verdict: 'deny', code: 'DANGER_HALTED' });
    } finally {
      await chmod(dir, 0o755); // 还权——afterEach rm 可清
    }
  });

  it("consumerId 为 '__proto__'：未签发状态零伪坏形告警；签发后能落盘并读回（修前读命中原型报坏形、写改原型落空对象）", async () => {
    const warns: string[] = [];
    const gate = createDangerGate({
      consumerId: '__proto__',
      mandate: { actions: ['push'], targets: ['o/r'], maxPerDay: 5 },
      dataDir: dir,
      warn: (m) => warns.push(m),
    });
    // 先落一个其它 consumer 的 consent 文件——修前读 consumers['__proto__'] 命中 Object.prototype 报「条目坏形」
    await writeFile(
      join(dir, DANGER_CONSENT_FILE),
      JSON.stringify({ consumers: { other: { mandateHash: 'h', approvedAt: 1, expiresAt: 2 } } }),
      'utf8',
    );
    const before = await gate.status();
    expect(before.consent.state).toBe('absent');
    expect(warns).toEqual([]);
    // 签发后须以自有键落盘并可再读回 valid（修前写改原型落盘 {"consumers":{}}）
    const approved = await gate.approve();
    expect(approved.ok).toBe(true);
    const after = await gate.status();
    expect(after.consent.state).toBe('valid');
  });
});
