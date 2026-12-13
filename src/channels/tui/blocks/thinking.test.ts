/**
 * 思考块渲染测试（批 10i R1——纯函数直锁；V-2 笔2 注④翻形）。
 *
 * 覆盖：折叠单行标签形（dim+斜体 + thinkingText 色——R-4 增补位）、三档
 * 标签文案（流式 `思考中` / 定稿 `思考 · 4s` / repaint 无钟账 `思考`——
 * 计量人读律：字符数计量退役）+ 内容首行预览三档嵌位与缺席退化
 * （件 C——2026-10-16 用户三反馈：「已思考」行可知所思）、展开档 =
 * 标签行 + 改妆体行（全游程 fg=thinkingText + italic + dim、bold 保留）、
 * 空文零行、槽/定稿同函数两渲染同行集（换装跳行不漂移的定位前提）。
 */
import { describe, expect, it } from 'vitest';
import { stringWidth } from '../../engine/index.js';
import { DEFAULT_THEME } from '../theme/index.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import {
  renderThinkingStyledLines,
  thinkingLabelText,
  thinkingPreviewFor,
  thinkingPreviewSource,
  thinkingPreviewText,
  type ThinkingView,
} from './thinking.js';

const view = (text: string, expanded: boolean, phase: ThinkingView['phase'], durationMs?: number): ThinkingView => ({
  text,
  expanded,
  phase,
  durationMs,
  theme: DEFAULT_THEME,
  toggleHint: 'ctrl+t',
});

describe('思考块渲染两档', () => {
  it('折叠档 = 单行标签（整行 dim+斜体 + thinkingText 色、含键名提示与内容首行预览——件 C 修前红：标签无预览段）', () => {
    const lines = renderThinkingStyledLines(view('先想了个开头', false, 'settled', 4000), 60);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.plain).toBe(`思考 · 4s · 先想了个开头（ctrl+t 展开）`);
    expect(lines[0]!.runs).toEqual([
      // R-4 dim 增补位（codex dim+italic 同构——斜体与 thinkingText 键维持）
      { start: 0, end: lines[0]!.plain.length, style: { fg: DEFAULT_THEME.thinkingText, italic: true, dim: true } },
    ]);
  });

  it('展开档 = 标签（收起提示）+ 体行改妆（全游程 dim+italic+thinkingText、bold 保留）', () => {
    const lines = renderThinkingStyledLines(view('# 标\n\n正文', true, 'settled', 4000), 60);
    expect(lines.length).toBeGreaterThan(2); // 标签 + 标题 + 空行 + 正文
    expect(lines[0]!.plain).toContain('收起');
    const body = lines.slice(1);
    for (const line of body) {
      for (const run of line.runs) {
        expect(run.style.italic).toBe(true); // 改妆位全量
        expect(run.style.dim).toBe(true); // R-4 增补位同入改妆（spread 承载）
        expect(run.style.fg).toBe(DEFAULT_THEME.thinkingText);
      }
    }
    // markdown 语义保留：标题行 bold 位仍在（层级不因单色面全平）
    const heading = body.find((l) => l.plain.includes('标'));
    expect(heading?.runs.some((r) => r.style.bold === true)).toBe(true);
  });

  it('混排行整面改妆——行内样式段两侧裸文本间隙同入思考妆（挖掘 34 轮；修前红：间隙零游程走 SGR_RESET 默认前景/正体/非 dim，与同块体行割裂——违「整面改妆」契约与 R-4 同构条款）', () => {
    const lines = renderThinkingStyledLines(view('前文 **重点** 后文', true, 'settled', 4000), 60);
    const body = lines.slice(1).filter((l) => l.plain.includes('前文'));
    expect(body).toHaveLength(1);
    const line = body[0]!;
    // 覆盖并集 = [0, plain.length)——修前红：仅 bold 段有游程，两侧裸文本间隙 uncovered
    const covered = new Set<number>();
    for (const run of line.runs) {
      expect(run.style.italic).toBe(true); // 既有游程改妆位不变
      expect(run.style.dim).toBe(true);
      expect(run.style.fg).toBe(DEFAULT_THEME.thinkingText);
      for (let i = run.start; i < run.end; i++) covered.add(i);
    }
    for (let i = 0; i < line.plain.length; i++) {
      expect(covered.has(i)).toBe(true);
    }
    // markdown 语义保留：**重点** 段 bold 位仍在
    expect(line.runs.some((r) => r.style.bold === true)).toBe(true);
  });

  it('空文零行（守卫位）', () => {
    expect(renderThinkingStyledLines(view('', false, 'settled', 4000), 60)).toEqual([]);
  });

  it('标签三档单源（thinkingLabelText——V-2 笔2 注④计量人读律：字符计数退役）', () => {
    // 两参调用（columns 缺席）= 件 C 预览缺席退化形锁——词面逐字零回归：
    // 流式档：进行中省略形（无计量——字数不再逐帧变；省略号随预览缺席归位）
    expect(thinkingLabelText(view('正在想', false, 'streaming'), '展开')).toBe('思考中…（ctrl+t 展开）');
    // 定稿档：本地钟时长（整秒档单源 formatElapsedCompact——与 run 级耗时同源）
    expect(thinkingLabelText(view('想完了', false, 'settled', 4000), '展开')).toBe('思考 · 4s（ctrl+t 展开）');
    expect(thinkingLabelText(view('想完了', true, 'settled', 72_000), '收起')).toBe('思考 · 1m 12s（ctrl+t 收起）');
    // repaint/历史形：无钟账诚实缺席（`思考（键名 动作）`——不虚构时长）
    expect(thinkingLabelText(view('想完了', false, 'settled'), '展开')).toBe('思考（ctrl+t 展开）');
    expect(thinkingLabelText(view('想完了', true, 'settled'), '收起')).toContain('收起');
  });

  it('标签三档内容预览（件 C——columns 在场嵌首行预览；流式去原省略号与截断省略号语义撞）', () => {
    // 流式档：`思考中 · {preview}`（原尾省略号退役——预览截断自有省略号）
    expect(thinkingLabelText(view('先想了个开头', false, 'streaming'), '展开', 60)).toBe(
      '思考中 · 先想了个开头（ctrl+t 展开）',
    );
    // 定稿档：时长与预览并陈
    expect(thinkingLabelText(view('先想了个开头', false, 'settled', 4000), '展开', 60)).toBe(
      '思考 · 4s · 先想了个开头（ctrl+t 展开）',
    );
    expect(thinkingLabelText(view('先想了个开头', true, 'settled', 72_000), '收起', 60)).toBe(
      '思考 · 1m 12s · 先想了个开头（ctrl+t 收起）',
    );
    // repaint/历史档：无钟账形也嵌预览（时长缺席不虚构、内容不缺席）
    expect(thinkingLabelText(view('先想了个开头', false, 'settled'), '展开', 60)).toBe(
      '思考 · 先想了个开头（ctrl+t 展开）',
    );
    // 流式逐帧生长：预览随末快照更新（标签恒单行——行数账零动）
    expect(thinkingLabelText(view('先想', false, 'streaming'), '展开', 60)).toBe('思考中 · 先想（ctrl+t 展开）');
    expect(thinkingLabelText(view('先想了个开头', false, 'streaming'), '展开', 60)).toBe(
      '思考中 · 先想了个开头（ctrl+t 展开）',
    );
  });

  it('窄宽退化（件 C——预算 ≤0 预览缺席，词面逐字回退现三档形）', () => {
    // 定稿档非预览段宽 24（60 列预算 33 → 预览在场；24 列预算 -3 → 缺席）
    expect(thinkingLabelText(view('先想了个开头', false, 'settled', 4000), '展开', 24)).toBe(
      '思考 · 4s（ctrl+t 展开）',
    );
    // 流式档退化：原尾省略号归位（预览缺席零回归）
    expect(thinkingLabelText(view('先想了个开头', false, 'streaming'), '展开', 10)).toBe('思考中…（ctrl+t 展开）');
    // 空文/纯空白：预览缺席（renderThinkingStyledLines 空文另走零行守卫——此锁
    // 防御直呼面空文词面）
    expect(thinkingLabelText(view('', false, 'settled', 4000), '展开', 60)).toBe('思考 · 4s（ctrl+t 展开）');
    expect(thinkingLabelText(view('   \n  \n', false, 'settled', 4000), '展开', 60)).toBe('思考 · 4s（ctrl+t 展开）');
  });
});

describe('槽/定稿同函数两渲染', () => {
  it('同文同宽同档 → 同行集（streaming 增量 doc ≡ MarkdownDoc 定稿——换装跳行前提）', () => {
    const text = '# 想法\n\n先这样，再那样。';
    const streamingDoc = new StreamingMarkdown();
    streamingDoc.update(text);
    const slotLines = renderThinkingStyledLines(view(text, true, 'settled', 4000), 40, streamingDoc);
    const finalLines = renderThinkingStyledLines(
      view(text, true, 'settled', 4000),
      40,
      MarkdownDoc.of(text, DEFAULT_THEME),
    );
    expect(slotLines).toEqual(finalLines);
  });

  it('档位不同行集不同（折叠 1 行、展开多行——toggle 改写后 repaint 可见差）', () => {
    const text = '一段较长的思考内容，展开必多行。';
    const collapsed = renderThinkingStyledLines(view(text, false, 'settled', 4000), 40);
    const expanded = renderThinkingStyledLines(view(text, true, 'settled', 4000), 40);
    expect(collapsed).toHaveLength(1);
    expect(expanded.length).toBeGreaterThan(1);
  });
});

describe('thinkingPreviewText 纯函数（件 C——预览取法单源，测试直锁）', () => {
  it('取法：首非空行 + 剥 markdown 记号 + 空白折叠单空格', () => {
    // 首非空行（跨行思考取首段——多思考块合并形首块首行；后文不进预览）
    expect(thinkingPreviewText('**先下结论**：就这样\n\n后文不进预览', 60)).toBe('先下结论：就这样');
    // 行首标题记号剥离（#+ 前缀 + 前导空白）
    expect(thinkingPreviewText('# 标题起手\n正文', 60)).toBe('标题起手');
    expect(thinkingPreviewText('###深标题', 60)).toBe('深标题');
    // 链接对剥离（呈现文不呈现址）
    expect(thinkingPreviewText('见 [文档页](https://a.com/x) 收尾', 60)).toBe('见 文档页 收尾');
    // 反引号对剥离（行内码）
    expect(thinkingPreviewText('`code` 行', 60)).toBe('code 行');
    // 首非空行判定跳过纯空白行；行内多空白折叠单空格 + 首尾 trim
    expect(thinkingPreviewText('  \n\n  首个非空行  中缝空白 ', 60)).toBe('首个非空行 中缝空白');
  });

  it('消毒（sanitizeDisplayText 单源——ESC 序列整段剥/C0 剥除）', () => {
    expect(thinkingPreviewText('先\x1b[31m想', 60)).toBe('先想'); // CSI 整段
    expect(thinkingPreviewText('先\x07想', 60)).toBe('先想'); // 纯 C0（BEL）
  });

  it('截断省略（ellipsize 显示宽整字截断）与 budget ≤0 返空', () => {
    expect(thinkingPreviewText('abcdefghij', 5)).toBe('abcd…');
    expect(thinkingPreviewText('一二三四五六七', 5)).toBe('一二…'); // CJK 整字不产半字
    expect(thinkingPreviewText('先想了个开头', 0)).toBe(''); // 0 预算 = 预览缺席
    expect(thinkingPreviewText('', 60)).toBe(''); // 空文
    expect(thinkingPreviewText('   \n  \n', 60)).toBe(''); // 纯空白 = 缺席
  });
});

describe('显式解绑后的标签（Wave 8 R152 ① / 07 篇 L253 落码注⑥——显示消费位认空键名）', () => {
  it('键名为空 → 提示段整段不出（修前「思考（ 展开）」空键名入文案）；缺席同形；键名在场照常出段', () => {
    const unbound = (phase: ThinkingView['phase'], durationMs?: number): ThinkingView => ({
      ...view('先想', false, phase, durationMs),
      toggleHint: '',
    });
    expect(thinkingLabelText(unbound('settled', 4000), '展开')).toBe('思考 · 4s');
    expect(thinkingLabelText(unbound('settled'), '收起')).toBe('思考');
    expect(thinkingLabelText(unbound('streaming'), '展开')).toBe('思考中…');
    // 预览嵌位（columns 在场）同不出空段——预览直接尾随态词
    expect(thinkingLabelText(unbound('settled', 4000), '展开', 60)).toBe('思考 · 4s · 先想');
    expect(renderThinkingStyledLines(unbound('settled', 4000), 60)[0]!.plain).toBe('思考 · 4s · 先想');
    // toggleHint 缺席（未注入）与空串同形——无册缺省回退（键名提示只认注入值）
    const absent: ThinkingView = {
      text: '先想',
      expanded: false,
      phase: 'settled',
      durationMs: 4000,
      theme: DEFAULT_THEME,
    };
    expect(thinkingLabelText(absent, '展开')).toBe('思考 · 4s');
    // 对照：键名在场照常出段
    expect(thinkingLabelText(view('先想了个开头', false, 'settled', 4000), '展开', 60)).toBe(
      '思考 · 4s · 先想了个开头（ctrl+t 展开）',
    );
  });
});

describe('thinkingPreviewSource 纯函数（流式节拍律批①折叠思考标签去抖剥序——07 篇 L212 ② / L220 ①）', () => {
  /** 逐帧序列（每帧 = 首行前缀到达后的全量快照）预览须恒等——闭合跑拆帧到达不左缩不右跳 */
  const expectStable = (frames: readonly string[], expected: string, label: string): void => {
    for (const frame of frames) expect(thinkingPreviewSource(frame), `${label}: |${frame}|`).toBe(expected);
  };

  it('粗体闭合跑拆帧：**标题 → **标题* → **标题** 逐帧恒「标题」（修前：**标题 → 残 ** / **标题* → 残 *）', () => {
    expectStable(['**标题', '**标题*', '**标题**'], '标题', '粗体');
    expect(thinkingPreviewSource('**标题** 后文')).toBe('标题 后文'); // 闭合对替换维持（内文取整、尾文照留）
  });

  it('粗斜体闭合跑拆帧：***标题* → ***标题** → ***标题*** 逐帧恒「标题」（修前：闭合帧被 ** 对误替换成 *标题* 反向右跳 2 列）', () => {
    expectStable(['***标题*', '***标题**', '***标题***'], '标题', '粗斜体');
    expect(thinkingPreviewSource('***分析中***')).toBe('分析中'); // 修前红：*分析中*
  });

  it('去行首空白 + 剥行首连续 # 标题记号（修前 /^#+\\s*/ 不吃前导空白——与「含前导空白」注释不符）', () => {
    expect(thinkingPreviewSource('  ### foo')).toBe('foo');
    expect(thinkingPreviewSource('\t## **标题**')).toBe('标题');
  });

  it('循环剥除嵌套未闭合标记（修前单趟固定序残留 **`foo / `**foo）', () => {
    expect(thinkingPreviewSource('**`foo')).toBe('foo');
    expect(thinkingPreviewSource('`**foo')).toBe('foo');
    expect(thinkingPreviewSource('`code` 后文')).toBe('code 后文'); // 闭合对维持
  });

  it('起手帧回退预览缺席形：* / ** / *** / **` / 纯 ` 皆返空串（防 1→0→1 翻转）', () => {
    for (const frame of ['*', '**', '***', '**`', '`', '``', '* ', '**   ']) {
      expect(thinkingPreviewSource(frame), `|${frame}|`).toBe('');
      expect(thinkingPreviewText(frame, 60), `|${frame}|`).toBe('');
    }
  });

  it('行首未闭合开跑存续期同步剥行尾较短 * 尾跑（内文含星形的拆帧中间态）', () => {
    expectStable(['**2*3=6', '**2*3=6*', '**2*3=6**'], '2*3=6', '内文星形');
    // 行尾 * 尾跑不短于开跑（真实闭合跑）由闭合对替换处理——不在此剥
    expect(thinkingPreviewSource('***a****')).toBe('a*'); // 四枚尾跑 ≥ 3：闭合 ***…*** 先替换、余 * 字面
  });

  it('单 * 与行中标记不碰（斜体 / 列表符维持字面——闭合对替换范围不变）', () => {
    expect(thinkingPreviewSource('*斜体*')).toBe('*斜体*');
    expect(thinkingPreviewSource('- 列表项 **粗** 后')).toBe('- 列表项 粗 后');
  });

  it('【冷读 r2 回归锁】CRLF 换行与尾随裸 CR 拆帧不阻断行尾 * 尾跑剥除（与 extractThinkingHead 口径一致）', () => {
    expectStable(['**标题\r\n正文', '**标题*\r\n正文', '**标题**\r\n正文'], '标题', 'CRLF 粗体拆帧');
    expectStable(['***标题*\r\n正文', '***标题**\r\n正文', '***标题***\r\n正文'], '标题', 'CRLF 粗斜体拆帧');
    expect(thinkingPreviewSource('**标题*\r')).toBe('标题');
    expect(thinkingPreviewText('**标题*\r\n正文', 60)).toBe('标题');
  });
});

describe('标签预览文去抖（thinkingPreviewText 同享去抖剥序——修前红：残 * / 反向右跳 / 起手帧先现后失踪）', () => {
  const previews = (frames: readonly string[]): string[] => frames.map((frame) => thinkingPreviewText(frame, 60));

  it('逐帧序列标签预览恒等（粗体 / 粗斜体闭合跑拆帧到达零变宽）', () => {
    expect(previews(['**标题', '**标题*', '**标题**'])).toEqual(['标题', '标题', '标题']);
    expect(previews(['***标题*', '***标题**', '***标题***'])).toEqual(['标题', '标题', '标题']);
    expect(previews(['**`foo', '**`foo`', '**`foo`x', '**`foo`x**'])).toEqual(['foo', 'foo', 'foox', 'foox']);
  });

  it('闭合粗斜体不被粗体对误替换、前导空白标题记号剥除、起手帧缺席形', () => {
    expect(thinkingPreviewText('***分析中***', 60)).toBe('分析中');
    expect(thinkingPreviewText('  ### foo', 60)).toBe('foo');
    expect(previews(['*', '**', '***', '***标'])).toEqual(['', '', '', '标']);
  });
});

describe('采样预览位（view.previewText——轨道 A 折叠思考标签覆盖采样；07 篇 L220 ① 义务 #1）', () => {
  const withPreviewText = (text: string, previewText?: string | null): ThinkingView => ({
    ...view(text, false, 'streaming'),
    ...(previewText !== undefined ? { previewText } : {}),
  });

  it('在场取采样值（窗内其他重绘读不到最新原文）；缺席 / null 按 text 现算（既有直构零改）；缺席形归省略号', () => {
    expect(thinkingLabelText(withPreviewText('原文已长出很多很多字', '分'), '展开', 80)).toBe(
      '思考中 · 分（ctrl+t 展开）',
    );
    expect(thinkingLabelText(withPreviewText('原文已长出很多很多字', null), '展开', 80)).toBe(
      '思考中 · 原文已长出很多很多字（ctrl+t 展开）',
    );
    expect(thinkingLabelText(withPreviewText('原文已长出很多很多字'), '展开', 80)).toBe(
      '思考中 · 原文已长出很多很多字（ctrl+t 展开）',
    );
    expect(thinkingLabelText(withPreviewText('*', ''), '展开', 80)).toBe('思考中…（ctrl+t 展开）'); // 采样缺席形
  });

  it('thinkingPreviewFor = 渲染同预算同算法的显示预览候选（首行占满预算后等值；定稿档前缀更宽预算更小）', () => {
    const growing = (n: number): string => 'a'.repeat(n);
    expect(thinkingPreviewFor(view(growing(5), false, 'streaming'), 40)).toBe('aaaaa');
    // 首行占满预算后继续增长——候选等值（零变更短路的前提）
    expect(thinkingPreviewFor(view(growing(200), false, 'streaming'), 40)).toBe(
      thinkingPreviewFor(view(growing(300), false, 'streaming'), 40),
    );
    expect(thinkingPreviewFor(view(growing(200), false, 'settled', 72_000), 40)!.length).toBeLessThan(
      thinkingPreviewFor(view(growing(200), false, 'streaming'), 40)!.length,
    );
    // 采样位写入候选后，标签行 === 直接按原文渲染的同行宽标签（同预算同算法）
    const sampled = thinkingPreviewFor(view(growing(200), false, 'streaming'), 40);
    expect(thinkingLabelText(withPreviewText(growing(300), sampled), '展开', 40)).toBe(
      thinkingLabelText(view(growing(200), false, 'streaming'), '展开', 40),
    );
    // 展开态头行同一函数——同一预览位统一生效
    expect(renderThinkingStyledLines({ ...withPreviewText('体文', '采样头'), expanded: true }, 40)[0]!.plain).toBe(
      '思考中 · 采样头（ctrl+t 收起）',
    );
  });

  it('【冷读 r1 回归锁】采样预览在前缀变宽后须按当前实得 budget 夹紧（绝不越列宽撑折成 2 行）', () => {
    const longText = '持续核对流式边界条件与交错思考钟戳状态机一致性分析说明';
    const cols = 40;
    // 先按较窄前缀（「思考中」6 列）在 40 列下采样出满预算预览
    const sampledNarrow = thinkingPreviewFor(view(longText, false, 'streaming'), cols);
    expect(sampledNarrow.length).toBeGreaterThan(0);

    // 随后同一列宽下以更宽前缀（定稿「思考 · 2m 5s」12 列）渲染但未重采
    const widerView: ThinkingView = {
      ...view(longText, false, 'settled', 125_000),
      previewText: sampledNarrow,
    };
    const label = thinkingLabelText(widerView, '展开', cols);
    expect(stringWidth(label)).toBeLessThanOrEqual(cols);
    expect(label).toContain('思考 · 2m 05s · ');
    expect(label).toContain('…（ctrl+t 展开）');
    // 采样值不超预算时原样返回、不添多余省略号
    const fitView: ThinkingView = {
      ...view(longText, false, 'settled', 125_000),
      previewText: '简短',
    };
    expect(thinkingLabelText(fitView, '展开', cols)).toBe('思考 · 2m 05s · 简短（ctrl+t 展开）');
  });
});
