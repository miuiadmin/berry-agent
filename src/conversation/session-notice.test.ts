/**
 * 会话级宿主通知 append + collect 测试（挖掘 53 轮件 C——05 §1.1
 * `session/notice` 行「写入者 = host 装配位通知腿」的兑现；升级提示首例）。
 *
 * 纪律：纯逻辑层（SessionLog 真实现——组合根口径）；collectModelChanges
 * 同构（52 轮件 B 先例）——append 面 fail-loud / collect 面 fail-open 分立。
 *
 * 覆盖锁：
 *  - 通知 → durable 事件 append（词 session/notice + 载荷 {level, text}）
 *    + 尾锚返回值（seq = events().length - 1——次序倒置律消费位）；
 *  - append 坏形 fail-loud 两态（level 出四档闭集 / text 非串——
 *    SESSION_NOTICE_PAYLOAD_INVALID 不入账）；
 *  - collect 全序列升序（seq 归位锚——transcript 重建腿数据形）；
 *  - collect 坏形防御跳过（呈现面 fail-open——collectModelChanges 同律）；
 *  - collect 遮蔽跳过（occludedSeqs 单源——压缩窗口内通知随消息遮蔽消失）；
 *  - resume 重放恢复（事件前缀 seed 形——冷启动 collect 同集）；
 *  - 血缘 notice 豁免压缩遮蔽（07 篇 L283 追注——Wave 7 首轮冷读 S1：surfaceOp
 *    窗口内仍保留 / 首次压缩真跑后仍在；同窗口普通通知语义不变）。
 */
import { describe, expect, it } from 'vitest';
import { BaseError, type NotifyLevel } from '../contracts/index.js';
import { occludedSeqs, SessionLog } from '../session/index.js';
// 真压缩服务（规范追注回归锁形——「续写数轮触发首次压缩」须走真规划而非手写 surfaceOp）；
// 跨模块 import 走测试文件豁免律
import { createCompactionService } from '../compaction/index.js';
import { appendForkLineageNotice } from './fork-lineage.js';
import { appendSessionNotice, collectSessionNotices } from './session-notice.js';

/** 抓错误码（session-model.test 同款——BaseError 码位断言形） */
function catchCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof BaseError ? e.code : `非 BaseError：${String(e)}`;
  }
  return undefined;
}

describe('会话级宿主通知面 notice · append + collect（conversation 件）', () => {
  it('通知 → durable 事件 append：词 session/notice + 载荷 {level, text}，返回值 = 尾锚 seq', () => {
    const log = new SessionLog({ sessionId: 's-nt-append' });
    const seq = appendSessionNotice(log, 'info', '新版本可用');
    const events = log.events();
    expect(seq).toBe(events.length - 1); // 尾锚（append 即数组尾推）
    const appended = events.filter((event) => event.type === 'session/notice');
    expect(appended).toHaveLength(1);
    expect(appended[0]!.seq).toBe(seq);
    expect((appended[0]!.data as { level: string }).level).toBe('info');
    expect((appended[0]!.data as { text: string }).text).toBe('新版本可用');
  });

  it('append 坏形 fail-loud 两态：SESSION_NOTICE_PAYLOAD_INVALID（level 出四档闭集 / text 非串——不入账）', () => {
    const log = new SessionLog({ sessionId: 's-nt-bad-append' });
    // level 出闭集（NotifyLevel 四值外的串 + 非串两形）
    expect(catchCode(() => appendSessionNotice(log, 'fatal' as NotifyLevel, '文案'))).toBe(
      'SESSION_NOTICE_PAYLOAD_INVALID',
    );
    expect(catchCode(() => appendSessionNotice(log, 42 as unknown as NotifyLevel, '文案'))).toBe(
      'SESSION_NOTICE_PAYLOAD_INVALID',
    );
    // text 非串
    expect(catchCode(() => appendSessionNotice(log, 'info', null as unknown as string))).toBe(
      'SESSION_NOTICE_PAYLOAD_INVALID',
    );
    // 坏形不入账——日志零 session/notice 事件
    expect(log.events().filter((event) => event.type === 'session/notice')).toHaveLength(0);
  });

  it('四档全过（info/success/warn/error 皆合法载荷）+ collect 全序列升序；非本词事件零混入', () => {
    const log = new SessionLog({ sessionId: 's-nt-collect' });
    log.append('user/message', { content: '前置零混入锚' });
    appendSessionNotice(log, 'info', '一');
    appendSessionNotice(log, 'success', '二');
    appendSessionNotice(log, 'warn', '三');
    appendSessionNotice(log, 'error', '四');
    const entries = collectSessionNotices(log.events());
    expect(entries.map((entry) => [entry.level, entry.text])).toEqual([
      ['info', '一'],
      ['success', '二'],
      ['warn', '三'],
      ['error', '四'],
    ]);
    expect(entries[0]!.seq).toBeLessThan(entries[3]!.seq); // 升序
  });

  it('collect 坏形防御跳过（呈现面 fail-open——level 出闭集 / text 非串 / 异型载荷，collectModelChanges 同律）', () => {
    const log = new SessionLog({ sessionId: 's-nt-collect-bad' });
    appendSessionNotice(log, 'info', '良形一');
    log.append('session/notice', { level: 'fatal', text: '坏档位' }); // level 出闭集
    log.append('session/notice', { level: 'warn' }); // text 缺席（undefined 非串）
    log.append('session/notice', '异型载荷'); // 非对象形
    appendSessionNotice(log, 'error', '良形二');
    const entries = collectSessionNotices(log.events());
    // 坏形跳过不炸——呈现重建面收到的是干净子集（fail-loud 归 append 面）
    expect(entries.map((entry) => entry.text)).toEqual(['良形一', '良形二']);
  });

  it('collect 遮蔽跳过（occludedSeqs 单源——压缩窗口内通知随消息遮蔽同语义消失）', () => {
    const log = new SessionLog({ sessionId: 's-nt-occluded' });
    const seqA = appendSessionNotice(log, 'info', '窗口前通知');
    const seqB = appendSessionNotice(log, 'warn', '窗口内通知');
    // 压缩面：surfaceOp 区间遮蔽 seqB（通知在遮蔽窗口内——随窗口内容消失）
    log.append('compaction/start', { surface: 1 }, { surfaceOp: { op: 'replace', start: seqB, end: seqB } });
    log.append('compaction/end', {});
    const entries = collectSessionNotices(log.events());
    expect(entries.map((entry) => entry.seq)).toEqual([seqA]); // 遮蔽位跳过
  });

  it('resume 重放恢复：事件前缀 seed 新 SessionLog → collect 同集（重启形）', () => {
    const original = new SessionLog({ sessionId: 's-nt-resume' });
    appendSessionNotice(original, 'info', '新版本可用');
    // 重启形：活体日志事件前缀 → 新 SessionLog seed 重放（冷启动恢复 = collect 重扫）
    const replayed = new SessionLog({ sessionId: 's-nt-resume-2', seed: [...original.events()] });
    const entries = collectSessionNotices(replayed.events());
    expect(entries.map((entry) => entry.text)).toEqual(['新版本可用']);
  });

  /* ---- 血缘 notice 豁免压缩遮蔽（07 篇 L283 追注——Wave 7 泳道 1 首轮独立冷读 S1 带出） ---- */

  /** 分叉子会话日志形：种子前缀（一轮）+ end-seed → 血缘 notice → 续写五轮 */
  function forkedLogWithContinuation(sessionId: string): { log: SessionLog; lineageSeq: number; seedLength: number } {
    const source = new SessionLog({ sessionId: `${sessionId}-source` });
    source.append('turn/start', {});
    source.append('user/message', { content: '父问', source: 'user' });
    source.append('assistant/message', { content: [{ type: 'text', text: '父答' }] });
    source.append('turn/end', { reason: 'completed' });
    const seed = [...source.events()];
    seed.push({ type: 'session/end-seed', seq: seed.length, time: seed[seed.length - 1]!.time, data: {} });
    const log = new SessionLog({
      sessionId,
      seed,
      lineage: { parentId: source.sessionId, seedLength: seed.length, origin: 'fork' },
    });
    const lineageSeq = appendForkLineageNotice(log, { parentId: source.sessionId, parentTitle: '父问' });
    for (let i = 1; i <= 5; i += 1) {
      log.append('turn/start', {});
      log.append('user/message', { content: `续写 ${i}`, source: 'user' });
      log.append('assistant/message', { content: [{ type: 'text', text: `续答 ${i}` }] });
      log.append('turn/end', { reason: 'completed' });
    }
    return { log, lineageSeq, seedLength: seed.length };
  }

  it('血缘 notice 豁免压缩遮蔽：携良形 lineage 结构位的 notice 落在 surfaceOp 遮蔽窗口内仍被 collect 保留；同窗口内普通通知照旧跳过、坏形 lineage 视同缺席照旧跳过（修前红：血缘随窗口归 []）', () => {
    const log = new SessionLog({ sessionId: 's-nt-lineage-exempt' });
    const seqA = appendSessionNotice(log, 'info', '窗口前通知');
    const seqLineage = appendForkLineageNotice(log, { parentId: 'parent-0199abcd-1111', parentTitle: '父题' });
    const seqBad = log.append('session/notice', { level: 'info', text: '坏形血缘', lineage: { parentId: 42 } });
    const seqPlain = appendSessionNotice(log, 'warn', '窗口内普通通知');
    // 压缩面：surfaceOp 区间遮蔽 [seqLineage, seqPlain]
    log.append('compaction/start', { surface: 1 }, { surfaceOp: { op: 'replace', start: seqLineage, end: seqPlain } });
    log.append('compaction/end', {});
    // 对照：遮蔽集确含各位（豁免是 collect 的主动保留，非窗口未覆盖）
    expect(occludedSeqs(log.events()).has(seqLineage)).toBe(true);
    expect(occludedSeqs(log.events()).has(seqPlain)).toBe(true);
    const entries = collectSessionNotices(log.events());
    expect(entries.map((entry) => entry.seq)).toEqual([seqA, seqLineage]);
    expect(entries[1]!.lineage).toEqual({ parentId: 'parent-0199abcd-1111', parentTitle: '父题' });
    expect(seqBad.seq).toBeGreaterThan(seqLineage); // 坏形位在窗口内且已跳过（上表无其 seq）
  });

  it('首次压缩后血缘 notice 仍在（07 篇 L283 追注回归锁形：前缀一轮 + end-seed + 血缘 notice + 续写数轮触发首次压缩）：真 createCompactionService 阈值路规划越过非 turn 体事件（end-seed 与血缘 notice 不被遮蔽——2026-12-05 第五形批注「非 turn 体事件」勘正），collect 保留该条（转录重建腿经 noticesOf 消费本读面——血缘块重画仍在；修前红：collect 归 []；遮蔽覆盖血缘位的形由上一例（同件直接构造例）锁住）', async () => {
    const { log, lineageSeq, seedLength } = forkedLogWithContinuation('s-nt-forked');
    expect(lineageSeq).toBe(seedLength); // 05 §5.2 露头契约：血缘 notice 是种子后首条新事件
    const validSummaryText = [
      '1. 任务概述：整理当前分叉会话的背景、目标与边界条件，确保血缘通知与续写上下文清晰可追溯。',
      '2. 关键决策：维持非 turn 体事件不入遮蔽区间的规划纪律，压缩块起点越过 end-seed 与血缘 notice。',
      '3. 未竟事项：核对压缩落账后 collectSessionNotices 仍保留血缘通知并正确还原父会话标识。',
      '4. 工具与文件痕迹：已验证会话日志事件序列、遮蔽区间起止 seq 及转录重建消费读面保持一致。',
      '5. 下一步建议：继续执行后续回归断言并确认全仓测试与门禁全绿，确保变更无任何隐式漂移。',
      '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：所有接口契约、事件落账顺序、遮蔽区间边界与回归验证目标均已同步确认，后续执行可直接基于本摘要承接推进。附加核查清单：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸（空拒与截断拒与过短拒与模板拒）、连续失败指数冷却与强制截断最旧轮次降级路均按既定规范保持完整一致性，确保本测试夹具正文稳健满足五段结构与最小字符下限要求且远低于两倍预算上限。',
    ].join('\n');
    const service = createCompactionService({
      channel: { complete: async () => ({ text: validSummaryText }) },
      config: { cooldownMs: 0 },
      warn: () => undefined,
    });
    service.handleRunSettled({ log, usage: { input: 100_000, contextWindow: 200_000 } });
    await service.drain();
    // 前置：首次压缩真发生。规划起点越过非 turn 体事件（05 §2.1 边缘纪律段 2026-12-05
    // 第五形批注「非 turn 体事件」勘正——end-seed 与血缘 notice 皆不属任何 durable turn）：
    // 血缘 notice 不落在压缩窗口内、不被遮蔽（规划器恒不覆盖非 turn 体事件）
    const surface = log.eventsOfType('compaction/surface')[0];
    expect(surface?.surfaceOp).toBeDefined();
    expect(surface!.surfaceOp!.start).toBe(lineageSeq + 1);
    expect(occludedSeqs(log.events()).has(lineageSeq)).toBe(false);
    // 断言面：压缩落账后 collect 仍保留血缘 notice（结构位随行）
    const entries = collectSessionNotices(log.events());
    expect(entries.map((entry) => [entry.seq, entry.level])).toEqual([[lineageSeq, 'info']]);
    expect(entries[0]!.text).toBe('分叉自 父问 (s-nt-for)'); // 短 id = 父 id 8 位前缀
    expect(entries[0]!.lineage).toEqual({ parentId: 's-nt-forked-source', parentTitle: '父问' });
  });
});
