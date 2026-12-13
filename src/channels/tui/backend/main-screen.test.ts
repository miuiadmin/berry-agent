/**
 * MainScreen 主屏编舞测试（批 10e-1——MemoryTerminalIO 收帧断言）。
 *
 * 几何：80 列 × 10 行、固定区高 2 → 滚动区 DECSTBM 1..8（0 基行 0..7）、
 * 固定区钉行 8..9。断言收帧字节序（定位序列 + 内容行 + EL 擦除）。
 */
import { Terminal } from '@xterm/headless';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CellGrid, colorRgb, MemoryTerminalIO, sanitizeDisplayText, stringWidth } from '../../engine/index.js';
import { MainScreen } from './main-screen.js';
import { ansiLineWidth } from './ansi-rows.js';
import type { TranscriptBlock } from './transcript.js';
import { MarkdownDoc } from '../markdown/markdown.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import { DEFAULT_THEME } from '../theme/index.js';

/** 剥 SGR/定位序列（忙态文案段扫光〔挖掘 35 轮 B0+B3〕逐字素样式切割字面锚——锚族走剥后形） */
function stripAnsi(out: string): string {
  // eslint-disable-next-line no-control-regex
  return out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

const COLS = 80;
const ROWS = 10;
const FIXED = 2;

function makeScreen(): { io: MemoryTerminalIO; screen: MainScreen } {
  const io = new MemoryTerminalIO(COLS, ROWS);
  return { io, screen: new MainScreen(io, { fixedHeight: FIXED }) };
}

/** 用户块（单行文本——不触折行路径的基元形态；theme = 缺省板 userMessageBg 缺席 → 无背景带形） */
const userBlock = (text: string): TranscriptBlock => ({ kind: 'user', text, theme: DEFAULT_THEME });
/** 流式槽块（epoch 恒 1 同槽；doc = null 纯文本降档形——字节期望不随高亮抖动；思考面缺席位 = 零思考槽形） */
const slotBlock = (text: string): TranscriptBlock => ({
  kind: 'streaming',
  epoch: 1,
  text,
  doc: null,
  thinking: '',
  thinkingDoc: null,
  thinkingSettled: false,
  thinkingExpanded: false,
  thinkingStartAt: null,
  thinkingSettledAt: null,
  theme: DEFAULT_THEME,
  toggleHint: 'ctrl+t',
});

/** 流式槽块（doc 携 StreamingMarkdown——R32 不预折 URL 行物理行账用例） */
function slotBlockOf(text: string, doc: StreamingMarkdown): Extract<TranscriptBlock, { kind: 'streaming' }> {
  const base = slotBlock(text) as Extract<TranscriptBlock, { kind: 'streaming' }>;
  return { ...base, doc };
}

/** 固定区网格（两行占位——差分路径行走用） */
function fixedGrid(text: string): CellGrid {
  const grid = new CellGrid(COLS, FIXED);
  grid.writeText(0, 0, text);
  return grid;
}

describe('MainScreen 启动与基础编舞', () => {
  it('start：清屏 + 滚动区确立 + 光标归固定区末行（单帧 DEC 2026 + 帧内藏光标）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' + '\x1b[2J\x1b[H' + '\x1b[1;7r' + '\x1b[10;1H' + '\x1b[?25h\x1b[?2026l',
    ); // R-1 间隔折入：10−2−1 = 7
  });

  it('首块直写：CUU 归追加位 + CR 行内容 LF 推进 + 光标归位', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.reset();
    screen.present([userBlock('你好')]);
    // 追加位 = 行 0（光标从行 9 上移 9）→ 写行（2026-12-03 L206 落码注：writeLine 尾补 EL_TO_EOL）→ 光标归固定区末行。
    // user 块三要素（界面美化役批⑦）：上下空行包夹 + `› ` 前缀 bold+dim 游程
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' +
        '\x1b[9A' +
        '\r\x1b[K\n' +
        '\r\x1b[1;2m› \x1b[0m你好\x1b[K\n' +
        '\r\x1b[K\n' +
        '\x1b[10;1H' +
        '\x1b[?25h\x1b[?2026l',
    );
  });

  it('增量追加：第二块从 durable 末起笔（CUU 距离随账推进）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('第一')]);
    io.reset();
    screen.present([userBlock('第一'), userBlock('第二')]);
    // 前块 3 行（空行 + 正文 + 空行——首块豁免无垫）→ 追加位行 3：CUU 距离
    // = 9 - 3 = 6；第二块 R-1 块前垫 1 行 + 三明治 3 行
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' +
        '\x1b[6A' +
        '\r\x1b[K\n' +
        '\r\x1b[K\n' +
        '\r\x1b[1;2m› \x1b[0m第二\x1b[K\n' +
        '\r\x1b[K\n' +
        '\x1b[10;1H' +
        '\x1b[?25h\x1b[?2026l',
    );
  });

  it('user 块折行续挂对齐（续行两空格前缀）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    // R-1 折行宽 −3（前缀 2 + 右缘 1 恒空——与 composer innerWidth 同口径）：
    // 内容宽 77 列 → 38 字（76 列）+ 7 字两行
    screen.present([userBlock('一'.repeat(45))]);
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m' + '一'.repeat(38) + '\x1b[K\n');
    expect(io.bytes).toContain('\n\r  ' + '一'.repeat(7) + '\x1b[K\n');
  });

  it('⚙ / ↳ 简行块 dim 包裹', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.present([
      { kind: 'tool-call', name: 'read', brief: '(path)' },
      { kind: 'tool-result', brief: '命中 3 处' },
    ]);
    expect(io.bytes).toContain('\r\x1b[2m ⚙ 读取文件(path)\x1b[0m\x1b[K\n');
    expect(io.bytes).toContain('\r\x1b[2m ↳ 命中 3 处\x1b[0m\x1b[K\n');
  });

  it('markdown 块经 CellGrid 渲染（R-3：# 前缀保留 + H1 bold+underline 游程贯通）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of('# 标题') }]);
    expect(io.bytes).toContain('\x1b[1;4;91m# 标题\x1b[0m'); // 前缀与正文同属性单游程（R08：+ headingText 16 档覆写 9 → SGR 91）
    expect(io.bytes).not.toContain('──'); // H1 下划线行退役（R-3 属性位承载）
  });
});

describe('MainScreen 流式槽与固定区', () => {
  it('槽写入：durable 后随写（无追加块时 CUU 回槽首）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问')]);
    io.reset();
    screen.present([userBlock('问'), slotBlock('流式回答')]);
    // user 块 3 行（行 0..2）→ 槽首 = 行 3：光标从行 9 CUU 6 → 写槽行 → 归位；
    // R-1 非首槽头垫 1 行（durable 前块在场）；• 前缀 dim（R-4）
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' +
        '\x1b[6A' +
        '\r\x1b[K\n' +
        '\r\x1b[2m• \x1b[0m流式回答\x1b[K\n' +
        '\x1b[10;1H' +
        '\x1b[?25h\x1b[?2026l',
    );
  });

  it('槽增长换装：整槽重写（旧槽行被覆盖）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([slotBlock('短')]);
    io.reset();
    screen.present([slotBlock('短文变长了')]);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' +
        '\x1b[9A' +
        '\r\x1b[2m• \x1b[0m短文变长了\x1b[K\n' +
        '\x1b[10;1H' +
        '\x1b[?25h\x1b[?2026l',
    );
  });

  it('槽回缩：余行 EL 清除（EL 擦除禁空格填充）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([slotBlock('a'.repeat(100))]); // 100 列 → 槽两行（行 0..1）
    io.reset();
    screen.present([slotBlock('b')]);
    // 新槽一行（行 0，行尾 EL_TO_EOL）→ 余行清除：行 1（cursorRow=1 位 CR+EL）→ 归位
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe(
      '\x1b[?2026h\x1b[?25l' +
        '\x1b[9A' +
        '\r\x1b[2m• \x1b[0mb\x1b[K\n' +
        '\r\x1b[K' +
        '\x1b[10;1H' +
        '\x1b[?25h\x1b[?2026l',
    );
  });

  it('定稿换装：槽关闭 + markdown 块追加（旧槽行清除）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问'), slotBlock('答'.repeat(100))]); // 槽两行（行 1..2）
    io.bytes = '';
    screen.present([userBlock('问'), { kind: 'markdown', doc: MarkdownDoc.of('定稿') }]);
    // 追加位 = durable 末（行 1）：markdown 一行 → 行 3..4 清除（余行）→ 归位
    expect(io.bytes).toContain('\r\x1b[2m• \x1b[0m定稿\x1b[K\n');
    expect(io.bytes).toContain('\x1b[K'); // 旧槽 stale 行 EL 清除在场
  });

  it('固定区差分：首画全量、同帧零写出、变行整行重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('状态A|输入'));
    const firstPaint = io.bytes.length;
    screen.setFixed(fixedGrid('状态A|输入')); // 同帧（内容与光标均未变）
    // Phase 0 P0-1：五元联合短路——零内容变更且光标未变时整帧零写出（不再发冗余归位 CUP）
    expect(io.bytes.slice(firstPaint)).toBe('');

    io.bytes = '';
    screen.setFixed(fixedGrid('状态B|输入')); // 变行 0
    expect(io.bytes).toContain('\x1b[9;1H'); // 行 8（0 基）绝对定位
    expect(io.bytes).toContain('状态B');
    expect(io.bytes).not.toContain('状态A'); // 变行整行重写、旧文不在
    expect(io.bytes).toContain('\x1b[K'); // 行尾 EL
  });

  it('固定区高度变化：滚动区重设 + 差分基准失效全量重画', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(new CellGrid(COLS, 3)); // 高 2 → 3：DECSTBM 1..8 → 1..7
    expect(io.bytes).toContain('\x1b[1;7r');
    expect(io.bytes).toContain('\x1b[9;1H'); // 三行固定区首行（0 基行 8）全量重画
  });

  it('setFixed 光标声明：声明位落 cup + 行账同步（后续相对定位不漂移）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问')]); // durable 末 = 行 3（user 块 3 行——空行包夹）
    // 三行固定区（钉行 7..9）、光标声明在固定区首行行内（0 基行 7、列 3）——编辑器形态
    const grid = new CellGrid(COLS, 3);
    grid.writeText(0, 0, '› 输入中');
    grid.setCursor(0, 3);
    io.bytes = '';
    screen.setFixed(grid);
    // 尾帧落声明位 cup(7,3) + 先定位后显示 ?25h + 2026l（非屏底不变式位——编辑光标外显）
    expect(io.bytes.endsWith('\x1b[8;4H\x1b[?25h\x1b[?2026l')).toBe(true);
    // 行账同步：后续 present 归 durable 末（行 3）应 CUU 4（若账留屏底行 9 则误发 CUU 6）
    io.bytes = '';
    screen.present([userBlock('问'), userBlock('答')]);
    expect(io.bytes.startsWith('\x1b[?2026h\x1b[?25l\x1b[4A')).toBe(true);
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m答\x1b[K\n');
  });

  it('setFixed 无光标声明：回退屏底归位且帧尾保持光标隐藏（cursor: null 模态语义）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.setFixed(fixedGrid('状态A|输入')); // 无 setCursor → cursor: null
    expect(io.bytes.endsWith('\x1b[10;1H\x1b[?2026l')).toBe(true);
    expect(io.bytes).not.toContain('\x1b[?25h');
    // clearCursor 显式撤声明同回退（末次声明为准）
    const grid = fixedGrid('状态B|输入');
    grid.setCursor(0, 2);
    grid.clearCursor();
    io.bytes = '';
    screen.setFixed(grid);
    expect(io.bytes.endsWith('\x1b[10;1H\x1b[?2026l')).toBe(true);
    expect(io.bytes).not.toContain('\x1b[?25h');
  });
});

describe('MainScreen 滚动与重建', () => {
  it('区底触滚：超滚动区行数直写不越固定区（光标账稳定）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 滚动区 8 行（0..7）：写 12 个单行块 → 区底持续触滚
    const blocks: TranscriptBlock[] = Array.from({ length: 12 }, (_, i) => userBlock(`行 ${i}`));
    screen.present(blocks);
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m行 0\x1b[K\n');
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m行 11\x1b[K\n');
    expect(io.bytes.endsWith('\x1b[10;1H\x1b[?25h\x1b[?2026l')).toBe(true); // 尾帧光标归位不变式
  });

  it('repaint：清屏 + 全量重写（writtenBlocks 归零）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('旧 1'), userBlock('旧 2')]);
    io.bytes = '';
    screen.repaint([userBlock('新 1')]);
    expect(io.bytes).toContain('\x1b[2J\x1b[H'); // 清屏
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m新 1\x1b[K\n');
    expect(io.bytes).not.toContain('旧'); // 全量重写不写卸载块
  });

  // 2026-09-17 TUI 余量收官批（tmux e2e 抓获真缺陷回归锁）：启动抹屏形——
  // 会话注册即 onRepaint（repaint 空 transcript + 调用方 renderFixed 同值
  // grid 再 diff）。修复前 repaint 只清屏不失效 prevFixed → 空 transcript
  // 零正文 + 差分对清屏前基准零写出 = 全屏空白（真终端上首绘被抹、直到下
  // 一次 diff 变化才恢复局部）。锁：repaint 后固定区必全量重写在场。
  it('repaint 空行集 + 同值固定区：清屏后固定区必全量重写（prevFixed 失效律）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('编辑器')); // 首画全量（prevFixed 记账）
    io.bytes = '';
    // 启动注册形：repaint 空投影（滚动区零正文可写）+ 调用方以同值 grid 再 setFixed
    screen.repaint([]);
    screen.setFixed(fixedGrid('编辑器'));
    expect(io.bytes).toContain('\x1b[2J\x1b[H'); // 清屏在场为前提
    expect(io.bytes).toContain('编辑器'); // 清屏后固定区全量重写——不可零写出
  });

  it('handleResize：几何重取 + 滚动区重设 + 全量重画', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('内容')]);
    io.columns = 40;
    io.rows = 6;
    io.bytes = '';
    screen.handleResize([userBlock('内容')]);
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('\x1b[1;3r'); // 6 行 - 固定区 2 - 间隔 1 = DECSTBM 1..3（R-1 间隔折入）
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m内容\x1b[K\n');
  });

  /* ---- R19 之一（TUI 对标 Codex 批 Wave 1b）：retakeGeometry——resize 即刻几何收敛，不重建行集 ---- */

  it('【R19 之一 修前红】retakeGeometry：几何收敛（新 DECSTBM + 光标归屏底）但不清屏不重写行集（权威重建归防抖后的 handleResize）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('内容')]);
    io.columns = 40;
    io.rows = 14;
    io.bytes = '';
    screen.retakeGeometry();
    expect(screen.geometry).toEqual({ columns: 40, rows: 14 }); // 几何观测面即新值（流式槽宽随此即时收敛）
    expect(io.bytes).toContain('\x1b[1;11r'); // 14 行 - 固定区 2 - 间隔 1 = DECSTBM 1..11
    expect(io.bytes).toContain('\x1b[14;1H'); // 光标归新屏底（applyScrollRegion 同形）
    expect(io.bytes).not.toContain('\x1b[2J'); // 零清屏——无空白帧
    expect(io.bytes).not.toContain('内容'); // 零行集重写——scrollback 权威重建不在即刻路
  });

  it('【R19 之一 修前红】retakeGeometry 置空差分基准：仅行数变（网格同值）固定区仍在新位全量写出（不置空即零写出——固定区不落新位）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('固定区行')); // 80×10：固定区占 0 基行 8..9
    io.rows = 14; // 只增高（宽不变——固定区网格内容逐格同值）
    io.bytes = '';
    screen.retakeGeometry();
    screen.setFixed(fixedGrid('固定区行')); // 装配层 renderFixed 同网格再入位
    // 修前红：差分只比网格行内容——同值零写出，固定区滞旧行 8..9（新位应为 12..13）
    expect(io.bytes).toContain('\x1b[13;1H'); // 新基行 0 基 12 = 1 基 13 行首定位在场
    expect(io.bytes).toContain('固定区行');
  });

  it('retakeGeometry 几何未变零写出（重复事件 / 复起核对同形）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('内容')]);
    io.bytes = '';
    screen.retakeGeometry(); // 几何未变
    expect(io.bytes).toBe('');
  });

  it('retakeGeometry 缩行：durable 末行钳入新区——后续 present 起笔相对定位向上（未钳即向下越入固定区）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('一\n二\n三\n四\n五\n六\n七\n八')]); // 写满 0 基行 0..7——durable 末 = 区底 7
    io.rows = 6; // 内容区 8 行 → 3 行（区底 2）
    io.bytes = '';
    screen.retakeGeometry();
    expect(io.bytes).toContain('\x1b[1;3r');
    io.bytes = '';
    screen.present([userBlock('一\n二\n三\n四\n五\n六\n七\n八'), userBlock('追加')]);
    // 光标在屏底行 5、钳后 durable 末 = 2 → CUU 3；修前未钳 = 7 → CUD 2 向下越入固定区行
    expect(io.bytes).toContain('\x1b[3A');
    expect(io.bytes).not.toContain('\x1b[2B');
    expect(io.bytes).toContain('追加');
  });

  it('appendTransient：瞬时行直写不记 writtenBlocks（后续 present 不重写）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('块')]);
    screen.appendTransient(['✓ abc12345 后台完成']);
    io.bytes = '';
    screen.present([userBlock('块')]); // 无新块无槽——零正文写出
    expect(io.bytes).not.toContain('后台完成');
    expect(io.bytes).not.toContain('› 块');
  });
});

/* ---------------- 超视口冻结提交（批 10h R1——流式 markdown 直推编舞） ---------------- */

/** 十个 H3 标题块（每块一行 + 块间空行——append-only 全稳定流样本；两冻结 describe 共用） */
const NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const headingText = (count: number): string => {
  const heads = NUMS.slice(0, count).map((n) => `### ${n}`);
  if (count > 10) heads.push(`### 十${NUMS[count - 11] ?? '一'}`);
  return heads.join('\n\n') + '\n'; // 尾随换行——尾块终态判据
};
const sg = (n: string): string => `### ${n}\x1b[0m`; // H3 标题行收口形（R-3 整行单游程——# 前缀与正文同 bold+italic；'一'/'十一' 前缀定界不互撞）

/** 流式 markdown 槽块（epoch 指定；冻结/节律 describe 共用） */
const docSlot = (text: string, doc: StreamingMarkdown, epoch = 1): TranscriptBlock => ({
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

describe('MainScreen 超视口冻结提交', () => {
  it('稳定面前缀超视口 → 冻结升格 durable（帧一全内容恰写一次）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(headingText(10)); // 10 行 + 9 空行 = 19 行 > 容量 8（区 0..7）
    io.bytes = '';
    screen.present([docSlot(headingText(10), doc)]);
    // 冻结 11 行 + 尾段 8 行——每标题恰写一次（冻结段与尾段无重叠）
    for (const n of NUMS) {
      expect(io.bytes.split(sg(n)).length - 1).toBe(1);
    }
    expect(screen.lastSlotFrameBytes).toBeGreaterThan(0); // 帧字节计量面在场
  });

  it('闪烁负断言：帧二追加后已冻结前缀零写出（帧间未变冻结行不重写）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(headingText(10));
    screen.present([docSlot(headingText(10), doc)]);
    const text2 = headingText(11); // 追加第十一标题
    doc.update(text2);
    io.bytes = '';
    screen.present([docSlot(text2, doc)]);
    // 帧一甲案全量冻结（19 行——overflow>0 全冻）；帧二新增 2 稳定行同走冻结升格
    //（写出仅新增段——标题一..十零重写）
    for (const n of NUMS.slice(0, 10)) {
      expect(io.bytes).not.toContain(sg(n));
    }
    expect(io.bytes).toContain(sg('十一')); // 新尾冻结升格写出（帧内恰一份）
  });

  it('message_end 定稿换装：B 段跳过已冻结行（甲案全冻——定稿帧零重写）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = headingText(10);
    const doc = new StreamingMarkdown();
    doc.update(text);
    screen.present([docSlot(text, doc)]); // 甲案帧一溢出期全量冻结（19 行——freezeNow = freezable）
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(text) }]); // 定稿换装（同文同宽同行集）
    // 42 轮件 A 冻结拓宽：帧一已全冻 → B 段 skip = 19 全跳——定稿帧零块写出。
    // 锁语义升格（非放松）：修前「未冻尾（七..十）恰写一次」→「全量零重写」
    // ——与 :311 帧一恰写一次合取仍锁「恰一份」且更强（滚动源单一化实证）
    for (const n of NUMS) {
      expect(io.bytes).not.toContain(sg(n)); // 已冻全量不重写
    }
    expect(screen.lastSlotFrameBytes).toBe(0); // 无槽帧计量归零
  });

  it('定稿块与下条新槽同帧（合并帧形）：epoch 复位后置于 B 段 skip 消费——已冻前缀不重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = headingText(10);
    const doc = new StreamingMarkdown();
    doc.update(text);
    screen.present([docSlot(text, doc)]); // 甲案帧一全量冻结（19 行——freezeNow = freezable）
    io.bytes = '';
    // 合并帧形（装配层 enqueuePresent 连续 present 保末次快照——fps 帽合并窗
    // 内 message_end 定稿与紧邻下条 message_start 新槽同 op）：blocks = [定稿
    // 块, 新槽]。修前：present 入口的 epoch 复位先于 B 段取 skip → 冻结账被
    // 清零、B 段 skip=0 → 定稿块连已冻前缀全量重写（scrollback 内容双份）
    const doc2 = new StreamingMarkdown();
    doc2.update('次条流式');
    screen.present([
      { kind: 'markdown', doc: MarkdownDoc.of(text) }, // 定稿块（同文同宽同行集）
      {
        kind: 'streaming',
        epoch: 2,
        text: '次条流式',
        doc: doc2,
        thinking: '',
        thinkingDoc: null,
        thinkingSettled: false,
        thinkingExpanded: false,
        thinkingStartAt: null,
        thinkingSettledAt: null,
        theme: DEFAULT_THEME,
        toggleHint: 'ctrl+t',
      },
    ]);
    // 甲案全冻（42 轮件 A）：定稿块 skip = 19 全跳零重写；新槽区底锚写出可见
    for (const n of NUMS) {
      expect(io.bytes).not.toContain(sg(n)); // 已冻全量不重写（修前红锚：全量重写双显）
    }
    expect(io.bytes).toContain('次条流式'); // 新槽换装照常（尾窗容量区底锚下限 1 行）
  });

  it('不稳定尾（段落回流形）不冻结：尾窗化重写底段（42 轮件 A——流式期零滚动）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = 'A' + 'a'.repeat(80 * 14); // 单段落块折 15 行——恒不稳
    const doc = new StreamingMarkdown();
    doc.update(text);
    screen.present([docSlot(text, doc)]);
    io.reset();
    screen.present([docSlot(text, doc)]); // 同文——无冻结面可承接；尾窗行集逐行全等
    expect(io.frames).toHaveLength(0); // 轨道 C（流式节拍律批①）：零变更零写出（修前每帧整槽重绘）
    // 尾窗化：尾续推（末行增长——仍 15 行）时帧只重写尾窗底段（〔8,15) 7 行——零触滚写出）；
    // 修前全量整写 15 行触滚 7 行（首行 • A 滚入 scrollback——残卷病灶源）。帽外顶行流式期
    // 暂不可见（mutable tail 语义——42 轮件 A）
    const grown = text + 'a'.repeat(40);
    doc.update(grown);
    screen.present([docSlot(grown, doc)]);
    expect(io.bytes).not.toContain('• \x1b[0mA'); // 首行（A 起头）不在尾窗——帽外
    expect(io.bytes).toContain('aaaa'); // 尾窗折行底段在场（重写证据；注⑩ bullet 槽前缀随行 dim）
  });

  it('不稳尾段溢出尾窗化（42 轮件 A 修前红）：表格尾块流式期零滚动沉淀、定稿整表恰一份', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 30 行表（表头 + 定界 + 28 数据行）——表格尾块恒不稳（列宽回流）、溢出容量 8
    const text =
      '| key | value |\n| --- | ----- |\n' +
      Array.from({ length: 28 }, (_, i) => `| k${i} | v${i} |`).join('\n') +
      '\n';
    const doc = new StreamingMarkdown();
    doc.update(text);
    screen.present([docSlot(text, doc)]);
    io.reset();
    screen.present([docSlot(text, doc)]); // 流式帧二（同文重呈）——轨道 C：零变更零写出
    expect(io.frames).toHaveLength(0);
    // 表续推一行（帧写出观测窗）：修前红锚 = 尾段整写全表 → 头部行 k0 写出（触滚滚入 scrollback 残卷源）
    const grown = text + '| k28 | v28 |\n';
    doc.update(grown);
    screen.present([docSlot(grown, doc)]);
    expect(io.bytes).not.toContain('k0'); // 帽外顶行不写出（尾窗 = 底段）
    expect(io.bytes).toContain('k28'); // 尾窗底段在场（最新行可见性）
    expect(io.bytes).toContain('k27');
    // 定稿换装：整表全量直写（B 段 skip=0——表格未冻）恰一份（合法滚动）
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(text) }]);
    expect(io.bytes.split('k0').length - 1).toBe(1); // 定稿整表恰一份
  });

  it('尾窗骤缩：截断带 stale 行 EL 清理（D 段覆盖性回归锁——预期落绿）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 帧 k：长表尾窗满区（尾窗 7 行占满滚动区）
    const longText =
      '| key | value |\n| --- | ----- |\n' +
      Array.from({ length: 28 }, (_, i) => `| k${i} | v${i} |`).join('\n') +
      '\n';
    const doc = new StreamingMarkdown();
    doc.update(longText);
    screen.present([docSlot(longText, doc)]);
    // 帧 k+1：partial 回缩骤短（4 行表）——前帧尾窗残行须被 EL 清（v1 边界的
    // 清除带须覆盖尾窗截断带——A6 定谳：物理末行 ≤ 逻辑账末行恒成立）
    const shortText = '| key | value |\n| --- | ----- |\n| k0 | v0 |\n';
    doc.update(shortText);
    io.bytes = '';
    screen.present([docSlot(shortText, doc)]);
    expect(io.bytes).toContain('\x1b[K'); // EL 清行在场（stale 尾行擦除）
    expect(io.bytes).toContain('k0'); // 新尾窗内容在场
  });

  it('降档纯文本（doc = null）零冻结：尾窗化底段重写（42 轮件 A——流式期零滚动）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = 'b'.repeat(80 * 12); // 12 行纯文本 > 容量 8
    screen.present([slotBlock(text)]);
    // 尾窗化：首帧只写尾窗底段（〔5,12) 7 行——首行 • b 在帽外）；doc 空则
    // freezable 恒 0（零冻结维持）——续行 2 空格前缀形在场（注⑩ bullet 槽）
    expect(io.bytes).toContain('\r  b'); // 尾窗底段写出（降档腿同轴尾窗化）
    expect(io.bytes).not.toContain('• \x1b[0mb'); // 首行帽外（mutable tail 语义）
    io.reset();
    screen.present([slotBlock(text)]); // 同文重呈——轨道 C：零变更零写出
    expect(io.frames).toHaveLength(0);
    screen.present([slotBlock(text + 'b'.repeat(80))]); // 尾续推一行——重写尾窗底段
    expect(io.bytes).toContain('\r  b');
    expect(io.bytes).not.toContain('• \x1b[0mb');
  });
});

/* ---------------- 溢出释放节律（挖掘 43 轮件 B——releasedSlotLines 账 + Smooth/CatchUp 两档） ---------------- */

/**
 * 节律锁语料族：稳定标题前缀 + 长不稳段落尾（无尾随换行 → 尾块恒不稳）。
 * 不稳段落 ≥ 尾窗帽 → 尾窗全被段落行占据——**未冻稳定行不在尾窗可见域**，
 * 冻结升格时点可由帧词面精确观测（冻则在冻结位恰写一次、未冻则零次）——
 * 纯标题语料下未冻稳定行在尾窗可见，升格时点词面不可分。
 */
const paraText = (headCount: number): string => headingText(headCount) + 'A' + 'a'.repeat(80 * 20);

describe('MainScreen 溢出释放节律（43 轮件 B）', () => {
  /** 节律屏：pacing on（80×10 固定区 2 同基础 rig——now 全经 present 参数注入） */
  const makePacingScreen = (): { io: MemoryTerminalIO; screen: MainScreen } => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    return { io, screen: new MainScreen(io, { fixedHeight: FIXED, streamReleasePacing: true }) };
  };

  it('①Smooth 节奏：溢出期稳定行 +2/帧匀速冻结（开账即全量后接管）', () => {
    const { io, screen } = makePacingScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(paraText(6)); // 6 标题 + 3 空行 = 11 行稳定——首帧开账即全量（零重放）
    screen.present([docSlot(paraText(6), doc)], 0, { now: 0 });
    // 帧2：+2 标题（+4 稳定行）→ 积压 4 → Smooth +2：恰冻 '七'，'八' 留账未升格
    const text2 = paraText(8);
    doc.update(text2);
    io.bytes = '';
    screen.present([docSlot(text2, doc)], 0, { now: 100 });
    expect(io.bytes).toContain('### 七'); // 冻结升格写出（尾窗被段落占——在场即升格）
    expect(io.bytes).not.toContain('### 八'); // 未释放——零写出（非尾窗可见）
    expect(screen.releaseBacklogActive).toBe(true); // 积压观测面在场（tick 排空腿驱动源）
    // 帧3：同文重呈 → Smooth 再 +2 → '八' 升格、账追平
    io.bytes = '';
    screen.present([docSlot(text2, doc)], 0, { now: 116 });
    expect(io.bytes).toContain('### 八');
    expect(screen.releaseBacklogActive).toBe(false); // 追平即归零
  });

  it('②CatchUp 深门：一帧注入 ≥8 行稳定 → 当帧一跳式全量追平', () => {
    const { io, screen } = makePacingScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(paraText(6));
    screen.present([docSlot(paraText(6), doc)], 0, { now: 0 }); // 开账全冻 11 行
    const text2 = paraText(11); // +5 标题（+10 稳定行）→ backlog 10 ≥ 8 深门
    doc.update(text2);
    io.bytes = '';
    screen.present([docSlot(text2, doc)], 0, { now: 100 });
    expect(io.bytes).toContain('### 十一'); // burst 跳到队尾——Smooth 形 '十一' 不可能当帧升格
    expect(screen.releaseBacklogActive).toBe(false); // 一跳即追平
  });

  it('③CatchUp 龄门 + 时戳生命周期：积压 ≥120ms 追平；追平清戳 + null 门重戳（小积压再入仍 Smooth）', () => {
    const { io, screen } = makePacingScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(paraText(6));
    screen.present([docSlot(paraText(6), doc)], 0, { now: 0 }); // 开账全冻；追平清戳 null
    const text2 = paraText(8);
    doc.update(text2);
    screen.present([docSlot(text2, doc)], 0, { now: 100 }); // Smooth +2 → 积压 2、戳 = 100
    // 帧3：同文停流 120ms → 龄门 CatchUp 一跳追平（深门 2 < 8 不触）
    io.bytes = '';
    screen.present([docSlot(text2, doc)], 0, { now: 220 }); // 220 − 100 = 120 ≥ 120
    expect(io.bytes).toContain('### 八'); // 龄门追平升格
    expect(screen.releaseBacklogActive).toBe(false);
    // 帧4：追平后再注 4 行小积压——陈戳已清 + null 门重戳 → 仍 Smooth（+2 非
    // CatchUp）：'九' 升格、'十' 留账。若陈戳残留（=100/220），400 − 戳 ≥ 120
    // → 误 CatchUp → '十' 当帧在场 → 红（陈戳清 + null 门双锁锚）
    const text4 = paraText(10);
    doc.update(text4);
    io.bytes = '';
    screen.present([docSlot(text4, doc)], 0, { now: 400 }); // backlog 4 < 8 深门不触
    expect(io.bytes).toContain('### 九');
    expect(io.bytes).not.toContain('### 十');
  });

  it('④让位与回缩：stableNow 回缩帧零新冻结 + 冻结前缀回缩腿重冻恰一次（账卫生面）', () => {
    const { io, screen } = makePacingScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(paraText(6));
    screen.present([docSlot(paraText(6), doc)], 0, { now: 0 }); // 开账全冻 11 行
    doc.update(paraText(8));
    screen.present([docSlot(paraText(8), doc)], 0, { now: 100 }); // Smooth +2：'七' 冻、积压 2
    // 回缩帧：doc 回 6 标题（11 行稳定）→ stableNow 11 < released 13 → 让位；
    // frozen 13 > stableNow 11 → 冻结前缀回缩腿（durableEndRow 回退——scrollback
    // 旧行副本是 append-only 物理律接受代价）。帧面：零新冻结、无积压
    const text3 = paraText(6);
    doc.update(text3);
    io.bytes = '';
    screen.present([docSlot(text3, doc)], 0, { now: 150 });
    expect(io.bytes).not.toContain('### 八'); // 已裁块零冻结（从未升格——账不越 stableNow）
    expect(screen.releaseBacklogActive).toBe(false); // 让位后无积压（账卫生观测面）
    // 再增长：'七' 经回缩腿退账后重冻恰一次（让位账从 11 起算——无残留虚账）
    doc.update(paraText(7));
    io.bytes = '';
    screen.present([docSlot(paraText(7), doc)], 0, { now: 200 });
    expect(io.bytes.split('### 七').length - 1).toBe(1); // 重冻恰一次
  });

  it('⑤新槽开账即全量：epoch 变更哨兵腿——旧槽回缩小账不跨槽（新槽首帧无积压）', () => {
    const { io, screen } = makePacingScreen();
    screen.start();
    const docA = new StreamingMarkdown();
    docA.update(paraText(6));
    screen.present([docSlot(paraText(6), docA, 1)], 0, { now: 0 }); // 槽 A 开账全冻
    docA.update(paraText(3));
    screen.present([docSlot(paraText(3), docA, 1)], 0, { now: 50 }); // 槽 A 回缩 → released 让位至 5
    // 槽 B（epoch 2）首帧：开账即全量（哨兵 −1 消费）——旧槽小账 5 不跨槽误判
    // 积压；坏形（无开账）released 5 < stableNow 11 → releaseBacklogActive true → 红
    const docB = new StreamingMarkdown();
    docB.update(paraText(6));
    io.bytes = '';
    screen.present([docSlot(paraText(6), docB, 2)], 0, { now: 100 });
    expect(io.bytes).toContain('### 六'); // 开账全量冻结（全稳定前缀当帧升格）
    expect(screen.releaseBacklogActive).toBe(false); // 开账即全量零积压
  });

  it('⑥混合形回归锁（42 轮洞修前红）：不稳尾 > 窗容——冻结写真稳定前缀、定稿零缺行', () => {
    const { io, screen } = makeScreen(); // 缺省 pacing off——正确性修复不受节律门控
    screen.start();
    const text = paraText(4); // 4 闭标题（7 稳定行）+ 21 行不稳段落——42 轮 PoC 几何
    const doc = new StreamingMarkdown();
    doc.update(text);
    io.bytes = '';
    screen.present([docSlot(text, doc)]);
    // 修前（42 轮单调用帽耦合）：effectiveStart 回抬 → 冻结循环写窗底段落行、
    // 标题 0 次写出（PoC 实证红锚）——修后冻结带帽无穷恒取 [frozen, total)
    for (const n of NUMS.slice(0, 4)) {
      expect(io.bytes.split(`### ${n}`).length - 1).toBe(1); // 标题恰写一次（冻结升格）
    }
    expect(io.bytes).not.toContain('• A'); // 段落首行帽外——流式期零段落头部沉淀
    // 定稿换装：frozenSlotLines 真值 → B 段 skip 恰好——标题零重写 + 段落全量直写
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(text) }]);
    for (const n of NUMS.slice(0, 4)) {
      expect(io.bytes).not.toContain(`### ${n}`); // 已冻全量 skip（修前虚账 skip 过头定稿缺行）
    }
    expect(io.bytes).toContain('aaaa'); // 段落定稿直写（合法滚动）
  });

  it('⑦窗头 = frozen 不变量：混合形帧冻结带首行 = 稳定前缀首行（非段落行）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = paraText(4);
    const doc = new StreamingMarkdown();
    doc.update(text);
    io.bytes = '';
    screen.present([docSlot(text, doc)]);
    // 帧字节序：稳定前缀首行先于任何段落行——修前冻结带写窗底段落行（段落
    // 词面先现或标题缺席）
    const stripped = stripAnsi(io.bytes);
    expect(stripped.indexOf('### 一')).toBeGreaterThanOrEqual(0); // 在场前置（修前 −1）
    expect(stripped.indexOf('### 一')).toBeLessThan(stripped.indexOf('aaaa')); // 前缀先行
  });

  it('⑧pacing off（缺省）+ now 在场：恒全量冻结（42 轮行为零回退）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = paraText(10); // 10 标题 19 稳定行 + 不稳段落尾
    const doc = new StreamingMarkdown();
    doc.update(text);
    io.bytes = '';
    screen.present([docSlot(text, doc)], 0, { now: 500 }); // pacing off 门优先于节拍
    for (const n of NUMS) {
      expect(io.bytes.split(`### ${n}`).length - 1).toBe(1); // 全量冻结恰一次
    }
  });

  it('⑨now 缺席（同步直出档）：时基失效恒全量追平（回退形）', () => {
    const { io, screen } = makePacingScreen(); // pacing on 但 now 缺席——回退形
    screen.start();
    const text = paraText(10);
    const doc = new StreamingMarkdown();
    doc.update(text);
    io.bytes = '';
    screen.present([docSlot(text, doc)]); // 无 opts——+Infinity 时基
    for (const n of NUMS) {
      expect(io.bytes.split(`### ${n}`).length - 1).toBe(1); // 全量追平恰一次
    }
    expect(screen.releaseBacklogActive).toBe(false); // 全量形零积压
  });
});

/* ---------------- 思考前缀冻结面（批 10i R1——stableSlotLineCount 消费） ---------------- */

describe('MainScreen 思考前缀冻结', () => {
  /**
   * 思考槽块（标签行 + doc 行——settled 判据参数化；折叠档 thinkingDoc 不消费）。
   * clock = 注④本地钟双戳（settled 帧传 → 标签 `思考 · Xs` 定稿档；缺席 =
   * 诚实无时长形——对拍语料不涉时长）。
   */
  const thinkSlot = (
    text: string,
    doc: StreamingMarkdown,
    thinking: string,
    settled: boolean,
    clock?: { readonly startAt: number; readonly settledAt: number },
  ): TranscriptBlock => ({
    kind: 'streaming',
    epoch: 1,
    text,
    doc,
    thinking,
    thinkingDoc: null,
    thinkingSettled: settled,
    thinkingExpanded: false,
    thinkingStartAt: clock?.startAt ?? null,
    thinkingSettledAt: clock?.settledAt ?? null,
    theme: DEFAULT_THEME,
    toggleHint: 'ctrl+t',
  });

  it('settled 思考标签行入冻结面（帧二标签零重写——思考行全稳可冻）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(headingText(10)); // 标签 1 行 + doc 19 行 = 20 行 > 容量 8
    screen.present([thinkSlot(headingText(10), doc, '想法', true, { startAt: 1000, settledAt: 4500 })]);
    io.bytes = '';
    doc.update(headingText(11)); // 追加第十一标题（doc 尾续推）
    screen.present([thinkSlot(headingText(11), doc, '想法', true, { startAt: 1000, settledAt: 4500 })]);
    expect(io.bytes).not.toContain('思考 · 3s'); // 标签行已冻——帧间不重写（注④定稿档标签）
    expect(io.bytes).toContain(sg('十一')); // 新尾仍写出（尾段重写）
  });

  it('思考在场未定 → 冻结面整体为空（不稳头行不可跳——前缀连续律；尾窗化底段重写）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    doc.update(headingText(10)); // 交错形：doc 稳定溢出但末思考块在末文本块后
    screen.present([thinkSlot(headingText(10), doc, '想法', false)]);
    io.reset();
    // 思考文增长而标签行帽外（mutable tail 语义）——尾窗行集逐行全等：轨道 C 零写出
    screen.present([thinkSlot(headingText(10), doc, '想法在继续', false)]);
    expect(io.frames).toHaveLength(0);
    // 尾窗化（42 轮件 A）：零冻结 → 尾窗起点 = total − cap 无跳行——doc 尾续推时
    // 尾段重写在场（未冻证据——冻结面前缀连续）；标签行帽外流式期暂不可见
    doc.update(headingText(11));
    screen.present([thinkSlot(headingText(11), doc, '想法在继续', false)]);
    expect(io.bytes).toContain(sg('十一')); // 尾窗底段（doc 尾行）重写——重写域活着
    expect(stripAnsi(io.bytes)).not.toContain('思考中'); // 标签行帽外（mutable tail 语义）
  });

  it('message_end 换装：thinking 块 + markdown 块跳过已冻前缀（含标签行——不重写不重复）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const text = headingText(10);
    const doc = new StreamingMarkdown();
    doc.update(text);
    screen.present([thinkSlot(text, doc, '想法', true, { startAt: 1000, settledAt: 4500 })]); // 甲案帧一全量冻结（21 行——freezeNow = freezable）
    io.bytes = '';
    screen.present([
      {
        kind: 'thinking',
        text: '想法',
        expanded: false,
        theme: DEFAULT_THEME,
        toggleHint: 'ctrl+t',
        doc: MarkdownDoc.of('想法'),
      },
      { kind: 'markdown', doc: MarkdownDoc.of(text) },
    ]);
    // 42 轮件 A 甲案：帧一已全冻（21 行 = 标签 + gap + doc 全量）→ B 段 skip
    // 全跳——换装帧零块写出（零重写锁：修前「未冻尾恰写一次」观测点随全冻
    // 消失，与帧一恰写一次合取仍锁恰一份且更强）
    expect(io.bytes).not.toContain('思考'); // 已冻标签行不重写（换装块无时长形标签零写出）
    for (const n of ['七', '八', '九', '十']) {
      expect(io.bytes).not.toContain(sg(n)); // 已冻全量不重写
    }
  });

  it('冻结后交错形终值标签（挂账解挂批让位形）：翻回 false 冻结账让位重画 → 再定终值 → 定稿换装收敛', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 帧一 settled 冻结（批 10i 稳态行为保持不变）：标签 + doc 前缀共 12 行入冻结账
    const doc = new StreamingMarkdown();
    doc.update(headingText(10));
    screen.present([thinkSlot(headingText(10), doc, '想法', true, { startAt: 1000, settledAt: 3000 })]);
    // 帧二交错：后到思考使 settled 翻回 false——已冻标签行变不稳内容，冻结账
    // 为不稳头行让位重算（收缩到稳定面 0）、让位行回换装重写域（尾窗化后重
    // 写域 = 尾窗底段自视口顶起笔——帽外顶行流式期暂不可见；修前红锚迁移：
    // 让位 bug 复发形 = 尾写仍自旧冻账起 → 尾窗空零写出）
    io.bytes = '';
    screen.present([thinkSlot(headingText(10), doc, '想法继续', false)]);
    expect(io.bytes.split(sg('十')).length - 1).toBe(1); // 尾窗底段（doc 尾行）自视口顶起笔重写——让位账清零证据
    expect(io.bytes).not.toContain('思考 · 2s'); // 旧定稿档标签不在让位重画帧
    // 帧三再定终值（文本续推使 settled 翻回 true）：冻结面自让位账重建，标签携
    // 终值时长（注④末次 settled 重戳——5s）入冻
    io.bytes = '';
    doc.update(headingText(11));
    screen.present([thinkSlot(headingText(11), doc, '想法继续延伸', true, { startAt: 1000, settledAt: 6000 })]);
    expect(io.bytes).toContain('思考 · 5s'); // 终值标签可见（修前红：旧冻账不清、终值标签永被跳过）
    // 帧四定稿换装：thinking + markdown 块跳过帧三已冻前缀（含终值标签行——同函数两渲染不漂移）
    io.bytes = '';
    screen.present([
      {
        kind: 'thinking',
        text: '想法继续延伸',
        expanded: false,
        theme: DEFAULT_THEME,
        toggleHint: 'ctrl+t',
        doc: MarkdownDoc.of('想法继续延伸'),
      },
      { kind: 'markdown', doc: MarkdownDoc.of(headingText(11)) },
    ]);
    expect(io.bytes).not.toContain('思考'); // 已冻终值标签不重写（换装收口）
    expect(io.bytes).not.toContain(sg('十一')); // 甲案帧三已全冻——换装帧零重写（恰一份之零重复侧）
  });
});

/* ---------------- 批 10k 遗漏修：块账绝对位与固定区越界防御 ---------------- */

describe('MainScreen 块账绝对位与越界防御（批 10k 遗漏修）', () => {
  it('blocksOffset 对账：前缀裁块（trim 饱和）后增量只写新块——不漏写不重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('A'), userBlock('B'), userBlock('C')], 0);
    io.bytes = '';
    // trim 语义：前缀裁一块（A 离队）+ 尾增新块 D——blocksOffset = 已裁数
    screen.present([userBlock('B'), userBlock('C'), userBlock('D')], 1);
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0mD'); // 新块不漏写（相对块数对账在 trim 后误判零新增）
    expect(io.bytes).not.toContain('\x1b[0m' + 'A'); // 裁块不重写（已交 scrollback 物理不可回改）
    expect(io.bytes).not.toContain('\x1b[0m' + 'B'); // 在场旧块不重写（增量语义）
  });

  it('repaint 携 blocksOffset：裁块后全量重写不含已裁前缀账漏写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('A'), userBlock('B')], 0);
    io.bytes = '';
    screen.repaint([userBlock('B'), userBlock('C')], 1); // 切焦重画（trim 已裁 A）
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0mB');
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0mC');
    expect(io.bytes).not.toContain('\x1b[0m' + 'A');
  });

  /* ---- 41 轮件 I：repaint 清 scrollback（purge）+ trimmed 垫行 ---- */

  it('【件 I 修前红】repaint 清 scrollback：r+2J+H+3J 单写（重画=权威重建——scrollback 镜像最新重建）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.repaint([userBlock('内容')]);
    // 修前红：CLEAR_SCREEN（2J+H）不清 scrollback——无 r 前置无 3J 尾随
    expect(io.bytes).toContain('\x1b[r\x1b[2J\x1b[H\x1b[3J');
  });

  it('【件 I 修前红】repaint 携 blocksOffset>0：全量重建帧首垫 dim 提示行（trimmed 补偿告知）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.repaint([userBlock('B'), userBlock('C')], 2); // 全量重建帧（账重置 → start=0）+ 两块裁前史
    // 修前红：超帽 trimmed 前史唯一物理载体是 scrollback（purge 已清）——无补偿告知
    expect(io.bytes).toContain('── 前史已省 2 块 · /history 查看全量 ──');
    expect(io.bytes).toContain('\x1b[2m── 前史已省 2 块'); // dim 形（buildSgr dim 位——弱化非正文语义）
    // 提示行自身即分隔：其后首块剥通用外垫（R-1 豁免位延伸）——user 块内包
    // 夹空行是块内行保留——恰一空行间隔非两空行（外垫未剥形 = 外素垫 + 内
    // 包夹双空行）
    expect(io.bytes).toContain('──\x1b[0m\x1b[K\n\r\x1b[K\n\r\x1b[1;2m› \x1b[0mB');
    expect(io.bytes).not.toContain('──\x1b[0m\x1b[K\n\r\x1b[K\n\r\x1b[K\n\r\x1b[1;2m› \x1b[0mB');
  });

  it('【件 I 防回归守卫】增量帧（start>0）与无裁块帧不垫提示行', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('A'), userBlock('B'), userBlock('C')], 0);
    io.bytes = '';
    // 触帽 trim 形：前缀裁一块 + 尾增新块——start=2 增量帧只写新块（防每新块帧重复刷屏）
    screen.present([userBlock('B'), userBlock('C'), userBlock('D')], 1);
    expect(io.bytes).not.toContain('前史已省');
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0mD'); // 新块照写（对照 trim 语义锁）
    // 无裁块全量重建帧：offset=0 恒不垫（blocksOffset>0 是垫行前提）
    io.bytes = '';
    screen.repaint([userBlock('A')], 0);
    expect(io.bytes).not.toContain('前史已省');
  });

  it('固定区超屏（总高 > 行数）零负行定位——baseRow 钳 0（畸形几何防御位）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 12 行固定区 > 10 行屏（段溢出形——②段优先级截断挂账，此处锁兜底不产废字节）
    const tall = new CellGrid(COLS, 12);
    tall.writeText(0, 0, '超高固定区');
    screen.setFixed(tall);
    expect(io.bytes).not.toMatch(/\x1b\[-\d+;\d+H/); // 负行 cup = 废字节（终端吃掉或错位）
  });
});

describe('writeLine 控制字节兜底（2026-09-20 TUI 修复组 1 批 F2）', () => {
  it('appendTransient 残余 C0 剥除——CR 不落屏（回列即覆写正文）、调用方 SGR 序列保留', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    // 调用方（TuiBackend）序列化的瞬时行可能夹带残余控制字——writeLine 是
    // inline 面落屏末道防线：CR/NUL/DEL 剥除；SGR 配色 ESC 序列是合法载荷保留
    screen.appendTransient(['a\rb\x00', `x\x1b[31mred\x1b[0m`]);
    expect(io.bytes).toContain('\rab\x1b[K\n'); // CR 在内容段内剥除（前导 \r 是 CR 起笔定位）
    expect(io.bytes).not.toContain('a\rb');
    expect(io.bytes).toContain('x\x1b[31mred\x1b[0m\x1b[K\n'); // SGR 序列原样过线
  });

  it('durable 块路径同律（writeLine 单点——present 追加直写同走兜底）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    // user 块文本经 wrapText 已源头消毒——此处注入残余控制字验证 writeLine
    // 兜底独立于上游（appendTransient 形直喂）
    screen.appendTransient(['n\x07o']);
    expect(io.bytes).toContain('\rno\x1b[K\n'); // BEL 剥除
  });

  it('tab 透传终端（2026-12-03 R121 翻档——07 篇 L219 消毒律勘注「tab 先展两空格」不再适用；修前红：展开两空格）', () => {
    // 第五役 G7 原把残余 tab 展开两空格对齐「tab 记 2」四面；R121 翻 8 列停靠行 aware——
    // inline 主屏透传 `\t` 交终端自身停靠（codex history_cell/messages.rs:49 同律），
    // 宽度账四面（graphemeWidth 记 0 / writeText 行 aware / sanitizeDisplayText 缺省保留 /
    // 发射面 ansiLineWidth 行 aware）统一到 8 列停靠：终端展开与账一致、零 autowrap 漂账
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.appendTransient(['a\tb']);
    expect(io.bytes).toContain('\ra\tb\x1b[K\n'); // tab 原样过线（C0 剥除律保持——tab 例外）
    expect(io.bytes).toContain('\t');
  });

  it('tab 行宽度账按 8 列停靠（修前红：tab 记 2 → 1 物理行、零续行预清）：行宽越屏即 2 物理行 + 续行预清', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    // '\t' + 73 字符：tab@0 推 8 → 总宽 81 > 80 列 → 2 物理行（R32 不预折行物理行账同口径）
    // —— writeLine 写出前发续行预清（SavePosition → 下移清行 → Restore）
    screen.appendTransient(['\t' + 'x'.repeat(73)]);
    expect(io.bytes).toContain('\t');
    expect(io.bytes).toContain('\x1b7'); // SAVE_CURSOR——续行预清在场 = 账判 2 物理行
    expect(io.bytes).toContain('\x1b8'); // RESTORE_CURSOR
    // 对照：恰 80 列宽（tab 8 + 72）单物理行、零预清
    io.bytes = '';
    screen.appendTransient(['\t' + 'x'.repeat(72)]);
    expect(io.bytes).not.toContain('\x1b7');
  });

  it('【乙 M3 修前红】右缘 \\t 不置 pending-wrap：8 列屏 123456\\t 照发 EL_TO_EOL 清末列残影，123456\\ta 满列才豁免', () => {
    const io = new MemoryTerminalIO(8, ROWS);
    const screen = new MainScreen(io, { fixedHeight: FIXED });
    screen.start();
    io.bytes = '';
    screen.appendTransient(['123456\t']);
    // 修前红：measureTerminalWrap 误置 endsAtColumnEdge=true，跳过 \x1b[K 致末列残影
    expect(io.bytes).toContain('\r123456\t\x1b[K\n');
    io.bytes = '';
    screen.appendTransient(['123456\ta']);
    // 123456\ta 恰填满末列进入 pending-wrap，豁免 \x1b[K（不擦末列 'a'）
    expect(io.bytes).toContain('\r123456\ta\n');
    expect(io.bytes).not.toContain('\r123456\ta\x1b[K\n');
  });
});

describe('tab 四面互证（第五役 S2 建议①——跨面派生不变式；2026-12-03 R121 翻 8 列停靠行 aware）', () => {
  // tab 四面各自有孤立字面量锁（width.test tabStopAdvance 行 aware 记 0 /
  // sanitizeDisplayText 缺省保留 '\t' / cell.test writeText 行 aware 展开 + 对拍锁 /
  // 本件透传锁），但单面改动连同本面字面量一起改时其余面静默漂移（fx1-A 与 G7
  // 两役连烧的同族缺陷即此漂移）——此处把同一输入在四面间做派生恒等断言：任何
  // 一面独走（如消毒层改展开只动一面、或 graphemeWidth 改记只动模型账）必有至少
  // 一腿在此红。语料与 cell.test.ts 对拍锁同册（避 ESC/LF——writeLine 与
  // sanitizeDisplayText 在此域同形，可作派生锚）
  const corpus = ['a\tbc', '\t', 'x\ty\tz', 'ab\t\tcd', '中\t文'];

  it('同输入四面恒等：消毒形宽 === 模型宽（行 aware）=== 落格推进（行 aware），发射字节 === 消毒形（tab 透传）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    for (const s of corpus) {
      const label = `s=${JSON.stringify(s)}`;
      // 消毒面 ↔ 模型面：消毒保留 tab 后总宽（行 aware 自列 0 推进）=== 模型账
      expect(stringWidth(sanitizeDisplayText(s)), label).toBe(stringWidth(s));
      // 落格面 ↔ 模型面：writeText 行 aware 展开推进列恰等于模型宽（cell 对拍锁同式收入互证册）
      const grid = new CellGrid(40, 1);
      expect(grid.writeText(0, 0, s), label).toBe(stringWidth(s));
      // 发射面 ↔ 消毒面：writeLine 落屏字节与消毒形逐字节同形（tab 原样透传交终端停靠；尾补 EL_TO_EOL）
      screen.appendTransient([s]);
      expect(io.bytes, label).toContain('\r' + sanitizeDisplayText(s) + '\x1b[K\n');
      // 发射面宽度账（ansiLineWidth 行 aware）=== 模型宽——writeLine 物理行账的源
      expect(ansiLineWidth(sanitizeDisplayText(s)), label).toBe(stringWidth(s));
    }
    // 发射面 tab 全部透传：语料全部过线后制表符原样在帧（终端自身停靠——R121）
    expect(io.bytes).toContain('\t');
  });
});

/* ================= TUI 第四役 fx2（后端组——陈宽守卫列维 + 收缩残影擦除） ================= */

describe('MainScreen 陈宽固定区守卫（fx2-A——resize 窗口陈货不写出）', () => {
  it('缩窗后、setFixed 重建前：陈宽固定区只归位不写（陈货守卫扩列维）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('固定区行')); // 80 列格入位
    io.columns = 40; // 缩窗（fixedGrid 仍是 80 列陈货）
    io.bytes = '';
    screen.handleResize([]); // repaint → present → redrawFixed：陈货窗口
    // 修前红：行维守卫不拦（陈货 2 行 ≤ 新屏 10 行）——80 列格行整段写出，
    // 40 列屏 autowrap 占 2 物理行/格行、物理行账漂移（801bdb0 家族）
    expect(io.bytes).not.toContain('固定区行');
    // 守卫跳过不毒化差分基准：随后 setFixed 新宽格仍全量重画（prevFixed 已随
    // repaint 清屏失效——与行维守卫同收敛）
    const narrow = new CellGrid(40, FIXED);
    narrow.writeText(0, 0, '新宽行');
    screen.setFixed(narrow);
    expect(io.bytes).toContain('新宽行');
  });
});

describe('MainScreen 固定区收缩残影擦除（fx2-C——setFixed 旧行 cup+EL）', () => {
  it('高度收缩：新基行之上的旧行逐行擦除（残影不滞滚动区正文域）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 高 3 格带内容入位（防空行 paint 形与擦除形字节同串——内容标记使
    // 「旧格重写」与「残影擦除」两形可区分）
    const tall = new CellGrid(COLS, 3);
    tall.writeText(0, 0, '旧固定行A');
    tall.writeText(1, 0, '旧固定行B');
    tall.writeText(2, 0, '旧固定行C');
    screen.setFixed(tall); // 固定区占 0 基行 7..9
    io.bytes = '';
    const short = new CellGrid(COLS, 1);
    short.writeText(0, 0, '新固定行');
    screen.setFixed(short); // 收缩 3 → 1：旧行 7..8 让位新滚动区——残影域
    // 修前红：差分只写新格行集（行 9），行 7/8 旧内容滞屏并入滚动区（ghost）；
    // 擦除形 = 绝对 cup + SGR 复位 + EL（行级擦除禁空格填充同律）
    expect(io.bytes).toContain('\x1b[8;1H' + '\x1b[0m' + '\x1b[K'); // 0 基行 7
    expect(io.bytes).toContain('\x1b[9;1H' + '\x1b[0m' + '\x1b[K'); // 0 基行 8
    expect(io.bytes).toContain('新固定行'); // 新格行 9 正常入位
  });
});

/* ---------------- 渲染热路径 D1：槽呈现走尾窗 ---------------- */

describe('槽呈现尾窗化（渲染热路径 D1——冻结前缀不重渲染）', () => {
  it('冻结后续帧字节面零漂移：冻结前缀行只写一次、后续帧只写尾段（既有冻结测试族之上的双写负断言）', () => {
    // 80×10、固定区 2 → 滚动区 8 行；超视口长 doc 触发冻结升格
    const { io, screen } = makeScreen();
    const longDoc = new StreamingMarkdown();
    longDoc.update(Array.from({ length: 30 }, (_, i) => `第${i}行稳定段落`).join('\n\n'));
    const slot: TranscriptBlock = {
      kind: 'streaming',
      epoch: 1,
      text: '',
      doc: longDoc,
      thinking: '',
      thinkingDoc: null,
      thinkingSettled: true,
      thinkingExpanded: false,
      thinkingStartAt: null,
      thinkingSettledAt: null,
      theme: DEFAULT_THEME,
      toggleHint: 'ctrl+t',
    };
    screen.present([slot], 0);
    const frame1 = io.bytes;
    io.bytes = ''; // 收帧边界（逐帧记录语义——本文件同律）
    // 冻结区内样本：块 10-19（行 20-38，深在首帧冻结前缀内部——非尾段过渡带）
    expect((frame1.match(/第1[0-9]行稳定段落/g) ?? []).length).toBe(10); // 冻结确发生（非伪绿）
    // 续帧：doc 再增长——已冻行不得再写（append-only 物理律：冻结行永不再写；
    // 尾段行重写与「尾段新冻升格」是换装域正常语义，不在本负断言样本内）
    longDoc.update(Array.from({ length: 31 }, (_, i) => `第${i}行稳定段落`).join('\n\n') + '\n\n尾段新行');
    screen.present([slot], 0);
    const frame2 = io.bytes;
    expect((frame2.match(/第1[0-9]行稳定段落/g) ?? []).length).toBe(0); // 冻结前缀内部零重写
    expect(frame2).toContain('尾段新行'); // 尾段照常整写
  });

  it('词法锁：present 槽渲染走尾窗单源（renderSlotTailLines 恰三处 = import + 冻结带/尾窗带双消费；旧全量私法除名）', () => {
    const src = readFileSync(new URL('./main-screen.ts', import.meta.url), 'utf8');
    // 43 轮件 B 分离双渲染：冻结带（帽无穷恒取全段——混合形洞根杀）与尾窗带
    // （帽 = 区底余量）各消费一次——观测点随消费位迁移翻新（恰两处 → 三处）
    expect((src.match(/renderSlotTailLines/g) ?? []).length).toBe(3);
    expect((src.match(/renderSlotLines\(/g) ?? []).length).toBe(0); // 修前红锚：旧私法在场
  });
});

/* 挖掘 29 轮件 6：空态引导「放不下不写」守卫按 durable 末折算（头卡占位同缺席）。
 * 几何：15 行屏 × 固定区 6 → 区底 = 15−6−1−1 = 7（行 0..7 共 8 行）；头卡 4 行
 * （R29/spec-1 平面形：行 0..3 = 前导空行 + 首行 + model + directory，
 * durableEndRow=4）+ 引导 5 行（行 4..8）——末行越区底 7 触滚头卡上移；
 * 旧守卫只按全高（5 > 8 否）误放行。同几何无头卡（起笔行 0，末行 4 ≤ 7）照常
 * 在场——同屏对照锁非全局缺席。 */
describe('空态引导守卫扣 durable 末（挖掘 29 轮件 6——R-7 头卡占位后紧几何诚实缺席）', () => {
  /** 头卡块（R-7 durable 首块——renderBlockLines 走 4 行平面形，块携主题） */
  const headerBlock: TranscriptBlock = {
    kind: 'session-header',
    version: '0.1.1',
    model: 'm1',
    directory: '/d',
    theme: DEFAULT_THEME,
  };

  it('头卡占位后引导越区底诚实缺席（修前红：旧守卫按全高放行——末行写越区底触滚头卡上移漂账）', () => {
    const io = new MemoryTerminalIO(COLS, 15);
    const screen = new MainScreen(io, { fixedHeight: 6 });
    screen.start();
    screen.present([headerBlock]); // 头卡 4 行落账（durableEndRow=4）
    expect(io.bytes).toContain('berry-agent'); // 头卡确在场（防误锁假绿——占位前提确达）
    io.bytes = ''; // 收帧边界（逐帧记录语义——本文件同律）
    screen.setEmptyGuide(['引导一', '引导二', '引导三', '引导四', '引导五']);
    screen.present([headerBlock]); // 零对话块 + 头卡在场——drawEmptyGuide 判几何
    expect(io.bytes).not.toContain('引导一'); // 修前红位：末行（行 8）越区底（7）——诚实缺席零画出
  });

  it('同几何无头卡照常在场（对照锁：缺席归因于 durable 末占位非全局缺席）', () => {
    const io = new MemoryTerminalIO(COLS, 15);
    const screen = new MainScreen(io, { fixedHeight: 6 });
    screen.start();
    screen.setEmptyGuide(['引导一', '引导二', '引导三', '引导四', '引导五']);
    screen.present([]); // 零块零头卡——起笔行 0 末行 4 全在区内
    expect(io.bytes).toContain('引导一'); // 全高容得下（8 行 ≥ 5 行）——照常在场
  });
});

describe('主屏直写链接全链（挖掘 36 轮〔5〕OSC-8——组合根真装配锁）', () => {
  it('markdown 链接块直写：OSC-8 ST 终界在场存活 + 全输出零 BEL【修前红：现行零 OSC-8 发射】', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of('见 [文档](https://example.com/page)') }]);
    // ST 终界形开链在场（writeLine ESC 保留律——\x1b\\ 两字节双双存活）
    expect(io.bytes).toContain('\x1b]8;;https://example.com/page\x1b\\');
    expect(io.bytes).toContain('\x1b]8;;\x1b\\'); // 闭链在场
    expect(io.bytes).not.toContain('\x07'); // BEL 零在场——ST 终界定谳的物理依据钉死（writeLine 剥除域）
  });

  it('裸 URL 文本行同发（markdown 裸段后注元数据同链化——仅元数据零观感变）【修前红】', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of('见 https://example.com/a. 后续') }]);
    expect(io.bytes).toContain('\x1b]8;;https://example.com/a\x1b\\'); // 尾随 '.' 剥离后目标
  });

  it('非 web scheme 零链发射（mailto 链接不产 OSC-8——诚实不链；回归锁）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of('[邮件](mailto:a@b.c)') }]);
    expect(io.bytes).not.toMatch(/\x1b\]8;/); // 零开链零闭链（label underline 照常）
  });
});

/* ---------------- 不预折 URL 行物理行账（2026-12-02 R32——整行仅 URL 不预折交终端软折；append-only 块账按物理行计） ---------------- */

describe('MainScreen 不预折 URL 行物理行账（R32）', () => {
  const url = `https://example.com/${'a'.repeat(90)}`; // 109 列 + bullet 2 = 111 → 80 列下 2 物理行

  it('durable 写行按 ceil(宽/列宽) 推进 cursorRow——后续块从真实 durable 末起笔（修前账 1 行：CUU 距离多 1、后块起笔覆盖 URL 续行）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(url) }]);
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(url) }, userBlock('第二')]);
    // 首块 1 渲染行 = 2 物理行 → durable 末 = 行 2 → CUU 距离 9 − 2 = 7（修前 8A）
    expect(io.bytes.startsWith('\x1b[?2026h\x1b[?25l\x1b[7A')).toBe(true);
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m第二\x1b[K\n');
  });

  it('槽行账按物理行计：越宽 URL 槽行回缩后余行 EL 清到真实底（修前账 1 行→续行残屏）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const wide = new StreamingMarkdown();
    wide.update(url);
    screen.present([slotBlockOf(url, wide)]);
    io.bytes = '';
    const short = new StreamingMarkdown();
    short.update('hi');
    screen.present([slotBlockOf('hi', short)]);
    // 上帧槽末物理行 = durable 末 + 2 − 1；新槽 1 物理行 → 光标在其后一行 → 恰 1 行待 EL 清
    expect(io.bytes.split('\r\x1b[K').length - 1 + io.bytes.split('\x1b[B\r\x1b[K').length - 1).toBe(1);
  });

  it('整行仅 URL 不预折的物理行数与终端口径一致：恰等列宽不产额外行、宽 1 列即多 1 行', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // '• ' + 78 = 80 列恰满 → 1 物理行；'• ' + 79 = 81 列 → 2 物理行
    const exact = new StreamingMarkdown();
    exact.update('https://example.com/' + 'a'.repeat(59)); // 78 列
    screen.present([slotBlockOf('https://example.com/' + 'a'.repeat(59), exact)]);
    io.bytes = '';
    const over = new StreamingMarkdown();
    over.update('https://example.com/' + 'a'.repeat(60)); // 79 列
    screen.present([slotBlockOf('https://example.com/' + 'a'.repeat(60), over)]);
    // 恰满帧槽账 1 → 新槽 2 物理行写至更底；回缩方向另测——此处锁恰满不产幻影第 2 行：
    // 2 物理行写前有 1 次续行预清（\x1b7\x1b[1B\r\x1b[K\x1b8），行写完 LF 后直归屏底（零 D 段余行清除）
    expect(io.bytes).toContain('\x1b7\x1b[1B\r\x1b[K\x1b8');
    expect(io.bytes.endsWith('\x1b[K\n\x1b[10;1H\x1b[?25h\x1b[?2026l')).toBe(true);
  });
});

/* ---------------- R33 行级稳定：长开栏代码块流式升格与性能回归（07 §4.1 L211 R33） ---------------- */

describe('MainScreen R33 长开栏代码块行级升格与段落行级稳定', () => {
  it('200 行开栏代码块流式中段：首屏外行冻结写入滚动区（进 scrollback 可回看），单帧字节量有界不随长度线性增长，闭栏零重复写', () => {
    const { io, screen } = makeScreen(); // 80×10 固定区 2 → 滚动区 7 行
    screen.start();
    const doc = new StreamingMarkdown();
    let acc = '```ts\n';
    doc.update(acc);
    screen.present([docSlot(acc, doc)]);

    let emitted = '';
    const frameBytes: number[] = [];
    for (let i = 0; i < 200; i++) {
      acc += `const line_${String(i).padStart(3, '0')} = ${i};\n`;
      doc.update(acc);
      io.bytes = '';
      screen.present([docSlot(acc, doc)]);
      emitted += stripAnsi(io.bytes);
      frameBytes.push(screen.lastSlotFrameBytes);
    }

    // 流式中段（仍开栏未闭）：首屏之外的早期行（line_000..line_180）已经冻结写入滚动区（进 scrollback 可回看）
    expect(emitted).toContain('line_000');
    expect(emitted).toContain('line_050');
    expect(emitted).toContain('line_150');
    // 关键判据：流式到第 199 行仍未闭栏时，已冻行须已被写出且后段闭栏帧不得再一跳全量补写早期行
    //（修前块级稳定：开栏期 stable=0 → line_000..line_192 既不在屏也不在滚动区，直到闭栏帧才一跳全量升格）
    const lateMaxBytes = Math.max(...frameBytes.slice(100));
    expect(lateMaxBytes).toBeLessThan(2048);

    // 闭栏帧：开栏期首屏外行已逐行冻结入 scrollback，闭栏帧不得再补写早期行（line_000 / line_050 / line_150）
    acc += '```\n';
    doc.update(acc);
    io.bytes = '';
    screen.present([docSlot(acc, doc)]);
    const closeFramePlain = stripAnsi(io.bytes);
    expect(closeFramePlain).not.toContain('line_000');
    expect(closeFramePlain).not.toContain('line_050');
    expect(closeFramePlain).not.toContain('line_150');
    expect(screen.lastSlotFrameBytes).toBeLessThan(2048);

    // 定稿换装：已冻早期行（line_000..line_150）在定稿帧零重复写出
    io.bytes = '';
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(acc) }]);
    const finalPlain = stripAnsi(io.bytes);
    expect(finalPlain).not.toContain('line_000');
    expect(finalPlain).not.toContain('line_050');
    expect(finalPlain).not.toContain('line_150');
  });

  it('多源行段落流式中段：已换行源行冻结后帧间零重写，未换行尾行仅在尾窗预览', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const doc = new StreamingMarkdown();
    // 12 行已换行源行（超出 7 行滚动区容量 → 触发冻结升格）+ 1 行未换行尾
    const lines = Array.from({ length: 12 }, (_, i) => `para_line_${String(i).padStart(2, '0')}`);
    const frame1 = lines.join('\n') + '\ntail_preview_a';
    doc.update(frame1);
    io.bytes = '';
    screen.present([docSlot(frame1, doc)]);
    expect(stripAnsi(io.bytes)).toContain('para_line_00'); // 已换行早期行冻结入滚动区
    expect(stripAnsi(io.bytes)).toContain('tail_preview_a'); // 未换行尾行在尾窗预览

    // 帧二仅延长未换行尾行：已冻结的 12 行零重写，尾窗仅重写未换行尾行
    const frame2 = lines.join('\n') + '\ntail_preview_ab';
    doc.update(frame2);
    io.bytes = '';
    screen.present([docSlot(frame2, doc)]);
    const f2Plain = stripAnsi(io.bytes);
    expect(f2Plain).not.toContain('para_line_00');
    expect(f2Plain).not.toContain('para_line_11');
    expect(f2Plain).toContain('tail_preview_ab');
  });
});

/* ---------------- Wave 2 冷读闸乙路清偿：writeLine 原位重写 EL_TO_EOL 与 URL 续行预清（阻断 #2） ---------------- */

describe('MainScreen 原位重写 EL_TO_EOL 与 URL 续行预清（阻断 #2——@xterm/headless 仿真）', () => {
  async function feedChunks(cols: number, rows: number, chunks: readonly string[]): Promise<Terminal> {
    const term = new Terminal({ cols, rows, allowProposedApi: true });
    for (const chunk of chunks) {
      await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
    }
    return term;
  }

  function rowText(term: Terminal, row: number): string {
    return term.buffer.active.getLine(row)?.translateToString(true) ?? '';
  }

  it('【阻断 #2 修前红】流式行内链接闭合与加粗闭合收缩后行尾零旧字符残影（含定稿换装）', async () => {
    const io = new MemoryTerminalIO(40, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    const chunks: string[] = [];
    const flush = (): void => {
      chunks.push(io.bytes);
      io.bytes = '';
    };
    screen.start();
    flush();

    // 1. 半截链接写满第 0 行 → 闭合为 '• docs' → 定稿换装
    const doc = new StreamingMarkdown();
    const partialLink = '[docs](https://example.com/very/long/url';
    doc.update(partialLink);
    screen.present([slotBlockOf(partialLink, doc)]);
    flush();

    const closedLink = `${partialLink})`;
    doc.update(closedLink);
    screen.present([slotBlockOf(closedLink, doc)]);
    flush();

    let term = await feedChunks(40, 10, chunks);
    expect(rowText(term, 0)).toBe('• docs');

    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(closedLink) }]);
    flush();
    term = await feedChunks(40, 10, chunks);
    expect(rowText(term, 0)).toBe('• docs');

    // 2. '**hello' → '**hello**' 同形验证
    const io2 = new MemoryTerminalIO(40, 10);
    const screen2 = new MainScreen(io2, { fixedHeight: 2 });
    const chunks2: string[] = [];
    screen2.start();
    chunks2.push(io2.bytes);
    io2.bytes = '';

    const doc2 = new StreamingMarkdown();
    doc2.update('**hello');
    screen2.present([slotBlockOf('**hello', doc2)]);
    chunks2.push(io2.bytes);
    io2.bytes = '';

    doc2.update('**hello**');
    screen2.present([slotBlockOf('**hello**', doc2)]);
    chunks2.push(io2.bytes);
    io2.bytes = '';

    const term2 = await feedChunks(40, 10, chunks2);
    expect(rowText(term2, 0)).toBe('• hello');
  });

  it('【阻断 #2 修前红】前有填满旧字符行时超宽不预折 URL 续行零旧字符残留（对标 vt100_unwrapped_url_like_clears_continuation_rows）', async () => {
    const io = new MemoryTerminalIO(20, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    const chunks: string[] = [];
    const flush = (): void => {
      chunks.push(io.bytes);
      io.bytes = '';
    };
    screen.start();
    flush();

    // 帧 1：槽内 3 行全填满 'X'（占行 0, 1, 2）
    const fill = `${'X'.repeat(18)}\n${'X'.repeat(18)}\n${'X'.repeat(18)}\n`;
    const fillDoc = new StreamingMarkdown();
    fillDoc.update(fill);
    screen.present([slotBlockOf(fill, fillDoc)]);
    flush();

    // 帧 2：槽原位改写为 2 物理行不预折 URL（宽 28 @20 列 → 行 0 写 20 列 + 行 1 写 8 列）
    // 若 writeLine 缺续行预清，行 1 后 12 列残留 'X'
    const url = 'https://ex.test/api/v1/ok';
    const urlDoc = new StreamingMarkdown();
    urlDoc.update(`${url}\n`);
    screen.present([slotBlockOf(`${url}\n`, urlDoc)]);
    flush();

    const term = await feedChunks(20, 10, chunks);
    expect(rowText(term, 0)).toBe('• https://ex.test/ap');
    expect(rowText(term, 1)).toBe('i/v1/ok');
    expect(rowText(term, 1)).not.toContain('X');
    expect(rowText(term, 2)).toBe('');

    // 帧 3：多物理行 URL 收缩为单物理行后，下方续行零残影
    const shortDoc = new StreamingMarkdown();
    shortDoc.update('ok\n');
    screen.present([slotBlockOf('ok\n', shortDoc)]);
    flush();
    const term3 = await feedChunks(20, 10, chunks);
    expect(rowText(term3, 0)).toBe('• ok');
    expect(rowText(term3, 1)).toBe('');
  });

  it('带 fillBg 背景带行（user 块）不重复发素 EL_TO_EOL，BCE 背景带保持完整', () => {
    const io = new MemoryTerminalIO(40, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    screen.start();
    io.bytes = '';
    const bgTheme = { ...DEFAULT_THEME, historyPromptBg: colorRgb('#223344') }; // R83：user 块带键
    screen.present([{ kind: 'user', text: 'hello', theme: bgTheme }]);
    // styledLineToAnsi 已发 `...EL_TO_EOL + SGR_RESET`，writeLine 不得在其后再追素 EL_TO_EOL
    expect(io.bytes).not.toContain('\x1b[K\x1b[0m\x1b[K');
    // 正向锚（首轮冷读 D-7）：带确在帧内——带缺席时上面的负断言空过，不足以证 BCE 带完整
    expect(io.bytes).toContain('\x1b[48;2;34;51;68m'); // #223344 = (34, 51, 68)
  });
});

/* ---------------- Wave 2 第二轮冷读 N2：CJK 宽字 URL 列缘早折的物理行账（终端折行模拟） ---------------- */

describe('MainScreen 宽字 URL 列缘早折物理行账（N2——@xterm/headless 仿真）', () => {
  async function feedChunks(cols: number, rows: number, chunks: readonly string[]): Promise<Terminal> {
    const term = new Terminal({ cols, rows, allowProposedApi: true });
    for (const chunk of chunks) {
      await new Promise<void>((resolve) => term.write(chunk, () => resolve()));
    }
    return term;
  }

  function rowText(term: Terminal, row: number): string {
    return term.buffer.active.getLine(row)?.translateToString(true) ?? '';
  }

  /** 前帧 3 行 X 填充 + URL 槽帧 + 定稿与增量 END/AFTER 帧（续行残影 + cursorRow 漂移双观测） */
  async function runWideUrlCase(
    cols: number,
    fillLen: number,
    url: string,
  ): Promise<{ afterUrl: Terminal; afterFollowup: Terminal }> {
    const io = new MemoryTerminalIO(cols, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    const chunks: string[] = [];
    const flush = (): void => {
      chunks.push(io.bytes);
      io.bytes = '';
    };
    screen.start();
    flush();
    // 帧 1：槽内 3 行全填满 'X'（占行 0, 1, 2——续行残留源）
    const fill = `${'X'.repeat(fillLen)}\n`.repeat(3);
    const fillDoc = new StreamingMarkdown();
    fillDoc.update(fill);
    screen.present([slotBlockOf(fill, fillDoc)]);
    flush();
    // 帧 2：URL-only 行不预折交终端软折（`• ` + URL）
    const urlDoc = new StreamingMarkdown();
    urlDoc.update(url);
    screen.present([slotBlockOf(url, urlDoc)]);
    flush();
    const afterUrl = await feedChunks(cols, 10, chunks);
    // 帧 3：URL 块定稿 → durableEndRow 须按真实物理行（3）推进；
    // 帧 4：再增量追加 END 块——若 durableEndRow 少计 1 行（漂移为 2），帧 4 的 CUU 会回到行 2 覆写 URL 末物理行
    const urlBlock: TranscriptBlock = { kind: 'markdown', doc: MarkdownDoc.of(url) };
    screen.present([urlBlock]);
    flush();
    screen.present([urlBlock, { kind: 'markdown', doc: MarkdownDoc.of('END') }]);
    flush();
    const afterFollowup = await feedChunks(cols, 10, chunks);
    return { afterUrl, afterFollowup };
  }

  it('【N2 修前红】80 列：行末剩 1 列遇双宽字整字下移——账 3 物理行，第 3 行零幻影残留、后块不漂行覆写', async () => {
    // `• ` + URL 显示宽恰 160 = 2×80：ceil 口径误判「恰满列」账 2 行且不发 EL；终端实占 3 行
    //（第 1 物理行末剩 1 列、2 列宽「中」整字下移——第二列不悬挂），第 3 行残留 `a XXXX…`
    const url = 'https://zh.wikipedia.org/wiki/a' + '中'.repeat(63) + 'a';
    const { afterUrl, afterFollowup } = await runWideUrlCase(80, 78, url);
    expect(rowText(afterUrl, 2)).toBe('a'); // 第 3 物理行：仅 URL 尾字 'a'——行尾 EL 已发、零 X 残影
    // 增量追加 END 块：行 2 保持 'a' 不被覆写、行 3 为块间空行、行 4 为 '• END'
    expect(rowText(afterFollowup, 2)).toBe('a');
    expect(rowText(afterFollowup, 3)).toBe('');
    expect(rowText(afterFollowup, 4)).toBe('• END');
  });

  it('【N2 修前红】19 列同形：宽 38 = 2×19 却占 3 物理行——第 3 行零幻影残留、END 不漂行覆写（URL 槽与瞬时行两形）', async () => {
    // 形一：URL-only 槽/定稿路（`• ` + 'https://a.co/a' + '中'×11 = 2+14+22 = 38 = 2×19）
    // 行 0 占 18 列剩 1 列 → 「中」下移；行 1 占 18 列剩 1 列 → 末「中」下移至行 2；修前行 2 残留 "中XXXXXXXXXXXXXXXXX"
    const url19 = 'https://a.co/a' + '中'.repeat(11);
    const { afterUrl, afterFollowup } = await runWideUrlCase(19, 17, url19);
    expect(rowText(afterUrl, 2)).toBe('中');
    expect(rowText(afterFollowup, 2)).toBe('中');
    expect(rowText(afterFollowup, 3)).toBe('');
    expect(rowText(afterFollowup, 4)).toBe('• END');

    // 形二：瞬时直写路（'aa' + '中'×18，显示宽 2+36 = 38 = 2×19——前有 3 行 X 占位，紧接 END 行不覆写行 2）
    const io = new MemoryTerminalIO(19, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    const chunks: string[] = [];
    const flush = (): void => {
      chunks.push(io.bytes);
      io.bytes = '';
    };
    screen.start();
    flush();
    // 用空态引导填满 0..2 三行 X（不推进 durableEndRow——下次 appendTransient 从行 0 原位覆写）
    screen.setEmptyGuide(['X'.repeat(19), 'X'.repeat(19), 'X'.repeat(19)]);
    screen.present([]);
    flush();
    screen.setEmptyGuide(null);
    screen.appendTransient(['aa' + '中'.repeat(18)]);
    flush();
    screen.appendTransient(['END']);
    flush();
    const term = await feedChunks(19, 10, chunks);
    expect(rowText(term, 2)).toBe('中'); // 修前 row2 = "中XXXXXXXXXXXXXXXXX" 或被 END 覆写
    expect(rowText(term, 3)).toBe('END'); // 修前 END 漂移落行 2 覆写末「中」
  });

  it('【N2 槽收缩清理】宽字 URL 槽行（实占 3 物理行）收缩为单行后，第 3 物理行被 D 段余行清除干净', async () => {
    // 锁 transcript.ts physicalRowsOf 与 writeLine 同用终端折行模拟：若 slotLineCount 按 ceil
    // 少记为 2，收缩为 'ok' 时 D 段只清行 1、行 2 永久残留 'a'
    const url = 'https://zh.wikipedia.org/wiki/a' + '中'.repeat(63) + 'a';
    const io = new MemoryTerminalIO(80, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    const chunks: string[] = [];
    const flush = (): void => {
      chunks.push(io.bytes);
      io.bytes = '';
    };
    screen.start();
    flush();
    const wideDoc = new StreamingMarkdown();
    wideDoc.update(url);
    screen.present([slotBlockOf(url, wideDoc)]);
    flush();
    const shortDoc = new StreamingMarkdown();
    shortDoc.update('ok');
    screen.present([slotBlockOf('ok', shortDoc)]);
    flush();
    const term = await feedChunks(80, 10, chunks);
    expect(rowText(term, 0)).toBe('• ok');
    expect(rowText(term, 1)).toBe('');
    expect(rowText(term, 2)).toBe('');
  });
});

describe('Phase 0 P0-1 / P0-2：MainScreen 单帧原子提交、三态光标状态机与异常安全', () => {
  it('单帧单次 io.write + 成对 DEC 2026 + 帧内藏光标；repaint 整段亦单次写出；withFrame 可重入合帧（P0-1）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const g = fixedGrid('› 输入');
    g.setCursor(0, 2);
    screen.setFixed(g);

    // repaint 整段（REPAINT_PURGE_CLEAR + DECSTBM + 正文 + 固定区 + 光标）合并为单次 io.write
    io.reset();
    screen.repaint([userBlock('第一'), userBlock('第二')]);
    expect(io.frames).toHaveLength(1);
    const rep = io.frames[0]!;
    expect(rep.startsWith('\x1b[?2026h\x1b[?25l')).toBe(true);
    expect(rep.endsWith('\x1b[9;3H\x1b[?25h\x1b[?2026l')).toBe(true);
    expect(rep.split('\x1b[?2026h').length - 1).toBe(1);
    expect(rep.split('\x1b[?2026l').length - 1).toBe(1);

    // withFrame 可重入合帧：setFixed + present 合并为单次 io.write 与单对 2026
    io.reset();
    const g2 = fixedGrid('› 更新');
    g2.setCursor(0, 4);
    screen.withFrame(() => {
      screen.setFixed(g2);
      screen.present([userBlock('第一'), userBlock('第二'), userBlock('第三')]);
    });
    expect(io.frames).toHaveLength(1);
    const merged = io.frames[0]!;
    expect(merged.startsWith('\x1b[?2026h\x1b[?25l')).toBe(true);
    expect(merged.endsWith('\x1b[9;5H\x1b[?25h\x1b[?2026l')).toBe(true);
    expect(merged.split('\x1b[?2026h').length - 1).toBe(1);
    expect(merged.split('\x1b[?2026l').length - 1).toBe(1);
  });

  it('零变更帧零写出；正文有写但固定区 diff 空且编辑光标未变仍发 cup 归位（P0-1）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const g = fixedGrid('› hi');
    g.setCursor(0, 4);
    screen.setFixed(g);

    // 同网格同光标：五元短路，零写出
    io.reset();
    screen.setFixed(g);
    expect(io.frames).toHaveLength(0);
    expect(io.bytes).toBe('');

    // 正文有写但固定区 diff 为空、光标声明未变：不得短路，须发 cup(8, 4) 再 ?25h
    io.reset();
    screen.present([userBlock('新增正文')]);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toContain('新增正文');
    expect(io.bytes.endsWith('\x1b[9;5H\x1b[?25h\x1b[?2026l')).toBe(true);
  });

  it('同帧内已 cup 落位后其后再零写出的 redrawFixed 仍发 cup（五元短路首项 frame.length === 0 的字节级锁——去掉该项即红）', () => {
    // 首项的唯一可分辨形（码面冷读甲路 R3）：同一 withFrame 内首次 setFixed 已把光标 cup 落位
    //（cursorRow / cursorCol 与声明一致、cursorVisible 已对齐），其后无任何写出再调一次同网格
    // setFixed——此时其余四元全等，仅「帧缓冲非空」一项可分辨。规范 L219 cr1 ②(b) 定五元为
    // 零写出短路的**充要条件**（帧内已有写出即不得短路——不逐字追踪「末笔恰为 cup」）：修后
    // 行为 = 仍追加一枚 cup；去掉首项的变异即短路少发（恰 1 枚）——本锁由此打红。
    const { io, screen } = makeScreen();
    screen.start();
    const g = fixedGrid('› 同帧双调');
    g.setCursor(0, 2);
    io.reset();
    screen.withFrame(() => {
      screen.setFixed(g);
      screen.setFixed(g); // 帧内零新增写出——按规范充要条件仍须落位（不短路）
    });
    expect(io.frames).toHaveLength(1);
    expect(io.bytes.split('\x1b[9;3H').length - 1).toBe(2); // 两次 redrawFixed 各落位一枚
    expect(io.bytes.endsWith('\x1b[9;3H\x1b[9;3H\x1b[?25h\x1b[?2026l')).toBe(true);
  });

  it('仅 cursor 显隐翻转不短路；模态 cursor: null 不发 ?25h，退出恢复先 cup 后 ?25h（P0-1 / P0-2）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // 1. 模态无输入固定区（cursor: null）→ 帧尾不发 ?25h
    const hiddenGrid = fixedGrid('模态覆盖层');
    io.reset();
    screen.setFixed(hiddenGrid);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes.startsWith('\x1b[?2026h\x1b[?25l')).toBe(true);
    expect(io.bytes.endsWith('\x1b[10;1H\x1b[?2026l')).toBe(true);
    expect(io.bytes).not.toContain('\x1b[?25h');

    // 2. 同内容同位置（rows-1, 0），仅 cursor 由 null 翻显：不可短路，须先 cup(9,0) 后 ?25h
    const shownSamePos = fixedGrid('模态覆盖层');
    shownSamePos.setCursor(FIXED - 1, 0);
    io.reset();
    screen.setFixed(shownSamePos);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe('\x1b[?2026h\x1b[?25l\x1b[10;1H\x1b[?25h\x1b[?2026l');

    // 3. 再同内容同位置由显翻隐：不可短路，写出 ?25l + cup + ?2026l（无 ?25h）
    io.reset();
    screen.setFixed(fixedGrid('模态覆盖层'));
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe('\x1b[?2026h\x1b[?25l\x1b[10;1H\x1b[?2026l');

    // 4. 再发一次同态隐帧：五元短路，零写出
    io.reset();
    screen.setFixed(fixedGrid('模态覆盖层'));
    expect(io.frames).toHaveLength(0);
  });

  it('withFrame 异常安全：内层抛错后清空脏缓冲、frameDepth 归零、失效光标态，后续帧不卡死（P0-1）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const g = fixedGrid('› ok');
    g.setCursor(0, 4);
    screen.setFixed(g);
    io.reset();

    expect(() => {
      screen.withFrame(() => {
        screen.present([userBlock('半截脏帧')]);
        throw new Error('boom');
      });
    }).toThrow('boom');
    // 异常退出：脏缓冲丢弃、零写出
    expect(io.frames).toHaveLength(0);
    expect(io.bytes).toBe('');

    // 后续同网格 setFixed 因光标已失效不会短路，且正常单帧落盘（frameDepth 已归 0）
    screen.setFixed(g);
    expect(io.frames).toHaveLength(1);
    expect(io.bytes).toBe('\x1b[?2026h\x1b[?25l\x1b[9;5H\x1b[?25h\x1b[?2026l');
  });

  it('invalidateCursorState 失效后同网格同光标须重同步，不短路（P0-1）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const g = fixedGrid('› stay');
    g.setCursor(0, 6);
    screen.setFixed(g);
    io.reset();
    screen.setFixed(g);
    expect(io.frames).toHaveLength(0); // 失效前短路

    screen.invalidateCursorState();
    screen.setFixed(g);
    expect(io.frames).toHaveLength(1); // 失效后重发 cup + ?25h 重同步
    expect(io.bytes).toBe('\x1b[?2026h\x1b[?25l\x1b[9;7H\x1b[?25h\x1b[?2026l');
  });

  it('setFixed 增高使空态引导越过 newRegionBottom 时仅清 guideSig 不清 guideRows：同帧 present 擦净区内残行无引导残影（P0-4）', async () => {
    const io = new MemoryTerminalIO(40, 12);
    const screen = new MainScreen(io, { fixedHeight: 4 });
    screen.start();
    screen.setEmptyGuide(['引导一', '引导二', '引导三', '引导四', '引导五']);
    screen.present([]); // 12 - 4 - 1 = 7 行滚动区（0..6），5 行引导落于 0..4
    // 模拟 flush 调序：先 setFixed 增高至 8 行（newRegionBottom = 12 - 8 - 1 - 1 = 2，引导底行 4 > 2），再 present([])
    const tall = new CellGrid(40, 8);
    tall.writeText(0, 0, '固定区顶');
    screen.withFrame(() => {
      screen.setFixed(tall);
      screen.present([]);
    });
    const term = new Terminal({ cols: 40, rows: 12, allowProposedApi: true });
    for (const chunk of io.frames) {
      await new Promise<void>((resolve) => term.write(chunk, resolve));
    }
    const rowOf = (r: number): string => term.buffer.active.getLine(r)?.translateToString(true) ?? '';
    // 新滚动区 0..2 内不得遗留任何旧引导残影（修前 setFixed 清零 guideRows 致 D 段漏清行 0..2）
    expect(rowOf(0)).toBe('');
    expect(rowOf(1)).toBe('');
    expect(rowOf(2)).toBe('');
    expect(rowOf(4)).toContain('固定区顶');
  });
});

describe('Phase 0 P0-8：tailCap 对齐 capacity、尾窗与引导抵底免尾随 LF、Smooth 物理高顺取与 retakeGeometry 钳 0', () => {
  async function renderXterm(cols: number, rows: number, frames: readonly string[]): Promise<Terminal> {
    const term = new Terminal({ cols, rows, allowProposedApi: true });
    for (const chunk of frames) {
      await new Promise<void>((resolve) => term.write(chunk, resolve));
    }
    return term;
  }

  const rowOf = (term: Terminal, r: number): string =>
    term.buffer.active.getLine(term.buffer.active.baseY + r)?.translateToString(true) ?? '';

  it('满屏 overflow === 0 两行尾窗两行皆渲染且末行落抵 regionBottom 免尾随 LF、不触滚不留空行（P0-8）', async () => {
    // 40×10, fixed=2 → regionBottom=6（0..6 共 7 行）。先写 5 行 durable（行 0..4 → durableEndRow=5），
    // capacity = 6 - 5 + 1 = 2；2 行流式槽（头垫 + 正文 = 2 行）overflow = 0，应恰占行 5 与行 6 且零触滚。
    const io = new MemoryTerminalIO(40, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    screen.start();
    const durable: TranscriptBlock[] = [
      { kind: 'tool-call', name: 'read', brief: '(1)' },
      { kind: 'tool-call', name: 'read', brief: '(2)' },
      { kind: 'tool-call', name: 'read', brief: '(3)' },
    ]; // 首块 1 行 + 后两块各 2 行 = 5 行（行 0..4，durableEndRow = 5）
    screen.present(durable);
    const streamStart = io.frames.length;
    screen.present([...durable, slotBlock('抵底末行正文')]);

    const term = await renderXterm(40, 10, io.frames);
    // 零触滚：scrollback（baseY）必为 0，首 durable 行仍在 row 0
    expect(term.buffer.active.baseY).toBe(0);
    expect(rowOf(term, 0)).toContain('(1)');
    // 两行尾窗均渲染：行 5 为槽头垫空行，行 6（regionBottom）承载真实末行，不再恒空
    expect(rowOf(term, 5)).toBe('');
    expect(rowOf(term, 6)).toBe('• 抵底末行正文');
    // 末条槽行免尾随 LF（写完抵底末行正文直接回 cup，不附 \n）
    const slotFrame = io.frames.slice(streamStart).join('');
    expect(slotFrame).toContain('抵底末行正文\x1b[K\x1b[10;1H');
  });

  it('抵底 2→1 回缩：未省略 LF 时 clearStart === cursorRow，精准擦净原 regionBottom 残行（P0-8）', async () => {
    const io = new MemoryTerminalIO(40, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    screen.start();
    const durable: TranscriptBlock[] = [
      { kind: 'tool-call', name: 'read', brief: '(1)' },
      { kind: 'tool-call', name: 'read', brief: '(2)' },
      { kind: 'tool-call', name: 'read', brief: '(3)' },
    ]; // 行 0..4，durableEndRow = 5，regionBottom = 6
    screen.present(durable);
    // 帧 1：2 行内容（头垫行 5 + 行 6），末行抵底 regionBottom
    screen.present([...durable, slotBlock('第一帧填满行六')]);
    const termMid = await renderXterm(40, 10, io.frames);
    expect(rowOf(termMid, 6)).toBe('• 第一帧填满行六'); // 前提：收缩前 regionBottom 确有内容
    // 帧 2：无槽收口（或回缩为空/单行），原行 6 残行必须被 D 段擦净
    screen.present(durable);

    const term = await renderXterm(40, 10, io.frames);
    expect(term.buffer.active.baseY).toBe(0);
    expect(rowOf(term, 5)).toBe('');
    expect(rowOf(term, 6)).toBe('');

    // 对照：槽内 2 行（无头垫，首槽占行 5..6）回缩为 1 行（占行 5，未抵底不省 LF），原行 6 残行须被 D 段擦净
    const io2 = new MemoryTerminalIO(40, 10);
    const screen2 = new MainScreen(io2, { fixedHeight: 2 });
    screen2.start();
    // 写 5 行首槽抵底（regionBottom=6）：5 行先填行 0..4，再长到 7 行抵底行 6，然后回缩到 6 行（占行 0..5）
    const sevenLines = Array.from({ length: 7 }, (_, i) => `row-${i}`).join('\n');
    const sixLines = Array.from({ length: 6 }, (_, i) => `row-${i}`).join('\n');
    screen2.present([slotBlock(sevenLines)]);
    screen2.present([slotBlock(sixLines)]);
    const term2 = await renderXterm(40, 10, io2.frames);
    expect(term2.buffer.active.baseY).toBe(0);
    expect(rowOf(term2, 5)).toBe('  row-5');
    expect(rowOf(term2, 6)).toBe(''); // 原 regionBottom 的 row-6 残行被 D 段擦净
  });

  it('多物理行 URL 抵底 noTrailingLf 按 physical - 1 步进不漂账（P0-8）', async () => {
    // 20 列 × 10 行, fixed=2 → regionBottom=6（0..6 共 7 行）。
    // 4 行头卡（行 0..3，durableEndRow=4）→ capacity = 6 - 4 + 1 = 3；
    // 流式槽：头垫空行（行 4）+ 2 物理行 URL（行 5..6，恰抵 regionBottom=6）→ overflow=0，末段免尾随 LF 且推进 physical-1=1 步
    const io = new MemoryTerminalIO(20, 10);
    const screen = new MainScreen(io, { fixedHeight: 2 });
    screen.start();
    const header: TranscriptBlock = {
      kind: 'session-header',
      version: '0.1.1',
      model: 'm1',
      directory: '/d',
      theme: DEFAULT_THEME,
    };
    screen.present([header]); // durableEndRow = 4
    const url = 'https://ex.test/abcdef0123456789'; // '• ' + 32 = 34 列 @20 列 → 2 物理行
    const urlDoc = new StreamingMarkdown();
    urlDoc.update(url);
    screen.present([header, slotBlockOf(url, urlDoc)]);
    const term1 = await renderXterm(20, 10, io.frames);
    expect(term1.buffer.active.baseY).toBe(0); // 零触滚（不因多物理行 URL 末段 LF 顶掉头卡）
    expect(rowOf(term1, 5)).toBe('• https://ex.test/ab');
    expect(rowOf(term1, 6)).toBe('cdef0123456789');

    // 下一帧回缩为 'ok'（头垫行 4 + '• ok' 行 5）：若多步进漂账或腐蚀 durableEndRow，将覆写头卡或漏擦行 6
    const shortDoc = new StreamingMarkdown();
    shortDoc.update('ok');
    screen.present([header, slotBlockOf('ok', shortDoc)]);
    const term2 = await renderXterm(20, 10, io.frames);
    expect(term2.buffer.active.baseY).toBe(0);
    expect(rowOf(term2, 3)).toContain('/d'); // 头卡末行完好（durableEndRow 未被腐蚀）
    expect(rowOf(term2, 5)).toBe('• ok');
    expect(rowOf(term2, 6)).toBe(''); // 原 URL 续行被 D 段擦净
  });

  it('Smooth 积压含多物理行 URL：按 frozenBand.heights 顺向累加物理高至 tailCap，零触滚且定稿每行恰 1 份（P0-8）', async () => {
    // 20 列 × 10 行, fixed=2 → regionBottom=6（容量 7）。启用 streamReleasePacing。
    const io = new MemoryTerminalIO(20, 10);
    const screen = new MainScreen(io, { fixedHeight: 2, streamReleasePacing: true });
    screen.start();
    const doc = new StreamingMarkdown();
    // 首帧建立基准（1 行稳定，released = 1）
    const p1 = 'h1\n\n';
    doc.update(p1);
    screen.present([docSlot(p1, doc)], 0, { now: 0 });
    // 帧 2：一次推进 4 条多物理行 URL 稳定行 + 未稳尾（backlog < 8 进 Smooth 匀速 +2 行）。
    // 每条 URL 占 2 物理行（@20 列），若按渲染行 slice(freezeNow, freezeNow + tailCap) 会写出 > tailCap 物理行触滚造双份重影！
    const u1 = 'https://e.co/1111111111111';
    const u2 = 'https://e.co/2222222222222';
    const u3 = 'https://e.co/3333333333333';
    const u4 = 'https://e.co/4444444444444';
    const text2 = `h1\n\n${u1}\n${u2}\n${u3}\n${u4}\nTAIL_UNSTABLE`;
    doc.update(text2);
    const f2Start = io.frames.length;
    screen.present([docSlot(text2, doc)], 0, { now: 16 });
    expect(screen.releaseBacklogActive).toBe(true); // 确进 Smooth 积压分支
    const frame2Plain = stripAnsi(io.frames.slice(f2Start).join(''));
    // 本帧冻结 h1+空行+u1（占行 0..3，tailCap=3），顺向按物理高仅容 u2（2 物理行），不得跳前写 TAIL_UNSTABLE 或越 tailCap 写 u3/u4
    expect(frame2Plain).not.toContain('TAIL_UNSTABLE');
    expect(frame2Plain).not.toContain('3333333');
    expect(frame2Plain).not.toContain('4444444');
    // 验证 frame2 时刻零越界触滚
    const termMid = await renderXterm(20, 10, io.frames);
    expect(termMid.buffer.active.baseY).toBe(0);

    // 持续推进直到积压排空，再以定稿 markdown 收口；检查每条 URL 在 scrollback + 视口中恰出现 1 份
    screen.present([docSlot(text2, doc)], 0, { now: 32 });
    screen.present([docSlot(text2, doc)], 0, { now: 48 });
    screen.present([{ kind: 'markdown', doc: MarkdownDoc.of(text2) }], 0, { now: 64 });

    const term = await renderXterm(20, 10, io.frames);
    const fullBufferLines: string[] = [];
    for (let i = 0; i < term.buffer.active.length; i++) {
      const line = term.buffer.active.getLine(i);
      if (line) fullBufferLines.push(line.translateToString(true));
    }
    const joined = fullBufferLines.join('\n');
    // 每条 URL 唯一尾码（1111/2222/3333/4444）在整份 scrollback + 视口中恰出现 1 次，零双份重影
    for (const tag of ['1111111', '2222222', '3333333', '4444444']) {
      expect(joined.split(tag).length - 1).toBe(1);
    }
    expect(joined.split('TAIL_UNSTABLE').length - 1).toBe(1);
  });

  it('drawEmptyGuide 末行抵底（10 行屏 5 行引导 / 14 行屏 4 行头卡 + 5 行引导）免尾随 LF，零触滚不腐蚀 durableEndRow（P0-8）', async () => {
    // 场景 A：10 行屏 × 固定区 4（3 行空框 + 1 状态行）→ 滚动区 5 行（0..4），5 行引导恰落抵 regionBottom=4
    const io10 = new MemoryTerminalIO(40, 10);
    const s10 = new MainScreen(io10, { fixedHeight: 4 });
    s10.start();
    s10.setEmptyGuide(['G1', 'G2', 'G3', 'G4', 'G5']);
    s10.present([]);
    const t10 = await renderXterm(40, 10, io10.frames);
    expect(t10.buffer.active.baseY).toBe(0); // 零触滚
    expect(rowOf(t10, 0)).toBe('G1'); // 首行未被顶掉
    expect(rowOf(t10, 4)).toBe('G5'); // 末行落于 regionBottom

    // 场景 B：14 行屏 × 固定区 4 → 滚动区 9 行（0..8），4 行头卡（0..3，durableEndRow=4）+ 5 行引导（4..8）恰落抵 regionBottom=8
    const io14 = new MemoryTerminalIO(60, 14);
    const s14 = new MainScreen(io14, { fixedHeight: 4 });
    s14.start();
    const header: TranscriptBlock = {
      kind: 'session-header',
      version: '0.1.1',
      model: 'm1',
      directory: '/d',
      theme: DEFAULT_THEME,
    };
    s14.setEmptyGuide(['G1', 'G2', 'G3', 'G4', 'G5']);
    s14.present([header]);
    // 随后首条用户块到达：若 drawEmptyGuide 触滚腐蚀 durableEndRow（4→3），新块会覆写头卡末行！
    s14.present([header, userBlock('首条提问')]);
    const t14 = await renderXterm(60, 14, io14.frames);
    expect(t14.buffer.active.baseY).toBe(0); // 头卡期引导零触滚（首块到来后才按正常 3+1 行落位）
    expect(rowOf(t14, 1)).toContain('berry-agent'); // 头卡未被顶掉
    expect(rowOf(t14, 3)).toContain('/d'); // 头卡末行未被新块覆写（durableEndRow 未被腐蚀）
  });

  it('retakeGeometry 极小屏缩行时 durableEndRow 下界钳 0，不落负行（P0-8）', () => {
    const io = new MemoryTerminalIO(40, 12);
    const screen = new MainScreen(io, { fixedHeight: 6 });
    screen.start();
    screen.present([userBlock('第一')]); // durableEndRow = 3
    // 缩至极小屏 4 行（rows - fixedHeight - gap - 1 = 4 - 6 - 1 - 1 = -4）
    io.rows = 4;
    screen.retakeGeometry();
    const probe = screen as unknown as { durableEndRow: number };
    expect(probe.durableEndRow).toBe(0); // 下界钳 0，绝不为负
  });
});

describe('轨道 C——流式槽尾段（C 段）行差分与 gotoRow 延后（流式节拍律批①——07 §4.1 L220 ⑤；义务 #9）', () => {
  /** 折叠思考槽块（思考在场未定——标签行单行尾段；epoch 可调） */
  const thinkSlot = (thinking: string, epoch = 1, over: Partial<Record<string, unknown>> = {}): TranscriptBlock =>
    ({
      ...slotBlock(''),
      epoch,
      thinking,
      ...over,
    }) as TranscriptBlock;
  /** 帧内是否含转录区写出（CUU 相对定位 / CR 起笔——固定区差分只用绝对 CUP） */
  const hasTranscriptWrite = (frame: string): boolean => /\x1b\[\d*[AB]/.test(frame) || frame.includes('\r');

  it('【修前红】折叠思考稳态：同槽同文连续 present 第二帧零字节（io.frames 零增）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    io.reset();
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    expect(io.frames).toHaveLength(0); // 修前红：每帧 CUU + CR + line + EL + CUP 整槽重绘
    // 上游逐事件换新块对象（内容同）——按内容差分，不按引用
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    expect(io.frames).toHaveLength(0);
  });

  it('命中支照常 redrawFixed：固定区有变时合帧恰 1 帧、仅固定区差分字节（零 CUU / CR 转录写出）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('状态A|输入'));
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    io.reset();
    screen.withFrame(() => {
      screen.setFixed(fixedGrid('状态B|输入')); // 固定区有变（同高）
      screen.present([userBlock('问'), thinkSlot('**分析中**')]); // 槽尾段未变——命中
    });
    expect(io.frames).toHaveLength(1); // 单帧原子提交不变式维持
    expect(io.frames[0]).toContain('状态B');
    expect(hasTranscriptWrite(io.frames[0]!)).toBe(false);
    // DEC 2026 同步帧包装随写出在场（有字节即发）；纯命中帧零字节不发包装
    expect(io.frames[0]!.startsWith('\x1b[?2026h\x1b[?25l')).toBe(true);
    io.reset();
    screen.withFrame(() => {
      screen.setFixed(fixedGrid('状态B|输入')); // 固定区未变
      screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    });
    expect(io.frames).toHaveLength(0);
  });

  it('未命中重写：尾行文本变 / 行数增 / 回缩余行 EL（既有槽换装语义维持）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    io.reset();
    screen.present([userBlock('问'), thinkSlot('**分析中**补完')]); // 尾行文本变
    expect(io.frames).toHaveLength(1);
    expect(io.frames[0]).toContain('补完');
    expect(hasTranscriptWrite(io.frames[0]!)).toBe(true);
    io.reset();
    screen.present([userBlock('问'), slotBlock('a'.repeat(100))]); // 行数增（1 → 2 行）
    expect(io.frames).toHaveLength(1);
    io.reset();
    screen.present([userBlock('问'), slotBlock('b')]); // 回缩——余行 EL
    expect(io.frames).toHaveLength(1);
    expect(io.frames[0]).toContain('\r\x1b[K');
  });

  it('清缓存点——appendTransient 写出（满屏触滚、durableEndRow 维持区底不变之形）：下一帧必重写槽尾段', () => {
    const { io, screen } = makeScreen();
    screen.start();
    // durable 写满滚动区（区底 = 行 7）：user 块各 3 行
    const durable = Array.from({ length: 4 }, (_, i) => userBlock(`第${i}问`));
    screen.present([...durable, thinkSlot('**分析中**')]);
    expect(io.bytes).toContain('分析中'); // 槽尾行落在区底
    io.reset();
    screen.appendTransient(['瞬时行']); // 覆写区底的槽尾行并触滚
    expect(stripAnsi(io.bytes)).toContain('瞬时行');
    io.reset();
    screen.present([...durable, thinkSlot('**分析中**')]);
    expect(io.frames).toHaveLength(1); // 缓存已清——必重写
    expect(io.frames[0]).toContain('分析中');
    expect(hasTranscriptWrite(io.frames[0]!)).toBe(true);
  });

  it('清缓存点——setFixed 固定区高变：下一帧必重写（区底迁移、尾窗随新容量重算）', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.setFixed(fixedGrid('状态A|输入'));
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    io.reset();
    const taller = new CellGrid(COLS, FIXED + 1);
    taller.writeText(0, 0, '多一行');
    screen.withFrame(() => {
      screen.setFixed(taller); // 固定区 +1 行——滚动区缩 1 行
      screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    });
    expect(io.frames).toHaveLength(1);
    expect(io.frames[0]).toContain('分析中'); // 旧槽尾行被占位推送后在新位重写
    expect(hasTranscriptWrite(io.frames[0]!)).toBe(true);
  });

  it('清缓存点——withFrame 异常丢弃脏缓冲（光标三态失效同点）：下一帧必重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    io.reset();
    expect(() =>
      screen.withFrame(() => {
        screen.present([userBlock('问'), thinkSlot('**分析中**补')]); // 进帧缓冲
        throw new Error('帧内异常');
      }),
    ).toThrow('帧内异常');
    expect(io.frames).toHaveLength(0); // 脏缓冲已丢弃——屏面仍是旧槽尾段
    screen.present([userBlock('问'), thinkSlot('**分析中**')]);
    expect(io.frames).toHaveLength(1); // 缓存随失效清——重写（屏面内容未变亦重同步）
    expect(io.frames[0]).toContain('分析中');
  });

  it('清缓存点——start / retakeGeometry / resume（invalidateCursorState 同点）其后首帧必重写；repaint / handleResize 重建帧全量重写槽尾段', () => {
    const blocks = [userBlock('问'), thinkSlot('**分析中**')];
    {
      const { io, screen } = makeScreen();
      screen.start();
      screen.present(blocks); // 首帧写出建缓存
      io.reset();
      screen.start(); // 再 start——清屏重建（缓存同清）
      io.reset();
      screen.present(blocks);
      expect(io.frames).toHaveLength(1); // start 后首帧重写
      expect(io.frames[0]).toContain('分析中');
    }
    {
      // repaint：缓存随 invalidateCursorState 清——其内全量重建重写槽尾段并重建缓存（屏面与缓存同步）
      const { io, screen } = makeScreen();
      screen.start();
      screen.present(blocks);
      io.reset();
      screen.repaint(blocks); // 权威重建
      expect(io.frames).toHaveLength(1);
      expect(io.frames[0]).toContain('分析中'); // 重建帧全量重写槽尾段
      io.reset();
      screen.present(blocks);
      expect(io.frames).toHaveLength(0); // 缓存已随重建同步——其后稳态命中
    }
    {
      const { io, screen } = makeScreen();
      screen.start();
      screen.present(blocks);
      io.reset();
      io.columns = 70;
      screen.handleResize(blocks); // 权威重建（新宽——repaint 同路）
      expect(io.frames).toHaveLength(1);
      expect(io.frames[0]).toContain('分析中');
    }
    {
      const { io, screen } = makeScreen();
      screen.start();
      screen.present(blocks);
      io.reset();
      io.columns = 70;
      screen.retakeGeometry(); // 几何收敛（不重建行集——自身一帧重设滚动区）
      io.reset();
      screen.present(blocks);
      expect(io.frames).toHaveLength(1); // retakeGeometry 后首帧重写（新宽重排）
      expect(io.frames[0]).toContain('分析中');
    }
    {
      const { io, screen } = makeScreen();
      screen.start();
      screen.present(blocks);
      io.reset();
      screen.invalidateCursorState(); // InlineDriver.resume 同点
      screen.present(blocks);
      expect(io.frames).toHaveLength(1); // resume 后首帧重写
      expect(io.frames[0]).toContain('分析中');
    }
  });

  it('清缓存点——槽关闭 / 新槽代次（尾行文本恰同）：必重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    screen.present([userBlock('问'), thinkSlot('**分析中**', 1)]);
    io.reset();
    screen.present([userBlock('问')]); // 槽关闭
    expect(io.frames).toHaveLength(1);
    expect(io.frames[0]).toContain('\x1b[K'); // 旧槽行清除
    io.reset();
    screen.present([userBlock('问'), thinkSlot('**分析中**', 2)]); // 新槽（同文本）
    expect(io.frames).toHaveLength(1); // 代次变——缓存不命中
    expect(io.frames[0]).toContain('分析中');
    io.reset();
    screen.present([userBlock('问'), thinkSlot('**分析中**', 2)]);
    expect(io.frames).toHaveLength(0); // 新槽稳态再次命中
  });

  it('清缓存点——冻结让位（stableNow < frozenSlotLines，深溢出 durableEndRow 维持之形）：让位帧必重写', () => {
    const { io, screen } = makeScreen();
    screen.start();
    const long = '字'.repeat(78 * 12); // 12 行纯文本 > 容量 8——溢出
    const settled = thinkSlot('思考完', 1, { text: long, thinkingSettled: true });
    screen.present([settled]); // 思考行已定——稳定面 2 行（标签 + 腿间垫）冻结升格
    expect(io.bytes).toContain('思考完');
    io.reset();
    screen.present([settled]);
    expect(io.frames).toHaveLength(0); // 冻结后稳态命中
    io.reset();
    screen.present([thinkSlot('思考完', 1, { text: long, thinkingSettled: false })]); // 思考翻回未定——稳定面归零
    expect(io.frames).toHaveLength(1); // 让位帧重写
    expect(hasTranscriptWrite(io.frames[0]!)).toBe(true);
  });
});
