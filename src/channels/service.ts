/**
 * channels 件聚合工厂（L4 宿主固定件——02 篇席 10；批 10a 通道核）。
 *
 * 组合四件：SessionChannels（多会话注册/焦点/重画）+ CommandRegistry（命令面）
 * + UiCore（七原语分发核）+ AskQueue（提问队列）。后端（UiBackend）经
 * addBackend 注入——TUI 实装批接线 pi-tui、webui 件同面接入；核零 pi-tui
 * import（件分两面定形——07 §4.1 channels 纵切批注记）。
 *
 * host 装配序（批 12）：createChannels → addBackend(tui) → registerSession/
 * focus（TUI 启动会话策略——07 §5）→ conversation 侧 per-run sink 汇入 emit。
 */

import type {
  ApprovalAnswer,
  ApprovalAskRequest,
  AskKind,
  ChannelsOptions,
  CommandHandler,
  CommandRegisterOptions,
  CommandSpec,
  NotifyLevel,
  SessionEnvelope,
  UiAskOptions,
  UiBackend,
  UiForkEditAnchor,
  UiForkEditReceipt,
  UiInputOptions,
  UiQuestion,
  UiQuestionsResult,
  UiSelectChoice,
  UiSessionDeleteResult,
  UiSessionArchiveResult,
  UiSessionListQuery,
  UiSessionListView,
  UiSessionOriginScope,
  UiSessionPickerInit,
  UiSessionScope,
  UiSessionSummary,
} from './types.js';
import { resolve } from 'node:path';
import { BaseError, UI_SESSION_LIST_DEFAULT_QUERY } from '../contracts/index.js';
import { CommandRegistry } from './commands.js';
import { AskQueue } from './ask-queue.js';
import { UiCore } from './ui-core.js';
import { SessionChannels } from './registry.js';
import type { Disposer } from '../context/index.js';

/** channels 通道核服务面（核级 API 一律显式 sessionId——ctx 级包装归 host 批） */
export interface ChannelsService<TProjection> {
  /** 命令面（注册/查询/解析/分发——后写胜出） */
  readonly commands: CommandRegistry;

  /** 后端管理（多后端扇出：notify 恒扇出、阻塞原语竞速、信封路由——宿主域装配独占） */
  addBackend(backend: UiBackend<TProjection>): void;
  removeBackend(id: string): void;
  /**
   * 插件域后端注册（03 §2.7 后端 id 分域律——U3 批 U3-3）：同 id 后写胜出
   * （upsert 原位顶替，扇出序稳定）；撞宿主域 id 拒 `CHANNEL_BACKEND_RESERVED`
   * （宿主后端结构性不可顶替——07 §4 兜底通道恒在场条款的执法承载）。
   * 返回 disposer 三律②——仅当仍是本后端时摘除（同 id 后写顶替后旧
   * disposer 调用为无操作）。与 addBackend 分域分立：插件面无 removeBackend，
   * 摘除只经 disposer。
   */
  registerPluginBackend(backend: UiBackend<never>): Disposer;
  /** 插件域在册后端 id 清单（所有权读面——观测/测试；宿主域 id 装配侧自明） */
  listPluginBackendIds(): readonly string[];

  /** 会话管理（unregisterSession 联动提问队列收口 + widget 槽清空） */
  registerSession(sessionId: string): void;
  unregisterSession(sessionId: string): void;
  /**
   * 呈现管理集成员探针——非会话活性真源（07 §4.3 锚时效活集真源批）：本集
   * 是 TUI 呈现路由位（聚焦全渲染/非聚焦摘要行判定源），活性判定单源 =
   * SessionManager.isLive（会话管理器活集）。消费面 = 呈现编排；ctx.ui
   * 锚时效受理门不得消费本位（serve/webui/SDK 活会话结构性不在册——
   * registerSession 生产位全 TUI 路径）。
   */
  hasSession(sessionId: string): boolean;
  /** 焦点切换（清屏重画——拉投影经装配注入回调） */
  focus(sessionId: string): Promise<void>;
  /**
   * 命令完成尾强制重画（07 §4.1 ZCode TUI 对标批 B2 定形注挂账销账）：
   * 投影已变想即时可见的消费位调用（/compact 成功档、排队兑现档）——
   * 聚焦者清屏重画，非聚焦/焦点空悬 no-op（守卫归核双检——「投影已变
   * 想即时可见」的通用公开位，不散守卫到各调用点）。
   */
  refresh(sessionId: string): Promise<void>;
  isFocused(sessionId: string): boolean;
  /** 当前聚焦会话（null = 焦点空悬） */
  readonly focusedId: string | null;
  /**
   * 曾有焦点位（挖掘 27 轮 [10] headless 焦点误判防线）：focus 首调置位
   * 永不清——消费位区分「从未聚焦」（headless 常态）与「聚焦后被注销」
   * 须读本位，不能从 focusedId===null 反推「刚被清」。
   */
  readonly hasEverFocused: boolean;

  /** 活体信封分流入口（conversation 驱动侧 per-run sink 汇入处——按聚焦位路由扇出） */
  emit(env: SessionEnvelope): void;

  // ---- ui 七原语（07 §4.3——核级 per-session 形） ----
  /** 一次性通知（opts 透传契约面 UiBackend.notify 全形——R72 `hint?` 加法随契约） */
  notify(sessionId: string, message: string, opts?: { level?: NotifyLevel; hint?: string }): void;
  confirm(sessionId: string, message: string, opts?: UiAskOptions): Promise<boolean>;
  select(sessionId: string, message: string, choices: readonly UiSelectChoice[], opts?: UiAskOptions): Promise<string>;
  input(sessionId: string, message: string, opts?: UiInputOptions): Promise<string>;
  /** 多问题提问（R141——07 §4.3 第 10 原语位；与阻塞三件同队同收口律） */
  questions(sessionId: string, questions: readonly UiQuestion[], opts?: UiAskOptions): Promise<UiQuestionsResult>;
  /** 审批 ask（07 §4.3 提问队列条款——与阻塞三件同队；safety 侧经装配桥接） */
  askApproval(sessionId: string, request: ApprovalAskRequest, opts?: UiAskOptions): Promise<ApprovalAnswer>;
  setStatus(sessionId: string, status: string): void;
  setWidget(sessionId: string, node: unknown | null): void;
  hasAudience(): boolean;
  /** 是否存在支持多问题提问面板的后端（R141——工具层 fail-closed 判据） */
  hasQuestionsBackend(): boolean;
  /** 提问队列观察面（诊断/测试） */
  pendingAsks(sessionId: string): readonly AskKind[];

  // ---- 命令面便捷透传（ctx.channels.registerCommand 同形——host 装配侧直挂） ----
  /**
   * 命令注册（03 §2.2 registerCommand 条 R27 批注——第四位 options 三新位
   * aliases / hidden / availableDuringTask，皆可选有缺省；前三位不动）。
   */
  registerCommand(
    name: string,
    handler: CommandHandler,
    description?: string,
    options?: CommandRegisterOptions,
  ): Disposer;
  dispatchCommand(input: string, sessionId?: string): Promise<boolean>;
  listCommands(): readonly CommandSpec[];
  /**
   * 按名查册（主名或别名可中——返主名条目；未注册返 undefined）。同步读面：
   * TUI 提交路由的未识别命令判定（R06）与任务门判据位（R27）消费——执法位
   * 在 TUI 后端提交路由、不在 dispatch（CLI / webui 面暂不执法）。
   */
  getCommand(name: string): CommandSpec | undefined;
  /**
   * 开会话切换器并预置删除确认、锚当前聚焦会话（07 §4.1 R11 批注——`/delete`
   * 薄壳的编排复用位：复用 /sessions 的确认视图与删除回调 wrapper，零第二套
   * 确认 UI；/sessions d 键保留）。回执路由归核：注入缺席 / 焦点空悬 / 聚焦
   * 会话不在清单（零事件会话无库行）/ 后端未开 → warn 诚实提示、返 false。
   */
  confirmDeleteFocusedSession(): Promise<boolean>;
}

/** 未知异常折用户面串（与 checkpoint 命令面折面同形）：BaseError 码直呈
 * （用户可引用错误码——wf_db273e73 seam-P2 修前红：Error 腿只折 message 丢码），
 * 其余 Error 走 message（免 String 的「Error: 」前缀噪音），裸值保底 String。
 *
 * **单源导出**（wf_3c8b00b8 组α）：tui-backend 命令异常两 catch、tui-entry
 * /new focus 拒绝位、core-plugins onRestore 双保险四写位与 channels.test 真形
 * 锁全归本源（689e5ba 立规——用户面折面禁裸 String）；经 index.ts 公开面
 * 再导出供 host 域消费（跨模块只走公开面三名）。 */
export function foldErrorText(err: unknown): string {
  if (err instanceof BaseError) {
    // 码单写律（07 §4.1 V-0 注⑤）：前缀码 XOR 消息内码——message 已内嵌码形
    // （`[码]` 或 `码：`/`码:` 前缀位）则不再前缀，双写禁（`码：[码] …` 病灶）。
    // 判据锚**前缀位**非全文含（中段引用他码不误判）。
    if (
      err.message.startsWith(`[${err.code}]`) ||
      err.message.startsWith(`${err.code}：`) ||
      err.message.startsWith(`${err.code}:`)
    ) {
      return err.message;
    }
    return `${err.code}：${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/** 通道核工厂（投影类型 TProjection 由装配侧钉——不 import session 的边表执法） */
export function createChannels<TProjection>(opts: ChannelsOptions<TProjection> = {}): ChannelsService<TProjection> {
  const backends: UiBackend<TProjection>[] = [];
  // 插件域后端集合（03 §2.7 分域律——U3 批 U3-3）：upsert/撞名/disposer 全只
  // 在本域内匹配，宿主域结构性不可及。插件实装形 = UiBackend<never>——投影
  // 泛型宿主装配钉入，插件后端走信封驱动呈现、不参与投影重画（03 §2.2
  // registerUiBackend 定形注记；SDK/webui 后端同形先例）
  const pluginBackends: UiBackend<never>[] = [];
  // 全量扇出视图（宿主域在前、插件域在后——注册序内稳定）：插件域 never 形
  // 经方法双变结构兼容并入 TProjection 序列（onRepaint 等均方法语法声明）；
  // UiCore 持 never 形以保自身非泛型——边界处 as（单域时代同洞）
  const allBackends = (): readonly UiBackend<TProjection>[] => [...backends, ...pluginBackends];
  const backendsForCore = () => allBackends() as readonly UiBackend<never>[];

  const askQueue = new AskQueue();
  // 第 4 参 askSettledSink（挖掘 36 轮 [2]——07 §4.1 问答落史行收场单汇点穿线）
  // 第 5 参 sensitiveValues（挖掘 37 轮件 3——answerOf 掩码值基腿源穿线）
  const uiCore = new UiCore(
    backendsForCore,
    askQueue,
    opts.onApprovalAlways,
    opts.askSettledSink,
    opts.sensitiveValues,
  );
  const commands = new CommandRegistry();
  const registry = new SessionChannels<TProjection>(opts.fetchProjection, (sessionId, projection) => {
    // repaint 扇出：带上该会话当前 widget 槽值（07 §4.3 单槽重放）——双域合流
    const widget = uiCore.widgetOf(sessionId);
    for (const b of allBackends()) b.onRepaint?.(sessionId, projection, widget);
  });

  // 件 8 /history 注册面（07 §4.1 条款：history() 注入在场即注册、缺席不注册
  // 不虚报——真源 = 聚焦会话 → 拉全量 durable 正文投影 → 扇出后端 openHistory；
  // 生产数据源接线归批 12 host 装配）
  // 〔挖掘 36 轮件 8 回溯 fork 批——session-rewind-fork：扇出追第三参回溯回调
  // （forkBeforeMessage 注入在场才铸，缺席 = undefined——缺席注入律；/history
  // 注册面仍只系 history 注入在场）。回执三态路由归核：forked → 切焦新会话
  // （registry.focus 既有权威路——切焦不打断，/resume 律同引）后透传回执；
  // vetoed → warn（钩子否决）；error/异常 → error（foldErrorText 折面）折
  // failed——异步异常就地折 notify 不直穿（直穿沿 viewer→alt-screen→engine
  // 成 uncaughtException 杀整个 TUI，selectSession 同律）〕
  if (opts.history !== undefined) {
    const fetchHistory = opts.history;
    commands.register(
      'history',
      async () => {
        const sessionId = registry.focusedId;
        if (sessionId === null) return; // 焦点空悬——无回看对象（静默返回不虚报）
        const messages = await fetchHistory(sessionId);
        // 回溯回调铸造（每次开屏一份——闭包钉该会话 id，快照档回看期内焦点
        // 变更不漂移边界语义）
        const forkBefore = opts.forkBeforeMessage;
        const onForkEdit: ((anchor: UiForkEditAnchor) => Promise<UiForkEditReceipt>) | undefined =
          forkBefore === undefined
            ? undefined
            : (anchor) =>
                // 副屏回调是用户面不是异常面：reject 就地折 error notify + failed
                // 回执（用户可重试），不直穿杀 TUI
                forkBefore(sessionId, anchor.seq)
                  .then(async (result): Promise<UiForkEditReceipt> => {
                    if (result.status === 'vetoed') {
                      uiCore.notify('回溯被会话钩子否决（session_before_fork）', { level: 'warn' });
                      return { status: 'failed' };
                    }
                    if (result.status === 'error') {
                      uiCore.notify(`回溯失败：${result.message}`, { level: 'error' });
                      return { status: 'failed' };
                    }
                    // forked → 切焦新会话（不打断在飞 run）；切焦失败折 failed
                    try {
                      await registry.focus(result.sessionId);
                    } catch (err) {
                      uiCore.notify(`切换会话失败：${foldErrorText(err)}`, { level: 'error' });
                      return { status: 'failed' };
                    }
                    return { status: 'forked', sessionId: result.sessionId };
                  })
                  .catch((err: unknown): UiForkEditReceipt => {
                    uiCore.notify(`回溯失败：${foldErrorText(err)}`, { level: 'error' });
                    return { status: 'failed' };
                  });
        for (const b of allBackends()) b.openHistory?.(sessionId, messages, onForkEdit);
      },
      '全屏回看会话历史',
    );
  }

  // /memory 注册面（06 §7 形态定形注①——memory 注入在场即注册、缺席不注册
  // 不虚报；同 /history 注册面律）：管理面是全局面无会话归属，扇出后端
  // openMemory（零参——材料后端自持）；全体 falsy（后端不支持或件缺席）时
  // notify 降级提示（warn 档——不静默假装已开）；无观众后端时静默返回
  // （notify 扇出无人接帧——与焦点空悬同族的不虚报位）
  if (opts.memory !== undefined) {
    commands.register(
      'memory',
      async () => {
        let opened = false;
        for (const b of allBackends()) {
          if (b.openMemory?.() === true) opened = true; // 任一后端已开即成功（先开胜出）
        }
        if (!opened) {
          // notify 非阻塞不分会话呈现位（service.notify 同律——uiCore 直扇出）
          uiCore.notify('当前界面不支持记忆管理页（或 memory 插件未安装）', { level: 'warn' });
        }
      },
      '记忆管理页（冻结/忘掉/恢复/导出）',
      // 任务门位（2026-12-02 TUI 对标 Codex 批 R27——07 L288 映射 /memory ↔
      // Memories 取 false）：执法位在 TUI 提交路由（注册面只承载位）
      { availableDuringTask: false },
    );
  }

  // /sessions 注册面（07 §4.1 R7 批 10k——sessions 注入在场即注册、缺席不
  // 注册不虚报；注册面律同 /history）：真源 = 拉会话清单 → 扇出后端
  // openSessions（返 boolean——任一 true 即成功）；选定回调核内铸 =
  // registry.focus() 既有权威路（未注册会话 focus 视同注册——焦点即活跃
  // 声明）；全体 falsy 时 notify 降级提示（不静默）
  // 〔2026-09-30 会话管理命令批批2选定回调升级：resumeSession 注入在场时
  // 选定回调 = open+focus（选定即续接可写——submitText 未开会话返
  // undefined 的「理论不达」防御位补上机器路；open 幂等使已开会话零成本
  // 直达）；注入缺席保持纯 focus 查看器（零行为变）〕
  // 〔2026-12-02 TUI 对标 Codex 批 R11 批注——/delete 薄壳的编排复用位：开屏体
  // 自 /sessions handler 提取为 openSessionsPicker（同一闭包族——选定回调 /
  // 删除回调 wrapper / 续页 / 视图切换 / 开史复原全复用，零第二套确认 UI）；
  // /sessions 命令走无参形（清单态），confirmDeleteFocusedSession 走带
  // confirmTargetId 形（呈现件预置确认视图锚聚焦会话）。注入缺席 = 缺席不
  // 虚报（confirmDeleteFocusedSession 的 deleteSession 守卫在方法体内）〕
  let openSessionsPicker: ((confirmTargetId?: string) => Promise<boolean>) | undefined;
  if (opts.sessions !== undefined) {
    const fetchSessions = opts.sessions;
    // ── cursor token 单形（53 轮件 B）`v:<view>:<storeCursor>`：所有
    // openSessions 出参 cursor 服务层包装、onLoadMore/onSwitchView 剥标记
    // 还原 (view, storeCursor) 再真拉——服务层无态，reopen/'o' 复原位重发
    // 只携包装形（视图信息随 token 自持），跨视图续页竞窗结构性免疫。坏形
    // 宽容回落 active 原样透传（store 侧 decode 坏令牌自有 fail-loud）。
    // R34 / R185 扩形（07 §4.1 L220 批注）：
    // `v:<view>:<scope>:<sort>:<originScope>:<storeCursor>`——查询四元组随 token 自持
    // （scope ∈ cwd/repo/all，sort ∈ updated/created，originScope ∈ interactive/all，
    // 均闭集无冒号）；兼容旧 4 段形 `v:<view>:<scope>:<sort>:<storeCursor>`（补缺省
    // originScope 'interactive'）与更早 3 段形 `v:<view>:<storeCursor>`（补缺省查询）。
    type CursorQuery = Required<Pick<UiSessionListQuery, 'scope' | 'sort' | 'originScope'>>;
    const DEFAULT_QUERY: CursorQuery = UI_SESSION_LIST_DEFAULT_QUERY;
    const isScope = (s: string): s is UiSessionScope => s === 'cwd' || s === 'repo' || s === 'all';
    const isOriginScope = (s: string): s is UiSessionOriginScope => s === 'interactive' || s === 'all';
    const normalizeQuery = (query: Pick<UiSessionListQuery, 'scope' | 'sort' | 'originScope'>): CursorQuery => ({
      scope: query.scope,
      sort: query.sort,
      originScope: query.originScope ?? DEFAULT_QUERY.originScope,
    });
    const wrapCursor = (view: 'active' | 'archived', query: CursorQuery, storeCursor: string | null): string | null =>
      storeCursor === null ? null : `v:${view}:${query.scope}:${query.sort}:${query.originScope}:${storeCursor}`;
    const unwrapCursor = (
      wrapped: string,
    ): { view: 'active' | 'archived'; query: CursorQuery; storeCursor: string } => {
      if (!wrapped.startsWith('v:')) return { view: 'active', query: DEFAULT_QUERY, storeCursor: wrapped };
      const segments = wrapped.slice(2).split(':');
      const view = segments[0] ?? '';
      if (view !== 'active' && view !== 'archived')
        return { view: 'active', query: DEFAULT_QUERY, storeCursor: wrapped };
      const scope = segments[1] ?? '';
      const sort = segments[2] ?? '';
      if (isScope(scope) && (sort === 'updated' || sort === 'created')) {
        const fourth = segments[3] ?? '';
        if (isOriginScope(fourth)) {
          return {
            view,
            query: { scope, sort, originScope: fourth },
            storeCursor: segments.slice(4).join(':'), // storeCursor 自持 `<ts>:<id>`——余段重拼
          };
        }
        // 兼容旧 4 段形 `v:<view>:<scope>:<sort>:<storeCursor>`
        return {
          view,
          query: { scope, sort, originScope: DEFAULT_QUERY.originScope },
          storeCursor: segments.slice(3).join(':'),
        };
      }
      // 旧形 `v:<view>:<storeCursor>`——storeCursor 自 updatedAt:id 形（含冒号）
      return { view, query: DEFAULT_QUERY, storeCursor: segments.slice(1).join(':') };
    };
    // 删除回调 wrapper（05 §2.5 会话删除编排定形注①——deleteSession 注入在场
    // 即接 picker 删除键回调，缺席 = undefined 键无效零行为变）：回执三态路由
    // 归核——deleted 成功回执 / busy warn 指路等待或先打断 / missing warn
    // 诚实拒；异常就地折 error notify 不直穿（直穿沿 picker onDelete 链成
    // uncaughtException 杀 TUI——selectSession 同律），回执面折非 deleted 值
    // （联合回执无 error 档——notify 已承载因，回执只需「未删」事实）
    const deleteSession = opts.deleteSession;
    const deleteSessionWithReceipt =
      deleteSession !== undefined
        ? (sessionId: string): Promise<UiSessionDeleteResult> =>
            deleteSession(sessionId).then(
              (result) => {
                if (result.status === 'deleted') {
                  uiCore.notify(`已删除会话：${sessionId}`);
                } else if (result.status === 'busy') {
                  uiCore.notify(`会话正在运行——等待完成或先打断后再删（${sessionId}）`, { level: 'warn' });
                } else {
                  uiCore.notify(`会话不存在：${sessionId}`, { level: 'warn' });
                }
                return result; // 回执原样透传（picker 消费——busy/missing 留确认视图）
              },
              (err: unknown) => {
                uiCore.notify(`删除失败：${foldErrorText(err)}`, { level: 'error' });
                return { status: 'missing' };
              },
            )
        : undefined;
    // 归档回调 wrapper（53 轮件 B——archiveSession 注入在场即接 picker 'a'
    // 键回调，缺席 = undefined 键无效零行为变；回执路由律同 onDelete）：
    // archived/unarchived 静默（成功不噪音——就地滤行归呈现件），missing
    // warn 诚实拒；异常就地折 error notify（直穿同律杀 TUI）
    const archiveSession = opts.archiveSession;
    const archiveWithReceipt =
      archiveSession !== undefined
        ? (sessionId: string, archive: boolean): Promise<UiSessionArchiveResult> =>
            archiveSession(sessionId, archive).then(
              (result) => {
                if (result.status === 'missing') {
                  uiCore.notify(`会话不存在：${sessionId}`, { level: 'warn' });
                }
                return result; // 回执原样透传（picker 消费——missing 留行不滤）
              },
              (err: unknown) => {
                uiCore.notify(`归档失败：${foldErrorText(err)}`, { level: 'error' });
                return { status: 'missing' };
              },
            )
        : undefined;
    // 开屏体（/sessions 命令与 R11 /delete 薄壳两消费位单源）：confirmTargetId
    // 在场 = 呈现件预置删除确认视图锚该会话（聚焦会话不在首拉清单 → 诚实拒
    // 不开屏——零事件会话无库行，静默落到清单态是虚报形）；返是否已开
    openSessionsPicker = async (confirmTargetId?: string): Promise<boolean> => {
      // 首拉（挖掘 51 轮件 A 分页形 + R185 缺省查询单源）：
      // - 常规 /sessions：走 DEFAULT_QUERY（scope 'cwd' / sort 'updated' / originScope 'interactive'），
      //   与 SessionPicker 控件初值同源；
      // - /delete 薄壳（confirmTargetId 在场）：不加目录与来源过滤（放行已切焦的跨工作区或
      //   delegation / trigger 聚焦会话，避免删当前会话被缺省过滤错拒），并通过 pickerInit.initialQuery
      //   告知呈现件，取消确认回清单后工具栏如实显示。
      const initialQuery: CursorQuery =
        confirmTargetId !== undefined ? { scope: 'all', sort: 'updated', originScope: 'all' } : DEFAULT_QUERY;
      const first = await fetchSessions(undefined, 'active', initialQuery);
      const sessions = first.rows;
      // 已知会话摘要索引（Wave 2 二轮冷读 #3——首拉 + onReload / onLoadMore / onSwitchView 回包持续合入）：
      // R185 缺省首拉只含当前 cwd 会话，切 All / Repo 或续页后选跨工作区会话时若只查静态快照 `sessions`，
      // 跨工作区切焦告知（39 轮件 III）会 100% 静默失效；合入索引保 prevRoot 与 chosen 恒可查。
      const knownSessions = new Map<string, UiSessionSummary>();
      const rememberSessions = (rows: readonly UiSessionSummary[]): void => {
        for (const row of rows) knownSessions.set(row.id, row);
      };
      rememberSessions(sessions);
      const pickerInit: UiSessionPickerInit = {
        ...(first.repoFilterAvailable !== undefined ? { repoFilterAvailable: first.repoFilterAvailable } : {}),
        ...(first.filterWorkspaceRoot !== undefined ? { filterWorkspaceRoot: first.filterWorkspaceRoot } : {}),
        ...(confirmTargetId !== undefined
          ? { initialQuery: { scope: initialQuery.scope, originScope: initialQuery.originScope } }
          : {}),
      };
      const hasInit =
        pickerInit.repoFilterAvailable !== undefined ||
        pickerInit.filterWorkspaceRoot !== undefined ||
        pickerInit.initialQuery !== undefined;
      // R11 预置位守卫：确认目标不在首拉清单（呈现件确认视图需目标在清单——锚不到
      // 即不开屏，不静默落到清单态）。文案按清单是否截断分诚实形（§4.4 律二：事实句
      // + 出路句——Wave 1a 冷读闸清偿：原句「还没有对话记录」对「超一页且刚续接的旧
      // 会话」是误报——其库行在后页、未发消息 updatedAt 未前移）：
      // - nextCursor 非空（清单超一页）：只能说「不在最近清单内」，出路指 /sessions 翻页；
      // - nextCursor 空（清单全量）：目标不在全量清单 = 零事件会话无库行（原句成立）。
      if (confirmTargetId !== undefined && !sessions.some((s) => s.id === confirmTargetId)) {
        uiCore.notify(
          first.nextCursor !== null
            ? `当前会话不在最近 ${sessions.length} 个会话的清单内——可能尚无对话记录（新会话发出首条消息后才会保存），也可能是较旧会话不在首屏：输入 /sessions 定位后按 ctrl+x 删除`
            : '当前会话还没有对话记录——没有可删除的内容（新会话发出首条消息后才会保存）',
          { level: 'warn' },
        );
        return false;
      }
      // 续页拉 wrapper（53 轮件 B——注入不再直通）：剥标记还原
      // (view, query, storeCursor) 同查询真拉，nextCursor 以同查询再包装出
      // （R34 / R185：scope / sort / originScope 随 token 自持——改值重载后的续页与新查询同域）
      const onLoadMore = (
        cursor: string,
      ): Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null }> => {
        const { view, query, storeCursor } = unwrapCursor(cursor);
        return fetchSessions(storeCursor, view, query).then((page) => {
          rememberSessions(page.rows);
          return {
            rows: page.rows,
            nextCursor: wrapCursor(view, query, page.nextCursor),
          };
        });
      };
      // 视图切换闭包（53 轮件 B——sessions 注入自合成；R34 起 Status 控件
      // 在 onReload 在场时走重载路、本闭包为旧装配回落）：整页真拉 + 视图域总数
      const onSwitchView = (
        view: UiSessionListView,
      ): Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null; total: number }> =>
        fetchSessions(undefined, view, initialQuery).then(async (page) => {
          rememberSessions(page.rows);
          return {
            rows: page.rows,
            nextCursor: wrapCursor(view, initialQuery, page.nextCursor),
            total: (await opts.sessionsTotal?.(view, initialQuery)) ?? page.rows.length,
          };
        });
      // 整表重载闭包（R34 / R185 工具栏——Filter / Status / Sort / 来源改值后整表重载，
      // codex resume_picker.rs:2397-2431 同构）：查询四元组拆位真拉 + 查询域总数
      // （「清单与总数同过滤」律的四维延伸）
      const onReload = (
        query: UiSessionListQuery,
      ): Promise<{ rows: readonly UiSessionSummary[]; nextCursor: string | null; total: number }> => {
        const normalized = normalizeQuery(query);
        return fetchSessions(undefined, query.view, normalized).then(async (page) => {
          rememberSessions(page.rows);
          return {
            rows: page.rows,
            nextCursor: wrapCursor(query.view, normalized, page.nextCursor),
            total: (await opts.sessionsTotal?.(query.view, normalized)) ?? page.rows.length,
          };
        });
      };
      // B2 截断披露：总数注入在场即取（与首拉同查询过滤——清单与总数同过滤）；
      // 缺席回退清单长度（= 全量已呈现，头行原形）
      const total = (await opts.sessionsTotal?.('active', initialQuery)) ?? sessions.length;
      // 尾段预览懒加载闭包（挖掘 35 轮 B5——注入在场才透传，缺席 undefined
      // 键无效零行为变；异步回执归呈现件缓存不经核路由）
      const preview = opts.sessionPreview;
      // 选定回调（核内铸，定义在 handler 内——挖掘 39 轮件 III 勘正：清单
      // 绑定在本 handler 的 fetchSessions 之后（原定义在 register 块外闭包
      // 捕不到清单），跨工作区告知须查 knownSessions（首拉 + 重载/续页/切视图合入）
      // 的 workspaceRoot/title，与呈现同源零竞态）；registry.focus() 既有权威路
      // （未注册会话 focus 视同注册——焦点即活跃声明）
      // 〔2026-09-30 选定回调升级：resumeSession 注入在场时 = open+focus
      // （选定即续接可写）；注入缺席保持纯 focus 查看器（零行为变）。
      // 副屏 onSelect 是用户面不是异常面：注入闭包非 async（生产形在读面
      // 预检同步抛 PERSIST_DATA_CORRUPT）与异步 reject 都就地折 error
      // notify——直穿会沿 onSelect→alt-screen→engine 成
      // uncaughtException 杀整个 TUI；false 回执（会话不在场）焦点不动 +
      // warn 诚实拒（true 才走 focus——与 /resume 文本路回执路由同律）；
      // focus 本身拒绝（拉投影失败）同折「切焦失败」——void 弃接会让
      // rejection 逃出成 unhandledRejection〕
      // 〔挖掘 39 轮件 III——跨工作区切焦告知：chosen/prevRoot 须在 focus
      // 调用前捕获（registry.focus 入口 await 前同步置位 currentFocus——
      // resolve 后读 registry.focusedId 恒新焦点，「事后比对」判据恒假）；
      // focus 成功回调内两路同挂告知〕
      const selectSession = (sessionId: string) => {
        const chosen = knownSessions.get(sessionId);
        const prevRoot = registry.focusedId !== null ? knownSessions.get(registry.focusedId)?.workspaceRoot : undefined;
        // 跨工作区切焦告知（两路同挂）：双侧根在场且 path.resolve 归一后
        // 不等才发（@ 引用与命令以新工作区为根——用户预期锚定；尾斜杠/
        // 相对形经 resolve 归一同库不误报）；同库零噪音；任一缺席诚实不
        // 发（清单截断窗外会话根不可知——宁缺勿谎）；题严格同 picker
        // 词汇（title 非 undefined 且非空串，否则「（无题）」）
        const notifyCrossWorkspace = (): void => {
          if (chosen === undefined) return;
          const root = chosen.workspaceRoot;
          if (root === undefined || prevRoot === undefined) return;
          if (resolve(root) === resolve(prevRoot)) return;
          const title = chosen.title !== undefined && chosen.title !== '' ? chosen.title : '（无题）';
          uiCore.notify(`已切到『${title}』——工作区 ${root}，@ 引用与命令将以该工作区为根`);
        };
        if (opts.resumeSession !== undefined) {
          try {
            void opts
              .resumeSession(sessionId)
              .then((ok) => {
                if (ok)
                  void registry
                    .focus(sessionId)
                    .then(() => {
                      notifyCrossWorkspace(); // 续接路同挂（成功位才告知）
                    })
                    .catch((err: unknown) => {
                      uiCore.notify(`切换会话失败：${foldErrorText(err)}`, { level: 'error' });
                    });
                else uiCore.notify(`会话不存在：${sessionId}——输入 /sessions 查看会话列表`, { level: 'warn' });
              })
              .catch((err: unknown) => {
                uiCore.notify(`续接失败：${foldErrorText(err)}`, { level: 'error' });
              });
          } catch (err) {
            uiCore.notify(`续接失败：${foldErrorText(err)}`, { level: 'error' });
          }
        } else
          void registry
            .focus(sessionId)
            .then(() => {
              notifyCrossWorkspace(); // 纯 focus 查看器路同挂
            })
            .catch((err: unknown) => {
              uiCore.notify(`切换会话失败：${foldErrorText(err)}`, { level: 'error' }); // 同防
            });
      };
      // 'o' 开史闭包（挖掘 50 轮件 C）：picker 光标行会话完整史两段开合——
      // backend 即收形收切换器后，按既有 /history 注入拉全量投影（签名本支
      // 持任意 id）→ 开回看器（onForkEdit 诚实缺席——回溯是焦点会话
      // /history 路独有面，'o' 路是快照查看语义）；键面退出复原切换器含
      // 光标位（reopen 重发 openSessions 带 initialCursor）；投影拉取失败
      // 折 error notify 不直穿（selectSession 同律——直穿沿 alt 输入链成
      // uncaughtException 杀整个 TUI）。先铸局部别名（谓词闭包窄化不传播
      // ——/history handler 同形）
      const fetch = opts.history;
      const openHistoryAt =
        fetch === undefined
          ? undefined
          : (id: string, cursorAt: number): void => {
              void fetch(id)
                .then((messages) => {
                  const reopen = (): void => {
                    for (const b of allBackends())
                      b.openSessions?.(
                        sessions,
                        selectSession,
                        total,
                        deleteSessionWithReceipt,
                        preview,
                        openHistoryAt,
                        cursorAt,
                        onLoadMore,
                        wrapCursor('active', initialQuery, first.nextCursor),
                        archiveWithReceipt,
                        onSwitchView,
                        undefined,
                        onReload,
                        hasInit ? pickerInit : undefined,
                      );
                  };
                  for (const b of allBackends()) b.openHistory?.(id, messages, undefined, reopen);
                })
                .catch((err: unknown) => {
                  uiCore.notify(`回看拉取失败：${foldErrorText(err)}`, { level: 'error' });
                });
            };
      let opened = false;
      for (const b of allBackends()) {
        if (
          b.openSessions?.(
            sessions,
            selectSession,
            total,
            deleteSessionWithReceipt,
            preview,
            openHistoryAt,
            undefined,
            onLoadMore,
            wrapCursor('active', initialQuery, first.nextCursor),
            archiveWithReceipt,
            onSwitchView,
            confirmTargetId,
            onReload,
            hasInit ? pickerInit : undefined,
          ) === true
        )
          opened = true;
      }
      if (!opened) {
        uiCore.notify(confirmTargetId !== undefined ? '当前界面不支持删除会话' : '当前界面不支持会话切换', {
          level: 'warn',
        });
      }
      return opened;
    };
    commands.register(
      'sessions',
      async () => {
        await openSessionsPicker?.();
      },
      '会话切换器（打开清单页——选定即切换）',
    );
  }

  // /rename 注册面（07 §4.1 2026-09-30 会话管理命令批——renameSession 注入
  // 在场即注册、缺席不注册不虚报；注册面律同 /sessions）：codex 双形态——
  // 带参 argv 重拼直通改名、无参走 uiCore.input 主屏输入框（空输入=取消不
  // 落库）；写面净化+200 帽不属核（核透传原始名——净化组合单源
  // clampTitleText 归注入侧），返值三态归核统一回执路由（ok 回执新名 /
  // empty warn 拒落库 / missing warn 诚实拒）；会话锚 = args.sessionId
  // 透传位 ?? registry.focusedId（CLI 面命令无会话语境的兜底）
  if (opts.renameSession !== undefined) {
    const renameSession = opts.renameSession;
    commands.register(
      'rename',
      async (args) => {
        const sessionId = args.sessionId ?? registry.focusedId ?? undefined;
        if (sessionId === undefined) {
          uiCore.notify('无聚焦会话——先选定会话再改名', { level: 'warn' });
          return;
        }
        let rawTitle = args.argv.join(' ').trim();
        if (rawTitle === '') {
          // 无参形态：input ask（codex 形——预填现名挂账批4，读现名需注入拉面）。
          // R181（07 L304 翻档）：sessionTitleOf 注入在场 → 预填现名（UiInputOptions
          // .initialText——07 L406 对端）+ 标题二分「重命名会话」/「为会话命名」；空
          // 输入 = 取消维持（有意偏离 codex 报错行——登记在案）。注入缺席 = 既有
          // 问句零变（旧装配零行为变）。占位文保留取消提示（预填在场时隐去、清空
          // 预填后再现——取消出口不失）
          const sessionTitleOf = opts.sessionTitleOf;
          const current = sessionTitleOf?.(sessionId);
          const answer =
            sessionTitleOf === undefined
              ? await uiCore.input(sessionId, '新会话名（留空回车=取消）')
              : await uiCore.input(sessionId, current === undefined ? '为会话命名' : '重命名会话', {
                  placeholder: '留空回车=取消',
                  ...(current !== undefined ? { initialText: current } : {}),
                });
          rawTitle = answer.trim();
          if (rawTitle === '') {
            uiCore.notify('已取消改名（未输入新名）');
            return;
          }
        }
        const result = await renameSession(sessionId, rawTitle);
        if (result.status === 'ok') {
          uiCore.notify(`已改名：${result.title}`);
        } else if (result.status === 'empty') {
          uiCore.notify('新名字只含不可见字符——换一个再试', { level: 'warn' });
        } else {
          uiCore.notify(`会话不存在：${sessionId}——改名未保存`, { level: 'warn' });
        }
      },
      '会话改名（无参弹输入框；带参 /rename <新名> 直通）',
    );
  }

  // /resume 注册面（07 §4.1 2026-09-30 会话管理命令批批2——resumeSession 注入
  // 在场即注册、缺席不注册不虚报；注册面律同上）：带参 = 首词即会话 id 直通
  // 注入（true → registry.focus 权威路切焦 + 回执；false → warn 诚实拒焦点
  // 不动）；无参 = 转发 /sessions 命令（选定回调已升级为 open+focus——选定
  // 即续接可写；dispatch 返 false 说明 sessions 注入缺席，降级提示直达形）
  if (opts.resumeSession !== undefined) {
    const resumeSession = opts.resumeSession;
    commands.register(
      'resume',
      async (args) => {
        const raw = args.argv[0]?.trim() ?? '';
        if (raw === '') {
          // 无参形态：复用 /sessions 扇出（选定即续接——codex 同款清单形）
          const handled = await commands.dispatch('/sessions');
          if (!handled) uiCore.notify('无会话清单可开——用 /resume <id> 直达续接', { level: 'warn' });
          return;
        }
        // 目标参解析（07 L306 R178——`/resume <id|名>`：注入在场走 resolveSessionTarget
        // 单源〔UUID → 短 id 前缀 → 人面来源精确名〕：唯一命中续接、多命中 warn 指路
        // UUID 消歧、零命中 warn 诚实拒——焦点皆不动；注入缺席 = 首词即 id 直通既有律）
        let id = raw;
        const resolveTarget = opts.resolveSessionTarget;
        if (resolveTarget !== undefined) {
          const resolution = await resolveTarget(raw);
          if (resolution.status === 'ambiguous') {
            const listed = resolution.candidates
              .map(
                (candidate) =>
                  `${candidate.title !== undefined && candidate.title !== '' ? candidate.title : '（无题）'} ${candidate.id}`,
              )
              .join('；');
            uiCore.notify(`多名匹配「${raw}」——请用会话 UUID 消歧：${listed}`, { level: 'warn' });
            return;
          }
          if (resolution.status === 'missing') {
            uiCore.notify(`会话不存在：${raw}——输入 /sessions 查看会话列表`, { level: 'warn' });
            return;
          }
          id = resolution.sessionId;
        }
        const resumed = await resumeSession(id);
        if (resumed) {
          // 切焦不打断——in-flight run 跨切焦继续；focus 拒绝（拉投影失败）折
          // error 回执：续接已成功但切焦失败须诚实告知，void 弃接会让 rejection
          // 逃出成 unhandledRejection 经崩溃编舞 exit(1)
          void registry.focus(id).catch((err: unknown) => {
            uiCore.notify(`切换会话失败：${foldErrorText(err)}`, { level: 'error' });
          });
          uiCore.notify(`已续接：${id}`);
        } else {
          uiCore.notify(`会话不存在：${id}——输入 /sessions 查看会话列表`, { level: 'warn' });
        }
      },
      '会话续接（无参开清单选定续接；带参 /resume <id|名> 直达——名须唯一，多名请用 id）',
    );
  }

  // /usage 注册面（07 §4.1 R7 批 10k——usage 注入在场即注册；数据源 = 件 6
  // 同数据源但独立聚合——会话全 run 累计，非复用清账态）：真源 = 聚焦会话 →
  // 拉汇总 → 扇出后端 openUsage；焦点空悬静默返回（无汇总对象不虚报）；
  // 全体 falsy 时 notify 降级提示
  if (opts.usage !== undefined) {
    const fetchUsage = opts.usage;
    commands.register(
      'usage',
      async () => {
        const sessionId = registry.focusedId;
        if (sessionId === null) return; // 焦点空悬——无汇总对象（静默返回不虚报）
        const summary = await fetchUsage(sessionId);
        let opened = false;
        for (const b of allBackends()) {
          if (b.openUsage?.(sessionId, summary) === true) opened = true;
        }
        if (!opened) {
          uiCore.notify('当前界面不支持用量面板', { level: 'warn' });
        }
      },
      '会话用量面板（全 run 累计分表）',
    );
  }

  // /calls 注册面（07 §4.1 ZCode TUI 对标批 B3 定形注——calls 注入在场即
  // 注册、缺席不注册不虚报；注册面律同 /usage）：真源 = 聚焦会话 → 拉台账
  // （快照档 dispatch 现读——尾窗行集 + 全量计数）→ 扇出后端 openCalls
  // （entries/totalCount 透传——截断披露位）；焦点空悬静默返回（无台账
  // 对象不虚报）；全体 falsy 时 notify 降级提示
  if (opts.calls !== undefined) {
    const fetchCalls = opts.calls;
    commands.register(
      'calls',
      async () => {
        const sessionId = registry.focusedId;
        if (sessionId === null) return; // 焦点空悬——无台账对象（静默返回不虚报）
        const ledger = await fetchCalls(sessionId);
        let opened = false;
        for (const b of allBackends()) {
          if (b.openCalls?.(sessionId, ledger.entries, ledger.total) === true) opened = true;
        }
        if (!opened) {
          uiCore.notify('当前界面不支持调用台账', { level: 'warn' });
        }
      },
      // 「最近 50 条」= conversation CALL_LEDGER_LIMIT（src/conversation/calls.ts）
      // 定值镜像（B3 钉 50），值动两处同笔——DAG 禁 channels→conversation 边使
      // import 单源不可达，值拷贝以注记镜像代位（与 persist/input-history.ts
      // INPUT_HISTORY_CAP 双镜像注同律）
      '会话调用台账（模型调用明细·最近 50 条）',
    );
  }

  // /copy 注册面（挖掘 36 轮批 [2]——07 §4.1 定形注）：lastResponse 注入在场
  // 即注册、缺席不注册不虚报（注册面律同 /usage 族——第八前例）。真源 =
  // 会话锚（args.sessionId 显式位 ?? registry.focusedId）→ 双事实源拉末条带
  // 正文 assistant（driver 活体 → durable 回退——装配侧 projectionWithSeqOf
  // 同源）→ 扇出后端 writeClipboard（可选能力面）；回执三态路由归核：
  // 任一 written → info / 余 too-large → warn 指路 /export / 全 unsupported →
  // warn 降级（值中立回执不携机制词）；注入返 null 诚实 warn 非静默
  if (opts.lastResponse !== undefined) {
    const fetchLastResponse = opts.lastResponse;
    commands.register(
      'copy',
      async (args) => {
        const sessionId = args.sessionId ?? registry.focusedId;
        if (sessionId === null) {
          uiCore.notify('无聚焦会话——先选定会话再复制', { level: 'warn' });
          return;
        }
        const text = await fetchLastResponse(sessionId);
        if (text === null) {
          uiCore.notify('还没有可复制的回复——发一条消息后再试', { level: 'warn' });
          return;
        }
        let written = false;
        let tooLarge = false;
        for (const b of allBackends()) {
          const result = b.writeClipboard?.(sessionId, text);
          // 能力面缺席（undefined）与 unsupported 同账——由「全不支持」降级提示兜底
          if (result === undefined || result.status === 'unsupported') continue;
          if (result.status === 'written') written = true;
          else tooLarge = true;
        }
        if (written) {
          uiCore.notify('已复制最近一条回复');
        } else if (tooLarge) {
          uiCore.notify('内容过长未复制——可用 /export 导出全文', { level: 'warn' });
        } else {
          uiCore.notify('当前界面不支持剪贴板复制', { level: 'warn' });
        }
      },
      '复制最近一条回复到系统剪贴板',
    );
  }

  /**
   * 异会话来源标签派生（R148(a)——07 §4.3 面板来源行）：仅当请求来源会话 ≠ 当前聚焦
   * 会话时附加 `sourceLabel`（优先会话题 `sessionTitleOf`，缺席回落 8 位短 id）；调用方
   * 已显式传入 `sourceLabel`（如子代理形）则原样保留；聚焦会话自身请求或焦点空悬且无
   * 显式值时零附加（缺席 = 不显来源行）。
   */
  const enrichAskOptions = <T extends UiAskOptions>(sessionId: string, askOpts?: T): T | undefined => {
    if (askOpts?.sourceLabel !== undefined) return askOpts;
    if (registry.focusedId === null || sessionId === registry.focusedId) return askOpts;
    const rawTitle = opts.sessionTitleOf?.(sessionId)?.trim();
    const sourceLabel = rawTitle !== undefined && rawTitle !== '' ? rawTitle : sessionId.slice(0, 8);
    return { ...(askOpts ?? ({} as T)), sourceLabel };
  };

  return {
    commands,
    addBackend(backend) {
      backends.push(backend);
    },
    removeBackend(id) {
      const index = backends.findIndex((b) => b.id === id);
      if (index !== -1) backends.splice(index, 1);
    },
    registerPluginBackend(backend) {
      // 分域律执法（03 §2.7）：撞宿主域 id 顶替拒——比保留 id 名单更根治
      // （名单漏一项即穿，分域无此面；07 §4 宿主后端恒在场条款承载）
      if (backends.some((b) => b.id === backend.id)) {
        throw new BaseError(
          'CHANNEL_BACKEND_RESERVED',
          `后端 id「${backend.id}」是宿主保留的后端——插件不能顶替（03 §2.7 分域律），请换一个 id 注册`,
        );
      }
      // 插件域内按 id 后写胜出（upsert 原位顶替——扇出序稳定不移尾；同
      // registerCommand 换装哲学：同 id 顶替 = 显式换装后端正道）
      const index = pluginBackends.findIndex((b) => b.id === backend.id);
      if (index === -1) pluginBackends.push(backend);
      else pluginBackends[index] = backend;
      // disposer 三律②：仅当仍是本后端时摘除（indexOf 身份闸——同 id 后写
      // 顶替后旧 disposer 调用为无操作）
      return () => {
        const at = pluginBackends.indexOf(backend);
        if (at !== -1) pluginBackends.splice(at, 1);
      };
    },
    listPluginBackendIds() {
      return pluginBackends.map((b) => b.id);
    },
    registerSession(sessionId) {
      registry.registerSession(sessionId);
    },
    unregisterSession(sessionId) {
      registry.unregisterSession(sessionId);
      uiCore.closeSession(sessionId);
    },
    hasSession(sessionId) {
      return registry.has(sessionId);
    },
    focus(sessionId) {
      return registry.focus(sessionId);
    },
    refresh(sessionId) {
      return registry.refresh(sessionId);
    },
    isFocused(sessionId) {
      return registry.isFocused(sessionId);
    },
    get focusedId() {
      return registry.focusedId;
    },
    get hasEverFocused() {
      return registry.hasEverFocused;
    },
    emit(env) {
      const focused = registry.isFocused(env.sessionId);
      // 信封路由双域合流扇出（聚焦全渲染/非聚焦摘要行——形态归后端）。
      // 扇出逐后端异常隔离律（03 §2.2 registerUiBackend 批注——64 轮件 D）：
      // 任一后端 onEnvelope 同步抛只折 warn 不上抛——抛错后端自弃本帧、后序
      // 后端照收（隔离粒度 = 单后端单帧，扇出不截断）；异常若上抛会沿 onEvent
      // 反卷驱动事件流杀在飞 run（loop 零 try/catch），宿主域与插件域统一
      // 隔离不豁免。warn 通道 = 缺省 console.warn 最简形（leaf 位律——装配
      // 根接 logger，plugin-boot/plugin-store 先例）；序号沿全量扇出序
      // （宿主域在前、插件域后），标识 = 后端自报 id。
      for (const [index, b] of allBackends().entries()) {
        try {
          b.onEnvelope?.(env, focused);
        } catch (err) {
          console.warn(
            `[channels] 信封扇出后端 ${index}（${b.id}）抛错（已隔离）：` +
              (err instanceof Error ? err.message : String(err)),
          );
        }
      }
    },
    notify(sessionId, message, notifyOpts) {
      // notify 非阻塞不分会话呈现位——sessionId 位保留给呈现侧路由（后端自决）
      void sessionId;
      uiCore.notify(message, notifyOpts);
    },
    confirm(sessionId, message, askOpts) {
      return uiCore.confirm(sessionId, message, enrichAskOptions(sessionId, askOpts));
    },
    select(sessionId, message, choices, askOpts) {
      return uiCore.select(sessionId, message, choices, enrichAskOptions(sessionId, askOpts));
    },
    input(sessionId, message, askOpts) {
      return uiCore.input(sessionId, message, enrichAskOptions(sessionId, askOpts));
    },
    questions(sessionId, questions, askOpts) {
      return uiCore.questions(sessionId, questions, askOpts);
    },
    askApproval(sessionId, request, askOpts) {
      return uiCore.askApproval(sessionId, request, enrichAskOptions(sessionId, askOpts));
    },
    setStatus(sessionId, status) {
      uiCore.setStatus(sessionId, status);
    },
    setWidget(sessionId, node) {
      uiCore.setWidget(sessionId, node);
    },
    hasAudience() {
      return uiCore.hasAudience();
    },
    hasQuestionsBackend() {
      return uiCore.hasQuestionsBackend();
    },
    pendingAsks(sessionId) {
      return uiCore.pending(sessionId);
    },
    registerCommand(name, handler, description, options) {
      return commands.register(name, handler, description, options);
    },
    dispatchCommand(input, sessionId) {
      return commands.dispatch(input, sessionId);
    },
    listCommands() {
      return commands.list();
    },
    getCommand(name) {
      return commands.get(name);
    },
    async confirmDeleteFocusedSession() {
      // 注入守卫（05 §2.5 注入模板「在场即接、缺席不虚报」）：删除回调与清单
      // 拉取任一缺席 = 无删除能力面——诚实拒不开屏
      if (opts.sessions === undefined || opts.deleteSession === undefined) {
        uiCore.notify('当前界面不支持删除会话', { level: 'warn' });
        return false;
      }
      const focusedId = registry.focusedId;
      if (focusedId === null) {
        uiCore.notify('没有聚焦会话——没有可删除的对象', { level: 'warn' });
        return false;
      }
      const open = openSessionsPicker;
      if (open === undefined) return false; // 结构性不可达（sessions 注入在场即铸）——防御位
      return open(focusedId);
    },
  };
}
