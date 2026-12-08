/**
 * 捕获单飞回归锁——锁 (6)（05 §5.3 2026-12-08 批注定形 B）：
 *   - 同一 (sessionId, boundarySeq) 在飞时，后到触发并入同一 Promise（执行体恰一次、两者同结局）；
 *   - 单飞表按 store 实例共享、不分 trigger（restore.ts 每次新建 capture 实例，pre-rewind
 *     保底拍可并入在飞守门拍）；
 *   - 成功 / 失败落定即出册：失败后同边界可重起拍，表不长持；经 gate 成功后由游标判据拦住不重拍；
 *   - 不同 (sessionId, boundarySeq) 并发互不合并。
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GateInput } from '../../src/contracts/index.js';
import { createCapture } from './capture.js';
import { createCheckpointGate } from './gate.js';
import { openCheckpointStore } from './store.js';
import { walkWorkspaceFiles } from './walk.js';

let dataDir: string;
let ws: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'berry-ckpt-sf-data-'));
  ws = await mkdtemp(join(tmpdir(), 'berry-ckpt-sf-ws-'));
  await writeFile(join(ws, 'a.txt'), 'hello', 'utf8');
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(ws, { recursive: true, force: true });
});

/** 手控门闸（构造确定性并发交错窗） */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('捕获单飞（锁 6）', () => {
  it('并发两触发同 (sessionId, boundarySeq) 执行体恰一次、两者同结局（成功同 manifest）', async () => {
    const store = openCheckpointStore(dataDir);
    const gate = deferred<void>();
    let walkCount = 0;
    let idSeq = 0;
    const cap = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => `sf-ok-${(idSeq += 1)}`,
      walk: async (root) => {
        walkCount += 1;
        await gate.promise;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    const p1 = cap({ sessionId: 's1', boundarySeq: 5, workspaceRoot: ws, trigger: 'mutation' });
    const p2 = cap({ sessionId: 's1', boundarySeq: 5, workspaceRoot: ws, trigger: 'mutation' });
    gate.resolve();
    const [m1, m2] = await Promise.all([p1, p2]);

    expect(walkCount).toBe(1);
    expect(m1).toBe(m2);
    expect(m1.id).toBe('sf-ok-1');
  });

  it('按 store 共享、不分 trigger：新建 capture 实例的 pre-rewind 拍并入在飞 mutation 拍', async () => {
    const store = openCheckpointStore(dataDir);
    const gate = deferred<void>();
    let walkCount = 0;
    const capA = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => 'sf-shared-a',
      walk: async (root) => {
        walkCount += 1;
        await gate.promise;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });
    const capB = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => 'sf-shared-b',
      walk: async (root) => {
        walkCount += 1;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    const pMutation = capA({ sessionId: 's1', boundarySeq: 7, workspaceRoot: ws, trigger: 'mutation' });
    const pPreRewind = capB({
      sessionId: 's1',
      boundarySeq: 7,
      workspaceRoot: ws,
      trigger: 'pre-rewind',
      protectId: 'target-0',
    });
    gate.resolve();
    const [m1, m2] = await Promise.all([pMutation, pPreRewind]);

    expect(walkCount).toBe(1);
    expect(m1).toBe(m2);
    expect(m1.id).toBe('sf-shared-a');
  });

  it('并发两触发失败同 reject；失败落定即出册，随后同边界可重新起拍成功', async () => {
    const store = openCheckpointStore(dataDir);
    const gate = deferred<void>();
    let attempt = 0;
    const boom = new Error('transient-io-failure');
    const cap = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => `sf-retry-${attempt}`,
      walk: async (root) => {
        attempt += 1;
        if (attempt === 1) {
          await gate.promise;
          throw boom;
        }
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    const p1 = cap({ sessionId: 's1', boundarySeq: 9, workspaceRoot: ws, trigger: 'mutation' });
    const p2 = cap({ sessionId: 's1', boundarySeq: 9, workspaceRoot: ws, trigger: 'mutation' });
    gate.resolve();
    const [r1, r2] = await Promise.allSettled([p1, p2]);

    expect(attempt).toBe(1);
    expect(r1.status).toBe('rejected');
    expect(r2.status).toBe('rejected');
    if (r1.status === 'rejected' && r2.status === 'rejected') {
      expect(r1.reason).toBe(boom);
      expect(r2.reason).toBe(boom);
    }

    // 失败落定即出册 → 再次触发同一 (s1, 9) 重新起拍并成功
    const mRetry = await cap({ sessionId: 's1', boundarySeq: 9, workspaceRoot: ws, trigger: 'mutation' });
    expect(attempt).toBe(2);
    expect(mRetry.id).toBe('sf-retry-2');
  });

  it('成功落定即出册（表不长持）；经 gate 成功后由游标判据拦住不重拍', async () => {
    const store = openCheckpointStore(dataDir);
    let walkCount = 0;
    let idSeq = 0;
    const cap = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => `sf-after-${(idSeq += 1)}`,
      walk: async (root) => {
        walkCount += 1;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    // 直接调 capture：第一次落定出册，第二次可重新执行（表不永久缓存已落定 Promise）
    const first = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const second = await cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    expect(walkCount).toBe(2);
    expect(first.id).not.toBe(second.id);

    // 经 gate：成功后游标推进，同边界再次触发由游标判据拦住不重拍
    walkCount = 0;
    const gateListener = createCheckpointGate({
      capture: cap,
      session: { contextOf: () => ({ lastClosedBoundary: 10, workspaceRoot: ws }) },
    });
    const mkInput = (): GateInput => ({
      tool: {
        name: 'write_file',
        description: 'write',
        parameters: { type: 'object', properties: {} },
        effect: 'write',
        execute: async () => ({ content: [] }),
      },
      args: {},
      toolCallId: 'tc-1',
      mutated: false,
      sessionId: 's-gate',
    });
    const pass = async (v: GateInput) => v;
    await gateListener(mkInput(), pass);
    await gateListener(mkInput(), pass);
    expect(walkCount).toBe(1);
  });

  it('不同 (sessionId, boundarySeq) 并发互不合并', async () => {
    const store = openCheckpointStore(dataDir);
    const gate = deferred<void>();
    let walkCount = 0;
    let idSeq = 0;
    const cap = createCapture(store, {
      now: () => Date.now() + 10_000,
      newId: () => `sf-diff-${(idSeq += 1)}`,
      walk: async (root) => {
        walkCount += 1;
        await gate.promise;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    const pA = cap({ sessionId: 's1', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    const pB = cap({ sessionId: 's1', boundarySeq: 2, workspaceRoot: ws, trigger: 'mutation' });
    const pC = cap({ sessionId: 's2', boundarySeq: 1, workspaceRoot: ws, trigger: 'mutation' });
    gate.resolve();
    const [mA, mB, mC] = await Promise.all([pA, pB, pC]);

    expect(walkCount).toBe(3);
    expect(new Set([mA.id, mB.id, mC.id]).size).toBe(3);
  });

  it('单飞并入时后到调用方携 protectId：在飞拍尾部满帽 prune 不得淘汰该目标，落定后释放不漏持', async () => {
    const store = openCheckpointStore(dataDir);
    let clock = Date.now() + 10_000;
    // 先落目标 manifest（最旧）+ 10 份更新 manifest，使目标处于第 11 位会被下一次 prune 淘汰
    await store.saveManifest({
      id: 'sf-target-old',
      sessionId: 's0',
      boundarySeq: 0,
      workspaceRoot: ws,
      capturedAt: 1_000,
      trigger: 'mutation',
      files: [],
    });
    for (let i = 0; i < 10; i += 1) {
      await store.saveManifest({
        id: `sf-fill-${i}`,
        sessionId: 'other',
        boundarySeq: i,
        workspaceRoot: ws,
        capturedAt: 2_000 + i * 10,
        trigger: 'mutation',
        files: [],
      });
    }

    const gate = deferred<void>();
    const cap = createCapture(store, {
      now: () => (clock += 100),
      newId: () => 'sf-prot-new',
      walk: async (root) => {
        await gate.promise;
        return walkWorkspaceFiles(root);
      },
      volume: { eligible: async () => true },
    });

    // 先到者未传 protectId；后到者并入时传 protectId='sf-target-old'
    const pFirst = cap({ sessionId: 's1', boundarySeq: 12, workspaceRoot: ws, trigger: 'mutation' });
    const pJoin = cap({
      sessionId: 's1',
      boundarySeq: 12,
      workspaceRoot: ws,
      trigger: 'pre-rewind',
      protectId: 'sf-target-old',
    });
    gate.resolve();
    const [m1, m2] = await Promise.all([pFirst, pJoin]);
    expect(m1).toBe(m2);
    // 尾部 prune 期间目标受并入者 protectId 豁免，必须幸存
    await expect(store.loadManifest('sf-target-old')).resolves.toMatchObject({ id: 'sf-target-old' });
    // 落定后自动 release，再调一次无豁免 prune 可正常淘汰（不漏持）
    await store.prune();
    await expect(store.loadManifest('sf-target-old')).rejects.toMatchObject({ code: 'CHECKPOINT_NOT_FOUND' });
  });
});
