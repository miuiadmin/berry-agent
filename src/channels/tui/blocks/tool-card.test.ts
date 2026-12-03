/**
 * 工具卡渲染测试（批 10i R4——纯函数直锁）。
 *
 * 覆盖：三态卡头（✓/✗/⏹ 语义色 + 名/简述 dim）、非内建工具卡头（TUI 对标
 * Codex 批 R17 之二：紧凑 JSON 简述 dim + `__` → `.` + 放不下折 `  └ ` 续行槽
 * + 内建名册对照锁）、折叠中段截断预览（整面 dim）/ 展开全量、exec 卡头
 * （R17 之三 + R28 三态：Codex compact 形 `•` + 标题 + 命令首行、多行 ` …`、
 * 折行帽 2、Generic 折叠控件判据）、exec 输出窗（R28 折叠形 + R17 之一：尾 3
 * 屏行 DIM / 省略行键取键位册 / 空输出形 / Exit code 行与分节标记不入预览 /
 * 展开正常亮度 + 折行游程平移 / 尾换行伪空行剥除 / ③ 状态行退役 / 生产装配
 * 让位形）、cardBodyOf 尾留帽与截断标记、edit diff 档（1 删 1 增词级红绿、
 * 孤立行整行红绿、meta dim、超宽截断游程钳制）、插件卡体（renderResult
 * 消费——2026-09-17 TUI 余量收官批③：命中/回落恒在（含 null 显式让位）/
 * 卡头恒宿主/tone 语义键着色/折叠预览与卡体帽同律/纯函数纪律/插件钩子优先律）、
 * 构造位消毒（B-render 批：tab 记宽 1 发射展开 2 空格——构造位先消毒再测宽
 * 截断）、卡体 ANSI 色彩保真（挖掘 49 轮件 B）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ansiColor, colorRgb, rgbChannels, stringWidth } from '../../engine/index.js';
import {
  contrastRatio,
  DARK_PALETTE,
  DEFAULT_THEME,
  LIGHT_PALETTE,
  overlayBoard,
  resolveTheme,
} from '../theme/index.js';
import { registerToolRenderer } from '../../renderers.js';
import { styledLineToAnsi, type StyledLine } from '../backend/ansi-rows.js';
import { renderBlockLines, type TranscriptBlock } from '../backend/transcript.js';
import { sanitizeLineText } from './tool-card.js';
import {
  CARD_BODY_HEAD_LINES,
  DIFF_TAB_WIDTH,
  CARD_BODY_LINE_MAX_CODEPOINTS,
  CARD_BODY_MAX_LINES,
  capLongLine,
  cardBodyOf,
  cardBodyStyledOf,
  DIFF_BODY_MAX_LINES,
  diffBodyOf,
  isBuiltinToolName,
  renderToolCardStyledLines,
  toolDisplayName,
  type ExploringGroupEntry,
  type ToolCardGroupData,
  type ToolCardView,
} from './tool-card.js';
import { toolFaceZh } from '../../../contracts/index.js';
import { ACTION_CATALOG } from '../keys/registry.js';

const card = (over: Partial<ToolCardView>): ToolCardView => ({
  name: 'read',
  brief: '(path)',
  status: 'success',
  body: ['行一', '行二', '行三'],
  diff: false,
  expanded: false,
  theme: DEFAULT_THEME,
  toggleHint: 'ctrl+o',
  ...over,
});

describe('工具卡三态卡头', () => {
  it('success 卡头：✓ 符号 success 色 + 名平前景（不 dim——界面美化役批②）+ 简述 dim', () => {
    const lines = renderToolCardStyledLines(card({}), 40);
    expect(lines[0]!.plain).toBe(' ✓ 读取文件(path)');
    expect(lines[0]!.runs).toEqual([
      // ✓ 符号段恒加 bold（⑤——终态符号族 ✓/✗ bold；⏹ 维持次文档不加）
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } },
      // 简述段 dim 起于名段之后（意图锚——美化役批②「名不被 dim 淹没」）：
      // ' ✓ ' 前缀 3 code units + '读取文件' 4 code units（CJK 显示宽 8 列但
      // UTF-16 长 4）→ start = 3+4 = 7；端点 = UTF-16 下标（ansi-rows.ts 定
      // 语义），名段变化由 plain 断言承载
      { start: 7, end: 13, style: { dim: true } },
    ]);
  });

  it('error 卡头分档：✗ error 色；aborted 通用卡走 R118 Interrupted 形（⏹ 退役）', () => {
    const err = renderToolCardStyledLines(card({ status: 'error' }), 40)[0]!;
    expect(err.plain).toContain('✗');
    expect(err.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error } });
    const aborted = renderToolCardStyledLines(card({ status: 'aborted' }), 40)[0]!;
    expect(aborted.plain).toBe('• 已中断 读取文件(path)'); // `•` red bold + 标题「已中断」+ 名与简述
    expect(aborted.runs[0]).toEqual({ start: 0, end: 5, style: { fg: DEFAULT_THEME.error, bold: true } });
    expect(aborted.plain).not.toContain('⏹');
  });

  it('内建工具族名用户面中文化（07 §4.1 V-0 注⑤——裸签名 agent/write 禁）：映射词渲染位转写', () => {
    // 修前红锚：产出「 ✓ agent(…)」裸签名——呈现层转写（数据面保原始名：
    // exec 判断 card.name==='bash' 与插件腿查表 lookupToolRenderer 均依赖原名）
    const agent = renderToolCardStyledLines(card({ name: 'agent', brief: '(任务=扫描, 后台=true)' }), 60)[0]!;
    expect(agent.plain).toBe(' ✓ 子代理(任务=扫描, 后台=true)');
    const read = renderToolCardStyledLines(card({ name: 'read', brief: '(path=x)' }), 60)[0]!;
    expect(read.plain).toContain(' ✓ 读取文件');
  });

  it('无映射工具英文直呈兜底（插件/未来内建不虚译——映射集外零转写）', () => {
    const lines = renderToolCardStyledLines(card({ name: 'custom_probe' }), 40)[0]!;
    expect(lines.plain).toContain('custom_probe');
  });

  it('bash 卡头动词 Ran 例外不动（2026-09-30 复刻位——中文化射界外）', () => {
    // exec 卡族 = Ran 先例（V-0 注⑤射界注）——名不转写（bash 词判断保持原名路）
    const lines = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        renderInput: {
          toolCallId: 'tc',
          arguments: { command: 'ls -la' },
          content: [],
          isError: false,
          aborted: false,
        },
      }),
      60,
    );
    expect(lines[0]!.plain).toContain('Ran');
    expect(lines[0]!.plain).not.toContain('命令执行');
  });
});

describe('非内建工具卡头（R17 之二——参数紧凑 JSON 值 dim + `__` 转写 `.` + 超宽折 ` └ ` 续行槽）', () => {
  it('`__` 转写 `.`（呈现位——数据面不动）+ 紧凑 JSON 简述段 dim：` ✓ srv.find_docs({"query":"x"})`', () => {
    const lines = renderToolCardStyledLines(card({ name: 'srv__find_docs', brief: '({"query":"x"})', body: [] }), 60);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.plain).toBe(' ✓ srv.find_docs({"query":"x"})');
    expect(lines[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } },
      { start: 3 + 'srv.find_docs'.length, end: lines[0]!.plain.length, style: { dim: true } }, // 简述段 dim（名段平前景）
    ]);
  });

  it('放不下 → 调用行独立：卡头只留符号 + 名、简述折到 `  └ ` 续行槽（dim；续行 4 空格缩进）——codex mcp.rs:181-231 同构', () => {
    const brief = '({"query":"ratatui styling","limit":3})';
    const lines = renderToolCardStyledLines(card({ name: 'srv__find_docs', brief, body: [] }), 30);
    expect(lines[0]!.plain).toBe(' ✓ srv.find_docs'); // 头行不截简述（独立成行）
    expect(lines).toHaveLength(3);
    expect(lines[1]!.plain.startsWith('  └ (')).toBe(true);
    expect(lines[2]!.plain.startsWith('    ')).toBe(true);
    for (const line of lines) expect(stringWidth(line.plain)).toBeLessThanOrEqual(30);
    for (const line of lines.slice(1)) {
      expect(line.runs).toEqual([{ start: 0, end: line.plain.length, style: { dim: true } }]); // 简述段整行 dim
    }
    // 折行无损：续行槽内文本按行界补空格拼回即原简述（R32 起折点空白弹丢——行尾空格
    // 修掉；折点恒落空白处，行界补一空格归一后逐字等）
    expect(
      lines
        .slice(1)
        .map((l) => l.plain.slice(4))
        .join(' ')
        .replace(/\s+/g, ' '),
    ).toBe(brief);
  });

  it('内建工具维持白名单键值短显形 + 超宽整行截断 `…`（不折续行——恒形律对内建族不动）', () => {
    const inline = renderToolCardStyledLines(card({ name: 'read', brief: '(路径=x)', body: [] }), 60);
    expect(inline).toHaveLength(1);
    expect(inline[0]!.plain).toBe(' ✓ 读取文件(路径=x)');
    const clipped = renderToolCardStyledLines(card({ name: 'read', brief: `(${'k'.repeat(38)}…)`, body: [] }), 30);
    expect(clipped).toHaveLength(1);
    expect(clipped[0]!.plain).toBe(' ✓ 读取文件(' + 'k'.repeat(17) + '…'); // 3 + 8 + 1 + 17 + … = 30
  });

  it('内建名册对照锁（防两册漂移）：宿主会话内建工具全在册（动词映射族 + exec + worktree 三件 + todo + 控制三件）、插件注册名与 `__` 复合名为非内建', () => {
    for (const name of [
      'agent',
      'write',
      'edit',
      'read',
      'ls',
      'find',
      'grep',
      'bash',
      'worktree_create',
      'worktree_list',
      'worktree_clean',
      'todo',
      'session_send',
      'session_interrupt',
      'session_withdraw',
    ]) {
      expect(isBuiltinToolName(name)).toBe(true);
    }
    for (const name of ['srv__find_docs', 'memory_search', 'fetch', 'load_skill', 'custom_probe']) {
      expect(isBuiltinToolName(name)).toBe(false);
    }
    // 呈现位显示名：内建族动词转写维持、非内建 `__` → `.`、无名工具原样
    expect(toolDisplayName('read')).toBe('读取文件');
    expect(toolDisplayName('srv__find_docs')).toBe('srv.find_docs');
    expect(toolDisplayName('custom_probe')).toBe('custom_probe');
  });
});

describe('卡面染色带（TUI 对标 Codex 五件批 C 件 R4——toolCardBg 整卡铺底）', () => {
  /** 探测在场板（truecolor + 探测 bg → dark 混白 8% 铸 toolCardBg——修前红锚位） */
  const probed = resolveTheme(DARK_PALETTE, 'truecolor', { r: 100, g: 100, b: 100 });

  it('整卡铺底：卡头既有前景游程并入 bg + 名段洞补裸 bg 游程（前景律维持）', () => {
    expect(probed.toolCardBg).toEqual(colorRgb('#707070')); // 修前红：键缺席 undefined
    const lines = renderToolCardStyledLines(card({ theme: probed }), 40);
    const header = lines[0]!;
    // 符号段 fg 并入 bg（分档维持——⑤ ✓ 恒 bold）；名段（平前景洞）补裸 bg；简述段 dim 并入 bg
    expect(header.runs).toEqual([
      { start: 0, end: 2, style: { fg: probed.success, bold: true, bg: probed.toolCardBg } },
      { start: 2, end: 7, style: { bg: probed.toolCardBg } },
      { start: 7, end: 13, style: { dim: true, bg: probed.toolCardBg } },
    ]);
    // 卡体裸行（折叠档——addDim 先行、bg 后并入）→ 整行单游程 dim+bg 并存
    //（带覆文本 extent——非全宽，与 user 块带同设计语言；施加序锁：bg 并入不洗 dim）
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: lines[1]!.plain.length, style: { dim: true, bg: probed.toolCardBg } },
    ]);
  });

  it('空卡体行裸行无带 + 缺省主题（16 档）零 bg 回落（既有 runs 形维持）', () => {
    const lines = renderToolCardStyledLines(card({ theme: probed, body: ['行一', '', '行三'], expanded: true }), 40);
    // 空卡体行 = 纯 4 空格槽行（R117 续行槽）——无文本 extent、仅槽底 bg（与 exec 窗空行同形）
    const empty = lines.find((line) => line.plain === '    ');
    expect(empty).toBeDefined();
    expect(empty!.runs).toEqual([{ start: 0, end: 4, style: { bg: probed.toolCardBg } }]);
    // 缺省主题 = dark@16 无探测 → toolCardBg undefined → 零 bg 游程（回落恒在）
    expect(renderToolCardStyledLines(card({}), 40)[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } },
      { start: 7, end: 13, style: { dim: true } },
    ]);
  });

  it('组卡行同律铺底（洞补 + bold 段并入——出口统一施加变体零遗漏；R114 compact 态头行 + 头 3 子行）', () => {
    const group = renderToolCardStyledLines(
      card({
        theme: probed,
        expanded: false,
        group: {
          kind: 'exploring',
          count: 2,
          entries: [
            { tool: 'read', args: ['a.ts'], status: 'success' },
            { tool: 'ls', args: ['.'], status: 'success' },
          ],
        },
      }),
      40,
    );
    // 头行 `• 已探索`：• dim 段 + 动词 bold 段——全 bg；子行 `  └ ` 槽 dim + 动词 bold + 摘要洞补 bg
    expect(group[0]!.plain).toBe('• 已探索');
    expect(group[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true, bg: probed.toolCardBg } },
      { start: 2, end: 5, style: { bold: true, bg: probed.toolCardBg } },
    ]);
    expect(group[1]!.plain).toBe('  └ 读取文件 a.ts');
    expect(group[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true, bg: probed.toolCardBg } },
      { start: 4, end: 8, style: { fg: probed.accent, bold: true, bg: probed.toolCardBg } }, // 动词 accent bold（R114）
      { start: 8, end: 13, style: { bg: probed.toolCardBg } }, // 摘要洞补
    ]);
  });

  it('diff 档行 bg 优先：fillBg 行整行跳过卡面铺底（diff bg 带 = 卡面 bg 上的局部覆盖）', () => {
    const diff = renderToolCardStyledLines(
      card({
        theme: probed,
        diff: true,
        expanded: true,
        body: ['*** Update File: a.ts', '-旧', '+新'],
        diffStartLines: [undefined],
      }),
      40,
    );
    // 卡头行照常铺底（toolCardBg）；diff 行 fillBg 在场 → 整行跳过 withCardBg
    expect(diff[0]!.runs.every((r) => r.style.bg === probed.toolCardBg)).toBe(true);
    expect(diff[1]!.fillBg).toBe(probed.diffRemovedBg);
    expect(diff[1]!.runs.every((r) => r.style.bg === probed.diffRemovedBg)).toBe(true);
    expect(diff[2]!.fillBg).toBe(probed.diffAddedBg);
  });
});

describe('卡体两档与存账帽', () => {
  it('折叠 = R117 动态工具形尾 3 行 + `  … 前 N 行已隐`（整面 dim、`  └ ` 槽 + 4 空格续行）；展开 = 全量正常亮度同槽几何', () => {
    const body = Array.from({ length: 12 }, (_, i) => `第 ${i} 行`);
    const collapsed = renderToolCardStyledLines(card({ body }), 40);
    expect(collapsed).toHaveLength(5); // 卡头 + 隐行 + 尾 3
    expect(collapsed[1]!.plain).toBe('  … 前 9 行已隐');
    expect(collapsed[2]!.plain).toBe('  └ 第 9 行');
    expect(collapsed[3]!.plain).toBe('    第 10 行');
    expect(collapsed[4]!.plain).toBe('    第 11 行');
    expect(collapsed.slice(1).every((l) => l.runs.every((r) => r.style.dim === true))).toBe(true); // 预览 dim
    const expanded = renderToolCardStyledLines(card({ body, expanded: true }), 40);
    expect(expanded).toHaveLength(1 + 12);
    expect(expanded[1]!.plain).toBe('  └ 第 0 行');
    expect(expanded[2]!.plain).toBe('    第 1 行');
    // 展开态正文正常亮度（仅 `  └ ` 槽前缀 dim——与 exec 窗同律）
    expect(expanded.slice(1).every((l) => l.runs.filter((r) => r.start >= 4).every((r) => r.style.dim !== true))).toBe(
      true,
    );
  });

  it('折叠预览行数 ≤ 3 时原样全显（无省略行；R117 `  └ ` 首行槽 + 整窗 dim）', () => {
    const collapsed = renderToolCardStyledLines(card({ body: ['仅一行'] }), 40);
    expect(collapsed.map((l) => l.plain)).toEqual([' ✓ 读取文件(path)', '  └ 仅一行']);
    expect(collapsed[1]!.runs).toEqual([{ start: 0, end: '  └ 仅一行'.length, style: { dim: true } }]);
  });

  it('单行超长帽 capLongLine：界内原样 + 超帽头 1000 + ⋯ + 尾 1000 + 代理对不撕裂（挖掘 38 轮件 C）', () => {
    // 界内原样：恰 2000 码点（含多字节——按码点计非字节）不截
    const at = 'a'.repeat(CARD_BODY_LINE_MAX_CODEPOINTS);
    expect(capLongLine(at)).toBe(at);
    // 超帽 1 码点 → 头 1000 + ⋯ + 尾 1000（总 2001）
    const over = capLongLine('a'.repeat(CARD_BODY_LINE_MAX_CODEPOINTS + 1));
    expect([...over]).toHaveLength(CARD_BODY_LINE_MAX_CODEPOINTS + 1);
    expect(over).toContain('⋯');
    expect(over.startsWith('a'.repeat(1000))).toBe(true);
    expect(over.endsWith('a'.repeat(1000))).toBe(true);
    // 空串/短串原样
    expect(capLongLine('')).toBe('');
    expect(capLongLine('短行')).toBe('短行');
    // 代理对不撕裂：构造切口恰在代理对中间（emoji 每码点 2 UTF-16 单元）
    const emoji = '😀'.repeat(CARD_BODY_LINE_MAX_CODEPOINTS + 1);
    const capped = capLongLine(emoji);
    const parts = [...capped];
    expect(parts).toHaveLength(CARD_BODY_LINE_MAX_CODEPOINTS + 1); // 1000 emoji + ⋯ + 1000 emoji
    // 码点阵形保证：唯一单 UTF-16 单元项是 ⋯ 记号——无孤立半代理（撕裂形会出现 \ud83d/\ude00 落单项）
    expect(parts.filter((p) => p.length === 1)).toEqual(['⋯']);
  });

  it('cardBodyOf 单行帽集成：64KiB 单行 → 存账行行长 ≤ 帽（折行材料化防线）', () => {
    const body = cardBodyOf('x'.repeat(65536));
    expect(body).toHaveLength(1); // 单行输入行数帽不触发
    expect([...body[0]!]).toHaveLength(CARD_BODY_LINE_MAX_CODEPOINTS + 1);
    expect(body[0]!.includes('⋯')).toBe(true);
  });

  it('超长单行帧预算：展开档视觉行有界 + 折叠档省略计数有界（修前风暴锁）', () => {
    // 64KiB 单行 bash 卡（exec 输出窗面）：body 走生产同源形 cardBodyOf 铸
    //（transcript 落卡单源——测试 rig 直灌 string[] 不经构造位会假红）。
    // 修前展开档 wrapText 折出 65536/36 ≈ 1822 视觉行/帧——材料化风暴；
    // 修后单行 2001 码点 → ~50 视觉行量级
    const storedBody = cardBodyOf('x'.repeat(65536));
    const expanded = renderToolCardStyledLines(card({ name: 'bash', body: [...storedBody], expanded: true }), 40);
    expect(expanded.length).toBeLessThan(100); // 修前 1800+ 级必红
    // 折叠档：省略行隐藏计数有界（修前 ⋯ +1818 行 4 位计数；R28 窗隐藏数 = 逻辑行
    // 口径——单行体被裁切计 1）
    const collapsed = renderToolCardStyledLines(card({ name: 'bash', body: [...storedBody] }), 40);
    const marker = collapsed.find((l) => l.plain.includes('+') && l.plain.includes('行'));
    expect(marker).toBeDefined();
    expect(marker!.plain).toMatch(/\+\d{1,3} 行/); // 修前 4 位计数必红
  });

  it('cardBodyOf 头尾存账帽：超帽头 100 + 中段省略标记 + 尾 100（件 B——首错在头可辨）', () => {
    const lines = Array.from({ length: CARD_BODY_MAX_LINES + 30 }, (_, i) => `L${i}`);
    const body = cardBodyOf(lines.join('\n'));
    expect(body).toHaveLength(CARD_BODY_MAX_LINES + 1); // 头 100 + 标记 + 尾 100（标记帽外——与修前同总账）
    expect(body[0]).toBe('L0'); // 首行保住（修前尾留形首行是标记——首错不可辨）
    expect(body[CARD_BODY_HEAD_LINES]).toContain('中段已省 30 行'); // 标记位在头配额后
    expect(body[body.length - 1]).toBe('L229'); // 尾行保住
  });

  it('超帽形 card.body[0] 位序恢复：退出码在头保留下可解析（件 B 正交受益锁——修前尾留必红；R28 退出码位 = 折叠态卡头标题 / 展开态收尾结果行）', () => {
    // 修前：超帽 body[0] = 省略标记 → 退出码解析静默失败（原状态行位；现折叠态 exec
    // 卡头标题 `Exited (status N)` 与展开态结果行 `✗ (N)` 同读 card.body——头保留后
    // 首行真身可解析）
    const text = ['Exit code: 1', ...Array.from({ length: CARD_BODY_MAX_LINES + 10 }, (_, i) => `out ${i}`)].join('\n');
    const over = card({
      name: 'bash',
      status: 'error',
      body: [...cardBodyOf(text)],
      renderInput: renderInputOf({ arguments: { command: 'make' } }),
    });
    expect(renderToolCardStyledLines(over, 60)[0]!.plain).toBe('• Exited (status 1) make'); // 折叠态标题在场
    const expanded = renderToolCardStyledLines({ ...over, expanded: true }, 60);
    expect(expanded[0]!.plain).toBe('$ make'); // 展开态 detailed 形 `$ ` 起头
    expect(expanded[expanded.length - 1]!.plain).toBe('✗ (1)'); // 收尾结果行携退出码（无时长——码段独存）
  });

  it('护栏注记呈现层转写（V-2 笔2 注④双轨分层）：剥字节注记行 + 前置 ⋯ +N 行', () => {
    // 保尾产物 3 行 + 尾注记行（含外溢路径形）→ 首行 `⋯ +3 行`、注记零残留
    const guarded =
      'tail-a\ntail-b\ntail-c\n\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x-abc-1.txt（可用 read/grep 从外溢文件取段）]';
    const body = cardBodyOf(guarded);
    expect(body[0]).toBe('⋯ +3 行');
    expect(body.join('\n')).not.toContain('[输出');
    expect(body.join('\n')).not.toContain('外溢');
    expect(body).toContain('tail-c'); // 保尾产物完好
    // 无注记文本原样（regex 不中零转写——非护栏产物不受影响）
    expect(cardBodyOf('普通\n结果')).toEqual(['普通', '结果']);
  });

  it('注记转写只剥注记邻接空行：正文空行保留 + N 按实际保留行数计（全量去空行越界修）', () => {
    // 产物正文自带空行（'a\n\nb\n\nc'）+ 注记自带排版空行（\n\n 形位）——只
    // 剥注记邻接的那一段；修前 `line !== ''` 全量去空行把正文空行一并抹除
    // 且 N 只计非空行（3）失真——期望正文空行在场、N = 5
    const guarded =
      'a\n\nb\n\nc\n\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x-abc-1.txt（可用 read/grep 从外溢文件取段）]';
    const body = cardBodyOf(guarded);
    expect(body[0]).toBe('⋯ +5 行');
    expect(body.slice(1)).toEqual(['a', '', 'b', '', 'c']);
  });

  it('多行空行段随注记整体剥（段内 continue 下探）——N 按实际保留行数计（V-4 收尾批锚）', () => {
    // 生产形：pipeline 注记恒以 \n\n 拼接 tail 后，tail 自带尾换行时注记前成
    // 多行连续空行段（JSDoc「tail 末自带 \n 时注记前成段多行同剥」）——段内
    // 空行距注记隔 2+ 空行，判词须穿过整段下探（continue）才见注记；坏形
    // （只查紧邻一行）下段首空行漏剥、N 失真为 4
    const guarded =
      'a\nb\n\n\n\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x-abc-1.txt（可用 read/grep 从外溢文件取段）]';
    const body = cardBodyOf(guarded);
    expect(body.slice(1)).toEqual(['a', 'b']); // 3 连空行段随注记整体剥——正文 ['a','b'] 保留
    expect(body[0]).toBe('⋯ +2 行'); // N = 实际保留行数（2）
  });

  it('下方全空行防御位：注记后文末空行非邻接段——保留不误剥（V-4 收尾批锚）', () => {
    // 注记行之后的空行下方直到文末全是空行（无注记可通）——noteAdjacent
    // 段尽返 false 防御位：该空行非邻接段，正文空行保留（勿因「下方全空」
    // 误入剥除面——kept 行数与空行本体都不失真）
    const guarded =
      'a\n\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x-abc-1.txt（可用 read/grep 从外溢文件取段）]\n';
    expect(cardBodyOf(guarded)).toEqual(['⋯ +2 行', 'a', '']);
  });

  it('diffBodyOf 帽内原样：300 行 patch 全量在账无省略标记（48 轮件 A——中段可审阅）', () => {
    const patch = Array.from({ length: 300 }, (_, i) => `+line-${i}`).join('\n');
    const body = diffBodyOf(patch);
    expect(body).toHaveLength(300); // 修前 cardBodyOf 帽 200 → 201 行含标记（必红）
    expect(body.join('\n')).not.toContain('中段已省');
    expect(body[150]).toBe('+line-150'); // 中段行在账
  });

  it('diffBodyOf 帽值锁死 2000：2100 行三段切（头 1000 + 中段已省 100 行 + 尾 1000）', () => {
    expect(DIFF_BODY_MAX_LINES).toBe(2000); // 帽值锁（direct-shell 帽值锁同形）
    const patch = Array.from({ length: 2100 }, (_, i) => `+L${i}`).join('\n');
    const body = diffBodyOf(patch);
    expect(body).toHaveLength(2001); // 头 1000 + 标记 + 尾 1000（标记帽外不计同律）
    expect(body[0]).toBe('+L0');
    expect(body[999]).toBe('+L999'); // 头配额末行
    expect(body[1000]).toBe('⋯（中段已省 100 行）'); // 标记措辞单源 cardBodyOmissionMarker
    expect(body[1001]).toBe('+L1100'); // 尾配额首行
    expect(body[2000]).toBe('+L2099'); // 尾行保住
  });

  it('diffBodyOf 单行帽维持：超 2000 码点行行内截断（capLongLine 同律——二层保险不破）', () => {
    const body = diffBodyOf('x'.repeat(65536));
    expect(body).toHaveLength(1);
    expect([...body[0]!].length).toBeLessThanOrEqual(CARD_BODY_LINE_MAX_CODEPOINTS + 1); // 头 1000 + ⋯ + 尾 1000
  });

  it('diffBodyOf 不走护栏注记转写：patch 参数面原样保真（GUARD_NOTE 命中形不剥）', () => {
    // 病态形：模型编辑 berry-agent 自身仓库且 ctx 空格漏写时注记串以「[输出」
    // 起头可命中 ^ 锚——参数面保真（不剥不前置 ⋯ +N 行）是新行为较修前更正确的语义
    const guarded = 'tail-a\ntail-b\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x]';
    const body = diffBodyOf(guarded);
    expect(body.join('\n')).toContain('[输出'); // 原样保留（cardBodyOf 路会剥——护栏注记锁对照）
    expect(body[0]).toBe('tail-a'); // 无前置转写标记
  });

  it('300 行 diff 卡展开档中段行可见（48 轮件 A 主锁——存账全量则展开全量渲染）', () => {
    const patch = Array.from({ length: 300 }, (_, i) => `+line-${i}`).join('\n');
    const lines = renderToolCardStyledLines(
      card({ name: 'edit', diff: true, body: [...diffBodyOf(patch)], expanded: true }),
      40,
    );
    // 展开档全量渲染既有律——第 150 行内容必须在帧（修前存账帽 200 中段不可见必红）
    expect(lines.some((l) => l.plain.includes('line-150'))).toBe(true);
  });
});

describe('edit diff 档（⑥ 行几何与 bg 双通道——R-5 件 C；路径 a.zz = 未知扩展名零语法——39 轮件 I 现状锁）', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: a.zz',
    ' const same = 1;',
    '-const old = 2;',
    '+const new = 3;',
    '-孤行删除',
    '*** End Patch',
  ].join('\n');
  /** truecolor 板（bg 键在场——16 档 DEFAULT_THEME bg 降采缺席，缺席腿测用） */
  const themeTc = resolveTheme(DARK_PALETTE, 'truecolor');
  /** 成功 update 卡（startLine=2：hunk 首行〔ctx〕在原文件第 2 行） */
  const diffCard = (over: Partial<ToolCardView> = {}): ToolCardView =>
    card({
      name: 'edit',
      brief: '(patch)',
      diff: true,
      body: patch.split('\n'),
      expanded: true,
      diffStartLines: [2],
      theme: themeTc,
      ...over,
    });

  it('卡头：• dim + 动词 bold + 路径 + 计数括号（+N 绿/−M 红/括号默认色）', () => {
    const lines = renderToolCardStyledLines(diffCard(), 80);
    // 单文件 update：动词 Edited + 路径 + (+1 −2)；Begin/End meta 行退役不呈现
    expect(lines[0]!.plain).toBe('• Edited a.zz (+1 −2)');
    expect(lines[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } }, // '• '
      { start: 2, end: 8, style: { bold: true } }, // 'Edited'
      { start: 15, end: 17, style: { fg: themeTc.diffAdded } }, // '+1'
      { start: 18, end: 20, style: { fg: themeTc.diffRemoved } }, // '−2'
    ]);
    expect(lines).toHaveLength(5); // 头 + 4 行体（meta 不呈现）
  });

  it('行几何：4 空格缩进 + 右对齐行号槽 + 符号列（ctx 双计数同进、del 旧侧/add 新侧）；暗板行号槽 DIM（R115 ②）', () => {
    const lines = renderToolCardStyledLines(diffCard(), 80);
    // startLine=2：ctx 显 2；对行 del 旧侧 3 / add 新侧 3；孤 del 旧侧 4
    expect(lines[1]!.plain).toBe('    2  const same = 1;'); // ctx 符号列空格
    expect(lines[2]!.plain).toBe('    3 -const old = 2;');
    expect(lines[3]!.plain).toBe('    3 +const new = 3;');
    expect(lines[4]!.plain).toBe('    4 -孤行删除');
    // ctx 行：仅行号槽 dim 游程（内容裸——未知扩展名零语法）；R4 整行前景律的
    // 号槽位随 R115 ② 让位行号槽派生定值（暗板 DIM）
    expect(lines[1]!.runs).toEqual([{ start: 4, end: 6, style: { dim: true } }]);
  });

  it('bg 双通道：del/add 行 fillBg 色带 + 文本 extent 内 runs 并 bg；行号槽 dim+bg（R115 ②）', () => {
    expect(themeTc.diffAddedBg).toEqual(colorRgb('#213a2b'));
    expect(themeTc.diffRemovedBg).toEqual(colorRgb('#4a221d'));
    const lines = renderToolCardStyledLines(diffCard(), 80);
    // 对行 del：缩进 bg + 行号槽 dim+bg + 符号列/锚段洞补裸 bg + 变字段段 fg+bg + fillBg 尾腿铺屏宽
    expect(lines[2]!.fillBg).toBe(themeTc.diffRemovedBg);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 4, style: { bg: themeTc.diffRemovedBg } }, // 4 空格缩进
      { start: 4, end: 6, style: { dim: true, bg: themeTc.diffRemovedBg } }, // 行号槽 `3 `（暗板 DIM）
      { start: 6, end: 7, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } }, // 符号列 `-`（R115 乙 M4）
      { start: 7, end: 13, style: { bg: themeTc.diffRemovedBg } }, // 'const '（洞补）
      { start: 13, end: 16, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } }, // 'old'
      { start: 16, end: 19, style: { bg: themeTc.diffRemovedBg } }, // ' = '
      { start: 19, end: 21, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } }, // '2;'
    ]);
    expect(lines[3]!.fillBg).toBe(themeTc.diffAddedBg);
    expect(lines[4]!.fillBg).toBe(themeTc.diffRemovedBg);
    // 孤立 del 整行红（符号列 + 内容——R4 前景律）+ bg 并入；号槽仍走派生定值（dim+bg）
    expect(lines[4]!.runs).toEqual([
      { start: 0, end: 4, style: { bg: themeTc.diffRemovedBg } },
      { start: 4, end: 6, style: { dim: true, bg: themeTc.diffRemovedBg } },
      { start: 6, end: 11, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
  });

  it('bg 缺席腿：16 档降采 bg 键缺席 → 前景独行可读（无 fillBg、runs 无 bg）；暗板行号槽 dim 仍在', () => {
    // DEFAULT_THEME = 16 档解析（bg 键降采缺席——resolve 件设计）；fg 键仍在
    expect(DEFAULT_THEME.diffAddedBg).toBeUndefined();
    expect(DEFAULT_THEME.diffRemoved).toBeDefined();
    const lines = renderToolCardStyledLines(diffCard({ theme: DEFAULT_THEME }), 80);
    expect(lines[2]!.fillBg).toBeUndefined();
    expect(lines[2]!.runs).toEqual([
      { start: 4, end: 6, style: { dim: true } }, // 行号槽 dim（行 bg 缺席——槽 bg 同缺）
      { start: 6, end: 7, style: { fg: DEFAULT_THEME.diffRemoved } }, // 符号列 `-`（R115 乙 M4）
      { start: 13, end: 16, style: { fg: DEFAULT_THEME.diffRemoved } },
      { start: 19, end: 21, style: { fg: DEFAULT_THEME.diffRemoved } },
    ]);
    // 板缺键腿同形（truecolor 板显式去 bg 键——colors 层缺席）
    const boardless = resolveTheme(
      { ...DARK_PALETTE, colors: { ...DARK_PALETTE.colors, diffAddedBg: undefined, diffRemovedBg: undefined } },
      'truecolor',
    );
    expect(boardless.diffRemovedBg).toBeUndefined();
    const lines2 = renderToolCardStyledLines(diffCard({ theme: boardless }), 80);
    expect(lines2[2]!.fillBg).toBeUndefined();
    expect(lines2[2]!.runs[0]).toEqual({ start: 4, end: 6, style: { dim: true } });
  });

  it('失败卡：通用头维持（✗ 符号位保留——失败可见性优先）+ 行号槽整列空白（诚实缺席）', () => {
    const lines = renderToolCardStyledLines(diffCard({ status: 'error', diffStartLines: undefined }), 80);
    expect(lines[0]!.plain).toBe(' ✗ 编辑文件(patch)');
    // 无 startLines：行号槽空（gutter 空槽 1 + 分隔 1）符号列照常——前缀 6 空格
    expect(lines[2]!.plain).toBe('      -const old = 2;');
    expect(lines[3]!.plain).toBe('      +const new = 3;');
  });

  it('折叠档 fillBg 保形（挖掘 29 轮件 1：addDim 重建行对象丢 fillBg）：R113 ③ 折叠 = 非 ctx 前 3 行 + Generic 披露、体行不整面 dim、fillBg 尾腿透传、withCardBg 整行跳过', () => {
    // 长补丁（体 6 行：ctx0 / del0 / add0 / ctx1 / del1 / add1）
    const longPatch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      ' const ctx0 = 0;',
      '-const del0 = 0;',
      '+const add0 = 0;',
      ' const ctx1 = 1;',
      '-const del1 = 1;',
      '+const add1 = 1;',
      '*** End Patch',
    ].join('\n');
    const lines = renderToolCardStyledLines(
      diffCard({ body: longPatch.split('\n'), diffStartLines: [3], expanded: false }),
      80,
    );
    // 折叠 = 每段非 ctx 前 3 行（del0 / add0 / del1——ctx 行不占预算不出）+ Generic 披露行
    expect(lines).toHaveLength(5);
    expect(lines[1]!.plain).toBe('    4 -const del0 = 0;'); // startLine=3：ctx0=3、del0=4（ctx 行仍推进行号）
    // fillBg 保形（修前红位：addDim 丢 fillBg → withCardBg 以卡面 bg 覆写）
    expect(lines[1]!.fillBg).toBe(themeTc.diffRemovedBg);
    // 体行不整面 dim（R113 ③）：'del0' 词级变字段段 fg+bg 无 dim；仅行号槽 dim
    expect(lines[1]!.runs).toContainEqual({
      start: 13,
      end: 17,
      style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg },
    });
    expect(lines[1]!.runs).toContainEqual({ start: 4, end: 6, style: { dim: true, bg: themeTc.diffRemovedBg } });
    expect(lines[2]!.fillBg).toBe(themeTc.diffAddedBg); // add0 同律保形
    // Generic 披露行（非 diff 行——dim 单游程无 fillBg）
    expect(lines[4]!.plain).toBe('    + 显示详情');
    expect(lines[4]!.runs).toEqual([{ start: 0, end: '    + 显示详情'.length, style: { dim: true } }]);
    expect(lines[4]!.fillBg).toBeUndefined();
  });

  it('多文件：Edited N files + 总计数 + `  └` 段头 + 段间空行；add 段行号自 1', () => {
    const multi = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      '-x',
      '+y',
      '*** Add File: b.txt',
      '+n1',
      '+n2',
      '*** End Patch',
    ].join('\n');
    const lines = renderToolCardStyledLines(diffCard({ body: multi.split('\n'), diffStartLines: [3, undefined] }), 80);
    expect(lines[0]!.plain).toBe('• Edited 2 files (+3 −1)');
    expect(lines[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } },
      { start: 2, end: 8, style: { bold: true } },
      { start: 18, end: 20, style: { fg: themeTc.diffAdded } },
      { start: 21, end: 23, style: { fg: themeTc.diffRemoved } },
    ]);
    // 段头：'  └ ' dim + 路径裸 + 计数红绿
    expect(lines[1]!.plain).toBe('  └ a.ts (+1 −1)');
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } },
      { start: 10, end: 12, style: { fg: themeTc.diffAdded } },
      { start: 13, end: 15, style: { fg: themeTc.diffRemoved } },
    ]);
    // a.ts 段：startLine 3 → del 3 / add 3
    expect(lines[2]!.plain).toBe('    3 -x');
    expect(lines[3]!.plain).toBe('    3 +y');
    // 段间空行
    expect(lines[4]!.plain).toBe('');
    // b.txt 段头 + add 段行号 1..N
    expect(lines[5]!.plain).toBe('  └ b.txt (+2 −0)');
    expect(lines[6]!.plain).toBe('    1 +n1');
    expect(lines[7]!.plain).toBe('    2 +n2');
  });

  it('单文件动词随段：Added（add 段行号自 1）/ Deleted（无计数括号——无行体无计数）', () => {
    const addOnly = ['*** Begin Patch', '*** Add File: fresh.txt', '+line1', '+line2', '*** End Patch'].join('\n');
    const addLines = renderToolCardStyledLines(
      diffCard({ body: addOnly.split('\n'), diffStartLines: [undefined] }),
      80,
    );
    expect(addLines[0]!.plain).toBe('• Added fresh.txt (+2 −0)');
    expect(addLines[1]!.plain).toBe('    1 +line1');
    expect(addLines[2]!.plain).toBe('    2 +line2');
    const delOnly = ['*** Begin Patch', '*** Delete File: gone.ts', '*** End Patch'].join('\n');
    const delLines = renderToolCardStyledLines(diffCard({ body: delOnly.split('\n') }), 80);
    expect(delLines[0]!.plain).toBe('• Deleted gone.ts'); // delete 段无行体 → 无计数括号
    expect(delLines).toHaveLength(1); // 纯删除卡只有卡头行
  });

  it('Move to 段卡头（53 轮件 A）：纯移段 Renamed + 旧 → 新 无计数；带行流段 Edited + 箭头 + 计数', () => {
    const pureMove = ['*** Begin Patch', '*** Update File: old.ts', '*** Move to: new.ts', '*** End Patch'].join('\n');
    const pureLines = renderToolCardStyledLines(diffCard({ body: pureMove.split('\n') }), 80);
    // 纯移段：动词 Renamed、路径呈 `旧 → 新`、无行体无计数括号（delete 同律）
    expect(pureLines[0]!.plain).toBe('• Renamed old.ts → new.ts');
    expect(pureLines[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } }, // '• '
      { start: 2, end: 9, style: { bold: true } }, // 'Renamed'
    ]);
    expect(pureLines).toHaveLength(1); // 纯移卡只有卡头行（零行体）
    const withLines = [
      '*** Begin Patch',
      '*** Update File: old.ts',
      '*** Move to: new.ts',
      ' ctx',
      '-old',
      '+new',
      '*** End Patch',
    ].join('\n');
    const withLinesResult = renderToolCardStyledLines(
      diffCard({ body: withLines.split('\n'), diffStartLines: [1] }),
      80,
    );
    // 带行流移段：动词 Edited、路径呈箭头形、计数括号照旧
    expect(withLinesResult[0]!.plain).toBe('• Edited old.ts → new.ts (+1 −1)');
  });

  it('超宽硬折行：内容列硬切 + 续行对齐内容列 + 游程跨折行边界保留（整字截断退役）；续行号槽宽区同走行号槽样式', () => {
    const long = ['*** Begin Patch', '*** Update File: w.ts', '-' + 'a'.repeat(15), '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(diffCard({ body: long.split('\n'), diffStartLines: [1] }), 20);
    // 内容列宽 = 20 − 7 = 13：首行 13 a + 续行 2 a（续行 = 4 空格 + 空号槽 1 + 2 空格对齐内容列）
    expect(lines[1]!.plain).toBe('    1 -' + 'a'.repeat(13));
    expect(lines[2]!.plain).toBe('       ' + 'a'.repeat(2));
    // 孤立 del 整行红跨折行保留 + bg 色带随折行延伸；号槽宽区（续行 [4,7) 空格）同走行号槽样式
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { bg: themeTc.diffRemovedBg } },
      { start: 4, end: 6, style: { dim: true, bg: themeTc.diffRemovedBg } },
      { start: 6, end: 20, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 4, style: { bg: themeTc.diffRemovedBg } },
      { start: 4, end: 7, style: { dim: true, bg: themeTc.diffRemovedBg } },
      { start: 7, end: 9, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
    expect(lines[2]!.fillBg).toBe(themeTc.diffRemovedBg);
  });

  it('行内 tab 展开 4 空格档（diff 位专用——全域缺省 2 维持）', () => {
    const tabby = ['*** Begin Patch', '*** Update File: t.ts', '-\tsx', '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(diffCard({ body: tabby.split('\n'), diffStartLines: [1] }), 40);
    expect(lines[1]!.plain).toBe('    1 -    sx'); // 4 空格缩进 + 号槽 + '-' + tab→4 空格
  });

  it('非段形回落：无 *** 段头的 body → 通用头 + plain 体（不装 diff 几何）', () => {
    const lines = renderToolCardStyledLines(diffCard({ body: ['-旧一行', '+新一行'], diffStartLines: undefined }), 80);
    expect(lines[0]!.plain).toBe(' ✓ 编辑文件(patch)');
    expect(lines[1]!.plain).toBe('-旧一行');
    expect(lines[2]!.plain).toBe('+新一行');
  });
});

/* ------- 挖掘 39 轮件 I：diff 段体语法着色（languageForPath→词法器单源） ------- */

describe('edit diff 档段体语法着色（挖掘 39 轮件 I——codex diff_render 对标）', () => {
  /** truecolor 板（bg 键在场）+ .ts 补丁（路径扩展名命中 ALIASES） */
  const themeTc = resolveTheme(DARK_PALETTE, 'truecolor');
  const synCard = (over: Partial<ToolCardView> = {}): ToolCardView =>
    card({
      name: 'edit',
      brief: '(patch)',
      diff: true,
      expanded: true,
      diffStartLines: [2],
      theme: themeTc,
      ...over,
    });

  it('ctx 行语法色在场：.ts 段 ctx 行 keyword 游程（修前红——ctx 恒裸 runs 恒 []）', () => {
    const patch = ['*** Begin Patch', '*** Update File: a.ts', ' const same = 1;', '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(synCard({ body: patch.split('\n') }), 80);
    expect(lines[1]!.plain).toBe('    2  const same = 1;');
    // 'const' keyword → codeKeyword fg 游程（前缀 7 平移：内容列 [7,12)）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeKeyword)).toBe(true);
  });

  it('词级对锚段：del 行与 add 行 same 段语法色均无 dim（R115 ③ 去 dim——codex 增删同路 remove_modifier(DIM)）/ 变段维持 diff 色', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      '-const old = 2;',
      '+const new = 3;',
      '*** End Patch',
    ].join('\n');
    const lines = renderToolCardStyledLines(synCard({ body: patch.split('\n') }), 80);
    // del 行：same 段 'const ' 语法 keyword **无 dim**（修前叠 dim——与 add 行对称）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeKeyword && r.style.dim !== true)).toBe(true);
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeKeyword && r.style.dim === true)).toBe(false);
    // del 行变段 'old'/'2;' 维持 diffRemoved（R4 语义优先——语法不进变段）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.diffRemoved)).toBe(true);
    // add 行：same 段语法无 dim + 变段 diffAdded 维持
    expect(lines[2]!.runs.some((r) => r.style.fg === themeTc.codeKeyword && r.style.dim !== true)).toBe(true);
    expect(lines[2]!.runs.some((r) => r.style.fg === themeTc.diffAdded)).toBe(true);
  });

  it('未知扩展名（.zz）与无扩展名：整段零行为变（锚段恒裸现状——纯 diff 色形）', () => {
    const zz = ['*** Begin Patch', '*** Update File: a.zz', '-const old = 2;', '+const new = 3;', '*** End Patch'].join(
      '\n',
    );
    const lines = renderToolCardStyledLines(synCard({ body: zz.split('\n') }), 80);
    // 未知扩展名：锚段零语法游程（变段 diff 色维持——纯现状形）
    expect(lines[1]!.runs.every((r) => r.style.fg !== themeTc.codeKeyword)).toBe(true);
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.diffRemoved)).toBe(true);
    const bare = ['*** Begin Patch', '*** Update File: Makefile', '-x', '*** End Patch'].join('\n');
    const bareLines = renderToolCardStyledLines(synCard({ body: bare.split('\n') }), 80);
    // 无扩展名孤行整行红维持（languageForPath 缺席零行为变）；号槽 dim+bg 在前
    expect(bareLines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { bg: themeTc.diffRemovedBg } },
      { start: 4, end: 6, style: { dim: true, bg: themeTc.diffRemovedBg } },
      { start: 6, end: 8, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
  });

  it('块注释续行着色（R115 ③ hunk 内 carry 态按段行序传递——修前裸）', () => {
    const patch = ['*** Begin Patch', '*** Update File: a.ts', ' /* 注释头', '  * 续体行', '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(synCard({ body: patch.split('\n') }), 80);
    // 首行块注释开场 → comment 色；续体行经 carry 承接同 comment 色（codex 同律——跨 hunk 不保留）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeComment)).toBe(true);
    expect(lines[2]!.runs.some((r) => r.style.fg === themeTc.codeComment)).toBe(true);
  });
});

/* ---------------- 2026-09-17 TUI 余量收官批③：插件卡体（renderResult 消费） ---------------- */

/** 插件渲染腿载荷速构（toolName 单源 = card.name——载荷不含名） */
const renderInputOf = (over: Partial<NonNullable<ToolCardView['renderInput']>> = {}) => ({
  toolCallId: 'tc1',
  arguments: { pattern: 'x' },
  content: [{ type: 'text', text: '命中 3 处' }],
  isError: false,
  aborted: false,
  ...over,
});

describe('插件卡体（renderResult 消费——回落恒在律）', () => {
  // 模块级注册表——逐笔 dispose 防跨用例串扰（afterEach 收口）
  const disposers: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('命中非空行集 → 插件卡体替换宿主缺省卡体；卡头恒宿主形（不可覆写）', () => {
    const received: unknown[] = [];
    disposers.push(
      registerToolRenderer('plug_card', {
        renderResult: (result) => {
          received.push(result);
          return [[{ text: '插件行一' }], [{ text: '插件行二' }]];
        },
      }),
    );
    const withPlugin = renderToolCardStyledLines(
      card({ name: 'plug_card', body: ['宿主体'], expanded: true, renderInput: renderInputOf() }),
      40,
    );
    // 卡头恒宿主形：与无渲染腿渲染的卡头逐字段相等（插件不可覆写断言）
    const hostOnly = renderToolCardStyledLines(card({ name: 'plug_card', body: ['宿主体'], expanded: true }), 40);
    expect(withPlugin[0]).toEqual(hostOnly[0]);
    // 卡体 = 插件行集非宿主缺省体（宿主缺省体走 R117 `  └ ` 槽）
    expect(withPlugin.slice(1).map((line) => line.plain)).toEqual(['插件行一', '插件行二']);
    expect(hostOnly.slice(1).map((line) => line.plain)).toEqual(['  └ 宿主体']);
    // renderResult 收定稿期全量事实（toolName 单源 = 卡名）
    expect(received).toEqual([
      {
        toolCallId: 'tc1',
        toolName: 'plug_card',
        arguments: { pattern: 'x' },
        content: [{ type: 'text', text: '命中 3 处' }],
        isError: false,
        aborted: false,
      },
    ]);
  });

  it('tone 五值语义键直取着色（text/缺省无前景——正文恒随终端；accent 16 档缺席无游程、真彩档在）', () => {
    disposers.push(
      registerToolRenderer('plug_tone', {
        renderResult: () => [
          [
            { text: '错', tone: 'error' },
            { text: '成', tone: 'success' },
            { text: '焦', tone: 'accent' },
            { text: '次', tone: 'secondary' },
            { text: '中', tone: 'text' },
            { text: '裸' },
          ],
        ],
      }),
    );
    const view = { name: 'plug_tone', body: [], expanded: true, renderInput: renderInputOf() };
    const lines = renderToolCardStyledLines(card(view), 40);
    expect(lines[1]!.plain).toBe('错成焦次中裸');
    // DEFAULT_THEME = dark@16：accent 合法缺席（R08——回退终端缺省前景，无前景游程同 text 档）
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 1, style: { fg: DEFAULT_THEME.error } },
      { start: 1, end: 2, style: { fg: DEFAULT_THEME.success } },
      { start: 3, end: 4, style: { fg: DEFAULT_THEME.secondary } },
      // tone 'accent'（16 档缺席）/'text'/缺省段无前景游程——终端缺省前景
    ]);
    // 真彩档：accent 段游程在场（#63A8F8 精确色——R08）
    const tc = resolveTheme(DARK_PALETTE, 'truecolor');
    const tcLines = renderToolCardStyledLines(card({ ...view, theme: tc }), 40);
    expect(tcLines[1]!.runs).toContainEqual({ start: 2, end: 3, style: { fg: colorRgb('#63a8f8') } });
  });

  it('回落恒在律三形：抛错 / 空行集 / 未注册——恒宿主缺省卡体', () => {
    const hostBody = ['宿主一', '宿主二'];
    // 同名宿主基线（卡头含名——逐形对照）
    const hostLinesOf = (name: string) => renderToolCardStyledLines(card({ name, body: hostBody, expanded: true }), 40);
    // 形一：抛错
    disposers.push(
      registerToolRenderer('plug_throw', {
        renderResult: () => {
          throw new Error('插件炸了');
        },
      }),
    );
    const thrown = renderToolCardStyledLines(
      card({ name: 'plug_throw', body: hostBody, expanded: true, renderInput: renderInputOf() }),
      40,
    );
    expect(thrown).toEqual(hostLinesOf('plug_throw')); // 抛错回落（插件渲染器结构性不可劣化呈现面）
    // 形二：空行集
    disposers.push(registerToolRenderer('plug_empty', { renderResult: () => [] }));
    const empty = renderToolCardStyledLines(
      card({ name: 'plug_empty', body: hostBody, expanded: true, renderInput: renderInputOf() }),
      40,
    );
    expect(empty).toEqual(hostLinesOf('plug_empty'));
    // 形三：未注册（查表未命中）
    const missed = renderToolCardStyledLines(
      card({ name: 'plug_miss', body: hostBody, expanded: true, renderInput: renderInputOf() }),
      40,
    );
    expect(missed).toEqual(hostLinesOf('plug_miss'));
  });

  it('显式让位（null——契约 `readonly RendererLine[] | null`）：渲染器返回 null → 宿主缺省卡体（回落恒在律第五形，语义是让位非空产出）', () => {
    const hostBody = ['宿主一', '宿主二'];
    disposers.push(registerToolRenderer('plug_yield', { renderResult: () => null }));
    const yielded = renderToolCardStyledLines(
      card({ name: 'plug_yield', body: hostBody, expanded: true, renderInput: renderInputOf() }),
      40,
    );
    expect(yielded).toEqual(
      renderToolCardStyledLines(card({ name: 'plug_yield', body: hostBody, expanded: true }), 40),
    );
  });

  it('插件渲染钩子优先律维持：插件对 bash 注册非 null 行集 → 插件卡体接管（exec 输出窗让位——后写胜出）', () => {
    disposers.push(registerToolRenderer('bash', { renderResult: () => [[{ text: '插件体' }]] }));
    const lines = renderToolCardStyledLines(
      card({ name: 'bash', body: ['out'], renderInput: renderInputOf({ arguments: { command: 'ls' } }) }),
      40,
    );
    expect(lines.map((l) => l.plain)).toEqual(['• Ran ls', '插件体']); // 插件行直呈（无 └ 槽——窗形让位）
  });

  it('载荷缺席（renderInput 无）→ 钩子不触发走宿主缺省（渲染器在场亦然）', () => {
    let invoked = 0;
    disposers.push(
      registerToolRenderer('plug_no_input', {
        renderResult: () => {
          invoked++;
          return [[{ text: '不该出现' }]];
        },
      }),
    );
    const lines = renderToolCardStyledLines(card({ name: 'plug_no_input', body: ['宿主'], expanded: true }), 40);
    expect(invoked).toBe(0); // 无定稿期事实即无现调
    expect(lines.slice(1).map((line) => line.plain)).toEqual(['  └ 宿主']);
  });

  it('折叠预览（R117 动态形尾 3 + 省略行）与卡体帽 200 行对插件行集同律（件 B 头尾化——头 100 + 标记 + 尾 100）', () => {
    // 扁平行集（每元素一行 = 段序列——[[段]] 嵌套是行集的行集属坏形）
    const many = Array.from({ length: CARD_BODY_MAX_LINES + 30 }, (_, i) => [{ text: `L${i}` }]);
    disposers.push(registerToolRenderer('plug_cap', { renderResult: () => many }));
    const expanded = renderToolCardStyledLines(
      card({ name: 'plug_cap', body: [], expanded: true, renderInput: renderInputOf() }),
      40,
    );
    // 卡头 + 头 100 + 截断标记 + 尾 100（cardBodyOf 同语义）
    expect(expanded).toHaveLength(1 + 1 + CARD_BODY_MAX_LINES);
    expect(expanded[1]!.plain).toBe('L0'); // 头行保住
    expect(expanded[1 + CARD_BODY_HEAD_LINES]!.plain).toContain('中段已省 30 行');
    expect(expanded[expanded.length - 1]!.plain).toBe(`L${many.length - 1}`); // 尾行保住
    // 折叠档（R117 动态工具形）= 卡头 + `  … 前 N 行已隐` + 尾 3 行且整面 dim
    const collapsed = renderToolCardStyledLines(
      card({ name: 'plug_cap', body: [], expanded: false, renderInput: renderInputOf() }),
      40,
    );
    expect(collapsed).toHaveLength(1 + 1 + 3);
    expect(collapsed[1]!.plain).toContain('已隐');
    expect(collapsed[collapsed.length - 1]!.plain).toBe(`L${many.length - 1}`);
    expect(collapsed.slice(1).every((line) => line.runs.every((run) => run.style.dim === true))).toBe(true);
  });

  it('纯函数纪律：同输入两次现调同行集（不缓存——每次渲染重新调用）', () => {
    let invoked = 0;
    disposers.push(
      registerToolRenderer('plug_pure', {
        renderResult: () => {
          invoked++;
          return [[{ text: '确定行' }]];
        },
      }),
    );
    const input = card({ name: 'plug_pure', body: [], expanded: true, renderInput: renderInputOf() });
    const first = renderToolCardStyledLines(input, 40);
    const second = renderToolCardStyledLines(input, 40);
    expect(invoked).toBe(2); // 定稿渲染与 repaint 重渲各一次现调——零缓存
    expect(second).toEqual(first); // 同输入同行集
  });

  it('超宽段截断 + 游程钳制（插件行几何同 diff 档——游程几何保简）', () => {
    disposers.push(
      registerToolRenderer('plug_wide', {
        renderResult: () => [[{ text: 'a'.repeat(30), tone: 'error' }, { text: 'b'.repeat(10) }]],
      }),
    );
    const lines = renderToolCardStyledLines(
      card({ name: 'plug_wide', body: [], expanded: true, renderInput: renderInputOf() }),
      12,
    );
    // 非内建名 plug_wide 在 12 列放不下简述 → 卡头折 `  └ (path)` 续行（R17 之二）；
    // 插件体行按内容定位
    const pluginRow = lines.find((l) => l.plain.startsWith('a'))!;
    expect(pluginRow.plain).toBe('a'.repeat(12)); // 12 列帽——越界段丢弃
    for (const run of pluginRow.runs) expect(run.end).toBeLessThanOrEqual(pluginRow.plain.length);
    expect(pluginRow.runs).toEqual([{ start: 0, end: 12, style: { fg: DEFAULT_THEME.error } }]);
  });
});

describe('卡头屏宽帽（2026-09-20 TUI 修复组 1 批 F6；界面美化役批①——截断走 `…`）', () => {
  it('超长名：卡头截到屏宽-1 追 …、符号游程保位（名段平前景无跨界段）', () => {
    const lines = renderToolCardStyledLines(card({ name: 'n'.repeat(60), brief: '' }), 30);
    const header = lines[0]!;
    // 3 前缀 + 26 n + …（宽 1）= 30 恰满帽——被切行与真实行尾可辨
    expect(header.plain).toBe(' ✓ ' + 'n'.repeat(26) + '…');
    expect(header.plain.length).toBe(30);
    expect(header.runs).toEqual([{ start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } }]);
  });

  it('未超帽卡头原样（同形不受帽影响）', () => {
    const lines = renderToolCardStyledLines(card({}), 40);
    expect(lines[0]!.plain).toBe(' ✓ 读取文件(path)');
  });

  it('帽内窄宽截断整字丢弃不产半字（宽字名末位）+ 裸省略号', () => {
    // 名 = '中'×20（宽 2）+ 帽 12：前缀 ' ✓ ' 占 3，余 8 列容 4 个「中」（8 列）
    // + …（1 列）恰满 12——第 5 个「中」跨界整字丢弃
    const lines = renderToolCardStyledLines(card({ name: '中'.repeat(20), brief: '' }), 12);
    const header = lines[0]!;
    expect(header.plain).toBe(' ✓ ' + '中'.repeat(4) + '…');
    expect(header.runs).toEqual([{ start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } }]);
  });

  it('尾段覆盖截断点 → 省略号随段既有着色（简述段 dim 延伸吞 …）——内建名承载（非内建名超宽改折续行，R17 之二另锁）', () => {
    // 内建名 read（显示名 读取文件——8 列）+ 简述超长：截断点落在简述段内——
    // 尾段（dim）延伸一格吞省略号
    const lines = renderToolCardStyledLines(card({ name: 'read', brief: 'b'.repeat(40) }), 20);
    const header = lines[0]!;
    expect(header.plain).toBe(' ✓ 读取文件' + 'b'.repeat(8) + '…'); // 3 + 8 + 8 b + … = 20
    expect(header.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } },
      { start: 7, end: header.plain.length, style: { dim: true } }, // 简述段跨截断点延伸吞 …（' ✓ ' 3 + 名 4 = 7 起——名末字符不入 dim）
    ]);
  });
});

/* ---------------- B-render 批：构造位消毒（tab 记宽 1 发射展开 2 空格） ---------------- */

/** 发射行剥 SGR 后的显示宽（发射位消毒已展开 tab——剥样式后测真宽） */
function emittedWidth(line: string): number {
  return stringWidth(line.replace(/\x1b\[[0-9;]*m/g, ''));
}

describe('构造位消毒：tab 记宽 1 发射展开 2 空格（修前截断记宽放行超帽行）', () => {
  // 模块级注册表——逐笔 dispose 防跨用例串扰
  const disposers: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('edit 孤立增行含 tab：真管线发射行宽 ≤ 帽（tab 4 档展开 + 折行段各 ≤ 帽）', () => {
    const block: Extract<TranscriptBlock, { kind: 'tool-card' }> = {
      kind: 'tool-card',
      name: 'edit',
      brief: '(patch)',
      status: 'success',
      body: ['*** Update File: tab.ts', '+' + '\t'.repeat(10) + '0123456789'],
      diff: true,
      expanded: true,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+o',
    };
    for (const line of renderBlockLines(block, 20)) {
      expect(emittedWidth(line)).toBeLessThanOrEqual(20);
    }
  });

  it('词级对行含 tab（4 档展开）：发射宽 ≤ 帽（极窄形整行帽兜底截断）', () => {
    const lines = renderToolCardStyledLines(
      card({
        name: 'edit',
        diff: true,
        expanded: true,
        body: ['*** Update File: t.ts', '-' + '\t'.repeat(4), '+' + '\t'.repeat(4) + 'x'],
        diffStartLines: [1],
      }),
      6,
    );
    for (const line of lines) {
      expect(emittedWidth(styledLineToAnsi(line))).toBeLessThanOrEqual(6);
    }
  });

  it('插件行段含 tab：发射宽 ≤ 帽（修前 15 tab 截到 10 记宽、发射展开 20 空格 > 10）', () => {
    disposers.push(
      registerToolRenderer('plug_tab', { renderResult: () => [[{ text: '\t'.repeat(15), tone: 'error' }]] }),
    );
    const lines = renderToolCardStyledLines(
      card({ name: 'plug_tab', body: [], expanded: true, renderInput: renderInputOf() }),
      10,
    );
    for (const line of lines) {
      expect(emittedWidth(styledLineToAnsi(line))).toBeLessThanOrEqual(10);
    }
  });

  it('卡头名含 tab：发射宽 ≤ 帽（修前帽按 tab=1 记宽、发射展开超帽）', () => {
    const lines = renderToolCardStyledLines(card({ name: '\t'.repeat(30), brief: '' }), 10);
    expect(emittedWidth(styledLineToAnsi(lines[0]!))).toBeLessThanOrEqual(10);
  });

  it('tab 8 列停靠行 aware（2026-12-03 R121 翻档——「全域缺省 2」退役；修前红：卡头名 → 2 空格）：卡头名 tab 保留透传、宽度账行 aware', () => {
    const lines = renderToolCardStyledLines(card({ name: 'a\tb', brief: '' }), 40);
    expect(lines[0]!.plain).toContain('a\tb'); // tab 原样（inline 透传终端停靠；出口帽行 aware）
    expect(stringWidth(lines[0]!.plain)).toBeLessThanOrEqual(40);
    // 出口帽行 aware：窄帽下 tab 推到停靠位放不下整素即截断（不越帽）
    const narrow = renderToolCardStyledLines(card({ name: 'a\tb', brief: '' }), 5);
    for (const line of narrow) expect(stringWidth(line.plain)).toBeLessThanOrEqual(5);
    // diff 位 4 档维持（DIFF_TAB_WIDTH 导出——卡体 diff 行与 diff-viewer 副屏同档）
    expect(DIFF_TAB_WIDTH).toBe(4);
    expect(sanitizeLineText('a\tb', DIFF_TAB_WIDTH)).toBe('a    b');
    expect(sanitizeLineText('a\tb')).toBe('a\tb'); // 缺省保留
  });
});

/* ---------------- R17 之三 + R28 三态：exec 卡头（Codex compact 形——`•` + 标题 + 命令首行） ---------------- */

describe('exec 卡头（R17 之三 + R28 三态——Codex compact 形：`•` + 标题 + 命令首行）', () => {
  /** bash 卡速构（命令经 renderInput.arguments.command 携带——数据面事实只读） */
  const bashCard = (command: string, over: Partial<ToolCardView> = {}): ToolCardView =>
    card({ name: 'bash', body: ['Exit code: 0'], renderInput: renderInputOf({ arguments: { command } }), ...over });

  it('成功腿：`• Ran echo hi`——• success 色 bold + Ran bold + 命令高亮；无 `$ ` 位符、无 ✓ 符号（修前 ` ✓ Ran $ echo hi` 必红）', () => {
    const lines = renderToolCardStyledLines(bashCard(`bash -lc 'echo hi'`), 40);
    expect(lines[0]!.plain).toBe('• Ran echo hi'); // 外壳动词与引号剥除维持；`$ ` 位符退役（R17 之三）
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.success, bold: true } }); // • green bold
    expect(lines[0]!.runs[1]).toEqual({ start: 2, end: 5, style: { bold: true } }); // Ran 动词 bold
    // 命令段词法高亮游程自 `• Ran ` 6 列起；`$` dim 段不在场
    for (const run of lines[0]!.runs.slice(2)) expect(run.start).toBeGreaterThanOrEqual(6);
    expect(lines[0]!.plain).not.toContain('$');
    expect(lines[0]!.runs.some((r) => r.style.dim === true)).toBe(false);
  });

  it('失败腿：`• Exited (status 1) npm test`——• bold 无前景色（red bold 形属全屏模式）+ 标题 bold；退出码取卡体 Exit code 行', () => {
    const lines = renderToolCardStyledLines(
      bashCard('npm test', { status: 'error', body: ['Exit code: 1', 'err'] }),
      60,
    );
    expect(lines[0]!.plain).toBe('• Exited (status 1) npm test');
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { bold: true } }); // • bold（无 fg——compact.rs:88-89）
    expect(lines[0]!.runs[1]).toEqual({ start: 2, end: 19, style: { bold: true } }); // `Exited (status 1)` bold
    expect(lines[1]!.plain).toBe('  └ err'); // 输出窗紧随（Exit code 行不入窗）
  });

  it('【W1 修前红】负退出码 `Exit code: -1` 与跳行正则同源：折叠态 `Exited (status -1)` 且退出码行不泄入输出窗', () => {
    const lines = renderToolCardStyledLines(
      bashCard('npm test', { status: 'error', body: ['Exit code: -1', 'killed'] }),
      60,
    );
    expect(lines[0]!.plain).toBe('• Exited (status -1) npm test');
    expect(lines[1]!.plain).toBe('  └ killed'); // Exit code: -1 判为退出码行，不泄入输出窗
  });

  it('失败无码形（EXEC_TIMEOUT 等错误族）：标题 `Exited` 无括号段', () => {
    const lines = renderToolCardStyledLines(
      bashCard('sleep 5', { status: 'error', body: ['[EXEC_TIMEOUT] 超时'] }),
      60,
    );
    expect(lines[0]!.plain).toBe('• Exited sleep 5');
    expect(lines[1]!.plain).toBe('  └ [EXEC_TIMEOUT] 超时');
  });

  it('信号终止 null 形：标题 `Exited（信号终止）`（既有文案复用——Exit code 行不入窗）', () => {
    const lines = renderToolCardStyledLines(
      bashCard('sleep 5', { status: 'error', body: ['Exit code: null（信号终止）'] }),
      60,
    );
    expect(lines[0]!.plain).toBe('• Exited（信号终止） sleep 5'); // 标题后恒空格再接命令
    expect(lines[1]!.plain).toBe('  └ (no output)');
  });

  it('中止腿（R118 ⏹ 退役）：bash 携合成 exitCode: 1 按 codex mark_failed 走 `• Exited (status 1)`（无 ⏹、无 `$ `）', () => {
    const lines = renderToolCardStyledLines(bashCard('echo hi', { status: 'aborted', exitCode: 1 }), 40);
    expect(lines[0]!.plain).toBe('• Exited (status 1) echo hi');
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { bold: true } });
    expect(lines[0]!.plain).not.toContain('⏹');
  });

  it('多行命令折叠态：首行只显首逻辑行 + 尾 ` …`（compact.rs:109-111）；展开态 detailed 形 `$ ` 起头 + 逻辑行 4 空格缩进', () => {
    const folded = renderToolCardStyledLines(bashCard('set -o pipefail\ncargo test --quiet'), 60);
    expect(folded[0]!.plain).toBe('• Ran set -o pipefail …');
    expect(folded[1]!.plain).toBe('  └ (no output)');
    expect(folded[2]!.plain).toBe('    + Show details'); // 非输出类详情（多行命令）折叠控件取 Generic 形
    const expanded = renderToolCardStyledLines(bashCard('set -o pipefail\ncargo test --quiet', { expanded: true }), 60);
    expect(expanded.map((l) => l.plain)).toEqual(['$ set -o pipefail', '    cargo test --quiet', '  └ (no output)']);
  });

  it('多行命令且首逻辑行超宽：折叠态首行屏宽帽裁（尾 `…`）；展开态首行余量进 4 空格缩进续行、余逻辑行全量（命令零丢）', () => {
    const command = 'a'.repeat(50) + '\necho b';
    const folded = renderToolCardStyledLines(bashCard(command), 30);
    expect(folded[0]!.plain).toBe('• Ran ' + 'a'.repeat(23) + '…'); // 首行预算 24 + ` …` 越帽 → 裁 23 + …（30 恰满）
    expect(folded[1]!.plain).toBe('  └ (no output)');
    const expanded = renderToolCardStyledLines(bashCard(command, { expanded: true }), 30);
    expect(expanded.map((l) => l.plain)).toEqual([
      '$ ' + 'a'.repeat(28), // 首行预算 30 − 2 恰满（无裁切）
      '    ' + 'a'.repeat(22), // 首逻辑行余量
      '    echo b',
      '  └ (no output)',
    ]);
  });

  it('单行超宽折叠态（R117 ②）：屏宽整字截断加 `…`（无 `  │ ` 续行）+ Generic `+ Show details`；展开态 detailed 形命令全量', () => {
    const command = 'a'.repeat(10) + 'b'.repeat(16) + 'cccc';
    const folded = renderToolCardStyledLines(bashCard(command), 19);
    expect(folded.map((l) => l.plain)).toEqual([
      '• Ran ' + 'a'.repeat(10) + 'bb…', // 宽 19：6 + 12 + `…` = 19 恰满，无 `  │ ` 续行
      '  └ (no output)',
      '    + Show details', // 命令详情被帽（非输出类详情）→ Generic 折叠控件
    ]);
    const expanded = renderToolCardStyledLines(bashCard(command, { expanded: true }), 19);
    // 展开态：`$ ` 起头预算 19−2=17（'a'×10+'b'×7）+ 余量 'b'×9+'cccc' 折宽 15 一行
    expect(expanded.map((l) => l.plain)).toEqual([
      '$ ' + 'a'.repeat(10) + 'b'.repeat(7),
      '    ' + 'b'.repeat(9) + 'cccc',
      '  └ (no output)',
    ]);
  });

  it('折叠态首行命令按宽截断落在空格上：截后去行尾空白（多行 ` …` 与单行 `…` 前均不叠出多余空格）', () => {
    // 宽 19：首行预算 19−6=13——'echo hello   world' 截断恰落空格串
    const multi = renderToolCardStyledLines(bashCard('echo hello   world\nsecond'), 19);
    expect(multi[0]!.plain).toBe('• Ran echo hello …'); // 省略记号前不叠出多余空格
    expect(multi[0]!.runs.at(-1)!.end).toBeLessThanOrEqual('• Ran echo hello'.length);
    const single = renderToolCardStyledLines(bashCard('echo hello   world'), 19);
    expect(single[0]!.plain).toBe('• Ran echo hello…'); // 单行截断加 `…` 且省略号前不留尾空格
    expect(single[0]!.runs.at(-1)!.end).toBeLessThanOrEqual('• Ran echo hello'.length);
  });

  it('折叠控件 Generic 形判据：输出全显 ∧ 命令全显 → 零控件；输出有隐藏 → 只出 `+N 行`（OutputLines 优先——layout.rs:37-53）', () => {
    // 命令全显 + 输出全显：无控件行
    const plain = renderToolCardStyledLines(bashCard('echo hi', { body: ['out'] }), 60);
    expect(plain.map((l) => l.plain)).toEqual(['• Ran echo hi', '  └ out']);
    // 命令被帽 + 输出有隐藏：只出 `+N 行`（输出省略行优先，Generic 不叠出）
    const both = renderToolCardStyledLines(bashCard('a'.repeat(80), { body: ['1', '2', '3', '4', '5'] }), 40);
    expect(both.map((l) => l.plain)).toEqual([
      '• Ran ' + 'a'.repeat(33) + '…', // 首行预算 40：6 + 33 + `…` = 40
      '  └ 3',
      '    4',
      '    5',
      '    +2 行（ctrl+o 展开）',
    ]);
  });

  it('命令缺席/非字符串 → 回落常量卡头（generic 形）', () => {
    const noCmd = renderToolCardStyledLines(card({ name: 'bash', renderInput: renderInputOf({ arguments: {} }) }), 40);
    expect(noCmd[0]!.plain).toBe(' ✓ bash(path)'); // 常量卡头（名平前景 + 简述）
    const badType = renderToolCardStyledLines(
      card({ name: 'bash', renderInput: renderInputOf({ arguments: { command: 42 } }) }),
      40,
    );
    expect(badType[0]!.plain).toBe(' ✓ bash(path)'); // 非字符串命令同回落
  });
});

/* ---------------- exec 折叠组卡退役（R43——2026-12-02 TUI 对标 Codex 批，07 §4.1 L196 R29/spec-9 翻档） ---------------- */

describe('exec 折叠组卡退役（R43：`• Ran N commands` 组卡形退役，逐卡按 R28 compact 形——codex 非探索 exec 每命令独占一 cell）', () => {
  it('退役锁：ToolCardGroupData 仅余 exploring 一族（exec 组数据形不在类型面）；bash 单卡形在场', () => {
    // 组级最差态聚合 / 收敛单行 / 逐条摘要行随组卡退役；逐卡形回归锁见「exec 输出窗」describe 与
    // transcript.test「exec 逐卡」（到达即落三张 R28 compact 卡）
    const groupKinds: ToolCardGroupData['kind'][] = ['exploring'];
    expect(groupKinds).toEqual(['exploring']);
    const single = renderToolCardStyledLines(card({ name: 'bash', brief: '', body: [] }), 40);
    expect(single[0]!.plain).toBe(' ✓ bash'); // 单卡三态形在场（直构无注册渲染腿——非组卡收敛行）
  });
});

/* ---------------- 探索组卡（07 §4.1 V-3 注⑩ 探索组卡批——组级形渲染） ---------------- */

describe('探索组卡（组级形——卡头 • 已探索 N 项 + 归并动词子行）', () => {
  /** 组卡速构（归并后条目 → 组数据；count 缺省 = 条目数） */
  const exploringCard = (
    entries: ReadonlyArray<Omit<ExploringGroupEntry, 'status'> & { status?: ExploringGroupEntry['status'] }>,
    over: Partial<ToolCardView> = {},
    count?: number,
  ): ToolCardView =>
    card({
      name: 'read',
      brief: '',
      body: [],
      group: {
        kind: 'exploring',
        count: count ?? entries.length,
        entries: entries.map((e) => ({ status: 'success' as const, ...e })),
      },
      ...over,
    });

  it('compact 折叠态（R114 ②）：头行 `• 已探索` + 头 3 子行（不足 4 行无省略行；超 3 行加 `+N 行` 省略行）', () => {
    const ok = renderToolCardStyledLines(exploringCard([{ tool: 'read', args: ['a.ts', 'b.ts'] }], {}, 3), 40);
    expect(ok).toHaveLength(2);
    expect(ok[0]!.plain).toBe('• 已探索');
    expect(ok[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } },
      { start: 2, end: 5, style: { bold: true } },
    ]);
    expect(ok[1]!.plain).toBe('  └ 读取文件 a.ts, b.ts');
  });

  it('display 形（R114 ① 缺省展开态）：头行 `• 已探索`（无 ✓/✗ 与总计数）+ 全部子行（首行 `  └ `、续行 4 空格）', () => {
    const ok = renderToolCardStyledLines(
      exploringCard(
        [
          { tool: 'read', args: ['a.ts'] },
          { tool: 'ls', args: ['.'] },
        ],
        { expanded: true },
      ),
      40,
    );
    expect(ok[0]!.plain).toBe('• 已探索');
    expect(ok[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } },
      { start: 2, end: 5, style: { bold: true } },
    ]);
    expect(ok).toHaveLength(3); // 头 + 两子行
    expect(ok[1]!.plain).toBe('  └ 读取文件 a.ts');
    expect(ok[2]!.plain).toBe('    列目录 .');
  });

  it('子行动词行（R114 ①）：`  └ 读取文件 a.ts, b.ts`——└ 前缀 dim + 动词段 bold/accent + 摘要 `, ` dim 串接', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'read', args: ['a.ts', 'b.ts'] }], { expanded: true }, 2),
      60,
    );
    expect(lines[1]!.plain).toBe('  └ 读取文件 a.ts, b.ts');
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } }, // `  └ ` 前缀段
      { start: 4, end: 8, style: { bold: true } }, // 动词段（DEFAULT_THEME 16 档 accent 缺席 → bold）
      { start: 13, end: 15, style: { dim: true } }, // `, ` 分隔段 dim
    ]);
    // 多工具子行：首行 `  └ `、续行 4 空格
    const multi = renderToolCardStyledLines(
      exploringCard(
        [
          { tool: 'read', args: ['a.ts'] },
          { tool: 'grep', args: ['export', 'src/'] },
        ],
        { expanded: true },
      ),
      60,
    );
    expect(multi[1]!.plain).toBe('  └ 读取文件 a.ts');
    expect(multi[2]!.plain).toBe('    搜索文本 export, src/');
  });

  it('失败子行：✗ 前置 error 键 + 嵌套诊断行 `    └ {错误首行}` 整行 error 色（失败载体可诊断性）', () => {
    const lines = renderToolCardStyledLines(
      exploringCard(
        [
          { tool: 'read', args: ['a.ts'] },
          { tool: 'read', args: ['bad.toml'], status: 'error', errorFirstLine: 'ENOENT: no such file' },
        ],
        { expanded: true },
      ),
      60,
    );
    expect(lines[0]!.plain).toBe('• 已探索');
    expect(lines[2]!.plain).toBe('    ✗ 读取文件 bad.toml');
    expect(lines[2]!.runs).toEqual([
      { start: 4, end: 6, style: { fg: DEFAULT_THEME.error } }, // ✗ 前置段（续行无 `  └ ` 游程）
      { start: 6, end: 10, style: { bold: true } }, // 动词段
    ]);
    // 嵌套诊断行：4 空格 + `└ ` 六字符前缀、整行 error 色
    expect(lines[3]!.plain).toBe('    └ ENOENT: no such file');
    expect(lines[3]!.runs).toEqual([{ start: 0, end: lines[3]!.plain.length, style: { fg: DEFAULT_THEME.error } }]);
  });

  it('R43 失败条目行尾 ` (exit N)`：有数值退出码的失败条目以红后缀标注、不前置 ✗；grep exit 1 取 dim（对标来源 codex exec_cell/render.rs:455-477）', () => {
    const lines = renderToolCardStyledLines(
      exploringCard(
        [
          { tool: 'read', args: ['a.ts'] },
          { tool: 'read', args: ['bad.toml'], status: 'error', exitCode: 2, errorFirstLine: 'ENOENT: bad.toml' },
          { tool: 'grep', args: ['x', 'src/'], status: 'error', exitCode: 1 },
          { tool: 'read', args: ['c.toml'], status: 'error', errorFirstLine: '[FS_NOT_FOUND] 文件不存在' },
        ],
        { expanded: true },
      ),
      60,
    );
    expect(lines[0]!.plain).toBe('• 已探索');
    // 有码失败：行尾红 `(exit 2)`、无 ✗ 前置
    expect(lines[2]!.plain).toBe('    读取文件 bad.toml (exit 2)');
    expect(lines[2]!.runs).toEqual([
      { start: 4, end: 8, style: { bold: true } }, // 动词段
      { start: 17, end: 26, style: { fg: DEFAULT_THEME.error } }, // ` (exit 2)` 段红
    ]);
    expect(lines[3]!.plain).toBe('    └ ENOENT: bad.toml'); // 嵌套诊断行维持
    // search（grep）exit 1 = 无匹配非失败——dim
    expect(lines[4]!.plain).toBe('    搜索文本 x, src/ (exit 1)');
    expect(lines[4]!.runs[lines[4]!.runs.length - 1]).toEqual({ start: 16, end: 25, style: { dim: true } });
    expect(lines).toHaveLength(7); // 头 + 四条目 + 两诊断行
    // 无码形（内建工具 [CODE] 回执）：维持 ✗ 前置 + 嵌套诊断
    expect(lines[5]!.plain).toBe('    ✗ 读取文件 c.toml');
    expect(lines[6]!.plain).toBe('    └ [FS_NOT_FOUND] 文件不存在');
  });

  it('中止子行（R118 ⏹ 退役）：行尾 `(已中断)` dim 标注、无 ⏹、无嵌套诊断行', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'ls', args: ['.'], status: 'aborted' }], { expanded: true }),
      40,
    );
    expect(lines[0]!.plain).toBe('• 已探索');
    expect(lines[1]!.plain).toBe('  └ 列目录 . (已中断)');
    expect(lines[1]!.plain).not.toContain('⏹');
    expect(lines[1]!.runs[lines[1]!.runs.length - 1]).toEqual({ start: 9, end: 15, style: { dim: true } });
    expect(lines).toHaveLength(2); // 无诊断行
  });

  it('失败组折叠档照收敛（R114 ②）：头行追加 ` · N 项失败` bold + 头 3 子行', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'read', args: ['x'], status: 'error' }]), // expanded 缺省 false
      40,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]!.plain).toBe('• 已探索 · 1 项失败');
  });

  it('超宽子行 ellipsize 单源收口：args 段截 `…` 且行显示宽 ≤ 帽（动词段保全）', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'read', args: ['a'.repeat(60)] }], { expanded: true }),
      20,
    );
    // 预算 = 20 − 前缀 4 − 动词显示宽 8 − 空格 1 = 7 → 6 a + …
    expect(lines[1]!.plain).toBe('  └ 读取文件 ' + 'a'.repeat(6) + '…');
    expect(stringWidth(lines[1]!.plain)).toBeLessThanOrEqual(20);
  });

  it('空摘要退化裸动词行（非 string 坏形守卫的诚实缺席形——渲染位零算法）', () => {
    const lines = renderToolCardStyledLines(exploringCard([{ tool: 'read', args: [] }], { expanded: true }), 40);
    expect(lines[1]!.plain).toBe('  └ 读取文件');
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } },
      { start: 4, end: 8, style: { bold: true } },
    ]);
  });

  it('白名单对照锁：探索四员全在 toolFaceZh 映射集（防两册漂移——未译名不得进子行动词位）', () => {
    for (const name of ['read', 'ls', 'find', 'grep']) {
      expect(toolFaceZh(name)).not.toBe(name); // 四员全映射（TOOL_FACE_ZH contracts 单源）
    }
    expect(toolFaceZh('read')).toBe('读取文件');
    expect(toolFaceZh('ls')).toBe('列目录');
    expect(toolFaceZh('find')).toBe('查找文件');
    expect(toolFaceZh('grep')).toBe('搜索文本');
  });

  it('卡体帽 200 行同律：超帽子行头 100 + 中段省略标记 + 尾 100（CARD_BODY_MAX_LINES 同语义——诊断行入账·件 B 头尾化）', () => {
    const many = Array.from({ length: CARD_BODY_MAX_LINES + 5 }, (_, i) => ({
      tool: 'read',
      args: [`f${i}.ts`],
    }));
    const lines = renderToolCardStyledLines(exploringCard(many, { expanded: true }), 40);
    expect(lines).toHaveLength(1 + CARD_BODY_MAX_LINES + 1); // 头 + 帽内子行 + 标记
    expect(lines[1]!.plain).not.toContain('已省'); // 头子行在场（修前首行是标记）
    expect(lines[1 + CARD_BODY_HEAD_LINES]!.plain).toBe('⋯（中段已省 5 行）');
    expect(lines[1 + CARD_BODY_HEAD_LINES]!.runs).toEqual([
      { start: 0, end: '⋯（中段已省 5 行）'.length, style: { dim: true } },
    ]);
  });
});

describe('卡体 ANSI 色彩保真（挖掘 49 轮件 B——cardBodyStyledOf 铸卡一次解析）', () => {
  it('渲染主锁：bodyRuns 在场时 SGR 段落 fg 真值（FAIL 红 + 尾段裸；R117 `  └ ` 槽平移 4 列）——修前整面单色必红', () => {
    const styled = cardBodyStyledOf('结论 \x1b[31mFAIL\x1b[0m ok');
    expect(styled.lines).toEqual(['结论 FAIL ok']);
    const lines = renderToolCardStyledLines(
      card({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }),
      40,
    );
    expect(lines[1]!.plain).toBe('  └ 结论 FAIL ok');
    // `  └ ` 槽 dim [0,4) + FAIL 段（4 + 3 = 7..11）红 16 档真值；结论段与尾段裸
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } },
      { start: 7, end: 11, style: { fg: ansiColor(1) } },
    ]);
  });

  it('单行帽触发弃色：>2000 码点带色行截断改写 → runs 丢弃 null（锚失真防线）', () => {
    const styled = cardBodyStyledOf('\x1b[31m' + 'x'.repeat(CARD_BODY_LINE_MAX_CODEPOINTS + 1) + '\x1b[0m');
    expect(styled.lines).toHaveLength(1);
    expect([...styled.lines[0]!]).toHaveLength(CARD_BODY_LINE_MAX_CODEPOINTS + 1); // 头 1000 + ⋯ + 尾 1000
    expect(styled.runs).toEqual([null]); // 截断面弃色不丢字
  });

  it('行帽 200 保留行 runs 按行携带：头 100 内彩色行保真 + 省略标记行 null + 空游程行归 null', () => {
    const lines = Array.from({ length: CARD_BODY_MAX_LINES + 30 }, (_, i) => (i === 0 ? '\x1b[32m绿\x1b[0m' : `L${i}`));
    const styled = cardBodyStyledOf(lines.join('\n'));
    expect(styled.lines).toHaveLength(CARD_BODY_MAX_LINES + 1); // 头 100 + 标记 + 尾 100
    expect(styled.lines[0]).toBe('绿');
    expect(styled.runs[0]).toEqual([{ start: 0, end: 1, style: { fg: ansiColor(2) } }]); // 保留行携原色
    expect(styled.runs[CARD_BODY_HEAD_LINES]).toBe(null); // 省略标记行（宿主铸入无原色）
    expect(styled.runs[styled.runs.length - 1]).toBe(null); // 无色行（空游程归 null——省内存同形）
  });

  it('护栏转写档 runs 整体丢弃：humanize 改写发生 → 行集变化全 null（弃色不丢字）', () => {
    const guarded =
      '\x1b[31mRED\x1b[0m\n\n[输出 63087 字节超 65536 字节上限，已保尾截断；全文外溢至 /tmp/tool-output-x-abc-1.txt（可用 read/grep 从外溢文件取段）]';
    const styled = cardBodyStyledOf(guarded);
    expect(styled.lines[0]).toBe('⋯ +1 行');
    expect(styled.lines[1]).toBe('RED'); // plain 仍剥后保真
    expect(styled.runs.every((r) => r === null)).toBe(true); // 转写发生 = 整体丢弃
  });

  it('超折宽行按槽宽 columns − 4 折行并经 mapRunsOntoSegment 跨折行保色（R117）', () => {
    const src = '\x1b[31m' + 'x'.repeat(80) + '\x1b[0m';
    const styled = cardBodyStyledOf(src);
    expect(styled.runs[0]).not.toBe(null); // 铸卡位携色（80 码点界内）
    const lines = renderToolCardStyledLines(
      card({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }),
      40,
    );
    // 槽宽 40 − 4 = 36：80 字符折 3 视觉行（36 + 36 + 8）+ 卡头 = 4 行
    expect(lines.length).toBe(4);
    for (const line of lines.slice(1)) {
      expect(line.runs.some((r) => r.style.fg === ansiColor(1))).toBe(true); // 跨折行保色
    }
  });

  it('bodyRuns 缺席回落单色（旧 durable 投影兼容——直灌 body 不携色零炸）', () => {
    const lines = renderToolCardStyledLines(card({ body: ['\x1b[31mRED\x1b[0m'], expanded: true }), 40);
    expect(lines[1]!.plain).toBe('  └ RED'); // 渲染位 wrapTextSegments 内嵌 sanitize 仍剥
    expect(lines[1]!.runs).toEqual([{ start: 0, end: 4, style: { dim: true } }]); // 仅 `  └ ` 槽 dim、正文无 fg
  });

  it('折叠档 dim 并集：彩色行降亮度不丢色（dimWholeRow 并入——fg 维持 + dim 并置）', () => {
    const styled = cardBodyStyledOf('\x1b[31mFAIL\x1b[0m ok');
    const collapsed = renderToolCardStyledLines(card({ body: [...styled.lines], bodyRuns: styled.runs }), 40);
    const bodyLine = collapsed[1]!;
    expect(bodyLine.plain).toBe('  └ FAIL ok');
    expect(bodyLine.runs).toContainEqual({ start: 4, end: 8, style: { fg: ansiColor(1), dim: true } });
  });

  it('bash exec 窗消费 bodyRuns（R17 之一翻锁——修前窗体行零 fg「结构性不消费」必红）：折叠叠 DIM、展开原色', () => {
    const styled = cardBodyStyledOf('\x1b[31mFAIL\x1b[0m');
    const win = renderToolCardStyledLines(
      card({ name: 'bash', body: [...styled.lines], bodyRuns: styled.runs, expanded: true }),
      40,
    );
    const bodyRow = win.find((line) => line.plain.includes('FAIL'))!;
    expect(bodyRow).toBeDefined();
    expect(bodyRow.runs).toContainEqual({ start: 4, end: 8, style: { fg: ansiColor(1) } }); // 展开档原色
    const foldedRow = renderToolCardStyledLines(
      card({ name: 'bash', body: [...styled.lines], bodyRuns: styled.runs }),
      40,
    ).find((line) => line.plain.includes('FAIL'))!;
    expect(foldedRow.runs).toContainEqual({ start: 4, end: 8, style: { fg: ansiColor(1), dim: true } }); // 折叠档叠 DIM
  });

  it('存账净化翻档锁：lines 零 ESC 字节（stripExitCodeHeadLine 对带色头行匹配可靠化）', () => {
    const styled = cardBodyStyledOf('\x1b[31mExit code: 1\x1b[0m\nout line');
    expect(styled.lines).toEqual(['Exit code: 1', 'out line']); // 剥后 plain 首行可正则命中
    expect(styled.lines.join('\n')).not.toContain('\x1b');
    // 无 ESC 输入与 cardBodyOf 逐字节一致（呈现面零漂移的基线形）
    const plain = '普通\n多行\n结果';
    expect([...cardBodyStyledOf(plain).lines]).toEqual([...cardBodyOf(plain)]);
  });

  it('【须修 #3 修前红】30 列宽折叠态 bash 卡含 70 列 URL 单行输出严格裁切到 ≤ 30 列并带省略号，与 +1 行计数自洽', () => {
    const url = 'https://example.com/' + 'a'.repeat(50); // 70 列
    const lines = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: 'echo url',
        body: [url],
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: 'echo url' } }),
      }),
      30,
    );
    const urlRow = lines.find((l) => l.plain.includes('https://'))!;
    expect(urlRow).toBeDefined();
    expect(stringWidth(urlRow.plain)).toBeLessThanOrEqual(30);
    expect(urlRow.plain.endsWith('…')).toBe(true);
    expect(lines.some((l) => l.plain.includes('+1 行'))).toBe(true);
  });
});

describe('规范先行批 3a 回归锁（R113 / R114 / R115 / R117 / R118 / R120）', () => {
  const disposers: Array<() => void> = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  const themeDarkTc = resolveTheme(DARK_PALETTE, 'truecolor');
  const themeLightTc = resolveTheme(LIGHT_PALETTE, 'truecolor');

  it('R113 diff 折叠态：多文件每文件 `  └ path (+n −m)` 子头恒显 + 每文件非 ctx 前 3 行 + Generic `+ 显示详情`、体行无整面 dim', () => {
    const multi = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      ' const c0 = 0;',
      ' const c1 = 1;',
      '-const oldA = 1;',
      '+const newA = 2;',
      ' const c2 = 2;',
      '*** Add File: b.ts',
      '+line1',
      '+line2',
      '+line3',
      '+line4',
      '+line5',
      '*** End Patch',
    ].join('\n');
    const lines = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        diff: true,
        expanded: false,
        body: multi.split('\n'),
        diffStartLines: [1, undefined],
        theme: themeDarkTc,
      }),
      80,
    );
    const plains = lines.map((l) => l.plain);
    expect(plains).toContain('  └ a.ts (+1 −1)');
    expect(plains).toContain('  └ b.ts (+5 −0)');
    // ctx 行不占预览预算（不出现在折叠预览中）
    expect(plains.some((p) => p.includes('const c0'))).toBe(false);
    // b.ts 仅取非 ctx 前 3 行（line1..line3，line4/line5 隐藏）
    expect(plains.some((p) => p.includes('line3'))).toBe(true);
    expect(plains.some((p) => p.includes('line4'))).toBe(false);
    // Generic 披露行 `+ 显示详情`（非 `+N 行` 计数形）
    expect(plains[plains.length - 1]).toBe('    + 显示详情');
    // 折叠体行不整面 dim（仅行号槽 dim）：b.ts 的 `+line1` 内容段不含 dim
    const addRow = lines.find((l) => l.plain.includes('+line1'))!;
    const contentRun = addRow.runs.find((r) => addRow.plain.slice(r.start, r.end).includes('+line1'));
    expect(contentRun?.style.dim).not.toBe(true);
  });

  it('R113 补丁失败卡（patchFailed: true）：头 ` ✗ 补丁应用失败` error bold + `  └ ` 整窗 dim 折叠头 5 行 + 空错误 `  └ （无错误详情）`', () => {
    const errLines = Array.from({ length: 8 }, (_, i) => `诊断行 ${i + 1}`);
    const collapsed = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        status: 'error',
        diff: false,
        patchFailed: true,
        expanded: false,
        body: errLines,
        theme: themeDarkTc,
      }),
      80,
    );
    expect(collapsed[0]!.plain).toBe(' ✗ 补丁应用失败');
    expect(collapsed[0]!.runs[0]).toMatchObject({ style: { fg: themeDarkTc.error, bold: true } });
    expect(collapsed[1]!.plain).toBe('  └ 诊断行 1');
    expect(collapsed[2]!.plain).toBe('    诊断行 2');
    expect(collapsed[5]!.plain).toBe('    诊断行 5');
    expect(collapsed[6]!.plain).toContain('+3 行');
    expect(collapsed.slice(1).every((l) => l.runs.every((r) => r.style.dim === true))).toBe(true);
    const expanded = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        status: 'error',
        diff: false,
        patchFailed: true,
        expanded: true,
        body: errLines,
        theme: themeDarkTc,
      }),
      80,
    );
    expect(expanded).toHaveLength(1 + 8);
    expect(expanded[8]!.plain).toBe('    诊断行 8');
    // 空错误文本兜底
    const empty = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        status: 'error',
        diff: false,
        patchFailed: true,
        expanded: false,
        body: [''],
        theme: themeDarkTc,
      }),
      80,
    );
    expect(empty[1]!.plain).toBe('  └ （无错误详情）');
  });

  it('R114 探索组 display 形与 compact 折叠态（头 3 子行 + 失败组照收敛 + 头行 ` · N 项失败` bold + `, ` dim 串接 + 动词 accent）', () => {
    const sixEntries: ExploringGroupEntry[] = [
      { tool: 'read', args: ['first.ts', 'second.ts'], status: 'success' },
      { tool: 'read', args: ['missing.ts'], status: 'error', exitCode: 1 },
      { tool: 'read', args: ['ok.ts'], status: 'success' },
      { tool: 'grep', args: ['needle', 'src/'], status: 'error', exitCode: 1 },
      { tool: 'grep', args: ['bad', 'src/'], status: 'error', exitCode: 2 },
      { tool: 'find', args: ['*.ts'], status: 'error', exitCode: 1 },
    ];
    // display 形（expanded = true，缺省态）：头行 `• 已探索` 无 ✓/✗ 与总计数，首行 `  └ `、续行 `    `，`, ` dim，动词 accent
    const display = renderToolCardStyledLines(
      card({
        name: 'read',
        brief: '',
        body: [],
        expanded: true,
        theme: themeDarkTc,
        group: { kind: 'exploring', count: 7, entries: sixEntries },
      }),
      80,
    );
    expect(display[0]!.plain).toBe('• 已探索');
    expect(display[0]!.runs).toEqual([
      { start: 0, end: 2, style: { dim: true } },
      { start: 2, end: 5, style: { bold: true } },
    ]);
    expect(display[1]!.plain).toBe('  └ 读取文件 first.ts, second.ts');
    expect(display[2]!.plain).toBe('    读取文件 missing.ts (exit 1)'); // 续行 4 空格非 `  └ `
    // 动词段 accent（终裁 27）
    expect(display[1]!.runs.some((r) => r.style.fg === themeDarkTc.accent)).toBe(true);
    // `, ` 分隔段 dim
    expect(display[1]!.runs.some((r) => display[1]!.plain.slice(r.start, r.end) === ', ' && r.style.dim === true)).toBe(
      true,
    );
    // compact 折叠态（expanded = false）：失败组照收敛，头行 `• 已探索 · 4 项失败` bold + 头 3 子行 + 省略行
    const compact = renderToolCardStyledLines(
      card({
        name: 'read',
        brief: '',
        body: [],
        expanded: false,
        theme: themeDarkTc,
        group: { kind: 'exploring', count: 7, entries: sixEntries },
      }),
      80,
    );
    expect(compact[0]!.plain).toBe('• 已探索 · 4 项失败');
    expect(
      compact[0]!.runs.some((r) => compact[0]!.plain.slice(r.start, r.end) === ' · 4 项失败' && r.style.bold),
    ).toBe(true);
    // 头 3 子行（非尾 3）：first.ts / missing.ts / ok.ts
    expect(compact[1]!.plain).toBe('  └ 读取文件 first.ts, second.ts');
    expect(compact[2]!.plain).toBe('    读取文件 missing.ts (exit 1)');
    expect(compact[3]!.plain).toBe('    读取文件 ok.ts');
    expect(compact[4]!.plain).toContain('+3 行');
    expect(compact).toHaveLength(5);
  });

  it('R115 diff 行号槽（亮板 bg+fg #1f2328 / 暗板 dim）+ 增删去 dim + hunk 块注释 carry + 跨 hunk 清零 + 超 10000 行短路', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      '-const old = 2;',
      '+const new = 3;',
      '*** End Patch',
    ].join('\n');
    // 亮板行号槽 bg #aceebb/#ffcecb + fg #1f2328
    const lightLines = renderToolCardStyledLines(
      card({
        name: 'edit',
        diff: true,
        expanded: true,
        body: patch.split('\n'),
        diffStartLines: [2],
        theme: themeLightTc,
      }),
      80,
    );
    const delGutter = lightLines[1]!.runs.find((r) => lightLines[1]!.plain.slice(r.start, r.end).includes('2'));
    expect(delGutter?.style).toEqual({ fg: colorRgb('#1f2328'), bg: colorRgb('#ffcecb') });
    const addGutter = lightLines[2]!.runs.find((r) => lightLines[2]!.plain.slice(r.start, r.end).includes('2'));
    expect(addGutter?.style).toEqual({ fg: colorRgb('#1f2328'), bg: colorRgb('#aceebb') });
    // 暗板行号槽 dim + del 行锚段语法色无 dim（与 add 行对称）
    const darkLines = renderToolCardStyledLines(
      card({
        name: 'edit',
        diff: true,
        expanded: true,
        body: patch.split('\n'),
        diffStartLines: [2],
        theme: themeDarkTc,
      }),
      80,
    );
    const darkDelGutter = darkLines[1]!.runs.find((r) => darkLines[1]!.plain.slice(r.start, r.end).includes('2'));
    expect(darkDelGutter?.style.dim).toBe(true);
    const darkDelKw = darkLines[1]!.runs.find((r) => r.style.fg === themeDarkTc.codeKeyword);
    expect(darkDelKw).toBeDefined();
    expect(darkDelKw!.style.dim).not.toBe(true);
    // hunk 内块注释 carry 传递（续体行着色）+ 闭注释后恢复 keyword + 跨段（hunk）清零
    const carryPatch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      ' /* 注释头',
      '  * 续体行',
      ' */',
      ' const x = 1;',
      '*** Add File: b.ts',
      ' const fresh = 2;',
      '*** End Patch',
    ].join('\n');
    const carryLines = renderToolCardStyledLines(
      card({
        name: 'edit',
        diff: true,
        expanded: true,
        body: carryPatch.split('\n'),
        diffStartLines: [1, undefined],
        theme: themeDarkTc,
      }),
      80,
    );
    const byText = (needle: string): StyledLine | undefined => carryLines.find((l) => l.plain.includes(needle));
    expect(byText('续体行')!.runs.some((r) => r.style.fg === themeDarkTc.codeComment)).toBe(true); // carry 续体着色
    expect(byText('const x = 1')!.runs.some((r) => r.style.fg === themeDarkTc.codeKeyword)).toBe(true); // 闭注释后恢复
    // 跨段清零：b.ts 段（新 hunk）从 null 起步——若未闭块注释跨段泄漏则 const 会被吃成注释色
    const unclosed = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      ' /* 未闭注释',
      '*** Add File: b.ts',
      ' const fresh = 2;',
      '*** End Patch',
    ].join('\n');
    const unclosedLines = renderToolCardStyledLines(
      card({
        name: 'edit',
        diff: true,
        expanded: true,
        body: unclosed.split('\n'),
        diffStartLines: [1, undefined],
        theme: themeDarkTc,
      }),
      80,
    );
    const freshRow = unclosedLines.find((l) => l.plain.includes('const fresh'))!;
    expect(freshRow.runs.some((r) => r.style.fg === themeDarkTc.codeKeyword)).toBe(true);
    // 超 10 000 行短路退单色
    const hugeLines = [
      '*** Begin Patch',
      '*** Update File: huge.ts',
      ...Array.from({ length: 10_001 }, (_, i) => ` const v${i} = ${i};`),
      '*** End Patch',
    ];
    const hugeOut = renderToolCardStyledLines(
      card({ name: 'edit', diff: true, expanded: true, body: hugeLines, diffStartLines: [1], theme: themeDarkTc }),
      80,
    );
    expect(hugeOut[1]!.runs.every((r) => r.style.fg !== themeDarkTc.codeKeyword)).toBe(true);
  });

  it('R117 通用卡折叠分形：MCP 头 3 行无时长 vs 动态工具尾 3 行携 ` · Nms` + `  └ ` 槽 + 空体 `  └ (无输出)` + Err 前缀', () => {
    const seven = Array.from({ length: 7 }, (_, i) => `行${i + 1}`);
    // MCP 来源（名含 `__`）：头 3 屏行 + `+4 行（ctrl+o 展开）`、无时长段
    const mcp = renderToolCardStyledLines(
      card({ name: 'srv__query', brief: '({"q":"a"})', body: seven, durationMs: 120, expanded: false }),
      60,
    );
    expect(mcp[0]!.plain).not.toContain('120ms');
    expect(mcp[1]!.plain).toBe('  └ 行1');
    expect(mcp[2]!.plain).toBe('    行2');
    expect(mcp[3]!.plain).toBe('    行3');
    expect(mcp[4]!.plain).toBe('    +4 行（ctrl+o 展开）');
    expect(mcp.slice(1).every((l) => l.runs.every((r) => r.style.dim === true))).toBe(true);
    // 动态/插件工具形（非 MCP）：卡头尾 ` · 120ms` dim + `  … 前 4 行已隐` + 尾 3 行
    const dyn = renderToolCardStyledLines(
      card({ name: 'fetch', brief: '({"url":"x"})', body: seven, durationMs: 120, expanded: false }),
      60,
    );
    expect(dyn[0]!.plain).toContain(' · 120ms');
    expect(dyn[1]!.plain).toBe('  … 前 4 行已隐');
    expect(dyn[2]!.plain).toBe('  └ 行5');
    expect(dyn[3]!.plain).toBe('    行6');
    expect(dyn[4]!.plain).toBe('    行7');
    // 空输出（单空串）：`  └ (无输出)`
    const emptyOut = renderToolCardStyledLines(
      card({ name: 'srv__empty', brief: '', body: [''], expanded: false }),
      60,
    );
    expect(emptyOut[1]!.plain).toBe('  └ (无输出)');
    // Err 腿首行「错误：」dim；isError 正文不加前缀（原样紧随标签）——展开态体行正常亮度，
    // 仅标签段 dim（折叠态整窗 dim 并段——标签 dim 由展开态单独锁）
    const errCard = renderToolCardStyledLines(
      card({ name: 'srv__fail', brief: '', status: 'error', body: ['连接超时', '第二行'], expanded: true }),
      60,
    );
    expect(errCard[1]!.plain).toBe('  └ 错误：连接超时');
    expect(errCard[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } }, // `  └ ` 槽 dim
      { start: 4, end: 7, style: { dim: true } }, // `错误：` 标签 dim（正文紧随——无前缀）
    ]);
    expect(errCard[2]!.plain).toBe('    第二行');
    expect(errCard[2]!.runs).toEqual([]); // 正文不加前缀、不 dim
    // 折叠态 ≤ 3 行时整窗 dim
    const errFolded = renderToolCardStyledLines(
      card({ name: 'srv__fail', brief: '', status: 'error', body: ['连接超时', '第二行'], expanded: false }),
      60,
    );
    expect(errFolded[1]!.plain).toBe('  └ 错误：连接超时');
    expect(errFolded.slice(1).every((l) => l.runs.every((r) => r.style.dim === true))).toBe(true);
    // 动态形超 3 行的 Err：尾 3 行窗首行不是卡体首行——不挂「错误：」（标签只落真实首行）
    const errTail = renderToolCardStyledLines(
      card({ name: 'fetch', brief: '', status: 'error', body: ['e1', 'e2', 'e3', 'e4'], expanded: false }),
      60,
    );
    expect(errTail[1]!.plain).toBe('  … 前 1 行已隐');
    expect(errTail[2]!.plain).toBe('  └ e2');
  });

  it('R117 exec 折叠卡头单行超宽整字截断加 `…`（无 `  │ ` 续行）+ 输出全显时出 `+ Show details`', () => {
    const longCmd = 'echo ' + 'a'.repeat(120);
    const lines = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        body: ['Exit code: 0', 'ok'],
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: longCmd } }),
      }),
      80,
    );
    expect(lines[0]!.plain.endsWith('…')).toBe(true);
    expect(stringWidth(lines[0]!.plain)).toBeLessThanOrEqual(80);
    expect(lines.some((l) => l.plain.includes('│'))).toBe(false);
    expect(lines[1]!.plain).toBe('  └ ok');
    expect(lines[2]!.plain).toBe('    + Show details');
  });

  it('R118 工具卡中止态 `⏹` 退役：bash 走 Exited (status 1) / 展开 `✗ (1)`；通用卡走 `• 已中断` red bold + 说明行', () => {
    const bashFolded = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        status: 'aborted',
        exitCode: 1,
        body: ['[EXEC_ABORTED] 命令被打断（协作中止信号）'],
        durationMs: 250,
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: 'sleep 10' }, aborted: true }),
      }),
      60,
    );
    expect(bashFolded[0]!.plain).toBe('• Exited (status 1) sleep 10');
    expect(bashFolded.some((l) => l.plain.includes('⏹'))).toBe(false);
    expect(bashFolded[1]!.plain).toBe('  └ 命令被打断（协作中止信号）'); // [EXEC_ABORTED] 转写为用户面句子
    const bashExpanded = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        status: 'aborted',
        exitCode: 1,
        body: ['[EXEC_ABORTED] 命令被打断（协作中止信号）'],
        durationMs: 250,
        expanded: true,
        renderInput: renderInputOf({ arguments: { command: 'sleep 10' }, aborted: true }),
      }),
      60,
    );
    expect(bashExpanded[bashExpanded.length - 1]!.plain).toBe('✗ (1) • 250ms');
    // 批内未起跑余量合成结果（tools-batch 中止配对——details 仅 {aborted: true} 无合成
    // exitCode）：走通用卡 Interrupted 形而非失败终态（codex 无此腿——非对齐面）
    const batchRest = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '(命令=sleep 10)',
        status: 'aborted',
        body: ['工具批已被打断（run 中止——余量配对收口）'],
        durationMs: 5,
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: 'sleep 10' }, aborted: true }),
      }),
      60,
    );
    expect(batchRest[0]!.plain).toBe('• 已中断 bash(命令=sleep 10)');
    expect(batchRest[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error, bold: true } });
    expect(batchRest[1]!.plain).toBe('  └ 工具返回结果前已中断');
    expect(batchRest.some((l) => l.plain.includes('Exited'))).toBe(false);
    // 通用卡中断形：`• 已中断` red bold + 说明行「工具返回结果前已中断」
    const genAborted = renderToolCardStyledLines(
      card({
        name: 'fetch',
        brief: '({"url":"https://a.test"})',
        status: 'aborted',
        body: ['余量收口'],
        expanded: false,
      }),
      60,
    );
    expect(genAborted[0]!.plain).toContain('• 已中断');
    expect(genAborted[0]!.plain).not.toContain('⏹');
    expect(genAborted[0]!.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error, bold: true } });
    expect(genAborted[1]!.plain).toBe('  └ 工具返回结果前已中断');
  });

  it('R120 插件卡头建议位 face：声明 `{ verb, targetArg }` 渲染 ` ✓ 打开 https://…`，未声明恒形，中止分档归宿主', () => {
    disposers.push(
      registerToolRenderer('web_open', {
        face: { verb: '打开', targetArg: 'url' },
      }),
    );
    const styled = renderToolCardStyledLines(
      card({
        name: 'web_open',
        brief: '({"url":"https://example.com"})',
        body: ['ok'],
        renderInput: renderInputOf({ arguments: { url: 'https://example.com' } }),
      }),
      80,
    );
    expect(styled[0]!.plain).toBe(' ✓ 打开 https://example.com');
    expect(styled[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } });
    // 中止分档仍归宿主裁决（face 不覆盖 Interrupted）
    const aborted = renderToolCardStyledLines(
      card({
        name: 'web_open',
        status: 'aborted',
        brief: '',
        body: [],
        renderInput: renderInputOf({ arguments: { url: 'https://example.com' }, aborted: true }),
      }),
      80,
    );
    expect(aborted[0]!.plain).toContain('• 已中断');
  });

  it('【乙 B3 修前红】R117 MCP transportError=true 即使 renderInput.isError=true 仍前缀「错误：」dim，工具自身 isError 无前缀', () => {
    const transportErr = renderToolCardStyledLines(
      card({
        name: 'srv__ping',
        brief: '({})',
        status: 'error',
        body: ['MCP 服务器 srv 已断开'],
        expanded: true,
        renderInput: renderInputOf({ isError: true }),
        transportError: true,
      }),
      80,
    );
    expect(transportErr[1]!.plain).toBe('  └ 错误：MCP 服务器 srv 已断开');
    expect(transportErr[1]!.runs).toContainEqual({ start: 4, end: 7, style: { dim: true } });

    const toolErr = renderToolCardStyledLines(
      card({
        name: 'srv__ping',
        brief: '({})',
        status: 'error',
        body: ['参数非法'],
        expanded: true,
        renderInput: renderInputOf({ isError: true }),
      }),
      80,
    );
    expect(toolErr[1]!.plain).toBe('  └ 参数非法');
  });

  it('【乙 M2 修前红】R121 exec 折叠/展开、通用卡与补丁失败卡统一以 startColumn: 4 计 tab 宽', () => {
    // 1. exec 折叠态：`\tx` 在 4 列槽后宽 = 4 + 4 + 1 = 9 ≤ 10 不裁切（无 +1 行）；
    //    `abcd\tx` 在 4 列槽后宽 = 4 + 4 + 8 + 1 = 17 > 16 必裁切（有 +1 行）
    const noClip = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        body: ['Exit code: 0', '\tx'],
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: 'cmd' } }),
      }),
      10,
    );
    expect(noClip.some((l) => l.plain.includes('+1 行'))).toBe(false);

    const clipped = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        body: ['Exit code: 0', 'abcd\tx'],
        expanded: false,
        renderInput: renderInputOf({ arguments: { command: 'cmd' } }),
      }),
      16,
    );
    expect(clipped.some((l) => l.plain.includes('+1 行'))).toBe(true);

    // 2. exec 展开态：`\tabcdef` 在 columns=14（slotWidth=10, startColumn=4）下单行不折
    const expandedExec = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        body: ['Exit code: 0', '\tabcdef'],
        expanded: true,
        renderInput: renderInputOf({ arguments: { command: 'cmd' } }),
      }),
      14,
    );
    expect(expandedExec.map((l) => l.plain)).toEqual(['$ cmd', '  └ \tabcdef']);

    // 3. 通用卡展开态与补丁失败卡：`\tabcdef` @ columns=14 单行不折
    const generic = renderToolCardStyledLines(
      card({
        name: 'srv__echo',
        brief: '',
        body: ['\tabcdef'],
        expanded: true,
      }),
      14,
    );
    expect(generic.slice(1).map((l) => l.plain)).toEqual(['  └ \tabcdef']);

    const patchFail = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        status: 'error',
        diff: false,
        patchFailed: true,
        body: ['\tabcdef'],
        expanded: true,
      }),
      14,
    );
    expect(patchFail.slice(1).map((l) => l.plain)).toEqual(['  └ \tabcdef']);
  });

  it('【乙 M4 修前红】R115 词级对 diff 行符号列 `-`/`+` 在 16 色与真彩下均保留 diff 前景色', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      '-const old = 2;',
      '+const new = 3;',
      '*** End Patch',
    ].join('\n');
    // 真彩（有行 bg）：del 行 `-` 为 diffRemoved + diffRemovedBg，add 行 `+` 为 diffAdded + diffAddedBg
    const themeTc = resolveTheme(DARK_PALETTE, 'truecolor');
    const tcLines = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        diff: true,
        expanded: true,
        body: patch.split('\n'),
        diffStartLines: [3],
        theme: themeTc,
      }),
      80,
    );
    expect(tcLines[1]!.runs).toContainEqual({
      start: 6,
      end: 7,
      style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg },
    });
    expect(tcLines[2]!.runs).toContainEqual({
      start: 6,
      end: 7,
      style: { fg: themeTc.diffAdded, bg: themeTc.diffAddedBg },
    });
    // 16 色（无行 bg）：del 行 `-` 为 diffRemoved，add 行 `+` 为 diffAdded
    const c16Lines = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        diff: true,
        expanded: true,
        body: patch.split('\n'),
        diffStartLines: [3],
        theme: DEFAULT_THEME,
      }),
      80,
    );
    expect(c16Lines[1]!.runs).toContainEqual({ start: 6, end: 7, style: { fg: DEFAULT_THEME.diffRemoved } });
    expect(c16Lines[2]!.runs).toContainEqual({ start: 6, end: 7, style: { fg: DEFAULT_THEME.diffAdded } });
  });

  it('【乙 N3 修前红】R118 工具卡任何兜底路径均不出现已退役的 ⏹ 符号', () => {
    // bash status='aborted' + exitCode=1 但 arguments.command 缺席（回落通用头）也不出现 ⏹
    const fallback = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        status: 'aborted',
        exitCode: 1,
        body: ['命令被打断'],
        expanded: false,
      }),
      60,
    );
    expect(fallback.some((l) => l.plain.includes('⏹'))).toBe(false);
  });
});

describe('显式解绑后的省略行提示（Wave 8 R152 ① / 07 篇 L253 落码注⑥——显示消费位认空键名、不回退册缺省）', () => {
  it('toggleHint 空串 = 已解绑 → 省略行不出键名段（修前回退册缺省键名「ctrl+x o」——键已不工作）：MCP 头 3 / exec 输出窗 / diff 非段形截断窗三消费位', () => {
    const seven = Array.from({ length: 7 }, (_, i) => `行${i + 1}`);
    const mcp = renderToolCardStyledLines(
      card({ name: 'srv__query', brief: '({"q":"a"})', body: seven, toggleHint: '' }),
      60,
    );
    expect(mcp[4]!.plain).toBe('    +4 行');
    const exec = renderToolCardStyledLines(
      card({
        name: 'bash',
        body: ['1', '2', '3', '4', '5'],
        renderInput: renderInputOf({ arguments: { command: 'a'.repeat(80) } }),
        toggleHint: '',
      }),
      40,
    );
    expect(exec.at(-1)!.plain).toBe('    +2 行');
    const diffFallback = renderToolCardStyledLines(
      card({ name: 'edit', brief: '(patch)', diff: true, body: seven, toggleHint: '' }),
      60,
    );
    const joined = diffFallback.map((l) => l.plain).join('\n');
    expect(joined).toContain('⋯（已省 3 行）');
    expect(joined).not.toContain('展开');
  });

  it('toggleHint 缺席 = 未注入 → 仍回退册缺省首键（直调面零回归——与已解绑可区分）', () => {
    const seven = Array.from({ length: 7 }, (_, i) => `行${i + 1}`);
    const absent = card({ name: 'srv__query', brief: '({"q":"a"})', body: seven });
    delete (absent as { toggleHint?: string }).toggleHint;
    const lines = renderToolCardStyledLines(absent, 60);
    const defaultKey = ACTION_CATALOG.find((d) => d.id === 'tools.toggle-expand')!.keys[0]!;
    expect(lines[4]!.plain).toBe(`    +4 行（${defaultKey} 展开）`);
  });
});

/**
 * 主题 × 状态合流批——消费位迁单源工厂锁（07 篇 L207 R82 批注「status 消费位恒
 * bold，diff 增删前景无 bold」+「readableColorOn」；一位一把锁）：
 * - statusStyle（恒 bold）位：通用卡头 ✓／✗、exec 成功标记符、exec 展开收尾符号、
 *   补丁失败卡头、中断卡头——终端色板位 2／1 且恒 bold；自定义板显式 success /
 *   error 覆写在消费位仍生效（既有「自定义主题显式 rgb 仍生效」律）；
 * - diffColor（无 bold）位：diff 档段几何体增删前景读 diffAdded / diffRemoved 键
 *   （自定义板 diff 两键覆写独立于 success / error——不串键）且无 bold 属性位；
 * - readableColorOn 位：卡面带在场时次要行（secondary）与 error 行前景对卡面底
 *   对比校正（不足 4.5 换可读色）；色板位原样保留。
 */
describe('主题 × 状态合流批：消费位迁单源工厂（statusStyle / diffColor / readableColorOn）', () => {
  /** 自定义板：success / error 显式 rgb（与内置 ANSI 2 / 1 异值——覆写可辨） */
  const customStatus = resolveTheme(
    overlayBoard(DARK_PALETTE, { success: { r: 1, g: 2, b: 3 }, error: { r: 4, g: 5, b: 6 } }),
    'truecolor',
  );

  it('statusStyle 位之一——通用卡头 ✓／✗ 符号：恒 bold + 取主题 success / error（内置 ANSI 2／1 全档；自定义板覆写在消费位生效）', () => {
    for (const theme of [DEFAULT_THEME, resolveTheme(DARK_PALETTE, '256'), resolveTheme(LIGHT_PALETTE, 'truecolor')]) {
      const ok = renderToolCardStyledLines(card({ theme }), 40)[0]!;
      expect(ok.runs[0]).toEqual({ start: 0, end: 2, style: { fg: theme.success, bold: true } });
      const bad = renderToolCardStyledLines(card({ theme, status: 'error' }), 40)[0]!;
      expect(bad.runs[0]).toEqual({ start: 0, end: 2, style: { fg: theme.error, bold: true } });
    }
    expect(DEFAULT_THEME.success).toBe(ansiColor(2));
    expect(DEFAULT_THEME.error).toBe(ansiColor(1));
    const okCustom = renderToolCardStyledLines(card({ theme: customStatus }), 40)[0]!;
    expect(okCustom.runs[0]).toEqual({ start: 0, end: 2, style: { fg: colorRgb('#010203'), bold: true } });
    const badCustom = renderToolCardStyledLines(card({ theme: customStatus, status: 'error' }), 40)[0]!;
    expect(badCustom.runs[0]).toEqual({ start: 0, end: 2, style: { fg: colorRgb('#040506'), bold: true } });
  });

  it('statusStyle 位之二——exec 卡头成功标记符 `•`：success 色 bold（失败腿维持无前景色 bold——R28 律不迁）', () => {
    const lines = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        renderInput: renderInputOf({ arguments: { command: 'ls' } }),
      }),
      60,
    );
    expect(lines[0]!.plain).toBe('• Ran ls');
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.success, bold: true } });
    const custom = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        theme: customStatus,
        renderInput: renderInputOf({ arguments: { command: 'ls' } }),
      }),
      60,
    );
    expect(custom[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { fg: colorRgb('#010203'), bold: true } });
  });

  it('statusStyle 位之三——exec 展开收尾符号 `✓ (N)` / `✗ (N)`：恒 bold + 取主题 success / error', () => {
    const okLine = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        durationMs: 250,
        expanded: true,
        renderInput: renderInputOf({ arguments: { command: 'ls' } }),
      }),
      60,
    );
    const ok = okLine[okLine.length - 1]!;
    expect(ok.plain).toBe('✓ • 250ms');
    expect(ok.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.success, bold: true } });
    const badLine = renderToolCardStyledLines(
      card({
        name: 'bash',
        brief: '',
        status: 'error',
        durationMs: 250,
        body: ['Exit code: 1', 'boom'],
        expanded: true,
        renderInput: renderInputOf({ arguments: { command: 'ls' } }),
      }),
      60,
    );
    const bad = badLine[badLine.length - 1]!;
    expect(bad.plain).toBe('✗ (1) • 250ms');
    expect(bad.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.error, bold: true } });
  });

  it('statusStyle 位之四——补丁失败卡头 `✗ 补丁应用失败` 与中断卡头 `• 已中断`：error 色 bold（自定义板覆写随行）', () => {
    const patch = renderToolCardStyledLines(
      card({ patchFailed: true, status: 'error', name: 'edit', body: ['hunk 失败'] }),
      60,
    )[0]!;
    expect(patch.plain).toBe(' ✗ 补丁应用失败');
    expect(patch.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.error, bold: true } });
    expect(patch.runs[1]).toEqual({ start: 3, end: 9, style: { fg: DEFAULT_THEME.error, bold: true } });
    const custom = renderToolCardStyledLines(
      card({ patchFailed: true, status: 'error', name: 'edit', body: ['hunk 失败'], theme: customStatus }),
      60,
    )[0]!;
    expect(custom.runs[0]).toEqual({ start: 0, end: 2, style: { fg: colorRgb('#040506'), bold: true } });
    const interrupted = renderToolCardStyledLines(card({ status: 'aborted', theme: customStatus }), 60)[0]!;
    expect(interrupted.plain).toBe('• 已中断 读取文件(path)');
    expect(interrupted.runs[0]).toEqual({ start: 0, end: 5, style: { fg: colorRgb('#040506'), bold: true } });
  });

  it('diffColor 位——diff 档段几何体增删前景：读 diffAdded / diffRemoved 键（自定义板 diff 两键独立覆写、不串 success / error）且无 bold', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: a.zz',
      ' const same = 1;',
      '-const old = 2;',
      '+const new = 3;',
      '*** End Patch',
    ].join('\n');
    const custom = resolveTheme(
      overlayBoard(DARK_PALETTE, {
        success: { r: 1, g: 2, b: 3 },
        error: { r: 4, g: 5, b: 6 },
        diffAdded: { r: 10, g: 200, b: 10 },
        diffRemoved: { r: 200, g: 10, b: 10 },
      }),
      'truecolor',
    );
    const lines = renderToolCardStyledLines(
      card({
        name: 'edit',
        brief: '(patch)',
        diff: true,
        expanded: true,
        body: patch.split('\n'),
        diffStartLines: [3],
        theme: custom,
      }),
      120,
    );
    const styled = lines.flatMap((l) => l.runs.map((run) => run.style));
    // 增删前景 = diff 两键值（修前红锚若改读 success / error：#010203 / #040506 在场即红）
    expect(styled).toContainEqual({ fg: custom.diffAdded });
    expect(styled).toContainEqual({ fg: custom.diffRemoved });
    expect(styled.some((s) => s.fg === custom.success || s.fg === custom.error)).toBe(false);
    // 无 bold 律：增删前景游程恒不带 bold
    for (const s of styled) {
      if (s.fg === custom.diffAdded || s.fg === custom.diffRemoved) expect(s.bold).toBeUndefined();
    }
    // 卡头计数括号 `(+1 −1)` 两段同走 diff 两键
    const head = lines[0]!;
    expect(head.plain).toContain('(+1 −1)');
    expect(head.runs.map((r) => r.style.fg)).toEqual(expect.arrayContaining([custom.diffAdded, custom.diffRemoved]));
  });

  it('readableColorOn 位——卡面带在场：error 行与次要行前景对卡面底对比校正（不足 4.5 换可读色）；色板位与无带形原样', () => {
    // 探测底 (100,100,100) → dark 混白 8% 铸 toolCardBg = #707070；自定义 error / secondary
    // 取与卡面带同明暗的中灰（对比 1.0——必校正）
    const probe = { r: 100, g: 100, b: 100 };
    const lowContrast = resolveTheme(
      overlayBoard(DARK_PALETTE, { error: { r: 112, g: 112, b: 112 }, secondary: { r: 112, g: 112, b: 112 } }),
      'truecolor',
      probe,
    );
    expect(lowContrast.toolCardBg).toBe(colorRgb('#707070'));
    // error 行：补丁失败卡头（恒 bold 前景校正——bold 不丢）
    const patch = renderToolCardStyledLines(
      card({ patchFailed: true, status: 'error', name: 'edit', body: ['hunk 失败'], theme: lowContrast }),
      60,
    )[0]!;
    expect(patch.runs[0]!.style.bold).toBe(true);
    expect(patch.runs[0]!.style.fg).not.toBe(lowContrast.error);
    expect(
      contrastRatio(
        rgbChannels(colorRgb(patch.runs[0]!.style.fg as string)),
        rgbChannels(colorRgb(lowContrast.toolCardBg as string)),
      ),
    ).toBeGreaterThanOrEqual(4.5);
    // 次要行：bash 中止回落通用头的 ✓ 位（secondary bold——前景校正、bold 保留）
    const aborted = renderToolCardStyledLines(
      card({ name: 'bash', brief: '', status: 'aborted', exitCode: 1, theme: lowContrast }),
      60,
    )[0]!;
    expect(aborted.runs[0]!.style.bold).toBe(true);
    expect(aborted.runs[0]!.style.fg).not.toBe(lowContrast.secondary);
    expect(
      contrastRatio(
        rgbChannels(colorRgb(aborted.runs[0]!.style.fg as string)),
        rgbChannels(colorRgb(lowContrast.toolCardBg as string)),
      ),
    ).toBeGreaterThanOrEqual(4.5);
    // 无带形（16 档 / 探测缺席）：前景原样、零校正
    const plain = renderToolCardStyledLines(
      card({ patchFailed: true, status: 'error', name: 'edit', body: ['hunk 失败'], theme: DEFAULT_THEME }),
      60,
    )[0]!;
    expect(plain.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.error, bold: true } });
    // 色板位原样保留：探测在场但 error 为终端色板位（内置 ANSI 1）→ 不校正
    const paletteKept = resolveTheme(DARK_PALETTE, 'truecolor', probe);
    const kept = renderToolCardStyledLines(
      card({ patchFailed: true, status: 'error', name: 'edit', body: ['hunk 失败'], theme: paletteKept }),
      60,
    )[0]!;
    expect(kept.runs[0]).toEqual({
      start: 0,
      end: 2,
      style: { fg: ansiColor(1), bold: true, bg: paletteKept.toolCardBg },
    });
    // 探索组失败卡体三处 onCardFace 位（✗ 前缀 / (exit N) 尾标 / 诊断行 `    └ ...`）：
    // 卡面带在场且自定义 error 低对比时三处前景均校正至对比 >= 4.5
    const exploring = renderToolCardStyledLines(
      card({
        name: 'read',
        expanded: true,
        theme: lowContrast,
        group: {
          kind: 'exploring',
          count: 2,
          entries: [
            { tool: 'read', args: ['a.ts'], status: 'error', errorFirstLine: 'permission denied' },
            { tool: 'grep', args: ['foo'], status: 'error', exitCode: 2 },
          ],
        },
      }),
      80,
    );
    // exploring[0] = 头行 `• 已探索`；[1] = `  └ ✗ 读取 a.ts`；[2] = `    └ permission denied`；[3] = `    搜索 foo (exit 2)`
    const markLine = exploring.find((l) => l.plain.includes('✗ '));
    const diagLine = exploring.find((l) => l.plain.includes('permission denied'));
    const exitLine = exploring.find((l) => l.plain.includes('(exit 2)'));
    expect(markLine).toBeDefined();
    expect(diagLine).toBeDefined();
    expect(exitLine).toBeDefined();
    const markStart = markLine!.plain.indexOf('✗ ');
    const markRun = markLine!.runs.find((r) => r.start === markStart && r.end === markStart + 2);
    const diagRun = diagLine!.runs.find((r) => r.start === 0 && r.end === diagLine!.plain.length);
    const exitStart = exitLine!.plain.indexOf(' (exit 2)');
    const exitRun = exitLine!.runs.find((r) => r.start === exitStart && r.end === exitLine!.plain.length);
    for (const run of [markRun, diagRun, exitRun]) {
      expect(run).toBeDefined();
      expect(run!.style.bg).toBe(lowContrast.toolCardBg);
      expect(run!.style.fg).not.toBe(lowContrast.error);
      expect(
        contrastRatio(
          rgbChannels(colorRgb(run!.style.fg as string)),
          rgbChannels(colorRgb(lowContrast.toolCardBg as string)),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
