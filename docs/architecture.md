# 架构总览

本文自包含描述 berry-agent 的整体架构：定位、模块拓扑、运行时骨架、数据与通道。与代码同步维护；用法见[使用指南](./usage.md)，插件开发见[插件开发指南](./plugin-development.md)。

## 一句话定位

**AGI 时代的无人值守自进化个人 Agent**——对话与编码即本体，一切能力以**插件**装载。

核心理念一句话：**基座强在接口，能力长在插件**。接口承载力（扩展点、钩子、事件、服务面）做满、契约稳定做久；判据面（准入、安全固定件）属宿主裁决权，接口面属插件表达域——装得进不隐含权限。

## 分层：宿主固定件 + core: 官方插件

全仓 29 席模块单向 DAG（`npm run lint:topology` 执法——相对导入只走边表白名单，未声明边即红；「声明未用」死边暂不执法）。

工程验收面：全量测试 14,700+ 用例随四门禁常绿（测试数随版本增长，现数以 CI 为真源）；发布走六道机器验收契约——门禁净树前置、registry 探测、包内容白名单、深对照幂等 + README 六语版本一致性、dist-tag 传播复核、tag 收口（`tools/release.mjs` 单源）。

### 宿主固定件 12（卸掉任一件，首启「问→做→守→存」循环断）

| 模块           | 职责                                                                                 |
| -------------- | ------------------------------------------------------------------------------------ |
| `contracts`    | 全仓共享契约与词汇（事件词汇、错误基类 `BaseError`）——零依赖                         |
| `context`      | 作用域容器（服务目录、effect 回卷、fork 级联）                                       |
| `session`      | 会话域（SessionManager：创建/open/fork/检索）                                        |
| `agent`        | 模型对话域（loop 只认 StreamFn 签名——不 import llm）                                 |
| `llm`          | 模型运行时（provider 注册表、faux 测试 provider）                                    |
| `persist`      | 持久化（SQLite 单库、迁移框架、durable 事件、FTS 检索；better-sqlite3 只准出现在此） |
| `tools`        | 工具注册表与工具调用域                                                               |
| `safety`       | 安全判据面（沙箱模式、审批 ask/decide、tool-policy 策略表）                          |
| `compaction`   | 上下文压缩（摘要折叠 + 压缩归档可逆回归——`ccr_retrieve` 原文检索服务面）             |
| `channels`     | 呈现通道核（信封路由、backend 注册、TUI 引擎全套件族）                               |
| `conversation` | 对话组合域（ConversationDriver、三通道路由、todo 机器）                              |
| `host`         | 装配根（CLI 解析/分派、运行时组装、插件装载、六入口）                                |

### core: 官方插件 17（随包出厂、默认启用可禁用；`core:issue` 需 `enabled.yaml` 配 `config` 才装载，`core:request-user-input` 需设置开启 `requestUserInput` 后才注册工具；id 以 `core:` 前缀，同装载纪律装配——第一方无私有车道（指同轨面：启用清单合成 / apply 契约 / 依赖轮次；不指装载机制单轨——官方件引用形直调、社区件磁盘装载））

| 插件               | 能力                                                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core:exec`        | shell 执行工具族（bash 工具、进程树杀、输出截尾、env 白名单）                                                                                                                                                                 |
| `core:skills`      | 技能装载（SKILL.md 双层结构、六位发现层、渐进披露、load_skill 按需装载〔节级寻址 / mode 行级过滤〕、skill_manage）                                                                                                            |
| `core:web`         | 网络取数（fetch 工具 + ctx.fetch + SSRF 五卫生件）                                                                                                                                                                            |
| `core:scheduler`   | 定时任务（jobs 表、抢占、`/tick`、cron 可选后端）                                                                                                                                                                             |
| `core:goal`        | 目标续跑（goals 表族、计划态 fold、wake 双复位、预算双轨、达上限停靠-唤醒）                                                                                                                                                   |
| `core:subagent`    | 子代理（Job 注册表、provider 面、声明式物化）                                                                                                                                                                                 |
| `core:checkpoint`  | 边界快照（修改前快照、blob 仓、`/rewind`）                                                                                                                                                                                    |
| `core:memory`      | 记忆（表族、合并/极性、注入两路、周期提取、导入导出）                                                                                                                                                                         |
| `core:mcp`         | MCP 客户端桥（stdio JSON-RPC 手写最小桥）                                                                                                                                                                                     |
| `core:lsp`         | LSP 客户端桥（Content-Length 帧、惰性实例、诊断回流）                                                                                                                                                                         |
| `core:browser`     | 浏览器（CDP 手写桥、引擎发现、十工具、/browser install、引擎出口代理〔引擎全部出网流量改走回环代理受 SSRF 卫生单源同源两查——重定向链/子资源/页内 fetch 全流量钉死〕）                                                         |
| `core:webui`       | Web 界面（SPA + `/api/*`，经 SDK HTTP 面路由扩展位挂载）                                                                                                                                                                      |
| `core:sdk`         | 自动化通道（HTTP+SSE `/v1/*` 传输、daemon 编舞、路由扩展位）                                                                                                                                                                  |
| `core:obs`         | 观测（rollup 表族、`obs_query`、告警通知；自管库）                                                                                                                                                                            |
| `core:issue`       | issue 模式（GitHub 轮询 + webhook、worktree 隔离 + 前次分支指路、交付验证门〔verifyCommand 真跑、未过拒交付〕、escalation 登记转人审、编排定序〔验证门→escalation→模式〕、核对纪律句、needs-human 判词、draft/auto 交付映射） |
| `core:credentials` | 凭证代管（加密存储、`ctx.get("secrets")` 受理制开启、`@credentials:` env 注入、oauth 流与刷新链、`/credentials` 界面）                                                                                                        |
| `core:request-user-input` | 结构化多问题提问工具（模型向你提问；默认关闭——`settings.requestUserInput` 开启后注册）                                                                                                                               |

## 运行时骨架

```
bin (berry) → host/main
  ├─ 崩溃/信号编舞（crash.log 取证、SIGINT②/SIGTERM 优雅序）
  ├─ parseCli + dispatchCli（用法错退 2 / help·version 短路 / 非 TTY 卫兵退 2）
  └─ 六入口
      ├─ TUI（无参）──┐
      ├─ run 单次执行 ├─ assembleHostStack 公共段：
      ├─ serve 常驻    │   单活跃机标记 → 开库迁移 → 披露段 → 根作用域
      ├─ mcp 包装     │   → conversation 栈 → 插件装载（Kahn 轮次）
      ├─ acp 包装     │
      └─ 诊断命令 ────┘     （dump-config / plugins list / sessions fork 同构）
```

要点：

- **单活跃机**：同一数据目录同一时刻恰一活跃进程（`active.json` 标记携进程启动指纹——pid 判活，死 pid 或 pid 被系统复用〔指纹不符〕自动接管）；
- **插件装载**：core: 注册表内置全启（例外 `core:issue`——默认无 `config` 即零装载）+ `enabled.yaml` 用户行覆盖；装载判据面含 API 版本治理门（manifest `api` 块 × 宿主 apiVersion 三色裁决——红即行级隔离拒载、core 件红即宿主 fail-loud 拒启）；Kahn 轮次按 `ctx.provide` 依赖解锁排序；装载失败三档（跳过 / 降级 / 拒启）分立；
- **`:memory:` 同构纪律**：诊断命令与真实入口走同一装配序真源（`assembleHostStack`），防侧门件；
- **退出码四档**：0 成功（含诚实空）/ 1 执行失败 / 2 环境态误用（用法错、非 TTY）/ 130 中止（run 协作中止——SIGINT，「取消 ≠ 出错」）。

## 会话与存储

- **单库单文件**：`<数据目录>/sessions.db`（SQLite；数据目录默认 `~/.berry-agent`，`--data-dir` > `BERRY_AGENT_DATA_DIR` > 默认；库文件另走 `BERRY_AGENT_DB_PATH` 单文件覆盖（恒赢）可独立重定位），0600 权限自检；
- **durable 事件流**：会话内 `seq` 单调、append-only；投影（transcript / todo / 快照）全是 fold 派生物——坏投影可由事件流重建；
- **FTS**：`session_fts` 全文索引（trigram、bm25）跨会话检索——派生物不修不补，`sessions reindex` 重建即修复；
- **fork**：边界快照分叉（种子事件只随种子走，活体优先事实源）；
- **记忆**：`core:memory` 表族（uuidv7 主键、版本链、TTL、效用分）+ FTS 检索。

数据目录全貌见[运维手册](./operations.md#数据目录)。

## 呈现通道

- **TUI（主界面）**：`channels` 内自研栈——渲染引擎（diff 帧管线、xterm oracle 互证）、输入解码（kitty 推栈、bracketed paste、鼠标 SGR 1006 + X10 降级链）、编辑器（fish 式 undo、IME）、Markdown 件、二十个内建面板（明细见[使用指南](./usage.md#tui-面板)；面板滚轮滚动 + 线性选区 OSC 52 复制；主对话面 v1 不消费鼠标）；
- **Web 界面（`--port` 开启）**：`core:webui` SPA + REST/SSE，经 `core:sdk` HTTP 面的路由扩展位挂载——恒回环、token 鉴权、三防线（Host/Origin/回环判定）；预算停靠态（`session/paused`）v1 不进 Web 呈现面——停靠/唤醒的可见位 = TUI 命令族与模型工具 `session_list`；
- **SDK**：类型化 TypeScript 客户端（spawn stdio / 直连 HTTP 两传输）+ MCP 包装形态 + ACP 包装形态（`berry acp`——Agent Client Protocol v1 stdio server，hapi 等 ACP 客户端 spawn 直连）——自动化通道的完整契约面；SDK 源码在仓内 `packages/berry-agent-sdk`，`berry-agent-sdk` npm 包 alpha 版已上 npm（`npm install berry-agent-sdk` 即装）、随主仓演进；
- **信封路由**：多 backend 并存（TUI + Web 同时在场），按 sessionId 各投各；审批（ask/decide）跨入口裁决，先 settle 者胜。

## 安全模型

- **沙箱模式**：read-only / workspace-write / danger（升权 allowed-once 审批缺席即 fail-closed）；
- **审批**：按审批策略分四档——`on-request`（默认：工作区内的文件写入与命令执行免问，已知危险命令仍问）/ `ask`（每次都问）/ `auto-approve`（全自动：不发起任何审批询问——无沙箱全部放行，有沙箱时沙箱内放行、沙箱外直接拒绝）/ `never`（直接拒绝）；需问询时工具执行前 ask → 用户应答（allow / deny / always）——`always` 落 `tool-policy.json`（工具策略表）持久回写；用户手写同表 `deny` 条目 = 主权硬拒（先于一切审批面、不可翻转）。手写 `allow` 条目含 `git` 时请注意：git 命令可经 worktree 配置触及主仓版本史、可外推远端——含 git 的放行是信任边界外推，宜窄词干（如 `git status`）勿宽前缀；`git push` 在模型面任何模式恒截获（EXEC_GIT_PUSH_DENIED——发布动作走宿主编排面），allow 条目放行不了它；
- **权限预设**：conservative（只读 + `ask`）/ balanced（默认——工作区可写 + `on-request`）/ open（工作区可写 + `on-request` + 建议集）三预设打包（TUI `/approval preset` 写盘 `settings.json` 两键 + open 预设建议集 append；CLI `--preset` 逐次生效不写盘）——四层解析：工具参数 > 会话策略 > CLI 旗标 > settings.json > 代码常量；
- **SSRF 卫生**：URL 白名单 → 私网双查（字面 + DNS）→ 重定向逐跳复检 → 字节上限；校验通过地址集连接级钉死（DNS rebinding「校验时公网、连接时内网」TOCTOU 闭合）；
- **进程治理**：detached 进程组、树杀、登记簿孤儿清扫、pid 复用防线；
- **默认零数据外传（零遥测）**：无使用统计、无崩溃上报；TUI 交互启动含一次有界只读版本检查（零外传）——出厂网络面仅凭证供给的模型调用、用户显式动作（`/setup` 自定义渠道的模型清单拉取腿——`{baseUrl}/models` 按协议分叉拼接、SSRF 守卫必经）与该有界检查腿。

## 更多

- [使用指南](./usage.md)——安装、CLI 命令族、TUI 键位、环境变量；
- [插件开发指南](./plugin-development.md)——manifest、ctx 能力面、扩展点、发布；
- [开发指南](./development.md)——仓库布局、四门禁、测试纪律、工程约定；
- [运维手册](./operations.md)——数据目录、备份恢复、故障排查。
