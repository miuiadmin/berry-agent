/**
 * webui/client/frames — SPA 呈现层帧折叠器（批 18a-2；纯函数件零 React 依赖）。
 *
 * 消费面同一律：EventSource 真流与组件测试共用本折叠器——SSE 信封三族
 * （03 §10.4 批 18a 定形注②分档判据的服务端镜像消费位）到视图模型的
 * 全部折叠逻辑住本件，App.tsx 只做接线不做语义。
 *
 * 正确性层分账（「连接即当下」条款的客户端半边）：正文真相 = 投影拉取
 * （loadedMessages 整段重置）；活体流（display 族）只画流式尾巴，终结帧
 * （session 族 message_end）落地成稿。连接 onopen 恒重拉投影——活体帧
 * 丢失不构成错误（呈现层可丢，正确性层不可错）。
 *
 * 回显/镜像去重单源律（webui-face#1）：submit 的乐观回显与服务端 kick/
 * steer 顶注发来的 user 种子镜像（display start + session end 双帧）是
 * 同一消息的两源——回显键 m-<客户端钟> 与镜像键 m-<服务端钟> 不同源不
 * 互覆，须由折叠器按 pendingEchoes 配对账吸收镜像保回显（正文恒恰一份）。
 * 终稿换装带角色校验：user 终稿不得顶替 assistant 流式尾（run 在飞提交
 * 时序下终稿序倒置根因——TUI transcript 按 message.role 分派同律）。
 */
import type { ClientApprovalEntry, ClientEnvelope, ClientSessionSummary } from './protocol.js';
// 跨通道单源件（contracts 零依赖叶——channels 公开面桶经 theme/custom 拉
// node:fs，DOM 类型面与浏览器包结构性不可承；durations/tool-face 同批迁入）：
// 工具名用户面动词（V-0 注⑤呈现层转写——数据面 toolNames 记账保原始名）、
// 工具运行标记（TOOL_RUN_MARK——start 状态行/终结行引导符单源）、run 收尾
// 行整行构造（runRecapLine——2026-10-04 收尾行段拼装双站单源化批收编，本件
// runCloseLine 与 tui-backend appendClosingLine 双拷贝自此同源；2026-10-06
// 部分观察加注升位：计数段尾注「（自本次接入起算）」的加注知识随
// partialObserved 位收 contracts 单源——本件原段级 map 加注副本已删）与取消形
// 时刻段 HH:MM（formatClockHM——原 clockOf 逐字克隆收编，双消费面
// （tui-backend 收尾行 / webui 取消回执）均已改引本源）。
import {
  detectHourCycle,
  formatClockHM,
  lastPreviewLineOf,
  runRecapLine,
  TOOL_RUN_MARK,
  toolFaceZh,
} from '../../../src/contracts/index.js';

/**
 * 附件图视图位（剪贴板附件批——03 §10.4 批注⑥）：user 消息 image-ref 块的
 * 呈现子集（ref = `sha256:<hex>` 附件库身份键 + mimeType 供 img 渲染）；
 * bytes 尺寸位不入呈现面（客户端结构视界——protocol 同律只声明消费子集）。
 */
export interface ViewAttachment {
  readonly ref: string;
  readonly mimeType: string;
}

/**
 * 图块配对占位 token（剪贴板附件批——03 §10.4 批注⑥）：user 消息 content 含
 * image-ref 块时每块计一枚拼入 echo 比较文本（image-only text 空串因此可配对
 * ——「空文本不入多重集」判据的图块补位）。呈现面零用（ViewMessage.text 恒纯
 * 文——token 只进多重集回退与回显配对两路，seq 身份主判位零改）；词面与非
 * 对话请求面降级占位（convertToLlm 族「[图片]」文本占位）同文——用户面
 * 单源族（渲染占位「[图片已不可用]」在 Transcript 分立成词，语义位不同）。
 */
export const IMAGE_PAIR_TOKEN = '[图片]';

/**
 * content 内 image-ref 引用块抽取（剪贴板附件批——03 §10.4 批注⑤块形）：呈现
 * 子集 {ref, mimeType}（bytes 尺寸位不入呈现面——客户端结构视界只声明消费
 * 子集）；坏形（非块数组/ref 或 mimeType 非串）逐块跳过不炸。
 */
export function imageRefsOf(content: unknown): ViewAttachment[] {
  if (!Array.isArray(content)) return [];
  const refs: ViewAttachment[] = [];
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue;
    const candidate = block as Record<string, unknown>;
    if (candidate.type !== 'image-ref') continue;
    if (typeof candidate.ref !== 'string' || typeof candidate.mimeType !== 'string') continue;
    refs.push({ ref: candidate.ref, mimeType: candidate.mimeType });
  }
  return refs;
}

/**
 * 对账比较文本（图块补位半边）：正文 + 每图一枚 IMAGE_PAIR_TOKEN 后拼（图序
 * 即块序——受理位 content 形 text 块先引块后，Composer 提交亦正文先附件后，
 * 两源天然同序）。两路归一：回显行 token 已内嵌 text（images 位缺席——
 * imageCount 恒 0 取原文）；镜像/投影行 images 位分立（text 纯文 + 计数）。
 */
function pairTextOf(text: string, imageCount: number): string {
  return imageCount > 0 ? text + IMAGE_PAIR_TOKEN.repeat(imageCount) : text;
}

/** 呈现层消息视图模型（投影消息与活体落稿同形） */
export interface ViewMessage {
  readonly key: string;
  readonly role: string;
  readonly text: string;
  /**
   * 附件图位（剪贴板附件批——03 §10.4 批注⑥）：user 消息 content 内
   * image-ref 块逐枚映射（Transcript 据此渲染 img——src 经 attachmentUrl
   * 铸 /api/attachments/<ref>）；缺席 = 无图消息零位（旧消息形不受扰）。
   * 回显行（客户端铸造）不落本位——图块以 IMAGE_PAIR_TOKEN 内嵌 text
   * （见 echoedUserMessage 头注），投影重载后由快照行接替真图渲染。
   */
  readonly images?: readonly ViewAttachment[];
  /**
   * 错误块文案（assistant errorMessage 在场时落位——正文列错误块呈现；
   * 缺席无位。03 §10.4 SPA 呈现面终态条款①：与 TUI 错误块同律跨通道）
   */
  readonly error?: string;
  /**
   * 消息归因源（user 消息的 source——投影带出/缺席视为普通 user）：
   * 'compaction' = 压缩摘要载体（载体正文零呈现——分隔行是压缩事实唯一用户面
   * 正文位；07 B2 定形注 webui 对端迁移）。批 D·⑤ 起分隔行判据加一生效位：
   * source='compaction' ∧ compactionSurfaceApplied=true 才出分隔行，孤儿载体
   * （摘要已落而遮蔽指令未落——位缺席）整行缺席。直播路（message_end）与投影
   * 重建路（loadedMessages）同读本位——直播落稿恒不带位（直播中不出分隔行是
   * 既有形：载体无 message_end 信封）。
   */
  readonly source?: string;
  /**
   * 压缩分隔行判据位（批 D·⑤——桥侧 enrich 的线协议加法位）：投影拉取应答里生效
   * 摘要载体行携 true（宿主投影拉取腿为被 compaction/surface 引用的载体随带）；
   * 缺席 = 孤儿载体 / 非载体消息 / 直播落稿。客户端零事件知识——只读本位。
   */
  readonly compactionSurfaceApplied?: boolean;
  /**
   * durable 身份键（卡②客户端对账腿——03 §10.4 L9 定谳 2026-10-07）：
   * message_end 帧落稿（信封外挂位）与投影行（快照 wire seq）在场——
   * loadedMessages 对账的 seq 身份集主判据；回显行（客户端铸造，键
   * m-<客户端钟>）/ 工具行 / 派生行（⚙ 终结行铸形）缺席——缺席行逐行降级
   * 走 (role,text) 多重集等既有路径。射界：呈现层内部位——seq 不进模型
   * 上下文（不入任何 prompt 面、不呈现给用户；05 §3.1 字段白名单律类比：
   * 内部身份键非用户面词汇）。
   */
  readonly seq?: number;
  /** 活体流式位（true = 增量未定稿——流式尾巴呈现形） */
  readonly streaming: boolean;
}

/** 通知条目（notify 族帧的视图模型） */
export interface ViewNotice {
  readonly id: number;
  readonly message: string;
  readonly level: string | undefined;
}

/**
 * run 收尾行角色名（收尾行的瞬时追加位专用——非对话角色，投影真源永不含
 * 此角色；Transcript 据此分派居中弱化呈现形。07 §4.1 收尾行条款 webui 腿
 * 现行形（R29/spec-95——2026-12-02 TUI 对标 Codex 批 Codex 形对端翻档）：
 * 成功形「用时 X · HH:MM · 工具 N 次 · 重试 M」裸词面〔时刻段加回（完成时刻 =
 * agent_end 到达时刻，时制随浏览器运行时 locale）、时长秒不补零亚秒 <1s、
 * 文案标签门与 ── 壳双退役；零计数段缺席；双零即纯对话轮整行缺席——行呈现
 * 门 = 作业判据；部分观察计数段加注「（自本次接入起算）」〕/ 取消形
 * 「⏹ 对话已取消——HH:MM」〔取消回执非记账行——时刻段保留形维持〕/ failed
 * 终态无收尾行〔错误
 * 块本体呈现〕；瞬时追加行 = 不落投影、重拉即清、回放不可见。整行组形与门
 * 单源 runCloseLine（段形知识 + 文案标签门在 contracts durations）。
 */
export const RUN_CLOSE_ROLE = 'run_close';

/**
 * 问答收场瞬时行角色名（挖掘 37 轮件 4——ask/settled 帧的视图模型）：run_close
 * 同族瞬时追加位（非对话角色，投影真源永不含此角色——live-only：投影重建/
 * 重拉即清，重启诚实消失；TUI ask-decision 块同律）。Transcript 据此分派
 * 居中弱化呈现形；loadedMessages 对账按瞬时位让位（run_close 同行）。
 */
export const ASK_DECISION_ROLE = 'ask_decision';

/**
 * 问答收场行文案（挖掘 37 轮件 4——词面副本形·词面独立律）：头词两态
 * 「↳ 已回复 / ↳ 已取消」+ ` · ` 段拼问题、answered 另拼答案——空段折叠法
 * （问题/答案空串段不拼、全空 = 裸头词单腿形）。与 TUI askDecisionLine
 * （channels/tui/backend/transcript.ts——↳ 头词+空段折叠+' · ' 分隔同法）
 * 对侧副本：webui React 文本节点天然转义无 OSC 消毒面，只保一行化折叠；
 * 两端词面一致由同词测试锁点名互证（frames.test 对拍注释锚）。
 */
function askDecisionTextOf(notice: {
  readonly outcome: 'answered' | 'cancelled';
  readonly question: string;
  readonly answer?: string;
}): string {
  const head = notice.outcome === 'answered' ? '↳ 已回复' : '↳ 已取消';
  const oneLine = (text: string) => text.replace(/\s*[\n\r]+\s*/g, ''); // 一行化（问题/答案是自由输入——瞬时行单行形）
  const question = oneLine(notice.question);
  const answer = notice.outcome === 'answered' && notice.answer !== undefined ? oneLine(notice.answer) : undefined;
  let plain = head;
  if (question !== '') plain += ` · ${question}`;
  if (answer !== undefined && answer !== '') plain += ` · ${answer}`;
  return plain;
}

/** todo 条目视图（goal 计划态呈现投影——形状透传 ClientTodoItem） */
export interface ViewTodo {
  readonly status: string;
  readonly content: string;
  readonly activeForm?: string;
}

/**
 * 待配对乐观回显账目（回显/镜像去重单源律的配对面——webui-face#1）：
 * submit 落回显时入账（key = 回显键），服务端 user 种子镜像（session
 * message_end）到达时按「同会话同文」配对吸收出账——会话域隔离（他口/
 * 他会话的同文消息不误吞）；账空后同文镜像不再吸收（正常落正文）。
 */
export interface PendingEcho {
  readonly sessionId: string;
  readonly key: string;
  readonly text: string;
}

/** SPA 全呈现态（纯函数折叠的唯一载体） */
export interface AppState {
  readonly sessions: readonly ClientSessionSummary[];
  readonly activeId: string | null;
  readonly messages: readonly ViewMessage[];
  /** 状态行文案（null = 闲态不呈现） */
  readonly status: string | null;
  readonly approvals: readonly ClientApprovalEntry[];
  /**
   * 审批清单复拍未见账（第九轮 laneE2 件2——E4 同族两拍律的审批面）：
   * approvalId → 连续未见拍数。keyed 对账半边：本地已有、复拉清单未见的
   * 审批记 1 拍；连续 2 拍未见才撤（陈响应窗护住 asked 帧刚建的活动审批
   * ——fetch 早于服务端登记发出的响应只陈一拍）。清单确认在场即清账重起算。
   */
  readonly approvalMissTicks: Readonly<Record<string, number>>;
  /**
   * 审批已决遮罩账（第十轮 laneD 件1——L3-2 复活竞窗；与 approvalMissTicks
   * 同生命周期域、frames 纯函数域内自持）：approvalId → 已决拍计数。竞窗机理：
   * 本口 decide（appliedDecide 乐观出清）后，decide 前服务端已发出的旧复拉
   * 清单响应后至（仍含该审批）——经 loadedApprovals「清单新增」径复活成幻影
   * 卡，且两拍律护住（首拍保位 + 第二拍才撤）比修前多等一拍消卡。修形：decide
   * 时入账 0；清单新增径过滤遮罩内 id（不复活）；每拍 loadedApprovals 调用
   * 计数 +1，连续 2 拍后自撤——有界论证：陈响应只陈一拍（周期拍轮询每拍至多
   * 一个在飞响应，decide 后首个到达的是 decide 前发出的旧清单、再下一个已是
   * decide 后的新清单不含已决 id），与 missTicks 同拍数的两拍上限是乱序多响
   * 应窗防御，两拍后归还「清单新增」正常语义（服务端重发同 id 审批不被永吞）；
   * asked 帧同 id 到达（applyAsked）即撤该 id 遮罩（重发合法形——保守清位）。
   */
  readonly approvalDecidedTicks: Readonly<Record<string, number>>;
  readonly notices: readonly ViewNotice[];
  readonly todo: readonly ViewTodo[] | null;
  /** 视图键序发生器（无时间戳载荷的稳定键兜底） */
  readonly seq: number;
  /** 待配对乐观回显（见 PendingEcho——回显与镜像恰一份的配对账） */
  readonly pendingEchoes: readonly PendingEcho[];
  /**
   * 工具名映射（toolCallId → 工具名）：start 帧本携 name，而线协议 update/
   * end 帧只携 toolCallId——折叠器在 start 时记账，update/end 按名呈现
   * （TUI tool-progress-panel begin()/transcript pendingCalls 同律——07 §4.1
   * 跨通道同律）；end 时出账，会话切换整段清（有界）。
   */
  readonly toolNames: Readonly<Record<string, string>>;
  /**
   * 工具流式尾行账（挖掘 37 轮件 2——bash-stream 挂账 webui 腿）：per-id
   * 全量（update 载荷经 lastPreviewLineOf 取文——null 文本缺席不落账）。
   * 清账律与 toolNames 完全同律（parity）：end 出账〔同事件同序〕/
   * setActiveSession 整清 / agent_end 只清状态行呈现面不清本账 / SSE onopen
   * 重拉不清〔迟到同 id 帧回退承接〕。
   */
  readonly toolPreviews: Readonly<Record<string, string>>;
  /**
   * 尾行呈现择一单键（latest-wins——与状态行同姿）：update 落账非同 id 即
   * 改指；end 出账时若 ===id → 置 null（尾行撤——不回退其他在飞条目，回退
   * 复杂度高价值低）。null = 无尾行呈现。
   */
  readonly lastPreviewToolId: string | null;
  /** 会话清单装载失败旗（true = 空态呈现失败行——不与真空态混同假装「暂无会话」） */
  readonly sessionsFailed: boolean;
  /**
   * 会话全量总数（B2 截断披露——服务端清单默认最近 100 窗，total 与窗分立；
   * 缺席 = 不披露。侧栏超窗注记「N/M 会话（仅显示最近）」，判据 = total >
   * 清单长〔与 TUI session-picker 头行同律〕）。
   */
  readonly sessionsTotal?: number;
  /**
   * run 活体窗旗（display agent_start 开 / agent_end 关——打断键使能面与
   * 收尾行数据面的窗口半边）：中途附着（页面加载时 run 已在飞）看不到
   * agent_start 则窗缺席，收尾行耗时段随之诚实缺席（不虚造）。
   */
  readonly runActive: boolean;
  /**
   * 本 run 客户端观察起点（agent_start 帧到达时刻毫秒；null = 中途附着无
   * 起点）。近似注：事件到达 ≠ run 真实起点（服务端发射/网络传播延迟），
   * 服务端 durationMs 载荷（A-3）在场时以载荷为唯一真源，本值仅为回退位。
   */
  readonly runStartedAt: number | null;
  /**
   * 本 run 种子时刻（收尾行 HH:MM 段锚——发送时刻语义：agent_start 时快照
   * lastUserAt；null = 中途附着未见种子，回退 agent_end 观察时刻近似）。
   */
  readonly runSeedAt: number | null;
  /**
   * 本 run 工具执行计数（display tool_execution_start 递增；重试续入不清
   * ——收尾行工具段供数 + 纯对话轮双零缺席判据半边。原布尔旗 runSawTools 随
   * V-0 注⑥翻形计数化——段文案需现值）。
   */
  readonly runToolCount: number;
  /**
   * 本 run 重试计数（display retry_wait_start 递增；重试续入不清——收尾行
   * 重试段供数 + 双零缺席判据半边。V-0 注⑥跨通道对端）。
   */
  readonly runRetryCount: number;
  /**
   * run 级计数部分观察旗（2026-10-04 第十轮深扫定形注——07 收尾行中途附着
   * 加注形）：计数在未见 agent_start 的窗内（runStartedAt === null——中途
   * 接入）累加即置位——计数是接入点起算的部分观察值标记；fresh agent_start
   * 清位、retry 续入 agent_start 不清（续入重开观察窗而 run 级账不清——仅看
   * 收尾时刻 runStartedAt 判据的破口由此旗盖住）。收尾行计数段加注判据 =
   * runStartedAt === null || 本旗（旗形判据两形皆盖）。
   */
  readonly runCountsPartial: boolean;
  /**
   * 重试续入标记（retry_wait_end(resumed) 置位、下一 agent_start 消费复位：
   * 续入是同一 run 的断点续跑非新 run——run 级账〔工具/重试计数、种子〕不清，
   * 整 run 口径律。观察窗 runStartedAt 例外重开——耗时段回退位只覆末次尝试，
   * durationMs 载荷在场必用）。
   */
  readonly retryContinuation: boolean;
  /**
   * 失败原因**持有档**（E1——TUI tui-backend pendingFailReason 同律）：线协议
   * agent_end(failed) 不一定是真终态（transient 腿随后 retry_wait_start 退避 →
   * retry_wait_end 收口）。failed 到达即存账不揭示（状态行不闪 ✗、run 账不
   * 冻结、活体窗维持）；由 retry_wait_end {aborted|exhausted} 揭示同句携因并
   * 消费清账，resumed 续入 / agent_start 撤销持有。失败直呈律（V-0 注②）：
   * 原因随揭示同句供位，缺席裸形兜底。
   */
  readonly pendingFailReason: string | null;
  /**
   * 最近一条 user 消息时刻（echoedUserMessage 客户端钟 / 镜像 message_end
   * 服务端钟 / 投影末条 user——agent_start 快照为 runSeedAt 种子源）。
   */
  readonly lastUserAt: number | null;
}

/** 初始态（空态——auth 后由投影拉取逐段填充） */
export const initialAppState: AppState = {
  sessions: [],
  activeId: null,
  messages: [],
  status: null,
  approvals: [],
  approvalMissTicks: {},
  approvalDecidedTicks: {},
  notices: [],
  todo: null,
  seq: 0,
  pendingEchoes: [],
  toolNames: {},
  toolPreviews: {},
  lastPreviewToolId: null,
  sessionsFailed: false,
  runActive: false,
  runStartedAt: null,
  runSeedAt: null,
  runToolCount: 0,
  runRetryCount: 0,
  runCountsPartial: false,
  retryContinuation: false,
  pendingFailReason: null,
  lastUserAt: null,
};

/**
 * AgentMessage 内容抽取（呈现半边）：string 直过；分块数组拼 text 块
 * （thinking/toolCall 块跳过——正文视图只收文字）。坏形容错回空串。
 */
export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('');
}

/** 消息错误位抽取（assistant errorMessage——非串/空串不落位，正文错误块判据） */
function errorMessageOf(message: unknown): string | undefined {
  if (typeof message === 'object' && message !== null && 'errorMessage' in message) {
    const value = (message as { errorMessage: unknown }).errorMessage;
    if (typeof value === 'string' && value !== '') return value;
  }
  return undefined;
}

/**
 * 消息视图键（时间戳优先——无时间戳形用序发生器兜底；数值时间戳键位与
 * echoKeyOf 同源）。
 *
 * 撞车消歧（webui-state L1——同毫秒多发不铸重复键）：同毫秒多发（工具批
 * 紧循环 Date.now() 同拍、多 read 同拍 settle）会铸出重复 m-<ts> 键——React
 * key 重复致列表和解期行错配。数值键对 state.messages 既有键查重，撞车叠
 * `#<n>` 序号后缀（井号+序，自 2 起）；numericKeyOf 解析容差剥该后缀（对账
 * 与种子锚不受扰）。消歧只作用本铸键位——回显行（echoedUserMessage 直用
 * echoKeyOf，submit 失败撤回按原键等值摘账）与 pendingEchoes 配对（按
 * sessionId+text，message_end 吸收腿先于铸键）不经此处，键律不扰动。
 */
function messageKey(state: AppState, timestamp: unknown): { key: string; seq: number } {
  const seq = state.seq + 1;
  if (typeof timestamp !== 'number') return { key: `m#${seq}`, seq };
  const base = echoKeyOf(timestamp);
  if (!state.messages.some((m) => m.key === base)) return { key: base, seq };
  // 撞车——叠序号后缀直至不撞（同毫秒簇规模 = 工具批消息数，小量线性探测即可）
  let n = 2;
  while (state.messages.some((m) => m.key === `${base}#${n}`)) n += 1;
  return { key: `${base}#${n}`, seq };
}

/**
 * 同角色流式位定位（自尾回溯——webui-face#1）：回显/镜像/工具行插队后流式
 * 尾巴不占尾位，自尾向前跳过已定稿位找最近流式位；遇异角色流式位停（另一条
 * 在飞尾巴，不越位顶替）。无匹配回 -1（调用面自开/直插兜底）。
 */
function streamingSlotOf(messages: readonly ViewMessage[], role: string): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!;
    if (!m.streaming) continue; // 已定稿位跳过（回显/镜像/工具行等插队位）
    if (m.role === role) return i;
    return -1; // 流式位异角色——不越位
  }
  return -1;
}

/**
 * 本地 HH:MM 时刻（取消形时刻段——取消回执非记账行，时刻段保留形维持；
 * 本地钟呈现，与服务端时区无关）——formatClockHM 单源（contracts——与
 * tui-backend 收尾行同源，原 clockOf 逐字克隆已收编）。
 */

/**
 * run 收尾行文案（07 §4.1 收尾行条款 webui 腿 + V-0 注⑥对端翻形——瞬时追加
 * 位，不进投影）：
 * - 失败终态 → null（错误块本体即呈现，不叠收尾行）；
 * - 取消形 → 「⏹ 对话已取消——HH:MM」（取消回执非记账行——时刻段保留形，
 *   不受纯对话轮判据约束；时刻锚 = 发送时刻 runSeedAt，中途附着回退 agent_end
 *   观察时刻近似，不虚造）；
 * - 纯对话轮（工具 ∧ 重试计数双零）→ null（整行缺席——行呈现门 = 作业判据，
 *   与时长无关）；
 * - 成功形 → 「用时 X · HH:MM · 工具 N 次 · 重试 M」（R29/spec-95——2026-12-02
 *   TUI 对标 Codex 批 07 篇 L302/L345 翻档、03 §10.4 SPA 对端：Codex 形裸词面
 *   ——时刻段加回〔完成时刻 = agent_end 到达时刻 now，时制随系统钟设置
 *   detectHourCycle——浏览器运行时缺省 locale〕、时长 Codex 形〔秒不补零、亚秒
 *   <1s〕、文案标签门 >60s 两级制与全宽 ── 壳双退役；段缺席形：零计数段省略；
 *   重试段无「次」字——规范真源措辞）；部分观察形（计数非整
 *   run 口径）计数段加注「（自本次接入起算）」——部分观察值不冒充整 run 口
 *   径（第九轮
 *   laneE2 件3 首落；词面与判据随 2026-10-04 第十轮深扫定形注翻档——07 收尾
 *   行中途附着加注形：用户面直白词「接入」+ 部分观察旗判据；2026-10-06 加注
 *   知识随 partialObserved 位收 contracts 单源——本件只传位）。
 * 耗时优先服务端 durationMs 载荷（A-3 唯一真源），缺席回退客户端观察窗
 * （agent_start→agent_end 到达时刻差——近似值，发射/传播延迟诚实注记在
 * AppState.runStartedAt），皆无诚实缺席（行仍落）；成功形整行构造单源
 * （contracts runRecapLine——与 TUI 收尾行真同源，段形知识见单源处）。
 */
function runCloseLine(
  state: AppState,
  payload: { readonly status?: string; readonly durationMs?: unknown },
  now: number,
): string | null {
  if (payload.status === 'failed') return null; // 失败终态：错误块本体呈现，无收尾行
  if (payload.status === 'aborted') return `⏹ 对话已取消——${formatClockHM(state.runSeedAt ?? now)}`;
  if (state.runToolCount === 0 && state.runRetryCount === 0) return null; // 纯对话轮整行缺席（双零判据）
  // 耗时真源序：服务端载荷 > 客户端观察窗 > 诚实缺席
  const durationMs =
    typeof payload.durationMs === 'number'
      ? payload.durationMs
      : state.runStartedAt !== null
        ? now - state.runStartedAt
        : null;
  // 部分观察形（第十轮定形注——旗形判据两形皆盖）：① runStartedAt === null
  // ——本 run 未见任何 agent_start（中途接入）；② runCountsPartial——中途
  // 接入窗内累加过计数后 retry 续入 agent_start 重开观察窗（runStartedAt
  // 已非 null）而 run 级账不清——计数仍是接入点起算的部分观察值（仅看收尾
  // 时刻 runStartedAt 判据的破口，旗补盖）。两形经 partialObserved 位传
  // contracts 单源加注——计数段逐段尾注「（自本次接入起算）」（诚实披露律
  // 在计数段：不冒充全量口径；本文件原段级 map 加注副本已删——两通道零本地
  // 加注副本）；耗时段不加注（durationMs 载荷在场即服务端整 run 真值、缺席
  // 即诚实缺段——口径分立）。
  // 段集/整行构造单源（contracts runRecapLine——2026-10-04 双站单源化批收编：
  // 本函数原三段 push + 段头段尾拼装与 tui-backend appendClosingLine 逐字同构
  // 双拷贝，自此段形知识单源；调用侧只守失败/取消/双零/耗时折取四判据）
  // R29/spec-95：完成时刻 = agent_end 到达时刻（客户端钟——与服务端时区无关）、
  // 时制随浏览器运行时缺省 locale（detectHourCycle 零参——浏览器无 env 面）
  return runRecapLine({
    durationMs,
    toolCount: state.runToolCount,
    retryCount: state.runRetryCount,
    partialObserved: state.runStartedAt === null || state.runCountsPartial,
    completedAt: now,
    nowMs: now,
    hourCycle: detectHourCycle(),
  });
}

/**
 * 工具终结行文案单源（第十一轮深扫 laneG L8-3 收编）：活体腿
 * （tool_execution_end 帧）与投影腿（loadedMessages 的 toolResult 行）共用——
 * 「⚙ <用户面动词> 执行完成/执行失败」同形，重连前后呈现一致（TUI 投影三态
 * 卡跨通道同律：失败工具不伪收场、工具名不丢）。动词位走 toolFaceZh（V-0
 * 注⑤——映射族名译、集外名直呈兜底）；失败语气词由调用面判（活体腿 =
 * result.isError 载荷 / 投影腿 = ToolResultMessage.isError 字段——判据同源
 * 「错误标记是数据契约位非默认位」，缺席按成功呈现向后兼容）。
 */
function toolResultLine(name: string, failed: boolean): string {
  return `${TOOL_RUN_MARK} ${toolFaceZh(name)} ${failed ? '执行失败' : '执行完成'}`;
}

/**
 * 信封折叠（纯函数）：display 族画流式尾巴 / session 族落稿与 asked 镜像 /
 * status·notify 各归其位。未知帧形静默忽略（前向兼容——服务端加型不炸客户端）。
 * now = 折叠时刻毫秒（run 观察窗/收尾行的可测注入口，缺省 Date.now——真流
 * 与组件测试同一折叠器的确定性测试面）。
 */
export function applyEnvelope(state: AppState, env: ClientEnvelope, now: number = Date.now()): AppState {
  switch (env.kind) {
    case 'notify':
      // 帧腿与本地推播共用同帽同形（pushedNotice——单源执法位）
      return pushedNotice(state, env.payload.message, env.payload.level);
    case 'status': {
      // 终态 status 信封到达即复位 run 账（客户端复位位的真实语义——与
      // agent_end 折叠位构成两信号之一，连线形幂等双清不复活；runActive
      // 恒挂 → 打断键伪使能——runInFlight 首信号的收账位）。发射侧诚实注
      // （第九轮卡③——服务端孪生句已随 c0ebfd3 勘正，本位同簇）：受理尾
      // 快照补帧现行 setStatus 生产者全集仅切档回执 + 插件 ctx.ui 透传，
      // 无 run 终态 setStatus 生产者——末次帧恰为终态词的形现产线不可达，
      // 本腿暂为机制防御位（frames.test 直驱终态信封所锁即机制位；run 终态
      // setStatus 生产者已拍维持现状〔2026-10-04 第十一轮收官呈拍卡③〕：终态
      // 语义由 agent_end 收尾行等帧承载，不补 setStatus 终态词生产者——防与
      // agent_end 构成双生产者双源，本腿防御位语义就此定谳不再翻档）；非终态 status
      //（在飞档位/档位切换回执——isReceiptStatus 词面单源）只更新状态行
      //——中途接入 run 在飞时的补位信号（App runInFlight 三信号之一）不误伤
      if (isTerminalStatus(env.payload.status)) {
        return {
          ...state,
          status: env.payload.status,
          runActive: false,
          runStartedAt: null,
          runSeedAt: null,
          runToolCount: 0,
          runRetryCount: 0,
          runCountsPartial: false, // run 账连清复位（与计数同生命周期——旗不留跨 run）
          retryContinuation: false,
          pendingFailReason: null, // 已揭示形直呈（终态信封不带持有档——防御清）
        };
      }
      return { ...state, status: env.payload.status };
    }
    case 'display':
    case 'session': {
      const payload = env.payload;
      // 分档半边：同 payload 联合上分形处理（display = 活体尾巴，session = 落稿）
      if (payload.type === 'message_start') {
        if (env.kind !== 'display') return state;
        const { key, seq } = messageKey(state, undefined);
        return {
          ...state,
          seq,
          messages: [...state.messages, { key, role: payload.role, text: '', streaming: true }],
        };
      }
      if (payload.type === 'message_update') {
        if (env.kind !== 'display') return state;
        // 同角色流式位刷新：流式尾巴通常占尾位；回显/镜像/工具行插队后流式
        // 位可能不在尾位（webui-face#1 在飞提交时序）——自尾回溯跳过已定稿
        // 位找最近流式位（遇异角色流式位停——那是另一条在飞尾巴，不越位）
        const messages = [...state.messages];
        const target = streamingSlotOf(messages, payload.role);
        if (target === -1) {
          // 无流式位自开（乱序容错——投影重置后迟到 update 开新位不复活旧文）
          const { key, seq } = messageKey(state, undefined);
          return {
            ...state,
            seq,
            messages: [
              ...messages,
              { key, role: payload.role, text: textOf(partialContent(payload.partial)), streaming: true },
            ],
          };
        }
        messages[target] = {
          ...messages[target]!,
          role: payload.role,
          text: textOf(partialContent(payload.partial)),
        };
        return { ...state, messages };
      }
      if (payload.type === 'message_end') {
        if (env.kind !== 'session') return state;
        const role = messageRole(payload.message);
        const content = messageContent(payload.message);
        const text = textOf(content);
        // image-ref 块两消费：images 位（呈现供源）+ 配对 token（比较文本供源）
        const images = imageRefsOf(content);
        // ---- user 镜像吸收（回显/镜像去重单源律——webui-face#1）----
        // 待配对回显在场（同会话同文 FIFO 配对）→ 镜像与回显是同一消息两源，
        // 吸收镜像保回显（正文恰一份）；连带出清镜像自带 start 帧开出的空
        // 流式泡（start/end 相邻发射——尾部空泡即其本体，防御位：非空泡不动）
        // 配对键 = 比较文本（图块补位——文+图回显 × 文+图镜像两路同形配对，
        // 批注⑥；纯文消息 imageCount=0 恒原文，既有配对零漂移）
        if (role === 'user') {
          const pendingIdx = state.pendingEchoes.findIndex(
            (p) => p.sessionId === env.sessionId && p.text === pairTextOf(text, images.length),
          );
          if (pendingIdx !== -1) {
            const messages = [...state.messages];
            const tail = messages[messages.length - 1];
            if (tail !== undefined && tail.streaming && tail.role === 'user' && tail.text === '') {
              messages.pop();
            }
            return {
              ...state,
              messages,
              pendingEchoes: state.pendingEchoes.filter((_, i) => i !== pendingIdx),
            };
          }
        }
        const timestamp = messageTimestamp(payload.message);
        // toolResult 裸行身份键（卡②半边——零 API 先修）：工具输出行弃构造钟改
        // tr-<toolCallId> 身份键（与 ⚙ 终结行 tool-<toolCallId> 前缀分立防撞）
        //——loadedMessages 对账按 toolCallId 身份集让位/保位（镜像 tool- 分支
        // 用 snapToolIds 的写法），同文工具输出不再被历史计数消耗（重复跑同
        // 命令的相同输出不因文本撞历史副本而被吞——对齐「快照未含的已落稿帧
        // 不抹」条款）。toolCallId 缺席（坏形/旧服务端）保持旧时间戳键路径
        //（多重集对账回退位）不入本分支。
        const toolResultId = role === 'toolResult' ? messageToolCallId(payload.message) : null;
        const { key: stampedKey, seq } = messageKey(state, timestamp);
        const key = toolResultId !== null ? `tr-${toolResultId}` : stampedKey;
        // 幂等位（与 ⚙ 终结行 tool-<id> 稳定键同律）：同 toolCallId 终稿帧异常
        // 重发不二次落行（键查重——构造钟形下重发 ts 不同也会双份，身份键根治）
        if (toolResultId !== null && state.messages.some((m) => m.key === key)) return state;
        const error = errorMessageOf(payload.message);
        const source = messageSource(payload.message);
        const finalized: ViewMessage = {
          key,
          role,
          text, // 正文位恒纯文（token 只进比较文本——呈现与配对分立，批注⑥）
          // images 位（剪贴板附件批批注⑥）：image-ref 块逐枚映射——Transcript
          // 据此渲染 img；零图不落键（旧消息形零漂移）
          ...(images.length > 0 ? { images } : {}),
          ...(error !== undefined ? { error } : {}),
          ...(source !== undefined ? { source } : {}),
          // seq 身份位记账（卡②客户端对账腿）：信封外挂位在场（lane B server
          // 侧 enrich）即随落稿行携带——loadedMessages 对账的 seq 身份集供键；
          // 缺席（旧服务端/坏形）不落键走既有降级路径。上方 user 镜像吸收
          // 分支（回显配对）不经过此处——回显行恒无 seq（客户端铸造行恒走
          // 回退路，03 §10.4 L9 定谳③）
          ...(env.seq !== undefined ? { seq: env.seq } : {}),
          streaming: false,
        };
        // 落稿换装带角色校验（webui-face#1）：终稿只换装同角色流式位——
        // user 终稿不得顶替 assistant 流式尾（终稿序倒置根因）；流式位不在
        // 尾位时自尾回溯对位换装（在飞提交插队后续流/落稿仍归原位）
        const messages = [...state.messages];
        const target = streamingSlotOf(messages, role);
        if (target !== -1) messages[target] = finalized;
        else messages.push(finalized);
        // user 落稿时刻入账（runSeedAt 种子源——服务端钟；回显被吸收形已由
        // echoedUserMessage 记客户端钟，两源同刻近似不区分）
        return {
          ...state,
          seq,
          messages,
          ...(role === 'user' && typeof timestamp === 'number' ? { lastUserAt: timestamp } : {}),
        };
      }
      if (payload.type === 'tool_execution_start') {
        if (env.kind !== 'display') return state;
        // id→名记账（update/end 帧只携 id——按名呈现的映射真源；**原始名记账**，
        // 呈现位过 toolFaceZh 转写——分层律：数据面保原始名）；工具计数递增
        // （收尾行工具段供数 + 双零缺席判据半边——重试续入不清，整 run 口径）
        return {
          ...state,
          status: `${TOOL_RUN_MARK} ${toolFaceZh(payload.name)} …`,
          toolNames: { ...state.toolNames, [payload.toolCallId]: payload.name },
          runToolCount: state.runToolCount + 1,
          // 部分观察旗：未见 agent_start 的窗内累加（中途接入）即置位——计数是
          // 接入点起算的部分观察值（第十轮定形注；fresh agent_start 清位）
          runCountsPartial: state.runCountsPartial || state.runStartedAt === null,
        };
      }
      if (payload.type === 'tool_execution_update') {
        if (env.kind !== 'display') return state;
        // 名优先（start 已记账）；映射缺席（乱序/重连丢 start）回退 id 不炸——
        // 两形均过 toolFaceZh（集外名直呈兜底——id 不在映射集原样返回）
        // 只认自有键（收官复审扫尾批冷读清偿）：toolCallId 由模型侧生成——撞原型链名时不得查出成员当工具名
        const name = Object.hasOwn(state.toolNames, payload.toolCallId)
          ? (state.toolNames[payload.toolCallId] ?? payload.toolCallId)
          : payload.toolCallId;
        // 尾行账落账（挖掘 37 轮件 2）：载荷经 lastPreviewLineOf 取文（string 档
        // 倒扫末条非空行——与 TUI 直显面语义分立）；null 文本缺席不落账（不清
        // 已有好预览）；落账即 latest-wins 改指（幂等键 = toolCallId 本身，同 id
        // 后帧覆盖前帧——迟到同 id 帧回退承接，toolNames parity）
        const previewLine = lastPreviewLineOf(payload.update);
        if (previewLine === null) return { ...state, status: `${TOOL_RUN_MARK} ${toolFaceZh(name)} …` };
        return {
          ...state,
          status: `${TOOL_RUN_MARK} ${toolFaceZh(name)} …`,
          toolPreviews: { ...state.toolPreviews, [payload.toolCallId]: previewLine },
          lastPreviewToolId: payload.toolCallId,
        };
      }
      if (payload.type === 'tool_execution_end') {
        if (env.kind !== 'session') return state;
        // 稳定键 tool-<toolCallId>（E4——onopen 交错窗对账的键律半边：与投影
        // toolResult 的 toolCallId 身份同一；顺带幂等位——同 id 终结帧异常重发
        // 不二次落行）
        const key = `tool-${payload.toolCallId}`;
        if (state.messages.some((m) => m.key === key)) return state; // 幂等（重发防御）
        // 名优先同 update；终结出账（映射有界——同 id 迟到 update 回退 id）；
        // 终结行动词走 toolFaceZh（V-0 注⑤跨通道对端）
        // 只认自有键（收官复审扫尾批冷读清偿，与 update 分支同律）
        const name = Object.hasOwn(state.toolNames, payload.toolCallId)
          ? (state.toolNames[payload.toolCallId] ?? payload.toolCallId)
          : payload.toolCallId;
        const { [payload.toolCallId]: _removed, ...toolNames } = state.toolNames;
        // 尾行出账（挖掘 37 轮件 2——与 toolNames 同事件同序）：delete 预览账；
        // 择一单键 ===id → 置 null 撤尾行（不回退其他在飞条目——latest-wins
        // 同姿；兄弟在飞由 siblingStatus 承状态行，尾行随下一个 update 改指恢复）
        const { [payload.toolCallId]: _previewRemoved, ...toolPreviews } = state.toolPreviews;
        const lastPreviewToolId = state.lastPreviewToolId === payload.toolCallId ? null : state.lastPreviewToolId;
        // 终态行失败分档：判据 = 工具结果 isError（TUI 三态卡同源位）；终态行
        // 只换语气词——失败详情走 assistant errorMessage 轨（错误块本体呈现），
        // result/isError 缺席（旧服务端/坏形容错）按成功呈现（可选位向后兼容）
        const failed = payload.result !== undefined && payload.result.isError === true;
        // 兄弟在飞守卫（E3）：executeToolBatch 并发段完成序交错——批内先完成者
        // 不空清状态行（read 无进度回调的空窗持续到其 end），回写最晚启动的
        // 兄弟名执行中；仅账空（最后一个 end）才清空
        const remainingIds = Object.keys(toolNames);
        const siblingStatus =
          remainingIds.length > 0
            ? `${TOOL_RUN_MARK} ${toolFaceZh(toolNames[remainingIds[remainingIds.length - 1]!]!)} …`
            : null;
        return {
          ...state,
          status: siblingStatus,
          toolNames,
          toolPreviews,
          lastPreviewToolId,
          messages: [
            ...state.messages,
            {
              key,
              role: 'tool',
              // 行文案单源 toolResultLine（L8-3——与投影腿 loadedMessages 共用，
              // 重连前后同形）
              text: toolResultLine(name, failed),
              streaming: false,
            },
          ],
        };
      }
      if (payload.type === 'retry_wait_start') {
        if (env.kind !== 'display') return state;
        // 态③ 重试呈现（E1——TUI taskLine.enterRetry 呈现形对齐）：倒计时呈现
        // 未立项（nextAt 绝对时刻须本地钟 ticker——视界不收），静态「第 n/N 次」
        // 段 + 省略号活体感；载荷缺席（旧服务端/坏形容错）裸形兜底。
        // 收尾行重试段计数（V-0 注⑥跨通道对端）——整 run 口径，agent_start
        // 续入形不清（retryContinuation 分诊）
        const attemptText =
          typeof payload.attempt === 'number' && typeof payload.maxAttempts === 'number'
            ? ` 第 ${payload.attempt}/${payload.maxAttempts} 次`
            : '';
        return {
          ...state,
          status: `重试中${attemptText} …`,
          runRetryCount: state.runRetryCount + 1,
          // 部分观察旗同 tool 计数位（未见 agent_start 窗内累加即置位——第十轮定形注）
          runCountsPartial: state.runCountsPartial || state.runStartedAt === null,
        };
      }
      if (payload.type === 'retry_wait_end') {
        if (env.kind !== 'display') return state;
        if (payload.outcome === 'resumed') {
          // 续入：撤重试呈现归活体（TUI retry_wait_end(resumed) → enterWorking
          // 同律）+ 续入标记（下一 agent_start 消费——run 级账不清）+ 持有档
          // 撤销（断点续跑——陈因不残留；TUI 在 agent_start 清，此间无帧序差）
          return { ...state, retryContinuation: true, status: null, pendingFailReason: null };
        }
        // aborted / exhausted：终态揭示（E1 持有档消费位）——✗ 携因驻留至下个
        // agent_start + run 账收口。失败直呈律（V-0 注②）：原因自持有档供位，
        // 缺席（中途附着错失 agent_end 等）裸形兜底（诚实缺席非陈因）。failed
        // 无收尾行（错误块本体呈现——runCloseLine 同判据）；可无配对 start
        //（不可重试首败形）
        return {
          ...state,
          status: state.pendingFailReason !== null ? `✗ 失败 · ${state.pendingFailReason}` : '✗ 失败',
          pendingFailReason: null, // 消费即清（终态后账不复用——TUI 同律）
          runActive: false,
          runStartedAt: null,
          runSeedAt: null,
          runToolCount: 0,
          runRetryCount: 0,
          runCountsPartial: false, // run 账收口连清（跨 run 残账防御——旗同律）
          retryContinuation: false,
        };
      }
      if (payload.type === 'agent_start') {
        // run 活体窗开窗（收尾行/打断键的数据面）：观察起点 = 帧到达时刻、
        // 种子时刻 = 最近 user 消息时刻（发送时刻语义）。
        if (state.retryContinuation) {
          // 续入（retry_wait_end(resumed) 后的再次 agent_start）：同一 run 断点
          // 续跑——run 级账（工具/重试计数、种子）不清（整 run 口径）；观察窗
          // 重开（耗时段回退位只覆末次尝试——durationMs 载荷在场必用）；持有
          // 档撤销（resumed 已撤——防御位）；状态行不动（TUI 续入不清 statusLine）
          //
          // 续入不清 runCountsPartial（中途接入窗内累加的部分观察旗跨续入
          // 存活：计数仍是接入点起算的部分值，收尾行加注判据靠它）
          return {
            ...state,
            runActive: true,
            runStartedAt: now,
            retryContinuation: false,
            pendingFailReason: null,
          };
        }
        return {
          ...state,
          runActive: true,
          runStartedAt: now,
          runSeedAt: state.lastUserAt ?? now,
          runToolCount: 0,
          runRetryCount: 0,
          runCountsPartial: false, // fresh run 清部分观察旗（完整观察整 run 口径）
          // E2：fresh run 清状态行（对齐 TUI resetUsage 末句清行腿——上一 run 的
          // ⏹/✗ 终态文案不跨 run 残留驻入新 run）
          status: null,
          pendingFailReason: null, // 持有档清账（TUI agent_start 无分支同律——新 run 起陈因不残留）
        };
      }
      if (payload.type === 'agent_end') {
        // ⚠ 持有档（E1——TUI tui-backend agent_end failed 分支同律）：failed 不
        // 立即终态化——驱动侧保证 failed 后必随发 retry_wait_start（退避窗开）、
        // retry_wait_end {aborted|exhausted}（终态收口）或孤儿 retry_wait_end
        // {resumed}（overflow compacted 续入——07 件 12 扩第三形〔第七轮深扫批，
        // 04 §3.4 尾注真源〕；本件 :441 resumed 分支撤持有同承载）。持有窗内状态行不闪
        // ✗、run 账不冻结（退避窗计时计入 run 时长——收尾行整 run 口径）、活体
        // 窗维持（打断键在退避窗内仍可打断——TUI ESC 同语义）。揭示/撤销归
        // retry_wait_end 与 agent_start 分诊位。
        if (payload.status === 'failed') {
          return { ...state, pendingFailReason: payload.errorMessage ?? null };
        }
        // completed / aborted：真终态——终态分档（03 §10.4 SPA 呈现面终态条款②
        // ——07 §4.1 件 6 跨通道同律）：aborted 显式呈现不伪装成功；completed/
        // 缺席归闲态。
        const status = payload.status === 'aborted' ? '⏹ 已中止' : null;
        // run 收尾行（07 §4.1 收尾行条款）：失败终态无收尾行（错误块本体呈现）；
        // 其余终态按 runCloseLine 组形瞬时追加（不落投影——重拉/回放不可见）
        const closeText = runCloseLine(state, payload, now);
        const { key, seq } = messageKey(state, undefined);
        return {
          ...state,
          seq,
          status,
          // 活体窗整段收束（下一 agent_start 重开）——run 级计数连清（跨 run 残账防御）
          runActive: false,
          runStartedAt: null,
          runSeedAt: null,
          runToolCount: 0,
          runRetryCount: 0,
          runCountsPartial: false, // 部分观察旗随 run 账收口复位
          retryContinuation: false,
          pendingFailReason: null, // 持有档防御清（错帧序兜底——正常序已在分诊位消费）
          ...(closeText !== null
            ? { messages: [...state.messages, { key, role: RUN_CLOSE_ROLE, text: closeText, streaming: false }] }
            : {}),
        };
      }
      // 问答收场瞬时行（挖掘 37 轮件 4——ask/settled display 族单播帧）：
      // askDecisionTextOf 组形（头词两态+空段折叠）瞬时追加（不落投影——
      // 重拉/回放不可见，run_close 同承载）；同会话多笔依次尾追（无去重——
      // 每笔收场各自成行）
      if (payload.type === 'ask/settled') {
        if (env.kind !== 'display') return state;
        const { key, seq } = messageKey(state, undefined);
        return {
          ...state,
          seq,
          messages: [
            ...state.messages,
            { key, role: ASK_DECISION_ROLE, text: askDecisionTextOf(payload), streaming: false },
          ],
        };
      }
      // turn_* 不进正文视图（v1 呈现最小面）
      return state;
    }
    default:
      return state;
  }
}

/** asked 镜像入账（session 族 approval/asked 帧的折叠腿——dedupe by approvalId）；同 id 已决遮罩随撤（服务端重发同 id 审批的合法形——保守清位） */
export function applyAsked(state: AppState, entry: ClientApprovalEntry): AppState {
  if (state.approvals.some((a) => a.approvalId === entry.approvalId)) return state;
  const { [entry.approvalId]: _decided, ...decidedTicks } = state.approvalDecidedTicks;
  return { ...state, approvals: [...state.approvals, entry], approvalDecidedTicks: decidedTicks };
}

/**
 * 通知入账（notify 帧腿与本地推播共用——同帽同形）：上限 5，旧条滚动出清
 * （notify 无回放，超量即丢）。App 侧本地通知（用法错/提交失败/导出失败/
 * 切档回执/切档错误）一律走本腿——修前五处直追数组绕帽，notices 无界
 * 增长、NoticeBar 计数虚胀。
 */
export function pushedNotice(state: AppState, message: string, level?: string): AppState {
  const seq = state.seq + 1;
  // 帽 5：slice(-5) 滚动出清最旧（单源执法位——帧源与本地源同律）
  const notices = [...state.notices, { id: seq, message, level }].slice(-5);
  return { ...state, seq, notices };
}

/** 通知入账的逆操作（手动关闭——按 id 出清一条；id 不在场幂等无操作） */
export function dismissNotice(state: AppState, id: number): AppState {
  return { ...state, notices: state.notices.filter((n) => n.id !== id) };
}

/**
 * decide 应答后本地出清（applied 与 superseded 同出清——异口已答）；未见账随行
 * 出清（条目已撤——账不滞留）；同 id 入已决遮罩账（陈复拉清单复活竞窗——见
 * AppState.approvalDecidedTicks 头注，遮罩拦「清单新增」径、不拦活动帧径）。
 *
 * 失败回执形（failed = true——第十一轮深扫 laneG L8-1）：decide 请求失败
 * （非 401——401 走失效路由不折回执）时服务端真源该审批仍 pending，而遮罩
 * 恰拦 App 失败腿 reloadProjection 复拉的「清单新增」复活径（连拦两拍
 * ≈ 20s——失败后审批卡不可见且零失败反馈）。失败形撤遮罩（从
 * approvalDecidedTicks 删该 id）放行复活径；decide 实际落地而响应丢失的窗口
 * 由既有 missTicks 两拍律兜底（复拉清单不含已决 id——复活卡连续两拍未见自
 * 撤），不回退第十轮幻影复活修复（成功形遮罩语义原样维持——L3-2 陈响应竞窗
 * 仍由它拦，两机制分立）。approvals 过滤位在失败形同幅执行（幂等防御——
 * 乐观出清先行后此位为无操作）。
 */
export function appliedDecide(state: AppState, approvalId: string, failed = false): AppState {
  const { [approvalId]: _tick, ...missTicks } = state.approvalMissTicks;
  const approvals = state.approvals.filter((a) => a.approvalId !== approvalId);
  if (failed) {
    // 失败回执：撤已决遮罩——复拉复活径放行（真源卡即刻回归）
    const { [approvalId]: _decided, ...decidedTicks } = state.approvalDecidedTicks;
    return { ...state, approvals, approvalMissTicks: missTicks, approvalDecidedTicks: decidedTicks };
  }
  return {
    ...state,
    approvals,
    approvalMissTicks: missTicks,
    approvalDecidedTicks: { ...state.approvalDecidedTicks, [approvalId]: 0 },
  };
}

/**
 * 审批清单投影落座（正确性层——keyed 对账，服务端现行 pending 清单即真源）。
 *
 * E4 同族两拍律（第九轮 laneE2 件2）：asked 镜像帧与复拉清单响应的交错窗
 * 无对账——后到的清单响应整体覆盖会把 asked 帧刚建的活动审批吞掉（周期拍
 * fetch 早于服务端登记发出、响应晚于 asked 帧到达的竞速窗；messages 位 E4
 * 同族竞速在审批面修前缺位）。对账形：清单确认在场的直接刷新；「本地已有、
 * 清单未见」的记 missing 一拍，连续两拍未见才撤——陈响应只陈一拍（服务端
 * 在 asked 帧发射前已登记，下一拍现行清单必含），两拍皆缺即真不在（异口
 * 已决条目随复拉出清的既有语义，代价是迟一拍消卡）。applyAsked 的增量
 * 合并径只留给活体 asked 帧（首拍保位的活动审批不与清单新条目重复推）。
 */
export function loadedApprovals(state: AppState, entries: readonly ClientApprovalEntry[]): AppState {
  const listed = new Map(entries.map((e) => [e.approvalId, e]));
  const kept: ClientApprovalEntry[] = [];
  // 未见账每次按当次清单重建（在场即清——miss 连击只对连续未见起算）
  const missTicks: Record<string, number> = {};
  for (const local of state.approvals) {
    const fresh = listed.get(local.approvalId);
    if (fresh !== undefined) {
      kept.push(fresh); // 清单确认在场——刷新清单侧最新形态（真源）
      continue;
    }
    const ticks = (state.approvalMissTicks[local.approvalId] ?? 0) + 1;
    if (ticks >= 2) continue; // 连续第二拍未见——撤（真不在场：异口已决/已撤销）
    kept.push(local); // 首拍未见——保（陈响应窗护住 asked 刚建的活动审批）
    missTicks[local.approvalId] = ticks;
  }
  // 清单新增（本地未见——他会话/外部口新建）直接进入；已决遮罩内不进入
  //（decide 前发出的陈清单响应复活竞窗——遮罩判据用当拍开始时的旧计数，
  // 推进在拍尾：第 1/2 拍遮蔽、计数达 2 自撤）
  for (const e of entries) {
    if (state.approvals.some((a) => a.approvalId === e.approvalId)) continue;
    if ((state.approvalDecidedTicks[e.approvalId] ?? 2) < 2) continue; // 遮罩内——不复活
    kept.push(e);
  }
  // 已决遮罩拍推进：每拍 +1，连续 2 拍耗尽自撤（陈响应只陈一拍——两拍上限是
  // 乱序多响应窗防御；有界论证见 AppState.approvalDecidedTicks 头注）
  const decidedTicks: Record<string, number> = {};
  for (const [id, ticks] of Object.entries(state.approvalDecidedTicks)) {
    if (ticks + 1 < 2) decidedTicks[id] = ticks + 1;
  }
  // 浅拷贝脱离调用方引用（api 层每响应新建——防御位）
  return { ...state, approvals: [...kept], approvalMissTicks: missTicks, approvalDecidedTicks: decidedTicks };
}

/**
 * 乐观回显撤回键（= message_end 数值时间戳落稿键 m-<timestamp>——同源
 * 铸出，键律单源）。submit 腿乐观回显先持键，失败撤回（droppedMessage）
 * 按键定位，不靠尾部位置（撤回前可能有后续帧追加）。
 */
export function echoKeyOf(timestamp: number): string {
  return `m-${timestamp}`;
}

/** 按视图键撤回消息（submit 失败撤回乐观回显——未被受理的消息不以已送达形态驻留正文） */
export function droppedMessage(state: AppState, key: string): AppState {
  // 撤回同步出清待配对账目（回显已撤——后续同文镜像失配对面，正常落正文）
  return {
    ...state,
    messages: state.messages.filter((m) => m.key !== key),
    pendingEchoes: state.pendingEchoes.filter((p) => p.key !== key),
  };
}

/**
 * 乐观回显入账（webui-face#1 回显/镜像去重单源律的回显腿）：append 定稿形
 * user 位（键 = echoKeyOf(timestamp)）+ 登记待配对账目（会话域隔离——他
 * 会话同文镜像不配对）——服务端同会话同文镜像到达时由 message_end 吸收腿
 * 配对吸收。submit 成功路径专用（失败腿走 droppedMessage 撤回并出账）。
 *
 * 图块补位（剪贴板附件批——03 §10.4 批注⑥）：imageCount = 随行附件数——
 * 回显行不落 images 位（dataURL 是待上传暂存形非 ref 形），图在场事实以
 * IMAGE_PAIR_TOKEN 内嵌 text 承载（「看这张[图片]」——诚实占位呈现）；配对
 * 账 text 同用比较文本（镜像吸收腿 pairTextOf 两路同形）。投影重载让位后
 * 由快照行（带真 images 位）接替真图渲染。缺省 0 = 纯文提交零漂移。
 */
export function echoedUserMessage(
  state: AppState,
  sessionId: string,
  text: string,
  timestamp: number,
  imageCount = 0,
): AppState {
  // 比较文本 = 正文 + 每图一枚占位 token（回显与镜像/投影对账共键）
  const pairText = pairTextOf(text, imageCount);
  const key = echoKeyOf(timestamp);
  return {
    ...state,
    messages: [...state.messages, { key, role: 'user', text: pairText, streaming: false }],
    pendingEchoes: [...state.pendingEchoes, { sessionId, key, text: pairText }],
    // 回显时刻入账（runSeedAt 种子源——客户端钟；服务端镜像到达时吸收回显
    // 不更新此位，两源同刻近似）
    lastUserAt: timestamp,
  };
}

/**
 * 投影拉取落座（正确性层——整段重置正文，活体尾巴清场）。
 *
 * onopen 交错窗对账（E4）：App 侧 onopen 恒重拉投影，fetch 异步窗内到达的
 * session 族终结帧（message_end/tool_execution_end）先落稿——快照若早于该
 * 帧的 durable 记录（服务端 GET 先处理），整段重置会抹除已落稿帧，而长连接
 * 内 session 族无重发（不自愈）。落座时对账：**快照已含的不重复推**（投影
 * 副本即真源——live 副本让位）；**快照未含的已落稿帧不抹**（记录晚于快照
 * ——续接投影尾，时序上必后于全部快照消息）。
 *
 * 对账键律（卡②③ seq 身份升位——03 §10.4 L9 定谳〔2026-10-07 第十二轮深扫
 * 批〕：主判 = seq 身份集合，文本多重集降为逐行降级档；文本多重集根修注
 * 〔两钟域不可配〕维持——live 正文行 m-<数值> 键的时间戳是**构造钟**（回显
 * = 浏览器 submit 时刻；message_end 落稿 = driver loop pushAll 构造时刻），
 * 投影消息 timestamp 是 **durable 追加钟**（reseedTimeline timeOf =
 * events[seq].time）——两钟域永不相等，数值全等判据结构性恒假）：
 * - live 行携 seq（message_end 落稿贴信封外挂位 / 前轮投影行带 wire seq）→
 *   **seq 身份集**对账：快照含该 seq → 让位（投影已含本体——身份优先于
 *   文本：历史同文计数错耗与文本改写歧义一刀切断，身份不依赖文本——空
 *   文本 assistant 轮同有 durable 身份，空行对账天然闭洞）；不含 → 保位
 *   （记录晚于快照——交错窗续接投影尾）。
 * - 降级判据 = **逐行**（live 行或快照行任一侧 seq 缺席即走 (role,text)
 *   多重集/回显配对账——混版本误降级问题同被逐行判据吸收，不许整批开关）：
 *   回显行系客户端铸造（键 m-<客户端钟>，无 seq）恒走回退路，非仅旧服务端
 *   形态；「空文本不入集」判据维持护坏形不吞让位。多重集档：
 *   message_end 落稿/回显行 → (role,text) 多重集对账（快照侧键 =
 *   role + '\u0000' + text → 计数）：计数 > 0 → 扣减让位（投影副本即
 *   真源）；计数尽 → 保位。遍历维持 state.messages 时间序——旧同文行先
 *   消耗计数，后到的在途回显保位（天然正确）；同文多份场景按份数对账
 *   （单集判据分不清一份/两份）。
 * - toolResult 裸行（message_end 落稿、toolCallId 在场）→ **toolCallId
 *   身份集**对账（tr-<toolCallId> 键族——卡②半边零 API 先修）：快照含该
 *   id → 让位投影副本；未含 → 保位。同文工具输出不再被历史计数消耗——
 *   多重集分不清「历史同文副本」与「本 live 行的 durable 本体」，身份键
 *   才分得清（对齐「快照未含的已落稿帧不抹」条款；toolCallId 缺席坏形
 *   走多重集回退位）。
 * - 工具终结行 → toolCallId（投影 toolResult 序列化在场——与 live 行
 *   tool-<toolCallId> 身份同一）。
 *
 * 回显配对账随行命运：让位的回显行不进保留集（配对账出清——投影已含
 * 本体，重连形镜像不至）；保位的进（镜像后至仍吸收恰一份）——判定路径
 * 即多重集消耗结果（旧 pendingEchoes 前置 + 单集文本判据已随键律退役）。
 *
 * 射界三条（03 §10.4 卡②定谳原文）：连接即当下不翻（对账只在拉取时刻、
 * 不重放历史——无重放游标，断线重连 = 重拉投影 + 续听，本位只立身份位非
 * 游标位）；seq 不进模型上下文（ViewMessage 呈现层——seq 不入任何 prompt
 * 面、不呈现给用户；重播种转换天然不携 seq）；白名单律类比（seq 是内部
 * 身份键非用户面词汇——05 §3.1 字段白名单律同精神）。
 */
export function loadedMessages(state: AppState, messages: readonly unknown[]): AppState {
  const views: ViewMessage[] = [];
  let seq = state.seq;
  let lastUserAt: number | null = null;
  // 对账索引四面（卡②③ seq 身份升位——03 §10.4 L9 定谳）：快照 seq 身份集
  //（主判——wire seq 逐消息收集）/ 快照正文多重集（键 = role + '\u0000' +
  // text → 计数；空文本不入集——坏形不吞让位判据；降级档）/ 快照 toolCallId
  // 集（tool- 终结行与 tr- toolResult 裸行两键族共用——身份同一）。数值时间
  // 戳集已退役——live 构造钟与投影追加钟两钟域永不相等，全等判据结构性恒假
  //（对账键律详见函数头注）
  const snapSeqs = new Set<number>();
  const snapTextCounts = new Map<string, number>();
  const snapToolIds = new Set<string>();
  for (const message of messages) {
    seq += 1;
    const error = errorMessageOf(message);
    const timestamp = messageTimestamp(message);
    const role = messageRole(message);
    const content = messageContent(message);
    const text = textOf(content);
    // image-ref 块两消费：images 位（投影行呈现供源）+ 配对 token（比较文本）
    const images = imageRefsOf(content);
    const source = messageSource(message);
    // wire seq 收集（投影拉取腿应答逐消息带 seq 的消费半边）：typeof number
    // 判（坏形/旧服务端缺席不进集——缺席行逐行降级）；随投影行携带（二次
    // 重连时投影行作为 live 行参与 seq 身份路径）
    const wireSeq = messageSeq(message);
    if (wireSeq !== undefined) snapSeqs.add(wireSeq);
    // 压缩分隔行判据位（批 D·⑤——线协议加法位）：只认布尔 true 且只加于 source='compaction'
    // 载体（false / 缺席 / 坏形 / 非载体消息带位皆不落——旧服务端应答无此位 = 全孤儿
    // 语义零漂移）
    const surfaceApplied = messageCompactionSurfaceApplied(message);
    // 快照多重集键 = 比较文本（图块补位——批注⑥）：image-only 行 text 空串
    // 因 token 非空入集（「空文本不入集」判据在比较文本面上维持——纯空文
    // 无文无图仍不入，坏形不吞让位护律不动）
    const pairText = pairTextOf(text, images.length);
    if (pairText !== '') {
      const snapKey = role + '\u0000' + pairText;
      snapTextCounts.set(snapKey, (snapTextCounts.get(snapKey) ?? 0) + 1);
    }
    const toolId = messageToolCallId(message);
    if (toolId !== null) snapToolIds.add(toolId);
    views.push({
      key: `p#${seq}`,
      role,
      text,
      ...(error !== undefined ? { error } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(surfaceApplied && source === 'compaction' ? { compactionSurfaceApplied: true } : {}),
      // images 位（批注⑥）：image-ref 块逐枚映射——Transcript 据此渲染 img；
      // 零图不落键（旧消息形零漂移）
      ...(images.length > 0 ? { images } : {}),
      ...(wireSeq !== undefined ? { seq: wireSeq } : {}),
      streaming: false,
    });
    // toolResult 行附加铸 ⚙ 终结行（第十一轮深扫 laneG L8-3）：活体窗内同一
    // 工具调用呈两行（message_end 裸行 + tool_execution_end ⚙ 终结行），投影
    // 重载后 live ⚙ 行随 snapToolIds 对账被撤——投影腿铸同形行补位
    // （toolResultLine 单源），重连前后呈现一致：失败分档（isError）与工具名
    // （toolName，缺席回退 toolCallId——活体腿映射缺席同律）不丢。身份锚
    // （toolCallId）在场才铸——对账键律成立形（同拍必撤 live ⚙ 行，不双份）；
    // 缺席（坏形）裸行独存不铸（live ⚙ 行无从被撤，铸则双份）。裸行保留
    //（原始输出正文——与活体 message_end 落稿同形）；⚙ 行不入多重集（派生
    // 视图非快照本体——对账仍按裸行 (role,text) 原形）
    if (role === 'toolResult' && toolId !== null) {
      seq += 1;
      views.push({
        key: `p#${seq}`,
        role: 'tool',
        text: toolResultLine(messageToolName(message) ?? toolId, messageToolIsError(message)),
        streaming: false,
      });
    }
    // 投影内末条 user 时刻入账（中途附着/重连场景的收尾行种子锚——投影是
    // 正确性层真源，服务端钟优先于观察钟）
    if (role === 'user' && typeof timestamp === 'number') lastUserAt = timestamp;
  }
  // 交错窗对账（E4）：活体已落稿且快照未含的终结帧不抹——流式尾巴（投影
  // 接管——终稿后至自会再落）与 run 收尾行（瞬时追加位重拉即清，既有律）除外
  //；问答收场瞬时行同律（挖掘 37 轮件 4——live-only，投影重建诚实消失）
  const kept: ViewMessage[] = [];
  const keptEchoKeys = new Set<string>();
  for (const m of state.messages) {
    if (m.streaming || m.role === RUN_CLOSE_ROLE || m.role === ASK_DECISION_ROLE) continue;
    // ---- seq 身份集主判（卡②③客户端对账腿——03 §10.4 L9 定谳③）----
    // live 行携 seq（message_end 落稿贴信封位 / 前轮投影行带 wire seq）→ 按
    // durable 身份对账，身份优先于文本：快照含该 seq → 让位（投影已含本体
    // ——文本改写歧义一刀切断；不进 kept/不进 keptEchoKeys，也不消耗多重集
    // 计数——身份与文本两账分立）；不含 → 保位续接投影尾（记录晚于快照
    // ——历史同文副本不吞新行，多重集分不清的、身份分得清）
    if (m.seq !== undefined) {
      if (snapSeqs.has(m.seq)) continue; // 让位——投影已含本体
      kept.push(m);
      // user 行保位时种子锚推进（沿 numericKeyOf(m.key) 既有取值形——m-<ts>
      // 键解析构造钟数值；非数值键形 ts === null 不推进）
      if (m.role === 'user') {
        const keptTs = numericKeyOf(m.key);
        if (keptTs !== null) lastUserAt = keptTs;
      }
      continue;
    }
    // ---- 降级档（逐行降级判据：本行无 seq——旧帧/回显行/工具行/派生行）----
    const ts = numericKeyOf(m.key);
    if (ts !== null) {
      // 正文多重集对账：本体已在快照（计数 > 0）→ 扣减让位（投影副本即真源
      // ——不重复推）；计数尽（快照未含——记录晚于快照）→ 保位续接投影尾。
      // 遍历维持时间序——旧同文行先消耗计数，后到的在途回显在计数尽后保位
      // 比较文本（图块补位——批注⑥）：echo 行 token 已内嵌 text（images 位
      // 缺席——计数 0 恒原文）；镜像 live 行 images 位分立（纯文 + 每图一枚）
      // ——两路经 pairTextOf 归一到与快照侧同键
      const pairText = pairTextOf(m.text, m.images?.length ?? 0);
      const snapKey = m.role + '\u0000' + pairText;
      const count = pairText !== '' ? (snapTextCounts.get(snapKey) ?? 0) : 0;
      if (count > 0) {
        snapTextCounts.set(snapKey, count - 1);
        continue; // 让位——回显让位形配对账随之出清（不进 keptEchoKeys）
      }
      if (m.role === 'user' && state.pendingEchoes.some((p) => p.key === m.key)) {
        keptEchoKeys.add(m.key); // 在途回显保位——配对账保留（镜像后至仍吸收）
      }
      kept.push(m);
      if (m.role === 'user') lastUserAt = ts; // 保留位晚于快照——种子锚随之推进
      continue;
    }
    const toolId = toolKeyOf(m.key);
    if (toolId !== null && !snapToolIds.has(toolId)) {
      kept.push(m); // 工具终结行：快照未含该 toolResult——live 行存活
      continue;
    }
    // toolResult 裸行身份对账（卡②半边）：身份来自载荷 toolCallId，不消耗
    // 多重集——同文历史副本不吞新 live 行（快照未含的已落稿帧不抹）；快照
    // 已含该 id → 让位投影副本（不进 kept）
    const trId = trKeyOf(m.key);
    if (trId !== null && !snapToolIds.has(trId)) {
      kept.push(m);
    }
  }
  return {
    ...state,
    messages: [...views, ...kept],
    seq,
    // 配对账：在途回显保位者保留（镜像后至吸收恰一份），其余出清（投影已含
    // 本体或回显已让位——原整段出清律）
    pendingEchoes: state.pendingEchoes.filter((p) => keptEchoKeys.has(p.key)),
    lastUserAt,
  };
}

/**
 * 终态状态行判据（E2 连带面——run 在飞信号的排除半边）：agent_end aborted
 * 与重试终局揭示的 ✗ 形是「run 已收口」的呈现，不计入在飞信号（打断键闲态
 * 诚实禁用）。词面与 agent_end/retry_wait_end 两发射位单源同文——改词必同步。
 */
export function isTerminalStatus(status: string): boolean {
  return status === '⏹ 已中止' || status === '✗ 失败' || status.startsWith('✗ 失败 · ');
}

/**
 * 回执型状态行判据（第九轮 laneE2 件1——run 在飞信号的排除半边之二）：档位
 * 切换回执（思考级别/沙箱模式）是驻留型 status 非 run 进度——runInFlight 第
 * 二信号不得计入。修前形：切档后闲态打断键伪使能驻留至下一 run；SSE 受理尾
 * 快照补帧（laneF 笔7）使重连/新开页观众复活陈回执同形伪使能。
 *
 * 闭集词面前缀匹配（词面清单与来源——客户端树隔离不 import host 件，改回执
 * 模板必同步本表；词面形锁见 frames.test 词面→布尔表）：
 * - 「思考级别：」← thinkingLevelReceipt（host/session-tier-copy.ts 回执
 *   单源；tui-entry /thinking 选档与 webui 桥 PUT 应答尾两发射位同文，经
 *   通道核 setStatus 扇出到达 SPA）
 * - 「沙箱模式：」← sandboxModeReceipt（同上单源；/sandbox 选档与 PUT）
 *
 * 盘点注：webui 可见 setStatus 生产者全集 = 上述两族回执 + 插件面
 * ctx.ui.setStatus（开放词汇不可闭集分类——维持进度型缺省计入在飞，保守向：
 * 宁可伪使能不可漏使能）+ 客户端本造进度行（工具执行/重试呈现，frames 内
 * 直写非 setStatus 帧）。
 *
 * 已知边界（前缀碰撞——闭集词面前缀匹配的结构性例外）：插件 ctx.ui.setStatus
 * 开放词汇若恰以「思考级别：」/「沙箱模式：」前缀开头会被误分类为回执——run
 * 在飞时该插件状态行驻留使打断键漏使能（「宁可伪使能不可漏使能」保守向的反
 * 向例外形，仅此碰撞形漏）；闭集扩面前缀位在册（回执单源 host/session-tier-
 * copy.ts 新增回执前缀时必同步扩本表——漏扩是误计入向，与本边界误排除向对
 * 偶）。挂账注：如需彻底方案（词汇位显式标记回执/进度而非词面嗅探）另立题
 * ——现状闭集前缀位维持。
 */
export function isReceiptStatus(status: string): boolean {
  return status.startsWith('思考级别：') || status.startsWith('沙箱模式：');
}

/** 会话清单落座（成功即撤失败旗——失败行只随最新一次装载结果呈现；total 随批落座，缺席 = 不披露） */
export function loadedSessions(state: AppState, sessions: readonly ClientSessionSummary[], total?: number): AppState {
  return { ...state, sessions, sessionsTotal: total, sessionsFailed: false };
}

/** 会话清单装载失败落旗（空态呈现失败行——与真空态分立，不假声明「暂无会话」） */
export function failedSessions(state: AppState): AppState {
  return { ...state, sessionsFailed: true };
}

/**
 * 会话切换（正文/todo 归零——onopen 重拉投影回填；配对账与工具名映射同步
 * 出清：旧会话在飞回显的镜像随切换被 activeId 守卫丢弃，账目不滞留污染新
 * 会话配对；旧会话工具名映射对新会话 id 无意义，整段清）。
 */
export function setActiveSession(state: AppState, sessionId: string | null): AppState {
  return {
    ...state,
    activeId: sessionId,
    messages: [],
    todo: null,
    status: null,
    pendingEchoes: [],
    toolNames: {},
    toolPreviews: {}, // 尾行账随切换整清（toolNames 同律——旧会话预览对新会话无意义）
    lastPreviewToolId: null,
    // run 活体窗随会话切换整段清（新会话的收尾行/打断键面由新流重开——
    // 旧会话的观察窗对新会话无意义）
    runActive: false,
    runStartedAt: null,
    runSeedAt: null,
    runToolCount: 0,
    runRetryCount: 0,
    runCountsPartial: false, // 部分观察旗随 run 账整段清（旧会话窗对新会话无意义）
    retryContinuation: false,
    pendingFailReason: null, // 持有档随切换出清（旧会话退避窗对新会话无意义）
    lastUserAt: null,
  };
}

/** todo 投影落座 */
export function loadedTodo(state: AppState, todo: readonly ViewTodo[] | null): AppState {
  return { ...state, todo };
}

/* ---------------- AgentMessage 形状探取（未知形容错——投影真源是服务端） ---------------- */

function messageRole(message: unknown): string {
  if (typeof message === 'object' && message !== null && 'role' in message && typeof message.role === 'string') {
    return message.role;
  }
  return 'unknown';
}

function messageContent(message: unknown): unknown {
  if (typeof message === 'object' && message !== null && 'content' in message) {
    return (message as { content: unknown }).content;
  }
  return '';
}

function messageTimestamp(message: unknown): unknown {
  if (typeof message === 'object' && message !== null && 'timestamp' in message) {
    return (message as { timestamp: unknown }).timestamp;
  }
  return undefined;
}

/**
 * 快照消息 wire seq 抽取（卡②③客户端对账腿——投影拉取腿应答逐消息带 seq
 * 的消费半边，03 §10.4 L9 定谳①）：typeof number 判（坏形/旧服务端缺席回
 * undefined——缺席行逐行降级走多重集路径）；呈现层内部位——不进模型上下文、
 * 不呈现给用户（射界见 loadedMessages 头注）。
 */
function messageSeq(message: unknown): number | undefined {
  if (typeof message === 'object' && message !== null && 'seq' in message) {
    const value = (message as { seq: unknown }).seq;
    if (typeof value === 'number') return value;
  }
  return undefined;
}

/**
 * 消息 source 位抽取（user 归因源——compaction 载体分流判据的数据半边）：
 * 非串/空串不落位（坏形容错——缺席视为普通 user 向后兼容，message_end 落稿
 * 与投影 loadedMessages 两路同律）
 */
function messageSource(message: unknown): string | undefined {
  if (typeof message === 'object' && message !== null && 'source' in message) {
    const value = (message as { source: unknown }).source;
    if (typeof value === 'string' && value !== '') return value;
  }
  return undefined;
}

/**
 * 压缩分隔行判据位抽取（批 D·⑤——线协议加法位的消费半边）：只认布尔 true
 * （其余值 / 缺席视为不带位——坏形容错，旧服务端应答零漂移）。
 */
function messageCompactionSurfaceApplied(message: unknown): boolean {
  if (typeof message === 'object' && message !== null && 'compactionSurfaceApplied' in message) {
    return (message as { compactionSurfaceApplied: unknown }).compactionSurfaceApplied === true;
  }
  return false;
}

/**
 * m-<数值> 键解析（message_end 落稿/回显键族识别——E4 交错窗对账据此走
 * (role,text) 多重集对账腿；数值本身是构造钟，不再作身份判据〔两钟域不可
 * 配——见 loadedMessages 头注〕；非本形回 null）。
 *
 * 撞车消歧后缀容差（webui-state L1）：messageKey 撞车叠的 `#<n>` 序号后缀
 * 在此剥除——消歧键与裸键解析到同一数值（对账/种子锚不因后缀掉档，否则
 * 消歧行掉出多重集分支整行丢）。
 */
function numericKeyOf(key: string): number | null {
  if (!key.startsWith('m-')) return null;
  const digits = key.slice(2).split('#', 1)[0] ?? '';
  if (digits === '') return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

/** tool-<toolCallId> 键解析（工具终结行键族——E4 对账与投影 toolResult 身份同一；非本形回 null） */
function toolKeyOf(key: string): string | null {
  return key.startsWith('tool-') ? key.slice(5) : null;
}

/** tr-<toolCallId> 键解析（toolResult 裸行身份键族——卡②半边；与 tool- 前缀分立防撞；非本形回 null） */
function trKeyOf(key: string): string | null {
  return key.startsWith('tr-') ? key.slice(3) : null;
}

/** 投影 toolResult 消息的 toolCallId 抽取（E4 对账索引半边——非本形/坏形回 null） */
function messageToolCallId(message: unknown): string | null {
  if (typeof message === 'object' && message !== null && 'toolCallId' in message) {
    const value = (message as { toolCallId: unknown }).toolCallId;
    if (typeof value === 'string') return value;
  }
  return null;
}

/**
 * 投影 toolResult 消息的工具名抽取（第十一轮深扫 laneG L8-3——messageToolCallId
 * 同族安全读取位，⚙ 终结行铸造供名）：非本形/空串/坏形回 null，调用面回退
 * toolCallId（活体腿映射缺席同律）；非 toolResult 行不读（调用面 role 判前置）
 */
function messageToolName(message: unknown): string | null {
  if (typeof message === 'object' && message !== null && 'toolName' in message) {
    const value = (message as { toolName: unknown }).toolName;
    if (typeof value === 'string' && value !== '') return value;
  }
  return null;
}

/**
 * 投影 toolResult 消息的失败位抽取（L8-3）：isError 是数据契约位非默认位——
 * 恰 true 才失败分档；缺席/false 按成功呈现（向后兼容，活体腿 result.isError
 * 同判据同源）
 */
function messageToolIsError(message: unknown): boolean {
  if (typeof message === 'object' && message !== null && 'isError' in message) {
    return (message as { isError: unknown }).isError === true;
  }
  return false;
}

function partialContent(partial: unknown): unknown {
  return messageContent(partial);
}
