/**
 * 会话事件词汇注册表（05 篇 §1.1 事件类型清单——42 核心词全列，
 * compaction 三词 2026-09-06 纵切批增补、compaction/fallback 2026-09-09
 * U4 落码批入册、session/thinking-level 同日遗漏
 * 审计批回填〔05 行 66 agent 纵切批已定名而注册表漏登〕、plugin/opens·
 * capability/used 2026-09-08 U3 落码批入册〔05 行 70-71 开门制两审计词——
 * 载体 = 进程级 durable 审计流（05 §9 audit_events，非会话 append 面），
 * 入册即得核心词身份双闸（U3-0 台账 R-2）〕、session/paused 2026-09-11
 * 无人值守深化批 u-3 入册〔核心词 33〕、credentials/changed 同日 ix-4
 * 补注册〔c-1 立词而注册表漏行——/plugins config 表单腿 e2e 走真装配
 * audit 词汇闸 fail-loud 抓出；核心词 34〕、compaction/skip 2026-09-13
 * obs-b 压缩判据观测批入册〔05 §1.1 五门 skip 词——fire 而被门挡才落；
 * 核心词 35〕、session/model 2026-10-16 挖掘 52 轮件 B 入册〔05 §1.1 档位族第三员——sandbox/mode·session/thinking-level 同形；07:244「durable 事件流照记与 ctrl+p model-cycle 同口径」句由超前承诺转实；核心词 36〕、session/notice 2026-10-16 挖掘 53 轮件 C 入册〔05 §1.1 会话级宿主通知 durable 化——升级提示首例；07:347 重建路四刀与 §8.5 第 6 条提示形双动作改述同批；核心词 37〕、marketplace/sources 2026-10-16 硬伤处置第三批·⑤辅件B笔入册〔05 §1.1 铸族注升格——marketplace 源添加 provenance 审计词；载体 = audit_events；写点 = 源管理命令面 add 成功尾恰一笔、失败路径零落账、装源不挂 door；核心词 38〕、plugin/grants 2026-10-16 硬伤处置第三批·①段一笔入册〔05 §1.1 行 80 写根交集族——grants 装载深校验+交集入账审计词；销 12a 欠账；载体 = audit_events；写点 = boot 装载序深校验+选锚求交尾 diff 幂等——有变才落、锚切换/根变落新条、交集变空落 [] 收口；拒载行零审计；核心词 39〕、plugin/server-loaded 2026-10-18 沙箱立题批次 3·R2 落码笔入册〔05 §1.1 ⑤C 升格行——MCP-server 形插件装载 provenance 审计词（manifest 可选 server 声明块装载位，03 §10.1 R2）；载体 = audit_events；写点 = 装载序此形插件装载成功尾恰一笔、非 diff 幂等；confine? v1 恒缺席〔写点时点早于异步 confine 执行〕；核心词 40〕、session/review 2026-10-18 35 池件 9 落码批入册〔05 §1.1 评审 findings 结构化呈现残余价值面——机器数据不过 prose 只做结构化契约呈现；owner conversation 多源（渠道/插件侧调用——本件只落契约与呈现写点不接线）；核心词 41〕、session/approval-policy 2026-12-05 YOLO 模式对与会话级审批策略规范先行批入册〔05 §1.1 档位族第四员——会话级审批策略档位；写入者 = conversation 件档位切换面，插件面零写入位；核心词 42〕）。
 *
 * 双入口纪律：核心词汇本表静态声明（含类别/归属/语义），插件扩展经
 * registerEventType 显式注册；session append 词汇检查（未注册类型抛
 * SESSION_UNKNOWN_EVENT_TYPE）以本注册表为判据。
 *
 * 类别四分法（05 §1.1 收口）：
 *  - surface：构成派生表面（模型历史投影输入）；
 *  - snapshot：请求重建证据（request/header），不进模型历史；
 *  - log-only：审计与状态恢复用，永不进模型历史；
 *  - structure：日志骨架标记（turn 边界/种子边界）——不进模型历史，
 *    但是 fold 的判定输入（「不进模型历史」与「fold 不读」是两回事）。
 */
import type { ApiTier } from './api.js';
import { BaseError } from './errors.js';

/** 事件类别四分法闭集（类别列口径与 05 §3.1 投影执法对齐） */
export const EVENT_CATEGORIES = ['surface', 'snapshot', 'log-only', 'structure'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** 事件类型目录条目（注册表值形态） */
export interface EventTypeMeta {
  /** 事件类型词汇（如 'user/message'） */
  type: string;
  /** 类别四分法归属 */
  category: EventCategory;
  /**
   * 注册者归属（宿主件名或插件 id）——「逐事件注册者以表内注记为准」
   * （05 §1.1 表注）：CI 校验抛出/写入点一致的依据。
   */
  owner: string;
  /**
   * API 稳定性 tier（必填——零隐式 API 载体：目录宿主符号三级标签之一，
   * TS 编译期即红；03 篇 §8.3 标级载体分职。核心词全 stable——
   * 会话事件词汇是已收口契约面）。
   */
  tier: ApiTier;
  /** 中文语义描述（生成目录用） */
  description: string;
  /** true = 读侧可以不认识此类型（向前兼容）；缺省 = 必须认识（核心词全部不 ignorable） */
  ignorable?: boolean;
}

/**
 * 核心事件类型 40 词（05 §1.1 表格逐条转录；owner 归属按表注：
 * gate/decision 归 tools、llm/usage 归 llm、llm/retry 注册走 session
 * 核心词汇（llm 模块不知道驱动存在）、plugin/uninstalled 宿主写点 host、
 * approval/* 与 sandbox/mode 归 safety 域、todo/write 与
 * session/thinking-level 归 conversation〔05 行 66：写入者 = conversation
 * 件档位切换面——agent 件零存储感知、不写本词〕）。
 * tier 全 stable（核心词汇 = 已收口契约面，03 §8.3 零隐式载体）。
 * 核心词计数 16→19：compaction/start|surface|end 随 compaction 纵切批入表；
 * 19→20：session/thinking-level 随遗漏审计批回填（05 §1.1 行 66 agent 纵切
 * 批已定名，注册表漏登——批 11 conversation 写入将撞词汇闸，先回填止血）；
 * 20→22：plugin/opens·capability/used 随 U3 落码批入册（05 §1.1 行 70-71
 * 开门制两审计词——载体 = 进程级 audit_events 审计流〔05 §9〕非会话流，
 * 入册值 = 核心词身份双闸 + 目录单一真源；写入面随 U3-2 persist 笔落码）；
 * 22→23：compaction/fallback 随 U4 落码批入册（05 §1.1 行 77 回落三律第 3
 * 律审计词——2026-09-07 双轴二轮评估批已定词形、随 U4 落码批注册兑现）；
 * 23→28：plugin/installed·mounted·unmounted·toggled·updated 随生命周期
 * 五词 audit 落账批入册（05 §1.1 生命周期归因面行——uninstall 词已随装机
 * 面落码批先行落 audit_events 载体〔CLI 人面无会话场景唯一可达 durable
 * 载体〕，本五词与之同载体并列成族——六词同面；词形单源本表：
 * installed {id,source,version} / mounted·unmounted {id} /
 * toggled {id,disabled 双态} / updated {id,from?,to}）；
 * 28→29：doors/updated 随开门制扩展批入册（05 §1.1 行 72——进程级开门位
 * 授予面切换事实：doors 段〔模型道高危面授予载体，03 §4.6 双源并集律第二
 * 源〕的审计腿，boot diff 幂等同 plugin/opens 律；载体 = audit_events）；
 * 29→31：hook/registered·kv/written 随 T9 案一批入册（05 §1.1 常规行为
 * 归因两词——钩子监听者受理账与键值写历史；载体 = audit_events。前者
 * 载荷 {pluginId, hook} 无 rank 位〔03 §2.4 ctx.on 两参签名恒定、注册序由
 * 受理时序承载〕；后者载荷 {pluginId, key, action} 值与元数据恒不入、
 * 发射位随 ctx.sessions 受理制写面批兑现〔规范已裁代码未落——词先锚定，
 * compaction/fallback 同律〕）。
 * 31→32：preset/applied 随审批分档批 ap-3 入册（05 §1.1 权限预设切换审计词
 * ——载体 = audit_events；写点 = TUI /approval preset 执行尾恰一笔，CLI
 * --preset 逐次形零审计——04 §9 ⑥ ap-3 定形补充）。
 * 32→33：session/paused 随无人值守深化批 u-3 入册（05 §1.1 会话停靠词
 * ——04 §5 停靠升格定形注②；载体 = 会话流；写入者 = 编排层停靠登记位
 * 〔issue 悬置/goal 停靠——run 在飞时先 driver.abort() 协作中止、收口后
 * 落词〕；fold 语义 = 尾条即停靠〔SessionLiveState 推导判据〕；恢复不设
 * 对称词——唤醒消息落账尾条翻位即恢复，resumed 词不立）。
 * 34→35：compaction/skip 随 obs-b 压缩判据观测批入册（05 §1.1 五门
 * skip 词 + §2.1 判序定形注——fire 而被门挡才落：判序 = 阈值评估先行
 * 〔below 不落——判据素材可后算，不为 below 防 durable 膨胀落账〕→
 * no-channel〔首触一条后静默，与 warn-once 同锚〕→ pending → cooldown
 * 〔+remainMs 窗余〕，锁内复评已不 fire = retracted〔幻影触发可查〕、
 * 区间规划无合法段 = no-segment；basis 十二件（②1 批扩形）同 compaction/start〔fire
 * 判据快照〕；写入者 = 宿主 compaction 件；载体 = 会话流）。
 * 38→39：plugin/grants 随硬伤处置第三批·①段一落码笔入册（05 §1.1 行 80
 * 写根交集族——grants 装载深校验+交集入账；载体 = audit_events；写点 =
 * boot 装载序深校验+选锚求交尾与审计流尾 diff 幂等；深校验四拒行级隔离
 * 零审计、试件行零落盘；写入者 = host 装配根装载序）。
 * 39→40：plugin/server-loaded 随沙箱立题批次 3·R2 落码笔入册（05 §1.1
 * ⑤C 升格行——MCP-server 形插件装载 provenance〔manifest 可选 server 声明
 * 块装载位，03 §10.1 R2 条款〕；载体 = audit_events；写点 = 装载序对此形
 * 插件装载成功尾恰一笔、非 diff 幂等〔provenance 行为流〕；confine? v1 恒
 * 缺席〔写点时点早于异步 confine 执行——时序差定谳随本笔〕；清单坏形/
 * 连接失败零落账、试件行零落盘；写入者 = host 装配根装载序）。
 * 41→42：session/approval-policy 随 2026-12-05 YOLO 模式对与会话级审批策略
 * 规范先行批 Stage 1 入册（05 §1.1 档位族第四员——会话级审批策略档位 =
 * fold(events)，append 即切换、重放即恢复，与 sandbox/mode、session/thinking-
 * level、session/model 同形态；载荷 {policy 三值, source 两值}；写入者 =
 * conversation 件档位切换面〔/permissions 内联形与弹层条目写 explicit、模式对
 * 写 mode-pair〕，插件面零写入位；执法消费 = 守门行 (5′) 免问位与审批服务
 * never 分支——每次工具调用现取本会话 fold 现值 ?? boot 解析值；不进模型可见
 * 面〔log-only——无披露腿〕；session_meta_changed {field} 镜像随其批入册另记）。
 */
const CORE_EVENT_TYPES: readonly EventTypeMeta[] = [
  {
    type: 'turn/start',
    category: 'structure',
    owner: 'session',
    tier: 'stable',
    description: '一轮（用户输入 → 停止）开始',
  },
  {
    type: 'turn/end',
    category: 'structure',
    owner: 'session',
    tier: 'stable',
    description: '一轮结束；reason = completed/aborted/blocked/error/max-tokens/interrupted（可扩展）',
  },
  {
    type: 'user/message',
    category: 'surface',
    owner: 'session',
    tier: 'stable',
    description: '用户输入（string 或 text/image 块）；source 归因词汇闭集见 types.ts',
  },
  {
    type: 'assistant/message',
    category: 'surface',
    owner: 'session',
    tier: 'stable',
    description:
      '组装完成后的消息级事件；toolCall 块不内联 content（由 tool/call 唯一承载）；errorMessage 腿独立 2KiB 小帽',
  },
  {
    type: 'tool/call',
    category: 'surface',
    owner: 'session',
    tier: 'stable',
    description: '工具调用（arguments 存原始未解析字符串——审计保真）',
  },
  { type: 'tool/result', category: 'surface', owner: 'session', tier: 'stable', description: '一调用一结果' },
  {
    type: 'todo/write',
    category: 'surface',
    owner: 'conversation',
    tier: 'stable',
    description: '轮内清单全量快照（last-write-wins）；fold = 日志倒扫最后一条 user/message 之后的最后一条本事件',
  },
  {
    type: 'request/header',
    category: 'snapshot',
    owner: 'session',
    tier: 'stable',
    description: '完整请求信封快照；reason = initial/resume/change，重建请求取最后一条为基准',
  },
  {
    type: 'session/end-seed',
    category: 'structure',
    owner: 'session',
    tier: 'stable',
    description:
      'fork 种子边界标记（data 为空对象，边界即事件自身 seq）；会话粗状态的状态决定词——尾条即它读 idle（分叉子会话从未起跑，不继承种子前缀末态），boot 重挂回扫遇之即止（非中性——分叉子会话不继承父会话的停靠登记）',
  },
  {
    type: 'approval/asked',
    category: 'log-only',
    owner: 'safety',
    tier: 'stable',
    description: '审批提问（决策对完整内容；turn 内闭合可回放）',
  },
  {
    type: 'approval/decided',
    category: 'log-only',
    owner: 'safety',
    tier: 'stable',
    description: '审批决策（决策对完整内容；turn 内闭合可回放）',
  },
  {
    type: 'gate/decision',
    category: 'log-only',
    owner: 'tools',
    tier: 'stable',
    description: '守门段决策（toolCallId/decision(allow|block|mutate)/reason）——「守门不可绕」不变式的断言对象',
  },
  {
    type: 'sandbox/mode',
    category: 'log-only',
    owner: 'safety',
    tier: 'stable',
    description: '会话级沙箱状态 = fold(events)，append 即切换、重放即恢复（无独立配置存储）',
  },
  {
    type: 'session/thinking-level',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '会话级思考档位 = fold(events)，append 即切换、重放即恢复（与 sandbox/mode 同形态；04 §5「thinkingLevel 是会话态不是 run 态」的 durable 落账词；写入者 = conversation 件档位切换面）',
  },
  {
    type: 'session/model',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '会话级模型档位 = fold(events)，append 即切换、重放即恢复（挖掘 52 轮件 B 入册——档位族第三员，sandbox/mode·session/thinking-level 同形；写入者 = conversation 件档位切换面〔/model 面板与循环腿 global.model-cycle——现无缺省键、可自绑——双入口单源〕，插件面零写入位单写者律；消费 = run 起 driver 取 fold 现值 ?? 栈基线 + 悬空校验回落〔指向已删渠道时 warn 降级〕）',
  },
  {
    type: 'session/approval-policy',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '会话级审批策略档位 = fold(events)，append 即切换、重放即恢复（档位族第四员，sandbox/mode·session/thinking-level·session/model 同形——05 §1.1 2026-12-05 YOLO 模式对与会话级审批策略批入表行）：载荷 {policy（四值 ask／on-request／auto-approve／never）, source（explicit／mode-pair——写入者恒写，读侧两用：离开 danger 的恢复规则取最近一条 explicit ?? boot、/permissions 与 /approval status 的来源词；缺席或值域外按 mode-pair 保守读不铸码）}；fold 末条胜出、全量正扫，policy 坏词 fail-loud（APPROVAL_POLICY_INVALID——执法位读失败 fail-closed 拒执行、呈现位按各位既有降级）；fallback 必填 = boot 解析值（CLI 旗标 > settings.json approvalPolicy > 代码常量 on-request）；写入者 = conversation 件档位切换面（/permissions 弹层条目与内联形写 explicit、TUI 模式对经 R03 确认闸写 mode-pair；ACP session/set_mode 与 webui 档位面只写 sandbox/mode 不配对），插件面零写入位；执法消费 = 守门行 (5′) 免问位与审批服务 never 分支——即刻生效于后续工具调用；各会话独立 fold（子代理会话无策略事件时回落栈级 boot 值）；不进模型可见面（log-only——无披露腿）',
  },
  {
    type: 'session/notice',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '会话级宿主通知 durable 化（挖掘 53 轮件 C 入册——05 §1.1「升级提示首例」兑现；升级提示按版本去重一次〔update-check.json〕而瞬时行滚出即永失、repaint persist 档不跨 reload——诚实 durable 须事件背书〔52B model-change 同构〕）：载荷 {level（四档 info/success/warn/error——contracts NotifyLevel 同源）, text}；单写者 = host 装配位通知腿（插件面零写入位）；随锚会话不跨会话广播；非档位字段、不入 session_meta_changed {field} 镜像族（session/model 行同判语——呈现驱动走装配位直调 + collect 重建双路）；可选结构位 `lineage{parentId, parentTitle?}` 仅分叉血缘 notice 携带（2026-12-03 R187——fork 入口同接 conversation 层 appendForkLineageNotice：父题缺席 = 父行已删 / 无题只给短 id；呈现面据此把父题与短 id 着 accent）；消费面 = transcript notice 块（07 §4.1 durable 非消息源块族第五员）',
  },
  {
    type: 'session/review',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '评审 findings 结构化呈现（35 池件 9 残余价值面入册——池定谳不迁 prose 嵌入语法：宿主有工具调用/事件通道，机器数据不过 prose，只做结构化契约呈现）：载荷 {findings 数组——元素 {title, file（相对工作区根）, start, end（1 起行号，start==end 呈现收单行形）, priority（三档闭集 info/warn/error——不承袭 notice 四档：finding 是问题陈述非成事回执，success 档无义）, body}}；永不进模型历史（log-only——不做模型 prompt 约定面）；调用方 = 渠道/插件侧多源（本件只落宿主契约与呈现，写点不接线——与 session/notice host 单写者律分立，词身份仍核心词拒装载面伪造）；append 面坏形 fail-loud（SESSION_REVIEW_PAYLOAD_INVALID），collect 读面坏形防御跳过（notice 同律）；消费面 = transcript review 块（07 §4.1 durable 非消息源块族第六员）+ conversation 栈 reviewsOf 读面',
  },
  {
    type: 'llm/usage',
    category: 'log-only',
    owner: 'llm',
    tier: 'stable',
    description: 'complete 单发补全通道的计量事实（token 原始值入账，货币折算在投影查询做）',
  },
  {
    type: 'llm/retry',
    category: 'log-only',
    owner: 'session',
    tier: 'stable',
    description: 'turn 级 auto-retry 的 durable 事实（attempt/phase scheduled|aborted|exhausted；成功不落）',
  },
  {
    type: 'plugin/uninstalled',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description: '卸载四段成功尾落账（id/source/dataAction/affected?；核心词身份拒装载面注册）',
  },
  {
    type: 'plugin/opens',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '高危面开门授予面切换事实（boot 装载序对每插件 grantedOpens 与审计流尾最近一条本词 diff——有变才落幂等记账；撤位落 opens:[] 空数组形收口；载体 = 进程级 durable 审计流 audit_events〔05 §9〕非会话流，fold = 审计流尾条 = 该插件当前有效授予面）',
  },
  {
    type: 'doors/updated',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '进程级开门位授予面切换事实（开门制扩展批 2026-09-09——doors 段〔模型道高危面授予载体，03 §4.6 双源并集律第二源〕的审计腿，与 plugin/opens 分立成对：行 opens 授予跟插件 id 走、doors 段授予跟进程走）：boot 装载序以 doors 段现值与审计流尾最近一条本词 diff——有变才落幂等记账（空面首记不落），撤位落 doors:[] 空数组形收口；载荷 {doors 全量清单快照, origin（boot-diff|tui-cmd）}；载体 = audit_events',
  },
  {
    type: 'capability/used',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '高危面开门后的每次换装/注册使用事实（宿主门检接线位在门检通过、注册动词受理成功后落；载体 = 进程级 durable 审计流 audit_events〔05 §9〕；v1 射程 = channels.ui-backend + triggers.start-run 逐次 fire（triggerName 归因腿）+ credentials.read-cross 逐次越域读（core: 直开豁免照记——豁免免的是门不是账，c-3），sdk.register-route 随 U5）',
  },
  {
    type: 'plugin/installed',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '生命周期归因面——装机成功事实（id/source/version；写点 = CLI 人面 install 成功尾；载体 = 进程级 durable 审计流 audit_events〔05 §9〕非会话流，05 §1.1 生命周期归因面行）',
  },
  {
    type: 'plugin/mounted',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '生命周期归因面——挂载事实（id；写点两路 = CLI 人面 mount 成功尾 + boot 装载序手编 enabled.yaml 漂移 diff 补播；载体 = audit_events；core: 内置基线态不造首记噪声——diff 基线 core: 前缀按启用算）',
  },
  {
    type: 'plugin/unmounted',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '生命周期归因面——卸下事实（id；装机保留行移除；写点两路同 mounted；载体 = audit_events——与 plugin/uninstalled 同面（装机面落码批已先行，CLI 人面无会话恒此载体）；卸下/卸载两动词分立——卸下保留装机、卸载清算资产）',
  },
  {
    type: 'plugin/toggled',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '生命周期归因面——禁用态翻转事实（id/disabled 双态 true|false——审计词形独立于 enabled.yaml 行形〔行内 absent 即启用、无 false 键〕，翻回启用需 false 位表达；写点两路 = CLI toggle 成功尾 + boot diff 补播；载体 = audit_events）',
  },
  {
    type: 'plugin/updated',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '生命周期归因面——换装成功事实（id/from?/to——from 缺席 = 旧账本无版本位；local 源 no-op 不落〔无变更不造账〕；写点 = CLI 人面 update 成功尾；载体 = audit_events）',
  },
  {
    type: 'compaction/start',
    category: 'log-only',
    owner: 'compaction',
    tier: 'stable',
    description:
      '压缩意图与判据快照（reason=threshold/overflow/manual + willRetry + basis?〔②1 批十二件：basis/estTokens/anchorTokens?/trailingTokens?/effectiveWindow/ratioLimit/capacityLimit/triggerAt/outputReserve/summaryOutputTokens/cacheRead?/cacheWrite?〕；05 §2.1 五步之一；manual=手动路〔05 §2.2〕——basis 恒缺席、willRetry 恒 false、summarizer 恒 host）',
  },
  {
    type: 'compaction/surface',
    category: 'log-only',
    owner: 'compaction',
    tier: 'stable',
    description: '遮蔽指令事件（信封 surfaceOp 载体本尊；data=summarySeq/规模审计；经 appendWithSurfaceOp 正门）',
  },
  {
    type: 'compaction/end',
    category: 'log-only',
    owner: 'compaction',
    tier: 'stable',
    description:
      '压缩收尾标记（reason=completed/failed/vetoed/aborted；failed=摘要通道/质量闸失败即时闭段防孤 start 悬挂，质量闸四拒 error 取稳定分型串 summary-empty|summary-truncated|summary-too-short|summary-format；vetoed=钩子否决收形〔U4——start 后即 end 无摘要无遮蔽〕；aborted=§4 恢复协议合成形非 live 写入位）',
  },
  {
    type: 'compaction/fallback',
    category: 'log-only',
    owner: 'compaction',
    tier: 'stable',
    description:
      '接管/算法槽失败回落事实（05 §2.1 回落三律第 3 律——回落非静默换算法；source=plugin:<id>、stage=throw|timeout|rejected〔抛错/超预算/产物被拒——空文本/过短/超线同宿主通道失败律〕、error? 截断、circuit?=true 末次记三振停用〔进程级，复位走重启〕；U4 调整途非法调整同 stage=rejected 记账）',
  },
  {
    type: 'compaction/skip',
    category: 'log-only',
    owner: 'compaction',
    tier: 'stable',
    description:
      '压缩判据观测五门 skip（obs-b 2026-09-13——05 §1.1 行 82 + §2.1 判序定形注：fire 而被门挡才落，below 恒不落）：gate=pending〔防重入挡〕|cooldown〔冷却窗挡，+remainMs 窗余——含防抖冷却与摘要失败冷却取较大者〕|no-segment〔fire 但区间规划无合法段〕|retracted〔排队锁内复评已不 fire——幻影触发可查〕|no-channel〔摘要通道缺席——首触落一条后静默，与 warn-once 同锚〕；basis 十二件同 compaction/start（fire 判据快照——触发时刻判据素材，非门检时刻）；五门均不动冷却锚（skip 非 completed）；写入者 = 宿主 compaction 件 handleRunSettled',
  },
  {
    type: 'hook/registered',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '钩子监听者受理账（T9 案一批 2026-09-09——context_transform 瀑布等钩子注册全隐身的 durable 归因：「谁在改我的上下文」有账）：载荷 {pluginId, hook}（无 rank——03 §2.4 ctx.on 两参签名恒定、注册序由受理时序承载）；写点 = ctx.on 受理壳成功尾逐笔（waterfall/notify 两腿返回位；含 §2.1 回调窗延伸内的受理；拒路径零审计〔PLUGIN_HOOK_UNKNOWN/PLUGIN_WINDOW_CLOSED——被拒的注册不是行为〕）；/reload 换代新受理新账（受理制非 boot diff——钩子注册无 fold 语义系行为流，每代如实记）；载体 = audit_events',
  },
  {
    type: 'kv/written',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '键值写历史（T9 案一批 2026-09-09——store_state LRU+ttl 只有终态、写无历史的 durable 归因）：载荷 {pluginId, key 裸键名, action: set|delete}（值与 ttl/kind 元数据恒不入载荷——credentials/changed 同律；读腿零落账；persist 层 LRU/ttl 治理写零落账〔治理/受理分层〕）；写点 = ctx.sessions store_state 受理面 set/delete 成功尾逐笔〔2026-09-15 sessions 完整受理面批兑现：发射位已落 sessions-face storeStateFor 域绑定面——原「规范已裁、代码未落」句就此废止；delete 落账判据 = 实际移除行（no-op 删除零落账——账记状态变迁非调用意图）〕；载体 = audit_events',
  },
  {
    type: 'preset/applied',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '权限预设切换审计（审批分档批 ap-3 2026-09-11——04 §9 定形块⑥「预设切换落审计」兑现：用户主权动作留痕，/danger approve 同形）：载荷 {preset: conservative|balanced|open, sandboxMode, approvalPolicy, appended}（appended = 建议集去重后真追加数——balanced/conservative 恒 0）；写点 = TUI /approval preset 执行尾恰一笔（写盘成功后；CLI --preset 逐次形零审计、失败路径零落账）；载体 = audit_events',
  },
  {
    type: 'credentials/changed',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '凭证治理记账（凭证代管批 c-1 立词 2026-09-08——05 §1.1 词条单源；ix-4 补注册：规范立词而核心词表漏行的 c 批真遗漏，audit 词汇闸 fail-loud 抓出）：载荷 {namespace, name, action: add|remove|rotate, origin: human|oauth-flow}（值恒不入载荷——模型可见性铁律 03 §10.9）；写点 = 宿主受理位（人面 /credentials add/rm + oauth 流写/轮换 + /plugins config 表单 secret 入盒——装配根单写者律）；载体 = audit_events',
  },
  {
    type: 'session/paused',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      '会话停靠（无人值守深化批 u-3 2026-09-11——04 §5 停靠升格定形注②；05 §1.1 词行）：载荷 {reason}（v1 单值 budget——预算语境停靠；触发形态非穷举：记账刹停/budgetExceeded 复验/起跑前池检拒/issue 悬置同词承载）；写入者 = 编排层停靠登记位（run 在飞时先 driver.abort() 协作中止、收口后落词）；fold 语义 = 尾条即停靠（SessionLiveState paused 档推导判据）；恢复不设对称词——唤醒消息（user/message source=budget-extended）落账尾条翻位即恢复 running，resumed 词不立；载体 = 会话流',
  },
  {
    type: 'marketplace/sources',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      'marketplace 源添加 provenance 审计（硬伤处置第三批·⑤辅件B笔 2026-10-16——05 §1.1 铸族注升格；立题档辅件 B 节源添加 durable 审计件）：载荷 {action（v1 值域 add 单值——remove/update 源管理动词随其落码批扩值、悬空枚举值不入值域）, name, sourceType（github|git|url|local）, sourceUri, commit?（git 源锁定 catalog commit——字段集与源清单账本同源）}；写点 = 源管理命令面 add 成功尾恰一笔（add 三腿——local 快照拷贝 / git·github clone 提升 / url 平铺 JSON——共汇位）、失败路径零落账（拒路径零审计律）；装源动作不挂 door（door 防插件/模型道，装源是显式用户动作）；写入者 = host 装配根源管理命令面（audit 流单写者律）；载体 = audit_events',
  },
  {
    type: 'plugin/grants',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      'grants 装载深校验+交集入账（硬伤处置第三批·①段一笔 2026-10-16——05 §1.1 行 80 写根交集族；销 12a 欠账：修前装载链零消费 manifest.grants 的申请面死键收口——申请面成账可审计，并为段二调用级执法〔04 §7 编舞条款〕与沙箱立题 R1/R2 写根白名单供数据源单源）：载荷 {pluginId, anchor（锚形两态 plugin-dir|workspace——03 §4.2 双锚定形注：开发态 --plugin-file 锚插件目录/装机态磁盘行锚 workspace）, roots（canonical 化交集——恒 canonical 绝对路径、清单原文不入载荷；空数组 = 写面全关收口形；boot 解析档下快照、审计归因面非执法面——段二执法交集 = 调用时与 live fence 根求交）}；写点 = boot 装载序深校验+选锚求交尾与审计流尾最近一条本词 diff——有变才落幂等记账（diff 键 = anchor+roots 二元组，锚形切换亦是授予面变迁如实入账；空面首记不落）、交集变空/grants 撤除落 roots:[] 收口形；深校验四拒（../段/绝对路径/空串/Windows 形）行级隔离零落本词（拒载零审计——未获装载不记账）；试件行零落盘（--plugin-file 不变式 1——opens/lifecycle 同律滤除）；写入者 = host 装配根装载序（audit 流单写者律）；载体 = audit_events',
  },
  {
    type: 'plugin/server-loaded',
    category: 'log-only',
    owner: 'host',
    tier: 'stable',
    description:
      'MCP-server 形插件装载 provenance 审计（沙箱立题批次 3·R2 落码笔 2026-10-18——05 §1.1 ⑤C 升格行的发射位兑现〔词先锚定随批次 2 规范笔；真源 00-立题-沙箱纵切与强隔离正道-20261016 §R2〕）：载荷 {pluginId, command（server 声明块 spawn 命令——字段集与 03 §10.1 config servers 单源）, confine?（full|partial 执法档实录骨架——v1 恒缺席：恰一笔写点定死在装载成功尾，而 confine 执行在受理后异步 spawn 序〔fire-and-forget 发现〕，写点时点执法档结构性未知、如实缺席优于猜测回填；confine 拒路径不落本词〔经既有降级漏斗呈现〕，改 spawn 后补写须先改 05 §1.1 写点条款——文档先行）}；写点 = 装载序对此形插件装载成功尾恰一笔（非 diff 幂等——装载 provenance 行为流，每次装载 = 一次事实，marketplace/sources「成功尾恰一笔」同族；spawn 异步成败不阻装载账）；失败路径零落账（清单坏形拒载在合成序即拒、MCP_CONNECT_FAILED 连接失败均不记——拒路径零审计律）；试件行零落盘（--plugin-file 不变式 1——opens/lifecycle/grants 同律滤除）；写入者 = host 装配根装载序（audit 流单写者律、核心词身份双闸）；载体 = audit_events',
  },
  {
    type: 'job/start',
    category: 'log-only',
    owner: 'subagent',
    tier: 'stable',
    description:
      '后台任务起跑账（仅写入拥有者会话日志，永不进入模型上下文；载荷含 jobId、kind、name、owner、startedAt，jobId 取本条事件序号形 job-<seq>；无会话日志载体的触发器任务不落本词）',
  },
  {
    type: 'job/end',
    category: 'log-only',
    owner: 'subagent',
    tier: 'stable',
    description:
      '后台任务终态账（仅写入拥有者会话日志，永不进入模型上下文；first-wins 封口，status 取 completed/failed/killed 及恢复合成专用值 lost，运行期任何结算路径禁写 lost；载荷含 jobId、status、at 与可选 detail、retry、childSessionId）',
  },
  {
    type: 'plan/mode',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '计划准入态 fold 真源（③B 批，05 §1.1 / 03 §10.5：载荷 {state: inactive|pending|active|exit-pending} 四值闭集，append 即切换、重放即恢复、无旁路文件真源；canonical 计划文件路径按当前 sessionId 派生、不进载荷；永不进模型上下文）',
  },
  {
    type: 'plan/approved',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '计划批准事实与注入依据（③B 批，05 §1.1 / 03 §10.5：载荷 {sha256}；用户批准后按该哈希自不可变快照 blob 读出正文并以 source=approved-plan-injection 注入实现轮，保证批准字节与注入字节严格一致；永不进模型上下文）',
  },
  {
    type: 'plan/reviewed',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '计划退出审阅问卷结果留账（③B 批，05 §1.1 / 03 §10.5：载荷 {outcome: approve|keep|unknown} 三值闭集；approve 与 plan/approved 同组连续落账，keep/unknown 迁回 active；永不进模型上下文）',
  },
  {
    type: 'plan/frozen-snapshot',
    category: 'log-only',
    owner: 'conversation',
    tier: 'stable',
    description:
      '退出冻结快照元数据记录（③B 批，05 §1.1 / 03 §10.5：载荷 {sha256, bytes}；冻结正文落盘于内容寻址 blob 域 <dataDir>/sessions/<sessionId>/plan-blobs/<sha256>、不进事件账；超帽直接拒 ExitPlanMode 且不截断；永不进模型上下文）',
  },
];

/** 核心词类型名清单（核心词保护判据——registerEventType 拒收） */
export const CORE_EVENT_TYPE_NAMES: readonly string[] = CORE_EVENT_TYPES.map((m) => m.type);

/** 注册表本体（type → 目录条目）；模块加载时灌入核心词 */
const registry = new Map<string, EventTypeMeta>();
for (const meta of CORE_EVENT_TYPES) registry.set(meta.type, meta);

/**
 * 注册事件类型（插件扩展唯一入口；宿主件自管类型已列核心表）。
 *
 * 两类拒收（均 fail-loud）：
 *  - 核心词身份：SESSION_CORE_TYPE_FORBIDDEN（防装载面伪造宿主词汇——
 *    与 session append 侧词汇检查同判据双闸）；
 *  - 注册冲突：PLUGIN_EVENT_TYPE_CONFLICT（03 §2.7 指派——装载面统一
 *    插件域码：core 件与用户插件同走 registerSessionEventType 动词，
 *    撞名按动词域拒收不分调用方身份）。
 */
export function registerEventType(meta: EventTypeMeta): void {
  if (CORE_EVENT_TYPE_NAMES.includes(meta.type)) {
    throw new BaseError(
      'SESSION_CORE_TYPE_FORBIDDEN',
      `事件类型 ${meta.type} 是核心词汇——拒绝装载面注册/伪造（宿主身份词）`,
    );
  }
  const existing = registry.get(meta.type);
  if (existing) {
    throw new BaseError(
      'PLUGIN_EVENT_TYPE_CONFLICT',
      `事件类型 ${meta.type} 重复注册：${existing.owner}（彼） vs ${meta.owner}（此）`,
    );
  }
  registry.set(meta.type, meta);
}

/** 判别事件类型是否已注册（session append 词汇检查的判据源） */
export function isKnownEventType(type: string): boolean {
  return registry.has(type);
}

/** 事件类型目录条目查询（未注册返回 undefined；类别/归属消费面用） */
export function getEventTypeMeta(type: string): EventTypeMeta | undefined {
  return registry.get(type);
}

/** 全量目录枚举（生成目录 / CI 校验用） */
export function listEventTypes(): EventTypeMeta[] {
  return [...registry.values()];
}
