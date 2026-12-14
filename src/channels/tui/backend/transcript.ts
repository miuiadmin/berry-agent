/**
 * 直播路行集模型与渲染归约（07 §4.1 直播路渲染单源 + 呈现面件 1/9——批 10e）。
 *
 * - **消息事件是唯一渲染源**：assistant 文本/思考/工具调用随 message_start/
 *   update/end、工具结果随 toolResult 的 message_end（本仓消息载荷在 end——事件
 *   形 2026-09-06 冷读注记对齐）；`tool_execution_*` 是执行层锚点正文零渲染
 *   （状态面消费归 TuiBackend）；
 * - **思考前缀行**（批 10i R1）：流式槽渲染 = 思考行前缀 + doc 行——折叠单行
 *   标签（缺省，省 scrollback）/ 展开体两档，`thinking.toggle`（Wave 8 R154 起缺省
 *   leader 和弦 ctrl+x t）会话级开关；定稿换装时
 *   思考行升位独立 thinking 块（同函数两渲染——冻结跳行不漂移）；
 * - **工具卡定稿形**（批 10i R4）：toolCall 入在飞账不落行（直播路在飞期零
 *   正文行），toolResult 按 toolCallId 配对落三态卡（✓/✗/⏹——中止走
 *   details 结构化标记）；折叠 = 卡头 + 尾 5 行预览（`tools.toggle-expand` 会话级
 *   展开——Wave 8 R154 起缺省 leader 和弦 ctrl+x o）；
 *   投影走查毕的在飞孤儿兜底 ⚙ 简行、配对到达撤销——两路收敛同形；
 * - **组窗两族**（07 §4.1 V-3 注⑩ 符号册 exec 折叠组词条 + 探索组卡批
 *   词条——R4 到达即落在 exec/探索两族翻档）：exec（bash）与探索（read/
 *   ls/find/grep——宿主内建只读族白名单）toolResult 到达不即时落卡、**单
 *   组窗**内暂存；**异族 toolResult 到达即收口**（窗边界泛化——单窗账，
 *   呈现序保真；窗内失败/中止**不切窗**——2026-12-02 R43 翻档，07 §4.1 L196
 *   R29/spec-7：失败由条目行尾 `(exit N)` 标注）；窗收口余位（直播路 =
 *   agent_end / 真用户消息边界，投影路 = user 消息段切分近似）统一求值——
 *   探索族 N≥2 落探索组卡（`已探索 N 项` + 归并动词子行——同工具相邻成功
 *   归并去重），N<阈值逐条补落 R4 既有卡形；孤儿在飞不入 N 不入组卡；exec
 *   折叠组卡随 R43 退役（非探索 exec 每命令独占一卡——到达即落 R28 compact
 *   形，spec-9）；其他工具到达即落律不变；
 * - **流式三段**（呈现面件 1 批 10h R1 三段化）：流式期 **markdown 直推**
 *   （streaming 槽携 StreamingMarkdown——增量装配 + 稳定面计量；doc = null
 *   为纯文本降档——字节帽超标回退形）、message_end 定稿换装（摘槽 →
 *   markdown 定稿块 + ⚙ 行）；槽携 **epoch**（每条 message_start 递增——
 *   main-screen 冻结账的槽同一性判据）；
 * - **流式单槽守卫**：repaint 切入 running 条目开的占位槽遇下一条 assistant
 *   message_start 重开时先摘旧槽（占位容器不孤儿滞留正文）；
 * - **帽 = 块数**（一个 Markdown 块一子行——呈现面件 1 滚动帽语义）：行集保留
 *   帽内最近段（内存上限语义；v1 保守值——实测定值回填挂主屏实装批校准）；
 * - **非聚焦摘要行**（呈现面件 9——机制已退役：V-1 笔2 瀑布退役 / V-0 注①
 *   聚合律）：曾在 agent_start ⧗ 瞬时追加、agent_end 按终态 ✓/✗/⏹ 各追加
 *   一行（不进行集、行首段 = 档位符号 + 会话短 id）；现非聚焦事件在
 *   applyEvent 全忽略——非聚焦呈现归 JobPanel 固定区与收口行（见 applyEvent
 *   注），不进行集不占帽。
 * - **渲染行提取单源**（批 10f-4）：renderBlockStyledLines 块 → 带样式行集
 *   （管线本体）——主屏 MainScreen 直写（renderBlockLines 的 ANSI 序列化形）
 *   与件 8 回看器 cell 写出（StyledLine 直消费）共用同一管线（07 件 8「数据源
 *   = 复用主屏同一渲染管线——同输入同行集、零第二渲染器」条款）；恒一致的
 *   是管线非范围（主屏按帽 / 回看器全量——帽经 LiveTranscriptOptions 参数化）。
 */
import type { AgentEvent } from '../../../agent/index.js';
import { isStandardMessage, type AgentMessage, type NotifyLevel } from '../../../contracts/index.js';
import {
  DIM_STYLE,
  ellipsize,
  graphemeWidth,
  sanitizeDisplayText,
  splitGraphemes,
  stringWidth,
  wrapText,
  type CellStyle,
  type ColorValue,
} from '../../engine/index.js';
import { DEFAULT_THEME, readableColorOn, statusStyle, type ResolvedTheme } from '../theme/index.js';
import { StreamingMarkdown } from '../markdown/streaming.js';
import {
  capStyledLine,
  docRowToStyledLine,
  measureTerminalWrap,
  styledLineToAnsi,
  type StyleRun,
  type StyledLine,
} from './ansi-rows.js';
import { thinkingSettledBeforeText } from './stream-pacer.js';
import { MarkdownDoc, type RowsSource } from '../markdown/markdown.js';
import { processLinkContext, type LinkRenderContext } from '../markdown/link-display.js';
import { renderThinkingStyledLines, thinkingPreviewFor, type ThinkingView } from '../blocks/thinking.js';
import {
  cardBodyStyledOf,
  defaultCardExpanded,
  diffBodyOf,
  humanizeGuardedOutput,
  isBuiltinToolName,
  renderToolCardStyledLines,
  sanitizeLineText,
  toolDisplayName,
  type ExploringGroupEntry,
  type ToolCardGroupData,
  type ToolCardRenderInput,
  type ToolCardStatus,
} from '../blocks/tool-card.js';
import {
  argKeyZh,
  TOOL_RUN_MARK,
  lastCcrEntryOf,
  compactionSeparatorLine,
  type UiForkEditAnchor,
} from '../../../contracts/index.js';
import { CURSOR_MARK } from '../panels/panel-chrome.js';
import { DIM_STATUSES, STATUS_MARKS } from '../panels/todo-panel.js';
import { ACTION_CATALOG } from '../keys/registry.js';
import type { CompactionSurfaceMarker, SessionEnvelope, TodoItem } from '../../types.js';

export type { StyleRun, StyledLine } from './ansi-rows.js';
// 压缩分隔行判据位（批 D·⑤——channels 契约面定义；本件消费位就近再导出，测试与
// 装配侧免绕 types.js）
export type { CompactionSurfaceMarker };

/**
 * 主屏滚动帽定值（07 §4.1「屏幕模型双形态」：帽值随主屏实装批实测定值回填、
 * 规范不预写数字。批 10f-3 性能回归锁建锁：四指标 wall-time 面不覆盖块帽
 * 〔内存上限语义〕——v1 维持保守值 500 块，实机校准注记留批 12 host 装配）。
 * 批 10f-4 参数化：本值降级为缺省帽（主屏调用面零变化）；回看器全量档经
 * LiveTranscriptOptions.blockCap 传 Number.POSITIVE_INFINITY（全量 durable
 * 正文不被截——perf-lock 全量档回归锁）。
 */
export const TRANSCRIPT_BLOCK_CAP = 500;

/**
 * 错误块行数帽（2026-09-20 TUI 修复组 1 批 F5——首行摘要语义定值 5：
 * 保 4 行详情 + 1 行截断标记；与工具卡折叠预览 CARD_PREVIEW_LINES=5 同档）。
 */
const ERROR_PREVIEW_LINES = 5;

/** ⚙ 行 / ↳ 行的参数与结果简述显示宽帽（列） */
const BRIEF_WIDTH = 40;

/**
 * 非内建工具参数简述（紧凑 JSON 形）显示宽帽（列——TUI 对标 Codex 批 R17
 * 之二：整段帽 40 → 60；超宽整字截断 `…`，渲染位放不下再折 `  └ ` 续行槽）
 */
const COMPACT_JSON_BRIEF_WIDTH = 60;

/**
 * 行块（帽单位——blockCount 即帽额度）。streaming 槽是行集末块的瞬时态
 * （定稿摘槽换装）；其余为 durable 块（repaint 投影重建的同构物）。
 */
export type TranscriptBlock =
  | {
      /** user 块（界面美化役批⑦三要素：› 前缀 bold+dim / 背景带 / 上下空行包夹） */
      readonly kind: 'user';
      readonly text: string;
      /** 主题（背景带键源——R83 起取 historyPromptBg：探测在场按明暗混合、探测缺席走色深回退带；16 档无带） */
      readonly theme: ResolvedTheme;
    }
  | { readonly kind: 'markdown'; readonly doc: MarkdownDoc }
  | {
      /** 思考块（批 10i R1——定稿形：斜体 + thinkingText 色，折叠标签/展开体两档） */
      readonly kind: 'thinking';
      readonly text: string;
      readonly expanded: boolean;
      readonly theme: ResolvedTheme;
      readonly toggleHint: string;
      /**
       * 思考段时长 ms（V-2 笔2 注④——本地钟：thinking 首增量到达 → settled）。
       * 缺席 = repaint 投影形（历史消息无消费端钟账）——标签诚实无时长形。
       */
      readonly durationMs?: number;
      /** 体 doc（换装时一构——repaint 免重解析） */
      readonly doc: MarkdownDoc;
    }
  | {
      /** 工具卡（批 10i R4——toolResult 按 toolCallId 配对落卡的三态定稿形） */
      readonly kind: 'tool-card';
      readonly name: string;
      readonly brief: string;
      readonly status: ToolCardStatus;
      readonly body: readonly string[];
      /**
       * 卡体按行旁挂 ANSI 游程（挖掘 49 轮件 B）：与 body 等长对齐、null =
       * 单色行；整席缺席（diff 档 / background / 旧投影）= 单色回落。铸入位
       * = buildToolCard 非 diff 非 background 腿（bash 同走——TUI 对标 Codex 批
       * R17 之一：exec 输出窗折叠叠 DIM / 展开原色的游程单源）。
       */
      readonly bodyRuns?: readonly (readonly StyleRun[] | null)[];
      readonly diff: boolean;
      /** 补丁应用失败专卡旗标（R113 ②——edit isError 时 diff: false + patchFailed: true） */
      readonly patchFailed?: boolean;
      /** 显式退出码（R118 ①——bash 中止合成 exitCode: 1 或 details.exitCode） */
      readonly exitCode?: number;
      /** 传输/调用级错误旗标（R117 乙 B3——MCP details.transportError === true 透传） */
      readonly transportError?: boolean;
      /**
       * diff 段行号源（07 §4.3 ⑥——edit 成功回执注入）：operations[].startLine
       * 按补丁段序对齐（undefined 填充——add/delete/缺席段）；整缺席 = 号槽
       * 整列空白（诚实缺席）。铸入位 = buildToolCard edit 补丁腿。
       */
      readonly diffStartLines?: ReadonlyArray<number | undefined>;
      readonly expanded: boolean;
      readonly theme: ResolvedTheme;
      /**
       * 执行时长（挖掘 49 轮件 C）：主位 = bash 真执行时长 details.durationMs、
       * 回退档 = toolResult.timestamp − assistant.timestamp 差值（含调度延迟）。
       * 消费位 = exec 展开态收尾结果行 ` • {时长}` dim（R28 批注——状态行在折叠态
       * 退役、展开态以结果行回归）。
       */
      readonly durationMs?: number;
      /** 展开键提示（tools.toggle-expand 键名——预览省略行文案随册） */
      readonly toggleHint: string;
      /** 插件渲染腿载荷（renderResult 现调事实——2026-09-17 收官批③；缺席 = 宿主缺省卡体） */
      readonly renderInput?: ToolCardRenderInput;
      /**
       * exec 折叠组数据（07 §4.1 V-3 注⑩ 符号册词条）：在场 = 组卡变体
       * （窗收口 N≥3 时铸入）；缺席 = R4 逐卡既有形。组卡不携 renderInput/
       * durationMs（组级聚合面——插件腿与单卡时长机制不进组卡）。
       */
      readonly group?: ToolCardGroupData;
    }
  | { readonly kind: 'tool-call'; readonly name: string; readonly brief: string; readonly toolCallId?: string }
  | { readonly kind: 'tool-result'; readonly brief: string; readonly toolName?: string }
  | {
      /**
       * 被拒命令简行块（R114 ③——07 §4.1 L196；对标来源 codex Declined 简行）：
       * 审批被拒的命令不入探索组亦不入三态卡，单独落 `$ cmd` + `已拒绝` dim、无输出。
       */
      readonly kind: 'tool-declined';
      readonly label: string;
      readonly isCommand: boolean;
    }
  | {
      /**
       * 错误块（2026-09-19 P0 静默链修复批——07 §4.1）：assistant 失败终态的
       * errorMessage 正文落位（stopReason=error 形——模型调用失败是消息数据非
       * 异常）；直播（message_end 定稿展开）与投影重建（loadProjection）两路
       * 同源经 appendAssistantFinal 单点收敛。
       */
      readonly kind: 'error';
      readonly text: string;
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 压缩时间线分隔块（07 B2 批 2——摘要载体 user 消息的替换呈现形）：
       * 载体本体（source='compaction' 的 user 消息——可能是数千字摘要）零
       * user 块直呈，落一行 dim 分隔线「── 已压缩 N 条对话 ──」（回合记账
       * 线族同款）。count = CCR 标记段末行解析的遮蔽条数；缺席 = CCR 批前
       * 历史载体降级形「── 已压缩 ──」。批 D·⑤：只为**生效**摘要载体落块
       * （判据见 compactionSeparatorBlockOf / appendCompactionSeparator）。
       */
      readonly kind: 'compaction';
      /** 已压缩对话条数（旧载体降级形缺席） */
      readonly count?: number;
    }
  | {
      /**
       * 会话头卡（07 §4.1 2026-10-10 R-7 durable 首块 → 2026-12-02 R29/spec-1
       * 去框翻档）：转录区首块的平面形卡（对标来源 codex session header 同构
       * ——1 前导空行 + 两列缩进标题行 + 目录行 + 可选权限行，无框线；「框语言
       * 退役」V-0 注③的旧例外随批退役——头卡不再画框）。值随会话装配快照、
       * 构造期一次定格（repaint 投影 loadProjection 同源前插重铸同值——切档
       * 不回改）。前导空行归块内（首块 leadingGap=false 豁免位不动——main-screen
       * B 段同判据）。
       */
      readonly kind: 'session-header';
      /** 宿主版本（空串 = 无版本缀裸名形） */
      readonly version: string;
      /** 初始模型全形（空串 = model 行诚实缺席） */
      readonly model: string;
      /** 工作目录呈现形（空串 = 目录行诚实缺席；$HOME 下 ~ 相对形由装配位现算注入） */
      readonly directory: string;
      /**
       * 权限提示值词（R29/spec-1：建卡时沙箱模式为 danger → 装配位注入档位短词
       * 〔session-tier-copy 单源〕；缺席/空串 = 无权限行）。按建卡时档位定格，
       * 实时档位词归 footer 模式槽。
       */
      readonly permissionWord?: string;
      /**
       * 血缘行数据（R187 ②——07 L194 头卡血缘行「分叉自 <父题/短id> · 截止
       * seq N」）：非分叉会话缺席。与头卡四值不同——四值是进程级出生快照、
       * 本位随聚焦会话（每次重画重铸头卡时经 lineageOf 取值位现读）。
       */
      readonly lineage?: SessionLineageData;
      /** 构造期主题（accent/error 语义键渲染位取用——与 user/notice 块同携主题律） */
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 审批决策行块（挖掘 31 轮 [1]——07 §4.1 审批决策落史行词条）：人批
       * 决议（approve/always/reject × source=user）的 durable 落史呈现——
       * 非消息源 durable 块族（与头卡同属直播路渲染单源的第二豁免类：不经
       * message 事件——直播腿总线追加、重建腿 fold 按 seq 归位）。一行制：
       * 首游程 ✓/✗ 词面（语义色）+ 次游程 ` · ` 配对摘要（dim、折空一行化）。
       */
      readonly kind: 'approval-decision';
      /** 决议档（呈现子集三值——谓词滤除在消费侧单源 isUserApprovalDecision） */
      readonly decision: 'approve' | 'always' | 'reject';
      /** asked 配对摘要（一行化后直存；空串 = 单腿形裸词面） */
      readonly summary: string;
      /**
       * 会话级范围（2026-12-05 YOLO 线 Stage 2b-①——07 §4.1 L417 主控补充注 ②）：decision =
       * `always` 且携 `scope: 'session'` 时词面取「✓ 本会话不再询问此命令」（未落表——
       * 不呈「✓ 已总是批准」）；直播与回看两路同判
       */
      readonly scope?: 'session';
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * todo 清单快照块（挖掘 35 轮 B8——07 §4.1 todo-snapshot 词条）：
       * todo/write durable 轨迹的转录呈现（durable 非消息源块族第三员——
       * 头卡/审批决策行之后，直播腿 tool_execution_end 锚追加、重建腿
       * loadProjection 按 seq 归位）。多行块：卡头一行 + 条目每条一行；
       * 签名 diff 闸在 transcript 消费位（todoSignature——收集位不做闸）。
       */
      readonly kind: 'todo-snapshot';
      /** durable 位锚（todo/write 事件 seq——闸幂等判据；呈现不消费） */
      readonly seq: number;
      /** 快照条目（呈现投影形 TodoItem——装配从 TodoItemData 映射） */
      readonly items: readonly TodoItem[];
      /** 呈现展开态（R122——缺省 false 折叠态；由 tools.toggle-expand 会话级翻转位纳管，不回改块账） */
      readonly expanded?: boolean;
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 模型切线块（挖掘 52 轮件 B——07 §4.1 model-change 词条）：
       * session/model durable 事件的转录呈现（durable 非消息源块族第四员
       * ——头卡/审批决策行/todo 快照之后；直播腿选择器/循环柄单源闭包追加、
       * 重建腿 loadProjection 按 seq 归位）。一行制：首游程 ↻ 词面（accent）
       * + 次游程 ` · ` + 模型标识（dim）；**槽感知直播腿**——流式槽开期
       * 插槽前一位（槽恒居尾——message_update 尾块判与 message_end 摘槽
       * 两判据不破；mid-run ctrl+p 换模是显式支持场景）。
       */
      readonly kind: 'model-change';
      /** durable 位锚（session/model 事件 seq——呈现不消费） */
      readonly seq: number;
      /** 模型标识（provider 斜杠 model 全形——渲染位消毒） */
      readonly model: string;
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 宿主通知块（挖掘 53 轮件 C——05 §1.1 session/notice 词条）：会话级
       * 宿主通知（升级提示首例）session/notice durable 事件的转录呈现
       * （durable 非消息源块族第五员——model-change 之后；直播腿 tui-entry
       * 升级闭包追加、重建腿 loadProjection 按 seq 归位）。一行制：首游程
       * 四档头符（• ✓ ⚠ ✗——瞬时 notify NOTIFY_SYMBOLS 同符表）+ 档位
       * 语义色（info→secondary / success→success / warn·error→error 借键
       * 〔sandbox danger 档先例，无 warn 专用键〕）+ 次游程 ` · ` + 文案
       * （dim）。**槽感知直播腿** splice-before-slot（appendModelChange
       * 同形）。
       */
      readonly kind: 'notice';
      /** durable 位锚（session/notice 事件 seq——呈现不消费） */
      readonly seq: number;
      /** 档位四值（contracts NotifyLevel 同源） */
      readonly level: NotifyLevel;
      /** 通知文案（渲染位消毒+一行化） */
      readonly text: string;
      /**
       * 分叉血缘结构位（R187——fork 时落的血缘 notice 独有；普通通知缺席）：
       * 在场即父题 / 短 id 着 accent（规范「名与 id 用 accent 强调」）。
       */
      readonly lineage?: ForkLineageView;
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 评审 findings 块（35 池件 9——05 §1.1 session/review 词条）：评审
       * 结论（机器结构化数据——池定谳不过 prose，走 durable 事件载体）
       * session/review 事件的转录呈现（durable 非消息源块族第六员——
       * notice 之后；直播腿 appendReview、重建腿 loadProjection 按 seq
       * 归位）。卡式多行：头行 `• 评审发现 N 项`（• dim + 词 bold——todo
       * 快照卡头同谱）+ 条目行（两空格缩进 + 三档头符 •/⚠/✗ + 标题 +
       * ` · ` + `file:行域`——单行形 start==end 收 `${start}` 否则
       * `${start}-${end}`；档位语义色 info→secondary / warn·error→error
       * 借键〔notice level 同律〕、位置段 dim）+ 正文行（四空格缩进、逐行
       * 消毒+按宽 wrap）。**槽感知直播腿** splice-before-slot
       * （appendNotice 同形）。
       */
      readonly kind: 'review';
      /** durable 位锚（session/review 事件 seq——呈现不消费） */
      readonly seq: number;
      /** findings 条目集（collectSessionReviews 净化产物——六员良形） */
      readonly findings: readonly ReviewFindingItem[];
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 问答落史行块（挖掘 36 轮 [2]——07 §4.1 问答落史行词条）：ctx.ui 阻塞
       * 三件（confirm/select/input）收场的即时一行落史——ask 收场单汇点
       * （UiCore）经 dispatch 总线词 ask/settled 回灌的 **live-only 旁支**：
       * 无 seq 归位锚、不进 durable 投影源（ask 族零 durable 事件——掩码
       * 策略另立挂账），onRepaint 重建后诚实消失 = 语义（scrollback 是呈现
       * 缓存非事实源）。一行制：首游程 ↳ 词面（语义色）+ 次游程 ` · `+问题
       * （dim）+ answered 另附 ` · `+答案（accent）。
       */
      readonly kind: 'ask-decision';
      /** 收场态（单汇点真相——answered 含他端竞速答走；cancelled = 保守收场伞形） */
      readonly outcome: 'answered' | 'cancelled';
      /** 原问题文（渲染位消毒+一行化——块内存原文） */
      readonly question: string;
      /** 答案呈现段（answered 在场；cancelled 缺席） */
      readonly answer?: string;
      /** 备注呈现段（R141 questions 专用，非空才出 ` · 备注：…`） */
      readonly note?: string;
      readonly theme: ResolvedTheme;
    }
  | {
      /**
       * 回合收尾记账线块（挖掘 43 轮件 A——29 轮批 B 瞬时行 durable 化；
       * R29/spec-95 翻档——2026-12-02 TUI 对标 Codex 批 07 篇 L302 真源段）：
       * agent_end completed 腿的 recap 行（runRecapLine 产物）块账载体——
       * **live-only 旁支**（同 ask-decision 律）：无 seq 归位锚、不进 durable
       * 投影源（agent_end 信号非投影源成员），onRepaint 重建后诚实消失 = 语义
       * （scrollback 是呈现缓存非事实源）。呈现 = **2 列缩进的 dim 文本行**
       * （对标来源 separators.rs:143-158 textwrap initial/subsequent indent——
       * 超宽按列宽折行、续行同缩进；全宽 ── 补齐与 weakRule 弱线双档随批退役，
       * theme 位不再需要）。
       */
      readonly kind: 'turn-recap';
      /** recap 词面（runRecapLine 裸词面；空串 = 零行——缺席元数据不占行） */
      readonly label: string;
    }
  | {
      readonly kind: 'streaming';
      /** 槽代次（每条 assistant message_start 递增——冻结账同一性判据） */
      readonly epoch: number;
      readonly text: string;
      /** 流式 markdown 直推档（null = 纯文本降档——字节帽超标回退形） */
      readonly doc: StreamingMarkdown | null;
      /** 思考前缀（批 10i——合并思考文，槽渲染 = 思考行 + doc 行同前缀拼接） */
      readonly thinking: string;
      /** 思考体增量档（流式展开档的逐帧成本承接——与 doc 同件同律） */
      readonly thinkingDoc: StreamingMarkdown | null;
      /** 思考行已定判据（思考块全在末文本块前——冻结面可纳思考行的前提） */
      readonly thinkingSettled: boolean;
      /** 思考行渲染档（会话级开关快照——toggle 改写 + repaint 重渲） */
      readonly thinkingExpanded: boolean;
      /** 思考首增量到达时戳 ms（注④本地钟起点——'' → 非空首翻一次定格） */
      readonly thinkingStartAt: number | null;
      /** 思考最近 settled 时戳 ms（false→true 每次翻转重戳——交错形取末次收敛） */
      readonly thinkingSettledAt: number | null;
      readonly theme: ResolvedTheme;
      readonly toggleHint: string;
      /**
       * 轨道 A 折叠思考标签采样预览位（流式节拍律批①——07 篇 L220 ①；义务 #1）：折叠标签
       * 呈现与 `thinking` 原文解耦——标签取本位在场值（编排层驻留窗领沿 / 冲出时写回），
       * 窗内其他重绘（光标 / 状态 / 草稿键入）读不到最新原文。缺席 / null = 未采样，渲染
       * 按 `thinking` 现算（既有字面夹具零改）；列宽与渲染宽失配（resize 后）亦回退现算
       * ——采样文按旧宽截尾不残留。标签行在场判据仍读 `thinking !== ''`（本位只管预览文）。
       */
      readonly thinkingPreview?: { readonly text: string; readonly columns: number } | null;
    };

/**
 * 审批决策行注入窄形（挖掘 31 轮 [1]）：投影/回看路的决策载荷（seq 归位
 * 锚 + 呈现子集三值 + 配对摘要）——直播腿追加（appendApprovalDecision）与
 * 重建腿归位（loadProjection decisions 参）两消费位同形；theme 由
 * LiveTranscript 自持（消费位不传）。文件内导出窄形——contracts 零改。
 */
export interface ApprovalDecisionLineInput {
  /** 归位锚（decided 事件 durable seq——其后首条消息之前呈现；直播腿缺席不用） */
  readonly seq: number;
  readonly decision: 'approve' | 'always' | 'reject';
  readonly summary: string;
  /** 会话级范围（decided 载荷 scope 位——`always` 的会话级形；词面同直播路单源） */
  readonly scope?: 'session';
}

/**
 * todo 快照注入窄形（挖掘 35 轮 B8）：投影/回看路的快照载荷（seq 归位锚 +
 * 呈现投影条目）——直播腿追加（appendTodoSnapshot）与重建腿归位
 * （loadProjection todoSnapshots 参）两消费位同形；theme 由 LiveTranscript
 * 自持。文件内导出窄形——contracts 零改（ApprovalDecisionLineInput 同律）。
 */
export interface TodoSnapshotLineInput {
  /** 归位锚（todo/write 事件 durable seq） */
  readonly seq: number;
  readonly items: readonly TodoItem[];
}

/**
 * 模型切线注入窄形（挖掘 52 轮件 B）：投影/回看路的切线载荷（seq 归位锚 +
 * 模型标识）——直播腿追加（appendModelChange）与重建腿归位（loadProjection
 * modelChanges 参）两消费位同形；theme 由 LiveTranscript 自持（消费位不
 * 传）。文件内导出窄形——contracts 零改（ApprovalDecisionLineInput 同律）。
 */
export interface ModelChangeLineInput {
  /** 归位锚（session/model 事件 durable seq） */
  readonly seq: number;
  readonly model: string;
}

/**
 * 宿主通知注入窄形（挖掘 53 轮件 C）：投影/回看路的通知载荷（seq 归位锚 +
 * 档位 + 文案）——直播腿追加（appendNotice）与重建腿归位（loadProjection
 * notices 参）两消费位同形；theme 由 LiveTranscript 自持（消费位不传）。
 * 文件内导出窄形——contracts 零改（ApprovalDecisionLineInput 同律）。
 */
export interface NoticeLineInput {
  /** 归位锚（session/notice 事件 durable seq） */
  readonly seq: number;
  /** 档位四值（contracts NotifyLevel 同源） */
  readonly level: NotifyLevel;
  readonly text: string;
  /** 血缘结构位（R187——conversation 侧 NoticeEntry.lineage 结构兼容透传；普通通知缺席） */
  readonly lineage?: ForkLineageView;
}

/**
 * 血缘呈现窄形（R187——channels/tui 域私有呈现数据形，NoticeLineInput 同律）：
 * parentId 全形（呈现面自截短 id）、parentTitle 缺席 = 父行已删 / 无题（只给短 id）。
 */
export interface ForkLineageView {
  readonly parentId: string;
  readonly parentTitle?: string;
}

/**
 * 头卡血缘行数据（R187 ②——tui-entry sessionLineageOf 注入产物）：seedLength =
 * sessions.seed_length（「截止 seq N」）。
 */
export interface SessionLineageData extends ForkLineageView {
  readonly seedLength: number;
}

/**
 * 评审 finding 条目窄形（35 池件 9）：title/file/start/end/priority/body 六员
 * ——conversation 侧 ReviewFindingData 的结构子集（channels/tui 禁 import
 * conversation〔02 §4.1 边表〕，结构视界桥接——文件内导出窄形同律）。
 */
export interface ReviewFindingItem {
  /** 条目标题（呈现面消毒+一行化——块内存原文） */
  readonly title: string;
  /** 相对工作区根路径（呈现面剥 `./` 前缀显示） */
  readonly file: string;
  /** 起始行号（1 起——start==end 呈现收单行形） */
  readonly start: number;
  /** 结束行号（1 起含端点） */
  readonly end: number;
  /** 档位（三档闭集——conversation REVIEW_PRIORITIES 结构同源） */
  readonly priority: 'info' | 'warn' | 'error';
  /** 正文（多行自由文本——呈现面逐行消毒+缩进+按宽 wrap） */
  readonly body: string;
}

/**
 * 评审卡注入窄形（35 池件 9）：投影/回看路的评审载荷（seq 归位锚 +
 * findings 条目集）——直播腿追加（appendReview）与重建腿归位
 * （loadProjection reviews 参）两消费位同形；theme 由 LiveTranscript 自持
 * （消费位不传）。文件内导出窄形——contracts 零改（NoticeLineInput 同律）。
 */
export interface ReviewLineInput {
  /** 归位锚（session/review 事件 durable seq） */
  readonly seq: number;
  readonly findings: readonly ReviewFindingItem[];
}

/**
 * 分页页载荷（挖掘 52 轮件 A——回看器分页加载）：一窗消息 + 五族随窗切片 +
 * 更早页游标。切窗产物 = sliceHistoryWindow 单源（host 装配闭包铸造、viewer
 * 每窗独立 loadProjection 消费——零承接账）。文件内导出型——contracts 零改
 * （五族窄形同律：channels/tui 域私有呈现数据形；notices 增员 = 挖掘 53 轮
 * 件 C、reviews 增员 = 35 池件 9）。
 */
export interface HistoryPageData {
  /** 窗内消息（升序——必带 seq 形；切窗源 = 投影快照数组恒带） */
  readonly messages: readonly (AgentMessage & { readonly seq: number })[];
  /** 五族随窗切片（seq 域 [窗首消息 seq, beforeSeq)——与消息同窗归位） */
  readonly decisions?: readonly ApprovalDecisionLineInput[];
  readonly todoSnapshots?: readonly TodoSnapshotLineInput[];
  readonly modelChanges?: readonly ModelChangeLineInput[];
  readonly notices?: readonly NoticeLineInput[];
  readonly reviews?: readonly ReviewLineInput[];
  /** 更早页游标（下一页拉取的 beforeSeq——本窗首消息 seq）；null = 已到最早 */
  readonly nextBeforeSeq: number | null;
}

/** 分页页定值（挖掘 52 轮件 A 规范③——每页消息条数帽；轮次边界前移可超帽） */
export const HISTORY_PAGE_MESSAGES = 200;

/**
 * 问答落史行注入窄形（挖掘 36 轮 [2]）：ask 收场通知的呈现载荷（收场态 +
 * 问题 + 答案段）——tui-backend 直注追加（appendAskDecisionLine）单消费位
 * （live-only 无投影路——区别于 approval/todo 直播/回放双消费位族）。theme
 * 由 LiveTranscript 自持（消费位不传）。文件内导出窄形——contracts 零改。
 */
export interface AskDecisionLineInput {
  /** 收场态（answered = present 胜出含竞速；cancelled = 保守收场伞形） */
  readonly outcome: 'answered' | 'cancelled';
  readonly question: string;
  /** 答案呈现段（answered 在场；cancelled 缺席） */
  readonly answer?: string;
  /** 备注呈现段（R141 questions 专用，非空才出 ` · 备注：…`） */
  readonly note?: string;
}

/**
 * todo 快照签名（B8 签名 diff 闸单源）：条目 (status, content) 序列串——
 * activeForm 呈现辅助不进签名（同表不同 activeForm 不重复落块）；增项/删项/
 * 状态翻转/内容改才落。直播腿与投影 flush 两路同用本函数（同一闸结果）。
 */
export function todoSignature(items: readonly TodoItem[]): string {
  return items.map((item) => `${item.status}\x00${item.content}`).join('\n');
}

/** todo 快照折叠态预览步数帽（R122——codex DETAIL_PREVIEW_LINES = 3，plans.rs:264-317） */
const TODO_SNAPSHOT_PREVIEW_STEPS = 3;

/** 步骤预览排序秩（R122：进行中 > 待办 > 已完成，deferred 排在已完成之后） */
const TODO_PREVIEW_RANK: Readonly<Record<TodoItem['status'], number>> = {
  'in-progress': 0,
  pending: 1,
  completed: 2,
  deferred: 3,
};

/** todo 条目呈现样式（四态单源——快照块与 TodoPanel 同律：DIM_STATUSES + pending 加档 + completed 划线） */
function todoItemStyle(item: TodoItem, theme: ResolvedTheme): Readonly<CellStyle> {
  const dimmed = DIM_STATUSES.has(item.status) || item.status === 'pending';
  if (!dimmed) {
    // accent 16 档合法缺席（R08）——缺席时只 bold
    return theme.accent !== undefined ? Object.freeze({ fg: theme.accent, bold: true }) : Object.freeze({ bold: true });
  }
  return item.status === 'completed' ? Object.freeze({ dim: true, strikethrough: true }) : DIM_STYLE;
}

/** todo 条目词面（in-progress 取 activeForm 优先——面板同律） */
function todoItemText(item: TodoItem): string {
  return item.status === 'in-progress' && item.activeForm !== undefined ? item.activeForm : item.content;
}

/**
 * todo 快照块行集（B8 渲染本体 + R122 两形——07 §4.1 L415 翻档批注；对标来源
 * codex tui/src/history_cell/plans.rs:264-317 compact / :317-372 detailed）：
 * - **折叠态（缺省，expanded = false）**：卡头 `• 任务清单已更新 · N/M 完成`（• dim
 *   前缀 + 词 bold + 计数 dim）+ 预览至多 3 步（排序 进行中 > 待办 > 已完成 >
 *   deferred）+ 首行 `  └ ` dim、续行 4 空格；步骤行单行制超宽整字截断；
 * - **展开态**：卡头无计数 + 全步骤 + 步骤行按宽 − 4 折行、续行缩进 2（R32 同原语）。
 * 四态记号保留 berry 单源（☐◐☑⊙）；空表形 = 仅卡头。折叠态归 tools.toggle-expand
 * 会话态纳管（块账不回改）。
 */
function renderTodoSnapshotLines(
  block: Extract<TranscriptBlock, { kind: 'todo-snapshot' }>,
  columns: number,
): StyledLine[] {
  const header = '任务清单已更新';
  const completed = block.items.filter((item) => item.status === 'completed').length;
  const collapsed = block.expanded !== true;
  const headerPlain =
    collapsed && block.items.length > 0 ? `• ${header} · ${completed}/${block.items.length} 完成` : `• ${header}`;
  const headerRuns: StyleRun[] = [
    { start: 0, end: 1, style: DIM_STYLE },
    { start: 2, end: 2 + header.length, style: BOLD_STYLE },
  ];
  if (headerPlain.length > 2 + header.length) {
    headerRuns.push({ start: 2 + header.length, end: headerPlain.length, style: DIM_STYLE });
  }
  const lines: StyledLine[] = [{ plain: headerPlain, runs: headerRuns }];
  if (block.items.length === 0) return lines;
  if (collapsed) {
    const preview = [...block.items]
      .sort((a, b) => TODO_PREVIEW_RANK[a.status] - TODO_PREVIEW_RANK[b.status])
      .slice(0, TODO_SNAPSHOT_PREVIEW_STEPS);
    preview.forEach((item, i) => {
      const mark = STATUS_MARKS[item.status];
      const text = sanitizeLineText(todoItemText(item));
      const prefix = i === 0 ? '  └ ' : '    ';
      const budget = Math.max(1, columns - prefix.length);
      const row = `${prefix}${ellipsize(`${mark} ${text}`, budget)}`;
      const runs: StyleRun[] = i === 0 ? [{ start: 0, end: prefix.length, style: DIM_STYLE }] : [];
      runs.push({ start: prefix.length, end: row.length, style: todoItemStyle(item, block.theme) });
      lines.push({ plain: row, runs });
    });
    return lines;
  }
  for (const item of block.items) {
    const mark = STATUS_MARKS[item.status];
    const text = sanitizeLineText(todoItemText(item));
    const style = todoItemStyle(item, block.theme);
    // 步骤行按宽 − 4 折行（外缩进 2 + 记号列 2）、续行缩进 2（对齐步骤文本列；R122 乙 M2 传 startColumn: 4 计 tab 停靠位）
    const rows = wrapText(text, Math.max(1, columns - 4), { startColumn: 4 });
    rows.forEach((row, i) => {
      const plain = i === 0 ? `  ${mark} ${row}` : `    ${row}`;
      lines.push({ plain, runs: [{ start: 2, end: plain.length, style }] });
    });
  }
  return lines;
}

/** 会话短 id（呈现层自截——散列映射色板键同源） */
export function shortIdOf(sessionId: string): string {
  return sessionId.slice(0, 8);
}

/**
 * 审批决策行构造（挖掘 31 轮 [1]——词面单源）：首游程四形词（✓ 已批准 /
 * ✓ 已总是批准 / ✓ 本会话不再询问此命令〔always + scope: 'session'——2026-12-05
 * YOLO 线 Stage 2b-①，07 §4.1 L417 主控补充注 ②：未落表不称「总是批准」〕success /
 * ✗ 已拒绝 error）+ 次游程 ` · `+一行化摘要（dim；
 * `\s*[\n\r]+\s*` 折空——块是一行制非多行）。超宽不预截——出口帽
 * capStyledLine 整字截断（简行族同律）。
 *
 * 首游程样式 = status 单源工厂（R82「status 消费位恒 bold」——07 篇 L196 符号册
 * 「审批决策行 ✓／✗ 首游程」；主题 × 状态合流批迁入：修前 error / success 前景
 * 无 bold，自此恒 bold）。
 */
function approvalDecisionLine(block: Extract<TranscriptBlock, { kind: 'approval-decision' }>): StyledLine {
  const head =
    block.decision === 'reject'
      ? '✗ 已拒绝'
      : block.decision !== 'always'
        ? '✓ 已批准'
        : block.scope === 'session'
          ? '✓ 本会话不再询问此命令'
          : '✓ 已总是批准';
  const headStyle = statusStyle(block.decision === 'reject' ? 'failure' : 'success', block.theme);
  const summary = block.summary.replace(/\s*[\n\r]+\s*/g, ''); // 一行化（折空换行含围空白）
  if (summary === '') return { plain: head, runs: [{ start: 0, end: head.length, style: headStyle }] };
  const plain = `${head} · ${summary}`;
  return {
    plain,
    runs: [
      { start: 0, end: head.length, style: headStyle },
      { start: head.length, end: plain.length, style: DIM_STYLE },
    ],
  };
}

/**
 * 模型切线行构造（挖掘 52 轮件 B——词面单源）：首游程 ↻ 词面（accent——
 * 换模非成败判定不借 success/error 对，问答行 accent 同档）+ 次游程
 * ` · ` + 模型标识（dim）。段加工链（渲染位单源）：sanitizeDisplayText
 * 消毒（durable 事件是异源可写面——OSC/C0 不入屏账，askDecisionLine 同
 * 律）→ 一行化（同款折空）。空标识折叠 = 裸词面单腿形（approval 同构）。
 */
function modelChangeLine(block: Extract<TranscriptBlock, { kind: 'model-change' }>): StyledLine {
  const head = '↻ 模型已切换';
  // accent 16 档合法缺席（R08——终端缺省前景 Reset；CellGrid fg 可选位天然承接）
  const fg: ColorValue | undefined = block.theme.accent;
  const spec = sanitizeDisplayText(block.model).replace(/\s*[\n\r]+\s*/g, ''); // 消毒+一行化
  if (spec === '') return { plain: head, runs: [{ start: 0, end: head.length, style: Object.freeze({ fg }) }] };
  const plain = `${head} · ${spec}`;
  return {
    plain,
    runs: [
      { start: 0, end: head.length, style: Object.freeze({ fg }) },
      { start: head.length, end: plain.length, style: DIM_STYLE },
    ],
  };
}
/**
 * 通知头符四档表（挖掘 53 轮件 C）：tui-backend 瞬时 notify 形
 * NOTIFY_SYMBOLS 同符表——本件单源自持（tui-backend 依赖本件、反向 import
 * 成环，同符约束靠测试对拍锁）。
 */
const NOTICE_SYMBOLS: Readonly<Record<NotifyLevel, string>> = { info: '•', success: '✓', warn: '⚠', error: '✗' };

/**
 * 警告前景取色单源（R82 `warning` 语义键——07 篇 L207 批注「16 档 undefined」+
 * L282 ⑤ / L196 R72 批注「R82 warning 键落地后换引 warning 色」；主题 × 状态合流批
 * 消费位迁入）：`theme.warning` 在场取之；16 档（ansi16 缺省）与自定义板显式数值色
 * 缺键形 → 回退 `theme.error` 键（resolve 件 warning 键注「消费位回退 error 键」——
 * 修前 warn 档借键同色的旧形即此回退，16 档帧字节不变）。不另造回退链。
 */
function warningColorOf(theme: Readonly<ResolvedTheme>): ColorValue {
  return theme.warning ?? theme.error;
}

/**
 * 宿主通知行构造（挖掘 53 轮件 C——词面单源）：首游程四档头符（NOTICE_
 * SYMBOLS）+ 档位语义色（info→secondary〔非成败判定中性档——问答行已取消
 * 同档〕/ success→success / warn→`warning` 键〔R82——16 档回退 error 键；修前
 * 借键同色〕/ error→error）+ 次游程头符后空格 + 文案（dim）——
 * 瞬时 notify 形 `${symbol} ${line}` 同族一致（头符单符号非词面，不引 ` · `
 * 分隔——modelChange 头是词面才用 ·）。段加工链（渲染位单源）：
 * sanitizeDisplayText 消毒（durable 事件是异源可写面——OSC/C0 不入屏账，
 * modelChangeLine 同律）→ 一行化（同款折空）。空文案折叠 = 裸头符单腿形
 * （approval 同构）。
 */
function noticeLine(block: Extract<TranscriptBlock, { kind: 'notice' }>): StyledLine {
  const head = NOTICE_SYMBOLS[block.level];
  const fg: ColorValue =
    block.level === 'success'
      ? block.theme.success
      : block.level === 'info'
        ? block.theme.secondary
        : block.level === 'warn'
          ? warningColorOf(block.theme)
          : block.theme.error;
  const text = sanitizeDisplayText(block.text).replace(/\s*[\n\r]+\s*/g, ''); // 消毒+一行化
  // 血缘块（R187——07 L283「名与 id 用 accent 强调」）：结构位在场即按父题 / 短 id
  // 分段着色——文案按结构位重拼（text 与之同源，消毒后以结构位为准防漂移）
  if (block.lineage !== undefined) return forkLineageNoticeLine(block.lineage, block.theme, head, fg);
  if (text === '') return { plain: head, runs: [{ start: 0, end: head.length, style: Object.freeze({ fg }) }] };
  const plain = `${head} ${text}`; // 瞬时 notify 形同族（头符+空格——无 · 分隔）
  return {
    plain,
    runs: [
      { start: 0, end: head.length, style: Object.freeze({ fg }) },
      { start: head.length, end: plain.length, style: DIM_STYLE },
    ],
  };
}

/**
 * 分叉血缘块行构造（R187——notice 块的血缘形）：`• 分叉自 <父题> (<短id>)`
 * （父题缺席 `• 分叉自 <短id>`）——头符档位色同 notice info；「分叉自 」与括号
 * dim；父题与短 id 着 accent（规范「名与 id 用 accent 强调」）。父题 / 短 id
 * 逐段消毒 + 一行化（durable 事件是异源可写面——notice 同律）；父题消毒归空
 * 视同缺席走短 id 形。短 id = 父 id 8 位前缀（shortIdOf 单源）。
 */
function forkLineageNoticeLine(
  lineage: ForkLineageView,
  theme: ResolvedTheme,
  head: string,
  fg: ColorValue,
): StyledLine {
  const accent = Object.freeze<CellStyle>({ fg: theme.accent });
  const oneLine = (value: string): string => sanitizeDisplayText(value).replace(/\s*[\n\r]+\s*/g, '');
  const shortId = oneLine(shortIdOf(lineage.parentId));
  const title = lineage.parentTitle !== undefined ? oneLine(lineage.parentTitle) : '';
  const segments: Array<{ text: string; style: Readonly<CellStyle> }> = [
    { text: head, style: Object.freeze({ fg }) },
    { text: ' 分叉自 ', style: DIM_STYLE },
  ];
  if (title !== '') segments.push({ text: title, style: accent }, { text: ' (', style: DIM_STYLE });
  segments.push({ text: shortId, style: accent });
  if (title !== '') segments.push({ text: ')', style: DIM_STYLE });
  let at = 0;
  const runs: Array<{ start: number; end: number; style: Readonly<CellStyle> }> = [];
  for (const segment of segments) {
    if (segment.text === '') continue;
    runs.push({ start: at, end: at + segment.text.length, style: segment.style });
    at += segment.text.length;
  }
  return { plain: segments.map((segment) => segment.text).join(''), runs };
}
/**
 * 评审三档头符表（35 池件 9）：info=•（提示非成败——与 notice info 同符同
 * 谱）、warn=⚠、error=✗（NOTICE_SYMBOLS 同符族——success 档缺席：finding
 * 是问题陈述非成事回执，三档闭集无成事档）。
 */
const REVIEW_SYMBOLS: Readonly<Record<'info' | 'warn' | 'error', string>> = { info: '•', warn: '⚠', error: '✗' };

/**
 * 评审卡行集（35 池件 9——渲染本体）：卡头 `• 评审发现 N 项`（• dim 前缀 +
 * 词 bold——todo 快照卡头同谱）+ 条目行（两空格缩进 + 三档头符语义色
 * 〔info→secondary / warn→`warning` 键〔R82——16 档回退 error 键，notice level
 * 同律〕/ error→error〕+ 标题〔消毒+一行化〕+ ` · ` + `file:行域`〔dim——路径剥
 * `./` 前缀显示；行域 start==end 收单行形 `${start}` 否则 `${start}-${end}`；
 * 空标题折叠跳 ` · ` 分隔〕）+ 正文行（四空格缩进、逐行消毒、按宽 wrap
 * 〔columns-4——缩进占位〕、dim；空白行跳过——卡内不落虚行，空 body 零行）。
 * 条目行单行制无预截——超宽走出口帽 capStyledLine 整字截断（简行族同律）；
 * 正文是唯一折行面（自由文本长于行宽是常态非病态）。
 */
function renderReviewLines(block: Extract<TranscriptBlock, { kind: 'review' }>, columns: number): StyledLine[] {
  const head = `评审发现 ${block.findings.length} 项`;
  const lines: StyledLine[] = [
    {
      plain: `• ${head}`,
      runs: [
        { start: 0, end: 1, style: DIM_STYLE },
        { start: 2, end: 2 + head.length, style: BOLD_STYLE },
      ],
    },
  ];
  const oneLine = (text: string) => sanitizeDisplayText(text).replace(/\s*[\n\r]+\s*/g, ''); // 消毒+一行化
  for (const finding of block.findings) {
    const symbol = REVIEW_SYMBOLS[finding.priority];
    // warn 档取 `warning` 键（R82——16 档回退 error 键，notice level 同律）
    const fg: ColorValue =
      finding.priority === 'info'
        ? block.theme.secondary
        : finding.priority === 'warn'
          ? warningColorOf(block.theme)
          : block.theme.error;
    const title = oneLine(finding.title);
    // 路径剥 `./` 前缀显示（契约面收原形——工作区根相对形的最短人读形）
    const file = oneLine(finding.file).replace(/^\.\//, '');
    const loc = finding.start === finding.end ? `${finding.start}` : `${finding.start}-${finding.end}`;
    const tail = `${file}:${loc}`;
    const plain = title === '' ? `  ${symbol} ${tail}` : `  ${symbol} ${title} · ${tail}`;
    const runs: StyleRun[] = [{ start: 2, end: 3, style: Object.freeze({ fg }) }];
    // 尾段 dim 只覆位置段（标题是载荷主体保持默认前景；` · ` 分隔不戴色）；
    // 空标题折叠形尾段即裸位置、dim 从 4 起
    const tailStart = title === '' ? 4 : 4 + title.length + 3; // `  X ` 占 4、` · ` 占 3
    if (tailStart < plain.length) runs.push({ start: tailStart, end: plain.length, style: DIM_STYLE });
    lines.push({ plain, runs });
    // 正文：逐行消毒（异源可写面——OSC/C0 不入屏账）+ 空白行跳过 + 按宽
    // wrap（columns-4：缩进占位——wrapText 纯文本无样式，行级 DIM 全段）
    for (const source of finding.body.split(/\r?\n/)) {
      const clean = sanitizeDisplayText(source).trim();
      if (clean === '') continue;
      // R121：4 列缩进前缀作 startColumn——tab 停靠位承接 gutter
      for (const text of wrapText(clean, Math.max(4, columns - 4), { startColumn: 4 })) {
        lines.push({ plain: `    ${text}`, runs: [{ start: 4, end: 4 + text.length, style: DIM_STYLE }] });
      }
    }
  }
  return lines;
}
/**
 * 问答落史行构造（挖掘 36 轮 [2]——词面单源）：首游程两态词（↳ 已回复 /
 * ↳ 已取消——accent / secondary；问答非成败判定，不借 success/error 对）+
 * 次游程 ` · `+问题（dim）+ answered 另附 ` · `+答案（accent——主色强调
 * 「答了什么」）。段加工链（渲染位单源）：sanitizeDisplayText 消毒（answer
 * 是用户自由输入——OSC/C0 不入屏账）→ 一行化（approval 同款折空）→ 出口帽
 * capStyledLine 整字截断（简行族同律——超宽不预截）。空段折叠：问题/答案
 * 空串段不拼（空问题+无答案 = 裸词面单腿形，approval 同构）。
 */
function askDecisionLine(block: Extract<TranscriptBlock, { kind: 'ask-decision' }>): StyledLine {
  const head = block.outcome === 'answered' ? '↳ 已回复' : '↳ 已取消';
  // accent 16 档合法缺席（R08）——answered 态退终端缺省前景，cancelled 态 secondary 恒在
  const fg: ColorValue | undefined = block.outcome === 'answered' ? block.theme.accent : block.theme.secondary;
  const oneLine = (text: string) => sanitizeDisplayText(text, 1).replace(/\s*[\n\r]+\s*/g, ''); // 消毒（\t 折单空格）+一行化
  const question = oneLine(block.question);
  const answer = block.outcome === 'answered' && block.answer !== undefined ? oneLine(block.answer) : undefined;
  const note = block.outcome === 'answered' && block.note !== undefined ? oneLine(block.note) : undefined;
  if (question === '' && (answer === undefined || answer === '') && (note === undefined || note === '')) {
    return { plain: head, runs: [{ start: 0, end: head.length, style: Object.freeze({ fg }) }] };
  }
  let plain = head;
  const runs: StyleRun[] = [{ start: 0, end: head.length, style: Object.freeze({ fg }) }];
  if (question !== '') {
    plain += ` · ${question}`;
    runs.push({ start: head.length, end: plain.length, style: DIM_STYLE });
  }
  if (answer !== undefined && answer !== '') {
    const start = plain.length; // 含前缀 ` · ` 的答案段起点
    plain += ` · ${answer}`;
    runs.push({ start, end: plain.length, style: Object.freeze({ fg: block.theme.accent }) });
  }
  if (note !== undefined && note !== '') {
    const start = plain.length;
    plain += ` · 备注：${note}`;
    runs.push({ start, end: plain.length, style: DIM_STYLE });
  }
  return { plain, runs };
}

/** 收尾行缩进宽（R29/spec-95——对标来源 separators.rs:150 `"  "`；列宽 ≤ 2 时零缩进） */
const TURN_RECAP_INDENT = 2;

/**
 * 回合收尾行词面单源（R29/spec-95——Codex 形 2 列缩进 dim 文本行；挖掘 43 轮
 * 件 A 的「右缘 ─ 补至列宽 + 弱线双档」形随批退役）：label 按 columns − 2 折行
 * （engine wrapText 单源——每渲染按现 columns 重算，resize 后新宽收口），首行与
 * 续行同 2 列缩进（textwrap initial/subsequent indent 同义），整行 DIM。label 空
 * = 零行（缺席元数据不占行）。极窄（列宽 ≤ 2）零缩进直落。
 */
function turnRecapLines(block: Extract<TranscriptBlock, { kind: 'turn-recap' }>, columns: number): StyledLine[] {
  if (block.label === '') return [];
  const indent = columns > TURN_RECAP_INDENT ? ' '.repeat(TURN_RECAP_INDENT) : '';
  // R121：缩进前缀作 startColumn——tab 停靠位承接 gutter
  return wrapText(block.label, Math.max(1, columns - stringWidth(indent)), { startColumn: indent.length }).map(
    (text) => {
      const plain = indent + text;
      return { plain, runs: [{ start: 0, end: plain.length, style: DIM_STYLE }] };
    },
  );
}

/** dim 样式（简行块的整行样式——SGR 2；注⑩：engine 正典单源） */

/** bullet 槽前缀宽（注⑩——`• ` 首行与 `  ` 续行同宽 2 列；R121 起兼作正文 doc 显示起列——tab 停靠位之本） */
const BULLET_PREFIX_WIDTH = 2;

/**
 * bullet 槽内容腿有效宽（挖掘 29 轮件 2 单源钳）：columns−2 在极窄（≤2 列）
 * 为 0/负——修前 renderDocLines 经 new CellGrid(负宽) 抛 RangeError（挖掘
 * 36 轮〔5〕行集直转后 renderDocLines 不再分配网格，钳仍保留：docRowToStyledLine
 * 的越列写截停以正宽为前提，且计量/渲染两腿宽口径分立的账漂移风险仍在——
 * 本位继续单源钳 1）、计量/渲染两腿宽口径分立即账漂移。钳 1（markdown 件
 * blockRows 的 Math.max(1, width) 内钳同律——本位是「columns−2」消费侧的
 * 单源；能画就画，1-2 列下逐字整字独行）。
 */
function bulletDocWidth(columns: number): number {
  return Math.max(1, columns - BULLET_PREFIX_WIDTH);
}

/** 素空行单例（块间空行制度 R-1 垫行——plain 空零游程，主屏空行直写形字节不变） */
const BLANK_LINE: StyledLine = { plain: '', runs: [] };

/**
 * 块前垫施加（Codex 样式复刻批 R-1——07 §4.1 直播路注①：块间空行制度）：
 * 每块渲染层行首垫 1 素空行（块账不动——垫是渲染层行）；首块豁免位
 * leadingGap=false（top:0 无垫，头卡即首块——头卡自带的前导空行归块内非垫，
 * R29/spec-1）；流式续接块豁免对齐冻结面前缀
 * 连续律（续接块不另起垫——垫只在槽组合的腿界插入，见 streaming case）。
 * 五件批「卡间上空行垫」与本制度同律（tool-card case 既有垫即制度行）。
 */
function withPad(lines: readonly StyledLine[], leadingGap: boolean): StyledLine[] {
  return leadingGap ? [BLANK_LINE, ...lines] : [...lines];
}

/** bold 样式（会话头卡名段与权限提示值段——engine 无 bold 单源，本件局部定） */
const BOLD_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** 会话头卡标题 / model / 权限行缩进列数（R29/spec-1——对标来源 codex 同形两列缩进） */
const SESSION_HEADER_INDENT = 2;

/**
 * 会话头卡目录行缩进列数（R29/spec-1——对标来源 codex `"     "` 五列缩进；目录
 * 截断预算 = 列宽 − 本值，列宽不足时预算钳 0）
 */
const SESSION_HEADER_DIRECTORY_INDENT = 5;

/** 头卡名段（首行 `>_ berry-agent (v{version})`——名恒 berry-agent 零参数化） */
const SESSION_HEADER_NAME = 'berry-agent';

/** 头卡首行前缀段（`>_ ` accent 色——对标来源 codex codex_title 同形） */
const SESSION_HEADER_PROMPT = '>_ ';

/**
 * 头卡 model 行标签（berry 有意偏离暂留行——对标来源 codex 已把 model 移出
 * display 面、只留 raw_lines；落位随 R02 / composer 状态面批次定，07 §4.1
 * R29/spec-1 批注）。行序承 codex raw_lines：标题 → model → 目录 → 权限。
 */
const SESSION_HEADER_MODEL_LABEL = 'model: ';

/** 头卡血缘行标签（R187——07 §4.4 话术律：中文全角冒号；权限行标签同形） */
const SESSION_HEADER_LINEAGE_LABEL = '分叉自：';
/** 头卡权限提示行标签（R29/spec-1 danger 档——07 §4.4 话术律：中文全角冒号） */
const SESSION_HEADER_PERMISSION_LABEL = '权限：';

/**
 * 路径前置省略号截尾（对标来源 codex center_truncate_path::front_truncate
 * 同律）：丢头保尾、`…` 占 1 列；allowedWidth ≤ 0 → 空串、恰 1 → 裸省略号；
 * 按字素自尾收字不撕宽字（graphemeWidth 显示宽账）。
 */
function frontTruncatePath(text: string, allowedWidth: number): string {
  if (allowedWidth <= 0) return '';
  if (stringWidth(text) <= allowedWidth) return text;
  if (allowedWidth === 1) return '…';
  const graphemes = splitGraphemes(text);
  const kept: string[] = [];
  let used = 1; // 首列留给省略号
  for (let i = graphemes.length - 1; i >= 0; i--) {
    const width = graphemeWidth(graphemes[i]!);
    if (used + width > allowedWidth) break; // 余宽不足整字——整字放弃
    used += width;
    kept.unshift(graphemes[i]!);
  }
  return `…${kept.join('')}`;
}

/** 中段截断候选段（original = 原段文本〔前置截断取字源〕；text = 当前文本；is_suffix = 尾侧保留段） */
interface TruncateSegment {
  readonly original: string;
  text: string;
  readonly truncatable: boolean;
  readonly isSuffix: boolean;
}

/**
 * 路径中段截断（R29/spec-1 头卡目录行超宽收口——对标来源 codex
 * center_truncate_path 忠实移植，tui/src/text_formatting.rs；与 panels/
 * status-viewer middleTruncatePath 的简化形分立：本件保 codex 段候选全集序）：
 * - 不超宽原样；maxWidth ≤ 0 → 空串；
 * - 按 `/` 切段（剥首尾空段），候选 (left, right) = 保留首 left 段 + `…`
 *   段（left+right < 段数时）+ 尾 right 段；「尾段数 ≥ desired（多段取
 *   min(2, 段数−1)）」候选优先，组内按 left 降序 → right 降序 → 段数和降序
 *   （首段保得越多越优先）；
 * - 候选超宽时：已丢中段（带 `…`）或路径 ≤ 2 段才开段内前置截断（尾段
 *   自末向前 → 非尾段自末向前；多段路径中自身不超宽的段不截——留给换更少
 *   段的候选）；全候选不容 → 整串前置 … 保尾兜底（无分隔符长串即落此形）。
 * 导出供直测（codex 自带四单测样例同值锁——transcript.test 头卡 describe）。
 */
export function centerTruncatePath(path: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (stringWidth(path) <= maxWidth) return path;
  const hasLeadingSep = path.startsWith('/');
  const segments = path.split('/');
  if (hasLeadingSep && segments.length > 0 && segments[0] === '') segments.shift();
  if (path.endsWith('/') && segments.length > 0 && segments[segments.length - 1] === '') segments.pop();
  if (segments.length === 0) {
    // 纯根形（'/'、'//'）：根可容即根，否则裸省略号
    if (hasLeadingSep && stringWidth('/') <= maxWidth) return '/';
    return '…';
  }
  const count = segments.length;
  const assemble = (parts: readonly TruncateSegment[]): string => {
    let out = hasLeadingSep ? '/' : '';
    for (const part of parts) {
      if (out !== '' && !out.endsWith('/')) out += '/';
      out += part.text;
    }
    return out;
  };
  // 候选 (left, right) 全集：left ≥ 1；right 在 left < 段数时 ≥ 1、left == 段数时恒 0
  const combos: Array<[number, number]> = [];
  for (let left = 1; left <= count; left++) {
    const minRight = left === count ? 0 : 1;
    for (let right = minRight; right <= count - left; right++) combos.push([left, right]);
  }
  const desiredSuffix = count > 1 ? Math.min(2, count - 1) : 0;
  const prioritized = combos.filter((combo) => combo[1] >= desiredSuffix);
  const fallback = combos.filter((combo) => combo[1] < desiredSuffix);
  const sortCombos = (items: Array<[number, number]>): void => {
    items.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[0] + b[1] - (a[0] + a[1]));
  };
  sortCombos(prioritized);
  sortCombos(fallback);
  /** 候选装配后循环收口：可容即返；开着段内前置截断门时逐段收一步重试，无可收即败 */
  const fitSegments = (parts: TruncateSegment[], allowFrontTruncate: boolean): string | null => {
    for (;;) {
      const candidate = assemble(parts);
      const width = stringWidth(candidate);
      if (width <= maxWidth) return candidate;
      if (!allowFrontTruncate) return null;
      const indices: number[] = [];
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.truncatable && parts[i]!.isSuffix) indices.push(i);
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.truncatable && !parts[i]!.isSuffix) indices.push(i);
      if (indices.length === 0) return null;
      let changed = false;
      for (const index of indices) {
        // 多段路径中自身不超宽的段不截（留给换更少段的候选——codex 同律）
        if (stringWidth(parts[index]!.original) <= maxWidth && count > 2) continue;
        const otherWidth = Math.max(0, width - stringWidth(parts[index]!.text));
        const allowed = Math.max(maxWidth - otherWidth, 1);
        const next = frontTruncatePath(parts[index]!.original, allowed);
        if (next !== parts[index]!.text) {
          parts[index]!.text = next;
          changed = true;
          break;
        }
      }
      if (!changed) return null;
    }
  };
  for (const [left, right] of [...prioritized, ...fallback]) {
    const parts: TruncateSegment[] = segments
      .slice(0, left)
      .map((segment) => ({ original: segment, text: segment, truncatable: true, isSuffix: false }));
    const needEllipsis = left + right < count;
    if (needEllipsis) parts.push({ original: '…', text: '…', truncatable: false, isSuffix: false });
    if (right > 0) {
      parts.push(
        ...segments
          .slice(count - right)
          .map((segment) => ({ original: segment, text: segment, truncatable: true, isSuffix: true })),
      );
    }
    // 段内前置截断门：已丢中段（带 …）或路径 ≤ 2 段（无中段可丢）时才开
    const fitted = fitSegments(parts, needEllipsis || count <= 2);
    if (fitted !== null) return fitted;
  }
  return frontTruncatePath(path, maxWidth);
}

/**
 * 会话头卡行集（07 §4.1 R29/spec-1——durable 首块渲染本体，去框平面形；对标
 * 来源 codex tui/src/history_cell/session.rs:381-404 display_lines）：
 * - 行 0 前导空行（codex Line::default——归块内：首块 leadingGap=false 豁免
 *   位不动，净效果 = 标题上方恰 1 空行，与 codex 头卡 top:0 同形）；
 * - 标题行 `  >_ berry-agent (v{version})`（两列缩进；`>_ ` accent、名 bold、
 *   版本 dim——空版本 = 无版本缀裸名形）；
 * - model 行 `  model: <模型>`（berry 有意偏离暂留——标签 dim、值裸文本；空值
 *   诚实缺席）；
 * - 目录行 `     <目录>`（五列缩进；路径 dim 裸文本无标签；超宽走
 *   centerTruncatePath 路径感知中段截断，预算 = 列宽 − 缩进；空值诚实缺席）；
 * - 权限提示行 `  权限：<值词>`（danger 档建卡时定格——标签 dim、值 error
 *   语义键借键 + bold〔codex magenta bold 的 berry 主题映射：主题无 magenta
 *   键，danger 警示色承 status-line 模式槽 / notice 行 error 借键先例〕；值词
 *   缺席/空串 = 无此行）。
 * 不画框线；各行超宽不在此处理——出口帽 capStyledLine（renderBlockStyledLines
 * 单点）尾截 `…` 与 codex truncate_line_with_ellipsis_if_overflow 同律（列宽 <
 * 五列时目录预算 0 → 纯缩进行，同帽尾截）。
 */
function renderSessionHeaderLines(
  block: Extract<TranscriptBlock, { kind: 'session-header' }>,
  columns: number,
): StyledLine[] {
  const indent = ' '.repeat(SESSION_HEADER_INDENT);
  const lines: StyledLine[] = [BLANK_LINE]; // 行 0：前导空行（块自定界）
  // 标题行：缩进裸文本 + `>_ ` accent + 名 bold + 版本 dim（游程端点 = UTF-16 下标）
  const ver = block.version === '' ? '' : ` (v${block.version})`;
  const promptStart = SESSION_HEADER_INDENT;
  const nameStart = promptStart + SESSION_HEADER_PROMPT.length;
  const versionStart = nameStart + SESSION_HEADER_NAME.length;
  lines.push({
    plain: `${indent}${SESSION_HEADER_PROMPT}${SESSION_HEADER_NAME}${ver}`,
    runs: [
      { start: promptStart, end: nameStart, style: { fg: block.theme.accent } },
      { start: nameStart, end: versionStart, style: BOLD_STYLE },
      ...(ver === '' ? [] : [{ start: versionStart, end: versionStart + ver.length, style: DIM_STYLE }]),
    ],
  });
  // model 行：标签 dim + 值裸文本（默认前景——bold 留给名段与 danger 值段两处注意位）
  if (block.model !== '') {
    const labelEnd = SESSION_HEADER_INDENT + SESSION_HEADER_MODEL_LABEL.length;
    lines.push({
      plain: `${indent}${SESSION_HEADER_MODEL_LABEL}${block.model}`,
      runs: [{ start: SESSION_HEADER_INDENT, end: labelEnd, style: DIM_STYLE }],
    });
  }
  // 目录行：五列缩进裸文本 + 路径段 dim（~ 相对化在装配位——块值即呈现形）
  if (block.directory !== '') {
    const budget = Math.max(columns - SESSION_HEADER_DIRECTORY_INDENT, 0);
    const shown = centerTruncatePath(block.directory, budget);
    lines.push({
      plain: `${' '.repeat(SESSION_HEADER_DIRECTORY_INDENT)}${shown}`,
      runs:
        shown === ''
          ? []
          : [
              {
                start: SESSION_HEADER_DIRECTORY_INDENT,
                end: SESSION_HEADER_DIRECTORY_INDENT + shown.length,
                style: DIM_STYLE,
              },
            ],
    });
  }
  // 权限提示行：标签 dim + 值 error 借键 bold（建卡时档位定格——切档不回改；
  // 值段样式 = status 单源工厂 failure 档——R82「status 消费位恒 bold」）
  const permissionWord = block.permissionWord ?? '';
  if (permissionWord !== '') {
    const valueStart = SESSION_HEADER_INDENT + SESSION_HEADER_PERMISSION_LABEL.length;
    lines.push({
      plain: `${indent}${SESSION_HEADER_PERMISSION_LABEL}${permissionWord}`,
      runs: [
        { start: SESSION_HEADER_INDENT, end: valueStart, style: DIM_STYLE },
        { start: valueStart, end: valueStart + permissionWord.length, style: statusStyle('failure', block.theme) },
      ],
    });
  }
  // 血缘行（R187 ②——07 L194「分叉自 <父题/短id> · 截止 seq N」）：两列缩进同
  // 头卡行；标签 dim、父题（父行已删 / 无题 = 短 id）accent、截止段 dim（N =
  // seed_length）。现行头卡件的最小加法——R123 完整头卡批起时随批定形
  if (block.lineage !== undefined) {
    const labelStart = SESSION_HEADER_INDENT;
    const valueStart = labelStart + SESSION_HEADER_LINEAGE_LABEL.length;
    const subject = sanitizeDisplayText(
      block.lineage.parentTitle !== undefined && block.lineage.parentTitle !== ''
        ? block.lineage.parentTitle
        : shortIdOf(block.lineage.parentId),
    ).replace(/\s*[\n\r]+\s*/g, '');
    const tail = ` · 截止 seq ${block.lineage.seedLength}`;
    const plain = `${indent}${SESSION_HEADER_LINEAGE_LABEL}${subject}${tail}`;
    lines.push({
      plain,
      runs: [
        { start: labelStart, end: valueStart, style: DIM_STYLE },
        { start: valueStart, end: valueStart + subject.length, style: { fg: block.theme.accent } },
        { start: valueStart + subject.length, end: plain.length, style: DIM_STYLE },
      ],
    });
  }
  return lines;
}

/**
 * 对话块计数（07 §4.1 R-7——头卡排除）：空态引导在场门控与等回声复位的
 * 零块判据真源（spec：零块判据随批收窄为非头卡块计数——头卡构造期即在账，
 * 不排除则空会话引导永不显示 / awaitingEcho 即时误复位）。写位对账
 * （writtenAbsolute）不消费本函数——头卡是已写块、计入块位账。
 */
export function dialogueBlockCount(blocks: readonly TranscriptBlock[]): number {
  return blocks.reduce((count, block) => (block.kind === 'session-header' ? count : count + 1), 0);
}

/**
 * agent 消息 bullet 槽行（注⑩ 符号册——• 列点前缀位）：doc/降档内容按
 * columns−2 折行后首行 `• `、续行两空格缩进（user 块 › 同构）；游程整段
 * 右移 2 列；空行保空行（前缀不携——主屏空行直写形字节不变）。定稿 markdown
 * 块与流式槽两路同轴消费（冻结跳行前提：live 槽与定稿块逐行同形）。
 * R-4（07 §4.3 ③）：首行 `• ` 前缀 dim 游程（bullet 槽符位弱化、正文照常
 * ——codex 同构；续行缩进两空格无墨迹不携游程）。
 */
function bulletSlotLine(line: StyledLine, rowIndex: number): StyledLine {
  if (line.plain === '') return { plain: '', runs: [] };
  // 位移造形补 href（挖掘 36 轮〔5〕OSC-8）：链接段 +2 右移 href 随段走——
  // 丢位即链元数据在 bullet 槽断流
  const shifted = line.runs.map((run) => ({
    start: run.start + BULLET_PREFIX_WIDTH,
    end: run.end + BULLET_PREFIX_WIDTH,
    style: run.style,
    href: run.href,
  }));
  return {
    plain: (rowIndex === 0 ? '• ' : '  ') + line.plain,
    runs: rowIndex === 0 ? [{ start: 0, end: BULLET_PREFIX_WIDTH, style: DIM_STYLE }, ...shifted] : shifted,
  };
}

/**
 * 块 → 带样式行集（管线单源本体——批 10f-4 件 8 提取）。
 *
 * 主屏 MainScreen 直写（经 renderBlockLines 的 ANSI 序列化形）与件 8 回看器
 * cell 写出（StyledLine 直消费）共用本函数：同输入同行集、零第二渲染器
 * （07 件 8 数据源条款）；markdown/streaming-doc 块经 rowsFor 行集直转
 * （docRowToStyledLine 提段——挖掘 36 轮〔5〕OSC-8，CellGrid 往返退役）、
 * user 块折行续挂对齐（宽算术单源走 wrapText）、
 * 简行块整行 dim、streaming 降档纯文本零样式、markdown 无内容行保空行
 * （主屏空行直写形字节不变）。
 *
 * 出口屏宽帽（2026-09-20 TUI 修复组 1 批 F4——序列化单源层 choke）：本函数
 * 是全部块类型的带样式行唯一出口，超宽行在此统一 capStyledLine 整字截断
 * （游程同步钳制）——超宽行直写交终端 autowrap 产未记账物理行即漂账
 * （801bdb0 同族）；折行族（user/error/streaming/网格管线）实践上恒不超帽
 * 走同引用快路，帽真实咬合的是无折行简行族（tool-call ⚙ / tool-result ↳）。
 */
export function renderBlockStyledLines(block: TranscriptBlock, columns: number, leadingGap = true): StyledLine[] {
  // R32 射界注（2026-12-03 须修 #3）：仅 markdown / streaming 散文块正文显式豁免
  // URL-only 不预折，其余块（工具卡 / 通知 / 决策行等单行面）缺省严格按屏宽帽截断
  const capOpts = block.kind === 'markdown' || block.kind === 'streaming' ? { preserveUrlOnly: true } : undefined;
  return renderBlockStyledLinesUncapped(block, columns, leadingGap).map((line) =>
    capStyledLine(line, columns, capOpts),
  );
}

/** 各块类型本体渲染（无帽——出口帽单点在 renderBlockStyledLines；leadingGap = 块前垫开关，R-1 块间空行制度——首块豁免位 false） */
function renderBlockStyledLinesUncapped(block: TranscriptBlock, columns: number, leadingGap = true): StyledLine[] {
  switch (block.kind) {
    case 'markdown':
      // bullet 槽（注⑩）：内容按 columns−2 折行 + `• `/`  ` 前缀（agent 消息
      // 列点位——user 块 › 同构的左缘结构）；块前垫 1 素空行（R-1 制度行）
      return withPad(
        renderDocLines(block.doc, bulletDocWidth(columns)).map((line, i) => bulletSlotLine(line, i)),
        leadingGap,
      );
    case 'user': {
      // user 块三要素（界面美化役批⑦——UX 五问题批 2026-09-30）：`› ` 前缀
      // bold+dim 游程（续行两空格缩进既有）+ 背景带（**R83——07 篇 L196 ⑦ 批注：
      // 历史 user 块背景带改取 historyPromptBg**〔暗底白 16% / 亮底黑 2% 按探测
      // 背景；探测缺席色深回退带 truecolor #444444 / 256 档 238——「带恒在（16 档
      // 与 Unknown 除外）」；16 档无带〕；userMessageBg 自此只供 composer 染色块与
      // menu surface）+ 回退带前景 userMessageText（R83——回退腿须同时产前景否则
      // 终端缺省前景落 #444 底上不可读；混合带在场 = undefined 终端缺省前景）+
      // 上下空行包夹（空行是块内行——块账不动，帽语义零变）。R-1 制度：三明治之上
      // 另加通用块前垫（前视觉 2 空行 = 外素垫 + 内包夹——codex「外 1 素 +
      // 内 1 染」同构）；豁免位剥通用垫、包夹空行保留（块内行不属制度垫）。
      // 斜杠兜底回显弱化（V-0 注③——斜杠命令提交回显 07 零条款真空白，
      // 补落码定值）：命令文本以 '/' 开头（本地命令族外的斜杠输入兜底落
      // user 块路）按回执层级呈现——整块 dim、无背景带（不占全宽染色块，
      // 与 notify 回执 dim 化同层级）；正常对话文本维持三要素形
      const slashEcho = block.text.trimStart().startsWith('/');
      const bg = slashEcho ? undefined : block.theme.historyPromptBg;
      // 回退带前景（R83）：带上游程统一携 fg——前缀段与正文段同染（探测缺席
      // 回退带 #444 上终端缺省前景在亮终端不可读）；混合带在场 = undefined。
      // R82 readableColorOn 消费位（主题 × 状态合流批迁入）：带上前景按带底做对比
      // 校正——不足 4.5 换可读色（内置回退带 #EEEEEE 对 #444444 对比 7.4 达标
      // 直出，帧字节不变；自定义板显式低对比前景对校正）；带前景缺席（混合带 /
      // 16 档）= undefined——终端缺省前景位不代填（探测前景不入本纯函数）。
      const bandFg = bg === undefined ? undefined : readableColorOn(block.theme.userMessageText, bg, block.theme.depth);
      const prefixStyle: Readonly<CellStyle> =
        bg === undefined
          ? Object.freeze({ bold: true, dim: true })
          : bandFg === undefined
            ? Object.freeze({ bold: true, dim: true, bg })
            : Object.freeze({ bold: true, dim: true, bg, fg: bandFg });
      const bodyStyle: Readonly<CellStyle> =
        bg === undefined
          ? Object.freeze({})
          : bandFg === undefined
            ? Object.freeze({ bg })
            : Object.freeze({ bg, fg: bandFg });
      // 折行宽 columns−3（R-1——前缀 2 + 右缘 1 列恒空，与 composer innerWidth 同口径）；
      // R121：`› ` / `  ` 前缀 2 列作 startColumn——tab 停靠位承接 gutter（codex prefix_
      // hyperlink_lines「› 」gutter 计入停靠位同律）
      const lines = wrapText(block.text, columns - 3, { startColumn: CURSOR_MARK.length + 1 });
      const styled = lines.map((line, i): StyledLine => {
        // 前缀符 = panel-chrome CURSOR_MARK 单源（V-3 注⑩ ›——与 editor 输入
        // 提示符同字符，codex composer 形）
        const plain = (i === 0 ? `${CURSOR_MARK} ` : '  ') + line;
        if (slashEcho) {
          // 回执层级：整行 dim（前缀含在内）——弱存在感与转写摘要对齐
          return plain.length > 0
            ? { plain, runs: [{ start: 0, end: plain.length, style: DIM_STYLE }] }
            : { plain, runs: [] };
        }
        if (bg === undefined) {
          // 无背景带：首行仅前缀段 bold+dim，续行裸
          return i === 0 ? { plain, runs: [{ start: 0, end: 2, style: prefixStyle }] } : { plain, runs: [] };
        }
        // 背景带：首行前缀段（bold+dim+bg〔+回退前景〕）+ 其余整段 bg；续行整行 bg
        const runs: StyleRun[] = [{ start: 0, end: 2, style: prefixStyle }];
        if (plain.length > 2) runs.push({ start: 2, end: plain.length, style: bodyStyle });
        return { plain, runs };
      });
      // R-2 全宽带（fillBg 行级尾腿）：bg 在场 → 三明治空行与正文行各携
      // fillBg（行尾残区铺满至屏宽——外素内染：块前垫是制度行不染）；
      // slashEcho / 无 bg 形维持素行（尾腿缺席零变）
      if (bg !== undefined) {
        return withPad(
          [
            { plain: '', runs: [], fillBg: bg },
            ...styled.map((line): StyledLine => ({ ...line, fillBg: bg })),
            { plain: '', runs: [], fillBg: bg },
          ],
          leadingGap,
        );
      }
      return withPad([{ plain: '', runs: [] }, ...styled, { plain: '', runs: [] }], leadingGap);
    }
    case 'thinking':
      // 思考块两档渲染（blocks/thinking 纯函数——槽前缀行同函数两用）；定稿块
      // 恒 settled 档（durationMs 缺席 = 投影形——标签诚实无时长）；块前垫
      // 1 素空行（R-1 制度行——与槽组合腿间垫镜像同形）
      return withPad(
        renderThinkingStyledLines(
          {
            text: block.text,
            expanded: block.expanded,
            phase: 'settled',
            durationMs: block.durationMs,
            theme: block.theme,
            toggleHint: block.toggleHint,
          },
          columns,
          block.doc,
        ),
        leadingGap,
      );
    case 'tool-card':
      // 块前垫（TUI 对标 Codex 五件批 C 件 R4 起垫——R-1 块间空行制度并入：
      // 卡间分离垫即制度行不再单列）：渲染层块前空行垫 1 行、块账不动
      // （append-only 律——与 user 块上下空行包夹同构的单侧形，无条件前置保
      // 渲染纯函数性）；卡面染色由 tool-card 件出口统一施加（toolCardBg
      // ——键缺席恒零施加）
      // 透传勘正（挖掘 49 轮件 B 装配缺口收口）：本白名单是主屏（main-screen
      // renderBlockLines）与回看器（history-viewer）两径的唯一 tool-card 渲染
      // 透传位——bodyRuns（本件色彩保真）与 diffStartLines（45 轮真行号——
      // 修前漏传 = 主屏与回看器 edit 卡行号槽恒空白，直调单测绿掩盖装配链
      // 缺口）两席补齐；后续 ToolCardView 扩字段须同步此白名单（扩面纪律）
      return withPad(
        [
          ...renderToolCardStyledLines(
            {
              name: block.name,
              brief: block.brief,
              status: block.status,
              body: block.body,
              bodyRuns: block.bodyRuns,
              diff: block.diff,
              ...(block.patchFailed !== undefined ? { patchFailed: block.patchFailed } : {}),
              ...(block.exitCode !== undefined ? { exitCode: block.exitCode } : {}),
              ...(block.transportError === true ? { transportError: true } : {}),
              diffStartLines: block.diffStartLines,
              expanded: block.expanded,
              theme: block.theme,
              durationMs: block.durationMs,
              toggleHint: block.toggleHint,
              renderInput: block.renderInput,
              group: block.group,
            },
            columns,
          ),
        ],
        leadingGap,
      );
    case 'tool-call':
      // ⚙ 简行（孤儿兜底）：名段用户面动词（V-0 注⑤——呈现位转写，账存原始名；
      // 非内建名 `__` → `.` 同律——R17 之二 toolDisplayName 单源）
      // + 块前垫（R-1 制度行）
      return withPad([dimStyledLine(` ${TOOL_RUN_MARK} ${toolDisplayName(block.name)}${block.brief}`)], leadingGap);
    case 'tool-result': {
      // R118 ②：孤儿结果简行消费 toolName——` ↳ {工具动词} · {首行截 40}` dim 两段
      // （toolName 缺席 = 旧投影形回落裸简行；bash → 执行命令）
      if (block.toolName !== undefined && block.toolName !== '') {
        const verb = block.toolName === 'bash' ? '执行命令' : toolDisplayName(block.toolName);
        return withPad([dimStyledLine(` ↳ ${verb} · ${block.brief}`)], leadingGap);
      }
      return withPad([dimStyledLine(` ↳ ${block.brief}`)], leadingGap);
    }
    case 'tool-declined':
      // 被拒命令简行（R114 ③）：`$ cmd`（仅 `$ ` dim，命令原文平前景）+ `已拒绝` dim；
      // 非命令工具回落 `工具名` + `已拒绝` dim——拒绝是第四形而非失败卡
      return withPad(
        block.isCommand
          ? [{ plain: `$ ${block.label}`, runs: [{ start: 0, end: 2, style: DIM_STYLE }] }, dimStyledLine('已拒绝')]
          : [{ plain: block.label, runs: [] }, dimStyledLine('已拒绝')],
        leadingGap,
      );
    case 'error': {
      // 错误块（P0 静默链修复批——07 §4.1）：行首 ✗ 前缀（注⑩——✗ 形退役）+
      // error 语义键前景整行（与 tool-card.ts 语义色消费同源）；折行续行两空格
      // 缩进（user 块同律）。
      // JSON 可读化前置（界面美化役批⑦）：401/403 类应答体先提取可读形首行
      // （message 字段优先），原文随后展开可见。行数帽（2026-09-20 TUI 修复
      // 组 1 批 F5）：网关 403 类错误体是整段裸 JSON（单「行」折开后数十行噪声
      // 全量上屏）——首行摘要语义：保前 ERROR_PREVIEW_LINES-1 行 + 截断标记行
      // 收口（剩余行数明示），error 前景同游程保持错误语义可辨
      // 护栏注记同转写（注④双轨分层——错误块若含超帽产物同律人读化）
      // R121：`✗ ` / `  ` 前缀 2 列作 startColumn——tab 停靠位承接 gutter
      const lines = wrapText(humanizeGuardedOutput(errorReadableText(block.text)), columns - 2, { startColumn: 2 });
      const style: Readonly<{ fg: ColorValue }> = Object.freeze({ fg: block.theme.error });
      const renderErrorLine = (line: string, i: number): StyledLine => {
        const plain = (i === 0 ? '✗ ' : '  ') + line;
        return { plain, runs: [{ start: 0, end: plain.length, style }] };
      };
      if (lines.length <= ERROR_PREVIEW_LINES) return withPad(lines.map(renderErrorLine), leadingGap);
      const kept = lines.slice(0, ERROR_PREVIEW_LINES - 1).map(renderErrorLine);
      const dropped = lines.length - (ERROR_PREVIEW_LINES - 1);
      const marker = `  ⋯（错误详情已省 ${dropped} 行）`;
      return withPad([...kept, { plain: marker, runs: [{ start: 0, end: marker.length, style }] }], leadingGap);
    }
    case 'compaction':
      // 压缩时间线分隔行（B2 批 2）：dim 单行（回合记账线族同款——不占全宽
      // 染色、无背景带）；N 缺席 = 旧载体降级形。词面单源 compactionSeparatorLine
      // （contracts/ccr-marker——B2 webui 对端迁移批起 TUI/webui 双消费，本位
      // 原两形模板串收敛单源）+ 块前垫（R-1 制度行）
      return withPad([dimStyledLine(compactionSeparatorLine(block.count))], leadingGap);
    case 'session-header':
      // 会话头卡（R29/spec-1 去框平面形）：首块豁免位由调用侧 leadingGap=false
      // 施加（main-screen B 段 !(i===0 && blocksOffset===0) 同判据——头卡即首块
      // top:0 无垫）；前导空行归块内（renderSessionHeaderLines 行 0）
      return withPad(renderSessionHeaderLines(block, columns), leadingGap);
    case 'approval-decision':
      // 审批决策行（挖掘 31 轮 [1]）：单行制（无折行族——超宽走出口帽
      // capStyledLine 整字截断）+ 块前垫（R-1 制度行）
      return withPad([approvalDecisionLine(block)], leadingGap);
    case 'todo-snapshot':
      // todo 快照块（挖掘 35 轮 B8 + R122 两形）：折叠态缺省（卡头 ` · N/M 完成`
      // 计数 + 至多 3 步排序预览）/ 展开态全步骤折行；会话级翻转位纳管
      // + 块前垫（R-1 制度行）
      return withPad(renderTodoSnapshotLines(block, columns), leadingGap);
    case 'model-change':
      // 模型切线块（挖掘 52 轮件 B）：单行制（无折行族——超宽走出口帽
      // capStyledLine 整字截断）+ 块前垫（R-1 制度行）；durable 归位块
      //（repaint 重建自 fold 同集——非 live-only 族）
      return withPad([modelChangeLine(block)], leadingGap);
    case 'notice':
      // 宿主通知块（挖掘 53 轮件 C）：单行制（无折行族——超宽走出口帽
      // capStyledLine 整字截断）+ 块前垫（R-1 制度行）；durable 归位块
      //（repaint 重建自 collect 同集——非 live-only 族）
      return withPad([noticeLine(block)], leadingGap);
    case 'review':
      // 评审 findings 块（35 池件 9）：卡式多行（卡头+条目+正文——正文是
      // 唯一折行面按 columns wrap；条目单行制走出口帽）+ 块前垫（R-1 制度
      // 行）；durable 归位块（repaint 重建自 collect 同集——非 live-only 族）
      return withPad(renderReviewLines(block, columns), leadingGap);
    case 'ask-decision':
      // 问答落史行（挖掘 36 轮 [2]）：单行制（无折行族——超宽走出口帽
      // capStyledLine 整字截断）+ 块前垫（R-1 制度行）；live-only 旁支
      //（重建后诚实消失——块型注释律）
      return withPad([askDecisionLine(block)], leadingGap);
    case 'turn-recap':
      // 回合收尾记账线（R29/spec-95 Codex 形）：2 列缩进 dim 文本行、超宽按现
      // columns 折行（resize 后重算）+ 块前垫（R-1 制度行）；live-only 旁支（重建
      // 后诚实消失）；空 label 零行零垫
      return block.label === '' ? [] : withPad(turnRecapLines(block, columns), leadingGap);
    case 'streaming': {
      // 槽渲染 = 思考前缀行 + doc 行（拼接序与定稿换装块序一致——冻结跳行前提）；
      // markdown 直推档走网格管线（bullet 槽同轴——与定稿 markdown 块逐行同形）；
      // 降档（doc = null）纯文本直推（bullet 前缀同律）；空文本零行。
      // R-1 槽组合镜像：[头垫]+think+[腿间垫]+doc——每腿各前 1 素空行（闭槽
      // 拆块后 thinking 块+[垫]+markdown 块逐行同形）；leadingGap=false 首槽
      // top:0 无头垫（首块豁免位——B 段/C 段同参冻结跳行不漂移）
      const lines: StyledLine[] = [];
      if (leadingGap) lines.push(BLANK_LINE);
      if (block.thinking !== '')
        lines.push(...renderThinkingStyledLines(slotThinkingView(block, columns), columns, block.thinkingDoc));
      if (block.thinking !== '' && (block.doc !== null || block.text !== '')) lines.push(BLANK_LINE); // 腿间垫（两腿在场才插——思考未 settled 全槽不冻定律护住前缀稳定性）
      if (block.doc !== null)
        lines.push(...renderDocLines(block.doc, bulletDocWidth(columns)).map((line, i) => bulletSlotLine(line, i)));
      else if (block.text !== '')
        // R121：降档纯文本直推同承 bullet 槽起列（与 doc 档 tab 停靠位同律）
        lines.push(
          ...wrapText(block.text, bulletDocWidth(columns), { startColumn: BULLET_PREFIX_WIDTH }).map(
            (text, i): StyledLine => bulletSlotLine({ plain: text, runs: [] }, i),
          ),
        );
      return lines;
    }
  }
}

/**
 * 槽思考视图折算（注④标签档——全量渲染与尾窗渲染两腿单源）：settled 即转
 * 定稿档（时长 = settledAt − startAt 双戳齐备才算，缺任一戳诚实缺席）；
 * 未 settled 流式档无计量。
 *
 * 轨道 A 采样预览位（流式节拍律批①——L220 ①；义务 #1）：`previewText` = 槽采样位在场
 * 且采样列宽 === 渲染列宽时的采样文（标签与 `thinking` 原文解耦——窗内重绘读不到最新
 * 原文）；缺席或列宽失配（resize 后按新宽自原文现算）传 null——渲染按 text 现算。
 */
function slotThinkingView(slot: Extract<TranscriptBlock, { kind: 'streaming' }>, columns: number): ThinkingView {
  const durationMs =
    slot.thinkingSettled && slot.thinkingStartAt !== null && slot.thinkingSettledAt !== null
      ? slot.thinkingSettledAt - slot.thinkingStartAt
      : undefined;
  const preview = slot.thinkingPreview ?? null;
  return {
    text: slot.thinking,
    expanded: slot.thinkingExpanded,
    phase: slot.thinkingSettled ? 'settled' : 'streaming',
    durationMs,
    theme: slot.theme,
    toggleHint: slot.toggleHint,
    previewText: preview !== null && preview.columns === columns ? preview.text : null,
  };
}

/**
 * 槽稳定行数（批 10i + 2026-12-02 L211 R33——main-screen 冻结账消费）：思考行稳定
 * 判据 = thinkingSettled（思考块全在末文本块前——标签字数与体行此后不再变，全行
 * 皆稳）+ doc 稳定面（R33 行级稳定 + 四形回持集：块内已终态行数计量，普通段落与
 * 开栏代码块已换行源行直入稳定面；表格 / 可变围栏 / 裸列表标记行回持）。**思考在场
 * 未定 → 冻结面整体为空**：槽行头是逐帧变的标签行，冻结是前缀连续操作（头行不可跳）
 * ——其后 doc 稳定面不得越过不稳头行先冻（未冻起步形：settled 翻 false 即冻结面为
 * 零、帧帧全量重写）。settled 非单调（思考/文本交错——后到思考翻回 false）：已冻
 * 思考行随之变不稳内容，main-screen 冻结账按本值让位重算收缩、让位行回换装重写域
 * （终值标签随定稿换装收敛——2026-09-15 挂账解挂批勘正）。
 */
export function stableSlotLineCount(
  slot: Extract<TranscriptBlock, { kind: 'streaming' }>,
  columns: number,
  leadingGap = true,
): number {
  if (slot.thinking !== '' && !slot.thinkingSettled) return 0; // 不稳头行止冻——前缀连续律
  // 渲染热路径 D2——思考行计数算术：修前经 renderThinkingStyledLines 全量
  // 渲染（展开档 = CellGrid 整面分配 + 落格 + 逐行读回）只为取 .length；改
  // 为行数算术（与渲染函数产出行数同源同律——见 thinkingRowCount 头注）
  const thinkingRows =
    slot.thinking !== ''
      ? thinkingRowCount(
          { text: slot.thinking, expanded: slot.thinkingExpanded, theme: slot.theme },
          columns,
          slot.thinkingDoc,
          // 思考体 doc 缺席的即时构档（旧形）与正文槽 doc 同档（槽 doc 缺席 = 进程级槽）
          slot.doc?.linkContext ?? processLinkContext(),
        )
      : 0;
  // R-1 槽组合镜像账（与 renderBlockStyledLinesUncapped streaming case 逐行同形）：
  // [头垫]+think+[腿间垫]+doc——两垫各 1 行；腿间垫两腿在场才插（思考
  // append-only → 垫出现即不消失，且出现时 doc 腿零行在账、无既有行移位）
  const gap = leadingGap ? 1 : 0;
  const interGap = slot.thinking !== '' && (slot.doc !== null || slot.text !== '') ? 1 : 0;
  // doc 腿计量宽 = 渲染腿同宽（bullet 槽前缀宽 2——renderDocLines/rowsFor 均
  // 按 columns−2 折行；修前全宽计量使折行数与渲染行集漂移，窄形边界文本
  // 冻结账错位）
  return gap + thinkingRows + interGap + (slot.doc !== null ? slot.doc.stableLineCount(bulletDocWidth(columns)) : 0);
}

/**
 * thinking 前缀行数算术（D2 计数腿——与 stableSlotLineCount 注同役）：与
 * renderThinkingStyledLines 的产出行数同源同律镜像——空文 0 行；折叠档 =
 * 标签单行（体 doc 不触）；展开档 = 标签行 + max(1, 体 doc 量高)（体 doc
 * 缺席即时构档与渲染支路同形；max(1) 镜像其空体网格保底行）。计数从此
 * 不进网格管线——展开档大量高的网格分配/落格/读回从计数腿除名。
 */
function thinkingRowCount(
  view: { readonly text: string; readonly expanded: boolean; readonly theme: ResolvedTheme },
  columns: number,
  doc?: RowsSource | null,
  linkContext?: LinkRenderContext,
): number {
  if (view.text === '') return 0;
  if (!view.expanded) return 1; // 折叠档 = 单标签行（体 doc 缺席亦然——渲染支路折叠不触 doc）
  const bodyDoc = doc ?? MarkdownDoc.of(view.text, view.theme, undefined, linkContext);
  return 1 + Math.max(1, bodyDoc.measure(columns));
}

/** RowsSource doc → 带样式行集（markdown 定稿与流式 doc 共用——同管线律）。
 * 行集直转（挖掘 36 轮批〔5〕OSC-8）：修前经 CellGrid 整面往返（render 落格
 * + gridRowToStyled 读回——engine Cell 三元无 href 位、链接元数据至此即丢）
 * 改 doc.rowsFor 装配行集逐行 docRowToStyledLine 直转——href 全程可达；
 * doc.render + gridRowToStyled 降级为测试锁定的参照实现（生产零调用）。 */
function renderDocLines(doc: RowsSource, columns: number): StyledLine[] {
  const rows = doc.rowsFor(columns);
  const lines: StyledLine[] = [];
  // R121：行集直转承 doc 起列（bullet 槽 gutter）——tab 列位 / 裁格界与折行引擎同基
  for (let r = 0; r < rows.length; r++) {
    lines.push(docRowToStyledLine(rows[r]!, columns, doc.startColumn));
  }
  return lines;
}

/** 槽尾窗渲染产出（渲染热路径 D1——尾窗渲染） */
export interface SlotTailLines {
  /** 槽总行数（thinking 前缀 + doc 行——与全量渲染 renderBlockLines 同源计数） */
  readonly total: number;
  /**
   * 槽总物理行数（2026-12-02 R32 + 2026-12-03 N2——主屏不预折 URL 行交终端软折：
   * 渲染行可占多物理行）：Σ逐行物理高 = 终端折行模拟行数（`measureTerminalWrap`，
   * 含宽字列缘早折），非越宽行恒 1。主屏容量 / 溢出 / 余行清除按此账（append-only
   * 块账「每渲染行 = 恰一物理行」律的物理形）。
   */
  readonly totalPhysical: number;
  /** 尾窗行（ANSI 串；索引 0 = 槽第 startRow 行——与全量渲染切片逐字节一致） */
  readonly lines: string[];
  /** 尾窗行逐行物理高（与 lines 同长——主屏冻结段物理行累加源） */
  readonly heights: number[];
}

/**
 * 渲染行物理高（R32 + N2 终端折行模拟单源）：与主屏 `writeLine` 同用
 * `measureTerminalWrap`——行末剩 1 列遇双宽字整字下移时物理高与终端实占行数一致
 * （修前 `ceil(宽/列)` 少计一行，致槽收缩回退时余行 EL 漏清末物理行）；非越宽行恒 1。
 */
function physicalRowsOf(plain: string, columns: number): number {
  return measureTerminalWrap(plain, columns).rows;
}

/**
 * 流式槽尾窗渲染（渲染热路径 D1——尾窗渲染）：只渲染 [startRow, total) 段。
 * leadingGap = 槽头垫开关（R-1 槽组合镜像——与全量渲染 streaming case 的
 * [头垫]+think+[腿间垫]+doc 同形同账；首槽 top:0 豁免位 false）。
 *
 * 动机：修前 present() 每帧全量渲染整槽（含冻结前缀）——已冻结行是
 * append-only 升格 durable 的不可回改内容（升格后永不再写），重渲染纯白算
 * 且不进 slotFrameBytes 帽（冻结面白算不可观测）；3600 行槽实测 75ms/帧 =
 * 60fps 预算 4.5 倍。
 *
 * 字节等价契约：`(total, lines) ≡ (renderBlockLines(slot, columns, leadingGap).length,
 * renderBlockLines(slot, columns, leadingGap).slice(effectiveStart))`——effectiveStart =
 * max(startRow, total − tailCap)（tailCap 缺省无穷 = startRow 本值——缺省调用形
 * 零变）；对拍锁在 transcript.test.ts（多形语料 × 多宽 × 多起点 × 双 leadingGap ×
 * 多 tailCap）。R32 起尾窗帽按**物理行**选带（自尾累高至越帽止——非越宽行高恒 1，
 * 与行数帽全等、契约维持）；越宽行（整行仅 URL 不预折）整行入带不可再切。legs：
 * - thinking 腿：行数走 thinkingRowCount 算术；startRow 落思考区内才渲染
 *   （折叠档 = 标签单行便宜；展开档 opt-in 走原渲染函数——ctrl+x t 罕见路径，
 *   仍经 renderThinkingStyledLines 保字节同源）；
 * - doc 腿：doc.rowsFor 装配行集（块级缓存承接 + D4 尾块增量折叠）自
 *   docStart = startRow − thinkingRows 起逐行 docRowToStyledLine 直转
 *   （跳过 CellGrid 整面往返）+ 出口帽 capStyledLine + ANSI 序列化——
 *   与 renderBlockStyledLines 出口同律；
 * - 降档腿（doc = null）：纯文本 wrapText 切片（应急路径——字节帽超标回退
 *   形，wrapText 纯文本无网格往返，成本可忍）。
 *
 * 回退形（正确性优先）：startRow = 0 且 tailCap ≥ total 即全量渲染——repaint/
 * resize/新槽开账/让位收缩后的首帧自然走全量（调用方 main-screen 注释在位）。
 */
export function renderSlotTailLines(
  slot: Extract<TranscriptBlock, { kind: 'streaming' }>,
  columns: number,
  startRow: number,
  leadingGap = true,
  /** 渲染帽（42 轮件 A——不稳尾段溢出尾窗化）：尾窗**物理行**数上限（R32）；缺省无穷零变 */
  tailCap = Number.POSITIVE_INFINITY,
): SlotTailLines {
  // R-1 槽组合镜像账（renderBlockStyledLinesUncapped streaming case 同形）：
  // [头垫]+think+[腿间垫]+doc——startRow 偏移映射随两垫前移；垫行 ANSI 空串
  // （主屏空行直写形字节不变——BLANK_LINE 序列化同形）
  const gap = leadingGap ? 1 : 0;
  const interGap = slot.thinking !== '' && (slot.doc !== null || slot.text !== '') ? 1 : 0;
  const thinkingRows =
    slot.thinking !== ''
      ? thinkingRowCount(
          { text: slot.thinking, expanded: slot.thinkingExpanded, theme: slot.theme },
          columns,
          slot.thinkingDoc,
        )
      : 0;
  // doc 行集/降档行集先取 + total 前置折算：渲染帽判据需先知 total（42 轮件 A——
  // 行集算术与全量渲染同源不变，仅取行前置）
  const docWidth = bulletDocWidth(columns);
  const docRows = slot.doc !== null ? slot.doc.rowsFor(docWidth) : null;
  // R121：降档纯文本行集承 bullet 槽起列（与上方渲染腿同律——字节等价契约前提）
  const plainRows =
    slot.doc === null && slot.text !== '' ? wrapText(slot.text, docWidth, { startColumn: BULLET_PREFIX_WIDTH }) : null;
  const docRowCount = docRows !== null ? docRows.length : plainRows !== null ? plainRows.length : 0;
  const docOffset = gap + thinkingRows + interGap;
  const total = docOffset + docRowCount;
  // 逐行物理高（R32 + R33 热路径收窄）：仅未冻段（[startRow, total)）做完整
  // docRowToStyledLine + bulletSlotLine + capStyledLine 转换；已冻前缀（[0, startRow)）
  // 免全量转换——字素数 × 2 + 前缀宽 ≤ 列宽的常规行数学上恒占 1 物理行（零分配快路），
  // 仅潜在越宽行（整行仅 URL 不预折形）才回落精确算术，兼保长开栏代码块 O(未冻行) 与
  // totalPhysical 逐行精确。
  const needThinkingStyled = slot.thinking !== '' && (startRow < gap + thinkingRows || slot.thinkingExpanded);
  const thinkingStyled = needThinkingStyled
    ? renderThinkingStyledLines(slotThinkingView(slot, columns), columns, slot.thinkingDoc)
    : [];
  const docTailFrom = Math.max(0, startRow - docOffset);
  const docStyledTail = new Map<number, StyledLine>();
  const styleDocRow = (r: number): StyledLine => {
    const cached = docStyledTail.get(r);
    if (cached !== undefined) return cached;
    const styled =
      docRows !== null
        ? capStyledLine(bulletSlotLine(docRowToStyledLine(docRows[r]!, docWidth, slot.doc!.startColumn), r), columns, {
            preserveUrlOnly: true,
          })
        : capStyledLine(bulletSlotLine({ plain: plainRows![r]!, runs: [] }, r), columns, { preserveUrlOnly: true });
    if (r >= docTailFrom) docStyledTail.set(r, styled);
    return styled;
  };
  const heights: number[] = [];
  for (let i = 0; i < gap; i++) heights.push(1);
  for (let i = 0; i < thinkingRows; i++) {
    // 折叠思考标签恒单行且经出口帽 ≤ 列宽 → 物理高恒 1；展开档走精确计量
    heights.push(
      needThinkingStyled
        ? physicalRowsOf(capStyledLine(thinkingStyled[i]!, columns, { preserveUrlOnly: true }).plain, columns)
        : 1,
    );
  }
  for (let i = 0; i < interGap; i++) heights.push(1);
  const safeFastMaxGraphemes = Math.floor((columns - BULLET_PREFIX_WIDTH) / 2);
  for (let r = 0; r < docRowCount; r++) {
    if (r < docTailFrom) {
      if (docRows !== null) {
        const row = docRows[r]!;
        // 快路（乙 N4 补 \t 守卫）：不含 \t 且每字素宽 ≤ 2，行长 × 2 + 前缀宽 ≤ 列宽即必不越宽 → 物理高恒 1（零分配）
        if (row.length === 0 || (row.length <= safeFastMaxGraphemes && !row.some((cell) => cell.grapheme === '\t'))) {
          heights.push(1);
        } else {
          heights.push(physicalRowsOf(styleDocRow(r).plain, columns));
        }
      } else {
        const text = plainRows![r]!;
        if (text.length === 0 || (text.length <= safeFastMaxGraphemes && !text.includes('\t'))) {
          heights.push(1);
        } else {
          heights.push(physicalRowsOf(styleDocRow(r).plain, columns));
        }
      }
    } else {
      heights.push(physicalRowsOf(styleDocRow(r).plain, columns));
    }
  }
  const totalPhysical = heights.reduce((sum, h) => sum + h, 0);
  // 渲染帽（42 轮件 A——尾窗化）：帽外顶行流式期不渲染（mutable tail 语义
  //——尾窗只保底段；调用方帽值 = 零触滚余量 + 冻结源）。缺省无穷时
  // effectiveStart ≡ startRow——三/四参既有调用形零变。自尾累物理高至越帽止
  //（钉底：至少含尾行）
  let effectiveStart = total;
  let acc = 0;
  while (effectiveStart > startRow && acc + heights[effectiveStart - 1]! <= tailCap) {
    effectiveStart--;
    acc += heights[effectiveStart]!;
  }
  if (effectiveStart === total && total > startRow) effectiveStart = total - 1;
  const lines: string[] = [];
  // 头垫尾窗段（effectiveStart = 0 落垫上——仅全量形触达，垫行单字节空串）
  if (effectiveStart < gap) lines.push('');
  // thinking 尾窗段（effectiveStart 落思考区内——超出则思考行全在冻结前缀，零渲染）
  if (slot.thinking !== '' && effectiveStart < gap + thinkingRows) {
    const thinkingLines = thinkingStyled.map((line) =>
      styledLineToAnsi(capStyledLine(line, columns, { preserveUrlOnly: true })),
    );
    for (let i = Math.max(0, effectiveStart - gap); i < thinkingLines.length; i++) lines.push(thinkingLines[i]!);
  }
  // 腿间垫尾窗段（垫行槽位 = gap+thinkingRows——effectiveStart 未越过才发；空串与
  // BLANK_LINE 序列化同形）
  if (interGap === 1 && effectiveStart < docOffset) lines.push('');
  // doc / 降档腿尾窗段（仅对 [docStart, docRowCount) 序列化；已冻前缀零转换零序列化）
  const docStart = Math.max(0, effectiveStart - docOffset);
  for (let i = docStart; i < docRowCount; i++) lines.push(styledLineToAnsi(styleDocRow(i)));
  return { total, totalPhysical, lines, heights: heights.slice(effectiveStart) };
}

/**
 * 流式槽尾窗渲染的不序列化出口（B5——tui-screen §2.4「活槽走 styled 出口变体」）：
 * 返回 `readonly StyledLine[]`，与 `renderSlotTailLines` 逐行同源，仅省去 ANSI
 * 序列化与反解析——owned `TranscriptView` 将 plain + runs（含 `StyleRun.href`）
 * 直写 `CellBuffer`。字节等价契约：
 * `renderSlotTailStyledLines(...).map(styledLineToAnsi) ≡ renderSlotTailLines(...).lines`
 * （锁在 transcript.test.ts）。
 *
 * 热路径收窄（3600 行槽毫秒级帧耗时保证）：
 * - 不需要为 [0, startRow) 计算 `totalPhysical`，仅按需转换与视口相交的行；
 * - `tailCap === Infinity` 时直接定位 `[startRow, min(total, startRow + maxRows))`；
 * - `tailCap < Infinity` 时自槽尾逆向累加物理高至越帽即停（最多访问 `tailCap + 1` 行），
 *   与 `renderSlotTailLines` 得到完全一致的 `effectiveStart`，却绝不触碰窗外前史行；
 * - `maxRows`（缺省无穷）供 owned 视图离底浏览活槽中段时截断窗口上界，避免自中段物化至槽尾。
 */
export function renderSlotTailStyledLines(
  slot: Extract<TranscriptBlock, { kind: 'streaming' }>,
  columns: number,
  startRow: number,
  leadingGap = true,
  tailCap = Number.POSITIVE_INFINITY,
  maxRows = Number.POSITIVE_INFINITY,
): readonly StyledLine[] {
  const gap = leadingGap ? 1 : 0;
  const interGap = slot.thinking !== '' && (slot.doc !== null || slot.text !== '') ? 1 : 0;
  const thinkingRows =
    slot.thinking !== ''
      ? thinkingRowCount(
          { text: slot.thinking, expanded: slot.thinkingExpanded, theme: slot.theme },
          columns,
          slot.thinkingDoc,
        )
      : 0;
  const docWidth = bulletDocWidth(columns);
  const docRows = slot.doc !== null ? slot.doc.rowsFor(docWidth) : null;
  const plainRows =
    slot.doc === null && slot.text !== '' ? wrapText(slot.text, docWidth, { startColumn: BULLET_PREFIX_WIDTH }) : null;
  const docRowCount = docRows !== null ? docRows.length : plainRows !== null ? plainRows.length : 0;
  const docOffset = gap + thinkingRows + interGap;
  const total = docOffset + docRowCount;
  const clampedStart = Math.max(0, Math.floor(startRow));
  if (clampedStart >= total) return [];

  // 惰性单行样式化 + 局部去重表：仅对实际触及的行做 StyledLine 构造（窗外行零分配）
  let thinkingStyled: StyledLine[] | null = null;
  const rowCache = new Map<number, StyledLine>();
  const styleRowAt = (idx: number): StyledLine => {
    const cached = rowCache.get(idx);
    if (cached !== undefined) return cached;
    let styled: StyledLine;
    if (idx < gap || (interGap === 1 && idx === gap + thinkingRows)) {
      styled = BLANK_LINE;
    } else if (idx < gap + thinkingRows) {
      if (thinkingStyled === null) {
        thinkingStyled = renderThinkingStyledLines(slotThinkingView(slot, columns), columns, slot.thinkingDoc);
      }
      styled = capStyledLine(thinkingStyled[idx - gap]!, columns, { preserveUrlOnly: true });
    } else {
      const r = idx - docOffset;
      styled =
        docRows !== null
          ? capStyledLine(
              bulletSlotLine(docRowToStyledLine(docRows[r]!, docWidth, slot.doc!.startColumn), r),
              columns,
              {
                preserveUrlOnly: true,
              },
            )
          : capStyledLine(bulletSlotLine({ plain: plainRows![r]!, runs: [] }, r), columns, { preserveUrlOnly: true });
    }
    rowCache.set(idx, styled);
    return styled;
  };

  let effectiveStart: number;
  if (tailCap === Number.POSITIVE_INFINITY) {
    effectiveStart = clampedStart;
  } else {
    // 逆向累物理高：因每行物理高 ≥ 1，最多回扫 tailCap + 1 行即定 effectiveStart，
    // 与 renderSlotTailLines 逐行同值且在 3600 行槽下维持 O(tailCap)
    effectiveStart = total;
    let acc = 0;
    while (effectiveStart > clampedStart) {
      const idx = effectiveStart - 1;
      const h =
        idx < gap || (interGap === 1 && idx === gap + thinkingRows)
          ? 1
          : physicalRowsOf(styleRowAt(idx).plain, columns);
      if (acc + h > tailCap) break;
      effectiveStart = idx;
      acc += h;
    }
    if (effectiveStart === total && total > clampedStart) effectiveStart = total - 1;
  }

  const limit = Number.isFinite(maxRows) ? Math.max(0, Math.floor(maxRows)) : total;
  const windowEnd = Math.min(total, effectiveStart + limit);
  const out: StyledLine[] = [];
  for (let idx = effectiveStart; idx < windowEnd; idx++) {
    out.push(styleRowAt(idx));
  }
  return out;
}

/**
 * 槽总行数只读观察面（B5——owned 布局算术的计数腿）：与 `renderSlotTailLines.total`
 * 同一算式（R-1 槽组合镜像账 [头垫]+think+[腿间垫]+doc），**零渲染**（思考行走
 * thinkingRowCount 算术、doc 腿走 measure 计量腿）。owned `TranscriptView` 每帧
 * 布局先知槽高再按视口相交窗调用 `renderSlotTailStyledLines`。
 */
export function slotLineCount(
  slot: Extract<TranscriptBlock, { kind: 'streaming' }>,
  columns: number,
  leadingGap = true,
): number {
  const gap = leadingGap ? 1 : 0;
  const interGap = slot.thinking !== '' && (slot.doc !== null || slot.text !== '') ? 1 : 0;
  const thinkingRows =
    slot.thinking !== ''
      ? thinkingRowCount(
          { text: slot.thinking, expanded: slot.thinkingExpanded, theme: slot.theme },
          columns,
          slot.thinkingDoc,
        )
      : 0;
  const docWidth = bulletDocWidth(columns);
  const docRowCount =
    slot.doc !== null
      ? slot.doc.measure(docWidth)
      : slot.text !== ''
        ? wrapText(slot.text, docWidth, { startColumn: BULLET_PREFIX_WIDTH }).length
        : 0;
  return gap + thinkingRows + interGap + docRowCount;
}

/** 简行块的带样式形（整行 dim——与 ANSI 形 dim() 字节同源） */
function dimStyledLine(text: string): StyledLine {
  return { plain: text, runs: [{ start: 0, end: text.length, style: DIM_STYLE }] };
}

/**
 * 块 → 行序列化（渲染管线单源——批 10f-4 提取为可复用函数；主屏直写消费形）。
 * 带样式行本体经 styledLineToAnsi 导出 ANSI 串——与回看器 cell 写出形零第二
 * 渲染器（renderBlockStyledLines 注）。
 */
export function renderBlockLines(block: TranscriptBlock, columns: number, leadingGap = true): string[] {
  return renderBlockStyledLines(block, columns, leadingGap).map(styledLineToAnsi);
}

/** 消息文本块拼接（user/assistant/toolResult 通用；自定义角色与无文本块返 ''） */
function textOf(message: AgentMessage): string {
  // isStandardMessage 守卫先行——CustomMessage role: string 非字面判别位，
  // 相等/开关收窄均排不掉，经守卫归一到标准三角色（自定义角色呈现侧宽容跳过）
  if (!isStandardMessage(message)) return '';
  if (typeof message.content === 'string') return message.content; // user 纯文本形
  if (message.role === 'toolResult') return joinToolResultBlocks(message.content);
  return joinTextBlocks(message.content);
}

/** R119 未知／畸形 MCP 块 JSON 截断字符帽（护屏——07 §4.1 L194） */
const UNKNOWN_BLOCK_JSON_MAX_CHARS = 200;

/** 未知／畸形工具结果块 JSON 兜底（截 200 字符护屏） */
function unknownBlockFallback(block: unknown): string {
  let raw: string;
  try {
    raw = JSON.stringify(block) ?? '';
  } catch {
    raw = String(block);
  }
  if (raw.length <= UNKNOWN_BLOCK_JSON_MAX_CHARS) return raw;
  return `${raw.slice(0, UNKNOWN_BLOCK_JSON_MAX_CHARS - 1)}…`;
}

/**
 * 工具结果块呈现摘要拼接（R119——07 §4.1 L194；与 user 侧 joinTextBlocks 分立，
 * 不触 R67 图片占位词面）：
 * - text：文本原文（多 text 块按块分行，共享 R117 头部 3 屏行预算）；
 * - image：有效 image → `[返回图片]`；
 * - audio：有效 audio → `[音频内容]`；
 * - resource（embedded resource）：文本型 → `[嵌入资源 {uri}] {首行}（共 N 行）`，
 *   二进制/空文本型 → `[嵌入资源 {uri}]`；
 * - resource_link：`[链接 {uri}]`；
 * - 未知或畸形块：保留 JSON 原文截 200 字符护屏。
 */
function joinToolResultBlocks(blocks: readonly unknown[]): string {
  const parts: string[] = [];
  for (const raw of blocks) {
    if (typeof raw !== 'object' || raw === null) continue;
    const block = raw as Record<string, unknown>;
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    } else if (block.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string') {
      parts.push('[返回图片]');
    } else if (block.type === 'audio' && typeof block.data === 'string' && typeof block.mimeType === 'string') {
      parts.push('[音频内容]');
    } else if (
      block.type === 'resource' &&
      typeof block.resource === 'object' &&
      block.resource !== null &&
      typeof (block.resource as Record<string, unknown>).uri === 'string' &&
      (block.resource as Record<string, unknown>).uri !== ''
    ) {
      const res = block.resource as Record<string, unknown>;
      const uri = sanitizeLineText(res.uri as string);
      if (typeof res.text === 'string' && res.text !== '') {
        const resLines = res.text.split('\n');
        const first = ellipsize(sanitizeLineText(resLines[0]!.trim()), 80);
        const countSuffix = resLines.length > 1 ? `（共 ${resLines.length} 行）` : '';
        parts.push(first !== '' ? `[嵌入资源 ${uri}] ${first}${countSuffix}` : `[嵌入资源 ${uri}]${countSuffix}`);
      } else {
        parts.push(`[嵌入资源 ${uri}]`);
      }
    } else if (block.type === 'resource_link' && typeof block.uri === 'string' && block.uri !== '') {
      parts.push(`[链接 ${sanitizeLineText(block.uri)}]`);
    } else {
      parts.push(unknownBlockFallback(block));
    }
  }
  return parts.join('\n');
}

/**
 * 图片占位行文案构造（03 §10.4 剪贴板附件批注⑦ + 07 §4.1 L194 R67 S 档：
 * 占位词面由 `[图片]` 改 `[图片 #N]`，回显侧 N = 该消息图序 1 起连续编号）：
 * 终端无图呈现面，user 块 image/image-ref 块降本占位行在场（webui 粘贴的图在
 * TUI 侧以占位行可见——同一 durable 事件两通道呈现）；joinTextBlocks 现状静默
 * 丢图升格诚实占位。与稿面 clipboard-image.ts 同词面同笔。
 */
function imagePlaceholderLine(index: number): string {
  return `[图片 #${index}]`;
}

/**
 * 文本块抽取拼接（图文/思考/工具块族里 text 块的串接——无文本块返 ''）。
 * image/image-ref 块降「[图片 #N]」占位行：每块一行、图序保留（N = 该消息内
 * 图序 1 起）——与文本行序交织按 content 块序（03 §10.4 剪贴板附件批注⑦ + R67）。
 * 文本块相邻仍零分隔直拼（既有行为不变——占位行只求自身独占一行，行界只在占位
 * 两侧按需补齐）。
 */
function joinTextBlocks(blocks: readonly { type: string; text?: string }[]): string {
  let out = '';
  let lastWasPlaceholder = false; // 上一块是否图占位——其后文本块须另起一行
  let imageSeq = 0; // 该消息内图序（1 起——R67 回显侧编号）
  for (const block of blocks) {
    if (block.type === 'text' && typeof block.text === 'string') {
      // 占位后首文本块补行界（占位行不被后续文本粘连——每块一行的「块」语义）
      if (lastWasPlaceholder) out += '\n';
      out += block.text;
      lastWasPlaceholder = false;
    } else if (block.type === 'image' || block.type === 'image-ref') {
      // 图块占位（type 字符串直判——image-ref 块形由剪贴板附件批扩，本位不依赖联合收窄）
      imageSeq += 1;
      if (out !== '' && !out.endsWith('\n')) out += '\n';
      out += imagePlaceholderLine(imageSeq);
      lastWasPlaceholder = true;
    }
  }
  return out;
}

/** 思考块抽取拼接（批 10i——连续思考块 '\n\n' 串接；redacted 无文本体跳过） */
function joinThinkingBlocks(blocks: readonly { type: string; thinking?: string }[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'thinking' && typeof block.thinking === 'string') parts.push(block.thinking);
  }
  return parts.join('\n\n');
}

/** 思考文抽取（宽面消息守卫归一——非 assistant/自定义角色返 ''） */
function thinkingOf(message: AgentMessage): string {
  if (!isStandardMessage(message) || message.role !== 'assistant') return '';
  return joinThinkingBlocks(message.content);
}

/** 思考已定判据的宽面守卫形（单源复调 stream-pacer.ts thinkingSettledBeforeText——非 assistant 恒未定） */
function thinkingSettledOf(message: AgentMessage): boolean {
  if (!isStandardMessage(message) || message.role !== 'assistant') return false;
  return thinkingSettledBeforeText(message.content);
}

/**
 * assistant 消息是否携带任何用户可见内容（R109 探索组切窗锚单源判据——
 * 07 篇 L196 勘正，乙 B1）：正文、思考或失败终态 errorMessage 三者任一非空为真；
 * 纯 toolCall（三者皆空）返回 false，不截断多轮串行只读探索的组窗聚合。
 */
function hasAssistantVisibleContent(message: AgentMessage): boolean {
  if (!isStandardMessage(message) || message.role !== 'assistant') return false;
  return (
    textOf(message) !== '' ||
    joinThinkingBlocks(message.content) !== '' ||
    (message.errorMessage !== undefined && message.errorMessage !== '')
  );
}

/** bash 输出分节标记（`--- stdout ---` / `--- stderr ---`）定位正则（乙 B2） */
const BASH_SECTION_MARKER_RE = /(?:^|\n)--- (?:stdout|stderr) ---\n/;
/** bash 60KiB 截尾注记行定位正则（与 plugins/exec/bash.ts 同形，乙 B2） */
const BASH_TRUNCATED_TRAILER_RE = /\n（输出超 60KiB 已截尾：实收 \d+ 字节，保尾部）$/;

/**
 * bash 到达序合流合并（R117/R118 乙 B2）：使用 `details.combinedOutput` 替换
 * `rawText` 中的 `--- stdout ---` / `--- stderr ---` 分节主体时，完整保留分节前的
 * 非分节头信息（`Exit code: ...`、`[EXEC_TIMEOUT] ...`、`[EXEC_ABORTED] ...`、
 * `[EXEC_SPAWN_FAILED] ...`、信号终止行）以及尾行 60KiB 截尾注记；无分节标记的
 * 非空文本（如策略拒绝报文）原样保留。
 */
function mergeBashCombinedOutput(rawText: string, combinedOutput: string): string {
  if (rawText === '') return combinedOutput;
  const sectionMatch = BASH_SECTION_MARKER_RE.exec(rawText);
  if (sectionMatch === null) return rawText;
  const header = rawText.slice(0, sectionMatch.index);
  const afterSection = rawText.slice(sectionMatch.index);
  const trailerMatch = BASH_TRUNCATED_TRAILER_RE.exec(afterSection);
  const trailer = trailerMatch !== null ? trailerMatch[0].slice(1) : '';
  const body = trailer !== '' && combinedOutput.endsWith('\n') ? combinedOutput.slice(0, -1) : combinedOutput;
  const parts: string[] = [];
  if (header !== '') parts.push(header);
  if (body !== '') parts.push(body);
  if (trailer !== '') parts.push(trailer);
  return parts.join('\n');
}

/** details 结构化中止标记判定（tools-batch 中止合成位铸入 {aborted: true}） */
function isAbortedDetails(details: unknown): boolean {
  return typeof details === 'object' && details !== null && (details as { aborted?: unknown }).aborted === true;
}

/**
 * 参数键值短显白名单（UX 五问题批②——codex 对标复刻）：白名单键取值截 40
 * 列短显（command/path/pattern 等高频可读键），非白名单键维持键名形（呈现面
 * 克制不倒任意参数值——白名单外值面不进简述）。V-0 注⑤扩容：prompt（agent
 * 任务——裸键名形 → `任务=…` 人读）与 background（boolean 直显 `后台=true`）。
 * **射界收窄**（TUI 对标 Codex 批 R17 之二——exec-diff-026）：白名单形只辖
 * 内建工具（isBuiltinToolName——动词映射族 + 宿主会话内建名册）；非内建工具
 * （名含 `__` 的 MCP 复合名 / 插件注册名）改紧凑 JSON 值形——「MCP 参数可见性
 * 对标」在其主要消费对象上兑现（query/url/limit 等几乎全在白名单外，键名形
 * 只显 `(query, limit)`）。
 */
const ARG_VALUE_KEYS: ReadonlySet<string> = new Set(['command', 'path', 'pattern', 'file', 'prompt', 'background']);

/**
 * 工具简述：参数键名/键值序列。两形（TUI 对标 Codex 批 R17 之二分诊）：
 * - **内建工具**：白名单键值短显（UX 五问题批②）——string 值 `${键}=${值截 40
 *   列}`、number/boolean 值直显，其余形回退键名；整段受 BRIEF_WIDTH 帽；
 * - **非内建工具**（名含 `__` 或插件注册名）：**紧凑 JSON 参数值** `({"k":v,…})`
 *   ——codex tui/src/history_cell/mcp.rs:845-867 format_mcp_invocation 同构
 *   （serde_json::to_string 紧凑形：键序保插入序、无空白）；整段受
 *   COMPACT_JSON_BRIEF_WIDTH 帽 60。
 * 截断走 ellipsize `…` 单源口径（界面美化役批①——裸截无省略号的「悄然吃字」
 * 不可辨）。构造位消毒律（2026-09-21 补修批）：键名/值是 JSON 任意字符串可含
 * tab/LF——先 sanitizeLineText（tab 展开 2 空格 + LF 归一）再测宽截断（修前
 * tab 记宽 1 误过帽、简行发射位展开漂物理行账；JSON 形的控制字符已被
 * JSON.stringify 转义为 `\t`/`\n` 两字符——消毒幂等）。空参数零简述（两族同律）。
 */
function argsBrief(args: Record<string, unknown>, toolName: string): string {
  const keys = Object.keys(args);
  if (keys.length === 0) return '';
  if (!isBuiltinToolName(toolName)) {
    // 非内建：紧凑 JSON（序列化失败防御——模型面参数恒 JSON 形，理论不可达；
    // 兜底落内建白名单形不炸渲染链）
    let json: string;
    try {
      json = JSON.stringify(args);
    } catch {
      json = '';
    }
    if (json !== '') return ellipsize(sanitizeLineText(`(${json})`), COMPACT_JSON_BRIEF_WIDTH);
  }
  const parts = keys.map((key) => {
    if (!ARG_VALUE_KEYS.has(key)) return argKeyZh(key); // 非白名单键：键名形（值不进简述；键位用户面中文化 V-0 注⑤）
    const value = args[key];
    const label = argKeyZh(key); // 白名单键位同样经映射（prompt→任务 等——参数签名键位）
    if (typeof value === 'string') return `${label}=${ellipsize(sanitizeLineText(value), BRIEF_WIDTH)}`;
    if (typeof value === 'number' || typeof value === 'boolean') return `${label}=${String(value)}`;
    return label; // 对象/数组等复合值：键名形（不发明序列化）
  });
  return ellipsize(sanitizeLineText(`(${parts.join(', ')})`), BRIEF_WIDTH);
}

/** 行集选项（批 10f-4 帽参数化——主屏缺省帽之外的自定义档） */
export interface LiveTranscriptOptions {
  /**
   * 块帽（缺省 TRANSCRIPT_BLOCK_CAP = 500 主屏帽——主屏调用面零变化）。
   * 件 8 回看器全量档传 Number.POSITIVE_INFINITY（全量 durable 正文不截）。
   */
  readonly blockCap?: number;
  /**
   * markdown 主题（流式直推档与定稿块的渲染键源——批 10h；缺省
   * DEFAULT_THEME。换装经 setTheme——只影响后续新建 doc，已落账 doc 不回改
   * 〔durable 行已交 scrollback 物理不可回改〕）。批 10i 起思考块与工具卡
   * 同律（构造期烙印）。
   */
  readonly theme?: ResolvedTheme;
  /**
   * 动作键名取用面（批 10i——keyText(动作id) 单源消费；缺省册首键回退，
   * TuiBackend 装配位传 Keymap 实例的 keyText——用户覆盖后标签提示随动）。
   */
  readonly keyText?: (actionId: string) => string;
  /**
   * 注入钟（V-2 笔2 注④——思考段时长 = 消费端本地钟：thinking 首增量到达 →
   * settled；非事件载荷真源、与 run 级 durationMs 口径分立——冷读闸注）。
   * 测试注入可控钟；缺省墙钟。
   */
  readonly now?: () => number;
  /**
   * 会话头卡数据（07 §4.1 2026-10-10 Codex 样式复刻批 R-7）：在场 = 构造期
   * 即注入 durable 首块（值一次定格）+ loadProjection 投影重建同源前插；
   * 缺席 = 无头卡旧形（件 8 回看器复用本件零头卡——头卡是主屏转录区概念；
   * 确定性测试基线零扰动——footer 门控同律）。
   */
  readonly header?: SessionHeaderData;
  /**
   * 头卡血缘行动态取值位（R187 ②——07 L194「分叉自 <父题/短id> · 截止 seq N」）：
   * 头卡四值是进程级出生快照、不随切焦漂移；本位按聚焦会话现读（装配位注入
   * sessionLineageOf 闭包——切焦即变值），每次重铸头卡（构造 / loadProjection
   * 重建）时调用取值；缺席 / 返 undefined = 无血缘行（旧装配零行为变）。
   */
  readonly lineageOf?: () => SessionLineageData | undefined;
  /**
   * 链接呈现上下文（R105 ①②——2026-12-03 07 篇 L274 3c 规范先行）：档位 + 会话 cwd，
   * 本件新建的每个 doc（流式槽 / 思考体 / 定稿正文）构造期同注；缺席 = 进程级槽现值
   * （host 启动期 `detectHyperlinkCarrier` 一次解析——三路同注禁中途翻）。显式注入 =
   * 测试面（单文件内改档而不触进程级槽）。
   */
  readonly linkContext?: LinkRenderContext;
}

/**
 * 会话头卡数据（R-7 / R29/spec-1——会话装配快照构造期定格四值）：version 宿主
 * 版本、model 初始模型全形、directory 工作目录**呈现形**（$HOME 下 `~/` 相对形
 * 由装配位 homeRelativePath 现算注入——/status cwdFull 同源同形；空串 = 对应行
 * 诚实缺席）、permissionWord 权限提示值词（建卡时沙箱模式 danger 才注入——
 * 档位短词单源经装配位传入；缺席 = 无权限行）。
 */
export interface SessionHeaderData {
  readonly version: string;
  readonly model: string;
  readonly directory: string;
  readonly permissionWord?: string;
}

/**
 * 头卡块铸造（构造注入与投影前插同源——值经 SessionHeaderData 定格快照；主题
 * 取 LiveTranscript 现主题——换装后的 repaint 重铸随新主题，与 loadProjection
 * 其余块 theme: this.theme 同律）
 */
function sessionHeaderBlockOf(
  data: SessionHeaderData,
  theme: ResolvedTheme,
  lineage?: SessionLineageData,
): TranscriptBlock {
  return {
    kind: 'session-header',
    version: data.version,
    model: data.model,
    directory: data.directory,
    ...(data.permissionWord !== undefined ? { permissionWord: data.permissionWord } : {}),
    ...(lineage !== undefined ? { lineage } : {}), // 血缘行数据（R187——取值位在场才携）
    theme,
  };
}

/** 缺省键名回退表（册单源派生——直构档〔测试/回看器〕无 Keymap 时的取键面） */
const DEFAULT_KEY_TEXT: ReadonlyMap<string, string> = new Map(ACTION_CATALOG.map((def) => [def.id, def.keys[0]!]));

/** 在飞工具调用账（批 10i R4——toolCallId → 调用面，配对落卡的账本） */
interface PendingToolCall {
  readonly name: string;
  readonly brief: string;
  readonly arguments: Record<string, unknown>;
  /** 请求时戳（ms——assistant 消息 timestamp；卡状态行时长近似式的减数） */
  readonly requestedAt: number;
}

/** 在飞账帽（防御位——异常形消息序列下不无限滞留；超帽最旧让位） */
const MAX_PENDING_CALLS = 64;

/**
 * 探索组卡阈值（07 §4.1 V-3 注⑩ 探索组卡批词条）：N ≥ 2 落一张探索组卡；
 * N < 2 逐条补落 R4（探索单卡信息量低——一串路径预览瀑布正是组卡要收敛的
 * 问题，2 即聚）。exec 折叠组阈值随 2026-12-02 R43 退役（非探索 exec 不聚合）。
 */
export const EXPLORE_GROUP_THRESHOLD = 2;

/**
 * 探索族内建白名单判据（07 §4.1 V-3 注⑩ 探索组卡批词条）：read/ls/find/
 * grep 四员只读工具（宿主内建名单源——入窗判据单源；
 * effect 位不借〔DAG 硬约束——channels 物理不可达 tools 注册面〕、插件
 * 工具不进组〔ΔA⇏ΔC〕；未入册新工具退化逐卡现状形——良性降级方向）。
 */
function isExploratoryToolCallName(name: string): boolean {
  return name === 'read' || name === 'ls' || name === 'find' || name === 'grep';
}

/**
 * 探索条目参数摘要键序表（词条——主语只取 path/pattern 两键族）：read
 * `[path]` / ls `[path ?? '.']`（缺省 `.` 显式呈现——诚实形）/ find·grep
 * `[pattern, path?]`；其余可选键不进摘要（argsBrief 白名单键值短显同哲
 * 学）；非 string 坏形诚实缺席值（不进摘要——子行退化裸动词行零崩）。
 */
function exploreArgsOf(name: string, args: Record<string, unknown>): string[] {
  const out: string[] = [];
  const push = (value: unknown): void => {
    if (typeof value === 'string' && value !== '') out.push(value);
  };
  if (name === 'read') {
    push(args.path);
  } else if (name === 'ls') {
    out.push(typeof args.path === 'string' && args.path !== '' ? args.path : '.');
  } else {
    push(args.pattern);
    push(args.path);
  }
  return out;
}

/**
 * 探索条目错误首行（嵌套诊断行数据源）：error 态取卡体首个非空行
 * （cardBodyStyledOf 切行——49 轮件 B 剥后 plain，带 ESC 首行不再伪影入
 * 诊断位）；其余态/无文本 → undefined（缺席 = 无诊断行）。
 */
function errorFirstLineOf(message: Extract<AgentMessage, { role: 'toolResult' }>): string | undefined {
  for (const line of cardBodyStyledOf(textOf(message)).lines) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    // 跳过 `Exit code: N` 头行（含负退出码——信号终止 / 子进程替换形；退出码已由行尾 `(exit N)` 标注承载）
    if (/^Exit code: -?\d+$/.test(trimmed)) continue;
    return line;
  }
  return undefined;
}

/** 工具结果三态判定（R4 既有序——aborted 结构化标记 > isError > success） */
function toolResultStatus(message: Extract<AgentMessage, { role: 'toolResult' }>): ToolCardStatus {
  if (isAbortedDetails(message.details)) return 'aborted';
  return message.isError ? 'error' : 'success';
}

/**
 * exec 退出码解析（组卡命令条目消费）：bash 数据面卡体首行 `Exit code: N`
 * （null〔信号终止〕/错误族无码形 → undefined——词条退出码位缺席 = 无码形）。
 * 与 exec 单卡状态行（renderExecStatusLine）同数据面同解析式。49 轮件 B：
 * cardBodyStyledOf 切行——带色头行（`\x1b[31mExit code: 1\x1b[0m` 形）剥后
 * plain 正则可靠命中（修前 ESC 夹带不中 → 误判无码形）。
 */
function parseExecExitCode(message: Extract<AgentMessage, { role: 'toolResult' }>): number | undefined {
  const first = cardBodyStyledOf(textOf(message)).lines[0] ?? '';
  const m = /^Exit code: (-?\d+)$/.exec(first);
  return m !== null ? Number(m[1]) : undefined;
}

/** 组窗条目（窗收口求值的数据源——调用面 + 结果消息全存，收口现铸卡；exec/探索两族共形） */
interface GroupWindowEntry {
  readonly call: PendingToolCall;
  readonly message: Extract<AgentMessage, { role: 'toolResult' }>;
}

/**
 * 机器注入 source 族（TUI 视觉重设计批 V-1 笔2——07 §4.1 V-0 注① source
 * 过滤位）：subagent 结算/审批挂起注入的 user 块用户面零呈现（终态呈现归
 * JobPanel 收口行）；真用户消息（source 缺省/user/channel:/schedule 等用户
 * 通道族）渲染律不变。durable 注入维持（模型面知情不动——呈现层过滤）。
 * B2 批 2 扩 'compaction'（07 B2 定形注——V-0 注① 集扩位）：压缩摘要载体
 * user 块零呈现（替换为 compaction 分隔块——见 compactionSeparatorBlockOf；
 * ZCode inputVisibility=model-only 同构：durable 注入与模型面不动）。
 */
const MACHINE_INJECTED_USER_SOURCES: ReadonlySet<string> = new Set([
  'subagent-settled',
  'subagent-approval-pending',
  'compaction',
  'length-continuation',
]);

/** user 消息呈现判据（直播/投影两路单源——机器注入族滤除） */
function rendersAsUserBlock(message: AgentMessage): boolean {
  if (!isStandardMessage(message)) return false;
  return message.role === 'user' && !MACHINE_INJECTED_USER_SOURCES.has(message.source ?? 'user');
}

/**
 * 纯文本块直拼（回溯锚原文形——挖掘 36 轮件 8 回溯 fork 批）：图块跳过不产
 * 「[图片]」占位（回填面诚实缺席不造假——joinTextBlocks 的呈现形含占位行，
 * 与本形分立）；文本块相邻零分隔直拼（与 joinTextBlocks 文本路径同律）。
 */
function plainTextOf(message: AgentMessage): string {
  if (!isStandardMessage(message)) return '';
  if (typeof message.content === 'string') return message.content; // user 纯文本形
  let out = '';
  for (const block of message.content) {
    if (block.type === 'text' && typeof block.text === 'string') out += block.text;
  }
  return out;
}

/**
 * 回看器回溯编辑锚单源（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）：
 * 判据 = rendersAsUserBlock 同集 + 投影 seq 在场（user/message 事件 seq——
 * 「第 n 条可见用户消息」按呈现投影解析非原始事件序，codex
 * backtrack_fork_before_turn_id 同构）。无 seq 的 user 消息不入锚——锚数与
 * user 块数由调用方 1:1 对账，不齐即降级禁用回溯面（防御位在回看器构造期）。
 */
export function forkEditAnchorsOf(messages: readonly (AgentMessage & { readonly seq?: number })[]): UiForkEditAnchor[] {
  const anchors: UiForkEditAnchor[] = [];
  for (const message of messages) {
    if (!rendersAsUserBlock(message)) continue;
    if (typeof message.seq !== 'number') continue;
    anchors.push({ seq: message.seq, text: plainTextOf(message) });
  }
  return anchors;
}

/**
 * 按用户轮次边界切史窗（挖掘 52 轮件 A——回看器分页加载的切窗单源）：
 * 一轮次 = user 消息 + 后续 assistant/tool 族直到下一 user 消息（rendersAsUserBlock
 * 判据单源——与块渲染/fork 锚同集）。纯函数同步零 I/O——回看快照档下续页 =
 * 同一投影数组复切（新事件不进副屏语义维持，通道核零动）。
 *
 * 算法：beforeSeq 域（seq < beforeSeq 升序子集——Infinity = 全量尾窗）→ 尾端
 * 起 cap 条 → 窗首非 user 消息向前推移到最近轮次边界（轮次完整性优先于页帽
 * ——可超帽；推到 0 = 域内到头即全集最早）。五族随窗同 seq 域切片
 * [最早页 0 / 其余页窗首消息 seq, beforeSeq)——窗内归位锚完整、窗前事件不
 * 漏入（loadProjection flush 语义正交）；最早页下界取 0（挖掘 53 轮件 C
 * ——先于首消息的族块首窗全量呈现，五族统一〔35 池件 9 reviews 增族随律〕
 * ）。空域 = 空窗 + nextBeforeSeq=null。
 */
export function sliceHistoryWindow(
  messages: readonly (AgentMessage & { readonly seq: number })[],
  beforeSeq: number,
  deps: {
    /** 页消息条数帽（HISTORY_PAGE_MESSAGES——参数化供测试注小值） */
    readonly cap: number;
    /** 五族全序列（升序——切片随窗；缺席 = 页上恒缺席） */
    readonly decisions?: readonly ApprovalDecisionLineInput[];
    readonly todoSnapshots?: readonly TodoSnapshotLineInput[];
    readonly modelChanges?: readonly ModelChangeLineInput[];
    readonly notices?: readonly NoticeLineInput[];
    readonly reviews?: readonly ReviewLineInput[];
  },
): HistoryPageData {
  // beforeSeq 域（Infinity 尾窗免过滤直取全量）
  const domain =
    beforeSeq === Number.POSITIVE_INFINITY ? messages : messages.filter((message) => message.seq < beforeSeq);
  if (domain.length === 0) {
    return {
      messages: [],
      nextBeforeSeq: null,
      ...(deps.decisions !== undefined ? { decisions: [] } : {}),
      ...(deps.todoSnapshots !== undefined ? { todoSnapshots: [] } : {}),
      ...(deps.modelChanges !== undefined ? { modelChanges: [] } : {}),
      ...(deps.notices !== undefined ? { notices: [] } : {}),
      ...(deps.reviews !== undefined ? { reviews: [] } : {}),
    };
  }
  let start = Math.max(0, domain.length - deps.cap);
  // 轮次边界前移：窗首非 user 消息（assistant 族续尾）向前找最近 user 边界
  while (start > 0 && !rendersAsUserBlock(domain[start]!)) start -= 1;
  const window = domain.slice(start);
  const firstSeq = window[0]!.seq;
  // 五族同域切片（上界 beforeSeq：域内事件全 < beforeSeq）；最早页（start===0）
  // 下界放宽取 0——seq 早于首条消息的族块旧语义不属任何页（空会话先落块后
  // 聊天形：主屏有块回看器任何页无块，与 durable 块件义矛盾），首窗全量呈现
  //（五族统一——model-change 先于首问潜伏边同修）；其余页下界窗首 seq 含端
  // 不动（族块零跨页重复）
  const lower = start === 0 ? 0 : firstSeq;
  const inWindow = (seq: number): boolean => seq >= lower && seq < beforeSeq;
  return {
    messages: window,
    nextBeforeSeq: start === 0 ? null : firstSeq,
    ...(deps.decisions !== undefined ? { decisions: deps.decisions.filter((d) => inWindow(d.seq)) } : {}),
    ...(deps.todoSnapshots !== undefined ? { todoSnapshots: deps.todoSnapshots.filter((d) => inWindow(d.seq)) } : {}),
    ...(deps.modelChanges !== undefined ? { modelChanges: deps.modelChanges.filter((d) => inWindow(d.seq)) } : {}),
    ...(deps.notices !== undefined ? { notices: deps.notices.filter((d) => inWindow(d.seq)) } : {}),
    ...(deps.reviews !== undefined ? { reviews: deps.reviews.filter((d) => inWindow(d.seq)) } : {}),
  };
}

/**
 * 压缩摘要载体 → 分隔块（B2 批 2 呈现层单源——重建路消费位）：判据 = 标准 user
 * 消息 ∧ source='compaction'（摘要载体专用源——fiveStep 落账形）∧ **生效位**
 * `compactionSurfaceApplied === true`（批 D·⑤——07 篇 §4.1 分隔行词条行尾 2026-12-05
 * 批注「分隔行只为生效摘要载体呈现」：载体被一条 compaction/surface 引用 = 遮蔽已生效；
 * 位由宿主投影拉取腿随带——判据输入 = session 公开面 effectiveSummarySeqsOf 的事件
 * 派生集，本件零事件知识）。孤儿摘要载体（位缺席 / false）返回 null——不出分隔行、
 * 仍按 source 过滤位零直呈（对应的压缩并未发生、原文零遮蔽——呈现「已压缩」系面向
 * 用户的词面失实）；存量孤摘要不迁移、自然不出。N 解析自 CCR 标记段末行
 * （contracts/ccr-marker 单源解析——呈现层零复刻格式串），CCR 批前历史载体无标记段
 * → count 缺席（渲染降级形）。非载体返回 null（真用户/其余机器注入族各归其位）。
 */
function compactionSeparatorBlockOf(message: AgentMessage & CompactionSurfaceMarker): TranscriptBlock | null {
  if (!isStandardMessage(message)) return null;
  if (message.role !== 'user' || message.source !== 'compaction') return null;
  if (message.compactionSurfaceApplied !== true) return null; // 孤儿摘要载体——不出分隔行
  const entry = lastCcrEntryOf(textOf(message));
  return { kind: 'compaction', ...(entry !== null ? { count: entry.messages } : {}) };
}

/**
 * 直播路行集（单聚焦会话一账——非聚焦会话不建账，摘要行直返）。
 * 纯状态件：无 IO、无时钟——applyEvent 同步归约，呈现编舞归 MainScreen。
 */
export class LiveTranscript {
  /** 块帽（构造定着——主屏 500 / 回看器全量 Infinity） */
  private readonly blockCap: number;
  /** 链接呈现上下文显式覆盖位（R105——null = 读进程级槽：每次构造 doc 现读 cwd 闭包） */
  private readonly explicitLinkContext: LinkRenderContext | null;
  /** markdown 主题（流式/定稿 doc 的构造注入源） */
  private theme: ResolvedTheme;
  /** 动作键名取用面（标签提示单源——装配位注入 Keymap.keyText） */
  private readonly keyText: (actionId: string) => string;
  /** 注入钟（注④思考时长本地钟——测试可控注入） */
  private readonly now: () => number;
  /** 槽代次计数器（每条 assistant message_start 递增） */
  private epochCounter = 0;
  private blocks: TranscriptBlock[] = [];
  /** 流式槽在场位（true = 末块是 streaming——message_start/message_end 配对守卫） */
  private slotOpen = false;
  /** 在飞工具调用账（assistant toolCall 入账 → toolResult 配对出账落卡） */
  private pendingCalls = new Map<string, PendingToolCall>();
  /**
   * 组窗（07 §4.1 V-3 注⑩ 符号册 exec 折叠组词条 + 探索组卡批词条——单窗
   * 泛化）：窗内已完成配对的 exec/探索条目暂存账（同窗同族）——toolResult
   * 到达不即时落卡（R4 到达即落在两族翻档），异族到达先收口（窗边界泛化）
   * 、窗收口（agent_end/真用户边界；投影路 user 段切分）统一求值落卡。
   * 直播/投影两路共用本账（loadProjection 起步清窗）。
   */
  private groupWindow: GroupWindowEntry[] = [];
  /** 历史裁块累计（单调递增——trimmedBlockCount 观测面的真身） */
  private trimmedCount = 0;
  /**
   * 权威重建请求位（R107——后到引用定义的定稿收口）：message_end 摘槽时置位
   * （流式期字面呈现的引用在终态定义表命中），装配层经 consumeAuthoritativeRepaintRequest
   * 读后即清——纯状态件无 IO，重画归 TuiBackend 既有 authoritativeRepaint 路。
   */
  private repaintRequested = false;
  /**
   * 最近一次归约事件是否令槽思考行 settled 翻真（false → true——流式节拍律批①轨道 A
   * 折叠标签「结算前先冲出」的判据输入；见 slotSettleFlipped 观测面头注）。每条聚焦归约
   * 事件起步清、翻真帧置位；投影重建（loadProjection）同清。
   */
  private settleFlipped = false;
  /** 思考块会话级展开态（批 10i——缺省折叠省 scrollback） */
  private thinkingExpanded = false;
  /**
   * 工具卡会话级展开翻转位（R113 / R122——07 §4.1 L196 & L211）：语义 = 相对各
   * 卡种缺省展开态翻转（`defaultCardExpanded(block) !== flipped`）：exec 单卡／
   * 通用卡／补丁失败卡／todo 快照缺省折叠、diff 成功卡缺省展开、探索组卡缺省
   * 子行全出。false = 各卡种缺省态。
   */
  private toolCardsExpanded = false;
  /** 头卡定格快照（R-7——null = 无头卡旧形：viewer 复用/确定性测试基线） */
  private readonly headerData: SessionHeaderData | null;
  /** 头卡血缘行取值位（R187——聚焦会话现读；缺席 = 无血缘行） */
  private readonly lineageOf?: () => SessionLineageData | undefined;

  constructor(options: LiveTranscriptOptions = {}) {
    this.blockCap = options.blockCap ?? TRANSCRIPT_BLOCK_CAP;
    this.theme = options.theme ?? DEFAULT_THEME;
    this.keyText = options.keyText ?? ((actionId) => DEFAULT_KEY_TEXT.get(actionId) ?? '');
    this.now = options.now ?? (() => Date.now());
    this.headerData = options.header ?? null;
    this.lineageOf = options.lineageOf;
    this.explicitLinkContext = options.linkContext ?? null;
    // 头卡即构造注入 durable 首块（值一次定格——后续 repaint 投影同源前插；携构造期主题）
    this.blocks = this.headerData === null ? [] : [this.mintHeaderBlock()];
  }

  /** 头卡块铸造（四值定格 + 血缘行现读——R187：每次重铸取聚焦会话当下血缘） */
  private mintHeaderBlock(): TranscriptBlock {
    if (this.headerData === null) throw new Error('头卡缺席——mintHeaderBlock 只在头卡在场时调用');
    return sessionHeaderBlockOf(this.headerData, this.theme, this.lineageOf?.());
  }

  /**
   * 本件 doc 的链接呈现上下文（R105 三路同注的单点）：显式覆盖 ?? 进程级槽现值
   * （档位 = 进程级常量；cwd = 聚焦会话工作区根闭包现读——doc 构造期定格）。
   */
  private docLinkContext(): LinkRenderContext {
    return this.explicitLinkContext ?? processLinkContext();
  }

  /** 主题换装（probe 应答/显式档切换——后续新建 doc 生效，已建 doc 不回改） */
  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
  }

  /**
   * 流式降档（字节帽超标应急——当前槽弃 doc 走纯文本直推，冻结账随换帧
   * 自然作废；下条 message_start 重建 doc 复位重试——降档是应急不是裁决）。
   * 思考前缀行不受降档（标签单行成本恒定）。
   */
  setStreamingPlain(): void {
    const slot = this.blocks[this.blocks.length - 1];
    if (slot !== undefined && slot.kind === 'streaming') {
      this.blocks[this.blocks.length - 1] = { ...slot, doc: null };
    }
  }

  /* ---------------- 轨道 A 折叠思考标签采样位（流式节拍律批①——07 篇 L220 ①；义务 #1 / #2） ---------------- */

  /**
   * 标签预览候选（轨道 A 采样输入——编排层在 assistant message_update 取样）：当前流式槽
   * 在给定列宽、当前档位前缀（流式 `思考中` / 定稿携时长）下的显示预览文——与渲染同预算
   * 同算法（首行占满预算后等值——零变更短路的前提）。无槽 / 槽无思考返 undefined；
   * 预览缺席形（起手帧 / 极窄）返 ''。
   */
  slotThinkingPreviewCandidate(columns: number): string | undefined {
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming' || slot.thinking === '') return undefined;
    return thinkingPreviewFor(slotThinkingView(slot, columns), columns);
  }

  /**
   * 采样位当前读数（编排层判断起手缺席形 `''` 转首条非空预览语义边界用）：
   * 仅末槽在场且已按同列宽采样时返回其文本（`''` = 起手缺席形）；未采样或列宽失配返 null。
   */
  slotThinkingPreviewText(columns: number): string | null {
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming') return null;
    const current = slot.thinkingPreview ?? null;
    return current !== null && current.columns === columns ? current.text : null;
  }

  /**
   * 采样位写回（编排层驻留窗领沿 / 冲出时调用）：只换末槽块对象（他块身份不动——present op
   * 快照不受扰）。返回是否变更——等值（同文同列宽）或无槽返 false（调用侧据此零推帧）。
   */
  setSlotThinkingPreview(text: string, columns: number): boolean {
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming') return false;
    const current = slot.thinkingPreview ?? null;
    if (current !== null && current.text === text && current.columns === columns) return false;
    this.blocks[this.blocks.length - 1] = { ...slot, thinkingPreview: { text, columns } };
    return true;
  }

  /**
   * 采样位清位（几何权威重建路——resize 后预览须按新宽自原文现算；采样位复位后下一 delta
   * 重新领沿）：回到「未采样、渲染现算」。返回是否变更（无槽 / 本就未采样返 false）。
   */
  clearSlotThinkingPreview(): boolean {
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming' || slot.thinkingPreview == null) return false;
    const { thinkingPreview: _dropped, ...rest } = slot;
    this.blocks[this.blocks.length - 1] = rest;
    return true;
  }

  /**
   * 最近一次归约的 assistant message_update 是否令槽思考行 settled 翻真（false → true——
   * 轨道 A 折叠标签须在允许冻结 / 定稿前先冲出最新值，防 < 驻留窗的短思考把窗内陈旧
   * 标签永久冻进 inline scrollback；义务 #2）。每条归约事件后重估（非翻真帧恒 false）。
   */
  get slotSettleFlipped(): boolean {
    return this.settleFlipped;
  }

  /** 思考块会话级展开态只读观测（07 篇 L220 ② 有效思考展开态布尔并集真源之一） */
  get isThinkingExpanded(): boolean {
    return this.thinkingExpanded;
  }

  /** 思考块会话级开关（批 10i ctrl+t → Wave 8 R154 起缺省 leader 和弦 ctrl+x t——翻转 + 已落账块改写，呈现侧 repaint 收口） */
  toggleThinking(): void {
    this.thinkingExpanded = !this.thinkingExpanded;
    this.rewriteExpandedFlags();
  }

  /** 工具卡会话级开关（批 10i ctrl+o → Wave 8 R154 起缺省 leader 和弦 ctrl+x o——R113 起语义翻为相对各卡种缺省翻转）——同律 */
  toggleToolCards(): void {
    this.toolCardsExpanded = !this.toolCardsExpanded;
    this.rewriteExpandedFlags();
  }

  /**
   * 会话级展开位求值单源（R113 / R122）：块缺省展开态 XOR 翻转位——tool-card 按
   * `defaultCardExpanded`（探索组／diff 成功卡缺省展开，余缺省折叠），todo-snapshot
   * 缺省折叠。
   */
  private expandedFor(block: TranscriptBlock): boolean {
    if (block.kind === 'tool-card') {
      return (
        defaultCardExpanded({
          diff: block.diff,
          status: block.status,
          ...(block.group !== undefined ? { group: block.group } : {}),
        }) !== this.toolCardsExpanded
      );
    }
    return false !== this.toolCardsExpanded; // todo-snapshot：缺省折叠
  }

  /** 展开态改写（思考块/工具卡/todo 快照/在飞槽——渲染纯函数化，态改数据随 repaint 重渲） */
  private rewriteExpandedFlags(): void {
    this.blocks = this.blocks.map((block) => {
      if (block.kind === 'thinking') return { ...block, expanded: this.thinkingExpanded };
      if (block.kind === 'tool-card' || block.kind === 'todo-snapshot') {
        return { ...block, expanded: this.expandedFor(block) };
      }
      if (block.kind === 'streaming') {
        // D3 收口位：折叠期 thinkingDoc 停在旧快照（message_update 跳过更新）
        // ——翻转进展开档时重建承接最新思考（展开渲染读体 doc，陈旧即失真；
        // 重建一次性成本 = 单次解析，toggle 罕见路径可忍）。折叠向翻转不重建
        // （体 doc 不再被读，留旧账无害）
        if (!this.thinkingExpanded) return { ...block, thinkingExpanded: false };
        const freshThinkingDoc = new StreamingMarkdown(block.theme, 0, this.docLinkContext()); // thinking 展开体行自起列 0（无前缀）；R105 同注
        freshThinkingDoc.update(block.thinking);
        return { ...block, thinkingExpanded: true, thinkingDoc: freshThinkingDoc };
      }
      return block;
    });
  }

  /** 行集快照（只读——呈现侧消费） */
  get snapshot(): readonly TranscriptBlock[] {
    return this.blocks;
  }

  /** 块计数（帽额度观测面） */
  get blockCount(): number {
    return this.blocks.length;
  }

  /**
   * 历史裁块累计（批 10k 遗漏修——呈现对账输入）：帽饱和 slice 卸前缀的
   * 累计块数，单调递增不回退（再投影重建重裁同段照加——绝对位不重影）。
   * MainScreen 增量对账以「绝对块位」计（blocksOffset + 块下标），相对块数
   * 在 trim 后会误判零新增漏写新块。
   */
  get trimmedBlockCount(): number {
    return this.trimmedCount;
  }

  /**
   * 权威重建请求读清（R107——装配层消费位：TuiBackend.onEnvelope 在 applyEvent 后
   * 读一次，true 即走既有 authoritativeRepaint）：读后即清——挂起态（副屏 / 外编 /
   * 挂壳）读清后不重画，复起全帧重画自然吸收（与 onRepaint / handleResize 两路
   * suspendedMain 闸同律——停屏期零写出）。
   */
  consumeAuthoritativeRepaintRequest(): boolean {
    const requested = this.repaintRequested;
    this.repaintRequested = false;
    return requested;
  }

  /**
   * 直播路归约：活体信封 → 聚焦会话行集更新（非聚焦零呈现——07 §4.1 V-0
   * 注①聚合律：过程事件零入对话流，非聚焦呈现归 JobPanel 固定区与收口行；
   * 旧「非聚焦摘要行」瀑布通道退役）。非聚焦会话的 durable 事件全忽略
   * （行集是聚焦会话的账——投影重建走 loadProjection）。
   */
  applyEvent(env: SessionEnvelope, focused: boolean): void {
    if (!focused) return;
    this.applyFocused(env.event);
  }

  /**
   * 直播腿审批决策行追加（挖掘 31 轮 [1]——approval/settled 总线消费位）：
   * **块账在册**（计入 dialogueBlockCount、占 blockCap 帽）非瞬时行路
   * （appendTransientLine/appendJobSettledLine 那一路）——repaint 自投影
   * 重建自愈（fold 按 seq 归位同构）；调用位过滤已由消费侧谓词完成
   * （isUserApprovalDecision——本面不重复滤）。
   */
  appendApprovalDecision(entry: {
    decision: 'approve' | 'always' | 'reject';
    summary: string;
    theme: ResolvedTheme;
    /** 会话级范围（always 的会话级形——词面「✓ 本会话不再询问此命令」；落表级 always 缺席） */
    scope?: 'session';
  }): void {
    this.blocks.push({
      kind: 'approval-decision',
      decision: entry.decision,
      summary: entry.summary,
      theme: entry.theme,
      ...(entry.scope !== undefined ? { scope: entry.scope } : {}),
    });
    this.trimToCap();
  }

  /**
   * 直播腿问答落史行追加（挖掘 36 轮 [2]——ask/settled 总线消费位）：
   * **live-only 旁支**——无 seq 归位锚、不进 durable 投影源，onRepaint 投影
   * 重建后本块诚实消失（scrollback 是呈现缓存非事实源——规范词条明律，勿
   * 补 durable 化）。块账在册（计入 dialogueBlockCount、占 blockCap 帽）非
   * 瞬时行路；消毒+一行化归渲染位单源（askDecisionLine）。调用位过滤已由
   * tui-entry 订阅腿完成（聚焦限定）。
   */
  appendAskDecision(entry: AskDecisionLineInput): void {
    this.blocks.push({
      kind: 'ask-decision',
      outcome: entry.outcome,
      question: entry.question,
      ...(entry.answer !== undefined ? { answer: entry.answer } : {}),
      ...(entry.note !== undefined ? { note: entry.note } : {}),
      theme: this.theme,
    });
    this.trimToCap();
  }

  /**
   * 直播腿回合收尾块追加（挖掘 43 轮件 A——agent_end completed 腿消费位经
   * backend 包装法 appendTurnRecapLine）：**live-only 旁支**——无 seq 归位
   * 锚、不进 durable 投影源（agent_end 信号非投影源成员），onRepaint 投影
   * 重建后本块诚实消失（scrollback 是呈现缓存非事实源——同 ask-decision
   * 律，勿补 durable 化）。块账在册（计入 dialogueBlockCount、占 blockCap
   * 帽）非瞬时行路；缩进折行与 dim 归渲染位单源（turnRecapLines——resize 后
   * 按新宽重算）。双零整行缺席判据（纯对话轮）留调用侧。
   */
  appendTurnRecap(entry: { label: string }): void {
    this.blocks.push({
      kind: 'turn-recap',
      label: entry.label,
    });
    this.trimToCap();
  }

  /**
   * 直播腿 todo 快照块追加（挖掘 35 轮 B8——tool_execution_end 锚消费位）：
   * **签名 diff 闸单源在此**（与 loadProjection flush 的 offer 形同一闸——
   * 直播/回放两路同一块集）：与块账最后 todo-snapshot 块比较——seq 已录位
   * （≤ 最后已落块 seq）幂等零重落、签名同跳过（增删改状态翻转才落）、首条
   * 必落。无额外闸状态（块账即状态——repaint 投影重建后闸随块账自愈；cap
   * 驱逐全体 todo 块时退化首块语义可接受——词条已注记）。调用侧全序列迭代
   * 幂等（批内多次 todo 调用中间态不丢）。
   */
  appendTodoSnapshot(entry: { seq: number; items: readonly TodoItem[] }): void {
    const last = this.lastTodoSnapshotBlock(this.blocks);
    if (last !== undefined) {
      if (entry.seq <= last.seq) return; // 已录位（含幂等重放）
      if (todoSignature(last.items) === todoSignature(entry.items)) return; // 同签跳过
    }
    this.blocks.push({
      kind: 'todo-snapshot',
      seq: entry.seq,
      items: entry.items,
      expanded: this.toolCardsExpanded, // R122：缺省折叠，会话级翻转位纳管
      theme: this.theme,
    });
    this.trimToCap();
  }

  /**
   * 直播腿模型切线块追加（挖掘 52 轮件 B——选择器/循环柄单源闭包消费位）：
   * **槽感知归位两形**——mid-run（slotOpen 期）切线 splice 到 streaming 槽
   * 之前一位（槽恒居尾：message_update 尾块判〔末块须 streaming〕不被切线
   * 块遮断、message_end pop 摘的仍是槽非切线块——naive push 尾会产「增量
   * 静默丢弃〔画面冻结〕+ pop 弹错块〔孤儿槽滞留〕」两伪影，修前红在档）；
   * 槽关闭期 push 尾（常序形）。**块账在册**（计入 dialogueBlockCount、占
   * blockCap 帽）非瞬时行路——repaint 投影重建自愈（loadProjection 按 seq
   * 归位同构——切线 durable 位在消息事件流中天然先于后续消息）。调用位
   * 过滤（聚焦限定）归 tui-entry 闭包位。
   */
  appendModelChange(entry: { seq: number; model: string }): void {
    const block: TranscriptBlock = {
      kind: 'model-change',
      seq: entry.seq,
      model: entry.model,
      theme: this.theme,
    };
    // 尾块判与 message_update 同源双判（slotOpen 不变式由开槽/摘槽位维护）
    if (this.slotOpen && this.blocks[this.blocks.length - 1]?.kind === 'streaming') {
      this.blocks.splice(this.blocks.length - 1, 0, block); // 槽之前一位——槽恒居尾
    } else {
      this.blocks.push(block); // 槽关闭期常序尾落
    }
    this.trimToCap();
  }

  /**
   * 直播腿宿主通知块追加（挖掘 53 轮件 C——tui-entry 升级腿闭包消费位）：
   * 槽感知归位两形 appendModelChange 同形（splice-before-slot / 常序尾落）。
   * **块账在册**（占 blockCap 帽）非瞬时行路——repaint 投影重建自愈
   * （loadProjection 按 seq 归位同构）。调用位过滤（聚焦限定）归 tui-entry
   * 闭包位。
   */
  appendNotice(entry: NoticeLineInput): void {
    const block: TranscriptBlock = {
      kind: 'notice',
      seq: entry.seq,
      level: entry.level,
      text: entry.text,
      ...(entry.lineage !== undefined ? { lineage: entry.lineage } : {}), // 血缘结构位（R187）
      theme: this.theme,
    };
    // 尾块判与 message_update 同源双判（slotOpen 不变式由开槽/摘槽位维护）
    if (this.slotOpen && this.blocks[this.blocks.length - 1]?.kind === 'streaming') {
      this.blocks.splice(this.blocks.length - 1, 0, block); // 槽之前一位——槽恒居尾
    } else {
      this.blocks.push(block); // 槽关闭期常序尾落
    }
    this.trimToCap();
  }

  /**
   * 直播腿评审卡追加（35 池件 9——渠道/插件侧经装配位闭包消费）：槽感知
   * 归位两形 appendNotice 同形（splice-before-slot / 常序尾落）。**块账
   * 在册**（占 blockCap 帽）非瞬时行路——repaint 投影重建自愈
   * （loadProjection 按 seq 归位同构）。调用位过滤（聚焦限定）归装配闭包位。
   */
  appendReview(entry: ReviewLineInput): void {
    const block: TranscriptBlock = {
      kind: 'review',
      seq: entry.seq,
      findings: entry.findings.map((finding) => ({ ...finding })),
      theme: this.theme,
    };
    // 尾块判与 message_update 同源双判（slotOpen 不变式由开槽/摘槽位维护）
    if (this.slotOpen && this.blocks[this.blocks.length - 1]?.kind === 'streaming') {
      this.blocks.splice(this.blocks.length - 1, 0, block); // 槽之前一位——槽恒居尾
    } else {
      this.blocks.push(block); // 槽关闭期常序尾落
    }
    this.trimToCap();
  }

  /**
   * 直播腿压缩分隔块追加（批 D·⑤——07 篇 §4.1 分隔行词条行尾 2026-12-05 批注 +
   * 主控补充注 ①）：直播路的形 = `compaction/surface` 镜像事件到达时落分隔块（摘要
   * 载体无 message_end 信封——载体消息事件不到达本件；遮蔽指令到达即遮蔽已生效）。
   * N 供数取同事件的 `occludedMessages`（fiveStep 步 4 载荷——与载体 CCR 解析同笔
   * 同值）；载荷无该位 = 无数字形（count 缺席）。槽感知归位两形 appendModelChange
   * 同形（splice-before-slot / 常序尾落——槽恒居尾不变式）。**块账在册**（占 blockCap
   * 帽）——repaint 投影重建自愈（重建路按生效位同判据落块——两路同一块集）。调用位
   * 过滤（聚焦限定）与事件消费归宿主镜像桥 + backend 包装位（present 链 / 渲染请求
   * 三步——编排层，批 D-② 接线；本件只承载块账）。
   */
  appendCompactionSeparator(entry: { count?: number }): void {
    const block: TranscriptBlock = {
      kind: 'compaction',
      ...(typeof entry.count === 'number' ? { count: entry.count } : {}),
    };
    // 尾块判与 message_update 同源双判（slotOpen 不变式由开槽/摘槽位维护）
    if (this.slotOpen && this.blocks[this.blocks.length - 1]?.kind === 'streaming') {
      this.blocks.splice(this.blocks.length - 1, 0, block); // 槽之前一位——槽恒居尾
    } else {
      this.blocks.push(block); // 槽关闭期常序尾落
    }
    this.trimToCap();
  }

  /** 块账最后 todo-snapshot 块（闸比较态真源——倒扫首中） */
  private lastTodoSnapshotBlock(
    blocks: readonly TranscriptBlock[],
  ): Extract<TranscriptBlock, { kind: 'todo-snapshot' }> | undefined {
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const block = blocks[i]!;
      if (block.kind === 'todo-snapshot') return block;
    }
    return undefined;
  }

  /**
   * 投影重建（repaint 路——清账按投影重拉帽内段；直播/repaint 行集同构）。
   * decisions（挖掘 31 轮 [1]——审批决策行重建腿）：按 seq 归位——逐消息
   * 前 flush 队首 seq < 该消息 seq 的决策块（与直播路 emit 时点追加同构：
   * 组窗卡延迟落位两路同形——决策块先入、窗卡后收口不误序）；循环尾
   * flush 先于组窗收口（直播路 agent_end 收口前的 emit 序对齐）。消息全
   * 零 seq（模型 timeline 种子形——projectionOf 路无锚）= 尾 flush 降级
   * （诚实不丢，锚定形两路同构不涉）。
   * todoSnapshots（挖掘 35 轮 B8——todo 快照块重建腿）：逐消息后 flush
   * seq < 下一消息 seq 的快照（「M_i 消息后 flush seq<seq(M_{i+1})」≡
   * 「M_{i+1} 消息前 flush seq<seq(M_{i+1})」——与 decisions 同实现形、
   * 分立队列；todo/write durable 位在 assistant/message 与 tool/result
   * 之间，落位 = 配对工具卡之前，与直播路实序〔tool_execution_end 先于
   * toolResult message_end〕同构）；flush 逐条过签名闸（offer 形与
   * appendTodoSnapshot 同闸——两路同一块集）；扫尾全 flush + 消息零 seq
   * 降级尾 flush（decisions 同律诚实不丢）。
   * modelChanges（挖掘 52 轮件 B——模型切线块重建腿）：逐消息前 flush
   * 队首 seq < 该消息 seq 的切线块（decisions 同实现形、分立队列）；
   * 扫尾全 flush + 消息零 seq 降级尾 flush 同律。
   * notices（挖掘 53 轮件 C——宿主通知块重建腿）：逐消息前 flush 队首
   * seq < 该消息 seq 的通知块（decisions 同实现形、分立队列、无闸直落）；
   * 同一消息边界五队列固定序 decisions → modelChanges → todoSnapshots →
   * notices → reviews（07 §4.1 定序——跨族同 seq 邻接是罕见形，固定序近似与
   * decisions/todo 既有注记同类）；扫尾全 flush + 消息零 seq 降级尾 flush
   * 同律。
   * reviews（35 池件 9——评审卡重建腿）：逐消息前 flush 队首 seq < 该消息
   * seq 的评审卡（decisions 同实现形、分立队列、无闸直落、固定序末位）；
   * 扫尾全 flush + 消息零 seq 降级尾 flush 同律。
   *
   * 压缩分隔块（批 D·⑤）：投影内 source='compaction' 载体逐条查**生效位**
   * `compactionSurfaceApplied`（宿主投影拉取腿随带——判据单源 session
   * effectiveSummarySeqsOf）：生效出分隔行、孤儿不出（compactionSeparatorBlockOf）。
   * messages 入参形随之带可选位（加法扩展——无位投影 = 全孤儿语义，旧装配零分隔行）。
   */
  loadProjection(
    messages: readonly (AgentMessage & { readonly seq?: number } & CompactionSurfaceMarker)[],
    decisions?: readonly ApprovalDecisionLineInput[],
    todoSnapshots?: readonly TodoSnapshotLineInput[],
    modelChanges?: readonly ModelChangeLineInput[],
    notices?: readonly NoticeLineInput[],
    reviews?: readonly ReviewLineInput[],
  ): void {
    const rebuilt: TranscriptBlock[] = [];
    this.settleFlipped = false; // 投影重建——翻真帧账随清（无在飞槽）
    this.pendingCalls.clear(); // 配对账随投影重建（走查中 assistant 入账、toolResult 出账）
    this.groupWindow = []; // 组窗随投影重建（走查中暂存、段切分/走查毕收口）
    // 决策归位队列（升序——durable seq 单调，排序是导入/合成乱序形的防御位）
    const decisionQueue = [...(decisions ?? [])].sort((a, b) => a.seq - b.seq);
    const flushDecisionsBefore = (limit: number): void => {
      while (decisionQueue.length > 0 && decisionQueue[0]!.seq < limit) {
        const entry = decisionQueue.shift()!;
        rebuilt.push({
          kind: 'approval-decision',
          decision: entry.decision,
          summary: entry.summary,
          theme: this.theme,
          ...(entry.scope !== undefined ? { scope: entry.scope } : {}),
        });
      }
    };
    // 快照归位队列（升序同律）+ 落块闸（appendTodoSnapshot 同闸单源——
    // 块账比较态在 rebuilt 尾扫，两路同一结果）
    const todoQueue = [...(todoSnapshots ?? [])].sort((a, b) => a.seq - b.seq);
    const offerTodoSnapshot = (entry: TodoSnapshotLineInput): void => {
      const last = this.lastTodoSnapshotBlock(rebuilt);
      if (last !== undefined) {
        if (entry.seq <= last.seq) return; // 已录位（防御——升序队列实践不达）
        if (todoSignature(last.items) === todoSignature(entry.items)) return; // 同签跳过
      }
      rebuilt.push({
        kind: 'todo-snapshot',
        seq: entry.seq,
        items: entry.items,
        expanded: this.toolCardsExpanded, // R122：重建后折叠态随会话态
        theme: this.theme,
      });
    };
    const flushTodoSnapshotsBefore = (limit: number): void => {
      while (todoQueue.length > 0 && todoQueue[0]!.seq < limit) {
        offerTodoSnapshot(todoQueue.shift()!);
      }
    };
    // 切线归位队列（升序同律——decisions 同实现形、无闸直落）
    const modelQueue = [...(modelChanges ?? [])].sort((a, b) => a.seq - b.seq);
    const flushModelChangesBefore = (limit: number): void => {
      while (modelQueue.length > 0 && modelQueue[0]!.seq < limit) {
        const entry = modelQueue.shift()!;
        rebuilt.push({ kind: 'model-change', seq: entry.seq, model: entry.model, theme: this.theme });
      }
    };
    // 通知归位队列（升序同律——decisions 同实现形、无闸直落；固定序末位）
    const noticeQueue = [...(notices ?? [])].sort((a, b) => a.seq - b.seq);
    const flushNoticesBefore = (limit: number): void => {
      while (noticeQueue.length > 0 && noticeQueue[0]!.seq < limit) {
        const entry = noticeQueue.shift()!;
        rebuilt.push({
          kind: 'notice',
          seq: entry.seq,
          level: entry.level,
          text: entry.text,
          ...(entry.lineage !== undefined ? { lineage: entry.lineage } : {}), // 血缘结构位（R187）
          theme: this.theme,
        });
      }
    };
    // 评审归位队列（升序同律——35 池件 9；decisions 同实现形、无闸直落、
    // 固定序末位；条目防御归 collect 面——重建路收净化子集）
    const reviewQueue = [...(reviews ?? [])].sort((a, b) => a.seq - b.seq);
    const flushReviewsBefore = (limit: number): void => {
      while (reviewQueue.length > 0 && reviewQueue[0]!.seq < limit) {
        const entry = reviewQueue.shift()!;
        rebuilt.push({
          kind: 'review',
          seq: entry.seq,
          findings: entry.findings.map((finding) => ({ ...finding })),
          theme: this.theme,
        });
      }
    };
    for (const message of messages) {
      if (message.seq !== undefined) {
        flushDecisionsBefore(message.seq);
        flushModelChangesBefore(message.seq);
        flushTodoSnapshotsBefore(message.seq);
        flushNoticesBefore(message.seq); // 07 §4.1 五队列定序第四位
        flushReviewsBefore(message.seq); // 固定序末位（07 §4.1 五队列定序——35 池件 9）
      }
      switch (message.role) {
        case 'user': {
          // 压缩摘要载体 → 分隔块（B2 批 2 + 批 D·⑤：判据先于 user 块路——生效载体
          // 出分隔块、孤儿载体零呈现）
          const separator = compactionSeparatorBlockOf(message);
          if (separator !== null) {
            rebuilt.push(separator);
            break;
          }
          // 机器注入 source 族零呈现（V-0 注① source 过滤位——两路单源判据）
          if (rendersAsUserBlock(message)) {
            // 组窗段切分（07 §4.1 V-3 注⑩——投影路窗边界近似：投影
            // 序列无 agent_end 信号，user 消息段即窗；判据与直播路 user 收口
            // 同源 rendersAsUserBlock——机器注入不切窗两路对齐。近似缝：直播
            // 路 retry 续跑在 agent_end 收口、投影路同段并窗——重试缝两路分
            // 歧是词条已注记的近似非回归）
            this.flushGroupWindow(rebuilt);
            rebuilt.push({ kind: 'user', text: textOf(message), theme: this.theme });
          }
          break;
        }
        case 'assistant':
          // R109 探索组切窗锚（2026-12-03 乙 B1——07 篇 L196 勘正）：仅当 assistant 消息
          // 携带可见内容（正文 / 思考 / errorMessage）时收口组窗——纯 toolCall 消息不切窗，
          // 多轮串行只读探索可跨纯 toolCall 聚合，与直播路首可见字素 / message_end 切窗锚一致
          if (hasAssistantVisibleContent(message)) {
            this.flushGroupWindow(rebuilt);
          }
          this.appendAssistantFinal(rebuilt, message);
          break;
        case 'toolResult':
          this.appendToolResult(rebuilt, message);
          break;
        // 自定义角色：content unknown 宽容跳过（不猜形状——件 1 自定义渲染器优先级语义）
      }
    }
    // 决策尾 flush（挖掘 31 轮 [1]）：晚于全部消息的决策块——先于组窗收口
    //（直播路 emit 在 agent_end 收口前，两路同构）；零 seq 消息的降级尾
    // flush 同在此收口（诚实不丢）
    for (const entry of decisionQueue) {
      rebuilt.push({
        kind: 'approval-decision',
        decision: entry.decision,
        summary: entry.summary,
        theme: this.theme,
        ...(entry.scope !== undefined ? { scope: entry.scope } : {}),
      });
    }
    // 快照尾 flush（挖掘 35 轮 B8）：晚于全部消息的快照——同先于组窗收口
    //（直播路快照落块在 tool_execution_end、组卡收口在 agent_end——尾序
    // 同构）；零 seq 消息降级尾 flush 同在此（闸逐条过——offer 形同上）
    for (const entry of todoQueue) offerTodoSnapshot(entry);
    // 切线尾 flush（挖掘 52 轮件 B）：晚于全部消息的切线块——同先于组窗
    // 收口（直播路切线落块在选择器闭包、组卡收口在 agent_end——尾序同构）；
    // 零 seq 消息降级尾 flush 同在此（诚实不丢）
    for (const entry of modelQueue) {
      rebuilt.push({ kind: 'model-change', seq: entry.seq, model: entry.model, theme: this.theme });
    }
    // 通知尾 flush（挖掘 53 轮件 C）：晚于全部消息的通知块——同先于组窗
    // 收口（直播路通知落块在升级闭包、组卡收口在 agent_end——尾序同构）；
    // 零 seq 消息降级尾 flush 同在此（诚实不丢）
    for (const entry of noticeQueue) {
      rebuilt.push({
        kind: 'notice',
        seq: entry.seq,
        level: entry.level,
        text: entry.text,
        ...(entry.lineage !== undefined ? { lineage: entry.lineage } : {}),
        theme: this.theme,
      });
    }
    // 评审尾 flush（35 池件 9）：晚于全部消息的评审卡——同先于组窗收口
    //（直播路评审落块在装配闭包、组卡收口在 agent_end——尾序同构）；零 seq
    // 消息降级尾 flush 同在此（诚实不丢）
    for (const entry of reviewQueue) {
      rebuilt.push({
        kind: 'review',
        seq: entry.seq,
        findings: entry.findings.map((finding) => ({ ...finding })),
        theme: this.theme,
      });
    }
    // 组窗走查毕收口（直播路 agent_end 收口位的投影对位——末段窗
    // 不滞留；先于孤儿 ⚙ 扫描：组卡位在前、孤儿兜底在后与直播路同序）
    this.flushGroupWindow(rebuilt);
    // 在飞孤儿兜底：走查毕未见结果的调用照旧 ⚙ 简行（与直播路在飞期零正文行
    // 收敛同形——投影把「在飞」显形为 ⚙；结果到达配对落卡时 ⚙ 留账留屏）
    for (const [toolCallId, call] of this.pendingCalls) {
      rebuilt.push({ kind: 'tool-call', name: call.name, brief: call.brief, toolCallId });
    }
    // 头卡前插（R-7）：投影重建与构造注入同源定格值——repaint 重拉不换头
    // （帽裁 slice 卸前缀时头卡与旧对话块同队让位——头卡是块账在册非特权位）
    if (this.headerData !== null) rebuilt.unshift(this.mintHeaderBlock());
    this.blocks = rebuilt;
    this.slotOpen = false; // 投影是 durable 快照——无在飞槽
    this.trimToCap();
  }

  /** 槽是否在场（R80 / R134 观测面） */
  get isSlotOpen(): boolean {
    return this.slotOpen;
  }

  /**
   * 轨道 B 节拍写入面（流式节拍律批②——07 §4.1 L220 ② & 义务 #4 / #5）：
   * 承接 StreamPacer 已放行面更新——`thinkingSettled` 读已放行块序列（控制冻结面连续律），
   * `thinkingStartAt` / `thinkingSettledAt` 取上游切换钟戳（定稿思考时长不含放行延迟）。
   * 保留 R134 无槽自动开槽与 R109 首次非空可见内容前收口探索组窗不变量；与直调 applyEvent
   * 的既有单测路径并存互补。
   */
  applyPacedStreamingUpdate(state: {
    readonly text: string;
    readonly thinking: string;
    readonly thinkingSettled: boolean;
    readonly thinkingStartAt: number | null;
    readonly thinkingSettledAt: number | null;
  }): void {
    this.settleFlipped = false;
    if (!this.slotOpen) this.openStreamingSlot();
    if ((state.text !== '' || state.thinking !== '') && this.groupWindow.length > 0) {
      const lastBlock = this.blocks[this.blocks.length - 1];
      const tail = lastBlock?.kind === 'streaming' ? this.blocks.pop() : undefined;
      this.flushGroupWindow(this.blocks);
      if (tail !== undefined) this.blocks.push(tail);
    }
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming') return;
    if (state.text !== slot.text) slot.doc?.update(state.text);
    if (slot.thinkingExpanded && state.thinking !== slot.thinking) {
      slot.thinkingDoc?.update(state.thinking);
    }
    const startAt = slot.thinkingStartAt ?? state.thinkingStartAt ?? (state.thinking !== '' ? this.now() : null);
    const settledNow = state.thinkingSettled;
    this.settleFlipped = settledNow && !slot.thinkingSettled;
    let settledAt = slot.thinkingSettledAt;
    if (this.settleFlipped) {
      const rawSettledAt = state.thinkingSettledAt ?? this.now();
      settledAt = startAt !== null ? Math.max(startAt, rawSettledAt) : rawSettledAt;
    } else if (settledNow && state.thinkingSettledAt !== null) {
      // 交错思考单次合并排空（thinkingSettled 维持 true）：采纳上游推进后的最新钟戳（义务 #4）
      settledAt = startAt !== null ? Math.max(startAt, state.thinkingSettledAt) : state.thinkingSettledAt;
    }
    this.blocks[this.blocks.length - 1] = {
      ...slot,
      text: state.text,
      thinking: state.thinking,
      thinkingSettled: settledNow,
      thinkingStartAt: startAt,
      thinkingSettledAt: settledAt,
    };
  }

  /**
   * 流式槽文本尾行数（R80——07 §4.1 L219 流式尾在场隐藏律观测面，供两驱动消费）：
   * 槽未开 / 无文本内容（含纯思考期——思考标签行不计）返 0；槽开且文本已产出
   * 视觉行返正数（按给定列宽取 doc / 降档 plain 行数，列宽 ≤0 兜底按 text 非空判 1）。
   */
  streamingTextLineCount(columns: number): number {
    if (!this.slotOpen) return 0;
    const slot = this.blocks[this.blocks.length - 1];
    if (slot === undefined || slot.kind !== 'streaming' || slot.text === '') return 0;
    if (columns <= 0) return 1;
    const docWidth = bulletDocWidth(columns);
    if (slot.doc !== null) return slot.doc.measure(docWidth);
    return wrapText(slot.text, docWidth, { startColumn: BULLET_PREFIX_WIDTH }).length;
  }

  /** 开流式槽单源（message_start 与 R134 切回在飞会话首条 assistant message_update 共用） */
  private openStreamingSlot(): void {
    // R109 乙 B1（07 篇 L196 勘正）：不在开槽位无条件收口组窗——纯 toolCall 消息亦发
    // message_start，切窗延至首可见正文/思考写入槽前（message_update）或定稿可见内容（message_end）
    // 流式单槽守卫：重开先摘旧槽（占位容器不孤儿滞留）
    if (this.slotOpen) this.blocks.pop();
    // 直推档随槽重建复位（降档是应急不是裁决——每条消息重试 markdown 档）；
    // 思考前缀行同槽重建（批 10i——thinking/thinkingDoc 从空起步）
    this.blocks.push({
      kind: 'streaming',
      epoch: ++this.epochCounter,
      text: '',
      // R121：正文 doc 承 bullet 槽 `• ` 前缀 2 列作显示起列（tab 8 列停靠位之本）；
      // thinking 展开体行无前缀起列 0
      doc: new StreamingMarkdown(this.theme, BULLET_PREFIX_WIDTH, this.docLinkContext()),
      thinking: '',
      thinkingDoc: new StreamingMarkdown(this.theme, 0, this.docLinkContext()),
      thinkingSettled: false,
      thinkingExpanded: this.thinkingExpanded,
      thinkingStartAt: null,
      thinkingSettledAt: null,
      theme: this.theme,
      toggleHint: this.keyText('thinking.toggle'),
    });
    this.slotOpen = true;
  }

  /** 聚焦归约：消息事件族分派（唯一渲染源律——tool_execution_* 正文零渲染） */
  private applyFocused(event: AgentEvent): void {
    this.settleFlipped = false; // 每条归约事件重估——仅翻真帧置位（见 slotSettleFlipped）
    switch (event.type) {
      case 'message_start':
        if (event.role !== 'assistant') return;
        this.openStreamingSlot();
        break;
      case 'message_update': {
        // R134（07 §4.1 L195 批注）：只对 assistant 角色开槽（user 角色 update 零效果）；
        // 切回在飞会话投影落画后首条 assistant message_update（无槽）自动开槽并直换 partial，
        // 思考钟戳按切回时刻起算，随后 message_end 配对落定稿。
        if (event.role !== 'assistant') return;
        if (!this.slotOpen) this.openStreamingSlot();
        const text = textOf(event.partial);
        const thinking = thinkingOf(event.partial);
        // R109 乙 B1（07 篇 L196 勘正；二轮乙说明 #2）：首次检测到非空正文或思考（写入槽前，
        // 空槽在 MainScreen 下 durableEndRow <= regionBottom 保证零冻结、不触 B 段错位）时，
        // 若组窗非空且尾块确为 streaming，先暂摘尾槽 → 收口组窗 → 放回尾槽，保「槽恒居尾」不变式
        if ((text !== '' || thinking !== '') && this.groupWindow.length > 0) {
          const lastBlock = this.blocks[this.blocks.length - 1];
          const tail = lastBlock?.kind === 'streaming' ? this.blocks.pop() : undefined;
          this.flushGroupWindow(this.blocks);
          if (tail !== undefined) this.blocks.push(tail);
        }
        const slot = this.blocks[this.blocks.length - 1];
        if (slot === undefined || slot.kind !== 'streaming') return;
        // partial 是完整快照——直换非追加；markdown 档经 StreamingMarkdown
        // 增量装配（append-only 前提下块级缓存承接，布局只跑尾块）；思考文
        // 同律增量（合并形 append-only——块间 '\n\n' 串接只增不改）。
        // 渲染热路径 D3——折叠期跳过 thinkingDoc 重建：折叠档渲染/计数两腿
        // 的折叠支路都不触体 doc（renderThinkingStyledLines 折叠即返标签行、
        // thinkingRowCount 折叠即 1），逐帧全量换入纯白算——跳过（体 doc 停
        // 在旧快照无害）；翻转进展开档时 rewriteExpandedFlags 重建承接最新。
        slot.doc?.update(text);
        if (slot.thinkingExpanded) slot.thinkingDoc?.update(thinking);
        // 思考钟戳位（注④本地钟）：首增量 '' → 非空一次定格；settled 每次
        // false→true 翻转重戳（交错形取末次收敛——跨度诚实含思考间隔期）
        const startAt = slot.thinkingStartAt === null && thinking !== '' ? this.now() : slot.thinkingStartAt;
        const settledNow = thinkingSettledOf(event.partial);
        const settledAt = settledNow && !slot.thinkingSettled ? this.now() : slot.thinkingSettledAt;
        this.settleFlipped = settledNow && !slot.thinkingSettled; // 翻真帧（轨道 A 折叠标签结算前先冲出的判据）
        this.blocks[this.blocks.length - 1] = {
          ...slot,
          text,
          thinking,
          thinkingSettled: settledNow,
          thinkingStartAt: startAt,
          thinkingSettledAt: settledAt,
        };
        break;
      }
      case 'message_end': {
        // 判别位在载荷 message.role（事件自身不带 role 字段——轻载荷事件形）
        const { message } = event;
        if (message.role === 'assistant') {
          // 摘槽折算思考钟（注④本地钟——直播路槽戳位随摘除传给定稿块；
          // 投影路 appendAssistantFinal 不传 → durationMs 缺席诚实形）
          let thinkingClock: { readonly startAt: number; readonly settledAt: number } | null = null;
          let poppedSlot: Extract<TranscriptBlock, { kind: 'streaming' }> | undefined;
          if (this.slotOpen) {
            const slot = this.blocks.pop();
            this.slotOpen = false;
            if (slot !== undefined && slot.kind === 'streaming') poppedSlot = slot;
            if (
              slot !== undefined &&
              slot.kind === 'streaming' &&
              slot.thinkingStartAt !== null &&
              slot.thinkingSettledAt !== null
            ) {
              thinkingClock = { startAt: slot.thinkingStartAt, settledAt: slot.thinkingSettledAt };
            }
          }
          // R107（07 篇 L196 R31 批注尾「流式定义晚于引用到达时 message_end 触发既有
          // authoritativeRepaint 权威重建」）：流式期曾字面呈现（当时定义表未命中）的
          // 引用 id 若在终态定义表命中，早期字面行已入 scrollback 为陈旧面（append-only
          // 物理不可回改）→ 置请求位，装配层（TuiBackend.onEnvelope）随即走既有权威
          // 重建路（r-079；对标来源 codex streaming/controller.rs:698-713
          // needs_scrollback_reflow 含 has_reference_link_definition）。命中集为空
          //（引用始终未定义 / 定义与引用同帧到达即解析为链）零请求——不白付重画代价
          if (poppedSlot !== undefined && poppedSlot.doc !== null && poppedSlot.doc.literalReferenceIds.size > 0) {
            const finalDefinitions = MarkdownDoc.of(
              textOf(message),
              this.theme,
              BULLET_PREFIX_WIDTH,
              this.docLinkContext(),
            ).definitions;
            for (const id of poppedSlot.doc.literalReferenceIds) {
              if (finalDefinitions.has(id)) {
                this.repaintRequested = true;
                break;
              }
            }
          }
          // R109 乙 B1（07 篇 L196 勘正）：摘槽后、定稿落块前，若 assistant 消息含可见内容
          // （正文 / 思考 / errorMessage）则收口组窗——兜底非流式直达 message_end 与 errorMessage
          // 终态；纯 toolCall 消息不收口，允许多轮串行只读探索聚合
          if (hasAssistantVisibleContent(message)) {
            this.flushGroupWindow(this.blocks);
          }
          this.appendAssistantFinal(this.blocks, message, thinkingClock);
        } else if (message.role === 'user') {
          // 压缩摘要载体（批 D·⑤）：载体消息事件到达**零呈现**——摘要载体无 message_end
          // 信封（宿主直写日志），直播路今天没有载体到达这一步；纵有到达也只按生效位
          // 判（位缺席 = 孤儿语义零呈现）。直播路的分隔块改随 `compaction/surface`
          // 镜像事件落（appendCompactionSeparator——宿主镜像桥 + backend 包装位）。
          // 真用户消息：机器注入 source 族零呈现（V-0 注①——两路单源判据）；
          // 组窗收口（07 §4.1 V-3 注⑩——窗不跨 user 消息）：先收口
          // 落卡、user 块在后（agent_end 之外的防御位收口锚——转写打断形窗
          // 不跨轮滞留；与投影路 user 段切分同边界判据 rendersAsUserBlock）
          const separator = compactionSeparatorBlockOf(message);
          if (separator !== null) {
            // 生效位在场的载体消息事件（防御位——直播路 today 不可达）：同重建路判据落块
            this.blocks.push(separator);
          } else if (rendersAsUserBlock(message)) {
            this.flushGroupWindow(this.blocks);
            this.blocks.push({ kind: 'user', text: textOf(message), theme: this.theme });
          }
        } else if (message.role === 'toolResult') {
          this.appendToolResult(this.blocks, message);
        }
        this.trimToCap();
        break;
      }
      case 'agent_end':
        // 组窗收口主锚（07 §4.1 V-3 注⑩——直播路窗边界）：agent_end
        // 经 onEnvelope 先 transcript.applyEvent 后渲染触发——收口卡在终帧重绘
        // 前已落账，backend 零改（正文零渲染射界不破：本位只收口组窗暂存账
        // 不产正文行）。任一终态（completed/aborted/failed）都收口。
        this.flushGroupWindow(this.blocks);
        this.trimToCap();
        break;
      default:
        break; // turn_*/tool_execution_* 正文零渲染（状态面消费）；agent_start 等其余 agent_* 同零渲染
    }
  }

  /**
   * assistant 定稿展开（批 10i R1/R4 形）：思考文非空 → 思考块（折叠标签/
   * 展开体——槽前缀行的换装对位块）；文本非空 → markdown 块；toolCall 块 →
   * 在飞账入账（**不落 ⚙ 简行**——直播路在飞期零正文行，结果到达配对落卡；
   * repaint 投影走查毕孤儿兜底 ⚙）。
   */
  private appendAssistantFinal(
    target: TranscriptBlock[],
    message: AgentMessage,
    thinkingClock?: { readonly startAt: number; readonly settledAt: number } | null,
  ): void {
    // 守卫 + 判别收窄到 AssistantMessage（CustomMessage 判别位是 string——见 textOf 注）
    if (!isStandardMessage(message) || message.role !== 'assistant') return;
    const text = textOf(message);
    const thinking = joinThinkingBlocks(message.content);
    if (thinking !== '') {
      target.push({
        kind: 'thinking',
        text: thinking,
        expanded: this.thinkingExpanded,
        theme: this.theme,
        toggleHint: this.keyText('thinking.toggle'),
        // 直播路槽钟随摘除传入（注④本地钟定稿位）；投影路缺席 = 无时长形
        durationMs: thinkingClock ? thinkingClock.settledAt - thinkingClock.startAt : undefined,
        doc: MarkdownDoc.of(thinking, this.theme, undefined, this.docLinkContext()),
      });
    }
    // R121：定稿正文 doc 承 bullet 槽起列 2（流式槽 doc 同律——换装冻结跳行前提）
    if (text !== '') {
      target.push({
        kind: 'markdown',
        doc: MarkdownDoc.of(text, this.theme, BULLET_PREFIX_WIDTH, this.docLinkContext()),
      });
    }
    // 错误块（P0 静默链修复批——07 §4.1）：失败终态 errorMessage 非空时正文落位
    // ——修前形 = errorMessage 在渲染层结构性零落位（transcript 只渲染非空 text，
    // 报错静默链第 4 层）。thinking/text 照常渲染、错误块追加于其后（正文先行
    // 错误收尾）；本函数是直播与投影重建的单点，加在此处即两路同源收敛
    if (message.errorMessage !== undefined && message.errorMessage !== '') {
      target.push({ kind: 'error', text: message.errorMessage, theme: this.theme });
    }
    for (const block of message.content) {
      if (block.type === 'toolCall') {
        this.pendingCalls.set(block.id, {
          name: block.name,
          brief: argsBrief(block.arguments, block.name),
          arguments: block.arguments,
          // 请求时戳入账（挖掘 49 轮件 C——时长回退档时戳差的减数）
          requestedAt: message.timestamp,
        });
      }
    }
    // 在飞账帽：超帽最旧让位（Map 插入序——异常形序列防御，正常流配对即出）
    while (this.pendingCalls.size > MAX_PENDING_CALLS) {
      const oldest = this.pendingCalls.keys().next().value;
      if (oldest === undefined) break;
      this.pendingCalls.delete(oldest);
    }
  }

  /**
   * 审批被拒判定（R114 ③——07 §4.1 L196）：toolResult 携结构化拒绝标记
   * `details.blocked === true`（管道 TOOL_BLOCKED 守门拒绝透传 / bash 升权拒绝）。
   * 被拒命令不入探索组亦不入三态卡，先收口组窗再单独落简行（投影路同判）。
   */
  private isDeclinedResult(message: Extract<AgentMessage, { role: 'toolResult' }>): boolean {
    return (
      typeof message.details === 'object' &&
      message.details !== null &&
      (message.details as { blocked?: unknown }).blocked === true
    );
  }

  /** 被拒命令简行标签（命令原文——bash 取 arguments.command；非命令工具取显示名） */
  private declinedLabelOf(call: PendingToolCall): { label: string; isCommand: boolean } {
    if (call.name === 'bash' && typeof call.arguments.command === 'string' && call.arguments.command !== '') {
      return { label: sanitizeLineText(call.arguments.command), isCommand: true };
    }
    return { label: toolDisplayName(call.name), isCommand: false };
  }

  /**
   * 工具结果配对落卡（批 10i R4 + 组窗两族翻档）：账内在飞 → exec/探索族
   * 入窗暂存（到达不落卡——窗收口统一求值）/ 其他族到达即落三态卡（换卡时
   * 撤销投影期同 id 孤儿 ⚙ 行——repaint 后到达的结果两路收敛同形）；账外
   * 兜底 ↳ 简行（未配对结果不伪装成卡——R118 ② 携 toolName）。
   */
  private appendToolResult(target: TranscriptBlock[], message: AgentMessage): void {
    if (!isStandardMessage(message) || message.role !== 'toolResult') return;
    const call = this.pendingCalls.get(message.toolCallId);
    if (call === undefined) {
      target.push({ kind: 'tool-result', brief: resultBrief(message), toolName: message.toolName });
      return;
    }
    this.pendingCalls.delete(message.toolCallId);
    // 孤儿留账（批 10k 遗漏修）：repaint 投影显形的 ⚙ 行不撤销——已交
    // scrollback 物理不可回改，splice 撤账是账屏失同步的假象收敛（屏上 ⚙
    // 残留而块账消失，下次 repaint 前两账错位）。留账留屏 + 卡追加 = 净 +1
    // 块（呈现侧 B 段照常写卡）；再投影自然收敛仅卡（pendingCalls 已出账）
    // R114 ③：审批被拒的命令不入探索组亦不入三态卡——先收口组窗再单独落简行
    if (this.isDeclinedResult(message)) {
      this.flushGroupWindow(target);
      target.push({ kind: 'tool-declined', ...this.declinedLabelOf(call) });
      return;
    }
    // 入窗分诊（07 §4.1 V-3 注⑩ 探索组卡批——单窗；2026-12-02 R43 翻档：exec 折叠组
    // 退役——非探索族〔含 bash〕到达即落 R28 compact 卡，先收口探索窗保呈现序）
    if (!isExploratoryToolCallName(call.name)) {
      this.flushGroupWindow(target);
      target.push(this.buildToolCard(call, message));
      return;
    }
    this.groupWindow.push({ call, message });
  }

  /**
   * 组窗收口（07 §4.1 V-3 注⑩ 探索组卡批词条——R43 起探索族单窗）：窗内条目统一
   * 求值落卡——N ≥ EXPLORE_GROUP_THRESHOLD 落一张探索组卡（`已探索 N 项` + 归并
   * 动词子行——组级最差态聚合）、N < 阈值逐条补落 R4 既有卡形（保序）；孤儿在飞
   * 不在窗内（无 toolResult 不入 N——直播路在飞可见性归面板/状态行，投影路走查毕
   * ⚙ 兜底照旧族）。收口后清窗。调用位：直播路 agent_end / user 边界（先收口后落
   * user 块——窗不跨 user 消息）/ assistant 首可见正文或思考（R109 乙 B1——message_update
   * 写入槽前暂摘尾槽收口再放回，及 message_end 含可见内容兜底——纯 toolCall 多轮串行探索
   * 可跨轮聚合）/ 异族到达（appendToolResult 即落前）；投影路 user 段切分 + assistant
   * 含可见内容锚（R109 两路一致）+ 走查毕（孤儿 ⚙ 扫描前——组卡位与直播路 agent_end 收口位对齐）。
   * 窗内失败 / 中止**不切窗**（2026-12-02 R43——07 §4.1 L196 R29/spec-7 翻档；对标
   * 来源 codex tui/src/exec_cell/model.rs:183-186 should_flush 注：探索组在失败
   * read / list / search 之后仍保持开窗——失败由条目行尾 `(exit N)` 标注承载）。
   */
  private flushGroupWindow(target: TranscriptBlock[]): void {
    if (this.groupWindow.length === 0) return;
    const entries = this.groupWindow;
    this.groupWindow = [];
    if (entries.length >= EXPLORE_GROUP_THRESHOLD) {
      target.push(this.buildExploreGroupCard(entries));
      return;
    }
    // N < 阈值：逐条补落 R4 既有卡形（buildToolCard 现铸——窗期 toggle/theme
    // 变更不滞留旧快照）
    for (const entry of entries) target.push(this.buildToolCard(entry.call, entry.message));
  }

  /**
   * 探索组卡铸造（07 §4.1 V-3 注⑩ 探索组卡批词条——组级形）：**归并住铸
   * 卡位**（组数据是摘要终形、渲染位零算法）——同工具 ∧ 相邻 ∧ 双侧成功
   * 条目归并一 entry（args 保序去重并集——Codex `Read a, b` 同构）、失败/
   * 中止条目恒独立行（可见性优先——有码形行尾 `(exit N)` 标注 / 无码形 ✗/⏹
   * 前置 + 嵌套诊断行数据源——R43）；count =
   * **归并前**条目数 N（卡头 `已探索 N 项` 消费）；name = 窗首条目工具名
   * （事实位不虚造）；status = 组级最差态（与 worstGroupStatus 同式）；组
   * 卡不铸 renderInput/durationMs（R43 起唯一组卡形）。
   */
  private buildExploreGroupCard(entries: readonly GroupWindowEntry[]): TranscriptBlock {
    // 归并段（mutable 账——收口即弃，末尾整装冻结入组数据）
    const rows: {
      tool: string;
      args: string[];
      status: ToolCardStatus;
      exitCode?: number;
      errorFirstLine?: string;
    }[] = [];
    for (const entry of entries) {
      const status = toolResultStatus(entry.message);
      const last = rows[rows.length - 1];
      // 归并三条件：双侧成功 ∧ 同工具 ∧ 相邻（rows 末行即前一条目归宿）
      if (status === 'success' && last !== undefined && last.tool === entry.call.name && last.status === 'success') {
        for (const arg of exploreArgsOf(entry.call.name, entry.call.arguments)) {
          if (!last.args.includes(arg)) last.args.push(arg);
        }
        continue;
      }
      rows.push({
        tool: entry.call.name,
        args: exploreArgsOf(entry.call.name, entry.call.arguments),
        status,
        // 退出码入账（R43）：失败 / 中止条目回执首行 `Exit code: N` 解析值——行尾
        // `(exit N)` 标注的数据源；成功条目与无码形缺席
        ...(status !== 'success' && parseExecExitCode(entry.message) !== undefined
          ? { exitCode: parseExecExitCode(entry.message) }
          : {}),
        ...(status === 'error' ? { errorFirstLine: errorFirstLineOf(entry.message) } : {}),
      });
    }
    const groupEntries: ExploringGroupEntry[] = rows.map((row) => ({ ...row, args: [...row.args] }));
    const status: ToolCardStatus = groupEntries.some((e) => e.status === 'aborted')
      ? 'aborted'
      : groupEntries.some((e) => e.status === 'error')
        ? 'error'
        : 'success';
    return {
      kind: 'tool-card',
      name: entries[0]!.call.name,
      brief: '',
      status,
      body: [],
      diff: false,
      // R113 / R114：探索组卡缺省子行全出（display 形），会话级翻转位纳管
      expanded:
        defaultCardExpanded({ diff: false, status, group: { kind: 'exploring', count: 0, entries: [] } }) !==
        this.toolCardsExpanded,
      theme: this.theme,
      toggleHint: this.keyText('tools.toggle-expand'),
      group: { kind: 'exploring', count: entries.length, entries: groupEntries },
    };
  }

  /**
   * 卡面铸造：三态判定（aborted 标记 → isError → success）+ 卡体源选择（edit patch / 结果文本）。
   * R113 ②：`isEditPatch && status === 'error'` 铸专用补丁失败卡（diff: false +
   * patchFailed: true，body = 回执错误文本）。R118 ①：exec 协作中止（details.aborted
   * 且 bash 合成 exitCode）按 mark_failed 同律走 error 态。R117：bash 携
   * details.combinedOutput 时卡体按到达序合流单流渲染。
   */
  private buildToolCard(
    call: PendingToolCall,
    message: Extract<AgentMessage, { role: 'toolResult' }>,
  ): TranscriptBlock {
    const details =
      typeof message.details === 'object' && message.details !== null
        ? (message.details as {
            exitCode?: unknown;
            combinedOutput?: unknown;
            durationMs?: unknown;
            transportError?: unknown;
          })
        : undefined;
    const aborted = isAbortedDetails(message.details);
    const transportError = details?.transportError === true;
    const execExitCode = call.name === 'bash' && typeof details?.exitCode === 'number' ? details.exitCode : undefined;
    // R118 ①：exec 中断 = codex mark_failed 同律（在飞调用补时长、exit 视为 1）→
    // 走 error 态；批内未起跑余量合成结果（无合成码）维持 aborted → 通用 Interrupted 形
    const status: ToolCardStatus =
      aborted && call.name === 'bash' && execExitCode !== undefined ? 'error' : toolResultStatus(message);
    // edit 词级 diff 档：patch 参数体作卡体（R4「参数对」语义——呈现的是改了什么）；
    // 补丁应用失败腿改专用失败卡（R113 ②）：卡体 = 回执错误文本非 patch 参数
    const isEditPatch = call.name === 'edit' && typeof call.arguments.patch === 'string';
    const patchFailed = isEditPatch && status === 'error';
    // R117/R118 乙 B2 到达序合流：bash 携 details.combinedOutput 时替换分节主体并保留
    // 非分节头信息（Exit code / EXEC_TIMEOUT / EXEC_ABORTED / EXEC_SPAWN_FAILED / 信号终止）
    // 与尾行 60KiB 截尾注记
    const combinedOutput =
      call.name === 'bash' && typeof details?.combinedOutput === 'string' ? details.combinedOutput : undefined;
    const rawMessageText = textOf(message);
    const bodyText = patchFailed
      ? rawMessageText
      : combinedOutput !== undefined
        ? mergeBashCombinedOutput(rawMessageText, combinedOutput)
        : isEditPatch
          ? (call.arguments.patch as string)
          : rawMessageText;
    // ⑥ diff 行号源：成功回执 operations 段序提取（update 注 startLine；失败/
    // 回执缺席/非法形 → undefined——渲染面行号槽空白整列，诚实缺席非伪号）
    const diffStartLines = isEditPatch && !patchFailed ? extractDiffStartLines(message.details) : undefined;
    // background 委派卡体抑制（07 §4.1 V-0 注①——起跑回执退役入面板行）：
    // 模型面结果文本不动（回执是模型的委派知情位），用户面卡体零行（过程
    // 呈现归 JobPanel 运行行）；one-shot agent / 普通工具卡体照常
    const isBackgroundDelegation = call.name === 'agent' && call.arguments.background === true;
    // 49 轮件 B：非 diff / 非 background 卡体走 cardBodyStyledOf 一次解析——
    // body 用 lines（无 ESC 输入与 cardBodyOf 逐字节一致；带 ESC 输入存账
    // 净化——呈现面零漂移：渲染位 sanitize 同律）+ bodyRuns 按行旁挂 SGR 游程
    // （同源对齐，锚漂移结构性不可能）。两排除位 = diff 档 patch 参数面保真
    // 不解析 / background 体空无解析面。bash 排除位随 TUI 对标 Codex 批 R17
    // 之一撤除——exec 输出窗消费 bodyRuns（折叠叠 DIM / 展开原色 / 折行平移；
    // 旧「整窗单 DIM 无消费位省解析」理由随窗形翻档失效）；插件腿由渲染结构
    // 自动缺席（pluginBody ?? 路优先——bodyRuns 不进插件体）
    const isDiff = isEditPatch && !patchFailed;
    const styledBody = !isDiff && !isBackgroundDelegation ? cardBodyStyledOf(bodyText) : undefined;
    // 时长铸卡（挖掘 49 轮件 C——主位 = bash 真执行时长 ExecResult.durationMs
    // 经 details 上浮；回退档 = 时戳差值近似含调度延迟；守卫窄化：bash 专属键
    // + typeof number 双守卫，他工具 details 异形〔operations 等〕不误读）。
    // 消费位 = exec 展开态收尾结果行（R28 批注）与动态工具卡头（R117）
    const execDuration =
      call.name === 'bash' &&
      message.details !== undefined &&
      typeof (message.details as { durationMs?: unknown }).durationMs === 'number'
        ? (message.details as { durationMs: number }).durationMs
        : undefined;
    const durationMs = execDuration ?? Math.max(0, message.timestamp - call.requestedAt);
    const expanded = defaultCardExpanded({ diff: isDiff, status }) !== this.toolCardsExpanded;
    return {
      kind: 'tool-card',
      name: call.name,
      brief: call.brief,
      status,
      body: styledBody !== undefined ? styledBody.lines : isDiff ? diffBodyOf(bodyText) : [],
      ...(styledBody !== undefined ? { bodyRuns: styledBody.runs } : {}),
      diff: isDiff,
      ...(patchFailed ? { patchFailed: true } : {}),
      ...(execExitCode !== undefined ? { exitCode: execExitCode } : {}),
      ...(transportError ? { transportError: true } : {}),
      ...(diffStartLines !== undefined ? { diffStartLines } : {}),
      expanded,
      theme: this.theme,
      durationMs,
      toggleHint: this.keyText('tools.toggle-expand'),
      renderInput: {
        toolCallId: message.toolCallId,
        arguments: call.arguments,
        content: message.content,
        isError: message.isError,
        aborted: isAbortedDetails(message.details),
      },
    };
  }
  /** 帽卸载：超帽从头卸（保留帽内最近段——滚出视口交 scrollback 后内存上限语义；全量档 Infinity 恒不触发） */
  private trimToCap(): void {
    if (this.blocks.length > this.blockCap) {
      // 裁块累计单调入账（再投影重建重裁同段照加——绝对位不重影，见 getter 注）
      this.trimmedCount += this.blocks.length - this.blockCap;
      this.blocks = this.blocks.slice(this.blocks.length - this.blockCap);
    }
  }
}

/**
 * edit 回执 operations → diff 档行号序列（07 §4.3 ⑥——纯函数）：与 patch 段
 * 序同源对齐（同一 patch 体两侧解析，段序一致），update 段取 startLine、
 * add/delete 段 undefined 占位。防御：details 非法形（operations 非数组/项非
 * 对象/startLine 非数）整席缺席返回 undefined——渲染面以 undefined 判「行号
 * 不可知」走空槽腿（诚实缺席，不造伪号）。导出（挖掘 45 轮件 D）：/diff
 * 副屏（diff-viewer）同器单源复用——两侧段解析天然同器，「回执序 = 补丁段
 * 序」不可能分歧。
 */
export function extractDiffStartLines(details: unknown): ReadonlyArray<number | undefined> | undefined {
  if (typeof details !== 'object' || details === null) return undefined;
  const operations = (details as { operations?: unknown }).operations;
  if (!Array.isArray(operations) || operations.length === 0) return undefined;
  const starts: Array<number | undefined> = [];
  for (const item of operations) {
    if (typeof item !== 'object' || item === null) return undefined;
    const startLine = (item as { startLine?: unknown }).startLine;
    starts.push(typeof startLine === 'number' ? startLine : undefined);
  }
  return starts;
}

/**
 * 错误文本 JSON 可读化（界面美化役批⑦——纯函数）：模型 API 401/403 类错误的
 * errorMessage 是整段裸 JSON 应答体——提取可读形前置成首行摘要（message 字段
 * 优先：doc.message → doc.error.message → doc.error 字符串形 → doc.status），
 * 原文随后保留（经折行展开可见——行数帽既有律维持）。非 JSON / 无可提取字段
 * 原样返回（诚实退原形）。
 */
function errorReadableText(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return text; // 无 JSON 候选段
  let doc: unknown;
  try {
    doc = JSON.parse(text.slice(start, end + 1));
  } catch {
    return text; // 候选段非合法 JSON——原样
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return text;
  const record = doc as Record<string, unknown>;
  let message: string | undefined;
  if (typeof record.message === 'string') message = record.message;
  else if (typeof record.error === 'string') message = record.error;
  else if (typeof record.error === 'object' && record.error !== null) {
    const inner = (record.error as Record<string, unknown>).message;
    if (typeof inner === 'string') message = inner;
  }
  if (message === undefined && typeof record.status === 'number') message = String(record.status);
  if (message === undefined) return text; // 无可提取字段——原文保真
  // 引导语（JSON 前的叙述段，如 "Provider 401: "）剥尾空白/冒号收编为摘要前缀
  const head = text.slice(0, start).replace(/[\s:：]+$/, '');
  const summary = head === '' ? message : `${head}：${message}`;
  return `${summary}\n${text}`;
}

/**
 * ↳ 工具结果简述：文本块首行按显示宽截断（无文本块返占位）。
 * 构造位消毒律（2026-09-21 补修批）：工具输出首行含源码缩进 tab 是日常形
 * ——先 sanitizeLineText（tab 展开 2 空格 + LF 归一）再测宽截断（修前 tab
 * 记宽 1 误过帽、简行发射位展开漂物理行账——物理行账漂移族）。截断走
 * ellipsize `…` 单源口径（界面美化役批①——省略号可辨）。
 */
function resultBrief(message: AgentMessage): string {
  const text = textOf(message);
  if (text === '') return '(无文本输出)';
  const firstLine = text.split('\n').find((line) => line.trim() !== '') ?? '';
  return ellipsize(sanitizeLineText(firstLine.trim()), BRIEF_WIDTH);
}
