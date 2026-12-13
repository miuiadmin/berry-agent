/**
 * TuiBackend 组合测试（批 10e-1 呈现 + 批 10e-2 交互纵切）。
 *
 * 覆盖：UiBackend 契约面（capabilities/hasAudience）、直播呈现全链
 * （聚焦流式两段 / 非聚焦摘要行）、状态面消费（转轮/工具名/启停）、
 * notify 档位符号、setStatus、tick 推帧、onRepaint 投影重建、resize 自订阅；
 * 交互纵切（10e-2）：自持输入管线与路由四层、提交路由（命令柄/应答优先）、
 * 补全弹层三源、阻塞四件浮层面板、渲染合并与 tick 自驱（手动时钟 rig）；
 * ask 撤销说明行（批 10f-3——07 §4.3 撤销面：abort 后 ⏹ 行在场 + 迟到
 * abort 不误写四路各一例）；
 * 呈现面件 7（终端外显）：起屏基线 title、按会话净计数忙态（OSC 9;4）、
 * clamp 防穿底、切焦跨路回归锁、onRepaint 点缀短 id、stop 复原两写点、
 * 保活周期重发；
 * 主题面（批 10g——07 §4.1 R2）：缺省 dark 确定性基线、auto 档 OSC 11
 * 探测编舞（查询/订阅/应答换装/同板零帧/迟到换装/畸形忽略/stop 复原）、
 * 硬退复原钩 2031 同写（七役扫描批——复原对称律）、resumeMain 复起重查
 * （七役扫描批——副屏在场窗通知丢弃的补偿面）、colorEnv 三档接线。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryTerminalIO, ProcessTerminalIO } from '../../engine/index.js';
// 模式对配对目标单源常量（R03 取形入参夹具——测试文件跨模块 import 豁免律）
import { MODE_PAIR_APPROVAL_POLICY } from '../../../conversation/index.js';
// R03 陈述段常量 / 模板（面板件公开面——首帧陈述段四行的期望单源）
import {
  DANGER_CONFIRM_NO_MORE_ASKS,
  DANGER_CONFIRM_STILL_DENIED,
  DANGER_CONFIRM_WARNING,
  dangerConfirmPolicyChangeLine,
} from '../panels/danger-tier-confirm.js';
import { CellGrid, ansiColor, colorRgb, stringWidth } from '../../engine/index.js';
import type { TodoItem } from '../../types.js';
import { AskQueue } from '../../ask-queue.js';
import { UiCore } from '../../ui-core.js';
import {
  PARENT_OWNED_ALLOWED_COMMANDS,
  TuiBackend,
  appendRecoveredAnswer,
  extractThinkingHead,
  layoutFixed,
  recoverableAnswerOf,
  wireForkEdit,
  type FixedLayoutMeasure,
  type ProcessSignalsSeam,
  type TuiBackendOptions,
  type TuiLocalCommand,
} from './tui-backend.js';
import type { GitQuery, GitQueryResult } from '../status/branch-stats.js';
import { COMPACTION_SETTLE_MAX_MS } from '../status/compaction-progress.js';
import { CHORD_WINDOW_MS, PERSISTENT_WINDOW_MS, REPRESS_CONFIRM_MS } from '../keys/leader.js';
import type { ChordTable } from '../keys/registry.js';
import { SELECTION_CAP_BYTES } from '../history/history-viewer.js';
import { buildSgr, SGR_RESET } from './ansi-rows.js';
import { buildStatusLines, type StatusPanelData } from '../panels/status-viewer.js';
import {
  buildUsageLines,
  contextRemainingPercent,
  formatTokensCompact,
  formatTokensCompactFixed,
} from '../panels/usage-viewer.js';
import { buildOsc52Copy } from './osc.js';
import { builtinPalette, DEFAULT_THEME, detectColorDepth, resolveTheme } from '../theme/index.js';
import { AltScreenHost } from '../overlay/alt-screen.js';
import { ApprovalPanel, ConfirmPanel, SelectPanel } from '../overlay/select-confirm.js';
import { ListSelectionView, centeredDialogWidth } from '../surface/index.js';
import { editorHeightCapForMode } from '../editor/height-cap.js';
import { OwnedDriver, type ScreenDriverFactory } from '../drivers/index.js';
import { shortIdOf } from './transcript.js';
import { AUTOCOMPLETE_DEBOUNCE_MS } from '../autocomplete/async.js';
import type { AutocompleteItem } from '../autocomplete/provider.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { EditorModel } from '../editor/editor-model.js';
import { EditorView } from '../editor/editor-view.js';
import type { MemoryViewerDataDeps } from '../memory/memory-viewer.js';
// /skills 开关视图契约类型（onToggle 返回位——测试文件跨模块 import 豁免律）
import type { SkillToggleEntry, SkillsToggleWriteResult } from '../panels/skills-menu.js';
import type { AgentEvent } from '../../../agent/index.js';
import type {
  AgentMessage,
  AssistantMessage,
  ImageRefContent,
  JobEntry,
  UiCallLedgerEntry,
  UiRewindPreview,
  UiSessionSummary,
  UiUsageSummary,
} from '../../../contracts/index.js';
import { BaseError } from '../../../contracts/index.js';
import { CLIPBOARD_IMAGE_UNSUPPORTED_TEXT, type ClipboardImagePayload } from './clipboard-image.js';

/**
 * spawnSync 定向单点桩（59 轮件 D-2 回归锁）：vi.mock 截获
 * node:child_process 的 spawnSync——默认透传真身（本文件全部既有用例经
 * seam 注入桩零真子进程，透传只保形不改行为），帽锁用例以
 * mockImplementationOnce 定向覆写即弃（当笔消费即还原委托形——断言红态
 * 也不泄漏给后续用例）。vi.hoisted 共享柄：mock 工厂注册位与用例断言位
 * 持同一 mock 实例（工厂内不能引用外部变量的提升律绕道）。
 */
const { spawnSyncStub, realChildProcess } = vi.hoisted(() => {
  // 真身寄存位（mock 工厂 importOriginal 后回填——委托闭包调时解析）
  const realChildProcess: { spawnSync?: (...invoke: unknown[]) => unknown } = {};
  const spawnSyncStub = vi.fn((...invoke: unknown[]) => realChildProcess.spawnSync!(...invoke));
  return { spawnSyncStub, realChildProcess };
});

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  // 双转型只过类型关（@types 重载面 vs 宽松委托形）——运行期即真身引用
  realChildProcess.spawnSync = actual.spawnSync as unknown as (...invoke: unknown[]) => unknown;
  return { ...actual, spawnSync: spawnSyncStub };
});

const COLS = 80;
const ROWS = 10;
const SESSION = 'sess-aaaaaaaaaa';

/** OSC 9;4 两序列（件 7 断言锚——字节形真源在 osc.ts 直测） */
const PROGRESS_ACTIVE = '\x1b]9;4;3\x07';
const PROGRESS_CLEAR = '\x1b]9;4;0\x07';
/** OSC 0 title 序列包装 */
const oscTitle = (t: string): string => `\x1b]0;${t}\x07`;

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

function assistantMsg(text: string): AgentMessage {
  return {
    role: 'assistant',
    content: text !== '' ? [{ type: 'text', text }] : [],
    usage,
    stopReason: 'stop',
    timestamp: 1,
  };
}

/** 混排累计快照（thinking 块在前、text 块在后——message_update 载荷形；尾块分诊测位：thinking 非空且 text 空 → 尾块 thinking） */
function mixedSnapshot(thinking: readonly string[], texts: readonly string[]): AgentMessage {
  const content: AssistantMessage['content'] = [];
  for (const chunk of thinking) content.push({ type: 'thinking', thinking: chunk });
  for (const chunk of texts) content.push({ type: 'text', text: chunk });
  return { role: 'assistant', content, usage, stopReason: 'stop', timestamp: 1 };
}

function makeBackend(
  options: Partial<TuiBackendOptions> = {},
  rows = ROWS,
): {
  io: MemoryTerminalIO;
  backend: TuiBackend;
} {
  const io = new MemoryTerminalIO(COLS, rows);
  const backend = new TuiBackend(io, {
    // 外编受控桩（挖掘 31 轮 [9]）：生产缺省闭包会真 spawn 子进程——
    // MemoryTerminalIO 测试面零真进程纪律。不涉外编的测永不触发（不按
    // ctrl+g）；误触发时 missing-editor 桩 notify 一行可诊断。外编专测
    // 显式注入覆盖此桩
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    // 收尾行时刻段时制钉 24 小时制（R29/spec-95——缺省走系统探测，测试面
    // 须与运行环境 locale 解耦；12 小时制专测显式覆写）
    hourCycle: 'h23',
    ...options,
  });
  backend.start();
  return { io, backend };
}

function emit(backend: TuiBackend, event: AgentEvent, focused = true): void {
  backend.onEnvelope({ sessionId: SESSION, event }, focused);
}

/** ANSI 转义剥除（行内槽序断言用——SGR/光标定位剥除后各槽锚词可作 indexOf 相对位置比对；与 tui-entry 同形） */
function stripAnsi(out: string): string {
  return out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

/** 任务行起笔判（活动指示两形——真彩档微光 `• ` / 非真彩 600ms 段序偶 `◦ ` dim） */
const isTaskRowText = (text: string): boolean => text.startsWith('• ') || text.startsWith('◦ ');

/**
 * 任务行屏面切片（帧字节 → 最近一次经绝对 CUP 落位、以活动指示 `• ` / `◦ ` 起头的固定区
 * 行本体——至下一个定位 / 换行控制符止）。正文槽行经 CR 相对写出、不经 CUP，故转录区的
 * `• ` 正文行不入账；传整段累计字节 = 最近一次写出的任务行（未重写的帧沿用上次写出——
 * 任务行离场〔隐藏 / 闲态〕后不再是屏面真相，离场形改按帧切片断「零任务行写出」），
 * 传单帧切片 = 本帧是否重写。缺席返 ''。
 */
function taskRowOf(frame: string): string {
  let row = '';
  const re = /\x1b\[(\d+);(\d+)H/g;
  for (let m = re.exec(frame); m !== null; m = re.exec(frame)) {
    const rest = frame.slice(m.index + m[0].length).replace(/\x1b\[[0-9;]*m/g, ''); // 样式游程先剥
    const stop = rest.search(/\x1b\[[0-9;?]*[A-Za-z]|\r|\n/);
    const text = stop < 0 ? rest : rest.slice(0, stop);
    if (isTaskRowText(text)) row = text;
  }
  return row;
}

/** 任务行活头段（活动指示之后至尾段 ` · 本轮` / 括号段 ` (` 起——律二·活头取法断言面） */
const headSegmentOf = (taskRow: string): string => taskRow.slice(2).split(/ · 本轮| \(\d/)[0] ?? '';

/** 驱动探针（转录区推帧 / 固定区落位计数——P0-3 / P0-4 同形） */
interface DriverProbe {
  driver: { present: (...args: unknown[]) => void; setFixedLayout: (...args: unknown[]) => void };
}
const spyDriver = (backend: TuiBackend): { presents: () => number; setFixed: () => number } => {
  const probe = backend as unknown as DriverProbe;
  let presents = 0;
  let setFixed = 0;
  const origPresent = probe.driver.present.bind(probe.driver);
  const origSetFixed = probe.driver.setFixedLayout.bind(probe.driver);
  probe.driver.present = (...args: unknown[]) => {
    presents += 1;
    origPresent(...args);
  };
  probe.driver.setFixedLayout = (...args: unknown[]) => {
    setFixed += 1;
    origSetFixed(...args);
  };
  return { presents: () => presents, setFixed: () => setFixed };
};

/** R03 确认闸取形入参夹具（2026-12-07 YOLO 模式对 Stage 2b-②——陈述段四行三形的数据源；配对目标取单源常量） */
const R03_POLICY = { currentPolicy: 'ask', pairPolicy: MODE_PAIR_APPROVAL_POLICY } as const;
describe('TuiBackend 契约面', () => {
  it('id / capabilities / hasAudience（阻塞四件浮层呈现——批 10e-2 交互纵切翻真）', () => {
    const { backend } = makeBackend();
    expect(backend.id).toBe('tui');
    // R141（07 篇 §4.3 L405 / L409 / L415）：TUI 实装多问题提问面板，capabilities 增 questions: true
    expect(backend.capabilities).toEqual({
      notify: true,
      confirm: true,
      select: true,
      input: true,
      questions: true,
      approval: true,
      setStatus: true,
      setWidget: false,
    });
    expect(backend.hasAudience()).toBe(true);
  });

  it('start：主屏形模式串 + 清屏 + 滚动区 + 固定区首画（编辑器 + 状态行 + DEC 2026 帧内配对藏显光标）', () => {
    const { io } = makeBackend();
    // 主屏形模式串：粘贴开 + kitty 推栈——无 1049 备屏；帧内成对 ?2026h/?2026l + ?25l/?25h，空闲终态光标可见
    expect(io.bytes).toContain('\x1b[?2004h');
    expect(io.bytes).toContain('\x1b[>5u');
    expect(io.bytes).not.toContain('\x1b[?1049h');
    expect(io.bytes).toContain('\x1b[?2026h\x1b[?25l');
    expect(io.bytes).toContain('\x1b[?25h\x1b[?2026l');
    expect(io.bytes.split('\x1b[?2026h').length).toBe(io.bytes.split('\x1b[?2026l').length);
    expect(io.bytes.lastIndexOf('\x1b[?25h')).toBeGreaterThan(io.bytes.lastIndexOf('\x1b[?25l'));
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('\x1b[1;5r'); // 10 行 - 固定区 4（编辑器 3 = 空稿内容 1 + 垫 2〔Phase 0 P0-G 空框收 3〕+ 状态行 1）- R-1 间隔 1
    expect(io.bytes).toContain('›'); // 编辑器 composer 提示符（V-0 注③——框线零占位）
    expect(io.raw).toBe(true); // raw 模式置位
  });
});

describe('TuiBackend 直播呈现', () => {
  it('聚焦流式两段：纯文本直推 → 定稿 markdown 换装', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式**段') });
    io.bytes = '';
    emit(backend, { type: 'message_end', message: assistantMsg('# 定稿标题') });
    expect(io.bytes).toContain('定稿标题'); // 定稿换装在场
    expect(io.bytes).toContain('\x1b[1;4;91m# 定稿标题\x1b[0m'); // markdown 渲染（R-3：# 前缀保留 + H1 bold+underline 单游程；R08 headingText 16 档覆写 9 → SGR 91）
  });

  it('R107 引用先到定义后到：message_end 走权威重建（清 scrollback 重画）且屏含 OSC-8 href（修前红：字面 [foo][1] 滞留、零重画）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('见 [foo][1] 说明\n') });
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('见 [foo][1] 说明\n\n[1]: https://e.com/one\n'),
    });
    io.bytes = '';
    emit(backend, { type: 'message_end', message: assistantMsg('见 [foo][1] 说明\n\n[1]: https://e.com/one\n') });
    // 权威重建：repaint 清屏走 REPAINT_PURGE_CLEAR（r+2J+H+3J——连 scrollback 一并清）
    expect(io.bytes).toContain('\x1b[3J');
    // 重画面 = 终态定义解析为链：定义行零正文、label 携 OSC-8（L274 对端注）
    expect(io.bytes).toMatch(/\x1b\]8;;https:\/\/e\.com\/one\x1b\\foo\x1b\]8;;\x1b\\(?:\x1b\[0m)? 说明/);
    expect(io.bytes).not.toContain('[foo][1]');
  });

  it('R121 inline 主屏透传 \\t（07 篇 L219 勘注）：代码块 tab 行帧含裸 tab、宽度账按 8 列停靠（修前红：展开两空格）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('```\n\tfoo\n```\n') });
    io.bytes = '';
    emit(backend, { type: 'message_end', message: assistantMsg('```\n\tfoo\n```\n') });
    // 定稿帧：bullet 槽 `• ` 前缀后裸 tab 原样过线（终端自 col 2 停靠到 8）
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m\tfoo');
    expect(io.bytes).not.toContain('•   foo'); // 修前形（两空格展开）不在场
    expect(stripAnsi(io.bytes)).toContain('\tfoo');
  });

  it('R107 对照：定义与引用同帧到达（流式期即成链）→ message_end 零权威重建（无 3J）、屏含 OSC-8', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('见 [foo][1]\n\n[1]: https://e.com/one\n'),
    });
    io.bytes = '';
    emit(backend, { type: 'message_end', message: assistantMsg('见 [foo][1]\n\n[1]: https://e.com/one\n') });
    expect(io.bytes).not.toContain('\x1b[3J');
    expect(io.bytes).toContain('\x1b]8;;https://e.com/one\x1b\\');
  });

  it('流式帧字节帽超帽降档纯文本（批 10h R1 perf 护栏——streamFrameByteCap 注入面使触发路可测）', () => {
    // 小帽注入（16 单位）：单字帧不超帽（R-4 前缀 dim 后 `\x1b[2m• \x1b[0m甲`
    // = 11 字位——注⑩ bullet 槽含前缀 SGR 一并计入帧长）；42 轮件 A 尾窗化后
    // 帧字节行数维有界（尾窗 ≤ 容量行）——触发语料改**单行超帽**形（H1 长标
    // 题行 ≈ 27 位 > 16，尾窗含该行即超帽）
    // ——超帽帧本帧仍 markdown 直推（帧已落账不回改），present 后降档（弃 doc），
    // 次帧起流式正文纯文本直推。流式节拍律批①（07 篇 L220 ⑥）起未换行待定尾行预览恒为单行
    // paragraph（不走块级分类）——超帽触发语料改**已提交**的长标题行（换行到达后入主解析）
    const { io, backend } = makeBackend({ streamFrameByteCap: 16 });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('甲') }); // 1 字节不超帽
    io.bytes = '';
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n# 标题行加长使单行超帽\n'),
    });
    expect(io.bytes).toContain('\x1b[1;4;91m# 标题'); // 超帽帧本帧仍 markdown（R-3 H1 属性游程——降档不回改已落帧；R08 +SGR 91）
    io.bytes = '';
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n# 标题行加长使单行超帽\n乙'),
    });
    expect(io.bytes).toContain('\r  乙'); // 降档纯文本直推尾窗底行（42 轮件 A 尾窗化——顶行帽外，2 空格前缀纯文本形）
    expect(io.bytes).not.toContain('\x1b[1;4'); // 零属性游程——流式 markdown 直推档已降（R-3 分辨形；前缀形兼锁 R08 的 1;4;91 游程）
    // 对称面（缺省帽 256KB 生产定值不降档）：同序列次帧仍 markdown 直推——
    // H1 属性游程在场（R-3：# 前缀保留 + bold+underline；与降档帧零游程互为分辨形）
    const ctl = makeBackend();
    emit(ctl.backend, { type: 'message_start', role: 'assistant' });
    emit(ctl.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('甲') });
    ctl.io.bytes = '';
    emit(ctl.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n# 标题行加长使单行超帽\n'),
    });
    emit(ctl.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n# 标题行加长使单行超帽\n乙'),
    });
    expect(ctl.io.bytes).toContain('\x1b[1;4;91m# 标题'); // markdown 直推档（H1 属性游程在场；R08 +SGR 91）
  });

  it('流式帧字节锁·块型族（B4——H1 例之外的闭栏代码块/表格/CJK 三形；固定注入文本非 AI 生成物）', () => {
    // 语义键 SGR 期望值按装配真源现算（dark@16 缺省档——与 rig 零 colorEnv 注入
    // 对齐）：codeKeyword→ANSI 9 / codeNumber→ANSI 12 / tableRule→ANSI 8。
    const darkTheme = resolveTheme(builtinPalette('dark'), detectColorDepth({}));
    const kwSgr = buildSgr({ fg: darkTheme.codeKeyword });
    const numSgr = buildSgr({ fg: darkTheme.codeNumber });
    const ruleSgr = buildSgr({ fg: darkTheme.tableRule });

    // 形一：闭栏代码块流式帧含高亮 SGR（闭栏才高亮——流式防闪烁律；keyword
    // 与 number 两语义键段同帧在场；R-3 裸文本形——│ 沟线 dim 段与 └─ 收尾
    // 行双退役，col 0 即代码）
    const code = makeBackend();
    emit(code.backend, { type: 'message_start', role: 'assistant' });
    emit(code.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('甲') });
    code.io.bytes = '';
    emit(code.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n```ts\nconst x = 1;\n```'),
    });
    expect(code.io.bytes).toContain(`${kwSgr}const${SGR_RESET} x = ${numSgr}1${SGR_RESET};`);
    expect(code.io.bytes).not.toContain('│'); // 沟线退役锁

    // 形二：GFM 表格流式帧含双线定界（V-3 注⑨④——表头 ━ 重线整段线色键；
    // 全框形退役：├ ┼ 交点符零在场）。24 行屏足容锁全量（43 轮件 B 分离双
    // 渲染后 10 行小屏表格形 = bullet 冻结进 scrollback + 尾行在视口、中段
    // 不稳行容量丢弃——断档在「不稳行数 > 尾窗帽 + 可冻量」时为容量语义
    // 固有；42 轮 10 行屏 ━ 在场靠错位冻结凑巧——本锁锁块型渲染非屏容量）
    const table = makeBackend({}, 24);
    emit(table.backend, { type: 'message_start', role: 'assistant' });
    emit(table.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('甲') });
    table.io.bytes = '';
    emit(table.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('甲\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |'),
    });
    expect(table.io.bytes).toContain(`${ruleSgr}━━━━━━━━━━${SGR_RESET}`); // 表头重线（表宽 = 列宽 3+3 + 两侧空格 2×2；V-3 注⑨④ 双线制——无纵向线）
    expect(table.io.bytes).not.toContain('├'); // 全框退役锁
    expect(table.io.bytes).not.toContain('┼');

    // 形三：CJK 双宽文本流式帧不截半字——折行走网格管线字素级：逐行可见宽
    // ≤ 屏宽帽（截半即越帽 autowrap 或残宽）+ 折行拼接还原全文（半字即断链）。
    // 24 行屏承载折行族全量（42 轮件 A 尾窗化后小屏尾窗截底段——本锁锁折行
    // 字素完整性非屏容量，语料全量在场须足容屏）
    const cjkText = '中文测试'.repeat(30); // 120 字素 × 宽 2 = 240 列——80 列屏折 3 行
    const cjk = makeBackend({}, 24);
    emit(cjk.backend, { type: 'message_start', role: 'assistant' });
    emit(cjk.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('甲') });
    cjk.io.bytes = '';
    emit(cjk.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(`甲\n${cjkText}`) });
    const cjkLines = cjk.io.bytes
      .split('\n')
      .filter((line) => /[中文测]/.test(line)) // CJK 段折行族（末行可恰为「测试」二字——不含「中文」串）
      .map((line) => line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\r\n]/g, ''))
      // 任务行同帧重绘（V-4 注⑪⑦——message_update 触固定区收口：R21 活动指示
      // • / ◦〔闪烁档〕+ 生成中 · 本轮 N 尾段与末折行同物理块）——剥至指示止
      .map((line) => line.replace(/[•◦] (生成中|正在对话中|思考中).*$/, ''))
      .map((line) => line.replace(/^• 甲 /, '').replace(/^  /, '')); // 首帧行 bullet 槽 + 前段 '• 甲 ' 剥除、续行 bullet 槽两空格剥除（注⑩——同帧重写混排）
    expect(cjkLines.length).toBeGreaterThanOrEqual(3); // 折 3 行（外加首帧甲行不计）
    for (const line of cjkLines) {
      expect(stringWidth(line), 'CJK 折行可见宽 ≤ 帽').toBeLessThanOrEqual(COLS);
    }
    expect(cjkLines.join('')).toBe(cjkText); // 折行零丢字零裂字——拼接还原全文
    expect(cjk.io.bytes).toContain('中文测试中文测试'); // 双宽字素成串完整在场（帧字节非碎片段）
  });

  it('聚焦 user 消息：› 前缀行（界面美化役批⑦——bold+dim 前缀段）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '帮我看下', timestamp: 1 } });
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m帮我看下\x1b[K\n');
  });

  it('非聚焦 agent 事件零正文行（07 §4.1 V-0 注①——瀑布退役，呈现归 JobPanel）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    emit(backend, { type: 'agent_start' }, false);
    emit(backend, { type: 'agent_end', status: 'failed' }, false);
    emit(backend, { type: 'agent_end', status: 'aborted' }, false);
    expect(io.bytes).not.toContain('⧗');
    expect(io.bytes).not.toContain('后台工作中');
    expect(io.bytes).not.toContain('后台失败');
  });

  it('非聚焦消息族零正文行（不建账）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    emit(backend, { type: 'message_end', message: { role: 'user', content: '后台', timestamp: 1 } }, false);
    expect(io.bytes).not.toContain('> 后台');
  });
  // 「窄屏摘要行全行入帽」锁随 summaryToAnsi 通道退役翻档（TUI 视觉重设计
  // 批 V-1 笔2）——窄屏截断风险面由 appendJobSettledLine 截断锁承接。
});

describe('TuiBackend 状态面', () => {
  it('agent_start → 活动指示 `•` 首帧（R21 缺省 bullet 样式——非真彩档裸 `•`）；agent_end → 归闲', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(stripAnsi(io.bytes)).toContain('• 正在对话中'); // 修前红锚：旧形 accent（ANSI 6）braille 首帧 \x1b[36m⠋（文案段扫光 SGR 剥除后相连）
    expect(io.bytes).not.toContain('⠋');
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('• 正在对话中');
  });

  it('agent_start → 可选 braille 转轮 accent 首帧；agent_end → 归闲（R21 可选样式 × R08：真彩档 accent 精确色 #63A8F8）', () => {
    const { io, backend } = makeBackend({
      colorEnv: { COLORTERM: 'truecolor' },
      activityIndicator: 'braille', // R21：缺省 bullet 无 accent——accent 载体取保留的可选转轮
    });
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).toContain('\x1b[38;2;99;168;248m⠋'); // accent（R08 精确色——修前 ANSI 6 cyan）转轮首帧
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('• 正在对话中');
  });

  it('agent_end 终态分档：failed ✗ / aborted ⏹ 不伪装成功（P0 静默点②——不显 ✓ 用量成功形）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed' });
    // 持有档（界面美化役批 4）：failed 到达先持有——不闪「✗」不落尾注
    //（终态揭示由 retry_wait_end aborted/exhausted 翻档；驱动侧保证 failed
    // 后必随发其一——start / end {aborted|exhausted} / 孤儿 end{resumed}
    //（overflow compacted 续入形，第七轮深扫批扩）；消费端延后翻转达成同效 UX）
    expect(io.bytes).not.toContain('✗ 失败');
    expect(io.bytes).not.toContain('✓ 用量');
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5_000 });
    expect(stripAnsi(io.bytes)).toContain('重试中 第 1/3 次'); // 退避窗在场（态③）
    expect(io.bytes).not.toContain('✗ 失败'); // 窗内仍不闪 ✗（转轮不停）
    io.bytes = '';
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(io.bytes).toContain('✗ 失败'); // 燃尽揭示——红 ✗ 终态
    expect(io.bytes).not.toContain('✓ 用量');
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.bytes).toContain('⏹ 已中止');
    expect(io.bytes).not.toContain('✓ 用量');
  });

  it('失败直呈律：errorMessage 经持有档揭示同句携因（✗ 失败 · 原因——孤立红叉禁）', () => {
    // 07 §4.1 V-0 注②：任何 ✗ 失败行必同句携带原因；agent_end failed 的
    // errorMessage 存账（持有档），retry_wait_end 终态揭示时双位（任务行态④ +
    // footer 尾注）同句携因——修前两位皆裸「✗ 失败」零上下文
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '模型渠道未配置（CHANNEL_UNKNOWN）' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5_000 });
    io.bytes = '';
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    // 任务行态④ + footer 尾注双位同句携因（主呈位 = 输入框上方位）
    expect(io.bytes).toContain('✗ 失败 · 模型渠道未配置（CHANNEL_UNKNOWN）');
    expect(io.bytes).not.toMatch(/✗ 失败[\x1b\r\n]|✗ 失败$/); // 无裸形残留（同句必携因）
  });

  it('失败终态单源化（V-3 注⑧）：✗ 揭示恰一次——footer 尾注腿退役（件 12 态④ 唯一主呈位）', () => {
    // 07 §4.1 V-3 注⑧：footer 尾注 ✗ 失败形退役——「输入框上方 + footer 尾」
    // 双位收敛为单位（/new 孤立红病灶⑤ 终局）；aborted ⏹ / completed ✓ 尾注
    // 维持（同 setStatus 载体）——本锁只退役失败腿
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '某因' });
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(io.bytes.split('✗ 失败').length - 1).toBe(1); // 修前 2：任务行态④ + footer 尾双呈
    // 邻态不受扰：aborted ⏹ 尾注维持（setStatus 载体活）
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.bytes).toContain('⏹ 已中止');
  });

  it('失败原因持有档：resumed 续入清账 + 下轮 agent_start 新账（陈原因不残留）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '旧原因' });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' }); // 续入——账待清
    emit(backend, { type: 'agent_start' }); // 新 run 起——旧账必清
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed' }); // 无 errorMessage 形
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(io.bytes).toContain('✗ 失败'); // 兜底裸形（无因可携——诚实缺席非陈因）
    expect(io.bytes).not.toContain('旧原因'); // 陈原因零残留
  });

  it('tool_execution_start → ⚙ 工具名段优先；end → 清工具', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'tool_execution_start', toolCallId: 'tc1', name: 'grep', arguments: {} });
    expect(stripAnsi(io.bytes)).toContain('⚙ 搜索文本 …');
    io.bytes = '';
    emit(backend, { type: 'tool_execution_end', toolCallId: 'tc1', result: {} as never });
    expect(stripAnsi(io.bytes)).not.toContain('⚙ 搜索文本');
  });

  it('非聚焦事件不驱动状态面（状态行是聚焦会话的）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    emit(backend, { type: 'agent_start' }, false);
    expect(io.bytes).not.toContain('⠋');
  });

  it('setStatus：闲态文案呈现（last-writer-wins）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    backend.setStatus(SESSION, '就绪');
    expect(io.bytes).toContain('就绪');
  });

  it('tick：忙态推帧、闲态零写出（R21 bullet 样式——固定区差分写出：可观测变化 = 600ms 闪烁翻帧 ◦）', () => {
    const rig = makeInteractive();
    rig.backend.tick();
    const idleBytes = rig.io.bytes.length;
    rig.backend.tick();
    expect(rig.io.bytes.length).toBe(idleBytes); // 闲态 tick 零写出
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    rig.io.bytes = '';
    rig.clock.advance(700); // tick 80ms 节律推进——跨 600ms 闪烁段界
    expect(stripAnsi(rig.io.bytes)).toContain('◦ 正在对话中'); // 奇段 ◦（dim）——tick 通知重绘有据
    expect(rig.io.bytes).not.toContain('⠙'); // bullet 样式帧位不动
  });

  it('braille 可选样式装配（R21 settings activityIndicator 键——TuiBackendOptions.activityIndicator 单值下装）：转轮 accent 帧——R77 帧按墙钟推导、tick 不推帧', () => {
    // 真彩档——accent 取 R08 精确色（16 档 accent 合法缺席，转轮无色字节——见上「缺省注入缺席」用例）
    const { io, backend } = makeBackend({ activityIndicator: 'braille', colorEnv: { COLORTERM: 'truecolor' } });
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).toContain('\x1b[38;2;99;168;248m⠋'); // accent（R08 精确色）转轮首帧——可选样式保留
    io.bytes = '';
    backend.tick();
    expect(io.bytes).not.toContain('⠙'); // R77：tick 只通知重绘不推帧位（帧 = elapsed ÷ 100ms）
    backend.stop();
    // 墙钟跨过 100ms 帧界才到第二帧（注入钟 rig——32ms tick 节拍下 100ms 帧距不变：
    // tick 落 32/64/96 时帧位仍 0，128 处首次越过帧界）
    const rig = makeInteractive({ activityIndicator: 'braille', colorEnv: { COLORTERM: 'truecolor' } });
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    rig.io.bytes = '';
    rig.clock.advance(100);
    expect(rig.io.bytes).not.toContain('⠙'); // 96ms 处仍首帧
    rig.clock.advance(30);
    expect(rig.io.bytes).toContain('⠙');
    rig.backend.stop();
  });

  it('动效门禁用形装配（挖掘 35 轮 B2+B4）：animations=false → 忙态渲染 • 静态符 + tick 零写出', () => {
    // TuiBackendOptions.animations 单值下装链（tui-entry 装配铸真源——本测
    // 锁 backend 消费位：taskLine 禁用形 + tick 早退）
    const { io, backend } = makeBackend({ animations: false });
    emit(backend, { type: 'agent_start' }); // 态变触固定区重画（禁用形仍达——态变/供数变才重绘律）
    expect(io.bytes).toContain('•'); // 静态符（非 braille 帧）
    expect(io.bytes).not.toContain('⠋');
    io.bytes = '';
    backend.tick();
    expect(io.bytes).toBe(''); // 禁用形 tick 零重绘（80ms 自重排停摆）
  });
});

describe('TuiBackend notify / repaint / resize', () => {
  it('notify 三档着色（R72——07 篇 L196 R72 批注翻档）：info/success 头符 dim + 正文默认色（修前红 = 整行 DIM）；warn 整行 warning 键（16 档回退 error 键——主题 × 状态合流批）/ error 整行 theme.error + 符号维持 ✗／⚠', () => {
    const { io, backend } = makeBackend();
    const errorSgr = buildSgr({ fg: DEFAULT_THEME.error });
    backend.notify('普通', { level: 'info' });
    // info 档：头符 `• ` dim、正文默认色（行尾 SGR_RESET 复原）——V-0 注③ 整行 dim 回执弱化自此翻档
    expect(io.bytes).toContain('\r\x1b[2m• \x1b[0m普通\x1b[K\n');
    backend.notify('成了', { level: 'success' });
    expect(io.bytes).toContain('\x1b[2m✓ \x1b[0m成了'); // success 同形
    backend.notify('小心', { level: 'warn' });
    expect(io.bytes).toContain(`${errorSgr}⚠ 小心${SGR_RESET}`); // 修前红：裸文本无色（16 档 warning 缺席 → 回退 error 键同色）
    expect(io.bytes).not.toContain('\x1b[2m⚠');
    backend.notify('坏了', { level: 'error' });
    expect(io.bytes).toContain(`${errorSgr}✗ 坏了${SGR_RESET}`); // 修前红：裸文本
    expect(io.bytes).not.toContain('\x1b[2m✗');
    backend.notify('缺省档');
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m缺省档'); // 缺省 = info 档
    // 续行 2 列缩进维持：多行消息续行不带符号
    io.bytes = '';
    backend.notify('首行\n次行');
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m首行');
    expect(io.bytes).toContain('首行\x1b[K\n\r  次行'); // 行写出 = EL + LF + CR 回首（行协议既有形）——续行 2 列缩进无符号
  });

  it('notify hint 位（R72——07 §4.3 契约加法）：同行尾段 dim `• 消息 hint`；窄宽折行/多行 hint 整段下行不劈裂（dim）；alert 档 hint 统一着 dim', () => {
    const { io, backend } = makeBackend();
    backend.notify('已保存', { level: 'info', hint: '重启后生效' });
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m已保存 \x1b[2m重启后生效\x1b[0m'); // 修前红：hint 位不存在
    // 消息已折多行 → hint 整段下行（续行 dim、2 列缩进）
    io.bytes = '';
    backend.notify('配置已写入数据目录下的设置文件，部分键需要重新加载才会生效，请留意后续提示', {
      level: 'info',
      hint: '重启后生效',
    });
    expect(stripAnsi(io.bytes)).toContain('  重启后生效');
    expect(io.bytes).toContain('\x1b[2m  重启后生效\x1b[0m');
    expect(io.bytes).not.toContain(
      '\x1b[2m• \x1b[0m配置已写入数据目录下的设置文件，部分键需要重新加载才会生效，请留意后续提示 \x1b[2m重启',
    );
    // 窄宽（20 列）：消息单行但同行容不下 hint → hint 整段下行
    const narrowIo = new MemoryTerminalIO(20, 10);
    const narrow = new TuiBackend(narrowIo, {
      externalEditor: async () => ({ status: 'missing-editor' as const }),
      hourCycle: 'h23',
    });
    narrow.start();
    narrowIo.bytes = '';
    narrow.notify('这是一条比较长的通知消息', { level: 'info', hint: '提示语' });
    expect(stripAnsi(narrowIo.bytes)).toContain('  提示语');
    narrow.stop();
    // alert 档（error / warn）正文着警示色、hint 着 dim（07 篇 L403「同行尾段 dim 提示」；B-N1）
    io.bytes = '';
    backend.notify('出错了', { level: 'error', hint: '稍后重试' });
    expect(io.bytes).toContain(`${buildSgr({ fg: DEFAULT_THEME.error })}✗ 出错了${SGR_RESET} \x1b[2m稍后重试\x1b[0m`);
    io.bytes = '';
    backend.notify('注意', { level: 'warn', hint: '请核对配置' });
    expect(io.bytes).toContain(
      `${buildSgr({ fg: DEFAULT_THEME.warning ?? DEFAULT_THEME.error })}⚠ 注意${SGR_RESET} \x1b[2m请核对配置\x1b[0m`,
    );
    // 多行 hint 不劈裂同行（B-N1：hintLines.length > 1 时整段下行，首行不拆到消息尾部）
    io.bytes = '';
    backend.notify('操作完成', { level: 'info', hint: '第一行说明\n第二行说明' });
    expect(stripAnsi(io.bytes)).not.toContain('操作完成 第一行说明');
    expect(io.bytes).toContain('\x1b[2m  第一行说明\x1b[0m');
    expect(io.bytes).toContain('\x1b[2m  第二行说明\x1b[0m');
    io.bytes = '';
    backend.notify('出错了', { level: 'error', hint: '第一行提示\n第二行提示' });
    expect(stripAnsi(io.bytes)).not.toContain('出错了 第一行提示');
    expect(io.bytes).toContain('\x1b[2m  第一行提示\x1b[0m');
    expect(io.bytes).toContain('\x1b[2m  第二行提示\x1b[0m');
    // hint 缺席 / 空白 = 零段
    io.bytes = '';
    backend.notify('无提示', { level: 'info', hint: '   ' });
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m无提示');
  });

  /* ---- Job 终态收口单行（TUI 视觉重设计批 V-1 笔2——07 §4.1 V-0 注①聚合律） ---- */

  /** JobEntry 夹具（终态三形） */
  function settledEntry(name: string, status: 'completed' | 'killed' | 'failed', detail?: string): JobEntry {
    return {
      id: 'job-1',
      name,
      kind: 'subagent',
      owner: SESSION,
      status,
      startedAt: 1,
      terminal: { status, at: 2, ...(detail !== undefined ? { detail } : {}) },
    };
  }

  it('appendJobSettledLine 三态：✓ 完成 / ✗ 携因 / ⏹ 已停止（瞬时行——追加即定稿）', () => {
    const { io, backend } = makeBackend();
    const plain = (s: string): string => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
    backend.appendJobSettledLine(settledEntry('任务A', 'completed'));
    expect(plain(io.bytes)).toContain('✓ 任务A · 完成');
    backend.appendJobSettledLine(settledEntry('任务B', 'failed', '模型渠道未配置（CHANNEL_UNKNOWN）'));
    expect(plain(io.bytes)).toContain('✗ 任务B · 模型渠道未配置（CHANNEL_UNKNOWN）');
    backend.appendJobSettledLine(settledEntry('任务C', 'killed', '归属围栏收口'));
    expect(plain(io.bytes)).toContain('⏹ 任务C · 已停止 · 归属围栏收口');
  });

  it('✗/✓ 符号段分色（success/error 语义键着色——两态 SGR 前缀相异）', () => {
    const { io, backend } = makeBackend();
    backend.appendJobSettledLine(settledEntry('任务A', 'completed'));
    backend.appendJobSettledLine(settledEntry('任务B', 'failed', '原因'));
    const okColor = io.bytes.match(/\x1b\[([0-9;]*)m✓/)?.[1];
    const badColor = io.bytes.match(/\x1b\[([0-9;]*)m✗/)?.[1];
    expect(okColor).toBeDefined(); // 符号段带 SGR 前缀（语义色非裸文本）
    expect(badColor).toBeDefined();
    expect(okColor).not.toBe(badColor); // 成功/失败分色（theme 具体色值自由）
  });

  it('【主题 × 状态合流批修前红】exec 收尾行 ✓／✗ 走 status 单源工厂：恒 bold（终端 ANSI 2／1 + SGR 1）；自定义板覆写随行', () => {
    // 修前：两段 `{ fg }` 无 bold（SGR 32 / 31）——本锁红（07 篇 L196 R72 批注 ②「status
    // 消费位（…exec 收尾行…）取终端 ANSI 色板位 2／1 且恒 bold」）
    const { io, backend } = makeBackend();
    io.bytes = '';
    backend.appendJobSettledLine(settledEntry('任务A', 'completed'));
    expect(io.bytes).toContain(`\x1b[1;32m✓${SGR_RESET} 任务A · 完成`);
    io.bytes = '';
    backend.appendJobSettledLine(settledEntry('任务B', 'failed', '原因'));
    expect(io.bytes).toContain(`\x1b[1;31m✗${SGR_RESET} 任务B · 原因`);
    // 自定义板 success / error 显式 rgb：收尾行符号随覆写（bold 不丢）
    const custom = makeBackend({
      theme: 'custom-settled',
      customThemeOverlay: { success: { r: 1, g: 2, b: 3 }, error: { r: 4, g: 5, b: 6 } },
      colorEnv: { COLORTERM: 'truecolor' },
    });
    custom.io.bytes = '';
    custom.backend.appendJobSettledLine(settledEntry('任务A', 'completed'));
    custom.backend.appendJobSettledLine(settledEntry('任务B', 'failed', '原因'));
    expect(custom.io.bytes).toContain(`\x1b[1;38;2;1;2;3m✓${SGR_RESET} 任务A · 完成`);
    expect(custom.io.bytes).toContain(`\x1b[1;38;2;4;5;6m✗${SGR_RESET} 任务B · 原因`);
  });

  it('【主题 × 状态合流批修前红】notify warn 档取 `warning` 键三档色域帧：16 档回退 error 键（ANSI 1）/ 256 档最近邻 / 真彩 exact——error 档仍 error 键', () => {
    // 修前：warn 档借 error 键同色——256 / 真彩两帧为 ANSI 1，本锁红（07 篇 L282 ⑤
    // 「notify warn 档在 warning 键落地后取 ⚠ + warning 色且 not dim」）
    // 16 档（MemoryTerminalIO 缺省）：warning undefined → 回退 error 键 = 终端 ANSI 1
    const c16 = makeBackend();
    c16.io.bytes = '';
    c16.backend.notify('小心', { level: 'warn' });
    expect(c16.io.bytes).toContain(`\x1b[31m⚠ 小心${SGR_RESET}`);
    expect(c16.io.bytes).not.toContain('\x1b[2m⚠'); // not dim
    // 真彩档（显式 dark、探测缺席——首选色按档直出 #c4a767 exact）
    const tc = makeBackend({ theme: 'dark', colorEnv: { COLORTERM: 'truecolor' } });
    tc.io.bytes = '';
    tc.backend.notify('小心', { level: 'warn' });
    expect(tc.io.bytes).toContain(`\x1b[38;2;196;167;103m⚠ 小心${SGR_RESET}`);
    expect(tc.io.bytes).not.toContain('\x1b[31m⚠'); // error 借键旧形退场
    tc.io.bytes = '';
    tc.backend.notify('坏了', { level: 'error' });
    expect(tc.io.bytes).toContain(`\x1b[31m✗ 坏了${SGR_RESET}`); // error 档不换键
    // 256 档（最近邻降采——与主题解析值同源；非色板位）
    const c256 = makeBackend({ theme: 'dark', colorEnv: { TERM: 'xterm-256color' } });
    const warning256 = resolveTheme(builtinPalette('dark'), '256').warning;
    expect(typeof warning256).toBe('number');
    expect(warning256).toBeGreaterThanOrEqual(16);
    c256.io.bytes = '';
    c256.backend.notify('小心', { level: 'warn' });
    expect(c256.io.bytes).toContain(`${buildSgr({ fg: warning256! })}⚠ 小心${SGR_RESET}`);
    expect(c256.io.bytes).not.toContain('\x1b[31m⚠');
  });

  it('失败原因超长截断单行（一句话帽——不溢出屏宽产漂账物理行）', () => {
    const { io, backend } = makeBackend();
    backend.appendJobSettledLine(settledEntry('任务B', 'failed', '原因'.repeat(120)));
    const visible = io.bytes.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');
    expect(visible).toContain('任务B'); // 名段在呈现
    // 原因段受一句话帽：预算 = 80 − 名宽 6 − 尾段 6 = 68 可见宽，「原因」每段宽 4 → 至多 17 段
    const reasonCount = (visible.match(/原因/g) ?? []).length;
    expect(reasonCount).toBeGreaterThan(0);
    expect(reasonCount).toBeLessThanOrEqual(17);
  });

  it('killed 归因超长截断单行（detail 填满预算整行可见宽 ≤ 屏宽——预算算式 nameW+14 收口）', () => {
    const { io, backend } = makeBackend();
    backend.appendJobSettledLine(settledEntry('任务C', 'killed', '因'.repeat(60)));
    // 剥 SGR/CR 后取 ⏹ 行整段按字素测宽（CJK 双宽如实计——整行真可见宽）
    const line =
      io.bytes
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
        .replace(/\r/g, '')
        .match(/⏹[^\n]*/)?.[0] ?? '';
    expect(line).toContain('已停止'); // 行在场（防 find 空串假绿）
    // 修前红：预算只减 nameW+10 → detail 填满预算时整行超宽（实测 83 > 80）
    // （appendTransientLine 瞬时路无帽直写——终端 autowrap 产未入账物理行，
    // cursorRow 漂账族）
    expect(stringWidth(line)).toBeLessThanOrEqual(COLS);
  });

  it('未终态防御位：terminal 缺席零呈现（不炸不脏流——字节流零追加）', () => {
    const { io, backend } = makeBackend();
    const before = io.bytes; // makeBackend 启动序列已写入——以调用前快照为基线
    backend.appendJobSettledLine({
      id: 'job-2',
      name: '任务D',
      kind: 'subagent',
      owner: SESSION,
      status: 'running',
      startedAt: 1,
    });
    expect(io.bytes).toBe(before);
    expect(io.bytes).not.toContain('任务D');
  });

  it('多行 notify 回执不漂账（doors 帮助形——后续行落在物理末行之后，不覆写回执中段）', () => {
    const { io, backend } = makeBackend();
    // doors 失败回执形：message 本体多行（缺子命令 + usage 各行）。
    // 物理行账漂移的旧形：writeLine 只按一次 +1 记账——4 行文本写出行 0..3
    // 而账只到行 1，后续追加从行 1 起笔覆写回执第 2 行（tmux 实红 2026-09-20）
    backend.notify('缺子命令。\n/doors list | open | close\n  list 用法甲\n  open 用法乙');
    io.bytes = '';
    backend.notify('后继行');
    // 光标归位在编辑声明位（0 基行 7——Phase 0 P0-G 后空稿固定区 4：baseRow 6 + 上垫 1
    // = composer 内容行 7）：gotoRow 的 CUU 距离 = 7 - 追加位行号。物理真相 =
    // 滚动区 1..5（R-1 转录 4 行 + 间隔行 1）：回执 4 行恰容——末行落抵区底免尾随 LF
    //（Phase 0 P0-D）不触滚 → 追加位行 4 → CUU 3；
    // 漂账形 = 追加位行 3 → CUU 4（修前编辑声明位 8 = 单行 composer 屏底上 1）
    expect(io.bytes).toContain('\x1b[3A\r\x1b[2m• \x1b[0m后继行\x1b[K\n');
    expect(io.bytes).not.toContain('\x1b[4A\r\x1b[2m• ');
  });

  it('onRepaint：投影重建 + 清屏全量重写', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '旧问题', timestamp: 1 } });
    io.bytes = '';
    backend.onRepaint(SESSION, [{ role: 'user', content: '投影问题', timestamp: 1 }], null);
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m投影问题\x1b[K\n');
    expect(io.bytes).not.toContain('旧问题');
  });

  it('resize 自订阅：emitResize → 清屏 + 新几何滚动区 + 重画', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '内容', timestamp: 1 } });
    io.columns = 40;
    io.rows = 6;
    io.bytes = '';
    io.emitResize();
    clock.advance(75); // 尾随防抖窗到（41 轮件 I）——handleResize 汇流末次事件
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('\x1b[1;1r'); // 6 行 - 固定区 4（编辑器 3〔Phase 0 P0-G 空框收 3〕+ 状态 1）- R-1 间隔 1 = DECSTBM 1..1
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m内容\x1b[K\n'); // 行集重画
  });

  it('【件 I 修前红→R19 之一 翻档】resize 尾随防抖只辖 scrollback 权威重建：拖拽连发窗内零清屏（固定区即帧）、75ms 后恰一次清屏重画（末次几何）', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '内容', timestamp: 1 } });
    io.bytes = '';
    io.columns = 40;
    io.emitResize();
    io.columns = 20;
    io.emitResize();
    // R19 之一翻档（07 篇 L219 批注——「窗内零写出」自此不再适用）：防抖窗内固定区
    // 按事件几何即帧（下条锁）；本锁保留的是防抖辖面——窗内**零清屏**（权威重建零写出）
    expect(io.bytes).not.toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('›'); // 固定区（编辑器 composer）即帧在场——非空白帧
    clock.advance(75);
    const clears = io.bytes.split('\x1b[2J\x1b[H').length - 1;
    expect(clears).toBe(1); // 拖拽窗内两事件只认末次——恰一次清屏重画（修前红：两次）
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m内容\x1b[K\n'); // 行集按末次几何重画
  });

  /* ---- R19 之一（TUI 对标 Codex 批 Wave 1b）：resize 即刻重画固定区——防抖只辖 scrollback 权威重建（07 篇 L219 批注；对标来源 tui/src/app.rs TuiEvent::Resize 即帧 + tui/src/tui/screen_size.rs:21-30） ---- */

  it('【R19 之一 修前红】resize 即刻重画固定区：事件帧（钟未推进）含新几何滚动区 + 固定区行落新位、无清屏（无空白帧）；75ms 后恰一次权威重建', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '内容', timestamp: 1 } });
    io.bytes = '';
    io.columns = 40;
    io.rows = 14;
    io.emitResize(); // 事件到达——即刻路（修前：75ms 内零写出，bytes 恒空）
    // 即帧三件：新几何 DECSTBM（14 - 固定区 4 - 间隔 1 = 9——Phase 0 P0-G 空稿编辑器 3 + 状态行 1）+ 光标归新屏底 + 固定区按新宽落位
    expect(io.bytes).toContain('\x1b[1;9r');
    expect(io.bytes).toContain('\x1b[14;1H');
    expect(io.bytes).toContain('\x1b[1m›\x1b[0m '); // 固定区编辑器行（P0-6：› 后空洞前先 SGR_RESET，bold 不染空洞）
    expect(io.bytes).toContain('\x1b[11;1H'); // 固定区落新位：4 行占 0 基行 10..13——首行 1 基 11 定位在场
    expect(io.bytes).not.toContain('\x1b[2J\x1b[H'); // 无清屏——首帧非空白帧
    expect(io.bytes).not.toContain('内容'); // 行集重写不在此帧（归防抖后权威重建）
    clock.advance(75);
    const clears = io.bytes.split('\x1b[2J\x1b[H').length - 1;
    expect(clears).toBe(1); // 权威重建恰一次
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m内容\x1b[K\n'); // 行集按新几何重画
  });

  it('【R19 之一 修前红】流式宽度即时重算：resize 后 75ms 窗内流式帧按新宽折行（修前 screen.columns 停旧宽至防抖到点）', () => {
    const rig = makeInteractive();
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const text = 'x'.repeat(60); // 80 宽单行；40 宽须折行
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(text) });
    rig.pump(); // 旧宽帧落屏
    rig.io.bytes = '';
    rig.io.columns = 40;
    rig.io.emitResize(); // 即刻路收敛 screen.columns
    // 末源行取长行：段落逐源行独立折行（R32 并入后合流）——y×60 在 40 宽折为 40 + 20，
    // 本窗尾窗只容 1 物理行、露出余段（修前 screen.columns 停旧宽时为 60 宽单行）
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg(`${text}\n${'y'.repeat(60)}`),
    });
    // 轨道 B 未闭合尾行游标下首拍为 32 ms（仍 < 75 ms 防抖窗——权威重建尚未触发），
    // 推进至 64 ms 让首段 'y' 按新宽 40 列落屏折行
    rig.clock.advance(64); // < 75ms：合并帧落屏，防抖未到点
    expect(rig.io.bytes).not.toContain('\x1b[2J\x1b[H'); // 权威重建未发生（仍在防抖窗）
    // 槽行恒以 CR 起笔 + LF 推进；固定区行走 cup + EL（无换行）——按 \n 分段后取
    // 末个 \r 之后的内容才是纯槽行（否则固定区文案粘在段首混入量宽）
    const lines = stripAnsi(rig.io.bytes)
      .split('\n')
      .map((segment) => segment.slice(segment.lastIndexOf('\r') + 1))
      .filter((line) => line.includes('y'));
    expect(lines.length).toBeGreaterThan(0); // 前置自证：流式帧确在新宽窗内落屏
    for (const line of lines) {
      expect(stringWidth(line.trimEnd())).toBeLessThanOrEqual(40); // 新宽折行（修前：60 宽单行）
    }
  });

  it('拖拽连发：每事件即帧一次几何收敛（输入框随拖随新）、权威重建只在末次事件后一次', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '内容', timestamp: 1 } });
    io.bytes = '';
    for (const cols of [70, 60, 50]) {
      io.columns = cols;
      io.emitResize();
    }
    // 三事件三即帧：DECSTBM 随 retake 重设三次（行数未变仍重设——几何收敛幂等写出）
    expect(io.bytes.split('\x1b[1;5r').length - 1).toBe(3); // 10 行 - 固定区 4（Phase 0 P0-G 空稿编辑器 3 + 状态行 1）- 间隔 1
    expect(io.bytes).not.toContain('\x1b[2J\x1b[H'); // 窗内零权威重建
    clock.advance(75);
    expect(io.bytes.split('\x1b[2J\x1b[H').length - 1).toBe(1); // 末次后恰一次
  });

  it('即刻路挂起闸（回归锁——非修前红）：挂起期（副屏在场）resize 事件零写出——几何真值由复起全帧重画重取吸收', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '内容', timestamp: 1 } });
    backend.suspendMain();
    io.reset();
    io.columns = 40;
    io.emitResize(); // 即刻路须被挂起闸吞（即刻路若漏闸即写出污染在场副屏）
    clock.advance(75); // 防抖到点——handleResize 挂起闸同吞
    expect(io.bytes).toBe('');
    io.reset();
    backend.resumeMain();
    expect(io.bytes).toContain('\x1b[1;5r'); // 复起按停屏期新几何重取（80→40 列、10 行：固定区 4〔Phase 0 P0-G 编辑器 3 + 状态行 1〕→ DECSTBM 1..5）
    expect(io.bytes).toContain('\r\x1b[1;2m› \x1b[0m内容\x1b[K\n');
  });

  /* ---- 已落屏瞬时行跨权威重建保全（e2e /resume 竞窗根因——三面对称锁） ---- */

  /**
   * 竞窗实录（/resume e2e 时红时绿 50%）：resumeSession 成功后 service 侧
   * `void registry.focus(id)` 与 `uiCore.notify('已续接：…')` 竞速——notify 同步
   * 落屏在先、focus 的 onRepaint 权威重建在后时，修前 collectPendingTransients
   * 只收 pendingOps（未落帧）瞬时行，已落屏行唯一载体是屏面本身：repaint
   * CLEAR_SCREEN 按投影行集重建（瞬时行「不进行集不记 writtenBlocks，
   * repaint 不重建」——main-screen 件自述），已落屏 notify 行被抹且无账可补
   * （不入 scrollback 不复显）。挂起面已有对称律（suspendMain 转账 + 复起
   * 补显射界含瞬时行——07 件 8 在册），本组三锁补「已落帧 + 权威重建」
   * 窗口：repaint / resize / 挂起复起。
   */
  it('已落屏瞬时行跨 repaint 保全（/resume 回执行竞窗主锁——notify 落帧后 focus 重画补吐）', () => {
    const { io, backend } = makeBackend();
    backend.notify('已续接：e2ehist'); // 同步直出档：立即落屏（screen.appendTransient 达成）
    io.bytes = ''; // 清启动+notify 段——只断言 repaint 之后
    backend.onRepaint(SESSION, [{ role: 'user', content: '投影问题', timestamp: 1 }], null);
    // 清屏重写后已落屏 notify 行按到达序补吐（07「瞬时行缓冲不丢」不变式的
    // 已落帧面）；修前红：repaint 后无重放，行永失
    expect(io.bytes).toContain('已续接：e2ehist');
    // 且落在投影行之后（到达序保持——notify 先于 repaint 到达用户视野）
    expect(io.bytes.indexOf('已续接：e2ehist')).toBeGreaterThan(io.bytes.indexOf('投影问题'));
  });

  it('已落屏瞬时行跨 resize 保全（权威重建三面之一——缩窗重画后补吐 + 新宽收口）', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    backend.notify('已续接：e2ehist');
    clock.advance(1); // 合并帧落屏（已落帧前提——notify 经 pendingOps 请帧）
    io.bytes = '';
    io.emitResize();
    clock.advance(75); // 防抖窗到 → handleResize 权威清点（41 轮件 I 尾随窗）
    expect(io.bytes).toContain('已续接：e2ehist'); // 修前红：resize 重画抹屏无补吐
  });

  it('已落屏瞬时行跨挂起复起保全（suspendMain 转账面——复起补显射界含瞬时行的已落帧半边）', () => {
    const { io, backend } = makeBackend();
    backend.notify('已续接：e2ehist'); // 挂起前已落屏（复起全帧重画的重建射界外）
    io.bytes = ''; // 清挂起前字节——只断言复起重画之后的补吐
    backend.suspendMain();
    backend.resumeMain();
    // 修前红：suspendMain 只转 pendingOps，已落屏行复起重画后被抹
    expect(io.bytes).toContain('已续接：e2ehist');
  });

  // 挖掘 26 轮 [10]：保全账使命是单次重画竞窗不丢非历史全保——无帽则长会话
  // 随通知量单调增长且每次重画全账 O(N) 重放。小帽注入（3）证 FIFO 裁旧腿：
  // 帽外最旧行让位，重放只见帽内最新行。
  it('保全账帽 FIFO 裁旧：超帽最旧行让位，重放只见帽内最新行（修前红：无帽全量回放）', () => {
    const { io, backend } = makeBackend({ landedTransientCap: 3 });
    for (let i = 1; i <= 5; i++) backend.notify(`回执 ${i}`);
    io.bytes = '';
    backend.onRepaint(SESSION, [], null);
    expect(io.bytes).not.toContain('回执 1'); // 帽外最旧让位
    expect(io.bytes).not.toContain('回执 2');
    expect(io.bytes).toContain('回执 3'); // 帽内最新 3 补吐在场
    expect(io.bytes).toContain('回执 4');
    expect(io.bytes).toContain('回执 5');
  });

  it('当场档瞬时行跨 repaint 不重放（Job 收口行——结算线零复现，两档分立负锁）', () => {
    const { io, backend } = makeBackend();
    const plain = (s: string): string => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
    backend.appendJobSettledLine(settledEntry('任务A', 'completed'));
    expect(plain(io.bytes)).toContain('✓ 任务A · 完成'); // 先证落屏
    io.bytes = '';
    backend.onRepaint(SESSION, [], null);
    // 结算线族 = 当场档（与 turn 收尾行「repaint 不重建」同律——run 级账目
    // 不跨切焦重放伪造在场）；修若回潮（档位丢失全家入账）此锁红
    expect(plain(io.bytes)).not.toContain('任务A');
  });
});

/* ================= 批 10e-2 交互纵切（手动时钟 rig） ================= */

/** 手动时钟（渲染合并/tick 自驱/ESC 判定窗的确定性驱动） */
class ManualClock {
  public t = 0;
  private seq = 0;
  private timers: { id: number; at: number; fn: () => void }[] = [];
  public readonly now = (): number => this.t;
  public readonly schedule = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.timers.push({ id, at: this.t + ms, fn });
    return id;
  };
  public readonly cancel = (handle: unknown): void => {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  };
  /** 推进时间：到期定时器按序执行（执行中新排的也可在本窗内到期） */
  public advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.t = due.at;
      this.timers = this.timers.filter((timer) => timer !== due);
      due.fn();
    }
    this.t = target;
  }
}

/** 装配柄调用记录 */
interface RigCalls {
  submitted: [sessionId: string, text: string][];
  interrupted: string[];
  quit: number;
  dispatched: string[];
}

/** 交互 rig：注入调度 + 高 fps 帧帽（帧间隔 ~0——advance 即泵帧）；rows 可调（overlay+弹层并陈的量高场景需高窗） */
function makeInteractive(options: Partial<TuiBackendOptions> = {}, rows: number = ROWS) {
  const io = new MemoryTerminalIO(COLS, rows);
  const clock = new ManualClock();
  const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
  const backend = new TuiBackend(io, {
    // 外编受控桩（同 makeBackend——零真进程纪律；外编专测显式注入覆盖）
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    now: clock.now,
    fpsCap: 1e6, // 帧间隔 ~0——advance 窗内帧随窗落地
    sessionId: 's1',
    onSubmit: (sessionId, text) => calls.submitted.push([sessionId, text]),
    onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
    onQuit: () => {
      calls.quit += 1;
    },
    ...options,
  });
  backend.start();
  io.bytes = ''; // start 编舞字节不计入交互断言
  return { io, backend, clock, calls, pump: () => clock.advance(1) };
}

/** lone-ESC 判定窗推进（缺省 30ms 窗——advance 顺带泵掉窗内到期帧） */
const escapePump = (clock: ManualClock): void => clock.advance(31);

/**
 * 编辑器草稿文本读取（断言面——TuiBackend.editor 私有，结构化穿透同
 * overlayLayout / altHost 两位 `as unknown as` 先例）：清稿 / 撤销复原 / 草稿
 * 保留等稿面状态锁直接读稿，不再借 io.bytes 陈帧字节间接断言。
 */
const draftTextOf = (backend: TuiBackend): string =>
  (backend as unknown as { editor: { getText(): string } }).editor.getText();

/** bashMode 态读取（R64——draftTextOf 同形结构化穿透） */
const bashModeOf = (backend: TuiBackend): boolean =>
  (backend as unknown as { editor: { model: { isBashMode(): boolean } } }).editor.model.isBashMode();

/** 暂存图账面长度读取（乙-4 结构化穿透——与 draftTextOf 同例，undo 后直读账面断言零滞留） */
const stagedCountOf = (backend: TuiBackend): number =>
  (backend as unknown as { stagedImages: readonly unknown[] }).stagedImages.length;

describe('TuiBackend 输入管线（自持——不经 Engine）', () => {
  it('字符键入 → 编辑器收字 + 光标声明落位；enter → onSubmit(sessionId, text)', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('hi');
    pump();
    expect(io.bytes).toContain('hi'); // 编辑器框内文本
    expect(io.bytes.endsWith('\x1b[8;5H\x1b[?25h\x1b[?2026l')).toBe(true); // 光标声明（文尾 + 先定位后显 + 2026l——Phase 0 P0-G 固定区 4：composer 内容行 = baseRow 6 + 上垫 1 = 0 基行 7〔1 基 8〕；1 基列 = › 前缀 2 + 文宽 2 + 1）
    expect(calls.submitted).toEqual([]);
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'hi']]);
  });

  it('超帽提交拒——error 瞬时行反馈 + onSubmit 零达 + 草稿保留（件 B——挖掘 46 轮装配锁）', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('x'.repeat((1 << 20) + 1)); // 单行大段（无换行不触发粘贴标记化）
    pump();
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]); // 帽拒不下发（onSubmitRejected→notify 装配位）
    expect(io.bytes).toContain('输入超长'); // error 瞬时行（前缀断言——词面整句不断言）
    // 草稿保留：再 enter 仍拒（稿件未清——复原语义在装配面成立）
    io.bytes = '';
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]);
    expect(io.bytes).toContain('输入超长');
  });

  it('stop：出屏模式串反序 + raw 复原 + 停后帧静默', () => {
    const { io, backend, pump } = makeInteractive();
    backend.stop();
    expect(io.bytes).toContain('\x1b[<u'); // kitty 弹栈
    expect(io.bytes).toContain('\x1b[?2004l'); // 粘贴关
    expect(io.raw).toBe(false); // raw 复原先验态
    io.bytes = '';
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    pump();
    expect(io.bytes).toBe(''); // 停后渲染请求静默短路
  });

  it('drainInput 终退排空：吞窗内输入不进编辑器 + 收手停流（07 §4.1 件5——挖掘 26 轮 [9]，Engine.drainInput 同源舞）', async () => {
    const { io, backend, clock, calls } = makeInteractive();
    io.reset();
    const draining = backend.drainInput(1000, 50);
    let done = false;
    void draining.then(() => {
      done = true;
    });
    clock.advance(10);
    io.emitInput('a'); // 第一波（swallow 接管——主屏处理器已卸）
    clock.advance(40);
    io.emitInput('b'); // 第二波（lastData 重置——闲窗续期）
    for (let elapsed = 0; elapsed < 2000 && !done; elapsed += 10) {
      clock.advance(10);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(done).toBe(true);
    // 吞后空稿证吞尽：补打 'x' 提交——draft 只含 'x'（若处理器未卸则 'ab'
    // 已入稿随提交 'abx'——红锚即此）
    io.emitInput('x\r');
    clock.advance(1);
    expect(calls.submitted).toEqual([['s1', 'x']]);
    expect(io.pauseCount).toBeGreaterThanOrEqual(1); // 收手停流
  });

  it('drainInput 运行态恢复：处理器重装 + 流复起（终退形随后 stop 再卸——幂等无害）', async () => {
    const { io, backend, clock } = makeInteractive();
    io.reset();
    const draining = backend.drainInput(1000, 50);
    let done = false;
    void draining.then(() => {
      done = true;
    });
    for (let elapsed = 0; elapsed < 2000 && !done; elapsed += 10) {
      clock.advance(10);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(done).toBe(true);
    expect(io.resumeCount).toBeGreaterThanOrEqual(1); // 恢复放流
    io.emitInput('hi'); // 处理器已重装——编辑器收字
    clock.advance(1);
    expect(io.bytes).toContain('hi');
  });

  it('drainInput 未启/已停 no-op：无排空舞副作用（无 raw 接管即无残账可排）', async () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {}); // 未 start
    io.pauseCount = 0; // reset() 只清输出账——计数手置零（engine 测试同款先例）
    await backend.drainInput(10, 5);
    expect(io.pauseCount).toBe(0);
    backend.start();
    backend.stop();
    io.pauseCount = 0;
    await backend.drainInput(10, 5);
    expect(io.pauseCount).toBe(0); // 已停同理
  });

  it('ctrl+c 闲态空稿 → onQuit（R26 ⑥——闲态直接请求退出、无二次确认）；ctrl+d 空框 → onQuit（两态之空稿腿）', () => {
    const first = makeInteractive();
    first.io.emitInput('\x03');
    expect(first.calls.quit).toBe(1); // 修前红锚：ctrl+c 恒 onInterrupt（闲态空稿 no-op 或打断）
    expect(first.calls.interrupted).toEqual([]);
    // R91 ② 关闭期幂等：已进关闭期后再击 ctrl+d 全吞不二次触发 onQuit
    first.io.emitInput('\x04');
    expect(first.calls.quit).toBe(1);

    const second = makeInteractive();
    second.io.emitInput('\x04');
    expect(second.calls.quit).toBe(1);
    expect(second.calls.interrupted).toEqual([]);
  });

  it('ctrl+d 非空草稿 = 删后一字不退（R26 两态——editor.delete-forward 键路真可达）；ask 浮层在场同路收层转 onQuit（不变位）', async () => {
    const first = makeInteractive();
    first.io.emitInput('ab');
    first.pump();
    first.io.emitInput('\x1b[H'); // Home——光标归行首
    first.io.emitInput('\x04'); // ctrl+d：删后一字（'a'）
    first.pump();
    expect(first.calls.quit).toBe(0); // 不退（修前红锚：首击清稿 + 回执「已清空——再按 Ctrl+D 退出」）
    expect(first.io.bytes).not.toContain('已清空');
    first.io.emitInput('\r'); // 余稿提交——证删后一字非清稿
    first.pump();
    expect(first.calls.submitted).toEqual([['s1', 'b']]);
    // 浮层在场：与副屏件族同路——先与 esc 同语义保守收层（confirm → false）再转装配 onQuit
    const second = makeInteractive();
    const p = second.backend.confirm('做吗？');
    second.pump();
    second.io.emitInput('\x04');
    await expect(p).resolves.toBe(false); // 保守值（不动原状态）
    expect(second.calls.quit).toBe(1); // 收层后退出柄被转（先收屏再转 onQuit）
  });

  it('overlay 模态独占：占焦期字母键不入编辑器，应答后恢复', async () => {
    const { io, backend, pump } = makeInteractive();
    const p = backend.confirm('确认？');
    pump();
    io.emitInput('abc'); // 面板吞——编辑框零扰动
    pump();
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe(true);
    io.bytes = '';
    io.emitInput('b');
    pump();
    expect(io.bytes).toContain('b'); // 层关后键回编辑器
  });

  // B3（y/n 集成链锁）：36aa326 的 y/n 修复只有面板级直调锁（select-confirm
  // .test.ts text 轨四例）——集成链（io chunk → InputDecoder 地面态 textRun
  // 冲刷 → routeEvent 四层序 → overlay 栈模态路由 → 面板 text 轨应答）零锁。
  // 本例经 backend 输入面发裸 'y'/'n' 字节流锁全链 promise 应答（'\r' 应答
  // 测试同 rig 形——新增覆盖锁，无行为变更故无修前红态）。
  it('y/n 集成链锁（B3）：裸字母字节流经 backend 输入面 → confirm promise 对应布尔应答', async () => {
    const { io, backend, pump } = makeInteractive();
    const yes = backend.confirm('删吗？');
    pump();
    io.emitInput('y'); // 裸字母单字节 chunk——text 轨（地面态游程冲刷单 text 事件）
    pump();
    await expect(yes).resolves.toBe(true);
    const no = backend.confirm('再想想？');
    pump();
    io.emitInput('n');
    pump();
    await expect(no).resolves.toBe(false);
  });
});

describe('TuiBackend 提交路由', () => {
  it("'/cmd' → dispatchCommand 柄；false → onSubmit 兜底 / true → 不落", async () => {
    let handled = false;
    const { io, calls, pump } = makeInteractive({
      dispatchCommand: async (input) => {
        calls.dispatched.push(input);
        return handled;
      },
    });
    io.emitInput('/help\r');
    pump();
    await Promise.resolve(); // 微任务排空（dispatch 异步链）
    expect(calls.dispatched).toEqual(['/help']);
    expect(calls.submitted).toEqual([['s1', '/help']]); // false → 兜底

    handled = true;
    io.emitInput('/x\r');
    pump();
    await Promise.resolve();
    expect(calls.dispatched).toEqual(['/help', '/x']);
    expect(calls.submitted).toHaveLength(1); // true → 不落 onSubmit
  });

  it('命令处理器异常 → notify error 兜底（不崩不静默）', async () => {
    const { io, pump } = makeInteractive({
      dispatchCommand: async () => {
        throw new Error('炸了');
      },
    });
    io.emitInput('/boom\r');
    pump();
    await Promise.resolve();
    await Promise.resolve(); // rejection 链两回合（then 折传递 + catch）
    pump();
    expect(io.bytes).toContain('✗ 命令异常'); // error 档符号 + 兜底文案
  });

  it('命令处理器 BaseError 异常 → 码直呈（foldErrorText 形——修前 String 丢码红锚，wf_3c8b00b8 组α）', async () => {
    // 689e5ba 立规：用户面折面 = `码：message`（String(err) 只得「BaseError: <message>」
    // 丢可引用错误码）；本位两 catch 修前裸 String——与 channels.service foldErrorText
    // 单源对齐（同形随批）
    const { io, pump } = makeInteractive({
      dispatchCommand: async () => {
        throw new BaseError('PLUGIN_APPLY_FAILED', '装载失败具名');
      },
    });
    io.emitInput('/boom\r');
    pump();
    await Promise.resolve();
    await Promise.resolve();
    pump();
    expect(io.bytes).toContain('命令异常：PLUGIN_APPLY_FAILED：装载失败具名'); // 码直呈（修前红位）
  });

  it("'/exit' 恰零参 → onQuit（先于通道命令分发终局，不落 onSubmit）", () => {
    const { io, calls, pump } = makeInteractive({
      dispatchCommand: async (input) => {
        calls.dispatched.push(input);
        return true;
      },
    });
    io.emitInput('/exit\r');
    pump();
    expect(calls.quit).toBe(1);
    expect(calls.dispatched).toEqual([]); // 退出词先于 dispatchCommand——不进通道命令面
    expect(calls.submitted).toEqual([]); // 前端生命周期词永不兜底进模型消息
  });

  it("'/quit' 是 /exit 的隐藏别名（R06 翻档——2026-12-02 TUI 对标 Codex 批）：恰零参 → onQuit；带参形 error 用法提示（R72 用法错误统一 error 档）；永不兜底进 onSubmit（修前红：退役词落 onSubmit）", () => {
    // 带参形须先于零参退出验证：R91 ② 退出成立后进入关闭期全吞后续输入（含再击 /quit）
    const { io, calls, pump } = makeInteractive();
    io.emitInput('/quit now\r'); // 带参形 = 用法 fail-loud 同 /exit 律
    pump();
    expect(io.bytes).toContain('✗'); // R72：用法错误统一 error 档（修前 warn ⚠）
    expect(io.bytes).not.toContain('⚠');
    expect(io.bytes).toContain('不带参数');
    expect(calls.quit).toBe(0); // 不退出
    expect(calls.submitted).toEqual([]); // 终局消费不兜底
    io.emitInput('/quit\r');
    pump();
    expect(calls.quit).toBe(1); // 隐藏别名键入即生效——与 /exit 同一退出路（07 §4.1 R06 批注②）
    expect(calls.submitted).toEqual([]); // 前端生命周期词永不兜底进模型消息
  });

  it('带参形 /exit xxx → error 用法提示不退出（R72）；尾随空白 trim 后恰命中仍退出', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('/exit now\r');
    pump();
    expect(io.bytes).toContain('✗'); // R72：用法错误统一 error 档（修前 warn ⚠）
    expect(calls.quit).toBe(0);
    expect(calls.submitted).toEqual([]); // 带参形也终局消费——不兜底
    io.emitInput('/exit  \r');
    pump();
    expect(calls.quit).toBe(1); // trim 后恰 '/exit'——退出
  });

  it('input-ask 接管窗 /exit 是应答非命令（既有裁决——退出词此窗不拦）', async () => {
    const { io, backend, calls, pump } = makeInteractive();
    const p = backend.input('填啥？');
    pump();
    io.emitInput('/exit\r'); // ask 接管窗内提交 '/exit'——应答车
    pump();
    await expect(p).resolves.toBe('/exit'); // '/exit' 作为应答原文回填
    expect(calls.quit).toBe(0); // 不退出
  });

  // 挖掘 29 轮件 4：应答车占位文与 composer 缺省分立（enter 是收窗非提交——
  // 「输入消息…」在应答窗误导为新消息）；UiInputOptions.placeholder 契约死位
  // 激活（声明未消费——透传至应答车占位）。
  it('input-ask 应答车占位文切换（修前红：应答窗空稿仍示 composer 缺省「输入消息…」误导）', async () => {
    const { io, backend, pump } = makeInteractive();
    const p = backend.input('下方问？');
    pump();
    expect(stripAnsi(io.bytes)).toContain('? 下方问？'); // 提示行在场（防空洞断言——R62 起 `? ` dim + 正文 bold）
    expect(io.bytes).not.toContain('输入消息'); // 修前红位：应答车空稿示 composer 缺省占位
    expect(io.bytes).toContain('输入回复'); // 应答专用占位（R-6 占位文族第四位——值位白话律）
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
    expect(io.bytes).toContain('输入消息'); // 收场回 composer 缺省（空稿态占位复现）
  });

  it('input-ask placeholder 选项透传（UiInputOptions.placeholder 契约死位激活——修前红：opts 声明未消费）', async () => {
    const { io, backend, pump } = makeInteractive();
    const p = backend.input('下方问？', { placeholder: '自定义占位' });
    pump();
    expect(stripAnsi(io.bytes)).toContain('? 下方问？'); // 提示行在场（防空洞断言——R62 起 `? ` dim + 正文 bold）
    expect(io.bytes).toContain('自定义占位'); // 修前红位：opts.placeholder 全链未消费
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
  });

  it('input-ask initialText 预填（R181——UiInputOptions.initialText 契约消费位：应答车换稿为预填文本、光标落尾；缺席 = 空稿既有律；应答窗 ctrl+c 取消路既有律零变；修前红：预填未消费、应答车空稿）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p = backend.input('重命名会话', { placeholder: '留空回车=取消', initialText: '现名' });
    pump();
    expect(draftTextOf(backend)).toBe('现名'); // 修前红位：预填落应答车（07 L406 对端）
    io.emitInput('新名\r'); // 光标落尾——续打接在预填后
    pump();
    await expect(p).resolves.toBe('现名新名');
    clock.advance(1100); // R94 视图过渡 enter 守卫 1s 窗——越过窗后第二件应答可结算
    // 缺席形：空稿既有律零变
    const p2 = backend.input('为会话命名');
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('名\r');
    pump();
    await expect(p2).resolves.toBe('名');
    clock.advance(1100); // R94 守卫窗
    // 取消路既有律零变：应答窗 ctrl+c 取活问 → 保守值 ''（调用方按「空输入 = 取消」
    // 处置——空稿回车在应答车不结算是既有律，预填不改）
    const p3 = backend.input('重命名会话', { initialText: '现名' });
    pump();
    io.emitInput('\x03'); // 非空稿首击 = 清稿（R26 ⑤ ctrl+c 清稿入史——预填稿同律）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x03'); // 空稿再击 = 取消活问（R26 ②）→ 保守值 ''
    pump();
    await expect(p3).resolves.toBe('');
  });

  it('头卡血缘行动态取值位（R187 ②——sessionLineageOf 注入）：聚焦会话为分叉会话时重画头卡出「分叉自：<父题> · 截止 seq N」；切焦到非分叉会话重画即无此行；注入缺席 = 头卡零血缘行（修前红：无取值位、头卡零血缘行）', () => {
    const { io, backend, pump } = makeInteractive({
      sessionId: 'forked-1111-2222-3333',
      sessionHeader: { version: '1.0.0', model: 'm-1', directory: '~/w' },
      sessionLineageOf: (sessionId) =>
        sessionId === 'forked-1111-2222-3333'
          ? { parentId: 'parent-9999-8888-7777', seedLength: 7, parentTitle: '父题' }
          : undefined,
    });
    pump();
    backend.onRepaint('forked-1111-2222-3333', [], null);
    pump();
    expect(stripAnsi(io.bytes)).toContain('分叉自：父题 · 截止 seq 7'); // 首块头卡携血缘行
    // 切焦到非分叉会话：重画重铸头卡——血缘行随动退场
    io.bytes = '';
    backend.onRepaint('plain-0000', [], null);
    pump();
    expect(stripAnsi(io.bytes)).toContain('berry-agent (v1.0.0)'); // 头卡本体仍在
    expect(stripAnsi(io.bytes)).not.toContain('分叉自');
    // 注入缺席（旧装配）：头卡零血缘行
    const legacy = makeInteractive({ sessionHeader: { version: '1.0.0', model: 'm-1', directory: '~/w' } });
    legacy.backend.onRepaint('s1', [], null);
    legacy.pump();
    expect(stripAnsi(legacy.io.bytes)).not.toContain('分叉自');
    legacy.backend.stop();
  });

  it('onQuit 柄缺席 → 诚实拒提示（不虚报律——不退出不兜底）', () => {
    const { io, calls, pump } = makeInteractive({ onQuit: undefined });
    io.emitInput('/exit\r');
    pump();
    expect(io.bytes).toContain('当前界面不支持 /exit'); // 诚实拒
    expect(calls.quit).toBe(0);
    expect(calls.submitted).toEqual([]);
  });

  // B5（迟到续链 lifecycle 闸——修前红）：真实窄窗 = 同 stdin chunk 粘贴形
  // quit 先行 + '/' 命令后随（'/exit\n/unknown\n' 单 chunk）：事件队列同批
  // 路由（stop 后 decoder 队列已取走——续链不受 unsubInput 影响），'/exit'
  // 提交同步调 onQuit → 真装配 quitResolve 的 shutdown 级联（closer 内
  // backend.stop）是先排微任务；后随 '/unknown' 提交的 dispatchCommand
  // .then 续链后到——在停机态（running=false、装配侧 manager 已 dispose）
  // 触达 onSubmit 可启新 LLM run。本例注入微任务形 onQuit 复现窄窗。
  it('迟到续链 lifecycle 闸（B5——修前红）：单 chunk 双命（quit 先行 + 命令后随）下停机态续链不触达 onSubmit', async () => {
    const rig = makeInteractive({
      dispatchCommand: async () => false, // 未注册 /词——false 兜底路（.then 续链形）
      onQuit: () => queueMicrotask(() => rig.backend.stop()), // quitResolve 微任务级联（真装配 closer 同形）
    });
    rig.io.emitInput('/exit\r/unknown\r'); // 单 chunk 双命（粘贴形——decoder 一批产出两组 text+enter）
    await Promise.resolve(); // 微任务排空：先排的 stop 先落、后随 dispatch .then 续链后到
    expect(rig.backend.lifecycle).toBe('disposed'); // 停机态已达成（级联先排先执行）
    expect(rig.calls.submitted).toEqual([]); // 修前红：续链在停机态触达 onSubmit——'/unknown' 落账
  });
});

/* ---------------- 预填 × 回收注（R181 × R37 合流——07 篇 L304 追注；Wave 7 会话命令族落码首轮独立冷读 F1） ---------------- */

describe('TuiBackend 预填 × 回收注（R181 × R37——07 篇 L304 追注：回收量只计用户敲过的字）', () => {
  // 冷读首轮 F1 修前形：预填在场直接 Esc → cancelActiveInputAsk → recoverPartialAnswer
  // 读编辑器现文 = 预填现名，整段被当作「半截回答」折入草稿（`> 重命名会话\n\n现名`），
  // 再回车即把引用块 + 旧名送模型。主控裁定取「用户意图」读法：未被用户触碰的预填
  // 不是「已敲的回答」。收口单源 cancelActiveInputAsk——Esc / signal abort / ctrl+c
  // 稿空取消三路同体。

  it('(a) 预填未动 + Esc → 应答结算空串、草稿回到开窗前形（空稿仍空 / 原稿仍原稿）、无问句引用块；再回车零提交（修前红：草稿 = 引用块 + 预填现名）', async () => {
    const { io, backend, clock, pump, calls } = makeInteractive();
    const p = backend.input('重命名会话', { placeholder: '留空回车=取消', initialText: '现名' });
    pump();
    expect(draftTextOf(backend)).toBe('现名'); // 预填落应答车（R181 既有律）
    io.emitInput('\x1b'); // 直接 Esc——用户未触碰预填
    escapePump(clock);
    await expect(p).resolves.toBe('');
    expect(draftTextOf(backend)).toBe(''); // 修前红位：'> 重命名会话\n\n现名'
    clock.advance(1100); // R94 视图过渡守卫窗——越过窗后回车真达编辑器
    io.emitInput('\r'); // 再回车——空稿不提交（引用块 + 旧名不得送模型）
    pump();
    expect(calls.submitted).toEqual([]);
    // 原稿在场形：取消后草稿回到开窗前形（R37 快照原样恢复）
    io.emitInput('原稿');
    pump();
    const p2 = backend.input('重命名会话', { initialText: '现名' });
    pump();
    expect(draftTextOf(backend)).toBe('现名');
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p2).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('原稿'); // 修前红位：'原稿\n\n> 重命名会话\n\n现名'
  });

  it('(b) 预填后续打 + Esc → 只回收预填之后的增量（引用块 + 续打增量，不含预填本身；修前红：回收「现名改一半」全文）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p = backend.input('重命名会话', { initialText: '现名' });
    pump();
    io.emitInput('改一半'); // 光标落尾——续打接在预填后
    pump();
    expect(draftTextOf(backend)).toBe('现名改一半');
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('> 重命名会话\n\n改一半'); // 修前红位：'> 重命名会话\n\n现名改一半'
  });

  it('(c) 预填被改写 + Esc → 回收现文全文（清空重打 / 行首插入两形——守成锁：修前修后同绿，防「沾预填即零回收」过修）', async () => {
    // 清空重打：现文「新名」既不以预填为前缀、也不是预填子串 → 其余形
    // （两形各用独立 rig——首形回收稿若留在草稿会被次形开窗取进 R37 快照叠加）
    const first = makeInteractive();
    const p = first.backend.input('重命名会话', { initialText: '现名' });
    first.pump();
    first.io.emitInput('\x7f\x7f'); // 退格清尽预填
    first.pump();
    expect(draftTextOf(first.backend)).toBe('');
    first.io.emitInput('新名');
    first.pump();
    expect(draftTextOf(first.backend)).toBe('新名');
    first.io.emitInput('\x1b');
    escapePump(first.clock);
    await expect(p).resolves.toBe('');
    expect(draftTextOf(first.backend)).toBe('> 重命名会话\n\n新名');
    // 行首插入：现文「新现名」以预填收尾——仍属其余形 → 回收现文全文
    const second = makeInteractive();
    const p2 = second.backend.input('重命名会话', { initialText: '现名' });
    second.pump();
    second.io.emitInput('\x1b[H'); // Home——光标归行首
    second.pump();
    second.io.emitInput('新');
    second.pump();
    expect(draftTextOf(second.backend)).toBe('新现名');
    second.io.emitInput('\x1b');
    escapePump(second.clock);
    await expect(p2).resolves.toBe('');
    expect(draftTextOf(second.backend)).toBe('> 重命名会话\n\n新现名');
  });

  it('(f) 预填只删不改 + Esc → 零回收、无引用块、草稿回到开窗前形（删尽 = 空稿既有律同归；修前红：回收「现」）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('原稿');
    pump();
    const p = backend.input('重命名会话', { initialText: '现名' });
    pump();
    io.emitInput('\x7f'); // 只删一字 → 现文「现」是预填的真子串
    pump();
    expect(draftTextOf(backend)).toBe('现');
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('原稿'); // 修前红位：'原稿\n\n> 重命名会话\n\n现'
    // 删尽 → 空稿（既有「空稿零动作」律同归零回收）
    clock.advance(1100); // R94 守卫窗
    const p2 = backend.input('重命名会话', { initialText: '现名' });
    pump();
    io.emitInput('\x7f\x7f');
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p2).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('原稿');
  });

  it('(d) 无预填的既有 R37 形零变：Esc 回收半截全文 + 引用块（守成锁——既有 R37 锁不翻的显式同形）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('原稿');
    pump();
    const p = backend.input('继续吗？');
    pump();
    io.emitInput('半截');
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('原稿\n\n> 继续吗？\n\n半截');
  });

  it('(e) ctrl+c 路零变：预填在场首击清稿、次击取消提问 → 保守值空串 + 草稿回开窗前形（R26 ② 两击语义；守成锁）', async () => {
    const { io, backend, pump, calls } = makeInteractive();
    io.emitInput('原稿');
    pump();
    const p = backend.input('重命名会话', { initialText: '现名' });
    pump();
    io.emitInput('\x03'); // 首击：备注稿（预填）非空 → 清稿、问仍在身
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x03'); // 次击：稿空 → 取消提问 + 发中断（R26 ②）
    pump();
    await expect(p).resolves.toBe('');
    expect(calls.interrupted).toEqual(['s1']);
    expect(draftTextOf(backend)).toBe('原稿'); // 无引用块
  });

  it('signal abort 路同源（cancelActiveInputAsk 单汇点）：预填未动 → 零回收', async () => {
    const { backend, pump } = makeInteractive();
    const ac = new AbortController();
    const p = backend.input('重命名会话', { initialText: '现名', signal: ac.signal });
    pump();
    expect(draftTextOf(backend)).toBe('现名');
    ac.abort();
    await expect(p).resolves.toBe('');
    expect(draftTextOf(backend)).toBe(''); // 修前红位：'> 重命名会话\n\n现名'
  });

  it('recoverableAnswerOf 纯函数（四分支）：现文 === 预填 → 零回收 / 现文以预填为前缀 → 只回收其后增量 / 现文是预填真子串 → 零回收 / 其余 → 现文全文；无预填 = 既有 R37 形（trim 全文）', () => {
    expect(recoverableAnswerOf(undefined, ' 半截 ')).toBe('半截'); // 无预填——既有律：全文 trim
    expect(recoverableAnswerOf('', '半截')).toBe('半截'); // 空预填同无预填
    expect(recoverableAnswerOf(undefined, '   ')).toBe(''); // 仅空白稿——既有「空稿零动作」
    expect(recoverableAnswerOf('现名', '现名')).toBe(''); // 未动
    expect(recoverableAnswerOf('现名', '现名改一半')).toBe('改一半'); // 续打——只回收增量
    expect(recoverableAnswerOf('现名', '现名 ')).toBe(''); // 增量仅空白——trim 后归零
    expect(recoverableAnswerOf('现名', '现名 改')).toBe('改');
    expect(recoverableAnswerOf('现名', '现')).toBe(''); // 纯删除（真子串）
    expect(recoverableAnswerOf('现名', '名')).toBe(''); // 删首字——仍是真子串
    expect(recoverableAnswerOf('现名', '')).toBe(''); // 删尽 = 空稿
    expect(recoverableAnswerOf('现名', '新现名')).toBe('新现名'); // 预填收尾（行首插入）——其余形
    expect(recoverableAnswerOf('现名', '新名')).toBe('新名'); // 清空重打——其余形
    expect(recoverableAnswerOf('现名', '现 名')).toBe('现 名'); // 中间插字——其余形
    expect(recoverableAnswerOf(' 现名 ', ' 现名 ')).toBe(''); // 预填含首尾空白——按编辑器原文比对
    expect(recoverableAnswerOf(' 现名 ', ' 现名 改')).toBe('改');
  });
});

describe('TuiBackend 补全弹层（三源路由）', () => {
  /** 补全防抖窗泵（R6 批 10j——20ms 尾沿）：推过窗位使查询落层 */
  const completePump = (clock: { advance: (ms: number) => void }): void => {
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
  };

  /** 命令名 + 参数段双源记录 rig */
  function autocompleteRig() {
    const argCalls: [string, string][] = [];
    const rig = makeInteractive({
      autocomplete: {
        commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
        commandArguments: (command, query) => {
          argCalls.push([command, query]);
          return query === 'ar' ? [{ label: 'arg1', replacement: 'arg1 ' }] : [];
        },
      },
    });
    return { ...rig, argCalls };
  }

  it("'/' 起手弹层在场 → tab 整 token 代换 → escape 关层", () => {
    const { io, clock, calls } = autocompleteRig();
    io.emitInput('/he');
    completePump(clock); // 防抖窗到——查询落层弹层在场（R6：尾沿 20ms 后交付）
    expect(io.bytes).toContain('/help'); // 弹层 label 在场
    expect(io.bytes).toContain('帮助'); // detail 右对齐段
    io.emitInput('\t'); // 应用代换
    clock.advance(1);
    io.emitInput('\r'); // 提交代换后命令
    clock.advance(1);
    expect(calls.submitted).toEqual([['s1', '/help']]); // 命令柄缺席——'/' 文本落 onSubmit（trim 后）
    io.bytes = '';
    io.emitInput('\x1b'); // escape 关层（新轮）
    escapePump(clock);
    expect(io.bytes).not.toContain('帮助'); // 弹层已隐
  });

  it('命令名已终结 → 参数段源路由（commandArguments 收命令名与 query）', () => {
    const { io, clock, argCalls } = autocompleteRig();
    io.emitInput('/help ');
    io.emitInput('ar');
    completePump(clock); // 防抖窗到——连打两 chunk 收敛为单查（尾沿律）
    expect(argCalls).toEqual([['help', 'ar']]);
    expect(io.bytes).toContain('arg1');
  });

  it('input-ask 在飞 → 弹层抑制（应答优先）', async () => {
    const { io, backend, pump } = autocompleteRig();
    const p = backend.input('补充说明？');
    pump();
    io.emitInput('/he'); // 应答期键入——补全不开层
    pump();
    expect(io.bytes).not.toContain('帮助');
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('/he'); // 应答原样落 promise
  });

  // —— ask 浮层开层收补全弹层（2026-09-20 TUI 视觉品质战役·组 2 修前红）：
  // input() 路既做「应答期弹层抑制」（cancel + applyResult(null)——tui-backend
  // 码内注释明言），confirm/select/askApproval 三路共用 openAskLayer 却无此
  // 收口——修前形：弹层死显残留 overlay 段之下（overlay 模态独占收键不可
  // 交互），且连打后在途查询迟到仍会刷新死弹层 ——

  it('ask 浮层开层收在场弹层：confirm 开层即刻收层（修前死显残留红）', async () => {
    const { io, backend, clock, pump } = autocompleteRig();
    io.emitInput('/he');
    completePump(clock); // 防抖窗到——弹层在场（'/help' + detail '帮助'）
    expect(io.bytes).toContain('帮助');
    io.bytes = '';
    const p = backend.confirm('做吗？');
    pump();
    expect(io.bytes).toContain('做吗？'); // 浮层面板在场
    expect(io.bytes).not.toContain('帮助'); // 修前红：弹层未被收——死显在 overlay 段之下
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe(true);
  });

  // 挖掘 29 轮件 5：渲染门（budget.popup > 0——极矮屏梯末位牺牲零画出）与
  // 键路门（popup.visible——数据位真即吃键）判据分立——幽灵层吃键。修后键
  // 路门与渲染门同源（本帧实占位缓存），牺牲位键透传编辑器。
  it('极矮屏弹层梯牺牲不吃键（修前红：enter 被不可见弹层吃——选建议吞提交）', () => {
    const { io, clock, calls, pump } = makeInteractive(
      {
        autocomplete: {
          commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
        },
      },
      3, // 3 行屏：预算 2 = 编辑器收缩 1 + 状态行 1——弹层梯末位牺牲（渲染缺席）
    );
    io.emitInput('/he');
    completePump(clock); // 防抖窗到——弹层数据面开
    expect(io.bytes).not.toContain('帮助'); // 防空洞断言：弹层渲染缺席（几何牺牲确达）
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', '/he']]); // 修前红位：enter 被幽灵弹层吃（选建议——submitted 恒空）
  });

  it('ask 浮层开层撤防抖窗：连打后在 20ms 防抖窗内即时开层（confirm）撤在途查询不落层（修前删 cancel 必红）', async () => {
    // 乙 C1 / 二轮 F3 还原回归锁：confirm 在 20ms 防抖窗内即时开层并调用 autocompleteCompleter.cancel()；
    // 计数 queryCalls 并在 20ms 窗内先关闭 confirm（撤去 onResult 的 stack.size > 0 兜底），删 cancel 必双红
    let queryCalls = 0;
    const { io, backend, clock, pump } = makeInteractive(
      {
        autocomplete: {
          commands: (query) => {
            queryCalls++;
            return query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : [];
          },
        },
      },
      14,
    );
    io.emitInput('/he'); // 防抖窗已排（20ms 尾沿）——弹层尚未落层
    const p = backend.confirm('是否继续当前操作？'); // 20ms 窗内即时开层（不经 R146 1s 打字延后）
    pump();
    expect(stripAnsi(io.bytes)).toContain('是否继续当前操作？');
    io.emitInput('y'); // 仍在 20ms 窗内关闭 confirm，移出 stack.size > 0 兜底
    pump();
    await expect(p).resolves.toBe(true);
    io.bytes = '';
    completePump(clock); // 推进 20ms 防抖窗：若未 cancel，此处必调用 commands 并在空栈落出「帮助」
    expect(queryCalls).toBe(0);
    expect(stripAnsi(io.bytes)).not.toContain('帮助');
  });

  it('R146 延后审批开层清已展开补全弹层：打字展开弹层后审批到点开层，开层帧不再显示旧弹层', async () => {
    const { io, backend, clock, pump } = makeInteractive(
      {
        autocomplete: {
          commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
        },
      },
      14,
    );
    io.emitInput('/he');
    completePump(clock); // 弹层在场并显示「帮助」
    expect(stripAnsi(io.bytes)).toContain('帮助');
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    io.bytes = '';
    clock.advance(1000); // 推过 1s 打字空闲窗，审批面板开层并清掉已展开弹层
    const openFrame = stripAnsi(io.bytes);
    expect(openFrame).toContain('要进行以下修改吗？');
    expect(openFrame).not.toContain('帮助');
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('approve');
  });

  // —— F1 端到端锁（2026-12-09 落码冷读乙路——085cb6db 文本锚取自光标现行引入的回归）：
  // `@` 文件提及源恒异步（冷索引行走期窗口最长）——在途期光标移行，结果落位时光标
  // 在别行；修前锚取光标现行，回到 token 尾后新鲜结果被判陈旧：Tab 穿透 = Tab 提交键
  // （R25 ①）、Enter 穿透 = 提交 → 半截 `@sr` 稿被提交。回行键取弹层不吃的 `→`
  // （光标在 @ token 外时穿透归编辑键面——token 内 ←/→ 归弹层切标签）+ End。

  it('F1 端到端：异步 @ 源在途期移行、结果落位后回 token 尾 → Tab / Enter 照常代换、零提交（修前红：判陈旧穿透——半截稿被提交）', async () => {
    /** 宏任务等待（异步源交付走微 task 链——源落定后推两个宏任务确保结果已落层） */
    const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
    for (const pressed of ['\t', '\r']) {
      let release: (items: readonly AutocompleteItem[]) => void = () => {};
      const rig = makeInteractive(
        {
          autocomplete: {
            mentions: () =>
              new Promise<readonly AutocompleteItem[]>((resolve) => {
                release = resolve;
              }),
          },
        },
        24, // 容得下 17 行 @ 弹层 + 编辑器 + 状态行
      );
      rig.io.emitInput('第一行');
      rig.io.emitInput('\x1b[13;3u'); // alt+enter = 换行
      rig.io.emitInput('@sr');
      rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——发查（异步源挂起，等待态占位在场）
      expect(popupVisibleOf(rig.backend)).toBe(true);
      rig.io.emitInput('\x1b[A'); // ↑——等待态空集穿透归编辑器：光标离开 token 行
      release([{ label: 'src/', replacement: '@src/ ', kind: 'dir' }]);
      await tick();
      await tick(); // 结果经微 task 链交付落层（此刻光标在别行）
      rig.pump();
      expect(popupVisibleOf(rig.backend)).toBe(true);
      // 回行：→ ×3（别行半字位 → 行尾 → 折到 token 行首）+ End（token 尾）
      rig.io.emitInput('\x1b[C');
      rig.io.emitInput('\x1b[C');
      rig.io.emitInput('\x1b[C');
      rig.io.emitInput('\x1b[F');
      rig.pump();
      rig.io.emitInput(pressed); // Tab / Enter——弹层在场即归层③（应用补全，不落提交路）
      rig.pump();
      expect(draftTextOf(rig.backend)).toBe('第一行\n@src/ '); // 修前红：''（半截稿 '第一行\n@sr' 被提交）
      expect(rig.calls.submitted).toEqual([]); // 弹层在场——补全键不落提交路
    }
  });

  // —— escape 关层联动收防抖窗（组 2 修前红）：popup 消费 escape 关本轮但
  // 不触 completer.cancel——20ms 防抖窗内在途/已排查询迟到 fire 会把刚关的
  // 弹层重开（建议框「闪回」，与 popup「关本轮」注释意图相悖）。kitty 轨
  // `\x1b[27u` escape 即达即决（生产主轨——backend 进屏推 kitty 协议），迟到
  // fire 与关层的时序在手动钟下确定可演 ——

  it('escape 关层撤防抖窗：窗内迟到 fire 不重开弹层（修前「闪回」红）', () => {
    // sticky 源：'/he'、'/hel' 前缀均有候选——迟到 fire 携非空结果才能重开弹层
    const { io, clock } = makeInteractive({
      autocomplete: {
        commands: (query) =>
          ['/help', '/hello']
            .filter((name) => name.slice(1).startsWith(query))
            .map((name) => ({ label: name, detail: '帮助', replacement: `${name} ` })),
      },
    });
    io.emitInput('/he');
    completePump(clock); // 弹层在场（两候选）
    io.bytes = ''; // 首开弹层帧字节不计——聚焦 escape 关层后的窗内迟到 fire
    io.emitInput('l'); // 连打——防抖窗重置（弹层持上轮 result 仍可见）
    io.emitInput('\x1b[27u'); // kitty 轨 escape：即达即决——popup 消费关本轮
    clock.advance(1); // 泵掉关层帧
    expect(io.bytes).not.toContain('帮助'); // 关层成立（本轮锚）
    io.bytes = ''; // 关层帧字节不计——聚焦窗内迟到 fire
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 推过防抖窗——修前窗内 fire 重开弹层
    expect(io.bytes).not.toContain('帮助'); // 修前红：迟到 fire → onResult → 弹层重开
  });
});

describe('TuiBackend 阻塞四件（浮层面板呈现）', () => {
  it('confirm：enter → true / esc → false / signal abort → false + 层关', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    pump();
    expect(io.bytes).toContain('一？');
    io.emitInput('\r');
    pump();
    await expect(p1).resolves.toBe(true);

    const p2 = backend.confirm('二？');
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p2).resolves.toBe(false);

    const ac = new AbortController();
    const p3 = backend.confirm('三？', { signal: ac.signal });
    pump();
    ac.abort();
    await expect(p3).resolves.toBe(false); // 败腿撤销保守值
    io.bytes = '';
    io.emitInput('x'); // 层已关——键回编辑器
    pump();
    expect(io.bytes).toContain('x');
  });

  // —— 入参 signal 已中止早检（纵深防御——十六役 N1 同族在 ask 浮层位的兜底）：
  // abort 事件是一次性广播——已发毕的 signal 再挂监听永不再触发。ui-core 侧已
  // 有两道早检（入参已中止早退 + 排队件 abort 不晋升 start），但 UiBackend 是
  // 公开面——其他装配方直传已中止 signal 时 openAskLayer 只挂监听即开层成
  // 僵尸浮层（无人能答也无人能收）——
  it('入参 signal 已中止的 ask：零呈现直收保守值（修前红：层已开 + 只挂监听——僵尸浮层、promise 永悬）', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac = new AbortController();
    ac.abort(); // 先中止——bridgeApprovalSignal 同步 relay 的生产形（N1 同源）
    const p = backend.confirm('做吗？', { signal: ac.signal });
    pump();
    expect(io.bytes).not.toContain('做吗？'); // 修前红①：层照样开——中止事件已发毕，撤销路不可达
    await expect(p).resolves.toBe(false); // 修前红②：abort 回调永不再触发——promise 永悬
  });

  // input() 路同族对称锁（上件 openAskLayer 兜底的姊妹位）：inputAsk 应答车
  // 无已中止早检——已发毕的 signal 只挂监听永不再触发，激活即占编辑器成
  // 僵尸问（无人能收、promise 永悬）
  it('入参 signal 已中止的 input：零呈现直收保守值（修前红：应答车激活——僵尸问、promise 永悬）', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac = new AbortController();
    ac.abort(); // 先中止——中止事件已发毕，挂监听永不再触发（Node 实证）
    const p = backend.input('叫什么？', { signal: ac.signal });
    pump();
    expect(io.bytes).not.toContain('叫什么？'); // 修前红①：提示行照样上屏——撤销路不可达
    await expect(p).resolves.toBe(''); // 修前红②：abort 回调永不再触发——promise 永悬
  });

  it('select：enter 高亮项 / ↓ 换选 / esc → 空串 / abort → 空串', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const choices = [
      { value: 'a', label: '甲' },
      { value: 'b', label: '乙' },
    ];
    const p1 = backend.select('选', choices);
    pump();
    io.emitInput('\r');
    pump();
    await expect(p1).resolves.toBe('a');

    const p2 = backend.select('再选', choices);
    pump();
    io.emitInput('\x1b[B'); // ↓（CSI 序列——legacy 单 chunk）
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe('b');

    const p3 = backend.select('三', choices);
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p3).resolves.toBe('');

    const ac = new AbortController();
    const p4 = backend.select('四', choices, { signal: ac.signal });
    pump();
    ac.abort();
    await expect(p4).resolves.toBe('');
  });

  it('approval：四值映射 + esc → cancel + 工具名标题与草案 hint 在场', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump();
    // R41（07 篇 L417）：apply-patch 头形（旧单行标题 `⚙ 写入文件：写文件` 退役）
    expect(stripAnsi(io.bytes)).toContain('要进行以下修改吗？');
    expect(stripAnsi(io.bytes)).toContain('目标：写文件');
    expect(stripAnsi(io.bytes)).toContain('/tmp/x'); // always 草案 hint 段（规则人类可读形仍含路径）
    io.emitInput('\r'); // 高亮首项 = 批准
    pump();
    await expect(p1).resolves.toBe('approve');

    // p2 锁面升级（64 轮件 F）：本段锁的是面板值 → ApprovalAskAnswer 的映射
    // 机制（always 值经 onFinish 原样回值）而非呈现形——件 F 后无草案面板不
    // 呈现 always 选项，夹具须携带草案才能保映射锁可达（呈现形另立新测锁定）
    const p2 = backend.askApproval('s1', { summary: '二', suggestedEntry: '/tmp/y' });
    pump();
    io.emitInput('\x1b[B\x1b[B'); // ↓↓ = 总是批准
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe('always');

    const p3 = backend.askApproval('s1', { summary: '三' });
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p3).resolves.toBe('cancel'); // Esc 面板保守值映射 cancel
  });

  // 64 轮件 F 回归锁：无草案载荷不呈现「总是批准」。契约两处明言（safety/
  // types.ts ApprovalAnswer 注「载荷必须携带 suggestedEntry 草案才呈现该选项」+
  // contracts/approval.ts suggestedEntry 条款「缺席 = always 选项语义上不呈现、
  // 防御收口视同 approve」）——修前面板无条件含 always，用户选中后被 ui-core
  // settleApprovalAlways 静默折为一次性 approve（面板零提示、意图与效果分歧、
  // 诱导审批疲劳）。恰值断言用选项行前缀形（首项在选 = `› 1. 批准`〔R29/spec-12
  // 沟槽 + B7 冷读清偿 R165 ④「SelectPanel 行形改编号沟槽」〕、余项 `  2. 拒绝`
  // ——前缀形区分同尾词面 '总是批准'）
  it('approval 无草案载荷：选项恰三值（批准/拒绝/取消）不现总是批准（修前红：四值恒现）；有草案恰四值', async () => {
    const { io, backend, pump } = makeInteractive();
    // 无草案：恰三值——批准/拒绝/取消在场、总是批准缺席
    const p1 = backend.askApproval('s1', { summary: '写文件' });
    pump();
    const plain1 = stripAnsi(io.bytes);
    expect(plain1).toContain('› 1. 批准'); // 首项在选——`› ` 沟槽 + 编号沟槽（R165 ④）
    expect(plain1).toContain('  2. 拒绝');
    expect(plain1).toContain('  3. 取消');
    expect(plain1).not.toContain('总是批准'); // 修前红：无草案载荷仍呈现该选项
    io.emitInput('\r'); // 收层（首项批准——不留僵尸浮层）
    pump();
    await expect(p1).resolves.toBe('approve');

    // 有草案：恰四值——前三值 + 总是批准（草案字符串经 hint 段呈现）
    const p2 = backend.askApproval('s1', { summary: '删文件', suggestedEntry: 'bash rm' });
    pump();
    const plain2 = stripAnsi(io.bytes);
    expect(plain2).toContain('› 1. 批准');
    expect(plain2).toContain('  2. 拒绝');
    expect(plain2).toContain('  3. 总是批准');
    // R145 ④（07 篇 L417）：总是批准 hint 走 renderRuleHint 单源（旧裸串 `bash rm` 翻为人类可读形）
    expect(plain2).toContain('以 `rm` 开头的命令');
    expect(plain2).toContain('  4. 取消');
    io.emitInput('\x1b[B\x1b[B'); // ↓↓ = 总是批准（映射路收层——与上件映射锁同值不同夹具形态）
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe('always');
  });

  it('主屏 lone-ESC 装排门换锚形自愈：旧定时器早到空转须重排——Esc 不丢、后键不误判 alt', async () => {
    // 定谳回归靶（Engine 同款门的复制位——主屏自持输入管线）：T0 挂起装
    // timer1 → T0+5 续段消解旧挂起（CSI ? u 应答完成）且 chunk 尾起新挂起
    // （锚 T0+5）——装排被「在飞门」拒；timer1 于 T0+30 到点 settle 因
    // elapsed=25<30 空转，修前无人重装 → 新挂起永失 Esc 裁决（confirm 层
    // 永不关）且后续可打印键误判 alt+*（编辑器终局丢弃）。
    const { io, backend, clock, calls, pump } = makeInteractive();
    const p = backend.confirm('确认？');
    pump(); // 层开帧落地
    let closed = false;
    void p.then(() => {
      closed = true;
    });
    io.emitInput('\x1b'); // T0：lone-ESC 挂起——主屏装 timer1（T0+30 到点）
    clock.advance(5); // T0+5
    io.emitInput('[?u\x1b'); // kitty 探测应答消解旧挂起 + 尾起新挂起（锚 T0+5）——门拒装
    clock.advance(26); // T0+31：timer1 于 T0+30 早到空转（elapsed=25<30）
    expect(closed).toBe(false); // 窗仍未满——层不提前关（两实现同绿）
    clock.advance(5); // T0+36 > 锚+窗（T0+35）——自愈重排定时器到点 settle 交 Esc
    await Promise.resolve(); // 冲微任务——面板关层的 resolve 回调落 then 标记
    expect(closed).toBe(true); // 修前红：新挂起永失 Esc 裁决——confirm 层永不关
    await expect(p).resolves.toBe(false);
    pump(); // 关层帧落地
    io.emitInput('x\r'); // 挂起已清——后键落编辑器正文（修前 'x' 被吞成 alt+x 终局丢弃）
    pump();
    expect(calls.submitted).toEqual([['s1', 'x']]);
  });

  it('input：提示行在场 → 提交应答；abort → 空串 + 残稿回收入稿（R37 翻档——修前「残稿清框」：半截回答以引用块追加、光标落回收文尾）', async () => {
    const { io, backend, calls, pump } = makeInteractive();
    const p1 = backend.input('名字？');
    pump();
    expect(stripAnsi(io.bytes)).toContain('? 名字？'); // 提示行（R62 起 `? ` dim + 正文 bold）
    io.emitInput('berry\r');
    pump();
    await expect(p1).resolves.toBe('berry');
    expect(calls.submitted).toEqual([]); // 应答不落 onSubmit
    io.bytes = '';
    pump();
    expect(io.bytes).not.toContain('名字？'); // 提示行已撤

    const ac = new AbortController();
    const p2 = backend.input('补充？', { signal: ac.signal });
    pump();
    io.emitInput('残稿'); // 中途输入
    pump();
    ac.abort();
    await expect(p2).resolves.toBe('');
    io.emitInput('x\r'); // 残稿已回收（引用块 + 半截）、光标在回收文尾——续打接在其后
    pump();
    expect(calls.submitted).toEqual([['s1', '> 补充？\n\n残稿x']]);
  });

  it('overlay 占焦期编辑器非聚焦：› 降档 dim（bold 退）+ 光标回退屏底（R-6 翻档——两态色退役）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('a');
    pump(); // 有变更才有帧——差分只重写内容行：聚焦 › bold 提示符在场
    expect(io.bytes).toContain('\x1b[1m›');
    const p = backend.confirm('占焦？');
    io.bytes = '';
    pump();
    expect(io.bytes).not.toContain('\x1b[1m›'); // 非聚焦 › 降档 dim——bold 退场（R-6 翻档：secondary 退役）
    expect(io.bytes).toContain('\x1b[2m›'); // dim › 在场
    expect(io.bytes.endsWith('\x1b[10;1H\x1b[?2026l')).toBe(true); // 无光标声明回退屏底且模态期不显光标（P0-2）
    expect(io.bytes).not.toContain('\x1b[?25h');
    io.emitInput('\r');
    io.bytes = '';
    pump();
    await expect(p).resolves.toBe(true);
    expect(io.bytes).toContain('\x1b[1m›'); // 层关复聚焦——bold › 回归（R-6 翻档锚）
  });
});
// —— 应答段底部迁移（2026-10-08 TUI 对标 Codex 五件批 D 件——07 §4.3 呈现位
// 翻档 + V-3 注⑦ ⑤ 底栈扩段对端注）：审批/confirm/select 面板与 input-ask
// 提示行自固定区顶部段迁编辑器下方**应答段**（编辑器 → ask 行 → 面板栈 →
// 工具进度 → footer → JobPanel——紧邻 footer 族与子 Agent 同区域）；占焦模态
// 律/键路由/排队 FIFO 零变化（呈现位迁移非交互语义迁移）；补全弹层已随
// 2026-10-10 Codex 样式复刻批 R-6 迁编辑器下方弹出位（段序：编辑器 → 弹层 →
// ask 行/应答段；fixed-budget 梯不动——牺牲序不变）。
// 2026-12-10 用户令随动：工具进度面板自本段所述「footer 之上」翻为底栈带最底行
// （段序：编辑器 → 状态行 → 审批 → JobPanel → **工具进度面板**——07 篇同日批注）；
// 本注释其余形制为历史记录，现行段序以 `layoutFixed` 与 `段序` 回归锁为准。
describe('TuiBackend 应答段底部迁移（07 §4.3 呈现位翻档——面板/ask 行居编辑器下方）', () => {
  /**
   * 屏上行序取证（行序断言辅助）：差分帧序 ≠ 屏上行序（增量帧只重写变更
   * 行、帧间先来后到由事件序决定）——emitResize 触发 renderFixed 全量重画
   * 帧，帧内文本序即屏上行序；取末帧做 indexOf 比较才忠实锁「谁在上谁在
   * 下」。
   */
  const lastFullFrame = (
    io: { frames: readonly string[]; emitResize(): void },
    flushResizeDebounce: () => void,
  ): string => {
    io.emitResize(); // resize 路 75ms 尾随防抖（41 轮件 I）——flushResize 推窗到点触发全量重画帧
    flushResizeDebounce();
    // 全量重画 = 末个清屏帧（\x1b[2J）起的整段写出（Phase 0 P0-1 起 repaint 单次
    // 原子写出，2J 与正文/固定区同在 frames[clearIdx] 内）——拼接后文本序即屏上行序
    let clearIdx = -1;
    for (let i = io.frames.length - 1; i >= 0; i--) {
      if (io.frames[i]!.includes('\x1b[2J')) {
        clearIdx = i;
        break;
      }
    }
    return io.frames.slice(clearIdx).join('');
  };

  // B4 冷读甲 ③（设计稿 §5.2 R-e / §5.3 + 07 篇 L416 翻档注）：「视图栈非空时弹层
  // 强制 hidden」不变量下沉到布局层——layoutFixed 弹层量高门按「栈空」判。取证形 =
  // 弹层在场时直压视图栈（违规形：现行开层入口 activateAskLayer 先收弹层，本锁防
  // 后续新增入口漏收）：修前弹层段仍入固定区预算——BottomArea 判栈非空让位不画，
  // grid 高却仍含弹层行（尾部留白）；修后布局零弹层段、grid 高恒等顺序流实占高。
  it('弹层在场时视图栈被直压 → 布局零弹层段、grid 高等顺序流实占高（修前红：弹层行入预算致尾部留白）', () => {
    const { io, backend, clock } = makeInteractive({
      autocomplete: {
        commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
      },
    });
    type LayoutProbe = { total: number; ids: string[]; flow: number };
    const seen: LayoutProbe[] = [];
    const probe = backend as unknown as {
      popupFrameRows: number;
      stack: {
        size: number;
        push(view: {
          measure(): number;
          render(
            buffer: { writeText(row: number, col: number, text: string): void },
            region: { row: number; col: number },
          ): void;
          handleEvent(): boolean;
        }): void;
      };
      driver: {
        setFixedLayout(
          layout: { total: number; segments: readonly { id: string; height: number }[] },
          options?: unknown,
        ): void;
      };
    };
    const orig = probe.driver.setFixedLayout.bind(probe.driver);
    probe.driver.setFixedLayout = (layout, options) => {
      seen.push({
        total: layout.total,
        ids: layout.segments.map((seg) => seg.id),
        flow: layout.segments.filter((seg) => seg.id !== 'popup').reduce((sum, seg) => sum + seg.height, 0),
      });
      orig(layout, options);
    };
    io.emitInput('/he');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——查询落层弹层在场
    expect(io.bytes).toContain('/help');
    // 基线（栈空）：弹层段入布局、入预算——grid 高含弹层行
    const base = seen.at(-1)!;
    expect(base.ids).toContain('popup');
    expect(base.total).toBeGreaterThan(base.flow);
    expect(probe.popupFrameRows).toBeGreaterThan(0);

    // 违规形：弹层未收即直压一层 3 行面板
    probe.stack.push({
      measure: () => 3,
      render: (buffer, region) => {
        buffer.writeText(region.row, region.col, '直压面板');
      },
      handleEvent: () => true,
    });
    expect(probe.stack.size).toBe(1);
    const frame = lastFullFrame(io, () => clock.advance(75));
    expect(frame).toContain('直压面板'); // 栈内面板在屏
    expect(frame).not.toContain('/help'); // 弹层不画（R-e 栈非空强制 hidden）
    // 布局层不变量：零弹层段 + grid 高恒等顺序流实占高（修前红：total 多出弹层行——
    // BottomArea 让位不画而 grid 高仍含弹层行，尾部留白）
    const stacked = seen.at(-1)!;
    expect(stacked.ids).not.toContain('popup');
    expect(stacked.total).toBe(stacked.flow);
    expect(probe.popupFrameRows).toBe(0);
  });

  // R29 popups-029 inline 段序回迁（设计稿 §5.2 R-e / §5.3 + 07 篇 L416 翻档注）：
  // confirm / select 面板与补全弹层迁回编辑器上方；input-ask 提示行维持编辑器下方
  // （3a R62 inline 例外）；ApprovalPanel 维持底栈带（footer 之后、JobPanel 之前）。
  it('confirm 面板回迁编辑器上方（R29 修前红：编辑器行先于面板行）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('a');
    pump(); // 聚焦 › 在场——首帧全量铺屏
    const p = backend.confirm('上方确认？');
    pump();
    const frame = lastFullFrame(io, () => clock.advance(75));
    // 锚定编辑器提示符行：模态面板占焦期编辑器失焦，› 降档 dim（R70 + P0-6 空洞前复位 SGR——区别于面板内
    // 选项行 accent 的 `› ` 沟槽；首个普通 `›` 已不可用作编辑器锚——甲 N-5 精化）
    const prompt = frame.search(/\x1b\[2m›\x1b\[0m /);
    const panel = frame.indexOf('上方确认');
    expect(prompt).toBeGreaterThanOrEqual(0); // 编辑器在屏（全量帧含失焦 dim ›）
    expect(panel).toBeGreaterThanOrEqual(0); // 面板在场
    expect(panel).toBeLessThan(prompt); // R29 修前红：旧段序把 confirm 面板画在编辑器下方
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe(true);
  });

  it('select 面板回迁编辑器上方（R29 修前红：编辑器行先于面板行）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('a');
    pump();
    const p = backend.select('上方单选？', [
      { value: 'v1', label: '选项一' },
      { value: 'v2', label: '选项二' },
    ]);
    pump();
    const frame = lastFullFrame(io, () => clock.advance(75));
    // 编辑器锚 = 失焦 dim `›` 提示符（P0-6 空洞前复位 SGR；面板占焦期——同 confirm 锁注）
    const prompt = frame.search(/\x1b\[2m›\x1b\[0m /);
    const panel = frame.indexOf('上方单选');
    expect(prompt).toBeGreaterThanOrEqual(0);
    expect(panel).toBeGreaterThanOrEqual(0);
    expect(panel).toBeLessThan(prompt); // R29 修前红：旧段序把 select 面板画在编辑器下方
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('v1');
  });

  it('askApproval 面板迁底栈带：footer 状态行之后、与 JobPanel 同带（件 B 修前红：编辑器下方应答段）', async () => {
    // rig 注 footer（行1 仪表首槽 'Auto'——底栈带行序锚）；16 行窗：编辑器 3 +
    // 审批面板 ~8 + footer 两行并陈需高窗
    const { io, backend, clock, pump } = makeInteractive(
      {
        footer: {
          tiers: () => ({ mode: 'Auto', thinking: '思考高', sandbox: '工作区写', sandboxDanger: false }),
          sessionSpent: () => 500,
          modelLabel: 'zai/glm-4.7',
          cwdLabel: () => 'berry-agent',
        },
      },
      16,
    );
    io.emitInput('a');
    pump();
    clock.advance(1000); // R146（07 篇 L417）：越过 1s 打字延后窗，使审批面板立即开层验证底栈带位置
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump();
    const frame = lastFullFrame(io, () => clock.advance(75));
    expect(frame.indexOf('›')).toBeGreaterThanOrEqual(0);
    // R41（07 篇 L417）：apply-patch 头形（旧 `⚙ 写入文件` 退役）
    expect(frame.indexOf('要进行以下修改吗？')).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('Auto')).toBeGreaterThanOrEqual(0); // footer 行1 仪表首槽（rig 注入——行序锚）
    // 编辑器仍在面板上方（对话本体序不变——迁位不越编辑器）
    expect(frame.indexOf('›')).toBeLessThan(frame.indexOf('要进行以下修改吗？'));
    // 修前红：审批面板现渲染于段六（编辑器下方应答段）先于 footer；迁位后钉
    // 底栈带段八之一.五——footer 状态行之后、JobPanel 之前（用户令「跟子代理
    // 是一个区域的」；拼接序即屏上行序——indexOf 比较即行序比较）
    expect(frame.indexOf('要进行以下修改吗？')).toBeGreaterThan(frame.indexOf('Auto'));
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('approve');
  });

  it('input-ask 提示行迁编辑器下方（修前红：编辑器上方段）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('a');
    pump();
    const p = backend.input('下方问？');
    pump();
    const frame = stripAnsi(lastFullFrame(io, () => clock.advance(75)));
    expect(frame.indexOf('›')).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('? 下方问？')).toBeGreaterThanOrEqual(0); // 提示行在场（R62 起 `? ` dim + 正文 bold）
    expect(frame.indexOf('›')).toBeLessThan(frame.indexOf('? 下方问？')); // 修前红
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
  });

  it('补全弹层回迁编辑器上方弹出位（R29 修前红：编辑器行先于弹层行）', () => {
    // 自含 rig（autocompleteRig 系他 describe 块内函数不达——同形自建）
    const { io, clock } = makeInteractive({
      autocomplete: {
        commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
      },
    });
    io.emitInput('/he');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——查询落层弹层在场
    const frame = lastFullFrame(io, () => clock.advance(75));
    // 编辑器行锚 = 聚焦 › 提示符转义形（bold + reset + 空洞空格——R-6 翻档后
    // 聚焦 › 恒 bold 默认前景，P0-6 空洞前先 SGR_RESET）；弹层 label 行 2 空格前缀
    // （光标符已退役）不含 › 字符——› 字符全域唯 composer 提示符位
    const editorRow = frame.indexOf('\x1b[1m›\x1b[0m ');
    expect(frame.indexOf('帮助')).toBeGreaterThanOrEqual(0);
    expect(editorRow).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('帮助')).toBeLessThan(editorRow); // R29 修前红：旧段序把弹层画在编辑器下方
  });
});

describe('TuiBackend ask 撤销面（07 §4.3 撤销句翻档——⏹ 行审批 ask 专属〔挖掘 36 轮 [2]〕+ 迟到 abort 不误写）', () => {
  it('confirm：abort → false + 零撤销瞬时行（⏹ 已取消确认退役——撤销呈现归 ask-decision 落史行）；面板已 done 后迟到 abort 不误写', async () => {
    const { io, backend, pump } = makeInteractive();
    // 路一：外部 abort 传播到时层仍在屏——层关 + 保守值；撤销呈现归落史行
    //（核侧 UiCore 单汇点——后端直调形零撤销痕迹）
    const ac1 = new AbortController();
    const p1 = backend.confirm('一？', { signal: ac1.signal });
    pump();
    ac1.abort();
    await expect(p1).resolves.toBe(false); // 保守值
    pump();
    expect(io.bytes).not.toContain('已取消确认'); // ⏹ 瞬时行退役（挖掘 36 轮 [2]）

    // 路二：Enter 应答收场（面板 done）后 abort 迟到——零说明行
    const ac2 = new AbortController();
    const p2 = backend.confirm('二？', { signal: ac2.signal });
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe(true);
    io.bytes = '';
    ac2.abort();
    pump();
    expect(io.bytes).not.toContain('⏹'); // 不误写
  });

  it('select：abort → 空串 + 零撤销瞬时行（⏹ 已取消选择退役同律）；已选定后迟到 abort 不误写', async () => {
    const { io, backend, pump } = makeInteractive();
    const choices = [{ value: 'a', label: '甲' }];
    const ac1 = new AbortController();
    const p1 = backend.select('选', choices, { signal: ac1.signal });
    pump();
    ac1.abort();
    await expect(p1).resolves.toBe('');
    pump();
    expect(io.bytes).not.toContain('已取消选择'); // ⏹ 瞬时行退役（挖掘 36 轮 [2]）

    const ac2 = new AbortController();
    const p2 = backend.select('再选', choices, { signal: ac2.signal });
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe('a');
    io.bytes = '';
    ac2.abort();
    pump();
    expect(io.bytes).not.toContain('⏹');
  });

  it('approval：abort → cancel + 撤销说明行（文案区分于阻塞三件）；已答后迟到 abort 不误写', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac1 = new AbortController();
    const p1 = backend.askApproval('s1', { summary: '写' }, { signal: ac1.signal });
    pump();
    ac1.abort();
    await expect(p1).resolves.toBe('cancel'); // 审批项保守值（收口三则同源条款）
    pump();
    expect(io.bytes).toContain('\r⏹ 已取消审批\x1b[K\n'); // 「审批」文案与提问/确认/选择分立

    const ac2 = new AbortController();
    const p2 = backend.askApproval('s1', { summary: '二' }, { signal: ac2.signal });
    pump();
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe('approve');
    io.bytes = '';
    ac2.abort();
    pump();
    expect(io.bytes).not.toContain('⏹');
  });

  it('input：abort → 空串 + 零撤销瞬时行（⏹ 已取消提问退役——挖掘 36 轮 [2]）；inputAsk 已换（应答收场）后迟到 abort 不误写', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac1 = new AbortController();
    const p1 = backend.input('名字？', { signal: ac1.signal });
    pump();
    expect(stripAnsi(io.bytes)).toContain('? 名字？'); // 提示行曾在屏（R62 起 `? ` dim + 正文 bold）
    io.emitInput('草稿');
    pump();
    io.bytes = ''; // 应答期帧不计入撤销断言
    ac1.abort();
    await expect(p1).resolves.toBe('');
    pump();
    expect(io.bytes).not.toContain('已取消提问'); // ⏹ 瞬时行退役——撤销呈现归落史行
    expect(stripAnsi(io.bytes)).not.toContain('? 名字？'); // 提示行已撤

    // inputAsk 已换（新 ask 顶上）后旧 signal abort——不误写、不打扰新 ask
    const ac2 = new AbortController();
    const p2 = backend.input('补充？', { signal: ac2.signal });
    pump();
    io.emitInput('答\r'); // 应答收场（inputAsk → null）
    pump();
    await expect(p2).resolves.toBe('答');
    io.bytes = '';
    ac2.abort();
    pump();
    expect(io.bytes).not.toContain('⏹');
  });
});

// —— ask 浮层异会话 overlay 呈现串行化（07 §4.3 提问队列条 2026-10-04 定形注）：
// TUI overlay 呈现位全局单槽（跨会话亦单——「用户同一时刻只答一个问题」的跨会话
// 推广）；per-session 队列律在通道核不动（present() 仍 start 时即调），串行化纯
// 属后端 overlay 呈现层——槽被占即入呈现等待队列（首次呈现到达序），先呈者占槽
// 至落定即顶上；等待位收场 = 从未在屏 → 静默撤销（零撤销说明行）。
describe('TuiBackend ask 浮层异会话串行（07 §4.3 异会话 overlay 呈现串行化）', () => {
  it('两 ask 串行：第二件等槽不并开——先呈者落定即顶上（修前红：栈式并开两层）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    pump();
    expect(io.bytes).toContain('一？'); // 首件即呈（槽空闲）
    io.bytes = '';
    const p2 = backend.confirm('二？'); // 第二件——槽被占，入呈现等待位
    pump();
    expect(io.bytes).not.toContain('二？'); // 修前红：overlay 栈式并开——第二层照样上屏遮首件
    expect(io.bytes).toContain('他会话有待答问题'); // 等待位可观测（匿名提示形——规范原句）
    io.emitInput('\r'); // 应答首件（单槽——修前键被顶层第二层截走）
    pump();
    await expect(p1).resolves.toBe(true);
    expect(io.bytes).toContain('二？'); // 槽释放——第二件顶上
    clock.advance(1100); // R94 视图过渡激活键守卫：超 1s 窗后同键 enter 正常结算第二件
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe(true);
  });

  it('槽释放按首次呈现到达序激活：三件 FIFO——二件顶上时三件仍在等待位', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    const p2 = backend.confirm('二？');
    const p3 = backend.confirm('三？');
    pump();
    expect(io.bytes).toContain('一？'); // 恰队首（首件）呈现
    expect(io.bytes).not.toContain('二？');
    expect(io.bytes).not.toContain('三？');
    expect(io.bytes.match(/他会话有待答问题/g)?.length).toBe(2); // 每等待位一条提示
    io.emitInput('\r');
    pump();
    await expect(p1).resolves.toBe(true);
    expect(io.bytes).toContain('二？'); // 到达序：二先于三顶上
    expect(io.bytes).not.toContain('三？');
    clock.advance(1100); // R94 守卫 1s 窗后正常结算
    io.emitInput('\r');
    pump();
    await expect(p2).resolves.toBe(true);
    expect(io.bytes).toContain('三？'); // 三顶上
    clock.advance(1100);
    io.emitInput('\r');
    pump();
    await expect(p3).resolves.toBe(true);
  });

  it('等待位静默撤销：等待中 abort → 保守值收口、零撤销说明行、问句从未上屏', async () => {
    const { io, backend, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    pump();
    const ac = new AbortController();
    const p2 = backend.confirm('二？', { signal: ac.signal }); // 等待位（带 signal）
    pump();
    ac.abort(); // 等待位撤销——从未在屏（「曾在屏者」判据的等待态推广）
    await expect(p2).resolves.toBe(false); // 保守值
    pump();
    expect(io.bytes).not.toContain('⏹'); // 静默撤销：零撤销说明行（修前红：层在屏——⏹ 行照落）
    expect(io.bytes).not.toContain('二？'); // 问句从未上屏（修前红：栈式并开）
    io.emitInput('\r'); // 首件不受扰——正常应答
    pump();
    await expect(p1).resolves.toBe(true);
  });

  it('败腿锁：槽释放时本件已落定 → 不开层不落撤销行——释放扫队跳过、后继顶上', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    pump();
    const ac2 = new AbortController();
    const p2 = backend.confirm('二？', { signal: ac2.signal }); // 等待位 [二]
    pump();
    const p3 = backend.confirm('三？'); // 等待位 [二, 三]
    pump();
    ac2.abort(); // 二先落定（等待位静默撤销）
    await expect(p2).resolves.toBe(false);
    io.bytes = '';
    io.emitInput('\r'); // 应答一——槽释放扫队
    pump();
    expect(io.bytes).not.toContain('⏹'); // 修前红：二在屏（栈式并开）——abort 撤销行照落
    expect(io.bytes).toContain('三？'); // 三顶上（二的落定残位不阻后继）
    clock.advance(1100); // R94 守卫 1s 窗后正常结算三
    io.emitInput('\r');
    pump();
    await expect(p1).resolves.toBe(true);
    await expect(p3).resolves.toBe(true);
  });

  it('跨件别同槽：askApproval 等槽——confirm 落定后审批面板顶上（R94 守卫 1s 内连发 Enter 不误确认）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p1 = backend.confirm('一？');
    pump();
    const p2 = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump();
    expect(io.bytes).not.toContain('写文件'); // 修前红：审批层并开上屏
    io.emitInput('\r'); // 应答 confirm——槽释放
    pump();
    await expect(p1).resolves.toBe(true);
    // R41（07 篇 L417）：apply-patch 头形（旧 `⚙ 写入文件：写文件` 退役）
    expect(stripAnsi(io.bytes)).toContain('要进行以下修改吗？');
    // R94 正向安全锁：confirm Enter 后 100ms 内误连发 Enter 被守卫吞（touchFixed 保固定区）
    clock.advance(100);
    let settledEarly = false;
    void p2.then(() => {
      settledEarly = true;
    });
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(settledEarly).toBe(false);
    // 超续窗 1.1s 后 Enter 正常批准
    clock.advance(1100);
    io.emitInput('\r'); // 高亮首项 = 批准
    pump();
    await expect(p2).resolves.toBe('approve');
  });
});

describe('TuiBackend 渲染合并与 tick 自驱', () => {
  it('帧合并：多事件一帧落地（pump 前零写出）', () => {
    const rig = makeInteractive();
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'message_end', message: { role: 'user', content: '问一', timestamp: 1 } } },
      true,
    );
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'message_end', message: { role: 'user', content: '问二', timestamp: 2 } } },
      true,
    );
    expect(rig.io.bytes).toBe(''); // 未泵——零写出（合并位）
    rig.pump();
    expect(rig.io.bytes).toContain('问一');
    expect(rig.io.bytes).toContain('问二');
  });

  it('transient 到达序保持（present 与 transient 交错）', () => {
    const rig = makeInteractive();
    const user = (text: string, ts: number) =>
      rig.backend.onEnvelope(
        { sessionId: 's1', event: { type: 'message_end', message: { role: 'user', content: text, timestamp: ts } } },
        true,
      );
    user('问一', 1);
    rig.backend.notify('通知', { level: 'info' });
    user('问二', 2);
    rig.pump();
    const bytes = rig.io.bytes;
    expect(bytes.indexOf('问一')).toBeLessThan(bytes.indexOf('\x1b[2m• \x1b[0m通知'));
    expect(bytes.indexOf('\x1b[2m• \x1b[0m通知')).toBeLessThan(bytes.indexOf('问二'));
  });

  it('transient 让位流式槽：槽在场缓冲、定稿关槽帧补吐（批 10k 遗漏修——瞬时行不嵌入槽首行位）', () => {
    const rig = makeInteractive();
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式中') });
    rig.pump();
    rig.io.bytes = '';
    // 槽在场瞬时行（notify）：直写会落槽首行位（gotoRow(durableEndRow) 起笔
    // ——嵌入槽内破槽形）——缓冲不落屏
    rig.backend.notify('槽期通知', { level: 'info' });
    rig.pump();
    expect(rig.io.bytes).not.toContain('槽期通知');
    // 定稿关槽 → 缓冲补吐在定稿块之后（到达序保持）
    emit(rig.backend, { type: 'message_end', message: assistantMsg('定稿') });
    rig.pump();
    expect(rig.io.bytes).toContain('定稿');
    expect(rig.io.bytes).toContain('槽期通知');
    expect(rig.io.bytes.indexOf('定稿')).toBeLessThan(rig.io.bytes.indexOf('槽期通知'));
  });

  it('帧内交错序①：槽期入队 notify 与关槽 present 同帧——瞬时行落定稿块后非嵌槽首（到达时刻槽判定）', () => {
    // 修前红：flush 的 transient 槽判定读 flush 开始时 snapshot（已被同帧 message_end
    // 推进到定稿——未来态），[transient, present(关槽)] 帧内序判「无槽」直写——
    // 瞬时行先于定稿块字节写出且落槽首行位（流式预览被原地覆写破槽形）。修后：
    // 入队时刻（appendTransientLines）已按当时 snapshot 判槽在场 → slotTransients
    // 让位，关槽帧 present 落地后排空——瞬时行出现在定稿块之后（关槽排空序）
    const rig = makeInteractive();
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式预览') });
    rig.pump(); // 前置：流式槽帧已落地、pendingOps 清空（notify 入队时队内无 present op）
    rig.io.bytes = '';
    // 同帧合并窗内到达序：notify（槽期）先、message_end 关槽 present 后
    rig.backend.notify('槽期通知', { level: 'info' });
    emit(rig.backend, { type: 'message_end', message: assistantMsg('定稿') });
    rig.pump(); // 单帧落地：ops = [transient, present(关槽)]
    expect(rig.io.bytes).toContain('定稿');
    expect(rig.io.bytes).toContain('槽期通知');
    // 关槽排空序：瞬时行在定稿块之后（修前：直写嵌槽首——先于定稿块字节）
    expect(rig.io.bytes.indexOf('定稿')).toBeLessThan(rig.io.bytes.indexOf('槽期通知'));
  });

  it('帧内交错序②：无槽期入队 notify 与开槽 present 同帧——瞬时行先于流式块直写非延迟关槽（到达时刻槽判定）', () => {
    // 修前红：flush 读 flush 开始时 snapshot（已被同帧 message_update 推进到开槽
    // ——未来态），[transient, present(开槽)] 帧内序判「有槽」塞 slotTransients——
    // 通知延迟到关槽帧、排到整条流式消息之后。修后：入队时刻判无槽 → pendingOps
    // 入队，flush 无条件直写（到达序——流式块在其下起笔）
    const rig = makeInteractive();
    emit(rig.backend, { type: 'message_end', message: { role: 'user', content: '问', timestamp: 1 } });
    rig.pump(); // 前置：user 块落地、无槽、pendingOps 清空
    rig.io.bytes = '';
    // 同帧合并窗内到达序：notify（无槽期）先、message_start/update 开槽 present 后
    rig.backend.notify('无槽通知', { level: 'info' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式正文') });
    rig.pump(); // 单帧落地：ops = [transient, present(开槽)]
    expect(rig.io.bytes).toContain('无槽通知'); // 修前红：误判有槽入槽缓冲——本帧零写出
    // 到达序直写：瞬时行先于流式块（修前：滞留槽缓冲延迟到关槽帧）
    expect(rig.io.bytes.indexOf('• 无槽通知')).toBeLessThan(rig.io.bytes.indexOf('流式正文'));
  });

  it('权威清点抢救合并窗瞬时行：resize/repaint 清点不丢未落帧 notify（第五役 S1-a——修前裸清永失）', () => {
    // 修前红：resize/repaint 的 pendingOps 裸清会丢弃合并窗内已入队未落帧的
    // notify 行——既不入 scrollback（screen.appendTransient 未达）也不复显，
    // pump 后 bytes 恒无此行即永失（与 suspendMain 挂起转账律不对称的破口）
    const rig = makeInteractive();
    rig.backend.notify('resize 前窗内通知', { level: 'info' });
    expect(rig.io.bytes).toBe(''); // 合并窗持有——未落帧零写出
    rig.io.emitResize(); // 权威清点路（handleResize——75ms 尾随防抖后置，41 轮件 I）
    rig.clock.advance(75); // 防抖窗到：窗内帧先落 notify 再权威清点抢救（已落账面）
    expect(rig.io.bytes).toContain('resize 前窗内通知'); // 修前红：清点丢弃——行永失

    // onRepaint 同律（切焦权威重建路）
    const rig2 = makeInteractive();
    rig2.backend.notify('repaint 前窗内通知', { level: 'info' });
    rig2.backend.onRepaint('s2', [], null);
    rig2.pump();
    expect(rig2.io.bytes).toContain('repaint 前窗内通知'); // 修前红：同裸清破口
  });

  it('编辑器键位覆盖注入（批 10k 遗漏修——keymap 装配位缺注）', () => {
    const { io, calls, clock, pump } = makeInteractive({
      keybindings: { 'editor.new-line': 'alt+j' }, // 换行键改 alt+j——ctrl+j 缺省位让位
    });
    // 键序可区分：alt+j 在前（覆盖生效 = 换行；缺注缺省册 = 无动作）、
    // ctrl+j 在后（覆盖生效 = 无动作；缺省册 = 换行）——两态提交文互异
    io.emitInput('a');
    io.emitInput('\x1bj'); // alt+j（legacy ESC 前缀形）——覆盖后的换行位
    escapePump(clock); // lone-ESC 判定窗推进（ESC j 二义性收束）
    io.emitInput('b');
    io.emitInput('\x0a'); // ctrl+j——覆盖后不再换行
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'a\nb']]); // alt+j 换行生效、ctrl+j 未换（缺注态为 'ab'）
  });

  it('tick 自驱：忙态转轮推帧、闲态零写出、stop 后静默', () => {
    const rig = makeInteractive();
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    rig.pump();
    rig.io.bytes = '';
    rig.clock.advance(700); // tick 80ms 节律推进——跨 600ms 闪烁段界（bullet 样式：差分写出以翻帧可观测）
    expect(stripAnsi(rig.io.bytes)).toContain('◦ 正在对话中');
    expect(rig.io.bytes).not.toContain('⠙');
    // braille 可选样式（R21）：帧按墙钟推导（R77——32ms tick 节拍下 100ms 帧距不变；帧序 ⠋⠙⠹）
    const braille = makeInteractive({ activityIndicator: 'braille' });
    braille.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    braille.pump();
    braille.io.bytes = '';
    braille.clock.advance(130); // tick 落 32/64/96/128——128 处越过 100ms 帧界
    expect(braille.io.bytes).toContain('⠙');
    braille.clock.advance(100); // tick 落 160/192/224——224 处越过 200ms 帧界
    expect(braille.io.bytes).toContain('⠹'); // 第三帧——推进有据
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true);
    rig.pump();
    rig.io.bytes = '';
    rig.clock.advance(300); // 闲态——tick 零写出
    expect(rig.io.bytes).toBe('');
    rig.backend.stop();
    rig.io.bytes = '';
    rig.clock.advance(300); // stop 后定时器全收
    expect(rig.io.bytes).toBe('');
  });
});

/* ================= 呈现面件 4/5/6（todo 面板 / 工具进度 / usage 状态行） ================= */

/** 定制 usage 的 assistant 消息（件 6 累加数据源） */
function usageMsg(totalTokens: number): AgentMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text: '答' }],
    usage: { input: totalTokens - 50, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens },
    stopReason: 'stop',
    timestamp: 1,
  };
}

describe('TuiBackend todo 面板（件 4）', () => {
  it('todoFor 注入：tool_execution_end 写后即显 + agent_end 刷新 + 空表清板', () => {
    let todos: { status: 'pending' | 'in-progress' | 'completed'; content: string; activeForm?: string }[] = [
      { status: 'pending', content: '写规范' },
      { status: 'in-progress', content: '码实现', activeForm: '正在码实现' },
    ];
    const { io, backend } = makeBackend({ todoFor: () => todos });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    expect(io.bytes).toContain('☐ 写规范'); // 写后即显（刷新三时点之二）
    expect(io.bytes).toContain('◐ 正在码实现'); // activeForm 优先
    todos = [{ status: 'completed', content: '写规范' }]; // 快照推进（工具跑完 todo 完成）
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('☑ 写规范'); // 刷新三时点之三——拉到新快照（行级差分写变行）
    // R-1 间隔迁移 + Phase 0 P0-G：todos 2→1 行固定区 6→5（todo + 编辑器 3 + 状态 1）收缩重设——新底 = 10-5-1 = 4 在场；
    // 旧底 3（todos 2 行形 10-6-1）不残留（agent_end 窗内零旧值重设）
    expect(io.bytes).toContain('\x1b[1;4r');
    expect(io.bytes).not.toContain('\x1b[1;3r');
  });

  it('空表清板（null 与 [] 同义——面板退场）', () => {
    let todos: { status: 'pending'; content: string }[] | null = [{ status: 'pending', content: '任务' }];
    const { io, backend } = makeBackend({ todoFor: () => todos });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('☐ 任务');
    todos = [];
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('\x1b[1;5r'); // 固定区高回缩（清板——空稿编辑器 3 + 状态行 1 = 4）→ 滚动区 1..5（R-1 间隔 1：10-4-1）——滚动区重设在场
    expect(io.bytes).not.toContain('☐ 任务');
  });

  it('todoFor 注入缺席 = 面板缺席零变化', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    expect(io.bytes).not.toContain('☐');
  });
});

describe('TuiBackend 工具进度面板（件 5）', () => {
  it('update 建行（宽容解码）/ 原位换行 / end 摘行 / agent_end 清板', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'tool_execution_update', toolCallId: 't1', update: '扫描中' });
    expect(io.bytes).toContain('• 搜索文本'); // 首个 update 建行（头行）
    expect(io.bytes).toContain('└ 扫描中'); // 尾行（R22 头行 + `  └ ` 首行形）
    io.bytes = '';
    emit(backend, {
      type: 'tool_execution_update',
      toolCallId: 't1',
      update: { content: [{ type: 'text', text: '头部\n\n命中 3 处\n' }] },
    });
    expect(io.bytes).toContain('命中 3 处'); // 空行剔除后的尾行行集末行（R22——差分写出只换尾行文本，└ 槽不重写）
    io.bytes = '';
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    expect(io.bytes).not.toContain('• 搜索文本'); // end 即摘行

    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'read', arguments: {} });
    emit(backend, { type: 'tool_execution_update', toolCallId: 't2', update: '读着' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('• 读取文件'); // agent_end 清板（瞬时面）
  });

  it('start 只建档不建行（面板零扰动）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    expect(io.bytes).not.toContain('• 搜索文本'); // 建档无行——工具名只进状态行
    expect(stripAnsi(io.bytes)).toContain('⚙ 搜索文本 …');
  });

  // 2026-12-10 用户令（屏面行序回归锁——修前红）：工具进度面板位于状态行与 JobPanel 之下。
  // 差分帧序 ≠ 屏上行序——resize 全量重画帧（\x1b[2J 起）内文本序即屏上行序（同「应答段
  // 底部迁移」取证法）。状态行锚取行 2 沙箱原词（忙态教学位换 busy 文案、不可作锚）。
  it('段序在屏：状态行 → JobPanel → 工具进度面板（修前红：工具面板夹在输入框与状态行之间）', () => {
    const jobs: JobEntry[] = [
      { id: 'job-1', name: '后台探查', kind: 'subagent', owner: SESSION, status: 'running', startedAt: 0 },
    ];
    const { io, backend, clock } = makeInteractive({
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '工作区写' }),
        cwdLabel: () => 'berry-agent',
      },
      jobs: { running: () => jobs, list: () => jobs },
    });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'tool_execution_update', toolCallId: 't1', update: '扫描中' });
    clock.advance(1);
    io.emitResize(); // 全量重画帧（75ms 尾随防抖——flush 推到点）
    clock.advance(75);
    let clearIdx = -1;
    for (let i = io.frames.length - 1; i >= 0; i--) {
      if (io.frames[i]!.includes('\x1b[2J')) {
        clearIdx = i;
        break;
      }
    }
    const frame = io.frames.slice(clearIdx).join('');
    const statusAt = frame.indexOf('工作区写'); // 状态行行 2（沙箱原词）
    const jobsAt = frame.indexOf('后台探查');
    const toolAt = frame.indexOf('• 搜索文本');
    expect(statusAt).toBeGreaterThanOrEqual(0);
    expect(jobsAt).toBeGreaterThan(statusAt); // JobPanel 在状态行之下
    expect(toolAt).toBeGreaterThan(jobsAt); // 工具进度面板为屏底末段（修前红：位在编辑器与状态行之间）
  });
});

describe('TuiBackend usage 状态行（件 6）', () => {
  it('message_end 暂存 → turn_end 累加 → agent_end 落「✓ 用量 N」', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(150) });
    io.bytes = '';
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    expect(io.bytes).not.toContain('用量'); // turn_end 是累加时点非呈现时点
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 150');
  });

  it('多轮累加 + 紧凑形（07 篇 L278 token 计数一律紧凑形——修前红：千位分组「4,000」）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(1_500) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    emit(backend, { type: 'message_end', message: usageMsg(2_500) });
    emit(backend, { type: 'turn_end', turn: 2, stopReason: 'stop' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 4K');
  });

  it('agent_start 归零清行（上一 run 尾注不跨 run）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(150) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 150');
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).not.toContain('用量'); // 清行（忙态呈现转轮——尾注退场）
    emit(backend, { type: 'message_end', message: usageMsg(10) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 10'); // 归零重计（非 160）
  });

  it('repaint 清行并归零（切焦清账重计——件 6 尾注射界）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(150) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    backend.onRepaint(SESSION, [], null);
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('✓ 用量 150');
    expect(io.bytes).toContain('✓ 用量 0'); // 清账重计（零轮 run 亦如实呈现）
  });

  it('cost 在场并累货币额（usageView 观测面）', () => {
    const { backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: '答' }],
        usage: {
          input: 50,
          output: 50,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 100,
          cost: { total: 0.03, currency: 'USD' },
        },
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    expect(backend.usageView).toEqual({
      input: 50,
      output: 50,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 100,
      cost: 0.03,
      currency: 'USD',
    });
  });

  it('非聚焦事件不驱动 usage 累计（尾注只属聚焦会话）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_end', message: usageMsg(150) }, false);
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' }, false);
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('✓ 用量 150');
  });

  /* ---- 三反馈批C：token 速度段（run 级平均——件 6 扩段；V-4 注⑪⑦ 尾注速段退役） ---- */

  it('completed 落行无速段（V-4 注⑪⑦——尾注速段退役；用量值与千分位维持）', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 4000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 100');
    expect(io.bytes).not.toContain('tok/s'); // 速度段退役（速度面归行1——V-4 笔3）
    // 用量值格式面维持（usage 值列取紧凑形——07 篇 L278 token 计数一律紧凑形；不随速段退役）
    let t2 = 0;
    const rig2 = makeBackend({ now: () => t2 });
    emit(rig2.backend, { type: 'agent_start' });
    emit(rig2.backend, { type: 'message_end', message: usageMsg(2_500) });
    emit(rig2.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t2 += 1000;
    rig2.io.bytes = '';
    emit(rig2.backend, { type: 'agent_end', status: 'completed' });
    expect(rig2.io.bytes).toContain('✓ 用量 2.5K');
    expect(rig2.io.bytes).not.toContain('tok/s');
  });

  it('诚实缺席律：repaint 清账重计 / failed 终态分档维持（速度段已退役 V-4 注⑪⑦——not tok/s 锁防回潮）', () => {
    // ①时长 <1s：亚秒 run 平均速度无意义（用量行照常、零速段）
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 500;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 100');
    expect(io.bytes).not.toContain('tok/s');
    // ②零 token：无速度可言
    let t2 = 0;
    const rig2 = makeBackend({ now: () => t2 });
    emit(rig2.backend, { type: 'agent_start' });
    emit(rig2.backend, { type: 'message_end', message: usageMsg(0) });
    emit(rig2.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t2 += 4000;
    rig2.io.bytes = '';
    emit(rig2.backend, { type: 'agent_end', status: 'completed' });
    expect(rig2.io.bytes).toContain('✓ 用量 0');
    expect(rig2.io.bytes).not.toContain('tok/s');
    // ③repaint 中途附着：清账连清起点时戳——无亲见 agent_start 的 run 不显速
    let t3 = 0;
    const rig3 = makeBackend({ now: () => t3 });
    emit(rig3.backend, { type: 'agent_start' });
    t3 += 2000;
    emit(rig3.backend, { type: 'message_end', message: usageMsg(150) });
    emit(rig3.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    rig3.backend.onRepaint(SESSION, [], null); // 切焦清账（含时戳）
    t3 += 2000;
    rig3.io.bytes = '';
    emit(rig3.backend, { type: 'agent_end', status: 'completed' });
    expect(rig3.io.bytes).toContain('✓ 用量 0'); // 清账重计（repaint 后零轮）
    expect(rig3.io.bytes).not.toContain('tok/s');
    // ④failed 终态：维持分档形不加段（成功形专属；✗ 揭示随 retry_wait_end 翻档——批 4 持有档。
    //    窗口从翻档起算：持有窗内任务行按设计续显忙态速度段（态①），非终态证据）
    let t4 = 0;
    const rig4 = makeBackend({ now: () => t4 });
    emit(rig4.backend, { type: 'agent_start' });
    emit(rig4.backend, { type: 'message_end', message: usageMsg(100) });
    emit(rig4.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t4 += 4000;
    emit(rig4.backend, { type: 'agent_end', status: 'failed', errorMessage: '炸了' });
    rig4.io.bytes = '';
    emit(rig4.backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(rig4.io.bytes).toContain('✗ 失败');
    expect(rig4.io.bytes).not.toContain('tok/s');
  });

  it('speedView 观测面：run 中现算 running average / 终态冻结终值 / 无起点 null（批B footer 消费位）', () => {
    const idle = makeBackend();
    expect(idle.backend.speedView).toBe(null); // 无 run 无速度
    let t = 0;
    const { backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 2000;
    expect(backend.speedView).toBe(50); // run 中刷新锚时刻现算（100 / 2s）
    emit(backend, { type: 'agent_end', status: 'completed' }); // 终点时戳冻结分母（agent_end 到达于 t=2000）
    t += 2000;
    expect(backend.speedView).toBe(50); // 终态后保持终值（分母冻结于 2s——不随墙钟漂移；未冻结将漂至 100/4s=25）
    emit(backend, { type: 'agent_start' }); // 清账连清——新 run 起点重记
    expect(backend.speedView).toBe(null); // 新 run 零 token（<1s 且零账双缺席）
  });
});

/* ================= 呈现面件 7（终端外显 OSC） ================= */

describe('TuiBackend 终端外显（件 7）', () => {
  it('起屏基线 title：version 缺席 = 裸名 / 注入 = berry-agent <版本> / 空串同缺席', () => {
    const bare = makeBackend();
    expect(bare.io.frames).toContain(oscTitle('berry-agent'));
    const versioned = makeBackend({ version: '1.2.3' });
    expect(versioned.io.frames).toContain(oscTitle('berry-agent 1.2.3'));
    // 空串边角回归锁（修复前必红）：`berry-agent ` 尾随空格脏基线
    const empty = makeBackend({ version: '' });
    expect(empty.io.frames).toContain(oscTitle('berry-agent'));
    expect(empty.io.frames).not.toContain(oscTitle('berry-agent '));
  });

  it('按会话净计数忙态：任一会话在飞即忙——并存不清零（终端标签页注意力模型）', () => {
    const { io, backend } = makeBackend();
    const env = (sessionId: string, event: AgentEvent, focused: boolean): void => {
      backend.onEnvelope({ sessionId, event }, focused);
    };
    env('sess-a', { type: 'agent_start' }, true); // 会话 A 起（聚焦位）——忙
    expect(io.bytes).toContain(PROGRESS_ACTIVE);
    io.bytes = '';
    env('sess-b', { type: 'agent_start' }, false); // 会话 B 起（非聚焦位）——仍忙零迁移写出
    expect(io.bytes).not.toContain(PROGRESS_ACTIVE);
    io.bytes = '';
    env('sess-a', { type: 'agent_end', status: 'completed' }, false); // A 落——B 仍在飞
    expect(io.bytes).not.toContain(PROGRESS_CLEAR);
    io.bytes = '';
    env('sess-b', { type: 'agent_end', status: 'completed' }, true); // 末路落——清零
    expect(io.bytes).toContain(PROGRESS_CLEAR);
  });

  it('切焦跨路回归锁：聚焦起 + 非聚焦收（run 跨切焦）——归闲 + 保活停针', () => {
    const rig = makeInteractive();
    // 会话 s1 聚焦时起 run（事件时刻 focused=true）
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    rig.pump();
    expect(rig.io.bytes).toContain(PROGRESS_ACTIVE); // 起——忙
    // 用户切焦会话 s2（repaint 不清在飞账——在飞事实与焦点正交）
    rig.backend.onRepaint('s2', [], null);
    // s1 的 run 在非聚焦位收尾（事件时刻 focused=false——按事件时刻聚焦位分两路时
    // end 减非聚焦路被 clamp 吞、聚焦路残 1 永忙；按 sessionId 归账恒落同一会话账）
    rig.io.bytes = '';
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, false);
    rig.pump();
    expect(rig.io.bytes).toContain(PROGRESS_CLEAR); // 实际无会话在飞——归闲（修复前必红：永忙零写出）
    rig.io.bytes = '';
    const activeCount = (): number => rig.io.frames.filter((f) => f === PROGRESS_ACTIVE).length;
    const sealed = activeCount(); // 归闲时刻封账（修复前永续——advance 后账目增长）
    rig.clock.advance(3000); // 保活停针——归闲后零重发（状态行转轮是件 3 聚焦路面——非聚焦 end 不收其转，转轮字节与本锚无关）
    expect(activeCount()).toBe(sealed);
  });

  // ── 桌面通知（挖掘 36 轮 notify-osc9——第三写点触发四档/焦点门控/载波/合并律） ──
  /** 通知帧过滤：OSC 9 桌面通知帧（`OSC 9;<文案>`——与 OSC 9;4 进度族按载荷首段分立） */
  const notifyFrames = (io: MemoryTerminalIO): string[] =>
    io.frames.filter((f) => f.startsWith('\x1b]9;') && !f.startsWith('\x1b]9;4;'));
  /** BEL 通知帧过滤（纯单字节帧——progress 序列含 \x07 但非纯帧） */
  const belFrames = (io: MemoryTerminalIO): string[] => io.frames.filter((f) => f === '\x07');
  /** 终端失焦驱动（DECSET 1004 应答——backend 解码器消费；缺省聚焦乐观律） */
  const blur = (io: MemoryTerminalIO): void => io.emitInput('\x1b[O');

  it('通知缺席注入律：desktopNotify 缺席 / off = 通道关（终态零通知字节——缺席仍写 1004 模式串）', () => {
    for (const opts of [{}, { desktopNotify: 'off' as const }]) {
      const { io, backend } = makeBackend(opts);
      expect(io.frames[0]).toBe(MAIN_ENTER); // 缺席仍开 1004（模式串位与通知门分立）
      io.bytes = '';
      io.frames.length = 0;
      blur(io);
      emit(backend, { type: 'message_end', message: assistantMsg('答案') });
      emit(backend, { type: 'agent_end', status: 'completed' });
      emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '某因' });
      emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
      expect(notifyFrames(io)).toEqual([]); // 零通知帧
      expect(belFrames(io)).toEqual([]); // 零 BEL 帧
      backend.stop();
    }
  });

  it('轮完成档：未聚焦 completed → OSC 9「本轮完成：{正文}」（auto+五家载波；R73 整文归一——两行并入单行）', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'auto', notifyEnv: { TERM_PROGRAM: 'ghostty' } });
    blur(io);
    emit(backend, { type: 'message_end', message: assistantMsg('第一行答案\n第二行不进通知') });
    io.frames.length = 0;
    emit(backend, { type: 'agent_end', status: 'completed' });
    // R73 翻档（修前：首行摘要「本轮完成：第一行答案」）——整文空白归一后并入单行、字素帽 200
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮完成：第一行答案 第二行不进通知\x07']);
  });

  it('焦点门控：缺省聚焦弃发 / CSI O 后发 / CSI I 复焦再弃（不补发不重挂）', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'auto', notifyEnv: { TERM_PROGRAM: 'kitty' } });
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' }); // 缺省聚焦——弃
    expect(notifyFrames(io)).toEqual([]);
    blur(io);
    emit(backend, { type: 'message_end', message: assistantMsg('答二') });
    io.frames.length = 0;
    emit(backend, { type: 'agent_end', status: 'completed' }); // 失焦——发
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮完成：答二\x07']);
    io.emitInput('\x1b[I'); // 复焦
    emit(backend, { type: 'message_end', message: assistantMsg('答三') });
    io.frames.length = 0;
    emit(backend, { type: 'agent_end', status: 'completed' }); // 复焦——弃
    expect(notifyFrames(io)).toEqual([]);
  });

  it('预览缺席裸词：无 assistant 正文直 completed → 「本轮完成」（诚实缺席非陈摘要）', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'osc9', notifyEnv: {} });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮完成\x07']);
  });

  it('失败档揭示延后：failed 零通知；retry_wait_end exhausted 携预存原因（两账分立）', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'osc9', notifyEnv: {} });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '模型渠道未配置' });
    expect(notifyFrames(io)).toEqual([]); // 重试路上不响假警报（V-0 注② 同律）
    io.frames.length = 0;
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮失败：模型渠道未配置\x07']);
    io.frames.length = 0;
    emit(backend, { type: 'agent_start' }); // 新 run 清账
    emit(backend, { type: 'agent_end', status: 'failed' }); // 无因 failed
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮失败\x07']); // 原因缺席裸词
  });

  it('中止档：aborted → 「本轮已中止」；resumed 续入零通知', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'osc9', notifyEnv: {} });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮已中止\x07']);
    io.frames.length = 0;
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: 'x' });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' }); // 续入非终态
    expect(notifyFrames(io)).toEqual([]);
  });

  it('载波三形：auto+TMUX → BEL 降级；明示 osc9+TMUX → DCS 包裹；明示 bel 直用', () => {
    const tmux = { TMUX: '/tmp/tmux-501/default,1,0' };
    const auto = makeBackend({ desktopNotify: 'auto', notifyEnv: tmux });
    blur(auto.io);
    emit(auto.backend, { type: 'agent_end', status: 'aborted' });
    expect(notifyFrames(auto.io)).toEqual([]); // 降级形零 OSC 9 通知帧
    expect(belFrames(auto.io)).toEqual(['\x07']); // BEL 单字节帧
    const forced = makeBackend({ desktopNotify: 'osc9', notifyEnv: tmux });
    blur(forced.io);
    emit(forced.backend, { type: 'agent_end', status: 'aborted' });
    expect(forced.io.frames).toContain('\x1bPtmux;\x1b\x1b]9;本轮已中止\x07\x1b\\'); // DCS 透传包裹
    const bel = makeBackend({ desktopNotify: 'bel', notifyEnv: { TERM_PROGRAM: 'ghostty' } }); // 明示压过探测
    blur(bel.io);
    emit(bel.backend, { type: 'agent_end', status: 'aborted' });
    expect(notifyFrames(bel.io)).toEqual([]);
    expect(belFrames(bel.io)).toEqual(['\x07']);
  });

  /* ---- R13（TUI 对标 Codex 批 Wave 1b）：auto 档 TMUX 在场的二级探针 + 发送时读环境（07 篇 L282 批注；对标来源 terminal-detection/src/lib.rs:292-320 + tui/src/notifications/osc.rs:35,79-84） ---- */

  it('【R13 修前红】auto + TMUX 在场 + KITTY_WINDOW_ID → DCS 包裹 OSC 9（tmux 内 kitty 仍桌面通知——原 TMUX 在场恒降 BEL）', () => {
    const { io, backend } = makeBackend({
      desktopNotify: 'auto',
      notifyEnv: { TERM_PROGRAM: 'tmux', TMUX: '/tmp/tmux-501/default,1,0', KITTY_WINDOW_ID: '1' },
    });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.frames).toContain('\x1bPtmux;\x1b\x1b]9;本轮已中止\x07\x1b\\'); // 包裹形（载荷 ESC 双写）
    expect(notifyFrames(io)).toEqual([]); // 裸 OSC 9 帧零（包裹帧不以 ESC ]9 起首）
    expect(belFrames(io)).toEqual([]); // 不再降级响铃
  });

  it('auto + TMUX 在场 + TERM_PROGRAM=tmux 无探针 → BEL 诚实降级；空 GHOSTTY_RESOURCES_DIR 不算命中', () => {
    const { io, backend } = makeBackend({
      desktopNotify: 'auto',
      notifyEnv: { TERM_PROGRAM: 'tmux', TMUX: '/tmp/tmux-501/default,1,0', GHOSTTY_RESOURCES_DIR: '' },
    });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(notifyFrames(io)).toEqual([]);
    expect(io.frames).not.toContain('\x1bPtmux;');
    expect(belFrames(io)).toEqual(['\x07']);
  });

  it('【R13 修前红】环境运行中变化按发送时值：同 backend 首发无探针 BEL → 注入 KITTY_WINDOW_ID 后再发 DCS 包裹 OSC 9（探测不缓存启动期快照）', () => {
    const env: { TERM_PROGRAM?: string; TMUX?: string; KITTY_WINDOW_ID?: string } = {
      TERM_PROGRAM: 'tmux',
      TMUX: '/tmp/tmux-501/default,1,0',
    };
    const { io, backend } = makeBackend({ desktopNotify: 'auto', notifyEnv: env }); // 装配层传引用
    blur(io);
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(belFrames(io)).toEqual(['\x07']); // 构造期无探针——首发送送时值 = BEL
    io.frames.length = 0;
    env.KITTY_WINDOW_ID = '7'; // 运行中环境变化
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.frames).toContain('\x1bPtmux;\x1b\x1b]9;本轮完成：答\x07\x1b\\'); // 发送时探针在场——包裹形
    expect(belFrames(io)).toEqual([]);
  });

  it('明示 osc9 的 TMUX 包裹位同按发送时值：首发 TMUX 在场 DCS → 撤 TMUX 后裸形', () => {
    const env: { TMUX?: string } = { TMUX: '/tmp/tmux-501/default,1,0' };
    const { io, backend } = makeBackend({ desktopNotify: 'osc9', notifyEnv: env });
    blur(io);
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.frames).toContain('\x1bPtmux;\x1b\x1b]9;本轮已中止\x07\x1b\\');
    io.frames.length = 0;
    env.TMUX = undefined;
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮完成：答\x07']);
  });

  it('同窗合并律：轮完成(0) 后窗内审批(1) 压过——到点只发最高（250ms 假钟窗）', () => {
    const rig = makeInteractive({ desktopNotify: 'auto', notifyEnv: { TERM_PROGRAM: 'ghostty' } });
    blur(rig.io);
    rig.io.frames.length = 0;
    emit(rig.backend, { type: 'message_end', message: assistantMsg('答') });
    emit(rig.backend, { type: 'agent_end', status: 'completed' }); // 轮完成入账（起 250ms 窗）
    expect(notifyFrames(rig.io)).toEqual([]); // 窗内未发
    void rig.backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' }); // 审批入账（压过）
    rig.io.frames.length = 0;
    rig.clock.advance(250); // 窗到点
    expect(notifyFrames(rig.io)).toEqual(['\x1b]9;等待审批：写入文件\x07']); // 只发最高优先级（恰一条）
  });

  it('低不覆盖高：审批(1) 在账 → 轮完成(0) 弃（同窗不降级）', () => {
    const rig = makeInteractive({ desktopNotify: 'auto', notifyEnv: { TERM_PROGRAM: 'wezterm' } });
    blur(rig.io);
    void rig.backend.askApproval('s1', { summary: '删文件' });
    emit(rig.backend, { type: 'agent_end', status: 'completed' }); // 低优先级——弃
    rig.io.frames.length = 0;
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual(['\x1b]9;等待审批：删文件\x07']); // 仍是审批文案
  });

  it('stop 收口：窗在飞 stop → cancel 摘针——窗到点零写出', () => {
    const rig = makeInteractive({ desktopNotify: 'auto', notifyEnv: { TERM_PROGRAM: 'ghostty' } });
    blur(rig.io);
    emit(rig.backend, { type: 'agent_end', status: 'aborted' }); // 入账起窗
    rig.io.frames.length = 0;
    rig.backend.stop(); // 终退收口（含通知窗 cancel）
    rig.clock.advance(250); // 窗位到点——针已摘
    expect(notifyFrames(rig.io)).toEqual([]); // 窗内未 flush 零写出
  });

  // ── 触发档白名单（挖掘 37 轮 settings-notify-key——第七键档位过滤；缺席 =
  // 全集不滤由上方正向测族兼任：completed/aborted/failed/审批四档均未传档位直发） ──
  it('档位子集过滤：关 turn-completed → completed 零帧；开 turn-aborted → aborted 照发（同 backend 两段）', () => {
    const { io, backend } = makeBackend({
      desktopNotify: 'osc9',
      notifyEnv: {},
      notifyTriggers: ['turn-aborted', 'turn-failed', 'approval-waiting'],
    });
    blur(io);
    io.frames.length = 0;
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(notifyFrames(io)).toEqual([]); // 白名单不含 turn-completed——零账零帧
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;本轮已中止\x07']); // 白名单含 turn-aborted——照发
  });

  it('档位-事件映射：turn-failed 档辖 retry_wait_end 全 outcome 形；turn-aborted 档不辖真失败终态', () => {
    // 白名单只开 turn-aborted：真失败终态（retry_wait_end exhausted）在 turn-failed
    // 档辖下——关 turn-failed 即零帧（「中止」词跨两档的映射锁）
    const onlyAbort = makeBackend({ desktopNotify: 'osc9', notifyEnv: {}, notifyTriggers: ['turn-aborted'] });
    blur(onlyAbort.io);
    emit(onlyAbort.backend, { type: 'agent_end', status: 'failed', errorMessage: 'x' });
    emit(onlyAbort.backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(notifyFrames(onlyAbort.io)).toEqual([]); // turn-failed 关——真失败零帧
    // 白名单只开 turn-failed：failed+exhausted 照发（含 aborted outcome 形同辖）
    const onlyFail = makeBackend({ desktopNotify: 'osc9', notifyEnv: {}, notifyTriggers: ['turn-failed'] });
    blur(onlyFail.io);
    emit(onlyFail.backend, { type: 'agent_end', status: 'failed', errorMessage: '某因' });
    emit(onlyFail.backend, { type: 'retry_wait_end', outcome: 'aborted' }); // 非 resumed 全形皆真失败终态
    expect(notifyFrames(onlyFail.io)).toEqual(['\x1b]9;本轮失败：某因\x07']);
  });

  it('空数组 = 显式全静默（合法形——与缺席〔= 全集〕两形分立）；审批档关 → askApproval 零帧', () => {
    const { io, backend } = makeBackend({ desktopNotify: 'osc9', notifyEnv: {}, notifyTriggers: [] });
    blur(io);
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    emit(backend, { type: 'agent_end', status: 'aborted' });
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: 'x' });
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    void backend.askApproval('s1', { summary: '写文件' }); // Promise 悬置不 await——档位判断在入口，不依赖应答
    expect(notifyFrames(io)).toEqual([]); // 空集全滤——四档全零帧
  });

  it('载波关先于档位：desktopNotify off + 白名单含档 → 仍零帧（两维分立——载波门短路优先）', () => {
    const { io, backend } = makeBackend({
      desktopNotify: 'off',
      notifyEnv: { TERM_PROGRAM: 'ghostty' },
      notifyTriggers: ['turn-completed'],
    });
    blur(io);
    io.frames.length = 0;
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(notifyFrames(io)).toEqual([]); // notifyConf null 先 return——档位判断不到达
  });

  it('审批档开：子集含 approval-waiting → askApproval 同步直出「等待审批」帧', () => {
    const { io, backend } = makeBackend({
      desktopNotify: 'osc9',
      notifyEnv: {},
      notifyTriggers: ['approval-waiting'],
    });
    blur(io);
    io.frames.length = 0;
    void backend.askApproval('s1', { summary: '删文件' });
    expect(notifyFrames(io)).toEqual(['\x1b]9;等待审批：删文件\x07']); // makeBackend 无钟——scheduleFn 缺席同步直出
    backend.stop(); // 悬置 ask 收口
  });

  it('重复 end 不穿底（clamp ≥ 0——净计数不越零，再 start 即忙）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' }, true);
    emit(backend, { type: 'agent_end', status: 'completed' }, true);
    emit(backend, { type: 'agent_end', status: 'completed' }, true); // 重复 end ×2
    io.bytes = '';
    emit(backend, { type: 'agent_start' }, true); // clamp 下 0→1 即忙（无 clamp 则 -1 不忙）
    expect(io.bytes).toContain(PROGRESS_ACTIVE);
  });

  it('onRepaint：title 点缀会话短 id（基线 · 短id）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    backend.onRepaint(SESSION, [], null);
    expect(io.bytes).toContain(oscTitle('berry-agent · sess-aaa'));
  });

  it('stop：复原两写点（title 复原基线 + 进度清零）', () => {
    const { io, backend } = makeBackend({ version: '0.9.0' });
    emit(backend, { type: 'agent_start' }, true); // 忙态在飞
    backend.onRepaint(SESSION, [], null); // title 已点缀短 id
    io.bytes = '';
    backend.stop();
    expect(io.bytes).toContain(oscTitle('berry-agent 0.9.0')); // 写点一：title 复原基线
    expect(io.bytes).toContain(PROGRESS_CLEAR); // 写点二：进度清零
  });

  it('忙态保活：注入调度下 1000ms 周期重发 + stop 停针后零重发', () => {
    const rig = makeInteractive();
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    rig.pump();
    const activeCount = (): number => rig.io.frames.filter((f) => f === PROGRESS_ACTIVE).length;
    const before = activeCount(); // 首写在账（frames 累积不随 bytes 重置清零）
    expect(before).toBe(1);
    rig.clock.advance(3000); // 三个保活窗——恰三次重发（单链不叠针）
    expect(activeCount() - before).toBe(3);
    rig.backend.stop(); // 复原两写点 + 保活停针（cancelTimer 名册语义）
    rig.io.bytes = '';
    rig.clock.advance(3000); // 停针后零重发
    expect(rig.io.bytes).toBe('');
    expect(activeCount() - before).toBe(3); // 停针封账——无新 ACTIVE
  });
});

/* ================= 主屏挂起面（批 10f-4——AltScreenPrimary 交出面） ================= */

/** 主屏形出 / 进屏模式串（tui-backend 单源常量的字节真源——对称反序互证锚） */
const MAIN_LEAVE = '\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?2026l\x1b[?25h';
const MAIN_ENTER = '\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c';
/** 副屏 Engine 进出屏字节（集成测试序锚） */
const ALT_ENTER = '\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1004h\x1b[>5u\x1b[?u\x1b[c\x1b[?1002h\x1b[?1006h'; // 鼠标准入尾随（mu-2）+ 焦点应答位（notify-osc9）+ 推栈 >5u（52 轮件 C）
const ALT_LEAVE = '\x1b[?1006l\x1b[?1002l\x1b[<u\x1b[?1004l\x1b[?2004l\x1b[?25h\x1b[?1049l'; // 鼠标关停前置（对称反序）+ 焦点位对称收口

/** 副屏内容替身（集成测试——写文 + 事件终局吞掉） */
function altLayer(text: string): OverlayContent {
  return {
    measure: () => 1,
    render: (buffer, region) => {
      buffer.writeText(region.row, region.col, text);
    },
    handleEvent: () => true,
  };
}

describe('TuiBackend 主屏挂起面（suspendMain / resumeMain——批 10f-4）', () => {
  it('suspendMain 编舞：出屏串 + 停流 + 换防恒 raw + 卸输入监听 + lifecycle 迁移', () => {
    const { io, backend } = makeBackend();
    expect(backend.lifecycle).toBe('running');
    io.reset();
    backend.suspendMain();
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 出屏模式串（与 start 进屏对称反序）
    expect(io.pauseCount).toBe(1); // 停流（共享 io 换防——副屏随后 start 放流）
    // 换防恒 raw（2026-09-20 DA1 回显泄漏批）：不复先验——副屏同 tick 接管，
    // 关 raw 只开内核 ECHO 窗（挂起瞬间在途应答/连击被 ECHOCTL 回显上屏）；
    // 「raw 复先验」射程 = 交终端给子进程的挂起形（07 篇交出面条款换防例外注）
    expect(io.raw).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    io.reset();
    io.emitInput('x'); // 输入已卸订——编辑器不经手（无 echo 字节）
    expect(io.bytes).toBe('');
  });

  it('进屏 raw 先行：start / resumeMain 进屏串（含探测）写出前 raw 已设——应答永不落 ECHO 窗', () => {
    const { io, backend } = makeBackend();
    // start 段：ENTER_MAIN（含 DA1 探测）与 OSC 11 查询都在 raw 之后写出
    expect(io.ops.indexOf('raw:true')).toBeGreaterThanOrEqual(0);
    expect(io.ops.indexOf('raw:true')).toBeLessThan(io.ops.indexOf('write'));
    backend.suspendMain();
    io.reset();
    backend.resumeMain();
    // resumeMain 段同律（ENTER_MAIN 重发 + OSC 11 重查——应答竞速同受庇护）
    expect(io.ops.indexOf('raw:true')).toBeGreaterThanOrEqual(0);
    expect(io.ops.indexOf('raw:true')).toBeLessThan(io.ops.indexOf('write'));
  });

  it('挂起期零写出（同步直出档）：durable 事件 / notify / setStatus / resize 全 no-op', () => {
    const { io, backend } = makeBackend();
    backend.suspendMain();
    io.reset();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '停屏期正文', timestamp: 1 } }); // durable 事件
    backend.notify('停屏期通知'); // 瞬时行路
    backend.setStatus(SESSION, '停屏期状态'); // 固定区脏位路
    io.emitResize(); // resize 编舞路
    expect(io.bytes).toBe(''); // 渲染请求安全 no-op——停屏期零写出（07 件 8 条款）
  });

  it('挂起期零写出（注入调度档）：帧合并 / tick 定时器全收——推进时钟零写出', () => {
    const rig = makeInteractive();
    rig.backend.suspendMain();
    rig.io.bytes = '';
    emit(rig.backend, { type: 'message_end', message: { role: 'user', content: '停屏期', timestamp: 1 } });
    rig.clock.advance(5000); // tick 窗 ×50——定时器已收，零帧零写出
    expect(rig.io.bytes).toBe('');
  });

  it('挂起期件 7 外显照常（批内裁：终端级不停）——忙态 OSC 写出而摘要行入缓冲不写出', () => {
    const { io, backend } = makeBackend();
    backend.suspendMain();
    io.reset();
    emit(backend, { type: 'agent_start' }, false); // 非聚焦：trackProgress 忙迁移 + 件 9 摘要行
    expect(io.bytes).toContain(PROGRESS_ACTIVE); // OSC 9;4 外显照常（终端级非主屏 cell 内容）
    expect(io.bytes).not.toContain('⧗'); // 摘要行入缓冲不写出（cell 零写出）
    expect(io.bytes).not.toContain('后台工作中');
  });

  it('resumeMain：全帧重画不走（通道）repaint + 瞬时行缓冲补吐（补显射界含停屏期瞬时行）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '停屏前正文', timestamp: 1 } });
    backend.suspendMain();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '停屏期正文', timestamp: 2 } }); // durable 停屏期归账
    backend.notify('停屏期通知'); // 瞬时行入缓冲（件 9 摘要行通道已退役——V-1 笔2）
    io.reset();
    backend.resumeMain();
    expect(io.frames[0]).toBe(MAIN_ENTER); // 进屏模式串（复起起手）
    expect(io.bytes).toContain('\x1b[2J\x1b[H'); // 清屏——全帧重画（主屏既有权威全量重建路）
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0m停屏前正文'); // 行集全量重写（前缀段分立——不带正文）
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0m停屏期正文'); // 停屏期 durable 事件在场（树已含停屏期全部事件）
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m停屏期通知'); // 瞬时行补吐（不走 repaint 的行为锁——投影不含瞬时行）
    expect(io.bytes).not.toContain('✓ sess-aaa'); // 件 9 摘要行通道退役（V-1 笔2）——非聚焦 agent_end 零补吐
    expect(io.bytes.indexOf('\x1b[1;2m› \x1b[0m停屏期正文')).toBeLessThan(
      io.bytes.indexOf('\x1b[2m• \x1b[0m停屏期通知'),
    ); // 补吐序：全帧在前、瞬时行在后
    // 复起回常态：后续事件恢复直写
    io.bytes = '';
    emit(backend, { type: 'message_end', message: { role: 'user', content: '复起后正文', timestamp: 3 } });
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0m复起后正文');
  });

  it('挂起前已入队未落帧的瞬时行不丢（注入调度档：帧合并窗内挂起——suspendMain 转账 pendingOps）', () => {
    const rig = makeInteractive();
    // 生产竞窗复现：注入调度档下 notify 入 pendingOps + 排帧（fps 帽 60 合并窗
    // ~16.7ms），suspendMain 抢在帧回调前（/history 命令链毫秒级 macrotask 后
    // 即挂起）——不泵帧直接挂起即捕获该窗
    rig.backend.notify('挂起前通知');
    rig.backend.suspendMain();
    rig.io.reset(); // 挂起编舞字节不计入
    rig.clock.advance(100); // 在飞帧已被 cancelTimer('frame') 收口——挂起期零写出
    expect(rig.io.bytes).toBe('');
    rig.backend.notify('停屏期通知'); // 停屏期瞬时行入 suspendedTransients（既有缓冲路）
    rig.backend.resumeMain();
    // 修前红锚：挂起前通知永久丢失——pendingOps 被 resumeMain 无条件清空，
    // 该行既不入 scrollback（screen.appendTransient 才入）也不入 suspendedTransients
    expect(rig.io.bytes).toContain('\x1b[2m• \x1b[0m挂起前通知');
    expect(rig.io.bytes).toContain('\x1b[2m• \x1b[0m停屏期通知');
    // 到达序保持：挂起前行先于停屏期行（转账序 = 入队序）
    expect(rig.io.bytes.indexOf('\x1b[2m• \x1b[0m挂起前通知')).toBeLessThan(
      rig.io.bytes.indexOf('\x1b[2m• \x1b[0m停屏期通知'),
    );
  });

  it('挂起位 onRepaint 不二次转账（suspendMain 转账后清队——复起补吐不双显）', () => {
    const rig = makeInteractive();
    // 竞窗形：挂起前通知已入 pendingOps 未落帧 → suspendMain 转账（载体须清）
    // → 挂起期 onRepaint 权威清点。修前：suspendMain 转账不清 pendingOps，挂起
    // 位 onRepaint 的 collectPendingTransients 把同一 transient op 再收一遍推入
    // suspendedTransients——复起补吐同一行写出两遍（双显）
    rig.backend.notify('挂起窗通知');
    expect(rig.io.bytes).toBe(''); // 前置自证：合并窗持有未落帧
    rig.backend.suspendMain(); // 转账 #1（修前 pendingOps 未清——瞬时 op 仍在队）
    rig.backend.onRepaint('s2', [], null); // 挂起位权威清点（修前在此二次转账）
    rig.io.reset(); // 挂起编舞 + onRepaint 的 OSC title 字节不计入
    rig.backend.resumeMain();
    rig.pump();
    // 修前红锚：实得 2（同一行补吐两遍）；修后期望恰一次
    expect(rig.io.bytes.split('挂起窗通知').length - 1).toBe(1);
  });

  it('复起先排空槽期缓冲——停屏前缓冲的 slotTransients 到达序在前（修前：延迟落地且序倒置）', () => {
    const rig = makeInteractive();
    // 流式槽在场：起流后泵帧（末块 streaming 确立）
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式正文') });
    rig.pump();
    rig.backend.notify('槽期旧通知'); // 末块 streaming → 入队时刻（appendTransientLines）缓冲进 slotTransients（破槽形防御让位）
    rig.pump();
    expect(rig.io.bytes).not.toContain('槽期旧通知'); // 前置自证：确入槽期缓冲未直写
    rig.backend.suspendMain();
    // 停屏期关槽：定稿 message_end（末块非 streaming）+ 停屏期瞬时行入缓冲
    emit(rig.backend, { type: 'message_end', message: assistantMsg('定稿正文') });
    rig.backend.notify('停屏期通知');
    rig.backend.resumeMain();
    // 修前红锚：resume 只补吐 suspendedTransients——槽期旧通知滞留 slotTransients
    //（延迟到复起后下一次 flush 才落地且排在新行之后＝到达序倒置；会话静默期持续不可见）
    expect(rig.io.bytes).toContain('\x1b[2m• \x1b[0m槽期旧通知');
    expect(rig.io.bytes).toContain('\x1b[2m• \x1b[0m停屏期通知');
    // 到达序：挂起前缓冲的旧行在前、停屏期新行在后
    expect(rig.io.bytes.indexOf('\x1b[2m• \x1b[0m槽期旧通知')).toBeLessThan(
      rig.io.bytes.indexOf('\x1b[2m• \x1b[0m停屏期通知'),
    );
  });

  it('lifecycle 全程迁移 + 挂起 / 复起幂等', () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io);
    expect(backend.lifecycle).toBe('idle');
    backend.start();
    expect(backend.lifecycle).toBe('running');
    backend.suspendMain();
    backend.suspendMain(); // 幂等——二次 no-op（不重复写出屏串）
    expect(backend.lifecycle).toBe('suspended');
    backend.resumeMain();
    backend.resumeMain(); // 幂等——二次 no-op
    expect(backend.lifecycle).toBe('running');
    backend.stop();
    expect(backend.lifecycle).toBe('disposed');
  });

  it('AltScreenHost 集成：TuiBackend 作 primary——进出副屏端到端编舞 + 停屏期零写出 + 复起补显', () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      fpsCap: 1e6,
      sessionId: 's1',
    });
    backend.start();
    io.reset(); // start 编舞字节不计入
    const host = new AltScreenHost(backend, io, {
      engineOptions: { now: clock.now, schedule: clock.schedule, cancelSchedule: clock.cancel },
    });
    const handle = host.open(altLayer('alt-frame'));
    expect(handle).not.toBeNull();
    expect(backend.lifecycle).toBe('suspended');
    clock.advance(0); // 副屏首帧落地
    // 进序：主屏出屏串（suspendMain）→ 副屏 1049 进（alt Engine start）
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.frames[2]).toContain('alt-frame');
    // 停屏期主屏零写出（瞬时行入缓冲）
    io.reset();
    backend.notify('停屏期通知');
    clock.advance(100);
    expect(io.bytes).toBe('');
    handle!.close();
    // 出序：副屏出（dispose）→ 主屏进屏串 + 全帧重画 + 瞬时行补吐（resumeMain 同步直出）
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(io.bytes).toContain('\x1b[2m• \x1b[0m停屏期通知');
    expect(backend.lifecycle).toBe('running');
    expect(host.isOpen).toBe(false);
  });
});

/* ================= /history 副屏装配面（批 10f-4 特性腿——件 8） ================= */

describe('TuiBackend /history 副屏装配（openHistory / collapseAltScreen——件 8 特性腿）', () => {
  /** 同步直出档装配（无注入调度——副屏 Engine 同步包装：首帧确定、lone-ESC 即决） */
  function historyRig(options: Partial<TuiBackendOptions> = {}) {
    const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
      onQuit: () => {
        calls.quit += 1;
      },
      ...options,
    });
    io.reset(); // start 编舞字节不计入
    return { io, backend, calls };
  }

  it('openHistory 编舞：主屏出屏 → 副屏 1049 进 → 回看器首帧（同一渲染管线正文在场）', () => {
    const { io, backend } = historyRig();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 进序：主屏挂起出屏串在前
    expect(io.frames[1]).toBe(ALT_ENTER); // 副屏 Engine 进屏
    // 回看器头行：档名前缀 + 会话短 id（id 携会话区分色 SGR——两段分立断言）
    expect(io.bytes).toContain('↩ 历史回看 · ');
    expect(io.bytes).toContain('sess-aaa');
    expect(io.bytes).toContain('\x1b[1;2m› \x1b[0m回看正文'); // durable 正文经同一渲染管线（零第二渲染器）
  });

  it('q 退出：io 字节流端到端——副屏出 + 主屏复起（全帧重画不走 repaint）', () => {
    const { io, backend } = historyRig();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    io.reset();
    io.emitInput('q'); // kitty 轨纯键打字走 text 事件 → 让位判据（无搜索框）→ 退出
    expect(io.frames[0]).toBe(ALT_LEAVE); // 出序：副屏 dispose 在前
    expect(io.frames[1]).toBe(MAIN_ENTER); // 主屏复起进屏串
    expect(io.bytes).toContain('\x1b[2J\x1b[H'); // 全帧重画（清屏 + 光标归位）
    // 主屏行集不含副屏正文——回看内容不渗主屏（两屏行集分立的结构性证据）
    expect(io.bytes).not.toContain('回看正文');
    expect(backend.lifecycle).toBe('running');
  });

  it('collapseAltScreen（ask 收副屏路）：出副屏 + 复起；幂等二次 no-op', () => {
    const { io, backend } = historyRig();
    backend.openHistory(SESSION, []);
    io.reset();
    backend.collapseAltScreen();
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    io.reset();
    backend.collapseAltScreen(); // 幂等——无副屏 no-op
    expect(io.bytes).toBe('');
  });

  it('副屏键面 Ctrl+C：收屏回主屏、不打断在飞 run（R183 / R157 只读 viewer 族翻档）', () => {
    const { io, backend, calls } = historyRig();
    backend.openHistory(SESSION, []);
    io.reset();
    io.emitInput('\x03'); // ctrl+c
    expect(calls.interrupted).toEqual([]); // 不打断在飞 run（打断归主屏 ctrl+c）
    expect(backend.lifecycle).toBe('running'); // 收屏回主屏
  });

  it('副屏键面 Ctrl+D：半页下不收屏不退进程（R157 只读 viewer 族定值）', () => {
    const { io, backend, calls } = historyRig();
    backend.openHistory(SESSION, []);
    io.reset();
    io.emitInput('\x04'); // ctrl+d——半页下（不再先收副屏再退出）
    expect(calls.quit).toBe(0);
    expect(backend.lifecycle).toBe('suspended');
  });

  it('已在副屏再 openHistory no-op（无嵌套备屏）；主屏未启 open 被拒保持无副屏', () => {
    const { io, backend } = historyRig();
    backend.openHistory(SESSION, []);
    const frames = io.frames.length;
    backend.openHistory(SESSION, []); // 已在副屏——no-op
    expect(io.frames.length).toBe(frames);
    io.reset();
    // 未启后端：idle 态 open 被拒（AltScreenHost 拒绝位——句柄 null 如实保持）
    const io2 = new MemoryTerminalIO(COLS, ROWS);
    const backend2 = new TuiBackend(io2);
    backend2.openHistory(SESSION, []);
    expect(backend2.lifecycle).toBe('idle');
    expect(io2.bytes).toBe('');
  });

  it('分页装配（挖掘 52 轮件 A）：seq 投影 → 尾窗切装 + more 占位 + 到顶续页 prepend 更早就位', async () => {
    // 修前红锚：修前 openHistory 全量单发——earliest-0 与首窗同帧在场、零占位行
    const { io, backend } = historyRig();
    const messages = Array.from({ length: 205 }, (_, i) => ({
      role: 'user' as const,
      content: i < 5 ? `earliest-${i}` : i >= 200 ? `latest-${i}` : `mid-${i}`,
      timestamp: 1,
      seq: i,
    }));
    backend.openHistory(SESSION, messages);
    expect(backend.lifecycle).toBe('suspended');
    // 尾窗切装（200 帽 + 轮次边界）：末位在场、首窗外最早消息缺席
    expect(io.bytes).toContain('latest-204');
    expect(io.bytes).not.toContain('earliest-0');
    // more 占位（游标非空——头行下固定行）
    expect(io.bytes).toContain('上滚加载更早');
    // 到顶触发（Home 含在到顶判据）→ 续页 prepend（微任务回执 + requestRepaint 请帧）
    io.emitInput('\x1b[H'); // home（CSI H）
    for (let i = 0; i < 4; i++) await Promise.resolve(); // 微任务排空——prepend 落位
    io.emitInput('\x1b[H'); // 再 home——prepend 锚定在旧内容区，回顶见更早页
    expect(io.bytes).toContain('earliest-0'); // 更早页上方就位（快照同源复切）
    expect(io.bytes).toContain('已到最早'); // done 占位（游标到 null）
  });

  it('免 seq 形兼容锁：旧装配直呼 openHistory 全量单发——零分页零占位', () => {
    const { io, backend } = historyRig();
    const messages = Array.from({ length: 205 }, (_, i) => ({
      role: 'user' as const,
      content: `compat-${i}`,
      timestamp: 1,
    }));
    backend.openHistory(SESSION, messages);
    expect(io.bytes).not.toContain('上滚加载更早'); // 零占位（分页未激活）
    // 全量单发：全量行集经搜索可达证（分页形首窗只有尾窗域——此形全域 1 匹配）
    io.emitInput('\x06'); // ctrl+f 开搜索（legacy 0x06 归一）
    for (const ch of 'compat-0') io.emitInput(ch);
    // 渲染强制（副屏 Engine 输入后不自动重画——resize 触发 forceFull，搜索测试同律）
    io.rows = 12;
    io.emitResize();
    expect(io.bytes).toContain('1/1');
  });

  it('stop 防御位：在场副屏先收再退（副屏 Engine 不残活）', () => {
    const { io, backend } = historyRig();
    backend.openHistory(SESSION, []);
    io.reset();
    backend.stop();
    expect(io.frames[0]).toBe(ALT_LEAVE); // 防御收副屏在前
    // 复起编舞退役（挖掘 27 轮 [8]）：stop 先置停再收副屏——resumeMain 守卫
    // skip，终退路零 ENTER_MAIN 探测/零清屏重画闪帧（旧锁 MAIN_ENTER/
    // MAIN_LEAVE 断言随编舞退役——挂起期主屏模式串已在 suspendMain 收口）
    expect(io.bytes).not.toContain('\x1b[c'); // DA1 探测零发出（复起编舞零跑）
    expect(io.bytes).toContain('\x1b[r'); // DECSTBM 终退复位照写（[7] 三边齐）
    expect(backend.lifecycle).toBe('disposed');
  });

  it('注入调度档：假钟直通副屏 Engine（帧随窗落地——保活 / 帧帽同源注入）', () => {
    const rig = makeInteractive();
    rig.pump(); // 主屏就绪帧落地（起账基线）
    rig.io.reset();
    rig.backend.openHistory('s1', [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    rig.pump(); // 副屏首帧随窗落地
    expect(rig.io.frames[0]).toBe(MAIN_LEAVE);
    expect(rig.io.frames[1]).toBe(ALT_ENTER);
    expect(rig.io.bytes).toContain('↩ 历史回看 · ');
    expect(rig.io.bytes).toContain('\x1b[1;2m› \x1b[0m回看正文');
    rig.io.reset();
    rig.io.emitInput('q');
    rig.pump();
    expect(rig.io.frames[0]).toBe(ALT_LEAVE);
    expect(rig.backend.lifecycle).toBe('running');
  });

  it('搜索行同册注入（批 10k 遗漏修装配位证）：editor.new-line 用户覆盖对 /history 搜索框生效', () => {
    // 装配缝：openHistory 经 options.keymap 把 backend 会话册注入搜索行守卫与
    // 子编辑器——用户覆盖不因进副屏失联。行为锚（挖掘 27 轮 [5] 锚迁移）：
    // queue-followup 覆盖键被守卫册驱动同义归并跳匹配（计数随跳进）；注入
    // 缺席时 alt+j 非编辑键零动作、计数不动。原锚（new-line 覆盖键插 \n 致
    // 0/0）在 [5] 定谳后是污染非特性——单行框换行键一律吞，锚随迁
    const { io, backend } = historyRig({ keybindings: { 'editor.queue-followup': 'alt+j' } });
    backend.openHistory(SESSION, [
      { role: 'user', content: 'needle 其一', timestamp: 1 },
      { role: 'user', content: 'needle 其二', timestamp: 2 },
    ]);
    io.reset();
    io.emitInput('\x06'); // ctrl+f 开搜索（legacy 0x06 归一）
    io.emitInput('needle'); // 键入查询——恰 2 匹配
    // 渲染强制：副屏 Engine 输入后不自动重画、resize 等几何守卫直退——改几何
    // 后 emitResize 触发 forceFull 全帧（同步直出档即时落账）
    io.rows = 12;
    io.emitResize();
    expect(io.bytes).toContain('1/2');
    io.reset();
    io.emitInput('\x1bj'); // alt+j = 用户覆盖的 editor.queue-followup 提交键
    io.rows = 14;
    io.emitResize();
    expect(io.bytes).toContain('2/2'); // 册驱动确认同义跳下一（覆盖生效的行为证据）
  });
});

/* ---------------- /history 鼠标面 e2e（mu-2——选区复制 OSC 52 + X10 降级装配接线证） ---------------- */

describe('TuiBackend /history 鼠标面 e2e（mu-2）', () => {
  /** SGR 报文便捷铸造（1 基坐标直书——与终端报文同形） */
  const sgr = (cb: number, col: number, row: number, final: 'M' | 'm' = 'M'): string =>
    `\x1b[<${cb};${col};${row}${final}`;

  /** 局部 rig（同 historyRig 形——同步直出档：开屏首帧确定） */
  function histRig() {
    const { io, backend } = makeBackend({ sessionId: SESSION });
    io.reset(); // start 编舞字节不计入
    return { io, backend };
  }

  it('拖选三连 → io 字节含 OSC 52;c;base64（onCopy → buildOsc52Copy 装配接线）', () => {
    const { io, backend } = histRig();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]); // 副屏首帧同步落地
    io.reset(); // 进屏 / 首帧字节不计入——聚焦复制写出
    // 屏行 3（0 基）= 正文行 '\x1b[1;2m› \x1b[0m回看正文'（R-1 块前垫 + user 三明治
    // 前置空行后正文居中）：CJK 双宽——列 2 = 回首、列 6 = 正首
    io.emitInput(sgr(0, 3, 4)); // 左键 press（1 基 col 3/row 4 → 0 基 2/3）
    io.emitInput(sgr(32, 7, 4)); // 按住拖动（motion）
    io.emitInput(sgr(0, 7, 4, 'm')); // 释放——触发复制
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('回看', 'utf8').toString('base64')}\x07`);
  });

  it('X10 首达降级：io 字节含 DECRST 1006/1002（AltScreenHost 接线——回终端原生选区）', () => {
    const { io, backend } = histRig();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    io.reset();
    io.emitInput('\x1b[M !"'); // X10 形（开了 1006 的会话里到达 ⟺ 终端无 SGR 能力）
    expect(io.bytes).toContain('\x1b[?1006l\x1b[?1002l');
  });
});

/* ---------------- /memory 鼠标面 e2e（挂账解挂批①——选区复制 OSC 52 装配接线证） ---------------- */

describe('TuiBackend /memory 鼠标面 e2e（挂账解挂批①）', () => {
  /** SGR 报文便捷铸造（1 基坐标直书——与 /history 鼠标面同形） */
  const sgr = (cb: number, col: number, row: number, final: 'M' | 'm' = 'M'): string =>
    `\x1b[<${cb};${col};${row}${final}`;

  it('拖选三连 → io 字节含 OSC 52;c;base64（onCopy → buildOsc52Copy 装配——与 /history 同柄单源）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION });
    io.reset(); // start 编舞字节不计入
    // 单活体条目材料（条目行 = 0 基屏行 4：头行 0 + 健康投影两行 + 分区头 3）
    const rows = [
      {
        id: 'maaaaaaa',
        ownerKey: 'global',
        kind: 'pref',
        summary: '摘要甲',
        content: '',
        status: 'active' as const,
        supersededBy: null,
        updatedAt: 0,
        frozen: false,
        validFrom: null,
      },
    ];
    backend.setMemoryScreen({
      ownerKeys: ['global'],
      dao: {
        listVisibleForManagement: () => rows,
        listForExport: () => rows,
        overview: () => ({ health: { active: 1, dismissed: 0, expired: 0, frozen: 0, total: 1 } }),
        forget: () => rows[0]!,
        restore: () => rows[0]!,
        freeze: () => rows[0]!,
        unfreeze: () => rows[0]!,
      },
      sanitize: () => ({ blocked: false, patterns: [], quoted: false }),
      exportCommand: () => Promise.resolve('已导出'),
    });
    backend.openMemory();
    io.reset(); // 进屏 / 首帧字节不计入——聚焦复制写出
    // 条目行 `  [m:maaaaaaa] [pref] 摘要甲 ...`（含 2 列光标沟槽——甲-4）：列
    // 15-20 = `[pref]`（纯 ASCII 段——显示列即 UTF-16 下标，宽度算术不介入）
    io.emitInput(sgr(0, 16, 5)); // 左键 press（1 基 col 16/row 5 → 0 基 15/4）
    io.emitInput(sgr(32, 22, 5)); // 按住拖动（motion → 0 基 col 21）
    io.emitInput(sgr(0, 22, 5, 'm')); // 释放——触发复制
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('[pref]', 'utf8').toString('base64')}\x07`);
  });
});

/* ================= /memory 副屏装配面（mm 批——06 §7 /memory 轻管理面） ================= */

describe('TuiBackend /memory 副屏装配（setMemoryScreen / openMemory——mm 批）', () => {
  /** 最小数据材料（构造期三源取数可用的假 DAO——动词零参形窄化合法） */
  function memoryDeps(): MemoryViewerDataDeps {
    const rows = [
      {
        id: 'maaaaaaa',
        ownerKey: 'global',
        kind: 'pref',
        summary: '摘要甲',
        content: '',
        status: 'active' as const,
        supersededBy: null,
        updatedAt: 0,
        frozen: false,
        validFrom: null,
      },
    ];
    return {
      ownerKeys: ['global'],
      dao: {
        listVisibleForManagement: () => rows,
        listForExport: () => rows,
        overview: () => ({ health: { active: 1, dismissed: 0, expired: 0, frozen: 0, total: 1 } }),
        forget: () => rows[0]!,
        restore: () => rows[0]!,
        freeze: () => rows[0]!,
        unfreeze: () => rows[0]!,
      },
      sanitize: () => ({ blocked: false, patterns: [], quoted: false }),
      exportCommand: () => Promise.resolve('已导出'),
    };
  }

  /** 同步直出档装配（historyRig 同形） */
  function memoryRig(options: Partial<TuiBackendOptions> = {}) {
    const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
      onQuit: () => {
        calls.quit += 1;
      },
      ...options,
    });
    io.reset(); // start 编舞字节不计入
    return { io, backend, calls };
  }

  it('openMemory 编舞：材料注入后真开——主屏出屏 → 副屏进 → 管理面首帧（三分区在场）', () => {
    const { io, backend } = memoryRig();
    backend.setMemoryScreen(memoryDeps());
    expect(backend.openMemory()).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 进序：主屏挂起出屏串在前
    expect(io.frames[1]).toBe(ALT_ENTER); // 副屏 Engine 进屏
    expect(io.bytes).toContain('◉ 记忆管理 · global'); // 头行 owner 短显（panel-chrome 图标收敛批：❄→◉）
    expect(io.bytes).toContain('── 生效中（1）'); // 三分区首帧
  });

  it('材料缺席（件未装载形）/ null 撤材料：openMemory 返 false 不进副屏', () => {
    const { io, backend } = memoryRig();
    expect(backend.openMemory()).toBe(false); // 未注入材料
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).toBe('');
    backend.setMemoryScreen(memoryDeps());
    backend.setMemoryScreen(null); // 撤材料（件卸载形）
    expect(backend.openMemory()).toBe(false);
    expect(io.bytes).toBe('');
  });

  it('副屏互斥：openHistory 在场 openMemory 返 false；收副屏后可开（单值备屏律）', () => {
    const { io, backend } = memoryRig();
    backend.setMemoryScreen(memoryDeps());
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    io.reset();
    expect(backend.openMemory()).toBe(false); // 已在副屏——无嵌套备屏
    expect(io.bytes).toBe('');
    backend.collapseAltScreen();
    expect(backend.openMemory()).toBe(true); // 收后可开
    expect(io.bytes).toContain('◉ 记忆管理 · global');
  });

  it('副屏键面：Ctrl+C 收屏不打断（R157 只读 viewer 族定值）；q 同样退出复起主屏', () => {
    const { io, backend, calls } = memoryRig();
    backend.setMemoryScreen(memoryDeps());
    backend.openMemory();
    io.reset();
    io.emitInput('\x03'); // ctrl+c——收屏不打断
    expect(calls.interrupted).toEqual([]);
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).not.toContain('记忆管理'); // 两屏行集分立——管理面不渗主屏
  });

  it('导出行同册注入（批 10k 遗漏修装配位证；27 轮 [5] 锚迁移）：queue-followup 用户覆盖对 /memory 导出行生效', () => {
    // 装配缝：setMemoryScreen 经 options.keymap 把 backend 会话册注入导出行守卫
    // 与子编辑器。行为锚（挖掘 27 轮 [5] 锚迁移）：queue-followup 覆盖键被守卫
    // 册驱动同义归并执行导出（argv 落账）；注入缺席时 alt+j 非编辑键零动作
    // （exportArgv 恒空）。原锚（new-line 覆盖键插 \n——argv ['a\\nb'] 保位）
    // 在 [5] 定谳后是污染非特性（LF 落怪名文件）——单行行换行键一律吞，锚随迁
    const exportArgv: string[][] = [];
    const { io, backend } = memoryRig({ keybindings: { 'editor.queue-followup': 'alt+j' } });
    backend.setMemoryScreen({
      ...memoryDeps(),
      exportCommand: (argv) => {
        exportArgv.push([...argv]);
        return Promise.resolve('已导出');
      },
    });
    backend.openMemory();
    io.emitInput('e'); // 开导出参数行（text 轨）
    io.emitInput('--out mem.md');
    io.emitInput('\x1bj'); // alt+j = 用户覆盖的 editor.queue-followup 提交键
    expect(exportArgv).toEqual([['--out', 'mem.md']]); // 册驱动确认同义执行（覆盖生效的行为证据）
  });
});

describe('主题面（批 10g——07 §4.1 R2 三档色域 + OSC 11 自动明暗）', () => {
  it('缺省注入缺席 = dark@16 确定性基线：零探测写出、accent 16 档回退终端缺省前景（R08 Reset——ANSI 6 字节退役）', () => {
    const { io, backend } = makeBackend({
      activityIndicator: 'braille' /* R21：accent 载体取保留的可选转轮（缺省 bullet 无 accent） */,
    });
    expect(io.bytes).not.toContain('\x1b]11;?'); // 无 OSC 11 查询
    expect(io.bytes).not.toContain('\x1b[?2031h'); // 无明暗变化订阅
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    // 16 档 accent 合法缺席——转轮（纯着色形）无色字节上帧：ANSI 6 cyan 不再出现（R-6 翻档后编辑器 › 恒 bold 不携 accent）
    expect(io.bytes).toContain('⠋');
    expect(io.bytes).not.toContain('\x1b[36m');
    expect(io.bytes).not.toContain('\x1b[38;2;99;168;248m'); // 真彩主值亦不越档上帧
  });

  it('真彩档基线：accent 精确色 #63A8F8 上帧（R08——dark 板 truecolor 主值）', () => {
    const { io, backend } = makeBackend({ colorEnv: { COLORTERM: 'truecolor' }, activityIndicator: 'braille' }); // R21：accent 载体取可选转轮
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).toContain('\x1b[38;2;99;168;248m⠋');
  });

  it('auto 档 start：OSC 10 + OSC 11 查询 + 2031 订阅两写点（甲-1 修前红：缺 ]10;?）', () => {
    const { io } = makeBackend({ theme: 'auto' });
    expect(io.bytes).toContain('\x1b]10;?\x07');
    expect(io.bytes).toContain('\x1b]11;?\x07');
    expect(io.bytes).toContain('\x1b[?2031h');
    // 显式档零写出（OSC 10 与 OSC 11 均不发）
    const explicit = makeBackend({ theme: 'dark' });
    expect(explicit.io.bytes).not.toContain('\x1b]10;?');
    expect(explicit.io.bytes).not.toContain('\x1b]11;?');
  });

  it('OSC 10 探测与 shimmer 换装：真彩档 10 码入账重画固定区、同值零重画、10/11 乱序终态一致、畸形忽略、切档双缓存同清（Wave 1b 冷读闸甲-1 修前红）', () => {
    // ① 10 码应答入账且 shimmer 变 → 固定区重画（忙态相位 0：微光 • 与文案带外 fg = base）
    const a = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' }, now: () => 0 });
    emit(a.backend, { type: 'agent_start' });
    // 未收到 OSC 10 前：基色 = 中性常量 (128,128,128)
    expect(a.io.bytes).toContain('\x1b[1;38;2;128;128;128m•');
    a.io.bytes = '';
    // OSC 10 前景应答 (#c8d2dc = 200,210,220) → shimmer.base 变更 → 固定区重画
    a.io.emitInput('\x1b]10;rgb:c8c8/d2d2/dcdc\x07');
    expect(a.io.bytes).toContain('\x1b[1;38;2;200;210;220m•');
    // ② 同值冗余 OSC 10 应答 → 零重画
    a.io.bytes = '';
    a.io.emitInput('\x1b]10;rgb:c8c8/d2d2/dcdc\x07');
    expect(a.io.bytes).toBe('');
    // ③ 畸形与非 10/11 码应答 → 诚实忽略零重画
    a.io.emitInput('\x1b]12;rgb:ffff/ffff/ffff\x07');
    a.io.emitInput('\x1b]10;rgb:zz/0/0\x07');
    expect(a.io.bytes).toBe('');

    // ④ 10 先到 11 后到 vs 11 先到 10 后到：终态一致（同板 + 同 shimmer + 同 selectionBg）
    const first10 = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' }, now: () => 1_000 });
    emit(first10.backend, { type: 'agent_start' });
    first10.io.emitInput('\x1b]10;rgb:c8c8/d2d2/dcdc\x07');
    first10.io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07');
    const theme10Then11 = (first10.backend as unknown as { theme: unknown }).theme;

    const first11 = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' }, now: () => 1_000 });
    emit(first11.backend, { type: 'agent_start' });
    first11.io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07');
    first11.io.emitInput('\x1b]10;rgb:c8c8/d2d2/dcdc\x07');
    const theme11Then10 = (first11.backend as unknown as { theme: unknown }).theme;
    expect(theme10Then11).toEqual(theme11Then10);

    // ⑤ 切档两缓存同清：切显式档清 terminalBg/terminalFg → 切回 auto 重发 10+11 查询
    a.io.bytes = '';
    a.backend.setThemeChoice('dark', null);
    expect((a.backend as unknown as { theme: { shimmer?: unknown } }).theme.shimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: { r: 255, g: 255, b: 255 },
    });
    a.io.bytes = '';
    a.backend.setThemeChoice('auto', null);
    expect(a.io.bytes).toContain('\x1b]10;?\x07');
    expect(a.io.bytes).toContain('\x1b]11;?\x07');
  });

  it('自定义板缺 userMessageBg + OSC 11 应答 → 面板选中行为填充形（Wave 1b 冷读闸甲-2 修前红：旧形混合传值门关致 selectionBg 缺席退反显）', () => {
    const { io, backend } = makeBackend({
      theme: 'custom-no-bg',
      customThemeOverlay: { accent: ansiColor(3) },
      colorEnv: { COLORTERM: 'truecolor' },
    });
    io.emitInput('\x1b]11;rgb:0d11/1117/1723\x07'); // 暗底探测入账
    io.bytes = '';
    expect(
      backend.openThinking(
        [
          { level: 'off', detail: '关闭思考' },
          { level: 'medium', detail: '中强度思考' },
        ],
        'off',
        () => {},
      ),
    ).toBe(true);
    // 选中行以暗底 Blue 200 (#63a8f8 = 99,168,248) 整行填充（非反显回退）
    expect(io.bytes).toContain('\x1b[1;38;2;0;0;46;48;2;99;168;248m');
  });

  it('auto 亮底应答换装：accent 翻 light 精确色 #1C64C8（R08——修前 ANSI 4 / SGR 34）固定区重画', () => {
    const { io, backend } = makeBackend({
      theme: 'auto',
      colorEnv: { COLORTERM: 'truecolor' },
      activityIndicator: 'braille', // R21：accent 载体取可选转轮
    });
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体在屏（换装重画帧可锚）
    io.bytes = '';
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07'); // 白底应答（同步直出——换装即时落帧）
    expect(io.bytes).toContain('\x1b[38;2;28;100;200m'); // light accent #1C64C8（转轮换装重建）
    expect(io.bytes).not.toContain('\x1b[38;2;99;168;248m'); // dark accent 不再上帧
  });

  it('auto 同板应答零重画（2031 冗余应答与噪声不触发无谓帧）', () => {
    const { io } = makeBackend({ theme: 'auto' }); // 构造期先 dark
    io.bytes = '';
    io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 黑底 = 同板
    expect(io.bytes).toBe('');
  });

  it('auto 同板带值变 → 历史带（historyPromptBg）随新值传导（界面美化役批⑦——真彩档后续 user 行携带；R83 改键）', () => {
    // 缺省注入 = 16 档：带恒 undefined——同板应答（含首达）零重画（上一测已锁）。
    // 真彩档三段：探测值首达 = 带从无到有（换装本身屏上无可见增量——固定区 diff 只
    // 走光标字节，故以「后续 user 行写出携带带 SGR」为传导证据）；同值冗余零重画；
    // 同板异值（GitHub dark #0d1117 vs 纯黑——同 dark 板、混合值不同）带随新值重出
    const tc = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' } });
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 同板首达——带从 undefined 铸入
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 同值冗余应答（2031 噪声形）
    expect(tc.io.bytes).toBe(''); // 同板同带零重画
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '帮我看下', timestamp: 1 } });
    // 黑底 dark 历史 user 块带混白 16%（R83 historyPromptBg）：0 + 0.16 × 255 = 40.8 → 41
    // （逐通道四舍五入）——背景带进帧
    expect(tc.io.bytes).toContain('\x1b[48;2;41;41;41m');
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同板异值——带随新值重算
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '再问', timestamp: 2 } });
    // 0x0d11 逐通道 16bit → 8bit 折算 13：13 + 0.16 × 242 = 51.72 → 52——新带字节在场
    expect(tc.io.bytes).toContain('\x1b[48;2;52;52;52m');
  });

  it('自定义板缺带键时历史带随探测底混合并传导到后续 user 行（R83——historyPromptBg 动态形的行为锁）', () => {
    // R83 起 user 块带改取 historyPromptBg：自定义板不带 userMessageBg / historyPromptBg 时
    // 历史带随探测底明暗混合（不受混合传值门统辖）。本测是行为锁（带值随探测变并传导）；
    // 比对腿独立红锚见下一测（256 档形）——真彩档下 shimmer / accent 等腿先触发换装。
    const tc = makeBackend({
      theme: 'custom-y',
      customThemeOverlay: { accent: { r: 120, g: 160, b: 220 } },
      colorEnv: { COLORTERM: 'truecolor' },
    });
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 纯黑首达——暗底混白 16%：round(0.16 × 255) = 41
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '甲问', timestamp: 1 } });
    expect(tc.io.bytes).toContain('\x1b[48;2;41;41;41m'); // 首带传导
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同板异值——16bit→8bit 折算 13：round(13 + 0.16 × 242) = 52
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '乙问', timestamp: 2 } });
    expect(tc.io.bytes).toContain('\x1b[48;2;52;52;52m'); // 新带传导
  });

  it('256 档自定义板缺带键：同明暗换底唯 historyPromptBg 变 → 换装传导新历史带（九键比对 historyPromptBg 腿独立红锚——首轮冷读 F-1）', () => {
    // 256 档（tmux / Terminal.app 缺省）+ 自定义板缺 userMessageBg 与 text（shimmer 缺席、accent /
    // selectionBg 落点不随小步换底变）——两应答间九比对键唯 historyPromptBg 腿承重：删该比对腿则
    // 零换装、陈带吞新值（本轮冷读突变实证：真彩档他腿先触发故测不到，须 256 档形）。
    const tc = makeBackend({
      theme: 'custom-y',
      customThemeOverlay: { accent: { r: 120, g: 160, b: 220 } },
      colorEnv: { TERM: 'xterm-256color' },
    });
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 纯黑首达——暗底混白 16% 的 256 档最近邻 = 235
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '甲问', timestamp: 1 } });
    expect(tc.io.bytes).toContain('\x1b[48;5;235m'); // 首带传导
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同明暗换底——16bit→8bit 折算 13：最近邻 = 236
    emit(tc.backend, { type: 'message_end', message: { role: 'user', content: '乙问', timestamp: 2 } });
    expect(tc.io.bytes).toContain('\x1b[48;5;236m'); // 主红锚：新带传导（删比对腿则陈值 235 在场）
  });

  it('真彩档同板应答 toolCardBg 值变 → 换装传导新卡面带（真彩档行为锁——shimmer.highlight 腿先触发换装，非 toolCardBg 比对锚）', () => {
    // 真彩档行为锁（主题泳道二轮窄审 R2-F1 改注如实——原注「三键比对 toolCardBg 腿
    // 独立锁 / 删比对腿本测转红」失准）：自定义板显式带 userMessageBg 静态值（覆盖
    // 恒胜不随探测变——同时开探测传值门：板列本键即动态键族供血）+ 缺 text（weakRule
    // 无混合基恒 undefined）+ 缺 toolCardBg（动态混合随探测 bg 变）——三键间唯
    // toolCardBg 变；但真彩档 shimmer.highlight 直读真探测底，恒先于本腿触发换装：
    // 单删 toolCardBg 比对腿本测仍绿（二轮窄审突变 L2 实证）。本测只锁「换装后新
    // 卡面带传导」行为；toolCardBg 比对腿的独立红锚见下测（256 档形——shimmer 缺席）。
    const tc = makeBackend({
      theme: 'custom-x',
      customThemeOverlay: { userMessageBg: { r: 40, g: 40, b: 40 } },
      colorEnv: { COLORTERM: 'truecolor' },
    });
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 纯黑首达——toolCardBg 铸入 round(0 + 8%×255) = 20
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 't1', name: 'grep', arguments: {} }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 't1',
        toolName: 'grep',
        content: [{ type: 'text', text: '命中 1 处' }],
        isError: false,
        usage,
        timestamp: 1,
      },
    });
    // grep 属探索族——toolResult 入组窗不即时落卡，agent_end 收口（N=1 逐卡）才上帧
    emit(tc.backend, { type: 'agent_end', status: 'completed' });
    expect(tc.io.bytes).toContain('\x1b[48;2;20;20;20m'); // 首带传导（20,20,20——dark 混白 8%）
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同板异值——16bit→8bit 折算 13：round(13 + 8%×242) = 32
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 't2', name: 'grep', arguments: {} }],
        usage,
        stopReason: 'stop',
        timestamp: 2,
      },
    });
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 't2',
        toolName: 'grep',
        content: [{ type: 'text', text: '命中 2 处' }],
        isError: false,
        usage,
        timestamp: 2,
      },
    });
    emit(tc.backend, { type: 'agent_end', status: 'completed' }); // 探索族同律——收口上帧
    expect(tc.io.bytes).toContain('\x1b[48;2;32;32;32m'); // 新带传导（行为锚——真彩档删比对腿本测不红，比对腿红锚见下测）
    expect(tc.io.bytes).not.toContain('\x1b[48;2;20;20;20m'); // 陈带退场
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同值冗余应答——十动态位全等零重画
    expect(tc.io.bytes).toBe('');
  });

  it('真彩内置 auto 档：OSC 11 先到、后到 OSC 10 恰为 (128,128,128) → 唯 summaryShimmer 从 undefined 变定值仍触发换装（十动态位 summaryShimmer 腿独立红锚）', () => {
    const tc = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' } });
    // OSC 11 先到：contrastBg 定值，shimmer.base 走中性回退 (128,128,128)，summaryShimmer 仍 undefined
    tc.io.emitInput('\x1b]11;rgb:1e1e/1e1e/1e1e\x07');
    const themeRef = tc.backend as unknown as { theme: { summaryShimmer?: unknown; shimmer?: unknown } };
    expect(themeRef.theme.summaryShimmer).toBeUndefined();
    expect(themeRef.theme.shimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: { r: 30, g: 30, b: 30 },
    });
    // OSC 10 后到且恰为 (128,128,128)：其余九动态位全等，唯 summaryShimmer 变定值 → 必须换装
    tc.io.emitInput('\x1b]10;rgb:8080/8080/8080\x07');
    expect(themeRef.theme.summaryShimmer).toEqual({
      base: { r: 128, g: 128, b: 128 },
      highlight: { r: 30, g: 30, b: 30 },
    });
    // 冗余同值 OSC 10 零重画
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]10;rgb:8080/8080/8080\x07');
    expect(tc.io.bytes).toBe('');
  });

  it('256 档自定义板显式 userMessageBg：同明暗换底唯 toolCardBg 变 → 换装传导新卡面带（九键比对 toolCardBg 腿独立红锚——二轮窄审 R2-F1）', () => {
    // 256 档（tmux / Terminal.app 缺省）+ 自定义板显式带 userMessageBg 静态值（开探测
    // 传值门：toolCardBg 动态混合供血；historyPromptBg 退其同位值恒定）+ 缺 text（weakRule
    // 恒 undefined）——纯黑 → 灰 13 两应答间九比对位唯 toolCardBg 承重（最近邻 233 → 234；
    // accent 75 / selectionBg 75 / warning 179 落点不随本步变、shimmer 缺席）。删该比对腿
    // 则零换装、新卡吞陈带（上一测为真彩档：shimmer.highlight 腿先触发换装，测不到本腿
    // ——须 256 档形；旧自定义主题文件 + 256 色终端 + 2031 换底 = 现实形）。断言以工具卡
    // 收口帧卡面带 SGR 传导值为证。
    const tc = makeBackend({
      theme: 'custom-x',
      customThemeOverlay: { userMessageBg: { r: 40, g: 40, b: 40 } },
      colorEnv: { TERM: 'xterm-256color' },
    });
    tc.io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 纯黑首达——暗底混白 8%：round(0.08 × 255) = 20 → 最近邻 233
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 't1', name: 'grep', arguments: {} }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 't1',
        toolName: 'grep',
        content: [{ type: 'text', text: '命中 1 处' }],
        isError: false,
        usage,
        timestamp: 1,
      },
    });
    emit(tc.backend, { type: 'agent_end', status: 'completed' }); // 探索族收口上帧（上一测同律）
    expect(tc.io.bytes).toContain('\x1b[48;5;233m'); // 首带传导
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 同明暗换底——16bit→8bit 折算 13：round(13 + 8% × 242) = 32 → 最近邻 234
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 't2', name: 'grep', arguments: {} }],
        usage,
        stopReason: 'stop',
        timestamp: 2,
      },
    });
    emit(tc.backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 't2',
        toolName: 'grep',
        content: [{ type: 'text', text: '命中 2 处' }],
        isError: false,
        usage,
        timestamp: 2,
      },
    });
    emit(tc.backend, { type: 'agent_end', status: 'completed' });
    expect(tc.io.bytes).toContain('\x1b[48;5;234m'); // 主红锚：新带传导（删比对腿则陈值 233 在场）
    expect(tc.io.bytes).not.toContain('\x1b[48;5;233m'); // 陈带退场
  });

  it('256 档自定义板显式 accent：中灰底小步换底唯 accent 变 → 换装传导新转轮色（九键比对 accent 腿独立红锚——二轮窄审 N-2）', () => {
    // 256 档 accent 走 ensureContrast 对比滤（R82）：中灰 67 → 68 一步（同明暗）达标线
    // 抬升，滤后感知最近邻 111 → 146。该形下混合键族门关恒缺席（板缺 userMessageBg）、
    // historyPromptBg 241 / selectionBg 75 / warning 179 落点不变、shimmer 缺席——九比对位
    // 唯 accent 腿承重（罕见形：256 档细步 1–3 级同明暗换底穷举 57/753 对单承重）。删该
    // 比对腿则零换装、忙态转轮吞陈色（accent 载体取可选转轮——R21）。
    const tc = makeBackend({
      theme: 'custom-y',
      customThemeOverlay: { accent: { r: 120, g: 160, b: 220 } },
      colorEnv: { TERM: 'xterm-256color' },
      activityIndicator: 'braille',
    });
    emit(tc.backend, { type: 'agent_start' }); // 转轮 accent 载体在屏（换装重画帧可锚）
    tc.io.emitInput('\x1b]11;rgb:4343/4343/4343\x07'); // 中灰 67 首达——对比滤后最近邻 111
    expect(tc.io.bytes).toContain('\x1b[38;5;111m⠋');
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:4444/4444/4444\x07'); // 同明暗小步换底——中灰 68：滤后最近邻 146
    expect(tc.io.bytes).toContain('\x1b[38;5;146m⠋'); // 主红锚：换装重画新转轮色（删比对腿则零帧）
    expect(tc.io.bytes).not.toContain('\x1b[38;5;111m'); // 陈色退场
  });

  it('256 档亮灰底小步换底唯 selectionBg 变 → 换装传导新选中填充（九键比对 selectionBg 腿独立红锚——二轮窄审 N-2）', () => {
    // selectionBg 按真探测底明暗取对标填充、对比不足 1.25 换档（甲-2 起不受混合门统辖）：
    // 亮灰 181 → 183 一步（同明暗）首选 Blue 100 对底对比跌破 1.25 且另一档更高 → 换
    // Blue 200（最近邻 153 → 75）。该形下 accent 显式色板位直通恒定、混合键族门关恒缺席、
    // historyPromptBg 249 / warning 52 落点不变、shimmer 缺席——九比对位唯 selectionBg 腿
    // 承重（极罕形：穷举 11/753 对）。删该比对腿则零换装、后开面板吞陈填充。观测位 =
    // 思考档位副屏在选行整行填充（甲-2 同消费位；副屏为构造期捕 theme 的快照件且副屏
    // 期 OSC 回执丢弃——须先收屏再应答、应答后再开屏取新值）。
    const tc = makeBackend({
      theme: 'custom-z',
      customThemeOverlay: { accent: ansiColor(3) },
      colorEnv: { TERM: 'xterm-256color' },
    });
    const entries = [
      { level: 'off', detail: '关闭思考' },
      { level: 'medium', detail: '中强度思考' },
    ];
    tc.io.emitInput('\x1b]11;rgb:b5b5/b5b5/b5b5\x07'); // 亮灰 181 首达（暗→亮换板）——Blue 100 最近邻 153
    expect(tc.backend.openThinking(entries, 'off', () => {})).toBe(true);
    // 在选行填充形 = bold + 可读前景 16 + 底 153（真彩甲-2 测同消费位：1;38;…;48;…）
    expect(tc.io.bytes).toContain('48;5;153m'); // 首填充在场
    tc.io.emitInput('q'); // 收副屏（单值备屏律）
    tc.io.bytes = '';
    tc.io.emitInput('\x1b]11;rgb:b7b7/b7b7/b7b7\x07'); // 同明暗小步换底——亮灰 183：换档 Blue 200 → 75
    tc.io.bytes = '';
    expect(tc.backend.openThinking(entries, 'off', () => {})).toBe(true);
    expect(tc.io.bytes).toContain('48;5;75m'); // 主红锚：新填充传导（删比对腿则陈值 153 在场）
    expect(tc.io.bytes).not.toContain('48;5;153'); // 陈填充退场
  });

  it('256 档自定义板中灰底小步换底唯 warning 变 → 换装（九键比对 warning 腿独立红锚——二轮窄审 N-2）', () => {
    // warning 走 ensureContrast 对比滤（R82）：中灰 70 → 72 两步（同明暗）达标线抬升，滤后
    // 感知最近邻 179 → 180。该形下 accent 显式色板位直通恒定、混合键族门关恒缺席、
    // historyPromptBg 241 / selectionBg 75 落点不变、shimmer 缺席——九比对位唯 warning 腿
    // 承重（罕见形：穷举 30/753 对）。删该比对腿则零换装、theme 陈值。warning 键消费位
    // （notify warn 档）自主题 × 状态合流批起已迁入主屏——帧面锁见「notify warn 档取
    // warning 键三档色域帧」；本锁仍以 theme 观测面为锚（OSC 10 测 shimmer 观测同形）。
    const tc = makeBackend({
      theme: 'custom-z',
      customThemeOverlay: { accent: ansiColor(3) },
      colorEnv: { TERM: 'xterm-256color' },
    });
    const warningOf = (): unknown => (tc.backend as unknown as { theme: { warning?: unknown } }).theme.warning;
    tc.io.emitInput('\x1b]11;rgb:4646/4646/4646\x07'); // 中灰 70 首达——对比滤后最近邻 179
    expect(warningOf()).toBe(179);
    tc.io.emitInput('\x1b]11;rgb:4848/4848/4848\x07'); // 同明暗两步换底——中灰 72：滤后最近邻 180
    expect(warningOf()).toBe(180); // 主红锚：删比对腿则陈值 179
  });

  it('auto 暗底应答迟到照常换装（无钟不设窗——2031 通知语义等价；R08 精确色形）', () => {
    const { io, backend } = makeBackend({
      theme: 'auto',
      colorEnv: { COLORTERM: 'truecolor' },
      activityIndicator: 'braille', // R21：accent 载体取可选转轮
    });
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体在屏
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07'); // 先亮底换装
    io.bytes = '';
    io.emitInput('\x1b]11;rgb:0d11/0d11/0d11\x07'); // 再暗底（GitHub dark #0d1117）——换回
    expect(io.bytes).toContain('\x1b[38;2;99;168;248m');
    expect(io.bytes).not.toContain('\x1b[38;2;28;100;200m');
  });

  it('显式档短路：dark 显式下应答全忽略（防御位——查询本未发）', () => {
    const { io } = makeBackend({ theme: 'dark' });
    io.bytes = '';
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07');
    expect(io.bytes).toBe('');
  });

  it('畸形应答诚实忽略：非 10 / 11 码 / 非 rgb 形不换装', () => {
    const { io } = makeBackend({ theme: 'auto', colorEnv: { COLORTERM: 'truecolor' } });
    io.bytes = '';
    io.emitInput('\x1b]12;rgb:ffff/ffff/ffff\x07'); // 光标色码（OSC 12）——非 10/11 码
    io.emitInput('\x1b]10;rgb:zz/0/0\x07'); // 非 hex
    io.emitInput('\x1b]11;rgb:zz/0/0\x07'); // 非 hex
    expect(io.bytes).toBe('');
  });

  it('stop 复原：auto 档关 2031 订阅；显式档从未开不写关', () => {
    const auto = makeBackend({ theme: 'auto' });
    auto.backend.stop();
    expect(auto.io.bytes).toContain('\x1b[?2031l');
    const explicit = makeBackend(); // 缺省 dark
    explicit.backend.stop();
    expect(explicit.io.bytes).not.toContain('\x1b[?2031l');
  });

  it('硬退复原钩含 2031 复原（七役扫描批——复原对称律：armExitRestore 与 stop 同写）', () => {
    // armExitRestore 仅真 ProcessTerminalIO 武装（注入 MemoryTerminalIO 零污染）
    // ——捕获子类过 instanceof 门、写出面截留（不触真 stdout）
    class CapturingProcessIO extends ProcessTerminalIO {
      captured = '';
      override write(data: string): void {
        this.captured += data;
      }
    }
    const io = new CapturingProcessIO();
    const backend = new TuiBackend(io, { theme: 'auto' });
    const before = new Set(process.listeners('exit'));
    backend.start();
    // 武装位自证：start 恰新增一个 'exit' 监听（armExitRestore 真身路径）
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    io.captured = ''; // start 编舞字节不计入
    (added[0] as () => void)(); // 模拟硬退——直调 process 'exit' 监听（零副作用：不发真 exit 事件）
    expect(io.captured).toContain(MAIN_LEAVE); // 既有复原面（出屏串）在场
    expect(io.captured).toContain('\x1b[?2031l'); // 修复点：2031 复原——修前此字节缺席（红锚）
    backend.stop(); // 收尾：卸 stdin/resize 订阅 + 解除 exit 钩（不泄漏到后续进程退出）
  });

  it('硬退复原钩显式档不写 2031 关（与 stop 同条件——显式档从未开不写关）', () => {
    class CapturingProcessIO extends ProcessTerminalIO {
      captured = '';
      override write(data: string): void {
        this.captured += data;
      }
    }
    const io = new CapturingProcessIO();
    const backend = new TuiBackend(io); // 缺省 dark 显式档
    const before = new Set(process.listeners('exit'));
    backend.start();
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    (added[0] as () => void)(); // 模拟硬退
    expect(io.captured).toContain(MAIN_LEAVE); // 出屏复原照常
    expect(io.captured).not.toContain('\x1b[?2031l'); // 显式档从未开订阅——不写关
    backend.stop();
  });

  it('B1 N4（R74 + R75）：硬退复原钩按 LEAVE_MAIN → ED 0 → 折叠一行诊断定序写出（TuiBackendOptions 透传锁）', () => {
    // 共享时序账：write 与诊断行同记一笔——indexOf 比较即写出序比较
    const log: { kind: 'write' | 'diag'; payload: string }[] = [];
    class OrderedCapturingProcessIO extends ProcessTerminalIO {
      override write(data: string): void {
        log.push({ kind: 'write', payload: data });
      }
    }
    const io = new OrderedCapturingProcessIO();
    const diagLines: string[] = [];
    const backend = new TuiBackend(io, {
      theme: 'auto',
      exitDiagnostic: () => 'TUI 运行失败：状态损坏\n会话：abc12345（异常详情 crash.log）',
      writeDiagnostic: (line) => {
        diagLines.push(line);
        log.push({ kind: 'diag', payload: line });
      },
    });
    const before = new Set(process.listeners('exit'));
    backend.start();
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    log.length = 0;
    (added[0] as () => void)(); // 模拟硬退
    const leaveIdx = log.findIndex((e) => e.kind === 'write' && e.payload.includes(MAIN_LEAVE));
    const oscRestoreIdx = log.findIndex((e) => e.kind === 'write' && e.payload.includes(PROGRESS_CLEAR));
    const ed0Idx = log.findIndex((e) => e.kind === 'write' && e.payload.includes('\x1b[J'));
    const diagIdx = log.findIndex((e) => e.kind === 'diag');
    expect(leaveIdx).toBeGreaterThanOrEqual(0);
    expect(ed0Idx).toBeGreaterThan(leaveIdx); // R74：ED 0 后于 LEAVE_MAIN
    expect(oscRestoreIdx).toBeGreaterThan(ed0Idx); // 07 L210：osc.restore 在 ED 0 之后
    expect(diagIdx).toBeGreaterThan(oscRestoreIdx); // R75：诊断行严格末位
    expect(diagLines).toEqual(['TUI 运行失败：状态损坏 会话：abc12345（异常详情 crash.log）']); // 折叠一行
    backend.stop();
  });

  it('挂起窗硬退复原：终端级写点收口（2031 关 + osc.restore——A2 复原对称律不留单边缺口）', () => {
    // 副屏在场窗：副屏 Engine 的 exit 钩只复原其屏形（LEAVE_MODES[alt] + raw）
    // ——2031 订阅 / OSC title 点缀 / OSC 9;4 忙态是挂起期特意保活的终端级写点，
    // 修前 suspendMain disarm 自家钩后这些写点硬退无人收口
    class CapturingProcessIO extends ProcessTerminalIO {
      captured = '';
      override write(data: string): void {
        this.captured += data;
      }
    }
    const io = new CapturingProcessIO();
    const backend = new TuiBackend(io, { theme: 'auto' });
    const before = new Set(process.listeners('exit'));
    backend.start();
    backend.onRepaint(SESSION, [], null); // title 点缀会话短 id（挂起期保活的终端级写点）
    backend.suspendMain(); // 挂起（生产形随后开副屏——此处挂起态直测收口钩）
    // 挂起窗仍恰一个本件 'exit' 钩（修前红锚：disarm 后为零——终端级写点残留）
    const added = process.listeners('exit').filter((l) => !before.has(l));
    expect(added).toHaveLength(1);
    io.captured = ''; // 挂起编舞字节不计入
    (added[0] as () => void)(); // 模拟挂起窗硬退——直调收口钩（零副作用）
    expect(io.captured).toContain('\x1b[?2031l'); // 2031 订阅关（挂起期保活写点的对称复原）
    expect(io.captured).toContain(PROGRESS_CLEAR); // OSC 9;4 进度清零（osc.restore）
    expect(io.captured).toContain(oscTitle('berry-agent')); // title 复原基线（点缀让位）
    // 挂起档不写主屏出屏串：主屏模式串已在 suspendMain 写出收口、副屏屏形归
    // 副屏 Engine 自家钩——写出会污染在场副屏
    expect(io.captured).not.toContain(MAIN_LEAVE);
    backend.stop(); // 收尾：卸钩不泄漏到后续进程退出
  });

  it('挂起窗硬退复原含 DECSTBM 复位且落 1049l 之后（挖掘 27 轮 [7]——修前红：裸钩零复位）', () => {
    // 副屏在场窗硬退：副屏 Engine 自家钩复原屏形（1049l 回主屏缓冲），但主屏
    // margins（MainScreen applyScrollRegion 反复写 1;{N}r 设区——终端侧状态
    // 不随进程退出自复位）无人清——shell 继承破 margins（光标在区外 LF 不滚、
    // 长输出覆写屏底）。修前挂起档钩只收终端级写点（2031/raw/osc）。复位还
    // 须落在 1049l 之后（先收副屏再复位——margins 按 grid 的 tmux 形裸写在
    // 副屏期 no-op；与 stop()/armExitRestore 两路同形）。
    // 【挖掘 28 轮 [3] 锁勘正】原形 openHistory 前显式 suspendMain 使
    // altHost.open 被 lifecycle 闸拒（返 null——副屏从未打开，钩内 closeAlt
    // no-op 零 1049l），lastIndexOf 对 -1 恒过=落序锁空转；删显式挂起走
    // 生产序（openHistory 自带挂起）+ 增 1049l 在场断言去空化
    class CapturingProcessIO extends ProcessTerminalIO {
      captured = '';
      override write(data: string): void {
        this.captured += data;
      }
    }
    const io = new CapturingProcessIO();
    const backend = new TuiBackend(io, { theme: 'auto' });
    const before = new Set(process.listeners('exit'));
    backend.start();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]); // 挂起窗副屏在场（生产序——openHistory 自带挂起）
    io.captured = ''; // 挂起/开屏编舞字节不计入
    // 模拟硬退：先跑本件挂起档钩（注册序先于副屏 Engine 钩）——修内收副屏
    // 写 1049l；副屏 Engine 钩随后幂等零写
    const added = process.listeners('exit').filter((l) => !before.has(l));
    (added[0] as () => void)();
    expect(io.captured).toContain('\x1b[r'); // 修复点：DECSTBM 复位（修前红锚——裸钩零复位）
    expect(io.captured).toContain('\x1b[?1049l'); // 去空化：副屏确经钩收退（空转锁恒过缺陷——挖掘 28 轮 [3]）
    // 落位序：复位落在副屏退场（1049l 回主屏缓冲）之后——修前裸加形亦红
    expect(io.captured.lastIndexOf('\x1b[r')).toBeGreaterThan(io.captured.lastIndexOf('\x1b[?1049l'));
    backend.stop(); // 收尾：卸钩不泄漏到后续进程退出
  });

  it('挂起档硬退钩先置停不复起主屏探测（挖掘 28 轮 [2]——修前红）：exit 钩内零编舞零 raw 残留', () => {
    // 修前挂起档钩在 running=true 时 closeAlt→primary.resumeMain 守卫通过
    // ——ENTER_MAIN（含 DA1/kitty 探测）+ auto 档 OSC 11 重查 + 清屏重画全在
    // process 'exit' 钩内复起；探测应答在进程死后到达被 cooked+ECHOCTL 回显
    // 进 shell 成乱码（e4bae0a 给 stop() 修的同一缺陷在钩路未修）。且副屏
    // Engine dispose 把 raw 复位成进屏前 true——钩首 setRawMode(false) 被冲
    // 掉，raw 残留 ON 交还 shell。修向 = 钩内先置停（resumeMain 守卫短路）
    // + 钩尾重申交还
    class HookProbeIO extends ProcessTerminalIO {
      captured = '';
      rawCalls: boolean[] = [];
      override write(data: string): void {
        this.captured += data;
      }
      override setRawMode(raw: boolean): void {
        this.rawCalls.push(raw);
        super.setRawMode(raw);
      }
    }
    const io = new HookProbeIO();
    const backend = new TuiBackend(io, { theme: 'auto' });
    const before = new Set(process.listeners('exit'));
    backend.start();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]); // 生产序——副屏真在场
    io.captured = '';
    io.rawCalls = [];
    const added = process.listeners('exit').filter((l) => !before.has(l));
    (added[0] as () => void)(); // 直调挂起档收口钩
    expect(io.captured).not.toContain('\x1b[c'); // DA1 探测零发出（修前红锚——复起编舞含探测）
    expect(io.captured).not.toContain('\x1b]11;?\x07'); // OSC 11 重查零发出（同编舞）
    expect(io.captured).toContain('\x1b[?1049l'); // 副屏退场照收（收口序不变）
    expect(io.captured).toContain('\x1b[r'); // DECSTBM 复位照写（[7] 收口三边齐）
    expect(io.rawCalls.at(-1)).toBe(false); // raw 终态交还 shell（修前红锚——dispose/复起把 raw 复位 ON 残留）
    // 置停即名义 disposed（lifecycle getter !running→disposed——exit 钩内进程
    // 将死，名义态无害）；置停也使后续 stop() 入口守卫直返不卸钩——手动卸
    expect(backend.lifecycle).toBe('disposed');
    process.removeListener('exit', added[0] as () => void); // 收尾：钩不泄漏到测试进程退出
  });

  it('stop 挂起态副屏收屏不复起主屏探测（挖掘 27 轮 [8]——修前红）：应答无 cooked 回显窗', () => {
    // 修前 stop→closeAlt→primary.resumeMain 全编舞照跑（ENTER_MAIN 含 DA1/
    // kitty 探测 + auto 档 OSC 11 重查 + 清屏重画闪帧）——探测应答落在输入
    // 卸订/raw 交还之后到达，cooked+ECHOCTL 下内核回显应答字节进 shell
    //（乱码）；复起重画随即被终退收口覆盖本就浪费。修向 = stop 先置
    // running=false 再收副屏——resumeMain 守卫即 skip（探测零发出）
    const { io, backend } = makeBackend({ theme: 'auto' });
    // openHistory 自带挂起（coordinator.open 内部 suspendMain——显式先挂会置
    // lifecycle='suspended' 使 open 拒绝，生产序无此形）
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]); // 挂起窗副屏在场
    io.reset(); // 挂起/开屏编舞字节不计入
    backend.stop();
    expect(io.bytes).not.toContain('\x1b[c'); // DA1 探测查询零发出（修前红锚——复起编舞含探测）
    expect(io.bytes).not.toContain('\x1b]11;?\x07'); // OSC 11 重查零发出（同编舞）
    expect(io.bytes).toContain('\x1b[?1049l'); // 副屏退场照收（收口序不变）
    expect(io.bytes).toContain('\x1b[r'); // DECSTBM 复位照写（[7] 收口三边齐）
    expect(backend.lifecycle).toBe('disposed');
  });

  it('resumeMain auto 档补发 OSC 10 + 11 重查（七役扫描批——副屏在场窗通知丢弃的复起补偿）', () => {
    const { io, backend } = makeBackend({ theme: 'auto' });
    backend.suspendMain();
    io.reset();
    backend.resumeMain();
    expect(io.frames[0]).toBe(MAIN_ENTER); // 复起起手仍是进屏串（重查不打头）
    expect(io.bytes).toContain('\x1b]11;?\x07'); // 第二次 OSC 11 查询——修前缺席（红锚）
    expect(io.bytes).toContain('\x1b]10;?\x07'); // OSC 10 重查同笔（Wave 1 整分支冷读闸第二轮补断言——两查询同串单源，前景 shimmer 基色同补偿）
  });

  it('resumeMain 显式档不补发 OSC 10 / 11（显式档零探测——对称面）', () => {
    const { io, backend } = makeBackend(); // 缺省 dark
    backend.suspendMain();
    io.reset();
    backend.resumeMain();
    expect(io.bytes).not.toContain('\x1b]11;?');
    expect(io.bytes).not.toContain('\x1b]10;?'); // 对称负断言（探测重查锁补全——两查询同串，缺席亦须同缺）
  });

  it('colorEnv 三档接线：truecolor 档 accent 精确色 38;2 直出、256 档达标感知最近 38;5;75（R08）', () => {
    const tc = makeBackend({
      colorEnv: { COLORTERM: 'truecolor' },
      activityIndicator: 'braille', // R21：accent 载体取可选转轮（编辑器 › 不再携 accent——R-6 翻档）
    });
    emit(tc.backend, { type: 'agent_start' }); // 转轮 accent 载体
    expect(tc.io.bytes).toContain('\x1b[38;2;99;168;248m');
    expect(tc.io.bytes).not.toContain('38;5;'); // 真彩档无 256 索引色（非聚焦会话色表未进帧——精确色直出自证）
    // 256 档：accent 走 contrast 件（#63A8F8 → xterm 75 (95,175,255)——探测缺席无对比过滤）
    const c256 = makeBackend({ colorEnv: { COLORTERM: 'yes' }, activityIndicator: 'braille' });
    emit(c256.backend, { type: 'agent_start' });
    expect(c256.io.bytes).toContain('\x1b[38;5;75m⠋');
  });
});

/* ================= 批 10i：应用动作键（思考块/工具卡会话级开关——R1/R4/R5） ================= */
// Wave 8 R154 取证迁移：两席缺省键自 ctrl+t / ctrl+o 让位 global.open-transcript /
// global.copy-response，改 leader 和弦 ctrl+x t / ctrl+x o——下列用例只换触发键序
//（C0 0x18 = ctrl+x 武装 + 分支字母），被测行为（翻态 → repaint 清屏重渲 / 队列清点）不动
describe('TuiBackend 会话级开关键（批 10i ctrl+t / ctrl+o → Wave 8 R154 和弦 ctrl+x t / ctrl+x o）', () => {
  /** 带思考块的 assistant 消息（本 describe 速构） */
  const thinkingMsg = (thinking: string, text: string): AgentMessage => ({
    role: 'assistant',
    content: [
      ...(thinking !== '' ? [{ type: 'thinking' as const, thinking }] : []),
      ...(text !== '' ? [{ type: 'text' as const, text }] : []),
    ],
    usage,
    stopReason: 'stop',
    timestamp: 1,
  });

  it('ctrl+x t 翻思考块会话级展开（原 ctrl+t——R154 让位转录回看器）：repaint 清屏重渲（折叠标签 → 展开体 + 收起提示）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'message_end', message: thinkingMsg('先想再答', '正文') });
    io.bytes = '';
    io.emitInput('\x18'); // ctrl+x——leader 前缀武装
    io.emitInput('t'); // 分支 t → thinking.toggle
    expect(io.bytes).toContain('\x1b[2J\x1b[H'); // repaint 全量重渲（冻结账随 repaint 重置）
    expect(io.bytes).toContain('收起'); // 展开档标签动词
    expect(io.bytes).toContain('先想再答'); // 思考体行在场
    io.bytes = '';
    io.emitInput('\x18');
    io.emitInput('t');
    expect(io.bytes).toContain('（ctrl+x t 展开）'); // 翻回折叠档（键名提示随册新缺省位）
    expect(io.bytes).not.toContain('收起');
  });

  it('ctrl+x o 翻工具卡会话级展开（原 ctrl+o——R154 让位复制）：bash 卡折叠 = 尾 3 屏行 DIM + 省略行 → 全量（帽外首行回场；分节标记不入预览）', () => {
    // 卡形用例改用 bash 工具（TUI 对标 Codex 批 R28——exec 命令卡 compact 形是主锁面；
    // 修前 read 卡「头 2 + 省略 + 尾 2」形对 bash 生产路径零覆盖——exec-diff-005 P0 漏网位）
    const { io, backend } = makeBackend();
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'tc1', name: 'bash', arguments: { command: 'npm test' } }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'tc1',
        toolName: 'bash',
        // bash 数据面结果拼装形：首行退出码 + stdout 分节标记 + 8 行输出
        content: [
          {
            type: 'text',
            text: 'Exit code: 0\n--- stdout ---\n' + Array.from({ length: 8 }, (_, i) => `行${i + 1}`).join('\n'),
          },
        ],
        isError: false,
        timestamp: 1,
      },
    });
    emit(backend, { type: 'agent_end', status: 'completed' }); // bash 入 exec 窗——收口补落单卡（N=1 < 3）
    // compact 卡头 `• Ran npm test`（符号段/动词段/命令词法段间有转义重置不连续——分段断言）
    expect(io.bytes).toContain('Ran');
    expect(io.bytes).toContain('npm');
    expect(io.bytes).toContain('test');
    expect(io.bytes).not.toContain('Ran $'); // exec 族卡头 `$` 位符退役（R17 之三）
    // 折叠态 = 尾 3 屏行 DIM（行6/7/8）+ 省略行（隐藏 8 − 3 = 5 行；键取键位册 tools.toggle-expand）
    expect(io.bytes).toContain('行6');
    expect(io.bytes).toContain('行7');
    expect(io.bytes).toContain('行8');
    expect(io.bytes).toContain('+5 行（ctrl+x o 展开）');
    expect(io.bytes).not.toContain('行1'); // 头 5 行不在场（修前 read 卡头 2 + 省略 + 尾 2 形：行1/行2 在场必红）
    expect(io.bytes).not.toContain('行5');
    expect(io.bytes).not.toContain('--- stdout ---'); // 分节标记不入预览
    io.bytes = '';
    io.emitInput('\x18'); // ctrl+x——leader 前缀武装
    io.emitInput('o'); // 分支 o → tools.toggle-expand
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    expect(io.bytes).toContain('行1'); // 全量展开——帽外行回场
    expect(io.bytes).toContain('--- stdout ---'); // 展开态：分节标记降 dim 分隔行
  });

  // 挖掘 26 轮 [6]：翻转前入队的 present op 持翻转前块对象（rewriteExpandedFlags
  // 换新块非原地改），repaint 后迟到的帧回调按旧 expanded 态重渲在飞流式槽尾窗
  // ——刚展开的思考在屏面塌回折叠态。toggle 两路须同其余四路权威重建
  //（onRepaint/handleResize/suspendMain/resumeMain）先清队（pendingOps/needFixed），
  // 清点前抢救合并窗内瞬时行防裸清永失。复现形 = 在飞流式槽（durable 段被绝对
  // 位对账遮蔽零写、观察面在 C 段旧思考态——verify 实证形）；ctrl+o 定稿卡
  // 全程被绝对位对账遮蔽无观察面（修法同笔对齐——同族权威重建不变式）。
  it('ctrl+x t 翻转后迟到的排队 present 帧不把在飞思考塌回折叠态（队列随 repaint 清点——原 ctrl+t 取证迁和弦）', () => {
    const { io, backend, pump } = makeInteractive();
    emit(backend, { type: 'message_start', role: 'assistant' });
    // 在飞流式槽带思考（mixedSnapshot——thinking 块累计形）：present op 入队
    // 携折叠态快照，不泵帧留住竞窗
    emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['流式中思考'], []) });
    io.bytes = '';
    io.emitInput('\x18'); // ctrl+x 武装（同步——无帧落地）
    io.emitInput('t'); // 分支 t：repaint 同步重渲展开档（队内旧 op 仍在）
    expect(io.bytes).toContain('流式中思考'); // 展开思考体在场（repaint 真相）
    pump(); // 迟到的帧回调落地——队已清则零回写
    expect(io.bytes).not.toContain('（ctrl+x t 展开）'); // 旧 op 不得把折叠标签写回
  });

  it('层② overlay 占焦期吞应用键（模态独占——层③.5 应用键与和弦前缀不越层）：ctrl+t / ctrl+x t 均不 repaint', async () => {
    const { io, backend, pump } = makeInteractive();
    emit(backend, { type: 'message_end', message: thinkingMsg('想法', '文') });
    const p = backend.confirm('确认？');
    pump();
    io.bytes = '';
    io.emitInput('\x14'); // ctrl+t（open-transcript 单键）——overlay 在场模态独占
    expect(io.bytes).not.toContain('\x1b[2J'); // 不 repaint / 不开回看器（面板吞键——开关零扰动）
    io.emitInput('\x18'); // ctrl+x 前缀键——模态期不 arm（层② 先吃）
    io.emitInput('t');
    expect(io.bytes).not.toContain('\x1b[2J');
    expect(io.bytes).not.toContain('\x1b[?1049h');
    io.emitInput('\r'); // 面板应答——层关
    pump();
    await expect(p).resolves.toBe(true);
  });
});

/* ================= 批 10k 交互面（键位覆盖 / 三副屏装配 / footer 分栏） ================= */

describe('TuiBackend 键位覆盖面（R5 批 10k——keybindings 注入 + 拒载观测）', () => {
  it('注入：好条目生效不受连坐 + 坏条目经 keybindingRejections 透出（装配位呈报）', () => {
    const { backend } = makeBackend({
      // 样例键 ctrl+q（自 ctrl+g 迁——ctrl+g 自挖掘 31 轮 [9] 起册占 external-edit，
      // 挪 thinking.toggle 上去会与缺省册撞出第二条 conflict 拒载）
      keybindings: { 'thinking.toggle': 'ctrl+q', 'no.such-action': 'ctrl+z' },
    });
    expect(backend.keybindingRejections).toHaveLength(1); // 只拒坏条目
    expect(backend.keybindingRejections[0]).toMatchObject({
      kind: 'unknown-action',
      actionId: 'no.such-action',
    });
  });

  it('注入缺席 = 零拒载（缺省册恒净）', () => {
    const { backend } = makeBackend();
    expect(backend.keybindingRejections).toEqual([]);
  });
});

describe('TuiBackend /sessions · /usage · /help 副屏装配（R7 批 10k）', () => {
  const SESSIONS: readonly UiSessionSummary[] = [
    { id: 'sess-cccccccccc', title: '调 TUI', updatedAt: new Date(2026, 8, 15, 10, 30).getTime(), active: false },
    { id: 'sess-dddddddddd', title: '旧会话', updatedAt: new Date(2026, 8, 14, 9, 5).getTime(), active: true },
  ];
  const SUMMARY: UiUsageSummary = {
    turns: 2,
    input: 12345,
    output: 6789,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 19134,
    cost: 0.5,
    currency: 'USD',
  };

  /** 同步直出档装配（historyRig 同形） */
  function rig(options: Partial<TuiBackendOptions> = {}) {
    const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
      onQuit: () => {
        calls.quit += 1;
      },
      ...options,
    });
    io.reset(); // start 编舞字节不计入
    return { io, backend, calls };
  }

  it('openSessions 编舞：主屏出屏 → 副屏进 → 切换器首帧清单在场', () => {
    const { io, backend } = makeBackend({}, 14); // R174 两行卡片：14 行高容下两张卡片同屏可见
    io.reset();
    expect(backend.openSessions(SESSIONS, () => {})).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 进序：主屏挂起出屏串在前
    expect(io.frames[1]).toBe(ALT_ENTER); // 副屏 Engine 进屏
    expect(io.bytes).toContain('切换会话'); // R34 标题行（粗体动作题）
    expect(io.bytes).toContain('调 TUI'); // 清单行（标题）
    expect(io.bytes).toContain('●'); // 活跃位（sess-dd 活跃行）
  });

  it('副屏加载位转轮帧调度（R21——scheduleAltFrame 单待发合并 + closeAlt 收待发）：续页拉在飞 100ms 推帧、收屏后零迟到帧', () => {
    // R34 五段布局下占位行排在装饰空行之后才让位——缺省 10 行窗只余 3 行时占位不显，须高窗取证
    const rigInt = makeInteractive({}, 24);
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: `sess-${String(i).padStart(4, '0')}aaaaaa`,
      title: `会话 ${i}`,
      updatedAt: 1,
      active: false,
    }));
    // openSessions 自带副屏进屏帧（经 altHost）——此处只需主屏 running 态
    expect(
      rigInt.backend.openSessions(
        many,
        () => {},
        12,
        undefined,
        undefined,
        undefined,
        undefined,
        () => new Promise(() => {}), // onLoadMore——永不回执（在飞驻留）
        'c1',
      ),
    ).toBe(true);
    rigInt.io.reset();
    rigInt.io.emitInput('\x1b[F'); // End——近底触发续页拉（在飞、永不回执）
    rigInt.pump(); // 副屏输入补帧经注入调度（假钟泵出）
    expect(stripAnsi(rigInt.io.bytes)).toContain('⠋ 加载中…'); // 首帧（elapsed 0）——修前红锚：旧形无字形前缀
    // 渲染期经 scheduleFrame 请求下一帧：100ms 帧界到 → 副屏请帧 → 第二帧
    rigInt.io.reset();
    rigInt.clock.advance(100);
    expect(stripAnsi(rigInt.io.bytes)).toContain('⠙ 加载中…');
    rigInt.io.reset();
    rigInt.clock.advance(100);
    expect(stripAnsi(rigInt.io.bytes)).toContain('⠹ 加载中…');
    // 收屏（ctrl+c——R10/R183 列表态裸 q 归搜索输入、退出走空查询 Esc 或 Ctrl+C）：待发帧随副屏收——推进时钟零迟到副屏帧
    rigInt.io.emitInput('\x03');
    const framesAfterClose = rigInt.io.frames.length;
    rigInt.clock.advance(1_000);
    expect(rigInt.io.frames.length).toBe(framesAfterClose);
  });

  it('openSessions 选定：enter 先收副屏再透传 onSelect（切焦回调核闭包）', () => {
    const { io, backend } = rig();
    const selected: string[] = [];
    backend.openSessions(SESSIONS, (id) => selected.push(id));
    io.reset();
    io.emitInput('\r'); // enter——首行默认光标
    expect(selected).toEqual(['sess-cccccccccc']); // 选定回调透传
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
  });

  it('openSessions 副屏内 Ctrl+C：退出选择器回原会话、不打断在飞 run（R26 选择器族——修前红锚：onInterrupt 打断且留屏）', () => {
    const { io, backend, calls } = rig();
    // 在飞 run：聚焦会话 agent_start——切换器遮屏期 run 忙态
    backend.onEnvelope({ sessionId: SESSION, event: { type: 'agent_start' } }, true);
    backend.openSessions(SESSIONS, () => {});
    io.reset();
    io.emitInput('\x03');
    expect(calls.interrupted).toEqual([]); // 不打断（codex resume_picker.rs:1669-1676 Ctrl+C → Exit）
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running'); // 回原会话
    // run 仍忙——复起帧任务行 working 态在场（未被打断）。判据走 stripAnsi：忙态
    // 文案段扫光逐字素着色（挖掘 35 轮 B0），裸字节里词面被 SGR 码按扫光相位
    // 切碎——连排与否随时漂（修前裸 includes 形偶红）
    expect(stripAnsi(io.bytes)).toContain('正在对话中');
  });

  it('openSessions 开史（ctrl+t——R10 键迁 ctrl 系）即收形：透传前先收切换器副屏再达 onOpenHistory（id + initialCursor 位双参）；已收后连续 ctrl+t 结构性不可能', () => {
    const { io, backend } = rig();
    const opened: Array<[string, number, string]> = [];
    backend.openSessions(
      SESSIONS,
      () => {},
      undefined,
      undefined,
      undefined,
      (id, cursorAt) => opened.push([id, cursorAt, backend.lifecycle]),
      1, // initialCursor——光标复原位（构造位透传）
    );
    io.reset();
    io.emitInput('\x14'); // ctrl+t（C0 0x14 → key {t, ctrl}）——光标位 = initialCursor
    expect(opened).toEqual([['sess-dddddddddd', 1, 'running']]); // 即收形铁证：回调到达时切换器已收主屏已复起
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    io.reset();
    io.emitInput('o'); // 已收切换器无键源——竞窗结构性消解（主屏编辑器归输入；R10 裸字符 'o' 亦非开史键）
    expect(opened.length).toBe(1);
  });

  it('openHistory 退出复原钩：onCloseReopen 在场 onExit 双步（先收副屏再触发）；缺席单步现行为零变', () => {
    const { io, backend } = rig();
    const calls: string[] = [];
    backend.openHistory(SESSION, [], undefined, () => calls.push(`reopen@${backend.lifecycle}`));
    io.reset();
    io.emitInput('q'); // 键面退出路（ask/stop 外部收屏路不经 viewer onExit——承认丢失）
    expect(calls).toEqual(['reopen@running']); // 双步序：复原钩到达时副屏已收主屏已复起
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    // 缺席单步（现行为锁——第四参不传 q 退出即既有形）
    const bare = rig();
    bare.backend.openHistory(SESSION, []);
    bare.io.reset();
    bare.io.emitInput('q');
    expect(bare.backend.lifecycle).toBe('running'); // 现行为零变
  });

  it('openUsage 编舞：用量面板首帧（短 id 头行 + 分表紧凑形 + 费用）', () => {
    const { io, backend } = rig();
    expect(backend.openUsage('sess-dddddddddd', SUMMARY)).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('◉ 会话用量 · sess-ddd'); // 头行（参数会话非交互位；短 id 8 字符；❄/⧗→◉ 图标收敛批）
    expect(io.bytes).toContain('12.3K'); // 输入分表紧凑形（修前红：千位分组「12,345」）
    expect(io.bytes).toContain('0.5000 USD'); // 费用行
  });

  it('openUsage 上下文余量条形行：context_usage 真值在场 → 开屏快照带条形（挖掘 31 轮 [6]——静态档不活跟）', () => {
    // 行集 12 行 + 头/底 2 超缺省 10 行终端视口——高终端（24 行）使条形行入
    // 首帧（openDebug 组同形）；缺省终端截断形由既有编舞测锁（费用行同截）
    const io = new MemoryTerminalIO(COLS, 24);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    emit(backend, { type: 'context_usage', usedTokens: 400_000, maxTokens: 1_000_000 }); // settled 落账（非流中——无估值窗）
    io.reset();
    expect(backend.openUsage('sess-dddddddddd', SUMMARY)).toBe(true);
    // R14：12K 基线剩余率 round（400K/1M → 61%）+ Codex 紧凑格式（无空格单位）——footer 同式同值
    expect(io.bytes).toContain('[████████████░░░░░░░░] 剩 61% · 400K / 1M'); // 修前红：条形行缺席
  });

  it('openUsage 上下文缺席 = 无条形行（诚实缺席双态之二——足迹面零条形符号）', () => {
    const { io, backend } = rig();
    expect(backend.openUsage('sess-dddddddddd', SUMMARY)).toBe(true);
    expect(io.bytes).not.toContain('█');
    expect(io.bytes).not.toContain('剩 ');
  });

  // B3 批 2：台账载荷（结构兼容真源形——conversation 侧 foldCallLedger 产物
  // 同形直传零映射；两条 = 主路 stop + 单发路带归因/耗时）
  const CALL_ENTRIES: readonly UiCallLedgerEntry[] = [
    {
      source: 'conversation',
      time: new Date(2026, 8, 15, 10, 30).getTime(),
      seq: 4,
      model: 'faux/m1',
      status: 'stop',
      attempt: 1,
      tokens: 1234,
    },
    {
      source: 'oneshot',
      time: new Date(2026, 8, 15, 10, 31).getTime(),
      seq: 7,
      status: 'stop',
      attempt: 1,
      tokens: 5678,
      elapsedMs: 800,
      attribution: 'probe',
    },
  ];

  it('openCalls 编舞：台账面板首帧（短 id 头行 + 截断披露 + 行段最新在前）', () => {
    const { io, backend } = rig();
    expect(backend.openCalls('sess-dddddddddd', CALL_ENTRIES, 60)).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 进序：主屏挂起出屏串在前
    expect(io.frames[1]).toBe(ALT_ENTER); // 副屏 Engine 进屏
    expect(io.bytes).toContain('◉ 调用台账 · sess-ddd · 60 条（仅显示最近 2）'); // 头行 + 截断披露（超窗注记）
    expect(io.bytes).toContain('m1'); // 模型短名段（id 尾段）
    expect(io.bytes).toContain('完成'); // 状态词（stop → 完成——词面映射归面板）
    expect(io.bytes).toContain('连通测试'); // 归因段（probe → 用户面词）
    // 最新在前：单发路行（seq 7）在主路行（seq 4）之前
    const oneshotAt = io.bytes.indexOf('连通测试');
    const mainAt = io.bytes.indexOf('m1');
    expect(oneshotAt).toBeGreaterThan(-1);
    expect(mainAt).toBeGreaterThan(oneshotAt);
  });

  it('openHelp 编舞：命令册 + 键位册双源首帧', () => {
    const { io, backend } = rig();
    expect(backend.openHelp([{ name: 'exit', description: '退出 TUI' }])).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.bytes).toContain('◉ 命令与键位帮助 · 会话 sess-aaa'); // 头行锚交互会话短 id（❓→◉ 图标收敛批）
    expect(io.bytes).toContain('── 命令 ──'); // 命令册段
    expect(io.bytes).toContain('/exit'); // 注入命令条目
    expect(io.bytes).toContain('── 键位 ──'); // 键位册段（keymap 投影）
    expect(io.bytes).toContain('ctrl+c'); // 键位条目样点（全局域首条）
  });

  it('三面互斥：openHistory 在场三面全 false；收副屏后可开（单值备屏律）', () => {
    const { io, backend } = rig();
    backend.openHistory(SESSION, [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    io.reset();
    expect(backend.openSessions(SESSIONS, () => {})).toBe(false);
    expect(backend.openUsage(SESSION, SUMMARY)).toBe(false);
    expect(backend.openCalls(SESSION, CALL_ENTRIES)).toBe(false); // B3 批 2——台账面同互斥族
    expect(backend.openHelp([])).toBe(false);
    expect(io.bytes).toBe(''); // 拒开零写出
    backend.collapseAltScreen();
    expect(backend.openHelp([])).toBe(true); // 收后可开
  });

  it('openFeedback 编舞：开屏扫一次错误史（头行 + 段头条数 + 条目首行）+ 副屏占用 false（UX ④拍板）', () => {
    const { io, backend } = rig();
    const queries: Array<Record<string, unknown>> = [];
    expect(
      backend.openFeedback({
        sessions: [{ id: 'sess-aaaaaaaaaaaa' }],
        queryEvents: (filter) => {
          queries.push(filter); // 扫描面记录——单会话单页单次
          return {
            events: [
              { type: 'turn/start', time: 1, data: null },
              { type: 'assistant/message', time: 2, data: { errorMessage: '模型 401：密钥失效' } },
              { type: 'turn/end', time: 3, data: { reason: 'error' } },
            ],
            nextCursor: null,
          };
        },
        sinceMs: 0,
        windowDays: 7,
        pageLimit: 100,
        maxEntries: 50,
        sessionsTotal: 3,
        env: ['版本 0.1.0-alpha'],
        daemonLogPath: null, // daemon 段随导出件出（V-0 注⑤）——内存形缺席基线
        daemonLogTail: null,
        writeFile: () => '/tmp/diagnostics/mock.txt',
      }),
    ).toBe(true);
    expect(queries).toHaveLength(1); // 开屏单次扫描（快照档律——不轮询）
    expect(io.bytes).toContain('◉ 反馈 /feedback'); // 头行（图标收敛批同律）
    expect(io.bytes).toContain('── 运行错误（近 7 天 · 1 条）──'); // 段头带范围与条数
    expect(io.bytes).toContain('模型 401：密钥失效'); // 条目错误首行
    io.reset();
    expect(backend.openHelp([])).toBe(false); // 副屏占用（单值备屏律）
    expect(io.bytes).toBe(''); // 拒开零写出
  });

  it('onRepaint 切焦跟随：openHelp 头行短 id 随新聚焦会话（焦点权威信号）', () => {
    const { io, backend } = rig();
    backend.onRepaint('sess-bbbbbbbbbbbb', [], null); // 切焦 repaint——sessionId 跟随
    io.reset();
    backend.openHelp([]);
    expect(io.bytes).toContain('◉ 命令与键位帮助 · 会话 sess-bbb'); // 新会话短 id
  });
});

describe('TuiBackend 本地命令族拦截（07 §4.1 命令面增补批）', () => {
  /** 本地命令族注入 rig：run 调用记录 */
  function localRig() {
    const runs: string[] = [];
    const rig = makeInteractive({
      localCommands: [
        { name: 'status', description: '状态汇总页（版本/模型/会话/环境变量）', run: () => runs.push('status') },
        { name: 'debug', description: '调试信息页（日志尾快照/生效配置/插件清单）', run: () => runs.push('debug') },
      ],
      dispatchCommand: async (input) => {
        rig.calls.dispatched.push(input);
        return false; // 未命中兜底（真通道命令柄语义由既有组覆盖）
      },
    });
    return { ...rig, runs };
  }

  it('恰零参命中 → run() 终局（先于通道命令分发、不落 onSubmit）；尾随空白仍 trim 后命中', () => {
    const { io, runs, calls, pump } = localRig();
    io.emitInput('/status\r');
    pump();
    expect(runs).toEqual(['status']);
    expect(calls.dispatched).toEqual([]); // 本地族先于通道命令面
    expect(calls.submitted).toEqual([]); // 永不兜底进模型消息
    io.emitInput('/debug  \r'); // 尾随空白 trim 后恰命中（行首即命令字符——命令形不受 R06 裁定影响）
    pump();
    expect(runs).toEqual(['status', 'debug']);
  });

  // —— 2026-12-02 R06 裁定（主控）：「行首空白起手不视为命令」对本地命令族与通道命令族
  // 一律成立（codex validate_submission：input_starts_with_space 为真直接放行、不做任何
  // 命令解析——slash_input.rs:74-93）；原稿以空白起头 → 跳过一切命令形拦截，整稿按现行
  // 提交语义送模型（trim 后稿面）。翻档旧锁「'  /debug  ' 执行 /debug」。
  it('行首空白起手 → 本地命令不当命令、送模型（修前红：旧锁 trim 后执行 /debug）', async () => {
    const { io, runs, calls, pump } = localRig();
    io.emitInput('  /debug  \r'); // 前导 + 尾随空白——首字符是空白即非命令尝试
    pump();
    await Promise.resolve();
    expect(runs).toEqual([]); // 不执行
    expect(calls.submitted).toEqual([['s1', '/debug']]); // 整稿送模型（提交文本 trim——现行语义）
    expect(io.bytes).not.toContain('不带参数'); // 带参用法判定亦不达（根本不当命令）
  });

  it('行首空白起头 → 通道命令不分派、送模型；行首即 / 的同一词照常分派', async () => {
    const dispatched: string[] = [];
    const { io, calls, pump } = makeInteractive({
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return true; // 通道命令柄命中
      },
    });
    io.emitInput(' /copy\r');
    pump();
    await Promise.resolve();
    expect(dispatched).toEqual([]); // 分派跳过
    expect(calls.submitted).toEqual([['s1', '/copy']]);
    io.emitInput('/copy\r');
    pump();
    await Promise.resolve();
    expect(dispatched).toEqual(['/copy']); // 行首即 '/'：现行行为零变
    expect(calls.submitted).toEqual([['s1', '/copy']]);
  });

  it('行首空白起头 → 退出词不当命令（/exit 是送模型的普通文本——本地拦截族同律）；`!` 直达同律不触发', () => {
    const shell: string[] = [];
    const { io, calls, pump } = makeInteractive({
      runDirectShell: (command) => shell.push(command),
    });
    io.emitInput(' /exit\r');
    pump();
    expect(calls.quit).toBe(0); // 不退出
    io.emitInput('  !echo hi\r');
    pump();
    expect(shell).toEqual([]); // 直达不触发
    expect(io.bytes).not.toContain('不支持 shell 直达'); // 亦不落用法/诚实拒分支——根本不当命令
    expect(calls.submitted).toEqual([
      ['s1', '/exit'],
      ['s1', '!echo hi'],
    ]);
  });

  it('带参形 → error 用法提示终局（不执行不兜底——R72 用法错误统一 error 档）', () => {
    const { io, runs, calls, pump } = localRig();
    io.emitInput('/status now\r');
    pump();
    expect(io.bytes).toContain('不带参数'); // 用法 fail-loud（/exit 同律）
    expect(io.bytes).toContain('✗'); // R72：error 档符号（修前 warn ⚠）
    expect(runs).toEqual([]);
    expect(calls.submitted).toEqual([]);
  });

  it('【R72 修前红】`/vim xxx` 用法回执 level=error：✗ 头符 + theme.error 整行 SGR + 行尾 RESET（修前 = warn ⚠ 裸文本）', () => {
    const runs: string[] = [];
    const { io, pump } = makeInteractive({
      localCommands: [{ name: 'vim', description: '探针', run: () => runs.push('vim') }],
      dispatchCommand: async () => false,
    });
    io.emitInput('/vim xxx\r');
    pump();
    expect(io.bytes).toContain(`${buildSgr({ fg: DEFAULT_THEME.error })}✗ /vim 不带参数（探针）${SGR_RESET}`);
    expect(io.bytes).not.toContain('⚠');
    expect(runs).toEqual([]);
  });

  it('run() 异常 → notify error 兜底（不崩不静默——dispatchCommand 路同句单源）', () => {
    // 修前红：maybeHandleLocalCommand 对 spec.run() 直调无 try/catch——异常经
    // handleInput 同步上抛（真装配升格 uncaughtException 走崩溃编舞 exit(1)）
    const rig = makeInteractive({
      localCommands: [
        {
          name: 'boom',
          description: '炸药',
          run: () => {
            throw new Error('炸了');
          },
        },
      ],
    });
    expect(() => {
      rig.io.emitInput('/boom\r');
      rig.pump();
    }).not.toThrow(); // 修前红：异常穿透输入管线到 emitInput 调用方
    expect(rig.io.bytes).toContain('✗ 命令异常'); // error 档符号 + 兜底文案（与 dispatchCommand 同句）
  });

  it('词干未命中 → 落通道命令柄；lookupCommand 注入缺席 = R06 门缺席（未注册词仍落 onSubmit 兜底——注入缺席律零扰动）', async () => {
    const { io, calls, pump } = localRig();
    io.emitInput('/statusy\r'); // 前缀近似但非词干——不拦
    pump();
    await Promise.resolve(); // dispatch 异步链微任务排空
    expect(calls.dispatched).toEqual(['/statusy']);
    expect(calls.submitted).toEqual([['s1', '/statusy']]); // 无查册注入：未识别判定面缺席——旧兜底零变
    // 注入缺席：'/status' 是普通 '/' 文本（既有路由零扰动）
    const bare = makeInteractive();
    bare.io.emitInput('/status\r');
    bare.pump();
    expect(bare.calls.submitted).toEqual([['s1', '/status']]);
  });

  it('退出词优先级不降：本地族在场时 /exit 仍走 onQuit（调用序在前）', () => {
    const { io, runs, calls, pump } = localRig();
    io.emitInput('/exit\r');
    pump();
    expect(calls.quit).toBe(1); // 退出词先于本地族（handleSubmit 调用序）
    expect(runs).toEqual([]);
  });

  it('三新位不扰分发：hidden 本地命令键入即生效、别名随主名条目分发、带参别名提示用正名（R27 批注「TUI 本地拦截族同位」）', () => {
    const runs: string[] = [];
    const { io, pump } = makeInteractive({
      localCommands: [
        { name: 'probe', description: '探针说明', aliases: ['p', 'pr'], hidden: true, run: () => runs.push('probe') },
      ],
      dispatchCommand: async () => false,
    });
    io.emitInput('/probe\r'); // hidden 只从命令册类消费面隐去——分发同路
    pump();
    io.emitInput('/p\r'); // 别名
    pump();
    io.emitInput('/pr now\r'); // 别名带参 → 用法 fail-loud（词面用正名）
    pump();
    expect(runs).toEqual(['probe', 'probe']);
    expect(io.bytes).toContain('/probe 不带参数（探针说明）');
  });

  // —— 内联实参位（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1 L288 R39 批注：
  // /permissions <档> [--approval-policy=<策略>]；校验失败回执带可用清单并还原
  // 草稿。契约 = TuiLocalCommand.inlineArgs { validate, run }：validate 在提交
  // 前门（清稿前——R06/R27 同律「清稿后判则复原语义不成立」）、run 在清稿后。
  describe('内联实参位 inlineArgs（R39 /permissions）', () => {
    /** 内联命令 rig：validate = 三档词表外拒；run 记 argv */
    function inlineRig() {
      const runs: string[][] = [];
      const rig = makeInteractive({
        localCommands: [
          {
            name: 'perm',
            description: '权限设置页',
            aliases: ['sb'],
            run: () => runs.push([]),
            inlineArgs: {
              validate: (argv) =>
                argv[0] === 'danger' || argv[0] === 'read-only'
                  ? null
                  : `未知权限档「${argv[0] ?? ''}」——可用：read-only | workspace-write | danger`,
              run: (argv) => runs.push([...argv]),
            },
          },
        ],
        dispatchCommand: async () => false,
      });
      return { ...rig, runs };
    }

    it('合法内联形 → 清稿后 run(argv)（修前红：带参形一律 fail-loud「不带参数」且不达 run）', () => {
      const { io, runs, calls, pump } = inlineRig();
      io.emitInput('/perm danger\r');
      pump();
      expect(io.bytes).not.toContain('不带参数');
      expect(runs).toEqual([['danger']]);
      expect(calls.dispatched).toEqual([]); // 本地族终局——不落通道命令柄
      expect(calls.submitted).toEqual([]); // 不兜底进模型消息
    });

    it('校验失败 → 提交前门即时 error 回执（R72 用法错误统一 error 档；带可用清单）+ 草稿全量保留（续键重画全文可证）+ run 零达 + 不入召回史（修前红：带参形清稿后提示——草稿丢失）', () => {
      const { io, runs, calls, pump } = inlineRig();
      io.emitInput('/perm bogus\r');
      pump();
      expect(io.bytes).toContain('未知权限档「bogus」'); // 回执带可用清单
      expect(io.bytes).toContain('read-only | workspace-write | danger');
      expect(io.bytes).toContain('✗'); // R72：error 档（修前 warn ⚠）
      expect(io.bytes).not.toContain('不带参数'); // 不落旧 fail-loud 形
      expect(runs).toEqual([]); // 不执行
      expect(calls.submitted).toEqual([]);
      // 还原草稿：续键一字符即重画全文（编辑器未清稿——非清稿后回填）
      io.bytes = '';
      io.emitInput('x');
      pump();
      expect(io.bytes).toContain('bogusx');
      // 不入召回史：清稿后 ↑ 无可召回
      io.emitInput('\x15');
      io.bytes = '';
      io.emitInput('\x1b[A');
      pump();
      expect(io.bytes).not.toContain('bogus');
    });

    it('校验失败后再 enter 仍拒（非一次性吞键）；修正后同稿可过（草稿在框续编）', () => {
      const { io, runs, pump } = inlineRig();
      io.emitInput('/perm bogus\r');
      pump();
      expect(runs).toEqual([]);
      io.emitInput('\r');
      pump();
      expect(runs).toEqual([]); // 仍拒
      // 退格 5 删「bogus」续打合法档
      for (let i = 0; i < 5; i += 1) io.emitInput('\x7f');
      io.emitInput('read-only');
      io.emitInput('\r');
      pump();
      expect(runs).toEqual([['read-only']]);
    });

    it('别名带参随主名条目走内联位（/sb danger 同路）；无 inlineArgs 条目带参形维持旧 fail-loud 律不变', () => {
      const { io, runs, pump } = inlineRig();
      io.emitInput('/sb danger\r');
      pump();
      expect(runs).toEqual([['danger']]);
      const plain = makeInteractive({
        localCommands: [{ name: 'status', description: '状态页', run: () => undefined }],
        dispatchCommand: async () => false,
      });
      plain.io.emitInput('/status now\r');
      plain.pump();
      expect(plain.io.bytes).toContain('/status 不带参数'); // 旧律零变
    });

    it('任务门先于实参校验：受控命令忙态带坏参 → 报任务门错误（不报实参错）且草稿保留', () => {
      const rig = makeInteractive({
        localCommands: [
          {
            name: 'perm',
            description: '受控内联探针',
            availableDuringTask: false,
            run: () => undefined,
            inlineArgs: { validate: () => '实参错', run: () => undefined },
          },
        ],
        dispatchCommand: async () => false,
      });
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
      rig.io.emitInput('/perm bogus\r');
      rig.pump();
      expect(rig.io.bytes).toContain("'/perm' 在任务进行中不可用");
      expect(rig.io.bytes).not.toContain('实参错'); // 门先于实参校验
    });

    it('inlineArgs.run 异常 → notify error 兜底不崩（零参 run() 同句单源）', () => {
      const rig = makeInteractive({
        localCommands: [
          {
            name: 'perm',
            description: '内联探针',
            run: () => undefined,
            inlineArgs: {
              validate: () => null,
              run: () => {
                throw new Error('炸了');
              },
            },
          },
        ],
        dispatchCommand: async () => false,
      });
      expect(() => {
        rig.io.emitInput('/perm danger\r');
        rig.pump();
      }).not.toThrow();
      expect(rig.io.bytes).toContain('✗ 命令异常');
    });
  });
});

describe('TuiBackend 提交前门——R06 未识别命令（07 §4.1 拦截链条 R06 批注 / 03 §2.2 命令面分发语义注）', () => {
  /** 微任务冲刷（剪贴板读链 / dispatch .then 续链——同文件既有 describe 局部助手同形） */
  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  interface PasteSubmission {
    text: string;
    images: readonly ImageRefContent[];
  }
  /** 最小 PNG 魔数字节 + image-ref 引用块桩（剪贴板直贴 describe 同形——受理缝是假桩只认往返） */
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const refBlock = (n: number): ImageRefContent => ({
    type: 'image-ref',
    ref: `sha256:${String(n).repeat(64)}`,
    mimeType: 'image/png',
    bytes: PNG_BYTES.length,
  });

  /** 查册注入 rig：registered 名集 + 分发记录（dispatch 恒返 registered 判） */
  function lookupRig(registered: readonly string[], local: readonly TuiLocalCommand[] = []) {
    const rig = makeInteractive({
      localCommands: local,
      lookupCommand: (name) =>
        registered.includes(name)
          ? {
              name,
              handler: () => undefined,
              description: '查册探针',
              aliases: [],
              hidden: false,
              availableDuringTask: true,
            }
          : undefined,
      dispatchCommand: async (input) => {
        rig.calls.dispatched.push(input);
        return registered.includes(input.slice(1).split(/\s/, 1)[0] ?? '');
      },
    });
    return rig;
  }

  it('未注册词 → 即时 info 级行（未识别命令 + 指路 /）+ 草稿全量保留 + 不派发 + 不入召回史（修前红：现落 onSubmit 兜底进模型）', async () => {
    const { io, calls, pump } = lookupRig(['status']);
    io.emitInput('/claer\r');
    pump();
    await Promise.resolve();
    pump();
    expect(io.bytes).toContain("未识别命令 '/claer'"); // 提示行事实段（文案 §4.4 话术律）
    expect(io.bytes).toContain('输入 / 查看命令列表'); // 指路段
    expect(calls.dispatched).toEqual([]); // 不派发（提交前门在命令柄之前终局）
    expect(calls.submitted).toEqual([]); // 不送模型
    // 草稿保留在框（复原语义——编辑器未清稿）：续键一字符即重画全文可证
    io.bytes = '';
    io.emitInput('x');
    pump();
    expect(io.bytes).toContain('claerx');
    // 再 enter 仍拒（稿件未清）——非一次性吞键
    io.emitInput('\r');
    pump();
    expect(io.bytes).toContain("未识别命令 '/claerx'");
    expect(calls.submitted).toEqual([]);
    // 不入召回史：清稿后 ↑ 无可召回（若入了史，↑ 会把 '/claerx' 回灌）
    io.emitInput('\x15'); // ctrl+u 清稿
    io.bytes = '';
    io.emitInput('\x1b[A'); // ↑
    pump();
    expect(io.bytes).not.toContain('claer');
  });

  it('带空格实参的未注册词同样处置（不设「带实参仍进模型」豁免）', async () => {
    const { io, calls, pump } = lookupRig(['status']);
    io.emitInput('/claer foo "bar baz"\r');
    pump();
    await Promise.resolve();
    expect(io.bytes).toContain("未识别命令 '/claer'");
    expect(calls.dispatched).toEqual([]);
    expect(calls.submitted).toEqual([]);
    io.bytes = '';
    io.emitInput('x');
    pump();
    expect(io.bytes).toContain('foo "bar baz"x'); // 草稿连实参全量保留（引号形态原样）
  });

  it('词法外名字照样判未知（03 §2.2 词法只约束注册面）：大写 / 冒号子段未注册皆未识别', () => {
    const { io, calls, pump } = lookupRig(['status']);
    io.emitInput('/Claer\r');
    pump();
    expect(io.bytes).toContain("未识别命令 '/Claer'");
    io.emitInput('\x15');
    io.emitInput('/skill:name\r');
    pump();
    expect(io.bytes).toContain("未识别命令 '/skill:name'");
    expect(calls.submitted).toEqual([]);
  });

  it('别名可中即放行（含通道命令别名与本地命令别名）：别名未命中才未识别', async () => {
    const runs: string[] = [];
    const { io, calls, pump } = lookupRig(
      ['status', 'st'],
      [{ name: 'vim', description: '探针', aliases: ['v'], run: () => runs.push('vim') }],
    );
    io.emitInput('/st\r'); // 通道命令别名命中（查册可中）
    pump();
    await Promise.resolve();
    expect(calls.dispatched).toEqual(['/st']);
    io.emitInput('/v\r'); // 本地命令别名命中
    pump();
    expect(runs).toEqual(['vim']);
    expect(io.bytes).not.toContain('未识别命令');
  });

  it('不作命令的形照常送模型：行首空白起手（未注册词与已注册命令同律——R06 裁定）/ 路径起手（命令名含 /）/ 裸 /（空名）', async () => {
    const runs: string[] = [];
    const { io, calls, pump } = lookupRig(
      ['status', 'copy'],
      [{ name: 'vim', description: '探针', run: () => runs.push('vim') }],
    );
    io.emitInput(' /claer\r'); // 行首空白起手——非命令尝试（未注册词不报未识别）
    pump();
    await Promise.resolve();
    io.emitInput('/usr/bin/env FOO=1 cmd\r'); // 路径起手
    pump();
    await Promise.resolve();
    io.emitInput('/\r'); // 裸 /
    pump();
    await Promise.resolve();
    // 已注册命令带前导空白同律：本地命令不执行、通道命令不分派，整稿送模型
    io.emitInput(' /vim\r');
    pump();
    io.emitInput(' /copy\r');
    pump();
    await Promise.resolve();
    expect(io.bytes).not.toContain('未识别命令');
    expect(runs).toEqual([]); // 本地命令未执行
    // 通道命令分派只达命令形两稿（路径起手 / 裸 / 门放行后照旧试分派——既有形）；
    // 带前导空白的 ' /copy' 不分派
    expect(calls.dispatched).toEqual(['/usr/bin/env FOO=1 cmd', '/']);
    expect(calls.submitted).toEqual([
      ['s1', '/claer'], // submit 返文已 trim——行首空白不入稿面
      ['s1', '/usr/bin/env FOO=1 cmd'],
      ['s1', '/'],
      ['s1', '/vim'],
      ['s1', '/copy'],
    ]);
  });

  it('input-ask 应答窗：/ 起头文本是应答非命令（门不拦——既有裁决）', async () => {
    const { io, backend, calls, pump } = lookupRig(['status']);
    const p = backend.input('填啥？');
    pump();
    io.emitInput('/claer\r');
    pump();
    await expect(p).resolves.toBe('/claer');
    expect(io.bytes).not.toContain('未识别命令');
    expect(calls.submitted).toEqual([]);
  });

  it('占位+未注册词混合稿（56 轮件 1d 现状锁翻档——R06）：整稿保留——占位行与暂存图皆不动（全量还原非事后回填）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(3)],
      lookupCommand: () => undefined, // 查册全空——'/unregistered' 未识别
      dispatchCommand: async () => false,
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images: images ?? [] }),
    });
    io.emitInput('\x16'); // 贴图——占位行入稿
    await flushMicrotasks();
    io.emitInput('\n/unregistered\r'); // 混合稿：占位行 + 换行 + 未注册词
    pump();
    await flushMicrotasks();
    pump();
    expect(io.bytes).toContain("未识别命令 '/unregistered'");
    expect(submissions).toEqual([]); // 不上行
    expect(io.bytes).toContain('[图片 #1]'); // 占位行仍在稿（草稿全量保留——附件绑定不动）
    // 剥占位后的净稿提交照常携图（暂存未清账——图不丢）：清末行（ctrl+u 删至
    // 行首——末行即 '/unregistered'）后补普通文提交，占位行仍在稿
    io.emitInput('\x15');
    io.emitInput('后续稿\r');
    pump();
    await flushMicrotasks();
    const last = submissions.at(-1);
    expect(last?.text).toBe('后续稿');
    expect(last?.images).toEqual([refBlock(3)]); // 图随本次提交上行（未因未识别词而孤儿化）
  });
});

describe('TuiBackend 提交前门——R27 任务门（07 §4.1 命令面归属律条 R27 批注）', () => {
  /** 门 rig：本地 vim（受控 false）+ status（缺省 true）+ 通道命令查册（export 受控） */
  function gateRig() {
    const runs: string[] = [];
    const rig = makeInteractive({
      localCommands: [
        { name: 'vim', description: '受控探针', availableDuringTask: false, run: () => runs.push('vim') },
        { name: 'status', description: '非受控探针', run: () => runs.push('status') },
      ],
      lookupCommand: (name) =>
        name === 'export'
          ? { name, handler: () => undefined, aliases: [], hidden: false, availableDuringTask: false }
          : name === 'copy'
            ? { name, handler: () => undefined, aliases: [], hidden: false, availableDuringTask: true }
            : undefined,
      dispatchCommand: async (input) => {
        const name = input.slice(1).split(/\s/, 1)[0] ?? '';
        rig.calls.dispatched.push(name);
        return name === 'export' || name === 'copy';
      },
    });
    // 聚焦会话在飞/收场（rig 聚焦会话 = 's1'——门读聚焦会话账；文件级 emit
    // 助手用的是常量会话 id，在本组即「他会话」）
    const focusBusy = (): void => {
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    };
    const focusIdle = (): void => {
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true);
    };
    return { ...rig, runs, focusBusy, focusIdle };
  }

  it('聚焦会话 run 在飞 + 受控本地命令 → error 行（任务进行中不可用）+ 草稿保留 + 不执行（修前红：忙态 /vim 即刻执行）', () => {
    const { io, runs, focusBusy, focusIdle, pump } = gateRig();
    focusBusy();
    io.emitInput('/vim\r');
    pump();
    expect(io.bytes).toContain("'/vim' 在任务进行中不可用"); // 错误行措辞真源 = 07 L288 批注
    expect(io.bytes).toContain('✗'); // error 档符号
    expect(runs).toEqual([]); // 不执行
    io.bytes = '';
    io.emitInput('x');
    pump();
    expect(io.bytes).toContain('vimx'); // 草稿保留不清稿（续键重画全文可证）
    io.emitInput('\x15'); // 清稿重敲同词——run 收场 → 门开：即执行
    focusIdle();
    io.emitInput('/vim\r');
    pump();
    expect(runs).toEqual(['vim']);
  });

  it('忙态非受控命令照常（缺省 true——/new 切焦类例外同律）；带参受控词同拒', () => {
    const { io, runs, focusBusy, pump } = gateRig();
    focusBusy();
    io.emitInput('/status\r');
    pump();
    expect(runs).toEqual(['status']); // 缺省位命令照常执行
    io.emitInput('/vim on\r'); // 带参形：门先于带参用法判定
    pump();
    expect(io.bytes).toContain("'/vim' 在任务进行中不可用");
    expect(runs).toEqual(['status']);
  });

  it('通道命令同受门辖（执法位 = 通道核分发前）：受控命令报错不派发、非受控照常派发', async () => {
    const { io, focusBusy, calls, pump } = gateRig();
    focusBusy();
    io.emitInput('/export\r');
    pump();
    expect(io.bytes).toContain("'/export' 在任务进行中不可用");
    expect(calls.dispatched).toEqual([]); // 不派发
    io.emitInput('\x15');
    io.emitInput('/copy\r');
    pump();
    await Promise.resolve();
    expect(calls.dispatched).toEqual(['copy']); // 非受控通道命令照常
    expect(calls.submitted).toEqual([]);
  });

  it('门射程 = 聚焦会话在飞（他会话 run 不拦——多会话「切焦不打断」成文语义）；闲态不拦', () => {
    const { io, backend, runs, pump } = gateRig();
    emit(backend, { type: 'agent_start' }, false); // 他会话在飞（常量会话 id ≠ 聚焦 's1'）
    io.emitInput('/vim\r');
    pump();
    expect(runs).toEqual(['vim']); // 聚焦会话闲态——不拦
    emit(backend, { type: 'agent_end', status: 'completed' }, false);
  });

  it('重试退避窗内任务门仍合（Wave 1a 冷读闸清偿——修前红：agent_end failed 后在飞净计数归零、门敞开，退避窗内 /vim 直接放行；规范 R27「任务进行中」= run 未终态，退避窗 run 仍在跑）：/vim 拒且留稿、同窗 Tab 候跑提交（与入队判据同源）', () => {
    const { io, backend, runs, focusBusy, pump } = gateRig();
    focusBusy();
    // failed → 退避窗开：在飞净计数归零、任务行转 retrying（isBusy 真）等退避后续跑
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '网络' } }, true);
    backend.onEnvelope(
      { sessionId: 's1', event: { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: 1_000_000 } },
      true,
    );
    io.emitInput('/vim\r');
    pump();
    expect(runs).toEqual([]); // 修前红锚：门读在飞净计数（已归零）→ /vim 直接执行
    expect(io.bytes).toContain("'/vim' 在任务进行中不可用");
    expect(draftTextOf(backend)).toBe('/vim'); // 草稿保留不清稿
    // 同窗 Tab——候跑提交（taskLine.isBusy 入队判据）：门与入队两判据同源的对照
    const submitted: Array<[string, string, { queueFollowUp?: boolean } | undefined]> = [];
    const tab = makeInteractive({
      localCommands: [{ name: 'vim', description: '受控探针', availableDuringTask: false, run: () => undefined }],
      onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]),
    });
    tab.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    tab.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '网络' } },
      true,
    );
    tab.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: 1_000_000 } },
      true,
    );
    tab.io.emitInput('候跑文');
    tab.pump();
    tab.io.emitInput('\t');
    tab.pump();
    expect(submitted).toEqual([['s1', '候跑文', { queueFollowUp: true }]]); // 同窗 Tab 走候跑——两判据同源
  });

  it('退避窗内切焦往返：任务行复原态③（转轮不停）且任务门仍合（修前红：onRepaint 只读在飞净计数重建任务行——退避窗内切走再切回即重建成闲态，退避窗随切焦丢失、任务门同根敞开）', () => {
    const { io, backend, runs, focusBusy, pump } = gateRig();
    focusBusy();
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '网络' } }, true);
    backend.onEnvelope(
      { sessionId: 's1', event: { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: Date.now() + 3_000 } },
      true,
    );
    // 切焦往返：切到他会话再切回（onRepaint = 焦点切换的权威信号——任务行随之重建）
    backend.onRepaint('s2', [], null);
    io.bytes = '';
    backend.onRepaint('s1', [], null);
    pump();
    expect(stripAnsi(io.bytes)).toContain('重试中 第 2/3 次'); // 态③ 复原（退避窗内 run 未终态）
    io.emitInput('/vim\r');
    pump();
    expect(runs).toEqual([]); // 修前红锚：任务行重建为闲态 → 门敞 → /vim 直接执行
    expect(io.bytes).toContain("'/vim' 在任务进行中不可用");
    expect(draftTextOf(backend)).toBe('/vim'); // 草稿保留不清稿
    // 对照：退避窗收场（他会话聚焦期间到达的终态揭示）后切回 = 闲态、门开
    backend.onRepaint('s2', [], null);
    backend.onEnvelope({ sessionId: 's1', event: { type: 'retry_wait_end', outcome: 'exhausted' } }, false);
    backend.onRepaint('s1', [], null);
    io.emitInput('\x15');
    io.emitInput('/vim\r');
    pump();
    expect(runs).toEqual(['vim']); // 退避窗记录已清——不再拦
  });

  it('退避窗内终端级忙态维持（件 7 判据与 R27「任务进行中」同律——修前红：agent_end failed 即按在飞净计数归零翻闲 → 进度清零序列写出、续入再翻忙；他会话退避窗同计）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    // failed → 退避窗开 → 续入 → 新代理轮：全程 run 未终态——进度序列不翻闲
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网络' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).not.toContain(PROGRESS_CLEAR);
    // 终态揭示（燃尽）才翻闲
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '网络' });
    emit(backend, { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: Date.now() + 5_000 });
    expect(io.bytes).not.toContain(PROGRESS_CLEAR); // 修前红锚：failed 即写清零序列
    io.bytes = '';
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(io.bytes).toContain(PROGRESS_CLEAR);
    // 他会话退避窗在账亦忙（任一会话 run 未终态即忙——终端标签页注意力模型）
    io.bytes = '';
    emit(backend, { type: 'agent_start' }, false);
    emit(backend, { type: 'agent_end', status: 'failed' }, false);
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5_000 }, false);
    expect(io.bytes).toContain(PROGRESS_ACTIVE);
    expect(io.bytes).not.toContain(PROGRESS_CLEAR);
    io.bytes = '';
    emit(backend, { type: 'retry_wait_end', outcome: 'aborted' }, false);
    expect(io.bytes).toContain(PROGRESS_CLEAR); // 退避中被取消——终态揭示才翻闲
  });

  it('退避窗收场（retry_wait_end exhausted → error 终态）任务门开：run 已终态，受控命令放行', () => {
    const { io, backend, runs, focusBusy, pump } = gateRig();
    focusBusy();
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '网络' } }, true);
    backend.onEnvelope(
      { sessionId: 's1', event: { type: 'retry_wait_start', attempt: 3, maxAttempts: 3, nextAt: 1_000_000 } },
      true,
    );
    backend.onEnvelope({ sessionId: 's1', event: { type: 'retry_wait_end', outcome: 'exhausted' } }, true);
    io.emitInput('/vim\r'); // 终态揭示后（任务行 error 态、非忙态）——门开
    pump();
    expect(runs).toEqual(['vim']); // run 已终态——门开
    expect(io.bytes).not.toContain('在任务进行中不可用');
  });

  it('未知判定先于任务门（未注册词在忙态仍报未识别——注册面判定在前）；/exit 不受门辖（Exit 在 Codex true 组）', () => {
    const { io, focusBusy, calls, pump } = gateRig();
    focusBusy();
    io.emitInput('/claer\r');
    pump();
    expect(io.bytes).toContain("未识别命令 '/claer'");
    expect(io.bytes).not.toContain('任务进行中不可用');
    io.emitInput('\x15');
    io.emitInput('/exit\r');
    pump();
    expect(calls.quit).toBe(1); // 退出词在忙态照常退出（Ctrl+D 同语义——在飞 run 由退出序 abort 步收口）
  });
});

/* ---------------- R38 命令弹层 Enter = 补全并执行（07 §4.1 L211 键面定形批注；Wave 2 输入泳道） ---------------- */

describe('TuiBackend 命令弹层 Enter = 补全并执行（R38——2026-12-02 TUI 对标 Codex 批）', () => {
  const completePump = (clock: { advance: (ms: number) => void }): void => {
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
  };

  /** 门 rig：本地 vim（受控 false）+ status（缺省 true）+ 通道命令 copy + 命令名补全源（生产形尾空格） */
  function popupRig() {
    const runs: string[] = [];
    const rig = makeInteractive({
      localCommands: [
        { name: 'vim', description: '受控探针', availableDuringTask: false, run: () => runs.push('vim') },
        { name: 'status', description: '非受控探针', run: () => runs.push('status') },
      ],
      lookupCommand: (name) =>
        name === 'copy'
          ? { name, handler: () => undefined, aliases: [], hidden: false, availableDuringTask: true }
          : undefined,
      dispatchCommand: async (input) => {
        rig.calls.dispatched.push(input);
        return input === '/copy';
      },
      autocomplete: {
        commands: (query) =>
          [
            { name: 'vim', detail: '受控探针' },
            { name: 'status', detail: '非受控探针' },
            { name: 'copy', detail: '通道探针' },
          ]
            .filter((spec) => spec.name.startsWith(query))
            .map((spec) => ({ label: `/${spec.name}`, detail: spec.detail, replacement: `/${spec.name} ` })),
      },
    });
    const focusBusy = (): void => {
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    };
    return { ...rig, runs, focusBusy };
  }

  it('本地命令：`/sta` + Enter → 补全并执行（/status 一次回车即执行——修前红：只应用补全、runs 空、须二次回车）', async () => {
    const { io, backend, runs, calls, clock, pump } = popupRig();
    io.emitInput('/sta');
    completePump(clock); // 防抖窗到——命令弹层在场（高亮首项 /status）
    expect(io.bytes).toContain('/status');
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(runs).toEqual(['status']); // 补全并执行——同拍派发（editor.submit 同路）
    expect(calls.submitted).toEqual([]); // 不落 onSubmit
    expect(draftTextOf(backend)).toBe(''); // 提交清稿
  });

  it('通道命令：`/co` + Enter → dispatchCommand("/copy")（与手敲命令同一条路由；尾空格经 trim 不出空实参）', async () => {
    const { io, calls, clock, pump } = popupRig();
    io.emitInput('/co');
    completePump(clock);
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(calls.dispatched).toEqual(['/copy']);
    expect(calls.submitted).toEqual([]);
  });

  it('受控命令忙态被拒且草稿保留（R27 任务门经同链继承）：`/vi` + Enter → error 行 + 不执行 + 稿 `/vim ` 保留 + 弹层不重开', () => {
    const { io, backend, runs, focusBusy, clock, pump } = popupRig();
    focusBusy();
    io.emitInput('/vi');
    completePump(clock);
    io.emitInput('\r');
    pump();
    expect(io.bytes).toContain("'/vim' 在任务进行中不可用");
    expect(runs).toEqual([]); // 不执行
    expect(draftTextOf(backend)).toBe('/vim '); // 草稿保留（补全后的命令全文——非原前缀）
    io.bytes = '';
    pump();
    expect(io.bytes).not.toContain('受控探针'); // 应用后记已关闭令牌身份——弹层不重开（防闪回）
  });

  it('未识别命令：`/claer` + Enter（空态「无匹配」穿透）→ 未识别命令提示 + 草稿保留', async () => {
    const { io, backend, calls, clock, pump } = popupRig();
    io.emitInput('/claer');
    completePump(clock); // 命令源零候选——弹层弹「无匹配」空态行
    expect(io.bytes).toContain('无匹配');
    io.emitInput('\r'); // 空态 enter 穿透——归编辑器提交路（R06 门拦下）
    pump();
    await Promise.resolve();
    expect(io.bytes).toContain("未识别命令 '/claer'");
    expect(calls.dispatched).toEqual([]);
    expect(calls.submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('/claer'); // 草稿全量保留
  });

  it('行首空白稿无弹层：` /vi` → 零弹层 → Enter 整稿送模型（Wave 1a 冷读清偿锁不回退）', async () => {
    const { io, calls, clock, pump } = popupRig();
    io.emitInput(' /vi');
    completePump(clock);
    expect(io.bytes).not.toContain('受控探针'); // 弹层未开（detail 不在场）
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(calls.submitted).toEqual([['s1', '/vi']]); // 行首空白起手——不作命令、整稿送模型（trim 后）
    expect(calls.dispatched).toEqual([]);
  });

  it('Tab 维持只补全：`/sta` + Tab → 稿 `/status `、零执行；再 Enter 才执行', async () => {
    const { io, backend, runs, clock, pump } = popupRig();
    io.emitInput('/sta');
    completePump(clock);
    io.emitInput('\t');
    pump();
    expect(draftTextOf(backend)).toBe('/status ');
    expect(runs).toEqual([]); // Tab 只补全（键面分离）
    io.emitInput('\r'); // 全量输入——弹层若在场亦穿透（特例律）
    pump();
    await Promise.resolve();
    expect(runs).toEqual(['status']);
  });

  it('全量输入 + Enter（穿透律特例）：`/status` 敲全后弹层在场，Enter 穿透提交（零代换、一次回车执行）', async () => {
    const { io, backend, runs, clock, pump } = popupRig();
    io.emitInput('/status');
    completePump(clock);
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(runs).toEqual(['status']);
    expect(draftTextOf(backend)).toBe('');
  });
});

describe('TuiBackend 提交前门——R36 受控子代理会话只读（07 §4.1 L340 批注；契约先行 UiSessionSummary.origin）', () => {
  /** 只读门措辞真源 = 07 L340 批注 */
  const READONLY_TEXT = '此子代理由父会话控制，直接输入已禁用';

  /**
   * 只读门 rig：聚焦会话 's1' 来源经 sessionOriginOf 注入（装配位真身 =
   * manager.originOf 活体面）；本地 status 探针命令记执行；在飞 / 收场两柄。
   */
  function ownedRig(origin: 'delegation' | 'trigger' | 'conversation' | undefined, withOrigin = true) {
    const runs: string[] = [];
    const shells: string[] = [];
    const dispatched: string[] = [];
    const channelNames = new Set(['sessions', 'history', 'help', 'compact']);
    const rig = makeInteractive({
      localCommands: [{ name: 'status', description: '探针', run: () => runs.push('status') }],
      lookupCommand: (name) => (channelNames.has(name) ? { name, handler: () => undefined } : undefined),
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return true;
      },
      runDirectShell: (command) => shells.push(command),
      ...(withOrigin ? { sessionOriginOf: (sessionId: string) => (sessionId === 's1' ? origin : undefined) } : {}),
    });
    const focusBusy = (): void => {
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    };
    const focusIdle = (): void => {
      rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true);
    };
    return { ...rig, runs, shells, dispatched, focusBusy, focusIdle };
  }

  it('委派来源 + 子代理任务在飞：普通消息提交被拒 → error 行 + 草稿全量保留 + onSubmit 不触发（修前红：用户轮直注子会话、污染子代理上下文）', () => {
    const { io, backend, calls, focusBusy, pump } = ownedRig('delegation');
    focusBusy();
    io.emitInput('直接插一句');
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]); // 不入子会话
    expect(io.bytes).toContain(READONLY_TEXT);
    expect(io.bytes).toContain('✗'); // error 档符号
    expect(draftTextOf(backend)).toBe('直接插一句'); // 草稿保留不清稿
  });

  it('B1 只读门判类：查看 / 切出 / 退出类已注册命令真实键入全放行（/sessions /status /history /help /exit）；普通文本 / /compact / 未注册词 / !直达 / Tab 候跑全拦', async () => {
    const { io, backend, runs, shells, dispatched, calls, focusBusy, pump } = ownedRig('delegation');
    focusBusy();
    // 放行组：查看 / 切出类命令真实键入回车（/exit 置后验证——R91 ② 退出成立后关闭期全吞后续输入）
    for (const cmd of ['/sessions\r', '/status\r', '/history\r', '/help\r']) {
      io.bytes = '';
      io.emitInput(cmd);
      pump();
      await Promise.resolve();
      expect(io.bytes).not.toContain(`✗ ${READONLY_TEXT}`); // 放行命令不触发只读错误行（R70×R36 空稿禁用占位仍正常渲染）
      expect(draftTextOf(backend)).toBe('');
    }
    expect(dispatched).toEqual(['/sessions', '/history', '/help']);
    expect(runs).toEqual(['status']);
    expect(calls.submitted).toEqual([]);
    // 拦截组：/compact（写/变会话命令）、/claer（未注册词，先报只读不报未识别）、!ls（直达）、Tab 候跑
    io.bytes = '';
    io.emitInput('/compact\r');
    pump();
    expect(io.bytes).toContain(READONLY_TEXT);
    expect(draftTextOf(backend)).toBe('/compact');
    expect(dispatched).toEqual(['/sessions', '/history', '/help']);
    io.emitInput('\x15');
    io.bytes = '';
    io.emitInput('/claer\r');
    pump();
    expect(io.bytes).toContain(READONLY_TEXT);
    expect(io.bytes).not.toContain('未识别命令');
    expect(draftTextOf(backend)).toBe('/claer');
    io.emitInput('\x15');
    io.bytes = '';
    io.emitInput('!ls\r');
    pump();
    expect(io.bytes).toContain(READONLY_TEXT);
    expect(shells).toEqual([]);
    expect(draftTextOf(backend)).toBe('ls'); // R64：`!` 已吸收为 bashMode，正文留 'ls'
    expect(bashModeOf(backend)).toBe(true);
    io.emitInput('\x15'); // 清正文
    io.emitInput('\x7f'); // 行首退格退 bashMode（R64）——翻转 rebuildFooter 重画含陈瞬时行
    pump();
    io.bytes = '';
    io.emitInput('候跑文');
    io.emitInput('\t');
    pump();
    expect(io.bytes).toContain(READONLY_TEXT);
    expect(calls.submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('候跑文');
    // 退出类放行（收尾验证——R91 ② 退出成立后关闭期全吞后续输入）
    io.emitInput('\x15');
    io.bytes = '';
    io.emitInput('/exit\r');
    pump();
    await Promise.resolve();
    expect(io.bytes).not.toContain(`✗ ${READONLY_TEXT}`);
    expect(draftTextOf(backend)).toBe('');
    expect(calls.quit).toBe(1);
  });

  it('门射程：ctrl+c 打断仍可达（「打断永可达」）；空稿 enter 零反馈', () => {
    const { io, calls, focusBusy, pump } = ownedRig('delegation');
    focusBusy();
    io.emitInput('\x03'); // 稿空 + 忙态 = 打断——只读门不拦
    pump();
    expect(calls.interrupted).toEqual(['s1']);
    io.bytes = '';
    io.emitInput('\r'); // 空稿 enter：不报只读（无提交意图零反馈）
    pump();
    expect(io.bytes).not.toContain(READONLY_TEXT);
  });

  it('【/notify-test 命令面核定】受控子会话只读态下不入 R36 正向封闭白名单即照拦（结构锁：白名单不加；行为锁：error 行 + 草稿保留 + 命令体不执行）', () => {
    // 07 篇 L282 落码注：「受控子会话只读态下不入 R36 正向封闭白名单即照拦」——白名单是结构锁
    // （Wave 2 二轮冷读 #1），本批不加白名单、只锁「被拦」
    expect(PARENT_OWNED_ALLOWED_COMMANDS.has('notify-test')).toBe(false);
    let fired = 0;
    const rig = makeInteractive({
      localCommands: [{ name: 'notify-test', description: '发一条测试桌面通知', run: () => void (fired += 1) }],
      sessionOriginOf: (sessionId) => (sessionId === 's1' ? 'delegation' : undefined),
    });
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true); // 子代理任务在飞
    rig.io.bytes = '';
    rig.io.emitInput('/notify-test\r');
    rig.pump();
    expect(rig.io.bytes).toContain(`✗ ${READONLY_TEXT}`);
    expect(fired).toBe(0); // 命令体不执行
    expect(draftTextOf(rig.backend)).toBe('/notify-test'); // 草稿保留
    // 对照：同命令在非受控会话（普通对话在飞）照常执行——不入任务门（R27 映射缺省 true）
    const plain = makeInteractive({
      localCommands: [{ name: 'notify-test', description: '发一条测试桌面通知', run: () => void (fired += 1) }],
    });
    plain.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    plain.io.bytes = '';
    plain.io.emitInput('/notify-test\r');
    plain.pump();
    expect(plain.io.bytes).not.toContain('在任务进行中不可用');
    expect(fired).toBe(1);
    // 带参形：用法 fail-loud、不执行、不穿透进消息（与 /exit 同律）
    plain.io.bytes = '';
    plain.io.emitInput('/notify-test now\r');
    plain.pump();
    expect(fired).toBe(1);
    expect(plain.io.bytes).toContain('/notify-test 不带参数（');
    expect(plain.calls.submitted).toEqual([]);
  });

  it('非委派来源不受影响（普通对话在飞照常提交）；委派但任务已收场不拦（已完成子会话可作普通对话续写）；trigger 来源只标不拦', () => {
    const plain = ownedRig('conversation');
    plain.focusBusy();
    plain.io.emitInput('普通会话在飞照常发');
    plain.io.emitInput('\r');
    plain.pump();
    expect(plain.calls.submitted).toEqual([['s1', '普通会话在飞照常发']]);
    expect(plain.io.bytes).not.toContain(READONLY_TEXT);
    // 委派来源——任务收场后门开
    const owned = ownedRig('delegation');
    owned.focusBusy();
    owned.focusIdle();
    owned.io.emitInput('续写已完成子会话');
    owned.io.emitInput('\r');
    owned.pump();
    expect(owned.calls.submitted).toEqual([['s1', '续写已完成子会话']]);
    expect(owned.io.bytes).not.toContain(READONLY_TEXT);
    // trigger 无头会话——清单同标但只读门只辖委派来源
    const trig = ownedRig('trigger');
    trig.focusBusy();
    trig.io.emitInput('触发会话直输');
    trig.io.emitInput('\r');
    trig.pump();
    expect(trig.calls.submitted).toEqual([['s1', '触发会话直输']]);
    expect(trig.io.bytes).not.toContain(READONLY_TEXT);
  });

  it('退避窗内同口径（focusedTaskRunning 三读——agent_end failed 后在飞净计数归零、run 未终态仍只读；切焦往返后仍合）', () => {
    const { io, backend, calls, focusBusy, pump } = ownedRig('delegation');
    focusBusy();
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '网络' } }, true);
    backend.onEnvelope(
      { sessionId: 's1', event: { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: Date.now() + 5_000 } },
      true,
    );
    backend.onRepaint('s2', [], null); // 切走再切回——任务行重建路径同口径
    backend.onRepaint('s1', [], null);
    io.emitInput('退避窗内直输');
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]);
    expect(io.bytes).toContain(READONLY_TEXT);
    // 终态揭示后门开
    backend.onEnvelope({ sessionId: 's1', event: { type: 'retry_wait_end', outcome: 'exhausted' } }, true);
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', '退避窗内直输']]);
  });

  it('注入缺席 = 门缺席（旧装配零扰动——origin 读面不在场不虚拦）；应答车窗恒放行（应答非提交）', () => {
    const absent = ownedRig('delegation', false);
    absent.focusBusy();
    absent.io.emitInput('无注入照常');
    absent.io.emitInput('\r');
    absent.pump();
    expect(absent.calls.submitted).toEqual([['s1', '无注入照常']]);
    expect(absent.io.bytes).not.toContain(READONLY_TEXT);
  });

  it('Wave 7 泳道 1（R181 / R179 / R186 × R36 同门）：受控子代理运行中 /rename（写会话题）、/fork、/cd（铸新会话——任务门 false 且不在白名单）被只读门拦并保稿；/new 属切出类白名单放行（切焦不打断子代理 run）', () => {
    const runs: string[] = [];
    const dispatched: string[] = [];
    const channelNames = new Set(['rename', 'sessions']);
    const rig = makeInteractive({
      localCommands: [
        { name: 'fork', description: '探针', availableDuringTask: false, run: () => runs.push('fork') },
        { name: 'cd', description: '探针', availableDuringTask: false, run: () => runs.push('cd') },
        { name: 'new', description: '探针', run: () => runs.push('new') },
      ],
      lookupCommand: (name) => (channelNames.has(name) ? { name, handler: () => undefined } : undefined),
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return true;
      },
      sessionOriginOf: (sessionId: string) => (sessionId === 's1' ? 'delegation' : undefined),
    });
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    // 拦截组：三命令皆报只读、草稿保留、零执行零派发
    for (const cmd of ['/rename 新名\r', '/fork\r', '/fork 带名\r', '/cd /tmp\r']) {
      rig.io.emitInput('\x15'); // ctrl+u 清上一条被拒的留稿（草稿保留的反面即此）
      rig.io.bytes = '';
      rig.io.emitInput(cmd);
      rig.pump();
      expect(rig.io.bytes).toContain(READONLY_TEXT);
      expect(draftTextOf(rig.backend)).toBe(cmd.trim()); // 草稿保留不清稿
    }
    expect(runs).toEqual([]);
    expect(dispatched).toEqual([]);
    // 放行组：/new 在白名单（切出类）——真实执行、清稿
    rig.io.emitInput('\x15'); // 清稿（ctrl+u）
    rig.pump();
    rig.io.bytes = '';
    rig.io.emitInput('/new\r');
    rig.pump();
    expect(rig.io.bytes).not.toContain(READONLY_TEXT);
    expect(runs).toEqual(['new']);
    expect(draftTextOf(rig.backend)).toBe('');
  });

  it('Wave 2 二轮冷读 #1（修前红）：/plugins toggle|config、/memory、/themes、/skills 在受控子代理运行中被只读门拦并保稿；首版 16 项只读/切出/退出白名单逐项放行、写动作与幽灵词全拦', async () => {
    const allowed16 = [
      'exit',
      'quit',
      'sessions',
      'resume',
      'history',
      'status',
      'help',
      'guide',
      'diff',
      'jobs',
      'calls',
      'usage',
      'copy',
      'new',
      'debug',
      'feedback',
    ] as const;
    // 拦阻组：写盘/重载/发问命令（/plugins）、任务门 false 命令（/memory /themes）、
    // 含写 settings 开关视图（/skills）、其余写配置/会话/触发 run 命令及原白名单幽灵词
    const blockedCases = [
      { input: '/plugins toggle demo', name: 'plugins' },
      { input: '/plugins config demo', name: 'plugins' },
      { input: '/memory', name: 'memory' },
      { input: '/themes', name: 'themes' },
      { input: '/skills', name: 'skills' },
      { input: '/model', name: 'model' },
      { input: '/doors list', name: 'doors' },
      { input: '/approval status', name: 'approval' },
      { input: '/rename 新题', name: 'rename' },
      { input: '/keymap', name: 'keymap' },
      { input: '/memories', name: 'memories' },
      { input: '/hooks', name: 'hooks' },
      { input: '/mcp', name: 'mcp' },
      { input: '/agents', name: 'agents' },
      { input: '/subagents', name: 'subagents' },
    ] as const;

    const runs: string[] = [];
    const dispatched: string[] = [];
    const localSet = new Set([
      'status',
      'guide',
      'diff',
      'jobs',
      'new',
      'debug',
      'feedback',
      'themes',
      'skills',
      'model',
    ]);
    const channelSpecs = new Map<string, { name: string; availableDuringTask?: boolean }>([
      ['sessions', { name: 'sessions' }],
      ['resume', { name: 'resume' }],
      ['history', { name: 'history' }],
      ['help', { name: 'help' }],
      ['calls', { name: 'calls' }],
      ['usage', { name: 'usage' }],
      ['copy', { name: 'copy' }],
      ['plugins', { name: 'plugins', availableDuringTask: true }],
      ['memory', { name: 'memory', availableDuringTask: false }],
      ['doors', { name: 'doors', availableDuringTask: true }],
      ['approval', { name: 'approval', availableDuringTask: true }],
      ['rename', { name: 'rename', availableDuringTask: true }],
    ]);
    const rig = makeInteractive({
      localCommands: [...localSet].map((name) => ({
        name,
        description: `探针 ${name}`,
        run: () => runs.push(name),
        ...(name === 'themes' ? { availableDuringTask: false } : {}),
      })),
      lookupCommand: (name) => {
        const spec = channelSpecs.get(name);
        return spec === undefined ? undefined : { ...spec, handler: () => undefined };
      },
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return true;
      },
      sessionOriginOf: (sid) => (sid === 's1' ? 'delegation' : undefined),
    });
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);

    // 拦截组逐项实核：必被只读门拦（error 行）+ 保留草稿 + 零派发零执行
    for (const c of blockedCases) {
      rig.io.bytes = '';
      rig.io.emitInput(`${c.input}\r`);
      rig.pump();
      await Promise.resolve();
      expect(rig.io.bytes, `应被只读门拦：${c.input}`).toContain(READONLY_TEXT);
      expect(draftTextOf(rig.backend), `被拦应保稿：${c.input}`).toBe(c.input);
      rig.io.emitInput('\x15'); // ctrl+u 清稿测下一条
      rig.pump();
    }
    expect(dispatched).toEqual([]);
    expect(runs).toEqual([]);
    expect(rig.calls.submitted).toEqual([]);

    // 首版 16 项白名单逐项放行（exit / quit 退出成立后关闭期全吞后续输入〔R91 ②〕，
    // 故非退出 14 项同实例逐项核、exit / quit 各起独立受控实例核放行）
    for (const name of allowed16.filter((n) => n !== 'exit' && n !== 'quit')) {
      rig.io.bytes = '';
      rig.io.emitInput(`/${name}\r`);
      rig.pump();
      await Promise.resolve();
      expect(rig.io.bytes, `应放行：/${name}`).not.toContain(READONLY_TEXT);
      expect(draftTextOf(rig.backend), `放行应清稿：/${name}`).toBe('');
    }
    let quitTotal = 0;
    for (const exitCmd of ['exit', 'quit'] as const) {
      const exitRig = makeInteractive({
        sessionOriginOf: (sid) => (sid === 's1' ? 'delegation' : undefined),
      });
      exitRig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
      exitRig.io.bytes = '';
      exitRig.io.emitInput(`/${exitCmd}\r`);
      exitRig.pump();
      await Promise.resolve();
      expect(exitRig.io.bytes, `应放行：/${exitCmd}`).not.toContain(READONLY_TEXT);
      expect(draftTextOf(exitRig.backend), `放行应清稿：/${exitCmd}`).toBe('');
      quitTotal += exitRig.calls.quit;
    }
    expect(quitTotal).toBe(2); // exit + quit
    expect(runs).toEqual(['status', 'guide', 'diff', 'jobs', 'new', 'debug', 'feedback']);
    expect(dispatched).toEqual(['/sessions', '/resume', '/history', '/help', '/calls', '/usage', '/copy']);
  });
});

/* ---------------- R37 应答窗草稿快照与中止回收（07 §4.1 L252 批注；Wave 2 输入泳道） ---------------- */

describe('TuiBackend 应答窗草稿快照与中止回收（R37——2026-12-02 TUI 对标 Codex 批）', () => {
  interface PasteSubmission {
    text: string;
    images: readonly ImageRefContent[];
  }
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const refBlock = (n: number): ImageRefContent => ({
    type: 'image-ref',
    ref: `sha256:${String(n).repeat(64)}`,
    mimeType: 'image/png',
    bytes: PNG_BYTES.length,
  });
  /** 微任务冲刷（剪贴板读链——同文件既有助手同形） */
  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  /** 编辑器光标读取（结构化穿透同 draftTextOf） */
  const cursorOf = (backend: TuiBackend): { line: number; col: number } =>
    (
      backend as unknown as { editor: { model: { getCursor(): { line: number; col: number } } } }
    ).editor.model.getCursor();

  /** 带图受理缝的 rig */
  function imageRig() {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const rig = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images: images ?? [] }),
    });
    return { ...rig, submissions };
  }

  it('主稿带暂存图 → 应答窗开 → 应答完：稿、暂存图复原（修前红：开窗 setText("") 清稿 + stagedImages 清账——稿与图静默销毁）', async () => {
    const { io, backend, clock, submissions, pump } = imageRig();
    io.emitInput('看这张');
    pump();
    io.emitInput('\x16'); // ctrl+v 贴图（暂存 + [图片] 占位）
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    expect(before).toContain('[图片 #1]');
    const asked = backend.input('补充说明？');
    pump();
    expect(draftTextOf(backend)).toBe(''); // 应答车换稿——编辑器清空给应答
    io.emitInput('答\r');
    pump();
    await expect(asked).resolves.toBe('答');
    expect(draftTextOf(backend)).toBe(before); // 稿原样恢复
    clock.advance(1100); // R94（丙 B1 b）：应答 Enter 结算武装 1s 过渡守卫——过窗后再提交
    io.emitInput('\r'); // 提交恢复稿——图随行（占位剥除、附图在）
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]);
  });

  it('光标位复原：开窗前光标在行中，应答完后回到原位（非归尾）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('hello');
    pump();
    io.emitInput('\x1b[D\x1b[D'); // ←← 光标到 col 3
    pump();
    expect(cursorOf(backend)).toEqual({ line: 0, col: 3 });
    const asked = backend.input('问？');
    pump();
    io.emitInput('y\r');
    pump();
    await asked;
    expect(draftTextOf(backend)).toBe('hello');
    expect(cursorOf(backend)).toEqual({ line: 0, col: 3 });
  });

  it('abort 后半截回答不丢：以 `> 问句` 引用块加两换行追加到恢复后的草稿尾（修前红：残稿 setText("") 直接丢弃）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('原稿');
    pump();
    const ac = new AbortController();
    const asked = backend.input('继续吗？', { signal: ac.signal });
    pump();
    io.emitInput('半截'); // 应答车窗内敲了半截
    pump();
    ac.abort();
    await expect(asked).resolves.toBe('');
    expect(draftTextOf(backend)).toBe('原稿\n\n> 继续吗？\n\n半截');
  });

  it('空草稿 + abort 半截 → 仅引用块（无前导两换行）；多行问句逐行 `> ` 引用', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac = new AbortController();
    const asked = backend.input('第一行\n第二行', { signal: ac.signal });
    pump();
    io.emitInput('半截');
    pump();
    ac.abort();
    await asked;
    expect(draftTextOf(backend)).toBe('> 第一行\n> 第二行\n\n半截');
  });

  it('草稿以 `/` 起头：abort 回收后前置反斜杠、提交为字面文本（不派发命令——修前红：`/vim` + 回答会被当带参命令）', async () => {
    const runs: string[] = [];
    const { io, backend, calls, pump } = makeInteractive({
      localCommands: [{ name: 'vim', description: '探针', run: () => runs.push('vim') }],
      dispatchCommand: async (input) => {
        calls.dispatched.push(input);
        return false;
      },
    });
    io.emitInput('/vim');
    pump();
    const ac = new AbortController();
    const asked = backend.input('确认？', { signal: ac.signal });
    pump();
    io.emitInput('y');
    pump();
    ac.abort();
    await asked;
    expect(draftTextOf(backend)).toBe('\\/vim\n\n> 确认？\n\ny'); // 前置反斜杠转义
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(runs).toEqual([]); // 不执行命令
    expect(calls.dispatched).toEqual([]);
    expect(calls.submitted).toEqual([['s1', '\\/vim\n\n> 确认？\n\ny']]); // 反斜杠原样保留送模型（不剥）
  });

  it('草稿以 `!` 起头：abort 回收后前置反斜杠、提交为字面文本（不走 shell 直达）', async () => {
    const shells: string[] = [];
    const { io, backend, calls, pump } = makeInteractive({
      runDirectShell: (command) => shells.push(command),
    });
    io.emitInput('!ls');
    pump();
    const ac = new AbortController();
    const asked = backend.input('确认？', { signal: ac.signal });
    pump();
    io.emitInput('n');
    pump();
    ac.abort();
    await asked;
    expect(draftTextOf(backend)).toBe('\\!ls\n\n> 确认？\n\nn');
    io.emitInput('\r');
    pump();
    expect(shells).toEqual([]); // 不走 shell 直达
    expect(calls.submitted).toEqual([['s1', '\\!ls\n\n> 确认？\n\nn']]);
  });

  it('敏感应答（sensitive）的半截不回收——不把应答车掩码稿回灌进送模型的主稿', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('原稿');
    pump();
    const ac = new AbortController();
    const asked = backend.input('密钥？', { signal: ac.signal, sensitive: true });
    pump();
    io.emitInput('secret');
    pump();
    ac.abort();
    await asked;
    expect(draftTextOf(backend)).toBe('原稿'); // 敏感半截不回收
  });

  it('恢复后 ctrl+c 清稿 → undo 复原稿与图（Wave 1a 锁在新序下不翻）；窗内 ctrl+c 两击语义按 R26 ② 不变', async () => {
    const { io, backend, submissions, pump } = imageRig();
    io.emitInput('看这张');
    pump();
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    const asked = backend.input('补充说明？');
    pump();
    // 窗内 ctrl+c 首击：备注稿（半截）先清、问仍在身；次击取消提问并中断
    io.emitInput('半截');
    pump();
    io.emitInput('\x03');
    pump();
    expect(draftTextOf(backend)).toBe(''); // 首击清备注稿（R26 ②）——问仍在
    io.emitInput('\x03');
    pump();
    await expect(asked).resolves.toBe('');
    expect(draftTextOf(backend)).toBe(before); // 恢复（半截已被首击显式清——不回收）
    // 恢复后 ctrl+c 清稿 → undo → 提交 = 原稿同义（图随行）
    io.emitInput('\x03');
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bz'); // alt+z undo
    pump();
    expect(draftTextOf(backend)).toBe(before);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]);
  });

  it('FIFO 队列：两问连答——草稿只在空队退役时恢复一次；接续窗期稿不回灌', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('草稿');
    pump();
    const p1 = backend.input('一？');
    const p2 = backend.input('二？'); // 入队
    pump();
    io.emitInput('甲\r');
    pump();
    await expect(p1).resolves.toBe('甲');
    expect(draftTextOf(backend)).toBe(''); // 接续窗（二？）在场——稿未恢复
    io.emitInput('乙\r');
    pump();
    await expect(p2).resolves.toBe('乙');
    expect(draftTextOf(backend)).toBe('草稿'); // 空队退役——恢复一次
  });

  it('FIFO 队列 + 中途 abort：半截折入快照、接续窗照开、空队退役时恢复稿 + 引用块', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('草稿');
    pump();
    const ac = new AbortController();
    const p1 = backend.input('一？', { signal: ac.signal });
    const p2 = backend.input('二？');
    pump();
    io.emitInput('半截');
    pump();
    ac.abort();
    await expect(p1).resolves.toBe('');
    expect(draftTextOf(backend)).toBe(''); // 接续窗在场（二？）——稿未恢复
    io.emitInput('乙\r');
    pump();
    await expect(p2).resolves.toBe('乙');
    expect(draftTextOf(backend)).toBe('草稿\n\n> 一？\n\n半截');
  });

  it('appendRecoveredAnswer 纯函数：命令形稿转义（行首直接 `/` 且命令名不含 `/`、行首直接 `!`——对标同判）/ 路径起手与行首空白稿不转义 / 已转义稿不双转义 / 问句控制符剥除 / 512 字节帽尾加 …', () => {
    expect(appendRecoveredAnswer(['/vim'], '问', '答')).toEqual(['\\/vim', '', '> 问', '', '答']); // 命令形——行首前置反斜杠
    expect(appendRecoveredAnswer(['!ls'], '问', '答')).toEqual(['\\!ls', '', '> 问', '', '答']);
    // 非命令形不转义（对标 inline_input.rs:36-38 同判）：路径起手的命令名含 `/`、行首空白稿——
    // R06 下本就不视为命令，稿面照原样送模型
    expect(appendRecoveredAnswer(['/usr/bin/env FOO=1'], '问', '答')[0]).toBe('/usr/bin/env FOO=1');
    expect(appendRecoveredAnswer(['  /vim', 'x'], '问', '答')).toEqual(['  /vim', 'x', '', '> 问', '', '答']);
    expect(appendRecoveredAnswer(['\\!ls'], '问', '答')).toEqual(['\\!ls', '', '> 问', '', '答']); // `\` 起手非命令——原样
    expect(appendRecoveredAnswer([''], 'a\x1b[2Jb\x07c', '答')).toEqual(['> a [2Jb c', '', '答']); // C0 / ESC 剥成空格
    const long = appendRecoveredAnswer([''], '问'.repeat(400), '答')[0] ?? '';
    expect(long.endsWith('…')).toBe(true);
    expect(Buffer.byteLength(long, 'utf8')).toBeLessThanOrEqual(512);
    // M4：裸 `/` 与 `/ foo` 不是命令尝试（parseSlashCommandName 单源）——不误前置 `\`
    expect(appendRecoveredAnswer(['/'], '问', '答')).toEqual(['/', '', '> 问', '', '答']);
    expect(appendRecoveredAnswer(['/ foo'], '问', '答')).toEqual(['/ foo', '', '> 问', '', '答']);
    // M3：带暂存图混合稿定位跳过前导 `[图片]` 占位行后的首个有效内容行并转义（保留前面占位行）
    expect(appendRecoveredAnswer(['[图片 #1]', '!ls'], '问', '答', true)).toEqual([
      '[图片 #1]',
      '\\!ls',
      '',
      '> 问',
      '',
      '答',
    ]);
    expect(appendRecoveredAnswer(['[图片 #1]', '/vim'], '问', '答', true)).toEqual([
      '[图片 #1]',
      '\\/vim',
      '',
      '> 问',
      '',
      '答',
    ]);
    expect(appendRecoveredAnswer(['[图片 #1]', '!ls'], '问', '答', false)).toEqual([
      '[图片 #1]',
      '!ls',
      '',
      '> 问',
      '',
      '答',
    ]);
  });

  it('M3/M4 端到端：带暂存图 `[图片]\\n!ls` 与 `[图片]\\n/vim` 中止回收后提交送模型不触发 shell/命令；裸 `/` 与 `/ foo` 回收不误加 `\\`', async () => {
    const shells: string[] = [];
    const runs: string[] = [];
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      localCommands: [{ name: 'vim', description: '探针', run: () => runs.push('vim') }],
      runDirectShell: (command) => shells.push(command),
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images: images ?? [] }),
    });
    // ① `[图片]\n!ls` 回收后提交不进 shell 直达
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a!ls');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n!ls');
    const ac1 = new AbortController();
    const p1 = backend.input('确认？', { signal: ac1.signal });
    pump();
    io.emitInput('半截1');
    pump();
    ac1.abort();
    await p1;
    expect(draftTextOf(backend)).toBe('[图片 #1]\n\\!ls\n\n> 确认？\n\n半截1');
    io.emitInput('\r');
    pump();
    expect(shells).toEqual([]);
    expect(submissions[0]).toEqual({ text: '\\!ls\n\n> 确认？\n\n半截1', images: [refBlock(1)] });

    // ② `[图片]\n/vim` 回收后提交不触发命令
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a/vim');
    pump();
    const ac2 = new AbortController();
    const p2 = backend.input('确认？', { signal: ac2.signal });
    pump();
    io.emitInput('半截2');
    pump();
    ac2.abort();
    await p2;
    expect(draftTextOf(backend)).toBe('[图片 #1]\n\\/vim\n\n> 确认？\n\n半截2');
    io.emitInput('\r');
    pump();
    expect(runs).toEqual([]);
    expect(submissions[1]).toEqual({ text: '\\/vim\n\n> 确认？\n\n半截2', images: [refBlock(2)] });

    // ③ 裸 `/` 与 `/ foo` 回收不前置 `\`
    io.emitInput('/');
    pump();
    const ac3 = new AbortController();
    const p3 = backend.input('确认？', { signal: ac3.signal });
    pump();
    io.emitInput('半截3');
    pump();
    ac3.abort();
    await p3;
    expect(draftTextOf(backend)).toBe('/\n\n> 确认？\n\n半截3');
    io.emitInput('\x03'); // 清稿
    pump();
    io.emitInput('/ foo');
    pump();
    const ac4 = new AbortController();
    const p4 = backend.input('确认？', { signal: ac4.signal });
    pump();
    io.emitInput('半截4');
    pump();
    ac4.abort();
    await p4;
    expect(draftTextOf(backend)).toBe('/ foo\n\n> 确认？\n\n半截4');
  });
});

describe('TuiBackend /status · /debug · /skills 副屏装配（07 §4.1 命令面增补批）', () => {
  const STATUS_DATA = {
    version: '0.2.0',
    model: 'faux/test-model',
    modelCount: 3,
    // 模型凭证态（ob-2——StatusPanelData 新增必填位；态可入面锁样点）
    modelCredential: 'ready' as const,
    sessionId: SESSION,
    cwdLabel: 'berry-agent',
    turns: 7,
    dataDir: '/tmp/berry-home',
    theme: 'dark',
    env: [
      { key: 'BERRY_AGENT_MODEL', value: null },
      { key: 'BERRY_AGENT_DATA_DIR', value: '/tmp/berry-home' },
      { key: 'BERRY_AGENT_LOG_LEVEL', value: 'debug' },
    ],
  };
  const DEBUG_DATA = {
    daemonLogPath: '/tmp/berry-home/serve/daemon.log',
    daemonLogTail: ['daemon 启动', 'token 回执：Bearer tok_secret123'],
    logLevel: 'debug',
    settingsKeys: ['theme'],
    settingsWarnings: ['theme 坏值 warn 样点'],
    sqlitePath: '/tmp/berry-home/agent.db',
    pluginIds: ['core:skills'],
  };
  const SKILLS = [
    { name: 'commit-style', description: '提交信息风格', layer: 'project', hidden: false },
    { name: 'dataviz', description: '图表建议', layer: 'user', hidden: true },
  ];

  /** 同步直出档装配（R7 组同形） */
  function rig(options: Partial<TuiBackendOptions> = {}) {
    const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
      onQuit: () => {
        calls.quit += 1;
      },
      ...options,
    });
    io.reset(); // start 编舞字节不计入
    return { io, backend, calls };
  }

  it('openStatus 编舞：主屏出屏 → 副屏进 → 状态首帧；开屏锚顶（首段在场尾段缺席）', () => {
    const { io, backend } = rig();
    expect(backend.openStatus(STATUS_DATA)).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE); // 进序：主屏挂起出屏串在前
    expect(io.frames[1]).toBe(ALT_ENTER); // 副屏 Engine 进屏
    expect(io.bytes).toContain('◉ 状态汇总 · 会话 sess-aaa'); // 头行（短 id）
    // 开屏锚顶：行集 14 行超视口（10 行终端）——首段「── 运行时 ──」在场而
    // 尾行 env LOG_LEVEL 缺席（贴尾回看器语义会只显末段）
    expect(io.bytes).toContain('── 运行时 ──');
    expect(io.bytes).not.toContain('BERRY_AGENT_LOG_LEVEL');
  });

  it('【44 轮件 C → R87 翻档】窄终端开屏：工作区全路径不截断、按词折对齐值列入帧（中段截断形退役——07 篇 L293 R87 批注）', () => {
    const io = new MemoryTerminalIO(40, 24);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    io.reset();
    expect(backend.openStatus({ ...STATUS_DATA, cwdFull: '/Users/alice/work/very/deep/nested/berry-agent' })).toBe(
      true,
    );
    // 40 列 → 工作区行折多视觉行：各续行自值列起、拼接 == 原路径；截断形 `/Users/…/` 不在场
    const rows = io.bytes.split(/\x1b\[\d+;\d+H/).map((row) => stripAnsi(row).trimEnd());
    const frame = rows.join('\n');
    expect(frame).not.toContain('/Users/…/'); // 中段截断形退役
    const wsStart = rows.findIndex((line) => line.includes('工作区:'));
    const wsEnd = rows.findIndex((line, i) => i > wsStart && line.includes('轮次:'));
    const pathRows = rows.slice(wsStart, wsEnd);
    expect(pathRows.length).toBeGreaterThan(1); // 折多视觉行
    // 滚动条 thumb 列（┃——内容溢出视口让 1 列）先剔再拼接：首行剥标签 span、续行剥缩进
    const clean = (line: string): string => line.replace(/┃/g, '').trim();
    const joined = pathRows.map((line, i) => (i === 0 ? clean(line.replace(/^.*?工作区:/, '')) : clean(line))).join('');
    expect(joined).toBe('/Users/alice/work/very/deep/nested/berry-agent'); // 不截断不丢字
    for (const line of rows) expect(stringWidth(line)).toBeLessThanOrEqual(40);
  });

  it('openDebug 编舞：调试首帧；daemon.log 尾快照 token 形掩码（明文恒不在场）', () => {
    // 行集 15 行超 10 行终端视口——高终端（24 行）使尾快照段入首帧（锚顶律
    // 由 openStatus 组同形锁定，本组聚焦掩码呈现）
    const io = new MemoryTerminalIO(COLS, 24);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    io.reset();
    expect(backend.openDebug(DEBUG_DATA)).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('◉ 调试信息'); // 头行（⚙→◉ 图标收敛批）
    expect(io.bytes).toContain('serve/daemon.log'); // 路径行
    expect(io.bytes).toContain('Bearer ****'); // 掩码形在场
    expect(io.bytes).not.toContain('tok_secret123'); // 明文恒不入面（04 §7 敏感件纪律）
    expect(io.bytes).toContain('core:skills'); // 插件清单行
  });

  it('openSkills 编舞：清单首帧（计数头 + 光标行 + 隐藏标记）', () => {
    const { io, backend } = rig();
    expect(backend.openSkills(SKILLS, () => 'BACKFILL')).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('◆ 技能清单 · 2 个'); // 头行（✦→◆ 图标收敛批——picker 形记号）
    expect(io.bytes).toContain('› commit-style'); // 首行光标
    expect(io.bytes).toContain('隐 · user'); // 隐藏件标记（含入不滤）
  });

  it('openSkills enter 回填：先收副屏再回填输入框（不执行——无提交流）', () => {
    const { io, backend, calls } = rig();
    backend.openSkills(SKILLS, (index) => (index === 0 ? 'BACKFILL-FIRST' : 'BACKFILL-SECOND'));
    io.emitInput('\x1b[B'); // ↓——光标到第二行（dataviz；可能产重绘帧）
    io.reset(); // 只断言 enter 编舞
    io.emitInput('\r'); // enter——选定回填
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).toContain('BACKFILL-SECOND'); // 回填文本入编辑器（首帧固定区）
    expect(calls.submitted).toEqual([]); // 回填不执行——提交与否归用户
  });

  it('三面与既有副屏互斥（单值备屏律）；收后可开', () => {
    const { io, backend } = rig();
    backend.openHelp([]);
    io.reset();
    expect(backend.openStatus(STATUS_DATA)).toBe(false);
    expect(backend.openDebug(DEBUG_DATA)).toBe(false);
    expect(backend.openSkills(SKILLS, () => '')).toBe(false);
    expect(io.bytes).toBe(''); // 拒开零写出
    backend.collapseAltScreen();
    expect(backend.openStatus(STATUS_DATA)).toBe(true); // 收后可开
  });

  it('副屏内 Ctrl+C：只读 viewer 收屏不打断（R157 定值——onInterrupt 未调、主屏复起）', () => {
    const { io, backend, calls } = rig();
    backend.openStatus(STATUS_DATA);
    io.reset();
    io.emitInput('\x03');
    expect(calls.interrupted).toEqual([]);
    expect(backend.lifecycle).toBe('running');
  });
});

describe('TuiBackend /themes · /diff 副屏装配 + 主题切换面（/themes 批——R2 挂账解挂 + 命令面增补批）', () => {
  const THEME_ENTRIES = [
    { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false },
    { name: 'dark', detail: '内置暗色', broken: false },
    { name: 'light', detail: '内置亮色', broken: false },
    { name: 'my-theme', detail: '自定义（themes/<名>.json）', broken: true },
  ];

  /** /thinking 七档条目（2026-09-17 会话档位切换面批 F1——词序同 THINKING_LEVELS） */
  const THINKING_ENTRIES = [
    { level: 'off', detail: '关闭思考' },
    { level: 'minimal', detail: '极简思考' },
    { level: 'low', detail: '低强度思考' },
    { level: 'medium', detail: '中强度思考' },
    { level: 'high', detail: '高强度思考' },
    { level: 'xhigh', detail: '超高强度思考' },
    { level: 'max', detail: '最大思考' },
  ];

  /** /permissions 权限档三档条目（2026-09-17 F2 批 /sandbox 行集承袭——词序同 SANDBOX_MODES；R39 起由统一权限弹层承载） */
  const SANDBOX_ENTRIES = [
    { mode: 'read-only', detail: '只读——写与执行全拒' },
    { mode: 'workspace-write', detail: '工作区可写——越界写直接拒绝' },
    { mode: 'danger', detail: '无沙箱——任何命令直跑宿主' },
  ];

  /** 审批策略行（R39——host 侧 session-tier-copy 单源合成后注入；本件只呈现不拼装，测试给探针串） */
  const APPROVAL_LINE = '审批策略：ask · 预设 conservative / balanced / open';

  const DIFF_MESSAGES = [
    {
      type: 'assistant',
      toolCalls: [
        {
          type: 'toolCall',
          toolCallId: 't1',
          toolName: 'edit',
          arguments: JSON.stringify({ patch: '*** Update File: src/a.ts\n+hi\n' }),
        },
      ],
    },
    { type: 'toolResult', toolCallId: 't1' },
  ];

  function rig(options: Partial<TuiBackendOptions> = {}, rows: number = ROWS) {
    const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
    const { io, backend } = makeBackend(
      {
        sessionId: SESSION,
        onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
        onQuit: () => {
          calls.quit += 1;
        },
        ...options,
      },
      rows,
    );
    io.reset();
    return { io, backend, calls };
  }

  it('openThemes 编舞：主屏出屏 → 副屏进 → 主题首帧（overlay 标题 + (current) 后缀 + 坏文件 ⚠）', () => {
    const { io, backend } = rig({}, 20);
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('选择主题');
    expect(screen).not.toContain('◆ 主题切换');
    expect(screen).toContain('dark (current)'); // 当前档 (current) 后缀（B8 / R165）
    expect(screen).toContain('⚠'); // 坏文件条目标注
  });

  it('openThemes enter 选定：先收副屏再回调（选定名透传——SessionPicker 同序律）', () => {
    const { io, backend } = rig();
    const selected: string[] = [];
    backend.openThemes(THEME_ENTRIES, 'auto', (name) => selected.push(name));
    io.emitInput('\x1b[B'); // ↓ → dark
    io.reset();
    io.emitInput('\r'); // enter 选定
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(selected).toEqual(['dark']);
  });

  it("openThemes 'ctrl+y' 复制主题名（56 轮件 3 + 甲 F1）：OSC 52 写出（copyToClipboard 单源）+ 收屏后 notify 回执", () => {
    const { io, backend } = rig({ escapeWindowMs: 0 });
    backend.openThemes(THEME_ENTRIES, 'dark', () => {});
    io.reset();
    io.emitInput('\x19'); // ctrl+y = 复制在选主题名（光标预选现档 dark——48C 预选律）
    // 剪贴板写链：nativeClipboardSpawn seam 缺席（makeBackend 零真进程纪律）
    // → 测试环境无 TMUX → 第①层裸 OSC 52 直写（字节形 = buildOsc52Copy 真源）
    expect(io.bytes).toContain(buildOsc52Copy('dark'));
    // notify 回执副屏期走 suspendedTransients 缓冲——主屏零双显、收屏补吐
    expect(io.bytes).not.toContain('已复制主题名');
    expect(backend.lifecycle).toBe('suspended'); // 复制不收副屏（面板驻留）
    io.emitInput('\x1b'); // Esc 收屏 → resumeMain 补吐回执（「已复制最近一条回复」同族词面）
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).toContain('已复制主题名：dark');
  });

  it('副屏输入补帧（mp-5 家族修·修前红）：openThemes ↓ 后光标移动帧落地——修前输入零帧，光标变更肉眼不可见', () => {
    const { io, backend } = rig();
    backend.openThemes(THEME_ENTRIES, 'auto', () => {});
    io.reset(); // 清进屏序与首帧（首帧已含 dark 行）——聚焦输入补帧
    io.emitInput('\x1b[B'); // ↓ auto → dark（面板光标态变更）
    expect(io.frames.length).toBeGreaterThan(0); // 修前红：输入只转发不请帧——零新帧
    expect(io.frames.join('')).toContain('›'); // 光标标记移上新行（diff 帧写变更格）
  });

  it('openThinking 编舞：主屏出屏 → 副屏进 → 档位首帧（overlay 标题 + (current) + 页脚「下一轮对话起生效」说明）', () => {
    const { io, backend } = rig({}, 16);
    expect(backend.openThinking(THINKING_ENTRIES, 'medium', () => {})).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('深度思考');
    expect(screen).toContain('7 级');
    expect(screen).not.toContain('◆ 深度思考');
    expect(screen).toContain('medium (current)'); // 当前档 (current) 后缀（B8 / R165）
    expect(screen).toContain('下一轮对话起生效'); // 生效语义提示（页脚 note）
    expect(screen).toContain('部分模型不支持'); // 诚实句（S3）
  });

  it('openThinking current 缺席 = 零 (current) 锚（诚实无锚——boot 未设且无切档事件；乙 F3）', () => {
    const { io, backend } = rig();
    expect(backend.openThinking(THINKING_ENTRIES, undefined, () => {})).toBe(true);
    expect(stripAnsi(io.bytes)).not.toContain('(current)');
  });

  it('openThinking enter 选定：先收副屏再回调（档位词透传——SessionPicker 同序律）+ 与主题面互斥', () => {
    const { io, backend } = rig();
    const selected: string[] = [];
    backend.openThinking(THINKING_ENTRIES, 'off', (level) => selected.push(level));
    io.emitInput('\x1b[B'); // ↓ → minimal
    io.reset();
    io.emitInput('\r'); // enter 选定
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(selected).toEqual(['minimal']);
    // 单值备屏律：收屏后可再开主题面（互斥位已释放）
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(true);
  });

  // —— /permissions 统一权限弹层（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1 L288
  // R39 批注：标题式「更新模型权限」+ 权限档三档 + 当前项「（当前）」文本标记 +
  // 审批策略行与预设 + 页脚 enter 选定 · esc 返回；/sandbox 降为其隐藏别名，
  // 原 openSandbox 退场）
  it('openPermissions 编舞：主屏出屏 → 副屏进 → 首帧（标题「更新模型权限」+ 三档行 + (current) + danger 警示语 + 审批策略/预设两行 + 页脚 enter 选定/esc 返回）', () => {
    const { io, backend } = rig({}, 16);
    expect(backend.openPermissions(SANDBOX_ENTRIES, 'workspace-write', APPROVAL_LINE, () => {})).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('更新模型权限'); // 标题式头行（无 ◆，B8 overlay 形）
    expect(screen).not.toContain('◆ 更新模型权限');
    expect(screen).toContain('workspace-write (current)'); // 当前项 (current) 后缀（B8 / R165）
    expect(screen).toContain('直跑宿主'); // danger 行警示语（07 L322 钉死句不动）
    expect(screen).toContain('审批策略：ask'); // 审批策略行与预设拆两行（B8）
    expect(screen).toContain('预设 conservative / balanced / open');
    expect(screen).toContain('enter 选定');
    expect(screen).toContain('esc 返回');
    expect(screen).toContain('即刻生效于后续工具调用');
  });

  it('openPermissions current 缺席 = 零 (current) 锚（诚实无锚——boot 未设且无切档事件；乙 F3）', () => {
    const { io, backend } = rig();
    expect(backend.openPermissions(SANDBOX_ENTRIES, undefined, APPROVAL_LINE, () => {})).toBe(true);
    expect(stripAnsi(io.bytes)).not.toContain('(current)');
  });

  it('openPermissions enter 选定：先收副屏再回调（档位词透传——SessionPicker 同序律）+ 与主题面互斥', () => {
    const { io, backend } = rig();
    const selected: string[] = [];
    backend.openPermissions(SANDBOX_ENTRIES, 'read-only', APPROVAL_LINE, (mode) => selected.push(mode));
    io.emitInput('\x1b[B'); // ↓ → workspace-write
    io.reset();
    io.emitInput('\r'); // enter 选定
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(selected).toEqual(['workspace-write']);
    // 单值备屏律：收屏后可再开主题面（互斥位已释放）
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(true);
  });

  // —— `/tui` 屏幕模式选择器（屏幕模型 B10 第二笔——设计稿 §7.4 L321 / §10 B10）
  it('openTuiModePicker 编舞：主屏出屏 → 副屏进 → 首帧（标题 + scrollback/fullscreen + (current) + 脚注 + 退路说明）；副屏占用返 false', () => {
    const { io, backend } = rig({}, 20);
    expect(backend.openTuiModePicker(false, () => {})).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('下次启动的 TUI 模式');
    expect(screen).toContain('scrollback (current)');
    expect(screen).toContain('fullscreen');
    expect(screen).not.toContain('fullscreen (current)');
    expect(screen.replace(/\s+/g, '')).toContain('屏幕阅读器与终端原生查找用户的正式退路');
    expect(screen).toContain('重启后生效；启动旗标仍优先');
    // 副屏占用再开返 false（双向互斥律）
    expect(backend.openTuiModePicker(true, () => {})).toBe(false);
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(false);
  });

  it('【修前红·cr2 MINOR-2 续】openTuiModePicker 可选 notice 按承载模式单落位：inline 只在选择器帧内（零 notify）；owned 只发转录区 warn（选择器帧不带提示）；缺席两模式零提示零 notify；占用拒开时提示不落位', () => {
    const NOTICE = 'settings.json 格式异常——当前标注可能已过期，本次选定不会保存（修复该文件后重试）';
    const squashText = (text: string): string => stripAnsi(text).replace(/\s+/g, ''); // notify 行按宽折行——去空白比对

    // inline（1049 副屏承载）：提示只落选择器帧内（标题下、行集之前）；零 notify、无级标行形
    {
      const { io, backend } = rig({}, 20);
      const notifySpy = vi.spyOn(backend, 'notify');
      expect(backend.openTuiModePicker(false, () => {}, NOTICE)).toBe(true);
      const screen = stripAnsi(io.bytes);
      expect(screen.indexOf(NOTICE)).toBeGreaterThan(screen.indexOf('下次启动的 TUI 模式'));
      expect(screen.indexOf('scrollback (current)')).toBeGreaterThan(screen.indexOf(NOTICE));
      expect(screen).toContain('重启后生效；启动旗标仍优先');
      expect(screen).not.toContain('⚠');
      expect(notifySpy).not.toHaveBeenCalled();
      // 占用中——notice 缺席形同律拒开，零 notify
      expect(backend.openTuiModePicker(false, () => {}, undefined)).toBe(false);
      expect(notifySpy).not.toHaveBeenCalled();
      notifySpy.mockRestore();
      io.emitInput('q');
    }
    // inline 缺席：零提示行
    {
      const { io, backend } = rig({}, 20);
      expect(backend.openTuiModePicker(false, () => {})).toBe(true);
      expect(stripAnsi(io.bytes)).not.toContain('当前标注可能已过期');
      io.emitInput('q');
    }
    // owned（底部区承载）：只发转录区 notify warn 恰 1 条（选择器标题之前）；选择器帧不带提示
    {
      const rigOwned = makeModeRig('owned', {}, 24);
      const notifySpy = vi.spyOn(rigOwned.backend, 'notify');
      expect(rigOwned.backend.openTuiModePicker(false, () => {}, NOTICE)).toBe(true);
      rigOwned.pump();
      expect(notifySpy).toHaveBeenCalledTimes(1);
      expect(notifySpy).toHaveBeenCalledWith(NOTICE, { level: 'warn' });
      const flat = squashText(rigOwned.io.bytes);
      const warnAt = flat.indexOf(squashText(`⚠ ${NOTICE}`));
      const titleAt = flat.indexOf(squashText('下次启动的 TUI 模式'));
      expect(warnAt).toBeGreaterThanOrEqual(0);
      expect(titleAt).toBeGreaterThan(warnAt); // warn 行先于选择器标题
      expect(flat.indexOf(squashText(NOTICE), titleAt)).toBe(-1); // 选择器帧不带提示（标题之后零出现）
      expect(countOf(rigOwned.io.bytes, '\x1b[?1049h')).toBe(0);
      notifySpy.mockRestore();
      rigOwned.io.emitInput('q');
      rigOwned.pump();
      rigOwned.backend.stop();
    }
    // owned 缺席：零提示零 notify；占用拒开（/model 在场）时提示不落位
    {
      const rigOwned = makeModeRig('owned', {}, 24);
      const notifySpy = vi.spyOn(rigOwned.backend, 'notify');
      expect(rigOwned.backend.openTuiModePicker(false, () => {})).toBe(true);
      rigOwned.pump();
      expect(stripAnsi(rigOwned.io.bytes)).not.toContain('当前标注可能已过期');
      expect(notifySpy).not.toHaveBeenCalled();
      rigOwned.io.emitInput('q');
      rigOwned.pump();
      expect(
        rigOwned.backend.openModelPicker([{ spec: 'zai/glm-5', provider: 'zai', model: 'glm-5' }], undefined, () => {}),
      ).toBe(true);
      rigOwned.pump();
      expect(rigOwned.backend.openTuiModePicker(false, () => {}, NOTICE)).toBe(false); // 占用拒开
      expect(notifySpy).not.toHaveBeenCalled(); // 提示随开窗落位——未开窗不发
      notifySpy.mockRestore();
      rigOwned.backend.stop();
    }
  });

  it('【修前红·乙 MINOR-4】inline 视图栈在场（confirm 浮层占栈）时 openPicker 同拒开返 false——不把 picker 盖到待答浮层上', async () => {
    const { io, backend } = rig({}, 20);
    const confirmP = backend.confirm('占栈确认？');
    io.reset(); // confirm 自身的落帧不计入——只观测其后拒开是否零写出
    expect(backend.openTuiModePicker(false, () => {})).toBe(false);
    expect(backend.openThinking(THINKING_ENTRIES, 'off', () => {})).toBe(false);
    expect(io.frames).toEqual([]); // 拒开零写出（不进 1049—— MAIN_LEAVE / ALT_ENTER 均不出现）
    io.emitInput('n'); // 应答否定释放视图栈
    await expect(confirmP).resolves.toBe(false);
    io.reset();
    expect(backend.openTuiModePicker(false, () => {})).toBe(true); // 栈空后恢复可开
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    io.reset();
    io.emitInput('q');
    expect(io.frames[0]).toBe(ALT_LEAVE);
  });

  it('openTuiModePicker 显式确认与选定回执：数字键 2 只移光标不回调，Enter 先收副屏再回调 boolean 且释放互斥位；q 取消零回调', () => {
    const { io, backend } = rig({}, 20);
    const selected: boolean[] = [];
    expect(backend.openTuiModePicker(false, (enabled) => selected.push(enabled))).toBe(true);
    // requireExplicitConfirmation：数字键 2 只移光标，不收层不回调
    io.emitInput('2');
    expect(selected).toEqual([]);
    expect(backend.lifecycle).toBe('suspended');
    io.reset();
    io.emitInput('\r'); // enter 确认
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏再回调
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(selected).toEqual([true]);
    // 互斥位释放：重开当前项为 fullscreen，按 q 取消零回调
    io.reset();
    expect(backend.openTuiModePicker(true, (enabled) => selected.push(enabled))).toBe(true);
    expect(stripAnsi(io.bytes)).toContain('fullscreen (current)');
    io.reset();
    io.emitInput('q');
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(selected).toEqual([true]);
  });

  // —— danger 档确认闸承载件（2026-12-02 R03——07 §4.1 L322 翻档注：进 danger 两路
  // 皆先弹确认；标题「启用无沙箱模式？」+ 红字后果句 + 否定项排前；确认后才切档）
  it('openDangerTierConfirm 编舞：副屏进 + 首帧标题 + 否定项排前且光标缺省落否定项；enter 缺省路 = 取消回调（零确认回调）', () => {
    const { io, backend } = rig();
    // 陈述段四行全出的窗口高度（07 §9 L322 主控补充注〔承乙路 S1〕②——「四行同屏」限足高；缺省 10 行下按让位序
    // 三行先让：矮窗形由面板件测试逐格锁，本锁验编舞取足高终端——rig 缺省行高的矮窗形另见下一例）
    io.rows = 16;
    let confirmed = 0;
    let cancelled = 0;
    expect(
      backend.openDangerTierConfirm(
        () => (confirmed += 1),
        () => (cancelled += 1),
        R03_POLICY,
      ),
    ).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('启用无沙箱模式？');
    // 【修前红】取形入参透传（2026-12-07 YOLO 模式对 Stage 2b-②——07 L322 本日批注 ①「装配位入参增现策略词」）：
    // 首帧陈述段四行在场——次行有变化形携现策略词与配对目标、三行四行定句；红字警示段照在
    //（长句在缺省列宽下折行——去空白比对：面板常量 / 模板单源拼期望）
    const firstFrame = stripAnsi(io.bytes).replace(/\s+/g, '');
    expect(firstFrame).toContain(dangerConfirmPolicyChangeLine('ask', MODE_PAIR_APPROVAL_POLICY).replace(/\s+/g, ''));
    expect(firstFrame).toContain(DANGER_CONFIRM_NO_MORE_ASKS.replace(/\s+/g, '')); // 三行（auto-approve 形——2026-12-07 翻档）
    expect(firstFrame).toContain(DANGER_CONFIRM_STILL_DENIED.replace(/\s+/g, ''));
    expect(firstFrame).toContain(DANGER_CONFIRM_WARNING.slice(0, 12));
    // 否定项排前：取消行带光标 ›（缺省落点）且先于肯定项行
    const frame = io.bytes;
    const cancelRow = frame.indexOf('› 取消');
    const acceptRow = frame.indexOf('是，仍要继续');
    expect(cancelRow).toBeGreaterThan(-1);
    expect(acceptRow).toBeGreaterThan(cancelRow);
    io.reset();
    io.emitInput('\r'); // 缺省光标在「取消」——enter = 取消
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(io.frames[1]).toBe(MAIN_ENTER);
    expect(backend.lifecycle).toBe('running');
    expect(cancelled).toBe(1);
    expect(confirmed).toBe(0);
  });

  it('openDangerTierConfirm 缺省行高（10 行）矮窗形：按让位序三行先让——首帧不出三行、四行与次行仍在、红字首行恒在', () => {
    const { io, backend } = rig(); // 10 行：预算 6 行——陈述段（80 列下次行折 2 行共 5 行）+ 两空行 + 警示 1 行超预算
    backend.openDangerTierConfirm(
      () => {},
      () => {},
      R03_POLICY,
    );
    const firstFrame = stripAnsi(io.bytes).replace(/\s+/g, '');
    expect(firstFrame).not.toContain(DANGER_CONFIRM_NO_MORE_ASKS.replace(/\s+/g, '')); // 三行秩最大先让
    expect(firstFrame).toContain(DANGER_CONFIRM_STILL_DENIED.replace(/\s+/g, '')); // 四行在（三行先于四行让出）
    expect(firstFrame).toContain(dangerConfirmPolicyChangeLine('ask', MODE_PAIR_APPROVAL_POLICY).replace(/\s+/g, '')); // 次行在
    expect(firstFrame).toContain(DANGER_CONFIRM_WARNING.slice(0, 12)); // 红字首行恒在
  });

  it('openDangerTierConfirm ↓ + enter = 确认回调（先收副屏再回调）；q = 取消路；副屏占用时返 false（调用位据此 fail-closed 不切档）', () => {
    const { io, backend } = rig();
    let confirmed = 0;
    let cancelled = 0;
    backend.openDangerTierConfirm(
      () => (confirmed += 1),
      () => (cancelled += 1),
      R03_POLICY,
    );
    io.emitInput('\x1b[B'); // ↓ → 肯定项
    io.reset();
    io.emitInput('\r');
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(confirmed).toBe(1);
    expect(cancelled).toBe(0);
    // 取消路：重开 → q → 取消回调（lone-ESC 判定窗需注入钟——ESC 路由面板单测直调覆盖）
    backend.openDangerTierConfirm(
      () => (confirmed += 1),
      () => (cancelled += 1),
      R03_POLICY,
    );
    io.reset();
    io.emitInput('q');
    expect(io.frames[0]).toBe(ALT_LEAVE);
    expect(cancelled).toBe(1);
    expect(confirmed).toBe(1);
    // 副屏占用态：再开返 false（不抢占——调用位保守不切档）
    backend.openThemes(THEME_ENTRIES, 'dark', () => {});
    expect(
      backend.openDangerTierConfirm(
        () => (confirmed += 1),
        () => (cancelled += 1),
        R03_POLICY,
      ),
    ).toBe(false);
  });

  it('openDiff 编舞：改动总览首帧（组头路径 + 计数）；零 edit 投影 = 诚实空态', () => {
    const { io, backend } = rig();
    expect(backend.openDiff(DIFF_MESSAGES)).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('± 改动总览 · 1 文件');
    expect(io.bytes).toContain('src/a.ts');
    expect(io.bytes).toContain('+1');
    backend.collapseAltScreen();
    io.reset();
    expect(backend.openDiff([{ type: 'user' }])).toBe(true); // 空投影收后可开
    expect(io.bytes).toContain('± 改动总览 · 0 文件');
    expect(io.bytes).toContain('本会话没有文件改动');
  });

  it('两新面与既有副屏互斥（单值备屏律）：拒开零写出、收后可开', () => {
    const { io, backend } = rig();
    backend.openHelp([]);
    io.reset();
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(false);
    expect(backend.openDiff(DIFF_MESSAGES)).toBe(false);
    expect(io.bytes).toBe('');
    backend.collapseAltScreen();
    expect(backend.openThemes(THEME_ENTRIES, 'dark', () => {})).toBe(true);
  });

  it('themeChoice 观测位：构造档直读；setThemeChoice 后即时更新', () => {
    const { backend } = rig();
    expect(backend.themeChoice).toBe('dark'); // makeBackend 缺省
    backend.setThemeChoice('auto', null);
    expect(backend.themeChoice).toBe('auto');
  });

  it('setThemeChoice OSC 编舞：显式→探测档开订阅 + 查询；探测→显式档关订阅（不重查）', () => {
    const { io, backend } = rig(); // dark 显式——零探测
    expect(io.bytes).not.toContain('\x1b]11;?');
    backend.setThemeChoice('auto', null); // 开探测
    expect(io.bytes).toContain('\x1b]11;?\x07');
    expect(io.bytes).toContain('\x1b[?2031h');
    io.reset();
    backend.setThemeChoice('dark', null); // 关探测
    expect(io.bytes).toContain('\x1b[?2031l');
    expect(io.bytes).not.toContain('\x1b]11;?');
  });

  it('setThemeChoice auto→auto：补发重查（重选即重探——运行时切档重走下装同律）', () => {
    const { io, backend } = rig({ theme: 'auto' });
    io.reset();
    backend.setThemeChoice('auto', null);
    expect(io.bytes).toContain('\x1b]11;?\x07'); // 重查在场
    expect(io.bytes).not.toContain('\x1b[?2031h'); // 已开不重开
  });

  it('setThemeChoice 探测档内切档重查（Wave 1 整分支冷读闸第二轮回归锁）：auto → 自定义甲 → 自定义乙 → auto 每步恰发一次 OSC 10 + 11 两查询、不重复订 2031 也不关', () => {
    const { io, backend } = rig({ theme: 'auto' }); // 起手 auto——start 已订 2031
    const steps: Array<[Parameters<TuiBackend['setThemeChoice']>[0], Parameters<TuiBackend['setThemeChoice']>[1]]> = [
      ['probe-a', { accent: ansiColor(3) }], // 自定义甲（自定义名 = 键级回退探测恒在）
      ['probe-b', { accent: ansiColor(4) }], // 自定义乙
      ['auto', null], // 回 auto
    ];
    for (const [setting, overlay] of steps) {
      io.reset();
      backend.setThemeChoice(setting, overlay);
      expect(io.bytes.split('\x1b]10;?\x07').length - 1).toBe(1); // OSC 10 重查恰一次
      expect(io.bytes.split('\x1b]11;?\x07').length - 1).toBe(1); // OSC 11 重查恰一次
      expect(io.bytes).not.toContain('\x1b[?2031h'); // 订阅已在——不重订
      expect(io.bytes).not.toContain('\x1b[?2031l'); // 仍在探测档——不关
    }
  });

  it('setThemeChoice 换装即时落帧：dark → light accent 翻 #1C64C8（R08 精确色形——修前 ANSI 4 / SGR 34）', () => {
    const { io, backend } = rig({ colorEnv: { COLORTERM: 'truecolor' }, activityIndicator: 'braille' }); // dark 基线（真彩档；R21：accent 载体取可选转轮）
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体在屏
    io.reset();
    backend.setThemeChoice('light', null);
    expect(io.bytes).toContain('\x1b[38;2;28;100;200m');
    expect(io.bytes).not.toContain('\x1b[38;2;99;168;248m');
  });

  it('自定义档运行时切档：覆盖表随装 + 探测开（customOverlay 即探测档）', () => {
    const { io, backend } = rig({ activityIndicator: 'braille' }); // dark 显式基线（R21：accent 载体取可选转轮）
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体在屏
    io.reset();
    backend.setThemeChoice('my-theme', { accent: ansiColor(3) });
    expect(io.bytes).toContain('\x1b[33m'); // 覆盖键生效（accent → ANSI 3 yellow——转轮换装重建）
    expect(io.bytes).toContain('\x1b[?2031h'); // 自定义档 = 键级回退探测恒在
  });

  it('自定义档 OSC 11 应答重合成：覆盖键恒胜（accent 3 不被基板明暗翻转冲掉）', () => {
    // 裸帧可见色 = 编辑器 › 提示符 accent（secondary 无承载行——基板翻转另测）。
    // 重合成后走脏格差分渲染：覆盖键保住 = 提示符色不变 = 零色字节写出（若
    // 覆盖丢失翻 light 基板 accent，差分必写 \x1b[38;2;28;100;200m——负断言即证据；R08 真彩档）
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      theme: 'custom-x',
      colorEnv: { COLORTERM: 'truecolor' }, // 真彩档——基板 accent 有字节，负断言才有分辨力（R08 16 档基板缺席）
      customThemeOverlay: { accent: ansiColor(3) },
      activityIndicator: 'braille', // R21：accent 载体取可选转轮
    });
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体（R-6 翻档——编辑器 › 不再携 accent）
    expect(io.bytes).toContain('\x1b[33m'); // dark 基板 + 覆盖 accent 3（转轮载体）
    const themeProbe = backend as unknown as { theme: { dark: boolean }; themeRevision: number };
    expect(themeProbe.theme.dark).toBe(true);
    const revBefore = themeProbe.themeRevision;
    io.reset();
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07'); // 亮底应答——重合成
    // 基板确已翻亮且换装路径跑过（themeRevision +1）；覆盖键 accent=3 未变，P0-1 零变更短路下零冗余写出
    expect(themeProbe.theme.dark).toBe(false);
    expect(themeProbe.themeRevision).toBe(revBefore + 1);
    expect(io.bytes).not.toContain('\x1b[38;2;28;100;200m'); // 覆盖键未被冲掉（丢失则差分必现 light 基板 accent——R08 精确色形）
    expect(io.bytes).not.toContain('\x1b[38;2;99;168;248m'); // 亦未回落 dark 基板 accent
    io.reset();
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07'); // 同板应答——零重画
    expect(themeProbe.themeRevision).toBe(revBefore + 1);
    expect(io.bytes).toBe('');
    expect(backend.themeChoice).toBe('custom-x');
  });

  it('自定义档 OSC 11 应答重合成：缺键随基板（accent 未覆盖——dark #63A8F8 翻 light #1C64C8，R08）', () => {
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      theme: 'custom-x',
      colorEnv: { COLORTERM: 'truecolor' },
      customThemeOverlay: { secondary: ansiColor(5) }, // 覆盖非 accent 键
      activityIndicator: 'braille', // R21：accent 载体取可选转轮
    });
    emit(backend, { type: 'agent_start' }); // 转轮 accent 载体（R-6 翻档——编辑器 › 不再携 accent）
    expect(io.bytes).toContain('\x1b[38;2;99;168;248m'); // dark 基板 accent 精确色（转轮载体）
    io.reset();
    io.emitInput('\x1b]11;rgb:ffff/ffff/ffff\x07'); // 亮底应答
    expect(io.bytes).toContain('\x1b[38;2;28;100;200m'); // 基板翻 light——缺键回退同位键（accent #1C64C8）
    expect(io.bytes).not.toContain('\x1b[38;2;99;168;248m');
  });

  it('自定义档明暗翻转后同板零重画（dark 应答在 dark 基板期）', () => {
    const { io } = rig({
      theme: 'custom-x',
      customThemeOverlay: { accent: ansiColor(3) },
    });
    io.reset();
    io.emitInput('\x1b]11;rgb:0000/0000/0000\x07'); // 暗底 = 同板（dark 基板）
    expect(io.bytes).toBe('');
  });
});

describe('TuiBackend /marketplace 选装副屏（mp-5——03 §9.6 TUI 选装面）', () => {
  /** 可变模型 rig（host 拥有形——字段替换式变更，readonly 投影给面板） */
  function marketModel() {
    return {
      rows: [
        {
          id: 'hello-plugin@alpha',
          name: 'hello-plugin',
          version: '1.0.0',
          market: 'alpha',
          description: '问好插件',
          installed: false,
        },
        {
          id: 'demo-pkg@alpha',
          name: 'demo-pkg',
          version: '1.2.3',
          market: 'alpha',
          installed: true,
        },
      ],
      tail: ['alpha 跳过：缓存缺 snapshot.json'],
      results: [],
      busyLabel: null as string | null,
    };
  }

  /** rig 同 themes 段（calls 收集位非本面重点——只借进/出屏序锁） */
  function rig() {
    const { io, backend } = makeBackend({ sessionId: SESSION });
    io.reset();
    return { io, backend };
  }

  it('openMarketplace 编舞：主屏出屏 → 副屏进 → 选装首帧（头行计数 + › 光标 + 已装徽标 + tail 尾行区）', () => {
    const { io, backend } = rig();
    expect(
      backend.openMarketplace(marketModel(), {
        install: () => {},
        uninstall: () => {},
        upgrade: () => {},
        refresh: () => {},
      }),
    ).toBe(true);
    expect(backend.lifecycle).toBe('suspended');
    expect(io.frames[0]).toBe(MAIN_LEAVE);
    expect(io.frames[1]).toBe(ALT_ENTER);
    expect(io.bytes).toContain('◆ 插件市场 · 2 条目（1 源）');
    expect(io.bytes).toContain('› hello-plugin@alpha'); // 光标在首行
    expect(io.bytes).toContain('demo-pkg@alpha 已装'); // 已装徽标
    expect(io.bytes).toContain('alpha 跳过：'); // tail 尾行区
    expect(io.bytes).toContain('↑↓ 移动 · enter 安装/卸载'); // 键面提示行
  });

  it('host 模型变更路（requestAltRepaint）：busyLabel 换装即时落帧 + busy 期动作键锁（enter 零回调 + warn 入挂起缓冲复起补吐）', () => {
    const { io, backend } = rig();
    const model = marketModel();
    const calls: string[] = [];
    backend.openMarketplace(model, {
      install: (id) => calls.push(`install:${id}`),
      uninstall: (id) => calls.push(`uninstall:${id}`),
      upgrade: (id) => calls.push(`upgrade:${id}`),
      refresh: () => calls.push('refresh'),
    });
    io.reset(); // 清进屏序与首帧——聚焦模型变更补帧
    model.busyLabel = '正在安装（marketplace install hello-plugin@alpha）';
    backend.requestAltRepaint();
    expect(io.bytes).toContain('⏳ 正在安装'); // busy 底行上屏（host 侧变更经公开面请帧）
    io.reset();
    io.emitInput('\r'); // busy 期 enter——面板锁键第一道（fail-loud + 零回调）
    expect(calls).toEqual([]);
    io.emitInput('q'); // 收屏——复起补吐挂起期 warn（BUSY 锁文）
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).toContain('操作进行中，完成后可重试');
  });

  it('enter 选定：先收副屏再回调 install（07 §4.1 既有律）+ 未装→install / 已装→uninstall 分叉', () => {
    const { io, backend } = rig();
    const calls: string[] = [];
    const model = marketModel();
    backend.openMarketplace(model, {
      install: (id) => calls.push(`install:${id}`),
      uninstall: (id) => calls.push(`uninstall:${id}`),
      upgrade: (id) => calls.push(`upgrade:${id}`),
      refresh: () => calls.push('refresh'),
    });
    io.reset(); // 清进屏序与首帧——聚焦 enter 编舞
    io.emitInput('\r'); // 光标在首行（hello-plugin 未装）→ install
    expect(io.frames[0]).toBe(ALT_LEAVE); // 先收副屏
    expect(backend.lifecycle).toBe('running');
    expect(calls).toEqual(['install:hello-plugin@alpha']);
    // 第二开屏：↓ 移到已装条目 → enter = uninstall 分叉
    backend.openMarketplace(marketModel(), {
      install: (id) => calls.push(`install:${id}`),
      uninstall: (id) => calls.push(`uninstall:${id}`),
      upgrade: (id) => calls.push(`upgrade:${id}`),
      refresh: () => calls.push('refresh'),
    });
    io.emitInput('\x1b[B'); // ↓ → demo-pkg（已装）
    io.reset();
    io.emitInput('\r');
    expect(calls.at(-1)).toBe('uninstall:demo-pkg@alpha');
  });

  it('u 换装 / r 刷新面板驻留不收屏 + 副屏占用如实拒（第二开 false）', () => {
    const { io, backend } = rig();
    const calls: string[] = [];
    backend.openMarketplace(marketModel(), {
      install: () => {},
      uninstall: () => {},
      upgrade: (id) => calls.push(`upgrade:${id}`),
      refresh: () => calls.push('refresh'),
    });
    io.reset();
    io.emitInput('\x1b[B'); // ↓ → demo-pkg（已装）
    io.emitInput('u'); // 已装条目 u = 换装回调（驻留——不出屏）
    expect(backend.lifecycle).toBe('suspended'); // 仍在副屏
    expect(calls).toEqual(['upgrade:demo-pkg@alpha']);
    io.emitInput('r'); // r = 刷新回调（驻留）
    expect(calls.at(-1)).toBe('refresh');
    expect(backend.lifecycle).toBe('suspended');
    // 副屏在场再开 = 如实 false（openThemes 同律）
    expect(
      backend.openMarketplace(marketModel(), {
        install: () => {},
        uninstall: () => {},
        upgrade: () => {},
        refresh: () => {},
      }),
    ).toBe(false);
    expect(backend.openThemes([{ name: 'dark', detail: '', broken: false }], 'dark', () => {})).toBe(false);
  });
});

describe('TuiBackend footer 三行栈（V-4 注⑪ 笔3——行1 仪表/行2 环境/今日段退役迁 /status）', () => {
  it('【V-4 注⑪ 修前红→回归锁】三行栈首画：行1 仪表（模式/思考/模型/累计——速度/上下文缺席缩位）+ 行2 环境（目录/短 id/沙箱原词/教学）；今日段退役锁', () => {
    const { io } = makeBackend({
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: '思考高', sandbox: '工作区写', sandboxDanger: false }),
        sessionSpent: () => 500,
        modelLabel: 'zai/glm-4.7',
        cwdLabel: () => 'berry-agent',
      },
    });
    expect(io.bytes).toContain('Auto · 思考高 · glm-4.7 · 累计 500'); // 行1 仪表（六槽右三缺席）
    // 行2（⎇ 缺席——非 git 目录）：教学槽 dim 样式打断纯文本连缀——环境段与
    // 教学段分两断言（SGR 边界在 ' · ' 连接符后）
    expect(io.bytes).toContain('berry-agent · sess-aaa · 工作区写 · ');
    expect(io.bytes).toContain('? 快捷键');
    expect(io.bytes).not.toContain('今日'); // 今日段退役（承载面迁 /status——注⑪⑤）
  });

  it('模式词投影：tiers.mode 透传（MODE_SHORT 装配侧换词——计划/Auto/YOLO 三档）+ 公开刷新面拉现值', () => {
    let mode = '计划';
    let danger = false;
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode, thinking: null, sandbox: '只读', sandboxDanger: danger }),
        cwdLabel: () => 'w',
      },
    });
    backend.start();
    expect(io.bytes).toContain('计划'); // 行1 模式槽（唯一在场槽——思考 null/无模型/零累计故无连接符）
    io.reset();
    mode = 'YOLO';
    danger = true;
    backend.refreshFooter(); // 公开刷新面（档位切换点即时刷）
    expect(io.bytes).toContain('YOLO');
    expect(io.bytes).not.toContain('计划');
  });

  it('setFooterModel 活写回迁（注⑪②——ctrl+p 联动）：模型短名即时换新；注入缺席 no-op', () => {
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: null }),
        modelLabel: 'faux/m1',
        cwdLabel: () => 'w',
      },
    });
    expect(io.bytes).toContain('Auto · m1'); // 行1 模型槽（id 尾段——全形归 /status；模式槽在场故有连接符）
    io.bytes = '';
    backend.setFooterModel('zai/glm-4.7');
    expect(io.bytes).toContain('Auto · glm-4.7');
    expect(io.bytes).not.toContain('m1'); // 旧短名换出
    // 注入缺席：footer 无 → no-op 零扰动（V-2 退役前同律）
    const bare = makeBackend();
    expect(() => bare.backend.setFooterModel('x/y')).not.toThrow();
  });

  it('context_usage 消费（注⑪② 上下文三件套）：真值在场 → 流中估值平滑 → 切焦清位', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, footer: { modelLabel: 'm', cwdLabel: () => 'w' } });
    emit(backend, { type: 'context_usage', usedTokens: 996, maxTokens: 1_000_000 });
    expect(io.bytes).toContain('上下文 996 / 1M · 剩 100%'); // 真值三件套（R14 Codex 紧凑格式——<1K 原值、单位无空格；剩余口径+向标词）
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('你好世界') }); // 估值 +4
    expect(io.bytes).toContain('上下文    1K / 1M · 剩 100%'); // 流中平滑：996 + 4 → 1000 → '1K'（R14：修前红 '1 K / 1 M'）
    // 平滑帧晚于 agent_start 间隙帧（turn 边界 settled 996 = 合法中间态——上下文
    // 会话级量跨 run 幸存；判据 = 终态帧序非全程缺席）
    expect(io.bytes.lastIndexOf('上下文    1K / 1M · 剩 100%')).toBeGreaterThan(io.bytes.lastIndexOf('上下文 996'));
    // 切焦清位（onRepaint → resetUsage 连清——首轮前整段缺席律 per focus）
    backend.onRepaint('sess-bbbbbbbbbbbb', [], null);
    io.bytes = '';
    backend.refreshFooter();
    expect(io.bytes).not.toContain('上下文');
  });

  it('【注⑪② 回归锁】message_end 关窗防双计：context_usage 落账后工具相位重画 = settled 纯值（关窗失效将 settled+估值双计）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, footer: { modelLabel: 'm', cwdLabel: () => 'w' } });
    emit(backend, { type: 'context_usage', usedTokens: 996, maxTokens: 1_000_000 }); // settled 基线落账
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' }); // 流中平滑窗开
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('字'.repeat(40)) }); // 估值累积 40
    emit(backend, { type: 'message_end', message: usageMsg(440) }); // 真值收口（output=50；关窗位即本分支）
    emit(backend, { type: 'context_usage', usedTokens: 996, maxTokens: 1_000_000 }); // turn 收口 settled 真值再落账（E-4 序：turn_end 前）
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    io.bytes = '';
    // 工具相位（turn 间长窗）：touchFixed 触帧 + setStatus 扇出锚（G1-#3——
    // refreshFooter 同帧重拉仪表段）迫使状态行整行重写（行级差分下同内容帧
    // 零写出——尾注变更使上下文槽重落屏可观测）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    backend.setStatus(SESSION, '相位观测');
    expect(io.bytes).toContain('上下文 996 / 1M · 剩 100%'); // settled 纯值（<1K 原值直读）
    expect(io.bytes).not.toMatch(/上下文\s+1K/); // 双计形缺席（定宽形 `上下文    1K`——裸串 not.toContain 补位后恒真而失明，取正则（996 + 40/50 估值残值 → 1036/1046 → '1K'——关窗失效形）
  });

  it('context_usage 双可选缺席 = 未知不显示（E-4 事件型语义——诚实缩位）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, footer: { modelLabel: 'm', cwdLabel: () => 'w' } });
    emit(backend, { type: 'context_usage' });
    expect(io.bytes).not.toContain('上下文');
    emit(backend, { type: 'context_usage', usedTokens: 12_345 }); // maxTokens 缺席 = 二件套（无帽无百分比）
    expect(io.bytes).toContain('上下文 12.3K'); // R14 紧凑格式（<100 一位小数；修前红 '12 K'）
    // 已用率裸形退役防复发锁（44 轮件 B）+ 二件套无百分比守锁
    expect(io.bytes).not.toContain(' · 0%');
    expect(io.bytes).not.toContain(' · 剩');
  });

  it('【44 轮件 B 双面同值】footer 上下文槽剩余口径：384 K / 1 M → 剩 62%（单源 contextRemainingPercent——/usage 余量行同式同值）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, footer: { modelLabel: 'm', cwdLabel: () => 'w' } });
    emit(backend, { type: 'context_usage', usedTokens: 384_000, maxTokens: 1_000_000 });
    // 100 − floor(0.384 × 100) = 62：footer 呈现值与 /usage 余量行（31 轮 [6] 锁
    // 「剩 60%」形——400 K/1 M 语料）同读数单源——round 变体此值仍 62 不可判别，
    // 取整向判别锁在 usage-viewer.test.ts A2 纯函数面（385 K→62 分叉）
    expect(io.bytes).toContain('上下文 384K / 1M · 剩 62%'); // R14：384K/1M → 616/988 = 62.35 → 62（新旧同值语料）
    // 旧已用率裸形缺席（38% = 100−62 互补形退役——44 轮件 B）
    expect(io.bytes).not.toContain(' · 38%');
  });

  it('【注⑪⑥(c) 修前红→回归锁】速度槽流中供数腿（一机制喂两槽）：流中相位读估值平滑非空——settled 账整段缺席修前', () => {
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' }); // resetUsage 清账——首个 turn_end 落账前 usageTotal=0
    emit(backend, { type: 'message_start', role: 'assistant' }); // 流中相位开窗
    t += 2000; // 本轮流式已历时 2s（注入钟——分母确定性）
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 估值 400/4=100 tokens
    expect(io.bytes).toContain('50 tok/s'); // 100 / 2s——修前：速度槽纯认 settled 账（零 token）→ 流中整段缺席
    // 流中窗外回落 settled 真值：message_end 关窗 + turn_end 落账 → run 级平均
    emit(backend, { type: 'message_end', message: usageMsg(600) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' }); // usageTotal = 600
    t += 2000; // run 已历时 4s
    io.bytes = '';
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} }); // 工具相位触重画
    expect(io.bytes).toContain('150 tok/s'); // 600 / 4s——settled 真值（非估值账；亚秒/零 token 诚实缺席律同 speedView）
  });

  it('【E 件 修前红→回归锁】速度槽显示节流 500ms：窗内值变显示持旧（供数层零降频）、推窗刷新、相位切换即刷新', () => {
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' }); // 流中相位开窗（分母起跑于 t=0）
    t += 2000; // 流中已历时 2s
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 100 tokens → 50 tok/s
    expect(io.bytes).toContain('50 tok/s'); // 首帧刷新（显示缓存空——agent_start 清账）
    // 节流窗内（<500ms）供数值变而显示持旧：+400 tokens 快照差分 → 500 tokens / 2.4s ≈ 208 tok/s
    t += 400;
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(2000)) }); // 供数层照常收账（显示帧零写出——持旧同内容行级差分零写）
    io.bytes = '';
    // 取证走状态行整行重写帧（41 轮件 I 后 resize 路带 75ms 尾随防抖——同
    // 步直出档取证改走 setStatus 触发行重写，语义同前：持旧值与上帧同内容
    // ——增量帧零写出不可断（零写出 ≠ 显示持旧），行重写帧显示值整行可见）
    backend.setStatus(SESSION, '取证');
    expect(io.bytes).toContain('50 tok/s'); // 显示持旧（修前红：无节流 → '208 tok/s' 在场、'50' 缺席）
    expect(io.bytes).not.toContain('208 tok/s'); // 供数值不进显示（节流位 = 呈现层显示缓存）
    // 推过节流窗（≥500ms 自首帧起算）：600 tokens / 2.5s = 240 tok/s 刷新
    t += 100;
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(2400)) });
    expect(io.bytes).toContain('240 tok/s');
    // 相位切换（流中 → settled）：单轮流中账关窗即缺席（settled usageTotal 尚
    // 零）→ 缓存清空，agent_end 终帧经空窗路现算——终值冻结 600 / 2.55s ≈
    // 235 tok/s（相位键的独立锁归 sweep23-件4 专测：本腿单轮形「空窗清缓存」
    // 与「相位键」两机制各自单独充分、删相位键不红——sweep23 突变实证）
    t += 50; // 仍在节流窗内（2500 → 2550 仅 50ms）——若纯时间节流将持旧 '240'
    emit(backend, { type: 'message_end', message: usageMsg(600) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' }); // usageTotal = 600
    emit(backend, { type: 'agent_end', status: 'completed' }); // 终态帧触重画 + 分母冻结 2.55s
    expect(io.bytes).toContain('235 tok/s'); // 600 / 2.55s ≈ 235.3
  });

  it('【sweep23-件2 修前红→回归锁】多轮 run 终帧速度不冻结陈值：末轮 message_end 中间帧在 turn_end 落账前按旧 usageTotal 强刷缓存，agent_end 终帧失效现算全账真值', () => {
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' }); // run 时钟起跑 t=0
    // 轮 1：流中帧 + 收口落账（usageTotal = 600）
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 1000;
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 100 tok/s（stream 相位缓存）
    emit(backend, { type: 'message_end', message: usageMsg(600) }); // 关窗中间帧：settled 速度 null（usageTotal 尚零）→ 缓存清
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' }); // usageTotal = 600
    // 轮 2 无流中帧：message_end 中间帧（enterWorking 触发同步帧）在 turn_end
    // 落账前按旧 usageTotal 现算强刷——600 / 4.45s ≈ 135 陈值入缓存
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 3450; // run 已历时 4.45s
    emit(backend, { type: 'message_end', message: usageMsg(2400) });
    emit(backend, { type: 'turn_end', turn: 2, stopReason: 'stop' }); // usageTotal = 3000（不触帧）
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' }); // 终帧：分母冻结 4.45s
    expect(io.bytes).toContain('674 tok/s'); // 修前红：同相位窗内持旧 '135'（run 后 tick 忙态门控零帧不自愈）——终帧失效现算 3000/4.45s ≈ 674
    expect(io.bytes).not.toContain('135 tok/s'); // 陈值不冻结为 run 终读数
    expect(io.bytes).toContain('用量 3K'); // 同排用量真值——速度与用量不再自相矛盾
  });

  it('【sweep23-件4 修前红→回归锁】相位键独立锁：相位翻转 500ms 窗内即刷（删相位键=纯时间节流持旧相位值——既有面突变全绿不拦）', () => {
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' }); // t=0
    // 轮 1 落账 600（终值供数源）
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 1000;
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 100 tok/s {stream}
    emit(backend, { type: 'message_end', message: usageMsg(600) }); // 关窗：settled null → 缓存清
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' }); // usageTotal = 600
    // 轮 2：流中帧重建 stream 缓存（空窗路——100 tokens / 1s = 100 tok/s）
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 1000; // t=2000
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('b'.repeat(400)) }); // {stream:'100', at:2000}
    t += 450; // t=2450：节流窗内（450 < 500）
    io.bytes = '';
    // message_end 关窗中间帧：相位 stream→settled 翻转且两侧速度非空（600 已
    // 落账）——相位键是唯一刷新路（时间窗不达、缓存非空）：600 / 2.45s ≈ 245
    emit(backend, { type: 'message_end', message: usageMsg(600) });
    expect(io.bytes).toContain('245 tok/s'); // 修前红（删相位键）：流中估值 '100' 跨相位持旧呈现
    expect(io.bytes).not.toContain('100 tok/s');
  });

  it('【注⑪⑥(c) 诚实缺席锁】速度槽流中相位亚秒窗/零估值两缺席形（JSDoc 三形补锚——speedView 同律既有锁的流中腿）', () => {
    // ①亚秒窗缺席：分母起跑后 500ms——亚秒平均速度无意义（判别性实证锚：
    // 改坏 elapsedMs<1000 判据后本断言红——届时将现 100/0.5s=200 tok/s）
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' }); // 流中相位开窗（分母起跑于 t=0）
    t += 500; // 亚秒窗
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 估值 400/4=100 tokens
    expect(io.bytes).not.toContain('tok/s'); // 亚秒窗缺席（无起点缺席形归 speedView 既有锁——本批在场面外两形）
    // ②跨秒呈现（同轮续推对照组——缺席非恒缺席）：累计 1500ms
    t += 1000;
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(800)) }); // 累计快照差分再 +100 → 200 tokens
    expect(io.bytes).toContain('133 tok/s'); // 200 / 1.5s ≈ 133.3（≥100 整数档——formatTokensPerSecond 单源）
    // ③零估值缺席：空 partial（content 空 → 估值 0）跨秒仍缺席——无 token 无速度可言
    let t2 = 0;
    const rig2 = makeBackend({
      sessionId: SESSION,
      now: () => t2,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(rig2.backend, { type: 'agent_start' });
    emit(rig2.backend, { type: 'message_start', role: 'assistant' });
    t2 += 2000; // 跨秒窗（对照组②分母充分——缺席只可归零估值）
    rig2.io.bytes = '';
    emit(rig2.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('') }); // content: [] → 零估值
    expect(rig2.io.bytes).not.toContain('tok/s');
  });

  it('速度段行1（注⑪②——speedView 消费）：completed 终值冻结进仪表；aborted 终态抑制不显段', () => {
    let t = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      now: () => t,
      footer: { modelLabel: 'm', cwdLabel: () => 'w' },
    });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 4000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('25 tok/s'); // 100/4s 终值冻结入行1
    // aborted：终值照算（speedView 观测面）但呈现抑制（批C 诚实缺席律——呈现面
    // 专属）。busy-off 信封帧（]9;4;0 路先行于 agent_end 终态突变）携带终前
    // 速度属揭示前中间帧；判据 = 终态帧族（⏹ 揭示后）不再含速度段
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(50) });
    emit(backend, { type: 'turn_end', turn: 2, stopReason: 'stop' });
    t += 4000;
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.bytes.lastIndexOf('⏹ 已中止')).toBeGreaterThan(io.bytes.lastIndexOf('tok/s'));
    expect(io.bytes).toContain('⏹ 已中止');
  });

  it('【注⑪② 补锁】行1 六槽全在场连接序：模式·思考·模型·累计·速度·上下文（instrumentSlots 压栈序=坍缩梯宽序）', () => {
    // 坍缩梯⑧右起丢（status-line slots.pop()）——instrumentSlots 压栈序即宽序
    // （上下文最先丢、模式词恒保）：调换 push 序则内容序随错且丢弃序随错，而
    // 既有锁只锁四槽前缀（'Auto · 思考高 · glm-4.7 · 累计 500'）与速度/上下文
    // 各自单独在场——六槽并陈全序此前零内容锁。行级差分下变行整行重写，帧内
    // 全序可读（stripAnsi 剥 SGR/定位后 indexOf 序比对各槽锚词相对位置）
    // R80 流式文本期行 1 尾注承载「本轮 100」（宽 10 列），用 100 列宽容下六槽 + 尾注无坍缩
    let t = 0;
    const io = new MemoryTerminalIO(100, ROWS);
    const backend = new TuiBackend(io, {
      externalEditor: async () => ({ status: 'missing-editor' as const }),
      hourCycle: 'h23',
      sessionId: SESSION,
      now: () => t,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: '思考高', sandbox: '工作区写', sandboxDanger: false }),
        sessionSpent: () => 500, // 累计槽（>0 在场）
        modelLabel: 'zai/glm-4.7', // 模型槽（id 尾段短名）
        cwdLabel: () => 'proj',
      },
    });
    backend.start();
    emit(backend, { type: 'context_usage', usedTokens: 996, maxTokens: 1_000_000 }); // 上下文槽真值落账
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' }); // 流中相位开窗（速度槽供数腿）
    t += 2000; // 注入钟——流中已历时 2s（分母确定性）
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('a'.repeat(400)) }); // 估值 100 → 速度 50 tok/s；上下文 996+100 → 1.1K（R14 紧凑格式）
    const line = stripAnsi(io.bytes);
    // 整行1 连接序恰为六槽序（' · ' 连接——整行显示宽 71 < 80 无坍缩无损）
    expect(line).toContain('Auto · 思考高 · glm-4.7 · 累计 500 · 50 tok/s · 上下文  1.1K / 1M · 剩 100%');
    // 各槽锚词相对位置严格右移（缺席 indexOf -1 即红——判别锚：调换速度/上下文 push 序本断言红）
    let at = -1;
    for (const anchor of ['Auto', '思考高', 'glm-4.7', '累计 500', '50 tok/s', '上下文  1.1K / 1M · 剩 100%']) {
      const next = line.indexOf(anchor, at + 1);
      expect(next).toBeGreaterThan(at);
      at = next;
    }
  });

  it('行2 ⎇ 段：git 库目录现支名@短哈希（readGitHead 低频锚缓存——/status 行维持不撤）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'berry-git-slot-'));
    mkdirSync(join(dir, '.git', 'refs', 'heads'), { recursive: true });
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeFileSync(join(dir, '.git', 'refs', 'heads', 'dev'), 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2\n');
    try {
      const { io } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
      });
      expect(io.bytes).toContain('⎇ dev @a1b2c3d'); // 支名 @短哈希（前 7 位——零子进程直读 refs；'⎇ 支名 @' 记形随 gitHeadSuffix 单源）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('【注⑪③ 补锁】行2 ⎇ 与沙箱并陈序：⎇ 支名@短哈希在沙箱原词之前（envSlots 压栈序=右起丢弃序）', () => {
    // 坍缩梯⑧右起丢（row2 pop()：教学先丢→沙箱→⎇→短 id）——envSlots 压栈
    // 序 ⎇ 先于沙箱即宽序（沙箱先于 ⎇ 丢）。既有锁只锁 ⎇ 单独在场（本组上
    // 一测）与沙箱单独在场（首画测），两槽并陈相对序此前零内容锁
    const dir = mkdtempSync(join(tmpdir(), 'berry-git-order-'));
    mkdirSync(join(dir, '.git', 'refs', 'heads'), { recursive: true });
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeFileSync(join(dir, '.git', 'refs', 'heads', 'dev'), 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2\n');
    try {
      const { io } = makeBackend({
        sessionId: SESSION,
        footer: {
          tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '工作区写' }), // 行2 沙箱槽（原词）
          cwdLabel: () => 'proj',
          gitRoot: () => dir, // 行2 ⎇ 槽（支名@短哈希——零子进程直读 refs）
        },
      });
      const line = stripAnsi(io.bytes);
      const gitAt = line.indexOf('⎇ dev @a1b2c3d');
      const sandboxAt = line.indexOf('工作区写');
      expect(gitAt).toBeGreaterThanOrEqual(0);
      expect(sandboxAt).toBeGreaterThanOrEqual(0);
      expect(gitAt).toBeLessThan(sandboxAt); // ⎇ 在沙箱原词之前（压栈序即宽序——整行显示宽 54 < 80 无坍缩全序在场）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('JobPanel 迁位（注⑪④——行3 最底行）：任务行在状态行之下（行序断言）', () => {
    const jobs: JobEntry[] = [
      { id: 'job-1', name: '后台探查', kind: 'subagent', owner: SESSION, status: 'running', startedAt: 0 },
    ];
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '工作区写' }),
        cwdLabel: () => 'berry-agent',
      },
      jobs: { running: () => jobs, list: () => jobs },
    });
    backend.start();
    // 行序断言走字节位序（流内无换行符——split('\n') 全落首段失效谱）
    const footerAt = io.bytes.indexOf('? 快捷键'); // 行2（状态行末行）
    const jobsAt = io.bytes.indexOf('后台探查');
    expect(footerAt).toBeGreaterThanOrEqual(0);
    expect(jobsAt).toBeGreaterThan(footerAt); // 任务面板迁最底行（状态行之下）
  });

  it('注入缺席：状态行无常驻段（门控零扰动——旧形锚）', () => {
    const { io } = makeBackend({ sessionId: SESSION });
    expect(io.bytes).not.toContain('sess-aaa'); // 无 footer——短 id 不落状态行（title 基线不含会话位）
  });

  it('onRepaint 无 footer 注入：常驻段不开（门控零扰动——修前红锚：refreshFooter 此前无门控）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION });
    io.reset();
    backend.onRepaint(SESSION, [], null);
    // 修前：refreshFooter 无门控恒拼段 → 状态行被开常驻段（SGR 包裹的分栏 footer 行）
    expect(io.bytes).not.toContain('\x1b[0msess-aaa\x1b[0m');
  });
});

describe('TuiBackend footer 教学提示门控 + `?` 闲态教学键（V-3 注⑦②④）', () => {
  it('空稿闲态教学提示在场 / 输稿即退 / 清稿复现（syncFooterHint 翻转锚单源）', () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    backend.start();
    expect(io.bytes).toContain('? 快捷键'); // 构造期空稿闲态——hint 首画在场
    io.reset();
    io.emitInput('字'); // 输稿——editor.onChange → syncFooterHint 翻转
    expect(io.bytes).not.toContain('? 快捷键'); // 非空稿退场
    io.reset();
    io.emitInput('\x7f'); // 退格清稿——翻回
    expect(io.bytes).toContain('? 快捷键');
  });

  it('忙态教学提示双态（07 §4.1 教学位扩双态注——忙态空稿呈「输入仍可用」教学非退场）', () => {
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    expect(io.bytes).toContain('? 快捷键'); // 闲态空稿基线（`?` 教学键闲态专属）
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(io.bytes).toContain('回复中——输入仍可用：Enter 追加 / Tab 排队 / Alt+↑ 弹回'); // 忙态空稿——busy 文案在场（R25 ③ 起排队键 = Tab；修前红：忙态退场零文案；47 轮件 A 扩尾跟新——宽度预算形）
    expect(io.bytes).not.toContain('? 快捷键'); // 闲态文案退场（忙态 `?` 落编辑器是字符——提示面与键位实况对齐）
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('? 快捷键'); // agent 收尾闲态复现
    expect(io.bytes).not.toContain('回复进行中'); // busy 文案退场
  });

  it('应答窗教学提示退场 / 收场复现（inputAsk 并入门控——提示面与键位实况对齐）', async () => {
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    expect(io.bytes).toContain('? 快捷键'); // 空稿闲态基线在场
    io.bytes = '';
    const answered = backend.input('补全语料');
    // 应答窗：activateInputAsk 清稿（空稿）且闲态不变——但 '?' 键按 routeEvent
    // 层门控（inputAsk===null）此时是应答稿字符非帮助捷键，提示面不退即示假键位
    expect(stripAnsi(io.bytes)).toContain('? 补全语料'); // 应答提示行同帧在场（R62 起 `? ` dim + 正文 bold）
    expect(io.bytes).not.toContain('? 快捷键'); // 修前红：门控漏 inputAsk 半
    io.emitInput('好\r'); // 应答提交——收场
    await answered;
    expect(io.bytes).toContain('? 快捷键'); // 收场复现（空稿闲态无应答窗——三闸全开）
  });

  it('`?` 空稿开速查覆盖层（R158——text 路翻转；对偶 codex toggle_shortcut_mode）；非空稿不劫（? 作普通字符入稿）', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION, onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    io.bytes = '';
    io.emitInput('?'); // 可打印字符——引擎地面态 text 事件路（key 路恒不命中）
    expect(backend.isShortcutsOpen).toBe(true); // 门控全开：翻转（'?' 被劫即终局不入稿）
    expect(io.bytes).toContain('键盘快捷键'); // 速查层在帧（10 行屏余量不足——截断形仍保标题）
    io.emitInput('?'); // 再按翻转键——已开即收
    expect(backend.isShortcutsOpen).toBe(false);
    // 非空稿门控：先输普通字符再 '?'——不劫，'?' 作普通字符入稿
    io.emitInput('字');
    io.emitInput('?');
    expect(backend.isShortcutsOpen).toBe(false); // 稿非空不劫
    io.emitInput('\r'); // 提交捕获稿文
    expect(submitted).toEqual(['字?']);
  });

  it('显式解绑 global.help 后 `?` 不劫键（普通字符入稿——确定性基线；R152 `[]` 显式解绑）', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      keybindings: { 'global.help': [] },
      onSubmit: (_sid, text) => submitted.push(text),
    });
    backend.start();
    io.emitInput('?');
    expect(backend.isShortcutsOpen).toBe(false);
    io.emitInput('\r');
    expect(submitted).toEqual(['?']);
  });

  it('`?` 速查键 jump 待靶期不劫（挖掘 27 轮 [4]）：待靶态为五闸漏位——? 入编辑器消费靶、后续打字不吞首字', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION, onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    // 空稿置 jump 待靶态（ctrl+] = 0x1d legacy 映射）：模型不动仍空稿、
    // 忙态/overlay/弹层/应答四闸全开——恰是旧五闸的盲区形
    io.emitInput('\x1d');
    io.emitInput('?');
    // 修前红①：? 被教学键门劫去开帮助（Editor 私有 jumpPending 盲视——待靶态跨开/关面板残留）
    expect(backend.isShortcutsOpen).toBe(false); // 待靶期不劫——? 入编辑器消费靶（空稿无命中 no-op 清靶）
    io.emitInput('你好');
    io.emitInput('\r');
    // 修前红②：待靶态残留使首字素「你」被 consumeJumpTarget 吞作跳靶——
    // submitted=['好']；修后待靶态已被 ? 消费清空，全稿 intact
    expect(submitted).toEqual(['你好']);
  });

  it('`?` 速查键 input-ask 应答期不劫（修前红：问题行在场/编辑器空/闲态三闸全开——? 被劫去开帮助顶掉应答）', async () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    const asked = backend.input('补充一个名字'); // 应答期：问题行在场 + 编辑器清框
    io.bytes = '';
    io.emitInput('?'); // 应答期空稿打 ?——期望作普通字符入应答稿
    expect(backend.isShortcutsOpen).toBe(false); // 修前红位：inputAsk 缺席于门控——应答期被误判闲态教学窗
    io.emitInput('\r');
    await expect(asked).resolves.toBe('?'); // ? 是应答内容非速查键
  });
});

describe('`?` 速查覆盖层（R158——07 篇 L245 3d 规范先行，设计稿 §4 条目 3 / §5.2 R-e / §10 B9）', () => {
  /** 40 行窗 rig + footer 段集（教学槽在场——关闭提示与闲态提示可观测；全量行集不截断） */
  const tallRig = (options: Partial<TuiBackendOptions> = {}): ReturnType<typeof makeInteractive> =>
    makeInteractive({ footer: FOOTER_RIG, ...options }, 40);
  /** 开速查（text 路 `?`）并泵一帧 */
  const openShortcuts = (rig: ReturnType<typeof makeInteractive>): void => {
    rig.io.emitInput('?');
    rig.pump();
  };

  it('R158 ① 去忙态闸：忙态空稿按 ? 开速查层、流式帧继续（修前红：教学键门含忙态闸拒）', () => {
    const rig = tallRig();
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    rig.io.bytes = '';
    openShortcuts(rig); // 忙态空稿——对齐 codex toggle_shortcut_mode（不看 is_task_running）
    expect(rig.backend.isShortcutsOpen).toBe(true);
    expect(rig.io.bytes).toContain('键盘快捷键');
    expect(rig.io.bytes).toContain('中断'); // 忙态标签（闲态为「退出」）
    expect(rig.io.bytes).not.toContain('退出');
    // 流式帧继续——速查占 above 槽位（占布局非覆盖层），转录区照常滚出增量
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: '流式片段' }], timestamp: 1 },
    });
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(true); // 流式帧不收速查
    expect(rig.io.bytes).toContain('流式片段');
    emit(rig.backend, { type: 'agent_end', status: 'completed' });
  });

  it('收起律：输入活动收速查且输入不丢（首字入稿）；裸 esc 只收速查并消费（不 prime 回溯）；闲态 ctrl+c 只收速查不退出——次击才退出', () => {
    const rig = tallRig();
    openShortcuts(rig);
    rig.io.emitInput('你'); // 任意输入活动——收速查，字符照常入稿
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(rig.backend)).toBe('你');
    rig.io.emitInput('\x7f'); // 退格清稿
    rig.pump();
    expect(draftTextOf(rig.backend)).toBe('');
    // —— 裸 esc：只收速查并消费——不落 R10 回溯 prime
    openShortcuts(rig);
    expect(rig.backend.isShortcutsOpen).toBe(true);
    rig.io.bytes = '';
    rig.io.emitInput('\x1b');
    escapePump(rig.clock);
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(rig.io.bytes).not.toContain('再按 esc 编辑上一条消息'); // 首击 esc 不 prime（被速查消费）
    expect(rig.io.bytes).toContain('? 快捷键'); // 教学槽回闲态提示
    // —— 闲态 ctrl+c：只收速查（闲态空稿 ctrl+c = 直接退出 R26 ⑥——「收后照常走」会误退；打断归下一击）
    openShortcuts(rig);
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(rig.calls.quit).toBe(0);
    rig.io.emitInput('\x03'); // 次击——照常退出
    rig.pump();
    expect(rig.calls.quit).toBe(1);
  });

  it('忙态 ctrl+c 同律：速查在场首击只收速查（不打断在飞 run）、次击必达打断（「打断永可达」兑现形 = 次击必达）', () => {
    const rig = tallRig();
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    openShortcuts(rig);
    expect(rig.backend.isShortcutsOpen).toBe(true);
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(rig.calls.interrupted).toEqual([]); // 首击未打断
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.interrupted).toEqual(['s1']); // 次击必达
    emit(rig.backend, { type: 'agent_end', status: 'completed' });
  });

  it('footer 教学槽：速查在场「? / esc 关闭」→ 收起回闲态「? 快捷键」', () => {
    const rig = tallRig();
    openShortcuts(rig);
    expect(rig.io.bytes).toContain('? / esc 关闭');
    expect(rig.io.bytes).not.toContain('? 快捷键');
    rig.io.bytes = '';
    rig.io.emitInput('?'); // 翻转键——收起
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(rig.io.bytes).not.toContain('? / esc 关闭');
    expect(rig.io.bytes).toContain('? 快捷键');
  });

  it('行集现算（R158 ②）：leader 和弦入输入组（柄缺席被可派发过滤剔除）；改键后重开键名随动；底行命令——柄给已注册名才出、缺席或 null 不出', () => {
    // —— 和弦条目取可派发过滤形和弦表：onLeaderBranch 柄缺席 → ctrl+x b 等不入行集
    const bare = tallRig();
    openShortcuts(bare);
    expect(bare.io.bytes).not.toContain('后台任务');
    const branched = tallRig({ onLeaderBranch: () => {} });
    openShortcuts(branched);
    expect(branched.io.bytes).toContain('后台任务'); // ctrl+x b
    expect(branched.io.bytes).toContain('模型选择'); // ctrl+x m
    // —— 改键随动：rebindKeybindings 收速查（行集须按新键集重算）→ 重开键名随动
    branched.backend.rebindKeybindings({ 'global.open-transcript': 'f4' });
    branched.pump();
    expect(branched.backend.isShortcutsOpen).toBe(false);
    branched.io.bytes = '';
    openShortcuts(branched);
    expect(branched.io.bytes).toContain('f4'); // 平台无关键名
    // —— 底行命令：柄给名才出
    const withFooter = tallRig({ shortcutsFooterCommand: () => 'keymap' });
    openShortcuts(withFooter);
    // 命令词与动作词两段着色——字节不连续，分别验
    expect(withFooter.io.bytes).toContain('/keymap');
    expect(withFooter.io.bytes).toContain('自定义');
    const nullFooter = tallRig({ shortcutsFooterCommand: () => null });
    openShortcuts(nullFooter);
    expect(nullFooter.io.bytes).not.toContain('/keymap');
  });

  it('无模态面门：select 面板在场不开；速查在场时面板开层、input-ask 激活、切焦均收速查', async () => {
    const rig = tallRig();
    const picked = rig.backend.select('选一个', [{ value: 'a', label: '甲' }]);
    rig.pump();
    rig.io.emitInput('?');
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false); // 面板在场——速查门闭
    rig.io.emitInput('\x1b');
    escapePump(rig.clock);
    await expect(picked).resolves.toBe('');
    // 程序化开层（速查在场）——面板拥有完整键面，速查同收
    openShortcuts(rig);
    expect(rig.backend.isShortcutsOpen).toBe(true);
    const second = rig.backend.select('再选', [{ value: 'b', label: '乙' }]);
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    rig.io.emitInput('\x1b');
    escapePump(rig.clock);
    await expect(second).resolves.toBe('');
    // input-ask 激活——应答窗接管稿位，速查同收
    openShortcuts(rig);
    const asked = rig.backend.input('补充说明');
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    rig.io.emitInput('答\r');
    rig.pump();
    await expect(asked).resolves.toBe('答');
    // 切焦——行集属旧焦忙态与键位语境，速查同收
    openShortcuts(rig);
    expect(rig.backend.isShortcutsOpen).toBe(true);
    rig.backend.onRepaint('s2', [], null);
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
  });

  it('行集随忙闲翻转重算（首轮冷读甲路 F1；修前红：标签陈旧）——闲态开后转忙示「中断 / 排队」；忙态开后转闲示「退出 / 发送消息」；速查不收', () => {
    const idleOpen = tallRig();
    openShortcuts(idleOpen);
    expect(idleOpen.io.bytes).toContain('退出');
    idleOpen.io.bytes = '';
    emit(idleOpen.backend, { type: 'agent_start' });
    idleOpen.pump();
    expect(idleOpen.backend.isShortcutsOpen).toBe(true); // 速查不收（R158 ① 流式帧继续）
    expect(idleOpen.io.bytes).toContain('中断'); // 修前红锚：仍示「退出」
    expect(idleOpen.io.bytes).toContain('排队');
    expect(idleOpen.io.bytes).not.toContain('退出');
    idleOpen.io.bytes = '';
    emit(idleOpen.backend, { type: 'agent_end', status: 'completed' });
    idleOpen.pump();
    expect(idleOpen.io.bytes).not.toContain('中断');
    expect(idleOpen.io.bytes).toContain('退出');
  });

  it('忙闲翻转帧量高与直渲取同一行集——对账在量高之前（二轮冷读甲路 A1 补锁；变异「对账移到量高之后」红）：两向翻转帧速查段高 = 对侧态满高、无假截断提示', () => {
    /** 参照值：指定忙闲态下开速查的满高（同几何另起 rig——三列并排、未入截断形） */
    const fullHeightOf = (busy: boolean): number | undefined => {
      const rig = tallRig();
      if (busy) emit(rig.backend, { type: 'agent_start' });
      const probe = probeLayout(rig.backend);
      openShortcuts(rig);
      return probe.seen.at(-1)!.heights.shortcuts;
    };
    const idleHeight = fullHeightOf(false);
    const busyHeight = fullHeightOf(true);
    expect(idleHeight).toBeGreaterThan(0);
    expect(busyHeight).toBeGreaterThan(0);
    expect(busyHeight).not.toBe(idleHeight); // 两态行集不同高（忙态少 esc esc 行、多排队行——夹具有判别力的前提

    const rig = tallRig();
    const probe = probeLayout(rig.backend);
    openShortcuts(rig);
    expect(probe.seen.at(-1)!.heights.shortcuts).toBe(idleHeight);
    rig.io.bytes = '';
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    // 闲 → 忙翻转帧：段高已是忙态满高（对账若在量高之后——本帧按旧闲态行集量高、按忙态行集直渲）
    expect(probe.seen.at(-1)!.heights.shortcuts).toBe(busyHeight);
    expect(rig.io.bytes).not.toContain('放大窗口查看全部');
    rig.io.bytes = '';
    emit(rig.backend, { type: 'agent_end', status: 'completed' });
    rig.pump();
    // 忙 → 闲翻转帧：段高已是闲态满高——按旧忙态量高会把闲态行集塞进矮一行的区域、出假截断提示
    expect(probe.seen.at(-1)!.heights.shortcuts).toBe(idleHeight);
    expect(rig.io.bytes).not.toContain('放大窗口查看全部');
  });

  it('footer 缺席形（无 footer 旧形）：翻转键收速查后段即消失（首轮冷读甲路 F2b——收起不靠 footer 重建间接触帧）', () => {
    const rig = makeInteractive({}, 40); // 无 footer——rebuildFooter 早退
    const probe = probeLayout(rig.backend);
    openShortcuts(rig);
    expect(probe.seen.at(-1)!.ids).toContain('shortcuts');
    rig.io.emitInput('?'); // 翻转键——收起（事件被消费、不下行到编辑器的触帧路）
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(probe.seen.at(-1)!.ids).not.toContain('shortcuts'); // 修前红锚：零帧源——段滞留到下一帧源
  });

  it('关闭提示键名取 keyText 单源（改绑 global.help → f1 后示「F1 / esc 关闭」；首轮冷读乙路锁缺口）', () => {
    const rig = tallRig({ keybindings: { 'global.help': 'f1' } });
    rig.io.emitInput('\x1bOP'); // F1 开速查
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(true);
    expect(rig.io.bytes).toContain('F1 / esc 关闭'); // 修前红锚：硬编码「? / esc 关闭」
    expect(rig.io.bytes).not.toContain('? / esc 关闭');
  });

  it('透明事件不收速查：按键释放相与 IME 预编辑（非新意图——首轮冷读乙路 F5 #1/#2 补锁）；IME 提交收且入稿', () => {
    const rig = tallRig();
    const route = (ev: unknown) => (rig.backend as unknown as { routeEvent(e: unknown): void }).routeEvent(ev);
    openShortcuts(rig);
    // 按键释放相（KeyPhase 'release'——产线推栈无 event types 位 2 故解码器不产，结构化路由直锁判别位）
    route({ kind: 'key', key: 'a', ctrl: false, alt: false, shift: false, meta: false, phase: 'release' });
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(true); // 释放相不是新意图（变异「release 相也算意图」红）
    route({ kind: 'ime', text: ' ni', committed: false }); // 预编辑（组合中）
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(true); // 预编辑不是新意图（变异「预编辑也收速查」红）
    route({ kind: 'ime', text: '你', committed: true }); // 提交
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false); // 提交是新意图——收且入稿
    expect(draftTextOf(rig.backend)).toBe('你');
  });

  describe('收口位锁（首轮冷读乙路 F5 #3–#7——代码已对、补变异锁）', () => {
    /** 退出确认句柄读取（结构化穿透同 draftTextOf 先例） */
    const exitHandleOf = (backend: TuiBackend): { closed: boolean } | null =>
      (backend as unknown as { exitConfirmHandle: { closed: boolean } | null }).exitConfirmHandle;

    it('stop 收速查：复起后不续陈速查', () => {
      const rig = tallRig();
      openShortcuts(rig);
      rig.backend.stop();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「stop 不收速查」红
      rig.backend.start();
      expect(rig.backend.isShortcutsOpen).toBe(false);
      rig.backend.stop();
    });

    it('关闭期反馈帧收速查（R91 ②——07 篇 L252「`?` 速查关」）', () => {
      const rig = tallRig();
      openShortcuts(rig);
      rig.backend.showShutdownFeedback();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「showShutdownFeedback 不收速查」红
      rig.backend.stop();
    });

    it('inline：直开副屏收速查（openHelp——openFullView 编排侧前置收，两模式同路；挂起钩自身收口位另有专项）', () => {
      const rig = tallRig();
      openShortcuts(rig);
      expect(rig.backend.openHelp([])).toBe(true);
      rig.pump();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「openFullView 不收速查」红
      rig.backend.stop();
    });

    it('owned：直开副屏不经驱动挂起钩——编排层 openFullView 统一前置收（首轮冷读乙路 F4；修前红：速查残留）', () => {
      const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 40);
      openShortcuts(rig);
      expect(rig.backend.openHelp([])).toBe(true);
      rig.pump();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 修前红锚：owned 直开路速查残留
      rig.backend.stop();
    });

    it('owned：直开第二路（openDiff——driver.openFull 直开族逐位走 openFullView）同收', () => {
      const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 40);
      openShortcuts(rig);
      expect(rig.backend.openDiff([])).toBe(true);
      rig.pump();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 修前红锚
      rig.backend.stop();
    });

    it('owned：开 picker 收速查（openPicker——owned 模式 picker 收口位）', () => {
      const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 40);
      openShortcuts(rig);
      expect(
        rig.backend.openModelPicker([{ spec: 'zai/glm-5', provider: 'zai', model: 'glm-5' }], undefined, () => {}),
      ).toBe(true);
      rig.pump();
      expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「openPicker 不收速查」红
      rig.backend.stop();
    });

    it('主屏挂起收速查（suspendMain——外编 / shell 交出形不经 openFull：onDriverSuspended 自身收口位；两模式同形）', () => {
      for (const mode of ['inline', 'owned'] as const) {
        const rig = makeModeRig(mode, { footer: FOOTER_RIG }, 40);
        openShortcuts(rig);
        rig.backend.suspendMain(); // 挂起钩同步触发
        expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「onDriverSuspended 不收速查」红
      }
    });

    it('退出确认面板收速查（程序化 requestQuit——不经输入事件，锁 openExitConfirm 自身收口位）', () => {
      const rig = makeModeRig('owned', { footer: FOOTER_RIG, countRunningTasks: () => 1 }, 40);
      openShortcuts(rig);
      // 结构化穿透调退出请求收口（R91 ①）：运行中任务 N ≥ 1 → 弹退出确认面板
      (rig.backend as unknown as { requestQuit(activationKey?: string): void }).requestQuit();
      expect(exitHandleOf(rig.backend)).not.toBeNull(); // 确认面板已开
      expect(rig.backend.isShortcutsOpen).toBe(false); // 变异「openExitConfirm 不收速查」红
      rig.pump();
      expect(rig.calls.quit).toBe(0); // 确认前不退
      rig.backend.stop();
    });
  });

  it('程序化换稿同拍收速查（历史召回 / 命令回填 / 应答恢复等 setText 路不经输入事件——稿件非空即收）', () => {
    const rig = tallRig();
    openShortcuts(rig);
    expect(rig.backend.isShortcutsOpen).toBe(true);
    (rig.backend as unknown as { editor: { setText(text: string): void } }).editor.setText('回填稿');
    rig.pump();
    expect(rig.backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(rig.backend)).toBe('回填稿');
  });

  it('布局：shortcuts 段两模式均出（编辑器上方）且只吃梯后余量；收起后段消失；纯函数段序——速查在补全弹层之前', () => {
    for (const mode of ['inline', 'owned'] as const) {
      const rig = makeModeRig(mode, { footer: FOOTER_RIG }, 40);
      const probe = probeLayout(rig.backend);
      openShortcuts(rig);
      const opened = probe.seen.at(-1)!;
      expect(opened.ids).toContain('shortcuts');
      expect(opened.ids.indexOf('shortcuts')).toBeLessThan(opened.ids.indexOf('editor')); // 速查在编辑器上方
      expect(opened.heights.shortcuts!).toBeGreaterThan(10); // 全量行集（owned 40 行帽 26——余量 21 截断形亦 > 10）
      expect(opened.total).toBeLessThanOrEqual(mode === 'owned' ? editorHeightCapForMode(40, 'owned') : 39);
      rig.io.emitInput('?');
      rig.pump();
      expect(rig.backend.isShortcutsOpen).toBe(false);
      expect(probe.seen.at(-1)!.ids).not.toContain('shortcuts');
      rig.backend.stop();
    }
    // 余量律：10 行屏（预算 9）——速查实得 = 预算 − 其余段实占和（只吃梯后余量）、总高恰等预算；
    // 编辑器与状态行实得同开速查前（速查不挤任何既有段）
    const small = makeModeRig('inline', { footer: FOOTER_RIG }, 10);
    const probe = probeLayout(small.backend);
    small.pump();
    const beforeOpen = probe.seen.at(-1)!;
    openShortcuts(small);
    const latest = probe.seen.at(-1)!;
    expect(latest.ids).toContain('shortcuts');
    expect(latest.heights.editor).toBe(beforeOpen.heights.editor);
    expect(latest.heights.status).toBe(beforeOpen.heights.status);
    expect(latest.heights.shortcuts!).toBe(9 - (latest.total - latest.heights.shortcuts!));
    expect(latest.heights.shortcuts!).toBeGreaterThan(0);
    expect(latest.total).toBe(9);
    small.backend.stop();
    // 纯函数：inline 与 owned 两分支的段序——shortcuts 紧在 popup 之前
    const noop = (): void => {};
    const withShortcutsRender = (overrides: Partial<FixedLayoutMeasure>): FixedLayoutMeasure => ({
      ...measureBase(overrides),
      renderSegments: { ...measureBase(overrides).renderSegments, shortcuts: noop },
    });
    const seg = withShortcutsRender({ shortcuts: 6, popup: 3 });
    expect(layoutFixed(seg).layout.segments.map((s) => s.id)).toEqual(['shortcuts', 'popup', 'editor', 'status']);
    expect(layoutFixed(seg).layout.segments.find((s) => s.id === 'shortcuts')?.height).toBe(6);
    // 直渲闭包缺席（调用方违约防御）：段不出、高不占——不与其余段抢预算
    expect(layoutFixed(measureBase({ shortcuts: 6, popup: 3 })).layout.segments.map((s) => s.id)).toEqual([
      'popup',
      'editor',
      'status',
    ]);
    const ownedSeg = withShortcutsRender({
      shortcuts: 6,
      popup: 3,
      owned: { views: [], editorReplaced: false, maxTotalRows: 16 },
    });
    expect(layoutFixed(ownedSeg).layout.segments.map((s) => s.id)).toEqual(['shortcuts', 'popup', 'editor', 'status']);
    // 余量不足：速查想占 9 入 10 行屏（预算 9 − 编辑器 5 − 状态行 1 = 3）
    const tight = withShortcutsRender({ rows: 10, shortcuts: 9 });
    const tightOut = layoutFixed(tight);
    expect(tightOut.layout.segments.find((s) => s.id === 'shortcuts')?.height).toBe(3);
    expect(tightOut.layout.total).toBeLessThanOrEqual(9);
  });
});

/* 空态引导几何（五件批 A+B 随迁；2026-12-09 Phase 0 P0-G 随迁）：空稿固定区 4
 *（编辑器 3 + 状态 1）——10 行屏转录区 5 行恰容 5 行引导（末行免尾随 LF 不触滚，
 * P0-D），9 行屏转录区仅 4 行容不下、drawEmptyGuide「放不下不写」诚实缺席（生
 * 产语义正确）。本 describe 锁的是引导**门控语义**（块集 × 稿件 × 忙闲 × 切
 * 焦）非紧几何——用 14 行屏（转录区 8，区域内行为稳定），缺席律由本 describe
 * 末测锁定（sweep23-件3：9 行屏诚实缺席——直接回归锁：修前序复原即红，挖 24
 * 勘正原注「突变形」低估） */
const GUIDE_ROWS = 14;

describe('主屏空态引导（07 §4.1 空转写态注 2026-10-05——零块空稿态转录区引导）', () => {
  it('零块空稿态引导在场 / 输稿退场 / 清稿复现（门控三源：块集 × 稿件 × 忙闲）', () => {
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    expect(io.bytes).toContain('输入消息开始对话——? 查看快捷键'); // 零块空稿闲态——引导在场（修前红：无引导）
    expect(io.bytes).toContain('berry-agent'); // logo 字形行（启动动画字形语系）
    io.reset();
    io.emitInput('字'); // 输稿——稿件翻转退场
    expect(io.bytes).not.toContain('输入消息开始对话'); // 非空稿退场
    io.reset();
    io.emitInput('\x7f'); // 退格清稿——复现
    expect(io.bytes).toContain('输入消息开始对话——? 查看快捷键');
    io.reset();
    emit(backend, { type: 'agent_start' }); // 忙态——空转写态是就绪态概念，忙期归任务行/busy 教学位
    expect(io.bytes).not.toContain('输入消息开始对话'); // 忙态退场
    io.reset();
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('输入消息开始对话——? 查看快捷键'); // 收尾复现（仍零块空稿）
  });

  it('首块到达即退场零滞留（D 段并账 EL 清引导尾行——append-only 区不残屏）', () => {
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    expect(io.bytes).toContain('输入消息开始对话'); // 基线在场（5 行引导：字形 3 + 空 1 + 提示 1）
    io.reset();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '你好', timestamp: 1 } });
    expect(io.bytes).toContain('你好'); // 首块（user 块 3 行：空行包夹 + › 前缀行）覆写引导首三行
    expect(io.bytes).not.toContain('输入消息开始对话'); // 引导退场（块集非零门控）
    // 零滞留锁：引导 5 行 − 块 3 行 = 尾 2 行必须 EL 清（修前红：无引导账可清——
    // EL 数 0；实现后恰 2——多余 EL 即清账漂移，少即残屏）
    expect(io.bytes.match(/\x1b\[K/g)?.length ?? 0).toBe(5); // B 段 3 行行尾 EL（writeLine 07 L206）+ D 段清引导尾 2 行 = 5
  });

  it('提交清稿的等回声抑制：非命令草稿提交后回声未落前不闪引导', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION, onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    expect(io.bytes).toContain('输入消息开始对话'); // 基线在场
    io.reset();
    io.emitInput('字');
    io.emitInput('\r'); // 提交清稿——裸 onSubmit 形无用户块回声（等回声窗）
    expect(submitted).toEqual(['字']); // 提交已达（防空洞断言——清稿确已发生）
    expect(io.bytes).not.toContain('输入消息开始对话'); // 修前红位：清稿瞬间零块空稿——引导闪现一帧
    io.emitInput('再'); // 再键入（非空稿）——等回声抑制位复位
    io.emitInput('\x7f'); // 清稿回零块空稿
    expect(io.bytes).toContain('输入消息开始对话'); // 复现（抑制已复位——诚实态非残锁）
  });

  it('切焦即新观察窗：旧焦等回声抑制位不跨切焦携带——空会话新焦引导即时在场', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: 'sA', onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    io.emitInput('字');
    io.emitInput('\r'); // 提交清稿——等回声窗置位（回声未落：submissions 的 user 块 write-behind 窗内）
    expect(submitted).toEqual(['字']); // 防空洞断言——置位前提确达
    io.reset();
    // 切焦空会话 B（repaint 是焦点切换权威信号——切焦即新观察窗）：修前红——
    // awaitingEcho 跨切焦存续，新焦零块空会话的引导被旧焦瞬态抑制（直到编辑器
    // 再键入才解锁——旧焦在途稿件不携带到新焦）
    backend.onRepaint('sB', [], null);
    expect(io.bytes).toContain('输入消息开始对话'); // 修前恒缺席
  });

  it('同会话 refresh 重画不清位：等回声抑制跨同焦 repaint 存续（write-behind 窗防误闪——回归锁）', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: 'sA', onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    io.emitInput('字');
    io.emitInput('\r'); // 等回声窗置位（回声未落）
    io.reset();
    // 同焦 refresh seam 重画（投影回写未含在途稿件——误清位会在重画帧闪引导一帧）：
    // 抑制位维持，与切焦支分治（切焦无条件清 / 同焦条件 settle）
    backend.onRepaint('sA', [], null);
    expect(io.bytes).not.toContain('输入消息开始对话'); // 抑制在场（非残锁——回声落地或再键入即复位）
  });

  it('瞬时行落地即收引导不沉底（第四门——notify 推进 durable 末，引导不随行追画）', () => {
    const io = new MemoryTerminalIO(COLS, GUIDE_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    expect(io.bytes).toContain('输入消息开始对话'); // 基线在场
    io.reset();
    backend.notify('一行通知');
    expect(io.bytes).toContain('一行通知');
    expect(io.bytes).not.toContain('输入消息开始对话'); // 修前红位：引导随瞬时行沉底追画（逐次下潜触滚漂账）
    io.reset();
    backend.notify('后继通知');
    expect(io.bytes).toContain('后继通知');
    expect(io.bytes).not.toContain('输入消息开始对话'); // 追画修前红第二面：后续瞬时行下不再现引导
    // 权威清点门重置语义：notify 保全档行入清点账——repaint 重放后仍占转录区，
    // 引导按门保持退场（清点量非零 = 重建后转录区非纯净）
    backend.onRepaint(SESSION, [], null);
    expect(io.bytes).toContain('一行通知'); // 保全档重放（权威重建补吐——竞窗根因修锁面）
    expect(io.bytes).not.toContain('输入消息开始对话');
  });

  it('【sweep23-件3 修前红→直接回归锁——修前序复原即红】「放不下不写」缺席律：9 行屏转录区 4 < 引导 5 行——诚实缺席零画出（Phase 0 P0-G 空框 5→3 后 10 行屏可容 5 行引导、缺席屏高迁 9；删缺席守卫突变路同断言亦红）', () => {
    const io = new MemoryTerminalIO(COLS, 9); // 固定区 4（编辑器 3 + 状态 1）+ 间隔 1 → 转录区 4 行 < 引导 5 行
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    expect(io.bytes).toContain('›'); // 固定区在场（缺席不殃及主屏——编辑器与状态行如常写出）
    expect(io.bytes).not.toContain('输入消息开始对话'); // 引导放不下不写——诚实缺席优于截半画出一半字形
  });
});

/* 头卡几何注：18 行屏转录区 12 行——头卡 4（前导空行 + 首行 + model + directory；
 * danger 档 +1 权限行）+ 引导 5 + 余量；共存/退场/抑制三面在足容几何下锁语义
 * （渲染形细节归 transcript.test 头卡 describe） */
describe('会话头卡（R29/spec-1 去框——07 §4.1 2026-12-02 翻档注；承 2026-10-10 R-7 durable 首块）', () => {
  const HEADER = { version: '0.1.1', model: 'zhipu/glm-4.7', directory: '/Users/w/demo' };
  const HEADER_ROWS = 18;

  it('注入即首帧头卡（平面形：>_ 首行 + model 行 + 五列缩进目录行，无框字符——修前红：圆角框在场）；注入缺席旧形零头卡', () => {
    const io = new MemoryTerminalIO(COLS, HEADER_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION, sessionHeader: HEADER });
    backend.start();
    // 首行三段各属 SGR 游程（>_ accent/名 bold/版本 dim）、model 行标签 dim + 值裸
    // ——跨段纯文本被转义码切割，剥除后整行连续（段形细节归 transcript.test styled 层锁）
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('  >_ berry-agent (v0.1.1)');
    expect(screen).toContain('  model: zhipu/glm-4.7');
    expect(screen).toContain('     /Users/w/demo'); // 目录行：五列缩进裸路径（无 'directory: ' 标签）
    expect(screen).not.toContain('directory: ');
    // 帧断言头卡无框（规范 R29/spec-1）：圆角框符全屏零出现（修前红位）
    for (const ch of ['╭', '╮', '╰', '╯', '│']) expect(screen).not.toContain(ch);
    // 缺席旧形（确定性测试基线零扰动——footer 门控同律）
    const bare = new MemoryTerminalIO(COLS, HEADER_ROWS);
    new TuiBackend(bare, { sessionId: SESSION }).start();
    expect(bare.bytes).not.toContain('>_ '); // 引导 logo 字形行不含 >_ 前缀——判据纯头卡
  });

  it('danger 档权限提示行：permissionWord 在场即多一行（标签 dim + 值 error bold 的 SGR 面）；缺席零行', () => {
    const io = new MemoryTerminalIO(COLS, HEADER_ROWS);
    new TuiBackend(io, { sessionId: SESSION, sessionHeader: { ...HEADER, permissionWord: '无沙箱' } }).start();
    expect(stripAnsi(io.bytes)).toContain('  权限：无沙箱');
    // 值段 SGR：bold（参数 1）与 error 前景同序列发出（buildSgr 律——bold 先于 fg）
    expect(io.bytes).toMatch(/\x1b\[1;[0-9;]+m无沙箱/);
    const bare = new MemoryTerminalIO(COLS, HEADER_ROWS);
    new TuiBackend(bare, { sessionId: SESSION, sessionHeader: HEADER }).start();
    expect(stripAnsi(bare.bytes)).not.toContain('权限：');
  });

  it('头卡与空态引导并存 + 首对话块到达退场（修前红：零块判据旧形 snapshot.length===0 头卡在场恒 false——引导饿死永不显示）', () => {
    const io = new MemoryTerminalIO(COLS, HEADER_ROWS);
    const backend = new TuiBackend(io, { sessionId: SESSION, sessionHeader: HEADER });
    backend.start();
    expect(io.bytes).toContain('>_ '); // 头卡在场（durable 首块 top:0——段内子串判据）
    expect(io.bytes).toContain('输入消息开始对话——? 查看快捷键'); // 修前红位：头卡在场引导饿死
    io.reset();
    emit(backend, { type: 'message_end', message: { role: 'user', content: '你好', timestamp: 1 } });
    expect(io.bytes).toContain('你好'); // 首对话块落在头卡之下（块间空行制——头卡与首块间垫行）
    io.reset();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('输入消息开始对话'); // 退场不闪回（对话块非零门控 + D 段并账清引导尾行）
  });

  it('头卡不误复位等回声抑制（修前红：旧判据 snapshot.length>0 头卡在场恒真——提交后首个信封即刻解锁闪引导）', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, HEADER_ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      sessionHeader: HEADER,
      onSubmit: (_sid, text) => submitted.push(text),
    });
    backend.start();
    io.emitInput('字');
    io.emitInput('\r'); // 提交清稿——等回声窗置位（用户块回声 write-behind 未落）
    expect(submitted).toEqual(['字']); // 防空洞断言——置位前提确达
    io.reset();
    // 事件信封先于回声窗收口（agent_start/end 皆不落对话块）：修前旧判据在
    // agent_start 即刻误复位抑制——agent_end 闲态引导闪现；修后头卡不计对话
    // 块、抑制维持至真用户块回声落地
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('输入消息开始对话'); // 修前红位
  });
});

describe('TuiBackend footer 扩容段（三反馈批B→V-4 注⑪ 翻档——档位段 + 累计段；忙态速度段退役 → 本轮段）', () => {
  it('缺席缩位：tiers 子段 null / 累计零耗不虚报', () => {
    const { io } = makeBackend({
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: null, thinking: null, sandbox: '只读' }),
        sessionSpent: () => 0,
        cwdLabel: () => 'w',
      },
    });
    expect(io.bytes).toContain('只读'); // 行2 沙箱原词（模式/思考子段缩位）
    expect(io.bytes).not.toContain('累计'); // 会话累计零耗不显段（冷启动零噪声）
  });

  it('档位切换即时刷：公开刷新面拉取 pull 闭包现值（选定闭包消费位）', () => {
    let tiers: { mode: string | null; thinking: string | null; sandbox: string | null } = {
      mode: 'Auto',
      thinking: '思考中',
      sandbox: '只读',
    };
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: { tiers: () => tiers, cwdLabel: () => 'w' },
    });
    backend.start();
    expect(stripAnsi(io.bytes)).toContain('思考中');
    io.reset();
    tiers = { mode: 'YOLO', thinking: '思考高', sandbox: '无沙箱' };
    backend.refreshFooter(); // 公开刷新面（批B——档位切换点即时刷）
    expect(io.bytes).toContain('YOLO · 思考高');
    expect(io.bytes).toContain('无沙箱'); // 行2 沙箱原词同刷
    expect(stripAnsi(io.bytes)).not.toContain('思考中');
  });

  it('agent_end 刷累计段（run 落账后拉取现值——⑥a 刷新锚）', () => {
    let spent = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: { tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读' }), sessionSpent: () => spent },
    });
    expect(io.bytes).not.toContain('累计'); // 零耗不显段
    io.reset();
    spent = 500;
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('累计 500'); // agent_end 拉取锚（批B→注⑪⑥a）
  });

  it('忙态任务行拼本轮段（估值器消费位——message_end 真值收口后工具相位持续显示；速度段退役）', () => {
    const { io, backend, clock } = makeInteractive({
      sessionId: 's1',
      footer: { tiers: () => ({ mode: 'Auto', thinking: '思考高', sandbox: '只读' }) },
    });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('你好世') });
    // 真值收口：usageMsg(100) 的 output = 50（faux 覆写同律——本轮 N 恒真值读数）
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    clock.advance(1);
    io.bytes = '';
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    clock.advance(1); // 泵帧
    expect(stripAnsi(io.bytes)).toContain('⚙ 搜索文本 … · 本轮  50'); // 工具段后拼本轮段（' · ' 连接）
    expect(io.bytes).not.toContain('tok/s'); // 速度段退役（注⑪⑦——速度面归行1 笔3）
  });
});

describe('TuiBackend 候跑提交 + 模型循环键（挂账解挂批 2026-09-15；footer 模型段活写 V-4 注⑪② 回迁——ctrl+p 联动）', () => {
  /** 键位三件 rig：提交柄记录 opts 第三参 + 模型循环柄计次 */
  function makeKeyRig(options: Partial<TuiBackendOptions> = {}) {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const clock = new ManualClock();
    const submitted: Array<[string, string, { queueFollowUp?: boolean } | undefined]> = [];
    const modelCycles: number[] = [];
    const backend = new TuiBackend(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      fpsCap: 1e6,
      sessionId: 's1',
      onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]),
      onModelCycle: () => modelCycles.push(1),
      ...options,
    });
    backend.start();
    io.bytes = '';
    return { io, backend, clock, submitted, modelCycles, pump: () => clock.advance(1) };
  }

  it('Tab（kitty 9u / legacy 0x09）忙态 → onSubmit 第三参携候跑标记；enter 提交无标记；alt+enter 换行无标记（R25 ③）', () => {
    const { io, submitted, backend, pump } = makeKeyRig();
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true); // 忙态——Tab 入队判据命中
    io.emitInput('候跑文');
    pump();
    io.emitInput('\x1b[9u'); // kitty 形 Tab
    pump();
    io.emitInput('普通文');
    pump();
    io.emitInput('\r');
    pump();
    // 键序可区分：两提交文本互异 + 标记位互异
    expect(submitted).toEqual([
      ['s1', '候跑文', { queueFollowUp: true }],
      ['s1', '普通文', undefined],
    ]);
  });

  it('R55 让位后 ctrl+p 不再触发 onModelCycle（归 editor.history-prev）；用户自绑后仍走 onModelCycle 且柄缺席不炸', () => {
    const withHandle = makeKeyRig();
    withHandle.io.emitInput('\x10'); // ctrl+p：R55 起缺省归翻阅，不触发模型循环
    withHandle.pump();
    expect(withHandle.modelCycles).toHaveLength(0);

    // 用户自绑 f9 到 global.model-cycle 仍可达
    const cycles: number[] = [];
    const custom = makeInteractive({
      keybindings: { 'global.model-cycle': 'f9' },
      onModelCycle: () => cycles.push(1),
    });
    custom.io.emitInput('\x1b[20~'); // F9
    custom.pump();
    expect(cycles).toHaveLength(1);
  });

  it('global.model-cycle 撤下缺省 ctrl+p（R161 复核——同 R55 让位）：ctrl+p 不再触发循环；用户自绑 f8 后触发 onModelCycle；柄缺席不炸', () => {
    const defaultRig = makeKeyRig();
    defaultRig.io.emitInput('\x10'); // ctrl+p 默认不再绑定 model-cycle
    defaultRig.pump();
    expect(defaultRig.modelCycles).toHaveLength(0);

    const boundRig = makeKeyRig({ keybindings: { 'global.model-cycle': 'f8' } });
    boundRig.io.emitInput('\x1b[19~'); // F8 命中自绑的 global.model-cycle
    boundRig.pump();
    expect(boundRig.modelCycles).toHaveLength(1);

    const io = new MemoryTerminalIO(COLS, ROWS);
    const bare = new TuiBackend(io, { sessionId: 's1', keybindings: { 'global.model-cycle': 'f8' } }); // 柄缺席形
    bare.start();
    io.bytes = '';
    io.emitInput('\x10'); // 不炸（缺席 = 键不劫持）——ctrl+p 归翻阅：空稿无史 no-op，帧仅光标重声明
    expect(io.bytes).not.toContain('切换');
  });
});

describe('TuiBackend ctrl+d 两态 + 档位模式循环键（R26 两态——2026-12-02 TUI 对标 Codex 批 07 §4.1 L253 翻档注：防误退两步序退役；shift+tab 增册承 2026-10-05 ZCode 对标批）', () => {
  it('两态之一：非空草稿 ctrl+d 不进退闸——删后一字（不退、无回执）；逐字删空后次击 → onQuit', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('a');
    pump();
    io.emitInput('\x1b[H'); // Home——光标归行首（末行行尾 ctrl+d 无操作——deleteForward 既有语义）
    io.bytes = ''; // 首击帧起收窗
    io.emitInput('\x04'); // 非空稿——层① 不消费透传编辑器 delete-forward
    pump();
    expect(calls.quit).toBe(0); // 不退
    expect(io.bytes).not.toContain('已清空'); // 修前红锚：两步序「已清空——再按 Ctrl+D 退出」回执
    io.emitInput('\x04'); // 稿已空——空稿腿直退
    pump();
    expect(calls.quit).toBe(1);
  });

  it('回搜态 ctrl+d：搜索态吃尽（预览稿非用户草稿——不删不退；escape/ctrl+c 收搜归位）', () => {
    const { io, calls, pump } = makeInteractive({ history: { seed: ['hello'], onRecord: () => {} } });
    io.emitInput('\x12'); // ctrl+r 开搜
    pump();
    io.emitInput('he'); // 预览入稿
    pump();
    io.emitInput('\x04');
    pump();
    expect(calls.quit).toBe(0); // 修前红锚：两步序清稿腿清掉预览 + 回执
    expect(io.bytes).toContain('回搜'); // 搜索态仍在
  });

  it('两态之二：空稿 + 无浮层 = 单击直退（不变位——无清稿回执）', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('\x04');
    pump();
    expect(calls.quit).toBe(1);
    expect(io.bytes).not.toContain('已清空');
  });

  it('shift+tab → onModeCycle 柄（层③.5 应用动作路——ctrl+p 同构接法）；柄缺席不炸', () => {
    const modeCycles: number[] = [];
    const withHandle = makeInteractive({ onModeCycle: () => modeCycles.push(1) });
    withHandle.io.emitInput('\x1b[Z'); // CSI Z = shift+tab
    withHandle.pump();
    expect(modeCycles).toHaveLength(1);

    const io = new MemoryTerminalIO(COLS, ROWS);
    const bare = new TuiBackend(io, { sessionId: 's1' }); // 柄缺席形
    bare.start();
    io.bytes = '';
    io.emitInput('\x1b[Z'); // 不炸（缺席 = 键不劫持——透传编辑器终局丢弃）
    expect(io.bytes).toBe('');
  });
});

describe('TuiBackend shell 直达（挖掘 47 轮件 B——07 §4.1 shell 直达条款：`!` 前缀）', () => {
  it("'!' 起稿 footer 行1 模式槽换词 shell + danger 档；删 '!' 退态归位；行中 '!' 不触发", () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
    });
    backend.start();
    expect(io.bytes).toContain('Auto'); // 基线（非 shell 态归 tiers）
    io.reset();
    io.emitInput('!git'); // 行首 '!' 即进态（派生态判据——打即进）
    expect(io.bytes).toContain('shell'); // 模式槽换词（沙箱档词在 shell 直达态不适用——诚实呈现）
    expect(io.bytes).not.toContain('Auto');
    // danger 档断言（16 档降采实出 SGR + 词连缀——覆写漏置 danger 旗必红：
    // 漏旗时模式词走 footerStyle 灰档 \x1b[90m，31 vs 90 一字符差即回归信号；
    // MemoryTerminalIO 无色档参数恒 16 档，truecolor 38;2 形不可达。R82 起 error 取
    // 终端 ANSI 色板位 1（各色域档同值——原 9 号亮红退役）；主题 × 状态合流批起
    // footer danger 走 status 单源工厂 Failure 档**恒 bold**——07 篇 L196 R72 批注 ②
    // 「status 消费位（…footer danger、goal 暂停相）取终端 ANSI 色板位 2／1 且恒 bold」
    // + L207「status 消费位恒 bold」：旧锚 `\x1b[31mshell` → `\x1b[1;31mshell`）
    expect(io.bytes).toContain('\x1b[1;31mshell');
    expect(io.bytes).not.toContain('\x1b[31mshell'); // 无 bold 旧形退场
    io.reset();
    io.emitInput('\x15'); // ctrl+u 删正文 'git'（仍在 bashMode，正文空）
    io.emitInput('\x7f'); // 行首退格退出 bashMode（R64 状态机）
    expect(io.bytes).not.toContain('shell');
    expect(io.bytes).toContain('Auto'); // 归位（tiers 透传恢复）
    io.reset();
    io.emitInput('a!'); // 行中 '!' 非首——不触发
    // 差分帧证未换词：换词必落帧（shellModeOn 翻转才 rebuildFooter——行1 重画），
    // 未翻转则行1 零重画（'Auto' 在屏未变不重出）——'shell' 全帧缺席即证
    expect(io.bytes).not.toContain('shell');
  });

  it("前导空格逃逸（R18 翻档 + R64 状态机）：' !git' 不进 shell 态（footer 不换词）；删去前导空格露出字面 `!` 亦不进 bashMode（codex chat_composer.rs:5800 同律）", () => {
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
    });
    backend.start();
    expect(io.bytes).toContain('Auto'); // 基线（非 shell 态归 tiers）
    io.reset();
    io.emitInput(' !git'); // 前导空格——判据改裸 startsWith('!')：非行首直接 '!' 不进态
    expect(io.bytes).not.toContain('shell'); // 修前：trimStart 判据进态（模式槽换词）
    io.reset();
    io.emitInput('\x01'); // ctrl+a 行首
    io.emitInput('\x1b[C'); // → 空格后
    io.emitInput('\x7f'); // 退格删前导空格 → 露出字面 '!git'，R64 状态机下不进 bashMode
    expect(bashModeOf(backend)).toBe(false);
    expect(io.bytes).not.toContain('shell');
  });

  it("前导空格逃逸（R18 翻档）：' !cmd' 提交按普通文本送模型、shell seam 零达；行首 '!cmd' 仍直达", () => {
    const commands: string[] = [];
    const { io, calls, pump } = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    io.emitInput(' !git status');
    pump();
    io.emitInput('\r');
    pump();
    expect(commands).toEqual([]); // 修前：['git status'] 直达 shell（提交路 trim 后 '!' 起头拦）
    expect(calls.submitted).toEqual([['s1', '!git status']]); // 送模型（提交文已 trim——既有提交语义不变）
    io.emitInput('!ls');
    pump();
    io.emitInput('\r');
    pump();
    expect(commands).toEqual(['ls']); // 行首直接 '!' 维持直达
    expect(calls.submitted).toEqual([['s1', '!git status']]);
  });

  it("'!' 提交路由：剥前缀净命令走 seam + onSubmit 零达 + 忙态 Tab 候跑旗忽略同走（R25 ① 例外位）", () => {
    const commands: string[] = [];
    const { io, backend, calls, pump } = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    io.emitInput('!git status');
    pump();
    io.emitInput('\r');
    pump();
    expect(commands).toEqual(['git status']); // 剥 '!' 净命令
    expect(calls.submitted).toEqual([]); // 不进模型消息（timeline 零污染）
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true); // 忙态——Tab 入队判据命中
    io.emitInput('!  ls -la  ');
    pump();
    io.emitInput('\t'); // Tab 候跑形——queueFollowUp 旗忽略，同走 bang 路由
    pump();
    expect(commands).toEqual(['git status', 'ls -la']); // 首尾空白剥净
    expect(calls.submitted).toEqual([]);
  });

  it("裸 '!' 用法 fail-loud + seam 缺席诚实拒（不兜底进模型消息）", () => {
    const { io, calls, pump } = makeInteractive(); // seam 缺席
    io.emitInput('!');
    pump();
    io.emitInput('\r');
    pump();
    expect(io.bytes).toContain('! 后接命令'); // 用法 warn（/exit 带参同律）
    expect(calls.submitted).toEqual([]);
    io.bytes = '';
    io.emitInput('!ls');
    pump();
    io.emitInput('\r');
    pump();
    expect(io.bytes).toContain('当前界面不支持 shell 直达'); // 诚实拒（/exit onQuit 缺席形同律）
    expect(calls.submitted).toEqual([]); // 永不兜底 onSubmit
  });

  it('停机后提交静默丢弃（lifecycle 闸——onSubmit 同闸语义）', () => {
    const commands: string[] = [];
    const { io, backend, pump } = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    backend.stop();
    io.emitInput('!ls');
    pump();
    io.emitInput('\r');
    pump();
    expect(commands).toEqual([]); // 停机静默丢弃
    expect(io.bytes).not.toContain('不支持'); // 零通知（闸在 seam 判前——非诚实拒形）
  });

  it('R64 bashMode 状态机（终裁 15 取甲——07 §4.1 L362 翻档注）：空稿键入 `!` 吸收为提示符态不入正文；续敲正文；删空退态（修前红：`!` 留正文）', () => {
    const commands: string[] = [];
    const { io, backend, pump } = makeInteractive({
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
      runDirectShell: (command) => commands.push(command),
    });
    io.emitInput('!'); // 空稿键入 !——进 bashMode，! 不入正文
    pump();
    expect(draftTextOf(backend)).toBe(''); // 修前红：'!'
    expect(bashModeOf(backend)).toBe(true);
    expect(io.bytes).toContain('shell'); // footer 模式槽换词维持
    expect(io.bytes).toContain('!'); // 提示符列画 `!`（R64——视图同读 model.isBashMode）
    io.emitInput('ls'); // 续敲正文
    pump();
    expect(draftTextOf(backend)).toBe('ls');
    // 提交文本含 `!` 前缀——走 shell 直达（R28 直达卡头形不变）
    io.emitInput('\r');
    pump();
    expect(commands).toEqual(['ls']);
    expect(bashModeOf(backend)).toBe(false); // 提交清稿退态
    // 删空退态：进 bashMode 后退格到正文空 → 退态
    io.emitInput('!');
    pump();
    expect(bashModeOf(backend)).toBe(true);
    io.emitInput('\x7f'); // 退格（正文已空——退 bashMode）
    pump();
    expect(bashModeOf(backend)).toBe(false);
    expect(draftTextOf(backend)).toBe('');
  });

  it('R64 `\\!` 整体作字面文本不吸收（反斜杠不剥——与 L252 R37 同律）：稿面 `\\!ls` 提交原样送模型、shell 零达', () => {
    const commands: string[] = [];
    const { io, backend, calls, pump } = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    io.emitInput('\\!ls');
    pump();
    expect(draftTextOf(backend)).toBe('\\!ls'); // 修前红：bashMode 吸收后正文变 '\\ls'（若误吸收）
    expect(bashModeOf(backend)).toBe(false);
    io.emitInput('\r');
    pump();
    expect(commands).toEqual([]);
    expect(calls.submitted).toEqual([['s1', '\\!ls']]); // 反斜杠原样保留送模型（codex literal 不剥）
  });

  it('R64 bash 态空稿 Esc 退出态（排在 escape 分诊之前——R26 ctrl+c 序不涉）：稿空、shellModeOn false、footer 模式槽复原', () => {
    const { io, backend, clock, pump } = makeInteractive({
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
    });
    io.emitInput('!'); // 进 bashMode
    pump();
    expect(io.bytes).toContain('shell');
    expect(bashModeOf(backend)).toBe(true);
    io.bytes = '';
    io.emitInput('\x1b'); // Esc（lone-ESC 挂起——判定窗推进后 settle）
    escapePump(clock);
    pump();
    expect(bashModeOf(backend)).toBe(false); // 修前红：仍 true（Esc 落终局丢弃）
    expect(io.bytes).toContain('Auto'); // 模式槽复原
    expect(io.bytes).not.toContain('shell');
    expect(draftTextOf(backend)).toBe('');
  });

  it('R64 粘贴 `!ls` 吸收为提示符态（codex paste_input.rs:45 sync_bash_mode_from_text）', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[200~!ls\x1b[201~');
    pump();
    expect(draftTextOf(backend)).toBe('ls'); // 修前红：'!ls'
    expect(bashModeOf(backend)).toBe(true);
  });

  it('R64 历史召回 `!ls` 史目同吸收（↑ 召回后 Tab 无效、Enter 直达）', () => {
    const commands: string[] = [];
    const { io, backend, pump } = makeInteractive({
      history: { seed: ['!ls', 'plain'], onRecord: () => {} },
      runDirectShell: (command) => commands.push(command),
    });
    io.emitInput('\x1b[A'); // 空稿 ↑ 召回 '!ls'
    pump();
    expect(draftTextOf(backend)).toBe('ls'); // 修前红：'!ls' 留正文
    expect(bashModeOf(backend)).toBe(true);
    io.emitInput('\t'); // 闲态且无排队的直达稿 Tab 无效
    pump();
    expect(commands).toEqual([]);
    io.emitInput('\r');
    pump();
    expect(commands).toEqual(['ls']);
  });

  it("ask 应答窗 '!...' 是应答非命令（调用序天然排除——回归锁）", async () => {
    const commands: string[] = [];
    const { io, backend, pump } = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    const p = backend.input('问？'); // 应答窗接管主编辑器
    pump();
    io.emitInput('!cmd\r'); // '!' 开头应答整串
    pump();
    await expect(p).resolves.toBe('!cmd');
    expect(commands).toEqual([]); // bang 路由未达（ask 分支先行）
  });
});

describe('TuiBackend Ctrl+X leader 前缀键系（2026-10-05 ZCode TUI 对标批 B4——07 §4.1 定形注）', () => {
  /** leader rig：footer 注入（提示位观测）+ 分支柄记录 */
  function leaderRig(options: Partial<TuiBackendOptions> = {}) {
    const branches: string[] = [];
    const rig = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      onLeaderBranch: (branch) => branches.push(branch),
      ...options,
    });
    return { ...rig, branches };
  }

  it('arm 入态 + 待续提示在场；四分支字母命中即消费（字母不入稿——吞字锁）', () => {
    const { io, calls, branches, pump } = leaderRig();
    io.emitInput('\x18'); // ctrl+x——五闸全开（空稿闲态无浮层）入待续态
    pump();
    expect(io.bytes).toContain('Ctrl+X 已按 · b 任务 · c 复制 · m 模型 · h 帮助'); // 待续提示（footer 教学位；挖掘 36 轮批 [2] c 扩集随迁）
    io.bytes = '';
    io.emitInput('b'); // 分支字母——text 路拦截
    pump();
    expect(branches).toEqual(['jobs']); // 分发命中
    expect(io.bytes).not.toContain('b'); // 修前红锚：字母不入稿（提示/稿面零裸 b——b 被分支消费）
    io.emitInput('\r'); // 空稿提交零动作——证稿恒空
    pump();
    expect(calls.submitted).toEqual([]);
    // m / h / c 三分支同形（各自重新 arm——c 扩集〔挖掘 36 轮批 [2〕〕）
    io.emitInput('\x18');
    pump();
    io.emitInput('m');
    pump();
    io.emitInput('\x18');
    pump();
    io.emitInput('h');
    pump();
    io.emitInput('\x18');
    pump();
    io.emitInput('c');
    pump();
    expect(branches).toEqual(['jobs', 'model', 'help', 'copy']);
  });

  it('非匹配字母解除 + 透传入稿（吞零键）；提示随解除退场', () => {
    const { io, branches, pump } = leaderRig();
    io.emitInput('\x18');
    pump();
    io.bytes = '';
    io.emitInput('z'); // 非分支字母（原例 'c' 已入册 copy 分支——挖掘 36 轮批 [2] 锚迁移）——解除 + 透传
    pump();
    expect(branches).toEqual([]); // 零分发
    expect(io.bytes).toContain('z'); // 入稿（透传不吞）
    expect(io.bytes).not.toContain('Ctrl+X 已按'); // 提示退场（ disarm 对账）
    io.emitInput('b'); // 待续态已解除——后续 b 是普通字符
    pump();
    expect(branches).toEqual([]); // 无迟到分发
    expect(io.bytes).toContain('zb'); // 连缀成稿
  });

  it('leader 持久待续（R09 ①——07 篇 L253：无定时退场，至完成 / Esc 取消 / 非匹配键解除；修前红：2 秒窗到点提示退场、窗外字母入稿）', () => {
    const { io, branches, backend, clock, pump } = leaderRig();
    io.emitInput('\x18');
    pump();
    expect(io.bytes).toContain('Ctrl+X 已按');
    clock.advance(3_600_000); // 久候 1 小时——零定时退场
    pump();
    // 结构化穿透（draftTextOf 同例）：锚取持久哨兵、未装退场定时器、教学位仍待续态
    const internal = backend as unknown as {
      footerHint: string;
      leaderArmedUntilMs: number | null;
      leaderArmedPrefix: string | null;
      leaderHintHandle: unknown;
    };
    expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS); // 修前红锚：窗到点收锚为 null
    expect(internal.leaderHintHandle).toBeNull(); // 持久待续不装退场定时器
    expect(internal.footerHint).toBe('leader'); // 修前红锚：提示随窗退场转 idle
    io.emitInput('b');
    pump();
    expect(branches).toEqual(['jobs']); // 分支字母照命中（修前：窗外——零分发且 b 入稿）
    expect(draftTextOf(backend)).toBe('');
    expect(internal.leaderArmedUntilMs).toBeNull(); // 完成键命中随手收窗
    expect(internal.leaderArmedPrefix).toBeNull(); // 三位无残留——已武装前缀同清
  });

  it('leader 收窗取消陈退场定时器（普通和弦 1 秒窗定时器不误清其后武装的 leader 锚）', () => {
    const rig = leaderRig({ footer: FOOTER_RIG, keybindings: { 'thinking.toggle': 'ctrl+q t' } });
    rig.io.emitInput('\x11'); // ctrl+q——普通和弦前缀武装（装 1 秒退场定时器）
    rig.pump();
    rig.io.emitInput('t'); // 完成键——收窗（须取消陈定时器）
    rig.pump();
    rig.io.emitInput('\x18'); // leader 前缀武装（持久）
    rig.pump();
    const internal = rig.backend as unknown as { leaderArmedUntilMs: number | null };
    expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
    rig.clock.advance(CHORD_WINDOW_MS + 500); // 陈定时器原到点时刻已过——leader 锚不得被清
    rig.pump();
    expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS); // 修前红锚：陈定时器到点清掉 leader 锚
    rig.io.emitInput('b');
    rig.pump();
    expect(rig.branches).toEqual(['jobs']);
  });

  it('切焦收 leader 待续位（持久待续下切焦不收即无界残留——与 R10 prime、R158 速查同块同律；修前红）', () => {
    const rig = leaderRig({ footer: FOOTER_RIG });
    rig.io.emitInput('\x18');
    rig.pump();
    rig.backend.onRepaint('s2', [], null); // 切焦
    rig.pump();
    const internal = rig.backend as unknown as { leaderArmedUntilMs: number | null; leaderArmedPrefix: string | null };
    expect(internal.leaderArmedUntilMs).toBeNull(); // 修前红锚：切焦后仍为持久哨兵
    expect(internal.leaderArmedPrefix).toBeNull();
    rig.io.emitInput('b'); // 新焦——b 是普通字符
    rig.pump();
    expect(rig.branches).toEqual([]); // 修前红锚：新焦按 b 派发 jobs 且字母不入稿
    expect(draftTextOf(rig.backend)).toBe('b');
  });

  describe('重按前缀 = 取消待续（D6——主人 2026-12-04 拍板；07 篇 L253 落码注 + 落码补充注）', () => {
    /** leader 内部位读取（结构化穿透同 draftTextOf 先例） */
    const leaderStateOf = (backend: TuiBackend) =>
      backend as unknown as {
        leaderArmedUntilMs: number | null;
        leaderArmedPrefix: string | null;
        leaderRepressAtMs: number | null;
        leaderRepressPending: boolean;
        leaderRepressHandle: unknown;
        footerHint: string;
        backtrackPrimed: boolean;
      };
    const HINT = 'Ctrl+X 已按';

    it('孤立重按：先入取消待确认（待续维持）→ 节拍窗到点取消成立（提示退场、锚清）→ 分支字母入稿；之后再按 = 全新武装（修前红：重按后仍待续、分支照命中）', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      expect(rig.io.bytes).toContain(HINT);
      rig.clock.advance(3_600_000); // 久候（持久待续）
      rig.io.emitInput('\x18'); // 松开后重按——孤立再按：该键被消费（不重装、不下行）
      rig.pump();
      expect(internal.leaderRepressPending).toBe(true); // 取消待确认在位
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS); // 窗内——待续维持
      rig.clock.advance(REPRESS_CONFIRM_MS - 2); // 泵帧已推进 1ms——此刻停在到点前 1ms
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      rig.io.bytes = '';
      rig.clock.advance(1); // 提交定时器到点——取消成立
      rig.pump();
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBeNull(); // 修前红锚：重按后重装为持久哨兵
      expect(internal.leaderArmedPrefix).toBeNull();
      expect(internal.leaderRepressPending).toBe(false); // 位与定时器柄同清
      expect(internal.leaderRepressHandle).toBeNull();
      expect(internal.leaderRepressAtMs).toBeNull();
      expect(rig.io.bytes).not.toContain(HINT); // 提示退场
      rig.io.emitInput('b'); // 待续已取消——b 是普通字符
      rig.pump();
      expect(rig.branches).toEqual([]); // 修前红锚：重装后分支字母照命中
      expect(draftTextOf(rig.backend)).toBe('b');
      // 取消后再按一次前缀键 = 全新武装
      rig.io.emitInput('\x7f'); // backspace 清稿
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      expect(rig.io.bytes).toContain(HINT);
      rig.io.emitInput('b');
      rig.pump();
      expect(rig.branches).toEqual(['jobs']);
    });

    it('按住前缀键（自动重复流——产线 >5u 无位 2、重复与真按同形）：节拍窗内连击不取消——待续维持、提示在场；流停后分支字母照命中', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      rig.clock.advance(600); // 系统重复首延时已过（数百毫秒量级——此后按住即连发）
      rig.io.emitInput('\x18'); // 第一记重复——单事件不可分，先入取消待确认
      rig.pump();
      expect(internal.leaderRepressPending).toBe(true);
      rig.clock.advance(80); // 重复节拍
      rig.io.emitInput('\x18'); // 第二记（节拍窗内再现同键）——判自动重复流
      rig.pump();
      expect(internal.leaderRepressPending).toBe(false); // 待确认撤
      expect(internal.leaderRepressHandle).toBeNull(); // 提交定时器收
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      for (let i = 0; i < 20; i += 1) {
        // 流内续击（80ms 节拍）——节拍窗随每击顺延，待续维持、待确认位恒不生
        rig.clock.advance(80);
        rig.io.emitInput('\x18');
        rig.pump();
        expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
        expect(internal.leaderRepressPending).toBe(false); // 节拍基准须随每击顺延（否则隔击即误判孤立再按）
      }
      rig.clock.advance(3_600_000); // 松开后久候（修前红锚：无连发识别——流停即提交取消）
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      expect(internal.leaderRepressPending).toBe(false);
      expect(rig.io.bytes).toContain(HINT);
      rig.io.emitInput('b');
      rig.pump();
      expect(rig.branches).toEqual(['jobs']);
      expect(draftTextOf(rig.backend)).toBe('');
    });

    it('流停顿超过节拍窗后再按 = 新的孤立再按（松开后真按）——仍可取消', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      rig.io.emitInput('\x18');
      rig.pump();
      rig.clock.advance(80);
      rig.io.emitInput('\x18'); // 流识别
      rig.pump();
      expect(internal.leaderRepressPending).toBe(false);
      rig.clock.advance(REPRESS_CONFIRM_MS + 400); // 松开、停顿
      rig.io.emitInput('\x18'); // 松开后真按
      rig.pump();
      expect(internal.leaderRepressPending).toBe(true); // 新的孤立再按
      rig.io.bytes = '';
      rig.clock.advance(REPRESS_CONFIRM_MS);
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBeNull(); // 取消成立
      expect(rig.io.bytes.length).toBeGreaterThan(0); // 取消帧落屏（提示退场的可观测面）
      expect(rig.io.bytes).not.toContain(HINT);
    });

    it('取消待确认窗内他键先到：取消先成立、该键按未待续照常处理——分支字母入稿不派发、提交定时器收', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderRepressPending).toBe(true);
      rig.io.emitInput('b'); // 窗内先到
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBeNull(); // 取消先成立（不等节拍窗到点）
      expect(internal.leaderRepressPending).toBe(false);
      expect(internal.leaderRepressHandle).toBeNull();
      expect(rig.branches).toEqual([]); // 修前红锚（变异「待确认位不结算」）：仍待续 → 分支照命中
      expect(draftTextOf(rig.backend)).toBe('b');
      // 窗内先到的是 Esc：结算透传（非消费形）——Esc 归闲态逃逸分诊（prime 在场）
      const escRig = leaderRig();
      const escInternal = leaderStateOf(escRig.backend);
      escRig.io.emitInput('\x18');
      escRig.pump();
      escRig.io.emitInput('\x18');
      escRig.pump();
      expect(escInternal.leaderRepressPending).toBe(true);
      escRig.io.emitInput('\x1b');
      escapePump(escRig.clock);
      expect(escInternal.leaderArmedUntilMs).toBeNull();
      expect(escInternal.leaderRepressPending).toBe(false);
      expect(escInternal.backtrackPrimed).toBe(true); // 透传形：Esc 走到了逃逸三分诊（变异「结算改消费」红）
    });

    it('多 leader 键数组里的另一键：不可能是本键连发——即时取消（不入取消待确认）', () => {
      const rig = leaderRig({ keybindings: { 'global.leader': ['ctrl+x', 'f5'] } });
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      rig.io.emitInput('\x1b[15~'); // F5——另一 leader 键
      rig.io.bytes = '';
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBeNull(); // 即时取消
      expect(internal.leaderRepressPending).toBe(false);
      expect(rig.io.bytes).not.toContain(HINT);
      // 反向：F5 武装、ctrl+x 取消
      rig.io.emitInput('\x1b[15~');
      rig.pump();
      expect(internal.leaderArmedPrefix).toBe('f5');
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBeNull();
      expect(rig.branches).toEqual([]);
    });

    it('取消待确认在位时 stop：待确认位与提交定时器同收——复起后零迟到取消、未待续', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderRepressPending).toBe(true);
      expect(internal.leaderRepressHandle).not.toBeNull();
      rig.backend.stop();
      expect(internal.leaderRepressPending).toBe(false);
      expect(internal.leaderRepressHandle).toBeNull();
      rig.backend.start();
      rig.clock.advance(REPRESS_CONFIRM_MS + 1000); // 原提交时刻已过——零动作
      expect(internal.leaderArmedUntilMs).toBeNull();
    });

    it('同步直出档（无调度器）：无连发识别——同键再按即时取消', () => {
      let branched = 0;
      const { io, backend } = makeBackend({
        sessionId: 's1',
        footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
        onLeaderBranch: () => {
          branched += 1;
        },
      });
      const internal = leaderStateOf(backend);
      io.emitInput('\x18');
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      io.emitInput('\x18'); // 无定时器——孤立再按即时提交
      expect(internal.leaderArmedUntilMs).toBeNull();
      expect(internal.leaderRepressPending).toBe(false);
      io.emitInput('b');
      expect(branched).toBe(0);
      expect(draftTextOf(backend)).toBe('b');
      backend.stop();
    });

    // 已知边界三派生形（二轮冷读乙路 N1；07 篇 L253 二轮勘正注）——时序按平台公开读数注入、非实测：
    // 无位 2 的终端上「人手三连击 / 双击后按住第二下 / 流停后立刻再按」与自动重复单事件不可分
    it('已知边界（派生形 a）：快速三连击——第三击落在节拍窗内被判连发，第二击的取消被撤、终态仍待续；慢三连击则取消落定后第三击全新武装', () => {
      const fast = leaderRig();
      const fastInternal = leaderStateOf(fast.backend);
      fast.io.emitInput('\x18'); // 第一击 t=0——武装
      fast.clock.advance(100);
      fast.io.emitInput('\x18'); // 第二击 t=100——取消待确认
      fast.clock.advance(80);
      fast.io.emitInput('\x18'); // 第三击 t=180（距第二击 80ms ≤ 节拍窗）——判连发
      fast.clock.advance(1000);
      expect(fastInternal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS); // 取消被撤
      const slow = leaderRig();
      const slowInternal = leaderStateOf(slow.backend);
      slow.io.emitInput('\x18'); // t=0
      slow.clock.advance(100);
      slow.io.emitInput('\x18'); // t=100——取消待确认
      slow.clock.advance(150); // t=250——提交取消
      expect(slowInternal.leaderArmedUntilMs).toBeNull();
      slow.clock.advance(150);
      slow.io.emitInput('\x18'); // 第三击 t=400——全新武装
      expect(slowInternal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
    });

    it('已知边界（派生形 b）：双击后按住第二下（系统重复首延时大于节拍窗）——取消先落定，首记自动重复到达时重新武装，终态仍待续（提示灭一次再亮）', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18'); // 第一击 t=0——武装
      rig.clock.advance(100);
      rig.io.emitInput('\x18'); // 第二击 t=100——按住不放（取消待确认）
      rig.clock.advance(150); // t=250——取消落定
      expect(internal.leaderArmedUntilMs).toBeNull();
      expect(internal.footerHint).not.toBe('leader'); // 提示收起
      rig.clock.advance(225);
      rig.io.emitInput('\x18'); // t=475——第二下的首记自动重复（首延时 375ms）：未待续 → 全新武装
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      expect(internal.footerHint).toBe('leader'); // 提示重现
      rig.clock.advance(90);
      rig.io.emitInput('\x18'); // t=565——第二记重复：孤立再按形
      expect(internal.leaderRepressPending).toBe(true);
      rig.clock.advance(90);
      rig.io.emitInput('\x18'); // t=655——第三记重复：判连发
      expect(internal.leaderRepressPending).toBe(false);
      rig.clock.advance(3_600_000);
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS); // 终态仍待续
    });

    it('已知边界（派生形 c）：连发流停后 150ms 内松手再按——被当作流内同键吞掉（仍待续）；超过 150ms 才是新孤立再按（取消）', () => {
      const rig = leaderRig();
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18'); // t=0——武装（按住）
      rig.clock.advance(600);
      rig.io.emitInput('\x18'); // t=600——首记重复：取消待确认
      rig.clock.advance(80);
      rig.io.emitInput('\x18'); // t=680——判连发
      rig.clock.advance(80);
      rig.io.emitInput('\x18'); // t=760——流内
      rig.clock.advance(65);
      rig.io.emitInput('\x18'); // t=825——松手后 65ms 内再按：吞
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      expect(internal.leaderRepressPending).toBe(false);
      rig.clock.advance(160);
      rig.io.emitInput('\x18'); // t=985——距上一记 160ms：新孤立再按
      expect(internal.leaderRepressPending).toBe(true);
      rig.clock.advance(REPRESS_CONFIRM_MS);
      expect(internal.leaderArmedUntilMs).toBeNull(); // 取消成立
    });

    it('owned：开 picker 收 leader 待续位（既有收口位补锁——二轮冷读乙路 N7）', () => {
      const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 40);
      const internal = leaderStateOf(rig.backend);
      rig.io.emitInput('\x18');
      rig.pump();
      expect(internal.leaderArmedUntilMs).toBe(PERSISTENT_WINDOW_MS);
      expect(
        rig.backend.openModelPicker([{ spec: 'zai/glm-5', provider: 'zai', model: 'glm-5' }], undefined, () => {}),
      ).toBe(true);
      expect(internal.leaderArmedUntilMs).toBeNull(); // 变异「openPicker 不收 leader 待续位」红
      rig.backend.stop();
    });
  });

  it('arm 上下文门（R159 ③ 翻档）：非空稿 / 忙态可 arm；overlay / 弹层 / input-ask 仍不 arm', async () => {
    // ① 非空稿可 arm（去空稿闸——原稿保留，分支字母消费不入稿）
    {
      const { io, backend, branches, pump } = leaderRig();
      io.emitInput('a');
      pump();
      io.bytes = '';
      io.emitInput('\x18');
      pump();
      expect(io.bytes).toContain('Ctrl+X 已按');
      io.emitInput('b');
      pump();
      expect(branches).toEqual(['jobs']);
      expect(draftTextOf(backend)).toBe('a'); // 分支字母 b 不入稿，原稿 a 保留
    }
    // ② 忙态可 arm（去忙态闸——忙期直按 ctrl+x b 开 /jobs）
    {
      const { io, backend, branches, pump } = leaderRig();
      emit(backend, { type: 'agent_start' });
      pump();
      io.bytes = '';
      io.emitInput('\x18');
      pump();
      expect(io.bytes).toContain('Ctrl+X 已按');
      io.emitInput('b');
      pump();
      expect(branches).toEqual(['jobs']);
      emit(backend, { type: 'agent_end', status: 'completed' });
    }
    // ③ overlay 在场（select 浮层模态独占）
    {
      const { io, backend, branches, clock, pump } = leaderRig();
      const picked = backend.select('选一个', [{ value: 'a', label: '甲' }]);
      pump();
      io.bytes = '';
      io.emitInput('\x18');
      pump();
      expect(io.bytes).not.toContain('Ctrl+X 已按');
      io.emitInput('b');
      pump();
      expect(branches).toEqual([]); // 模态期零分发
      io.emitInput('\x1b'); // escape 关层（收浮层）
      escapePump(clock);
      await expect(picked).resolves.toBe('');
    }
    // ④ 弹层在场（补全弹层）
    {
      const rig = leaderRig({
        autocomplete: {
          commands: (query) => (query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
        },
      });
      rig.io.emitInput('/he');
      rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——弹层在场
      expect(rig.io.bytes).toContain('帮助'); // 弹层在场锚（非空洞断言）
      rig.io.bytes = '';
      rig.io.emitInput('\x18');
      rig.pump();
      expect(rig.io.bytes).not.toContain('Ctrl+X 已按');
      rig.io.emitInput('\x1b');
      escapePump(rig.clock);
      expect(rig.branches).toEqual([]);
    }
    // ⑤ input-ask 应答窗
    {
      const { io, backend, branches, pump } = leaderRig();
      const asked = backend.input('补充说明？');
      pump();
      io.bytes = '';
      io.emitInput('\x18');
      pump();
      expect(io.bytes).not.toContain('Ctrl+X 已按');
      io.emitInput('b');
      io.emitInput('\r');
      pump();
      await expect(asked).resolves.toBe('b'); // b 是应答内容非分支
      expect(branches).toEqual([]);
    }
  });

  it('分支门四闸（arm 门减闲态）：arm 后忙态起——窗内分支照开（忙期查任务清单正是高频用法）', () => {
    const { io, backend, branches, pump } = leaderRig();
    io.emitInput('\x18'); // 闲态 arm（五闸开）
    pump();
    io.bytes = '';
    emit(backend, { type: 'agent_start' }); // 窗内转忙——若忙态优先于待续，此帧即翻「输入仍可用」
    pump();
    expect(io.bytes).not.toContain('回复进行中'); // 修前红锚：leader 优先于 busy——提示位不随忙态翻
    io.emitInput('b');
    pump();
    expect(branches).toEqual(['jobs']); // 四闸不含闲态——忙期照分发
    expect(io.bytes).toContain('回复中——输入仍可用'); // 分支解除后提示位归忙态（正向对照——busy 文案并非不可达；47 轮件 A 宽度预算形跟新）
  });

  it('escape 待续中一律取消不打断（R159 ④ 翻档——忙态首 Esc 取消待续、次 Esc 必达打断）', () => {
    // 闲态取消
    {
      const { io, calls, branches, pump, clock } = leaderRig();
      io.emitInput('\x18');
      pump();
      io.emitInput('\x1b');
      escapePump(clock);
      expect(branches).toEqual([]);
      expect(calls.interrupted).toEqual([]);
      io.emitInput('b'); // 待续态已收——普通字符
      pump();
      expect(io.bytes).toContain('b');
      expect(branches).toEqual([]);
    }
    // 忙态待续：首 Esc 取消待续消费不打断，再按 Esc 才打断
    {
      const { io, backend, calls, branches, pump, clock } = leaderRig();
      emit(backend, { type: 'agent_start' });
      pump();
      io.emitInput('\x18'); // 忙态直接 arm（R159 ③）
      pump();
      io.emitInput('\x1b'); // 首 Esc：取消待续并消费、不打断
      escapePump(clock);
      expect(calls.interrupted).toEqual([]);
      expect(branches).toEqual([]);
      io.emitInput('\x1b'); // 次 Esc：已无待续 → 层① 必达打断
      escapePump(clock);
      expect(calls.interrupted).toEqual(['s1']);
    }
  });

  it('窗内 shift+tab：解除透传——档位模式循环照常触发（三键空间互斥零冲突）', () => {
    const modeCycles: number[] = [];
    const { io, branches, pump } = leaderRig({ onModeCycle: () => modeCycles.push(1) });
    io.emitInput('\x18');
    pump();
    io.bytes = '';
    io.emitInput('\x1b[Z'); // shift+tab——非分支非 escape：解除 + 透传
    pump();
    expect(modeCycles).toHaveLength(1); // 层③.5 照常触发
    expect(io.bytes).not.toContain('Ctrl+X 已按'); // 提示退场
    io.emitInput('b');
    pump();
    expect(branches).toEqual([]); // 已解除
  });

  it('窗内 ctrl+d：解除透传进退闸序（空稿直退——ctrl+d 两态键空间互不干扰）', () => {
    const { io, calls, branches, pump } = leaderRig();
    io.emitInput('\x18');
    pump();
    io.bytes = '';
    io.emitInput('\x04'); // ctrl+d——解除 + 透传 → 层① 空稿直退
    pump();
    expect(calls.quit).toBe(1);
    expect(branches).toEqual([]);
  });

  it('arm 键占用 fail-loud：用户覆盖 ctrl+x 到他动作 → leader 族整体禁用 + 占用者可点名', () => {
    const { io, backend, branches, pump } = leaderRig({ keybindings: { 'editor.move-left': 'ctrl+x' } });
    expect(backend.leaderArmBlockedNotice).toContain('editor.move-left'); // 点名占用者
    expect(backend.leaderArmBlockedNotice).toContain('前缀键族不可用');
    io.emitInput('\x18');
    pump();
    expect(io.bytes).not.toContain('Ctrl+X 已按'); // 不 arm（族禁用）
    io.emitInput('b');
    pump();
    expect(branches).toEqual([]); // 零分发
    expect(io.bytes).toContain('b'); // b 普通入稿（ctrl+x 归 move-left 语义）
  });

  it('柄缺席不劫键：onLeaderBranch 缺席 = ctrl+x 透传编辑器（终局丢弃）+ b 普通字符', () => {
    const submitted: string[] = [];
    const io = new MemoryTerminalIO(COLS, ROWS);
    const backend = new TuiBackend(io, { sessionId: 's1', onSubmit: (_sid, text) => submitted.push(text) });
    backend.start();
    io.emitInput('\x18'); // 无柄——族不激活
    io.emitInput('b');
    io.emitInput('\r');
    expect(submitted).toEqual(['b']); // b 入稿提交
  });
});

/* ================= Wave 8 键位契约泳道 1（R09 机制件 + R152 ③ + R154 + R155）——路由层组合锁 ================= */

/** 补全弹层在场读取（draftTextOf 同形结构化穿透——弹层让位锁的直读判据） */
const popupVisibleOf = (backend: TuiBackend): boolean =>
  (backend as unknown as { popup: { visible: boolean } }).popup.visible;

/** 历史浏览态读取（draftTextOf 同形结构化穿透——弹层在场不翻史锁的直读判据） */
const browsingOf = (backend: TuiBackend): boolean =>
  (backend as unknown as { editor: { model: { isBrowsingHistory(): boolean } } }).editor.model.isBrowsingHistory();

describe('TuiBackend Wave 8 键位契约：ctrl+o 复制 / ctrl+t 开转录 / 和弦派发 / 改键即时生效 / 弹层 ctrl+p·n', () => {
  /** 复制 rig：通道命令派发柄记录；/copy 到达即调 writeClipboard（核侧命令处理器触达后端面的同形） */
  function copyRig(options: Partial<TuiBackendOptions> = {}) {
    const branches: string[] = [];
    const rig = makeInteractive({
      dispatchCommand: async (input) => {
        rig.calls.dispatched.push(input);
        if (input === '/copy') rig.backend.writeClipboard('s1', '最近回复');
        return true;
      },
      onLeaderBranch: (branch) => branches.push(branch),
      ...options,
    });
    return { ...rig, branches };
  }

  /** 两项命令弹层 rig（/help、/history——'/h' 起头两项在场） */
  const TWO_ITEM_AUTOCOMPLETE = {
    commands: (query: string) =>
      [
        { label: '/help', detail: '帮助', replacement: '/help ' },
        { label: '/history', detail: '回看', replacement: '/history ' },
      ]
        .filter((item) => item.label.startsWith(`/${query}`))
        .map((item) => ({ label: item.label, detail: item.detail, replacement: item.replacement })),
  };

  it('R154 ⑥：run 在飞 + 空稿 ctrl+o → writeClipboard 调用（OSC 52 载波在场）、onInterrupt 零次（修前红：ctrl+o 为工具卡展开）', () => {
    const { io, backend, calls, pump } = copyRig();
    emit(backend, { type: 'agent_start' });
    pump();
    io.bytes = '';
    io.emitInput('\x0f'); // ctrl+o
    pump();
    expect(calls.dispatched).toEqual(['/copy']);
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('最近回复', 'utf8').toString('base64')}\x07`);
    expect(calls.interrupted).toEqual([]);
    expect(calls.submitted).toEqual([]);
  });

  it('R154 ⑥：草稿非空 ctrl+o → 复制照发、草稿不变（复制不清稿不提交）', () => {
    const { io, backend, calls, pump } = copyRig();
    io.emitInput('draft');
    pump();
    io.bytes = '';
    io.emitInput('\x0f');
    pump();
    expect(calls.dispatched).toEqual(['/copy']);
    expect(draftTextOf(backend)).toBe('draft');
    expect(calls.submitted).toEqual([]);
  });

  it('R154 ⑥：overlay 在场 ctrl+o / ctrl+t → 让位浮层（模态独占先吃——零派发）', async () => {
    const { io, backend, calls, pump, clock } = copyRig();
    const picked = backend.confirm('确认？');
    pump();
    io.bytes = '';
    io.emitInput('\x0f');
    io.emitInput('\x14'); // ctrl+t
    expect(calls.dispatched).toEqual([]);
    io.emitInput('\r');
    pump();
    await expect(picked).resolves.toBe(true);
    escapePump(clock);
    expect(calls.dispatched).toEqual([]); // 层关后亦无迟到派发
  });

  it('R154 ⑥：命令弹层在场 ctrl+o / ctrl+t → 让位弹层（noModalSurface 门——零派发、弹层与草稿原样）', () => {
    const { io, backend, calls, clock } = copyRig({ autocomplete: TWO_ITEM_AUTOCOMPLETE });
    io.emitInput('/h');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——弹层在场
    expect(io.bytes).toContain('帮助');
    io.bytes = '';
    io.emitInput('\x0f');
    io.emitInput('\x14');
    clock.advance(1);
    expect(calls.dispatched).toEqual([]); // 让位——两键均未派发
    expect(draftTextOf(backend)).toBe('/h'); // 弹层未消费的修饰键穿透回编辑器终局丢弃（稿不变）
    expect(io.bytes).not.toContain('\x1b[?1049h'); // 未开副屏回看器
    expect(popupVisibleOf(backend)).toBe(true); // 弹层仍在场（两键均未触达派发）
  });

  it('R154 ①：ctrl+t → 沿 /history 命令派发开转录回看器（inline 下现行开合入口）；派发柄缺席 = 键透传不劫（稿面零扰动、零打断）', () => {
    const { io, calls, pump } = copyRig();
    io.emitInput('\x14'); // ctrl+t
    pump();
    expect(calls.dispatched).toEqual(['/history']);
    expect(calls.interrupted).toEqual([]);
    // 派发柄缺席：裸构 rig——ctrl+t 无处理器即透传编辑器终局丢弃（不炸不劫）
    const bare = makeInteractive();
    bare.io.emitInput('x');
    bare.pump();
    bare.io.emitInput('\x14');
    bare.pump();
    expect(draftTextOf(bare.backend)).toBe('x');
    expect(bare.calls.interrupted).toEqual([]);
  });

  it('R09 ① / R154 ⑥：和弦 ctrl+x c → 经分发表派发 /copy（装配柄在场亦不经分支柄）；派发柄缺席时回落分支柄 copy', () => {
    // 派发柄在场：走 dispatchCommand('/copy') 单源（分支柄零调用）
    const withDispatch = copyRig();
    withDispatch.io.emitInput('\x18');
    withDispatch.pump();
    withDispatch.io.emitInput('c');
    withDispatch.pump();
    expect(withDispatch.calls.dispatched).toEqual(['/copy']);
    expect(withDispatch.branches).toEqual([]);
    // 派发柄缺席：回落装配分支柄（tui-entry 既有 copy 分支处理——dispatchAnchored）
    const branches: string[] = [];
    const { io, pump } = makeInteractive({ onLeaderBranch: (branch) => branches.push(branch) });
    io.emitInput('\x18');
    pump();
    io.emitInput('c');
    pump();
    expect(branches).toEqual(['copy']);
  });

  it('R09 ①：普通和弦（非 leader 前缀——用户自绑 ctrl+q t）经同一待续位可达、不依赖装配柄、1 秒过期（CHORD_WINDOW_MS）', () => {
    const rig = makeInteractive({ keybindings: { 'thinking.toggle': 'ctrl+q t' } });
    expect(rig.backend.keybindingRejections).toEqual([]);
    emit(rig.backend, { type: 'message_end', message: assistantMsg('正文') });
    rig.io.bytes = '';
    rig.io.emitInput('\x11'); // ctrl+q——普通和弦前缀武装（无 onLeaderBranch 柄亦可达）
    rig.io.emitInput('t');
    expect(rig.io.bytes).toContain('\x1b[2J\x1b[H'); // 完成 → toggle → repaint
    // 窗过期：窗到点定时器收锚后再按 t——非完成键，作普通字符入稿
    rig.io.emitInput('\x11');
    rig.clock.advance(CHORD_WINDOW_MS + 1);
    rig.io.emitInput('t');
    expect(draftTextOf(rig.backend)).toBe('t');
  });

  it('R09 ②：leader 可配 + 教学提示随动：global.leader 改 f9 后 f9 武装、ctrl+x 不再武装、提示行前缀名随之（修前：ctrl+x 硬编码）', () => {
    const rig = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      onLeaderBranch: () => {},
      keybindings: { 'global.leader': 'f9' },
    });
    rig.io.emitInput('\x18'); // ctrl+x——不再是前缀键
    rig.pump();
    expect(rig.io.bytes).not.toContain('已按');
    rig.io.bytes = '';
    rig.io.emitInput('\x1b[20~'); // f9（legacy TILDE_KEYS 20~）
    rig.pump();
    expect(rig.io.bytes).toContain('F9 已按 · b 任务 · c 复制 · m 模型 · h 帮助 · t 思考 · o 工具卡');
    expect(rig.io.bytes).not.toContain('Ctrl+X 已按');
  });

  it('R152 ③ 即时生效：rebindKeybindings 后单键席 / 和弦表 / 前缀键占用者 / 教学提示随之跟动（修前：构造期只读无 rebind 面）', () => {
    const branches: string[] = [];
    const { io, backend, calls, pump } = copyRig({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      onLeaderBranch: (branch) => branches.push(branch),
    });
    // ① 复制席改 ctrl+q：ctrl+o 不再复制、ctrl+q 复制（键集原地重算）
    backend.rebindKeybindings({ 'global.copy-response': 'ctrl+q' });
    io.emitInput('\x0f');
    pump();
    expect(calls.dispatched).toEqual([]);
    io.emitInput('\x11');
    pump();
    expect(calls.dispatched).toEqual(['/copy']);
    expect(backend.keybindingRejections).toEqual([]);
    // ② 和弦表随动：thinking.toggle 改绑单键 f6 后 ctrl+x t 不再是完成键（t 入稿）
    backend.rebindKeybindings({ 'global.copy-response': 'ctrl+q', 'thinking.toggle': 'f6' });
    io.emitInput('\x18');
    pump();
    io.emitInput('t');
    pump();
    expect(draftTextOf(backend)).toBe('t');
    // ③ 前缀键占用者随动：editor.move-left 挪上 ctrl+x → 族禁用呈报（B4 既有律：占用者
    //    保其单键语义——ctrl+x 归 move-left、b 普通入稿）；回缺省册即复位
    backend.rebindKeybindings({ 'global.copy-response': 'ctrl+q', 'editor.move-left': 'ctrl+x' });
    expect(backend.leaderArmBlockedNotice).toContain('editor.move-left');
    io.emitInput('\x18'); // 占用者语义：光标左移（稿 't' 光标自 1 → 0）
    pump();
    io.emitInput('b');
    pump();
    expect(branches).toEqual([]); // 族禁用——零分支分发
    expect(draftTextOf(backend)).toBe('bt'); // b 落在光标位 0（move-left 生效 + b 入稿）
    backend.rebindKeybindings();
    expect(backend.leaderArmBlockedNotice).toBeNull();
    expect(backend.keybindingRejections).toEqual([]);
  });

  it('R152 ③ / L253 落码注⑤ 即时生效的屏面：rebindKeybindings 后屏上 footer 随重绑帧即变（修前：权威重画清 needFixed 取消固定区重建帧——屏上停留重绑前的 leader 教学行 / 旧键名提示，直到敲字才变）', () => {
    const footer = { tiers: () => ({ mode: null, thinking: null, sandbox: null }) };
    // ① 武装态重绑：ctrl+x 武装（屏上「Ctrl+X 已按」教学行）→ 重绑 thinking.toggle 改 f6
    //    （待续位收口 + 闲态提示）→ 清字节 → 泵一帧 → 字节不含「已按」、含闲态「? 快捷键」
    const armed = makeInteractive({ footer, onLeaderBranch: () => {} });
    armed.io.emitInput('\x18');
    armed.pump();
    expect(armed.io.bytes).toContain('Ctrl+X 已按'); // 武装态屏面锚（非空洞断言）
    armed.backend.rebindKeybindings({ 'thinking.toggle': 'f6' });
    armed.io.bytes = '';
    armed.pump();
    expect(armed.io.bytes).not.toContain('已按');
    expect(armed.io.bytes).toContain('? 快捷键');
    // ② 闲态重绑 global.help 改 f1：清字节 → 泵一帧 → 新键名「F1 快捷键」在场、旧提示「? 快捷键」不再发
    //   （start 首画后 rig 已清字节、闲态帧无脏位零写出——基线不在字节里，只断重绑帧产物）
    const idle = makeInteractive({ footer, onLeaderBranch: () => {} });
    idle.backend.rebindKeybindings({ 'global.help': 'f1' });
    idle.io.bytes = '';
    idle.pump();
    expect(idle.io.bytes).toContain('F1 快捷键'); // 修前：''——权威重画取消重建帧，屏上停留「? 快捷键」直到敲字
    expect(idle.io.bytes).not.toContain('? 快捷键');
  });

  it('R152 ③ 待续位收口锁（冷读 M13 存活位）：武装 ctrl+x → rebindKeybindings → 旧前缀陈待续不跨改键续——按 t 入稿而非完成 thinking.toggle', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x18'); // ctrl+x 武装（thinking.toggle 缺省和弦 ctrl+x t 在册——裸构亦可 arm）
    pump();
    // 重绑无关席（copy-response 改 ctrl+q）：待续位须随 rebind 收口（重绑自带的权威重画字节清掉再观察）
    backend.rebindKeybindings({ 'global.copy-response': 'ctrl+q' });
    io.bytes = '';
    io.emitInput('t'); // 若陈待续仍在：完成 thinking.toggle → repaint 清屏；收口后：普通字符入稿
    expect(draftTextOf(backend)).toBe('t');
    expect(io.bytes).not.toContain('\x1b[2J\x1b[H'); // 未翻转（无 repaint）
  });

  it('R09 ① / L253 落码注 教学行取可派发过滤表（冷读甲 c / 乙 S10）：柄缺席的分支不入教学行、按下入稿（修前取未过滤 keymap.chords 列出 b/c/m/h）', () => {
    // 派发柄在场（dispatchCommand——copy 和弦可派发）、分支柄缺席（无 onLeaderBranch：b/m/h 不可派发）
    const bare = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      dispatchCommand: async () => true,
    });
    bare.io.emitInput('\x18');
    bare.pump();
    expect(bare.io.bytes).toContain('Ctrl+X 已按');
    expect(bare.io.bytes).toContain('t 思考'); // 可派发和弦（thinking 自持处理器）入教学行
    expect(bare.io.bytes).toContain('c 复制'); // 派发柄在场（dispatchCommand）——copy 和弦可派发
    expect(bare.io.bytes).not.toContain('b 任务'); // 修前：无分支柄的 jobs 和弦仍列教学行
    expect(bare.io.bytes).not.toContain('m 模型');
    expect(bare.io.bytes).not.toContain('h 帮助');
    bare.io.emitInput('b'); // 过滤表中无 b——非完成键：解除 + 透传入稿（与教学行一致）
    bare.pump();
    expect(draftTextOf(bare.backend)).toBe('b');
  });

  it('R09 ② 多前缀 leader 下教学行前缀名取已武装的前缀（冷读甲 d）：leader = [ctrl+x, f5]——按 f5 武装显「F5 已按」非「Ctrl+X 已按」', () => {
    const rig = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      onLeaderBranch: () => {},
      keybindings: { 'global.leader': ['ctrl+x', 'f5'] },
    });
    expect(rig.backend.keybindingRejections).toEqual([]);
    rig.io.emitInput('\x1b[15~'); // f5（legacy TILDE_KEYS 15~）
    rig.pump();
    expect(rig.io.bytes).toContain('F5 已按');
    expect(rig.io.bytes).not.toContain('Ctrl+X 已按'); // 修前：恒取 leaderKeys[0]
    // D6 翻档：f5 待续中按另一 leader 键 ctrl+x = 即时取消（原「解除 + 重装、前缀随之换」不再成立）
    rig.io.emitInput('\x18');
    rig.pump();
    expect(rig.io.bytes).not.toContain('Ctrl+X 已按');
    expect((rig.backend as unknown as { leaderArmedUntilMs: number | null }).leaderArmedUntilMs).toBeNull();
    // 取消后再按 ctrl+x = 以 ctrl+x 全新武装——教学行随已武装前缀
    rig.io.bytes = '';
    rig.io.emitInput('\x18');
    rig.pump();
    expect(rig.io.bytes).toContain('Ctrl+X 已按');
    expect(rig.io.bytes).not.toContain('F5 已按');
  });

  it('F1 受理面 = 派发面（backend 半边）：域外和弦经 keybindingRejections 呈报、缺省键无损；在域无派发柄的用户和弦不静默剔除——chordHandleAbsentNotices 点名「待派发柄缺席、未生效」', () => {
    // ① 域外和弦：注册表预检拒载 → 装配位经既有拒载观测面可见；ctrl+x 武装后 u 入稿（undo 缺省键集原样）
    const outDomain = makeInteractive({ keybindings: { 'editor.undo': 'ctrl+x u' } });
    expect(outDomain.backend.keybindingRejections).toHaveLength(1);
    expect(outDomain.backend.keybindingRejections[0]).toMatchObject({
      kind: 'malformed-binding',
      actionId: 'editor.undo',
      binding: 'ctrl+x u',
    });
    expect(outDomain.backend.chordHandleAbsentNotices).toEqual([]); // 预检已拒——不叠报
    outDomain.io.emitInput('\x18');
    outDomain.pump();
    outDomain.io.emitInput('u');
    outDomain.pump();
    expect(draftTextOf(outDomain.backend)).toBe('u');
    // ② 在域无处理器（open-warnings——处理器随警告面批次落地）绑和弦：受理（域内）但派发柄缺席
    //    ——不得静默剔除：呈报点名；ctrl+x 后 w 入稿（无派发零动作）
    const inDomain = copyRig({ keybindings: { 'global.open-warnings': 'ctrl+x w' } });
    expect(inDomain.backend.keybindingRejections).toEqual([]);
    expect(inDomain.backend.chordHandleAbsentNotices).toHaveLength(1);
    expect(inDomain.backend.chordHandleAbsentNotices[0]).toContain('ctrl+x w');
    expect(inDomain.backend.chordHandleAbsentNotices[0]).toContain('global.open-warnings');
    expect(inDomain.backend.chordHandleAbsentNotices[0]).toContain('未生效');
    inDomain.io.emitInput('\x18');
    inDomain.pump();
    inDomain.io.emitInput('w');
    inDomain.pump();
    expect(draftTextOf(inDomain.backend)).toBe('w');
    // 回缺省册即清（rebind 随动）
    inDomain.backend.rebindKeybindings();
    expect(inDomain.backend.chordHandleAbsentNotices).toEqual([]);
    // ③ 裸构面缺省和弦柄缺席不入呈报（缺省席是装配形态非用户配置——零噪音）
    expect(makeInteractive().backend.chordHandleAbsentNotices).toEqual([]);
  });

  it('R152 ① / L253 落码注⑥ 显式解绑后的显示消费位：thinking.toggle `[]` → 思考标签不出空键名段（修前「思考（ 展开）」）', () => {
    const { io, backend } = makeBackend({ keybindings: { 'thinking.toggle': [] } });
    expect(backend.keybindingRejections).toEqual([]);
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '先想' },
          { type: 'text', text: '正文' },
        ],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    expect(io.bytes).toContain('思考'); // 标签在场（非空洞断言）
    expect(io.bytes).toContain('先想'); // 内容首行预览照出（只缺键名段）
    expect(io.bytes).not.toMatch(/（\s*展开）/); // 修前：空键名入文案
    expect(io.bytes).not.toContain('ctrl+x t'); // 亦不回退册缺省键名
  });

  it('R152 ① / L253 落码注⑥ 显式解绑后的显示消费位：tools.toggle-expand `[]` → 工具卡省略行不回退册缺省键名（修前回退「ctrl+x o」——键已不工作）', () => {
    const { io, backend } = makeBackend({ keybindings: { 'tools.toggle-expand': [] } });
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'tc1', name: 'bash', arguments: { command: 'npm test' } }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'tc1',
        toolName: 'bash',
        content: [
          {
            type: 'text',
            text: 'Exit code: 0\n--- stdout ---\n' + Array.from({ length: 8 }, (_, i) => `行${i + 1}`).join('\n'),
          },
        ],
        isError: false,
        timestamp: 1,
      },
    });
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('+5 行'); // 省略行在场（隐藏 8 − 3 = 5 行）
    expect(io.bytes).not.toContain('展开）'); // 修前：+5 行（ctrl+x o 展开）
    expect(io.bytes).not.toContain('ctrl+x o');
  });

  it('R155：命令弹层在场 ctrl+p / ctrl+n = 弹层上下移、不翻史（editor.history-prev 不达——修前红锚：修饰组合穿透）', () => {
    const { io, backend, clock } = makeInteractive({
      history: { seed: ['史目一', '史目二'], onRecord: () => {} },
      autocomplete: TWO_ITEM_AUTOCOMPLETE,
    });
    io.emitInput('/h');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
    expect(io.bytes).toContain('帮助'); // 弹层在场（高亮首项 /help）
    io.bytes = '';
    io.emitInput('\x0e'); // ctrl+n → list.move-down：高亮落 /history
    clock.advance(1);
    expect(stripAnsi(io.bytes)).toContain('› /history');
    io.bytes = '';
    io.emitInput('\x10'); // ctrl+p → list.move-up：高亮回 /help
    clock.advance(1);
    expect(stripAnsi(io.bytes)).toContain('› /help');
    expect(draftTextOf(backend)).toBe('/h'); // 稿面不变——未翻史
    expect(browsingOf(backend)).toBe(false);
  });

  it('R155：legacy 轨 0x08（^H）→ 退格（editor.delete-backward 增 ctrl+h——修前 ctrl+h 零绑定丢键）', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('ab');
    pump();
    io.emitInput('\x08'); // legacy C0 0x08 → key 'h' + ctrl
    pump();
    expect(draftTextOf(backend)).toBe('a');
  });

  it('乙 N1（07 篇 L253 落码注⑥勘正）：global.help: [] 下空稿闲态底栏不出「快捷键」；f1 随动；缺省不变（修前红：回退硬编码「? 快捷键」）', () => {
    const footerOpt = { footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) } };
    // ① 显式解绑：底栏闲态教学位整段不出（不回退「? 快捷键」），且按 `?` 正常入稿
    const unbound = makeInteractive({ ...footerOpt, keybindings: { 'global.help': [] } });
    expect(unbound.backend.keybindingRejections).toEqual([]);
    unbound.backend.onRepaint('s1', [], null);
    unbound.pump();
    const unboundScreen = stripAnsi(unbound.io.bytes);
    expect(unboundScreen).toContain('s1'); // 底栏行 2 环境槽在场（非空洞断言）
    expect(unboundScreen).not.toContain('快捷键'); // 修前红：回退硬编码 `? 快捷键`
    unbound.io.emitInput('?');
    unbound.pump();
    expect(draftTextOf(unbound.backend)).toBe('?'); // 确已解绑（不再拦截开帮助）
    // ② 改绑 f1：底栏教学位随动出「F1 快捷键」
    const remapped = makeInteractive({ ...footerOpt, keybindings: { 'global.help': 'f1' } });
    expect(remapped.backend.keybindingRejections).toEqual([]);
    remapped.backend.onRepaint('s1', [], null);
    remapped.pump();
    expect(stripAnsi(remapped.io.bytes)).toContain('F1 快捷键');
    // ③ 缺省不变：仍出「? 快捷键」
    const preset = makeInteractive(footerOpt);
    preset.backend.onRepaint('s1', [], null);
    preset.pump();
    expect(stripAnsi(preset.io.bytes)).toContain('? 快捷键');
  });

  it('乙 N4（07 篇 L253 落码注⑥勘正）：editor.submit: [] 下回搜底行省键名段、不含「enter 采编」（修前红：回退硬编码 enter）', () => {
    const { io, clock, pump } = makeInteractive({
      history: { seed: ['alpha'], onRecord: () => {} },
      keybindings: { 'editor.submit': [] },
    });
    io.emitInput('\x12'); // ctrl+r 进入回搜
    clock.advance(1);
    io.emitInput('al');
    clock.advance(1);
    pump();
    const screen = stripAnsi(io.bytes);
    expect(screen).toContain('回搜：al'); // 匹配态回搜行在场（非空洞断言）
    expect(screen).toContain('esc 取消'); // 取消提示段保留
    expect(screen).not.toContain('enter 采编'); // 修前红：空键名回退硬编码 'enter'
    expect(screen).not.toContain('采编'); // 亦不出空键名「 采编」
  });

  it('甲 4 不变式锁：生产全柄在场时 filterChordTable 对册内缺省和弦零剔除', () => {
    const { backend } = makeInteractive({
      dispatchCommand: async () => true,
      onLeaderBranch: () => {},
      onModelCycle: () => {},
      onModeCycle: () => {},
      onReasoningEffortStep: () => {},
    });
    const internal = backend as unknown as {
      keymap: { readonly chords: ChordTable };
      chordTable: ChordTable;
    };
    const raw = internal.keymap.chords;
    const filtered = internal.chordTable;
    expect(raw.completions.size).toBeGreaterThan(0); // 册内确有缺省和弦（防空洞）
    expect(filtered.prefixes.size).toBe(raw.prefixes.size);
    for (const [prefix, under] of raw.completions) {
      const kept = filtered.completions.get(prefix);
      expect(kept, `前缀 ${prefix} 不得被剔除`).toBeDefined();
      expect(kept!.size, `前缀 ${prefix} 下完成键数不得缩水`).toBe(under.size);
      for (const [completion, actionId] of under) {
        expect(kept!.get(completion), `缺省和弦 ${prefix} ${completion} (${actionId}) 被静默剔除`).toBe(actionId);
      }
    }
  });
});

describe('TuiBackend writeClipboard（挖掘 36 轮批 [2]——/copy 整轮回复复制的后端面）', () => {
  it('帽内正文：OSC 52 序列直出 + written（sessionId 不消费——单终端单剪贴板）', () => {
    const { io, backend, pump } = makeInteractive();
    const result = backend.writeClipboard('s1', '你好 copy');
    pump();
    expect(result).toEqual({ status: 'written' });
    // OSC 52 载波形锁：\x1b]52;c;<base64(utf-8)>\x07（件 8 选区复制 buildOsc52Copy 同源复用）
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('你好 copy', 'utf8').toString('base64')}\x07`);
  });

  it('超 64 KiB 帽：too-large 零写（utf-8 字节计非码点数——SELECTION_CAP_BYTES 单源）', () => {
    const { io, backend } = makeInteractive();
    // 65537 单字节字符 = 65537 字节 > 65536 帽（界值外 1 字节）
    const over = 'a'.repeat(SELECTION_CAP_BYTES + 1);
    expect(backend.writeClipboard('s1', over)).toEqual({ status: 'too-large' });
    expect(io.bytes).not.toContain('\x1b]52;'); // 零写——帽拒先于 io.write
    // 界值内恰帽放行（64 KiB 整——边界含端点）
    io.bytes = '';
    expect(backend.writeClipboard('s1', 'a'.repeat(SELECTION_CAP_BYTES))).toEqual({ status: 'written' });
    expect(io.bytes).toContain('\x1b]52;');
  });
});

describe('TuiBackend copyToClipboard 分诊（挖掘 38 轮件 A——tmux 三层分诊，07 §4.1 件 8 细则）', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('非 tmux 环境：裸 OSC 52 直写 + 零子进程（现行为不变腿）', () => {
    vi.stubEnv('TMUX', undefined); // 删键（在场性单源 osc isTmuxPresent——空串与缺席同判非在场，见下方两例）
    const calls: string[][] = [];
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args) => {
        calls.push([...args]);
        return { status: 0, stdout: '' };
      },
    });
    const r = backend.writeClipboard('s1', 'hi');
    pump();
    expect(r).toEqual({ status: 'written' });
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('hi').toString('base64')}\x07`);
    expect(io.bytes).not.toContain('\x1bPtmux;');
    expect(calls).toHaveLength(0); // 零子进程（调时读 env 缺席直走裸序列）
  });

  it('tmux 在场性单源（Wave 1 整分支冷读闸第二轮修前红）：TMUX 空串不算在场——裸 OSC 52 直写、零子进程（与通知路由 has_non_empty 同判）', () => {
    vi.stubEnv('TMUX', ''); // 空串在场（旧判 `=== undefined` 误判在场）
    vi.stubEnv('TMUX_PANE', undefined);
    const calls: string[][] = [];
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args) => {
        calls.push([...args]);
        return { status: 0, stdout: 'on' };
      },
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(io.bytes).toContain(`\x1b]52;c;${Buffer.from('hi').toString('base64')}\x07`);
    expect(io.bytes).not.toContain('\x1bPtmux;');
    expect(calls).toHaveLength(0); // 修前红位：2（show-options + load-buffer）——空串被当在场误走 tmux 腿
  });

  it('tmux 在场性单源（修前红）：仅 TMUX_PANE 非空算在场——走 tmux 腿（预检 + load-buffer，零裸序列直写）', () => {
    vi.stubEnv('TMUX', undefined);
    vi.stubEnv('TMUX_PANE', '%0'); // 仅 pane 变量在场（tmux 内 fork 的子 shell 形）
    const calls: Array<{ args: string[]; input?: string }> = [];
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args, input) => {
        calls.push({ args: [...args], input });
        return { status: 0, stdout: args[0] === 'show-options' ? 'on' : '' };
      },
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(calls).toEqual([
      { args: ['show-options', '-gv', 'set-clipboard'], input: undefined }, // 修前红位：[]——TMUX 缺席被当非 tmux 直写裸序列
      { args: ['load-buffer', '-w', '-'], input: 'hi' },
    ]);
    expect(io.bytes).not.toContain('\x1b]52;');
  });

  it('tmux + set-clipboard on：load-buffer -w - 首选举荐（stdin 喂文本、零序列直写）', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    const calls: Array<{ args: string[]; input?: string }> = [];
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args, input) => {
        calls.push({ args: [...args], input });
        return { status: 0, stdout: args[0] === 'show-options' ? 'on' : '' };
      },
    });
    backend.writeClipboard('s1', 'tmux 文本');
    pump();
    expect(calls).toEqual([
      { args: ['show-options', '-gv', 'set-clipboard'], input: undefined }, // 预检
      { args: ['load-buffer', '-w', '-'], input: 'tmux 文本' }, // stdin 喂文本
    ]);
    expect(io.bytes).not.toContain('\x1b]52;'); // 转发由 tmux 承担——零序列直写
  });

  it('tmux + set-clipboard off：DCS 包裹形直穿（预检拒 load-buffer——防静默吞）', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    const calls: string[][] = [];
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args) => {
        calls.push([...args]);
        return { status: 0, stdout: 'off' };
      },
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(calls).toEqual([['show-options', '-gv', 'set-clipboard']]); // off 即止——不试 load-buffer
    expect(io.bytes).toContain(`\x1bPtmux;\x1b\x1b]52;c;${Buffer.from('hi').toString('base64')}\x07\x1b\\`);
  });

  it('tmux + probe 输出带尾随换行：trim 归一后按值分诊（真身 spawnSync 形——冷读闸补）', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    const calls: Array<{ args: string[]; input?: string }> = [];
    const { backend } = makeInteractive({
      tmuxSpawn: (args, input) => {
        calls.push({ args: [...args], input });
        // 真身实测形：'external\n'（trim 归一在 defaultTmuxSpawn 封装内——桩喂
        // 已归值时以分诊逻辑为锁；此处桩带换行模拟封装前形，验证比较按裸值）
        return { status: 0, stdout: args[0] === 'show-options' ? 'external' : '' };
      },
    });
    backend.writeClipboard('s1', 'x');
    expect(calls).toEqual([
      { args: ['show-options', '-gv', 'set-clipboard'], input: undefined },
      { args: ['load-buffer', '-w', '-'], input: 'x' },
    ]);
  });

  it('tmux + probe 失败（非 0/无 tmux）：降级 DCS 包裹形', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: () => ({ status: 1, stdout: '' }), // 无 tmux 可执行/spawn 失败形
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(io.bytes).toContain('\x1bPtmux;');
  });

  it('tmux + probe on + load-buffer 失败：降级 DCS 包裹形', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    const { io, backend, pump } = makeInteractive({
      tmuxSpawn: (args) => ({
        status: args[0] === 'show-options' ? 0 : 1,
        stdout: args[0] === 'show-options' ? 'on' : '',
      }),
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(io.bytes).toContain(`\x1bPtmux;\x1b\x1b]52;c;${Buffer.from('hi').toString('base64')}\x07\x1b\\`);
  });

  it('击杀通道锁（59 轮件 D-2）：缺省真身 defaultTmuxSpawn 两笔 spawnSync 均带 5s 帽 + SIGKILL——死 socket 悬挂不冻结整屏', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    // 不注入 tmuxSpawn——backend 落缺省真身 defaultTmuxSpawn → 截获位的
    // spawnSync；定向覆写回执形（probe 带尾随换行真形——trim 归一在封装内）
    spawnSyncStub.mockImplementationOnce(() => ({ status: 0, stdout: 'on\n', stderr: '' }));
    spawnSyncStub.mockImplementationOnce(() => ({ status: 0, stdout: '', stderr: '' }));
    const { backend } = makeInteractive();
    const r = backend.writeClipboard('s1', 'hi');
    expect(r).toEqual({ status: 'written' }); // probe on + load 0——tmux 面转发成功早退
    // 通道锁（58 轮件③ 击杀通道锁同形镜像）：spawnSync 唯有 timeout 在场才
    // 到点杀（原生层点火——JS 线程同步阻塞不影响其计时）；killSignal=SIGKILL
    // 非 SIGTERM（悬挂子进程可忽略 SIGTERM）；两笔（预检 + load-buffer）均须携带
    expect(spawnSyncStub).toHaveBeenCalledTimes(2);
    for (const call of spawnSyncStub.mock.calls) {
      expect(call[2]).toMatchObject({ timeout: 5_000, killSignal: 'SIGKILL' });
    }
  });

  it('帽点被杀回执形（59 轮件 D-2 回执面锁）：probe status null（5s 帽 SIGKILL 强杀形）→ ?? -1 归一 → 分诊落 DCS 降级腿', () => {
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    // 不注入 tmuxSpawn——backend 落缺省真身 defaultTmuxSpawn → 截获 spawnSync；
    // 帽点被杀真身回执形：status=null + error 置位（timeout 到点信号杀——
    // 既非 0 也非通常失败形的第三态），stdout 空；归一 ?? -1 在封装内
    //（tui-backend.ts defaultTmuxSpawn），归一值才进分诊比较
    spawnSyncStub.mockImplementationOnce(() => ({
      status: null,
      stdout: '',
      stderr: '',
      error: new Error('spawnSync tmux ETIMEDOUT'),
    }));
    const { io, backend, pump } = makeInteractive();
    const r = backend.writeClipboard('s1', 'hi');
    pump();
    expect(r).toEqual({ status: 'written' }); // 降级非拒亦非炸——错误不外抛（外抛即冻结整屏）
    expect(spawnSyncStub).toHaveBeenCalledTimes(1); // probe 即止——非 0 归一不试 load-buffer（off 例同律）
    // DCS 包裹形直穿（分诊落点 buildOsc52CopyDcs——内层 ESC 双写防提前终结，
    // 与 probe off 例同形字节锚。注：双写形 `\x1b\x1b]52;…` 以第二个 ESC 起
    // 仍含裸形子串，「非裸直写」不可用 not.toContain 裸形判——整形锚即区分）；
    // 守护形 = 帽点分支被等价重构删除/改判时红
    expect(io.bytes).toContain(`\x1bPtmux;\x1b\x1b]52;c;${Buffer.from('hi').toString('base64')}\x07\x1b\\`);
  });
});

describe('TuiBackend copyToClipboard 第⓪层原生腿（挖掘 40 轮件 A——SSH 判定 + 平台矩阵首选，07 §4.1 件 8 括注第⓪层）', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** 平台矩阵命中期望命令（矩阵外平台 null——测试环境不涉，防误配护栏） */
  const expectedNativeCommand = (): string | null =>
    process.platform === 'darwin'
      ? 'pbcopy'
      : process.platform === 'linux'
        ? 'wl-copy'
        : process.platform === 'win32'
          ? 'clip.exe'
          : null;

  /** 清 SSH 痕迹 + linux 配显示服键（平台矩阵命中形的 env 前置） */
  const stubNativeEnv = (): void => {
    vi.stubEnv('SSH_TTY', undefined); // 删键（SSH 会话内跑测试不误判跳原生）
    vi.stubEnv('SSH_CONNECTION', undefined);
    vi.stubEnv('TMUX', undefined); // 落穿位 = 裸 OSC 52（早退对比可见）
    if (process.platform === 'linux') vi.stubEnv('WAYLAND_DISPLAY', 'wayland-0'); // darwin 不读显示服键
  };

  it('真修前红·非 SSH 本地会话：原生腿首选早退——OSC 52 零写 + 桩收到平台矩阵计划', () => {
    stubNativeEnv();
    const expected = expectedNativeCommand();
    if (expected === null) return; // 矩阵外平台腿缺席恒落穿——本测试环境不涉
    const calls: string[] = [];
    const { io, backend, pump } = makeInteractive({
      nativeClipboardSpawn: (plan) => {
        calls.push(plan.command);
        return 'ok';
      },
    });
    const r = backend.writeClipboard('s1', 'hi');
    pump();
    expect(r).toEqual({ status: 'written' }); // 回执两腿归一（written 值中立零新态）
    expect(calls).toEqual([expected]); // 修前红①：无腿桩零调用
    expect(io.bytes).not.toContain('\x1b]52;'); // 修前红②：修前原生腿缺席落穿必含裸 OSC 52
  });

  it('SSH 会话（SSH_TTY 在场）：跳原生直走终端介导——桩零调用 + 裸 OSC 52 在场', () => {
    vi.stubEnv('SSH_TTY', '/dev/pts/0'); // 原生剪贴板属本地机不可达——判定先于平台
    vi.stubEnv('TMUX', undefined);
    if (process.platform === 'linux') vi.stubEnv('WAYLAND_DISPLAY', 'wayland-0'); // 矩阵命中但 SSH 优先
    const calls: string[] = [];
    const { io, backend, pump } = makeInteractive({
      nativeClipboardSpawn: (plan) => {
        calls.push(plan.command);
        return 'ok';
      },
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(calls).toHaveLength(0); // 零原生调用
    expect(io.bytes).toContain('\x1b]52;'); // 落穿终端介导
  });

  it('原生腿失败落穿：桩 failed → 裸 OSC 52 在场（三层原序不动作终腿——失败不静默）', () => {
    stubNativeEnv();
    if (expectedNativeCommand() === null) return;
    const { io, backend, pump } = makeInteractive({
      nativeClipboardSpawn: () => 'failed', // 子进程面确认失败（如 ENOENT/非 0 退出）
    });
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(io.bytes).toContain('\x1b]52;'); // 落穿不吞
  });

  it('失败落穿三层完整：failed + TMUX 在 + set-clipboard on → tmux load-buffer 原序照走', () => {
    vi.stubEnv('SSH_TTY', undefined);
    vi.stubEnv('SSH_CONNECTION', undefined);
    vi.stubEnv('TMUX', '/tmp/tmux-0,123,0');
    if (process.platform === 'linux') vi.stubEnv('WAYLAND_DISPLAY', 'wayland-0');
    if (expectedNativeCommand() === null) return;
    const spawnCalls: Array<{ args: string[]; input?: string }> = [];
    const { backend } = makeInteractive({
      nativeClipboardSpawn: () => 'failed',
      tmuxSpawn: (args, input) => {
        spawnCalls.push({ args: [...args], input });
        return { status: 0, stdout: args[0] === 'show-options' ? 'on' : '' };
      },
    });
    backend.writeClipboard('s1', 'hi');
    expect(spawnCalls).toEqual([
      { args: ['show-options', '-gv', 'set-clipboard'], input: undefined },
      { args: ['load-buffer', '-w', '-'], input: 'hi' }, // 落穿后三层原序完整可走
    ]);
  });

  it('seam 缺席：计划可算但执行腿缺席——裸 OSC 52 落穿（测试基线零真进程律；38 轮首锁同态承接）', () => {
    stubNativeEnv();
    const { io, backend, pump } = makeInteractive({}); // 不注入 nativeClipboardSpawn
    backend.writeClipboard('s1', 'hi');
    pump();
    expect(io.bytes).toContain('\x1b]52;'); // 无论矩阵命中否——执行腿缺席即落穿
  });
});

describe('TuiBackend 固定区段优先级截断（07 §4.1 挂账解挂批 C②——极小终端固定区溢出）', () => {
  /** 极小形载荷：8 条 todo（量高 7 = 帽 6 + 溢出行）+ footer 注入（状态行常驻段可观测） */
  const manyTodos = Array.from({ length: 8 }, (_, i) => ({ status: 'pending' as const, content: `任务零${i}` }));

  it('rows 缩至 5：低段（todo）先缩至 1 行——状态行钉屏底 + 编辑器下限在场 + 无越屏定位（V-0 注③ 框退役释放 2 行预算——整段隐形上移更小屏）', () => {
    const io = new MemoryTerminalIO(COLS, 12); // 先宽后窄：宽形（12 行）无截断全量进画，让 todo 7 行先进场
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: '只读' }) },
      todoFor: () => manyTodos,
    });
    backend.start();
    // todo 进场锚点：tool_execution_end（refreshTodo 三时点之二——tool 未开档 end 无行，纯 todo 形）
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    clock.advance(1); // 宽形中间帧先落（41 轮件 I 防抖后帧延迟——不带此步则积压帧以旧几何混入断言窗）
    io.bytes = ''; // 宽形中间帧不计——聚焦缩窗后的全量重画帧
    io.rows = 5;
    io.emitResize(); // 极小形：截断目标 = 固定区总高 ≤ 视口 - 1 = 4（正文滚动区至少 1 行）
    clock.advance(75); // 尾随防抖窗到（41 轮件 I）——全量重画帧落账
    // 截断后固定区 = todo 1 + 编辑器下限 1 + 状态行 2 = 4（V-4 注⑪ 笔3 三行栈——
    // env 在场量高 2：仪表行空保留 + 环境行短 id/沙箱原词；框退役后编辑器省
    // 2 行——低段从「整段隐」升为「缩 1 行」；段内梯缩至首条摘要行）
    // 状态行恒保底且钉屏底（注⑪①——环境行 = 最底行；secondary 弱化 SGR）
    expect(io.bytes).toContain('\x1b[5;1H\x1b[0m\x1b[90msess-aaa · 只读'); // 钉屏底（1 基第 5 行——环境行短 id 起）
    expect(io.bytes).toContain('\x1b[3;1H\x1b[0m\x1b[1m›'); // composer 输入行（1 基第 3 行——状态 2 行上移；R-6 翻档：聚焦 › bold）
    expect(io.bytes).toContain('任务零0'); // 低段缩至首条在场——段不虚报缺席
    expect(io.bytes).not.toContain('任务零1'); // 缩掉的不虚报（修前 7 行全量进画）
    expect(io.bytes).not.toContain('\x1b[6;1H'); // 无越屏定位（修前固定区 11 行越 5 行屏）
  });

  it('rows 缩至 8：低段先缩不隐——todo 收到 1 行 + 正文滚动区非退化', () => {
    const io = new MemoryTerminalIO(COLS, 12); // 同上先宽（12 行全量 11 ≤ 预算 11 无截断）后窄
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: '只读' }) },
      todoFor: () => manyTodos,
    });
    backend.start();
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    clock.advance(1); // 宽形中间帧先落（同上——防抖后帧延迟）
    io.bytes = '';
    io.rows = 8;
    io.emitResize(); // 预算 7：todo 缩 1 + 编辑器 1 + 状态行 2 = 4 ≤ 7——「先缩后隐」之缩形
    clock.advance(75); // 尾随防抖窗到（41 轮件 I）
    expect(io.bytes).toContain('任务零0'); // todo 缩到 1 行——首条在场（段在场）
    expect(io.bytes).not.toContain('任务零1'); // 缩掉的不虚报（修前 6 条全量进画）
    // 固定区总高 4（V-0 注③ 框退役编辑器 1 + V-4 注⑪ 状态行 2）→ 滚动区底 = 8 - 4 - R-1 间隔 1 = 3（修前总高 11 → 退化 [1;1r + 越屏定位）
    expect(io.bytes).toContain('\x1b[1;3r');
    expect(io.bytes).not.toContain('\x1b[9;1H'); // 无越屏定位（修前写到第 11 行）
  });

  it('【sweep23-件1 → R69 重钉】长稿极小视口：无显式帽下末位硬夹保固定区不超屏、状态行在场、右内衬 ↑ 在场（修前红锚两枚：30% 帽 `↑ 5 更多` 计数全形）', () => {
    const io = new MemoryTerminalIO(COLS, 7); // R69 起 inline 无显式帽（editorHeightCapForMode = Infinity）——预算 6
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      // 档位词注入——状态行行1 仪表词在场的可见锚（无 footer 旧形闲态行零字不可辨；
      // 沙箱词属行2——极小屏让位、本锁不以其为锚）
      footer: { tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读' }) },
    });
    backend.start();
    // 10 行稿（kitty CSI u 形 ctrl+j = editor.new-line 缺省键；裸 \x0a 在解码
    // 器归 enter 提交——不可用）：量高 12（内容 10 + 垫 2）> 预算 6——梯制度位先
    // 弃垫收至内容 10、状态行行2 让位后仍越 → 末位硬夹至剩余预算 5 行
    const chars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    chars.forEach((ch, i) => {
      if (i > 0) io.emitInput('\x1b[106;5u'); // ctrl+j 换行
      io.emitInput(ch);
    });
    io.bytes = ''; // 打字中间帧不计——聚焦全量重画帧取证
    io.emitResize();
    clock.advance(75); // 尾随防抖窗到（41 轮件 I）——窗内积压帧先落、全量重画帧随后
    expect(io.bytes).not.toContain('更多'); // 修前红 ①：` ↑ 5 更多 ` 计数全形（R69 退役）
    expect(io.bytes).toContain('↑'); // 右内衬列单列 dim ↑——光标沉底、上方 5 行隐藏（夹态）
    expect(io.bytes).toContain('Auto'); // 状态行行1 仪表词在场（恒保底——行2 沙箱词让位不锚）
    // 固定区总高 6 = 编辑器 5 + 状态行 1 = 预算（视口 7 − 1）——滚动区 1 行非退化、无越屏定位
    expect(io.bytes).toContain('\x1b[1;1r');
    expect(io.bytes).not.toContain('\x1b[8;1H');
  });
});

/* ================= TUI 第四役 fx2（后端组——复起补吐/视口帽/残影/死路双清/复起附件） ================= */

/**
 * 剥 ANSI 序列后的显示宽（fx2-A 断言锚）：SGR/OSC 零宽（终端把 ESC 序列当
 * 控制不占列）——与物理行落屏宽同算术。CSI 参数/中间字节类含 <>=（kitty
 * 键盘推栈 \x1b[>5u 等私营形零宽同剥〔52 轮件 C 位并注〕。
 */
function displayWidth(text: string): number {
  return stringWidth(text.replace(/\x1b\[[0-9;?<>=]*[a-zA-Z]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, ''));
}

/**
 * 补吐行提取（fx2-A 断言形）：writeLine 每行 `CR + 行 + LF` 写出——取 LF 间
 * 各段末次 CR 之后的内容即一条写行（行前若混入无 LF 的定位/固定区字节，末次
 * CR 截断即剥）；只断言携内容标记（「宽」= notify 折行产物）的补吐行，排除
 * 固定区/正文行（固定区差分整段无 LF 间隔，段宽 = 多行合计，不属本断言域）。
 */
function replayLinesMarked(bytes: string, marker: string): string[] {
  const out: string[] = [];
  for (const seg of bytes.split('\n')) {
    const idx = seg.lastIndexOf('\r');
    const line = idx >= 0 ? seg.slice(idx + 1) : seg;
    if (line.includes(marker)) out.push(line);
  }
  return out;
}

describe('TuiBackend 复起补吐宽度收口（fx2-A——M2 残宽面）', () => {
  it('挂起期 notify 折行产物按新列宽截宽——缩窗复起补吐段不超屏（修前 100 列行入 60 列屏必红）', () => {
    const io = new MemoryTerminalIO(100, 30);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    backend.suspendMain();
    // 挂起期 notify：wrapText(•, 98) 折行产物首段 = '• ' + 49 全宽字 = 100 显示宽
    backend.notify('宽'.repeat(60));
    io.columns = 60; // 停屏期缩窗（挂起期 resize 安全 no-op——几何真值复起重取）
    io.reset();
    backend.resumeMain();
    // 逐补吐行剥 SGR/OSC 后断言显示宽 ≤ 60——修前补吐首行实测 100 宽必红
    // （终端 autowrap 占 2 物理行而账只 +1 → 后续 durable 起笔漂账）
    const replayed = replayLinesMarked(io.bytes, '宽');
    expect(replayed.length).toBeGreaterThan(0); // 前置自证：确有补吐行入断言域
    for (const line of replayed) {
      expect(displayWidth(line)).toBeLessThanOrEqual(60);
    }
    // 补吐内容在场为前提（截宽非丢行——保账优先但内容可见）
    expect(io.bytes).toContain('• ');
  });

  it('复起排空槽期缓冲同律截宽（drainSlotTransients 补吐路——修前按挂起前宽度直写）', () => {
    const io = new MemoryTerminalIO(80, 20);
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
      now: clock.now,
      fpsCap: 1e6,
      sessionId: SESSION,
    });
    backend.start();
    io.bytes = '';
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式正文') });
    clock.advance(1);
    // 槽在场期 notify 入槽期缓冲（80 列折行首段 = '• ' + 38 全宽字 = 80 显示宽）
    backend.notify('宽'.repeat(45));
    clock.advance(1);
    expect(io.bytes).not.toContain('宽'); // 前置自证：确入槽期缓冲未直写
    backend.suspendMain();
    emit(backend, { type: 'message_end', message: assistantMsg('定稿正文') }); // 停屏期关槽
    io.columns = 40;
    io.reset();
    backend.resumeMain();
    const replayed = replayLinesMarked(io.bytes, '宽');
    expect(replayed.length).toBeGreaterThan(0); // 前置自证：缓冲行确补吐入断言域
    for (const line of replayed) {
      expect(displayWidth(line)).toBeLessThanOrEqual(40);
    }
    expect(io.bytes).toContain('宽'); // 缓冲行补吐在场（截宽非丢行）
  });
});

describe('TuiBackend SelectPanel 视口帽（fx2-B——选项超可用预算开滚动窗）', () => {
  it('24 行屏 21 选项：面板窗口化入帽——标题与编辑器提示符在场（修前固定区超高守卫整段不写必红）', () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const choices = Array.from({ length: 21 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    backend.select('ZZQ', choices); // 21 选项 + 标题 1 = 22 行面板
    pump();
    // 修前红：面板 22 + 编辑器 3 + 状态行 1 = 26 > 24 行屏——MainScreen 陈货
    // 守卫（行维）整段不写，面板与编辑器全部不可见（模态开屏即黑）
    expect(io.bytes).toContain('ZZQ'); // 面板标题在场（窗口化非隐层）
    expect(io.bytes).toContain('›'); // 编辑器提示符在场（固定区未超高）
    // 窗口化面：首帧光标在首项 → 窗顶贴 0、底部溢出指示行在场（↓ N 更多——
    // moreHint 中文单源形，英文 more 形已全域废止）
    expect(io.bytes).toContain('↓ ');
    expect(io.bytes).not.toContain('↑ '); // 顶部无隐藏（光标居中钳 0）
  });

  it('窗口滚动跟随：↓ 到末项——底部指示消失、顶部指示在场（光标恒可视 + 选值随窗不漂）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const choices = Array.from({ length: 21 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const p = backend.select('ZZQ', choices);
    pump();
    io.bytes = '';
    // ↓ × 20 → 末项 opt-20（多序列单 chunk 可解——decoder 逐序发事件）
    io.emitInput('\x1b[B'.repeat(20));
    // 键后补帧（修前红实证：stack.routeEvent 消费即返不请帧——闲态零帧源
    // 〔tick 有 busy 闸〕、↓×20 字节增量 0，须 onRepaint 强制帧才可见；修=
    // 返 true 后 touchFixed 对齐弹层路/副屏路 mp-5 补帧——键即帧，锚退役）
    pump();
    // 终态窗块 = 末次 ↑ 指示之后的 diff 段（onRepaint 的 repaint 先陈货全量
    // 重画再同帧 diff 收敛——流中旧窗字节是中间态非终态证据，同 fx2-A 谱）
    const finalWindow = io.bytes.slice(io.bytes.lastIndexOf('↑'));
    // R29/spec-12 翻档（选中形泳道）：选中行 `› ` 沟槽 + 填充形（缺省 16 档主题 → inverse + bold 回退；
    // SGR 段 bold 位 1 先于 inverse 位 7——'\x1b[1;7m'；R-6「\x1b[1;36m + 两空格」形退役；accent 不再
    // 驱动选中形——主题泳道 R08 的「16 档 accent 缺席 → Reset + bold」只辖纯着色位）；
    // B7 冷读清偿 R165 ④：编号沟槽——第 10 行起等宽空槽（`›     opt-20`：mark + 空格 + 4 空槽）
    expect(finalWindow).toContain('\x1b[1;7m›     opt-20'); // 高亮末项——光标移动且窗沉底跟随
    expect(finalWindow).not.toContain('↓ '); // 窗沉底——底部无隐藏（指示行消失）
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('v20'); // 窗口化不改选值语义（高亮项 = 应答项）
  });

  it('吃键即帧（闲态冻结修）：无 run 在飞 select 按 ↓——字节增量非零（修前红：tick 有 busy 闸零帧源，↓×3 增量 0 光标纹丝不动）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const choices = Array.from({ length: 5 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const p = backend.select('ZZQ', choices);
    pump(); // 开层首帧
    io.bytes = ''; // 清零——后续增量只认键驱帧
    io.emitInput('\x1b[B\x1b[B\x1b[B'); // ↓×3 → opt-3
    pump();
    expect(io.bytes.length).toBeGreaterThan(0); // 键即帧（修前 0——面板态已变从未画出）
    // B7 冷读清偿 R165 ④：编号沟槽——`› 4. opt-3`（↓×3 后第 4 行在选）
    expect(io.bytes).toContain('\x1b[1;7m› 4. opt-3'); // 高亮随键可见（`› ` 沟槽 + inverse bold——R29/spec-12 翻档锚）
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('v3');
  });

  // fx2-B 缝修·形A 翻档（2026-10-04——07 §4.3 异会话 overlay 呈现串行化定形注
  // 取代 overlay 栈式并存）：修前本例锁「满帽 select 上叠 confirm——底层收缩让
  // 位新层可见」（修前红形：overlay 19+2 > 帽 19 → total 25 > 24 守卫整段不写、
  // confirm 隐形盲层）；单槽化后「叠开」结构性不可达——同几何改锁：先呈者占
  // 槽至落定、次件等待位候槽，落定顶上后单层自帽内（总高恒 ≤ 预算不变式续锁）。
  it('满帽 select 上后到 confirm 等槽（形A 翻档）：先呈者占槽至落定、次件顶上后总高恒 ≤ 预算', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    const choices = Array.from({ length: 30 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const ps = backend.select('ZZQ', choices);
    pump();
    io.emitInput('\x1b[B'.repeat(15)); // ↓×15 至中段——双指示行齐 = measure 恰帽 19（首帧 above=0 只量 18）
    pump();
    io.bytes = '';
    const pc = backend.confirm('第二层确认'); // 槽被占——入呈现等待位（修前形：并开叠加帽溢出）
    pump();
    expect(io.bytes).not.toContain('第二层确认'); // 等待位不上屏（overlay 族单槽——07 §4.3 翻档注）
    expect(io.bytes).toContain('他会话有待答问题'); // 等待位可观测（匿名提示形）
    expect(io.bytes).not.toContain('\x1b[25;'); // 满帽 select 存续独占——总高恒 ≤ 预算
    io.emitInput('\r'); // 应答 select——槽释放、confirm 顶上
    pump();
    await expect(ps).resolves.toBe('v15');
    expect(io.bytes).toContain('第二层确认'); // 次件顶上（单层在帽内可见非盲层）
    expect(io.bytes).not.toContain('\x1b[25;'); // 顶上后总高仍 ≤ 预算
    clock.advance(1100); // R94 守卫 1s 窗后正常结算 confirm
    io.emitInput('\r');
    pump();
    await expect(pc).resolves.toBe(true);
  });

  it('多层叠开截断恒等式（fx2-B 缝修·形B）：5 行屏单开 confirm——四段齐装不越屏（V-0 注③ 框退役：confirm 2 + 编辑器 1 + 状态 1 = 4 ≤ 5——修前红形 6 > 5 全冻结已翻页）', async () => {
    const { io, backend, pump } = makeInteractive({}, 5);
    const pc = backend.confirm('小屏确认');
    pump();
    // 修前：confirm 2 + 编辑器下限 3 + 状态 1 = 6 > 5 行屏 → MainScreen 守卫
    // 整段不写——帧仅归位序列，连编辑器/状态行全冻结（模态开屏即黑）+ 十六役
    // 扫 #1 追锁：键提示整段漏进编辑器框内（'e' 被左边框覆写成 'nter/y …'）。
    // 框退役后编辑器下限 1——四段齐装：confirm 文案/键提示全宽在场不再截字
    expect(io.bytes).toContain('小屏确认'); // 模态消息行在场（预算足——诚实全显）
    expect(io.bytes).toContain('enter/y 确认'); // 键提示整词在场（修前 'nter/y' 截字形退役）
    expect(io.bytes).toContain('›'); // 编辑器提示符在场（固定区活着）
    expect(io.bytes).not.toContain('\x1b[6;'); // 无越 5 行屏定位
    io.emitInput('\r');
    pump();
    await expect(pc).resolves.toBe(true); // 键盘照路由
  });

  it('input 提问行 overlay 占焦期明示（件 3）：栈非空——提示行带待收场标注（修前红：裸问句呈现可作答、键全进栈顶面板不可答）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const ps = backend.select('甲选单', [{ value: 'a', label: 'A' }]);
    const pi = backend.input('乙提问');
    pump();
    // 修前红：'? 乙提问' 裸呈现——路由层（routeEvent 栈顶独占）把一切键终局
    // 于选单、编辑器收不到字；修后标注「等面板关闭后作答」明示先后
    expect(stripAnsi(io.bytes)).toContain('? 乙提问（等面板关闭后作答）');
    io.emitInput('\r'); // 栈顶独占——先应答选单
    pump();
    await expect(ps).resolves.toBe('a');
    io.emitInput('hello\r'); // 收场后编辑器复焦——应答乙提问
    pump();
    await expect(pi).resolves.toBe('hello'); // 问不丢（待收场后语义完整）
  });

  it('input 异会话 FIFO 队列（十六役扫 #2）：两问并发——队首独占、提示行缀排队数、提交后次问自动接续（修前红：第二问直覆第一问——首问 promise 永悬无收场路）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const p1 = backend.input('第一问');
    const p2 = backend.input('第二问');
    pump();
    // 修前：inputAsk 直覆——'? 第二问' 在屏、p1 永悬（无收场路也无人应答）
    expect(stripAnsi(io.bytes)).toContain('? 第一问');
    expect(stripAnsi(io.bytes)).not.toContain('? 第二问'); // 排队问不上屏
    expect(io.bytes).toContain('后面还有 1 个提问在排队'); // 排队数缀标
    io.emitInput('甲\r'); // 队首应答
    pump();
    await expect(p1).resolves.toBe('甲');
    expect(stripAnsi(io.bytes)).toContain('? 第二问'); // 次问自动晋升接续（FIFO 串行链）
    io.emitInput('乙\r');
    pump();
    await expect(p2).resolves.toBe('乙');
  });

  it('input 提问行窄窗 … 收口（wf_3c8b00b8 组δ X-3）：长问句 + 排队缀标超列硬截断封堵（修前红）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    // 45 个双宽字 = 90 列 + 「? 」前缀 → 92 列 > 80 列屏；排队缀标更超出
    const long = '题'.repeat(45);
    const p1 = backend.input(long);
    const p2 = backend.input('次问');
    pump();
    // 修前：raw grid.writeText 越界静默吸收——行尾硬截断无省略提示；修后
    // ellipsize … 收口（'? ' + 38 个题〔2+76 列〕+ '…' = 79 列恰帽内）
    expect(stripAnsi(io.bytes)).toContain(`? ${'题'.repeat(38)}…`);
    // 修前红位二：raw 硬截断可写满 80 列（39 个题连排无 …）；收口后至多 38 连排
    expect(io.bytes).not.toContain('题'.repeat(39));
    io.emitInput('答\r'); // 队首照答（收口只动呈现不动键路）
    pump();
    await expect(p1).resolves.toBe('答');
    io.emitInput('乙\r');
    pump();
    await expect(p2).resolves.toBe('乙');
  });

  it('input 排队问 abort 静默出队 + 队首 abort 接续（十六役扫 #2）：从未上屏不落撤销行、保守值收口；激活态取消后队首晋升', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const ac1 = new AbortController();
    const ac2 = new AbortController();
    const p1 = backend.input('第一问', { signal: ac1.signal });
    const p2 = backend.input('第二问', { signal: ac2.signal });
    const p3 = backend.input('第三问');
    pump();
    ac2.abort(); // 排队问取消——静默出队（提示行从未上屏）
    pump();
    await expect(p2).resolves.toBe(''); // 保守值收口
    expect(io.bytes).not.toContain('已取消提问'); // 从未上屏——零撤销痕迹
    expect(stripAnsi(io.bytes)).toContain('? 第一问'); // 队首不受扰
    io.bytes = ''; // 清零——后续只认取消帧增量
    ac1.abort(); // 队首 abort——激活态收口 + 第三问晋升接续
    pump();
    await expect(p1).resolves.toBe('');
    expect(io.bytes).not.toContain('已取消提问'); // ⏹ 瞬时行退役（挖掘 36 轮 [2]）——激活态取消零撤销行
    expect(stripAnsi(io.bytes)).toContain('? 第三问'); // 队首晋升（FIFO 链不断）
    io.emitInput('丁\r');
    pump();
    await expect(p3).resolves.toBe('丁');
  });
});

describe('TuiBackend overlay 锚定路残账锁（fx2-D 锚定注册表清退 + 第五役 F3 锚管线一刀清）', () => {
  it('select 开合两轮：锚定残账零残留（修前 Map 只写不清——两轮后 size 2）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const choices = [{ value: 'a', label: '甲' }];
    const p1 = backend.select('一', choices);
    pump();
    io.emitInput('\r');
    pump();
    await expect(p1).resolves.toBe('a');
    const p2 = backend.select('二', choices);
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p2).resolves.toBe('');
    // 修前红：overlayLayout 条目 renderFixed 每帧只写、close 不清——两轮后
    // size 2 死账；其唯一读方（锚定渲染路——已随 renderAll 删除）生产零
    // 调用（fx2-D grep 复核定谳），死路整域双清（Map + anchorFor + 写侧）
    // 后字段缺席恒 0；第五役 F3 再一刀清 OverlayAnchor 型/字段/签名
    expect((backend as unknown as { overlayLayout?: { size: number } }).overlayLayout?.size ?? 0).toBe(0);
  });
});

describe('TuiBackend resumeMain 复起附件（fx2-E——编辑器呈现随新几何收敛 + footer 支名重读）', () => {
  it('【fx2-E → R69 重钉】缩窗复起：无显式帽下 14 行稿全量呈现、DECSTBM 底按新几何固定区落位（修前红锚：30% 帽夹 7 行 → 只写 1;13r）', () => {
    const io = new MemoryTerminalIO(80, 40);
    const backend = new TuiBackend(io, { sessionId: SESSION });
    backend.start();
    // 注入 14 行内容（kitty shift+enter 换行 ×13——初始空行 1 + 13 = 14 行）：
    // R69 起 inline 无显式帽 → 呈现 14 + 垫 2（五件批 A+B——Renderable 量高 +2）
    for (let i = 0; i < 13; i++) io.emitInput('\x1b[13;2u');
    backend.suspendMain();
    io.rows = 24; // 挂起期缩窗（挂起期 resize 安全 no-op——几何真值复起重取）
    io.reset();
    backend.resumeMain();
    // 复起：预算 23 ≥ 14 + 垫 2 + 状态行 1 = 17——梯不进截断、全量呈现 →
    // DECSTBM 底 = 24 − 17 − R-1 间隔 1 = 6；修前帽 = editorHeightCap(24) = 7 →
    // 呈现 7 + 垫 2 → 固定区 10 → 底 = 13（只写 1;13r——首 7 行被夹出视口）
    expect(io.bytes).toContain('\x1b[1;6r');
    expect(io.bytes).not.toContain('\x1b[1;13r');
    expect(io.bytes).not.toContain('↑'); // 全量呈现——无隐藏行即无右内衬指示
  });

  it('【注⑪③ 修前红→回归锁】⎇ 槽复起重读（refreshFooterGit 独立锚）：挂起期 checkout 换支复起即收敛——修前陈支名跨复起驻留（复起路不触发 onRepaint）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'berry-resume-git-'));
    mkdirSync(join(dir, '.git', 'refs', 'heads'), { recursive: true });
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeFileSync(join(dir, '.git', 'refs', 'heads', 'dev'), 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2\n');
    writeFileSync(join(dir, '.git', 'refs', 'heads', 'feat'), 'f9e8d7c6b5a4f9e8d7c6b5a4f9e8d7c6b5a4f9e8\n');
    try {
      const { io, backend } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
      });
      expect(io.bytes).toContain('⎇ dev @a1b2c3d'); // 构造期低频锚首读
      backend.suspendMain();
      writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/feat\n'); // 挂起期 checkout 换支
      io.reset();
      backend.resumeMain();
      expect(io.bytes).toContain('⎇ feat @f9e8d7c'); // 复起重读收敛（修前：⎇ dev 陈值驻留——git IO 已拆 refreshFooterGit 不在复起锚）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ================= R69 inline 钳制承载面（牺牲梯末位硬夹 + 恒满高族先取满高 + 夹高迟滞 + 右内衬指示） ================= */

/** layoutFixed 纯函数锁的假 overlay 层（ViewportCapAware 实装：帽注入内自适收缩、想占高钳帽） */
function fakeOverlay(wanted: number): OverlayContent {
  const layer = {
    cap: null as number | null,
    measure: (): number => (layer.cap === null ? wanted : Math.min(wanted, layer.cap)),
    setMaxHeight: (rows: number): void => {
      layer.cap = rows;
    },
    render: (): void => {},
    handleEvent: (): boolean => true,
  };
  return layer;
}

/** layoutFixed 量高输入基线（各例按需覆写；直渲回调全空——纯函数只量高落位） */
function measureBase(overrides: Partial<FixedLayoutMeasure>): FixedLayoutMeasure {
  const noop = (): void => {};
  return {
    columns: 80,
    rows: 24,
    editorMeasure: 5,
    editorContentRows: 3,
    editorSearchRows: 0,
    todo: 0,
    taskWanted: 0,
    groupedQueueLines: [],
    queuePreviews: [],
    queueLegacyEnabled: true,
    popup: 0,
    overlayRegular: [],
    overlayApproval: [],
    askRows: 0,
    tool: 0,
    statusWanted: 1,
    jobsWanted: 0,
    renderSegments: {
      todo: noop,
      task: noop,
      popup: noop,
      editor: noop,
      ask: noop,
      tool: noop,
      status: noop,
      jobs: noop,
    },
    ...overrides,
  };
}

describe('layoutFixed 纯函数（R69——恒满高族按帽式取满高 → 让位腿按余量让位 → 编辑器末位再夹；量高一次落位分离）', () => {
  it.each([
    {
      // 中间态红锚（R69 首轮冷读 S5 勘正——所指状态非父提交）：父提交 cea98f4 旧 30% 帽下
      // contentRows = 7、旧帽式 23 − 7 − 1 = 15 ≥ 9 面板本就满高（本锁在父提交红只因
      // editorClampHeight 新字段缺席）；「面板只剩 1 行」只存在于「帽已 Infinity、帽式仍预留
      // 编辑器内容地板」的中间态：overlayCap = 23 − 1 − 20 = 2
      name: '24 行屏 20 行稿配 8 行 select 面板：面板取满高 8、编辑器夹态 14 行可滚',
      overrides: { rows: 24, editorMeasure: 22, editorContentRows: 20, overlayRegular: [fakeOverlay(8)] },
      want: { overlay: 8, editor: 14, status: 1, total: 23, editorClampHeight: 14 },
    },
    {
      name: '12 行屏 10 行稿配 6 行 confirm 面板与 1 行任务状态行（双行状态栈）：面板 6、任务行隐、编辑器 4、状态行让至 1',
      overrides: {
        rows: 12,
        editorMeasure: 12,
        editorContentRows: 10,
        taskWanted: 1,
        overlayRegular: [fakeOverlay(6)],
        statusWanted: 2,
      },
      want: { overlay: 6, task: 0, editor: 4, status: 1, total: 11, editorClampHeight: 4 },
    },
    {
      name: '4 行屏帽式取 0 不取负：面板零高不出段、编辑器夹至余量 2',
      overrides: {
        rows: 4,
        editorMeasure: 12,
        editorContentRows: 10,
        overlayRegular: [fakeOverlay(6)],
        statusWanted: 2,
      },
      want: { overlay: 0, editor: 2, status: 1, total: 3, editorClampHeight: 2 },
    },
    {
      // 修前红：任务行 / 排队行入帽式预留 → 面板 0、任务行 1、排队 1
      name: '让位腿不入帽式预留（四勘）：面板满高后任务行与排队预览随余量让位而隐——短稿配大面板形的推论非回归',
      overrides: {
        rows: 24,
        editorMeasure: 22,
        editorContentRows: 20,
        taskWanted: 1,
        groupedQueueLines: ['已排队 2', '  ↳ a'],
        overlayRegular: [fakeOverlay(8)],
        statusWanted: 2,
      },
      want: { overlay: 8, task: 0, queue: 0, editor: 14, status: 1, total: 23, editorClampHeight: 14 },
    },
    {
      name: '11 行稿入 7 行屏（无面板）：编辑器硬夹至 5、状态行行1 恒在场',
      overrides: { rows: 7, editorMeasure: 13, editorContentRows: 11, statusWanted: 2 },
      want: { editor: 5, status: 1, total: 6, editorClampHeight: 5 },
    },
    {
      name: '预算充足零截断：面板满高、编辑器自然高（含垫）；上帧夹高输入在非夹态被忽略（退出夹态 → 回 null）',
      overrides: {
        rows: 30,
        editorMeasure: 5,
        editorContentRows: 3,
        overlayRegular: [fakeOverlay(6)],
        prevClampHeight: 2,
      },
      want: { overlay: 6, editor: 5, status: 1, total: 12, editorClampHeight: null },
    },
    {
      name: '夹高迟滞透传：预算恰增 1 行保持原夹高 5',
      overrides: { rows: 8, editorMeasure: 13, editorContentRows: 11, statusWanted: 2, prevClampHeight: 5 },
      want: { editor: 5, status: 1, total: 6, editorClampHeight: 5 },
    },
    {
      name: '夹高迟滞透传：预算增 2 行即跟至 7',
      overrides: { rows: 9, editorMeasure: 13, editorContentRows: 11, statusWanted: 2, prevClampHeight: 5 },
      want: { editor: 7, status: 1, total: 8, editorClampHeight: 7 },
    },
  ])('$name', ({ overrides, want }) => {
    const result = layoutFixed(measureBase(overrides));
    const heightOf = (id: string): number => result.layout.segments.find((s) => s.id === id)?.height ?? 0;
    for (const [key, value] of Object.entries(want)) {
      if (key === 'editorClampHeight') expect(result.editorClampHeight).toBe(value);
      else if (key === 'total') expect(result.layout.total).toBe(value);
      else expect(heightOf(key), `段 ${key} 高`).toBe(value);
    }
  });

  // 2026-12-10 用户令回归锁（修前红）：工具进度面板段序——底栈带最底行。
  // 修前段序 = editor → tool → status → jobs（工具面板夹在输入框与状态行之间——
  // 用户令「输入框下面不是还有一个显示各种状态的地方吗？应该放在最底下哦」）；
  // 修后 = editor → status → jobs → tool（inline 与 owned 两腿同形）。
  it('段序：工具进度面板在状态行与 JobPanel 之后（底栈带最底行，两模式同形）', () => {
    const ids = (overrides: Partial<FixedLayoutMeasure>): string[] =>
      layoutFixed(measureBase(overrides)).layout.segments.map((s) => s.id);
    // inline：状态行 → JobPanel → 工具进度面板
    expect(ids({ tool: 2, jobsWanted: 2 })).toEqual(['editor', 'status', 'jobs', 'tool']);
    // owned：同形（视图栈空、编辑器未替换）
    expect(ids({ tool: 2, jobsWanted: 2, owned: { views: [], editorReplaced: false, maxTotalRows: 16 } })).toEqual([
      'editor',
      'status',
      'jobs',
      'tool',
    ]);
    // 工具面板缺席：JobPanel 仍为末段（既有「维持最底行」形零回归）
    expect(ids({ jobsWanted: 2 })).toEqual(['editor', 'status', 'jobs']);
    // 工具单独在场（无 JobPanel）：仍贴底（状态行之后末段）
    expect(ids({ tool: 2 })).toEqual(['editor', 'status', 'tool']);
  });
});

describe('TuiBackend R69 inline 钳制承载面（07 篇 L211 落码勘正 / 勘正 / 再勘正 / 四勘合读——inline 无显式帽 + 末位硬夹 + 右内衬指示）', () => {
  /** 灌 N 行可辨稿（bracketed paste 整段入框——≤ 20 行不触发标记化；行文 `L01`..`LNN`） */
  const pasteLines = (io: MemoryTerminalIO, n: number): void => {
    const body = Array.from({ length: n }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).join('\n');
    io.emitInput(`\x1b[200~${body}\x1b[201~`);
  };
  /** resize 编舞收敛（事件帧 + 防抖后全量重画帧——两帧同在新几何） */
  const resizeTo = (io: MemoryTerminalIO, clock: ManualClock, rows: number): void => {
    io.rows = rows;
    io.emitResize();
    clock.advance(75);
  };

  it('预算减一行夹高即落且固定区总高不超过视口 − 1（20 行稿：12 行屏夹 10 → 11 行屏夹 9）', () => {
    const { io, clock } = makeInteractive({}, 12);
    pasteLines(io, 20);
    clock.advance(1);
    // 12 行屏：预算 11 − 状态行 1 = 编辑器 10 行——视口显示 L11..L20（光标沉底）
    expect(io.bytes).toContain('L11');
    expect(io.bytes).not.toContain('L10'); // 修前红：30% 帽夹 4 行（L17..L20）——L11 不在场
    expect(io.bytes).toContain('\x1b[1;1r'); // 固定区 11 = 视口 − 1
    // 预算减 1 行：夹高 10 → 9 即落（迟滞不让位）——L11 让出视口
    io.bytes = '';
    resizeTo(io, clock, 11);
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11');
    expect(io.bytes).toContain('\x1b[1;1r'); // 固定区 10 = 视口 − 1（不变式）
    expect(io.bytes).toContain('↑');
  });

  it('夹高迟滞（跨帧态由编排层持有）：预算恰增 1 行保持原夹高、增 2 行及以上即跟', () => {
    const { io, clock } = makeInteractive({}, 11);
    pasteLines(io, 20);
    clock.advance(1);
    expect(io.bytes).toContain('L12'); // 11 行屏：夹 9（L12..L20）
    // 预算恰增 1 行（11 → 12）：保持夹高 9——视口仍 L12..L20（修前红：30% 帽形 L15 起）
    io.bytes = '';
    resizeTo(io, clock, 12);
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11');
    // 预算再增 1 行（12 → 13——较原夹高增 2）：即跟至 11——L10 进视口
    io.bytes = '';
    resizeTo(io, clock, 13);
    expect(io.bytes).toContain('L10');
    expect(io.bytes).not.toContain('L09');
  });

  it('预算恢复后无帽原样呈现（跨帧）：小屏夹态 → 放大后垫与最小高铺垫回补、指示退场', () => {
    const { io, clock } = makeInteractive({}, 12);
    pasteLines(io, 20);
    clock.advance(1);
    expect(io.bytes).toContain('↑'); // 夹态——上方有隐藏行
    io.bytes = '';
    resizeTo(io, clock, 30);
    // 预算 29 ≥ 20 + 垫 2 + 状态行 1 = 23——梯不进截断、全量呈现：
    // DECSTBM 底 = 30 − 23 − R-1 间隔 1 = 6（修前红：30% 帽夹 9 → 固定区 12 → 只写 1;18r）
    expect(io.bytes).toContain('L01');
    expect(io.bytes).not.toContain('↑');
    expect(io.bytes).not.toContain('↓');
    expect(io.bytes).toContain('\x1b[1;6r');
  });

  // 中间态锚（R69 首轮冷读 S5 勘正）：「面板只剩 1 行」非父提交形——父提交 cea98f4 旧 30% 帽下
  // contentRows = 7、旧帽式 15 ≥ 9 面板满高，本锁在父提交绿；只剩 1 行只存在于「帽已
  // Infinity、帽式仍预留内容地板」的中间态（保底槽突变 M2 即红——锁体是真锁）
  it('20 行稿配 8 行 select 面板（24 行屏）：面板取满高且编辑器夹态可滚（中间态锚：帽式仍预留内容地板时面板只剩 1 行——非父提交形）', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    pasteLines(io, 20);
    pump();
    io.bytes = ''; // 开层前全量呈现帧不计——只看面板开层后的帧面
    const choices = Array.from({ length: 8 }, (_, i) => ({ value: `v${i}`, label: `opt-${i}` }));
    const p = backend.select('ZZQ', choices); // 8 选项 + 标题 1 = 9 行面板
    pump();
    // 帽式 = 预算 23 − 状态行 1 − 编辑器保底槽 3 = 19 ≥ 9——面板满高（末项在场）
    expect(io.bytes).toContain('opt-7');
    expect(io.bytes).not.toContain('↓ '); // 面板无窗口化——无底部隐藏
    // 编辑器让位：余量 23 − 面板 9 − 状态行 1 = 13 行 < 内容 20——夹态可滚
    expect(io.bytes).toContain('↑');
    expect(io.bytes).toContain('L20');
    expect(io.bytes).not.toContain('L01');
    io.emitInput('\x1b'); // esc 取消——收层（裸 esc 走 lone-ESC 判定窗）
    escapePump(clock);
    await expect(p).resolves.toBe('');
  });

  it('夹态视口跟随光标（主屏真键路）：↑ 上移 → 视口提顶、↑ 指示换 ↓；↓ 回尾 → 沉底', () => {
    const { io, clock } = makeInteractive({}, 7);
    pasteLines(io, 10);
    clock.advance(1);
    // 7 行屏：预算 6 − 状态行 1 = 编辑器 5 行——光标在 L10：显示 L06..L10 + ↑
    expect(io.bytes).toContain('L06');
    expect(io.bytes).toContain('↑');
    expect(io.bytes).not.toContain('↓');
    io.bytes = '';
    io.emitInput('\x1b[A'.repeat(9)); // ↑ × 9——光标到 L01 行尾：视口提顶
    clock.advance(1);
    expect(io.bytes).toContain('L01');
    expect(io.bytes).toContain('L02');
    expect(io.bytes).toContain('↓'); // 下方 5 行隐藏
    // 终态帧里 ↑ 不再在场（提顶后上方无隐藏）——取末次 ↓ 之后的 diff 段判
    expect(io.bytes.slice(io.bytes.lastIndexOf('L01'))).not.toContain('↑');
    io.bytes = '';
    io.emitInput('\x1b[B'.repeat(9)); // ↓ × 9——回 L10：沉底
    clock.advance(1);
    expect(io.bytes).toContain('L10');
    expect(io.bytes).toContain('↑');
  });

  /* -------- R69 首轮冷读清偿（07 篇 L211 七勘①② / 八勘①③ / 九勘①②③）——编排层锁 -------- */

  /** 布局探针：拦截 driver.setFixedLayout 记录末帧各段高（单逻辑行折行稿的屏面文本难辨可见视觉行——取布局段高为证） */
  const probeSegments = (backend: TuiBackend): (() => Record<string, number>) => {
    const seen: Record<string, number>[] = [];
    const probe = backend as unknown as {
      driver: {
        setFixedLayout(layout: { segments: readonly { id: string; height: number }[] }, options?: unknown): void;
      };
    };
    const orig = probe.driver.setFixedLayout.bind(probe.driver);
    probe.driver.setFixedLayout = (layout, options) => {
      const heights: Record<string, number> = {};
      for (const seg of layout.segments) heights[seg.id] = (heights[seg.id] ?? 0) + seg.height;
      seen.push(heights);
      orig(layout, options);
    };
    return () => seen.at(-1)!;
  };
  /** N 行稿文本（`L01`..`LNN`——seedDraft 整替用；与 pasteLines 同词面） */
  const draftLines = (n: number): string =>
    Array.from({ length: n }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).join('\n');

  it.each([
    { rows: 12, popup: 4, editor: 6 },
    { rows: 11, popup: 4, editor: 5 },
    { rows: 6, popup: 1, editor: 3 },
    { rows: 5, popup: 0, editor: 3 },
  ])(
    '弹层余量按编辑器保底槽取式（七勘①编排层）：10 视觉行长稿配 4 行补全弹层入 $rows 行屏 → 弹层 $popup / 编辑器 $editor（修前红：@12 / @11 行屏弹层整隐）',
    ({ rows, popup, editor }) => {
      const items = ['opt-a', 'opt-b', 'opt-c', 'opt-d'].map((label) => ({
        label: `/${label}`,
        replacement: `/${label} `,
      }));
      const { io, backend, clock } = makeInteractive({ autocomplete: { commands: () => items } }, rows);
      const lastLayout = probeSegments(backend);
      // 单逻辑行 700 字符（`/h` + 698 × x）：宽 80 内容区 77 列硬折 10 视觉行（≤ 1000 字符不触发粘贴
      // 标记化）；首 token `/` 起头走命令源、光标在 token 内——弹层 4 条目量高 4
      io.emitInput(`\x1b[200~${'/h' + 'x'.repeat(698)}\x1b[201~`);
      clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——查询落层弹层在场
      const layout = lastLayout();
      expect(layout.editor).toBe(editor);
      expect(layout.popup ?? 0).toBe(popup);
      expect(io.bytes).toContain('↑'); // 编辑器实得 < 内容 10——夹态内滚指示在场
      if (popup > 0) expect(io.bytes).toContain('opt-a');
      else expect(io.bytes).not.toContain('opt-a'); // 余量不足 1 行——弹层隐、条目不出屏
    },
  );

  it('回搜行计入内容行数（九勘①编排层——修前红：分配 8 行不判夹态、视图隐首行画 ↑）：8 行稿加回搜行入 12 行屏分配 9 行、L01 在场不画 ↑；回搜关闭后恢复原账（自然高 10）', () => {
    const { io, backend, clock } = makeInteractive({}, 12);
    const lastLayout = probeSegments(backend);
    pasteLines(io, 8);
    clock.advance(1);
    expect(lastLayout().editor).toBe(10); // 自然高 = 8 + 垫 2（预算 11 充足）
    io.bytes = '';
    io.emitInput('\x12'); // ctrl+r 开搜——回搜行在场
    clock.advance(1);
    expect(io.bytes).toContain('回搜');
    expect(lastLayout().editor).toBe(9); // 修前红：8（内容行数不含回搜行）
    expect(io.bytes).toContain('L01'); // 修前红：视图隐首行
    expect(io.bytes).not.toContain('↑');
    io.bytes = '';
    io.emitInput('\x1b'); // esc 收搜——回搜行离场
    escapePump(clock);
    expect(lastLayout().editor).toBe(10); // 回搜行关闭后恢复原账
    expect(io.bytes).not.toContain('↑');
  });

  it('1 行稿 + 回搜行 + 4 行弹层入 6 行屏（九勘①三处同取——修前红：保底槽不含回搜行时弹层多占 1 行、编辑器实得全被回搜行吃掉、内容视口 0 行、光标越 region）→ 弹层 2 / 编辑器 2、内容视口 1 行、光标在 region 内', () => {
    // 真后端里回搜态抑制补全（两态不并陈）——以 layoutFixed 纯函数配分配、真 EditorView 按实得高落位取证
    const result = layoutFixed(
      measureBase({ rows: 6, popup: 4, editorMeasure: 6, editorContentRows: 2, editorSearchRows: 1 }),
    );
    const heightOf = (id: string): number => result.layout.segments.find((s) => s.id === id)?.height ?? 0;
    expect(heightOf('popup')).toBe(2);
    expect(heightOf('editor')).toBe(2);
    expect(result.editorClampHeight).toBeNull(); // 2 = 内容行数——非夹态
    // 真视图按实得高 2 落位：回搜行 1 + 内容视口 1 行；光标声明落 region 内
    const model = new EditorModel();
    model.setText('only');
    model.beginHistorySearch(); // 回搜行在场（稿件预览占据——仍 1 行稿）
    const view = new EditorView(model, { maxVisibleLines: Infinity });
    view.setFocused(true);
    expect(view.measure(80)).toBe(4); // Phase 0 P0-G：最小高 1 + 垫 2 + 回搜行 1
    expect(view.contentRows()).toBe(2); // 九勘①：视觉 1 + 回搜 1
    expect(view.searchRows()).toBe(1);
    const grid = new CellGrid(80, 2);
    view.render(grid, { row: 0, col: 0, width: 80, height: 2 });
    expect(view.visibleRows()).toBe(1); // 内容视口 1 行（修前红：编辑器实得 1 → 0）
    expect(grid.cursor?.row).toBe(1); // 光标落 region 第 2 行（回搜行之下）——在 region 内
    expect(grid.cursor?.visible).toBe(true);
  });

  it('十一勘透传：layoutFixed 把回搜行数透传给分配函数——11 行稿加回搜行入 3 行屏，编辑器段高 2（修前红：透传置 0 → 段高 1、内容视口 0 行；纯函数锁只护本体）', () => {
    // 预算 2 全给编辑器：下界 1 + 回搜行 1 = 2——编排层透传此前零锁（二轮窄审 N2：突变置 0 时 723 例全绿）
    const result = layoutFixed(measureBase({ rows: 3, editorMeasure: 13, editorContentRows: 11, editorSearchRows: 1 }));
    const heightOf = (id: string): number => result.layout.segments.find((s) => s.id === id)?.height ?? 0;
    expect(heightOf('editor')).toBe(2);
    expect(result.editorClampHeight).toBe(2); // 夹态（2 < 11）
    // 对照：同形无回搜行——下界 1
    const noSearch = layoutFixed(measureBase({ rows: 3, editorMeasure: 13, editorContentRows: 11 }));
    expect(noSearch.layout.segments.find((s) => s.id === 'editor')?.height ?? 0).toBe(1);
  });

  it('稿整替即清夹高账（七勘②——修前红：仍显 9）：20 行稿 11 行屏夹 9 → 放大至 12 行余量回 10 保持 9 → seedDraft 整替 15 行稿即显 10（L06 进视口）', () => {
    const { io, clock, backend } = makeInteractive({}, 11);
    pasteLines(io, 20);
    clock.advance(1);
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11'); // 夹 9：L12..L20
    resizeTo(io, clock, 12); // 余量回 10——夹高迟滞保持 9
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11');
    io.bytes = '';
    backend.seedDraft(draftLines(15)); // 整替（setText 路）——清账、按新稿与新余量重算
    clock.advance(1);
    expect(io.bytes).toContain('L06'); // 修前红：仍显 9 → L07 起
    expect(io.bytes).not.toContain('L05');
  });

  it('增量路不清账（九勘③反例锁）：夹高迟滞保持 9 后逐字符输入 / 退格删行世代不动——仍按原夹高显（误清即显 10）', () => {
    const { io, clock } = makeInteractive({}, 11);
    pasteLines(io, 20); // 粘贴入稿——增量路，世代不动
    clock.advance(1);
    resizeTo(io, clock, 12); // 余量回 10——保持 9
    io.bytes = '';
    io.emitInput('x'); // 逐字符输入——L20 → L20x
    clock.advance(1);
    expect(io.bytes).toContain('L20x');
    expect(io.bytes).not.toContain('L11'); // 账未清——仍 9 行（L12..L20）
    io.bytes = '';
    io.emitInput('\x7f'.repeat(5)); // 退格 5 次：删 x / 0 / 2 / L 后再删换行——20 行稿并成 19 行（末行 L19）
    clock.advance(1);
    expect(io.bytes).toContain('L19');
    expect(io.bytes).not.toContain('L10'); // 账未清——9 行（L11..L19）；误清即 10 行（L10 进视口）
  });

  it('整替世代含 undo／redo 快照恢复（八勘③——修前红：undo 后仍 9 / redo 后仍 10）：15 行稿 → 20 行稿夹 9 保持 9 → undo 回 15 行稿即显 10 → 放大保持 10 → redo 回 20 行稿即显 11', () => {
    const { io, clock, backend } = makeInteractive({}, 11);
    backend.seedDraft(draftLines(15)); // A
    backend.seedDraft(draftLines(20)); // B——setText 压一步 undo 快照（A）
    clock.advance(1);
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11'); // B 夹 9：L12..L20
    resizeTo(io, clock, 12); // 余量 10——保持 9
    io.bytes = '';
    io.emitInput('\x1bz'); // alt+z undo → A（15 行）：快照恢复即整替——清账 → 10（L06..L15）
    clock.advance(1);
    expect(io.bytes).toContain('L06'); // 修前红：仍 9 → L07 起
    expect(io.bytes).not.toContain('L05');
    resizeTo(io, clock, 13); // A 余量 11——夹高 10 保持（10 < 15 仍夹态）
    io.bytes = '';
    io.emitInput('\x1b[122;4u'); // alt+shift+z redo → B（20 行）：整替清账 → 11（L10..L20）
    clock.advance(1);
    expect(io.bytes).toContain('L10'); // 修前红：仍 10 → L11 起
    expect(io.bytes).not.toContain('L09');
  });

  it('草稿快照恢复属整替（十勘——应答窗关闭路 `restoreAskDraft` → restoreDraft；修前红：仍显 9）：15 行主稿 → 应答窗内 20 行答稿夹 9 → 关窗恢复主稿即显 10（L06 进视口）', async () => {
    const { io, backend, clock } = makeInteractive({}, 12);
    const lastLayout = probeSegments(backend);
    backend.seedDraft(draftLines(15)); // 主稿 A：预算 11 − 状态行 1 = 10 行 < 15——夹态
    clock.advance(1);
    expect(io.bytes).toContain('L06');
    const asked = backend.input('补充说明？'); // 开窗：setText('') 清稿给应答（整替——账清）
    clock.advance(1);
    io.bytes = '';
    pasteLines(io, 20); // 答稿 B（粘贴——增量路，账不动）：ask 行恒保占 1 → 余量 9 行 < 20——夹 9（L12..L20）
    clock.advance(1);
    expect(lastLayout().editor).toBe(9);
    expect(io.bytes).toContain('L12');
    expect(io.bytes).not.toContain('L11');
    io.bytes = '';
    io.emitInput('\r'); // 答毕关窗：restoreAskDraft → model.restoreDraft(A)——整替清账、按新稿与余量重算
    clock.advance(1);
    await expect(asked).resolves.toBe(draftLines(20));
    expect(lastLayout().editor).toBe(10); // 修前红：迟滞按答稿夹高保持 9
    expect(io.bytes).toContain('L06'); // 修前红：L07 起——A 的 10 行窗口 L06..L15
    expect(io.bytes).not.toContain('L05');
  });

  it('草稿快照恢复属整替（十勘——切焦路 `swapFocusDraft` → restoreDraft；修前红：仍显 11）：s1 15 行稿 → 切 s2 种 20 行稿夹 11 保持 11 → 切回 s1 即显 12（L04 进视口）', () => {
    const { io, backend, clock } = makeInteractive({}, 13);
    const lastLayout = probeSegments(backend);
    backend.seedDraft(draftLines(15)); // s1 主稿 A（切焦时存账）：预算 12 − 状态行 1 = 11 行 < 15——夹 11
    clock.advance(1);
    backend.onRepaint('s2', [], null); // 切焦 s2（无账——restoreDraft(undefined) 清稿）
    clock.advance(1);
    backend.seedDraft(draftLines(20)); // s2 稿 B：余量 11 → 夹 11（11 < 20）——L10..L20
    clock.advance(1);
    io.bytes = '';
    resizeTo(io, clock, 13); // 同高复 resize——全量重画帧取 B 的可见窗口（diff 帧不足辨）
    expect(io.bytes).toContain('L10');
    expect(io.bytes).not.toContain('L09');
    resizeTo(io, clock, 14); // 余量 12——夹高迟滞保持 11
    expect(lastLayout().editor).toBe(11);
    io.bytes = '';
    backend.onRepaint('s1', [], null); // 切回 s1：swapFocusDraft → model.restoreDraft(A)——整替清账
    clock.advance(1);
    expect(lastLayout().editor).toBe(12); // 修前红：迟滞按 B 夹高保持 11
    expect(io.bytes).toContain('L04'); // A 的 12 行窗口 L04..L15——B（L10..L20）与切换前的 A（L05..L15）均未显过 L04
  });
});

describe('TuiBackend ⎇ 槽统计段 +N/−M（挖掘 39 轮件 II——gitQuery seam 异步只读腿；回执只写缓存永不动 suffix）', () => {
  /** 微任务排空（computeBranchStats 四步 await + then/finally + refreshFooterGit 重检链全微任务——setImmediate 宏任务界冲净链，轮冗余兜二次 fire） */
  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  };

  /** 临时 git 库桩（readGitHead 零子进程直读形——同 ⎇ 槽既有锁族构造法） */
  const mkGitDir = (hash = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2'): string => {
    const dir = mkdtempSync(join(tmpdir(), 'berry-stats-slot-'));
    mkdirSync(join(dir, '.git', 'refs', 'heads'), { recursive: true });
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeFileSync(join(dir, '.git', 'refs', 'heads', 'dev'), `${hash}\n`);
    return dir;
  };

  /** 全链应答桩基底（origin symbolic-ref 命中链——numstat 应答可覆写） */
  const fullChainQuery =
    (numstat: string): GitQuery =>
    async (args) => {
      if (args[0] === 'rev-parse' && args[1] === '--git-dir') return { status: 0, stdout: '.git' };
      if (args[0] === 'remote') return { status: 0, stdout: 'origin\n' };
      if (args[0] === 'symbolic-ref') return { status: 0, stdout: 'refs/remotes/origin/main' };
      if (args[0] === 'merge-base') return { status: 0, stdout: 'mb0000000000' };
      if (args[0] === 'diff') return { status: 0, stdout: numstat };
      return { status: 1, stdout: '' };
    };

  it('origin symbolic-ref 命中链：merge-base → numstat 累加 → suffix 追统计段（binary − 行计 0；− 为 U+2212 同 diffCountRuns 词汇源）', async () => {
    const dir = mkGitDir();
    try {
      const { io } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
        gitQuery: fullChainQuery('12\t3\tsrc/a.ts\n-\t-\tbin/logo.png\n'),
      });
      await flushMicrotasks(); // 异步腿回执后 finally 重拼 + touchFixed 落帧
      expect(io.bytes).toContain('⎇ dev @a1b2c3d +12 −3'); // binary 行计 0——12/3 不受 -/- 行影响
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('无 remotes：本地 main 兜底腿调用序走到（rev-parse --verify 存在性判定）+ 统计段照贴', async () => {
    const dir = mkGitDir();
    try {
      const calls: string[] = [];
      const gitQuery: GitQuery = async (args) => {
        calls.push(args.join(' '));
        if (args[0] === 'rev-parse' && args[1] === '--git-dir') return { status: 0, stdout: '.git' };
        if (args[0] === 'remote') return { status: 0, stdout: '' }; // 无 remotes——跳远端腿
        if (args[3] === 'refs/heads/main') return { status: 0, stdout: 'm1' }; // 兜底腿命中
        if (args[0] === 'merge-base') return { status: 0, stdout: 'mb' };
        if (args[0] === 'diff') return { status: 0, stdout: '5\t2\tsrc/b.ts\n' };
        return { status: 1, stdout: '' };
      };
      const { io } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
        gitQuery,
      });
      await flushMicrotasks();
      expect(calls).toContain('rev-parse --verify --quiet refs/heads/main'); // 存在性判定非 merge-base 试探
      expect(io.bytes).toContain('⎇ dev @a1b2c3d +5 −2');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('merge-base 失败：suffix 维持零追加 + 负缓存同键不重试（resumeMain 二次锚 diff 腿永未到达）', async () => {
    const dir = mkGitDir();
    try {
      let diffReached = 0;
      const gitQuery: GitQuery = async (args) => {
        if (args[0] === 'diff') diffReached += 1; // merge-base 失败则 diff 不应到达——到达即管线漏
        if (args[0] === 'rev-parse' && args[1] === '--git-dir') return { status: 0, stdout: '.git' };
        if (args[0] === 'remote') return { status: 0, stdout: 'origin\n' };
        if (args[0] === 'symbolic-ref') return { status: 0, stdout: 'refs/remotes/origin/main' };
        return { status: 1, stdout: '' }; // merge-base 失败 → 管线 null
      };
      const { io, backend } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
        gitQuery,
      });
      await flushMicrotasks();
      expect(io.bytes).toContain('⎇ dev @a1b2c3d'); // 维持支名@短哈希
      expect((io.bytes.match(/\+\d+ −\d+/g) ?? []).length).toBe(0); // 零追加（负缓存=缺席值非未算）
      backend.suspendMain();
      io.reset();
      backend.resumeMain(); // 二次锚（同 cwd+shortHash 键）
      await flushMicrotasks();
      expect(io.bytes).toContain('⎇ dev @a1b2c3d');
      expect((io.bytes.match(/\+\d+ −\d+/g) ?? []).length).toBe(0);
      expect(diffReached).toBe(0); // 负缓存命中零重发（防失败无限重 fire）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('同键二次锚：缓存命中零重发 + 统计段保形不丢（缓存消费的是 stats 值非「跳过一切」）', async () => {
    const dir = mkGitDir();
    try {
      const calls: string[] = [];
      const gitQuery: GitQuery = async (args, cwd) => {
        calls.push(args.join(' '));
        return fullChainQuery('12\t3\tsrc/a.ts\n')(args, cwd);
      };
      const { io, backend } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
        gitQuery,
      });
      await flushMicrotasks();
      expect(io.bytes).toContain('⎇ dev @a1b2c3d +12 −3');
      const callsAfterFirst = calls.length;
      backend.suspendMain();
      io.reset();
      backend.resumeMain(); // 二次锚（同键命中——resumeMain 不触发 onRepaint 须此锚）
      await flushMicrotasks();
      expect(calls.length).toBe(callsAfterFirst); // 零重发
      expect(io.bytes).toContain('⎇ dev @a1b2c3d +12 −3'); // 锚上缓存命中保形不丢段
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('竞窗锁：在途期 checkout 换哈希 + 二次锚被单飞挡 → 旧回执只写旧键缓存不虚报新 HEAD（新键回执后贴段）', async () => {
    const dir = mkGitDir();
    try {
      let diffCalls = 0;
      // 对象属性形（闭包内赋值外部读——TS 流分析不窄化对象属性，规避 let 局部变量闭包赋值不可见折 never）
      const release = { resolveDiff: null as ((v: GitQueryResult) => void) | null };
      const gitQuery: GitQuery = async (args, cwd) => {
        if (args[0] !== 'diff') {
          const base = fullChainQuery('')(args, cwd);
          return base; // 前三步即答（diff 帽在下方）
        }
        diffCalls += 1;
        if (diffCalls === 1)
          return new Promise<GitQueryResult>((resolve) => {
            release.resolveDiff = resolve;
          }); // 首发挂起（在途）
        return { status: 0, stdout: '3\t1\ty.ts\n' }; // 次发即答（新键回执）
      };
      const { io, backend } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
        gitQuery,
      });
      await flushMicrotasks(); // 前三步走完、diff 挂起（单飞在途）
      backend.suspendMain();
      writeFileSync(join(dir, '.git', 'refs', 'heads', 'dev'), 'f9e8d7c6b5a4f9e8d7c6b5a4f9e8d7c6b5a4f9e8\n'); // 在途窗内 checkout 换哈希
      io.reset();
      backend.resumeMain(); // 二次锚：新键 miss + 单飞旗在途被挡
      expect(io.bytes).toContain('⎇ dev @f9e8d7c'); // 新哈希落位、无段（有界缺席缩一窗）
      expect((io.bytes.match(/\+\d+ −\d+/g) ?? []).length).toBe(0);
      release.resolveDiff?.({ status: 0, stdout: '99\t9\tx.ts\n' }); // 旧回执到达（旧键 99/9）
      await flushMicrotasks(); // 旧回执写旧键缓存 → finally 清旗重检 → fire 新键即答 → 贴段
      expect(io.bytes).toContain('⎇ dev @f9e8d7c +3 −1'); // 新键回执贴新段
      expect(io.bytes).not.toContain('+99 −9'); // 旧 stats 永不虚报到新 HEAD（回执不动 suffix 结构性保证）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('seam 缺席：腿缺席零行为变（构造/复起锚后 suffix 恒支名@短哈希零段零异常——现状锁）', async () => {
    const dir = mkGitDir();
    try {
      const { io, backend } = makeBackend({
        sessionId: SESSION,
        footer: { cwdLabel: () => 'proj', gitRoot: () => dir },
      });
      await flushMicrotasks();
      expect(io.bytes).toContain('⎇ dev @a1b2c3d');
      backend.suspendMain();
      io.reset();
      backend.resumeMain();
      await flushMicrotasks();
      expect(io.bytes).toContain('⎇ dev @a1b2c3d');
      expect((io.bytes.match(/\+\d+ −\d+/g) ?? []).length).toBe(0); // 零子进程零段
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('TUI 全域清扫 G1/G2/G5/G6（扇出锚 + repaint 清账 + 速度段/兜底层断言补——2026-09-21）', () => {
  it('G1-#3 setStatus 扇出锚：状态扇出统一重拉常驻段（累计段随闭包现值收敛——尾注⑨ 同帧并陈不掩蔽）', () => {
    let spent = 0;
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读' }),
        sessionSpent: () => spent,
      },
    });
    expect(io.bytes).not.toContain('累计'); // 零耗缩位（前置自证）
    spent = 500;
    io.bytes = '';
    backend.setStatus(SESSION, '思考高（下一 run 起生效）');
    // 修前红：setStatus 只写右段文案不重拉常驻段——webui 双开切档（远端
    // setStatus 扇出面）累计段/档位段停旧值。V-4 注⑪⑨ 尾注让位族：尾注
    // 右对齐与仪表同帧并陈（挤占几何——不再整段掩蔽）
    expect(io.bytes).toContain('思考高（下一 run 起生效）');
    expect(io.bytes).toContain('累计 500');
  });

  it('G2-#29 切焦 repaint 连清转轮：旧焦 agent_end 非聚焦态到达不触停帧（修前红——永久转轮）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' }); // 旧焦 run 起跑——转轮在转
    io.bytes = '';
    backend.onRepaint('sess-bbbbbbbbbbbb', [], null); // 切焦新会话（旧焦 run 仍在飞）
    io.bytes = '';
    backend.tick();
    expect(io.bytes).not.toContain('正在对话中'); // 修前：忙态跨焦残留——tick 持续推帧
  });

  it('G2-#29 切焦 repaint 清工具名：旧焦工具段不跨会话残留', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 'tc1', name: 'grep', arguments: {} });
    io.bytes = '';
    backend.onRepaint('sess-bbbbbbbbbbbb', [], null);
    io.bytes = '';
    backend.tick(); // 若工具名/忙态残留即在此写出
    expect(io.bytes).not.toContain('⚙ 搜索文本');
  });

  it('G2-#29 新焦在飞重建忙态：repaint 后 trackProgress 净计数 >0 活动指示照转（闪烁翻帧可观测）', () => {
    const rig = makeInteractive();
    // s2 在飞（信封到达即净计数 +1——聚焦位不参账，件 7 判据）
    rig.backend.onEnvelope({ sessionId: 'sess-bbbbbbbbbbbb', event: { type: 'agent_start' } }, false);
    rig.backend.onRepaint('sess-bbbbbbbbbbbb', [], null); // 切焦到在飞会话
    rig.pump();
    rig.io.bytes = '';
    rig.clock.advance(700); // tick 推进跨 600ms 段界
    expect(stripAnsi(rig.io.bytes)).toContain('◦ 正在对话中'); // 重建忙态——tick 重画在推（R21 bullet 闪烁）
  });

  it('G5-#10 aborted 终态：状态行分档形不加段 + speedView 观测面照算终值', () => {
    // 批C 诚实缺席三形的呈现面专属位——aborted 形此前零断言（failed 已锁）
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 4000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.bytes).toContain('⏹ 已中止'); // 分档形（速度段系成功形专属）
    expect(io.bytes).not.toContain('tok/s');
    expect(backend.speedView).toBe(25); // 观测面照算终值（100/4s——终点时戳
    // 冻结分母；呈现缺席 ≠ 数据缺席——观测面是宿主侧二次消费位）
  });

  it('G6-#8 批B fail-open 兜底：档位/累计闭包抛错整段缩位不炸渲染路', () => {
    const { io, backend } = makeBackend({
      sessionId: SESSION,
      footer: {
        tiers: () => {
          throw new Error('tiers fold boom');
        },
        sessionSpent: () => {
          throw new Error('spent agg boom');
        },
      },
    });
    // 构造期首画即消费抛错闭包（空段缩位 = fail-open 生效的自证）；
    // refreshFooter 再拉覆盖刷新锚路径，两路都不炸
    expect(() => backend.refreshFooter()).not.toThrow(); // 双保兜底层直测
    expect(io.bytes).not.toContain('boom'); // 异常文本不落屏
    expect(io.bytes).not.toContain('累计'); // 抛错段缩位不虚报
  });
});

/* ================= 界面美化役批 2/4/5（Lane RUNSTATE——ESC 让路 + 任务状态行 + 整 run 口径 + 收尾行） ================= */

describe('TuiBackend 任务状态行（界面美化役批 4——四态编舞 + 段缺席 + 滚动区联动）', () => {
  it('忙态在场：agent_start → 转轮 + 「正在对话中」+ ESC 提示（keyText 单源）+ 滚动区让 1 行', () => {
    const { io, backend } = makeBackend({ colorEnv: { COLORTERM: 'truecolor' } }); // 真彩档——accent 精确色可锚
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(stripAnsi(io.bytes)).toContain('• 正在对话中'); // 态① 活动指示（R21 bullet 样式——真彩档微光 •，文案段真彩扫光 SGR 在剥除后相连）
    expect(stripAnsi(io.bytes)).toContain('正在对话中'); // 态① 基础文案
    expect(io.bytes).toContain('按 ESC 取消对话'); // keyText('global.interrupt') 首键 escape → ESC 显示单源
    expect(io.bytes).toContain('\x1b[1;4r'); // 10 行 - 固定区 5（任务行 1 + 编辑器 3〔Phase 0 P0-G 上垫 1+呈现 1+下垫 1〕+ 状态行 1）- R-1 间隔 1
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(stripAnsi(io.bytes)).not.toContain('正在对话中'); // 闲态零高度缺席（忙态呈现不驻留）
    expect(io.bytes).toContain('\x1b[1;5r'); // 固定区回 4 行（任务行退役→编辑器 3+状态 1）——高度变更滚动区重设（10-4-1=R-1 间隔）
  });

  it('态② 细分（V-4 注⑪⑦）：message_start → 「思考中」；尾块分诊 thinking/text → 思考中/生成中；message_end 归态①', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'message_start', role: 'assistant' });
    expect(stripAnsi(io.bytes)).toContain('思考中'); // 起跑缺省思考中（首 update 分诊纠正——零空窗）
    io.bytes = '';
    // thinking 尾块在场 → 纯散文不出头：任务行恒兜底「思考中」（流式节拍律批①翻档——修前纯文本行
    // 「先想想」出头替「思考中」）；首行预览归折叠思考标签行（transcript 区）
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: mixedSnapshot(['先想想'], []),
    });
    expect(taskRowOf(io.bytes)).toContain('• 思考中'); // 任务行（`• ` 前缀——区别于思考块标签行）
    expect(taskRowOf(io.bytes)).not.toContain('先想想');
    expect(stripAnsi(io.bytes)).toContain('思考中 · 先想想'); // 折叠思考标签行携首行预览——用户可知所思
    io.bytes = '';
    // text 尾块到达且文本落屏 → R80 任务行量高 0 隐藏（「本轮 N」挪 footer 尾注），不显「生成中」
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: mixedSnapshot(['先想想'], ['你好']),
    });
    expect(stripAnsi(io.bytes)).not.toContain('• 生成中');
    expect(stripAnsi(io.bytes)).toContain('本轮   5');
    io.bytes = '';
    // message_end 携 toolCall → 立即恢复态①「正在对话中」（R80 恢复判据）
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: '答' },
          { type: 'toolCall', id: 'tc1', name: 'read', arguments: {} },
        ],
        usage,
        stopReason: 'toolUse',
        timestamp: 2,
      },
    });
    expect(stripAnsi(io.bytes)).toContain('正在对话中'); // 流式窗关携 toolCall 归态①
  });

  it('态② 思考活状态头（流式节拍律批①翻档 R29/spec-97）：纯散文恒「思考中」不出头；仅同行闭合的粗体标题行出头（只取首个闭合内文、忽略尾文）；未闭合 / 空粗体 / 非粗体标题跳过续扫，块内无命中沿用上一活头（修前红：纯文本行整行当头、粗体行取粗体 + 尾文）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'message_start', role: 'assistant' });
    // 累计字节 = 当前屏面（未重写的帧沿用上次写出）；返回值 = 本帧切片（本帧是否重写任务行）
    const update = (partial: AgentMessage): string => {
      const from = io.bytes.length;
      emit(backend, { type: 'message_update', role: 'assistant', partial });
      return io.bytes.slice(from);
    };
    // 纯散文门控优先：普通非粗体换行行一律不出头——任务行恒兜底「思考中」（修前红：显「• 先想想再说」）
    update(mixedSnapshot(['先想想再说'], []));
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('思考中');
    expect(taskRowOf(io.bytes)).not.toContain('先想想再说');
    // 块内出现合法粗体标题行 → 出头替位；其后的普通非粗体换行行不顶替既有活头
    update(mixedSnapshot(['先想想再说\n**解析用户意图**\n需要核对配置'], []));
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('解析用户意图');
    expect(taskRowOf(io.bytes)).not.toContain('需要核对配置');
    // 粗体行形：仅取首个闭合 **…** 内文——闭合后尾文忽略（修前红：显「核对配置：先看 env」）
    update(mixedSnapshot(['需要核对配置\n**核对配置**：先看 env\n'], [])); // 尾空行跳过
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('核对配置');
    expect(taskRowOf(io.bytes)).not.toContain('先看 env');
    // 无闭合粗体行不可用 → 续扫更早行；全块无命中沿用上一活头（不闪回「思考中」、任务行零重写）
    let frame = update(mixedSnapshot(['需要核对配置\n**开了没闭'], []));
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('核对配置');
    // 注释行与空行跳过；非粗体标题行不出头（沿用上一活头——修前红：显「• 标题行」）
    frame = update(mixedSnapshot(['需要核对配置\n\n<!-- hidden note -->\n\n## 标题行\n'], []));
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('核对配置');
    // 空粗体 + 尾文形：**   ** 仅尾文——内文剥后为空，跳过续扫（尾文不当头——修前红：显「• 仅尾文」）
    frame = update(mixedSnapshot(['需要核对配置\n**   ** 仅尾文'], []));
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('核对配置');
    // 同相位多思考块直连换块清头重建（旧头不残留；新块粗体标题行出头）
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('再想想别的');
    expect(taskRowOf(io.bytes)).not.toContain('解析用户意图');
    // 块内无命中沿用上一活头（同块后续增量全空 / 仅注释——不闪回「思考中」）
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**\n<!-- x -->' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('再想想别的');
    // 换块清头：新块是纯散文 → 清头后回兜底「思考中」（旧块活头不跨块残留）
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**' },
        { type: 'thinking', thinking: '纯散文新块不出头' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('思考中');
    expect(taskRowOf(frame)).not.toContain('再想想别的');
    // 行内多空白折叠单空格（任务行单行几何律——消毒单源 sanitizeDisplayText + 空白折叠）；
    // 标题记号 # 与前导空白剥除后以粗体起头即标题行
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**' },
        { type: 'thinking', thinking: '纯散文新块不出头' },
        { type: 'thinking', thinking: '需要核对配置\n##  **标题   行**  ' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(headSegmentOf(taskRowOf(io.bytes))).toBe('标题 行');
    expect(taskRowOf(frame)).not.toContain('标题   行');
    // text 尾块到达 → R80 任务行隐藏（量高 0）并置槽内单调锁（L220 ⑦）：
    // 活头退场，「本轮 N」落尾注；随后交错重入思考保持隐藏量高 0（不再翻回显活头）
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**' },
        { type: 'thinking', thinking: '纯散文新块不出头' },
        { type: 'thinking', thinking: '需要核对配置\n##  **标题   行**  ' },
        { type: 'text', text: '你好' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(stripAnsi(frame)).not.toContain('按 ESC 取消对话'); // 任务行已隐藏
    expect(stripAnsi(frame)).toContain('本轮'); // 本轮读数挪尾注
    expect(
      stripAnsi(frame)
        .split(/\r?\n/)
        .some((l) => l.includes('生成中') && l.includes('解析用户意图')),
    ).toBe(false);
    frame = update({
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '**解析用户意图**' },
        { type: 'thinking', thinking: '**再想想别的**' },
        { type: 'thinking', thinking: '纯散文新块不出头' },
        { type: 'thinking', thinking: '需要核对配置\n##  **标题   行**  ' },
        { type: 'text', text: '你好' },
        { type: 'thinking', thinking: '**交错新标题**' },
      ],
      usage,
      stopReason: 'stop',
      timestamp: 1,
    });
    expect(taskLineOf(backend).measure(80)).toBe(0); // R80 槽内单调锁：交错重入思考任务行恒隐藏
    expect(taskRowOf(frame)).not.toContain('交错新标题');
  });

  describe('extractThinkingHead 纯函数（活头判定单源——L220 ① 剥行首 # 与空白 / 首个闭合内文 / 不回落防残 *）', () => {
    it('纯散文多行 → null（普通非粗体换行行一律不出头）', () => {
      expect(extractThinkingHead('先想想再说\n需要核对配置\n## 标题行')).toBeNull();
      expect(extractThinkingHead('')).toBeNull();
      expect(extractThinkingHead('  \n\n')).toBeNull();
    });

    it('**A**：尾文 → A（仅取首个闭合内文、忽略闭合后尾文；行中内联粗体不触发）', () => {
      expect(extractThinkingHead('**核对配置**：先看 env')).toBe('核对配置');
      expect(extractThinkingHead('**A** and **B**')).toBe('A'); // 首个闭合
      expect(extractThinkingHead('x **a** y')).toBeNull(); // 行中内联粗体——不出头
      expect(extractThinkingHead('*斜体*')).toBeNull(); // 单 * 非粗体
    });

    it('### **A** → A（剥行首连续 # 与空白——含前导空白与 # 后多空格）', () => {
      expect(extractThinkingHead('### **A**')).toBe('A');
      expect(extractThinkingHead('  ##   **标题   行**  ')).toBe('标题 行'); // 内文空白折叠单空格
      expect(extractThinkingHead('  ### foo')).toBeNull(); // 非粗体标题行不出头
    });

    it('***A**（未闭合）→ 续扫上一条（不回落 ** 规则——防拆帧闪残 *）；***A*** → A', () => {
      expect(extractThinkingHead('**上一条**\n***标题**')).toBe('上一条');
      expect(extractThinkingHead('***标题**')).toBeNull();
      expect(extractThinkingHead('***标题***')).toBe('标题');
      expect(extractThinkingHead('## ***粗斜体标题*** 尾文')).toBe('粗斜体标题');
    });

    it('**   ** 尾文 → 跳过（空粗体 / 空粗斜体剥后为空——续扫更早行）', () => {
      expect(extractThinkingHead('**上一条**\n**   ** 仅尾文')).toBe('上一条');
      expect(extractThinkingHead('**   ** 仅尾文')).toBeNull();
      expect(extractThinkingHead('***   *** 尾文')).toBeNull();
      expect(extractThinkingHead('**开了没闭')).toBeNull(); // 无闭合
    });

    it('<!-- c --> 与空行跳过；****A**** → 跳过（≥ 4 枚 * 起头非标题记法）', () => {
      expect(extractThinkingHead('**上一条**\n\n<!-- hidden note -->\n')).toBe('上一条');
      expect(extractThinkingHead('<!-- hidden note -->\n')).toBeNull();
      expect(extractThinkingHead('**上一条**\n****A****')).toBe('上一条');
      expect(extractThinkingHead('****A****')).toBeNull();
    });

    it('**A**\\n正文\\n**B** → B（倒扫取末条合法粗体标题行）', () => {
      expect(extractThinkingHead('**A**\n正文\n**B**')).toBe('B');
      expect(extractThinkingHead('**A**\n**B**\n正文')).toBe('B'); // 其后普通行不顶替
    });

    it('消毒 + 空白折叠单行化（呈现面单源 sanitizeDisplayText）', () => {
      expect(extractThinkingHead('**先\x1b[31m想\x07**')).toBe('先想');
    });
  });

  describe('轨道 A 任务行活头最小驻留窗（流式节拍律批①——07 篇 L220 ①；动效开 + 注入调度 = 采样模式）', () => {
    /** 活头专项装置：交互 rig 起跑至 assistant message_start 后，逐条思考 update 落帧 */
    const headRig = () => {
      const rig = makeInteractive({}, 40);
      emit(rig.backend, { type: 'agent_start' });
      emit(rig.backend, { type: 'message_start', role: 'assistant' });
      rig.pump();
      const think = (thinking: string): void => {
        emit(rig.backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([thinking], []) });
        rig.pump();
      };
      /** 多块累计快照直注（思考 / 文本交错形） */
      const snapshot = (content: readonly unknown[]): void => {
        emit(rig.backend, {
          type: 'message_update',
          role: 'assistant',
          partial: { role: 'assistant', content, usage, stopReason: 'stop', timestamp: 1 } as unknown as AgentMessage,
        });
        rig.pump();
      };
      /** 屏面任务行活头段（累计字节——未重写的帧沿用上次写出） */
      const head = (): string => headSegmentOf(taskRowOf(rig.io.bytes));
      /** 逐帧活头序列（相邻同文去重——数屏面翻转次数；shimmer 帧同文不重复计入） */
      const transitions = (): string[] => {
        const seq: string[] = [];
        for (const frame of rig.io.frames) {
          const row = taskRowOf(frame);
          if (row !== '') seq.push(headSegmentOf(row));
        }
        return seq.filter((h, i) => i === 0 || h !== seq[i - 1]);
      };
      return { ...rig, think, snapshot, head, transitions };
    };

    it('【修前红】领沿 + 驻留窗：首个合法粗体活头当帧上屏；窗内第二个合法活头不入屏；领沿后 299 ms 的 tick 不换头、300 ms 的 tick 冲出且全程只换一次', () => {
      const rig = headRig();
      rig.think('**甲标题**'); // t=1 领沿——窗 [1, 301)
      expect(rig.head()).toBe('甲标题');
      rig.think('**甲标题**\n**乙标题**'); // t=2——窗内第二头入暂存
      expect(rig.head()).toBe('甲标题'); // 修前红：逐 delta setThinkingHeader 当帧即换头
      // 领沿后 298 ms：其间 tick 定时器（32/64/…/288）逐拍推进——头不变
      rig.clock.advance(296); // → t=299
      expect(rig.head()).toBe('甲标题');
      rig.backend.tick();
      rig.pump(); // → t=300
      expect(rig.head()).toBe('甲标题');
      rig.backend.tick(); // t=300——领沿后 299 ms：未到期不冲出
      expect(rig.head()).toBe('甲标题');
      rig.pump(); // → t=301（领沿后 300 ms——窗满）
      rig.backend.tick(); // 冲出——onChange 触帧（写入尚未落帧）
      expect(rig.head()).toBe('甲标题');
      rig.pump();
      expect(rig.head()).toBe('乙标题');
      // 其后三个 tick 周期零再翻转；全程屏面翻转恰一次（思考中 → 甲 → 乙）
      rig.clock.advance(96);
      expect(rig.head()).toBe('乙标题');
      expect(rig.transitions()).toEqual(['思考中', '甲标题', '乙标题']); // 起跑帧即思考中（agent_start 与 message_start 同帧合并）
      rig.backend.stop();
    });

    it('【修前红】纯散文流 N 个 delta：任务行恒「思考中」、活头不随文增长（屏面零翻转）', () => {
      const rig = headRig();
      const sentence = '先看配置文件然后核对迁移脚本与数据库连接串的取值再检查回滚预案是否齐备最后整理成清单';
      for (let n = 1; n <= sentence.length; n += 3) {
        rig.think(sentence.slice(0, n) + '\n' + '继续核对边界条件。'.repeat(2));
      }
      expect(rig.head()).toBe('思考中');
      expect(rig.transitions()).toEqual(['思考中']); // 起跑帧即思考中——其后零翻转
      rig.backend.stop();
    });

    it('【修前红】同相位双思考块直连（K1 → K2）：换块即刻回「思考中」并领沿新块首个活头；旧块暂存活头永不上屏', () => {
      const rig = headRig();
      const k1 = '**甲标题**';
      const k1Full = k1 + '\n**乙标题**';
      rig.think(k1); // 领沿
      rig.think(k1Full); // 乙入暂存
      rig.snapshot([
        { type: 'thinking', thinking: k1Full },
        { type: 'thinking', thinking: '第二块纯散文' },
      ]);
      expect(rig.head()).toBe('思考中'); // 换块清头即刻回兜底（旧头不残留）
      rig.clock.advance(320); // 旧块暂存到期——tick 冲出位无物可冲
      expect(rig.head()).toBe('思考中');
      rig.snapshot([
        { type: 'thinking', thinking: k1Full },
        { type: 'thinking', thinking: '**丙标题**' },
      ]);
      expect(rig.head()).toBe('丙标题'); // 新块首个合法活头领沿
      expect(rig.transitions()).toEqual(['思考中', '甲标题', '思考中', '丙标题']); // 乙从未上屏
      rig.backend.stop();
    });

    it('【修前红】切正文即清：尾块转 text 后暂存活头作废（窗满不冲出、同槽交错保持隐藏且新槽不承接旧暂存）', () => {
      const rig = headRig();
      rig.think('**甲标题**');
      const k1Full = '**甲标题**\n**乙标题**';
      rig.think(k1Full); // 乙入暂存
      const hiddenFrom = rig.io.frames.length;
      rig.snapshot([
        { type: 'thinking', thinking: k1Full },
        { type: 'text', text: '你好' },
      ]); // 尾块转 text——R80 隐藏单调锁生效（量高 0）
      rig.clock.advance(320);
      expect(taskLineOf(rig.backend).measure(80)).toBe(0); // 任务行隐藏
      const taskRowsWhileHidden = rig.io.frames.slice(hiddenFrom).map((frame) => taskRowOf(frame));
      expect(taskRowsWhileHidden.every((row) => row === '')).toBe(true); // 隐藏期零任务行写出（暂存乙未冲出）
      // 同槽交错重入新思考块（R80 单调锁翻档 L220 ⑦）：任务行保持隐藏量高 0，旧暂存乙不冲出
      rig.snapshot([
        { type: 'thinking', thinking: k1Full },
        { type: 'text', text: '你好' },
        { type: 'thinking', thinking: '重入的纯散文' },
      ]);
      expect(taskLineOf(rig.backend).measure(80)).toBe(0);
      rig.clock.advance(320);
      expect(taskLineOf(rig.backend).measure(80)).toBe(0);
      expect(rig.transitions()).not.toContain('乙标题');
      // 另开新消息槽（纯散文思考）：兜底「思考中」，旧暂存乙亦不跨槽冲出
      emit(rig.backend, { type: 'message_start', role: 'assistant' });
      rig.think('新消息纯散文');
      expect(rig.head()).toBe('思考中');
      rig.clock.advance(320);
      expect(rig.head()).toBe('思考中');
      expect(rig.transitions()).not.toContain('乙标题');
      rig.backend.stop();
    });

    it('终态复位：message_end / agent_end 清暂存——下一 run 同值活头重新领沿（在屏值账同清）', () => {
      const rig = headRig();
      rig.think('**甲标题**');
      const k1Full = '**甲标题**\n**乙标题**';
      rig.think(k1Full); // 乙入暂存
      emit(rig.backend, {
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'thinking', thinking: k1Full }],
          usage,
          stopReason: 'stop',
          timestamp: 1,
        } as unknown as AgentMessage,
      });
      const idleFrom = rig.io.frames.length;
      emit(rig.backend, { type: 'agent_end', status: 'completed' });
      rig.pump();
      rig.clock.advance(320);
      expect(taskLineOf(rig.backend).measure(80)).toBe(0); // 闲态零高度缺席
      const idleRows = rig.io.frames.slice(idleFrom).map((frame) => taskRowOf(frame));
      expect(idleRows.every((row) => row === '')).toBe(true); // 暂存乙未冲出（闲态零任务行写出）
      // 新 run：同值「甲标题」须重新领沿上屏（复位若不清在屏值账——同值 offer 等值短路永不上屏）
      emit(rig.backend, { type: 'agent_start' });
      emit(rig.backend, { type: 'message_start', role: 'assistant' });
      rig.pump();
      rig.think('**甲标题**');
      expect(rig.head()).toBe('甲标题');
      rig.backend.stop();
    });

    it('守恒闸：压缩记录在场期（态⑤）活头零任务行写入——领沿与窗满冲出皆拦下', () => {
      const rig = headRig();
      const startedAt = rig.clock.now() - 8_000;
      rig.backend.onEnvelope(
        { sessionId: 's1', event: { type: 'compaction_progress', stage: 'planning', startedAt } },
        true,
      );
      rig.pump();
      expect(taskLineOf(rig.backend).taskState).toBe('compacting');
      rig.io.frames.length = 0;
      rig.think('**甲标题**');
      rig.think('**甲标题**\n**乙标题**');
      rig.clock.advance(320); // 窗满——tick 冲出位
      rig.pump();
      expect(rig.head()).toContain('正在压缩上下文');
      expect(rig.transitions().join('|')).not.toContain('标题'); // 领沿与窗满冲出皆拦下
      rig.backend.stop();
    });
  });

  describe('轨道 A 折叠思考标签覆盖采样（流式节拍律批①——07 篇 L220 ①；义务 #1 / #2 / #3）', () => {
    /** 标签正则（折叠标签行三形——起手缺席 `思考中…` / 流式 `思考中 · x` / 定稿 `思考 · Ns · x`；`[^•›\r\n]` 防跨行误配） */
    const LABEL_RE =
      /思考中…（ctrl\+x t (?:展开|收起)）|思考中 · [^•›\r\n]{0,160}?（ctrl\+x t (?:展开|收起)）|思考 · \d+s · [^•›\r\n]{0,160}?（ctrl\+x t (?:展开|收起)）/g;
    /** 帧序标签文本（相邻去重——标签行每次写出计入；帧序即屏面标签的时序） */
    const labelSeq = (frames: readonly string[], from = 0): string[] => {
      const seq: string[] = [];
      for (const frame of frames.slice(from)) {
        for (const m of stripAnsi(frame).matchAll(LABEL_RE)) {
          if (seq.at(-1) !== m[0]) seq.push(m[0]);
        }
      }
      return seq;
    };
    /** 标签专项装置：起跑至 assistant message_start，逐条思考 update 落帧 */
    const labelRig = () => {
      const rig = makeInteractive({}, 40);
      emit(rig.backend, { type: 'agent_start' });
      emit(rig.backend, { type: 'message_start', role: 'assistant' });
      rig.pump();
      const think = (thinking: string): void => {
        emit(rig.backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([thinking], []) });
        rig.pump();
      };
      const settle = (thinking: string, text: string): void => {
        emit(rig.backend, {
          type: 'message_update',
          role: 'assistant',
          partial: mixedSnapshot([thinking], [text]),
        });
        rig.pump();
      };
      return { ...rig, think, settle };
    };

    it('【修前红】折叠标签驻留窗：首个非空预览领沿上屏；窗内增长不入屏；窗满由 tick 冲出（推转录区帧、不触固定区）且标签行宽不回缩', () => {
      const rig = labelRig(); // 起跑后 t=1
      rig.think('**分'); // t=1 领沿——标签窗与计数窗同起 [1, 301)
      expect(labelSeq(rig.io.frames)).toEqual(['思考中 · 分（ctrl+x t 展开）']);
      // 窗内：标签候选等值（首行不变）而计数在涨——320 拍计数冲出并重起窗 [320, 620)；标签窗到期无暂存即关
      rig.think('**分\n正文继续');
      rig.think('**分\n正文继续增长');
      expect(labelSeq(rig.io.frames)).toEqual(['思考中 · 分（ctrl+x t 展开）']);
      rig.clock.advance(317); // → t=321
      // 第二窗：标签窗 [399, 699) 晚于计数窗 [320, 620)——标签冲出拍计数窗未满，固定区触帧可归因
      rig.clock.advance(78); // → t=399
      rig.think('**分析'); // t=399 领沿——标签窗 [399, 699)
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析（ctrl+x t 展开）');
      rig.think('**分析中**'); // t=400 入暂存（覆盖）
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析（ctrl+x t 展开）'); // 修前红：逐 delta 右推
      rig.clock.advance(240); // → t=641（tick 640：计数窗到期冲出并重起 [640, 940)；标签窗未满）
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析（ctrl+x t 展开）');
      rig.clock.advance(57); // → t=698（窗满前 1 ms——tick 672 已过）
      rig.backend.tick(); // t=698——领沿后 299 ms：未到期不冲出
      rig.clock.advance(1); // → t=699（窗满；探针只计本拍——冲出拍的固定区触帧可归因）
      const spy = spyDriver(rig.backend);
      const inner = rig.backend as unknown as { touchFixed: () => void };
      let touches = 0;
      const origTouch = inner.touchFixed.bind(rig.backend);
      inner.touchFixed = (): void => {
        touches += 1;
        origTouch();
      };
      rig.backend.tick(); // 冲出——enqueuePresent + requestRender
      expect(spy.presents()).toBe(0); // 写回尚未落帧
      expect(touches).toBe(1); // 仅任务行 shimmer 自身的 onChange（taskLine.tick）——标签冲出路径零 touchFixed
      rig.pump();
      expect(spy.presents()).toBe(1); // 恰一次转录区推帧
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析中（ctrl+x t 展开）');
      // 标签行宽单调不回缩
      const widths = labelSeq(rig.io.frames).map((label) => stringWidth(label));
      expect([...widths].sort((a, b) => a - b)).toEqual(widths);
      rig.backend.stop();
    });

    it('【修前红】解耦：窗内其他重绘（思考展开 / 折叠往返——thinking.toggle ×2 权威重画）读到的标签仍是窗内采样值；窗满冲出追平', () => {
      const rig = labelRig();
      const first = '**分析中**先看第一步';
      const grown = '**分析中**先看第一步再核对配置文件与迁移脚本';
      rig.think(first); // 领沿
      rig.think(grown); // 入暂存
      // 展开再折叠（缺省 leader 和弦 ctrl+x t）：两次权威重画均读采样位——不读 slot.thinking 最新原文
      rig.io.emitInput('\x18');
      rig.io.emitInput('t');
      rig.pump();
      rig.io.emitInput('\x18');
      rig.io.emitInput('t');
      rig.pump();
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析中先看第一步（ctrl+x t 展开）'); // 修前红：读到最新原文
      rig.clock.advance(300);
      rig.backend.tick(); // 窗满冲出——追平最新
      rig.pump();
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析中先看第一步再核对配置文件与迁移脚本（ctrl+x t 展开）');
      rig.backend.stop();
    });

    it('【修前红·缺冲出即红】短思考 < 驻留窗即切正文：settled 翻真当帧标签即终值（先冲出再允许冻结 / 定稿）；其后无陈旧标签', () => {
      const rig = labelRig();
      const full = '**分析中**补完标题';
      rig.think('**分析中**'); // t=1 领沿
      rig.think(full); // t=2 入暂存（窗未满）
      rig.settle(full, '答'); // t=3 settled 翻真——强制冲出最新标签
      const labels = labelSeq(rig.io.frames);
      expect(labels.at(-1)).toBe('思考 · 0s · 分析中补完标题（ctrl+x t 展开）');
      rig.clock.advance(320); // 原窗满——暂存已清，零冲出
      expect(labelSeq(rig.io.frames).at(-1)).toBe(labels.at(-1));
      emit(rig.backend, {
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: full },
            { type: 'text', text: '答' },
          ],
          usage,
          stopReason: 'stop',
          timestamp: 1,
        } as unknown as AgentMessage,
      });
      rig.pump();
      expect(labelSeq(rig.io.frames).at(-1)).toContain('分析中补完标题'); // 定稿块标签自全文现算
      rig.backend.stop();
    });

    it('首行超预算后继续增长：候选等值零变更——标签零变文、窗满冲出零推帧', () => {
      const rig = labelRig();
      const first = '首行足够长以至于超出标签预算需要截断处理的思考标题内容继续延伸继续延伸';
      rig.think(first); // 领沿（首行占满预算）
      const stable = labelSeq(rig.io.frames).at(-1)!;
      expect(stable.endsWith('…（ctrl+x t 展开）')).toBe(true); // 截尾形在场
      const from = rig.io.frames.length;
      const spy = spyDriver(rig.backend);
      for (let n = 1; n <= 6; n++) rig.think(`${first}续${n}\n第二行正文${n}`);
      rig.clock.advance(640); // 跨两个窗——tick 冲出位候选等值
      expect(labelSeq(rig.io.frames, from).every((label) => label === stable)).toBe(true); // 标签零变文
      expect(spy.presents()).toBe(6); // 仅 delta 的转录区重写——窗满冲出零新增
      rig.backend.stop();
    });

    it('直通模式（同步直出夹具）：每帧标签 = 现算值（零缓存零延迟）', () => {
      const { io, backend } = makeBackend({}, 40);
      emit(backend, { type: 'agent_start' });
      emit(backend, { type: 'message_start', role: 'assistant' });
      emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['**分'], []) });
      expect(labelSeq(io.frames).at(-1)).toBe('思考中 · 分（ctrl+x t 展开）');
      emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['**分析中**'], []) });
      expect(labelSeq(io.frames).at(-1)).toBe('思考中 · 分析中（ctrl+x t 展开）'); // 当帧即最新
    });

    it('【修前红】起手帧（* → ** 剥空预览缺席）不吞首条非空预览：**分 当帧即刻领沿并起 300 ms 窗（义务 #3 / 自决 B.2）', () => {
      const rig = labelRig(); // 起跑后 t=1
      rig.think('*'); // 起手帧——剥后空串，渲染缺席形「思考中…」
      rig.think('**'); // 仍为缺席形
      expect(labelSeq(rig.io.frames)).toEqual(['思考中…（ctrl+x t 展开）']);
      // 紧随 2 ms 后首条非空预览到达——不得被起手空值窗吞掉，须当帧即刻领沿
      rig.think('**分');
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分（ctrl+x t 展开）');
      // 领沿后起 300 ms 窗——窗内新预览入暂存、窗满由 tick 冲出
      rig.think('**分析中**');
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分（ctrl+x t 展开）');
      rig.clock.advance(300);
      rig.backend.tick();
      rig.pump();
      expect(labelSeq(rig.io.frames).at(-1)).toBe('思考中 · 分析中（ctrl+x t 展开）');
      rig.backend.stop();
    });

    it('【修前红】resize 75ms 防抖窗内（即刻缩宽先于 handleResize）：旧宽暂存预览不被 tick 误按新宽写回', () => {
      const rig = labelRig(); // 初始 80×40
      const longTitle = '这是一条在八十列宽下可以显示大半而在四十列宽下必须更短截断的长思考标题内容';
      rig.think('短'); // t=1 80 列领沿
      rig.think(longTitle); // t=2 80 列长预览入暂存（预算按 80 列截断）
      rig.clock.advance(290); // 距窗满仅剩约 10 ms（防抖窗 75 ms 内必跨窗满）
      // 缩窗 80 → 40：onResize 即刻调用 redrawFixedOnResize（driver.geometry.columns 立刻变为 40），75 ms 后才 handleResize
      rig.io.columns = 40;
      rig.io.emitResize();
      rig.clock.advance(20); // 仍处于 75 ms 防抖窗内，但旧 80 列窗已满并触发 tick
      rig.backend.tick();
      rig.pump();
      // 若旧 80 列暂存文被按 40 列标宽写回，渲染出的标签行宽会越过 40 列；正确行为是防抖窗内清位并按 40 列现算（≤ 40 列）
      const slot = (
        rig.backend as unknown as {
          transcript: {
            readonly blocks: readonly { kind: string; thinkingPreview?: { text: string; columns: number } | null }[];
          };
        }
      ).transcript.blocks.at(-1);
      if (slot?.thinkingPreview != null) {
        expect(stringWidth(`思考中 · ${slot.thinkingPreview.text}（ctrl+x t 展开）`)).toBeLessThanOrEqual(40);
      }
      rig.backend.stop();
    });
  });

  describe('轨道 A 计数显示缓存（流式节拍律批①——07 篇 L220 ①「计数显示缓存」；L279 对端注）', () => {
    const FOOTER = { modelLabel: 'm', cwdLabel: () => 'w' } as const;
    const SUMMARY: UiUsageSummary = {
      turns: 1,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: 0,
      currency: 'USD',
    };
    /**
     * 文本流装置（R80 隐藏期——任务行量高 0、taskLine.tick 零重绘：仅 footer 尾注与仪表槽
     * 承载读数）：settled 基线 400K / 1M 在场；delta = 文本累计快照直注 + 推进 stepMs
     */
    const textRig = (
      rows = 16,
    ): ReturnType<typeof makeInteractive> & {
      delta: (text: string, stepMs?: number) => void;
      countInner: () => { speedDisplayAt: number; speedDisplayCache: { text: string } | null };
    } => {
      const rig = makeInteractive({ footer: FOOTER }, rows);
      emit(rig.backend, { type: 'context_usage', usedTokens: 400_000, maxTokens: 1_000_000 });
      emit(rig.backend, { type: 'agent_start' });
      emit(rig.backend, { type: 'message_start', role: 'assistant' });
      rig.pump();
      const delta = (text: string, stepMs = 2): void => {
        emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(text) });
        rig.clock.advance(stepMs);
      };
      const countInner = () =>
        rig.backend as unknown as {
          speedDisplayAt: number;
          speedDisplayCache: { text: string } | null;
        };
      return { ...rig, delta, countInner };
    };

    it('【修前红】R80 隐藏期：10 个 delta（每 2 ms）窗内零计数触帧；窗满前 1 ms 的 tick 零 setFixedLayout、窗满 tick 恰 1 次且尾注与上下文槽同帧读最新值', () => {
      const rig = textRig();
      rig.delta('字'); // t=1 领沿（本轮 1 · 上下文 400K）——尾块转 text 即隐藏
      expect(
        (rig.backend as unknown as { taskLine: { isStreamTailHidden: boolean } }).taskLine.isStreamTailHidden,
      ).toBe(true);
      const spy = spyDriver(rig.backend);
      for (let n = 2; n <= 11; n++) rig.delta('字'.repeat(n * 1_000)); // 累计快照逐拍 +1000 字（每拍 2 ms）
      expect(spy.setFixed()).toBe(0); // 窗内零计数触帧（修前红：逐 delta 无条件 touchFixed）
      rig.clock.advance(276); // → t=299（领沿后 298 ms；tick 定时器 32…288 已过）
      rig.backend.tick(); // t=299
      rig.clock.advance(1); // → t=300
      rig.backend.tick(); // 领沿后 299 ms——未到期不冲出
      expect(spy.setFixed()).toBe(0); // 零 setFixedLayout（隐藏期零任务行重绘）
      rig.pump(); // → t=301（窗满）
      rig.backend.tick(); // 冲出——touchFixed 一次
      rig.pump();
      expect(spy.setFixed()).toBe(1); // 恰 1 次
      const frame = stripAnsi(rig.io.frames.at(-1)!);
      expect(frame).toContain(`本轮 ${formatTokensCompactFixed(11_000)}`); // 文案 = 最新值
      // 底栏上下文槽随冲出同帧更新（剩余百分比单源 contextRemainingPercent——12K 基线四舍五入）
      expect(frame).toContain(`上下文 411K / 1M · 剩 ${contextRemainingPercent(411_000, 1_000_000)}%`);
      rig.backend.stop();
    });

    it('【缺失效即红】message_end 当帧「本轮 N」即真值（不吞窗）——窗内陈值不残留、其后窗满不冲出陈值', () => {
      const rig = textRig();
      rig.delta('字'); // 领沿——屏面显「本轮   1」
      rig.delta('字'.repeat(9_000)); // 入暂存——屏面仍显「本轮   1」
      expect(stripAnsi(rig.io.bytes)).toContain('本轮   1'); // 屏面（累计）仍显领沿值
      expect(stripAnsi(rig.io.bytes)).not.toContain('9.0K'); // 暂存值未上屏
      const from = rig.io.frames.length;
      emit(rig.backend, { type: 'message_end', message: usageMsg(1_000) }); // 真值收口 output = 50
      rig.pump();
      const after = (): string => stripAnsi(rig.io.frames.slice(from).join(''));
      expect(after()).toContain('本轮  50'); // 当帧即真值
      expect(after()).not.toContain('本轮   1');
      rig.clock.advance(320); // 原窗满——暂存已清，不冲出陈值
      expect(after()).not.toContain('本轮 9.0K');
      rig.backend.stop();
    });

    it('R80 隐藏期速度槽 500 ms 显示节律不被拖慢（事件驱动触帧维持——刷新间隔 ∈ [500, 500 + 拍距]）', () => {
      const rig = textRig();
      rig.delta('字'); // 领沿
      const refreshAt: number[] = [];
      let last = rig.countInner().speedDisplayAt;
      // 3 s 流：每 10 ms 一拍（300 拍——首秒速度缺席，其后速度槽在场）
      for (let i = 0; i < 300; i++) {
        rig.delta('字'.repeat(10_000 + i * 100), 10);
        const inner = rig.countInner();
        if (inner.speedDisplayCache !== null && inner.speedDisplayAt !== last) {
          last = inner.speedDisplayAt;
          refreshAt.push(last);
        }
      }
      expect(refreshAt.length).toBeGreaterThanOrEqual(4); // 3 s 内 ≥ 4 次刷新（夹具自证：速度槽确在场）
      for (let i = 1; i < refreshAt.length; i++) {
        const gap = refreshAt[i]! - refreshAt[i - 1]!;
        expect(gap).toBeGreaterThanOrEqual(500); // 节流窗下界
        expect(gap).toBeLessThanOrEqual(500 + 10 + 1); // 不被计数缓存窗拖慢（至多等下一拍）
      }
      rig.backend.stop();
    });

    it('/usage 面板不吃显示缓存（开屏快照读现算值——窗内 footer 仍显陈值）', () => {
      const rig = textRig(24); // 高终端——余量条形行入首帧
      rig.delta('字'); // 领沿：上下文 400K
      rig.delta('字'.repeat(40_000)); // 入暂存——footer 仍显 400K（陈值），现算已 440K
      expect(stripAnsi(rig.io.bytes)).toContain(
        `上下文 400K / 1M · 剩 ${contextRemainingPercent(400_001, 1_000_000)}%`,
      ); // 屏面仍显领沿值
      expect(stripAnsi(rig.io.bytes)).not.toContain('440K'); // 暂存值未上屏
      const from = rig.io.frames.length;
      expect(rig.backend.openUsage('s1', SUMMARY)).toBe(true);
      rig.pump(); // 副屏首帧随钟落地（注入调度档）
      const panel = stripAnsi(rig.io.frames.slice(from).join(''));
      expect(panel).toContain(`剩 ${contextRemainingPercent(440_001, 1_000_000)}% · 440K / 1M`); // 现算（400K + 40K 估值）——阈值告警同读现算值
      expect(panel).not.toContain('400K / 1M');
      rig.backend.stop();
    });

    it('tick 门控解耦：任务行离场（非忙态）后计数暂存槽仍在途——tick 照常冲出（isBusy 仅门控任务行推帧）', () => {
      const rig = textRig();
      rig.delta('字');
      rig.delta('字'.repeat(9_000)); // 入暂存
      (
        rig.backend as unknown as {
          taskLine: { goIdle(): void };
        }
      ).taskLine.goIdle(); // 人为离场（模拟短收尾窗：任务行已归闲而轨道 A 仍有在途项）
      rig.pump();
      const spy = spyDriver(rig.backend);
      rig.clock.advance(330); // 跨窗满 + 一个 tick 周期
      expect(spy.setFixed()).toBe(1); // 非忙态仍冲出一次
      rig.backend.stop();
    });
    it('【修前红】本轮读数由缺席转在场 = 语义边界：首枚非空读数当帧领沿（不被起跑空值〔估值 0 的 thinking_start 形〕的窗吞 ≤ 300 ms）', () => {
      const rig = textRig();
      // 起跑空值（faux 渠道 thinking_start 形——空内容快照：本轮读数缺席、上下文槽在场领沿）
      const boot = rig.io.frames.length;
      emit(rig.backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([], []) });
      rig.pump();
      expect(rig.io.frames.length).toBe(boot); // 空值 update 零可见变化零写出（上下文槽已在屏、本轮读数缺席）
      const from = rig.io.frames.length;
      rig.delta('字'); // 窗内（2 ms 后）——首枚非空本轮读数
      expect(stripAnsi(rig.io.frames.slice(from).join(''))).toContain('本轮   1'); // 修前红：入暂存、窗满才冲出
      // 其后读数仍走驻留窗（至多每窗一换）
      const steady = rig.io.frames.length;
      rig.delta('字'.repeat(9_000));
      expect(stripAnsi(rig.io.frames.slice(steady).join(''))).not.toContain('9.0K');
      rig.backend.stop();
    });

    it('【修前红】相位切换（思考 → 正文 与 交错 正文 → 思考）窗内立即失效计数显示缓存——当帧读最新值并重起 300 ms 窗（07 篇 L220 ①）', () => {
      const rig = textRig();
      // 思考相位领沿（t=1，起 [1, 301) 窗）：估值 5 → 屏面显「本轮   5」
      emit(rig.backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['思'.repeat(5)], []) });
      rig.clock.advance(2);
      // 窗内继续思考：估值涨到 50，入暂存不刷屏
      emit(rig.backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot(['思'.repeat(50)], []) });
      rig.clock.advance(2);
      expect(stripAnsi(rig.io.bytes)).toContain('本轮   5');
      expect(stripAnsi(rig.io.bytes)).not.toContain('本轮  50');
      // 窗内（距领沿 4 ms < 300 ms）相位切正文（单拍预算 ≤ 10 列慢流直出）：计数显示缓存立即失效，当帧读最新估值（50 + 4 = 54）
      const fromText = rig.io.frames.length;
      emit(rig.backend, {
        type: 'message_update',
        role: 'assistant',
        partial: mixedSnapshot(['思'.repeat(50)], ['文'.repeat(4)]),
      });
      rig.clock.advance(2);
      expect(stripAnsi(rig.io.frames.slice(fromText).join(''))).toContain('本轮  54');
      // 新窗已重起——正文窗内后续增长入暂存（仍保持短尾确保已放行完、不阻塞后继交错思考）
      const steadyText = rig.io.frames.length;
      emit(rig.backend, {
        type: 'message_update',
        role: 'assistant',
        partial: mixedSnapshot(['思'.repeat(50)], ['文'.repeat(10)]),
      });
      rig.clock.advance(2);
      expect(stripAnsi(rig.io.frames.slice(steadyText).join(''))).not.toContain('本轮  60');
      // 推进 2 拍（68 ms < 300 ms 窗内）放完 12 列正文增量，确保交错切回思考相位时正文无在途阻塞
      rig.clock.advance(68);
      const fromBack = rig.io.frames.length;
      emit(rig.backend, {
        type: 'message_update',
        role: 'assistant',
        partial: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: '思'.repeat(50) },
            { type: 'text', text: '文'.repeat(10) },
            { type: 'thinking', thinking: '再'.repeat(20) },
          ],
          timestamp: 1,
        } as unknown as AgentMessage,
      });
      rig.clock.advance(2);
      expect(stripAnsi(rig.io.frames.slice(fromBack).join(''))).toContain('本轮  80');
      rig.backend.stop();
    });
  });

  it('本轮 N 边跑边涨 + 真值校正（估值器 ⑥c 供数——message_update 差分累计 / message_end onSettled）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('你') });
    expect(stripAnsi(io.bytes)).toContain('本轮   1'); // CJK 1 token/字（首快照全量）
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('你好世界') });
    expect(stripAnsi(io.bytes)).toContain('本轮   4'); // 差分 +3（非重算形）
    io.bytes = '';
    // message_end 真值校正：output = 50 顶替估值（单次收敛）
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    expect(stripAnsi(io.bytes)).toContain('本轮  50');
    io.bytes = '';
    // 下一 turn 起跑：reset 重建基线（agent_start fresh 清账 + message_start 复位）
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('新') });
    expect(stripAnsi(io.bytes)).toContain('本轮   1'); // 前轮账已清——差分从零重计
  });

  it('态③ 重试倒计时：retry_wait_start → 「重试中 第 n/N 次 · Ns 后」+ 活动指示持续推帧', () => {
    const rig = makeInteractive();
    emit(rig.backend, { type: 'agent_start' });
    rig.pump();
    rig.io.bytes = '';
    emit(rig.backend, { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: rig.clock.t + 3_000 });
    rig.pump(); // 注入调度下帧随钟泵出
    expect(stripAnsi(rig.io.bytes)).toContain('重试中 第 2/3 次 · 3s 后'); // 绝对时刻 → 本地钟现算倒计时
    rig.io.bytes = '';
    rig.clock.advance(700); // tick 推进跨 600ms 段界——闪烁翻帧可观测
    expect(stripAnsi(rig.io.bytes)).toContain('◦ 重试中'); // 活动指示不停（退避窗内忙态闸在开）
  });

  it('切焦往返复原态③（重试退避窗）后指示随拍推进（Wave 1b 冷读闸甲-3 修前红：enterRetry 未补忙态起点、复原后冻结在 •）', () => {
    const rig = makeInteractive();
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'agent_end', status: 'failed' });
    emit(rig.backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: rig.clock.t + 10_000 });
    rig.pump();
    // 切焦到另一会话再切回本会话：onRepaint 经 goIdle → enterRetry 复原态③
    rig.backend.onRepaint('sess-other', [], null);
    rig.pump();
    rig.backend.onRepaint(SESSION, [], null);
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('• 重试中 第 1/3 次');
    rig.io.bytes = '';
    rig.clock.advance(700); // 跨 600ms 段界——指示翻 `◦`
    expect(stripAnsi(rig.io.bytes)).toContain('◦ 重试中');
  });

  it('态④ 错误终态驻留不推帧 + 再入清场：exhausted → 红 ✗；下一 agent_start 回态①', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    io.bytes = '';
    backend.tick();
    expect(io.bytes).toBe(''); // 终态不推帧（转轮闸关——闲态 tick 零写出同律）
    io.bytes = '';
    emit(backend, { type: 'agent_start' });
    expect(stripAnsi(io.bytes)).toContain('• 正在对话中'); // ✗ 驻留清场——新 run 回忙态（活动指示回场、忙态起点重钉）
    expect(stripAnsi(io.bytes)).toContain('正在对话中');
    expect(io.bytes).not.toContain('✗ 失败');
  });
});

describe('TuiBackend 任务行耗时暂停（挖掘 31 轮 [8]——审批/应答浮层期不计耗时）', () => {
  it('askApproval 开窗期读数冻结：等待 45s 后仍 2s，落定续走暂停段不回补', async () => {
    // 16 行窗（R41 审批头形 4 行 + 选项 4 行 + 铬件：与 B7 R168 10→12 先例同因，保任务行在场验证冻结读数）
    const { io, backend, clock, pump } = makeInteractive({}, 16);
    emit(backend, { type: 'agent_start' });
    clock.advance(2000); // t=2s：忙态帧携 2s
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 开窗帧落地
    clock.advance(45_000); // 审批等待 45s——暂停窗内帧照落但读数冻结
    expect(stripAnsi(io.bytes)).toContain('(2s · 按 ESC 取消对话)');
    expect(stripAnsi(io.bytes)).not.toContain('(47s');
    io.emitInput('\r'); // 批准（首项 approve）
    pump();
    await expect(p).resolves.toBe('approve');
    io.bytes = '';
    clock.advance(3000); // 落定续走：帧泵按到期时刻渲染、读数从冻结值渐进——
    // 取全部秒读数断区间（>2s 离开冻结值；<46s 即 45s 暂停段不回补）
    const secs1 = [...stripAnsi(io.bytes).matchAll(/\((\d+)s ·/g)].map((m) => Number(m[1]));
    expect(Math.max(...secs1)).toBeGreaterThan(2);
    expect(Math.max(...secs1)).toBeLessThan(46);
  });

  it('abort 收口同律：信号中止窗内冻结，取消后续走', async () => {
    // 16 行窗（R41 审批头形 4 行 + 选项 4 行 + 编辑器 3 + 状态行 1：与 B7 R168 10→12 先例同因，保任务行在场）
    const { io, backend, clock, pump } = makeInteractive({}, 16);
    emit(backend, { type: 'agent_start' });
    clock.advance(1000);
    const ac = new AbortController();
    const p = backend.askApproval(
      's1',
      { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' },
      { signal: ac.signal },
    );
    pump();
    clock.advance(20_000);
    expect(stripAnsi(io.bytes)).toContain('(1s · 按 ESC 取消对话)'); // 冻结 1s
    expect(stripAnsi(io.bytes)).not.toContain('(21s');
    ac.abort();
    await expect(p).resolves.toBe('cancel');
    io.bytes = '';
    clock.advance(2000); // 取消续走：读数离开冻结值 1s、20s 暂停段不回补
    const secs2 = [...stripAnsi(io.bytes).matchAll(/\((\d+)s ·/g)].map((m) => Number(m[1]));
    expect(Math.max(...secs2)).toBeGreaterThan(1);
    expect(Math.max(...secs2)).toBeLessThan(20);
  });

  it('input 应答车同族：自由文本应答窗冻结（射界③——阻塞四件全收）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' });
    clock.advance(1000);
    const p = backend.input('补充一点', { placeholder: '补充说明…' });
    pump();
    clock.advance(30_000);
    expect(stripAnsi(io.bytes)).toContain('(1s · 按 ESC 取消对话)');
    expect(stripAnsi(io.bytes)).not.toContain('(31s');
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
    io.bytes = '';
    clock.advance(2000); // 应答收口续走：读数离开冻结值 1s、30s 暂停段不回补
    const secs3 = [...stripAnsi(io.bytes).matchAll(/\((\d+)s ·/g)].map((m) => Number(m[1]));
    expect(Math.max(...secs3)).toBeGreaterThan(1);
    expect(Math.max(...secs3)).toBeLessThan(30);
  });

  it('run 落于暂停窗内收口：终点折段不抛 + 收尾行用时走 durationMs 真源', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} }); // 有工具——收尾行在场（纯对话轮整行缺席律）
    clock.advance(1000);
    void backend.input('补充一点');
    pump();
    clock.advance(5000); // 窗内 5s 暂停
    io.bytes = '';
    // R29/spec-95 起无文案标签门（已知时长恒显标签）
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 65_000 });
    pump();
    // 收尾行用时走事件载荷 durationMs（Codex 形 1m 5s）——不受暂停账影响（射界②口径分立）
    expect(stripAnsi(io.bytes)).toContain('用时 1m 5s •'); // R99：段间 ` • `
  });
});

describe('TuiBackend 重试续入整 run 口径（界面美化役批 4——B：续入不清 run 级账）', () => {
  it('failed → 退避 → resumed 续入：用量与起点连续累计（修前红：agent_start 无差别清账 → 只显续入段）', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(50) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 1_000;
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: t + 2_000 });
    t += 2_000;
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' }); // 续入（retryContinuation 消费——run 级账不清）
    emit(backend, { type: 'message_end', message: usageMsg(100) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    t += 3_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 150'); // 整 run 口径：50 + 100（修前红 = 100）
    expect(io.bytes).not.toContain('tok/s'); // 速度段退役（V-4 注⑪⑦——起点重置语义归 speedView 观测面锁）
  });
});

describe('TuiBackend ESC 让路三分支（界面美化役批 2——escape 扩入中断键集）', () => {
  it('忙态 escape → 打断（含退避窗内）；闲态 escape → 丢弃；ctrl+c 浮层在场 = 模态先消费（R26 ③：confirm 面板保守值收场 + 发中断——非「恒打断不收浮层」）', async () => {
    const busy = makeInteractive();
    emit(busy.backend, { type: 'agent_start' });
    busy.io.emitInput('\x1b');
    escapePump(busy.clock);
    expect(busy.calls.interrupted).toEqual(['s1']); // 忙态 escape 打断（lone-ESC 判定窗收束）

    const backoff = makeInteractive();
    emit(backoff.backend, { type: 'agent_start' });
    emit(backoff.backend, { type: 'agent_end', status: 'failed' });
    emit(backoff.backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: backoff.clock.t + 60_000 });
    backoff.io.emitInput('\x1b');
    escapePump(backoff.clock);
    expect(backoff.calls.interrupted).toEqual(['s1']); // 退避窗内可取消（态③ 忙态闸在开）

    const idle = makeInteractive();
    idle.io.emitInput('\x1b');
    escapePump(idle.clock);
    expect(idle.calls.interrupted).toEqual([]); // 闲态丢弃（不误发中断）

    const overlay = makeInteractive();
    const settle = overlay.backend.confirm('做吗？');
    overlay.pump();
    overlay.io.emitInput('\x03'); // ctrl+c——R26 ③ 视图栈顶模态先消费（escape 让路律只辖 escape）
    expect(overlay.calls.interrupted).toEqual(['s1']); // 问题卡语义：取消后发中断
    await expect(settle).resolves.toBe(false); // 模态消费即结算在身 ask（保守值收场——04 §9 禁区不破；非「中断不收浮层」）
  });

  it('浮层在场 escape → 归浮层收屏（让路非打断）', async () => {
    const rig = makeInteractive();
    const settle = rig.backend.confirm('做吗？');
    rig.pump();
    rig.io.emitInput('\x1b');
    escapePump(rig.clock);
    expect(await settle).toBe(false); // esc → false（浮层收屏消费键）
    expect(rig.calls.interrupted).toEqual([]); // 让路：中断柄零触发
  });
});

describe('TuiBackend turn 收尾行（界面美化役批 5 件 9 + V-0 注⑥ → R29/spec-95 Codex 形翻档）', () => {
  /** 时刻形本地钟自证（与 formatClockHM 同源 getHours/getMinutes——测试期望随时区自洽） */
  const hm = (t: number): string => {
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  /** 12 小时制期望形（h:MM AM/PM——与 contracts formatCompletedClock 同算式，随时区自洽） */
  const h12 = (t: number): string => {
    const d = new Date(t);
    return `${((d.getHours() + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
  };

  it('completed 有工具 → 「  用时 1m 2s • HH:MM • 工具 1 次」（2 列缩进 dim 文本行：时刻段加回 / 秒不补零 / ── 壳退役 / R99 段间 •）；durationMs 优先于本地观察账', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'message_end', message: { role: 'user', content: '跑', timestamp: 1 } }); // 种子（channel 缺席）
    emit(backend, { type: 'agent_start' }); // 暂存位晋升（种子账维持——取消形时刻源）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    t += 90_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 62_000 }); // 驱动结算账 62s ≠ 本地 90s
    // 修前红：旧形「── 用时 1m 02s · 工具 1 次 ──」（无时刻段、秒补零、全宽壳）
    expect(stripAnsi(io.bytes)).toContain(`  用时 1m 2s • ${hm(90_000)} • 工具 1 次`);
    expect(stripAnsi(io.bytes)).not.toContain('──');
    expect(io.bytes).toContain(`${buildSgr({ dim: true })}  用时 1m 2s`); // 整行 dim（缩进同游程——SGR 直拼）
    expect(stripAnsi(io.bytes)).not.toContain('1m 30s'); // 本地观察账让位（A-3 唯一真源）
  });

  it('时长四档（Codex Worked for 形）：<1s / Ns / Nm Ns / Nh Nm Ns（修前红：旧形 0s / 1m 02s / 1h 00m 05s 补零）', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 400 });
    expect(stripAnsi(io.bytes)).toContain('用时 <1s •');
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 7_000 });
    expect(stripAnsi(io.bytes)).toContain('用时 7s •');
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't3', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 3_605_000 });
    expect(stripAnsi(io.bytes)).toContain('用时 1h 0m 5s •');
  });

  it('时刻段时制随系统钟设置：hourCycle h12 → h:MM AM/PM（缺省 h23 HH:MM——上一用例）；时刻 = run 终点本地钟', () => {
    let t = new Date(2026, 11, 2, 14, 32).getTime(); // 本地 14:32
    const { io, backend } = makeBackend({ now: () => t, hourCycle: 'h12' });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 62_000 });
    expect(stripAnsi(io.bytes)).toContain(`用时 1m 2s • ${h12(t)} • 工具 1 次`); // 2:32 PM
  });

  it('weakRule 在场不再染收尾行（V-3 注⑨② 弱线双档随 R29/spec-95 退役）——恒 DIM', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t, colorEnv: { COLORTERM: 'truecolor' } });
    backend.setThemeChoice('weak-test', { text: { r: 230, g: 237, b: 243 }, userMessageBg: { r: 16, g: 16, b: 16 } });
    io.emitInput('\x1b]11;rgb:0d11/1117/1723\x07'); // 探测应答 GitHub dark bg #0d1117
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    t += 30_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 90_000 });
    // 修前红：旧形整行 fg #383d43（weakRule 混合现算）
    expect(io.bytes).toContain(`${buildSgr({ dim: true })}  用时 1m 30s`);
    expect(io.bytes).not.toContain(buildSgr({ fg: colorRgb('#383d43') }));
  });

  it('文案标签门退役：≤60s 恒显时长标签（修前红：旧形 ≤60s 纯线全宽 ─ 零文案）；全宽补齐形退役', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    t += 59_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 59_000 });
    expect(stripAnsi(io.bytes)).toContain(`用时 59s • ${hm(59_000)} • 工具 1 次`);
    expect(io.bytes).not.toContain('─'.repeat(COLS)); // 纯线全宽形退役
    // >60s 同形（无门——恒显）
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'read', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 62_000 });
    expect(stripAnsi(io.bytes)).toContain(`  用时 1m 2s • ${hm(59_000)} • 工具 1 次`);
    expect(stripAnsi(io.bytes)).not.toContain('──');
  });

  it('重试段随行：retry_wait_start 计数 + 续入不清（整 run 口径）→ 「工具 2 次 • 重试 1」', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: t + 60_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' }); // 续入（retryContinuation 消费——run 级账不清）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'read', arguments: {} });
    t += 45_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 120_000 });
    expect(io.bytes).toContain('工具 2 次'); // 修前红：续入后工具计数被清为 1（若误走 resetUsage）
    expect(io.bytes).toContain('重试 1'); // 修前红：旧形无重试段
    expect(io.bytes).not.toContain('重试 0');
  });

  it('段缺席形：工具零省「工具」段（重试独场）→ 「用时 … • HH:MM • 重试 1」', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: t + 60_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' }); // 续入——纯对话腿收尾
    t += 30_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 75_000 });
    expect(stripAnsi(io.bytes)).toContain(`用时 1m 15s • ${hm(30_000)} • 重试 1`); // 重试独场（四律维持）
    expect(stripAnsi(io.bytes)).not.toContain('工具'); // 工具段缺席（零计数省段）
  });

  it('双零整行缺席（纯对话轮——工具 ∧ 重试双零判据）；新 run 起重试计数清零', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: t + 60_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' }); // 续入跑完
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 30_000 });
    io.bytes = '';
    emit(backend, { type: 'agent_start' }); // 全新 run（resetUsage——重试账清零）
    t += 120_000;
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 120_000 });
    expect(io.bytes).not.toContain('用时'); // 双零整行缺席（不设时长门——120s 也不落；四律维持）
    expect(io.bytes).not.toContain('重试'); // 修前红若残账：上一 run 的重试计数泄入新 run
  });

  it('aborted → 「⏹ 对话已取消——HH:MM」恒落维持（取消回执非记账行；种子时刻源优先、恒 24 小时制）', () => {
    let t = new Date(2026, 11, 2, 14, 32).getTime();
    const { io, backend } = makeBackend({ now: () => t, hourCycle: 'h12' }); // 时制不辖取消形
    emit(backend, { type: 'message_end', message: { role: 'user', content: '跑', timestamp: 5_000_000 } });
    emit(backend, { type: 'agent_start' });
    t += 45_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(io.bytes).toContain(`⏹ 对话已取消——${hm(5_000_000)}`); // 种子时刻（非终态时刻）、24 小时制
  });

  it('failed 终态无收尾行（错误块本体呈现——四律维持）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '炸了' });
    emit(backend, { type: 'retry_wait_end', outcome: 'exhausted' });
    expect(stripAnsi(io.bytes)).not.toContain('用时');
    expect(stripAnsi(io.bytes)).toContain('✗ 失败');
  });

  it('瞬时行语义：repaint 不重建（收尾行不在投影——切焦重画零复现）', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    t += 90_000;
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 90_000 });
    expect(io.bytes).toContain('用时 1m 30s');
    io.bytes = '';
    backend.onRepaint(SESSION, [], null); // 全量重画（投影空——瞬时行不在投影面）
    expect(io.bytes).not.toContain('用时'); // 不重建（重放不可见同律）
  });

  it('中途附着（无 agent_start）：计数段逐段尾注「（自本次接入起算）」——部分观察不冒充整 run 口径；耗时与时刻段恒不加注', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    // 中途附着形：本屏未亲见 run 开头（无 fresh agent_start——runStartedAt
    // null 观察窗，repaint/切焦到在飞会话的本屏观察账）；webui frames 对端
    // 同场景同词面（跨通道同律——词面与判据单源对齐）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: t + 60_000 });
    t += 45_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 95_000 });
    expect(stripAnsi(io.bytes)).toContain(
      `用时 1m 35s • ${hm(45_000)} • 工具 1 次（自本次接入起算） • 重试 1（自本次接入起算）`,
    );
    expect(io.bytes).not.toContain('工具 1 次 •'); // 无注整段词面缺席（修前红锚位）
  });

  it('中途附着+retry 续入仍加注：续入不重开观察窗（runStartedAt 维持 null）——判据由首支独立保证；旗位跨续入存活系防御冗余的回归锁', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: t + 60_000 });
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' }); // 续入（run 级账不清——runStartedAt 维持 null 观察窗，旗同律存活）
    t += 45_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 95_000 });
    // 加注真源 = runStartedAt === null 判据支（TUI 续入不重开观察窗——webui
    // frames 侧异构）；runCountsPartial 旗位在 TUI 结构性冗余（见字段诚实化
    // 注），本测兼作旗位跨续入存活的回归锁（若清位逻辑误扩到续入支，此锁红）
    expect(io.bytes).toContain('工具 1 次（自本次接入起算）');
    expect(io.bytes).toContain('重试 1（自本次接入起算）');
  });

  it('整 run 形（agent_start 亲见）零加注；fresh agent_start 清旗——中途附着旗不泄入后继完整 run', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    // 中途附着窗置旗（上一 run 收尾行带注）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 10_000 });
    io.bytes = '';
    emit(backend, { type: 'agent_start' }); // 全新 run（resetUsage——旗随计数连清）
    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'read', arguments: {} });
    t += 30_000;
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 90_000 });
    expect(stripAnsi(io.bytes)).toContain(`  用时 1m 30s • ${hm(30_000)} • 工具 1 次`); // 完整观察整 run 口径
    expect(io.bytes).not.toContain('自本次接入起算'); // 旗若不清即泄入（回归锁锚位）
  });
});

describe('TuiBackend 后台任务段 + /jobs 副屏（界面美化役批6——UX 批6 A/B/C 件）', () => {
  /** 运行中任务条目夹具（起跑 0 + 定值钟 65_000 → 时长 '1m 05s'——行文本确定性） */
  function job(id: string): JobEntry {
    return { id, name: `任务 ${id}`, kind: 'subagent', owner: SESSION, status: 'running', startedAt: 0 };
  }
  /** jobs 注入形（running/list 双闭包——推送锚与开屏快照同源） */
  const jobsOf = (entries: () => JobEntry[]) => ({ running: entries, list: entries });

  it('jobs 注入：固定区段二.5 呈 running 行（帧首拉取——零交互首画在场）', () => {
    const { io } = makeBackend({
      sessionId: SESSION,
      now: () => 65_000,
      jobs: jobsOf(() => [job('job-1'), job('job-2')]),
    });
    expect(io.bytes).toContain('◆ 任务 job-1 · 1m 05s');
    expect(io.bytes).toContain('◆ 任务 job-2 · 1m 05s');
  });

  it('注入缺席：固定区零任务行 + openJobs 如实 false（段缺席 = 命令面缺席）', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, now: () => 65_000 });
    expect(io.bytes).not.toContain('任务 job');
    expect(backend.openJobs()).toBe(false);
    expect(backend.lifecycle).toBe('running');
  });

  it('帽 5 + 溢出行指路 /jobs（24 行屏不挤压形——帽外行不虚报）', () => {
    const io = new MemoryTerminalIO(COLS, 24);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      now: () => 65_000,
      jobs: jobsOf(() => Array.from({ length: 7 }, (_, i) => job(`job-${i + 1}`))),
    });
    backend.start();
    expect(io.bytes).toContain('任务 job-5'); // 帽内末行在场
    expect(io.bytes).not.toContain('任务 job-6'); // 帽外不进段（全量史在 /jobs）
    expect(io.bytes).toContain('+ 2 更多 · /jobs 查看');
  });

  it('极小终端（3 行屏）整段隐：先缩后隐梯末位（todo/tool 同档牺牲序——V-0 注③ 框退役后隐位上移：5 行屏已养得起低段 1 行）', () => {
    const io = new MemoryTerminalIO(COLS, 3);
    const backend = new TuiBackend(io, { sessionId: SESSION, now: () => 65_000, jobs: jobsOf(() => [job('job-1')]) });
    backend.start();
    expect(io.bytes).toContain('›'); // 编辑器下限保底在场（composer 单行——'┌' 框锚随框退役）
    expect(io.bytes).not.toContain('任务 job-1'); // 低段让位——零高度不虚报
  });

  it('refreshJobs 推送锚：settle 即时收敛（闲态零帧源的即时路——job_settled 装配订阅位）', () => {
    const running: JobEntry[] = [job('job-1')];
    const { io, backend } = makeBackend({ sessionId: SESSION, now: () => 65_000, jobs: jobsOf(() => running) });
    running.push(job('job-2')); // 模拟新任务起跑（下次拉取才可见的增量）
    io.bytes = '';
    backend.refreshJobs();
    expect(io.bytes).toContain('任务 job-2');
  });

  it('alt+↓ 首按激活光标（› 记入帧）；空段不劫键（编辑器既有键零扰动）', () => {
    const rig = makeInteractive({ now: () => 65_000, jobs: jobsOf(() => [job('job-1'), job('job-2')]) }, 24);
    rig.io.emitInput('\x1b[1;3B'); // alt+↓（CSI 修饰参 3 = 1+alt）
    rig.pump();
    expect(rig.io.bytes).toContain('›'); // 光标期在选行 › 记
    // 空段形：jobs 注入但 running 空——alt+↓ 透传不劫（无光标帧）
    const idle = makeInteractive({ now: () => 65_000, jobs: jobsOf(() => []) }, 24);
    idle.io.emitInput('\x1b[1;3B');
    idle.pump();
    expect(idle.io.bytes).not.toContain('›');
  });

  it('enter 光标激活期开 /jobs 副屏定位在选任务（移动语义端到端）；未激活 enter 零劫', () => {
    const { io, backend, pump } = makeInteractive(
      { now: () => 65_000, jobs: jobsOf(() => [job('job-1'), job('job-2')]) },
      24,
    );
    io.emitInput('\r'); // 光标未激活——enter 不劫（不进副屏，提交语义透传编辑器）
    pump();
    expect(backend.lifecycle).toBe('running');
    io.emitInput('\x1b[1;3B'); // 首按激活置 0
    pump();
    io.emitInput('\x1b[1;3B'); // 移动到 job-2
    pump();
    io.bytes = '';
    io.emitInput('\r'); // enter——开屏定位在选任务
    pump();
    expect(backend.lifecycle).toBe('suspended'); // 副屏在场
    expect(io.bytes).toContain('◉ 后台任务 /jobs'); // 副屏头行
    expect(io.bytes).toContain('› 任务 job-2'); // 进屏光标直落该任务（定位面）
  });

  it('escape 收光标即消费（先于打断分诊——退出导航非打断意图）', () => {
    const { io, backend, clock, calls, pump } = makeInteractive(
      { now: () => 65_000, jobs: jobsOf(() => [job('job-1')]) },
      24,
    );
    io.emitInput('\x1b[1;3B');
    pump();
    io.bytes = '';
    io.emitInput('\x1b');
    escapePump(clock); // lone-ESC 判定窗到点——收光标触重画
    expect(calls.interrupted).toEqual([]); // 未落打断分诊（收光标即消费）
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).not.toContain('›'); // 光标离场帧
  });

  // 挖掘 26 轮 [5]：jobs 光标态跨 input-ask 激活存续——应答窗内 enter 被层③.5
  // 劫去开 /jobs 副屏而非提交答案（答案滞框；且退出副屏后光标仍活须先 escape
  // 才能提交）。修法同「?」教学键族先例：应答窗属应答车道（07:218 编辑器作
  // 应答车接管提交首序）——activateInputAsk 清光标 + jobs 劫持分支加 inputAsk 闸。
  it('jobs 光标态不跨 input-ask 应答窗：enter 交答案非开 /jobs（修前红）', async () => {
    const { io, backend, pump } = makeInteractive(
      { now: () => 65_000, jobs: jobsOf(() => [job('job-1'), job('job-2')]) },
      24,
    );
    io.emitInput('\x1b[1;3B'); // alt+↓ 激活 jobs 光标（应答窗开启前）
    pump();
    const p = backend.input('选哪个？'); // 应答窗接管主编辑器
    pump();
    io.bytes = '';
    io.emitInput('答\r'); // 应答 + enter——应答车道提交
    pump();
    expect(backend.lifecycle).toBe('running'); // 修前红：被劫 suspended 开 /jobs
    await expect(p).resolves.toBe('答'); // 答案提交（修前红：滞框永悬）
    // 应答窗内 alt+↓ 不新激活光标（inputAsk 闸——teachingGatesOpen 同款门）
    const p2 = backend.input('第二问？');
    pump();
    io.emitInput('\x1b[1;3B'); // 应答窗内 alt+↓
    pump();
    io.emitInput('又答\r');
    pump();
    expect(backend.lifecycle).toBe('running'); // 修前红：光标激活 → enter 劫持开副屏
    await expect(p2).resolves.toBe('又答');
  });

  // 挖掘 47 轮件 A——alt+↑ 弹回排队末条（收回编辑）：门序五闸 + jobs 光标
  // 裁决（alt+↑ 双语义窗分割——未激活让位弹回、激活归面板上移、alt+↓ 恒劫持）
  it('alt+↑ 弹回排队末条：草稿整替全文投影 + 面板缩容（帧首重拉）+ 成功零通知', () => {
    const previews = ['排队早件', '排队末件 次词'];
    const { io, pump } = makeInteractive(
      { queueFor: () => [...previews], queuePopLast: () => previews.pop() ?? null },
      24,
    );
    io.emitInput('\x1b[1;3A'); // alt+↑（CSI 修饰参 3 = 1+alt）
    pump();
    expect(io.bytes).toContain('排队末件 次词'); // 草稿整替（编辑器内容行——全文投影非预览折叠）
    expect(io.bytes).toContain('已排队 1：排队早件'); // 面板缩容（renderFixed 帧首重拉 queueFor）
    expect(io.bytes).not.toContain('没有可弹回'); // 成功不通知（填充即反馈）
    expect(io.bytes).not.toContain('草稿非空'); // 零保守拒通知
  });

  it('空弹 info 诚实呈报：专用键静默无反应是困惑面（无可弹件终局消费）', () => {
    const { io, pump } = makeInteractive({ queueFor: () => [], queuePopLast: () => null });
    io.emitInput('\x1b[1;3A');
    pump();
    expect(io.bytes).toContain('没有可弹回的排队文本件（空队或仅图片/操控件）');
  });

  it('非空稿弹回无损对齐（R156 终裁 35 ③ 翻档）：现稿先入输入史再替换，↑ 可召回原稿、shift+left 别名同效', () => {
    const previews = ['排队件二', '排队件一'];
    const { io, backend, pump } = makeInteractive({
      queueFor: () => [...previews],
      queuePopLast: () => previews.pop() ?? null,
    });
    io.emitInput('既有草稿');
    pump();
    io.bytes = '';
    io.emitInput('\x1b[1;3A'); // alt+↑
    pump();
    expect(io.bytes).not.toContain('草稿非空——清空后再弹回');
    expect(draftTextOf(backend)).toBe('排队件一'); // 排队末条整替进编辑器
    expect(previews).toEqual(['排队件二']);
    // 撤销单步可回原稿，或清稿后 ↑ 可从输入史召回「既有草稿」
    io.emitInput('\x1b[A'); // 光标在行尾——先清空再 ↑ 召回历史
    io.emitInput('\x03'); // 清稿（把「排队件一」也入史）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1b[A'); // ↑ → 排队件一
    io.emitInput('\x1b[A'); // ↑ → 既有草稿（原稿无损入史可召回）
    pump();
    expect(draftTextOf(backend)).toBe('既有草稿');
    // shift+left（kitty CSI 1;2D）别名同弹回排队件二
    io.emitInput('\x1b[1;2D');
    pump();
    expect(draftTextOf(backend)).toBe('排队件二');
    expect(previews).toEqual([]);
  });

  it('seam 缺席 alt+↑ 零扰动（注入缺席 = 功能关——键落终局无害）', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('\x1b[1;3A');
    pump();
    expect(calls.submitted).toEqual([]); // 不误触提交
    expect(io.bytes).not.toContain('弹回'); // 零通知零反馈
  });

  it('应答窗 alt+↑ 零弹（应答车非编辑——门 1 让位不污染应答稿）', async () => {
    const previews = ['排队件'];
    const { io, backend, pump } = makeInteractive({
      queueFor: () => [...previews],
      queuePopLast: () => previews.pop() ?? null,
    });
    const p = backend.input('问？'); // 应答窗接管主编辑器
    pump();
    io.bytes = '';
    io.emitInput('\x1b[1;3A'); // 应答窗内 alt+↑（inputAsk 闸 → 返 false 落终局）
    pump();
    expect(io.bytes).not.toContain('排队件'); // 弹回未发生（应答稿不被污染）
    expect(previews).toEqual(['排队件']); // 队不受扰
    io.emitInput('答\r'); // 应答车道照常
    pump();
    await expect(p).resolves.toBe('答');
  });

  it('回搜态弹回未发生：搜索态吃尽一切键（alt+↑ = 历史步进非弹回——结构性不可达）', () => {
    const previews = ['排队件'];
    const { io, pump } = makeInteractive({
      queueFor: () => [...previews],
      queuePopLast: () => previews.pop() ?? null,
    });
    io.emitInput('\x12'); // ctrl+r 开搜（搜索态先拦）
    pump();
    expect(io.bytes).toContain('回搜'); // 开搜基线
    io.bytes = '';
    io.emitInput('\x1b[1;3A'); // 搜索态 alt+↑ —— 编辑器吞（历史步进），不达弹回
    pump();
    expect(previews).toEqual(['排队件']); // popWaitingLast 零调（弹回未发生）
    expect(io.bytes).not.toContain('草稿非空'); // 零保守拒（弹回闭包未达）
    expect(io.bytes).not.toContain('没有可弹回'); // 零空弹通知（同上）
  });

  it('jobs 光标裁决：未激活 alt+↑ 让位弹回不激活光标 / 激活时归面板上移不走弹回路 / alt+↓ 首按激活保留（47 轮键位裁决）', () => {
    const previews = ['排队件'];
    const rig = makeInteractive(
      {
        now: () => 65_000,
        jobs: jobsOf(() => [job('job-1'), job('job-2')]),
        queueFor: () => [...previews],
        queuePopLast: () => previews.pop() ?? null,
      },
      24,
    );
    // ① 未激活：alt+↑ 让位弹回（busy 常见窗可用）——不激活光标
    rig.io.emitInput('\x1b[1;3A');
    rig.pump();
    expect(rig.io.bytes).toContain('排队件'); // 弹回发生
    expect(rig.io.bytes).not.toContain('› ◆'); // 光标未激活（让位非激活——首按激活语义只在 alt+↓；编辑器行 '› ' 前缀恒在不作锚）
    // ② 激活时：alt+↑ 归面板上移——不走弹回路（队已弹空+稿非空，走弹回路必现其一通知）
    rig.io.emitInput('\x1b[1;3B'); // alt+↓ 首按激活
    rig.pump();
    expect(rig.io.bytes).toContain('› ◆'); // 激活即见光标（首行——CURSOR_MARK+mark 连缀精确锚）
    rig.io.bytes = '';
    rig.io.emitInput('\x1b[1;3A'); // 光标激活态 alt+↑ = 面板上移（首行 clamp 同位——moveCursor「首行之上无路」）
    rig.pump();
    expect(rig.io.bytes).not.toContain('没有可弹回'); // 未走弹回空弹臂
    expect(rig.io.bytes).not.toContain('草稿非空——清空后再弹回'); // 未走弹回保守拒臂
    // ③ alt+↓ 首按激活保留（既有锁回归验证——本裁决零扰动）
    const rig2 = makeInteractive({ now: () => 65_000, jobs: jobsOf(() => [job('job-a')]) }, 24);
    rig2.io.emitInput('\x1b[1;3B');
    rig2.pump();
    expect(rig2.io.bytes).toContain('› ◆');
  });

  it('副屏 q 返回主屏（生命周期复原——件族退出律）', () => {
    const { io, backend, pump } = makeInteractive({ now: () => 65_000, jobs: jobsOf(() => [job('job-1')]) }, 24);
    expect(backend.openJobs()).toBe(true);
    pump();
    expect(backend.lifecycle).toBe('suspended');
    io.emitInput('q');
    pump();
    expect(backend.lifecycle).toBe('running');
  });
});

describe('TuiBackend 排队常驻面板（2026-10-05 ZCode TUI 对标批 + 2026-10-12 排队逐条清单批——07 §4.1 装配向接线翻档注）', () => {
  it('入列可见：首行「已排队 N：首条预览」+ 次条起逐条 ↳ 行（帽 3 内全列）', () => {
    const { io } = makeBackend({ sessionId: SESSION, queueFor: () => ['修复登录跳转', '补测试'] });
    expect(io.bytes).toContain('已排队 2：修复登录跳转'); // 首行 N=2（次条可见——零折叠尾巴）
    expect(stripAnsi(io.bytes)).not.toContain('修复登录跳转 +'); // 旧单行 +M 折叠形退役
    expect(io.bytes).toContain('↳ 补测试'); // 次条独占一行（dim ↳ 形）
  });

  it('单件形：仅首行无 ↳ 行（N=1 零折叠零折行不虚报）', () => {
    const { io } = makeBackend({ sessionId: SESSION, queueFor: () => ['修复登录跳转'] });
    expect(io.bytes).toContain('已排队 1：修复登录跳转');
    expect(stripAnsi(io.bytes)).not.toContain('修复登录跳转 +'); // 单件零折叠段
    expect(io.bytes).not.toContain('↳'); // 无次条行
  });

  it('超帽折行：N=4 可见 3 条（首 + 两 ↳）+ 尾行「+ 1 条更多」', () => {
    const { io } = makeBackend({
      sessionId: SESSION,
      queueFor: () => ['修复登录跳转', '补测试', '更新文档', '跑全量'],
    });
    expect(io.bytes).toContain('已排队 4：修复登录跳转');
    expect(io.bytes).toContain('↳ 补测试');
    expect(io.bytes).toContain('↳ 更新文档');
    expect(io.bytes).not.toContain('↳ 跑全量'); // 帽外条不可见
    expect(io.bytes).toContain('+ 1 条更多'); // 超帽折叠尾行（M = N-3）
  });

  it('余量不足部分呈现：4 行屏恰 1 行退化旧单行形（折叠尾巴回缀首行）', () => {
    const io = new MemoryTerminalIO(COLS, 4);
    const backend = new TuiBackend(io, {
      sessionId: SESSION,
      queueFor: () => ['修复登录跳转', '补测试', '更新文档'],
    });
    backend.start();
    expect(io.bytes).toContain('›'); // 编辑器下限保底在场
    expect(io.bytes).toContain('已排队 3：修复登录跳转 +2'); // 隐藏数回缀首行（M = N-1）
    expect(io.bytes).not.toContain('↳'); // 无次条行（余量 1 只容首行）
  });

  it('多行不挤编辑器：N=3 清单 3 行与编辑器共存（常规屏恒满高）', () => {
    const { io } = makeBackend({ sessionId: SESSION, queueFor: () => ['修复登录跳转', '补测试', '更新文档'] });
    expect(io.bytes).toContain('已排队 3：修复登录跳转');
    expect(io.bytes).toContain('↳ 补测试');
    expect(io.bytes).toContain('↳ 更新文档');
    expect(io.bytes).toContain('›'); // 编辑器本体仍在场（清单扩行不侵必保段）
  });

  it('消费移除 / 清空退场：帧锚重拉——计数收敛、队列归零即段退场（零高度）', () => {
    const queue: string[] = ['修复登录跳转', '补测试'];
    const { io, backend } = makeBackend({ sessionId: SESSION, queueFor: () => queue });
    expect(io.bytes).toContain('已排队 2：修复登录跳转');
    queue.splice(0, 1); // 消费一件（次条晋升首条——计数收敛）
    io.bytes = '';
    emit(backend, { type: 'agent_start' }); // run 边界帧锚（入列/消费即时刷新路——touchFixed → 帧首重拉）
    expect(io.bytes).toContain('已排队 1：补测试');
    queue.splice(0, 1); // 清空
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).not.toContain('已排队'); // 队列清空即退场
  });

  it('注入缺席：固定区零排队段（旧形锚——既有装配/测试零扰动）', () => {
    const { io } = makeBackend({ sessionId: SESSION });
    expect(io.bytes).not.toContain('已排队');
  });

  it('极小终端（3 行屏）整段隐：先缩后隐梯末位（任务行同形外挂腿——低段让位零高度不虚报）', () => {
    const io = new MemoryTerminalIO(COLS, 3);
    const backend = new TuiBackend(io, { sessionId: SESSION, queueFor: () => ['排队件'] });
    backend.start();
    expect(io.bytes).toContain('›'); // 编辑器下限保底在场
    expect(io.bytes).not.toContain('已排队'); // 低段让位——零高度不虚报
  });
});

describe('TuiBackend /rewind 副屏装配（openRewindPicker——装配 seam 锁）', () => {
  it('装配 seam requestRepaint：预览异步落位经 altHost.requestRepaint 请帧（组合根缝——面板件内锁之外）', async () => {
    const { io, backend } = makeBackend({ sessionId: SESSION });
    // 间谍注入形：B1 起 altHost 迁入驱动（InlineDriver 自持），spy 钉在驱动内
    // altHost.requestRepaint 上——锁的正是 RewindPicker → backend.requestAltRepaint
    // → altHandle.requestRepaint → altHost.requestRepaint 整条装配缝
    const host = (backend as unknown as { driver: { altHost: AltScreenHost } }).driver.altHost;
    const requestRepaint = vi.spyOn(host, 'requestRepaint');
    // 受控 promise：onPreview 落位时机由测试侧掌握（enter 触发后才 resolve）
    let resolvePreview!: (value: UiRewindPreview) => void;
    const opened = backend.openRewindPicker(
      [{ id: 'm-second0001', line: '- m-second… 2026-09-30 12:00:00〔修改前快照〕3 文件 · 回退点 seq=5' }],
      {
        onPreview: () =>
          new Promise<UiRewindPreview>((resolve) => {
            resolvePreview = resolve;
          }),
        onRestore: async () => undefined,
      },
    );
    expect(opened).toBe(true); // 副屏已开（主屏挂起 + 面板首帧）
    io.emitInput('\r'); // list 段 Enter → 进 preview + onPreview 异步加载
    resolvePreview({ restoreCount: 2, deleteCount: 1, untouchedCount: 0 });
    await Promise.resolve();
    await Promise.resolve(); // .then 落位微任务排空
    expect(requestRepaint).toHaveBeenCalled(); // 落位经装配 seam 请帧（笔误态零调用）
  });
});

describe('TuiBackend 持久化史透传（B1——07 §4.1 呈现面件 2 定形注⑦）', () => {
  it('history 注入：seed 播种可 ↑ 召回 + 提交触发 onRecord 镜像（编辑器入册位全链）', () => {
    const records: string[] = [];
    const { io, pump } = makeInteractive({
      history: { seed: ['prev-a', 'prev-b'], onRecord: (text) => records.push(text) },
    });
    // 种子路：空框 ↑ 直入历史回溯（跨进程史召回）
    io.emitInput('\x1b[A'); // ↑
    pump();
    expect(io.bytes).toContain('prev-a');
    // 写路：提交真入册触发镜像（经输入面 → editor.handleSubmit → onHistoryAdd）
    io.emitInput('\x1b[B'); // ↓ 回今态（清框）
    pump();
    io.emitInput('fresh-input\r');
    pump();
    expect(records).toEqual(['fresh-input']);
  });

  it('history 注入去重形：连续同文第二笔不镜像（onSubmit 照发）', () => {
    const records: string[] = [];
    const { io, calls, pump } = makeInteractive({
      history: { seed: [], onRecord: (text) => records.push(text) },
    });
    io.emitInput('dup\r');
    pump();
    io.emitInput('dup\r');
    pump();
    // 提交通道两笔照发（backend 分诊不因去重短路）；镜像只随真入册一笔
    expect(calls.submitted).toEqual([
      ['s1', 'dup'],
      ['s1', 'dup'],
    ]);
    expect(records).toEqual(['dup']);
  });

  it('history 注入缺席 = 旧形零扰动（↑ 无史可翻、提交照旧）', () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('plain\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'plain']]);
    io.bytes = '';
    io.emitInput('\x1b[A'); // ↑ 无史——不进浏览态不炸
    pump();
    expect(calls.submitted).toHaveLength(1);
  });

  it('secretSubmission 透传（61 轮件 C——载密 argv 双闭锁中腿）：谓词真提交 onRecord 不触发、谓词假照旧镜像', () => {
    const records: string[] = [];
    const { io, calls, pump } = makeInteractive({
      history: {
        seed: [],
        onRecord: (text) => records.push(text),
        // 仿宿主装配注入形（真源 isSecretArgvSubmission 在 plugins 域——
        // channels 禁 import plugins，谓词经 options 位进；backend 测试以
        // 同判替身锁透传契约）
        secretSubmission: (text) => text.startsWith('/credentials add'),
      },
    });
    // 载密形：命令提交（dispatchCommand 缺席 → onSubmit 兜底）但双跳全跳
    io.emitInput('/credentials add anthropic sk-plain-leak-9f2a\r');
    pump();
    expect(calls.submitted).toEqual([['s1', '/credentials add anthropic sk-plain-leak-9f2a']]); // 提交通道照发
    expect(records).toEqual([]); // 修前红位：onRecord 镜像收全文
    // 非载密形：照常镜像（零扰动）
    io.emitInput('/credentials list\r');
    pump();
    expect(records).toEqual(['/credentials list']);
  });
});

describe('TuiBackend 外部编辑器（挖掘 31 轮 [9]——ctrl+g 挂起交出形）', () => {
  /** 微任务排干（异步编舞两段 await 后分诊落地——宏任务一轮保全部微任务清空） */
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it('ctrl+g 编舞全链：挂起 + raw 复先验交出 + seed 播种 + edited 整替回屏', async () => {
    const seeds: string[] = [];
    const { io, pump } = makeInteractive({
      externalEditor: async (seed) => {
        seeds.push(seed);
        return { status: 'edited', text: '外编改写稿' };
      },
    });
    io.emitInput('原稿');
    pump();
    io.bytes = '';
    io.emitInput('\x07'); // ctrl+g（C0：0x07 = g-0x60）
    await flush();
    pump();
    // 播种 = 草稿全文（读时点在挂起前——editor.getText 快照）
    expect(seeds).toEqual(['原稿']);
    // 挂起交出形过程态铁证：rawModeHistory 尾二 = [false(交出复先验), true(复起重设)]
    expect(io.rawModeHistory.slice(-2)).toEqual([false, true]);
    // 出屏/进屏模式串对（主屏 inline 形出屏串——kitty 弹栈 + 粘贴关/开，
    // 与 start/stop 对称；suspendMain LEAVE_MAIN / resumeMain ENTER_MAIN 单源）
    expect(io.bytes).toContain('\x1b[<u');
    expect(io.bytes).toContain('\x1b[?2004l');
    expect(io.bytes).toContain('\x1b[?2004h');
    // 整替回屏：新稿在编辑器呈现（setText 单源路——onChange 记账 + 帧落地）
    expect(io.bytes).toContain('外编改写稿');
  });

  it('edited 整替走 setText 单源路：undo 一步回原稿', async () => {
    const { io, pump } = makeInteractive({
      externalEditor: async () => ({ status: 'edited', text: '外编改写稿' }),
    });
    io.emitInput('原稿');
    pump();
    io.emitInput('\x07');
    await flush();
    pump();
    expect(io.bytes).toContain('外编改写稿');
    io.bytes = '';
    io.emitInput('\x1f'); // ctrl+-（0x1f）——undo 册键首形（readline 迁移键族）
    pump();
    // 整替是可撤销编辑（setText 单源路语义）非旁路覆盖——一步回原稿
    expect(io.bytes).toContain('原稿');
    expect(io.bytes).not.toContain('外编改写稿');
  });

  it('input-ask 应答窗不触发（ctrl+g 让位应答车道——执行器零调用）', async () => {
    const seeds: string[] = [];
    const { io, backend, pump } = makeInteractive({
      externalEditor: async (seed) => {
        seeds.push(seed);
        return { status: 'edited', text: '不应到达' };
      },
    });
    const p = backend.input('下方问？');
    pump();
    io.emitInput('\x07'); // 应答期 ctrl+g——门判 inputAsk === null 拦下
    await flush();
    pump();
    expect(seeds).toEqual([]); // 执行器零调用（应答车道不劫稿）
    expect(io.bytes).not.toContain('不应到达');
    io.emitInput('答\r'); // 应答照常收场（ctrl+g 零扰动应答车）
    pump();
    await expect(p).resolves.toBe('答');
  });

  it('missing-editor 三态呈报：白话指路文案在场、草稿原样', async () => {
    const { io, pump } = makeInteractive({
      externalEditor: async () => ({ status: 'missing-editor' }),
    });
    io.emitInput('原稿');
    pump();
    io.bytes = '';
    io.emitInput('\x07');
    await flush();
    pump();
    expect(io.bytes).toContain('未打开外部编辑器'); // 三态分诊白话文案
    expect(io.bytes).toContain('$VISUAL');
    expect(io.bytes).toContain('Ctrl+G'); // 键位册首键单源显示（displayKeyName 规范化）
    expect(io.bytes).toContain('原稿'); // 草稿未被动过
  });

  it('failed 三态呈报：异常消息 + 草稿未改动回执', async () => {
    const { io, pump } = makeInteractive({
      externalEditor: async () => ({ status: 'failed', message: 'spawn boom' }),
    });
    io.emitInput('原稿');
    pump();
    io.bytes = '';
    io.emitInput('\x07');
    await flush();
    pump();
    expect(io.bytes).toContain('外部编辑器异常：spawn boom');
    expect(io.bytes).toContain('草稿未改动——可重试');
    expect(io.bytes).toContain('原稿');
  });

  it('编舞期同键零重入（挂起期输入已卸订 + 在飞位双保险）；收口复位可再触发', async () => {
    let release: (() => void) | null = null;
    const seeds: string[] = [];
    const { io, pump } = makeInteractive({
      externalEditor: (seed) => {
        seeds.push(seed);
        return new Promise((resolve) => {
          release = () => resolve({ status: 'edited' as const, text: '第一轮' });
        });
      },
    });
    io.emitInput('原稿');
    pump();
    io.emitInput('\x07');
    await flush();
    io.emitInput('\x07'); // 编舞在飞（执行器未决）同键再按——零重入
    await flush();
    expect(seeds).toEqual(['原稿']); // 恰一次（挂起期输入卸订 + 在飞位双保险）
    release!();
    await flush();
    pump();
    expect(io.bytes).toContain('第一轮');
    io.bytes = '';
    io.emitInput('\x07'); // 收口复位（finally 闸复位）——可再触发
    await flush();
    expect(seeds).toEqual(['原稿', '第一轮']); // 第二轮播种 = 上轮整替后稿
  });

  it('标记态外编 seed 走展开投影：粘贴原文入种非占位行；原样读回提交不丢原文（挖掘 32 轮修）', async () => {
    const seeds: string[] = [];
    const { io, calls, pump } = makeInteractive({
      externalEditor: async (seed) => {
        seeds.push(seed);
        return { status: 'edited', text: seed }; // 原样读回（用户未改动形——数据面最险位）
      },
    });
    // 25 行粘贴（bracketed paste 注入）→ 标记化：稿面独占占位行、原文入 markers 登记表
    const body = Array.from({ length: 25 }, (_, i) => `行${i + 1}`).join('\n');
    io.emitInput(`\x1b[200~${body}\x1b[201~`);
    pump();
    io.emitInput('\x07'); // ctrl+g
    await flush();
    pump();
    // 修前红位：旧 seed = editor.getText() 不展开——外编只见占位串
    expect(seeds).toEqual([body]);
    // 读回整替（内容已展开为正文，setText 清 marker 登记零损失）→ 提交原文非占位串
    io.emitInput('\r');
    pump();
    expect(calls.submitted[0]?.[1]).toBe(body);
  });
});

describe('TuiBackend 真挂起回 shell（挖掘 41 轮件 III——ctrl+z SIGTSTP / SIGCONT 复起）', () => {
  /** 信号收账桩（MemoryTerminalIO 测试面零真进程纪律——externalEditor 桩同例） */
  class MemorySignals implements ProcessSignalsSeam {
    readonly kills: Array<[number, string]> = [];
    private readonly contListeners: Array<() => void> = [];
    readonly pid = 4242;
    constructor(readonly platform: string = 'darwin') {}
    kill(pid: number, signal: string): void {
      this.kills.push([pid, signal]);
      // 注入桩不阻塞（真进程此刻停在 SIGTSTP）——「挂起态」由测试显式
      // emitCont()（shell fg 恢复）驱动复起路
    }
    on(signal: string, cb: () => void): () => void {
      if (signal !== 'SIGCONT') return () => {};
      this.contListeners.push(cb);
      return () => {
        const i = this.contListeners.indexOf(cb);
        if (i >= 0) this.contListeners.splice(i, 1);
      };
    }
    /** 测试注入：shell fg 恢复信号 */
    emitCont(): void {
      for (const cb of [...this.contListeners]) cb();
    }
  }

  /** 挂起/复起链的 drainInput 闲窗驱动（advance + 双微任务排干——26 轮 drain 锁同法） */
  const settle = async (clock: ReturnType<typeof makeInteractive>['clock']): Promise<void> => {
    for (let elapsed = 0; elapsed < 2000; elapsed += 10) {
      clock.advance(10);
      await Promise.resolve();
      await Promise.resolve();
    }
  };

  it('ctrl+z 挂起编舞：LEAVE_MAIN → DECSTBM 复原写 → 排空 → raw(priorRaw) → kill(SIGTSTP)（ops 交错序 + 修前红锚）', async () => {
    const signals = new MemorySignals();
    const { io, clock } = makeInteractive({ processSignals: signals });
    io.reset();
    io.emitInput('\x1a'); // ctrl+z（C0：0x1a = z-0x60）
    await settle(clock);
    // 修前红锚：改前 routeEvent 四层全不命中——ctrl+z 静默丢、kills 恒空
    expect(signals.kills).toEqual([[signals.pid, 'SIGTSTP']]); // self-pid 自发恰一发
    // ops 交错序：出屏写 → DECSTBM 复原写 → raw 复先验（排空与 pause/resume
    // 不入 ops——write/raw 交错即编排真源）
    expect(io.ops).toEqual(['write', 'write', 'raw:false']);
    // 帧内容：帧0 出屏串 + 帧1 DECSTBM 复原 + 光标落底（stop 终退同款写）
    expect(io.frames[0]).toContain('\x1b[<u'); // LEAVE_MAIN（kitty 弹栈）
    expect(io.frames[1]).toContain('\x1b[r'); // SCROLL_REGION_RESET
    // 挂起稳态流不悬 paused（drain 尾收平——冷读清偿 P3 生产坑锁）
    expect(io.pauseCount).toBe(io.resumeCount);
  });

  it('SIGCONT 复起：raw(true) 先于进屏写（进屏序律）+ 清屏重画 + 输入路回归 + 单次消费', async () => {
    const signals = new MemorySignals();
    const { io, clock } = makeInteractive({ processSignals: signals });
    io.emitInput('\x1a');
    await settle(clock);
    expect(signals.kills).toHaveLength(1); // 挂起态在场
    io.reset(); // 复起段独立收账
    signals.emitCont(); // shell fg 恢复（SIGCONT）
    await settle(clock);
    // 进屏序律（resumeMain 注同源）：raw 先于 ENTER_MAIN 写出——应答不落
    // 内核 ECHO 窗；ops 首位 raw:true、其后的 write 才是进屏串
    expect(io.ops[0]).toBe('raw:true');
    expect(io.ops.indexOf('raw:true')).toBeLessThan(io.ops.indexOf('write'));
    expect(io.bytes).toContain('\x1b[?2004h'); // ENTER_MAIN（粘贴开——进屏族）
    // 全帧重画含清屏（挂起期 shell 输出滚 scrollback、复起绝对重锚）
    expect(io.bytes).toContain('\x1b[2J\x1b[H');
    // 输入路回归：复起后键入进稿（处理器重装证）
    io.emitInput('hi');
    clock.advance(1);
    expect(io.bytes).toContain('hi');
    // 终态放流恰一次（pause/resume 对称 + 复起 resumeMain 放流——不留 paused）
    expect(io.resumeCount).toBe(io.pauseCount + 1);
    // 单次消费：迟到/二次 SIGCONT 零动作（旗守卫——frames 冻结）
    const frames = io.frames.length;
    signals.emitCont();
    clock.advance(1);
    expect(io.frames.length).toBe(frames);
    expect(signals.kills).toHaveLength(1); // 复起不再自发信号
  });

  it('win32 守卫：ctrl+z 零挂起编舞零 kill（SIGTSTP 非 Windows 语义——键消费不生效）', async () => {
    const signals = new MemorySignals('win32');
    const { io, clock } = makeInteractive({ processSignals: signals });
    const rawTail = io.rawModeHistory.length;
    io.reset();
    io.emitInput('\x1a');
    await settle(clock);
    expect(signals.kills).toEqual([]);
    // 挂起编舞特征整体缺席（键触发的常规 UI 帧〔escape 窗/固定区帧〕合法
    // 在场不在此断——只锁出屏/raw 翻转/DECSTBM 三特征）
    expect(io.bytes).not.toContain('\x1b[<u'); // 无 LEAVE_MAIN（kitty 弹栈）
    expect(io.bytes).not.toContain('\x1b[r'); // 无 DECSTBM 复原
    expect(io.rawModeHistory.slice(rawTail)).toEqual([]); // 无 raw 翻转
    // 键透传编辑器形（ctrl+z 非编辑器绑定 → 终局丢弃）——零状态残留
    io.emitInput('x');
    clock.advance(1);
    expect(io.bytes).toContain('x'); // 后续键入照常
  });

  it('挂起态直接 stop 终退：SIGCONT 订阅收柄（双杀险兜底）——fg 恢复信号零路由', async () => {
    const signals = new MemorySignals();
    const { io, backend, clock } = makeInteractive({ processSignals: signals });
    io.emitInput('\x1a');
    await settle(clock);
    expect(signals.kills).toHaveLength(1);
    backend.stop(); // 挂起态终退（shell 下 kill berry 形）——先退订再终退
    io.reset();
    signals.emitCont(); // 迟到 fg 恢复——已退订零路由
    await settle(clock);
    expect(io.ops).toEqual([]); // 复起编舞零触发（已停 backend 不再写屏）
  });
});

describe('TuiBackend 历史回搜守卫（挖掘 31 轮 [3]——七闸接线面）', () => {
  /** 自含 rig（autocompleteRig 系他 describe 块内函数不达——同形自建） */
  function searchRig() {
    const commandCalls: string[] = [];
    const rig = makeInteractive({
      history: { seed: ['hello world', 'hibernate'], onRecord: () => {} },
      autocomplete: {
        // 双源皆记调用（补全请求门的零请求断言真源）
        commands: (query) => {
          commandCalls.push(query);
          return query === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : [];
        },
        commandArguments: () => [],
      },
    });
    return { ...rig, commandCalls };
  }

  it('开搜撤补全弹层：草稿弹层在场 → ctrl+r 开搜即刻收层（锚失效防线）', () => {
    const { io, clock } = searchRig();
    io.emitInput('/he');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——弹层在场
    expect(io.bytes).toContain('帮助');
    io.bytes = '';
    io.emitInput('\x12'); // ctrl+r 开搜（草稿 '/he' 非空——无空稿闸）
    clock.advance(1);
    expect(io.bytes).toContain('回搜'); // 搜索行顶行在场
    expect(io.bytes).not.toContain('帮助'); // 弹层随开搜撤（锚在草稿前缀——预览占据后失效）
  });

  it('escape 收搜还原：onInterrupt 零调用（让路腿——收场非中断）', () => {
    const { io, clock, calls } = searchRig();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('he'); // query（命中预览入稿）
    clock.advance(1);
    expect(io.bytes).toContain('回搜');
    io.bytes = '';
    io.emitInput('\x1b'); // escape——层①让路腿透传编辑器收搜
    escapePump(clock);
    expect(calls.interrupted).toEqual([]); // 零打断（收场非中断意图）
    expect(io.bytes).not.toContain('回搜'); // 搜索行退场
  });

  it('回搜期键入零补全请求：预览/还原翻转非用户编辑（handleEditorChange 门）', () => {
    const { io, clock, commandCalls } = searchRig();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('he'); // 搜索态 text 入 query——预览翻转触发 change
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 推过防抖窗
    expect(commandCalls).toEqual([]); // 零补全请求（change 门挡 request）
    expect(io.bytes).not.toContain('/help'); // 无弹层
    expect(io.bytes).toContain('回搜'); // 搜索态在场旁证
  });

  it('回搜期 `?` 入 query 不开帮助（teachingGatesOpen 第七闸）', () => {
    const { io, clock } = searchRig();
    io.emitInput('\x12'); // ctrl+r 开搜（空稿闲态——七闸前六闸全开）
    clock.advance(1);
    io.emitInput('?'); // 教学键字符——搜索态应作普通搜索词
    clock.advance(1);
    // SGR 游程切割谱：搜索行三段异样式（前缀 dim/query 正文/缀 dim）字节流被
    // 转义序列切开——字面锚须 stripAnsi 后取（'?' 无命中史 → none 态缀在场）
    expect(stripAnsi(io.bytes)).toContain('回搜：?（未找到）'); // 入 query 而非开 /help
  });

  it('回搜态 ctrl+g 让位搜索模态：执行器零调用（稿位被预览占据，外编不劫稿——挖掘 32 轮修）', async () => {
    const seeds: string[] = [];
    const { io, clock } = makeInteractive({
      history: { seed: ['hello world'], onRecord: () => {} },
      externalEditor: async (seed) => {
        seeds.push(seed);
        return { status: 'edited', text: '不应到达' };
      },
    });
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('he'); // query 命中——稿面被预览占据（非用户草稿）
    clock.advance(1);
    io.emitInput('\x07'); // ctrl+g——搜索态让位（事件归编辑器终局消费丢弃）
    await new Promise((resolve) => setTimeout(resolve, 0)); // 编舞微任务排干
    clock.advance(1);
    expect(seeds).toEqual([]); // 执行器零调用（预览不当种子外流）
    expect(io.bytes).not.toContain('不应到达');
    // esc 收搜还原——草稿路径零扰动（外编让位后搜索模态照常收场）
    io.bytes = ''; // 清帧——只断言收场后的增量字节
    io.emitInput('\x1b');
    escapePump(clock);
    expect(io.bytes).not.toContain('回搜');
  });
});

/* ---------------- 审批决策落史行（挖掘 31 轮 [1]）——直播追加公开面 ---------------- */

describe('TuiBackend appendApprovalDecisionLine（挖掘 31 轮 [1]——块账追加即入帧）', () => {
  it('决策行落帧：✗ 已拒绝 · <summary>（块账路——同步直出即入帧）', () => {
    const { io, backend } = makeBackend();
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: '答' }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    backend.appendApprovalDecisionLine({ decision: 'reject', summary: 'git push' });
    // SGR 游程切割谱：✗ 段语义色 + summary 段 dim——字面锚 stripAnsi 后断
    expect(stripAnsi(io.bytes)).toContain('✗ 已拒绝 · git push');
  });

  it('三档词面：approve ✓ / always ✓ / reject ✗（回看重建与直播同词汇单源）', () => {
    const { io, backend } = makeBackend();
    backend.appendApprovalDecisionLine({ decision: 'approve', summary: 'npm test' });
    backend.appendApprovalDecisionLine({ decision: 'always', summary: 'npm run' });
    expect(stripAnsi(io.bytes)).toContain('✓ 已批准 · npm test');
    expect(stripAnsi(io.bytes)).toContain('✓ 已总是批准 · npm run');
  });
});

describe('TuiBackend appendModelChangeLine（挖掘 52 轮件 B——块账追加即入帧）', () => {
  it('切线块落帧：↻ 模型已切换 · <spec>（块账路——同步直出即入帧）', () => {
    const { io, backend } = makeBackend();
    backend.appendModelChangeLine({ seq: 3, model: 'faux-stack/m2' });
    // SGR 游程切割谱同 approval：词头 accent + spec dim——字面锚 stripAnsi 后断
    expect(stripAnsi(io.bytes)).toContain('↻ 模型已切换 · faux-stack/m2');
  });
});

/* ---------------- 宿主通知块（挖掘 53 轮件 C）——直播追加公开面 ---------------- */

describe('TuiBackend appendNoticeLine（挖掘 53 轮件 C——块账追加即入帧）', () => {
  it('通知块落帧：四档头符 + 文案（块账路——同步直出即入帧；头符+空格瞬时 notify 形同族）', () => {
    const { io, backend } = makeBackend();
    backend.appendNoticeLine({ seq: 0, level: 'info', text: '新版本可用' });
    expect(stripAnsi(io.bytes)).toContain('• 新版本可用');
    io.bytes = '';
    backend.appendNoticeLine({ seq: 1, level: 'warn', text: '令牌临期' });
    expect(stripAnsi(io.bytes)).toContain('⚠ 令牌临期');
  });

  it('消毒链在渲染位（后端透传真值）：OSC 序列不入屏账', () => {
    const { io, backend } = makeBackend();
    backend.appendNoticeLine({ seq: 0, level: 'info', text: 'q\x1b]52;c;aGk=\x07b' });
    expect(io.bytes.includes('\x1b]52;')).toBe(false);
    expect(stripAnsi(io.bytes)).toContain('• qb'); // 消毒后拼接形
  });
});

/* ---------------- 评审 findings 块（35 池件 9）——直播追加公开面 + 重建装配锁 ---------------- */

describe('TuiBackend appendReviewLine（35 池件 9——块账追加即入帧）', () => {
  it('评审卡落帧：头行 + 条目 + 正文缩进（块账路——同步直出即入帧）', () => {
    const { io, backend } = makeBackend();
    backend.appendReviewLine({
      seq: 0,
      findings: [
        {
          title: '未处理空值',
          file: './src/example.ts',
          start: 10,
          end: 12,
          priority: 'warn',
          body: '该分支可能收到空值。',
        },
      ],
    });
    const out = stripAnsi(io.bytes);
    expect(out).toContain('• 评审发现 1 项');
    // 路径剥 ./ 前缀 + 行域形 + 正文 4 空格缩进
    expect(out).toContain('⚠ 未处理空值 · src/example.ts:10-12');
    expect(out).toContain('    该分支可能收到空值。');
  });
});

describe('TuiBackend reviewsOf 装配（35 池件 9——重建路数据源注入）', () => {
  it('onRepaint 投影重建带评审卡：reviewsOf 注入位→私有字段→loadProjection 第 6 参全链在帧（装配缺口锁）', () => {
    // 装配缺口锁（单测假注入绿掩盖装配缺口律）：漏 onRepaint 位接线则块只
    // 在直播腿在场、repaint 即消失——本锁钉重建腿四焊接点之一（onRepaint）
    const { io, backend } = makeBackend({
      reviewsOf: () => [
        {
          seq: 0,
          findings: [{ title: '越界访问', file: 'src/mod.ts', start: 3, end: 3, priority: 'error', body: '' }],
        },
      ],
    });
    io.bytes = '';
    backend.onRepaint(SESSION, [{ role: 'user', content: '问', timestamp: 1, seq: 1 }] as never, null);
    expect(stripAnsi(io.bytes)).toContain('• 评审发现 1 项');
    expect(stripAnsi(io.bytes)).toContain('✗ 越界访问 · src/mod.ts:3'); // 单行形（start==end）
  });

  it('缺席源 no-op：未注入 reviewsOf 时 onRepaint 零异常零评审卡（兼容锁）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    backend.onRepaint(SESSION, [{ role: 'user', content: '问', timestamp: 1 }], null);
    expect(stripAnsi(io.bytes)).not.toContain('评审发现');
  });
});

/* ---------------- 问答落史行（挖掘 36 轮 [2]）——直播追加公开面 ---------------- */

describe('TuiBackend appendAskDecisionLine（挖掘 36 轮 [2]——块账追加即入帧）', () => {
  it('已回复落帧：↳ 已回复 · <问题> · <答案>（块账路——同步直出即入帧）', () => {
    // 修前红：appendAskDecisionLine 未存在（TS2339）
    const { io, backend } = makeBackend();
    backend.appendAskDecisionLine({ outcome: 'answered', question: '继续吗', answer: '是' });
    // SGR 游程切割谱同 approval：字面锚 stripAnsi 后断
    expect(stripAnsi(io.bytes)).toContain('↳ 已回复 · 继续吗 · 是');
  });

  it('已取消落帧：↳ 已取消 · <问题>（无答案段）+ 消毒链在渲染位（后端透传真值）', () => {
    const { io, backend } = makeBackend();
    backend.appendAskDecisionLine({ outcome: 'cancelled', question: '选档' });
    expect(stripAnsi(io.bytes)).toContain('↳ 已取消 · 选档');
    // 用户自由输入的 OSC 序列不入屏账（渲染位 sanitizeDisplayText 单源）
    io.bytes = '';
    backend.appendAskDecisionLine({ outcome: 'answered', question: '问', answer: 'a\x1b]52;c;aGk=\x07b' });
    expect(io.bytes.includes('\x1b]52;')).toBe(false);
    expect(stripAnsi(io.bytes)).toContain('↳ 已回复 · 问 · ab');
  });
});

/* ---------------- 回合收尾块化（挖掘 43 轮件 A——completed 走 turn-recap 块路） ---------------- */

describe('TuiBackend 回合收尾 recap 块化（挖掘 43 轮件 A——成功形瞬时行 → 块账载体）', () => {
  it('completed → recap 块入帧：  用时 … 缩进词面在场（载体迁移零词面回退；R29/spec-95 形）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} }); // 有工具——双零门开
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 65_000 });
    expect(stripAnsi(io.bytes)).toContain('  用时 1m 5s •'); // 块路同步直出即入帧（enqueuePresent + requestRender；R29/spec-95 缩进形）
  });

  it('resize 后重画：recap 行按新几何重算收口（渲染时合成——块路重算语义，非写时定格）', () => {
    const clock = new ManualClock();
    const { io, backend } = makeBackend({ schedule: clock.schedule, cancelSchedule: clock.cancel });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 65_000 });
    io.bytes = '';
    io.columns = 50;
    io.emitResize();
    clock.advance(75); // 尾随防抖窗到——handleResize 权威清点（41 轮件 I）；帧序含
    // resize 前旧几何 flush 行（80 宽）与 resize 后重画行——断言锚**最终屏态**
    //（末匹配）：修前瞬时路重放定格 80 宽、修后块路按新宽重算
    // R29/spec-95：缩进文本行按新宽折行（旧形右缘 ─ 补齐随批退役）——收窄到 20 列
    // 让折行可观测：末屏态收尾行首段宽 ≤ 新列宽
    const matches = [...stripAnsi(io.bytes).matchAll(/  用时 1m 5s[^\n]*/g)];
    expect(matches.length).toBeGreaterThan(0);
    expect(stringWidth(matches.at(-1)![0])).toBeLessThanOrEqual(50); // 渲染腿按现 columns 折行
  });

  it('双零回合零块：纯对话轮（无工具无重试）completed 不落收尾块（双零整行缺席判据留调用侧）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 65_000 });
    expect(stripAnsi(io.bytes)).not.toContain('用时'); // 整行缺席与载体无关——门在 appendClosingLine 调用侧
  });

  it('aborted 仍走瞬时回执：⏹ 对话已取消在场、recap 词面缺席（回执非记账线——V-0 注⑥ 维持）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'aborted' });
    expect(stripAnsi(io.bytes)).toContain('⏹ 对话已取消');
    expect(stripAnsi(io.bytes)).not.toContain('用时');
  });

  it('onRepaint 后 recap 词面消失：live-only 呈现面（投影无源——块账重建缺席，同 ask-decision 律）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 65_000 });
    expect(stripAnsi(io.bytes)).toContain('  用时 1m 5s •'); // 落帧前提
    io.bytes = '';
    backend.onRepaint(SESSION, [{ role: 'user', content: '投影问题', timestamp: 1 }], null);
    expect(stripAnsi(io.bytes)).not.toContain('用时'); // 重建后不在场——turn-recap 无 durable 投影源
  });
});

/* ---------------- 溢出释放节律装配面（挖掘 43 轮件 B——tick 排空腿 + 动画门控） ---------------- */

/** 节律锁语料：稳定标题前缀 + 不稳段落尾（尾窗被段落占——升格时点词面可精确观测；同 main-screen.test paraText 族） */
const paraHead = (count: number): string => {
  const nums = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  return (
    nums
      .slice(0, count)
      .map((n) => `### ${n}`)
      .join('\n\n') +
    '\n' +
    'A' +
    'a'.repeat(80 * 20)
  );
};

describe('TuiBackend 轨道 B 释放排空腿（流式节拍律批②迁移：单源 StreamPacer tick 排空 + 动画门控）', () => {
  it('⑩tick 排空腿：停流期轨道 B 队列经 tick 按 32 ms 拍续释放直至全显', () => {
    const { io, backend, clock, pump } = makeInteractive();
    emit(backend, { type: 'message_start', role: 'assistant' });
    const text = '### 一\n### 二\n### 三\n### 四\n### 五\n### 六\n';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(text) });
    pump(); // 6 行突发入轨道 B 队列，首帧尚未放行至 '### 六'
    const afterStream = io.bytes;
    expect(stripAnsi(afterStream)).not.toContain('### 六');
    // 停 message_update——唯一驱动 = tick 排空腿（每 32 ms 拍推进 1 行）
    clock.advance(32 * 7);
    const drained = io.bytes.slice(afterStream.length);
    expect(stripAnsi(drained)).toContain('### 六');
  });

  it('⑪animations=false：全链路直通零缓冲，tick 零触转录面', () => {
    const { io, backend, clock, pump } = makeInteractive({ animations: false });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(paraHead(6)) });
    pump();
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(paraHead(8)) });
    pump();
    const afterStream = io.bytes;
    expect(stripAnsi(afterStream)).toContain('### 八'); // 直通全显
    clock.advance(200);
    const drained = io.bytes.slice(afterStream.length);
    expect(stripAnsi(drained)).not.toContain('### 八');
    expect(stripAnsi(drained)).not.toContain('### 七');
  });
});

/* ---------------- todo 清单落史快照（挖掘 35 轮 B8）——直播腿锚消费 ---------------- */

describe('TuiBackend todo 快照块直播腿（挖掘 35 轮 B8——tool_execution_end 锚）', () => {
  /** 快照注入源（升序全序列——闸在 transcript 消费位，本桩直给） */
  const snapshotsOf = (entries: ReadonlyArray<{ seq: number; items: readonly TodoItem[] }>) => () => entries;

  it('tool_execution_end 落块入帧：卡头 + 条目行（直播实序块位 = 配对工具卡之前）', () => {
    const { io, backend } = makeBackend({
      todoSnapshotsOf: snapshotsOf([
        { seq: 1, items: [{ status: 'in-progress', content: '写实现', activeForm: '正在写实现' }] },
      ]),
    });
    io.bytes = ''; // 清首画——只断言事件增量
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    // present 自补链：applyFocusedEvent 后于 enqueuePresent——本位须自补两步（否则零呈现）
    expect(stripAnsi(io.bytes)).toContain('任务清单已更新');
    expect(stripAnsi(io.bytes)).toContain('正在写实现'); // activeForm 优先词面
  });

  it('缺席源 no-op：未注入 todoSnapshotsOf 时 tool_execution_end 零异常零呈现（兼容锁）', () => {
    const { io, backend } = makeBackend();
    io.bytes = '';
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never });
    expect(stripAnsi(io.bytes)).not.toContain('任务清单已更新');
  });

  it('闸全跳过零帧源不扰动：同签快照重复事件零增量帧', () => {
    const items: readonly TodoItem[] = [{ status: 'pending', content: '甲' }];
    const { io, backend } = makeBackend({ todoSnapshotsOf: snapshotsOf([{ seq: 1, items }]) });
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: {} as never }); // 首落
    io.bytes = '';
    emit(backend, { type: 'tool_execution_end', toolCallId: 't2', result: {} as never }); // 全序列同签——闸跳过
    expect(stripAnsi(io.bytes)).not.toContain('任务清单已更新');
  });
});

/* ---------------- 回溯回执编排 wireForkEdit（挖掘 36 轮末件——session-rewind-fork） ---------------- */

describe('TuiBackend 回溯回执编排 wireForkEdit（forked 门控 seed / 草稿非空让位 / failed 零动作 / 异常兜底）', () => {
  /** 微任务冲刷（fire-and-forget 内链 then/catch 两轮即 settling） */
  async function flush(): Promise<void> {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }

  /** stub deps 装配（账本记录 seed/notify 调用面） */
  function stubDeps(draftEmpty = true) {
    const seeds: string[] = [];
    const notices: { message: string; level?: string }[] = [];
    return {
      deps: {
        draftEmpty: () => draftEmpty,
        seed: (text: string) => seeds.push(text),
        notify: (message: string, opts?: { level?: string }) => notices.push({ message, level: opts?.level }),
        shortIdOf: (sessionId: string) => `sid-${sessionId.slice(-4)}`,
      },
      seeds,
      notices,
    };
  }

  it('forked + 空稿：seed 原文 + success notify（含新会话短 id——血缘呈现位）', async () => {
    const { deps, seeds, notices } = stubDeps(true);
    const fn = wireForkEdit(async () => ({ status: 'forked', sessionId: 'sess-abcd1234' }), deps);
    fn({ seq: 3, text: '回填原文' });
    await flush();
    expect(seeds).toEqual(['回填原文']); // setText 单源回填
    expect(notices).toHaveLength(1);
    expect(notices[0]?.level).toBe('success');
    expect(notices[0]?.message).toContain('sid-1234'); // 短 id 单源注入
    expect(notices[0]?.message).toContain('编辑后发送'); // 不自动提交指路（条款②）
  });

  it('forked + 草稿非空：不 seed（破坏性保守面）+ warn 指路保留草稿', async () => {
    const { deps, seeds, notices } = stubDeps(false);
    const fn = wireForkEdit(async () => ({ status: 'forked', sessionId: 'sess-abcd1234' }), deps);
    fn({ seq: 3, text: '回填原文' });
    await flush();
    expect(seeds).toEqual([]); // 不覆盖非空草稿
    expect(notices).toHaveLength(1);
    expect(notices[0]?.level).toBe('warn');
    expect(notices[0]?.message).toContain('草稿非空'); // 指路文案
  });

  it('failed（vetoed/error 合并终态）：零动作——seed/notify 双零（核侧已报不重复）', async () => {
    const { deps, seeds, notices } = stubDeps(true);
    const fn = wireForkEdit(async () => ({ status: 'failed' }), deps);
    fn({ seq: 3, text: '原文' });
    await flush();
    expect(seeds).toEqual([]);
    expect(notices).toEqual([]);
  });

  it('回执 promise reject：兜底吞不炸（防御位——fire-and-forget 不外抛）', async () => {
    const { deps, seeds, notices } = stubDeps(true);
    const fn = wireForkEdit(() => Promise.reject(new Error('意外腿')), deps);
    expect(() => fn({ seq: 3, text: '原文' })).not.toThrow(); // 同步面零抛
    await flush(); // 异步链 settle 不产生 unhandled rejection
    expect(seeds).toEqual([]);
    expect(notices).toEqual([]);
  });
});

/* ---------------- 终端 title 待处置外显（件 C——挖掘 46 轮） ---------------- */

describe('TuiBackend 终端 title 待处置外显（件 C——挖掘 46 轮）', () => {
  it('input 问在场开注意态——应答收场归位（开帧显形缀常态 title）', async () => {
    const { io, backend, pump } = makeInteractive();
    const p = backend.input('填啥？');
    pump();
    expect(io.bytes).toContain('[ ! ] 待处置 berry-agent'); // 注意帧（常态 title 缀尾——起屏基线值）
    io.bytes = '';
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
    expect(io.bytes).toContain('\x1b]0;berry-agent\x07'); // 归位写（帧值→常态值强制重写）
    expect(io.bytes).not.toContain('待处置'); // title 面收净
  });

  it('审批浮层在场同开注意态（stack 开层面）——浮层收场归位', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump();
    expect(io.bytes).toContain('[ ! ] 待处置 berry-agent');
    io.bytes = '';
    io.emitInput('\x1b'); // esc → 面板保守值 '' → cancel
    escapePump(clock);
    await expect(p).resolves.toBe('cancel');
    expect(io.bytes).toContain('\x1b]0;berry-agent\x07'); // 归位写
    expect(io.bytes).not.toContain('待处置');
  });

  it('停机闸：stop 后迟到 abort 队列接续不重启注意针（终退后零 OSC 写出）', async () => {
    const { io, backend, pump } = makeInteractive();
    const ac1 = new AbortController();
    const p1 = backend.input('问一？', { signal: ac1.signal }); // 激活
    pump();
    void backend.input('问二？'); // 入队候接（无 signal——只经迟到 abort 接续激活）
    pump();
    expect(io.bytes).toContain('[ ! ] 待处置'); // 注意态开
    backend.stop(); // 终退（restore 归位基线 + 双针全停）
    io.bytes = '';
    ac1.abort(); // 迟到 abort——激活问收场 + 队列接续问二
    pump();
    expect(io.bytes).toBe(''); // 修前红位：接续激活无停机闸会重启注意针写出注意帧
    await expect(p1).resolves.toBe(''); // 保守值收口
  });
});

/* ================= 39 池 P4——typeahead 竞窗（交互屏开屏前 pending 输入隔离） ================= */

// 机制背景（探针实证前的结构性判读）：主屏输入管线 handleInput = feed →
// armEscapeWindow → take+route 全同步——完整事件永不跨 tick 滞留 decoder
// 队列，异步到达的 ask（通道消息 macrotask）开层时「已缓冲 decoder 事件」
// 结构性为空。唯一跨 tick 的 pending 态 = lone-ESC 判定窗挂起（生产轨
// schedule 注入、30ms 窗定时器在飞）：开屏前按下、尚未裁决的 ESC 在窗内
// 开层后 settle 成键，落入新层键面（escape = 保守值收场）——用户从未见过
// 面板即被陈键裁决。对照：同 chunk 尾随事件（take 先于 route——路由不受
// 中途卸订影响）恒走旧屏管线，不落新屏解码器。

describe('TuiBackend 交互屏开屏 typeahead 竞窗（pending lone-ESC 隔离——39 池 P4）', () => {
  it('判定窗内开层的审批面板不吃陈 ESC——面板保持待答（修前红：陈键裁决保守值）', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    io.emitInput('\x1b'); // T0：lone-ESC 挂起（判定窗 30ms——生产轨 timer 在飞）
    clock.advance(10); // T0+10：窗内——异步 ask 到达（通道消息 macrotask 的时序位）
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 面板开屏帧
    // R41（07 篇 L417）：apply-patch 头形（旧 `⚙ 写入文件：写文件` 退役）
    expect(stripAnsi(io.bytes)).toContain('要进行以下修改吗？'); // 防空洞：面板确实在场
    let settled = false;
    void p.then(() => {
      settled = true;
    });
    escapePump(clock); // T0+30：开屏前陈 ESC 裁决到点——修前：escape 落入新层面板
    await Promise.resolve(); // 微任务排空——面板若被陈键收场则旗已翻
    expect(settled).toBe(false); // 修前红位：面板被从未见过的开屏前按键以保守值收场
    io.bytes = '';
    io.emitInput('\r'); // 面板仍在场且功能完好——enter 选定首项（批准）
    pump();
    await expect(p).resolves.toBe('approve');
  });

  it('同族位：input 应答车开窗同隔离——窗内陈 ESC 不打断 run（修前红：陈键变打断）', async () => {
    const { io, backend, clock, calls, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' }); // 忙态在身——escape 无层可让时落打断腿
    io.emitInput('\x1b'); // T0：lone-ESC 挂起（开窗前按下——彼时屏面无层无弹层）
    clock.advance(10); // 窗内——input ask 异步到达（应答车开窗：清稿 + 收弹层）
    const p = backend.input('补充说明？');
    pump();
    escapePump(clock); // T0+30：陈 ESC 裁决——修前：经层① escape 三分诊落打断（run 被陈键打断）
    expect(calls.interrupted).toEqual([]); // 修前红位：开屏前按键改写为打断意图
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答'); // 应答车功能完好
  });

  it('对照锚（开屏后按键归新屏——既有键面不随本批变）：面板在场期 ESC 即时保守值收场', async () => {
    const { io, backend, clock, pump } = makeInteractive();
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump();
    io.emitInput('\x1b'); // 开屏【后】按下——本就归新屏键面
    escapePump(clock);
    await expect(p).resolves.toBe('cancel');
  });

  it('对照锚（同 chunk 尾随事件归旧屏管线）：开屏触发事件后随的 ctrl+c 走主屏打断——不落副屏 Engine 解码器', () => {
    const { io, backend, calls } = makeInteractive({
      onLeaderBranch: (branch) => {
        if (branch === 'jobs') backend.openHelp([]); // 装配同形：leader 分支柄同步开帮助副屏（AltScreenHost.open）——开屏触发事件
      },
    });
    io.emitInput('\x18b\x03'); // 同一 stdin chunk：ctrl+x + b（leader 和弦——开屏触发）+ ctrl+c（key 事件——尾随；`?` 自 R158 起开速查覆盖层、不再开副屏）
    expect(io.bytes).toContain('\x1b[?1049h'); // 副屏已进（触发事件已路由完开屏编舞）
    // 尾随事件经 flushDecoderEvents 既有批次路由走旧屏层①——不进副屏：R26 起
    // 闲态空稿 ctrl+c = onQuit（六步序⑥——原「恒打断」形不再适用；两柄皆是
    // 主屏层① 的可观测收口，副屏 Engine 解码器零到达的判据不变）
    expect(calls.quit).toBe(1);
    expect(calls.interrupted).toEqual([]);
  });
});

/* ================= 56 轮件 2——ask 邻位三件 + 收场对称第四员（54 轮 penB 挂账 + gateB P3③） ================= */

// 机制背景（54 轮 penB 两开窗位 lone-ESC 隔离的后续定谳批）：
// - ① 开层期粘贴体中段残臂假设证伪：bracketed paste 在 decoder 内整段蓄积、
//   PASTE_END 到达才单原子交付（4MiB 防护帽前无中段冲刷路）——「部分事件已
//   入旧屏管线、部分归新层」的劈叉形结构性不存在。跨层粘贴体整段归
//   PASTE_END 交付时刻的屏面（尾事件归属，与 lone-ESC「settle 时刻归属」
//   同律）：面板期到达 = 层②模态独占吃尽；应答车期到达 = 整段入应答稿
//   （54B「续收」立场的落码锁）。
// - ② 引臂窗残位（本批修）：ctrl+] 待靶臂（editor.jumpPending）与 IME 组字
//   态（decoder 会话态 + model 悬空预编辑）跨面板存活是陈态泄漏——面板期
//   一切事件被层②吃尽，「续收」结构性不可达；收场后陈臂劫首字素 / 组字
//   冲 flush 提交被吃尽后悬空预编辑残呈。ask 开层位同收（臂清 + 组字丢弃）；
//   inputAsk 位不动（应答车续用主编辑器，续收真可达——setText 清臂 +
//   组字续收两既有位，本批落锁）。
// - ③ repaint 无 suspendedMain 闸：定谳注释位（authoritativeRepaint）——
//   推证见该处注释。
// - ④ 收场对称（本批修）：54B 只收两开窗位，漏收 input 应答车「空队退役」
//   收场位——应答窗期按下、判定窗在飞的 ESC 在收场后到点 settle 落主屏
//   （busy 态打断腿）：用户已答完问，陈键改写为打断意图。

describe('TuiBackend ask 邻位三件 + 收场对称（56 轮件 2——粘贴体归属 / 引臂残位 / 空队退役对称）', () => {
  it('①粘贴体跨层整段归属：面板开层期到达的粘贴体被层②整段吃尽——无中段残臂落主稿（原子性锁）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[200~前半'); // 粘贴头段（PASTE_END 未至——decoder 蓄积中，零事件交付）
    pump();
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 面板开层（蓄积中的粘贴体不劈叉——头段不预入旧屏管线）
    io.emitInput('后半\x1b[201~'); // 尾段 + PASTE_END → 头尾合体单原子 paste 事件 → 层②面板吃尽
    pump();
    io.bytes = '';
    io.emitInput('\r'); // 面板功能完好——enter 批准
    pump();
    await expect(p).resolves.toBe('approve');
    pump();
    expect(io.bytes).toContain('输入消息'); // 防空洞：composer 行本窗口确有重写（占位文在场）
    expect(io.bytes).not.toContain('前半'); // 残臂假设（头段已入旧屏主稿）证伪的观测面
    expect(io.bytes).not.toContain('后半'); // 整段随层面板期归属——无任何残段落主稿
  });

  it('①粘贴体跨窗续收：input 应答车开窗期到达的粘贴体整段入应答稿（54B 续收立场锁）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[200~答'); // 头段（开窗前蓄积——彼时屏面无窗）
    pump();
    const p = backend.input('补充说明？');
    pump(); // 应答车开窗（清稿不动粘贴态——54B 窄面立场）
    io.emitInput('案\x1b[201~'); // 尾段 → 头尾合体单原子 paste 事件 → 层④应答车收
    pump();
    io.emitInput('\r'); // enter 收窗提交应答
    pump();
    await expect(p).resolves.toBe('答案'); // 整段续收入应答——不丢头、不劈叉
  });

  it('②引臂窗残位：ctrl+] 待靶臂跨面板存活劫收场后首字素（修前红：陈臂吞字）', async () => {
    const { io, backend, calls, pump } = makeInteractive();
    io.emitInput('\x1d'); // ctrl+] → jump-forward 武装（下一可打印字素为跳靶）
    pump();
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 面板开层——修前：待靶臂无同收位，跨层存活成陈态
    io.emitInput('\r'); // 批准收场（面板键面）
    pump();
    await expect(p).resolves.toBe('approve');
    io.emitInput('a\r'); // 收场后首字素——修前被陈臂劫为跳靶（'a' 不入稿）、enter 空稿零提交
    pump();
    expect(calls.submitted).toEqual([['s1', 'a']]); // 修前红位：submitted 空账——'a' 被陈臂吞
  });

  it('②同族位：input 应答车开窗清稿连带清待靶臂（setText 单源——既有位锁）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1d'); // 武装待靶臂
    pump();
    const p = backend.input('补充说明？');
    pump(); // 开窗位 setText('') 清稿连带清臂（editor.setText 内置——本批落锁既有位）
    io.emitInput('a\r'); // 'a' 入应答稿非跳靶 → enter 提交
    pump();
    await expect(p).resolves.toBe('a');
  });

  it('②IME 组字跨面板：开层同收组字态（丢弃）——收场后无悬空预编辑残呈（修前红）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[0;;20013u'); // '中' 单发提交（正文入稿——kitty 首达零延迟交付）
    pump();
    io.emitInput('\x1b[0;;20013:22269u'); // '中国' 前缀链 → 回溯开 session → 组字态（preedit '中国'）
    pump();
    io.bytes = '';
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 面板开层——修前：组字态无同收位，跨层悬空
    io.emitInput('\r'); // 批准收场——修前：flushImeOnInterrupt 先冲 '中国' 为提交（被面板吃尽）→ 预编辑永无裁决位
    pump();
    await expect(p).resolves.toBe('approve');
    pump();
    expect(io.bytes).toContain('中'); // 防空洞：composer 行本窗口确有重写（开层前已提交的正文在场）
    expect(io.bytes).not.toContain('国'); // 修前红位：悬空预编辑 '国' 残呈在 composer
  });

  it('②IME 组字跨窗续收：应答车开窗不动组字态——冲刷提交整段落应答稿（54B 续收立场锁）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[0;;20013u'); // '中' 单发提交（正文入稿）
    pump();
    io.emitInput('\x1b[0;;20013:22269u'); // 组字态 '中国'（preedit）
    pump();
    const p = backend.input('补充说明？');
    pump(); // 应答车开窗：清稿不动组字态（54B 窄面立场——续收语境）
    io.emitInput('\r'); // enter 打断组字：flushImeOnInterrupt 先冲 '中国' 为提交 → 层④应答车收 → enter 提交
    pump();
    await expect(p).resolves.toBe('中国'); // 组字整段续收入应答——不丢、不悬空
  });

  /* 56 轮闸清偿批主会话补锁：② 副屏挂起位同收（P2——suspendMain 单点，model-picker//diff/外编/挂 shell 全同律）+ ⑤ leader 待续窗跨层同收（P3） */

  it('②副屏挂起位同收待靶臂：suspendMain 清 editor 侧陈臂——复起后首字素不被劫（修前红：陈臂吞字）', async () => {
    const { io, backend, calls, pump } = makeInteractive();
    io.emitInput('\x1d'); // ctrl+] → jump-forward 武装（下一可打印字素为跳靶）
    pump();
    backend.openHistory('s1', [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    pump(); // 副屏挂起——decoder 侧随 discardPending 全丢，修前：editor 侧待靶臂无同收位跨屏滞留
    io.emitInput('q'); // 回看器键面退出（onExit → closeAlt → resumeMain 复起）
    pump();
    io.emitInput('a\r'); // 复起后首字素——修前被陈臂劫为跳靶（'a' 不入稿）、enter 空稿零提交
    pump();
    expect(calls.submitted).toEqual([['s1', 'a']]); // 修前红位：submitted 空账——'a' 被陈臂吞
  });

  it('②副屏挂起位同收组字态：suspendMain 清悬空预编辑——复起后稳态帧无残呈（修前红）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[0;;20013u'); // '中' 单发提交（正文入稿）
    pump();
    io.emitInput('\x1b[0;;20013:22269u'); // 组字态 '中国'（preedit 悬空——副屏期无裁决位）
    pump();
    backend.openHistory('s1', [{ role: 'user', content: '回看正文', timestamp: 1 }]);
    pump();
    io.emitInput('q'); // 键面退出 → 复起全帧重画
    pump();
    io.bytes = ''; // 观测窗只辖复起后稳态续帧——复起爆内先写投影 stale 行（组字陈态）再被权威重建同爆覆写自纠，同爆双写肉眼不可见，不断言爆内字节
    io.emitInput('x'); // 复起后继续输入——修前：model 悬空预编辑不清则国字续呈于每一后续帧
    pump();
    expect(io.bytes).toContain('中x'); // 防空洞：复起后输入照常入稿（编辑器功能完好）
    expect(io.bytes).not.toContain('国'); // 修前红位：组字跨屏陈态续呈
  });

  it('⑤leader 待续窗跨 ask 层同收：闲态武装的 2s 窗开层即卸——面板 ESC 不被⓪ 吞击（修前红：陈窗吞一击）', async () => {
    const { io, backend, clock, pump } = makeInteractive({ onLeaderBranch: () => {} }); // 族激活（柄在场——层⓪ 头参与分诊）
    io.emitInput('\x18'); // ctrl+x → leader 待续窗武装（闲态空稿——2s 窗在飞）
    pump();
    const p = backend.askApproval('s1', { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' });
    pump(); // 面板开层——修前：陈窗无同收位跨层滞留（分支字母虽有 stack/inputAsk 闸挡）
    io.emitInput('\x1b'); // 面板 ESC（取消语义）——修前：⓪ cancel 分诊先于层② 消费吞一击
    pump();
    escapePump(clock); // lone-ESC 判定窗到点 settle 成键（面板收到 ESC 的唯一路——漏此步则修前修后同悬，红绿失效）
    await expect(p).resolves.toBe('cancel'); // 修前红位：ESC 被陈窗吞 → 面板悬置至超时
  });

  /* B1 接缝回归锁（设计稿 §10 B1 验收「附 ask 开窗时在途预编辑保留用例」）：input-ask 开窗 / 退役位经
   * `driver.discardPendingInput('escape')`——只弃 lone-ESC 挂起、保留在途 IME 预编辑（应答车续用主编辑器，续收
   * 语境须保全）。两条范围语义分立（设计稿 §2.6 / §14）：若误用 `'escape+preedit'` 则在途预编辑被弃、冲刷提交丢失。 */
  it('B1 ask 开窗时在途预编辑保留：lone-ESC 挂起被弃而 IME 组字态续收（discardPendingInput 范围分立锁）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('\x1b[0;;20013u'); // '中' 单发提交（正文入稿）
    pump();
    io.emitInput('\x1b[0;;20013:22269u'); // 组字态（preedit '中国'——在途 IME 预编辑）
    io.emitInput('\x1b'); // lone-ESC 挂起（判定窗 30ms 在飞——开窗前按下）
    pump();
    const p = backend.input('补充说明？');
    pump(); // 开窗：discardPendingInput('escape')——lone-ESC 定时器收口、预编辑不动
    io.emitInput('\r'); // enter 打断组字：flushImeOnInterrupt 先冲 '中国' 为提交 → 应答车收 → enter 提交
    pump();
    await expect(p).resolves.toBe('中国'); // 预编辑续收入应答——不丢、不悬空（误用 escape+preedit 则为空串）
  });

  it('B1 ask 开窗时 lone-ESC 挂起隔离：开窗前按下的 ESC 不落新开应答窗键面（discardPendingInput escape 锚）', async () => {
    const { io, backend, clock, pump } = makeInteractive({ onInterrupt: () => {} });
    io.emitInput('\x1b'); // lone-ESC 挂起（判定窗在飞）
    pump();
    const p = backend.input('补充说明？');
    pump(); // 开窗即弃在途 ESC
    escapePump(clock); // 窗到点——修前若未弃则 settle 成键落入应答窗（busy 时直落打断腿）
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答'); // 应答窗完好——陈键未改写为取消
  });

  it('④收场对称：input 空队退役位同收应答窗期陈 ESC——不落主屏打断（修前红：陈键打断 run）', async () => {
    const { io, backend, clock, calls, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' }); // 忙态在身——escape 栈空时落打断腿
    const ac = new AbortController();
    const p = backend.input('补充说明？', { signal: ac.signal });
    pump();
    io.emitInput('\x1b'); // 应答窗期按下——lone-ESC 判定窗挂起（30ms 定时器在飞）
    clock.advance(10); // 窗内——收场事件到达（signal abort 的时序位）
    ac.abort(); // 收场（同步收口路：inputAsk=null + continueInputQueue 空队退役）
    await expect(p).resolves.toBe('');
    escapePump(clock); // 判定窗到点——修前：settle 成键落入已收场的主屏键面（busy → 打断）
    expect(calls.interrupted).toEqual([]); // 修前红位：ask 收场后陈键改写为打断意图
  });

  it('④对照锚（收场后新按键归主屏键面——既有键面不随本批变）：退役位同收只辖应答窗期陈键', async () => {
    const { io, backend, clock, calls, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' });
    const ac = new AbortController();
    const p = backend.input('补充说明？', { signal: ac.signal });
    pump();
    ac.abort(); // 收场（无在飞陈键）
    await expect(p).resolves.toBe('');
    io.emitInput('\x1b'); // 收场【后】新按——本就归主屏键面
    escapePump(clock);
    expect(calls.interrupted).toEqual(['s1']); // 忙态 escape 打断照旧
  });
});

/* ================= TUI 剪贴板图片直贴（35 池件 2 + 39 轮 normalize_pasted_path 变体面） ================= */

describe('TuiBackend 剪贴板图片直贴（ctrl+v 读链 + 路径变体面 + 提交消费律）', () => {
  /** 微任务排空（读器 promise 链 then/finally 全微任务——setImmediate 宏任务界冲净链） */
  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  };

  /** 最小 PNG 魔数字节（受理缝是假桩不做魔数执法——载荷只认往返） */
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

  /** image-ref 引用块桩（sha256 内容寻址键形——契约面字面量） */
  const refBlock = (n: number): ImageRefContent => ({
    type: 'image-ref',
    ref: `sha256:${String(n).repeat(64)}`,
    mimeType: 'image/png',
    bytes: PNG_BYTES.length,
  });

  /** 提交捕获形（第四参 images 断言位） */
  interface PasteSubmission {
    text: string;
    images: readonly ImageRefContent[] | undefined;
  }

  it('ctrl+v 有图：占位行入稿 + 提交链携 images（image-only 合法——空文本剥占位）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // ctrl+v（C0 0x16 → key {v, ctrl}）
    await flushMicrotasks(); // 读器 promise 链回执
    pump();
    expect(io.bytes).toContain('[图片 #1]'); // 占位行已入稿（空稿独占——无前后换行残骸）
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(1)] }]); // 占位剥除 + 暂存附图随提交
  });

  it('ctrl+v 无图（null）与读失败（reject）两静默：零占位零弹错，普通提交零漂移', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => null,
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    expect(io.bytes).not.toContain('[图片 #1]'); // 无图静默——零入稿
    io.emitInput('普通文本\r');
    pump();
    expect(submissions).toEqual([{ text: '普通文本', images: [] }]); // 纯文本提交零漂移（暂存空图位空数组）
  });

  it('读失败（执行器异常面）同静默：键无效不炸会话', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => {
        throw new Error('clipboard boom');
      },
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    expect(io.bytes).not.toContain('[图片 #1]');
    io.emitInput('ok\r');
    pump();
    expect(submissions).toEqual([{ text: 'ok', images: [] }]);
  });

  it('双贴两图 + 手敲文本混合稿：占位全剥、文本保留、两图按序随提交', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(7)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张'); // 文本先行（贴图在光标后劈行独占——文本行不被并入）
    io.emitInput('\x16');
    await flushMicrotasks();
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    expect(io.bytes).toContain('看这张');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(7), refBlock(7)] }]);
  });

  it('占位删除即解除挂附（清账律）：贴图后清稿改投纯文本 → 图不随行（暂存不跨提交滞留）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(2)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    io.emitInput('\x15'); // ctrl+u 删至行首——单行稿即清空（占位行删 = 解除挂附交互面）
    io.emitInput('纯文本\r');
    pump();
    expect(submissions).toEqual([{ text: '纯文本', images: [] }]); // 无占位 → 零附图 + 暂存清账
  });

  it('ask 应答窗 × 暂存图账（56 轮闸 P2「陈图不劫后续提交」在 R37 新序下的形）：开窗不弃图——应答完稿与图复原、再贴新图两图随行；清稿后陈图不入后续提交（修前红：开窗 setText("") 清稿 + 清账——图 1 随稿销毁，提交只剩图 2）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0; // 逐贴产异图（图 1 → 图 2 → 图 3——账目可分辨）
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // ctrl+v → 图 1 暂存 + [图片] 占位入稿
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    const p = backend.input('补充说明？'); // ask 应答窗开（R37：快照持稿与图——编辑器换稿为空）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('答\r'); // 应答提交（ask 早退支——不经 consumeStagedImages）
    pump();
    await expect(p).resolves.toBe('答');
    expect(draftTextOf(backend)).toBe(before); // 稿复原（占位随稿）
    io.emitInput('\x16'); // 再贴图 2（图 1 在稿、图 2 新入——两占位两图）
    await flushMicrotasks();
    pump();
    io.emitInput('\r'); // 主稿提交——两图随行（图 1 非「陈账」：它是复原稿的一部分）
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(1), refBlock(2)] }]);
    // 陈图不劫的兑现形：清稿（ctrl+c）后图账同笔清——再贴图 3 提交只剩图 3
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x03'); // ctrl+c 清稿（图 3 占位随稿灭——账面同清）
    pump();
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions[1]).toEqual({ text: '', images: [refBlock(4)] }); // 第 4 贴——陈图（第 3 贴）零残留
  });

  it('ctrl+c 清稿腿清暂存图账（57 轮件③修A——修前红：清稿不清账；R26 起清稿职能归 ctrl+c）：陈图不劫后续提交 + 清稿后手敲 `[图片]` 字面不被剥', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0; // 逐贴产异图（图 1 → 图 2——陈账/新账可分辨）
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // ctrl+v → 图 1 暂存 + [图片] 占位入稿
    await flushMicrotasks();
    pump();
    io.emitInput('\x03'); // ctrl+c：清稿腿（占位随稿灭——图账应同笔让位）
    pump();
    expect(io.bytes).not.toContain('已清空'); // 无可见回执（R26 ⑤）
    io.emitInput('\x16'); // 再贴图 2（新账应唯一）
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    // 修前红位：清稿腿不清 stagedImages——陈账在前，min 帽顶掉旧账反挂图 1
    expect(submissions).toEqual([{ text: '', images: [refBlock(2)] }]);
    // 第二断言（暂存空不剥律）：清稿后手敲 `[图片]` 字面提交——原文直通零附图
    // （修前红：暂存陈账在场 → 剥词面 + min 帽反挂图 1 = { text: '', images: [refBlock(1)] }）
    io.emitInput('[图片]\r');
    pump();
    expect(submissions[1]).toEqual({ text: '[图片]', images: [] });
  });

  it('清稿 → undo → 提交 = 原稿提交同义（Wave 1a 冷读闸清偿——R26 ⑤「清稿是可撤销的编辑事务」× 暂存图账：修前红——清稿清账后 undo 只复原文本，提交出的文本含 `[图片]` 字面而 images 空、图静默丢失）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张'); // 文本先行
    pump();
    io.emitInput('\x16'); // ctrl+v 贴图（光标后劈行独占）
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    expect(before).toContain('[图片 #1]');
    io.emitInput('\x03'); // ctrl+c 清稿（入史 + 可撤销）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bz'); // alt+z 撤销（R25 ⑤ undo 缺省键）
    pump();
    expect(draftTextOf(backend)).toBe(before); // 文本复原（既有律）
    io.emitInput('\r');
    pump();
    // 与原稿直接提交同义：占位剥除、图随行
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]);
  });

  it('清稿后手敲 `[图片]` 字面不触发暂存图回填（撤销帧判据 = canRedo——手敲是新编辑步、redo 域已弃）：提交原文直通零附图', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x03'); // 清稿
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('[图片 #1]'); // 手敲占位字面（非 undo——首字符入稿即新编辑步）
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '[图片 #1]', images: [] }]); // 字面直通、零附图（既有锁「清稿后手敲不被剥」不动）
  });

  it('清稿 → undo 复原 → redo 回空：暂存图随稿回槽不滞留（再贴新图提交只挂新图——陈账不劫后续提交）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1
    await flushMicrotasks();
    pump();
    io.emitInput('\x03'); // 清稿
    pump();
    io.emitInput('\x1bz'); // undo → 文本 + 图 1 回账
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]');
    io.emitInput('\x1b[122;4u'); // alt+shift+z（kitty 形：alt=2+shift=1 → 修饰段 4）redo → 回空
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x16'); // 再贴图 2——新账应唯一（图 1 已随 redo 回槽，不得滞留账面）
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(2)] }]);
  });

  it('回搜采编后 ctrl+c 清稿：原稿的图不入清稿单槽（Wave 1a 冷读闸第二轮；R55 射界注：非空带图草稿改走 ctrl+r 回搜路）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜（R55：非空带图草稿 ↑ 不再入浏览）
    clock.advance(1);
    io.emitInput('史');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编 '史目'
    pump();
    expect(draftTextOf(backend)).toBe('史目');
    io.emitInput('\x03'); // ctrl+c 清稿——被清的是史目稿（无占位）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bz'); // alt+z 撤销 → 复原的是史目稿
    pump();
    expect(draftTextOf(backend)).toBe('史目');
    expect(stagedCountOf(backend)).toBe(0); // 乙-4 加固：undo 后直读账面为空
    io.emitInput('\x16'); // 贴图 2
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '史目', images: [refBlock(2)] }]);
  });

  it('回搜采编字面含 `[图片 #1]` 独立行的史目 → ctrl+c 清稿 → undo 不回填原稿陈图（Wave 1b 冷读闸乙-3；R55 改走 ctrl+r 回搜路）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('旧');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编 '[图片 #1]\n旧史'
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\x03'); // ctrl+c 清稿（被清的是已采编史目稿，原稿陈图已离场清账不得入槽）
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bz'); // undo 复原史目稿
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    expect(stagedCountOf(backend)).toBe(0);
    io.emitInput('\x16'); // 再贴图 2
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '旧史', images: [refBlock(2)] }]); // 只挂新图
  });

  it('回搜采编后打字弃带图草稿：陈图不滞留账面——再贴新图只挂新图（Wave 1a 冷读闸第二轮；R55 改走 ctrl+r 回搜路）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('史');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编（光标已在末尾）
    pump();
    io.emitInput('续');
    pump();
    expect(draftTextOf(backend)).toBe('史目续');
    io.emitInput('\x16'); // 贴图 2
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '史目续', images: [refBlock(2)] }]);
  });

  /* ---- 暂存图归属律（Wave 1 整分支冷读闸第二轮 + 07 L252 R55 射界注）：暂存图属于「真实草稿」，
   * 不属于「稿面上正显示的东西」——R55 导航闸落码后非空带图草稿 ↑ 不再进浏览，本律聚焦 ctrl+r 回搜路 ---- */

  it('暂存图归属律·回搜采编直接提交史目：带图草稿下 ctrl+r 命中字面含 `[图片 #1]` 独立行的史目 → 采编后 Enter → 提交史目原文、零附图（R55 改走 ctrl+r）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('旧');
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\r'); // 采编
    pump();
    io.emitInput('\r'); // 提交史目
    pump();
    expect(submissions).toEqual([{ text: '[图片 #1]\n旧史', images: [] }]);
  });

  it('暂存图归属律·回搜采编后在史目上打字：带图草稿下 ctrl+r 采编字面含 `[图片 #1]` 独立行的史目 → 第 2 行打字 → Enter → 提交原文、零附图（R55 改走 ctrl+r）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('旧');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编（光标在第 2 行尾）
    pump();
    io.emitInput('\x01'); // 第 2 行行首
    io.emitInput('x');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\nx旧史');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '[图片 #1]\nx旧史', images: [] }]);
  });

  it('暂存图归属律·回搜采编（修前红）：带图草稿下 ctrl+r 回搜命中字面含 `[图片]` 独立行的史目 → Enter 采编 → Enter 提交 → 提交史目原文、零附图', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('旧'); // 搜索词——预览帧换成史目稿（回搜态让位，原稿的图仍在账上）
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\r'); // Enter 采编——预览稿转工作稿，没有回到进入前的草稿
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\r'); // Enter 提交
    pump();
    // 修前红位：{ text: '旧史', images: [refBlock(1)] }——原稿的图挂到采编稿上，史目字面 `[图片]` 被剥
    expect(submissions).toEqual([{ text: '[图片 #1]\n旧史', images: [] }]);
  });

  it('暂存图归属律·回搜态 ctrl+c 收搜还原 + 采编后 ctrl+c 清稿入史（R55 改走 ctrl+r 回搜路）', async () => {
    const records: string[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['更新的', '[图片 #1]\n旧史'], onRecord: (text) => records.push(text) },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: () => {},
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('旧');
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\r'); // 采编
    pump();
    io.emitInput('\x03'); // ctrl+c 清稿入史——原稿的图已随离场清账，入史保留原文
    pump();
    expect(draftTextOf(backend)).toBe('');
    expect(records).toEqual(['[图片 #1]\n旧史']);
    io.emitInput('\x1b[A'); // 空稿 ↑ 召回最新史目
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
  });

  it('暂存图归属律·对照锁：带文字的带图草稿 ctrl+r 回搜后 Esc 回到原稿 → Enter 提交带图（R55 改走 ctrl+r 回搜路）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张'); // 文本先行
    pump();
    io.emitInput('\x16'); // 贴图 → 看这张\n[图片 #1]
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    expect(before).toBe('看这张\n[图片 #1]');
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('史');
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('史目');
    io.emitInput('\x1b'); // Esc 取消回搜还原原稿
    escapePump(clock);
    pump();
    expect(draftTextOf(backend)).toBe(before);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]);
  });

  it('暂存图归属律·空稿浏览态贴图（清偿自身引入面的回归锁）：空稿 ↑ 召回史目 → ctrl+v 贴图 → Enter → 史目随新贴的图提交（R55 召回归末）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, pump } = makeInteractive({
      history: { seed: ['旧稿'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x1b[A'); // 空稿 ↑ 召回史目（R55 光标归末）
    pump();
    expect(draftTextOf(backend)).toBe('旧稿');
    io.emitInput('\x16'); // 浏览态下贴图——光标在末，占位追加下行
    await flushMicrotasks();
    pump();
    expect(draftTextOf(backend)).toBe('旧稿\n[图片 #1]');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '旧稿', images: [refBlock(1)] }]);
  });

  it('暂存图归属律·带图草稿回搜采编后贴图：带图草稿 ctrl+r 采编史目 → ctrl+v 贴新图 → Enter → 只带新图（R55 改走 ctrl+r）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(++seq)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('史');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编（光标在末）
    pump();
    expect(draftTextOf(backend)).toBe('史目');
    io.emitInput('\x16'); // 贴图 2
    await flushMicrotasks();
    pump();
    expect(draftTextOf(backend)).toBe('史目\n[图片 #1]');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '史目', images: [refBlock(2)] }]);
  });

  it('暂存图归属律·回搜采编后 ctrl+c 清稿入史（修前红）：acceptHistorySearch 离场即清账——采编含字面 `[图片]` 史目后 ctrl+c 入史不剥字面', async () => {
    const records: string[] = [];
    const { io, clock, pump } = makeInteractive({
      history: { seed: ['更新的', '[图片 #1]\n旧史'], onRecord: (text) => records.push(text) },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: () => {},
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('旧'); // 命中 '[图片 #1]\n旧史'
    clock.advance(1);
    pump();
    io.emitInput('\r'); // Enter 采编——退出回搜态，未回到原稿，应立即清账
    pump();
    io.emitInput('\x03'); // 采编后 ctrl+c 清稿入史——账面须已空，不得剥史目字面 `[图片]`
    pump();
    expect(records).toEqual(['[图片 #1]\n旧史']);
  });

  it('暂存图归属律·回搜采编后读位即结清（清偿自检探针）：采编 `[图片]\\n!ls` 史目后不待下一帧直接 Tab → 按普通文本送模型（读位不按原稿暂存图剥成直达稿）', async () => {
    const submissions: PasteSubmission[] = [];
    const shells: string[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n!ls'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      runDirectShell: (command) => shells.push(command),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('ls'); // 命中 '[图片 #1]\n!ls'
    clock.advance(1);
    pump();
    io.emitInput('\r'); // Enter 采编——只清回搜账，不发 change 帧
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n!ls');
    io.emitInput('\t'); // Tab 提交——读前对账须已把原稿的图结清，史目不被剥成直达稿
    pump();
    expect(shells).toEqual([]);
    expect(submissions).toEqual([{ text: '[图片 #1]\n!ls', images: [] }]);
  });

  it('暂存图归属律·回搜采编提交含命令样字面的史目：带图草稿下 ctrl+r 采编 `[图片 #1]\\n/nosuchcmd` → Enter → 提交前门不按原稿暂存图剥占位误判为未知命令（R55 改走 ctrl+r）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n/nosuchcmd'], onRecord: () => {} },
      lookupCommand: () => undefined,
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片 #1]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('nosuch');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n/nosuchcmd');
    io.emitInput('\r'); // 提交史目——前门不得把史目剥成 '/nosuchcmd' 拦下
    pump();
    expect(submissions).toEqual([{ text: '[图片 #1]\n/nosuchcmd', images: [] }]);
  });

  it('暂存图归属律 × R37 应答窗合流：带图草稿回搜采编 `[图片]\\n旧史` 后直接开应答窗 → 答完恢复采编稿、不把已弃原稿的图带回提交', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 草稿 [图片]
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('旧'); // 命中 '[图片 #1]\n旧史'
    clock.advance(1);
    pump();
    io.emitInput('\r'); // Enter 采编（不发 change 帧——开窗拍快照前须由归属律先结清）
    pump();
    const asked = backend.input('请确认');
    pump();
    io.emitInput('好\r');
    pump();
    await expect(asked).resolves.toBe('好');
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    clock.advance(1100); // R94（丙 B1 b）：应答 Enter 结算武装 1s 过渡守卫——过窗后再提交
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '[图片 #1]\n旧史', images: [] }]);
  });

  it('暂存图归属律·回搜采编史目贴新图后现文恰等带图原稿（Wave 1 三轮冷读阻断 #1；R55 改走 ctrl+r）：ctrl+v 与路径变体两路均只挂新图、原稿旧图随原稿弃', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clip-yield-eq-'));
    try {
      const file = join(dir, 'new.png');
      writeFileSync(file, PNG_BYTES);
      // 路一：ctrl+v
      {
        const submissions: PasteSubmission[] = [];
        let seq = 0;
        const { io, backend, clock, pump } = makeInteractive({
          history: { seed: ['史目'], onRecord: () => {} },
          clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
          imageIntake: () => [refBlock(++seq)],
          onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
        });
        io.emitInput('史目');
        pump();
        io.emitInput('\x01'); // 行首插图 → '[图片 #1]\n史目'
        io.emitInput('\x16'); // 图 1
        await flushMicrotasks();
        pump();
        expect(draftTextOf(backend)).toBe('[图片 #1]\n史目');
        io.emitInput('\x12'); // ctrl+r 回搜
        clock.advance(1);
        io.emitInput('史');
        clock.advance(1);
        pump();
        io.emitInput('\r'); // 采编 → '史目'
        pump();
        expect(draftTextOf(backend)).toBe('史目');
        io.emitInput('\x01'); // 行首插图 → 现文恰成 '[图片 #1]\n史目'（等于原稿全文）
        io.emitInput('\x16'); // 贴图 2
        await flushMicrotasks();
        pump();
        expect(draftTextOf(backend)).toBe('[图片 #1]\n史目');
        io.emitInput('\r');
        pump();
        expect(submissions).toEqual([{ text: '史目', images: [refBlock(2)] }]);
      }
      // 路二：路径变体面
      {
        const submissions: PasteSubmission[] = [];
        let seq = 0;
        const { io, backend, clock, pump } = makeInteractive({
          history: { seed: ['史目'], onRecord: () => {} },
          imageIntake: () => [refBlock(++seq)],
          onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
        });
        io.emitInput('史目');
        pump();
        io.emitInput('\x01');
        io.emitInput(`\x1b[200~${file}\x1b[201~`); // 图 1 → '[图片 #1]\n史目'
        pump();
        expect(draftTextOf(backend)).toBe('[图片 #1]\n史目');
        io.emitInput('\x12'); // ctrl+r 回搜
        clock.advance(1);
        io.emitInput('史');
        clock.advance(1);
        pump();
        io.emitInput('\r'); // 采编 → '史目'
        pump();
        expect(draftTextOf(backend)).toBe('史目');
        io.emitInput('\x01');
        io.emitInput(`\x1b[200~${file}\x1b[201~`); // 路径变体贴图 2 → '[图片 #1]\n史目'
        pump();
        io.emitInput('\r');
        pump();
        expect(submissions).toEqual([{ text: '史目', images: [refBlock(2)] }]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('暂存图归属律·含字面 `[图片 #1]` 史目的离场归稿帧（Wave 1 三轮冷读阻断 #2；R55 射界注：非空带图草稿聚焦 ctrl+r→Esc 还原）保留原稿暂存图', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n旧史'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('原稿');
    pump();
    io.emitInput('\x16'); // → '原稿\n[图片 #1]'
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜
    clock.advance(1);
    io.emitInput('旧'); // 预览 '[图片 #1]\n旧史'
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n旧史');
    io.emitInput('\x1b'); // Esc 取消回搜 → 还原 '原稿\n[图片 #1]'
    clock.advance(100);
    pump();
    expect(draftTextOf(backend)).toBe('原稿\n[图片 #1]');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '原稿', images: [refBlock(1)] }]);
  });

  it('Wave 2 二轮冷读 #4（R55 改走 ctrl+r 回搜路）：带图原稿 → ctrl+r 预览史目 → Esc 取消还原原稿 → 原稿暂存图幸存、undo 不退回未采编史目', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['未采编史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('原稿');
    pump();
    io.emitInput('\x16'); // ctrl+v 贴图 → '原稿\n[图片 #1]'
    await flushMicrotasks();
    pump();
    expect(draftTextOf(backend)).toBe('原稿\n[图片 #1]');
    expect(stagedCountOf(backend)).toBe(1);
    // ctrl+r 预览 '未采编史目' → Esc 取消还原带图原稿
    io.emitInput('\x12');
    clock.advance(1);
    io.emitInput('未采');
    clock.advance(1);
    pump();
    expect(draftTextOf(backend)).toBe('未采编史目');
    io.emitInput('\x1b'); // Esc
    escapePump(clock);
    pump();
    expect(draftTextOf(backend)).toBe('原稿\n[图片 #1]');
    expect(stagedCountOf(backend)).toBe(1);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '原稿', images: [refBlock(1)] }]);
  });

  it('暂存图归属律·满帽原稿回搜采编异文史目贴新图（Wave 1 三轮冷读须修 #3；R55 改走 ctrl+r + R67 编号形）：旧 4 图随原稿弃、只挂新图 5', async () => {
    const max = 4; // PASTE_IMAGE_MAX_STAGED
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const fourMarkers = Array.from({ length: max }, (_, i) => `[图片 #${i + 1}]`).join('\n');
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['[图片 #1]\n异文史目'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(++seq)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    for (let i = 0; i < max; i += 1) {
      io.emitInput('\x16');
      await flushMicrotasks();
      pump();
    }
    expect(draftTextOf(backend)).toBe(fourMarkers);
    expect(stagedCountOf(backend)).toBe(max);
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('异文');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编——未回到原稿，满帽 4 图随原稿离场清账
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n异文史目');
    expect(stagedCountOf(backend)).toBe(0);
    io.emitInput('\x16'); // 贴第 5 张（不被原稿满帽误拒）
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '异文史目', images: [refBlock(5)] }]);
  });

  it('暂存图归属律·满帽原稿回搜采编同文史目后贴图（R55 射界——全文相等判归稿、原稿图保留）：帽 4 已满第 5 张静默拒', async () => {
    const max = 4;
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const fourMarkers = Array.from({ length: max }, (_, i) => `[图片 #${i + 1}]`).join('\n');
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: [fourMarkers], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(++seq)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    for (let i = 0; i < max; i += 1) {
      io.emitInput('\x16');
      await flushMicrotasks();
      pump();
    }
    io.emitInput('\x12'); // ctrl+r 回搜
    clock.advance(1);
    io.emitInput('#4');
    clock.advance(1);
    pump();
    io.emitInput('\r'); // 采编——史目全文恰等原稿 → 归稿判（图保留）
    pump();
    expect(stagedCountOf(backend)).toBe(max);
    io.emitInput('\x16'); // 第 5 张——满帽静默拒（原稿 4 图仍在账——与原稿直贴第 5 张同判）
    await flushMicrotasks();
    pump();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(1), refBlock(2), refBlock(3), refBlock(4)] }]);
  });

  it('占位行之后起手的逃逸稿：`[图片]` + 换行 + ` /vim` 与 ` !cmd` 不视为命令——整稿送模型（Wave 1a 冷读闸第二轮——修前红：旗算在原稿而执行路读净稿，门放行后仍当命令执行 / 直跑 shell）', async () => {
    const runs: string[] = [];
    const shells: string[] = [];
    const texts: string[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      localCommands: [{ name: 'vim', description: '受控探针', run: () => runs.push('vim') }],
      runDirectShell: (command) => shells.push(command),
      onSubmit: (_sessionId, text) => texts.push(text),
    });
    io.emitInput('\x16'); // 图 → 占位行
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a'); // ctrl+j 换行
    io.emitInput(' /vim');
    pump();
    io.emitInput('\r');
    pump();
    expect(runs).toEqual([]); // 修前红位：净稿 ` /vim` 被当命令执行
    expect(texts[0]).toBe('/vim'); // 字面文本送模型（提交文去首空白——与原稿逃逸形同归）
    io.emitInput('\x16'); // 再贴一张
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a');
    io.emitInput(' !echo hi');
    pump();
    io.emitInput('\r');
    pump();
    expect(shells).toEqual([]); // 修前红位：净稿 ` !echo hi` 直跑 shell
    expect(texts[1]).toBe('!echo hi');
  });

  it('占位行之后起头的 `!` 直达稿：footer shell 态与 Tab 排除位同读净稿（Wave 1a 冷读闸第二轮——修前读原稿：footer 不显 shell 态而 Tab 走提交直跑 shell，与 Enter 路终点不一致）', async () => {
    const shells: string[] = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      runDirectShell: (command) => shells.push(command),
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
    });
    io.emitInput('\x16'); // 图 → 占位行
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a');
    io.emitInput('!echo hi');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n!echo hi');
    expect(io.bytes).toContain('shell'); // 修前红位：读原稿首字符 `[` → 态关
    shells.length = 0;
    io.emitInput('\t'); // 闲态无排队的直达稿——Tab 无效（稿保留）
    pump();
    expect(shells).toEqual([]); // 修前红位：Tab 走提交 → 直跑 shell
    expect(draftTextOf(backend)).toBe('[图片 #1]\n!echo hi');
    io.emitInput('\r');
    pump();
    expect(shells).toEqual(['echo hi']); // Enter 路照旧直达——两键终点一致
  });

  it('占位行 + 空行逃逸稿：`[图片]\\n\\n/vim` 送模型、`[图片]\\n\\n!echo hi` 不进 shell 且 footer shell 态与 Tab 排除位同判非直达（Wave 1b 冷读闸乙-2 修前红）', async () => {
    const runs: string[] = [];
    const shells: string[] = [];
    const submissions: PasteSubmission[] = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      localCommands: [{ name: 'vim', description: '受控探针', run: () => runs.push('vim') }],
      lookupCommand: (name) => (name === 'vim' ? { name, handler: () => undefined } : undefined),
      runDirectShell: (command) => shells.push(command),
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读', sandboxDanger: false }),
        cwdLabel: () => 'w',
      },
    });
    // ① `[图片]\n\n/vim`：前导空行逃逸——不作命令执行、不进提交前门，送模型
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a\x0a/vim');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n\n/vim');
    io.emitInput('\r');
    pump();
    expect(runs).toEqual([]); // 修前红：splitImageMarkerLines 折叠前导空行成 `/vim` 当命令执行
    expect(submissions[0]).toEqual({ text: '/vim', images: [refBlock(1)] });

    // ② `[图片]\n\n!echo hi`：footer shell 态关闭 + Tab 不排除（直接提交送模型）+ 不进直达 shell
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.bytes = '';
    io.emitInput('\x0a\x0a!echo hi');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n\n!echo hi');
    expect(io.bytes).not.toContain('shell'); // 修前红：折叠后 startsWith('!') → footer 误亮 shell 态
    io.emitInput('\t'); // Tab 在逃逸稿上是普通提交键（不排除）
    pump();
    expect(shells).toEqual([]); // 不进直达 shell
    expect(draftTextOf(backend)).toBe(''); // Tab 已提交清稿（修前红：被 Tab 排除、稿残留）
    expect(submissions[1]).toEqual({ text: '!echo hi', images: [refBlock(1)] });

    // ③ Enter 路 `[图片]\n\n!echo hi` 同判逃逸（不进 shell、送模型）
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a\x0a!echo hi');
    pump();
    io.emitInput('\r');
    pump();
    expect(shells).toEqual([]);
    expect(submissions[2]).toEqual({ text: '!echo hi', images: [refBlock(1)] });
  });

  it('占位行删除身份对账（57 轮件③修B——修前红：FIFO 取首错挂）：删首个占位行 → 幸存占位挂幸存图', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0; // 逐贴产异图（占位行 0 ↔ 图 1、占位行 1 ↔ 图 2——删谁可分辨）
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 占位行 0
    await flushMicrotasks();
    io.emitInput('\x16'); // 图 2 → 占位行 1（光标驻行 1 尾）
    await flushMicrotasks();
    pump();
    io.emitInput('\x1b[A'); // ↑：多行稿视觉行上移（非历史回溯——光标不在首视觉行）
    io.emitInput('\x01'); // ctrl+a 行首
    io.emitInput('\x0b'); // ctrl+k 删至行尾——行 0 占位文本整删（残空行）
    pump();
    io.emitInput('\r');
    pump();
    // 修前红位：consumeStagedImages FIFO 取首——markerCount=1 恒挂图 1（被删的恰是图 1 的占位、图 2 被弃）
    expect(submissions).toEqual([{ text: '', images: [refBlock(2)] }]);
  });

  it('占位行删除身份对账·对拍锁：删次占位行 → 首图随行（FIFO 与对账两形同果——行为锁）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 → 占位行 0
    await flushMicrotasks();
    io.emitInput('\x16'); // 图 2 → 占位行 1（光标驻行 1 尾——恰在删除位）
    await flushMicrotasks();
    pump();
    io.emitInput('\x01'); // ctrl+a 行首（行 1）
    io.emitInput('\x0b'); // ctrl+k 删至行尾——行 1 占位文本整删（残空行）
    pump();
    io.emitInput('\r');
    pump();
    // 删的是图 2 的占位 → 图 1 随行（FIFO 旧形同果——本锁守住对账改造不翻此面）
    expect(submissions).toEqual([{ text: '', images: [refBlock(1)] }]);
  });

  it('占位行删除身份对账·不变锁：删非占位行（索引平移）→ 两图全保（对账不得误弹）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('x'); // 非占位文本行先行（行 0）
    io.emitInput('\x16'); // 图 1 → 占位行 1
    await flushMicrotasks();
    io.emitInput('\x16'); // 图 2 → 占位行 2（光标驻行 2 尾）
    await flushMicrotasks();
    pump();
    io.emitInput('\x1b[A');
    io.emitInput('\x1b[A'); // ↑×2：上移行 0（两度非首视觉行——纯移动零翻稿）
    io.emitInput('\x01'); // ctrl+a 行首
    io.emitInput('\x0b'); // ctrl+k 删至行尾——行 0 文本整删（残空行——两占位行索引平移）
    pump();
    io.emitInput('\r');
    pump();
    // 占位行全数幸存（仅索引平移）→ 两图全保（修前同果——锁对账零误弹）
    expect(submissions).toEqual([{ text: '', images: [refBlock(1), refBlock(2)] }]);
  });

  it('历史浏览态让位（57 轮闸 P1 + R55 导航闸）：非空带图草稿按 ↑ 不进入浏览态、图账完好（ctrl+r 让位由下条不变锁覆盖）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, pump } = makeInteractive({
      history: { seed: ['prev-entry'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // ctrl+v → 图 1 暂存 + [图片 #1] 占位入稿
    await flushMicrotasks();
    pump();
    io.emitInput('\x01'); // ctrl+a 行首
    io.emitInput('\x1b[A'); // R55：非空带图草稿 ↑ 不进浏览态——草稿与图账均不动
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]');
    expect(stagedCountOf(backend)).toBe(1);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(1)] }]);
  });

  it('回搜态让位不变锁（57 轮闸 P1 对拍）：ctrl+r 往返后图账幸存（既有承诺零漂移）', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, clock, pump } = makeInteractive({
      history: { seed: ['prev-entry'], onRecord: () => {} },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1 暂存 + 占位入稿
    await flushMicrotasks();
    pump();
    io.emitInput('\x12'); // ctrl+r 开搜（预览占据草稿——对账应让位）
    clock.advance(1);
    io.emitInput('prev'); // 搜索词（预览帧连翻——均在让位域）
    clock.advance(1);
    io.emitInput('\x1b'); // esc 收搜还原草稿
    escapePump(clock);
    pump();
    io.emitInput('\r');
    pump();
    // 不变式：回搜预览/还原非用户删稿——图账零漂移（对账注释②既有承诺，本锁成文）
    expect(submissions).toEqual([{ text: '', images: [refBlock(1)] }]);
  });

  it('手敲占位词面零误伤（暂存空不剥；R67 无号 `[图片]` 恒作普通文本）：无图提交原文直通，带图混排 `[图片]` 亦不剥', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('[图片]\r');
    pump();
    expect(submissions[0]).toEqual({ text: '[图片]', images: [] }); // 无号 `[图片]` 恒作普通文本
    io.emitInput('[图片 #1]\r');
    pump();
    expect(submissions[1]).toEqual({ text: '[图片 #1]', images: [] }); // 暂存空：有号手敲亦不剥
    // R67 延伸：带真图时同稿手敲无号 `[图片]` 维持普通文本不计不剥
    io.emitInput('\x16'); // 真图 → `[图片 #1]`
    await flushMicrotasks();
    pump();
    io.emitInput('\x0a[图片]');
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n[图片]');
    io.emitInput('\r');
    pump();
    expect(submissions[2]).toEqual({ text: '[图片]', images: [refBlock(1)] });
  });

  it('R67 多图编号与删首重标：贴两图得 `[图片 #1]` / `[图片 #2]`；删首占位 → 暂存账长度 1 且余占位重编 `#1`', async () => {
    const submissions: PasteSubmission[] = [];
    let seq = 0;
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(++seq)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 图 1
    await flushMicrotasks();
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]');
    io.emitInput('\x16'); // 图 2
    await flushMicrotasks();
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n[图片 #2]');
    // 移至首行末并 ctrl+u 删首占位行，再退格合并首空行 → 余占位自动重编为 `[图片 #1]`
    io.emitInput('\x1b[A'); // ↑ 到第 0 行
    io.emitInput('\x05'); // ctrl+e 行尾
    io.emitInput('\x15'); // ctrl+u 删 `[图片 #1]` → 剩 `\n[图片 #2]`，同时差分弹出图 1 并重编 `#2` → `#1`
    pump();
    expect(stagedCountOf(backend)).toBe(1);
    expect(draftTextOf(backend)).toBe('\n[图片 #1]');
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '', images: [refBlock(2)] }]);
  });

  it('seam 缺席 = 功能关：ctrl+v 不劫不炸，编辑器打字/提交零扰动', async () => {
    const { io, calls, pump } = makeInteractive();
    io.emitInput('\x16');
    await flushMicrotasks();
    io.emitInput('hi\r');
    pump();
    expect(io.bytes).not.toContain('[图片 #1]');
    expect(calls.submitted).toEqual([['s1', 'hi']]);
  });

  it('受理拒（ctrl+v 路 = 显式图片意图）：error 瞬时行呈报 + 稿面零占位', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => {
        throw new Error('当前模型不支持图片输入');
      },
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    expect(io.bytes).toContain('图片未附加'); // foldErrorText 折面回执（前缀断言——词面整句不断言）
    expect(io.bytes).not.toContain('[图片 #1]'); // 受理拒零入稿
    io.emitInput('文字\r');
    pump();
    expect(submissions).toEqual([{ text: '文字', images: [] }]);
  });

  it('路径变体面（normalize_pasted_path）：bracketed paste 恰为在场图片绝对路径 → 转附件占位（路径文本不入稿）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clip-path-'));
    try {
      const file = join(dir, 'shot.png');
      writeFileSync(file, PNG_BYTES);
      const intakeCalls: ClipboardImagePayload[] = [];
      const submissions: PasteSubmission[] = [];
      const { io, pump } = makeInteractive({
        imageIntake: (images) => {
          intakeCalls.push(...images);
          return [refBlock(3)];
        },
        onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      });
      io.emitInput(`\x1b[200~${file}\x1b[201~`);
      pump();
      expect(io.bytes).toContain('[图片 #1]'); // 已转占位
      expect(io.bytes).not.toContain(file); // 路径文本不入稿
      io.emitInput('\r');
      pump();
      expect(intakeCalls).toEqual([{ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }]); // 受理缝收到文件载荷
      expect(submissions).toEqual([{ text: '', images: [refBlock(3)] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('路径变体面：file:// URL 形同转（fileURLToPath 归一）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clip-path-'));
    try {
      const file = join(dir, 'shot.jpeg');
      writeFileSync(file, PNG_BYTES);
      const submissions: PasteSubmission[] = [];
      const { io, pump } = makeInteractive({
        imageIntake: () => [refBlock(4)],
        onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      });
      io.emitInput(`\x1b[200~file://${file}\x1b[201~`);
      pump();
      expect(io.bytes).toContain('[图片 #1]');
      io.emitInput('\r');
      pump();
      expect(submissions).toEqual([{ text: '', images: [refBlock(4)] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('路径变体面拒形静默回退：缺席路径不转（原文本粘贴旧行为零漂移）', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      imageIntake: () => [refBlock(5)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    const absent = join(tmpdir(), 'clip-absent-图', 'nope.png');
    io.emitInput(`\x1b[200~${absent}\x1b[201~`);
    pump();
    expect(io.bytes).not.toContain('[图片 #1]');
    expect(io.bytes).toContain(absent); // 原文本入稿（旧行为）
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: absent, images: [] }]);
  });

  it('ask 应答窗让位（两路同判）：应答期 ctrl+v 与图片路径粘贴都归应答车道——占位零劫持', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clip-ask-'));
    try {
      const file = join(dir, 'ask.png');
      writeFileSync(file, PNG_BYTES);
      const { io, backend, pump } = makeInteractive({
        clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
        imageIntake: () => [refBlock(6)],
      });
      const asked = backend.input('哪个文件？');
      pump();
      io.emitInput('\x16'); // ctrl+v 应答期让位
      await flushMicrotasks();
      io.emitInput(`\x1b[200~${file}\x1b[201~`); // 路径粘贴应答期让位——路径文本本体就是应答
      pump();
      io.emitInput('\r');
      pump();
      await expect(asked).resolves.toBe(file); // 应答 = 路径原文（未被劫转附件）
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('读链回执期 ask 竞窗（冷读闸 P3①——修前红）：挂起读期开应答窗 → 回执静默弃（应答稿零占位、暂存零污染后续稿）', async () => {
    const submissions: PasteSubmission[] = [];
    let resolveRead: ((payload: ClipboardImagePayload | null) => void) | undefined;
    const { io, backend, pump } = makeInteractive({
      // 手持回执（生产 2s 读窗内开 ask 的现实场景——run 期贴图应答「哪个文件？」）
      clipboardImageReader: () =>
        new Promise<ClipboardImagePayload | null>((resolve) => {
          resolveRead = resolve;
        }),
      imageIntake: () => [refBlock(9)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 触发挂起读（回执由测试手持——竞窗在飞位）
    const asked = backend.input('哪个文件？'); // 读在飞期开 ask 窗
    pump();
    resolveRead!({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' });
    await flushMicrotasks();
    pump();
    expect(io.bytes).not.toContain('[图片 #1]'); // 回执竞窗静默弃——应答稿零占位污染
    io.emitInput('文字应答\r');
    pump();
    await expect(asked).resolves.toBe('文字应答'); // 应答原文干净（无字面占位）
    io.emitInput('后续稿\r'); // 暂存未入（弃在入栈前）——后续提交零陈图
    pump();
    expect(submissions).toEqual([{ text: '后续稿', images: [] }]);
  });

  it('每消息累积 4 图帽（冷读闸 P3②——修前红）：第 5 张 ctrl+v notify 拒 + 变体面超帽静默回退原文本（恰 4 图随行）', async () => {
    const submissions: PasteSubmission[] = [];
    const dir = mkdtempSync(join(tmpdir(), 'clip-cap-'));
    try {
      const file = join(dir, 'over.png');
      writeFileSync(file, PNG_BYTES);
      const { io, pump } = makeInteractive({
        clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
        imageIntake: () => [refBlock(1)],
        onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      });
      for (let i = 0; i < 4; i += 1) {
        io.emitInput('\x16');
        await flushMicrotasks();
      }
      pump();
      io.emitInput('\x16'); // 第 5 张——累积超帽（受理链单次调用帽拦不住的形）
      await flushMicrotasks();
      pump();
      expect(io.bytes).toContain('图片未附加'); // 显式意图拒形呈报（受理拒同姿态——前缀断言律）
      // 变体面超帽——静默回退原文本粘贴。粘贴体带前导换行：回退插入位在光标
      // （恰在第 4 条占位行尾），前导换行使路径独占新行——不与占位熔接成非独占
      // 行（熔接形不计占位、按取小律挂 3 图，另行合理非本测意图）。长路径接排
      // 在占位行后被视口折行，回退真值由提交侧断言。
      io.emitInput(`\x1b[200~\n${file}\x1b[201~`);
      pump();
      io.emitInput('\r');
      pump();
      // 四占位剥除 + 路径文本保留 + 恰 4 图随行（帽语义 = webui「每消息恒 ≤4」对齐）
      expect(submissions).toEqual([{ text: file, images: [refBlock(1), refBlock(1), refBlock(1), refBlock(1)] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('win32 读链显式回执（56 轮件 1a——修前红：静默空集零回执）：seam 回词 → notify info + 读器零调用 + 零占位', async () => {
    // 修前红锚：win32 平台 planClipboardImageReads 空集 → reader() 微任务后归
    // null 四静默形——用户按键如泥牛入海；显式化后 spawn 前即知不支持，info
    // 回执词落屏（回执词真源 = CLIPBOARD_IMAGE_UNSUPPORTED_TEXT 常量单源）
    const reads: number[] = [];
    const { io, pump } = makeInteractive({
      // 桩缝回非 null 词（真值面 darwin 上不可达 win32 分支——seam 注入替真平台）
      clipboardImageUnsupportedReason: () => CLIPBOARD_IMAGE_UNSUPPORTED_TEXT,
      clipboardImageReader: async () => {
        reads.push(1); // 若被调用即败（不支持判定先于读链——零 spawn 零读）
        return { data: PNG_BYTES.toString('base64'), mimeType: 'image/png' };
      },
      imageIntake: () => [refBlock(1)],
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    expect(io.bytes).toContain(CLIPBOARD_IMAGE_UNSUPPORTED_TEXT); // info 级显式呈报（回执词面常量单源）
    expect(reads).toHaveLength(0); // 判定先于读链——读器零调用（不支持平台不起子进程）
    expect(io.bytes).not.toContain('[图片 #1]'); // 零入稿
  });

  it('路径变体面 ~ 短写展开全链（56 轮件 1b——修前红：ENOENT 静默拒不转占位）：HOME 桩位真 PNG 转占位；缺席 ~ 路径回退原词面', async () => {
    // POSIX os.homedir 调时读 $HOME 现值——vi.stubEnv 桩主目录（测试跨平台零真 home 依赖）
    const dir = mkdtempSync(join(tmpdir(), 'clip-tilde-'));
    vi.stubEnv('HOME', dir);
    try {
      writeFileSync(join(dir, 'shot.png'), PNG_BYTES);
      const submissions: PasteSubmission[] = [];
      const { io, pump } = makeInteractive({
        imageIntake: () => [refBlock(8)],
        onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
      });
      io.emitInput('\x1b[200~~/shot.png\x1b[201~');
      pump();
      expect(io.bytes).toContain('[图片 #1]'); // 修前红位：~ 不展开 → stat 缺席静默拒，原词入稿无占位
      io.emitInput('\r');
      pump();
      expect(submissions).toEqual([{ text: '', images: [refBlock(8)] }]);
      // 缺席形：展开后文件不在场 → 静默回退原文本粘贴（~ 原词零改写入稿）
      io.emitInput('\x1b[200~~/absent.png\x1b[201~');
      pump();
      io.emitInput('\r');
      pump();
      expect(submissions[1]).toEqual({ text: '~/absent.png', images: [] }); // 暂存首提交已清账——次提交零陈图
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('占位+斜杠命令混合稿（56 轮件 1d 现状锁）：本地命令腿——斜杠行按命令分诊终局 + 暂存图随命令形弃 + 清账不跨稿', async () => {
    const runs: string[] = [];
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      localCommands: [{ name: 'vim', description: '模态编辑开关（测试注入探针）', run: () => runs.push('vim') }],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16'); // 贴图——占位行入稿
    await flushMicrotasks();
    io.emitInput('\n/vim\r'); // 混合稿：占位行 + 换行 + 斜杠行 → 提交
    pump();
    // 现状定谳（锁）：consumeStagedImages 先剥占位（净稿 '/vim'）→ 本地命令
    // 终局消费——命令本体执行；命令形吞稿路径图一并弃（onSubmit 零达——
    // 与 /exit 同律「命令不兜底进模型消息」，图随稿弃属可接受形）
    expect(runs).toEqual(['vim']);
    expect(submissions).toEqual([]);
    io.emitInput('后续稿\r'); // 暂存已清账——后续提交零陈图错挂
    pump();
    expect(submissions).toEqual([{ text: '后续稿', images: [] }]);
  });

  it('占位+斜杠命令混合稿（56 轮件 1d）：未注册 / 词——lookupCommand 注入缺席 = R06 门缺席的旧兜底腿（剥占位净稿随图上行）；注入在场翻档见「提交前门 R06」组', async () => {
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(2)],
      dispatchCommand: async () => false, // 未注册词——通道命令柄不识，兜底进模型消息
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('\x16');
    await flushMicrotasks();
    io.emitInput('\n/unregistered\r');
    pump();
    await flushMicrotasks(); // dispatchCommand 异步 .then 续链（微任务界冲净）
    pump();
    // 现状定谳（锁）：兜底是模型消息形——图不弃（净稿 '/unregistered' + 图随行）
    expect(submissions).toEqual([{ text: '/unregistered', images: [refBlock(2)] }]);
  });

  it('占位+斜杠命令混合稿的等回声预置门净稿化（63 轮件 G——修前红：原始 line0 占位词面漏判斜杠 → awaitingEcho 误置、命令族零回声块无复位源 → 空态引导压到次键）', async () => {
    // 判据位与执法消费位同源（61 轮件 C 谱——本笔是该谱在回声预置面的对齐）：
    // 预置门斜杠判据须看剥占位后的净稿首行——与提交位 handleSubmit 同稿面
    // （consumeStagedImages 剥 `[图片]` 占位 → dispatchCommand 按净稿分发）。
    // 「[图片] + 换行 + /help」混合稿 enter 时刻原始 line0 是占位词面非斜杠，
    // 旧直判据此误置 awaitingEcho；命令族本地终局消费零用户块回声——抑制位
    // 无复位源（settle 需对话块 >0、非空稿键入才清），空态引导被压到次键。
    const dispatched: string[] = [];
    const { io, calls, pump } = makeInteractive(
      {
        clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
        imageIntake: () => [refBlock(11)],
        dispatchCommand: async (input) => {
          dispatched.push(input);
          return true; // 已注册并受理——本地终局消费（命令形吞稿零兜底）
        },
      },
      GUIDE_ROWS, // 14 行屏——转录区容得下 5 行空态引导（门控语义可观测形）
    );
    io.emitInput('\x16'); // ctrl+v → 图暂存 + [图片] 占位行入稿（空稿独占）
    await flushMicrotasks(); // 读器 promise 链回执
    io.emitInput('\n/help\r'); // 混合稿：占位行 + 换行 + 斜杠命令行 → 提交
    pump();
    expect(dispatched).toEqual(['/help']); // 命令按剥占位净稿分发（防空洞断言——提交确达命令柄）
    expect(calls.submitted).toEqual([]); // 受理形终局消费——不兜底进模型消息（/exit 同律）
    expect(io.bytes).toContain('输入消息开始对话'); // 修前红位：预置门未误置——命令清稿后引导即复现（非等回声窗）
  });

  it('提交入史净稿律（56 轮件 1e——修前红：占位词面原样入册）：↑ 召回回灌净稿无占位 + image-only 不入册 + 手敲零误伤', async () => {
    // 判据（重发即真值）：历史条目语义 = 可重发的真值稿——图不随史重建（暂存
    // 不入册），召回回灌若带字面 `[图片]` 行则重发时 resend 幻影占位文本（暂存
    // 空不剥 → 原文直通模型）。故有暂存时入史 = 剥占位净稿；无暂存恒等（手敲
    // 零误伤既有律不动）
    const records: string[] = [];
    const submissions: PasteSubmission[] = [];
    const { io, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(3)],
      history: { seed: [], onRecord: (text) => records.push(text) },
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张');
    io.emitInput('\x16'); // 占位行随稿（raw 稿 = 看这张\n[图片]）
    await flushMicrotasks();
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(3)] }]); // 提交流恒原稿剥占位（54D 既有）
    expect(records).toEqual(['看这张']); // 修前红位：镜像钩原样收「看这张\n[图片]」——净稿化后占位不入册
    io.bytes = '';
    io.emitInput('\x1b[A'); // ↑ 召回最近史目
    pump();
    expect(io.bytes).toContain('看这张'); // 回灌净稿在场
    expect(io.bytes).not.toContain('[图片 #1]'); // 召回稿零占位残骸（重发即真值——无幻影占位文本）
    io.emitInput('\x1b[B'); // ↓ 回今态清框
    pump();
    io.emitInput('\x16'); // image-only 稿（占位独占）
    await flushMicrotasks();
    io.emitInput('\r');
    pump();
    expect(submissions[1]).toEqual({ text: '', images: [refBlock(3)] }); // image-only 合法提交（54D 既有）
    expect(records).toHaveLength(1); // 净稿空串不入册（空史目零意义——与 trim 空闸同语义）
    io.emitInput('[图片]\r'); // 手敲无号字面（R67 恒普通文本，不剥不入史变换）
    pump();
    expect(records).toEqual(['看这张', '[图片]']); // 恒等入册（手敲文本非占位代理——54D 零误伤律延伸到史面）
  });
});

/* ================= 切焦草稿分账（R35——07 §4.1 L253 批注，Wave 2 会话泳道） ================= */

describe('TuiBackend 切焦草稿分账（R35——07 §4.1 L253 批注：每会话各自保留草稿文本 / 光标位 / 暂存图）', () => {
  /** 光标读取（断言面——draftTextOf 同形结构化穿透） */
  const cursorOf = (backend: TuiBackend): { line: number; col: number } =>
    (
      backend as unknown as { editor: { model: { getCursor(): { line: number; col: number } } } }
    ).editor.model.getCursor();
  /** 暂存图账读取（结构化穿透——账面断言位） */
  const stagedOf = (backend: TuiBackend): readonly unknown[] =>
    (backend as unknown as { stagedImages: readonly unknown[] }).stagedImages;
  const flushMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const refBlock = (n: number): ImageRefContent => ({
    type: 'image-ref',
    ref: `sha256:${String(n).repeat(64)}`,
    mimeType: 'image/png',
    bytes: PNG_BYTES.length,
  });

  it('A 有稿切到 B 再切回：A 文本与光标位复原、B 为空稿（修前红：编辑器单例——A 稿被原样带到 B、切回时光标随 setText 归尾）', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('hello world');
    pump();
    expect(cursorOf(backend)).toEqual({ line: 0, col: 11 });
    io.emitInput('\x1b[D'); // ← 光标左移一格（col 11 → 10）
    pump();
    expect(cursorOf(backend)).toEqual({ line: 0, col: 10 });
    backend.onRepaint('s2', [], null); // 切焦权威信号——切到 B
    pump();
    expect(draftTextOf(backend)).toBe(''); // 修前红锚：B 内稿 = 'hello world'（A 稿串台）
    backend.onRepaint('s1', [], null); // 切回 A
    pump();
    expect(draftTextOf(backend)).toBe('hello world');
    expect(cursorOf(backend)).toEqual({ line: 0, col: 10 }); // 光标位复原（非归尾 11）
  });

  it('B 内 undo 不得召回 A 的稿（修前红：换稿 setText 推 undo——B 内 undo 召回 A 稿、enter 即误发 B）', () => {
    const { io, backend, calls, pump } = makeInteractive();
    io.emitInput('给 A 的半成品');
    pump();
    backend.onRepaint('s2', [], null);
    pump();
    expect(draftTextOf(backend)).toBe(''); // 修前红锚①：B 内稿 = A 稿串台
    io.emitInput('B 自己的字'); // B 内新编辑步（undo 栈顶 = B 的空稿）
    pump();
    io.emitInput('\x1bz'); // alt+z undo——只回 B 的空稿
    pump();
    expect(draftTextOf(backend)).toBe(''); // 修前红锚②：若 A 稿在 undo 链上即被召回
    io.emitInput('\x1bz'); // 再 undo——B 链已尽，仍不得越过会话界召回到 A 稿
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]);
  });

  it('A（稿带暂存图）→ B → A：文本 + 暂存图复原、提交图随行；B 内 undo 不召回 A 的图（修前红：换稿 setText 被判「可逆清稿帧」——A 图入单槽账清、切回读空账——图静默丢失）', async () => {
    const submissions: Array<{ text: string; images: readonly ImageRefContent[] | undefined }> = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张');
    io.emitInput('\x16'); // ctrl+v 贴图（光标后劈行独占）
    await flushMicrotasks();
    pump();
    const before = draftTextOf(backend);
    expect(before).toContain('[图片 #1]');
    expect(stagedOf(backend)).toHaveLength(1);
    backend.onRepaint('s2', [], null); // → B
    pump();
    expect(draftTextOf(backend)).toBe('');
    expect(stagedOf(backend)).toHaveLength(0); // B 的账空
    io.emitInput('\x1bz'); // B 内 undo——不得召回 A 的稿/图
    pump();
    expect(draftTextOf(backend)).toBe('');
    expect(stagedOf(backend)).toHaveLength(0);
    backend.onRepaint('s1', [], null); // → A
    pump();
    expect(draftTextOf(backend)).toBe(before); // 文本复原
    expect(stagedOf(backend)).toEqual([refBlock(1)]); // 修前红锚：修前切回账空（图入槽后被弃）
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]); // 与原稿直接提交同义
  });

  it('A 内 ctrl+c 清稿 → undo 仍复原 A 的图（切焦往返后同律——Wave 1a 清稿单槽锁在分账下维持）', async () => {
    const submissions: Array<{ text: string; images: readonly ImageRefContent[] | undefined }> = [];
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock(1)],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('看这张');
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    backend.onRepaint('s2', [], null);
    backend.onRepaint('s1', [], null); // 往返
    pump();
    io.emitInput('\x03'); // ctrl+c 清稿
    pump();
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bz'); // undo
    pump();
    expect(draftTextOf(backend)).toContain('[图片 #1]');
    expect(stagedOf(backend)).toEqual([refBlock(1)]);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '看这张', images: [refBlock(1)] }]);
  });

  it('清稿动作同步清账：A 有稿 → ctrl+c 清稿 → 切走 → 切回 = 空稿（不 resurrect 已清草稿）', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('将清');
    pump();
    io.emitInput('\x03');
    pump();
    backend.onRepaint('s2', [], null);
    backend.onRepaint('s1', [], null);
    pump();
    expect(draftTextOf(backend)).toBe('');
  });

  it('/new 形切焦（新会话首拉 repaint）：新会话空稿；切回旧会话草稿复原（旧会话不动——/sessions 可切回）', () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('旧会话草稿');
    pump();
    backend.onRepaint('s-new', [], null);
    pump();
    expect(draftTextOf(backend)).toBe('');
    backend.onRepaint('s1', [], null);
    pump();
    expect(draftTextOf(backend)).toBe('旧会话草稿');
  });

  it('会话删除同步清账：/sessions d 键删除回执 deleted → 该会话账条目随删 + 墓碑（其后切焦不为其存账）', async () => {
    const { io, backend, pump } = makeInteractive();
    io.emitInput('待删会话的稿');
    pump();
    backend.onRepaint('s2', [], null); // s1 稿入账
    pump();
    expect(draftTextOf(backend)).toBe('');
    const deleted: string[] = [];
    expect(
      backend.openSessions(
        [{ id: 's1', updatedAt: 1, active: false }],
        () => undefined,
        undefined,
        async (id) => {
          deleted.push(id);
          return { status: 'deleted' as const };
        },
      ),
    ).toBe(true);
    io.emitInput('\x18'); // ctrl+x（C0 0x18）——光标行进删除确认视图（R10 删除键迁 ctrl 系）
    io.emitInput('\r'); // 确认删除
    pump();
    await flushMicrotasks();
    expect(deleted).toEqual(['s1']);
    backend.onRepaint('s1', [], null); // 修前红锚：账未清即 resurrect '待删会话的稿'
    pump();
    expect(draftTextOf(backend)).toBe('');
  });

  it('应答窗草稿不属此车道：inputAsk 在场时切焦不动稿（R37 应答窗快照独立）', async () => {
    const { io, backend, pump } = makeInteractive();
    const p = backend.input('补充说明？');
    pump();
    io.emitInput('备注稿');
    pump();
    expect(draftTextOf(backend)).toBe('备注稿');
    backend.onRepaint('s2', [], null);
    pump();
    expect(draftTextOf(backend)).toBe('备注稿'); // 应答车窗内切焦——草稿车道一票让位
    io.emitInput('\r'); // 收窗（应答提交）
    pump();
    await expect(p).resolves.toBe('备注稿');
  });

  it('B2 R35×R37 探针 1：s1 开 inputAsk 期间切焦 s2 后答完（及 abort 回收半截），s2 保 s2 带图原稿、切回 s1 保 s1 带图原稿', async () => {
    const submissions: Array<{ sessionId: string; text: string; images: readonly ImageRefContent[] | undefined }> = [];
    let seq = 0;
    const { io, backend, pump } = makeInteractive({
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (sessionId, text, _opts, images) => submissions.push({ sessionId, text, images }),
    });
    // s1 备带图草稿（图 1）
    io.emitInput('s1草稿');
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    const s1Draft = draftTextOf(backend);
    expect(stagedOf(backend)).toEqual([refBlock(1)]);

    // 切到 s2 备带图草稿（图 2）
    backend.onRepaint('s2', [], null);
    pump();
    io.emitInput('s2草稿');
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    const s2Draft = draftTextOf(backend);
    expect(stagedOf(backend)).toEqual([refBlock(2)]);

    // 切回 s1 → s1 开 inputAsk → 应答期切焦 s2 → 答完
    backend.onRepaint('s1', [], null);
    pump();
    const p1 = backend.input('请答1');
    pump();
    backend.onRepaint('s2', [], null);
    pump();
    io.emitInput('回答1\r');
    pump();
    await expect(p1).resolves.toBe('回答1');
    // s2 仍保留 s2 草稿与图 2（不被 s1 覆毁）
    expect(draftTextOf(backend)).toBe(s2Draft);
    expect(stagedOf(backend)).toEqual([refBlock(2)]);

    // 切回 s1 → s1 仍保留 s1 草稿与图 1
    backend.onRepaint('s1', [], null);
    pump();
    expect(draftTextOf(backend)).toBe(s1Draft);
    expect(stagedOf(backend)).toEqual([refBlock(1)]);

    // 变体：s1 开 inputAsk 后切焦 s2 并 abort 回收半截 → 回收段归 s1、s2 原稿不动
    const ac = new AbortController();
    const p2 = backend.input('请答2', { signal: ac.signal });
    pump();
    io.emitInput('半截回复');
    pump();
    backend.onRepaint('s2', [], null);
    pump();
    ac.abort();
    await expect(p2).resolves.toBe('');
    expect(draftTextOf(backend)).toBe(s2Draft);
    expect(stagedOf(backend)).toEqual([refBlock(2)]);
    backend.onRepaint('s1', [], null);
    pump();
    expect(draftTextOf(backend)).toBe(`${s1Draft}\n\n> 请答2\n\n半截回复`);
    expect(stagedOf(backend)).toEqual([refBlock(1)]);
    io.emitInput('\r');
    pump();
    expect(submissions[0]).toEqual({
      sessionId: 's1',
      text: 's1草稿\n\n> 请答2\n\n半截回复',
      images: [refBlock(1)],
    });
  });

  it('B3 探针 2C（R55 改走 ctrl+r 回搜路）：带图草稿 → ctrl+r 开回搜 → 切焦往返 / 开应答窗再答完，恢复真实带图草稿且不变量 stagedImages.length <= markerCount 恒成立', async () => {
    const submissions: Array<{ text: string; images: readonly ImageRefContent[] | undefined }> = [];
    let seq = 0;
    const { io, backend, clock, pump } = makeInteractive({
      history: { seed: ['旧史目一', '旧史目二'], onRecord: () => undefined },
      clipboardImageReader: async () => ({ data: PNG_BYTES.toString('base64'), mimeType: 'image/png' }),
      imageIntake: () => [refBlock((seq += 1))],
      onSubmit: (_sessionId, text, _opts, images) => submissions.push({ text, images }),
    });
    io.emitInput('真实带图稿');
    io.emitInput('\x16');
    await flushMicrotasks();
    pump();
    const realDraft = draftTextOf(backend);
    expect(realDraft).toContain('[图片 #1]');
    expect(stagedOf(backend)).toEqual([refBlock(1)]);

    // R55：非空带图草稿 ↑ 不再入浏览——直接 ctrl+r 开回搜（预览让位）
    io.emitInput('\x12'); // ctrl+r 开回搜
    clock.advance(1);
    io.emitInput('旧史');
    clock.advance(1);
    pump();

    // 路径①：切焦 s2 再切回 s1 → 恢复真实带图草稿与图 1
    backend.onRepaint('s2', [], null);
    pump();
    expect(draftTextOf(backend)).toBe('');
    expect(stagedOf(backend)).toEqual([]);
    backend.onRepaint('s1', [], null);
    pump();
    expect(draftTextOf(backend)).toBe(realDraft);
    expect(stagedOf(backend)).toEqual([refBlock(1)]);
    const markerCountAfterSwitch = draftTextOf(backend)
      .split('\n')
      .filter((line) => line.trim() === '[图片 #1]').length;
    expect(stagedOf(backend).length).toBeLessThanOrEqual(markerCountAfterSwitch);

    // 路径②：同场景再次 ctrl+r 回搜 → 开 inputAsk → 答完 → 恢复真实带图草稿与图 1
    io.emitInput('\x12');
    clock.advance(1);
    io.emitInput('旧史');
    clock.advance(1);
    pump();
    const asked = backend.input('补充？');
    pump();
    io.emitInput('好了\r');
    pump();
    await expect(asked).resolves.toBe('好了');
    expect(draftTextOf(backend)).toBe(realDraft);
    expect(stagedOf(backend)).toEqual([refBlock(1)]);
    const markerCountAfterAsk = draftTextOf(backend)
      .split('\n')
      .filter((line) => line.trim() === '[图片 #1]').length;
    expect(stagedOf(backend).length).toBeLessThanOrEqual(markerCountAfterAsk);

    // 提交验证：与真实带图稿直提同义（R94 丙 B1 b：应答 Enter 结算武装 1s 过渡守卫——过窗后再提交）
    clock.advance(1100);
    io.emitInput('\r');
    pump();
    expect(submissions).toEqual([{ text: '真实带图稿', images: [refBlock(1)] }]);
  });
});

/* ================= esc esc 回溯（R10——07 §4.1 L245 翻档注；codex app_backtrack.rs） ================= */

describe('TuiBackend esc esc 回溯（R10——07 §4.1 L245 翻档注：闲态空稿首 Esc prime + 二击开 /history 进 fork 选择态）', () => {
  const ESC = '\x1b';
  /** 两问史（seq 在场——fork 锚判据） */
  const HISTORY: AgentMessage[] = [
    { role: 'user', content: '第一问', timestamp: 1, seq: 3 } as unknown as AgentMessage,
    { role: 'assistant', content: [{ type: 'text', text: '第一答' }], timestamp: 2 } as unknown as AgentMessage,
    { role: 'user', content: '第二问', timestamp: 3, seq: 7 } as unknown as AgentMessage,
  ];

  /**
   * rig：dispatchCommand 捕获 + 在 dispatch 内模拟核侧 /history handler（拉投影 → 扇出 openHistory 携
   * fork 回调）；footer 在场（教学位提示承载面）。esc() = 发裸 ESC 并推过 lone-ESC 判定窗
   * （escapeWindowMs + 1——键事件才到达）。
   */
  function backtrackRig(options: { historyRegistered?: boolean } = {}) {
    const dispatched: string[] = [];
    let backend!: TuiBackend;
    const rig = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      lookupCommand: (name) =>
        name === 'history' && options.historyRegistered !== false
          ? { name, handler: () => undefined, aliases: [], hidden: false }
          : undefined,
      dispatchCommand: async (input) => {
        dispatched.push(input);
        // 核侧扇出（fork 回调在场——/history 焦点路；回执形按契约 Promise）
        backend.openHistory(SESSION, HISTORY, async () => ({ status: 'failed' as const }));
        return true;
      },
    });
    backend = rig.backend;
    const esc = (): void => {
      rig.io.emitInput(ESC);
      rig.clock.advance(31);
    };
    return { ...rig, dispatched, esc };
  }

  it('闲态空稿首 Esc 置 prime：footer 教学位换「再按 esc 编辑上一条消息」；二击 = 派发 /history 且副屏开（修前红：闲态 Esc 零动作——无提示无派发）', () => {
    const { io, backend, dispatched, esc } = backtrackRig();
    esc();
    expect(stripAnsi(io.bytes)).toContain('再按 esc 编辑上一条消息'); // 教学位提示
    expect(dispatched).toEqual([]); // 首击只 prime
    esc();
    expect(dispatched).toEqual(['/history']); // 二击派发
    expect(backend.lifecycle).toBe('suspended'); // 副屏开（主屏出屏）
  });

  it('二击后开屏即 fork 选择态：最近用户消息高亮 + 提示「浏览转录 · … ↵ 回溯」（openHistory 携 initialForkSelect——无需按 e）', async () => {
    const { io, esc } = backtrackRig();
    esc();
    esc();
    await Promise.resolve(); // dispatch 异步链
    await Promise.resolve();
    const text = stripAnsi(io.bytes);
    expect(text).toContain('浏览转录'); // 选择态提示换装（R183 页脚）
    expect(text).toContain('↵ 回溯');
    expect(text).not.toContain('e/esc 回溯'); // 非常态键面
    expect(text).toContain('第二问'); // 最近提问在屏
  });

  it('草稿非空不 prime（Esc 归编辑器——codex app_backtrack.rs:143-154 composer 非空不 prime）；忙态 Esc = 打断非 prime；/history 不在册不 prime 不虚报', () => {
    const draft = backtrackRig();
    draft.io.emitInput('有稿');
    draft.clock.advance(1);
    draft.io.bytes = '';
    draft.esc();
    expect(stripAnsi(draft.io.bytes)).not.toContain('再按 esc');
    draft.esc();
    expect(draft.dispatched).toEqual([]);
    // 忙态：Esc = 打断（不 prime）
    const busy = backtrackRig();
    busy.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    busy.esc();
    expect(busy.calls.interrupted).toEqual(['s1']);
    expect(busy.dispatched).toEqual([]);
    // /history 不在册（lookupCommand 回 undefined）：prime 不成立——不虚报提示
    const noHistory = backtrackRig({ historyRegistered: false });
    noHistory.esc();
    expect(stripAnsi(noHistory.io.bytes)).not.toContain('再按 esc');
  });

  it('prime 无时限（codex primed 布尔形）；其他键 / 稿件变更解除 prime——解除后再 Esc = 新 prime 非派发', () => {
    const { io, dispatched, esc, clock } = backtrackRig();
    esc();
    clock.advance(5_000); // 无时限——久置仍在 prime 态
    io.bytes = '';
    esc();
    expect(dispatched).toEqual(['/history']); // 久置后二击仍派发
    // 其他键解除：prime 后按非 Esc 键 → 再 Esc = 新 prime（不派发）
    const other = backtrackRig();
    other.esc();
    other.io.emitInput('\x1b[A'); // ↑（非 Esc）解除
    other.clock.advance(1);
    other.io.bytes = '';
    other.esc();
    expect(other.dispatched).toEqual([]); // 新 prime 非派发
    expect(stripAnsi(other.io.bytes)).toContain('再按 esc'); // 上击为新 prime（提示在场）
    // 稿件变更解除：prime 后输入首字素 → 提示退场；清稿后 Esc = 新 prime
    const typed = backtrackRig();
    typed.esc();
    typed.io.bytes = ''; // 清 prime 帧字节——只看输入后的帧
    typed.io.emitInput('字');
    typed.clock.advance(1);
    expect(stripAnsi(typed.io.bytes)).not.toContain('再按 esc'); // 提示随稿件变更退场
    typed.io.emitInput('\x7f'); // 退格清稿
    typed.clock.advance(1);
    typed.io.bytes = '';
    typed.esc();
    expect(typed.dispatched).toEqual([]); // 新 prime 非派发
  });

  it('M9 prime 解除完备性：经 agent_start→agent_end / inputAsk abort / openAskLayer abort 后单按 Esc 不跳 /history', async () => {
    // ① agent_start → agent_end
    const runRig = backtrackRig();
    runRig.esc(); // prime
    runRig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    runRig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true);
    runRig.esc(); // 应重 prime 而非直接跳 /history
    expect(runRig.dispatched).toEqual([]);

    // ② inputAsk 打开后 abort
    const askRig = backtrackRig();
    askRig.esc(); // prime
    const ac1 = new AbortController();
    const p1 = askRig.backend.input('问题？', { signal: ac1.signal });
    askRig.clock.advance(1);
    ac1.abort();
    await p1;
    askRig.esc(); // 应重 prime 而非直接跳 /history
    expect(askRig.dispatched).toEqual([]);

    // ③ openAskLayer（confirm）打开后 abort
    const layerRig = backtrackRig();
    layerRig.esc(); // prime
    const ac2 = new AbortController();
    const p2 = layerRig.backend.confirm('确认？', { signal: ac2.signal });
    layerRig.clock.advance(1);
    ac2.abort();
    await p2;
    layerRig.esc(); // 应重 prime 而非直接跳 /history
    expect(layerRig.dispatched).toEqual([]);
  });

  it('M9 forkSelectOnNextHistory 复位：dispatchCommand("/history") 返 false 未开回看器时，后续正常 /history 不误进 fork 选择态', async () => {
    let allowOpen = false;
    let backend!: TuiBackend;
    const rig = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
      lookupCommand: (name) => (name === 'history' ? { name, handler: () => undefined } : undefined),
      dispatchCommand: async () => {
        if (!allowOpen) return false;
        backend.openHistory(SESSION, HISTORY, async () => ({ status: 'failed' as const }));
        return true;
      },
    });
    backend = rig.backend;
    const esc = (): void => {
      rig.io.emitInput(ESC);
      rig.clock.advance(31);
    };
    esc();
    esc(); // 派发 /history，但返 false 未开屏
    await Promise.resolve();
    await Promise.resolve();
    // 随后正常打开 /history（非 esc esc）
    allowOpen = true;
    rig.io.bytes = '';
    backend.openHistory(SESSION, HISTORY, async () => ({ status: 'failed' as const }));
    rig.clock.advance(1); // 泵一帧（回看器首帧落屏）
    const text = stripAnsi(rig.io.bytes);
    expect(text).toContain('第一问'); // 回看器已开屏（断言面在场）
    expect(text).not.toContain('浏览转录');
    expect(text).toContain('e/esc 回溯');
  });
});

/* ================= TUI 模态编辑（39 池 P4·L——07 §4.1 R5 mode 域） ================= */

describe('TuiBackend 模态编辑（开关 / 指示词 / DECSCUSR / dd+yy+p 全链）', () => {
  /** DECSCUSR 序列（osc 件字节形真源的装配面消费锚） */
  const CURSOR_BAR = '\x1b[5 q';
  const CURSOR_BLOCK = '\x1b[2 q';
  const CURSOR_RESET = '\x1b[0 q';

  /** footer 注入形（行1 仪表槽可渲染——模态指示词的呈现位） */
  const footerRig = {
    footer: {
      tiers: () => ({ mode: 'Auto', thinking: null, sandbox: null, sandboxDanger: false }),
      cwdLabel: () => 'w',
    },
  };

  it('默认关零漂移锁：无指示词、零 DECSCUSR 字节、字素照入稿', () => {
    const { io, backend, calls, pump } = makeInteractive(footerRig);
    expect(backend.isModalEditing()).toBe(false);
    io.emitInput('x');
    pump();
    io.emitInput('\r'); // 提交取证——稿面 'x' 入册（零拦截的证据面）
    pump();
    expect(calls.submitted).toEqual([['s1', 'x']]);
    expect(io.bytes).not.toContain('-- 普通 --');
    expect(io.bytes).not.toContain('-- 插入 --');
    expect(io.bytes).not.toContain(CURSOR_BAR);
    expect(io.bytes).not.toContain(CURSOR_BLOCK);
  });

  it('开 = normal 态指示词 + SteadyBlock；i 进 insert 换词 + SteadyBar；esc 归 normal 换回', () => {
    const { io, backend, clock, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    pump();
    expect(io.bytes).toContain('-- 普通 --'); // 行1 第 2 位指示词
    expect(io.bytes).toContain(CURSOR_BLOCK); // normal = SteadyBlock
    io.emitInput('i');
    pump();
    expect(io.bytes).toContain('-- 插入 --');
    expect(io.bytes).toContain(CURSOR_BAR); // insert = SteadyBar
    io.emitInput('\x1b'); // 归 normal（lone-ESC 判定窗——escapePump 推进裁决）
    escapePump(clock);
    expect(io.bytes).toContain('-- 普通 --');
    expect(io.bytes).toContain(CURSOR_BLOCK);
    expect(io.bytes.match(/-- 普通 --/g)?.length).toBe(2); // 两度在场（开 + 归 normal）
  });

  it('pending 态指示词「-- 操作 --」+ 关闭复位缺省光标形', () => {
    const { io, backend, clock, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    io.emitInput('d'); // pending d（词面命令——非入稿）
    pump();
    expect(io.bytes).toContain('-- 操作 --'); // 指示词翻转（帧史含此前「普通」帧——词面区分态）
    io.emitInput('\x1b'); // 取消归 normal
    escapePump(clock);
    backend.setModalEditing(false); // 关——复位缺省光标形 + 指示词退役
    pump();
    expect(io.bytes).toContain(CURSOR_RESET);
    expect(backend.isModalEditing()).toBe(false);
  });

  it('dd + yy + p 全链（backend 集成）：normal 态命令编辑稿 + enter 提交携成稿', () => {
    const { io, backend, clock, calls, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    io.emitInput('i'); // 进 insert
    io.emitInput('aaa\nbbb'); // 两行稿（\n 走 ime 轨还是 text 轨均可入稿——换行入文）
    pump();
    io.emitInput('\x1b'); // 归 normal
    escapePump(clock);
    io.emitInput('gg'); // 跳首行
    io.emitInput('yy'); // 复制首行
    io.emitInput('p'); // 贴于行下
    pump();
    io.emitInput('\r'); // 提交
    pump();
    expect(calls.submitted).toEqual([['s1', 'aaa\naaa\nbbb']]); // 成稿全链（yy+p 行形贴）
  });

  it('normal 态拦截不夺既有键面：ctrl+c 生命线照旧打断（R26 六步序——忙态空稿腿）', () => {
    const { io, backend, calls, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true); // 忙态——空稿 ctrl+c 落中断腿
    io.emitInput('\x03'); // ctrl+c（normal 态在身）
    pump();
    expect(calls.interrupted).toEqual(['s1']); // 键路放行——生命线优先
    expect(calls.quit).toBe(0);
  });

  // 冷读闸 P1 回归锁（ask 应答车模态悬置）：应答车复用主编辑器（路由层④
  // 无条件落 editor.handleEvent）——模态 normal 态会把应答文本吃成命令。
  // 修前红实录：'yy' 入 pending 起动词、'答' 词面外静默丢、enter 提交空稿
  // → resolve('')——审批/提问生命线失能。开窗悬置 + 空队退役复装两对称位。
  it('模态开启期 ask 应答车全链（修前红：P1 应答文本被 normal 态吃成命令）：悬置应答 + 退役复装', async () => {
    const { io, backend, calls, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    pump();
    const p = backend.input('补充？');
    pump();
    io.emitInput('yy'); // 修前红位：normal 态吃成 pending——悬置后是应答稿字符
    io.emitInput('答\r'); // 应答收场
    pump();
    await expect(p).resolves.toBe('yy答'); // 修前红：resolve('')
    expect(calls.submitted).toEqual([]); // 应答车独占——零模型提交
    // 退役复装：空队退役位恢复模态（fresh normal 态）——'o' 是开行命令非入稿
    io.emitInput('ozz'); // o 开行进 insert（'o' 被命令面吃）、zz 入稿
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'zz']]); // 修前红（未复装形）：'ozz' 字面入稿
  });

  it('模态悬置随 FIFO 接续窗续悬置：两问链中窗照常应答，队列真空才复装', async () => {
    const { io, backend, pump } = makeInteractive(footerRig);
    backend.setModalEditing(true);
    pump();
    const p1 = backend.input('一？');
    pump();
    const p2 = backend.input('二？'); // 在飞问在场——入队候接（模态已悬置）
    io.emitInput('甲\r');
    pump();
    await expect(p1).resolves.toBe('甲');
    // 接续窗激活续悬置（恢复位只在空队退役）——第二问应答照旧零拦截
    io.emitInput('dw乙\r'); // 'dw' 修前红位：接续窗若复装即入 pending——续悬置则是应答稿
    pump();
    await expect(p2).resolves.toBe('dw乙');
    expect(backend.isModalEditing()).toBe(true); // 队列真空退役——模态复装
  });

  it('模态关闭期 ask 零悬置账：开关本关时开窗/收场不误开模态（悬置旗零残留）', async () => {
    const { io, backend, pump } = makeInteractive(footerRig);
    const p = backend.input('三？'); // 模态从未开——悬置旗恒 false
    pump();
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
    expect(backend.isModalEditing()).toBe(false); // 退役位不误开（旗零残留）
  });
});

/* ---------------- R26 Ctrl+C 三态 + Ctrl+D 两态（2026-12-02 TUI 对标 Codex 批——07 §4.1 L252/L253 翻档注） ---------------- */

describe('TuiBackend ctrl+c 六步分诊序（R26——对标 codex bottom_pane/mod.rs:1059-1096 + chatwidget/interaction.rs:674-738）', () => {
  /** 忙态置位（聚焦会话 agent_start——taskLine 忙态 + progressBusy） */
  const startRun = (backend: TuiBackend): void => {
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
  };

  it('⑤⑥ 闲态非空稿 → 清稿入史不打断不退出（无可见回执；↑ 可召回；清稿可撤销）', () => {
    const rig = makeInteractive();
    rig.io.emitInput('ab');
    rig.pump();
    rig.io.emitInput('\x03'); // ctrl+c 首击
    rig.pump();
    expect(rig.calls.quit).toBe(0); // 修前红锚：闲态非空稿 ctrl+c 恒 onInterrupt
    expect(rig.calls.interrupted).toEqual([]);
    expect(rig.io.bytes).not.toContain('已清空'); // 无可见回执（规范「清稿不另发可见回执」）
    rig.io.bytes = ''; // 收窗——↑ 召回帧起（陈帧字节不计入召回断言）
    rig.io.emitInput('\x1b[A'); // 上箭头——召回史（Wave 1a 冷读闸清偿：原锁发裸 ESC 非上箭头，toContain('ab') 命中的是打字帧陈字节）
    rig.pump();
    expect(draftTextOf(rig.backend)).toBe('ab'); // 清稿已入史——↑ 召回回灌编辑器
  });

  it('⑤ 清稿是可撤销的编辑事务：ctrl+c 后 alt+z 复原草稿', () => {
    const rig = makeInteractive();
    rig.io.emitInput('ab');
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    rig.io.bytes = '';
    rig.io.emitInput('\x1bz'); // alt+z（R25 undo 缺省键）
    rig.pump();
    expect(rig.io.bytes).toContain('ab');
    expect(rig.calls.interrupted).toEqual([]);
  });

  it('⑤ 清稿入史走持久镜像钩（onHistoryAdd——与提交入史同源双跳）', () => {
    const recorded: string[] = [];
    const rig = makeInteractive({ history: { seed: [], onRecord: (text) => recorded.push(text) } });
    rig.io.emitInput('草稿');
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    expect(recorded).toEqual(['草稿']); // 修前红锚：ctrl+c 从不清稿更不入史
  });

  it('⑤⑥ 忙态非空稿 → 首击清稿不中断、次击必达中断（打断永可达的兑现形）', () => {
    const rig = makeInteractive();
    startRun(rig.backend);
    rig.io.emitInput('ab');
    rig.pump();
    rig.io.emitInput('\x03'); // 首击——清稿
    rig.pump();
    expect(rig.calls.interrupted).toEqual([]); // 修前红锚：忙态非空稿 ctrl+c 直接打断 run
    expect(rig.calls.quit).toBe(0);
    rig.io.bytes = '';
    rig.io.emitInput('\x03'); // 次击——稿空 → 中断
    rig.pump();
    expect(rig.calls.interrupted).toEqual(['s1']);
  });

  it('⑥ 忙态空稿 → onInterrupt', () => {
    const rig = makeInteractive();
    startRun(rig.backend);
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.interrupted).toEqual(['s1']);
    expect(rig.calls.quit).toBe(0);
  });

  it('④ 回搜态 ctrl+c → 收搜还原草稿（不打断不退出——codex cancel_history_search 位）', () => {
    const rig = makeInteractive({ history: { seed: ['hello world'], onRecord: () => {} } });
    rig.io.emitInput('\x12'); // ctrl+r 开搜
    rig.pump();
    expect(rig.io.bytes).toContain('回搜');
    rig.io.bytes = ''; // 收窗——ctrl+c 帧起
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.interrupted).toEqual([]); // 修前红锚：回搜态 ctrl+c 恒打断（让路仅限 escape）
    expect(rig.calls.quit).toBe(0);
    expect(rig.io.bytes).not.toContain('回搜');
  });

  it('② 问题卡 input-ask：备注稿非空首击先清备注稿（不中断、问仍在身）；次击取消提问 + 中断', async () => {
    const rig = makeInteractive();
    const answer = rig.backend.input('继续？');
    rig.pump();
    rig.io.emitInput('备'); // 应答稿
    rig.pump();
    rig.io.emitInput('\x03'); // 首击——清备注稿
    rig.pump();
    expect(rig.calls.interrupted).toEqual([]); // 修前红锚：应答车期 ctrl+c 直送打断
    let settled = false;
    void answer.then(() => {
      settled = true;
    });
    rig.io.emitInput('\x03'); // 次击——取消提问 + 中断
    rig.pump();
    await expect(answer).resolves.toBe(''); // 在身 ask 以保守值取消收场
    expect(settled).toBe(true);
    expect(rig.calls.interrupted).toEqual(['s1']);
    expect(rig.calls.quit).toBe(0);
  });

  it('② 问题卡 select 面板 ctrl+c → ask 取消收场（保守值）+ 中断（run 收口）；面板关', async () => {
    const rig = makeInteractive();
    const answer = rig.backend.select('选哪个？', [
      { value: 'a', label: '甲' },
      { value: 'b', label: '乙' },
    ]);
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    await expect(answer).resolves.toBe(''); // 修前红锚：ctrl+c 恒打断且面板留在场（promise 永悬）
    expect(rig.calls.interrupted).toEqual(['s1']);
    expect(rig.calls.quit).toBe(0);
    // 面板已关——后随键入落编辑器
    rig.io.emitInput('x');
    rig.pump();
    expect(rig.io.bytes).toContain('x');
  });

  it('② 问题卡 confirm 面板 ctrl+c → 保守值 false 收场 + 中断', async () => {
    const rig = makeInteractive();
    const answer = rig.backend.confirm('做吗？');
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    await expect(answer).resolves.toBe(false);
    expect(rig.calls.interrupted).toEqual(['s1']);
  });

  it('③ 审批面板 ctrl+c → 当前审批 ask 以 cancelled 收场、run 不中断（04 §9 禁区不破——消费即结算）', async () => {
    const rig = makeInteractive();
    startRun(rig.backend);
    const approval = rig.backend.askApproval('s1', { summary: '执行 rm -rf' });
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    await expect(approval).resolves.toBe('cancel'); // 修前红锚：ctrl+c 恒 onInterrupt、审批面板留场
    expect(rig.calls.interrupted).toEqual([]); // run 不中断
    expect(rig.calls.quit).toBe(0);
  });

  it('③ 审批面板 ctrl+c 清审批队列（只清审批类条目、问题卡条目不动）——等待位审批静默撤销', async () => {
    const rig = makeInteractive();
    const first = rig.backend.askApproval('s1', { summary: '审批一' });
    const queuedApproval = rig.backend.askApproval('s1', { summary: '审批二' });
    const queuedSelect = rig.backend.select('问题', [{ value: 'y', label: '是' }]);
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    await expect(first).resolves.toBe('cancel');
    await expect(queuedApproval).resolves.toBe('cancel'); // 从未在屏——静默撤销（保守值 'cancel'）
    // 问题卡条目不动：槽释放后顶上呈现
    rig.io.emitInput('\r'); // 选「是」
    rig.pump();
    await expect(queuedSelect).resolves.toBe('y');
    expect(rig.calls.interrupted).toEqual([]);
  });

  it('问题卡收场后栈空：次击 ctrl+c 直通忙态空稿腿（中断必达——收口权不滞留）', async () => {
    const rig = makeInteractive();
    startRun(rig.backend);
    const answer = rig.backend.confirm('做吗？');
    rig.pump();
    rig.io.emitInput('\x03'); // 问题卡 → 取消 + 中断
    rig.pump();
    await expect(answer).resolves.toBe(false);
    rig.io.emitInput('\x03'); // 栈已空——忙态空稿直通中断
    rig.pump();
    expect(rig.calls.interrupted).toEqual(['s1', 's1']);
  });

  it('现行「浮层让路」规则保留：escape 在浮层/弹层在场时归浮层收屏（不穿透打断）', () => {
    const rig = makeInteractive();
    startRun(rig.backend);
    void rig.backend.select('选哪个？', [{ value: 'a', label: '甲' }]);
    rig.pump();
    rig.io.emitInput('\x1b'); // escape——层① 让路 → 层② 面板收层
    rig.pump();
    expect(rig.calls.interrupted).toEqual([]); // 不穿透打断（既有律不变）
  });
});

describe('TuiBackend Tab 提交键（R25 ① Tab 分职——对标 codex chat_composer.rs:3714-3722）', () => {
  const startRun = (backend: TuiBackend): void => {
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
  };

  it('闲态且无排队 → Tab 立即普通提交（无候跑标记）', () => {
    const rig = makeInteractive();
    rig.io.emitInput('Tab 稿');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(rig.calls.submitted).toEqual([['s1', 'Tab 稿']]); // 修前红锚：Tab 未绑定归终局丢弃
    expect(rig.calls.quit).toBe(0);
  });

  it('任务运行中 → Tab 候跑提交（queueFollowUp 标记——等同 queue-followup 动作）', () => {
    const submitted: Array<[string, string, { queueFollowUp?: boolean } | undefined]> = [];
    const rig = makeInteractive({ onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]) });
    startRun(rig.backend);
    rig.io.emitInput('候跑文');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(submitted).toEqual([['s1', '候跑文', { queueFollowUp: true }]]);
  });

  it('已有排队（闲态）→ Tab 候跑提交', () => {
    const submitted: Array<[string, string, { queueFollowUp?: boolean } | undefined]> = [];
    const rig = makeInteractive({
      onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]),
      queueFor: () => ['在队件'],
    });
    rig.pump();
    rig.io.emitInput('第二件');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(submitted).toEqual([['s1', '第二件', { queueFollowUp: true }]]);
  });

  it('闲态且无排队的 `!` 直达稿 → Tab 无效（不提交、不直跑、稿保留）', () => {
    const commands: string[] = [];
    const rig = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    rig.io.emitInput('!ls');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(commands).toEqual([]); // 无效
    expect(rig.calls.submitted).toEqual([]);
    rig.io.emitInput('\r'); // enter 仍直跑（提交键面不变）
    rig.pump();
    expect(commands).toEqual(['ls']);
  });

  it('闲态且无排队的 ` !x` 前导空格逃逸稿（R18——非 shell 直达稿）→ Tab 普通提交送模型（Wave 1a 冷读闸清偿：Tab 判据与 syncShellMode 同裸 startsWith——修前红：trimStart 判据把逃逸稿误当直达稿、Tab 静默无效）', () => {
    const commands: string[] = [];
    const rig = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    rig.io.emitInput(' !git status');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(commands).toEqual([]); // 不直跑
    expect(rig.calls.submitted).toEqual([['s1', '!git status']]); // 修前红锚：Tab 对该稿静默无效——submitted 为空
    expect(draftTextOf(rig.backend)).toBe(''); // 稿已随提交清空
  });

  it('忙态 `!` 直达稿 Tab → 走既有 `!` 直达路即时直跑（候跑旗忽略——驱动队列无 `!` 消费位，见返回报告）', () => {
    const commands: string[] = [];
    const rig = makeInteractive({ runDirectShell: (command) => commands.push(command) });
    startRun(rig.backend);
    rig.io.emitInput('!git status');
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    expect(commands).toEqual(['git status']);
    expect(rig.calls.submitted).toEqual([]);
  });

  it('弹层在场 → Tab 应用补全不提交（层③ 先于层④——既有律）；斜杠弹层补成 `/name `', () => {
    const rig = makeInteractive({
      autocomplete: { commands: (query) => (query === 'he' ? [{ label: '/help', replacement: '/help ' }] : []) },
    });
    rig.io.emitInput('/he');
    rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
    rig.pump();
    expect(rig.io.bytes).toContain('/help'); // 弹层在场
    rig.io.emitInput('\t');
    rig.pump();
    expect(rig.calls.submitted).toEqual([]); // 不提交
    expect(rig.calls.dispatched).toEqual([]);
    rig.io.emitInput('\r'); // 补全后再 enter 才派发
    rig.pump();
    expect(rig.calls.submitted).toEqual([['s1', '/help']]);
  });

  it('命令弹层选中项为 /skills 时 Tab 不补全、直接派发（dispatchOnTab 位——本地命令族拦截）', () => {
    const ran: number[] = [];
    const rig = makeInteractive({
      localCommands: [{ name: 'skills', description: '技能清单', run: () => ran.push(1) }],
      autocomplete: {
        commands: (query) =>
          query === 'sk' ? [{ label: '/skills', replacement: '/skills', dispatchOnTab: true }] : [],
      },
    });
    rig.io.emitInput('/sk');
    rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
    rig.pump();
    rig.io.emitInput('\t');
    rig.pump();
    // 修前红锚：Tab 恒应用补全——仅补成 '/skills' 不派发
    expect(ran).toEqual([1]); // 直接派发——本地命令族 run 到达
    expect(rig.calls.submitted).toEqual([]); // 本地拦截不兜底 onSubmit
  });

  it('alt+enter 归换行键集（不再候跑提交）；shift+tab 档位循环键空间不争', () => {
    const rig = makeInteractive({ onModeCycle: () => {} });
    startRun(rig.backend);
    rig.io.emitInput('甲');
    rig.pump();
    rig.io.emitInput('\x1b[13;3u'); // kitty 形 alt+enter
    rig.pump();
    expect(rig.calls.submitted).toEqual([]); // 修前红锚：alt+enter → onSubmit 携 queueFollowUp
    rig.io.emitInput('\r');
    rig.pump();
    expect(rig.calls.submitted).toEqual([['s1', '甲']]); // trim 后尾换行剥除
  });

  it('候跑席用户自绑（keybindings）：alt+enter 先迁走换行键后生效——携候跑标记提交', () => {
    const submitted: Array<[string, string, { queueFollowUp?: boolean } | undefined]> = [];
    const rig = makeInteractive({
      onSubmit: (sessionId, text, opts) => submitted.push([sessionId, text, opts]),
      keybindings: { 'editor.queue-followup': 'alt+enter', 'editor.new-line': 'ctrl+j' },
    });
    rig.io.emitInput('自绑候跑');
    rig.pump();
    rig.io.emitInput('\x1b[13;3u');
    rig.pump();
    expect(submitted).toEqual([['s1', '自绑候跑', { queueFollowUp: true }]]);
  });
});

describe('TuiBackend R52 `@` 选中图片文件直贴为附件', () => {
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const refBlock = (n: number): ImageRefContent => ({
    type: 'image-ref',
    ref: `sha256:${String(n).repeat(64)}`,
    mimeType: 'image/png',
    bytes: PNG_BYTES.length,
  });

  it('@a.png 选中可读图片 → 暂存图 +1、稿内为占位行而非 @a.png；缺席图与非图回退文本代换（修前红：文本代换）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'berry-r52-img-'));
    try {
      writeFileSync(join(dir, 'a.png'), PNG_BYTES);
      writeFileSync(join(dir, 'note.txt'), 'hello');
      const rig = makeInteractive(
        {
          workspaceRoot: () => dir,
          imageIntake: () => [refBlock(1)],
          autocomplete: {
            mentions: (q) => {
              if (q === 'a') return [{ label: 'a.png', replacement: '@a.png', kind: 'file', secondary: './' }];
              if (q === 'm')
                return [{ label: 'missing.png', replacement: '@missing.png', kind: 'file', secondary: './' }];
              if (q === 'n') return [{ label: 'note.txt', replacement: '@note.txt', kind: 'file', secondary: './' }];
              return [];
            },
          },
        },
        24, // 容得下 17 行 @ 弹层 + 编辑器 + 状态行
      );
      rig.io.emitInput('@a');
      rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
      rig.pump();
      rig.io.emitInput('\r');
      rig.pump();
      expect(stagedCountOf(rig.backend)).toBe(1); // 修前红：0（文本代换）
      expect(draftTextOf(rig.backend)).toContain('[图片 #1]'); // R67 编号占位单源合流
      expect(draftTextOf(rig.backend)).not.toContain('@a.png');

      // 缺席图片文件 → 回退文本代换
      rig.io.emitInput('\x15'); // 清行
      rig.pump();
      rig.io.emitInput('@m');
      rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
      rig.pump();
      rig.io.emitInput('\r');
      rig.pump();
      expect(draftTextOf(rig.backend)).toContain('@missing.png');

      // 非图片文件 → 正常文本代换
      rig.io.emitInput('\x15');
      rig.pump();
      rig.io.emitInput('@n');
      rig.clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
      rig.pump();
      rig.io.emitInput('\r');
      rig.pump();
      expect(draftTextOf(rig.backend)).toContain('@note.txt');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ---------------- 3a 键位续批组合锁（R156 / R161） ---------------- */

describe('TuiBackend 3a 键位续批（R156 推理步进与反向模式循环 + R161 global.help 改绑）', () => {
  it('R156 ① alt+, / shift+↓ 降、alt+. / shift+↑ 升触发 onReasoningEffortStep；弹层 / 浮层 / input-ask 在场不生效', async () => {
    const steps: Array<-1 | 1> = [];
    const { io, backend, clock, pump } = makeInteractive({
      onReasoningEffortStep: (dir) => steps.push(dir),
      autocomplete: {
        commands: (q) => (q === 'he' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
      },
    });
    // 常态四键逐一命中
    io.emitInput('\x1b,'); // alt+, → -1
    io.emitInput('\x1b.'); // alt+. → +1
    io.emitInput('\x1b[1;2B'); // shift+down → -1
    io.emitInput('\x1b[1;2A'); // shift+up → +1
    pump();
    expect(steps).toEqual([-1, 1, -1, 1]);

    // input-ask 在场 → 不触发
    const ask = backend.input('问？');
    pump();
    io.emitInput('\x1b,');
    io.emitInput('\x1b.');
    pump();
    expect(steps).toEqual([-1, 1, -1, 1]);
    io.emitInput('答\r');
    pump();
    await expect(ask).resolves.toBe('答');

    // 弹层在场 → 不触发（when 门闭）
    io.emitInput('/he');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
    io.emitInput('\x1b,');
    io.emitInput('\x1b.');
    pump();
    expect(steps).toEqual([-1, 1, -1, 1]);
  });

  it('R156 ③ global.mode-cycle-back 覆盖后触发 onModeCycle(-1)；正向 shift+tab 触发 onModeCycle(1)', () => {
    const dirs: Array<1 | -1> = [];
    const { io, pump } = makeInteractive({
      keybindings: { 'global.mode-cycle-back': 'f6' },
      onModeCycle: (dir) => dirs.push(dir),
    });
    io.emitInput('\x1b[Z'); // shift+tab → +1
    io.emitInput('\x1b[17~'); // F6 → -1
    pump();
    expect(dirs).toEqual([1, -1]);
  });

  it('R161 ③ 覆盖 global.help → f1 后 f1 翻转速查覆盖层、? 普通入稿（修前：text 路硬编码比对 ? 字面）', () => {
    const { io, backend, pump } = makeInteractive({ keybindings: { 'global.help': 'f1' } });
    io.emitInput('\x1bOP'); // F1（SS3 P）→ 走 key 路 actionMatches 翻转速查（空稿）
    pump();
    expect(backend.isShortcutsOpen).toBe(true);
    expect(draftTextOf(backend)).toBe('');
    io.emitInput('\x1bOP'); // 再按翻转键——收起
    pump();
    expect(backend.isShortcutsOpen).toBe(false);
    io.emitInput('?');
    pump();
    expect(backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(backend)).toBe('?'); // ? 普通入稿（text 路只认 keyText 首键 f1——非单字符键不入 text 路）
    io.emitInput('\x1bOP'); // 稿非空——功能键同守空稿门（速查是空稿参考面；带稿开的全量帮助走 /help）
    pump();
    expect(backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(backend)).toBe('?');
  });
});

describe('R80 流式期隐藏任务状态行与 footer streamingTurnUsage 尾注（07 §4.1 L219/L271/L278 终裁 3 乙案）', () => {
  const footerOpt = {
    tiers: () => ({ mode: 'Auto', thinking: null, sandbox: null }),
    modelLabel: 'glm/glm-4.7',
  };

  it('message_update 文本尾行落屏后任务状态行隐藏（量高 0、不显「生成中」），「本轮 N」挪至 footer 行 1 尾注位', () => {
    const { io, backend } = makeBackend({ footer: footerOpt });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式首行输出') });
    const frame = stripAnsi(io.bytes);
    expect(frame).toContain('流式首行输出');
    expect(frame).not.toContain('生成中');
    expect(frame).toContain('Auto');
    expect(frame).toContain('本轮   6'); // 6 个 CJK 字符 → 本轮 6 在 footer 行 1 尾注呈现
  });

  it('纯思考期（无文本尾行）任务状态行仍在场且显示思考活头', () => {
    const { io, backend } = makeBackend({ footer: footerOpt });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    io.bytes = '';
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: mixedSnapshot(['正在分析架构方案'], []),
    });
    const frame = stripAnsi(io.bytes);
    expect(frame).toContain('正在分析架构方案');
    expect(frame).toContain('按 ESC 取消对话');
  });

  it('message_end 携 toolCall → 立即恢复态①（正在对话中）；零 toolCall 且紧随 agent_end → 两帧间零态①中间帧', () => {
    // 支 A：携 toolCall 立即恢复态①
    const a = makeBackend({ footer: footerOpt });
    emit(a.backend, { type: 'agent_start' });
    emit(a.backend, { type: 'message_start', role: 'assistant' });
    emit(a.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('我将查文件') });
    a.io.bytes = '';
    emit(a.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: '我将查文件' },
          { type: 'toolCall', id: 'tc1', name: 'read', arguments: { path: 'a.ts' } },
        ],
        usage,
        stopReason: 'toolUse',
        timestamp: 2,
      },
    });
    expect(stripAnsi(a.io.bytes)).toContain('正在对话中');

    // 支 B：零 toolCall 且无排队 → message_end 到 agent_end 之间零「正在对话中」中间帧
    const b = makeBackend({ footer: footerOpt });
    emit(b.backend, { type: 'agent_start' });
    emit(b.backend, { type: 'message_start', role: 'assistant' });
    emit(b.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('最终答复') });
    b.io.bytes = '';
    emit(b.backend, { type: 'message_end', message: assistantMsg('最终答复') });
    expect(stripAnsi(b.io.bytes)).not.toContain('正在对话中');
    emit(b.backend, { type: 'agent_end', status: 'completed', durationMs: 100 });
    expect(stripAnsi(b.io.bytes)).not.toContain('正在对话中');
  });

  it('retry_wait_start 与 agent_end(failed) 期强制恢复任务状态行可见；隐藏期按 ESC 仍可打断', () => {
    const { io, backend, calls, clock, pump } = makeInteractive({ footer: footerOpt });
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('正在输出中') });
    pump();
    // 隐藏期 ESC 仍打断（isBusy 仍 true——「打断永可达」）
    io.emitInput('\x1b');
    escapePump(clock);
    expect(calls.interrupted).toEqual(['s1']);
    // retry_wait_start 强制可见
    io.bytes = '';
    emit(backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: clock.t + 3_000 });
    pump();
    expect(stripAnsi(io.bytes)).toContain('重试中 第 1/3 次');
    // 隐藏期直接来 agent_end(failed) → 强制可见（任务行不静默缺席）
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('半截回复') });
    pump();
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: '上游断开', durationMs: 50 });
    pump();
    expect(stripAnsi(io.bytes)).toContain('半截回复');
    expect(stripAnsi(io.bytes)).toContain('按 ESC 取消对话');
  });
});

describe('R134 切回在飞会话自动开流式槽（07 §4.1 L195 集成锁）', () => {
  it('切离再切回在飞会话 → 下一 assistant message_update 自动开槽直显流式正文（不必等 message_end）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('切离前') });
    // 切离到另一会话再切回
    backend.onRepaint('sess-other', [{ role: 'user', content: '别的会话', timestamp: 1 }], null);
    backend.onRepaint(SESSION, [{ role: 'user', content: '原提问', timestamp: 1 }], null);
    io.bytes = '';
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('切回后的流式正文') });
    expect(stripAnsi(io.bytes)).toContain('切回后的流式正文');
  });
});

describe('TuiBackend R62 应答车形制与 Esc 定案（07 §4.1 L219 / L252 / L253 / L416）', () => {
  const fullFrame = (io: MemoryTerminalIO, flush: () => void): string => {
    io.bytes = '';
    io.emitResize();
    flush();
    return io.bytes;
  };
  const startBusy = (backend: TuiBackend): void => {
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
  };

  it('问句行 `? ` 前缀 dim、问句正文 bold，且 inline 维持编辑器下方', async () => {
    const { io, backend, clock, pump } = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    const p = backend.input('输入口令？');
    pump();
    const frame = fullFrame(io, () => clock.advance(75));
    // `? ` 前缀 dim（SGR 2）、正文 bold（SGR 1），且处于编辑器提示符下方（终裁 5 取乙）
    expect(frame).toContain('\x1b[2m? \x1b[0m\x1b[1m输入口令？');
    const plain = stripAnsi(frame);
    expect(plain.indexOf('›')).toBeLessThan(plain.indexOf('? 输入口令？'));
    io.emitInput('ok\r');
    pump();
    await expect(p).resolves.toBe('ok');
  });

  it('应答期 footer 行 2 教学槽示 `<enter> 提交 · <esc> 取消`（空稿与敲字中均在场，收场恢复）', async () => {
    const { io, backend, clock, pump } = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    const p = backend.input('请确认');
    pump();
    const frameEmpty = stripAnsi(fullFrame(io, () => clock.advance(75)));
    expect(frameEmpty).toContain('<enter> 提交 · <esc> 取消');
    // 键入半截回答时教学槽依然在场
    io.emitInput('半截');
    pump();
    const frameTyping = stripAnsi(fullFrame(io, () => clock.advance(75)));
    expect(frameTyping).toContain('<enter> 提交 · <esc> 取消');
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('半截');
    const frameAfter = stripAnsi(fullFrame(io, () => clock.advance(75)));
    expect(frameAfter).not.toContain('<enter> 提交 · <esc> 取消');
    expect(frameAfter).toContain('? 快捷键');
  });

  it('同步单问 input-ask 按 Esc：取消应答回保守值空串 + R37 半截回收，不中断回合（闲态/忙态同律）', async () => {
    const { io, backend, clock, pump, calls } = makeInteractive({
      footer: { tiers: () => ({ mode: null, thinking: null, sandbox: null }) },
    });
    // 忙态 + 原草稿在场
    startBusy(backend);
    io.emitInput('原草稿');
    pump();
    const p = backend.input('要改什么？');
    pump();
    io.emitInput('半截回答');
    pump();
    // 按 Esc（走 lone-ESC 判定窗）
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(p).resolves.toBe('');
    expect(calls.interrupted).toEqual([]); // 不中断回合
    // R37 回收：原草稿 + 引用块 + 半截回答
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', '原草稿\n\n> 要改什么？\n\n半截回答']]);
  });
});

describe('TuiBackend R60 提交预检与同步拒绝回填（07 §4.1 L253 / L276 / L341 / L465）', () => {
  const sampleImage = (): { type: 'image-ref'; ref: string; mimeType: 'image/png'; bytes: number } => ({
    type: 'image-ref',
    ref: 'sha256:' + 'a'.repeat(64),
    mimeType: 'image/png',
    bytes: 64,
  });

  it('preflightSubmit 拒形：notify error、草稿与暂存图原地保留、不入史、不调 onSubmit；命令形跳过预检', () => {
    const localRan: number[] = [];
    const { io, backend, pump, calls } = makeInteractive({
      preflightSubmit: (_sid, _text, images) =>
        images.length > 0 ? '当前模型不支持图片输入。请切换模型后重试。' : '模型凭证未就绪，请运行 /setup。',
      localCommands: [{ name: 'setup', description: '配置向导', run: () => localRan.push(1) }],
      clipboardImageReader: async () => ({ mimeType: 'image/png', data: 'AAAA', bytes: 3 }),
      imageIntake: () => [sampleImage()],
    });
    // 普通文本提交被预检拦：草稿保留、不调 onSubmit、error 通知落屏
    io.emitInput('你好');
    pump();
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('你好');
    expect(stripAnsi(io.bytes)).toContain('模型凭证未就绪，请运行 /setup。');

    // 命令形 /setup 跳过预检，用户可借此自救
    io.bytes = '';
    io.emitInput('\x03'); // 清稿
    pump();
    io.emitInput('/setup\r');
    pump();
    expect(localRan).toEqual([1]);

    // 含图稿被拒：暂存图账长度不变（R67 占位编号 `[图片 #1]`）
    io.bytes = '';
    (backend as unknown as { stagedImages: unknown[] }).stagedImages = [sampleImage()];
    io.emitInput('[图片 #1]\n看图');
    pump();
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([]);
    expect(stagedCountOf(backend)).toBe(1);
    expect(stripAnsi(io.bytes)).toContain('当前模型不支持图片输入');
  });

  it('restoreRejectedSubmission：被拒原稿放前合入现稿、含图回挂占位、不重入史；应答窗期回填进快照稿', async () => {
    const { io, backend, pump } = makeInteractive();
    // 已有新草稿时回填：被拒原稿在前
    io.emitInput('新草稿');
    pump();
    backend.restoreRejectedSubmission('被拒原稿', [sampleImage()]);
    pump();
    expect(draftTextOf(backend)).toBe('[图片 #1]\n被拒原稿\n新草稿');
    expect(stagedCountOf(backend)).toBe(1);
    // 应答窗开窗期被拒：回填进 R37 快照稿而非覆盖当前应答输入
    const p = backend.input('请确认');
    pump();
    io.emitInput('应答字');
    pump();
    backend.restoreRejectedSubmission('延迟被拒');
    pump();
    expect(draftTextOf(backend)).toBe('应答字'); // 应答框不受扰
    io.emitInput('\r');
    pump();
    await expect(p).resolves.toBe('应答字');
    expect(draftTextOf(backend)).toContain('延迟被拒');
    expect(draftTextOf(backend)).toContain('被拒原稿');
  });
});

describe('TuiBackend R58 / R59 / R65 排队分组、Esc 中断重提、中断回填与候跑命令件', () => {
  const fullFrame = (io: MemoryTerminalIO, flush: () => void): string => {
    io.bytes = '';
    io.emitResize();
    flush();
    return io.bytes;
  };
  const startBusy = (backend: TuiBackend): void => {
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
  };

  it('R58 分组排队面板：steer 与候跑两组头、组间空行、每组帽 3、单条超 3 行 `…` 截断', () => {
    const { io, clock } = makeInteractive(
      {
        queueGroupedFor: () => ({
          steer: ['转向甲\n二行\n三行\n四行', '转向乙', '转向丙', '转向丁'],
          queued: ['候跑一'],
        }),
      },
      24,
    );
    const frame = stripAnsi(fullFrame(io, () => clock.advance(75)));
    const steerHead = frame.indexOf('• 下次工具调用后提交');
    const queuedHead = frame.indexOf('• 排队的后续输入');
    expect(steerHead).toBeGreaterThanOrEqual(0);
    expect(queuedHead).toBeGreaterThan(steerHead); // steer 在候跑之前
    expect(frame).toContain('按 esc 中断并立即发送'); // steer 组尾注
    expect(frame).toContain('…'); // 单条超 3 行截断省略
    expect(frame).toContain('+ 1 条更多'); // steer 组 4 条帽 3
    expect(frame).not.toContain('转向丁'); // 第 4 条被折叠
    expect(frame).toContain('候跑一');
  });

  it('R58 Esc 中断即重提 steer：有 steer 走 onInterruptAndResubmit + 转录 info + 状态行提示；仅候跑/ctrl+c/vim insert 不走重提', () => {
    const resubmits: string[] = [];
    let grouped = { steer: ['改方向'], queued: [] as string[] };
    const { io, backend, clock, pump, calls } = makeInteractive({
      queueGroupedFor: () => grouped,
      onInterruptAndResubmit: (sid) => {
        resubmits.push(sid);
        return true;
      },
    });
    startBusy(backend);
    pump();

    // vim insert 态下按 Esc：先退回 normal，不触发重提也不中断
    backend.setModalEditing(true);
    io.emitInput('i');
    pump();
    io.emitInput('\x1b');
    escapePump(clock);
    expect(resubmits).toEqual([]);
    expect(calls.interrupted).toEqual([]);
    backend.setModalEditing(false);

    // 忙态 + 队含 steer 件 + 栈空 + 非 vim insert 态 → 按 Esc 中断并重提
    io.bytes = '';
    io.emitInput('\x1b');
    escapePump(clock);
    expect(resubmits).toEqual(['s1']);
    expect(calls.interrupted).toEqual([]);
    expect(stripAnsi(io.bytes)).toContain('立即发送');

    // ctrl+c 不走重提（走普通中断）
    io.emitInput('\x03');
    pump();
    expect(calls.interrupted).toEqual(['s1']);
    expect(resubmits).toEqual(['s1']);

    // 仅候跑件（无 steer）时按 Esc 走普通中断
    grouped = { steer: [], queued: ['候跑件'] };
    io.emitInput('\x1b');
    escapePump(clock);
    expect(calls.interrupted).toEqual(['s1', 's1']);
    expect(resubmits).toEqual(['s1']);
  });

  it('R59 restoreInterruptedQueue：合并回编辑器（含图回挂占位）、undo 一步回原草稿 + info 行', () => {
    const img = {
      type: 'image-ref' as const,
      ref: 'sha256:' + 'c'.repeat(64),
      mimeType: 'image/png' as const,
      bytes: 20,
    };
    const { io, backend, pump } = makeInteractive();
    io.emitInput('现稿');
    pump();
    io.bytes = '';
    backend.restoreInterruptedQueue([
      { text: '条1', images: [] },
      { text: '条2', images: [img] },
    ]);
    pump();
    expect(draftTextOf(backend)).toBe('现稿\n条1\n[图片 #1]\n条2');
    expect(stagedCountOf(backend)).toBe(1);
    expect(stripAnsi(io.bytes)).toContain('已将排队中的 2 条消息放回输入框');
    // 一步 undo 回到原草稿
    io.emitInput('\x1bz'); // alt+z undo
    pump();
    expect(draftTextOf(backend)).toBe('现稿');
  });

  it('R65 排队的斜杠命令件：忙态 Tab 提交 `/compact` / 未知 `/foo` 入命令件不即拦；Enter 路仍按 R27/R06 即拦；出队按 continue/stop 分流', () => {
    const submitted: Array<[string, string, { queueFollowUp?: boolean; slashCommand?: true } | undefined]> = [];
    const dispatched: string[] = [];
    const { io, backend, pump } = makeInteractive({
      onSubmit: (sid, text, opts) => submitted.push([sid, text, opts]),
      lookupCommand: (name) =>
        name === 'compact'
          ? { name: 'compact', handler: () => undefined, availableDuringTask: false, aliases: [], hidden: false }
          : name === 'status'
            ? { name: 'status', handler: () => undefined, availableDuringTask: true, aliases: [], hidden: false }
            : undefined,
      dispatchCommand: async (input) => {
        dispatched.push(input);
        return input.startsWith('/compact') || input.startsWith('/status');
      },
    });
    startBusy(backend);
    pump();

    // Enter 路提交 /compact 仍被 R27 任务门拦截（草稿保留）
    io.emitInput('/compact\r');
    pump();
    expect(submitted).toEqual([]);
    expect(draftTextOf(backend)).toBe('/compact');

    // Tab 路提交 /compact → 绕过任务门以命令件入队
    io.emitInput('\t');
    pump();
    expect(submitted).toEqual([['s1', '/compact', { queueFollowUp: true, slashCommand: true }]]);
    expect(draftTextOf(backend)).toBe('');

    // Tab 路提交未知 /foo → 不被 R06 即时拦截，以命令件入队
    io.emitInput('/foo\t');
    pump();
    expect(submitted[1]).toEqual(['s1', '/foo', { queueFollowUp: true, slashCommand: true }]);

    // 出队分流：未知 /foo → info 行 + continue；/status → 执行 + continue；/compact → 执行 + stop
    io.bytes = '';
    expect(backend.dispatchQueuedCommand('/foo')).toBe('continue');
    pump();
    expect(stripAnsi(io.bytes)).toContain("未识别命令 '/foo'");
    expect(backend.dispatchQueuedCommand('/status')).toBe('continue');
    expect(backend.dispatchQueuedCommand('/compact')).toBe('stop');
    expect(dispatched).toEqual(['/status', '/compact']);
  });
});

describe('Wave 3a 首轮冷读清偿回归锁（TuiBackend：甲 B1 / 丙 B1 / 甲 M2+丁 D-2 / 甲 M3 / 丙 M5 / 丙 M6 / 甲 N2 / 丁 N-1 / 丙 N9）', () => {
  const startBusy = (backend: TuiBackend): void => {
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
  };

  it('甲 B1：应答窗期 restoreRejectedSubmission 合入 bashMode 快照（含粘贴标记）后退 bashMode、保留 `!` 与标记原文、绝不误走 runDirectShell', async () => {
    const shellCmds: string[] = [];
    const { io, backend, clock, pump, calls } = makeInteractive({
      runDirectShell: (cmd) => shellCmds.push(cmd),
    });
    // 原草稿处于 bashMode 且含粘贴标记
    io.emitInput('!echo ');
    const lines22 = Array.from({ length: 22 }, (_, i) => `L${i + 1}`).join('\n');
    io.emitInput(`\x1b[200~${lines22}\x1b[201~`);
    pump();
    expect(bashModeOf(backend)).toBe(true);

    // 打开应答窗 → 原 bashMode 草稿入快照
    const p = backend.input('输入备注');
    pump();
    // 应答窗期异步回填普通被拒消息
    backend.restoreRejectedSubmission('普通被拒消息');
    pump();
    // 结算应答窗 → 恢复合并后的草稿
    io.emitInput('ok\r');
    pump();
    await expect(p).resolves.toBe('ok');

    // 修前红：bashMode 仍为 true，提交后整段被当 shell 命令发给 runDirectShell
    expect(bashModeOf(backend)).toBe(false);
    expect(draftTextOf(backend)).toContain('普通被拒消息');
    expect(draftTextOf(backend)).toContain('!echo ');
    expect(draftTextOf(backend)).toContain('L1');
    expect(draftTextOf(backend)).toContain('L22');

    // 回车提交 → 走普通消息 onSubmit，绝不误走 runDirectShell（R94 丙 B1 b：应答 Enter
    // 结算武装 1s 守卫——先过窗再提交）
    clock.advance(1100);
    io.emitInput('\r');
    pump();
    expect(shellCmds).toEqual([]);
    expect(calls.submitted).toHaveLength(1);
    expect(calls.submitted[0]![1]).toContain('普通被拒消息');
    expect(calls.submitted[0]![1]).toContain('!echo ');
  });

  it('丙 B1（a/b/c）：Esc 过渡守卫不误取消紧接 input-ask 也不在忙态触发 onInterrupt；input-ask Enter/Esc 武装；confirm(y)→input-ask 不吞合法首字', async () => {
    const { io, backend, clock, pump, calls } = makeInteractive();
    startBusy(backend);
    pump();

    // (a) select 按 Esc 结算后 1s 内连发 Esc：不取消紧接 input-ask，也不在忙态触发 onInterrupt
    const pSel = backend.select('选一项', [{ value: 'a', label: 'A' }]);
    const pAsk = backend.input('紧接提问');
    pump();
    // 先结算 select（Esc）
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(pSel).resolves.toBe('');
    // 100ms 内连发 Esc → 应被守卫吞，不取消 pAsk 也不触发 onInterrupt
    let askSettledEarly = false;
    void pAsk.then(() => {
      askSettledEarly = true;
    });
    clock.advance(100);
    io.emitInput('\x1b');
    escapePump(clock);
    await Promise.resolve();
    expect(askSettledEarly).toBe(false);
    expect(calls.interrupted).toEqual([]);

    // (b-Esc) 超过 1s 窗后 Esc 正常取消 pAsk，并武装 escape 守卫 → 100ms 内连发 Esc 不触发忙态 onInterrupt
    clock.advance(1100);
    io.emitInput('\x1b');
    escapePump(clock);
    await expect(pAsk).resolves.toBe('');
    expect(calls.interrupted).toEqual([]);
    clock.advance(100);
    io.emitInput('\x1b');
    escapePump(clock);
    expect(calls.interrupted).toEqual([]); // 修前红：未武装或 Esc 序错位，触发 onInterrupt

    // ctrl+c 永不受守卫影响（即时触发中断）
    io.emitInput('\x03');
    pump();
    expect(calls.interrupted).toEqual(['s1']);

    // (b-Enter) 连续两 input-ask：首问 Enter 结算后武装 enter 守卫，100ms 内连发 Enter 不误结算次问
    clock.advance(1100);
    const pIn1 = backend.input('问一');
    const pIn2 = backend.input('问二');
    pump();
    io.emitInput('答一\r');
    pump();
    await expect(pIn1).resolves.toBe('答一');
    let in2SettledEarly = false;
    void pIn2.then(() => {
      in2SettledEarly = true;
    });
    clock.advance(100);
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(in2SettledEarly).toBe(false);
    // 敲入内容（他键即解守卫）并回车正常结算问二
    io.emitInput('答二\r');
    pump();
    await expect(pIn2).resolves.toBe('答二');

    // (b-Enter → confirm) input-ask Enter 结算后紧接 confirm，100ms 内连发 Enter 不误确认
    clock.advance(1100);
    const pIn3 = backend.input('问三');
    pump();
    io.emitInput('答三\r');
    pump();
    await expect(pIn3).resolves.toBe('答三');
    const pConfirm = backend.confirm('确认执行？');
    pump();
    let confirmSettledEarly = false;
    void pConfirm.then(() => {
      confirmSettledEarly = true;
    });
    clock.advance(100);
    io.emitInput('\r');
    pump();
    await Promise.resolve();
    expect(confirmSettledEarly).toBe(false);

    // (c) confirm 按 'y' 结算后紧接 input-ask：100ms 内输入 "yes\r" 必须完整收到 "yes"（不吞首字 'y'）
    clock.advance(1100);
    io.emitInput('y');
    pump();
    await expect(pConfirm).resolves.toBe(true);
    const pInAfterY = backend.input('请输入 yes');
    pump();
    clock.advance(100);
    io.emitInput('y');
    io.emitInput('e');
    io.emitInput('s');
    io.emitInput('\r');
    pump();
    await expect(pInAfterY).resolves.toBe('yes');
  });

  it('甲 M2 + 丁 D-2：seedDraft("!hello") 不吸进 bashMode、走模型预检且不误走 shell；真 bashMode 与 [图片 #1]+!ls 跳过模型预检', () => {
    const preflightCalls: string[] = [];
    const shellCmds: string[] = [];
    const sampleImg = {
      type: 'image-ref' as const,
      ref: 'sha256:' + 'd'.repeat(64),
      mimeType: 'image/png' as const,
      bytes: 16,
    };
    const { io, backend, pump, calls } = makeInteractive({
      preflightSubmit: (_sid, text) => {
        preflightCalls.push(text);
        return '模型凭证未就绪';
      },
      runDirectShell: (cmd) => shellCmds.push(cmd),
    });

    // CLI 初始 prompt seedDraft('!hello') → 不进 bashMode，提交须过 preflightSubmit 且不走 shell
    backend.seedDraft('!hello');
    pump();
    expect(bashModeOf(backend)).toBe(false);
    expect(draftTextOf(backend)).toBe('!hello');
    backend.submitDraft();
    pump();
    expect(preflightCalls).toEqual(['!hello']); // 修前红：seedDraft 吸进 bashMode 且 runSubmitPreflight 宽泛跳过 `!`
    expect(shellCmds).toEqual([]);
    expect(calls.submitted).toEqual([]);

    // 真 bashMode（用户输入 `!ls`）→ 跳过模型预检直达 shell
    io.emitInput('\x03'); // 清稿
    pump();
    io.emitInput('!ls\r');
    pump();
    expect(preflightCalls).toEqual(['!hello']); // 未触发模型预检
    expect(shellCmds).toEqual(['ls']);

    // 暂存图占位剥除后露出 `!pwd` → 跳过模型预检直达 shell
    (backend as unknown as { stagedImages: unknown[] }).stagedImages = [sampleImg];
    io.emitInput('[图片 #1]\n!pwd\r');
    pump();
    expect(preflightCalls).toEqual(['!hello']); // 占位剥除后露出 `!`，仍跳过模型预检
    expect(shellCmds).toEqual(['ls', 'pwd']);
  });

  it('甲 M3：非应答窗 restoreRejectedSubmission 与 restoreInterruptedQueue 保留 bashMode 的 `!` 与粘贴标记且不误当 shell 执行', () => {
    const shellCmds: string[] = [];
    const { io, backend, pump, calls } = makeInteractive({
      runDirectShell: (cmd) => shellCmds.push(cmd),
    });
    const lines22 = Array.from({ length: 22 }, (_, i) => `P${i + 1}`).join('\n');

    // 1. restoreRejectedSubmission：现稿在 bashMode 且含粘贴标记 → 保留 `!` 与标记原文，退 bashMode
    io.emitInput('!ls ');
    io.emitInput(`\x1b[200~${lines22}\x1b[201~`);
    pump();
    expect(bashModeOf(backend)).toBe(true);
    backend.restoreRejectedSubmission('被拒普通消息');
    pump();
    expect(bashModeOf(backend)).toBe(false);
    expect(draftTextOf(backend)).toContain('被拒普通消息');
    expect(draftTextOf(backend)).toContain('!ls ');
    expect(draftTextOf(backend)).toContain('P1');
    expect(draftTextOf(backend)).toContain('P22');

    // 2. restoreInterruptedQueue：现稿在 bashMode 且含粘贴标记 → 拼入排队消息后保留 `!` 与标记原文，但退出 bashMode 防误执行 shell
    io.emitInput('\x03'); // 清稿
    pump();
    io.emitInput('!echo ');
    io.emitInput(`\x1b[200~${lines22}\x1b[201~`);
    pump();
    expect(bashModeOf(backend)).toBe(true);
    backend.restoreInterruptedQueue([{ text: '排队普通消息', images: [] }]);
    pump();
    expect(bashModeOf(backend)).toBe(false);
    expect(draftTextOf(backend)).toContain('!echo ');
    expect(draftTextOf(backend)).toContain('P1');
    expect(draftTextOf(backend)).toContain('排队普通消息');
    io.emitInput('\r');
    pump();
    expect(shellCmds).toEqual([]); // 绝不误当 shell 执行
    expect(calls.submitted).toHaveLength(1);
    expect(calls.submitted[0]![1]).toContain('!echo ');
    expect(calls.submitted[0]![1]).toContain('排队普通消息');
  });

  it('丙 M5（R161 端到端）：global.help 覆盖为非前缀单字符 "?" 或 "f" 时空稿翻转速查覆盖层，非空稿普通入稿', () => {
    // 注：简报举例的 'h' 与 vim mode.motion 投影位撞键——属 conflict 拒载（registry 直测锁），故取无冲突字母 'f'
    const rigF = makeInteractive({ keybindings: { 'global.help': 'f' } });
    // 空稿按 'f' → 翻转（R158 ① 起不看任务运行态——闲态门已退席）
    rigF.io.emitInput('f');
    rigF.pump();
    expect(rigF.backend.isShortcutsOpen).toBe(true);
    expect(draftTextOf(rigF.backend)).toBe('');
    rigF.io.emitInput('f'); // 再按翻转键——收起
    rigF.pump();
    expect(rigF.backend.isShortcutsOpen).toBe(false);
    // 原 '?' 仅作普通字符入稿
    rigF.io.emitInput('?');
    rigF.pump();
    expect(rigF.backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(rigF.backend)).toBe('?');
    // 非空稿按 'f' → 普通字符入稿（速查门空稿闸）
    rigF.io.emitInput('f');
    rigF.pump();
    expect(rigF.backend.isShortcutsOpen).toBe(false);
    expect(draftTextOf(rigF.backend)).toBe('?f');

    const rigQ = makeInteractive({ keybindings: { 'global.help': '?' } });
    rigQ.io.emitInput('?');
    rigQ.pump();
    expect(rigQ.backend.isShortcutsOpen).toBe(true);
    expect(draftTextOf(rigQ.backend)).toBe('');
  });

  it('丙 M6（R134）：resetUsage 清除 contextStreamLive，切离流式会话再切回后首条 message_update 正常重锚 turnStreamStartedAt', () => {
    const { backend, clock, pump } = makeInteractive();
    clock.advance(1000);
    // s1 处于流式输出态（contextStreamLive = true）
    backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    backend.onEnvelope({ sessionId: 's1', event: { type: 'message_start', role: 'assistant' } }, true);
    pump();
    // 切离到 s2 再切回仍在流式的 s1（均走 onRepaint → resetUsage）
    backend.onRepaint('s2', [], null);
    clock.advance(500);
    backend.onRepaint('s1', [], null);
    clock.advance(500);
    const expectedAnchor = clock.now();
    // 切回 s1 后首条 assistant message_update（未见 message_start）应重锚 turnStreamStartedAt
    backend.onEnvelope(
      {
        sessionId: 's1',
        event: {
          type: 'message_update',
          role: 'assistant',
          partial: { role: 'assistant', content: [{ type: 'text', text: '继续流式输出' }], timestamp: expectedAnchor },
        },
      },
      true,
    );
    pump();
    const internal = backend as unknown as { turnStreamStartedAt: number | null; contextStreamLive: boolean };
    expect(internal.contextStreamLive).toBe(true);
    expect(internal.turnStreamStartedAt).toBe(expectedAnchor); // 修前红：null（contextStreamLive 残留 true 跳过重锚）
  });

  it('甲 N2：异会话空 bashMode 开 input-ask 后切焦再收窗，切回原会话保留 bashMode', async () => {
    const { io, backend, pump } = makeInteractive();
    // s1 进入空 bashMode（仅 `!` 无正文）
    io.emitInput('!');
    pump();
    expect(bashModeOf(backend)).toBe(true);
    // 开应答窗（快照 s1 的空 bashMode）
    const p = backend.input('请问');
    pump();
    // 应答期切焦至 s2
    backend.onRepaint('s2', [], null);
    pump();
    // 结算应答窗 → 异会话归还 s1 快照
    io.emitInput('答\r');
    pump();
    await expect(p).resolves.toBe('答');
    // 切回 s1 → 原空 bashMode 仍保留（修前红：被当空稿删账）
    backend.onRepaint('s1', [], null);
    pump();
    expect(bashModeOf(backend)).toBe(true);
  });

  it('丁 N-1：jobs 光标在场时按 Esc 收光标即 return 消费，不穿透到 Layer ④ 编辑器（如取消回搜态）', () => {
    const running = [
      {
        id: 'j1',
        kind: 'subagent' as const,
        name: '后台作业',
        owner: 's1',
        status: 'running' as const,
        startedAt: 0,
      },
    ];
    const { io, backend, clock, pump } = makeInteractive(
      {
        jobs: { running: () => running, list: () => running },
      },
      24,
    );
    // 先写入一条历史，再进入回搜态（ctrl+r）+ 激活 jobs 光标（alt+↓）
    io.emitInput('历史记录\r');
    pump();
    io.emitInput('\x12'); // ctrl+r 进入回搜态
    pump();
    io.emitInput('\x1b[1;3B'); // alt+↓ 激活 jobs 光标
    pump();
    const internal = backend as unknown as {
      jobPanel: { readonly cursorActive: boolean };
      editor: { isSearchingHistory(): boolean };
    };
    expect(internal.jobPanel.cursorActive).toBe(true);
    expect(internal.editor.isSearchingHistory()).toBe(true);

    // 按 Esc：应仅收 jobs 光标即 return，绝不穿透到 Layer ④ 编辑器取消回搜态
    io.emitInput('\x1b');
    escapePump(clock);
    expect(internal.jobPanel.cursorActive).toBe(false);
    expect(internal.editor.isSearchingHistory()).toBe(true); // 修前红：缺 return，Esc 穿透取消回搜态
  });

  it('丙 N9：openSessions 消费 init?.initialDensity / init?.onDensityChange，无写盘回调时同步更新 sessionPickerView', async () => {
    const densities: string[] = [];
    // 1. 传入 init.initialDensity / init.onDensityChange 时优先消费 init
    const rig1 = makeInteractive({ sessionPickerView: 'normal' });
    const rows = [{ id: 's1', updatedAt: 1, active: false, title: '会话一' }];
    expect(
      rig1.backend.openSessions(
        rows,
        () => {},
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          initialDensity: 'dense',
          onDensityChange: (next) => {
            densities.push(next);
            return true;
          },
        },
      ),
    ).toBe(true);
    // 初始为 dense，按 ctrl+o 应切到 normal 并回调 init.onDensityChange
    rig1.io.emitInput('\x0f'); // ctrl+o
    rig1.pump();
    await new Promise((r) => setTimeout(r, 0));
    expect(densities).toEqual(['normal']); // 修前红：忽略 init，初始是 normal 切成了 dense 且不调 init.onDensityChange

    // 2. 无任何写盘回调时，按 ctrl+o 切换密度仍更新内存缓存 sessionPickerView，重开保持新密度
    const rig2 = makeInteractive({ sessionPickerView: 'normal' });
    expect(rig2.backend.openSessions(rows, () => {})).toBe(true);
    rig2.io.emitInput('\x0f'); // normal → dense
    rig2.pump();
    await new Promise((r) => setTimeout(r, 0));
    expect((rig2.backend as unknown as { sessionPickerView: string }).sessionPickerView).toBe('dense'); // 修前红：仍为 'normal'
  });

  it('【二轮甲 #2 修前红】R94：空栈主编辑器态恒启 controlKeysOnly，confirm(y) 后 150ms 主输入框输入 "yes" 不吞首字 y', async () => {
    const rig = makeInteractive();
    const p = rig.backend.confirm('继续吗？');
    rig.pump();
    rig.io.emitInput('y');
    rig.pump();
    await expect(p).resolves.toBe(true);
    // 150ms 内回到主聊天编辑器（stack.size === 0 && inputAsk === null）逐键输入 "yes"
    rig.clock.advance(150);
    rig.io.emitInput('y');
    rig.io.emitInput('e');
    rig.io.emitInput('s');
    rig.pump();
    expect(draftTextOf(rig.backend)).toBe('yes');
  });
});

/* ================= Wave 1b 状态泳道（R77 / R78 / R79 / R81——07 篇 L271 批 3c 规范先行） ================= */

/** 任务状态行结构化穿透（量高/态观测——draftTextOf 同例；字节面之外的非呈现态锁用） */
const taskLineOf = (backend: TuiBackend): { taskState: string; measure: (width: number) => number } =>
  (backend as unknown as { taskLine: { taskState: string; measure: (width: number) => number } }).taskLine;

describe('Wave 1b 状态泳道：R81 携因 / R78 详情行供数 / R79 压缩态（backend 调用位）', () => {
  it('【R81 修前红】agent_end(failed, errorMessage) → retry_wait_start：任务行出 `⚠ 原因 · 重试中 第 n/N 次`；resumed 续入清原因', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed', errorMessage: 'rate limited' });
    emit(backend, { type: 'retry_wait_start', attempt: 2, maxAttempts: 3, nextAt: Date.now() + 3_000 });
    const frame = stripAnsi(io.bytes);
    expect(frame).toContain('⚠ rate limited · 重试中 第 2/3 次'); // 修前红：无 ⚠ 无原因
    expect(frame).not.toContain('✗'); // 转轮不停不闪 ✗
    // resumed 续入 → 态① 原因清；再次 failed 无因 → 兜底现行形
    emit(backend, { type: 'retry_wait_end', outcome: 'resumed' });
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'failed' });
    emit(backend, { type: 'retry_wait_start', attempt: 3, maxAttempts: 3, nextAt: Date.now() + 3_000 });
    const frame2 = stripAnsi(io.bytes);
    expect(frame2).not.toContain('rate limited');
    expect(frame2).toContain('重试中 第 3/3 次');
    expect(frame2).not.toContain('⚠');
  });

  it('【思考相位任务行稳定呈现律·修前红；律二随流式节拍律批①翻档】多句纯散文思考 message_update 序列（句读落行中 / 句读恰落行尾 / 新行起头 / 句读后文字超宽折行）：任务行量高恒 1、段高恒 1、活头恒「思考中」（不逐字滚动）、括号段起点逐帧恒定、帧内无 `  └ `', () => {
    // 2026-12-09（07 篇 L271 批注）：R78「思考后续句入详情行」供数位退役——修前首句为活头、
    // 后续句入详情行，量高随句读与行界逐 delta 在 1 / 2（折行时至 4）间翻转，固定区每变一行
    // 主屏尾段即整段重排（`思考中` 标签行闪烁的根因）。
    // 2026-12-13 流式节拍律批①（07 篇 L272 ① / L352 翻档注）：律二「活头整行」的整行取法与逐 delta
    // 变长口径退役——纯散文思考固定显示「思考中」（修前活头 = 末条非空行整行，每 delta 变文令
    // 右侧括号段横跳）；粗体标题行的驻留窗更新另见同文件「活头最小驻留窗」专项锁
    const { io, backend, pump } = makeInteractive({}, 40);
    const probe = probeLayout(backend);
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    const cases: readonly (readonly [string, string])[] = [
      ['句读落行中', '先看配置。然后核对迁移脚本与连接串'], // 修前：首句活头 + 详情 1 行（量高 2）
      ['句读恰落行尾', '先看配置文件，再核对迁移脚本。'],
      ['新行起头', '先看配置文件，再核对迁移脚本。\n继续核对'], // 修前：活头随行界迁到新行
      // 非周期长行（周期文本会让中段子串在别处重复命中——锚失去唯一性）
      [
        '句读后文字超宽折行',
        '先看配置。然后逐项核对迁移脚本与数据库连接串的取值，再检查回滚预案与监控告警是否齐备，最后整理成清单归档备查',
      ], // 修前：详情 3 行（量高 4）
    ];
    const parenStarts = new Set<number>();
    for (const [label, thinking] of cases) {
      const from = io.bytes.length;
      emit(backend, { type: 'message_update', role: 'assistant', partial: mixedSnapshot([thinking], []) });
      pump();
      expect(taskLineOf(backend).measure(80), label).toBe(1); // 律一·量高恒一
      expect(probe.seen.at(-1)?.heights.task, label).toBe(1); // 任务行段高恒 1
      expect(stripAnsi(io.bytes.slice(from)), label).not.toContain('  └ '); // 夹具无工具卡——`  └ ` 只可能出自任务行详情行
      // 律二翻档：纯散文不出头——任务行本体活头段恒「思考中」（累计字节取屏面：活头未变即零重写）
      const taskRow = taskRowOf(io.bytes);
      expect(isTaskRowText(taskRow), label).toBe(true); // 任务行在屏
      expect(headSegmentOf(taskRow), label).toBe('思考中');
      parenStarts.add(taskRow.indexOf('('));
    }
    expect(parenStarts.size, '括号段起点列逐帧恒定——活头不再逐 delta 变长变短').toBe(1);
    backend.stop();
  });

  it('【R78】工具已在进度面板建行 → 详情行不出该工具行（面板尾行已呈现——避免双显）', () => {
    const { backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 'tc1', name: 'grep', arguments: {} });
    emit(backend, { type: 'tool_execution_update', toolCallId: 'tc1', update: '第一行输出\n末行输出' });
    expect(taskLineOf(backend).measure(80)).toBe(1); // 面板已为 tc1 建行——详情零占行
    emit(backend, { type: 'tool_execution_end', toolCallId: 'tc1', result: { content: [] } });
    expect(taskLineOf(backend).measure(80)).toBe(1);
  });

  it('【R79 修前红·批 2 定形】planning 帧入态「正在压缩上下文」+ 守恒；done 帧出 `• 上下文已压缩 · 令牌 · 耗时`；缓动上限到点归闲；记录缺席的回放形不附时长', () => {
    const rig = makeInteractive();
    rig.io.bytes = '';
    const startedAt = rig.clock.now() - 8_000; // 事件时刻 = 8s 前（身份键兼独立计时起点）
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'planning', startedAt } },
      true,
    );
    rig.pump();
    let frame = stripAnsi(rig.io.bytes);
    expect(frame).toContain('正在压缩上下文');
    expect(frame).toContain('(8s'); // 独立计时起点 = 进度帧 startedAt
    expect(taskLineOf(rig.backend).taskState).toBe('compacting');
    // 压缩在场：run 事件不改写压缩头（守恒律）
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    expect(taskLineOf(rig.backend).taskState).toBe('compacting');
    // done 帧 → 完成行携令牌两读数与耗时（doneArrivedAt − startedAt = 10s）
    rig.clock.advance(2_000);
    rig.io.bytes = '';
    rig.backend.onEnvelope(
      {
        sessionId: 's1',
        event: { type: 'compaction_progress', stage: 'done', startedAt, tokensBefore: 205_000, tokensAfter: 81_000 },
      },
      true,
    );
    rig.pump();
    frame = stripAnsi(rig.io.bytes);
    expect(frame).toContain('上下文已压缩 · 205K → 81K · 10s');
    // 缓动延后上限到点 = 删记录 + 复原律（守恒探针 agent_start 已起 run → 复原态①
    // 在飞重建；归闲路见 vetoed 例）
    rig.clock.advance(COMPACTION_SETTLE_MAX_MS);
    expect(taskLineOf(rig.backend).taskState).toBe('working');
    // 回放形（未见任何进度帧 / 记录已清）：end completed 仍出 info 但不附令牌与时长
    rig.io.bytes = '';
    rig.backend.applyCompactionEndMirror('s1', 'completed');
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('上下文已压缩');
    expect(stripAnsi(rig.io.bytes)).not.toContain('上下文已压缩 ·');
    rig.backend.stop();
  });

  it('【R99 修前红】收尾行指标段：工具累计时长（start→end 注入钟差）+ 模型调用计数与累计时长（assistant message 起止）；未收口工具不计', () => {
    let t = 0;
    const { io, backend } = makeBackend({ now: () => t });
    emit(backend, { type: 'agent_start' });
    // 模型调用一：message_start → message_end 8s
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 8_000;
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 't1', name: 'grep', arguments: {} }],
        usage,
        stopReason: 'toolUse',
        timestamp: 1,
      },
    });
    // 工具一：start → end 12s
    emit(backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    t += 12_000;
    emit(backend, { type: 'tool_execution_end', toolCallId: 't1', result: { content: [] } });
    // 模型调用二：4s；随后一个未收口工具（agent_end 前无 end——不计）
    emit(backend, { type: 'message_start', role: 'assistant' });
    t += 4_000;
    emit(backend, { type: 'message_end', message: assistantMsg('答') });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't2', name: 'read', arguments: {} });
    t += 30_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 60_000 });
    const d = new Date(54_000); // 时刻 = run 终点注入钟（8+12+4+30 = 54s；h23 缺省——makeBackend 钉 h23）
    const hmAt = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    expect(stripAnsi(io.bytes)).toContain('  用时 1m 0s •'); // R99 段间 •
    expect(stripAnsi(io.bytes)).toContain(`• ${hmAt} • 工具 2 次（12s） • 模型 2 次（12s）`); // 修前红：` · ` 串接、无时长段
    // 新 run 清账：零累计 → 括号段省
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'tool_execution_start', toolCallId: 't3', name: 'grep', arguments: {} });
    t += 5_000;
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed', durationMs: 5_000 });
    expect(stripAnsi(io.bytes)).toContain('• 工具 1 次');
    expect(stripAnsi(io.bytes)).not.toContain('（');
  });

  it('【R79】手动路（reason=manual）成功收尾不出 info（回执归 /compact 命令腿携耗时）；失败仍走态④', () => {
    const rig = makeInteractive();
    rig.io.bytes = '';
    // 手动旗在 start 镜像暂存，closing 迁移拍快照——done 判据取快照
    rig.backend.applyCompactionStartMirror('s1', true);
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'planning', startedAt: 0 } },
      true,
    );
    rig.pump();
    rig.backend.applyCompactionEndMirror('s1', 'completed');
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'done', startedAt: 0 } },
      true,
    );
    rig.clock.advance(COMPACTION_SETTLE_MAX_MS);
    expect(stripAnsi(rig.io.bytes)).not.toContain('上下文已压缩');
    expect(taskLineOf(rig.backend).taskState).toBe('idle');
    // 失败路不收手旗影响——仍落态④
    rig.io.bytes = '';
    rig.backend.applyCompactionStartMirror('s1', true);
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'planning', startedAt: 1_000 } },
      true,
    );
    rig.pump();
    rig.backend.applyCompactionEndMirror('s1', 'failed', '摘要通道失败');
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('✗ 失败 · 摘要通道失败');
    expect(taskLineOf(rig.backend).taskState).toBe('error');
    rig.backend.stop();
  });

  it('【R79】end failed → 态④携因（✗ 失败 · 原因）；vetoed / aborted → 删记录走复原律（⑤在场归闲、零完成行）', () => {
    const rig = makeInteractive();
    rig.io.bytes = '';
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'summarizing', startedAt: 0 } },
      true,
    );
    rig.pump();
    expect(taskLineOf(rig.backend).taskState).toBe('compacting');
    // 首帧同形锁：量高 2（详情单行）、详情行不定形阶段词在场
    expect(taskLineOf(rig.backend).measure(COLS)).toBe(2);
    expect(stripAnsi(rig.io.bytes)).toContain('生成摘要');
    // vetoed：删记录 + 复原律（④不在屏、无在飞驱动 → 归闲；零完成行）
    rig.backend.applyCompactionEndMirror('s1', 'vetoed');
    rig.pump();
    expect(taskLineOf(rig.backend).taskState).toBe('idle');
    expect(stripAnsi(rig.io.bytes)).not.toContain('上下文已压缩');
    // failed：态④携因（④ > ⑤——压缩头让位）
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'summarizing', startedAt: 5_000 } },
      true,
    );
    rig.pump();
    rig.io.bytes = '';
    rig.backend.applyCompactionEndMirror('s1', 'failed', '摘要通道失败');
    rig.pump();
    const frame = stripAnsi(rig.io.bytes);
    expect(frame).toContain('✗ 失败 · 摘要通道失败');
    expect(taskLineOf(rig.backend).taskState).toBe('error');
    rig.backend.stop();
  });

  it('【B-F6→批 2 定形】切焦不清压缩记录：同焦重画重建态⑤；非聚焦完成行进待吐账、回看补吐一次且不附假时长', () => {
    const rig = makeInteractive();
    rig.io.bytes = '';
    const startedAt = rig.clock.now() - 5_000;
    // s1 手动压缩在途（记录按会话分账——切焦不清、任务行零写）
    rig.backend.applyCompactionStartMirror('s1', true);
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'compaction_progress', stage: 'planning', startedAt } },
      true,
    );
    rig.pump();
    expect(taskLineOf(rig.backend).taskState).toBe('compacting');
    // 同焦重画：记录在场 = 任务行最后写呈⑤（重建不清账）
    rig.backend.onRepaint('s1', [], null);
    expect(taskLineOf(rig.backend).taskState).toBe('compacting');
    // 切焦 s2：s1 记录留存、新焦无记录 = 不呈⑤
    rig.backend.onRepaint('sess-other-2', [], null);
    expect(taskLineOf(rig.backend).taskState).toBe('idle');
    // 非聚焦会话（s-other-3）自动压缩 completed 且记录缺席 → 回放形行进待吐账，非聚焦零直出
    rig.clock.advance(5_000);
    const before = rig.io.bytes;
    rig.backend.applyCompactionEndMirror('sess-other-3', 'completed');
    rig.pump();
    expect(stripAnsi(rig.io.bytes.slice(before.length))).not.toContain('上下文已压缩');
    // 回看 s-other-3：待吐账在救助重放之后补吐一次、不附假时长（记录缺席无耗时）
    rig.io.bytes = '';
    rig.backend.onRepaint('sess-other-3', [], null);
    rig.pump();
    let out = stripAnsi(rig.io.bytes);
    expect(out).toContain('上下文已压缩');
    expect(out).not.toContain('上下文已压缩 ·');
    expect(out.split('上下文已压缩').length - 1).toBe(1); // 只吐一次（持久行随重建重放一份）
    // 补吐即清账：再次重画不新增行（持久瞬时行由重建重放一份，非账重放）
    rig.io.bytes = '';
    rig.backend.onRepaint('sess-other-3', [], null);
    rig.pump();
    out = stripAnsi(rig.io.bytes);
    expect(out.split('上下文已压缩').length - 1).toBe(1);
    rig.backend.stop();
  });
});

/**
 * R78 × 屏幕 B4 合流——任务行详情行按量高给位与让位律（07 篇 L271 落码注）：
 * `layoutFixed` 入参 `taskWanted` = 任务行想占行数（taskLine.measure：1 + 内联溢出行 + 详情行）；
 * header 行沿「最小必保段超截断预算时整段隐」律，详情行是最低优先让位腿——只在 overlay /
 * ask 行 / 编辑器必保下限 / 排队预览 / 后台任务行 / 状态行占位后的余量内取行；让出的行回归
 * 编辑器帽内余量；段高 = header + 实得详情行数；R-e「任务运行态」推断沿段高 > 0。
 */
describe('R78 × 屏幕 B4 合流：layoutFixed 任务行按量高给位与让位律（07 篇 L271 落码注）', () => {
  /** 布局输入速构（缺省 = 空闲固定区：仅编辑器 + 状态行；各测试按需覆写） */
  const measureOf = (over: Partial<FixedLayoutMeasure> = {}): FixedLayoutMeasure => ({
    columns: 80,
    rows: 40,
    editorMeasure: 5,
    editorContentRows: 1,
    editorSearchRows: 0,
    todo: 0,
    taskWanted: 0,
    groupedQueueLines: [],
    queuePreviews: [],
    queueLegacyEnabled: false,
    popup: 0,
    overlayRegular: [],
    overlayApproval: [],
    askRows: 0,
    tool: 0,
    statusWanted: 1,
    jobsWanted: 0,
    renderSegments: {
      todo: () => {},
      task: () => {},
      popup: () => {},
      editor: () => {},
      ask: () => {},
      tool: () => {},
      status: () => {},
      jobs: () => {},
    },
    ...over,
  });
  /** 段高读回（id → height；未入列 = undefined） */
  const heightOf = (m: FixedLayoutMeasure, id: string): number | undefined =>
    layoutFixed(m).layout.segments.find((seg) => seg.id === id)?.height;
  /** 固定高 overlay 桩（measure 恒返给定行） */
  const overlayOf = (height: number): OverlayContent => ({
    measure: () => height,
    render: () => {},
    handleEvent: () => true,
  });

  it('【修前红】详情 3 行 + 充裕屏 → 任务行段高 4（header + 3 详情行）；其余段不受扰', () => {
    // 修前：layoutFixed 按布尔给 1 行——段高恒 1，本锁红
    expect(heightOf(measureOf({ taskWanted: 4 }), 'task')).toBe(4);
    expect(heightOf(measureOf({ taskWanted: 4 }), 'editor')).toBe(5);
    expect(heightOf(measureOf({ taskWanted: 4 }), 'status')).toBe(1);
    // 逐级：想占 2 / 3 → 段高 2 / 3
    expect(heightOf(measureOf({ taskWanted: 2 }), 'task')).toBe(2);
    expect(heightOf(measureOf({ taskWanted: 3 }), 'task')).toBe(3);
  });

  it('空详情零占行 / 无详情形与修前逐字节等价：想占 1 → 段高 1、编辑器与状态行分配同修前算术；离场 0 → 零段', () => {
    expect(heightOf(measureOf({ taskWanted: 1 }), 'task')).toBe(1);
    const plain = layoutFixed(measureOf({ taskWanted: 1 }));
    const idle = layoutFixed(measureOf({ taskWanted: 0 }));
    // 在场仅差任务行 1 行：编辑器 / 状态行段高一致，总高恰差 1
    expect(heightOf(measureOf({ taskWanted: 1 }), 'editor')).toBe(heightOf(measureOf({ taskWanted: 0 }), 'editor'));
    expect(plain.layout.total).toBe(idle.layout.total + 1);
    expect(idle.layout.segments.some((seg) => seg.id === 'task')).toBe(false);
    // header 恒先保、详情全让（9 行屏预算 8，overlay 占 5 + 编辑器下限 1 + 状态行 1 + header 1 = 8 恰满 → header 在场、详情全让）；
    // R69 四勘合流：任务行不入 overlayCap（8 − 状态行 1 − 编辑器保底槽 1 = 6），overlay 想占 7 时恒满高族先取 6、任务行让位隐
    expect(heightOf(measureOf({ rows: 9, taskWanted: 1, overlayRegular: [overlayOf(5)] }), 'task')).toBe(1);
    expect(heightOf(measureOf({ rows: 9, taskWanted: 4, overlayRegular: [overlayOf(5)] }), 'task')).toBe(1);
    expect(heightOf(measureOf({ rows: 9, taskWanted: 4, overlayRegular: [overlayOf(5)] }), 'overlay')).toBe(5);
    expect(heightOf(measureOf({ rows: 9, taskWanted: 4, overlayRegular: [overlayOf(7)] }), 'overlay')).toBe(6);
    expect(heightOf(measureOf({ rows: 9, taskWanted: 4, overlayRegular: [overlayOf(7)] }), 'task')).toBeUndefined();
  });

  it('24 行屏 + 详情行 + 长稿 → 详情行按余量截且编辑器必保下限不破（让出的行回归编辑器帽内余量）', () => {
    // 24 行屏：预算 23；长稿帽内内容 7 行（editorMeasure 9 = 内容 7 + 垫 2）→ 必保下限 7。
    // 充裕形：overlay 缺席 → 余量 23 − (7 + 1 + 1) = 14 → 详情 3 行全得
    const roomy = measureOf({ rows: 24, taskWanted: 4, editorMeasure: 9, editorContentRows: 7 });
    expect(heightOf(roomy, 'task')).toBe(4);
    expect(heightOf(roomy, 'editor')).toBe(9); // 帽内余量充足——编辑器全量（内容 7 + 垫 2）
    // overlay 12 行占位后余量 23 − (12 + 7 + 1 + 1) = 2 → 详情截 2 行（段高 3）
    const cut = measureOf({
      rows: 24,
      taskWanted: 4,
      editorMeasure: 9,
      editorContentRows: 7,
      overlayRegular: [overlayOf(12)],
    });
    expect(heightOf(cut, 'task')).toBe(3);
    expect(heightOf(cut, 'overlay')).toBe(12);
    expect(heightOf(cut, 'editor')).toBe(7); // 必保下限不破（收至帽内内容高）
    expect(layoutFixed(cut).layout.total).toBeLessThanOrEqual(23); // 梯总额 + 外挂腿 ≤ 截断预算
    // overlay 14 行 → 余量 0 → 详情全让（段高 1，header 恒先保）
    const squeezed = measureOf({
      rows: 24,
      taskWanted: 4,
      editorMeasure: 9,
      editorContentRows: 7,
      overlayRegular: [overlayOf(14)],
    });
    expect(heightOf(squeezed, 'task')).toBe(1);
    expect(heightOf(squeezed, 'editor')).toBe(7);
    // 让出的行回归编辑器：同屏同稿，详情全让形比详情全得形的编辑器余量不少（viewportRows 随 taskRows 实得减）
    expect(heightOf(squeezed, 'editor')!).toBeGreaterThanOrEqual(heightOf(cut, 'editor')!);
  });

  it('让位序：排队预览与后台任务行先于详情行占位（详情行是最低优先让位腿）；overlay 视口帽按 header 同值计（不为详情让位）', () => {
    // 24 行屏 + 长稿（下限 7）+ 排队 4 行 + 后台任务 5 行：余量 23 − (7 + 1 + 4 + 5 + 1) = 5 → 详情 3 行全得
    const both = measureOf({
      rows: 24,
      taskWanted: 4,
      editorMeasure: 9,
      editorContentRows: 7,
      groupedQueueLines: ['已排队 1：a', '  ↳ b', '  ↳ c', '  ↳ d'],
      jobsWanted: 5,
    });
    expect(heightOf(both, 'task')).toBe(4);
    expect(heightOf(both, 'queue')).toBe(4);
    expect(heightOf(both, 'jobs')).toBe(5);
    // 窄屏 16 行（预算 15）：排队满占 4、后台任务行钳幅 2（15 − 7 − 1 − 1 − 4 = 2）→ 余量 0 → 详情全让（header 恒保）
    const tight = measureOf({
      rows: 16,
      taskWanted: 4,
      editorMeasure: 9,
      editorContentRows: 7,
      groupedQueueLines: ['已排队 1：a', '  ↳ b', '  ↳ c', '  ↳ d'],
      jobsWanted: 5,
    });
    expect(heightOf(tight, 'task')).toBe(1);
    expect(heightOf(tight, 'queue')).toBe(4);
    expect(heightOf(tight, 'jobs')).toBe(2);
    expect(layoutFixed(tight).layout.total).toBeLessThanOrEqual(15);
  });

  it('任务行 render 回调收到的 region.height = 段高（header + 实得详情行数）——件内只写 region 内行', () => {
    const seen: number[] = [];
    const m = measureOf({
      taskWanted: 4,
      renderSegments: {
        todo: () => {},
        task: (_buffer, region) => {
          seen.push(region.height);
        },
        popup: () => {},
        editor: () => {},
        ask: () => {},
        tool: () => {},
        status: () => {},
        jobs: () => {},
      },
    });
    const { layout } = layoutFixed(m);
    const grid = new CellGrid(80, layout.total);
    for (const seg of layout.segments) seg.render(grid, { row: 0, col: 0, width: 80, height: seg.height });
    expect(seen).toEqual([4]);
  });

  it('【修前红】帧证据：详情 3 行 + 充裕屏 → 任务行段高 4、帧内 `  └ ` 首行与 4 空格续行可见；无详情帧不含 `  └ ` 转折行', () => {
    // 修前：固定区只给 1 行——详情行不入帧（render 只写 region 内行），本锁红
    const { io, backend, pump } = makeInteractive({}, 40);
    type LayoutProbe = { ids: string[]; taskHeight: number };
    const seen: LayoutProbe[] = [];
    const probe = backend as unknown as {
      driver: {
        setFixedLayout(layout: { segments: readonly { id: string; height: number }[] }, options?: unknown): void;
      };
    };
    const orig = probe.driver.setFixedLayout.bind(probe.driver);
    probe.driver.setFixedLayout = (layout, options) => {
      seen.push({
        ids: layout.segments.map((seg) => seg.id),
        taskHeight: layout.segments.find((s) => s.id === 'task')?.height ?? 0,
      });
      orig(layout, options);
    };
    // 无详情形：忙态 header 1 行、帧内无 `  └ `
    emit(backend, { type: 'agent_start' });
    pump();
    expect(seen.at(-1)?.taskHeight).toBe(1);
    expect(io.bytes).not.toContain('  └ ');
    // 详情 3 行 → 段高 4、`  └ ` 首行 + 4 空格续行上屏。载体 = 任务行组件供数位直驱（态①
    // 受理详情行）：思考供数位已于 2026-12-09（律一·量高恒一）退役，编排层现码零多行
    // 详情供数位——本锁只守 layoutFixed「任务行按量高给位」的帧证据
    const taskLineProbe = (backend as unknown as { taskLine: { setDetailsText(text: string): void } }).taskLine;
    const tail = '后续句'.repeat(60); // 180 字 → 内容宽 76 → 3 折行
    taskLineProbe.setDetailsText(tail);
    pump();
    expect(taskLineOf(backend).measure(80)).toBe(4);
    expect(seen.at(-1)?.taskHeight).toBe(4);
    const frame = stripAnsi(io.bytes);
    expect(frame).toContain('  └ 后续句'); // `  └ ` 首行（header 行之后另起一行）
    // 4 空格续行两行（帽 3 行 = 首行 + 2 续行；CJK 按字素硬折——续行首字随折点浮动，以 4 空格前缀 + 尾句字锚定）
    expect(frame.match(/    [后续句]/g)?.length ?? 0).toBe(2);
    expect(frame).toMatch(/后续…› 输入消息…/); // 末行 `…` 收口（帽 3 行末行省略号）后接编辑器行
    // 详情收场（态迁移连清详情）：段高回 1
    emit(backend, {
      type: 'message_end',
      message: mixedSnapshot([`先看配置。${tail}`], ['答']),
    });
    pump();
    expect(seen.at(-1)?.taskHeight).toBe(1);
    emit(backend, { type: 'agent_end', status: 'completed' });
    backend.stop();
  });
});

/* ================= R73 桌面通知第五档 / notifyCondition / 空闲才响铃 / 测试入口（07 篇 L282 件 7 批注） ================= */

describe('R73 桌面通知第五档、通知时机条件、空闲才响铃与测试入口', () => {
  const osc9 = { desktopNotify: 'osc9' as const, notifyEnv: {} };
  /** OSC 9 桌面通知帧过滤（件 7 组同形——组内局部） */
  const notifyFrames = (io: MemoryTerminalIO): string[] =>
    io.frames.filter((f) => f.startsWith('\x1b]9;') && !f.startsWith('\x1b]9;4;'));
  /** 终端失焦驱动（CSI O——backend 解码器消费） */
  const blur = (io: MemoryTerminalIO): void => io.emitInput('\x1b[O');

  it('【R73 修前红】input() 开窗 + 未聚焦 + 窗到点 → osc.notify 收到「问题：…」（标题帽 30 字素）', async () => {
    const rig = makeInteractive(osc9);
    blur(rig.io);
    const p = rig.backend.input('继续执行下一步吗？');
    rig.pump();
    expect(notifyFrames(rig.io)).toEqual([]); // 窗内未发
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual(['\x1b]9;问题：继续执行下一步吗？\x07']); // 修前红：零帧
    // 应答收口（窗后应答——通知已发，无撤账义）
    rig.io.emitInput('好\r');
    rig.pump();
    await expect(p).resolves.toBe('好');
    rig.backend.stop();
  });

  it('【R73】select() / confirm() 开窗同形两锁：未聚焦窗到点各发「问题：{标题}」', async () => {
    const sel = makeInteractive(osc9);
    blur(sel.io);
    const ps = sel.backend.select('选一个', [{ value: 'a', label: '甲' }]);
    sel.pump();
    sel.clock.advance(250);
    expect(notifyFrames(sel.io)).toEqual(['\x1b]9;问题：选一个\x07']);
    sel.backend.stop(); // 悬置 ask 收口
    void ps;
    const cf = makeInteractive(osc9);
    blur(cf.io);
    const pc = cf.backend.confirm('确定删除？');
    cf.pump();
    cf.clock.advance(250);
    expect(notifyFrames(cf.io)).toEqual(['\x1b]9;问题：确定删除？\x07']);
    cf.backend.stop();
    void pc;
  });

  it('【R73】应答提交于窗内 → 零通知（应答即撤账）；取消同路', async () => {
    const rig = makeInteractive(osc9);
    blur(rig.io);
    const p = rig.backend.input('填什么？');
    rig.pump();
    rig.io.emitInput('答案\r'); // 窗内应答
    rig.pump();
    await expect(p).resolves.toBe('答案');
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual([]);
    // 取消（ctrl+c）同路撤账
    const p2 = rig.backend.input('再问一个');
    rig.pump();
    rig.io.emitInput('\x03');
    rig.pump();
    await expect(p2).resolves.toBe('');
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual([]);
  });

  it('【B-F1 修前红】confirm() / select() 预中止 signal 早退零入账；开窗 50ms 后 signal abort 撤账，250ms 到点零通知', async () => {
    // ① 预中止入参：confirm / select 均直接收保守值且 250ms 后零通知
    const pre = makeInteractive(osc9);
    blur(pre.io);
    await expect(pre.backend.confirm('已中止的确认', { signal: AbortSignal.abort() })).resolves.toBe(false);
    await expect(
      pre.backend.select('已中止的选择', [{ value: 'a', label: '甲' }], { signal: AbortSignal.abort() }),
    ).resolves.toBe('');
    pre.clock.advance(250);
    expect(notifyFrames(pre.io)).toEqual([]);
    pre.backend.stop();
    // ② 开窗 50ms 后 abort：confirm 撤账，250ms 后零通知
    const ac1 = new AbortController();
    const cf = makeInteractive(osc9);
    blur(cf.io);
    const p1 = cf.backend.confirm('窗内中止的确认', { signal: ac1.signal });
    cf.pump();
    cf.clock.advance(50);
    ac1.abort();
    await expect(p1).resolves.toBe(false);
    cf.clock.advance(250);
    expect(notifyFrames(cf.io)).toEqual([]);
    cf.backend.stop();
    // ③ 开窗 50ms 后 abort：select 撤账，250ms 后零通知
    const ac2 = new AbortController();
    const sel = makeInteractive(osc9);
    blur(sel.io);
    const p2 = sel.backend.select('窗内中止的选择', [{ value: 'a', label: '甲' }], { signal: ac2.signal });
    sel.pump();
    sel.clock.advance(50);
    ac2.abort();
    await expect(p2).resolves.toBe('');
    sel.clock.advance(250);
    expect(notifyFrames(sel.io)).toEqual([]);
    sel.backend.stop();
  });

  it('【R73】档白名单不含第五档 → 零账；含第五档照发', () => {
    const off = makeInteractive({ ...osc9, notifyTriggers: ['turn-completed'] });
    blur(off.io);
    void off.backend.input('问');
    off.pump();
    off.clock.advance(250);
    expect(notifyFrames(off.io)).toEqual([]);
    off.backend.stop();
    const on = makeInteractive({ ...osc9, notifyTriggers: ['question-waiting'] });
    blur(on.io);
    void on.backend.input('问');
    on.pump();
    on.clock.advance(250);
    expect(notifyFrames(on.io)).toEqual(['\x1b]9;问题：问\x07']);
    on.backend.stop();
  });

  it('【R73】同窗审批与提问并存只发一条且文案为后到者（同级 1 后到覆盖先到）', () => {
    const a = makeInteractive(osc9);
    blur(a.io);
    void a.backend.askApproval('s1', { summary: '删文件' });
    void a.backend.input('确认吗');
    a.pump();
    a.clock.advance(250);
    expect(notifyFrames(a.io)).toEqual(['\x1b]9;问题：确认吗\x07']); // 后到 = 提问
    a.backend.stop();
    const b = makeInteractive(osc9);
    blur(b.io);
    void b.backend.input('确认吗');
    void b.backend.askApproval('s1', { summary: '删文件' });
    b.pump();
    b.clock.advance(250);
    expect(notifyFrames(b.io)).toEqual(['\x1b]9;等待审批：删文件\x07']); // 后到 = 审批
    b.backend.stop();
  });

  it('【R73 修前红】always 档聚焦仍发（聚焦弃律的显式退路）；缺省 unfocused 档聚焦弃维持', () => {
    const always = makeBackend({ ...osc9, notifyCondition: 'always' });
    emit(always.backend, { type: 'agent_end', status: 'aborted' }); // 缺省聚焦——always 档照发
    expect(notifyFrames(always.io)).toEqual(['\x1b]9;本轮已中止\x07']);
    always.backend.stop();
    const idle = makeBackend(osc9);
    emit(idle.backend, { type: 'agent_end', status: 'aborted' }); // 缺省聚焦——弃
    expect(notifyFrames(idle.io)).toEqual([]);
    idle.backend.stop();
  });

  it('【R73 修前红】空闲才响铃：会话 agent_end completed 后 250ms 内同会话 agent_start → osc.notify 零调用；他会话在飞不弃', () => {
    const rig = makeInteractive(osc9);
    blur(rig.io);
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'message_end', message: assistantMsg('答') } }, true);
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true); // 入账起窗
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true); // 候跑链已起跑
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual([]); // 修前红：仍发「本轮完成：答」
    // 他会话在飞不弃：s2 在飞、s1 完成 → 照发
    rig.backend.onEnvelope({ sessionId: 's2', event: { type: 'agent_start' } }, false);
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'aborted' } }, true);
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual(['\x1b]9;本轮已中止\x07']);
    rig.backend.stop();
  });

  it('【B-N4】250ms 窗内同会话 agent_start → agent_end(failed) 短 run 回零后到点仍零旧完成通知（独立击杀 BM8a）', () => {
    const rig = makeInteractive(osc9);
    blur(rig.io);
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'message_end', message: assistantMsg('旧轮完成') } },
      true,
    );
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_end', status: 'completed' } }, true); // 入账起 250ms 窗
    rig.clock.advance(50);
    // 同会话后继短 run 起跑并随即 failed（揭示延后不入新通知，inFlightBySession 回 0）——
    // 唯有 agent_start 主动清 pendingNotice 才能阻止到点误发旧「本轮完成：旧轮完成」
    rig.backend.onEnvelope({ sessionId: 's1', event: { type: 'agent_start' } }, true);
    rig.backend.onEnvelope(
      { sessionId: 's1', event: { type: 'agent_end', status: 'failed', errorMessage: '临时错' } },
      true,
    );
    rig.clock.advance(250);
    expect(notifyFrames(rig.io)).toEqual([]);
    rig.backend.stop();
  });

  it('【R73】goal 相位 running（空闲探针命中）→ 零调用', () => {
    const probed: string[] = [];
    const rig = makeInteractive({
      ...osc9,
      noticeBusyProbe: (sessionId) => {
        probed.push(sessionId);
        return true; // goal 相位 running——该会话不空闲
      },
    });
    blur(rig.io);
    emit(rig.backend, { type: 'agent_end', status: 'completed' });
    rig.clock.advance(250); // 窗到点——flushNotice 现判空闲探针
    expect(probed).toEqual([SESSION]); // 探针按入账会话查
    expect(notifyFrames(rig.io)).toEqual([]); // 不空闲——弃发不补发
    rig.backend.stop();
  });

  it('【R73 修前红】notifyTest：载波关 → false；聚焦且 unfocused 档仍写出（绕焦点门）；pending 在场重复触发不再排程', () => {
    const off = makeBackend({ desktopNotify: 'off' });
    expect(off.backend.notifyTest()).toBe(false); // 载波关
    expect(stripAnsi(off.io.bytes)).toContain('测试通知未能发出');
    off.backend.stop();
    const rig = makeInteractive(osc9); // 缺省聚焦 + unfocused 档——测试通知仍写出（临时绕焦点门）
    rig.io.bytes = '';
    expect(rig.backend.notifyTest()).toBe(true);
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('测试通知已排程：5 秒后发出');
    expect(notifyFrames(rig.io)).toEqual([]); // 5 秒前零写出
    rig.io.bytes = '';
    expect(rig.backend.notifyTest()).toBe(false); // 已在排程——不再排程
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('已有测试通知在排程');
    rig.io.frames.length = 0;
    rig.io.bytes = '';
    rig.clock.advance(5_000);
    rig.pump();
    expect(notifyFrames(rig.io)).toEqual(['\x1b]9;berry-agent 测试通知\x07']); // 恰一条
    expect(stripAnsi(rig.io.bytes)).toContain('测试通知已发出');
    // 到点后可再触发
    rig.io.frames.length = 0;
    expect(rig.backend.notifyTest()).toBe(true);
    rig.backend.stop(); // 排程随 stop 摘针
    rig.io.frames.length = 0;
    rig.clock.advance(6_000);
    expect(notifyFrames(rig.io)).toEqual([]);
  });

  it('【B-F4 修前红】Ghostty 焦点现算与失焦双锁：聚焦排程携 hint → 发送前失焦回执无 Ghostty 聚焦提示；失焦排程无 hint → 发送前切回聚焦则补提示', () => {
    // ① Ghostty 排程聚焦 → 5 秒窗内失焦（\x1b[O）→ 发送回执无 Ghostty 聚焦提示
    const g1 = makeInteractive({ desktopNotify: 'osc9', notifyEnv: { TERM_PROGRAM: 'ghostty' } });
    g1.backend.notifyTest();
    g1.pump();
    expect(stripAnsi(g1.io.bytes)).toContain('Ghostty 在聚焦时不显示横幅');
    blur(g1.io); // 用户按提示切到其他窗口
    g1.io.bytes = '';
    g1.clock.advance(5_000);
    g1.pump();
    const sentUnfocused = stripAnsi(g1.io.bytes);
    expect(sentUnfocused).toContain('测试通知已发出——请查看系统通知');
    expect(sentUnfocused).not.toContain('Ghostty 在聚焦时不显示横幅');
    g1.backend.stop();
    // ② Ghostty 失焦排程 → 排程回执无 hint；5 秒窗内切回聚焦（\x1b[I）→ 发送回执现读聚焦态带提示
    const g2 = makeInteractive({ desktopNotify: 'osc9', notifyEnv: { TERM_PROGRAM: 'ghostty' } });
    blur(g2.io);
    g2.io.bytes = '';
    g2.backend.notifyTest();
    g2.pump();
    expect(stripAnsi(g2.io.bytes)).not.toContain('Ghostty');
    g2.io.emitInput('\x1b[I'); // 发送前切回聚焦
    g2.io.bytes = '';
    g2.clock.advance(5_000);
    g2.pump();
    expect(stripAnsi(g2.io.bytes)).toContain('测试通知已发出——Ghostty 在聚焦时不显示横幅，请查看系统通知设置');
    g2.backend.stop();
    // ③ 非 Ghostty（kitty）聚焦排程与发送均无 Ghostty 提示
    const k = makeInteractive({ desktopNotify: 'osc9', notifyEnv: { TERM_PROGRAM: 'kitty' } });
    k.backend.notifyTest();
    k.pump();
    expect(k.io.bytes).not.toContain('Ghostty');
    k.backend.stop();
  });
});

describe('R87 /status `c` 键复制（07 篇 L293 排版批注——writeClipboard 同柄 / 回执三态）', () => {
  const STATUS_DATA: StatusPanelData = {
    version: '0.2.0',
    model: 'faux/test-model',
    modelCount: 3,
    modelCredential: 'ready',
    modelCredentialKey: 'sk-status-full-9999',
    sessionId: 'sess-1234567890abcdef',
    cwdLabel: 'berry-agent',
    turns: 7,
    dataDir: '/tmp/berry-home',
    theme: 'dark',
    env: [],
    tokenUsage: { input: 1_500, output: 500 },
  };

  it('【修前红】c 键 → writeClipboard 收到整段状态文本（OSC 52 写出）+ 收屏后回执「已复制状态文本」；上下文行由 backend 自持账供数', () => {
    const { io, backend } = makeBackend({}, 30); // 高窗——整卡入视口
    emit(backend, { type: 'context_usage', usedTokens: 12_000, maxTokens: 100_000 }); // backend 自持上下文账
    io.bytes = '';
    expect(backend.openStatus(STATUS_DATA)).toBe(true);
    expect(stripAnsi(io.bytes)).toContain('Token 用量:'); // R87 排版形（label:）
    expect(stripAnsi(io.bytes)).toContain('剩 ');
    io.bytes = '';
    io.emitInput('c'); // kitty 轨 text 路
    expect(io.bytes).toContain('\x1b]52;c;'); // OSC 52 复制写出（writeClipboard 同柄）
    const decoded = Buffer.from(/\x1b\]52;c;([A-Za-z0-9+/=]*)/.exec(io.bytes)![1]!, 'base64').toString('utf8');
    expect(decoded).toContain('── 运行时 ──');
    // env 空 → 最长标签「Token 用量」10 → 值列 15；冒号 + 补齐形（R87 FieldFormatter）
    expect(decoded).toContain(`  版本:${' '.repeat(15 - 7)}0.2.0`);
    expect(decoded).toContain('sess-1234567890abcdef');
    io.emitInput('q'); // 收屏
    expect(stripAnsi(io.bytes)).toContain('已复制状态文本');
    backend.stop();
  });

  it('用量行与 /usage 同源数值相等（/status Token 用量 total == compact(input+output)；/usage 非缓存合计 == 紧凑形(input+output)）', () => {
    const summary = {
      turns: 3,
      input: 1_500,
      output: 500,
      cacheRead: 9_000,
      cacheWrite: 0,
      totalTokens: 11_000,
      cost: 0,
      currency: null,
    };
    const statusLines = buildStatusLines({
      ...STATUS_DATA,
      tokenUsage: { input: summary.input, output: summary.output },
    });
    const usageLines = buildUsageLines(summary);
    const statusRow = statusLines.find((line) => line.startsWith('  Token 用量:'))!;
    expect(statusRow.slice(statusRow.indexOf(':') + 1).trim()).toBe('2K total（1.5K input + 500 output）');
    expect(formatTokensCompact(summary.input + summary.output)).toBe('2K');
    const usageRow = usageLines.find((line) => line.startsWith('  非缓存合计:'))!;
    expect(usageRow.slice(usageRow.indexOf(':') + 1).trim()).toBe('2K'); // 紧凑形同数（修前红：千位分组「2,000」）
    // 合计行整串等值（值列补齐空格随行锁——07 篇 L278 快照位不补位的判别锁：补位形是「    11K」；
    // 此前的 endsWith('11K') 对补位形同样成立、不具判别力）
    const totalRow = '  合计（含缓存）:';
    expect(usageLines.find((line) => line.startsWith(totalRow))).toBe(
      `${totalRow}${' '.repeat(19 - stringWidth(totalRow))}11K`,
    );
  });
});

/* ==================================================================================================
 * 屏幕模型 B6——双模式参数化用例（tui-screen 设计稿 §9.2 / §10 B6 验收）
 *
 * `describe.each(['inline', 'owned'])` 驱动同一组交互脚本（MemoryTerminalIO + 假钟）：断言面统一为
 * 「可见行文本 + 光标位 + 键路由终局」，两模式同一期望；差异只在 owned 专属组（1049 / 鼠标 /
 * 几何 / 离底提示）。inline 分支的期望与既有用例同值（缺省装配零回归的构造保证——既有 inline
 * 用例期望值一个不改）。
 * ================================================================================================== */

type ScreenMode = 'inline' | 'owned';

/** owned 驱动工厂（编排层接线回调面经工厂注入——宿主 `transcriptMode: 'owned'` 同形） */
const ownedDriverFactory: ScreenDriverFactory = (io, options) => new OwnedDriver(io, options);

/** footer 段集注入（离底提示的承载位——V-4 三行栈行 2 教学提示位；无 footer 旧形无提示位） */
const FOOTER_RIG = {
  tiers: () => ({ mode: 'chat', thinking: null, sandbox: 'write', sandboxDanger: false }),
  cwdLabel: () => '/w',
};

/** 双模式 rig：同一交互脚本两模式各跑一遍——owned 经驱动工厂注入、几何 16 行给转录区留位 */
function makeModeRig(mode: ScreenMode, options: Partial<TuiBackendOptions> = {}, rows = 16, keepStartBytes = false) {
  const io = new MemoryTerminalIO(COLS, rows);
  const clock = new ManualClock();
  const calls: RigCalls = { submitted: [], interrupted: [], quit: 0, dispatched: [] };
  const backend = new TuiBackend(io, {
    externalEditor: async () => ({ status: 'missing-editor' as const }),
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    now: clock.now,
    fpsCap: 1e6,
    sessionId: 's1',
    onSubmit: (sessionId, text) => calls.submitted.push([sessionId, text]),
    onInterrupt: (sessionId) => calls.interrupted.push(sessionId),
    onQuit: () => {
      calls.quit += 1;
    },
    ...(mode === 'owned' ? { driver: ownedDriverFactory } : {}),
    ...options,
  });
  backend.start();
  if (!keepStartBytes) io.bytes = ''; // start 编舞字节不计入交互断言
  return { io, backend, clock, calls, mode, pump: () => clock.advance(1) };
}

/**
 * 帧末光标声明（两模式同一断言面）：owned 经 Engine 帧尾 `cup + SHOW_CURSOR` 落位（隐 → `HIDE_CURSOR`）；
 * inline 经 MainScreen 单帧 `cup + SHOW_CURSOR`（或旧直写 cup）。返回可见光标位（0 基）或 null（隐藏 / 无声明）。
 */
function cursorStateOf(out: string): { row: number; col: number } | null {
  const re = /\x1b\[(\d+);(\d+)H/g;
  let last: { row: number; col: number } | null = null;
  const shown = out.lastIndexOf('\x1b[?25h');
  const hidden = out.lastIndexOf('\x1b[?25l');
  if (shown >= 0 && shown > hidden) {
    // 兼容两种序：若 SHOW_CURSOR 之后仍有 cup 取其末个；否则按现行「先定位后显示」取 SHOW_CURSOR 之前末个 cup
    const after = out.slice(shown);
    let found: { row: number; col: number } | null = null;
    for (let m = re.exec(after); m !== null; m = re.exec(after)) {
      found = { row: Number(m[1]) - 1, col: Number(m[2]) - 1 };
    }
    if (found !== null) return found;
    re.lastIndex = 0;
    const before = out.slice(0, shown);
    for (let m = re.exec(before); m !== null; m = re.exec(before)) {
      found = { row: Number(m[1]) - 1, col: Number(m[2]) - 1 };
    }
    return found;
  }
  if (hidden >= 0 && hidden > shown) return null; // 显式隐藏
  for (let m = re.exec(out); m !== null; m = re.exec(out)) last = { row: Number(m[1]) - 1, col: Number(m[2]) - 1 };
  return last;
}

/** 可见行文本（ANSI 剥除——两模式同一断言面） */
const seen = (out: string): string => stripAnsi(out);

/** 字节计数 */
const countOf = (out: string, seq: string): number => out.split(seq).length - 1;

/** 驱动只读穿透（owned 专属断言的观测面——结构化穿透同 draftTextOf 先例） */
interface DriverFace {
  readonly geometry: { columns: number; ownsScreen: boolean; mouseReachable: boolean };
  readonly transcriptInteraction: { kind: string; footerText?: string } | null;
  readonly presentation?: 'compact' | 'detailed';
  readonly lifecycle: string;
}
const driverOf = (backend: TuiBackend): DriverFace => (backend as unknown as { driver: DriverFace }).driver;

/** 挂起 / 复起链 drainInput 闲窗驱动（同真挂起 describe 的 settle） */
const settleSuspend = async (clock: ManualClock): Promise<void> => {
  for (let elapsed = 0; elapsed < 2000; elapsed += 10) {
    clock.advance(10);
    await Promise.resolve();
    await Promise.resolve();
  }
};

/** 信号收账桩（同真挂起 describe 的 MemorySignals——零真进程纪律） */
class RigSignals implements ProcessSignalsSeam {
  readonly kills: Array<[number, string]> = [];
  private readonly contListeners: Array<() => void> = [];
  readonly pid = 4242;
  constructor(readonly platform: string = 'darwin') {}
  kill(pid: number, signal: string): void {
    this.kills.push([pid, signal]);
  }
  on(signal: string, cb: () => void): () => void {
    if (signal !== 'SIGCONT') return () => {};
    this.contListeners.push(cb);
    return () => {
      const i = this.contListeners.indexOf(cb);
      if (i >= 0) this.contListeners.splice(i, 1);
    };
  }
  emitCont(): void {
    for (const cb of [...this.contListeners]) cb();
  }
}

/** user 消息投影（会话切换用例） */
function userMessage(text: string): AgentMessage {
  return { role: 'user', content: [{ type: 'text', text }], timestamp: 1 };
}

describe.each<ScreenMode>(['inline', 'owned'])('TuiBackend 双模式参数化（B6 §9.2）——[%s]', (mode) => {
  it('键路由：字符入稿 + 光标落草稿行末 + enter 提交（两模式同一期望）', () => {
    const { io, calls, pump } = makeModeRig(mode);
    io.emitInput('hi');
    pump();
    expect(seen(io.bytes)).toContain('hi');
    expect(cursorStateOf(io.bytes)?.col).toBe(2 + 2); // `› ` 前缀 2 列 + 文宽 2（0 基）
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'hi']]);
  });

  it('ctrl+c 三态：非空稿清稿不退 → 忙态空稿打断 → 闲态空稿直退', () => {
    const { io, calls, pump, backend } = makeModeRig(mode);
    io.emitInput('x');
    pump();
    expect(draftTextOf(backend)).toBe('x');
    io.emitInput('\x03');
    pump();
    expect(draftTextOf(backend)).toBe(''); // ⑤ 清稿入史（不中断不退出）
    expect(calls.quit).toBe(0);
    expect(calls.interrupted).toEqual([]);
    // 忙态（message_start 起流）+ 空稿 → ctrl+c 打断
    emit(backend, { type: 'message_start', role: 'assistant' });
    pump();
    io.emitInput('\x03');
    pump();
    expect(calls.interrupted).toEqual(['s1']);
    expect(calls.quit).toBe(0);
    // 闲态空稿 → 直退（agent_end 收流归闲）
    emit(backend, { type: 'message_end', message: assistantMsg('') });
    emit(backend, { type: 'agent_end', status: 'completed' });
    pump();
    io.emitInput('\x03');
    expect(calls.quit).toBe(1);
  });

  it('瞬时行：notify 落屏可见（inline 进 scrollback / owned 进转录行缓冲）', () => {
    const { io, pump, backend } = makeModeRig(mode);
    backend.notify('提示-zqx');
    pump();
    expect(seen(io.bytes)).toContain('提示-zqx');
  });

  it('空态引导：起屏可见、起草稿即退场（两模式同一期望）', () => {
    const rig = makeModeRig(mode, {}, 16, true); // 保留 start 字节：引导随首画落地
    const { io, backend } = rig;
    rig.pump();
    expect(seen(io.bytes)).toContain('输入消息开始对话');
    io.reset();
    io.emitInput('a');
    rig.pump();
    expect(draftTextOf(backend)).toBe('a');
    expect(seen(io.bytes)).not.toContain('输入消息开始对话'); // 起草稿期引导不在场
  });

  it('主题换装：setThemeChoice 换板后后续帧按新板渲染（两模式同一期望；owned 视图随新修订号重同步——同值零噪帧）', () => {
    const { io, pump, backend } = makeModeRig(mode, { footer: FOOTER_RIG });
    pump();
    io.reset();
    backend.setThemeChoice('light', null);
    pump();
    expect(backend.themeChoice).toBe('light'); // 换装单源路生效
    // 换板后首帧：16 档降采下固定区样式可逐格同值（owned 整帧零写出是正确行为——零噪帧），
    // 以换装后键入渲染为统一判据
    io.reset();
    io.emitInput('z');
    pump();
    expect(draftTextOf(backend)).toBe('z');
    expect(seen(io.bytes)).toContain('z');
    if (mode === 'owned') {
      expect(driverOf(backend).presentation).toBe('compact'); // 换装不动呈现态
      expect(io.bytes).not.toContain('\x1b[?1049');
    }
  });

  it('resize：几何变更后重排、草稿保留（两模式同一期望）', () => {
    const { io, backend, clock } = makeModeRig(mode);
    io.emitInput('ab');
    clock.advance(1);
    io.reset();
    io.columns = 100;
    io.rows = 20;
    io.emitResize();
    clock.advance(100); // 事件帧即刻固定区重画 + 75ms 权威重建
    expect(draftTextOf(backend)).toBe('ab');
    expect(io.frames.length).toBeGreaterThan(0);
    expect(driverOf(backend).geometry.ownsScreen).toBe(mode === 'owned');
    expect(driverOf(backend).geometry.columns).toBe(100);
  });

  it('stop 复原：出屏串在场、终态 raw 复先验（owned 1049l 恰一次 / inline 恒不碰 1049）', () => {
    const { io, backend } = makeModeRig(mode);
    io.reset();
    backend.stop();
    expect(io.bytes).toContain('\x1b[<u'); // kitty 弹栈（出屏公共头）
    expect(io.bytes).toContain('\x1b[?2004l'); // 粘贴关
    expect(io.raw).toBe(false);
    expect(countOf(io.bytes, '\x1b[?1049l')).toBe(mode === 'owned' ? 1 : 0);
  });

  it('会话切换清屏重建：切焦后旧会话行不再可见、回切复原（owned 每会话一份视图、零 1049 往返）', () => {
    const { io, backend, clock } = makeModeRig(mode);
    emit(backend, { type: 'message_start', role: 'user' });
    emit(backend, { type: 'message_end', message: userMessage('旧会话正文') });
    clock.advance(1);
    expect(seen(io.bytes)).toContain('旧会话正文');
    io.reset();
    backend.onRepaint('s2', [], null);
    clock.advance(1);
    expect(io.bytes).toContain(oscTitle(`berry-agent · ${shortIdOf('s2')}`)); // OSC title 点缀新焦短 id
    // 旧会话正文不在新会话帧里（inline：REPAINT_PURGE_CLEAR 清 scrollback；owned：diff 驱动陈行 EL 清）
    expect(seen(io.bytes)).not.toContain('旧会话正文');
    expect(io.bytes).not.toContain('\x1b[?1049'); // 会话切换零 1049 往返
    // 回切：行集重建可见（owned：该会话视图记录保留——阅读位与缓存原地）
    io.reset();
    backend.onRepaint('s1', [userMessage('旧会话正文')], null);
    clock.advance(1);
    expect(seen(io.bytes)).toContain('旧会话正文');
  });

  it('suspend / resume（外编 ctrl+g）：出屏 → 外编 → 复起全量重绘、草稿保留（两模式同一期望）', async () => {
    const { io, backend, clock } = makeModeRig(mode);
    io.emitInput('ab');
    clock.advance(1);
    io.reset();
    io.emitInput('\x07'); // ctrl+g
    await settleSuspend(clock);
    expect(draftTextOf(backend)).toBe('ab'); // missing-editor 桩：草稿未改动
    expect(io.bytes).toContain('\x1b[<u'); // 出屏（kitty 弹栈）
    expect(io.bytes).toContain('\x1b[?2004h'); // 复起进屏（粘贴开）
    expect(backend.lifecycle).toBe('running');
    // 复起后输入路回归
    io.emitInput('c');
    clock.advance(1);
    expect(draftTextOf(backend)).toBe('abc');
  });

  it('suspend / resume（ctrl+z 真挂起）：SIGTSTP → SIGCONT 复起重进、输入路回归（两模式同一期望）', async () => {
    const signals = new RigSignals();
    const { io, backend, clock } = makeModeRig(mode, { processSignals: signals });
    io.emitInput('\x1a');
    await settleSuspend(clock);
    expect(signals.kills).toEqual([[signals.pid, 'SIGTSTP']]);
    expect(backend.lifecycle).toBe('suspended');
    io.reset();
    signals.emitCont();
    await settleSuspend(clock);
    expect(backend.lifecycle).toBe('running');
    expect(io.bytes).toContain('\x1b[?2004h'); // 复起进屏串
    io.emitInput('q');
    clock.advance(1);
    expect(draftTextOf(backend)).toBe('q');
  });

  it('ask 四原语收屏扇出 + 视图栈模态独占：full 视图在场 → collapseAltScreen → confirm 开层吃键 → esc 保守值收口', async () => {
    const rig = makeModeRig(mode, { footer: FOOTER_RIG });
    const { io, backend } = rig;
    rig.pump();
    expect(backend.openHelp([])).toBe(true);
    rig.pump();
    expect(backend.hasProtectedUiState()).toBe(true);
    // 收副屏（ask 入口扇出）→ 主屏回在场（owned：同屏换根回 owned 帧、零 1049 往返）
    io.reset();
    backend.collapseAltScreen();
    rig.pump();
    expect(backend.hasProtectedUiState()).toBe(false);
    expect(backend.lifecycle).toBe('running');
    // inline：1049 往返（ALT_LEAVE + ALT_ENTER 在场）；owned：同屏换根——收屏零 1049 往返、composer 回场
    if (mode === 'inline')
      expect(countOf(io.bytes, '\x1b[?1049l')).toBeGreaterThanOrEqual(1); // 副屏出场（1049 往返）
    else expect(io.bytes).not.toContain('\x1b[?1049'); // 同屏换根——零 1049 往返
    expect(seen(io.bytes)).toContain('›'); // composer 回场
    // confirm 面板开层：模态独占——打字不入稿、面板期无 composer 光标
    let settled: boolean | undefined;
    const p = backend.confirm('继续吗').then((v) => {
      settled = v;
      return v;
    });
    rig.pump();
    expect(backend.hasProtectedUiState()).toBe(true);
    expect(seen(io.bytes)).toContain('继续吗');
    io.emitInput('x');
    rig.pump();
    expect(draftTextOf(backend)).toBe(''); // 打字被面板吃（栈非空恒返 true——未消费键不穿透）
    expect(settled).toBeUndefined();
    rig.clock.advance(1500);
    io.emitInput('\x1b');
    escapePump(rig.clock); // lone-ESC 判定窗推进（30ms）——esc 结算面板
    await p;
    expect(settled).toBe(false); // esc 保守值收口
    expect(backend.hasProtectedUiState()).toBe(false);
    rig.pump();
    expect(cursorStateOf(io.bytes)).not.toBeNull(); // composer 光标回场
    expect(draftTextOf(backend)).toBe('');
    // select 面板同路（开层 → esc 保守值 ''）——R94 过渡守卫 1s 窗先过（连发 esc 会被吞）
    const sp = backend.select('选一项', [{ value: 'a', label: '甲' }]);
    rig.pump();
    expect(backend.hasProtectedUiState()).toBe(true);
    expect(seen(io.bytes)).toContain('选一项');
    rig.clock.advance(1500);
    io.emitInput('\x1b');
    escapePump(rig.clock);
    await expect(sp).resolves.toBe('');
    // input 应答车（非面板——编辑器接管）+ approval 面板（owned 为 Inline 视图替换 composer）
    const ip = backend.input('问题');
    rig.pump();
    expect(seen(io.bytes)).toContain('问题');
    io.emitInput('答\r');
    rig.pump();
    await expect(ip).resolves.toBe('答');
    rig.clock.advance(1500); // R94 守卫窗（input 应答车 enter 结算不武装——防御性过窗）
    const ap = backend.askApproval('s1', { summary: '执行命令' });
    rig.pump();
    expect(backend.hasProtectedUiState()).toBe(true);
    expect(seen(io.bytes)).toContain('执行命令');
    rig.clock.advance(1500);
    io.emitInput('\x1b');
    escapePump(rig.clock);
    await expect(ap).resolves.toBe('cancel');
    expect(backend.hasProtectedUiState()).toBe(false);
  });

  it('ctrl+t 两模式分诊（B6 × Wave 8）：inline = /history 开转录回看器；owned = 呈现切换（零 1049、零 3J）', () => {
    const dispatched: string[] = [];
    const { io, backend, clock } = makeModeRig(mode, {
      dispatchCommand: (line) => {
        dispatched.push(line);
        return Promise.resolve(true);
      },
    });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_end', message: assistantMsg('正文') });
    clock.advance(1);
    io.reset();
    io.emitInput('\x14'); // ctrl+t（global.open-transcript）
    clock.advance(1);
    if (mode === 'inline') {
      expect(dispatched).toEqual(['/history']);
      expect(io.bytes).not.toContain('\x1b[?1049');
    } else {
      expect(driverOf(backend).presentation).toBe('detailed'); // set_presentation
      expect(dispatched).toEqual([]);
      expect(io.bytes).not.toContain('\x1b[3J'); // 标脏请帧——非权威重建
      expect(io.bytes).not.toContain('\x1b[?1049');
      clock.advance(1);
      io.reset();
      io.emitInput('\x14');
      clock.advance(1);
      expect(driverOf(backend).presentation).toBe('compact');
    }
  });
});

describe('TuiBackend owned 专属（B6）：驱动注入 / 双监听零字节 / 首帧就绪 / 离底提示（协调者补充项 k / l）', () => {
  it('驱动注入：缺省装配仍是 InlineDriver（inline 零回归的构造保证）；owned 工厂注入即 ownsScreen', () => {
    const inlineRig = makeModeRig('inline');
    expect(driverOf(inlineRig.backend).geometry).toMatchObject({ ownsScreen: false, mouseReachable: false });
    expect(inlineRig.backend.lifecycle).toBe('running');
    const ownedRig = makeModeRig('owned');
    expect(driverOf(ownedRig.backend).geometry).toMatchObject({ ownsScreen: true, mouseReachable: false });
    expect(ownedRig.io.frames.length).toBeGreaterThan(0);
  });

  it('双监听零字节：owned 下编排层 handleInput 不装——共享 io 同一时刻监听数恰 1、单字节单事件（Engine 独占输入）', () => {
    const { io, backend, pump } = makeModeRig('owned');
    expect((io as unknown as { inputListeners: Set<unknown> }).inputListeners.size).toBe(1);
    io.emitInput('h');
    pump();
    expect(draftTextOf(backend)).toBe('h'); // 单字节恰一事件（双份解码会成 'hh'）
    io.emitInput('i');
    pump();
    expect(draftTextOf(backend)).toBe('hi');
    expect((io as unknown as { inputListeners: Set<unknown> }).inputListeners.size).toBe(1);
  });

  it('首帧就绪才进屏：start 字节流里进屏模式串之后紧接完整首帧（布局 + 行集先于 start 就位）', () => {
    const io = new MemoryTerminalIO(COLS, 16);
    const backend = new TuiBackend(io, {
      driver: ownedDriverFactory,
      hourCycle: 'h23',
      // 会话头卡（R-7 / R29 去框平面形——构造期定格首块；owned 下经 TranscriptView 钉顶）
      sessionHeader: { version: '9.9.9', model: 'dummy/model-x', directory: '/w' },
    });
    backend.start();
    // 帧 0 = 进屏模式串（1049h + 公共尾）；帧 1 = 首帧（头卡 + 引导 + composer + 状态行——同步直出
    // 档下随 engine.start 即落；异步档由驱动 renderNow 立即补——进屏到首帧之间零空白 tick）；帧 2 = OSC
    // title 基线（onStartEnter——件 7）
    expect(io.frames[0]).toContain('\x1b[?1049h');
    expect(io.frames[0]).not.toContain('\x1b[?1002');
    const first = seen(io.frames[1] ?? '');
    expect(first).toContain('>_ berry-agent'); // 头卡钉顶（去框平面形——R-7 构造期定格首块）
    expect(first).toContain('输入消息开始对话'); // 空态引导（转录区中央）
    expect(first).toContain('›'); // composer 草稿态
    expect(io.frames[2]).toContain('\x1b]0;'); // title 基线（件 7）
    expect(io.frames.length).toBe(3);
    expect(first.indexOf('>_ berry-agent')).toBeLessThan(first.indexOf('输入消息开始对话')); // 头卡在顶、引导居中
  });

  it('离底提示 (k)：pageup 离底后 footer 教学位示「pgup/pgdn 翻页 · esc/enter 回到底部」，回到底随后退场', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    const { io, backend, calls } = rig;
    // 内容超一屏（12 行屏：转录区约 4 行）
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    expect(seen(io.bytes)).toContain('正文-5');
    io.reset();
    io.emitInput('\x1b[5~'); // pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    expect(seen(io.bytes)).toContain('回到底部'); // footer 行 2 教学位承载离底提示
    expect(cursorStateOf(io.bytes)).toBeNull(); // composer 让光标给 footer（期 1 隐）
    // enter 回最新 → 提示退场、光标回 composer
    io.reset();
    io.emitInput('\r');
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull();
    expect(seen(io.bytes)).not.toContain('回到底部');
    expect(cursorStateOf(io.bytes)).not.toBeNull();
    expect(seen(io.bytes)).toContain('快捷键'); // 闲态教学提示回场（`? 快捷键`）
    // Codex 口径（owned_transcript.rs 头注「Plain Enter returns an empty composer to latest」）：
    // 非空稿离底态 enter 归提交（不吞稿）——空稿才回最新；esc 在非空稿离底态仍回最新
    io.emitInput('草');
    rig.pump();
    io.emitInput('\x1b[5~');
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    rig.clock.advance(1500); // 过 R94 守卫窗
    io.emitInput('\r');
    rig.pump();
    expect(calls.submitted).toEqual([['s1', '草']]); // enter 归提交（不吞稿）
    expect(draftTextOf(backend)).toBe(''); // 提交清稿
  });

  it('全量可见离底态 (l)：内容不足一屏时 footer 不出「回到底部」提示，enter / esc 仍清离底态', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    const { io, backend } = rig;
    // 两块短内容：矮视口（12 行——转录区约 4 行）下超一屏可离底
    for (const text of ['短-1', '短-2']) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(text) });
    }
    rig.pump();
    // 先在矮视口离底，再拉高视口让全量可见（io.rows 变更 + resize）
    io.emitInput('\x1b[5~'); // pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    io.rows = 40;
    io.emitResize();
    rig.clock.advance(100); // 事件帧 + 75ms 权威重建收敛
    expect(driverOf(backend).transcriptInteraction).toEqual({ kind: 'scrolled' }); // 仍离底（无 footerText）
    // 收敛态（末次写出帧）：无可滚内容——不出提示、光标回 composer
    //（视口拉高的首帧教学位仍带上一帧提示——交互态随帧渲染更新，75ms 内对账收敛，见报告）
    const settledFrame = io.frames[io.frames.length - 1] ?? '';
    expect(seen(settledFrame)).not.toContain('回到底部');
    expect(driverOf(backend).transcriptInteraction?.footerText).toBeUndefined();
    io.emitInput('\r');
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull(); // enter 仍清离底态
    expect(cursorStateOf(io.frames[io.frames.length - 1] ?? '')).not.toBeNull(); // 底随态光标回 composer
  });

  it('ApprovalPanel 在 owned 为 Inline 视图入视图栈（替换 composer 位、草稿保留）；inline 维持底栈带（B6 冷读 F3-2：原型判别改锁行为）', async () => {
    // owned：16 行屏 + 10 行稿——面板满高不被帽夹、编辑器出流（提示符 `›` 与草稿不在场）、草稿保留
    const owned = makeModeRig('owned', {}, 16);
    owned.io.emitInput('\x1b[200~' + Array.from({ length: 10 }, (_, i) => `草-${i}`).join('\n') + '\x1b[201~');
    owned.pump();
    owned.clock.advance(1000); // R146（07 篇 L417）：越过 1s 打字延后窗，使审批面板立即入栈验证 owned Inline 布局
    const probe = probeLayout(owned.backend);
    owned.io.reset();
    const ap = owned.backend.askApproval('s1', { summary: '执行命令' });
    owned.pump();
    const stackViews = (
      owned.backend as unknown as { stack: { contents: readonly { presentation?(): string; fixedSlot?(): string }[] } }
    ).stack.contents;
    expect(stackViews.some((v) => v.presentation?.() === 'inline' && v.fixedSlot?.() === 'approval')).toBe(true); // 声明位（B7 起 ApprovalPanel 自带——零增量子类已删）
    expect(draftTextOf(owned.backend)).toContain('草-9'); // 草稿保留（只不呈现）
    const layout = probe.seen.at(-1)!;
    expect(layout.ids).not.toContain('editor'); // 编辑器被 Inline 视图替换——出流（修前红 M03：ownedEditorReplaced 恒 false → 编辑器在流）
    expect(seen(owned.io.bytes)).toContain('执行命令');
    expect(seen(owned.io.bytes)).not.toContain('草-'); // 编辑器提示符与草稿不在场
    const reference = new ApprovalPanel({
      title: '执行命令',
      options: [
        { value: 'approve', label: '批准' },
        { value: 'reject', label: '拒绝' },
        { value: 'cancel', label: '取消' },
      ],
    });
    expect(layout.heights.approval).toBe(reference.measure(80)); // 面板满高（不被帽夹）
    owned.io.emitInput('\x1b');
    escapePump(owned.clock);
    await ap;
    owned.pump();
    expect(seen(owned.io.bytes)).toContain('›'); // 关视图回 composer
    expect(draftTextOf(owned.backend)).toContain('草-9');
    // inline 对照：同一 ApprovalPanel 本体入栈、承载仍走编排层 approval 底栈带段（编辑器在流）
    const inline = makeModeRig('inline', {}, 16);
    const inlineProbe = probeLayout(inline.backend);
    const ip = inline.backend.askApproval('s1', { summary: '执行命令' });
    inline.pump();
    const inlineViews = (inline.backend as unknown as { stack: { contents: readonly object[] } }).stack.contents;
    expect(inlineViews).toHaveLength(1);
    expect(Object.getPrototypeOf(inlineViews[0]!)).toBe(ApprovalPanel.prototype);
    const inlineLayout = inlineProbe.seen.at(-1)!;
    expect(inlineLayout.ids).toContain('editor');
    expect(inlineLayout.ids.indexOf('status')).toBeLessThan(inlineLayout.ids.indexOf('approval')); // 底栈带：footer 之后
    inline.io.emitInput('\x1b');
    escapePump(inline.clock);
    await ip;
  });
});

/* ==================================================================================================
 * 屏幕模型 B6 首轮冷读清偿回归锁（甲路 B-1 / F-1；乙路 F1 / F2 / F3 九组 / S6 / S7——
 * 甲路报告 screen-b6-cr1-a.md、乙路报告 screen-b6-cr1-b.md；主控裁定见 briefs/screen-b6-fix.md）。
 * 修前红纪律：B-1 / F-1 / F1 / F2 对修前实现实红；F3 属回归锁缺口（现实现正确）——各锁对
 * 冷读突变清单的对应突变实红（突变复核记录见清偿报告）。
 * ================================================================================================== */

/**
 * owned 帧流屏面重建（行级）：只认 CUP 定位 + 可见字符落格、`EL` 自当前列清到行尾；SGR / 模式串 /
 * OSC 忽略。宽格（CJK）按 1 格计——列位不作断言面，只取「行」级文本（composer 行位 / 弹层行位 /
 * 转录区可见行）。owned 帧差分恒以 CUP 行首起写，重建即屏面真相。
 */
function screenRowsFrom(frames: readonly string[], rows: number, columns = 200): string[] {
  const cells: string[][] = Array.from({ length: rows }, () => Array.from({ length: columns }, () => ' '));
  let row = 0;
  let col = 0;
  for (const frame of frames) {
    let i = 0;
    while (i < frame.length) {
      if (frame[i] === '\x1b') {
        const rest = frame.slice(i);
        const cup = /^\x1b\[(\d+);(\d+)H/.exec(rest);
        if (cup !== null) {
          row = Number(cup[1]) - 1;
          col = Number(cup[2]) - 1;
          i += cup[0].length;
          continue;
        }
        if (rest.startsWith('\x1b[K')) {
          if (row >= 0 && row < rows) for (let c = Math.max(0, col); c < columns; c++) cells[row]![c] = ' ';
          i += 3;
          continue;
        }
        const csi = /^\x1b\[[0-9;?<>]*[A-Za-z]/.exec(rest);
        if (csi !== null) {
          i += csi[0].length;
          continue;
        }
        const osc = /^\x1b\][^\x07\x1b]*(\x07|\x1b\\)/.exec(rest);
        if (osc !== null) {
          i += osc[0].length;
          continue;
        }
        i += 1;
        continue;
      }
      if (frame[i] === '\r') {
        col = 0;
        i += 1;
        continue;
      }
      if (frame[i] === '\n') {
        row = Math.min(rows - 1, row + 1);
        i += 1;
        continue;
      }
      if (row >= 0 && row < rows && col >= 0 && col < columns) cells[row]![col] = frame[i]!;
      col += 1;
      i += 1;
    }
  }
  return cells.map((line) => line.join('').replace(/\s+$/u, ''));
}

/** 布局探针（owned 断言面：拦截 driver.setFixedLayout 记录段表与 SurfaceOptions 下发位） */
interface LayoutProbe {
  readonly ids: string[];
  readonly heights: Record<string, number>;
  /** 段序逐段高（同 id 多段时的序断言面） */
  readonly heightList: number[];
  readonly total: number;
  readonly options: { popupPlacement?: string; unfocused?: boolean } | undefined;
}
function probeLayout(backend: TuiBackend): { readonly seen: LayoutProbe[] } {
  const seen: LayoutProbe[] = [];
  const probe = backend as unknown as {
    driver: {
      setFixedLayout(
        layout: { total: number; segments: readonly { id: string; height: number }[] },
        options?: { popupPlacement?: string; unfocused?: boolean },
      ): void;
    };
  };
  const orig = probe.driver.setFixedLayout.bind(probe.driver);
  probe.driver.setFixedLayout = (layout, options) => {
    const heights: Record<string, number> = {};
    for (const seg of layout.segments) heights[seg.id] = (heights[seg.id] ?? 0) + seg.height;
    seen.push({
      ids: layout.segments.map((seg) => seg.id),
      heights,
      heightList: layout.segments.map((seg) => seg.height),
      total: layout.total,
      options,
    });
    orig(layout, options);
  };
  return { seen };
}

/** 不处理 ctrl+c 的 full 视图桩（B-1「面板不处理的面也不得退出」负例） */
function ignoringFullView(label: string, received: import('../../engine/types.js').InputEvent[]) {
  return {
    measure: () => 3,
    render: (
      buffer: { writeText(row: number, col: number, text: string): void },
      region: { row: number; col: number },
    ) => {
      buffer.writeText(region.row, region.col, label);
    },
    handleEvent: (ev: import('../../engine/types.js').InputEvent): boolean => {
      received.push(ev);
      return false; // 忽略——不关层
    },
  };
}

describe.each<ScreenMode>(['inline', 'owned'])(
  'B6 冷读清偿 B-1：full 视图在场 ctrl+c / escape 归面板（[%s]）',
  (mode) => {
    it.each(['idle', 'busy'] as const)(
      '%s 态：/help 开层后 ctrl+c = 面板收屏、onQuit / onInterrupt 零调用',
      (state) => {
        const rig = makeModeRig(mode);
        const { io, backend, calls } = rig;
        if (state === 'busy') {
          emit(backend, { type: 'message_start', role: 'assistant' });
          rig.pump();
        }
        io.reset();
        expect(backend.openHelp([])).toBe(true);
        rig.pump();
        expect(backend.hasProtectedUiState()).toBe(true);
        io.emitInput('\x03');
        rig.pump();
        expect(backend.hasProtectedUiState()).toBe(false); // 面板收屏（面板自处理 ctrl+c——R157「收屏不打断」）
        expect(calls.quit).toBe(0); // 修前红（owned）：闲态 ctrl+c 直落 onQuit——应用退出、面板留在屏上
        expect(calls.interrupted).toEqual([]); // 修前红（owned busy）：ctrl+c 直落 onInterrupt——在飞 run 被打断
        expect(backend.lifecycle).toBe('running');
        // 主屏输入路回归：后续键入落稿
        io.emitInput('z');
        rig.pump();
        expect(draftTextOf(backend)).toBe('z');
        if (state === 'busy') {
          emit(backend, { type: 'message_end', message: assistantMsg('') });
          emit(backend, { type: 'agent_end', status: 'completed' });
        }
      },
    );

    it('escape 同形：面板收屏、零退出零中断（两模式同一期望）', () => {
      const rig = makeModeRig(mode);
      const { io, backend, calls } = rig;
      io.reset();
      expect(backend.openHelp([])).toBe(true);
      rig.pump();
      io.emitInput('\x1b');
      escapePump(rig.clock);
      expect(backend.hasProtectedUiState()).toBe(false);
      expect(calls.quit).toBe(0);
      expect(calls.interrupted).toEqual([]);
      expect(backend.lifecycle).toBe('running');
    });

    it.each(['idle', 'busy'] as const)(
      '%s 态：面板不处理 ctrl+c 的面——事件止于模态栈（不退不中断、面板不关）',
      (state) => {
        const rig = makeModeRig(mode);
        const { io, backend, calls } = rig;
        if (state === 'busy') {
          emit(backend, { type: 'message_start', role: 'assistant' });
          rig.pump();
        }
        const received: import('../../engine/types.js').InputEvent[] = [];
        const driver = driverOf(backend) as unknown as {
          fullOpen: boolean;
          openFull(view: ReturnType<typeof ignoringFullView>): { close(): void } | null;
        };
        io.reset();
        const handle = driver.openFull(ignoringFullView('STUBFULL', received));
        expect(handle).not.toBeNull();
        rig.pump();
        io.emitInput('\x03');
        rig.pump();
        // 两模式同一所有权模型：ctrl+c 先交栈顶面板 handleEvent；面板忽略 → 事件止于层②（模态独占不穿透）
        expect(received.filter((ev) => ev.kind === 'key')).toHaveLength(1);
        expect(driver.fullOpen).toBe(true); // 面板未关（自己不处理 ctrl+c）
        expect(calls.quit).toBe(0);
        expect(calls.interrupted).toEqual([]);
        if (mode === 'owned') expect(backend.lifecycle).toBe('running'); // owned 同屏换根——主屏不挂起
        handle!.close();
      },
    );
  },
);

describe.each<ScreenMode>(['inline', 'owned'])('B6 冷读清偿 F-1：注意态标题只按非 full 视图计（[%s]）', (mode) => {
  it('开 full 视图：标题帧零写出、attentionOn 不变、闪烁窗零拍；inline 视图（confirm）仍开注意态', async () => {
    const rig = makeModeRig(mode);
    const { io, backend } = rig;
    rig.pump();
    const osc = (backend as unknown as { osc: { attentionOn: boolean } }).osc;
    const titleFrames = (): string[] => io.frames.filter((f) => f.includes('\x1b]0;'));
    expect(osc.attentionOn).toBe(false);
    io.reset();
    expect(backend.openHelp([])).toBe(true);
    rig.pump();
    expect(titleFrames()).toEqual([]); // 修前红（owned）：stack.size > 0 即开注意态——写 `[ ! ] 待处置` title
    expect(osc.attentionOn).toBe(false);
    rig.clock.advance(3000); // 闪烁窗（1s 拍）——注意拍不在场
    expect(titleFrames()).toEqual([]);
    expect(io.bytes).not.toContain('待处置');
    backend.collapseAltScreen();
    rig.pump();
    expect(titleFrames()).toEqual([]); // 收层同律零写出
    expect(osc.attentionOn).toBe(false);
    // 对照：非 full 视图入栈（confirm）仍开注意态——门控面合规、修法未过度
    io.reset();
    const p = backend.confirm('继续吗');
    rig.pump();
    expect(osc.attentionOn).toBe(true);
    expect(io.bytes).toContain('\x1b]0;');
    rig.clock.advance(1500);
    io.emitInput('\x1b');
    escapePump(rig.clock);
    await expect(p).resolves.toBe(false);
    expect(osc.attentionOn).toBe(false);
  });
});

describe('B6 冷读清偿 F1 端到端：尾随瞬时行先于活槽落地——闭槽后阅读位原位', () => {
  const readFrontRows = (backend: TuiBackend): string[] => {
    const front = (backend as unknown as { driver: { engine: { front: CellGrid } } }).driver.engine.front;
    return Array.from({ length: front.rows }, (_, r) => {
      let out = '';
      for (let c = 0; c < front.columns; c++) {
        const cell = front.getCell(r, c);
        if (cell === null) out += ' ';
        else if (cell.width !== 0) out += cell.grapheme;
      }
      return out.trimEnd();
    });
  };

  it('notify ×2 → 用户消息 → 流式 40 段 → pageup 离底 → message_end 闭槽：锚原位、屏面可见行内容原位、follow 仍 false', () => {
    const rig = makeModeRig('owned', {}, 24);
    const { backend } = rig;
    const driver = driverOf(backend);
    backend.notify('瞬时-甲');
    backend.notify('瞬时-乙');
    emit(backend, { type: 'message_start', role: 'user' });
    emit(backend, { type: 'message_end', message: userMessage('用户提问') });
    emit(backend, { type: 'message_start', role: 'assistant' });
    const text = (count: number): string =>
      Array.from({ length: count }, (_, i) => `流式段-${String(i + 1).padStart(2, '0')}`).join('\n\n'); // 40 段 ≈ 80 行
    for (let i = 1; i <= 40; i++) {
      // 累计快照语义（message_update 载荷 = 全量快照——段间空行串接）
      emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(text(i)) });
    }
    // 轨道 B 下推进假时钟放行全部 40 段（超一屏可翻），随后 pageup 离底锁定锚位
    rig.clock.advance(1200);
    rig.io.emitInput('\x1b[5~'); // pageup——锚落活槽正文腿（逻辑位在尾随 2 行之后）
    rig.pump();
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    const beforeTranscript = readFrontRows(backend).filter((line) => line.includes('流式段-'));
    expect(beforeTranscript.length).toBeGreaterThan(0);
    // 闭槽：尾随单元移到 durable 末——修前回退位（逻辑下标）落到尾随单元上 → 越界钳末尾 → 复随
    emit(backend, { type: 'message_end', message: assistantMsg(text(40)) });
    rig.clock.advance(256); // 确保短收尾（若仍有余尾）全部收口闭槽
    // message_end 闭槽当拍（底部区高度不变）：屏面转录可见行逐行原位（乙 N4 补强）
    expect(driver.transcriptInteraction?.kind).toBe('scrolled'); // 修前红：null（follow 翻 true、阅读位丢失）
    const afterEndTranscript = readFrontRows(backend).filter((line) => line.includes('流式段-'));
    expect(afterEndTranscript).toEqual(beforeTranscript);
    emit(backend, { type: 'agent_end', status: 'completed' });
    rig.pump();
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    // agent_end 后任务行消失底部区可能增 1 行视口——原位各行仍在顶部保持原序原位
    const afterAgentTranscript = readFrontRows(backend).filter((line) => line.includes('流式段-'));
    expect(afterAgentTranscript.slice(0, beforeTranscript.length)).toEqual(beforeTranscript);
  });
});

describe('B6 冷读清偿 F2：owned 视图帽式并入 R69 四勘（overlayCapRows 单源——两分支同式）', () => {
  const heightOf = (result: ReturnType<typeof layoutFixed>, id: string): number =>
    result.layout.segments.find((s) => s.id === id)?.height ?? 0;
  it.each([
    [12, 10, 5],
    [16, 14, 1],
  ])(
    'owned 24 行屏帽 16、对话框量高 8：稿件量高 %i（内容 %i）→ 对话框 8 行（修前 %i 行）',
    // 第三参只入用例名（修前行数——文档值，不在体内断言）
    (editorMeasure, editorContentRows, _beforeRows) => {
      const dialog = fakeOverlay(8);
      const result = layoutFixed(
        measureBase({
          rows: 24,
          editorMeasure,
          editorContentRows,
          owned: { views: [{ content: dialog, slot: 'overlay' }], editorReplaced: false, maxTotalRows: 16 },
        }),
      );
      expect(heightOf(result, 'overlay')).toBe(8); // 修前红：帽式扣编辑器内容地板（旧序遗留）→ 面板只剩 %i 行
      expect(heightOf(result, 'editor')).toBe(16 - 1 - 8); // 编辑器让位至余量（保底槽之外的内容行让给面板）
      expect(result.layout.total).toBeLessThanOrEqual(16); // 底部区不越帽（修前面板只剩 %i 行见题）
    },
  );

  it('两分支同式：同预算 / ask / 状态行 / 内容行数下 inline 与 owned 的视图帽与编辑器实得逐值相同', () => {
    for (let budget = 4; budget <= 16; budget += 3) {
      for (const askRows of [0, 1]) {
        for (const statusWanted of [1, 2]) {
          for (const editorContentRows of [1, 2, 3, 6, 12]) {
            const editorMeasure = editorContentRows + 2;
            const inline = layoutFixed(
              measureBase({
                rows: budget + 1,
                editorMeasure,
                editorContentRows,
                overlayRegular: [fakeOverlay(8)],
                askRows,
                statusWanted,
              }),
            );
            const owned = layoutFixed(
              measureBase({
                rows: 24,
                editorMeasure,
                editorContentRows,
                askRows,
                statusWanted,
                owned: {
                  views: [{ content: fakeOverlay(8), slot: 'overlay' }],
                  editorReplaced: false,
                  maxTotalRows: budget,
                },
              }),
            );
            expect({
              o: heightOf(owned, 'overlay'),
              e: heightOf(owned, 'editor'),
              s: heightOf(owned, 'status'),
              a: heightOf(owned, 'ask'),
            }).toEqual({
              o: heightOf(inline, 'overlay'),
              e: heightOf(inline, 'editor'),
              s: heightOf(inline, 'status'),
              a: heightOf(inline, 'ask'),
            });
          }
        }
      }
    }
  });
});

describe('B6 冷读清偿补充裁定（R69 二轮窄审 N6——owned 分支三处，并入 F2 同一笔；07 篇 L211 十一勘）', () => {
  const heightOf = (result: ReturnType<typeof layoutFixed>, id: string): number =>
    result.layout.segments.find((s) => s.id === id)?.height ?? 0;
  /** N 行稿文本（`L01`..`LNN`——seedDraft 整替 / 粘贴同词面） */
  const draftLines = (n: number): string =>
    Array.from({ length: n }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).join('\n');
  const pasteLines = (io: MemoryTerminalIO, n: number): void => {
    io.emitInput(`\x1b[200~${draftLines(n)}\x1b[201~`);
  };
  /** resize 编舞收敛（事件帧 + 防抖后全量重画帧——两帧同在新几何） */
  const resizeTo = (io: MemoryTerminalIO, clock: ManualClock, rows: number): void => {
    io.rows = rows;
    io.emitResize();
    clock.advance(75);
  };

  it('(b) owned 透传 editorSearchRows：3 行屏 + 回搜行 → 编辑器 2 行（九勘②下界 1 + 回搜行数在 owned 同生效；修前 1 行、内容视口 0 行）', () => {
    const result = layoutFixed(
      measureBase({
        rows: 3,
        editorMeasure: 5,
        editorContentRows: 2, // 单视觉行稿 1 + 回搜行 1（九勘①）
        editorSearchRows: 1,
        owned: { views: [], editorReplaced: false, maxTotalRows: 3 }, // editorHeightCapForMode(3, 'owned') = 3 → 预算 2
      }),
    );
    expect(heightOf(result, 'editor')).toBe(2); // 修前红：owned 不透传回搜行 → 下界 1 → 编辑器 1
    expect(result.editorClampHeight).toBeNull(); // 2 = 内容行数——非夹态
  });

  it.each<ScreenMode>(['inline', 'owned'])(
    '(c) owned 同取夹高迟滞账 [%s]：预算恰增 1 行保持原夹高、增 2 行及以上即跟（上帧夹高经 prevClampHeight 透传、本帧夹高回传）',
    (mode) => {
      // inline：11 / 12 / 13 行屏预算 10 / 11 / 12；owned：帽 15 / 16 / 17（floor(2/3 × 23 / 24 / 26)）——两模式同为「+1 保持 → +2 即跟」
      const [rows0, rows1, rows2, clamped, followed] =
        mode === 'inline' ? ([11, 12, 13, 9, 11] as const) : ([23, 24, 26, 14, 16] as const);
      const rig = makeModeRig(mode, {}, rows0);
      const { io, clock } = rig;
      const probe = probeLayout(rig.backend);
      pasteLines(io, 20);
      clock.advance(1);
      expect(probe.seen.at(-1)!.heights.editor).toBe(clamped); // 夹态：20 行稿夹至预算 − 状态行
      io.reset();
      resizeTo(io, clock, rows1); // 预算恰增 1 行——保持原夹高
      expect(probe.seen.at(-1)!.heights.editor).toBe(clamped); // 修前红（owned：prevClampHeight 不透传 → 夹高账恒空）：
      resizeTo(io, clock, rows2); // 较原夹高增 2 行——即跟
      expect(probe.seen.at(-1)!.heights.editor).toBe(followed);
    },
  );

  it.each<ScreenMode>(['inline', 'owned'])(
    '(c) 稿整替即清夹高账 [%s]：20 行稿夹态保持 → seedDraft 整替 15 行稿即按新稿与新余量重算（该进视口的行进视口）',
    (mode) => {
      // inline：11 行屏夹 9 → 12 行保持 9 → 整替 15 行稿即显 10（L06 进视口）；
      // owned：22 行屏（帽 14）夹 13 → 23 行（帽 15）保持 13 → 整替 15 行稿即显 14（L02 进视口）
      const [rows0, rows1, clamped, fresh, visible] =
        mode === 'inline' ? ([11, 12, 9, 10, 'L06'] as const) : ([22, 23, 13, 14, 'L02'] as const);
      const rig = makeModeRig(mode, {}, rows0);
      const { io, clock, backend } = rig;
      const probe = probeLayout(backend);
      pasteLines(io, 20);
      clock.advance(1);
      expect(probe.seen.at(-1)!.heights.editor).toBe(clamped);
      resizeTo(io, clock, rows1);
      expect(probe.seen.at(-1)!.heights.editor).toBe(clamped); // 保持
      io.reset();
      backend.seedDraft(draftLines(15)); // 整替（setText 路）——清账、按新稿与新余量重算
      clock.advance(1);
      expect(probe.seen.at(-1)!.heights.editor).toBe(fresh); // 修前红（清账拆除）：迟滞按 20 行稿夹高少显 1 行
      expect(seen(io.bytes)).toContain(visible); // 新稿按新余量重算——该行进视口
    },
  );

  it('(d) 回搜行在场即视为多行形态：owned 底随态「单视觉行稿 + 回搜行」pageup 归编辑器与回搜、不转转录', () => {
    const rig = makeModeRig('owned', {}, 12);
    const { io, backend } = rig;
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    io.emitInput('单行稿'); // 单视觉行稿
    rig.pump();
    io.emitInput('\x12'); // ctrl+r 开搜——回搜行在场
    rig.pump();
    expect(seen(io.bytes)).toContain('回搜');
    io.emitInput('\x1b[5~'); // pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull(); // 修前红：按视觉行数判单行 → 翻页转转录、离底
    // 对照：回搜关闭后同稿 pageup 仍归编辑器（空操作）→ 转录破随（既有期 1 键盘入口不变）
    io.emitInput('\x1b');
    escapePump(rig.clock);
    io.emitInput('\x1b[5~');
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
  });
});

describe('B6 冷读清偿 F3-2：「上层替换 composer」预算语义（纯函数三锁）', () => {
  const heightOf = (result: ReturnType<typeof layoutFixed>, id: string): number =>
    result.layout.segments.find((s) => s.id === id)?.height ?? 0;
  it('editorReplaced：编辑器出流（无 editor 段）、保底槽供 0 不挤占视图帽——审批面板 8 行满高；让位腿判定不按内容地板预扣', () => {
    const result = layoutFixed(
      measureBase({
        rows: 16,
        editorMeasure: 12,
        editorContentRows: 10,
        taskWanted: 1, // 任务行在场：8 + 1 + 1 ≤ 10——有余量即占（编辑器出流不按 10 行地板预扣）
        owned: { views: [{ content: fakeOverlay(8), slot: 'approval' }], editorReplaced: true, maxTotalRows: 10 },
      }),
    );
    expect(result.layout.segments.map((s) => s.id)).not.toContain('editor'); // 编辑器被 Inline 视图替换——出流
    expect(heightOf(result, 'approval')).toBe(8); // 修前红（保底槽被替换时供原值 3）：帽扣至 6 → 面板 6 行
    expect(heightOf(result, 'task')).toBe(1); // 修前红（M40：editorFloor 被替换时供原值 10）：任务行被误判无余量而隐
    expect(result.layout.total).toBeLessThanOrEqual(10);
  });

  it('视图量高前注入剩余帽（setMaxHeight 先于 measure）——帽感知视图按注入帽收缩', () => {
    const calls: string[] = [];
    const probeView = {
      measure: (): number => {
        calls.push('measure');
        return 8;
      },
      setMaxHeight: (rows: number): void => {
        calls.push(`cap:${rows}`);
      },
      render: (): void => {},
      handleEvent: (): boolean => true,
    };
    const result = layoutFixed(
      measureBase({
        rows: 24,
        editorMeasure: 5,
        editorContentRows: 3,
        owned: { views: [{ content: probeView, slot: 'overlay' }], editorReplaced: false, maxTotalRows: 16 },
      }),
    );
    // 修前红（拆除注入）：calls 仅 ['measure']——帽感知视图量不到注入帽
    expect(calls[0]).toBe('cap:12'); // 预算 16 − 状态行 1 − 保底槽 3 = 12（overlayCapRows 同式）
    expect(calls[1]).toBe('measure');
    expect(heightOf(result, 'overlay')).toBe(8);
  });
});

describe('B6 冷读清偿 F3-3：owned 弹层整条路（设计稿 §9.2「弹层在场 composer 行不动」）', () => {
  const popupOptions = {
    autocomplete: {
      commands: (query: string) => (query === 'zz' ? [{ label: '/help', detail: '帮助', replacement: '/help ' }] : []),
    },
  };

  it('owned：弹层 overlay 覆画转录区行、composer 行不动、popupPlacement overlay 下发、失焦 hidden + unfocused 下发 + 请帧', () => {
    const rig = makeModeRig('owned', popupOptions, 16, true);
    const { io, clock } = rig;
    const probe = probeLayout(rig.backend);
    const beforeRows = screenRowsFrom(io.frames, 16);
    const composerRowBefore = beforeRows.findIndex((r) => r.includes('›'));
    expect(composerRowBefore).toBeGreaterThanOrEqual(0);
    io.emitInput('/zz');
    clock.advance(1); // 稿件变更帧——弹层未开（防抖窗内）
    const flowBefore = probe.seen.at(-1)!.total; // 基线：弹层不在场的底部区流高
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1); // 防抖窗到——查询落层
    clock.advance(1);
    expect(io.bytes).toContain('/help'); // 弹层在场
    const layout = probe.seen.at(-1)!;
    expect(layout.ids).toContain('popup'); // 修前红（M44：owned 下 popup 段恒不产出）
    expect(layout.options?.popupPlacement).toBe('overlay'); // 修前红（M38：改 above-composer）
    const flowAfter = layout.ids.filter((id) => id !== 'popup').reduce((sum, id) => sum + (layout.heights[id] ?? 0), 0);
    expect(flowAfter).toBe(flowBefore); // 弹层不占布局高（overlay 不入流）——底部区流高不变、composer Rect.y 不动
    const afterRows = screenRowsFrom(io.frames, 16);
    const composerRowAfter = afterRows.findIndex((r) => r.includes('› /zz'));
    const popupRow = afterRows.findIndex((r) => r.includes('/help'));
    expect(composerRowAfter).toBe(composerRowBefore); // composer Rect.y 不动
    expect(popupRow).toBeGreaterThanOrEqual(0);
    expect(popupRow).toBeLessThan(composerRowAfter - 1); // 弹层覆画在 composer 之上的转录区行（上下各留空行）
    expect(popupRow).toBeGreaterThanOrEqual(composerRowAfter - 2 - (layout.heights.popup ?? 0) + 1); // 自 composer 之上紧邻起算
    expect(beforeRows[popupRow]).not.toBe(afterRows[popupRow]); // 该行原为转录区行——被弹层覆画（转录区可见行数减）
    expect(layout.options?.unfocused).toBe(false);
    // 失焦：弹层 hidden + unfocused 下发 + 请帧（修前红 M15：失焦不请帧 / M36：unfocused 恒 false）
    const framesBefore = io.frames.length;
    io.emitInput('\x1b[O'); // focus out
    clock.advance(1);
    expect(io.frames.length).toBeGreaterThan(framesBefore);
    expect(probe.seen.at(-1)!.options?.unfocused).toBe(true);
    const blurred = screenRowsFrom(io.frames, 16);
    expect(blurred.some((r) => r.includes('/help'))).toBe(false); // 弹层隐
    expect(blurred[composerRowAfter]).toContain('/zz'); // 草稿与 composer 不动
    io.emitInput('\x1b[I'); // focus in
    clock.advance(1);
    expect(probe.seen.at(-1)!.options?.unfocused).toBe(false);
    expect(screenRowsFrom(io.frames, 16).some((r) => r.includes('/help'))).toBe(true); // 弹层回场
  });

  it('inline 对照：弹层 above-composer 占 above 槽、编辑器行在弹层行之下、SurfaceOptions 不消费 unfocused（零行为变化）', () => {
    const rig = makeModeRig('inline', popupOptions, 16, true);
    const { io, clock } = rig;
    clock.advance(1);
    const probe = probeLayout(rig.backend);
    io.emitInput('/zz');
    clock.advance(AUTOCOMPLETE_DEBOUNCE_MS + 1);
    clock.advance(1);
    expect(io.bytes).toContain('/help');
    const layout = probe.seen.at(-1)!;
    expect(layout.ids).toContain('popup');
    expect(layout.options?.popupPlacement).toBe('above-composer');
    expect(layout.options?.unfocused).toBeUndefined();
    // 固定区全量重画帧：弹层行在编辑器行之上（写出序 = 行序）
    const frame = [...io.frames].reverse().find((f) => f.includes('/help'))!;
    expect(frame.indexOf('/help')).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('/help')).toBeLessThan(frame.indexOf('/zz'));
    const framesBefore = io.frames.length;
    io.emitInput('\x1b[O'); // 失焦——inline 不消费 unfocused：不请帧（零行为变化）、弹层照常在场
    clock.advance(1);
    expect(io.frames.length).toBe(framesBefore);
  });
});

describe('B6 冷读清偿 F3-4 / S6：帽同值的预算侧与四处呈现帽调用位', () => {
  /** 灌 N 行可辨稿（bracketed paste 整段入框——≤ 20 行不触发标记化） */
  const pasteLines = (io: MemoryTerminalIO, n: number): void => {
    const body = Array.from({ length: n }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).join('\n');
    io.emitInput(`\x1b[200~${body}\x1b[201~`);
  };

  it('owned 24 行屏 20 行稿 + 忙态：底部区夹帽 16（任务行让位而隐、编辑器 15）——转录区余 8 行', () => {
    const rig = makeModeRig('owned', {}, 24);
    const { io, backend } = rig;
    const probe = probeLayout(backend);
    pasteLines(io, 20);
    emit(backend, { type: 'message_start', role: 'assistant' });
    rig.pump();
    const layout = probe.seen.at(-1)!;
    expect(layout.heights.editor).toBe(15); // 修前红（M07：maxTotalRows 不传 allocateFixedBudget）：编辑器 20、底部区 21 行
    expect(layout.ids).not.toContain('task'); // 修前红（M07b：fixedBudgetRows 不夹帽）：任务行按 23 预算判可占
    expect(layout.total).toBe(16);
  });

  it('S6：owned 下四处 editorHeightCapForMode 调用位按 ownsScreen 取 owned 帽（从不瞬时置 Infinity）', () => {
    const rig = makeModeRig('owned', {}, 16);
    const { io, backend, clock } = rig;
    const editor = (
      backend as unknown as { editor: { setMaxVisibleLines(cap: number): void; maxVisibleLines: number } }
    ).editor;
    const caps: number[] = [];
    const orig = editor.setMaxVisibleLines.bind(editor);
    editor.setMaxVisibleLines = (cap: number) => {
      caps.push(cap);
      orig(cap);
    };
    const ownedCap = 10; // editorHeightCapForMode(16, 'owned') = min(16, max(8, floor(16 × 2/3))) = 10
    pasteLines(io, 3);
    clock.advance(1);
    io.rows = 14; // resize 事件帧（redrawFixedOnResize）+ 75ms 权威重建（handleResize）
    io.emitResize();
    clock.advance(100);
    backend.suspendMain('external-editor');
    backend.resumeMain(); // onDriverResumed
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.every(Number.isFinite)).toBe(true); // 修前红：三处运行期调用位置 Infinity
    expect(caps.every((cap) => cap === ownedCap || cap === 9)).toBe(true); // 16 行屏帽 10 / 14 行屏帽 9（floor(14×2/3)=9）
  });
});

describe('B6 冷读清偿 F3-5：selectSession 接线（onRepaint 切焦先行——每会话一份视图、阅读位互不串）', () => {
  it('切焦到新会话取新视图（底随）；回切换回原视图（阅读位原地）', () => {
    const rig = makeModeRig('owned', {}, 12);
    const { backend, clock } = rig;
    const driver = driverOf(backend) as DriverFace & { activeSession?: string };
    const historyA = Array.from({ length: 6 }, (_, i) => userMessage(`正文-${i}`));
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    rig.io.emitInput('\x1b[5~'); // pageup——A 离底
    rig.pump();
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    const historyB = Array.from({ length: 6 }, (_, i) => userMessage(`B 正文-${i}`));
    backend.onRepaint('s2', historyB, null); // 首次 onRepaint：切焦先行取 s2 视图
    clock.advance(1);
    expect(driver.activeSession).toBe('s2'); // 修前红（T10：onRepaint 不调 selectSession）
    expect(driver.transcriptInteraction).toBeNull(); // s2 新视图底随——不承 A 的阅读位
    rig.io.emitInput('\x1b[5~');
    rig.pump();
    expect(driver.transcriptInteraction?.kind).toBe('scrolled'); // s2 自有阅读位（内容超一屏可离底）
    backend.onRepaint('s1', historyA, null); // 回切 A：A 的视图与阅读位原地
    clock.advance(1);
    expect(driver.activeSession).toBe('s1');
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
  });
});

describe('B6 冷读清偿 F3-6：(j) 后端全链——换装递增修订号 / 行源携修订号 / 重同步 present', () => {
  function paletteRig() {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG });
    const backend = rig.backend as unknown as {
      driver: { present(rows: { themeRevision?: number }): void; layoutCacheStats: { entries: number } };
      themeRevision: number;
    };
    const presented: Array<number | undefined> = [];
    const orig = backend.driver.present.bind(backend.driver);
    backend.driver.present = (rows) => {
      presented.push(rows.themeRevision);
      orig(rows);
    };
    for (let i = 0; i < 4; i++) {
      emit(rig.backend, { type: 'message_start', role: 'user' });
      emit(rig.backend, { type: 'message_end', message: userMessage(`换装语料-${i}`) });
    }
    rig.pump(); // 内容帧落账（块级缓存填充）
    return { ...rig, probe: backend, presented };
  }

  it('applyPalette 递增 themeRevision（M11）', () => {
    const { probe, backend } = paletteRig();
    const before = probe.themeRevision;
    backend.setThemeChoice('light', null);
    expect(probe.themeRevision).toBe(before + 1); // 修前红：不递增
  });

  it('rowsSource 携修订号——换装后的 present 载荷带新修订号（M27）', () => {
    const { probe, backend, presented } = paletteRig();
    const before = probe.themeRevision;
    backend.setThemeChoice('light', null);
    expect(probe.themeRevision).toBe(before + 1);
    expect(presented.at(-1)).toBe(before + 1); // 修前红：行源恒携 0
  });

  it('换装后重同步 present——视图按新修订号清缓存（T08）', () => {
    const { probe, backend, clock } = paletteRig();
    expect(probe.driver.layoutCacheStats.entries).toBeGreaterThan(0); // 换装前旧修订条目在账
    backend.setThemeChoice('light', null);
    // present → view.sync 携新修订号 → 旧修订条目即时逐出（帧未落即观测到空缓存）
    expect(probe.driver.layoutCacheStats.entries).toBe(0); // 修前红（T08：不重同步）：旧修订条目滞留
    clock.advance(1);
    expect(probe.driver.layoutCacheStats.entries).toBeGreaterThan(0); // 新修订帧重排入账
  });
});

describe('B6 冷读清偿 F3-7：编排层段序 / Centered 量宽 / 滤 full / 两层 Inline 段序', () => {
  it('ask 提示行迁编辑器上方（R29 Codex 序；inline 维持编辑器下方——R62）', async () => {
    const owned = makeModeRig('owned', { footer: FOOTER_RIG });
    const probe = probeLayout(owned.backend);
    const p = owned.backend.input('问题');
    owned.pump();
    const layout = probe.seen.at(-1)!;
    expect(layout.ids.indexOf('ask')).toBeGreaterThanOrEqual(0);
    expect(layout.ids.indexOf('ask')).toBeLessThan(layout.ids.indexOf('editor')); // 修前红（M05c）：ask 段排到视图 / 编辑器之后
    owned.io.emitInput('答\r');
    owned.pump();
    await expect(p).resolves.toBe('答');
    const inline = makeModeRig('inline', { footer: FOOTER_RIG });
    const inlineProbe = probeLayout(inline.backend);
    const q = inline.backend.input('问题');
    inline.pump();
    const inlineLayout = inlineProbe.seen.at(-1)!;
    expect(inlineLayout.ids.indexOf('ask')).toBeGreaterThan(inlineLayout.ids.indexOf('editor')); // R62 inline 例外不动
    inline.io.emitInput('答\r');
    inline.pump();
    await expect(q).resolves.toBe('答');
  });

  it('Centered 视图按 centeredDialogWidth 量高（量高与落位同宽——M04）', () => {
    const widths: number[] = [];
    const centered = {
      measure: (width: number): number => {
        widths.push(width);
        return 5;
      },
      render: (): void => {},
      handleEvent: (): boolean => true,
      presentation: (): 'centered' => 'centered',
    };
    const result = layoutFixed(
      measureBase({
        rows: 24,
        editorMeasure: 5,
        editorContentRows: 3,
        owned: { views: [{ content: centered, slot: 'overlay' }], editorReplaced: false, maxTotalRows: 16 },
      }),
    );
    expect(widths.length).toBeGreaterThan(0);
    expect(widths.every((width) => width === centeredDialogWidth(80))).toBe(true); // 修前红：按全宽 80 量高
    expect(result.layout.segments.find((s) => s.id === 'overlay')?.height).toBe(5);
  });

  it('滤 full：full 视图入栈不进视图承载段（M22）——栈内 full + confirm 只出 confirm 一段', async () => {
    const rig = makeModeRig('owned', {}, 16);
    const { backend } = rig;
    const probe = probeLayout(backend);
    const received: import('../../engine/types.js').InputEvent[] = [];
    const driver = driverOf(backend) as unknown as {
      openFull(view: ReturnType<typeof ignoringFullView>): { close(): void } | null;
    };
    const full = driver.openFull(ignoringFullView('STUBFULL', received));
    expect(full).not.toBeNull();
    const p = backend.confirm('继续吗');
    rig.pump();
    const layout = probe.seen.at(-1)!;
    const viewSegments = layout.ids.filter((id) => id === 'overlay' || id === 'approval');
    expect(viewSegments).toEqual(['overlay']); // 修前红：full 视图混入承载段（两段）
    expect(layout.ids).not.toContain('editor'); // 栈顶 inline 视图替换 composer
    rig.clock.advance(1500);
    rig.io.emitInput('\r');
    await expect(p).resolves.toBe(true);
    full!.close();
  });

  it('两层 Inline：上层替换 composer、前序紧邻其上（段序按栈序）', () => {
    const rig = makeModeRig('owned', {}, 24);
    const probe = probeLayout(rig.backend);
    const stack = (rig.backend as unknown as { stack: { push(view: object): void } }).stack;
    stack.push({ measure: () => 3, render: () => {}, handleEvent: () => true, presentation: () => 'inline' });
    stack.push({ measure: () => 4, render: () => {}, handleEvent: () => true, presentation: () => 'inline' });
    rig.pump();
    const layout = probe.seen.at(-1)!;
    const overlayIndices = layout.ids.flatMap((id, i) => (id === 'overlay' ? [i] : []));
    expect(overlayIndices).toEqual([0, 1]); // 紧邻（首段即前序层）
    expect(layout.ids).not.toContain('editor'); // 上层替换 composer
    expect(layout.heightList).toEqual([3, 4, 1]); // 前序层（3 行）在上、栈顶层（4 行）在下、状态行末——段序按栈序
  });
});

describe('B6 冷读清偿 F3-8 / F3-9：底随态门控负例与 (l) 全量可见根侧裁', () => {
  function scrollableOwnedRig() {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    for (let i = 0; i < 6; i++) {
      emit(rig.backend, { type: 'message_start', role: 'user' });
      emit(rig.backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    return rig;
  }

  it('多行稿翻页不转转录（M01）——pageup 归编辑器翻页、底随态不变', () => {
    const rig = scrollableOwnedRig();
    const { io, backend } = rig;
    io.emitInput('\x1b[200~L01\nL02\nL03\x1b[201~');
    rig.pump();
    rig.io.emitInput('\x1b[5~'); // pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull(); // 修前红：翻页键无条件转转录——离底
  });

  it('修饰键翻页不转转录（T14）——ctrl / shift + pageup 不破随', () => {
    const rig = scrollableOwnedRig();
    const { backend } = rig;
    rig.io.emitInput('\x1b[5;5~'); // ctrl+pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull();
    rig.io.emitInput('\x1b[5;2~'); // shift+pageup
    rig.pump();
    expect(driverOf(backend).transcriptInteraction).toBeNull();
  });

  it('F3-1：esc 回最新不 prime 回溯——离底态空稿闲态 esc 回最新、二击不得开 /history', () => {
    const dispatched: string[] = [];
    const rig = makeModeRig(
      'owned',
      {
        footer: FOOTER_RIG,
        lookupCommand: (name) =>
          name === 'history' ? { name, handler: () => undefined, aliases: [], hidden: false } : undefined,
        dispatchCommand: async (input) => {
          dispatched.push(input);
          return true;
        },
      },
      12,
    );
    const { io, backend, clock } = rig;
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    io.emitInput('\x1b[5~'); // pageup——离底
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    const esc = (): void => {
      io.emitInput('\x1b');
      clock.advance(31);
    };
    esc(); // 回最新（转录交互层先于回溯 prime）
    expect(driverOf(backend).transcriptInteraction).toBeNull(); // 修前红（M13：让位条件拆除）：esc 只 prime 不回最新
    esc(); // 二击：离底已清——此时才 prime（不派发）
    expect(dispatched).toEqual([]); // 修前红：二击开 /history
    expect(backend.hasProtectedUiState()).toBe(false);
    esc(); // 三击：prime 态再击——派发 /history（正对照：回溯路未被误伤）
    expect(dispatched).toEqual(['/history']);
  });

  it('(l) 全量可见离底态：根侧裁 null → 光标回 composer（T13）', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    const { io, backend } = rig;
    for (const text of ['短-1', '短-2']) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(text) });
    }
    rig.pump();
    io.emitInput('\x1b[5~'); // 矮视口离底
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    expect(cursorStateOf(io.frames.at(-1) ?? '')).toBeNull(); // 离底有提示——composer 让光标给 footer
    io.rows = 40;
    io.emitResize();
    rig.clock.advance(200); // 事件帧 + 75ms 权威重建收敛
    expect(driverOf(backend).transcriptInteraction).toEqual({ kind: 'scrolled' }); // 仍离底、无提示
    expect(seen(io.frames.at(-1) ?? '')).not.toContain('回到底部');
    expect(cursorStateOf(io.frames.at(-1) ?? '')).not.toBeNull(); // 修前红（T13：根侧不裁 null）：光标仍隐
  });
});

describe('B6 冷读清偿 S5 / S7：双 JSDoc 修注与首帧会话记录键（编排层级）', () => {
  it('S7：编排层装配注入聚焦会话 id——owned 首帧记录直接挂 s1（无占位孤儿记录）', () => {
    const rig = makeModeRig('owned');
    const records = (driverOf(rig.backend) as unknown as { records: Map<string, unknown> }).records;
    expect(records.has('s1')).toBe(true); // 修前红：首帧记录落占位键 ''
    expect(records.has('')).toBe(false);
  });
});

describe('PR-B 首轮冷读清偿回归锁（owned 预算越帽 / S6 构造帽 / detailed 惰性 toggle / confirmation ctrl+c / M14）', () => {
  const pasteLines = (io: MemoryTerminalIO, n: number): void => {
    const body = Array.from({ length: n }, (_, i) => `L${String(i + 1).padStart(2, '0')}`).join('\n');
    io.emitInput(`\x1b[200~${body}\x1b[201~`);
  };

  it.each([
    [
      '甲 F3：task(1)+queue(2)+jobs(2)+todo(4)+tool(3)+editor(10/8)+status(2)',
      {
        editorMeasure: 10,
        editorContentRows: 8,
        todo: 4,
        tool: 3,
        statusWanted: 2,
        taskWanted: 1,
        groupedQueueLines: ['q1', 'q2'],
        jobsWanted: 2,
      },
    ],
    [
      '乙 F1 Case 1A：12 行稿 + task(1) + status(2)',
      {
        editorMeasure: 14,
        editorContentRows: 12,
        taskWanted: 1,
        statusWanted: 2,
      },
    ],
    [
      '乙 F1 Case 1B：9 行稿 + task(1) + queue(3) + todo(3) + status(2)',
      {
        editorMeasure: 11,
        editorContentRows: 9,
        todo: 3,
        taskWanted: 1,
        groupedQueueLines: ['q1', 'q2', 'q3'],
        statusWanted: 2,
      },
    ],
  ])('甲 F3 / 乙 F1 纯函数（%s）：owned 24 行屏帽 16 总高恒 ≤ 16', (_label, overrides) => {
    const res = layoutFixed(
      measureBase({
        rows: 24,
        ...overrides,
        owned: { views: [], editorReplaced: false, maxTotalRows: 16 },
      }),
    );
    expect(res.layout.total).toBeLessThanOrEqual(16);
  });

  it('甲 F3 / 乙 F1 端到端 Case 1C：owned 24 行屏粘贴 12 行稿 + agent_start → setFixedLayout.total ≤ ownedCap(16)', () => {
    const io = new MemoryTerminalIO(80, 24);
    const clock = new ManualClock();
    const backend = new TuiBackend(io, {
      screenModel: 'owned',
      footer: FOOTER_RIG,
      sessionId: 's1',
      now: clock.now,
      schedule: clock.schedule,
      cancelSchedule: clock.cancel,
    });
    const probe = probeLayout(backend);
    backend.start();
    pasteLines(io, 12);
    emit(backend, { type: 'agent_start' });
    clock.advance(1);
    const latest = probe.seen.at(-1)!;
    expect(latest.ids).toContain('task');
    expect(latest.total).toBeLessThanOrEqual(editorHeightCapForMode(24, 'owned')); // 修前红：17 > 16
    backend.stop();
  });

  it('乙 F3（S6 构造期帽模式锁，杀 M10）：直构 screenModel: owned 在 start() 之前编辑器帽即取 owned 帽而非 Infinity', () => {
    const io = new MemoryTerminalIO(80, 24);
    const backend = new TuiBackend(io, { screenModel: 'owned' });
    const editor = (backend as unknown as { editor: { capLines: number } }).editor;
    expect(Number.isFinite(editor.capLines)).toBe(true);
    expect(editor.capLines).toBe(editorHeightCapForMode(24, 'owned')); // 16；M10 突变恒喂 inline → Infinity 必红
  });

  it('乙 N1：owned detailed 态下 tools.toggle-expand（Wave 8 缺省和弦 ctrl+x o）静默惰性——零状态翻转、零重画帧；退回 compact 恢复原值且照常可翻', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 24);
    const { io, backend } = rig;
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id: 'tc-d1', name: 'bash', arguments: { command: 'echo ok' } }],
        usage,
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'toolResult',
        toolCallId: 'tc-d1',
        toolName: 'bash',
        content: [
          {
            type: 'text',
            text: 'Exit code: 0\n--- stdout ---\n' + Array.from({ length: 8 }, (_, i) => `详细行${i + 1}`).join('\n'),
          },
        ],
        isError: false,
        timestamp: 1,
      },
    });
    emit(backend, { type: 'agent_end', status: 'completed' });
    rig.pump();
    const transcript = (backend as unknown as { transcript: { toolCardsExpanded: boolean } }).transcript;
    const repaintSpy = vi.spyOn(driverOf(backend) as unknown as { repaint: (...args: unknown[]) => void }, 'repaint');
    expect(driverOf(backend).presentation).toBe('compact');
    expect(transcript.toolCardsExpanded).toBe(false);

    // 切 detailed
    io.emitInput('\x14'); // ctrl+t
    rig.pump();
    expect(driverOf(backend).presentation).toBe('detailed');
    io.reset();
    repaintSpy.mockClear();

    // detailed 态按 tools.toggle-expand（Wave 8 缺省和弦 ctrl+x o）：零状态翻转、零重画帧
    io.emitInput('\x18'); // ctrl+x
    io.emitInput('o');
    rig.pump();
    expect(transcript.toolCardsExpanded).toBe(false); // 修前红：翻成 true
    expect(repaintSpy).not.toHaveBeenCalled(); // 修前红：触发 authoritativeRepaint → driver.repaint

    // 退回 compact：恢复会话位原值（仍 false），再按 ctrl+x o 照常翻转展开
    io.emitInput('\x14'); // ctrl+t
    rig.pump();
    expect(driverOf(backend).presentation).toBe('compact');
    expect(transcript.toolCardsExpanded).toBe(false);
    io.emitInput('\x18'); // ctrl+x
    io.emitInput('o');
    rig.pump();
    expect(transcript.toolCardsExpanded).toBe(true);
    expect(repaintSpy).toHaveBeenCalledTimes(1);
  });

  it('甲 N1：ListSelectionView.confirmation() 压入 backend.stack 后发 ctrl+c → 栈弹空、onInterrupt 零调用、onCancel / onClosed 恰一次', () => {
    const interrupts: string[] = [];
    const rig = makeModeRig('owned', { onInterrupt: (sid) => interrupts.push(sid) }, 24);
    const { io, backend } = rig;
    emit(backend, { type: 'agent_start' }); // 忙态下更严格验证不误打断在飞 run
    rig.pump();
    let cancels = 0;
    let closed = 0;
    const dialog = ListSelectionView.confirmation({
      title: '确认操作？',
      items: [{ name: '执行' }],
      onSelect: () => {},
      onCancel: () => {
        cancels++;
      },
    });
    dialog.onClosed = () => {
      closed++;
    };
    const stack = (backend as unknown as { stack: { push(v: unknown): void; size: number } }).stack;
    stack.push(dialog);
    expect(stack.size).toBe(1);

    io.emitInput('\x03'); // ctrl+c
    rig.pump();
    expect(stack.size).toBe(0); // 修前红：1（已完成视图滞留栈顶）
    expect(interrupts).toEqual([]); // 修前红：['s1']（误调 onInterrupt）
    expect(cancels).toBe(1);
    expect(closed).toBe(1);
    expect(dialog.completion()).toBe('cancelled');
  });

  it('甲 F2 / M14：SelectPanel accept 后调 onInterruptKey() 不覆写 completion 为 cancelled', () => {
    const finishes: string[] = [];
    const panel = new SelectPanel({
      title: '选择',
      options: [{ label: 'Alpha', value: 'a' }],
    });
    panel.onFinish = (v) => finishes.push(v);
    panel.handleEvent({
      kind: 'key',
      key: 'enter',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press',
    });
    expect(finishes).toEqual(['a']);
    expect(panel.completion()).toBe('accepted');
    expect(panel.onInterruptKey()).toBe('handled');
    expect(panel.completion()).toBe('accepted'); // 修前若撤去 SelectPanel.onInterruptKey 的 !this.done（M14）即翻 'cancelled' 必红
    expect(finishes).toEqual(['a']);
  });

  it('乙 N2：owned 离底态非空稿收到 enter repeat 不被转录交互层吞走（归 composer 提交）', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    const { io, backend, calls } = rig;
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    io.emitInput('草稿');
    rig.pump();
    io.emitInput('\x1b[5~'); // PageUp 离底
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    rig.clock.advance(1500); // 过 R94 守卫窗
    io.emitInput('\x1b[13;1:2u'); // CSI u enter repeat（phase === 'repeat'）
    rig.pump();
    // 修前红：transcriptLayerTakesKey 只放行 press，repeat 落入 handleTranscriptKey 吞稿并清离底态（calls.submitted=[]、草稿未提交）
    expect(calls.submitted).toEqual([['s1', '草稿']]);
    expect(draftTextOf(backend)).toBe('');
  });

  it('F1-R3（阻断）：构造期将 global.open-transcript 绑和弦（ctrl+x v）或解绑（[]）在 owned 与 inline 两模式均零崩溃且和弦正常派发', () => {
    // 修前红：refreshChordTable 早于 this.driver 装配 → 构造期同步抛 TypeError(reading 'geometry')
    const ownedRig = makeModeRig('owned', { keybindings: { 'global.open-transcript': 'ctrl+x v' } }, 24);
    expect(driverOf(ownedRig.backend).presentation).toBe('compact');
    ownedRig.io.emitInput('\x18'); // ctrl+x
    ownedRig.io.emitInput('v');
    ownedRig.pump();
    expect(driverOf(ownedRig.backend).presentation).toBe('detailed');

    const dispatched: string[] = [];
    const inlineRig = makeModeRig(
      'inline',
      {
        keybindings: { 'global.open-transcript': 'ctrl+x v' },
        dispatchCommand: (line) => {
          dispatched.push(line);
          return Promise.resolve(true);
        },
      },
      24,
    );
    inlineRig.io.emitInput('\x18');
    inlineRig.io.emitInput('v');
    inlineRig.pump();
    expect(dispatched).toEqual(['/history']);

    // 解绑 []：ctrl+t 不再切换呈现
    const unboundRig = makeModeRig('owned', { keybindings: { 'global.open-transcript': [] } }, 24);
    unboundRig.io.emitInput('\x14');
    unboundRig.pump();
    expect(driverOf(unboundRig.backend).presentation).toBe('compact');
  });

  it('F2-R3：owned 切换转录呈现态（compact 离底 ↔ detailed 底随）后同步对账 syncFooterHint，离底提示不滞留不漏出', () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 12);
    const { io, backend } = rig;
    for (let i = 0; i < 6; i++) {
      emit(backend, { type: 'message_start', role: 'user' });
      emit(backend, { type: 'message_end', message: userMessage(`正文-${i}`) });
    }
    rig.pump();
    io.emitInput('\x1b[5~'); // compact 离底
    rig.pump();
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    expect((backend as unknown as { footerHint: string }).footerHint).toBe('transcript');

    // ctrl+t 切至 detailed（独立阅读位 = 底随态）→ footer 离底提示须立即退场
    io.emitInput('\x14');
    rig.pump();
    expect(driverOf(backend).presentation).toBe('detailed');
    expect(driverOf(backend).transcriptInteraction).toBeNull();
    // 修前红：未调 syncFooterHint()，footerHint 滞留 'transcript'
    expect((backend as unknown as { footerHint: string }).footerHint).toBe('idle');

    // ctrl+t 切回 compact（恢复原离底阅读位）→ footer 离底提示须立即复现
    io.emitInput('\x14');
    rig.pump();
    expect(driverOf(backend).presentation).toBe('compact');
    expect(driverOf(backend).transcriptInteraction?.kind).toBe('scrolled');
    expect((backend as unknown as { footerHint: string }).footerHint).toBe('transcript');
  });
});

describe('TuiBackend R141 / R143 questions 多问题提问面板与两模式承载', () => {
  it('inline 模式：questions 在主屏固定区承载（零 1049 往返）、主草稿全程不动、esc 取消收 {} 且不中断 run', async () => {
    const rig = makeModeRig('inline', {}, 24);
    const { io, backend, calls } = rig;
    // 主编辑器预先键入草稿，验证 overlay 全程不动主草稿
    io.emitInput('主草稿保留');
    rig.pump();
    io.reset();

    const p = backend.questions!(
      [
        {
          id: 'q1',
          header: '风格',
          question: '选哪个方案',
          options: [{ label: '方案 A', description: '推荐' }, { label: '方案 B' }],
          isOther: true,
        },
      ],
      {},
    );
    rig.pump();
    // 零 1049 往返，直接呈现在主屏固定区
    expect(io.bytes).not.toContain('\x1b[?1049h');
    expect(io.bytes).toContain('问题 1/1（1 未答）');
    expect(io.bytes).toContain('选哪个方案');

    // Esc 取消：收 {}、run 不中断、主草稿原样保留
    io.emitInput('\x1b');
    rig.clock.advance(80);
    rig.pump();
    expect(await p).toEqual({});
    expect(calls.interrupted).toEqual([]);
    expect(io.bytes).not.toContain('\x1b[?1049h');
    // 主草稿回车提交验证原样保留
    io.emitInput('\r');
    rig.pump();
    expect(calls.submitted).toEqual([['s1', '主草稿保留']]);
  });

  it('owned 模式：questions 以 Inline 视图入底部区替换 composer（零额外 1049 往返）、主草稿不动、数字直选提交', async () => {
    const rig = makeModeRig('owned', {}, 24);
    const { io, backend, calls } = rig;
    io.emitInput('owned主稿');
    rig.pump();
    io.reset();

    const p = backend.questions!([
      {
        id: 'q1',
        header: '步骤一',
        question: '第一问',
        options: [{ label: '甲' }, { label: '乙' }],
      },
      {
        id: 'q2',
        header: '步骤二',
        question: '第二问',
        options: [{ label: '丙' }, { label: '丁' }],
      },
    ]);
    rig.pump();
    expect(io.bytes).not.toContain('\x1b[?1049h');
    expect(io.bytes).toContain('问题 1/2（2 未答）');
    // 数字 2 直选第一问 → 自动前进到第二问，再数字 1 提交全部
    io.emitInput('2');
    rig.pump();
    expect(io.bytes).toContain('问题 2/2（1 未答）');
    io.emitInput('1');
    rig.pump();
    expect(await p).toEqual({ q1: { answer: '乙' }, q2: { answer: '丙' } });
    // 关闭后 composer 恢复且主草稿原样在位
    io.emitInput('\r');
    rig.pump();
    expect(calls.submitted).toEqual([['s1', 'owned主稿']]);
  });

  it('ctrl+c（R26 ②）：备注非空首击只清备注不中断 run，二次 ctrl+c 取消提问收 {} 并发中断', async () => {
    const rig = makeModeRig('inline', {}, 24);
    const { io, backend, calls } = rig;
    emit(backend, { type: 'agent_start' });
    const p = backend.questions!([
      {
        id: 'q1',
        header: '备注',
        question: '确认目标',
        options: [{ label: '继续' }],
      },
    ]);
    rig.pump();
    io.emitInput('\t'); // Tab 进备注
    io.emitInput('abc');
    rig.pump();
    // 首击 ctrl+c：仅清备注，面板仍在、不中断 run
    io.emitInput('\x03');
    rig.pump();
    expect(calls.interrupted).toEqual([]);
    // 次击 ctrl+c：取消提问收 {} 并发中断
    io.emitInput('\x03');
    rig.pump();
    expect(await p).toEqual({});
    expect(calls.interrupted).toEqual(['s1']);
  });

  it('select() 透传 UiSelectChoice.description 通用描述列（R141）', async () => {
    const rig = makeModeRig('inline', {}, 24);
    const { io, backend } = rig;
    io.reset();
    const p = backend.select('选择环境', [
      { value: 'prod', label: '生产', description: '线上正式环境' },
      { value: 'dev', label: '开发', description: '本地调试' },
    ]);
    rig.pump();
    expect(io.bytes).toContain('线上正式环境');
    io.emitInput('\r');
    rig.pump();
    expect(await p).toBe('prod');
  });

  it('乙 N4：questions() 入账/撤账第五档 question-waiting 桌面通知（开窗到点发、应答/取消/abort 窗内撤账）', async () => {
    const osc9 = { desktopNotify: 'osc9' as const, notifyEnv: {}, notifyTriggers: ['question-waiting' as const] };
    const notifyFrames = (io: MemoryTerminalIO): string[] =>
      io.frames.filter((f) => f.startsWith('\x1b]9;') && !f.startsWith('\x1b]9;4;'));
    const blur = (io: MemoryTerminalIO): void => io.emitInput('\x1b[O');

    // 1) 失焦开窗 250ms 到点发出「问题：<首问>」
    const r1 = makeInteractive(osc9);
    blur(r1.io);
    const p1 = r1.backend.questions!([{ id: 'q1', header: 'H', question: '确认部署吗', options: [{ label: '是' }] }]);
    r1.pump();
    expect(notifyFrames(r1.io)).toEqual([]);
    r1.clock.advance(250);
    expect(notifyFrames(r1.io)).toEqual(['\x1b]9;问题：确认部署吗\x07']);
    r1.io.emitInput('\r');
    r1.pump();
    await expect(p1).resolves.toEqual({ q1: { answer: '是' } });
    r1.backend.stop();

    // 2) 窗内应答 / Esc 取消 / signal abort 三路均撤账（250ms 到点零帧）
    const r2 = makeInteractive(osc9);
    blur(r2.io);
    const p2 = r2.backend.questions!([{ id: 'q1', header: 'H', question: '窗内答', options: [{ label: '是' }] }]);
    r2.pump();
    r2.io.emitInput('\r');
    r2.pump();
    await expect(p2).resolves.toEqual({ q1: { answer: '是' } });
    r2.clock.advance(250);
    expect(notifyFrames(r2.io)).toEqual([]);

    const ac = new AbortController();
    const p3 = r2.backend.questions!([{ id: 'q1', header: 'H', question: '窗内撤', options: [{ label: '是' }] }], {
      signal: ac.signal,
    });
    r2.pump();
    r2.clock.advance(50);
    ac.abort();
    await expect(p3).resolves.toEqual({});
    r2.clock.advance(250);
    expect(notifyFrames(r2.io)).toEqual([]);
    r2.backend.stop();
  });

  it('乙 N4：questions() 全程保留主草稿与 stagedImages 暂存图账', async () => {
    const rig = makeModeRig('inline', {}, 24);
    const { io, backend } = rig;
    (backend as unknown as { stagedImages: unknown[] }).stagedImages = [
      { type: 'image-ref', ref: 'img-1', mimeType: 'image/png', bytes: 128 },
    ];
    io.emitInput('[图片 #1]\n草稿');
    rig.pump();
    expect(stagedCountOf(backend)).toBe(1);

    const p = backend.questions!([
      { id: 'q1', header: 'H', question: '请选', options: [{ label: 'A' }, { label: 'B' }] },
    ]);
    rig.pump();
    io.emitInput('1');
    rig.pump();
    await expect(p).resolves.toEqual({ q1: { answer: 'A' } });
    expect(stagedCountOf(backend)).toBe(1);
    expect(draftTextOf(backend)).toBe('[图片 #1]\n草稿');
  });

  it('乙 N5：TuiBackend.questions 透传 terminalColors，亮底终端页脚键名启用 R84 0.85 混色', async () => {
    const rig = makeModeRig('inline', { theme: 'light', colorEnv: { COLORTERM: 'truecolor' } }, 24);
    const { io, backend } = rig;
    // 注入 OSC 10/11 探测前景/背景色（黑字白底 → blend(0, 255, 0.85) = rgb(38, 38, 38)）
    (backend as unknown as { terminalFg: { r: number; g: number; b: number } | null }).terminalFg = {
      r: 0,
      g: 0,
      b: 0,
    };
    (backend as unknown as { terminalBg: { r: number; g: number; b: number } | null }).terminalBg = {
      r: 255,
      g: 255,
      b: 255,
    };
    io.reset();
    const p = backend.questions!([{ id: 'q1', header: 'H', question: '亮底混色测试', options: [{ label: 'A' }] }]);
    rig.pump();
    // 亮底 0.85 混色 = 38;38;38 truecolor 前景 SGR（未透传 terminalColors 时退 Reset 无此码）
    expect(io.bytes).toContain('38;2;38;38;38');
    io.emitInput('\x1b');
    rig.clock.advance(80);
    rig.pump();
    await expect(p).resolves.toEqual({});
  });
});

describe.each<ScreenMode>(['inline', 'owned'])('B8 五枚 picker 双模式承载与帧断言（§10 B8 / B10）——[%s]', (mode) => {
  const MODELS = [
    { spec: 'zai/glm-5', provider: 'zai', model: 'glm-5', description: '128K 上下文 · 支持思考' },
    { spec: 'zai/glm-4.5', provider: 'zai', model: 'glm-4.5', description: '128K 上下文' },
  ];
  const THINKINGS = [
    { level: 'off', detail: '关闭思考' },
    { level: 'medium', detail: '中强度思考' },
    { level: 'high', detail: '高强度思考' },
  ];
  const PERMS = [
    { mode: 'read-only', detail: '只读——写与执行全拒' },
    { mode: 'workspace-write', detail: '工作区可写——越界写直接拒绝' },
    { mode: 'danger', detail: '无沙箱——任何命令直跑宿主' },
  ];
  const THEMES = [
    { name: 'auto', detail: '跟随终端明暗（自动检测）', broken: false, isCustom: false },
    { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
    { name: 'light', detail: '内置亮色', broken: false, isCustom: false },
    { name: 'custom-one', detail: '自定义（themes/<名>.json）', broken: false, isCustom: true },
  ];
  const APPROVAL_R190 =
    '审批策略：ask（当前） | on-request | never · 来源：默认（代码内置） · 预设 conservative / balanced / open';

  it('/model：两模式帧含标题 / 描述列 / (current) / 按需搜索 / s 仅本会话；owned 入底部区零 1049 且草稿保留', () => {
    const rig = makeModeRig(mode, {}, 24);
    const { io, backend } = rig;
    // 先打草稿验证 owned 下替换 composer 不丢草稿
    io.emitInput('保留草稿');
    rig.pump();
    io.reset();
    const primary: string[] = [];
    const sessionOnly: string[] = [];
    expect(
      backend.openModelPicker(
        MODELS,
        'zai/glm-5',
        (spec) => primary.push(spec),
        '仅显示已配置渠道的模型——/setup 添加渠道',
        (spec) => sessionOnly.push(spec),
      ),
    ).toBe(true);
    rig.pump();
    const opened = stripAnsi(io.bytes);
    expect(opened).toContain('切换模型');
    expect(opened).not.toContain('◆ 切换模型');
    expect(opened).toContain('zai/glm-5 (current)');
    expect(opened).toContain('128K 上下文');
    expect(opened).toContain('s 仅本会话');
    if (mode === 'owned') {
      // owned 声明 inline 入底部区：零 1049 往返，驱动仍在 running
      expect(countOf(io.bytes, '\x1b[?1049h')).toBe(0);
      expect(countOf(io.bytes, '\x1b[?1049l')).toBe(0);
      expect(backend.lifecycle).toBe('running');
    } else {
      // inline 维持 1049 承载
      expect(countOf(io.bytes, '\x1b[?1049h')).toBe(1);
    }
    // 按 s 触发仅本会话次要动作
    io.emitInput('s');
    rig.pump();
    expect(sessionOnly).toEqual(['zai/glm-5']);
    expect(primary).toEqual([]);
    if (mode === 'inline') {
      expect(countOf(io.bytes, '\x1b[?1049l')).toBe(1);
    }
    // 关层后原草稿完整保留
    expect(draftTextOf(backend)).toBe('保留草稿');
  });

  it('/thinking 与 /permissions：两模式帧含 (current) / 编号 / 审批策略拆两行 / 数字直达选定', () => {
    const rig = makeModeRig(mode, {}, 24);
    const { io, backend } = rig;
    io.reset();
    const chosenThinking: string[] = [];
    expect(backend.openThinking(THINKINGS, 'medium', (lvl) => chosenThinking.push(lvl))).toBe(true);
    rig.pump();
    const tOut = stripAnsi(io.bytes);
    expect(tOut).toContain('深度思考');
    expect(tOut).not.toContain('◆ 深度思考');
    expect(tOut).toContain('medium (current)');
    expect(tOut).toContain('enter 选定');
    io.emitInput('3'); // 数字直达第 3 项 high
    rig.pump();
    expect(chosenThinking).toEqual(['high']);

    io.reset();
    const chosenPerm: string[] = [];
    expect(backend.openPermissions(PERMS, 'workspace-write', APPROVAL_R190, (m) => chosenPerm.push(m))).toBe(true);
    rig.pump();
    const pOut = stripAnsi(io.bytes);
    expect(pOut).toContain('更新模型权限');
    expect(pOut).not.toContain('◆ 更新模型权限');
    expect(pOut).toContain('workspace-write (current)');
    expect(pOut).toContain('审批策略：ask（当前） | on-request | never');
    expect(pOut).toContain('来源：默认（代码内置）');
    io.emitInput('1'); // 数字直达 read-only
    rig.pump();
    expect(chosenPerm).toEqual(['read-only']);
  });

  it('/theme：宽屏右侧并排 diff 预览与窄屏下方堆叠 diff 预览；(自定义) 后缀 + ctrl+y 复制不关层 + Esc 取消', () => {
    const rig = makeModeRig(mode, {}, 24);
    const { io, backend } = rig;
    // 宽屏 104 列
    io.columns = 104;
    io.rows = 24;
    io.emitResize();
    rig.pump();
    io.reset();
    const selected: string[] = [];
    expect(backend.openThemes(THEMES, 'dark', (name) => selected.push(name), '~/.berry-agent/themes/')).toBe(true);
    rig.pump();
    const wide = stripAnsi(io.bytes);
    expect(wide).toContain('选择主题');
    expect(wide).not.toContain('◆ 主题切换');
    expect(wide).toContain('dark (current)');
    expect(wide).toContain('custom-one (自定义)');
    expect(wide).toContain('输入以筛选主题');
    expect(wide).toContain('预览 · dark');
    expect(wide).toMatch(/\d+\s+-/);
    expect(wide).toMatch(/\d+\s+\+/);
    // 按 ctrl+y 复制主题名，面板驻留不关闭
    io.emitInput('\x19');
    rig.pump();
    expect(selected).toEqual([]);
    // Esc 关闭（推进 50ms 跨越 30ms lone-ESC 判定窗）
    io.emitInput('\x1b');
    rig.clock.advance(50);
    rig.pump();
    expect(selected).toEqual([]);
    expect(stripAnsi(io.bytes)).toContain('已复制主题名：dark');

    // 窄屏 60 列重新打开：紧凑 diff 堆叠
    io.columns = 60;
    io.rows = 24;
    io.emitResize();
    rig.pump();
    io.reset();
    expect(backend.openThemes(THEMES, 'dark', (name) => selected.push(name), '~/.berry-agent/themes/')).toBe(true);
    rig.pump();
    const narrow = stripAnsi(io.bytes);
    // 60 列窄屏切换为清单下方堆叠 4 行紧凑 diff（function greet）
    expect(narrow).toContain('function greet');
    expect(narrow).toMatch(/13\s+-/);
    expect(narrow).toMatch(/13\s+\+/);
    io.emitInput('\x1b');
    rig.clock.advance(50);
    rig.pump();
  });

  it('/tui：两模式帧含标题 / 两项说明 / (current) / 脚注；数字键只移光标须 Enter 确认；owned 入底部区零 1049 且草稿保留', () => {
    const rig = makeModeRig(mode, {}, 24);
    const { io, backend } = rig;
    // 先打草稿验证 owned 下替换 composer 不丢草稿
    io.emitInput('保稿测tui');
    rig.pump();
    io.reset();
    const selected: boolean[] = [];
    expect(backend.openTuiModePicker(false, (enabled) => selected.push(enabled))).toBe(true);
    rig.pump();
    const opened = stripAnsi(io.bytes);
    expect(opened).toContain('下次启动的 TUI 模式');
    expect(opened).toContain('scrollback (current)');
    expect(opened).toContain('fullscreen');
    expect(opened).toContain('重启后生效；启动旗标仍优先');
    // 占用中互斥返 false
    expect(backend.openTuiModePicker(true, () => {})).toBe(false);
    if (mode === 'owned') {
      expect(countOf(io.bytes, '\x1b[?1049h')).toBe(0);
      expect(countOf(io.bytes, '\x1b[?1049l')).toBe(0);
      expect(backend.lifecycle).toBe('running');
    } else {
      expect(countOf(io.bytes, '\x1b[?1049h')).toBe(1);
    }
    // 数字键 2 只移光标，不触发回调也不收层
    io.emitInput('2');
    rig.pump();
    expect(selected).toEqual([]);
    // Enter 确认 → 收层 + 回调 true
    io.emitInput('\r');
    rig.pump();
    expect(selected).toEqual([true]);
    if (mode === 'inline') {
      expect(countOf(io.bytes, '\x1b[?1049l')).toBe(1);
    }
    // 关层后草稿完整保留
    expect(draftTextOf(backend)).toBe('保稿测tui');

    // 重开观测位 currentFullscreen=true → 标 fullscreen (current)；q 取消零回调
    io.reset();
    expect(backend.openTuiModePicker(true, (enabled) => selected.push(enabled))).toBe(true);
    rig.pump();
    const reopened = stripAnsi(io.bytes);
    expect(reopened).toContain('fullscreen (current)');
    expect(reopened).not.toContain('scrollback (current)');
    io.emitInput('q');
    rig.pump();
    expect(selected).toEqual([true]);
    expect(draftTextOf(backend)).toBe('保稿测tui');

    // ctrl+c 只关层不打断、零回调（两模式同律）
    io.reset();
    expect(backend.openTuiModePicker(false, (enabled) => selected.push(enabled))).toBe(true);
    rig.pump();
    io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.interrupted).toEqual([]);
    expect(selected).toEqual([true]);
    expect(draftTextOf(backend)).toBe('保稿测tui');

    // owned 专属：ctrl+d 收层后转 requestQuit（空闲直退 + 有运行中任务弹退出确认）
    if (mode === 'owned') {
      io.reset();
      expect(backend.openTuiModePicker(false, (enabled) => selected.push(enabled))).toBe(true);
      rig.pump();
      io.emitInput('\x04');
      rig.pump();
      expect(rig.calls.quit).toBe(1);
      expect(selected).toEqual([true]);

      const busyRig = makeModeRig('owned', { countRunningTasks: () => 1 }, 24);
      const busySelected: boolean[] = [];
      expect(busyRig.backend.openTuiModePicker(false, (enabled) => busySelected.push(enabled))).toBe(true);
      busyRig.pump();
      busyRig.io.reset();
      busyRig.io.emitInput('\x04');
      busyRig.pump();
      expect(busyRig.calls.quit).toBe(0); // 有运行中任务：先弹退出确认不直退
      expect(stripAnsi(busyRig.io.bytes)).toContain('退出并停止 1 个运行中任务？');
      expect(busySelected).toEqual([]);
      // Esc 取消退出确认：留下不退
      busyRig.io.emitInput('\x1b');
      busyRig.clock.advance(50);
      busyRig.pump();
      expect(busyRig.calls.quit).toBe(0);
    }
  });
});

describe('B8 编排层直调 EditorView.setDialogBackdrop（§5.2 R-c ③）', () => {
  it('stack 顶为 centered 时 renderFixed 直调 editor.view.setDialogBackdrop(true)，退栈后复原 false', () => {
    const rig = makeModeRig('owned', {}, 24);
    const { backend } = rig;
    const editorView = (backend as unknown as { editor: { view: { setDialogBackdrop(v: boolean): void } } }).editor
      .view;
    const spy = vi.spyOn(editorView, 'setDialogBackdrop');
    const stack = (
      backend as unknown as {
        stack: { open(v: OverlayContent & { presentation(): 'centered' }): { close(): void } };
      }
    ).stack;
    // 无 centered 视图时传 false
    (backend as unknown as { renderFixed(): void }).renderFixed();
    expect(spy).toHaveBeenLastCalledWith(false);
    // 压入 centered 视图 → 传 true
    const handle = stack.open({
      presentation: () => 'centered',
      measure: () => 3,
      render: () => {},
      handleEvent: () => true,
    });
    (backend as unknown as { renderFixed(): void }).renderFixed();
    expect(spy).toHaveBeenLastCalledWith(true);
    // 关闭 centered 视图 → 复原 false
    handle.close();
    (backend as unknown as { renderFixed(): void }).renderFixed();
    expect(spy).toHaveBeenLastCalledWith(false);
  });
});

describe('B8 owned 模式 picker 注意态 / 双向互斥 / 生命周期回归锁（乙 F1 / F2 / S2）', () => {
  const MODELS = [
    { spec: 'zai/glm-5', provider: 'zai', model: 'glm-5', description: '128K 上下文' },
    { spec: 'zai/glm-4.5', provider: 'zai', model: 'glm-4.5', description: '128K 上下文' },
  ];
  const THINKINGS = [
    { level: 'off', detail: '关闭思考' },
    { level: 'medium', detail: '中强度思考' },
  ];
  const PERMS = [
    { mode: 'read-only', detail: '只读' },
    { mode: 'workspace-write', detail: '工作区可写' },
    { mode: 'danger', detail: '无沙箱——任何命令直跑宿主' },
  ];
  const THEMES = [
    { name: 'auto', detail: '跟随终端明暗', broken: false, isCustom: false },
    { name: 'dark', detail: '内置暗色', broken: false, isCustom: false },
    { name: 'light', detail: '内置亮色', broken: false, isCustom: false },
  ];
  const APPROVAL = '审批策略：ask（当前） | on-request | never · 来源：默认 · 预设 conservative / balanced / open';

  it('owned 打开五枚用户主动 picker 全程零 `[ ! ] 待处置` 标题帧与零 1s 闪烁（乙 F1 + B10 第二笔）', async () => {
    const rig = makeModeRig('owned', {}, 24);
    const { io, backend, clock } = rig;
    const openers: readonly (() => boolean)[] = [
      () => backend.openModelPicker(MODELS, 'zai/glm-5', () => {}),
      () => backend.openThinking(THINKINGS, 'medium', () => {}),
      () => backend.openPermissions(PERMS, 'workspace-write', APPROVAL, () => {}),
      () => backend.openThemes(THEMES, 'dark', () => {}),
      () => backend.openTuiModePicker(false, () => {}),
    ];
    for (const open of openers) {
      io.reset();
      expect(open()).toBe(true);
      rig.pump();
      clock.advance(2500);
      rig.pump();
      expect(io.bytes).not.toContain('待处置');
      expect(io.bytes).not.toContain('[ ! ]');
      io.emitInput('\x1b');
      clock.advance(50);
      rig.pump();
    }
    // 对照：待处置 confirm 浮层仍正常开启 `[ ! ] 待处置` 注意态
    clock.advance(1100); // 跨过前一枚 picker Esc 收层的 R94 1s 激活键守卫窗
    io.reset();
    const askP = backend.confirm('确认继续？');
    rig.pump();
    expect(io.bytes).toContain('待处置');
    io.emitInput('\x1b');
    clock.advance(50);
    rig.pump();
    expect(await askP).toBe(false);
  });

  it('owned picker 在场双向互斥：拒开 openDangerTierConfirm / openHelp / openSetupWizard；/permissions 选 danger 先收层再弹确认闸放行（乙 F2 / S2）', () => {
    const rig = makeModeRig('owned', {}, 24);
    const { io, backend, clock } = rig;
    expect(backend.openModelPicker(MODELS, 'zai/glm-5', () => {})).toBe(true);
    rig.pump();
    // picker 在场期间，全屏入口一律互斥拒绝
    expect(
      backend.openDangerTierConfirm(
        () => {},
        () => {},
        R03_POLICY,
      ),
    ).toBe(false);
    expect(backend.openHelp([])).toBe(false);
    expect(backend.openSetupWizard()).toBeNull();
    // 关掉 picker 后恢复可开
    io.emitInput('\x1b');
    clock.advance(50);
    rig.pump();

    // /permissions 选 danger → 先收层清 pickerHandle 再弹 DangerTierConfirm 照常放行，收口后焦点与光标复原
    let confirmed = 0;
    let cancelled = 0;
    expect(
      backend.openPermissions(PERMS, 'workspace-write', APPROVAL, (mode) => {
        if (mode === 'danger') {
          expect(
            backend.openDangerTierConfirm(
              () => (confirmed += 1),
              () => (cancelled += 1),
              R03_POLICY,
            ),
          ).toBe(true);
        }
      }),
    ).toBe(true);
    rig.pump();
    io.emitInput('3'); // 数字直达第 3 项 danger
    rig.pump();
    expect(stripAnsi(io.bytes)).toContain('启用无沙箱模式？');
    // 否定项排前：直接 Enter 取消
    io.emitInput('\r');
    rig.pump();
    expect(confirmed).toBe(0);
    expect(cancelled).toBe(1);
    expect(backend.lifecycle).toBe('running');
    // 关层后编辑器恢复聚焦可输入
    io.emitInput('ok');
    rig.pump();
    expect(draftTextOf(backend)).toBe('ok');
  });

  it('owned /theme 下移预览其他主题后 Esc 取消：themeChoice 与 themeRevision 零变化（乙 S2）', () => {
    const rig = makeModeRig('owned', { theme: 'dark' }, 24);
    const { io, backend, clock } = rig;
    const revOf = (): number => (backend as unknown as { themeRevision: number }).themeRevision;
    const revBefore = revOf();
    expect(backend.themeChoice).toBe('dark');
    const selected: string[] = [];
    expect(backend.openThemes(THEMES, 'dark', (name) => selected.push(name))).toBe(true);
    rig.pump();
    io.emitInput('\x1b[B'); // ↓ 移动高亮至 light（即时预览换色）
    rig.pump();
    expect(stripAnsi(io.bytes)).toContain('预览 · light');
    io.emitInput('\x1b'); // Esc 取消
    clock.advance(50);
    rig.pump();
    expect(selected).toEqual([]);
    expect(backend.themeChoice).toBe('dark');
    expect(revOf()).toBe(revBefore);
  });

  it('owned picker 在场 ctrl+c 只关层不中断在飞 run；collapseAltScreen / stop 释放句柄后可重开（乙 S2）', () => {
    const interrupted: string[] = [];
    const rig = makeModeRig('owned', { onInterrupt: (sid) => interrupted.push(sid) }, 24);
    const { io, backend } = rig;
    // 启动一轮在飞 run
    emit(backend, { type: 'agent_start' });
    rig.pump();
    expect(backend.openThinking(THINKINGS, 'off', () => {})).toBe(true);
    rig.pump();
    // ctrl+c 只关 picker，不中断在飞 run
    io.emitInput('\x03');
    rig.pump();
    expect(interrupted).toEqual([]);
    // 句柄已释放可立即重开
    expect(backend.openThinking(THINKINGS, 'off', () => {})).toBe(true);
    rig.pump();
    // collapseAltScreen 收口后可重开
    backend.collapseAltScreen();
    rig.pump();
    expect(backend.openThinking(THINKINGS, 'off', () => {})).toBe(true);
    rig.pump();
    // stop 收口无异常且释放句柄
    backend.stop();
    expect(backend.lifecycle).toBe('disposed');

    /* ==================================================================================================
     * Wave 3b 审批面板族回归锁（R41 / R145 / R146 / R147 / R148(a) / R143 ④）
     * ================================================================================================== */
  });
});

describe('Wave 3b 审批面板族（R41 / R145 / R146 / R147 / R148(a) / R143 ④）', () => {
  it('R145 ③④⑤：inline 下 ctrl+a 开 alt 屏「E X E C」无 `$ `、q 回审批弹层且面板仍在场、1049 往返恰一次、编辑器光标不动', async () => {
    const { io: io2, backend: b2, clock: c2, calls: calls2, pump: p2 } = makeInteractive({}, 24);
    io2.emitInput('hello');
    p2();
    c2.advance(1200);
    io2.bytes = '';
    const ask = b2.askApproval('s1', {
      summary: '执行命令',
      toolName: 'bash',
      toolCall: { callId: 'c1', toolName: 'bash', arguments: { command: 'echo "hello"\nnpm test' } },
    });
    p2();
    expect(stripAnsi(io2.bytes)).toContain('要运行下面的命令吗？');
    expect(stripAnsi(io2.bytes)).toContain('$ echo "hello"');

    // 审批模态期按 ctrl+a（0x01）：开 alt 屏「E X E C」，且编辑器光标不动（不触发行首移）
    io2.bytes = '';
    io2.emitInput('\x01');
    p2();
    const altEnterCount = (io2.bytes.match(/\x1b\[\?1049h/g) ?? []).length;
    expect(altEnterCount).toBe(1);
    const altPlain = stripAnsi(io2.bytes);
    expect(altPlain).toContain('E X E C');
    expect(altPlain).toContain('echo "hello"');
    expect(altPlain).not.toContain('$ echo "hello"'); // 全屏无 `$ ` 前缀

    // 按 q 退回审批弹层：1049l 恰一次，面板仍在场
    io2.bytes = '';
    io2.emitInput('q');
    p2();
    const altLeaveCount = (io2.bytes.match(/\x1b\[\?1049l/g) ?? []).length;
    expect(altLeaveCount).toBe(1);
    expect(stripAnsi(io2.bytes)).toContain('要运行下面的命令吗？');

    // 面板仍在场——单键 y 批准收场
    io2.emitInput('y');
    p2();
    await expect(ask).resolves.toBe('approve');

    // 确认编辑器光标仍在尾部（模态期 ctrl+a 未把光标移到行首）：追加 '!' 提交得到 'hello!'
    io2.emitInput('!\r');
    p2();
    expect(calls2.submitted).toEqual([['s1', 'hello!']]);
  });

  it('R145 ③：owned 模式下 ctrl+a 同屏换根开「E X E C」、esc 退回审批弹层面板仍在场（零 1049）', async () => {
    const rig = makeModeRig('owned', {}, 24);
    const ask = rig.backend.askApproval('s1', {
      summary: '执行命令',
      toolName: 'bash',
      toolCall: { callId: 'c-o', toolName: 'bash', arguments: { command: 'ls -la' } },
    });
    rig.pump();
    rig.io.bytes = '';
    rig.io.emitInput('\x01'); // ctrl+a
    rig.pump();
    expect(rig.io.bytes).not.toContain('\x1b[?1049h'); // owned 零 1049
    expect(stripAnsi(rig.io.bytes)).toContain('E X E C');

    rig.io.bytes = '';
    rig.io.emitInput('\x1b[27u'); // kitty esc 退回审批弹层
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).toContain('要运行下面的命令吗？');

    rig.io.emitInput('y');
    rig.pump();
    await expect(ask).resolves.toBe('approve');
  });

  it('R146 ①②③④：打字中审批到达延后 1s（后续字进编辑器、500ms 再键重置、1s 空闲后开层）；confirm 到达即开层不延后', async () => {
    const { io, backend, clock, calls, pump } = makeInteractive();
    io.emitInput('hello wor');
    pump();
    io.bytes = '';
    // 打字刚发生 → 审批到达应延后 1s，不立即开层
    const approval = backend.askApproval('s1', {
      summary: '运行测试',
      toolName: 'bash',
      toolCall: { callId: 'c-t', toolName: 'bash', arguments: { command: 'npm test' } },
    });
    pump();
    // ① 后续 'l' 进编辑器不被吞（修前红：面板已开吞掉 'l'）
    io.emitInput('l');
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('要运行下面的命令吗？');

    // ③ 推进 500ms 后再敲 'd' → 计时重置，再过 600ms 仍未满 1s 不开层
    clock.advance(500);
    io.emitInput('d');
    pump();
    clock.advance(600);
    expect(stripAnsi(io.bytes)).not.toContain('要运行下面的命令吗？');

    // ② 再推进 400ms（距末次键入满 1000ms）→ 审批弹层自动弹出
    clock.advance(400);
    expect(stripAnsi(io.bytes)).toContain('要运行下面的命令吗？');

    // 批准收场后按回车提交主草稿：完整 'hello world' 未被吞字
    io.emitInput('y');
    pump();
    await expect(approval).resolves.toBe('approve');
    io.emitInput('\r');
    pump();
    expect(calls.submitted).toEqual([['s1', 'hello world']]);

    // ④ confirm 到达即开层不延后（即使刚打字）
    io.emitInput('typing');
    pump();
    io.bytes = '';
    const conf = backend.confirm('立即确认？');
    pump();
    expect(stripAnsi(io.bytes)).toContain('立即确认？');
    io.emitInput('y');
    pump();
    await expect(conf).resolves.toBe(true);
  });

  it('R146 合流队列：流式期 + 打字中到达两件审批按 FIFO 排队，须流停 ∧ 打字空闲 ≥ 1s 才逐件弹出', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    // 开启流式输出
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'text', text: '正在输出流式内容...' }],
        stopReason: 'stop',
        timestamp: 1,
      },
    });
    pump();
    io.emitInput('draft');
    pump();
    io.bytes = '';

    const p1 = backend.askApproval('s1', {
      summary: '第一件',
      toolName: 'bash',
      toolCall: { callId: 'c1', toolName: 'bash', arguments: { command: 'echo FIRST' } },
    });
    const p2 = backend.askApproval('s1', {
      summary: '第二件',
      toolName: 'bash',
      toolCall: { callId: 'c2', toolName: 'bash', arguments: { command: 'echo SECOND' } },
    });
    pump();

    // 即使推进 1200ms 打字空闲满足，但流式仍在场 → 仍不弹出
    clock.advance(1200);
    expect(stripAnsi(io.bytes)).not.toContain('echo FIRST');

    // 关槽（流停）：两条件同满足 → 按 FIFO 先弹第一件
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: '正在输出流式内容...' }],
        usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 },
        stopReason: 'toolUse',
        timestamp: 2,
      },
    });
    pump();
    expect(stripAnsi(io.bytes)).toContain('echo FIRST');
    expect(stripAnsi(io.bytes)).not.toContain('echo SECOND');

    io.bytes = '';
    io.emitInput('y');
    pump();
    await expect(p1).resolves.toBe('approve');
    // 第一件落定后第二件按 FIFO 顶上
    expect(stripAnsi(io.bytes)).toContain('echo SECOND');
    clock.advance(1100); // 越过 R94 1s 激活键守卫窗（防连按 'y' 误批第二件审批）
    io.emitInput('y');
    pump();
    await expect(p2).resolves.toBe('approve');
  });

  it('R147 ①②③：他端答走静默关层（无「⏹ 已取消审批」，随后「✓ 已批准」在场）；真撤销仍写「⏹ 已取消审批」', async () => {
    const { io, backend, pump } = makeInteractive();
    let resolveOther!: (v: 'approve') => void;
    const otherBackend = {
      id: 'webui',
      capabilities: {
        notify: false,
        confirm: false,
        select: false,
        input: false,
        approval: true,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {},
      askApproval: () =>
        new Promise<'approve'>((resolve) => {
          resolveOther = resolve;
        }),
    };
    const ui = new UiCore(() => [backend as unknown as never, otherBackend as unknown as never], new AskQueue());
    io.bytes = '';
    const askP = ui.askApproval('s1', { summary: '写 /ws/a.ts', toolName: 'write' });
    pump();
    expect(stripAnsi(io.bytes)).toContain('要进行以下修改吗？');

    // 他端先答 approve → TUI 静默关层，字节不含「⏹ 已取消审批」
    io.bytes = '';
    resolveOther('approve');
    expect(await askP).toBe('approve');
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('⏹ 已取消审批');

    // ② 随后 approval/settled 落决策行「✓ 已批准」
    backend.appendApprovalDecisionLine({ decision: 'approve', summary: '写 /ws/a.ts' });
    pump();
    expect(stripAnsi(io.bytes)).toContain('✓ 已批准');

    // ③ 真撤销（外部 signal abort）仍写「⏹ 已取消审批」
    const ac = new AbortController();
    io.bytes = '';
    const p2 = ui.askApproval('s1', { summary: '删文件', toolName: 'write' }, { signal: ac.signal });
    pump();
    io.bytes = '';
    ac.abort();
    expect(await p2).toBe('cancel');
    pump();
    expect(stripAnsi(io.bytes)).toContain('⏹ 已取消审批');
  });

  it('R148(a)：异会话来源行 / 聚焦会话无来源行 / origin 线程行 + o 键跳转不打断 run / 无 origin 时 o 层内终局', async () => {
    const focused: string[] = [];
    const { io, backend, clock, calls, pump } = makeInteractive(
      {
        onFocusSession: (sid: string) => focused.push(sid),
        sessionTitleOf: (sid: string) => (sid === 'other-sess' ? '后台构建' : undefined),
      },
      24,
    );
    // 聚焦会话 ask → 无来源行
    io.bytes = '';
    const pFocused = backend.askApproval('s1', {
      summary: '执行',
      toolName: 'bash',
      toolCall: { callId: 'c1', toolName: 'bash', arguments: { command: 'ls' } },
    });
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('会话：');
    expect(stripAnsi(io.bytes)).not.toContain('查看线程');
    // 无 origin 时按 o 层内终局不触发切焦也不结算面板
    io.emitInput('o');
    pump();
    expect(focused).toEqual([]);
    io.emitInput('y');
    pump();
    await expect(pFocused).resolves.toBe('approve');

    // 异会话 ask → 含「会话：后台构建」
    clock.advance(1100); // 越过 R94 1s 激活键守卫窗
    io.bytes = '';
    const pOther = backend.askApproval('other-sess', {
      summary: '执行',
      toolName: 'bash',
      toolCall: { callId: 'c2', toolName: 'bash', arguments: { command: 'pwd' } },
    });
    pump();
    expect(stripAnsi(io.bytes)).toContain('会话：后台构建');
    io.emitInput('y');
    pump();
    await expect(pOther).resolves.toBe('approve');

    // 带 origin 的子代理 ask → 含「线程：研究员」与页脚「o 查看线程」，按 o 调 onFocusSession、关面板、不打断 run
    emit(backend, { type: 'agent_start' });
    io.bytes = '';
    const pOrigin = backend.askApproval(
      's1',
      {
        summary: '写笔记',
        toolName: 'write',
        origin: { jobName: '研究员', sessionId: 'child-42' },
      },
      { sourceLabel: '主会话 · 研究员 [子代理]' },
    );
    pump();
    const frame = stripAnsi(io.bytes);
    expect(frame).toContain('线程：研究员');
    expect(frame).toContain('会话：主会话 · 研究员 [子代理]');
    expect(frame).toContain('o 查看线程');

    io.emitInput('o');
    pump();
    expect(focused).toEqual(['child-42']);
    expect(calls.interrupted).toEqual([]); // run 不打断
    await expect(pOrigin).resolves.toBe('cancel');
  });

  it('R143 ④：审批队列 esc → 当前取消 + 排队清空 + 瞬时行含「含排队 N 件」+ run 不中断；问题卡条目不动', async () => {
    const { io, backend, calls, pump } = makeInteractive();
    emit(backend, { type: 'agent_start' });
    const a1 = backend.askApproval('s1', { summary: '审批一' });
    const a2 = backend.askApproval('s1', { summary: '审批二' });
    const q1 = backend.confirm('问题卡留存？');
    const a3 = backend.askApproval('s1', { summary: '审批三' });
    pump();

    io.bytes = '';
    io.emitInput('\x1b[27u'); // kitty esc
    pump();
    await expect(a1).resolves.toBe('cancel');
    await expect(a2).resolves.toBe('cancel');
    await expect(a3).resolves.toBe('cancel');
    expect(calls.interrupted).toEqual([]); // run 不中断
    expect(stripAnsi(io.bytes)).toContain('⏹ 已取消审批（含排队 2 件）');

    // 问题卡条目不动，自动顶上屏并可正常应答
    expect(stripAnsi(io.bytes)).toContain('问题卡留存？');
    io.emitInput('y');
    pump();
    await expect(q1).resolves.toBe(true);
  });

  it('R143 ④ 对照锁：列表内选中「取消」项只取消当前一件、后继审批顶上（不误清排队）；ctrl+c 清队同写「含排队 N 件」', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    const a1 = backend.askApproval('s1', { summary: '第一审批' });
    const a2 = backend.askApproval('s1', { summary: '第二审批' });
    const a3 = backend.askApproval('s1', { summary: '第三审批' });
    pump();
    // 列表内选中末项「取消」（↓↓↓ + Enter）：只取消 a1，a2 顶上
    io.bytes = '';
    io.emitInput('\x1b[B\x1b[B\r');
    pump();
    await expect(a1).resolves.toBe('cancel');
    expect(stripAnsi(io.bytes)).toContain('第二审批');
    expect(stripAnsi(io.bytes)).not.toContain('含排队');

    // ctrl+c 清空当前 a2 + 排队 a3：瞬时行含「含排队 1 件」
    clock.advance(1100);
    io.bytes = '';
    io.emitInput('\x03');
    pump();
    await expect(a2).resolves.toBe('cancel');
    await expect(a3).resolves.toBe('cancel');
    expect(stripAnsi(io.bytes)).toContain('⏹ 已取消审批（含排队 1 件）');
  });

  it('R146 边界：桌面通知不延后（打字中到达即入账）；延后队列首件计注意态；stop 清延后队零撤销行', async () => {
    const { io, backend, clock, pump } = makeInteractive(
      { desktopNotify: 'osc9', notifyCondition: 'always', notifyEnv: { TERM_PROGRAM: 'iTerm.app' } },
      24,
    );
    io.emitInput('typing');
    pump();
    io.bytes = '';
    const delayed = backend.askApproval('s1', { summary: '后台写', toolName: 'write' });
    pump();
    // 尚未过 1s：面板未开，但注意态已亮且桌面通知在合并窗内即发（不随弹层延后 1s）
    expect(stripAnsi(io.bytes)).not.toContain('要进行以下修改吗？');
    expect(io.bytes).toContain('[ ! ] 待处置');
    clock.advance(300); // < 1000ms，已过通知合并窗
    expect(io.bytes).toContain('等待审批：写入文件');

    // 会话关闭（stop）清空延后队列：静默 cancel、零「⏹ 已取消审批」撤销行
    io.bytes = '';
    backend.stop();
    await expect(delayed).resolves.toBe('cancel');
    expect(stripAnsi(io.bytes)).not.toContain('⏹ 已取消审批');
  });

  it('R148(a) 决策行线程后缀 + input 异会话来源行', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const p = backend.askApproval('s1', {
      approvalId: 'ap-thread-1',
      summary: '修改 config.ts',
      toolName: 'write',
      origin: { jobName: '重构子代理', sessionId: 'child-7' },
    });
    pump();
    io.emitInput('y');
    pump();
    await expect(p).resolves.toBe('approve');

    io.bytes = '';
    backend.appendApprovalDecisionLine({
      decision: 'approve',
      summary: '修改 config.ts',
      approvalId: 'ap-thread-1',
    });
    pump();
    expect(stripAnsi(io.bytes)).toContain('✓ 已批准 · 修改 config.ts · 线程：重构子代理');

    // input 异会话 sourceLabel 在问句之下呈现「会话：<label>」
    io.bytes = '';
    const inp = backend.input('请确认分支名', { sourceLabel: '发布线程' });
    pump();
    const plain = stripAnsi(io.bytes);
    expect(plain).toContain('请确认分支名');
    expect(plain).toContain('会话：发布线程');
    io.emitInput('main\r');
    pump();
    await expect(inp).resolves.toBe('main');
  });

  it('首轮冷读清偿 B-4：审批 A 开全屏期间排队审批 B abort 不关闭 A 全屏（inline / owned 双模式）', async () => {
    // 1. inline 模式
    const inline = makeInteractive({}, 24);
    const acB1 = new AbortController();
    const askA1 = inline.backend.askApproval('s1', {
      summary: '执行命令 A',
      toolName: 'bash',
      toolCall: { callId: 'a1', toolName: 'bash', arguments: { command: 'echo alpha' } },
    });
    const askB1 = inline.backend.askApproval(
      's1',
      {
        summary: '执行命令 B',
        toolName: 'bash',
        toolCall: { callId: 'b1', toolName: 'bash', arguments: { command: 'echo beta' } },
      },
      { signal: acB1.signal },
    );
    inline.pump();
    // 打开审批 A 的全屏查看器
    inline.io.bytes = '';
    inline.io.emitInput('\x01'); // ctrl+a
    inline.pump();
    expect(inline.io.bytes).toContain('\x1b[?1049h');
    expect(stripAnsi(inline.io.bytes)).toContain('E X E C');

    // 排队中的 B abort：不得发出 \x1b[?1049l 关闭 A 的全屏
    inline.io.bytes = '';
    acB1.abort();
    inline.pump();
    await expect(askB1).resolves.toBe('cancel');
    expect(inline.io.bytes).not.toContain('\x1b[?1049l');

    // 再按 q 退出全屏回到审批 A 并批准
    inline.io.bytes = '';
    inline.io.emitInput('q');
    inline.pump();
    expect(inline.io.bytes).toContain('\x1b[?1049l');
    inline.io.emitInput('y');
    inline.pump();
    await expect(askA1).resolves.toBe('approve');

    // 2. owned 模式
    const owned = makeModeRig('owned', {}, 24);
    const acB2 = new AbortController();
    const askA2 = owned.backend.askApproval('s1', {
      summary: '执行命令 A2',
      toolName: 'bash',
      toolCall: { callId: 'a2', toolName: 'bash', arguments: { command: 'echo alpha2' } },
    });
    const askB2 = owned.backend.askApproval(
      's1',
      {
        summary: '执行命令 B2',
        toolName: 'bash',
        toolCall: { callId: 'b2', toolName: 'bash', arguments: { command: 'echo beta2' } },
      },
      { signal: acB2.signal },
    );
    owned.pump();
    owned.io.bytes = '';
    owned.io.emitInput('\x01');
    owned.pump();
    expect(stripAnsi(owned.io.bytes)).toContain('E X E C');

    // 排队 B2 abort：owned 全屏视图仍在场（不退回审批面板）
    owned.io.bytes = '';
    acB2.abort();
    owned.pump();
    await expect(askB2).resolves.toBe('cancel');
    expect(stripAnsi(owned.io.bytes)).not.toContain('要运行下面的命令吗？');

    // 按 q 退回审批面板并批准 A2
    owned.io.bytes = '';
    owned.io.emitInput('q');
    owned.pump();
    expect(stripAnsi(owned.io.bytes)).toContain('要运行下面的命令吗？');
    owned.io.emitInput('y');
    owned.pump();
    await expect(askA2).resolves.toBe('approve');
  });

  it('首轮冷读清偿 B2：流式期审批入延后队后，onRepaint 切焦到空闲会话脱流即立即唤醒弹出不挂死', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    // 真实对话态：会话 s1 已有用户提问（emptyGuideOn = false）并进入流式输出
    backend.onRepaint(
      's1',
      [{ role: 'user', content: [{ type: 'text', text: '跑一下测试' }], timestamp: 1 } as never],
      null,
    );
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'text', text: '流式输出中…' }],
        stopReason: 'stop',
        timestamp: 2,
      },
    });
    pump();

    // 审批到达：因流式在场进入 delayedApprovals（不弹层）
    io.bytes = '';
    const delayed = backend.askApproval('s1', {
      summary: '运行测试',
      toolName: 'bash',
      toolCall: { callId: 'st-1', toolName: 'bash', arguments: { command: 'npm test' } },
    });
    pump();
    expect((backend as unknown as { delayedApprovals: unknown[] }).delayedApprovals).toHaveLength(1);
    expect(stripAnsi(io.bytes)).not.toContain('要运行下面的命令吗？');

    // 切焦到非空空闲会话 s2：onRepaint 清掉 streaming 槽，应立即唤醒延后审批弹出（修前永久挂死）
    io.bytes = '';
    backend.onRepaint(
      's2',
      [
        { role: 'user', content: [{ type: 'text', text: '旧问题' }], timestamp: 1 } as never,
        {
          role: 'assistant',
          content: [{ type: 'text', text: '旧回答' }],
          stopReason: 'stop',
          timestamp: 2,
        } as never,
      ],
      null,
    );
    expect((backend as unknown as { delayedApprovals: unknown[] }).delayedApprovals).toHaveLength(0);
    clock.advance(5000);
    expect(stripAnsi(io.bytes)).toContain('要运行下面的命令吗？');

    io.emitInput('y');
    pump();
    await expect(delayed).resolves.toBe('approve');
  });

  it('首轮冷读清偿 C2：R143 ④ cancelQueuedApprovals 按会话隔离（A1 按 esc 仅清同会话 A2，他会话 B1 保留继续弹出）', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const a1 = backend.askApproval('sess-A', {
      summary: 'A1 命令',
      toolName: 'bash',
      toolCall: { callId: 'a1', toolName: 'bash', arguments: { command: 'echo A1' } },
    });
    const a2 = backend.askApproval('sess-A', {
      summary: 'A2 命令',
      toolName: 'bash',
      toolCall: { callId: 'a2', toolName: 'bash', arguments: { command: 'echo A2' } },
    });
    const b1 = backend.askApproval('sess-B', {
      summary: 'B1 命令',
      toolName: 'bash',
      toolCall: { callId: 'b1', toolName: 'bash', arguments: { command: 'echo B1' } },
    });
    pump();
    expect(stripAnsi(io.bytes)).toContain('echo A1');

    // 在 A1 按 esc（kitty 轨直达）：仅清空同会话排队 A2（含排队 1 件），他会话 B1 保留并顶上弹出
    io.bytes = '';
    io.emitInput('\x1b[27u');
    pump();
    await expect(a1).resolves.toBe('cancel');
    await expect(a2).resolves.toBe('cancel');
    const afterEsc = stripAnsi(io.bytes);
    expect(afterEsc).toContain('⏹ 已取消审批（含排队 1 件）');
    expect(afterEsc).toContain('echo B1');

    // B1 仍可正常批准
    io.emitInput('y');
    pump();
    await expect(b1).resolves.toBe('approve');
  });

  it('首轮冷读清偿 C3：input 空白 sourceLabel 高度预算与渲染对称，不多占 2 行', async () => {
    const captureAskRows = (b: TuiBackend) => {
      let capturedAskRows = -1;
      const driver = (
        b as unknown as { driver: { setFixedLayout: (layout: { segments: { id: string; height: number }[] }) => void } }
      ).driver;
      const orig = driver.setFixedLayout.bind(driver);
      driver.setFixedLayout = (layout: { segments: { id: string; height: number }[] }) => {
        const askSeg = layout.segments.find((s) => s.id === 'ask');
        capturedAskRows = askSeg?.height ?? 0;
        orig(layout);
      };
      return {
        get rows() {
          return capturedAskRows;
        },
        restore() {
          driver.setFixedLayout = orig;
        },
      };
    };

    // 纯空白 sourceLabel：不渲染来源行，高度预算为 1 行
    const blankRig = makeInteractive({}, 24);
    const spyBlank = captureAskRows(blankRig.backend);
    const pBlank = blankRig.backend.input('输入分支', { sourceLabel: '   ' });
    blankRig.pump();
    expect(spyBlank.rows).toBe(1);
    spyBlank.restore();
    blankRig.io.emitInput('\x1b[27u');
    blankRig.pump();
    await expect(pBlank).resolves.toBe('');

    // 非空 sourceLabel：呈现「会话：<label>」+ 空行，高度预算为 3 行
    const labelRig = makeInteractive({}, 24);
    const spyLabel = captureAskRows(labelRig.backend);
    const pLabel = labelRig.backend.input('有来源', { sourceLabel: '发布线程' });
    labelRig.pump();
    expect(spyLabel.rows).toBe(3);
    spyLabel.restore();
    labelRig.io.emitInput('\x1b[27u');
    labelRig.pump();
    await expect(pLabel).resolves.toBe('');
  });

  it('首轮冷读清偿 C4：suspendMain 期间延后审批定时停表不误开层，resumeMain 复起后立即弹出', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    // 打字触发 1s 延后窗
    io.emitInput('draft');
    pump();
    const delayed = backend.askApproval('s1', {
      summary: '执行构建',
      toolName: 'bash',
      toolCall: { callId: 'sus-1', toolName: 'bash', arguments: { command: 'npm run build' } },
    });
    pump();

    // 1s 内挂起主屏（模拟打开外部编辑器或 ctrl+z 回 shell）
    backend.suspendMain('external-editor');
    io.bytes = '';
    clock.advance(2000); // 挂起期间越过 1s 到点：不得开层、不得写出审批面板
    expect(stripAnsi(io.bytes)).not.toContain('要运行下面的命令吗？');
    expect((backend as unknown as { askLayerOwner: unknown }).askLayerOwner).toBeNull();

    // 复起主屏：onDriverResumed 立即唤醒并弹出延后审批
    io.bytes = '';
    backend.resumeMain();
    pump();
    expect(stripAnsi(io.bytes)).toContain('要运行下面的命令吗？');

    io.emitInput('y');
    pump();
    await expect(delayed).resolves.toBe('approve');
  });

  it('首轮冷读清偿 N2：kitty 命名键 space 计入编辑器打字活动并延后审批 1s', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 24);
    const spaceKeyEvent = {
      kind: 'key' as const,
      key: 'space',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
      phase: 'press' as const,
    };
    expect(
      (
        backend as unknown as { isComposerActivityEvent: (ev: typeof spaceKeyEvent) => boolean }
      ).isComposerActivityEvent(spaceKeyEvent),
    ).toBe(true);
    // 走真实 routeEvent 路由命名键 space：同样应触发 1s 延后
    (backend as unknown as { routeEvent: (ev: typeof spaceKeyEvent) => void }).routeEvent(spaceKeyEvent);
    pump();
    io.bytes = '';
    const p = backend.askApproval('s1', {
      summary: '测试命令',
      toolName: 'bash',
      toolCall: { callId: 'sp-1', toolName: 'bash', arguments: { command: 'echo sp' } },
    });
    pump();
    expect(stripAnsi(io.bytes)).not.toContain('要运行下面的命令吗？');
    clock.advance(1000);
    expect(stripAnsi(io.bytes)).toContain('要运行下面的命令吗？');
    io.emitInput('y');
    pump();
    await expect(p).resolves.toBe('approve');
  });

  it('首轮冷读清偿 B1（后端侧）：approvalOriginNames 记录呈现会话并在 cancel / abort / 清队 / 决策落行后清空不泄漏', async () => {
    const { io, backend, pump } = makeInteractive({}, 24);
    const originMap = (backend as unknown as { approvalOriginNames: Map<string, unknown> }).approvalOriginNames;

    // 1. 批准 + 决策落行：wasApprovalPresentedIn 命中，落行后清空
    const p1 = backend.askApproval('s1', {
      approvalId: 'ap-leak-1',
      summary: '改 a.ts',
      toolName: 'write',
      origin: { jobName: '子甲', sessionId: 'child-1' },
    });
    pump();
    io.emitInput('y');
    pump();
    await expect(p1).resolves.toBe('approve');
    expect(backend.wasApprovalPresentedIn('ap-leak-1', 's1')).toBe(true);
    expect(backend.wasApprovalPresentedIn('ap-leak-1', 'other')).toBe(false);
    backend.appendApprovalDecisionLine({ decision: 'approve', summary: '改 a.ts', approvalId: 'ap-leak-1' });
    expect(originMap.has('ap-leak-1')).toBe(false);

    // 2. signal abort 取消：立即清空不泄漏
    const ac = new AbortController();
    const p2 = backend.askApproval(
      's1',
      {
        approvalId: 'ap-leak-2',
        summary: '改 b.ts',
        toolName: 'write',
        origin: { jobName: '子乙', sessionId: 'child-2' },
      },
      { signal: ac.signal },
    );
    pump();
    ac.abort();
    await expect(p2).resolves.toBe('cancel');
    expect(originMap.has('ap-leak-2')).toBe(false);

    // 3. 排队中被 esc 清队：当前与排队件均清空不泄漏
    const p3 = backend.askApproval('s1', {
      approvalId: 'ap-leak-3',
      summary: '改 c.ts',
      toolName: 'write',
      origin: { jobName: '子丙', sessionId: 'child-3' },
    });
    const p4 = backend.askApproval('s1', {
      approvalId: 'ap-leak-4',
      summary: '改 d.ts',
      toolName: 'write',
      origin: { jobName: '子丁', sessionId: 'child-4' },
    });
    pump();
    io.emitInput('\x1b[27u');
    pump();
    await expect(p3).resolves.toBe('cancel');
    await expect(p4).resolves.toBe('cancel');
    expect(originMap.size).toBe(0);
  });

  it('二轮乙 F1：R147 他端答走（outcome=answered）在屏与延后两态均保留 approvalOriginNames 供随后落行消费并清零', async () => {
    const { io, backend, clock, pump } = makeInteractive({}, 16);
    // 1. 在屏态：他端答走 abort({ outcome: 'answered' }) → 静默关层且保留簿记直到落行消费
    const ac1 = new AbortController();
    const p1 = backend.askApproval(
      's1',
      {
        approvalId: 'ap-else-1',
        summary: '改 a.ts',
        toolName: 'write',
        origin: { jobName: '远端甲', sessionId: 'child-1' },
      },
      { signal: ac1.signal },
    );
    pump();
    io.bytes = '';
    ac1.abort({ outcome: 'answered' });
    pump();
    await expect(p1).resolves.toBe('cancel');
    expect(stripAnsi(io.bytes)).not.toContain('已取消审批');
    expect(backend.wasApprovalPresentedIn('ap-else-1', 's1')).toBe(true); // 修前红：false（提前 delete）
    io.bytes = '';
    backend.appendApprovalDecisionLine({ decision: 'approve', summary: '改 a.ts', approvalId: 'ap-else-1' });
    pump();
    expect(stripAnsi(io.bytes)).toContain('线程：远端甲');
    expect(backend.wasApprovalPresentedIn('ap-else-1', 's1')).toBe(false); // 消费后清零

    // 2. 延后队列态：打字期入队 → 他端答走 abort({ outcome: 'answered' }) → 同样保留簿记直到落行消费
    io.emitInput('x');
    pump();
    const ac2 = new AbortController();
    const p2 = backend.askApproval(
      's1',
      {
        approvalId: 'ap-else-2',
        summary: '改 b.ts',
        toolName: 'write',
        origin: { jobName: '远端乙', sessionId: 'child-2' },
      },
      { signal: ac2.signal },
    );
    pump();
    clock.advance(200);
    ac2.abort({ outcome: 'answered' });
    await expect(p2).resolves.toBe('cancel');
    expect(backend.wasApprovalPresentedIn('ap-else-2', 's1')).toBe(true); // 修前红：false
    io.bytes = '';
    backend.appendApprovalDecisionLine({ decision: 'approve', summary: '改 b.ts', approvalId: 'ap-else-2' });
    pump();
    expect(stripAnsi(io.bytes)).toContain('线程：远端乙');
    expect(backend.wasApprovalPresentedIn('ap-else-2', 's1')).toBe(false);
  });
});

/* ---------------- Wave 3b R91：运行中任务退出确认 + 关闭期反馈（07 §4.1 L252） ---------------- */

describe('Wave 3b R91 退出序两件：运行中任务退出确认 + 关闭期反馈（07 §4.1 L252）', () => {
  /** 构造测试用运行中 Job 条目（状态可设 running / stopping / completed） */
  function jobRow(id: string, status: 'running' | 'stopping' | 'completed' = 'running') {
    return { id, name: `job-${id}`, kind: 'subagent' as const, owner: 's1', status, startedAt: 1 };
  }

  /** 向 backend 投递指定会话的代理事件（sessionId 可设非聚焦会话 s2） */
  function emitFor(backend: TuiBackend, sessionId: string, event: AgentEvent, focused = sessionId === 's1'): void {
    backend.onEnvelope({ sessionId, event }, focused);
  }

  it('两会话（A 聚焦空稿、B 在飞）+ 注入在飞计数柄 → ctrl+d → ConfirmPanel 在场且 B 未中断（修前红 = 直退）', () => {
    let backendRef!: TuiBackend;
    const rig = makeInteractive({
      countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
    });
    backendRef = rig.backend;
    emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
    rig.pump();
    rig.io.bytes = '';
    rig.io.emitInput('\x04'); // 空稿 ctrl+d
    rig.pump();
    expect(rig.calls.quit).toBe(0); // 修前红：直退 calls.quit === 1
    expect(rig.calls.interrupted).toEqual([]); // B 的 run 未中断
    expect(rig.io.bytes).toContain('退出并停止 1 个运行中任务？');
    expect(rig.io.bytes).toContain('留下');
    expect(rig.io.bytes).toContain('停止任务并退出');
    const stackTop = (rig.backend as unknown as { stack: { top: unknown } }).stack.top;
    expect(stackTop).toBeInstanceOf(ConfirmPanel);
  });

  it('确认面板在场：esc 与 ctrl+c 两路 → 面板收、仍在 TUI、B 仍跑（onQuit / onInterrupt 零调用）', () => {
    for (const cancelKey of ['esc', 'ctrl+c'] as const) {
      let backendRef!: TuiBackend;
      const rig = makeInteractive({
        countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
      });
      backendRef = rig.backend;
      emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
      rig.pump();
      rig.io.emitInput('\x04');
      rig.pump();
      expect(rig.calls.quit).toBe(0);

      rig.io.bytes = '';
      if (cancelKey === 'esc') {
        rig.io.emitInput('\x1b');
        escapePump(rig.clock);
      } else {
        rig.io.emitInput('\x03');
        rig.pump();
      }
      expect(rig.calls.quit).toBe(0);
      expect(rig.calls.interrupted).toEqual([]); // B 未中断
      expect((rig.backend as unknown as { stack: { size: number } }).stack.size).toBe(0); // 面板已收
      expect(rig.backend.otherRunningSessionCount('s1')).toBe(1); // B 仍在飞
      // 仍在 TUI：键盘输入正常回到编辑器
      rig.clock.advance(1100);
      rig.io.emitInput('hi');
      rig.pump();
      expect(draftTextOf(rig.backend)).toBe('hi');
    }
  });

  it('选默认首项「留下」→ 收面板不退；再次 ctrl+d → ↓ + Enter 选「停止任务并退出」→ 先出关闭帧再调 onQuit 恰一次', () => {
    let backendRef!: TuiBackend;
    let bytesAtQuit = '';
    const rig = makeInteractive({
      countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
      onQuit: () => {
        rig.calls.quit += 1;
        bytesAtQuit = rig.io.bytes;
      },
    });
    backendRef = rig.backend;
    emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
    rig.pump();

    // 首轮：直接 Enter（预选安全项「留下」）→ 留下不退出
    rig.io.emitInput('\x04');
    rig.pump();
    rig.io.emitInput('\r');
    rig.pump();
    expect(rig.calls.quit).toBe(0);
    expect((rig.backend as unknown as { stack: { size: number } }).stack.size).toBe(0);

    // 二轮：↓ + Enter 选「停止任务并退出」→ 关闭帧先落、onQuit 恰一次
    rig.clock.advance(1100);
    rig.io.emitInput('\x04');
    rig.pump();
    rig.io.bytes = '';
    rig.io.emitInput('\x1b[B'); // ↓ → 停止任务并退出
    rig.pump();
    rig.io.emitInput('\r');
    rig.pump();
    expect(rig.calls.quit).toBe(1);
    expect(bytesAtQuit).toContain('正在关闭…');
  });

  it('/exit 与 /quit 隐藏别名同走确认 + R94 激活键守卫同调（1s 内连发激活键吞、他键即解）', () => {
    for (const cmd of ['/exit', '/quit'] as const) {
      let backendRef!: TuiBackend;
      const rig = makeInteractive({
        countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
      });
      backendRef = rig.backend;
      emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
      rig.pump();
      rig.io.bytes = '';
      rig.io.emitInput(`${cmd}\r`);
      rig.pump();
      expect(rig.calls.quit).toBe(0); // 修前红：/exit /quit 直接 onQuit
      expect(rig.io.bytes).toContain('退出并停止 1 个运行中任务？');

      // R94 守卫同调：200ms 内连发 Enter 被守卫吞——不误选「留下」关面板
      rig.clock.advance(200);
      rig.io.emitInput('\r');
      rig.pump();
      expect((rig.backend as unknown as { stack: { size: number } }).stack.size).toBe(1);

      // 窗内按他键 ↓ 即解守卫并移到「停止任务并退出」，随后 Enter 正常确认退出
      rig.io.emitInput('\x1b[B');
      rig.pump();
      rig.io.emitInput('\r');
      rig.pump();
      expect(rig.calls.quit).toBe(1);
    }

    // ctrl+d 触发后 200ms 内连发 ctrl+d 同受 R94 守卫保护（面板不闪烁误关）
    let backendRef!: TuiBackend;
    const rig = makeInteractive({
      countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
    });
    backendRef = rig.backend;
    emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
    rig.pump();
    rig.io.emitInput('\x04');
    rig.pump();
    rig.clock.advance(200);
    rig.io.emitInput('\x04');
    rig.pump();
    expect((rig.backend as unknown as { stack: { size: number } }).stack.size).toBe(1);
    expect(rig.calls.quit).toBe(0);
  });

  it('单会话（含聚焦会话自身在飞 / 退避窗）无 Job + 注入柄 → 直退零确认；非聚焦会话仅在重试退避窗 → 出确认', () => {
    // 1) 聚焦会话自身在飞 → 零确认直退
    let backend1!: TuiBackend;
    const rig1 = makeInteractive({
      countRunningTasks: (focusedId) => backend1.otherRunningSessionCount(focusedId),
    });
    backend1 = rig1.backend;
    emitFor(rig1.backend, 's1', { type: 'agent_start' }, true);
    rig1.pump();
    rig1.io.bytes = '';
    rig1.io.emitInput('\x04');
    rig1.pump();
    expect(rig1.calls.quit).toBe(1);
    expect(rig1.io.bytes).not.toContain('退出并停止');

    // 2) 非聚焦会话在重试退避窗（agent_end failed + retry_wait_start）→ 触发确认
    let backend2!: TuiBackend;
    const rig2 = makeInteractive({
      countRunningTasks: (focusedId) => backend2.otherRunningSessionCount(focusedId),
    });
    backend2 = rig2.backend;
    emitFor(rig2.backend, 's2', { type: 'agent_start' }, false);
    emitFor(rig2.backend, 's2', { type: 'agent_end', status: 'failed' }, false);
    emitFor(rig2.backend, 's2', { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: 5000 }, false);
    rig2.pump();
    rig2.io.bytes = '';
    rig2.io.emitInput('\x04');
    rig2.pump();
    expect(rig2.calls.quit).toBe(0);
    expect(rig2.io.bytes).toContain('退出并停止 1 个运行中任务？');
  });

  it('Job running / stopping 而无他会话在飞 → 确认出且 N 含 Job；计数柄缺席 → 直退零确认', () => {
    const activeJobs = [jobRow('j1', 'running'), jobRow('j2', 'stopping'), jobRow('j3', 'completed')];
    const rigWithHandle = makeInteractive({
      jobs: { running: () => activeJobs, list: () => activeJobs },
      countRunningTasks: () => activeJobs.filter((j) => j.status === 'running' || j.status === 'stopping').length,
    });
    rigWithHandle.io.bytes = '';
    rigWithHandle.io.emitInput('\x04');
    rigWithHandle.pump();
    expect(rigWithHandle.calls.quit).toBe(0);
    expect(rigWithHandle.io.bytes).toContain('退出并停止 2 个运行中任务？');

    // 柄缺席（countRunningTasks undefined）→ 即使他会话在飞与 Job running 也直退零确认
    const rigNoHandle = makeInteractive({
      jobs: { running: () => activeJobs, list: () => activeJobs },
    });
    emitFor(rigNoHandle.backend, 's2', { type: 'agent_start' }, false);
    rigNoHandle.pump();
    rigNoHandle.io.bytes = '';
    rigNoHandle.io.emitInput('\x04');
    rigNoHandle.pump();
    expect(rigNoHandle.calls.quit).toBe(1);
    expect(rigNoHandle.io.bytes).not.toContain('退出并停止');
  });

  it('关闭期反馈：慢 closer + 空稿 ctrl+d → onQuit 调用前已同步写出一帧含「正在关闭…」、footer 教学行为空；随后按键零写出、不二次调 onQuit', () => {
    let bytesBeforeQuit = '';
    let footerHintAtQuit = '';
    const rig = makeInteractive({
      footer: FOOTER_RIG,
      onQuit: () => {
        rig.calls.quit += 1;
        // 慢 closer 语义：onQuit 时不立即调用 backend.stop()，停在关闭窗口
        bytesBeforeQuit = rig.io.bytes;
        footerHintAtQuit = (rig.backend as unknown as { footerHint: string }).footerHint;
      },
    });
    // 启动闲态下 footer 教学位在场（? 快捷键）
    expect((rig.backend as unknown as { footerHint: string }).footerHint).toBe('idle');
    rig.io.bytes = '';
    rig.io.emitInput('\x04'); // 注意：不调 pump()，校验「onQuit 调用前已同步写出」
    expect(rig.calls.quit).toBe(1);
    expect(bytesBeforeQuit).toContain('正在关闭…'); // 修前红：onQuit 前无关闭帧
    expect(footerHintAtQuit).toBe('off'); // footer 教学行为空
    expect(bytesBeforeQuit).not.toContain('快捷键');

    // 关闭帧后再按任意键（含 ctrl+d / ctrl+c / ctrl+z / 字符 / enter）零写出、不二次调 onQuit
    rig.io.bytes = '';
    rig.io.emitInput('\x04');
    rig.io.emitInput('\x03');
    rig.io.emitInput('\x1a');
    rig.io.emitInput('abc\r');
    rig.pump();
    expect(rig.io.bytes).toBe(''); // 零写出
    expect(rig.calls.quit).toBe(1); // 不二次调 onQuit
    expect(rig.calls.interrupted).toEqual([]);
    expect(rig.calls.submitted).toEqual([]);
    // showShutdownFeedback() 自身幂等（再调零写出）
    rig.backend.showShutdownFeedback();
    expect(rig.io.bytes).toBe('');
  });

  it('弹层（popup）或 ask（inputAsk / confirm 浮层）在场时退出 → 先收层再出关闭帧', async () => {
    // 1) inputAsk 在场 + 空稿 ctrl+d → 先收 ask（解析保守值 ''）再出关闭帧
    let bytesAtQuitAsk = '';
    const askRig = makeInteractive({
      footer: FOOTER_RIG,
      onQuit: () => {
        askRig.calls.quit += 1;
        bytesAtQuitAsk = askRig.io.bytes;
      },
    });
    const askPromise = askRig.backend.input('请输入口令');
    askRig.pump();
    askRig.io.bytes = '';
    askRig.io.emitInput('\x04');
    await expect(askPromise).resolves.toBe(''); // ask 先收
    expect(askRig.calls.quit).toBe(1);
    expect(bytesAtQuitAsk).toContain('正在关闭…');
    expect(bytesAtQuitAsk).not.toContain('请输入口令');
    expect((askRig.backend as unknown as { inputAsk: unknown }).inputAsk).toBeNull();

    // 2) confirm 浮层在场 + ctrl+d → 先收层（保守值 false）再出关闭帧
    let bytesAtQuitOverlay = '';
    const overlayRig = makeInteractive({
      footer: FOOTER_RIG,
      onQuit: () => {
        overlayRig.calls.quit += 1;
        bytesAtQuitOverlay = overlayRig.io.bytes;
      },
    });
    const confirmPromise = overlayRig.backend.confirm('确认执行？');
    overlayRig.pump();
    overlayRig.io.bytes = '';
    overlayRig.io.emitInput('\x04');
    await expect(confirmPromise).resolves.toBe(false);
    expect(overlayRig.calls.quit).toBe(1);
    expect(bytesAtQuitOverlay).toContain('正在关闭…');
    expect((overlayRig.backend as unknown as { stack: { size: number } }).stack.size).toBe(0);

    // 3) 补全弹层在场 + /exit → 先收弹层再出关闭帧
    let bytesAtQuitPopup = '';
    const popupRig = makeInteractive({
      footer: FOOTER_RIG,
      autocomplete: {
        commands: () => [{ label: '/exit', replacement: '/exit', detail: '退出' }],
      },
      onQuit: () => {
        popupRig.calls.quit += 1;
        bytesAtQuitPopup = popupRig.io.bytes;
      },
    });
    popupRig.io.emitInput('/ex');
    popupRig.clock.advance(50);
    expect((popupRig.backend as unknown as { popup: { visible: boolean } }).popup.visible).toBe(true);
    popupRig.io.bytes = '';
    popupRig.io.emitInput('it\r');
    expect(popupRig.calls.quit).toBe(1);
    expect((popupRig.backend as unknown as { popup: { visible: boolean } }).popup.visible).toBe(false);
    expect(bytesAtQuitPopup).toContain('正在关闭…');
  });

  it('闲态直退路径字节对拍：注入计数柄（返回 0）与柄缺席逐字节一致，且关闭帧之外零多余字节', () => {
    const withZero = makeInteractive({ footer: FOOTER_RIG, countRunningTasks: () => 0 });
    const withoutHandle = makeInteractive({ footer: FOOTER_RIG });
    const directFeedback = makeInteractive({ footer: FOOTER_RIG });

    withZero.io.bytes = '';
    withoutHandle.io.bytes = '';
    directFeedback.io.bytes = '';

    withZero.io.emitInput('\x04');
    withoutHandle.io.emitInput('\x04');
    directFeedback.backend.showShutdownFeedback();

    // 注入柄（N = 0）与柄缺席两路逐字节相等
    expect(withZero.io.bytes).toBe(withoutHandle.io.bytes);
    // 与单次 showShutdownFeedback() 逐字节相等（关闭帧之外零多余字节——无确认层、无多余重绘）
    expect(withZero.io.bytes).toBe(directFeedback.io.bytes);
    expect(withZero.io.bytes).toContain('正在关闭…');
    expect(withZero.io.bytes).not.toContain('退出并停止');
  });

  it.each(['inline', 'owned'] as const)(
    '双模式承载（%s）：运行中任务退出确认 + 关闭期反馈在两种屏幕模式下均成立',
    (mode) => {
      let backendRef!: TuiBackend;
      const rig = makeModeRig(
        mode,
        {
          footer: FOOTER_RIG,
          countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
        },
        24,
      );
      backendRef = rig.backend;
      emitFor(rig.backend, 's2', { type: 'agent_start' }, false);
      rig.pump();

      rig.io.bytes = '';
      rig.io.emitInput('\x04');
      rig.pump();
      expect(rig.calls.quit).toBe(0);
      expect(rig.io.bytes).toContain('退出并停止 1 个运行中任务？');

      // ctrl+c 收确认面板不中断、不退出
      rig.io.emitInput('\x03');
      rig.pump();
      expect(rig.calls.quit).toBe(0);
      expect(rig.calls.interrupted).toEqual([]);

      // 再按 ctrl+d → ↓ + Enter 确认 → 关闭帧 + onQuit 恰一次
      rig.clock.advance(1100);
      rig.io.emitInput('\x04');
      rig.pump();
      rig.io.bytes = '';
      rig.io.emitInput('\x1b[B');
      rig.pump();
      rig.io.emitInput('\r');
      rig.pump();
      expect(rig.calls.quit).toBe(1);
      expect(rig.io.bytes).toContain('正在关闭…');
    },
  );

  it('首轮冷读 BLOCK #1a：闲态空稿 ctrl+c（含不处理 onInterruptKey 的模态）走运行中任务退出确认与关闭期反馈，防连发二次 onQuit', () => {
    // 1) 他会话在飞 + 闲态空稿 ctrl+c → 弹退出确认、不直退；再按 ctrl+c 收确认留下、不误退
    let backendRef!: TuiBackend;
    const withRunning = makeInteractive({
      footer: FOOTER_RIG,
      countRunningTasks: (focusedId) => backendRef.otherRunningSessionCount(focusedId),
    });
    backendRef = withRunning.backend;
    emitFor(withRunning.backend, 's2', { type: 'agent_start' }, false);
    withRunning.pump();

    withRunning.io.bytes = '';
    withRunning.io.emitInput('\x03');
    withRunning.pump();
    expect(withRunning.calls.quit).toBe(0);
    expect(withRunning.io.bytes).toContain('退出并停止 1 个运行中任务？');

    // 确认面板在场时再按 ctrl+c → 仅收确认面板留下，不退不中断
    withRunning.io.emitInput('\x03');
    withRunning.pump();
    expect(withRunning.calls.quit).toBe(0);
    expect(withRunning.calls.interrupted).toEqual([]);
    expect((withRunning.backend as unknown as { stack: { size: number } }).stack.size).toBe(0);

    // 2) 无在飞任务 + 闲态空稿连发两次 ctrl+c → 同步落「正在关闭…」帧且仅调 onQuit 一次
    let bytesAtQuit = '';
    const idleRig = makeInteractive({
      footer: FOOTER_RIG,
      onQuit: () => {
        idleRig.calls.quit += 1;
        bytesAtQuit = idleRig.io.bytes;
      },
    });
    idleRig.io.bytes = '';
    idleRig.io.emitInput('\x03');
    idleRig.io.emitInput('\x03');
    expect(idleRig.calls.quit).toBe(1);
    expect(bytesAtQuit).toContain('正在关闭…');

    // 3) 栈顶模态不处理 onInterruptKey + 闲态 ctrl+c → 同样走退出确认，不绕开直退
    let modalBackendRef!: TuiBackend;
    const modalRig = makeInteractive({
      footer: FOOTER_RIG,
      countRunningTasks: (focusedId) => modalBackendRef.otherRunningSessionCount(focusedId),
    });
    modalBackendRef = modalRig.backend;
    emitFor(modalRig.backend, 's2', { type: 'agent_start' }, false);
    const silentModal: OverlayContent = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
    };
    (modalRig.backend as unknown as { stack: { open: (v: OverlayContent) => void } }).stack.open(silentModal);
    modalRig.pump();

    modalRig.io.bytes = '';
    modalRig.io.emitInput('\x03');
    modalRig.pump();
    expect(modalRig.calls.quit).toBe(0);
    expect(modalRig.io.bytes).toContain('退出并停止 1 个运行中任务？');
  });

  it.each(['inline', 'owned'] as const)(
    '首轮冷读 BLOCK #1b（%s）：/jobs 与 /sessions 副屏内按 ctrl+d 先收副屏再走退出确认与关闭期反馈',
    (mode) => {
      // 1) /jobs 副屏内 ctrl+d + 运行中任务在场 → 先收副屏，再弹退出确认、不直退
      let jobsBackendRef!: TuiBackend;
      const jobsRig = makeModeRig(
        mode,
        {
          footer: FOOTER_RIG,
          now: () => 65_000,
          jobs: {
            running: () => [
              { id: 'job-1', kind: 'subagent', name: '侦察', owner: 's1', status: 'running', startedAt: 60_000 },
            ],
            list: () => [
              { id: 'job-1', kind: 'subagent', name: '侦察', owner: 's1', status: 'running', startedAt: 60_000 },
            ],
          },
          countRunningTasks: (focusedId) => jobsBackendRef.otherRunningSessionCount(focusedId) + 1,
        },
        24,
      );
      jobsBackendRef = jobsRig.backend;
      expect(jobsRig.backend.openJobs()).toBe(true);
      jobsRig.pump();

      jobsRig.io.bytes = '';
      jobsRig.io.emitInput('\x04');
      jobsRig.pump();
      expect(jobsRig.calls.quit).toBe(0);
      expect(jobsRig.io.bytes).toContain('退出并停止 1 个运行中任务？');

      // 2) /sessions 副屏内 ctrl+d + 零运行中任务 → 先收副屏，同步落「正在关闭…」帧再调 onQuit 恰一次
      let bytesAtQuit = '';
      const sessionsRig = makeModeRig(
        mode,
        {
          footer: FOOTER_RIG,
          onQuit: () => {
            sessionsRig.calls.quit += 1;
            bytesAtQuit = sessionsRig.io.bytes;
          },
        },
        24,
      );
      const summary: UiSessionSummary = {
        id: 's1',
        title: '会话一',
        updatedAt: 2000,
        active: true,
      };
      expect(sessionsRig.backend.openSessions([summary], () => {})).toBe(true);
      sessionsRig.pump();

      sessionsRig.io.bytes = '';
      sessionsRig.io.emitInput('\x04');
      expect(sessionsRig.calls.quit).toBe(1);
      expect(bytesAtQuit).toContain('正在关闭…');
    },
  );

  it('首轮冷读 BLOCK #2：owned 模式下副屏在场 showShutdownFeedback() 渲染关闭帧，且带真实调度器按 ctrl+d 在 onQuit 入口已同步落盘', () => {
    // 1) owned 副屏（/help）在场直接调 showShutdownFeedback() → 副屏收口且无需 pump 即同步落「正在关闭…」
    const altRig = makeModeRig('owned', { footer: FOOTER_RIG }, 24);
    expect(altRig.backend.openHelp([{ name: 'exit', description: '退出 TUI' }])).toBe(true);
    altRig.pump();
    altRig.io.bytes = '';
    altRig.backend.showShutdownFeedback();
    expect(altRig.io.bytes).toContain('正在关闭…');

    // 2) owned 带真实异步调度器（ManualClock），空稿按 ctrl+d → onQuit 回调入口（pump 前）io.bytes 已同步含「正在关闭…」
    let bytesAtQuit = '';
    const syncRig = makeModeRig(
      'owned',
      {
        footer: FOOTER_RIG,
        onQuit: () => {
          syncRig.calls.quit += 1;
          bytesAtQuit = syncRig.io.bytes;
        },
      },
      24,
    );
    syncRig.io.bytes = '';
    syncRig.io.emitInput('\x04');
    expect(syncRig.calls.quit).toBe(1);
    expect(bytesAtQuit).toContain('正在关闭…');
  });

  it('首轮冷读 BLOCK #3：2 层自关层视图 [A, B] 与 owned [A, fullWrapper] 调 showShutdownFeedback() 后 stack.size === 0 且渲染「正在关闭…」', () => {
    // 1) 2 层自关层视图 [SelectPanel A, ConfirmPanel B]（两者 onFinish 均调 handle.close()）
    const twoLayerRig = makeInteractive({ footer: FOOTER_RIG }, 24);
    const stackRef = (
      twoLayerRig.backend as unknown as {
        stack: { open: (v: OverlayContent) => { close: () => void }; readonly size: number };
      }
    ).stack;
    const panelA = new SelectPanel({ options: [{ value: 'a', label: '选项甲' }] });
    const handleA = stackRef.open(panelA);
    panelA.onFinish = () => handleA.close();
    const panelB = new ConfirmPanel({ message: '子确认？' });
    const handleB = stackRef.open(panelB);
    panelB.onFinish = () => handleB.close();
    twoLayerRig.pump();
    expect(stackRef.size).toBe(2);

    twoLayerRig.io.bytes = '';
    twoLayerRig.backend.showShutdownFeedback();
    expect(stackRef.size).toBe(0);
    expect(twoLayerRig.io.bytes).toContain('正在关闭…');
    expect(twoLayerRig.io.bytes).not.toContain('选项甲');

    // 2) owned 模式下 [A, fullWrapper]（底部视图 A 之上再开 /help 副屏）
    const ownedStackRig = makeModeRig('owned', { footer: FOOTER_RIG }, 24);
    const ownedStack = (
      ownedStackRig.backend as unknown as {
        stack: { open: (v: OverlayContent) => { close: () => void }; readonly size: number };
      }
    ).stack;
    const baseView = new SelectPanel({ options: [{ value: 'x', label: '底层选项' }] });
    const baseHandle = ownedStack.open(baseView);
    baseView.onFinish = () => baseHandle.close();
    expect(ownedStackRig.backend.openHelp([{ name: 'exit', description: '退出 TUI' }])).toBe(true);
    ownedStackRig.pump();
    expect(ownedStack.size).toBe(2);

    ownedStackRig.io.bytes = '';
    ownedStackRig.backend.showShutdownFeedback();
    expect(ownedStack.size).toBe(0);
    expect(ownedStackRig.io.bytes).toContain('正在关闭…');
    expect(ownedStackRig.io.bytes).not.toContain('底层选项');
  });
});

describe('Phase 0 P0-3 / P0-4 / P0-5 / P0-10：去空转、flush 几何先行合帧、R107 去冗余帧与 owned taskRows', () => {
  it('P0-3：streamTailHidden === true 且无释放积压时 tick() 零固定区写出且零 setFixedLayout 调用', () => {
    const { io, backend, clock, pump } = makeInteractive({}, 16);
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    // ≤ 10 列短正文走慢流直出，队列即空无游标积压
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('流式正文') });
    pump();

    const probe = backend as unknown as {
      taskLine: { readonly isBusy: boolean; readonly isStreamTailHidden: boolean };
      driver: { setFixedLayout: (...args: unknown[]) => void };
    };
    expect(probe.taskLine.isBusy).toBe(true);
    expect(probe.taskLine.isStreamTailHidden).toBe(true);

    let setFixedCalls = 0;
    const origSetFixed = probe.driver.setFixedLayout.bind(probe.driver);
    probe.driver.setFixedLayout = (...args: unknown[]) => {
      setFixedCalls += 1;
      origSetFixed(...args);
    };
    io.reset();
    // 连续 5 个 tick 周期（覆盖 32ms/80ms 节拍）：零写出且零 setFixedLayout（防被 P0-1 零 diff 短路掩蔽）
    for (let i = 0; i < 5; i++) {
      backend.tick();
      clock.advance(40);
    }
    expect(setFixedCalls).toBe(0);
    expect(io.frames).toHaveLength(0);

    // 对照（随 R80 槽内单调锁 L220 ⑦ 迁移）：新消息槽纯思考期 streamTailHidden 为 false，
    // tick 经 taskLine.onChange 照常驱动固定区更新
    emit(backend, { type: 'message_end', message: assistantMsg('流式正文') });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '思考中' }],
        timestamp: 2,
      },
    });
    pump();
    expect(probe.taskLine.isStreamTailHidden).toBe(false);
    setFixedCalls = 0;
    backend.tick();
    pump();
    expect(setFixedCalls).toBeGreaterThan(0);
  });

  it('P0-4：flush 同帧兼有 needFixed（增高）与 present 时先 setFixed 再按新区底写正文，合为单次 io.write 与单对 DEC 2026', () => {
    const { io, backend, pump } = makeInteractive({}, 14);
    const probe = backend as unknown as {
      driver: {
        setFixedLayout: (...args: unknown[]) => void;
        present: (...args: unknown[]) => void;
      };
    };
    const order: string[] = [];
    const origSetFixed = probe.driver.setFixedLayout.bind(probe.driver);
    const origPresent = probe.driver.present.bind(probe.driver);
    probe.driver.setFixedLayout = (...args: unknown[]) => {
      order.push('setFixedLayout');
      origSetFixed(...args);
    };
    probe.driver.present = (...args: unknown[]) => {
      order.push('present');
      origPresent(...args);
    };

    order.length = 0;
    // 同帧兼有固定区增高（开 confirm 面板）+ 正文落地（user message_end）
    const p = backend.confirm('同帧增高？');
    emit(backend, { type: 'message_end', message: { role: 'user', content: '同帧正文', timestamp: 1 } });
    // 清空 confirm 开层时的同步 OSC 0 标题帧，精准观测 flush() 单次原子落盘
    io.reset();
    pump();

    expect(order).toEqual(['setFixedLayout', 'present']); // 先定几何再写正文，单帧只画一次固定区
    expect(io.frames).toHaveLength(1); // 外层 withFrame 合并为单次 io.write
    const frame = io.frames[0]!;
    expect(frame.split('\x1b[?2026h').length - 1).toBe(1);
    expect(frame.split('\x1b[?2026l').length - 1).toBe(1);
    expect(frame).toContain('同帧正文');
    expect(frame).toContain('同帧增高？');
    io.emitInput('\r');
    pump();
    void p;
  });

  it('P0-5：R107 authoritativeRepaint 后跳过同轮冗余 enqueuePresent，且 message_end 后续收口（usage / 忙闲态）照常执行', () => {
    const { io, backend, clock, pump } = makeInteractive({}, 14);
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_start', role: 'assistant' });
    emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('见 [foo][1] 说明\n') });
    pump();
    emit(backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg('见 [foo][1] 说明\n\n[1]: https://e.com/one\n'),
    });
    clock.advance(96); // 轨道 B 放完第二条新增两行，队列排空后再测 message_end 同轮 R107 去冗余 present

    const probe = backend as unknown as {
      driver: {
        repaint: (...args: unknown[]) => void;
        present: (...args: unknown[]) => void;
      };
    };
    let repaintCalls = 0;
    let presentCalls = 0;
    const origRepaint = probe.driver.repaint.bind(probe.driver);
    const origPresent = probe.driver.present.bind(probe.driver);
    probe.driver.repaint = (...args: unknown[]) => {
      repaintCalls += 1;
      origRepaint(...args);
    };
    probe.driver.present = (...args: unknown[]) => {
      presentCalls += 1;
      origPresent(...args);
    };

    io.reset();
    emit(backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: '见 [foo][1] 说明\n\n[1]: https://e.com/one\n' }],
        usage: {
          input: 12,
          output: 34,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 46,
          cost: { input: 0, output: 0, total: 0 },
        },
        timestamp: 2,
      },
    });
    pump();

    expect(repaintCalls).toBe(1); // R107 权威重建执行 1 次
    expect(presentCalls).toBe(0); // 跳过同轮冗余 present
    expect(io.bytes).toContain('\x1b[3J');
    expect(io.bytes).toMatch(/\x1b\]8;;https:\/\/e\.com\/one\x1b\\foo\x1b\]8;;\x1b\\/);

    // 确认未误用提前 return：message_end 后续 applyFocusedEvent（pendingUsage）照常执行，turn_end 落账正确
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    expect(backend.usageView.input).toBe(12);
    expect(backend.usageView.output).toBe(34);
  });

  it('P0-10：owned layoutOwnedFixed 在任务行携详情行（taskRows > 1）时按 taskRows 渲染不截断', () => {
    // 纯函数锁：taskWanted=3（1 头行 + 2 详情行）时 task 段高必为 3 而非硬编码 1
    const res = layoutFixed(
      measureBase({
        rows: 24,
        editorMeasure: 5,
        editorContentRows: 3,
        taskWanted: 3,
        owned: { views: [], editorReplaced: false, maxTotalRows: 16 },
      }),
    );
    const taskSeg = res.layout.segments.find((s) => s.id === 'task');
    expect(taskSeg?.height).toBe(3);
    expect(res.layout.total).toBeLessThanOrEqual(16);

    // 端到端 owned 驱动锁：任务行携详情行（态① 组件供数位直驱——思考供数位已于
    // 2026-12-09 律一退役）→ taskRows = 2，详情行真实呈现不截断
    const rig = makeModeRig('owned', {}, 24);
    const probe = probeLayout(rig.backend);
    emit(rig.backend, { type: 'agent_start' });
    (rig.backend as unknown as { taskLine: { setDetailsText(text: string): void } }).taskLine.setDetailsText(
      '第二步检查详情行截断。',
    );
    rig.pump();
    expect(probe.seen.at(-1)!.heights.task).toBe(2);
    expect(seen(rig.io.bytes)).toContain('第二步检查详情行截断');
  });
});

/* ==================================================================================================
 * 宿主写盘 I/O 异常收敛律连带（2026-12-09 规范先行——07 篇 L322 行尾批注）：/skills 开关写盘折面的
 * 编排层包装层——onToggle 契约扩为返回写盘结果，'failed' 由编排层走面板自身收层路（closeWithSummary）
 * 后发 error；坏形拒写留层（宿主自发 warn——不对称登记）
 * ================================================================================================== */

describe('宿主写盘 I/O 异常收敛律连带：/skills 开关视图 onToggle 写盘折面（编排层包装层）', () => {
  const ENTRIES: readonly SkillToggleEntry[] = [
    { name: 'alpha', displayName: 'alpha', description: '代码审查', baseDir: '/s/alpha', enabled: true },
    {
      name: 'beta',
      displayName: 'beta',
      description: '隐藏件',
      baseDir: '/s/beta',
      enabled: false,
      authorHidden: true,
    },
  ];
  const FAILURE = '技能开关本次运行内已生效，但未保存：settings.json 写入失败（临时文件被占用）';

  /** 开菜单 → ↓ enter 进开关视图（两模式同一脚本） */
  const openToggleView = (
    rig: ReturnType<typeof makeModeRig>,
    onToggle: () => SkillsToggleWriteResult | void,
  ): void => {
    expect(rig.backend.openSkillsMenu({ toggles: ENTRIES, onToggle })).toBe(true);
    rig.pump();
    rig.io.emitInput('\x1b[B');
    rig.io.emitInput('\r');
    rig.pump();
    expect(seen(rig.io.bytes)).toContain('技能开或关');
    expect(rig.backend.hasProtectedUiState()).toBe(true);
  };

  describe.each<ScreenMode>(['inline', 'owned'])('[%s]', (mode) => {
    it('【修前红】onToggle 返 failed：面板走自身收层路（摘要行照出）后发 error 带因——收层先于回执（开层期回执不可见、收层后可见）', () => {
      const rig = makeModeRig(mode, {}, 24);
      openToggleView(rig, () => ({ status: 'failed', reason: '临时文件被占用' }));
      rig.io.reset();
      rig.io.emitInput(' '); // 翻转 alpha → 宿主写盘折 failed
      rig.pump();
      // 收层：面板不在场（inline = 1049 往返；owned = 同屏换根零 1049）
      expect(rig.backend.hasProtectedUiState()).toBe(false);
      if (mode === 'inline') expect(countOf(rig.io.bytes, '\x1b[?1049l')).toBe(1);
      else expect(rig.io.bytes).not.toContain('\x1b[?1049');
      // 摘要行照出 + error 回执在收层之后（屏上次序：摘要先于 error）
      const frame = seen(rig.io.bytes);
      expect(frame).toContain('已禁用 1 个技能');
      expect(frame).toContain(FAILURE);
      expect(frame.indexOf('已禁用 1 个技能')).toBeLessThan(frame.indexOf(FAILURE));
    });
  });

  it('留层形不变量：onToggle 返 rejected / written / void——面板留层、零 error 回执（坏形 warn 由宿主自发——不对称登记）', () => {
    for (const outcome of ['rejected', 'written', undefined] as const) {
      const rig = makeModeRig('inline', {}, 24);
      openToggleView(rig, () => outcome);
      rig.io.reset();
      rig.io.emitInput(' ');
      rig.pump();
      expect(rig.backend.hasProtectedUiState()).toBe(true); // 留层
      expect(seen(rig.io.bytes)).not.toContain('未保存');
      expect(rig.io.bytes).not.toContain('\x1b[?1049l');
    }
  });
});

/* ==================================================================================================
 * 宿主写盘 I/O 异常收敛律连带⑤（2026-12-09 规范先行——07 篇 L322 行尾批注）：延后审批晋升路在
 * presentApprovalRequest 内 signal 已中止早退之后、openAskLayer 之前补 collapseAltScreen()——
 * owned 下在场的 full 视图 / picker 先收，否则审批层成为不可见的栈顶层并独占键面
 * ================================================================================================== */

describe('宿主写盘 I/O 异常收敛律连带⑤：延后审批晋升路先收在场 full 视图（presentApprovalRequest 补 collapseAltScreen）', () => {
  it('【修前红】owned 下 full 视图在场（/help）→ 打字延后一件审批 → 到点 → 视图已收、屏上有审批面板文本且审批层可见恰一层 → 按键结算值与所见一致（先断言屏上有审批文本再按键）', async () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 24);
    const { io, backend } = rig;
    rig.pump();
    io.emitInput('draft'); // 主编辑器打字活动——其后 1s 内到达的审批进延后队列（R146）
    rig.pump();
    expect(backend.openHelp([])).toBe(true); // owned：同屏换根开 full 视图
    rig.pump();
    expect(seen(io.bytes)).toContain('命令与键位帮助');
    io.reset();
    const ask = backend.askApproval('s1', {
      summary: '执行命令',
      toolName: 'bash',
      toolCall: { callId: 'c-promote', toolName: 'bash', arguments: { command: 'echo PROMOTE_LOCK' } },
    });
    rig.pump();
    // 延后期内：帮助页在场、审批未上屏（栈 = [full 包装器]）
    expect(backend.hasProtectedUiState()).toBe(true);
    expect(seen(io.bytes)).not.toContain('要运行下面的命令吗？');
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(1);
    // 到点（打字空闲满 1s）→ 延后队首晋升
    io.reset();
    rig.clock.advance(1100);
    rig.pump();
    // 修前红：审批层叠在 full 视图之下不可见——屏上是帮助页而无审批面板文本，stack.size === 2；
    // 在场按键（y）会结算一条从未看见的审批
    const frame = seen(io.bytes);
    expect(frame).toContain('要运行下面的命令吗？'); // 先断言屏上有审批面板文本
    expect(frame).toContain('echo PROMOTE_LOCK');
    expect(frame).not.toContain('命令与键位帮助'); // full 视图已收——帮助页文本不再上屏
    expect((backend as unknown as { driver: { fullOpen: boolean } }).driver.fullOpen).toBe(false); // full 视图已收
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(1); // 审批层可见恰一层
    expect(backend.hasProtectedUiState()).toBe(true);
    // 审批只经已可见的层面板结算：单键 y → approve（结算值与所见一致）
    io.emitInput('y');
    rig.pump();
    await expect(ask).resolves.toBe('approve');
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(0);
    expect(backend.hasProtectedUiState()).toBe(false);
    // 帮助页已被收（晋升前收层）——主屏 composer 回场可继续输入
    io.emitInput('x');
    rig.pump();
    expect(draftTextOf(backend)).toBe('draftx');
  });

  it('对照（inline）：延后审批晋升时无副屏可达（挂起期不晋升）——收屏钩零副作用、审批照常上屏', async () => {
    const rig = makeModeRig('inline', { footer: FOOTER_RIG }, 24);
    const { io, backend } = rig;
    rig.pump();
    io.emitInput('draft');
    rig.pump();
    io.reset();
    const ask = backend.askApproval('s1', {
      summary: '执行命令',
      toolName: 'bash',
      toolCall: { callId: 'c-inline', toolName: 'bash', arguments: { command: 'echo INLINE_LOCK' } },
    });
    rig.pump();
    expect(seen(io.bytes)).not.toContain('要运行下面的命令吗？');
    rig.clock.advance(1100);
    rig.pump();
    expect(seen(io.bytes)).toContain('echo INLINE_LOCK');
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(1);
    io.emitInput('y');
    rig.pump();
    await expect(ask).resolves.toBe('approve');
  });

  it('【修前红·picker 半边】owned 下底部区 picker 在场（/model）→ 打字延后一件审批 → 到点 → picker 已收、屏上有审批面板文本且审批层可见恰一层 → 按键结算值与所见一致', async () => {
    const rig = makeModeRig('owned', { footer: FOOTER_RIG }, 24);
    const { io, backend } = rig;
    rig.pump();
    io.emitInput('draft');
    rig.pump();
    expect(backend.openModelPicker([{ spec: 'p/m1', provider: 'p', model: 'm1' }], 'p/m1', () => {})).toBe(true); // owned：入底部区视图栈
    rig.pump();
    expect(seen(io.bytes)).toContain('切换模型');
    expect((backend as unknown as { pickerHandle: unknown }).pickerHandle).not.toBeNull();
    io.reset();
    const ask = backend.askApproval('s1', {
      summary: '执行命令',
      toolName: 'bash',
      toolCall: { callId: 'c-picker', toolName: 'bash', arguments: { command: 'echo PICKER_LOCK' } },
    });
    rig.pump();
    expect(seen(io.bytes)).not.toContain('要运行下面的命令吗？');
    rig.clock.advance(1100);
    rig.pump();
    // 修前红：picker 未收——审批层叠在 picker 之上不可见（stack.size === 2）
    const frame = seen(io.bytes);
    expect(frame).toContain('要运行下面的命令吗？');
    expect(frame).toContain('echo PICKER_LOCK');
    expect((backend as unknown as { pickerHandle: unknown }).pickerHandle).toBeNull(); // picker 已收
    expect((backend as unknown as { pickerView: unknown }).pickerView).toBeNull();
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(1); // 审批层可见恰一层
    io.emitInput('y');
    rig.pump();
    await expect(ask).resolves.toBe('approve');
    expect((backend as unknown as { stack: { size: number } }).stack.size).toBe(0);
  });
});

/* ================= token 计数一律紧凑形（07 篇 L278 批注 2026-12-09——活读数位定宽律 ①′） ================= */

describe('token 计数一律紧凑形（07 篇 L278 批注 2026-12-09——回执 / 累计槽 / 本轮尾段 / 上下文槽已用值）', () => {
  /** 定制 output 的 assistant 消息（本轮 N 的真值读数取 output——与 usageMsg 同律） */
  const outputMsg = (output: number): AgentMessage => ({
    role: 'assistant',
    content: [{ type: 'text', text: '答' }],
    usage: { input: 50, output, cacheRead: 0, cacheWrite: 0, totalTokens: output + 50 },
    stopReason: 'stop',
    timestamp: 1,
  });
  const contextFooter = { modelLabel: 'm', cwdLabel: () => 'w' } as const;

  it('【修前红】轮末成功回执「✓ 用量」取紧凑形、头符钉住（12345 → 12.3K；修前千位分组「12,345」）', () => {
    const { io, backend } = makeBackend();
    emit(backend, { type: 'agent_start' });
    emit(backend, { type: 'message_end', message: usageMsg(12_345) });
    emit(backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    io.bytes = '';
    emit(backend, { type: 'agent_end', status: 'completed' });
    expect(io.bytes).toContain('✓ 用量 12.3K'); // 头符与用量同串（误删 ✓ 即红）
    expect(io.bytes).not.toContain('✓ 用量 12,345');
  });

  it('【修前红】累计槽取紧凑形 + 定宽形（28,398 → 28.4K 不补 / 1,100 → ` 1.1K` 补 1 / 999,499 → 999K 不补 / 999,500 → `   1M` 补 3）', () => {
    const cases: readonly (readonly [number, string])[] = [
      [28_398, '累计 28.4K'],
      [1_100, '累计  1.1K'],
      [999_499, '累计 999K'],
      [999_500, '累计    1M'],
    ];
    for (const [spent, text] of cases) {
      const { io, backend } = makeBackend({
        footer: { tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读' }), sessionSpent: () => spent },
      });
      emit(backend, { type: 'agent_start' });
      emit(backend, { type: 'agent_end', status: 'completed' });
      expect(io.bytes, `spent=${spent}`).toContain(text);
      expect(io.bytes, `spent=${spent} 零千位分组形`).not.toMatch(/累计\s+[\d,]+,\d/);
    }
  });

  it('【修前红】任务行「本轮」尾段与 R80 行 1 尾注同供数器同读数——取定宽形（12,345 → 12.3K；12,000 → `   12K`）', () => {
    // 任务行尾段：message_end 真值收口后的工具相位（与既有「忙态任务行拼本轮段」用例同流程）
    const task = makeInteractive({
      sessionId: 's1',
      footer: { tiers: () => ({ mode: 'Auto', thinking: '思考高', sandbox: '只读' }) },
    });
    emit(task.backend, { type: 'agent_start' });
    emit(task.backend, { type: 'message_start', role: 'assistant' });
    emit(task.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('答') });
    emit(task.backend, { type: 'message_end', message: outputMsg(12_345) });
    emit(task.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    task.clock.advance(1);
    task.io.bytes = '';
    emit(task.backend, { type: 'tool_execution_start', toolCallId: 't1', name: 'grep', arguments: {} });
    task.clock.advance(1);
    expect(stripAnsi(task.io.bytes)).toContain('⚙ 搜索文本 … · 本轮 12.3K');
    expect(stripAnsi(task.io.bytes)).not.toContain('12,345');
    // R80 行 1 尾注：流式文本尾行落屏后任务行隐藏——估值 12,345 / 12,000 CJK 字 → 本轮 12.3K / 12K（去尾零致 3 列 → 补 2）
    for (const [tokens, text] of [
      [12_345, '本轮 12.3K'],
      [12_000, '本轮   12K'],
    ] as const) {
      const { io, backend } = makeBackend({ sessionId: 's2', footer: contextFooter });
      emit(backend, { type: 'agent_start' });
      emit(backend, { type: 'message_start', role: 'assistant' });
      io.bytes = '';
      emit(backend, { type: 'message_update', role: 'assistant', partial: assistantMsg('字'.repeat(tokens)) });
      expect(stripAnsi(io.bytes), `tokens=${tokens}`).toContain(text);
    }
  });

  it('【修前红】上下文槽已用值取定宽形——其后 ` / <max> · 剩 N%` 不随已用值横移；舍入后 ≥ 3 位段不补位；二件套同取', () => {
    const { io, backend } = makeBackend({ sessionId: SESSION, footer: contextFooter });
    emit(backend, { type: 'context_usage', usedTokens: 1_100, maxTokens: 1_000_000 });
    expect(io.bytes).toContain('上下文  1.1K / 1M · 剩 100%'); // 修前裸紧凑形「上下文 1.1K」（1.1K 去尾零致 4 列）
    io.bytes = '';
    emit(backend, { type: 'context_usage', usedTokens: 384_000, maxTokens: 1_000_000 });
    expect(io.bytes).toContain('上下文 384K / 1M · 剩 62%'); // `100K`–`999K` 段整段 4 列——逐字不变
    io.bytes = '';
    emit(backend, { type: 'context_usage', usedTokens: 1_100 }); // 二件套（maxTokens 缺席）
    expect(io.bytes).toContain('上下文  1.1K');
    expect(io.bytes).not.toContain(' · 剩');
  });

  it('供数器直锁：turnTokensTextNow（现算腿——轨道 A 显示缓存的供数位）= `本轮 ` + 定宽读数（位宽按 ①′ 参考规则对拍——<1K 档 3 列 / 舍入后 < 3 位段 5 列 / 舍入后 ≥ 3 位段 4 列）', () => {
    const { backend } = makeBackend({ footer: contextFooter });
    // 估值器以可控替身直替（白盒）：本锁只锁供数器的格式与位宽——估值器本体另有既有锁
    // （「本轮 N 边跑边涨 + 真值校正」）；走真 message_update 逐值驱动要整帧渲染，覆盖率插桩下撞 15s
    // 用例超时（CI 实红过）
    let estimate = 0;
    Object.defineProperty(backend, 'turnEstimator', {
      value: { estimate: () => estimate },
      configurable: true,
    });
    // 流式节拍律批①（轨道 A 计数显示缓存）：读位 turnTokensText 改读显示缓存（窗内持旧）——
    // 格式与位宽锁重钉到现算供数腿 turnTokensTextNow（缓存读位另有专项锁）
    const textOf = (): string => (backend as unknown as { turnTokensTextNow(): string }).turnTokensTextNow();
    /** ①′ 位宽参考规则（与包装件实现分立——以裸紧凑形的尾数位数判段） */
    const expectedWidthOf = (tokens: number): number => {
      if (tokens < 1_000) return 3;
      const mantissa = formatTokensCompact(tokens).replace(/[KMBT]$/, '');
      return !mantissa.includes('.') && mantissa.length >= 3 ? 4 : 5;
    };
    const check = (tokens: number): string | null => {
      estimate = tokens;
      const text = textOf();
      if (text !== `本轮 ${formatTokensCompactFixed(tokens)}`)
        return `tokens=${tokens}：|${text}| ≠ |本轮 ${formatTokensCompactFixed(tokens)}|（供数器未取定宽形）`;
      const width = stringWidth(text);
      if (width !== 5 + expectedWidthOf(tokens))
        return `tokens=${tokens} → |${text}|（宽 ${width} ≠ ${5 + expectedWidthOf(tokens)}）`;
      return null;
    };
    // 态① 对照自证：供数器确在读估值器、且取定宽形（50 → `本轮  50`）；估值器回 0 = 尾段缺席
    expect(check(50)).toBeNull();
    expect(textOf()).toBe('本轮  50');
    estimate = 0;
    expect(textOf()).toBe('');
    const bad: string[] = [];
    const scan = (lo: number, hi: number, step: number): void => {
      for (let n = lo; n <= hi && bad.length < 8; n += step) {
        const miss = check(n);
        if (miss !== null) bad.push(miss);
      }
    };
    scan(1, 999, 1); // <1K 档全量
    scan(1_000, 99_949, 7); // 舍入后 < 3 位段密采样
    scan(99_950, 999_499, 997); // 舍入后 ≥ 3 位段
    for (const n of [999_499, 999_500, 1_048_576, 99_949_999, 99_950_000, 999_499_999, 999_500_000, 2_500_000_000])
      scan(n, n, 1);
    expect(bad).toEqual([]);
  });

  it('累计槽同锁：读数 1 → 1,200,000——槽文本宽度按 ①′ 三段取值、只在 @1000 / @99950 / @999500 变化；其后速度槽与上下文槽文本恒定（起点随累计槽位内恒定）', () => {
    let spent = 0;
    const { backend } = makeBackend({
      footer: {
        tiers: () => ({ mode: 'Auto', thinking: null, sandbox: '只读' }),
        sessionSpent: () => spent,
        modelLabel: 'm',
        cwdLabel: () => 'w',
      },
    });
    // 速度槽文本夹具钉死：原型 getter（settled 真值）以实例属性遮蔽——恒 '50 tok/s'
    Object.defineProperty(backend, 'speedView', { value: 50, configurable: true });
    // 上下文槽在场：已用 384K 属舍入后 ≥ 3 位段（不补位——与累计读数互不干扰）
    emit(backend, { type: 'context_usage', usedTokens: 384_000, maxTokens: 1_000_000 });
    const slotsOf = (): string[] => (backend as unknown as { instrumentSlots(): string[] }).instrumentSlots();
    /** ①′ 位宽参考规则（与包装件实现分立） */
    const expectedWidthOf = (tokens: number): number => {
      if (tokens < 1_000) return 3;
      const mantissa = formatTokensCompact(tokens).replace(/[KMBT]$/, '');
      return !mantissa.includes('.') && mantissa.length >= 3 ? 4 : 5;
    };
    // 夹具自证：五槽在场（模式 / 模型 / 累计 / 速度 / 上下文）且后随槽文本如下（防空转——后随槽缺席时「起点恒定」恒真）
    spent = 500;
    expect(slotsOf()).toEqual(['Auto', 'm', '累计 500', '50 tok/s', '上下文 384K / 1M · 剩 62%']);
    const cumulativeOf = (slots: readonly string[]): string => slots.find((slot) => slot.startsWith('累计 ')) ?? '';
    const followersOf = (slots: readonly string[]): string[] => slots.filter((slot) => !slot.startsWith('累计 '));
    const bad: string[] = [];
    const check = (n: number): void => {
      spent = n;
      const slots = slotsOf();
      const cumulative = cumulativeOf(slots);
      if (cumulative !== `累计 ${formatTokensCompactFixed(n)}` && bad.length < 8)
        bad.push(`n=${n}：|${cumulative}| ≠ |累计 ${formatTokensCompactFixed(n)}|`);
      // 前缀 `累计 ` 显示宽 5（CJK 2 列 × 2 + 空格 1）
      if (stringWidth(cumulative) !== 5 + expectedWidthOf(n) && bad.length < 8)
        bad.push(`n=${n}：累计槽宽 ${stringWidth(cumulative)} ≠ ${5 + expectedWidthOf(n)}`);
      // 后随槽（模式 / 模型 / 速度 / 上下文）文本恒定——它们的起点只随累计槽宽度移动
      if (followersOf(slots).join(' · ') !== 'Auto · m · 50 tok/s · 上下文 384K / 1M · 剩 62%' && bad.length < 8)
        bad.push(`n=${n}：后随槽变动 |${slots.join(' · ')}|`);
    };
    // 全域步长 97 + 三处界 ±50 逐值（位内宽度恒定由包装件单元锁全量保证——此处锁槽文本与后随槽）
    for (let n = 1; n <= 1_200_000; n += 97) check(n);
    for (const bound of [1_000, 99_950, 999_500]) for (let n = bound - 50; n <= bound + 50; n++) check(n);
    // 三界两侧的一次性变化（3 → 5 / 5 → 4 / 4 → 5）
    const cumulativeWidthAt = (n: number): number => {
      spent = n;
      return stringWidth(cumulativeOf(slotsOf()));
    };
    expect([cumulativeWidthAt(999), cumulativeWidthAt(1_000)]).toEqual([8, 10]); // 3 → 5
    expect([cumulativeWidthAt(99_949), cumulativeWidthAt(99_950)]).toEqual([10, 9]); // 5 → 4（分位界）
    expect([cumulativeWidthAt(999_499), cumulativeWidthAt(999_500)]).toEqual([9, 10]); // 4 → 5
    expect(bad).toEqual([]);
  });

  it('上下文槽已用值同锁（现算腿 contextSlotTextNow——轨道 A 显示缓存的供数位）：已用 1 → 1,200,000——槽文本 = `上下文 ` + 定宽已用 + 静态上限段，` / ` 起点按 ①′ 三段取值、只在 @1000 / @99950 / @999500 变化（三件套与二件套两形）', () => {
    // 流中估值窗门控开 + 估值器以可控替身直替（白盒）：已用 = settled(1) + 估值——
    // 只锁上下文槽供数位的格式与位宽，不走流式渲染路（覆盖率插桩下的耗时防线）
    let estimate = 0;
    const rig = (withMax: boolean) => {
      const made = makeBackend({ sessionId: SESSION, footer: contextFooter });
      emit(
        made.backend,
        withMax
          ? { type: 'context_usage', usedTokens: 1, maxTokens: 1_000_000 }
          : { type: 'context_usage', usedTokens: 1 },
      );
      Object.defineProperty(made.backend, 'turnEstimator', { value: { estimate: () => estimate }, configurable: true });
      Object.defineProperty(made.backend, 'contextStreamLive', { value: true, writable: true, configurable: true });
      return made.backend as unknown as { contextSlotTextNow(): string };
    };
    const threePiece = rig(true);
    const twoPiece = rig(false);
    /** ①′ 位宽参考规则（与包装件实现分立） */
    const expectedWidthOf = (tokens: number): number => {
      if (tokens < 1_000) return 3;
      const mantissa = formatTokensCompact(tokens).replace(/[KMBT]$/, '');
      return !mantissa.includes('.') && mantissa.length >= 3 ? 4 : 5;
    };
    const textAt = (used: number, slot: { contextSlotTextNow(): string }): string => {
      estimate = used - 1;
      return slot.contextSlotTextNow(); // 现算供数腿（缓存读位 contextSlotText 另有专项锁）
    };
    /** ` / ` 起点列 = 前缀 `上下文 `（显示宽 7——CJK 3 字 × 2 列 + 空格）+ 已用读数位宽；无上限段 = -1 */
    const slashStartOf = (used: number): number => {
      const text = textAt(used, threePiece);
      const at = text.indexOf(' / ');
      return at < 0 ? -1 : stringWidth(text.slice(0, at));
    };
    // 在场自证（防空转）：三件套与二件套各一——已用 1100 → ` 1.1K`（补 1 空格）
    expect(textAt(1_100, threePiece)).toBe('上下文  1.1K / 1M · 剩 100%');
    expect(textAt(1_100, twoPiece)).toBe('上下文  1.1K');
    const bad: string[] = [];
    const check = (used: number): void => {
      const three = textAt(used, threePiece);
      if (!three.startsWith(`上下文 ${formatTokensCompactFixed(used)} / 1M · 剩 `) && bad.length < 8)
        bad.push(`used=${used}：|${three}| 前缀 / 上限段不符`);
      if (slashStartOf(used) !== 7 + expectedWidthOf(used) && bad.length < 8)
        bad.push(`used=${used}：\` / \` 起点 ${slashStartOf(used)} ≠ ${7 + expectedWidthOf(used)}`);
      const two = textAt(used, twoPiece);
      if (two !== `上下文 ${formatTokensCompactFixed(used)}` && bad.length < 8)
        bad.push(`used=${used}：二件套 |${two}|`);
    };
    for (let used = 1; used <= 1_200_000; used += 97) check(used);
    for (const bound of [1_000, 99_950, 999_500]) for (let used = bound - 50; used <= bound + 50; used++) check(used);
    // 三界两侧的一次性变化（3 → 5 / 5 → 4 / 4 → 5）：其后上限段起点随之一变
    expect([slashStartOf(999), slashStartOf(1_000)]).toEqual([10, 12]);
    expect([slashStartOf(99_949), slashStartOf(99_950)]).toEqual([12, 11]);
    expect([slashStartOf(999_499), slashStartOf(999_500)]).toEqual([11, 12]);
    expect(bad).toEqual([]);
  });

  it('上下文槽「用量未知」形：压缩完成清位后（下一次 context_usage 到达前）= `上下文 用量未知 / <窗>`；双缺席整段缩位（批 D·②/③ 三面同形）', () => {
    const made = makeBackend({ sessionId: SESSION, footer: contextFooter });
    const slot = made.backend as unknown as { contextSlotText(): string };
    expect(slot.contextSlotText()).toBe(''); // 窗与已用双缺席——整段缩位（不虚报 0）
    emit(made.backend, { type: 'context_usage', usedTokens: 46_000, maxTokens: 200_000 });
    expect(slot.contextSlotText()).toContain('/ 200K'); // 前置：真值形在场
    expect(slot.contextSlotText()).not.toContain('用量未知');
    // 压缩完成回执清已用值（聚焦会话——批 D·②）→ 用量未知形（窗保留）
    made.backend.applyCompactionEndMirror(SESSION, 'completed');
    expect(slot.contextSlotText()).toBe('上下文 用量未知 / 200K');
    // 下一次 context_usage 真值到达 → 回落真值形（清位是过渡态；读数与剩余率精确回落——
    // 40K / 剩 85% 锁「下一帧恢复真值、已用值不陈旧、12K 基线算式」；「用量未知」形的
    // 真红锚是上面的精确全串断言——若 openStatus 回归成 `?? 0`，那里即红）
    emit(made.backend, { type: 'context_usage', usedTokens: 40_000, maxTokens: 200_000 });
    expect(slot.contextSlotText()).not.toContain('用量未知');
    expect(slot.contextSlotText()).toContain('40K');
    expect(slot.contextSlotText()).toContain('/ 200K');
    expect(slot.contextSlotText()).toContain('剩 85%');
  });
});

/* ---------------- 流式节拍律批②（③S2：轨道 B / R80 槽内单调锁 / 短收尾 / 交互分诊 / owned 跟底） ---------------- */

describe('流式节拍律批②（③S2：轨道 B 匀速放行 / R80 槽内单调锁 / 200 ms 短收尾 / 交互分诊 / owned 平滑跟底）', () => {
  const usage10 = {
    input: 10,
    output: 20,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 30,
    cost: { input: 0, output: 0, total: 0 },
  };

  it('【修前红】轨道 B 匀速放行与慢流直出：高速 6 行逐拍按 1 行步进，慢流单行 0 ms 直出', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });

    // 高速突发 6 行：首帧不整块直出，须按 32 ms 拍匀速放行
    const sixLines = '行1\n行2\n行3\n行4\n行5\n行6\n';
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(sixLines) });
    rig.pump();
    const afterBurst = stripAnsi(rig.io.bytes);
    expect(afterBurst).not.toContain('行6'); // 不整块瞬跳

    // 推进 6 拍（6 * 32 ms）逐拍放完
    for (let i = 1; i <= 6; i++) {
      rig.clock.advance(32);
    }
    expect(stripAnsi(rig.io.bytes)).toContain('行6');

    // 慢流：间隔 ≥ 32 ms 发单行，当拍即直出
    rig.clock.advance(200);
    const beforeSlow = rig.io.bytes.length;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(`${sixLines}慢行\n`) });
    rig.pump(); // 仅 1 ms 合并帧，未跨 32 ms tick
    expect(stripAnsi(rig.io.bytes.slice(beforeSlow))).toContain('慢行');
    rig.backend.stop();
  });

  it('【修前红】义务 #5 R134：切回在飞会话首条 message_update 百行快照整包直出、随后高速新增再入轨道 B', () => {
    const rig = makeInteractive({}, 24);
    rig.backend.onRepaint('s1', [], null); // 无槽重建
    const big = Array.from({ length: 80 }, (_, i) => `旧${i + 1}\n`).join('');
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(big) });
    rig.pump();
    // 首条无槽 update 整包直出，不把 80 行重放
    expect(stripAnsi(rig.io.bytes)).toContain('旧80');

    // 2 ms 后高速新增 4 行 → 进入轨道 B 队列，不立即全显
    const beforeNew = rig.io.bytes.length;
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: assistantMsg(`${big}新1\n新2\n新3\n新4\n`),
    });
    rig.pump();
    expect(stripAnsi(rig.io.bytes.slice(beforeNew))).not.toContain('新4');
    rig.clock.advance(160);
    expect(stripAnsi(rig.io.bytes.slice(beforeNew))).toContain('新4');
    rig.backend.stop();
  });

  it('【修前红】义务 #2 & #4：展开思考积压期上游切正文不提前翻相不提前 settled；轮到正文时定稿时长取上游钟戳', () => {
    const rig = makeInteractive({}, 24);
    // 切到会话级思考展开态（ctrl+x t 等价）
    (rig.backend as unknown as { toggleThinking(): void }).toggleThinking();
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });

    // t=0 展开思考 5 行入队
    const tLines = '思1\n思2\n思3\n思4\n思5\n';
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'thinking', thinking: tLines }], timestamp: 1 } as AgentMessage,
    });
    rig.clock.advance(32); // 放行 思1

    // t=32 上游已切入正文（上游 settled 时刻 ≈ 32），但展开思考还有 4 行未放完
    const upstreamSettleAt = rig.clock.t;
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: tLines },
          { type: 'text', text: '正文1\n正文2\n' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    const probe = rig.backend as unknown as {
      taskLine: { readonly taskState: string };
      transcript: {
        readonly snapshot: readonly { kind: string; thinkingSettled?: boolean; thinkingSettledAt?: number | null }[];
      };
    };
    // 仍在放行展开思考，任务行不得提前翻为 generating，槽 thinkingSettled 仍 false
    expect(probe.taskLine.taskState).toBe('thinking');
    const slotMid = probe.transcript.snapshot.at(-1);
    expect(slotMid?.kind === 'streaming' ? slotMid.thinkingSettled : null).toBe(false);

    // 推进拍放完剩余 4 行思考 + 正文1
    rig.clock.advance(32 * 5);
    const slotSettled = probe.transcript.snapshot.at(-1);
    expect(slotSettled?.kind === 'streaming' ? slotSettled.thinkingSettled : null).toBe(true);
    // 义务 #4：settledAt 须记录上游切换时刻，不吞入 160 ms 放行延迟
    expect(slotSettled?.kind === 'streaming' ? slotSettled.thinkingSettledAt : null).toBe(upstreamSettleAt);
    rig.backend.stop();
  });

  it('【修前红】R80 隐藏态槽内单调锁：同步直出与调度双模式下交错重入思考量高恒 0（零 0↔1 翻转）；retry/failed/repaint 复位', () => {
    // 1. 同步直出模式（零延迟）观测每次 fixedHeight 变化——交错重入思考零 0↔1 中间帧
    const sync = makeBackend();
    const syncTask = (
      sync.backend as unknown as { taskLine: { readonly isStreamTailHidden: boolean; measure(w: number): number } }
    ).taskLine;
    const heights: number[] = [];
    const origSetFixed = (
      sync.backend as unknown as { driver: { setFixedLayout: (...a: unknown[]) => void } }
    ).driver.setFixedLayout.bind(
      (sync.backend as unknown as { driver: { setFixedLayout: (...a: unknown[]) => void } }).driver,
    );
    (sync.backend as unknown as { driver: { setFixedLayout: (...a: unknown[]) => void } }).driver.setFixedLayout = (
      ...a: unknown[]
    ) => {
      heights.push(syncTask.measure(80));
      origSetFixed(...a);
    };
    emit(sync.backend, { type: 'agent_start' });
    emit(sync.backend, { type: 'message_start', role: 'assistant' });
    emit(sync.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'thinking', thinking: '**一**' }], timestamp: 1 } as AgentMessage,
    });
    expect(syncTask.measure(80)).toBe(1);
    // 切正文触发 R80 隐藏单调锁
    emit(sync.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '**一**' },
          { type: 'text', text: '正文' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    expect(syncTask.measure(80)).toBe(0);
    heights.length = 0;
    // 交错重入思考：任务行量高恒 0（绝不翻回 1 再变 0）
    emit(sync.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '**一**' },
          { type: 'text', text: '正文' },
          { type: 'thinking', thinking: '**二**' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    expect(syncTask.isStreamTailHidden).toBe(true);
    expect(syncTask.measure(80)).toBe(0);
    expect(heights.every((h) => h === 0)).toBe(true);

    // 硬例外 retry_wait_start 优先复位单调锁恢复可见
    emit(sync.backend, { type: 'agent_end', status: 'failed', errorMessage: 'boom' });
    expect(syncTask.isStreamTailHidden).toBe(false);
    expect(syncTask.measure(80)).toBe(1);
    sync.backend.stop();
  });

  it('【修前红】200 ms 短收尾挂起态：用量即时落账、agent_end(completed) 终态与摘槽同帧落位零撕裂、零丢行', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const tenLines = Array.from({ length: 10 }, (_, i) => `尾行${i + 1}\n`).join('');
    const finalMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: tenLines }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    rig.pump(); // 10 行尚在轨道 B 队列

    // message_end + turn_end + agent_end(completed) 在队列未空时到达
    emit(rig.backend, { type: 'message_end', message: finalMsg });
    emit(rig.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });
    // 用量按到达序立即落账（严禁挂起记账）
    expect(rig.backend.usageView.totalTokens).toBe(30);

    emit(rig.backend, { type: 'agent_end', status: 'completed', durationMs: 500 });
    rig.pump();
    // 短收尾未结束前：任务行仍未提前 goIdle，状态行尚未提前写出「✓ 用量」（防撕裂）
    const taskLine = (rig.backend as unknown as { taskLine: { readonly taskState: string } }).taskLine;
    expect(taskLine.taskState).not.toBe('idle');
    expect(stripAnsi(rig.io.bytes)).not.toContain('✓ 用量');

    // 推进至短收尾终拍（≤ 200 ms + 1 拍）：10 行全落、同帧摘槽 + goIdle + ✓ 用量
    rig.clock.advance(256);
    expect(taskLine.taskState).toBe('idle');
    const all = stripAnsi(rig.io.bytes);
    expect(all).toContain('尾行10');
    expect(all).toContain('✓ 用量');
    rig.backend.stop();
  });

  it('【修前红】义务 #7 & 短收尾事件因果序：短收尾窗内非助手 user message_end 与 agent_end(aborted) 先全排定稿再落新事件', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const body = Array.from({ length: 8 }, (_, i) => `甲${i + 1}\n`).join('');
    const finalMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: body }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    emit(rig.backend, { type: 'message_end', message: finalMsg }); // 进短收尾挂起态

    // 义务 #7：短收尾窗内收到非助手 user message_end → 先完成挂起助手定稿，再落 user 块（块序恒 [assistant, user]）
    emit(rig.backend, {
      type: 'message_end',
      message: { role: 'user', content: '插队消息', timestamp: 3 } as AgentMessage,
    });
    rig.pump();
    const blocks = (rig.backend as unknown as { transcript: { readonly snapshot: readonly { kind: string }[] } })
      .transcript.snapshot;
    const kinds = blocks.map((b) => b.kind);
    expect(kinds.indexOf('markdown')).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf('user')).toBeGreaterThan(kinds.indexOf('markdown'));
    expect(stripAnsi(rig.io.bytes)).toContain('甲8');

    // 场景 B：短收尾窗内收到 agent_end(aborted) 立即全排结束短收尾并呈「⏹ 已中止」
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    emit(rig.backend, { type: 'message_end', message: finalMsg });
    emit(rig.backend, { type: 'agent_end', status: 'aborted', durationMs: 120 });
    rig.pump();
    const taskLine = (rig.backend as unknown as { taskLine: { readonly taskState: string } }).taskLine;
    expect(taskLine.taskState).toBe('idle');
    expect(stripAnsi(rig.io.bytes)).toContain('⏹ 已中止');
    rig.backend.stop();
  });

  it('【修前红】通用排空 vs 普通草稿打字不排空：打字不击穿轨道 B 节拍，Esc 打断立即全排', () => {
    let interrupted = 0;
    const rig = makeInteractive({ onInterrupt: () => (interrupted += 1) }, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const lines = Array.from({ length: 10 }, (_, i) => `打字行${i + 1}\n`).join('');
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(lines) });
    rig.pump();

    // 普通草稿键入不触发 flushAll()
    rig.io.emitInput('a');
    rig.io.emitInput('b');
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).not.toContain('打字行10');

    // 清草稿并按 Esc 忙态打断（清稿不排空；Esc 触发打断立即排空全显）
    rig.io.emitInput('\x03'); // ctrl+c 清稿
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).not.toContain('打字行10');
    rig.io.emitInput('\x1b');
    rig.clock.advance(40); // lone-ESC 窗到点触发打断
    expect(interrupted).toBe(1);
    expect(stripAnsi(rig.io.bytes)).toContain('打字行10');
    rig.backend.stop();
  });

  it('【修前红】义务 #6 & #11 & #12：owned 下 global.open-transcript（compact↔detailed）不击穿正文节拍、挂起思考二次折叠保留占位、thinking.toggle(true→true) 零丢段', () => {
    const rig = makeModeRig('owned', {}, 24);
    const probe = rig.backend as unknown as {
      transcript: { readonly snapshot: readonly { kind: string; thinking?: string; text?: string }[] };
      driver: { readonly presentation?: 'compact' | 'detailed' };
      toggleThinking(): void;
    };
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });

    // T1 4 行入队，先放 1 行（余 3 行在途）
    const t1 = '正1\n正2\n正3\n正4\n';
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(t1) });
    rig.clock.advance(32);

    // 追加后继折叠思考 K2（T1 在途 → K2 挂起，义务 #12 不入 slot.thinking）
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'text', text: t1 },
          { type: 'thinking', thinking: '后思A\n后思B\n' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    const slot1 = probe.transcript.snapshot.at(-1);
    expect(slot1?.kind === 'streaming' ? slot1.thinking : null).toBe('');

    // ctrl+t（owned global.open-transcript：compact → detailed，false → true）不击穿在途正文节拍、K2 不越队
    rig.io.emitInput('\x14'); // ctrl+t
    rig.pump();
    expect(probe.driver.presentation).toBe('detailed');
    const slotDetailed = probe.transcript.snapshot.at(-1);
    expect(slotDetailed?.kind === 'streaming' ? slotDetailed.text : '').not.toContain('正4');
    expect(slotDetailed?.kind === 'streaming' ? slotDetailed.thinking : null).toBe('');

    // 义务 #11：再按 ctrl+t 切回 compact（detailed → compact，true → false）：K2 仍在挂起期保留占位
    rig.io.emitInput('\x14');
    rig.pump();
    expect(probe.driver.presentation).toBe('compact');
    expect(probe.transcript.snapshot.at(-1)?.thinking).toBe('');

    // 放完 T1 剩余 3 行后 K2 按源序轮到显现（完整镜像入 slot.thinking）
    rig.clock.advance(32 * 4);
    expect(probe.transcript.snapshot.at(-1)?.text).toBe(t1);
    expect(probe.transcript.snapshot.at(-1)?.thinking).toBe('后思A\n后思B\n');

    // 义务 #6：owned + detailed 下 thinking.toggle（true → true 组合态）零丢段，后续增量照常入轨道 B
    rig.io.emitInput('\x14'); // compact → detailed (effective = true)
    rig.pump();
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'text', text: t1 },
          { type: 'thinking', thinking: '后思A\n后思B\n后思C\n后思D\n后思E\n' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    probe.toggleThinking(); // effective: true → true（编舞序：零清弃 → toggleThinking → authoritativeRepaint 排空）
    expect(probe.transcript.snapshot.at(-1)?.thinking).toContain('后思E');
    // 后续新增继续走轨道 B 节拍
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [
          { type: 'text', text: t1 },
          { type: 'thinking', thinking: '后思A\n后思B\n后思C\n后思D\n后思E\n续1\n续2\n续3\n' },
        ],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    expect(probe.transcript.snapshot.at(-1)?.thinking).not.toContain('续3');
    rig.clock.advance(32 * 4);
    expect(probe.transcript.snapshot.at(-1)?.thinking).toContain('续3');
    rig.backend.stop();
  });

  it('【修前红】owned 平滑跟底与离底翻页专属分诊：高速流逐拍增长不瞬跳、正常流式期 PageUp 锁锚不触发 flushAll、短收尾期 PageUp 先定稿再翻页', () => {
    const rig = makeModeRig('owned', {}, 16);
    const driver = driverOf(rig.backend);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });

    const lines = Array.from({ length: 60 }, (_, i) => `全屏行-${String(i + 1).padStart(2, '0')}`).join('\n') + '\n';
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(lines) });
    rig.pump();
    // 高速流不瞬跳到末行
    const probe = rig.backend as unknown as {
      transcript: { readonly snapshot: readonly { kind: string; text?: string }[] };
    };
    const initialCount = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
    expect(initialCount).toBeLessThan(5);

    // 逐拍平滑增长至超屏（~20 行），同时保持大段队列在途
    let prevCount = initialCount;
    for (let step = 0; step < 3; step++) {
      rig.clock.advance(32);
      const cur = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
      expect(cur).toBeGreaterThan(prevCount);
      prevCount = cur;
    }
    expect(prevCount).toBeGreaterThanOrEqual(16);
    expect(prevCount).toBeLessThan(60); // 仍有队列在途

    // 正常流式期按 PageUp 离底：不触发 flushAll()（队列仍在途）且锁锚为 scrolled
    rig.io.emitInput('\x1b[5~');
    rig.pump();
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    const afterPageUpCount = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
    expect(afterPageUpCount).toBeLessThan(60); // 未被 flushAll 击穿节拍

    // 继续推拍：离底锚仍稳锁定，不被强拉回底（同时仍有队列在途）
    rig.clock.advance(32 * 2);
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    const beforeEndCount = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
    expect(beforeEndCount).toBeLessThan(60);

    // 流式期按 End 回到底部：不触发 flushAll、恢复底随态（transcriptInteraction === null），
    // 且后续轨道 B tick 新放行行继续自动贴底可见
    rig.io.emitInput('\x1b[F');
    rig.pump();
    expect(driver.transcriptInteraction).toBeNull();
    const afterEndCount = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
    expect(afterEndCount).toBe(beforeEndCount); // 正常流式期回底不击穿节拍
    rig.io.reset();
    rig.clock.advance(32);
    const resumedCount = (probe.transcript.snapshot.at(-1)?.text ?? '').split('\n').filter(Boolean).length;
    expect(resumedCount).toBeGreaterThan(afterEndCount);
    expect(driver.transcriptInteraction).toBeNull(); // 持续底随跟拍
    expect(stripAnsi(rig.io.bytes)).toContain(`全屏行-${String(resumedCount).padStart(2, '0')}`);

    // 进入 message_end 短收尾态后再按 PageUp（专属分诊：短收尾态先排空定稿再翻页）
    const extra = lines + Array.from({ length: 10 }, (_, i) => `末段-${i + 1}\n`).join('');
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: assistantMsg(extra) });
    emit(rig.backend, { type: 'message_end', message: assistantMsg(extra) });
    rig.io.emitInput('\x1b[5~');
    rig.pump();
    expect(probe.transcript.snapshot.at(-1)?.kind).toBe('markdown'); // 短收尾先排空闭槽定稿
    expect(driver.transcriptInteraction?.kind).toBe('scrolled');
    rig.backend.stop();
  });

  it('【修前红】短收尾期延后审批保持延后至终拍闭槽才释放，finishGate 告警行与 ✓ 用量同帧落位', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const body = Array.from({ length: 10 }, (_, i) => `审批行${i + 1}\n`).join('');
    const finalMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: body }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    emit(rig.backend, { type: 'message_end', message: finalMsg }); // 进入短收尾
    emit(rig.backend, { type: 'turn_end', turn: 1, stopReason: 'stop' });

    // 短收尾窗内收到审批请求 → 槽仍开故延后不抢屏
    const ac = new AbortController();
    const approvalPromise = rig.backend.askApproval(
      's1',
      { summary: '写文件', toolName: 'write', suggestedEntry: '/tmp/x' },
      { signal: ac.signal },
    );
    rig.pump();
    const stackSizeMid = (rig.backend as unknown as { stack: { readonly size: number } }).stack.size;
    expect(stackSizeMid).toBe(0); // 槽未闭，延后审批暂不上屏

    // 短收尾窗内收到带 finishGate warn 的 agent_end(completed)
    emit(rig.backend, {
      type: 'agent_end',
      status: 'completed',
      durationMs: 400,
      finishGate: {
        enabled: true,
        gaps: [{ id: 't1', severity: 'warn', message: '未跑全量测试' }],
      },
    } as never);
    rig.pump();
    expect(stripAnsi(rig.io.bytes)).not.toContain('未跑全量测试'); // 未提前落瞬时告警行

    // 推过短收尾终拍（+1s 打字空闲已满足）→ 同帧定稿 + finishGate 告警 + ✓ 用量 + 延后审批晋升上屏
    rig.clock.advance(256);
    const all = stripAnsi(rig.io.bytes);
    expect(all).toContain('审批行10');
    expect(all).toContain('✓ 用量');
    expect(all).toContain('未跑全量测试');
    const stackSizeAfter = (rig.backend as unknown as { stack: { readonly size: number } }).stack.size;
    expect(stackSizeAfter).toBe(1);
    ac.abort();
    void approvalPromise;
    rig.backend.stop();
  });

  it('【冷读 r1 回归锁】短收尾挂起态（pendingMessageEnd 非空）未经 message_start 直达第二条 assistant message_end：先排空定稿第一条再顺序定稿第二条、不丢不乱序', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const firstBody = Array.from({ length: 12 }, (_, i) => `首条第${i + 1}行\n`).join('');
    const firstMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: firstBody }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 1,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: firstMsg });
    emit(rig.backend, { type: 'message_end', message: firstMsg }); // 进入短收尾挂起态（pendingMessageEnd 非空）

    // 未发 message_start，直达第二条非流式 assistant message_end
    const secondMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: '次条直注正文\n' }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_end', message: secondMsg });
    rig.pump();
    rig.clock.advance(256);

    const probe = rig.backend as unknown as {
      transcript: {
        readonly snapshot: readonly {
          kind: string;
          doc?: { rowsFor: (w: number) => readonly (readonly { grapheme: string }[])[] };
        }[];
      };
    };
    const mdPlain = (b: { doc?: { rowsFor: (w: number) => readonly (readonly { grapheme: string }[])[] } }): string =>
      (b.doc?.rowsFor(80) ?? []).map((row) => row.map((g) => g.grapheme).join('')).join('\n');
    const mdBlocks = probe.transcript.snapshot.filter((b) => b.kind === 'markdown');
    expect(mdBlocks.length).toBe(2);
    expect(mdPlain(mdBlocks[0]!)).toContain('首条第12行');
    expect(mdPlain(mdBlocks[1]!)).toContain('次条直注正文');
    // 屏面输出顺序亦先首条后次条
    const rendered = stripAnsi(rig.io.bytes);
    expect(rendered.indexOf('首条第12行')).toBeGreaterThan(-1);
    expect(rendered.indexOf('次条直注正文')).toBeGreaterThan(rendered.indexOf('首条第12行'));
    rig.backend.stop();
  });

  it('【冷读 r2 回归锁】短收尾窗内 pendingAgentEndCompleted 已挂起时按 Ctrl+C（空稿分支 ⑥ 与模态穿透分支 ③）只排空收口、绝不畸变为退出终端', () => {
    // 子场景 A：空稿分支 ⑥ —— 短收尾窗内按 Ctrl+C 同步落位本轮并归闲，不调用 onQuit；再按一次才退出
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const body = Array.from({ length: 12 }, (_, i) => `收尾行${i + 1}\n`).join('');
    const finalMsg = {
      role: 'assistant',
      content: [{ type: 'text', text: body }],
      usage: usage10,
      stopReason: 'stop',
      timestamp: 1,
    } as unknown as AgentMessage;
    emit(rig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    emit(rig.backend, { type: 'message_end', message: finalMsg }); // 挂起 pendingMessageEnd
    emit(rig.backend, { type: 'agent_end', status: 'completed', durationMs: 300 }); // 挂起 pendingAgentEndCompleted
    rig.clock.advance(32); // 仍在短收尾窗内，任务行尚忙、✓ 用量未现
    const taskLine = (rig.backend as unknown as { taskLine: { readonly isBusy: boolean; readonly taskState: string } })
      .taskLine;
    expect(taskLine.isBusy).toBe(true);
    expect(stripAnsi(rig.io.bytes)).not.toContain('✓ 用量');

    // 空稿首击 Ctrl+C：排空并完成终态落位，不误触退出
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.quit).toBe(0);
    expect(rig.calls.interrupted).toEqual([]);
    expect(taskLine.taskState).toBe('idle');
    expect(stripAnsi(rig.io.bytes)).toContain('收尾行12');
    expect(stripAnsi(rig.io.bytes)).toContain('✓ 用量');

    // 已回纯闲态后二次 Ctrl+C：正常退出
    rig.io.emitInput('\x03');
    rig.pump();
    expect(rig.calls.quit).toBe(1);
    rig.backend.stop();

    // 子场景 B：模态不处理穿透分支 ③ —— 同样只排空收口不误退
    const modalRig = makeInteractive({}, 24);
    emit(modalRig.backend, { type: 'agent_start' });
    emit(modalRig.backend, { type: 'message_start', role: 'assistant' });
    emit(modalRig.backend, { type: 'message_update', role: 'assistant', partial: finalMsg });
    emit(modalRig.backend, { type: 'message_end', message: finalMsg });
    emit(modalRig.backend, { type: 'agent_end', status: 'completed', durationMs: 300 });
    modalRig.clock.advance(32);
    const silentModal: OverlayContent = {
      measure: () => 1,
      render: () => {},
      handleEvent: () => true,
    };
    (modalRig.backend as unknown as { stack: { open: (v: OverlayContent) => void } }).stack.open(silentModal);
    modalRig.pump();

    modalRig.io.emitInput('\x03');
    modalRig.pump();
    expect(modalRig.calls.quit).toBe(0);
    expect(modalRig.calls.interrupted).toEqual([]);
    expect((modalRig.backend as unknown as { taskLine: { readonly taskState: string } }).taskLine.taskState).toBe(
      'idle',
    );
    modalRig.backend.stop();

    // 子场景 C：短收尾但 run 仍在飞（尚无 agent_end，如携 toolCall）—— 排空后仍忙态，照常发 onInterrupt 且不退出
    const busyRig = makeInteractive({}, 24);
    emit(busyRig.backend, { type: 'agent_start' });
    emit(busyRig.backend, { type: 'message_start', role: 'assistant' });
    const toolFinalMsg = {
      role: 'assistant',
      content: [
        { type: 'text', text: body },
        { type: 'toolCall', id: 'tc-1', name: 'read', arguments: {} },
      ],
      usage: usage10,
      stopReason: 'toolUse',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(busyRig.backend, { type: 'message_update', role: 'assistant', partial: toolFinalMsg });
    emit(busyRig.backend, { type: 'message_end', message: toolFinalMsg });
    busyRig.clock.advance(32);
    busyRig.io.emitInput('\x03');
    busyRig.pump();
    expect(busyRig.calls.quit).toBe(0);
    expect(busyRig.calls.interrupted).toEqual(['s1']);
    busyRig.backend.stop();
  });

  it('【冷读 r2 回归锁】轨道 A 终态失效与活头冲出门控：短收尾终拍复位采样位零幽灵活头、agent_end(failed) 立即失效三路并零滞后冲出', () => {
    // 场景 1：展开思考短收尾期间重起 headSampler / labelSampler 窗并在终拍摘槽归 working（携 toolCall）——
    // 终拍须复位两路采样器（不留脏窗 / 脏暂存）且窗满后零幽灵写回
    const rig1 = makeInteractive({}, 24);
    (rig1.backend as unknown as { toggleThinking(): void }).toggleThinking();
    emit(rig1.backend, { type: 'agent_start' });
    emit(rig1.backend, { type: 'message_start', role: 'assistant' });

    const longHeaderLine = '**标题A持续展开长行渲染边界核查内容**\n';
    const fillerA = Array.from({ length: 12 }, (_, i) => `思路A${i + 1}\n`).join('');
    const partial1 = {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: `${longHeaderLine.slice(0, 8)}` }],
      timestamp: 1,
    } as unknown as AgentMessage;
    emit(rig1.backend, { type: 'message_update', role: 'assistant', partial: partial1 });
    rig1.clock.advance(10); // t=10：部分积压在途

    // t=10 到达携 toolCall 的 message_end（进入 ≤ 200 ms 短收尾，多拍放行首行成长并触发 headSampler / labelSampler 重起窗）
    const final1 = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: `${longHeaderLine}${fillerA}` },
        { type: 'toolCall', id: 'tc-a', name: 'read', arguments: {} },
      ],
      usage: usage10,
      stopReason: 'toolUse',
      timestamp: 2,
    } as unknown as AgentMessage;
    emit(rig1.backend, { type: 'message_end', message: final1 });
    // 推拍直至短收尾终拍摘槽归 working 态
    rig1.clock.advance(224);
    const probe1 = rig1.backend as unknown as {
      taskLine: { readonly taskState: string; thinkingHeader: string | null; onChange?: () => void };
      headSampler: { windowStart: number | null; hasPending: boolean };
      labelSampler: { windowStart: number | null; hasPending: boolean };
    };
    expect(probe1.taskLine.taskState).toBe('working');
    expect(probe1.taskLine.thinkingHeader).toBeNull();
    expect(probe1.headSampler.windowStart).toBeNull();
    expect(probe1.headSampler.hasPending).toBe(false);
    expect(probe1.labelSampler.windowStart).toBeNull();
    expect(probe1.labelSampler.hasPending).toBe(false);
    rig1.backend.stop();

    // 场景 1b：tick() 活头冲出守卫 —— 非 thinking 态（如 working）下即便 headSampler 有到期暂存，亦不得写入 taskLine 或触发 onChange
    const rig1b = makeInteractive({}, 24);
    emit(rig1b.backend, { type: 'agent_start' });
    const probe1b = rig1b.backend as unknown as {
      taskLine: {
        readonly taskState: string;
        thinkingHeader: string | null;
        setThinkingHeader(t: string | null): void;
      };
      headSampler: { offer(v: string, now: number): unknown };
    };
    expect(probe1b.taskLine.taskState).toBe('working');
    probe1b.headSampler.offer('领沿头', rig1b.clock.t);
    probe1b.headSampler.offer('窗内滞留头', rig1b.clock.t + 50);
    let ghostHeaderCalls = 0;
    const origSetHeader = probe1b.taskLine.setThinkingHeader.bind(probe1b.taskLine);
    probe1b.taskLine.setThinkingHeader = (t: string | null) => {
      ghostHeaderCalls += 1;
      origSetHeader(t);
    };
    rig1b.clock.advance(360);
    expect(ghostHeaderCalls).toBe(0);
    expect(probe1b.taskLine.thinkingHeader).toBeNull();
    rig1b.backend.stop();

    // 场景 2：纯思考期直达 agent_end(failed)（无 message_end）—— 三路轨道 A 立即失效、窗满零幽灵冲出
    const rig2 = makeInteractive({}, 24);
    emit(rig2.backend, { type: 'agent_start' });
    emit(rig2.backend, { type: 'message_start', role: 'assistant' });
    // t=0 首包领沿起 300 ms 窗（活头「标题A」+ 折叠预览「标题A」+ 初始计数）
    emit(rig2.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '**标题A**' }],
        timestamp: 1,
      } as unknown as AgentMessage,
    });
    rig2.pump();
    const probe2 = rig2.backend as unknown as {
      taskLine: { readonly taskState: string; thinkingHeader: string | null };
      countDisplay: { readonly turn: string; readonly context: string } | null;
      headSampler: { windowStart: number | null; hasPending: boolean };
      labelSampler: { windowStart: number | null; hasPending: boolean };
      countSampler: { windowStart: number | null; hasPending: boolean };
      transcript: {
        readonly snapshot: readonly { kind: string; thinkingPreview?: { readonly text: string } | null }[];
      };
    };
    const initialTurnText = probe2.countDisplay?.turn ?? '';
    expect(probe2.taskLine.thinkingHeader).toBe('标题A');
    const slotBeforeFail = probe2.transcript.snapshot.at(-1);
    expect(slotBeforeFail?.kind === 'streaming' ? slotBeforeFail.thinkingPreview?.text : null).toBe('标题A');

    // t=50 窗内新思考 delta：写入「标题B」+ 更多文本（增大本轮估值 token）进三路暂存槽
    rig2.clock.advance(50);
    const expandedThinking = `**标题A补充长文本${'细节'.repeat(80)}**\n**标题B**`;
    emit(rig2.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: expandedThinking }],
        timestamp: 2,
      } as unknown as AgentMessage,
    });
    rig2.pump();
    // 窗内仍停留在领沿值
    expect(probe2.taskLine.thinkingHeader).toBe('标题A');
    expect(probe2.countDisplay?.turn).toBe(initialTurnText);

    // t=100 网络断流无 message_end 直达 agent_end(failed)
    rig2.clock.advance(50);
    emit(rig2.backend, { type: 'agent_end', status: 'failed', errorMessage: 'network reset' });
    rig2.pump();
    // 轨道 A 终态失效作用于 agent_end 到达当拍：三路采样器已清空，且计数显示缓存已刷新至最新估值
    expect(probe2.headSampler.windowStart).toBeNull();
    expect(probe2.headSampler.hasPending).toBe(false);
    expect(probe2.labelSampler.windowStart).toBeNull();
    expect(probe2.labelSampler.hasPending).toBe(false);
    expect(probe2.countSampler.windowStart).toBeNull();
    expect(probe2.countSampler.hasPending).toBe(false);
    expect(probe2.countDisplay?.turn).not.toBe(initialTurnText);

    // 留在 failed 持有档期与随后 retry_wait_start 期间推过原 300 ms 窗满时刻：
    // 绝不冲出陈旧「标题B」或陈旧折叠预览
    let failedGhostHeadCalls = 0;
    const taskLine2 = (rig2.backend as unknown as { taskLine: { setThinkingHeader(t: string | null): void } }).taskLine;
    const origSetHeader2 = taskLine2.setThinkingHeader.bind(taskLine2);
    taskLine2.setThinkingHeader = (t: string | null) => {
      failedGhostHeadCalls += 1;
      origSetHeader2(t);
    };
    // 先在 failed 持有档期（taskState 仍为 'thinking'）推过原 [0, 300) 窗满：
    // 须由 agent_end(failed) 终态失效拦住，绝不冲出「标题B」或陈旧折叠预览
    rig2.clock.advance(250); // t=350，跨过原 300 ms 窗满
    expect(failedGhostHeadCalls).toBe(0);
    expect(probe2.taskLine.thinkingHeader).toBe('标题A');
    expect(
      (probe2.transcript.snapshot.at(-1) as { kind: string; thinkingPreview?: { readonly text: string } | null })
        ?.thinkingPreview?.text,
    ).toBe('标题A');
    // 随后进入 retry_wait_start 再推拍：同样零冲出
    emit(rig2.backend, { type: 'retry_wait_start', attempt: 1, maxAttempts: 3, nextAt: rig2.clock.t + 5000 });
    rig2.clock.advance(100);
    expect(probe2.taskLine.taskState).toBe('retrying');
    expect(failedGhostHeadCalls).toBe(0);
    expect(probe2.taskLine.thinkingHeader).not.toBe('标题B');
    const slotAfterWindow = probe2.transcript.snapshot.at(-1);
    expect(slotAfterWindow?.kind === 'streaming' ? slotAfterWindow.thinkingPreview?.text : null).toBe('标题A');
    rig2.backend.stop();
  });

  it('【冷读 r2 回归锁】toggleThinking() 走统一同步口：展开切折叠不永久卡死半截预览且不冗余更新 thinkingDoc；未放行首包折叠同步更新活头与 lastTailKind', () => {
    // 场景 1：展开态单行长思考游标首拍放行前 10 列后在 300 ms 窗内切折叠 → 窗内守住驻留窗、窗满收敛至完整预览
    const rig1 = makeInteractive({}, 24);
    (rig1.backend as unknown as { toggleThinking(): void }).toggleThinking();
    emit(rig1.backend, { type: 'agent_start' });
    emit(rig1.backend, { type: 'message_start', role: 'assistant' });

    const longOneLine = '**分析核心渲染引擎架构边界条件详情';
    emit(rig1.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: longOneLine }],
        timestamp: 1,
      } as AgentMessage,
    });
    // t=32 游标首拍放行前 10 列（“**分析核心” → 预览“分析核心”），labelSampler 起 300 ms 窗 [32, 332)
    rig1.clock.advance(32);
    const probe1 = rig1.backend as unknown as {
      transcript: {
        readonly snapshot: readonly {
          kind: string;
          thinking?: string;
          thinkingPreview?: { readonly text: string; readonly columns: number } | null;
          thinkingDoc?: { update(text: string): void } | null;
        }[];
      };
    };
    const slotBeforeToggle = probe1.transcript.snapshot.at(-1);
    expect(slotBeforeToggle?.kind).toBe('streaming');
    const partialPreview = slotBeforeToggle?.thinkingPreview?.text ?? '';
    expect(partialPreview.length).toBeGreaterThan(0);
    expect(partialPreview).not.toContain('详情');

    // 监视 thinkingDoc.update：true → false 折叠路径不得再白跑全量 thinkingDoc.update
    let thinkingDocUpdatesOnFold = 0;
    if (slotBeforeToggle?.thinkingDoc) {
      const origUpdate = slotBeforeToggle.thinkingDoc.update.bind(slotBeforeToggle.thinkingDoc);
      slotBeforeToggle.thinkingDoc.update = (text: string) => {
        thinkingDocUpdatesOnFold += 1;
        origUpdate(text);
      };
    }

    // t=50 窗内切回折叠（true → false）
    rig1.clock.advance(18);
    (rig1.backend as unknown as { toggleThinking(): void }).toggleThinking();
    rig1.pump();
    expect(thinkingDocUpdatesOnFold).toBe(0);
    // 窗内仍守住 300 ms 驻留窗不立即击穿
    expect(probe1.transcript.snapshot.at(-1)?.thinkingPreview?.text).toBe(partialPreview);

    // 推过 t=332 窗满：折叠标签自动冲出收敛到完整预览（修前永久卡在半截）
    rig1.clock.advance(320);
    const converged = probe1.transcript.snapshot.at(-1)?.thinkingPreview?.text ?? '';
    expect(converged).toContain('分析核心渲染引擎架构边界条件详情');
    expect(stripAnsi(rig1.io.bytes)).toContain('分析核心渲染引擎架构边界条件详情');
    rig1.backend.stop();

    // 场景 2：展开态未放行首包（3 行含 **规划方案**，entered=false）在 t=10 切折叠 → 活头、lastTailKind 与屏面即时同步
    const rig2 = makeInteractive({}, 24);
    (rig2.backend as unknown as { toggleThinking(): void }).toggleThinking();
    emit(rig2.backend, { type: 'agent_start' });
    emit(rig2.backend, { type: 'message_start', role: 'assistant' });
    emit(rig2.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '**规划方案**\n第2行\n第3行\n' }],
        timestamp: 1,
      } as AgentMessage,
    });
    rig2.clock.advance(10); // 尚未过首拍，entered=false、lastTailKind=null
    const probe2 = rig2.backend as unknown as {
      lastTailKind: 'thinking' | 'text' | null;
      thinkingHeaderBlockIndex: number | null;
      taskLine: { thinkingHeader: string | null };
    };
    expect(probe2.lastTailKind).toBeNull();
    expect(probe2.taskLine.thinkingHeader).toBeNull();

    rig2.io.bytes = '';
    (rig2.backend as unknown as { toggleThinking(): void }).toggleThinking();
    rig2.pump();
    expect(probe2.lastTailKind).toBe('thinking');
    expect(probe2.thinkingHeaderBlockIndex).toBe(0);
    expect(probe2.taskLine.thinkingHeader).toBe('规划方案');
    expect(stripAnsi(rig2.io.bytes)).toContain('规划方案');
    rig2.backend.stop();
  });

  it('【冷读 r2 回归锁】onRepaint() 与 stop() 复位 lastTailKind 与 thinkingHeaderBlockIndex，杜绝跨会话切焦 R134 首包状态串台', () => {
    const rig = makeInteractive({}, 24);
    // 会话 s1 流式思考块 0 确立 lastTailKind = 'thinking' 与 thinkingHeaderBlockIndex = 0
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: '**会话A标题**' }],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    const probe = rig.backend as unknown as {
      lastTailKind: 'thinking' | 'text' | null;
      thinkingHeaderBlockIndex: number | null;
      taskLine: { thinkingHeader: string | null };
    };
    expect(probe.lastTailKind).toBe('thinking');
    expect(probe.thinkingHeaderBlockIndex).toBe(0);

    // 切焦到后台在飞会话 s2：onRepaint 重建无流式槽并复位两项跨包账
    rig.backend.onEnvelope({ sessionId: 's2', event: { type: 'agent_start' } }, false);
    rig.backend.onRepaint('s2', [], null);
    expect(probe.lastTailKind).toBeNull();
    expect(probe.thinkingHeaderBlockIndex).toBeNull();

    // s2 收到 R134 首条思考块 0（纯散文无粗体标题）→ 正确建新块界（0 !== null）且不承接旧头
    rig.backend.onEnvelope(
      {
        sessionId: 's2',
        event: {
          type: 'message_update',
          role: 'assistant',
          partial: {
            role: 'assistant',
            content: [{ type: 'thinking', thinking: '纯散文思考首行\n' }],
            timestamp: 2,
          } as AgentMessage,
        },
      },
      true,
    );
    rig.pump();
    expect(probe.lastTailKind).toBe('thinking');
    expect(probe.thinkingHeaderBlockIndex).toBe(0);
    expect(probe.taskLine.thinkingHeader).toBeNull();

    // stop() 同样对称复位两项状态
    rig.backend.stop();
    expect(probe.lastTailKind).toBeNull();
    expect(probe.thinkingHeaderBlockIndex).toBeNull();
  });

  it('【冷读 r3 回归锁·MF1】authoritativeRepaint 单源保留 fixedDirty：短收尾挂起 agent_end(completed) 时按 ctrl+x o 排空后「✓ 用量」落地且忙态转轮离场', () => {
    const rig = makeInteractive({}, 24);
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const longBody = Array.from({ length: 40 }, (_, i) => `长正文行-${i}`).join('\n') + '\n';
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'text', text: longBody }],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.pump();
    // message_end 进入 200 ms 短收尾，随后 agent_end(completed) 挂起
    emit(rig.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: longBody }],
        usage: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, totalTokens: 1500 },
        stopReason: 'stop',
        timestamp: 2,
      } as AgentMessage,
    });
    emit(rig.backend, { type: 'agent_end', status: 'completed' });
    rig.pump();

    const probe = rig.backend as unknown as {
      taskLine: { taskState: string };
      pacer: { inTailDrain: boolean };
    };
    expect(probe.pacer.inTailDrain).toBe(true);
    expect(probe.taskLine.taskState).not.toBe('idle');

    // 用户在短收尾挂起态按 ctrl+x o（tools.toggle-expand → toggleToolCards → authoritativeRepaint）
    rig.io.bytes = '';
    rig.io.emitInput('\x18');
    rig.io.emitInput('o');
    rig.clock.advance(5);
    expect(probe.taskLine.taskState).toBe('idle');
    // 固定区须随帧落地：状态栏出现 ✓ 用量，而非被 authoritativeRepaint 吞掉 needFixed 令忙态转轮永久冻结
    expect(stripAnsi(rig.io.bytes)).toContain('✓');
    rig.backend.stop();
  });

  it('【冷读 r3 回归锁·MF2】owned 短收尾挂起态按 PgUp：先同步 flush 定稿行集再翻页，跨屏（新块未落视图→40 行定稿）可离底且超屏（旧块→60 行新正文）不跳锚', () => {
    const zeroUsage = { input: 100, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 200 };
    // 场景 A：60fps 帧窗内（lastFlushAt 刚落完前帧）40 行回复到达并经 message_end 进入短收尾，
    // OwnedDriver 仍持旧的不足一屏视图（尚未 flush 新槽）：短收尾挂起态按 PgUp 须先同步 flush 把 40 行定稿送入 OwnedDriver 再翻页
    const rigA = makeInteractive({ driver: ownedDriverFactory, fpsCap: 60 }, 24);
    emit(rigA.backend, { type: 'agent_start' });
    rigA.clock.advance(20); // 落完起跑帧（lastFlushAt = now），OwnedDriver 仍为空（不足一屏）
    emit(rigA.backend, { type: 'message_start', role: 'assistant' });
    const lines40 = Array.from({ length: 40 }, (_, i) => `跨屏定稿行-${String(i).padStart(2, '0')}`).join('\n') + '\n';
    emit(rigA.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: lines40 }], timestamp: 1 } as AgentMessage,
    });
    emit(rigA.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: lines40 }],
        usage: zeroUsage,
        stopReason: 'stop',
        timestamp: 2,
      } as AgentMessage,
    });
    emit(rigA.backend, { type: 'agent_end', status: 'completed' });
    const driverA = (rigA.backend as unknown as { driver: { transcriptInteraction: unknown } }).driver;
    expect(driverA.transcriptInteraction).toBeNull();

    // 帧窗内按 PgUp：若不先同步 flush()，OwnedDriver 仅见旧空视图导致 scrollBy 返 false、翻页彻底失效
    rigA.io.emitInput('\x1b[5~');
    expect(driverA.transcriptInteraction).not.toBeNull();
    rigA.clock.advance(40);
    // 帧落地后依然保持离底，不被延迟帧拉回底
    expect(driverA.transcriptInteraction).not.toBeNull();
    rigA.backend.stop();

    // 场景 B：已有 25 行前置历史（durable 消息，超一屏）落地 OwnedDriver，帧窗内新到 60 行回复进短收尾；
    // 按 PgUp 须先同步 flush 把 60 行定稿送入 OwnedDriver，从新 60 行底端上翻一页（落第 25–45 行区间）而非按旧 25 行历史跳回旧历史行 00
    const rigB = makeInteractive({ driver: ownedDriverFactory, fpsCap: 60 }, 24);
    const hist25 = Array.from({ length: 25 }, (_, i) => `前置历史-${String(i).padStart(2, '0')}`).join('\n');
    emit(rigB.backend, {
      type: 'message_end',
      message: { role: 'user', content: hist25, timestamp: 0 } as AgentMessage,
    });
    rigB.clock.advance(20); // 25 行前置历史落入 OwnedDriver（lastFlushAt = now）
    emit(rigB.backend, { type: 'agent_start' });
    emit(rigB.backend, { type: 'message_start', role: 'assistant' });
    const lines60 = Array.from({ length: 60 }, (_, i) => `超屏定稿行-${String(i).padStart(2, '0')}`).join('\n') + '\n';
    emit(rigB.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: lines60 }], timestamp: 1 } as AgentMessage,
    });
    emit(rigB.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: lines60 }],
        usage: zeroUsage,
        stopReason: 'stop',
        timestamp: 2,
      } as AgentMessage,
    });
    // 帧窗内按 PgUp
    rigB.io.bytes = '';
    rigB.io.emitInput('\x1b[5~');
    rigB.clock.advance(40);
    const screenB = stripAnsi(rigB.io.bytes);
    const driverB = (rigB.backend as unknown as { driver: { transcriptInteraction: unknown } }).driver;
    expect(driverB.transcriptInteraction).not.toBeNull();
    // 从最新 60 行底端上翻一页应停在「超屏定稿行-35」附近，绝不应因读旧快照跳锚回「前置历史-00」
    expect(screenB).not.toContain('前置历史-00');
    expect(screenB).toContain('超屏定稿行-35');
    rigB.backend.stop();
  });

  it('【冷读 r3 回归锁·MF3】并发压缩收态后展开思考活头不因 headSampler 缓存失步永久卡死「思考中」', () => {
    const rig = makeInteractive({ sessionId: SESSION }, 24);
    (rig.backend as unknown as { toggleThinking(): void }).toggleThinking(); // 展开思考
    emit(rig.backend, { type: 'agent_start' });
    emit(rig.backend, { type: 'message_start', role: 'assistant' });
    const baseThinking = '**计划方案**\n' + Array.from({ length: 24 }, (_, i) => `思考步骤 ${i}`).join('\n') + '\n';
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: baseThinking }],
        timestamp: 1,
      } as AgentMessage,
    });
    rig.clock.advance(32); // 首拍放行 1 行，entered = true、活头确立「计划方案」、队列仍积压 20 余行
    const probe = rig.backend as unknown as {
      taskLine: { taskState: string; thinkingHeader: string | null };
    };
    expect(probe.taskLine.taskState).toBe('thinking');
    expect(probe.taskLine.thinkingHeader).toBe('计划方案');

    // 并发压缩入场并收态：settleCompactionPresentation 调 goIdle → headSampler.reset → enterWorking
    emit(rig.backend, {
      type: 'compaction_progress',
      stage: 'planning',
      startedAt: rig.clock.now(),
    } as unknown as AgentEvent);
    rig.backend.applyCompactionEndMirror(SESSION, 'aborted');
    expect(probe.taskLine.taskState).toBe('working');
    expect(probe.taskLine.thinkingHeader).toBeNull();

    // 在下一拍 tick 前到达新思考增量（仅入队、releasedChanged = false）：不得在 working 态预填 headSampler.shown
    emit(rig.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: {
        role: 'assistant',
        content: [{ type: 'thinking', thinking: baseThinking + '追加思考行\n' }],
        timestamp: 2,
      } as AgentMessage,
    });
    // 下一拍 tick 放行思考行进入 syncReleasedStream → enterThinking(false) + headSampler.reset → 活头即刻领沿恢复「计划方案」
    rig.clock.advance(32);
    expect(probe.taskLine.taskState).toBe('thinking');
    expect(probe.taskLine.thinkingHeader).toBe('计划方案');
    rig.clock.advance(320);
    expect(probe.taskLine.thinkingHeader).toBe('计划方案');
    rig.backend.stop();
  });

  it('【冷读 r3 回归锁·minor1】短收尾挂起 agent_end(completed) 时按 Esc：排空自然归闲后不误发 onInterrupt 或 onInterruptAndResubmit', () => {
    const zeroUsage = { input: 100, output: 100, cacheRead: 0, cacheWrite: 0, totalTokens: 200 };
    const longBody = Array.from({ length: 40 }, (_, i) => `收尾行-${i}`).join('\n') + '\n';
    // 子场景 A：无 steer 队列 → Esc 只排空归闲，不向已完成 run 多发 onInterrupt
    const rigA = makeInteractive({}, 24);
    emit(rigA.backend, { type: 'agent_start' });
    emit(rigA.backend, { type: 'message_start', role: 'assistant' });
    emit(rigA.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: longBody }], timestamp: 1 } as AgentMessage,
    });
    rigA.pump();
    emit(rigA.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: longBody }],
        usage: zeroUsage,
        stopReason: 'stop',
        timestamp: 2,
      } as AgentMessage,
    });
    emit(rigA.backend, { type: 'agent_end', status: 'completed' });
    rigA.pump();

    rigA.io.emitInput('\x1b');
    escapePump(rigA.clock);
    expect(rigA.calls.interrupted).toEqual([]);
    rigA.backend.stop();

    // 子场景 B：有 steer 队列 + onInterruptAndResubmit → 排空归闲后不误调重提、不弹假提示、不残留 resubmitHintActive
    let resubmitCalls = 0;
    const rigB = makeInteractive(
      {
        queueGroupedFor: () => ({ steer: ['转向消息'], queued: [] }),
        onInterruptAndResubmit: () => {
          resubmitCalls += 1;
          return true;
        },
      },
      24,
    );
    emit(rigB.backend, { type: 'agent_start' });
    emit(rigB.backend, { type: 'message_start', role: 'assistant' });
    emit(rigB.backend, {
      type: 'message_update',
      role: 'assistant',
      partial: { role: 'assistant', content: [{ type: 'text', text: longBody }], timestamp: 1 } as AgentMessage,
    });
    rigB.pump();
    emit(rigB.backend, {
      type: 'message_end',
      message: {
        role: 'assistant',
        content: [{ type: 'text', text: longBody }],
        usage: zeroUsage,
        stopReason: 'stop',
        timestamp: 2,
      } as AgentMessage,
    });
    emit(rigB.backend, { type: 'agent_end', status: 'completed' });
    rigB.pump();

    rigB.io.bytes = '';
    rigB.io.emitInput('\x1b');
    escapePump(rigB.clock);
    const probeB = rigB.backend as unknown as { resubmitHintActive: boolean };
    expect(resubmitCalls).toBe(0);
    expect(rigB.calls.interrupted).toEqual([]);
    expect(probeB.resubmitHintActive).toBe(false);
    expect(stripAnsi(rigB.io.bytes)).not.toContain('已中断当前回复');
    rigB.backend.stop();
  });
});
