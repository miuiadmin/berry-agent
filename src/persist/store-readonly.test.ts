/**
 * persist 只读开库面测试（2026-12-11 模型配置对抗审查清偿批——05 §6.6
 * 「只读诊断例外」条款的契约锁）。
 *
 * 锁面：诊断面不得触碰被诊断物——开库全程零写（库文件与密钥字节不变、
 * 不创建缺席密钥、不跑迁移不修权限）；绑定行读面与写开同解；两形不可用
 * （密钥缺席 ∨ WAL 残卷打开失败）返 undefined 由调用方如实呈报。
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CREDENTIALS_MIGRATION } from '../../plugins/credentials/index.js';
import { openStore, openStoreReadonly, Store } from './index.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'berry-store-readonly-test-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** 种子库：写开 + 录一条凭证绑定行 + 关库（checkpoint 收卷） */
function seedStore(): { dbPath: string } {
  const dbPath = join(dir, 'sessions.db');
  const store = openStore({ dbPath, dataDir: dir, migrations: [CREDENTIALS_MIGRATION] });
  store.setCredential('host', 'probe-key', { apiKey: 'sk-readonly-face', meta: { modelProvider: 'faux-ro' } });
  store.close();
  return { dbPath };
}

describe('openStoreReadonly（只读诊断例外——契约锁）', () => {
  it('绑定行读面与写开同解（解密真路）+ 关库零写（库与密钥字节不变）', () => {
    const { dbPath } = seedStore();
    const dbHash = sha256Of(dbPath);
    const keyPath = join(dir, 'secret.key');
    const keyHash = sha256Of(keyPath);
    const warns: string[] = [];
    const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: (m) => warns.push(m) });
    expect(ro).toBeDefined();
    expect(ro!.getCredential('host', 'probe-key')).toMatchObject({ apiKey: 'sk-readonly-face' });
    expect(warns).toEqual([]); // 只读开零告警（无权限修复/迁移噪声）
    ro!.close();
    expect(warns.filter((m) => m.includes('wal_checkpoint'))).toHaveLength(0); // readonly 上 checkpoint 不写（无收卷动作）
    // 零写铁证：库与密钥字节不变
    expect(sha256Of(dbPath)).toBe(dbHash);
    expect(sha256Of(keyPath)).toBe(keyHash);
  });

  it('密钥缺席形：返 undefined 不创建 + 如实 warn（诊断面不得触碰被诊断物）', () => {
    const { dbPath } = seedStore();
    const keyPath = join(dir, 'secret.key');
    rmSync(keyPath);
    const warns: string[] = [];
    const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: (m) => warns.push(m) });
    expect(ro).toBeUndefined();
    expect(existsSync(keyPath)).toBe(false); // 不创建
    expect(warns.join('\n')).toContain('凭证密钥缺席'); // 修前静默 undefined——status「见上方告警」落空
    expect(warns.join('\n')).toContain('自举新钥'); // 缺席形对症指路（开进程自举）
  });

  it('坏长度密钥形：折 undefined + warn（不抛不修——只读面语义）', () => {
    const { dbPath } = seedStore();
    writeFileSync(join(dir, 'secret.key'), Buffer.alloc(8)); // 坏长度
    const warns: string[] = [];
    const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: (m) => warns.push(m) });
    expect(ro).toBeUndefined();
    expect(warns.join('\n')).toContain('凭证密钥坏长度');
    expect(warns.join('\n')).toContain('移除该密钥文件'); // 对症指路（终审 M1——开进程不修复）
    expect(warns.join('\n')).not.toContain('开一次 berry 进程即恢复'); // 合一文案的误导形封死
  });

  it('密钥权限 0644 保持不动（只读读取不 chmod——增量审查 MAJOR 2 清偿）', () => {
    const { dbPath } = seedStore();
    const keyPath = join(dir, 'secret.key');
    chmodSync(keyPath, 0o644); // 外部权限漂移形
    const warns: string[] = [];
    const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: (m) => warns.push(m) });
    expect(ro).toBeDefined(); // 读取不受权限漂移影响（读权限仍在）
    ro!.close();
    expect(modeOf(keyPath)).toBe(0o644); // 不修权限（写开路径才自检修复）
    expect(warns.join('\n')).not.toContain('权限'); // 零修复告警
  });

  it('密钥读取极端错（EACCES 形）折 warn 不抛（冷读 N2——修前穿透顶层 catch 走错文案）', () => {
    const { dbPath } = seedStore();
    const keyPath = join(dir, 'secret.key');
    chmodSync(keyPath, 0o000); // 属主无读——readFileSync EACCES
    try {
      const warns: string[] = [];
      const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: (m) => warns.push(m) });
      expect(ro).toBeUndefined(); // 边界内折 undefined（不抛不降级写开）
      expect(warns.join('\n')).toContain('只读读取失败');
    } finally {
      chmodSync(keyPath, 0o600); // 复原防 rmSync 受阻
    }
  });

  it('headVersion 记实际库版本（不冒用基线 1——增量审查 MINOR 5 清偿）', () => {
    const { dbPath } = seedStore(); // CREDENTIALS_MIGRATION v7 建链
    const ro = openStoreReadonly({ dbPath, dataDir: dir, warn: () => {} });
    expect(ro).toBeDefined();
    expect((ro as unknown as { headVersion: number }).headVersion).toBe(7);
    ro!.close();
  });

  it('库文件缺席形：只读打开失败返 undefined + warn 指路（不抛不降级）', () => {
    seedStore(); // 先在场化密钥（缺席密钥形另有专测）
    const warns: string[] = [];
    const ro = openStoreReadonly({ dbPath: join(dir, 'no-such.db'), dataDir: dir, warn: (m) => warns.push(m) });
    expect(ro).toBeUndefined();
    expect(warns.join('\n')).toContain('只读打开失败');
  });

  it('写开路径零变化（对照锁：openStore 仍走完整自举——权限/秘钥面不受本批影响）', () => {
    const dbPath = join(dir, 'write-open.db');
    const store = openStore({ dbPath, dataDir: dir, migrations: [CREDENTIALS_MIGRATION] });
    expect(store).toBeInstanceOf(Store);
    store.close();
    expect(existsSync(join(dir, 'secret.key'))).toBe(true); // 写开自举密钥（既有语义）
  });
});

/** 文件权限位读取 */
function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

/** 文件内容哈希（零写铁证断言位） */
function sha256Of(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
