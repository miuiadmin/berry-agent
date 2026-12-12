# 开发指南

> **EN TL;DR**: You need Node.js ≥ 24 (aggressive mainline tracking — LTS-only
> users cannot install yet). The full suite is ~500 test files / 14,700+ cases
> (counts drift with each batch — CI is the source of truth) and takes a few
> minutes on a normal laptop; CI covers Linux and macOS only,
> Windows is untested. Make the four gates green before every PR, and target
> the `dev` branch (`main` is the stable release line). Two vocabulary rules:
> extensions are called plugins (never "app"), and lifecycle verbs are
> install / uninstall / mount / unmount / toggle / update. Chinese comments
> are required; English comments are acceptable — the maintainer translates
> before merge. See [CONTRIBUTING.md](../CONTRIBUTING.md) for the change-tier
> guide and the AI-assistance disclosure policy.

本文面向 berry-agent 仓库贡献者：环境搭建、四门禁、工程约定、测试纪律。使用面见[使用指南](./usage.md)，架构见[架构总览](./architecture.md)。

## 环境搭建

要求 Node.js ≥ 24。版本钉位单源：根 `.nvmrc`（内容 `24`）——`nvm use` 直接对齐；CI 全部 setup-node（十三处——`ci.yml` 十一 + `golden-refresh.yml`/`release.yml` 各一）一律 `node-version-file: .nvmrc` 读同源。`engines` 的 `>=24` 是**安装下限**，CI 实测面钉 24.x——换大版本时只改 `.nvmrc` 一处。

**为什么 ≥24**：本仓随主流运行时激进跟进——跟踪当期主线版本、及时采用新语言与运行时特性，而不是等 LTS 排期。代价如实写明：仍在旧 LTS 线上的环境暂不可安装，属已知取舍而非疏漏。

**平台支持**：CI 实测面 = Linux + macOS 双 OS。Windows 未测——`better-sqlite3` 原生模块在 Windows 侧的编译链未验证过，不承诺可装可跑；欢迎带诊断信息的 Windows issue，但修复不排优先级。

**Linux 测试前提**：本地跑全量测试须 bubblewrap 真装（沙箱腿真跑不 mock）——Ubuntu 24.04 起 AppArmor 默认限制非特权 userns，bwrap 建命名空间会被拒，须放行 `kernel.apparmor_restrict_unprivileged_userns`（与 CI Linux 腿同款前提）；macOS 不需此步（seatbelt 内建）。容器内复现的完整命令与注记见[CI 红归因对轨的 Linux-only 复现谱](#ci-红归因对轨本地复现哪个-job-红了)。

**测试规模预期**：全量测试约 500 个测试文件、14,700+ 用例（数字随批漂移——以 CI 实测为准）——普通开发机（近几年主流配置的笔记本）本地全量数分钟；CI 在双 OS 上各完整跑一遍。

**可选测试依赖**：python3（pty 腿中继）/ tmux / screen / macOS `hdiutil`——缺席即 `skipIf` 静默跳过不红；CI 侧全装真跑（实测面以 CI 为准），本地 skip 数偏大属预期、不是失真。

```bash
git clone https://github.com/miuiadmin/berry-agent.git
cd berry-agent
npm install
```

## 四门禁（提交前全绿）

```bash
npm run typecheck       # 门禁一：tsc --noEmit（root + SDK 包测试配置 + webui 客户端三段）
npm test                # 门禁二（三轨批起两段式）：vitest run --project=node --project=webui-client && vitest run --project=timing——并行轨先收口、timing 轨独立进程后跑（首段失败即短路）
npm run lint:topology   # 门禁三：模块 DAG 边表 + API 治理面 + 词汇查项 + 钩子覆盖门禁 + 公开文档结构查项
npm run format:check    # 门禁四：prettier 检查
```

```bash
npm run format          # prettier 写入（写后如再手编须重读文件）
npm run build           # 构建链：恒清 dist（前置全清——旧布局孤儿不滞留）→ webui（vite）→ tsc 直出 dist/ → API 声明快照 → 溯源戳（build-meta）→ bin 可执行位
npm run build:sdk       # SDK 包独立构建（packages/berry-agent-sdk）
```

注意构建链序制：**禁止单独倒跑 `build:webui`**（vite `emptyOutDir` 会抹掉 tsc 产物——必须整链 `npm run build`）。

链尾的 bin 可执行位一步：构建链恒清 `dist/`，入口脚本每次都是新建，`tsc` 以缺省建文件模式落盘（umask 022 即 0644，与源文件模式无关——不带可执行位）。npm 装机形态由安装期在建 bin 链接时补一次位；`npm link` 形态下重建 `dist/` 后不再有人补——所以构建链自己钉上（`tools/mark-bin-executable.mjs`：bin 目标不在 `dist/` 内、缺席或不是普通文件即构建红）。经 `npm link` 使用时，重建后命令直接可用。

**公开文档结构查项**（门禁三链尾）：`tools/check-public-docs.mjs` 逐篇检查 `docs/*.md`——一级标题恰一个、二级小节不重复、无合并冲突标记、代码围栏成对、表格各行与表头列数一致、`json` 围栏块可解析。来由是一次合并冲突处置错误把一份公开文档截断重写，评审与 CI 都没有查项可拦。只查结构，不查措辞与时态（那是词汇查项的射程）。

**门禁命中台账（可选道——不是第五门禁）**：`npm run gates:ledger` 包装四门禁、只记 error 级红跑至 `.gates-hits.jsonl`（gitignored——绿跑零落账零建文件）；`npm run gates:ledger:report` 复算分布表（窗口 `--since`）。旁路观测道：不动任何既有 script、门禁判定不因它改变。

## CI 红归因对轨（本地复现哪个 job 红了）

CI（`.github/workflows/ci.yml`）各 job 与本地命令对照——CI 红先在此表对号，本地复现定位，不开盲盒：

| CI job                                   | 本地对轨命令                                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| repo-files（配套面在场锁）               | 逐件 `[ -s <文件> ]`（六件清单见 ci.yml repo-files 步——SECURITY.md / CODEOWNERS / issue 模板三件 / PR 模板）                |
| install-script（语法 + 文案 + 真跑装机） | `sh -n scripts/install.sh` + 管道直灌 grep（正则见 ci.yml 同名步）                                                          |
| audit                                    | `npm audit --omit=dev`                                                                                                      |
| release-drill                            | `npm run release -- --dry-run` + `npm run release:sdk -- --dry-run`（CI 形另含临时 bump——本地直跑即近似）                   |
| typecheck / lint / format                | 同名 npm script（`npm run typecheck` / `npm run lint:topology` / `npm run format:check`）                                   |
| build（发布物复合链）                    | `npm run build`（PR 级；vite → tsc 直出 → API 声明 → 溯源戳 → bin 可执行位）                                                |
| test（ubuntu 腿）                        | `npm test`（两段式；macOS 腿本地即本机平台）                                                                                |
| coverage                                 | `npx vitest run --coverage`                                                                                                 |
| soak（nightly 19:23 UTC + 手动）         | `node tools/soak.mjs --rounds 3 --mode quick --kill-exercise --rss-budget-mb 384 --unattended`（与 ci.yml soak 步同款单源） |
| flaky-probe（nightly 双跑腿）            | 同 commit 连跑两次 `npm test`——任一红即 CI 同款告警形                                                                       |
| coverage-weekly（周一序列留存）          | `npx vitest run --coverage`（读 `coverage/coverage-summary.json` 三百分比）                                                 |

**Linux-only 红的本地复现谱**（macOS 开发机复现 CI ubuntu 面——bwrap 真跑腿/平台分支）：

```bash
docker run --rm -it -v "$PWD":/repo -w /repo node:24 bash
# 容器内：装 bwrap + 放行 userns（与 CI 装腿同源——Ubuntu 24.04 起 AppArmor
# 默认限制非特权 userns，bwrap 建命名空间会被拒；CI runner VM 一次性环境
# 无虞，本机容器同理）
apt-get update && apt-get install -y bubblewrap
sysctl -w kernel.apparmor_restrict_unprivileged_userns=0 || true
npm ci && npm test
```

（seccomp/apparmor 注记：某些 Docker 桌面版默认 seccomp 配置挡 `clone(CLONE_NEWUSER)`——若 bwrap 报 `Operation not permitted`，须在 Docker Desktop 设置里放宽 seccomp 或换 `--security-opt seccomp=unconfined` 起容器；这是宿主容器面约束，不是本仓测试缺陷。）

## 依赖更新 PR 处置（Dependabot）

Dependabot 周检自动开更新 PR（`.github/dependabot.yml`——dev 依赖与 actions 引用整组收拢，生产依赖单开，`typebox` 人工同升）。处置纪律：

- **minor/patch 组 PR**：门禁绿即合并——批内清不积攒（与人工 PR 同一提交纪律：完成即处置）；
- **major 升级 SOP**（无论组内单开）：
  1. 读 changelog / release notes——确认破坏面与迁移步骤；
  2. 全量四门禁 `npm run typecheck && npm test && npm run lint:topology && npm run format:check`；
  3. 动到原生模块（`better-sqlite3`）或沙箱链（bwrap 相关）的，走上一节 docker Linux 复现谱真跑一遍 ubuntu 面；
  4. 有破坏面的（API 改形、配置换代）在 PR 里写迁移说明再合，不在门禁绿后闷头合；
- **拒升登记**（`dependabot.yml` ignore 规则——解除须先清其依赖因）：
  - `typescript` 大版本（2026-10-08）：TS 7 起转 Go 原生实现线、无 JS 编译器 API，`tools/extract-api-surface.mjs` 的 `ts.createScanner` 依赖面随之消解——重启须先迁移抽取器到独立词法扫描件（立题另批）；
- **人工同升登记**（同 `dependabot.yml` ignore 规则；解除须先撤对应静态锁）：
  - `typebox` 全版本（2026-12-02）：根包与 `packages/berry-agent-sdk` 两处精确锁、版本须全等（`tools/release.test.mjs` 锁版对齐锁），而 Dependabot 按目录各开一个 PR、单合任何一个必红——升级一律人工：两处同批改到同一版本、过全量四门禁。登记后周检不再有版本更新 PR，新版本靠人工巡检（`npm view typebox version`）；只挡版本更新——安全更新 PR 与安全告警不受 ignore 影响；ignore 规则本身由 `tools/release.test.mjs` 的「锁版对齐依赖的巡检口径」锁看住；
- **积压巡检**：每周清点一次 Dependabot PR 队列——超两周未处置的升级呈维护者拍优先级（积压本身是信号：要么分组没圈住噪音面，要么升级链条有未解依赖冲突）。

## 模块拓扑（DAG 律）

全仓 29 席模块单向 DAG，边表真源在 `tools/check-topology.mjs`（`MODULE_EDGES`）。执法面：

- 相对导入只走边表白名单——未声明边红（「声明未用」死边暂不执法，随多模块期再启用）；
- 裸导入白名单**两账分离**（产码账 / 测试账——测试需求不给产码白名单续命）；
- 公开面收敛：跨模块只走对方 `index.ts` / `types.ts` / `events.ts` 三名；
- 扫描面自检：产码 glob 真源与实际消费集交叉对拍（防消费清单漏件；不校验文档计数）。

两条硬边界常踩：`better-sqlite3` 只准出现在 `persist`；`agent` 不 import `llm`（loop 只认 StreamFn 签名）。新增跨模块消费先查边表、再改边表（新席入册）。

## 仓库布局

```
src/
  contracts/    全仓共享契约（事件词汇、错误基类、工具/通道类型）——零依赖
  context/      作用域容器
  session/      会话域（SessionManager）
  agent/        模型对话域
  llm/          模型运行时（provider 注册表、faux 测试 provider）
  persist/      SQLite 持久化（迁移框架、durable 事件、FTS、aux 库）
  tools/        工具注册表
  safety/       安全判据面（沙箱、审批、tool-policy 策略表）
  compaction/   上下文压缩
  channels/     呈现通道核（信封路由 + TUI 引擎件族全套）
  conversation/ 对话组合域（driver、三通道路由、todo）
  host/         装配根（CLI、运行时、插件装载、六入口）
plugins/                core: 官方插件区（双区制——17 件：exec skills web scheduler goal subagent
                        checkpoint memory mcp lsp browser webui sdk obs issue credentials request-user-input）
packages/
  berry-agent-sdk/      类型化 SDK 客户端包（stdio/HTTP 两传输）
tools/                  门禁检查器族（check-topology / check-api / check-vocab / check-hook-coverage / check-public-docs；emit-api-decls 属构建链）
docs/                   公开文档面（本六册，含 aggregators）
```

## 工程约定

- **注释中文、标识符英文**：所有新写代码充分中文注释（JSDoc + 关键分支行内——写「为什么」不写「是什么」）。中文注释是硬要求；非中文使用者可提交英文注释，合并前维护者统一翻译落定。
- **命名去品牌化**：代码标识符禁品牌词。品牌词只允许出现在 package.json name/keywords、bin 命令名、UI 文案/文档标题、对外声明值位（`~/.berry-agent`、`BERRY_AGENT_*`、`berry-agent-plugin` keyword、虚拟主键 `berry-agent`、值位 magic/格式串三件——memory 导出 `berry-agent-memory`、会话导入 `berry-agent/session`、cron marker `# berry-agent:<名>`）；
- **词汇**：扩展单位一律叫「插件」（plugin）——「应用/app」是禁用词；生命周期动词 install/uninstall/mount/unmount/toggle/update；
- **env 前缀**：一律 `BERRY_AGENT_*`；
- **提交**：commit 粒度——一个逻辑变更一批即可，合并时维护者 squash 整形；本地怎么分批不做要求。

## 契约先行与边界讨论

- **contract-first**：新模块先定义契约（types / 错误码 / 事件词汇 + 测试），再写实现；
- **边界讨论先行**：涉及宿主固定件行为、契约面（新扩展点/钩子）、事件词汇、错误码、API 面（L3），或新模块、新拓扑席位、边表新边、安全模型（L4）的改动，先在 issue 中就边界达成一致再动手——改动分级表见[贡献指南](../CONTRIBUTING.md#改动分级指南先对号再动手)；
- **「规范先行」是维护者侧流程**：触及设计边界（模块边界、事件词汇、错误码、API 面、预算护栏等规范覆盖行为）的改动，由维护者在内部规范侧完成先行批之后再收 PR。外部贡献不走也不需要走这套流程，以 issue 讨论为入口即可——L3/L4 周期较长属正常流程。

## 黑话翻译（读提交历史与源码时用得上）

- **「规范先行」「冷读闸」**（提交历史常见）：维护者内部设计治理流程的环节名，外部贡献者无需也无法参与；你的 PR 涉及时由维护者收口并在 PR 中说明。
- **「0X 篇 §Y」**（源码头注常见）：指内部设计规范（非公开文档）；以头注正文与 docs/ 公开文档为准即可。

## 测试纪律

- **分层**：单元纯逻辑 → 组合根全栈；
- **mock 只停在模型层**：faux provider / 脚本化 streamFn，其余全真（真库、真装载、真装配）；
- 禁止 mock 中间层后断言高层模块（假信心）；
- 禁止断言 AI 生成的具体文本内容；
- **修 bug 必带回归锁**（修复前必红）；
- **测试件入轨闭集**：仓内每个测试件都要在 vitest 的 include 命中面内（通配没覆盖的 `tools/`、`examples/` 逐件点名），有意走 node 直跑的自持形测试进 `tools/test-roster.test.mjs` 的闭集、由它代跑；`tools/test-roster.test.mjs` 执法——盘上测试件集（git 跟踪面）与「命中面 ∪ 自持形闭集」两向相等、非测试件不得静态 import 裸包名 `vitest` / `node:test`（setupFiles 例外）、自持形件逐件直跑退出码 0、`tools/` 与 `examples/` 的脚本件逐件 `node --check`；
- 测试零真网络——网络面用注入 fetchImpl/假面；
- **失真源登记**：环境与 mock 面的已知非误报源/失真源登记在案（本节下册 + 件级条目记相关测试文件头注）——「这个红是环境的不是代码的」「这个绿是 mock 造的」两类知识须可查，新增失真源随发现随登记。

### 已知测试基建事实（失真源登记册——一行一源：现象 + 根因 + 判别法）

- vitest setup 每测试文件钉 `BERRY_AGENT_DATA_DIR` 到临时根：同文件内所有无显式 `dbPath` 的开库**共享同一库文件**（跨文件隔离、文件内共享）——全局断言（无 workspace 过滤的 list/search）必须显式 `dbPath` 隔离或按 workspaceRoot 作用域化；
- `Persistence.open({ dataDir })` **不重定位库文件**——库文件路径走 `resolveDatabasePath()` 三级梯子（`BERRY_AGENT_DB_PATH` > `<数据目录>/sessions.db` > `~/.berry-agent/sessions.db`），`dataDir` 只锚定 secret.key 等数据目录内文件；
- vitest 吞 console——调试走 `appendFileSync` 到 `/tmp`（判别法：测试内 console.log 静默 ≠ 未执行）；
- faux provider **恒实算 usage** 覆写脚本值——usage 断言按实算结果写，不按脚本注入值写；
- exec spawn 截尾测试满载偶发 flake（单跑恒绿）——观察项：全量跑红时先单跑复核再定位；
- **真 PTY / tmux / 壁钟预算锁族本机全量连跑轮转红**（multiplexer.pty / engine-restore.pty / tui-entry.pty / tui-tmux.e2e / obs-two-state-perf / transcript-view）——根因 = node 轨全量并行下壁钟断言被 CPU 竞争拖红 + 真 PTY/tmux 会话互扰（CI 专用 runner 负载低未复现）；已结构性收口（2026-12-11 三轨批——六件点名入 timing 轨 `fileParallelism: false` 串行；收口后本机三连全量全绿）——判别法：timing 轨件再红时先孤立复跑再定位（串行后仍红大概率非竞争形）；新增时延敏感件须同笔扩 `vitest.config.ts` 的 `TIMING_TRACK_FILES` 与 node 轨 exclude；
- **vitest 下绿 ≠ 原生 Node 可解析**——vitest node 轨经 vite 的 SSR 模块改写加载 ESM（具名 import 被改写为命名空间属性访问、不再声明本地绑定，原生 ESM 的重复绑定约束因此不可见），`tools/` 下的 `.mjs` 与 `examples/` 又不在任何 tsconfig 覆盖面（实证：一件带重复 import 的 `tools/` 测试文件四门禁全绿，`node --check` 直接报语法错）——判别法：对不在 tsc 面的脚本件跑 `node --check <件>`；已由 `tools/test-roster.test.mjs` 的原生语法锁接管；
- **显式可选腿在门禁下恒跳过**——`src/host/plugin-market/fetch.test.ts` 的网络真测腿要 `BERRY_AGENT_MP_REMOTE_E2E` 在场才跑（CI 与 vitest setup 均不设），门禁里的绿不含它；pty / tmux e2e 腿按本机工具链可用性跳过——判别法：看 `Tests` 行的 `skipped` 计数，想真跑时自设对应 env / 工具链；
- ENOSPC 真注入测试（`src/persist/enospc.test.ts`，`hdiutil` 造 2MB 卷）的卸卷 `afterAll` 在全量并行满载下偶发 `HookTimeoutError`（用例全过、单跑恒绿）——根因 = `hdiutil detach` 同步子进程可慢于 10s 缺省钩子上限，而同步阻塞期 vitest 定时器不点火；已修（钩子 120s 帽 + `hdiutil` 调用 60s 子进程帽）——判别法：红的只有该文件的 `afterAll`、`Tests` 行零失败，即按抖动处置；
- tmux e2e `/themes` esc 收屏腿 CI 偶发 25s 上限红——**归因收窄至环境形（代码角已排除，2026-12-11 换代竞速役同日审计）**（tmux flake 根因役勘正：早版「失败 dump 尾恒见 DA1 应答残段 `^[[?1;2;4c`」判别法已被四份干净 dump 证伪；25s 窗内 capture 持续回健康面板 = TUI 进程侧输入链路事件、与 server 换代〔下行〕不同根。迟答防御律 ca7027c 修掉的是引擎级真窗〔修前红在库〕，但本腿 CI 级停发与「修复生效/环境窗关闭」双解并存不可归因。**同日审计补**：输入解码器三条吞键路守卫全数在场且回归锁齐——CSI 参数区中段 C0/DEL（含用户 ESC）中止自愈〔挖掘 28 轮 [7] 锁〕、SS3 态 ESC 特判〔2026-09-21 锁〕、lone-ESC 窗第二枚 ESC 不配对〔迟答防御律锁〕——「用户 ESC 被迟到应答吞进序列中段」的代码角候选全部排除；本机重载复现 8 跑（双全量对打 ×2 + 后台全量下 `/themes` 腿 ×6）零 CI 形复发（唯一红为整机饿死 90s 全测超时形，非 esc 25s 形）——剩余假设空间 = 环境停摆 / 慢跃迁两形，均属 CI 负载形）——判别法：rerun `--failed` 绿即按抖动处置；再红时超时消息自带仪表化三证（TUI 进程 CPU 对拍 / capture 退出码 / 2s 屏动复采），按「CPU≈0=环境停摆说 / CPU 前进屏冻=代码角〔已审计的是解码器吞键机制——非全代码角；仍现即审计漏角或投递等其他路径，回代码〕 / 屏动=慢跃迁〔帽再放宽〕」分流定因（冷读清偿勘正：三证为超时后 2s 采样——**先看线索分流**，环境停摆 / 慢跃迁两形可即判、代码角须回解码器与投递路径再查；「rerun」指 GitHub Actions 重跑，本地复核走按文件直跑）；
- **tmux 服务端 pid 单代锁假红（2026-12-11 换代竞速役定谳——原「归因未闭合」族主体闭合）**：现象 = tui-tmux.e2e afterAll 报「服务端跨测换代（keeper 保活失效）」且断言形为 `expected '<pid>' to be ''`（基线为空串）；根因 = **Node `spawnSync` 超时形可返 `status: 0` + 空 stdout + `error: ETIMEDOUT`**（诊断档实测：重载下 tmux 客户端调用超 15s 帽即此形）——pid 捕获守卫只查 `status === 0` 不查 `error`，空串被记为基线、afterAll 真 pid 对拍必假红；双全量并行复现率 2/2、常载 0 复现。修 = 捕获与对拍位走重试捕获（3 发 + 250ms 同步退避〔Atomics.wait 阻塞本 worker——非事件循环让位〕，`spawnOk` 判据兼查 `error === undefined` ∧ stdout 非空〔冷读清偿补后半个条件：空输出同样不设基线〕）、三发皆败按「负载形锁缺席」处置不误报换代、afterAll 显式 90s 帽（捕获最坏 45.5s + 兜杀 15s + 调度余量）+ `finally` 保 kill-server（冷读清偿：断言红后服务端兜杀原会被跳过——发起必达非兜杀必成）；判别法 = 断言消息分名（「三发皆败——重载形」≠「服务端跨测换代」（超时 / 空输出 / 非零退出皆归此形））；**通用坑**：一切 `spawnSync` 后只查 `status === 0` 的成功判据都有同一盲区——超时被误判成功（本仓 tmux e2e 已修，其余调用位失败即各自断言自红、无假成功面）；
- tmux e2e「server exited unexpectedly」new-session 9ms 瞬死——根因已定谳并已修（84a447c keeper 保活会话结构修 + pid 单代锁 + 在场锁，修前红 9/9 实证；根因 = 套件曾把服务端生命周期悬空给 exit-empty 自灭，CI 重载把停机窗拉宽到测间 gap、下一测 new-session connect 进垂死服务端收 EOF）——判别法：错误串 + new-session 瞬死（9ms 量级非 15s 上限挂起形）+ rerun 绿；再红即 keeper 失效回潮（afterAll pid 锁应同步红——对表即定）；
- nightly flaky-probe 双跑腿（CI `flaky-probe` job，label `flaky-nightly` issue 告警）：同 commit 推送 CI 绿而夜间双跑任一红 = 抖动信号（非回归定论）——处置序：先本地 `npm test` 单跑复核（登记册各行逐源判别）再定位；两次全绿的 commit 即 close 告警 issue；
- macOS 开发机是 BSD grep/sed（不支持 GNU 的 `\|` 交替等）——仓内脚本与手工排查用 `grep -E`/`perl -pi -e`，勿照搬 GNU 语法；
- **memory 周期路夹具钟与 consolidator 真实墙钟分叉（2026-12-07 定谳并修 #109——红档案末笔归档）**：现象 = cycle.test「新摄入未老化」期望 `skipped-empty` 实得 `skipped-parse`（整理拍了 parse 位 = 判行老化）；根因 = 夹具固定日期（2026-09-08）落在 consolidator 真实墙钟的 90 天老化线上、夹具行被判老化（PR #109 前唯一 sighting = 12-07 14:17 UTC coverage-weekly，修复 15:38 UTC 落地后 12-08/12-10 夜跑双绿零复发）；修 = 夹具钟取真实墙钟快照（两钟同源、行龄恒 0——要拨老化钟的用例走 `cycleWithClock` 注入位）；**通用坑** = 夹具钟与被测件内部自建钟分源时，日期敏感判据（老化线/窗口）会随日历腐烂——须两钟同源或显式注入；
- **tui-entry R186「会话零触碰」计数 +1 假红（2026-12-11 定谳并修——两 sighting：12-09 夜跑 B10 同族 + coverage 插桩跑）**：现象 = 失败 `/cd`（非目录）后 titleShorts 计数期望 4 实得 5；根因 = **resize 帧静默位缺失**——`emitResize()` 后紧随取计数基线，resize 触发全帧重画 + 75ms 权威重建两帧，慢执行（coverage 插桩 / CI 慢机）下权威重建帧晚于基线取值落帧 → 迟到帧多算一行 title；修 = 跨 90ms 权威重建窗 + 一拍等长（无在飞帧）再取基线；判别法 = 差恰为 1 且差异行是 title 帧（会话数与库行均不受失败 `/cd` 影响——非会话泄漏非双建）；**通用坑** = 计数型断言基线取自「带异步后续帧的触发器」之后（resize / 主题切换 / 改宽）须先过静默位，立即取值 = 与调度时序耦合。
- **single-instance 首占锁 linux CI 偶发假红（2026-12-11 定谳并修）**：现象 = 「标记缺席 = 首占」深等多出 `processStartMarker: "linux:<tick>"` 键；根因 = 测试 mock pid=101 而指纹读未注入——真身 `defaultReadStartMarker` 读真 `/proc/101/stat`，**CI runner 上恰有 pid 101 真进程时多键红、缺席时读取抛错、记录省略该属性而绿**（冷读勘正：省略发生在写入侧、非 toEqual 忽略 undefined 键；pid 存在性轮盘——同树同平台一跑红一跑绿的机理；run 48727650390 实证。非 linux 分支有 `ps` lstart 回退——同轮盘理论上 mac 亦可现，pid 101 在 mac 常缺席故本地恒绿，非 linux-only 形）；修 = 测试助手注入 `readStartMarker: () => undefined`（pid-only 语义块；指纹用例块本就注入）；判别法 = 深等差异恰为 processStartMarker 单键 + mock pid 在平台上偶有真进程；**通用坑** = mock pid 而不 mock 指纹读 = 测试确定性与 runner 进程号分配耦合。

## API 治理面

公开 API 面（插件作者可见的导出面）受机器执法：快照真源 `src/contracts/api-surface.json`，`npm run lint:topology` 链中的 `tools/check-api.mjs` 将快照与代码抽取真值比对——**面漂移当场红**；`api-decls/` 派生声明与 `dist/api/` 随包产物同理（生成物 drift 另有一查）。

**tier 三类**——每个公开符号必带 tier 标注：

| tier           | 含义                                                          |
| -------------- | ------------------------------------------------------------- |
| `stable`       | 稳定面——兼容性承诺在身，破坏性变更须走废弃登记而非直接改      |
| `experimental` | 实验面——不承诺兼容、可无预告移除（现役 = testkit 测试工具域） |
| `deprecated`   | 已废弃面——新代码禁用，登记移除坐标后按版次摘除（现役为零）    |

**since 坐标**——每个符号带 `since`（入册时的宿主 `apiVersion` 版本号），与废弃面的移除坐标共用一套版本坐标系；「面动号不动」是执法不变式：公开面变更须随批提版本号。

**改公开面标准三步**（漏任一步 check-api 即红）：

1. 改码（公开根直导出的 tier/description 从声明点 JSDoc 收割——标签别漏写）；
2. 再生快照：`node tools/extract-api-surface.mjs --write`；
3. 再生声明：`npm run build`（`emit-api-decls` 随 build 尾段产 `dist/api/` 与 `api-decls` 派生 `.d.ts`）。

## 发布流程（维护者）

发布机器 = `tools/release.mjs`（六道契约编舞——门禁前置 / registry 探测 / 构建验收与安装冒烟 / publish 单点 / dist-tag 终态断言 / 尾件 git tag）。执行形三分（`resolveReleaseForm` 单源解析：`--local-publish` 旗标 > env `BERRY_AGENT_RELEASE_MODE=ci` > 包描述符 `publishMode` 默认）：

| 执行形                                       | 谁跑                                                 | 语义                                                                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本机触发腿（双包默认）                       | 维护者本机 `npm run release` / `npm run release:sdk` | 预检 → 打 tag push 交棒 → 轮询 CI run → registry 重新探测收口 → preview 期本机 `dist-tag set latest` → 终态复断。本机零 publish                                             |
| CI 发布腿（`.github/workflows/release.yml`） | tag `v*` / `sdk-v*` push 触发                        | OIDC 免令牌免 2FA publish；契约 5 只读断言 `next`、契约 6 只校验既有 tag；链尾归档当版 API 面快照挂该版 GitHub Release（assets——版本化 API 史；归档步仅主包，SDK run 跳过） |
| 令牌全本地旧序（`--local-publish` 显式应急） | 本机 npm 凭证                                        | 六道契约原序全本地                                                                                                                                                          |

常规发版（主包）：改 `package.json` version → commit → `npm run release`——脚本完成交棒、等待 CI（gh CLI 轮询，30 分钟上限）、收口与 latest 挪位，全绿即发版完成。SDK：改 `packages/berry-agent-sdk/package.json` version → `npm run release:sdk`——同一条编舞（交棒 `sdk-v*` tag、CI OIDC publish、本机 latest 挪位），差异全在包描述符。

- **演习两形**：
  - 发布机器演习：`npm run release -- --dry-run`（CI 等待段不在演习射程——恒投影令牌道旧序）；
  - release 工作流文件改动预览：改 `.github/workflows/release.yml` 的 PR，合流前在 Actions → release → Run workflow（ref=`dev`、tag=最新已发 tag）跑一次 dispatch 演习位——同 tag 重跑走幂等空转复验形（发布契约 6 只校验既有 tag 不重发），验证改动后的工作流链路本身可走通；run 链接附 PR（自检清单有对应勾位）。
- **失败恢复（交棒后 CI 红）**：删远端与本地 tag → 修 commit → 重新交棒；树无恙的环境偶发红可 GitHub UI re-run failed jobs；
- **tag 保护**：`v*` / `sdk-v*` 创建/删除限 admin/维护者（push ruleset）——tag 即发布触发器，推 tag ≈ 发布。

## 贡献流程

1. 按改动分级（[贡献指南](../CONTRIBUTING.md#改动分级指南先对号再动手)）确认前置要求——L3/L4 先开 issue 讨论边界（周期较长属正常流程）；
2. fork + 分支；
3. 改动前读相关模块头注（每件头注即该域的设计真源摘要；头注中「0X 篇 §Y」指内部规范，以头注正文为准）；
4. 四门禁全绿；
5. PR 一律打 **`dev`** 分支——`main` 为稳定发布线，只随发布快进；描述四段式：动机 / 改动面 / 测试证据 / 自检清单（含 AI 辅助披露）。

**AI 辅助**：不禁止 AI 辅助开发，人类必须是责任主体——PR 自检清单两勾（通读负责 + 用途披露），纯 AI 生成且未经人审的 PR 直接关闭；政策全文见[贡献指南](../CONTRIBUTING.md#ai-辅助贡献政策温和披露制)。

行为准则：对事不对人；技术分歧以契约、公开文档与代码事实为准；不确定的先问再动手。
