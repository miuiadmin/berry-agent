/**
 * UiCore 直接单测（07 §4.3 通道核编排——批 10a 至今经组合根 channels.test.ts
 * 覆盖降级链主路/竞速/FIFO；本件补组合根未达的单元边界：能力双重校验防御位
 * （组合根假后端恒全实现，声明缺实现分支零覆盖）/ once 收口不复活 / widgetOf
 * 观察面 / 审批族异常折保守值与竞速腿 / 零 capable no-op）。
 */
import { describe, expect, it } from 'vitest';
import { UiCore } from './ui-core.js';
import { AskQueue } from './ask-queue.js';
import type { ApprovalAskAnswer, UiBackend, UiCapabilities, UiInputOptions } from './types.js';

/** 可控 promise（后端问询的手动应答位） */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 记录形问询（消息 + 内部 signal + 手动应答柄） */
interface AskEntry<T> {
  readonly message: string;
  readonly signal: AbortSignal | undefined;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

/** 全能假后端（能力可覆写；问询记录 + 手动应答；select 随 [2] 批补实装） */
function fakeBackend(id: string, capsOverride?: Partial<UiCapabilities>) {
  const capabilities: UiCapabilities = {
    notify: true,
    confirm: true,
    select: true,
    input: true,
    approval: true,
    setStatus: true,
    setWidget: true,
    ...capsOverride,
  };
  const confirmAsks: AskEntry<boolean>[] = [];
  const inputAsks: AskEntry<string>[] = [];
  const selectAsks: Array<AskEntry<string> & { choices: readonly { label: string; value: string }[] }> = [];
  const approvalAsks: AskEntry<ApprovalAskAnswer>[] = [];
  const statusCalls: { sessionId: string; status: string }[] = [];
  const notified: string[] = [];
  const backend: UiBackend<never> = {
    id,
    capabilities,
    hasAudience: () => true,
    notify: (message) => {
      notified.push(message);
    },
    confirm: (message, opts) => {
      const d = deferred<boolean>();
      confirmAsks.push({ message, signal: opts?.signal, ...d });
      return d.promise;
    },
    select: (message, choices, opts) => {
      const d = deferred<string>();
      selectAsks.push({ message, choices, signal: opts?.signal, ...d });
      return d.promise;
    },
    input: (message, opts) => {
      const d = deferred<string>();
      inputAsks.push({ message, signal: opts?.signal, ...d });
      return d.promise;
    },
    askApproval: (_sessionId, request, opts) => {
      const d = deferred<ApprovalAskAnswer>();
      approvalAsks.push({ message: request.summary, signal: opts?.signal, ...d });
      return d.promise;
    },
    setStatus: (sessionId, status) => {
      statusCalls.push({ sessionId, status });
    },
    setWidget: () => {},
  };
  return { backend, confirmAsks, inputAsks, selectAsks, approvalAsks, statusCalls, notified };
}

/** 造核：直接持 AskQueue 与后端数组（绕经 channels 组合根的单元视角） */
function makeCore(
  backends: UiBackend<never>[],
  onApprovalAlways?: (entry: string) => void,
  onAskSettled?: (notice: import('./types.js').AskSettledNotice) => void,
  sensitiveValues?: () => readonly string[],
) {
  // 修前红锚（挖掘 36 轮 [2]）：构造器第 4 参未存在（TS2554）
  // 第 5 参 sensitiveValues（挖掘 37 轮件 3——answerOf 掩码值基腿源）
  return new UiCore(() => backends, new AskQueue(), onApprovalAlways, onAskSettled, sensitiveValues);
}

describe('能力双重校验（防后端声明能力而缺实现——防御位）', () => {
  it('声明 confirm=true 但方法缺位：不吃直路，降级 input (y/n) 形', async () => {
    const b = fakeBackend('lying');
    (b.backend as unknown as { confirm?: unknown }).confirm = undefined; // 声明在、实现在缺
    const ui = makeCore([b.backend]);
    const p = ui.confirm('s1', '做吗？');
    expect(b.confirmAsks).toEqual([]); // 直路未被吃
    expect(b.inputAsks[0]?.message).toContain('做吗？ (y/n)');
    b.inputAsks[0]?.resolve('yes');
    expect(await p).toBe(true);
  });

  it('同链纵深：input 声明缺位 → notify 化保守值（无人可答 fail-closed）', async () => {
    const b = fakeBackend('lying2');
    (b.backend as unknown as { confirm?: unknown }).confirm = undefined;
    (b.backend as unknown as { input?: unknown }).input = undefined;
    const ui = makeCore([b.backend]);
    expect(await ui.input('s1', '名字？')).toBe('');
    expect(b.notified).toEqual(['名字？']);
  });
});

describe('ask 编舞单元边界', () => {
  it('once 收口不复活：首答落定后迟到 abort 不变值（外部 signal 经核折入 finish）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]);
    const ac = new AbortController();
    const p = ui.confirm('s1', 'Q', { signal: ac.signal });
    b.confirmAsks[0]?.resolve(true);
    expect(await p).toBe(true);
    ac.abort(); // 迟到 abort——finish 已 once
    expect(await p).toBe(true);
    expect(ui.pending('s1')).toEqual([]); // settled 幂等不双出队
  });

  it('入参 signal 已中止：保守值直收 + 零呈现 + 队列零占用（修前红：只挂监听死挂——promise 永悬、浮层僵尸、后继问死排）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]);
    const ac = new AbortController();
    ac.abort(); // 先中止——bridgeApprovalSignal 同步 relay 的生产形（补扫 N1）
    const p = ui.confirm('s1', 'Q', { signal: ac.signal });
    expect(await p).toBe(false); // 保守值直收
    expect(b.confirmAsks.length).toBe(0); // 零呈现——不弹僵尸浮层
    expect(ui.pending('s1')).toEqual([]); // 队列零占用
    // 后继问正常起跑（队首未被死挂件占位）
    const p2 = ui.confirm('s1', 'Q2');
    expect(b.confirmAsks.length).toBe(1);
    b.confirmAsks[0]?.resolve(true);
    expect(await p2).toBe(true);
  });

  it('入参 signal 已中止：零呈现=零呈现面副作用——collapseAltScreen 钩不扇（修前红：早退位于收屏扇出之后）', async () => {
    const b = fakeBackend('tui');
    let collapses = 0;
    b.backend.collapseAltScreen = () => {
      collapses += 1;
    };
    const ui = makeCore([b.backend]);
    const ac = new AbortController();
    ac.abort();
    await ui.confirm('s1', 'Q', { signal: ac.signal });
    // 修前红：收屏扇出照发——僵尸 ask 把在场的 /history 回看收掉（件 8
    // 注意力优先级条款被无呈现的早退件反向误用）
    expect(collapses).toBe(0);
  });

  it('排队 ask 的外部 abort：只收自身保守值——ACTIVE 件不被误弹、本件不晋升呈现（修前红：settled 弹 ACTIVE 甲 + 乙以已中止 signal 晋升 start）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]);
    const p1 = ui.confirm('s1', '甲问'); // 甲：直晋 ACTIVE（confirm 直路在飞）
    const ac = new AbortController();
    const p2 = ui.input('s1', '乙问', { signal: ac.signal }); // 乙：pending 挂外部 signal
    expect(ui.pending('s1')).toEqual(['confirm', 'input']);
    let settled1 = false;
    void p1.then(() => {
      settled1 = true;
    });
    ac.abort(); // 乙的外部 abort——外部 signal 经核折入 finish（不直传后端）
    await expect(p2).resolves.toBe(''); // 乙保守值收场
    expect(settled1).toBe(false); // 甲 promise 仍悬（abort 不得替甲收场）
    expect(b.inputAsks.length).toBe(0); // 修前红①：乙被晋升 start 且以已中止 controller.signal 调 present——僵尸浮层源（N1 同族）
    expect(ui.pending('s1')).toEqual(['confirm', 'input']); // 修前红②：settled 弹掉 ACTIVE 甲——账面只剩被晋升的乙
    // 甲仍受队列治理：应答落定后队首出队、乙残位零呈现让位、后继照常起跑
    b.confirmAsks[0]?.resolve(true);
    expect(await p1).toBe(true);
    expect(b.inputAsks.length).toBe(0); // 乙残位晋升即让位——不出 present 直出队
    expect(ui.pending('s1')).toEqual([]);
    const p3 = ui.confirm('s1', '丙问');
    expect(b.confirmAsks.length).toBe(2); // 队列空闲——丙直晋队首
    b.confirmAsks[1]?.resolve(false);
    expect(await p3).toBe(false);
  });

  it('排队 ask 外部 abort 后 clearSession 仍能收口 ACTIVE 件（修前红：甲被 settled 弹出成账外孤儿——取消不可达、promise 永悬）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]);
    const p1 = ui.confirm('s1', '甲问');
    const ac = new AbortController();
    const p2 = ui.input('s1', '乙问', { signal: ac.signal });
    ac.abort();
    await expect(p2).resolves.toBe('');
    ui.closeSession('s1'); // 会话收口——在飞甲与残位乙都该被取消语义覆盖
    await expect(p1).resolves.toBe(false); // 修前红：甲不在账面——clearSession 取消不到它
    expect(ui.pending('s1')).toEqual([]);
  });

  it('present 同步抛错：先收口释放槽位再重抛同步异常（修前红：active 槽占用永不落定——后继问死排）', async () => {
    const b = fakeBackend('bad');
    let boom = true;
    b.backend.confirm = (): Promise<boolean> => {
      // 坏后端形：同步 throw（非 rejected promise）——present 调用点直接穿出
      if (boom) throw new Error('sync boom');
      return Promise.resolve(true);
    };
    const ui = makeCore([b.backend]);
    // 调用方契约不变（修后仍成立）：同步异常照抛回（enqueue 链穿出）
    expect(() => ui.confirm('s1', 'Q')).toThrow('sync boom');
    boom = false;
    // 修前红主证：AskQueue active 槽已占用且永不落定——pending 恒 ['confirm']
    expect(ui.pending('s1')).toEqual([]);
    // 修前红次证：后继健康 confirm 死排无呈现——修后正常起跑作答
    const p2 = ui.confirm('s1', 'Q2');
    expect(await p2).toBe(true);
    expect(ui.pending('s1')).toEqual([]);
  });

  it('晋升径 present 同步抛错：折诊断不上抛——零 unhandledRejection、后继照常顶上（修前红：throw cause 在 finish 微任务语境无人接——崩溃编舞 exit(1) 杀整机）', async () => {
    const b = fakeBackend('bad');
    b.backend.input = (): Promise<string> => {
      // 坏后端形：同步 throw（非 rejected promise）——乙在排队期零呈现，
      // 晋升时刻（settled 内 start）才炸
      throw new Error('sync boom');
    };
    const ui = makeCore([b.backend]);
    // 进程级收集器：修前 throw cause 穿到 present(...).then(finish,...) 派生
    // promise 无人接 → unhandledRejection（signals.ts 崩溃编舞 exit(1)）——
    // 单个坏 ask 被放大成整机崩溃
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onRejection);
    try {
      const p1 = ui.confirm('s1', '甲问'); // 甲：直晋队首（健康 confirm 在飞）
      const p2 = ui.input('s1', '乙问'); // 乙：坏后端排队——enqueue 期不炸（start 未进）
      expect(ui.pending('s1')).toEqual(['confirm', 'input']);
      b.confirmAsks[0]?.resolve(true); // 甲落定 → finish 微任务晋升乙 → present 同步抛
      expect(await p1).toBe(true);
      expect(await p2).toBe(''); // 乙仍保守值收场（start 钩子先 finish 再重抛——promise 契约不变）
      // 让 unhandledRejection 事件触发（Node 在微任务排干后的进程轮回调发）
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(rejections).toEqual([]); // 修前红：收集器收到 sync boom 的 rejection
      // 槽不卡死：第三 ask 照常直晋呈现（队列已让位）
      const p3 = ui.confirm('s1', '丙问');
      expect(b.confirmAsks.length).toBe(2);
      b.confirmAsks[1]?.resolve(false);
      expect(await p3).toBe(false);
      expect(ui.pending('s1')).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });

  it('审批呈现异常折保守值 cancel（fail-closed——组合根只测过 confirm 族异常）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    b.approvalAsks[0]?.reject(new Error('backend crash'));
    expect(await p).toBe('cancel');
  });

  it('审批降级到底 → unavailable（零 approval capability 后端——headless 结构态；04 §9 无应答者语义非用户取消）', async () => {
    const b = fakeBackend('headless', { approval: false });
    const ui = makeCore([b.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    // 修前误答 'cancel'——decided 错标 cancel/user 双失真（2026-09-13 真模型
    // 实测实锤：headless run 触发写类审批对，模型被「run 已打断」文案误导连试 3 次）
    expect(await p).toBe('unavailable');
    expect(b.notified).toEqual(['写文件']); // 摘要仍 notify 呈现（记录面不缺）
  });

  it('审批多后端竞速先答先得、败腿经内部 signal 撤销（04 §9 跨入口竞速同链）', async () => {
    const b1 = fakeBackend('tui');
    const b2 = fakeBackend('web');
    const ui = makeCore([b1.backend, b2.backend]);
    const p = ui.askApproval('s1', { summary: '删文件' });
    b2.approvalAsks[0]?.resolve('reject');
    expect(await p).toBe('reject');
    expect(b1.approvalAsks[0]?.signal?.aborted).toBe(true);
  });

  it('瞬时 fail-closed 腿不毒化竞速：unavailable 只投票不落定——真观众后答仍胜（第八轮 C1 修前红：混合观众形 SDK 腿零订阅者）', async () => {
    // 形位=serve --port / daemon 双挂：真观众腿（浏览器 SSE 在场，挂起待答）
    // + SDK 腿（该会话零 /v1/events 订阅者——backend.ts 无观众即创建时立即
    // resolve 'unavailable'，与下方即时已决 promise 同形）
    const spectator = fakeBackend('web');
    const zeroAudience = fakeBackend('sdk');
    zeroAudience.backend.askApproval = (): Promise<ApprovalAskAnswer> => Promise.resolve('unavailable');
    const ui = makeCore([spectator.backend, zeroAudience.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    // 修前红：Promise.race 被瞬时 'unavailable' 腿整场毒化——观众腿被撤销、
    // decide 后答恒 superseded（serve-entry「审批跨入口竞速」同形实锤）
    spectator.approvalAsks[0]?.resolve('approve');
    expect(await p).toBe('approve');
    // 落定出队收口（落定时 controller.abort 统一达所有腿——胜腿收 abort 是
    // settled 守卫下的无害 no-op，产线 SDK/webui 后端同律）
    expect(ui.pending('s1')).toEqual([]);
  });

  it('全腿皆 unavailable → fail-closed unavailable（混合形保单腿 headless 语义——全腿结构性无人仍立即收口）', async () => {
    const a = fakeBackend('sdk-a');
    a.backend.askApproval = (): Promise<ApprovalAskAnswer> => Promise.resolve('unavailable');
    const b = fakeBackend('sdk-b');
    b.backend.askApproval = (): Promise<ApprovalAskAnswer> => Promise.resolve('unavailable');
    const ui = makeCore([a.backend, b.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    expect(await p).toBe('unavailable');
  });

  it('败腿迟到真裁决静默丢弃：不触 always 回写副作用（修前红：投票重排后 superseded 腿照发 onApprovalAlways——旧 race 败腿静默语义丢失）', async () => {
    const b1 = fakeBackend('tui');
    const b2 = fakeBackend('web');
    const alwaysEntries: string[] = [];
    const ui = makeCore([b1.backend, b2.backend], (entry) => alwaysEntries.push(entry));
    const p = ui.askApproval('s1', { summary: '写文件', suggestedEntry: 'allow-write' });
    b1.approvalAsks[0]?.resolve('approve'); // 真裁决先到——外层 ask 落定
    b2.approvalAsks[0]?.resolve('always'); // 败腿迟到真裁决——微任务 FIFO 后到
    expect(await p).toBe('approve');
    expect(alwaysEntries).toEqual([]); // 修前红：superseded 腿的 always 回写照发（策略表被败腿污染）
  });

  it('【修前红】会话级 always 不折叠（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ③）：答案 always + scope: session 原样以结构形上行；无草案亦不折 approve、不触 onApprovalAlways', async () => {
    const b = fakeBackend('tui');
    const alwaysEntries: string[] = [];
    const ui = makeCore([b.backend], (entry) => alwaysEntries.push(entry));
    const sessionAlways = { answer: 'always', decision: { scope: 'session' } } as unknown as ApprovalAskAnswer;
    // 无草案形（管道 / 带旗标命令——ask 不携 suggestedEntry）：修前折成一次性 approve，会话级答案到不了服务层
    const p = ui.askApproval('s1', { summary: '执行命令 npm test --silent' });
    b.approvalAsks[0]?.resolve(sessionAlways);
    expect(await p).toEqual({ answer: 'always', decision: { scope: 'session' } }); // 修前：'approve'
    expect(alwaysEntries).toEqual([]);
    // 有草案形选「本会话不再询问此命令」：同样不落表（不调 onApprovalAlways）、结构形上行
    const q = ui.askApproval('s1', { summary: '执行命令 npm test', suggestedEntry: 'bash npm' });
    b.approvalAsks[1]?.resolve(sessionAlways);
    expect(await q).toEqual({ answer: 'always', decision: { scope: 'session' } }); // 修前：'always' + onApprovalAlways('bash npm')
    expect(alwaysEntries).toEqual([]);
  });

  it('落表级 always 零变：不带 scope 的 always + 草案 → onApprovalAlways 回写、裸答案上行；不带 scope 的 always 无草案 → 折 approve（既有防御收口）', async () => {
    const b = fakeBackend('tui');
    const alwaysEntries: string[] = [];
    const ui = makeCore([b.backend], (entry) => alwaysEntries.push(entry));
    const p = ui.askApproval('s1', { summary: '写入 /a', suggestedEntry: 'write /a' });
    b.approvalAsks[0]?.resolve('always');
    expect(await p).toBe('always');
    const q = ui.askApproval('s1', { summary: '执行命令 ls | grep x' });
    b.approvalAsks[1]?.resolve('always');
    expect(await q).toBe('approve');
    expect(alwaysEntries).toEqual(['write /a']);
  });

  it('外部 abort 收口后迟到 always 腿静默：不触 always 回写副作用（修前红：腿 then 只检 decided 胜负门不检整体收口门——settleApprovalAlways 先求值，策略表被已收口 ask 污染）', async () => {
    const b = fakeBackend('tui');
    const alwaysEntries: string[] = [];
    const ui = makeCore([b.backend], (entry) => alwaysEntries.push(entry));
    const ac = new AbortController();
    // 不 await——先制造在飞 ask，再外部 abort（run 打断/会话收口的生产形）
    const p = ui.askApproval('s1', { summary: '写文件', suggestedEntry: 'allow-write' }, { signal: ac.signal });
    ac.abort(); // 外部 signal 经核折入 finish——保守值收场 + 内部信号撤销传播
    expect(b.approvalAsks[0]?.signal?.aborted).toBe(true); // 整体收口门已闭（finish 是 controller.abort 唯一调用位）
    expect(await p).toBe('cancel');
    b.approvalAsks[0]?.resolve('always'); // 后端呈现竞窗的迟到应答——腿 promise 照常落定
    await new Promise<void>((resolve) => setImmediate(resolve)); // 排干微任务让迟到腿 then 回调跑完
    expect(alwaysEntries).toEqual([]); // 修前红：decided 仍 false → resolve(settleApprovalAlways(...)) 副作用照发
    expect(await p).toBe('cancel'); // 收口值不复活（迟到腿连 resolve 都是 no-op）
  });

  it('多腿形同洞盖：abort 收口后一腿迟到 always、另一腿迟到真裁决全静默（修前红：decided 门只盖多腿间竞速，不盖整体收口后的迟到）', async () => {
    const b1 = fakeBackend('tui');
    const b2 = fakeBackend('web');
    const alwaysEntries: string[] = [];
    const ui = makeCore([b1.backend, b2.backend], (entry) => alwaysEntries.push(entry));
    const ac = new AbortController();
    const p = ui.askApproval('s1', { summary: '写文件', suggestedEntry: 'allow-write' }, { signal: ac.signal });
    ac.abort();
    expect(await p).toBe('cancel');
    b1.approvalAsks[0]?.resolve('always'); // 迟到 always 腿——回写副作用须静默
    b2.approvalAsks[0]?.resolve('approve'); // 迟到真裁决腿——同静默（收口值不覆写）
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(alwaysEntries).toEqual([]); // 修前红：多腿形同洞——迟到 always 腿照发 onApprovalAlways
    expect(await p).toBe('cancel');
  });

  it('投票制反向交错回归锁：真裁决先到、迟到 unavailable 票 no-op——结果不被覆写、全票分支不触发', async () => {
    // 与「瞬时 fail-closed 腿不毒化竞速」锁互为反向（那把锁 unavailable 先
    // 到、真答后到；本把锁真答先到、票后到）——胜负门置位后迟到票连计票
    // 都不走，1 票恒不满 2，fail-closed 分支无从触发
    const b1 = fakeBackend('tui');
    const b2 = fakeBackend('web');
    const ui = makeCore([b1.backend, b2.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    b1.approvalAsks[0]?.resolve('approve'); // 真裁决先到——落定
    b2.approvalAsks[0]?.resolve('unavailable'); // 迟到票——no-op
    expect(await p).toBe('approve');
    expect(ui.pending('s1')).toEqual([]); // 落定出队收口——全票 fail-closed 分支未触发
  });
});

/* ---------------- ask 收场单汇点通知（挖掘 36 轮 [2]——AskSettledNotice 全形态） ---------------- */

describe('ask 收场单汇点通知（挖掘 36 轮 [2]——07 §4.1 问答落史行的核侧真源）', () => {
  /** 造核 + 通知收集器（全 it 共用形） */
  function makeNoticing(backends: UiBackend<never>[]) {
    const notices: import('./types.js').AskSettledNotice[] = [];
    const ui = makeCore(backends, undefined, (n) => notices.push(n));
    return { ui, notices };
  }

  it('confirm 双值映射 是/否 + cancelled 形 question 在场 answer 缺席', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    const p1 = ui.confirm('s1', '做吗？');
    b.confirmAsks[0]?.resolve(true);
    await p1;
    const p2 = ui.confirm('s1', '再试？');
    b.confirmAsks[1]?.resolve(false);
    await p2;
    const ac = new AbortController();
    const p3 = ui.confirm('s1', '取消我', { signal: ac.signal });
    ac.abort(); // 外 signal 撤销——保守位 cancelled（answer 键缺席非空串）
    await p3;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'confirm', question: '做吗？', outcome: 'answered', answer: '是' },
      { sessionId: 's1', kind: 'confirm', question: '再试？', outcome: 'answered', answer: '否' },
      { sessionId: 's1', kind: 'confirm', question: '取消我', outcome: 'cancelled' },
    ]);
  });

  it('select label 优先 + validateChoice 保守塌缩非集答案 → answered 裸空串（「（空）」词专属 input 形）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    const p1 = ui.select('s1', '选档', [
      { label: '高配', value: 'pro' },
      { label: '标准', value: 'std' },
    ]);
    b.selectAsks[0]?.resolve('pro'); // label 优先（value !== label 形下记 label）
    await p1;
    const p2 = ui.select('s1', '再选', [{ label: '高配', value: 'pro' }]);
    b.selectAsks[1]?.resolve('nope'); // 非集答案——validateChoice 塌缩 ''（fail-closed）
    await p2;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'select', question: '选档', outcome: 'answered', answer: '高配' },
      { sessionId: 's1', kind: 'select', question: '再选', outcome: 'answered', answer: '' },
    ]);
  });

  it('input 原文直记 + 空输入记「（空）」占位词面（呈现面可辨「答了空」与「没答」）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    const p1 = ui.input('s1', '名字？');
    b.inputAsks[0]?.resolve('murong');
    await p1;
    const p2 = ui.input('s1', '备注？', { placeholder: '可留空' });
    b.inputAsks[1]?.resolve('');
    await p2;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'input', question: '名字？', outcome: 'answered', answer: 'murong' },
      { sessionId: 's1', kind: 'input', question: '备注？', outcome: 'answered', answer: '（空）' },
    ]);
  });

  it('R181：input 的 initialText 透传后端（07 L406 UiInputOptions.initialText——预填文本；缺席不携键；修前红：核重组 opts 丢位——后端收不到预填）', async () => {
    const seen: (UiInputOptions | undefined)[] = [];
    const capture: UiBackend<never> = {
      id: 'capture',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: true,
        setStatus: false,
        setWidget: false,
        approval: false,
      },
      hasAudience: () => true,
      notify: () => undefined,
      input: (_message, opts) => {
        seen.push(opts);
        return Promise.resolve('');
      },
    };
    const { ui } = makeNoticing([capture]);
    await ui.input('s1', '重命名会话', { initialText: '现名', placeholder: '留空回车=取消' });
    await ui.input('s1', '为会话命名');
    expect(seen[0]).toMatchObject({ initialText: '现名', placeholder: '留空回车=取消' }); // 预填与占位并行透传
    expect(seen[1]?.initialText).toBeUndefined(); // 缺席 = 不携键（后端零行为变）
  });

  /* ---------------- answerOf 掩码族（挖掘 37 轮件 3——04 §7 执法位=answerOf 产出口） ---------------- */

  it('掩码族①sensitive 旗 → 定长掩形 + resolve 原文照常（调用方自持处置权——掩码只辖落史段）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    // 修前红：sensitive 键未在（TS2353）+ answerOf 明文归册（断言掩形红）
    const p = ui.input('s1', '密钥？', { sensitive: true });
    b.inputAsks[0]?.resolve('sk-live-abcdef123456');
    await expect(p).resolves.toBe('sk-live-abcdef123456'); // 原文 resolve 不掩（落码后此断言仍绿——设计内两分立）
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'input', question: '密钥？', outcome: 'answered', answer: '[REDACTED:sensitive-input]' },
    ]);
  });

  it('掩码族②兜底扫描两腿并集制：值基腿（sensitiveValues 册）与模式腿（api_key= 赋值形）命中即掩、无命中原文照落', async () => {
    const b = fakeBackend('tui');
    const notices: import('./types.js').AskSettledNotice[] = [];
    const ui = makeCore(
      [b.backend],
      undefined,
      (n) => notices.push(n),
      () => ['known-secret-value-9876543'], // 值基腿源（≥8 长明文在场）
    );
    const p1 = ui.input('s1', '值？');
    b.inputAsks[0]?.resolve('prefix known-secret-value-9876543 suffix'); // 值基腿命中
    await p1;
    const p2 = ui.input('s1', '赋值？');
    b.inputAsks[1]?.resolve('api_key=abcd1234efgh5678'); // 模式腿命中（敏感键名赋值形）
    await p2;
    const p3 = ui.input('s1', '备注？');
    b.inputAsks[2]?.resolve('普通备注'); // 两腿皆空——原文照落
    await p3;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'input', question: '值？', outcome: 'answered', answer: '[REDACTED:sensitive-input]' },
      { sessionId: 's1', kind: 'input', question: '赋值？', outcome: 'answered', answer: '[REDACTED:sensitive-input]' },
      { sessionId: 's1', kind: 'input', question: '备注？', outcome: 'answered', answer: '普通备注' },
    ]);
  });

  it('掩码族③空输入占位词豁免：sensitive 形空答 → 「（空）」不掩（掩占位词是伪安全）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    const p = ui.input('s1', '可空？', { sensitive: true });
    b.inputAsks[0]?.resolve('');
    await p;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'input', question: '可空？', outcome: 'answered', answer: '（空）' },
    ]);
  });

  it('approval 族零本通知（durable 词对走 approval/settled 自有面——另立挂账）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    b.approvalAsks[0]?.resolve('approve');
    expect(await p).toBe('approve');
    expect(notices).toEqual([]);
  });

  it('排队期收场零通知（早退不入队 + 排队中 abort 未 start——「从未问出」零记录）', async () => {
    const b = fakeBackend('tui');
    const { ui, notices } = makeNoticing([b.backend]);
    // 早退形：入参 signal 已中止——零呈现零入队零通知
    const aborted = new AbortController();
    aborted.abort();
    await ui.confirm('s1', 'Q', { signal: aborted.signal });
    expect(notices).toEqual([]);
    // 排队形：p1 占队首（挂起未答），p2 排队中被外 signal 收场——started=false 零通知
    const p1 = ui.confirm('s1', '第一问');
    const ac2 = new AbortController();
    const p2 = ui.confirm('s1', '第二问', { signal: ac2.signal });
    ac2.abort();
    await p2;
    expect(notices).toEqual([]); // 排队件从未呈现——零记录
    b.confirmAsks[0]?.resolve(true); // 清场：队首答走（唯一一条通知——answered）
    await p1;
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'confirm', question: '第一问', outcome: 'answered', answer: '是' },
    ]);
  });

  it('降级腿记原问题非降级提示文（confirm→input (y/n) 形作答——question 单源 UiCore 入参）', async () => {
    const b = fakeBackend('lying');
    (b.backend as unknown as { confirm?: unknown }).confirm = undefined; // 降级触发位
    const { ui, notices } = makeNoticing([b.backend]);
    const p = ui.confirm('s1', '做吗？');
    expect(b.inputAsks[0]?.message).toContain('做吗？ (y/n)'); // 降级提示文只在呈现面
    b.inputAsks[0]?.resolve('y');
    expect(await p).toBe(true);
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'confirm', question: '做吗？', outcome: 'answered', answer: '是' },
    ]); // 记录面 question = 原问题（免问题失真）
  });

  it('竞速败腿单通知 answered（后端 A 先答、B 经 signal 折入撤销——真相在单汇点可辨非已取消）', async () => {
    const bA = fakeBackend('tui');
    const bB = fakeBackend('web');
    const { ui, notices } = makeNoticing([bA.backend, bB.backend]);
    const p = ui.confirm('s1', '做吗？');
    expect(bA.confirmAsks).toHaveLength(1); // 双后端并发竞速
    expect(bB.confirmAsks).toHaveLength(1);
    bA.confirmAsks[0]?.resolve(true); // A 先答——finish(true, answered) + abort 传播 B
    expect(await p).toBe(true);
    expect(notices).toEqual([
      { sessionId: 's1', kind: 'confirm', question: '做吗？', outcome: 'answered', answer: '是' },
    ]); // 恰一条、answered（败腿撤销不误记已取消——记录位归核的结构性理由）
  });

  it('askSettledSink 缺席 = 零通知零行为（缺席注入律——三件收场零异常值照常）', async () => {
    const b = fakeBackend('tui');
    const ui = makeCore([b.backend]); // 不传 sink——缺席形
    const p1 = ui.confirm('s1', '做吗？');
    b.confirmAsks[0]?.resolve(true);
    expect(await p1).toBe(true); // 收场值不受影响
    const ac = new AbortController();
    const p2 = ui.input('s1', '备注？', { signal: ac.signal });
    ac.abort();
    expect(await p2).toBe(''); // 保守值收场不炸
  });
});

describe('widget 槽与状态面观察位', () => {
  it('widgetOf 单槽语义：后写胜前写、null 清空、未知会话 null（repaint 载荷消费面）', () => {
    const ui = makeCore([]);
    ui.setWidget('s1', { kind: 'a' });
    expect(ui.widgetOf('s1')).toEqual({ node: { kind: 'a' } });
    ui.setWidget('s1', { kind: 'b' });
    expect(ui.widgetOf('s1')).toEqual({ node: { kind: 'b' } });
    ui.setWidget('s1', null);
    expect(ui.widgetOf('s1')).toBeNull();
    expect(ui.widgetOf('nobody')).toBeNull();
  });

  it('setStatus 零 capable 后端 no-op 不抛（缺席面静默——扇出过滤位）', () => {
    const b = fakeBackend('web', { setStatus: false });
    const ui = makeCore([b.backend]);
    expect(() => ui.setStatus('s1', '思考中')).not.toThrow();
    expect(b.statusCalls).toEqual([]);
  });
});

describe('questions 多问题提问原语（R141 / R143）', () => {
  it('能力在场：多后端竞速胜出撤销败腿、落史含首问/首答/备注、取消与 abort 落 cancelled 收 {}', async () => {
    const qAsksA: Array<{
      questions: readonly unknown[];
      signal: AbortSignal | undefined;
      resolve: (v: Record<string, { answer?: string; note?: string }>) => void;
    }> = [];
    const qAsksB: Array<{
      questions: readonly unknown[];
      signal: AbortSignal | undefined;
      resolve: (v: Record<string, { answer?: string; note?: string }>) => void;
    }> = [];
    const makeQBackend = (id: string, bucket: typeof qAsksA): UiBackend<never> => ({
      ...fakeBackend(id).backend,
      capabilities: {
        ...fakeBackend(id).backend.capabilities,
        ...({ questions: true } as Partial<UiCapabilities>),
      },
      ...({
        questions: (questions: readonly unknown[], opts?: { signal?: AbortSignal }) => {
          const d = deferred<Record<string, { answer?: string; note?: string }>>();
          bucket.push({ questions, signal: opts?.signal, resolve: d.resolve });
          return d.promise;
        },
      } as Record<string, unknown>),
    });
    const notices: Array<Record<string, unknown>> = [];
    const ui = makeCore([makeQBackend('tui', qAsksA), makeQBackend('other', qAsksB)], undefined, (n) =>
      notices.push(n as unknown as Record<string, unknown>),
    );
    const uiAny = ui as unknown as {
      hasQuestionsBackend: () => boolean;
      questions: (
        sid: string,
        qs: readonly {
          id: string;
          header: string;
          question: string;
          options?: readonly { label: string; description?: string }[];
          isOther?: boolean;
          isSecret?: boolean;
        }[],
        opts?: { signal?: AbortSignal },
      ) => Promise<Record<string, { answer?: string; note?: string }>>;
    };

    expect(uiAny.hasQuestionsBackend()).toBe(true);
    const qs = [
      { id: 'q1', header: '风格', question: '选择构建工具', options: [{ label: 'Vite' }, { label: 'esbuild' }] },
      { id: 'q2', header: '测试', question: '选择测试框架', options: [{ label: 'Vitest' }] },
    ];
    const p1 = uiAny.questions('s1', qs);
    expect(qAsksA).toHaveLength(1);
    expect(qAsksB).toHaveLength(1);
    qAsksA[0]!.resolve({ q1: { answer: 'Vite', note: '偏好冷启快' }, q2: { answer: 'Vitest' } });
    expect(await p1).toEqual({ q1: { answer: 'Vite', note: '偏好冷启快' }, q2: { answer: 'Vitest' } });
    expect(qAsksB[0]!.signal?.aborted).toBe(true);
    expect(notices[0]).toEqual({
      sessionId: 's1',
      kind: 'questions',
      question: '选择构建工具',
      outcome: 'answered',
      answer: 'Vite',
      note: '偏好冷启快',
    });

    // 整组取消（面板返回 {}）→ outcome: 'cancelled'
    const p2 = uiAny.questions('s1', qs);
    qAsksA[1]!.resolve({});
    expect(await p2).toEqual({});
    expect(notices[1]).toEqual({
      sessionId: 's1',
      kind: 'questions',
      question: '选择构建工具',
      outcome: 'cancelled',
    });

    // 外部 abort → {} + outcome: 'cancelled'
    const ac = new AbortController();
    const p3 = uiAny.questions('s1', qs, { signal: ac.signal });
    ac.abort();
    expect(await p3).toEqual({});
    expect(notices[2]).toEqual({
      sessionId: 's1',
      kind: 'questions',
      question: '选择构建工具',
      outcome: 'cancelled',
    });
  });

  it('isSecret 保守形：落史不存明文答案与备注、只存已答标记，resolve 原值照常返回调用方', async () => {
    const bucket: Array<{ resolve: (v: Record<string, { answer?: string; note?: string }>) => void }> = [];
    const b: UiBackend<never> = {
      ...fakeBackend('tui').backend,
      capabilities: { ...fakeBackend('tui').backend.capabilities, ...({ questions: true } as Partial<UiCapabilities>) },
      ...({
        questions: () => {
          const d = deferred<Record<string, { answer?: string; note?: string }>>();
          bucket.push({ resolve: d.resolve });
          return d.promise;
        },
      } as Record<string, unknown>),
    };
    const notices: Array<Record<string, unknown>> = [];
    const ui = makeCore([b], undefined, (n) => notices.push(n as unknown as Record<string, unknown>)) as unknown as {
      questions: (
        sid: string,
        qs: readonly { id: string; header: string; question: string; isSecret?: boolean }[],
      ) => Promise<Record<string, { answer?: string; note?: string }>>;
    };
    const p = ui.questions('s1', [{ id: 'tok', header: '密钥', question: '输入访问令牌', isSecret: true }]);
    bucket[0]!.resolve({ tok: { answer: 'secret-token-xyz', note: 'pin-9988' } });
    expect(await p).toEqual({ tok: { answer: 'secret-token-xyz', note: 'pin-9988' } });
    expect(JSON.stringify(notices[0])).not.toContain('secret-token-xyz');
    expect(JSON.stringify(notices[0])).not.toContain('pin-9988');
    expect(notices[0]).toMatchObject({
      sessionId: 's1',
      kind: 'questions',
      question: '输入访问令牌',
      outcome: 'answered',
    });
    expect(typeof notices[0]?.answer).toBe('string');
    expect((notices[0]?.answer as string).length).toBeGreaterThan(0);
  });

  it('零 questions 能力后端：hasQuestionsBackend 为 false，questions 降级返回 {}', async () => {
    const b = fakeBackend('webui'); // 未声明 questions 能力位
    const ui = makeCore([b.backend]) as unknown as {
      hasQuestionsBackend: () => boolean;
      questions: (
        sid: string,
        qs: readonly { id: string; header: string; question: string }[],
      ) => Promise<Record<string, { answer?: string; note?: string }>>;
    };
    expect(ui.hasQuestionsBackend()).toBe(false);
    const res = await ui.questions('s1', [{ id: 'q1', header: 'h', question: '问句' }]);
    expect(res).toEqual({});
  });

  it('甲 C2 原型键安全：__proto__ 提交不误判取消、缺席 toString / constructor 不穿透原型', async () => {
    const bucket: Array<{ resolve: (v: Record<string, { answer?: string; note?: string }>) => void }> = [];
    const b: UiBackend<never> = {
      ...fakeBackend('tui').backend,
      capabilities: { ...fakeBackend('tui').backend.capabilities, questions: true },
      questions: () => {
        const d = deferred<Record<string, { answer?: string; note?: string }>>();
        bucket.push({ resolve: d.resolve });
        return d.promise;
      },
    };
    const notices: Array<Record<string, unknown>> = [];
    const ui = makeCore([b], undefined, (n) => notices.push(n as unknown as Record<string, unknown>));

    // 1) __proto__ 自有键提交：不得误判 cancelled，落史取真实答案
    const p1 = ui.questions('s1', [{ id: '__proto__', header: 'H', question: '原型键测试' }]);
    const protoAnswer: Record<string, { answer?: string; note?: string }> = {};
    Object.defineProperty(protoAnswer, '__proto__', {
      value: { answer: 'A', note: '说明' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    bucket[0]!.resolve(protoAnswer);
    const res1 = await p1;
    expect(Object.hasOwn(res1, '__proto__')).toBe(true);
    expect(notices[0]).toEqual({
      sessionId: 's1',
      kind: 'questions',
      question: '原型键测试',
      outcome: 'answered',
      answer: 'A',
      note: '说明',
    });

    // 2) 首题 id='toString' 仅存在于原型链（非自有键），次题 id='q2' 为真实自有答案：
    // 不得穿透原型链读到非自有属性，须经 Object.hasOwn 命中次题真实答案
    const p2 = ui.questions('s1', [
      { id: 'toString', header: 'H1', question: '问1' },
      { id: 'q2', header: 'H2', question: '问2' },
    ]);
    const withProtoShadow = Object.create({ toString: { answer: 'PROTO_LEAK', note: 'BAD' } }) as Record<
      string,
      { answer?: string; note?: string }
    >;
    withProtoShadow.q2 = { answer: 'REAL' };
    bucket[1]!.resolve(withProtoShadow);
    await p2;
    expect(notices[1]).toEqual({
      sessionId: 's1',
      kind: 'questions',
      question: '问1',
      outcome: 'answered',
      answer: 'REAL',
    });
  });

  it('甲 N4 边界：预中止零副作用、排队中止让位、同队 FIFO、后端抛错/拒绝收口、非 isSecret 题 note 敏感值掩码', async () => {
    const base = fakeBackend('tui');
    let collapseCount = 0;
    const qBucket: Array<{
      signal: AbortSignal | undefined;
      resolve: (v: Record<string, { answer?: string; note?: string }>) => void;
      reject: (err: unknown) => void;
    }> = [];
    let throwSync = false;
    const b: UiBackend<never> = {
      ...base.backend,
      capabilities: { ...base.backend.capabilities, questions: true },
      collapseAltScreen: () => {
        collapseCount += 1;
      },
      questions: (_qs, opts) => {
        if (throwSync) throw new Error('boom-sync');
        const d = deferred<Record<string, { answer?: string; note?: string }>>();
        qBucket.push({ signal: opts?.signal, resolve: d.resolve, reject: d.reject });
        return d.promise;
      },
    };
    const notices: Array<Record<string, unknown>> = [];
    const ui = makeCore(
      [b],
      undefined,
      (n) => notices.push(n as unknown as Record<string, unknown>),
      () => ['TOP_SECRET_VAL_99'],
    );
    const qs = [{ id: 'q1', header: 'H', question: '问句' }];

    // 1) 预中止 signal：零 collapseAltScreen、零 onAskSettled、立收 {}
    const preAborted = new AbortController();
    preAborted.abort();
    expect(await ui.questions('s1', qs, { signal: preAborted.signal })).toEqual({});
    expect(collapseCount).toBe(0);
    expect(notices).toHaveLength(0);
    expect(qBucket).toHaveLength(0);

    // 2) 同队 FIFO + 排队期 abort 让位：confirm 在飞，两道 questions 入队，前一道排队期 abort 不扰 confirm 且零落史，后一道按 FIFO 晋升
    const c1 = ui.confirm('s1', '先确认');
    expect(base.confirmAsks).toHaveLength(1);
    const queuedAbort = new AbortController();
    const qQueuedAborted = ui.questions('s1', qs, { signal: queuedAbort.signal });
    const qQueuedNext = ui.questions('s1', qs);
    expect(qBucket).toHaveLength(0);
    queuedAbort.abort();
    expect(await qQueuedAborted).toEqual({});
    expect(qBucket).toHaveLength(0);
    base.confirmAsks[0]!.resolve(true);
    expect(await c1).toBe(true);
    expect(qBucket).toHaveLength(1); // 后继自动晋升
    // 非 isSecret 题 note 含敏感值 → 落史 note 掩码，resolve 原文完好归调用方
    qBucket[0]!.resolve({ q1: { answer: '普通', note: '包含 TOP_SECRET_VAL_99 的备注' } });
    expect(await qQueuedNext).toEqual({ q1: { answer: '普通', note: '包含 TOP_SECRET_VAL_99 的备注' } });
    // notices[0] 是 confirm，notices[1] 是 qQueuedNext（qQueuedAborted 从未呈现故零通知）
    expect(notices).toHaveLength(2);
    expect(notices[1]).toMatchObject({
      kind: 'questions',
      outcome: 'answered',
      answer: '普通',
      note: '[REDACTED:sensitive-input]',
    });

    // 3) 后端异步拒出 → 保守收 {} + outcome: 'cancelled'
    const qReject = ui.questions('s1', qs);
    qBucket[1]!.reject(new Error('backend-fail'));
    expect(await qReject).toEqual({});
    expect(notices[2]).toMatchObject({ kind: 'questions', outcome: 'cancelled' });

    // 4) 后端同步抛错 → 释放队列、抛回调用方且后续问不死排
    throwSync = true;
    expect(() => ui.questions('s1', qs)).toThrow('boom-sync');
    throwSync = false;
    const qAfterThrow = ui.questions('s1', qs);
    expect(qBucket).toHaveLength(3);
    qBucket[2]!.resolve({ q1: { answer: '恢复' } });
    expect(await qAfterThrow).toEqual({ q1: { answer: '恢复' } });
  });
});

describe('Wave 3b 契约与核心单源：R147 abort reason 双态 + R148(a) sourceLabel 透传', () => {
  it('R147 ④：多后端竞速他端先答 → 败腿收到的 signal.reason.outcome === "answered"', async () => {
    const capturedSignals: AbortSignal[] = [];
    let resolveWinner!: (answer: 'approve') => void;
    const winner: UiBackend<never> = {
      id: 'web',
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
        new Promise((resolve) => {
          resolveWinner = resolve;
        }),
    };
    const loser: UiBackend<never> = {
      id: 'tui',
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
      askApproval: (_sid, _req, opts) => {
        if (opts?.signal !== undefined) capturedSignals.push(opts.signal);
        return new Promise(() => {});
      },
    };
    const ui = makeCore([winner, loser]);
    const p = ui.askApproval('s1', { summary: '写文件' });
    resolveWinner('approve');
    expect(await p).toBe('approve');
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0]!.aborted).toBe(true);
    // R147 ④：修前 controller.abort() 无 reason（Node 缺省 AbortError DOMException，无 outcome 字段）→ 红
    expect((capturedSignals[0]!.reason as { outcome?: unknown } | undefined)?.outcome).toBe('answered');
  });

  it('R147 ④：外部 signal abort 真撤销 → 后端收到的 signal.reason.outcome === "cancelled"', async () => {
    const capturedSignals: AbortSignal[] = [];
    const tui: UiBackend<never> = {
      id: 'tui',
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
      askApproval: (_sid, _req, opts) => {
        if (opts?.signal !== undefined) capturedSignals.push(opts.signal);
        return new Promise(() => {});
      },
    };
    const ui = makeCore([tui]);
    const ac = new AbortController();
    const p = ui.askApproval('s1', { summary: '写文件' }, { signal: ac.signal });
    ac.abort();
    expect(await p).toBe('cancel');
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0]!.aborted).toBe(true);
    expect((capturedSignals[0]!.reason as { outcome?: unknown } | undefined)?.outcome).toBe('cancelled');
  });

  it('R148(a)：sourceLabel 透传至 confirm / select / input / askApproval 后端（缺席不携键）', async () => {
    const seen: Record<string, (string | undefined)[]> = { confirm: [], select: [], input: [], approval: [] };
    const backend: UiBackend<never> = {
      id: 'capture',
      capabilities: {
        notify: true,
        confirm: true,
        select: true,
        input: true,
        approval: true,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: () => {},
      confirm: (_m, opts) => {
        seen['confirm']!.push(opts?.sourceLabel);
        return Promise.resolve(true);
      },
      select: (_m, _c, opts) => {
        seen['select']!.push(opts?.sourceLabel);
        return Promise.resolve('a');
      },
      input: (_m, opts) => {
        seen['input']!.push(opts?.sourceLabel);
        return Promise.resolve('ok');
      },
      askApproval: (_sid, _req, opts) => {
        seen['approval']!.push(opts?.sourceLabel);
        return Promise.resolve('approve');
      },
    };
    const ui = makeCore([backend]);
    await ui.confirm('s1', '确认？', { sourceLabel: '后端排查' });
    await ui.confirm('s1', '确认？');
    await ui.select('s1', '选？', [{ value: 'a', label: 'A' }], { sourceLabel: '后端排查' });
    await ui.select('s1', '选？', [{ value: 'a', label: 'A' }]);
    await ui.input('s1', '填？', { sourceLabel: '后端排查' });
    await ui.input('s1', '填？');
    await ui.askApproval('s1', { summary: '执行' }, { sourceLabel: '后端排查' });
    await ui.askApproval('s1', { summary: '执行' });
    expect(seen).toEqual({
      confirm: ['后端排查', undefined],
      select: ['后端排查', undefined],
      input: ['后端排查', undefined],
      approval: ['后端排查', undefined],
    });
  });
});
