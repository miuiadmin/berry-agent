/**
 * checkpoint 捕获执行（05 §5.3 批 15d + 2026-12-08 增量捕获热路径批）。
 *
 * 捕获序：
 *   1. 取捕获开始时刻 `capturedAt = now()`（walk 之前——竞态窗基准）；
 *   2. 严格读法取基（按 workspaceRoot 进程内基缓存〔帽 32、FIFO〕；缓存命中与
 *      未命中两路皆「同步 protect → loadManifest 复核在册」；未命中读一遍
 *      listManifests 取最新件且须全量带 stamp——不得回落更早带 stamp 件）；
 *      持基保护至 saveManifest 落册后立即释放（先于尾部 prune；异常路
 *      finally 兜底释放）；
 *   3. 枚举 walk 域（walk.ts 同一次 stat 兼携 stamp 与 dev）→ 逐文件判复用
 *      （基条目在场带 stamp + 签名等 + 离基 capturedAt 竞态窗 > 2000ms +
 *      单拍按 dev 去重卷白名单可信 + blobExists 在场）→ 复用零源读，否则
 *      单遍读 + 哈希 + writeBlob（多重数组记录本次写入 hash）；
 *   4. `saveManifest(manifest, written)` 落册 + 精确注销本次写入的 inflight
 *      计数 → 释放基保护 → 刷新基缓存 → 尾部 prune（保留帽 + GC）。
 *
 * 失败语义：walk / 读文件 / blob 写任一失败抛 CHECKPOINT_CAPTURE_FAILED——
 * gate 侧折 fail-closed block。空工作区合法（files: [] 真空满足全量带 stamp）。
 */
import { randomUUID } from 'node:crypto';
import { parseStamp } from './stamp.js';
import { contentHash, type CheckpointStore } from './store.js';
import {
  CHECKPOINT_BASE_CACHE_CAP,
  CHECKPOINT_RACE_WINDOW_MS,
  type CheckpointFileEntry,
  type CheckpointManifest,
  type CheckpointTrigger,
} from './types.js';
import { createVolumeJudge, type VolumeJudge } from './volume.js';
import { readWorkspaceFile, walkWorkspaceFiles, type WalkedFile } from './walk.js';

/** 捕获面（gate/restore 共用——mutation 拍与 pre-rewind 保底拍同一执行体） */
export type CaptureFn = (input: {
  sessionId: string;
  boundarySeq: number;
  workspaceRoot: string;
  trigger: CheckpointTrigger;
  /**
   * 尾部 prune 的保留帽豁免件（十六役补扫 N4——恢复目标保护）：pre-rewind
   * 保底拍传入恢复目标 manifest id——满帽工作区（常态 10 份）下保底拍成为
   * 第 11 份触发裁剪时，恢复中目标不被淘汰自毁（否则其独占 blob 被 GC
   * 物理删除、②a readBlob 假报 STORE_CORRUPT 且重试 NOT_FOUND——回退点
   * 永久丢失）。
   */
  protectId?: string;
}) => Promise<CheckpointManifest>;

/** 捕获构造选项（时钟 / id / IO / 卷判定注入面——测试面精准覆盖与读次数锁） */
export interface CaptureOptions {
  /** 时钟（默认 Date.now） */
  now?: () => number;
  /** manifest id 源（默认 randomUUID） */
  newId?: () => string;
  /** 源文件内容读面（读次数锁的注入位——默认 readWorkspaceFile） */
  readFile?: (absPath: string) => Promise<Buffer>;
  /** 枚举面（注入位——多 dev 夹具用；默认 walkWorkspaceFiles） */
  walk?: (root: string) => Promise<WalkedFile[]>;
  /** 卷判定面（默认 createVolumeJudge()） */
  volume?: VolumeJudge;
}

/**
 * 按 store 实例共享的基缓存（workspaceRoot → 最近合格基 manifest id）：
 * restoreRewind 每次新建 capture 实例，按 store 共享可令 pre-rewind 落册后
 * 同步刷新同一快照仓的基缓存；WeakMap 保证 store 回收即自动释放且不同测试
 * store 互不干扰。
 */
const baseCacheByStore = new WeakMap<CheckpointStore, Map<string, string>>();

/**
 * 按 store 实例共享的捕获单飞表（05 §5.3 2026-12-08 批注定形 B）：
 * 键为 `(sessionId, boundarySeq)`、**不分 trigger**。
 *
 * 按 store 共享（而非闭包私持）：restore.ts 每次恢复都会新建一个 capture
 * 实例，只有按 store 共享单飞表才能让 pre-rewind 保底拍并入正在执行中的
 * mutation 守门拍（并入者拿到的是变更前的真实快照）。并入者携 `protectId`
 * 时由并入者自持该保护至飞行落定（见入口处）；restoreRewind 本就全程持有
 * `store.protect(目标 id)`。浅拷贝包装（`{ ...store }`）会得到独立的单飞表
 * 与基缓存——装配根单实例直传不涉此形。
 * 表项成功或失败落定即从表内同步出册，保证失败后同边界可重新起拍、表不长持。
 */
const inflightByStore = new WeakMap<CheckpointStore, Map<string, Promise<CheckpointManifest>>>();

/** 获取或初始化 store 对应的基缓存 Map */
function getBaseCache(store: CheckpointStore): Map<string, string> {
  let cache = baseCacheByStore.get(store);
  if (cache === undefined) {
    cache = new Map<string, string>();
    baseCacheByStore.set(store, cache);
  }
  return cache;
}

/** 获取或初始化 store 对应的捕获单飞 Map */
function getInflightMap(store: CheckpointStore): Map<string, Promise<CheckpointManifest>> {
  let map = inflightByStore.get(store);
  if (map === undefined) {
    map = new Map<string, Promise<CheckpointManifest>>();
    inflightByStore.set(store, map);
  }
  return map;
}

/** 判定 manifest 是否全量条目带 stamp（空 files 真空成立——可作基） */
function isAllStamped(manifest: CheckpointManifest): boolean {
  return manifest.files.every((f) => f.stamp !== undefined);
}

/** 写入基缓存项（FIFO 逐出帽 CHECKPOINT_BASE_CACHE_CAP=32，与游标帽同律） */
function setBaseCache(cache: Map<string, string>, workspaceRoot: string, manifestId: string): void {
  if (!cache.has(workspaceRoot) && cache.size >= CHECKPOINT_BASE_CACHE_CAP) {
    for (const oldest of cache.keys()) {
      if (cache.size < CHECKPOINT_BASE_CACHE_CAP) break;
      cache.delete(oldest);
    }
  }
  cache.set(workspaceRoot, manifestId);
}

/** 组装捕获面（openCheckpointStore 的伴生件——装配根一并接线） */
export function createCapture(store: CheckpointStore, opts: CaptureOptions = {}): CaptureFn {
  const now = opts.now ?? Date.now;
  const newId = opts.newId ?? randomUUID;
  const readFile = opts.readFile ?? readWorkspaceFile;
  // 数据目录显式排除（05 §5.3 ③B 批）：不依赖「数据目录在工作区之外」的空间假设
  const excludePrefixes = store.dataDir !== undefined ? [store.dataDir] : [];
  const walk = opts.walk ?? ((root: string) => walkWorkspaceFiles(root, undefined, undefined, excludePrefixes));
  const volume = opts.volume ?? createVolumeJudge();
  const baseCache = getBaseCache(store);
  const inflight = getInflightMap(store);

  const runCapture: CaptureFn = async ({ sessionId, boundarySeq, workspaceRoot, trigger, protectId }) => {
    // 1. 最先取捕获开始时刻（walk 之前——防线二竞态窗判据的基准）
    const capturedAt = now();

    // 2. 严格读法取基 + 基保护（两路皆「同步 protect → loadManifest 复核在册」——
    // 码面冷读 cr1 清偿：未命中分支的 listManifests await 窗内基可能已被并发
    // prune 段一淘汰，迟到的 protect 无效；store 的删除栅栏令在删件 loadManifest
    // 即 NOT_FOUND。复核失败即 release 走无基全量读，不产出悬空 blob 引用。
    // 未命中读一遍 listManifests 取最新件且须全量带 stamp——不得回落到更早
    // 带 stamp 件）
    let base: CheckpointManifest | undefined;
    let baseProtected = false;

    const tryAdoptBase = async (candidateId: string): Promise<void> => {
      store.protect(candidateId);
      try {
        const loaded = await store.loadManifest(candidateId);
        if (loaded.workspaceRoot === workspaceRoot && isAllStamped(loaded)) {
          base = loaded;
          baseProtected = true;
        } else {
          store.release(candidateId);
        }
      } catch {
        // 已出册（NOT_FOUND——含正在被 prune 淘汰）或损坏（STORE_CORRUPT）→ 释放，视为未命中
        store.release(candidateId);
      }
    };

    const cachedId = baseCache.get(workspaceRoot);
    if (cachedId !== undefined) {
      await tryAdoptBase(cachedId);
      if (base === undefined) baseCache.delete(workspaceRoot);
    }

    if (base === undefined) {
      const all = await store.listManifests();
      const latest = all.find((m) => m.workspaceRoot === workspaceRoot);
      if (latest !== undefined && isAllStamped(latest)) await tryAdoptBase(latest.id);
    }

    // 3. 持有基保护的执行体（成功至 saveManifest 落册后立即 release，先于尾部 prune；
    // 任一步抛错由 finally 兜底 release——两路皆不漏持）
    let manifest: CheckpointManifest;
    try {
      const walked = await walk(workspaceRoot);
      const baseMap = base !== undefined ? new Map(base.files.map((f) => [f.path, f])) : undefined;
      // 防线一单次捕获内按 dev 去重（不跨拍缓存——拔盘换卷复用同 st.dev 零陈旧风险）
      const devEligible = new Map<number, boolean>();
      const checkDevEligible = async (dev: number, sampleAbsPath: string): Promise<boolean> => {
        const seen = devEligible.get(dev);
        if (seen !== undefined) return seen;
        let ok = false;
        try {
          ok = await volume.eligible(dev, sampleAbsPath);
        } catch {
          // 卷判定抛错按不可信保守处置（触发该卷条目重读）
          ok = false;
        }
        devEligible.set(dev, ok);
        return ok;
      };

      const entries: CheckpointFileEntry[] = [];
      // 本次实际调用过 writeBlob 的多重数组（不去重——同拍多文件同 hash 各计 +1，
      // saveManifest 逐条 -1 精确归零；复用条目不进此表，不误减他路在飞计数）
      const written: string[] = [];

      for (const file of walked) {
        let reused = false;
        if (base !== undefined && baseMap !== undefined && file.stamp !== undefined) {
          const baseEntry = baseMap.get(file.path);
          if (baseEntry !== undefined && baseEntry.stamp !== undefined && file.stamp === baseEntry.stamp) {
            const parsed = parseStamp(file.stamp);
            // 防线二竞态窗：mtime 与 ctime 均须严格早于 基.capturedAt - 2000ms
            // （注意基准是 base.capturedAt 而非本次 capturedAt；恰等于 2000ms 与
            // 未来时间戳一律重读）
            if (
              parsed !== undefined &&
              base.capturedAt - Math.max(parsed.mtimeMs, parsed.ctimeMs) > CHECKPOINT_RACE_WINDOW_MS
            ) {
              if ((await checkDevEligible(file.dev, file.absPath)) && (await store.blobExists(baseEntry.hash))) {
                entries.push({
                  path: file.path,
                  hash: baseEntry.hash,
                  bytes: file.bytes,
                  mode: file.mode,
                  stamp: file.stamp,
                });
                reused = true;
              }
            }
          }
        }
        if (reused) continue;

        const content = await readFile(file.absPath);
        const hash = contentHash(content);
        await store.writeBlob(hash, content);
        written.push(hash);
        // bytes 记读时真值（blob 实际内容——与哈希同源）；mode 记枚举时整理形
        // 权限位；stamp 不可编码时缺席（不铸——不引入新的 fail-closed 面）
        entries.push({
          path: file.path,
          hash,
          bytes: content.byteLength,
          mode: file.mode,
          ...(file.stamp !== undefined ? { stamp: file.stamp } : {}),
        });
      }

      // 段二：manifest 落仓（id = uuid——/rewind 作用目标键）
      manifest = {
        id: newId(),
        sessionId,
        boundarySeq,
        workspaceRoot,
        capturedAt,
        trigger,
        files: entries,
      };
      await store.saveManifest(manifest, written);

      // 落册成功即释放基保护（先于尾部 prune——不阻断老基被保留帽淘汰）
      if (baseProtected && base !== undefined) {
        store.release(base.id);
        baseProtected = false;
      }
    } finally {
      if (baseProtected && base !== undefined) {
        store.release(base.id);
        baseProtected = false;
      }
    }

    // 刷新基缓存：全量带 stamp 时设新 manifest id；若有不可编码条目则清空缓存项
    // 防下次误命中不合格基
    if (isAllStamped(manifest)) {
      setBaseCache(baseCache, workspaceRoot, manifest.id);
    } else {
      baseCache.delete(workspaceRoot);
    }

    // 段三：裁剪编舞（每次捕获后跑——保留帽 + 引用计数 GC；失败不回滚本次
    // 落仓：prune 是维护面，异常上抛交调用方诊断，快照本体已原子在册）。
    // protectId 豁免集穿针（十六役补扫 N4——恢复目标保护，见 CaptureFn 注）
    await store.prune(protectId !== undefined ? new Set([protectId]) : undefined);
    return manifest;
  };

  return (input) => {
    // 单飞键仅取 (sessionId, boundarySeq)、不分 trigger（见 inflightByStore 注）
    const flightKey = `${input.sessionId}\0${input.boundarySeq}`;
    const existing = inflight.get(flightKey);
    if (existing !== undefined) {
      // 并入者携 protectId：飞行体按先到者入参跑尾部 prune、看不到并入者的
      // protectId——由并入者自持该保护至飞行落定（飞行体的 prune 见持有数 > 0
      // 即豁免淘汰），两路结局皆释放、不漏持
      if (input.protectId !== undefined) {
        const protectId = input.protectId;
        store.protect(protectId);
        return existing.finally(() => {
          store.release(protectId);
        });
      }
      return existing;
    }

    // 在 async IIFE 内部的 finally 同步出册，保证 promise settle 前已完成清理——
    // 失败后调用方 catch 内立即重试同边界可重新起拍，零微任务竞窗
    const flight = (async () => {
      try {
        return await runCapture(input);
      } finally {
        inflight.delete(flightKey);
      }
    })();
    inflight.set(flightKey, flight);
    return flight;
  };
}
