/**
 * 增量捕获回归锁——锁 (1)–(4)、(8)、(11)–(15)（05 §5.3 2026-12-08 批注）：
 *   - (1) 零变更复用（源读 0 + blob 内容读 0 + 与全量读逐条相等）
 *   - (2) 变更五形（改一字节 / 改权限位 / 新增 / 删除 / 改名：仅受影响条目重读）
 *   - (3) 无基三形（首拍 / 最新件无 stamp / 清单唯一坏件）+ 严格读法（不回落旧带 stamp 件）+ 对照锁
 *   - (4) 基条目 blob 缺席 → 仅该条目重读重写
 *   - (8) 基保护（捕获窗内满帽 prune 不删基 + 抛错路 finally 不漏持）
 *   - (11) 白名单外卷 / 卷判定抛错 → 全量重读
 *   - (12) 竞态窗（> 2000ms 复用、== 2000ms 重读、utimes 回设旧 mtime 但 ctime 落窗内重读、未来戳重读、基准为基 capturedAt）
 *   - (13) 基缓存（落册刷新、命中零 listManifests、外部删/损回落重取、逐出帽 32）
 *   - (14)(a)(c) 多 dev 分组与单拍按 dev 去重 + macOS 真 /sbin/mount 实证零变更复用
 *   - (15)(a)(b) inflight 守恒（他路 writeBlob 不被增量复用误减 + 同拍同 hash 多重数组精确归零）
 */
import {
  access,
  chmod,
  constants as fsConstants,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCapture } from './capture.js';
import { parseStamp } from './stamp.js';
import { contentHash, openCheckpointStore, type CheckpointStore, type CheckpointStoreIo } from './store.js';
import {
  CHECKPOINT_BASE_CACHE_CAP,
  CHECKPOINT_RACE_WINDOW_MS,
  CHECKPOINT_RETENTION_PER_WORKSPACE,
  type CheckpointFileEntry,
} from './types.js';
import type { VolumeJudge } from './volume.js';
import { readWorkspaceFile, walkWorkspaceFiles, type WalkedFile } from './walk.js';

let dataDir: string;
let ws: string;
const extraDirs: string[] = [];

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'berry-ckpt-inc-data-'));
  ws = await mkdtemp(join(tmpdir(), 'berry-ckpt-inc-ws-'));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(ws, { recursive: true, force: true });
  while (extraDirs.length > 0) {
    const d = extraDirs.pop()!;
    await rm(d, { recursive: true, force: true });
  }
});

/** 建工作区文件（自动建父目录） */
async function put(rel: string, content: string, root: string = ws): Promise<string> {
  const abs = join(root, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, content, 'utf8');
  return abs;
}

/** 创建带 blob 读写计数的真实快照仓 */
function openCountedStore(dir: string = dataDir) {
  let blobReads = 0;
  let blobProbes = 0;
  const io: CheckpointStoreIo = {
    readBlobFile: async (absPath) => {
      blobReads += 1;
      return readFile(absPath);
    },
    probeBlobFile: async (absPath) => {
      blobProbes += 1;
      await access(absPath, fsConstants.R_OK);
    },
  };
  const store = openCheckpointStore(dir, { io });
  return {
    store,
    get blobReads() {
      return blobReads;
    },
    get blobProbes() {
      return blobProbes;
    },
    resetCounts() {
      blobReads = 0;
      blobProbes = 0;
    },
  };
}

/** 构造在真 readWorkspaceFile 外记数与记路径的读面 */
function countedReader(root: string = ws) {
  const readPaths: string[] = [];
  const fn = async (absPath: string): Promise<Buffer> => {
    const rel = absPath.startsWith(`${root}/`) ? absPath.slice(root.length + 1) : absPath;
    readPaths.push(rel);
    return readWorkspaceFile(absPath);
  };
  return {
    fn,
    readPaths,
    reset() {
      readPaths.length = 0;
    },
  };
}

/** 单调递增且领先真实时钟 10s 的夹具时钟（确保常规用例离开 2s 竞态窗） */
function makeFutureClock() {
  let seq = 0;
  return () => Date.now() + 10_000 + (seq += 10);
}

/** 全量对照拍（另开独立空仓全量读取当前工作区，提取可比字段） */
async function fullCaptureProjection(
  root: string,
): Promise<Array<Pick<CheckpointFileEntry, 'path' | 'hash' | 'bytes' | 'mode'>>> {
  const refDir = await mkdtemp(join(tmpdir(), 'berry-ckpt-ref-'));
  extraDirs.push(refDir);
  const refStore = openCheckpointStore(refDir);
  const m = await createCapture(refStore, { now: makeFutureClock(), newId: () => 'ref-1' })({
    sessionId: 'ref',
    boundarySeq: 0,
    workspaceRoot: root,
    trigger: 'mutation',
  });
  return projectEntries(m.files);
}

/** 提取 manifest 条目对比字段（path / hash / bytes / mode） */
function projectEntries(files: readonly CheckpointFileEntry[]) {
  return files.map(({ path, hash, bytes, mode }) => ({ path, hash, bytes, mode }));
}

/** 恒可信卷判定（独立于宿主磁盘类型的逻辑用例夹具） */
/** 手控门闸（构造确定性并发交错窗） */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const trustedVolume: VolumeJudge = { eligible: async () => true };

describe('增量捕获：复用与变更（锁 1–2）', () => {
  it('锁 (1)：零变更复用——第二拍源文件读次数为 0、blob 内容读次数为 0，与全量读逐条相等', async () => {
    await put('a.txt', 'alpha');
    await put('sub/b.txt', 'beta-content');
    const sh = await put('run.sh', '#!/bin/sh\necho ok\n');
    if (process.platform !== 'win32') await chmod(sh, 0o755);

    const counted = openCountedStore();
    const reader = countedReader();
    let idSeq = 0;
    const cap = createCapture(counted.store, {
      now: makeFutureClock(),
      newId: () => `inc-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: trustedVolume,
    });

    // 首拍：全量读
    const m1 = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toHaveLength(3);
    expect(m1.files.every((f) => typeof f.stamp === 'string')).toBe(true);

    // 二拍：零变更——源文件零读、blob 零内容读
    reader.reset();
    counted.resetCounts();
    const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual([]);
    expect(counted.blobReads).toBe(0);
    expect(m2.files.every((f) => typeof f.stamp === 'string')).toBe(true);
    expect(projectEntries(m2.files)).toEqual(await fullCaptureProjection(ws));
  });

  it('锁 (2)：五种变更形（改一字节 / 改权限位 / 新增 / 删除 / 改名）仅受影响条目重读，manifest 与全量读逐条相等', async () => {
    await put('stable.txt', 'unchanged');
    await put('mod.txt', 'hello');
    await put('perm.sh', 'echo 1');
    await put('del.txt', 'to-delete');
    await put('old.txt', 'to-rename');

    const counted = openCountedStore();
    const reader = countedReader();
    let idSeq = 0;
    const cap = createCapture(counted.store, {
      now: makeFutureClock(),
      newId: () => `mut-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: trustedVolume,
    });

    await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });

    // ① 改一字节（等长）
    await put('mod.txt', 'hell!');
    reader.reset();
    const mByte = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['mod.txt']);
    expect(projectEntries(mByte.files)).toEqual(await fullCaptureProjection(ws));

    // ② 改权限位（POSIX 平台 ctime 更新触发重读，mode 更新）
    if (process.platform !== 'win32') {
      await chmod(join(ws, 'perm.sh'), 0o755);
      reader.reset();
      const mPerm = await cap({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths).toEqual(['perm.sh']);
      expect(mPerm.files.find((f) => f.path === 'perm.sh')?.mode).toBe(0o755);
      expect(projectEntries(mPerm.files)).toEqual(await fullCaptureProjection(ws));
    }

    // ③ 新增
    await put('added.txt', 'brand-new');
    reader.reset();
    const mAdd = await cap({ sessionId: 's1', boundarySeq: 4, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['added.txt']);
    expect(projectEntries(mAdd.files)).toEqual(await fullCaptureProjection(ws));

    // ④ 删除
    await rm(join(ws, 'del.txt'));
    reader.reset();
    const mDel = await cap({ sessionId: 's1', boundarySeq: 5, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual([]);
    expect(mDel.files.some((f) => f.path === 'del.txt')).toBe(false);
    expect(projectEntries(mDel.files)).toEqual(await fullCaptureProjection(ws));

    // ⑤ 改名
    await rename(join(ws, 'old.txt'), join(ws, 'new.txt'));
    reader.reset();
    const mRen = await cap({ sessionId: 's1', boundarySeq: 6, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['new.txt']);
    expect(mRen.files.some((f) => f.path === 'old.txt')).toBe(false);
    expect(mRen.files.some((f) => f.path === 'new.txt')).toBe(true);
    expect(projectEntries(mRen.files)).toEqual(await fullCaptureProjection(ws));
  });
});

describe('无基三形、严格读法与 blob 缺席（锁 3–4）', () => {
  it('锁 (3)：首拍 / 最新件无 stamp / 清单唯一坏件 → 全量读且产物带 stamp', async () => {
    await put('a.txt', 'aaa');
    await put('b.txt', 'bbb');

    // 形 1：首拍（空仓）
    {
      const d = await mkdtemp(join(tmpdir(), 'berry-ckpt-nobase1-'));
      extraDirs.push(d);
      const s = openCheckpointStore(d);
      const reader = countedReader();
      const m = await createCapture(s, {
        now: makeFutureClock(),
        newId: () => 'first',
        readFile: reader.fn,
        volume: trustedVolume,
      })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
      expect(m.files.every((f) => typeof f.stamp === 'string')).toBe(true);
    }

    // 形 2：最新件无 stamp（升级后首拍）
    {
      const d = await mkdtemp(join(tmpdir(), 'berry-ckpt-nobase2-'));
      extraDirs.push(d);
      const s = openCheckpointStore(d);
      const hashA = contentHash(Buffer.from('aaa'));
      await s.writeBlob(hashA, Buffer.from('aaa'));
      await s.saveManifest({
        id: 'legacy-latest',
        sessionId: 's1',
        boundarySeq: 0,
        workspaceRoot: ws,
        capturedAt: Date.now() + 5_000,
        trigger: 'mutation',
        files: [{ path: 'a.txt', hash: hashA, bytes: 3 }],
      });
      const reader = countedReader();
      const m = await createCapture(s, {
        now: makeFutureClock(),
        newId: () => 'after-legacy',
        readFile: reader.fn,
        volume: trustedVolume,
      })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
      expect(m.files.every((f) => typeof f.stamp === 'string')).toBe(true);
    }

    // 形 3：清单内唯一一份为坏件
    {
      const d = await mkdtemp(join(tmpdir(), 'berry-ckpt-nobase3-'));
      extraDirs.push(d);
      const s = openCheckpointStore(d, { warn: () => undefined });
      await mkdir(join(s.baseDir, 'manifests'), { recursive: true });
      await writeFile(join(s.baseDir, 'manifests', 'only-corrupt-lock3.json'), '{broken', 'utf8');
      const reader = countedReader();
      const m = await createCapture(s, {
        now: makeFutureClock(),
        newId: () => 'after-corrupt',
        readFile: reader.fn,
        volume: trustedVolume,
      })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
      expect(m.files.every((f) => typeof f.stamp === 'string')).toBe(true);
    }
  });

  it('锁 (3) 严格读法：最新件无 stamp + 更早件带 stamp → 不回落、全量读；对照：另有次新好件配坏件仍增量', async () => {
    await put('a.txt', 'aaa');
    await put('b.txt', 'bbb');

    // 严格读法：先拍一份带 stamp 的旧件，再写入一份更新的无 stamp 旧形件（模拟降级后再升级）
    const d1 = await mkdtemp(join(tmpdir(), 'berry-ckpt-strict-'));
    extraDirs.push(d1);
    const s1 = openCheckpointStore(d1);
    const first = await createCapture(s1, {
      now: () => Date.now() + 10_000,
      newId: () => 'stamped-older',
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    // 写入更新的无 stamp manifest（捕获时刻更晚）
    await s1.saveManifest({
      id: 'legacy-newer',
      sessionId: 's1',
      boundarySeq: 2,
      workspaceRoot: ws,
      capturedAt: first.capturedAt + 1_000,
      trigger: 'mutation',
      files: first.files.map(({ path, hash, bytes, mode }) => ({
        path,
        hash,
        bytes,
        ...(mode !== undefined ? { mode } : {}),
      })),
    });
    // 用新 store 实例排除基缓存命中旧件——必须走 listManifests 看到最新件无 stamp → 全量读（严禁回落到 stamped-older）
    const s1Fresh = openCheckpointStore(d1);
    const readerStrict = countedReader();
    const mStrict = await createCapture(s1Fresh, {
      now: () => first.capturedAt + 5_000,
      newId: () => 'after-strict',
      readFile: readerStrict.fn,
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' });
    expect(readerStrict.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
    expect(mStrict.files.every((f) => typeof f.stamp === 'string')).toBe(true);

    // 对照锁：清单里有一个坏件 + 一份带 stamp 的好件 → listManifests 隔离坏件，以好件为基走增量复用
    const d2 = await mkdtemp(join(tmpdir(), 'berry-ckpt-corrupt-plus-good-'));
    extraDirs.push(d2);
    const s2 = openCheckpointStore(d2, { warn: () => undefined });
    const good = await createCapture(s2, {
      now: () => Date.now() + 10_000,
      newId: () => 'good-base',
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    await writeFile(join(s2.baseDir, 'manifests', 'corrupt-sidecar-lock3.json'), '{not-json', 'utf8');
    const s2Fresh = openCheckpointStore(d2, { warn: () => undefined });
    const readerCtrl = countedReader();
    await createCapture(s2Fresh, {
      now: () => good.capturedAt + 5_000,
      newId: () => 'inc-over-corrupt',
      readFile: readerCtrl.fn,
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(readerCtrl.readPaths).toEqual([]);
  });

  it('锁 (4)：基条目 blob 缺席（手工删 blob）→ 仅该条目重读重写、其余条目复用', async () => {
    await put('missing-blob.txt', 'need-rewrite');
    await put('intact.txt', 'still-there');
    const store = openCheckpointStore(dataDir);
    const reader = countedReader();
    let idSeq = 0;
    const cap = createCapture(store, {
      now: makeFutureClock(),
      newId: () => `blobmiss-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: trustedVolume,
    });

    const m1 = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const missingHash = m1.files.find((f) => f.path === 'missing-blob.txt')!.hash;
    await store.deleteBlob(missingHash);
    expect(await store.blobExists(missingHash)).toBe(false);

    reader.reset();
    const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['missing-blob.txt']);
    expect(m2.files.find((f) => f.path === 'missing-blob.txt')!.hash).toBe(missingHash);
    expect((await store.readBlob(missingHash)).toString('utf8')).toBe('need-rewrite');
  });
});

describe('基保护（锁 8）', () => {
  it('锁 (8)：捕获窗内新出满帽 manifest + prune 不淘汰基；捕获落册后与抛错路均释放不漏持', async () => {
    await put('changed.txt', 'v1');
    await put('reused.txt', 'base-only-secret');
    const store = openCheckpointStore(dataDir);
    let clock = Date.now() + 10_000;
    let idSeq = 0;

    // 拍基 m1
    const baseCap = createCapture(store, {
      now: () => (clock += 100),
      newId: () => `prot-${(idSeq += 1)}`,
      volume: trustedVolume,
    });
    const m1 = await baseCap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const reusedHash = m1.files.find((f) => f.path === 'reused.txt')!.hash;

    // 改 changed.txt 使第 2 拍必进 readFile，并在读文件窗内注入满帽新 manifest + prune
    await put('changed.txt', 'v2');
    let injectedPrune = false;
    let baseAliveDuringWindow = false;
    // m2 的 capturedAt 领先 m1 足够空间，使窗内注入的 10 份 flood 严格介于 m1 与 m2 之间
    // （把 m1 挤出前 10 触发淘汰判定，同时不把更新的 m2 挤出保留帽）
    const m2CapturedAt = m1.capturedAt + 1_000;
    const capDuringPrune = createCapture(store, {
      now: () => m2CapturedAt,
      newId: () => `prot-${(idSeq += 1)}`,
      volume: trustedVolume,
      readFile: async (absPath) => {
        if (!injectedPrune) {
          injectedPrune = true;
          // 同工作区写满保留帽份新 manifest（全不包含 reusedHash），令 m1 滑到第 11 位
          for (let i = 0; i < CHECKPOINT_RETENTION_PER_WORKSPACE; i += 1) {
            await store.saveManifest({
              id: `flood-${i}`,
              sessionId: 'other',
              boundarySeq: i,
              workspaceRoot: ws,
              capturedAt: m1.capturedAt + 10 + i * 10,
              trigger: 'mutation',
              files: [],
            });
          }
          await store.prune();
          // 捕获窗内基受 protect 豁免：m1 与其独占 blob 皆须幸存
          await store.loadManifest(m1.id);
          baseAliveDuringWindow = await store.blobExists(reusedHash);
        }
        return readWorkspaceFile(absPath);
      },
    });
    const m2 = await capDuringPrune({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(injectedPrune).toBe(true);
    expect(baseAliveDuringWindow).toBe(true);
    // m2 复用了 reused.txt 且其 blob 完好可读
    expect((await store.readBlob(reusedHash)).toString('utf8')).toBe('base-only-secret');
    expect(m2.files.find((f) => f.path === 'reused.txt')!.hash).toBe(reusedHash);
    // 捕获成功落册后先 release 再 prune：m1 已出前 10 位，被尾部 prune 正常淘汰（无保护泄漏）
    await expect(store.loadManifest(m1.id)).rejects.toMatchObject({ code: 'CHECKPOINT_NOT_FOUND' });

    // 抛错路同样不漏持：m2 现在是基，下一拍在 readFile 抛错，随后满帽 + prune 必须能淘汰 m2
    await put('changed.txt', 'v3');
    clock = m2CapturedAt + 1_000;
    const failingCap = createCapture(store, {
      now: () => (clock += 100),
      newId: () => `prot-fail-${(idSeq += 1)}`,
      volume: trustedVolume,
      readFile: async () => {
        throw new Error('模拟读盘故障');
      },
    });
    await expect(
      failingCap({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' }),
    ).rejects.toThrow('模拟读盘故障');
    // 若 finally 漏 release(m2.id)，下面满帽 + prune 无法淘汰 m2
    for (let i = 0; i < CHECKPOINT_RETENTION_PER_WORKSPACE; i += 1) {
      await store.saveManifest({
        id: `flood-after-fail-${i}`,
        sessionId: 'other',
        boundarySeq: 100 + i,
        workspaceRoot: ws,
        capturedAt: (clock += 10),
        trigger: 'mutation',
        files: [],
      });
    }
    await store.prune();
    await expect(store.loadManifest(m2.id)).rejects.toMatchObject({ code: 'CHECKPOINT_NOT_FOUND' });
  });

  it('锁 (8) 取基线性化序：缓存命中与未命中两路皆「同步 protect(id)」紧接「loadManifest(id)」复核（两者之间不得有 await）', async () => {
    await put('a.txt', 'order-pin');
    const rawStore = openCheckpointStore(dataDir);
    const ops: string[] = [];
    const tracked: CheckpointStore = {
      ...rawStore,
      protect: (id) => {
        ops.push(`protect:${id}`);
        rawStore.protect(id);
      },
      release: (id) => {
        ops.push(`release:${id}`);
        rawStore.release(id);
      },
      loadManifest: async (id) => {
        ops.push(`load:${id}`);
        return rawStore.loadManifest(id);
      },
      saveManifest: async (manifest, writtenHashes) => {
        ops.push(`save:${manifest.id}`);
        return rawStore.saveManifest(manifest, writtenHashes);
      },
    };
    let idSeq = 0;
    const cap = createCapture(tracked, {
      now: makeFutureClock(),
      newId: () => `ord-${(idSeq += 1)}`,
      volume: trustedVolume,
    });

    // 未命中路（首拍无基不取；二拍清单读出 ord-1 后须 protect → load 复核）
    await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    ops.length = 0;
    await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    const beforeSave = () => {
      const idx = ops.findIndex((o) => o.startsWith('save:'));
      return idx === -1 ? [...ops] : ops.slice(0, idx);
    };
    // 二拍：此时基缓存已指向 ord-1（落册即刷新）→ 命中路：恰 protect → load
    expect(beforeSave()).toEqual(['protect:ord-1', 'load:ord-1']);
    const saveIdx = ops.findIndex((o) => o.startsWith('save:'));
    expect(ops.slice(saveIdx, saveIdx + 2)).toEqual(['save:ord-2', 'release:ord-1']);

    // 未命中路：另起 store 实例（空基缓存）→ 清单读（内部逐件 load）后紧接 protect → load
    const rawStore2 = openCheckpointStore(dataDir);
    const ops2: string[] = [];
    const tracked2: CheckpointStore = {
      ...rawStore2,
      protect: (id) => {
        ops2.push(`protect:${id}`);
        rawStore2.protect(id);
      },
      loadManifest: async (id) => {
        ops2.push(`load:${id}`);
        return rawStore2.loadManifest(id);
      },
      saveManifest: async (manifest, writtenHashes) => {
        ops2.push(`save:${manifest.id}`);
        return rawStore2.saveManifest(manifest, writtenHashes);
      },
    };
    const cap2 = createCapture(tracked2, {
      now: makeFutureClock(),
      newId: () => 'ord-miss',
      volume: trustedVolume,
    });
    await cap2({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' });
    const idx2 = ops2.findIndex((o) => o.startsWith('save:'));
    expect(ops2.slice(idx2 - 2, idx2)).toEqual(['protect:ord-2', 'load:ord-2']);
  });

  it('锁 (8) 并发 3A（甲路 F1 / 乙路 N1）：未命中基缓存 listManifests await 边内并发 prune 删基与独占 blob → 复核在册失败走全量读，不产悬空引用', async () => {
    await put('secret.txt', 'solo-secret-3a');
    // 种子实例拍基（liveStore 的基缓存为空——随后的捕获必走未命中 listManifests 分支）
    const seedStore = openCheckpointStore(dataDir);
    let clock = Date.now() + 10_000;
    const m1 = await createCapture(seedStore, {
      now: () => (clock += 100),
      newId: () => 'c3a-m1',
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const soloHash = m1.files[0]!.hash;

    // 模拟进程重启后的单 store 实例（baseCache 为空 → 必走 listManifests 未命中分支）
    const liveStore = openCheckpointStore(dataDir, { warn: () => undefined });
    const reachedDeleteBlob = deferred();
    const releaseDeleteBlob = deferred();
    const reachedChain = deferred();
    let pruneDone: Promise<unknown> = Promise.resolve();

    const origList = liveStore.listManifests.bind(liveStore);
    const origDeleteBlob = liveStore.deleteBlob.bind(liveStore);
    const origWriteBlob = liveStore.writeBlob.bind(liveStore);
    const origSave = liveStore.saveManifest.bind(liveStore);
    let intercepted = false;

    liveStore.listManifests = async () => {
      const rows = await origList();
      if (!intercepted) {
        intercepted = true;
        // listManifests 已读出 [m1]（尚未返回给 capture、尚未 protect）→ 此时他路
        // 写满帽新件（capturedAt 介于 m1 与 m2 之间，把 m1 挤到第 11 位、m2 仍居首位）
        // 并跑 prune：段一删 m1，段二挂在删 soloHash 之前
        for (let k = 0; k < CHECKPOINT_RETENTION_PER_WORKSPACE; k += 1) {
          await origSave({
            id: `c3a-flood-${k}`,
            sessionId: 'other',
            boundarySeq: 10 + k,
            workspaceRoot: ws,
            capturedAt: m1.capturedAt + 10 + k * 10,
            trigger: 'mutation',
            files: [],
          });
        }
        pruneDone = liveStore.prune();
        await reachedDeleteBlob.promise;
      }
      return rows;
    };
    liveStore.deleteBlob = async (hash) => {
      if (hash === soloHash) {
        reachedDeleteBlob.resolve();
        await releaseDeleteBlob.promise;
      }
      return origDeleteBlob(hash);
    };
    liveStore.writeBlob = async (hash, content) => {
      reachedChain.resolve();
      return origWriteBlob(hash, content);
    };
    liveStore.saveManifest = async (manifest, writtenHashes) => {
      reachedChain.resolve();
      return origSave(manifest, writtenHashes);
    };

    const reader = countedReader();
    const capPromise = createCapture(liveStore, {
      now: () => (clock += 500),
      newId: () => 'c3a-m2',
      volume: trustedVolume,
      readFile: reader.fn,
    })({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });

    await reachedChain.promise;
    releaseDeleteBlob.resolve();
    const [m2] = await Promise.all([capPromise, pruneDone]);

    // 修后：未命中分支同样先 protect 再 loadManifest 复核——m1 已被段一删去即 NOT_FOUND，走全量读
    expect(reader.readPaths).toEqual(['secret.txt']);
    // 不变量：新落册 manifest 在册且其引用的 blob 必在场可读（修前红：blobExists 放行复用后被删 → 悬空）
    await expect(liveStore.loadManifest(m2.id)).resolves.toMatchObject({ id: m2.id });
    expect(m2.files[0]!.hash).toBe(soloHash);
    expect(await liveStore.blobExists(soloHash)).toBe(true);
    expect((await liveStore.readBlob(soloHash)).toString('utf8')).toBe('solo-secret-3a');
  });

  it('锁 (8) 并发 3B（甲路 F2 / 乙路 N1）：prune 段一 deleteManifest await 边内并发缓存命中取基——栅栏阻读在删件，不产悬空引用', async () => {
    await put('secret.txt', 'solo-secret-3b');
    const liveStore = openCheckpointStore(dataDir, { warn: () => undefined });
    let clock = Date.now() + 10_000;
    let idSeq = 0;
    const cap = createCapture(liveStore, {
      now: () => (clock += 100),
      newId: () => `c3b-m${(idSeq += 1)}`,
      volume: trustedVolume,
    });
    // ① 拍基 m1（liveStore 基缓存[ws] = c3b-m1）
    const m1 = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const soloHash = m1.files[0]!.hash;
    // ② 满帽新件把 m1 挤到第 11 位（缓存滞后窗——基缓存仍指向 m1）
    for (let k = 0; k < CHECKPOINT_RETENTION_PER_WORKSPACE; k += 1) {
      await liveStore.saveManifest({
        id: `c3b-flood-${k}`,
        sessionId: 'other',
        boundarySeq: 50 + k,
        workspaceRoot: ws,
        capturedAt: (clock += 10),
        trigger: 'mutation',
        files: [],
      });
    }

    // ③ 钉交错：prune 段一已过豁免检查、进入 deleteManifest(m1.id)（unlink 未落地）时
    //    发起缓存命中的并发 capture，待其走到首个入链调用（saveManifest 或 writeBlob）再放行 unlink
    const reachedChain = deferred();
    const origDeleteManifest = liveStore.deleteManifest.bind(liveStore);
    const origWriteBlob = liveStore.writeBlob.bind(liveStore);
    const origSave = liveStore.saveManifest.bind(liveStore);
    let capPromise: ReturnType<typeof cap> | undefined;
    let armed = true;
    liveStore.deleteManifest = async (id) => {
      if (id === m1.id && armed) {
        armed = false;
        capPromise = cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
        await reachedChain.promise;
      }
      return origDeleteManifest(id);
    };
    liveStore.writeBlob = async (hash, content) => {
      reachedChain.resolve();
      return origWriteBlob(hash, content);
    };
    liveStore.saveManifest = async (manifest, writtenHashes) => {
      reachedChain.resolve();
      return origSave(manifest, writtenHashes);
    };

    const firstPrune = liveStore.prune();
    await reachedChain.promise;
    await firstPrune;
    const m2 = await capPromise!;

    // 不变量：新落册 manifest 引用的 blob 必在场可读（修前红：unlink 前读出僵尸基跳过 writeBlob → 段二删 blob）
    expect(m2.files[0]!.hash).toBe(soloHash);
    expect(await liveStore.blobExists(soloHash)).toBe(true);
    expect((await liveStore.readBlob(soloHash)).toString('utf8')).toBe('solo-secret-3b');
    expect((await liveStore.listManifests()).map((m) => m.id)).not.toContain(m1.id);
  });

  it('锁 (8) 并发 3C（双轮连续 prune）：仅修段二 restoreHolders 复查无法阻挡二轮 prune 删僵尸基 blob，须靠 deletingManifests 栅栏彻底封闭', async () => {
    await put('a-keep.txt', 'solo-secret-3c');
    await put('b-edit.txt', 'v1');
    const liveStore = openCheckpointStore(dataDir, { warn: () => undefined });
    let clock = Date.now() + 10_000;
    let idSeq = 0;

    // ① 拍基 m1（写入基缓存[ws] = c3c-m1）
    const m1 = await createCapture(liveStore, {
      now: () => (clock += 100),
      newId: () => `c3c-m${(idSeq += 1)}`,
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const soloHash = m1.files.find((f) => f.path === 'a-keep.txt')!.hash;

    // ② 修改 b-edit.txt 使第二拍必进 b-edit.txt 的 readFile（a-keep.txt 按字典序先遍历）
    await put('b-edit.txt', 'v2-changed');
    for (let k = 0; k < CHECKPOINT_RETENTION_PER_WORKSPACE; k += 1) {
      await liveStore.saveManifest({
        id: `c3c-flood-${k}`,
        sessionId: 'other',
        boundarySeq: 80 + k,
        workspaceRoot: ws,
        capturedAt: (clock += 10),
        trigger: 'mutation',
        files: [],
      });
    }

    // ③ 钉交错：首轮 prune 在 deleteManifest(m1) 挂起时发起缓存命中 capture：
    //    - 无栅栏（僵尸基）：a-keep.txt 复用跳 writeBlob → 进 b-edit.txt readFile 触发 readyForUnlink
    //      并挂起 → 首轮 prune unlink m1 → 二轮 prune 扫不到 m1 删 soloHash → 落册悬空
    //    - 有栅栏（修后）：loadManifest(m1) 同步 NOT_FOUND → 全量读 a-keep.txt 进 writeBlob 触发
    //      readyForUnlink（排在首轮 prune 后、二轮 prune 前重写并登记 inflight）→ 双轮 prune 后完好
    const readyForUnlink = deferred();
    const releaseEditRead = deferred();
    const origDeleteManifest = liveStore.deleteManifest.bind(liveStore);
    const origWriteBlob = liveStore.writeBlob.bind(liveStore);
    const reader = countedReader();
    let capPromise: Promise<Awaited<ReturnType<ReturnType<typeof createCapture>>>> | undefined;
    let armed = true;

    const cap = createCapture(liveStore, {
      now: () => (clock += 500),
      newId: () => `c3c-m${(idSeq += 1)}`,
      volume: trustedVolume,
      readFile: async (absPath) => {
        if (absPath.endsWith('b-edit.txt')) {
          readyForUnlink.resolve();
          await releaseEditRead.promise;
        }
        return reader.fn(absPath);
      },
    });

    liveStore.writeBlob = async (hash, content) => {
      readyForUnlink.resolve();
      return origWriteBlob(hash, content);
    };
    liveStore.deleteManifest = async (id) => {
      if (id === m1.id && armed) {
        armed = false;
        capPromise = cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
        await readyForUnlink.promise;
      }
      return origDeleteManifest(id);
    };

    const firstPrune = liveStore.prune();
    await readyForUnlink.promise;
    await firstPrune;
    // 首轮 prune 已把 m1.json unlink；若无 deletingManifests 栅栏，二轮 prune 扫不到 m1 会物理删 soloHash
    await liveStore.prune();
    releaseEditRead.resolve();
    const m2 = await capPromise!;

    // 栅栏生效：m1 在删即 NOT_FOUND → 回落无基全量读（a-keep.txt 亦重读入 inflight），双轮 prune 后完好
    expect(await liveStore.blobExists(soloHash)).toBe(true);
    expect((await liveStore.readBlob(soloHash)).toString('utf8')).toBe('solo-secret-3c');
    expect(reader.readPaths.sort()).toEqual(['a-keep.txt', 'b-edit.txt']);
    expect(m2.files.find((f) => f.path === 'a-keep.txt')!.hash).toBe(soloHash);
  });
});

describe('两道防线：卷白名单与竞态窗（锁 11–12）', () => {
  it('锁 (11)：白名单外卷与卷判定抛错 → 全量重读，产物照常带 stamp', async () => {
    await put('a.txt', 'alpha');
    await put('b.txt', 'beta');
    const store = openCheckpointStore(dataDir);
    const reader = countedReader();
    let idSeq = 0;

    // 先以可信卷拍基
    await createCapture(store, {
      now: makeFutureClock(),
      newId: () => `vol-${(idSeq += 1)}`,
      volume: trustedVolume,
    })({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });

    // 白名单外卷（返回 false）→ 全量重读
    reader.reset();
    const mUntrusted = await createCapture(store, {
      now: makeFutureClock(),
      newId: () => `vol-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: { eligible: async () => false },
    })({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
    expect(mUntrusted.files.every((f) => typeof f.stamp === 'string')).toBe(true);

    // 卷判定抛错 → 不抛、全量重读
    reader.reset();
    const mThrow = await createCapture(store, {
      now: makeFutureClock(),
      newId: () => `vol-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: {
        eligible: async () => {
          throw new Error('statfs exploded');
        },
      },
    })({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths.sort()).toEqual(['a.txt', 'b.txt']);
    expect(mThrow.files.every((f) => typeof f.stamp === 'string')).toBe(true);
  });

  it('锁 (12)：竞态窗——严格大于 2000ms 复用；恰等于 2000ms、utimes 回设旧 mtime 但 ctime 落窗内、未来戳全重读；基准为基 capturedAt', async () => {
    const fileAbs = await put('race.txt', 'real-new-content');
    const realHash = contentHash(Buffer.from('real-new-content'));
    const staleContent = Buffer.from('stale-base-content');
    const staleHash = contentHash(staleContent);

    /** 用当前文件的真 stamp + 故意写旧 hash 构造基 manifest，跑一拍并返回源读次数与最终 hash */
    async function probeWithBaseCapturedAt(baseCapturedAt: number, nextCapturedAt: number) {
      const d = await mkdtemp(join(tmpdir(), 'berry-ckpt-race-'));
      extraDirs.push(d);
      const s = openCheckpointStore(d);
      await s.writeBlob(staleHash, staleContent);
      const walked = await walkWorkspaceFiles(ws);
      const wf = walked.find((f) => f.path === 'race.txt')!;
      await s.saveManifest({
        id: 'base-race',
        sessionId: 's1',
        boundarySeq: 1,
        workspaceRoot: ws,
        capturedAt: baseCapturedAt,
        trigger: 'mutation',
        files: [{ path: wf.path, hash: staleHash, bytes: wf.bytes, mode: wf.mode, stamp: wf.stamp }],
      });
      const reader = countedReader();
      const next = await createCapture(s, {
        now: () => nextCapturedAt,
        newId: () => 'next-race',
        readFile: reader.fn,
        volume: trustedVolume,
      })({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
      return { reads: reader.readPaths.length, hash: next.files[0]!.hash, parsed: parseStamp(wf.stamp!)! };
    }

    // 读当前文件真实 stamp 坐标
    const initWalk = (await walkWorkspaceFiles(ws))[0]!;
    const initStamp = parseStamp(initWalk.stamp!)!;
    const maxTs = Math.max(initStamp.mtimeMs, initStamp.ctimeMs);

    // ① 严格早于 base.capturedAt - 2000ms（差值 2001ms）→ 复用（零读，保留基 staleHash）
    const rReuse = await probeWithBaseCapturedAt(maxTs + CHECKPOINT_RACE_WINDOW_MS + 1, maxTs + 60_000);
    expect(rReuse.reads).toBe(0);
    expect(rReuse.hash).toBe(staleHash);

    // ② 恰等于 base.capturedAt - 2000ms（差值 2000ms）→ 重读（等号边界保守重读，得真实 hash）
    const rExact = await probeWithBaseCapturedAt(maxTs + CHECKPOINT_RACE_WINDOW_MS, maxTs + 60_000);
    expect(rExact.reads).toBe(1);
    expect(rExact.hash).toBe(realHash);

    // ③ 基准须为 base.capturedAt 而非本次 capturedAt：基落窗内（500ms）但本次领先 60s → 仍重读
    const rBaseAnchor = await probeWithBaseCapturedAt(maxTs + 500, maxTs + 60_000);
    expect(rBaseAnchor.reads).toBe(1);
    expect(rBaseAnchor.hash).toBe(realHash);

    // ④ utimes 回设旧 mtime（1 小时前）但内核 ctime 仍在当下 → 设 base.capturedAt = ctime + 500ms（mtime 远超 2s 但 ctime 落窗内）→ 重读
    const oneHourAgo = new Date(Date.now() - 3_600_000);
    await utimes(fileAbs, oneHourAgo, oneHourAgo);
    const afterUtimes = parseStamp((await walkWorkspaceFiles(ws))[0]!.stamp!)!;
    expect(afterUtimes.ctimeMs - afterUtimes.mtimeMs).toBeGreaterThan(10_000);
    const rCtimeGuard = await probeWithBaseCapturedAt(afterUtimes.ctimeMs + 500, afterUtimes.ctimeMs + 60_000);
    expect(rCtimeGuard.reads).toBe(1);
    expect(rCtimeGuard.hash).toBe(realHash);

    // ⑤ 未来时间戳（mtime 设为未来 60 秒 > base.capturedAt）→ 重读
    const futureDate = new Date(Date.now() + 60_000);
    await utimes(fileAbs, futureDate, futureDate);
    const afterFuture = parseStamp((await walkWorkspaceFiles(ws))[0]!.stamp!)!;
    const rFuture = await probeWithBaseCapturedAt(afterFuture.ctimeMs + 10_000, afterFuture.ctimeMs + 20_000);
    expect(afterFuture.mtimeMs).toBeGreaterThan(afterFuture.ctimeMs + 10_000);
    expect(rFuture.reads).toBe(1);
    expect(rFuture.hash).toBe(realHash);
  });
});

describe('基缓存（锁 13）', () => {
  it('锁 (13)：落册即刷新缓存基（命中零 listManifests）；缓存基被外部删/损 → 回落重取；超帽 32 FIFO 逐最旧', async () => {
    await put('a.txt', 'cached-base');
    const rawStore = openCheckpointStore(dataDir, { warn: () => undefined });

    // 包一层记序 store（按 saveManifest 之前切片，精确区分取基与尾部 prune 的 listManifests）
    const ops: string[] = [];
    const trackedStore: CheckpointStore = {
      ...rawStore,
      listManifests: async () => {
        ops.push('listManifests');
        return rawStore.listManifests();
      },
      loadManifest: async (id) => {
        ops.push(`loadManifest:${id}`);
        return rawStore.loadManifest(id);
      },
      saveManifest: async (manifest, writtenHashes) => {
        ops.push(`saveManifest:${manifest.id}`);
        return rawStore.saveManifest(manifest, writtenHashes);
      },
    };
    const opsBeforeSave = () => {
      const idx = ops.findIndex((o) => o.startsWith('saveManifest:'));
      return idx === -1 ? [...ops] : ops.slice(0, idx);
    };

    const reader = countedReader();
    let idSeq = 0;
    const cap = createCapture(trackedStore, {
      now: makeFutureClock(),
      newId: () => `cache-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: trustedVolume,
    });

    // ① 首拍：缓存未命中 → saveManifest 前恰一次 listManifests、零次 loadManifest
    ops.length = 0;
    const m1 = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual(['listManifests']);

    // ② 二拍：缓存命中 m1 → saveManifest 前零次 listManifests、恰一次 loadManifest(m1) 且源读 0
    ops.length = 0;
    reader.reset();
    const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual([`loadManifest:${m1.id}`]);
    expect(reader.readPaths).toEqual([]);

    // ③ 删掉旧基 m1，验证落册 m2 时已刷新缓存为 m2（若未刷新则去 load m1 失败退回 listManifests → 打红 M8）
    await rawStore.deleteManifest(m1.id);
    ops.length = 0;
    reader.reset();
    const m3 = await cap({ sessionId: 's1', boundarySeq: 3, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual([`loadManifest:${m2.id}`]);
    expect(reader.readPaths).toEqual([]);

    // ④ 外部删除当前缓存基 m3 → 定点读失败 → 未命中回落 listManifests 重取次新件 m2，
    // 再先 protect 后 loadManifest(m2) 复核在册，仍增量零源读且产物正确
    await rawStore.deleteManifest(m3.id);
    ops.length = 0;
    reader.reset();
    const m4 = await cap({ sessionId: 's1', boundarySeq: 4, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual([`loadManifest:${m3.id}`, 'listManifests', `loadManifest:${m2.id}`]);
    expect(reader.readPaths).toEqual([]);
    expect(projectEntries(m4.files)).toEqual(await fullCaptureProjection(ws));

    // ⑤ 外部损坏当前缓存基 m4 → 定点读 STORE_CORRUPT → 未命中回落 listManifests（隔离坏件重取 m2 并复核）
    await writeFile(join(rawStore.baseDir, 'manifests', `${m4.id}.json`), '{corrupt', 'utf8');
    ops.length = 0;
    reader.reset();
    const m5 = await cap({ sessionId: 's1', boundarySeq: 5, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual([`loadManifest:${m4.id}`, 'listManifests', `loadManifest:${m2.id}`]);
    expect(reader.readPaths).toEqual([]);
    expect(projectEntries(m5.files)).toEqual(await fullCaptureProjection(ws));

    // ⑥ 基缓存逐出帽（32）：再拍 32 个其它空工作区，将 ws 逐出后重拍 ws 必回落 listManifests 并复核 m5
    for (let i = 0; i < CHECKPOINT_BASE_CACHE_CAP; i += 1) {
      const otherWs = await mkdtemp(join(tmpdir(), `berry-ckpt-cap-${i}-`));
      extraDirs.push(otherWs);
      await cap({ sessionId: 's1', boundarySeq: 100 + i, workspaceRoot: otherWs, trigger: 'mutation' });
    }
    ops.length = 0;
    await cap({ sessionId: 's1', boundarySeq: 200, workspaceRoot: ws, trigger: 'mutation' });
    expect(opsBeforeSave()).toEqual(['listManifests', `loadManifest:${m5.id}`]);
  });
});

describe('多 dev 分组与 macOS 真挂载表实证（锁 14a / 14c）', () => {
  it('锁 (14)(a)：同拍内分属两个 dev、其一白名单外 → 仅该 dev 条目重读、其余复用，且同拍按 dev 去重判定', async () => {
    await put('ok-1.txt', 'one');
    await put('ok-2.txt', 'two');
    await put('untrusted.txt', 'usb-data');

    const store = openCheckpointStore(dataDir);
    const reader = countedReader();
    const judgeCalls: Array<{ dev: number; sampleAbsPath: string }> = [];
    const multiDevWalk = async (root: string): Promise<WalkedFile[]> => {
      const real = await walkWorkspaceFiles(root);
      return real.map((f) => ({
        ...f,
        dev: f.path === 'untrusted.txt' ? 202 : 101,
      }));
    };
    const volume: VolumeJudge = {
      eligible: async (dev, sampleAbsPath) => {
        judgeCalls.push({ dev, sampleAbsPath });
        return dev === 101;
      },
    };
    let idSeq = 0;
    const cap = createCapture(store, {
      now: makeFutureClock(),
      newId: () => `mdev-${(idSeq += 1)}`,
      readFile: reader.fn,
      walk: multiDevWalk,
      volume,
    });

    // 首拍：建立基
    await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });

    // 二拍：dev=101 的 ok-1.txt / ok-2.txt 复用，dev=202 的 untrusted.txt 重读
    reader.reset();
    judgeCalls.length = 0;
    const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['untrusted.txt']);
    // 单拍按 dev 去重：dev=101 虽有两个文件只判一次，dev=202 判一次，共 2 次
    expect(judgeCalls.map((c) => c.dev).sort((a, b) => a - b)).toEqual([101, 202]);
    expect(projectEntries(m2.files)).toEqual(await fullCaptureProjection(ws));
  });

  it.runIf(process.platform === 'darwin')(
    '锁 (14)(c)：macOS 不注入 volume/walk，以真 /sbin/mount 判定跑通零变更复用（源读 0 + blob 读 0）',
    async () => {
      await put('darwin-a.txt', 'apfs-content-a');
      await put('sub/darwin-b.txt', 'apfs-content-b');
      const counted = openCountedStore();
      const reader = countedReader();
      let idSeq = 0;
      // 不注入 volume、不注入 walk——全程走真 walkWorkspaceFiles + 真 /sbin/mount + 真 stat
      const cap = createCapture(counted.store, {
        now: makeFutureClock(),
        newId: () => `mac-${(idSeq += 1)}`,
        readFile: reader.fn,
      });

      await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths).toHaveLength(2);

      reader.reset();
      counted.resetCounts();
      const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
      expect(reader.readPaths).toEqual([]);
      expect(counted.blobReads).toBe(0);
      expect(projectEntries(m2.files)).toEqual(await fullCaptureProjection(ws));
    },
  );
});

describe('inflight 守恒（锁 15）', () => {
  it('锁 (15)(a)：他路 writeBlob(H) 在飞、本路增量复用 H 落册并出册 → 他路在飞计数不被误减、prune 不删 H', async () => {
    const body = 'shared-inflight-body';
    await put('a.txt', body);
    const store = openCheckpointStore(dataDir);
    const reader = countedReader();
    let idSeq = 0;
    const cap = createCapture(store, {
      now: makeFutureClock(),
      newId: () => `inf-a-${(idSeq += 1)}`,
      readFile: reader.fn,
      volume: trustedVolume,
    });

    // ① 基拍 m1（a.txt → H）
    const m1 = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual(['a.txt']);
    const hashH = m1.files[0]!.hash;

    // ② 他路 writeBlob(H, 内容)（在场腿：inflight[H] 计 1）
    await store.writeBlob(hashH, Buffer.from(body, 'utf8'));

    // ③ 本路增量拍复用 H 落册 m2（未调 writeBlob，不应注销 H 的在飞计数）
    reader.reset();
    const m2 = await cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    expect(reader.readPaths).toEqual([]);

    // ④ 删掉 m1、m2 使 H 失去全部在册引用，仅靠他路在飞计数 1 保护
    await store.deleteManifest(m1.id);
    await store.deleteManifest(m2.id);

    // ⑤ prune：修前全量注销把 inflight 减成 0 → H 被 GC 删；修后计数仍为 1 → H 幸存
    await store.prune();
    expect(await store.blobExists(hashH)).toBe(true);
    expect((await store.readBlob(hashH)).toString('utf8')).toBe(body);
  });

  it('锁 (15)(b)：同拍内两文件改成相同内容（writeBlob 调两次）落册后计数精确归零——删册后 prune 可回收该 blob', async () => {
    await put('x.txt', 'init-x');
    await put('y.txt', 'init-y');
    const store = openCheckpointStore(dataDir);
    let idSeq = 0;
    const cap = createCapture(store, {
      now: makeFutureClock(),
      newId: () => `inf-b-${(idSeq += 1)}`,
      volume: trustedVolume,
    });

    // 同拍两文件同新内容（首拍或变更拍——两文件皆重读各调一次 writeBlob，inflight 计 +2）
    const sameBody = 'identical-new-payload';
    const sameHash = contentHash(Buffer.from(sameBody, 'utf8'));
    await put('x.txt', sameBody);
    await put('y.txt', sameBody);
    const m = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    expect(m.files.map((f) => f.hash)).toEqual([sameHash, sameHash]);

    // 删册释放在册引用 → prune 须回收该 blob（若 writtenHashes 去重只减 1 留残留计数 1 则永不回收）
    await store.deleteManifest(m.id);
    const receipt = await store.prune();
    expect(receipt.removedBlobs).toBe(1);
    expect(await store.blobExists(sameHash)).toBe(false);
  });
});
