/**
 * ①B Job 终态组合根全栈 + 真 SQLite 跨重启恢复对账 + 待核一退出序实证回归锁。
 *
 * 覆盖：
 * 1. 真 assembleHostStack + 真 SQLite 临时目录：后台子代理完成 → owner 日志依次落
 *    job/start(job-<seq>) → job/end(completed, childSessionId) → user/message(source='subagent-settled', dedupeKey)，
 *    跨重启重开走分支 ① 幂等零重复；
 * 2. JOB_LEDGER_UNAVAILABLE fail-closed 拒起跑（不存在/已停摆/已 dispose owner）+ trigger 豁免无账本载体；
 * 3. 待核一实证：在飞后台 Job 期间优雅执行 runtime.shutdown() → 真 SQLite 落盘 job/end{status:'killed'}，
 *    重开新宿主实例加载会话验证终态为 killed 且不再误判 lost；
 * 4. 猝死崩溃跨重启恢复对账：
 *    (a) 分支 ④：仅落 job/start 猝死 → 重启 open(owner) 惰性合成 job/end{status:'lost'}；
 *    (b) 分支 ②：落 job/start + job/end{completed, childSessionId} 未及通知即猝死 → 重启 open(owner)
 *        从子会话重建正文并携同键 dedupeKey 补投结算通知恰一次。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import {
  BaseError,
  JOB_LEDGER_END_EVENT,
  JOB_LEDGER_START_EVENT,
  jobSettledDedupeKey,
  type JobEndEventData,
  type JobStartEventData,
} from '../contracts/index.js';
import type { JobRegistry } from '../../plugins/subagent/index.js';
import { fauxProvider } from '../llm/index.js';
import { assembleHostStack } from './assembly.js';

function fauxMessage(text: string): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: 'openai-responses',
    provider: 'faux-jb',
    model: 'm1',
    usage: {
      input: 10,
      output: 5,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 15,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  };
}

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'berry-jb-e2e-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('①B Job 终态全栈真 SQLite 落账、待核一退出序与跨重启对账', () => {
  it('JOB_LEDGER_UNAVAILABLE 拒无账起跑 + trigger 豁免零写会话日志', async () => {
    const dataDir = makeTmpDir();
    const faux = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    const boot = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    try {
      const jobs = boot.scope.tryGet<JobRegistry>('jobs')!;
      // owner 会话不存在 → 同步抛 JOB_LEDGER_UNAVAILABLE（fail-closed）
      expect(() => jobs.register({ kind: 'subagent', name: 'orphan', owner: 'non-existent-session' })).toThrowError(
        BaseError,
      );
      try {
        jobs.register({ kind: 'subagent', name: 'orphan', owner: 'non-existent-session' });
      } catch (err) {
        expect(err).toBeInstanceOf(BaseError);
        expect((err as BaseError).code).toBe('JOB_LEDGER_UNAVAILABLE');
      }

      // trigger 形 owner 为插件 id，无会话日志载体 → 照常自铸 job-<n>
      const trig = jobs.register({ kind: 'trigger', name: 'cron-1', owner: 'plugin-demo' });
      expect(trig.entry.id).toMatch(/^job-\d+$/);
      trig.settle({ status: 'completed' });

      // 已停摆（dismantled）父会话同样拒起跑
      const parent = boot.stack.manager.create();
      parent.driver.dismantle();
      expect(() => jobs.register({ kind: 'subagent', name: 'after-dismantle', owner: parent.sessionId })).toThrowError(
        /JOB_LEDGER_UNAVAILABLE|不可用|停摆/,
      );

      // MF-1：kind='issue' 对不存在/已停摆真实会话 id 同样 fail-closed 抛 JOB_LEDGER_UNAVAILABLE；
      // 合成占位键 issue-job:* 在 attachOwnerSession(真实会话) 后向该会话真实落 job/start + job/end
      jobs.registerKind('issue');
      let issueErr: unknown;
      try {
        jobs.register({ kind: 'issue', name: 'o/r#1', owner: 'non-existent-issue-session' });
      } catch (e) {
        issueErr = e;
      }
      expect(issueErr).toBeInstanceOf(BaseError);
      expect((issueErr as BaseError).code).toBe('JOB_LEDGER_UNAVAILABLE');

      const issueSess = boot.stack.manager.create({ origin: 'trigger' });
      const issueHandle = jobs.register({ kind: 'issue', name: 'o/r#2', owner: 'issue-job:o/r#2' });
      issueHandle.attachOwnerSession?.(issueSess.sessionId);
      issueHandle.settle({ status: 'completed' });
      const issueEvents = issueSess.driver.session.events();
      expect(issueEvents.some((e) => e.type === JOB_LEDGER_START_EVENT)).toBe(true);
      expect(issueEvents.some((e) => e.type === JOB_LEDGER_END_EVENT)).toBe(true);
    } finally {
      await boot.runtime.shutdown();
    }
  });

  it('待核一实证：在飞后台 Job 期间优雅执行 runtime.shutdown() → 真 SQLite 落盘 job/start + job/end(killed)，重启后不判 lost', async () => {
    const dataDir = makeTmpDir();
    const faux = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    const boot1 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot1.ok).toBe(true);
    if (!boot1.ok) return;

    const parent = boot1.stack.manager.create();
    // 先落一条 user/message 让父会话注册行在场
    parent.driver.session.append('user/message', { content: '开始任务' });
    const jobs1 = boot1.scope.tryGet<JobRegistry>('jobs')!;
    const handle = jobs1.register({ kind: 'subagent', name: 'long-bg', owner: parent.sessionId });
    await handle.waitStartDrain?.();
    const jobId = handle.entry.id;
    expect(jobId).toBe('job-1');

    // 优雅关闭（runtime.shutdown → manager.dispose → onSessionClosed → jobs.closeOwner → persistence.flush）
    await boot1.runtime.shutdown();

    // 重开新宿主实例，加载同一 owner 会话验证 SQLite 已真实落盘 job/start + job/end(killed)
    const boot2 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot2.ok).toBe(true);
    if (!boot2.ok) return;
    try {
      const reopened = boot2.stack.manager.open(parent.sessionId);
      const events = reopened.driver.session.events();
      const starts = events.filter((e) => e.type === JOB_LEDGER_START_EVENT).map((e) => e.data as JobStartEventData);
      const ends = events.filter((e) => e.type === JOB_LEDGER_END_EVENT).map((e) => e.data as JobEndEventData);
      expect(starts).toHaveLength(1);
      expect(starts[0]!.jobId).toBe(jobId);
      expect(ends).toHaveLength(1);
      expect(ends[0]!.jobId).toBe(jobId);
      expect(ends[0]!.status).toBe('killed');
      // 不会误判成 lost
      expect(ends.some((e) => e.status === 'lost')).toBe(false);
    } finally {
      await boot2.runtime.shutdown();
    }
  });

  it('跨重启恢复对账：分支 ④ 猝死仅 start 合成 lost；分支 ② 有 end 无通知自动重建正文并携同键 dedupeKey 补投恰一次', async () => {
    const dataDir = makeTmpDir();
    const faux1 = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    const boot1 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux1.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot1.ok).toBe(true);
    if (!boot1.ok) return;

    // 构造一个真实子会话用于分支 ② 重建正文
    const child = boot1.stack.manager.create({ origin: 'delegation' });
    child.driver.session.append('user/message', { content: '请调研现状' });
    child.driver.session.append('assistant/message', {
      content: [{ type: 'text', text: '子代理最终产出：核查通过' }],
      stopReason: 'stop',
    });

    // 构造父会话：写入一条仅有 job/start 的猝死任务（分支 ④），再写入一条有 start + end(completed) 但无通知的任务（分支 ②）
    const parent = boot1.stack.manager.create();
    parent.driver.session.append('user/message', { content: '父首问' });
    const s1 = parent.driver.session.append(JOB_LEDGER_START_EVENT, {
      jobId: 'job-1',
      kind: 'subagent',
      name: 'crashed-worker',
      owner: parent.sessionId,
      startedAt: 1000,
    });
    expect(s1.seq).toBe(1);
    const s2 = parent.driver.session.append(JOB_LEDGER_START_EVENT, {
      jobId: 'job-2',
      kind: 'subagent',
      name: 'unnotified-worker',
      owner: parent.sessionId,
      startedAt: 2000,
    });
    expect(s2.seq).toBe(2);
    parent.driver.session.append(JOB_LEDGER_END_EVENT, {
      jobId: 'job-2',
      status: 'completed',
      at: 2500,
      childSessionId: child.sessionId,
    });
    await boot1.runtime.shutdown();

    // 重开新宿主实例，open(parent) 惰性触发 Job 账本恢复对账
    const faux2 = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    faux2.setResponses([() => fauxMessage('父会话已收到补投的结算通知。')]);
    const boot2 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux2.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot2.ok).toBe(true);
    if (!boot2.ok) return;
    try {
      const reopened = boot2.stack.manager.open(parent.sessionId);
      // 等待分支 ② followUp 补投 run 落账完成
      await new Promise((r) => setTimeout(r, 80));
      const events = reopened.driver.session.events();
      const ends = events.filter((e) => e.type === JOB_LEDGER_END_EVENT).map((e) => e.data as JobEndEventData);
      // 分支 ④：job-1 合成 lost
      expect(ends.find((e) => e.jobId === 'job-1')?.status).toBe('lost');
      // 分支 ②：job-2 补投带 dedupeKey = subagent-settled:job-2 的 user/message 恰一条，且重建了子会话指针与输出预览
      const settledNotices = events.filter(
        (e) =>
          e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === jobSettledDedupeKey('job-2'),
      );
      expect(settledNotices).toHaveLength(1);
      const noticeText = (settledNotices[0]!.data as { content: string }).content;
      expect(noticeText).toContain('子代理「unnotified-worker」已完成。');
      expect(noticeText).toContain(`子会话 ${child.sessionId}（2 条消息）`);
      expect(noticeText).toContain('子代理最终产出：核查通过');
      // 不为 lost 任务 job-1 补发通知
      expect(
        events.some(
          (e) =>
            e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === jobSettledDedupeKey('job-1'),
        ),
      ).toBe(false);
    } finally {
      await boot2.runtime.shutdown();
    }
  });

  it('全链后台子代理正常完结（真 core:subagent + 真 agent 工具）：start < end < 结算通知(携 dedupeKey)，跨重启走分支 ① 零重投', async () => {
    const dataDir = makeTmpDir();
    const faux1 = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    // ① 父首轮调 agent(background=true) → ② 父当轮收口 → ③ 子代理后台运行完成 → ④ 父消费结算通知
    faux1.setResponses([
      () => ({
        ...fauxMessage(''),
        stopReason: 'toolUse' as const,
        content: [
          {
            type: 'toolCall' as const,
            id: 'call_bg_1',
            name: 'agent',
            arguments: { prompt: '后台核对目录', background: true, name: 'bg-full' },
          },
        ],
      }),
      () => fauxMessage('已派后台任务，稍候汇报。'),
      () => fauxMessage('子代理完成报告：一切正常'),
      () => fauxMessage('父会话已收到结算通知并确认。'),
    ]);
    const boot1 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: false,
      debug: false,
      version: 'test',
      providers: [faux1.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot1.ok).toBe(true);
    if (!boot1.ok) return;

    const parent = boot1.stack.manager.create();
    const r = await parent.driver.submit('请派一个后台子代理');
    expect(r.status).toBe('completed');

    // 等待后台子代理走完四步结算并向父会话落账结算通知
    const deadline = Date.now() + 8_000;
    let startEv: { seq: number; data: unknown } | undefined;
    let endEv: { seq: number; data: unknown } | undefined;
    let noticeEv: { seq: number; data: unknown } | undefined;
    while (Date.now() < deadline) {
      const evs = parent.driver.session.events();
      startEv = evs.find((e) => e.type === JOB_LEDGER_START_EVENT);
      const jobId = (startEv?.data as JobStartEventData | undefined)?.jobId;
      if (jobId !== undefined) {
        endEv = evs.find((e) => e.type === JOB_LEDGER_END_EVENT && (e.data as JobEndEventData).jobId === jobId);
        noticeEv = evs.find(
          (e) =>
            e.type === 'user/message' && (e.data as { dedupeKey?: string }).dedupeKey === jobSettledDedupeKey(jobId),
        );
        if (endEv !== undefined && noticeEv !== undefined && !parent.driver.running) break;
      }
      await new Promise((res) => setTimeout(res, 25));
    }

    expect(startEv).toBeDefined();
    expect(endEv).toBeDefined();
    expect(noticeEv).toBeDefined();
    const startData = startEv!.data as JobStartEventData;
    const endData = endEv!.data as JobEndEventData;
    // 核心不变量：jobId 等于 job/start 的 seq 形，且 start < end < subagent-settled 通知
    expect(startData.jobId).toBe(`job-${startEv!.seq}`);
    expect(startEv!.seq).toBeLessThan(endEv!.seq);
    expect(endEv!.seq).toBeLessThan(noticeEv!.seq);
    expect(endData.status).toBe('completed');
    expect(endData.childSessionId).toBeTruthy();

    const noticeCountBeforeRestart = parent.driver.session
      .events()
      .filter(
        (e) =>
          e.type === 'user/message' &&
          (e.data as { dedupeKey?: string }).dedupeKey === jobSettledDedupeKey(startData.jobId),
      ).length;
    expect(noticeCountBeforeRestart).toBe(1);
    await boot1.runtime.shutdown();

    // 跨重启重开父会话：走分支 ① 幂等零重投、零新 job/end
    const faux2 = fauxProvider({ provider: 'faux-jb', models: [{ id: 'm1' }] });
    const boot2 = await assembleHostStack({
      runtime: { dataDir },
      noPlugins: true,
      debug: false,
      version: 'test',
      providers: [faux2.provider],
      model: 'faux-jb/m1',
      env: {},
    });
    expect(boot2.ok).toBe(true);
    if (!boot2.ok) return;
    try {
      const reopened = boot2.stack.manager.open(parent.sessionId);
      await new Promise((res) => setTimeout(res, 50));
      const evsAfter = reopened.driver.session.events();
      expect(evsAfter.filter((e) => e.type === JOB_LEDGER_END_EVENT)).toHaveLength(1);
      expect(
        evsAfter.filter(
          (e) =>
            e.type === 'user/message' &&
            (e.data as { dedupeKey?: string }).dedupeKey === jobSettledDedupeKey(startData.jobId),
        ),
      ).toHaveLength(1);
    } finally {
      await boot2.runtime.shutdown();
    }
  });
});
