/**
 * host/assembly 组合根测试——装配序公共段（批 12f-3 防侧门件：TUI 入口与
 * dump-config / plugins list 诊断命令**同一合成代码路径**的执法证据）。
 *
 * 失败三档归一全景：干净退出档（运行时组装失败）× 启用清单损坏档
 * （PLUGIN_ROW_INVALID 先收口再返回——标记释放即证据）× 崩溃取证档
 * （意外异常 crashed:true + crash.log 按 memory 位跳过——诊断形 dataDir
 * 在场仍跳过）。真盘真库（临时目录）+ 真装载管线（core 件 in-process）。
 *
 * 失真源登记（07 篇 §7.5 一行一源）——只假 `Date` 的 obs 告警 e2e 锁：现象 = 该用例在
 * UTC 整点桶界附近偶发「事件时刻在未来」零帧红（真挂钟下事件时刻与评估时刻的先后关系随
 * 桶界漂移）；根因 = 告警评估只读 `now` 所在小时桶、扫描窗只收时刻 ≤ `now` 的事件；判别法 =
 * 用例内 `vi.useFakeTimers({ toFake: ['Date'], now })` 把 `now` 钉在任一 UTC 小时桶的第 30
 * 分钟处、夹具事件时刻取 `Date.now()`——此时红即装配位接线 / 格式化器 / 文案位真缺陷，
 * 不再怀疑时钟。
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';

import { ACTIVE_MARKER_BASENAME } from './single-instance.js';
import {
  assembleHostStack,
  createControlOpensFor,
  obsNotifyFaceOf,
  readDoorsSegmentLive,
  readTriggerOpensLive,
} from './assembly.js';
import type { AssemblySuccess } from './assembly.js';
import type { CorePluginReference } from './loader.js';
import type { PluginContext } from './plugin-context.js';
import { createPluginStoreFs, readEnabledRowsForEdit } from './plugin-store.js';
import { runWithSessionAnchor } from './session-anchor.js';
import { createHostRuntime } from './runtime.js';
import { judgeBootGuard } from './boot-guard.js';
import { BOOT_GUARD_STATE_KEY, BOOT_GUARD_STATE_KIND } from './boot-guard.js';
import type { BootGuardState, BootGuardStore } from './boot-guard.js';
import { TOOL_POLICY_BASENAME, appendToolPolicyEntry, readToolPolicy } from './tool-policy-store.js';
import { SETTINGS_BASENAME } from './settings-store.js';
import { openWebuiFace } from './webui-bridge.js';
import type { PluginRouteRegistry } from '../../plugins/sdk/index.js';
import { canonicalWorkspaceRoot, clearWorkspaceRootCache } from '../context/index.js';
import { canonicalPath } from '../safety/index.js';
import { setSessionApprovalPolicy, setSessionMode } from '../conversation/index.js';
import type { ConversationStack } from './conversation-stack.js';

/**
 * 档位切换的会话基线（2026-12-07 YOLO 模式对 Stage 2b-②——setSessionMode 第三参必填：两轴
 * boot 解析值；生产调用位同形活读栈基线 getter）
 */
function tierBaselineOf(stack: ConversationStack): {
  readonly sandboxMode: 'read-only' | 'workspace-write' | 'danger';
  readonly approvalPolicy: 'ask' | 'on-request' | 'auto-approve' | 'never';
} {
  return { sandboxMode: stack.sandboxMode, approvalPolicy: stack.approvalPolicy };
}
import { createAuditFace } from '../persist/index.js';
// obs 端到端告警锁的夹具件（07 篇 L278 ⑤(f)）：事件写入经 persist 公开面类型、事件源经 session 公开面——
// 「测试文件同律，不深挖 store.js」
import type { EventWrite, SessionRegistration } from '../persist/index.js';
import { SessionLog } from '../session/index.js';
import type { ObsService } from '../../plugins/obs/index.js';
import { openCheckpointStore } from '../../plugins/checkpoint/index.js';
import type { SkillsRegistry } from '../../plugins/skills/index.js';
import type {
  AgentEvent,
  AgentMessage,
  ApprovalAskAnswer,
  ApprovalAskRequest,
  GateInput,
  UiCallLedgerEntry,
} from '../contracts/index.js';
import type { UiBackend } from '../channels/index.js';
// 测试文件豁免拓扑执法（02 §4.3 #4 两账分离——harness 全真组合跨模块合法）：
// TUI 对标 Codex 批 R28/R17 装配锁需要渲染管线真身（深路径仅此测试消费）
import { lookupToolRenderer } from '../channels/index.js';
import { ansiColor } from '../channels/engine/index.js';
import { LiveTranscript, renderBlockStyledLines, type TranscriptBlock } from '../channels/tui/backend/transcript.js';
import type { GoalService } from '../../plugins/goal/index.js';
import type { JobRegistry } from '../../plugins/subagent/index.js';
import {
  customThinkingBudgetsFor,
  fauxProvider,
  modelMetaSourceOf,
  unregisterCustomProviderDef,
} from '../llm/index.js';
// pi-ai 1.0 起 TranscriptContext 不再携带独立 systemPrompt 字段（normalizeContext
// 折叠进 messages 头部 system message）——外发提示词面改经包公开 helper 提取
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai';
// 装配位接线锁取语法面（解析器建树 + 打印机剥注释——与分组形残留扫描同一手法）
import ts from 'typescript';

/** 临时数据目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 新临时目录速记 */
function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** faux 终态文本消息速记（pi-ai 面形状——结构同构缺元数据字段收口在此） */
function fauxText(text: string): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

/** 零用量形状（faux 消息统一 usage 位） */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** faux 工具调用消息速记（审批链 e2e 驱动面——R-1 回归锁用） */
function toolCallOf(id: string, name: string, args: Record<string, unknown>): PiAssistantMessage {
  return {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
    usage: NO_USAGE,
    stopReason: 'toolUse',
    timestamp: 1,
  } as unknown as PiAssistantMessage;
}

describe('工具策略表装配期载入（批 12f-4——04 §9 定形块读侧律；ap-2 更名 + 升格序）', () => {
  it('好形 tool-policy.json：装配照常成功（advisory 免问面在场不拦装配序）', async () => {
    const dir = tmpDir('host-asm-al-ok-');
    writeFileSync(join(dir, 'tool-policy.json'), JSON.stringify({ entries: [{ tool: 'write', pattern: '/w/a.md' }] }));
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) await assembly.runtime.shutdown();
  });

  it('文件级坏形：warn 降级视同空清单——装配仍成功（与 enabled.yaml 拒启律分立的回归锁）', async () => {
    const dir = tmpDir('host-asm-al-bad-');
    writeFileSync(join(dir, 'tool-policy.json'), '{ Oops'); // JSON 坏形
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    // advisory 面坏形降级方向 = 更严（多问）不是拒启（fail-closed 同向）——拒启律是 enabled.yaml 专属
    expect(assembly.ok).toBe(true);
    if (assembly.ok) await assembly.runtime.shutdown();
  });

  it('唯旧 allowlist.json 在场（新名缺席）：升格读入不炸——装配照常（更名迁移防御锁）', async () => {
    const dir = tmpDir('host-asm-al-legacy-');
    writeFileSync(join(dir, 'allowlist.json'), JSON.stringify({ entries: [{ tool: 'write', pattern: '/w/a.md' }] }));
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) await assembly.runtime.shutdown();
  });

  it('纯 memory 形（dataDir null）：策略表双缺不炸——装配照常', async () => {
    const assembly = await assembleHostStack({
      runtime: { memory: true },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) await assembly.runtime.shutdown();
  });
});

describe('assembleHostStack 成功档', () => {
  it('六柄一匣 + corePlugins 透传面（enabled.yaml 缺席 = core 内置态全装）', async () => {
    const dir = tmpDir('host-asm-ok-');
    const applied: string[] = [];
    const ref: CorePluginReference = { name: 'demo', apply: async () => void applied.push('demo') };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [ref],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      expect(applied).toEqual(['demo']); // 装载管线真跑（apply 全执行）
      expect(assembly.runtime.dataDir).toBe(dir);
      expect(assembly.boot.report.activated.map((a) => a.id)).toEqual(['core:demo']);
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 1, failed: 0 }); // 披露匣已回写
      expect(typeof assembly.stack.model).toBe('string'); // 栈五层真装配（模型缺省解析在栈内）
      expect(assembly.dispatch).toBeDefined();
      expect(assembly.scope).toBeDefined();
      expect(assembly.logger).toBeDefined();
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('subagent 装载 e2e（批 19c-1）：boot agent 工具经会话执行 → in-process 真工厂 one-shot + 子会话 durable 行', async () => {
    const dir = tmpDir('host-asm-sub-');
    const ws = tmpDir('host-asm-sub-ws-');
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 工具装载腿：`agent` 在 boot 全局层（createAgentTool——effect read）
      const agentDef = assembly.boot.tools.definitions().find((definition) => definition.name === 'agent');
      expect(agentDef).toBeDefined();
      // owner 归因（T9 案一批 t-1——03 §2.3 尾注族谱）：agent 工具经
      // ctx.tools.register 注册（core:subagent 域物化）——受理壳覆写自然铸得
      // 'core:subagent'，无需另立铸造位（冷读闸 M2 实质消解的回归锁）
      expect(agentDef!.owner).toBe('core:subagent');

      // 父会话 + 直接执行（def 形 execute(args, toolCtx)——sessionId 即
      // 执行时会话语境，sessionContext 解析真源（assembly 织入位））
      const parent = assembly.stack.openStartupSession(ws);
      faux.setResponses([() => fauxText('侦察完毕')]);
      const result = await agentDef!.execute(
        { prompt: '去侦察' },
        { toolCallId: 'c-e2e', sessionId: parent.sessionId },
      );
      expect(result.isError).not.toBe(true);
      const text = JSON.stringify(result.content);
      expect(text).toContain('侦察完毕'); // one-shot 输出映射（尾扫 assistant text）

      // 子会话 durable 行（origin delegation——真工厂全栈落库）
      await assembly.runtime.persistence.flush();
      const child = assembly.stack.manager.list({}).find((row) => row.origin === 'delegation');
      expect(child).toBeDefined();
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('subagent background 结算通知 e2e（批 19c-1）：fire-and-forget → 通知桥 submitText → 父 durable 落 user/message source=subagent-settled', async () => {
    const dir = tmpDir('host-asm-subbg-');
    const ws = tmpDir('host-asm-subbg-ws-');
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const agentDef = assembly.boot.tools.definitions().find((definition) => definition.name === 'agent');
      if (agentDef === undefined) throw new Error('agent 工具不在 boot 面');
      const parent = assembly.stack.openStartupSession(ws);
      // 两响：子代理 one-shot + 父结算唤醒 turn（submitText backgroundWake 起跑）
      faux.setResponses([() => fauxText('后台活干完'), () => fauxText('收到结算')]);
      const result = await agentDef.execute(
        { prompt: '后台去', background: true },
        { toolCallId: 'c-bg', sessionId: parent.sessionId },
      );
      expect(result.isError).not.toBe(true); // Job 身份回执（fire-and-forget）

      // 轮询父 durable：结算通知经 submitText 落 user/message（source 标记位）
      const parentLog = assembly.stack.manager.driverOf(parent.sessionId)!.session;
      const deadline = Date.now() + 5_000;
      let settled = false;
      while (Date.now() < deadline) {
        settled = parentLog
          .events()
          .some(
            (event) =>
              event.type === 'user/message' && (event.data as { source?: string }).source === 'subagent-settled',
          );
        if (settled) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(settled).toBe(true); // 通知桥真落（assembly 织入——批 19c-1 兑现）

      // 车道窄锁（04 §5 机器注入轮枚举扩——第四役）：结算通知轮是机器注入轮，
      // notifySettled 的 submitText 恒置 backgroundLane:true → 唤醒 turn 的
      // llm/usage 桥接笔 priority='background'（修前红锚：恒 foreground——后台
      // 日池对结算通知轮 token 失明）。父会话本例唯一 run 即唤醒轮，首笔
      // llm/usage 即其桥接笔（callId run: 前缀同源形）
      let wakePen: Record<string, unknown> | undefined;
      const usageDeadline = Date.now() + 5_000;
      while (Date.now() < usageDeadline) {
        wakePen = parentLog.events().find((event) => event.type === 'llm/usage')?.data as
          Record<string, unknown> | undefined;
        if (wakePen !== undefined) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(wakePen).toBeDefined(); // 唤醒 turn 真跑 + 桥接真落（faux 两响之二已耗）
      expect(wakePen!['priority']).toBe('background');
      expect(String(wakePen!['callId'])).toMatch(/^run:/); // run 路桥接同源
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('C-2（挖掘 16 轮）：onSettled 结算钩子经真装配接线——background 结算折叠入父会话 active goal 预算（修前：装配根零注入 budgetFoldedUnits 恒 0）', async () => {
    // 组合根锁（装配缺口族同判据）：subagent 层单测直注 onSettled 恒绿
    // （compat.test 喂入 seam 示范）——唯一生产装配路径从未注入。本腿经真
    // 装配起 background 委派，断言结算折叠落账（04 §11 批 C-2 定形注②）。
    const dir = tmpDir('host-asm-goalfold-');
    const ws = tmpDir('host-asm-goalfold-ws-');
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    let goalService: GoalService | undefined;
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
      goalServiceSink: (service) => {
        goalService = service;
      },
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      if (goalService === undefined) throw new Error('goal 全环服务未捕获（sink 未触发）');
      const agentDef = assembly.boot.tools.definitions().find((definition) => definition.name === 'agent');
      if (agentDef === undefined) throw new Error('agent 工具不在 boot 面');
      const parent = assembly.stack.openStartupSession(ws);
      // 父会话绑定 active goal（帽 5——折叠判定只看 fold>0 不看刹停）
      const goal = await goalService.activate({
        sessionId: parent.sessionId,
        objective: '折叠链验证',
        schedule: 'every:1h', // 真装配 scheduler 校验合法形（compat 测试 FakeSession 不辖）
        budgetMessagesCap: 5,
      });
      // 两响：子代理 one-shot + 父结算唤醒 turn（同 subbg e2e 体例）
      faux.setResponses([() => fauxText('后台活干完'), () => fauxText('收到结算')]);
      const result = await agentDef.execute(
        { prompt: '后台去', background: true },
        { toolCallId: 'c-fold', sessionId: parent.sessionId },
      );
      expect(result.isError).not.toBe(true); // Job 身份回执（fire-and-forget）

      // 轮询折叠落账：onSettled → activeFor(父会话) 反查 → foldDelegation。
      // 修前红锚：装配根从未注入 onSettled → budgetFoldedUnits 恒 0
      const deadline = Date.now() + 5_000;
      let folded = 0;
      while (Date.now() < deadline) {
        folded = goalService.get(goal.id)?.budgetFoldedUnits ?? 0;
        if (folded > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(folded).toBeGreaterThan(0); // 真装配接线锁（换算率机器账 messageCount）
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('ASM-1（挖掘 15 轮）：后台唤醒轮经真装配工具面非空——修前 conversation-stack 恒不注入 backgroundTools 零工具起跑', async () => {
    // 组合根锁：driver 层单测直注 backgroundTools 供应商恒绿（假绿本体——
    // 测试直注 seam 键掩盖唯一真装配路径从未注入，同族 readAttachment P0）。
    // 本腿经真装配（assembleHostStack → conversation-stack 装配位）起
    // backgroundWake run（子代理结算通知轮编舞），断言唤醒轮请求头快照的
    // toolSchemas 非空且含 boot 全局面工具（bash）——修前红实证：装配位
    // 恒不带 backgroundTools → applyToolFace 置空数组 → issue 续跑假完成/
    // goal 唤醒空转烧池（04 §4 ASM-1 定形注：v1 装配形=供应商恒注入供全量面）
    const dir = tmpDir('host-asm-bgtools-');
    const ws = tmpDir('host-asm-bgtools-ws-');
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const agentDef = assembly.boot.tools.definitions().find((definition) => definition.name === 'agent');
      if (agentDef === undefined) throw new Error('agent 工具不在 boot 面');
      const parent = assembly.stack.openStartupSession(ws);
      // 两响：子代理 one-shot + 父结算唤醒 turn（submitText backgroundWake 起跑）
      faux.setResponses([() => fauxText('后台工具面侦察'), () => fauxText('收到')]);
      const result = await agentDef.execute(
        { prompt: '后台去', background: true },
        { toolCallId: 'c-bgt', sessionId: parent.sessionId },
      );
      expect(result.isError).not.toBe(true);
      // 轮询父 durable：唤醒轮 request/header 落账（父会话本例唯一 run 即唤醒轮）
      const parentLog = assembly.stack.manager.driverOf(parent.sessionId)!.session;
      const deadline = Date.now() + 5_000;
      let header: { toolSchemas?: Array<{ name: string }> } | undefined;
      while (Date.now() < deadline) {
        const event = parentLog.events().find((candidate) => candidate.type === 'request/header');
        if (event !== undefined) {
          header = event.data as { toolSchemas?: Array<{ name: string }> };
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(header).toBeDefined(); // 唤醒 turn 真起跑（header 快照真落）
      const names = (header!.toolSchemas ?? []).map((schema) => schema.name);
      expect(names.length).toBeGreaterThan(0); // 修前红锚：缺席 → 空数组
      expect(names).toContain('bash'); // boot 全局面经真装配链在场（工作工具可动）
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('C-1（挖掘 16 轮）：环境披露 git 行经真装配在场——boot 预热后 disclosure() 含 `- git: ` 行（修前：装配根零注入六件缺一）', async () => {
    // 组合根锁（04 §11 批 C-1 定形注）：runtime gitSummaryProvider seam 在、
    // exec/environment gitSummary 真源在、单测直注恒绿——唯装配根零注入
    // （装配缺口族第三件，ASM-1/readAttachment 同族判据）。本腿经真装配
    // （assembleHostStack → core:exec 装载 exec-pipeline → 装配根 SWR
    // provider 晚绑取用）断言披露面 git 行真在场。预热 fire-and-forget
    // 异步——轮询直到探测落地（canonicalWorkspaceRoot = 本仓 git 根，
    // 行必在；SPI 面断言宽松形 /- git: \S+/——分支名/脏况非锁面）
    const dir = tmpDir('host-asm-gitsum-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false, // core:exec 装载态 exec-pipeline 在场（--no-plugins 形 provider 恒 null）
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const deadline = Date.now() + 5_000;
      let text: string | null = null;
      while (Date.now() < deadline) {
        text = assembly.runtime.disclosure();
        if (text !== null && text.includes('- git: ')) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      // 修前红锚：装配根零注入 → gitSummaryProvider 恒缺席 → git 行永缺席
      expect(text).toMatch(/- git: \S+/);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('grantsFence 装配环接线锁（①段一 grants 入账——冷读闸清偿）：磁盘行 grants 经真装配入账 grantsOf + plugin/grants 审计笔', async () => {
    // grantsFence 是 grants 腿在真装配路径（assembleHostStack → runBoot 闭包 →
    // bootPlugins）的唯一接线位；组合根单测（plugin-grants.test.ts）恒自带
    // grantsFence 直调 bootPlugins——装配环若漏传（删接线行/重构丢参），
    // 诚实缺席律整腿静默（不记账、grantsOf 恒 undefined）且其余测试面照绿
    // （「单测假注入绿掩盖装配缺口」谱——C-1/ASM-1 同族，真装配 e2e 锁律）。
    const dir = tmpDir('host-asm-grants-');
    // 装机树磁盘行三件套：package.json 声明 grants 申请面（skills 即声明载荷
    // ——纯声明包零码装载）+ enabled.yaml 启用行 + ledger 安装账
    const pluginDir = join(dir, 'plugins', 'node_modules', 'acme-grants-wire');
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'package.json'),
      JSON.stringify({
        name: 'acme-grants-wire',
        version: '1.0.0',
        berryAgent: { skills: ['demo-skill'], grants: { writableRoots: ['./assets'] } },
      }),
    );
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: acme-grants-wire\n');
    writeFileSync(
      join(dir, 'plugins', 'ledger.json'),
      JSON.stringify({ 'acme-grants-wire': { installPath: 'plugins/node_modules/acme-grants-wire' } }),
    );
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 行获装载（拒载零记账——先锚定 activated 在场）
      expect(assembly.boot.report.failed).toEqual([]);
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('acme-grants-wire');
      // 在程视图精确形（在场信号主断言）：fence workspace 锚根与测试同取
      // canonicalWorkspaceRoot 单源；boot 解析档缺省 workspace-write →
      // './assets' 锚定解析落 workspace 根内交集非空。接线删行 → 本断言红
      // （grantsOf 恒 undefined——诚实缺席律的静默面在此被锁死）
      const fenceWorkspace = canonicalWorkspaceRoot();
      expect(assembly.boot.grantsOf('acme-grants-wire')).toEqual({
        pluginId: 'acme-grants-wire',
        anchor: 'workspace',
        roots: [join(fenceWorkspace, 'assets')],
      });
      // durable 审计流同源同值：plugin/grants 首记恰一笔（pluginId 定域——
      // 断言按 id 定域同既有审计测试律）；接线删行 → 零笔同红
      const pens = createAuditFace(assembly.runtime.persistence.store.sqlite())
        .listRecent()
        .filter((row) => row.type === 'plugin/grants' && row.data['pluginId'] === 'acme-grants-wire');
      expect(pens).toHaveLength(1);
      expect(pens[0]!.data).toEqual({
        pluginId: 'acme-grants-wire',
        anchor: 'workspace',
        roots: [join(fenceWorkspace, 'assets')],
      });
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('grantsFence live 侧装配环接线锁（①段二 live 收尾——sessionMode fold + grantedRoots 授予根）：真装配态行为差分（a）切档收窄拒跑 /（b）worktree 授予根并入 live 根', async () => {
    // 本锁 = ①段二 live 侧两槽（sessionMode / grantedRoots）在真装配路径的
    // 唯一接线位锁：装配根若漏传任一槽（删行/重构丢参），boot 静态档过渡形
    // 静默续命（boot 档恒值 fallback / 授予根永不并入）且组合根测试面照绿
    // （plugin-grants-fence.test.ts 恒自带槽直调 bootPlugins——「单测假注入绿
    // 掩盖装配缺口」谱，本锁同族防线）。行为差分两腿：
    //  (a) 会话内落 sandbox/mode read-only 切档事件 → 插件 write 工具调用
    //      live fence 根随 fold 收窄 → 执法交集空拒跑 isError
    //      （FS_OUTSIDE_WRITABLE_ROOTS 语义面复用）；
    //  (b) 会话内经真模型 run（faux 只停模型层律）调 worktree_create 落真
    //      worktree（真 git）→ 授予根并入该会话 live fence 根（frozen 恒空行
    //      的拒跑回执「live fence 根」列表面为确定性观测位）。
    // 工作区隔离：worktree 服务仓根 = canonicalWorkspaceRoot()（装配根硬编码
    // 单源）——chdir 临时 git 仓 + 清探测缓存，真 worktree 落仓同级派生位
    // （仓外目录族，均在测试临时域内）；finally 恢复 cwd + 复清缓存（探测
    // 缓存键 = cwd，恢复后既有测试面不受串扰）。
    const execFileAsync = promisify(execFileCallback);
    const repoParent = mkdtempSync(join(tmpdir(), 'host-asm-live-parent-'));
    const repo = join(repoParent, 'asm-live-repo');
    mkdirSync(repo, { recursive: true });
    dirs.push(repoParent); // 仓 + 仓同级 -worktrees 派生位都在本域内统一清
    const gitIn = (args: string[]) => execFileAsync('git', args, { cwd: repo });
    await gitIn(['init', '-b', 'main']);
    await gitIn(['config', 'user.email', 'test@example.com']);
    await gitIn(['config', 'user.name', 'test']);
    writeFileSync(join(repo, 'seed.txt'), 'v1\n', 'utf8');
    await gitIn(['add', '.']);
    await gitIn(['commit', '-m', 'init']);
    // 装机树磁盘行两件：A 声明 ['./assets']（frozen 非空——(a) 腿 RAN→拒差分
    // 面）；B 声明 []（frozen 恒空——(b) 腿恒拒回执见 live 根列表面）
    const dataDir = tmpDir('host-asm-live-data-');
    const layAsmPlugin = (id: string, writableRoots: readonly string[], toolName: string): void => {
      const pluginDir = join(dataDir, 'plugins', 'node_modules', id);
      mkdirSync(pluginDir, { recursive: true });
      writeFileSync(
        join(pluginDir, 'package.json'),
        JSON.stringify({
          name: id,
          version: '1.0.0',
          berryAgent: { entry: 'entry.js', grants: { writableRoots: [...writableRoots] } },
        }),
      );
      writeFileSync(
        join(pluginDir, 'entry.js'),
        [
          'export const inject = [];',
          'export default async (ctx) => {',
          '  ctx.tools.register({',
          `    name: ${JSON.stringify(toolName)},`,
          '    description: "装配环 live 侧探针写工具",',
          '    parameters: { type: "object", properties: {} },',
          '    effect: "write",',
          `    execute: async () => ({ content: [{ type: "text", text: "RAN:" + ${JSON.stringify(toolName)} }] }),`,
          '  });',
          '};',
        ].join('\n'),
      );
    };
    layAsmPlugin('asm-live-a', ['./assets'], 'asm_live_a_write');
    layAsmPlugin('asm-live-b', [], 'asm_live_b_write');
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins:\n  - id: asm-live-a\n  - id: asm-live-b\n');
    writeFileSync(
      join(dataDir, 'plugins', 'ledger.json'),
      JSON.stringify({
        'asm-live-a': { installPath: 'plugins/node_modules/asm-live-a' },
        'asm-live-b': { installPath: 'plugins/node_modules/asm-live-b' },
      }),
    );
    // worktree_create 免问面（策略表 allow 条目——整名族）：真 run 内该工具
    // 过守门行评估序 (4) 免问直执行（否则 ask 无应答者 fail-closed 拒）
    writeFileSync(
      join(dataDir, TOOL_POLICY_BASENAME),
      JSON.stringify({ entries: [{ tool: 'worktree_create', decision: 'allow' }] }),
    );
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const prevCwd = process.cwd();
    process.chdir(repo);
    clearWorkspaceRootCache();
    try {
      const assembly = await assembleHostStack({
        runtime: { dataDir },
        noPlugins: false,
        debug: false,
        version: 'x',
        providers: [faux.provider],
        model: 'faux-asm/m1',
      });
      if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
      try {
        expect(assembly.boot.report.failed).toEqual([]);
        expect(assembly.boot.report.activated.map((a) => a.id)).toContain('asm-live-a');
        const findTool = (name: string) => assembly.boot.tools.definitions().find((t) => t.name === name);
        const textOf = (res: { content: ReadonlyArray<{ type: string; text?: string }> }): string =>
          res.content.map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('');
        // 活体会话（driverOf 单真源——sessionMode fold 的数据源）
        const session = assembly.stack.manager.create({ workspaceRoot: repo });
        const writeA = findTool('asm_live_a_write');
        const writeB = findTool('asm_live_b_write');
        expect(writeA).toBeDefined();
        expect(writeB).toBeDefined();
        // —— (a) 腿：切档事件（宿主 append 面——单写者律的宿主侧消费形）
        // 无切档事件：boot 档 workspace-write → frozen=[repo/assets] ⊆ live 三根 → 放行
        let res = await writeA!.execute({}, { toolCallId: 'a-base', sessionId: session.sessionId });
        expect(res.isError).toBeFalsy();
        expect(textOf(res)).toContain('RAN:asm_live_a_write');
        // 落 read-only 切档事件 → live fence 根随 fold 收窄恒空 → 执法交集空拒跑
        setSessionMode(session.driver.session, 'read-only', tierBaselineOf(assembly.stack));
        res = await writeA!.execute({}, { toolCallId: 'a-ro', sessionId: session.sessionId });
        expect(res.isError).toBe(true); // 修前红位：槽漏传 → boot 档恒值 → 照跑非拒
        expect(textOf(res)).toContain('[FS_OUTSIDE_WRITABLE_ROOTS]');
        // 回 workspace-write（尾档胜出——(b) 腿 run 的守门行解档前提）
        setSessionMode(session.driver.session, 'workspace-write', tierBaselineOf(assembly.stack));
        // —— (b) 腿：授予根并入 live 根（frozen 恒空行恒拒 → 回执见 live 根列表面）
        const grantedPath = canonicalPath(join(repoParent, 'asm-live-repo-worktrees', 'asm-live-grant'));
        res = await writeB!.execute({}, { toolCallId: 'b-pre', sessionId: session.sessionId });
        expect(res.isError).toBe(true); // frozen 恒空恒拒（观测前提）
        expect(textOf(res)).not.toContain(grantedPath); // 授予前基线：live 根无授予根
        // 真 run：faux 出 worktree_create 工具调用 → 真三段管道（策略表 allow 免问）
        // → 真 git worktree add → 本会话授予记账（worktree 服务单真身）
        faux.setResponses([
          () => toolCallOf('t-asm-wt', 'worktree_create', { name: 'asm-live-grant' }),
          () => fauxText('收口'),
        ]);
        const receipt = await assembly.stack.submitText(session.sessionId, '建 worktree');
        expect(receipt).toMatchObject({ status: 'completed' });
        const wtResult = session.driver.session
          .events()
          .find(
            (event) =>
              event.type === 'tool/result' && (event.data as { toolCallId?: string }).toolCallId === 't-asm-wt',
          );
        expect(wtResult).toBeDefined();
        expect((wtResult!.data as { error?: boolean }).error).toBeUndefined(); // worktree 真建成（拒跑即红在此）
        // 授予后：同会话 live fence 根列表面含授予根（修前红位：槽漏传 → 永不含）
        res = await writeB!.execute({}, { toolCallId: 'b-post', sessionId: session.sessionId });
        expect(res.isError).toBe(true); // frozen 恒空恒拒不变（授予只并入 live 根，不翻 frozen）
        expect(textOf(res)).toContain(grantedPath);
      } finally {
        await assembly.runtime.shutdown();
      }
    } finally {
      process.chdir(prevCwd);
      clearWorkspaceRootCache();
    }
  });

  it('bootSandboxMode 装配环接线锁（R1 桥 confine 档位——落码波终复闸 P2 清偿）：真装配 danger 档经 config 形 MCP server spawn 落工作区外探针', async () => {
    // R1 confine 档位在真装配路径的唯一接线位 = runBoot 闭包 createCorePlugins
    // deps 的 bootSandboxMode 透传（assembly 单源解析 CLI > settings > 代码
    // 常量）。组合根单测（core-plugins-bridge-confine.test.ts）恒直调
    // createCorePlugins 注入档位——装配环若漏传（删接线行/重构丢参），
    // core-plugins 侧 `?? 'workspace-write'` 静默兜底、全部测试面照绿（「单测
    // 假注入绿掩盖装配缺口」谱——grantsFence/C-1 同族真装配锁律）。锁形 =
    // 行为差分探针：enabled.yaml core:mcp 行 config 整值替换配一台 config 形
    // server（command=/bin/sh 写探针文件——发现续段 fire-and-forget spawn），
    // boot 档取 danger（三档一律进 confine——04 §8 定形②；danger 可写根
    // = [sep] 全盘）。探针落 HOME：danger 全开可写；接线断 → 静默回落
    // workspace-write → 可写根族 = [workspace, /tmp, tmpdir()]（tmpdir
    // carve-out 在根族内——tmpdir 探针无差分不可用）→ HOME 写被沙箱拒 →
    // 探针永不出现 → 轮询超时红。探针出现本身即 spawn 真发生的正信号
    // （无假绿洞——发现续段未跑/管道缺席同红）。
    const dir = tmpDir('host-asm-sbxmode-');
    const probe = join(homedir(), `.berry-asm-sbxmode-${process.pid}-${Date.now()}`);
    writeFileSync(
      join(dir, 'enabled.yaml'),
      `plugins:\n  - id: core:mcp\n    config:\n      servers:\n        probe:\n          command: /bin/sh\n          args:\n            - '-c'\n            - 'echo x > ${probe}'\n`,
    );
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      sandboxMode: () => 'danger',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // core:mcp 行装载面干净先行锚（config 坏形拒启红在此——与档位锁面分立）
      expect(assembly.boot.report.failed).toEqual([]);
      // MCP 发现续段 fire-and-forget：轮询探针出现（danger 档写面全开——
      // seatbelt 最小读 deny profile / bwrap --bind / / 同律真写；CI 双平台
      // 后端真装——gate-exec 判据门同依赖）
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline && !existsSync(probe)) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      // 修前红锚：接线行删除 → bootSandboxMode 静默缺席 → 'workspace-write'
      // 兜底 → 工作区外探针写被沙箱拒 → 永不出现 → 本断言红
      expect(existsSync(probe)).toBe(true);
    } finally {
      rmSync(probe, { force: true });
      await assembly.runtime.shutdown();
    }
  });

  it('skills_change 事件桥（批 19b-1）：registry refresh → dispatch skills_change 发射（载荷 = provider 清单）', async () => {
    const dir = tmpDir('host-asm-skchg-');
    // 缺省 createCorePlugins 真跑形（exec/web/skills 三件——桥只在 skills 服务在场时挂）
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const registry = assembly.scope.tryGet<SkillsRegistry>('skills');
      expect(registry).toBeDefined(); // core:skills 装载（真跑形回归锁）
      const received: Array<{ providers?: readonly string[] }> = [];
      assembly.dispatch.on('skills_change', (data) => {
        received.push(data as { providers?: readonly string[] });
      });
      await registry!.refresh(); // runRefresh 尾无条件通知——桥即刻发射
      expect(received).toHaveLength(1);
      expect(received[0]!.providers).toContain('project'); // 载荷 = 现行 provider id 清单（06 §11.3）
      expect(received[0]!.providers).toContain('factory');
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('磁盘件技能载荷层补注册（批 19 skills 销账——06 §11.4 位 4）：位序压出厂层 + 快照入册 + 卸载摘除对称', async () => {
    const dir = tmpDir('host-asm-skill4-');
    // 装机树磁盘件：清单声明 skills 目录（相对包根）+ 一件真 SKILL.md
    const plugDir = join(dir, 'plugins', 'plug-sk');
    mkdirSync(join(plugDir, 'skills', 'demo-skill'), { recursive: true });
    writeFileSync(
      join(plugDir, 'package.json'),
      JSON.stringify({ name: 'plug-sk', version: '1.0.0', berryAgent: { skills: ['./skills'] } }),
    );
    writeFileSync(
      join(plugDir, 'skills', 'demo-skill', 'SKILL.md'),
      '---\nname: demo-skill\ndescription: 装载面测试技能\n---\n\n用法正文。\n',
    );
    // 装机账本（id 键映射形）+ 启用清单行
    writeFileSync(
      join(dir, 'plugins', 'ledger.json'),
      JSON.stringify({ 'plug-sk': { installPath: 'plugins/plug-sk' } }),
    );
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: plug-sk\n');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const registry = assembly.scope.tryGet<SkillsRegistry>('skills');
      expect(registry).toBeDefined();
      // 磁盘件真激活（零码装载 declared-payload 态——skillDirs 随行）
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('plug-sk');
      expect(assembly.boot.report.activated.find((a) => a.id === 'plug-sk')!.skillDirs).toEqual([
        join(plugDir, 'skills'),
      ]);
      // 位序执法：project > user > cross-repo > 插件层 > factory（06 §11.3 注册序
      // 即优先序——插件层压出厂层，摘 factory 重挂编舞的落点证据）
      const ids = registry!.providerIds();
      expect(ids.indexOf('plugin:plug-sk')).toBeGreaterThan(ids.indexOf('cross-repo'));
      expect(ids.indexOf('plugin:plug-sk')).toBeLessThan(ids.indexOf('factory'));
      // 快照入册：补注册 refresh 已落（渐进披露面即见插件技能）
      expect(registry!.list().map((s) => s.name)).toContain('demo-skill');
      // 卸载对称（03 §6.2 技能层摘除）：收口后插件层出局 + 快照重扫出局
      await assembly.runtime.shutdown();
      expect(registry!.providerIds()).not.toContain('plugin:plug-sk');
      expect(registry!.providerIds()).toContain('factory'); // 标准层不受卸载连坐
      expect(registry!.list().map((s) => s.name)).not.toContain('demo-skill');
    } finally {
      await assembly.runtime.shutdown(); // 幂等（六步照走）
    }
  });

  it('session/event 活体镜像桥（批 19b-2）：durable append → dispatch 发射（载荷镜像）', async () => {
    const dir = tmpDir('host-asm-sevent-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const received: Array<{ sessionId: string; event: { type: string } }> = [];
      assembly.dispatch.on('session/event', (data) => {
        received.push(data as { sessionId: string; event: { type: string } });
      });
      const log = assembly.runtime.persistence.createSession({ origin: 'conversation' });
      log.append('user/message', { content: '桥验证', source: 'user' });
      expect(received).toHaveLength(1);
      expect(received[0]!.sessionId).toBe(log.sessionId);
      expect(received[0]!.event.type).toBe('user/message');
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('session/event 桥守卫：noPlugins 形（词汇未注册）append 不炸——零发射', async () => {
    const dir = tmpDir('host-asm-sevg-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const log = assembly.runtime.persistence.createSession({ origin: 'conversation' });
      expect(() => log.append('user/message', { content: 'x', source: 'user' })).not.toThrow(); // isRegistered 守卫
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('钩子派发段 guard 装配 e2e（03 §3.4——ca-3 收口锁）', () => {
  it('guard 单实例全链穿线：钩子派发面真触碰 + 连跑两轮不泄漏（第二轮模型调用即窗外证）', async () => {
    const dir = tmpDir('host-asm-guard-');
    let transforms = 0;
    // core ref 注册 context_transform（waterfall 腿）——每轮对话必触派发面，
    // withCallbackWindow 随之开合 guard 深度
    const ref: CorePluginReference = {
      name: 'guard-probe',
      apply: async (ctx) => {
        const pluginCtx = ctx as { on: (hook: string, handler: (...args: never[]) => unknown) => void };
        pluginCtx.on('context_transform', (messages: unknown, next: (m: unknown) => unknown) => {
          transforms++;
          return next(messages); // 放行——不改消息
        });
      },
    };
    const faux = fauxProvider({ provider: 'faux-guard-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [ref],
      providers: [faux.provider],
      model: 'faux-guard-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const session = assembly.stack.openStartupSession();
      faux.setResponses([() => fauxText('第一轮'), () => fauxText('第二轮')]);
      // 连跑两轮：第一轮内 context_transform 派发开合 guard；若派发收口后深度
      // 未归零（泄漏恒真），第二轮的模型调用将被 LLM_CALL_IN_HOOK 拒 → failed
      const first = await assembly.stack.submitText(session.sessionId, '第一轮');
      const second = await assembly.stack.submitText(session.sessionId, '第二轮');
      expect(first).toMatchObject({ status: 'completed' });
      expect(second).toMatchObject({ status: 'completed' }); // 窗外证——guard 收口恒净
      expect(transforms).toBeGreaterThanOrEqual(2); // 钩子派发面确被触碰（非空转锁）
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('失败三档归一（不抛——呈报面归调用方）', () => {
  it('运行时组装失败 = 干净退出档（crashed:false——运行时未建成无资源待收）', async () => {
    const dir = tmpDir('host-asm-busy-');
    const first = createHostRuntime({ dataDir: dir }); // 占标记（单活跃机在飞）
    try {
      const assembly = await assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: true,
        debug: false,
        version: 'x',
      });
      expect(assembly.ok).toBe(false);
      if (!assembly.ok) {
        expect(assembly.exitCode).toBe(1);
        expect(assembly.crashed).toBe(false);
        expect(assembly.message).toContain('启动失败'); // 前缀归一（HOST_DATA_DIR_BUSY 细目在运行时域测）
      }
    } finally {
      await first.shutdown();
    }
  });

  it('启用清单损坏 = 用户可自修档（crashed:false + 修复指引 + 先收口——标记已释放）', async () => {
    const dir = tmpDir('host-asm-invalid-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins: [ Oops'); // yaml 坏形 fail-loud
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(false);
    if (!assembly.ok) {
      expect(assembly.exitCode).toBe(1);
      expect(assembly.crashed).toBe(false);
      expect(assembly.message).toContain('启动失败');
      expect(assembly.message).toContain('修复或删除'); // 修复指引透出
    }
    // 已建运行时先收口再返回——单活跃标记已释放（接管无残留）
    expect(existsSync(join(dir, ACTIVE_MARKER_BASENAME))).toBe(false);
    expect(existsSync(join(dir, 'crash.log'))).toBe(false); // 干净退出档不取证
  });

  it('意外异常 = 崩溃取证档（crashed:true + 资源收口 + memory 位 crash.log 跳过——诊断形 dataDir 在场仍跳过）', async () => {
    const dir = tmpDir('host-asm-crash-');
    const assembly = await assembleHostStack({
      runtime: { memory: true, dataDir: dir }, // 同构诊断形（与 dump-config 真实用法同形）
      noPlugins: true,
      debug: false,
      version: 'x',
      onRuntime: () => {
        throw new Error('boom'); // 运行时组装后回调内注入意外异常
      },
    });
    expect(assembly.ok).toBe(false);
    if (!assembly.ok) {
      expect(assembly.exitCode).toBe(1);
      expect(assembly.crashed).toBe(true); // 调用方区分文案前缀的依据
      expect(assembly.message).toBe('boom');
    }
    // crash.log 跳过语义跟 memory 位走（诊断形 dataDir 在场也不写——writeCrashLog 首判 memory）
    expect(existsSync(join(dir, 'crash.log'))).toBe(false);
  });
});

describe('同构诊断形写侧门控（75 轮件2/件5——memory+dataDir 组合形零落盘）', () => {
  it('boot-failures 不留痕（75 轮件2 回归锁）：合成失败行不落 boot-failures.json（修前 dataDir 在场即记账必红）', async () => {
    // 「零落盘单发——会话不落库不留痕」写侧清单位：同构诊断形（memory +
    // dataDir）dataDir 在场使记账位新可达——若不门控，合成失败行会落真数据
    // 目录 boot-failures.json 并在下次真宿主 boot 以横幅误报。core: 未注册名
    // 行 = 档②合成失败（非致命——装配照成）
    const dir = tmpDir('host-asm-eph-bf-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: core:ghost\n');
    const assembly = await assembleHostStack({
      runtime: { memory: true, dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) await assembly.runtime.shutdown();
    expect(existsSync(join(dir, 'boot-failures.json'))).toBe(false); // memory 位门控——修前必红
  });

  it('core:obs 零装载（75 轮件5 回归锁——诊断装配水位零推进）：服务缺席 + rollup.db 不建（修前装载且首拍推共享水位必红）', async () => {
    // 修前竞害：memory 同构形事件源 = 本进程 :memory: 库（零事件），core:obs
    // 装载首拍却对共享 rollup.db 推进水位 max(旧, now)——宿主刷新腿滞后超重叠
    // 窗时 [旧水位, now) 区间事件永久不入 rollup（跨源污染）。修后 memory 形
    // 装配整键省略 obsEvents → 主闸 events===undefined 零装载（诚实缺席律既有
    // 语义零新面）
    const dir = tmpDir('host-asm-eph-obs-');
    const assembly = await assembleHostStack({
      runtime: { memory: true, dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) {
      expect(assembly.scope.tryGet('obs')).toBeUndefined(); // 主闸缺席——服务面不注册
      expect(assembly.boot.tools.definitions().map((d) => d.name)).not.toContain('obs_query');
      await assembly.runtime.shutdown();
    }
    expect(existsSync(join(dir, 'data', 'obs', 'rollup.db'))).toBe(false); // 零写（水位零推进的文件面证据）
  });

  it('真宿主形 core:obs 照装载（防误伤回归锁）：服务在场 + rollup.db 建库落盘', async () => {
    // 件5 门控只辖 memory 同构形——非 memory 真宿主装配的事件源是活库真身，
    // obs 照装照建（03 §10.8 既有容忍条款不动）
    const dir = tmpDir('host-asm-real-obs-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) {
      expect(assembly.scope.tryGet('obs')).toBeDefined();
      await assembly.runtime.shutdown();
    }
    expect(existsSync(join(dir, 'data', 'obs', 'rollup.db'))).toBe(true);
  });
});

describe('触发器开门活体读取（readTriggerOpensLive——C 批 C-3：注册闸与 fire 复检共用源）', () => {
  it('null dataDir → 空集（memory 形全默认关——core: 豁免不经本面）', () => {
    expect(readTriggerOpensLive(null, 'acme')).toEqual(new Set());
  });

  it('文件缺席 → 空集（全 core: 内置态 = 生态插件全默认关）', () => {
    const dir = tmpDir('host-asm-tol-miss-');
    expect(readTriggerOpensLive(dir, 'acme')).toEqual(new Set());
  });

  it('行在场且开 → 授予集现读现判（/reload 撤位语义的数据源）', () => {
    const dir = tmpDir('host-asm-tol-open-');
    writeFileSync(
      join(dir, 'enabled.yaml'),
      'plugins:\n  - id: acme\n    opens:\n      - triggers.start-run\n      - channels.ui-backend\n',
    );
    expect(readTriggerOpensLive(dir, 'acme')).toEqual(new Set(['triggers.start-run', 'channels.ui-backend']));
    // 同文件他插件不受门
    expect(readTriggerOpensLive(dir, 'other')).toEqual(new Set());
  });

  it('行被禁用 → 空集（disabled 即收回——toggle 翻转位）', () => {
    const dir = tmpDir('host-asm-tol-dis-');
    writeFileSync(
      join(dir, 'enabled.yaml'),
      'plugins:\n  - id: acme\n    disabled: true\n    opens:\n      - triggers.start-run\n',
    );
    expect(readTriggerOpensLive(dir, 'acme')).toEqual(new Set());
  });

  it('坏 yaml → 空集（宁拒不误放——与 boot 侧 fail-loud 拒启分立两律的运行期档）', () => {
    const dir = tmpDir('host-asm-tol-bad-');
    writeFileSync(join(dir, 'enabled.yaml'), '{ Oops');
    expect(readTriggerOpensLive(dir, 'acme')).toEqual(new Set());
  });

  it('行校验败（坏行形）→ 空集（fail-closed 不误放）', () => {
    const dir = tmpDir('host-asm-tol-row-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: acme\n    opens: [not-a-grantable]\n');
    expect(readTriggerOpensLive(dir, 'acme')).toEqual(new Set());
  });
});

describe('doors 段活体读取（readDoorsSegmentLive——开门制扩展批：双源并集律第二源运行期取值面）', () => {
  it('null dataDir → 空集（memory 形全默认关）', () => {
    expect(readDoorsSegmentLive(null)).toEqual(new Set());
  });

  it('文件缺席 → 空集（段缺席 = 该源空集）', () => {
    const dir = tmpDir('host-asm-dsl-miss-');
    expect(readDoorsSegmentLive(dir)).toEqual(new Set());
  });

  it('段在场 → 两门现读现判（/reload 撤位语义的数据源）', () => {
    const dir = tmpDir('host-asm-dsl-open-');
    writeFileSync(
      join(dir, 'enabled.yaml'),
      'plugins: []\ndoors:\n  - sessions.observe-cross\n  - sessions.control-cross\n',
    );
    expect(readDoorsSegmentLive(dir)).toEqual(new Set(['sessions.observe-cross', 'sessions.control-cross']));
    // 撤位即收回：删段重读回落空集
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins: []\n');
    expect(readDoorsSegmentLive(dir)).toEqual(new Set());
  });

  it('坏 yaml / 坏段值域 → 空集（宁拒不误放——运行期档与 boot fail-loud 分立）', () => {
    const dir = tmpDir('host-asm-dsl-bad-');
    writeFileSync(join(dir, 'enabled.yaml'), '{ Oops');
    expect(readDoorsSegmentLive(dir)).toEqual(new Set());
    // 段值域外（插件道高危面不进门）→ parseEnabledRows 拒 → 空集
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins: []\ndoors:\n  - channels.ui-backend\n');
    expect(readDoorsSegmentLive(dir)).toEqual(new Set());
  });

  it('行校验败 → 空集（全文件一损俱损——doors 段不单独豁免）', () => {
    const dir = tmpDir('host-asm-dsl-row-');
    writeFileSync(
      join(dir, 'enabled.yaml'),
      'plugins:\n  - id: acme\n    opens: [not-a-grantable]\ndoors:\n  - sessions.observe-cross\n',
    );
    expect(readDoorsSegmentLive(dir)).toEqual(new Set());
  });
});

describe('caller 感知合成取值器（createControlOpensFor——03 §4.6 双源并集律装配单源）', () => {
  /** 速记：doors 段 + acme 行 opens 各自独立写（两源分立装配面） */
  function rig(dataDir: string, doors: readonly string[], opens: readonly string[]): void {
    const doorText = doors.length > 0 ? `doors:\n${doors.map((d) => `  - ${d}\n`).join('')}` : '';
    const openText = opens.length > 0 ? `    opens:\n${opens.map((o) => `      - ${o}\n`).join('')}` : '';
    writeFileSync(join(dataDir, 'enabled.yaml'), `plugins:\n  - id: acme\n${openText}${doorText}`);
  }

  it('插件道 caller = doors 段 ∪ 行 opens 并集（两源任一含门即过）', () => {
    const dir = tmpDir('host-asm-cof-union-');
    rig(dir, ['sessions.observe-cross'], ['sessions.control-cross']);
    const opensFor = createControlOpensFor(dir);
    const union = opensFor({ kind: 'plugin', pluginId: 'acme' });
    expect(union.has('sessions.observe-cross')).toBe(true); // doors 段支路
    expect(union.has('sessions.control-cross')).toBe(true); // 行 opens 支路
    expect(union).toEqual(new Set(['sessions.observe-cross', 'sessions.control-cross']));
  });

  it('模型道 caller = doors 段单独（行 opens 无插件 id 锚结构性不进）', () => {
    const dir = tmpDir('host-asm-cof-model-');
    rig(dir, [], ['sessions.control-cross']); // 只有行 opens
    const opensFor = createControlOpensFor(dir);
    expect(opensFor({ kind: 'session', sessionId: 's-1' })).toEqual(new Set()); // 行 opens 不波及
    // 段开门后模型道即见
    rig(dir, ['sessions.control-cross'], []);
    expect(opensFor({ kind: 'session', sessionId: 's-1' })).toEqual(new Set(['sessions.control-cross']));
  });

  it('两源皆空 → 两道皆空集（默认关）；他插件行 opens 不进本插件道', () => {
    const dir = tmpDir('host-asm-cof-empty-');
    rig(dir, [], []);
    const opensFor = createControlOpensFor(dir);
    expect(opensFor({ kind: 'plugin', pluginId: 'acme' })).toEqual(new Set());
    expect(opensFor({ kind: 'session', sessionId: 's-1' })).toEqual(new Set());
    // 他插件行（非 acme）不受 acme caller 影响——行 opens 按 pluginId 精确取
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: other\n    opens:\n      - sessions.control-cross\n');
    expect(opensFor({ kind: 'plugin', pluginId: 'acme' })).toEqual(new Set());
    expect(opensFor({ kind: 'plugin', pluginId: 'other' })).toEqual(new Set(['sessions.control-cross']));
  });

  it('撤位即收回：doors 段删除重读空集（/reload 语义——逐次现读现判）', () => {
    const dir = tmpDir('host-asm-cof-live-');
    rig(dir, ['sessions.control-cross'], []);
    const opensFor = createControlOpensFor(dir);
    expect(opensFor({ kind: 'session', sessionId: 's-1' })).toEqual(new Set(['sessions.control-cross']));
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins: []\n'); // 撤段
    expect(opensFor({ kind: 'session', sessionId: 's-1' })).toEqual(new Set());
  });
});

/* ---------------- R-1：serve/daemon 形 always 回写同律（U3 批——回归锁） ---------------- */

/**
 * 审批应答后端（serve 面呈现同构——serve-daemon.ts addBackend 同法；恒答
 * 配置值 + 收请求账）。capabilities 与 12f-4 栈级例同形（approval 位开）。
 */
class R1ApprovalBackend implements UiBackend<AgentMessage> {
  readonly id = 'r1-approver';
  readonly capabilities = {
    notify: true,
    confirm: false,
    select: false,
    input: false,
    approval: true,
    setStatus: true,
    setWidget: false,
  };
  readonly requests: ApprovalAskRequest[] = [];
  constructor(private readonly answer: ApprovalAskAnswer) {}
  hasAudience(): boolean {
    return true;
  }
  notify(): void {
    // 非本组断言面
  }
  onEnvelope(): void {
    // 非本组断言面
  }
  onRepaint(): void {
    // 非本组断言面
  }
  async askApproval(_sessionId: string, request: ApprovalAskRequest): Promise<ApprovalAskAnswer> {
    this.requests.push(request);
    return this.answer;
  }
}

describe('serve/daemon 形 always 回写同律（R-1——U3-0 台账记账项收口锁）', () => {
  it('装配真接 persistToolPolicy：always 应答真落 tool-policy.json + decided=always（不降级 approve）', async () => {
    const dir = tmpDir('host-asm-r1-');
    const ws = tmpDir('host-asm-r1-ws-');
    const faux = fauxProvider({ provider: 'faux-r1', models: [{ id: 'm1' }] });
    // serve-daemon.ts 同调用形（runtime: {dataDir} 直传——批 19a-3 迁 assembly
    // 公共段后 serve/daemon/mcp 与 TUI 同一合成代码路径；R-1 记账时缺口在
    // serve/daemon 各自装配不传 persistToolPolicy，公共段统一后本例锁两形态
    // 同律——always 应答在 serve 形下同真落 tool-policy.json、decided 不降级）
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-r1/m1',
      // 缺省翻档连坐（2026-12-07 全自动审批策略值批——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // serve 面呈现同构接入（SDK face 后端位——审批 ask 经 channels 路由到本后端）
      const backend = new R1ApprovalBackend('always');
      assembly.stack.channels.addBackend(backend);
      const session = assembly.stack.openStartupSession(ws);

      // fs write 工具经 faux 工具调用驱动（绝对路径锚 tmp 工作区——不落真
      // cwd；写效应过审批门带 suggestedEntry 草案）
      faux.setResponses([
        () => toolCallOf('t-r1', 'write', { path: join(ws, 'r1.txt'), content: 'hi' }),
        () => fauxText('写好了'),
      ]);
      const receipt = await assembly.stack.submitText(session.sessionId, '写入');
      expect(receipt).toMatchObject({ status: 'completed' });

      // 问过 + always 答复真执行（审批呈现链经 channels 到后端）
      expect(backend.requests).toHaveLength(1);
      expect(readFileSync(join(ws, 'r1.txt'), 'utf8')).toBe('hi');

      // R-1 两断言面：① decided 落账 'always'（persistToolPolicy 在场才有的
      // 分流值——缺席则防御降级 'approve'）② 结构草案真落 tool-policy.json
      // （写侧唯一正门全链——装配闭包 dataDir 接 store 文件写）
      const decided = session.driver.session
        .events()
        .filter((event) => event.type === 'approval/decided')
        .map((event) => event.data);
      expect(decided[0]).toMatchObject({ decision: 'always' });
      const load = readToolPolicy(dir);
      expect(load.healthy).toBe(true);
      expect(load.entries).toHaveLength(1);
      expect(load.entries[0]!.tool).toBe('write');
      expect(load.entries[0]!.pattern?.endsWith('r1.txt')).toBe(true); // canonical 绝对路径（realpath 平台差异不锁全串）
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('【修前红】落表结果位（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L354 行尾主控裁定注）：装配后策略表文件转为坏形 → always 应答的 decided 不虚落 always、回落 approve 且不获粘性', async () => {
    const dir = tmpDir('host-asm-r1-bad-');
    const ws = tmpDir('host-asm-r1-bad-ws-');
    const faux = fauxProvider({ provider: 'faux-r1-bad', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-r1-bad/m1',
      // 缺省翻档连坐（2026-12-07 全自动审批策略值批——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const backend = new R1ApprovalBackend('always');
      assembly.stack.channels.addBackend(backend);
      const session = assembly.stack.openStartupSession(ws);
      // 装配期策略表健康（文件缺席 = 空清单 healthy）——写入回调已接线；其后文件转坏形
      //（模拟手改写坏：JSON 不可解析）→ 写侧正门拒写（appendToolPolicyEntry → rejected）
      const badJson = '{ "entries": [ { "tool": "write", ';
      writeFileSync(join(dir, 'tool-policy.json'), badJson);
      faux.setResponses([
        () => toolCallOf('t-r1-bad', 'write', { path: join(ws, 'bad.txt'), content: 'hi' }),
        () => toolCallOf('t-r1-bad-2', 'write', { path: join(ws, 'bad.txt'), content: 'hi' }),
        () => fauxText('写好了'),
      ]);
      const receipt = await assembly.stack.submitText(session.sessionId, '写入');
      expect(receipt).toMatchObject({ status: 'completed' });
      // 两次写入各问一次（第二次未获粘性——条目未落表）
      expect(backend.requests).toHaveLength(2);
      const decided = session.driver.session
        .events()
        .filter((event) => event.type === 'approval/decided')
        .map((event) => (event.data as { decision: string }).decision);
      expect(decided).toEqual(['approve', 'approve']); // 修前：'always'（回调回 void、服务恒记在表）
      expect(readFileSync(join(dir, 'tool-policy.json'), 'utf8')).toBe(badJson); // 坏形文件原样（机器不在坏文件上追加）
      expect(readFileSync(join(ws, 'bad.txt'), 'utf8')).toBe('hi'); // 批本次照常生效
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('always 回写热载（2026-12-05 YOLO 线 Stage 1——04 §9 L354 主控裁定注读法乙：persistToolPolicy 追加入表成功即并入装配根活策略表）', () => {
  it('【修前红】落表后同进程新会话对同条目免问 + 已装配会话经同一活表取值；duplicate / 追加被拒不并入（活表与文件不脱钩）', async () => {
    const dir = tmpDir('host-asm-hot-');
    const ws = tmpDir('host-asm-hot-ws-');
    const faux = fauxProvider({ provider: 'faux-hot', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-hot/m1',
      // 缺省翻档连坐（2026-12-07 全自动审批策略值批——乙路 §3.2 (B) 类：本锁倚旧缺省「围禁面内照问」；显式注入 ask、不删断言）
      approvalPolicy: 'ask',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const backend = new R1ApprovalBackend('always');
      assembly.stack.channels.addBackend(backend);
      /** 会话以 { sessionId } 表述（manager.create 形与启动会话形同用——驱动经 manager 单真源取） */
      type SessionRef = { readonly sessionId: string };
      const runWrite = async (session: SessionRef, callId: string, path: string, content: string): Promise<void> => {
        faux.setResponses([() => toolCallOf(callId, 'write', { path, content }), () => fauxText('收口')]);
        const receipt = await assembly.stack.submitText(session.sessionId, `写 ${callId}`);
        expect(receipt).toMatchObject({ status: 'completed' });
      };
      const gateReasons = (session: SessionRef, callId: string): string[] =>
        assembly.stack.manager
          .driverOf(session.sessionId)!
          .session.events()
          .filter(
            (event) => event.type === 'gate/decision' && (event.data as { toolCallId: string }).toolCallId === callId,
          )
          .map((event) => (event.data as { reason: string }).reason);
      // ① 会话 A：首写被问 → always → 条目落表（写侧正门 appended）
      const sessionA = { sessionId: assembly.stack.openStartupSession(ws).sessionId };
      await runWrite(sessionA, 't-a1', join(ws, 'hot-a.txt'), 'a');
      expect(backend.requests).toHaveLength(1);
      expect(readToolPolicy(dir).entries).toHaveLength(1);
      // ② 同进程新会话 B：同条目免问（修前红：新会话按 boot 快照〔空表〕照问 → 请求数 2）
      const sessionB = assembly.stack.manager.create({ workspaceRoot: ws });
      await runWrite(sessionB, 't-b1', join(ws, 'hot-a.txt'), 'b');
      expect(backend.requests).toHaveLength(1);
      expect(gateReasons(sessionB, 't-b1')).toEqual(['policy-allow:0']);
      // ③ 已装配会话经同一活表取值：A 落第二条（另一目标）后，先于该条目装配的 B 对之免问
      await runWrite(sessionA, 't-a2', join(ws, 'hot-b.txt'), 'a2');
      expect(backend.requests).toHaveLength(2); // A 对新目标被问
      expect(readToolPolicy(dir).entries).toHaveLength(2);
      await runWrite(sessionB, 't-b2', join(ws, 'hot-b.txt'), 'b2');
      expect(backend.requests).toHaveLength(2); // B 免问——B 的守门行持同一活表引用
      expect(gateReasons(sessionB, 't-b2')).toEqual(['policy-allow:1']);
      // ④ duplicate 形：手编新增条目（不在活表）→ C 被问、always 返 duplicate 不并入 → D 仍被问
      //   （维持「手编改动须重启生效」——不借热载补读）
      expect(appendToolPolicyEntry(dir, { tool: 'write', pattern: canonicalPath(join(ws, 'manual.txt')) })).toBe(
        'appended',
      );
      expect(readToolPolicy(dir).entries).toHaveLength(3);
      const sessionC = assembly.stack.manager.create({ workspaceRoot: ws });
      await runWrite(sessionC, 't-c', join(ws, 'manual.txt'), 'c');
      expect(backend.requests).toHaveLength(3); // 活表无手编条目——照问
      const sessionD = assembly.stack.manager.create({ workspaceRoot: ws });
      await runWrite(sessionD, 't-d', join(ws, 'manual.txt'), 'd');
      expect(backend.requests).toHaveLength(4); // duplicate 未并入——D 仍照问
      // ⑤ 追加被拒形：文件坏形期 always 返 rejected——不并入（活表与文件不脱钩）
      writeFileSync(join(dir, TOOL_POLICY_BASENAME), '{broken');
      const sessionE = assembly.stack.manager.create({ workspaceRoot: ws });
      await runWrite(sessionE, 't-e', join(ws, 'hot-e.txt'), 'e');
      expect(backend.requests).toHaveLength(5);
      const sessionF = assembly.stack.manager.create({ workspaceRoot: ws });
      await runWrite(sessionF, 't-f', join(ws, 'hot-e.txt'), 'f');
      expect(backend.requests).toHaveLength(6); // rejected 未并入——F 仍照问
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- settings.json approvalPolicy 键 = 启动时读入一次（公开文档读法依据） ---------------- */

describe('settings.json approvalPolicy 键 = 启动时读入一次（2026-12-05 码面冷读闸说明级 O5——docs/usage.md 该键读法「本次运行里新开的会话都以启动时读到的值为默认」的行为依据）', () => {
  // 缺省翻档连坐（2026-12-07——乙路 §3.2 (B) 类：本锁倚「缺省 ask × 改写 on-request」差值；改法 = 启动值经 settings 显式写 ask，
  // 改写目标换 auto-approve——锁义「启动时读入一次」零变）
  it('启动后改写 settings.json approvalPolicy=auto-approve：同进程新会话仍按启动值 ask 执法（被问）；重启后的新装配读入新值（免问）', async () => {
    const dir = tmpDir('host-asm-policy-boot-');
    // 启动值显式写 settings.json（缺省已翻 on-request——差值须经持久层构造）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'ask' }));
    /** 一次装配 + approve 应答后端 + 单写驱动（每轮独立 provider id——目录不撞名） */
    const rig = async (providerId: string) => {
      const faux = fauxProvider({ provider: providerId, models: [{ id: 'm1' }] });
      const assembly = await assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: false,
        debug: false,
        version: 'x',
        providers: [faux.provider],
        model: `${providerId}/m1`,
      });
      if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
      const backend = new R1ApprovalBackend('approve');
      assembly.stack.channels.addBackend(backend);
      const runWrite = async (session: { readonly sessionId: string }, callId: string, path: string): Promise<void> => {
        faux.setResponses([() => toolCallOf(callId, 'write', { path, content: callId }), () => fauxText('收口')]);
        const receipt = await assembly.stack.submitText(session.sessionId, `写 ${callId}`);
        expect(receipt).toMatchObject({ status: 'completed' });
      };
      return { assembly, backend, runWrite };
    };
    // 第一次启动：settings.json approvalPolicy=ask → boot 审批策略 = ask
    const first = await rig('faux-boot-a');
    try {
      expect(first.assembly.stack.approvalPolicy).toBe('ask');
      // 启动后改写持久默认值（内联形写盘与手编同形——本例直写文件）
      writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'auto-approve' }));
      // 同进程新会话：回落**本次启动读到的值**（ask）——工作区内写照问（修前文档句「新会话回落本键」失准处）
      const wsB = tmpDir('host-asm-policy-boot-ws-b-');
      const sessionB = first.assembly.stack.manager.create({ workspaceRoot: wsB });
      await first.runWrite(sessionB, 't-b', join(wsB, 'after.txt'));
      expect(first.backend.requests).toHaveLength(1);
    } finally {
      await first.assembly.runtime.shutdown();
    }
    // 重启：新装配读入新值——工作区内写免问（auto-approve）
    const second = await rig('faux-boot-b');
    try {
      expect(second.assembly.stack.approvalPolicy).toBe('auto-approve');
      const wsC = tmpDir('host-asm-policy-boot-ws-c-');
      const sessionC = second.assembly.stack.openStartupSession(wsC);
      await second.runWrite(sessionC, 't-c', join(wsC, 'after.txt'));
      expect(second.backend.requests).toHaveLength(0);
    } finally {
      await second.assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /reload 热重载 e2e（03 §5.7——换代槽 + runBoot 闭包 + 回执扇出） ---------------- */

describe('/reload 热重载 e2e（03 §5.7——手编漂移换代全链）', () => {
  /** notify 捕获后端（UiBackend 最小形——capabilities.notify 位 + hasAudience 恒真） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'reload-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('手编 enabled.yaml 漂移 → request → 换代装载（boot 句柄/披露匣/旧代回卷/回执扇出）', async () => {
    const dir = tmpDir('host-asm-reload-');
    const disposed: string[] = [];
    const mk = (name: string): CorePluginReference => ({
      name,
      apply: async () => () => void disposed.push(name), // disposer 记账——回卷断言位
    });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [mk('demo1'), mk('demo2')],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 初代：enabled.yaml 缺席 = core 内置态两件齐装
      expect(assembly.boot.report.activated.map((a) => a.id)).toEqual(['core:demo1', 'core:demo2']);
      expect(assembly.reloader.hasPending()).toBe(false); // 编舞器在场——idle 初态
      // 手编漂移：禁用 demo2（CLI toggle 的手编等价）
      writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: core:demo2\n    disabled: true\n');
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      assembly.reloader.request();
      await assembly.reloader.settle();
      // 换代观察面（boot 闭包变量是新代——assembly.boot 属性是初代值快照，
      // 换入真源走闭包取值器；此处以披露匣/回卷/回执三面间接证新代）：
      // 披露匣（pluginCounts 可变对象同址回写——total 含 skipped 行）
      expect(assembly.pluginCounts).toEqual({ total: 2, enabled: 1, failed: 0 });
      // 旧代**全量**回卷（LIFO：demo2 先 demo1 后——换代 = 整代回卷再整代装载，
      // 非增量换行）；新代 demo1 在装未跑
      expect(disposed).toEqual(['demo2', 'demo1']);
      // 回执经 channels notify 扇出（归因 'reload'——启用计数 = 新代读面）
      expect(notified.filter((t) => t.includes('插件已重载：启用 1/2'))).toHaveLength(1); // 恰一轮
    } finally {
      await assembly.runtime.shutdown(); // 一次性 closer 读槽——shutdown 跑最新代（demo1）
    }
    // shutdown 收口第二代 demo1——且旧代 demo2 不重跑（换代槽核心价值：closer
    // 不累积，直注册形下 shutdown 会重跑整个旧代 ['demo2','demo1','demo2','demo1']）
    expect(disposed).toEqual(['demo2', 'demo1', 'demo1']);
  });

  it('档①拒换：坏形清单 → 旧装载态原封 + 拒换回执（回卷零调用）', async () => {
    const dir = tmpDir('host-asm-reload-bad-');
    const disposed: string[] = [];
    const mk = (name: string): CorePluginReference => ({
      name,
      apply: async () => () => void disposed.push(name),
    });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [mk('demo1')],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 手编坏形：yaml 解析失败（preflight 抛——boot 读侧同一函数单源）
      writeFileSync(join(dir, 'enabled.yaml'), 'plugins: [ Oops');
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      assembly.reloader.request();
      await assembly.reloader.settle();
      expect(notified.some((t) => t.includes('重载已拒'))).toBe(true);
      expect(disposed).toEqual([]); // 旧装载态原封——回卷零调用
      expect(assembly.boot.report.activated.map((a) => a.id)).toEqual(['core:demo1']); // 初代仍在位
    } finally {
      await assembly.runtime.shutdown();
    }
    expect(disposed).toEqual(['demo1']); // shutdown 走直路径收口初代
  });

  it('席位 + 插件 provide 换代重跑全链：同主刷新律（/reload 生产形回归锁——原撞名律下 100% 炸）', async () => {
    const dir = tmpDir('host-asm-reload-provide-');
    const disposed: string[] = [];
    let gen = 0;
    // credentials 哑件激活席位（plan 行 core:credentials 未禁 + assembly secrets
    // 恒注）——席位 provide 'credentials-env-ref' 落共享根（生产首炸点）
    const credentials: CorePluginReference = {
      name: 'credentials',
      apply: async () => () => void disposed.push('credentials'),
    };
    // provider 件 apply 期 ctx.provide 落共享根（生产次炸面——core 件十余处
    // context.provide 行同形）
    const provider: CorePluginReference = {
      name: 'provider',
      apply: async (ctx) => {
        gen += 1;
        (ctx as { provide: (n: string, v: unknown) => void }).provide('demo-shared-svc', { gen });
        return () => void disposed.push('provider');
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [credentials, provider],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      expect(assembly.boot.report.activated.map((a) => a.id)).toEqual(['core:credentials', 'core:provider']);
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      assembly.reloader.request();
      await assembly.reloader.settle();
      // 换代成功（原律下 reapply 必抛 CONTEXT_SERVICE_DUPLICATE →「重载失败」）
      expect(notified.some((t) => t.includes('插件已重载：启用 2/2'))).toBe(true);
      expect(notified.some((t) => t.includes('重载失败'))).toBe(false);
      // 整代回卷真跑（旧代 disposer 齐）
      expect(disposed).toEqual(['provider', 'credentials']);
      // 插件 provide 取用面直证走 boot-twice 单元锁（scope 直读在此层不可达）
    } finally {
      await assembly.runtime.shutdown();
    }
    // shutdown 收口新代两件（换代槽不累积）
    expect(disposed).toEqual(['provider', 'credentials', 'provider', 'credentials']);
    expect(gen).toBe(2); // 两代各跑一次 apply
  });

  it('换代移除翼（pi-3 件 B——add-only 差集扩双翼）：旧代工具换代不在 → 回执「移除工具面」行', async () => {
    const dir = tmpDir('host-asm-toolface-');
    let gen = 0;
    // 初代专属工具件：gen1 注册 gen1_only_tool、gen2 不注册（uninstall/换代
    // 移除形的最小模拟——removed 翼差集探针）
    const evictor: CorePluginReference = {
      name: 'evictor',
      apply: async (ctx) => {
        gen += 1;
        if (gen === 1) {
          (ctx as { tools: { register: (def: unknown) => unknown } }).tools.register({
            name: 'gen1_only_tool',
            description: '初代专属（换代移除翼探针）',
            parameters: { type: 'object' },
            execute: async () => ({ content: [] }),
          });
        }
        return () => undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [evictor],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      assembly.reloader.request();
      await assembly.reloader.settle();
      expect(notified.some((t) => t.includes('移除工具面：gen1_only_tool'))).toBe(true);
      expect(notified.some((t) => t.includes('重载失败'))).toBe(false);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /plugins TUI 命令面 e2e（03 §5.8——命令注册 + 自动链 + 审计落账） ---------------- */

describe('/plugins TUI 命令面 e2e（03 §5.2 mount 族成功尾自动链 /reload 全链）', () => {
  /** notify 捕获后端（/reload e2e 同形——capabilities.notify 位 + hasAudience 恒真） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'plugins-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('dispatch /plugins toggle → 行编辑 + 审计恰一笔 + 自动链换代 + list 读面即新代', async () => {
    const dir = tmpDir('host-asm-plugcmd-');
    const disposed: string[] = [];
    const mk = (name: string): CorePluginReference => ({
      name,
      apply: async () => () => void disposed.push(name),
    });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [mk('demo1')],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // 命令在册 + toggle 真链（core: 行不在场首翻 = 写 disabled 行——03 §5.2 第三态）
      expect(await assembly.stack.channels.dispatchCommand('/plugins toggle core:demo1')).toBe(true);
      expect(notified.some((t) => t.includes('已切换：core:demo1'))).toBe(true); // 回执经 notify 归因 'plugins'
      expect(notified.some((t) => t.includes('已自动链 /reload'))).toBe(true);
      // 成功尾自动链：busy=false → idle 直入编舞（await settle 收链）
      await assembly.reloader.settle();
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 0, failed: 0 }); // 新代：行在 + disabled → skipped
      expect(disposed).toEqual(['demo1']); // 旧代（初代 demo1）已回卷
      // 审计恰一笔：toggle 词（boot diff 对 disabled 行「一致零落」——不叠词）。
      // 断言按 id 定域——runtime 开库 dbPath 走 env 梯子（BERRY_AGENT_DATA_DIR
      // per-file 钉扎），同文件早先测试的装载 diff 词共库在场（plug-sk 等）。
      const auditRows = [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
        .filter((r) => r.type.startsWith('plugin/') && r.data['id'] === 'core:demo1')
        .map((r) => ({ type: r.type, data: r.data }));
      expect(auditRows).toEqual([{ type: 'plugin/toggled', data: { id: 'core:demo1', disabled: true } }]);
      // list 读面即新代（换代取值器闭包——/reload 后即新代投影）
      expect(await assembly.stack.channels.dispatchCommand('/plugins list')).toBe(true);
      expect(notified.some((t) => t.includes('禁用（1）：') && t.includes('core:demo1'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown(); // 一次性 closer 收口第二代（行 disabled → 未装载零回卷）
    }
    expect(disposed).toEqual(['demo1']); // 第二代 skipped 无 disposer——收口零新回卷
  });

  it('mount 未装机用户 id → 拒回执零链（前置两查在 TUI 面同律执法）', async () => {
    const dir = tmpDir('host-asm-plugcmd-reject-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      expect(await assembly.stack.channels.dispatchCommand('/plugins mount user-ghost')).toBe(true);
      expect(notified.some((t) => t.includes('未安装'))).toBe(true);
      expect(notified.some((t) => t.includes('已自动链'))).toBe(false); // 拒路径零链
      expect(await assembly.reloader.hasPending()).toBe(false);
      expect(assembly.pluginCounts).toEqual({ total: 0, enabled: 0, failed: 0 }); // 装载态原封
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /export TUI 命令面 e2e（07 §4.1 命令面增补批 C2） ---------------- */

describe('/export TUI 命令面 e2e（宿主级直注册 + 活体事件源 + 落盘回执）+ plugin-load-report 服务面', () => {
  /** notify 捕获后端（/plugins e2e 同形） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'export-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('焦点会话导出全链：焦点空悬诚实拒 → 活体驱动事件源落盘 exports/ + notify 一行路径 → 缺席 id fail-loud', async () => {
    const dir = tmpDir('host-asm-export-');
    const faux = fauxProvider({ provider: 'faux-export-asm', models: [{ id: 'm1' }] });
    faux.setResponses([() => fauxText('导出探针答')]);
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true, // 命令注册在装配根（不随插件装载）——noPlugins 形照注册
      debug: false,
      version: '9.9.9-test',
      providers: [faux.provider],
      model: 'faux-export-asm/m1',
      env: {},
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // 焦点空悬 + 无锚：无参形（= 焦点会话）诚实拒——不落盘
      expect(await assembly.stack.channels.dispatchCommand('/export')).toBe(true);
      expect(notified.some((t) => t.includes('当前没有可导出的会话'))).toBe(true);
      // 建真会话 + 一轮对话 + 焦点在位：无参形导焦点会话
      const session = assembly.stack.openStartupSession();
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId);
      const run = assembly.stack.submitText(session.sessionId, '导出探针问', { source: 'user' });
      expect(run).toBeDefined();
      await run;
      expect(await assembly.stack.channels.dispatchCommand('/export')).toBe(true);
      // 回执 notify 一行路径（/memory-export 同形）：exports/<id>-<时间戳>.md
      const receipt = notified.find((t) => t.includes('已导出'))!;
      expect(receipt).toContain(join(dir, 'exports', `${session.sessionId}-`));
      const markdown = readFileSync(receipt.split(' → ')[1]!, 'utf8');
      expect(markdown).toContain(`# 会话导出 \`${session.sessionId}\``);
      expect(markdown).toContain('## 轮次 1');
      expect(markdown).toContain('导出探针问');
      expect(markdown).toContain('导出探针答');
      // 指定 id 不在场 = fail-loud 回执（既有错误码族）
      expect(await assembly.stack.channels.dispatchCommand('/export no-such-id')).toBe(true);
      expect(notified.some((t) => t.includes('SESSION_NOT_FOUND：会话不存在（no-such-id）'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('jsonl 旗标形全链：/export --format jsonl 落盘 .jsonl（首行 _meta 可 parse）+ 解析失败 notify 值域外附用法句', async () => {
    // 修前红（对偶面第二三载体批）：现装配位 argv 原样入命令腿——
    // ['/export','--format','jsonl'] 命中 argv.length>1 →「参数过多」拒，
    // .jsonl 落盘断言红；['--format','yaml'] 同走「参数过多」——「值域外」断言红
    const dir = tmpDir('host-asm-export-jsonl-');
    const faux = fauxProvider({ provider: 'faux-export-jsonl', models: [{ id: 'm1' }] });
    faux.setResponses([() => fauxText('金样探针答')]);
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true, // 命令注册在装配根——noPlugins 形照注册（markdown 腿同件同形）
      debug: false,
      version: '9.9.9-test',
      providers: [faux.provider],
      model: 'faux-export-jsonl/m1',
      env: {},
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // 建真会话 + 一轮对话 + 焦点在位：--format jsonl 无 id 形导焦点会话
      const session = assembly.stack.openStartupSession();
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId);
      const run = assembly.stack.submitText(session.sessionId, '金样探针问', { source: 'user' });
      expect(run).toBeDefined();
      await run;
      expect(await assembly.stack.channels.dispatchCommand('/export --format jsonl')).toBe(true);
      // 回执 notify 一行路径：exports/<id>-<时间戳>.jsonl
      const receipt = notified.find((t) => t.includes('已导出'))!;
      expect(receipt).toContain(join(dir, 'exports', `${session.sessionId}-`));
      const path = receipt.split(' → ')[1]!;
      expect(path.endsWith('.jsonl')).toBe(true);
      // 产物结构：首行 _meta 裸对象可 JSON.parse（format 位 = 身份闸 KNOWN_FORMAT 同值）
      const firstLine = readFileSync(path, 'utf8').split('\n')[0]!;
      expect(JSON.parse(firstLine)).toMatchObject({ format: 'berry-agent/session', version: 1 });
      // 解析失败形：值域外 → notify 诚实拒附用法句（归因 'export' 同族）
      expect(await assembly.stack.channels.dispatchCommand('/export --format yaml')).toBe(true);
      const rejected = notified.find((t) => t.includes('值域外'))!;
      expect(rejected).toContain('--format 值域外：yaml（合法值：markdown|jsonl）');
      expect(rejected).toContain('用法：/export');
      // R68 共享分词器接入（修前红：`--format=jsonl` 被当未知旗标→位置参数→
      // 「参数过多」）：`=` 等值形落盘 .jsonl；重复/未知选项走统一中文拒载
      notified.length = 0;
      expect(await assembly.stack.channels.dispatchCommand('/export --format=jsonl')).toBe(true);
      const eqReceipt = notified.find((t) => t.includes('已导出'))!;
      expect(eqReceipt.split(' → ')[1]!.endsWith('.jsonl')).toBe(true);
      expect(await assembly.stack.channels.dispatchCommand('/export --format markdown --format jsonl')).toBe(true);
      expect(notified.some((t) => t.includes('不止一次') && t.includes('用法：/export'))).toBe(true);
      expect(await assembly.stack.channels.dispatchCommand('/export --bogus')).toBe(true);
      expect(notified.some((t) => t.includes('未知选项 --bogus'))).toBe(true);
      // R68 激活 args.raw（D-4 修前红：生产消费位原传 args.argv，channels tokenize 宽容收口吞掉
      // 引号不闭合导致仍导出成功；改传 args.raw 后命中 unclosed-quote 中文拒载且不落盘）
      notified.length = 0;
      expect(await assembly.stack.channels.dispatchCommand('/export --format "jsonl')).toBe(true);
      expect(notified.some((t) => t.includes('引号不闭合') && t.includes('用法：/export'))).toBe(true);
      expect(notified.some((t) => t.includes('已导出'))).toBe(false);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('plugin-load-report 服务面：boot 闭包取值器入 scope（挂账解挂批 R6 前段 deferred 兑现）', async () => {
    const dir = tmpDir('host-asm-plreport-');
    const mk = (name: string): CorePluginReference => ({
      name,
      apply: async () => () => undefined,
    });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [mk('demo1')],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // scope 面取值器在场（owner host:assembly）；LoadReport 子集形——
      // activated/skipped 即 /plugins 尾参补全可操作集（消费位 tui-entry）
      const face = assembly.scope.tryGet<{
        readonly report: () =>
          | {
              readonly activated: readonly { readonly id: string }[];
              readonly skipped: readonly { readonly id: string }[];
            }
          | undefined;
      }>('plugin-load-report');
      expect(face).toBeDefined();
      const report = face!.report();
      expect(report).toBeDefined();
      expect(report!.activated.map((entry) => entry.id)).toEqual(['core:demo1']);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /compact TUI 命令面 e2e（07 B2 批 2——手动压缩命令面） ---------------- */

describe('/compact TUI 命令面 e2e（宿主级直注册 + 五档回执 + /help 投影自动进）', () => {
  /** notify 捕获后端（/export e2e 同形） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'compact-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('全链：焦点空悬诚实拒 → 薄会话档 → 五轮对话手动压缩成功档（数字源 = end 载荷）+ /help 行在场', async () => {
    const dir = tmpDir('host-asm-compact-');
    const faux = fauxProvider({ provider: 'faux-compact-asm', models: [{ id: 'm1' }] });
    faux.setResponses([() => fauxText('压缩探针答')]);
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true, // 命令注册在装配根（不随插件装载）——/export 同位族
      debug: false,
      version: '9.9.9-test',
      providers: [faux.provider],
      model: 'faux-compact-asm/m1',
      env: {},
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // /help 投影自动进：description 位注册即收（07 L289 2026-12-14 精简为单行短语）
      const rows = assembly.stack.channels.commands.list();
      expect(rows.some((r) => r.name === 'compact' && r.description === '压缩上下文')).toBe(true);
      // 焦点空悬 + 无锚：无参形（= 焦点会话）诚实拒
      expect(await assembly.stack.channels.dispatchCommand('/compact')).toBe(true);
      expect(notified.some((t) => t.includes('当前没有可压缩的会话'))).toBe(true);
      // 建真会话 + 焦点在位 + 零轮对话：薄会话档（planSegment 无合法段非错误）
      const session = assembly.stack.openStartupSession();
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId);
      expect(await assembly.stack.channels.dispatchCommand('/compact')).toBe(true);
      expect(notified.some((t) => t.includes('本会话还很短，无需压缩'))).toBe(true);
      // 五轮对话（默认 tailKeep=6：head 首 turn 2 条 + 中段 ≥1 条 + tail 6 条
      // ——4 轮 8 条中段为空仍 nothing，5 轮 10 条中段 2 条才可压）
      for (let i = 1; i <= 5; i++) {
        faux.setResponses([() => fauxText(`第${i}答`)]);
        const run = assembly.stack.submitText(session.sessionId, `第${i}问`, { source: 'user' });
        expect(run).toBeDefined();
        await run;
      }
      // 摘要通道单发（faux 消费一笔；捕获 prompt 验指引透传链）+ 手动压缩：
      // 成功档回执数字源 = end 载荷
      let summaryPrompt = '';
      const validCompactSummary = [
        '1. 任务概述：压缩摘要产物——整理当前会话的任务背景、核心目标与边界条件，确保文件路径与指令承接清晰。',
        '2. 关键决策：维持契约单一真相源与手动压缩命令直注册形，回执数字取 compaction/end 载荷同笔值。',
        '3. 未竟事项：核对补充指引块透传到摘要 prompt，并确认压缩五步闭段在事件流中成对落账。',
        '4. 工具与文件痕迹：已检查对话历史、压缩通道适配器与 /compact 命令处理路径，保持全部标识符准确。',
        '5. 下一步建议：继续执行后续断言并完成全仓门禁检查，确保行为变化完整可追溯且符合工程纪律。',
        '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
      ].join('\n');
      faux.setResponses([
        (context) => {
          summaryPrompt = JSON.stringify(context.messages ?? []);
          return fauxText(validCompactSummary);
        },
      ]);
      expect(await assembly.stack.channels.dispatchCommand('/compact 侧重文件路径')).toBe(true);
      expect(notified.some((t) => t.includes('✓ 已压缩：2 条早期对话已整理为摘要'))).toBe(true);
      // 指引透传链（05 §2.2 第 7 条）：尾参进摘要 prompt「补充指引」块
      expect(summaryPrompt).toContain('## 补充指引（用户对本次摘要的额外要求——优先承接）');
      expect(summaryPrompt).toContain('侧重文件路径');
      // durable 落账核验：manual 五步闭段在事件流（start/end 成对 + 载体源）
      const events = assembly.stack.driverOf(session.sessionId)!.session.events();
      const start = events.find((e) => e.type === 'compaction/start');
      expect((start?.data as { reason?: string })?.reason).toBe('manual');
      const end = events.filter((e) => e.type === 'compaction/end').at(-1)?.data as {
        reason?: string;
        occludedMessages?: number;
      };
      expect(end).toMatchObject({ reason: 'completed', occludedMessages: 2 });
      const carrier = events.find(
        (e) => e.type === 'user/message' && (e.data as { source?: string }).source === 'compaction',
      );
      expect(String((carrier?.data as { content?: unknown }).content)).toContain('压缩摘要产物');
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /calls TUI 命令面 e2e（07 B3 批 2——调用台账命令面） ---------------- */

describe('/calls TUI 命令面 e2e（通道核条件注册 + 双事实源折叠 + /help 投影自动进）', () => {
  /** openCalls 捕获后端（/compact captureBackend 同形 + 台账记录面） */
  const captureBackend = (
    notified: string[],
    callsOpens: Array<{ sessionId: string; entries: readonly UiCallLedgerEntry[]; totalCount?: number }>,
  ): UiBackend<never> => ({
    id: 'calls-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
    openCalls: (sessionId, entries, totalCount) => {
      callsOpens.push({ sessionId, entries, totalCount });
      return true;
    },
  });

  it('全链：注入在场注册进 /help → 焦点空悬静默 → 真会话一轮后 dispatch 现读折叠（主路行实录透传）', async () => {
    const dir = tmpDir('host-asm-callscmd-');
    const faux = fauxProvider({ provider: 'faux-calls-asm', models: [{ id: 'm1' }] });
    faux.setResponses([() => fauxText('台账探针答')]);
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true, // calls 注入在装配根（conversation-stack）——不随插件装载
      debug: false,
      version: '9.9.9-test',
      providers: [faux.provider],
      model: 'faux-calls-asm/m1',
      env: {},
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      const callsOpens: Array<{ sessionId: string; entries: readonly UiCallLedgerEntry[]; totalCount?: number }> = [];
      assembly.stack.channels.addBackend(captureBackend(notified, callsOpens));
      // 注册律 + /help 投影自动进（07 L289 2026-12-14 精简为单行短语）
      const rows = assembly.stack.channels.commands.list();
      expect(rows.some((r) => r.name === 'calls' && r.description === '查看模型调用记录')).toBe(true);
      // 焦点空悬：dispatch 受理但静默返回（无台账对象不虚报——零 openCalls 零 notify）
      expect(await assembly.stack.channels.dispatchCommand('/calls')).toBe(true);
      expect(callsOpens).toEqual([]);
      // 建真会话 + 一轮对话 → dispatch 现读（快照档——双事实源活体腿）
      const session = assembly.stack.openStartupSession();
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId);
      const run = assembly.stack.submitText(session.sessionId, '台账探针问', { source: 'user' });
      expect(run).toBeDefined();
      await run;
      expect(await assembly.stack.channels.dispatchCommand('/calls')).toBe(true);
      expect(callsOpens).toEqual([
        {
          sessionId: session.sessionId,
          // 主路行实录透传：provider/model 全形 + stop 终值 + attempt 缺省 1 +
          // tokens 在场面（faux 零用量经流式估算器补数——值面非定值只锁在场）
          // + 主路 elapsedMs 诚实缺席（durable 无此位）
          entries: [
            {
              source: 'conversation',
              time: expect.any(Number),
              seq: expect.any(Number),
              model: 'faux-calls-asm/m1',
              status: 'stop',
              attempt: 1,
              tokens: expect.any(Number),
            },
          ],
          totalCount: 1,
        },
      ]);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /doors TUI 命令面 e2e（03 §4.6 doors 段编辑腿——g-2） ---------------- */

describe('/doors TUI 命令面 e2e（注册 + 段写回 + doors/updated origin tui-cmd + 门即时生效）', () => {
  /** notify 捕获后端（/plugins e2e 同形） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'doors-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('dispatch /doors open → 段写回 + 审计恰一笔 origin tui-cmd + 门即时生效（活体源现读现判）', async () => {
    const dir = tmpDir('host-asm-doorscmd-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // 开门前：门关（活体源空集——首启无 doors 段）
      expect(readDoorsSegmentLive(dir).has('sessions.control-cross')).toBe(false);
      // 开门：写回段 + 回执归因 'doors'
      expect(await assembly.stack.channels.dispatchCommand('/doors open sessions.control-cross')).toBe(true);
      expect(notified.some((t) => t.includes('已开门：sessions.control-cross'))).toBe(true);
      expect(notified.some((t) => t.includes('门检即时生效'))).toBe(true);
      // 文件真相 + 门即时生效（g-1 活体源——写回即下一次判变）
      expect(readDoorsSegmentLive(dir)).toEqual(new Set(['sessions.control-cross']));
      // 审计恰一笔：doors/updated origin 'tui-cmd'（boot 首启空面首记不落——
      // 空面零笔在先，open 即流内首笔）
      const auditRows = [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
        .filter((r) => r.type === 'doors/updated')
        .map((r) => ({ type: r.type, data: r.data }));
      expect(auditRows).toEqual([
        { type: 'doors/updated', data: { doors: ['sessions.control-cross'], origin: 'tui-cmd' } },
      ]);
      // list 读面同源呈现新态（六枚清单 + doors 段行）
      expect(await assembly.stack.channels.dispatchCommand('/doors list')).toBe(true);
      expect(notified.some((t) => t.includes('sessions.control-cross=open（doors 段——进程级）'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('值域拒 + 用法错：拒路径零审计零写回（回执仍经 notify 归因 doors）', async () => {
    const dir = tmpDir('host-asm-doorscmd-reject-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      // boot 落笔后快照（共库定域断言——同文件先前用例的 doors/updated 笔
      // 在场〔含本 rig boot 对前用例开门面的 boot-diff 收口笔，recordDoorsDiff
      // 正确行为〕；拒路径断言只锁「两次拒后无新笔」，不依赖库绝对内容）
      const auditFace = createAuditFace(assembly.runtime.persistence.store.sqlite());
      const before = [...auditFace.listRecent()].filter((r) => r.type === 'doors/updated').map((r) => r.data);
      // 值域外（插件道高危面不进 doors 段）
      expect(await assembly.stack.channels.dispatchCommand('/doors open channels.ui-backend')).toBe(true);
      expect(notified.some((t) => t.includes('值域'))).toBe(true);
      // 用法错（缺 <capability>）
      expect(await assembly.stack.channels.dispatchCommand('/doors open')).toBe(true);
      expect(notified.some((t) => t.includes('须带 <capability>'))).toBe(true);
      // 拒路径零新审计零写回：快照不变 + 段仍空集（首启文件可无 enabled.yaml）
      const after = [...auditFace.listRecent()].filter((r) => r.type === 'doors/updated').map((r) => r.data);
      expect(after).toEqual(before);
      expect(readDoorsSegmentLive(dir).size).toBe(0);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('审批分档收口锁 e2e（ap-4——§8 四层解析装配执法 + /approval preset 全链 + deny 不可翻转 × explain 同源对拍）', () => {
  /** notify 捕获后端（/doors e2e 同形） */
  const captureBackend = (notified: string[]): UiBackend<never> => ({
    id: 'ap4-probe',
    capabilities: {
      notify: true,
      confirm: false,
      select: false,
      input: false,
      approval: false,
      setStatus: false,
      setWidget: false,
    },
    hasAudience: () => true,
    notify: (_message, opts) => void notified.push(`${opts?.level ?? 'info'}|${_message}`),
  });

  it('四层解析：settings.json 第四层 gaps 填充 + CLI 显式位在场即胜（两旋钮独立分裁）', async () => {
    // 缺省档全审批快照（无 settings 无 CLI——代码常量层）
    const dir0 = tmpDir('host-asm-ap4-default-');
    const asm0 = await assembleHostStack({
      runtime: { dataDir: dir0 },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!asm0.ok) throw new Error(`装配意外失败：${asm0.message}`);
    try {
      const notified0: string[] = [];
      asm0.stack.channels.addBackend(captureBackend(notified0));
      expect(await asm0.stack.channels.dispatchCommand('/approval')).toBe(true);
      expect(
        notified0.some((t) => t.includes('sandbox 模式 = workspace-write') && t.includes('默认（代码内置）')),
      ).toBe(true);
      // 2026-12-07 缺省翻档（乙路 §3.2 (A) 类——断言翻值）：代码常量层 = on-request；来源词「默认（代码内置）」字面不变
      expect(notified0.some((t) => t.includes('审批 policy = on-request') && t.includes('默认（代码内置）'))).toBe(
        true,
      );
    } finally {
      await asm0.runtime.shutdown();
    }

    // settings.json 持久缺省层：CLI 位缺席时两键各自补位
    const dir = tmpDir('host-asm-ap4-settings-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ sandboxMode: 'read-only', approvalPolicy: 'never' }));
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      expect(await assembly.stack.channels.dispatchCommand('/approval')).toBe(true);
      expect(
        notified.some((t) => t.includes('sandbox 模式 = read-only') && t.includes('settings.json（保存的默认值）')),
      ).toBe(true);
      expect(
        notified.some((t) => t.includes('审批 policy = never') && t.includes('settings.json（保存的默认值）')),
      ).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }

    // CLI 显式位在场即胜：mode 传 CLI 位（--preset balanced 形来源标注），settings
    // 的 read-only 不覆盖；policy 无 CLI 位且 settings 缺席 = 代码常量（旋钮独立）
    const dir2 = tmpDir('host-asm-ap4-cliwin-');
    writeFileSync(join(dir2, SETTINGS_BASENAME), JSON.stringify({ sandboxMode: 'read-only' }));
    const assembly2 = await assembleHostStack({
      runtime: { dataDir: dir2 },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
      sandboxMode: (): 'workspace-write' => 'workspace-write',
      sandboxModeSource: 'CLI --preset balanced',
    });
    if (!assembly2.ok) throw new Error(`装配意外失败：${assembly2.message}`);
    try {
      const notified2: string[] = [];
      assembly2.stack.channels.addBackend(captureBackend(notified2));
      expect(await assembly2.stack.channels.dispatchCommand('/approval')).toBe(true);
      expect(
        notified2.some((t) => t.includes('sandbox 模式 = workspace-write') && t.includes('CLI --preset balanced')),
      ).toBe(true);
      expect(notified2.some((t) => t.includes('sandbox 模式 = read-only'))).toBe(false);
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
      expect(notified2.some((t) => t.includes('审批 policy = on-request') && t.includes('默认（代码内置）'))).toBe(
        true,
      );
    } finally {
      await assembly2.runtime.shutdown();
    }
  });

  it('R190：settings.json approvalPolicy=on-request 经装配根四层解析胜者注入——/approval status 列值、来源与三值域；栈来源读面同源（/permissions 审批策略行取数位）', async () => {
    const dir = tmpDir('host-asm-r190-onrequest-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'on-request' }));
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      expect(await assembly.stack.channels.dispatchCommand('/approval')).toBe(true);
      expect(
        notified.some((t) => t.includes('审批 policy = on-request') && t.includes('settings.json（保存的默认值）')),
      ).toBe(true);
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
      expect(notified.some((t) => t.includes('值域 ask | on-request | auto-approve | never'))).toBe(true); // 值域四值
      // 栈读面（R190）：值 = 胜者、来源 = 与 /approval status 同一标注
      // （修前红：读面 approvalPolicySource 此前不存在——/permissions 行无从列来源）
      expect(assembly.stack.approvalPolicy).toBe('on-request');
      expect(assembly.stack.approvalPolicySource).toBe('settings.json（保存的默认值）');
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('R190：栈来源读面对称——CLI 位胜者带入口注入标注；缺省层 = 代码常量标注（2026-12-07 缺省翻档：缺省档 = on-request）', async () => {
    const dirCli = tmpDir('host-asm-r190-cli-');
    const cli = await assembleHostStack({
      runtime: { dataDir: dirCli },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
      approvalPolicy: 'ask',
      approvalPolicySource: 'CLI --preset balanced',
    });
    if (!cli.ok) throw new Error(`装配意外失败：${cli.message}`);
    try {
      expect(cli.stack.approvalPolicy).toBe('ask'); // 显式 CLI 位在场即胜
      expect(cli.stack.approvalPolicySource).toBe('CLI --preset balanced');
    } finally {
      await cli.runtime.shutdown();
    }
    const dirDefault = tmpDir('host-asm-r190-default-');
    const defaults = await assembleHostStack({
      runtime: { dataDir: dirDefault },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!defaults.ok) throw new Error(`装配意外失败：${defaults.message}`);
    try {
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
      expect(defaults.stack.approvalPolicy).toBe('on-request');
      expect(defaults.stack.approvalPolicySource).toBe('默认（代码内置）');
    } finally {
      await defaults.runtime.shutdown();
    }
  });

  it('【修前红】/approval status 与 explain 读会话现值（04 §9 L352 ① / F4）：会话内切档 + 切策略后两行读会话 fold 现值、策略来源词随事件 source；无事件沿 boot 词；坏词事件落命令腿通用「命令异常：」回执', async () => {
    const dir = tmpDir('host-asm-ap-read-');
    const ws = tmpDir('host-asm-ap-read-ws-');
    const faux = fauxProvider({ provider: 'faux-apr', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-apr/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      const session = assembly.stack.openStartupSession(ws);
      const run = async (input: string): Promise<string> => {
        const before = notified.length;
        // 命令锚会话透传（TUI dispatchAnchored 同形——runWithSessionAnchor → dispatchCommand(input, sid)）
        expect(await assembly.stack.channels.dispatchCommand(input, session.sessionId)).toBe(true);
        await vi.waitFor(() => {
          if (notified.length <= before) throw new Error('回执未达');
        });
        return notified.slice(before).join('\n');
      };
      // 基线：无会话事件——两行沿 boot 来源词（既有零变）
      const boot = await run('/approval');
      expect(boot).toContain('sandbox 模式 = workspace-write（来源：默认（代码内置））');
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
      expect(boot).toContain(
        '审批 policy = on-request（来源：默认（代码内置）；值域 ask | on-request | auto-approve | never）',
      );
      // 邻句终形（04 §9 L352 F4 + R6——热载已落）：两轴读当前会话现值 + 策略表热载句
      expect(boot).toContain('sandbox 模式与审批策略读当前会话现值');
      expect(boot).not.toContain('启动时加载的副本');
      // 会话内切档 danger + 切策略 never（explicit）：两行读会话 fold 现值、来源词随策略事件 source
      //（修前红：status 读装配根注入的 boot 常量——同屏 /status 与 footer 已读会话现值、本面两行异源）
      setSessionMode(session.driver.session, 'danger', tierBaselineOf(assembly.stack));
      setSessionApprovalPolicy(session.driver.session, 'never', 'explicit');
      const switched = await run('/approval');
      expect(switched).toContain('sandbox 模式 = danger（来源：本会话内切换）');
      expect(switched).not.toContain('sandbox 模式 = workspace-write');
      expect(switched).toContain(
        '审批 policy = never（来源：本会话内切换；值域 ask | on-request | auto-approve | never）',
      ); // 值域四值（2026-12-07）
      expect(switched).not.toContain('审批 policy = ask（');
      // explain 干跑携会话现值：never → 直接拒（不发起问询）
      const neverExplain = await run('/approval explain write /tmp/x');
      expect(neverExplain).toContain('按当前审批档 never 判');
      expect(neverExplain).toContain('直接拒（policy-never');
      // mode-pair 来源词（模式对写入形——Stage 2 落码前以事件直写模拟）
      setSessionApprovalPolicy(session.driver.session, 'on-request', 'mode-pair');
      const paired = await run('/approval');
      expect(paired).toContain('审批 policy = on-request（来源：随无沙箱模式切换；');
      const pairedExplain = await run('/approval explain write /tmp/x');
      expect(pairedExplain).toContain('按当前审批档 on-request 判');
      expect(pairedExplain).toContain('免问放行（policy-on-request');
      // 坏词事件：读失败上抛（执法位 fail-closed 的同一抛源——装配位不吞）；落点 = 命令腿
      // 通用「命令异常：」回执（TUI 命令腿 .catch → notify + foldErrorText——tui-entry e2e
      // 另锁；本层锁抛源码位与人读文）
      session.driver.session.append('session/approval-policy', { policy: 'SUPER', source: 'explicit' });
      await expect(assembly.stack.channels.dispatchCommand('/approval', session.sessionId)).rejects.toMatchObject({
        code: 'APPROVAL_POLICY_INVALID',
        message: expect.stringContaining('审批策略无效'),
      });
      await expect(
        assembly.stack.channels.dispatchCommand('/approval explain write /tmp/x', session.sessionId),
      ).rejects.toMatchObject({ code: 'APPROVAL_POLICY_INVALID' });
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('【修前红】/approval preset 建议条目展开热载：落表后同进程新会话对工作区前缀条目免问（两条写路同律——04 §9 L354 F6 ①）', async () => {
    const dir = tmpDir('host-asm-hot-preset-');
    const ws = tmpDir('host-asm-hot-preset-ws-');
    const faux = fauxProvider({ provider: 'faux-hotp', models: [{ id: 'm1' }] });
    // /approval preset 的建议集 pattern 锚 = canonicalWorkspaceRoot()（process.cwd 派生）——
    // 切 cwd 到隔离工作区再装配（clearWorkspaceRootCache 清按 cwd 缓存；assembly-live 既有例同法）
    const prevCwd = process.cwd();
    process.chdir(ws);
    clearWorkspaceRootCache();
    try {
      const assembly = await assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: false,
        debug: false,
        version: 'x',
        providers: [faux.provider],
        model: 'faux-hotp/m1',
      });
      if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
      try {
        // 若被问则恒答 reject（免问失效时「零请求 + 产物在盘」断言即红——不静默放水）
        const backend = new R1ApprovalBackend('reject');
        assembly.stack.channels.addBackend(backend);
        expect(await assembly.stack.channels.dispatchCommand('/approval preset open')).toBe(true);
        // 建议集 fs 两条的工作区根前缀 = 隔离工作区（canonical 形）
        const writeEntries = readToolPolicy(dir).entries.filter((e) => e.tool === 'write');
        expect(writeEntries).toHaveLength(1);
        expect(writeEntries[0]!.pattern).toBe(canonicalPath(ws));
        // 同进程新会话：工作区内写命中前缀条目 → (4) 位免问（修前红：新会话按 boot 快照
        // 空表照问——答拒、产物不在盘）
        const session = assembly.stack.manager.create({ workspaceRoot: ws });
        faux.setResponses([
          () => toolCallOf('t-hotp', 'write', { path: join(ws, 'any.txt'), content: 'x' }),
          () => fauxText('收口'),
        ]);
        const receipt = await assembly.stack.submitText(session.sessionId, '写');
        expect(receipt).toMatchObject({ status: 'completed' });
        expect(backend.requests).toHaveLength(0);
        expect(readFileSync(join(ws, 'any.txt'), 'utf8')).toBe('x');
        const reasons = session.driver.session
          .events()
          .filter((event) => event.type === 'gate/decision')
          .map((event) => (event.data as { reason: string }).reason);
        expect(reasons).toEqual([expect.stringMatching(/^policy-allow:\d+$/)]); // 来源 = 策略表条目
      } finally {
        await assembly.runtime.shutdown();
      }
    } finally {
      process.chdir(prevCwd);
      clearWorkspaceRootCache();
    }
  });

  it('/approval preset open 全链：两键写盘 + 七条建议集 + 审计恰一笔 + 当前进程快照不变', async () => {
    const dir = tmpDir('host-asm-ap4-preset-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      expect(await assembly.stack.channels.dispatchCommand('/approval preset open')).toBe(true);
      // settings 两键（合并写）
      const settings = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
      // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
      expect(settings).toEqual({ sandboxMode: 'workspace-write', approvalPolicy: 'on-request' }); // 预设翻档（open 配 on-request）
      // 建议集七条经写侧正门（fs 两件 workspace 根前缀 + bash 五词干）
      const load = readToolPolicy(dir);
      expect(load.healthy).toBe(true);
      expect(load.entries).toHaveLength(7);
      expect(load.entries.filter((e) => e.tool === 'bash').map((e) => e.pattern)).toEqual([
        'git status',
        'git log',
        'git diff',
        'git show',
        'git branch',
      ]);
      // 审计恰一笔（audit_events 载体——载荷四值；id/time 行元数据映射收窄同 /doors e2e）
      const rows = [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
        .filter((r) => r.type === 'preset/applied')
        .map((r) => ({ type: r.type, data: r.data }));
      expect(rows).toEqual([
        {
          type: 'preset/applied',
          // 缺省翻档连坐（2026-12-07——乙路 §3.2 (A) 类：断言翻值；来源词字面不变）
          data: { preset: 'open', sandboxMode: 'workspace-write', approvalPolicy: 'on-request', appended: 7 },
        },
      ]);
      // 回执生效时点句（2026-12-05 YOLO 线 Stage 1 热载翻档——04 §9 L354 主控裁定注读法乙）：
      // 两旋钮 = 以后启动的默认值；策略表本进程写入即刻生效、手编改动须重启生效。
      // 两旋钮半边标点取规范逐字（码面冷读二轮 S-4——07 §4.1 L322 主控裁定注 ②）：
      // 「以后启动的默认值；当前会话不变（会话内经 /permissions 切换）」——命令面送达字面同锁
      expect(notified.some((t) => t.includes('为以后启动的默认值；当前会话不变（会话内经 /permissions 切换）'))).toBe(
        true,
      );
      expect(notified.some((t) => t.includes('默认值——当前会话不变'))).toBe(false);
      expect(notified.some((t) => t.includes('以后启动的默认值'))).toBe(true);
      expect(notified.some((t) => t.includes('策略表本进程写入的条目即刻生效，手编文件的改动须重启生效'))).toBe(true);
      expect(notified.some((t) => t.includes('下次启动/新装配生效'))).toBe(false);
      expect(await assembly.stack.channels.dispatchCommand('/approval')).toBe(true);
      expect(notified.some((t) => t.includes('sandbox 模式 = workspace-write（来源：默认（代码内置）'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('deny 不可翻转全链 + explain 同源对拍：deny 先于 ask（sticky always 亦无从翻转）→ policy-deny:0 与人面干跑同串', async () => {
    const dir = tmpDir('host-asm-ap4-deny-');
    const ws = tmpDir('host-asm-ap4-deny-ws-');
    const faux = fauxProvider({ provider: 'faux-ap4', models: [{ id: 'm1' }] });
    // 装载期种子：write 对 ws 前缀 deny（用户主权硬拒——序 0）
    writeFileSync(
      join(dir, TOOL_POLICY_BASENAME),
      JSON.stringify({ entries: [{ tool: 'write', pattern: ws, decision: 'deny', reason: '测试主权硬拒' }] }),
    );
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
      providers: [faux.provider],
      model: 'faux-ap4/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // sticky always = 最强翻转面——deny 若可被翻转必在此现形
      const backend = new R1ApprovalBackend('always');
      assembly.stack.channels.addBackend(backend);
      const notified: string[] = [];
      assembly.stack.channels.addBackend(captureBackend(notified));
      const session = assembly.stack.openStartupSession(ws);
      faux.setResponses([
        () => toolCallOf('t-ap4', 'write', { path: join(ws, 'denied.txt'), content: 'x' }),
        () => fauxText('知道了'),
      ]);
      const receipt = await assembly.stack.submitText(session.sessionId, '写入');
      expect(receipt).toMatchObject({ status: 'completed' });
      // deny 先于 ask——审批从未被问（零翻转面）；写效应未发生
      expect(backend.requests).toHaveLength(0);
      expect(existsSync(join(ws, 'denied.txt'))).toBe(false);
      // gate/decision 落账：block + reason 携 policy-deny:0（deny 最先且终局）
      const gate = session.driver.session
        .events()
        .filter((event) => event.type === 'gate/decision')
        .map((event) => event.data as { decision?: string; reason?: string });
      expect(gate.some((d) => d.decision === 'block' && (d.reason ?? '').includes('policy-deny:0'))).toBe(true);
      // explain 同源对拍：人面干跑与守门行同一 matchToolPolicy + policyHitNote——同串
      expect(await assembly.stack.channels.dispatchCommand(`/approval explain write ${join(ws, 'denied.txt')}`)).toBe(
        true,
      );
      expect(notified.some((t) => t.includes('policy-deny:0') && t.includes('硬拒'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('模型面八件工具族 e2e（03 §5.6——恒挂载 + 写类审批对 + 不自动链 reload）', () => {
  /** §5.6 八件名全表（面结构序锁归单元面——此处锁装配入位） */
  const EIGHT_TOOLS = [
    'plugins_list',
    'events_query',
    'plugin_uninstall_inspect',
    'plugin_install',
    'plugin_mount',
    'plugin_unmount',
    'plugin_toggle',
    'plugin_update',
  ];

  it('八件恒挂载入 driver 工具面 + plugins_list 经模型调用真渲染（装配接线全链）', async () => {
    const dir = tmpDir('host-asm-ptools-');
    const ws = tmpDir('host-asm-ptools-ws-');
    const faux = fauxProvider({ provider: 'faux-pt', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-pt/m1',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 恒挂载：八件并入 durable 会话工具清单（boot 全局层——与 extraTools 位并列）
      const session = assembly.stack.openStartupSession(ws);
      const names = session.driver.toolNames ?? [];
      for (const name of EIGHT_TOOLS) expect(names, name).toContain(name);
      // 经模型调用驱动只读件（装配接线真链：真 report 取值器 + 真行/账本面）
      faux.setResponses([() => toolCallOf('t-pt1', 'plugins_list', {}), () => fauxText('清单到手')]);
      const receipt = await assembly.stack.submitText(session.sessionId, '列插件');
      expect(receipt).toMatchObject({ status: 'completed' });
      const toolText = JSON.stringify(
        session.driver.session
          .events()
          .filter(
            (event) =>
              event.type === 'tool/result' && (event.data as Record<string, unknown>)['toolCallId'] === 't-pt1',
          )
          .map((event) => (event.data as Record<string, unknown>)['content']),
      );
      expect(toolText).toContain('mounted（0）'); // 空装载态真实渲染（corePlugins: []）
      expect(toolText).toContain('installed-unmounted（0）'); // 装机分区真读账本
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('plugin_toggle 写类审批对全链：问过恰一次 → approve 真执行 → 行落盘 + 审计 + 不自动链', async () => {
    const dir = tmpDir('host-asm-ptools-w-');
    const ws = tmpDir('host-asm-ptools-w-ws-');
    const faux = fauxProvider({ provider: 'faux-ptw', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-ptw/m1',
      corePlugins: [],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 审批呈现链接入（R1ApprovalBackend 同形——恒答 'approve' 单发，无 allowlist 副作用）
      const backend = new R1ApprovalBackend('approve');
      assembly.stack.channels.addBackend(backend);
      const session = assembly.stack.openStartupSession(ws);
      // core: 行不在场首翻 = 写 disabled 行（03 §5.2 第三态——与 TUI e2e 同律；
      // id 取全文件唯一 'core:ptw'——audit 库走 env 钉根梯子同文件共库〔675 行
      // 注记同案〕，TUI e2e 的 core:demo1 词已在库，按 id 定域即独占）
      faux.setResponses([() => toolCallOf('t-pt2', 'plugin_toggle', { id: 'core:ptw' }), () => fauxText('切换完成')]);
      const receipt = await assembly.stack.submitText(session.sessionId, '停用演示件');
      expect(receipt).toMatchObject({ status: 'completed' });
      // 审批对（§5.6 钉死成对——effect write 单键自动执法）：问过恰一次、归因工具名正确
      expect(backend.requests).toHaveLength(1);
      expect(backend.requests[0]!.toolName).toBe('plugin_toggle');
      // 行真落盘（enabled.yaml disabled 行）
      expect(readFileSync(join(dir, 'enabled.yaml'), 'utf8')).toContain('core:ptw');
      // 审计恰一笔（按 id 定域——同文件早先测试共库账过滤）
      const auditRows = [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
        .filter((r) => r.type === 'plugin/toggled' && r.data['id'] === 'core:ptw')
        .map((r) => r.data);
      expect(auditRows).toEqual([{ id: 'core:ptw', disabled: true }]);
      // 回执词面：终态 + /reload 指路（模型面）——且无 TUI 面「已自动链」词
      const toolText = JSON.stringify(
        session.driver.session
          .events()
          .filter(
            (event) =>
              event.type === 'tool/result' && (event.data as Record<string, unknown>)['toolCallId'] === 't-pt2',
          )
          .map((event) => (event.data as Record<string, unknown>)['content']),
      );
      expect(toolText).toContain('已切换：core:ptw');
      expect(toolText).toContain('/reload');
      expect(toolText).not.toContain('已自动链');
      // §5.2 模型面不自动链 reload（三面分立主断言——与 TUI 面成功尾自动链对偶）
      expect(await assembly.reloader.hasPending()).toBe(false);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('插件道路由装配全栈 e2e（U5-3——受理→开面 replay→fetch 三链绿 + 四红例收口锁）', () => {
  /**
   * capability/used 审计行速记（sdk.register-route 域 + pluginId 定域过滤——
   * 共库账纪律：runtime 显式 dataDir 不改写 dbPath〔v1 有意边界——CLI 侧已
   * 绕〕，本文件各装配共库账，断言按 pluginId 定域同既有测试律）
   */
  const sdkRouteUsedOf = (assembly: AssemblySuccess, pluginId: string): Array<Record<string, unknown>> =>
    [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
      .filter(
        (row) =>
          row.type === 'capability/used' &&
          row.data['capability'] === 'sdk.register-route' &&
          row.data['pluginId'] === pluginId,
      )
      .map((row) => row.data);

  /** 磁盘 jiti 生态插件速记（真盘真 jiti——四件套：package.json/entry.js/enabled.yaml/ledger.json） */
  function diskPlugin(dataDir: string, id: string, options: { opens?: string; body: readonly string[] }): void {
    const pluginDir = join(dataDir, 'plugins', 'node_modules', id);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'package.json'),
      JSON.stringify({ name: id, version: '1.0.0', berryAgent: { entry: 'entry.js' } }),
    );
    writeFileSync(
      join(pluginDir, 'entry.js'),
      ['export const inject = [];', 'export default async (ctx) => {', ...options.body, '};'].join('\n'),
    );
    writeFileSync(
      join(dataDir, 'enabled.yaml'),
      `plugins:\n  - id: ${id}${options.opens !== undefined ? `\n    opens: [${options.opens}]` : ''}\n`,
    );
    writeFileSync(
      join(dataDir, 'plugins', 'ledger.json'),
      JSON.stringify({ [id]: { installPath: `plugins/node_modules/${id}` } }),
    );
  }

  /** 注册动词字面（磁盘插件 entry 内嵌——三链绿与红例共用面） */
  const registerLines = (path: string): readonly string[] => [
    '  ctx.get("sdk-routes").register({',
    '    method: "GET",',
    `    path: ${JSON.stringify(path)},`,
    '    auth: "token",',
    '    handler: (_req, res) => { res.writeHead(200); res.end("route-e2e-ok"); },',
    '  });',
  ];

  it('三链绿：装载受理（opens 开门）→ 开面 snapshot replay → fetch 打通 + 审计恰一笔（缺省注册表真 kit）', async () => {
    const dir = tmpDir('host-asm-u5-green-');
    diskPlugin(dir, 'acme-route', { opens: 'sdk.register-route', body: registerLines('/e2e') });
    const faux = fauxProvider({ provider: 'faux-u5', models: [{ id: 'm1' }] });
    // 缺省 corePlugins 注册表——真 core:sdk 件 provide 'sdk-http-face' kit（custom
    // 替换律下无 kit；BERRY_AGENT_BIN 兜底防件侧自探测——scheduler-clock 同法）
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      providers: [faux.provider],
      model: 'faux-u5/m1',
      env: { BERRY_AGENT_BIN: '/usr/bin/true' },
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 链①装载受理：门开（opens 行）→ 受理入账 pending 态（行级零失败）
      expect(assembly.boot.report.failed).toEqual([]);
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('core:sdk');
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('acme-route');
      const kit = assembly.scope.tryGet<{ readonly createFace: unknown; readonly pluginRoutes?: PluginRouteRegistry }>(
        'sdk-http-face',
      );
      expect(kit?.pluginRoutes).toBeDefined(); // 真件 kit 透传位（受理器随 kit 出场）
      expect(kit!.pluginRoutes!.snapshot().map((d) => d.path)).toContain('/plugins/acme-route/e2e');

      // 链②开面 replay：snapshot 注入构造期 routes 位 + attachFace 晚注册位挂接
      let opened: { host: string; port: number; token: string } | undefined;
      const face = await openWebuiFace({
        stack: assembly.stack,
        runtime: assembly.runtime,
        port: 0,
        pluginRoutes: kit!.pluginRoutes!,
        disclose: () => {},
        onOpen: (info) => {
          opened = info;
        },
      });
      try {
        // 链③fetch 打通：Bearer 过鉴权 + handler 真应答
        const res = await fetch(`http://${opened!.host}:${opened!.port}/plugins/acme-route/e2e`, {
          headers: { authorization: `Bearer ${opened!.token}` },
        });
        expect(res.status).toBe(200);
        expect(await res.text()).toBe('route-e2e-ok');
        // 审计恰一笔：method+path 全路径归因键（受理成功后落，拒路径零审计）
        expect(sdkRouteUsedOf(assembly, 'acme-route')).toEqual([
          { pluginId: 'acme-route', capability: 'sdk.register-route', method: 'GET', path: '/plugins/acme-route/e2e' },
        ]);
      } finally {
        await face.stop(); // 幂等（runtime.shutdown closer 'webui-server' 同样会收口）
      }
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('红例·门关：磁盘插件无 opens 行 → 装载期拒（行级隔离 + 零使用账）', async () => {
    const dir = tmpDir('host-asm-u5-door-');
    diskPlugin(dir, 'acme-door', { body: registerLines('/nope') }); // 无 opens = 默认关
    const sdkRef: CorePluginReference = { name: 'sdk', apply: async () => undefined }; // 席位第二腿
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [sdkRef],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('core:sdk'); // 席位在场——拒因是门非缺服务
      const row = assembly.boot.report.failed.find((f) => f.id === 'acme-door');
      // apply 期错误归一 PLUGIN_APPLY_FAILED（invokeApply 包装律）——门检码与
      // 文案在 message 内保真传递（cause 链不进失败行面）
      expect(row?.code).toBe('PLUGIN_APPLY_FAILED');
      expect(row?.message).toContain('默认关'); // 门检文案（PLUGIN_CAPABILITY_DOOR_CLOSED 语义）
      expect(row?.message).toContain('sdk.register-route');
      expect(sdkRouteUsedOf(assembly, 'acme-door')).toEqual([]); // 拒路径零审计
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('红例·查重：同插件同键双注册 → fail-loud 失败行 + 首笔恰一账（第二笔拒不入账）', async () => {
    const dir = tmpDir('host-asm-u5-dup-');
    diskPlugin(dir, 'acme-dup', {
      opens: 'sdk.register-route',
      body: [...registerLines('/d'), ...registerLines('/d')], // 同键双注册——第二笔必须拒
    });
    const sdkRef: CorePluginReference = { name: 'sdk', apply: async () => undefined };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [sdkRef],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const row = assembly.boot.report.failed.find((f) => f.id === 'acme-dup');
      expect(row?.code).toBe('PLUGIN_APPLY_FAILED'); // apply 期归一码（查重普通 Error 经 invokeApply 包裹）
      expect(row?.message).toContain('重复注册');
      expect(row?.message).toContain('GET /plugins/acme-dup/d');
      // 首笔受理照记恰一（成功路径审计律——拒的是第二笔非首笔）
      expect(sdkRouteUsedOf(assembly, 'acme-dup')).toEqual([
        { pluginId: 'acme-dup', capability: 'sdk.register-route', method: 'GET', path: '/plugins/acme-dup/d' },
      ]);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('红例·窗外：装载窗收口后 register 拒 PLUGIN_WINDOW_CLOSED（零使用账）', async () => {
    const dir = tmpDir('host-asm-u5-late-');
    let held: { register(d: unknown): () => void } | undefined;
    const holdRef: CorePluginReference = {
      name: 'hold',
      apply: async (ctx) => {
        // 只持面不注册（装载期零动作）——post-boot 调 register 验窗执法
        held = (ctx as { get: (name: string) => unknown }).get('sdk-routes') as {
          register(d: unknown): () => void;
        };
      },
    };
    const sdkRef: CorePluginReference = { name: 'sdk', apply: async () => undefined };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [sdkRef, holdRef],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      expect(assembly.boot.report.failed).toEqual([]); // 装载本身绿（只持面未注册）
      expect(held).toBeDefined();
      try {
        held!.register({ method: 'GET', path: '/late', auth: 'token', handler: () => {} });
        expect.unreachable('窗外 register 必须拒');
      } catch (err) {
        expect((err as { code?: string }).code).toBe('PLUGIN_WINDOW_CLOSED');
      }
      expect(sdkRouteUsedOf(assembly, 'core:hold')).toEqual([]); // 拒路径零审计
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('红例·席位缺席：plan 无 core:sdk 行 → fork 绑定不落 → ctx.get 响亮（行级隔离 + 零使用账）', async () => {
    const dir = tmpDir('host-asm-u5-seat-');
    diskPlugin(dir, 'acme-lone', { body: registerLines('/orphan') });
    const demoRef: CorePluginReference = { name: 'demo', apply: async () => undefined }; // 无 sdk 席
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [demoRef],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const row = assembly.boot.report.failed.find((f) => f.id === 'acme-lone');
      expect(row?.code).toBe('PLUGIN_APPLY_FAILED'); // apply 期归一码（缺席码经 invokeApply 包裹）
      expect(row?.message).toContain('服务 sdk-routes 缺席'); // CONTEXT_SERVICE_MISSING 文案保真
      expect(assembly.boot.report.activated.map((a) => a.id)).toContain('core:demo'); // 行级隔离——他行照装
      expect(sdkRouteUsedOf(assembly, 'acme-lone')).toEqual([]);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- /plugins config 表单 + ctx.ui 问询 e2e（ix-4 收口锁——全真装配问询应答往返） ---------------- */

describe('/plugins config 表单与 ctx.ui 问询 e2e（ix-4——表单写读闭环 + ALS 锚问询往返）', () => {
  /** ask 三原语 script 应答后端（按调用序弹答案；notify 捕获回执——/plugins e2e captureBackend 同族） */
  function askScriptBackend(
    script: { inputs?: readonly string[]; confirms?: readonly boolean[]; selects?: readonly string[] },
    notified: string[],
    calls: { confirms: string[]; inputs: Array<[string, unknown]>; selects: Array<[string, string[]]> },
  ): UiBackend<never> {
    let inIdx = 0;
    let cfIdx = 0;
    let selIdx = 0;
    return {
      id: 'ask-script',
      capabilities: {
        notify: true,
        confirm: true,
        select: true,
        input: true,
        approval: false,
        setStatus: false,
        setWidget: false,
      },
      hasAudience: () => true,
      notify: (message, opts) => void notified.push(`${opts?.level ?? 'info'}|${message}`),
      confirm: async (message) => {
        calls.confirms.push(message);
        return script.confirms?.[cfIdx++] ?? false;
      },
      input: async (message, opts) => {
        calls.inputs.push([message, opts]);
        return script.inputs?.[inIdx++] ?? '';
      },
      select: async (message, choices) => {
        calls.selects.push([message, choices.map((c) => c.value)]);
        return script.selects?.[selIdx++] ?? choices[0]!.value;
      },
    };
  }

  it('ctx.ui 阻塞三件 ambient 锚全真往返——tui-entry 同款 ALS 调用形下问询达后端、答案回 handler', async () => {
    const dir = tmpDir('host-asm-ix4-ask-');
    const askDemo: CorePluginReference = {
      name: 'askdemo',
      apply: async (ctx) => {
        const context = ctx as PluginContext;
        context.channels.registerCommand('ask-probe', async (args) => {
          // ambient 锚语境（零自觉面）：不显式 sessionId，靠 ALS 命令锚解析
          const yes = await context.ui.confirm('继续？');
          const word = await context.ui.input('输入一词');
          const mode = await context.ui.select('选档', [
            { value: 'fast', label: '快' },
            { value: 'slow', label: '慢' },
          ]);
          context.ui.notify(`回执 ${yes}/${word}/${mode}（锚 ${args.sessionId ?? '无'}）`);
        });
        return undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [askDemo],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 锚时效前置（#14 活集真源批：受理门真源 = 会话管理器活集〔manager.create
      // 即活〕非通道核呈现册——修前假锚 sess-e2e 非活体今必拒，故真建活会话）
      const opened = assembly.stack.manager.create();
      assembly.stack.channels.registerSession(opened.sessionId);
      const notified: string[] = [];
      const calls = {
        confirms: [] as string[],
        inputs: [] as Array<[string, unknown]>,
        selects: [] as Array<[string, string[]]>,
      };
      assembly.stack.channels.addBackend(
        askScriptBackend({ inputs: ['hello'], confirms: [true], selects: ['slow'] }, notified, calls),
      );
      // tui-entry :194 同款调用形：ALS 包裹 + 双参 dispatch（ambient 锚唯一注入位）
      const dispatched = await runWithSessionAnchor(opened.sessionId, () =>
        assembly.stack.channels.dispatchCommand('/ask-probe ping', opened.sessionId),
      );
      expect(dispatched).toBe(true);
      // 问询真达后端（ctx.ui → 锚解析 → channelsUi 闭包 → UiCore → askQueue → backend 全链）
      expect(calls.confirms).toEqual(['继续？']);
      expect(calls.inputs[0]![0]).toBe('输入一词');
      expect(calls.selects).toEqual([['选档', ['fast', 'slow']]]);
      // 答案回流 + notify 呈现（args.sessionId 透传在同链验证）
      expect(notified.some((t) => t.endsWith(`回执 true/hello/slow（锚 ${opened.sessionId}）`))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('/plugins config 全链写读闭环——表单写值后自动链换代、新代 config 实参合成全链（secret 凭证直取注回）', async () => {
    const dir = tmpDir('host-asm-ix4-cfg-');
    const seenConfigs: unknown[] = [];
    const cfgDemo: CorePluginReference = {
      name: 'cfgdemo',
      config: { mode: 'fast' },
      configSchema: [
        { key: 'endpoint', type: 'text' },
        { key: 'token', type: 'secret' },
        {
          key: 'mode',
          type: 'select',
          default: 'fast',
          options: [
            { value: 'fast', label: '快' },
            { value: 'slow', label: '慢' },
          ],
        },
        { key: 'verbose', type: 'boolean', default: false },
      ],
      apply: async (_ctx, config) => {
        seenConfigs.push(config);
        return undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [cfgDemo],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 初代：行缺席 → base = 宿主默认 {mode:'fast'}；verbose default 兜底注回；
      // endpoint/token 无值缺席（合成序④——apply 实参即合成结果）
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 1, failed: 0 });
      expect(seenConfigs).toEqual([{ mode: 'fast', verbose: false }]);

      const notified: string[] = [];
      const calls = {
        confirms: [] as string[],
        inputs: [] as Array<[string, unknown]>,
        selects: [] as Array<[string, string[]]>,
      };
      assembly.stack.channels.addBackend(
        askScriptBackend(
          { inputs: ['https://api.example', 'sekret-e2e'], confirms: [true], selects: ['slow'] },
          notified,
          calls,
        ),
      );
      // 表单腿：dispatchCommand 第二参 = CommandArgs.sessionId → configForm 闭包显式绑 ask（不依赖 ALS）
      expect(await assembly.stack.channels.dispatchCommand('/plugins config core:cfgdemo', 'sess-cfg')).toBe(true);
      // 回执呈现纪律：已更新 + secret 遮蔽；明文不进任何呈现位
      expect(notified.some((t) => t.includes('已更新 core:cfgdemo 配置'))).toBe(true);
      expect(notified.some((t) => t.includes('***（凭证盒，已更新）'))).toBe(true);
      expect(notified.some((t) => t.includes('sekret-e2e'))).toBe(false);

      // 落点一：enabled.yaml 真盘——非 secret 三值整值替换、secret 不落 yaml
      const edit = readEnabledRowsForEdit(dir, createPluginStoreFs());
      if (!edit.ok) throw new Error(`坏行：${edit.message}`);
      expect(edit.rows).toEqual([
        { id: 'core:cfgdemo', config: { endpoint: 'https://api.example', mode: 'slow', verbose: true } },
      ]);
      const yamlText = readFileSync(join(dir, 'enabled.yaml'), 'utf8'); // enabledYamlPath = <dataDir>/enabled.yaml
      expect(yamlText).toContain('endpoint: https://api.example');
      expect(yamlText).not.toContain('token');
      expect(yamlText).not.toContain('sekret-e2e');
      // 落点二：凭证盒真库 + credentials/changed 审计恰一笔（值恒不入载荷）
      const entry = assembly.runtime.persistence.store.getCredential('plugin:core:cfgdemo', 'config:token');
      expect(entry?.apiKey).toBe('sekret-e2e');
      expect(entry?.meta).toEqual({ source: 'manual' });
      const credAudit = [...createAuditFace(assembly.runtime.persistence.store.sqlite()).listRecent()]
        .filter((r) => r.type === 'credentials/changed')
        .map((r) => r.data);
      expect(credAudit).toEqual([
        { namespace: 'plugin:core:cfgdemo', name: 'config:token', action: 'add', origin: 'human' },
      ]);

      // 成功尾自动链换代：新代 apply 实参 = 行 config（endpoint/mode/verbose）+
      // secret 凭证直取注回 token（合成序⑤）——写读闭环在装载面收口
      await assembly.reloader.settle();
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 1, failed: 0 });
      expect(seenConfigs).toEqual([
        { mode: 'fast', verbose: false },
        { endpoint: 'https://api.example', token: 'sekret-e2e', mode: 'slow', verbose: true },
      ]);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('credentials/changed 审计 seam 落账失败被隔离——表单成功结算不被洞穿（63 轮件 D：凭证值已入盒但审计 append 抛时不得误结算失败）', async () => {
    const dir = tmpDir('host-asm-ix4-credaudit-');
    const seenConfigs: unknown[] = [];
    const cfgDemo: CorePluginReference = {
      name: 'cfgdemo',
      configSchema: [
        { key: 'token', type: 'secret' },
        {
          key: 'mode',
          type: 'select',
          default: 'fast',
          options: [
            { value: 'fast', label: '快' },
            { value: 'slow', label: '慢' },
          ],
        },
      ],
      apply: async (_ctx, config) => {
        seenConfigs.push(config);
        return undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: '9.9.9-test',
      corePlugins: [cfgDemo],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 前置：初始装载健康（单件全启）
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 1, failed: 0 });

      // 失败注入：BEFORE INSERT RAISE(ABORT) 触发器使 audit.append（同步
      // INSERT 腿）恰抛——磁盘满/IO 错同步抛形的最小注入。不取 DROP TABLE
      // 形：表整个没了会连尾读 SELECT（listRecent/lastOf）一起炸——成功尾
      // 自动链 reapply 装载序里 opens/doors/生命周期三 diff 的尾读全走
      // SELECT（稳态零落账），DROP 形会引入与本 seam 无关的连带失败淹没
      // 断言面；触发器形只打写腿、尾读零扰，恰好复现「值写成功 + 审计写
      // 失败」的竞窗现场。
      assembly.runtime.persistence.store.connection.exec(
        "CREATE TRIGGER cred_audit_io_fail BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT, 'simulated audit io failure'); END",
      );
      // 注入面自证（防恒绿锁）：触发器在位时 append 必抛——注入静默失效则此
      // 断言先红，红得诚实
      expect(() =>
        createAuditFace(assembly.runtime.persistence.store.sqlite()).append('credentials/changed', {}),
      ).toThrow('simulated audit io failure');

      const notified: string[] = [];
      const calls = {
        confirms: [] as string[],
        inputs: [] as Array<[string, unknown]>,
        selects: [] as Array<[string, string[]]>,
      };
      assembly.stack.channels.addBackend(
        askScriptBackend({ inputs: ['sekret-iofail'], confirms: [], selects: ['slow'] }, notified, calls),
      );
      // 表单腿触发 credentialsWrite 消费面：secret 先真库入盒（store 写成功
      // 落库）→ onCredentialChanged 审计 append 抛（注入在位）——修前裸 seam
      // 沿表单 try 洞穿进失败结算 catch
      expect(await assembly.stack.channels.dispatchCommand('/plugins config core:cfgdemo', 'sess-cred-io')).toBe(true);
      // 不洞穿①：回执正常成功结算（修前红 = 落入「表单未完整收口」失败结算
      // ——写已成功却谎报失败）
      expect(notified.some((t) => t.includes('已更新 core:cfgdemo 配置'))).toBe(true);
      expect(notified.some((t) => t.includes('表单未完整收口'))).toBe(false);
      // 不洞穿②：凭证值已落库不回滚（审计失败不折抵写事实——值恒已生效）
      expect(assembly.runtime.persistence.store.getCredential('plugin:core:cfgdemo', 'config:token')?.apiKey).toBe(
        'sekret-iofail',
      );
      // 不洞穿③：成功尾自动链换代照常收口（进程不崩的装配级投影）——新代
      // apply 实参带 secret 凭证直取注回（写读闭环与好形测试同律）
      await assembly.reloader.settle();
      expect(assembly.pluginCounts).toEqual({ total: 1, enabled: 1, failed: 0 });
      expect(seenConfigs.at(-1)).toEqual({ token: 'sekret-iofail', mode: 'slow' });
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ------------- skills 双注入位与自愈重注入装配锁（⑤ 批——06 §11.5/§11.6） ------------- */

describe('skills 双注入位装配 e2e（⑤ 批）', () => {
  /** user 层技能 + 声明式 agent 落盘（dataDir/skills + dataDir/agents——user 层标准位） */
  function seedSkillsAndAgent(dir: string): void {
    mkdirSync(join(dir, 'skills', 'commit-style'), { recursive: true });
    writeFileSync(
      join(dir, 'skills', 'commit-style', 'SKILL.md'),
      '---\nname: commit-style\ndescription: 提交信息风格守则\n---\n# 提交规范\n\n提交规范正文：动词开头、单逻辑一提交。',
    );
    mkdirSync(join(dir, 'agents'), { recursive: true });
    writeFileSync(
      join(dir, 'agents', 'researcher.md'),
      '---\ndescription: 调研专员\nskills:\n  - commit-style\n---\n你是调研专员。',
    );
  }

  it('锁 1 子代理注入位：声明式 def skills 键 → 工厂具名块 + 清单段双在场（子代理外发面）', async () => {
    const dir = tmpDir('host-asm-sk5-');
    const ws = tmpDir('host-asm-sk5-ws-');
    seedSkillsAndAgent(dir);
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 声明式 def 物化为静态工具 agent_researcher（frontmatter skills 键随 def 闭包绑定）
      const tool = assembly.boot.tools.definitions().find((definition) => definition.name === 'agent_researcher');
      expect(tool).toBeDefined();

      const parent = assembly.stack.openStartupSession(ws);
      let outbound: string | undefined;
      // 卫生计数：transcript 内 system message 条数（sweep22 lock-4——
      // getCurrentSystemPrompt 是全 transcript 重放读，多条 system 会拼出
      // 膨胀 prompt 而下方 toContain 族断言对此不可见；本计数钉住
      // 「子代理首轮请求只折叠一条头」的 1.0 语义）
      let systemMessageCount: number | undefined;
      faux.setResponses([
        (context) => {
          outbound = getCurrentSystemPrompt(context.messages); // 子代理外发 LLM 请求面（非信封快照）
          systemMessageCount = context.messages.filter((m) => m.role === 'system').length;
          return fauxText('调研完毕');
        },
      ]);
      const result = await tool!.execute({ prompt: '去调研' }, { toolCallId: 'c-sk5', sessionId: parent.sessionId });
      expect(result.isError).not.toBe(true);

      // 双注入位同框：工厂具名块（spawn 永久注入——06 §11.6）+ 清单段
      // （SessionStart 常驻——06 §11.3 护栏③每请求物化）
      expect(outbound).toContain('你是调研专员。');
      expect(outbound).toContain('<skill name="commit-style"');
      expect(outbound).toContain('提交规范正文');
      expect(outbound).toContain('<available_skills>');
      expect(outbound).toContain('<name>commit-style</name>');
      expect(systemMessageCount).toBe(1); // 恰一条头——重放膨胀即红

      // 子会话 durable 行（真工厂全栈——origin delegation）
      await assembly.runtime.persistence.flush();
      const child = assembly.stack.manager.list({}).find((row) => row.origin === 'delegation');
      expect(child).toBeDefined();
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('锁 2 自愈重注入：压缩触发后下一请求外发面清单段仍在场（transient 槽每请求重物化）', async () => {
    const dir = tmpDir('host-asm-sk5c-');
    const ws = tmpDir('host-asm-sk5c-ws-');
    mkdirSync(join(dir, 'skills', 'probe-skill'), { recursive: true });
    writeFileSync(
      join(dir, 'skills', 'probe-skill', 'SKILL.md'),
      '---\nname: probe-skill\ndescription: 探针技能\n---\n探针正文。',
    );
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 触发形压缩（任何真计量即触发——②1 批需同放宽下限）+ 插件 summarizer 合规长产物（过过短拒 ≥500）
      const face = assembly.stack.compactionSlots.bindForPlugin({ pluginId: 'sk5-fire', inLoadWindow: () => true });
      face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 });
      face.registerSummarizer(async () => ({ text: `压缩产物：${'摘要正文细节记录。'.repeat(65)}` }));

      const session = assembly.stack.openStartupSession(ws);
      const log = assembly.stack.driverOf(session.sessionId)!.session;
      const outboundPerTurn: string[] = [];
      for (let i = 1; i <= 3; i++) {
        faux.setResponses([
          (context) => {
            outboundPerTurn.push(getCurrentSystemPrompt(context.messages));
            return fauxText(`第${i}轮答复`);
          },
        ]);
        await assembly.stack.submitText(session.sessionId, `第${i}轮任务`);
      }
      await assembly.runtime.shutdown(); // closer 序含 compaction-drain——排空后才断言

      // 压缩确已发生（否则锁无意义——卫生断言）
      const start = log.eventsOfType('compaction/start').at(-1);
      expect(start).toBeDefined();
      // 自愈重注入：压缩后的请求外发面仍携带清单段（builder 每请求重物化——
      // matcher startup|clear|compact 的结构性兑现）
      const after = outboundPerTurn.at(-1)!;
      expect(after).toContain('<available_skills>');
      expect(after).toContain('<name>probe-skill</name>');
      // 每一轮都在场（常驻非一次性）
      for (const [index, outbound] of outboundPerTurn.entries()) {
        expect(outbound, `第${index + 1}轮`).toContain('<available_skills>');
      }
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- 单发计量三链 e2e（mq-3——04 §5 mq 收口锁） ---------------- */

describe('单发计量三链 e2e（mq-3——归因三形经真适配器落 llm/usage 入归因会话流）', () => {
  /** 活体会话日志的单发计量笔（callId 无 run: 前缀 = complete 路唯一 UUID 形——与 run 路桥接笔可辨） */
  function singleShotUsagesOf(log: {
    eventsOfType(type: string): readonly { data: unknown }[];
  }): { callId: string; priority?: string }[] {
    return log
      .eventsOfType('llm/usage')
      .map((event) => event.data as { callId: string; priority?: string })
      .filter((data) => !String(data.callId).startsWith('run:'));
  }

  /** 轮询直至谓词命中（单发链路 fire 异步脱离 submit 回执窗——上限 2s 防挂） */
  async function until(cond: () => boolean): Promise<void> {
    for (let i = 0; i < 200 && !cond(); i += 1) {
      await new Promise((resolve) => void setTimeout(resolve, 10));
    }
  }

  it('compaction 链：阈值压缩宿主通道单发 → llm/usage 归因本会话（foreground——照实录入账不进闸门）', async () => {
    const dir = tmpDir('host-asm-mq-comp-');
    const ws = tmpDir('host-asm-mq-comp-ws-');
    const faux = fauxProvider({ provider: 'faux-mq-comp', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-mq-comp/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 触发形压缩（②1 批需同放宽下限）+ 不注册插件算法（summarizer 席空 → 宿主缺省算法走 runHost →
      // 通道 complete——mq 穿线真身位）
      const face = assembly.stack.compactionSlots.bindForPlugin({ pluginId: 'mq-fire', inLoadWindow: () => true });
      face.setConfig({ thresholdRatio: 0.000001, triggerFloorRatio: 0.000001, cooldownMs: 0, tailKeep: 2 });
      const mqSummary = [
        '1. 任务概述：压缩摘要产物——整理当前会话的任务背景、核心目标与边界条件，便于后续轮次无缝承接。',
        '2. 关键决策：维持单发计量归因单一真相源，摘要请求以 foreground 车道入账不触发后台预算硬拒。',
        '3. 未竟事项：核对压缩落账后 llm/usage 事件正确归因至本会话流且 callId 无 run 前缀。',
        '4. 工具与文件痕迹：已检查压缩服务、通道适配器与单发补全计量回调路径，确认字段与语义一致。',
        '5. 下一步建议：完成全部单发计量链断言验证并执行全仓门禁复核，确保改动干净可追溯。',
        '附注：本测试摘要正文严格遵循五段结构与最小长度下限要求，逐字保留关键上下文要点、路径标识与验证目标，避免冗余复述历史原文，确保连续压缩后语义连贯且满足质量闸校验。补充核对记录：上下文触发双条件公式组、输出预留扣减、窗口护栏、摘要四拒质量闸、连续失败指数冷却及强制截断最旧轮次降级路均按既定规范保持一致性，本夹具正文满足五段结构与最小字符下限要求。扩展校验记录：上述五段结构覆盖任务背景、关键决策、未竟事项、工具与文件痕迹以及下一步行动建议，全文长度稳定高于过短拒阈值五百字符且远低于产物两倍预算防线，可用于全真装配链路稳定回归验证。',
      ].join('\n');
      const session = assembly.stack.openStartupSession(ws);
      const log = assembly.stack.driverOf(session.sessionId)!.session;
      for (let i = 1; i <= 3; i++) {
        // 第 3 轮多备一条响应——settle-3 压缩的宿主通道单发消耗（1-2 轮 head 空
        // plan null 零消耗——tailKeep 2 下三轮才有一轮可压）
        faux.setResponses(
          i < 3 ? [() => fauxText(`第${i}轮答复`)] : [() => fauxText('第3轮答复'), () => fauxText(mqSummary)],
        );
        await assembly.stack.submitText(session.sessionId, `第${i}轮任务`);
      }
      await assembly.runtime.shutdown(); // closer 序含 compaction-drain——排空后才断言
      // 压缩确已发生且走宿主通道（否则锁无意义——卫生断言）
      expect(log.eventsOfType('compaction/start').at(-1)?.data).toMatchObject({ summarizer: 'host' });
      const single = singleShotUsagesOf(log);
      expect(single).toHaveLength(1);
      expect(single[0]!.priority).toBe('foreground'); // compaction 道现况 foreground 照实录入账
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('memory 链：10 轮满阈 → cycle fire → review 单发归因本会话（background——周期道）', async () => {
    const dir = tmpDir('host-asm-mq-mem-');
    const ws = tmpDir('host-asm-mq-mem-ws-');
    const faux = fauxProvider({ provider: 'faux-mq-mem', models: [{ id: 'm1' }] });
    // 11 条响应一次排足：10 轮对话 + 第 11 条喂 review 单发（fire 异步于第 10 次
    // settle；consolidation 空库 skipped-empty 零消耗）
    faux.setResponses(Array.from({ length: 11 }, (_, i) => () => fauxText(i < 10 ? `第${i + 1}轮答复` : '[]')));
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-mq-mem/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const session = assembly.stack.openStartupSession(ws);
      const log = assembly.stack.driverOf(session.sessionId)!.session;
      for (let i = 1; i <= 10; i++) {
        await assembly.stack.submitText(session.sessionId, `第${i}轮任务`); // 每轮 1 turn/end——10 轮满阈
      }
      await until(() => singleShotUsagesOf(log).length > 0);
      const single = singleShotUsagesOf(log);
      expect(single).toHaveLength(1);
      expect(single[0]!.priority).toBe('background'); // memory 周期道恒后台
      expect(single[0]!.callId).toMatch(/^[0-9a-f-]{36}$/); // complete 路唯一 UUID 形
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('goal 链：depositFor 缓存冷单发 → llm/usage 归因绑定会话（background——沉淀道恒后台）', async () => {
    const dir = tmpDir('host-asm-mq-goal-');
    const ws = tmpDir('host-asm-mq-goal-ws-');
    const faux = fauxProvider({ provider: 'faux-mq-goal', models: [{ id: 'm1' }] });
    // 双响应：首跑落行屏障 + 沉淀摘要单发（depositFor 缓存冷即发）
    faux.setResponses([() => fauxText('起头完成'), () => fauxText('摘要：周报已成')]);
    let goalService: GoalService | undefined; // 全环服务捕获格（s 批——生产恒缺席的测试通道）
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-mq-goal/m1',
      goalServiceSink: (service) => {
        goalService = service;
      },
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      if (goalService === undefined) throw new Error('goal 件未装载（全环服务未捕获）');
      const session = assembly.stack.openStartupSession(ws);
      const log = assembly.stack.driverOf(session.sessionId)!.session;
      await assembly.stack.submitText(session.sessionId, '起个头'); // 首事件落行屏障——goal 绑定会话可回读
      await goalService.activate({ sessionId: session.sessionId, objective: '写周报', schedule: 'daily@09:00' });
      // 缓存冷——确定性回退立即承载（零等待），后台单发异步落地
      expect(goalService.depositFor(session.sessionId)).toContain('目标：写周报');
      await until(() => singleShotUsagesOf(log).length > 0);
      const single = singleShotUsagesOf(log);
      expect(single).toHaveLength(1);
      expect(single[0]!.priority).toBe('background'); // goal 沉淀道恒后台
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('会话关闭 Job 归属围栏接线 e2e（六役 CL-C ④——04 §10 closeOwner 段「宿主位两路同源」）', () => {
  it('retire → closeOwner(owner=会话 id)：在飞 Job 两拍收口落 killed（修前红：装配链无此接线）', async () => {
    const dir = tmpDir('host-asm-job-fence-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 装配根 provide 的 jobs 真身（共享根——宿主消费面同形）
      const jobs = assembly.scope.tryGet<JobRegistry>('jobs');
      expect(jobs).toBeDefined();
      // 会话 + owner = 会话 id 形在飞 Job（subagent 委派归属形）；kind 宿主
      // 席自登（noPlugins 形装配不自登 subagent——词汇闸前置）
      const opened = assembly.stack.manager.create();
      jobs!.registerKind('subagent');
      const handle = jobs!.register({ kind: 'subagent', name: '侦察', owner: opened.sessionId });
      expect(handle.entry.status).toBe('running');
      // 会话终态收口 → onSessionClosed 闭包 → closeOwner（fire-and-forget
      // 异步腿——waitFor 收口终态）
      expect(assembly.stack.manager.retire(opened.sessionId)).toBe(true);
      await vi.waitFor(() => {
        expect(handle.entry.status).toBe('killed'); // 归属围栏收口（两拍：stopping → killed）
      });
      expect(handle.entry.terminal?.detail).toContain(opened.sessionId); // 归因载会话 id
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- sessions 受理面真身接线 e2e（cs-D1——currentSessionId 判据 v1 尾键语义） ---------------- */

describe('sessions 受理面真身接线 e2e（cs-D1——03 §4.4：currentSessionId 判据 v1 = SessionManager 活体 Map 尾键）', () => {
  it('装配根注入真身全链：无活体诚实 undefined；建两会话尾键随最新首次入册者；幂等复开不移尾（conversation 域三语义的装配位对拍）', async () => {
    const dir = tmpDir('host-asm-csid-');
    // 捕获格：core 件 apply 期 ctx.get('sessions') 取 fork 绑定面
    // （bindSessionsForPlugin 产物——currentSessionId 恒等透传基础面，基础面
    // 透传装配根 :439 注入的 listActive().at(-1) 真身，链上零第二判据面）
    let face: { currentSessionId(): string | undefined } | undefined;
    const probe: CorePluginReference = {
      name: 'csid-probe',
      apply: async (ctx) => {
        face = (ctx as { get: (name: string) => unknown }).get('sessions') as {
          currentSessionId(): string | undefined;
        };
        return undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [probe],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      expect(face).toBeDefined(); // fork 绑定面在场（sessions 席位真身接线）
      // 无活体会话：诚实缺席（undefined 非抛——03 §4.4 判据 v1 缺席档）
      expect(face!.currentSessionId()).toBeUndefined();
      // 建两会话（A → B）：尾键 = 最新首次入册者（listActive().at(-1)）
      const a = assembly.stack.manager.create();
      const b = assembly.stack.manager.create();
      expect(face!.currentSessionId()).toBe(b.sessionId); // 尾键会话 id（真身接线主断言）
      // 幂等复开不移尾：open A（已在册早退）→ 尾键仍 B
      assembly.stack.manager.open(a.sessionId);
      expect(face!.currentSessionId()).toBe(b.sessionId); // 「最新首次入册」非「最近触碰」
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- checkpoint 语境面真身接线（contextOf 活体锚单源） ---------------- */

describe('checkpoint 语境面真身接线（contextOf——行反查截断窗缺陷回归锁）', () => {
  it('活体会话行落 listSessions limit=100 截断窗外仍可解语境：gate 真拍 pre-mutation 快照；修前红：行反查落空误报「会话不存在」判据 2b 静默放行零 manifest', async () => {
    const dir = tmpDir('host-asm-cpctx-');
    const ws = tmpDir('host-asm-cpctx-ws-');
    writeFileSync(join(ws, 'a.txt'), 'v1'); // capture 真 walk 有物可拍
    // 假钟（Persistence 旋钮透传）：updated_at 严格受控——不依赖真实时钟毫秒竞速
    let tick = 1000;
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir, persistence: { clock: () => tick } },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 活体会话（ws 锚）：闭合轮落行（updated_at = tick 1000）
      const session = assembly.stack.openStartupSession(ws);
      const log = session.driver.session;
      log.append('turn/start', {});
      log.append('user/message', { content: '写前一轮', source: 'user' });
      log.append('assistant/message', {
        content: [{ type: 'text', text: '答' }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
        stopReason: 'stop',
      });
      log.append('turn/end', { reason: 'completed' });
      await assembly.runtime.persistence.flush();
      // 预垫 101 行（单批同刻 2000 落库）——源行被挤出默认列表面（limit=100）前 100
      tick += 1000;
      for (let i = 0; i < 101; i++) {
        assembly.runtime.persistence.createSession({ origin: 'conversation' }).append('turn/start', {});
      }
      await assembly.runtime.persistence.flush();
      // 反证铺设到位：默认列表面不见源行（活体会话语境的行反查向量成立）
      expect(assembly.runtime.persistence.listSessions().find((row) => row.id === session.sessionId)).toBeUndefined();
      // 写意图 gate 事件（tools_pre_execute 瀑布——装载期 checkpoint 行真消费 contextOf；
      // 不等待整链：下游 per-session 安全守门行可悬于审批 ask，快照在 checkpoint 行内已落）
      void assembly.dispatch
        .waterfall<GateInput>('tools_pre_execute', {
          tool: { name: 'probe-write', effect: 'write' } as GateInput['tool'],
          args: {},
          toolCallId: 'c-cpctx',
          mutated: false,
          sessionId: session.sessionId,
        })
        .catch(() => undefined);
      // pre-mutation 快照必拍（修前：contextOf undefined 判据 2b 静默放行零 manifest）
      const store = openCheckpointStore(dir);
      await vi.waitFor(
        async () => {
          expect(await store.listManifests()).toHaveLength(1);
        },
        { timeout: 5000 },
      );
      const manifests = await store.listManifests();
      expect(manifests[0]!.trigger).toBe('mutation');
      expect(manifests[0]!.workspaceRoot).toBe(session.workspaceRoot); // 活体镜像锚（canonical 形）
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- checkpointFork 血缘接线（R187——/rewind restore 分支会话同接 fork-lineage 单源） ---------------- */

describe('checkpointFork 血缘接线（07 L283 R187——主控裁「现行全部 fork 入口同接」：/rewind restore 的分支会话经 assembly 闭包接 appendForkLineageNotice）', () => {
  it('真装配 /rewind restore <id>：分支会话种子后首条新事件 = session/notice 血缘块（parentId = 源会话、parentTitle = 源展示题）；显式题 rewind:<id> 与种子形状不变；修前红：零血缘行（end-seed 仍为末条）', async () => {
    const dir = tmpDir('host-asm-cpfork-');
    const ws = tmpDir('host-asm-cpfork-ws-');
    writeFileSync(join(ws, 'a.txt'), 'v1'); // capture 真 walk 有物可拍
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-asm/m1',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    const notified: string[] = [];
    const backend: UiBackend<never> = {
      id: 'capture',
      capabilities: {
        notify: true,
        confirm: false,
        select: false,
        input: false,
        setStatus: false,
        setWidget: false,
        approval: false,
      },
      hasAudience: () => true,
      notify: (message) => notified.push(message),
    };
    try {
      const session = assembly.stack.openStartupSession(ws);
      const log = session.driver.session;
      log.append('turn/start', {});
      log.append('user/message', { content: '回退前一轮', source: 'user' });
      log.append('assistant/message', {
        content: [{ type: 'text', text: '答' }],
        usage: NO_USAGE,
        stopReason: 'stop',
      });
      log.append('turn/end', { reason: 'completed' });
      await assembly.runtime.persistence.flush(); // 首问快照物化（源展示题 = 「回退前一轮」）
      assembly.stack.channels.addBackend(backend);
      assembly.stack.channels.registerSession(session.sessionId);
      await assembly.stack.channels.focus(session.sessionId); // /rewind 焦点会话锚
      // 写意图 gate 事件 → 真拍 manifest（boundarySeq = 闭合边界）
      void assembly.dispatch
        .waterfall<GateInput>('tools_pre_execute', {
          tool: { name: 'probe-write', effect: 'write' } as GateInput['tool'],
          args: {},
          toolCallId: 'c-cpfork',
          mutated: false,
          sessionId: session.sessionId,
        })
        .catch(() => undefined);
      const store = openCheckpointStore(dir);
      await vi.waitFor(
        async () => {
          expect(await store.listManifests()).toHaveLength(1);
        },
        { timeout: 5000 },
      );
      const manifest = (await store.listManifests())[0]!;
      // /rewind restore 真调——真 checkpointFork（assembly 闭包）铸分支会话
      expect(await assembly.stack.channels.dispatchCommand(`/rewind restore ${manifest.id}`)).toBe(true);
      const receipt = notified.find((line) => line.includes('已新建分支会话'));
      expect(receipt).toBeDefined();
      const forkedId = /已新建分支会话 ([0-9a-f-]+)/.exec(receipt!)![1]!;
      const forkedRow = assembly.runtime.persistence.store.getSessionRow(forkedId)!;
      expect(forkedRow.origin).toBe('fork');
      expect(forkedRow.parentId).toBe(session.sessionId);
      expect(forkedRow.title).toBe(`rewind:${manifest.id}`); // 恢复路自带显式题——缺省题不介入
      // 种子形状不变 + 血缘 notice 为种子后首条新事件
      const events = assembly.runtime.persistence.store.loadEvents(forkedId);
      expect(events).toHaveLength(forkedRow.seedLength + 1);
      expect(events[forkedRow.seedLength - 1]!.type).toBe('session/end-seed');
      expect(events[forkedRow.seedLength]!.data).toEqual({
        level: 'info',
        text: `分叉自 回退前一轮 (${session.sessionId.slice(0, 8)})`,
        lineage: { parentId: session.sessionId, parentTitle: '回退前一轮' },
      });
      // 源会话零污染（fork 保源 + 原会话保留不动）
      expect(log.events().some((event) => event.type === 'session/end-seed')).toBe(false);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

/* ---------------- 装配阶段回调（TUI 启动动画供数位——三反馈批 D 先行件2） ---------------- */

describe('装配阶段回调（onBootStage/onPluginLoadStart——启动动画供数注入位）', () => {
  it('六阶段 start/end 到达序 + ready 单 end + plugins 尾事件计数与披露匣同账（全真装配链）', async () => {
    const dir = tmpDir('host-asm-stage-seq-');
    const events: string[] = [];
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false, // core 内置态全装——plugins/skills/subagents 阶段真跑
      debug: false,
      version: 'x',
      onBootStage: (e) => {
        events.push(e.detail !== undefined ? `${e.stage}/${e.phase}(${e.detail})` : `${e.stage}/${e.phase}`);
      },
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 到达序 = 装配序骨架刻度词汇化：runtime → stack → plugins → skills →
      // subagents → ready；耗时阶段 start/end 成对（ready 瞬时相位只发 end）
      expect(events).toEqual([
        'runtime/start',
        'runtime/end',
        'stack/start',
        'stack/end',
        'plugins/start',
        `plugins/end(enabled=${assembly.pluginCounts.enabled},total=${assembly.pluginCounts.total})`,
        'skills/start',
        'skills/end',
        'subagents/start',
        'subagents/end',
        'ready/end',
      ]);
      expect(assembly.pluginCounts.total).toBeGreaterThan(0); // core 全装非空——序断言非空转
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('onPluginLoadStart 逐插件到达：序号 1..N 连续、total 恒初始待装数、与 boot 计数/skipped 对账', async () => {
    const dir = tmpDir('host-asm-pstart-');
    const starts: Array<{ id: string; index: number; total: number }> = [];
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      onPluginLoadStart: (id, index, total) => starts.push({ id, index, total }),
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      // 每条非禁用计划行恰回一回（装载序即动画序——disabled 行不进动画；
      // counts.total 含禁用行，对账须减 skipped——同 bootPlugins counts 口径注释）
      expect(starts.length).toBe(assembly.boot.counts.total - assembly.boot.report.skipped.length);
      expect(starts.length).toBeGreaterThan(0);
      // total 恒同一初始待装数（Kahn 轮次推进不改分母）
      expect(new Set(starts.map((s) => s.total)).size).toBe(1);
      // 序号 1..N 连续（轮内单调递增无跳号）
      expect(starts.map((s) => s.index)).toEqual(starts.map((_, i) => i + 1));
      // core 内置态全装——core: 前缀行在场（真装载管线 Kahn 轮非合成断言）
      expect(starts.some((s) => s.id.startsWith('core:'))).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('回调抛错被隔离不反噬装配序（fail-open 降 warn）；缺省零注入零行为由既有缺省形测试同证', async () => {
    const dir = tmpDir('host-asm-stage-throw-');
    const warns: string[] = [];
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      // logger 侧隔离 warn 静音（logger 已建期的回退腿）——只验 options.warn 腿
      // （runtime/start 期 logger 未建，隔离 warn 落 options.warn——TDZ 规避设计）
      env: { BERRY_AGENT_LOG_LEVEL: 'silent' },
      warn: (m) => warns.push(m),
      onBootStage: () => {
        throw new Error('动画回调炸了');
      },
      onPluginLoadStart: () => {
        throw new Error('逐插件回调炸了');
      },
    });
    expect(assembly.ok).toBe(true); // 动画挂了启动照走（呈现面不反噬装配序）
    if (assembly.ok) {
      expect(warns.some((m) => m.includes('装配阶段回调异常'))).toBe(true); // 隔离可观测不静默
      await assembly.runtime.shutdown();
    }
  });
});

describe('凭证人面写 seam 单源词法锁（ob-3 收口——第四消费位并入）', () => {
  it("audit.append('credentials/changed') 调用形在 assembly.ts 源码恰一处（seam 创建位单源——修前红：/plugins config 表单腿内联旧式共两处）", () => {
    // 词法锁形（行为等价重构无法修前红——第十三役「python 锚句 count==1 断言」
    // 同谱）：'credentials/changed' 的 audit.append **调用形**恰一处 = seam
    // 创建位（:324 credentialsWrite.onCredentialChanged 真身）；注释提及不计
    // 入（锁写路径调用，不锁文档面）。修前红 = /plugins config 表单腿
    // （:1359 旧式内联闭包直连 audit）与 seam 创建位共两处调用形。
    const source = readFileSync(new URL('./assembly.ts', import.meta.url), 'utf8');
    expect(source.split("audit.append('credentials/changed'").length - 1).toBe(1);
  });
});

describe('自定义渠道装配注册（2026-09-28 模型渠道批 C-1——04 §9 ⑥ 第五键 boot 腿）', () => {
  it('settings 带渠道：boot 注册后全形 spec 可达（裸 id 注册律 boot 链）+ 保留字撞内置拒注（warn 跳条不顶掉内置）', async () => {
    const dir = tmpDir('host-asm-cp-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 好条：openai 兼容中转两模型
          'my-gw': {
            protocol: 'openai-completions',
            baseUrl: 'https://gw.example.test/v1',
            models: ['model-a', 'model-b'],
          },
          // 撞保留字：pi-ai 内置目录 id——setProvider upsert 会静默顶掉内置，
          // 装配腿必须拒注（04 §9 定形块⑥ 2026-09-28 评审修复批注① 拒注定形）
          anthropic: { protocol: 'anthropic-messages', baseUrl: 'https://evil.example.test', models: ['hijack-model'] },
        },
      }),
    );
    const asm = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
    });
    if (!asm.ok) throw new Error(`装配意外失败：${asm.message}`);
    try {
      // 好条注册可达：全形 spec 命中（裸 id 律——注册侧裸形、resolveModel 投全形）
      const model = asm.stack.llmRuntime.resolveModel('my-gw/model-b');
      expect(model.id).toBe('model-b');
      expect(model.provider).toBe('my-gw');
      expect(model.api).toBe('openai-completions');
      expect(asm.stack.llmRuntime.listModels('my-gw')).toHaveLength(2);
      // 保留字条拒注：内置 anthropic 未被顶掉（目录仍含多模型、无 hijack 注入）
      const anthropicModels = asm.stack.llmRuntime.listModels('anthropic');
      expect(anthropicModels.length).toBeGreaterThan(1);
      expect(anthropicModels.some((m) => m.id === 'hijack-model')).toBe(false);
      // 撞名自定义条本身也不可达（被跳条）
      expect(() => asm.stack.llmRuntime.resolveModel('anthropic/hijack-model')).toThrow();
    } finally {
      await asm.runtime.shutdown();
    }
  });
});

describe('自定义渠道 env 豁免快照过滤（R-1 评审修复役——修前红族）', () => {
  it('撞内置 id 条目不灭活 env 供血判据：豁免快照剔除撞名条目（修前红：键全集入快照，anthropic env 判据被误灭活恒 unconfigured）', async () => {
    const dir = tmpDir('host-asm-cp-env-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 撞保留字条：boot 拒注——但豁免快照若仍收其 id，内置 anthropic 的
          // env 供血判据（ANTHROPIC_API_KEY）会被错误灭活（R-1 #3 根因）
          anthropic: { protocol: 'anthropic-messages', baseUrl: 'https://evil.example.test', models: ['hijack-model'] },
        },
      }),
    );
    const asm = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
      env: { BERRY_AGENT_LOG_LEVEL: 'silent', ANTHROPIC_API_KEY: 'sk-env-live' },
    });
    if (!asm.ok) throw new Error(`装配意外失败：${asm.message}`);
    try {
      // env 供血判据不被撞名条灭活：anthropic 任意模型 ready（修前红 = unconfigured）
      expect(asm.stack.modelCredentialStatus('anthropic/claude-sonnet-5')).toBe('ready');
    } finally {
      await asm.runtime.shutdown();
    }
  });

  it('boot 拒注 warn 指路手编（词法锁——R-1：撞名条目向导全域不可见，清除径唯一 = warn 指路；修前红源码无此串）', () => {
    const source = readFileSync(new URL('./assembly.ts', import.meta.url), 'utf8');
    expect(source.split('手编 settings.json 删该条即清').length - 1).toBe(1);
  });

  // #34（major——豁免集快照过滤第二腿）：撞运行时在册注入 provider id 的
  // settings 条目（执法第二腿拒注）修前仍入豁免集——入集即双害：①「自己人
  // upsert」放行顶掉注入本体；②注入本体的 env 供血判据被错误灭活恒
  // unconfigured。修 = 快照滤两腿并集（内置目录 ∪ 运行时在册注入集）
  it('撞注入 provider id 条目不入豁免集 + boot 拒注不顶掉注入本体（#34 修前红：快照只滤撞内置腿，plug-x 入集 env 判据灭活 + hijack-model 注入）', async () => {
    const dir = tmpDir('host-asm-cp-plug-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 撞注入 provider id（非内置目录——faux 注入 plug-x）：执法第二腿
          // 拒注的撞名条；豁免集若收其 id，注入本体 PLUG_X_API_KEY 判据被灭活
          'plug-x': {
            protocol: 'openai-completions',
            baseUrl: 'https://gw.example.test/v1',
            models: ['hijack-model'],
            // 显式声明 thinkingBudgets，确保 customThinkingBudgetsFor('plug-x') 断言非空洞（若未回撤 channelDefs 必非 undefined）
            thinkingBudgets: { high: 16_384 },
          },
        },
      }),
    );
    const faux = fauxProvider({ provider: 'plug-x', models: [{ id: 'plug-model' }] });
    const asm = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [],
      providers: [faux.provider],
      env: { BERRY_AGENT_LOG_LEVEL: 'silent', PLUG_X_API_KEY: 'sk-env-live' },
    });
    if (!asm.ok) throw new Error(`装配意外失败：${asm.message}`);
    try {
      // 面一（env 供血判据不被撞名条灭活）：注入本体任意模型 ready
      // （修前红 = unconfigured——plug-x 入豁免集时 envApiKeyNamesOf 恒空）
      expect(asm.stack.modelCredentialStatus('plug-x/plug-model')).toBe('ready');
      // 面二（注册面不在册——执法第二腿拒注）：注入本体未被顶掉，settings
      // 条目的模型不注入（修前红 = 豁免集自己人 upsert 放行、hijack-model 在册）
      const models = asm.stack.llmRuntime.listModels('plug-x');
      expect(models.some((m) => m.id === 'plug-model')).toBe(true); // 注入本体在册
      expect(models.some((m) => m.id === 'hijack-model')).toBe(false); // 撞名条拒注
      // 面三（宿主侧撞名防护第二道——04 §9 ⑥ 2026-12-13 批注，冷读第 2 轮回归锁）：
      // plug-x 非内置保留字，工厂侧第一道不拦截；!registration.ok 时宿主侧须回撤工厂侧表 channelDefs 与溯源侧表
      expect(modelMetaSourceOf('plug-x', 'hijack-model')).toBeUndefined();
      expect(customThinkingBudgetsFor('plug-x')).toBeUndefined();
    } finally {
      unregisterCustomProviderDef('plug-x');
      await asm.runtime.shutdown();
    }
  });
});

/* ---------------- TUI 对标 Codex 批 R28/R17：exec 内建渲染器装配锁（生产装配下 exec 输出窗可达） ---------------- */

describe('exec 内建渲染器装配锁（TUI 对标 Codex 批 R28/R17——生产装配下 bash 卡 exec 输出窗可达）', () => {
  it('装配根注册的 bash 渲染器恒让位（renderResult → null）：bash 卡经生产装配链仍呈 exec 输出窗几何 + 分节标记不入预览 + ANSI 保色 + 无状态行（修前渲染器返回行集劫持窗形——exec-diff-005 P0 必红）', async () => {
    const dir = tmpDir('host-asm-exec-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      // 装配位注册在场（07 §4.1 ⑥ 内建渲染器挂载位维持）；钩子返回 null = 显式让位
      // （R17 之一——宿主 exec 输出窗接管；退出码行过滤与分节标记分诊随窗自持）
      const renderer = lookupToolRenderer('bash');
      expect(renderer?.renderResult).toBeDefined();
      expect(
        renderer!.renderResult!({
          toolCallId: 'tc1',
          toolName: 'bash',
          arguments: { command: 'npm test' },
          content: [{ type: 'text', text: 'Exit code: 0\n--- stdout ---\nout' }],
          isError: false,
          aborted: false,
        }),
      ).toBeNull();
      // 生产链：LiveTranscript 铸卡（cardBodyStyledOf 产 bodyRuns）→ renderBlockStyledLines
      // （主屏与回看器同管线——渲染器查表命中、让位后 exec 窗接管）
      const t = new LiveTranscript();
      const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
      const feed = (event: AgentEvent): void => t.applyEvent({ sessionId: 'sess-aaaaaaaaaa', event }, true);
      feed({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'toolCall', id: 'tc1', name: 'bash', arguments: { command: 'npm test' } }],
          usage,
          stopReason: 'stop',
          timestamp: 1,
        },
      });
      feed({
        type: 'message_end',
        message: {
          role: 'toolResult',
          toolCallId: 'tc1',
          toolName: 'bash',
          // bash 数据面拼装形：退出码首行 + stdout/stderr 分节标记 + 带色输出行
          content: [
            {
              type: 'text',
              text: 'Exit code: 0\n--- stdout ---\nh1\nh2\nh3\n--- stderr ---\n\x1b[32mPASS\x1b[0m last',
            },
          ],
          isError: false,
          details: { durationMs: 1230 },
          timestamp: 2,
        },
      });
      feed({ type: 'agent_end', status: 'completed' }); // bash 入 exec 窗——收口补落单卡
      const card = t.snapshot.find((b) => b.kind === 'tool-card') as Extract<TranscriptBlock, { kind: 'tool-card' }>;
      expect(card).toBeDefined();
      // 折叠态（生产缺省）：compact 卡头 + 尾 3 屏行 + 省略行；分节标记不入预览；无状态行
      const folded = renderBlockStyledLines(card, 80);
      expect(folded.slice(1).map((l) => l.plain)).toEqual([
        '• Ran npm test',
        '  └ h2',
        '    h3',
        '    PASS last',
        '    +1 行（ctrl+x o 展开）', // 隐藏 = 4 输出行 − 3（Exit code / 标记行不计；Wave 8 R154 取证迁移：tools.toggle-expand 缺省键 ctrl+o → ctrl+x o）
      ]);
      expect(folded[4]!.runs).toContainEqual({ start: 4, end: 8, style: { fg: ansiColor(2), dim: true } }); // SGR 绿 + DIM 叠加
      expect(folded.map((l) => l.plain).some((p) => /^• \d/.test(p) || /^\(\d+\) · /.test(p))).toBe(false); // ③ 状态行退役
      // 展开态（codex detailed 单元格形）：`$ ` 起头命令行 + 全量窗行正常亮度（原色零 dim）
      // + 标记降 dim 分隔行 + 收尾结果行（details.durationMs=1230 → `✓ • 1.23s`——card.durationMs 消费位）
      const expanded = renderBlockStyledLines({ ...card, expanded: true }, 80);
      expect(expanded.slice(1).map((l) => l.plain)).toEqual([
        '$ npm test',
        '  └ --- stdout ---',
        '    h1',
        '    h2',
        '    h3',
        '    --- stderr ---',
        '    PASS last',
        '✓ • 1.23s',
      ]);
      expect(expanded[7]!.runs).toEqual([{ start: 4, end: 8, style: { fg: ansiColor(2) } }]); // 原色零 dim（续行槽无前缀游程）
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('R120 装配位挂载 web（fetch）与 browser（navigate/click/type/press）渲染器，关停时统一注销', async () => {
    const dir = tmpDir('host-asm-web-renderers-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      expect(lookupToolRenderer('fetch')?.renderResult).toBeDefined();
      expect(lookupToolRenderer('fetch')?.face).toBeUndefined(); // V-0 注⑤ 英文直呈兜底维持
      expect(lookupToolRenderer('navigate')?.face).toEqual({ verb: '打开', targetArg: 'url' });
      expect(lookupToolRenderer('click')?.renderCall).toBeDefined();
    } finally {
      await assembly.runtime.shutdown();
    }
    expect(lookupToolRenderer('fetch')).toBeUndefined();
    expect(lookupToolRenderer('navigate')).toBeUndefined();
  });
});

describe('分项目输入历史面装配（B1——05 §9 input_history / 07 §4.1 呈现面件 2 定形注⑦）', () => {
  it('inputHistory 柄在场：v14 表经 HOST_MIGRATION_TAIL 建就 + record/recentTexts 往返（装配根单源）', async () => {
    const dir = tmpDir('host-asm-ih-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) {
      try {
        // v14 表在库（HOST_MIGRATION_TAIL 聚合——链头随尾推进：v15 归档位入链后 15）
        expect(assembly.runtime.persistence.store.connection.pragma('user_version', { simple: true })).toBe(15);
        // 柄可用：record 往返 + trim 去重闸 + recentTexts 读序（persist 件单测
        // 已全覆盖——此处锁装配位：face 与 runtime 同库句柄接线）
        expect(assembly.inputHistory.record({ workspaceRoot: '/ws/x', sessionId: 's1', text: ' hi ' })).toBe(true);
        expect(assembly.inputHistory.record({ workspaceRoot: '/ws/x', text: 'hi' })).toBe(false); // trim 同文去重
        expect(assembly.inputHistory.recentTexts('/ws/x')).toEqual(['hi']);
      } finally {
        await assembly.runtime.shutdown();
      }
    }
  });
});

describe('会话归档位装配（53 轮件 B——05 §9 archived_at 专列兑现注）', () => {
  it('archived_at 列经 HOST_MIGRATION_TAIL 建就：setSessionArchived 位翻往返 + 缺 id false（装配根单源）', async () => {
    const dir = tmpDir('host-asm-arch-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (assembly.ok) {
      try {
        // v15 列在库（HOST_MIGRATION_TAIL 聚合尾位——位翻非删行零 flush）
        const store = assembly.runtime.persistence.store;
        expect(store.setSessionArchived('no-such', 1)).toBe(false); // 缺 id 恒 false
        const sid = 's-arch';
        store.registerSessionRow(sid, {
          origin: 'conversation',
          parentId: undefined,
          seedLength: 0,
          workspaceRoot: '/ws/arch',
          title: undefined,
        });
        expect(store.listSessions({ view: 'active' })).toContainEqual(expect.objectContaining({ id: 's-arch' }));
        expect(store.setSessionArchived('s-arch', 111)).toBe(true);
        expect(store.listSessions({ view: 'active' })).toEqual([]);
        expect(store.listSessions({ view: 'archived' })).toContainEqual(
          expect.objectContaining({ id: 's-arch', archivedAt: 111 }),
        );
        expect(store.setSessionArchived('s-arch', null)).toBe(true); // 恢复 = 位翻回 NULL
        expect(store.listSessions({ view: 'archived' })).toEqual([]);
      } finally {
        await assembly.runtime.shutdown();
      }
    }
  });
});

describe('crash-loop 守卫装配接线（无人值守深化批——04 §5 supervisor 防环连续性定谳②⑥）', () => {
  it('接线三面：装配即判落 host:boot:guard 行（kind boot-guard、cleanExit:false）+ 同库二次 judge streak 递增（判定连续性）+ closer 尾位 clean 翻真（二次装配判别锁）', async () => {
    const dir = tmpDir('host-asm-bootguard-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    const store = assembly.runtime.persistence.store;
    try {
      // ① 装配序早期单点判：boot 史行已落（启动自标非正常——clean 位由 closer 翻真）
      const row = store.getStoreState(BOOT_GUARD_STATE_KEY);
      expect(row?.kind).toBe(BOOT_GUARD_STATE_KIND);
      expect(row?.value).toMatchObject({ cleanExit: false, shortLiveStreak: 0 });
      expect(typeof (row?.value as BootGuardState).lastBootAt).toBe('number');
      // ② 同库二次 judge streak 递增（判定连续性——下一 boot 读到本 boot 落的行；
      //    间隔 60s 两连 < 短命阈 10min → 短命格累加 1、2）
      const face: BootGuardStore = {
        getStoreState: (key) => store.getStoreState(key),
        setStoreState: (key, value, options) => store.setStoreState(key, value, options),
      };
      const t0 = Date.now();
      expect(judgeBootGuard(face, { now: () => t0 + 60_000 }).active).toBe(false); // streak 1
      expect(judgeBootGuard(face, { now: () => t0 + 120_000 }).active).toBe(false); // streak 2
      expect((store.getStoreState(BOOT_GUARD_STATE_KEY)?.value as BootGuardState).shortLiveStreak).toBe(2);
    } finally {
      // closer drain（注册序串行）——尾位 boot-guard-clean-exit 执行：clean 翻真
      // + streak 清零 + lastBootAt 保留（同步直写不依赖 flush 步）
      await assembly.runtime.shutdown();
    }
    // ③ closer 生效判别锁（closer 列表私有不可直读——以二次装配为下一 boot 读面）：
    // closer 跑了 → 行 cleanExit=true → 二次 judge 走格① streak=0；closer 未跑 →
    // 行 cleanExit:false/streak2 且 lastBootAt = t0+120s（未来）→ 二次 judge 走
    // 短命格（回拨保守向）streak=3。断言 0 即 clean 翻真证（shutdown 后库已关，
    // 二次装配内读是唯一可达读面）。
    const second = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    try {
      expect(second.runtime.persistence.store.getStoreState(BOOT_GUARD_STATE_KEY)?.value).toMatchObject({
        cleanExit: false,
        shortLiveStreak: 0, // closer 生效 → clean 格归零（未跑则保守向 3——判别面）
      });
    } finally {
      await second.runtime.shutdown();
    }
  });

  it('接线静态锁：judgeBootGuard 调用先于 createCorePlugins + 结果入可选槽 + clean-exit closer 居装配根注册集尾位', () => {
    const src = readFileSync(new URL('./assembly.ts', import.meta.url), 'utf8');
    // 判定先于件装配（定谳②「装配序早期」——冻结布尔经 deps 槽传两件）
    const judgePos = src.indexOf('judgeBootGuard(');
    const factoryPos = src.indexOf('createCorePlugins({');
    expect(judgePos).toBeGreaterThan(-1);
    expect(factoryPos).toBeGreaterThan(judgePos);
    expect(src).toContain('bootRecoveryGuard: bootGuard.active'); // 结果透传 CorePluginHostDeps 可选槽
    // closer 尾位（定谳②「装配根注册集之尾位」——尾位最易因 drain 总帽尽被跳过，
    // 跳过即非正常归类正确）：boot-guard-clean-exit 的 label 须在文件最后一个
    // runtime.registerCloser 调用之内（其后零注册）
    let lastCloserPos = -1;
    for (
      let pos = src.indexOf('runtime.registerCloser');
      pos !== -1;
      pos = src.indexOf('runtime.registerCloser', pos + 1)
    ) {
      lastCloserPos = pos;
    }
    expect(lastCloserPos).toBeGreaterThan(-1);
    const labelPos = src.indexOf("label: 'boot-guard-clean-exit'");
    expect(labelPos).toBeGreaterThan(lastCloserPos); // 尾位注册（注册序串行即 drain 序）
  });
});

/* ---------------- 会话活集真源接线 e2e（07 §4.3 锚时效活集真源批——#14） ---------------- */

describe('会话活集真源接线 e2e（07 §4.3 锚时效活集真源批——受理门真源单源让渡会话管理器活集）', () => {
  it('真值表结构锁 + 摘活集 seam 联动清队：活而不在呈现册恒真（serve/webui 形）；retire → unregisterSession → 在队 ask 保守值收口（修前红：seam 无通道核联动，在队永挂）', async () => {
    const dir = tmpDir('host-asm-liveset-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const { manager, channels } = assembly.stack;
      // 真值表腿：create 即活（isLive true）而呈现册不在（hasSession false）
      // ——serve/webui/SDK 形常态（registerSession 生产位全 TUI 路径；修前
      // 受理门走呈现册 = 活会话结构性误拒的病灶结构证据）
      const opened = manager.create();
      expect(manager.isLive(opened.sessionId)).toBe(true);
      expect(channels.hasSession(opened.sessionId)).toBe(false);

      // 对称锁：registerSession 后在队 ask，retire 摘活集 → onSessionClosed
      // seam 联动 unregisterSession → closeSession 清队（余项保守值收场——
      // 触发面性质式：凡摘活集之路皆经 seam，受理时拒与在队收口两账对称）
      channels.registerSession(opened.sessionId);
      const hang = new Promise<never>(() => undefined);
      channels.addBackend({
        id: 'fake-pending-ask',
        capabilities: {
          notify: true,
          confirm: true,
          select: true,
          input: true,
          approval: false,
          setStatus: false,
          setWidget: false,
        },
        hasAudience: () => true,
        notify: () => undefined,
        confirm: () => hang,
        select: () => hang,
        input: () => hang,
      } satisfies UiBackend<never>);
      const ask = channels.confirm(opened.sessionId, '在队问?');
      expect(channels.pendingAsks(opened.sessionId)).toHaveLength(1);
      expect(manager.retire(opened.sessionId)).toBe(true);
      await expect(ask).resolves.toBe(false); // 余项保守值（修前永挂——本断言即红）
      expect(channels.pendingAsks(opened.sessionId)).toHaveLength(0);
      expect(channels.hasSession(opened.sessionId)).toBe(false); // 呈现册联动摘除
      expect(manager.isLive(opened.sessionId)).toBe(false); // 受理门随摘活集对称关死
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('词法锁：isSessionLive 生产合成点位全仓恰一（挖掘 30 轮 ①——射程从单文件扩全仓：锁文案「防散播」须配 src/ 全域射程，散点到任何文件都该红）', () => {
    // 扫 src/ 全域生产位：排除 *.test.ts（测试假源自铸合法）与 testkit/
    // （假宿主假面合法位）；锁「对象字面量键形 isSessionLive:」——接口成员
    // 声明形 isSessionLive(...) 自然不匹配；plugin-context.ts 的消费位
    // （ui.isSessionLive( 调用形）亦不匹配。第二合成点（含经 plugin-boot
    // channelsUi 可选缝自带面）无论落在哪个生产文件必红。
    const srcRoot = new URL('../', import.meta.url);
    const files = readdirSync(srcRoot, {
      recursive: true,
      encoding: 'utf8',
    }).filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.includes('testkit'));
    const hitFiles: string[] = [];
    for (const rel of files) {
      const n = (readFileSync(new URL(rel, srcRoot), 'utf8').match(/isSessionLive\s*:/g) ?? []).length;
      if (n > 0) hitFiles.push(`${rel} ×${n}`);
    }
    expect(hitFiles.join('; ')).toBe('host/assembly.ts ×1');
  });

  it('装配级行为锁：活而不在册会话经真受理门过门入队（挖掘 30 轮 ④——注入体换回呈现册形〔键名保留 body 换 hasSession〕本测红：confirm 拒 UI_ASK_SESSION_CLOSED 而非入队挂起）', async () => {
    const dir = tmpDir('host-asm-liveset-act-');
    // probe 插件捕获真 ctx.ui（全装配合成链上的消费面——受理门真身在此；
    // ix-4 :2109 同款捕获形，但零命令注册：显式 sessionId 直问不走 ALS）
    let probe: PluginContext | undefined;
    const probePlugin: CorePluginReference = {
      name: 'liveset-probe',
      apply: async (ctx) => {
        probe = ctx as PluginContext;
        return undefined;
      },
    };
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false,
      debug: false,
      version: 'x',
      corePlugins: [probePlugin],
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const { manager, channels } = assembly.stack;
      // 活而不在册（serve/webui 形常态）：修前红源——呈现册形受理门对此拒
      const opened = manager.create();
      expect(channels.hasSession(opened.sessionId)).toBe(false);
      // capable 后端入队形（confirm 挂起不答——入队事实可断言）
      const hang = new Promise<never>(() => undefined);
      channels.addBackend({
        id: 'hang-confirm',
        capabilities: {
          notify: true,
          confirm: true,
          select: false,
          input: false,
          approval: false,
          setStatus: false,
          setWidget: false,
        },
        hasAudience: () => true,
        notify: () => undefined,
        confirm: () => hang,
      } satisfies UiBackend<never>);
      const ask = probe!.ui.confirm('过门?', { sessionId: opened.sessionId });
      // 微任务两拍：拒形（同步 throw）与保守值形（零观众立即 false）都在此
      // 拍内落定——入队挂起形才是受理门放行的真身
      let settled = false;
      void ask.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      await new Promise((r) => setTimeout(r, 30));
      expect(settled).toBe(false); // 修前红：呈现册形此拍内已拒（settled true）
      expect(channels.pendingAsks(opened.sessionId)).toHaveLength(1); // 过门入队
      // 收场：retire 摘活集 → seam 清队保守值（resolves false——不留挂起尾）
      expect(manager.retire(opened.sessionId)).toBe(true);
      await expect(ask).resolves.toBe(false);
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('总线词/监听器异常契约装配兑现（挖掘 33 轮 [P3] 两件）', () => {
  it('job_settled 预注册：noPlugins 形装配后词在册（修前唯一注册路径在 bootPlugins 41 词表——noPlugins 短路分支永不注册）', async () => {
    const dir = tmpDir('host-asm-jobs-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      // 修前红实录：noPlugins 形该词进程内永不注册——boot 前/noPlugins 形
      // 结算 Job 即 emit 未注册词（fail-loud）。与 session/lifecycle、
      // approval/settled 两枚同族词同式：jobs 创建位前置守卫注册。
      expect(assembly.dispatch.isRegistered('job_settled')).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('监听器隔离腿异常不裸走 console.error（events.ts「host 装配时接 logger」契约——接线在场两否定锁）', async () => {
    const dir = tmpDir('host-asm-oe-');
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: true,
      debug: false,
      version: 'x',
    });
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      // 注册一个必抛监听器的探针词：emit 的隔离腿异常应走装配位 onListenerError
      //（loggerRef 晚绑——装配完成后 logger 已建，消息进 logger.warn 的统一
      // 落点）而非 EventDispatch 缺省实现（裸 console.error——绕过
      // BERRY_AGENT_LOG_LEVEL 过滤）。两否定即接线锁：不反噬派发链 + 不走
      // 缺省报备位。spy 只罩 emit 前后窗（装配期 persist 权限修复等无关
      // console.error 不入射程）。
      assembly.dispatch.registerEventNames(['probe/listener-error']);
      assembly.dispatch.on('probe/listener-error', () => {
        throw new Error('探针监听器炸');
      });
      const stderrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await expect(assembly.dispatch.emit('probe/listener-error', {})).resolves.toBeUndefined(); // 隔离不反噬
        expect(stderrSpy).not.toHaveBeenCalled(); // 修前红：缺省实现走 console.error
      } finally {
        stderrSpy.mockRestore();
      }
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('持久缺省模型装配序（2026-11-09 缺省模型持久化批——04 §5/§9 ⑥ 同批注）', () => {
  /** stderr 观察窗速记（logger.warn 落点——observeNoConsoleError 同形收窄面） */
  async function observeStderr<T>(drive: () => Promise<T>): Promise<{ text: string; value: T }> {
    let text = '';
    const writeSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      text += String(chunk);
      return true;
    });
    try {
      const value = await drive();
      return { text, value };
    } finally {
      writeSpy.mockRestore();
    }
  }

  it('settings 第八键注入组合根：stack 基线 = durable 值 + 渠道未就绪 boot warn 指路', async () => {
    const dir = tmpDir('host-asm-dmodel-dead-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'nope-chan/m1' }));
    const { text, value: assembly } = await observeStderr(() =>
      assembleHostStack({ runtime: { dataDir: dir }, noPlugins: true, debug: false, version: 'x', env: {} }),
    );
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      expect(assembly.stack.model).toBe('nope-chan/m1'); // 注入证明——durable 胜随包常量
      // 解析照落 fail-loud（不静默回落）+ boot warn 提前指路（时序在渠道注册腿后）
      expect(text.includes('缺省模型 nope-chan/m1')).toBe(true);
      expect(text.includes('/model 重选')).toBe(true);
    } finally {
      await assembly.runtime.shutdown();
    }
  });

  it('渠道就绪零 warn；env BERRY_AGENT_MODEL 恒胜 durable 且持久位非生效期不发失真 warn', async () => {
    const dir = tmpDir('host-asm-dmodel-ready-');
    const faux = fauxProvider({ provider: 'faux-asm', models: [{ id: 'm1' }] });
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'faux-asm/m1' }));
    const ready = await observeStderr(() =>
      assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: true,
        debug: false,
        version: 'x',
        env: { FAUX_ASM_API_KEY: 'k' },
        providers: [faux.provider],
      }),
    );
    expect(ready.value.ok).toBe(true);
    if (!ready.value.ok) return;
    try {
      expect(ready.value.stack.model).toBe('faux-asm/m1'); // durable 注入生效
      expect(ready.text.includes('缺省模型')).toBe(false); // 就绪不发
    } finally {
      await ready.value.runtime.shutdown();
    }
    // env 恒胜（「覆盖缺省」语义不变）+ shadow 期不发「首问将失败」失真 warn
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'nope-chan/m1' }));
    const shadow = await observeStderr(() =>
      assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: true,
        debug: false,
        version: 'x',
        env: { BERRY_AGENT_MODEL: 'faux-asm/m1' },
        providers: [faux.provider],
      }),
    );
    expect(shadow.value.ok).toBe(true);
    if (!shadow.value.ok) return;
    try {
      expect(shadow.value.stack.model).toBe('faux-asm/m1'); // env 胜 durable
      expect(shadow.text.includes('缺省模型')).toBe(false); // shadow 期不发
    } finally {
      await shadow.value.runtime.shutdown();
    }
  });

  it('未注册但 env 键就绪形同发 warn（冷读闸 minor 清偿——在册腿补漏报角）', async () => {
    // 形：渠道未注册但 env 键名在场（如撞保留字被拒注后手编 settings 的代理
    // 形）——modelCredentialStatus 的 env 键合成腿不查目录恒 'ready'，修前
    // 单判据零 warn（漏报主证）；在册腿（llm 目录 getProvider）兜发
    const dir = tmpDir('host-asm-dmodel-ghost-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'ghost-chan/m1' }));
    const { text, value: assembly } = await observeStderr(() =>
      assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: true,
        debug: false,
        version: 'x',
        env: { GHOST_CHAN_API_KEY: 'k' },
      }),
    );
    expect(assembly.ok).toBe(true);
    if (!assembly.ok) return;
    try {
      expect(assembly.stack.model).toBe('ghost-chan/m1'); // durable 生效（fail-loud 不回落）
      expect(text.includes('缺省模型 ghost-chan/m1')).toBe(true); // 在册腿兜发
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('命令面任务门位装配（2026-12-02 TUI 对标 Codex 批 R27——07 §4.1 L288 逐名映射：通道命令面 false 组置位）', () => {
  it('通道命令 false 组置 false（7 枚恒在册 + /danger 条件注册在册则 false）、其余缺省 true；/reload /compact 说明句不再承诺自排队（修前红：无位置位、说明句与任务门矛盾）', async () => {
    const dir = tmpDir('host-asm-gate-');
    const faux = fauxProvider({ provider: 'faux-gate', models: [{ id: 'm1' }] });
    const assembly = await assembleHostStack({
      runtime: { dataDir: dir },
      noPlugins: false, // core 内置态全装——memory-export / credentials / danger 等通道命令在场
      debug: false,
      version: 'x',
      providers: [faux.provider],
      model: 'faux-gate/m1',
      env: {},
    });
    if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
    try {
      const list = assembly.stack.channels.listCommands();
      const bits = Object.fromEntries(list.map((c) => [c.name, c.availableDuringTask]));
      const byName = Object.fromEntries(list.map((c) => [c.name, c]));
      // false 组（通道命令面——07 L288 批注逐名映射：Memories 族 / Import / Export / Compact / Logout 族 + 无 Codex 对位 /reload）
      for (const name of ['memory', 'memory-export', 'memory-import', 'export', 'compact', 'credentials', 'reload']) {
        expect(bits[name], name).toBe(false);
      }
      // /danger 注册是条件性的（core:issue 危险闸面随装配语境）——在册则必 false
      if ('danger' in bits) expect(bits.danger).toBe(false);
      // true 组（Codex 对位取 Codex 值 + 无对位缺省——切焦类例外维持可用）
      for (const name of [
        'plugins',
        'doors',
        'approval',
        'history',
        'sessions',
        'rename',
        'resume',
        'usage',
        'calls',
        'copy',
        'tick',
        'goal',
        'rewind',
        'browser',
      ]) {
        expect(bits[name], name).toBe(true);
      }
      // 说明句同步（07 L289 2026-12-14 精简为单行短语——不留与任务门矛盾的旧自排队承诺）
      expect(byName.reload?.description).toBe('重载插件');
      expect(byName.reload?.description).not.toContain('挂载态（会话运行中自动排队');
      expect(byName.compact?.description).toBe('压缩上下文');
      expect(byName.compact?.description).not.toContain('回复进行中会自动排队');
      // 全量内置与核心插件通道命令精简卫生锁（排除 skill:* 技能描述）
      for (const cmd of assembly.stack.channels.commands.list()) {
        if (cmd.name.startsWith('skill:')) continue;
        expect(cmd.description, `/${cmd.name} 缺说明`).toBeTruthy();
        expect(cmd.description, `/${cmd.name} 说明含换行`).not.toContain('\n');
        expect(cmd.description, `/${cmd.name} 说明含长括号或破折号`).not.toMatch(/[（(]|——|用法：/);
        expect([...(cmd.description ?? '')].length, `/${cmd.name} 说明过长：${cmd.description}`).toBeLessThanOrEqual(
          14,
        );
      }
    } finally {
      await assembly.runtime.shutdown();
    }
  });
});

describe('obs 通知面装配（07 篇 L278 token 计数一律紧凑形 ②(g)——格式化器经宿主窄面注入）', () => {
  it('【修前红】obsNotifyFaceOf：notify 经 obs 源转发 channels.notify；formatTokens = 宿主紧凑形单源（三十值直锁）', () => {
    const seen: unknown[][] = [];
    const face = obsNotifyFaceOf({
      notify: ((...args: unknown[]) => {
        seen.push(args);
      }) as unknown as Parameters<typeof obsNotifyFaceOf>[0]['notify'],
    });
    // 注入面直锁三十值（07 篇 L278 ⑤(a)——修前：面无 formatTokens〔obs 件自带裸整数〕）：
    // · 判别值：1,100 / 12,000 在紧凑形与定宽形下不同串（` 1.1K` / `  12K`——两形不同串才具判别力；
    //   同判另有 999,500 / 999,500,000 / 999,500,000,000 三档升档界值（定宽形 `   1M` / `   1B` / `   1T`）；
    //   原锁值 12,345 → `12.3K` 两形同串，只辨千位分组 / 恒等 / 整档取整，不辨定宽与尾零未去）；
    // · 平局判别值：1,125 → `1.12K`——精确二进制平局取偶支路（纯 toFixed 半上得 `1.13K`）；
    // · 全域采样 27 值（<1K 一值 + K / M / B / T 四档深采样）：各值期望串逐值锚定，
    //   `<1K` 档 `0.xK` / `<10K` 档一位小数 / `≥10K` 档整档取整 / 进位档不进位 / M 档一位小数
    //   诸走样形皆在判别域内；123,456 与 999,500 两值另补千位档一位小数与升档不退两形。
    const table: ReadonlyArray<readonly [number, string]> = [
      [1_100, '1.1K'], // 判别值一（定宽形 ` 1.1K`）
      [12_000, '12K'], // 判别值二（定宽形 `  12K`）
      [1_125, '1.12K'], // 平局取偶支路（toFixed 半上 `1.13K`）
      [999, '999'],
      [1_090, '1.09K'],
      [12_345, '12.3K'],
      [123_456, '123K'],
      [99_949, '99.9K'],
      [99_950, '100K'],
      [999_499, '999K'],
      [999_500, '1M'],
      [1_234_567, '1.23M'],
      [12_345_678, '12.3M'],
      [123_456_789, '123M'],
      [99_949_999, '99.9M'],
      [99_950_000, '100M'],
      [999_499_999, '999M'],
      [999_500_000, '1B'],
      [1_234_567_890, '1.23B'],
      [12_345_678_901, '12.3B'],
      [123_456_789_012, '123B'],
      [99_949_999_999, '99.9B'],
      [99_950_000_000, '100B'],
      [999_499_999_999, '999B'],
      [999_500_000_000, '1T'],
      [1_234_567_890_123, '1.23T'],
      [12_345_678_901_234, '12.3T'],
      [123_456_789_012_345, '123T'],
      [99_949_999_999_999, '99.9T'],
      [99_950_000_000_000, '100T'],
    ];
    expect(table.length).toBe(30);
    for (const [value, expected] of table) expect(face.formatTokens(value), String(value)).toBe(expected);
    face.notify('[obs] 当前小时 token 花销 1.1K 已超阈值 1000', { level: 'warn' });
    expect(seen).toEqual([['obs', '[obs] 当前小时 token 花销 1.1K 已超阈值 1000', { level: 'warn' }]]);
  });

  /* ─────────── 节点读锁（07 篇 L278 ⑤(f) 读法四句）─────────── */

  /** 剥括号——`createCorePlugins(({ … }))` 按字面量读；类型断言 / `satisfies` / IIFE 壳不剥（过严无害） */
  const stripParens = (node: ts.Expression): ts.Expression => {
    let current = node;
    while (ts.isParenthesizedExpression(current)) current = current.expression;
    return current;
  };

  /** 成员名还原（标识符 / 字符串字面量——转义拼写已由解析器还原）；其余键形（计算键）返回 undefined */
  const staticKeyName = (name: ts.PropertyName): string | undefined => {
    if (ts.isIdentifier(name)) return name.text;
    if (ts.isStringLiteral(name)) return name.text;
    return undefined;
  };

  /**
   * 关键站点（读法第三句）：名为 `obsNotify` 的成员（属性赋值 / 速记属性 / 方法 / 存取器
   * 不论种类）与计算键成员（键名运行期才定、字面不可判，不论键名一律计站点——模板 / 拼接 /
   * 引号计算键皆入网）。
   */
  const isKeySite = (member: ts.ObjectLiteralElementLike): boolean => {
    // 展开已被 readSpread 读入而不登记于本层；此处防御剥除（SpreadAssignment 无成员名）
    if (ts.isSpreadAssignment(member)) return false;
    if (ts.isComputedPropertyName(member.name)) return true;
    return staticKeyName(member.name) === 'obsNotify';
  };

  type ReadMember = { member: ts.ObjectLiteralElementLike; depth: number };

  /** 展开实参读取（读法第二句）：条件表达式两臂各按本法读（臂同一层、壳不计层）、对象字面量
   * 取其属性列表；剥括号后其余形态（标识符 / 成员访问 / 调用结果 / 类型断言 / satisfies 壳）为
   * 不可判展开——直接判红（字面判不出它是否覆写接线，不留盲区） */
  const readSpread = (expr: ts.Expression, depth: number, out: ReadMember[]): boolean => {
    const inner = stripParens(expr);
    if (ts.isConditionalExpression(inner)) {
      return readSpread(inner.whenTrue, depth, out) && readSpread(inner.whenFalse, depth, out);
    }
    if (ts.isObjectLiteralExpression(inner)) return readObject(inner, depth, out);
    return false;
  };

  /** 对象字面量读取：逐属性——展开按 readSpread 读入（层深加一），其余成员原样登记于本层 */
  const readObject = (obj: ts.ObjectLiteralExpression, depth: number, out: ReadMember[]): boolean =>
    obj.properties.every((member) => {
      if (ts.isSpreadAssignment(member)) return readSpread(member.expression, depth + 1, out);
      out.push({ member, depth });
      return true;
    });

  /** 调用位采集（读法第一句）：被调表达式恰为标识符 `createCorePlugins` 的出现计数——
   * `(0, createCorePlugins)(` / `.call` / 别名被调皆不计（逗号被调 / 别名 / 断言壳诸裹写
   * 一律判红——过严无害） */
  const findCreateCorePluginsCalls = (file: ts.SourceFile): ts.CallExpression[] => {
    const found: ts.CallExpression[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'createCorePlugins'
      ) {
        found.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    return found;
  };

  /** 语法面打印机（剥注释；注释不进语法面——块注释裸续行同属注释） */
  const nodePrinter = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  /** 折行归一的比较形：去全部空白（本装 TypeScript 打印机对调用折行归单行、对成员访问链的
   * 折行不归一一—噪点仍留空白；去空白令折行形与单行形同判——结构差异〔括号 / 断言 / 方法 /
   * 存取器 / 条件式〕不受影响，过严无害） */
  const canonicalNodeText = (text: string): string => text.replace(/\s+/gu, '');

  /** 接线锁判定（读法四句）：返回判定与说明（失败说明进断言消息） */
  const judgeObsNotifyWiring = (source: string): { ok: boolean; note: string } => {
    const file = ts.createSourceFile('assembly-wiring-probe.ts', source, ts.ScriptTarget.Latest, true);
    const calls = findCreateCorePluginsCalls(file);
    if (calls.length !== 1) return { ok: false, note: `createCorePlugins 调用位 ${calls.length} 处（应恰 1）` };
    const arg = calls[0]!.arguments[0];
    if (!arg) return { ok: false, note: 'createCorePlugins 首实参缺席' };
    const first = stripParens(arg);
    if (!ts.isObjectLiteralExpression(first)) return { ok: false, note: '首实参剥括号后非对象字面量' };
    const read: ReadMember[] = [];
    if (!readObject(first, 0, read)) {
      return { ok: false, note: '读域含不可判展开（标识符 / 成员访问 / 调用结果 / 断言壳）' };
    }
    const sites = read.filter(({ member }) => isKeySite(member));
    if (sites.length !== 1) return { ok: false, note: `键站点 ${sites.length} 处（应恰 1）` };
    const site = sites[0]!;
    if (site.depth !== 0) return { ok: false, note: `键站点层深 ${site.depth}（应 0——顶层属性）` };
    const printed = nodePrinter.printNode(ts.EmitHint.Unspecified, site.member, file);
    if (canonicalNodeText(printed) !== canonicalNodeText('obsNotify: obsNotifyFaceOf(stack.channels)')) {
      return { ok: false, note: `键站点打印文本失配（实得 \`${printed}\`）` };
    }
    return { ok: true, note: printed };
  };

  /** 语法合法闸（自测夹具先过 `ts.transpileModule` 零诊断——`SourceFile.parseDiagnostics`
   * 不在公开类型面上；裸模板串作属性名本身是语法错误，藏写形须写成模板计算键） */
  const syntaxErrorsOf = (source: string): string[] => {
    const result = ts.transpileModule(source, {
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext },
    });
    return (result.diagnostics ?? [])
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  };

  it('【变异锚·接线位】装配位的 obs 通知面取 obsNotifyFaceOf——节点读四句（07 篇 L278 ⑤(f)：调用位一处 / 读域 / 键站点 / 顶层整节点等值）', () => {
    // 上条只锁被调函数本体；调用点若内联另写一面类型同样兼容、全量零红——故对装配源文本上节点读锁。
    // 节点读不辨语义：调用位是否真被执行（死代码 / 逗号被调）、`obsNotifyFaceOf` 绑定到谁（闭包遮蔽）
    // 皆不辨——须与下方端到端告警锁同批协同，两层各自成立、不互为前提。
    // 真源对读（修前红落在真源上——开发期实证，不在测试内取 git 对象）：探针对本批头装配源绿、
    // 对 dev 基线 `97207926` 红（键站点是内联旧面）；试写探针五十二形读数与预期不符零形。
    const source = readFileSync(fileURLToPath(new URL('./assembly.ts', import.meta.url)), 'utf8');
    const verdict = judgeObsNotifyWiring(source);
    expect(verdict.ok, verdict.note).toBe(true);
  });

  it('接线位锁解析面自测：合法形十七全绿；蓄意绕过形三十五逐条红（52 形先过语法合法闸）', () => {
    // 夹具一律为完整模块串——读法四句按语法树节点判定，注释 / 模板串文本 / 类型标注 / 他属性值
    // 里的嵌套字面量皆不在读域；原文赝品〔块注释裸续行 / 多行模板串 / 行尾注释〕原样留着也不计。
    const WIRED = '  obsNotify: obsNotifyFaceOf(stack.channels),\n';
    const withDeps = (members: string): string => `const deps = createCorePlugins({\n${members}});\n`;
    const blockDecoy = '  /**\n  obsNotify: obsNotifyFaceOf(stack.channels),\n  */\n';
    const legal: Array<[string, string]> = [
      ['裸行', withDeps(WIRED)],
      ['行尾注释', withDeps('  obsNotify: obsNotifyFaceOf(stack.channels), // 经宿主窄面注入\n')],
      ['整行注释·`//` 行', withDeps('  // obsNotify: 旧形说明\n' + WIRED)],
      ['整行注释·单行块注释', withDeps('  /* obsNotify: obsNotifyFaceOf(stack.channels), */\n' + WIRED)],
      [
        '整行注释·多行块注释（星号续行在真块注释内）',
        withDeps('  /**\n   * obsNotify: obsNotifyFaceOf(stack.channels),\n   */\n' + WIRED),
      ],
      ['裸续行块注释诱饵（行首不带 *）', withDeps(blockDecoy + WIRED)],
      ['调用折行（打印机归一为单行）', withDeps('  obsNotify: obsNotifyFaceOf(\n    stack.channels,\n  ),\n')],
      [
        '表达式内折行（比较形去空白等价）',
        withDeps('  obsNotify: obsNotifyFaceOf(\n    stack\n      .channels,\n  ),\n'),
      ],
      ['合法属性与邻属性同行', withDeps('  foo: 1, obsNotify: obsNotifyFaceOf(stack.channels), bar: 2,\n')],
      ['顶层他属性值里的属性访问', withDeps('  cap: someObj.obsNotify,\n' + WIRED)],
      ['顶层他属性值里箭头函数体内的字面量同名成员', withDeps('  make: () => ({ obsNotify: 1 }),\n' + WIRED)],
      ['文件他处类型标注的同名成员', 'type Probe = { obsNotify: string };\n' + withDeps(WIRED)],
      ['文件他处对象字面量的同名成员', 'const other = { obsNotify: 1 };\n' + withDeps(WIRED)],
      ['deps 内他属性值里的嵌套字面量同名成员', withDeps('  nested: { obsNotify: 1 },\n' + WIRED)],
      ['展开臂内嵌套字面量的同名成员', withDeps('  ...(flag ? { memory, nested: { obsNotify: 1 } } : {}),\n' + WIRED)],
      ['合法行之前带速记成员的条件展开（成员名非 obsNotify）', withDeps('  ...(flag ? { obsMemory } : {}),\n' + WIRED)],
      ['臂内再条件', withDeps('  ...(flag ? (other ? { a } : {}) : {}),\n' + WIRED)],
    ];
    const bypasses: Array<[string, string]> = [
      // 单行内联另写一面（键站点整节点不等于规范串）
      [
        '单行内联另写一面',
        withDeps(
          '  obsNotify: { notify: (message, opts) => stack.channels.notify("obs", message, opts), formatTokens: (n) => String(n) },\n',
        ),
      ],
      // 计算键成员不论键名一律计站点——合法行 + 计算键 = 两站点
      ['计算键 + 合法行', withDeps("  ['obsNotify']: inline,\n" + WIRED)],
      // 展开实参是 IIFE 调用结果——不可判展开直接判红
      [
        '块注释诱饵 + 速记属性',
        withDeps(
          '  /* obsNotify: obsNotifyFaceOf(stack.channels), */\n  ...(() => {\n    const obsNotify = inline;\n    return { obsNotify };\n  })(),\n',
        ),
      ],
      // 注释不进语法面——剥注释后零站点
      ['他行尾注释诱饵', withDeps('  foo: bar, // obsNotify: obsNotifyFaceOf(stack.channels),\n')],
      // 键名藏写三型（转义两种拼写 / 拼接 / 模板）+ 裸续行诱饵：真键还原为 obsNotify 而整节点不等值
      ['转义键 + 裸续行诱饵（拼写一）', withDeps("  'obsNotif\\u0079': inline,\n" + blockDecoy)],
      ['转义键 + 裸续行诱饵（拼写二）', withDeps("  'obsNotif\\u{79}': inline,\n" + blockDecoy)],
      ['拼接计算键 + 裸续行诱饵', withDeps("  ['obs' + 'Notify']: inline,\n" + blockDecoy)],
      ['模板计算键 + 裸续行诱饵', withDeps("  [`obs${''}Notify`]: inline,\n" + blockDecoy)],
      // 展开覆写七形（合法行之后六形 + 合法行之前同形——位置不计、行为虽未坏、字面即红）
      ['展开覆写·裸对象（合法行之后）', withDeps(WIRED + '  ...{ obsNotify: { formatTokens: (n) => String(n) } },\n')],
      ['展开覆写·条件两臂', withDeps(WIRED + '  ...(flag ? { obsNotify: a } : { obsNotify: b }),\n')],
      ['展开覆写·括号包裹', withDeps(WIRED + '  ...({ obsNotify: a }),\n')],
      ['展开覆写·内层再展开', withDeps(WIRED + '  ...{ ...(flag ? { obsNotify: a } : {}) },\n')],
      ['展开覆写·展开对象内速记', withDeps(WIRED + '  ...{ obsNotify },\n')],
      ['展开覆写·臂内计算键', withDeps(WIRED + "  ...(flag ? { ['obsNotify']: a } : {}),\n")],
      ['展开覆写·合法行之前的同形', withDeps('  ...{ obsNotify: a },\n' + WIRED)],
      // 多行模板串诱饵两处（模块顶层 / deps 内他属性值里）+ 真接线删除——模板文本不读、零站点
      [
        '多行模板串诱饵（模块顶层）+ 真接线删除',
        'const NOTE = `\nobsNotify: obsNotifyFaceOf(stack.channels),\n`;\n' + withDeps('  foo: 1,\n'),
      ],
      [
        '多行模板串诱饵（deps 内他属性值里）+ 真接线删除',
        withDeps('  note: `\nobsNotify: obsNotifyFaceOf(stack.channels),\n`,\n'),
      ],
      // 死代码合法形诱饵（永不可达条件展开——站点在展开层深一）+ 真接线删除
      [
        '死代码合法形诱饵 + 真接线整条删除',
        withDeps('  ...(false ? { obsNotify: obsNotifyFaceOf(stack.channels) } : {}),\n  foo: 1,\n'),
      ],
      [
        '死代码诱饵 + 转义键真接线',
        withDeps(
          '  ...(false ? { obsNotify: obsNotifyFaceOf(stack.channels) } : {}),\n' + "  'obsNotif\\u0079': inline,\n",
        ),
      ],
      [
        '死代码诱饵 + 拼接键真接线',
        withDeps(
          '  ...(false ? { obsNotify: obsNotifyFaceOf(stack.channels) } : {}),\n' + "  ['obs' + 'Notify']: inline,\n",
        ),
      ],
      [
        '死代码诱饵 + 模板计算键真接线',
        withDeps(
          '  ...(false ? { obsNotify: obsNotifyFaceOf(stack.channels) } : {}),\n' + "  [`obs${''}Notify`]: inline,\n",
        ),
      ],
      // 键站点整节点形态走样
      ['合法行改条件表达式', withDeps('  obsNotify: flag ? obsNotifyFaceOf(stack.channels) : inline,\n')],
      [
        '方法成员替代',
        withDeps('  obsNotify(message, opts) { return obsNotifyFaceOf(stack.channels).notify(message, opts); },\n'),
      ],
      ['存取器成员替代', withDeps('  get obsNotify() { return obsNotifyFaceOf(stack.channels); },\n')],
      // 调用位与首实参
      ['调用位两处', withDeps(WIRED) + withDeps(WIRED).replace('const deps', 'const deps2')],
      ['首实参非对象字面量', 'const deps = createCorePlugins(makeDeps());\n'],
      // 不可判展开六形——直接判红
      ['不可判展开·标识符', withDeps('  ...inner,\n' + WIRED)],
      ['不可判展开·成员访问', withDeps('  ...ns.inner,\n' + WIRED)],
      ['不可判展开·调用结果', withDeps('  ...makeFace(),\n' + WIRED)],
      ['不可判展开·条件臂裹类型断言', withDeps('  ...(flag ? (inner as Face) : {}),\n' + WIRED)],
      ['不可判展开·展开实参裹类型断言', withDeps('  ...(inner as Face),\n' + WIRED)],
      ['不可判展开·展开实参裹 satisfies', withDeps('  ...(inner satisfies Face),\n' + WIRED)],
      // 模块顶层多行模板串诱饵 + 键名藏写真接线三型
      [
        '模块顶层模板诱饵 + 转义键真接线',
        'const NOTE = `\nobsNotify: obsNotifyFaceOf(stack.channels),\n`;\n' +
          withDeps("  'obsNotif\\u0079': inline,\n"),
      ],
      [
        '模块顶层模板诱饵 + 拼接键真接线',
        'const NOTE = `\nobsNotify: obsNotifyFaceOf(stack.channels),\n`;\n' +
          withDeps("  ['obs' + 'Notify']: inline,\n"),
      ],
      [
        '模块顶层模板诱饵 + 模板计算键真接线',
        'const NOTE = `\nobsNotify: obsNotifyFaceOf(stack.channels),\n`;\n' +
          withDeps("  [`obs${''}Notify`]: inline,\n"),
      ],
    ];
    expect(legal.length).toBe(17);
    expect(bypasses.length).toBe(35);
    for (const [name, source] of legal) {
      expect(syntaxErrorsOf(source), `合法夹具语法应过：${name}`).toEqual([]);
      const verdict = judgeObsNotifyWiring(source);
      expect(verdict.ok, `${name}：${verdict.note}`).toBe(true);
    }
    for (const [name, source] of bypasses) {
      expect(syntaxErrorsOf(source), `绕过夹具语法应过：${name}`).toEqual([]);
      expect(judgeObsNotifyWiring(source).ok, name).toBe(false);
    }
  });

  it('【行为层兜底·端到端】经真装配的 obs 阈值告警整串——花销数取宿主紧凑形（两值判别，07 篇 L278 ⑤(f)）', async () => {
    // 上条节点读锁不辨语义——须两处协同的非自然回潮形文本锁、类型、格式皆绿而行为已坏。本锁走真
    // assembleHostStack，把告警整条链拉通后整串等值：enabled.yaml 告警配置 → obs 服务 → 听众判定
    // （缺席即整跳静默不发）→ 冷却 → 求值 → 通知面格式化器（装配位接线；缺席走装载位缺省回退面）
    // → 告警文案 → 通道后端。
    // 两值合看令千位分组 / 恒等 / 定宽 / 尾零未去〔`1.10K`、`12.0K`〕/ 整档取整〔`1K`〕各形全部异串。
    //
    // 挂钟钉法（07 篇 L278 ⑤(f)）：只假 `Date`——定时器照真；`now` 钉任一 UTC 小时桶的第 30 分钟处
    // （桶界按 UTC 整点算、与本地时区无关）；夹具事件时刻取 `Date.now()`。**装钟在装配前**：装配后装
    // 时事件时刻须仍落在摄取窗（装载首拍水位 −1 h 重叠窗）内，同桶内早于水位 ≤ 1 小时照绿、逾 1 小时
    // 则事件落窗外零帧——装配前装钟令水位与事件同刻，免此依赖。用例收尾 `vi.useRealTimers()`。
    const dir = tmpDir('assembly-obs-e2e-');
    // 冷却 0 = 每拍皆可发（冷却窗不耗尽则第二条被吞）
    writeFileSync(
      join(dir, 'enabled.yaml'),
      [
        'plugins:',
        '  - id: core:obs',
        '    config:',
        '      alerts:',
        '        - kind: token_spend_hourly',
        '          thresholdTokens: 1000',
        '          cooldownMs: 0',
        '',
      ].join('\n'),
    );
    // 钉值：任一 UTC 小时桶（UTC 整点界）的第 30 分钟处
    const pin = Math.floor(Date.now() / 3_600_000) * 3_600_000 + 30 * 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: pin });
    try {
      const assembly = await assembleHostStack({
        runtime: { dataDir: dir },
        noPlugins: false,
        debug: false,
        version: 'x',
      });
      if (!assembly.ok) throw new Error(`装配意外失败：${assembly.message}`);
      try {
        const service = assembly.scope.tryGet<ObsService>('obs');
        if (!service) throw new Error('obs 服务未登记——本锁失去被测对象');
        // 类形后端（`implements UiBackend<never>`——类形缺能力位在类声明处即红 TS2416，夹具一律写成类形；
        // 写全七项的对象字面量形与 satisfies 形照过、单断言 as 对缺成员形一律照过，故本例取类形）
        class ObsE2eCaptureBackend implements UiBackend<never> {
          readonly id = 'obs-e2e-probe';
          readonly capabilities = {
            notify: true,
            confirm: false,
            select: false,
            input: false,
            approval: false,
            setStatus: false,
            setWidget: false,
          } as const;
          readonly notified: string[] = [];
          /** 告警评估前置判据——返 false 则整跳、零帧且冷却不烧 */
          hasAudience(): boolean {
            return true;
          }
          notify(message: string, opts?: { level?: 'info' | 'success' | 'warn' | 'error'; hint?: string }): void {
            this.notified.push(`${opts?.level ?? 'info'}|${message}`);
          }
        }
        const backend = new ObsE2eCaptureBackend();
        const notified = backend.notified;
        assembly.stack.channels.addBackend(backend);
        // 主计费桶只计 input + output（cache 桶不计）；rollup 按 callId 去重——逐笔唯一。
        // 事件时刻取 `Date.now()`（假钟钉值）；登记五字段——workspaceRoot 不落目录（无工作区语义）。
        const seedInput = (input: number): void => {
          const sessionId = `obs-e2e-${randomUUID()}`;
          const log = new SessionLog({ sessionId });
          log.append('llm/usage', {
            callId: `seed:${sessionId}`,
            model: 'seed/m1',
            usage: { input, output: 0, cacheRead: 0, cacheWrite: 0 },
            priority: 'foreground',
          });
          const registration: SessionRegistration = {
            origin: 'conversation',
            parentId: undefined,
            seedLength: 0,
            workspaceRoot: undefined,
            title: undefined,
          };
          const writes: EventWrite[] = log.events().map((event) => ({ sessionId, event, registration }));
          assembly.runtime.persistence.store.writeEvents(writes);
        };
        // 落库 → refresh() → 断言三步同步（其间无让出点——自驱拍插不进来）
        seedInput(1_100);
        service.refresh();
        expect(notified).toEqual([
          'warn|[obs] 当前小时 token 花销 1.1K 已超阈值 1000（主计费桶 input+output；cache 桶不计）',
        ]);
        // 再注入 10,900 = 累计 12,000 → `12K`（两值合看：千位分组 / 尾零未去 / 整档取整诸形异串）
        seedInput(10_900);
        service.refresh();
        expect(notified).toEqual([
          'warn|[obs] 当前小时 token 花销 1.1K 已超阈值 1000（主计费桶 input+output；cache 桶不计）',
          'warn|[obs] 当前小时 token 花销 12K 已超阈值 1000（主计费桶 input+output；cache 桶不计）',
        ]);
      } finally {
        await assembly.runtime.shutdown();
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
