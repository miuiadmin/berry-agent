<div align="center">

# berry-agent

**AGI 时代的无人值守自进化 Agent——替你值守、替你长跑、越用越懂你。**

对话与编码即本体。一切能力——shell、技能、浏览器、定时任务、记忆、Web 界面——
皆以**插件**形式提供；官方插件与社区插件走同一套机制，第一方无私有车道。

<p>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm version" src="https://img.shields.io/npm/v/berry-agent?style=flat-square&color=cb3837"></a>
  <a href="https://github.com/miuiadmin/berry-agent/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/miuiadmin/berry-agent/ci.yml?branch=dev&style=flat-square"></a>
  <a href="./LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-brightgreen?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/berry-agent"><img alt="npm downloads" src="https://img.shields.io/npm/dm/berry-agent?style=flat-square&color=555555"></a>
  <a href="https://nodejs.org"><img alt="Node.js ≥ 24" src="https://img.shields.io/badge/node-%E2%89%A5%2024-339933?style=flat-square&logo=nodedotjs&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
</p>

<p>
  <a href="README.md">English</a> |
  <strong>简体中文</strong> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.ru.md">Русский</a>
</p>

**17** 项内置能力随包出厂 · **0** 遥测——不上传统计与崩溃报告

> 状态：`0.1.1-alpha.22`——早期 alpha、迭代很快；插件 API 在 1.0 前仍可能调整。

</div>

---

## 我们的坐标

AGI（通用人工智能）正在逼近；它身后等着 RSI（递归自我改进）——系统改进自身、
而改进又让「改进本身」更强的正反馈循环。berry-agent 两者都不是，也不假装是。
它是给这个时代真正的问题一个工程回答：

**当智能足够便宜、足够通用，谁来替你值守？**

前沿模型同时属于所有人，也就不对任何人负责——请求从来改变不了它的权重。Agent
的价值走的是另一条路：智能本身逐月变便宜，而懂你的那部分——你的记忆、你的
偏好、与你一同长出的技能——无法被再生成。这个不对称，就是产品本身。

所以我们把自进化当产品原则来交付，而不是宣言。它从今天就可验证的有界闭环
开始——会话沉淀为记忆、经验沉淀为技能、每一步运行都可回放可审计——而不是
重写自身的宏大叙事。基座强在接口、能力长在插件、进化只碰数据：安全判据面
（开门制、预算护栏、审计时间线）属宿主裁决权，永远在进化的射程之外。

## 为什么是 berry-agent

|                        |                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **为无人值守而生**     | 目标驱动的续跑——小时级 soak 实测、`kill -9` 硬杀后验证可恢复。降低人工干预，以 AI 全自动化为目标。                               |
| **越用越懂你**         | 有界自进化闭环——会话沉淀为记忆、偏好与技能，行为随使用变好；可审计、可清除：进化只碰数据，永不碰安全判据面。                     |
| **一切皆插件**         | shell、技能、网络取数、定时任务、目标续跑、子代理、快照、记忆、MCP、LSP、浏览器、Web 界面……17 项官方能力与你的扩展走同一套机制。 |
| **开门制，不靠默契**   | 危险能力一律坐在显式门后——`berry doors list` 逐门可见态；装得进不隐含权限，安装插件永不默认授权。                                |
| **模型无关**           | Anthropic、OpenAI、Google 等统一接入面。一个环境变量换模型，零代码改动、零锁定。                                                 |
| **会话可信**           | 每场会话落 SQLite——fork / resume / search / reindex；运行时断言「模型可见 ≡ 已记录」，看到即存下。                               |
| **三面自动化**         | TUI 驾驶、Web UI + `/v1/*` HTTP 监督、SDK 与 MCP 编程接入——一个 Agent，各类消费者通吃。                                          |
| **零遥测**             | 无使用统计、无崩溃上报、外传零字节。默认网络行为 = 模型调用 + 你显式要的动作 + TUI 交互启动一次有界只读版本检查（24h 节流、env 一键归零），此外零。 |

## 自进化：有界、可审计

「自进化」在今天的 berry-agent 里具体指什么：

- **记忆复利**——`core:memory` 跨会话记住要紧的事：事实、偏好、工作风格。每场对话让下一场更利。
- **经验成技能**——反复出现的工作套路沉淀为技能包（`SKILL.md`）：长出来的是可复用的手艺，而不只是更长的上下文。
- **步步可审计**——会话落 SQLite，运行时断言「模型可见 ≡ 已记录」；rewind 与重放是一等公民。
- **进化止于数据**——Agent 永不重写自己的基座与安全判据面。`~/.berry-agent/` 是你的：可检视、可备份、可清零。

## 快速开始

要求 Node.js ≥ 24。

```bash
# 不安装先试
npx berry-agent

# 全局安装
npm install -g berry-agent

# 或两段式安装脚本（先落盘再执行；不要用管道直灌，断流会让 shell 执行半截脚本）
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

npm 打出 `added N packages` 即安装成功——用 `berry --version` 验证（回显已装
版本）。过程中出现的黄色 `npm warn` 是生态级提醒而非报错：一是 npm 的安装脚本
审批策略，二是模型供应商依赖链深处久已废弃的包（如 `node-domexception`）。
berry-agent 自身零安装脚本（SQLite 绑定为预编译产物，无需编译），用更严格的
`npm install -g --ignore-scripts berry-agent` 安装行为完全一致，并可消掉脚本
审批提醒。

装好后的命令是 **`berry`**：

```bash
berry                    # TUI：直进对话（按当前目录续接最新会话）
berry run "一句话单发"     # 单次执行 → stdout
berry sessions list      # 会话管理：list / resume / fork / rename / search / reindex / export / import / delete（两段式确认，不可恢复）
berry plugins list       # 插件管理：list / check / install / uninstall / mount / unmount / toggle / update
berry credentials list   # 凭证管理：add / list / rm（TUI 另有 oauth 授权流）
berry doors list         # 开门制门态只读（开/关走 TUI /doors open|close）
berry serve --port 7860  # 常驻宿主（Web 界面 + /v1/* 程序调用面）
```

从 alpha.1 升级的用户：bin 已换代为 `berry`——净切、不留双名别名；npm 升级会把旧链 `berry-agent` 自动重链为 `berry`，旧命令名随之失效，脚本请改用 `berry`。

首启自动创建 `~/.berry-agent/`。模型默认 `anthropic/claude-sonnet-5`（凭证按
provider 生态变量供给，如 `ANTHROPIC_API_KEY`；或 TUI 内 `/setup` 向导——官方渠道
与自定义 Anthropic/OpenAI 兼容网关同场配置、当场生效），`BERRY_AGENT_MODEL` 可覆盖。
完整命令族、旗标、环境变量与 TUI 键位见[使用指南](./docs/usage.md)。

## 内置插件 17 个

全部随包出厂、默认启用，可逐个禁用——`core:issue` 需配置后才装载、
`core:request-user-input` 需在设置中开启 `requestUserInput` 后才注册工具
（见[使用指南](./docs/usage.md)）。

| 插件               | 带来                              |
| ------------------ | --------------------------------- |
| `core:exec`        | shell 执行                        |
| `core:skills`      | 技能包（`SKILL.md`）              |
| `core:web`         | 网络取数                          |
| `core:scheduler`   | 定时任务                          |
| `core:goal`        | 目标续跑                          |
| `core:subagent`    | 子代理                            |
| `core:checkpoint`  | 边界快照 / rewind                 |
| `core:memory`      | 记忆                              |
| `core:mcp`         | MCP 客户端——挂载外部 MCP server   |
| `core:lsp`         | LSP 客户端——语言服务器智能        |
| `core:browser`     | 浏览器自动化                      |
| `core:webui`       | Web 界面                          |
| `core:sdk`         | 程序自动化接入                    |
| `core:obs`         | 观测                              |
| `core:issue`       | issue 驱动工作模式                |
| `core:credentials` | 凭证代管——env 注入与 OAuth 授权流 |
| `core:request-user-input` | 结构化多问题提问（默认关闭） |

写你自己的插件：一份 manifest 加一个入口文件——见
[插件开发指南](./docs/plugin-development.md)与仓库随附的 [examples](./examples)。

第三方生态，如实陈述：npm keyword `berry-agent-plugin` 即发现键——尚无第三方件，
有意等待首个正式版的 API 治理点火。任一含市场 catalog 的仓库即可聚合分发；
本仓 `examples/` 自带一份，`berry marketplace add ./examples` 即可试用。

## 自动化接入

- **HTTP**——`berry serve` 起常驻宿主：Web 界面 + 版本化、Bearer 鉴权的
  `/v1/*` JSON API；`serve --daemon` 后台运行（`serve status` / `serve stop`）。
- **SDK**——类型化 TypeScript 客户端（stdio spawn / 直连 HTTP 两传输）随仓库同源；
  `berry-agent-sdk` npm 包 alpha 版已上 npm（`npm install berry-agent-sdk` 即装）、随主仓演进。
- **MCP**——`berry mcp` 以 MCP server 形态暴露 Agent，任意 MCP 客户端可接入。
- **ACP**——`berry acp` 以 ACP v1 agent 形态暴露 Agent，编辑器/聚合器 spawn 直连
  （详见[聚合工具适配指南](./docs/aggregators.md)）。

## 架构

机制在基座、策略在插件：宿主持有扩展点/钩子/事件/安全判据面，能力以插件表达。
29 模块构成单向 DAG——每一条依赖方向都由
[机器执法](./docs/architecture.md)（lint:topology 门禁）。

```mermaid
graph TD
    CLI["berry CLI<br/>run · sessions · plugins · doors · credentials · serve"]
    TUI["终端 UI"]
    WEB["Web 界面 + /v1/* HTTP"]
    HOST["宿主——组装中枢<br/>开门制 · 审计时间线 · 预算护栏"]
    LOOP["Agent 循环——模型无关 StreamFn"]
    PLUGINS["插件层<br/>20 扩展点 · 17 个内置插件"]
    STORE[("SQLite<br/>会话 · 记忆 · 审计")]
    CLI --> HOST
    TUI --> HOST
    WEB --> HOST
    HOST --> LOOP
    LOOP --> PLUGINS
    LOOP --> STORE
    PLUGINS --> STORE
```

## 文档

| 册                                           | 内容                                 |
| -------------------------------------------- | ------------------------------------ |
| [架构总览](./docs/architecture.md)           | 分层、模块拓扑、运行时骨架、安全模型 |
| [使用指南](./docs/usage.md)                  | 安装、命令族、TUI、环境变量          |
| [插件开发指南](./docs/plugin-development.md) | manifest、ctx 能力面、扩展点、发布   |
| [开发指南](./docs/development.md)            | 门禁、拓扑律、测试纪律、贡献流程     |
| [运维手册](./docs/operations.md)             | 数据目录、备份恢复、故障排查         |
| [聚合工具适配指南](./docs/aggregators.md)    | 嵌入 berry：发现、无头执行、serve、MCP、ACP |

## 开发

```bash
npm install
npm run typecheck       # 门禁一：tsc --noEmit
npm test                # 门禁二：两段式 vitest run（并行轨先收口、timing 轨独立进程后跑）
npm run lint:topology   # 门禁三：模块 DAG + API 快照 + 词汇查项 + 钩子覆盖 + 公开文档结构查项
npm run format:check    # 门禁四：prettier 检查
npm run build           # 构建链（webui → tsc → API 声明快照）
```

四门禁每次推送在 CI 全绿。参与贡献见[开发指南](./docs/development.md)与
[CONTRIBUTING](./CONTRIBUTING.md)；安全漏洞披露走 [SECURITY.md](./SECURITY.md)。

## License

[MIT](./LICENSE)
