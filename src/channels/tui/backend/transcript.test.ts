/**
 * LiveTranscript 渲染归约测试（批 10e-1——纯逻辑零 IO）。
 *
 * 覆盖：流式两段（开槽/直换/定稿换装）、流式单槽守卫、唯一渲染源律
 * （tool_execution_* 正文零渲染）、非聚焦摘要行分档、投影重建、帽卸载。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ansiColor,
  color256,
  colorRgb,
  CellGrid,
  rgbChannels,
  sanitizeDisplayText,
  stringWidth,
  type CellStyle,
} from '../../engine/index.js';
import type { TodoItem } from '../../types.js';
import type { AgentEvent } from '../../../agent/index.js';
import type { AgentMessage, AssistantMessage, NotifyLevel } from '../../../contracts/index.js';
import { ccrMarkerLine } from '../../../contracts/index.js';
import {
  contrastRatio,
  DARK_PALETTE,
  LIGHT_PALETTE,
  overlayBoard,
  resolveTheme,
  DEFAULT_THEME,
} from '../theme/index.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import type { LinkRenderContext } from '../markdown/link-display.js';
import { DIM_STYLE } from '../markdown/layout.js';
import type { ToolCardGroupData } from '../blocks/tool-card.js';
import { renderThinkingStyledLines } from '../blocks/thinking.js';
import {
  centerTruncatePath,
  dialogueBlockCount,
  forkEditAnchorsOf,
  HISTORY_PAGE_MESSAGES,
  LiveTranscript,
  renderBlockLines,
  renderBlockStyledLines,
  renderSlotTailLines,
  renderSlotTailStyledLines,
  shortIdOf,
  sliceHistoryWindow,
  slotLineCount,
  stableSlotLineCount,
  TRANSCRIPT_BLOCK_CAP,
  type CompactionSurfaceMarker,
  type TranscriptBlock,
} from './transcript.js';
import {
  buildSgr,
  capStyledLine,
  docRowToStyledLine,
  gridRowToStyled,
  styledLineToAnsi,
  type StyledLine,
} from './ansi-rows.js';

/** 自定义板 success / error 显式 rgb（主题 × 状态合流批——消费位覆写随行锁共用；与内置 ANSI 2 / 1 异值可辨） */
const customErrorTheme = () =>
  resolveTheme(overlayBoard(DARK_PALETTE, { success: { r: 1, g: 2, b: 3 }, error: { r: 4, g: 5, b: 6 } }), 'truecolor');

/** 直构槽块（测试速构——思考面缺席位 = 零思考槽形，批 10i 字段族全数到场） */
const slotOf = (epoch: number, text: string, doc: StreamingMarkdown | null): TranscriptBlock => ({
  kind: 'streaming',
  epoch,
  text,
  doc,
  thinking: '',
  thinkingDoc: null,
  thinkingSettled: false,
  thinkingExpanded: false,
  thinkingStartAt: null,
  thinkingSettledAt: null,
  theme: DEFAULT_THEME,
  toggleHint: 'ctrl+t',
});

/* ---------------- 消息工厂 ---------------- */

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

function userMsg(text: string, source?: string): AgentMessage {
  return { role: 'user', content: text, timestamp: 1, ...(source !== undefined ? { source: source as never } : {}) };
}

function assistantMsg(
  text: string,
  toolCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [],
  thinking = '',
  /** 失败终态位（P0 静默链修复批）——在场时落 stopReason=error + errorMessage */
  errorMessage?: string,
): AssistantMessage {
  return {
    role: 'assistant',
    content: [
      ...(thinking !== '' ? [{ type: 'thinking' as const, thinking }] : []),
      ...(text !== '' ? [{ type: 'text' as const, text }] : []),
      ...toolCalls.map((call) => ({ type: 'toolCall' as const, ...call })),
    ],
    usage,
    stopReason: errorMessage !== undefined ? 'error' : 'stop',
    ...(errorMessage !== undefined ? { errorMessage } : {}),
    timestamp: 1,
  };
}

function toolResultMsg(
  text: string,
  over: { isError?: boolean; details?: unknown; toolCallId?: string } = {},
): AgentMessage {
  return {
    role: 'toolResult',
    toolCallId: over.toolCallId ?? 'tc1',
    toolName: 'read',
    content: text !== '' ? [{ type: 'text', text }] : [],
    isError: over.isError ?? false,
    timestamp: 1,
    ...(over.details !== undefined ? { details: over.details } : {}),
  };
}

function apply(t: LiveTranscript, event: AgentEvent, focused = true): void {
  t.applyEvent({ sessionId: 'sess-aaaaaaaaaa', event }, focused);
}

/* ---------------- 聚焦归约 ---------------- */

describe('LiveTranscript 聚焦归约', () => {
  it('message_start 开流式槽（空文本 streaming 末块——直推档携 StreamingMarkdown）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.snapshot).toHaveLength(1);
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot).toMatchObject({ kind: 'streaming', epoch: 1, text: '' });
    expect(slot.doc).toBeInstanceOf(StreamingMarkdown); // markdown 直推档随槽建
  });

  it('message_update 槽文本直换（partial 完整快照非追加——doc 同步增量装配）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('你好') });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('你好，世界') });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]).toMatchObject({ kind: 'streaming', epoch: 1, text: '你好，世界' });
    // doc 与 text 同源（直推档非装饰位——渲染面真消费）
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(renderBlockLines(slot, 20, false)[0]).toContain('你好，世界'); // R-1 豁免位——内容行即首行
  });

  it('assistant message_update 无槽自动开槽（R134——切回在飞会话续流，epoch 递增，再 message_end 配对定稿）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('续流片段') });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]).toMatchObject({ kind: 'streaming', epoch: 1, text: '续流片段' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('续流片段完整') });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]).toMatchObject({ kind: 'streaming', epoch: 1, text: '续流片段完整' });
    apply(t, { type: 'message_end', message: assistantMsg('续流片段完整') });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]).toMatchObject({ kind: 'markdown' });
    expect(renderBlockLines(t.snapshot[0]!, 40, false)[0]).toContain('续流片段完整');
  });

  it('user 角色 message_update 无槽零效果（R134——配对守卫收窄到 assistant）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_update', role: 'user', partial: userMsg('用户更新') });
    expect(t.snapshot).toHaveLength(0);
  });

  it('message_end 定稿换装：摘槽 → markdown 块；toolCall 入在飞账不落行（批 10i R4——直播路在飞期零正文行）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('部分') });
    apply(t, {
      type: 'message_end',
      message: assistantMsg('看 `npm test`', [{ id: 'tc1', name: 'read', arguments: { path: 'a.ts' } }]),
    });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]!).toMatchObject({ kind: 'markdown' });
  });

  it('message_end 空文本带 toolCall → 零块（在飞账不落行、无空 markdown 块）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'tc1', name: 'ls', arguments: {} }]) });
    expect(t.snapshot).toEqual([]);
  });

  it('message_end errorMessage 非空 → 错误块落位（P0 静默点①——失败终态正文可见）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, {
      type: 'message_end',
      message: assistantMsg('半途文本', [], '', 'Provider is not configured: anthropic'),
    });
    const blocks = t.snapshot;
    // 错误块在场（✗ 前缀 + error 语义色整行）；text 块照常渲染、错误块追加于其后
    const err = blocks.find((b) => b.kind === 'error');
    expect(err).toBeDefined();
    const lines = renderBlockStyledLines(err!, 40, false); // R-1 豁免位
    expect(lines.some((line) => line.plain.includes('Provider is not configured'))).toBe(true);
    expect(lines[0]!.runs.length).toBeGreaterThan(0); // 前景样式整行在场
    expect(blocks.find((b) => b.kind === 'markdown')).toBeDefined();
    // 块序：markdown 在前、error 收尾（正文先行错误收尾）
    expect(blocks.findIndex((b) => b.kind === 'markdown')).toBeLessThan(blocks.indexOf(err!));
  });

  it('投影重建（repaint）：errorMessage 非空同样落错误块（直播/repaint 两路同源）', () => {
    const t = new LiveTranscript();
    t.loadProjection([userMsg('问'), assistantMsg('', [], '', 'Provider is not configured: anthropic')]);
    expect(t.snapshot.some((b) => b.kind === 'error')).toBe(true);
  });

  it('错误块 JSON 可读化（界面美化役批⑦——401/403 裸 JSON 体先摘要后原文）', () => {
    // error.message 嵌套形：引导语收编为摘要前缀、message 字段成首行可读摘要
    const text = 'Provider 401: {"error":{"message":"Incorrect API key provided","type":"invalid_request_error"}}';
    const styled = renderBlockStyledLines({ kind: 'error', text, theme: DEFAULT_THEME }, 100, false); // R-1 豁免位
    expect(styled[0]!.plain).toBe('✗ Provider 401：Incorrect API key provided');
    // 原文随后保留（折行展开可见——诚实保真不吞原文）
    expect(
      styled
        .slice(1)
        .map((line) => line.plain)
        .join('\n'),
    ).toContain('"error"');
    // 顶层 message 直取形
    const top = renderBlockStyledLines(
      { kind: 'error', text: '{"message":"rate limit exceeded"}', theme: DEFAULT_THEME },
      100,
      false,
    );
    expect(top[0]!.plain).toBe('✗ rate limit exceeded');
    // 无 message 只 status：数值收编为摘要（403 类网关体）
    const statusOnly = renderBlockStyledLines(
      { kind: 'error', text: '{"status":403}', theme: DEFAULT_THEME },
      100,
      false,
    );
    expect(statusOnly[0]!.plain).toBe('✗ 403');
    // 非 JSON / 无可提取字段 = 原样（诚实退原形）
    const plainText = renderBlockStyledLines(
      { kind: 'error', text: '连接超时（30s）', theme: DEFAULT_THEME },
      100,
      false,
    );
    expect(plainText[0]!.plain).toBe('✗ 连接超时（30s）');
    const noField = renderBlockStyledLines({ kind: 'error', text: '{"foo":"bar"}', theme: DEFAULT_THEME }, 100, false);
    expect(noField[0]!.plain).toBe('✗ {"foo":"bar"}');
  });

  it('流式单槽守卫：重开 message_start 先摘旧槽（占位不孤儿滞留——epoch 递增）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('旧') });
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.snapshot).toHaveLength(1);
    expect(t.snapshot[0]).toMatchObject({ kind: 'streaming', epoch: 2, text: '' }); // 新槽新账
  });

  it('setStreamingPlain 降档：当前槽弃 doc 走纯文本（epoch/text 保位——冻结账随换帧作废）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('看 `npm` 命令') });
    t.setStreamingPlain();
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot.doc).toBeNull();
    expect(slot.epoch).toBe(1); // 槽同一性保位（非重开）
    expect(slot.text).toBe('看 `npm` 命令');
    // 降档后渲染 = 纯文本折行（零 ANSI 网格管线）；注⑩ bullet 槽——降档腿与
    // doc 腿同轴（首行 • 续行两空格——热路径与定稿渲染恒一致；R-4 前缀 dim）
    expect(renderBlockLines(slot, 40, false)).toEqual(['\x1b[2m• \x1b[0m看 `npm` 命令']); // R-1 豁免位
  });

  it('setStreamingPlain 无槽零效果（防御）', () => {
    const t = new LiveTranscript();
    expect(() => t.setStreamingPlain()).not.toThrow();
    expect(t.snapshot).toHaveLength(0);
  });

  it('setTheme 换装：后续新建 doc 生效（codeInline 键双板降采可辨）', () => {
    const t = new LiveTranscript();
    t.setTheme(resolveTheme(LIGHT_PALETTE, '16'));
    apply(t, { type: 'message_end', message: assistantMsg('看 `npm` 命令') });
    const doc = (t.snapshot[0] as { kind: 'markdown'; doc: MarkdownDoc }).doc;
    const styled = renderBlockStyledLines({ kind: 'markdown', doc }, 40, false); // R-1 豁免位
    const codeRun = styled[0]!.runs.find((r) => r.style.fg !== undefined);
    expect(codeRun?.style.fg).toBe(ansiColor(6)); // light 板 #1b7c83 @16 → 青 6（dark 板为亮青 14——双板可辨；R-3 cyan 翻档随迁）
  });

  it('user / toolResult 的 message_end 追加对应块', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: userMsg('帮我看下') });
    apply(t, { type: 'message_end', message: toolResultMsg('第 1 行输出\n第 2 行') });
    expect(t.snapshot).toEqual([
      { kind: 'user', text: '帮我看下', theme: DEFAULT_THEME },
      { kind: 'tool-result', brief: '第 1 行输出', toolName: 'read' },
    ]);
  });

  it('toolResult 无文本块 → 占位简述', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: toolResultMsg('') });
    expect(t.snapshot).toEqual([{ kind: 'tool-result', brief: '(无文本输出)', toolName: 'read' }]);
  });

  it('唯一渲染源律：tool_execution_* 与 turn 族正文零渲染', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'turn_start', turn: 1 });
    apply(t, { type: 'tool_execution_start', toolCallId: 'tc1', name: 'read', arguments: {} });
    apply(t, { type: 'tool_execution_update', toolCallId: 'tc1', update: { progress: 1 } });
    apply(t, { type: 'tool_execution_end', toolCallId: 'tc1', result: {} as never });
    apply(t, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    apply(t, { type: 'agent_start' });
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(0);
  });
});

/* ---------------- 非聚焦零呈现（V-0 注①瀑布退役） ---------------- */

describe('LiveTranscript 非聚焦零呈现（TUI 视觉重设计批 V-1 笔2——07 §4.1 V-0 注①聚合律）', () => {
  it('非聚焦 agent_start/agent_end 零摘要行产出（瀑布退役——重试循环不再逐行刷流）', () => {
    const t = new LiveTranscript();
    expect(apply(t, { type: 'agent_start' }, false)).toBeUndefined();
    expect(apply(t, { type: 'agent_end', status: 'completed' }, false)).toBeUndefined();
    expect(apply(t, { type: 'agent_end', status: 'failed' }, false)).toBeUndefined();
    expect(apply(t, { type: 'agent_end', status: 'aborted' }, false)).toBeUndefined();
  });

  it('非聚焦消息族零产出且不建账', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: userMsg('后台会话') }, false);
    expect(t.snapshot).toHaveLength(0);
  });

  it('shortIdOf 取前八位', () => {
    expect(shortIdOf('abcdefgh12345678')).toBe('abcdefgh');
    expect(shortIdOf('短')).toBe('短');
  });
});

/* ---------------- user 块 source 过滤（V-0 注①机器注入族零呈现） ---------------- */

describe('LiveTranscript user 块 source 过滤（批 V-1 笔2——subagent 族注入零呈现归 JobPanel）', () => {
  it('直播路：subagent-settled/approval-pending 注入零 user 块；真用户照常渲染', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: userMsg('结算通知', 'subagent-settled') });
    apply(t, { type: 'message_end', message: userMsg('审批挂起', 'subagent-approval-pending') });
    apply(t, { type: 'message_end', message: userMsg('真用户', 'user') });
    apply(t, { type: 'message_end', message: userMsg('缺省源') });
    const users = t.snapshot.filter((b) => b.kind === 'user');
    expect(users.map((b) => (b as { text: string }).text)).toEqual(['真用户', '缺省源']);
  });

  it('投影路（loadProjection）：同滤——机器注入族不进块账', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('结算通知', 'subagent-settled'),
      userMsg('真用户'),
      userMsg('审批挂起', 'subagent-approval-pending'),
    ]);
    const users = t.snapshot.filter((b) => b.kind === 'user');
    expect(users.map((b) => (b as { text: string }).text)).toEqual(['真用户']);
  });
});

/* ---------------- 压缩时间线分隔行（07 B2 批 2——source='compaction' 载体替换呈现） ---------------- */

/** 摘要载体速构（fiveStep 真实落账形：前缀 + 正文 + CCR 标记段末行——标记行走 contracts ccrMarkerLine 单源构造，格式知识零复刻） */
const compactionCarrier = (markerLine?: string): AgentMessage =>
  userMsg(`[COMPACTION-SUMMARY] 摘要正文${markerLine !== undefined ? `\n\n${markerLine}` : ''}`, 'compaction');

const CARRIER_WITH_MARKER = compactionCarrier(ccrMarkerLine({ hash: 'abcdef0123456789', messages: 5, chars: 287 }));

/** 生效载体（宿主投影拉取腿随带派生位 compactionSurfaceApplied=true——projectionWithSeqOf 产物同构） */
const effectiveCarrier = (carrier: AgentMessage = CARRIER_WITH_MARKER): AgentMessage & CompactionSurfaceMarker => ({
  ...carrier,
  compactionSurfaceApplied: true,
});

describe('LiveTranscript 压缩时间线分隔行（B2 批 2——载体 user 块零呈现替换为分隔行；批 D·⑤ 判据 = 生效载体）', () => {
  it('投影路（loadProjection）：生效载体（派生位 true）出分隔块、user 块零（N 解析自 CCR 标记段末行）', () => {
    const t = new LiveTranscript();
    t.loadProjection([userMsg('压缩前的真用户'), effectiveCarrier(), userMsg('压缩后的真用户')]);
    const users = t.snapshot.filter((b) => b.kind === 'user');
    expect(users.map((b) => (b as { text: string }).text)).toEqual(['压缩前的真用户', '压缩后的真用户']);
    const separators = t.snapshot.filter((b) => b.kind === 'compaction');
    expect(separators).toHaveLength(1);
    expect(separators[0]).toMatchObject({ kind: 'compaction', count: 5 });
  });

  it('批 D·⑤ 孤儿摘要载体不出分隔行（无派生位 = 未被 compaction/surface 引用）、载体零直呈——修前红：按载体本体出分隔行', () => {
    // 孤儿形（摘要已落而遮蔽指令未落——成对写序崩溃窗 / 正门拒写形）：宿主拉取腿不带位
    const t = new LiveTranscript();
    t.loadProjection([userMsg('压缩前的真用户'), CARRIER_WITH_MARKER, userMsg('压缩后的真用户')]);
    expect(t.snapshot.filter((b) => b.kind === 'compaction')).toHaveLength(0); // 修前红锚：改前恰 1
    expect(t.snapshot.filter((b) => b.kind === 'user')).toHaveLength(2); // 载体仍零直呈（V-0 注① source 过滤位）
    // 存量会话重开形：合成 end(aborted) 之后投影同形——同判据自然不出（位仍缺席）
    const reopened = new LiveTranscript();
    reopened.loadProjection([userMsg('问'), CARRIER_WITH_MARKER]);
    expect(reopened.snapshot.filter((b) => b.kind === 'compaction')).toHaveLength(0);
  });

  it('派生位判据严格：false / 位缺席不出；非载体消息带位不出；位只加于 source=compaction 载体', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      { ...CARRIER_WITH_MARKER, compactionSurfaceApplied: false },
      CARRIER_WITH_MARKER, // 位缺席（孤儿形）——不出
      { ...userMsg('真用户'), compactionSurfaceApplied: true },
      { ...userMsg('注入消息', 'subagent-settled'), compactionSurfaceApplied: true },
    ]);
    expect(t.snapshot.filter((b) => b.kind === 'compaction')).toHaveLength(0);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user']); // 只有真用户入块
  });

  it('旧载体降级（CCR 批前历史——无标记段）：count 缺席形（判据仍需生效位在场）', () => {
    const t = new LiveTranscript();
    t.loadProjection([effectiveCarrier(compactionCarrier())]);
    const separators = t.snapshot.filter((b) => b.kind === 'compaction');
    expect(separators).toHaveLength(1);
    expect(separators[0]).toMatchObject({ kind: 'compaction' });
    expect((separators[0] as { count?: number }).count).toBeUndefined();
  });

  it('批 D·⑤ 直播路：载体无 message_end 信封——载体消息事件到达（位缺席）零呈现；分隔块经 appendCompactionSeparator 落（N 取 compaction/surface 的 occludedMessages）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: CARRIER_WITH_MARKER });
    // 修前红锚：改前 message_end 载体即出分隔块（按载体本体判）
    expect(t.snapshot.filter((b) => b.kind === 'compaction')).toHaveLength(0);
    expect(t.snapshot.filter((b) => b.kind === 'user')).toHaveLength(0);
    // 遮蔽指令事件到达（宿主镜像桥消费位 → backend 包装位）→ 分隔块入账
    t.appendCompactionSeparator({ count: 7 });
    const separators = t.snapshot.filter((b) => b.kind === 'compaction');
    expect(separators).toHaveLength(1);
    expect(separators[0]).toEqual({ kind: 'compaction', count: 7 });
    // N 缺席形（载荷无 occludedMessages 的坏形）→ 降级无数字形
    t.appendCompactionSeparator({});
    expect(t.snapshot.filter((b) => b.kind === 'compaction')[1]).toEqual({ kind: 'compaction' });
  });

  it('防御位：生效位在场的载体消息事件（message_end）按重建路同判据落分隔块——直播路 today 不可达，两路同判据恒一致', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: effectiveCarrier() });
    expect(t.snapshot.filter((b) => b.kind === 'compaction')).toEqual([{ kind: 'compaction', count: 5 }]);
    expect(t.snapshot.filter((b) => b.kind === 'user')).toHaveLength(0); // 载体仍零直呈
  });

  it('批 D·⑤ 直播腿分隔块槽感知归位：流式槽在场时落槽之前一位（槽恒居尾不变式——appendModelChange 同形）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式中') });
    t.appendCompactionSeparator({ count: 2 });
    expect(t.isSlotOpen).toBe(true);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['compaction', 'streaming']);
    // 槽关闭期常序尾落
    apply(t, { type: 'message_end', message: assistantMsg('定稿') });
    t.appendCompactionSeparator({ count: 3 });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['compaction', 'markdown', 'compaction']);
  });

  it('渲染：dim 分隔行（N 形 / 降级形）── 回合记账线族同款', () => {
    expect(renderBlockStyledLines({ kind: 'compaction', count: 5 }, 80, false)).toEqual([
      // R-1 豁免位
      { plain: '── 已压缩 5 条对话 ──', runs: [{ start: 0, end: '── 已压缩 5 条对话 ──'.length, style: DIM_STYLE }] },
    ]);
    expect(renderBlockStyledLines({ kind: 'compaction' }, 80, false)).toEqual([
      { plain: '── 已压缩 ──', runs: [{ start: 0, end: '── 已压缩 ──'.length, style: DIM_STYLE }] },
    ]);
  });
});

/* ---------------- 起跑回执卡体抑制（V-0 注①——background 委派） ---------------- */

describe('LiveTranscript 起跑回执卡体抑制（批 V-1 笔2——background agent 卡体空、卡头保留）', () => {
  it('background agent 调用 → 卡体零行（起跑回执退役入面板行——模型面结果文本不动）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'agent', arguments: { prompt: 'x', background: true } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('子代理「调研」已转后台运行', { toolCallId: 'tc1' }) });
    const card = t.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card).toBeDefined();
    expect(card.name).toBe('agent'); // 卡头保留（调用可辨）
    expect(card.body).toEqual([]); // 卡体零行——正文流零过程事件
  });

  it('对照：one-shot agent / 普通工具卡体照常（抑制面 = background 委派族恰一形）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'agent', arguments: { prompt: 'x' } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('调研结论正文', { toolCallId: 'tc1' }) });
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc2', name: 'read', arguments: { path: 'a.ts' } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('文件内容', { toolCallId: 'tc2' }) });
    apply(t, { type: 'agent_end', status: 'completed' }); // read 入探索窗——收口补落单卡（N=1 < 2）
    const cards = t.snapshot.filter((b) => b.kind === 'tool-card') as Array<
      Extract<TranscriptBlock, { kind: 'tool-card' }>
    >;
    expect(cards[0]!.body.length).toBeGreaterThan(0); // one-shot 结果正文照常
    expect(cards[1]!.body.length).toBeGreaterThan(0); // 普通工具照常
  });
});

/* ---------------- 投影重建与帽 ---------------- */

describe('LiveTranscript 投影重建与帽', () => {
  it('loadProjection 重建 user/assistant/toolResult 三形（批 10i R4——配对落卡，直播/repaint 同构）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('问题'),
      assistantMsg('**答**', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x', path: 'y' } }]),
      toolResultMsg('命中 3 处'),
    ]);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'markdown', 'tool-card']);
    expect(t.snapshot[1]).toMatchObject({ kind: 'markdown' });
    expect(t.snapshot[2]).toMatchObject({
      kind: 'tool-card',
      name: 'grep',
      brief: '(模式=x, 路径=y)',
      status: 'success',
      diff: false,
    });
  });

  it('repaint 路工具卡行号对称存续（挖掘 45 轮件 D——投影带 details → diffStartLines 在场）', () => {
    // 链路锁：reseed 从投影 meta 还原 details（reseed.test 对称 it 的红锚）→
    // loadProjection 透传 buildToolCard → extractDiffStartLines 取值——repaint
    // 后工具卡 diff 行号与直播路同源在场
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('改一下'),
      assistantMsg('', [
        {
          id: 'tcE',
          name: 'edit',
          arguments: { patch: '*** Begin Patch\n*** Update File: a.ts\n-old\n+new\n*** End Patch' },
        },
      ]),
      toolResultMsg('补丁已应用（1 个操作）：', {
        toolCallId: 'tcE',
        details: { operations: [{ op: 'update', path: 'a.ts', startLine: 7 }] },
      }),
    ]);
    const card = t.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.diff).toBe(true);
    expect(card.diffStartLines).toEqual([7]); // 工具卡行号在场——details 消费链契约锁
  });

  it('loadProjection 自定义角色宽容跳过', () => {
    const t = new LiveTranscript();
    t.loadProjection([{ role: 'memory/recall', content: { q: 1 }, timestamp: 1 }, userMsg('问题')]);
    expect(t.snapshot).toEqual([{ kind: 'user', text: '问题', theme: DEFAULT_THEME }]);
  });

  it('argsBrief 键位中文化 + 白名单扩容（07 §4.1 V-0 注⑤参数签名键位——prompt/background 入列）', () => {
    // 修前红锚：agent 调用 brief = '(prompt)'（prompt 非白名单只键名）+ background
    // 缺席——裸英文签名形；键位映射后「任务=… 后台=true」人读形
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('去查'),
      assistantMsg('', [{ id: 'tcA', name: 'agent', arguments: { prompt: '扫描全库找 TODO', background: true } }]),
      toolResultMsg('已派发', { toolCallId: 'tcA' }),
    ]);
    const card = t.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.brief).toContain('任务=扫描全库找 TODO');
    expect(card.brief).toContain('后台=true');
    expect(card.brief).not.toContain('prompt');
    expect(card.brief).not.toContain('background');
    // 非内建工具（插件注册名——R17 之二）：参数简述改紧凑 JSON 值形（修前 `(region)` 键名形必红）
    const t2 = new LiveTranscript();
    t2.loadProjection([
      userMsg('去查'),
      assistantMsg('', [{ id: 'tcB', name: 'custom_probe', arguments: { region: 'ap' } }]),
      toolResultMsg('ok', { toolCallId: 'tcB' }),
    ]);
    const card2 = t2.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card2.brief).toBe('({"region":"ap"})');
  });

  it('非内建工具卡头参数简述（R17 之二——exec-diff-026）：`__` 复合名 / 插件注册名走紧凑 JSON（帽 60 列），内建族白名单形不动', () => {
    const briefOf = (name: string, args: Record<string, unknown>): string => {
      const t = new LiveTranscript();
      t.loadProjection([assistantMsg('', [{ id: 'tc', name, arguments: args }])]);
      return (t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-call' }>).brief;
    };
    // MCP 复合名：参数值全量可见（紧凑 JSON——codex format_mcp_invocation 同构）
    expect(briefOf('srv__find_docs', { query: 'ratatui styling', limit: 3 })).toBe(
      '({"query":"ratatui styling","limit":3})',
    );
    // 插件注册名（无 `__`）同走紧凑 JSON；嵌套复合值序列化不发明简写
    expect(briefOf('memory_search', { query: 'x', filter: { tags: ['a'] } })).toBe(
      '({"query":"x","filter":{"tags":["a"]}})',
    );
    // 帽 60 列（内建族 40 列维持）：超宽整字截断 + `…`
    const long = briefOf('fetch', { url: 'https://example.' + 'p'.repeat(80) });
    expect(stringWidth(long)).toBe(60);
    expect(long.endsWith('…')).toBe(true);
    expect(stringWidth(briefOf('read', { path: 'p'.repeat(80) }))).toBe(40); // 内建族帽 40 不动
    // 内建族（动词映射族 + bash）白名单键值短显形维持
    expect(briefOf('read', { path: 'a.ts', offset: 7 })).toBe('(路径=a.ts, offset)');
    expect(briefOf('agent', { prompt: 'x', background: true })).toBe('(任务=x, 后台=true)');
    // 空参数：零简述（两族同律）
    expect(briefOf('srv__find_docs', {})).toBe('');
    // 控制字符不入简述：JSON 转义保证零 tab/LF
    expect(briefOf('srv__echo', { text: 'a\tb\nc' })).not.toMatch(/[\t\n]/);
  });

  it('孤儿 ⚙ 简行同律：非内建名 `__` 转写 `.` + 紧凑 JSON 简述（呈现位转写——账存原始名）', () => {
    const t = new LiveTranscript();
    t.loadProjection([assistantMsg('', [{ id: 'tc1', name: 'srv__find_docs', arguments: { query: 'x' } }])]);
    expect(t.snapshot[0]).toEqual({
      kind: 'tool-call',
      name: 'srv__find_docs',
      brief: '({"query":"x"})',
      toolCallId: 'tc1',
    });
    const styled = renderBlockStyledLines(t.snapshot[0]!, 60, false);
    expect(styled[0]!.plain).toBe(' ⚙ srv.find_docs({"query":"x"})');
  });

  it('loadProjection 清流式槽位；切回在飞会话后首条 assistant message_update 自动开新槽（R134——epoch 递增、思考钟戳按切回时刻起算）', () => {
    let now = 1000;
    const t = new LiveTranscript({ now: () => now });
    apply(t, { type: 'message_start', role: 'assistant' });
    t.loadProjection([userMsg('重建')]);
    expect(t.snapshot).toEqual([{ kind: 'user', text: '重建', theme: DEFAULT_THEME }]); // loadProjection 清旧槽
    now = 5500;
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('你好', [], '思考中'),
    });
    expect(t.snapshot).toHaveLength(2);
    expect(t.snapshot[1]).toMatchObject({
      kind: 'streaming',
      epoch: 2,
      text: '你好',
      thinking: '思考中',
      thinkingStartAt: 5500,
    });
  });

  it('帽卸载：超帽从头卸、保留帽内最近段', () => {
    const t = new LiveTranscript();
    const messages: AgentMessage[] = [];
    for (let i = 0; i < TRANSCRIPT_BLOCK_CAP + 5; i++) messages.push(userMsg(`消息 ${i}`));
    t.loadProjection(messages);
    expect(t.blockCount).toBe(TRANSCRIPT_BLOCK_CAP);
    expect(t.snapshot[0]).toEqual({ kind: 'user', text: '消息 5', theme: DEFAULT_THEME }); // 前 5 条卸载
  });

  it('帽参数化（批 10f-4）：自定义帽截段——保留帽内最近段', () => {
    const t = new LiveTranscript({ blockCap: 3 });
    const messages = [userMsg('一'), userMsg('二'), userMsg('三'), userMsg('四'), userMsg('五')];
    t.loadProjection(messages);
    expect(t.blockCount).toBe(3);
    expect(t.snapshot.map((b) => (b.kind === 'user' ? b.text : b.kind))).toEqual(['三', '四', '五']); // 帽 3 内最近段
  });

  it('帽参数化：全量档 Infinity 不截（件 8 回看器数据范围——全量 durable 正文）', () => {
    const t = new LiveTranscript({ blockCap: Number.POSITIVE_INFINITY });
    const messages: AgentMessage[] = [];
    for (let i = 0; i < TRANSCRIPT_BLOCK_CAP + 5; i++) messages.push(userMsg(`消息 ${i}`));
    t.loadProjection(messages);
    expect(t.blockCount).toBe(TRANSCRIPT_BLOCK_CAP + 5); // 全量——块数不被截
    expect(t.snapshot[0]).toEqual({ kind: 'user', text: '消息 0', theme: DEFAULT_THEME }); // 首条仍在场
  });

  it('帽参数化：缺省不传 = 主屏帽 500（主屏调用面零变化）', () => {
    const t = new LiveTranscript();
    const messages: AgentMessage[] = [];
    for (let i = 0; i < TRANSCRIPT_BLOCK_CAP + 1; i++) messages.push(userMsg(`m${i}`));
    t.loadProjection(messages);
    expect(t.blockCount).toBe(TRANSCRIPT_BLOCK_CAP);
  });

  it('裁块计数观测面（批 10k 遗漏修）：帽饱和累加 + 再投影重建不回退', () => {
    const t = new LiveTranscript({ blockCap: 3 });
    const messages = [userMsg('一'), userMsg('二'), userMsg('三'), userMsg('四'), userMsg('五')];
    t.loadProjection(messages);
    expect(t.trimmedBlockCount).toBe(2); // 5 块入帽 3——前缀裁 2
    // 直播路续增：再入两块裁两块（对账输入持续累加——MainScreen 绝对位依据）
    apply(t, { type: 'message_end', message: userMsg('六') });
    apply(t, { type: 'message_end', message: userMsg('七') });
    expect(t.blockCount).toBe(3);
    expect(t.trimmedBlockCount).toBe(4);
    // 再投影重建：走查重裁同段——计数不回退（blocks 整体替换后 trim 仍按帽裁）
    t.loadProjection(messages);
    expect(t.trimmedBlockCount).toBe(6); // 4 + 重建再裁 2（账单调递增——绝对位不重影）
  });
});

/* ---------------- 图片占位行（03 §10.4 剪贴板附件批注⑦——TUI 对端呈现） ---------------- */

describe('LiveTranscript user 块图片占位行（03 §10.4 剪贴板附件批注⑦——静默丢图升格诚实占位）', () => {
  /**
   * 图文块 user 消息工厂（字面量直构——image/image-ref 块形由剪贴板附件批扩，
   * 测试不 import 新类型只按块 type 字符串构造；joinTextBlocks 判形同律）。
   */
  const userImgMsg = (blocks: unknown[]): AgentMessage =>
    ({ role: 'user', content: blocks, timestamp: 1 }) as unknown as AgentMessage;

  it('投影路：image/image-ref 块各降一行「[图片 #N]」占位——编号 = 该消息图序、与文本行序按 content 块序交织（R67 S 档——07 §4.1 L194；修前红锚——旧词面无号 `[图片]`）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userImgMsg([
        { type: 'text', text: '看这两张图' },
        { type: 'image', data: 'aGk=', mimeType: 'image/png' },
        { type: 'image-ref', ref: `sha256:${'a'.repeat(64)}`, mimeType: 'image/png', bytes: 100 },
        { type: 'text', text: '收到吗' },
      ]),
    ]);
    // 修前红锚：joinTextBlocks 只取 text 块 → '看这两张图收到吗'（图块静默丢失）；
    // 升格后每图一行占位、与文本行按块序交织；R67 起占位带该消息图序编号
    expect(t.snapshot[0]).toEqual({
      kind: 'user',
      text: '看这两张图\n[图片 #1]\n[图片 #2]\n收到吗',
      theme: DEFAULT_THEME,
    });
  });

  it('三图 = 三行编号占位（每块一行、图序保留——首图在前文本居中两图收尾的交织形）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userImgMsg([
        { type: 'image', data: 'aGk=', mimeType: 'image/png' },
        { type: 'text', text: '之间' },
        { type: 'image-ref', ref: `sha256:${'b'.repeat(64)}`, mimeType: 'image/png', bytes: 1 },
        { type: 'image-ref', ref: `sha256:${'c'.repeat(64)}`, mimeType: 'image/png', bytes: 2 },
      ]),
    ]);
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'user' }>;
    expect(slot.text).toBe('[图片 #1]\n之间\n[图片 #2]\n[图片 #3]'); // 三图三行、块序交织、编号按消息图序
  });

  it('image-only 消息：无文本块时占位行仍在场（图不因无文本而消失）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userImgMsg([{ type: 'image-ref', ref: `sha256:${'d'.repeat(64)}`, mimeType: 'image/png', bytes: 3 }]),
    ]);
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'user' }>;
    expect(slot.text).toBe('[图片 #1]');
  });

  it('直播路 message_end：user 图块同律占位（两路单源 joinTextBlocks）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: userImgMsg([
        { type: 'text', text: '贴张图' },
        { type: 'image-ref', ref: `sha256:${'e'.repeat(64)}`, mimeType: 'image/png', bytes: 4 },
      ]),
    });
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'user' }>;
    expect(slot.text).toBe('贴张图\n[图片 #1]');
  });

  it('编号按消息独立计数（R67：回显侧编号 = 该消息图序——跨消息不累加）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userImgMsg([{ type: 'image-ref', ref: `sha256:${'f'.repeat(64)}`, mimeType: 'image/png', bytes: 5 }]),
      userImgMsg([{ type: 'image', data: 'aGk=', mimeType: 'image/png' }]),
    ]);
    expect(t.snapshot[0]).toMatchObject({ kind: 'user', text: '[图片 #1]' });
    expect(t.snapshot[1]).toMatchObject({ kind: 'user', text: '[图片 #1]' }); // 第二条消息自 #1 起
  });
});

/* ---------------- 渲染行提取（批 10f-4——管线单源 renderBlockLines） ---------------- */

describe('renderBlockLines 渲染行提取（主屏直写与件 8 回看器共用同一管线）', () => {
  it('user 块三要素（界面美化役批⑦）：空行包夹 + "› " 前缀 bold+dim 首行 + 折行续挂两空格缩进', () => {
    const lines = renderBlockLines({ kind: 'user', text: '帮我看下', theme: DEFAULT_THEME }, 20, false); // 宽裕单行；R-1 豁免位——块前垫另锁（制度锁块）
    // 上下空行（块内行——块账语义不变）+ 前缀段 bold+dim（缺省板无背景带形）
    expect(lines).toEqual(['', '\x1b[1;2m› \x1b[0m帮我看下', '']);
  });

  it('user 块折行：超宽文本续行缩进对齐（宽算术单源 wrapText）+ 续行裸', () => {
    // R-1 折行宽 −3（前缀 2 + 右缘 1 恒空——与 composer innerWidth 同口径）：内容宽 = 6−3 = 3 → 'abc'+'def'+'ghi'+'j' 四行（豁免位剥块前垫）
    const lines = renderBlockLines({ kind: 'user', text: 'abcdefghij', theme: DEFAULT_THEME }, 6, false);
    expect(lines).toEqual(['', '\x1b[1;2m› \x1b[0mabc', '  def', '  ghi', '  j', '']);
  });

  it('user 块背景带（R83——07 篇 L196 ⑦ 批注）：historyPromptBg 在场 → 正文段 bg 游程 + 前缀段并 bg；探测在场无回退前景', () => {
    // 探测形主题：resolveTheme 携 terminalBg（真彩档）→ historyPromptBg 混白 16%（R83 起历史
    // user 块改取本键；修前红 = 取 userMessageBg 混白 12%）
    const probed = resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 32, g: 32, b: 32 });
    expect(probed.historyPromptBg).toBeDefined();
    expect(probed.historyPromptBg).not.toBe(probed.userMessageBg); // 两键分立（12% 带留给 composer / menu surface）
    expect(probed.userMessageText).toBeUndefined(); // 混合带在场 = 终端缺省前景
    const styled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: probed }, 20, false);
    // 首行：前缀段 bold+dim+bg + 正文段 bg
    expect(styled[1]!.runs).toEqual([
      { start: 0, end: 2, style: { bold: true, dim: true, bg: probed.historyPromptBg } },
      { start: 2, end: '帮我看下'.length + 2, style: { bg: probed.historyPromptBg } },
    ]);
    // R-2 全宽带（fillBg 行级尾腿）：三明治两空行与正文行各携 fillBg——外素内染
    //（块前垫是制度行不染；豁免位此处剥垫，染面 = 三明治 + 正文行集本身）
    expect(styled[0]).toEqual({ plain: '', runs: [], fillBg: probed.historyPromptBg });
    expect(styled[1]!.fillBg).toBe(probed.historyPromptBg);
    expect(styled[2]).toEqual({ plain: '', runs: [], fillBg: probed.historyPromptBg });
    // R-2 ANSI 形：空行纯带（bg + EL + 归零）；正文行尾段同 bg → 直随 EL（BCE
    // 铺满至屏宽）后归零
    const ansi = renderBlockLines({ kind: 'user', text: '帮我看下', theme: probed }, 20, false);
    expect(ansi[0]).toBe(`${buildSgr({ bg: probed.historyPromptBg! })}\x1b[K\x1b[0m`);
    expect(ansi[1]).toBe(
      `${buildSgr({ bold: true, dim: true, bg: probed.historyPromptBg! })}› \x1b[0m` +
        `${buildSgr({ bg: probed.historyPromptBg! })}帮我看下\x1b[K\x1b[0m`,
    );
    expect(ansi[2]).toBe(`${buildSgr({ bg: probed.historyPromptBg! })}\x1b[K\x1b[0m`);
    // 仅带 userMessageBg 的主题不再给 user 块铺带（防误迁——userMessageBg 专供 composer / menu surface）
    const composerOnly = { ...DEFAULT_THEME, userMessageBg: colorRgb('#223344') };
    const plainStyled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: composerOnly }, 20, false);
    expect(plainStyled[1]!.runs).toEqual([{ start: 0, end: 2, style: { bold: true, dim: true } }]);
    expect(plainStyled[1]!.fillBg).toBeUndefined();
  });

  it('R83 带恒在三档帧（07 篇 L196 ⑦「带恒在（16 档与 Unknown 除外）」）：探测缺席 truecolor → bg #444444 + fg #EEEEEE 游程；256 → 238／255；16 → 无带（修前红：探测缺席 → 无背景）', () => {
    // truecolor 探测缺席：回退带 + 回退前景——前缀段与正文段同携 fg（终端缺省前景落 #444 上不可读）
    const tc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(tc.historyPromptBg).toEqual(colorRgb('#444444'));
    expect(tc.userMessageText).toEqual(colorRgb('#eeeeee'));
    const tcStyled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: tc }, 20, false);
    expect(tcStyled[1]!.runs).toEqual([
      { start: 0, end: 2, style: { bold: true, dim: true, bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') } },
      { start: 2, end: '帮我看下'.length + 2, style: { bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') } },
    ]);
    expect(tcStyled[0]!.fillBg).toEqual(colorRgb('#444444'));
    // 续行：两空格缩进段（bold+dim 前缀样式）+ 正文段，同带同前景（折行宽 6−3 = 3 → 'abc'/'def'）
    const tcWrap = renderBlockStyledLines({ kind: 'user', text: 'abcdef', theme: tc }, 6, false);
    expect(tcWrap[2]!.runs).toEqual([
      { start: 0, end: 2, style: { bold: true, dim: true, bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') } },
      { start: 2, end: 5, style: { bg: colorRgb('#444444'), fg: colorRgb('#eeeeee') } },
    ]);
    // 256 档探测缺席：bg 238 + fg 255
    const c256 = resolveTheme(LIGHT_PALETTE, '256');
    expect(c256.historyPromptBg).toEqual(color256(238));
    expect(c256.userMessageText).toEqual(color256(255));
    const c256Styled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: c256 }, 20, false);
    expect(c256Styled[1]!.runs[1]).toEqual({ start: 2, end: 6, style: { bg: color256(238), fg: color256(255) } });
    // 16 档：无带 + 无回退前景——素行形零变（前缀 bold+dim、续行裸、fillBg 缺席）
    const v16 = resolveTheme(LIGHT_PALETTE, '16', { r: 32, g: 32, b: 32 });
    expect(v16.historyPromptBg).toBeUndefined();
    expect(v16.userMessageText).toBeUndefined();
    const plain = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: v16 }, 20, false);
    expect(plain[1]!.runs).toEqual([{ start: 0, end: 2, style: { bold: true, dim: true } }]);
    expect(plain[0]).toEqual({ plain: '', runs: [] });
    expect(plain[1]!.fillBg).toBeUndefined();
    // 缺省主题 = dark@16 无探测——同无带形
    expect(DEFAULT_THEME.historyPromptBg).toBeUndefined();
    expect(DEFAULT_THEME.userMessageText).toBeUndefined();
  });

  it('【主题 × 状态合流批修前红】带上前景走 readableColorOn（R82）：自定义板低对比前景对带底校正（前缀段 / 正文段同染校正色）；内置回退带达标直出不变', () => {
    // 修前：带上游程直取 userMessageText——低对比前景原样落带（本锁红）
    const lowContrast = resolveTheme(
      overlayBoard(LIGHT_PALETTE, {
        historyPromptBg: { r: 68, g: 68, b: 68 },
        userMessageText: { r: 80, g: 80, b: 80 },
      }),
      'truecolor',
    );
    expect(lowContrast.historyPromptBg).toEqual(colorRgb('#444444'));
    expect(lowContrast.userMessageText).toEqual(colorRgb('#505050'));
    const styled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: lowContrast }, 20, false);
    const prefix = styled[1]!.runs[0]!.style;
    const body = styled[1]!.runs[1]!.style;
    expect(prefix.fg).toBeDefined();
    expect(prefix.fg).not.toBe(colorRgb('#505050')); // 低对比前景被校正
    expect(body.fg).toBe(prefix.fg); // 前缀段与正文段同染
    expect(prefix.bold).toBe(true); // 前缀段属性位不丢
    expect(prefix.dim).toBe(true);
    expect(
      contrastRatio(rgbChannels(colorRgb(prefix.fg as string)), rgbChannels(colorRgb('#444444'))),
    ).toBeGreaterThanOrEqual(4.5);
    // 内置回退带：#EEEEEE 对 #444444 对比达标直出（上锁值不变——帧字节不变）
    const tc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(
      renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: tc }, 20, false)[1]!.runs[1]!.style.fg,
    ).toEqual(colorRgb('#eeeeee'));
  });

  it('tool-card 块卡间上空行垫（TUI 对标 Codex 五件批 C 件 R4）：渲染层块前空行、块账不动', () => {
    const block: TranscriptBlock = {
      kind: 'tool-card',
      name: 'read',
      brief: '(path)',
      status: 'success',
      body: ['行一'],
      diff: false,
      expanded: false,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+o',
    };
    const lines = renderBlockStyledLines(block, 40);
    expect(lines[0]).toEqual({ plain: '', runs: [] }); // 修前红锚：垫缺席首行即卡头
    expect(lines[1]!.plain).toBe(' ✓ 读取文件(path)'); // 垫后卡头原形维持
  });

  it('tool-call / tool-result 块：单行 dim 样式', () => {
    const toolCall = renderBlockLines({ kind: 'tool-call', name: 'read', brief: '(path)' }, 40, false); // R-1 豁免位
    expect(toolCall).toHaveLength(1);
    expect(toolCall[0]).toBe('\x1b[2m ⚙ 读取文件(path)\x1b[0m');
    const toolResult = renderBlockLines({ kind: 'tool-result', brief: '命中' }, 40, false);
    expect(toolResult[0]).toBe('\x1b[2m ↳ 命中\x1b[0m');
  });

  it('markdown 块：经 CellGrid 渲染（R-3 H1 # 前缀 + bold+underline 单游程）+ bullet 槽前缀（注⑩）', () => {
    const lines = renderBlockLines({ kind: 'markdown', doc: MarkdownDoc.of('# 标题') }, 20, false); // R-1 豁免位
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0]).toBe('\x1b[2m• \x1b[0m\x1b[1;4;91m# 标题\x1b[0m'); // 首行 • 前缀 dim（R-4）+ R-3 H1 整行单游程（R08：headingText 16 档覆写 9 → SGR 91）
    expect(lines.length).toBe(1); // 下划线行退役——单行收口
  });

  it('markdown 块 bullet 槽形（注⑩——• 列点前缀位）：非空行前缀两形 + 空行保空行 + 行宽帽', () => {
    const doc = MarkdownDoc.of('段落一 段落二\n\n第二段');
    const styled = renderBlockStyledLines({ kind: 'markdown', doc }, 9, false); // 内容宽 = columns−2 = 7；R-1 豁免位
    expect(styled[0]!.plain.startsWith('• ')).toBe(true); // 首行 • 前缀
    expect(
      styled
        .filter((line) => line.plain !== '')
        .every((line) => line.plain.startsWith('• ') || line.plain.startsWith('  ')),
    ).toBe(true); // 续行两空格缩进（user 块 › 同构）
    expect(styled.some((line) => line.plain === '' && line.runs.length === 0)).toBe(true); // 空行不携前缀
    for (const line of styled) expect(stringWidth(sanitizeDisplayText(line.plain))).toBeLessThanOrEqual(9); // 槽行宽 ≤ columns
  });

  it('streaming 块降档形：空文本零行、有文本按宽折行 + bullet 前缀（doc = null 纯文本直推不走网格）', () => {
    expect(renderBlockLines(slotOf(1, '', null), 20, false)).toEqual([]); // R-1 豁免位——空槽零行（垫维另锁：制度位空槽 = 单垫行瞬态）
    // 注⑩ bullet 槽：降档腿同轴 columns−2 折行 + `• `/`  ` 前缀（宽 4 → 内容宽 2；
    // 首行 • dim 续行裸——R-4 前缀 dim）
    const lines = renderBlockLines(slotOf(1, 'abcdefgh', null), 4, false);
    expect(lines).toEqual(['\x1b[2m• \x1b[0mab', '  cd', '  ef', '  gh']);
  });

  it('streaming 块直推档：doc 经网格管线、与定稿 markdown 块同行集（同管线律零第二渲染器）', () => {
    const text = '# 标题\n\n正文段';
    const doc = new StreamingMarkdown();
    doc.update(text);
    const streaming = renderBlockStyledLines(slotOf(1, text, doc), 20, false); // R-1 豁免位——两侧同参（垫维对称，制度锁块另锁同形）
    const final = renderBlockStyledLines({ kind: 'markdown', doc: MarkdownDoc.of(text) }, 20, false);
    expect(streaming).toEqual(final); // 同文同宽同主题 → 同行集（main-screen 冻结跳行的定位前提）
    expect(streaming.length).toBeGreaterThanOrEqual(3);
    expect(streaming[0]!.plain).toContain('标题');
    expect(streaming[0]!.plain.startsWith('• ')).toBe(true); // bullet 槽首行 •（注⑩）——live 槽与定稿块同形
    expect(streaming[0]!.runs.some((r) => r.style.bold === true)).toBe(true); // H1 bold 位
  });
});

/* ---------------- 带样式行提取（批 10f-4——件 8 回看器数据源同管线） ---------------- */

describe('renderBlockStyledLines 带样式行（零第二渲染器——与主屏直写同管线）', () => {
  it('user 块带样式行：空行包夹 + 前缀段 bold+dim（其余裸文本）', () => {
    const styled = renderBlockStyledLines({ kind: 'user', text: '帮我看下', theme: DEFAULT_THEME }, 20, false); // R-1 豁免位
    expect(styled).toEqual([
      { plain: '', runs: [] },
      { plain: '› 帮我看下', runs: [{ start: 0, end: 2, style: { bold: true, dim: true } }] },
      { plain: '', runs: [] },
    ]);
  });

  it('tool-call / tool-result 块：整行 dim 单段（plain 无转义零样式混入）', () => {
    const toolCall = renderBlockStyledLines({ kind: 'tool-call', name: 'read', brief: '(path)' }, 40, false); // R-1 豁免位
    expect(toolCall).toEqual([
      { plain: ' ⚙ 读取文件(path)', runs: [{ start: 0, end: ' ⚙ 读取文件(path)'.length, style: { dim: true } }] },
    ]);
    const toolResult = renderBlockStyledLines({ kind: 'tool-result', brief: '命中' }, 40, false);
    expect(toolResult[0]!.plain).toBe(' ↳ 命中');
    expect(toolResult[0]!.runs).toEqual([{ start: 0, end: ' ↳ 命中'.length, style: { dim: true } }]);
  });

  it('简行族构造位消毒律：argsBrief/resultBrief 先消毒再测宽（2026-09-21 修复批——tab 记宽 1 误过帽漂物理行账）', () => {
    // resultBrief 腿：未配对 tool-result 兜底 ↳ 简行，brief 首行中置 tab（trim 剥
    // 首尾空白故中置——工具输出首行含源码缩进 tab 是日常形）
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('x'.repeat(10) + '\t\t\t\t\t' + 'y'.repeat(25), { toolCallId: 'tc-x' }),
    });
    const block = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-result' }>;
    // 构造位消毒（R121 后 tab 保留行 aware）：brief 宽度账按 8 列停靠计——
    // 修前红（2026-09-21 批）是 tab 记宽 1 误过帽；R121 后 stringWidth 行 aware 与
    // 出口帽 truncateToWidth 行 aware 同基（下面行宽 ≤ 帽断言即其锁）
    expect(stringWidth(block.brief)).toBeLessThanOrEqual(40); // = BRIEF_WIDTH 帽（行 aware 计宽）
    // 发射语义宽（发射位 tab 展开 2 空格）≤ 帽——修前 BRIEF_WIDTH/出口帽均按 tab=1 记宽放行
    for (const line of renderBlockStyledLines(block, 20)) {
      expect(stringWidth(sanitizeDisplayText(line.plain))).toBeLessThanOrEqual(20);
    }
    // argsBrief 腿：参数键名含 tab（JSON 键任意字符串），配对卡 brief 同一构造位
    const t2 = new LiveTranscript();
    apply(t2, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { 'pa\tth': 'x' } }]),
    });
    apply(t2, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'tc1' }) });
    apply(t2, { type: 'agent_end', status: 'completed' }); // grep 入探索窗——收口补落单卡（N=1 < 2）
    const card = t2.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    // 键列简述经消毒 + 行 aware 帽（R121：tab 保留——'pa\th' 键名简述宽按停靠位计 ≤ 帽）
    expect(stringWidth(card.brief)).toBeLessThanOrEqual(40); // = BRIEF_WIDTH 帽（行 aware 计宽）
  });

  it('markdown 块：样式段提取（R-3 H1 整行单游程——bold 段覆 # 前缀与正文）+ 空行保空行', () => {
    const doc = MarkdownDoc.of('# 标题\n\n正文');
    const styled = renderBlockStyledLines({ kind: 'markdown', doc }, 20, false); // R-1 豁免位
    expect(styled.length).toBeGreaterThanOrEqual(3);
    // H1 行：bullet 槽前缀（R-4 dim——符位弱化、正文照常）+ bold+underline 段覆
    // # 前缀与正文（R-3 同 base 整段）
    const h1 = styled[0]!;
    expect(h1.plain).toBe('• # 标题');
    expect(h1.runs[0]).toEqual({ start: 0, end: 2, style: { dim: true } }); // bullet 槽前缀 dim（R-4）
    const boldRun = h1.runs.find((r) => r.style.bold === true);
    expect(boldRun).toBeDefined();
    expect(h1.plain.slice(boldRun!.start, boldRun!.end)).toBe('# 标题');
    expect(boldRun!.style.underline).toBe(true); // H1 属性梯度（R-3）
    // markdown 无内容行保空行（主屏空行直写形字节不变——回看器同形）
    expect(styled.some((line) => line.plain === '' && line.runs.length === 0)).toBe(true);
  });

  it('字节恒等锁：renderBlockLines ≡ styled 形经 styledLineToAnsi（零第二渲染器）', () => {
    const streamingDoc = new StreamingMarkdown(); // 直推档也入锁——两档同管线律
    streamingDoc.update('流式**粗体**与 `code`');
    const blocks: Parameters<typeof renderBlockStyledLines>[0][] = [
      { kind: 'user', text: '你好世界'.repeat(8), theme: DEFAULT_THEME }, // 折行
      { kind: 'markdown', doc: MarkdownDoc.of('# 标题\n\n- 甲\n- 乙\n\n`code` 与 **粗**') },
      { kind: 'tool-call', name: 'grep', brief: '(模式, 路径)' },
      { kind: 'tool-result', brief: '首行结果' },
      slotOf(1, '流式快照', null),
      slotOf(2, '流式**粗体**与 `code`', streamingDoc),
    ];
    for (const block of blocks) {
      const styled = renderBlockStyledLines(block, 24);
      const ansi = renderBlockLines(block, 24);
      expect(styled.map(styledLineToAnsi)).toEqual(ansi); // 两形同管线字节恒等
      for (const line of styled) expect(line.plain).not.toMatch(/\x1b/); // plain 零转义（搜索面纯净）
    }
  });
});

/* ---------------- 批 10i：思考前缀与定稿换装（R1） ---------------- */

describe('LiveTranscript 思考流式前缀与定稿换装（批 10i R1）', () => {
  it('message_update 思考抽取：连续思考块 \\n\\n 串接 + 槽渲染思考行前缀（标签行在前 doc 行在后）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想一步' },
          { type: 'thinking', thinking: '再想一步' },
          { type: 'text', text: '答案正文' },
        ],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot.thinking).toBe('先想一步\n\n再想一步'); // 块间 '\n\n' 串接
    expect(slot.thinkingSettled).toBe(true); // 末思考块先于末文本块
    // 槽渲染 = 思考标签行前缀 + doc 正文行（拼接序与定稿块序一致）；settled
    // 即转定稿档（注④——同步发射本地钟差 0 → 整秒档 0s）；R-1 豁免位（制度
    // 位组合镜像另锁——[垫]+think+[腿垫]+doc）
    const lines = renderBlockStyledLines(slot, 60, false);
    expect(lines[0]!.plain).toContain('思考 · 0s');
    expect(lines[0]!.plain).toContain('（ctrl+x t 展开）'); // 缺省折叠档 + 键名提示（Wave 8 R154：thinking.toggle 缺省改 leader 和弦 ctrl+x t——键名经册单源）
    expect(lines.some((l) => l.plain.includes('答案正文'))).toBe(true);
  });

  it('思考钟本地账（V-2 笔2 注④）：注入钟戳位 → 定稿块携时长；投影路无钟诚实缺席', () => {
    // 注入可控钟：首增量 t=1000、settled 翻转 t=5000 → 定稿时长恒 4s
    let clock = 1000;
    const t = new LiveTranscript({ now: () => clock });
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '先想' }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    clock = 5000;
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想' },
          { type: 'text', text: '答' },
        ],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    apply(t, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想' },
          { type: 'text', text: '答' },
        ],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    const think = t.snapshot.find((b) => b.kind === 'thinking') as Extract<TranscriptBlock, { kind: 'thinking' }>;
    expect(think.durationMs).toBe(4000); // startAt 1000（首增量定格）→ settledAt 5000
    // 投影重建（repaint 路）：无消费端钟账 → 定稿块 durationMs 缺席 → 标签无时长形
    t.loadProjection([
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想' },
          { type: 'text', text: '答' },
        ],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    ]);
    const replayed = t.snapshot.find((b) => b.kind === 'thinking') as Extract<TranscriptBlock, { kind: 'thinking' }>;
    expect(replayed.durationMs).toBeUndefined();
    expect(renderBlockStyledLines(replayed, 60, false)[0]!.plain).toBe('思考 · 先想（ctrl+x t 展开）'); // Wave 8 R154 取证迁移：缺省键名 ctrl+t → ctrl+x t；R-1 豁免位 + 件 C 内容首行预览（修前红实证——60 列预算 38 预览在场）
  });

  it('thinkingSettled 判据：纯思考期（无文本块）恒未定；末思考在末文本后翻回 false（保守形）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    const partialOf = (
      content: Array<{ type: 'thinking'; thinking: string } | { type: 'text'; text: string }>,
    ): AgentMessage => ({ role: 'assistant', content, usage, stopReason: 'stop', timestamp: 1 });
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: partialOf([{ type: 'thinking', thinking: '纯思考' }]),
    });
    expect((t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>).thinkingSettled).toBe(false); // 标签字数逐帧变——不可冻
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: partialOf([
        { type: 'thinking', thinking: '纯思考' },
        { type: 'text', text: '起' },
      ]),
    });
    expect((t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>).thinkingSettled).toBe(true);
    apply(t, {
      type: 'message_update',
      role: 'assistant',
      partial: partialOf([
        { type: 'thinking', thinking: '纯思考' },
        { type: 'text', text: '起' },
        { type: 'thinking', thinking: '又想' },
      ]),
    });
    expect((t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>).thinkingSettled).toBe(false); // 后到思考翻回——已冻思考行变不稳内容，main-screen 冻结账让位重算（挂账解挂批让位形）
  });

  it('message_end 定稿换装块序：thinking 块先于 markdown 块（与槽渲染序一致——冻结跳行不漂移）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('正文', [], '想法') });
    apply(t, { type: 'message_end', message: assistantMsg('正文', [], '想法') });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['thinking', 'markdown']);
    const thinking = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'thinking' }>;
    expect(thinking).toMatchObject({ kind: 'thinking', text: '想法', expanded: false, toggleHint: 'ctrl+x t' }); // Wave 8 R154 取证迁移：缺省键名 ctrl+t → ctrl+x t
    expect(thinking.doc).toBeInstanceOf(MarkdownDoc); // 体 doc 换装一构——repaint 免重解析
  });

  it('纯思考无文本定稿：只落 thinking 块零 markdown 块（无空块）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [], '只有思考') });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['thinking']);
  });

  it('stableSlotLineCount：settled 前思考行不计（0 面）、settled 后 = 垫 + 折叠标签 + 腿间垫 + doc 稳定面（R-1 组合镜像账）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('正文一行', [], '想法') });
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    // doc 稳定面按渲染腿同宽计量（bullet 槽前缀宽 2——60−2=58）
    const docRows = slot.doc!.stableLineCount(58);
    // 缺省位 = 头垫 1 + 折叠标签 1 + 腿间垫 1 + doc 稳定行（与渲染行集同尺——冻结账镜像）
    expect(stableSlotLineCount(slot, 60)).toBe(3 + docRows);
    // 翻 settled=false（同数据异判据）——不稳头行止冻：冻结面前缀连续，doc 稳定面不越位
    const unsettled: Extract<TranscriptBlock, { kind: 'streaming' }> = { ...slot, thinkingSettled: false };
    expect(stableSlotLineCount(unsettled, 60)).toBe(0);
    // 降档形（doc = null）：头垫 + settled 标签 + 腿间垫入冻结面（垫行恒稳——
    // text 在场即插且不消失；text 行不入账——wrapText 随流重排）
    expect(stableSlotLineCount({ ...slot, doc: null }, 60)).toBe(3);
    // 零思考零 doc：仅头垫独撑（1）——制度位空内容垫行即全部稳定面
    expect(stableSlotLineCount({ ...slot, thinking: '', doc: null }, 60)).toBe(1);
  });
});

/* ---------------- 批 10i：工具卡配对账与孤儿收敛（R4） ---------------- */

describe('LiveTranscript 工具卡配对账（批 10i R4——直播路）', () => {
  it('配对落卡：toolCall 入账不落行 → toolResult 入探索窗 → agent_end 收口落三态卡（卡名取调用侧非结果侧）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x', path: 'y' } }]),
    });
    expect(t.snapshot).toEqual([]); // 在飞账不落行（直播路在飞期零正文行）
    apply(t, { type: 'message_end', message: toolResultMsg('命中 3 处', { toolCallId: 'tc1' }) });
    // grep 属探索族（07 §4.1 V-3 注⑩ 探索组卡批）——入窗暂存非到达即落
    expect(t.snapshot).toEqual([]);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(1); // N=1 < 2 → 逐条补落 R4 单卡
    expect(t.snapshot[0]).toMatchObject({
      kind: 'tool-card',
      name: 'grep', // 消息面 toolName 是 'read'——卡面取 pendingCalls 调用侧
      brief: '(模式=x, 路径=y)', // 白名单键值短显（UX 五问题批②——值截 40 列内直呈）
      status: 'success',
      diff: false,
    });
  });

  it('未配对结果兜底 ↳ 简行（不伪装成卡；R118 ② 携 toolName）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: toolResultMsg('野结果', { toolCallId: 'tc-x' }) });
    expect(t.snapshot).toEqual([{ kind: 'tool-result', brief: '野结果', toolName: 'read' }]);
  });

  it('三态判定：details.aborted 结构化标记 → aborted 优先于 isError（探索族同窗逐条目——R43 失败/中止不切窗）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'a', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'b', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('中断', { toolCallId: 'a', details: { aborted: true } }) });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('中断兼错', { toolCallId: 'b', details: { aborted: true }, isError: true }),
    });
    // a、b 同窗（中止不封闭——修前 a 入窗失败封闭窗、b 到达切窗收口 a 成单卡）
    expect(t.snapshot).toHaveLength(0);
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'c', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('出错了', { toolCallId: 'c', isError: true }) });
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(1); // 一组三 entry
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.status).toBe('aborted'); // 组级最差态（中止优先于失败）
    const entries = (group.group as Extract<ToolCardGroupData, { kind: 'exploring' }>).entries;
    expect(entries.map((e) => e.status)).toEqual(['aborted', 'aborted', 'error']); // b：aborted 标记优先于 isError
  });

  it('edit 词级 diff 档：patch 参数体作卡体（diff: true——呈现的是改了什么非结果文本）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch: '-旧一行\n+新一行' } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('已应用', { toolCallId: 'tc1' }) });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.diff).toBe(true);
    expect(card.body).toEqual(['-旧一行', '+新一行']); // 卡体 = patch 体非结果文本
    expect(card.status).toBe('success');
  });

  it('edit 卡 diff 档存账帽 2000 分立：300 行 patch 全量在账（48 轮件 A——中段可审阅）', () => {
    const t = new LiveTranscript();
    const patch = Array.from({ length: 300 }, (_, i) => `+line-${i}`).join('\n');
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('已应用', { toolCallId: 'tc1' }) });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.diff).toBe(true);
    expect(card.body).toHaveLength(300); // 修前 cardBodyOf 帽 200 → 201 行（必红）
    expect(card.body.join('\n')).not.toContain('中段已省');
    expect(card.body[150]).toBe('+line-150'); // 中段行入存账（ctrl+o 展开可审）
  });

  it('edit diffStartLines 注卡：成功回执 operations 段序提取（update 注/add 不注；⑥ 行号源）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch: '*** Begin Patch' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('已应用', {
        toolCallId: 'tc1',
        details: {
          operations: [
            { op: 'update', path: '/x/a.ts', startLine: 7 },
            { op: 'add', path: '/x/b.ts' },
          ],
        },
      }),
    });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.diffStartLines).toEqual([7, undefined]);
  });

  it('diffStartLines 缺席腿：失败/回执无 operations / 非法形 → undefined（诚实缺席非伪号）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch: '*** Begin Patch' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('定位失败', { toolCallId: 'tc1', isError: true }),
    });
    const failed = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(failed.diffStartLines).toBeUndefined();
    // 非法 operations 形（防御：非数组/项非对象）同样缺席
    const t2 = new LiveTranscript();
    apply(t2, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch: '*** Begin Patch' } }]),
    });
    apply(t2, {
      type: 'message_end',
      message: toolResultMsg('已应用', { toolCallId: 'tc1', details: { operations: '坏形' } }),
    });
    const malformed = t2.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(malformed.diffStartLines).toBeUndefined();
  });

  it('插件渲染腿载荷铸入（收官批③）：renderInput 携 toolCall 参数 + 结果全量事实；aborted 同步', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('中断', { toolCallId: 'tc1', details: { aborted: true }, isError: true }),
    });
    apply(t, { type: 'agent_end', status: 'completed' }); // grep 入探索窗——收口补落单卡（N=1 < 2）
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    // 载荷 = 调用侧参数 + 结果消息面（toolName 单源 = 卡名故载荷不含）
    expect(card.renderInput).toEqual({
      toolCallId: 'tc1',
      arguments: { pattern: 'x' },
      content: [{ type: 'text', text: '中断' }],
      isError: true,
      aborted: true,
    });
    // 未配对孤儿兜底 ↳ 简行不携载荷（无卡即无 renderInput 面；R118 ② 携 toolName）
    const t2 = new LiveTranscript();
    apply(t2, { type: 'message_end', message: toolResultMsg('野结果', { toolCallId: 'tc-x' }) });
    expect(t2.snapshot[0]).toEqual({ kind: 'tool-result', brief: '野结果', toolName: 'read' });
  });
});

describe('LiveTranscript 投影孤儿兜底与配对撤销（批 10i R4——repaint 路）', () => {
  it('loadProjection 走查毕的在飞孤儿 → ⚙ 简行携 toolCallId（在飞显形）', () => {
    const t = new LiveTranscript();
    t.loadProjection([assistantMsg('', [{ id: 'tc1', name: 'read', arguments: { path: 'a.ts' } }])]);
    expect(t.snapshot).toEqual([{ kind: 'tool-call', name: 'read', brief: '(路径=a.ts)', toolCallId: 'tc1' }]);
  });

  it('配对到达留账落卡（⚙ 行不撤销——append-only 留账律；净 +1 块）', () => {
    const t = new LiveTranscript();
    t.loadProjection([userMsg('问'), assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x' } }])]);
    apply(t, { type: 'message_end', message: toolResultMsg('命中 1 处', { toolCallId: 'tc1' }) });
    apply(t, { type: 'agent_end', status: 'completed' }); // grep 入探索窗——收口补落单卡（N=1 < 2）
    // ⚙ 已交 scrollback 物理不可回改——留账留屏，卡追加（净 +1：呈现侧 B 段
    // 照常写卡、账屏一致；撤销 splice 是账屏失同步的假象收敛）
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'tool-call', 'tool-card']);
    expect(t.snapshot[2]).toMatchObject({ kind: 'tool-card', name: 'grep', status: 'success' });
    // 再投影自然收敛仅卡（pendingCalls 已出账——走查不再孤儿兜底；直播路无
    // 孤儿形差异由再投影收敛吸收）
    t.loadProjection([
      userMsg('问'),
      assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x' } }]),
      toolResultMsg('命中 1 处', { toolCallId: 'tc1' }),
    ]);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'tool-card']);
  });
});

/* ---------------- 批 10i：会话级开关改写（R1/R4 toggle） ---------------- */

describe('LiveTranscript 展开态开关（批 10i——ctrl+t / ctrl+o 会话级）', () => {
  it('toggleThinking：在飞槽与已落账 thinking 块同翻（rewriteExpandedFlags）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('正文', [], '想法') });
    apply(t, { type: 'message_end', message: assistantMsg('正文', [], '想法') });
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('二', [], '想二') });
    t.toggleThinking();
    // 已落账块 + 在飞槽同翻；markdown 块不裹挟
    expect((t.snapshot[0] as { expanded: boolean }).expanded).toBe(true);
    expect((t.snapshot[2] as { thinkingExpanded: boolean }).thinkingExpanded).toBe(true);
    expect(t.snapshot[1]).toMatchObject({ kind: 'markdown' });
    // 后续新建块继承会话级态（换装摘槽 → [thinking(想二), markdown(二)] 续推）
    apply(t, { type: 'message_end', message: assistantMsg('二', [], '想二') });
    expect((t.snapshot[2] as { kind: string }).kind).toBe('thinking');
    expect((t.snapshot[2] as { expanded: boolean }).expanded).toBe(true); // 继承会话级展开态
    expect((t.snapshot[3] as { kind: string }).kind).toBe('markdown');
    t.toggleThinking();
    expect((t.snapshot[0] as { expanded: boolean }).expanded).toBe(false); // 再翻回（全体同翻）
  });

  it('toggleToolCards：已落账卡同翻 + 后续新卡继承', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'tc1', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('输出', { toolCallId: 'tc1' }) });
    apply(t, { type: 'agent_end', status: 'completed' }); // read 入探索窗——收口补落单卡（N=1 < 2）
    t.toggleToolCards();
    expect((t.snapshot[0] as { expanded: boolean }).expanded).toBe(true);
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'tc2', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('输出二', { toolCallId: 'tc2' }) });
    apply(t, { type: 'agent_end', status: 'completed' });
    expect((t.snapshot[1] as { expanded: boolean }).expanded).toBe(true); // 继承会话级态
    // 思考块不裹挟（两开关独立）
    apply(t, { type: 'message_end', message: assistantMsg('', [], '想法') });
    expect((t.snapshot[2] as { expanded: boolean }).expanded).toBe(false);
  });
});

describe('宽帽/错误帽/参数简述帽（2026-09-20 TUI 修复组 1 批 F4/F5/F6）', () => {
  it('F4：tool-call ⚙ 简行受屏宽帽（渲染出口单源 choke——修前超长名直写交 autowrap）', () => {
    const styled = renderBlockStyledLines({ kind: 'tool-call', name: 'n'.repeat(100), brief: '' }, 80, false); // R-1 豁免位
    expect(styled).toHaveLength(1);
    // ' ⚙ ' 3 列 + 76 n = 79 列 + '…' = 80 列恰满（界面美化役批①——截断收
    // 省略号可辨，尾游程延 1 吞 '…' 同 dim）；游程收尾同步
    expect(styled[0]!.plain).toBe(' ⚙ ' + 'n'.repeat(76) + '…');
    expect(styled[0]!.runs).toEqual([{ start: 0, end: 80, style: { dim: true } }]);
  });

  it('F4：tool-result ↳ 简行同律受帽', () => {
    const styled = renderBlockStyledLines({ kind: 'tool-result', brief: 'b'.repeat(100) }, 40, false); // R-1 豁免位
    expect(styled[0]!.plain).toBe(' ↳ ' + 'b'.repeat(36) + '…'); // 3 + 36 = 39 列 + '…' = 40
  });

  it('F4：帽为显示宽非 UTF-16 长（宽字整字丢弃不产半字）', () => {
    // 38 列满后 '中'（2 列）在 cols=39 放不下整字——丢弃；截断收 '…'（40 列
    // 帽形同上：3 + 35 a = 38 + '…' = 39 列恰满）
    const styled = renderBlockStyledLines(
      { kind: 'tool-result', brief: 'a'.repeat(36) + '中' + 'b'.repeat(10) },
      39,
      false,
    ); // R-1 豁免位
    expect(styled[0]!.plain).toBe(' ↳ ' + 'a'.repeat(35) + '…');
  });

  it('F5：error 块行数帽——首 4 行 + 截断标记行（修前全量裸上屏）', () => {
    const text = Array.from({ length: 20 }, (_, i) => `L${String(i).padStart(2, '0')}`).join('\n');
    const styled = renderBlockStyledLines({ kind: 'error', text, theme: DEFAULT_THEME }, 40, false); // R-1 豁免位
    expect(styled).toHaveLength(5);
    expect(styled[0]!.plain).toBe('✗ L00');
    expect(styled[3]!.plain).toBe('  L03');
    // 标记行：两空格缩进 + 省略提示（20 - 4 = 16 行省略）、error 前景游程
    expect(styled[4]!.plain).toBe('  ⋯（错误详情已省 16 行）');
    expect(styled[4]!.runs).toEqual([{ start: 0, end: styled[4]!.plain.length, style: { fg: DEFAULT_THEME.error } }]);
  });

  it('F5：error 块行数在帽内——全量原样（无标记行）', () => {
    const styled = renderBlockStyledLines(
      { kind: 'error', text: '网关 403：凭证失效', theme: DEFAULT_THEME },
      40,
      false,
    ); // R-1 豁免位
    expect(styled).toHaveLength(1);
    expect(styled[0]!.plain).toBe('✗ 网关 403：凭证失效');
  });

  it('F6：argsBrief 参数简述受 BRIEF_WIDTH=40 帽（界面美化役批①：截断走 `…` 单源口径——修前裸截悄然吃字）', () => {
    const t = new LiveTranscript();
    t.loadProjection([assistantMsg('', [{ id: 'tc1', name: 'read', arguments: { ['k'.repeat(60)]: 1 } }])]);
    const block = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-call' }>;
    expect(block.brief).toBe('(' + 'k'.repeat(38) + '…');
  });
});

/* ---------------- 渲染热路径 D1/D2/D3：尾窗渲染 / 计数算术 / 折叠期跳过 ---------------- */

describe('renderSlotTailLines 尾窗渲染（渲染热路径 D1——冻结前缀不重渲染）', () => {
  /** 直构槽块（D1 测试速构——字段族全数到场） */
  const d1Slot = (
    over: Partial<Extract<TranscriptBlock, { kind: 'streaming' }>>,
  ): Extract<TranscriptBlock, { kind: 'streaming' }> => ({
    kind: 'streaming',
    epoch: 1,
    text: '',
    doc: null,
    thinking: '',
    thinkingDoc: null,
    thinkingSettled: true,
    thinkingExpanded: false,
    thinkingStartAt: null, // 无钟直构（对拍锁不涉时长——settled + 双戳 null = 诚实缺席形）
    thinkingSettledAt: null,
    theme: DEFAULT_THEME,
    toggleHint: 'ctrl+t',
    ...over,
  });

  /** 多形文档语料：七块型 + 零行块 + 开栏尾 + CJK 折行 + 表格对齐 */
  const DOC_TEXTS = [
    '# 大标题\n\n段落一正文\n\n> 引用行\n\n```ts\nconst x = 1;\n```\n\n- 项一\n- 项二\n\n---',
    '| 左 | 右 |\n| :- | -: |\n| 长单元格内容折行 | 2 |',
    '段前\n\n```\n```',
    '```\nopen tail',
    '中文段落'.repeat(20),
    '# t\n\n> q\n',
    // 挖掘 36 轮〔5〕OSC-8：链接语料入对拍（尾窗 ≡ 全量两侧同管线——链序列逐字节对拍）
    '见 [文档](https://example.com/page) 与裸 https://example.com/b. 尾随',
  ];
  const START_ROWS = [0, 1, 2, 5];

  it('对拍锁：尾窗输出与全量渲染切片逐字节一致（多形 × 多宽 × 多起点）', () => {
    for (const docText of DOC_TEXTS) {
      for (const w of [40, 20, 7, 3]) {
        // 各形槽：纯 doc / 折叠思考 + doc / 展开思考 + doc / 纯文本降档
        const doc = new StreamingMarkdown();
        doc.update(docText);
        const thinkingDoc = new StreamingMarkdown();
        thinkingDoc.update('# 想法\n\n思考正文段落内容');
        const shapes = [
          d1Slot({ doc }),
          d1Slot({ doc, thinking: '先想一步' }),
          d1Slot({ doc, thinking: '# 想法\n\n思考正文段落内容', thinkingDoc, thinkingExpanded: true }),
          d1Slot({ doc: null, text: '纯文本降档段落\n第二行继续' }),
          d1Slot({ doc: null, text: '降档 + 思考', thinking: '折叠思考' }),
        ];
        for (const slot of shapes) {
          const full = renderBlockLines(slot, w);
          for (const k of [...START_ROWS, full.length - 1, full.length, full.length + 3]) {
            const tail = renderSlotTailLines(slot, w, k);
            expect(tail.total).toBe(full.length);
            expect(tail.lines).toEqual(full.slice(k));
          }
        }
      }
    }
  });

  it('让位收缩形：起点回抬（小于上帧起点）仍与全量切片一致——收缩帧全渲染回退', () => {
    const doc = new StreamingMarkdown();
    doc.update('# 标\n\n段落两行\n\n```ts\nx\n```');
    const slot = d1Slot({ doc, thinking: '思考标签' });
    const full = renderBlockLines(slot, 40);
    expect(renderSlotTailLines(slot, 40, 4).lines).toEqual(full.slice(4));
    expect(renderSlotTailLines(slot, 40, 1).lines).toEqual(full.slice(1)); // 起点回抬
    expect(renderSlotTailLines(slot, 40, 0).lines).toEqual(full); // 全量回退形
  });

  it('渲染帽对拍（42 轮件 A——尾窗化）：tailCap 帽下 lines ≡ 全量切片 max(startRow, total−cap)', () => {
    // 帽语义：lines ≡ full.slice(max(startRow, total − tailCap))——含降档纯文本腿
    // （A5：漏覆写必红）与 cap ≥ total 的零变退化形（缺省帽无穷同此形）
    for (const docText of DOC_TEXTS) {
      for (const w of [40, 20, 7, 3]) {
        const doc = new StreamingMarkdown();
        doc.update(docText);
        const thinkingDoc = new StreamingMarkdown();
        thinkingDoc.update('# 想法\n\n思考正文段落内容');
        const shapes = [
          d1Slot({ doc }),
          d1Slot({ doc, thinking: '先想一步' }),
          d1Slot({ doc, thinking: '# 想法\n\n思考正文段落内容', thinkingDoc, thinkingExpanded: true }),
          d1Slot({ doc: null, text: '纯文本降档段落\n第二行继续' }),
          d1Slot({ doc: null, text: '降档 + 思考', thinking: '折叠思考' }),
        ];
        for (const slot of shapes) {
          const full = renderBlockLines(slot, w);
          for (const k of [0, 1, 3]) {
            const caps = [1, 2, Math.ceil(full.length / 2), Math.max(1, full.length - 1), full.length, full.length + 5];
            for (const cap of caps) {
              const tail = renderSlotTailLines(slot, w, k, true, cap);
              const expectStart = Math.max(k, full.length - cap);
              expect(tail.total).toBe(full.length);
              expect(tail.lines).toEqual(full.slice(expectStart));
            }
          }
        }
      }
    }
  });

  it('不序列化 styled 出口字节等价锁（B5）：renderSlotTailStyledLines(...).map(styledLineToAnsi) 与 renderSlotTailLines 逐行 100% 等价', () => {
    // 覆盖普通正文、代码块、表格、OSC-8 链接、思考折叠/展开、纯文本降档、双 leadingGap、多起点与尾窗裁剪（含 URL-only 越宽行）
    const urlText = '前导行\n\nhttps://example.com/' + 'segment-'.repeat(10) + 'end\n\n尾行';
    const corpus = [...DOC_TEXTS, urlText];
    for (const docText of corpus) {
      for (const w of [40, 20, 7]) {
        const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
        doc.update(docText);
        const thinkingDoc = new StreamingMarkdown();
        thinkingDoc.update('# 想法\n\n```ts\nconst n = 42;\n```\n\n思考正文');
        const shapes = [
          d1Slot({ doc }),
          d1Slot({ doc, thinking: '折叠思考摘要' }),
          d1Slot({
            doc,
            thinking: '# 想法\n\n```ts\nconst n = 42;\n```\n\n思考正文',
            thinkingDoc,
            thinkingExpanded: true,
          }),
          d1Slot({ doc: null, text: '纯文本降档段落\n第二行继续' }),
          d1Slot({ doc: null, text: '降档 + 思考', thinking: '折叠思考' }),
        ];
        for (const slot of shapes) {
          for (const gap of [true, false]) {
            const fullTail = renderSlotTailLines(slot, w, 0, gap);
            const starts = [0, 1, Math.max(0, fullTail.total - 3), fullTail.total, fullTail.total + 2];
            const caps = [1, 2, 4, Math.max(1, fullTail.total - 1), Number.POSITIVE_INFINITY];
            for (const startRow of starts) {
              for (const cap of caps) {
                const expected = renderSlotTailLines(slot, w, startRow, gap, cap).lines;
                const styled = renderSlotTailStyledLines(slot, w, startRow, gap, cap);
                expect(styled.map(styledLineToAnsi), `w=${w} gap=${gap} start=${startRow} cap=${cap}`).toEqual(
                  expected,
                );
              }
            }
          }
        }
      }
    }
  });

  it('styled 出口视口窗口帽 maxRows（B5 owned 转录视口相交窗）：行集 ≡ 无帽尾窗前缀、缺省无穷零变', () => {
    // 动机：owned TranscriptView 离底浏览活槽中段时视口相交窗 [a, b) 只需 b−a 行——
    // 无帽形会自 a 渲到槽尾（3600 行槽深滚 = 整槽物化），maxRows 自窗首截断
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update('# 标\n\n段落一\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n- 项一\n- 项二\n\n尾段正文');
    const thinkingDoc = new StreamingMarkdown();
    thinkingDoc.update('思考正文段落\n\n第二段思考');
    const slot = d1Slot({ doc, thinking: '# 想法\n\n思考正文', thinkingDoc, thinkingExpanded: true });
    const total = slotLineCount(slot, 30, true);
    expect(total).toBeGreaterThan(8);
    for (const start of [0, 1, 3, total - 2]) {
      const full = renderSlotTailStyledLines(slot, 30, start, true);
      for (const maxRows of [0, 1, 3, 8, Number.POSITIVE_INFINITY]) {
        const windowed = renderSlotTailStyledLines(slot, 30, start, true, Number.POSITIVE_INFINITY, maxRows);
        const take = Number.isFinite(maxRows) ? Math.min(full.length, Math.max(0, maxRows)) : full.length;
        expect(windowed, `start=${start} max=${maxRows}`).toEqual(full.slice(0, take));
      }
    }
    // 与 ANSI 出口对拍：maxRows 截断形 ≡ 无帽 ANSI 尾窗的前缀切片
    const ansiFull = renderSlotTailLines(slot, 30, 2, true).lines;
    const windowedStyled = renderSlotTailStyledLines(slot, 30, 2, true, Number.POSITIVE_INFINITY, 4);
    expect(windowedStyled.map(styledLineToAnsi)).toEqual(ansiFull.slice(0, 4));
  });

  it('slotLineCount 观察面与尾窗渲染 total 同源（B5 owned 布局算术的计数腿）', () => {
    // 布局算术每帧需先知槽总行数（定位视口相交窗）——计数不得触发渲染；
    // 与 renderSlotTailLines(...).total 逐形逐宽逐垫相等（漂移即红）
    for (const docText of DOC_TEXTS) {
      for (const w of [40, 20, 7]) {
        const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
        doc.update(docText);
        const thinkingDoc = new StreamingMarkdown();
        thinkingDoc.update('# 想法\n\n思考正文段落内容');
        const shapes = [
          d1Slot({ doc }),
          d1Slot({ doc, thinking: '折叠思考' }),
          d1Slot({ doc, thinking: '# 想法\n\n思考正文', thinkingDoc, thinkingExpanded: true }),
          d1Slot({ doc: null, text: '纯文本降档段落\n第二行继续' }),
          d1Slot({ doc: null, text: '', thinking: '' }),
        ];
        for (const slot of shapes) {
          for (const gap of [true, false]) {
            expect(slotLineCount(slot, w, gap), `w=${w} gap=${gap}`).toBe(renderSlotTailLines(slot, w, 0, gap).total);
          }
        }
      }
    }
  });
});

/* ---------------- 行集直转与 OSC-8 链贯通（挖掘 36 轮〔5〕） ---------------- */

describe('docRowToStyledLine 等价锁（rowsFor 直转 ≡ CellGrid 往返——平移保护件）', () => {
  it('非链语料逐字节等价：直转行集 === render+gridRowToStyled 读回（序列化面）', () => {
    // href 除外 = 声明的参照局限（grid 路径 Cell 无 href 位）——语料因此不含链接
    const texts = [
      '# 大标题\n\n段落一正文\n\n> 引用行\n\n```ts\nconst x = 1;\n```\n\n- 项一\n- 项二',
      '中文段落强调 **粗体** 与 `code` 混排，长段折行算术同受烤。'.repeat(3),
      '| 左 | 右 |\n| :- | -: |\n| 长单元格内容折行 | 2 |',
      '宽字折行形：一二三四五六七八九十'.repeat(4),
    ];
    for (const text of texts) {
      for (const w of [40, 20, 7, 3]) {
        const doc = MarkdownDoc.of(text);
        // 直转侧：rowsFor → docRowToStyledLine → 序列化
        const direct = doc.rowsFor(w).map((row) => styledLineToAnsi(docRowToStyledLine(row, w)));
        // grid 往返侧：render 落格 → gridRowToStyled 读回 → 序列化
        const grid = new CellGrid(w, Math.max(1, doc.measure(w)));
        doc.render(grid, { row: 0, col: 0, width: w, height: grid.rows });
        const viaGrid: string[] = [];
        for (let r = 0; r < grid.rows; r++) {
          const styled = gridRowToStyled(grid, r);
          viaGrid.push(styledLineToAnsi(styled ?? { plain: '', runs: [] }));
        }
        expect(direct, `text=${text.slice(0, 12)}… w=${w}`).toEqual(viaGrid);
      }
    }
  });
});

describe('renderDocLines 直转携 href（OSC-8 链元数据贯通主屏管线）', () => {
  it('markdown 链接块 runs 携 href【修前红：现行管线丢链接目标】', () => {
    const styled = renderBlockStyledLines(
      { kind: 'markdown', doc: MarkdownDoc.of('见 [文档](https://example.com/page)') },
      40,
      false, // R-1 豁免位
    );
    const line = styled.find((l) => l.plain.includes('文档'));
    expect(line).toBeDefined();
    const run = line!.runs.find((r) => line!.plain.slice(r.start, r.end) === '文档');
    expect(run?.href).toBe('https://example.com/page');
  });

  it('裸 URL 行 runs 携 href + underline link 样式（2026-12-03 R105 ② 翻档——07 篇 L274「裸 URL 子段 underline」；修前仅元数据零观感变）【修前红】', () => {
    const styled = renderBlockStyledLines(
      { kind: 'markdown', doc: MarkdownDoc.of('见 https://example.com/a. 后续') },
      40,
      false,
    );
    const line = styled.find((l) => l.plain.includes('https://example.com/a'));
    expect(line).toBeDefined();
    const run = line!.runs.find((r) => line!.plain.slice(r.start, r.end) === 'https://example.com/a');
    expect(run).toBeDefined();
    expect(run!.href).toBe('https://example.com/a');
    // 观感 = link 键（fg 14）+ underline——与显式链接 label 同样式（codex style_bare_web_urls 同构）
    expect(run!.style).toEqual({ fg: 14, underline: true });
  });

  it('bulletSlotLine +2 右移 href 随段走【修前红：位移造形丢 href 位】', () => {
    const styled = renderBlockStyledLines(
      { kind: 'markdown', doc: MarkdownDoc.of('- [项](https://a.com/item)') },
      40,
      false,
    );
    const line = styled.find((l) => l.plain.includes('项'));
    expect(line).toBeDefined();
    const run = line!.runs.find((r) => line!.plain.slice(r.start, r.end) === '项');
    expect(run?.href).toBe('https://a.com/item');
    expect(run!.start).toBeGreaterThanOrEqual(2); // bullet 槽前缀（• + 空格）后——+2 位移
  });

  it('相邻两链同样式异 href 不并段（run 合并判据含 href 相等）【修前红】', () => {
    const styled = renderBlockStyledLines(
      { kind: 'markdown', doc: MarkdownDoc.of('[甲](https://a.com)[乙](https://b.com)') },
      40,
      false,
    );
    const line = styled.find((l) => l.plain.includes('甲'));
    expect(line).toBeDefined();
    const linkRuns = line!.runs.filter((r) => r.href !== undefined);
    expect(linkRuns.length).toBe(2); // 不并段——并段即丢链界（后链覆写/前链泄漏）
    expect(linkRuns[0]!.href).toBe('https://a.com');
    expect(linkRuns[1]!.href).toBe('https://b.com');
  });

  it('链接行 plain 零 OSC 字节 + ANSI 形同管线发射 OSC-8（两形分立单源）', () => {
    const doc = MarkdownDoc.of('见 [文档](https://example.com/page) 与 https://example.com/b.');
    const styled = renderBlockStyledLines({ kind: 'markdown', doc }, 40, false);
    for (const line of styled) expect(line.plain).not.toMatch(/[\x1b\x07]/); // plain 纯净（搜索/选区复制单源）
    const ansi = renderBlockLines({ kind: 'markdown', doc }, 40);
    expect(ansi.join('\n')).toContain('\x1b]8;;https://example.com/page\x1b\\'); // 发射面超链在场
    expect(ansi.join('\n')).toContain('\x1b]8;;https://example.com/b\x1b\\'); // 裸 URL 同发
  });

  it('思考块展开体 runs 携 href（thinking 直转——CellGrid 往返退役）【修前红】', () => {
    const thinkingDoc = new StreamingMarkdown();
    thinkingDoc.update('思考 [链](https://a.com/th) 正文');
    const view = {
      text: '思考 [链](https://a.com/th) 正文',
      expanded: true,
      phase: 'settled' as const,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+t',
    };
    const lines = renderThinkingStyledLines(view, 40, thinkingDoc);
    // 件 C 后标签行（首行）嵌内容首行预览可含体文——本 it 锁体行链接游程，
    // find 限体行集（slice(1)）防预览行抢先命中
    const line = lines.slice(1).find((l) => l.plain.includes('链'));
    expect(line).toBeDefined();
    const run = line!.runs.find((r) => line!.plain.slice(r.start, r.end) === '链');
    expect(run?.href).toBe('https://a.com/th');
  });
});

describe('stableSlotLineCount 展开档算术（渲染热路径 D2——thinking 腿不进网格）', () => {
  it('展开档对拍：= renderThinkingStyledLines 行数 + doc 稳定面（含缺席 doc 即时构档形）', () => {
    const doc = new StreamingMarkdown();
    doc.update('# 标\n\n段落仍在流');
    const thinkingDoc = new StreamingMarkdown();
    thinkingDoc.update('# 想法\n\n思考正文');
    const slot: Extract<TranscriptBlock, { kind: 'streaming' }> = {
      kind: 'streaming',
      epoch: 1,
      text: '# 标\n\n段落仍在流',
      doc,
      thinking: '# 想法\n\n思考正文',
      thinkingDoc,
      thinkingSettled: true,
      thinkingExpanded: true,
      thinkingStartAt: null,
      thinkingSettledAt: null,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+t',
    };
    const view = {
      text: slot.thinking,
      expanded: true,
      phase: 'settled' as const,
      theme: slot.theme,
      toggleHint: slot.toggleHint,
    };
    for (const w of [60, 20, 7, 3]) {
      // doc 腿按渲染腿同宽计量（bullet 槽前缀宽 2——renderDocLines/rowsFor 同形）；
      // R-1 组合镜像账 = 头垫 1 + 腿间垫 1（thinking 与 doc 两腿在场——制度位垫行入稳定面）
      expect(stableSlotLineCount(slot, w)).toBe(
        2 + renderThinkingStyledLines(view, w, slot.thinkingDoc).length + doc.stableLineCount(w - 2),
      );
      // 体 doc 缺席形：即时构档回退（与渲染支路同形）
      expect(stableSlotLineCount({ ...slot, thinkingDoc: null }, w)).toBe(
        2 + renderThinkingStyledLines(view, w, null).length + doc.stableLineCount(w - 2),
      );
    }
  });

  it('词法锁：thinking 计数算术位在场（源码标记恰一处）', () => {
    const src = readFileSync(new URL('./transcript.ts', import.meta.url), 'utf8');
    expect((src.match(/渲染热路径 D2——思考行计数算术/g) ?? []).length).toBe(1);
  });
});

describe('stableSlotLineCount doc 腿计量宽（bullet 槽前缀 2——与渲染腿同宽）', () => {
  it('边界文本：全宽 1 行、减前缀宽 2 行 → 稳定面计 2（修前全宽计量计 1——冻结账与渲染行集漂移）', () => {
    const doc = new StreamingMarkdown();
    // 段落 29 列：宽 30 折 1 行、宽 28 折 2 行；尾随标题无换行收尾 = 不稳尾
    //（不进稳定面——计量面只看段落块）
    doc.update('a'.repeat(29) + '\n\n# 尾');
    const slot = slotOf(1, 'a'.repeat(29) + '\n\n# 尾', doc) as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(stableSlotLineCount(slot, 30, false)).toBe(2); // 修前红锚：全宽计量 = 1；R-1 豁免位剥头垫（零思考无双垫）
  });

  it('全稳形同源对拍：稳定面 = 尾窗渲染 total（renderSlotTailLines 的 rowsFor 同宽腿）', () => {
    const doc = new StreamingMarkdown();
    doc.update('a'.repeat(29) + '\n\n# 尾\n'); // 尾随换行——标题稳 → 全稳
    const slot = slotOf(1, 'a'.repeat(29) + '\n\n# 尾\n', doc) as Extract<TranscriptBlock, { kind: 'streaming' }>;
    // 全稳时稳定面即渲染全量行数：两侧宽度不同步即失配（修前红锚：3 ≠ 4）
    expect(stableSlotLineCount(slot, 30)).toBe(renderSlotTailLines(slot, 30, 0).total);
  });
});

/* ---------------- exec 折叠组（07 §4.1 V-3 注⑩ 符号册词条——窗口收口统一落卡） ---------------- */

/** bash 调用消息速构（exec 内建族——载荷保原始名 'bash'，判断位单源） */
const bashCallMsg = (id: string, command: string): AgentMessage =>
  assistantMsg('', [{ id, name: 'bash', arguments: { command } }]);

/** 直播路喂一对 bash 调用 + 结果（数据面首行 Exit code 形——成功 0 / 失败 1） */
function runBashPair(t: LiveTranscript, id: string, command: string, isError = false, details?: unknown): void {
  apply(t, { type: 'message_end', message: bashCallMsg(id, command) });
  apply(t, {
    type: 'message_end',
    message: toolResultMsg(`Exit code: ${isError ? 1 : 0}`, { toolCallId: id, isError, details }),
  });
}

describe('LiveTranscript exec 逐卡（直播路——R43：07 §4.1 L196 R29/spec-9 翻档，exec 折叠组卡退役）', () => {
  it('到达即落逐卡：三 bash 结果 → 三张 R28 compact 卡（修前窗内暂存、agent_end 收口一张 `• Ran 3 commands` 组卡）', () => {
    const t = new LiveTranscript();
    runBashPair(t, 'e1', 'echo a');
    runBashPair(t, 'e2', 'echo b');
    runBashPair(t, 'e3', 'echo c');
    // 修前红锚：三卡到达即落、零组数据（对标来源 codex tui/src/exec_cell/model.rs:111-135
    // add_call 仅探索 cell 接探索调用——非探索 exec 每命令独占一 cell 不聚合）
    const cards = t.snapshot.filter((b) => b.kind === 'tool-card') as Array<
      Extract<TranscriptBlock, { kind: 'tool-card' }>
    >;
    expect(cards).toHaveLength(3);
    expect(cards.every((c) => c.group === undefined)).toBe(true);
    expect(cards.map((c) => renderBlockStyledLines(c, 60)[1]!.plain)).toEqual([
      '• Ran echo a',
      '• Ran echo b',
      '• Ran echo c',
    ]);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot.filter((b) => b.kind === 'tool-card')).toHaveLength(3); // 收口零新增
  });

  it('失败卡逐卡呈现：失败条目卡头 `Exited (status N)` + 输出窗携诊断行（挖掘 40 轮件 B 逐卡形）、成功卡纯摘要', () => {
    const t = new LiveTranscript();
    runBashPair(t, 'e1', 'ls');
    apply(t, { type: 'message_end', message: bashCallMsg('e2', 'npm test') });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('Exit code: 1\nboom stderr', { toolCallId: 'e2', isError: true }),
    });
    runBashPair(t, 'e3', 'pwd');
    const cards = t.snapshot.filter((b) => b.kind === 'tool-card') as Array<
      Extract<TranscriptBlock, { kind: 'tool-card' }>
    >;
    expect(cards.map((c) => c.status)).toEqual(['success', 'error', 'success']);
    expect(
      renderBlockStyledLines(cards[1]!, 60)
        .map((l) => l.plain)
        .slice(1),
    ).toEqual(['• Exited (status 1) npm test', '  └ boom stderr']);
    expect(renderBlockStyledLines(cards[0]!, 60)[1]!.plain).toBe('• Ran ls');
  });

  it('逐卡三态：各卡自带终态（组级最差态聚合随组卡退役）', () => {
    const t = new LiveTranscript();
    runBashPair(t, 'e0', 'echo 0');
    runBashPair(t, 'e1', 'echo 1', true);
    runBashPair(t, 'e2', 'echo 2', false, { aborted: true });
    const cards = t.snapshot.filter((b) => b.kind === 'tool-card') as Array<{ status: string }>;
    expect(cards.map((c) => c.status)).toEqual(['success', 'error', 'aborted']);
  });

  it('孤儿在飞不落卡（无 toolResult 的 exec 调用不铸卡——在飞可见性归面板/状态行；直播路无 ⚙ 显形）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: bashCallMsg('e1', 'echo a') });
    runBashPair(t, 'e2', 'echo b');
    runBashPair(t, 'e3', 'echo c');
    apply(t, { type: 'agent_end', status: 'aborted', durationMs: 100 });
    const cards = t.snapshot.filter((b) => b.kind === 'tool-card');
    expect(cards).toHaveLength(2);
    expect(t.snapshot.some((b) => b.kind === 'tool-call')).toBe(false);
  });

  it('user 消息边界：逐卡已落、user 块在后（窗不跨 user 消息的防御位对逐卡零影响）', () => {
    const t = new LiveTranscript();
    runBashPair(t, 'e1', 'echo a');
    runBashPair(t, 'e2', 'echo b');
    apply(t, { type: 'message_end', message: userMsg('打断追问') });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card', 'user']);
  });

  it('探索族入窗翻档：read toolResult 到达不即时落卡（窗内暂存），agent_end 收口 N=1 逐条补落 R4 单卡', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'r1', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('文件内容', { toolCallId: 'r1' }) });
    // 探索组卡批翻档（07 §4.1 V-3 注⑩）：read 入探索窗非到达即落——修前红锚
    expect(t.snapshot).toHaveLength(0);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(1); // N=1 < 2 → 逐条补落
    expect(t.snapshot[0]).toMatchObject({ kind: 'tool-card', name: 'read' });
  });

  it('bash 到达切探索窗（探索组卡先收口、bash 卡即落——呈现序保真）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'r1', name: 'read', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'r1' }) });
    runBashPair(t, 'e1', 'echo a');
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card']);
    expect((t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>).name).toBe('read'); // 探索单卡先收口
    expect((t.snapshot[1] as Extract<TranscriptBlock, { kind: 'tool-card' }>).name).toBe('bash');
  });
});

/* ------- exec 卡时长主位真执行（挖掘 49 轮件 C——07 §4.1 UX 五问题批③ 翻档） ------- */

describe('exec 卡时长主位真执行（挖掘 49 轮件 C）', () => {
  /**
   * 时戳差腿：bash 调用 requestedAt = 1（assistantMsg 硬编码）+ 结果
   * timestamp = resultAt（toolResultMsg 硬编码 1——本面 override）——回退账
   * 恒 resultAt − 1 可精确断言（两账分离：details 真值 vs 时戳近似）。
   */
  function runBashGap(t: LiveTranscript, id: string, resultAt: number, details?: unknown): void {
    apply(t, { type: 'message_end', message: bashCallMsg(id, 'sleep 5') });
    apply(t, {
      type: 'message_end',
      message: {
        ...toolResultMsg('Exit code: 0', { toolCallId: id, ...(details !== undefined ? { details } : {}) }),
        timestamp: resultAt,
      },
    });
  }
  const singleCard = (t: LiveTranscript): Extract<TranscriptBlock, { kind: 'tool-card' }> =>
    t.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;

  it('主位主锁：details.durationMs=100 胜出时戳差 5000（修前红锚——修前显 5000 近似）', () => {
    const t = new LiveTranscript();
    runBashGap(t, 'e1', 5001, { durationMs: 100 });
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(singleCard(t).durationMs).toBe(100);
  });

  it('回退档：details 缺席（旧 durable 档等）时戳差近似维持 5000', () => {
    const t = new LiveTranscript();
    runBashGap(t, 'e1', 5001);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(singleCard(t).durationMs).toBe(5000);
  });

  it('守卫窄化：非 bash 工具 details 异形（operations 数组）不误读——近似档照走', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'g1', name: 'grep', arguments: { pattern: 'x', path: 'y' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: {
        ...toolResultMsg('grep 结果', {
          toolCallId: 'g1',
          // 异形：数组非 { durationMs } 形——bash 专属键守卫（call.name === 'bash'）
          // 先行不中，typeof number 双守卫再兜底
          details: [{ op: 'read', lines: 3 }],
        }),
        timestamp: 5001,
      },
    });
    apply(t, { type: 'agent_end', status: 'completed' });
    const card = singleCard(t);
    expect(card.name).toBe('grep');
    expect(card.durationMs).toBe(5000);
  });

  it('状态行退役锁（R28——③ 卡体首行状态行随 compact 形在折叠态退役；修前 `• 100ms` / `• 5.00s` dim 行在场必红）：durationMs 仍铸、展开态以收尾结果行回归', () => {
    const durationLine = (card: TranscriptBlock): string | undefined =>
      renderBlockStyledLines(card, 80)
        .map((l) => l.plain)
        // 状态行形 `• {时长}` / `({码}) · {时长}`（谓词收窄防卡头命令词误中）
        .find((p) => /^• \d/.test(p) || /^\(\d+\) · /.test(p));
    const t1 = new LiveTranscript();
    runBashGap(t1, 'e1', 5001, { durationMs: 100 });
    apply(t1, { type: 'agent_end', status: 'completed' });
    expect(singleCard(t1).durationMs).toBe(100); // 铸卡维持
    expect(durationLine(singleCard(t1))).toBeUndefined(); // 渲染面零状态行
    const t2 = new LiveTranscript();
    runBashGap(t2, 'e1', 5001);
    apply(t2, { type: 'agent_end', status: 'completed' });
    expect(singleCard(t2).durationMs).toBe(5000);
    expect(durationLine(singleCard(t2))).toBeUndefined();
    // 失败腿折叠态同退役：退出码由卡头标题 `Exited (status N)` 承载（无 `(1) · 时长` 行）
    const t3 = new LiveTranscript();
    apply(t3, { type: 'message_end', message: bashCallMsg('e1', 'npm test') });
    apply(t3, {
      type: 'message_end',
      message: toolResultMsg('Exit code: 1\nboom', { toolCallId: 'e1', isError: true, details: { durationMs: 1500 } }),
    });
    apply(t3, { type: 'agent_end', status: 'completed' });
    const folded = renderBlockStyledLines(singleCard(t3), 80).map((l) => l.plain);
    expect(folded.slice(1)).toEqual(['• Exited (status 1) npm test', '  └ boom']);
    // 展开态（R28 批注——codex detailed 形）：`$ ` 起头 + 收尾结果行 `✗ (1) • 1.50s`
    // （card.durationMs 消费位回归——铸卡维持由此兑现）
    const lines = renderBlockStyledLines({ ...singleCard(t3), expanded: true }, 80).map((l) => l.plain);
    expect(lines.slice(1)).toEqual(['$ npm test', '  └ boom', '✗ (1) • 1.50s']);
  });
});

describe('LiveTranscript exec 逐卡（投影路——R43 两路一致律：组卡退役后无窗聚合）', () => {
  /** 三对 bash 的投影语料 */
  const threePairs = [
    userMsg('问'),
    bashCallMsg('e1', 'echo a'),
    toolResultMsg('Exit code: 0', { toolCallId: 'e1' }),
    bashCallMsg('e2', 'echo b'),
    toolResultMsg('Exit code: 0', { toolCallId: 'e2' }),
    bashCallMsg('e3', 'echo c'),
    toolResultMsg('Exit code: 0', { toolCallId: 'e3' }),
  ];

  it('loadProjection 与直播路逐卡同形（两路一致律——修前两路各聚一张 N=3 组卡）', () => {
    const live = new LiveTranscript();
    for (const message of threePairs) apply(live, { type: 'message_end', message });
    apply(live, { type: 'agent_end', status: 'completed' });
    const proj = new LiveTranscript();
    proj.loadProjection(threePairs);
    expect(proj.snapshot).toEqual(live.snapshot);
    expect(proj.snapshot.map((b) => b.kind)).toEqual(['user', 'tool-card', 'tool-card', 'tool-card']);
    expect(proj.snapshot.slice(1).every((b) => (b as { group?: unknown }).group === undefined)).toBe(true);
  });

  it('两 user 段逐卡保序（投影序列无 agent_end 信号——段切分对 exec 逐卡零影响）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('一问'),
      bashCallMsg('a1', 'echo a'),
      toolResultMsg('Exit code: 0', { toolCallId: 'a1' }),
      bashCallMsg('a2', 'echo b'),
      toolResultMsg('Exit code: 0', { toolCallId: 'a2' }),
      userMsg('二问'),
      bashCallMsg('b1', 'echo c'),
      toolResultMsg('Exit code: 0', { toolCallId: 'b1' }),
    ]);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'tool-card', 'tool-card', 'user', 'tool-card']);
  });

  it('孤儿 ⚙ 显形：逐卡在前、孤儿简行在后（投影走查毕收口序与直播路同序）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      bashCallMsg('e1', 'echo a'),
      toolResultMsg('Exit code: 0', { toolCallId: 'e1' }),
      bashCallMsg('e2', 'echo b'),
      toolResultMsg('Exit code: 0', { toolCallId: 'e2' }),
      bashCallMsg('e3', 'echo c'),
      toolResultMsg('Exit code: 0', { toolCallId: 'e3' }),
      bashCallMsg('e4', 'echo d'), // 孤儿：无 toolResult（agent_end aborted 形常见）
    ]);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card', 'tool-card', 'tool-call']);
    expect((t.snapshot[3] as { name: string }).name).toBe('bash'); // 孤儿 ⚙ 简行照旧族
  });
});

/* ---------------- 探索组卡（07 §4.1 V-3 注⑩ 探索组卡批——单窗泛化两族） ---------------- */

describe('LiveTranscript 探索组卡（探索组卡批——单窗泛化直播路）', () => {
  /** 探索族调用+结果对速构（默认 read——args/错误面可覆写） */
  const runExplorePair = (
    t: LiveTranscript,
    id: string,
    over: {
      name?: string;
      args?: Record<string, unknown>;
      text?: string;
      isError?: boolean;
      details?: unknown;
    } = {},
  ): void => {
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id, name: over.name ?? 'read', arguments: over.args ?? {} }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg(over.text ?? 'ok', {
        toolCallId: id,
        isError: over.isError,
        details: over.details,
      }),
    });
  };

  it('判据谱：read/ls/find/grep 四员入窗（到达 0 卡）——插件名异族即落', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'e1', { name: 'read' });
    runExplorePair(t, 'e2', { name: 'ls' });
    runExplorePair(t, 'e3', { name: 'find', args: { pattern: '*.ts' } });
    runExplorePair(t, 'e4', { name: 'grep', args: { pattern: 'x' } });
    // 全员入探索窗（同族续窗）——到达即落翻档，在飞零正文行
    expect(t.snapshot).toHaveLength(0);
    apply(t, { type: 'message_end', message: assistantMsg('', [{ id: 'x1', name: '自定义插件', arguments: {} }]) });
    apply(t, { type: 'message_end', message: toolResultMsg('插件产物', { toolCallId: 'x1' }) });
    // 异族（other）到达即落：先收口探索窗（N=4 ≥ 2 组卡）再落插件卡
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card']);
    const [explore, plugin] = t.snapshot as Array<Extract<TranscriptBlock, { kind: 'tool-card' }>>;
    expect(explore!.group).toMatchObject({ kind: 'exploring', count: 4 });
    expect(plugin!.group).toBeUndefined(); // 插件工具不进组（ΔA⇏ΔC——白名单外即落）
    expect(plugin!.name).toBe('自定义插件');
  });

  it('N≥2 收口组卡：连续同工具双侧成功归并一 entry（args 保序去重并集——count 归并前）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'b.ts' } });
    expect(t.snapshot).toHaveLength(0); // 窗内暂存
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(1);
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.name).toBe('read'); // 组卡块 name = 窗首条目工具名（事实位）
    expect(group.status).toBe('success');
    expect(group.group).toEqual({
      kind: 'exploring',
      count: 2, // 归并前条目数
      entries: [{ tool: 'read', args: ['a.ts', 'b.ts'], status: 'success' }], // 归并后一 entry
    });
  });

  it('连续 read 去重归并：read a → read b → read a → args 单名录 [a, b]、count=3', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'b.ts' } });
    runExplorePair(t, 'r3', { args: { path: 'a.ts' } });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.group).toMatchObject({ count: 3, entries: [{ tool: 'read', args: ['a.ts', 'b.ts'] }] });
  });

  it("摘要键序表：ls 缺省 path → ['.']；find/grep [pattern, path?]；非 string 坏形缺席", () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'l1', { name: 'ls' }); // 无 path
    runExplorePair(t, 'g1', { name: 'grep', args: { pattern: 'export', path: 'src/' } });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.group).toMatchObject({
      entries: [
        { tool: 'ls', args: ['.'] }, // 缺省 '.' 显式呈现（诚实形）
        { tool: 'grep', args: ['export', 'src/'] }, // 键序 pattern 前 path 后
      ],
    });
    // 非 string 坏形守卫：path=42 → 该键诚实缺席（不进摘要零崩；异工具防归并配对凑窗）
    const t2 = new LiveTranscript();
    runExplorePair(t2, 'r1', { args: { path: 42 } });
    runExplorePair(t2, 'l1', { name: 'ls' });
    apply(t2, { type: 'agent_end', status: 'completed' });
    expect((t2.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>).group).toMatchObject({
      entries: [
        { tool: 'read', args: [] }, // 坏形键缺席 → 空摘要（诚实缺席非伪值）
        { tool: 'ls', args: ['.'] },
      ],
    });
  });

  it('异族到达先收口后落保序：read×2 → bash 到达 → [探索组卡, bash 单卡]（R43：bash 到达即落逐卡——修前入 exec 窗暂存至 agent_end）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'b.ts' } });
    runBashPair(t, 'e1', 'echo hi');
    // bash 到达即收口探索窗（N=2 组卡落位）+ bash 卡即落（修前红锚：bash 入 exec 窗暂存、仅 1 卡）
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card']);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card']);
    expect(t.snapshot[0]).toMatchObject({ group: { kind: 'exploring', count: 2 } });
    expect(t.snapshot[1]).toMatchObject({ name: 'bash' });
    expect((t.snapshot[1] as Extract<TranscriptBlock, { kind: 'tool-card' }>).group).toBeUndefined(); // 逐卡
  });

  it('修前红锚：bash→read→bash 到达序 = 三窗各 N=1 三逐卡序（异族到达即切窗——修前 read 即时落+exec 窗跨打断合组 N=2）', () => {
    const t = new LiveTranscript();
    runBashPair(t, 'e1', 'echo a');
    runExplorePair(t, 'r1', { args: { path: 'x.ts' } });
    runBashPair(t, 'e2', 'echo b');
    // e1 即落逐卡 + read 入探索窗；e2 到达切探索窗（r1 单卡）+ e2 即落（R43——三卡到达即齐）
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-card', 'tool-card']);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot.map((b) => b.kind).every((k) => k === 'tool-card')).toBe(true);
    expect(t.snapshot.map((b) => (b as Extract<TranscriptBlock, { kind: 'tool-card' }>).name)).toEqual([
      'bash',
      'read',
      'bash',
    ]); // 块序 = 到达序
    expect(t.snapshot.every((b) => (b as { group?: unknown }).group === undefined)).toBe(true); // 三窗各 N=1 全逐卡
  });

  it('失败不切窗（R43——07 §4.1 L196 R29/spec-7、spec-9 翻档）：失败条目留在同组、后续探索续窗（修前 failedSeen 封闭——失败后探索开新窗）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'bad.toml' }, text: 'ENOENT: no such file', isError: true });
    runExplorePair(t, 'r3', { args: { path: 'c.ts' } });
    // r2 失败入窗不封闭：r3 续同窗——到达零切窗、零落卡（修前红锚：r3 到达即切窗落 r1/r2 组卡）
    expect(t.snapshot).toHaveLength(0);
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(t.snapshot).toHaveLength(1);
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.status).toBe('error'); // 组级最差态
    expect(group.group).toMatchObject({
      kind: 'exploring',
      count: 3,
      entries: [
        { tool: 'read', args: ['a.ts'], status: 'success' },
        { tool: 'read', args: ['bad.toml'], status: 'error', errorFirstLine: 'ENOENT: no such file' }, // 失败独立行不归并
        { tool: 'read', args: ['c.ts'], status: 'success' },
      ],
    });
  });

  it('失败条目携退出码（R43）：回执首行 Exit code: N 解析入 entry.exitCode（无码形缺席；成功零码不铸）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'g1', {
      name: 'grep',
      args: { pattern: 'x' },
      text: 'Exit code: 1\n(no matches)',
      isError: true,
    });
    runExplorePair(t, 'r1', { args: { path: 'ok.ts' }, text: 'Exit code: 0\ncontent' });
    runExplorePair(t, 'r2', { args: { path: 'bad.ts' }, text: '[FS_NOT_FOUND] 文件不存在', isError: true });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    const entries = (group.group as Extract<ToolCardGroupData, { kind: 'exploring' }>).entries;
    expect(entries[0]).toMatchObject({ tool: 'grep', status: 'error', exitCode: 1 });
    expect(entries[1]).toMatchObject({ tool: 'read', args: ['ok.ts'], status: 'success' });
    expect(entries[1]!.exitCode).toBeUndefined();
    expect(entries[2]).toMatchObject({ tool: 'read', args: ['bad.ts'], status: 'error' });
    expect(entries[2]!.exitCode).toBeUndefined(); // 内建工具无码形
  });

  it('【说明级 #10 修前红】探索组有码失败条目诊断行跳过 Exit code: 行取真实诊断首行（仅退出码行时不重复挂诊断行）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'g1', {
      name: 'grep',
      args: { pattern: 'foo' },
      text: 'Exit code: 2\nrg: permission denied',
      isError: true,
    });
    runExplorePair(t, 'g2', {
      name: 'grep',
      args: { pattern: 'bar' },
      text: 'Exit code: 1',
      isError: true,
    });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    const entries = (group.group as Extract<ToolCardGroupData, { kind: 'exploring' }>).entries;
    expect(entries[0]).toMatchObject({
      tool: 'grep',
      status: 'error',
      exitCode: 2,
      errorFirstLine: 'rg: permission denied',
    });
    expect(entries[1]).toMatchObject({ tool: 'grep', status: 'error', exitCode: 1 });
    expect(entries[1]!.errorFirstLine).toBeUndefined();
  });

  it('【N4 修前红】负退出码头行不作诊断行下挂：Exit code: -1 整行跳过（信号终止 / 子进程替换形）', () => {
    // 修前正则 /^Exit code: \d+$/ 不认负号 → `Exit code: -1` 被当诊断首行下挂
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'g1', { name: 'grep', args: { pattern: 'x' }, text: 'Exit code: -1', isError: true });
    runExplorePair(t, 'g2', { name: 'grep', args: { pattern: 'y' }, text: 'Exit code: -2\nkilled', isError: true });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    const entries = (group.group as Extract<ToolCardGroupData, { kind: 'exploring' }>).entries;
    expect(entries[1]).toMatchObject({ tool: 'grep', status: 'error', exitCode: -1 });
    expect(entries[1]!.errorFirstLine).toBeUndefined(); // 仅退出码行——不下挂诊断
    expect(entries[2]).toMatchObject({ tool: 'grep', status: 'error', exitCode: -2 });
    expect(entries[2]!.errorFirstLine).toBe('killed'); // 退出码行跳过、取真实诊断行
  });

  it('中止同律（R43 同轴）：⏹ 条目入组独立行、窗不封闭', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'b.ts' }, text: '中断', details: { aborted: true } });
    runExplorePair(t, 'r3', { args: { path: 'c.ts' } });
    apply(t, { type: 'agent_end', status: 'completed' });
    const group = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(group.status).toBe('aborted'); // 中止优先于失败（最差态序）
    expect(group.group).toMatchObject({
      count: 3,
      entries: [
        { tool: 'read', args: ['a.ts'], status: 'success' },
        { tool: 'read', args: ['b.ts'], status: 'aborted' }, // 无 errorFirstLine（仅 error 态铸诊断行）
        { tool: 'read', args: ['c.ts'], status: 'success' },
      ],
    });
  });

  it('user 消息边界收口：先收口落组卡、user 块在后（窗不跨 user 消息——防御位锚）', () => {
    const t = new LiveTranscript();
    runExplorePair(t, 'r1', { args: { path: 'a.ts' } });
    runExplorePair(t, 'r2', { args: { path: 'b.ts' } });
    apply(t, { type: 'message_end', message: userMsg('打断追问') });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'user']);
  });
});

describe('LiveTranscript 探索组卡（探索组卡批——投影路窗聚合）', () => {
  /**
   * 同窗 ≥2 形语料——2026-12-03 R109 改钉：assistant 开槽前收口组窗（07 篇 L196
   * R109 批注——探索组窗不跨 assistant 消息边界），组卡只在**同一 assistant 消息**的
   * 并行调用间成形；两 read 须同载一条 assistant 消息才同窗（修前语料两 read 分载
   * 两条 assistant 消息、直播路不发 message_start 才并窗——投影路 R109 后按消息段切）。
   */
  const twoReadPairs = [
    userMsg('问'),
    assistantMsg('', [
      { id: 'r1', name: 'read', arguments: { path: 'a.ts' } },
      { id: 'r2', name: 'read', arguments: { path: 'b.ts' } },
    ]),
    toolResultMsg('ok', { toolCallId: 'r1' }),
    toolResultMsg('ok', { toolCallId: 'r2' }),
  ];

  it('两路一致律：直播收口组卡 ≡ loadProjection 窗聚合组卡（逐字段）', () => {
    const live = new LiveTranscript();
    for (const message of twoReadPairs) {
      if (message.role === 'assistant') apply(live, { type: 'message_start', role: 'assistant' });
      apply(live, { type: 'message_end', message });
    }
    apply(live, { type: 'agent_end', status: 'completed' });
    const proj = new LiveTranscript();
    proj.loadProjection(twoReadPairs);
    expect(proj.snapshot).toEqual(live.snapshot);
    expect((proj.snapshot[1] as Extract<TranscriptBlock, { kind: 'tool-card' }>).group).toMatchObject({
      kind: 'exploring',
      count: 2,
    });
  });

  it('投影 user 段切分：两窗各自求值（段即窗——探索族同律）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      userMsg('一问'),
      assistantMsg('', [
        { id: 'r1', name: 'read', arguments: { path: 'a.ts' } },
        { id: 'r2', name: 'read', arguments: { path: 'b.ts' } },
      ]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      toolResultMsg('ok', { toolCallId: 'r2' }),
      userMsg('二问'),
      assistantMsg('', [{ id: 'r3', name: 'read', arguments: { path: 'c.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r3' }),
    ]);
    // 前窗 N=2 组卡 + 后窗 N=1 逐卡——两窗互不串账
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'tool-card', 'user', 'tool-card']);
    expect(t.snapshot[1]).toMatchObject({ group: { kind: 'exploring', count: 2 } });
    expect(t.snapshot[3]).toMatchObject({ name: 'read' });
    expect((t.snapshot[3] as Extract<TranscriptBlock, { kind: 'tool-card' }>).group).toBeUndefined();
  });

  it('投影走查毕收口 + 探索孤儿 ⚙ 兜底：组卡在前孤儿在后（收口序与直播路同序）', () => {
    const t = new LiveTranscript();
    t.loadProjection([
      assistantMsg('', [
        { id: 'r1', name: 'read', arguments: { path: 'a.ts' } },
        { id: 'r2', name: 'read', arguments: { path: 'b.ts' } },
      ]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      toolResultMsg('ok', { toolCallId: 'r2' }),
      assistantMsg('', [{ id: 'r3', name: 'ls', arguments: {} }]), // 孤儿：无 toolResult
    ]);
    expect(t.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-call']);
    expect(t.snapshot[0]).toMatchObject({ group: { count: 2 } }); // 孤儿不入 N
    expect((t.snapshot[1] as { name: string }).name).toBe('ls'); // 探索孤儿 ⚙ 简行照旧族
  });
});

describe('R109 assistant 开槽前收口探索组窗（07 篇 L196 R109 批注——窗不跨 assistant 消息边界）', () => {
  /** 一条 assistant 消息全程（message_start → message_end；text 非空时直换 partial 后定稿） */
  const liveAssistantTurn = (t: LiveTranscript, message: AgentMessage): void => {
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_end', message });
  };
  /** 块序签名（kind + 组形 + 卡名） */
  const signatureOf = (t: LiveTranscript): string[] =>
    t.snapshot.map((b) => {
      if (b.kind === 'tool-card')
        return b.group !== undefined ? `card:${b.name}:group${b.group.count}` : `card:${b.name}`;
      return b.kind;
    });

  it('直播路：文字₁ → read → 文字₂ → read → agent_end ⇒ [md₁][read 卡][md₂][read 卡]（修前红：[md₁][md₂][组卡 N=2]）', () => {
    const t = new LiveTranscript();
    liveAssistantTurn(t, assistantMsg('文字一'));
    liveAssistantTurn(t, assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]));
    apply(t, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'r1' }) });
    liveAssistantTurn(t, assistantMsg('文字二'));
    liveAssistantTurn(t, assistantMsg('', [{ id: 'r2', name: 'read', arguments: { path: 'b.ts' } }]));
    apply(t, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'r2' }) });
    apply(t, { type: 'agent_end', status: 'completed' });
    expect(signatureOf(t)).toEqual(['markdown', 'card:read', 'markdown', 'card:read']);
    // 两卡各自独立（无组数据）
    for (const b of t.snapshot) {
      if (b.kind === 'tool-card') expect(b.group).toBeUndefined();
    }
  });

  it('【乙 B1 修前红】纯 toolCall 多轮串行 read/grep 跨轮聚合为探索组卡（直播路含 message_start/空 update 与投影路一致）', () => {
    const messages: AgentMessage[] = [
      assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      assistantMsg('', [{ id: 'g1', name: 'grep', arguments: { pattern: 'foo' } }]),
      toolResultMsg('ok', { toolCallId: 'g1' }),
    ];
    const live = new LiveTranscript();
    for (const message of messages) {
      if (message.role === 'assistant') {
        apply(live, { type: 'message_start', role: 'assistant' });
        // 模拟纯 toolCall 流式 partial（正文与思考皆空）
        apply(live, { type: 'message_update', role: 'assistant', partial: message });
      }
      apply(live, { type: 'message_end', message });
    }
    apply(live, { type: 'agent_end', status: 'completed' });
    expect(signatureOf(live)).toEqual(['card:read:group2']);

    const proj = new LiveTranscript();
    proj.loadProjection(messages);
    expect(signatureOf(proj)).toEqual(['card:read:group2']);
    expect(proj.snapshot).toEqual(live.snapshot);
  });

  it('【乙 B1 修前红】文字穿插拆两组（直播 + 投影两路）：read×2 → 文字 → grep×2 ⇒ [组卡2, md, 组卡2] 且直播槽恒居尾', () => {
    const messages: AgentMessage[] = [
      assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      assistantMsg('', [{ id: 'r2', name: 'read', arguments: { path: 'b.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r2' }),
      assistantMsg('中间分析'),
      assistantMsg('', [{ id: 'g1', name: 'grep', arguments: { pattern: 'x' } }]),
      toolResultMsg('ok', { toolCallId: 'g1' }),
      assistantMsg('', [{ id: 'g2', name: 'grep', arguments: { pattern: 'y' } }]),
      toolResultMsg('ok', { toolCallId: 'g2' }),
    ];
    const live = new LiveTranscript();
    // 第一组两轮纯 toolCall
    liveAssistantTurn(live, messages[0]!);
    apply(live, { type: 'message_end', message: messages[1]! });
    liveAssistantTurn(live, messages[2]!);
    apply(live, { type: 'message_end', message: messages[3]! });
    // message_start 尚未见正文：组窗仍在飞（不提前切窗）
    apply(live, { type: 'message_start', role: 'assistant' });
    expect(live.snapshot.map((b) => b.kind)).toEqual(['streaming']);
    // 首条非空 message_update：先暂摘尾槽 → 收口组窗 → 放回尾槽（槽恒居尾）
    apply(live, { type: 'message_update', role: 'assistant', partial: messages[4]! });
    expect(live.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'streaming']);
    expect((live.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>).group).toMatchObject({ count: 2 });
    apply(live, { type: 'message_end', message: messages[4]! });
    // 第二组两轮纯 toolCall
    liveAssistantTurn(live, messages[5]!);
    apply(live, { type: 'message_end', message: messages[6]! });
    liveAssistantTurn(live, messages[7]!);
    apply(live, { type: 'message_end', message: messages[8]! });
    apply(live, { type: 'agent_end', status: 'completed' });
    expect(signatureOf(live)).toEqual(['card:read:group2', 'markdown', 'card:grep:group2']);

    const proj = new LiveTranscript();
    proj.loadProjection(messages);
    expect(signatureOf(proj)).toEqual(['card:read:group2', 'markdown', 'card:grep:group2']);
    expect(proj.snapshot).toEqual(live.snapshot);
  });

  it('【乙 B1 修前红】非流式直达 message_end、errorMessage 终态、thinking-only 与 R134 切回开槽均在可见内容时切窗', () => {
    // 1. errorMessage 终态（正文与思考皆空）直达 message_end 切窗
    const errMsgs: AgentMessage[] = [
      assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      assistantMsg('', [], '', 'upstream 500'),
    ];
    const liveErr = new LiveTranscript();
    liveAssistantTurn(liveErr, errMsgs[0]!);
    apply(liveErr, { type: 'message_end', message: errMsgs[1]! });
    liveAssistantTurn(liveErr, errMsgs[2]!);
    apply(liveErr, { type: 'agent_end', status: 'failed' });
    expect(signatureOf(liveErr)).toEqual(['card:read', 'error']);
    const projErr = new LiveTranscript();
    projErr.loadProjection(errMsgs);
    expect(signatureOf(projErr)).toEqual(['card:read', 'error']);

    // 2. R134 无槽直接收非空 message_update 自动开槽并先收口组窗（槽恒居尾）
    const liveR134 = new LiveTranscript();
    liveAssistantTurn(liveR134, assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]));
    apply(liveR134, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'r1' }) });
    // 不发 message_start，直接发带正文 partial 的 message_update
    apply(liveR134, { type: 'message_update', role: 'assistant', partial: assistantMsg('续流文本') });
    expect(liveR134.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'streaming']);
  });

  it('投影路：assistant 消息段起锚——文字₁ → read → 文字₂ → read 重放块序与直播路一致', () => {
    const messages: AgentMessage[] = [
      assistantMsg('文字一'),
      assistantMsg('', [{ id: 'r1', name: 'read', arguments: { path: 'a.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r1' }),
      assistantMsg('文字二'),
      assistantMsg('', [{ id: 'r2', name: 'read', arguments: { path: 'b.ts' } }]),
      toolResultMsg('ok', { toolCallId: 'r2' }),
    ];
    const live = new LiveTranscript();
    for (const message of messages) {
      if (message.role === 'assistant') apply(live, { type: 'message_start', role: 'assistant' });
      apply(live, { type: 'message_end', message });
    }
    apply(live, { type: 'agent_end', status: 'completed' });
    const proj = new LiveTranscript();
    proj.loadProjection(messages);
    expect(signatureOf(proj)).toEqual(['markdown', 'card:read', 'markdown', 'card:read']);
    expect(proj.snapshot).toEqual(live.snapshot);
  });
});

describe('R121 tab 8 列停靠——正文 doc 承 bullet 槽起列（07 篇 L206 翻档注 / L219 勘注）', () => {
  const rowTexts = (lines: readonly { plain: string }[]): string[] => lines.map((l) => l.plain);

  it('代码块含 tab：行集携 \\t 原样、列位 = 停靠投影（`• ` 前缀起列 2：tab@2 推到 8）——修前红：展开两空格', () => {
    const doc = MarkdownDoc.of('```\n\tfoo\tbar\n```', DEFAULT_THEME, 2);
    const lines = renderBlockStyledLines({ kind: 'markdown', doc }, 40, false);
    expect(rowTexts(lines)).toEqual(['• \tfoo\tbar']); // tab 原样入行集（inline 透传终端停靠）
    expect(stringWidth(lines[0]!.plain)).toBe(19); // • 0 / 空格 1 / tab→8 / foo 8-10 / tab→16 / bar 16-18（末列 19）
    // 无起列（0）对照：tab@1 → 8 → foo 8-10 → 同停靠位（此例 gutter 2 恰不改变停靠位）；
    // 起列差异在 col 2 的 tab 可见：'\tfoo' @起 2 → tab@2 推 6 → foo@8；@起 0 → foo@8——
    // 改用 'ab\tfoo'：起 2 → tab@4 → 8；起 0 → tab@2 → 8；改 'abcd\tfoo'：起 2 tab@6→8；起 0 tab@4→8 —— 取
    // 'abcdefg\tfoo'：起 2 tab@9 → 16（foo@16）；起 0 tab@7 → 8（foo@8）——起列承接可辨
    // 起列 2：abcdefg@2-8 → tab@9 停靠位 16 → foo@16-18 → 相对宽 17；起列 0：tab@7 → 8 → foo@8-10 → 宽 11
    expect(
      stringWidth(
        MarkdownDoc.of('```\nabcdefg\tfoo\n```', DEFAULT_THEME, 2)
          .rowsFor(38)[0]!
          .map((c) => c.grapheme)
          .join(''),
        2,
      ),
    ).toBe(17);
    expect(
      stringWidth(
        MarkdownDoc.of('```\nabcdefg\tfoo\n```')
          .rowsFor(38)[0]!
          .map((c) => c.grapheme)
          .join(''),
      ),
    ).toBe(11);
  });

  it('含 tab 代码块折行后列位 = 停靠投影：`\\t` + 30×a @20 → [• \\t + 12a][  + 18a]（各行宽 ≤ 列宽）', () => {
    const doc = MarkdownDoc.of('```\n\t' + 'a'.repeat(30) + '\n```', DEFAULT_THEME, 2);
    const lines = renderBlockStyledLines({ kind: 'markdown', doc }, 20, false);
    expect(rowTexts(lines)).toEqual(['• \t' + 'a'.repeat(12), '  ' + 'a'.repeat(18)]);
    for (const line of lines) expect(stringWidth(line.plain)).toBeLessThanOrEqual(20);
    expect(stringWidth(lines[0]!.plain)).toBe(20); // • 0 / 空格 1 / tab→8 / a@8-19（首行恰满 20 列）
    expect(stringWidth(lines[1]!.plain)).toBe(20); // 续行 2 空格 + 18 a
  });

  it('流式开栏 / 闭栏承接（R33）在起列 2 下同产：含 tab 行（含折行）开栏帧与闭栏帧行集逐字素全等', () => {
    const open = new StreamingMarkdown(DEFAULT_THEME, 2);
    open.update('```\n\tfoo\tbar\n\t' + 'a'.repeat(30) + '\n');
    const closed = new StreamingMarkdown(DEFAULT_THEME, 2);
    closed.update('```\n\tfoo\tbar\n\t' + 'a'.repeat(30) + '\n```\n');
    const openRows = open.rowsFor(18);
    const closedRows = closed.rowsFor(18);
    expect(openRows.map((row) => row.map((c) => c.grapheme).join(''))).toEqual([
      '\tfoo\tbar',
      '\t' + 'a'.repeat(12),
      'a'.repeat(18),
    ]);
    expect(closedRows).toEqual(openRows);
    expect(open.stableLineCount(18)).toBe(3);
    expect(closed.stableLineCount(18)).toBe(3);
    // 起列 0 对照（thinking 体）：'abcdefg\tfoo' @38 → tab@7 → 8（foo@8）宽 11 vs 起列 2 tab@9 → 16 宽 14
    const zero = new StreamingMarkdown(DEFAULT_THEME);
    zero.update('```\nabcdefg\tfoo\n');
    expect(
      stringWidth(
        zero
          .rowsFor(38)[0]!
          .map((c) => c.grapheme)
          .join(''),
      ),
    ).toBe(11);
  });

  it('user 块承 `› ` 起列：`a\\tbc` 续行 tab@3 推到 8；发射字节透传 \\t（inline 交终端停靠）', () => {
    const lines = renderBlockStyledLines({ kind: 'user', text: 'a\tbc', theme: DEFAULT_THEME }, 40, false);
    const body = lines.find((l) => l.plain.startsWith('› '));
    expect(body!.plain).toBe('› a\tbc');
    expect(stringWidth(body!.plain)).toBe(10); // › 0 / 空格 1 / a 2 / tab→8 / bc 8-9（末列 10）
    expect(styledLineToAnsi(body!)).not.toContain('\x1b]8;;'); // 非链行零 OSC（对照——透传形不引入序列）
    expect(styledLineToAnsi(body!)).toContain('\t'); // 透传（inline 交终端停靠）
  });
});

describe('R107 后到引用定义的定稿权威重建请求（07 篇 L196 R31 批注尾——message_end 触发既有 authoritativeRepaint）', () => {
  /** 流式一帧（partial 全量快照直换） */
  const streamFrame = (t: LiveTranscript, partial: AssistantMessage): void => {
    apply(t, { type: 'message_update', role: 'assistant', partial });
  };

  it('引用先到定义后到 → message_end 置请求位（读清一次）；定稿块按终态定义解析为链', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    streamFrame(t, assistantMsg('见 [foo][1] 说明\n'));
    streamFrame(t, assistantMsg('见 [foo][1] 说明\n\n[1]: https://e.com/one\n'));
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(false); // 流式期不请求（定稿才收口）
    apply(t, { type: 'message_end', message: assistantMsg('见 [foo][1] 说明\n\n[1]: https://e.com/one\n') });
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(true); // 修前红：无此面（字面行陈旧面滞留 scrollback）
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(false); // 读后即清
    // 定稿块行集 = 链形（scrollback 权威重建后屏面即此）
    const md = t.snapshot[t.snapshot.length - 1] as Extract<TranscriptBlock, { kind: 'markdown' }>;
    const lines = renderBlockStyledLines(md, 40, false);
    expect(lines[0]!.plain).toContain('见 foo 说明');
    expect(lines[0]!.plain).not.toContain('[foo][1]');
    expect(lines[0]!.runs.some((run) => run.href === 'https://e.com/one')).toBe(true);
  });

  it('定义与引用同帧到达（流式期即解析为链）→ 零请求（不白付重画代价）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    streamFrame(t, assistantMsg('见 [foo][1]\n\n[1]: https://e.com/one\n'));
    apply(t, { type: 'message_end', message: assistantMsg('见 [foo][1]\n\n[1]: https://e.com/one\n') });
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(false);
  });

  it('引用始终未定义（终态仍字面——两态一致）→ 零请求', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    streamFrame(t, assistantMsg('见 [x][nope]\n'));
    apply(t, { type: 'message_end', message: assistantMsg('见 [x][nope]\n\n[1]: https://e.com/one\n') });
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(false);
  });

  it('降档槽（doc = null 纯文本直推）无账可判 → 零请求', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    streamFrame(t, assistantMsg('见 [foo][1]\n'));
    t.setStreamingPlain();
    apply(t, { type: 'message_end', message: assistantMsg('见 [foo][1]\n\n[1]: https://e.com/one\n') });
    expect(t.consumeAuthoritativeRepaintRequest()).toBe(false);
  });
});

describe('thinkingDoc 折叠期跳过更新（渲染热路径 D3——ctrl+t 展开时重建承接）', () => {
  /** 单帧思考 partial */
  const thinkingPartial = (thinking: string): AgentEvent => ({
    type: 'message_update',
    role: 'assistant',
    partial: {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking },
        { type: 'text', text: '正文' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    },
  });

  it('折叠期跳过：逐帧 message_update 不换血 thinkingDoc（修前红锚——无条件 update 使账面随最新）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, thinkingPartial('思考一'));
    const slot1 = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    apply(t, thinkingPartial('思考一继续更长'));
    const slot2 = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot2.thinking).toBe('思考一继续更长'); // 槽面思考文照常换新（标签行字数随动）
    expect(slot2.thinkingDoc).toBe(slot1.thinkingDoc); // 同一实例（槽展开携带引用）
    expect(slot2.thinkingDoc?.text).toBeNull(); // 体 doc 全程零换入——折叠档从起步就不布局它（修前红锚：无条件 update 使账面随最新 '思考一继续更长'）
  });

  it('ctrl+t 展开重建：翻转进展开档时 thinkingDoc 重建承接最新思考（展开渲染零陈旧）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, thinkingPartial('思考一'));
    apply(t, thinkingPartial('思考一继续更长'));
    t.toggleThinking(); // 折叠 → 展开
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot.thinkingExpanded).toBe(true);
    expect(slot.thinkingDoc?.text).toBe('思考一继续更长'); // 重建承接最新——展开体行不陈旧
    // 展开档后续帧照常增量（不再跳过）
    apply(t, thinkingPartial('思考一继续更长再加长'));
    const slot2 = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot2.thinkingDoc?.text).toBe('思考一继续更长再加长');
    // 行为等价锁：展开渲染呈现最新思考全文
    const lines = renderBlockStyledLines(slot2, 60);
    expect(lines.some((l) => l.plain.includes('思考一继续更长再加长'))).toBe(true);
  });

  it('展开期折叠回跳过：toggle 回折叠后体 doc 再停更、再展开再重建（双向翻转零陈旧）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, thinkingPartial('阶段一'));
    t.toggleThinking(); // 展开
    apply(t, thinkingPartial('阶段一阶段二')); // 展开档——照常更新
    t.toggleThinking(); // 折叠
    apply(t, thinkingPartial('阶段一阶段二阶段三')); // 折叠档——跳过
    const slot = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot.thinkingDoc?.text).toBe('阶段一阶段二');
    t.toggleThinking(); // 再展开——重建
    const slot2 = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    expect(slot2.thinkingDoc?.text).toBe('阶段一阶段二阶段三');
  });
});

describe('块间空行制度（Codex 样式复刻批 R-1——07 §4.1 直播路注①：每块渲染层前垫 1 素空行，首块豁免位 leadingGap=false top:0 无垫）', () => {
  /** 空行判据（素垫形——plain 空且零游程） */
  const isBlank = (line: { plain: string }) => line.plain === '';
  /** 流式 doc 速构（rewriteExpandedFlags 同构——new + update 全量） */
  const mkDoc = (text: string): StreamingMarkdown => {
    const doc = new StreamingMarkdown(DEFAULT_THEME);
    doc.update(text);
    return doc;
  };
  /** 双腿槽速构（思考 settled 折叠档 + doc 一行） */
  const twoLegSlot = (thinking: string, text: string): Extract<TranscriptBlock, { kind: 'streaming' }> =>
    ({
      ...slotOf(1, text, mkDoc(text)),
      thinking,
      thinkingDoc: null,
      thinkingSettled: true,
      thinkingStartAt: 1,
      thinkingSettledAt: 2,
    }) as Extract<TranscriptBlock, { kind: 'streaming' }>;

  it('markdown 块前垫：缺省首行空行 + leadingGap=false 剥垫首行即内容', () => {
    const block: TranscriptBlock = { kind: 'markdown', doc: MarkdownDoc.of('# 标题', DEFAULT_THEME) };
    const padded = renderBlockStyledLines(block, 40);
    expect(padded.length).toBeGreaterThan(1);
    expect(isBlank(padded[0]!)).toBe(true);
    expect(isBlank(padded[1]!)).toBe(false);
    const bare = renderBlockStyledLines(block, 40, false);
    expect(bare.length).toBe(padded.length - 1);
    expect(isBlank(bare[0]!)).toBe(false);
  });

  it('thinking 块前垫：同律（缺省 [空,标签行,…] / 豁免 [标签行,…]）', () => {
    const block: TranscriptBlock = {
      kind: 'thinking',
      text: '思考体',
      expanded: false,
      durationMs: undefined,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+t',
      doc: MarkdownDoc.of('思考体', DEFAULT_THEME),
    };
    const padded = renderBlockStyledLines(block, 40);
    expect(isBlank(padded[0]!)).toBe(true);
    expect(isBlank(padded[1]!)).toBe(false);
    const bare = renderBlockStyledLines(block, 40, false);
    expect(bare.length).toBe(padded.length - 1);
    expect(isBlank(bare[0]!)).toBe(false);
  });

  it('简行族前垫：tool-call / tool-result / error / compaction 同律（tool-card 既有垫并入制度不再单列）', () => {
    const blocks: TranscriptBlock[] = [
      { kind: 'tool-call', name: 'read', brief: ' 简述' },
      { kind: 'tool-result', brief: ' 简述' },
      { kind: 'error', text: '出错了', theme: DEFAULT_THEME },
      { kind: 'compaction', count: 3 },
    ];
    for (const block of blocks) {
      const padded = renderBlockStyledLines(block, 40);
      expect(isBlank(padded[0]!)).toBe(true);
      expect(isBlank(padded[1]!)).toBe(false);
      const bare = renderBlockStyledLines(block, 40, false);
      expect(bare.length).toBe(padded.length - 1);
    }
  });

  it('user 块 = 通用垫 + 既有三明治（前视觉 2 空行——外素垫 + 内包夹）；豁免形剥通用垫留包夹空行', () => {
    const block: TranscriptBlock = { kind: 'user', text: '你好', theme: DEFAULT_THEME };
    const padded = renderBlockStyledLines(block, 40);
    expect(isBlank(padded[0]!)).toBe(true); // 通用垫（制度行）
    expect(isBlank(padded[1]!)).toBe(true); // 三明治首空行（块内行——豁免不剥）
    expect(padded[2]!.plain.startsWith('› ')).toBe(true);
    const bare = renderBlockStyledLines(block, 40, false);
    expect(isBlank(bare[0]!)).toBe(true); // 包夹空行保留
    expect(bare[1]!.plain.startsWith('› ')).toBe(true);
  });

  it('user 折行宽 −3（前缀 2 + 右缘 1——与 composer innerWidth 同口径）', () => {
    // columns=8 → 内容宽 5：10 字符纯串折 ['abcde','fghij']；首行 '› abcde'
    const block: TranscriptBlock = { kind: 'user', text: 'abcdefghij', theme: DEFAULT_THEME };
    const lines = renderBlockStyledLines(block, 8, false);
    expect(lines[1]!.plain).toBe('› abcde');
    expect(lines[2]!.plain).toBe('  fghij');
  });

  it('槽组合镜像：[垫]+think+[腿间垫]+doc（两腿各前 1 素空行）；leadingGap=false 无头垫；text-only = [垫]+doc', () => {
    const twoLegs = twoLegSlot('思考', 'hello');
    const tail = renderSlotTailLines(twoLegs, 40, 0);
    // 折叠档思考 = 标签 1 行；doc 'hello' 1 行 → 总 = 垫 1 + 思考 1 + 腿间垫 1 + doc 1 = 4
    expect(tail.total).toBe(4);
    expect(tail.lines[0]!.trim()).toBe('');
    expect(tail.lines[1]!.includes('思考')).toBe(true);
    expect(tail.lines[2]!.trim()).toBe('');
    expect(tail.lines[3]!.includes('hello')).toBe(true);
    const bare = renderSlotTailLines(twoLegs, 40, 0, false);
    expect(bare.total).toBe(3);
    expect(bare.lines[0]!.includes('思考')).toBe(true);
    // text-only：无思考 → [垫]+doc（无双垫）
    const textOnly = renderSlotTailLines(
      slotOf(1, 'hello', mkDoc('hello')) as Extract<TranscriptBlock, { kind: 'streaming' }>,
      40,
      0,
    );
    expect(textOnly.total).toBe(2);
    expect(textOnly.lines[0]!.trim()).toBe('');
    expect(textOnly.lines[1]!.includes('hello')).toBe(true);
  });

  it('stableSlotLineCount 同参数同账（垫 + 腿间垫入稳定面——冻结账与渲染行集同尺）', () => {
    const twoLegs = twoLegSlot('思考', 'hello');
    // doc 'hello' 单段流式段落 tailSafe=false → doc 腿稳定 0（既有契约：尾块
    // 随流重排不入冻结面）；稳定面 = 垫 1 + 思考 1 + 腿间垫 1 = 3；豁免位剥头垫 = 2
    expect(stableSlotLineCount(twoLegs, 40)).toBe(3);
    expect(stableSlotLineCount(twoLegs, 40, false)).toBe(2);
  });

  it('对拍锁扩参：leadingGap=false 两侧同参逐字节一致（全量渲染 vs 尾窗 startRow=0）', () => {
    const twoLegs = twoLegSlot('思考内容', 'hello world longer text');
    for (const gap of [true, false]) {
      const full = renderBlockLines(twoLegs, 40, gap);
      const tail = renderSlotTailLines(twoLegs, 40, 0, gap);
      expect(tail.lines).toEqual(full);
      expect(tail.total).toBe(full.length);
    }
  });
});

describe('会话头卡（R29/spec-1 去框——07 §4.1 2026-12-02 翻档注；承 2026-10-10 R-7 durable 首块）', () => {
  /** 框字符全集（规范「帧断言头卡无框」——去框后头卡任何一行不得含框线/框符） */
  const FRAME_CHARS = ['╭', '╮', '╰', '╯', '│', '─'] as const;
  /** `>_ ` 段样式（主题 accent 键——codex `>_ `.fg(accent) 对位） */
  const ACCENT_STYLE: Readonly<CellStyle> = Object.freeze({ fg: DEFAULT_THEME.accent });
  /** 权限提示值样式（danger 档——error 语义键借键〔status-line danger 档同律〕+ bold） */
  const PERMISSION_VALUE_STYLE: Readonly<CellStyle> = Object.freeze({ fg: DEFAULT_THEME.error, bold: true });
  /** 头卡块速构（三值全在场基形；覆写键零散传；permissionWord 缺席 = 无权限行） */
  const headerBlock = (
    over: { version?: string; model?: string; directory?: string; permissionWord?: string } = {},
  ): Extract<TranscriptBlock, { kind: 'session-header' }> => ({
    kind: 'session-header',
    version: over.version ?? '0.1.1',
    model: over.model ?? 'zhipu/glm-4.7',
    directory: over.directory ?? '/Users/w/demo',
    theme: DEFAULT_THEME,
    ...(over.permissionWord !== undefined ? { permissionWord: over.permissionWord } : {}),
  });
  /** 行集 → 词面数组（整组逐行断言用） */
  const plains = (lines: readonly StyledLine[]): string[] => lines.map((line) => line.plain);

  it('平面形 80 列：1 空行 + 两列缩进 `>_ berry-agent (v…)`（>_ accent/名 bold/版本 dim）+ model 行（标签 dim）+ 五列缩进目录行（dim 裸路径）；全行无框字符（修前红：圆角框五行形）', () => {
    const styled = renderBlockStyledLines(headerBlock({ directory: '~/w/demo' }), 80, false); // 首块豁免位——top:0 无垫
    expect(plains(styled)).toEqual(['', '  >_ berry-agent (v0.1.1)', '  model: zhipu/glm-4.7', '     ~/w/demo']);
    // 首行三段游程：缩进 [0,2) 裸文本、`>_ ` [2,5) accent、名 [5,16) bold、版本 [16,25) dim
    expect(styled[1]!.runs).toEqual([
      { start: 2, end: 5, style: ACCENT_STYLE },
      { start: 5, end: 16, style: { bold: true } },
      { start: 16, end: 25, style: DIM_STYLE },
    ]);
    // model 行：标签段 dim（[2,9) = 'model: '）、值段裸文本（默认前景）
    expect(styled[2]!.runs).toEqual([{ start: 2, end: 9, style: DIM_STYLE }]);
    // 目录行：五列缩进裸文本 + 路径段 dim（[5,13)——无 'directory: ' 标签）
    expect(styled[3]!.runs).toEqual([{ start: 5, end: 13, style: DIM_STYLE }]);
    for (const line of styled) for (const ch of FRAME_CHARS) expect(line.plain).not.toContain(ch);
  });

  it('窄宽金样同形（session_header_clamps_to_narrow_width 对位）：44 列四行 + 权限行皆 ≤ 44、目录裸路径不截；danger 档权限行 = 标签 dim + 值 error bold', () => {
    const styled = renderBlockStyledLines(
      headerBlock({ version: 'test', model: 'gpt-5.6-sol', directory: 'project', permissionWord: '无沙箱' }),
      44,
      false,
    );
    expect(plains(styled)).toEqual([
      '',
      '  >_ berry-agent (vtest)',
      '  model: gpt-5.6-sol',
      '     project',
      '  权限：无沙箱',
    ]);
    for (const line of styled) expect(stringWidth(line.plain)).toBeLessThanOrEqual(44);
    // 权限行：缩进裸文本 + 标签 [2,5) dim（'权限：' 三码元〔端点是 UTF-16 下标〕、显示宽六列）+ 值 [5,8) error bold
    expect(styled[4]!.runs).toEqual([
      { start: 2, end: 5, style: DIM_STYLE },
      { start: 5, end: 8, style: PERMISSION_VALUE_STYLE },
    ]);
  });

  it('权限提示行缺席律：permissionWord 缺席 / 空串皆无该行（非 danger 档建卡）', () => {
    expect(renderBlockStyledLines(headerBlock(), 80, false)).toHaveLength(4);
    expect(renderBlockStyledLines(headerBlock({ permissionWord: '' }), 80, false)).toHaveLength(4);
  });

  it('权限值段走 status 单源工厂（主题 × 状态合流批——字节恒等迁位）：自定义板 error 覆写在消费位生效且恒 bold', () => {
    // 本位修前已是 error bold——迁移字节恒等（上锁 PERMISSION_VALUE_STYLE 不翻）；本锁补自定义板覆写随行
    const custom = { ...headerBlock({ permissionWord: '无沙箱' }), theme: customErrorTheme() };
    const line = renderBlockStyledLines(custom, 44, false)[4]!;
    expect(line.runs[1]).toEqual({ start: 5, end: 8, style: { fg: colorRgb('#040506'), bold: true } });
  });

  it('目录行超宽：段感知中段截断（codex center_truncate_path 同律；预算 = 列宽 − 5）——首段/…/尾两段、整行恰 ≤ 列宽', () => {
    // 28 列路径在 29 列终端：预算 24 → '~/hello/the/…/very/fast'（23 列；codex 单测样例同值）
    const styled = renderBlockStyledLines(headerBlock({ directory: '~/hello/the/fox/is/very/fast' }), 29, false);
    expect(styled[3]!.plain).toBe('     ~/hello/the/…/very/fast');
    expect(stringWidth(styled[3]!.plain)).toBe(28);
    // 同路径 33 列恰容（预算 28）：不截
    const fit = renderBlockStyledLines(headerBlock({ directory: '~/hello/the/fox/is/very/fast' }), 33, false);
    expect(fit[3]!.plain).toBe('     ~/hello/the/fox/is/very/fast');
    // 截断后路径段仍整段 dim（游程随词面长度）
    expect(styled[3]!.runs).toEqual([{ start: 5, end: 28, style: DIM_STYLE }]);
  });

  it('目录行超宽：无分隔符长串前置 … 保尾（金样 session_header_halfwidth_directory 的截断形——codex front_truncate 兜底）', () => {
    // 36 字符无分隔符串在 20 列终端：预算 15 → '…' + 尾 14 字符
    const styled = renderBlockStyledLines(
      headerBlock({ directory: 'abcdefghijklmnopqrstuvwxyz0123456789' }),
      20,
      false,
    );
    expect(styled[3]!.plain).toBe('     …wxyz0123456789');
    expect(stringWidth(styled[3]!.plain)).toBe(20);
  });

  it('金样 halfwidth 入参备案：42 列下 berry 宽度账（半浊点字素 1 列）不触发截断——codex display_width 半浊点各记 +1（50 列）才截；宽度账差异归引擎泳道', () => {
    const half = 'ｶﾞﾊﾟｶﾞﾊﾟｶﾞﾊﾟｶﾞﾊﾟｶﾞﾊﾟｶﾞﾊﾟｶﾞﾊﾟ-project';
    expect(stringWidth(half)).toBe(22); // 7 对（各 1+1）+ '-project' 8
    const styled = renderBlockStyledLines(headerBlock({ directory: half }), 42, false);
    expect(styled[3]!.plain).toBe(`     ${half}`);
  });

  it('CJK 目录宽算术：五列缩进 + 路径显示宽账；超宽兜底前置 … 按字素收尾不撕宽字', () => {
    const wide = renderBlockStyledLines(headerBlock({ directory: '~/w/中文目录' }), 40, false);
    expect(wide[3]!.plain).toBe('     ~/w/中文目录');
    expect(stringWidth(wide[3]!.plain)).toBe(17); // 5 + 4 + 8
    // 16 列终端：预算 11 < 12，段形全不容 → 前置 … 保尾（尾 10 列 = 'w/中文目录'）
    const narrow = renderBlockStyledLines(headerBlock({ directory: '~/w/中文目录' }), 16, false);
    expect(narrow[3]!.plain).toBe('     …w/中文目录');
    expect(stringWidth(narrow[3]!.plain)).toBe(16);
  });

  it('极窄终端：列宽 < 5 目录预算 0——五列缩进行经出口帽尾截 `…`（codex truncate_line_with_ellipsis_if_overflow 同律）；首行/model 行同帽、省略号随截断点着色', () => {
    const styled = renderBlockStyledLines(headerBlock(), 4, false);
    expect(plains(styled)).toEqual(['', '  >…', '  m…', '   …']);
    for (const line of styled) expect(stringWidth(line.plain)).toBeLessThanOrEqual(4);
    // capStyledLine 律：省略号随截断点既有着色——首行 … 落 accent 段延伸、model 行 … 落 dim 段延伸
    expect(styled[1]!.runs).toEqual([{ start: 2, end: 4, style: ACCENT_STYLE }]);
    expect(styled[2]!.runs).toEqual([{ start: 2, end: 4, style: DIM_STYLE }]);
  });

  it('空值诚实缺席：空版本裸名（无缀）/ 空 model 行不显 / 空 directory 行不显', () => {
    const sparse = renderBlockStyledLines(headerBlock({ version: '', model: '', directory: '' }), 80, false);
    expect(plains(sparse)).toEqual(['', '  >_ berry-agent']);
    expect(sparse[1]!.runs).toEqual([
      { start: 2, end: 5, style: ACCENT_STYLE },
      { start: 5, end: 16, style: { bold: true } },
    ]);
  });

  it('centerTruncatePath 直测：codex text_formatting 四单测样例同值 + 零宽/单列守卫', () => {
    expect(centerTruncatePath('/Users/codex/Public', 40)).toBe('/Users/codex/Public'); // 不超宽原样
    expect(centerTruncatePath('~/hello/the/fox/is/very/fast', 24)).toBe('~/hello/the/…/very/fast');
    expect(centerTruncatePath('C:/Users/codex/Projects/super/long/windows/path/file.txt', 36)).toBe(
      'C:/Users/codex/…/path/file.txt',
    );
    expect(centerTruncatePath('~/supercalifragilisticexpialidocious', 18)).toBe('~/…cexpialidocious'); // 单长段前置 … 截尾
    expect(centerTruncatePath('abc', 0)).toBe(''); // 预算 0 → 空串（codex max_width == 0 律）
    expect(centerTruncatePath('abcdef', 1)).toBe('…'); // 预算 1 → 裸省略号
    expect(centerTruncatePath('/', 5)).toBe('/'); // 纯根不截
  });

  it('构造注入：header 在场即 durable 首块（块携构造期主题 + 权限词——建卡时定格）；缺席 = 无头卡旧形（viewer 复用/测试基线零扰动）', () => {
    const withHeader = new LiveTranscript({
      header: { version: '1.0.0', model: 'm-1', directory: '~/w', permissionWord: '无沙箱' },
    });
    expect(withHeader.snapshot).toHaveLength(1);
    // 块 = 装配快照四值 + 主题引用（accent/error 语义键渲染位取用——与 user/notice 块同携主题律）
    expect(withHeader.snapshot[0]).toEqual({
      kind: 'session-header',
      version: '1.0.0',
      model: 'm-1',
      directory: '~/w',
      permissionWord: '无沙箱',
      theme: DEFAULT_THEME,
    });
    expect(dialogueBlockCount(withHeader.snapshot)).toBe(0); // 头卡不计对话块
    expect(withHeader.blockCount).toBe(1); // 块位账计入（帽观测面不排除）
    expect(new LiveTranscript().snapshot).toHaveLength(0); // 缺席旧形
  });

  it('loadProjection 前插同源：投影重建头卡仍首位（权限词随装配快照同值——切档不回改的结构位）+ 帽裁同队让位（头卡无特权位）', () => {
    const t = new LiveTranscript({
      header: { version: '1.0.0', model: 'm-1', directory: '~/w', permissionWord: '无沙箱' },
      blockCap: 3,
    });
    t.loadProjection([userMsg('你好'), assistantMsg('在的')]);
    expect(t.blockCount).toBe(3); // 头卡 + user + assistant = 3 ≤ 帽 3
    expect(t.snapshot[0]!.kind).toBe('session-header'); // 前插首位——repaint 不换头
    expect(t.snapshot[0]).toMatchObject({ permissionWord: '无沙箱', directory: '~/w' }); // 重铸同值
    expect(dialogueBlockCount(t.snapshot)).toBe(2);
    // 超帽裁前缀：头卡与旧对话块同队让位（slice 卸前缀——头卡块 0 先出列）
    t.loadProjection([userMsg('a'), assistantMsg('b'), userMsg('c')]);
    expect(t.blockCount).toBe(3); // 帽 3 钳位
    expect(t.snapshot[0]!.kind).not.toBe('session-header'); // 头卡已让位（诚实裁块非特权）
  });

  it('dialogueBlockCount：空集 0 / 纯头卡 0 / 头卡+2 对话块 2 / 无头卡 2（零块判据单源）', () => {
    expect(dialogueBlockCount([])).toBe(0);
    expect(dialogueBlockCount([headerBlock()])).toBe(0);
    const user1: TranscriptBlock = { kind: 'user', text: '一', theme: DEFAULT_THEME };
    const user2: TranscriptBlock = { kind: 'user', text: '二', theme: DEFAULT_THEME };
    expect(dialogueBlockCount([headerBlock(), user1, user2])).toBe(2);
    expect(dialogueBlockCount([user1, user2])).toBe(2);
  });
});

/* ---------------- 审批决策落史行（挖掘 31 轮 [1]）——块渲染 + 投影归位 + 直播腿 ---------------- */

describe('LiveTranscript 审批决策块（挖掘 31 轮 [1]——approval-decision）', () => {
  /** 决策块速构（渲染面直锁） */
  const decisionBlock = (
    decision: 'approve' | 'always' | 'reject',
    summary: string,
  ): Extract<TranscriptBlock, { kind: 'approval-decision' }> => ({
    kind: 'approval-decision',
    decision,
    summary,
    theme: DEFAULT_THEME,
  });

  it('词面三档 + 游程色：approve/always 首游程 success、reject 首游程 error、次游程 summary 恒 dim', () => {
    // 修前红：union 无此 kind——switch 穷尽性红（esbuild 只剥类型，运行红落渲染缺席）
    const approve = renderBlockStyledLines(decisionBlock('approve', 'rm -rf /tmp/x'), 100, false);
    expect(approve).toHaveLength(1);
    expect(approve[0]!.plain).toBe('✓ 已批准 · rm -rf /tmp/x');
    expect(approve[0]!.runs[0]!.style.fg).toEqual(DEFAULT_THEME.success); // 首游程（✓ 已批准）语义色
    expect(approve[0]!.runs[approve[0]!.runs.length - 1]!.style.dim).toBe(true); // 次游程（summary）dim
    const always = renderBlockStyledLines(decisionBlock('always', 'git push'), 100, false);
    expect(always[0]!.plain).toBe('✓ 已总是批准 · git push');
    expect(always[0]!.runs[0]!.style.fg).toEqual(DEFAULT_THEME.success);
    const reject = renderBlockStyledLines(decisionBlock('reject', 'git push'), 100, false);
    expect(reject[0]!.plain).toBe('✗ 已拒绝 · git push');
    expect(reject[0]!.runs[0]!.style.fg).toEqual(DEFAULT_THEME.error);
  });

  it('【主题 × 状态合流批修前红】首游程走 status 单源工厂：✓／✗ 首游程恒 bold（R82「status 消费位恒 bold」）；自定义板 success / error 覆写在消费位生效', () => {
    // 修前：首游程 `{ fg }` 无 bold——本锁红（07 篇 L196 符号册「审批决策行 ✓／✗ 首游程」
    // + L196 R72 批注 ②「status 消费位…恒 bold」）
    const approve = renderBlockStyledLines(decisionBlock('approve', 'rm'), 100, false)[0]!;
    expect(approve.runs[0]).toEqual({ start: 0, end: 5, style: { fg: DEFAULT_THEME.success, bold: true } });
    expect(approve.runs[1]!.style).toEqual({ dim: true }); // 次游程 dim 律不随 bold 变
    const reject = renderBlockStyledLines(decisionBlock('reject', 'rm'), 100, false)[0]!;
    expect(reject.runs[0]).toEqual({ start: 0, end: 5, style: { fg: DEFAULT_THEME.error, bold: true } });
    const custom = resolveTheme(
      overlayBoard(DARK_PALETTE, { success: { r: 1, g: 2, b: 3 }, error: { r: 4, g: 5, b: 6 } }),
      'truecolor',
    );
    expect(renderBlockStyledLines({ ...decisionBlock('approve', ''), theme: custom }, 100, false)[0]!.runs[0]).toEqual({
      start: 0,
      end: 5,
      style: { fg: colorRgb('#010203'), bold: true },
    });
    expect(renderBlockStyledLines({ ...decisionBlock('reject', ''), theme: custom }, 100, false)[0]!.runs[0]).toEqual({
      start: 0,
      end: 5,
      style: { fg: colorRgb('#040506'), bold: true },
    });
  });

  it('多行 summary 一行化（折空换行）+ 超宽整字截断（capStyledLine 出口帽）', () => {
    const multi = renderBlockStyledLines(decisionBlock('approve', '第一行\n\n  第二行\r\n第三行'), 100, false);
    expect(multi).toHaveLength(1); // 一行化——非多行块
    expect(multi[0]!.plain).toBe('✓ 已批准 · 第一行第二行第三行');
    // 超宽：80 列截断（plain 长度受帽、无半字——宽感知整字截断）
    const wide = renderBlockStyledLines(decisionBlock('approve', `bash ${'x'.repeat(90)}`), 80, false);
    expect(wide).toHaveLength(1);
    expect(stringWidth(wide[0]!.plain)).toBeLessThanOrEqual(80);
    expect(wide[0]!.plain.startsWith('✓ 已批准 · bash x')).toBe(true);
  });

  it('【修前红】会话级 always 词面（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 主控补充注 ②）：decision always + scope session →「✓ 本会话不再询问此命令」（不称「已总是批准」——未落表）；直播 / 重建 / 尾 flush 三路同判', () => {
    const sessionBlock = { ...decisionBlock('always', 'npm test'), scope: 'session' as const };
    const rendered = renderBlockStyledLines(sessionBlock, 100, false);
    expect(rendered[0]!.plain).toBe('✓ 本会话不再询问此命令 · npm test'); // 修前：'✓ 已总是批准 · npm test'
    expect(rendered[0]!.runs[0]!.style.fg).toEqual(DEFAULT_THEME.success); // 首游程 success（批准语义同档）
    expect(rendered[0]!.runs[0]!.style.bold).toBe(true);
    // 落表级 always 词面零变
    expect(renderBlockStyledLines(decisionBlock('always', 'npm test'), 100, false)[0]!.plain).toBe(
      '✓ 已总是批准 · npm test',
    );
    // 直播腿：scope 随块入账
    const live = new LiveTranscript();
    live.appendApprovalDecision({ decision: 'always', summary: 'npm test', theme: DEFAULT_THEME, scope: 'session' });
    expect(live.snapshot[0]).toMatchObject({ kind: 'approval-decision', decision: 'always', scope: 'session' });
    // 重建腿：seq 归位块（决策 seq 晚于首条消息、早于次条消息——按 seq 锚归位）与尾 flush 块
    // （决策 seq 晚于全部消息）两路同携 scope
    const rebuilt = new LiveTranscript();
    rebuilt.loadProjection(
      [
        { ...userMsg('问'), seq: 0 },
        { ...assistantMsg('答'), seq: 3 },
      ] as never,
      [
        { seq: 1, decision: 'always', summary: 'npm test', scope: 'session' },
        { seq: 5, decision: 'always', summary: 'npm run', scope: 'session' },
      ],
    );
    expect(rebuilt.snapshot.map((b) => b.kind)).toEqual(['user', 'approval-decision', 'markdown', 'approval-decision']);
    expect(rebuilt.snapshot.filter((b) => b.kind === 'approval-decision')).toEqual([
      expect.objectContaining({ decision: 'always', scope: 'session', summary: 'npm test' }), // seq 锚归位块
      expect.objectContaining({ decision: 'always', scope: 'session', summary: 'npm run' }), // 尾 flush 块
    ]);
    // 无 scope 的既有形：块不携键（零变）
    const plain = new LiveTranscript();
    plain.appendApprovalDecision({ decision: 'always', summary: 'npm test', theme: DEFAULT_THEME });
    expect('scope' in plain.snapshot[0]!).toBe(false);
  });

  it('loadProjection 行位 seq 锚：决策按 seq 归位到其后首条消息之前（词法序不丢位）', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...userMsg('问'), seq: 0 },
        { ...assistantMsg('答'), seq: 2 },
      ] as never,
      [{ seq: 1, decision: 'approve', summary: 'rm' }],
    );
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'approval-decision', 'markdown']);
  });

  it('尾 flush 两形：决策 seq 晚于全部消息 → 尾块；消息零 seq → 降级尾 flush 不丢', () => {
    const late = new LiveTranscript();
    late.loadProjection([{ ...userMsg('问'), seq: 0 }] as never, [{ seq: 5, decision: 'reject', summary: 'git push' }]);
    expect(late.snapshot.map((b) => b.kind)).toEqual(['user', 'approval-decision']); // 尾块
    const noSeq = new LiveTranscript();
    // 消息全零 seq（模型 timeline 种子形）——决策无法定锚 → 尾 flush 降级（诚实不丢）
    noSeq.loadProjection([userMsg('问'), assistantMsg('答')], [{ seq: 1, decision: 'approve', summary: 'x' }]);
    expect(noSeq.snapshot.map((b) => b.kind)).toEqual(['user', 'markdown', 'approval-decision']);
  });

  it('直播腿：appendApprovalDecision 入块账（dialogueBlockCount 计入）+ blockCap 同队让位', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    const before = dialogueBlockCount(t.snapshot);
    t.appendApprovalDecision({ decision: 'approve', summary: 'bash npm test', theme: DEFAULT_THEME });
    expect(dialogueBlockCount(t.snapshot)).toBe(before + 1); // 块账在册——非瞬时行
    expect(t.snapshot[t.snapshot.length - 1]).toMatchObject({ kind: 'approval-decision', decision: 'approve' });
    // 帽卸载同队：blockCap 2 下追加第 3 对话块 → 前缀出列（决策块无特权位）
    const capped = new LiveTranscript({ blockCap: 2 });
    capped.appendApprovalDecision({ decision: 'approve', summary: '一', theme: DEFAULT_THEME });
    capped.appendApprovalDecision({ decision: 'reject', summary: '二', theme: DEFAULT_THEME });
    capped.appendApprovalDecision({ decision: 'approve', summary: '三', theme: DEFAULT_THEME });
    expect(capped.blockCount).toBe(2);
    expect(capped.snapshot.map((b) => (b.kind === 'approval-decision' ? b.decision : b.kind))).toEqual([
      'reject',
      'approve',
    ]); // 首决策块让位、末决策块在场
  });

  it('直播/重建同构：同一 durable 序下直播终态块序 === 投影重建块序（两路单源律）', () => {
    // 直播腿：消息事件流 + 总线追加（追加时点在两消息之间——与 decided seq 序同构）
    const live = new LiveTranscript();
    apply(live, { type: 'message_end', message: assistantMsg('第一答') });
    live.appendApprovalDecision({ decision: 'approve', summary: 'bash npm test', theme: DEFAULT_THEME });
    apply(live, { type: 'message_end', message: assistantMsg('第二答') });
    // 重建腿：投影消息携 seq + 决策按 seq 归位
    const rebuilt = new LiveTranscript();
    rebuilt.loadProjection(
      [
        { ...assistantMsg('第一答'), seq: 0 },
        { ...assistantMsg('第二答'), seq: 2 },
      ] as never,
      [{ seq: 1, decision: 'approve', summary: 'bash npm test' }],
    );
    const kindsOf = (blocks: readonly TranscriptBlock[]): string[] => blocks.map((b) => b.kind);
    expect(kindsOf(live.snapshot)).toEqual(kindsOf(rebuilt.snapshot)); // 块序同构
    const liveDecision = live.snapshot.find((b) => b.kind === 'approval-decision');
    const rebuiltDecision = rebuilt.snapshot.find((b) => b.kind === 'approval-decision');
    expect(rebuiltDecision).toMatchObject({
      decision: (liveDecision as { decision: string }).decision,
      summary: (liveDecision as { summary: string }).summary,
    });
  });
});

/* ---------------- 问答落史行（挖掘 36 轮 [2]）——live-only 块渲染 + 入账 + 重建消失 ---------------- */

describe('LiveTranscript 问答落史行块（挖掘 36 轮 [2]——ask-decision live-only）', () => {
  /** 落史行块速构（渲染面直锁） */
  const askBlock = (outcome: 'answered' | 'cancelled', question: string, answer?: string): TranscriptBlock => ({
    kind: 'ask-decision',
    outcome,
    question,
    ...(answer !== undefined ? { answer } : {}),
    theme: DEFAULT_THEME,
  });

  it('词面两态 + 游程色：answered「↳ 已回复 · 问题 · 答案」三游程（accent/dim/accent）、cancelled「↳ 已取消 · 问题」无答案段（secondary/dim）', () => {
    // 修前红：union 无此 kind——switch 穷尽性红（无 default 的联合穷尽杠杆）
    const answered = renderBlockStyledLines(askBlock('answered', '继续吗', '是'), 100, false);
    expect(answered).toHaveLength(1); // 一行制
    expect(answered[0]!.plain).toBe('↳ 已回复 · 继续吗 · 是');
    expect(answered[0]!.runs).toHaveLength(3); // 首词 + 问题段 + 答案段
    expect(answered[0]!.runs[0]).toMatchObject({
      start: 0,
      end: '↳ 已回复'.length,
      style: { fg: DEFAULT_THEME.accent },
    });
    expect(answered[0]!.runs[1]!.style.dim).toBe(true); // 问题段 dim（次色）
    expect(answered[0]!.runs[2]).toMatchObject({ style: { fg: DEFAULT_THEME.accent } }); // 答案段主色
    const cancelled = renderBlockStyledLines(askBlock('cancelled', '继续吗'), 100, false);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]!.plain).toBe('↳ 已取消 · 继续吗'); // 无答案段
    expect(cancelled[0]!.runs).toHaveLength(2);
    expect(cancelled[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.secondary } }); // 弱化事实非成败
    expect(cancelled[0]!.runs[1]!.style.dim).toBe(true);
  });

  it('多行折叠一行 + 控制字节消毒（sanitizeDisplayText——answer 是用户自由输入）+ 超宽出口帽', () => {
    const multi = renderBlockStyledLines(askBlock('answered', '第一行\n  第二行', '答一\n答二'), 100, false);
    expect(multi).toHaveLength(1); // 一行化——非多行块
    expect(multi[0]!.plain).toBe('↳ 已回复 · 第一行第二行 · 答一答二');
    // 消毒：OSC 52 转义整段剥除（consumeEscapeSequence 吞全段）/ CR 剥除——不入屏账（问题/答案两段同律）
    const dirty = renderBlockStyledLines(askBlock('answered', 'q\x1b]52;c;aGk=\x07', 'a\rb'), 100, false);
    expect(dirty[0]!.plain.includes('\x1b')).toBe(false);
    expect(dirty[0]!.plain).toBe('↳ 已回复 · q · ab');
    // 超宽：80 列整字截断（出口帽 capStyledLine——宽感知无半字）
    const wide = renderBlockStyledLines(askBlock('answered', `问${'长'.repeat(90)}`, '答'), 80, false);
    expect(wide).toHaveLength(1);
    expect(stringWidth(wide[0]!.plain)).toBeLessThanOrEqual(80);
    expect(wide[0]!.plain.startsWith('↳ 已回复 · 问长')).toBe(true);
  });

  it('dialogueBlockCount 计入（排除式计数只除会话头卡——ask-decision 在册）', () => {
    const block = askBlock('cancelled', '问');
    expect(dialogueBlockCount([block])).toBe(1);
  });

  it('直播腿：appendAskDecision 入块账（dialogueBlockCount 计入 + 尾块在场）+ onRepaint 投影重建后诚实消失（live-only 锁）', () => {
    // 修前红：appendAskDecision 未存在（TS2339）
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    const before = dialogueBlockCount(t.snapshot);
    t.appendAskDecision({ outcome: 'answered', question: '继续吗', answer: '是' });
    expect(dialogueBlockCount(t.snapshot)).toBe(before + 1); // 块账在册——非瞬时行
    expect(t.snapshot[t.snapshot.length - 1]).toMatchObject({ kind: 'ask-decision', outcome: 'answered' });
    // live-only 锁：投影重建（loadProjection 无 ask 源参——durable 投影源零此族）
    // 后块消失 = 语义（scrollback 是呈现缓存非事实源——防后人误补 durable 的
    // 回归锁：重建后块账不含 ask-decision 即绿）
    t.loadProjection([
      { ...userMsg('问'), seq: 0 },
      { ...assistantMsg('答'), seq: 1 },
    ] as never);
    expect(t.snapshot.some((b) => b.kind === 'ask-decision')).toBe(false);
  });

  it('R141 落史行含「备注：」段：answered 带 note →「↳ 已回复 · 问 · 答 · 备注：…」且消毒一行化', () => {
    const t = new LiveTranscript();
    t.appendAskDecision({
      outcome: 'answered',
      question: '选哪个方案',
      answer: '方案 A',
      note: '第一行\n第二行',
    });
    const last = t.snapshot[t.snapshot.length - 1]!;
    const lines = renderBlockStyledLines(last, 100, false);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.plain).toBe('↳ 已回复 · 选哪个方案 · 方案 A · 备注：第一行第二行');
  });

  it('乙 F3 / N4：ask-decision 折 \\t 为空格、cancelled 忽略 note、仅 note 无 answer 正常呈现且剥 ANSI', () => {
    // 1) \t 在 question / answer / note 中皆折为单空格
    const withTab = renderBlockStyledLines(
      {
        kind: 'ask-decision',
        outcome: 'answered',
        question: '问\t题',
        answer: '答\t案',
        note: '备\t注\x1b[31m红\x1b[0m',
        theme: DEFAULT_THEME,
      },
      100,
      false,
    );
    expect(withTab[0]!.plain).not.toContain('\t');
    expect(withTab[0]!.plain).not.toContain('\x1b');
    expect(withTab[0]!.plain).toBe('↳ 已回复 · 问 题 · 答 案 · 备注：备 注红');

    // 2) cancelled 忽略 note（不出「备注：」段）
    const cancelledWithNote = renderBlockStyledLines(
      {
        kind: 'ask-decision',
        outcome: 'cancelled',
        question: '选哪个方案',
        note: '不应呈现的备注',
        theme: DEFAULT_THEME,
      },
      100,
      false,
    );
    expect(cancelledWithNote[0]!.plain).toBe('↳ 已取消 · 选哪个方案');

    // 3) 仅 note 无 answer 形
    const noteOnly = renderBlockStyledLines(
      {
        kind: 'ask-decision',
        outcome: 'answered',
        question: '自由输入',
        note: '纯备注回答',
        theme: DEFAULT_THEME,
      },
      100,
      false,
    );
    expect(noteOnly[0]!.plain).toBe('↳ 已回复 · 自由输入 · 备注：纯备注回答');
  });
});

/* ---------------- 回合收尾块（挖掘 43 轮件 A——turn-recap live-only 旁支） ---------------- */

describe('LiveTranscript 回合收尾块（挖掘 43 轮件 A——turn-recap live-only 旁支；R29/spec-95 Codex 形）', () => {
  /** 收尾块速构（渲染面直锁） */
  const recapBlock = (label: string): TranscriptBlock => ({ kind: 'turn-recap', label });

  it('2 列缩进 dim 文本行（修前红：旧形 ── 壳 + 右缘 ─ 补至列宽 + weakRule 染色）：label 裸词面前插两空格、整行单 DIM 游程、不全宽补齐', () => {
    const label = '用时 1m 5s · 14:32 · 工具 1';
    const lines = renderBlockStyledLines(recapBlock(label), 80, false);
    expect(lines).toHaveLength(1); // 一行制（宽内不折）
    expect(lines[0]!.plain).toBe('  ' + label); // 2 列缩进（对标来源 separators.rs:150 indent "  "）
    expect(stringWidth(lines[0]!.plain)).toBe(stringWidth(label) + 2); // 修前红锚：旧形宽恰 80（─ 补齐）
    expect(lines[0]!.plain).not.toContain('──'); // 段头段尾壳退役
    expect(lines[0]!.runs).toHaveLength(1); // 整行单游程 dim
    expect(lines[0]!.runs[0]).toMatchObject({ start: 0, end: lines[0]!.plain.length, style: { dim: true } });
  });

  it('超宽按列宽折行 + 续行同 2 列缩进（textwrap initial/subsequent indent 同义——旧形单行出口帽截断退役）', () => {
    const label = '收尾'.repeat(20); // 宽 40 > 30
    const lines = renderBlockStyledLines(recapBlock(label), 30, false);
    expect(lines.length).toBeGreaterThan(1); // 折行非截断（修前红：旧形 1 行 capStyledLine 截断）
    for (const line of lines) {
      expect(stringWidth(line.plain)).toBeLessThanOrEqual(30);
      expect(line.plain.startsWith('  ')).toBe(true); // 首行与续行同缩进
      expect(line.runs.every((run) => run.style.dim === true)).toBe(true);
    }
    // 折行无损：各行剥缩进后拼回即原 label（按字素硬断——无空格可断）
    expect(lines.map((line) => line.plain.slice(2)).join('')).toBe(label);
  });

  it('极窄（列宽 ≤ 2）零缩进；空 label 零行（缺席元数据不占行）', () => {
    const narrow = renderBlockStyledLines(recapBlock('用时 5s'), 2, false);
    expect(narrow[0]!.plain.startsWith('用')).toBe(true); // 无缩进直落
    expect(renderBlockStyledLines(recapBlock(''), 80, false)).toEqual([]);
  });

  it('直播腿：appendTurnRecap 入块账（尾块在场 + dialogueBlockCount 计入）+ 占帽同律（trimToCap 触发）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    const before = dialogueBlockCount(t.snapshot);
    t.appendTurnRecap({ label: '用时 1m 5s · 14:32 · 工具 1' });
    expect(t.snapshot[t.snapshot.length - 1]).toMatchObject({
      kind: 'turn-recap',
      label: '用时 1m 5s · 14:32 · 工具 1',
    });
    expect(dialogueBlockCount(t.snapshot)).toBe(before + 1); // 块账在册——非瞬时行
    // 占帽：饱和块账后再铸 → trimToCap 让位最旧（与 user/assistant 块同律不分叉）
    for (let i = 0; i < TRANSCRIPT_BLOCK_CAP + 5; i++) apply(t, { type: 'message_end', message: userMsg(`消息 ${i}`) });
    expect(t.blockCount).toBe(TRANSCRIPT_BLOCK_CAP);
    expect(t.snapshot.some((b) => b.kind === 'turn-recap')).toBe(false); // FIFO 让位——收尾块不豁免
  });

  it('live-only 锁：loadProjection 投影重建后诚实消失（无 durable 源参——scrollback 是呈现缓存非事实源）', () => {
    const t = new LiveTranscript();
    t.appendTurnRecap({ label: '用时 1m 5s' });
    expect(t.snapshot.some((b) => b.kind === 'turn-recap')).toBe(true);
    // 回归锁：重建后块账不含 turn-recap 即绿（防后人误补 durable 化）
    t.loadProjection([
      { ...userMsg('问'), seq: 0 },
      { ...assistantMsg('答'), seq: 1 },
    ] as never);
    expect(t.snapshot.some((b) => b.kind === 'turn-recap')).toBe(false);
  });
});

/* ---------------- todo 清单落史快照（挖掘 35 轮 B8）——签名闸 + 渲染 + 投影归位 ---------------- */

describe('LiveTranscript todo 快照块（挖掘 35 轮 B8——todo-snapshot）', () => {
  /** 条目速构（呈现投影形） */
  const todoItem = (
    status: 'pending' | 'in-progress' | 'completed' | 'deferred',
    content: string,
    activeForm?: string,
  ): TodoItem => ({ status, content, ...(activeForm !== undefined ? { activeForm } : {}) });

  /** 快照块速构（渲染面直锁——R122 起默认折叠，全步骤四态锁显式传 expanded = true） */
  const snapshotBlock = (items: readonly TodoItem[], expanded = true): TranscriptBlock => ({
    kind: 'todo-snapshot',
    seq: 1,
    items,
    expanded,
    theme: DEFAULT_THEME,
  });

  it('渲染：卡头 • dim + 词 bold；四态条目行——in-progress accent bold（activeForm 优先词面）/ completed dim+划线 / pending+deferred dim', () => {
    const lines = renderBlockStyledLines(
      snapshotBlock([
        todoItem('in-progress', '写实现', '正在写实现'),
        todoItem('pending', '补测试'),
        todoItem('completed', 'fold 规则'),
        todoItem('deferred', '缓办项'),
      ]),
      100,
      false,
    );
    // 修前红：union 无此 kind——switch 穷尽性红
    expect(lines).toHaveLength(5); // 卡头 + 四条目
    expect(lines[0]!.plain).toBe('• 任务清单已更新');
    expect(lines[0]!.runs[0]).toMatchObject({ start: 0, end: 1, style: { dim: true } }); // • 前缀 dim
    expect(lines[0]!.runs[1]).toMatchObject({ start: 2, style: { bold: true } }); // 词 bold
    // in-progress：accent bold + activeForm 优先于 content 词面
    expect(lines[1]!.plain).toBe('  ◐ 正在写实现');
    expect(lines[1]!.runs[0]!.style.fg).toEqual(DEFAULT_THEME.accent);
    expect(lines[1]!.runs[0]!.style.bold).toBe(true);
    // pending/deferred：dim（无色无粗）；completed：dim 之上加划线（SGR 9 首消费）
    expect(lines[2]!.plain).toBe('  ☐ 补测试');
    expect(lines[2]!.runs[0]!.style.dim).toBe(true);
    expect(lines[2]!.runs[0]!.style.strikethrough).toBeUndefined();
    expect(lines[3]!.plain).toBe('  ☑ fold 规则');
    expect(lines[3]!.runs[0]!.style.dim).toBe(true);
    expect(lines[3]!.runs[0]!.style.strikethrough).toBe(true);
    expect(lines[4]!.plain).toBe('  ⊙ 缓办项');
    expect(lines[4]!.runs[0]!.style.dim).toBe(true);
    expect(lines[4]!.runs[0]!.style.strikethrough).toBeUndefined();
  });

  it('渲染：空表仅卡头（诚实呈现「已更新为零项」）；in-progress 无 activeForm 退化 content 词面', () => {
    const empty = renderBlockStyledLines(snapshotBlock([]), 100, false);
    expect(empty).toHaveLength(1);
    expect(empty[0]!.plain).toBe('• 任务清单已更新');
    const noActive = renderBlockStyledLines(snapshotBlock([todoItem('in-progress', '裸词面')]), 100, false);
    expect(noActive[1]!.plain).toBe('  ◐ 裸词面');
  });

  it('签名闸：首条必落 / 同签跳过 / seq 已录位幂等 / 异签才落（status+content 进签、activeForm 不进）', () => {
    const t = new LiveTranscript();
    t.appendTodoSnapshot({ seq: 5, items: [todoItem('pending', '甲')] });
    expect(t.snapshot).toHaveLength(1); // 首条必落
    t.appendTodoSnapshot({ seq: 6, items: [todoItem('pending', '甲')] }); // 同签（status+content 同）
    expect(t.snapshot).toHaveLength(1); // 同签跳过
    t.appendTodoSnapshot({
      seq: 6,
      items: [todoItem('pending', '甲', '加 activeForm')], // activeForm 不进签名——仍同签
    });
    expect(t.snapshot).toHaveLength(1);
    t.appendTodoSnapshot({ seq: 4, items: [todoItem('completed', '甲')] }); // seq ≤ 已录位（幂等重放形）
    expect(t.snapshot).toHaveLength(1); // 已录位零重落
    t.appendTodoSnapshot({ seq: 7, items: [todoItem('completed', '甲')] }); // 状态翻转——异签
    expect(t.snapshot).toHaveLength(2); // 才落
    expect(t.snapshot[1]).toMatchObject({ kind: 'todo-snapshot', seq: 7 });
  });

  it('直播腿块账在册：dialogueBlockCount 计入 + blockCap 同队让位（无特权位）', () => {
    const t = new LiveTranscript();
    t.appendTodoSnapshot({ seq: 1, items: [todoItem('pending', '甲')] });
    expect(dialogueBlockCount(t.snapshot)).toBe(1); // 块账在册——非瞬时行
    const capped = new LiveTranscript({ blockCap: 2 });
    capped.appendTodoSnapshot({ seq: 1, items: [todoItem('pending', '一')] });
    capped.appendTodoSnapshot({ seq: 2, items: [todoItem('completed', '一')] });
    capped.appendTodoSnapshot({ seq: 3, items: [todoItem('pending', '二')] });
    expect(capped.blockCount).toBe(2);
    expect(capped.snapshot.map((b) => (b.kind === 'todo-snapshot' ? b.seq : b.kind))).toEqual([2, 3]); // 首块让位
  });

  it('投影归位：[assistant][快照][工具卡]——快照落位在配对工具卡之前（durable 序 Sa<S1<S2<S3 两路同构）', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...assistantMsg('干', [{ id: 'tc1', name: 'todo', arguments: {} }]), seq: 0 },
        { ...toolResultMsg('已更新', { toolCallId: 'tc1' }), seq: 2 },
      ] as never,
      [],
      [{ seq: 1, items: [todoItem('pending', '甲')] }], // todo/write durable 位在 tool/call 与 tool/result 之间
    );
    expect(t.snapshot.map((b) => b.kind)).toEqual(['markdown', 'todo-snapshot', 'tool-card']);
  });

  it('投影 flush 逐条过闸：批内两同签快照只落一块（中间态异签保留——与直播腿同一块集）', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [{ ...userMsg('问'), seq: 0 }] as never,
      [],
      [
        { seq: 1, items: [todoItem('pending', '甲')] },
        { seq: 2, items: [todoItem('pending', '甲')] }, // 同签——flush 过闸跳过
        { seq: 3, items: [todoItem('in-progress', '甲')] }, // 状态翻转——异签保留
      ],
    );
    expect(t.snapshot.filter((b) => b.kind === 'todo-snapshot')).toHaveLength(2); // 同签并一、异签两档
  });

  it('投影尾 flush 两形：快照 seq 晚于全部消息 → 尾块；消息零 seq → 降级尾 flush 不丢', () => {
    const late = new LiveTranscript();
    late.loadProjection([{ ...userMsg('问'), seq: 0 }] as never, [], [{ seq: 5, items: [todoItem('pending', '甲')] }]);
    expect(late.snapshot.map((b) => b.kind)).toEqual(['user', 'todo-snapshot']); // 尾块
    const noSeq = new LiveTranscript();
    noSeq.loadProjection([userMsg('问'), assistantMsg('答')], [], [{ seq: 1, items: [todoItem('pending', '甲')] }]);
    expect(noSeq.snapshot.map((b) => b.kind)).toEqual(['user', 'markdown', 'todo-snapshot']); // 降级尾 flush
  });

  it('直播/重建同构：同一 durable 序下直播终态块序 === 投影重建块序（两路单源律）', () => {
    // 直播腿：tool_execution_end 锚时点全序列拉取过闸（appendTodoSnapshot）
    const live = new LiveTranscript();
    apply(live, { type: 'message_end', message: assistantMsg('干', [{ id: 'tc1', name: 'todo', arguments: {} }]) });
    live.appendTodoSnapshot({ seq: 1, items: [todoItem('pending', '甲')] });
    apply(live, { type: 'message_end', message: toolResultMsg('已更新', { toolCallId: 'tc1' }) });
    // 重建腿：投影消息携 seq + 快照按 seq 归位
    const rebuilt = new LiveTranscript();
    rebuilt.loadProjection(
      [
        { ...assistantMsg('干', [{ id: 'tc1', name: 'todo', arguments: {} }]), seq: 0 },
        { ...toolResultMsg('已更新', { toolCallId: 'tc1' }), seq: 2 },
      ] as never,
      [],
      [{ seq: 1, items: [todoItem('pending', '甲')] }],
    );
    expect(live.snapshot.map((b) => b.kind)).toEqual(rebuilt.snapshot.map((b) => b.kind)); // 块序同构
  });
});

describe('LiveTranscript 模型切线块（挖掘 52 轮件 B——model-change）', () => {
  /** 切线块速构（渲染面直锁） */
  const changeBlock = (model: string): TranscriptBlock => ({
    kind: 'model-change',
    seq: 1,
    model,
    theme: DEFAULT_THEME,
  });

  it('渲染：词头 accent + spec dim 两游程；换行注入消毒剥净（OSC/C0 不入屏账）', () => {
    const lines = renderBlockStyledLines(changeBlock('faux/m2'), 100, false);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.plain).toBe('↻ 模型已切换 · faux/m2');
    expect(lines[0]!.runs[0]).toMatchObject({
      start: 0,
      end: '↻ 模型已切换'.length,
      style: { fg: DEFAULT_THEME.accent },
    });
    expect(lines[0]!.runs[1]).toMatchObject({ start: '↻ 模型已切换'.length, style: { dim: true } });
    // 换行注入形：消毒后换行剥净一行化（durable 事件是异源可写面——askDecisionLine 同律）
    const injected = renderBlockStyledLines(changeBlock('faux/m1\nrm -rf ~'), 100, false);
    expect(injected).toHaveLength(1);
    expect(injected[0]!.plain).not.toMatch(/[\n\r]/);
    // 全消毒空形：仅词头行（spec 段诚实缺席不造假占位）
    const bare = renderBlockStyledLines(changeBlock('\n\n'), 100, false);
    expect(bare).toHaveLength(1);
    expect(bare[0]!.plain).toBe('↻ 模型已切换');
  });

  it('mid-run 槽感知归位（修前红核心）：槽开期切线落 streaming 槽之前一位——槽恒居尾、后续增量不丢', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('部分') });
    // mid-run ctrl+p / 面板切模——slotOpen 期切线块入账
    t.appendModelChange({ seq: 3, model: 'faux/m2' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('部分，续写') });
    // 修前红（naive push 尾）：切线块居尾 → message_update 尾块判静默丢弃（画面冻结）
    expect(t.snapshot.map((b) => b.kind)).toEqual(['model-change', 'streaming']); // 槽恒居尾
    expect(t.snapshot[1]).toMatchObject({ kind: 'streaming', text: '部分，续写' }); // 增量不丢
  });

  it('message_end 弹对块：摘的是 streaming 槽非切线块——终态无孤儿槽、切线块留账', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg('部分') });
    t.appendModelChange({ seq: 3, model: 'faux/m2' });
    apply(t, { type: 'message_end', message: assistantMsg('部分，续写') });
    // 修前红（naive push 尾）：pop 弹走切线块 → 孤儿 streaming 槽滞留 + 切线块丢
    expect(t.snapshot.map((b) => b.kind)).toEqual(['model-change', 'markdown']);
  });

  it('槽关闭期 push 尾：定稿块后切线落尾（常序形——非 mid-run 无槽可让）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    t.appendModelChange({ seq: 5, model: 'faux/m3' });
    expect(t.snapshot.map((b) => b.kind)).toEqual(['markdown', 'model-change']); // 尾落
  });

  it('直播腿块账在册：dialogueBlockCount 计入 + blockCap 同队让位（无特权位）', () => {
    const t = new LiveTranscript();
    t.appendModelChange({ seq: 1, model: 'faux/m1' });
    expect(dialogueBlockCount(t.snapshot)).toBe(1); // 块账在册——非瞬时行
    const capped = new LiveTranscript({ blockCap: 2 });
    capped.appendModelChange({ seq: 1, model: 'faux/m1' });
    capped.appendModelChange({ seq: 2, model: 'faux/m2' });
    capped.appendModelChange({ seq: 3, model: 'faux/m3' });
    expect(capped.blockCount).toBe(2);
    expect(capped.snapshot.map((b) => (b.kind === 'model-change' ? b.model : b.kind))).toEqual(['faux/m2', 'faux/m3']); // 首块让位
  });

  it('投影归位：逐消息前 flush——[user][切线][markdown] 按 durable seq 落位；尾 flush + 零 seq 降级同律', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...userMsg('问'), seq: 0 },
        { ...assistantMsg('答'), seq: 2 },
      ] as never,
      [],
      [],
      [{ seq: 1, model: 'faux/m2' }], // durable 位在两消息之间
    );
    expect(t.snapshot.map((b) => b.kind)).toEqual(['user', 'model-change', 'markdown']);
    // 尾 flush：切线 seq 晚于全部消息 → 尾块
    const late = new LiveTranscript();
    late.loadProjection([{ ...userMsg('问'), seq: 0 }] as never, [], [], [{ seq: 5, model: 'faux/m9' }]);
    expect(late.snapshot.map((b) => b.kind)).toEqual(['user', 'model-change']);
    // 零 seq 消息（模型 timeline 种子形）→ 降级尾 flush 诚实不丢
    const noSeq = new LiveTranscript();
    noSeq.loadProjection([userMsg('问')], [], [], [{ seq: 1, model: 'faux/m9' }]);
    expect(noSeq.snapshot.map((b) => b.kind)).toEqual(['user', 'model-change']);
  });

  it('同消息边界三队列固定序：decisions → modelChanges → todoSnapshots（跨族同 seq 邻接形）', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [{ ...userMsg('问'), seq: 4 }] as never,
      [{ seq: 3, decision: 'approve', summary: 'bash ls' }],
      [{ seq: 3, items: [{ status: 'pending', content: '甲' }] }],
      [{ seq: 3, model: 'faux/m2' }],
    );
    expect(t.snapshot.map((b) => b.kind)).toEqual(['approval-decision', 'model-change', 'todo-snapshot', 'user']);
  });

  it('直播与重建同构：槽开期切线 splice 位 === 投影 seq 归位（两路单源律）', () => {
    // 直播腿：槽开期切线（splice 让槽居尾）→ message_end 摘槽定稿
    const live = new LiveTranscript();
    apply(live, { type: 'message_start', role: 'assistant' });
    apply(live, { type: 'message_update', role: 'assistant', partial: assistantMsg('部分') });
    live.appendModelChange({ seq: 1, model: 'faux/m2' });
    apply(live, { type: 'message_end', message: assistantMsg('部分，续写') });
    // 重建腿：同一 durable 序（切线 seq 1 < 消息 seq 2——槽开期切线的投影对位形）
    const rebuilt = new LiveTranscript();
    rebuilt.loadProjection(
      [{ ...assistantMsg('部分，续写'), seq: 2 }] as never,
      [],
      [],
      [{ seq: 1, model: 'faux/m2' }],
    );
    expect(live.snapshot.map((b) => b.kind)).toEqual(rebuilt.snapshot.map((b) => b.kind)); // 块序同构
  });
});

describe('forkEditAnchorsOf 回溯锚单源（挖掘 36 轮件 8——session-rewind-fork）', () => {
  /** seq 回贴形工厂（投影副本增位——projectionWithSeqOf 产物同构） */
  const seqMsg = (message: AgentMessage, seq: number): AgentMessage & { seq: number } =>
    ({ ...message, seq }) as AgentMessage & { seq: number };

  it('判据 = rendersAsUserBlock 同集 + seq 在场：assistant/机器注入族/无 seq 形全滤除', () => {
    const anchors = forkEditAnchorsOf([
      seqMsg(userMsg('第一条'), 3),
      seqMsg(assistantMsg('回答'), 5),
      seqMsg(userMsg('结算通知', 'subagent-settled'), 7),
      seqMsg(userMsg('审批挂起', 'subagent-approval-pending'), 8),
      seqMsg(userMsg('[COMPACTION-SUMMARY] 摘要正文', 'compaction'), 9),
      userMsg('无 seq 老投影形'), // seq 缺席不入锚——1:1 配对保护（viewer 侧降级判据）
      seqMsg(userMsg('第二条'), 12),
    ]);
    expect(anchors).toEqual([
      { seq: 3, text: '第一条' },
      { seq: 12, text: '第二条' },
    ]);
  });

  it('图文消息纯文本直拼（图块诚实缺席不产「[图片]」占位）；纯图消息 text 空串保锚（1:1 账守恒）', () => {
    const imgOnly = {
      role: 'user',
      content: [{ type: 'image', data: 'aGk=', mimeType: 'image/png' }],
      timestamp: 1,
      seq: 4,
    } as unknown as AgentMessage & { seq: number };
    const mixed = {
      role: 'user',
      content: [
        { type: 'text', text: '看图' },
        { type: 'image-ref', ref: `sha256:${'a'.repeat(64)}`, mimeType: 'image/png', bytes: 1 },
        { type: 'text', text: '补充' },
      ],
      timestamp: 1,
      seq: 6,
    } as unknown as AgentMessage & { seq: number };
    expect(forkEditAnchorsOf([imgOnly, mixed])).toEqual([
      { seq: 4, text: '' }, // 回填面不造假占位（joinTextBlocks 呈现形分立）
      { seq: 6, text: '看图补充' }, // 文本块零分隔直拼
    ]);
  });
});

describe('sliceHistoryWindow 轮次边界切窗（挖掘 52 轮件 A——回看器分页加载）', () => {
  /** seq 回贴形工厂（projectionWithSeqOf 产物同构） */
  const seqMsg = (message: AgentMessage, seq: number): AgentMessage & { seq: number } =>
    ({ ...message, seq }) as AgentMessage & { seq: number };

  /** 两轮会话工厂：u1 a1 u2 a2 …（每轮 user+assistant 对——seq 连续递增） */
  const turns = (n: number): Array<AgentMessage & { seq: number }> => {
    const out: Array<AgentMessage & { seq: number }> = [];
    let seq = 0;
    for (let i = 0; i < n; i += 1) {
      out.push(seqMsg(userMsg(`问${i}`), seq++));
      out.push(seqMsg(assistantMsg(`答${i}`), seq++));
    }
    return out;
  };

  it('尾窗（beforeSeq=Infinity）：cap 内全量纳窗、不足 cap 即全史（nextBeforeSeq=null）', () => {
    expect(HISTORY_PAGE_MESSAGES).toBe(200); // 页定值锁（规范③）
    const all = turns(3); // 6 条
    const tail = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, { cap: 200 });
    expect(tail.messages).toHaveLength(6);
    expect(tail.nextBeforeSeq).toBeNull();
  });

  it('轮次边界前移：cap 切在轮中（assistant 续尾）→ 窗首前推到最近 user（可超帽）', () => {
    const all = turns(5); // 10 条：u0 a0 u1 a1 u2 a2 u3 a3 u4 a4（seq=下标）
    // cap=3 尾起 3 条 = slice(7) = [a3, u4, a4]；窗首 a3 非 user → 前推到 u3
    //（start=6）→ 窗 = [u3 a3 u4 a4]（4 条超帽 3——轮次完整性优先）
    const tail = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, { cap: 3 });
    expect(tail.messages.map((m) => m.seq)).toEqual([6, 7, 8, 9]);
    expect(tail.nextBeforeSeq).toBe(6); // 游标 = 窗首 seq（下一页拉 < 6）
  });

  it('续页切窗（beforeSeq=游标）：更早窗按轮边界产出、递进到最早 null', () => {
    const all = turns(5); // seq=下标
    const tail = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, { cap: 4 });
    // 尾起 4 条 = slice(6) = [a3,u4,a4]→ 前推 u3（6）→ [u3 a3 u4 a4]
    expect(tail.nextBeforeSeq).toBe(6);
    const older = sliceHistoryWindow(all, tail.nextBeforeSeq!, { cap: 4 });
    // domain = seq<6 = [u0 a0 u1 a1 u2 a2]；尾起 4 = slice(2) = [u1 a1 u2 a2] 窗首 u1 已 user
    expect(older.messages.map((m) => m.seq)).toEqual([2, 3, 4, 5]);
    expect(older.nextBeforeSeq).toBe(2);
    const oldest = sliceHistoryWindow(all, older.nextBeforeSeq!, { cap: 4 });
    // domain = [u0 a0]；全量纳窗 start=0 → 已到最早
    expect(oldest.messages.map((m) => m.seq)).toEqual([0, 1]);
    expect(oldest.nextBeforeSeq).toBeNull();
  });

  it('机器注入 user 非轮次边界（rendersAsUserBlock 同集）——前推跳过注入族', () => {
    const all = [
      seqMsg(userMsg('问0'), 0),
      seqMsg(assistantMsg('答0'), 1),
      seqMsg(userMsg('结算', 'subagent-settled'), 2), // 机器注入——非边界
      seqMsg(assistantMsg('答1'), 3),
    ];
    // cap=2 尾起 = [结算, 答1] → 窗首「结算」非边界（机器注入滤除）→ 前推到 问0
    const tail = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, { cap: 2 });
    expect(tail.messages).toHaveLength(4); // 前推吞全史（start=0 到头）
    expect(tail.nextBeforeSeq).toBeNull();
  });

  it('三族随窗同 seq 域切片：窗内归位锚保留、窗外滤除、缺席族恒缺席', () => {
    const all = turns(3); // seq 0..5
    const tail = sliceHistoryWindow(all, 2, {
      // beforeSeq=2 → domain=[问0,答0]；全量纳窗 firstSeq=0
      cap: 10,
      decisions: [
        { seq: -1, decision: 'approve', summary: '更早窗事' }, // < firstSeq 滤除
        { seq: 0, decision: 'approve', summary: '窗内首锚' }, // 含端（>= firstSeq）
        { seq: 1, decision: 'reject', summary: '窗内' },
        { seq: 5, decision: 'approve', summary: '窗外（>= beforeSeq）' }, // 滤除
      ],
      modelChanges: [{ seq: 0, model: 'p/m' }],
    });
    expect(tail.decisions).toEqual([
      { seq: 0, decision: 'approve', summary: '窗内首锚' },
      { seq: 1, decision: 'reject', summary: '窗内' },
    ]);
    expect(tail.modelChanges).toEqual([{ seq: 0, model: 'p/m' }]);
    expect(tail.todoSnapshots).toBeUndefined(); // 缺席族恒缺席
  });

  it('空域（beforeSeq ≤ 首消息 seq）= 空窗 + null 游标；族在场性随 deps 镜像', () => {
    const all = turns(2);
    const page = sliceHistoryWindow(all, 0, { cap: 10, decisions: [{ seq: 0, decision: 'approve', summary: 'x' }] });
    expect(page.messages).toEqual([]);
    expect(page.nextBeforeSeq).toBeNull();
    expect(page.decisions).toEqual([]); // 在场族空切片（loadProjection 参照旧）
    expect(page.modelChanges).toBeUndefined();
  });

  it('最早页族切片下界放宽（挖掘 53 轮件 C）：seq 早于首条消息的族块旧语义不属任何页——空会话先落块后聊天形首窗全量呈现、四族统一', () => {
    // 修前红：下界 = firstSeq → seq 0（< 首消息 seq 1）被滤——升级提示块在
    // 任何页不可见与 durable 块件义矛盾（主屏有块、回看器任何页无块）
    const all = [seqMsg(userMsg('问0'), 1), seqMsg(assistantMsg('答0'), 2)];
    const page = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, {
      cap: 10,
      notices: [
        { seq: 0, level: 'info', text: '新版本可用' }, // 先于首消息（空会话先落形）
        { seq: 1, level: 'success', text: '窗内' },
        { seq: 2, level: 'warn', text: '窗内尾' },
      ],
      modelChanges: [{ seq: 0, model: 'p/m' }], // 四族统一（model-change 先于首问潜伏边同修）
    });
    expect(page.nextBeforeSeq).toBeNull(); // start===0 最早页
    expect(page.notices).toEqual([
      { seq: 0, level: 'info', text: '新版本可用' }, // 最早页下界取 0——首窗全量
      { seq: 1, level: 'success', text: '窗内' },
      { seq: 2, level: 'warn', text: '窗内尾' },
    ]);
    expect(page.modelChanges).toEqual([{ seq: 0, model: 'p/m' }]); // 四族同刀统一
  });

  it('最早页下界放宽不外溢：非最早页下界不动（窗首 seq 含端）——族块零跨页重复', () => {
    const all = turns(3); // seq 0..5
    const tail = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, {
      cap: 4,
      notices: [{ seq: 0, level: 'info', text: '首锚' }],
    });
    // 尾窗 start=2（u1 边界）firstSeq=2 → seq 0 属更早页——本窗不重复呈现
    expect(tail.messages.map((m) => m.seq)).toEqual([2, 3, 4, 5]);
    expect(tail.notices).toEqual([]);
    const older = sliceHistoryWindow(all, tail.nextBeforeSeq!, {
      cap: 4,
      notices: [{ seq: 0, level: 'info', text: '首锚' }],
    });
    // older domain=[u0 a0]（seq 0..3 实为 0..1）start=0 最早页——下界取 0 纳入
    expect(older.messages.map((m) => m.seq)).toEqual([0, 1]);
    expect(older.notices).toEqual([{ seq: 0, level: 'info', text: '首锚' }]); // 只在此页呈现一次
  });

  // ── reviews 族随律镜像（gateC P3②——notice 族两把锁随族迁移：空域在场性
  // 与最早页下界两新增行（35 池件 9）此前仅 typecheck 保形零行为锁） ──

  /** 评审条目速构（ReviewFindingItem 最小形——切片面只读 seq/findings 结构） */
  const rvFinding = (title: string) => ({
    title,
    file: 'src/a.ts',
    start: 1,
    end: 2,
    priority: 'info' as const,
    body: '',
  });

  it('空域 reviews 在场性镜像：beforeSeq ≤ 首消息 seq = 空窗 + 在场族收 []、缺席族恒 undefined', () => {
    const all = turns(2);
    const page = sliceHistoryWindow(all, 0, { cap: 10, reviews: [{ seq: 0, findings: [rvFinding('x')] }] });
    expect(page.messages).toEqual([]);
    expect(page.nextBeforeSeq).toBeNull();
    expect(page.reviews).toEqual([]); // 在场族空切片（空域早退位镜像——loadProjection 参照旧）
    expect(page.decisions).toBeUndefined(); // 缺席族恒缺席
  });

  it('reviews 最早页下界放宽 + 不外溢：先于首消息的评审卡首窗全量、非最早页零跨页重复', () => {
    // 同机制随律（07 §4.1 五族统一批注）——若 reviews 切片腿独立漂移（漏放宽
    // 或误全程放宽）本测红：修前红锚 = 下界 firstSeq → seq 0 卡任何页不可见
    const all = [seqMsg(userMsg('问0'), 1), seqMsg(assistantMsg('答0'), 2)];
    const page = sliceHistoryWindow(all, Number.POSITIVE_INFINITY, {
      cap: 10,
      reviews: [
        { seq: 0, findings: [rvFinding('先于首问')] }, // 空会话先落块后聊天形
        { seq: 2, findings: [rvFinding('窗内')] },
      ],
    });
    expect(page.nextBeforeSeq).toBeNull(); // start===0 最早页
    expect(page.reviews).toEqual([
      { seq: 0, findings: [rvFinding('先于首问')] }, // 最早页下界取 0——首窗全量
      { seq: 2, findings: [rvFinding('窗内')] },
    ]);
    // 非最早页下界不动（窗首 seq 含端）——先于首窗的卡零跨页重复呈现
    //（notices 不外溢先例同形：turns(3) 尾窗 cap=4 窗首 seq 2）
    const all2 = turns(3); // seq 0..5
    const tail = sliceHistoryWindow(all2, Number.POSITIVE_INFINITY, {
      cap: 4,
      reviews: [{ seq: 0, findings: [rvFinding('首锚')] }],
    });
    expect(tail.messages.map((m) => m.seq)).toEqual([2, 3, 4, 5]); // 非最早页（nextBeforeSeq=2）
    expect(tail.reviews).toEqual([]); // seq 0 卡属更早页——本窗不重复
  });
});

/* ---------------- 宿主通知块（挖掘 53 轮件 C——notice durable 族第五员） ---------------- */

describe('LiveTranscript 宿主通知块（挖掘 53 轮件 C——session/notice durable）', () => {
  /** 通知块速构（渲染面直锁） */
  const noticeBlock = (level: NotifyLevel, text: string): Extract<TranscriptBlock, { kind: 'notice' }> => ({
    kind: 'notice',
    seq: 1,
    level,
    text,
    theme: DEFAULT_THEME,
  });

  it('词面四档头符 + 档位色：info「• 文案」secondary / success「✓」success / warn「⚠」error 回退 / error「✗」error——文案段 dim', () => {
    // 头符四档与瞬时 notify NOTIFY_SYMBOLS 同符表（tui-backend 私有——两处
    // 字面一致靠本锁：• ✓ ⚠ ✗）
    const info = renderBlockStyledLines(noticeBlock('info', '新版本可用'), 100, false);
    expect(info).toHaveLength(1); // 一行制
    expect(info[0]!.plain).toBe('• 新版本可用');
    expect(info[0]!.runs).toHaveLength(2);
    expect(info[0]!.runs[0]).toMatchObject({ start: 0, end: 1, style: { fg: DEFAULT_THEME.secondary } });
    expect(info[0]!.runs[1]!.style.dim).toBe(true); // 文案段 dim
    const ok = renderBlockStyledLines(noticeBlock('success', '完成'), 100, false);
    expect(ok[0]!.plain).toBe('✓ 完成');
    expect(ok[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.success } });
    // warn 取 `warning` 键（R82——主题 × 状态合流批迁入）；DEFAULT_THEME 为 16 档：
    // warning undefined → 回退 error 键（resolve 件 warning 键注「消费位回退 error 键」）
    expect(DEFAULT_THEME.depth).toBe('16');
    expect(DEFAULT_THEME.warning).toBeUndefined();
    const warn = renderBlockStyledLines(noticeBlock('warn', '注意'), 100, false);
    expect(warn[0]!.plain).toBe('⚠ 注意');
    expect(warn[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error } });
    const err = renderBlockStyledLines(noticeBlock('error', '失败'), 100, false);
    expect(err[0]!.plain).toBe('✗ 失败');
    expect(err[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error } });
  });

  it('【主题 × 状态合流批修前红】warn 档取 `warning` 键：真彩档头符 = warning 色（非 error）；error 档仍 error 键；16 档回退 error 键', () => {
    // 修前：warn 档借 error 键同色——真彩档 ⚠ 头符为 #f85149 族 error 值，本锁红
    const tc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    expect(tc.warning).toBeDefined();
    expect(tc.warning).not.toBe(tc.error);
    const warn = renderBlockStyledLines({ ...noticeBlock('warn', '注意'), theme: tc }, 100, false);
    expect(warn[0]!.runs[0]).toMatchObject({ start: 0, end: 1, style: { fg: tc.warning } });
    expect(warn[0]!.runs[0]!.style.fg).not.toBe(tc.error);
    expect(warn[0]!.runs[1]!.style.dim).toBe(true); // 文案段 dim 律不随换键变
    const err = renderBlockStyledLines({ ...noticeBlock('error', '失败'), theme: tc }, 100, false);
    expect(err[0]!.runs[0]).toMatchObject({ style: { fg: tc.error } });
    // 16 档：warning undefined → 回退 error 键（帧字节与修前同）
    const c16 = resolveTheme(LIGHT_PALETTE, '16');
    expect(c16.warning).toBeUndefined();
    expect(
      renderBlockStyledLines({ ...noticeBlock('warn', '注意'), theme: c16 }, 100, false)[0]!.runs[0]!.style.fg,
    ).toBe(c16.error);
  });

  it('多行折叠一行 + 控制字节消毒（durable 事件是异源可写面——OSC/C0 不入屏账）+ 空文案裸头符形', () => {
    const multi = renderBlockStyledLines(noticeBlock('info', '第一行\n  第二行'), 100, false);
    expect(multi).toHaveLength(1);
    expect(multi[0]!.plain).toBe('• 第一行第二行'); // 一行化（折空换行含围空白）
    const dirty = renderBlockStyledLines(noticeBlock('info', 'q\x1b]52;c;aGk=\x07'), 100, false);
    expect(dirty[0]!.plain).toBe('• q'); // 消毒（OSC 52 整段剥除）
    const bare = renderBlockStyledLines(noticeBlock('warn', ''), 100, false);
    expect(bare).toHaveLength(1);
    expect(bare[0]!.plain).toBe('⚠'); // 空文案折叠裸头符单腿形（approval 同构）
    expect(bare[0]!.runs).toHaveLength(1);
  });

  it('dialogueBlockCount 计入（排除式计数只除会话头卡——notice 在册占帽）', () => {
    expect(dialogueBlockCount([noticeBlock('info', 'x')])).toBe(1);
  });

  it('直播腿：appendNotice 槽感知——槽开期 splice 到 streaming 槽前一位（槽恒居尾）、槽关期常序尾落', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    const before = dialogueBlockCount(t.snapshot);
    t.appendNotice({ seq: 3, level: 'info', text: '关槽形' });
    expect(t.snapshot[t.snapshot.length - 1]).toMatchObject({ kind: 'notice', seq: 3, text: '关槽形' });
    expect(dialogueBlockCount(t.snapshot)).toBe(before + 1); // 块账在册
    // 槽开期（mid-run 升级形）：message_start 开槽后追加——块须在槽之前一位
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.snapshot[t.snapshot.length - 1]!.kind).toBe('streaming');
    t.appendNotice({ seq: 4, level: 'warn', text: '开槽形' });
    expect(t.snapshot[t.snapshot.length - 1]!.kind).toBe('streaming'); // 槽恒居尾（尾块判不破）
    expect(t.snapshot[t.snapshot.length - 2]).toMatchObject({ kind: 'notice', seq: 4, text: '开槽形' });
  });

  it('重建腿：loadProjection notices 归位——逐消息前 flush（先于其后首条消息）+ 尾 flush 诚实不丢', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...userMsg('问0'), seq: 1 },
        { ...assistantMsg('答0'), seq: 2 },
        { ...userMsg('问1'), seq: 3 },
      ] as never,
      undefined,
      undefined,
      undefined,
      [
        { seq: 0, level: 'info', text: '先于首问' },
        { seq: 2, level: 'warn', text: '两问之间' }, // flush 在 seq<3 边界（问1 前）
        { seq: 9, level: 'error', text: '晚于全部' }, // 尾 flush
      ],
    );
    const texts = t.snapshot
      .filter((b): b is Extract<TranscriptBlock, { kind: 'notice' }> => b.kind === 'notice')
      .map((b) => b.text);
    expect(texts).toEqual(['先于首问', '两问之间', '晚于全部']);
    expect(t.snapshot[0]).toMatchObject({ kind: 'notice', text: '先于首问' }); // user 块（问0）之前
    const between = t.snapshot.findIndex((b) => b.kind === 'notice' && (b as { text: string }).text === '两问之间');
    const ask1 = t.snapshot.findIndex((b) => b.kind === 'user');
    const ask1b = t.snapshot.findIndex((b) => b.kind === 'user' && (b as { text: string }).text.includes('问1'));
    expect(between).toBeGreaterThan(-1);
    expect(ask1b).toBeGreaterThan(between); // 问1 块在通知块后（flush 先于消息）
    expect(ask1).toBeGreaterThan(0); // 速构健全（首 user 是问0）
  });

  it('重建腿固定序：同 seq 跨族邻接 decisions → modelChanges → notices → reviews（07 §4.1 五队列定序——35 池件 9 reviews 增末位）+ 零 seq 消息降级尾 flush', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...userMsg('问0'), seq: 1 },
        { ...assistantMsg('答0'), seq: 2 },
      ] as never,
      [{ seq: 0, decision: 'approve', summary: '决策' }],
      undefined,
      [{ seq: 0, model: 'p/m' }],
      [{ seq: 0, level: 'info', text: '通知' }],
      [{ seq: 0, findings: [{ title: '评审', file: 'a.ts', start: 1, end: 1, priority: 'info', body: '' }] }],
    );
    // seq 0 四族邻接（decisions+modelChanges+notices+reviews）：五队列固定序
    // ——决策 → 切线 → 通知 → 评审
    const kinds = t.snapshot.slice(0, 4).map((b) => b.kind);
    expect(kinds).toEqual(['approval-decision', 'model-change', 'notice', 'review']);
    // 零 seq 降级：消息全无 seq 形——notice 全量尾 flush（诚实不丢）
    const bare = new LiveTranscript();
    bare.loadProjection([userMsg('问0'), assistantMsg('答0')] as never, undefined, undefined, undefined, [
      { seq: 0, level: 'info', text: '降级形' },
    ]);
    expect(bare.snapshot.some((b) => b.kind === 'notice' && (b as { text: string }).text === '降级形')).toBe(true);
  });

  it('直播/重建同集锁：appendNotice 落块后 loadProjection 同参重建——块仍在（durable 族非 live-only）', () => {
    const t = new LiveTranscript();
    t.appendNotice({ seq: 0, level: 'info', text: '升级提示' });
    expect(t.snapshot.some((b) => b.kind === 'notice')).toBe(true);
    t.loadProjection([{ ...userMsg('问0'), seq: 1 }] as never, undefined, undefined, undefined, [
      { seq: 0, level: 'info', text: '升级提示' },
    ]);
    expect(t.snapshot.some((b) => b.kind === 'notice')).toBe(true); // 重建自 collect 同集——repaint 不消失
  });
});

/* ---------------- 评审 findings 块（35 池件 9——review durable 族第六员） ---------------- */

describe('LiveTranscript 评审 findings 块（35 池件 9——session/review durable）', () => {
  /** finding 速构（六员全列——collectSessionReviews 净化产物形） */
  const rv = (partial: Partial<Extract<TranscriptBlock, { kind: 'review' }>['findings'][number]> = {}) => ({
    title: '未处理空值',
    file: 'src/example.ts',
    start: 10,
    end: 10,
    priority: 'warn' as const,
    body: '',
    ...partial,
  });

  /** 评审块速构（渲染面直锁） */
  const reviewBlock = (findings: readonly ReturnType<typeof rv>[]): Extract<TranscriptBlock, { kind: 'review' }> => ({
    kind: 'review',
    seq: 1,
    findings,
    theme: DEFAULT_THEME,
  });

  it('卡式呈现：头行 `• 评审发现 N 项`（• dim + 词 bold）+ 条目分条（三档头符·档位色·单行形/行域形·路径剥 ./ 前缀·位置段 dim）', () => {
    const lines = renderBlockStyledLines(
      reviewBlock([
        rv({ priority: 'info', title: '命名可读性', file: './src/info.ts' }),
        rv({ priority: 'warn', title: '未处理空值', file: 'src/example.ts' }),
        rv({ priority: 'error', title: '越界访问', file: 'src/deep/mod.ts', start: 100, end: 120 }),
      ]),
      100,
      false,
    );
    // 头行 + 三条目（空 body 零行——不占虚行）
    expect(lines).toHaveLength(4);
    expect(lines[0]!.plain).toBe('• 评审发现 3 项');
    expect(lines[0]!.runs[0]).toMatchObject({ start: 0, end: 1, style: { dim: true } }); // • dim
    expect(lines[0]!.runs[1]).toMatchObject({ start: 2, end: 2 + '评审发现 3 项'.length, style: { bold: true } }); // 词 bold
    // info 档：• 头符 secondary + 单行形（start==end 收 `${start}`）+ 剥 `./` 前缀
    expect(lines[1]!.plain).toBe('  • 命名可读性 · src/info.ts:10');
    expect(lines[1]!.runs[0]).toMatchObject({ start: 2, end: 3, style: { fg: DEFAULT_THEME.secondary } });
    // warn 档：⚠ 头符取 `warning` 键（R82——主题 × 状态合流批迁入；DEFAULT_THEME 16 档
    // warning undefined → 回退 error 键，notice level 同律）
    expect(lines[2]!.plain).toBe('  ⚠ 未处理空值 · src/example.ts:10');
    expect(lines[2]!.runs[0]).toMatchObject({ start: 2, end: 3, style: { fg: DEFAULT_THEME.error } });
    // error 档：✗ 头符 error + 行域形（start!=end 展开 `${start}-${end}`）
    expect(lines[3]!.plain).toBe('  ✗ 越界访问 · src/deep/mod.ts:100-120');
    expect(lines[3]!.runs[0]).toMatchObject({ start: 2, end: 3, style: { fg: DEFAULT_THEME.error } });
    // 位置段 dim（标题默认前景——载荷主体；尾段含路径定位）
    const tail = lines[2]!.runs[lines[2]!.runs.length - 1]!;
    expect(tail.style.dim).toBe(true);
    expect(tail.start).toBe(4 + '未处理空值'.length + 3); // ` · ` 分隔后
    expect(tail.end).toBe(lines[2]!.plain.length);
  });

  it('【主题 × 状态合流批修前红】评审条目 warn 档取 `warning` 键：真彩档 ⚠ 头符 = warning 色（非 error）；info / error 档键位不动', () => {
    // 修前：warn 档借 error 键同色——真彩档 ⚠ 头符为 error 值，本锁红
    const tc = resolveTheme(LIGHT_PALETTE, 'truecolor');
    const lines = renderBlockStyledLines(
      { ...reviewBlock([rv({ priority: 'warn' }), rv({ priority: 'info' }), rv({ priority: 'error' })]), theme: tc },
      100,
      false,
    );
    expect(lines[1]!.plain).toBe('  ⚠ 未处理空值 · src/example.ts:10');
    expect(lines[1]!.runs[0]).toMatchObject({ start: 2, end: 3, style: { fg: tc.warning } });
    expect(lines[1]!.runs[0]!.style.fg).not.toBe(tc.error);
    expect(lines[2]!.runs[0]!.style.fg).toBe(tc.secondary);
    expect(lines[3]!.runs[0]!.style.fg).toBe(tc.error);
  });

  it('正文形：四空格缩进 dim + 逐行消毒（异源可写面 OSC/C0 不入屏账）+ 多行分线 + 空白行跳过 + 空标题折叠跳 ` · `', () => {
    const lines = renderBlockStyledLines(
      reviewBlock([
        rv({
          title: '',
          file: 'src/a.ts',
          priority: 'info',
          body: '第一行\n\n第二行 q\x1b]52;c;aGk=\x07 尾',
        }),
      ]),
      100,
      false,
    );
    // 头行 + 空标题折叠条目（`  • src/a.ts:10`——无 ` · ` 分隔、整尾 dim）+ 两行正文（空行跳过——卡内不落虚行）
    expect(lines.map((line) => line.plain)).toEqual([
      '• 评审发现 1 项',
      '  • src/a.ts:10',
      '    第一行',
      '    第二行 q 尾', // OSC 52 整段剥除 + 换行分线
    ]);
    // 正文行 dim + 缩进后起点（4 空格占位）
    expect(lines[2]!.runs[0]).toMatchObject({ start: 4, end: lines[2]!.plain.length, style: { dim: true } });
    // 空标题形：条目行首游程仍是头符档位色、尾段从 file 起 dim
    expect(lines[1]!.runs[0]).toMatchObject({ start: 2, end: 3, style: { fg: DEFAULT_THEME.secondary } });
    const tail = lines[1]!.runs[lines[1]!.runs.length - 1]!;
    expect(tail.start).toBe(4);
    expect(tail.style.dim).toBe(true);
  });

  it('正文按宽折行（wrapText 单源——columns-4 缩进占位；条目单行制不预截走出口帽）', () => {
    // 窄宽 12：正文折宽 8——20 字符 ASCII 折三行；条目行走出口帽（截断不在本锁射程）
    const lines = renderBlockStyledLines(reviewBlock([rv({ body: 'a'.repeat(20) })]), 12, false);
    const bodyLines = lines.filter((line) => line.plain.startsWith('    '));
    expect(bodyLines.map((line) => line.plain)).toEqual(['    aaaaaaaa', '    aaaaaaaa', '    aaaa']);
    // 每行宽恰帽内（4 缩进 + 8 折宽 = 12 列帽）
    for (const line of bodyLines) expect(line.plain.length).toBeLessThanOrEqual(12);
  });

  it('dialogueBlockCount 计入（排除式计数只除会话头卡——review 在册占帽）', () => {
    expect(dialogueBlockCount([reviewBlock([rv()])])).toBe(1);
  });

  it('直播腿：appendReview 槽感知——槽开期 splice 到 streaming 槽前一位（槽恒居尾）、槽关期常序尾落', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: assistantMsg('答') });
    const before = dialogueBlockCount(t.snapshot);
    t.appendReview({ seq: 3, findings: [rv({ title: '关槽形' })] });
    expect(t.snapshot[t.snapshot.length - 1]).toMatchObject({ kind: 'review', seq: 3 });
    expect(dialogueBlockCount(t.snapshot)).toBe(before + 1); // 块账在册
    // 槽开期（mid-run 评审形）：message_start 开槽后追加——块须在槽之前一位
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.snapshot[t.snapshot.length - 1]!.kind).toBe('streaming');
    t.appendReview({ seq: 4, findings: [rv({ title: '开槽形' })] });
    expect(t.snapshot[t.snapshot.length - 1]!.kind).toBe('streaming'); // 槽恒居尾（尾块判不破）
    expect(t.snapshot[t.snapshot.length - 2]).toMatchObject({ kind: 'review', seq: 4 });
  });

  it('重建腿：loadProjection reviews 归位——逐消息前 flush（先于其后首条消息）+ 尾 flush 诚实不丢', () => {
    const t = new LiveTranscript();
    t.loadProjection(
      [
        { ...userMsg('问0'), seq: 1 },
        { ...assistantMsg('答0'), seq: 2 },
        { ...userMsg('问1'), seq: 3 },
      ] as never,
      undefined,
      undefined,
      undefined,
      undefined,
      [
        { seq: 0, findings: [rv({ title: '先于首问' })] },
        { seq: 2, findings: [rv({ title: '两问之间' })] }, // flush 在 seq<3 边界（问1 前）
        { seq: 9, findings: [rv({ title: '晚于全部' })] }, // 尾 flush
      ],
    );
    const titles = t.snapshot
      .filter((b): b is Extract<TranscriptBlock, { kind: 'review' }> => b.kind === 'review')
      .flatMap((b) => b.findings.map((f) => f.title));
    expect(titles).toEqual(['先于首问', '两问之间', '晚于全部']);
    expect(t.snapshot[0]).toMatchObject({ kind: 'review' }); // user 块（问0）之前
    const between = t.snapshot.findIndex((b) => b.kind === 'review' && b.findings.some((f) => f.title === '两问之间'));
    const ask1 = t.snapshot.findIndex((b) => b.kind === 'user' && (b as { text: string }).text.includes('问1'));
    expect(ask1).toBeGreaterThan(between); // 问1 块在评审卡后（flush 先于消息）
  });

  it('直播/重建同集锁：appendReview 落块后 loadProjection 同参重建——块仍在（durable 族非 live-only）', () => {
    const t = new LiveTranscript();
    t.appendReview({ seq: 0, findings: [rv({ title: '评审结论' })] });
    expect(t.snapshot.some((b) => b.kind === 'review')).toBe(true);
    t.loadProjection([{ ...userMsg('问0'), seq: 1 }] as never, undefined, undefined, undefined, undefined, [
      { seq: 0, findings: [rv({ title: '评审结论' })] },
    ]);
    expect(t.snapshot.some((b) => b.kind === 'review')).toBe(true); // 重建自 collect 同集——repaint 不消失
  });
});

describe('工具卡 ANSI 色彩保真铸卡（挖掘 49 轮件 B——cardBodyStyledOf 一次解析）', () => {
  it('主锁：SGR 卡体铸卡携 bodyRuns + 渲染 FAIL 段 fg 红真值（修前整面单色必红）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'grep', arguments: { pattern: 'x' } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('结论 \x1b[31mFAIL\x1b[0m ok', { toolCallId: 'tc1' }) });
    apply(t, { type: 'agent_end', status: 'completed' });
    const block = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(block.body).toEqual(['结论 FAIL ok']); // 存账净化（剥后 plain——零 ESC 字节）
    // 铸卡一次解析：runs 按行旁挂（行席数组）——锚 UTF-16 对齐 plain
    expect(block.bodyRuns).toEqual([[{ start: 3, end: 7, style: { fg: ansiColor(1) } }]]);
    // 渲染链消费（renderBlockStyledLines 出口——展开档 FAIL 段红、尾段裸；R117 `  └ ` 槽平移 4 列）
    const lines = renderBlockStyledLines({ ...block, expanded: true }, 40, false);
    const bodyRow = lines.find((l) => l.plain.includes('FAIL'))!;
    expect(bodyRow).toBeDefined();
    expect(bodyRow.runs).toContainEqual({ start: 7, end: 11, style: { fg: ansiColor(1) } });
  });

  it('铸卡排除位翻锁（R17 之一）：bash 卡走 cardBodyStyledOf 携 bodyRuns（修前 bash 排除位 bodyRuns 缺席必红）；edit diff 与 background 两排除位维持', () => {
    // bash：exec 窗折叠叠 DIM / 展开原色——SGR 游程消费位在场（省解析的旧理由随窗形翻档失效）
    const t1 = new LiveTranscript();
    apply(t1, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'bash', arguments: { command: 'ls' } }]),
    });
    apply(t1, { type: 'message_end', message: toolResultMsg('\x1b[31mout\x1b[0m', { toolCallId: 'tc1' }) });
    apply(t1, { type: 'agent_end', status: 'completed' });
    const bashCard = t1.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(bashCard.body).toEqual(['out']);
    expect(bashCard.bodyRuns).toEqual([[{ start: 0, end: 3, style: { fg: ansiColor(1) } }]]);
    // 渲染链消费：折叠档窗体行红 + dim 并置
    const row = renderBlockStyledLines(bashCard, 40).find((l) => l.plain.includes('out'))!;
    expect(row.runs).toContainEqual({ start: 4, end: 7, style: { fg: ansiColor(1), dim: true } });
    // edit diff 档：patch 参数面保真不解析
    const t2 = new LiveTranscript();
    apply(t2, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'edit', arguments: { patch: '+新' } }]),
    });
    apply(t2, { type: 'message_end', message: toolResultMsg('已应用', { toolCallId: 'tc1' }) });
    const editCard = t2.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(editCard.diff).toBe(true);
    expect(editCard.bodyRuns).toBeUndefined();
    // background 委派：卡体空无解析面
    const t3 = new LiveTranscript();
    apply(t3, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'tc1', name: 'agent', arguments: { prompt: 'x', background: true } }]),
    });
    apply(t3, { type: 'message_end', message: toolResultMsg('子代理「调研」已转后台运行', { toolCallId: 'tc1' }) });
    const bgCard = t3.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(bgCard.body).toEqual([]);
    expect(bgCard.bodyRuns).toBeUndefined();
  });

  it('逐卡带色退出码头行解析（R43 组卡退役——挖掘 49 轮件 B 存账净化受益锁）：卡体首行剥后 Exit code 命中卡头 `Exited (status 1)`、体窗零 ESC 残留', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: bashCallMsg('a', 'x') });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('\x1b[31mExit code: 1\x1b[0m\nerr line', { toolCallId: 'a', isError: true }),
    });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.body).toEqual(['Exit code: 1', 'err line']); // 修前 ESC 夹带正则不中 → undefined 必红
    // R28 compact 形：码形首行不入预览、退出码由卡头标题承载
    expect(
      renderBlockStyledLines(card, 60)
        .map((l) => l.plain)
        .slice(1),
    ).toEqual(['• Exited (status 1) x', '  └ err line']);
  });
});

it('装配链行号透传锁：renderBlockStyledLines 出口 diffStartLines 在场（修前白名单漏传 = 主屏与回看器行号槽恒空白必红）', () => {
  const t = new LiveTranscript();
  apply(t, {
    type: 'message_end',
    message: assistantMsg('', [
      { id: 'tc1', name: 'edit', arguments: { patch: '*** Update File: a.ts\n ctx\n-old\n+new' } },
    ]),
  });
  apply(t, {
    type: 'message_end',
    message: toolResultMsg('已应用', {
      toolCallId: 'tc1',
      details: { operations: [{ op: 'update', path: '/x/a.ts', startLine: 7 }] },
    }),
  });
  const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
  expect(card.diffStartLines).toEqual([7]); // 铸卡位在场（既有锁同律）
  // 装配链出口（主屏 renderBlockLines 与回看器同管线）：段体行号槽 '7' 在场
  // ——修前 renderBlockStyledLinesUncapped 白名单漏传 diffStartLines →
  // startLine 缺席全空号（直调单测绿掩盖装配缺口——挖掘 14 轮谱同款）
  const lines = renderBlockStyledLines({ ...card, expanded: true }, 60, false);
  const row = lines.find((l) => l.plain.includes('ctx'));
  expect(row).toBeDefined();
  expect(row!.plain).toContain('7'); // ctx 行双计数器旧侧号（startLine 起）
});

/* ---------------- 整行仅 URL 不预折贯通主屏（2026-12-02 R32——07 §4.1 L206「整行仅 URL 不预折（交终端软折）」） ---------------- */

describe('整行仅 URL 不预折（R32——insert_history.rs:241-250 PreWrap ∧ URL-only ∧ 非混合 → 原样直写）', () => {
  const url = `https://example.com/${'a'.repeat(100)}`; // 119 列
  // 剥 SGR 与 OSC-8 超链序列取纯文（裸 URL 行携链元数据——呈现零变）
  const sgrOf = (ansi: string): string =>
    ansi.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');

  it('markdown 行集 unwrap 档：URL-only 段落单行不预折（修前按词折切成多行）', () => {
    const doc = MarkdownDoc.of(url);
    const rows = doc.rowsFor(40);
    expect(rows).toHaveLength(1); // 修前 3 行
    expect(rows[0]!.map((c) => c.grapheme).join('')).toBe(url);
  });

  it('docRowToStyledLine 不裁 URL-only 越宽行、出口帽 capStyledLine 不尾截（修前 col ≥ columns 裁格 / 尾截 …）；非 URL 越宽行仍受帽', () => {
    const styled = renderBlockStyledLines({ kind: 'markdown', doc: MarkdownDoc.of(url) }, 40, false);
    expect(styled).toHaveLength(1);
    expect(styled[0]!.plain).toBe(`• ${url}`); // bullet 槽前缀叠加（装饰性标记不破坏 URL-only 判定）
    expect(stringWidth(styled[0]!.plain)).toBe(url.length + 2);
    expect(styled[0]!.runs.some((r) => r.href === url)).toBe(true); // OSC-8 元数据贯通
    expect(capStyledLine({ plain: 'x'.repeat(50), runs: [] }, 40).plain).toBe(`${'x'.repeat(39)}…`); // 防御帽维持
    // 混合行不受档影响（仍按词折、恒不越宽）
    const mixed = renderBlockStyledLines({ kind: 'markdown', doc: MarkdownDoc.of(`see ${url}`) }, 40, false);
    expect(mixed.map((l) => l.plain)).toEqual([
      '• see',
      `  ${url.slice(0, 38)}`,
      `  ${url.slice(38, 76)}`,
      `  ${url.slice(76, 114)}`,
      `  ${url.slice(114)}`,
    ]); // URL 独占新行后超宽回退字素切（内容宽 38）
  });

  it('renderSlotTailLines 逐行物理高度：URL-only 越宽行 height = ceil(宽/列宽)，totalPhysical 入账、尾窗带按物理高选取', () => {
    const text = `前文\n\n${url}\n\n后文`;
    const doc = new StreamingMarkdown();
    doc.update(text);
    const slot = slotOf(1, text, doc) as Extract<TranscriptBlock, { kind: 'streaming' }>;
    const full = renderSlotTailLines(slot, 40, 0, false);
    expect(full.total).toBe(5); // 前文 / 空 / URL 行 / 空 / 后文
    expect(full.heights).toEqual([1, 1, 4, 1, 1]); // '• ' + 119 = 121 列 @40 → 4 物理行
    expect(full.totalPhysical).toBe(8);
    expect(full.lines.map(sgrOf)).toEqual(['• 前文', '', `  ${url}`, '', '  后文']); // bullet 槽：首行 • 其余两空格
    // 尾窗带帽 6 物理行：自尾累 后文 1 + 空 1 + URL 4 = 6 ≤ 6；再加前一空行 1 → 7 > 6 → 带起于 URL 行（整行入带不可再切）
    const band = renderSlotTailLines(slot, 40, 0, false, 6);
    expect(band.lines.map(sgrOf)).toEqual([`  ${url}`, '', '  后文']);
    expect(band.heights).toEqual([4, 1, 1]);
    // 帽 7：恰容 URL 行前的空行——带起于该空行（旧行数帽 max(0, 5−7) = 0 会取全量：物理帽更紧）
    const seven = renderSlotTailLines(slot, 40, 0, false, 7);
    expect(seven.lines.map(sgrOf)).toEqual(['', `  ${url}`, '', '  后文']);
    // 帽 4：后文 1 + 空 1 = 2 ≤ 4；URL 行 4 → 6 > 4 不入 → 带起于 URL 行后的空行（物理高按整行计不可再切）
    const narrow = renderSlotTailLines(slot, 40, 0, false, 4);
    expect(narrow.lines.map(sgrOf)).toEqual(['', '  后文']);
    // 帽 2：后文 1 + 空 1 = 2 ≤ 2 → 带起于 URL 行后的空行
    const two = renderSlotTailLines(slot, 40, 0, false, 2);
    expect(two.lines.map(sgrOf)).toEqual(['', '  后文']);
  });

  it('字节等价契约维持：无越宽行语料下 tailCap 行帧行为不变', () => {
    const doc = new StreamingMarkdown();
    doc.update('# 标\n\n段落一\n\n段落二\n');
    const slot = slotOf(1, '# 标\n\n段落一\n\n段落二\n', doc) as Extract<TranscriptBlock, { kind: 'streaming' }>;
    const full = renderSlotTailLines(slot, 40, 0, true);
    expect(full.heights.every((h) => h === 1)).toBe(true);
    expect(full.totalPhysical).toBe(full.total);
    const band = renderSlotTailLines(slot, 40, 0, true, 2);
    // 帽 2 物理行：尾行「段落二」+ 其前一空行（非越宽行高恒 1——与行数帽 max(0, total−2) 全等）
    expect(band.lines.map(sgrOf)).toEqual(['', '  段落二']);
  });
});

describe('R119 工具结果侧 MCP 媒体／资源块占位摘要', () => {
  it('audio / embedded resource（文本型与二进制型）/ resource_link / image / 未知畸形（截 200 字符）五形摘要', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'mcp1', name: 'srv__media', arguments: {} }]),
    });
    const longUnknown = { type: 'future_widget', payload: 'x'.repeat(250) };
    apply(t, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'mcp1',
        toolName: 'srv__media',
        content: [
          { type: 'audio', data: 'UklGRg==', mimeType: 'audio/wav' },
          { type: 'resource', resource: { uri: 'file:///doc.md', text: '标题行\n正文行\n尾行' } },
          { type: 'resource', resource: { uri: 'file:///bin.dat', blob: 'AAAA' } },
          { type: 'resource_link', uri: 'https://example.com/a' },
          { type: 'image', data: 'aGk=', mimeType: 'image/png' },
          longUnknown as never,
        ],
        isError: false,
        timestamp: 2,
      },
    });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.body[0]).toBe('[音频内容]');
    expect(card.body[1]).toContain('[嵌入资源 file:///doc.md]');
    expect(card.body[1]).toContain('标题行');
    expect(card.body[1]).toContain('3 行');
    expect(card.body[2]).toBe('[嵌入资源 file:///bin.dat]');
    expect(card.body[3]).toBe('[链接 https://example.com/a]');
    expect(card.body[4]).toBe('[返回图片]');
    expect(card.body[5]!.startsWith('{"type":"future_widget"')).toBe(true);
    expect(card.body[5]!.length).toBeLessThanOrEqual(200);
    expect(card.body[5]!.endsWith('…')).toBe(true);
  });
});

describe('规范先行批 3a 回归锁（R113 / R114 / R117 / R118 / R122）', () => {
  it('R113 / R122 会话级展开位相对各卡种缺省翻转：diff 成功卡与探索组缺省展开，bash/通用/失败卡/todo 缺省折叠，toggleToolCards 全翻', () => {
    const t = new LiveTranscript();
    // 1. diff 成功卡 → 缺省 expanded === true
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [
        { id: 'e1', name: 'edit', arguments: { patch: '*** Begin Patch\n*** Add File: a.ts\n+1\n*** End Patch' } },
      ]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('ok', { toolCallId: 'e1' }) });
    // 2. bash 卡 → 缺省 expanded === false
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'b1', name: 'bash', arguments: { command: 'echo 1' } }]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('Exit code: 0\n1', { toolCallId: 'b1' }) });
    // 3. 探索组（2 条 read）→ 缺省 expanded === true
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [
        { id: 'r1', name: 'read', arguments: { path: 'a.ts' } },
        { id: 'r2', name: 'read', arguments: { path: 'b.ts' } },
      ]),
    });
    apply(t, { type: 'message_end', message: toolResultMsg('a', { toolCallId: 'r1' }) });
    apply(t, { type: 'message_end', message: toolResultMsg('b', { toolCallId: 'r2' }) });
    apply(t, { type: 'agent_end', status: 'completed' });
    // 4. todo-snapshot → 缺省 expanded === false
    t.appendTodoSnapshot({ seq: 10, items: [{ status: 'in-progress', content: '步骤一' }] });

    const snap0 = t.snapshot;
    expect((snap0[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(true); // diff 成功卡
    expect((snap0[1] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(false); // bash 卡
    expect((snap0[2] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(true); // 探索组卡
    expect((snap0[3] as Extract<TranscriptBlock, { kind: 'todo-snapshot' }>).expanded).toBe(false); // todo 快照

    // 翻转一次：各卡相对自身缺省翻转
    t.toggleToolCards();
    const snap1 = t.snapshot;
    expect((snap1[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(false);
    expect((snap1[1] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(true);
    expect((snap1[2] as Extract<TranscriptBlock, { kind: 'tool-card' }>).expanded).toBe(false);
    expect((snap1[3] as Extract<TranscriptBlock, { kind: 'todo-snapshot' }>).expanded).toBe(true);
    // 块账零改动（seq 与 items 原样保留）
    expect((snap1[3] as Extract<TranscriptBlock, { kind: 'todo-snapshot' }>).seq).toBe(10);
  });

  it('R113 edit isError 铸专用补丁失败卡：diff === false、patchFailed === true、body 为回执错误文本', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [
        {
          id: 'e1',
          name: 'edit',
          arguments: { patch: '*** Begin Patch\n*** Update File: a.ts\n-old\n+new\n*** End Patch' },
        },
      ]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('context mismatch at line 10', { toolCallId: 'e1', isError: true }),
    });
    const card = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
    expect(card.diff).toBe(false);
    expect(card.patchFailed).toBe(true);
    expect(card.expanded).toBe(false);
    expect(card.body).toEqual(['context mismatch at line 10']);
  });

  it('R114 被拒命令不入探索组亦不入三态卡：先收口组窗再落 `$ cmd` + `已拒绝` dim 简行（投影路同判）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'b1', name: 'bash', arguments: { command: 'rm -rf /tmp/x' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('[TOOL_BLOCKED] 被拒', { toolCallId: 'b1', isError: true, details: { blocked: true } }),
    });
    expect(t.snapshot).toHaveLength(1);
    const rendered = renderBlockStyledLines(t.snapshot[0]!, 80, false);
    expect(rendered.map((l) => l.plain)).toEqual(['$ rm -rf /tmp/x', '已拒绝']);
    expect(rendered[0]!.runs).toEqual([{ start: 0, end: 2, style: { dim: true } }]);
    expect(rendered[1]!.runs).toEqual([{ start: 0, end: 3, style: { dim: true } }]);
    // 投影路同判 + 组窗先收口不吞被拒命令
    const t2 = new LiveTranscript();
    t2.loadProjection([
      assistantMsg('', [
        { id: 'r1', name: 'read', arguments: { path: 'a.ts' } },
        { id: 'r2', name: 'read', arguments: { path: 'b.ts' } },
        { id: 'b2', name: 'bash', arguments: { command: 'rm -rf /tmp/y' } },
      ]),
      toolResultMsg('a', { toolCallId: 'r1' }),
      toolResultMsg('b', { toolCallId: 'r2' }),
      toolResultMsg('[TOOL_BLOCKED] 被拒', { toolCallId: 'b2', isError: true, details: { blocked: true } }),
    ]);
    expect(t2.snapshot.map((b) => b.kind)).toEqual(['tool-card', 'tool-declined']);
    expect(renderBlockStyledLines(t2.snapshot[1]!, 80, false).map((l) => l.plain)).toEqual([
      '$ rm -rf /tmp/y',
      '已拒绝',
    ]);
  });

  it('R117 bash 携 details.combinedOutput 时卡体按到达序单流渲染', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [{ id: 'b1', name: 'bash', arguments: { command: 'run' } }]),
    });
    apply(t, {
      type: 'message_end',
      message: toolResultMsg('Exit code: 0\n--- stdout ---\nA\nC\n--- stderr ---\nB', {
        toolCallId: 'b1',
        details: { durationMs: 50, combinedOutput: 'A\nB\nC\n' },
      }),
    });
    const rendered = renderBlockStyledLines(t.snapshot[0]!, 80, false);
    expect(rendered.slice(1).map((l) => l.plain)).toEqual(['  └ A', '    B', '    C']);
  });

  it('R118 孤儿 toolResult 简行消费 toolName：` ↳ 执行命令 · {首行}` dim 两段', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'orphan-bash',
        toolName: 'bash',
        content: [{ type: 'text', text: 'hello output' }],
        isError: false,
        timestamp: 2,
      },
    });
    const rendered = renderBlockStyledLines(t.snapshot[0]!, 80, false);
    expect(rendered[0]!.plain).toBe(' ↳ 执行命令 · hello output');
  });

  it('R122 todo-snapshot 折叠态（` · N/M 完成` + 至多 3 步排序：进行中 > 待办 > 已完成 > deferred）与展开态折行', () => {
    const items: TodoItem[] = [
      { status: 'deferred', content: '缓办步骤' },
      { status: 'completed', content: '已完成步骤' },
      { status: 'pending', content: '待办步骤一' },
      { status: 'in-progress', content: '进行中步骤', activeForm: '正在跑进行中步骤' },
      {
        status: 'pending',
        content: '待办步骤二，这是一个需要折行的超长任务描述文本用于验证宽度减四折行与续行缩进两列',
      },
    ];
    const collapsed = renderBlockStyledLines(
      { kind: 'todo-snapshot', seq: 1, items, expanded: false, theme: DEFAULT_THEME },
      80,
      false,
    );
    expect(collapsed[0]!.plain).toBe('• 任务清单已更新 · 1/5 完成');
    expect(collapsed).toHaveLength(4); // 头 + 至多 3 步预览
    expect(collapsed[1]!.plain).toBe('  └ ◐ 正在跑进行中步骤');
    expect(collapsed[2]!.plain).toBe('    ☐ 待办步骤一');
    expect(collapsed[3]!.plain).toContain('    ☐ 待办步骤二');
    // deferred 在排序末位：4 条（1 completed + 1 deferred + 2 pending）中选前 3 不含 deferred
    const withDeferred = renderBlockStyledLines(
      {
        kind: 'todo-snapshot',
        seq: 2,
        items: [
          { status: 'deferred', content: '缓办项' },
          { status: 'completed', content: '完成一' },
          { status: 'pending', content: '待办一' },
          { status: 'in-progress', content: '进行中一' },
        ],
        expanded: false,
        theme: DEFAULT_THEME,
      },
      80,
      false,
    );
    expect(withDeferred.map((l) => l.plain).join('\n')).not.toContain('缓办项');
    // 展开态：全步骤 + 宽 30 折行（续行缩进 2）
    const expanded = renderBlockStyledLines(
      { kind: 'todo-snapshot', seq: 1, items, expanded: true, theme: DEFAULT_THEME },
      30,
      false,
    );
    expect(expanded[0]!.plain).toBe('• 任务清单已更新');
    expect(expanded.length).toBeGreaterThan(1 + items.length); // 超长步骤已折行
    expect(expanded.some((l) => l.plain.includes('缓办步骤'))).toBe(true);
  });

  it('【乙 B2 修前红】R117/R118 bash 双流 combinedOutput 保留非零退出码、信号终止、超时/中止错误头与 60KiB 截尾注记', () => {
    const runBash = (text: string, details: Record<string, unknown>, isError = true, expanded = true) => {
      const t = new LiveTranscript();
      apply(t, {
        type: 'message_end',
        message: assistantMsg('', [{ id: 'b1', name: 'bash', arguments: { command: 'run' } }]),
      });
      apply(t, {
        type: 'message_end',
        message: toolResultMsg(text, { toolCallId: 'b1', isError, details }),
      });
      const blk = t.snapshot[0] as Extract<TranscriptBlock, { kind: 'tool-card' }>;
      return renderBlockStyledLines({ ...blk, expanded }, 100, false).map((l) => l.plain);
    };

    // 1. 非零退出双流（未显式传 details.exitCode 也须从保留的 Exit code: 2 还原标题）
    const exit2 = runBash(
      'Exit code: 2\n--- stdout ---\nA\nC\n--- stderr ---\nB',
      { durationMs: 50, combinedOutput: 'A\nB\nC\n' },
      true,
      false,
    );
    expect(exit2[0]).toContain('Exited (status 2)');
    expect(exit2.slice(1)).toEqual(['  └ A', '    B', '    C']);

    // 2. 信号终止双流
    const sig = runBash(
      'Exit code: null（信号终止）\n--- stdout ---\nA\n--- stderr ---\nB',
      { durationMs: 50, combinedOutput: 'A\nB\n' },
      true,
      false,
    );
    expect(sig[0]).toContain('Exited（信号终止）');

    // 3. timeout 双流（保留 [EXEC_TIMEOUT] 错误头 + 到达序输出）
    const timeout = runBash(
      '[EXEC_TIMEOUT] 命令超时（预算 300ms）——已进程组树杀；尾部输出保留下方\n--- stdout ---\nA\n--- stderr ---\nB',
      { durationMs: 300, combinedOutput: 'A\nB\n' },
    );
    expect(timeout.some((l) => l.includes('[EXEC_TIMEOUT]'))).toBe(true);
    expect(timeout.some((l) => l.endsWith('A'))).toBe(true);
    expect(timeout.some((l) => l.endsWith('B'))).toBe(true);

    // 4. abort 双流（保留中止说明 + 到达序输出 + Exited (status 1)）
    const aborted = runBash(
      '[EXEC_ABORTED] 命令被打断（协作中止信号）\n--- stdout ---\nA\n--- stderr ---\nB',
      { durationMs: 120, exitCode: 1, aborted: true, combinedOutput: 'A\nB\n' },
      true,
      false,
    );
    expect(aborted[0]).toContain('Exited (status 1)');
    expect(aborted.slice(1)).toEqual(['  └ 命令被打断（协作中止信号）', '    A', '    B']);

    // 5. 截尾双流（保留 60KiB 截尾注记）
    const truncated = runBash(
      'Exit code: 0\n--- stdout ---\nA\n--- stderr ---\nB\n（输出超 60KiB 已截尾：实收 70000 字节，保尾部）',
      { durationMs: 50, exitCode: 0, combinedOutput: 'A\nB\n' },
      false,
      true,
    );
    expect(truncated.some((l) => l.includes('（输出超 60KiB 已截尾：实收 70000 字节，保尾部）'))).toBe(true);
  });

  it('【乙 B3 修前红】R117 MCP transportError 端到端透传：transportError=true 首行带「错误：」dim，工具自身 isError 无前缀', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: assistantMsg('', [
        { id: 'm1', name: 'srv__ping', arguments: {} },
        { id: 'm2', name: 'srv__echo', arguments: {} },
      ]),
    });
    apply(t, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'm1',
        toolName: 'srv__ping',
        content: [{ type: 'text', text: 'MCP 服务器 srv 已断开' }],
        isError: true,
        details: { transportError: true },
        timestamp: 2,
      },
    });
    apply(t, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'm2',
        toolName: 'srv__echo',
        content: [{ type: 'text', text: '参数不合法' }],
        isError: true,
        timestamp: 3,
      },
    });
    // 折叠态整窗 dim 并段——「错误：」标签 dim 段由展开态单独锁（toggleToolCards 会话级翻转）
    const renderedTransport = renderBlockStyledLines(t.snapshot[0]!, 80, false);
    expect(renderedTransport[1]!.plain).toBe('  └ 错误：MCP 服务器 srv 已断开');
    t.toggleToolCards();
    const renderedTransportExpanded = renderBlockStyledLines(t.snapshot[0]!, 80, false);
    expect(renderedTransportExpanded[1]!.plain).toBe('  └ 错误：MCP 服务器 srv 已断开');
    expect(renderedTransportExpanded[1]!.runs).toContainEqual({ start: 4, end: 7, style: { dim: true } });

    const renderedToolErr = renderBlockStyledLines(t.snapshot[1]!, 80, false);
    expect(renderedToolErr[1]!.plain).toBe('  └ 参数不合法');
  });

  it('【乙 M2 修前红】R122 todo-snapshot 展开态传 startColumn: 4，含 tab 步骤不误折行', () => {
    // prefix `  ☐ ` 宽 4，`\t` 在 col 4 推进 4 列到 8，+ 10 字符 = 18 列恰满 columns=18；
    // 修前漏传 startColumn: 4 按 col 0 推进 8 列，8 + 10 = 18 > 14 误折两行
    const items: TodoItem[] = [{ status: 'pending', content: '\t' + 'a'.repeat(10) }];
    const expanded = renderBlockStyledLines(
      { kind: 'todo-snapshot', seq: 1, items, expanded: true, theme: DEFAULT_THEME },
      18,
      false,
    );
    expect(expanded.map((l) => l.plain)).toEqual(['• 任务清单已更新', '  ☐ \t' + 'a'.repeat(10)]);
  });

  it('【乙 N4 修前红】renderSlotTailLines 快路守卫 \\t 且 streamingTextLineCount 走 doc.measure 与 plain 降档 startColumn: 2', () => {
    // 1. streamingTextLineCount markdown 槽走 doc.measure(docWidth) 不物化全量 rowsFor
    const tDoc = new LiveTranscript();
    apply(tDoc, { type: 'message_start', role: 'assistant' });
    apply(tDoc, { type: 'message_update', role: 'assistant', partial: assistantMsg('hello\nworld') });
    const slotBlock = tDoc.snapshot[0] as Extract<TranscriptBlock, { kind: 'streaming' }>;
    let measureCalls = 0;
    let rowsForCalls = 0;
    const origMeasure = slotBlock.doc!.measure.bind(slotBlock.doc!);
    const origRowsFor = slotBlock.doc!.rowsFor.bind(slotBlock.doc!);
    slotBlock.doc!.measure = (w: number) => {
      measureCalls++;
      return origMeasure(w);
    };
    slotBlock.doc!.rowsFor = (w: number) => {
      rowsForCalls++;
      return origRowsFor(w);
    };
    expect(tDoc.streamingTextLineCount(40)).toBeGreaterThan(0);
    expect(measureCalls).toBe(1);
    expect(rowsForCalls).toBe(0);

    // 2. streamingTextLineCount plain 降档传 startColumn: BULLET_PREFIX_WIDTH(2)
    //    columns = 15 → docWidth = 13；'abcdefg\tfoo'：
    //    起列 2 下 'abcdefg' 占 2..8，'\t'@9 推 7 到 16（相对宽 14 > 13）→ 折 2 行；
    //    修前起列 0 下 '\t'@7 推 1 到 8 + 'foo'(3) = 11 ≤ 13 误返 1 行
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    const blocks = (t as unknown as { blocks: TranscriptBlock[] }).blocks;
    blocks[blocks.length - 1] = slotOf(1, 'abcdefg\tfoo', null);
    expect(t.streamingTextLineCount(15)).toBe(2);

    // 3. renderSlotTailLines 含 \t 行不走快路且物理行账一致（行为锁：守卫为防御性，
    //    真实折行引擎产出的含 \t 短行恒不越宽——此处锁账面正确不回归）
    const tabDoc = new StreamingMarkdown(DEFAULT_THEME, 2);
    tabDoc.update('```\n\taaa\nsecond\n```\n');
    const tabSlot = slotOf(1, '```\n\taaa\nsecond\n```\n', tabDoc) as Extract<TranscriptBlock, { kind: 'streaming' }>;
    const tail = renderSlotTailLines(tabSlot, 12, 1, false);
    expect(tail.totalPhysical).toBe(2);
  });
});

/* ---------------- R187 分叉血缘呈现（07 L283 翻档——血缘 notice 块 accent + 头卡血缘行） ---------------- */

describe('R187 分叉血缘呈现（07 L283 翻档——血缘 notice 块名与 id 着 accent + 头卡血缘行动态取值位）', () => {
  const PARENT = '0199abcd-1234-7000-8000-00000000beef';
  type Line = ReturnType<typeof renderBlockStyledLines>[number];
  /** 下标处游程样式（断言面：accent / dim 段落位） */
  const styleAt = (line: Line, index: number): Line['runs'][number]['style'] =>
    line.runs.find((run) => index >= run.start && index < run.end)!.style;

  it('血缘 notice 块：lineage 结构位在场 → 「• 分叉自 <父题> (<短id>)」父题与短 id 着 accent、余段 dim；父题缺席只给短 id；无结构位普通通知渲染零变（修前红：lineage 位无消费——整行 dim）', () => {
    const lineageBlock: TranscriptBlock = {
      kind: 'notice',
      seq: 1,
      level: 'info',
      text: `分叉自 重构登录页 (${PARENT.slice(0, 8)})`,
      lineage: { parentId: PARENT, parentTitle: '重构登录页' },
      theme: DEFAULT_THEME,
    };
    const lines = renderBlockStyledLines(lineageBlock, 100, false);
    expect(lines).toHaveLength(1);
    const line = lines[0]!;
    expect(line.plain).toBe(`• 分叉自 重构登录页 (${PARENT.slice(0, 8)})`);
    expect(styleAt(line, 0)).toMatchObject({ fg: DEFAULT_THEME.secondary }); // 头符档位色同 notice info
    expect(styleAt(line, 2)!.dim).toBe(true); // 「分叉自 」dim
    expect(styleAt(line, line.plain.indexOf('重构登录页'))).toMatchObject({ fg: DEFAULT_THEME.accent }); // 父题 accent
    expect(styleAt(line, line.plain.indexOf(PARENT.slice(0, 8)))).toMatchObject({ fg: DEFAULT_THEME.accent }); // 短 id accent
    expect(styleAt(line, line.plain.length - 1)!.dim).toBe(true); // 右括号 dim
    // 父题缺席（父行已删形）：只给短 id——短 id 仍 accent
    const bare = renderBlockStyledLines(
      { ...lineageBlock, text: `分叉自 ${PARENT.slice(0, 8)}`, lineage: { parentId: PARENT } },
      100,
      false,
    );
    expect(bare[0]!.plain).toBe(`• 分叉自 ${PARENT.slice(0, 8)}`);
    expect(styleAt(bare[0]!, 6)).toMatchObject({ fg: DEFAULT_THEME.accent });
    // 普通通知零变：两游程（头符 + 整段 dim）
    const plain = renderBlockStyledLines(
      { kind: 'notice', seq: 1, level: 'info', text: '新版本可用', theme: DEFAULT_THEME },
      100,
      false,
    );
    expect(plain[0]!.runs).toHaveLength(2);
  });

  it('直播腿 appendNotice / 重建腿 loadProjection：lineage 结构位随块入账（呈现面据此 accent）；普通通知不带键（既有块形零变）', () => {
    const live = new LiveTranscript();
    live.appendNotice({
      seq: 0,
      level: 'info',
      text: '分叉自 x (0199abcd)',
      lineage: { parentId: PARENT, parentTitle: 'x' },
    });
    expect(live.snapshot[0]).toMatchObject({ kind: 'notice', lineage: { parentId: PARENT, parentTitle: 'x' } });
    live.appendNotice({ seq: 1, level: 'info', text: '普通' });
    expect('lineage' in live.snapshot[1]!).toBe(false);
    const rebuilt = new LiveTranscript();
    rebuilt.loadProjection([], undefined, undefined, undefined, [
      { seq: 0, level: 'info', text: 'n', lineage: { parentId: PARENT } },
      { seq: 1, level: 'info', text: 'm' },
    ]);
    expect(rebuilt.snapshot[0]).toMatchObject({ kind: 'notice', lineage: { parentId: PARENT } });
    expect('lineage' in rebuilt.snapshot[1]!).toBe(false);
  });

  it('头卡血缘行：lineageOf 取值位在场 → 头卡出「分叉自：<父题> · 截止 seq N」（标签 dim、父题 accent）；取值位变值后重画随动（切焦换会话即换行）；父题缺席只给短 id；返 undefined → 无此行（修前红：头卡零血缘行）', () => {
    let current: { parentId: string; seedLength: number; parentTitle?: string } | undefined = {
      parentId: PARENT,
      seedLength: 7,
      parentTitle: '父题',
    };
    const t = new LiveTranscript({
      header: { version: '1.0.0', model: 'm-1', directory: '~/w' },
      lineageOf: () => current,
    });
    const row = (): Line | undefined =>
      renderBlockStyledLines(t.snapshot[0]!, 100, false).find((line) => line.plain.includes('分叉自：'));
    expect(row()?.plain).toBe('  分叉自：父题 · 截止 seq 7'); // 两列缩进同头卡行
    expect(styleAt(row()!, 2)!.dim).toBe(true); // 标签 dim
    expect(styleAt(row()!, row()!.plain.indexOf('父题'))).toMatchObject({ fg: DEFAULT_THEME.accent }); // 父题 accent
    expect(styleAt(row()!, row()!.plain.length - 1)!.dim).toBe(true); // 截止段 dim
    // 变值随动：切焦到另一分叉会话（父题缺席——父行已删）→ 重画只给短 id
    current = { parentId: PARENT, seedLength: 12 };
    t.loadProjection([]);
    expect(row()?.plain).toBe(`  分叉自：${PARENT.slice(0, 8)} · 截止 seq 12`);
    // 非分叉会话：取值位返 undefined → 无此行
    current = undefined;
    t.loadProjection([]);
    expect(row()).toBeUndefined();
    expect(t.snapshot[0]!.kind).toBe('session-header'); // 头卡本体仍在
    // 取值位缺席（旧装配）：零血缘行
    const legacy = new LiveTranscript({ header: { version: '1.0.0', model: 'm-1', directory: '~/w' } });
    expect(renderBlockStyledLines(legacy.snapshot[0]!, 100, false).some((line) => line.plain.includes('分叉自'))).toBe(
      false,
    );
  });
});

/* ---------------- R105 链接呈现上下文构造注入（2026-12-03——07 篇 L274 ①② 三路同注） ---------------- */

describe('R105 链接呈现上下文构造注入（流式槽 doc / 定稿 doc / 思考体同注——禁中途翻）', () => {
  const withDest: LinkRenderContext = { linkDisplay: 'with-destination', cwd: '/w' };
  const TEXT = '见 [文档](https://e.com/p) 与 [本机](/w/src/x.ts)';

  /** 块 → 带样式行（R-1 豁免位） */
  const plains = (block: TranscriptBlock): string[] =>
    renderBlockStyledLines(block, 60, false).map((line) => line.plain);

  it('WithDestination 显式注入：流式槽 doc 行集与 message_end 定稿换装后行集皆显 `label (url)` / 本地目标相对化', () => {
    const t = new LiveTranscript({ linkContext: withDest });
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg(TEXT) });
    const slot = t.snapshot[0]!;
    expect(slot.kind).toBe('streaming');
    expect(plains(slot)).toEqual(['• 见 文档 (https://e.com/p) 与 本机 (src/x.ts)']);
    apply(t, { type: 'message_end', message: assistantMsg(TEXT) });
    const final = t.snapshot[t.snapshot.length - 1]!;
    expect(final.kind).toBe('markdown');
    expect(plains(final)).toEqual(plains(slot)); // 换装冻结跳行前提——流式 / 定稿同档同形
    // href 元数据随 label 与目标段贯通（OSC-8 发射面）
    const runs = renderBlockStyledLines(final, 60, false)[0]!.runs;
    expect(runs.filter((run) => run.href === 'https://e.com/p').length).toBe(2); // label + 目标段
    expect(runs.every((run) => !String(run.href).includes('x.ts'))).toBe(true); // 本地路径不铸链
  });

  it('缺席注入 = 进程级槽缺省（LabelOnly）：web 链接只出 label；本地路径目标两档皆显（无 cwd 不相对化）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    apply(t, { type: 'message_update', role: 'assistant', partial: assistantMsg(TEXT) });
    // 本地路径「不链但显目标」与终端分档无关（07 篇 L274 ②）——缺省档下 web 链接零目标串
    expect(plains(t.snapshot[0]!)).toEqual(['• 见 文档 与 本机 (/w/src/x.ts)']);
    apply(t, { type: 'message_end', message: assistantMsg(TEXT) });
    expect(plains(t.snapshot[t.snapshot.length - 1]!)).toEqual(['• 见 文档 与 本机 (/w/src/x.ts)']);
  });
});

describe('轨道 A 折叠思考标签采样预览位（流式节拍律批①——07 篇 L220 ①；义务 #1 / #2）', () => {
  type Block = { type: string; thinking?: string; text?: string };
  const snapshot = (blocks: readonly Block[]): AgentMessage =>
    ({ role: 'assistant', content: blocks, usage, stopReason: 'stop', timestamp: 1 }) as unknown as AgentMessage;
  const update = (t: LiveTranscript, ...blocks: Block[]): void =>
    apply(t, { type: 'message_update', role: 'assistant', partial: snapshot(blocks) });
  const slotOfT = (t: LiveTranscript): Extract<TranscriptBlock, { kind: 'streaming' }> =>
    t.snapshot[t.snapshot.length - 1] as Extract<TranscriptBlock, { kind: 'streaming' }>;
  /** 折叠标签行文本（槽首行——与 inline 主屏写出同管线） */
  const labelOf = (slot: Extract<TranscriptBlock, { kind: 'streaming' }>, columns: number): string =>
    renderBlockStyledLines(slot, columns, false)[0]!.plain;
  const HINT = '（ctrl+x t 展开）';

  it('候选：无槽 / 无思考返 undefined；在场 = 当前档位前缀与列宽下的显示预览文（与标签行同预算同算法）；起手帧与极窄缺席形返空串', () => {
    const t = new LiveTranscript();
    expect(t.slotThinkingPreviewCandidate(60)).toBeUndefined();
    expect(t.setSlotThinkingPreview('x', 60)).toBe(false); // 无槽——写回零效果
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.slotThinkingPreviewCandidate(60)).toBeUndefined(); // 无思考
    update(t, { type: 'thinking', thinking: '**先下结论**：就这样' });
    const candidate = t.slotThinkingPreviewCandidate(60)!;
    expect(candidate).toBe('先下结论：就这样');
    expect(labelOf(slotOfT(t), 60)).toBe(`思考中 · ${candidate}${HINT}`);
    // 超预算截尾随预算变：定稿档前缀（思考 · 0s）更宽——同一首行候选更短
    const long = '很长的首行标题内容需要被截断处理才能放进标签行的预算里去';
    update(t, { type: 'thinking', thinking: long });
    const streamingCandidate = t.slotThinkingPreviewCandidate(60)!;
    update(t, { type: 'thinking', thinking: long }, { type: 'text', text: '答' });
    expect(t.slotThinkingPreviewCandidate(60)!.length).toBeLessThan(streamingCandidate.length);
    expect(t.slotThinkingPreviewCandidate(6)).toBe(''); // 极窄——预算 ≤ 0 缺席形
    // 起手帧（行首 * 跑之后尚无正文）——候选空串
    const s = new LiveTranscript();
    apply(s, { type: 'message_start', role: 'assistant' });
    update(s, { type: 'thinking', thinking: '**' });
    expect(s.slotThinkingPreviewCandidate(60)).toBe('');
  });

  it('写回：首写 true、等值 false（零变更）；只换末块对象（他块身份不动）；message_update 重建槽时采样位随迁', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_end', message: userMsg('问') });
    apply(t, { type: 'message_start', role: 'assistant' });
    const userBlock = t.snapshot[0];
    update(t, { type: 'thinking', thinking: '**分**' });
    expect(slotOfT(t).thinkingPreview).toBeUndefined(); // 未采样——渲染现算
    expect(t.setSlotThinkingPreview('分', 60)).toBe(true);
    expect(slotOfT(t).thinkingPreview).toEqual({ text: '分', columns: 60 });
    expect(t.setSlotThinkingPreview('分', 60)).toBe(false); // 等值零变更
    expect(t.snapshot[0]).toBe(userBlock); // 他块身份不动
    const sampled = slotOfT(t);
    update(t, { type: 'thinking', thinking: '**分析中**' }); // 槽重建——采样位随迁（窗内读不到最新原文）
    expect(slotOfT(t)).not.toBe(sampled);
    expect(slotOfT(t).thinkingPreview).toEqual({ text: '分', columns: 60 });
    expect(t.setSlotThinkingPreview('分析中', 60)).toBe(true);
    expect(slotOfT(t).thinkingPreview).toEqual({ text: '分析中', columns: 60 });
    expect(t.setSlotThinkingPreview('分析中', 30)).toBe(true); // 列宽变即变更
  });

  it('解耦锁：采样位在场时标签行取采样值——slot.thinking 原文已长出，标签不随原文变（三渲染腿单点）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    update(t, { type: 'thinking', thinking: '**分析中**' });
    t.setSlotThinkingPreview('分析中', 60);
    const before = labelOf(slotOfT(t), 60);
    update(t, { type: 'thinking', thinking: '**分析中**：先看配置文件与迁移脚本' });
    expect(slotOfT(t).thinking).toContain('迁移脚本'); // 原文已长出
    expect(labelOf(slotOfT(t), 60)).toBe(before); // 标签仍是窗内采样值
    // 惰性单行腿（renderSlotTailStyledLines）同一采样值
    expect(renderSlotTailStyledLines(slotOfT(t), 60, 0, false, Number.POSITIVE_INFINITY, 10)[0]!.plain).toBe(before);
    // 展开态翻转（rewriteExpandedFlags）采样位随迁——展开头行同一预览位
    t.toggleThinking();
    expect(slotOfT(t).thinkingPreview).toEqual({ text: '分析中', columns: 60 });
    expect(labelOf(slotOfT(t), 60)).toContain('分析中');
    expect(labelOf(slotOfT(t), 60)).toContain('收起');
  });

  it('列宽失配回退现算：采样于 60 列、渲染于 30 列 → 标签按原文以新宽现算（resize 后不残留旧宽截尾）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    const long = '很长的首行标题内容需要被截断处理才能放进标签行的预算里去';
    update(t, { type: 'thinking', thinking: long });
    t.setSlotThinkingPreview(t.slotThinkingPreviewCandidate(60)!, 60);
    expect(labelOf(slotOfT(t), 60)).toBe(`思考中 · ${t.slotThinkingPreviewCandidate(60)}${HINT}`);
    const fresh = new LiveTranscript();
    apply(fresh, { type: 'message_start', role: 'assistant' });
    update(fresh, { type: 'thinking', thinking: long });
    const narrow = labelOf(slotOfT(t), 30);
    expect(narrow).toBe(labelOf(slotOfT(fresh), 30)); // = 未采样槽在新宽下的现算标签
    expect(narrow.length).toBeLessThan(labelOf(slotOfT(t), 60).length);
  });

  it('清位：清采样位后回到现算；message_end 摘槽后写回零效果（定稿块标签自全文现算）', () => {
    const t = new LiveTranscript();
    apply(t, { type: 'message_start', role: 'assistant' });
    update(t, { type: 'thinking', thinking: '**分析中**' });
    t.setSlotThinkingPreview('旧采样', 60);
    expect(labelOf(slotOfT(t), 60)).toContain('旧采样');
    expect(t.clearSlotThinkingPreview()).toBe(true);
    expect(slotOfT(t).thinkingPreview).toBeUndefined();
    expect(labelOf(slotOfT(t), 60)).toContain('分析中'); // 回到现算
    expect(t.clearSlotThinkingPreview()).toBe(false); // 已清——零变更
    apply(t, { type: 'message_end', message: assistantMsg('答', [], '**分析中**') });
    expect(t.setSlotThinkingPreview('x', 60)).toBe(false); // 无槽
    expect(t.clearSlotThinkingPreview()).toBe(false);
    expect(t.slotThinkingPreviewCandidate(60)).toBeUndefined();
  });

  it('slotSettleFlipped：思考先于正文的翻真帧为 true（轨道 A 须在冻结前先冲出标签）；其余事件恒 false', () => {
    const t = new LiveTranscript();
    expect(t.slotSettleFlipped).toBe(false);
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.slotSettleFlipped).toBe(false);
    update(t, { type: 'thinking', thinking: '**甲**' });
    expect(t.slotSettleFlipped).toBe(false); // 纯思考期未定
    update(t, { type: 'thinking', thinking: '**甲**' }, { type: 'text', text: '答' });
    expect(t.slotSettleFlipped).toBe(true); // 翻真帧
    update(t, { type: 'thinking', thinking: '**甲**' }, { type: 'text', text: '答案' });
    expect(t.slotSettleFlipped).toBe(false);
    update(
      t,
      { type: 'thinking', thinking: '**甲**' },
      { type: 'text', text: '答案' },
      { type: 'thinking', thinking: '乙' },
    );
    expect(t.slotSettleFlipped).toBe(false); // 翻回 false 不计
    update(
      t,
      { type: 'thinking', thinking: '**甲**' },
      { type: 'text', text: '答案' },
      { type: 'thinking', thinking: '乙' },
      { type: 'text', text: '续' },
    );
    expect(t.slotSettleFlipped).toBe(true); // 交错后再翻真
    apply(t, { type: 'message_start', role: 'assistant' });
    expect(t.slotSettleFlipped).toBe(false);
  });
});

describe('LiveTranscript 轨道 B 节拍写入面（isThinkingExpanded & applyPacedStreamingUpdate）', () => {
  it('【修前红】isThinkingExpanded 只读观测随 toggleThinking 同步翻转', () => {
    const t = new LiveTranscript();
    expect(t.isThinkingExpanded).toBe(false);
    t.toggleThinking();
    expect(t.isThinkingExpanded).toBe(true);
    t.toggleThinking();
    expect(t.isThinkingExpanded).toBe(false);
  });

  it('【修前红】applyPacedStreamingUpdate：thinkingSettled 按已放行面控制冻结面、thinkingSettledAt 取上游钟戳（义务 #4）、无槽自动开槽（R134）', () => {
    const slotOf = (tr: LiveTranscript): Extract<TranscriptBlock, { kind: 'streaming' }> => {
      const last = tr.snapshot.at(-1);
      if (last === undefined || last.kind !== 'streaming') throw new Error('expected streaming slot');
      return last;
    };
    let clock = 1000;
    const t = new LiveTranscript({ now: () => clock });
    // 未显式 message_start —— R134 自动开槽
    t.applyPacedStreamingUpdate({
      text: '',
      thinking: '思1\n思2\n',
      thinkingSettled: false,
      thinkingStartAt: 100,
      thinkingSettledAt: 250, // 上游虽已切正文，但放行面未到
    });
    expect(t.isSlotOpen).toBe(true);
    expect(t.slotSettleFlipped).toBe(false);
    expect(slotOf(t).thinkingSettled).toBe(false);
    expect(stableSlotLineCount(slotOf(t), 60, false)).toBe(0); // 冻结面前缀连续律：未 settled 恒 0

    // 墙钟已过 5000 ms，放行面推进到正文，settled 翻真，但定稿钟戳须取上游 250（非当前钟 5000）
    clock = 5000;
    t.applyPacedStreamingUpdate({
      text: '正文第一行\n',
      thinking: '思1\n思2\n',
      thinkingSettled: true,
      thinkingStartAt: 100,
      thinkingSettledAt: 250,
    });
    expect(t.slotSettleFlipped).toBe(true);
    expect(slotOf(t).thinkingSettled).toBe(true);
    expect(slotOf(t).thinkingStartAt).toBe(100);
    expect(slotOf(t).thinkingSettledAt).toBe(250);
    expect(stableSlotLineCount(slotOf(t), 60, false)).toBeGreaterThan(0);

    // message_end 摘槽：定稿 thinking 块时长取上游钟差 250 - 100 = 150 ms（不含放行延迟）
    apply(t, { type: 'message_end', message: assistantMsg('正文第一行\n', [], '思1\n思2\n') });
    const thinkingBlock = t.snapshot.find((b) => b.kind === 'thinking');
    expect(thinkingBlock?.kind === 'thinking' ? thinkingBlock.durationMs : null).toBe(150);
  });

  it('【冷读 r1 回归锁】交错思考 K2→T2 单次合并排空（thinkingSettled 维持 true）：thinkingSettledAt 须更新至最新上游时刻', () => {
    const slotOf = (tr: LiveTranscript): Extract<TranscriptBlock, { kind: 'streaming' }> => {
      const last = tr.snapshot.at(-1);
      if (last === undefined || last.kind !== 'streaming') throw new Error('expected streaming slot');
      return last;
    };
    let clock = 100;
    const t = new LiveTranscript({ now: () => clock });
    // K1(t=100) → T1(t=200) 落屏，slot.thinkingSettled 翻 true、settledAt = 200
    clock = 200;
    t.applyPacedStreamingUpdate({
      text: '首段正文\n',
      thinking: '一阶段思考',
      thinkingSettled: true,
      thinkingStartAt: 100,
      thinkingSettledAt: 200,
    });
    expect(slotOf(t).thinkingSettled).toBe(true);
    expect(slotOf(t).thinkingSettledAt).toBe(200);

    // 上游陆续完成 K2(t=300) → T2(t=500)，一次 flushAll 合并放行：thinkingSettled 仍为 true，但上游钟戳推进至 500
    clock = 520;
    t.applyPacedStreamingUpdate({
      text: '首段正文\n二段正文\n',
      thinking: '一阶段思考\n\n二阶段思考',
      thinkingSettled: true,
      thinkingStartAt: 100,
      thinkingSettledAt: 500,
    });
    expect(slotOf(t).thinkingSettled).toBe(true);
    expect(slotOf(t).thinkingSettledAt).toBe(500);

    // 定稿时长须计入二阶段思考：500 - 100 = 400 ms（非陈值 100 ms）
    apply(t, { type: 'message_end', message: assistantMsg('首段正文\n二段正文\n', [], '一阶段思考\n\n二阶段思考') });
    const thinkingBlock = t.snapshot.find((b) => b.kind === 'thinking');
    expect(thinkingBlock?.kind === 'thinking' ? thinkingBlock.durationMs : null).toBe(400);
  });

  it('length-continuation 机器续写引导在直播与投影两路均零用户气泡呈现（05 §3.1 2026-12-14 批）', () => {
    const t = new LiveTranscript();
    apply(t, {
      type: 'message_end',
      message: { role: 'user', content: '真用户提问', timestamp: 1, source: 'user' },
    });
    apply(t, {
      type: 'message_end',
      message: { role: 'user', content: '[自动续写] 请继续', timestamp: 2, source: 'length-continuation' },
    });
    expect(t.snapshot.filter((b) => b.kind === 'user')).toHaveLength(1);
    t.loadProjection([
      { role: 'user', content: '真用户提问', timestamp: 1, source: 'user' },
      { role: 'user', content: '[自动续写] 请继续', timestamp: 2, source: 'length-continuation' },
    ]);
    expect(t.snapshot.filter((b) => b.kind === 'user')).toHaveLength(1);
  });
});
