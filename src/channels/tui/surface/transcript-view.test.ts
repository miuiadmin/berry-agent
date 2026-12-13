/**
 * 独立转录视图与单元单测（tui-screen B5）：
 * - 首帧头卡钉顶、durable 追加后 follow 贴尾、上滚破随（`interaction.kind === 'scrolled'`）、
 *   到底 / Esc / Enter 复随（`interaction === null`）；
 * - `setPresentation('compact' | 'detailed')` 两态各存阅读位互不干扰 + 主题修订号递增触发缓存未命中重排（R111）；
 * - prepend 历史块后内容锚不偏移（阅读行文本原位不动）；
 * - 3600 行活槽流式帧耗时锁（只渲视口相交窗口，单帧耗时远低于 16ms 且行数断言精确）；
 * - 万块会话模拟下 LRU cache 严格受条数帽（64）与字节帽（8 MiB）钳制，零无限增长；
 * - `BlockCell`（含 `StyleRun.href` 透传到 `CellGrid` `Cell.href`）与 `RenderedBlockCell`（`compact === detailed`）；
 * - 键盘滚动兜底（`pageup`/`pagedown`/`home`/`end`/`escape`/`enter` 消费，↑/↓ 不消费）与宽 `{120, 100, 80, 40, 20}` 渲染断言；
 * - 粘性 prompt 头行预留接口位（R125）；
 * - 首轮冷读乙路清偿回归锁：活槽闭槽拆块阅读位重映射（须修 1，detailed / compact）、resize 全量重排
 *   （须修 2，§9.1）、同 epoch 换主题重置 detailed 思考增量账、cells 源活槽不入缓存、全量可见归顶。
 * - `topOccupiedRows` 顶部占行读面（owned 空态引导让位：非法几何零布局、取整与布局缓存键同口径、上限取整、
 *   达上限早退且其后的块不被布局、活槽零渲染计数不入缓存、compact / detailed 两态与实际渲染占行一致）；
 */
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../agent/index.js';
import type { AssistantMessage } from '../../../contracts/index.js';
import { CellGrid, type InputEvent, type Region } from '../../engine/index.js';
import { DEFAULT_THEME, LIGHT_PALETTE, resolveTheme } from '../theme/index.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import type { StyledGrapheme } from '../markdown/layout.js';
import { ScrollView } from '../scroll/scroll-view.js';
import { LiveTranscript, slotLineCount, type TranscriptBlock } from '../backend/transcript.js';
import type { StyledLine } from '../backend/ansi-rows.js';
import { BlockCell, RenderedBlockCell, identityOfBlock } from './transcript-cell.js';
import { DEFAULT_LAYOUT_CACHE_MAX_BYTES, DEFAULT_LAYOUT_CACHE_MAX_ENTRIES, TranscriptView } from './transcript-view.js';

/* ---------------- 测试夹具与网格读回助手 ---------------- */

/** 构造键盘事件 */
function keyEvent(
  key: string,
  opts: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; phase?: 'press' | 'repeat' | 'release' } = {},
): InputEvent {
  return {
    kind: 'key',
    key,
    ctrl: opts.ctrl ?? false,
    alt: opts.alt ?? false,
    shift: opts.shift ?? false,
    meta: opts.meta ?? false,
    phase: opts.phase ?? 'press',
  };
}

/** 从 CellGrid 读回单行纯文本（去掉行尾空白） */
function readRow(grid: CellGrid, row: number, col = 0, width = grid.columns - col): string {
  let out = '';
  for (let c = col; c < col + width; c++) {
    const cell = grid.getCell(row, c);
    if (cell === null) {
      out += ' ';
    } else if (cell.width === 0) {
      continue;
    } else {
      out += cell.grapheme;
    }
  }
  return out.replace(/\s+$/u, '');
}

/** 从 CellGrid 读回全部行文本 */
function dumpRows(grid: CellGrid, region?: Region): string[] {
  const row0 = region?.row ?? 0;
  const col0 = region?.col ?? 0;
  const width = region?.width ?? grid.columns;
  const height = region?.height ?? grid.rows;
  const rows: string[] = [];
  for (let r = 0; r < height; r++) {
    rows.push(readRow(grid, row0 + r, col0, width));
  }
  return rows;
}

/** 构造会话头卡块 */
function headerBlock(): TranscriptBlock {
  return {
    kind: 'session-header',
    version: '0.1.1',
    model: 'glm-5',
    directory: '~/work',
    theme: DEFAULT_THEME,
  };
}

/** 构造用户消息块 */
function userBlock(text: string, theme = DEFAULT_THEME): TranscriptBlock {
  return { kind: 'user', text, theme };
}

/** 构造 Markdown 回复块 */
function mdBlock(text: string, theme = DEFAULT_THEME): TranscriptBlock {
  return { kind: 'markdown', doc: MarkdownDoc.of(text, theme, 2) };
}

/** 构造折叠思考块 */
function thinkingBlock(text: string, expanded = false, theme = DEFAULT_THEME): TranscriptBlock {
  return {
    kind: 'thinking',
    text,
    expanded,
    theme,
    toggleHint: 'ctrl+x t',
    doc: MarkdownDoc.of(text, theme),
  };
}

/** 构造工具卡块（默认折叠，detailed 下展开） */
function toolCardBlock(
  name: string,
  brief: string,
  body: readonly string[],
  expanded = false,
  theme = DEFAULT_THEME,
): TranscriptBlock {
  return {
    kind: 'tool-card',
    name,
    brief,
    status: 'success',
    body,
    diff: false,
    expanded,
    theme,
    toggleHint: 'ctrl+x o',
  };
}

/** 构造流式活槽块 */
function streamingBlock(
  doc: StreamingMarkdown | null,
  text = '',
  over: Partial<Extract<TranscriptBlock, { kind: 'streaming' }>> = {},
): Extract<TranscriptBlock, { kind: 'streaming' }> {
  return {
    kind: 'streaming',
    epoch: 1,
    text,
    doc,
    thinking: '',
    thinkingDoc: null,
    thinkingSettled: true,
    thinkingExpanded: false,
    thinkingStartAt: null,
    thinkingSettledAt: null,
    theme: DEFAULT_THEME,
    toggleHint: 'ctrl+x t',
    ...over,
  };
}

/* ---------------- TranscriptCell 首批两实装 ---------------- */

describe('TranscriptCell 首批两实装（BlockCell / RenderedBlockCell）', () => {
  it('BlockCell：detailed 展开折叠工具卡与思考块，compact 维持折叠；保留 StyleRun.href 供 CellBuffer 落格', () => {
    const card = toolCardBlock(
      'bash',
      'ls -la',
      Array.from({ length: 12 }, (_, i) => `输出行-${i + 1}`),
      false,
    );
    const cardCell = new BlockCell(card, { id: 'card-1', leadingGap: false });
    const compactCard = cardCell.compactLines(60);
    const detailedCard = cardCell.displayLines(60);
    expect(detailedCard.length).toBeGreaterThan(compactCard.length);
    expect(cardCell.retainedLines(60, false)).toEqual(compactCard);
    expect(cardCell.retainedLines(60, true)).toEqual(detailedCard);
    expect(cardCell.desiredHeight(60, false)).toBe(compactCard.length);
    expect(cardCell.desiredHeight(60, true)).toBe(detailedCard.length);
    expect(cardCell.toolCallLabels()).toEqual(['bash ls -la']);
    expect(cardCell.copySource()).toContain('输出行-12');

    const think = thinkingBlock('第一行思考\n\n第二行思考\n\n第三行思考', false);
    const thinkCell = new BlockCell(think, { id: 'think-1', leadingGap: false });
    expect(thinkCell.displayLines(60).length).toBeGreaterThan(thinkCell.compactLines(60).length);
    expect(thinkCell.copySource()).toContain('第三行思考');
    expect(thinkCell.toolCallLabels()).toEqual([]);

    // 链接块保留 StyleRun.href，经 TranscriptView 直渲落进 CellGrid 的 Cell.href
    const linkBlock = mdBlock('请看 [官方指南](https://example.com/guide) 文档');
    const linkCell = new BlockCell(linkBlock, { id: 'link-1', leadingGap: false });
    const linkLines = linkCell.displayLines(60);
    const linkRun = linkLines.flatMap((line) => line.runs).find((r) => r.href !== undefined);
    expect(linkRun?.href).toBe('https://example.com/guide');

    const view = new TranscriptView();
    view.syncCells([linkCell]);
    const grid = new CellGrid(60, 4);
    view.render(grid, { row: 0, col: 0, width: 60, height: 4 });
    // 收集行 0 上携带 href 的格，确认超链目标透传到 Cell.href 且邻格不污染
    const hrefCells: Array<{ col: number; grapheme: string; href: string }> = [];
    for (let c = 0; c < 60; c++) {
      const cell = grid.getCell(0, c);
      if (cell?.href !== undefined && cell.width > 0) {
        hrefCells.push({ col: c, grapheme: cell.grapheme, href: cell.href });
      }
    }
    expect(hrefCells.length).toBeGreaterThan(0);
    expect(hrefCells.every((c) => c.href === 'https://example.com/guide')).toBe(true);
    expect(hrefCells.map((c) => c.grapheme).join('')).toBe('官方指南');
    // 链接前的非链文本不带 href
    expect(grid.getCell(0, 0)?.href).toBeUndefined();
  });

  it('RenderedBlockCell：插件渲染器行集诚实降级（compact === detailed、无 disclosure 控件）且支持直渲', () => {
    const lines: StyledLine[] = [
      {
        plain: '插件标题 · 详情',
        runs: [{ start: 0, end: 4, style: { bold: true }, href: 'https://example.com/plugin' }],
      },
      { plain: '  └ 第二行内容', runs: [{ start: 0, end: 10, style: { dim: true } }] },
    ];
    const cell = new RenderedBlockCell({
      id: 'plugin-render-1',
      lines,
      toolLabels: ['custom.deploy'],
    });
    expect(cell.id).toBe('plugin-render-1');
    expect(cell.compactLines(40)).toEqual(cell.displayLines(40));
    expect(cell.retainedLines(40, false)).toEqual(cell.retainedLines(40, true));
    expect(cell.desiredHeight(40, false)).toBe(2);
    expect(cell.desiredHeight(40, true)).toBe(2);
    expect(cell.copySource()).toBe('插件标题 · 详情\n  └ 第二行内容');
    expect(cell.toolCallLabels()).toEqual(['custom.deploy']);

    const view = new TranscriptView();
    view.syncCells([cell]);
    const grid = new CellGrid(40, 4);
    view.render(grid, { row: 0, col: 0, width: 40, height: 4 });
    const rows = dumpRows(grid);
    expect(rows[0]).toBe('插件标题 · 详情');
    expect(rows[1]).toBe('  └ 第二行内容');
    expect(rows[2]).toBe('');
    expect(grid.getCell(0, 0)?.href).toBe('https://example.com/plugin');
  });
});

/* ---------------- TranscriptView 核心行为 ---------------- */

describe('TranscriptView 独立转录视图（不继承 ScrollView）', () => {
  it('结构律：不继承 ScrollView', () => {
    const view = new TranscriptView();
    expect(view instanceof ScrollView).toBe(false);
  });

  it('首帧头卡钉顶、durable 追加后 follow 贴尾、上滚破随、到底 / Esc / Enter 复随', () => {
    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 60, height: 10 };
    const grid = new CellGrid(60, 10);

    // 1. 首帧：仅头卡（总行 < 视口高）→ 钉顶，底部余行清净
    const b0 = headerBlock();
    view.sync({ blocks: [b0], offset: 0 });
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();
    view.render(grid, region);
    const firstRows = dumpRows(grid);
    // 头卡首行为块内前导空行，行 1 即版本号标题行，绝不沉底
    expect(firstRows.slice(0, 4).some((line) => line.includes('0.1.1'))).toBe(true);
    expect(firstRows[9]).toBe('');

    // 2. durable 追加超视口高度 → follow 自动贴尾
    const blocks: TranscriptBlock[] = [b0];
    for (let i = 1; i <= 15; i++) {
      blocks.push(mdBlock(`消息条目-${String(i).padStart(2, '0')}`));
    }
    view.sync({ blocks, offset: 0 });
    view.render(grid, region);
    const tailRows = dumpRows(grid);
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();
    expect(tailRows[tailRows.length - 1]).toContain('消息条目-15');
    expect(tailRows.some((r) => r.includes('消息条目-01'))).toBe(false);

    // 3. 上滚破随 → interaction.kind === 'scrolled'，带 footerText，且再追加新块不拉动阅读位
    expect(view.scrollBy(-6)).toBe(true);
    expect(view.follow).toBe(false);
    expect(view.interaction?.kind).toBe('scrolled');
    expect(view.interaction?.footerText).toBeTruthy();
    view.render(grid, region);
    const scrolledTopBeforeAppend = dumpRows(grid)[0];

    const appended = [...blocks, mdBlock('消息条目-16'), mdBlock('消息条目-17')];
    view.sync({ blocks: appended, offset: 0 });
    view.render(grid, region);
    expect(view.follow).toBe(false);
    expect(dumpRows(grid)[0]).toBe(scrolledTopBeforeAppend);

    // 4. 滚到底部自动复随
    expect(view.scrollBy(200)).toBe(true);
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();
    view.render(grid, region);
    expect(dumpRows(grid)[9]).toContain('消息条目-17');

    // 5. 离底态按 Esc 复随；再离底按 Enter 复随
    expect(view.pageUp()).toBe(true);
    expect(view.follow).toBe(false);
    expect(view.interaction?.kind).toBe('scrolled');
    expect(view.handleScrollKey(keyEvent('escape'))).toBe(true);
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();

    expect(view.scrollToTop()).toBe(true);
    expect(view.follow).toBe(false);
    expect(view.handleScrollKey(keyEvent('enter'))).toBe(true);
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();
  });

  it('setPresentation 两态各存阅读位互不干扰 + 主题修订号递增触发缓存未命中重排（R111）', () => {
    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 60, height: 8 };
    const grid = new CellGrid(60, 8);

    const blocks: TranscriptBlock[] = [
      headerBlock(),
      ...Array.from({ length: 12 }, (_, i) =>
        toolCardBlock(
          'bash',
          `cmd-${i + 1}`,
          Array.from({ length: 8 }, (_, j) => `cmd-${i + 1}-line-${j + 1}`),
          false,
        ),
      ),
    ];
    view.sync({ blocks, offset: 0, themeRevision: 1 });
    view.render(grid, region);

    // compact 态滚到顶部并下移 2 行
    view.scrollToTop();
    view.scrollBy(2);
    expect(view.follow).toBe(false);
    const compactAnchor = view.anchor;
    expect(compactAnchor).not.toBeNull();
    view.render(grid, region);
    const compactTopText = dumpRows(grid)[0];

    // 切到 detailed：初始应仍为 detailed 自己的 follow=true（与 compact 独立）
    view.setPresentation('detailed');
    expect(view.presentation).toBe('detailed');
    expect(view.follow).toBe(true);
    view.render(grid, region);
    expect(dumpRows(grid)[7]).toContain('cmd-12-line-8');

    // detailed 态滚到中段
    view.scrollBy(-10);
    expect(view.follow).toBe(false);
    const detailedAnchor = view.anchor;
    expect(detailedAnchor).not.toBeNull();
    expect(detailedAnchor).not.toEqual(compactAnchor);

    // 切回 compact：精准恢复 compact 的阅读位与行文
    view.setPresentation('compact');
    expect(view.follow).toBe(false);
    expect(view.anchor).toEqual(compactAnchor);
    view.render(grid, region);
    expect(dumpRows(grid)[0]).toBe(compactTopText);

    // 再切回 detailed：精准恢复 detailed 的阅读位
    view.setPresentation('detailed');
    expect(view.follow).toBe(false);
    expect(view.anchor).toEqual(detailedAnchor);

    // R111：同块同宽同态二次渲染命中缓存；themeRevision 递增后必须触发缓存未命中并重排
    view.render(grid, region);
    const statsBeforeHit = view.cacheStats;
    view.render(grid, region);
    const statsAfterHit = view.cacheStats;
    expect(statsAfterHit.hits).toBeGreaterThan(statsBeforeHit.hits);
    expect(statsAfterHit.misses).toBe(statsBeforeHit.misses);

    const lightTheme = resolveTheme(LIGHT_PALETTE, 'truecolor');
    const rethemed = blocks.map((b) => (b.kind === 'tool-card' ? { ...b, theme: lightTheme } : b));
    // 即使块引用不变、仅 themeRevision 递增，也必须 cache miss
    view.sync({ blocks, offset: 0, themeRevision: 2 });
    const missesBeforeRev = view.cacheStats.misses;
    view.render(grid, region);
    expect(view.cacheStats.misses).toBeGreaterThan(missesBeforeRev);

    // 同步替换为新主题块后渲染零异常
    view.sync({ blocks: rethemed, offset: 0, themeRevision: 3 });
    view.render(grid, region);
    expect(dumpRows(grid).some((r) => r.length > 0)).toBe(true);
  });

  it('prepend 历史块后内容锚不偏移（阅读行文本原位不动——含锚在旧首块场景）', () => {
    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 60, height: 8 };
    const grid = new CellGrid(60, 8);

    const initial: TranscriptBlock[] = Array.from({ length: 12 }, (_, i) => mdBlock(`现有段落-${i + 1}`));
    view.sync({ blocks: initial, offset: 10 });
    view.render(grid, region);

    // 滚动到中段并记录整屏行文（每块 = 前垫空行 + 1 行 bullet，步进 5 行落至块内正文行）
    view.scrollToTop();
    view.scrollBy(5);
    view.render(grid, region);
    const beforeMid = dumpRows(grid);
    expect(beforeMid[0]).toContain('现有段落-');

    // 在头部 prepend 5 条历史块
    const older: TranscriptBlock[] = Array.from({ length: 5 }, (_, i) => mdBlock(`历史前文-${i + 1}`));
    view.sync({ blocks: [...older, ...initial], offset: 5 });
    view.render(grid, region);
    const afterMid = dumpRows(grid);
    expect(afterMid).toEqual(beforeMid);

    // 边界：锚在原首块（offset=0 豁免无前垫）后 prepend 历史块，阅读行文本仍原位不动
    const viewTop = new TranscriptView();
    const baseBlocks = Array.from({ length: 10 }, (_, i) => mdBlock(`首段系列-${i + 1}`));
    viewTop.sync({ blocks: baseBlocks, offset: 0 });
    viewTop.render(grid, region);
    viewTop.scrollToTop();
    viewTop.render(grid, region);
    const beforeTopLine = dumpRows(grid)[0];
    expect(beforeTopLine).toContain('首段系列-1');

    const prepended = [mdBlock('更早历史-A'), mdBlock('更早历史-B'), ...baseBlocks];
    viewTop.sync({ blocks: prepended, offset: 0 });
    viewTop.render(grid, region);
    expect(dumpRows(grid)[0]).toBe(beforeTopLine);
  });

  it('3600 行活槽流式帧耗时锁：仅渲视口相交窗，单帧耗时远低于 16ms 且行内容精确', () => {
    // 构造精确 ≥ 3600 渲染行的活槽（1800 段 × 2 行 ≈ 3600 行 + 开栏代码块尾）
    const paragraphs = Array.from({ length: 1800 }, (_, i) => `活槽流式第 ${i + 1} 段内容 payload-line-${i + 1}`).join(
      '\n\n',
    );
    const raw = `${paragraphs}\n\n\`\`\`ts\nconst seed = 0;\n`;
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update(raw);
    // 结构性锁探针：包一层 Proxy 记录每帧被样式化读取的槽内行下标（只渲视口相交窗 = 每帧触及行数 ≤ 视口高）
    const touchedRows = new Set<number>();
    const originalRowsFor = doc.rowsFor.bind(doc);
    doc.rowsFor = (w: number): StyledGrapheme[][] => {
      const rows = originalRowsFor(w);
      return new Proxy(rows, {
        get(target: StyledGrapheme[][], prop: string | symbol, receiver: unknown): unknown {
          if (typeof prop === 'string' && /^\d+$/u.test(prop)) touchedRows.add(Number(prop));
          return Reflect.get(target, prop, receiver);
        },
      });
    };
    const slot = streamingBlock(doc, raw);
    const initialLines = slotLineCount(slot, 80, true);
    expect(initialLines).toBeGreaterThanOrEqual(3600);

    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 80, height: 24 };
    const grid = new CellGrid(80, 24);
    view.sync({ blocks: [headerBlock(), slot], offset: 0 });

    // 预热一次（初始化 StreamingMarkdown 首次文档解析与布局缓存）
    view.render(grid, region);
    const rows = dumpRows(grid);
    expect(rows.length).toBe(24);
    expect(rows.some((r) => r.includes('const seed = 0;'))).toBe(true);
    // 活槽永不入 durable LRU 缓存（follow 态仅活槽占满视口时缓存条目为 0）
    expect(view.cacheStats.entries).toBe(0);

    // 连续模拟 20 帧增量流式追加 + 渲染（开栏代码块逐行增量，覆盖真实 3600 行流式热路径）
    const ciScale = process.env.CI ? 4 : 1;
    let cur = raw;
    const frameTimes: number[] = [];
    let maxTouchedPerFrame = 0;
    touchedRows.clear();
    for (let f = 1; f <= 20; f++) {
      cur += `const step_${f} = ${f}; // token-${f}\n`;
      doc.update(cur);
      const nextSlot = streamingBlock(doc, cur);
      view.sync({ blocks: [headerBlock(), nextSlot], offset: 0 });
      const t0 = performance.now();
      view.render(grid, region);
      frameTimes.push(performance.now() - t0);
      maxTouchedPerFrame = Math.max(maxTouchedPerFrame, touchedRows.size);
      touchedRows.clear();
    }
    const sorted = [...frameTimes].sort((a, b) => a - b);
    const avgMs = frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length;
    const medianMs = sorted[Math.floor(sorted.length / 2)]!;
    expect(avgMs).toBeLessThan(16 * ciScale);
    expect(medianMs).toBeLessThan(16 * ciScale);
    expect(dumpRows(grid).some((r) => r.includes('token-20'))).toBe(true);
    expect(view.cacheStats.entries).toBe(0);
    // 行数断言精确：3600+ 行槽每帧只样式化视口高（24）个尾行，绝非整槽
    expect(maxTouchedPerFrame).toBe(24);

    // 离底上滚浏览 3600 行活槽中段同样毫秒级且行内容准确（绝不整槽物化）
    touchedRows.clear();
    view.scrollBy(-500);
    const tMid0 = performance.now();
    view.render(grid, region);
    const midMs = performance.now() - tMid0;
    expect(midMs).toBeLessThan(16 * ciScale);
    expect(touchedRows.size).toBe(24);
    const midRows = dumpRows(grid);
    expect(midRows.length).toBe(24);
    expect(midRows.some((r) => r.includes('payload-line-'))).toBe(true);
    expect(midRows.some((r) => r.includes('token-20'))).toBe(false);
  });

  it('【冷读 r1 回归锁】3600 行散文/列表活槽待定尾行逐字增量帧耗时锁（ensurePreview / previewGapRows O(1) 不随历史长度线性增长）', () => {
    const ciScale = process.env.CI ? 4 : 1;
    // 1. 列表活槽（≥ 3600 行，末块 list-item 且 allowsProsePreview === true，覆及 previewGapRows 容器续行支）
    const listRaw = `${Array.from({ length: 3600 }, (_, i) => `- 列表条目 ${i + 1} payload-${i + 1}`).join('\n')}\n`;
    const listDoc = new StreamingMarkdown(DEFAULT_THEME, 2);
    listDoc.update(listRaw);
    expect(listDoc.measure(78)).toBeGreaterThanOrEqual(3600);

    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 80, height: 24 };
    const grid = new CellGrid(80, 24);
    view.sync({ blocks: [headerBlock(), streamingBlock(listDoc, listRaw)], offset: 0 });
    // 预热一次（完成已提交源布局与缓存初始化）
    view.render(grid, region);

    // 连续 100 次待定尾行单字符增量（模拟轨道 B 游标 / 逐字 delta，无换行、不触发 committedSource 重建）
    let cur = listRaw;
    let previewTotalMs = 0;
    const renderTimes: number[] = [];
    for (let i = 1; i <= 100; i++) {
      cur += String.fromCharCode(97 + (i % 26));
      const tDoc0 = performance.now();
      listDoc.update(cur);
      listDoc.measure(78);
      listDoc.rowsFor(78);
      previewTotalMs += performance.now() - tDoc0;
      view.sync({ blocks: [headerBlock(), streamingBlock(listDoc, cur)], offset: 0 });
      const tRender0 = performance.now();
      view.render(grid, region);
      renderTimes.push(performance.now() - tRender0);
    }
    // 修复前 rawBody.split('\n') + 两份 [...committedLines, pending] + prefixRows 重装使 100 次
    // doc 预览路径耗时 ~100ms+；修复后 O(1) 仅 ~5ms，留足 CI 抖动余量仍远低于 25ms
    expect(previewTotalMs).toBeLessThan(25 * ciScale);
    const avgRenderMs = renderTimes.reduce((s, v) => s + v, 0) / renderTimes.length;
    expect(avgRenderMs).toBeLessThan(16 * ciScale);
    expect(dumpRows(grid).some((r) => r.includes('bcdefghij'))).toBe(true);

    // 2. 散文段落活槽（≥ 3600 行，末块 paragraph 且 allowsProsePreview === true）同样 O(1)
    const proseRaw = `${Array.from({ length: 1805 }, (_, i) => `散文第 ${i + 1} 段内容 line-${i + 1}`).join('\n\n')}\n\n`;
    const proseDoc = new StreamingMarkdown(DEFAULT_THEME, 2);
    proseDoc.update(proseRaw);
    expect(proseDoc.measure(78)).toBeGreaterThanOrEqual(3600);
    // 预热已提交源布局缓存
    proseDoc.rowsFor(78);
    let proseCur = proseRaw;
    const tProse0 = performance.now();
    for (let i = 1; i <= 100; i++) {
      proseCur += String.fromCharCode(97 + (i % 26));
      proseDoc.update(proseCur);
      proseDoc.measure(78);
      proseDoc.rowsFor(78);
    }
    expect(performance.now() - tProse0).toBeLessThan(25 * ciScale);
  });

  it('detailed 态活槽思考腿按 epoch 增量重建思考体（折叠期 thinkingDoc 旧快照不失真）', () => {
    // 行集模型折叠期 thinkingDoc 停在旧快照（D3）：detailed 强制展开须喂入最新思考全文
    const staleThinkingDoc = new StreamingMarkdown(DEFAULT_THEME);
    staleThinkingDoc.update('旧快照思考');
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update('回复正文段落');
    const slot = streamingBlock(doc, '回复正文段落', {
      thinking: '第一段最新思考\n\n第二段最新思考',
      thinkingDoc: staleThinkingDoc,
      thinkingExpanded: false,
    });
    const view = new TranscriptView({ presentation: 'detailed' });
    const region: Region = { row: 0, col: 0, width: 60, height: 12 };
    const grid = new CellGrid(60, 12);
    view.sync({ blocks: [slot], offset: 0 });
    view.render(grid, region);
    const rows = dumpRows(grid);
    expect(rows.join('\n')).toContain('第二段最新思考');
    expect(rows.join('\n')).not.toContain('旧快照思考');

    // compact 态回到折叠标签单行（行集模型自持的 thinkingExpanded 生效）
    view.setPresentation('compact');
    view.render(grid, region);
    const compactRows = dumpRows(grid);
    expect(compactRows.join('\n')).not.toContain('第二段最新思考');
    expect(compactRows.filter((r) => r.includes('思考')).length).toBe(1);
  });

  it('万块会话 LRU cache 上界锁：严格受条数帽（64）与字节帽（8 MiB / 自定义小帽）钳制，零无限增长', () => {
    // 1. 缺省帽（64 条 / 8 MiB）万块模拟
    expect(DEFAULT_LAYOUT_CACHE_MAX_ENTRIES).toBe(64);
    expect(DEFAULT_LAYOUT_CACHE_MAX_BYTES).toBe(8 * 1024 * 1024);

    const tenThousand: TranscriptBlock[] = Array.from({ length: 10_000 }, (_, i) => ({
      kind: 'notice',
      seq: i + 1,
      level: 'info',
      text: `万块会话日志条目 #${i + 1}`,
      theme: DEFAULT_THEME,
    }));
    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 80, height: 20 };
    const grid = new CellGrid(80, 20);
    view.sync({ blocks: tenThousand, offset: 0 });
    view.render(grid, region);
    expect(dumpRows(grid)[19]).toContain('#10000');

    // 连续翻页扫描 400 页以上（覆盖数百个不同块），每步验证条目与字节双帽绝不越界
    for (let step = 0; step < 30; step++) {
      view.scrollBy(-40);
      view.render(grid, region);
      expect(view.cacheStats.entries).toBeLessThanOrEqual(DEFAULT_LAYOUT_CACHE_MAX_ENTRIES);
      expect(view.cacheStats.bytes).toBeLessThanOrEqual(DEFAULT_LAYOUT_CACHE_MAX_BYTES);
    }
    expect(view.cacheStats.evictions).toBeGreaterThan(0);

    // 2. 自定义小字节帽（4 KiB）独立验证字节帽逐出（条数帽放宽至 500）
    const byteCappedView = new TranscriptView({ maxCacheEntries: 500, maxCacheBytes: 4096 });
    byteCappedView.sync({ blocks: tenThousand.slice(0, 300), offset: 0 });
    byteCappedView.render(grid, region);
    for (let step = 0; step < 15; step++) {
      byteCappedView.scrollBy(-20);
      byteCappedView.render(grid, region);
      expect(byteCappedView.cacheStats.bytes).toBeLessThanOrEqual(4096);
    }
    expect(byteCappedView.cacheStats.evictions).toBeGreaterThan(0);
    expect(byteCappedView.cacheStats.entries).toBeLessThan(64);
  });

  it('键盘滚动兜底：pageup/pagedown/home/end/离底 escape·enter 消费，↑/↓ 与 follow 态 escape·enter 不消费', () => {
    const view = new TranscriptView();
    const region: Region = { row: 0, col: 0, width: 60, height: 6 };
    const grid = new CellGrid(60, 6);
    const blocks = Array.from({ length: 20 }, (_, i) => mdBlock(`段落-${i + 1}`));
    view.sync({ blocks, offset: 0 });
    view.render(grid, region);

    // follow 态下 escape / enter / up / down 均不消费（留给编辑器或上层）
    expect(view.handleScrollKey(keyEvent('escape'))).toBe(false);
    expect(view.handleScrollKey(keyEvent('enter'))).toBe(false);
    expect(view.handleScrollKey(keyEvent('up'))).toBe(false);
    expect(view.handleScrollKey(keyEvent('down'))).toBe(false);
    // 非 key 事件与 release 相、带修饰键均不消费
    expect(view.handleScrollKey({ kind: 'text', text: 'a' })).toBe(false);
    expect(view.handleScrollKey(keyEvent('pageup', { phase: 'release' }))).toBe(false);
    expect(view.handleScrollKey(keyEvent('pageup', { ctrl: true }))).toBe(false);

    // pageup 消费并离底
    expect(view.handleScrollKey(keyEvent('pageup'))).toBe(true);
    expect(view.follow).toBe(false);
    // 离底态下 ↑/↓ 仍不消费（留给编辑器历史召回）
    expect(view.handleScrollKey(keyEvent('up'))).toBe(false);
    expect(view.handleScrollKey(keyEvent('down'))).toBe(false);

    // home 到顶
    expect(view.handleScrollKey(keyEvent('home'))).toBe(true);
    expect(view.follow).toBe(false);
    view.render(grid, region);
    expect(dumpRows(grid)[0]).toContain('段落-1');

    // pagedown 下翻一页
    expect(view.handleScrollKey(keyEvent('pagedown'))).toBe(true);
    view.render(grid, region);
    expect(dumpRows(grid)[0]).not.toContain('段落-1');

    // end 回到底部复随
    expect(view.handleScrollKey(keyEvent('end'))).toBe(true);
    expect(view.follow).toBe(true);
    expect(view.interaction).toBeNull();
  });

  it('宽 {120, 100, 80, 40, 20} 组合渲染与空白行清净（无残字、fillBg 铺满至区右缘）', () => {
    const blocks: TranscriptBlock[] = [
      headerBlock(),
      userBlock('这是一段较长的中文与 English 混合提问，用于验证多宽度折行与背景带'),
      mdBlock('回复含 **粗体**、`inlineCode` 与 [链接](https://example.com/x) 正文'),
    ];
    const view = new TranscriptView();
    view.sync({ blocks, offset: 0 });

    for (const width of [120, 100, 80, 40, 20]) {
      const grid = new CellGrid(width, 16);
      // 预写入脏字符，验证 render 空白行与尾列清净不留残字
      for (let r = 0; r < 16; r++) {
        grid.writeText(r, 0, 'X'.repeat(width));
      }
      view.render(grid, { row: 0, col: 0, width, height: 16 });
      const rows = dumpRows(grid);
      expect(rows.length).toBe(16);
      // 所有非内容尾行必须清净（无预写残字 X）
      expect(rows.some((r) => r.includes('XXXX'))).toBe(false);
      // 至少应包含 user 块与回复文本片段（取不随折行拆分的整词片段）
      expect(rows.join('\n')).toContain('English');
      expect(rows.join('\n')).toContain('inlineCode');
      // user 块背景带（fillBg）铺满至区右缘：传入真探测底激活 historyPromptBg（R83——
      // 历史 user 块带改取 historyPromptBg，亮底混黑 2%），逐格核尾列 bg
      const theme = resolveTheme(LIGHT_PALETTE, 'truecolor', { r: 245, g: 245, b: 245 });
      expect(theme.historyPromptBg).toBeDefined();
      const bandView = new TranscriptView();
      bandView.sync({ blocks: [userBlock('带背景带的提问', theme)], offset: 0 });
      const bandGrid = new CellGrid(width, 6);
      bandView.render(bandGrid, { row: 0, col: 0, width, height: 6 });
      const bodyRow = dumpRows(bandGrid).findIndex((r) => r.includes('带背景带的提问'));
      expect(bodyRow).toBeGreaterThanOrEqual(0);
      expect(bandGrid.getCell(bodyRow, width - 1)?.style.bg).toEqual(theme.historyPromptBg);
    }
  });

  it('粘性 prompt 头行预留接口位（R125）：禁用返 null、宽 < 16 返 null、滚入回复正文返最近 user 块摘要', () => {
    const blocks: TranscriptBlock[] = [
      userBlock('帮我重构\n   屏幕模型   转录视图'),
      ...Array.from({ length: 12 }, (_, i) => mdBlock(`详细回复段-${i + 1}`)),
    ];

    // 1. 缺省未启用 → 恒返 null
    const disabled = new TranscriptView();
    disabled.sync({ blocks, offset: 0 });
    expect(disabled.activePromptHeader(80)).toBeNull();

    // 2. 启用态：宽 < 16 返 null；首可见块为回复正文时返最近 user 块单行摘要；首可见块即该 user 块时返 null
    const enabled = new TranscriptView({ stickyPromptHeader: { enabled: true } });
    const region: Region = { row: 0, col: 0, width: 60, height: 6 };
    const grid = new CellGrid(60, 6);
    enabled.sync({ blocks, offset: 0 });
    enabled.render(grid, region);

    expect(enabled.activePromptHeader(15)).toBeNull();
    const header = enabled.activePromptHeader(60);
    expect(header).not.toBeNull();
    expect(header?.plain).toBe('› 帮我重构 屏幕模型 转录视图');
    expect(header?.runs[0]?.style).toMatchObject({ bold: true, dim: true });

    // 滚回顶部使 user 块自身在首可见位 → 诚实隐去（自身即语境）
    enabled.scrollToTop();
    enabled.render(grid, region);
    expect(enabled.activePromptHeader(60)).toBeNull();

    // 空白 user 文本降级为 [attachments]
    const emptyPromptView = new TranscriptView({ stickyPromptHeader: { enabled: true } });
    emptyPromptView.sync({
      blocks: [userBlock('   \n\t  '), ...Array.from({ length: 10 }, (_, i) => mdBlock(`回复-${i + 1}`))],
      offset: 0,
    });
    emptyPromptView.render(grid, region);
    expect(emptyPromptView.activePromptHeader(60)?.plain).toBe('› [attachments]');

    // 显式 text 覆盖
    const customView = new TranscriptView({ stickyPromptHeader: { enabled: true, text: '外部覆盖提示' } });
    customView.sync({ blocks, offset: 0 });
    expect(customView.activePromptHeader(60)?.plain).toBe('› 外部覆盖提示');
  });
});

/* ---------------- 首轮冷读乙路清偿回归锁（须修 1 / 须修 2；顺手清净 4 / 11 / 15） ---------------- */

/** assistant 消息工厂（思考块在前、正文在后 → 思考 settled 形；零工具调用） */
function assistantMessageOf(text: string, thinking: string): AssistantMessage {
  return {
    role: 'assistant',
    content: [
      ...(thinking !== '' ? [{ type: 'thinking' as const, thinking }] : []),
      ...(text !== '' ? [{ type: 'text' as const, text }] : []),
    ],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 1,
  };
}

/**
 * 经真实直播归约（`LiveTranscript`）构造「流式中 → 闭槽后」两份块快照：闭槽即
 * `message_end` 在槽原绝对位拆为 thinking 块 + markdown 块（无思考腿时 1:1 换 markdown 块）。
 * `snapshot` 是内部块账的活动引用（闭槽原地 pop / push）——两份快照各自拷贝。
 */
function liveCloseCorpus(
  thinking: string,
  text: string,
): { readonly streaming: readonly TranscriptBlock[]; readonly closed: readonly TranscriptBlock[] } {
  const live = new LiveTranscript({ now: () => 1000 });
  const push = (event: AgentEvent): void => {
    live.applyEvent({ sessionId: 'sess-b5-close-slot', event }, true);
  };
  const message = assistantMessageOf(text, thinking);
  push({ type: 'message_start', role: 'assistant' });
  push({ type: 'message_update', role: 'assistant', partial: message });
  const streaming = [...live.snapshot];
  push({ type: 'message_end', message });
  return { streaming, closed: [...live.snapshot] };
}

/** 自尾上滚 `scrollUp` 行并落至视口首行为非空内容行（段间空行位由 doc 管线决定——最多再微调 3 行，不凭假设） */
function landOnTextRow(view: TranscriptView, grid: CellGrid, region: Region, scrollUp: number): string[] {
  view.scrollBy(-scrollUp);
  view.render(grid, region);
  for (let i = 0; i < 3 && dumpRows(grid, region)[0] === ''; i++) {
    view.scrollBy(-1);
    view.render(grid, region);
  }
  return dumpRows(grid, region);
}

/** 自当前位置逐行上滚直至视口首行含指定自构标记（到顶即止——`scrollBy` 触顶返 false） */
function scrollUpUntilTopRowContains(view: TranscriptView, grid: CellGrid, region: Region, needle: string): string[] {
  view.render(grid, region);
  for (let i = 0; i < 2000 && !dumpRows(grid, region)[0]!.includes(needle); i++) {
    if (!view.scrollBy(-1)) break;
    view.render(grid, region);
  }
  return dumpRows(grid, region);
}

describe('TranscriptView 首轮冷读乙路清偿回归锁', () => {
  const corpus = Array.from({ length: 40 }, (_, i) => `闭槽语料-${String(i + 1).padStart(2, '0')}-段标记`).join('\n\n');
  const thinking = '思考首段\n\n思考次段\n\n思考末段';
  const region: Region = { row: 0, col: 0, width: 60, height: 12 };

  it('须修 1（detailed）：离底阅读位落在活槽正文腿中段，闭槽拆块（thinking + markdown）后首行仍是同一内容行', () => {
    const { streaming, closed } = liveCloseCorpus(thinking, corpus);
    // 结构前提：闭槽 = 槽原位拆为 thinking 块 + markdown 块（块身份由 streaming:N 换为新 durable 键）
    expect(closed.map((b) => b.kind)).toEqual(['thinking', 'markdown']);

    const view = new TranscriptView({ presentation: 'detailed' });
    const grid = new CellGrid(60, 12);
    view.sync({ blocks: [headerBlock(), ...streaming], offset: 0 });
    view.render(grid, region);
    expect(view.follow).toBe(true);

    // 进活槽正文腿中段（detailed 强制展开思考体——思考腿 + 正文腿两腿在场）
    const before = landOnTextRow(view, grid, region, 30);
    expect(view.follow).toBe(false);
    expect(view.anchor?.blockKey).toBe('streaming:1');
    expect(before[0]).toContain('闭槽语料-');
    expect(before.join('\n')).not.toContain('思考次段');

    // 闭槽：同一实例 sync 拆块后的快照——阅读位按行偏移跨替换块重映射，整屏行文原位不动
    view.sync({ blocks: [headerBlock(), ...closed], offset: 0 });
    view.render(grid, region);
    expect(view.follow).toBe(false);
    expect(dumpRows(grid, region)).toEqual(before);
    expect(view.anchor?.blockKey).toBe(identityOfBlock(closed[1]!));

    // 锚落在思考体内（替换首块即 thinking 块）：闭槽后同样原位
    const view2 = new TranscriptView({ presentation: 'detailed' });
    const grid2 = new CellGrid(60, 12);
    view2.sync({ blocks: [headerBlock(), ...streaming], offset: 0 });
    view2.render(grid2, region);
    expect(view2.follow).toBe(true);
    const beforeThinking = scrollUpUntilTopRowContains(view2, grid2, region, '思考末段');
    expect(view2.follow).toBe(false);
    expect(beforeThinking[0]).toContain('思考末段');
    view2.sync({ blocks: [headerBlock(), ...closed], offset: 0 });
    view2.render(grid2, region);
    expect(dumpRows(grid2, region)).toEqual(beforeThinking);
    expect(view2.anchor?.blockKey).toBe(identityOfBlock(closed[0]!));
  });

  it('须修 1（compact）：思考折叠标签行 + 正文腿的活槽，闭槽拆块后首行仍是同一内容行（含无思考腿 1:1 形）', () => {
    const { streaming, closed } = liveCloseCorpus(thinking, corpus);
    const view = new TranscriptView();
    const grid = new CellGrid(60, 12);
    view.sync({ blocks: [headerBlock(), ...streaming], offset: 0 });
    view.render(grid, region);
    const before = landOnTextRow(view, grid, region, 30);
    expect(view.follow).toBe(false);
    expect(view.anchor?.blockKey).toBe('streaming:1');
    expect(before[0]).toContain('闭槽语料-');
    // compact 态思考腿仅标签单行——视口在正文腿中段时标签不在屏内
    expect(before.join('\n')).not.toContain('思考首段');

    view.sync({ blocks: [headerBlock(), ...closed], offset: 0 });
    view.render(grid, region);
    expect(view.follow).toBe(false);
    expect(dumpRows(grid, region)).toEqual(before);
    expect(view.anchor?.blockKey).toBe(identityOfBlock(closed[1]!));

    // 无思考腿的槽：闭槽 1:1 换 markdown 块，阅读位同样原位
    const plain = liveCloseCorpus('', corpus);
    expect(plain.closed.map((b) => b.kind)).toEqual(['markdown']);
    const view2 = new TranscriptView();
    const grid2 = new CellGrid(60, 12);
    view2.sync({ blocks: [headerBlock(), ...plain.streaming], offset: 0 });
    view2.render(grid2, region);
    const beforePlain = landOnTextRow(view2, grid2, region, 30);
    view2.sync({ blocks: [headerBlock(), ...plain.closed], offset: 0 });
    view2.render(grid2, region);
    expect(dumpRows(grid2, region)).toEqual(beforePlain);
    expect(view2.anchor?.blockKey).toBe(identityOfBlock(plain.closed[0]!));
  });

  // 二轮终审说明 5（断言缺口补锁）：须修 1 两把锁锚在腿中段——腿间交界行与越界钳未被锁
  it('须修 1 交界补锁：锚恰在思考腿与正文腿的交界垫行——闭槽后落 markdown 块前垫行（行偏移恰等 thinking 块高）', () => {
    const { streaming, closed } = liveCloseCorpus(thinking, corpus);
    const view = new TranscriptView({ presentation: 'detailed' });
    const grid = new CellGrid(60, 12);
    view.sync({ blocks: [headerBlock(), ...streaming], offset: 0 });
    // 先落到正文腿首行，再上滚一行——视口首行即腿间交界垫行（空行），次行仍是正文腿首行
    scrollUpUntilTopRowContains(view, grid, region, '闭槽语料-01-段标记');
    view.scrollBy(-1);
    view.render(grid, region);
    const before = dumpRows(grid, region);
    expect(view.follow).toBe(false);
    expect(before[0]).toBe('');
    expect(before[1]).toContain('闭槽语料-01-段标记');

    view.sync({ blocks: [headerBlock(), ...closed], offset: 0 });
    view.render(grid, region);
    expect(dumpRows(grid, region)).toEqual(before);
    // 行偏移恰等 thinking 块高（头垫 + 思考腿）——推进到 markdown 块、落其前垫行 0
    expect(view.anchor?.blockKey).toBe(identityOfBlock(closed[1]!));
    expect(view.anchor?.lineInBlock).toBe(0);
  });

  it('须修 1 越界补锁：锚行超出替换块总行——钳到末块末行（不抛、不越界）', () => {
    const { closed } = liveCloseCorpus(thinking, corpus);
    const view = new TranscriptView({ presentation: 'detailed' });
    view.sync({ blocks: [headerBlock(), ...closed], offset: 0 });
    const probe = view as unknown as {
      remapLiveSlotAnchor(
        anchor: {
          blockKey: string;
          lineInBlock: number;
          fallback: { kind: 'base'; absoluteIndex: number };
          leadingGap: boolean;
          liveSlot: boolean;
        },
        fromIndex: number,
        width: number,
      ): { index: number; lineInBlock: number };
      entryLineCount(index: number, width: number): number;
    };
    const position = probe.remapLiveSlotAnchor(
      {
        blockKey: 'streaming:1',
        lineInBlock: 1_000_000,
        fallback: { kind: 'base', absoluteIndex: 1 },
        leadingGap: true,
        liveSlot: true,
      },
      1, // 回退下标 = 替换首块（头卡在 0 位）
      60,
    );
    expect(position.index).toBe(closed.length); // 末块
    expect(position.lineInBlock).toBe(probe.entryLineCount(closed.length, 60) - 1);
  });

  /* ---- B6 首轮冷读清偿 F1（尾随单元 × 活槽闭槽——阅读位重映射回退位口径改基底下标记帐） ---- */

  /** 尾随瞬时行单元（owned 瞬时行缓冲形——每行一单元、无前垫） */
  function transientCell(id: string, text: string): RenderedBlockCell {
    return new RenderedBlockCell({ id, lines: [{ plain: text, runs: [] }], leadingGap: false });
  }

  // 修前红（冷读乙路 F1）：尾随单元有活槽时插在槽之前——锚定时的逻辑位含尾随数；闭槽后尾随单元移到
  // durable 末，旧逻辑回退位落到尾随单元上 → 重映射自尾随起算 → 越界钳末尾 → 判「余行不足一屏而
  // 全量超一屏」→ 复随（follow 翻 true、阅读位丢失）。修后回退位以基底下标记帐、解析时经现时
  // trailingInsertAt() 折算——落回替换首块、按行偏移重映射原位
  it.each(['detailed', 'compact'] as const)(
    'F1（%s）：尾随单元在场 + 活槽闭槽——阅读位原位（follow 仍离底）',
    (presentation) => {
      const { streaming, closed } = liveCloseCorpus(thinking, corpus);
      const trailing = [transientCell('transient:1', '瞬时-甲'), transientCell('transient:2', '瞬时-乙')];
      const view = new TranscriptView({ presentation });
      const grid = new CellGrid(60, 12);
      view.sync({ blocks: [headerBlock(), ...streaming], offset: 0 }, { trailingCells: trailing });
      view.render(grid, region);
      expect(view.follow).toBe(true);
      // 上滚入活槽正文腿中段——锚落活槽（逻辑位 = 头卡 + 尾随 2 + 槽）
      const before = landOnTextRow(view, grid, region, 30);
      expect(view.follow).toBe(false);
      expect(view.anchor?.blockKey).toBe('streaming:1');
      expect(before[0]).toContain('闭槽语料-');
      // 闭槽（同一实例 sync 拆块后的快照——尾随随 sync 整体接管、移到 durable 末）：阅读位原位
      view.sync({ blocks: [headerBlock(), ...closed], offset: 0 }, { trailingCells: trailing });
      view.render(grid, region);
      expect(view.follow).toBe(false); // 修前红：回退位落尾随单元 → 越界钳末尾 → 复随
      expect(dumpRows(grid, region)).toEqual(before);
      expect(view.anchor?.blockKey).toBe(identityOfBlock(closed[1]!)); // markdown 块（正文腿所在替换块）
      // 继续上滚仍可用（锚有效——非钳末态的假离底）
      expect(view.scrollBy(-1)).toBe(true);
      expect(view.follow).toBe(false);
    },
  );

  it('须修 2（§9.1 resize 全量重排）：同实例 40→80→40——新宽全 miss、回到旧宽旧条目回命中、锚重解析不抛、follow 态保持', () => {
    // 长文本块在 40 宽折行、80 宽单行（两宽行集确有差异）；短文本块两宽均为「前垫 + 1 行 bullet」
    // （块行数跨宽稳定——锚阶段锚块内行不因折行漂移，属本批挂账外的固有漂移面）
    const blocks: TranscriptBlock[] = [
      headerBlock(),
      mdBlock('这是一段足够长的重排折行语料，用来在四十列下折成多行而在八十列下保持单行'),
      ...Array.from({ length: 9 }, (_, i) => mdBlock(`重排段落-${i + 1}`)),
    ];
    const view = new TranscriptView();
    const regionWide: Region = { row: 0, col: 0, width: 40, height: 40 };
    const regionWide80: Region = { row: 0, col: 0, width: 80, height: 40 };
    const grid40 = new CellGrid(40, 40);
    const grid80 = new CellGrid(80, 40);

    // follow 态（高 40——全量块均入视口）：40 首帧 → 同宽二次全命中（取每帧查询次数作参照）
    view.sync({ blocks, offset: 0, themeRevision: 1 });
    view.render(grid40, regionWide);
    const rows40 = dumpRows(grid40);
    const s0 = { ...view.cacheStats };
    view.render(grid40, regionWide);
    const s1 = { ...view.cacheStats };
    const lookupsPerRender = s1.hits - s0.hits;
    expect(lookupsPerRender).toBeGreaterThan(0);
    expect(s1.misses).toBe(s0.misses);
    expect(s1.entries).toBe(blocks.length);

    // 80：新宽全 miss——每个被触及的块首触必未命中（新条目数 = 新未命中数 = 全部块；旧宽条目零复用）
    view.render(grid80, regionWide80);
    const s2 = { ...view.cacheStats };
    const newEntries = s2.entries - s1.entries;
    expect(newEntries).toBe(blocks.length);
    expect(s2.misses - s1.misses).toBe(newEntries);
    expect(view.follow).toBe(true);
    const rows80 = dumpRows(grid80);
    expect(rows80.join('\n')).toContain('重排段落-9'); // follow 态贴尾 / 不足一屏钉顶——末块在屏内
    expect(rows80).not.toEqual(rows40); // 新宽确为新行集（折行差异可见）

    // 回 40：旧条目回命中（零未命中、每帧查询全部命中）且整屏行文与首帧逐行一致
    view.render(grid40, regionWide);
    const s3 = { ...view.cacheStats };
    expect(s3.misses).toBe(s2.misses);
    expect(s3.hits - s2.hits).toBe(lookupsPerRender);
    expect(view.follow).toBe(true);
    expect(dumpRows(grid40)).toEqual(rows40);

    // 离底锚（高 8——尾部短文本块窗）：resize 往返重解析不抛、锚与阅读行文原位
    const region40: Region = { row: 0, col: 0, width: 40, height: 8 };
    const region80: Region = { row: 0, col: 0, width: 80, height: 8 };
    view.render(grid40, region40);
    expect(view.follow).toBe(true);
    expect(view.scrollBy(-4)).toBe(true);
    expect(view.follow).toBe(false);
    view.render(grid40, region40);
    const anchorRows40 = dumpRows(grid40, region40);
    const anchor40 = view.anchor;
    expect(anchor40).not.toBeNull();
    expect(() => view.render(grid80, region80)).not.toThrow();
    expect(view.follow).toBe(false);
    expect(view.anchor).toEqual(anchor40);
    expect(() => view.render(grid40, region40)).not.toThrow();
    expect(view.follow).toBe(false);
    expect(dumpRows(grid40, region40)).toEqual(anchorRows40);
  });

  it('顺手清净 4：同 epoch 换主题（themeRevision 递增 / 仅换主题引用）重置 detailed 思考增量账，思考体改按新主题重排', () => {
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update('回复正文段落');
    const staleThinkingDoc = new StreamingMarkdown(DEFAULT_THEME);
    const thinkingWithCode = '思考含 `代码` 与 **粗体**';
    // 新主题探针：记录被读取的主题键（行内码着色读 codeInline——只有按新主题重排思考体才会读到）
    const probeTheme = (): { theme: ReturnType<typeof resolveTheme>; readKeys: Set<string> } => {
      const readKeys = new Set<string>();
      const theme = new Proxy(resolveTheme(LIGHT_PALETTE, 'truecolor'), {
        get(target, prop) {
          if (typeof prop === 'string') readKeys.add(prop);
          return Reflect.get(target, prop);
        },
      });
      return { theme, readKeys };
    };
    const second = probeTheme();

    const view = new TranscriptView({ presentation: 'detailed' });
    const grid = new CellGrid(60, 12);
    view.sync({
      blocks: [streamingBlock(doc, '回复正文段落', { thinking: thinkingWithCode, thinkingDoc: staleThinkingDoc })],
      offset: 0,
      themeRevision: 1,
    });
    view.render(grid, region);
    expect(dumpRows(grid, region).join('\n')).toContain('代码');

    // 同 epoch、同思考全文、换主题 + 递增修订号：增量账不得沿用旧主题 doc
    view.sync({
      blocks: [
        streamingBlock(doc, '回复正文段落', {
          thinking: thinkingWithCode,
          thinkingDoc: staleThinkingDoc,
          theme: second.theme,
        }),
      ],
      offset: 0,
      themeRevision: 2,
    });
    view.render(grid, region);
    expect(dumpRows(grid, region).join('\n')).toContain('代码');
    expect(second.readKeys.has('codeInline')).toBe(true);

    // 同 epoch、修订号不变、仅槽对象换主题引用：增量账同样按主题引用判失配重建
    const third = probeTheme();
    view.sync({
      blocks: [
        streamingBlock(doc, '回复正文段落', {
          thinking: thinkingWithCode,
          thinkingDoc: staleThinkingDoc,
          theme: third.theme,
        }),
      ],
      offset: 0,
      themeRevision: 2,
    });
    view.render(grid, region);
    expect(dumpRows(grid, region).join('\n')).toContain('代码');
    expect(third.readKeys.has('codeInline')).toBe(true);
  });

  it('顺手清净 11：cells 源活槽不入 durable 缓存——BlockCell 直包 streaming 槽多帧增长，行数随帧增长不陈旧', () => {
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    const frames = ['第一帧正文', '第一帧正文\n\n第二帧新增段落', '第一帧正文\n\n第二帧新增段落\n\n第三帧新增段落'];
    const view = new TranscriptView();
    const grid = new CellGrid(60, 12);
    const heights: number[] = [];
    for (const text of frames) {
      doc.update(text);
      // 同 epoch → 块身份恒 streaming:1：修前同键命中旧帧行集（陈旧）
      view.syncCells([new BlockCell(streamingBlock(doc, text))]);
      view.render(grid, region);
      heights.push(dumpRows(grid, region).filter((r) => r !== '').length);
    }
    expect(heights[1]!).toBeGreaterThan(heights[0]!);
    expect(heights[2]!).toBeGreaterThan(heights[1]!);
    expect(dumpRows(grid, region).join('\n')).toContain('第三帧新增段落');
    expect(view.cacheStats.entries).toBe(0);
    expect(view.cacheStats.hits).toBe(0);
  });

  it('顺手清净 15：全量内容 ≤ 视口高时归顶——矮视口离底中段锚，视口拉高到容得下全量后首行即全量首行（锚保留、收回即原位）', () => {
    const blocks: TranscriptBlock[] = [
      headerBlock(),
      ...Array.from({ length: 5 }, (_, i) => mdBlock(`全量可见段落-${i + 1}`)),
    ];
    const regionShort: Region = { row: 0, col: 0, width: 60, height: 4 };
    const regionTall: Region = { row: 0, col: 0, width: 60, height: 30 };
    const view = new TranscriptView();
    const grid = new CellGrid(60, 30);

    // 矮视口：离底、锚在中段（头卡被遮在视口上方）
    view.sync({ blocks, offset: 0 });
    view.render(grid, regionShort);
    expect(view.scrollBy(-3)).toBe(true);
    view.render(grid, regionShort);
    const shortRows = dumpRows(grid, regionShort);
    expect(view.follow).toBe(false);
    expect(view.anchor).not.toBeNull();
    expect(shortRows.join('\n')).not.toContain('0.1.1');
    expect(shortRows.some((r) => r.includes('全量可见段落-'))).toBe(true);

    // 视口拉高到容得下全量：归顶——与 follow 态同视口的整屏行文逐行一致（首行即全量首行）
    view.render(grid, regionTall);
    const tallRows = dumpRows(grid, regionTall);
    const reference = new TranscriptView();
    const referenceGrid = new CellGrid(60, 30);
    reference.sync({ blocks, offset: 0 });
    reference.render(referenceGrid, regionTall);
    expect(tallRows).toEqual(dumpRows(referenceGrid, regionTall));
    expect(tallRows.join('\n')).toContain('0.1.1');

    // 锚保留（非复随）：视口收回矮高即回到原阅读位
    expect(view.follow).toBe(false);
    expect(view.anchor).not.toBeNull();
    view.render(grid, regionShort);
    expect(dumpRows(grid, regionShort)).toEqual(shortRows);
  });
});

describe('TranscriptView.topOccupiedRows（owned 空态引导让位读面）', () => {
  /** 渲染到足够高的网格，取「末个非空行下标 + 1」= 内容实际铺到的行数 */
  function renderedFootprint(view: TranscriptView, width: number): number {
    const grid = new CellGrid(width, 400);
    view.render(grid, { row: 0, col: 0, width, height: 400 });
    let last = -1;
    dumpRows(grid).forEach((line, i) => {
      if (line.trim() !== '') last = i;
    });
    return last + 1;
  }

  function tipCell(text: string): RenderedBlockCell {
    return new RenderedBlockCell({ id: 'tip', lines: [{ plain: text, runs: [] }] });
  }

  it('空内容返 0；宽或上限非正、非数值返 0，且不产生任何布局（非正与 render 同律，非数值更严）', () => {
    const view = new TranscriptView();
    expect(view.topOccupiedRows(40, 100)).toBe(0);
    view.sync({ blocks: [headerBlock(), userBlock('甲')], offset: 0 });
    expect(view.topOccupiedRows(40, 0)).toBe(0);
    expect(view.topOccupiedRows(40, -3)).toBe(0);
    expect(view.topOccupiedRows(0, 10)).toBe(0);
    expect(view.topOccupiedRows(-4, 10)).toBe(0);
    expect(view.topOccupiedRows(40, Number.NaN)).toBe(0);
    expect(view.topOccupiedRows(Number.NaN, 10)).toBe(0);
    expect(view.cacheStats.entries).toBe(0); // 非法几何零布局、不入缓存
  });

  it('入参取整与 render 的布局缓存键同口径：浮点宽不产生错键未命中', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [headerBlock()], offset: 0 });
    expect(view.topOccupiedRows(40.9, 10.7)).toBe(4);
    expect(view.cacheStats.misses).toBe(1);
    const grid = new CellGrid(40, 10);
    view.render(grid, { row: 0, col: 0, width: 40, height: 10 });
    expect(view.cacheStats.hits).toBeGreaterThanOrEqual(1); // 头卡与上面的占行计数同键命中（render 内对同一块可多次读取）
    expect(view.cacheStats.misses).toBe(1); // 没有新的未命中——浮点宽没有造成错键
  });

  it('上限取整有锁：小数上限按整数截断，不会让早退多碰一个块', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [headerBlock(), userBlock('甲')], offset: 0 });
    expect(view.topOccupiedRows(40, 4.9)).toBe(4); // 上限取整为 4——头卡恰占 4 行即止
    expect(view.cacheStats.entries).toBe(1); // 用户块未被布局（上限不取整会继续累加到用户块）
  });

  it('累计达上限即止并返回上限：上限之外的块不被布局（早退有锁）', () => {
    const view = new TranscriptView();
    view.sync({ blocks: [headerBlock(), userBlock('甲'), userBlock('乙'), userBlock('丙')], offset: 0 });
    expect(view.topOccupiedRows(40, 4)).toBe(4);
    expect(view.cacheStats.entries).toBe(1); // 只布局了头卡——三个用户块未被触及
    expect(view.topOccupiedRows(40, 1000)).toBe(16); // 头卡 4 行 + 三个用户块各 4 行（含前导空行）
    expect(view.cacheStats.entries).toBe(4);
  });

  it('活槽走零渲染计数：行集不物化、不入缓存，内容远超上限时返回恰为上限', () => {
    const paragraphs = Array.from({ length: 1800 }, (_, i) => `活槽流式第 ${i + 1} 段内容 payload-line-${i + 1}`).join(
      '\n\n',
    );
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update(paragraphs);
    let rowsForCalls = 0;
    const originalRowsFor = doc.rowsFor.bind(doc);
    doc.rowsFor = (w: number): StyledGrapheme[][] => {
      rowsForCalls++;
      return originalRowsFor(w);
    };
    const view = new TranscriptView();
    view.sync({ blocks: [headerBlock(), streamingBlock(doc, paragraphs)], offset: 0 });
    expect(view.topOccupiedRows(40, 12)).toBe(12);
    expect(rowsForCalls).toBe(0); // 只计数、未物化任何行集
    expect(view.cacheStats.entries).toBe(1); // 仅头卡入缓存——活槽不入账
  });

  it('占行数与实际渲染铺到的行数一致：compact / detailed 两态与尾随单元同口径', () => {
    const view = new TranscriptView();
    view.sync(
      { blocks: [headerBlock(), thinkingBlock('思考'.repeat(80), false), userBlock('甲')], offset: 0 },
      { trailingCells: [tipCell('提示：已保存')] },
    );
    const compact = view.topOccupiedRows(40, 400);
    expect(compact).toBe(renderedFootprint(view, 40));
    view.setPresentation('detailed');
    const detailed = view.topOccupiedRows(40, 400);
    expect(detailed).toBeGreaterThan(compact); // 折叠思考在 detailed 态强制展开
    expect(detailed).toBe(renderedFootprint(view, 40));
  });
});

describe('流式节拍律批②（B4 owned 平滑跟底与挂起期不越队展开）', () => {
  it('底随态随轨道 B 逐拍增量逐行贴底增长；离底态锁锚不被后续拍新增行强拉回底', () => {
    const view = new TranscriptView();
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    const grid = new CellGrid(40, 8);
    const rect = { row: 0, col: 0, width: 40, height: 8 };
    const visibleLines = (): string[] => {
      view.render(grid, rect);
      return dumpRows(grid, rect);
    };

    // 1. 底随态逐拍喂入 1..15 行，每拍视口底行平滑推进到当前最新行
    let text = '';
    for (let i = 1; i <= 15; i++) {
      text += `拍行-${String(i).padStart(2, '0')}\n`;
      doc.update(text);
      view.sync({ blocks: [streamingBlock(doc, text)], offset: 0 });
      const rows = visibleLines();
      expect(rows.some((r) => r.includes(`拍行-${String(i).padStart(2, '0')}`))).toBe(true);
    }
    expect(view.interaction).toBeNull(); // 仍处底随态

    // 2. 上翻离底：锁定当前可见锚位
    expect(
      view.handleScrollKey({
        kind: 'key',
        key: 'pageup',
        phase: 'press',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      }),
    ).toBe(true);
    expect(view.interaction?.kind).toBe('scrolled');
    const anchored = visibleLines();

    // 3. 后续 5 拍继续喂入新行：离底态绝不被强拉回底，视口内容保持原位
    for (let i = 16; i <= 20; i++) {
      text += `拍行-${String(i).padStart(2, '0')}\n`;
      doc.update(text);
      view.sync({ blocks: [streamingBlock(doc, text)], offset: 0 });
      expect(view.interaction?.kind).toBe('scrolled');
      expect(visibleLines()).toEqual(anchored);
    }

    // 4. 流式期按 End 回到底部：恢复底随（interaction === null）且后续拍新放行行继续贴底可见
    expect(
      view.handleScrollKey({
        kind: 'key',
        key: 'end',
        phase: 'press',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      }),
    ).toBe(true);
    expect(view.interaction).toBeNull();
    expect(visibleLines().some((r) => r.includes('拍行-20'))).toBe(true);
    for (let i = 21; i <= 25; i++) {
      text += `拍行-${String(i).padStart(2, '0')}\n`;
      doc.update(text);
      view.sync({ blocks: [streamingBlock(doc, text)], offset: 0 });
      expect(view.interaction).toBeNull();
      expect(visibleLines().some((r) => r.includes(`拍行-${String(i).padStart(2, '0')}`))).toBe(true);
    }

    // 5. 再次 PageUp 离底后经 PageDown 翻回最底同样恢复底随并续跟新拍
    expect(
      view.handleScrollKey({
        kind: 'key',
        key: 'pageup',
        phase: 'press',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      }),
    ).toBe(true);
    expect(view.interaction?.kind).toBe('scrolled');
    expect(
      view.handleScrollKey({
        kind: 'key',
        key: 'pagedown',
        phase: 'press',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      }),
    ).toBe(true);
    expect(view.interaction).toBeNull();
    text += '拍行-26\n';
    doc.update(text);
    view.sync({ blocks: [streamingBlock(doc, text)], offset: 0 });
    expect(view.interaction).toBeNull();
    expect(visibleLines().some((r) => r.includes('拍行-26'))).toBe(true);
  });

  it('detailed 态下挂起思考未入 slot.thinking（空串）时不提前展开思考体，轮到入账后才展开', () => {
    const view = new TranscriptView();
    view.setPresentation('detailed');
    const doc = new StreamingMarkdown(DEFAULT_THEME, 2);
    doc.update('在途正文\n');
    const slotEmptyThink = streamingBlock(doc, '在途正文\n');
    view.sync({ blocks: [slotEmptyThink], offset: 0 });
    const rowsWithoutThink = view.topOccupiedRows(40, 100);

    // 轮到显现后 slot.thinking 才入账，detailed 态此时展开渲染
    const slotWithThink: Extract<TranscriptBlock, { kind: 'streaming' }> = {
      ...slotEmptyThink,
      thinking: '第一行思考\n第二行思考\n第三行思考',
    };
    view.sync({ blocks: [slotWithThink], offset: 0 });
    expect(view.topOccupiedRows(40, 100)).toBeGreaterThan(rowsWithoutThink);
  });
});
