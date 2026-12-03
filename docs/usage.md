# 使用指南

本文自包含覆盖 berry-agent 的安装、入口命令族、TUI 操作与环境变量。架构背景见[架构总览](./architecture.md)；把 berry 接入编排器/工作台/编辑器见[聚合工具适配指南](./aggregators.md)。

> 状态：`0.1.1-alpha.10`（开发版）。命令族动词已全部可用——不含糊、不静默。已上 npm——当前版本与 dist-tag 见 registry，安装三路皆即时可用。

## 安装

要求 Node.js ≥ 24。三路任选。

**路一：安装脚本（推荐新用户）**——两段式，先落盘再执行：

```bash
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

> 不要写成 `curl … | sh` 管道直灌：连接中段断裂时 shell 会执行半截脚本。
> 脚本依次做：Node ≥ 24 检查 → `npm install -g berry-agent` → 安装验证（`berry --version` 优先、旧命令名 `berry-agent --version` 回落） → 欢迎横幅；失败时给出排查建议（权限 / 网络）。
>
> 从 alpha.1 升级的用户：bin 已换代为 `berry`——净切、不留双名别名；npm 升级会把旧链 `berry-agent` 自动重链为 `berry`，旧命令名随之失效，脚本请改用 `berry`。

**路二：npm 直接安装**：

```bash
npm install -g berry-agent
```

npm 打出 `added N packages` 即安装成功，`berry --version` 可验证（回显已装
版本）。过程中若出现黄色 `npm warn`（安装脚本审批策略、依赖链深处久已废弃的
包如 `node-domexception`），属生态级提醒而非报错，不影响安装结果。berry-agent
自身零安装脚本，`npm install -g --ignore-scripts berry-agent` 行为完全一致，
且可消掉脚本审批提醒（CI 有回归锁钉住「依赖树零功能安装脚本」这一前提）。

**路三：源码构建**：

```bash
git clone https://github.com/miuiadmin/berry-agent.git
cd berry-agent
npm install
npm run build
node dist/src/host/main.js --help
```

首次启动自动创建数据目录 `~/.berry-agent/`（可用 `BERRY_AGENT_DATA_DIR` 重定位）。

## 卸载

程序与数据分账卸载：

```bash
npm rm -g berry-agent        # 程序（源码形态删除 clone 目录即可）
rm -rf ~/.berry-agent/       # 数据目录——含记忆/会话历史/已安装插件，删除不可恢复
```

数据目录不会随程序卸载删除——内含记忆/会话历史/凭证盒（加密存储 + `secret.key` 加密钥，两者同在才可解密）/已安装插件；如需保留记忆，删除前请先在 TUI 内执行 `/memory-export` 导出。交互式卸载（带确认与指引）可用卸载脚本：

```bash
curl -fsSL -o uninstall.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/uninstall.sh
sh uninstall.sh
```

## 模型配置

默认模型 `anthropic/claude-sonnet-5`。模型渠道三类：**官方渠道**（内置 provider 目录）、**自定义渠道**（中转站/兼容网关——`settings.json` `customProviders` 键持久，与官方模型同权）、**env 生态变量**（仅官方渠道生效——env 键存在时优先于模型绑定）。

推荐用 `/setup` 向导（TUI 内零参，2026-09-28 v2）：分桶选单（官方渠道带 baseUrl 与已配置 ✓ 标记，当前渠道（当前）标记 + 重入预选）→ 录 API key（**明文回显**、空录入沿用当前值）→ 确认全值回执 → 保存即生效（可选连通验证）。自定义渠道七步表单：渠道 id → 协议（Anthropic 兼容 / OpenAI 兼容）→ Base URL → API key → 模型清单（自动拉取勾选，失败转手填逗号分隔——全角逗号容忍）→ 附加请求头（可选——空录入清除原值）→ 确认——保存后**当场注册生效**（无需重启），并可即时切换到该渠道模型（不切也指路 `/model` 面板 / `ctrl+x m` 随时可换）。id / 地址 / 密钥格式不对**当场重问该步**（点名错因，不弃整场）；拉取与连通验证有 ⏳ 忙行即时反馈。既有自定义渠道管理面：重入 `/setup` 选既有渠道 = 编辑（表单各步当前值回填、id 不可改；headers 步空录入 = 清除原值、确认答否 = 不动），选删除则三联动清偿——凭证行 → settings 条目 → 运行时除名（当前模型停在被删渠道时复位目录首条并回执点名）。

```bash
export ANTHROPIC_API_KEY=sk-...   # env 提供凭证（官方渠道——env 优先于模型绑定）
export BERRY_AGENT_MODEL=anthropic/claude-opus-5   # 或覆盖任意已注册 provider/model
```

### 自定义渠道（`settings.json` `customProviders` 键）

| 键         | 形                                               | 说明                                                                                                                                             |
| ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<渠道id>` | 小写字母开头 + 小写字母/数字/连字符              | 渠道 id（占用判据三腿：内置 provider 目录 id ∨ 运行时已注册插件渠道 id ∨ 既有 customProviders id——重名即拒注；格式不对的键读侧丢弃并 warn 点名） |
| `name`     | string（可选）                                   | 界面显示名                                                                                                                                       |
| `protocol` | `'anthropic-messages'` \| `'openai-completions'` | 协议两枚（与网关实现对应）                                                                                                                       |
| `baseUrl`  | string                                           | 网关根址（openai 形含 `/v1`、anthropic 形不含——清单拉取按协议分叉拼接）                                                                          |
| `models`   | string[]                                         | 模型 id 清单（裸 id——全形 `<渠道id>/<model>` 由宿主投影）                                                                                        |
| `headers`  | `{ [键]: 值 }`（可选）                           | 附加请求头（不得含鉴权材料——鉴权走凭证行）                                                                                                       |

示例：

```json
{
  "customProviders": {
    "my-gateway": {
      "protocol": "openai-completions",
      "baseUrl": "https://gw.example.com/v1",
      "models": ["gw-large", "gw-small"]
    }
  }
}
```

API key 不入 `settings.json`——凭证行走凭证盒：`/setup` 向导录入，或 `berry credentials add <渠道id> <key> --model-provider <渠道id>`。手编 `settings.json` 下次启动生效（例外：与插件注册的运行时 provider id 重名的渠道条目重启同样拒注不生效——须换 id；占用判据三腿见上表）；`/setup` 路径当场注册即生效（两层同写，缺一即有「重启丢配置」或「当场不可用」假象——向导路径两层都写）。

## 入口命令族

```
berry [命令] [旗标]
```

| 命令                | 作用                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| （无参）            | TUI 主入口：直进对话                                                                                                                                                                                                                                                                                                                                             |
| `run "<message>"`   | 单次执行：一轮对话 → stdout 输出结果                                                                                                                                                                                                                                                                                                                             |
| `serve`             | 常驻宿主（stdio JSONL；另有 `serve status` / `serve stop` 管理动词）                                                                                                                                                                                                                                                                                             |
| `mcp`               | MCP server 包装形态（bare）；`mcp list/add/remove` = MCP 客户端管理族（编辑 core:mcp 服务器清单，零装配直读写侧）                                                                                                                                                                                                                                                |
| `acp`               | ACP v1 server 包装形态——Zed / paseo / hapi 等编辑器与聚合器经 ACP 连驱的接入位（stdio 行帧 JSON-RPC；明细见下文「ACP 包装」节）                                                                                                                                                                                                                                  |
| `dump-config`       | 打印实际生效配置（诊断）                                                                                                                                                                                                                                                                                                                                         |
| `plugins <sub>`     | 插件生命周期八个动词全可用：`list` / `check` 只读（`check` = 安装体检三色报告：绿 = 兼容通过、红 = 版本断裂/悬空安装/坏清单/坏账本〔退出码轴——任红退 1〕、legacy = api 块未声明不计断裂、黄 = 用废弃遥测〔空集无行〕），`install` / `uninstall` / `mount` / `unmount` / `toggle` / `update` 写侧（npm 源含钉版安装 + `--omit=dev` + min-release-age 供应链护栏） |
| `marketplace <sub>` | 插件市场：`add` / `remove` / `update` / `list` / `discover` / `install` / `uninstall` / `upgrade`（安装寻址形 `name@市场名`；明细见下文「marketplace 市场聚合」节）                                                                                                                                                                                              |
| `sessions <sub>`    | 会话管理：`list` / `resume <id>` / `fork <id>` / `rename <id> <title>` / `search <query>` / `export <id> [--format markdown\|jsonl]` / `import <file>` / `delete <id> [--confirm]` / `reindex`                                                                                                                                                                   |
| `credentials <sub>` | 凭证管理：`add <name> <value>` / `list` / `rm <name>`（`--namespace <ns>` 指定域；oauth 授权流仅在 TUI `/credentials`）                                                                                                                                                                                                                                          |
| `doors <sub>`       | 开门制门态只读：`list`（开/关编辑走 TUI `/doors open\|close`）                                                                                                                                                                                                                                                                                                   |
| `update`            | 升级维护动词（`upgrade` 同义别名）：npm 全局形查 registry dist-tags，有新版即代执行 `npm i -g berry-agent@<latest>` 并提示重启生效（v1 不热换）；pnpm / yarn / bun / 源码形只打对应管理器指引不代执行；远端 `latest` 非 semver 白名单形诚实拒（registry 响应不可信——不达 spawn 插值位）                                                                          |

退出码四档：**0** 成功（含诚实空——空清单/零命中非失败）/ **1** 执行失败 / **2** 环境态误用（用法错、TUI 在非交互环境）/ **130** 中止（run aborted——SIGINT 协作中止，「取消 ≠ 出错」脚本可判别）。

通用旗标：`--help` / `--version` 各入口收（`--help` 短路排在子命令自身校验之后——如 `run` 缺 message 时 `--help` 先吃用法错退 2，`serve --help` 则正常打帮助退 0）；`--debug`（日志提级）主入口族收（无参 TUI / `run` / `serve` / `dump-config`）——子命令族（plugins/marketplace/sessions/credentials/doors/mcp）不设此旗标，传入即用法错退 2；例外：`upgrade` 亦收 `--debug`（三态已启用——2026-09-19 启动版本检查批）。`--port <n>` TUI / run / serve / dump-config 收（dump-config 忽略不起监听）；`--no-plugins` 安全模式不入自动化入口 serve / mcp；`--plugin-file <path>` 快速试用（插件目录或单文件入口 `.js`/`.mjs`/`.ts`——纯内存注入，退出即消失零落盘；TUI / run 收，`dump-config` 互斥拒）。

### 命令名与包名

npm 包名是 `berry-agent`（`npm install -g berry-agent`），装出来的命令是 **`berry`**——`npx berry-agent` 同样可跑（npx 对单 bin 包自动执行）。

源码形态（npm 全局安装之前）可设别名指向构建产物：

```bash
alias berry='node /path/to/berry-agent/dist/src/host/main.js'
```

### TUI（无参启动）

无参启动按当前目录取最新会话——有则续接、无则新建。新建会话的空屏呈引导文案（logo 与「输入消息开始对话——? 查看快捷键」，发出首条消息即收起）。入口旗标：`--port <n>`（开统一 HTTP 面——Web 界面与程序调用族同面）、`--no-plugins`（安全模式）、`--debug`、`--plugin-file <path>`（快速试用——插件免安装试跑，见[插件开发指南](./plugin-development.md#快速试跑--plugin-file零装机)）。

键位册（72 个动作按域分组——`/help` 键位册同源呈现；动作 id 用于下文「用户设置」的键位覆盖）：

| 域       | 键位                                                       | 动作 id                       | 说明                                                                                                 |
| -------- | ---------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| 全局     | `escape` / `ctrl+c`                                        | `global.interrupt`            | 中断当前 run（不可覆盖；`escape` 在浮层/弹窗在场时先归浮层收屏；`ctrl+c` 六步分诊见下文）            |
| 全局     | `ctrl+d`                                                   | `global.quit`                 | 退出（空框时；非空框删后一字）（不可覆盖）                                                           |
| 全局     | `ctrl+z`                                                   | `global.suspend`              | 挂起回 shell（不可覆盖；win32 不生效）                                                               |
| 全局     | （无默认键，可自绑）                                       | `global.model-cycle`          | 切换模型（下一轮对话起生效；原默认键 `ctrl+p` 已让位列表导航，模型切换正门 = `ctrl+x m` / `/model`） |
| 全局     | `shift+tab`                                                | `global.mode-cycle`           | 循环切换权限档（进 danger 档先确认；不可覆盖——主面保留键）                                           |
| 全局     | （无默认键，可自绑）                                       | `global.mode-cycle-back`      | 反向循环切换权限档（进 danger 档先确认）                                                             |
| 全局     | `?` / `shift+/`                                            | `global.help`                 | 打开快捷键帮助（可覆盖；`?` 输入框空且空闲时——底栏教学提示随改键变；`ctrl+x h` 同一动作）            |
| 全局     | `ctrl+x b`                                                 | `global.jobs`                 | 打开后台任务清单页（不可覆盖）                                                                       |
| 全局     | `ctrl+x c`                                                 | `global.copy-response`        | 复制最近一条回复（不可覆盖）                                                                         |
| 全局     | `ctrl+x m`                                                 | `global.model-picker`         | 打开模型选择页（不可覆盖）                                                                           |
| 思考块   | `ctrl+t`                                                   | `thinking.toggle`             | 思考块折叠/展开                                                                                      |
| 工具卡   | `ctrl+o`                                                   | `tools.toggle-expand`         | 工具卡展开/收起                                                                                      |
| 编辑器   | `enter`                                                    | `editor.submit`               | 提交输入（命令补全弹层在场时补全并执行）                                                             |
| 编辑器   | `tab`                                                      | `editor.queue`                | 提交（任务运行中或已有排队时排队候跑，否则即提交；补全弹窗在场时应用补全）                           |
| 编辑器   | （无默认键，可自绑）                                       | `editor.queue-followup`       | 排队提交（当前回复结束后自动开始）                                                                   |
| 编辑器   | `alt+↑` / `shift+left`                                     | `editor.queue-edit-last`      | 弹回排队末条收回编辑（操控件/图片件跳过；非空稿先入输入史再替换——`↑` 可召回原稿）                    |
| 编辑器   | `ctrl+v` / `ctrl+alt+v`                                    | `editor.paste-image`          | 粘贴剪贴板图片入稿占位（不可覆盖——主面保留键；文本粘贴走 bracketed paste 通道，不经此键）            |
| 编辑器   | `shift+enter` / `ctrl+j` / `ctrl+m` / `alt+enter`          | `editor.new-line`             | 换行（裸 `enter` 与提交键共键——提交先判）                                                            |
| 编辑器   | `alt+z` / `f7` / `ctrl+-` / `ctrl+_`（macOS 另含 `cmd+z`） | `editor.undo`                 | 撤销                                                                                                 |
| 编辑器   | `alt+shift+z` / `shift+f7`（macOS 另含 `cmd+shift+z`）     | `editor.redo`                 | 重做                                                                                                 |
| 编辑器   | `left` / `ctrl+b`                                          | `editor.move-left`            | 光标左移                                                                                             |
| 编辑器   | `right` / `ctrl+f`                                         | `editor.move-right`           | 光标右移                                                                                             |
| 编辑器   | `alt+left` / `ctrl+left` / `alt+b`                         | `editor.move-word-left`       | 左移一词                                                                                             |
| 编辑器   | `alt+right` / `ctrl+right` / `alt+f`                       | `editor.move-word-right`      | 右移一词                                                                                             |
| 编辑器   | `home` / `ctrl+a`                                          | `editor.line-start`           | 行首                                                                                                 |
| 编辑器   | `end` / `ctrl+e`                                           | `editor.line-end`             | 行尾                                                                                                 |
| 编辑器   | `ctrl+]`                                                   | `editor.jump-forward`         | 跳至下一指定字符（按键后再输入目标字符）                                                             |
| 编辑器   | `ctrl+alt+]`                                               | `editor.jump-backward`        | 跳至上一指定字符（按键后再输入目标字符）                                                             |
| 编辑器   | `pageup`                                                   | `editor.page-up`              | 编辑器上翻页                                                                                         |
| 编辑器   | `pagedown`                                                 | `editor.page-down`            | 编辑器下翻页                                                                                         |
| 编辑器   | `backspace`                                                | `editor.delete-backward`      | 向前删字符                                                                                           |
| 编辑器   | `delete` / `ctrl+d`                                        | `editor.delete-forward`       | 向后删字符                                                                                           |
| 编辑器   | `ctrl+w` / `alt+backspace`                                 | `editor.delete-word-backward` | 向前删一词（被删段入 kill 环）                                                                       |
| 编辑器   | `alt+d` / `alt+delete`                                     | `editor.delete-word-forward`  | 向后删一词                                                                                           |
| 编辑器   | `ctrl+u`                                                   | `editor.delete-to-line-start` | 删至行首（被删段入 kill 环）                                                                         |
| 编辑器   | `ctrl+k`                                                   | `editor.delete-to-line-end`   | 删至行尾（被删段入 kill 环）                                                                         |
| 编辑器   | `ctrl+y`                                                   | `editor.yank`                 | 粘贴最近 kill 段                                                                                     |
| 编辑器   | `alt+y`                                                    | `editor.yank-pop`             | 环游标步进替换（kill 环）                                                                            |
| 编辑器   | `up` / `ctrl+p`                                            | `editor.history-prev`         | 上一条历史（输入框空、或光标在全文首/尾且稿面恰为上次召回条目时翻阅）                                |
| 编辑器   | `down` / `ctrl+n`                                          | `editor.history-next`         | 下一条历史（同上闸；越过最新回空稿）                                                                 |
| 编辑器   | `ctrl+r`                                                   | `editor.history-search`       | 回搜历史（开搜兼向旧步进）                                                                           |
| 编辑器   | `ctrl+s`                                                   | `editor.history-search-next`  | 回搜历史（向新步进）                                                                                 |
| 编辑器   | `ctrl+g`                                                   | `editor.external-edit`        | 用外部编辑器编辑草稿                                                                                 |
| 回看器   | `e`                                                        | `history.fork-edit`           | 回看页选中用户消息回溯编辑（`e` 进入回溯选择态；投影位——绑定永不命中）                               |
| 模态编辑 | `i` / `a` / `I` / `A` / `o` / `O`                          | `mode.enter-insert`           | 进入插入态（i 光标处 / a 追加 / I 行首 / A 行尾 / o 下开行 / O 上开行；不可覆盖）                    |
| 模态编辑 | `escape`                                                   | `mode.exit-insert`            | 插入态归普通态（不可覆盖）                                                                           |
| 模态编辑 | `h` / `l` / `w` / `b` / `0` / `# 使用指南                  |

本文自包含覆盖 berry-agent 的安装、入口命令族、TUI 操作与环境变量。架构背景见[架构总览](./architecture.md)；把 berry 接入编排器/工作台/编辑器见[聚合工具适配指南](./aggregators.md)。

> 状态：`0.1.1-alpha.10`（开发版）。命令族动词已全部可用——不含糊、不静默。已上 npm——当前版本与 dist-tag 见 registry，安装三路皆即时可用。

## 安装

要求 Node.js ≥ 24。三路任选。

**路一：安装脚本（推荐新用户）**——两段式，先落盘再执行：

```bash
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

> 不要写成 `curl … | sh` 管道直灌：连接中段断裂时 shell 会执行半截脚本。
> 脚本依次做：Node ≥ 24 检查 → `npm install -g berry-agent` → 安装验证（`berry --version` 优先、旧命令名 `berry-agent --version` 回落） → 欢迎横幅；失败时给出排查建议（权限 / 网络）。
>
> 从 alpha.1 升级的用户：bin 已换代为 `berry`——净切、不留双名别名；npm 升级会把旧链 `berry-agent` 自动重链为 `berry`，旧命令名随之失效，脚本请改用 `berry`。

**路二：npm 直接安装**：

```bash
npm install -g berry-agent
```

npm 打出 `added N packages` 即安装成功，`berry --version` 可验证（回显已装
版本）。过程中若出现黄色 `npm warn`（安装脚本审批策略、依赖链深处久已废弃的
包如 `node-domexception`），属生态级提醒而非报错，不影响安装结果。berry-agent
自身零安装脚本，`npm install -g --ignore-scripts berry-agent` 行为完全一致，
且可消掉脚本审批提醒（CI 有回归锁钉住「依赖树零功能安装脚本」这一前提）。

**路三：源码构建**：

```bash
git clone https://github.com/miuiadmin/berry-agent.git
cd berry-agent
npm install
npm run build
node dist/src/host/main.js --help
```

首次启动自动创建数据目录 `~/.berry-agent/`（可用 `BERRY_AGENT_DATA_DIR` 重定位）。

## 卸载

程序与数据分账卸载：

```bash
npm rm -g berry-agent        # 程序（源码形态删除 clone 目录即可）
rm -rf ~/.berry-agent/       # 数据目录——含记忆/会话历史/已安装插件，删除不可恢复
```

数据目录不会随程序卸载删除——内含记忆/会话历史/凭证盒（加密存储 + `secret.key` 加密钥，两者同在才可解密）/已安装插件；如需保留记忆，删除前请先在 TUI 内执行 `/memory-export` 导出。交互式卸载（带确认与指引）可用卸载脚本：

```bash
curl -fsSL -o uninstall.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/uninstall.sh
sh uninstall.sh
```

## 模型配置

默认模型 `anthropic/claude-sonnet-5`。模型渠道三类：**官方渠道**（内置 provider 目录）、**自定义渠道**（中转站/兼容网关——`settings.json` `customProviders` 键持久，与官方模型同权）、**env 生态变量**（仅官方渠道生效——env 键存在时优先于模型绑定）。

推荐用 `/setup` 向导（TUI 内零参，2026-09-28 v2）：分桶选单（官方渠道带 baseUrl 与已配置 ✓ 标记，当前渠道（当前）标记 + 重入预选）→ 录 API key（**明文回显**、空录入沿用当前值）→ 确认全值回执 → 保存即生效（可选连通验证）。自定义渠道七步表单：渠道 id → 协议（Anthropic 兼容 / OpenAI 兼容）→ Base URL → API key → 模型清单（自动拉取勾选，失败转手填逗号分隔——全角逗号容忍）→ 附加请求头（可选——空录入清除原值）→ 确认——保存后**当场注册生效**（无需重启），并可即时切换到该渠道模型（不切也指路 `/model` 面板 / `ctrl+x m` 随时可换）。id / 地址 / 密钥格式不对**当场重问该步**（点名错因，不弃整场）；拉取与连通验证有 ⏳ 忙行即时反馈。既有自定义渠道管理面：重入 `/setup` 选既有渠道 = 编辑（表单各步当前值回填、id 不可改；headers 步空录入 = 清除原值、确认答否 = 不动），选删除则三联动清偿——凭证行 → settings 条目 → 运行时除名（当前模型停在被删渠道时复位目录首条并回执点名）。

```bash
export ANTHROPIC_API_KEY=sk-...   # env 提供凭证（官方渠道——env 优先于模型绑定）
export BERRY_AGENT_MODEL=anthropic/claude-opus-5   # 或覆盖任意已注册 provider/model
```

### 自定义渠道（`settings.json` `customProviders` 键）

| 键         | 形                                               | 说明                                                                                                                                             |
| ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<渠道id>` | 小写字母开头 + 小写字母/数字/连字符              | 渠道 id（占用判据三腿：内置 provider 目录 id ∨ 运行时已注册插件渠道 id ∨ 既有 customProviders id——重名即拒注；格式不对的键读侧丢弃并 warn 点名） |
| `name`     | string（可选）                                   | 界面显示名                                                                                                                                       |
| `protocol` | `'anthropic-messages'` \| `'openai-completions'` | 协议两枚（与网关实现对应）                                                                                                                       |
| `baseUrl`  | string                                           | 网关根址（openai 形含 `/v1`、anthropic 形不含——清单拉取按协议分叉拼接）                                                                          |
| `models`   | string[]                                         | 模型 id 清单（裸 id——全形 `<渠道id>/<model>` 由宿主投影）                                                                                        |
| `headers`  | `{ [键]: 值 }`（可选）                           | 附加请求头（不得含鉴权材料——鉴权走凭证行）                                                                                                       |

示例：

```json
{
  "customProviders": {
    "my-gateway": {
      "protocol": "openai-completions",
      "baseUrl": "https://gw.example.com/v1",
      "models": ["gw-large", "gw-small"]
    }
  }
}
```

API key 不入 `settings.json`——凭证行走凭证盒：`/setup` 向导录入，或 `berry credentials add <渠道id> <key> --model-provider <渠道id>`。手编 `settings.json` 下次启动生效（例外：与插件注册的运行时 provider id 重名的渠道条目重启同样拒注不生效——须换 id；占用判据三腿见上表）；`/setup` 路径当场注册即生效（两层同写，缺一即有「重启丢配置」或「当场不可用」假象——向导路径两层都写）。

## 入口命令族

```
berry [命令] [旗标]
```

| 命令                | 作用                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| （无参）            | TUI 主入口：直进对话                                                                                                                                                                                                                                                                                                                                             |
| `run "<message>"`   | 单次执行：一轮对话 → stdout 输出结果                                                                                                                                                                                                                                                                                                                             |
| `serve`             | 常驻宿主（stdio JSONL；另有 `serve status` / `serve stop` 管理动词）                                                                                                                                                                                                                                                                                             |
| `mcp`               | MCP server 包装形态（bare）；`mcp list/add/remove` = MCP 客户端管理族（编辑 core:mcp 服务器清单，零装配直读写侧）                                                                                                                                                                                                                                                |
| `acp`               | ACP v1 server 包装形态——Zed / paseo / hapi 等编辑器与聚合器经 ACP 连驱的接入位（stdio 行帧 JSON-RPC；明细见下文「ACP 包装」节）                                                                                                                                                                                                                                  |
| `dump-config`       | 打印实际生效配置（诊断）                                                                                                                                                                                                                                                                                                                                         |
| `plugins <sub>`     | 插件生命周期八个动词全可用：`list` / `check` 只读（`check` = 安装体检三色报告：绿 = 兼容通过、红 = 版本断裂/悬空安装/坏清单/坏账本〔退出码轴——任红退 1〕、legacy = api 块未声明不计断裂、黄 = 用废弃遥测〔空集无行〕），`install` / `uninstall` / `mount` / `unmount` / `toggle` / `update` 写侧（npm 源含钉版安装 + `--omit=dev` + min-release-age 供应链护栏） |
| `marketplace <sub>` | 插件市场：`add` / `remove` / `update` / `list` / `discover` / `install` / `uninstall` / `upgrade`（安装寻址形 `name@市场名`；明细见下文「marketplace 市场聚合」节）                                                                                                                                                                                              |
| `sessions <sub>`    | 会话管理：`list` / `resume <id>` / `fork <id>` / `rename <id> <title>` / `search <query>` / `export <id> [--format markdown\|jsonl]` / `import <file>` / `delete <id> [--confirm]` / `reindex`                                                                                                                                                                   |
| `credentials <sub>` | 凭证管理：`add <name> <value>` / `list` / `rm <name>`（`--namespace <ns>` 指定域；oauth 授权流仅在 TUI `/credentials`）                                                                                                                                                                                                                                          |
| `doors <sub>`       | 开门制门态只读：`list`（开/关编辑走 TUI `/doors open\|close`）                                                                                                                                                                                                                                                                                                   |
| `update`            | 升级维护动词（`upgrade` 同义别名）：npm 全局形查 registry dist-tags，有新版即代执行 `npm i -g berry-agent@<latest>` 并提示重启生效（v1 不热换）；pnpm / yarn / bun / 源码形只打对应管理器指引不代执行；远端 `latest` 非 semver 白名单形诚实拒（registry 响应不可信——不达 spawn 插值位）                                                                          |

退出码四档：**0** 成功（含诚实空——空清单/零命中非失败）/ **1** 执行失败 / **2** 环境态误用（用法错、TUI 在非交互环境）/ **130** 中止（run aborted——SIGINT 协作中止，「取消 ≠ 出错」脚本可判别）。

通用旗标：`--help` / `--version` 各入口收（`--help` 短路排在子命令自身校验之后——如 `run` 缺 message 时 `--help` 先吃用法错退 2，`serve --help` 则正常打帮助退 0）；`--debug`（日志提级）主入口族收（无参 TUI / `run` / `serve` / `dump-config`）——子命令族（plugins/marketplace/sessions/credentials/doors/mcp/acp）不设此旗标，传入即用法错退 2；例外：`upgrade` 亦收 `--debug`（三态已启用——2026-09-19 启动版本检查批）。`--port <n>` TUI / run / serve / dump-config 收（dump-config 忽略不起监听）；`--no-plugins` 安全模式不入自动化入口 serve / mcp / acp；`--plugin-file <path>` 快速试用（插件目录或单文件入口 `.js`/`.mjs`/`.ts`——纯内存注入，退出即消失零落盘；TUI / run 收，`dump-config` 互斥拒）。

### 命令名与包名

npm 包名是 `berry-agent`（`npm install -g berry-agent`），装出来的命令是 **`berry`**——`npx berry-agent` 同样可跑（npx 对单 bin 包自动执行）。

源码形态（npm 全局安装之前）可设别名指向构建产物：

```bash
alias berry='node /path/to/berry-agent/dist/src/host/main.js'
```

### TUI（无参启动）

无参启动按当前目录取最新会话——有则续接、无则新建。新建会话的空屏呈引导文案（logo 与「输入消息开始对话——? 查看快捷键」，发出首条消息即收起）。入口旗标：`--port <n>`（开统一 HTTP 面——Web 界面与程序调用族同面）、`--no-plugins`（安全模式）、`--debug`、`--plugin-file <path>`（快速试用——插件免安装试跑，见[插件开发指南](./plugin-development.md#快速试跑--plugin-file零装机)）。

键位册（50 个动作按域分组——`/help` 键位册同源呈现；动作 id 用于下文「用户设置」的键位覆盖）：

/ `g` / `G` | `mode.motion` | 移动（h/l 字符 · w/b 词 · 0/$ 行首尾 · gg/G 首末行；不可覆盖） |
| 模态编辑 | `x` / `dd` / `dw` / `db` / `d0` / `d# 使用指南

本文自包含覆盖 berry-agent 的安装、入口命令族、TUI 操作与环境变量。架构背景见[架构总览](./architecture.md)；把 berry 接入编排器/工作台/编辑器见[聚合工具适配指南](./aggregators.md)。

> 状态：`0.1.1-alpha.10`（开发版）。命令族动词已全部可用——不含糊、不静默。已上 npm——当前版本与 dist-tag 见 registry，安装三路皆即时可用。

## 安装

要求 Node.js ≥ 24。三路任选。

**路一：安装脚本（推荐新用户）**——两段式，先落盘再执行：

```bash
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

> 不要写成 `curl … | sh` 管道直灌：连接中段断裂时 shell 会执行半截脚本。
> 脚本依次做：Node ≥ 24 检查 → `npm install -g berry-agent` → 安装验证（`berry --version` 优先、旧命令名 `berry-agent --version` 回落） → 欢迎横幅；失败时给出排查建议（权限 / 网络）。
>
> 从 alpha.1 升级的用户：bin 已换代为 `berry`——净切、不留双名别名；npm 升级会把旧链 `berry-agent` 自动重链为 `berry`，旧命令名随之失效，脚本请改用 `berry`。

**路二：npm 直接安装**：

```bash
npm install -g berry-agent
```

npm 打出 `added N packages` 即安装成功，`berry --version` 可验证（回显已装
版本）。过程中若出现黄色 `npm warn`（安装脚本审批策略、依赖链深处久已废弃的
包如 `node-domexception`），属生态级提醒而非报错，不影响安装结果。berry-agent
自身零安装脚本，`npm install -g --ignore-scripts berry-agent` 行为完全一致，
且可消掉脚本审批提醒（CI 有回归锁钉住「依赖树零功能安装脚本」这一前提）。

**路三：源码构建**：

```bash
git clone https://github.com/miuiadmin/berry-agent.git
cd berry-agent
npm install
npm run build
node dist/src/host/main.js --help
```

首次启动自动创建数据目录 `~/.berry-agent/`（可用 `BERRY_AGENT_DATA_DIR` 重定位）。

## 卸载

程序与数据分账卸载：

```bash
npm rm -g berry-agent        # 程序（源码形态删除 clone 目录即可）
rm -rf ~/.berry-agent/       # 数据目录——含记忆/会话历史/已安装插件，删除不可恢复
```

数据目录不会随程序卸载删除——内含记忆/会话历史/凭证盒（加密存储 + `secret.key` 加密钥，两者同在才可解密）/已安装插件；如需保留记忆，删除前请先在 TUI 内执行 `/memory-export` 导出。交互式卸载（带确认与指引）可用卸载脚本：

```bash
curl -fsSL -o uninstall.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/uninstall.sh
sh uninstall.sh
```

## 模型配置

默认模型 `anthropic/claude-sonnet-5`。模型渠道三类：**官方渠道**（内置 provider 目录）、**自定义渠道**（中转站/兼容网关——`settings.json` `customProviders` 键持久，与官方模型同权）、**env 生态变量**（仅官方渠道生效——env 键存在时优先于模型绑定）。

推荐用 `/setup` 向导（TUI 内零参，2026-09-28 v2）：分桶选单（官方渠道带 baseUrl 与已配置 ✓ 标记，当前渠道（当前）标记 + 重入预选）→ 录 API key（**明文回显**、空录入沿用当前值）→ 确认全值回执 → 保存即生效（可选连通验证）。自定义渠道七步表单：渠道 id → 协议（Anthropic 兼容 / OpenAI 兼容）→ Base URL → API key → 模型清单（自动拉取勾选，失败转手填逗号分隔——全角逗号容忍）→ 附加请求头（可选——空录入清除原值）→ 确认——保存后**当场注册生效**（无需重启），并可即时切换到该渠道模型（不切也指路 `/model` 面板 / `ctrl+x m` 随时可换）。id / 地址 / 密钥格式不对**当场重问该步**（点名错因，不弃整场）；拉取与连通验证有 ⏳ 忙行即时反馈。既有自定义渠道管理面：重入 `/setup` 选既有渠道 = 编辑（表单各步当前值回填、id 不可改；headers 步空录入 = 清除原值、确认答否 = 不动），选删除则三联动清偿——凭证行 → settings 条目 → 运行时除名（当前模型停在被删渠道时复位目录首条并回执点名）。

```bash
export ANTHROPIC_API_KEY=sk-...   # env 提供凭证（官方渠道——env 优先于模型绑定）
export BERRY_AGENT_MODEL=anthropic/claude-opus-5   # 或覆盖任意已注册 provider/model
```

### 自定义渠道（`settings.json` `customProviders` 键）

| 键         | 形                                               | 说明                                                                                                                                             |
| ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<渠道id>` | 小写字母开头 + 小写字母/数字/连字符              | 渠道 id（占用判据三腿：内置 provider 目录 id ∨ 运行时已注册插件渠道 id ∨ 既有 customProviders id——重名即拒注；格式不对的键读侧丢弃并 warn 点名） |
| `name`     | string（可选）                                   | 界面显示名                                                                                                                                       |
| `protocol` | `'anthropic-messages'` \| `'openai-completions'` | 协议两枚（与网关实现对应）                                                                                                                       |
| `baseUrl`  | string                                           | 网关根址（openai 形含 `/v1`、anthropic 形不含——清单拉取按协议分叉拼接）                                                                          |
| `models`   | string[]                                         | 模型 id 清单（裸 id——全形 `<渠道id>/<model>` 由宿主投影）                                                                                        |
| `headers`  | `{ [键]: 值 }`（可选）                           | 附加请求头（不得含鉴权材料——鉴权走凭证行）                                                                                                       |

示例：

```json
{
  "customProviders": {
    "my-gateway": {
      "protocol": "openai-completions",
      "baseUrl": "https://gw.example.com/v1",
      "models": ["gw-large", "gw-small"]
    }
  }
}
```

API key 不入 `settings.json`——凭证行走凭证盒：`/setup` 向导录入，或 `berry credentials add <渠道id> <key> --model-provider <渠道id>`。手编 `settings.json` 下次启动生效（例外：与插件注册的运行时 provider id 重名的渠道条目重启同样拒注不生效——须换 id；占用判据三腿见上表）；`/setup` 路径当场注册即生效（两层同写，缺一即有「重启丢配置」或「当场不可用」假象——向导路径两层都写）。

## 入口命令族

```
berry [命令] [旗标]
```

| 命令                | 作用                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `["<prompt>"]`      | TUI 主入口：直进对话（可选初始提示词落入当前目录最新会话，在非受保护态下自动提交并记入输入历史；非 TTY 环境退 2 并指引改用 `run`/`serve`）                                                                                                                                                                                                                       |
| `run "<message>"`   | 单次执行：一轮对话 → stdout 输出结果                                                                                                                                                                                                                                                                                                                             |
| `serve`             | 常驻宿主（stdio JSONL；另有 `serve status` / `serve stop` 管理动词）                                                                                                                                                                                                                                                                                             |
| `mcp`               | MCP server 包装形态（bare）；`mcp list/add/remove` = MCP 客户端管理族（编辑 core:mcp 服务器清单，零装配直读写侧）                                                                                                                                                                                                                                                |
| `acp`               | ACP v1 server 包装形态——Zed / paseo / hapi 等编辑器与聚合器经 ACP 连驱的接入位（stdio 行帧 JSON-RPC；明细见下文「ACP 包装」节）                                                                                                                                                                                                                                  |
| `dump-config`       | 打印实际生效配置（诊断）                                                                                                                                                                                                                                                                                                                                         |
| `plugins <sub>`     | 插件生命周期八个动词全可用：`list` / `check` 只读（`check` = 安装体检三色报告：绿 = 兼容通过、红 = 版本断裂/悬空安装/坏清单/坏账本〔退出码轴——任红退 1〕、legacy = api 块未声明不计断裂、黄 = 用废弃遥测〔空集无行〕），`install` / `uninstall` / `mount` / `unmount` / `toggle` / `update` 写侧（npm 源含钉版安装 + `--omit=dev` + min-release-age 供应链护栏） |
| `marketplace <sub>` | 插件市场：`add` / `remove` / `update` / `list` / `discover` / `install` / `uninstall` / `upgrade`（安装寻址形 `name@市场名`；明细见下文「marketplace 市场聚合」节）                                                                                                                                                                                              |
| `sessions <sub>`    | 会话管理：`list` / `resume <id>` / `fork <id>` / `rename <id> <title>` / `search <query>` / `export <id> [--format markdown\|jsonl]` / `import <file>` / `delete <id> [--confirm]` / `reindex`                                                                                                                                                                   |
| `credentials <sub>` | 凭证管理：`add <name> <value>` / `list` / `rm <name>`（`--namespace <ns>` 指定域；oauth 授权流仅在 TUI `/credentials`）                                                                                                                                                                                                                                          |
| `doors <sub>`       | 开门制门态只读：`list`（开/关编辑走 TUI `/doors open\|close`）                                                                                                                                                                                                                                                                                                   |
| `update`            | 升级维护动词（`upgrade` 同义别名）：npm 全局形查 registry dist-tags，有新版即代执行 `npm i -g berry-agent@<latest>` 并提示重启生效（v1 不热换）；pnpm / yarn / bun / 源码形只打对应管理器指引不代执行；远端 `latest` 非 semver 白名单形诚实拒（registry 响应不可信——不达 spawn 插值位）                                                                          |

退出码四档：**0** 成功（含诚实空——空清单/零命中非失败）/ **1** 执行失败 / **2** 环境态误用（用法错、TUI 在非交互环境）/ **130** 中止（run aborted——SIGINT 协作中止，「取消 ≠ 出错」脚本可判别）。

通用旗标：`--help` / `--version` 各入口收（`--help` 短路排在子命令自身校验之后——如 `run` 缺 message 时 `--help` 先吃用法错退 2，`serve --help` 则正常打帮助退 0）；`--debug`（日志提级）主入口族收（无参 TUI / `run` / `serve` / `dump-config`）——子命令族（plugins/marketplace/sessions/credentials/doors/mcp）不设此旗标，传入即用法错退 2；例外：`upgrade` 亦收 `--debug`（三态已启用——2026-09-19 启动版本检查批）。`--port <n>` TUI / run / serve / dump-config 收（dump-config 忽略不起监听）；`--no-plugins` 安全模式不入自动化入口 serve / mcp；`--plugin-file <path>` 快速试用（插件目录或单文件入口 `.js`/`.mjs`/`.ts`——纯内存注入，退出即消失零落盘；TUI / run 收，`dump-config` 互斥拒）。

### 命令名与包名

npm 包名是 `berry-agent`（`npm install -g berry-agent`），装出来的命令是 **`berry`**——`npx berry-agent` 同样可跑（npx 对单 bin 包自动执行）。

源码形态（npm 全局安装之前）可设别名指向构建产物：

```bash
alias berry='node /path/to/berry-agent/dist/src/host/main.js'
```

### TUI（无参启动）

无参启动按当前目录取最新会话——有则续接、无则新建。新建会话的空屏呈引导文案（logo 与「输入消息开始对话——? 查看快捷键」，发出首条消息即收起）。入口旗标：`--port <n>`（开统一 HTTP 面——Web 界面与程序调用族同面）、`--no-plugins`（安全模式）、`--debug`、`--plugin-file <path>`（快速试用——插件免安装试跑，见[插件开发指南](./plugin-development.md#快速试跑--plugin-file零装机)）。

键位册（50 个动作按域分组——`/help` 键位册同源呈现；动作 id 用于下文「用户设置」的键位覆盖）：

                               | `mode.delete`                                                        | 删除（x 字符 · dd 行 · dw/db 词 · d0/d$ 行段；不可覆盖）                                             |

| 模态编辑 | `yy` / `yw` / `yb` / `y0` / `y# 使用指南

本文自包含覆盖 berry-agent 的安装、入口命令族、TUI 操作与环境变量。架构背景见[架构总览](./architecture.md)；把 berry 接入编排器/工作台/编辑器见[聚合工具适配指南](./aggregators.md)。

> 状态：`0.1.1-alpha.10`（开发版）。命令族动词已全部可用——不含糊、不静默。已上 npm——当前版本与 dist-tag 见 registry，安装三路皆即时可用。

## 安装

要求 Node.js ≥ 24。三路任选。

**路一：安装脚本（推荐新用户）**——两段式，先落盘再执行：

```bash
curl -fsSL -o install.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/install.sh
sh install.sh
```

> 不要写成 `curl … | sh` 管道直灌：连接中段断裂时 shell 会执行半截脚本。
> 脚本依次做：Node ≥ 24 检查 → `npm install -g berry-agent` → 安装验证（`berry --version` 优先、旧命令名 `berry-agent --version` 回落） → 欢迎横幅；失败时给出排查建议（权限 / 网络）。
>
> 从 alpha.1 升级的用户：bin 已换代为 `berry`——净切、不留双名别名；npm 升级会把旧链 `berry-agent` 自动重链为 `berry`，旧命令名随之失效，脚本请改用 `berry`。

**路二：npm 直接安装**：

```bash
npm install -g berry-agent
```

npm 打出 `added N packages` 即安装成功，`berry --version` 可验证（回显已装
版本）。过程中若出现黄色 `npm warn`（安装脚本审批策略、依赖链深处久已废弃的
包如 `node-domexception`），属生态级提醒而非报错，不影响安装结果。berry-agent
自身零安装脚本，`npm install -g --ignore-scripts berry-agent` 行为完全一致，
且可消掉脚本审批提醒（CI 有回归锁钉住「依赖树零功能安装脚本」这一前提）。

**路三：源码构建**：

```bash
git clone https://github.com/miuiadmin/berry-agent.git
cd berry-agent
npm install
npm run build
node dist/src/host/main.js --help
```

首次启动自动创建数据目录 `~/.berry-agent/`（可用 `BERRY_AGENT_DATA_DIR` 重定位）。

## 卸载

程序与数据分账卸载：

```bash
npm rm -g berry-agent        # 程序（源码形态删除 clone 目录即可）
rm -rf ~/.berry-agent/       # 数据目录——含记忆/会话历史/已安装插件，删除不可恢复
```

数据目录不会随程序卸载删除——内含记忆/会话历史/凭证盒（加密存储 + `secret.key` 加密钥，两者同在才可解密）/已安装插件；如需保留记忆，删除前请先在 TUI 内执行 `/memory-export` 导出。交互式卸载（带确认与指引）可用卸载脚本：

```bash
curl -fsSL -o uninstall.sh https://raw.githubusercontent.com/miuiadmin/berry-agent/main/scripts/uninstall.sh
sh uninstall.sh
```

## 模型配置

默认模型 `anthropic/claude-sonnet-5`。模型渠道三类：**官方渠道**（内置 provider 目录）、**自定义渠道**（中转站/兼容网关——`settings.json` `customProviders` 键持久，与官方模型同权）、**env 生态变量**（仅官方渠道生效——env 键存在时优先于模型绑定）。

推荐用 `/setup` 向导（TUI 内零参，2026-09-28 v2）：分桶选单（官方渠道带 baseUrl 与已配置 ✓ 标记，当前渠道（当前）标记 + 重入预选）→ 录 API key（**明文回显**、空录入沿用当前值）→ 确认全值回执 → 保存即生效（可选连通验证）。自定义渠道七步表单：渠道 id → 协议（Anthropic 兼容 / OpenAI 兼容）→ Base URL → API key → 模型清单（自动拉取勾选，失败转手填逗号分隔——全角逗号容忍）→ 附加请求头（可选——空录入清除原值）→ 确认——保存后**当场注册生效**（无需重启），并可即时切换到该渠道模型（不切也指路 `/model` 面板 / `ctrl+x m` 随时可换）。id / 地址 / 密钥格式不对**当场重问该步**（点名错因，不弃整场）；拉取与连通验证有 ⏳ 忙行即时反馈。既有自定义渠道管理面：重入 `/setup` 选既有渠道 = 编辑（表单各步当前值回填、id 不可改；headers 步空录入 = 清除原值、确认答否 = 不动），选删除则三联动清偿——凭证行 → settings 条目 → 运行时除名（当前模型停在被删渠道时复位目录首条并回执点名）。

```bash
export ANTHROPIC_API_KEY=sk-...   # env 提供凭证（官方渠道——env 优先于模型绑定）
export BERRY_AGENT_MODEL=anthropic/claude-opus-5   # 或覆盖任意已注册 provider/model
```

### 自定义渠道（`settings.json` `customProviders` 键）

| 键         | 形                                               | 说明                                                                                                                                             |
| ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<渠道id>` | 小写字母开头 + 小写字母/数字/连字符              | 渠道 id（占用判据三腿：内置 provider 目录 id ∨ 运行时已注册插件渠道 id ∨ 既有 customProviders id——重名即拒注；格式不对的键读侧丢弃并 warn 点名） |
| `name`     | string（可选）                                   | 界面显示名                                                                                                                                       |
| `protocol` | `'anthropic-messages'` \| `'openai-completions'` | 协议两枚（与网关实现对应）                                                                                                                       |
| `baseUrl`  | string                                           | 网关根址（openai 形含 `/v1`、anthropic 形不含——清单拉取按协议分叉拼接）                                                                          |
| `models`   | string[]                                         | 模型 id 清单（裸 id——全形 `<渠道id>/<model>` 由宿主投影）                                                                                        |
| `headers`  | `{ [键]: 值 }`（可选）                           | 附加请求头（不得含鉴权材料——鉴权走凭证行）                                                                                                       |

示例：

```json
{
  "customProviders": {
    "my-gateway": {
      "protocol": "openai-completions",
      "baseUrl": "https://gw.example.com/v1",
      "models": ["gw-large", "gw-small"]
    }
  }
}
```

API key 不入 `settings.json`——凭证行走凭证盒：`/setup` 向导录入，或 `berry credentials add <渠道id> <key> --model-provider <渠道id>`。手编 `settings.json` 下次启动生效（例外：与插件注册的运行时 provider id 重名的渠道条目重启同样拒注不生效——须换 id；占用判据三腿见上表）；`/setup` 路径当场注册即生效（两层同写，缺一即有「重启丢配置」或「当场不可用」假象——向导路径两层都写）。

## 入口命令族

```
berry [命令] [旗标]
```

| 命令                | 作用                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| （无参）            | TUI 主入口：直进对话                                                                                                                                                                                                                                                                                                                                             |
| `run "<message>"`   | 单次执行：一轮对话 → stdout 输出结果                                                                                                                                                                                                                                                                                                                             |
| `serve`             | 常驻宿主（stdio JSONL；另有 `serve status` / `serve stop` 管理动词）                                                                                                                                                                                                                                                                                             |
| `mcp`               | MCP server 包装形态（bare）；`mcp list/add/remove` = MCP 客户端管理族（编辑 core:mcp 服务器清单，零装配直读写侧）                                                                                                                                                                                                                                                |
| `acp`               | ACP v1 server 包装形态——Zed / paseo / hapi 等编辑器与聚合器经 ACP 连驱的接入位（stdio 行帧 JSON-RPC；明细见下文「ACP 包装」节）                                                                                                                                                                                                                                  |
| `dump-config`       | 打印实际生效配置（诊断）                                                                                                                                                                                                                                                                                                                                         |
| `plugins <sub>`     | 插件生命周期八个动词全可用：`list` / `check` 只读（`check` = 安装体检三色报告：绿 = 兼容通过、红 = 版本断裂/悬空安装/坏清单/坏账本〔退出码轴——任红退 1〕、legacy = api 块未声明不计断裂、黄 = 用废弃遥测〔空集无行〕），`install` / `uninstall` / `mount` / `unmount` / `toggle` / `update` 写侧（npm 源含钉版安装 + `--omit=dev` + min-release-age 供应链护栏） |
| `marketplace <sub>` | 插件市场：`add` / `remove` / `update` / `list` / `discover` / `install` / `uninstall` / `upgrade`（安装寻址形 `name@市场名`；明细见下文「marketplace 市场聚合」节）                                                                                                                                                                                              |
| `sessions <sub>`    | 会话管理：`list` / `resume <id>` / `fork <id>` / `rename <id> <title>` / `search <query>` / `export <id> [--format markdown\|jsonl]` / `import <file>` / `delete <id> [--confirm]` / `reindex`                                                                                                                                                                   |
| `credentials <sub>` | 凭证管理：`add <name> <value>` / `list` / `rm <name>`（`--namespace <ns>` 指定域；oauth 授权流仅在 TUI `/credentials`）                                                                                                                                                                                                                                          |
| `doors <sub>`       | 开门制门态只读：`list`（开/关编辑走 TUI `/doors open\|close`）                                                                                                                                                                                                                                                                                                   |
| `update`            | 升级维护动词（`upgrade` 同义别名）：npm 全局形查 registry dist-tags，有新版即代执行 `npm i -g berry-agent@<latest>` 并提示重启生效（v1 不热换）；pnpm / yarn / bun / 源码形只打对应管理器指引不代执行；远端 `latest` 非 semver 白名单形诚实拒（registry 响应不可信——不达 spawn 插值位）                                                                          |

退出码四档：**0** 成功（含诚实空——空清单/零命中非失败）/ **1** 执行失败 / **2** 环境态误用（用法错、TUI 在非交互环境）/ **130** 中止（run aborted——SIGINT 协作中止，「取消 ≠ 出错」脚本可判别）。

通用旗标：`--help` / `--version` 各入口收（`--help` 短路排在子命令自身校验之后——如 `run` 缺 message 时 `--help` 先吃用法错退 2，`serve --help` 则正常打帮助退 0）；`--debug`（日志提级）主入口族收（无参 TUI / `run` / `serve` / `dump-config`）——子命令族（plugins/marketplace/sessions/credentials/doors/mcp）不设此旗标，传入即用法错退 2；例外：`upgrade` 亦收 `--debug`（三态已启用——2026-09-19 启动版本检查批）。`--port <n>` TUI / run / serve / dump-config 收（dump-config 忽略不起监听）；`--no-plugins` 安全模式不入自动化入口 serve / mcp；`--plugin-file <path>` 快速试用（插件目录或单文件入口 `.js`/`.mjs`/`.ts`——纯内存注入，退出即消失零落盘；TUI / run 收，`dump-config` 互斥拒）。

### 命令名与包名

npm 包名是 `berry-agent`（`npm install -g berry-agent`），装出来的命令是 **`berry`**——`npx berry-agent` 同样可跑（npx 对单 bin 包自动执行）。

源码形态（npm 全局安装之前）可设别名指向构建产物：

```bash
alias berry='node /path/to/berry-agent/dist/src/host/main.js'
```

### TUI（无参启动）

无参启动按当前目录取最新会话——有则续接、无则新建。新建会话的空屏呈引导文案（logo 与「输入消息开始对话——? 查看快捷键」，发出首条消息即收起）。入口旗标：`--port <n>`（开统一 HTTP 面——Web 界面与程序调用族同面）、`--no-plugins`（安全模式）、`--debug`、`--plugin-file <path>`（快速试用——插件免安装试跑，见[插件开发指南](./plugin-development.md#快速试跑--plugin-file零装机)）。

键位册（50 个动作按域分组——`/help` 键位册同源呈现；动作 id 用于下文「用户设置」的键位覆盖）：

                                     | `mode.yank`                                                          | 复制（yy 行 · yw/yb 词 · y0/y$ 行段；不可覆盖）                                                      |

| 模态编辑 | `p` / `P` | `mode.paste` | 贴寄存器（p 后 / P 前；不可覆盖） |
| 模态编辑 | `u` | `mode.undo` | 撤销（普通态；不可覆盖） |
| 对话 | `alt+,` / `shift+↓` | `chat.decrease-reasoning-effort` | 降低推理力度（会话级；仅无弹窗 / 浮层 / 提问时生效，到边界提示） |
| 对话 | `alt+.` / `shift+↑` | `chat.increase-reasoning-effort` | 提高推理力度（会话级；同上） |
| 列表 | `↑` / `ctrl+p` / `ctrl+k` / `k` | `list.move-up` | 列表上一项（选择面板 / 选择器族 / 补全弹层统一键面；投影位不可覆盖） |
| 列表 | `↓` / `ctrl+n` / `ctrl+j` / `j` | `list.move-down` | 列表下一项（可搜索面裸 `j` / `k` 入过滤词不作导航） |
| 列表 | `←` / `ctrl+h`、`→` / `ctrl+l` | `list.move-left` / `list.move-right` | 列表横向切换（仅对有横向语义的面生效，如会话选择器工具栏） |
| 列表 | `pageup` / `ctrl+b`、`pagedown` / `ctrl+f` | `list.page-up` / `list.page-down` | 列表翻页（钳首末不循环） |
| 列表 | `home` / `end` / `enter` / `escape` | `list.jump-top` / `list.jump-bottom` / `list.accept` / `list.cancel` | 列表跳首末 / 选定 / 取消 |
| 翻页 | `↑` / `k`、`↓` / `j` | `pager.scroll-up` / `pager.scroll-down` | 只读查看页（`/history` `/help` `/status` `/memory` `/calls` `/diff` 等）视口单行滚动 |
| 翻页 | `pageup` / `shift+space` / `ctrl+b`、`pagedown` / `space` / `ctrl+f` | `pager.page-up` / `pager.page-down` | 视口整页翻动 |
| 翻页 | `ctrl+u` / `ctrl+d` | `pager.half-page-up` / `pager.half-page-down` | 视口半页翻动（只读查看页内 `ctrl+d` 不再退出进程） |
| 翻页 | `home` / `end`、`q` / `ctrl+c` | `pager.jump-top` / `pager.jump-bottom` / `pager.close` | 视口跳首尾 / 收屏（只读查看页内 `ctrl+c` 收屏不打断——主屏再按才打断；`/jobs` 例外维持打断） |

**不可覆盖**项包括主面保留键（`ctrl+c` / `ctrl+d` / `ctrl+v` 与 `ctrl+alt+v` / `shift+tab` / `escape`）、挂起（`ctrl+z`）、前缀分支与模态/列表/翻页投影位——中断/退出/挂起是会话生命线；`?` 帮助是闲态教学键（可覆盖——改绑后底栏教学提示随动；`ctrl+x h` 是同一动作的前缀键形）；`ctrl+x b` / `ctrl+x c` / `ctrl+x m` 三分支属前缀键族（同样不可覆盖）；模态编辑域七条目全为投影位（模态键面无用户改键面）；其余动作均可经 `settings.json` 的 `keybindings` 键覆盖（见下文「用户设置」）。`ctrl+x` 是两步前缀键——无浮层/弹窗/提问/回搜/待靶态时按下进入前缀态（不限空稿或空闲，等待期间底栏有提示），2 秒内再按分支键生效（`b` 后台任务清单 / `c` 复制最近一条回复 / `m` 模型选择 / `h` 帮助）；按了不认识的键即取消前缀态、该键照常起原有作用（`escape` 一律取消前缀态不打断，打断归取消后下一击）。`ctrl+c` 按序分诊（六步序见下文「`ctrl+c` 六步分诊序」）。`ctrl+d` 退出——有面板先收屏再转退出；输入框非空时只删光标后一字（`editor.delete-forward`）；输入框已空则直接退出。模型循环 `global.model-cycle` 自本批**无默认键**（`ctrl+p` 让位列表导航；模型切换正门 = `ctrl+x m` 与 `/model`，动作保留可经 `keybindings` 自绑）——切换即时登记、**下一轮对话起生效**（运行中的 run 不中途换模型），footer 模型段随切刷新；会话级旋钮不写盘，重启回 env/默认模型位。推理力度步进 `alt+,` / `shift+↓` 降、`alt+.` / `shift+↑` 升（仅无弹窗 / 浮层 / 提问时生效，沿 `/thinking` 七级序、到边界提示，会话级不写盘）。只读查看页（`/history` `/help` `/status` `/memory` `/calls` `/diff` 等）内 `ctrl+c` 收屏回主屏不打断进行中的 run、`ctrl+d` 半页下（不再退出进程）；`/jobs` 任务控制面例外——`ctrl+c` 仍打断。用户覆盖表新增第五形拒载 `printable-reserved`：无 ctrl/alt/meta 修饰的单字符键（含 `shift+字母`）保留给文本输入。`tab` 排队提交——运行中的 run 期间（或已有排队时）不等待不打断：显式排队，当前 run 终态后作种子新起 run（busy 期输入仍可用——两键分职：`enter` 照常发送、追加进当前回复 / `tab` 排队〔当前回复结束后自动开始〕；空闲且无排队时 `tab` 即普通提交；补全弹窗在场时 `tab` 应用补全，`enter` 在命令补全弹层有选中项时补全并执行——一次回车即执行、与手敲命令同一条路由〔未识别命令 / 任务进行中不可用同样拦截并保留输入〕，参数与文件提及弹层的 `enter` 仍只应用补全）；排队提交动作 `editor.queue-followup` 自此无默认键，可经 `keybindings` 自绑，主屏常驻排队清单：首行「已排队 N：首条预览」，第二条起各占一行「↳ 预览」（最多列出 3 条，更多的折叠计数；回复结束后自动开始，队列清空即收起）。词删/行删三键（`ctrl+w`、`ctrl+u`、`ctrl+k`）的被删段入 kill 环，`ctrl+y` 取回最近一段、`alt+y` 环游标步进替换。`ctrl+z` 挂起回 shell（SIGTSTP 真挂起——终端 `fg` 返回续跑；win32 不生效）；排队中 `alt+↑` 弹回末条收回编辑。`ctrl+v` / `ctrl+alt+v` 直贴剪贴板图片入稿占位（文本粘贴走 bracketed paste 通道零争键；占位词面 `[图片 #N]` 按稿内图序 1 起连续编号、删一条后重编——手敲无号 `[图片]` 恒作普通文本）；回看页 `e` 进入用户消息回溯选择态。模态编辑域默认关——`/vim` 命令会话内开关（开 = 装模态拦截层：普通态命令面 h/l/w/b 移动、dd 删行、yy 复制、p 贴、i 进插入、escape 归普通；关 = 零呈现零拦截；不跨进程持久）。`↑`/`↓`（及 `ctrl+p`/`ctrl+n`）翻阅输入历史——**翻阅闸**：输入框空时直接翻；输入框非空时须光标在全文首/尾且稿面恰为上次召回的条目才翻（否则是普通上下移动——召回后光标归条目末尾，改动过即不可翻）；按工作区分域、跨启动持久（每域最近 100 条，重启不丢）。`ctrl+r` 回搜历史：命中片段反显加粗、粘贴追加到搜索词、采编后即可编辑。粘贴文本自动消毒（剥除终端转义序列与控制字符、保留换行与制表符）；在 `> ` 引用行粘贴多行文本自动逐行续 `> ` 并空两行。行首 `!` 进入 shell 直达态（`!` 吸收为提示符、不入正文；`\!` 整体作字面文本；正文删空或空稿按 `esc` 退出）。`meta`（macOS cmd）族键仅撤销/重做两席入册（`cmd+z` / `cmd+shift+z`——键串文法 `meta+` 修饰），其余 cmd 组合留给终端与系统快捷键。

**`ctrl+c` 六步分诊序**（不可覆盖；按下列序自上而下判、首中即收口——「打断永可达」的兑现形 = 草稿非空时首击清稿、次击必达中断；六步之中「警告视图先收」一步在 TUI 无对位，下列为实际可见的五步）：

1. 模型提问中、输入框里已有**打了一半的回复**（问题卡展开且无其他面板叠放）：首击只清这份草稿，问题仍在场、不打断；再击取消该提问并发送中断。

模型提问到达时，输入框里正在敲的草稿与暂存图片**不会丢**：提问期间输入框临时用来输入回答（清空显示），回答后原样恢复（光标位一并复原；多个提问排队时在全部答完后恢复一次）；提问被取消（中断、取消提问）时已敲的半截回答不丢——以 `> 问句` 引用块加两换行追加到恢复后的草稿尾、光标落在回答尾，草稿以 `/` 或 `!` 起头时前置反斜杠转义成普通文本（`\/vim`、`\!ls`——反斜杠原样送模型，不被当作命令或 shell 直达）；敏感回答（密码类）的半截不回收。
2. **审批面板在场**：取消当前审批请求（审批以「取消」收场、正在进行的 run **不中断**）并关面板；**问询 / 确认面板在场**：取消该提问（按保守值收场）并发送中断。
3. **历史回搜态**（`ctrl+r` 开搜中）：收搜并还原草稿，不打断不退出。
4. **输入框非空**：清稿并入输入史（`↑` 可召回、`alt+z` 可撤销——撤销复原的稿连同暂存图片一起回来，提交与原稿同义）；不另给回执、**不打断正在进行的 run**（回复进行中亦同）。
5. **输入框为空**：回复进行中（含失败重试的退避等待）→ 打断 run；空闲 → 直接退出（无二次确认）。

触发前缀与鼠标（非键位册动作）：

| 键   | 作用                                                                                                                                                                                                                                                                                          |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@`  | 统一提及补全——文件 / 目录（工作区根锚定；`@"带空格 路径"` 引号形；子序列模糊过滤同律）、技能（允许模型调用的；插入 `$名`）、插件（已启用与已跳过的；插入 `@名`）三类来源并流，条目带类别标签与父目录 / 描述；应用后同一词不重开、续打扩展即重开；插入文本尾补一个空格（光标后已有空白则不补） |
| `/`  | 命令补全（注册命令表——子序列模糊过滤〔大小写不敏感、前缀命中置顶〕；五命令子动词与深位枚举随位补全；须顶格——行首带空格不出弹层；有选中项时 `enter` 补全并执行、`tab` 只补全）                                                                                                                 |
| `!`  | shell 直达——行首 `!` 起头的稿不送模型，直接在用户 shell 执行（如 `!git status`；底栏模式槽换词 `shell`）。想让以 `!` 开头的文本作为消息发给模型，在行首先敲一个空格即可逃逸                                                                                                                   |
| 粘贴 | 大段粘贴折叠为单行占位 `[paste #N +L lines]`——超过 1000 个字符**或**超过 20 行即折叠（占位整体编辑、提交时自动展开；阈内粘贴整段入框）                                                                                                                                                        |
| 鼠标 | 内建面板（十九个）滚轮滚动；`/history` 另有左键拖选复制（OSC 52——终端支持时直达剪贴板）；主对话面 v1 不消费鼠标                                                                                                                                                                               |

底栏三行常驻栈（自上而下；窄屏按让位梯缩位、段缺席不虚报）：

- **行1 仪表**：`模式 · 思考 · 模型 · 累计 · 速度 · 上下文` 六段连缀——模式词按沙箱模式换词（只读→**计划** / 工作区写→**Auto** / 无沙箱→**YOLO**〔警示色〕）；思考 = 思考级别短词（思考关/思考低/…，未设置时不显示）；模型呈短名（全形归 `/status`；`/model` 切换即时活写）；累计 = 会话全 run token 累计（零耗不显）；速度 = 生成速度 `N tok/s`（run 中现算，中止/失败终态缩位）；上下文 = 窗口剩余（`上下文 384K / 1M · 剩 62%` 形——剩余口径，与 /usage 余量行同读数；剩余率按 12,000 token 输出保留基线折算〔有效窗 = 上限 − 12,000〕，数值取紧凑格式〔K/M/B/T、单位紧跟数字〕；首轮前缺席）。**尾注**右对齐于行1 右缘（`setStatus` 写入的瞬时信息——run 终态回执 `✓ 用量 N` / `⏹ 已中止`、插件 `setStatus` 同载体；在场即自右起挤占仪表段）。失败态不落尾注——任务行 `✗ 失败 · 原因` 是唯一主呈位。
- **行2 环境**：`目录 · 会话短 id · ⎇ 支名@短哈希 · 沙箱原词 · 教学提示`——目录取 cwd 短名；`⎇` 段在 git 仓库内呈现（直读 `.git/HEAD`——detached HEAD 时支名缺席、段呈短哈希形 `⎇ abc1234`，仅非 git 目录缺席不显占位；不轮询，checkout 后随切换或重画收敛）；沙箱呈原词（只读/工作区写/无沙箱——与行1 模式词对照呈现）；教学提示 `? 快捷键`（弱化显示——输入框空且空闲时在场；回复进行中换呈「输入仍可用：Enter 追加 / Tab 排队后继」）。
- **行3 后台任务清单**（JobPanel）：运行中后台任务每行 `{图标} {名} · {用时}`（上限 5 行，溢出行指路 `/jobs`；`alt+↑`/`alt+↓` 段内光标、`enter` 进 `/jobs` 定位该任务），全闲整区收起零占行。

窄屏自右起逐段让位（宽度不驱整行退场——防行跳动）：行2 教学提示→沙箱→⎇→短 id 依次让位（目录永不丢，独存超宽走省略号截断；数据全空整行退场）；行1 上下文→速度→累计→模型→思考依次让位，模式词恒保（安全信息最后保真）。正文中的失败消息随附**错误块**（`✖` 前缀 + 错误语义色整行——供应商报错/上下文截断兜底等 errorMessage 出现即落块，Web 界面正文列同律）。

TUI 内建命令（随插件安装动态扩展）：`/plugins`（插件管理 TUI 面——`list` 安装态清单三分区 / `mount <id>`·`unmount <id>`·`toggle <id>` 行编辑 / `config <id>` 配置表单〔configSchema 逐字段问答——secret 入凭证盒不落 yaml〕；写动词成功尾自动链重载；市场安装走 `/marketplace` 页或 CLI `berry marketplace <sub>`，ref 形 install/uninstall/update 维持 CLI `berry plugins <sub>`）、`/reload`（热重载——当前会话回复中不可用，其他会话运行中自动排队、其回复结束后执行；回执含新代工具面 diff）、`/danger`（危险工具闸人面——`approve [ttlDays]` 签发 consent / `status` 运维呈单）、`/doors`（开门制人面——`list` 高危面门态清单〔闭门附同源 reason〕/ `open <capability>`、`close <capability>` 进程级门段编辑；授予双源 = 插件行 `opens` 位 + `doors` 段，任一含即门开——CLI 侧另有 `berry doors list` 只读形）、`/approval`（审批分级人面——`status` 当前沙箱模式与审批 policy〔值 + 四层来源〕/ `entries` 工具策略表全列（立即读取当前生效内容） / `explain <tool> [pattern]` 真裁决干跑〔与守门行同源命中标注〕/ `preset <conservative|balanced|open>` 预设写盘〔settings.json 两键 + open 模式七条建议集 append，下次启动生效〕），`/history`（会话回看页）、`/rewind`（边界快照回卷——无参开选择器两步确认〔Enter 预览核对 → Enter 确认 fork 新会话；busy 守卫/打字过滤同族律〕，带参 `list`/`preview <id>`/`restore <id>` 文本形）、`/goal`（目标续跑管理——`create <schedule 串> <objective 全文> [--write] [--budget <n>]` 建续跑 goal〔锚定本会话；schedule 串形见下文〔/tick 定时任务〕节；`--write` = needsWrite 申请非授权——`/goal approve` 批准后生效；`--budget` = 记账刹停上限（本会话计数 + 后台代跑合计）；首跑 = schedule 首次到点〕、`wake <goalId>` 手动起闹〔停滞/预算双复位 + 定时恢复〕、`list` 全部 goal 状态·定时·预算速览、`show <goalId>` 单 goal 详情〔计划态 + 唤醒审计 + needsWrite 双位态〕、`approve <goalId>` 人面批准 needsWrite 申请〔写入工具批准位——批准后 gate kind command 可申请并真跑评测（恒 workspace-write 模式 + 30 秒上限 + 无升权出路）；exec 插件被禁用时申请照拒（如实提示未启用），files/diagnostics 判据不受影响〕；预算达上限自动停靠〔定时行停 + 会话落 paused〕、后台日池回充时自动唤醒续跑）、`/tick`（定时任务面——`add|list|rm|run|enable|disable` 六动词，用法与 schedule 串形见下文〔/tick 定时任务〕节；到点执行双形态：宿主在跑 = 进程内推进、宿主停机 = cron 可选后端子进程触发〔`BERRY_AGENT_CRON=1` 开启——见「无人值守与预算停靠」〕）、`/browser install`（浏览器引擎安装）、`/setup`（模型配置向导——选渠道/自定义网关 → 录 key → 立即生效，可选连通验证；分桶选单/明文回显/全值回执见上文「模型配置」节）、`/model`（模型选择页——仅列已配置渠道的模型（凭证就绪过滤宇宙，清单与 `/status` 计数同源）+ 当前模型恒在列 + provider 分组 + `●` 当前标记 + 打字过滤（↑↓/enter/esc/backspace，输入即滤）+ 头部指路行（仅显示已配置渠道的模型——`/setup` 添加渠道）；选定下一轮对话起生效并回执一行——打字过滤即免记模型全名的直达面；未列模型可经 `BERRY_AGENT_MODEL`/settings 直达〔面板底行指路〕）、`/credentials`（凭证管理——add/list/rm 与 oauth 授权流）、`/memory`（记忆管理页——f 冻结切换 / d 忘掉〔confirm 两段式〕/ r 恢复 / e 导出 / Tab 筛选循环全部→生效中→冻结→已结束；memory 插件安装时注册、界面不支持时降级提示）、`/sessions`（会话切换器——清单光标选定即续接切换〔选定 = open+focus 可写态〕）、`/delete`（删除当前会话——直达删除确认〔与 `/sessions` 的 d 键同一确认视图〕，确认后含审批记录在内的全部会话史不可恢复；删除当前会话后自动切到同工作区最近会话〔没有则新建〕并给一行回执；回复进行中不可用）、`/rename`（会话改名——带参直通、无参开主屏输入框〔空输入=取消不保存〕；过滤不可见字符 + 200 字上限（与 CLI `berry sessions rename` 同源））、`/resume`（会话续接——`/resume <id>` 直达切换 + 回执、无参开 `/sessions` 清单选定续接）、`/usage`（会话用量面板——本会话全 run 累计分表）、`/compact`（手动压缩早期对话为摘要——可选尾参 = 摘要指引；回复进行中不可用，结果一行回执）、`/calls`（会话调用台账页——模型调用明细·最近 50 条）、`/help`（命令与键位帮助——命令册 + 键位册双源页）、`/new`（同 cwd 建新会话即切换——回执一行新会话短 id，旧会话不动、`/sessions` 可切回；新会话首事件保存前暂不在 `/sessions` 清单——footer 短 id 即其可见位）、`/status`（状态汇总页）、`/debug`（调试信息页——日志路径/生效配置）、`/themes`（主题切换页 + 自定义主题——选定写 `theme` 键，见下文「用户设置」）、`/diff`（工作区改动总览页——本会话 edit 类工具改动按文件分组）、`/skills`（技能清单页——`enter` 回填调用形入输入框，不直接执行）、`/marketplace`（插件市场页——`enter` 安装/卸载〔卸载双相：核查清单回执 → 三选裁决（取消/保留数据/清数据）〕· `u` 更新 · `r` 刷新〔恒回源强制重取——鲜缓存亦重取，非 `discover` 的 TTL 惰性腿〕；busy 单槽跨开屏持久——收屏后动作继续、重开可见回执；源管理〔`add`/`remove`〕留 CLI `berry marketplace`，见下文「marketplace 市场聚合」节）、`/thinking`（深度思考级别选择页——off~max 七级选定、当前项 ● 标记；下一轮对话起生效，是否生效随模型能力——模型不支持思考时静默无效）、`/permissions`（权限设置页——权限档 read-only / workspace-write / danger 三种选定、当前项「（当前）」标记，附审批策略行与预设；即刻生效于后续工具调用——运行中的 run 内下一工具调用起按新模式执法；**进 danger（无沙箱）须先过确认**——弹层选定、shift+tab 循环到 danger 同门，确认面板否定项排前、取消留原档；内联形 `/permissions <档> [--approval-policy=<ask|never>]` 直达切换——档即刻生效，审批策略参数写 `settings.json` 下次启动生效，用法错则提示可用清单并保留这行输入；`/sandbox` 是它的隐藏别名：键入同样生效，只是不出现在补全与帮助里）、`/update`（检查更新薄壳——本地 / 远端 dist-tags 对照回执一行：有新版即指引「退出后执行 berry update」（TUI 内不代执行）、已是最新如实说、失败诚实报；启动另有 24h 节流的静默检查——有新版 notify 一行、按版本去重，`BERRY_AGENT_SKIP_UPDATE_CHECK` 置值即归零）、`/guide`（快速上手参考页——快速上手 / 模型配置 / 核心命令 / 文档地图 / 升级与卸载五段静态快照，版本居面板首行）（`/new` `/status` `/model` `/setup` `/debug` `/themes` `/diff` `/skills` `/marketplace` `/thinking` `/permissions` `/update` `/guide` `/feedback` `/jobs` `/delete` 十七词为 TUI 本地命令——恰零参命中、带参即用法错（唯一例外 `/permissions` 收内联形），不进会话命令表，与 `/exit` 同律）、`/export`（会话导出落盘并回执一行路径——不带 `--format` 即 markdown 形：`~/.berry-agent/exports/<会话id>-<时间戳>.md`；`/export [会话id] [--format markdown|jsonl]` 的 `--format jsonl` 为事件级金样 JSONL：`<会话id>-<时间戳>.jsonl`，与 `sessions import` 互为对偶；无参 = 当前会话、`/export <会话id>` 指定会话；空会话照落盘、指定 id 不存在诚实拒）、`/feedback`（反馈页——近 7 天运行错误查看 + 导出本地诊断包到 `~/.berry-agent/diagnostics/feedback-<时间戳>.md`；材料只写本机文件、面板与导出包内均明示不上传）、`/jobs`（后台任务清单页——运行中 + 近期结束的主屏清单外全量记录）、`/memory-export` `/memory-import`（记忆导入导出）、`/exit`（退出 TUI——效果同 Ctrl+D；TUI 本地退出词，不进会话命令表——`/quit` 是它的隐藏别名：键入同样退出，只是不出现在补全与帮助里）等。**斜杠命令两律**：①回复进行中，`/themes` `/vim` `/update` `/delete` `/memory` `/memory-export` `/memory-import` `/export` `/compact` `/credentials` `/reload` `/danger` 不可用——输入框会报错并保留这行输入，等本轮回复结束后再试（`/new` `/status` 等其余命令照常）；②以 `/` 开头但未注册的词（如拼错的 `/claer`，带不带参数都一样）不再发给模型，而是提示「未识别命令」并保留输入，输入 `/` 可查看命令列表；命令须顶格书写：行首带空格的稿（如 ` /vim`，无论是否已注册）与形如路径的 `/usr/bin/env FOO=1 cmd` 都按普通消息发送，尾随空格不影响识别。尾参动态补全四处：`/plugins` 的 `mount` / `unmount` / `toggle` / `config` 子动词收插件 id、`/rewind <id>` 收回退点 id、`/export <会话id>` 与 `/resume <会话id>` 收会话 id（两位同源合流）——四尾参位按实时清单补全（每查询现取：插件集随安装面、回退点随会话、会话清单随库行——与 `/sessions` 清单同源，零事件新会话无行不补）。Web 界面输入框同词对等：`/thinking` / `/sandbox` 恰零参命中即开设置浮层（行集与当前项取自服务端、点击选定即切换并呈现回执），带参形同用法错——折 Web 界面既有错误通知条、不提交；该设置经会话族三端点承载：`GET /api/sessions/:id/tiers`（取级别/模式词表与当前项）、`PUT /api/sessions/:id/thinking-level` / `PUT /api/sessions/:id/sandbox-mode`（切换，回执文案与 TUI 同源）。

### TUI 面板

面板 = 主对话面上的全屏只读覆盖层，同一时刻只开一个（占用中新开请求降级提示——先退当前面板再开）。通用退出键 `q` / `Esc`；`Ctrl+C` 在选择器族面板（会话切换 / 模型 / 主题 / 沙箱 / 思考级别 / 市场 / 回退点 / 技能 / 配置向导）内返回原会话、不打断正在进行的 run，在查看类面板内打断；`Ctrl+D` 退出进程（先收面板再转退出）。十九个内建面板：

- `/history` —— 会话回看：全量历史正文只读快照（与主屏同一渲染管线），`↑`/`↓`/`PgUp`/`PgDn`/`Home`/`End` 键盘滚动 + 鼠标滚轮、左键拖选复制；
- `/memory` —— 记忆管理：生效中/冻结/已结束三分区，`f` 冻结切换 / `d` 忘掉〔confirm 两段式〕/ `r` 恢复 / `e` 导出 / `Tab` 筛选循环（全部→生效中→冻结→已结束）；
- `/sessions` —— 会话切换：五段版式——标题行、工具栏行（`Tab`/`Shift+Tab` 在 过滤 / 状态 / 排序 / 来源 四控件间聚焦、`←`/`→` 改值即整表重载：过滤 = 当前目录〔默认〕/ 仓库〔同 git 仓库多 worktree 时出现，非 git 或单工作树仓自动跳过〕/ 全部，状态 = 活跃 / 已归档，排序 = 最近活动 / 创建时间，来源 = 人面〔默认，仅对话 / 分叉 / 导入〕/ 全部来源〔放行委派子代理与触发器无头会话，行尾带「子代理」标〕）、独立搜索行（**直接打字即搜索**——标题 / 工作区短名 / 短 id 三字段，支持空格多词、中文输入法与粘贴，`Esc` 先清搜索词再退出）、会话清单（`↑`/`↓` 移动、`PgUp`/`PgDn`/`Home`/`End` 翻选、`Enter` 选定切换）、页脚分隔线（右缘位置读数）+ 两行键位（窄窗自动按优先级丢段）。动作键一律 ctrl 系：`Ctrl+E` 尾段预览、`Ctrl+T` 开史、`Ctrl+A` 归档 / 恢复、`Ctrl+X` 删除光标行会话〔confirm 两段式——确认页明示「含审批记录在内的全部会话史将被删除，且不可恢复。」，`Enter` 确认 / `Esc`/`q` 取消；运行中会话拒删并提示等待或先打断〕；空查询 `Esc` 与 `Ctrl+C` 退出（列表态裸 `q` 归搜索输入）。切换会话时每个会话各自保留未发送的草稿（文本、光标位与已贴的图片），切回原样恢复；由父会话委派、仍在运行的子代理会话为只读——直接输入、未注册词、`!` 直达与写会话命令（如 `/compact`）会提示「此子代理由父会话控制，直接输入已禁用」，查看 / 切出 / 退出类命令（`/sessions`、`/history`、`/status`、`/help`、`/exit` 等）与 `Ctrl+C` 打断不拦，子代理任务结束后可作普通会话续写。
- `/usage` —— 会话用量：本会话全 run 累计分表（轮次 + token 输入/输出/缓存读/缓存写四分 + 合计 + 费用——无费用上报时如实呈现）+ 上下文余量行（20 段 `[█░]` 条形按剩余率取向 + `剩 N%` + 已用与上限读数；上限未上报时如实只报已用）；
- `/calls` —— 会话调用台账：模型调用明细·最近 50 条（最新在前——时刻/模型/状态/重试/tokens/耗时，失败行附短因；全量超 50 条时头行注记总数；静态快照——重开重取）；
- `/status` —— 状态汇总：版本 / 模型位（当前 provider/model + 可用档计数（凭证就绪过滤——`/model` 面板同数据源））/ 模型凭证行（态 + **完整值**——全明文翻裁：页面上所见即当前生效值）/ 会话（短 id / cwd 短名 / `支名@短哈希`〔detached HEAD 时支名缺席、行呈 `@短哈希` 形；仅不在 git 仓库时该行不显示〕 / 轮次〔会话对话轮数——用量数据驱动缺席时该行不显示（不虚报 0）〕 / 今日〔当日前台与后台合计已耗 tokens，为零时该行不显示〕）/ 数据目录 / 当前主题 / env 旋钮生效值（MODEL / DATA_DIR / LOG_LEVEL 三键白名单维持——其余 env 恒不入面）；
- `/debug` —— 调试信息：daemon.log 路径与尾行快照（上限 50 行、token 明文行掩码；非 daemon 形缺席行如实呈现）/ log level 生效值 / settings 解析态（键位覆盖拒载与主题坏值警告的汇总面）/ sqlite 路径 / 已装载插件 id 清单（口径 = activated 装载集）——凭证值恒不入面；
- `/themes` —— 主题切换：内置 `auto` / `dark` / `light` 三种 + `themes/` 自定义主题（坏文件条目 ⚠ 标注）的选择器（▸ 光标 + `Enter` 选定 + 当前项 ● 标记）；选定即时切换并写 `settings.json` 的 `theme` 键（见下文「用户设置」）；
- `/thinking` —— 深度思考级别：off~max 七级选定（▸ 光标 + `Enter` 选定 + 当前项 ● 标记）；选定后下一轮对话起生效，是否生效随模型能力——模型不支持思考时静默无效；
- `/permissions` —— 权限设置：read-only / workspace-write / danger 三种选定（› 光标 + `Enter` 选定 + 当前项「（当前）」标记 + 审批策略行与预设）；选定即刻生效于后续工具调用（运行中的 run 内下一工具调用起按新模式执法），切会话各模式独立；进 danger 先过确认（「启用无沙箱模式？」——否定项排前，取消留原档），`shift+tab` 循环到 danger 同门；`/sandbox` 为隐藏别名；
- `/diff` —— 工作区改动总览：本会话 edit 类工具的文件改动按文件分组（组头文件名 + 增删行计数、组体词级 diff；`Enter` 展开 / 收起）——数据源为会话事件投影、零 git 子进程（答「本会话改了什么」，工作树现状归 git 自查）；
- `/skills` —— 技能列表：发现层胜者单行（标注来源层）；`Enter` 回填技能调用形入输入框并收起面板——不直接执行，技能执行走模型侧消费路；
- `/help` —— 命令与键位帮助：命令册（会话命令 + TUI 本地命令族〔退出词与本地拦截命令〕合流）与键位册（当前生效键位按域分组——含用户覆盖生效形）双源；
- `/guide` —— 快速上手参考：快速上手 / 模型配置 / 核心命令 / 文档地图（docs 六册路径）/ 升级与卸载五段静态快照（版本居面板首行；新机起手一屏——文案单源直出）。
- `/rewind` —— 回退点选择器（2026-09-30 会话管理命令批批3）：manifest 成品行清单（打字过滤 + `↑`/`↓`/`PgUp`/`PgDn`/`Home`/`End` 光标 + 滚轮）+ 两步确认（`Enter` 预览三行对照〔恢复 N/删除 M/不动 U——零改动核对 + 手动改动不回退警告行〕→ `Enter` 确认 fork 新会话并切前台；`Esc` 回列表不退屏；预览失败诚实拒 Enter 零动作）。
- `/model` —— 模型选择：provider 分组条目全列+ `●` 当前标记 + 打字过滤（输入即滤、`Backspace` 删尾、过滤词呈现底行；`q` 无过滤词时为退出捷键）；`↑`/`↓`/`Home`/`End` 移动、`Enter` 选定（下一轮对话起生效并回执一行）、`Esc` 退出；
- `/marketplace` —— 插件市场：市场条目清单（`已装` 徽标分未装/已装）+ `↑`/`↓` 移动、`Enter` 安装/卸载（未装 = 安装；已装 = 双相卸载：核查清单回执 → 三选裁决〔取消/保留数据/清数据〕）、`u` 更新（未装条目指路 enter 安装）、`r` 强制刷新（恒回源重取）；busy 单槽跨开屏持久——长动作进行期间动作键锁定，收屏后动作继续、重开可见结算回执。
- `/feedback` —— 反馈页：近 7 天运行错误查看（错误消息正文与失败收尾两类来源、同一轮不重复计——打开时扫描一次静态呈现）+ `e` 导出本地诊断包（落 `~/.berry-agent/diagnostics/`，含 daemon.log 尾段——token 明文行掩码；材料只写本机文件、面板与导出包内均明示不上传）。
- `/jobs` —— 后台任务清单：运行中（按启动先后）+ 近期结束（最近收场在前）的全量记录，每行 `{名} · {状态} · {时长} · {归属}`（状态词直白呈现、已结束行暗淡、失败行着色）；主屏底栏 JobPanel 只呈运行中快照（上限 5 行）——已结束任务的全量走本页，`Enter` 从 JobPanel 光标进屏并定位该任务。

面板命令随对应插件安装而注册（未安装不注册、不虚报——`/memory` 插件未安装或界面不支持时降级提示）；面板内容为打开时刻的静态快照（打开后新事件不进面板，返回主屏全帧补显）。

### 用户设置（settings.json）

数据目录下 `~/.berry-agent/settings.json`（文件缺席 = 全默认；手编改动下次启动生效）。TUI 相关键五枚：

```json
{
  "theme": "dark",
  "keybindings": {
    "thinking.toggle": "ctrl+alt+t"
  },
  "animations": true,
  "activityIndicator": "bullet",
  "notifyTriggers": ["turn-completed", "approval-waiting"]
}
```

- `theme`——TUI 主题设置：内置 `dark` / `light` / `auto` 三值（默认 `auto`）或自定义主题名（形见下）；`auto` = 启动时发 OSC 10 前景色与 OSC 11 背景色查询按终端明暗裁定色板，并订阅明暗变化通知（支持的终端切换明暗即时跟随换板；无返回维持暗色）；显式 `dark`/`light` 不探测；`/themes` 选定同写本键；内置 accent 色随终端色域降级：真彩 `#63A8F8`（亮板 `#1C64C8`）、256 色取对比达标且最接近的索引色、16 色终端退终端默认前景（焦点/选中行加粗保持可辨）；

- `keybindings`——键位用户覆盖（动作 id → 单个键串，**整体替换**该动作的默认键集——非追加；同动作多条以末条为准）：动作 id 见上文键位册表；键串文法 = 修饰键固定序 `ctrl+alt+meta+shift+`（可选项，序错即畸形；`meta` = macOS cmd 键）+ 单字符或具名键（`enter` `escape` `tab` `backspace` `delete` `insert` `up` `down` `left` `right` `home` `end` `pageup` `pagedown` `space` `f1` 到 `f12`，全小写）。坏条目逐条拒载并点名警告（TUI 启动落屏「键位覆盖未生效：<原因>」）——不炸启动、好条目照常生效、拒载动作回退默认键位。拒载四形：未知动作 / 不可覆盖动作（十四条——全局域七 + 模态编辑域七）/ 畸形键串 / 键冲突（覆盖后同键动作集与默认册不一致）；
- `animations`——TUI 动效总门（boolean，默认 `true`；`false` = 忙态活动指示退 dim `•` 静态符、tick 定时器不摆，加载位转轮退静态 `◌`）；env `BERRY_AGENT_TUI_ANIMATIONS`=`0|1` 逐次覆盖（env 胜持久键，坏值警告后走持久键）；
- `activityIndicator`——任务状态行活动指示样式：`bullet`（默认——真彩终端微光 `•`、其余终端 600ms `•`/`◦` 交替）/ `braille`（可选的十帧转轮）；braille 转轮默认只出现在加载位（历史加载、会话预览加载）；值域外忽略该键并警告；
- `notifyTriggers`——桌面通知触发档白名单（字符串数组）：四档 `turn-completed`（轮完成）/ `turn-aborted`（轮中止）/ `turn-failed`（轮失败——含重试耗尽）/ `approval-waiting`（等待审批）；键缺席 = 四档全发（默认）、`[]` = 显式全静默、坏元素丢该元素并警告；与载波门 env `BERRY_AGENT_TUI_NOTIFY`（`auto|osc9|bel|off`，默认 `auto`——OSC 9 优先、tmux 环境自动走 DCS 包裹、无载波退响铃）两维分立：载波关（`off` 或探测无载波）时不经白名单直接全静默。

该文件同时承载 `/approval preset` 写入的 `sandboxMode` / `approvalPolicy` 两键（审批持久默认值）；机器写盘只动自己的键，手编的其他键原样保留。

**自定义主题**：`theme` 键值域另收自定义主题名——`~/.berry-agent/themes/<名>.json`（文件名即主题名：字母数字开头，可含 `.` `_` `-`，上限 64 字符；`dark` / `light` / `auto` 为保留词，同名文件被内置主题遮蔽）。文件 = 主题语义键 26 枚的部分覆盖，缺键回退内置基板同位键（基板按终端明暗探测选定——与主题文件选择正交）。键清单：`accent` / `text` / `secondary` / `thinkingText` / `success` / `error` / `diffAdded` / `diffRemoved` / `quoteText`（引用块文字）/ `diffAddedBg` / `diffRemovedBg`（diff 行底色带）/ `link` / `tableRule` / `codeInline` + 高亮五键 `codeKeyword` / `codeString` / `codeComment` / `codeNumber` / `codeFunction` + Markdown 正文三键 `headingText`（标题前景）/ `listMarker`（无序列表标记）/ `listMarkerOrdered`（有序列表标记——内置为终端 16 色板的亮蓝位）+ 背景与弱线四键 `userMessageBg`（用户消息底色带）/ `toolCardBg`（工具卡卡面底色带）/ `weakRule`（弱分隔线——回合记账线等）/ `selectionBg`（选中行整行底色——按终端探测背景的明暗取亮、暗两种填充色）。四键内置板均不预置静态值（运行时按终端探测背景动态产出），自定义板可静态覆盖；缺键时前三键即无该效果、`selectionBg` 仍按终端探测背景动态产出（16 色终端退反显加粗）。色值三形（示例最小形）：

```json
{
  "accent": "#0e7490",
  "success": 2,
  "codeKeyword": { "rgb": "#cf222e", "ansi16": 1 }
}
```

hex 串（`#rrggbb` / `#rgb`）、数值（0-15 = 终端 16 色板位、16-255 = 256 色索引）、`{ "rgb", "ansi16" }` 对象（精确对位——`rgb` 主值随终端色域降采，16 色用 `ansi16` 覆写位；`ansi16` 可省略，省略即 16 色终端上该键退终端默认前景——内置 `accent` 即此形）。坏文件（缺席 / 非法 JSON / 顶层非对象 / 任一色值格式不对）= 警告一行点名并回退既有主题（不炸启动）；未知键点名忽略、文件照常载入。

### run 单次执行

```bash
berry run "解释这段代码的作用"
berry run - < input.txt                       # `-` 位参 = 从 stdin 读全文作消息体（上限 10 MiB；TTY/空串/超限退 2）
cat report.md | berry run -                   # 管道形同语义（字面 "-" 用 berry run -- -）
berry run --answers "bash=reject,write*=approve" "自动改文件"   # 无人值守审批预填（与 --ephemeral 互斥）
berry run --continue "继续刚才的话题"          # 取当前目录最新会话续接
berry run --session <id> "继续指定会话"         # 按 id 续接
berry run "从这里分叉另起一路" --fork           # 边界快照分叉续跑（省 id 取当前目录最新会话）
berry run --ephemeral "一次性问题，零落盘"       # 零落盘单发
berry run --read-only "只读分析这个仓库"         # 只读沙箱单发
berry run --preset open "重构这个模块"           # 权限预设逐次生效（open 预设）
```

run 旗标族：

| 旗标                                            | 作用                                                                                                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--output-format <text\|json\|stream>`          | 输出三种（默认 text）                                                                                                                                                                                                     |
| `--output-last-message <file>`                  | 末条 assistant 文本原子写文件                                                                                                                                                                                             |
| `--ephemeral`                                   | 零落盘单发（与续接族/`--tick`/`--background`/`--answers` 互斥）                                                                                                                                                           |
| `--answers <spec>`                              | 无人值守审批预填：`tool=answer` 逗号表（tool 全等或 `前缀*` 通配形——`write*` 匹配 write/write_file 族；answer 三值 `approve\|always\|reject`；保序后条胜出；与 `--ephemeral` 互斥）                                       |
| `--max-turns <n>`                               | turn 数上限（到上限结束如实标 truncated）                                                                                                                                                                                 |
| `--session <id>` / `--continue` / `--fork [id]` | 续接族三选一（互斥）；`--fork` 带显式 id 时旗标可在消息前，省 id 时须置于消息之后（旗标在前会把消息文本吞作 fork id——用法错退 2）                                                                                         |
| `--read-only`                                   | read-only 沙箱单发                                                                                                                                                                                                        |
| `--preset <conservative\|balanced\|open>`       | 权限预设逐次生效不写盘（两旋钮：sandbox 模式 + 审批 policy；与 `--read-only` 互斥；持久切换走 TUI `/approval preset`）                                                                                                    |
| `--tick <名>`                                   | 到点触发载体：按名读定时任务行自跑其提示词（与 message 位置参数互斥）                                                                                                                                                     |
| `--background`                                  | 后台道预算记账入口                                                                                                                                                                                                        |
| `--no-delta`                                    | 关闭流式增量输出（serve：不再输出 `message_update` 增量帧；run 同旗标：stream 输出不再输出 `message_update`——它本是累计快照） |
| `--output-schema <file>`                        | 结构化输出：JSON Schema 文件（根须为带 `type` 字段的对象且 `type` 值属七基本类型之一 object/array/string/number/integer/boolean/null——Union/Intersect 根形 v1 不收）注入约束，结束校验末条回复须整体单一 JSON 且合 schema |

`--output-schema` 两种失败语义：文件本身格式不对（不可读/非法 JSON/根非带 `type` 字段对象/根 `type` 值域外——如拼写手误）= 用法错退 2（执行前拦——不跑模型）；结束校验失败（末条回复非单一 JSON 或不合 schema）= 退 1 并在 stderr 载 `STRUCTURED_OUTPUT_PARSE_FAILED` / `STRUCTURED_OUTPUT_SCHEMA_MISMATCH` 码（`--output-format json` 形终值对象另载 `errorCode`/`errorMessage` 位；truncated/失败/中止结束不叠加校验；结束末条回复无任何文本块〔如仅思考块结束〕= 校验靶不存在，同不叠加、如实退 0）。

裸 `--` 之后的 argv 全字面（正当以 `--` 起头的消息内容保真送达）；未识别 `--` 词一律用法错退 2——防旗标语义静默并进消息正文送模型。

### sessions 会话管理

```bash
berry sessions list              # 清单：id/标题/时间/血缘（updated 倒序，上限 100）
berry sessions resume <id>       # 按 id 续接后进 TUI（与无参 TUI 的按目录取最新互补）
berry sessions fork <id>         # 边界快照分叉（种子事件随种子走；新建频率上限与 import 同闸——单进程每分钟 100 个，超限 SESSION_SPAWN_RATE_LIMIT）
berry sessions rename <id> <标题> # 会话改名（多词标题原样拼合；过滤不可见字符 + 200 字上限）
berry sessions search "关键词"    # 跨会话全文检索（bm25 序，输出 id/标题/#seq/切窗摘录）
berry sessions export <id>       # 会话导出 markdown 落盘（exports/<会话id>-<时间戳>.md——与 TUI /export 同源拼装；Web 面「导出」键同源直出下载；不带 --format 即此形态，--format markdown 等价）
berry sessions export <id> --format jsonl  # 会话导出事件级金样 JSONL（exports/<会话id>-<时间戳>.jsonl——逐事件一行原样全量流，与 sessions import 互为对偶）
berry sessions import <file>     # 金样导入重建新会话（export --format jsonl 产物的对偶半边；新会话血缘记 import）
berry sessions delete <id>       # 会话删除两段式：无 --confirm 只读报告（可先 export --format jsonl 无损留底）指路加旗标；--confirm 直删（含审批记录在内的全部会话史，不可恢复——sessions/events/全文索引三表齐清）
berry sessions reindex           # 全文索引全量重建（派生物不修不补——重建即修复）
```

读腿（list/search/reindex）零启动直开库——不开运行时、不占单活跃机标记；`fork` 与 `run --fork` 同机（钩子保真）；`rename` 写腿与 TUI `/rename` 同源过滤不可见字符；`resume` 在非交互环境退 2 并指引改 `run --session`。`delete` 同为零启动直删（TUI 内 `/sessions` 清单页 `d` 键走进程内六步编排——删除确认页 `Enter` 确认 / `Esc`/`q` 取消；删除聚焦会话自动续接同目录最新会话）；CLI 直删的竞窗警示：若目标会话正被其他 berry 进程（TUI/守护）持有，先关闭该进程再删——直删会使该进程后续写笔落库成孤儿行。worktree 目录与分支、goal 行、issue 停靠登记、checkpoint 清单、输入历史、记忆数据不在删除射界。

导出/导入互为对偶：`export --format jsonl` 产物即 `import` 的合法输入。产物形制——首行自描述头 `{format, version, exportedAt}`（裸对象），其后每行一条事件原样（含被压缩摘要遮蔽的早期历史——信封随流走不折叠）；`import` 重建前过五道校验：格式身份、事件词面与消息形状、轮次/工具配对完整性、事件序连续性（seq 从 0 连续且尾条对齐长度——截半文件拒收）、新建频率上限（单进程每分钟 100 个，防失控脚本填库）。全过即落新会话（事件序号原样 0..N 不重编、血缘记 `import`，回执带新会话 id 与续接指引）；任一不过整批拒收退 1（文件路径不存在同样退 1；用法错如缺参数归解析层退 2）。往返承诺：导出再导入后，对话投影与源一致（含被遮历史）；行面的创建/更新时间戳属宿主记账，不在保真射界。`import` 亦为零启动直开库（读腿同形），退出码 0/1。Web 面对偶端点：`GET /api/sessions/:id/export?format=jsonl`（浏览器/curl 直达——浏览器手打 URL 或 curl 带 cookie/Bearer；SPA 导出键维持 markdown 形）。

### credentials 凭证管理

```bash
berry credentials add github-token ghp_...                        # 录入 host 域（core:issue 插件消费——同名即生效）
berry credentials add api-key secret... --namespace plugin:my-plugin   # 录入插件域（插件经 ctx.get("secrets") 读自域）
berry credentials list                                            # 全域列示——域/名/来源/模型绑定/值/更新时间（值列直呈）
berry credentials rm github-token                                 # 撤销（删除唯一路径）
```

- **值列直呈（全明文翻裁 2026-09-28）**：`list` 列示含完整值——页面上所见即所存（终端截屏/共享屏场景自负）；**录入回执维持不回显**（shell 历史里的 argv 仍属本机明文，敏感值建议改用 TUI `/credentials` 或 `/setup` 向导）；
- 域形两态：`host`（宿主域——core: 出厂插件消费，如 issue 插件的 `github-token` / `issue-webhook-secret` 两名；默认）与 `plugin:<id>`（插件域）；插件经 `ctx.get("secrets")` 只读自己的域，跨域读需用户显式开门；

### doors 开门制门态只读

```bash
berry doors list   # 高危面门态清单（闭门附同源 reason；授予双源分组呈现）
```

只读面——开/关动词 CLI 不受理（退 1），编辑走 TUI `/doors open <capability>` / `/doors close <capability>`（进程级 doors 段）；插件道开门走启用行 `opens` 位（两源任一含即门开）。

- **模型 API key 走模型绑定提供**（v2——2026-09-28 模型渠道批）：`/setup` 向导录入，或 `berry credentials add <provider> <key> --model-provider <provider>`——带模型绑定的凭证即时生效用于模型调用（env 生态变量〔如 `ANTHROPIC_API_KEY`〕存在时 env 优先）；不带 `--model-provider` 裸 `add` 的模型 key 不会用于模型调用（缺模型绑定位）；
- **静态凭证须由用户亲手录入**——命令行入口 = 本命令族；oauth 授权流（device-code）仅在 TUI `/credentials oauth`——CLI 不设此动词；
- 零启动直开库（sessions 读腿同形）——不起运行时即用；退出码 0/1（用法错归解析层退 2）。

### serve 常驻宿主与自动化接入

```bash
berry serve                    # 前台 stdio JSONL 线协议（SDK spawn 形态）
berry serve --daemon           # 后台守护（unix sock 为默认接入点）
berry serve --daemon --port 7860        # 守护 + 统一 HTTP 面 TCP 侧开启
berry serve --daemon --sdk-port 7870    # sdk 线协议面 TCP 侧（daemon 专属；前台形传入即退 2）
berry serve --no-delta         # 关闭流式增量输出（run/serve 共收；run 的 stream 输出剥的是累计快照）
berry serve status             # 守护态查询（只读豁免——不占单活跃机）
berry serve stop               # 停守护
```

`--sdk-host`（daemon 专属）指定线协议面绑定地址——**非回环值必配 `BERRY_AGENT_SDK_TOKEN`**（见环境变量表）。

配套生态：

- **npm SDK**：`berry-agent-sdk`（类型化客户端，spawn stdio / 直连 HTTP 两传输）**已上 npm**（alpha 版，`npm install berry-agent-sdk` 可装，随主仓演进）——SDK 源码在仓内 `packages/berry-agent-sdk`，开发态仍可 `file:` 链本地消费；
- **MCP 包装**：`berry mcp` 以 MCP server 形态暴露 `berry-agent` / `berry-agent-reply` 两工具，供任意 MCP 客户端接入；
- **ACP 包装**：`berry acp` 以 ACP（Agent Client Protocol v1）agent 形态供 ACP 客户端（hapi、Zed 等聚合器/编辑器）spawn 直连——stdio 行帧 JSON-RPC，方法基线集 `initialize` / `session/new` / `session/prompt`（挂 run 终态回执 + 直播 `session/update` 通知）/ `session/cancel` / `session/load`，另受理 `session/resume` / `session/list` / `session/set_mode` / `session/set_config_option`（官方方法）与 `session/set_model`（私有扩展），审批经 `session/request_permission` 外推、由客户端决定放行与否；首个实例持数据目录锁，后到 spawn 经数据目录内 socket 透明复用同进程（聚合端每会话一 spawn 的拓扑直收）。退出码：`0` 全部连接正常退场 / `1` 传输面坏死、退出序落盘失败、撞锁且无法复用、启动或运行失败 / `2` 用法错或 `core:sdk` 未装载 / `130` 优雅退出窗内二次 `SIGINT`。方法明细、错误码表与迁移注见[聚合工具适配指南](./aggregators.md)第六节。
- **`--port` 统一 HTTP 面**：SPA Web 界面 + `/api/*`（Web 界面族）+ `/v1/*`（程序调用族）三族同面，恒回环，token 鉴权（令牌仅启动 stderr 一次性显示）。Web 界面输入框 `@` 同样触发文件路径补全——同 TUI 判据（工作区根锚定、引号感知、`@"带空格 路径"` 引号形、子序列模糊过滤），候选弹层 `↑`/`↓` 循环、`Enter` 整 token 代换、`Esc` 关层。会话侧栏行悬停呈删除键（`✕`）——浏览器确认框明示「含审批记录在内的全部会话史将被删除，且不可恢复。」（与 TUI `/sessions` 面板 `d` 键、CLI `berry sessions delete` 三载体同句）；运行中会话拒删（409 提示等待或先打断），删除当前打开的会话即回到无选择态。该键走 `DELETE /api/sessions/:id` 端点（`/api/*` 同面 token-or-cookie 鉴权——登录 cookie 或 Bearer 令牌皆可；三态：删除成功 200 / 运行中 409 / 会话不存在 404）。

**图片粘贴与程序携图**（2026-10-08 起支持）：Web 界面输入框可直接粘贴截图（输入框下方出现缩略图附件栏，可逐张删除，最多 4 张）。程序调用方同样可以带图——`POST /v1/prompt` 载荷可选带 `images` 数组，每件形如 `{"data": "<图片原文的 base64>", "mimeType": "image/png"}`：

```json
{
  "messageId": "m-1",
  "content": "看这两张图",
  "images": [{ "data": "iVBORw0KGgo...", "mimeType": "image/png" }]
}
```

两条入口走同一套图片检查：最多 4 张、单张解码后不超过 5MB、只收 PNG / JPEG / GIF / WebP 四种图片（图片种类以实际内容判别为准，`mimeType` 须与实际内容一致——不一致会拒收）、任一边不超过 8192 像素；不合规会以 400 拒收并说明原因。带图消息同样受 `messageId` 幂等保护——重发时图片须逐张完全一致（含顺序）才算同一条消息，否则按内容冲突拒收。带图的请求体上限为 32MB（其余请求仍按原上限）。

### 无人值守与预算停靠

无人值守 run（goal 续跑、issue 处理、定时任务到点、`run --background`）的模型调用记**后台道**、计入当日后台预算日池（durable `llm/usage` 聚合——重启不清零、用户可审计当日谁花了多少）；前台对话不占日池。子代理委派例外恒律：模型派子代理的花销恒记后台道、计入当日日池——含前台对话发起的委派（委派 run 属后台编排）。日池耗尽 = 后台道调用拒发（下周期再试），运行中的无人值守会话不硬杀——**停靠**（durable 落 `session/paused` 词）三面同律：

- **goal 会话**：定时行停 + 会话停靠（`/goal list` 可见）；日池回充自动恢复定时续跑；
- **issue 会话**：停靠项登记，回充时经唤醒消息续跑；
- **普通无人值守会话**（定时任务行 / 后台 run）：会话级停靠项，回充时同链唤醒。

日池回充（自然翻日或提额）由宿主 **budget-extended 广播**统一唤醒上述三面。停靠态 `paused` 在模型工具 `session_list` 状态位可见；Web 界面 v1 不呈现停靠态。后台 run 用量达日池 70 / 85 / 95% 时逐轮注入预算提示 / 预警 / 临界三种软着陆文案（临界级指令收尾陈述结论与未竟项；预警只对后台道生效，前台对话恒无）。

定时任务到点执行双形态：宿主在跑 = 进程内推进（与前台 run 同池并发上限、审批 fail-closed 同律）；宿主停机期 = cron 可选后端（`BERRY_AGENT_CRON=1` 显式开启即写系统 crontab 的授权凭据）子进程触发 `run --tick`——同任务跨进程防双跑（他实例正在运行时诚实让位），行账（上次触发/结局/下次到点）durable 落结。

### /tick 定时任务（schedule 串形）

TUI 内 `/tick` 六动词——用法错时 TUI 现场呈现同一份用法文案，本节与之同源：

```text
/tick add <名> <schedule 串> <prompt 全文> [--cwd <绝对径>] [--enable]
/tick list
/tick rm <名>
/tick run <名>
/tick enable <名>
/tick disable <名>
```

`add` 默认建行**停用**——「存在 ≠ 启用」，`enable` 显式开跑（`--enable` 建行即启用）；`--cwd` 锚定任务工作目录（绝对径）；`run` 手动起跑一轮（与 `run --tick <名>` 同载体）。`/goal create` 的 schedule 串与此同法。schedule 串形五写四形（`once` 有绝对/相对两写）：

| 串形                  | 语义                                                                               |
| --------------------- | ---------------------------------------------------------------------------------- |
| `every:<n>[s\|m\|h]`  | 间隔重复（n 正整数；总秒数下限 5s）                                                |
| `once@+<n>[s\|m\|h]`  | 一次性相对延迟（自建行时刻起）                                                     |
| `once@<ISO>`          | 一次性绝对时刻（无时区后缀一律本地时区——纯日期按本地零点；带 `Z`/`±HH:MM` 按偏移） |
| `daily@HH:MM`         | 每日（本地时区 24h 制）                                                            |
| `weekly@<days>@HH:MM` | 每周（days = 逗号分隔星期名——mon/tue/.../sun 全写或三写）                          |

语义四条：`once` 触发后不再到点（行留表可见、不再 due）；错过不重放（宿主停机期错过的到点重启后直接跳下一刻）；`daily`/`weekly` 按本地时区解释（存储/比较恒 ISO UTC）；回执与列表中的到点时刻按本地时区呈现（标「（本地）」）。坏串拒 `SCHEDULER_SCHEDULE_INVALID`（message 载原因）。

### issue 驱动工作模式（core:issue）

监听 GitHub issue 的无人值守处理模式：该插件**默认零装载**——`enabled.yaml` 给 `core:issue` 行配 `config` 才装载（格式不对响亮拒 `ISSUE_CONFIG_INVALID`）。触发双源：轮询（默认每 120s）+ webhook（统一 HTTP 面〔`--port`〕开启后挂 `/webhooks/issue` 路由，`X-Hub-Signature-256` HMAC 验签；secret 缺席 = 路由存在但守卫拒）。命中 issue 起一次隔离处理：独立 worktree（`issue-N` 命名，重名让位 `-r2..-r9`）+ headless 会话（后台道预算记账、每 issue 消息上限默认 400）。重跑同 issue 时**前次分支全列举进提示词**（git 史即断点真源——可续作也可从头独立解决）；提示词同时带核对纪律（完成前逐条核对 issue 正文与评论中的显式要求）与边界禁令（严禁自行 push / 开 PR / 发评论——交付由编排层收口）。

模型侧两工具：`issue_get`（读 issue 正文与评论，64KiB 上下文上限）与 `issue_escalate`（上报待裁决问题——`question` 必填，可选 `options` 候选 / `recommendation` 建议 / `continueWithDefault` 默认案；只登记不发评论，escalation 进回执转人审，不中途打断任务）。

**交付验证门**（渐进启用安全键）：`config` 配 `verifyCommand`（如 `npm test`）即启用——编排层在交付前一步于 worktree 内真跑该命令，非 0 退出 / 超时 / 执行异常一律**拒交付**，收口 failed 转人审（回执评论附退出码与输出尾证据，分支留存供排查）；未配 = 无门不拦交付（空串是格式不对拒——配了门就不能静默视同没配）。`verifyTimeoutMs` 配验证时长上限毫秒（默认 120000）。编排定序：验证门先于危险闸——验证未过零闸决策记账。

模式与收口：`mode: draft`（默认）收口评论贴分支 + 补丁（等人采信）；`mode: auto` 走危险闸预授权交付（push / 开 PR，`/danger approve` 签发、日成功上限默认 10）——escalation 存在时降级不自动交付转人审。headless 会话审批被拒或写动作无策略表覆盖时收口 **needs-human** 转人审。

配置例（`~/.berry-agent/enabled.yaml`——core:issue 无 `configSchema` 声明，TUI `/plugins config` 表单不适用〔如实报「无声明配置面」〕；手编启用行后 `/reload` 生效）：

```yaml
plugins:
  - id: core:issue
    config:
      repos: ['owner/name'] # 必填——精确串轮询+匹配；含 * 的 glob 仅匹配面
      mode: draft # draft | auto（默认 draft——全自动显式 opt-in）
      verifyCommand: 'npm test' # 交付验证门（可选——缺席不拦交付）
      verifyTimeoutMs: 120000 # 验证时长上限毫秒（默认 120000）
      # labels: ["bug"] # 可选白名单（空/默认 = 该维不约束）
      # assignees: [] # 同上
      # perIssueBudgetMessages: 400 # 每 issue 消息上限（默认 400）
      # baseBranch: main # 补丁基线（默认 main）
      # maxDeliveriesPerDay: 10 # 交付日成功上限（默认 10）
```

GitHub 凭证：host 域凭证 `github-token`（`/credentials add github-token <token>` 录入优先，`BERRY_AGENT_GITHUB_TOKEN` 回落）；webhook 签名密钥 `issue-webhook-secret`（同回落律，`BERRY_AGENT_ISSUE_WEBHOOK_SECRET`）。凭证缺席 = 件零装载。

### plugins 插件管理

```bash
berry plugins list             # 三分区安装态清单：启用（N）/ 失败（N）/ 禁用（N）——失败与禁用行各附原因
berry plugins check            # 安装体检三色报告（只读——分绿/红/legacy/黄四段〔空段不渲染〕，退出码以红为轴：任红退 1 / 全绿退 0，黄与未声明不改码；空/缺席账本无可体检项退 0）
berry plugins install <ref>    # 安装（ref 自含源前缀，词法见下）
berry plugins uninstall <id>   # 卸载（双相：无 --confirm = 只读预览 / 加 = 执行；--data keep|purge 默认 keep）
```

`install <ref>` 三源词法（**ref 单参自含源前缀——无前缀即用法错拒收，不猜默认源**）：

- `npm:<包名>[@<版本>]` —— npm 源（供应链护栏：钉版安装 + `--omit=dev` + min-release-age 静置窗）；`--min-release-age <分钟>` 旗标逐次覆盖 `BERRY_AGENT_PLUGIN_MIN_RELEASE_AGE`（`0` = 显式关窗）；
- `git:<url>[#<ref>]` —— git 源（`#<ref>` 钉定 commit/tag/branch）；
- `local:<绝对路径>` —— 本地目录（开发态免发布直装）。

**安装两步制（install ≠ 启用）**：`install` 只做安装落账 + 事件词汇收割，插件此时**尚未挂载**——启用必须第二步显式 mount：

```bash
berry plugins mount <id>      # 「下次启动挂载生效」只归属 mount 后——CLI 短命进程不挂载插件；
                              # 宿主运行中则会话内 /reload（或 TUI /plugins mount <id>）即时生效
```

`install` 成功尾行即附该第二步命令（可直接复制执行）；`update` 不改启用态（`enabled.yaml` 不动，已 mount 的插件更新后照常挂载）。

安装失败拒 `PLUGIN_INSTALL_FAILED`（含护栏拒与坏 ref 形）；卸载拒 `PLUGIN_UNINSTALL_REFUSED`（安装账本损坏等拒写防覆盖形）。

写侧六动词执行面全可用：安装动词（`install`/`update`）走 npm 钉版安装（供应链护栏），行级动词（`mount`/`unmount`/`toggle`）编辑 `enabled.yaml` 启用行，`uninstall` 走双相清算（四段幂等 + 审计落账）；配置表单 `config <id>`（TUI 会话内 `/plugins config <id>`）按插件 `configSchema` 逐字段问答——非 secret 值整值替换写入行 `config`、secret 值入凭证盒（`plugin:<id>/config:<key>`）不落 yaml，值等于默认值不落行（行是覆盖仓不烙默认），取消整次放弃零写盘。`enabled.yaml` 仍是启用面的底层真源（手编与命令同链可审计——boot 挂载序 diff 补播）；`--no-plugins` 安全模式跳过全部插件挂载（core: 与用户插件都不挂载）——坏插件锁死启动时的自救位。

开发态免安装试跑走 `--plugin-file`；写插件与生命周期证明矩阵（testkit）见[插件开发指南](./plugin-development.md)——仓内随包附四形范式件（`examples/minimal-code-plugin` 代码插件 / `examples/pure-skill-pack` 纯技能包 / `examples/notify-plugin` 单向通知件〔SMTP+Telegram 双后端〕 / `examples/telegram-channel` Telegram 双向渠道件）。

### marketplace 市场聚合

外源市场仓的**只读聚合消费层**——`npm` 仍是主市场，市场仓只提供目录聚合（catalog）；一切安装动作塌缩为一次既有三源安装（供应链护栏全继承），不引入第四分发源。零源出厂：不预置任何市场，装不装、装哪个源全归用户。

```bash
berry marketplace add <source>        # 添加市场源（local 目录 / git 仓 / https catalog JSON）
berry marketplace list                # 已添加源清单（各附缓存时点与 commit 锚）
berry marketplace discover [<市场名>] # 条目聚合呈现（寻址形 name@market + 版本 + 描述；缓存过龄触发时点惰性刷新——鲜缓存零网络）
berry marketplace install <name@市场名>  # 安装（恒走既有 plugins install 四件套——只装不启，启用仍走 mount）
berry marketplace uninstall <name@市场名> # 卸载（双相旗标全继承 plugins uninstall：--confirm / --data keep|purge）
berry marketplace update [<市场名>]   # 手动刷新源缓存（up-to-date 即报不动；变化 = 整目录换血）
berry marketplace upgrade [<name@市场名>] # 按最新 catalog 对拍更新（忠实于市场目录的「拉最新」）
berry marketplace remove <市场名>     # 移除源（连同缓存目录清理；已装插件不受影响——账本仍在）
```

`add <source>` 四类源形：本地目录（`./`、`~/`、`/` 开头路径）/ git 仓 URL（`github.com/<owner>/<repo>` 短手可省协议）/ `git@` ssh 形 / https 直指 catalog JSON。marketplace 兼容目录约定（`.omp-plugin` / `.claude-plugin` 双路径读序）——catalog 格式异常整仓拒、单条目格式不对跳过并报行。

**刷新语义（auto-update 不存在）**：源缓存 24h 过线时 `discover`（呈现）与 `upgrade`（对拍）在触发时点惰性回源刷新（鲜缓存零网络；刷新失败降级 stale 照用不阻塞——离线 OK）；立即无条件刷新走手动 `update`（刷缓存），已装插件更新唯经 `upgrade`——加载器永不自动安装。`upgrade` 与 `plugins update` 语义分立：前者对拍市场目录最新条目、后者忠于安装账本里的 ref。

**TUI 市场页 `/marketplace`**：TUI 会话内的市场消费面（与 CLI 八动词同服务面单源——回执呈面板尾区）：`↑↓` 移动 · `enter` 安装/卸载（未装条目 = 安装——回执尾行自带 mount 第二步指路；已装条目 = 双相卸载：先呈核查清单回执、再三选裁决〔取消 / 保留数据卸载 / 连数据目录清卸〕）· `u` 更新（单条目点名语义）· `r` 刷新（触发整源强制刷新——即 CLI `update` 动词**恒回源强制重取**，鲜缓存亦重取，非 `discover` 的 TTL 惰性腿）· `q`/`esc` 返回。长动作 busy 单槽（进行期间动作键锁定 + 二次发起诚实拒），busy 行与回执跨开屏持久——`enter` 收屏后动作继续进行，重开 `/marketplace` 可见结算回执；安装面变更成功自动链重载（会话运行中排队、run 结束后执行）。源管理（`add`/`remove`）与开屏行集保持零网络（缓存即真相——首次源目录须经 CLI `add` 落缓存后才在面板可见）。

对已装市场条目重复 `install` = **换血重装**（同 `name@market` 溯源自动顶替旧安装条目并清旧树，非报错拒绝）；缓存换血原子（先备新树后整体替换，半拷贝永不复用）。远程抓取走与宿主 web 面同源的 SSRF/DNS 钉死防线（私网拒、重定向逐跳复检、超时与响应大小上限）。

## 环境变量

前缀一律 `BERRY_AGENT_*`：

| 变量                                   | 作用                                                                                                                                                                                                                                    | 默认                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `BERRY_AGENT_MODEL`                    | 覆盖默认模型                                                                                                                                                                                                                            | `anthropic/claude-sonnet-5` |
| `BERRY_AGENT_DATA_DIR`                 | 数据目录                                                                                                                                                                                                                                | `~/.berry-agent`            |
| `BERRY_AGENT_DB_PATH`                  | 库文件路径（独立梯子——重定向库文件而不动数据目录）                                                                                                                                                                                      | `<数据目录>/sessions.db`    |
| `BERRY_AGENT_LOG_LEVEL`                | 日志级别：error / warn / info / debug / silent                                                                                                                                                                                          | `info`                      |
| `BERRY_AGENT_TUI_ANIMATIONS`           | TUI 动效逐次开关：`0\|1`（env 胜 settings.json `animations` 键——见「用户设置」；坏值警告后走持久键）                                                                                                                                    | 未设（走 settings.json）    |
| `BERRY_AGENT_TUI_NOTIFY`               | TUI 桌面通知载波门：`auto\|osc9\|bel\|off`（与 `notifyTriggers` 白名单两维分立——载波定「经哪条道发」、白名单定「哪些事值得发」；坏值警告后走默认）                                                                                      | `auto`                      |
| `BERRY_AGENT_SKIP_UPDATE_CHECK`        | TUI 启动版本检查关断（置值即关——关掉即零网络包；手动检查 `/update` 与 `berry update` 不受辖（别名仅 CLI 侧：`berry upgrade` 为 `berry update` 同义别名；TUI 内命令即 `/update` 本名，无 `/upgrade` 别名——未注册词走发给模型当消息路）） | 未设（检查开）              |
| `BERRY_AGENT_BASH_PATH`                | bash 工具可执行路径（缺失 fail-loud）                                                                                                                                                                                                   | PATH 发现序                 |
| `BERRY_AGENT_FD_PATH`                  | `@` 文件补全全库索引的 fd 可执行**绝对路径**（生效位——裸段全库模糊腿行走经此子进程收割；缺席 / 相对路径 / 调用失败一律降级内建行走）                                                                                                    | —                           |
| `BERRY_AGENT_BROWSER_PATH`             | 浏览器引擎可执行路径                                                                                                                                                                                                                    | 引擎发现序                  |
| `BERRY_AGENT_BIN`                      | scheduler 子进程 spawn 的宿主 bin 真值（cron 行单源）                                                                                                                                                                                   | `berry`（PATH 名解析）      |
| `BERRY_AGENT_CRON`                     | cron 可选后端开关/载体                                                                                                                                                                                                                  | 进程内定时                  |
| `BERRY_AGENT_GIT_PATH`                 | worktree 工具 git 可执行路径（保留位——启动接线未做，当前设置无效）                                                                                                                                                                      | PATH 发现序                 |
| `BERRY_AGENT_SDK_TOKEN`                | serve `--daemon` 线协议面 TCP 侧鉴权 token（`--sdk-host` 非回环必配）                                                                                                                                                                   | 默认不开 TCP 侧             |
| `BERRY_AGENT_SDK_PORT`                 | daemon SDK 面端口 env 补位（`--sdk-port` 旗标缺席时生效；`0..65535` 整数——`0` = 内核指派端口放行，越界/坏值 fail-loud 拒启）                                                                                                            | 旗标缺席即不开              |
| `BERRY_AGENT_SDK_HOST`                 | daemon SDK 面绑定地址 env 补位（`--sdk-host` 旗标缺席时生效；非回环值同样必配 token）                                                                                                                                                   | `127.0.0.1`                 |
| `BERRY_AGENT_GITHUB_TOKEN`             | core:issue 插件 GitHub 凭证（`/credentials` 录入优先，本变量为回落）                                                                                                                                                                    | 缺席                        |
| `BERRY_AGENT_ISSUE_WEBHOOK_SECRET`     | core:issue 插件 webhook 签名密钥（同回落律）                                                                                                                                                                                            | 缺席                        |
| `BERRY_AGENT_PLUGIN_MIN_RELEASE_AGE`   | 插件安装供应链护栏：npm 源最小发布龄分钟数（`0` = 关窗不查）                                                                                                                                                                            | 1440                        |
| `BERRY_AGENT_LLM_IDLE_TIMEOUT_MS`      | LLM 流层空闲上限毫秒数（流停滞主防线——流上无产出超上限即断；`0` = 显式关只剩编排层时滞上限；非法值 fail-loud 拒启）                                                                                                                     | 300000                      |
| `BERRY_AGENT_SESSION_STALL_TIMEOUT_MS` | 编排层会话时滞上限毫秒数（流停滞纵深防线——run 级无进展超上限收口；`0` = 显式关；非法值 fail-loud 拒启）                                                                                                                                 | 900000                      |
| `BERRY_AGENT_MAX_CONCURRENT_RUNS`      | 宿主级 run 并发上限（lane 上限——正整数必需，坏值 fail-loud 拒启；steer/inject 不经闸）                                                                                                                                                  | 16                          |
| `BERRY_AGENT_MAX_CONCURRENT_SUBAGENTS` | 单父并发子代理扇出上限（per-父会话内存位——正整数必需，坏值 fail-loud 拒启；满了排队非拒收，one-shot 与后台同池同上限）                                                                                                                  | 8                           |
| `BERRY_AGENT_BACKGROUND_BUDGET_TOKENS` | 当日后台道 token 日池限额（后台 run 记账对照面；非负整数字串，`0` = 显式关池，坏值 fail-loud 拒启；前台花销照入账不进闸门）                                                                                                             | 4000000                     |

`BERRY_AGENT_LOG_LEVEL` 另支持**逗号分隔 per-module 语法**（如 `info,session:debug`）：每条目按**最右一个冒号**切分模块名与级别（模块名含冒号可表达——`core:memory:debug` 意为模块 `core:memory` 开 debug，段内冒号不是分隔符）；模块名按**前缀匹配**生效（`session` 命中 `session` 与 `session:*` 全体），多条目前缀同时命中取最长；不带模块名的条目设全局级（全局 `silent` 压倒一切 per-module 条目）；无效条目 stderr 警告后跳过（视同未设）。

## 遥测立场

**默认零数据外传（零遥测）**——无使用统计、无崩溃上报。出厂网络行为 = 凭证供给的模型调用 + 用户显式动作（fetch 工具 / `--port` 开启 / 插件安装与更新 / upgrade 维护动词 / `/setup` 自定义渠道的模型清单拉取腿——SSRF 守卫必经）+ TUI 交互启动一次有界只读版本检查（只读 GET dist-tags、上行零字节、24h 节流、`BERRY_AGENT_SKIP_UPDATE_CHECK` 置值即关、headless/daemon 形零 fire），此外零。若未来加任何回传，将按四段式公告（Why / How / What / How to disable）披露且默认值反转视为破坏性变更。

## 技能与记忆

- **技能**：SKILL.md 双层结构（frontmatter + 正文），六位发现层（项目 `.agents/skills/` > 用户 `~/.berry-agent/skills/` > 跨库 `~/.agents/skills`、`~/.claude/skills` > 插件声明载荷 > CLI/配置显式注入与钩子动态注入〔规范预留位，v1 未实现〕> 出厂 `<包根>/skills/` 随包四个：`coding-persona` 编码人设、`plugins-quickstart` 插件速写入门、`goal-unattended` 无人值守续跑、`memory-tools` 记忆工具用法——序列末位，用户/项目层同名技能恒压过出厂技能；本节为发现层口径单源，[运维手册](./operations.md)「数据目录」表 `skills/` 行同口径互指）；对话中渐进披露（常驻清单一技能一块——name/description/location 三位），深读由模型工具 `load_skill` 按名加载，与 `read` 按 location 直读等价，另承两细化：`section` 给祖先路径（"A > B" 式）只装命中节（标题按层级重建）、`mode` 按词表行级过滤正文（词表 = 待装内容自身「强度表行 ∩ 带引号示例行」双形交集推导）；报错不猜——name 未命中复用 `SKILLS_NOT_FOUND` 指路清单、节未命中列全部可寻址节、同名歧义列候选带行号、mode 不在词表拒列词表（词表空则原样加载就地注明）；回执为具名技能块（与 `/skill:<name>` 显式激活同形同源）；`disable-model-invocation` 的技能不经此入口（拒载并指路显式激活）；`skill_manage` 工具可创建/修补；
- **子代理**：声明式 `agents/*.md`（frontmatter 六键 name/description/tools/requires/skills/model + 正文即系统提示），发现层镜像技能位 1-4（项目 `.agents/agents/` > 用户 `~/.berry-agent/agents/` > 跨库 `~/.agents/agents`、`~/.claude/agents` > 插件声明目录）；载入即物化为静态工具 `agent_<name>`（层序即信任序、first-wins 重名）；模型面另有通用 `agent` 工具按名路由；后台结束结算通知携子会话指针行（「子会话 X（N 条消息）」——收果可回查）；单父并发扇出上限默认 8（`BERRY_AGENT_MAX_CONCURRENT_SUBAGENTS` 可调——满了排队不拒收）；
- **记忆**：跨会话持久条目（偏好、约定、教训），常驻简报 + 按需检索两路注入；`/memory` 面板轻管理（生效中/冻结/已结束三分区——冻结切换、忘掉、恢复、导出）；`/memory-export` `/memory-import` 明文迁移；
- **环境自省**：模型工具面含 `session_status`——当前会话状态、整形后可见工具清单与高危面门态快照三段（只读，供模型自省工作环境）；
- **插件生命周期与压缩回归**：模型工具面含插件生命周期族八个——只读三个 `plugins_list` / `events_query` / `plugin_uninstall_inspect` + 写类五个 `plugin_install` / `plugin_mount` / `plugin_unmount` / `plugin_toggle` / `plugin_update`（写类走审批对自动执法；挂载生效回执指路 `/reload`——模型面不自动链重载）；及 `ccr_retrieve`（压缩归档原文检索——会话压缩折叠后按 hash 取回原文段，压缩可逆）；
- **用量观测**：模型工具面含 `obs_query`——小时/日桶聚合查询（`metric=usage` 为 LLM token 用量：input/output 主计费桶与 cache 桶分列、token 原始值不折算货币；`hit_rate` = 缓存命中率派生列 `cacheRead/(input+cacheRead+cacheWrite)` 桶内聚合比值，`n/a` = 桶内无 token 流）。

## 项目上下文装载

berry 自动发现并整嵌项目指令：自会话工作区根**逐级向上至文件系统根**，每目录**先 `AGENTS.md` 后 `CLAUDE.md`**（规范名优先、`CLAUDE.md` 系兼容回退），**首个命中即装载（最近者胜）、只装一份**——全程无命中 = 零段诚实缺席（不注入空壳）。装载形 = 头部路径披露行 + 原文整嵌（fence 长度自适应——原文自含代码块时不破嵌；「模型可见即已记录」，指令可溯源到盘上文件）；大小上限 64 KiB（按 UTF-8 字节计），超出即截断并附截断披露行。**fail-open**：候选文件不可读/编码坏、逐级向上途中 stat 失败（EACCES 等）一律警告一行继续向上——项目指令装载是增强面非正确性面，读不到不阻塞。每会话懒冻结：首物化冻结、会话内字节恒定（盘上文件变更不热跟；空结果不冻结——防早期空冻结钉死），`/reload` 热重载换代即重新发现重冻结。

## 下一步

- [插件开发指南](./plugin-development.md)——写第一个插件；
- [运维手册](./operations.md)——数据目录、备份、故障排查。
