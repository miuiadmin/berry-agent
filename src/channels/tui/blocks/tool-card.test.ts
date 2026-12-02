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
import { ansiColor, colorRgb, stringWidth } from '../../engine/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';
import { registerToolRenderer } from '../../renderers.js';
import { styledLineToAnsi, type StyledLine } from '../backend/ansi-rows.js';
import { renderBlockLines, type TranscriptBlock } from '../backend/transcript.js';
import {
  CARD_BODY_HEAD_LINES,
  CARD_BODY_LINE_MAX_CODEPOINTS,
  CARD_BODY_MAX_LINES,
  CARD_PREVIEW_LINES,
  capLongLine,
  cardBodyOf,
  cardBodyStyledOf,
  DIFF_BODY_MAX_LINES,
  diffBodyOf,
  isBuiltinToolName,
  renderToolCardStyledLines,
  toolDisplayName,
  type ExploringGroupEntry,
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

  it('error / aborted 卡头分档：✗ error 色 / ⏹ secondary（次文同档弱存在感）', () => {
    const err = renderToolCardStyledLines(card({ status: 'error' }), 40)[0]!;
    expect(err.plain).toContain('✗');
    expect(err.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.error } });
    const aborted = renderToolCardStyledLines(card({ status: 'aborted' }), 40)[0]!;
    expect(aborted.plain).toContain('⏹');
    expect(aborted.runs[0]).toMatchObject({ style: { fg: DEFAULT_THEME.secondary } });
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
    // 折行无损：续行槽内文本直接拼回即原简述（折点吞空格/跳空格只影响空白——归一后逐字等）
    expect(
      lines
        .slice(1)
        .map((l) => l.plain.slice(4))
        .join('')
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
    const lines = renderToolCardStyledLines(card({ theme: probed, body: ['行一', '', '行三'] }), 40);
    const empty = lines.find((line) => line.plain === '');
    expect(empty).toBeDefined();
    expect(empty!.runs).toEqual([]); // 空行无带——user 块包夹空行同形
    // 缺省主题 = dark@16 无探测 → toolCardBg undefined → 零 bg 游程（回落恒在）
    expect(renderToolCardStyledLines(card({}), 40)[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } },
      { start: 7, end: 13, style: { dim: true } },
    ]);
  });

  it('组卡收敛行同律铺底（洞补 + bold 段并入——出口统一施加变体零遗漏；⑤ 折叠收敛单行）', () => {
    const group = renderToolCardStyledLines(
      card({
        theme: probed,
        group: {
          kind: 'exec',
          count: 2,
          commands: [
            { command: 'ls', status: 'success' },
            { command: 'pwd', status: 'success' },
          ],
        },
      }),
      40,
    );
    // ⑤ 收敛单行 ` • Ran 2 commands · ctrl+o 展开`：• 段（最差态色）、洞、
    // Ran bold 段、中段洞、` · hint 展开` dim 段——五游程全 bg（无终态符号位）
    expect(group).toHaveLength(1);
    expect(group[0]!.plain).toBe(' • Ran 2 commands · ctrl+o 展开');
    expect(group[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: probed.success, bg: probed.toolCardBg } },
      { start: 2, end: 3, style: { bg: probed.toolCardBg } },
      { start: 3, end: 6, style: { bold: true, bg: probed.toolCardBg } },
      { start: 6, end: 17, style: { bg: probed.toolCardBg } },
      { start: 17, end: 29, style: { dim: true, bg: probed.toolCardBg } },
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
  it('折叠 = 中段截断预览（头 2 + 省略行 + 尾 2——UX 五问题批⑤）且整面 dim；展开 = 全量正常亮度', () => {
    const body = Array.from({ length: 12 }, (_, i) => `第 ${i} 行`);
    const collapsed = renderToolCardStyledLines(card({ body }), 40);
    expect(collapsed).toHaveLength(1 + CARD_PREVIEW_LINES); // 卡头 + 总帽 5
    // 中段截断形：头 2（首行在场——修前尾滑窗只见尾）+ 省略行 + 尾 2
    expect(collapsed[1]!.plain).toBe('第 0 行');
    expect(collapsed[2]!.plain).toBe('第 1 行'); // 头 2 次行
    expect(collapsed[3]!.plain).toContain('已省 8 行'); // 12 - 4 = 8 行省略
    expect(collapsed[3]!.plain).toContain('ctrl+o'); // 展开键提示（真键位随册）
    expect(collapsed[collapsed.length - 1]!.plain).toBe('第 11 行'); // 尾 2 末行
    expect(collapsed.slice(1).every((l) => l.runs.every((r) => r.style.dim === true))).toBe(true); // 预览 dim
    const expanded = renderToolCardStyledLines(card({ body, expanded: true }), 40);
    expect(expanded).toHaveLength(1 + 12);
    expect(expanded.slice(1).every((l) => l.runs.every((r) => r.style.dim !== true))).toBe(true);
  });

  it('折叠预览行数 ≤ 帽时原样全显（无省略行）', () => {
    const collapsed = renderToolCardStyledLines(card({ body: ['仅一行'] }), 40);
    expect(collapsed.map((l) => l.plain)).toEqual([' ✓ 读取文件(path)', '仅一行']);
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

  it('行几何：4 空格缩进 + 右对齐行号槽 + 符号列（ctx 双计数同进、del 旧侧/add 新侧）', () => {
    const lines = renderToolCardStyledLines(diffCard(), 80);
    // startLine=2：ctx 显 2；对行 del 旧侧 3 / add 新侧 3；孤 del 旧侧 4
    expect(lines[1]!.plain).toBe('    2  const same = 1;'); // ctx 符号列空格
    expect(lines[2]!.plain).toBe('    3 -const old = 2;');
    expect(lines[3]!.plain).toBe('    3 +const new = 3;');
    expect(lines[4]!.plain).toBe('    4 -孤行删除');
    expect(lines[1]!.runs).toEqual([]); // ctx 行裸（未知扩展名零语法——39 轮件 I 维持现状）
  });

  it('bg 双通道：del/add 行 fillBg 色带 + 文本 extent 内 runs 并 bg', () => {
    expect(themeTc.diffAddedBg).toEqual(colorRgb('#213a2b'));
    expect(themeTc.diffRemovedBg).toEqual(colorRgb('#4a221d'));
    const lines = renderToolCardStyledLines(diffCard(), 80);
    // 对行 del：词级变字段段 fg + 洞补裸 bg（gutter/sign/锚段）+ fillBg 尾腿铺屏宽
    expect(lines[2]!.fillBg).toBe(themeTc.diffRemovedBg);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 13, style: { bg: themeTc.diffRemovedBg } }, // gutter+sign+'const '（洞补）
      { start: 13, end: 16, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } }, // 'old'
      { start: 16, end: 19, style: { bg: themeTc.diffRemovedBg } }, // ' = '
      { start: 19, end: 21, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } }, // '2;'
    ]);
    expect(lines[3]!.fillBg).toBe(themeTc.diffAddedBg);
    expect(lines[4]!.fillBg).toBe(themeTc.diffRemovedBg);
    // 孤立 del 整行红（R4 前景律维持）+ bg 并入（'    4 -孤行删除' = 11 units）
    expect(lines[4]!.runs).toEqual([
      { start: 0, end: 11, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
  });

  it('bg 缺席腿：16 档降采 bg 键缺席 → 前景独行可读（无 fillBg、runs 无 bg）', () => {
    // DEFAULT_THEME = 16 档解析（bg 键降采缺席——resolve 件设计）；fg 键仍在
    expect(DEFAULT_THEME.diffAddedBg).toBeUndefined();
    expect(DEFAULT_THEME.diffRemoved).toBeDefined();
    const lines = renderToolCardStyledLines(diffCard({ theme: DEFAULT_THEME }), 80);
    expect(lines[2]!.fillBg).toBeUndefined();
    expect(lines[2]!.runs).toEqual([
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
  });

  it('失败卡：通用头维持（✗ 符号位保留——失败可见性优先）+ 行号槽整列空白（诚实缺席）', () => {
    const lines = renderToolCardStyledLines(diffCard({ status: 'error', diffStartLines: undefined }), 80);
    expect(lines[0]!.plain).toBe(' ✗ 编辑文件(patch)');
    // 无 startLines：行号槽空（gutter 空槽 1 + 分隔 1）符号列照常——前缀 6 空格
    expect(lines[2]!.plain).toBe('      -const old = 2;');
    expect(lines[3]!.plain).toBe('      +const new = 3;');
  });

  it('折叠档 fillBg 保形（挖掘 29 轮件 1 修前红：addDim 重建行对象丢 fillBg——diff 行自持 bg 面被卡面覆写）：整面 dim 并入 + fillBg 尾腿透传 + withCardBg 整行跳过', () => {
    // 长补丁（体 > CARD_PREVIEW_LINES=5 触发 previewWindow 头 2 + 省略 + 尾 2）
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
    // 折叠窗 = 头 2 体行 + 省略行 + 尾 2 体行（+ 卡头）；头 2 = ctx0 / del0
    expect(lines).toHaveLength(6);
    expect(lines[2]!.plain).toBe('    4 -const del0 = 0;'); // 窗首 del 行（防空洞断言——startLine=3：ctx0=3、del0=4）
    // 修前红位：addDim 丢 fillBg → withCardBg 以卡面 bg 覆写（diff 局部覆盖律破）
    expect(lines[2]!.fillBg).toBe(themeTc.diffRemovedBg);
    // 整面 dim 并入（折叠预览档语义保持——fg 段携 dim；'del0' 词级变字段段 13..17）
    expect(lines[2]!.runs).toContainEqual({
      start: 13,
      end: 17,
      style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg, dim: true },
    });
    // 尾 2 = add1（add 行）同律保形
    expect(lines[5]!.fillBg).toBe(themeTc.diffAddedBg);
    // 省略行（marker）无 fillBg——dim 单游程（省略行非 diff 行）
    expect(lines[3]!.plain).toContain('已省 2 行'); // 体 6 行 − 窗 4（头 2 + 尾 2）= 省略 2
    expect(lines[3]!.fillBg).toBeUndefined();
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

  it('超宽硬折行：内容列硬切 + 续行对齐内容列 + 游程跨折行边界保留（整字截断退役）', () => {
    const long = ['*** Begin Patch', '*** Update File: w.ts', '-' + 'a'.repeat(15), '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(diffCard({ body: long.split('\n'), diffStartLines: [1] }), 20);
    // 内容列宽 = 20 − 7 = 13：首行 13 a + 续行 2 a（续行 = 4 空格 + 空号槽 1 + 2 空格对齐内容列）
    expect(lines[1]!.plain).toBe('    1 -' + 'a'.repeat(13));
    expect(lines[2]!.plain).toBe('       ' + 'a'.repeat(2));
    // 孤立 del 整行红跨折行保留 + bg 色带随折行延伸
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 20, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 9, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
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

  it('词级对锚段：del 行 same 段语法+dim / add 行语法无 dim / 变段维持 diff 色（修前红——锚段恒裸）', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: a.ts',
      '-const old = 2;',
      '+const new = 3;',
      '*** End Patch',
    ].join('\n');
    const lines = renderToolCardStyledLines(synCard({ body: patch.split('\n') }), 80);
    // del 行：same 段 'const ' 语法 keyword 叠 dim（codex overlay 同律）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeKeyword && r.style.dim === true)).toBe(true);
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
    // 无扩展名孤行整行红维持（languageForPath 缺席零行为变）
    expect(bareLines[1]!.runs).toEqual([
      { start: 0, end: 8, style: { fg: themeTc.diffRemoved, bg: themeTc.diffRemovedBg } },
    ]);
  });

  it('块注释续行裸（单行 tokenize 局限在案锁——carry 态不入卡面单行路）', () => {
    const patch = ['*** Begin Patch', '*** Update File: a.ts', ' /* 注释头', '  * 续体行', '*** End Patch'].join('\n');
    const lines = renderToolCardStyledLines(synCard({ body: patch.split('\n') }), 80);
    // 首行块注释开场 → comment 色；续体行单行 tokenize 无 carry → 裸（局限锁）
    expect(lines[1]!.runs.some((r) => r.style.fg === themeTc.codeComment)).toBe(true);
    expect(lines[2]!.runs).toEqual([]);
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
    // 卡体 = 插件行集非宿主缺省体
    expect(withPlugin.slice(1).map((line) => line.plain)).toEqual(['插件行一', '插件行二']);
    expect(hostOnly.slice(1).map((line) => line.plain)).toEqual(['宿主体']);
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
    expect(lines.slice(1).map((line) => line.plain)).toEqual(['宿主']);
  });

  it('折叠预览 N=5 与卡体帽 200 行对插件行集同律（件 B 头尾化——头 100 + 标记 + 尾 100）', () => {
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
    // 折叠档 = 卡头 + 尾 5 视觉行且整面 dim（同宿主卡体律）
    const collapsed = renderToolCardStyledLines(
      card({ name: 'plug_cap', body: [], expanded: false, renderInput: renderInputOf() }),
      40,
    );
    expect(collapsed).toHaveLength(1 + CARD_PREVIEW_LINES);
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

  it('tab 语义展开全域缺省 2 维持（diff 位 4 档不外溢——卡头名 2 档）', () => {
    const lines = renderToolCardStyledLines(card({ name: 'a\tb', brief: '' }), 40);
    expect(lines[0]!.plain).toContain('a  b'); // 卡头名 tab → 2 空格（全域缺省档）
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

  it('中止腿：⏹ secondary + Ran（三态未列中止——R4 中止非失败显式分档，专符维持；`$ ` 同退役）', () => {
    const lines = renderToolCardStyledLines(bashCard('echo hi', { status: 'aborted' }), 40);
    expect(lines[0]!.plain).toBe('⏹ Ran echo hi'); // 列 0 起（与 `•` 同轴——卡头无左缘空格）
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.secondary } });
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

  it('单行超宽折叠态：首行 + `  │ ` 续行 1 行 + 溢出省略行（折行帽 2——⑦ 维持）；展开态 detailed 形命令全量', () => {
    // 宽 19：首行预算 19−6=13（`• Ran ` 前缀让位）、续行预算 19−4=15：'a'×10+'bbb' 首行 +
    // 余量 'b'×13+'cccc' 续 2 行（'b'×13+'cc' / 'cc'）→ 帽 2 收口省 1 行
    const command = 'a'.repeat(10) + 'b'.repeat(16) + 'cccc';
    const folded = renderToolCardStyledLines(bashCard(command), 19);
    expect(folded.map((l) => l.plain)).toEqual([
      '• Ran ' + 'a'.repeat(10) + 'bbb',
      '  │ ' + 'b'.repeat(13) + 'cc', // 续行 │ 轨道线（⑦ 窄槽宽 15）
      '  │ ⋯ +1 行',
      '  └ (no output)',
      '    + Show details', // 命令详情被帽（非输出类详情）→ Generic 折叠控件
    ]);
    expect(folded[1]!.runs[0]).toEqual({ start: 0, end: 4, style: { dim: true } }); // │ 槽前缀 dim（⑦）
    expect(folded[1]!.runs.some((r) => r.style.bold === true)).toBe(false); // 续行无动词段
    expect(folded[2]!.runs).toEqual([{ start: 0, end: '  │ ⋯ +1 行'.length, style: { dim: true } }]);
    const expanded = renderToolCardStyledLines(bashCard(command, { expanded: true }), 19);
    // 展开态：`$ ` 起头预算 19−2=17（'a'×10+'b'×7）+ 余量 'b'×9+'cccc' 折宽 15 一行
    expect(expanded.map((l) => l.plain)).toEqual([
      '$ ' + 'a'.repeat(10) + 'b'.repeat(7),
      '    ' + 'b'.repeat(9) + 'cccc',
      '  └ (no output)',
    ]);
  });

  it('折叠态首行命令按宽截断落在空格上：截后去行尾空白（Wave 1a 冷读闸清偿——观感小项；修前红：多行形 `echo hello  …` 省略记号前多出空格、单行形首行尾留空格）', () => {
    // 宽 19：首行预算 19−6=13——'echo hello   world' 截 13 恰落空格串（'echo hello  '）
    const multi = renderToolCardStyledLines(bashCard('echo hello   world\nsecond'), 19);
    expect(multi[0]!.plain).toBe('• Ran echo hello …'); // 修前红锚：'• Ran echo hello  …'（截断尾空格 + ` …` 前置空格叠出）
    expect(multi[0]!.runs.at(-1)!.end).toBeLessThanOrEqual('• Ran echo hello'.length); // 命令高亮游程不越进尾空白与省略记号
    const single = renderToolCardStyledLines(bashCard('echo hello   world'), 19);
    expect(single[0]!.plain).toBe('• Ran echo hello'); // 修前红锚：'• Ran echo hello  '（尾两空格）
    expect(single[1]!.plain).toBe('  │ world'); // 续行槽：余量跳过被截的空格串（不让位成 '  │  world' 或空续行）
    expect(single[0]!.runs.at(-1)!.end).toBeLessThanOrEqual('• Ran echo hello'.length);
  });

  it('折叠控件 Generic 形判据：输出全显 ∧ 命令全显 → 零控件；输出有隐藏 → 只出 `+N 行`（OutputLines 优先——layout.rs:37-53）', () => {
    // 命令全显 + 输出全显：无控件行
    const plain = renderToolCardStyledLines(bashCard('echo hi', { body: ['out'] }), 60);
    expect(plain.map((l) => l.plain)).toEqual(['• Ran echo hi', '  └ out']);
    // 命令被帽 + 输出有隐藏：只出 `+N 行`（输出省略行优先，Generic 不叠出）
    const both = renderToolCardStyledLines(bashCard('a'.repeat(80), { body: ['1', '2', '3', '4', '5'] }), 40);
    expect(both.map((l) => l.plain)).toEqual([
      '• Ran ' + 'a'.repeat(34), // 首行预算 40 − 6
      '  │ ' + 'a'.repeat(36),
      '  │ ⋯ +1 行',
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

/* ---------------- exec 折叠组卡（07 §4.1 V-3 注⑩ 符号册——组级形渲染） ---------------- */

describe('exec 折叠组卡（组级形——卡头 • Ran N commands + 最差态符号）', () => {
  /** 组卡速构（命令条目 → 组数据；count = 条目数） */
  const groupCard = (
    commands: ReadonlyArray<{
      command: string;
      status?: 'success' | 'error' | 'aborted';
      exitCode?: number;
      outputLines?: readonly string[];
    }>,
    over: Partial<ToolCardView> = {},
  ): ToolCardView =>
    card({
      name: 'bash',
      brief: '',
      body: [],
      group: {
        kind: 'exec',
        count: commands.length,
        commands: commands.map((c) => ({
          command: c.command,
          status: c.status ?? 'success',
          exitCode: c.exitCode,
          ...(c.outputLines !== undefined ? { outputLines: c.outputLines } : {}),
        })),
      },
      ...over,
    });

  it('⑤ 折叠收敛单行：` • Ran N commands · hint 展开`——• 最差态色（不加 bold）+ Ran 动词段 bold + hint 段 dim、无终态符号位', () => {
    const ok = renderToolCardStyledLines(groupCard([{ command: 'ls' }, { command: 'pwd' }, { command: 'date' }]), 40);
    expect(ok).toHaveLength(1); // 收敛单行（「组头+逐条摘要」折叠态退役）
    expect(ok[0]!.plain).toBe(' • Ran 3 commands · ctrl+o 展开');
    expect(ok[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success } }, // • 段（含首空格——最差态语义色非新键、不 bold〔终态符号族 bold 只辖 ✓/✗〕）
      { start: 3, end: 6, style: { bold: true } }, // Ran 动词段（exec 单卡先例）
      { start: 17, end: ok[0]!.plain.length, style: { dim: true } }, // ` · hint 展开` 段 dim（` • Ran 3 commands` = 17 字起）
    ]);
    const err = renderToolCardStyledLines(
      groupCard([{ command: 'ls' }, { command: 'npm test', status: 'error', exitCode: 1 }, { command: 'pwd' }]),
      40,
    );
    // 失败组不收敛（⑤——失败可见性优先）：恒逐条展开形，头 ` ✗ • Ran N commands` 维持
    expect(err).toHaveLength(1 + 3);
    expect(err[0]!.plain).toBe(' ✗ • Ran 3 commands');
    expect(err[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.error, bold: true } });
    expect(err.slice(1).map((l) => l.plain)).toEqual(['$ ls', '$ npm test (1)', '$ pwd']); // 逐条全量（无折叠帽）
    const aborted = renderToolCardStyledLines(
      groupCard([{ command: 'ls' }, { command: 'pwd' }, { command: 'date', status: 'aborted' }]),
      40,
    );
    // 未完成组（中止）同不收敛——⏹ 次文段维持不加 bold（⑤ 终态符号族 bold 只辖 ✓/✗）
    expect(aborted).toHaveLength(1 + 3);
    expect(aborted[0]!.plain).toBe(' ⏹ • Ran 3 commands');
    expect(aborted[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.secondary } });
  });

  it('失败条目嵌套输出窗（挖掘 40 轮件 B）——摘要行后窗行（缩进+└ 槽+整行 dim）；成功条目后无窗', () => {
    const lines = renderToolCardStyledLines(
      groupCard([
        { command: 'ls' },
        { command: 'npm test', status: 'error', exitCode: 1, outputLines: ['boom stderr'] },
        { command: 'pwd' },
      ]),
      40,
    );
    // 修前红锚：渲染位原无窗——`$ npm test (1)` 后直接 `$ pwd`
    expect(lines.map((l) => l.plain)).toEqual([
      ' ✗ • Ran 3 commands',
      '$ ls',
      '$ npm test (1)',
      '      └ boom stderr', // 嵌套窗：4 缩进层 + EXEC_WINDOW_PREFIX `  └ ` 槽
      '$ pwd',
    ]);
    // 窗行整行 dim 单游程（嵌套缩进重铸——游程全长覆盖）
    expect(lines[3]!.runs).toEqual([{ start: 0, end: '      └ boom stderr'.length, style: { dim: true } }]);
    // aborted 条目携窗同显（status !== 'success' 同判——中止命令的截留输出有诊断价值）
    const abortedWin = renderToolCardStyledLines(
      groupCard([{ command: 'long-run', status: 'aborted', outputLines: ['partial output'] }]),
      40,
    );
    expect(abortedWin.map((l) => l.plain)).toEqual([' ⏹ • Ran 1 commands', '$ long-run', '      └ partial output']);
  });

  it('失败窗两档帽（挖掘 40 轮件 B）——折叠档头2+省略+尾2 预览（CARD_PREVIEW_LINES 同源）/ ctrl+o 展开档全量', () => {
    const output = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'];
    const spec: Array<{ command: string; status: 'error'; exitCode: number; outputLines: string[] }> = [
      { command: 'x', status: 'error', exitCode: 1, outputLines: [...output] },
    ];
    const folded = renderToolCardStyledLines(groupCard(spec), 40);
    // 8 视觉行 > 5 预览帽 → 头2 + ⋯ +4 行（8−4）+ 尾2；窗形=首视觉行 └ 槽、
    // 序 ≥1 恒 4 空格槽（renderExecOutputWindow 既有律——源行界与续行界同形）
    expect(folded.map((l) => l.plain)).toEqual([
      ' ✗ • Ran 1 commands',
      '$ x (1)',
      '      └ l1',
      '        l2',
      '        ⋯ +4 行 · ctrl+o 展开',
      '        l7',
      '        l8',
    ]);
    const full = renderToolCardStyledLines(groupCard(spec, { expanded: true }), 40);
    // 展开档：窗行全量（存账行已过 cardBodyOf 帽——会话级展开既有律，零新展开机制）
    expect(full.map((l) => l.plain)).toEqual([
      ' ✗ • Ran 1 commands',
      '$ x (1)',
      '      └ l1',
      ...output.slice(1).map((l) => `        ${l}`),
    ]);
    // 纯函数律锁：同组数据两次渲染同行集（渲染位零状态——组数据是摘要终形）
    expect(renderToolCardStyledLines(groupCard(spec), 40)).toEqual(folded);
  });

  it('⑤ 展开态逐条形维持：ctrl+o 展开组卡 = 头 ` ✓ • Ran N commands` + 逐条全量（✓ 恒 bold）', () => {
    const lines = renderToolCardStyledLines(
      groupCard([{ command: 'ls' }, { command: 'pwd' }, { command: 'date' }], { expanded: true }),
      40,
    );
    expect(lines).toHaveLength(1 + 3);
    expect(lines[0]!.plain).toBe(' ✓ • Ran 3 commands');
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } });
    expect(lines[0]!.runs[1]).toEqual({ start: 5, end: 8, style: { bold: true } }); // Ran 动词段
    expect(lines.slice(1).map((l) => l.plain)).toEqual(['$ ls', '$ pwd', '$ date']);
  });

  it('卡体各命令一行摘要（⑤ 展开态——折叠收敛后逐条行归展开态承载）：`$ ` 前缀 dim + 命令文本（`bash -lc` 外壳剥除同 exec 单卡头）', () => {
    const lines = renderToolCardStyledLines(
      groupCard([{ command: `bash -lc 'ls -la'` }, { command: 'pwd' }, { command: 'date' }], { expanded: true }),
      60,
    );
    expect(lines.slice(1).map((l) => l.plain)).toEqual(['$ ls -la', '$ pwd', '$ date']);
    expect(lines[1]!.runs).toEqual([{ start: 0, end: 1, style: { dim: true } }]); // `$` 位符弱存在感（注⑩ 命令位）
  });

  it('命令文本截断走 ellipsize 单源（长命令收 `…` 且行显示宽 ≤ 帽——退出码位让位；⑤ 展开态承载）', () => {
    const lines = renderToolCardStyledLines(groupCard([{ command: 'a'.repeat(80) }], { expanded: true }), 20);
    expect(lines[1]!.plain).toBe('$ ' + 'a'.repeat(17) + '…'); // 预算 20-2=18 → 17 字 + …
    expect(stringWidth(lines[1]!.plain)).toBeLessThanOrEqual(20);
  });

  it('退出码位：失败腿非零码 ` (N)` 后缀 error 色；成功零码不显（UX 批④ 同律——信息零值不占屏）', () => {
    const lines = renderToolCardStyledLines(
      groupCard(
        [
          { command: 'npm test', status: 'error', exitCode: 1 },
          { command: 'ls', exitCode: 0 },
          { command: 'grep x', status: 'error' }, // 错误族无码形（EXEC_TIMEOUT 等）——无后缀
        ],
        { expanded: true }, // 展开档断游程——折叠档预览整面 dim（下则律）
      ),
      60,
    );
    expect(lines[1]!.plain).toBe('$ npm test (1)');
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 1, style: { dim: true } },
      { start: 11, end: 14, style: { fg: DEFAULT_THEME.error } }, // ' (1)' 退出码段（失败可辨定位）
    ]);
    expect(lines[2]!.plain).toBe('$ ls'); // 零码不显
    expect(lines[3]!.plain).toBe('$ grep x'); // 无码形同裸收尾
  });

  it('折叠/展开走 ctrl+o 既有律（⑤ 翻档）：折叠 = 收敛单行（previewWindow 帽路在组卡退役）；展开 = 逐条全量', () => {
    const commands = Array.from({ length: 8 }, (_, i) => ({ command: `cmd-${i}` }));
    const collapsed = renderToolCardStyledLines(groupCard(commands), 40);
    expect(collapsed).toHaveLength(1); // 收敛单行（「头 2+省略+尾 2」折叠预览帽形退役）
    expect(collapsed[0]!.plain).toBe(' • Ran 8 commands · ctrl+o 展开');
    const expanded = renderToolCardStyledLines(groupCard(commands, { expanded: true }), 40);
    expect(expanded).toHaveLength(1 + 8); // 全量逐条（无中段截断帽）
  });

  it('卡体帽 200 行同律：超帽头 100 + 中段省略标记 + 尾 100（词条——卡体帽 200 同律·件 B 头尾化）', () => {
    const commands = Array.from({ length: CARD_BODY_MAX_LINES + 10 }, (_, i) => ({ command: `c${i}` }));
    const lines = renderToolCardStyledLines(groupCard(commands, { expanded: true }), 40);
    expect(lines).toHaveLength(1 + 1 + CARD_BODY_MAX_LINES);
    expect(lines[1]!.plain).toBe('$ c0'); // 头行保住
    expect(lines[1 + CARD_BODY_HEAD_LINES]!.plain).toContain('中段已省 10 行');
    expect(lines[lines.length - 1]!.plain).toBe(`$ c${commands.length - 1}`); // 尾行保住
  });
});

describe('exec 展开态（R28 批注——codex detailed 单元格形：`$ ` 起头 + 全量输出 + 收尾结果行）', () => {
  const bashCard = (command: string, over: Partial<ToolCardView> = {}): ToolCardView =>
    card({ name: 'bash', body: ['Exit code: 0'], renderInput: renderInputOf({ arguments: { command } }), ...over });

  it('命令行以 `$ ` accent 起头、续行 4 空格缩进、命令词法高亮保留；不画 `•` 卡头（修前 `• Ran` 两档同头必红）', () => {
    const lines = renderToolCardStyledLines(bashCard('echo hi', { expanded: true }), 40);
    expect(lines[0]!.plain).toBe('$ echo hi');
    // `$ ` = accent 提示符位（主题键「输入件提示符」同键——codex Magenta 对位；不 bold——codex `"$ ".magenta()` 无修饰）
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.accent } });
    for (const run of lines[0]!.runs.slice(1)) expect(run.start).toBeGreaterThanOrEqual(2); // 命令高亮自 col 2 起
    expect(lines[0]!.plain).not.toContain('•');
    // 多行命令：逻辑行逐行 4 空格缩进（无 │ 轨道线、无 ` …`）
    const multi = renderToolCardStyledLines(bashCard('set -o pipefail\ncargo test --quiet', { expanded: true }), 60);
    expect(multi.map((l) => l.plain)).toEqual(['$ set -o pipefail', '    cargo test --quiet', '  └ (no output)']);
    expect(multi[1]!.runs.every((r) => r.start >= 4)).toBe(true); // 续行无前缀游程——命令高亮自 col 4 起
  });

  it('零 DIM：命令行 / 输出行 / 结果行符号段皆不叠 dim（仅 ` • {时长}` 段 dim——codex detailed 律）', () => {
    const styled = cardBodyStyledOf('\x1b[31mFAIL\x1b[0m ok');
    const lines = renderToolCardStyledLines(
      bashCard('npm test', {
        body: ['Exit code: 1', ...styled.lines],
        bodyRuns: [null, ...styled.runs],
        status: 'error',
        durationMs: 1500,
        expanded: true,
      }),
      60,
    );
    expect(lines.map((l) => l.plain)).toEqual(['$ npm test', '  └ FAIL ok', '✗ (1) • 1.50s']);
    expect(lines[0]!.runs.some((r) => r.style.dim === true)).toBe(false); // 命令行零 dim
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } }, // 首行槽前缀 dim（窗几何维持——④ 首行槽不动）
      { start: 4, end: 8, style: { fg: ansiColor(1) } }, // 输出原色零 dim
    ]);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 1, style: { fg: DEFAULT_THEME.error, bold: true } }, // ✗ red bold
      { start: 5, end: 13, style: { dim: true } }, // ` • 1.50s` dim
    ]);
  });

  it('结果行成功形：`✓ • {时长}`——✓ success bold + 时长段 dim（时长格式 = formatDuration 四档）', () => {
    const lines = renderToolCardStyledLines(bashCard('npm test', { durationMs: 1500, expanded: true }), 60);
    expect(lines.map((l) => l.plain)).toEqual(['$ npm test', '  └ (no output)', '✓ • 1.50s']);
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 1, style: { fg: DEFAULT_THEME.success, bold: true } },
      { start: 1, end: 9, style: { dim: true } },
    ]);
    expect(renderToolCardStyledLines(bashCard('ls', { durationMs: 250, expanded: true }), 60)[2]!.plain).toBe(
      '✓ • 250ms',
    );
    expect(renderToolCardStyledLines(bashCard('ls', { durationMs: 75_000, expanded: true }), 60)[2]!.plain).toBe(
      '✓ • 1m 15s',
    );
    expect(renderToolCardStyledLines(bashCard('ls', { durationMs: 3_660_000, expanded: true }), 60)[2]!.plain).toBe(
      '✓ • 1h 01m',
    );
  });

  it('结果行失败形：`✗ (N)` red bold（码段裸）——带时长 `✗ (1) • 1.50s` / 无时长 `✗ (1)`；无码错误族有时长 `✗ • 5.00s`', () => {
    const withDuration = renderToolCardStyledLines(
      bashCard('npm test', { body: ['Exit code: 1', 'boom'], status: 'error', durationMs: 1500, expanded: true }),
      60,
    );
    expect(withDuration.map((l) => l.plain)).toEqual(['$ npm test', '  └ boom', '✗ (1) • 1.50s']);
    expect(withDuration[2]!.runs).toEqual([
      { start: 0, end: 1, style: { fg: DEFAULT_THEME.error, bold: true } },
      { start: 5, end: 13, style: { dim: true } },
    ]);
    const noDuration = renderToolCardStyledLines(
      bashCard('npm test', { body: ['Exit code: 1', 'boom'], status: 'error', expanded: true }),
      60,
    );
    expect(noDuration.map((l) => l.plain)).toEqual(['$ npm test', '  └ boom', '✗ (1)']);
    expect(noDuration[2]!.runs).toEqual([{ start: 0, end: 1, style: { fg: DEFAULT_THEME.error, bold: true } }]); // 码段裸
    const noCode = renderToolCardStyledLines(
      bashCard('sleep 5', { body: ['[EXEC_TIMEOUT] 超时'], status: 'error', durationMs: 5000, expanded: true }),
      60,
    );
    expect(noCode[2]!.plain).toBe('✗ • 5.00s');
  });

  it('两缺席整行缺席（同 codex 判据 duration.is_some() || exit_code != 0）：成功无时长 / 失败无码无时长', () => {
    expect(renderToolCardStyledLines(bashCard('ls', { expanded: true }), 60).map((l) => l.plain)).toEqual([
      '$ ls',
      '  └ (no output)',
    ]);
    expect(
      renderToolCardStyledLines(
        bashCard('sleep 5', { body: ['[EXEC_TIMEOUT] 超时'], status: 'error', expanded: true }),
        60,
      ).map((l) => l.plain),
    ).toEqual(['$ sleep 5', '  └ [EXEC_TIMEOUT] 超时']);
  });

  it('折叠态不受展开形影响：`•` 卡头三态 + 尾 3 行 DIM + 省略行、无结果行', () => {
    const folded = renderToolCardStyledLines(
      bashCard('npm test', { body: ['Exit code: 1', 'a', 'b', 'c', 'd'], status: 'error', durationMs: 1500 }),
      60,
    );
    expect(folded.map((l) => l.plain)).toEqual([
      '• Exited (status 1) npm test',
      '  └ b',
      '    c',
      '    d',
      '    +1 行（ctrl+o 展开）',
    ]);
  });

  it('中止腿结果行：`⏹ • {时长}` 次文不 bold（三态未列中止——专符维持；码位只取数字码）', () => {
    const lines = renderToolCardStyledLines(
      bashCard('sleep 5', {
        body: ['Exit code: null（信号终止）'],
        status: 'aborted',
        durationMs: 800,
        expanded: true,
      }),
      60,
    );
    expect(lines.map((l) => l.plain)).toEqual(['$ sleep 5', '  └ (no output)', '⏹ • 800ms']);
    expect(lines[2]!.runs[0]).toEqual({ start: 0, end: 1, style: { fg: DEFAULT_THEME.secondary } });
  });
});

describe('exec 输出窗（R28 折叠形 + R17 之一 ANSI 保真——bash 卡族卡体）', () => {
  /** 输出行速构：n 行 `第 k 行` */
  const outputOf = (n: number): string[] => Array.from({ length: n }, (_, i) => `第 ${i + 1} 行`);
  /** 键位册缺省（ACTION_CATALOG 单源——不写死字符串：R09 让位改缺省时本锁随动） */
  const defaultExpandKey = ACTION_CATALOG.find((a) => a.id === 'tools.toggle-expand')!.keys[0]!;
  /** 窗行速构：无 renderInput 的 bash 卡落常量卡头（` ✓ bash(path)`）——本组只锁窗体行，剥卡头行 */
  const windowOf = (over: Partial<ToolCardView>, columns: number): StyledLine[] =>
    renderToolCardStyledLines(card({ name: 'bash', ...over }), columns).slice(1);

  it('折叠态 = 尾 3 屏行 DIM：`  └ ` 首行槽 + 4 空格续行槽 + 省略行 `+N 行（<键> 展开）`（修前头 2 + 省略 + 尾 2 必红）', () => {
    const body = ['第一行', ...outputOf(8)]; // 9 行
    const lines = windowOf({ body }, 40);
    expect(lines.map((l) => l.plain)).toEqual([
      '  └ 第 6 行', // 尾 3 屏行（首行 └ 槽）
      '    第 7 行',
      '    第 8 行',
      '    +6 行（ctrl+o 展开）', // 隐藏 9 − 3 = 6 行；键取键位册 tools.toggle-expand
    ]);
    // 整窗 DIM（前缀与内容同档单游程——无色行形）
    for (const line of lines) expect(line.runs).toEqual([{ start: 0, end: line.plain.length, style: { dim: true } }]);
  });

  it('输出不足 3 行全显、无省略行；恰 3 行同（隐藏行数 = 0 → 零控件）', () => {
    const two = windowOf({ body: ['甲', '乙'] }, 40);
    expect(two.map((l) => l.plain)).toEqual(['  └ 甲', '    乙']);
    const one = windowOf({ body: ['甲'] }, 40);
    expect(one.map((l) => l.plain)).toEqual(['  └ 甲']);
    const three = windowOf({ body: ['甲', '乙', '丙'] }, 40);
    expect(three.map((l) => l.plain)).toEqual(['  └ 甲', '    乙', '    丙']);
  });

  it('省略行键取键位册：toggleHint 注入随动 + 空回退取册缺省（ACTION_CATALOG 单源）', () => {
    const body = outputOf(5);
    expect(windowOf({ body, toggleHint: 'ctrl+t' }, 40)[3]!.plain).toBe('    +2 行（ctrl+t 展开）');
    expect(windowOf({ body, toggleHint: '' }, 40)[3]!.plain).toBe(`    +2 行（${defaultExpandKey} 展开）`);
  });

  it('空输出形 `  └ (no output)` dim：全空行 / Exit code 行滤除后零输出行 同落', () => {
    const blank = windowOf({ body: [''] }, 40);
    expect(blank.map((l) => l.plain)).toEqual(['  └ (no output)']);
    expect(blank[0]!.runs).toEqual([{ start: 0, end: '  └ (no output)'.length, style: { dim: true } }]);
    const codeOnly = windowOf({ body: ['Exit code: 0'] }, 40);
    expect(codeOnly.map((l) => l.plain)).toEqual(['  └ (no output)']); // 修前 `  └ Exit code: 0` 必红
  });

  it('Exit code 行两形不入窗（数字码 / null 信号终止）+ 变形不误滤（前缀/内嵌/后缀——整行恒等才滤）', () => {
    const body = ['Exit code: 1', '前缀 Exit code: 0', 'Exit code: 0 后缀', 'Exit code:'];
    const lines = windowOf({ body, status: 'error' }, 40);
    expect(lines.map((l) => l.plain)).toEqual(['  └ 前缀 Exit code: 0', '    Exit code: 0 后缀', '    Exit code:']);
    const nulled = windowOf({ body: ['Exit code: null（信号终止）', 'err'], status: 'error' }, 40);
    expect(nulled.map((l) => l.plain)).toEqual(['  └ err']);
  });

  it('分节标记不入预览：`--- stdout ---` / `--- stderr ---` 零占预算行、不计隐藏数（修前透传占 2/5 行必红）', () => {
    const body = ['Exit code: 0', '--- stdout ---', 'out1', 'out2', 'out3', '--- stderr ---', 'err1', 'err2', 'err3'];
    const folded = windowOf({ body }, 60);
    expect(folded.map((l) => l.plain)).toEqual([
      '  └ err1',
      '    err2',
      '    err3',
      '    +3 行（ctrl+o 展开）', // 隐藏 = out1..3（标记行不计）
    ]);
    // 展开态：标记降 dim 分隔行（流身份保留——stdout 段与 stderr 段可辨）
    const expanded = windowOf({ body, expanded: true }, 60);
    expect(expanded.map((l) => l.plain)).toEqual([
      '  └ --- stdout ---',
      '    out1',
      '    out2',
      '    out3',
      '    --- stderr ---',
      '    err1',
      '    err2',
      '    err3',
    ]);
    expect(expanded[0]!.runs).toEqual([{ start: 0, end: '  └ --- stdout ---'.length, style: { dim: true } }]);
    expect(expanded[4]!.runs).toEqual([{ start: 0, end: '    --- stderr ---'.length, style: { dim: true } }]);
    expect(expanded[1]!.runs).toEqual([]); // 输出行正常亮度（零 dim）
  });

  it('展开态 = 全量窗行正常亮度：`  └ ` 首行 + 4 空格续行，零 dim（修前两档皆 dim 必红）', () => {
    const lines = windowOf({ body: ['甲', '乙', '丙', '丁'], expanded: true }, 40);
    expect(lines.map((l) => l.plain)).toEqual(['  └ 甲', '    乙', '    丙', '    丁']);
    expect(lines[0]!.runs).toEqual([{ start: 0, end: 4, style: { dim: true } }]); // 首行槽前缀 dim（内容裸）
    expect(lines[1]!.runs).toEqual([]);
  });

  it('ANSI 保真：折叠态 SGR 色保留 + DIM 叠加（前缀与游程间洞同 dim）；展开态原色零 dim（修前窗体行零 fg 必红）', () => {
    const styled = cardBodyStyledOf('\x1b[31mFAIL\x1b[0m ok');
    const folded = windowOf({ body: [...styled.lines], bodyRuns: styled.runs }, 40);
    expect(folded[0]!.plain).toBe('  └ FAIL ok');
    // 前缀段 dim + FAIL 段红叠 dim + 尾段裸洞补 dim（整窗 DIM 不留亮度洞）
    expect(folded[0]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } },
      { start: 4, end: 8, style: { fg: ansiColor(1), dim: true } },
      { start: 8, end: 11, style: { dim: true } },
    ]);
    const expanded = windowOf({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }, 40);
    expect(expanded[0]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } },
      { start: 4, end: 8, style: { fg: ansiColor(1) } }, // 原色（无 dim）
    ]);
  });

  it('超宽行折叠态：尾省略号裁切（不得无省略号硬截）+ 裁切行计入隐藏数（compact.rs:20-38）', () => {
    const wide = 'x'.repeat(60);
    const lines = windowOf({ body: [wide] }, 40);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.plain).toBe('  └ ' + 'x'.repeat(35) + '…'); // 4 + 35 + 1 = 40 恰满
    expect(lines[1]!.plain).toBe('    +1 行（ctrl+o 展开）'); // 输出行数 ≤ 3 但尾行被裁切 → 隐藏数 1
  });

  it('展开态超宽行折行（engine wrapText 同律——贪婪填满 + 折点吞空格）+ 游程跨折行边界平移（mapRunsOntoSegment 同款——R28 折行游程映射）', () => {
    const styled = cardBodyStyledOf('\x1b[31m' + 'x'.repeat(80) + '\x1b[0m');
    const lines = windowOf({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }, 40);
    expect(lines).toHaveLength(3); // 36×2 + 8
    expect(lines.map((l) => l.plain)).toEqual([
      '  └ ' + 'x'.repeat(36),
      '    ' + 'x'.repeat(36),
      '    ' + 'x'.repeat(8),
    ]);
    expect(lines[0]!.runs).toContainEqual({ start: 4, end: 40, style: { fg: ansiColor(1) } });
    expect(lines[1]!.runs).toEqual([{ start: 4, end: 40, style: { fg: ansiColor(1) } }]); // 续行 4 空格槽后起
    // 自然文折行语义维持（engine wrapText：折点恰为空格则吞掉、段首缩进保留——与字素硬
    // 折行 wrapByGraphemes 分立；行尾恰容的空格随行保留是引擎既有律）
    const prose = windowOf({ body: ['alpha bravo charlie delta echo foxtrot golf hotel'], expanded: true }, 24);
    expect(prose.map((l) => l.plain)).toEqual([
      '  └ alpha bravo charlie ',
      '    delta echo foxtrot g',
      '    olf hotel',
    ]); // 槽后 20 列贪婪填满
    // 吞空格形：折点字素为空格 → 空格不转行不占下行行首
    const swallow = windowOf({ body: ['aaaa bbbb cccc dddd'], expanded: true }, 13);
    expect(swallow.map((l) => l.plain)).toEqual(['  └ aaaa bbbb', '    cccc dddd']); // 槽后 9 列：折点空格吞掉不转行
  });

  it('尾换行伪空行不入窗（Rust lines() 同义——恰一个尾空行剥除；正文空行保留）', () => {
    // bash 数据面 `--- stdout ---\n${stdout}` 的尾 \n 切出伪空行——窗内不显空白 dim 行
    expect(windowOf({ body: ['a', ''] }, 40).map((l) => l.plain)).toEqual(['  └ a']);
    // 两个尾空行 = 一个正文空行 + 一个尾换行伪空行
    expect(windowOf({ body: ['a', '', ''] }, 40).map((l) => l.plain)).toEqual(['  └ a', '    ']);
    expect(windowOf({ body: ['a', '', 'b'], expanded: true }, 40).map((l) => l.plain)).toEqual([
      '  └ a',
      '    ',
      '    b',
    ]);
  });

  it('折叠态无状态行（③ 退役锁——修前卡体首行 `(1) · 1.50s` / `• 1.50s` dim 必红）：退出状态由卡头标题承载；展开态收尾结果行回归', () => {
    const failed = renderToolCardStyledLines(
      card({ name: 'bash', body: ['Exit code: 1', 'x'], status: 'error', durationMs: 1500 }),
      40,
    );
    expect(failed.slice(1).map((l) => l.plain)).toEqual(['  └ x']); // 常量卡头之后窗直落（折叠态状态行零落位）
    // 展开态：结果行在窗之后收尾（成功 `✓ • {时长}`）
    expect(windowOf({ body: ['Exit code: 0'], durationMs: 1500, expanded: true }, 40).map((l) => l.plain)).toEqual([
      '  └ (no output)',
      '✓ • 1.50s',
    ]);
    expect(windowOf({ body: ['Exit code: 0'], durationMs: 1500 }, 40).map((l) => l.plain)).toEqual(['  └ (no output)']);
  });

  it('生产装配形：注册恒让位（null）的 exec 渲染器后 bash 卡仍呈 exec 输出窗几何 + 分节标记不入预览 + ANSI 保色（P0 修前红）', () => {
    // 宿主装配位 exec 内建渲染器 = renderResult 返回 null（显式让位——R17 之一）；修前
    // 渲染器返回逐行行集 → pluginBody 非 null → 插件行路 sanitize 剥色 + 硬截 →
    // 窗形生产永不可达、标记行透传占预算（exec-diff-005 P0）
    const dispose = registerToolRenderer('bash', { renderResult: () => null });
    try {
      const styled = cardBodyStyledOf('\x1b[32mPASS\x1b[0m src/a.test.ts');
      const body = ['Exit code: 0', '--- stdout ---', 'h1', 'h2', 'h3', ...styled.lines];
      const lines = renderToolCardStyledLines(
        card({
          name: 'bash',
          body,
          bodyRuns: [null, null, null, null, null, ...styled.runs],
          renderInput: renderInputOf({ arguments: { command: 'npm test' } }),
        }),
        60,
      );
      expect(lines.map((l) => l.plain)).toEqual([
        '• Ran npm test',
        '  └ h2', // 尾 3 屏行（`--- stdout ---` 标记行不入预览）
        '    h3',
        '    PASS src/a.test.ts',
        '    +1 行（ctrl+o 展开）', // 隐藏 = 4 输出行 − 3（Exit code / 标记行不计）
      ]);
      expect(lines[3]!.runs).toEqual([
        { start: 0, end: 4, style: { dim: true } },
        { start: 4, end: 8, style: { fg: ansiColor(2), dim: true } }, // SGR 绿保留 + DIM 叠加
        { start: 8, end: 22, style: { dim: true } },
      ]);
    } finally {
      dispose();
    }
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

  it('折叠收敛单行：` • 已探索 N 项 · hint 展开`——• 语义色（不加 bold）+ `已探索` 动词段 bold + hint 段 dim（exec 收敛行同构）', () => {
    const ok = renderToolCardStyledLines(exploringCard([{ tool: 'read', args: ['a.ts', 'b.ts'] }], {}, 3), 40);
    expect(ok).toHaveLength(1); // 全成组折叠收敛（「组头+子行」折叠态退役——exec ⑤ 同律）
    expect(ok[0]!.plain).toBe(' • 已探索 3 项 · ctrl+o 展开');
    // head = ` • 已探索 3 项`（UTF-16 长 10）→ dim 段起 head.length
    expect(ok[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success } }, // • 段（含首空格——收敛无终态符号位不加 bold）
      { start: 3, end: 6, style: { bold: true } }, // `已探索` 动词段（exec Ran 同位同律）
      { start: 10, end: 22, style: { dim: true } }, // ` · ctrl+o 展开` 段 dim（head.length 10 起）
    ]);
  });

  it('展开头三态：` ✓ • 已探索 N 项`（符号段语义色 ✓/✗ 恒 bold）+ `已探索` 动词段 [5,8) bold 平前景（exec Ran 同位）', () => {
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
    expect(ok[0]!.plain).toBe(' ✓ • 已探索 2 项');
    expect(ok[0]!.runs).toEqual([
      { start: 0, end: 2, style: { fg: DEFAULT_THEME.success, bold: true } }, // 符号段（含首空格）
      { start: 5, end: 8, style: { bold: true } }, // `已探索` 动词段——平前景 bold（accent 焦点指示专属键正文不混用律）
    ]);
    expect(ok).toHaveLength(3); // 头 + 两子行
  });

  it('子行动词行：`  └ 读取文件 a · b`——└ 前缀 dim（EXEC_WINDOW_PREFIX 第四消费位）+ 动词段 bold + 摘要 ` · ` 串接', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'read', args: ['a.ts', 'b.ts'] }], { expanded: true }, 2),
      60,
    );
    expect(lines[1]!.plain).toBe('  └ 读取文件 a.ts · b.ts'); // args 原文 ` · ` 串接（无 basename 改写）
    expect(lines[1]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } }, // `  └ ` 前缀段
      { start: 4, end: 8, style: { bold: true } }, // 动词段（cursor=4 起步、`读取文件` UTF-16 长 4——平前景 bold）
    ]);
    // 多工具子行各归其动词（toolFaceZh 渲染位转写——数据面保原始名）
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
    expect(multi[2]!.plain).toBe('  └ 搜索文本 export · src/');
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
    // 失败组不收敛（折叠档也展开——可见性优先；这里显式 expanded 同形）
    expect(lines[0]!.plain).toBe(' ✗ • 已探索 2 项'); // 组级最差态
    expect(lines[2]!.plain).toBe('  └ ✗ 读取文件 bad.toml');
    expect(lines[2]!.runs).toEqual([
      { start: 0, end: 4, style: { dim: true } }, // 前缀段
      { start: 4, end: 6, style: { fg: DEFAULT_THEME.error } }, // ✗ 前置段（含尾空格——cursor 4 起步长 2）
      { start: 6, end: 10, style: { bold: true } }, // 动词段（cursor 推移至 6）
    ]);
    // 嵌套诊断行：4 空格 + `└ ` 六字符前缀、整行 error 色
    expect(lines[3]!.plain).toBe('    └ ENOENT: no such file');
    expect(lines[3]!.runs).toEqual([{ start: 0, end: lines[3]!.plain.length, style: { fg: DEFAULT_THEME.error } }]);
  });

  it('中止子行：⏹ 前置 secondary 键、无嵌套诊断行（仅 error 态铸）', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'ls', args: ['.'], status: 'aborted' }], { expanded: true }),
      40,
    );
    expect(lines[0]!.plain).toBe(' ⏹ • 已探索 1 项'); // 单中止条目 → 组级最差态 aborted（⏹ 维持次文档不加 bold）
    expect(lines[0]!.runs[0]).toEqual({ start: 0, end: 2, style: { fg: DEFAULT_THEME.secondary } });
    expect(lines[1]!.plain).toBe('  └ ⏹ 列目录 .');
    expect(lines[1]!.runs[1]).toEqual({ start: 4, end: 6, style: { fg: DEFAULT_THEME.secondary } });
    expect(lines).toHaveLength(2); // 无诊断行
  });

  it('失败/中止组折叠档不收敛（恒展开——失败可见性优先，exec 组卡批⑤ 同律）', () => {
    const lines = renderToolCardStyledLines(
      exploringCard([{ tool: 'read', args: ['x'], status: 'error' }]), // expanded 缺省 false
      40,
    );
    expect(lines).toHaveLength(2); // 不收敛单行——头 + 子行恒在
    expect(lines[0]!.plain).toBe(' ✗ • 已探索 1 项');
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
  it('渲染主锁：bodyRuns 在场时 SGR 段落 fg 真值（FAIL 红 + 尾段裸）——修前整面单色必红', () => {
    const styled = cardBodyStyledOf('结论 \x1b[31mFAIL\x1b[0m ok');
    expect(styled.lines).toEqual(['结论 FAIL ok']);
    const lines = renderToolCardStyledLines(
      card({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }),
      40,
    );
    expect(lines[1]!.plain).toBe('结论 FAIL ok');
    // FAIL 段（plain 锚 3..7）红 16 档真值；结论段与尾段裸（无 fg 游程）
    expect(lines[1]!.runs).toEqual([{ start: 3, end: 7, style: { fg: ansiColor(1) } }]);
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

  it('超折宽行渲染位弃色：wrapText 折多视觉行 → 保锚判据不中 → 单色（诚实降级）', () => {
    const src = '\x1b[31m' + 'x'.repeat(80) + '\x1b[0m';
    const styled = cardBodyStyledOf(src);
    expect(styled.runs[0]).not.toBe(null); // 铸卡位携色（80 码点界内）
    const lines = renderToolCardStyledLines(
      card({ body: [...styled.lines], bodyRuns: styled.runs, expanded: true }),
      40,
    );
    expect(lines.length).toBe(3); // 卡头 + 2 视觉行（80 列折 40×2）
    for (const line of lines.slice(1)) {
      expect(line.runs.every((r) => r.style.fg === undefined)).toBe(true); // 弃色单色
    }
  });

  it('bodyRuns 缺席回落单色（旧 durable 投影兼容——直灌 body 不携色零炸）', () => {
    const lines = renderToolCardStyledLines(card({ body: ['\x1b[31mRED\x1b[0m'], expanded: true }), 40);
    expect(lines[1]!.plain).toBe('RED'); // 渲染位 wrapText 内嵌 sanitize 仍剥（呈现面维持）
    expect(lines[1]!.runs).toEqual([]); // 单色（席缺席结构性回落——零消费位改写）
  });

  it('折叠档 dim 并集：彩色行降亮度不丢色（addDim 并入——fg 维持 + dim 并置）', () => {
    const styled = cardBodyStyledOf('\x1b[31mFAIL\x1b[0m ok');
    const collapsed = renderToolCardStyledLines(card({ body: [...styled.lines], bodyRuns: styled.runs }), 40);
    const bodyLine = collapsed[1]!;
    expect(bodyLine.plain).toBe('FAIL ok');
    expect(bodyLine.runs).toContainEqual({ start: 0, end: 4, style: { fg: ansiColor(1), dim: true } });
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
});
