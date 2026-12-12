# 插件开发指南

本文自包含覆盖 berry-agent 插件的全部开发面：清单、装载、ctx 能力面、扩展点、快速试跑、测试（testkit）、错误码与发布。架构背景见[架构总览](./architecture.md)。

一切能力皆以插件装载。官方 17 件（`core:` 前缀）与社区插件走**同一装载纪律**——同一启用清单合成、同一 apply 契约（签名/装载时钟/回卷/查重）、同一 Kahn 依赖轮次；「第一方无私有车道」指此同轨面，不指装载机制单轨：官方件与宿主同仓同版本信任豁免，装载走引用形直调（免 jiti 求值与 import 门禁；装载裁决失败即宿主 fail-loud 拒启）；社区件走磁盘装载（jiti 求值 + import 三道白名单；装载失败行级隔离，不挡其余插件）。

## 插件是什么

一个插件 = 一个 npm 形包，包含：

- **manifest**（清单——包内声明）；
- **apply 函数**（入口——接收 `ctx` 注册能力，可返回清理函数随卸载回卷）；
- 可选的**技能目录**（纯声明载荷——零码装载）。

四种入口形态（解析序）：

1. **entry-file**：manifest 声明 `entry` 键 → 执行该文件；
2. **server-declared**（server 声明块形）：`entry` 缺席且 `server` 块在场 → **零码装载只供工具**（零 jiti、零 apply——装载 = server 块交 core:mcp 桥受理）；
3. **纯声明包**：`entry` 缺席且声明载荷（`skills`/`agents`）非空 → **零码装载**（包主入口不执行——技能/子代理清单是唯一载荷）；
4. **default-export**：默认 → 执行包主入口的 default export。

## manifest

manifest 是包内声明面（键闭集，未知键**拒载**——拒绝式而非忽略式）：

| 键             | 形                         | 说明                                                                                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | string                     | 插件 id；默认取 package.json `name`。字符集：小写字母/数字/连字符，首字符非连字符；`core:` 前缀为官方件保留                                                                                                                                                                                                                                   |
| `label`        | string                     | 展示名；默认取 id                                                                                                                                                                                                                                                                                                                             |
| `entry`        | string                     | 入口文件（相对包根）；缺席走解析序                                                                                                                                                                                                                                                                                                            |
| `grants`       | object                     | 授权申请面；两维 `writableRoots` / `nodeBuiltins` 各 string[]                                                                                                                                                                                                                                                                                 |
| `config`       | object                     | 宿主侧默认配置值（启用行 `config` 缺席时整值回落——**整值替换非合并**；secret 型键明文值拒载）                                                                                                                                                                                                                                                 |
| `configSchema` | ConfigField[]              | 配置字段声明面（四型字段描述数组——装载期字段级校验与 `/plugins config` 表单渲染双消费源；见下「配置声明」节）                                                                                                                                                                                                                                 |
| `api`          | object                     | API 治理块（`minApiVersion` / `targetApiVersion` / `experimental`——装载门版本裁决，见下[API 治理块](#api-治理块manifest-api)节）                                                                                                                                                                                                              |
| `skills`       | string[]                   | 技能目录清单；非空即在场的唯一声明载荷                                                                                                                                                                                                                                                                                                        |
| `agents`       | string[]                   | 声明式子代理目录清单（`agents/*.md` frontmatter def——装载即物化，见下[声明式子代理节](#声明式子代理agents-目录)）                                                                                                                                                                                                                             |
| `server`       | object                     | MCP-server 形插件装载位声明块——一插件一服务器、字段集与 core:mcp 行 config `servers` 单源；在场 = **零码装载只供工具**（装载 = server 块交 core:mcp 桥受理），与 `entry`/`skills`/`agents` 互斥（同给即拒载——单形状禁双载体）；用户侧 `berry mcp` 管理族见[聚合工具适配指南](./aggregators.md#四mcp-面berry-mcp能力出口被别家-agent-当工具调) |
| `flags`        | {name,type,description?}[] | CLI 旗标声明面（声明式唯一形态）——`name` 词法 `^[a-z][a-z0-9-]*$`（与 configSchema key 同形）、`type` 二值闭集 `boolean`\|`string`、`description` 可选；受理面 run/TUI 两入口；宿主旗标词保留 + 跨插件撞名装载期拒；值经 `ctx.flags.of(name)` 送达                                                                                            |

### API 治理块（manifest `api`）

`api` 块声明插件对宿主 API 面的版本要求（宿主 API 面版本是独立号，与包 `version` 分立）：

```json
{
  "berryAgent": {
    "api": {
      "minApiVersion": "1.0",
      "targetApiVersion": "1.2"
    }
  }
}
```

- **`minApiVersion` 硬地板**（api 块在场则必填，形 `MAJOR.MINOR`）：宿主 API 面版本低于 min 即拒载 `API_VERSION_MISMATCH`——错误消息三段（expected / actual / 升级指引：升级宿主包或联系插件作者放宽 min）；
- **`targetApiVersion` 行为锚**（可选，默认 = min 粘性锚）：声明插件面向的 API 面时点；宿主较旧时生效 target = min(宿主, target) 钳制（不警示——按宿主当前面运行）；
- **`experimental` 键级门禁**：实验键启用声明数组——import 实验键未在此点名即装载期拒 `API_EXPERIMENTAL_UNDECLARED`（契约即知情：实验键任意 minor 可破可删；现役虚拟键全 stable，实验键随后续版本进场）；
- **api 块缺席 = legacy 容忍**（点火前）：装载照常 + 聚合 warn 提示补声明；兼容执法点火日（首个 latest 正式发版）起缺块即拒载；
- **红行行级隔离**：单插件版本断裂只隔离自身进失败面，不挡其他插件装载（官方 `core:` 件例外——裁决红即宿主 fail-loud 拒启，同仓同版本结构性恒过）。

`berry plugins check` 即本块的装机面三色只读体检（见 [usage.md](./usage.md#plugins-插件管理)）。

## apply 函数与 ctx

```ts
// entry 文件（或包主入口 default export）
export default async function apply(ctx, config) {
  // 注册能力……
  return () => {
    // 可选清理函数——卸载/装载失败回卷时执行
  };
}
```

装载时序：逐插件 apply（时钟上限 10s）；apply 期间 `ctx.provide` 落新服务、后续轮次自然解锁依赖方（Kahn 轮次排序）。apply 收口即关窗——此后该插件的注册动词仅宿主回调上下文内可用（装载窗口执法）。

### ctx 能力面

| 面           | 动词                                                                                                                                                                                                                                                          | 语义                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 服务目录     | `get(name)` / `tryGet(name)` / `provide(name, svc)`                                                                                                                                                                                                           | 取服务（缺席 fail-loud 附服务目录名单）/ 诚实缺席形 / 注册（重名分类——同主重供 = 原位刷新〔`/reload` 换代重跑同插件的结构性支撑〕，跨主重名与匿名任一方照拒 `CONTEXT_SERVICE_DUPLICATE`；跨插件可见——装载序依赖的事实源）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 作用域       | `effect(register)`                                                                                                                                                                                                                                            | 可逆注册（LIFO 回卷；上限 10⁴）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 钩子         | `on(hookName, handler)`                                                                                                                                                                                                                                       | fail-closed（词不在主表拒——41 词闭集见下[钩子词汇主表](#钩子词汇主表活词与保留词)）；handler 包 5s 钟                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 活体事件     | `emit(name, data?)`                                                                                                                                                                                                                                           | 自域词 `${pluginId}/` 起头强制——全局词结构性不可达                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 工具         | `tools.register(def, opts?)`                                                                                                                                                                                                                                  | 拒绝式重名执法；返回 Disposer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 命令         | `channels.registerCommand(name, handler, description?, options?)`                                                                                                                                                                                                       | `/命令` 界面；后写胜出                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 模型         | `llm.registerProvider(provider)`                                                                                                                                                                                                                              | provider 注册（后写胜出 upsert）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| durable 词汇 | `events.registerSessionEventType(meta)`                                                                                                                                                                                                                       | **不可逆**——进程生命周期词汇，无 disposer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 跨会话订阅   | `events.subscribeSessionLifecycle(handler, opts?)`                                                                                                                                                                                                            | scope 三级 `self`/`tree`/`all`（all 走 `sessions.observe-cross` 门检 + 审计恰一笔）；装载窗注册即挂 effect 自动撤订                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 消息角色     | `agent.registerMessageRole(role, def)`                                                                                                                                                                                                                        | 自定义消息角色（拒绝式）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 子代理       | `agent.registerSubagentProvider(def)`                                                                                                                                                                                                                         | 程序化 named provider（重名/词法两闸；注册即派生 `agent_<name>` 静态工具入 boot 全局层）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 提示词       | `prompts.registerSection(slot, builder, opts?)`                                                                                                                                                                                                               | 系统提示词段（slot 域前缀两段式执法）；`opts.volatile.reason` 声明跨请求可变段——物化位恒系统提示词段区尾（不进缓存稳定前缀区），默认即承诺会话内稳定（漂移 warn 不拒——性能事件非正确性事件）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 触发器       | `triggers.register(def)`                                                                                                                                                                                                                                      | 事件触发起会（门检/重名/格式三闸）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 凭证         | `secrets.get(name)` / `secrets.set(name, value)` / `secrets.registerOAuthFlow(spec)`（经 `ctx.get("secrets")` 消费）                                                                                                                                          | 自域隔离读 / 宿主回调窗内写（受理制）/ oauth 流注册（装载窗 only——详见[凭证节](#凭证ctxgetsecrets)）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 压缩策略     | `compaction.setConfig(partial)` / `compaction.registerSummarizer(fn)`（经 `ctx.get("compaction")` 消费）                                                                                                                                                      | 数值配置槽 / 摘要 provider 槽两动词：装载窗 only **严于通律**（回调窗延伸不适用——装配期配置/注册动作非回调场景动作）；单席位先到占、席位者可重设更新、他插件后到拒 `COMPACTION_CONFIG_TAKEN` / `COMPACTION_SUMMARIZER_TAKEN`（配置主权单源，fail-loud 拒不静默 last-wins）；返回摘槽 disposer（卸载自动回收）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 会话数据面   | `appendEventFor(sessionId)` / 只读四件 / `storeState` 三动词（经 `ctx.get("sessions")` 消费）                                                                                                                                                                 | 受理制写：向指定会话事件流写插件自定义事件 + 只读四件（currentSessionId/eventsOfType/lastClosedBoundary/queryEvents）+ `storeState` 域绑定键值；source 归因宿主单方盖章、行籍闸残句柄拒写，详见下[会话数据面](#会话数据面ctxgetsessions)节                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Job 登记     | `registerKind(kind, def?)`（经 `ctx.get("jobs")` 消费）                                                                                                                                                                                                       | 登记种类恒携本插件归属（谱系闸执法——他插件/宿主预登记 kind 复用即拒）；可选 `def.parallelLimits` 并入 per-kind 并行上限，详见下[Job 登记面](#job-登记面ctxgetjobs)节                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| UI 后端      | `channels.registerUiBackend(backend)`                                                                                                                                                                                                                         | 自定义 UI 后端（拒绝式；`channels.ui-backend` 高危面开门制**前置**于重名律——未开门连重名检查都不可达）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 交互         | `ui.notify(message, opts?)` / `ui.confirm(message, opts?)` / `ui.select(message, choices, opts?)` / `ui.input(message, opts?)` / `ui.questions(questions, opts?)` / `ui.setStatus(status, opts?)` / `ui.setWidget(node, opts?)` / `ui.hasAudience()` / `ui.registerRenderer(toolName, renderer)` | 通道交互原语（会话锚定分级执法；`questions` = 多问题提问面板〔R141 第 10 原语位——一组问题整组作答，取消或 abort 以空对象 `{}` 保守收场，能力位缺席的后端结构性收不到〕）。阻塞四件 confirm/select/input/questions **是拒绝不是降级**：会话锚缺席拒 `UI_ASK_UNANCHORED`、锚定会话已闭拒 `UI_ASK_SESSION_CLOSED`（钩子派发窗内一律拒 `UI_ASK_WINDOW_INVALID`——窗判前置锚判；可选 `opts.sessionId` 显式锚优先、ambient 命令锚回落）；单向原语 setStatus/setWidget 无锚降级 no-op warn 不炸装载；notify/hasAudience 无会话位恒可。registerRenderer = TUI 工具卡呈现扩展位：renderer = `{ renderCall?, renderResult? }` 两可选钩子（在飞期/定稿期各现调一次），返回 `RendererLine[]`（段序列，tone 五值 `text/accent/error/success/secondary` 默认 text）；后写胜出（含对宿主内建工具名注册——呈现增强属插件表达域）、disposer 撤注；**呈现态非事实源**——不缓存不落 durable 不进事件流（同输入同行集纯函数纪律）；渲染器缺席/抛错/空行集恒回落宿主内建卡（结构性不可劣化呈现面） |
| 自省         | `host`                                                                                                                                                                                                                                                        | 宿主信息面（版本、装配、本插件 id）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

频率护栏：注册类动词 1000 次 / 滑动 1s 窗（越限 `PLUGIN_RATE_LIMITED`）。

通过 `compaction.setConfig(partial)` 设置的数值字段（阈值比例上限 `thresholdRatio`、触发下限比例 `triggerFloorRatio`〔默认 `0.3`，改回 `0.5` 可恢复小窗旧触发点〕、滚动预留 `reserveRatio` / `reserveMinTokens`、摘要输出预留 `summaryOutputTokens`、估算安全系数 `estimateSafetyFactor`、安全余量 `safetyMarginTokens`、尾部保留条数、冷却时长等）以宿主类型 `CompactionConfig` 为准（该类型暂未进公开类型声明——字段名以本段与宿主源码为准）。其中「摘要材料预算」——压缩时交给摘要模型的那部分对话内容的预算——按 token 估算：字段 `materialBudgetTokens`（默认 64,000）。旧字段 `materialBudgetChars` 已退役：仍可设置，但数值直接按 token 读（不再按字符），日志里提示一次；两个字段都设时以新字段为准。该预算的实际生效值 = min(配置值, 0.6 × 当前模型的上下文窗口)：窗口较小时预算自动收紧（摘要请求必须放得进窗口），窗口足够大时按配置值执行。后续版本将移除旧字段，请改用新字段。

### 钩子词汇主表（活词与保留词）

钩子词是 **41 词固定闭集**（fail-closed：词不在集内 `ctx.on` 即拒 `PLUGIN_HOOK_UNKNOWN`）。闭集内部分两类——**活词**（宿主侧已有发射位，订阅即会响）与**保留词**（词汇在册、发射位未落，订阅合法但**现在不会触发**）。如实分列如下，防你挂上永远不响的钩子。

派发四模式：**waterfall** = 串行链、载荷逐棒可改写、可刹停；**serial** = 只读串行、逐个等待；**parallel** = 只读并行、收口等全部；**emit** = 通知播、宿主不等待。

#### 活词（28）

| 钩子                    | 模式      | 宿主侧发射位                                                        |
| ----------------------- | --------- | ------------------------------------------------------------------- |
| `session/event`         | emit      | `src/host/assembly.ts` — durable 会话事件桥入活体派发               |
| `session_start`         | emit      | `src/conversation/sessions.ts` — 会话建立/恢复/派生共尾首发（装载收口另有补播腿在 plugin-boot.ts——恢复窗补发） |
| `session_before_fork`   | waterfall | `src/conversation/sessions.ts` — 会话派生（fork）接管缝             |
| `session_before_compact`| waterfall | `src/host/conversation-stack.ts` — 上下文压缩接管缝                 |
| `agent_start`           | emit      | `src/agent/loop.ts` — agent 运行起点                                |
| `agent_pre_step`        | waterfall | `src/conversation/driver.ts` — 每轮模型请求发射前                   |
| `agent_request_error`   | waterfall | `src/conversation/driver.ts` — 模型道请求失败                       |
| `agent_end`             | emit      | `src/agent/loop.ts` — agent 运行终态                                |
| `turn_start`            | emit      | `src/agent/loop.ts` — 轮界起                                        |
| `turn_end`              | emit      | `src/agent/loop.ts` — 轮界终                                        |
| `message_start`         | emit      | `src/agent/stream.ts` — 模型流开流                                  |
| `message_update`        | emit      | `src/agent/stream.ts` — 模型流累计快照（partial 为到此为止的全文；SDK 线面经通道核剥成增量再外推） |
| `message_end`           | waterfall | `src/agent/stream.ts` — 模型流收口                                  |
| `context_transform`     | waterfall | `src/conversation/driver.ts` — 请求组装关口（上下文变换链）         |
| `tools_pre_execute`     | waterfall | `src/tools/pipeline.ts` — 工具管道守门位（改参 / 否决）             |
| `tools_execute`         | waterfall | `src/tools/pipeline.ts` — 工具管道执行位（替换执行体）              |
| `tools_post_execute`    | waterfall | `src/tools/pipeline.ts` — 工具管道后置位（改产出）                  |
| `tool_execution_start`  | emit      | `src/agent/tools-batch.ts` — 单工具调用执行起                       |
| `tool_execution_update` | emit      | `src/agent/tools-batch.ts` — 单工具调用进度                         |
| `tool_execution_end`    | emit      | `src/agent/tools-batch.ts` — 单工具调用终                           |
| `tools_change`          | emit      | `src/tools/registry.ts` — 工具注册面变更通知                        |
| `job_settled`           | emit      | `src/host/assembly.ts` — 后台 Job 结算通知                          |
| `plugin/activated`      | emit      | `src/host/plugin-boot.ts` — 插件装载成功收口                        |
| `plugin/failed`         | emit      | `src/host/plugin-boot.ts` — 插件装载失败收口                        |
| `plugin/skipped`        | emit      | `src/host/plugin-boot.ts` — 插件装载跳过收口（依赖缺席等）          |
| `composition/reloaded`  | emit      | `src/host/plugin-boot.ts` — 装载组合重载收口                        |
| `prompts_change`        | emit      | `src/host/plugin-boot.ts` — 提示词段注册面变更                      |
| `skills_change`         | emit      | `src/host/assembly.ts` — 技能注册面变更                             |

`session_before_compact` 的载荷 `plan` 描述本次压缩要遮蔽的区间。一次压缩可能覆盖多个不连续的区间（已遮蔽的历史、先前插入的压缩块等会留出空隙）：`plan.start` / `plan.end` 是最外缘边界，只作定位用；读素材与规模请走 `plan.ranges`（区间表，`{ start, end }[]`，按序、互不相交）与 `plan.occluded`（各区间的消息并集）——这两个字段运行时总会在场；类型上标为可选，是因为监听器以对象字面量构造调整值时只需写出 `start` / `end`（不必带上 `ranges`，否则会因其必填而通不过类型检查）。把 `plan.start..plan.end` 当作一个连续区间来读的监听器需要改读这两个字段。调整（改写 `plan` 后 `next`）只会收窄外缘：监听器只需给出新的 `start` / `end`，宿主按新外缘裁剪各区间（空隙不变）；裁剪后的区间还要通过与宿主原案相同的逐区间合法性检查。以下调整视为非法（忽略该调整、记一条 `compaction/fallback`、按宿主原案继续）：新外缘越出原案；新外缘的起点落在某一轮的中段而不是轮次边界；裁剪后没有任何区间含可见消息。

#### 保留词（13——发射位未落，订阅静默）

| 钩子                       | 模式      | 状态                                                               |
| -------------------------- | --------- | ------------------------------------------------------------------ |
| `session_compact`          | emit      | 压缩后通知位未落（压缩「前」接管缝已开：`session_before_compact`）  |
| `session_flush`            | serial    | 会话刷盘通知位未落                                                 |
| `session_shutdown`         | parallel  | 退出序宿主内部已承载、插件派发未桥接（挂账）                       |
| `agent_before_start`       | waterfall | 子代理起前位未落                                                   |
| `agent_idle`               | emit      | 闲置通知位未落                                                     |
| `turn_stopping`            | serial    | 停轮中位未落                                                       |
| `user_input`               | waterfall | 用户输入改写位未落                                                 |
| `provider_before_request`  | waterfall | 模型道观测缝挂账——不轻开，待真实消费端进场再裁                     |
| `provider_before_headers`  | waterfall | 同上（模型道观测缝挂账）                                           |
| `provider_after_response`  | emit      | 同上（模型道观测缝挂账）                                           |
| `model_select`             | waterfall | 同上（模型道观测缝挂账）                                           |
| `resources_discover`       | serial    | 动态资源发现挂账——真实需求拉动再裁                                 |
| `project_trust`            | waterfall | 目录信任交互流挂账                                                 |

保留词不是「永远不响」的永久承诺——闭集随版本演进扩位，保留词可能兑现为活词、活词表也可能增员；升级后请重读本节对表。

### 插件间协作（三正道）

插件之间没有开放的跨插件事件总线——`ctx.emit` 只广播自域词（`${你的 id}/` 起头强制，兄弟插件域词结构性不可冒名；全局词对插件结构性不可达）、`ctx.on` 只收上方主表的宿主钩子词。这是有意边界（防插件间隐耦合与冒名广播）；两件插件要协作，走以下三条受治理正道：

1. **共享宿主钩子**——双方各自 `ctx.on` 同一枚主表活词（如 `tools_execute` 瀑布位、`session/event` 桥），经宿主派发面交汇，互不需要知道对方存在；
2. **服务目录 provide/inject（点对点）**——提供方 `ctx.provide(name, svc)` 挂服务，消费方入口模块声明 `export const inject = ['name']`（装载器按依赖轮次保证提供方先装载，缺席即拒启）。服务对象可携带订阅能力：提供方实现 `subscribe(listener)` 返回退订函数，消费方在 apply 内订阅并把退订包进 `ctx.effect(() => 退订())`（随卸载 LIFO 回卷）。订阅约定三律：订阅方法返回退订闭包 / 订阅登记进 effect 面（回卷对称）/ 载荷形状由提供方导出的 TS 类型在编译期锁定（类型即契约，无运行时 schema）。注意这是约定层：无审计词、无监听钟、频率护栏不计（服务方法调用本就不计），靠提供方自律；耦合是显式点对点（inject 点名）——广播语义不在此面；
3. **受治理 durable 事件面**——一方 `ctx.events.registerSessionEventType(meta)` 注册自定义事件词、经 `ctx.get("sessions")` 的 `appendEventFor(sessionId)` 写入会话事件流；另一方经同一服务面的 `eventsOfType` / `queryEvents` 读——全受治理（词汇闸、source 归因宿主单方盖章、审计、行籍闸）。

### 工具定义（ctx.tools.register 入参）

```ts
{
  name: 'my_tool',                    // 全局唯一（拒绝式重名）
  description: '给模型看的一句话用途',
  parameters: Type.Object({ ... }),    // JSON Schema（根须 object；typebox 产物或等价手写）
  effect: 'write',                     // 'read' | 'write' | 'exec'——默认 exec（未知默认最危律）；调度语义 + 审批触发
  repeatable: false,                   // 默认 true；false = 禁静默重试（副作用型）
  workspaceMutation: false,            // 默认按 effect 推定（write 视为会改会话工作区文件）；false = 声明「不改变会话工作区内的文件」（浏览器 / 记忆类工具用——不触发修改前快照）
  timeoutMs: 30_000,                   // 默认走管道 60s
  // owner：无需传——宿主注册受理壳无条件覆写为注册者 pluginId（自报值恒不达
  // 注册表，冒名结构性不存在）；归因随 tool/call 审计载荷写时带出
  async execute(args, toolCtx) {
    // 一切失败编码为 isError 结果返回（数据面）；抛错由管道兜底包装
    return { isError: false, content: [{ type: 'text', text: 'ok' }] };
  },
}
```

工具效果三值：`read` = 只读（批内并行调度、不走审批对）；`write` = 写面、`exec` = 进程执行类——两者批边界串行屏障 + 写前触发审批对（ask → 用户 allow / deny / always——always 落 `tool-policy.json`〔工具策略表〕持久回写）；审批缺席即 fail-closed。**默认 `exec`**：未声明效果面的工具按最高危级执法（未知默认最危律）。

### 凭证（ctx.get("secrets")）

第三方服务凭证由宿主代管（加密存储，`core:credentials` 件承载）——插件**结构性不落明文**，经 `ctx.get("secrets")` 消费（`PluginContext` 无 `secrets` 成员——上下文成员直取即 TypeError，恒走服务目录取用形），三动词 + 一引用形：

- **读**：`secrets.get(name)`（`const secrets = ctx.get("secrets")` 取用后——下同）返回明文值（in-process 同特权诚实成文）——**namespace 自域隔离默认**：插件只见自域 `plugin:<你的 id>` 条目；跨域读走高危面 `credentials.read-cross`（默认关——用户显式开门 + 逐次审计；未开门拒 `CREDENTIALS_NAMESPACE_DENIED`）；
- **写（受理制）**：`secrets.set(name, value)` **只在宿主回调窗内可达**——即用户发起 oauth 授权流、宿主回调你的 handler 之时；窗外调用拒 `CREDENTIALS_WRITE_WINDOW_CLOSED`。静态凭证不归插件写：用户经 `/credentials add <name> <value> --namespace plugin:<你的 id>` 亲手录入；
- **oauth 流**：`secrets.registerOAuthFlow(spec)`（装载窗 only——apply 期间声明注册）声明 device-code 端点；用户在 TUI 执行 `/credentials oauth <你的插件 id>` 发起，token 经流写回你的自域、刷新链由件内自持（三振标过期只通知不删）；
- **env 注入引用形**：`{ GITHUB_TOKEN: '@credentials:github-token' }` 形的 env 值（消费面 v1 = MCP/LSP server config 的 `env`）由宿主在 spawn 时刻展开——明文只进子进程环境，配置面/工具结果/日志恒只见 `@credentials:` 引用形原文。

错误码族：`CREDENTIALS_NOT_FOUND`（名缺席）/ `CREDENTIALS_NAMESPACE_DENIED`（越域未开门）/ `CREDENTIALS_WRITE_WINDOW_CLOSED`（窗外写）/ `CREDENTIALS_ENV_REF_INVALID`（引用形格式不对）/ oauth 流三态 `CREDENTIALS_OAUTH_DENIED`（用户拒绝授权）/ `CREDENTIALS_OAUTH_EXPIRED`（device-code 过期）/ `CREDENTIALS_OAUTH_FLOW_FAILED`（端点传输/流编舞失败）。

### 会话数据面（ctx.get("sessions")）

会话数据的读与写（durable）——受理制写 `appendEventFor(sessionId)`（按会话取 append 活引用）+ 只读四件 + `storeState` 域绑定键值三动词（sessions 完整受理面）。要点：

- **source 归因宿主单方盖章**：落账 data 恒盖 `source: plugin:<你的 id>` 键——自供 source 键被绑定面覆写（防冒名单源）；
- **data 须纯对象**：数组/原始值/null/类实例（Date、Map 等——prototype 判据与事件快照面同源）拒写 `SESSION_EVENT_DATA_INVALID`（归因键无处落的结构前提；无原型的 `Object.create(null)` 形可写）；
- **词汇二道闸**：核心事件词伪造拒 `SESSION_CORE_TYPE_FORBIDDEN`（核心事件族写入权属宿主）；未注册词汇拒 `SESSION_UNKNOWN_EVENT_TYPE`——先经 `ctx.events.registerSessionEventType` 注册方可写；
- **行籍闸**：装载代回卷（卸载 / `/reload` 换代）后残句柄拒写 `PLUGIN_WINDOW_CLOSED`；
- **会话缺席诚实返 undefined**（无活体驱动不造替身——消费方自行降级）；
- **只读四件**：`currentSessionId()` 取当前前台会话 id（最新首次入册锚）；`eventsOfType(type, {fromSeq})` / `lastClosedBoundary()` 锚当前会话**活体**日志（write-behind 在飞尾事件照读；无活体会话拒 `SESSION_NO_ACTIVE_SESSION`——fail-loud 非静默空数组，与「读到空数组」语义分立）；`queryEvents(filter)` 跨会话 durable 查询（上限 1000/10000 与游标分页单源在宿主、受理面零额外上限；在飞窗尾事件对本面不可见——载体固有语义）；
- **storeState 域绑定键值**：`storeState.get/set/delete(键名)` 三动词——存储键 `<你的 id>__<键名>` 宿主单方拼装（同名裸键按插件域结构性隔离，兄弟插件键值互不可见）；set/delete 行籍闸单拍执法、get 读径无闸（残柄读无害）；写账入 `kv/written` 审计（键名与动作入账——值与 ttl/kind 恒不入）。

返回的 append 引用另收可选 `surfaceOp` 信封参数（改投影历史的唯一正门——边缘纪律与 `SESSION_SURFACE_OP_INVALID` 由正门单点执法）。

### Job 登记面（ctx.get("jobs")）

`registerKind(kind, def?)` 登记 Job 种类（后台任务注册表的词汇面——未登记种类使用拒 `JOB_KIND_UNKNOWN`）；可选 `def.parallelLimits` 并入 per-kind 并行上限（**同主后写胜出、异主重登 def 整体不落**——上限随登记籍 first-wins；值域须非负有限数，违例拒 `JOB_DEF_INVALID`）。经 `ctx.get("jobs")` 取用的登记恒记本插件归属——**谱系闸执法**：他插件或宿主预登记的 kind 复用即拒（触发器起会显式指定 `jobKind` 时须归属本插件——warn 可观测拒收，不冒名）。

### HTTP 路由（受限开放——`sdk-routes` 服务面）

插件可在宿主 HTTP 面注册**受限路由**（v1 绑定回环地址、不可自选）——先开门后可达：

```yaml
# enabled.yaml 你的插件行——高危面开门（默认全关）
- id: my-plugin
  opens: ['sdk.register-route']
```

```ts
// 入口模块：inject 声明（排序位——装载序依赖的事实源）
export const inject = ['sdk-routes'];

export default async function apply(ctx) {
  const routes = ctx.get('sdk-routes');
  const remove = routes.register({
    method: 'GET',
    path: '/status/:kind', // suffix——前缀恒由受理面施加
    auth: 'token', // 鉴权级别（见下）
    bodyLimitBytes: 64 * 1024, // 可选——≤1MiB，缺席即 1MiB
    handler: async (req, res) => {
      // Node 原生 http 形（IncomingMessage/ServerResponse + 路由上下文第三参）
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    },
  });
  return () => remove(); // 摘除函数进清理面
}
```

约束面（受理序逐条执法）：最终路径恒 `/plugins/<你的 id><suffix>`（前缀受理面施加、域外不可达）；每插件路由数上限 16；鉴权级别子集 `token` / `token-or-cookie` / `open{purpose}`（purpose ∈ `liveness` / `static-shell`——鉴权逃生级别不开放插件道）；尾段 `*` 为域内 catch-all。拒码族 `SDK_ROUTE_PATH_RESERVED` / `SDK_ROUTE_AUTH_FORBIDDEN` / `SDK_ROUTE_BODY_LIMIT` / `SDK_ROUTE_LIMIT_REACHED`；未开门时 `sdk-routes` 服务面结构性缺席（`CONTEXT_SERVICE_MISSING`）。注册只在装载窗内（`/reload` 换代随代回收重放）。

### 跨会话操控（受限开放——`sessions-control` 服务面）

插件可向**其他会话**注入输入、打断在飞 run、撤回在队件（模型侧同能力走宿主内建 `session_send` / `session_interrupt` / `session_withdraw` 工具族——两面同一实现源、动词语义单源）——先开门后可达：

```yaml
# enabled.yaml 你的插件行——高危面开门（默认全关；操控全域无树内豁免）
- id: my-plugin
  opens: ['sessions.control-cross']
```

```ts
// 入口模块：inject 声明（排序位——装载序依赖的事实源）
export const inject = ['sessions-control'];

export default async function apply(ctx) {
  const control = ctx.get('sessions-control');
  // caller 无参数位——受理面恒按本插件身份铸归因 source `plugin:<你的 id>`
  //（伪造结构性不存在）；a2a 链深按插件道起跳 1 计
  const receipt = await control.send({
    targetSessionId: 'other-session',
    text: '跨会话指令',
    dedupeKey: 'job-42-step-3', // 可选幂等键——同键重复 send 返原回执不重复注入（键域按调用方分域；近期窗内存位不承诺跨进程）
  });
  // receipt.status ∈ 'delivered'（已投递）/ 'queued'（目标 busy 期 steer 入列，
  // 溢出时被丢件呈报不静默）/ 'dropped'（队列拒新）——发送方不选通道，
  // idle 起跑 / busy 合批 / 停摆落 inject 由目标会话驱动侧单源路由
  if (receipt.status === 'queued') {
    // 在队件可撤回（messageId = send 回执所铸 id）
    await control.withdraw({ targetSessionId: 'other-session', messageId: receipt.messageId });
    // 'withdrawn' = 已移除；'delivered' = 已出队 no-op 诚实回执（不虚构撤回成功）
  }
  // 打断只打断当前 run——回执含 stillQueued 在队操控件清单 + queuedCount 计数，
  // 调用方据此决定是否 withdraw 余件（在队件保留在下次 followUp 作种子续跑）
  await control.interrupt({ targetSessionId: 'other-session' });
}
```

受理序（逐动词执法）：send = 幽灵守卫 `SESSION_TARGET_NOT_FOUND` → 门检 `SESSION_CONTROL_DENIED` → a2a 链深上限 `SESSION_ROUND_LIMIT`（默认 5）→ 乐观并发位 `expectedTurnId` 翻页拒 `SESSION_TURN_STALE` → 投递（目标未 open 即 resume 自动打开）；interrupt = 幽灵守卫 → 门检 → 无在飞拒 `SESSION_INACTIVE`（响亮拒不静默 no-op）；withdraw 同前两闸。

## 声明式子代理（`agents/` 目录）

manifest `agents` 键声明的目录（或项目 `.agents/agents/` 等主人位）下，`*.md` 文件即一个声明式子代理 def——frontmatter + 正文，装载期物化为静态工具 `agent_<name>`，无需写代码：

```markdown
---
name: researcher # 裸词（小写字母/数字/连字符，≤64）——物化名 agent_researcher
description: 深度调研员 # 工具描述位（模型选型依据）
tools: [grep, web] # 工具白名单（∩ 派生面——bash 恒排除）
requires: [grep] # 预检闸：父会话工具面缺任一即拒 spawn
skills: [search-docs] # spawn 时技能全文永久注入（缺席 = fail-closed 拒）
model: provider/m1 # 默认模型位（可被请求覆盖）
---

你是调研员。正文即系统提示。
```

装载语义：

- **物化两件套**：每 def 一个 named provider + 一个静态工具 `agent_<name>`（`/reload` 与卸载对称两撤——provider 位与工具位逆注册序回收，重挂无重名残留）；
- **信任序**：发现层 first-wins（project > user > 跨库 > 插件声明目录）；跨层重名（如插件 def 与主人位 def 重名）装载期 warn 降级跳过，不炸装配；
- **结算账**：子代理结算回执携宿主机器账（子会话 id / 轮数 / 消息数 / token 两桶 / 结束因）；后台结束另向父会话投结算通知（首行后带「子会话 X（N 条消息）」指针行）；
- **并发护栏**：单父在飞子代理扇出上限默认 8（env `BERRY_AGENT_MAX_CONCURRENT_SUBAGENTS`），满上限排队非拒收；程序化腿（`ctx.agent.registerSubagentProvider`）与声明式腿同池同上限。

## 异步发现（hook-carried 模式）

装载窗收口后，**异步任务续段内直接调用注册动词会被拒**（`PLUGIN_WINDOW_CLOSED`）——「装载后异步任务续段注册」在 v1 属有意禁区。插件需要在装载期发起后台任务（典型：MCP 式握手完成后才拿得到远端工具清单）、而发现结果晚于 apply 收口到达时，官方表达是 **hook-carried 模式**：后台任务只落结果，注册动作由前置消费钩携带：

```js
export default async function apply(ctx) {
  let discovered = false; // 发现结果旗——异步任务与消费钩之间的接力棒

  // ① apply 期 fire-and-forget 起后台任务——不 await（装载窗不被网络 IO 拖住）；
  //    任务腿内【不要】注册任何动词——此处已在装载窗外，直调即拒
  startDiscovery().then(() => {
    discovered = true;
  });

  // ② 前置消费钩携带注册——agent_pre_step 是生产派发的请求前瀑布钩（每轮
  //    模型请求前必经），handler 整个执行段都在宿主回调窗内，此处注册合法
  let registered = false;
  ctx.on('agent_pre_step', (value) => {
    if (discovered && !registered) {
      registered = true; // 防多轮重复注册
      ctx.tools.register({
        name: 'my_async_tool',
        description: '后台发现的工具',
        parameters: { type: 'object', properties: {} },
      });
    }
    return value; // waterfall 直通——原样返回载荷（不刹停、不改写）
  });
}
```

**下游可见性（如实分面）**：

| 面       | 语义                                                                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 工具     | 注册即时入宿主全局册；会话工具面在**会话装配时点**取快照——在飞会话当轮不可见，之后新装配的会话可见                                                                    |
| 提示词段 | 段供应子逐请求求值——钩内注册即达**当轮**请求                                                                                                                          |
| 命令     | **quiescent 缺口**：静默 TUI 无任何钩子派发，异步发现的命令注册不达——缓解 = apply 期注册静态根命令、handler 内动态子分派（宿主装配面与 core 件惯用形，如 `/plugins`） |

装载期直注与钩内携带两式落**同一全局册、同一消费模型**——对下一次消费点而言无实用差；这是本模式被定为官方表达而非另开注册通道的原因。

## import 白名单（插件可 import 什么）

三道白名单（越出即拒载）：

1. `node:` 内建模块；
2. **虚拟面六键闭集**：`berry-agent`、`berry-agent/llm`、`berry-agent/sqlite`、`typebox`、`typebox/value`、`typebox/compile`——装载器注入的同实例模块，永不落 node_modules 解析；
3. 插件目录树内自带 node_modules 的第三方依赖。

`berry-agent` 主键注入**宿主契约公开面**（工具定义 `ToolDefinition`、事件词汇、错误基类 `BaseError`、消息/审批/LLM 共享类型——插件作者的主要类型面）；`typebox` 三键注入与宿主同实例的校验库（工具参数 Schema 用它写最顺）。`berry-agent/llm` 子键注入 **provider 注册窄面**（provider 工厂族再导出：`createProvider` / `hasApi` / `lazyApi` / `anthropicMessagesApi` / `openAICompletionsApi`——后两键分别是 Anthropic messages 协议与 OpenAI chat-completions 协议的 API face，provider 插件经它用与宿主同版本的协议实现造 provider，再 `ctx.llm.registerProvider` 入册，防双实例分叉。若你扩展裸 api 流实现：流函数收到的 context 是折叠形 `TranscriptContext`——系统提示词与工具已折叠进 messages 头部 system message，请用 `getCurrentSystemPrompt` / `getCurrentTools` 重放读取，勿读已消解的顶层字段）；`berry-agent/sqlite` 仍为保留位（数据库窄面随后续版本接入）。注意：六键是**闭集**——例如 testkit 子路径（作者测试面，见下[测试节](#测试testkit-生命周期证明)）不在其中，插件入口运行时 import 它会被 `PLUGIN_IMPORT_FORBIDDEN` 拒载。

## 快速试跑（`--plugin-file`——零装机）

开发回路免装机直跑：TUI（无参）与 `run` 两入口同收 `--plugin-file <路径>`，在装载计划注入一条**纯内存**试件行——退出即消失，`enabled.yaml` 与装机账本零落盘。

```bash
# 目录形：插件目录（package.json 清单走与磁盘装机行同判据的完整校验）
berry --plugin-file ./my-plugin

# 单文件形：裸入口文件（.js / .mjs / .ts——宿主合成隐式清单，装载身份恒为保留字 _quick_test）
berry --plugin-file ./plugin.js

# run 单发同样收
berry run --plugin-file ./my-plugin "试一下新命令"
```

语义边界：

- **同装载管线**：试件走与装机行完全相同的装载面（真 jiti 求值、ctx 注册动词真达）——试过即等于装过，无专用旁路；
- **合成面格式不对 fail-loud 拒启**：路径不存在响亮报错并指路两形；试件 package.json 非法 JSON/清单格式不对/未知键、重名当场红（此族是计划合成期失败，试件为显式指定物，不做行级隔离静默降级）；而入口求值/apply 失败与磁盘行同律——行级隔离进 failed 面携启动 warn 横幅，不挡其余插件装载；
- **重名拒启**：目录形清单声明 id 与已装/内置插件重名即拒（冒名顶替拒）；单文件形装载身份恒为保留字 `_quick_test`（合法插件 id 字符集不含下划线起头形），结构性免重名；
- **`/reload` 热重载丢试件**：热重载按磁盘真源重建装载计划，试件行不复活——迭代需重进一次旗标；
- **与 `--no-plugins` 同给安全模式胜**（逃生门不被试件顶掉）；**与 `dump-config` 互斥**（诊断保真——`:memory:` 面须呈现真实装载形）。

试跑满意后的正式装机：`berry plugins install local:<绝对路径>`（enabled.yaml + 装机账本两源落盘）。仓内随包附两形模板：[`examples/minimal-code-plugin/`](../examples/minimal-code-plugin)（代码插件）与 [`examples/pure-skill-pack/`](../examples/pure-skill-pack)（纯技能包）——均可 `--plugin-file` 直接试跑。

## 启用与配置

启用清单 `~/.berry-agent/enabled.yaml`（缺席 = 全 `core:` 内置态；损坏 = fail-loud 拒启并给修复指引）：

```yaml
plugins:
  - id: my-plugin # 必填
    config: { ... } # 可选——宿主默认值的行级整值覆盖（非合并；字段判据见 manifest configSchema，secret 型键明文拒）
    disabled: true # 可选——行级禁用
    opens: [...] # 可选——高危面开门授予集（默认全关；仅 sessions.observe-cross / sessions.control-cross 两枚可另走顶层 doors 段 / TUI /doors open，插件道门只认本行 opens）
```

用户行与 `core:` 同名行字段级后写胜出（可覆盖官方件 config 或禁用单件）。

## 配置声明（configSchema）

`configSchema` 声明插件配置的字段面——**字段描述数组**（JSON 可序列化；typebox JSON Schema 原生形不采——typebox Type 对象不可序列化进清单，且 secret 凭证域联动在原生 JSON Schema 无语义位）。声明在场时驱动两件事：装载期字段级校验（`PLUGIN_CONFIG_INVALID` 执法源）与 TUI `/plugins config <id>` 表单逐字段问答。

```json
{
  "berryAgent": {
    "configSchema": [
      { "key": "endpoint", "type": "text", "required": true, "label": "端点", "description": "服务地址" },
      { "key": "token", "type": "secret", "required": true },
      {
        "key": "mode",
        "type": "select",
        "default": "fast",
        "options": [
          { "value": "fast", "label": "快" },
          { "value": "slow", "label": "慢" }
        ]
      },
      { "key": "verbose", "type": "boolean", "default": false }
    ]
  }
}
```

字段型四值闭集（`type` 闭集外值拒载）：

| 型        | 校验                  | 表单问询                                                     | default         |
| --------- | --------------------- | ------------------------------------------------------------ | --------------- |
| `text`    | 须字符串              | input（空答保留现值）                                        | 可选（string）  |
| `secret`  | 明文双源拒（见下）    | input（空答保留现值）                                        | **禁携**        |
| `select`  | 须在 `options` 值域内 | select（choices 即声明值域）                                 | 可选（string）  |
| `boolean` | 须布尔                | select 两值（开/关）——Esc 取消 = 整次放弃（'' 信使；s-9 修） | 可选（boolean） |

通用字段位：`key`（必携，词法 `^[a-z][a-z0-9-]*$` 与插件 id 同形，重复拒）/ `label` / `description` / `required`；`select` 型必携非空 `options: { value, label }[]`；未知键拒绝式（拼写错误当场红）。

**secret 凭证盒语义**：`secret` 型字段的值**不落 enabled.yaml 也不落 package.json**（两源明文均拒——行侧指路表单、清单侧指路作者删键），唯一真源是凭证盒 `plugin:<id>/config:<key>`（加密存储域）。`/plugins config` 表单答值写入凭证盒（meta `source: 'manual'`，审计 `credentials/changed` 归因恰一笔——值恒不入审计载荷）；装载期合成时凭证直取注回——apply 收到的 config 里该键即明文现值。呈现纪律：一切界面呈现位 secret 值遮蔽 `'***'`。

**默认合成序**（configSchema 在场时；缺席 = 行为零变化，行 config ?? 宿主默认原值直传）：① base = 行 `config` ?? 宿主默认 `config`（整值替换非合并）→ ② secret 型键在 base 出现即拒（明文双源拒）→ ③ 声明字段过字段级校验（required 合成后缺席拒）→ ④ 余键字段 `default` 兜底 → ⑤ secret 键凭证直取注回（required 的 secret 凭证缺席拒载）→ ⑥ 未声明键原样透传。

表单侧同律的默认烘焙回避：值等于默认源（行缺席时宿主默认/字段 default）的字段不落行——行是覆盖仓，表单全默认直存会把清单默认烙进用户行，作者后续改 `default` 不再传播。取消（任一问询拒绝）整次放弃——零写盘零凭证写。

## 错误码（插件域 `PLUGIN_` 前缀）

| 码                               | 语义                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| `PLUGIN_SHAPE_INVALID`           | 清单形状/字符集/未知键/install 拒不合规                                                      |
| `PLUGIN_ROW_INVALID`             | 启用清单行 schema 违例：未知键 / id 缺席或格式不对                                               |
| `PLUGIN_IMPORT_FORBIDDEN`        | import 越出三道白名单                                                                        |
| `PLUGIN_DB_HANDLE_FORBIDDEN`     | 违例触达宿主主库句柄（主库句柄结构性不外露）                                                 |
| `PLUGIN_APPLY_FAILED`            | apply 抛错或超 10s 时钟上限（错误归一）                                                        |
| `PLUGIN_RATE_LIMITED`            | 注册动词越频率护栏                                                                           |
| `PLUGIN_WINDOW_CLOSED`           | 装载窗口关窗后注册（宿主回调上下文内例外）                                                   |
| `PLUGIN_CONFIG_INVALID`          | config 值不符 configSchema 判据 / secret 型键明文在场（行与清单双源拒）/ required 合成后缺席 |
| `PLUGIN_INJECT_UNRESOLVED`       | 硬依赖（inject）求值后服务缺席拒启（软依赖缺席仅记 warn）                                    |
| `PLUGIN_ENTRY_UNRESOLVED`        | 入口模块解析失败：entry 指向文件不存在 / 不可解析                                            |
| `PLUGIN_LOAD_FAILED`             | 装载失败（跳过/降级/拒启三类分立处置）                                                       |
| `PLUGIN_HOOK_UNKNOWN`            | `ctx.on` 钩名不在主表（fail-closed 拒）                                                      |
| `PLUGIN_EVENT_TYPE_CONFLICT`     | 自定义事件类型重名 LIVE 词表既有词（核心词/域名式/已注册）                                       |
| `PLUGIN_PROMPT_SLOT_INVALID`     | 提示词段 slot 非本插件域两段式                                                               |
| `PLUGIN_PROMPT_SECTION_CONFLICT` | 同 slot 提示词段重复注册（两段同位即拒）                                                     |
| `PLUGIN_CAPABILITY_DOOR_CLOSED`  | 高危面未开门即用（默认全关——见各受限开放节）                                                 |

装机域 `PLUGIN_INSTALL_FAILED` / `PLUGIN_UNINSTALL_REFUSED` 见 [usage.md](usage.md#plugins-插件管理)；错误码词面以宿主契约导出（`contracts` 公开面）为准。

错误全仓单基类 `BaseError`（`{ code, message, cause? }`）——catch 一律按 code 分派。

## 测试（testkit 生命周期证明）

〔实验面〕

宿主提供 `berry-agent/testkit`——插件作者的**生命周期证明矩阵**：对插件目录真跑一遍「装得上、挂载得出、事件收得到」，产出可贴 README 的 markdown 回执（testkit 域现处 experimental 级——升级评估随真发节奏）。八行断言：

| 行                                        | 证什么                                                 |
| ----------------------------------------- | ------------------------------------------------------ |
| install（装机 + pack 完整性）             | 真装机落账 + npm pack 产物含装载必需文件（发布物自检） |
| mount（真装载 activated + 注册账在场）    | 启用行落盘 + 真装载进 activated + 期望命令注册账在场   |
| 事件面（plugin/mounted 恰一笔）           | 审计词真词面、恰一笔不重放                             |
| 幂等/负向（换代不双注 + mountRow 重名拒） | `/reload` 同语义换代后旧代出账新代单注；重复启用行被拒 |
| toggle（行翻转两断言）                    | 禁用/回启用两向旗标生效                                |
| 开门面（plugin/opens 幂等 diff）          | 行 `opens` 授予审计恰一笔、同面再 boot 不重放          |
| unmount（disposer 回卷 + 注册账缺席）     | 完整卸载序双腿全跑、命令/监听账面归零（真实缺席证明）  |
| 残留检查（审计词 + 数据面双白名单）       | 零越权词汇、零残留文件（宿主记账方白名单豁免）         |

全部断言经**真装载整体走真**（真装机、真 enabled.yaml 落盘、真 jiti 求值、真审计词）——手工拼 ctx 的证明不算数。

**定位边界**：testkit 不是作者的单测框架（业务逻辑单测归作者自选框架）、不是宿主 CI——它守的是「插件与宿主装载契约的符合性」这一层。

消费回路（devDep——宿主真发前以 `file:` 链本地狗粮，需先在宿主仓 `npm run build`（exports 指 `dist/` 产物））：

```bash
npm install --save-dev berry-agent        # 真发后；真发前：npm install --save-dev file:../berry-agent
```

```ts
// test/lifecycle.test.ts（vitest / node:test 均可——testkit 只是一段异步函数）
import { join } from 'node:path';
import { proveLifecycleMatrix, formatMatrixReceipt } from 'berry-agent/testkit';

const report = await proveLifecycleMatrix({
  pluginDir: join(import.meta.dirname, '..'), // 插件包根（真盘）
  expect: { commands: ['my-command'] }, // 期望装载后已注册的界面命令名（可选声明面）
});
if (!report.ok) throw new Error(formatMatrixReceipt(report)); // 回执即失败明细
```

`formatMatrixReceipt(report)` 产出 markdown 表——贴进插件 README 即「生命周期已证明」的公开回执。

注意：

- testkit 是**作者侧 devDep 消费面**——只在你的测试文件里 import；插件入口运行时 import `berry-agent/testkit` 不在装载器虚拟面六键闭集内，会被 `PLUGIN_IMPORT_FORBIDDEN` 拒载（见上[import 白名单](#import-白名单插件可-import-什么)）；
- **TS 作者的类型现状**：`berry-agent/testkit` v1 无类型锚——这是已拍板权衡（`.d.ts` 发射闭包与发布物收口纪律冲突——类型声明文件不在宿主包发布物白名单内、testkit 面随包发射即破白名单收口律，类型锚随后续批立题接入）；TS 项目 import 需自持模块声明（`declare module 'berry-agent/testkit'`）或容忍 implicit any（无处理时实测报 TS7016）；
- install 行内置 **npm pack 完整性预检**（`--dry-run` 零 tarball 落盘）：发布物缺 `entry` 入口、`skills`/`agents` 声明目录文件当场红；npm 缺席的环境该行落 skipped（环境位如实呈现，非放行；`packCheck: false` 可显式关）；
- 假宿主已注入 **channels-ui 受局面**（`ctx.ui` 消费腿可证）：apply 期 `ctx.ui.notify(...)` 装载成功且收件经 harness 的 `ui.notifies()` 可断言（`notify` 无会话位恒可）；`hasAudience` 恒 `false`（假宿主无真人观众），假宿主零已注册会话——阻塞四件 confirm/select/input/questions 按真判序拒（装载期无锚 `UI_ASK_UNANCHORED`）、单向原语无锚 no-op warn（降级 warn 走 harness `warn` 出口，默认静默）；
- 首版锁假宿主层 + 真装载器两层——真宿主层断言（真模型行为）随后续版本随金样轨并轨。

## 生态状态

alpha 期的诚实口径——不渲染繁荣，也不自贬：

- **npm 是主市场**：`berry-agent-plugin` keyword 检索即生态全集。当前第三方件为零，这是**有意等待**而非缺口——manifest `api` 块兼容执法在首个正式版（dist-tag `latest`）点火，点火前进场的第三方件须自担版本断裂风险，生态起步以点火日为界更干净；
- **市场聚合零门槛、宿主不运营**：任一 git 仓或本地目录放一份 catalog（见下[发布](#发布)节市场仓段）即可聚合分发。宿主不运营官方市场仓、不预置默认源——用户显式 `berry marketplace add` 才入场，无推送、无默认加载；
- **本地零网络全链试跑**：本仓 [examples/](../examples/) 自带一份四条目 catalog（两模板件 + notify / telegram-channel 两范式件）——`berry marketplace add ./examples` → `discover` → `install` 即走完 local 源市场全链；
- **官方件即首批样例**：17 件 `core:` 插件与第三方同装载纪律、同审计（装载机制如实双轨：官方件引用形直调、第三方磁盘装载；官方件高危面经宿主装配裁决豁免门检），本身就是「插件能长成什么样」的狗粮样例；通知类范式件已落地 examples（notify / telegram-channel 两件——无人值守「跑完主动找人」切面）。

## 发布

```json
{
  "name": "my-berry-plugin",
  "keywords": ["berry-agent-plugin"]
}
```

`berry-agent-plugin` keyword 是 npm 生态发现键——按此键检索即得插件生态全集。发布常规 npm 包即可；用户侧装机动词全在场：`berry plugins install npm:<包名>`（npm 源含钉版安装 + `--omit=dev` + min-release-age 供应链护栏；另有 `git:<url>[#<ref>]` 与 `local:<路径>` 两源形，ref 词法详见 [usage.md](usage.md#plugins-插件管理)；TUI `/plugins` 面只承载载态查看与行编辑——装机走 CLI）。装机写入账本与启用行，成功尾提示重载（TUI 行编辑面自动链 `/reload`，CLI 面下次启动生效）。

发布前清单：

1. **keyword 单源**：`berry-agent-plugin` 恰在 package.json `keywords`——发现键漏写即从生态检索面消失；
2. **pack 完整性**：`npm pack --dry-run` 检查产物含装载必需文件（`entry` 入口、`skills`/`agents` 声明目录全部文件）——testkit 矩阵 install 行已内置此预检（见上[测试节](#测试testkit-生命周期证明)）；
3. **生命周期证明**：testkit 八行全绿，回执贴 README；
4. **secret 零明文**：`configSchema` `secret` 型键不携明文值（package.json 与 enabled.yaml 双源均拒——装载即红）。

**另入第三方市场仓（可选）**：npm 之外，插件也可经由任一自建市场仓聚合分发——市场仓即一份 catalog 索引（`marketplace.json` 条目表，每条目 `name` + `source` 源指针〔npm 包名/git url+sha/相对子目录〕；catalog 文件嵌套于仓内 `.omp-plugin/` 或 `.claude-plugin/` 目录——双路径读序前者优先、后者回落，与 [usage.md](usage.md#marketplace-市场聚合) 同源），宿主侧 `berry marketplace add <仓址>` 后即可 `discover` / `install`（词法见 [usage.md](usage.md#marketplace-市场聚合)）；TUI 用户也可在会话内 `/marketplace` 市场副屏直接安装/卸载/更新（与 CLI 同服务面——见 [usage.md](usage.md#marketplace-市场聚合)）。本仓 [examples/](../examples/) 即一份可零网络试跑的本地市场仓（`berry marketplace add ./examples`——四件四条目：两模板件 + notify / telegram-channel 两范式件）；npm 包仍是装机物本体——市场仓只提供目录聚合，不改变三源分发纪律。

## 最小完整示例

```ts
// my-plugin/index.ts
import type { ToolDefinition } from 'berry-agent'; // 宿主契约公开面（虚拟主键注入）

export default async function apply(ctx, config) {
  // ctx 能力面见上表；此处以结构类型消费（类型面随后续版本随虚拟面扩充）
  const disposeTool = ctx.tools.register({
    name: 'echo_twice',
    description: '把输入重复两遍返回',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    effect: 'read',
    async execute(args) {
      const text = String((args as { text: string }).text);
      return { isError: false, content: [{ type: 'text', text: `${text}${text}` }] };
    },
  } satisfies ToolDefinition);

  const disposeCommand = ctx.channels.registerCommand(
    'twice',
    (args) => {
      // 命令 handler 单参形（通道契约）：args.raw = 命令名后的输入原文（引号形态
      // 原样）、args.argv = 引号感知切分的词数组；返回值 void 无回执——呈现走
      // ctx.ui.notify 等通道原语（与 examples/minimal-code-plugin/entry.js 同形）
      ctx.ui.notify(`命令收到：${args.raw}`);
    },
    '重复两遍示例命令',
    // 第四位 options（皆可选）：aliases = 别名键集（同一 handler 的第二查找键，词法
    // 同主名、不出现在补全与帮助里）；hidden = 隐藏位（键入即生效，只是不列）；
    // availableDuringTask = false 表示 TUI 里回复进行中不可用（提交时报错并保留
    // 输入，handler 不会被调到）
    { aliases: ['twice-alias'], availableDuringTask: true },
  );

  return () => {
    disposeTool();
    disposeCommand(); // 主名与仍属于本条的别名键一并注销
  };
}
```

## 下一步

- [examples/](../examples/)——四形示例件（最小代码插件 / 纯技能包两模板可用 `--plugin-file` 直接试跑；notify 范式件试跑需先以顶层 doors 段开 `sessions.observe-cross`；Telegram 双向渠道范式件两门只能经装机行 `opens` 授予、不能 `--plugin-file` 试跑）；
- [开发指南](./development.md)——本仓开发约定与门禁；
- [运维手册](./operations.md)——enabled.yaml 运维与插件故障排查。
