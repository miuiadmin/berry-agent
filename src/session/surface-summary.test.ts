/**
 * 生效摘要载体 seq 集回归锁（批 D·⑤——07 篇 §4.1 分隔行词条行尾 2026-12-05 批注
 * 「分隔行只为生效摘要载体呈现」+ 主控裁定注「读法甲并单源化」）。
 *
 * effectiveSummarySeqsOf = 全日志 `compaction/surface` 的 `summarySeq` 集——呈现层
 * 分隔行判据的唯一输入（TUI 重建路 / TUI 直播路 / webui 桥三消费位共调；孤儿摘要
 * 载体〔摘要已落而遮蔽指令未落〕不在集内）。修前红：session 公开面无此纯函数。
 *
 * 纪律：SessionLog 全真（纯内存）；无 mock。
 */
import { describe, expect, it } from 'vitest';
import type { SessionEvent } from '../contracts/index.js';
import { SessionLog, effectiveSummarySeqsOf, recoverClosers } from './index.js';

/** 两轮对话日志（user / assistant 交替——载体与遮蔽区间夹具基座） */
function twoTurnLog(sessionId = 's-surface'): SessionLog {
  const log = new SessionLog({ sessionId });
  for (const text of ['第一问', '第二问']) {
    log.append('turn/start', {});
    log.append('user/message', { content: text, source: 'user' });
    log.append('assistant/message', { content: [{ type: 'text', text: `答:${text}` }] });
    log.append('turn/end', { reason: 'completed' });
  }
  return log;
}

/** 摘要载体速写（fiveStep 步 3 形：前缀 + 正文 + source=compaction） */
function appendCarrier(log: SessionLog, text = '[COMPACTION-SUMMARY] 摘要正文'): number {
  return log.append('user/message', { content: text, source: 'compaction' }).seq;
}

/** 遮蔽指令速写（fiveStep 步 4 形——载荷四件；信封经 append 的 options 直携，不走正门） */
function appendSurface(log: SessionLog, summarySeq: number, start: number, end: number): void {
  const sourceEventSeqs: number[] = [];
  for (let seq = start; seq <= end; seq++) sourceEventSeqs.push(seq);
  sourceEventSeqs.push(summarySeq);
  log.append(
    'compaction/surface',
    { summarySeq, occludedMessages: 2, occludedChars: 42, ccrHash: 'abcdef0123456789' },
    { surfaceOp: { op: 'replace', start, end }, sourceEventSeqs },
  );
}

describe('effectiveSummarySeqsOf 生效摘要载体 seq 集（批 D·⑤）', () => {
  it('生效载体入集：载体被一条 compaction/surface 的 summarySeq 引用（五步之四已落账）', () => {
    const log = twoTurnLog();
    const summarySeq = appendCarrier(log);
    appendSurface(log, summarySeq, 0, 6);
    expect(effectiveSummarySeqsOf(log.events())).toEqual(new Set([summarySeq]));
  });

  it('孤儿摘要载体不入集：摘要已落而遮蔽指令未落（成对写序崩溃窗 / 正门拒写形）——修前红：呈现层按载体本体出分隔行', () => {
    const log = twoTurnLog();
    appendCarrier(log, '[COMPACTION-SUMMARY] 孤摘要——遮蔽指令未落');
    expect(effectiveSummarySeqsOf(log.events())).toEqual(new Set());
  });

  it('多次压缩取并集：两条 surface 各引其载体；同族其余词（start / skip / end / fallback）不供数', () => {
    const log = twoTurnLog();
    const first = appendCarrier(log, '[COMPACTION-SUMMARY] 第一次摘要');
    appendSurface(log, first, 0, 3);
    log.append('compaction/end', { reason: 'completed', occludedMessages: 2, occludedChars: 42 });
    const second = appendCarrier(log, '[COMPACTION-SUMMARY] 第二次摘要');
    appendSurface(log, second, 4, 8);
    // 干扰项：同族词在场不改变集合（判据只认 compaction/surface）
    log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    log.append('compaction/skip', { gate: 'cooldown', basis: 'usage', estTokens: 1, effectiveWindow: 2, remainMs: 3 });
    log.append('compaction/fallback', { source: 'plugin:p', stage: 'throw', error: 'x' });
    expect(effectiveSummarySeqsOf(log.events())).toEqual(new Set([first, second]));
  });

  it('坏形防御：data 缺席 / summarySeq 非数 / 负数 / 小数 / NaN / Infinity——跳过不抛；空日志空集', () => {
    expect(effectiveSummarySeqsOf([])).toEqual(new Set());
    const events = [
      { type: 'compaction/surface', data: null },
      { type: 'compaction/surface', data: {} },
      { type: 'compaction/surface', data: { summarySeq: '7' } },
      { type: 'compaction/surface', data: { summarySeq: -1 } },
      { type: 'compaction/surface', data: { summarySeq: 1.5 } },
      { type: 'compaction/surface', data: { summarySeq: Number.NaN } },
      { type: 'compaction/surface', data: { summarySeq: Number.POSITIVE_INFINITY } },
      { type: 'compaction/surface', data: { summarySeq: 9 } },
      { type: 'user/message', data: { summarySeq: 11, source: 'compaction' } },
    ] as unknown as readonly SessionEvent[];
    expect(effectiveSummarySeqsOf(events)).toEqual(new Set([9]));
  });

  it('存量会话重开形：崩溃窗孤儿块经恢复协议合成 end(aborted) 收形后仍不在集（不迁移、自然不出分隔行）', () => {
    // 第一块：完整四件（start → 载体 → surface → end completed）
    const log = twoTurnLog();
    const effective = appendCarrier(log);
    appendSurface(log, effective, 0, 3);
    log.append('compaction/end', { reason: 'completed', occludedMessages: 2, occludedChars: 42 });
    // 第二块：崩溃窗孤儿（start → 载体即断——遮蔽指令未落）
    log.append('compaction/start', { reason: 'threshold', willRetry: true, summarizer: 'host' });
    const orphan = appendCarrier(log, '[COMPACTION-SUMMARY] 崩溃窗孤儿摘要');
    // 重开：恢复协议 recoverClosers → appendSynthetic（05 §4——合成物同权入日志）
    const reopened = new SessionLog({ sessionId: 's-reopen', seed: log.events() });
    for (const draft of recoverClosers(log.events())) reopened.appendSynthetic(draft);
    // 合成物在场自证：未闭合压缩对确已收形
    expect(
      reopened
        .events()
        .filter((event) => event.type === 'compaction/end')
        .map((event) => event.data),
    ).toEqual([{ reason: 'completed', occludedMessages: 2, occludedChars: 42 }, { reason: 'aborted' }]);
    const seqs = effectiveSummarySeqsOf(reopened.events());
    expect(seqs).toEqual(new Set([effective]));
    expect(seqs.has(orphan)).toBe(false);
    // 载体仍在投影（模型面照旧同视普通 user/message——05 §4 既定条款不迁移）
    expect(reopened.projection().some((m) => m.seq === orphan)).toBe(true);
  });
});
