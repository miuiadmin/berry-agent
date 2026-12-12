#!/usr/bin/env node
/**
 * 模块 DAG 拓扑门禁 v0（07 篇 §7.1 门禁 ①；重建清单 #1——从零自建，边表真源 =
 * 02 篇 §4.1 模块表「依赖（仅允许）」列逐席转录）。
 *
 * 执法维度（本版在场四项；深挖面册双向棘轮 / 非 .ts 白名单随落码批接入；
 * 计数锚已随 W5 批维度 6 接入）：
 *   1. 相对导入跨模块必须走边表白名单——同模块内相对导入自由；
 *   2. 裸导入按模块分账白名单（node:* 全局；包依赖只准进指定模块——
 *      native 隔离律：better-sqlite3 只准 persist；说明符形 = 静态两形 +
 *      动态字面量 import('pkg') 形——I-infra 批 2026-09-21 第三支封动态
 *      整类假绿缝，相对动态形不入账见 importSpecifiers 头注裁量）；
 *   3. 跨模块导入只准走公开面（index/types/events 三名）——
 *      深挖实现面即红（深挖面册机制随存量深挖出现再立）；
 *   4. 边表键集 ⊆ 在场模块 ∪ 显式占位清单（02 §4.3 #4）——未在场模块的
 *      边不判死边；在场模块的「声明未用」死边暂不执法（单模块期无意义，
 *      随第二模块落码启用双向执法）。
 *
 * 测试文件豁免（02 §4.3 #4 两账分离）：harness 全真组合跨模块合法——
 * 用例证据只计产码 import。
 *
 * W5 批（2026-09-15 拓扑门禁强化）两腿：
 *   5. SDK 包产码（packages/berry-agent-sdk/src）入扫描面——SDK 包不是
 *      29 席 DAG 成员、不执法边表维度；执法面 = 裸包分账 + 相对导入落点
 *      收敛（指入主仓 src 的须命中公开面三名或深挖面册〔共享 DEEP_FACES
 *      ∪ SDK 专属册 SDK_DEEP_FACES〕；包内相对导入豁免）；
 *   6. 扫描面自检锚——独立 glob 真源（src 全树 + packages 下各包 src 全树）
 *      与实际被 importSpecifiers 消费的集合交叉对拍，任何差集即红（扫描根
 *      接线/收集器漂移信号）；输出行加「扫描文件 N / import 语句 M」计数。
 */
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 模块边表（29 席；02 篇 §4.1 依赖列全量转录——L3/L4 对 contracts 共边不省略。
 * 四次加席 26→27→28→29（2026-12-11 R141 core:request-user-input）注释计数随批更新。
 * 双区制布局（2026-10-17 ④试点件迁移落码批——02 §4.1 席位表双区制）：宿主区
 * 12 席居 src/<id>/；core: 迁移时 16 席（obs/goal（④试点批）+ exec/checkpoint/
 * skills（④批量迁移 A 腿）+ memory/subagent/issue（④批量迁移 B 腿）+ web/
 * browser/lsp/mcp（④批量迁移 C 腿）+ scheduler/webui/sdk/credentials
 * （④批量迁移 D 腿））全数迁件区 plugins/<id>/，第 17 席 request-user-input
 * 于 2026-12-11 R141 直接落件区（「暂留宿主区」过渡段收档；席位名与边关系
 * 两区同表单源，物理位置由 PLUGIN_ZONE 声明）。 */
const MODULE_EDGES = {
  // ===== 宿主区（src/<id>/——12 席）=====
  contracts: [],
  context: ['contracts'],
  session: ['contracts', 'context'],
  agent: ['contracts'],
  llm: ['contracts'],
  persist: ['contracts', 'session'],
  tools: ['contracts', 'context'],
  safety: ['contracts', 'context', 'tools'],
  compaction: ['contracts', 'session'],
  channels: ['contracts', 'context', 'agent'],
  conversation: ['contracts', 'context', 'agent', 'session', 'persist', 'tools', 'safety'],
  host: [
    'contracts',
    'context',
    'session',
    'agent',
    'llm',
    'persist',
    'tools',
    'safety',
    'compaction',
    'channels',
    'conversation',
    'skills',
    'memory',
    'subagent',
    'exec',
    'mcp',
    'web',
    'browser',
    'lsp',
    'checkpoint',
    'scheduler',
    // 件区席位（host→plugins/<id> 为装配根引用——④试点+批量迁移批全迁后
    // 不再逐件计数；件本体纯库不 import host，唯一反向指向是宿主
    // 消费件；02 §4.1 host 行「全部」的落码同步笔）
    'goal',
    'obs',
    'webui',
    // 2026-09-06 issue 模式件立题批入册 26→27（02 §4.1 #27 席——host 行
    // 「全部」的落码同步笔；批 16 起消费）
    'issue',
    // 批 13e-3 起消费（daemon 编舞件 serve-daemon 经 sdk 公开面消费
    // createSdkHttpFace/三防线判定器——02 §4.1 host 行「全部」的落码同步笔）
    'sdk',
    // c-2 存储腿起消费（迁移机械聚合——HOST_MIGRATION_TAIL 拼
    // CREDENTIALS_MIGRATION；02 §4.1 host 行「全部」的落码同步笔）
    'credentials',
    // Wave 3b R141 多问题提问工具件（03 §2.2 L120——host 装配注册 core:request-user-input）
    'request-user-input',
  ],
  // ===== 件区（plugins/<id>/——④试点批先迁 2 席 + ④批量迁移 A 腿 3 席
  // 〔exec/checkpoint/skills〕+ ④批量迁移 B 腿 3 席〔memory/subagent/issue〕+
  // ④批量迁移 C 腿 4 席〔web/browser/lsp/mcp〕+ ④批量迁移 D 腿 4 席
  // 〔scheduler/webui/sdk/credentials——「暂留宿主区」段随批收档、席位
  // 注释承载的入册批次史原样随迁〕；物理位置单源 = PLUGIN_ZONE）=====
  goal: ['contracts', 'context', 'persist', 'session'],
  obs: ['contracts', 'persist'],
  skills: ['contracts', 'context'],
  exec: ['contracts', 'context', 'safety', 'tools'],
  checkpoint: ['contracts', 'context', 'tools', 'persist'],
  memory: ['contracts', 'context', 'session', 'persist'],
  subagent: ['contracts', 'context', 'session', 'agent'],
  issue: ['contracts', 'context'],
  web: ['contracts'],
  browser: ['contracts', 'web', 'persist'],
  lsp: ['contracts', 'context'],
  mcp: ['contracts', 'context'],
  scheduler: ['contracts', 'context', 'persist'],
  webui: ['contracts', 'channels'],
  sdk: ['contracts', 'channels'],
  // 2026-09-08 c-1 凭证代管件规范先行批入册 27→28（02 §4.1 #28 席）；c-2
  // 存储腿起在场（契约词面件 + 表扩容迁移 v7——deps {contracts, persist}
  // 〔persist 真边消费 MigrationSpec；图示对 contracts 共边按图例省略〕；
  // 读腿 ctx.secrets/注入腿/人面/oauth 随 c-3..c-6 逐笔扩）
  credentials: ['contracts', 'persist'],
  // Wave 3b R141 内建模型工具件 request_user_input（03 §2.2 L120——纯工具件只依赖 contracts）
  'request-user-input': ['contracts'],
};

/** 在场模块集（占位清单语义：边表其余键 = 显式占位、不判死边；落码逐批迁移进来） */
const PRESENT_MODULES = new Set([
  'contracts',
  'context',
  'session',
  'persist',
  'llm',
  'agent',
  'tools',
  'safety',
  'compaction',
  'channels',
  // 批 11b 起在场（契约先行起面——11c-11f 纵切逐批充实）
  'conversation',
  // 批 12a 起在场（host 装配根契约笔——本笔实际触达 contracts 单边，
  // 24 deps 全边预登记兑现随 12b-12e 逐笔落码）
  'host',
  // 批 14c 起在场（core:web 纯逻辑腿——deps 单边 contracts；装载态集成
  // 归批 12 装载面后装配批）
  // 〔2026-10-17 ④批量迁移 C 腿：物理位置迁 plugins/web/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'web',
  // 批 14a 起在场（core:exec 纯逻辑腿——spawn 管道/bash 工具件/git 摘要件，
  // deps {contracts, context, safety, tools}；装载态 scope.provide('exec') 归
  // 批 12 装载面后装配批）。
  // 〔2026-10-17 ④批量迁移 A 腿：物理位置迁 plugins/exec/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'exec',
  // 批 14b 起在场（core:skills 纯逻辑腿——SKILL.md 装载/发现六位序列/注册表/
  // 渐进披露/skill_manage，deps {contracts, context}；装载态集成（标准层装配 +
  // skills_change 桥）归批 12 装载面后装配批，出厂技能件内容挂 07 出厂清单定名批）。
  // 〔2026-10-17 ④批量迁移 A 腿：物理位置迁 plugins/skills/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'skills',
  // 批 13e 起在场（core:sdk 件——HTTP+SSE 传输与 MCP 包装承载位〔02 §4.1
  // #26 席：L4、deps contracts+channels 与 webui 同构〕；13e-1 起域 = 端点
  // 词面/开面配置/三防线判定器，传输实装 13e-2、daemon 13e-3；MCP 包装 13f）
  // 〔2026-10-17 ④批量迁移 D 腿：物理位置迁 plugins/sdk/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'sdk',
  // 批 15a 起在场（core:scheduler 纯逻辑腿——jobs 表/进程内挂钟/抢占/
  // DiscoveryGates/cron 可选后端//tick 处理器，deps {contracts, context,
  // persist}；装载态集成〔ctx.schedule、channels /tick 注册、--tick CLI、
  // GateFacts 宿主收集〕归批 12 装载面后装配批）
  // 〔2026-10-17 ④批量迁移 D 腿：物理位置迁 plugins/scheduler/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'scheduler',
  // 批 15b 起在场（core:goal 纯逻辑腿——goals 表族/计划态跨轮 fold/续跑触发
  // wakeGate 双帽+停滞硬停/预算双轨/挂钟窄面 GoalJobsFace 词面独立，deps
  // {contracts, context, persist, session}〔context/session 占位——装载态
  // 接线随装配批消费〕；goalScopeFor 闭包经 conversation 可选参数已零边落地）。
  // 〔2026-10-17 ④试点件迁移落码批：物理位置迁 plugins/goal/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'goal',
  // 批 15c 起在场（core:subagent 纯逻辑腿——ctx.jobs 注册表/SubagentProvider
  // 委派机器/派生面/结算通知/通用+声明式工具，deps {contracts, context,
  // session, agent}〔session/agent 占位——in-process 真工厂与装载态接线归
  // host 装配批〕；声明式 def 解析层住 skills〔agents.ts——06 §11.6〕，
  // onSettled→goal 折叠腿经组合根闭包零边落地）
  // 〔2026-10-17 ④批量迁移 B 腿：物理位置迁 plugins/subagent/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'subagent',
  // 批 15d 起在场（core:checkpoint 纯逻辑腿——pre-mutation 守门捕获/
  // blob 内容寻址仓/manifest 裁剪帽+/rewind 两段事务，deps {contracts,
  // context, tools, persist}〔context/tools 声明未用——gate 监听器挂载与
  // 管道 sessionId 透传归 host 装配批消费，persist 单边 resolveDataDir 已用；
  //先例同 subagent session/agent 占位〕；装配位 = safety 行之后的
  // tools_pre_execute 监听 + TUI /rewind 命令注册〔挂批 12〕。
  // 〔2026-10-17 ④批量迁移 A 腿：物理位置迁 plugins/checkpoint/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'checkpoint',
  // 批 16 起在场（core:issue 纯逻辑腿——无人值守 issue→PR 编排件〔03
  // §10.7〕：GitHub 源后端/过滤归一/轮询水位/webhook 验签路由/issue_get/
  // enqueue 四闸+runOne 编舞+orphanScan，deps {contracts, context}〔context
  // 占位——装载态接线随装配批消费〕；兄弟件全经窄面注入〔IssueJobsFace/
  // IssueSchedulerFace/IssueStoreStateFace/IssueWorktreeFace 词面独立律——
  // compat.test 互证〕；headless 会话面 IssueSessionFace 装配批实装）
  // 〔2026-10-17 ④批量迁移 B 腿：物理位置迁 plugins/issue/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'issue',
  // 批 17a-2 起在场（core:mcp 纯逻辑腿——stdio 行帧 JSON-RPC 手写最小桥
  // 〔03 §10.1 六条款〕：行帧卫生双防线/一服务器一桥〔握手-分页-调用-关停〕
  // /注册面爆炸防线〔≤20 原生复合名、>20 目录三动作〕/apply 异步发现零阻塞
  // +scope 回卷，deps {contracts, context}；spawn/注册/作用域全经窄面注入
  // 〔McpSpawnFace 等——compat.test 真 SpawnPipeline 互证〕；装载态集成归
  // 批 12 装载面后装配批）
  // 〔2026-10-17 ④批量迁移 C 腿：物理位置迁 plugins/mcp/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'mcp',
  // 批 17a-3 起在场（core:lsp 纯逻辑腿——Content-Length 帧手写 + 惰性
  // per-(server, rootUri) 实例 + 诊断回流〔03 §10.2 六条款〕：帧资源卫生
  // 双帽〔攒头 16KiB/攒正文 16MiB 声明即拒〕/扩展名路由声明序首/惰性握手
  // 窗 scope 活查/3 连败熔断复位走 /reload/Full 全文同步盘真相/诊断
  // version 对齐/write-edit 后 post 注入 contained 铁律/queryDiagnostics
  // goal seam fail-closed，deps {contracts, context}；spawn/注册/作用域/
  // 事件/盘读全经窄面注入〔LspSpawnFace 等——compat.test 真 SpawnPipeline
  // + 真 fs 互证〕；装载态集成归批 12 装载面后装配批）
  // 〔2026-10-17 ④批量迁移 C 腿：物理位置迁 plugins/lsp/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'lsp',
  // 批 17b 起在场（core:browser 纯逻辑腿——CDP 手写最小桥 + 引擎发现序 +
  // 工具面十件〔03 §10.3〕：引擎发现四步〔显式覆盖 fail-loud/知名位+PATH/
  // 数据目录专用引擎/诚实缺席不自动下载〕/惰性首用 spawn〔--headless=new +
  // --remote-debugging-port=0 stderr 侦听行发现〕/browser 级单连接 flat
  // session 事件分流/per-session BrowserContext 隔离/两级 300s 闲置回收/
  // navigate 经 web 卫生单源第三消费位，deps {contracts, web}〔persist 席
  // 边 v1 留白——账本/截图走数据目录文件面〕；spawn/ws/注册/作用域全经窄面
  // 注入〔BrowserSpawnFace 等——compat.test 真 SpawnPipeline + 真全局
  // WebSocket 互证〕；logger 窄面注入〔本件无 context 边〕；装载态集成归
  // 批 12 装载面后装配批）
  // 〔2026-10-17 ④批量迁移 C 腿：物理位置迁 plugins/browser/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'browser',
  // 批 18a 起在场（core:webui 服务端核心——Web 通道〔03 §10.4〕：微路由
  // 五撮〔node:http 手写〕+ SSE 信封三族〔帧合成钉死/30s ping/90s 写侧
  // 看门狗/连接帽 16 超帽 503〕+ 跨入口审批〔pending registry decide 只
  // resolve 绝不写 durable + 行回卷丢弃性清槽〕+ 回环三防线 + token 件
  // 本体保证，deps {contracts, channels}〔channels 真边消费 UiBackend/
  // TodoItem/SessionEnvelope——claim 桥即 UiBackend 第四实装〕；会话族/
  // 投影读/补全族全经窄面注入〔WebuiSessionsFace 等——词面独立律结构兼容
  // host 装配桥真身，compat 互证归 host 装配批〕；SPA 客户端腿批 18a-2
  // 已落〔client 树自持 protocol 视界零服务端导入〕，host `--port` 接线
  // 归 host 装配批）
  // 〔2026-10-17 ④批量迁移 D 腿：物理位置迁 plugins/webui/（件区——
  // PLUGIN_ZONE 单源；SPA 客户端树 client/ 随件整体迁位）；装载轨零变
  // （core-plugins.ts 注册表官方引用形）〕
  'webui',
  // 批 18b 起在场（core:obs 纯逻辑腿——观测面〔03 §10.8〕：rollup 自管库
  // 〔经 persist aux 面 openAuxDatabase 开库——主库零 schema 残迹、可禁用
  // = 文件不在场〕+ 两粒度三表一视图 + 水位−1h 重叠窗幂等摄取〔脏桶
  // DELETE+INSERT 整体重算〕+ 闭日物化 + 告警「只通知不执法」〔hasAudience
  // 前置不耗冷却〕+ obs_query 只读工具，deps {contracts, persist}；三窄面
  // 〔events/notify/audience〕词面独立律结构兼容宿主真身——装配批直传；
  // 装载态集成归批 12 装载面后装配批）。
  // 〔2026-10-17 ④试点件迁移落码批：物理位置迁 plugins/obs/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'obs',
  // 批 18c 起在场（core:memory 使用进化机制〔06 篇〕：表族三迁移槽占
  // v4/v5/v6〔memories+FT5 external-content trigram 投影/效用两列/持有面
  // 三列+版本链+访问日志〕+ 入库单点 DAO〔写前 secret 扫描拒写 +
  // MEMORY_ENTRY_INVALID 坏形拒——四写点汇入 ingest 同一入口〕+ 合并三分支
  // 纯函数〔exact→polarity→fuzzy 判序；Jaccard 交并比 0.74 钉死/极性四对
  // 词边界/新胜旧条纯状态变更不追加版本、旧胜对称吸收——落码定形注〕+
  // 效用综合分，deps {contracts, context, session, persist}〔context/session
  // 占位——提取即时路〔18c-3〕与跨会话检索〔18c-6〕落码批消费；persist
  // 真边消费 SqliteDatabase/MigrationSpec〕；工具面九件/周期路/晋升桥/
  // 持有面动词随 18c-2..8 逐笔扩；迁移 export-only——host 装配根机械聚合）
  // 〔2026-10-17 ④批量迁移 B 腿：物理位置迁 plugins/memory/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'memory',
  // c-2 存储腿起在场（core:credentials 凭证代管面〔03 §10.9〕：契约词面件
  // 〔namespace 值域 'host' | 'plugin:<id>' + meta 键约定 source/expired——
  // 词面单源〕+ credentials 表扩容迁移 v7〔namespace 归属列 + 复合主键
  // (namespace, provider) + 既有行回填 'host'〕，deps {contracts, persist}；
  // 读腿 ctx.secrets〔受理制 + credentials.read-cross 高危面第四枚〕/注入腿
  // env 白名单/人面命令/oauth 授权流随 c-3..c-6 逐笔扩；迁移 export-only——
  // host 装配根机械聚合进 HOST_MIGRATION_TAIL）
  // 〔2026-10-17 ④批量迁移 D 腿：物理位置迁 plugins/credentials/（件区——
  // PLUGIN_ZONE 单源）；装载轨零变（core-plugins.ts 注册表官方引用形）〕
  'credentials',
  // Wave 3b R141 多问题提问内建工具件（plugins/request-user-input/）
  'request-user-input',
]);

/** 裸导入白名单（产码账；测试账豁免整个检查）——node:* 全局放行，包按模块分账 */
const NODE_BUILTIN = /^node:/;
const MODULE_EXTERNALS = {
  // pi-ai 裸导入仅 llm（07 篇栈纪律）：主包 + 三子路径（内置 provider 全家桶 /
  // Anthropic-first lazy api / OpenAI chat-completions lazy api——主包出口不含
  // providers/* 与 api/*，package.json exports 子路径即官方形态）
  llm: [
    '@earendil-works/pi-ai',
    '@earendil-works/pi-ai/providers/all',
    '@earendil-works/pi-ai/api/anthropic-messages.lazy',
    '@earendil-works/pi-ai/api/openai-completions.lazy',
  ],
  // get-east-asian-width 裸导入仅 channels（07 篇 §2.1 精确锁）：自研 TUI 引擎
  // width 件的 EAW 分类数据面（2026-09-06 TUI 栈改裁换防——pi-tui 出列、此包入替）
  // get-east-asian-width = TUI width 件 EAW 分类；typebox 主包 + value 子路径
  // = sdk 线协议请求面深校验 schema 件（03 §10.6「每动词 typebox schema 校验
  // 后消费」——批 13e 接入；schema 层宿主件直用同律）；ignore = @-mention
  // 补全全库行走 gitignore 语义匹配（07 篇 §2.3 ignore 行多消费者——@ 文件
  // 全库模糊腿批 channels/tui/autocomplete 入列）
  channels: ['get-east-asian-width', 'typebox', 'typebox/value', 'ignore'],
  persist: ['better-sqlite3'],
  // typebox 主包 + value 子路径（07 篇栈纪律：schema 层——工具参数面；宿主件
  // 直用合法，插件侧一律走虚拟键三转发——与 llm 的 pi-ai 同款分账执法）；
  // ignore 包（07 篇 §120：gitignore 语义匹配——检索族遍历消费者之一）
  tools: ['typebox', 'typebox/value', 'ignore'],
  // conversation 的 todo 工具件参数面（07 篇 schema 层同律——宿主件直用；
  // 11e 落码批起用）
  conversation: ['typebox'],
  // compaction 的 typebox（ccr_retrieve 检索工具参数面——05 §2.1 压缩可逆性
  // CCR 批；schema 层宿主件直用同律）
  compaction: ['typebox'],
  // web 的 fetch 工具参数面（07 篇 schema 层同律——core: 官方件同仓宿主侧
  // 直用；14c 落码批起用）+ undici（2026-09-14 rb 批——连接级 DNS 钉死只用
  // Agent 类构造 connect.lookup；钉版 8.10.2 直依赖入册 07 §2.1，07 篇精确
  // 锁同表分账）
  web: ['typebox', 'undici'],
  // exec 的 bash 工具参数面（07 篇 schema 层同律；14a 落码批起用）
  exec: ['typebox'],
  // goal 的 todo 工具参数面（goal 段扩语义 schema——07 篇 schema 层宿主件
  // 直用同律；15b 落码批起用）
  goal: ['typebox'],
  // webui 的 typebox 主包 + value 子路径（微路由「JSON 均 typebox 校验后
  // 消费」——03 §10.4 批 18a 落码；schema 层宿主件直用同律）+ react 族四键
  // （批 18a-2 SPA 客户端腿——07 §4.2 栈钉定 React + Vite + Tailwind；
  // react/react-dom/react-dom/client/react-markdown，vite/tailwind 是构建
  // 期工具不入 src 产码账）
  webui: ['typebox', 'typebox/value', 'react', 'react-dom', 'react-dom/client', 'react-markdown'],
  // skills 的 yaml（SKILL.md frontmatter 解析物化双用——07 篇 §2 钉定）/ignore
  // （gitignore 语义匹配——发现层遍历消费者，07 篇 §120 多消费者）/typebox
  // （skill_manage 参数面——schema 层宿主件直用同律；14b 落码批起用）
  skills: ['yaml', 'ignore', 'typebox'],
  // subagent 的 typebox（agent / agent_<name> 委派工具参数面——schema 层
  // 宿主件直用同律；15c 落码批起用）
  subagent: ['typebox'],
  // checkpoint 的 ignore（walk 域 gitignore 语义匹配——发现层遍历三副本
  // 同判；15d 落码批起用）
  checkpoint: ['ignore'],
  // issue 的 typebox（issue_get 只读工具参数面——schema 层宿主件直用同律；
  // 16c 落码批起用）
  issue: ['typebox'],
  // lsp 的 typebox（diagnostics/symbols/definitions/references 静态四件
  // 参数面——schema 层宿主件直用同律；17a-3 落码批起用）
  lsp: ['typebox'],
  // browser 的 typebox（十工具参数面——schema 层宿主件直用同律；17b-3
  // 工具面批起用）
  browser: ['typebox'],
  // obs 的 typebox（obs_query 只读工具参数面——schema 层宿主件直用同律；
  // 18b 落码批起用）
  obs: ['typebox'],
  // memory 的 typebox 主包 + value 子路径（工具面九件参数面 + 18c-5 周期路
  // review 候选/整理计划 schema 深校验——schema 层宿主件直用同律）
  memory: ['typebox', 'typebox/value'],
  // request-user-input 的 typebox（request_user_input 模型工具参数 schema——schema 层宿主件直用同律）
  'request-user-input': ['typebox'],
  // host 的装载器件（07 篇 §1/L122：jiti 免编译直载用户插件住 host；typebox/
  // value 子路径 = 启用行 config 值校验 + run --output-schema 收场深校验〔07
  // §5 落码定形注⑦：末条 assistant 文本单一 JSON 的 typebox 深校验〕——schema
  // 层宿主件直用同律，插件侧一律走虚拟键三转发；批 12d 落码起用）；yaml =
  // 启用清单 enabled.yaml 读侧解析（03 §5.3；批 12f-2b 装配批起用）；typebox
  // 主包 = 插件生命周期模型工具族参数面（03 §5.6 八件——task #89 笔三起用，
  // obs/memory 同律）+ import type TSchema 校验参数型面〔07 §5 定形注⑦同笔：
  // c924c16 起用——原注册笔误加重复 host 前键、被既存键整条遮蔽为死码，
  // 2026-09-15 spec-align 批删并注释，值恒并集零行为变化〕；typebox/compile
  // 子路径 = 缺省虚拟面六键装载位（loader.ts loadDefaultVirtualFaces 动态
  // import——批 12d 早于批 12f-2b 登记批、子路径漏册而门禁因不扫动态形从未
  // 拦下；I-infra 批 2026-09-21 随动态形入扫补册——子路径逐一人册系本表惯例）
  host: ['jiti', 'typebox', 'typebox/value', 'typebox/compile', 'yaml'],
};

/** 跨模块导入允许命中的公开面文件名（02 §4.3 #2 契约面三名——2026-09-07
 * 理念成文批名册收敛：contract 除名〔全仓零使用〕，与本行旧注「四名」及
 * 旧假引「02 §4.3 #2 契约面四名」同笔勘正——02 原文彼时只列两名，门禁
 * 不得引注不存在的口径；三名 = index/types/events 与代码实况对齐） */
const PUBLIC_FACES = new Set(['index.ts', 'types.ts', 'events.ts']);

/** 深挖面册（02 §4.3 #2 例外清单——逐条例外非通例，新条目注明来源批与
 * sanctioned 依据）。首条（2026-09-07 host 批 12f-2b）：contracts/api.ts
 * 的 internal 桶机制符号（API 治理批 2 分桶——materializeHostFace 等；
 * contracts/index.ts 头注明文「内核消费全深导 contracts/api.js」）内核侧
 * 消费深导 sanctioned——规范侧例外句同批落 02 §4.3 #2。面册外深挖仍即红。 */
const DEEP_FACES = {
  contracts: ['api.ts'],
};

/** SDK 包产码专属深挖面册（W5 批任务①随扫描面入册）。与共享 DEEP_FACES
 * 分立的原因：共享册条目等于授权全部持边模块深挖该面（入册即放松 src 侧
 * 执法——工具面只收紧不放松）；SDK 包产码的既有深挖属打包形态 sanctioned
 * 例外（03 §10.6 批 13f 落码定形：SDK 包类型面/线协议消费「同仓单源、零
 * 拷贝漂移——构建时编译入包」；rl 发布道批 dist 最小闭包 263 件形态）。
 * 不走公开面桶的理由：channels/index 桶拉入整 channels+context+agent
 * 运行时闭包与 get-east-asian-width 传递依赖（非 SDK 包依赖账）——发布物
 * 材质性膨胀。面册外深挖仍即红；新条目须注明 sanctioned 依据。 */
const SDK_DEEP_FACES = {
  // SDK 线协议单源件（protocol.ts = SDK_PROTOCOL_VERSION/帧与请求词面；
  // jsonl.ts = NDJSON 行帧编解码四函数——SDK 包 client/stdio/http/types
  // 四件 type+value 消费，channels 侧头注「协议核心代码位与通道核同体」）
  channels: ['sdk/protocol.ts', 'sdk/jsonl.ts'],
  // 审批应答词面（ApprovalAskAnswer 四值闭集——SDK types.ts 策展点名
  // re-export 消费；contracts/index 整桶出口会拉全 contracts 运行时面）
  contracts: ['approval.ts'],
};

/** SDK 包产码裸导入白名单（与 MODULE_EXTERNALS 同款分账形态）。真源 =
 * packages/berry-agent-sdk/package.json dependencies（typebox——运行时
 * schema 依赖；本批扫描时点 src 产码尚无消费位，账面先随包声明登记；
 * value 子路径与主包同账——MODULE_EXTERNALS 各席同款） */
const SDK_PACKAGE_EXTERNALS = ['typebox', 'typebox/value'];

/** 被检仓根——env 根缝 CHECK_TOPOLOGY_ROOT 供守护炮自测注入夹具根（07 篇
 * §7.4 #10：净树 exit 0 + 已知违规夹具 exit 1，与门禁同一进程形态）；
 * 缺省 = 当前工作目录（门禁原形态不变） */
const ROOT = process.env.CHECK_TOPOLOGY_ROOT ?? process.cwd();
const SRC = join(ROOT, 'src');
/** 件区根（plugins/<id>/——2026-10-17 ④双区制批链起：core:obs/core:goal
 * （试点批）与 exec/checkpoint/skills（④批量迁移 A 腿）及 memory/subagent/
 * issue（④批量迁移 B 腿）与 web/browser/lsp/mcp（④批量迁移 C 腿）及
 * scheduler/webui/sdk/credentials（④批量迁移 D 腿——迁移时 core: 16 席全数迁入；
 * 第 17 席 request-user-input 于 2026-12-11 R141 直接落件区）
 * 迁入；夹具根可能无 plugins/ 树，消费位 existsSync 先判） */
const PLUGINS = join(ROOT, 'plugins');
/** SDK 包产码根（W5 任务①入扫描面——packages/berry-agent-sdk/src；夹具根
 * 可能无 packages/ 树，消费位 existsSync 先判） */
const SDK_PACKAGE_SRC = join(ROOT, 'packages', 'berry-agent-sdk', 'src');
const violations = [];

/** 实际被 importSpecifiers 消费的文件集（相对 ROOT 的 posix 路径）——扫描面
 * 自检锚的受检侧真源（W5 任务②） */
const scannedFiles = new Set();
/** import 语句总数（输出行计数锚） */
let importStatementCount = 0;

/** 相对 ROOT 的 posix 风格路径（对拍与违规消息统一用——glob 返回值原生 posix） */
function posixRel(file) {
  return relative(ROOT, file).split(sep).join('/');
}

/** 测试文件判定（*.test.* 豁免两账分离）——收集器与 glob 真源共用同一谓词：
 * 自检锚只对拍「根覆盖/接线」漂移，谓词本身单源不生双源漂移 */
function isTestFileName(name) {
  return name.includes('.test.');
}

/** 递归收集 src 下产码 .ts/.tsx（*.test.* 豁免两账分离——批 18a-2 起 .tsx
 *  入账：SPA 客户端树） */
function collectSourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectSourceFiles(full));
    else if ((name.endsWith('.ts') || name.endsWith('.tsx')) && !isTestFileName(name)) out.push(full);
  }
  return out;
}

/** 文件归属席位（双区制：宿主区 = src 首段；件区 = plugins 次段——02 §4.1
 * 席位表双区制，2026-10-17 ④试点件迁移落码批）。返回 null = 区内顶层散
 * 文件（两区通例——记违规）；区外路径返回 undefined 形 'escape'（跳区违规）。
 * root 字段 = 席位物理根（面名计算单源）。 */
function seatOf(file) {
  const relToSrc = relative(SRC, file);
  if (!relToSrc.startsWith('..') && !isAbsolute(relToSrc)) {
    const parts = relToSrc.split(sep);
    return parts.length > 1 ? { zone: 'src', mod: parts[0], root: join(SRC, parts[0]) } : null;
  }
  const relToPlugins = relative(PLUGINS, file);
  if (!relToPlugins.startsWith('..') && !isAbsolute(relToPlugins)) {
    const parts = relToPlugins.split(sep);
    return parts.length > 1 ? { zone: 'plugins', mod: parts[0], root: join(PLUGINS, parts[0]) } : null;
  }
  return 'escape';
}

/** 件区席位清单（物理位置单源——席位名与边关系仍在 MODULE_EDGES 单表；
 * core: 17 席全数入册＝迁移批 16 席（试点批 2 席 + ④批量迁移 A-D 腿 14 席）
 * + R141 第 17 席 request-user-input——D 腿收尾、「暂留宿主区」清零）。
 * plugins/ 下目录不入本清单即
 * fail-loud（未入册件区目录——立题档硬约束 3 执法面）。 */
const PLUGIN_ZONE = new Set([
  'goal',
  'obs',
  'exec',
  'checkpoint',
  'skills',
  'memory',
  'subagent',
  'issue',
  'web',
  'browser',
  'lsp',
  'mcp',
  'scheduler',
  'webui',
  'sdk',
  'credentials',
  'request-user-input',
]);

/** 席位入册判定（双区各按本区在册表）：宿主区席位不得是件区席位（双址即
 * 漂移信号——挪区批漏改 PLUGIN_ZONE 当场红）；件区目录必须同时入册
 * PLUGIN_ZONE 与 PRESENT_MODULES（未入册目录 fail-loud）。 */
function seatRegistered(seat) {
  if (!seat) return false;
  return seat.zone === 'plugins'
    ? PRESENT_MODULES.has(seat.mod) && PLUGIN_ZONE.has(seat.mod)
    : PRESENT_MODULES.has(seat.mod) && !PLUGIN_ZONE.has(seat.mod);
}

for (const file of [...collectSourceFiles(SRC), ...(existsSync(PLUGINS) ? collectSourceFiles(PLUGINS) : [])]) {
  const seat = seatOf(file);
  if (!seatRegistered(seat)) {
    // 走访即入 consumed 集（自检锚只对拍根覆盖漂移——已判违规文件不二次
    // 记账为「漏检」；其 import 语句未解析故不计入语句数）
    scannedFiles.add(posixRel(file));
    violations.push(
      `${relative(ROOT, file)}: 不属于任何在场模块（${
        seat && seat.zone === 'plugins'
          ? 'plugins/ 未入册件区席位（PLUGIN_ZONE）'
          : 'src 顶层散文件或件区席位残留宿主区（挪区批漏改 PLUGIN_ZONE？）'
      }）`,
    );
    continue;
  }
  const mod = seat.mod;
  const allowed = MODULE_EDGES[mod] ?? [];
  const externals = MODULE_EXTERNALS[mod] ?? [];
  const text = readFileSync(file, 'utf8');
  const specs = importSpecifiers(text);
  scannedFiles.add(posixRel(file));
  importStatementCount += specs.length;

  for (const spec of specs) {
    if (spec.startsWith('.')) {
      // 相对导入：解析目标真路径判席位归属（双区制——src 首段 / plugins
      // 次段）。件内子目录跳变（如 channels/tui → channels/engine 聚合面）
      // 真路径仍在同席位内——放行（件内子目录不受席执法）；跨席位才走
      // 边表。说明符写编译产物后缀 .js——归一化到 .ts 再解析。
      const targetPath = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
      const targetSeat = seatOf(targetPath);
      if (targetSeat === 'escape') {
        violations.push(`${relative(ROOT, file)}: 相对导入 ${spec} 跳出 src/plugins 两区扫描根`);
        continue;
      }
      if (!targetSeat) {
        violations.push(`${relative(ROOT, file)}: 相对导入 ${spec} 指向区内顶层散文件`);
        continue;
      }
      // 目标席位物理位置入册判定（双区制加固腿）：席位名过边表 ≠ 落点正确
      // ——错区指称（如件区文件 '../contracts/…' 落到 plugins/contracts/ 幻位、
      // 宿主区文件沿用旧 '../goal/…' 形）名对址错，tsc/node 当场断——门禁
      // 须同步红（错区锚即时爆，不待编译面）。目标席位按本区在册表核。
      if (!seatRegistered(targetSeat)) {
        violations.push(
          `${relative(ROOT, file)}: 相对导入 ${spec} 落点席位物理位置未入册（${targetSeat.zone}/${targetSeat.mod}——跨区指称须显式指回：宿主区 ../../src/<id>/、件区 ../../plugins/<id>/）`,
        );
        continue;
      }
      const target = targetSeat.mod;
      if (target === mod) continue; // 同席位件内（含平级子目录跳变）——自由
      if (!allowed.includes(target)) {
        violations.push(
          `${relative(ROOT, file)}: 跨模块导入 ${target} 未在边表（${mod} 允许：${allowed.join(', ') || '无'}）`,
        );
        continue;
      }
      // 公开面收敛：目标须命中三名之一（'../mod' 或 '../mod/index' 等价公开面；
      // 真路径已归一到 .ts——比对席位内相对面名）；深挖面册例外（DEEP_FACES）
      const face = relative(targetSeat.root, targetPath).split(sep).join('/');
      if (face && !PUBLIC_FACES.has(face) && !(DEEP_FACES[target] ?? []).includes(face)) {
        violations.push(
          `${relative(ROOT, file)}: 深挖 ${target} 实现面（${face}）——只准走公开面三名（面册例外见 DEEP_FACES）`,
        );
      }
    } else {
      // 裸导入：node:* 全局；包依赖按模块分账
      if (NODE_BUILTIN.test(spec)) continue;
      if (!externals.includes(spec)) {
        violations.push(
          `${relative(ROOT, file)}: 裸导入 '${spec}' 不在 ${mod} 模块白名单（node:* 全局 + ${externals.join(', ') || '无'}）`,
        );
      }
    }
  }
}

/** 从源文本提取全部 import 说明符（静态 import/export-from 两形 + 裸动态字面量
 * 形 import('pkg')——I-infra 批 2026-09-21 第三支：动态形原整类零扫描，任何模块
 * await import('better-sqlite3') 四门禁恒绿〔维度 2 假绿缝〕。动态形只入裸导入
 * 账（维度 2 执法面）：相对动态形（值位跨模块 + 类型位 import('./x').T 注记
 * 形——在场如 agent/types.ts 深挖用法）不入账，边表/面册维度的动态执法随
 * 规范先行批另立。 */
function importSpecifiers(text) {
  const specs = [];
  const re = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
  for (const m of text.matchAll(re)) specs.push(m[1] ?? m[2]);
  // 动态字面量形 import('pkg')：前导字符类与 host/import-gate 抽取器同款
  // （await/return/= 等值位形态皆命中——行首锚定形会漏 `const x = await
  // import('pkg')` 单行写法）；src 扫描与 SDK 扫描两消费位同享本函数。
  const dynamicRe = /(?:^|[\s;[(!,:=])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of text.matchAll(dynamicRe)) {
    const spec = m[1];
    // 相对动态形不入账（. 开头——含类型位注记形，见函数头注裁量）
    if (spec.startsWith('.')) continue;
    // 行注释内命中剥除：匹配位之前同段文本含「//」即注释体（import-gate 侧
    // 同形误伤由 fail-closed 保守面消化、本门禁侧真树须恒绿故须显式剥；块
    // 注释/字符串内同形不剥——残差与字面量抽取器固有界同族）
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    if (text.slice(lineStart, m.index).includes('//')) continue;
    specs.push(spec);
  }
  return specs;
}

// ---- SDK 包产码扫描（W5 任务①）----
// SDK 包不是 29 席 DAG 成员——不执法边表维度；执法面 = 裸包分账 +
// 相对导入落点收敛。packages/ 树缺席（夹具根形态）时整段跳过。
if (existsSync(SDK_PACKAGE_SRC)) {
  for (const file of collectSourceFiles(SDK_PACKAGE_SRC)) {
    const text = readFileSync(file, 'utf8');
    const specs = importSpecifiers(text);
    scannedFiles.add(posixRel(file));
    importStatementCount += specs.length;

    for (const spec of specs) {
      if (!spec.startsWith('.')) {
        // 裸导入：node:* 全局；包依赖按 SDK 包分账（native 隔离律同款覆盖）
        if (NODE_BUILTIN.test(spec)) continue;
        if (!SDK_PACKAGE_EXTERNALS.includes(spec)) {
          violations.push(
            `${posixRel(file)}: SDK 裸导入 '${spec}' 不在 SDK 包白名单（node:* 全局 + ${SDK_PACKAGE_EXTERNALS.join(', ') || '无'}）`,
          );
        }
        continue;
      }
      // 相对导入：解析目标真路径判落点（.js 后缀归一到 .ts——与 src 侧同律）
      const targetPath = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
      // 落点①：SDK 包 src 内——豁免（包内件组织自由，非 DAG 席）
      const relToSdkSrc = relative(SDK_PACKAGE_SRC, targetPath);
      if (!relToSdkSrc.startsWith('..') && !isAbsolute(relToSdkSrc)) continue;
      // 落点②：主仓两区（src/ + plugins/）内——公开面三名收敛（共享深挖面册
      // ∪ SDK 专属册）。plugins 分支 = 2026-10-17 ④批量迁移 D 腿随迁：SDK 包
      // src/http.ts 消费 plugins/sdk/types.js 公开面（sdk 席迁件区后跟进编译
      // 树 dist/plugins/** 随迁——SDK_PACK_ALLOWED 白名单同笔放行）
      let landed = false;
      for (const [zoneLabel, zoneRoot] of [
        ['src', SRC],
        ['plugins', PLUGINS],
      ]) {
        const relToZone = relative(zoneRoot, targetPath);
        if (relToZone.startsWith('..') || isAbsolute(relToZone)) continue;
        landed = true;
        const parts = relToZone.split(sep);
        const target = parts[0];
        const face = parts.slice(1).join('/');
        if (!face) {
          violations.push(`${posixRel(file)}: SDK 相对导入 ${spec} 指向主仓 ${zoneLabel} 顶层散文件`);
          break;
        }
        const deepAllowed = [...(DEEP_FACES[target] ?? []), ...(SDK_DEEP_FACES[target] ?? [])];
        if (!PUBLIC_FACES.has(face) && !deepAllowed.includes(face)) {
          violations.push(
            `${posixRel(file)}: SDK 深挖 ${target} 实现面（${face}）——只准走公开面三名（面册例外见 DEEP_FACES/SDK_DEEP_FACES）`,
          );
        }
        break;
      }
      if (landed) continue;
      // 落点③：扫描根之外（packages 其他角落 / 仓外）——红
      violations.push(`${posixRel(file)}: SDK 相对导入 ${spec} 跳出扫描根（SDK 包 src / 主仓 src / 主仓 plugins）`);
    }
  }
}

// ---- 扫描面自检锚（W5 任务②）----
// 独立 glob 真源与「实际被 importSpecifiers 消费的集合」交叉对拍：任何差集
// 即红。真源宽于扫描根是有意设计——packages/*/src/** 覆盖任意包目录，新增
// 包未接线扫描面（或收集器过滤器退化漏文件）在此立即爆红，而非静默漏检。
// plugins/** 同律（2026-10-17 ④试点件迁移落码批：件区树入双扫描根+真源
// 双侧——plugins/ 下未接线/漂移同等爆红）。
const globTruth = new Set(
  ['src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}', 'plugins/**/*.{ts,tsx}']
    .flatMap((pattern) => globSync(pattern, { cwd: ROOT }))
    .filter((p) => !isTestFileName(p)),
);
const missedByScan = [...globTruth].filter((p) => !scannedFiles.has(p));
const extraInScan = [...scannedFiles].filter((p) => !globTruth.has(p));
if (missedByScan.length > 0) {
  violations.push(
    `扫描面漏检 ${missedByScan.length} 文件（glob 真源有、扫描集无——检查扫描根接线/收集器）：${missedByScan.join(', ')}`,
  );
}
if (extraInScan.length > 0) {
  violations.push(
    `扫描集超出 glob 真源 ${extraInScan.length} 文件（收集器多收——两源根覆盖谓词漂移）：${extraInScan.join(', ')}`,
  );
}

// ---- 字面量键唯一自检（防再犯锁——2026-09-15 spec-align 批）----
// 缘起：MODULE_EXTERNALS 曾现重复 host 键——JS 字面量重复键后键覆盖前键、
// 前键注册笔整条遮蔽为静默死码，且生效白名单 = 后键超集时四门禁全绿零可见
// 信号。运行时无从查起（Object.keys 已去重），故以「自读源文本的键出现次数
// vs Object.keys 运行时键数」对拍执法：运行时键必在源文本至少出现一次，
// 两数不等即存在重复键（或抽取器漏键——同样红，fail-loud）。读自身真身
// （import.meta）不受 CHECK_TOPOLOGY_ROOT 夹具根影响。
for (const [name, table] of Object.entries({
  MODULE_EDGES,
  MODULE_EXTERNALS,
  DEEP_FACES,
  SDK_DEEP_FACES,
})) {
  const selfLines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n');
  const start = selfLines.findIndex((l) => l === `const ${name} = {`);
  if (start === -1) {
    // 锚失联 fail-loud：字面量改名/换声明形时自检随之失效——静默失效即防线失效
    violations.push(`字面量键唯一自检锚失联：源文本未见「const ${name} = {」声明行（抽取器与声明形漂移——修自检）`);
    continue;
  }
  const keys = [];
  for (let i = start + 1; i < selfLines.length; i++) {
    if (selfLines[i] === '};') break; // 块终止锚（列 0 闭合行）
    // 锚两空格缩进键行（裸标识符或单引号连字符键名，如 'request-user-input'）：注释行 // 起头不匹配、数组元素更深缩进不匹配
    const m = selfLines[i].match(/^  (?:'([A-Za-z0-9_-]+)'|([A-Za-z_]\w*)):/);
    if (m) keys.push(m[1] ?? m[2]);
  }
  if (keys.length !== Object.keys(table).length) {
    const counts = new Map();
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
    const dups = [...counts.entries()]
      .filter(([, n]) => n > 1)
      .map(([k, n]) => `${k} ×${n}`)
      .join(', ');
    violations.push(
      dups
        ? `${name} 字面量重复键（${dups}）——后键覆盖前键、前键注册笔为静默死码（源键 ${keys.length} vs 运行时键 ${Object.keys(table).length}）`
        : `${name} 字面量键账不平且无重复（源键 ${keys.length} vs 运行时键 ${Object.keys(table).length}）——抽取器漏键，键声明形漂移须修自检`,
    );
  }
}

if (violations.length > 0) {
  console.error(
    `lint:topology 红——${violations.length} 处违规（扫描文件 ${scannedFiles.size} / import 语句 ${importStatementCount}）：`,
  );
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(
  `lint:topology 绿——在场 ${PRESENT_MODULES.size} 模块 / 边表 ${Object.keys(MODULE_EDGES).length} 席（占位 ${Object.keys(MODULE_EDGES).length - PRESENT_MODULES.size}）/ 扫描文件 ${scannedFiles.size} / import 语句 ${importStatementCount}`,
);
