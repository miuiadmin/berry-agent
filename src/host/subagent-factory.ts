/**
 * host/subagent-factory — in-process 真工厂（批 19c-1 装载态兑现）。
 *
 * 每子代理独立装配全套（04 §10：自己的 loop/scope/工具面/凭证——运行期无
 * 「我是谁派来的」识别）：经 ConversationStack 的 SessionManager 新开会话
 * （origin 'delegation'），per-session 装配覆盖四通道全用上——
 *  - shapeTools：派生工具面整形（工厂侧执法——bash 恒弃、fs 四名恒留
 *    〔子自建结构性〕、白名单滤余；service 已算 effectiveTools 交集，此处
 *    以其为白名单重放）；
 *  - askApproval：审批型升权路由（委派边界①——子会话 ask 落父会话审批面
 *    channels 队列；background 形先发 notifyApproval 挂起通知）；
 *  - systemPrompt/model：def 直传纯内存覆盖。
 *
 * 黑盒收口：submit 起跑 → RunResult→SubagentResult 映射（completed→stop/
 * aborted→aborted/failed→error+diagnostic）→ finally retire（终态停摆 +
 * 摘活体登记——子会话 durable 面不受影响，log 仍可查）。
 */
import type {
  AgentTool,
  ApprovalAskRequest,
  SubagentProvider,
  SubagentRequest,
  SubagentResult,
  Usage,
} from '../contracts/index.js';
import { EXCLUDED_FROM_DERIVED_SURFACE, IN_PROCESS_CAPABILITIES } from '../../plugins/subagent/index.js';
import type { SubagentMachineAccount } from '../../plugins/subagent/index.js';
import { formatSkillBlock, validateSkillRefList } from '../../plugins/skills/index.js';
import type { Skill } from '../../plugins/skills/index.js';

import type { ConversationStack } from './conversation-stack.js';

/** 派生面结构性恒留名（fs 四名——子自建结构性；bash 恒弃另列） */
const STRUCTURALLY_KEPT = new Set(EXCLUDED_FROM_DERIVED_SURFACE.filter((name) => name !== 'bash'));

/**
 * 委派会话登记表（boot 全局层工具的执行时语境真源）：childSessionId →
 * 委派深度。根会话缺席（depthOf → undefined → 工具侧兜底 1）。run 终态
 * release（防进程级 Map 无界增长——会话活体登记同笔经 manager.retire 摘除）。
 */
export interface DelegationSessionTracker {
  record(sessionId: string, depth: number): void;
  depthOf(sessionId: string): number | undefined;
  release(sessionId: string): void;
}

/** 委派会话登记表工厂（装配根自持单例） */
export function createDelegationSessionTracker(): DelegationSessionTracker {
  const depths = new Map<string, number>();
  return {
    record(sessionId, depth) {
      depths.set(sessionId, depth);
    },
    depthOf(sessionId) {
      return depths.get(sessionId);
    },
    release(sessionId) {
      depths.delete(sessionId);
    },
  };
}

/**
 * 派生面整形器（工厂侧执法律）：bash 恒弃（永不升格总则特例——子管道无
 * 人在场应答 def 内部升权）；fs 四名恒留（子自建结构性——白名单不含亦在，
 * 与 deriveToolSurface 剔除语义互补：那层剔父名集、这层整子实面）；其余
 * 按白名单滤（白名单缺省 = 全留——service 交集已在 availableTools 在场
 * 时算过，缺席透传形此处亦透传）。
 */
export function shapeDerivedTools(
  whitelist: readonly string[] | undefined,
): (tools: readonly AgentTool[]) => readonly AgentTool[] {
  const allow = whitelist !== undefined ? new Set(whitelist) : undefined;
  return (tools) =>
    tools.filter((tool) => {
      if (tool.name === 'bash') return false;
      if (STRUCTURALLY_KEPT.has(tool.name)) return true;
      return allow === undefined || allow.has(tool.name);
    });
}

/**
 * 尾扫末条 assistant 消息文本（黑盒输出面——子会话事件流的最后一条
 * assistant/message 的 text 块拼接；缺席 = 空串诚实回执）。
 */
function lastAssistantText(events: readonly { type: string; data?: unknown }[]): string {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event === undefined || event.type !== 'assistant/message') continue;
    const blocks = (event.data as { content?: readonly { type: string; text?: string }[] } | undefined)?.content;
    if (!Array.isArray(blocks)) return '';
    return blocks
      .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
      .map((block) => block.text)
      .join('');
  }
  return '';
}

/** RunResult 终态 → SubagentStopReason 映射（completed→stop/aborted→aborted/failed→error） */
function stopReasonOf(status: string): SubagentResult['stopReason'] {
  if (status === 'completed') return 'stop';
  if (status === 'failed') return 'error';
  return 'aborted';
}

/**
 * RP4 机器账铸造（in-process 工厂结算位——04 §10 structured 定形段）：
 * 从子会话事件流单次扫铸 {turnCount, messageCount, usage 两桶}。
 * - turnCount = 'turn/start' 计数；
 * - messageCount = user/message + assistant/message 计数（模型可见消息——
 *   结算通知「（N 条消息）」取数位）；
 * - usage = 末条 assistant/message 计量（05 §1.1 通道词律同源——主 loop
 *   末条 assistant）的两桶投影；零 turn 诚实 null。
 */
function forgeAccountFacts(events: readonly { type: string; data?: unknown }[]): {
  turnCount: number;
  messageCount: number;
  lastUsage: Usage | undefined;
} {
  let turnCount = 0;
  let messageCount = 0;
  let lastUsage: Usage | undefined;
  for (const event of events) {
    if (event.type === 'turn/start') turnCount += 1;
    if (event.type === 'user/message' || event.type === 'assistant/message') messageCount += 1;
    if (event.type === 'assistant/message') {
      const usage = (event.data as { usage?: unknown } | undefined)?.usage;
      // 窄 guard 两桶（durable 回读形防御）——在场即视为末条计量（后扫覆盖前扫）
      if (
        typeof usage === 'object' &&
        usage !== null &&
        typeof (usage as { input?: unknown }).input === 'number' &&
        typeof (usage as { output?: unknown }).output === 'number'
      ) {
        lastUsage = usage as Usage;
      }
    }
  }
  return { turnCount, messageCount, lastUsage };
}

/**
 * 机器账组装（structured + 顶层 usage 同值双填——同源一次铸造）：顶层位
 * = 末条 assistant 完整 Usage 透传（第三方 provider 只报顶层的独立保留位）；
 * structured.usage = 同源两桶投影（无计量诚实 null）。
 */
function forgeMachineAccount(input: {
  childSessionId: string;
  request: SubagentRequest;
  startedAt: number;
  events: readonly { type: string; data?: unknown }[];
  stopReason: SubagentResult['stopReason'];
}): { structured: SubagentMachineAccount; usage: Usage | undefined } {
  const facts = forgeAccountFacts(input.events);
  const structured: SubagentMachineAccount = {
    childSessionId: input.childSessionId,
    // jobName 仅 background 形在场（与注册表条目/通知文案同名——one-shot 无 Job 身份）
    ...(input.request.background === true && input.request.name !== undefined ? { jobName: input.request.name } : {}),
    durationMs: Date.now() - input.startedAt,
    turnCount: facts.turnCount,
    messageCount: facts.messageCount,
    usage: facts.lastUsage !== undefined ? { input: facts.lastUsage.input, output: facts.lastUsage.output } : null,
    stopReason: input.stopReason,
  };
  return { structured, usage: facts.lastUsage };
}

/** in-process 工厂构造面 */
export interface InProcessSubagentProviderOptions {
  readonly stack: ConversationStack;
  /** 委派深度登记表（sessionContext 解析真源——装配根自持） */
  readonly tracker: DelegationSessionTracker;
  readonly warn: (message: string) => void;
  /**
   * 总预算 reserve 线越线判定（04 §5——非交互子代理 90% 线强停，留余量给
   * 主循环写终态：子代理先耗尽则父终态写不出，实证失败模式）：真身 = 装配根
   * 闭包 llm.backgroundUsage().ratio ≥ SUBAGENT_RESERVE_THRESHOLD；执法位 =
   * 起跑前（已越线不起跑直接回执）+ 在飞期轮询（越线协作中止）。缺省 =
   * 不执法（测试替身/lib 形——预警软着陆层另走 driver 注入位与本腿分立）。
   */
  readonly reserveBreached?: () => boolean;
  /**
   * 技能解析位（06 §11.6 skills 键存在性执法——注册表唯一可达域经装配位
   * 单真身 late-binding 持有；/reload 重挂自然换新实例）：undefined = 技能
   * 注册表不可达（--no-plugins 形）——skills 键 spawn 拒（fail-closed 同
   * requires 语义，不静默丢注入）。
   */
  readonly resolveSkill?: (name: string) => Skill | undefined;
}

/**
 * in-process 子代理 provider（真工厂——SubagentProvider 契约的本体实装）。
 * capabilities 五布尔恒真（IN_PROCESS_CAPABILITIES 单源）。
 */
export function createInProcessSubagentProvider(options: InProcessSubagentProviderOptions): SubagentProvider {
  const { stack, tracker, warn } = options;
  return {
    capabilities: IN_PROCESS_CAPABILITIES,
    async run(request: SubagentRequest): Promise<SubagentResult> {
      // reserve 线起跑前执法（04 §5——总预算 90% 已越线则不起跑）：诚实回执
      // aborted + diagnostic，不建会话不耗预算——余量留给主循环写终态
      if (options.reserveBreached?.() === true) {
        return {
          output: '',
          stopReason: 'aborted',
          diagnostic: '后台预算已达 90% reserve 线——子代理不起跑，余量留给主循环写终态（04 §5）',
        };
      }
      // skills 键执法（06 §11.6 spawn 永久注入模）：形状三验工厂侧统一复验
      //（单执法点覆盖声明式 def/程序化 def/直呼 request 全腿——解析层管形状、
      // 工厂兜底：程序化与直呼腿不经解析层）；存在性逐名解析，任一缺席 =
      // 拒 spawn 回执缺口 fail-ask（不建会话不耗预算——reserve 线同形）。
      // disable-model-invocation 隐藏件不受限（作者侧声明面——清单滤除律
      // 只限模型自动装载面）。
      let childSystemPrompt = request.systemPrompt;
      if (request.skills !== undefined && request.skills.length > 0) {
        const shapeErrors = validateSkillRefList(request.skills);
        if (shapeErrors.length > 0) {
          return {
            output: '',
            stopReason: 'aborted',
            diagnostic: `skills 键形状违例：${shapeErrors.join('；')}——子代理不起跑（06 §11.6 形状护栏）`,
          };
        }
        if (options.resolveSkill === undefined) {
          return {
            output: '',
            stopReason: 'aborted',
            diagnostic: '技能注册表不可达（无插件装配形）——skills 键子代理不起跑（fail-closed，06 §11.6）',
          };
        }
        const missing: string[] = [];
        const blocks: string[] = [];
        for (const ref of request.skills) {
          const skill = options.resolveSkill(ref);
          if (skill === undefined) {
            missing.push(ref);
          } else {
            blocks.push(formatSkillBlock(skill, skill.content));
          }
        }
        if (missing.length > 0) {
          return {
            output: '',
            stopReason: 'aborted',
            diagnostic: `技能未解析（${missing.join('、')}）——子代理不起跑（06 §11.6 skills 键 fail-ask）；可查 <available_skills> 清单核对名称`,
          };
        }
        // 全命中：具名块拼入子 systemPrompt 尾（systemPrompt 缺席 = 空串起拼
        //——注入不依赖其在场；与清单渐进披露并存——额外正文常驻非替代披露）
        childSystemPrompt = `${request.systemPrompt ?? ''}\n\n${blocks.join('\n\n')}`;
      }
      // service 已在 request.tools 位算好 effectiveTools（availableTools 在场
      // = 派生面∩白名单交集；缺席 = 透传白名单）——整形器以之为准
      const whitelist = request.tools;
      // 委派边界①：审批型升权路由——子会话 ask 落父会话审批面（ownership
      // 织入注释的执法位：恰一键 {sessionId: 父}——子代理在父会话内发起的
      // 审批落回父会话呈现面）。background 形先发挂起通知（恰一条幂等由
      // 父 driver dedupeKey 面执法；one-shot 不发——挂着等待即知情）。
      // R148(a)（04 §10 L396 + 07 §4.3 L415）：注入 origin（jobName + childSessionId）
      // 与子代理形 sourceLabel（「<父题> · <子代理名> [子代理]」），供 TUI 呈现来源行与 `o` 键跳转。
      const parentSessionId = request.parentSessionId;
      let childSessionId = '';
      const askApproval =
        parentSessionId !== undefined
          ? async (req: ApprovalAskRequest, opts?: { signal?: AbortSignal }) => {
              if (request.background === true && request.notifyApproval !== undefined && req.approvalId !== undefined) {
                try {
                  await request.notifyApproval({
                    approvalId: req.approvalId,
                    toolName: req.toolName ?? request.name ?? '未知工具',
                    ...(req.reason !== undefined ? { reason: req.reason } : {}),
                  });
                } catch (err) {
                  warn(`审批挂起通知失败（不阻断 ask 本体）：${err instanceof Error ? err.message : String(err)}`);
                }
              }
              const agentName = request.name ?? (childSessionId !== '' ? childSessionId.slice(0, 8) : '子代理');
              const parentTitle = stack.manager
                .list({})
                .find((row) => row.id === parentSessionId)
                ?.title?.trim();
              const subagentSourceLabel =
                parentTitle !== undefined && parentTitle !== ''
                  ? `${parentTitle} · ${agentName} [子代理]`
                  : `${agentName} [子代理]`;
              const enrichedReq: ApprovalAskRequest =
                req.origin !== undefined || childSessionId === ''
                  ? req
                  : {
                      ...req,
                      origin: {
                        ...(request.name !== undefined ? { jobName: request.name } : {}),
                        sessionId: childSessionId,
                      },
                    };
              return stack.channels.askApproval(parentSessionId, enrichedReq, {
                ...opts,
                sourceLabel: subagentSourceLabel,
              });
            }
          : undefined;
      // 子会话装配（真工厂核心）：origin 'delegation' durable 归因；model/
      // systemPrompt def 直传（skills 注入后形）；shapeTools 派生面整形；
      // askApproval 升父面。startedAt 在建会话前取（机器账 durationMs 计量
      // 含装配段——「子运行墙钟」从委派受理起算）。
      const startedAt = Date.now();
      const child = stack.manager.create({
        origin: 'delegation',
        // 子承父锚（03 §10.7 定形注——六役子承父锚律）：委派会话锚 = 父登记
        // 行 workspaceRoot，父行无锚回落栈级归一锚；**禁铸进程 cwd**（原硬铸
        // canonicalWorkspaceRoot() 系「锚定进程根」缺陷族残句——子代理相对
        // 路径写逃出会话工作区）
        workspaceRoot: stack.manager.workspaceRootOf(parentSessionId) ?? stack.workspaceAnchor(),
        ...(request.name !== undefined ? { title: request.name } : {}),
        ...(request.model !== undefined ? { model: request.model } : {}),
        ...(childSystemPrompt !== undefined ? { systemPrompt: childSystemPrompt } : {}),
        shapeTools: shapeDerivedTools(whitelist),
        ...(askApproval !== undefined ? { askApproval } : {}),
        // 子会话事件外部汇透传（07 §4.1 V-0 注①供数链）：request.onChildEvent
        // → 驱动 onEvent 组合尾调——service 滤型消费（retry_wait_start →
        // bumpRetry）。缺席不带（channels.emit 单腿维持）
        ...(request.onChildEvent !== undefined ? { onEvent: request.onChildEvent } : {}),
      });
      childSessionId = child.sessionId;
      const driver = child.driver;
      tracker.record(child.sessionId, request.depth ?? 1);
      // 协作停止桥（只 background 形注入——one-shot 父同步等无停止位）：
      // JobHandle 置 stopping → 轮询观察 → abort 子 run；reserve 线观察
      // （04 §5——非交互子代理 90% 线强停）同轮合流：越线 → abort + 记因
      //（回执 diagnostic 归因预算而非泛 aborted）
      let reserveStopped = false;
      const observeStop = request.stopRequested;
      const observeReserve = options.reserveBreached;
      let timer: ReturnType<typeof setInterval> | undefined;
      if (observeStop !== undefined || observeReserve !== undefined) {
        timer = setInterval(() => {
          if (observeStop !== undefined && observeStop()) {
            driver.abort();
            return;
          }
          if (observeReserve !== undefined && observeReserve()) {
            reserveStopped = true;
            driver.abort();
          }
        }, 500);
        timer.unref();
      }
      try {
        // 子 prompt 提交：source 缺省 'user'（父即子的用户；origin
        // 'delegation' 在会话行是 durable 归因——EventSource 闭集无该词）。
        // 车道声明恒 background（04 §5 结算折叠段「子代理活儿恒后台道」车道
        // 兑现笔——委派 run 是后台编排，桥接记账据此入后台日池：闸门/预警
        // ratio/90% reserve 线三消费面对子代理 token 可见；预警分族仍走
        // origin 会话级判，与本声明位互不替代）
        const outcome = await driver.submit(request.prompt, { backgroundLane: true });
        const events = driver.session.events();
        const output = lastAssistantText(events);
        // 机器账铸造（RP4——已起跑位含防御位都铸：childSessionId 已有、
        // 计量如实〔防御位 turnCount 0 形〕；pre-spawn 拒径不铸〔无会话〕）
        const account = forgeMachineAccount({
          childSessionId: child.sessionId,
          request,
          startedAt,
          events,
          stopReason:
            outcome.status === 'injected' || outcome.status === 'wake-refused'
              ? 'aborted'
              : stopReasonOf(outcome.status),
        });
        if (outcome.status === 'injected' || outcome.status === 'wake-refused') {
          // 理论不达防御位（新会话无停摆/无唤醒件）——诚实回执不伪装完成
          return {
            output,
            stopReason: 'aborted',
            diagnostic: `子会话提交未起跑（${outcome.status}）`,
            structured: account.structured,
            ...(account.usage !== undefined ? { usage: account.usage } : {}),
          };
        }
        return {
          output,
          stopReason: stopReasonOf(outcome.status),
          ...(reserveStopped && outcome.status === 'aborted'
            ? { diagnostic: '后台预算达 90% reserve 线——子代理强停，余量留给主循环写终态（04 §5）' }
            : {}),
          ...(outcome.status === 'failed' && outcome.errorMessage !== undefined
            ? { diagnostic: outcome.errorMessage }
            : {}),
          structured: account.structured,
          ...(account.usage !== undefined ? { usage: account.usage } : {}),
        };
      } finally {
        if (timer !== undefined) clearInterval(timer);
        tracker.release(child.sessionId);
        // 单会话收口（05 §7 retire 律）：dismantle 终态停摆 + 摘活体登记
        //（原 driver.dismantle 直调的「活体登记回收挂账」销账——durable 面
        // 不受影响，log 仍可查）
        stack.manager.retire(child.sessionId);
      }
    },
  };
}
