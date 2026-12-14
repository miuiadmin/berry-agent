/**
 * host/session-export 单元测试（07 §4.1 命令面增补批 C2——markdown 拼装
 * 单源 + 落盘腿 + 命令腿）。
 *
 * 钉死：空会话仅文档头骨架（空壳导出亦是真答复）/ 轮次分节 + thinking
 * 折叠行 + 工具卡简行三呈现位 / 落盘路径律（exports/<id>-<时间戳>.md）/
 * 命令腿会话解析序（显式 id > 命令锚 > focusedId）与 SESSION_NOT_FOUND
 * fail-loud 回执。事件构造直用 contracts SessionEvent（deriveMessages 真
 * fold——拼装格式锁在投影真源之上，非 mock 投影）。
 */
import { mkdtempSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import type { SessionEvent } from '../contracts/index.js';
import type { TextContent, ThinkingContent, ToolCallBlock } from '../contracts/llm.js';
import type { AgentMessage } from '../contracts/messages.js';
import type { ContentBlock } from '../session/index.js';
import { KNOWN_FORMAT, SUPPORTED_VERSION } from '../session/index.js';

import {
  lastResponseMarkdownOf,
  renderSessionJsonl,
  renderSessionMarkdown,
  runSessionExportCommand,
  scanSessionExportFlags,
  SESSION_EXPORT_USAGE,
  writeDiagnosticsFile,
  writeSessionExport,
  type SessionExportCommandDeps,
} from './session-export.js';

/** 造事件 helper（time 与 seq 同值——测试确定性） */
function evt(seq: number, type: string, data: unknown = {}): SessionEvent {
  return { type, seq, time: seq, data };
}

/** 固定导出时刻（文档头/文件名时间戳确定性——2026-09-16T00:00:00Z） */
const NOW = Date.parse('2026-09-16T00:00:00Z');

/** 临时目录族 */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 一轮完整对话事件（user → thinking+text 助手 → 工具调用对 → 收尾助手） */
function dialogueEvents(): SessionEvent[] {
  return [
    evt(0, 'turn/start'),
    evt(1, 'user/message', { content: '帮我读配置' }),
    evt(2, 'assistant/message', {
      content: [
        { type: 'thinking', thinking: '先看文件再答复' },
        { type: 'text', text: '好的，先读取。' },
      ],
      stopReason: 'toolUse',
    }),
    evt(3, 'tool/call', { toolCallId: 'c1', name: 'read', arguments: '{"path":"x"}' }),
    evt(4, 'tool/result', { toolCallId: 'c1', content: '文件内容' }),
    evt(5, 'assistant/message', { content: [{ type: 'text', text: '读完了。' }], stopReason: 'end' }),
    evt(6, 'turn/end', { reason: 'completed' }),
  ];
}

describe('renderSessionMarkdown 拼装单源', () => {
  it('空会话 = 仅文档头骨架照落盘（不拒）', () => {
    const markdown = renderSessionMarkdown({
      events: [],
      meta: { sessionId: 's-empty', title: '某标题', workspaceRoot: '/tmp/ws', createdAt: 1 },
      now: NOW,
    });
    expect(markdown).toContain('# 会话导出 `s-empty`');
    expect(markdown).toContain('- 标题：某标题');
    expect(markdown).toContain('- 工作区：/tmp/ws');
    expect(markdown).toContain('- 创建时间：1970-01-01T00:00:00.001Z');
    expect(markdown).toContain('- 导出时间：2026-09-16T00:00:00.000Z');
    expect(markdown).toContain('- 事件数：0');
    // 空会话无正文段——分隔线与轮次节不出现（骨架即全文）
    expect(markdown).not.toContain('---');
    expect(markdown).not.toContain('轮次');
  });

  it('文档头标题净化（第五役 G6 存量脏 title 双保险）：逃逸序列/控制字节/零宽剥除，净化归空不落行', () => {
    // 修前红：meta.title 原样落盘——markdown 是终端外又一落屏载体（编辑器/
    //   less/cat 呈看导出文件时逃逸序列可被解释）；写路物化已源头净化，此面
    //   兜旧码落库的脏 title
    const markdown = renderSessionMarkdown({
      events: [],
      meta: { sessionId: 's-dirty', title: '\x1b]0;evil\x07实\x00际​标题' },
      now: NOW,
    });
    expect(markdown).toContain('- 标题：实际标题');
    expect(markdown).not.toContain('\x1b');
    expect(markdown).not.toContain('\x00');
    expect(markdown).not.toContain('​');
    // 净化归空（不可见形态）诚实退行缺席——不落空标题行
    const invisible = renderSessionMarkdown({
      events: [],
      meta: { sessionId: 's-invisible', title: '\x1b[2J​' },
      now: NOW,
    });
    expect(invisible).not.toContain('标题');
  });

  it('正文/折叠行控制字节消毒（title 位同威胁模型的正文面）：ESC/OSC/CSI/BEL/NUL 不入产物，可见文字与多行结构保形', () => {
    // 修前红：user 正文 / assistant text / thinking·错误折叠行 / 工具参数与
    //   结果简行原样落产物——markdown 是终端外又一落屏载体（less/cat 呈看
    //   导出文件时逃逸序列可被终端解释：OSC 52 写剪贴板 / OSC 0 改窗题 /
    //   CSI 清屏）；title 位已消毒（上文 G6 双保险），正文位同载体同数据类
    //   （durable 事件含模型生成文本/用户输入/工具输出读的任意文件内容）。
    //   实证：JS \s 不含 ESC(0x1b)/BEL(0x07)/NUL(0x00)/C1(0x80-0x9f)——
    //   foldLine 的 \s+ 折叠对逃逸序列原样放行
    const markdown = renderSessionMarkdown({
      events: [
        evt(0, 'turn/start'),
        evt(1, 'user/message', { content: '净屏\x1b[2J与振铃\x07和空\x00字\n\n第二段' }),
        evt(2, 'assistant/message', {
          content: [
            { type: 'thinking', thinking: '想\x1b]52;c;aGVsbG8=\x1b\\剪' },
            { type: 'text', text: '答\x1b]0;pwn\x07复' },
          ],
          stopReason: 'toolUse',
        }),
        evt(3, 'tool/call', { toolCallId: 'c1', name: 'read', arguments: '参\x1b[31m数' }),
        evt(4, 'tool/result', { toolCallId: 'c1', content: '出\x1b]0;pwn\x07果' }),
        evt(5, 'assistant/message', {
          content: [{ type: 'text', text: '终' }],
          stopReason: 'error',
          errorMessage: '错\x1b[2K误',
        }),
        evt(6, 'turn/end', { reason: 'completed' }),
      ],
      meta: { sessionId: 's-ctrl' },
      now: NOW,
    });
    // 六呈现位（正文二 + 折叠行二 + 简行二）控制字节/逃逸序列全链不入产物
    expect(markdown).not.toContain('\x1b');
    expect(markdown).not.toContain('\x07');
    expect(markdown).not.toContain('\x00');
    // 消毒只剥不可见形——可见文字与正文多行结构保形（与 title 折叠单行语义不同）
    expect(markdown).toContain('净屏与振铃和空字\n\n第二段');
    expect(markdown).toContain('> [thinking] 想剪');
    expect(markdown).toContain('答复');
    expect(markdown).toContain('参数'); // 工具参数简行（CSI SGR 剥除后余可见字）
    expect(markdown).toContain('结果：出果'); // 工具结果简行（OSC 0 剥除后余可见字）
    expect(markdown).toContain('> [错误] 错误');
  });

  it('折叠行长度注记按消毒后可见字数计（隐形字节不计数不触发注记）', () => {
    const visible = '思'.repeat(110); // 可见 110 < 120 帽
    const dirty = visible + '\x1b]52;c;aaaa\x07'.repeat(3); // 原始长 158 > 120——可见不超帽
    const markdown = renderSessionMarkdown({
      events: [evt(0, 'assistant/message', { content: [{ type: 'thinking', thinking: dirty }] })],
      meta: { sessionId: 's-count' },
      now: NOW,
    });
    expect(markdown).toContain(`> [thinking] ${visible}`); // 折叠全文可见在场
    expect(markdown).not.toContain('共'); // 可见字数未超帽——无截断不落长度注记
  });

  it('轮次 + thinking 折叠行 + 工具卡简行（投影真源驱动三呈现位）', () => {
    const markdown = renderSessionMarkdown({
      events: dialogueEvents(),
      meta: { sessionId: 's-dlg' },
      now: NOW,
    });
    expect(markdown).toContain('## 轮次 1');
    expect(markdown).toContain('**用户**');
    expect(markdown).toContain('帮我读配置');
    expect(markdown).toContain('**助手**');
    expect(markdown).toContain('好的，先读取。');
    expect(markdown).toContain('> [thinking] 先看文件再答复'); // thinking 折叠行
    expect(markdown).toContain('- 工具 `read`：{"path":"x"}'); // 工具卡简行（调用）
    expect(markdown).toContain('- ◂ `read` 结果：文件内容'); // 工具卡简行（结果）
    expect(markdown).toContain('读完了。');
    expect(markdown).toContain('- 事件数：7');
  });

  it('thinking 超帽折叠：截断 + 共 N 字注记（全文不落导出）', () => {
    const long = '长思考'.repeat(100); // 300 字 > 120 帽
    const markdown = renderSessionMarkdown({
      events: [evt(0, 'assistant/message', { content: [{ type: 'thinking', thinking: long }] })],
      meta: { sessionId: 's-think' },
      now: NOW,
    });
    expect(markdown).toContain('> [thinking] 长思考长思考'); // 折叠头段在场
    expect(markdown).toContain(`（共 ${long.length} 字）`); // 长度注记
    expect(markdown).not.toContain(`${long}（`); // 全文未整体落盘
  });

  it('错误工具结果与错误终态轮各带标记；注入归因注记', () => {
    const markdown = renderSessionMarkdown({
      events: [
        evt(0, 'user/message', { content: '再试', source: 'channel:webui' }),
        evt(1, 'assistant/message', {
          content: [],
          stopReason: 'error',
          errorMessage: '模型超时',
        }),
        evt(2, 'tool/call', { toolCallId: 'e1', name: 'run', arguments: '' }),
        evt(3, 'tool/result', { toolCallId: 'e1', content: '炸了', error: true }),
      ],
      meta: { sessionId: 's-err' },
      now: NOW,
    });
    expect(markdown).toContain('**用户**（source：channel:webui）'); // 注入归因注记
    expect(markdown).toContain('> [错误] 模型超时'); // 错误终态轮失败说明
    expect(markdown).toContain('（错误）：炸了'); // 错误结果标记
  });

  it('先导用户消息前的消息归开头段不编号；图像块不落正文', () => {
    const markdown = renderSessionMarkdown({
      events: [
        evt(0, 'assistant/message', {
          content: [
            { type: 'text', text: '预置结论' },
            { type: 'image', data: 'aGk=' },
          ],
        }),
        evt(1, 'user/message', { content: '接着问' }),
      ],
      meta: { sessionId: 's-pre' },
      now: NOW,
    });
    expect(markdown).toContain('## 开头段（先导用户消息前）');
    expect(markdown.indexOf('开头段')).toBeLessThan(markdown.indexOf('## 轮次 1')); // 开头段在前
    expect(markdown).toContain('预置结论');
    expect(markdown).toContain('（图像块——不落导出正文）');
  });

  it('user 图块降「[图片 #N]」占位行（03 §10.4 剪贴板附件批注⑦ + 07 §4.1 L194 R67 编号形——image/image-ref 每块一行、编号 = 该消息图序、与文本行按块序交织；修前红锚 = 旧词面无号）', () => {
    const markdown = renderSessionMarkdown({
      events: [
        evt(0, 'turn/start'),
        evt(1, 'user/message', {
          content: [
            { type: 'text', text: '帮我看看这几张截图' },
            { type: 'image', data: 'aGk=', mimeType: 'image/png' },
            { type: 'image-ref', ref: `sha256:${'a'.repeat(64)}`, mimeType: 'image/png', bytes: 100 },
            { type: 'text', text: '第三张在这段后面' },
            { type: 'image-ref', ref: `sha256:${'b'.repeat(64)}`, mimeType: 'image/png', bytes: 200 },
          ],
        }),
      ],
      meta: { sessionId: 's-img' },
      now: NOW,
    });
    // 三图 = 三行编号占位（每块一行、图序保留——占位独占一行不与文本粘连）
    expect(
      markdown.split('\n').filter((line) => line === '[图片 #1]' || line === '[图片 #2]' || line === '[图片 #3]'),
    ).toHaveLength(3);
    // 图序与文本行序按 content 块序交织（修前红锚：textOf 只取 text 块 → 零占位行）
    const iText1 = markdown.indexOf('帮我看看这几张截图');
    const iImg1 = markdown.indexOf('[图片 #1]');
    const iText2 = markdown.indexOf('第三张在这段后面');
    const iImg3 = markdown.lastIndexOf('[图片 #3]');
    expect(iText1).toBeLessThan(iImg1);
    expect(iImg1).toBeLessThan(iText2);
    expect(iText2).toBeLessThan(iImg3);
  });
});

describe('writeSessionExport 落盘腿', () => {
  it('落盘 数据目录/exports/<会话id>-<时间戳>.md 且内容 = 拼装单源全文', () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'session-export-'));
    dirs.push(dataDir);
    const input = { events: dialogueEvents(), meta: { sessionId: 's-write' }, now: NOW };
    const path = writeSessionExport(dataDir, input);
    // 路径律：exports/ 子目录 + id-时间戳.md（ISO 压形——冒号点已替换）
    expect(path).toContain(join(dataDir, 'exports', 's-write-2026-09-16T00-00-00-000Z.md'));
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe(renderSessionMarkdown(input)); // 两面同源
  });

  it('敏感产物落盘 0600（05 §6.6）：exports/ 产物建即仅属主可读写', () => {
    // 修前红：现状 writeFileSync 缺省 mode（umask 022 下 0644）——会话导出明文
    // 承载操作者数据，05 §6.6 敏感产物族恒 0600
    const dataDir = mkdtempSync(join(tmpdir(), 'session-export-mode-'));
    dirs.push(dataDir);
    const path = writeSessionExport(dataDir, { events: [], meta: { sessionId: 's-mode' }, now: NOW });
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('format jsonl：落盘 .jsonl 且内容 = jsonl 单源全文；缺省（不传 format）= markdown 既有行为完全不变', () => {
    // 修前红：writeSessionExport 尚无 format 参——jsonl 造不出（产物恒 .md）
    const dataDir = mkdtempSync(join(tmpdir(), 'session-export-jsonl-'));
    dirs.push(dataDir);
    const input = { events: dialogueEvents(), meta: { sessionId: 's-write-j' }, now: NOW };
    const jsonlPath = writeSessionExport(dataDir, input, 'jsonl');
    // 路径律同形：exports/ 子目录 + id-时间戳.jsonl
    expect(jsonlPath).toContain(join(dataDir, 'exports', 's-write-j-2026-09-16T00-00-00-000Z.jsonl'));
    expect(readFileSync(jsonlPath, 'utf8')).toBe(renderSessionJsonl(input)); // 两面同源
    // 缺省形零漂移：不传 format 的既有调用面（markdown）产物逐字节不变
    const mdPath = writeSessionExport(dataDir, input);
    expect(mdPath.endsWith('.md')).toBe(true);
    expect(readFileSync(mdPath, 'utf8')).toBe(renderSessionMarkdown(input));
  });
});

describe('writeDiagnosticsFile 诊断包落盘腿（05 §6.6 敏感产物 0600——tui-entry writeFile 闭包单源收口）', () => {
  it('diagnostics/feedback-<时间戳>.md 落盘 0600 + 返回路径即落盘路径', () => {
    // 修前红：writeDiagnosticsFile 尚未导出——import 位即编译红（新导出函数锁）
    const dataDir = mkdtempSync(join(tmpdir(), 'diagnostics-write-'));
    dirs.push(dataDir);
    const path = writeDiagnosticsFile(dataDir, '# 诊断包内容', NOW);
    // 文件名形：feedback-<ISO 压形时间戳>.md（fileStampOf 单源——exports/ 同压形律）
    expect(path).toBe(join(dataDir, 'diagnostics', 'feedback-2026-09-16T00-00-00-000Z.md'));
    // 返回路径即落盘路径（tui-entry 回执串消费位零二次拼接）
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('# 诊断包内容');
    // 05 §6.6：诊断反馈包族建即 0600（umask 022 下缺省 0644 即红）
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});

describe('renderSessionJsonl 事件级金样形（05 §5.1 导出/导入对偶动词面）', () => {
  it('首行 _meta 裸对象恒等（format/version 与导入身份闸单源共享）+ 其后每行 SessionEvent 原样', () => {
    // 修前红：renderSessionJsonl 尚不存在——本腿在现码上即失败（import 位炸）
    const events = dialogueEvents();
    const jsonl = renderSessionJsonl({ events, meta: { sessionId: 's-jsonl' }, now: NOW });
    const lines = jsonl.split('\n');
    // 首行 = _meta 本体（裸对象——非 {"_meta":{...}} 包裹形；身份闸对首行
    // header 直判 format，包裹形必拒——导出侧不得自产拒载形）
    expect(lines[0]).toBe(JSON.stringify({ format: KNOWN_FORMAT, version: SUPPORTED_VERSION, exportedAt: NOW }));
    // 行数律：_meta + N 事件 + 尾空行（末行 \n 产物）——事件一条不少不折叠
    expect(lines).toHaveLength(events.length + 2);
    // 逐事件信封原样（type/seq/time/data——与内存事件 deep equal）
    for (let i = 0; i < events.length; i++) {
      expect(JSON.parse(lines[i + 1]!)).toEqual(events[i]);
    }
  });

  it('surfaceOp 遮蔽载体信封原样随流走（含被遮历史的保真射界——不折叠不净化不重编）', () => {
    const carrier: SessionEvent = {
      type: 'compaction/surface',
      seq: 3,
      time: 3,
      data: {},
      surfaceOp: { op: 'replace', start: 1, end: 2 },
      sourceEventSeqs: [1, 2],
    };
    const jsonl = renderSessionJsonl({
      events: [
        evt(0, 'turn/start'),
        evt(1, 'user/message', { content: '问' }),
        evt(2, 'assistant/message', { content: [{ type: 'text', text: '答' }], stopReason: 'end' }),
        carrier,
      ],
      meta: { sessionId: 's-occ' },
      now: NOW,
    });
    // 载体行信封全字段（surfaceOp/sourceEventSeqs）原样——markdown 形的呈现
    // 投影不携带遮蔽史，金样形以信封原样保真（round-trip 重放保真的结构前提）
    const parsed = JSON.parse(jsonl.split('\n')[4]!);
    expect(parsed).toEqual(carrier);
  });
});

describe('scanSessionExportFlags 旗标扫描（05 §5.1 载体射界——CLI 解析层与 TUI 装配位两解析层共调单源）', () => {
  it('两值形：--format markdown / --format jsonl → format 位；剥后其余词原样留 rest', () => {
    // 修前红：scanSessionExportFlags 尚不存在——本 describe 在现码上即失败（import 位炸）
    expect(scanSessionExportFlags(['--format', 'markdown'])).toEqual({ ok: true, rest: [], format: 'markdown' });
    expect(scanSessionExportFlags(['--format', 'jsonl'])).toEqual({ ok: true, rest: [], format: 'jsonl' });
  });

  it('无旗标：rest 原样 + format 位缺席（undefined）', () => {
    const scan = scanSessionExportFlags(['abc']);
    expect(scan.ok).toBe(true);
    if (scan.ok) {
      expect(scan.rest).toEqual(['abc']);
      expect(scan.format).toBeUndefined();
    }
  });

  it('值域外：ok:false + errorText 与 cli.ts scanFlags 逐字一致', () => {
    const scan = scanSessionExportFlags(['--format', 'yaml']);
    expect(scan.ok).toBe(false);
    if (!scan.ok) {
      expect(scan.errorText).toContain('值域外');
      // 逐字锁（错误句面单源——CLI 侧 cli.test 只 match 子串，本件锁全句）
      expect(scan.errorText).toBe('--format 值域外：yaml（合法值：markdown|jsonl）');
    }
  });

  it('尾缺值：--format 在尾 → ok:false 含「须带值」（逐字同 cli.ts scanFlags）', () => {
    const scan = scanSessionExportFlags(['--format']);
    expect(scan.ok).toBe(false);
    if (!scan.ok) {
      expect(scan.errorText).toContain('须带值');
      expect(scan.errorText).toBe('--format 须带值（后面要跟一个参数，空串不算）');
    }
    // 值以 -- 起头同缺值形（占位缺失——与 scanFlags 取值执法同判）
    const dashValue = scanSessionExportFlags(['--format', '--other']);
    expect(dashValue.ok).toBe(false);
  });

  it('剥后剩 id：旗标在前 / id 在前旗标在后两序同果', () => {
    const a = scanSessionExportFlags(['--format', 'jsonl', 'abc']);
    expect(a).toEqual({ ok: true, rest: ['abc'], format: 'jsonl' });
    const b = scanSessionExportFlags(['abc', '--format', 'jsonl']);
    expect(b).toEqual({ ok: true, rest: ['abc'], format: 'jsonl' });
  });

  it('last-wins：--format 重复出现取后者', () => {
    expect(scanSessionExportFlags(['--format', 'markdown', '--format', 'jsonl'])).toEqual({
      ok: true,
      rest: [],
      format: 'jsonl',
    });
  });

  it('未知旗标不执法：--foo / 裸 -- 原样留 rest（本工具只剥 --format）', () => {
    // CLI 侧二道执法（scanFlags 未识别旗标退 2）/ TUI 侧命令腿兜（剥后至多
    // 一位 id 的既有判）——本工具零未知旗标知识
    expect(scanSessionExportFlags(['--foo'])).toEqual({ ok: true, rest: ['--foo'] });
    expect(scanSessionExportFlags(['--'])).toEqual({ ok: true, rest: ['--'] });
    expect(scanSessionExportFlags(['--', 'a', '--format', 'jsonl'])).toEqual({
      ok: true,
      rest: ['--', 'a'],
      format: 'jsonl',
    });
  });

  it('USAGE 升形锁：--format 位与 .jsonl 落盘形入句（用户面禁替词「缺省」不入句）', () => {
    expect(SESSION_EXPORT_USAGE).toContain('--format markdown|jsonl');
    expect(SESSION_EXPORT_USAGE).toContain('.jsonl');
    expect(SESSION_EXPORT_USAGE).not.toContain('缺省');
  });
});

describe('runSessionExportCommand 命令腿（TUI/CLI 两消费单源）', () => {
  /** 基线 deps（可覆写单点） */
  function depsOf(overrides: Partial<SessionExportCommandDeps> = {}): SessionExportCommandDeps {
    const dataDir = mkdtempSync(join(tmpdir(), 'session-export-cmd-'));
    dirs.push(dataDir);
    return {
      dataDir,
      rowOf: () => ({ title: '行面标题', workspaceRoot: '/tmp/ws', createdAt: 5 }),
      eventsOf: () => dialogueEvents(),
      focusedId: () => 'f-focused',
      now: () => NOW,
      ...overrides,
    };
  }

  it('无参 = 命令锚会话（锚位优先于 focusedId 现取）；回执一行路径', async () => {
    const seen: string[] = [];
    const deps = depsOf({ eventsOf: (sid) => (seen.push(sid), dialogueEvents()) });
    const outcome = await runSessionExportCommand([], 'a-anchor', deps);
    expect(outcome.ok).toBe(true);
    expect(seen).toEqual(['a-anchor']); // 解析序：锚位先于 focusedId
    expect(outcome.text).toContain('已导出 7 事件 → ');
    expect(outcome.text).toContain(join(deps.dataDir as string, 'exports', 'a-anchor-')); // 落盘路径在回执
  });

  it('显式 id 参最优先；锚位与焦点让位', async () => {
    const seen: string[] = [];
    const deps = depsOf({ eventsOf: (sid) => (seen.push(sid), []) });
    const outcome = await runSessionExportCommand(['x-explicit'], 'a-anchor', deps);
    expect(seen).toEqual(['x-explicit']);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('已导出 0 事件 → '); // 空会话照导出（仅文档头）
  });

  it('参数过多 / 无锚无焦点 / 会话不在场 / 纯 memory 形四诚实拒', async () => {
    // 参数过多：用法 fail-loud（带参形不穿透）
    const tooMany = await runSessionExportCommand(['a', 'b'], undefined, depsOf());
    expect(tooMany.ok).toBe(false);
    expect(tooMany.text).toContain('参数过多');
    expect(tooMany.text).toContain(SESSION_EXPORT_USAGE);
    // 用法串词汇锁（fresh-adversarial L3——419d813 机制词清面的镜像漏网点）：
    // 「焦点会话」机制词零入用户面（无参语义与回执同用直白词「当前会话」）
    expect(SESSION_EXPORT_USAGE).toContain('无参 = 当前会话');
    expect(SESSION_EXPORT_USAGE).not.toContain('焦点会话');
    // 无参且无锚无焦点：无可导会话诚实拒（直白形——07 §4.4 律七②机制词零入面）
    const noFocus = await runSessionExportCommand([], undefined, depsOf({ focusedId: () => null }));
    expect(noFocus.ok).toBe(false);
    expect(noFocus.text).toContain('当前没有可导出的会话——/export 无参时作用于当前会话，先切换或选中会话再试');
    // 指定 id 不在场：SESSION_NOT_FOUND fail-loud 回执（既有错误码族）
    const missing = await runSessionExportCommand(['no-such'], undefined, depsOf({ eventsOf: () => undefined }));
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain('SESSION_NOT_FOUND：会话不存在（no-such）');
    // 纯 memory 形（dataDir null）：无落盘位诚实拒
    const memory = await runSessionExportCommand(['m1'], undefined, depsOf({ dataDir: null }));
    expect(memory.ok).toBe(false);
    expect(memory.text).toContain('数据目录缺席');
  });

  it('零事件活体新会话（行缺席）：文档头元数据行缺席照导出', async () => {
    const deps = depsOf({ rowOf: () => undefined, eventsOf: () => [] });
    const outcome = await runSessionExportCommand(['live-new'], undefined, deps);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('已导出 0 事件 → ');
    expect(readFileSync(outcome.text.split(' → ')[1]!, 'utf8')).not.toContain('- 标题：'); // 无行面元数据行
  });

  it('deps.format jsonl：命令腿透传产物形 .jsonl（回执一行路径同形）', async () => {
    // 修前红：SessionExportCommandDeps 尚无 format 位——jsonl 形走不通（产物恒 .md）
    const deps = depsOf({ format: 'jsonl' });
    const outcome = await runSessionExportCommand(['j-cmd'], undefined, deps);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toContain('已导出 7 事件 → ');
    const path = outcome.text.split(' → ')[1]!;
    expect(path.endsWith('.jsonl')).toBe(true);
    // 产物结构：_meta 首行 + 7 事件行（now 注入位确定性——exportedAt = NOW）
    const lines = readFileSync(path, 'utf8').split('\n');
    expect(JSON.parse(lines[0]!)).toEqual({ format: KNOWN_FORMAT, version: SUPPORTED_VERSION, exportedAt: NOW });
    expect(lines).toHaveLength(7 + 2);
  });
});

describe('lastResponseMarkdownOf 末条 assistant 正文（挖掘 36 轮批 [2]——/copy 数据源单源）', () => {
  /** 造 assistant 消息 helper（usage/stopReason 位恒定填白——本函数只消费 role/content）。
   * 参数取 session 域 ContentBlock（投影产物真形——含 image/image-ref 块；llm 域
   * AssistantMessage.content 联合不含图块，经 as 放行同生产面「类型域边界 as」注） */
  function assistant(content: readonly ContentBlock[]): AgentMessage {
    return {
      role: 'assistant',
      content: content as unknown as (TextContent | ThinkingContent | ToolCallBlock)[],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
      stopReason: 'stop',
      timestamp: 0,
    };
  }

  it('多轮取末条带正文胜出；末条空文轮（纯 thinking/toolCall）跳过归更早轮', () => {
    // 修前红：lastResponseMarkdownOf 尚未存在——/copy 数据源无单源函数
    const messages: AgentMessage[] = [
      { role: 'user', content: '第一问', timestamp: 0 },
      assistant([{ type: 'text', text: '第一答' }]),
      { role: 'user', content: '第二问', timestamp: 1 },
      assistant([{ type: 'text', text: '第二答' }]),
    ];
    expect(lastResponseMarkdownOf(messages)).toBe('第二答'); // 末条带正文胜出
    // 末条纯 thinking 轮（无 text/图块）= 空文——不算带正文，不覆盖前轮
    const withThinkingTail: AgentMessage[] = [...messages, assistant([{ type: 'thinking', thinking: '还在想' }])];
    expect(lastResponseMarkdownOf(withThinkingTail)).toBe('第二答'); // 跳过空文轮归更早轮
  });

  it('自定义角色消息跳过（isStandardMessage 窄化——todo 快照等注入族不进）', () => {
    const messages: AgentMessage[] = [
      assistant([{ type: 'text', text: '真回复' }]),
      // 自定义角色消息（04 §2——content 载荷形状由角色定义自裁，非块数组）
      { role: 'todo/snapshot', content: { items: [] }, timestamp: 1 },
    ];
    expect(lastResponseMarkdownOf(messages)).toBe('真回复'); // 非标准消息不入账
  });

  it('图块占位：image/image-ref 块降「[图片 #N]」占位行（text 段 \\n\\n 连接）', () => {
    const messages: AgentMessage[] = [
      assistant([
        { type: 'text', text: '看这张图' },
        { type: 'image-ref', ref: 'sha256:ab', mimeType: 'image/png', bytes: 3 },
        { type: 'image', data: 'aGk=', mimeType: 'image/png' },
        { type: 'text', text: '以及上面两张' },
      ]),
    ];
    expect(lastResponseMarkdownOf(messages)).toBe('看这张图\n\n[图片 #1]\n\n[图片 #2]\n\n以及上面两张');
  });

  it('ANSI 消毒：逃逸序列与控制字节剥除（终端外载体消毒律——剪贴板与导出文件同险面）', () => {
    const messages: AgentMessage[] = [assistant([{ type: 'text', text: '前\x1b]52;c;aGk=\x07脏后' }])];
    expect(lastResponseMarkdownOf(messages)).toBe('前脏后'); // OSC 52 写剪贴板序列剥除
  });

  it('全空（无 assistant / 全空文轮）返 null 诚实缺席', () => {
    expect(lastResponseMarkdownOf([])).toBeNull();
    expect(
      lastResponseMarkdownOf([
        { role: 'user', content: '问', timestamp: 0 },
        assistant([{ type: 'thinking', thinking: '无正文轮' }]),
      ]),
    ).toBeNull(); // 空文轮不伪造空文本——null 由调用方 warn 非静默
  });

  it('续写链拼接律（04 §2 L86 ④ 2026-12-14 批）：length-continuation 串联的多段 assistant 正序拼接为完整最新回复', () => {
    const cont = () => ({
      role: 'user' as const,
      content: '[自动续写] 请继续',
      timestamp: 2,
      source: 'length-continuation' as const,
    });
    // ① 纯文本续写：前半 + 后半无缝拼接
    expect(
      lastResponseMarkdownOf([
        { role: 'user', content: '写长文', timestamp: 0 },
        assistant([{ type: 'text', text: '前半段' }]),
        cont(),
        assistant([{ type: 'text', text: '后半段' }]),
      ]),
    ).toBe('前半段后半段');
    // ② 纯思考截断起链（思考段无正文）→ 链从下一段正文起，不混入前轮回复
    expect(
      lastResponseMarkdownOf([
        { role: 'user', content: '上一轮', timestamp: 0 },
        assistant([{ type: 'text', text: '上一轮回答' }]),
        { role: 'user', content: '深度分析', timestamp: 1 },
        assistant([{ type: 'thinking', thinking: '冗长推理' }]),
        cont(),
        assistant([{ type: 'text', text: '直接给结论' }]),
      ]),
    ).toBe('直接给结论');
    // ③ 工具调用截断经 toolResult 衔接（含同消息前导 text 块）：不与残缺前文拼接（独立新段）
    expect(
      lastResponseMarkdownOf([
        { role: 'user', content: '写大文件', timestamp: 0 },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: '准备写入大文件' },
            { type: 'toolCall', id: 'c1', name: 'write', arguments: {} },
          ],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
          stopReason: 'length',
          timestamp: 1,
        },
        {
          role: 'toolResult',
          toolCallId: 'c1',
          toolName: 'write',
          content: [{ type: 'text', text: '截断' }],
          isError: true,
          timestamp: 2,
        },
        assistant([{ type: 'text', text: '分段完成' }]),
      ]),
    ).toBe('分段完成');
  });
});
