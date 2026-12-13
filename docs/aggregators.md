# 聚合工具适配指南

面向把 berry-agent 当作被驱动 agent 接入的编排器 / 工作台 / 编辑器作者（paseo、hapi、t3 code、Zed 型 ACP 宿主，或自研脚本）。自包含覆盖：发现与探活、无头执行、常驻服务面、审批转发、隔离与密钥边界。安装与日常使用见[使用指南](./usage.md)。

> 状态：`0.1.x`（alpha）。CLI 与 SDK 面已可用且向后兼容承诺按「加法扩展不破坏——例外以各节迁移注为准」执行；`berry acp`（ACP v1 server 包装形态）已落地——聚合器经本文的 run / serve / MCP / ACP 四面接入。

## 一、发现与探活

- 二进制名 `berry`（npm 包名 `berry-agent`，`npm install -g berry-agent` 后 PATH 可寻址）。
- 探活：`berry --version`（裸 semver 一行，退出码 0；未安装即非零——可直接作 systemd/cron 探活判据）。
- 版本协商：SDK / HTTP 面带协议版本（见下）；CLI 旗标面无版本握手，聚合器按 `--version` 前缀分档即可。
- 环境变量一律 `BERRY_AGENT_*` 前缀：`BERRY_AGENT_MODEL`（覆盖缺省模型）、`BERRY_AGENT_DATA_DIR`（覆盖 `~/.berry-agent` 数据目录）、`BERRY_AGENT_LOG_LEVEL`（error/warn/info/debug/silent，缺省 info）。

## 二、无头执行：`berry run`（一问一答 / 管道形）

```bash
berry run "总结这个仓库的架构"            # stdout 出末条 assistant 文本
cat report.md | berry run -              # `-` 位参 = 从 stdin 读全文作消息体
berry run - < input.txt                  # 同上（重定向形）
berry run -- -                           # 字面 "-" 作消息（`--` 终结符后恒字面）
```

| 面         | 事实                                                                                                                                                                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 输出三档   | `--output-format text`（缺省，stdout 只出末条 assistant 文本）/\| `json`（终值单对象一行 NDJSON：`sessionId`/`status`/`turns`/`usage`/`durationMs`/`models`〔逐模型 usage 分解〕/`lastMessage`）/\| `stream`（AgentEvent NDJSON 逐事件直出——与 serve 线协议同源事件面；它的 `message_update` 是活体累计快照，与 serve / HTTP 线面的增量帧分立，见 §三「`message_update` 是增量」）                                                      |
| stdin 喂入 | `-` 位置参数 = 读 stdin 全文（EOF 止）；非 `-` 一律不读；超 10 MiB（UTF-8 字节）或空输入 = 用法错退 2                                                                                                                                                                                                                        |
| 续接族     | `--session <id>`（按 id 续接）/ `--continue`（取 cwd 最新会话续接）/ `--fork`（边界快照分叉，不带 id 取 cwd 最新）——三者互斥；**缺省每次新建会话**（脚本可预期性优先）。聚合器落盘 berry 的 `sessionId` 后续接即为原生 session_id 直用，零映射                                                                               |
| 退出码四档 | `0` 成功收场；`1` 执行失败（failed/truncated）；`2` 用法错；`130` 中止（aborted——SIGINT 协作中止，「取消 ≠ 出错」可判别）。**错误路径必及时非零退出，不挂死**                                                                                                                                                                |
| 产物位     | `--output-last-message <file>`（末条 assistant 文本原子写文件——CI 取产物不解析 stdout）；`--output-schema <file>`（typebox JSON Schema 收场约束，不合退 1 带 `STRUCTURED_OUTPUT_*` 码）                                                                                                                                      |
| 预算/沙箱  | `--read-only`（只读沙箱单发）/ `--preset conservative\|balanced\|open`（权限预设逐次生效）；`--max-turns <n>`（到帽截断，status 如实标 `truncated`）                                                                                                                                                                         |
| 降流量     | `--no-delta`（退订 `message_update`——run stream 剥的是累计快照，serve 线面剥的是增量帧；整消息事件仍在）；`--ephemeral`（零落盘单发——不留会话痕，聚合器自管留档时用）                                                                                                                                                                                                    |
| 审批通道   | run 无交互应答者：未预填时审批类原语 fail-closed（不挂死）——无人值守预填用 `--answers "tool=answer,..."`（approve/reject/always 三值、全等或 `前缀*` 通配；**always 只做会话内粘性、不落跨会话策略表**；默认审批策略 `on-request` 下工作区内的文件写入与命令执行免问直跑——预填「拒」不再拦它们，预填只对宿主侧工具与已知危险命令的问询生效；要什么都不执行用 `--read-only` / `--preset conservative`）；交互审批转发走 serve 面的 `decide`（B1 决策袋：approve 伴 `updatedInput` 改写 / always 伴 `suggestionIndex` 选定） |

- **互斥组**：`--read-only` 与 `--preset` 二选一；`--ephemeral` 与 `--answers` / 续接族（`--session` / `--continue` / `--fork`）/ `--tick` / `--background` 二选一——同给即用法错退 2。

## 三、常驻服务面：`berry serve`（多会话 / 流式 / 审批双向）

```bash
berry serve --daemon                 # 后台守护：Unix sock 缺省接入点
berry serve --daemon --port 7860     # + 统一 HTTP 面 TCP 侧（SPA + /api/* + /v1/*）
berry serve                          # 前台 stdio JSONL（一次一调用方——脚本 spawn 直连形态）
berry serve status / serve stop      # 探活（0 在跑/1 未跑）与优雅停（幂等）
```

- **接入点**：daemon 形缺省 `<数据目录>/serve/daemon.sock`（Unix-domain socket，本地文件权限即信任边界）；TCP 侧可选 `--sdk-port <n>`（daemon 专属；`--sdk-host` 非回环值**必配** `BERRY_AGENT_SDK_TOKEN`，缺席拒启）。
- **鉴权**：`Authorization: Bearer <token>`；未显式配 token 时 daemon 自动生成并在 `<数据目录>/serve/daemon.log` 披露（stderr 重定向位）。
- **版本协商**：每请求携 `x-sdk-protocol` 头，不符即 `400 SDK_PROTOCOL_MISMATCH`——第一天就版本化，不猜。
- **端点闭集**（`/v1/*`）：

| 端点            | 方法    | 语义                                                                                                                                                                          |
| --------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/v1/prompt`    | POST    | 新发/续发（`sessionId` 缺席即新建；携自选 `messageId` 幂等——同 ID 同内容重收执、异内容 `SDK_MESSAGE_CONFLICT`；回执首帧恒 `ack`，含 `sessionId`/`duplicate`/`routedChannel`） |
| `/v1/interrupt` | POST    | 中止在飞 run（HTTP 无应答档 = 204）                                                                                                                                           |
| `/v1/decide`    | POST    | **审批应答**（与 TUI/web 三入口同一竞速漏斗——先 settle 者胜，后到幂等回执 superseded）                                                                                        |
| `/v1/entries`   | POST    | 断线对账（`since` 窗口 `(since, 高水位]`，回 `nextCursor` 可跟尽）                                                                                                            |
| `/v1/sessions`  | GET     | 会话清单（id/标题/末活动时间）                                                                                                                                                |
| `/v1/events`    | GET SSE | 事件流建立（查询参 `sessionId`/`after`/`noDelta`——即 hello 动词的 HTTP 承载）                                                                                                 |

- **事件流与断线补齐**：`/v1/events` 先重放（`entries` 帧 → `replay-end` 游标帧）后直播（`event`/`heartbeat`/`ask` 帧）。每事件带 per-session 单调 `seq`；重连携 `after=N` 从断点续拉，或 `/v1/entries` 单独对账。**流式 delta 缺省开**，降流量用 `noDelta`（整消息事件仍在）。
- **`message_update` 是增量**：`event` 帧里 `message_update` 的 `partial`，其 text / thinking 块只含自上一帧以来新增的部分——客户端追加拼接；整消息终值以 `message_end` 帧的 `message` 为准。中途接入的流，首帧是到此为止的全文。同一会话的多条 `/v1/events` 流各自独立，各按本流的 `noDelta` 生效。增量帧丢失即流式中间态缺口（纯活体帧的 `seq` 同号，客户端无从侦测），终值由 `message_end` 或断连后的重放校正。`berry run --output-format stream` 不经线协议核，它的 `message_update` 仍是活体累计快照。**迁移注**：主包 `0.1.1-alpha.10` 及更早，serve stdio 与 HTTP 发出的 `message_update` 事实上是累计快照——按整段替换实现的客户端须改为追加，否则后一帧覆写前一帧、流式期只见最后一片（整消息终值仍可由 `message_end` 取回）。
- **心跳是协议义务**：idle 超阈（缺省 5000ms）即发 `heartbeat` 帧（载 sessionId/run 态/当前阶段 thinking·tool·retry/累计 elapsedMs）——「慢」不会被误读为「死」，聚合器状态机（idle/working/blocked）可直接消费。
- **事件类型是开放联合**：`event` 帧的事件类型会加法扩展，客户端对未知类型应忽略而非报错。`tool_execution_admitted`（工具调用经守门放行、即将执行时发出，载荷 `{ toolCallId }`；至多一次，位于 `tool_execution_start` 之后、首个进度与 `tool_execution_end` 之前；纯活体——不落 durable，重放流里没有）现随事件流外推。`compaction_progress`（上下文压缩进行中的进度帧：`stage` 取 `planning` / `summarizing` / `writing` / `done` / `deferred`——前三为执行阶段，`done` = 已落账，`deferred` = 摘要已产出、落账等静默期；各帧携起点时刻 `startedAt`〔Unix 毫秒〕与规模两位 `occludedMessages` / `occludedChars`，`summarizing` 增量帧另带 `generatedChars` / `targetChars`，`done` 帧带 `tokensBefore` / `tokensAfter`；纯活体——不落 durable，重放流里没有；压缩失败时不发终帧，成败以 `entry` 帧的 `compaction/end` 为准，`deferred` 形下落账兑现前还没有这条 `entry`；背压期与 `message_update` / `tool_execution_update` 同属可丢帧——丢帧只缺进度中间态，唯 `deferred` 终帧是例外：该帧被丢后，落账兑现之前既无 durable `entry`、也无别的帧替它收尾，客户端的压缩态会一直悬着，直到经 `/v1/entries` 补拉或重连重放见到 `compaction/end`）现随事件流外推。对事件类型做穷举 switch 的客户端编译期需补分支。
- **能力公告**（hello capabilities）：每个 `hello` 帧携带可选 `capabilities` 载荷——`models`（栈内模型清单）/ `tools`（工具名快照）/ `features`（能力串：`acp`·`mcp-server` = 安装级恒在、`webui` = 本进程面可开、`images` = 附件栈）。**每 hello 现取**（断线重连即重取）；快照语义——core:mcp 异步发现在途时 `tools` 可滞后，勿据单次快照判「永不」。与 §六 ACP initialize 能力位分立不合并（ACP 词面系官方 schema）。
- **审批外推**：run 遇审批即推 `ask` 帧（会话流上），聚合器人审后 `/v1/decide` 应答——这是**应答能力不是自动批准**；无订阅者时 fail-closed（不会挂着等）。
- **单活跃机**：一数据目录一 daemon（第二实例 `HOST_DATA_DIR_BUSY` 拒启）。ACP 形差异：`berry acp` 第二实例**不拒启**——自动纯字节代理入首实例（多连接复用，见[§六](#六acp-面berry-acp已落地)）。聚合器「拉起-接入」编舞：先 `serve status` 探活，未跑再 `--daemon` 拉起，然后连 sock/TCP——不发明自动接管。
- **npm SDK**：[`berry-agent-sdk`](https://www.npmjs.com/package/berry-agent-sdk)（零配置类型化客户端）——`spawnServeTransport`（托管 spawn `berry serve` stdio 子进程，一条 NDJSON 线）与 `httpSdkTransport`（sock/TCP + SSE 直连）两传输同一方法面：`prompt`/`subscribe`/`sessions`/`getEntries`/`decide`/`interrupt`。**推荐聚合器直接消费 SDK 包**，线协议词汇与主仓单源同编译、类型零漂移。

## 四、MCP 面：`berry mcp`（能力出口——被别家 agent 当工具调）

```bash
berry mcp                            # stdio MCP server（行帧 JSON-RPC）
```

- 工具面收窄两件（异步档）：`berry-agent`（会话发起/续接，受理即回执 sessionId；不带 `messageId` 时每次铸随机唯一键——要幂等由调用方自选 `messageId`）+ `berry-agent-reply`（durable 投影轮询，`lastSeq` 续读位）。
- **MCP 形无审批通道、无直播线**：只消费 durable 投影（审批 fail-closed 不经此面）。需要审批转发 / 实时流的聚合器走第三节 serve 面。
- 定位一句话：**MCP = 能力出口（工具被任意 host 消费）；会话出口 = serve/SDK 面**（ACP = 会话出口的协议兼容形）。berry 自身作为 MCP 客户端的消费经插件面配置——`berry mcp list / add <name> <command> [args…] / remove <name>` 客户端管理族直接编辑 core:mcp 行配置（零装配、`/reload` 生效；`add` 收绝对路径命令、词法拒绝用法错退 2、重名与缺席退 1 指路）。
- **进程退出码**：`0` 正常收线（stdin EOF / 优雅信号收口）且退出序落盘皆净 / `1` 传输面坏死、退出序落盘失败、撞 `HOST_DATA_DIR_BUSY`、启动或运行失败 / `2` 用法错或 `core:sdk` 插件未装载 / `130` 优雅退出窗内二次 `SIGINT`。

## 五、聚合器公约对照（ berry 侧承诺 ）

| 公约             | berry 侧                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 发现/探活        | PATH 寻址 `berry`；`--version` 探活（退出码即谓词）                                                                                                                 |
| worktree 承载    | **由聚合器自建**（每会话一 worktree + 专属分支）；berry 会话按 `workspace_root` 锚定（cwd 归一形），多会话多根天然分立，不碰聚合器主检出                            |
| 密钥自持         | berry 用**自身凭证面**（`~/.berry-agent` 凭证盒 + `BERRY_AGENT_MODEL`/渠道 env）——聚合器**勿注入**模型密钥；berry 不读聚合器的密钥托管（hapi 缺省重定向数据目录——凭证盒不随行，见 §六 hapi 数据目录说明） |
| 状态机消费       | `heartbeat` 帧（run 态/阶段）+ `agent_end` 终态——协议事件优先，无屏幕抓取需求                                                                                       |
| 会话续接         | 原生 `sessionId` 直用（`run --session` / `prompt` 携带 / ACP 形 `session/new·prompt` 与 `session/load`〔重放续接〕/ `session/resume`〔句柄续接〕）——聚合器落盘续接零映射 |
| 用量上报         | json 终值 `usage`/`models`（run 形——已结账可用）+ 事件流 `agent_end.usage` 位（serve 形——**预留态**：供源未落恒缺席，聚合器勿依赖；供源兑现另批）——聚合器不发明计量 |
| durable 崩溃接管 | 会话事件 durable 落库 + `seq`/`after` 重放——daemon 重启后聚合器从断点补齐，无第二套恢复路径                                                                         |

## 六、ACP 面：`berry acp`（已落地）

ACP（Agent Client Protocol）v1 agent 侧包装——Zed / paseo / hapi / t3 型宿主经 ACP 连驱 berry 的入口位。stdio 行帧 JSON-RPC、除全入口通用的 `--data-dir <path>` 外零旗标面（数据目录逐次位——聚合端要隔离到自有目录时用它，替代对 `BERRY_AGENT_DATA_DIR` 的依赖）：

```bash
berry acp     # stdio 直连（客户端 spawn 形态——宿主配置里填可执行名 + 参数）
```

- **方法基线集**（v1）：
  - `initialize`：protocolVersion 整数 1 回显制；能力位诚实——`loadSession: true`、`promptCapabilities.image: true`、`sessionCapabilities: { resume: {}, list: {} }`，未承载位不虚报；`agentCapabilities._meta` 以 `"io.github.miuiadmin.berry-agent/set_model": true` 公告私有扩展方法（见下「扩展方法」）。
  - `session/new`：`cwd` 必携绝对路径 → berry 会话工作区根（AGENTS.md 发现锚由此而来）；`mcpServers` 非受理形即 -32602 拒收（缺席 / `null` / 空数组之外——v1 有意边界，MCP 客户端配置经 berry 插件面装载，manifest `server` 键声明形见[插件开发指南](./plugin-development.md#manifest)）；未声明能力位的 `systemPrompt`（非 `null`）与 `additionalDirectories`（非空数组或非 `null` 非数组形）同样 -32602 拒收（缺席与 `null` 受理），不静默忽略。
  - `session/prompt`：内容块 text·image·resource_link；晚应答——run 终态到达才回 `stopReason`（`end_turn` / `cancelled` / `max_tokens`）或 `-32603` 错误。**重试中间态不再提前应答**：可重试失败后等待驱动的重试收口信号，重试成功产生的 `session/update` 恒先于 `session/prompt` 应答到达，退避窗内收到 `session/cancel` 回 `{ stopReason: "cancelled" }`；以 `length` 截断收口时回 `{ stopReason: "max_tokens" }` 成功回执（截断不是故障；活体 `length` 不区分输出撞上限与输入截断，一律回 `max_tokens`）。
    - **应答时点按条对账**：一条 prompt 的 `end_turn` 应答在它的内容确已被某个 run 段消费、且该段正常收场之后才给出。同一会话在飞时送达的后续 prompt 入队随 run 续跑，各自的回复 `session/update` 恒先于各自的应答。工具批整体终止的收场（模型回 `toolUse` 却不带工具调用，或一批工具调用全部被终止）会让在队 prompt 留到下一段才处理——它在下一段收场后才应答，不会提前收到 `end_turn`。
    - **崩溃路径不悬挂**（此前挂起的 prompt 要等到连接关闭才收场）：run 起跑即抛（如会话思考档位损坏）回 `-32603`「run 异常终止：…」（未消费件若确已从会话队列撤回则明示「已从会话队列撤回——可安全重发」，否则附条件句提示勿自动重发）；重试编排段崩溃时挂起的 prompt 以 `-32603`「run 失败：…」收口（持有失败是 `length` 时回 `{ stopReason: "max_tokens" }`）；run 链收场而该条未被处理时先尝试从队列与并发帽等位台账撤回——撤回成功回 `-32603`「输入未被处理（…已从会话队列撤回——可安全重发）」，撤回未命中（如待发队列已满被驱逐或嵌入宿主未接撤回腿）回 `-32603`「输入未被处理（…勿自动重发）」；并发帽排队期内被取消立即经等位台账撤回并回 `{ stopReason: "cancelled" }`（零 LLM、零 durable 残留，无需等持帽会话释放）。会话驱动停摆时提交的输入回 `-32603`「输入未被受理」（只落账、不唤醒——正常 ACP 会话不进入该档）。
    - **叫停与失败按条撤回结算**：`session/cancel` 覆盖**在飞、在队、微任务在途、并发帽等位**四态（同连接与跨连接同律）——在飞 prompt 经 `agent_end(aborted)` / `retry_wait_end(aborted)` 收 `{ stopReason: "cancelled" }`，尚未进入模型的排队 / 等位 / 微任务在途 prompt 经按幂等键撤回腿直接移出队列与等位台账并立即回 `{ stopReason: "cancelled" }`（零 durable 残留、绝不在后续提问时幽灵执行），与官方 `StopReason` 完全一致；仅在嵌入宿主未注入撤回腿或该条已不在队时回落 `-32603`「输入未被处理（…勿自动重发）」。run 失败（含重试燃尽与 `length` 截断）同理：已处理的 prompt 收失败应答（`length` 截断收 `max_tokens`），尚未进入模型的排队 / 等位 prompt 同步撤回并回 `-32603`「输入未被处理（前序 run 失败，本条已从会话队列撤回——可安全重发）」（不留幽灵输入，客户端可安全重发）。
  - `session/cancel`：通知位 → berry interrupt 并协同撤回该会话全部尚未进入模型的排队 / 等位 / 微任务在途 prompt，四态终值一律 `{ stopReason: "cancelled" }`（退避窗内叫停与跨连接叫停同律——见上「叫停与失败按条撤回结算」）；带 id 发送时按请求应答：受理 `{}`、缺参 -32602、会话不存在 -32002。
  - `session/load`：先校验参数（在场且非 `null` 的 `cwd` 须为非空绝对路径、`mcpServers` / `systemPrompt` / `additionalDirectories` 的受理律与 `session/new` 相同——任一不合即 -32602，拒收先于重放，被拒时零 `session/update` 外推；`cwd` 缺席或 `null` 受理），通过后将 durable 全量重放为 `session/update` 序——含用户与助手消息、工具调用与结果。带图的用户消息重放为文本块加 `image` 内容块（`user_message_chunk` 的 `content` 为 `{ type: "image", data, mimeType }`——图片经附件库再水化为 base64；附件库缺席或该附件已不可读时，该图以文本块 `[图片附件不可用]` 占位，重放照常继续）。`load` 不改会话工作区根——根以 `session/new` 创建时为单源，传入的 `cwd` 只是客户端提示位。
  - `session/update`：直播含 `agent_message_chunk` / `agent_thought_chunk`（**增量**，客户端按 `messageId` 追加拼接）/ `tool_call` / `tool_call_update`；`session/load` 重放另含 `user_message_chunk`。工具进度（`tool_call_update` 的 `content`）：工具发 `{ content: [...] }` 形进度（如 bash 的流式输出预览）时投影为可读的文本 / 图片内容块（超 4096 字符截断并附 `[超长截断]`），其他形态的进度载荷以 JSON 文本块给出。`tool_call` 在工具调用进入守门段时发 `status: "pending"`，守门放行（策略表免问 / 审批通过 / 参数改写）后才发一条 `status: "in_progress"`——与官方语义一致（`pending` = 等待守门级审批，`in_progress` = 执行中；工具执行内部触发的二次升权审批与只读沙箱下的安全边界拒绝均在放行之后，呈 `pending → in_progress`）。未获放行的调用（工具不在集、参数坏形、守门或审批拒绝）全程停在 `pending`，由 `tool_call_update` 的 `failed` 终态直接收口；审批请求本身独立于工具卡呈现。
  - `session/request_permission`：审批双向。ask 外推为 2..N+2 档选项——建议候选集在场时逐条「始终允许」+ 允许本次 + 拒绝（缺席 = 两档；optionId 携索引后缀 `allow-always-N` 供选定索引映射），应答汇入 berry 跨入口审批竞速漏斗。`toolCall`：工具级审批携四键——`toolCallId`（与前序 `tool_call` 等值的核内 call id，供客户端把审批卡挂到工具卡上）、`title`（摘要）、`kind`（前缀启发档）与 `rawInput`（呈现消毒后的参数）；非工具类审批（如升权）只携 `toolCallId`（回落审批 id）与 `title`。**客户端以 JSON-RPC error 拒答按无应答者处理**（与连接断开同语义：审计落 `unavailable / timeout` 源，闸文案「无人应答，fail-closed 拒执行」，不记成用户取消；多连接并发审批时不抢胜撤销其余连接）。
  - 宿主接入示例：Zed（agent 列表自定义 ACP agent：command `berry`，args `["acp"]`）；hapi 走内置 `hapi berry` 入口（缺省即 `berry acp`，命令 / 参数覆盖键 `HAPI_BERRY_ACP_COMMAND` / `HAPI_BERRY_ACP_ARGS_JSON`）；paseo 在 `config.json`（`$PASEO_HOME/config.json`，通常 `~/.paseo/config.json`）的 `agents.providers.<id>` 下声明一个 `extends: "acp"` 的 provider：

    ```json
    {
      "version": 1,
      "agents": {
        "providers": {
          "berry": {
            "extends": "acp",
            "label": "Berry",
            "command": ["berry", "acp"],
            "options": { "supportsMcpServers": false }
          }
        }
      }
    }
    ```

    `options.supportsMcpServers: false` **须设**：paseo 缺省把自带工具经 `mcpServers` 注入 ACP 会话，而本面对非空 `mcpServers` 回 `-32602`（MCP 配置走 berry 插件面）——不设则建会话失败。
  - **hapi 数据目录说明**：hapi 内置的 berry 会话缺省把 `BERRY_AGENT_DATA_DIR` 指到每个 hapi 会话各自的目录（`<hapi home>/berry-data/<会话 id>`），`~/.berry-agent` 的凭证盒 / 默认模型 / 插件配置不随行。自行导出 `BERRY_AGENT_DATA_DIR`（或在 `HAPI_BERRY_ACP_ARGS_JSON` 里给 `berry acp` 传 `--data-dir`）可让 berry 改用自有数据目录（hapi 见环境已有该变量即不再覆写），但 hapi 仍把 MCP 种子写进它自己的那个目录——自有目录里没有 hapi 的 `core:mcp` 行，hapi 的 MCP 工具面在 berry 里缺席；若只为供给模型凭证，另可走渠道环境变量。
  - **模型配置预检**：拉起 berry 子进程前后都可用 `BERRY_AGENT_DATA_DIR=<同一目录> berry models status --json` 核对「子进程将看到什么配置」——回执结构化给出数据目录与来源、内置模型知识表截止日（`knowledgeAsOf`）、渠道逐条（协议 / 地址 / 模型数 / 凭证绑定态 / 注册态，以及渠道逐模型生效参数与来源 `modelMetas`，含多模型渠道的渠道级声明覆盖知识表已知参数时的冲突标记 `overriddenByChannel`）、生效模型及其可解析性（不可用时附与对话失败时同一套成因指路：目录隔离 / 渠道未定义 / 模型 id 缺席）、官方渠道凭证就绪点名与下一步建议；输出零凭证值、零写盘（凭证库文件缺席时也不创建）。聚合端排查「模型为什么不可用」先跑这条命令，不必先发起一次注定失败的对话；也可在会话隔离目录里预置 `settings.json` + 凭证绑定行后用它验收。配套：`berry models list --json` 列当前配置下可选用模型（凭证就绪过滤与 TUI `/model` 面板同判据）、`berry models test <渠道id>` 直测连通（发一条 maxTokens=1 的最小请求）、`berry models set <model>` 记默认模型（不可解析会被拒并指路）。
- **扩展方法**（`berry acp` 恒受理；**hapi 0.36.5 与 0.36.7 运行时不调用，按官方契约或聚合端扩展契约调用的客户端可调**）：
  - 官方 ACP v1 方法：`session/resume`、`session/list`（initialize 声明 `sessionCapabilities.resume` / `list`——按能力位判定的客户端可据此调用）、`session/set_mode`、`session/set_config_option`（官方面无对应能力位，是否调用由客户端自裁）。
  - berry 私有扩展方法：`_io.github.miuiadmin.berry-agent/set_model`（遵循官方 ACP Extensibility / MCP 反域名下划线命名规约，并在 `initialize` 应答的 `agentCapabilities._meta` 里以 `"io.github.miuiadmin.berry-agent/set_model": true` 公告）。标准模型切换推荐直接用官方 `session/set_config_option`；旧占坑名 `session/set_model` 与旧无反域名前缀 `_berry-agent/set_model` 均已退役（回 `-32601`）。
  - `_io.github.miuiadmin.berry-agent/set_model` `{sessionId, modelId}` → `{}`、`session/set_config_option` `{sessionId, configId: "model", value}` → `{configOptions}`：模型轴——切换前过凭证就绪闸，未就绪的模型被拒（见下「错误面」）；`configId` 只有 `model` 一个。
  - `session/set_mode` `{sessionId, modeId}` → `{}`：沙箱档轴——`default` / `accept_edits` → workspace-write，`read_only` → read-only，`dont_ask` → danger；下一工具调用起生效（在飞 run 亦然，并发切换末条胜出）。`modes` 块不外推、`current_mode_update` 通知不发。
  - `session/resume` `{sessionId, cwd?, mcpServers?}` → `{configOptions, _meta}`：只恢复句柄，不重放历史（与官方 v1 语义一致；回执只含官方根字段 `configOptions` 与 `_meta`，不带根级 `sessionId` 或 `models`）。**与官方的刻意边界**：`cwd` 不作改根——会话工作区根以创建时为单源（官方 `cwd` 必携，本面缺席或 `null` 亦受理；在场时须为非空绝对路径，否则 -32602）；`mcpServers` 非受理形 -32602 拒收——官方要求连接客户端给的 MCP 服务器，本面的 MCP 配置走插件面，与 `session/new` / `session/load` 同一边界（`systemPrompt` / `additionalDirectories` 同拒）。尚未产生任何事件的新会话跨进程不可续接（会话行随首事件落库）。按 hapi 0.36.5 / 0.36.7 取证：hapi 的 berry 适配路以 `session/load` 续接、不读这两个能力位——声明与否对它没有变化。
  - `session/list` `{cwd?, cursor?}` → `{sessions: [{sessionId, cwd, title?, updatedAt}], nextCursor?}`：库面在册会话，`updated_at` 倒序，键集分页、每页至多 100 行——尚有后页携 `nextCursor`（原样回传续页），末页缺席。`cwd` 按会话工作目录过滤（须为绝对路径；缺席或 `null` = 不过滤）：**请求的 cwd 先做与创建会话时相同的归一**（git 仓库内任意子目录与各 worktree 归并到主仓库根；非 git 目录取字面路径），再与会话根比对。由此：
    - 同一仓库各 worktree、各子目录的会话在清单里同根、互相可见；
    - 行的 `cwd` 是归一后的根，可能不等于创建会话时传入的 cwd；
    - submodule 会话经其工作目录可过滤到，以其行 `cwd` 回作过滤位则不可达；非 git 目录按字面精确匹配——子目录会话对父目录过滤不可见，符号链接别名、`/tmp` 与 `/private/tmp` 一类拼写差视为不同目录；先建会话后才 `git init` 的会话，根仍是建会话时的字面路径，以未归一字面路径为根的存量会话同理（带过滤时匹配不到，无过滤时在列）；
    - 无自有根的会话（web UI 会话、导入会话）的 `cwd` 报 berry 进程的工作区锚——即它在本进程续接时实际使用的目录，因此该值随 berry 进程的工作目录而异；带 `cwd` 过滤时不出现；
    - 归档会话在列；子代理子会话、触发器发起的无头会话与普通对话一并列出；尚未产生任何事件且未改名的新会话不在列；翻页期间被更新或新建的会话不会出现在本轮后页。`title` 已净化（空值缺席），`updatedAt` 为 ISO 8601。
  - `session/new` / `session/load` / `session/resume` 的应答只含官方 `schema/v1/schema.json` 规范根字段（`sessionId`〔仅 `new`〕、`configOptions` 与 `_meta`），恒携官方 `configOptions` 与反域名 `_meta` 镜像（`_meta["io.github.miuiadmin.berry-agent/models"]` 为 `{availableModels: [{modelId, name}], currentModelId}`，`_meta["io.github.miuiadmin.berry-agent/configOptions"]` 与根级 `configOptions` 同值）——`availableModels` 与 `configOptions` 的 `options` 只含凭证就绪的模型（无就绪模型时为空数组），`currentModelId` 照实回显。旧根级自定义键 `models` 已彻底撤除（满足官方 `MUST NOT` 根级禁自定义字段；三家官方 SDK 原先即剥离未知根级键，hapi 0.36.5 / 0.36.7 共享适配类亦通过官方 `configOptions` 完整提取模型清单与当前值），ACP v1 扩展律 MUST 与 SHOULD 偏离至此双清零。
- **错误面**（码位取自 ACP v1 官方 Errors 表；客户端的机器判定靠 `error.code` 与 `error.data.code`，不要解析 message）：
  - 会话不存在：`-32002` + `data: { sessionId, code: "SESSION_NOT_FOUND" }`——`session/prompt` / `session/load` / `session/resume` / `session/set_mode` / `_io.github.miuiadmin.berry-agent/set_model` / `session/set_config_option` 同码同形；`session/cancel` 带 id 的请求形同码同形。
  - 会话已关闭（防御档——独立运行的 `berry acp` 进程在会话收口的同一步内摘除登记，正常观察不到该码；嵌入宿主自行收口驱动时可能出现）：`-32002` + `data: { sessionId, code: "SESSION_CLOSED" }`——`session/prompt` 与 `resume` / `set_mode` / `_io.github.miuiadmin.berry-agent/set_model` / `set_config_option` 拒收；`session/load` 读史放行（历史照常重放）。
  - 请求侧坏参：`-32602`——缺参、`modeId` 不在四词内、`cwd` 非绝对路径（`session/new` 必携；`session/load` / `session/resume` 在场时同校验）、`mcpServers` 非受理形（缺席 / `null` / 空数组受理，其余一律拒）、`systemPrompt` 非 `null`、`additionalDirectories` 非空数组或非 `null` 非数组形、`session/list` 的游标不可解码、请求的 `cwd` 无法解析为工作区根。模型轴另有两码带 `data.code`：`LLM_MODEL_SPEC_INVALID`（模型标识语法错）、`LLM_CREDENTIAL_UNCONFIGURED`（凭证未就绪）。
  - agent 侧失败：`-32603`，berry 注册码带 `data.code`；run 失败（消息以「run 失败：」或「run 异常终止：」起头）、未被处理的输入（「输入未被处理」/「输入未被受理」）与面内部错误同码、不带 `data.code`。（run 以 `length` 截断收口不走错误应答，回 `{ stopReason: "max_tokens" }`。）
  - 坏请求对象与 `initialize` 之前的请求 `-32600`——非 JSON 对象的帧、缺非空字符串 `method` 的对象、`id` 为对象 / 数组 / 布尔的请求、或 `params` 在场且非对象的请求（缺席与 `null` 受理）一律按坏请求对象回错（`id` 为字符串、数字或 `null` 时原样回显，否则回 `id: null`；消息以「坏请求对象」起头）；未承载的方法 `-32601`（消息以 `Method not found` 开头）。
  - 所有错误应答之后连接存活；合法通知（无 id、`method` 为非空字符串）不应答；对 `session/request_permission` 的迟到应答静默忽略。
  - 迁移注（`0.1.1-alpha.10` 及更早的 `berry acp`，`data.code` 位不变）：会话不存在与业务错原报 `-32000`、未初始化原报 `-32002`——按码分支的客户端请改读现行码位；未承载方法的 `-32601` 消息原为中文件名，现为 `Method not found: <方法名>`——按消息文本判回退的客户端（如 hapi 通用 ACP 适配路对 `set_mode` / `set_config_option` / `set_model` 的回退判定）此前会被判成硬失败。
  - 迁移注（续接与直播数据面勘正）：① **续接后首问不再失败**——`berry acp` 与 `berry mcp` 未携幂等键的 prompt 现每次铸随机唯一键（原按连接计数 `acp-N` / `mcp-N`，换进程或第二条连接续接会话后的首问必撞旧键：内容不同一律报 `SDK_MESSAGE_CONFLICT`；内容相同——`berry acp` 悬挂、被该会话随后任一 run 的终态伪收口成 `end_turn`，`berry mcp` 立即回 `duplicate: true` 但不跑模型）；② **流式 chunk 现为增量**——`agent_message_chunk` / `agent_thought_chunk` 只含自上一帧以来新增的部分（原每条是整段累计快照，追加型客户端会拼出重复前缀）；③ **`session/load` 重放含工具调用与结果**（原丢整个工具族）；④ 一条连接上多会话并发流式时，各会话的 `messageId` 不再串用。
  - 迁移注（审批与受理边界勘正）：① **未声明能力位的参数由静默忽略变为 `-32602`**——`session/new` / `load` / `resume` 携非 `null` 的 `systemPrompt` 或非空 / 非数组形的 `additionalDirectories` 现按 `-32602` 拒收（原静默成功、参数未生效）；② **输出撞上限由 `-32603` 变为 `{ stopReason: "max_tokens" }`**；③ **`session/resume` 回执撤除根级 `sessionId`**（官方类型无此键，客户端应沿用请求中的 `sessionId`）；④ **`session/request_permission` 的 `toolCall` 改读工具级明细**——工具级审批的 `toolCallId` 现等于前序 `tool_call` 的 `toolCallId` 并携 `kind` 与 `rawInput`（原填审批 id）；⑤ **客户端以 JSON-RPC error 拒答审批由折为用户取消变为无应答者**（`unavailable / timeout` 源）；⑥ **可重试失败期间不再提前回 `-32603`**，等驱动重试收口信号，退避窗内 `session/cancel` 回 `{ stopReason: "cancelled" }`。
  - 迁移注（低级遗漏清偿）：① **`session/load` / `session/resume` 的 `cwd` 在场时须为非空绝对路径**——相对路径或非字符串由放行变为 `-32602`（缺席与 `null` 仍受理，不改会话工作区根）；② **JSON-RPC 坏请求对象由静默忽略或放行变为 `-32600`**——非对象帧、缺非空字符串 `method` 的对象、`id` 为对象 / 数组 / 布尔的请求、`params` 在场且非对象的请求（含此前被静默吞掉的 `null` 行与原样放行非法 `id` / `params` 的请求）；合法通知与合法请求不受影响；③ **工具进度 `{ content: [...] }` 形载荷由转义 JSON 串变为可读内容块**——`tool_call_update.content` 里不再是 `{"content":[{"type":"text",…}]}` 形的 JSON 文本；④ 另补 alpha.10 → 本版余下线面变化：第二个 `berry acp` 进程不再被拒启而是代理入首实例（多连接复用）；`initialize` 的 `agentCapabilities` 增 `sessionCapabilities`；`session/new` / `load` 回执新增官方 `configOptions` 与反域名 `_meta` 镜像（原过渡期新增的根级 `models` 已于下文「彻底收官」撤除；alpha.10 的 `session/new` 仅 `{sessionId}`、`session/load` 仅 `{}`）；带 id 的 `session/cancel` 由无应答变为应答 `{}`；`berry acp` 与 `berry mcp` 退出序落盘失败由退 `0` 改为退 `1`。
  - 迁移注（挂账清零）：① **`tool_call` 的 `in_progress` 后移到守门放行之后**——此前 `pending` 后紧随 `in_progress`；被拒的调用现在全程 `pending` 直至 `failed`。把 `in_progress` 当「审批已过」的客户端现在判得准；按「`in_progress` 紧随 `pending`」做超时判定的客户端需放宽。② **`session/new` / `load` / `resume` 应答与 `agentCapabilities` 新增 `_meta`**（原扁平键 `berry-agent/*` 已于下文「彻底收官」统一迁至反域名 `io.github.miuiadmin.berry-agent/*`）——对 `_meta` 做严格解码的客户端需放行。③ **新增下划线私有切模型方法**（原 `_berry-agent/set_model` 与旧别名 `session/set_model` 已于下文「彻底收官」退役，统一为 `_io.github.miuiadmin.berry-agent/set_model`）。④ **`session/load` 重放带图消息时新增 `image` 内容块**（原只有文本；只处理文本块的客户端照旧忽略即可）。⑤ **`session/prompt` 应答时点与崩溃路径**见上「应答时点按条对账」「崩溃路径不悬挂」：新增 `-32603` 消息族「run 异常终止：…」「输入未被处理（…）」「输入未被受理」，工具批整体终止时在队 prompt 的 `end_turn` 应答后移到下一段收场之后——此前这些路径要么提前应答、要么挂起不应答（原在队未处理件叫停答「输入未被处理」的过渡态已于下文「彻底收官」经队列撤回升级为全量回 `cancelled`）。⑥ serve / SDK 事件流新增 `tool_execution_admitted`（见 §三）；run 在 `agent_start` 之后崩溃时事件流恒有终态——补发 `agent_end(failed)` 与 `retry_wait_end {exhausted}`（原零终态事件，按「`agent_end` 离场」实现的忙态指示会一直转）。
  - 迁移注（彻底收官，2026-12-04）：① **撤除三回执根级 `models` 与旧方法名 `session/set_model` / `_berry-agent/set_model`**——`session/new` / `load` / `resume` 只保留官方根字段 `configOptions` 与 `_meta`；模型切换请走官方 `session/set_config_option`（`configId: "model"`）或反域名扩展方法 `_io.github.miuiadmin.berry-agent/set_model`；② **扩展键前缀统一为反域名 `io.github.miuiadmin.berry-agent/*`**（`_meta["io.github.miuiadmin.berry-agent/models"]`、`_meta["io.github.miuiadmin.berry-agent/configOptions"]`、`agentCapabilities._meta["io.github.miuiadmin.berry-agent/set_model"]`）；③ **`session/cancel` 覆盖四态全量回 `{ stopReason: "cancelled" }` 且零幽灵留队**——排队中、微任务在途与并发帽等位中的 prompt 在叫停（含跨连接叫停）时即刻撤回并回 `cancelled`（零 durable 残留、不等持帽会话释放）；前序 run 失败时在队 / 等位未消费件亦同步撤回并回「已从会话队列撤回——可安全重发」，客户端可安全重发。
- **多连接复用**：首 `berry acp` 持数据目录锁后顺带监听 `<数据目录>/acp.sock`——每 socket 连接独立 face（多连接入同一进程内多 face 承载）；后到 spawn 撞 `HOST_DATA_DIR_BUSY` 时自动纯字节代理 stdio↔socket（零装配零协议解析——聚合端「每会话一 spawn」拓扑免改）；进程退场条件 = **全部连接退场**（非仅 stdio EOF）——单活跃不变式不动，不放宽单活跃律。单连接输出流坏死（写向 EPIPE）与读侧坏死同档：只收场该连接，其余连接续活、不留 `crash.log`；撞锁代理输出流坏死同退 1 不崩。锁持有者非 ACP 形态（TUI/serve 等）时无 socket 可接，后到 `berry acp` 回落既有 fail-loud 拒启（诚实拒入不静默）。
- **写出背压**：对端不收导致 `write` 返回 `false` 时，ACP 面暂停直写、将后续已序列化 JSON-RPC 行排入先入先出队列并在 `drain` 后按序冲刷；每段连续塞写期各自自首次塞写起计时逾 5s（不经 CLI / 环境变量调参，守零旗标律）`drain` 仍缺席即判传输面坏死，仅收场该连接并退 1，其余连接不受涉；收口即清队列、撤 `drain` 监听与超时表。与 `berry serve` 的线协议背压分立：ACP 面不丢协议帧，恒塞即判死。
- **进程退出码**：
  - `0`：全部连接正常退场且退出序落盘皆净（`SIGINT` 首次 / `SIGTERM` 触发同一优雅收口，正常在 1s 让位窗内收场取主序收场码，已有非零连接感染或落盘失败同为 `1`；`--help` / `--version` 短路退 `0`）；
  - `1`：任一连接传输面坏死（读错 / 写错 / 写出背压逾 5s）、代理自身输入 / 输出 / 复用连接坏死、退出序落盘失败、撞 `HOST_DATA_DIR_BUSY` 且复用 socket 探测不通（约 1.5s 重试窗耗尽，如锁持有者非 ACP 形态）、或启动 / 运行期失败与崩溃（仅意外异常留 `crash.log`，单活跃机拒入 / 开库失败 / 启用清单损坏属干净退出不留 `crash.log`）；
  - `2`：用法错（含任何未识别旗标，零旗标律；`--data-dir` 为全入口通用旗标不在此列；`--help` / `--version` 除外）或 `core:sdk` 插件未装载；
  - `130`：优雅退出窗内二次 `SIGINT`（硬退不经退出序，write-behind 尾批不保证落盘）。

---

维护注：本文与代码同步维护（承诺面 = `berry --help` / `docs/usage.md` 单源核对）；面语义真源：run 族 `src/host/run-entry.ts`、serve/SDK 面 `plugins/sdk/`、MCP 面 `plugins/sdk/mcp.ts`、ACP 面 `plugins/sdk/acp.ts` 与 `src/host/acp-entry.ts`。
