/**
 * /status 状态汇总副屏件测试（07 §4.1 命令面增补批）：buildStatusLines 行集
 * （段序 / 标签对齐 / 缺席诚实形 / env 白名单三键）直锁 + 副屏键面三件套
 * （Ctrl+C 打断 / Ctrl+D 先收屏再退出柄 / q 双轨退出闭锁）+ 开屏锚顶。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent } from '../../engine/index.js';
import { CellGrid, colorRgb, graphemeWidth, splitGraphemes, stringWidth } from '../../engine/index.js';
import { DARK_PALETTE, resolveTheme } from '../theme/index.js';
import {
  buildStatusFields,
  buildStatusLines,
  homeRelativePath,
  middleTruncatePath,
  PERMISSION_POLICY_WORDS,
  permissionsValue,
  StatusViewer,
  statusText,
} from './status-viewer.js';
import { contextRemainingPercent, formatTokensCompact, formatTokensCompactFixed } from './usage-viewer.js';
import type { StatusPanelData } from './status-viewer.js';

/** key 事件夹具 */
const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

/** 全量数据夹具（各缺席形测试局部覆写） */
const DATA: StatusPanelData = {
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
  env: [
    { key: 'BERRY_AGENT_MODEL', value: 'faux/test-model' },
    { key: 'BERRY_AGENT_DATA_DIR', value: null },
    { key: 'BERRY_AGENT_LOG_LEVEL', value: 'debug' },
  ],
};

/** 字段行取值（R87 排版 `  label:   value`——冒号后补齐 ≥2 空格） */
const rowOf = (lines: readonly string[], label: string): string | undefined =>
  lines.find((line) => line.startsWith(`  ${label}:`));
const valueOf = (line: string): string => line.slice(line.indexOf(':') + 1).replace(/^ +/, '');
const indexOfRow = (lines: readonly string[], label: string): number =>
  lines.findIndex((line) => line.startsWith(`  ${label}:`));

describe('buildStatusLines 行集构造（纯函数——R87 FieldFormatter 形）', () => {
  it('段序与行集：运行时（版本/模型+可用档计数/模型凭证）→ 会话（完整 id/工作区/轮次）→ 环境（数据目录/theme/env 三键并入同排版）', () => {
    const lines = buildStatusLines(DATA);
    expect(lines[0]).toBe('── 运行时 ──');
    // 冒号 + 补齐到值列：本卡最长标签 = env 键 BERRY_AGENT_LOG_LEVEL（17）→ 值列 2 + 17 + 1 + 2 = 22（env 行并入同排版）
    // 本卡最长标签 = env 键 BERRY_AGENT_LOG_LEVEL（21）→ 值列 2 + 21 + 1 + 2 = 26
    expect(rowOf(lines, '版本')).toBe(`  版本:${' '.repeat(26 - stringWidth('  版本:'))}0.2.0`);
    expect(buildStatusFields(DATA).fieldAt(1)?.valueCol).toBe(26);
    expect(valueOf(rowOf(lines, '模型')!)).toBe('faux/test-model（可用 3 档）');
    // 会话段：完整 sessionId（R87——短 id 退役）
    expect(lines).toContain('── 会话 ──');
    expect(valueOf(rowOf(lines, '会话')!)).toBe('sess-1234567890abcdef');
    expect(
      lines.some((line) => line.startsWith('  会话:') && line.includes('sess-123') && line.includes('abcdef')),
    ).toBe(true);
    expect(valueOf(rowOf(lines, '工作区')!)).toBe('berry-agent');
    expect(valueOf(rowOf(lines, '轮次')!)).toBe('7');
    // 环境段：数据目录 + theme 档 + env 三键（键名即标签——同排版同标签列）
    expect(lines).toContain('── 环境 ──');
    expect(valueOf(rowOf(lines, '数据目录')!)).toBe('/tmp/berry-home');
    expect(valueOf(rowOf(lines, '主题')!)).toBe('dark');
    expect(valueOf(rowOf(lines, 'BERRY_AGENT_MODEL')!)).toBe('faux/test-model');
    expect(valueOf(rowOf(lines, 'BERRY_AGENT_DATA_DIR')!)).toBe('未设');
    expect(valueOf(rowOf(lines, 'BERRY_AGENT_LOG_LEVEL')!)).toBe('debug');
  });

  it('缺席诚实形：dataDir null = :memory: 诊断形行；modelCount 0 = 模型目录空注记', () => {
    const lines = buildStatusLines({ ...DATA, dataDir: null, modelCount: 0 });
    expect(valueOf(rowOf(lines, '数据目录')!)).toContain(':memory:');
    expect(valueOf(rowOf(lines, '模型')!)).toBe('faux/test-model（模型目录空）');
  });

  it('git 支名行（V-3 注⑦——footer ⎇ 段退役承接受位）：在场推行 / null 不推行', () => {
    expect(buildStatusLines(DATA).every((line) => !line.startsWith('  git:'))).toBe(true);
    const lines = buildStatusLines({ ...DATA, gitHead: 'dev@2b8a94a' });
    const gitIdx = indexOfRow(lines, 'git');
    const wsIdx = indexOfRow(lines, '工作区');
    const turnsIdx = indexOfRow(lines, '轮次');
    expect(gitIdx).toBeGreaterThan(-1);
    expect(valueOf(lines[gitIdx]!)).toBe('dev@2b8a94a');
    expect(wsIdx).toBeLessThan(gitIdx);
    expect(gitIdx).toBeLessThan(turnsIdx);
    expect(buildStatusLines({ ...DATA, gitHead: '' }).every((line) => !line.startsWith('  git:'))).toBe(true);
  });

  it('今日行（V-4 注⑪⑤——footer 今日段退役迁此）：在场推行轮次后 / 零耗与缺席不推行', () => {
    expect(buildStatusLines(DATA).every((line) => !line.startsWith('  今日:'))).toBe(true);
    expect(buildStatusLines({ ...DATA, todaySpent: 0 }).every((line) => !line.startsWith('  今日:'))).toBe(true);
    const lines = buildStatusLines({ ...DATA, todaySpent: 12_345 });
    const todayLine = rowOf(lines, '今日')!;
    expect(valueOf(todayLine)).toBe('12.3K'); // 紧凑形单源 formatTokensCompact（07 篇 L278——修前红：千位分组「12,345」）
    const turnsIdx = indexOfRow(lines, '轮次');
    const envIdx = lines.indexOf('── 环境 ──');
    const todayIdx = lines.indexOf(todayLine);
    expect(turnsIdx).toBeGreaterThan(-1);
    expect(todayIdx).toBe(turnsIdx + 1); // 轮次后紧邻
    expect(todayIdx).toBeLessThan(envIdx);
  });

  it('轮次行缺席诚实形：turns null（焦点会话 driver 已拆——不可知）不推行（不虚报 0 行）', () => {
    const lines = buildStatusLines({ ...DATA, turns: null });
    expect(lines.every((line) => !line.startsWith('  轮次:'))).toBe(true);
    expect(valueOf(rowOf(buildStatusLines({ ...DATA, turns: 0 }), '轮次')!)).toBe('0');
  });

  it('模型凭证行（ob-2 态 + C-4 全明文翻裁值）：ready 携完整供血值 + R87 来源位', () => {
    const readyLines = buildStatusLines({ ...DATA, modelCredentialSource: '环境变量' });
    const readyLine = rowOf(readyLines, '模型凭证')!;
    expect(valueOf(readyLine)).toContain('ready');
    expect(valueOf(readyLine)).toContain('sk-status-full-9999'); // 完整值入面（全明文翻裁锁）
    expect(valueOf(readyLine)).toContain('（来源：环境变量）'); // R87 来源位
    const unLines = buildStatusLines({ ...DATA, modelCredential: 'unconfigured' });
    const unLine = rowOf(unLines, '模型凭证')!;
    expect(valueOf(unLine)).toContain('未配置——');
    expect(valueOf(unLine)).not.toContain('sk-status-full-9999');
    const readyIdx = indexOfRow(readyLines, '模型');
    const credIdx = indexOfRow(readyLines, '模型凭证');
    const sessionIdx = readyLines.indexOf('── 会话 ──');
    expect(readyIdx).toBeGreaterThan(-1);
    expect(credIdx).toBeGreaterThan(readyIdx);
    expect(credIdx).toBeLessThan(sessionIdx);
  });

  it('ready 供血值缺席防御形（开屏间隙配置变更——诚实缺席半句不空行）', () => {
    const lines = buildStatusLines({ ...DATA, modelCredentialKey: null });
    expect(valueOf(rowOf(lines, '模型凭证')!)).toContain('未设置——环境变量与模型绑定均未配置');
  });

  it('标签对齐按显示宽（CJK 双宽标签 + 值列同列起——R87 随最长标签现算）', () => {
    const lines = buildStatusLines(DATA);
    const versionLine = rowOf(lines, '版本')!;
    const themeLine = rowOf(lines, '主题')!;
    expect(versionLine.indexOf('0')).toBe(themeLine.indexOf('d'));
    const valueColOf = (line: string, value: string): number => stringWidth(line.slice(0, line.indexOf(value)));
    const credLine = rowOf(lines, '模型凭证')!;
    expect(valueColOf(credLine, 'ready')).toBe(valueColOf(versionLine, '0'));
    // 值列随本卡最长标签现算（env 键 21 > 「模型凭证」8）
    expect(valueColOf(credLine, 'ready')).toBe(stringWidth('BERRY_AGENT_LOG_LEVEL') + 2 + 1 + 2);
    expect(valueColOf(credLine, 'ready')).toBe(26);
    // 无 env 行的最小卡：最长标签「模型凭证」8 → 值列 13
    expect(
      buildStatusFields({ ...DATA, env: [] }).fieldAt(indexOfRow(buildStatusLines({ ...DATA, env: [] }), '模型凭证'))
        ?.valueCol,
    ).toBe(13);
  });

  it('行集不变式（E4——结构性锁）：全部数据行值起点列一致（env 键行并入同排版——单一标签列）+ 列宽 ≥ 最长标签 + 保留距', () => {
    for (const data of [DATA, { ...DATA, modelCredential: 'unconfigured' as const }]) {
      const lines = buildStatusLines(data);
      const parsed = lines
        .filter((line) => line !== '' && !line.startsWith('──'))
        .map((line) => line.match(/^(\s+)([^:]+):( {2,})(.*)$/)!)
        .map((m) => ({ label: m[2]!, pad: m[3]!.length, value: m[4]! }));
      expect(parsed).toHaveLength(lines.filter((line) => line !== '' && !line.startsWith('──')).length);
      const valueCols = new Set(parsed.map((p) => stringWidth(p.label) + p.pad + 1));
      expect(valueCols.size).toBe(1); // 单一标签列（R87：env 键行与标签段同列）
      const labelCol = valueCols.values().next().value as number;
      expect(labelCol).toBeGreaterThanOrEqual(Math.max(...parsed.map((p) => stringWidth(p.label))) + 1 + 2);
    }
  });
});

describe('R87 行集增六行 + 模型行思考档（07 篇 L293 批注——Codex card.rs:857-895）', () => {
  it('【完全访问勘正修前红】权限行：三档 sandbox × 三档 policy 恒取通式 `原词（策略词）`——danger + never 显「无沙箱（never）」（never = 直接拒，「完全访问」与机制相反）；装配缺席不推行', () => {
    expect(permissionsValue('只读', 'ask')).toBe('只读（ask）');
    expect(permissionsValue('只读', 'never')).toBe('只读（never）');
    expect(permissionsValue('工作区写', 'ask')).toBe('工作区写（ask）');
    expect(permissionsValue('工作区写', 'never')).toBe('工作区写（never）');
    expect(permissionsValue('无沙箱', 'ask')).toBe('无沙箱（ask）');
    expect(permissionsValue('无沙箱', 'never')).toBe('无沙箱（never）'); // 修前红锚：特判「完全访问」翻为通式
    expect(permissionsValue('无沙箱', 'on-request')).toBe('无沙箱（on-request）'); // 等值子断言（修前回落裸词同串——非红锚，词表键锁见下例）
    const lines = buildStatusLines({
      ...DATA,
      permissions: permissionsValue('无沙箱', 'never'),
      instructionsFile: null,
    });
    expect(valueOf(rowOf(lines, '权限')!)).toBe('无沙箱（never）'); // 修前红锚（整卡渲染行值）
    expect(valueOf(rowOf(lines, '指令文件')!)).toBe('<无>'); // 缺席 `<无>`
    expect(valueOf(rowOf(buildStatusLines({ ...DATA, instructionsFile: 'AGENTS.md' }, undefined), '指令文件')!)).toBe(
      'AGENTS.md',
    );
    expect(buildStatusLines(DATA).some((line) => line.startsWith('  权限:') || line.startsWith('  指令文件:'))).toBe(
      false,
    ); // 旧装配不推行
    // 行序：运行时段 版本 → 模型 → 模型凭证 → 权限 → 指令文件
    const order = ['版本', '模型', '模型凭证', '权限', '指令文件'].map((label) => indexOfRow(lines, label));
    expect(order.every((idx, i) => idx > (i === 0 ? -1 : order[i - 1]!))).toBe(true);
  });

  it('【修前红】策略词表 PERMISSION_POLICY_WORDS 四值齐（ask / on-request / auto-approve / never——R190 三值补全 + 2026-12-07 闭集四值；未登记词回落裸词）', () => {
    expect(Object.keys(PERMISSION_POLICY_WORDS).sort()).toEqual(['ask', 'auto-approve', 'never', 'on-request']);
    expect(PERMISSION_POLICY_WORDS['on-request']).toBe('on-request');
    expect(PERMISSION_POLICY_WORDS).toEqual({
      ask: 'ask',
      'on-request': 'on-request',
      'auto-approve': 'auto-approve',
      never: 'never',
    });
    // 权限行通式：「无沙箱（auto-approve）」不回落裸词形（修前 auto-approve 未登记——permissionsValue 回落原词恰等，词面不可辨；锁表在场）
    expect(permissionsValue('无沙箱', 'auto-approve')).toBe('无沙箱（auto-approve）');
  });

  it('【修前红】模型行括号段附当前思考级别 dim（「（可用 3 档 · 思考 高）」——note 尾段）；缺席不出思考位', () => {
    const fields = buildStatusFields({ ...DATA, thinkingLevel: '高' });
    const modelLine = rowOf(fields.lines, '模型')!;
    expect(valueOf(modelLine)).toBe('faux/test-model（可用 3 档 · 思考 高）'); // 装配位自 THINKING_LEVEL_SHORT 铸裸档词「高」
    const geometry = fields.fieldAt(fields.lines.indexOf(modelLine))!;
    expect(geometry.noteStart).not.toBeUndefined();
    expect(fields.lines[fields.lines.indexOf(modelLine)]!.slice(geometry.noteStart)).toBe('（可用 3 档 · 思考 高）');
    expect(valueOf(rowOf(buildStatusLines(DATA), '模型')!)).toBe('faux/test-model（可用 3 档）'); // 思考位缺席
    // 渲染：括号段格 dim、模型名格默认色
    const viewer = new StatusViewer({ data: { ...DATA, thinkingLevel: '高' }, onExit: () => {} });
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    const modelRow = 1 + fields.lines.indexOf(modelLine);
    const noteCol = stringWidth(modelLine.slice(0, geometry.noteStart!)); // UTF-16 下标 → 显示列
    expect(grid.getCell(modelRow, noteCol)?.grapheme).toBe('（');
    expect(grid.getCell(modelRow, noteCol)?.style?.dim).toBe(true);
    expect(grid.getCell(modelRow, noteCol + 4)?.style?.dim).toBe(true); // 「可用」位
    expect(grid.getCell(modelRow, geometry.valueCol)?.style?.dim).toBeUndefined(); // 值首格默认色
    expect(grid.getCell(modelRow, 0)?.style?.dim).toBe(true); // 标签 dim
  });

  it('【B-F5 修前红】40 列窄屏长模型名折行：续段横跨 noteStart 时注记整段（含续段内括号起始与后续行）恒 dim、值尾保默认色', () => {
    const longData: StatusPanelData = {
      ...DATA,
      env: [], // 无 env 行使标签列稳定紧凑（值列 13）
      model: 'anthropic/claude-sonnet-4-5-20250929',
      thinkingLevel: '高',
    };
    const width = 40;
    const viewer = new StatusViewer({ data: longData, onExit: () => {} });
    const grid = new CellGrid(width, Math.max(3, viewer.measure(width)));
    viewer.render(grid, { row: 0, col: 0, width, height: grid.rows });
    const readLine = (r: number): string => {
      let s = '';
      for (let c = 0; c < width; c++) s += grid.getCell(r, c)?.grapheme ?? ' ';
      return s.trimEnd();
    };
    // 找到包含 `（可用` 的续段行（40 列下模型名折行后 `（` 落在第 2 视觉行中间）
    let openRow = -1;
    let openCol = -1;
    for (let r = 1; r < grid.rows - 1; r++) {
      const text = readLine(r);
      if (text.includes('（可用')) {
        openRow = r;
        for (let c = 0; c < width; c++) {
          if (grid.getCell(r, c)?.grapheme === '（') {
            openCol = c;
            break;
          }
        }
        break;
      }
    }
    expect(openRow).toBeGreaterThan(1);
    expect(openCol).toBeGreaterThan(13); // 确证 `（` 落在续段正文后半段而非段首
    // `（` 之前的续段值字符（模型名尾段 `9`）仍为默认色（非 dim）
    expect(grid.getCell(openRow, openCol - 1)?.grapheme).toBe('9');
    expect(grid.getCell(openRow, openCol - 1)?.style?.dim).toBeUndefined();
    // `（` 及其后续所有注记格（含同续段后续字符与下一续段行）均须 dim
    expect(grid.getCell(openRow, openCol)?.style?.dim).toBe(true);
    expect(grid.getCell(openRow, openCol + 2)?.style?.dim).toBe(true); // 「可」位
    const nextRowText = readLine(openRow + 1);
    expect(nextRowText).toContain('）');
    expect(grid.getCell(openRow + 1, 13)?.style?.dim).toBe(true);
  });

  it('【修前红】会话行值 == 完整 sessionId；title 空时无会话题行、origin≠fork 无派生自行', () => {
    const lines = buildStatusLines(DATA);
    expect(valueOf(rowOf(lines, '会话')!)).toBe('sess-1234567890abcdef');
    expect(lines.some((line) => line.startsWith('  会话题:'))).toBe(false);
    expect(lines.some((line) => line.startsWith('  派生自:'))).toBe(false);
    const titled = buildStatusLines({ ...DATA, sessionTitle: '修复登录', forkedFrom: 'sess-parent0000' });
    expect(valueOf(rowOf(titled, '会话题')!)).toBe('修复登录');
    expect(valueOf(rowOf(titled, '派生自')!)).toBe('sess-parent0000');
    expect(indexOfRow(titled, '会话题')).toBe(indexOfRow(titled, '会话') + 1);
    expect(indexOfRow(titled, '派生自')).toBe(indexOfRow(titled, '会话题') + 1);
    expect(indexOfRow(titled, '工作区')).toBe(indexOfRow(titled, '派生自') + 1);
    // 空白题同缺席
    expect(buildStatusLines({ ...DATA, sessionTitle: '  ' }).some((line) => line.startsWith('  会话题:'))).toBe(false);
  });

  it('【修前红】Token 用量行 == compact(input+output) total（… input + … output）且 cacheRead 变动不改 total 段；上下文行 max 缺席省行', () => {
    const usage = { input: 1_500, output: 500 };
    const lines = buildStatusLines({ ...DATA, tokenUsage: usage, context: { used: 12_345, max: 200_000 } });
    expect(valueOf(rowOf(lines, 'Token 用量')!)).toBe('2K total（1.5K input + 500 output）'); // formatTokensCompact 单源
    expect(valueOf(rowOf(lines, '上下文')!)).toBe('剩 100% · 12.3K / 200K'); // 剩余率 = contextRemainingPercent（12K 基线——footer 同式同值）
    expect(lines).toContain('── 用量 ──');
    // 用量段在会话段之后、环境段之前
    expect(lines.indexOf('── 用量 ──')).toBeGreaterThan(lines.indexOf('── 会话 ──'));
    expect(lines.indexOf('── 用量 ──')).toBeLessThan(lines.indexOf('── 环境 ──'));
    // 批 D·③ 三面同形分形：used 在场 ∧ 帽缺席 = 裸呈紧凑值（/status 不省行）；
    // used 缺席 ∧ 窗在场 = 值位「用量未知」+ 注文 ` · <窗>`；两者皆缺席 = 整段缺席
    const maxAbsent = buildStatusLines({ ...DATA, tokenUsage: usage, context: { used: 12_345, max: null } });
    expect(valueOf(rowOf(maxAbsent, '上下文')!)).toBe('12.3K');
    const usedAbsent = buildStatusLines({ ...DATA, tokenUsage: usage, context: { used: null, max: 200_000 } });
    expect(valueOf(rowOf(usedAbsent, '上下文')!)).toBe('用量未知 · 200K');
    expect(
      buildStatusLines({ ...DATA, tokenUsage: usage, context: { used: null, max: null } }).some((line) =>
        line.startsWith('  上下文:'),
      ),
    ).toBe(false);
    expect(buildStatusLines(DATA).some((line) => line === '── 用量 ──')).toBe(false);
  });

  it('【判别锁】快照位不补位——今日 / Token 用量（值段 + 括注两读数）/ 上下文（已用 + 上限）整串等值（07 篇 L278 ⑤(a)；夹具五读数全取补位类）', () => {
    // 上条经 valueOf 取值——剥前导空格、对「数前补位」不具判别力；本条整串等值（值列取本卡实算）。
    // 夹具：1,100 → `1.1K`（补 1）/ 2,000 → `2K`（补 3）/ 12,000 → `12K`（补 2）/ 20,000 → `20K`（补 2）
    // ——定宽形逐读数前多出前导空格，整串必不等
    const data: StatusPanelData = {
      ...DATA,
      todaySpent: 1_100,
      tokenUsage: { input: 1_100, output: 2_000 },
      context: { used: 12_000, max: 20_000 },
    };
    const fields = buildStatusFields(data);
    const lines = fields.lines;
    const expectRow = (label: string, value: string): void => {
      const line = rowOf(lines, label);
      const valueCol = fields.fieldAt(lines.indexOf(line!))?.valueCol;
      const head = `  ${label}:`;
      expect(line).toBe(head + ' '.repeat(valueCol! - stringWidth(head)) + value);
    };
    expectRow('今日', '1.1K');
    expectRow('Token 用量', '3.1K total（1.1K input + 2K output）');
    expectRow('上下文', `剩 ${contextRemainingPercent(12_000, 20_000)}% · 12K / 20K`);
    // 夹具自证：五读数在两形下逐个不同串（否则本条对补位不具判别力）
    for (const n of [1_100, 2_000, 3_100, 12_000, 20_000])
      expect(formatTokensCompactFixed(n), `n=${n}`).not.toBe(formatTokensCompact(n));
  });
});

describe('R87 排版（07 篇 L293——续行对齐值列、窄宽退回外缩进、工作区不截断）', () => {
  const renderViewer = (data: StatusPanelData, width: number): { grid: CellGrid; viewer: StatusViewer } => {
    const viewer = new StatusViewer({ data, onExit: () => {} });
    const grid = new CellGrid(width, Math.max(3, viewer.measure(width)));
    viewer.render(grid, { row: 0, col: 0, width, height: grid.rows });
    return { grid, viewer };
  };
  const readLine = (grid: CellGrid, row: number, width: number): string => {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  };
  /** 自显示列起取尾（JS slice 按码元——CJK 标签双宽须按列切） */
  const fromCol = (text: string, col: number): string => {
    let used = 0;
    let out = '';
    for (const g of splitGraphemes(text)) {
      if (used >= col) out += g;
      else used += graphemeWidth(g);
    }
    return out;
  };

  it('【修前红】44 列宽下超宽工作区值折为多行、续行首列 = 值列、前缀 dim；无 …（截断锁翻写——路径完整）', () => {
    const path = '/Users/alice/work/very/deep/nested/berry-agent';
    const lines = buildStatusLines({ ...DATA, cwdFull: path });
    const wsLine = rowOf(lines, '工作区')!;
    expect(wsLine.endsWith(path)).toBe(true); // 不截断
    expect(wsLine).not.toContain('…');
    const valueCol = buildStatusFields({ ...DATA, cwdFull: path }).fieldAt(lines.indexOf(wsLine))!.valueCol; // 26
    const { grid } = renderViewer({ ...DATA, cwdFull: path }, 44);
    // 视觉行位扫描定位（前序行可能已折多行——逻辑行下标 ≠ 视觉行位）
    const wsRow = Array.from({ length: grid.rows }, (_, r) => r).find((r) =>
      readLine(grid, r, 44).startsWith('  工作区:'),
    )!;
    const first = readLine(grid, wsRow, 44);
    const second = readLine(grid, wsRow + 1, 44);
    expect(first.startsWith('  工作区:')).toBe(true);
    expect(fromCol(first, valueCol)).toBe('/Users/alice/work/'); // 值段首块（词折按路径段断——44 列下 18 列可用）
    expect(second.startsWith(' '.repeat(valueCol))).toBe(true); // 续行自值列起
    expect(second.trimStart()).not.toBe('');
    expect(grid.getCell(wsRow + 1, 0)?.style?.dim).toBe(true); // 续行前缀 dim
    expect(grid.getCell(wsRow + 1, valueCol)?.style?.dim).toBeUndefined(); // 正文默认色
    // 逐续行拼接（去前缀）== 原路径（无 … 无丢字）
    let joined = fromCol(first, valueCol);
    for (let r = wsRow + 1; r < grid.rows - 1; r++) {
      const row = readLine(grid, r, 44);
      if (!row.startsWith(' '.repeat(valueCol))) break; // 下一逻辑行（git/轮次……）起
      joined += row.trimStart();
    }
    expect(joined).toBe(path);
    for (let r = 1; r < grid.rows - 1; r++) expect(stringWidth(readLine(grid, r, 44))).toBeLessThanOrEqual(44);
  });

  it('【修前红】列宽 ≤ 标签列 + 4 时续行退回 2 空格外缩进不溢出', () => {
    const path = '/Users/alice/work/very/deep/nested/berry-agent';
    const { grid } = renderViewer({ ...DATA, cwdFull: path }, 29); // 值列 26 → 可用 3 < 4 → 退回 2
    const wsRow = Array.from({ length: grid.rows }, (_, r) => r).find((r) =>
      readLine(grid, r, 29).startsWith('  工作区:'),
    )!;
    const second = readLine(grid, wsRow + 1, 29);
    expect(second.startsWith('  ')).toBe(true);
    expect(second.startsWith('   ')).toBe(false);
    for (let r = 1; r < grid.rows - 1; r++) expect(stringWidth(readLine(grid, r, 29))).toBeLessThanOrEqual(29);
  });

  it('【修前红】`c` 键复制：onCopy 收到整段状态文本（statusText 纯函数——与行集同源）；注入缺席键无效', () => {
    const copies: string[] = [];
    const viewer = new StatusViewer({ data: DATA, onExit: () => {}, onCopy: (text) => copies.push(text) });
    expect(viewer.handleEvent(k('c'))).toBe(true);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toBe(statusText(DATA));
    expect(copies[0]).toContain('── 运行时 ──');
    expect(valueOf(copies[0]!.split('\n').find((l) => l.startsWith('  版本:'))!)).toBe('0.2.0'); // 行集同源（纯文本）
    // kitty text 轨
    viewer.handleEvent({ kind: 'text', text: 'c' } as InputEvent);
    expect(copies).toHaveLength(2);
    // 底行提示含 c 复制段
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    expect(readLine(grid, grid.rows - 1, 60)).toContain('c 复制');
    // 注入缺席：c 归 ScrollView（不消费不复制）、底行无 c 段
    const bare = new StatusViewer({ data: DATA, onExit: () => {} });
    expect(bare.handleEvent(k('c'))).toBe(true); // 模态终局吞
    const grid2 = new CellGrid(60, Math.max(3, bare.measure(60)));
    bare.render(grid2, { row: 0, col: 0, width: 60, height: grid2.rows });
    expect(readLine(grid2, grid2.rows - 1, 60)).not.toContain('c 复制');
  });
});

describe('工作区行全路径（挖掘 44 轮件 C——codex /status Directory 行对标；R87 起不截断）', () => {
  it('A1 cwdFull 全路径入行（columns 缺席零截断；R87 起 columns 在场亦不截断——兼容位零消费）', () => {
    const path = '/Users/alice/work/very/deep/nested/berry-agent';
    for (const columns of [undefined, 40]) {
      const lines = buildStatusLines({ ...DATA, cwdFull: path }, columns);
      const ws = rowOf(lines, '工作区')!;
      expect(ws.endsWith(path)).toBe(true);
      expect(ws).not.toContain('…');
    }
  });

  it('A2 ~ 相对形入行：cwdFull 在场优先于 cwdLabel（装配位 homeRelativePath 产物直呈）', () => {
    const lines = buildStatusLines({ ...DATA, cwdFull: '~/work/berry-agent' });
    expect(valueOf(rowOf(lines, '工作区')!)).toBe('~/work/berry-agent');
  });

  it('A3 homeRelativePath 直测六态', () => {
    expect(homeRelativePath('/Users/alice/work/proj', '/Users/alice')).toBe('~/work/proj'); // 家下相对形
    expect(homeRelativePath('/Users/alice', '/Users/alice')).toBe('~'); // 恰为家
    expect(homeRelativePath('/Users/aliceish', '/Users/alice')).toBe('/Users/aliceish'); // 段界不误吃
    expect(homeRelativePath('/tmp/x', '/Users/alice')).toBe('/tmp/x'); // 家外直呈
    expect(homeRelativePath('/Users/alice/work', '')).toBe('/Users/alice/work'); // 空 home 守卫
    expect(homeRelativePath('/Users/alice/work', '/Users/alice/')).toBe('~/work'); // 尾斜杠归一
  });

  it('A4 middleTruncatePath 纯函数维持（/status 不再消费——他面复用与直锁）：段形中截 / 超长首段兜底 / 0 与负宽 / CJK 宽计量', () => {
    // 段形中截：保首尾段 + 中部 …（含临帽边界）
    expect(middleTruncatePath('/Users/alice/work/very/deep/nested/berry-agent', 30)).toBe('/Users/…/berry-agent');
    expect(middleTruncatePath('~/code/berry-agent', 15)).toBe('~/…/berry-agent');
    // 兜底头尾配额：不足三段 / 超长首段使段形仍超宽 → 字素宽 floor/ceil 对半 + … 居中
    expect(middleTruncatePath('~/berry-agent', 6)).toBe('~/…ent');
    expect(middleTruncatePath('/averyveryverylongsegment/mid/berry-agent-x', 12)).toBe('/aver…gent-x');
    // 0 / 负宽守卫：返空串
    expect(middleTruncatePath('/a/b/c', 0)).toBe('');
    expect(middleTruncatePath('/a/b/c', -3)).toBe('');
    // CJK 宽计量不撕半字：不越帽、含 …、保起首 /
    const cjk = middleTruncatePath('/Users/alice/工作区目录/超长中文名称的项目', 20);
    expect(stringWidth(cjk)).toBeLessThanOrEqual(20);
    expect(cjk.includes('…')).toBe(true);
    expect(cjk.startsWith('/')).toBe(true);
  });
});

describe('StatusViewer 副屏件', () => {
  /** 读回一行（trimEnd） */
  function readRow(grid: CellGrid, row: number, width: number): string {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  }

  it('落位：头行（会话短 id）+ 首段行集 + 底行提示；开屏锚顶（长内容 offset 0）', () => {
    const viewer = new StatusViewer({ data: DATA, onExit: () => {} });
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    expect(readRow(grid, 0, 60)).toBe('◉ 状态汇总 · 会话 sess-123');
    expect(readRow(grid, 1, 60)).toBe('── 运行时 ──'); // 开屏锚顶——首段是第一行（贴尾语义被 scrollToTop 破）
    expect(readRow(grid, grid.rows - 1, 60)).toBe('q/esc 返回 · ↑↓/pgup/pgdn/home/end 滚动');
    expect(viewer.scrollOffset).toBe(0); // 全量行集超出视口——锚顶律直锁
  });

  it('q 退出（key 轨 + text 轨两形）——闭锁单次', () => {
    const onExit = vi.fn();
    const viewer = new StatusViewer({ data: DATA, onExit });
    expect(viewer.handleEvent(k('q'))).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(viewer.handleEvent({ kind: 'text', text: 'q' } as InputEvent)).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1); // 闭锁——竞发防御
  });

  it('Esc 同 q 退出', () => {
    const onExit = vi.fn();
    const viewer = new StatusViewer({ data: DATA, onExit });
    viewer.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+C = 收屏不打断（R157 只读 viewer 族定值——onExit 调、onInterrupt 未调）', () => {
    const onExit = vi.fn();
    const onInterrupt = vi.fn();
    const viewer = new StatusViewer({ data: DATA, onExit, onInterrupt });
    viewer.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
  });

  it('Ctrl+D = 半页下不退出（R157 只读 viewer 族定值——onExit/onQuit 均未调）', () => {
    const calls: string[] = [];
    const viewer = new StatusViewer({
      data: DATA,
      onExit: () => calls.push('exit'),
      onQuit: () => calls.push('quit'),
    });
    viewer.handleEvent(k('d', { ctrl: true }));
    expect(calls).toEqual([]);
  });

  it('未消费键终局吞（模态独占）——enter 不逃逸', () => {
    const viewer = new StatusViewer({ data: DATA, onExit: () => {} });
    expect(viewer.handleEvent(k('enter'))).toBe(true);
  });
});

describe('StatusViewer 分段头取色（V-3 注⑨①——面板分段线承接 weakRule 取色链）', () => {
  /** 读回一行（trimEnd） */
  function readRow(grid: CellGrid, row: number, width: number): string {
    let out = '';
    for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
    return out.trimEnd();
  }

  /** 自定义板夹具（text 定义形——weakRule 在场：#e6edf3 混 #0d1117 = #383d43） */
  const WEAK_THEME = resolveTheme(
    {
      dark: true,
      colors: { ...DARK_PALETTE.colors, text: { r: 230, g: 237, b: 243 }, userMessageBg: { r: 16, g: 16, b: 16 } },
    },
    'truecolor',
    { r: 13, g: 17, b: 23 },
  );

  it('weakRule 在场 → 「── 段 ──」行整行弱线色（dim 不叠加）；正文行不着线色', () => {
    expect(WEAK_THEME.weakRule).toEqual(colorRgb('#383d43')); // 混合基自证（修前红锚——键未铸即此行红）
    const viewer = new StatusViewer({ data: DATA, onExit: () => {}, theme: WEAK_THEME });
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    expect(readRow(grid, 1, 60)).toBe('── 运行时 ──'); // 锚位自证（行 1 = 首段头）
    expect(grid.getCell(1, 0)?.style?.fg).toEqual(WEAK_THEME.weakRule); // 修前红：旧形恒 dim 无 fg
    expect(grid.getCell(1, 6)?.style?.fg).toEqual(WEAK_THEME.weakRule); // 段名中段同律（整行一致）
    expect(grid.getCell(1, 0)?.style?.dim).toBeUndefined(); // 弱线色在场 dim 不叠加
    expect(grid.getCell(2, 0)?.style?.fg).toBeUndefined(); // 正文行不沿线色（值行裸样式）
  });

  it('键缺席（DEFAULT_THEME）→ dim 回退既有形（弱线色缺位不破相）', () => {
    const viewer = new StatusViewer({ data: DATA, onExit: () => {} }); // 缺省 theme = DEFAULT_THEME（键缺席）
    const grid = new CellGrid(60, Math.max(3, viewer.measure(60)));
    viewer.render(grid, { row: 0, col: 0, width: 60, height: grid.rows });
    expect(grid.getCell(1, 0)?.style?.dim).toBe(true); // 回退腿：dim 既有形
    expect(grid.getCell(1, 0)?.style?.fg).toBeUndefined();
  });
});
