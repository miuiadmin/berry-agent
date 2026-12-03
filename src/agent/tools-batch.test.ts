/**
 * agent/tools-batch 测试 — 读写批调度（03 §2.3 尾注——effect 一位两用的消费执法）。
 *
 * 纪律：直测 executeToolBatch 单元面（分层——纯逻辑先于全栈；loop.test.ts 已覆盖
 * 集成路径）。并发/屏障断言用受控门（deferred promise）：起跑序与在飞重叠
 * 由事件序证明，不依赖真实时钟。
 */
import { describe, it, expect } from 'vitest';
import { executeToolBatch } from './tools-batch.js';
import type { AgentEvent } from './events.js';
import type { AgentTool } from '../contracts/index.js';
import type { AgentContext, AgentLoopConfig, EmitFn } from './types.js';

/* ---------------- 测试构造件 ---------------- */

/** 受控门：resolved 前执行体挂起（并发/屏障断言的时序探针） */
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/**
 * 记录起跑序的门控工具：execute 先记 name 再挂门。
 * @param log 起跑序收集数组 @param effect 效果面（显式三值之一——2026-09-11
 * 审批分档批后批调度「并行仅限显式 read」，段谓词与注册面归一〔?? 'exec'〕
 * 分立：批次层在场未声明走屏障腿最危归一〔防旁路形——注册面才是归一执法
 * 位〕；undefined = 在场不带 effect 字段的旁路形——屏障腿语义用例专用）
 * @param hold 门（缺省即时过）
 */
function gatedTool(
  name: string,
  log: string[],
  effect: 'read' | 'write' | 'exec' | undefined,
  hold?: { promise: Promise<void> },
) {
  return {
    name,
    description: '测试工具',
    parameters: { type: 'object' },
    ...(effect !== undefined ? { effect } : {}),
    execute: async () => {
      log.push(name);
      if (hold) await hold.promise;
      return { content: [{ type: 'text' as const, text: name }] };
    },
  };
}

/** 直测台：最小 config + 事件收集（无 streamFn/钩子——单元面不需要） */
function rig(tools: AgentTool[]) {
  const events: AgentEvent[] = [];
  const emit: EmitFn = (e) => void events.push(e);
  const config = { model: 'test/model' } as AgentLoopConfig;
  const context: AgentContext = { messages: [], tools };
  return { config, context, emit, events };
}

/** 调用块 */
function callOf(id: string, name: string) {
  return { type: 'toolCall' as const, id, name, arguments: {} };
}

/* ---------------- 读写批调度 ---------------- */

describe('读写批调度（effect 一位两用——03 §2.3 尾注）', () => {
  it('read 段内并发：两个门控 read 均已起跑才放行（重叠证明），结果按原序落位', async () => {
    const started: string[] = [];
    const r1Gate = gate();
    const r2Gate = gate();
    const { config, context, emit } = rig([
      gatedTool('r1', started, 'read', r1Gate),
      gatedTool('r2', started, 'read', r2Gate),
    ]);
    // r1 先起跑、r2 随后起跑——旧串行路径下 r2 必等 r1 结算，永不到齐
    const pending = executeToolBatch(config, context, [callOf('c1', 'r1'), callOf('c2', 'r2')], emit);
    await Promise.resolve(); // 让 r1 起跑挂门
    r2Gate.release(); // r2 未起跑即放行也无效——但并发路径会自己起跑
    await new Promise((r) => setTimeout(r, 0)); // 微任务两拍：两腿都进入 execute
    expect(started).toEqual(['r1', 'r2']); // 两者都在飞（r1 仍挂门）
    r1Gate.release();
    const outcome = await pending;
    expect(outcome.results.map((m) => m.toolName)).toEqual(['r1', 'r2']); // 原序
    expect(outcome.terminate).toBe(false);
  });

  it('write 屏障：r1 在飞时 w 不起跑；w 在飞时 r2 不起跑；结算序 = r1 → w → r2', async () => {
    const started: string[] = [];
    const r1Gate = gate();
    const wGate = gate();
    const { config, context, emit } = rig([
      gatedTool('r1', started, 'read', r1Gate),
      gatedTool('w', started, 'write', wGate),
      gatedTool('r2', started, 'read'),
    ]);
    const pending = executeToolBatch(
      config,
      context,
      [callOf('c1', 'r1'), callOf('c2', 'w'), callOf('c3', 'r2')],
      emit,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['r1']); // w 未起跑（写前清空在飞只读）
    r1Gate.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['r1', 'w']); // r1 结算后 w 才起跑；r2 未起跑
    wGate.release();
    const outcome = await pending;
    expect(started).toEqual(['r1', 'w', 'r2']); // w 结算后 r2 起跑（写后 read 待其结算）
    expect(outcome.results.map((m) => m.toolName)).toEqual(['r1', 'w', 'r2']); // 原序
  });

  it('连续 write 各自独立屏障：w1 → w2 严格串行', async () => {
    const started: string[] = [];
    const w1Gate = gate();
    const { config, context, emit } = rig([
      gatedTool('w1', started, 'write', w1Gate),
      gatedTool('w2', started, 'write'),
    ]);
    const pending = executeToolBatch(config, context, [callOf('c1', 'w1'), callOf('c2', 'w2')], emit);
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['w1']); // w2 未起跑
    w1Gate.release();
    const outcome = await pending;
    expect(started).toEqual(['w1', 'w2']);
    expect(outcome.results.map((m) => m.toolName)).toEqual(['w1', 'w2']);
  });

  it('exec 屏障：连续 exec 严格串行（审批分档批三值扩——exec 同 write 批边界；v1 升档 bash 即落此档）', async () => {
    const started: string[] = [];
    const e1Gate = gate();
    const { config, context, emit } = rig([gatedTool('e1', started, 'exec', e1Gate), gatedTool('e2', started, 'exec')]);
    const pending = executeToolBatch(config, context, [callOf('c1', 'e1'), callOf('c2', 'e2')], emit);
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['e1']); // e2 未起跑（exec 屏障——任意进程执行类不与任何工具并发）
    e1Gate.release();
    const outcome = await pending;
    expect(started).toEqual(['e1', 'e2']);
    expect(outcome.results.map((m) => m.toolName)).toEqual(['e1', 'e2']);
  });

  it('exec 不入 read 并行段：read 在飞时 exec 不起跑（屏障腿串行——镜像 write 屏障形）', async () => {
    const started: string[] = [];
    const rGate = gate();
    const { config, context, emit } = rig([gatedTool('r1', started, 'read', rGate), gatedTool('x', started, 'exec')]);
    const pending = executeToolBatch(config, context, [callOf('c1', 'r1'), callOf('c2', 'x')], emit);
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['r1']); // x 未起跑——read 段在首个 exec 处截断
    rGate.release();
    const outcome = await pending;
    expect(started).toEqual(['r1', 'x']);
    expect(outcome.results.map((m) => m.toolName)).toEqual(['r1', 'x']);
  });

  it("在场未声明 effect 走屏障腿（批次层防御与注册面归一 ?? 'exec' 分立——并行仅限显式 read）", async () => {
    // 注册面是归一执法位（未声明恒归 exec）；批次层只对「在场但不带字段」的
    // 旁路形 fail-closed 收紧——真实流经注册表的工具恒带显式 effect，本例锁
    // 旁路防御形：undefined 不因缺席而享受并行档
    const started: string[] = [];
    const uGate = gate();
    const { config, context, emit } = rig([
      gatedTool('u1', started, undefined, uGate),
      gatedTool('u2', started, 'read'),
    ]);
    const pending = executeToolBatch(config, context, [callOf('c1', 'u1'), callOf('c2', 'u2')], emit);
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['u1']); // u1 单独成段（屏障腿）；u2 未并入并行段
    uGate.release();
    const outcome = await pending;
    expect(started).toEqual(['u1', 'u2']);
    expect(outcome.results.map((m) => m.toolName)).toEqual(['u1', 'u2']);
  });

  it('工具不在场（lookup 失败）视同 read 入段——回配置漂移 isError 不炸批', async () => {
    const started: string[] = [];
    const { config, context, emit } = rig([gatedTool('real', started, 'read')]);
    const outcome = await executeToolBatch(config, context, [callOf('c1', 'ghost'), callOf('c2', 'real')], emit);
    expect(started).toEqual(['real']); // ghost 不在场但批仍执行到 real
    expect(outcome.results[0]).toMatchObject({ toolName: 'ghost', isError: true });
    expect(outcome.results[1]).toMatchObject({ toolName: 'real', isError: false });
  });
});

/* ---------------- 错误腿出口消毒（出口治理③ 定形③） ---------------- */

describe('错误腿出口消毒（错误即结果 ⑤ 与正常结果同一出口语义——纯模式腿）', () => {
  it('execute 抛错携秘密（stderr env dump 形）→ 包装位同过模式消毒', async () => {
    const boom = {
      name: 'boom',
      description: '测试工具',
      parameters: { type: 'object' },
      execute: async () => {
        throw new Error('命令失败：GITHUB_TOKEN=ghp_abcdef123456 未授权');
      },
    };
    const { config, context, emit } = rig([boom]);
    const outcome = await executeToolBatch(config, context, [callOf('c1', 'boom')], emit);
    expect(outcome.results[0]).toMatchObject({ isError: true });
    const text = outcome.results[0]!.content[0] as { type: 'text'; text: string };
    expect(text.text).toContain('GITHUB_TOKEN=[REDACTED:secret]');
    expect(text.text).not.toContain('ghp_abcdef123456');
  });

  it('beforeToolCall block 拒因携秘密 → buildResult 扼点同过模式消毒', async () => {
    const tool = {
      name: 't',
      description: '测试工具',
      parameters: { type: 'object' },
      execute: async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }),
    };
    const { context, emit } = rig([tool]);
    const config = {
      model: 'test/model',
      beforeToolCall: async () => ({ block: '危险参数：api_key=sk-blockme123456' }),
      // 外层收口断言（as unknown as）：单元面只需 model + beforeToolCall 子集——
      // streamFn/convertToLlm 缺席是本测试构造件的常态（rig 同族单向收口形）
    } as unknown as AgentLoopConfig;
    const outcome = await executeToolBatch(config, context, [callOf('c1', 't')], emit);
    expect(outcome.results[0]).toMatchObject({ isError: true });
    const text = outcome.results[0]!.content[0] as { type: 'text'; text: string };
    expect(text.text).toContain('api_key=[REDACTED:secret]');
    expect(text.text).not.toContain('sk-blockme123456');
  });

  it('R114 ③ TOOL_BLOCKED 抛错包装位透传 details.blocked = true（审批被拒命令独立简行判据）', async () => {
    const { BaseError } = await import('../contracts/index.js');
    const blocked = {
      name: 'bash',
      description: '测试工具',
      parameters: { type: 'object' },
      execute: async () => {
        throw new BaseError('TOOL_BLOCKED', '[TOOL_BLOCKED] 被拒（审批结果：rejected）');
      },
    };
    const { config, context, emit } = rig([blocked]);
    const outcome = await executeToolBatch(config, context, [callOf('c1', 'bash')], emit);
    expect(outcome.results[0]).toMatchObject({ isError: true, details: { blocked: true } });
  });
});

/* ---------------- 模型侧坏形实参（04 §7 schema 段前腿——pi-ai ≥1.3.0 argumentsError） ---------------- */

describe('模型侧坏形实参：argumentsError 在场 → 进守门之前即拒（不执行、不进守门）', () => {
  /** 坏形调用块：pi-ai 对终态非合法 JSON 对象的实参给 arguments={} + argumentsError（含模型原文） */
  function malformedCall(id: string, name: string, argumentsError: string) {
    return { type: 'toolCall' as const, id, name, arguments: {}, argumentsError };
  }

  it('拒执行 + 不进守门 + isError 回执携 TOOL_INVALID_ARGS 与上游诊断；start/end 事件配对', async () => {
    const started: string[] = [];
    const { context, emit, events } = rig([gatedTool('list', started, 'read')]);
    let guardSeen = 0;
    const config = {
      model: 'test/model',
      beforeToolCall: async () => {
        guardSeen += 1;
        return {};
      },
    } as unknown as AgentLoopConfig;
    const outcome = await executeToolBatch(
      config,
      context,
      [malformedCall('c1', 'list', 'Unexpected end of JSON input\n\nReceived arguments:\n{"path": "src/t')],
      emit,
    );
    // 零执行、不进守门——全可选参数的工具不会带着空参数静默跑起来
    expect(started).toEqual([]);
    expect(guardSeen).toBe(0);
    expect(outcome.results[0]).toMatchObject({ toolName: 'list', isError: true });
    const text = outcome.results[0]!.content[0] as { type: 'text'; text: string };
    expect(text.text).toContain('[TOOL_INVALID_ARGS]');
    expect(text.text).toContain('工具 list 参数校验失败');
    expect(text.text).toContain('Unexpected end of JSON input'); // 上游诊断带回执——模型可纠正
    // 事件面与「工具不在场」腿同形：start 一枚、end 携 isError
    const starts = events.filter((e) => e.type === 'tool_execution_start');
    const ends = events.filter((e) => e.type === 'tool_execution_end');
    expect(starts).toHaveLength(1);
    expect(ends).toHaveLength(1);
    expect((ends[0] as { result: { isError: boolean } }).result.isError).toBe(true);
    // 批不炸：terminate 不被否决
    expect(outcome.terminate).toBe(false);
  });

  it('回执里的模型原文携秘密 → 出口同过模式消毒', async () => {
    const started: string[] = [];
    const { context, emit } = rig([gatedTool('t', started, 'read')]);
    const outcome = await executeToolBatch(
      rig([]).config,
      context,
      [malformedCall('c1', 't', 'Received arguments:\n{"api_key": "sk-leakme123456"')],
      emit,
    );
    const text = outcome.results[0]!.content[0] as { type: 'text'; text: string };
    expect(text.text).toContain('[REDACTED:secret]');
    expect(text.text).not.toContain('sk-leakme123456');
    expect(started).toEqual([]);
  });

  it('超长诊断原文（模型灌了一整段截断的大 JSON）→ 回执截断到 2000 字符并注明原长（头部保留足够定位）', async () => {
    const started: string[] = [];
    const { context, emit } = rig([gatedTool('t', started, 'read')]);
    const huge = `Unexpected end of JSON input\n\nReceived arguments:\n{"blob": "${'x'.repeat(9_000)}`;
    const outcome = await executeToolBatch(rig([]).config, context, [malformedCall('c1', 't', huge)], emit);
    const text = (outcome.results[0]!.content[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('Unexpected end of JSON input'); // 头部完整保留
    expect(text.length).toBeLessThan(2_200);
    expect(text).toContain(`诊断共 ${huge.length} 字符，已截断`);
  });

  it('截断不破消毒：密钥跨在第 2000 字符上（截断后丢结尾引号）→ 仍被脱敏（先消毒后截断）', async () => {
    const { context, emit } = rig([gatedTool('t', [], 'read')]);
    const secret = 'sk-live-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
    // 夹具按帽值现算填充：密钥起点钉在帽内 15 字符处（帽外还有 30 字符）——先截断
    // 的话帽内这 15 字符保住、结尾引号被切掉，引号配对形的脱敏模式就认不出这个值
    const header = 'Unexpected end of JSON input\n\nReceived arguments:\n{"pad": "';
    const trailer = '", "api_key": "';
    const start = 1_985;
    const straddling = `${header}${'x'.repeat(start - header.length - trailer.length)}${trailer}${secret}", "tail": 1}`;
    const at = straddling.indexOf(secret);
    expect(at).toBe(start);
    expect(at).toBeLessThan(2_000);
    expect(at + secret.length).toBeGreaterThan(2_000);
    const outcome = await executeToolBatch(rig([]).config, context, [malformedCall('c1', 't', straddling)], emit);
    const text = (outcome.results[0]!.content[0] as { type: 'text'; text: string }).text;
    expect(text).toContain('已截断');
    // 泄漏判据：密钥的任一 8 字符连续片段都不得出现在回执里
    for (let offset = 0; offset + 8 <= secret.length; offset += 4) {
      expect(text, `密钥片段泄漏: ${secret.slice(offset, offset + 8)}`).not.toContain(secret.slice(offset, offset + 8));
    }
  });

  it('对照：argumentsError 缺席的空参数照常走守门与执行（全可选参数工具的合法空参不被误拒）', async () => {
    const started: string[] = [];
    const { context, emit } = rig([gatedTool('list', started, 'read')]);
    let guardSeen = 0;
    const config = {
      model: 'test/model',
      beforeToolCall: async () => {
        guardSeen += 1;
        return {};
      },
    } as unknown as AgentLoopConfig;
    const outcome = await executeToolBatch(config, context, [callOf('c1', 'list')], emit);
    expect(guardSeen).toBe(1);
    expect(started).toEqual(['list']);
    expect(outcome.results[0]).toMatchObject({ isError: false });
  });
});

/* ---------------- 单响应工具批护栏（04 §2——闸①call_id 幂等 + 闸②批调用帽） ---------------- */

describe('单响应工具批护栏（消费序前插 limiter——零改 loop 骨架）', () => {
  it('闸②缺省帽 32：34 条 → 前 32 执行、末 2 逐条 isError 配对（原因注明超限）+ droppedCount 暴露', async () => {
    const started: string[] = [];
    const { config, context, emit } = rig([gatedTool('echo', started, undefined)]);
    const calls = Array.from({ length: 34 }, (_, i) => callOf(`c${i + 1}`, 'echo'));
    const outcome = await executeToolBatch(config, context, calls, emit);
    expect(started).toHaveLength(32); // 丢尾不执行
    expect(outcome.results).toHaveLength(34); // 配对完整——被丢 calls 不悬空（防孤儿 toolUse）
    expect(outcome.droppedCount).toBe(2); // 丢弃计数暴露（非静默）
    expect(outcome.results[32]).toMatchObject({ toolCallId: 'c33', isError: true });
    expect(outcome.results[33]).toMatchObject({ toolCallId: 'c34', isError: true });
    const tailText = outcome.results[32]!.content[0] as { type: 'text'; text: string };
    expect(tailText.text).toContain('超'); // 原因注明超限
    expect(outcome.results[0]).toMatchObject({ toolCallId: 'c1', isError: false });
    expect(outcome.results[31]).toMatchObject({ toolCallId: 'c32', isError: false });
  });

  it('闸②可配置：maxToolCallsPerResponse=2 时 3 条 → 2 执行 1 丢尾', async () => {
    const started: string[] = [];
    const { context, emit } = rig([gatedTool('echo', started, undefined)]);
    const config = {
      model: 'test/model',
      maxToolCallsPerResponse: 2,
    } as unknown as AgentLoopConfig; // 外层收口断言（单元面只需 model + 帽位子集）
    const outcome = await executeToolBatch(
      config,
      context,
      [callOf('c1', 'echo'), callOf('c2', 'echo'), callOf('c3', 'echo')],
      emit,
    );
    expect(started).toEqual(['echo', 'echo']);
    expect(outcome.droppedCount).toBe(1);
    expect(outcome.results[2]).toMatchObject({ toolCallId: 'c3', isError: true });
  });

  it('闸①批内同 id 重现：第二条不重执行——直接回执既有结果（单条 tool_execution_start）', async () => {
    const started: string[] = [];
    const { config, context, emit, events } = rig([gatedTool('echo', started, undefined)]);
    const outcome = await executeToolBatch(config, context, [callOf('x', 'echo'), callOf('x', 'echo')], emit);
    expect(started).toEqual(['echo']); // 只执行一次
    expect(outcome.results).toHaveLength(2); // 同 id 两块 toolUse 各得一条配对
    expect(outcome.results[0]).toMatchObject({ isError: false });
    expect(outcome.results[1]).toMatchObject({ isError: false });
    const first = outcome.results[0]!.content[0] as { type: 'text'; text: string };
    const second = outcome.results[1]!.content[0] as { type: 'text'; text: string };
    expect(second.text).toBe(first.text); // 回执既有结果（内容一致）
    expect(events.filter((e) => e.type === 'tool_execution_start')).toHaveLength(1); // 回执腿不发执行活体事件
  });

  it('闸①跨轮同 id：同 context 第二批重发已执行 id → 不重执行（strix wait→check 轮询防回归锁）', async () => {
    const started: string[] = [];
    const { config, context, emit } = rig([gatedTool('check', started, undefined)]);
    await executeToolBatch(config, context, [callOf('x', 'check')], emit);
    const outcome2 = await executeToolBatch(config, context, [callOf('x', 'check')], emit);
    expect(started).toEqual(['check']); // 跨轮同律——重放不重执行
    expect(outcome2.results[0]).toMatchObject({ isError: false });
    expect(outcome2.droppedCount).toBe(0);
  });

  it('闸①丢尾腿不进账本：被超帽丢弃的 id 重发时按新调用执行（非回执超限错误）', async () => {
    const started: string[] = [];
    const { context, emit } = rig([gatedTool('echo', started, undefined)]);
    const config = { model: 'test/model', maxToolCallsPerResponse: 1 } as unknown as AgentLoopConfig;
    await executeToolBatch(config, context, [callOf('a', 'echo'), callOf('b', 'echo')], emit);
    expect(started).toEqual(['echo']); // b 被丢尾（isError 配对但未执行）
    const outcome2 = await executeToolBatch(config, context, [callOf('b', 'echo')], emit);
    expect(started).toEqual(['echo', 'echo']); // b 未进账本——重发按新调用执行
    expect(outcome2.results[0]).toMatchObject({ isError: false });
  });

  it('闸①回执腿不否决 terminate：纯回执批空真通过恒 terminate（重放循环卡死的停跑兜底——strix 病理）', async () => {
    const started: string[] = [];
    const { config, context, emit } = rig([gatedTool('poll', started, undefined)]);
    // 首批：真实执行腿 terminate:false → 一票续跑律（terminate false）
    const first = await executeToolBatch(config, context, [callOf('x', 'poll')], emit);
    expect(first.terminate).toBe(false); // 真实执行腿投了 false
    // 纯回执批：非执行腿不否决——空真通过与零执行中止批同律，恒 terminate
    //（不停跑则模型每轮空转重放烧 token——正是要兜的病理）
    const replayed = await executeToolBatch(config, context, [callOf('x', 'poll')], emit);
    expect(replayed.terminate).toBe(true); // 纯回执批停跑
    expect(replayed.results[0]).toMatchObject({ isError: false });
    // 混合批：一条真实执行腿 false 一票即续跑（回执腿不放大也不否决）
    const mixed = await executeToolBatch(config, context, [callOf('x', 'poll'), callOf('y', 'poll')], emit);
    expect(mixed.terminate).toBe(false); // y 真实执行投 false
    expect(started).toEqual(['poll', 'poll']); // y 执行了（x 回执不重执行）
  });
});

/* ---------------- 段前/段中中止余量配对（批 10i R4——details 结构化中止标记） ---------------- */

describe('中止余量配对标记（批 10i——TUI 工具卡 ⏹ 三态判据位）', () => {
  it('signal 已中止 → 余量逐件 isError 配对 + details {aborted: true}（零执行）', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const started: string[] = [];
    const { config, context, emit } = rig([gatedTool('probe', started, 'read')]);
    const outcome = await executeToolBatch(
      { ...config, signal: ctl.signal },
      context,
      [callOf('t1', 'probe'), callOf('t2', 'probe')],
      emit,
    );
    expect(started).toEqual([]); // 一件未执行
    expect(outcome.results).toHaveLength(2); // 余量全配对（无孤儿 toolUse）
    for (const result of outcome.results) {
      expect(result.isError).toBe(true);
      expect(result.details).toEqual({ aborted: true }); // 结构化标记——⏹ 卡判据消费位
    }
  });

  it('段中中止：屏障腿首件执行毕 signal 中止 → 已结件保真、余量携标记（标记只落中止腿）', async () => {
    const ctl = new AbortController();
    const started: string[] = [];
    const tool = {
      ...gatedTool('probe', started, 'exec'), // exec 屏障腿串行——首件结算毕才查段前中止（read 段 Promise.all 并发齐发测不到段边界）
      execute: async () => {
        started.push('probe');
        ctl.abort(); // 首件执行中中止——下轮段前检查收口余量
        return { content: [{ type: 'text' as const, text: 'ok' }] };
      },
    };
    const { config, context, emit } = rig([tool]);
    const outcome = await executeToolBatch(
      { ...config, signal: ctl.signal },
      context,
      [callOf('t1', 'probe'), callOf('t2', 'probe')],
      emit,
    );
    expect(started).toEqual(['probe']); // 首件已执行（余量零起跑）
    expect(outcome.results).toHaveLength(2);
    expect(outcome.results[0]).toMatchObject({ isError: false }); // 已结件保真（无标记）
    expect(outcome.results[0]).not.toHaveProperty('details');
    expect(outcome.results[1]).toMatchObject({ isError: true, details: { aborted: true } }); // 余量标记
  });
});
