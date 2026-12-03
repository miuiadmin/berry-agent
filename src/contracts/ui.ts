/**
 * UI 通道后端契约（07 篇 §4.1/§4.3 机制真源；03 §2.2 registerUiBackend
 * 插件注册面）。
 *
 * 归位注记（2026-09-08 U3 落码批）：本族类型原住 channels 件
 * （src/channels/types.ts），为插件侧类型可达（虚拟主键 `berry-agent` 面只达
 * contracts——03 §2.2 定形注记）随 U3-1 归位本件（批 11b ApprovalAsk 归位
 * 同款先例）；channels 公开面 re-export 维持不变。
 *
 * 插件实装形 = `UiBackend<never>`：投影泛型 TProjection 由宿主装配钉入
 * （session 域投影类型，插件结构性不可达），插件后端走信封驱动呈现
 * （onEnvelope 活体流）、不参与投影重画（onRepaint/openHistory——
 * SDK/webui 后端 `UiBackend<never>` 同形先例）。
 */

import type { AgentEvent } from './agent-events.js';
import type { ApprovalAnswer, ApprovalAskRequest } from './approval.js';
import type { SessionOrigin } from './types.js';

/**
 * 多会话信封（07 §4.1 channels 纵切批定形三则②）：AgentEvent 不带会话归属
 * 是刻意的——loop 是单 run 视角无多会话概念；归属信封的包装位 = host 装配
 * 的 per-run sink 包装器（conversation 侧 sink 签名零 channels 感知、纯
 * AgentEvent 回调注册面，host 汇入 channels 分发器时附加信封——装配根是
 * 唯一允许 import 全部宿主模块的横切层，2026-09-06 冷读裁决 C-1），channels
 * 消费分流。
 */
export interface SessionEnvelope {
  readonly sessionId: string;
  readonly event: AgentEvent;
}

/** notify 通知档（07 §4.3 签名定稿；'success' = 任务完成语义档） */
export type NotifyLevel = 'info' | 'success' | 'warn' | 'error';

/** 阻塞原语公共选项（07 §4.3 撤销面：abort 按取消收场取保守值） */
export interface UiAskOptions {
  /** 可选中止信号——abort 时 confirm→false / select·input→'' / questions→{}（保守值收场） */
  readonly signal?: AbortSignal;
  /**
   * 请求来源会话标签（R148(a)——07 §4.3 面板来源行，呈现层只读）：
   * 异会话 ask 到达时由通道层或子代理工厂填充（会话题或短 id；子代理形
   * 「<父题> · <子代理名> [<角色>]」），仅当请求来源 ≠ 聚焦会话时显示；
   * 缺席 = 聚焦会话自身请求（零来源行）。SDK / webui 后端不消费零变化。
   */
  readonly sourceLabel?: string;
}

/** select 单选项（07 §4.3 签名定稿形；R141 增可选 description 通用描述列） */
export interface UiSelectChoice {
  readonly value: string;
  readonly label: string;
  /** 可选描述列（R141——07 §4.3 select 行尾注 / 03 §1.2 L79 对端） */
  readonly description?: string;
}

/**
 * 多问题提问单选项（R141——07 §4.3 签名块 select 行尾注；与 Codex
 * `RequestUserInputQuestionOption` 同形）。
 */
export interface UiQuestionOption {
  readonly label: string;
  readonly description?: string;
}

/**
 * 多问题提问单题定义（R141——07 §4.3 签名块 select 行尾注；与 Codex
 * `RequestUserInputQuestion` 同形）。
 */
export interface UiQuestion {
  readonly id: string;
  readonly header: string;
  readonly question: string;
  readonly options?: readonly UiQuestionOption[];
  /** 为真且 options 非空时面板追加「以上都不是 · 可在备注中说明（tab）」末项 */
  readonly isOther?: boolean;
  /** 敏感回答标记（面板遮蔽回显；落史保守形不存明文答案） */
  readonly isSecret?: boolean;
}

/**
 * 多问题提问单题答案（R141——07 §4.3 签名块 select 行尾注）。
 */
export interface UiQuestionAnswer {
  readonly answer?: string;
  readonly note?: string;
}

/**
 * 多问题提问整组答案映射（questionId → { answer?, note? }；整组取消或 abort
 * 以空对象 `{}` 保守收场——07 §4.3 撤销面 R141 注）。
 */
export type UiQuestionsResult = Readonly<Record<string, UiQuestionAnswer>>;

/** input 原语选项 */
export interface UiInputOptions extends UiAskOptions {
  /**
   * 应答车占位文（挖掘 29 轮件 4 消费面激活——TUI input-ask 编辑器空稿占位：
   * 透传优先；缺席 = 通道缺省应答占位文。07 §4.3 input 条款「编辑器转应答车」
   * 呈现面的参数位）。
   */
  readonly placeholder?: string;
  /**
   * 调用方声明本问敏感（挖掘 37 轮件 3——04 §7 掩码词条）：true = 答案
   * 掩码入史/入呈现（TUI 应答车点符回显 + answerOf 产出口定长掩形 +
   * 历史册两级不入）；原文照常 resolve 归调用方（调用方自持处置权）。
   * 缺席 = false（普通形——兜底扫描腿仍恒在场，词条旗与扫描腿并集制）。
   */
  readonly sensitive?: boolean;
  /**
   * 可选预填文本（07 §4.3 L406 input 条——2026-12-03 R181 `/rename` 无参预填现名
   * 消费位）：在场即预填应答车（TUI 编辑器换稿为该文本、光标落尾）；缺席 = 零
   * 行为变（既有问询零扰动）。与 placeholder 分立：预填在场时占位文隐去、
   * 清空预填后占位文再现（「留空 = 取消」提示的呈现位——预填在场时通道可自定
   * 占位文）。核透传、后端自判——不支持的后端（SDK / webui / run 面 input 能力
   * 缺席）结构性收不到。
   */
  readonly initialText?: string;
}

/**
 * 通道能力声明（07 §4.3 通道降级规则的判定面）：不支持的原语按
 * 「notify 化」降级（select→input→notify、setWidget→notify）——插件不感知
 * 通道能力差异，降级判定与编舞在核。
 */
export interface UiCapabilities {
  /** 一次性通知（一切通道的最后降级目标——接口上仍声明，装配健全性由核校验） */
  readonly notify: boolean;
  readonly confirm: boolean;
  readonly select: boolean;
  readonly input: boolean;
  /** 多问题提问面板（R141——07 §4.3 第 10 原语位；可选以兼容未实装的既有后端，缺席即不可用） */
  readonly questions?: boolean;
  /** 审批 ask（07 §4.3 提问队列条款——阻塞原语与审批统一入队的第四原语位） */
  readonly approval: boolean;
  readonly setStatus: boolean;
  readonly setWidget: boolean;
}

/**
 * 通道后端接口（通道核的呈现消费面）。TUI 实装 = channels 件内自研 TuiBackend
 * （批 10e 已落）、webui 件同面接入；核经此面驱动一切呈现——阻塞原语多后端并发竞速（04 §9 跨入口竞速
 * 先答先得），败腿经 signal 撤销收场（07 §4.3 撤销面同链）。
 */
export interface UiBackend<TProjection> {
  /** 后端身份（'tui' / 'webui'——日志与调试面，非能力位） */
  readonly id: string;
  readonly capabilities: UiCapabilities;
  /** 观众探针：本后端自报有观众（TUI 恒真 / webui 报在线连接数 > 0——07 §4.3） */
  hasAudience(): boolean;
  /**
   * 一次性通知（level 档通道不识别时向后端自身归一 info）。`hint`（R72——
   * 2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 §4.3 notify 契约加法）：可选
   * 同行尾段提示（TUI 呈现 dim 尾段、超宽随折行）；缺席即不显——其它通道后端
   * （webui / ACP / serve）不消费本位、行为零变。
   */
  notify(message: string, opts?: { level?: NotifyLevel; hint?: string }): void;
  /** 是/否确认（仅 capable 后端被调——缺席面降级判定在核） */
  confirm?(message: string, opts?: UiAskOptions): Promise<boolean>;
  /** 单选（Enter 选定 / Esc 取消收 ''——TUI 原生实装语义） */
  select?(message: string, choices: readonly UiSelectChoice[], opts?: UiAskOptions): Promise<string>;
  /** 自由文本输入 */
  input?(message: string, opts?: UiInputOptions): Promise<string>;
  /** 多问题提问（R141——仅 capable 后端被调；取消或 abort 以 `{}` 保守收场） */
  questions?(questions: readonly UiQuestion[], opts?: UiAskOptions): Promise<UiQuestionsResult>;
  /**
   * 审批 ask（仅 capable 后端被调——呈现形态归后端：TUI 主屏浮层是队首呈现之一）。
   * sessionId 首参 = 会话归属承载位（批 13b-3 随 SDK 通道后端定形——ask 帧信封
   * 必携会话归属；核心面 07 §4.3 `askApproval(sessionId, request)` 本含会话位，
   * 后端面同携）。
   */
  askApproval?(sessionId: string, request: ApprovalAskRequest, opts?: UiAskOptions): Promise<ApprovalAnswer>;
  /** 状态行更新（last-writer-wins——多写者自然覆盖） */
  setStatus?(sessionId: string, status: string): void;
  /** 自定义渲染槽呈现（会话级单槽值由核维护——见 UiCore.setWidget） */
  setWidget?(sessionId: string, node: unknown | null): void;
  /** 活体信封呈现（focused 位由核路由——聚焦全渲染/非聚焦摘要行，形态归后端） */
  onEnvelope?(env: SessionEnvelope, focused: boolean): void;
  /** 重画呈现（焦点切换/初始——载荷 = 投影快照 + 该会话当前 widget 槽值） */
  onRepaint?(sessionId: string, projection: readonly TProjection[], widget: { node: unknown } | null): void;
  /**
   * 收起副屏（07 §4.1 件 8「ask 强制收起（注意力优先级 ask > 回看）：通道
   * ask 入口先收副屏再入提问队列」条款的可选能力面——批 10f-4）。在场即
   * 实现 = 后端自报有副屏可收（TUI = 1049 备屏退出 + 主屏复起）；核 ask
   * 入口扇出本钩。缺席 = 无副屏可收零义务（非 TUI 后端不受影响）。
   */
  collapseAltScreen?(): void;
  /**
   * 开副屏回看器（07 §4.1 件 8 /history 命令的呈现面——命令注册在通道核按
   * ChannelsOptions.history 注入在场判）。载荷 = 全量 durable 正文投影
   * （history() 拉取）；呈现形态归后端（TUI = 1049 副屏整屏回看，同一渲染
   * 管线零第二渲染器）。缺席 = 不支持整屏回看的后端。
   *
   * 第三参（挖掘 36 轮件 8 回溯 fork 批）：用户消息回溯编辑回调——注入在场
   * 才有「e 回溯」键行为（缺席注入律——键无效零行为变，openSessions 的
   * onDelete/onPreview 同族）。回执三态路由归通道核 wrapper（后端只透传锚
   * 与收回执），确认编舞 = 先收屏再回调（/rewind 选定序同构）。
   *
   * 第四参（挖掘 50 轮件 C 'o' 开史）：键面退出复原钩——onExit 双步（收副屏
   * 后触发，'o' 开史路的切换器光标复原）；ask/stop 外部收屏路不经 viewer
   * onExit 不触发（承认丢失——ask 优先级高于复原）。缺席 = onExit 单步现
   * 行为零变。
   */
  openHistory?(
    sessionId: string,
    messages: readonly TProjection[],
    onForkEdit?: (anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>,
    onCloseReopen?: () => void,
  ): void;
  /**
   * 开副屏记忆管理面（06 §7 `/memory` 命令的呈现面——命令注册在通道核按
   * ChannelsOptions.memory 注入在场判；mm 批）。零参形——材料归后端装配
   * 自持（数据不经通道核流转：TuiBackend 经后置 setMemoryScreen 注入位持
   * 有 DAO 窄面/消毒函数/导出闭包，与 openHistory 的载荷经核流转分立）。
   * 返 boolean：true = 已开（支持且有材料）；false = 不支持或缺材料——核
   * 据此走 notify 降级提示（不静默）。缺席 = 不支持管理面的后端。
   */
  openMemory?(): boolean;
  /**
   * 开副屏会话切换器（07 §4.1 R7 批 10k `/sessions` 命令的呈现面——命令
   * 注册在通道核按 ChannelsOptions.sessions 注入在场判，注册面律同
   * openHistory）。载荷 = 会话清单 + 选定回调；选定经通道核闭包走
   * registry.focus() 既有权威路（后端呈现不触焦点态）。返 boolean 同
   * openMemory 律：true = 已开；false = 不支持或已在副屏——核据此 notify
   * 降级提示。缺席 = 不支持切换器的后端。
   */
  openSessions?(
    sessions: readonly UiSessionSummary[],
    onSelect: (sessionId: string) => void,
    totalCount?: number,
    /**
     * 删除回调（05 §2.5 会话删除编排定形注① `/sessions` 面板删除键——注入
     * 在场才有键行为，缺席 = 键无效零行为变）。确认位归呈现件（破坏性动作
     * 必有确认——确认文案明示「含审批记录在内的全部会话史将被删除且不可
     * 恢复」）；回执三态路由归通道核 wrapper（后端只透传）。
     */
    onDelete?: (sessionId: string) => Promise<UiSessionDeleteResult>,
    /**
     * 尾段预览懒加载闭包（挖掘 35 轮 B5——切换器 tab 展开键的数据源：
     * 光标行会话 → 最近对话尾段升序行；注入在场才有展开键行为，缺席 =
     * 键无效零行为变〔onDelete 同律〕）。异步回执归呈现件（面板内缓存 +
     * requestRepaint 请帧——回执不落通道核）。
     */
    onPreview?: (sessionId: string) => Promise<readonly UiSessionPreviewLine[]>,
    /**
     * 开史回调（挖掘 50 轮件 C 'o' 开史——光标行会话完整史两段开合的数据源
     * 闭包：注入在场才有开史键行为（R10 起 ctrl+t），缺席 = 键无效零行为变〔onDelete/
     * onPreview 同律〕）。TUI 实装透传前包装即收形（先收切换器再入回调链
     * ——竞窗结构性消解）。
     */
    onOpenHistory?: (sessionId: string, cursorAt: number) => void,
    /** 光标复原位（挖掘 50 轮件 C——'o' 开史退出复原切换器时重开传入；缺省 0） */
    initialCursor?: number,
    /**
     * 续页拉闭包（挖掘 51 轮件 A——切换器近底自动加载更早的数据源：注入
     * 在场才有分页行为，缺席 = 静态窗零分页〔onDelete 同律〕；只接续页
     * cursor 恒有值——首拉由命令 handler 承担）。异步回执归呈现件（append
     * + requestRepaint 请帧——回执不落通道核）。
     */
    onLoadMore?: (cursor: string) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
    }>,
    /**
     * 首拉续页位（挖掘 51 轮件 A——首拉 nextCursor 直达呈现件：null = 已是
     * 最早页零占位；更名注：第七参已名 initialCursor〔光标复原位〕故此参
     * 定名 moreCursor 防撞）。
     */
    moreCursor?: string | null,
    /**
     * 归档回调（53 轮件 B 归档键〔R10 起 ctrl+a〕——光标行会话归档/恢复位翻的数据源闭包：
     * 注入在场才有键行为，缺席 = 键无效零行为变〔onDelete 同律〕；archive
     * 方向位 true=归档 false=恢复）。免确认就地滤行归呈现件；回执三态路由
     * 归通道核 wrapper（missing → warn notify）。
     */
    onArchive?: (sessionId: string, archive: boolean) => Promise<UiSessionArchiveResult>,
    /**
     * 视图切换闭包（53 轮件 B 立视图两态〔R34 起为工具栏 Status 控件在 onReload 缺席时的回落路〕——active/archived 两视图切换的整页数据
     * 源：注入在场才有切换键行为，缺席 = 键无效零行为变）。回执行集整页替换
     * + nextCursor（token 单形经核包装）+ total（视图域总数——B2 截断披露
     * 「清单与总数同过滤」律的视图化延伸：归档视图头行 N/M 同诚实）归呈现
     * 件（清搜索态 + 光标归零）。
     */
    onSwitchView?: (view: UiSessionListView) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>,
    /**
     * 删除确认预置目标位（2026-12-02 TUI 对标 Codex 批 R11 批注——`/delete`
     * 薄壳直达确认：在场且在清单内时呈现件直接以删除确认视图开屏、锚该会话
     * 〔复用 onDelete 回调与 /sessions d 键同一确认视图——零第二套确认 UI〕；
     * 缺席 = 清单态开屏现行行为零变。目标不在清单 / onDelete 缺席时呈现件
     * 自守卫回落清单态（调用方守卫在通道核 confirmDeleteFocusedSession）。
     */
    confirmTargetId?: string,
    /**
     * 整表重载闭包（R34 工具栏——2026-12-02 TUI 对标 Codex 批 07 §4.1 L220 批注：
     * Filter / Status / Sort 三控件改值后整表重载；R185 起 Filter 严格三态
     * Cwd / Repo / All + 来源过滤独立位）：入参 = 当前查询四元组
     * （scope / view / sort / originScope），回执 = 首页行集 + 续页位（token 单形
     * 经核包装）+ 查询域总数。注入在场 = 四控件齐现且改值生效；缺席 = 工具栏只有
     * Status（回落 onSwitchView 既有路）/ 无 Filter·Sort·来源控件（不虚报——旧装配零行为变）。
     */
    onReload?: (query: UiSessionListQuery) => Promise<{
      rows: readonly UiSessionSummary[];
      nextCursor: string | null;
      total: number;
    }>,
    /**
     * 呈现件初始化位（R185——首拉回执的 Repo 档可用性 + 首拉查询位；缺省 =
     * Repo 不可用 + UI_SESSION_LIST_DEFAULT_QUERY 控件初值）。
     */
    init?: UiSessionPickerInit,
  ): boolean;
  /**
   * 开副屏用量面板（07 §4.1 R7 批 10k `/usage` 命令的呈现面——数据源 =
   * 件 6 同数据源〔message.usage〕但独立聚合：会话全 run 累计分表，非复用
   * 件 6 清账态）。返 boolean 同 openSessions 律。缺席 = 不支持面板的后端。
   */
  openUsage?(sessionId: string, summary: UiUsageSummary): boolean;
  /**
   * 开副屏调用台账（07 §4.1 ZCode TUI 对标批 B3 定形注——`/calls` 命令的
   * 呈现面；三职分立：件 6 = run 级清账态、/usage = 会话全 run 累计分表、
   * /calls = 调用明细台账——聚合与明细分职不互替）。载荷 = fold 尾窗行集
   * （entries 最新在尾）+ 全量计数（totalCount——截断披露位：超窗时头行
   * 注记「N 条（仅显示最近 50）」）；快照档开屏现读（开屏后新调用不进在
   * 场面板，重开重取）。返 boolean 同 openSessions 律：true = 已开；false
   * = 不支持或已在副屏——核据此 notify 降级提示。缺席 = 不支持台账的后端
   * （webui 等——openCalls 缺席 = 不支持，既有 law）。
   */
  openCalls?(sessionId: string, entries: readonly UiCallLedgerEntry[], totalCount?: number): boolean;
  /**
   * 开副屏回退点选择器（2026-09-30 会话管理命令批批3 `/rewind` 无参形的
   * 呈现面——机制/事务真源 05 §5.3 该批翻案笔；命令处理器留 core:checkpoint
   * 插件域，面板载荷经 host deps 注入流转——非通道核注册）。载荷 = manifest
   * 成品行清单（行文本渲染单源 manifestLine——插件域组装，后端零 checkpoint
   * 依赖）+ 两步确认回调组（onPreview 预演对账 / onRestore 确认回退——
   * 选定先收屏再回调，回调内 busy 守卫→restore→adopt 编舞全闭包在插件域）。
   * 返 boolean 同 openSessions 律：true = 已开；false = 不支持或已在副屏
   * ——调用侧 usage 文本兜底（不虚报律）。缺席 = 不支持选择器的后端（serve 形）。
   */
  openRewindPicker?(entries: readonly UiRewindEntry[], actions: UiRewindActions): boolean;
  /**
   * 写系统剪贴板（挖掘 36 轮批 [2] `/copy` 的可选能力面——openMemory 族同款
   * optional method）。回执三态值中立（UiClipboardResult——不携 OSC 52 机制
   * 词，native/SSH 介导后端可同面接入）；回执路由归通道核（任一 written →
   * 成功 info / 余 too-large → 指路 /export / 全 unsupported → 降级 warn）。
   * 尽力语义：写出通道（OSC 52 等）终端支持不可探测、无反馈——「written」
   * 是尽力声明非确定成功（与件 8 选区复制同族已知边界）。缺席 = 不支持
   * 剪贴板复制的后端（webui——实装挂账后补）。
   */
  writeClipboard?(sessionId: string, text: string): UiClipboardResult;
}

/**
 * 剪贴板写回执三态（挖掘 36 轮批 [2]——值中立形，机制词零携带）：
 * written = 已尽力写出 / too-large = 超 64 KiB 帽拒写（指路 /export）/
 * unsupported = 后端无此能力面。
 */
export type UiClipboardResult =
  { readonly status: 'written' } | { readonly status: 'too-large' } | { readonly status: 'unsupported' };

/**
 * `/sessions` 删除回执三态（05 §2.5 会话删除编排定形注②——编排真身 =
 * 会话管理器删除动词：busy 守卫拒删 → 呈现面收口 → 登记拆除 → 物理三删
 * → 授予回收 → 焦点处置）。本类型系呈现契约面的回执形，与编排侧回执结构
 * 同构——contracts 不依赖 conversation 是分层刻意的（RenameSessionResult
 * 自持律同族）。
 */
export type UiSessionDeleteResult =
  { readonly status: 'deleted' } | { readonly status: 'busy' } | { readonly status: 'missing' };

/**
 * `/sessions` 归档回执三态（53 轮件 B——05 §9 archived_at 专列兑现注；归档
 * 纯视图性拍板：无 busy 守卫、位翻非删行）：archived = 已归档 / unarchived
 * = 已恢复（两态按目标态命名）/ missing = id 缺席诚实 miss。编排真身 =
 * persistence 归档位翻（呈现契约面回执形与编排侧回执同构——contracts 不
 * 依赖 persist 是分层刻意的，UiSessionDeleteResult 自持律同族）。
 */
export type UiSessionArchiveResult =
  { readonly status: 'archived' } | { readonly status: 'unarchived' } | { readonly status: 'missing' };

/**
 * `/sessions` 视图两态（53 轮件 B 立两态——R34 起即工具栏 Status 控件值；active=活跃 / archived=已归档；
 * all 不入呈现面：切换器永远处于两视图之一）。
 */
export type UiSessionListView = 'active' | 'archived';

/**
 * `/sessions` 清单排序键（工具栏 Sort 控件值域，07 §4.1 L220）：
 * 'updated' = 最近活动（缺省——既有复合序）/ 'created' = 创建时间。
 */
export type UiSessionSort = 'updated' | 'created';

/**
 * `/sessions` 清单目录过滤档（工具栏 Filter 控件严格三态，07 §4.1 L220）：
 * 'cwd' = 聚焦会话工作区根〔装配侧解析锚——呈现件不持路径〕/ 'repo' = 同 git 仓库
 * 全部 linked worktree 根 IN 谓词〔仅本地仓多 worktree 时出现，←／→ 环行不可用
 * 跳过〕/ 'all' = 放开。缺省 'cwd'（UI_SESSION_LIST_DEFAULT_QUERY 单源）。
 */
export type UiSessionScope = 'cwd' | 'repo' | 'all';

/**
 * `/sessions` 清单来源过滤档（来源过滤独立位——不并入 Filter 控件值域）：
 * 'interactive' = 仅人面来源（origin ∈ conversation / fork / import——trigger /
 * delegation 无头会话不入选）/ 'all' = 全部来源（无头会话可见、保留「子代理」
 * dim 标）。缺省 'interactive'。
 */
export type UiSessionOriginScope = 'interactive' | 'all';

/**
 * `/sessions` 清单查询（工具栏控件 → 数据面的整表重载参数）：scope = 目录过滤三档
 * （UiSessionScope）/ view = 状态（活跃 / 已归档）/ sort = 排序键 /
 * originScope = 来源过滤独立位（可选——缺省按 UI_SESSION_LIST_DEFAULT_QUERY 取
 * 'interactive'）。四者与游标分页域正交——同查询内续页，改值即整表重载（光标归零）。
 */
export interface UiSessionListQuery {
  readonly scope: UiSessionScope;
  readonly view: UiSessionListView;
  readonly sort: UiSessionSort;
  readonly originScope?: UiSessionOriginScope;
}

/**
 * `/sessions` 清单查询缺省（R185——首拉、通道核 token 包装与 SessionPicker 初始
 * 控件态三处同源单源）：目录过滤 'cwd' / 排序 'updated' / 来源 'interactive'。
 * 视图位不入本常量（装配面各自钉——TUI 切换器钉 'active'）。
 */
export const UI_SESSION_LIST_DEFAULT_QUERY: Readonly<
  Required<Pick<UiSessionListQuery, 'scope' | 'sort' | 'originScope'>>
> = Object.freeze({ scope: 'cwd', sort: 'updated', originScope: 'interactive' });

/**
 * `/sessions` 切换器视图密度值域（R174——07 §4.1 L220 / 04 篇 L354 批注）：
 * 'normal' = 两行卡片（缺省）/ 'dense' = 紧凑单行（`› <相对时 pad 12> <标题>`）；
 * 持久化走宿主设置键 `sessionPickerView`，`ctrl+o` 切换。
 */
export const UI_SESSION_PICKER_DENSITY_VALUES = ['normal', 'dense'] as const;

/** `/sessions` 切换器视图密度（值域 = UI_SESSION_PICKER_DENSITY_VALUES） */
export type UiSessionPickerDensity = (typeof UI_SESSION_PICKER_DENSITY_VALUES)[number];

/**
 * `/sessions` 切换器呈现件初始化位（R185 / R174——UiBackend.openSessions 末参；装配
 * 透传首拉回执的 Repo 档可用性、首拉查询、过滤目录锚与视图密度读写位）：
 * - repoFilterAvailable = 同 git 仓库多 linked worktree 时为 true；
 * - initialQuery = 首拉实际使用的查询位（呈现件控件初值与之对齐）；
 * - filterWorkspaceRoot = 当前目录过滤锚（R174 show_cwd 律：单目录过滤时若行目录与
 *   过滤目录相等且非 linked worktree 则省略目录段）；
 * - initialDensity / onDensityChange = 宿主 settings `sessionPickerView` 读写位（R174）。
 */
export interface UiSessionPickerInit {
  readonly repoFilterAvailable?: boolean;
  readonly initialQuery?: Pick<UiSessionListQuery, 'scope' | 'originScope'>;
  readonly filterWorkspaceRoot?: string;
  readonly initialDensity?: UiSessionPickerDensity;
  readonly onDensityChange?: (density: UiSessionPickerDensity) => boolean | Promise<boolean>;
}

/**
 * 回退点选择器条目（批3 `/rewind` 副屏载荷——插件域 manifestLine 成品行）。
 * id = manifest 全形 id（回调锚——preview/restore 直达）；line = 成品行文本
 * （id 短形 + ISO 时刻 + 触发形中文 + 规模——渲染单源复用命令面 list 行，
 * 呈现零重拼）。
 */
export interface UiRewindEntry {
  readonly id: string;
  readonly line: string;
}

/**
 * 回退点预演对账（批3 两步确认段一——previewRewind 的面板呈现形）：三账
 * 计数由面板渲染「恢复 N · 删除 M · 不动 U」行；errorText 在场 = 预演失败/
 * 拒绝（面板只显该行、Enter 不进 restore——诚实拒零误执行）。
 */
export interface UiRewindPreview {
  readonly restoreCount: number;
  readonly deleteCount: number;
  readonly untouchedCount: number;
  readonly errorText?: string;
}

/** 回退点选择器回调组（批3——两步确认的异步数据面，闭包真源在插件域） */
export interface UiRewindActions {
  /** 段一预演（零改动对账——面板 Enter 触发、加载态面板自持） */
  onPreview(id: string): Promise<UiRewindPreview>;
  /** 段二确认回退（面板先收屏再回调——busy 守卫→restore→adopt→回执 notify 全闭包内） */
  onRestore(id: string): Promise<void>;
}

/**
 * 回看器用户消息回溯锚（挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork）。
 * seq = 所选 user/message 事件 seq（fork 边界 = beforeSeq−1 含位）；text =
 * 纯文本块直拼原文（图附件不进锚——诚实缺席不造假占位）。判据单源 =
 * transcript forkEditAnchorsOf（rendersAsUserBlock 同集过滤）。
 */
export interface UiForkEditAnchor {
  readonly seq: number;
  readonly text: string;
}

/**
 * fork 前置执行回执（注入位 ChannelsOptions.forkBeforeMessage 的返回形——
 * 通道核 wrapper 据此路由 notify/focus）。forked 携新会话 id（血缘呈现位）；
 * vetoed = 钩子否决（warn 面）；error 携折面消息（洪水闸/封印位 throw——
 * foldErrorText 单源）。contracts 不依赖 conversation 系分层刻意
 * （UiSessionDeleteResult 自持律同族）。
 */
export type UiForkBeforeMessageResult =
  | { readonly status: 'forked'; readonly sessionId: string }
  | { readonly status: 'vetoed' }
  | { readonly status: 'error'; readonly message: string };

/**
 * 回看器回溯编辑回执（openHistory 第三参的返回形——通道核 wrapper 三态
 * 路由后的终态面：forked 已切焦成功；failed = vetoed/error 合并终态〔notify
 * 已由 wrapper 发出，呈现层零动作〕）。
 */
export type UiForkEditReceipt =
  { readonly status: 'forked'; readonly sessionId: string } | { readonly status: 'failed' };

/**
 * 会话清单条目（R7 批 10k `/sessions` 副屏切换器载荷——通道核拉取注入
 * 数据源的产物形；装配从 SessionRow 映射）。
 */
export interface UiSessionSummary {
  readonly id: string;
  /**
   * 会话标题（在场即显示，缺席如实缺段）。值位语义（05 §9 v13 分家）：显式题
   * 优先（headless 起源传入 / 人面 updateSessionTitle），否则首条真用户输入
   * （source ∈ user/channel:*）的 200 字符截断快照物化——首条用户消息截断的
   * 契约承诺由 persist 写路物化兑现（firstQuestionSummaryOf → 专列
   * first_question_summary）；装配层合并单源 = sessionDisplayTitleOf
   * （title ?? 专列——八装配位一律经此，禁各自手写）。
   */
  readonly title?: string;
  /** 工作区根（显示用——R174 全路径 home 相对形；show_cwd 律按需省略） */
  readonly workspaceRoot?: string;
  /** 创建时间（epoch ms——R174：Sort=created 日期列与展开详情块 Created 行数据源；store 已 SELECT 透传；缺席回落 updatedAt） */
  readonly createdAt?: number;
  /** 最近活动时间（epoch ms） */
  readonly updatedAt: number;
  /** 现行 git 分支名（R174：清单拉取时按 workspaceRoot 现读 readGitHead.branch；非 git / detached / 缺席 → undefined，呈现斜体 no branch） */
  readonly branch?: string;
  /** 活跃位（当前进程内有 driver 在场——行级标记显示用） */
  readonly active: boolean;
  /**
   * 损坏降级位（R175 sessions-082——07 §4.1 L306 批注）：读取会话遇 loadSession
   * 终态错（PERSIST_DATA_CORRUPT）时置位——清单行加 dim「已损坏」标、不从清单移除；
   * 瞬时错不置位。
   */
  readonly corrupted?: boolean;
  /**
   * 会话来源（R36 受控子代理会话只读——2026-12-02 TUI 对标 Codex 批 07 §4.1 L340
   * 批注；装配自 SessionRow.origin 映射，缺席 = 旧装配 / 不披露来源）。呈现消费：
   * 委派来源（'delegation'）与 trigger 无头会话在清单行加「子代理」dim 标；委派
   * 来源会话在子代理任务仍在运行时为只读态（提交类动作前核来源与运行态——
   * 判据位在 TUI 提交路由，非本契约）。
   */
  readonly origin?: SessionOrigin;
  /**
   * 血缘父会话 id（07 §4.1 L220 R187——分叉会话行后缀数据位：`origin === 'fork'`
   * 且本位在场，切换器行左段后缀 dim `⟲ 分叉自 <父短id>`）。装配自 SessionRow
   * .parentId 映射；缺席 = 非分叉会话 / 旧装配（后缀不画）。
   */
  readonly parentId?: string;
}

/**
 * 会话尾段预览行（挖掘 35 轮 B5 `/sessions` 切换器尾段预览载荷）：
 * 光标行会话最近对话的懒加载产物（升序旧→新；尾段 6 条帽归呈现层、
 * 载荷钳制〔单行化+200 字素帽〕归装配侧——text 到面板已单行）。
 */
export interface UiSessionPreviewLine {
  /** 说话人（user 行 `› ` 前缀 / assistant 行缩进对齐——呈现层词汇） */
  readonly speaker: 'user' | 'assistant';
  /** 单行正文（首行截断形——折行/控制字已折） */
  readonly text: string;
}

/**
 * 按模型分表行（挖掘 44 轮件 A——/usage 面板「按模型」分段载荷）：与
 * UiUsageSummary 四分表同源同口径（同批 assistant/message 事件、同一
 * isUsageShape 门），仅按 provider/model 实录键分组——Σ 各桶恒等汇总位
 * （对账恒等式）。model = 分组键：provider+model 双在场且皆非空串拼
 * 'provider/model' 全形、仅 model 非空串半形原样、实录缺席 = '' 残键
 * （呈现层词「未标识」——codex "Other" 残桶同义）。
 */
export interface UiUsageModelRow {
  /** 分组键（provider/model 全形 | model 半形 | '' 残键） */
  readonly model: string;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly totalTokens: number;
}

/**
 * 会话用量汇总（R7 批 10k `/usage` 副屏面板载荷）：会话全 run 累计
 * （token 四分表 + 合计 + 货币），与件 6 run 级清账态分职不互替。
 */
export interface UiUsageSummary {
  /** turn 数（turn/end 计数——含中止/错误收场） */
  readonly turns: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly totalTokens: number;
  /** 累计货币额（cost 在场才累） */
  readonly cost: number;
  /** 币种（首见定着；null = 无 cost 上报） */
  readonly currency: string | null;
  /**
   * 按模型分表（挖掘 44 轮件 A——可选带出形：≥1 入账事件才带、零事件
   * 不带〔缺席不带律〕；与四分表同源同口径，排序 = totalTokens 降序、
   * 键升序）
   */
  readonly byModel?: readonly UiUsageModelRow[];
}

/**
 * 台账行状态键（07 §4.1 ZCode TUI 对标批 B3 定形注——stopReason 五终值
 * 闭集原样透传）：用户面词族（完成/调工具/截断/失败/中止）的分档映射归
 * 呈现层（TUI CallsViewer），数据层零翻译。
 */
export type UiCallStatus = 'stop' | 'toolUse' | 'length' | 'error' | 'aborted';

/**
 * 调用台账行（07 §4.1 ZCode TUI 对标批 B3 `/calls` 副屏载荷——行两类同型，
 * source 判别）：①主对话轮行（conversation——源 = assistant/message 事件，
 * 含被遮蔽 retry 形）；②单发路行（oneshot——源 = 归因本会话的 llm/usage
 * 事件，run: 桥接条目已去重）。字段缺席 = durable 无此事实（呈现诚实缺席
 * 不冒充——如主路无 per-request 耗时位）。conversation 侧 foldCallLedger
 * 产物 CallLogEntry 的结构兼容真源形（同形直传零映射层——装配透传）。
 */
export interface UiCallLedgerEntry {
  /** 行来源：conversation = 主对话轮行；oneshot = 单发路行 */
  readonly source: 'conversation' | 'oneshot';
  /** 时刻（信封 time 毫秒） */
  readonly time: number;
  /** 信封 seq（两路行并序锚） */
  readonly seq: number;
  /** 模型（provider+model 响应实录全形；实录缺席不带——不冒充请求标识） */
  readonly model?: string;
  /** 状态（主路 = stopReason 五终值透传；单发路 = 'stop'——成功路才落账） */
  readonly status?: UiCallStatus;
  /** 失败短因（stopReason=error 携带——失败行呈现位） */
  readonly errorMessage?: string;
  /** 尝试序号（前位 llm/retry(scheduled) 推继 attempt+1；缺省 1 = 首试） */
  readonly attempt: number;
  /** 重试帽（配对 llm/retry 的 maxAttempts 在场才带） */
  readonly maxAttempts?: number;
  /** tokens（主路 = usage.totalTokens 累计口径含缓存桶；单发路 = 四桶合计） */
  readonly tokens?: number;
  /** 耗时毫秒（单发路在场必带；主路 durable 无 per-request 位——诚实缺席不带） */
  readonly elapsedMs?: number;
  /** 归因前缀（单发路 callId 冒号前段——probe 等调用位宽容透传） */
  readonly attribution?: string;
}

/**
 * 调用台账折叠产物（07 §4.1 ZCode TUI 对标批 B3——`/calls` 注入载荷）：
 * 尾窗行集（帽 50——呈现面只持尾窗）+ 全量计数（截断披露真源，帽内恒 =
 * entries.length）。conversation 侧 CallLedger 的结构兼容真源形。
 */
export interface UiCallLedger {
  /** 尾窗行集（seq 升序——呈现层自定新旧序〔最新在前〕） */
  readonly entries: readonly UiCallLedgerEntry[];
  /** 全量行数（截断披露位——超帽行「N 条（仅显示最近 50）」） */
  readonly total: number;
}

/* ---------------- 插件工具渲染器契约（归位 contracts——插件侧可达） ---------------- */

/** 工具渲染段（一行内的着色原子，tone 缺省取中性前景）。 */
export interface RendererSegment {
  readonly text: string;
  readonly tone?: 'text' | 'accent' | 'error' | 'success' | 'secondary';
}

/** 工具渲染行（段序列，空数组表示空行）。 */
export type RendererLine = readonly RendererSegment[];

/** 在飞期工具渲染载荷（工具调用名、编号与参数快照）。 */
export interface ToolRenderCallInput {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly arguments: unknown;
}

/** 定稿期工具渲染载荷（工具调用参数与结果事实）。 */
export interface ToolRenderResultInput {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly arguments: unknown;
  readonly content: unknown;
  readonly isError: boolean;
  readonly aborted: boolean;
}

/** 插件工具卡头建议位（供插件声明动词与目标参数名，由宿主渲染卡头与进度行，终态与中止分档仍归宿主裁决）。 */
export interface ToolRendererFace {
  /** 呈现动作动词（如「打开」「检索」；空白串视为未声明回落宿主形） */
  readonly verb: string;
  /** 可选目标参数键名（从 toolCall.arguments 中提取字符串值呈现） */
  readonly targetArg?: string;
}

/** 插件工具渲染器（支持可选卡头建议位、在飞渲染钩子与定稿渲染钩子）。 */
export interface ToolRenderer {
  /** 可选卡头与进度行动词／目标参数建议位（终态与中止分档仍归宿主裁决） */
  readonly face?: ToolRendererFace;
  /** 在飞期快照调用（用于工具进度面板行） */
  renderCall?(call: ToolRenderCallInput): readonly RendererLine[];
  /** 定稿期调用（用于工具卡卡体；返回 null 表示显式让位由宿主缺省接管） */
  renderResult?(result: ToolRenderResultInput): readonly RendererLine[] | null;
}
