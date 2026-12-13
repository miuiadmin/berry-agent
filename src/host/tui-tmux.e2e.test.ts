/**
 * host — TUI 真环境验收套件（tmux 内层 e2e——2026-09-17 TUI 余量收官批①）。
 *
 * 规范依据：07 §4.1「v1 验证面 = POSIX 终端族——xterm 兼容族 / kitty /
 * tmux（内层）/ wezTerm / iTerm2 / Terminal.app」——tmux 是矩阵明列项，本件
 * 即该条款的可跑闭环：**真终端模拟器在环**（tmux 自持 pty + 屏幕网格模型 +
 * 键盘编码面），判据法 = 终端态可见行（capture-pane 收屏）而非字节流——
 * oracle 快照矩阵的 CI 可跑近似形（GitHub Actions ubuntu 预装 tmux）。
 *
 * 与既有两层验证的分职：MemoryTerminalIO 注入面复现不了「真终端模拟器如何
 * 解释我方写出的序列」（tmux 网格即第二真相源）；E16 python3-pty 进程级
 * 三面（非 TTY 卫兵 / ProcessTerminalIO 真身 / 退出复原字节）驱动的是字节
 * 流——本件改 tmux 形后驱动面 = send-keys 键入（经 tmux 键盘编码→pty→
 * 我方 InputDecoder 全链）、断言面 = 收屏可见行（经我方渲染→pty→tmux 网格
 * 解析全链），两端都在真终端语义里闭环。
 *
 * 基建（循 tui-entry.pty.test.ts E16 律，python3 中继换成 tmux 会话）：
 * - tmux -f /dev/null（免用户 tmux.conf 干扰）+ -L 隔离 socket（独立服务端
 *   实例——不触碰用户既有 tmux 服务）起 detached 会话 100x30；会话命令 =
 *   cd 临时工作区 && env 隔离键 + tsx 起 bin 入口真身 src/host/main.ts
 *   （零参 = TUI 主入口）；退出码经壳层 `printf %s "$?"` 落临时文件（会话
 *   消亡后唯一可读的真退出码载体）；
 * - 驱动：tmux send-keys（-l 字面形驱动中文与命令词——零 IME 组字、
 *   纯 UTF-8 字节；具名键 Enter/Escape 走 tmux 键编码面）；
 * - 断言：tmux capture-pane -p 收可见行轮询（辅以失败现场尾段——诊断面）；
 * - 收口：afterEach 逐会话 kill-session + afterAll kill-server（会话进程
 *   属 tmux 服务端——服务端级兜杀即 E16「无孤儿进程残留」律的本件形）；
 * - 测间会话名唯一（pid + 计数器后缀防串）；tmux 二进制缺席或服务端起不来
 *   （沙箱拦 unix socket 形）describe.skipIf 诚实跳过——不硬闯。
 *
 * 模型凭证无关性（E16 注记同律）：纯 TUI 起跑不发请求（模型标识只是
 * 字符串，resolveModel fail-loud 推迟到 LLM 调用边界）——本锁零凭证可跑。
 *
 * 验收十一面（终端态可见行判据）：
 * 1. 起跑进屏：footer 左右分栏（V-3 注⑦②：左段 = 档位段〔沙箱档短词——
 *    thinking 无锚缩位〕+ 闲态教学提示 `? 快捷键`；右段今日〔当日零耗缩位〕；
 *    模型/会话短 id/⎇ 三段退役——短 id 承接位 = OSC title pane 标题）与
 *    composer 输入行在场；
 * 2. 中文输入：字面中文 send-keys 后编辑器行回显在场（零模型依赖——不提交）；
 * 3. /help 副屏：命令册标题行呈现 → q 收屏回主屏（收屏后 footer 复在场）；
 * 4. /themes 副屏：主题条目行呈现 + esc 收屏；
 * 5. /marketplace 选装副屏（03 §9.6 mp-5）：本地市场源经 CLI 真身入册后
 *    头行（条目/源计数）与条目行（寻址形 name@market）呈现 → q 收屏；
 * 6. resize：resize-window 100→120 后 repaint 完整（composer 输入行重绘在场 +
 *    footer 仍在场 + › 行唯一无残行——V-0 注③ 框退役后无满宽边框可量宽）；
 *    变高形（R19 之一即刻固定区重画真终端回归锁）：30→36 行后收敛态
 *    composer/footer 恰一枚（即刻路落新位 + 75ms 权威重建清旧位）；
 * 7. /exit：干净退出（会话消亡 + 壳层落盘退出码 0——send-keys /exit Enter 形）；
 * 8. /thinking 副屏（会话档位切换面批 F1）：头行（◆ 思考档位 · 七档计数）
 *    与尾档条目行呈现 → end+enter 选定 max → footer 行右段回执
 *    「思考档位：max（下一轮对话起生效…）」+ 副屏收屏回主屏（首跑曾抓
 *    end 键 tmux 内层死键真缺陷——TILDE_KEYS 补 4: 'end' 已修，end 消费在环）；
 * 9. /sandbox 副屏（会话档位切换面批 F2 同构）：头行（◆ 沙箱档位 · 三档
 *    计数）与 danger 档条目行呈现 → end+enter 选定 danger → footer 行右段
 *    回执「沙箱档位：danger（即刻生效…）」+ 副屏收屏回主屏；
 * 10. /rename 改名（2026-09-30 人面改名批）：带参直通回执行（已改名+新名）
 *     + /sessions 切换器清单显式题呈现（零消息会话 stage 待落题路真链）
 *     → q 收屏回主屏。
 * 11. /resume 续接（2026-09-30 会话管理命令批批2）：跨进程预置历史行（TUI
 *     起跑前 seed——开库不并发）→ 带参直通回执行（已续接）+ OSC title 短 id
 *     翻位（focus 权威路；V-3 注⑦② footer 短 id 段退役后的承接面——tmux
 *     pane_title 可锚）+ /sessions 清单历史行在场带 ● 活跃位（切焦即
 *     活跃投影；零消息自开会话无行不现——既有两面）→ q 收屏回主屏。
 * 12. /rewind 无参选择器（2026-09-30 会话管理命令批批3）：跨进程预置 manifest
 *     （workspaceRoot 归一同源）→ 无参进屏（标题 ◆ 回退点 · 1 个 + manifestLine
 *     成品行）→ esc 收屏回主屏。restore 全链不进 e2e（破坏性操作不彩排）。
 *
 * 本件属**新验收面**：首跑绿 = 锁在；首跑红 = 抓到真缺陷（停手报告不擅修）。
 */
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

/* ---------------- tmux 基建（件内自持——立项档①「tmux 命令封装辅助函数件内自持」） ---------------- */

/** 仓内 tsx CLI（src/host → 上两级 = 仓根——会话内以 tsx 转译真源码形态起跑，E16 同源） */
const TSX_CLI = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
/** bin 入口真身（零参 = TUI 主入口——parseCli → 非 TTY 卫兵 → runTuiEntry 全链，E16 同源） */
const MAIN_TS = fileURLToPath(new URL('./main.ts', import.meta.url));

/**
 * 隔离 socket 名（每测试进程一枚独立 tmux 服务端——不触碰用户既有服务；
 * afterAll kill-server 兜杀即「无孤儿进程」律的服务端级收口）。
 */
const SOCK = `berry-e2e-${process.pid}`;

/** 起跑几何（验收面 5 将 100 宽 resize 到 120——宽度可观察地驱动 repaint） */
const GEOM_W = 100;
const GEOM_H = 30;

/**
 * footer 模型段锚（BERRY_AGENT_MODEL 注入确定值）：V-4 注⑪② 模型短名回迁
 * 行1 仪表栈（id 尾段——全形归 /status）——本常量为**回迁锁**消费（行1
 * toContain 断言段回迁不回退）。
 */
const MODEL_ID = 'dummy/tui-tmux-e2e';
const MODEL_SHORT = 'tui-tmux-e2e';

/** tmux 调用统一前参（-f /dev/null 只在服务端首起生效——重复传无害） */
function tmuxArgs(args: readonly string[]): string[] {
  return ['-L', SOCK, '-f', '/dev/null', ...args];
}

/** 单次 tmux 客户端调用（同步短命令——15s 帽防挂；utf8 编码面窄化返回型） */
function tmux(args: readonly string[]): SpawnSyncReturns<string> {
  return spawnSync('tmux', tmuxArgs(args), { encoding: 'utf8', timeout: 15_000 });
}

/**
 * spawnSync 成功判据（2026-12-11 tmux 换代竞速役定谳）：**超时形 status 可为 0**
 * （error: ETIMEDOUT + 空 stdout + status 0 实测——重载下 tmux 客户端超 15s 帽
 * 即此形）——判成功必须兼查 `error === undefined`，否则空 stdout 被当成功捕获。
 */
function spawnOk(result: SpawnSyncReturns<string>): boolean {
  return result.error === undefined && result.status === 0;
}

/**
 * 服务端 pid 稳态捕获（重试形——重载下单发可超时）：至多 3 发、发间 250ms
 * **同步退避**（Atomics.wait 阻塞本 worker 定时器与 hook 回调——非事件循环
 * 让位；本文件无并发用例、串行轨内安全）；成功判据 = spawnOk ∧ stdout
 * 非空（status 0 + 空输出形不设基线——空白不是合法 pid，冷读清偿：修前
 * spawnOk 即返、空串仍可成基线假红复发位）；3 发皆败返 undefined（调用方按
 * 「本套件不设基线 / 锁缺席」处置）。本形为 pid 单代结构锁专用——其余 tmux
 * 调用位维持既有直接调用（失败即各断言位自红，无假成功面）。
 */
function captureServerPid(session: string): string | undefined {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    const pid = tmux(['display-message', '-p', '-t', session, '#{pid}']);
    if (spawnOk(pid) && (pid.stdout ?? '').trim() !== '') return (pid.stdout ?? '').trim();
  }
  return undefined;
}

/** tmux 二进制在场探针（缺席 = 非 POSIX tmux 环境，诚实跳过） */
function hasTmuxBinary(): boolean {
  return spawnSync('tmux', ['-V'], { stdio: 'ignore', timeout: 10_000 }).status === 0;
}

/**
 * tmux 服务端可起探针（沙箱拦 unix socket 形在此现形——一次探测全程缓存）。
 *
 * 探针会话 = **keeper 保活会话**（tmux flake 根因役 wf_9ceaaab6-3ff 结构修）：
 * 根因（签名②「server exited unexpectedly」定谳）——套件曾把服务端生命周期
 * 悬空给 exit-empty 惯性（每测恰一会话挂共享 socket、afterEach kill-session
 * 后会话数归零即服务端自灭并 unlink socket），全套件 ~10 个零会话边界皆是无
 * 保活竞速位；CI 重载（vitest forks 文件级并行打满核）把停机窗从 µs 拉宽到
 * 测间 gap 尺度，下一测 new-session 客户端 connect 进垂死服务端的 accept
 * backlog、服务端退出收 EOF → tmux 内建「server exited unexpectedly」→
 * startTuiSession 抛出（9ms 瞬死形；本地 SIGSTOP+kill 实验复现同串实证）。
 * 修法 = 结构修非遮蔽：探针成功即留一枚长睡会话（会话数全程 ≥1 ⇒ 服务端整套
 * 件单代、只在 afterAll kill-server 死一次且死后无人再用）——全部死亡/重生
 * 边界一次消失。keeper 不登记 liveSessions（afterEach 不杀它）；afterAll
 * kill-server 天然兜杀——「无孤儿进程」律不变。
 */
let tmuxUsable: boolean | undefined;
/** keeper 会话名（保活占位——见 hasUsableTmux 头注；测间不杀、afterAll 随服务端兜杀） */
const KEEPER = `${SOCK}-keeper`;
function hasUsableTmux(): boolean {
  if (tmuxUsable === undefined) {
    tmuxUsable =
      hasTmuxBinary() && tmux(['new-session', '-d', '-x', '20', '-y', '5', '-s', KEEPER, 'sleep 3600']).status === 0;
  }
  return tmuxUsable;
}

/** 临时目录（realpath 防 macOS /var 符号链——E16 同律） */
function makeTmpDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(realpathSync(tmpdir()), prefix)));
}

/** 定睡（轮询间隔） */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 起跑就绪轮询帽（tsx 转译 + 全栈 boot——E16 用 60s，本件独立会话同量级放宽） */
const STARTUP_TIMEOUT_MS = 45_000;
/** 副屏开/收等屏面跃迁轮询帽 */
const STEP_TIMEOUT_MS = 10_000;
/**
 * esc 腿收屏等待专用宽帽（按需调宽——不动 STEP_TIMEOUT_MS 全局值）。
 *
 * 归因史（两 run 同一引擎根，前笔「CI 慢机 CPU 饿死窗」系误诊已勘正）：
 * run 35182004390（test ubuntu）10s 帽红、调宽至 25s 后 run 35206555674
 * （release-drill）同用例仍红且面板稳态未收——帽打满证明非时间问题。真根
 * = lone-ESC 挂起窗内 tmux 迟到的 DA1 应答（`\x1b[?1;2;4c`——副屏进屏
 * ENTER_COMMON 探测哨兵的回声，恒 ESC 起头）与用户 ESC 撞窗：旧「ESC ESC
 * = alt+Escape」配对把退出键吞成带修饰形（面板 isPlainKey 键面永不匹配
 * ——任何帽都红），应答残段 `[?1;2;4c` 走 text 渲染进屏（CI 失败 dump
 * 实见该字面量）。同基底 dependabot run 35182142621 绿 = 负载时序未撞窗。
 * 修法 = input.ts 迟答防御律（07 §4 件 4 规范先行批——修前红五例在
 * input.test.ts「迟答防御律」节〔含本用例同序 CI 实红形〕+ engine.test.ts
 * 引擎级孤儿形锁）。25s 帽保留作防御余量：引擎修后永久停滞形消灭，帽只
 * 兜真实 CI 慢跃迁（esc 腿含 settle 判定窗回合、仍是最重跃迁）；真回归
 * 在任何帽下都红——不遮蔽。STEP_TIMEOUT_MS 其余消费点实测离帽远
 * （resize 2238ms / exit 2440ms 量级）且无红史，维持 10s 不动。
 * 最坏叠加（startup 45s + 进屏 10s + 收屏 25s = 80.3s）仍在用例级 90s 帽内。
 *
 * 归因勘正（tmux flake 根因役 wf_9ceaaab6-3ff——2026-09-29）：①的 CI 级
 * 归因**未闭合**——上段「失败 dump 实见该字面量」判别法已被四份干净 dump
 * 证伪（25s 窗内 capture 持续回完整健康面板 = 服务端/会话/网格存活铁证，
 * ①是 TUI 进程侧输入链路事件、与②不同根）；①最后一现 09-20、迟答防御律
 * 落 09-21，此后零复发——「修复生效」与「环境窗关闭」双解并存不可归因
 * （同窗 15+ 笔同路径弹幕 confound）。勿登记为①的「三现之修」。真身候选
 * 收窄至：环境级停摆（统计缺口在）/投递侧丢失/未排除代码角——已挂超时
 * 仪表化（flakeDiagnostics：CPU 对拍 + capture 退出码 + 屏动复采），等
 * 一次复发在三族间一锤定音；ci.yml 夜间 flaky-probe 腿为天然观测面。
 */
const ESC_DISMISS_TIMEOUT_MS = 25_000;
/** 退出收口轮询帽（优雅退出序含排空/复原——E16 同值 30s） */
const EXIT_TIMEOUT_MS = 30_000;

/** 会话句柄（退出码文件 = 壳层落盘——会话消亡后唯一可读的退出码载体） */
interface TmuxSession {
  readonly name: string;
  readonly dataDir: string;
  readonly wsDir: string;
  readonly exitFile: string;
}

/** 活体会话登记簿（afterEach 逐名兜杀——失败路径不留活会话挂服务端；keeper 不入册） */
const liveSessions: string[] = [];
afterEach(() => {
  for (const name of liveSessions.splice(0)) {
    tmux(['kill-session', '-t', name]); // 会话亡/服务端亡形失败皆无害
  }
  // keeper 在场锁（防回退腿——tmux flake 根因役）：keeper 测间被杀/缺席即红，
  // 防日后把它误登记进 liveSessions 或探针退回 `true` 即死形（任一发生 =
  // 服务端换代竞速回潮）。修前红不可由本锁单独观察（修前无 keeper 概念），
  // 修前红由下方 afterAll pid 结构锁承载。
  if (tmuxUsable === true) {
    expect(tmux(['has-session', '-t', KEEPER]).status, 'keeper 保活会话测间缺席（服务端换代竞速回潮）').toBe(0);
  }
});
/** 服务端 pid 单代结构锁（tmux flake 根因役——修前红承载件）：首测记档、
 * afterAll 对拍——修前（无 keeper）每 afterEach 边界服务端必死重生，pid 跨测
 * 必变 = 必红；修后 keeper 保活单代恒绿。兼防外部杀服务端（OOM 等）。 */
let serverPid: string | undefined;
// 90s 帽（二轮冷读勘正：重试捕获最坏 3×15s + 2×250ms ≈ 45.5s，叠加 finally
// 里 kill-server 单发 15s 帽 = 名义 60.5s——60s 帽恰卡名义上限零余量，抬至
// 90s 留调度余量；「断言红后 kill-server 仍必达」由 finally 承载〔发起必达
// ≠ 兜杀必成——kill-server 自身超时形由 15s 帽诚实收口〕）
afterAll(() => {
  try {
    if (serverPid !== undefined) {
      // 对拍位（换代竞速役）：重试捕获；耗尽按锁缺席处置（分名报错——重载形 ≠ 换代形）
      const pidNow = captureServerPid(KEEPER);
      expect(pidNow, 'keeper 对拍捕获失败（三发皆败——重载形，非服务端换代）').toBeDefined();
      expect(pidNow, '服务端跨测换代（exit-empty 自灭竞速复发——keeper 保活失效）').toBe(serverPid);
    }
  } finally {
    // 服务端级兜杀：pane 内 TUI 进程与 keeper 随服务端终结（无孤儿律）——
    // 断言抛错后仍必达（冷读清偿：修前红跑后跳过本行、keeper 可留孤）
    tmux(['kill-server']);
  }
}, 60_000);

/** 测间会话名唯一计数器（pid + 计数后缀防串——立项档①条款） */
let sessionCounter = 0;

/**
 * 起 TUI 真身 tmux 会话：cd 临时工作区 + env 隔离键（数据目录/日志静默/
 * 确定模型标识/TERM 色域档钉定）+ tsx 起 bin 入口；壳层在其退出后把真退出码
 * printf 落临时文件（不用 exec 替换壳——替换后无壳可落码）。
 *
 * env 隔离五键（E16 同族 + 模型确定值）：
 * - BERRY_AGENT_DATA_DIR → 新临时数据目录（防污染真数据 + 单活跃机锁免撞）；
 * - BERRY_AGENT_LOG_LEVEL=silent（日志不入 pane——日志行会污染收屏判据面）；
 * - BERRY_AGENT_MODEL → 模型标识确定值（凭证无关——纯字符串标识；footer 模型
 *   段已随 V-3 注⑦② 退役，本键今用于首面退役锁 not.toContain 断言）；
 * - BERRY_AGENT_SKIP_UPDATE_CHECK=1（启动版本检查关断——e2e 零网络律，
 *   07 §8.5 第 6 条）；
 * - TERM=xterm-256color + 解除 COLORTERM（色域档裁定确定性——不赌宿主环境）。
 */
function startTuiSession(dirs?: { dataDir: string; wsDir: string }): TmuxSession {
  const name = `${SOCK}-s${++sessionCounter}`;
  // 可选目录复用（/resume 腿——预置历史行须在 TUI 开库前落库，目录提前造好
  // 由调用方 seed 后再起 TUI，避开「预置脚本开库 vs TUI 开库」同库竞窗）
  const dataDir = dirs?.dataDir ?? makeTmpDir('tui-tmux-data-');
  const wsDir = dirs?.wsDir ?? makeTmpDir('tui-tmux-ws-');
  const exitFile = join(makeTmpDir('tui-tmux-meta-'), 'exit-code');
  // 壳层编舞：cd 工作区 → 起真身 → 落退出码。$? 即真身退出码（env 命令的
  // 子进程退出码透传——cd 失败形 $? 为 cd 的 1，同样非 0 可判）。
  const command =
    // BERRY_AGENT_DB_PATH 剥除（tier-2 恒赢——paths.ts 非空即压过 DATA_DIR 锚定）：pane 壳层
    // 血统 = vitest env → 自起 tmux 服务端 → 合并 env，本地 shell 导出残值会一路透传、TUI
    // 开错库（轻则 /resume 两腿分家 flaky、重则对被劫持真库跑 schema 迁移）——seed 位
    // （BERRY_AGENT_DB_PATH: ''）与 tui-entry.pty / sigterm-e2e / kill-recovery 四件同防御形，
    // 本 pane TUI 真身位 2026-11-10 补齐批漏补、当批 workflow 对抗验证补上；另剥除
    // BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT 防宿主环境污染 inline 腿
    `cd '${wsDir}' && env -u COLORTERM -u BERRY_AGENT_DB_PATH -u BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT BERRY_AGENT_DATA_DIR='${dataDir}' ` +
    `BERRY_AGENT_LOG_LEVEL=silent BERRY_AGENT_MODEL='${MODEL_ID}' BERRY_AGENT_SKIP_UPDATE_CHECK=1 ` +
    // 模型凭证态 env 键 fixture（ob-2——tmux 真窗满足键源在场律，空数据目录
    // 无凭证会让启动引导面板拦住主屏卡死本 e2e；dummy provider 走一般律键）
    `DUMMY_API_KEY='e2e-ready' ` +
    `TERM=xterm-256color ` +
    `'${process.execPath}' '${TSX_CLI}' '${MAIN_TS}'; printf %s "$?" > '${exitFile}'`;
  const created = tmux(['new-session', '-d', '-x', String(GEOM_W), '-y', String(GEOM_H), '-s', name, command]);
  if (created.status !== 0) {
    throw new Error(`tmux new-session 失败（status=${created.status}）：${created.stderr ?? ''}`);
  }
  // 单代结构锁前半：首测记档服务端 pid（display-message '#{pid}' = 服务端 pid
  // 非会话/pane pid——afterAll 位对拍断言跨测不变）
  if (serverPid === undefined) {
    // 重试捕获（换代竞速役）：单发 ETIMEDOUT 形 status 亦 0——旧守卫把空串
    // 记成基线、afterAll 对拍必假红（「keeper 保活失效」文案误导两轮排查）
    serverPid = captureServerPid(name);
  }
  liveSessions.push(name);
  return { name, dataDir, wsDir, exitFile };
}

/**
 * 预置在库历史行（/resume 腿 rig——2026-09-30 会话管理命令批批2）：独立
 * 子进程（tsx 转译真源码）向同 dataDir 库直写一行零事件会话（registerSession
 * Row 预落面——行在库即合法续接目标，与 /sessions 清单读面同源）。调用序 =
 * TUI 起跑**前**（目录提前造好经 startTuiSession(dirs) 复用——预置开库与
 * TUI 开库不并发，同库竞窗结构性关死）。
 */
function seedHistoryRow(dataDir: string, workspaceRoot: string, id: string, title: string): void {
  const scriptPath = join(makeTmpDir('tui-tmux-seed-'), 'seed.mts');
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  // argv 传参（repoRoot/dataDir/workspaceRoot/id/title——零模板插值零转义面；
  // 序与脚本读取位严格对齐：argv[4]=id、argv[5]=workspaceRoot——首跑曾序倒
  // 置把 workspaceRoot 写成行 id，回执 warn 会话不存在（库行实证归因）
  writeFileSync(
    scriptPath,
    [
      `const root = process.argv[2];`,
      `const { Persistence } = await import(root + '/src/persist/index.js');`,
      `const { HOST_MIGRATION_TAIL } = await import(root + '/src/host/runtime.js');`,
      `const persistence = Persistence.open({ dataDir: process.argv[3], migrations: HOST_MIGRATION_TAIL });`,
      `try {`,
      `  persistence.store.registerSessionRow(process.argv[4], {`,
      `    origin: 'conversation', parentId: undefined, seedLength: 0,`,
      `    workspaceRoot: process.argv[5], title: process.argv[6],`,
      `  });`,
      `} finally {`,
      `  await persistence.close();`,
      `}`,
    ].join('\n'),
  );
  const seeded = spawnSync(process.execPath, [TSX_CLI, scriptPath, repoRoot, dataDir, id, workspaceRoot, title], {
    encoding: 'utf8',
    timeout: 60_000,
    // 库路径梯子（05 §6.7——76 轮批注勘正：原引 §6.6 系伪引，梯子与锚定律
    // 在 §6.7、§6.6 是单活跃机/L2 条款）：seed 脚本裸 Persistence.open 不传
    // dbPath——该面 dataDir 不锚定库路径（锚定位在宿主装配根/CLI 入口的
    // resolveDatabasePathIn），库文件走 env 梯子（resolveDatabasePath 读
    // env）。子进程 env 注入 BERRY_AGENT_DATA_DIR 与 TUI 进程同一梯子
    // （首跑曾因缺此键把行误写测试钉扎库——真缺陷实证；另 vitest setup 钉扎
    // DATA_DIR 到 berry-agent-test-* 临时根，不覆盖会继承钉扎值写错库）。
    // BERRY_AGENT_DB_PATH 空串防御：tier-2 恒赢（persist/paths.ts——空串按
    // 未设论），宿主残值会劫持子库定位——tui-entry.pty / sigterm-e2e /
    // kill-recovery 三件同防御形，本件 2026-11-10 集成批对齐补齐
    env: { ...process.env, BERRY_AGENT_DATA_DIR: dataDir, BERRY_AGENT_DB_PATH: '' },
  });
  expect(seeded.status, `历史行预置失败：${seeded.stderr ?? ''}`).toBe(0);
}

/**
 * 预置含 markdown 链接的 assistant 定稿消息（R105 tmux 目标外显锁 rig——2026-12-03
 * TUI 对标 Codex 批 Wave 4 渲染泳道）：独立子进程向同 dataDir 库登记会话行 + 直写
 * 一条 `assistant/message` 持久化事件（载荷 = assistant 文本块，与 session 日志
 * 定稿事件同形——投影路 derive 冲刷为 assistant 消息）。调用序 = TUI 起跑**前**（seedHistoryRow 同律——避开同库竞窗）。/resume 后
 * 投影路以定稿 MarkdownDoc 渲染该消息——链接呈现档取进程级槽（tmux 在场 =
 * WithDestination）。
 */
function seedAssistantLinkMessage(
  dataDir: string,
  workspaceRoot: string,
  id: string,
  title: string,
  text: string,
): void {
  const scriptPath = join(makeTmpDir('tui-tmux-seed-link-'), 'seed-link.mts');
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  // argv 传参（零模板插值零转义面——seedHistoryRow 同律）
  writeFileSync(
    scriptPath,
    [
      `const root = process.argv[2];`,
      `const { Persistence } = await import(root + '/src/persist/index.js');`,
      `const { HOST_MIGRATION_TAIL } = await import(root + '/src/host/runtime.js');`,
      `const persistence = Persistence.open({ dataDir: process.argv[3], migrations: HOST_MIGRATION_TAIL });`,
      `const id = process.argv[4];`,
      `const registration = {`,
      `  origin: 'conversation', parentId: undefined, seedLength: 0,`,
      `  workspaceRoot: process.argv[5], title: process.argv[6],`,
      `};`,
      `const now = Date.now();`,
      `try {`,
      `  persistence.store.registerSessionRow(id, registration);`,
      `  persistence.store.writeEventSingle({`,
      `    sessionId: id,`,
      `    registration,`,
      `    event: {`,
      `      type: 'assistant/message', seq: 0, time: now,`,
      `      data: { content: [{ type: 'text', text: process.argv[7] }],`,
      `        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 }, stopReason: 'stop' },`,
      `    },`,
      `  });`,
      `} finally {`,
      `  await persistence.close();`,
      `}`,
    ].join('\n'),
  );
  const seeded = spawnSync(process.execPath, [TSX_CLI, scriptPath, repoRoot, dataDir, id, workspaceRoot, title, text], {
    encoding: 'utf8',
    timeout: 60_000,
    // 库路径梯子与 BERRY_AGENT_DB_PATH 空串防御——seedHistoryRow 同形
    env: { ...process.env, BERRY_AGENT_DATA_DIR: dataDir, BERRY_AGENT_DB_PATH: '' },
  });
  expect(seeded.status, `assistant 链接消息预置失败：${seeded.stderr ?? ''}`).toBe(0);
}

/**
 * 预置回退点 manifest（/rewind 腿 rig——2026-09-30 会话管理命令批批3）：独立
 * 子进程（tsx 转译真源码）经 openCheckpointStore.saveManifest 直写一条零文件
 * manifest。workspaceRoot 在 seed 内经 canonicalWorkspaceRoot 归一——与 TUI
 * 侧启动会话锚（tui-entry canonicalWorkspaceRoot 同源）等值，/rewind 无参
 * 选择器的按工作区滤才命中。files: [] 合法形（manifestLine 渲染「0 文件」
 * ——e2e 只锁开屏面不进 preview/restore）。
 */
function seedRewindManifest(dataDir: string, wsDir: string, id: string, trigger: 'mutation' | 'pre-rewind'): void {
  const scriptPath = join(makeTmpDir('tui-tmux-seed-'), 'seed-rewind.mts');
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  // argv 传参（repoRoot/dataDir/wsDir/id/trigger——零模板插值零转义面）
  writeFileSync(
    scriptPath,
    [
      `const root = process.argv[2];`,
      `const { openCheckpointStore } = await import(root + '/plugins/checkpoint/index.js');`,
      `const { canonicalWorkspaceRoot } = await import(root + '/src/context/index.js');`,
      `const store = openCheckpointStore(process.argv[3]);`,
      `await store.saveManifest({`,
      `  id: process.argv[5], sessionId: 'e2e-seed', boundarySeq: -1,`,
      `  workspaceRoot: canonicalWorkspaceRoot(process.argv[4]),`,
      `  capturedAt: 1_700_000_000_000, trigger: process.argv[6], files: [],`,
      `});`,
    ].join('\n'),
  );
  const seeded = spawnSync(process.execPath, [TSX_CLI, scriptPath, repoRoot, dataDir, wsDir, id, trigger], {
    encoding: 'utf8',
    timeout: 60_000,
    // 库路径梯子同 seedHistoryRow（05 §6.7——env 注入 BERRY_AGENT_DATA_DIR 与 TUI 同梯）
    env: { ...process.env, BERRY_AGENT_DATA_DIR: dataDir },
  });
  expect(seeded.status, `回退点预置失败：${seeded.stderr ?? ''}`).toBe(0);
}

/** 收屏（capture-pane -p 可见行——会话亡/瞬时不可得形返回空串，调用方按缺席判） */
function capture(session: string): string {
  const cap = tmux(['capture-pane', '-p', '-t', session]);
  return cap.status === 0 ? (cap.stdout ?? '') : '';
}

/** 收屏行集（判据面 = 终端态可见行非字节流） */
function captureLines(session: string): string[] {
  return capture(session).split('\n');
}

/**
 * pane 标题读取（OSC 0 写入面——tmux 跟踪 pane_title；V-3 注⑦② footer 短 id
 * 段退役后的切焦可见承接位：基线 `berry-agent <版本>`、点缀 `· <短 id>`）。
 */
function paneTitle(session: string): string {
  const res = tmux(['display-message', '-p', '-t', session, '#{pane_title}']);
  return res.status === 0 ? (res.stdout ?? '').trim() : '';
}

/**
 * 超时现场仪表化（tmux flake 根因役——签名①「ESC 收屏 25s 超时」归因未闭合，
 * 下次复发一锤定音用）：只动诊断面、超时路径 only、零常态污染。
 *
 * 三路证据并入超时消息：
 * 1. TUI 进程 CPU 对拍——pane_pid 是壳层 sh，真身（env exec 形）为其子进程，
 *    pgrep -P 顺藤取真身 pid 后 2s 双采样 CPU 时间/状态：增量≈0 且进程活着
 *    ⇒ 事件循环超时窗内未运转（环境级停摆说）；CPU 前进而屏冻 ⇒ 代码角
 *    （届时按「修前必红」在 input/engine 层造确定性锁——排除链已收窄候选面）。
 * 2. capture-pane 退出码——capture() 吞错返 ''（会话亡/服务端扰动会伪装成
 *    谓词永假超时），此处显式补报收伪装通道（W-2 的仪表化面）。
 * 3. 屏动复采——2s 后复收一屏对拍：不动 ⇒ 面板冻结；动 ⇒ 慢跃迁非死停。
 * 全程 try/catch 守卫（仪表化失败返占位串，不吞原始超时证据不炸自身）。
 */
async function flakeDiagnostics(session: string): Promise<string> {
  try {
    const parts: string[] = [];
    const cap1 = tmux(['capture-pane', '-p', '-t', session]);
    parts.push(`诊断·capture 退出码=${cap1.status}`);
    // pane_pid = 壳层 sh；真身 = sh 的子进程（env exec node——不 fork 换身）
    const shellPid = (tmux(['list-panes', '-t', session, '-F', '#{pane_pid}']).stdout ?? '').split('\n')[0]?.trim();
    const tuiPid =
      shellPid !== undefined && shellPid !== ''
        ? (spawnSync('pgrep', ['-P', shellPid], { encoding: 'utf8' }).stdout ?? '').split('\n')[0]?.trim()
        : undefined;
    if (tuiPid !== undefined && tuiPid !== '') {
      const cpu1 = spawnSync('ps', ['-o', 'time=', '-o', 'stat=', '-p', tuiPid], { encoding: 'utf8' });
      await sleep(2_000);
      const cpu2 = spawnSync('ps', ['-o', 'time=', '-o', 'stat=', '-p', tuiPid], { encoding: 'utf8' });
      const cap2 = tmux(['capture-pane', '-p', '-t', session]);
      parts.push(
        `诊断·TUI pid=${tuiPid} CPU「${(cpu1.stdout ?? '?').trim()}」→2s→「${(cpu2.stdout ?? '?').trim()}」`,
        `诊断·2s 屏动=${cap1.stdout !== cap2.stdout ? '有（慢跃迁——帽可能不够宽）' : '无（面板冻结——停摆/循环死候选）'}`,
      );
    } else {
      parts.push(`诊断·TUI 进程不可得（shell=${shellPid ?? '?'} 无子——真身已退出，查退出码文件判因）`);
    }
    return `\n${parts.join('\n')}`;
  } catch {
    return '\n诊断·仪表化自身异常（不影响原始超时证据）';
  }
}

/** 通用收屏轮询：判词转真或超时抛错（含现场可见屏尾段——诊断面） */
async function waitForScreen(
  what: string,
  timeoutMs: number,
  session: string,
  pred: (lines: string[]) => boolean,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (pred(captureLines(session))) return;
    if (Date.now() > deadline) {
      throw new Error(
        `等待超时（${what}，${timeoutMs}ms）——当前可见屏尾段：\n${capture(session).slice(-1500)}${await flakeDiagnostics(session)}`,
      );
    }
    await sleep(200);
  }
}

/** 字面键入（-l 形：中文与命令词按 UTF-8 字节直送——零 IME 组字零 tmux 键名解释） */
function sendLiteral(session: string, text: string): void {
  const sent = tmux(['send-keys', '-t', session, '-l', '--', text]);
  expect(sent.status, `send-keys -l 失败：${sent.stderr ?? ''}`).toBe(0);
}

/** 具名键（Enter/Escape/q 等——经 tmux 键编码面 → pty → 我方 InputDecoder） */
function sendKey(session: string, key: string): void {
  const sent = tmux(['send-keys', '-t', session, key]);
  expect(sent.status, `send-keys ${key} 失败：${sent.stderr ?? ''}`).toBe(0);
}

/* ---------------- 判据锚（呈现形单源：锚字符串与实装呈现同文） ---------------- */

/**
 * footer 常驻行锚（V-4 注⑪ 三行栈形）：行2 = 环境栈（目录短名 · 短 id ·
 * [⎇] · 沙箱原词——基线 workspace-write）+ ` · ` + 闲态教学提示 `? 快捷键`
 * （dim 样式在 capture-pane 纯文本面不可见——按字面锚）；⎇ 缺席（e2e 工作区
 * = 临时目录非 git 库）。行1 仪表栈与行3 任务面板各另锚。
 */
function isFooterLine(line: string): boolean {
  return line.includes('工作区写') && line.includes(' · ') && line.includes('? 快捷键');
}

/** composer 输入行（V-0 注③ 框退役——`›` 提示符形；R-6 起跑空稿显占位符「输入消息…」——两形皆收） */
const isComposerLine = (line: string): boolean => /^›( 输入消息…)?\s*$/.test(line);

/** 起跑就绪判据：footer 分栏左段在场（档位段 + 教学提示）+ composer 输入行在场 */
function isStartupScreen(lines: string[]): boolean {
  return lines.some(isFooterLine) && lines.some(isComposerLine);
}

/** 起跑就绪等待（六面共用的就绪门——就绪后键盘管线已挂接 raw 态） */
async function waitForStartup(session: string): Promise<void> {
  await waitForScreen('TUI 起跑进屏（footer + composer 输入行）', STARTUP_TIMEOUT_MS, session, isStartupScreen);
  // 输入稳定窗：就绪判据以收屏为准，但 send-keys 与首帧渲染有毫秒级竞窗——
  // 留 300ms 让固定区差分落定（E16 输入稳定窗同律）
  await sleep(300);
}

/** 会话消亡轮询（has-session 非零 = 会话已亡——remain-on-exit 缺省形态） */
async function waitForSessionGone(session: string): Promise<void> {
  const deadline = Date.now() + EXIT_TIMEOUT_MS;
  for (;;) {
    if (tmux(['has-session', '-t', session]).status !== 0) return;
    if (Date.now() > deadline) {
      throw new Error(`会话 ${EXIT_TIMEOUT_MS}ms 未消亡——当前可见屏尾段：\n${capture(session).slice(-1500)}`);
    }
    await sleep(200);
  }
}

/** 壳层退出码落盘轮询 + 读取（会话消亡与文件落盘有毫秒级先后——短帽轮询等文件） */
async function readExitCode(session: TmuxSession): Promise<string> {
  const deadline = Date.now() + 5_000;
  while (!existsSync(session.exitFile)) {
    if (Date.now() > deadline) throw new Error(`退出码文件 5s 未落盘：${session.exitFile}`);
    await sleep(100);
  }
  return readFileSync(session.exitFile, 'utf8');
}

/* ---------------- 验收十一面 ---------------- */

/* ---------------- owned 面（屏幕模型 B6——tui-screen 设计稿 §7.3 判据二 / §9.5） ---------------- */

/**
 * owned 入口脚本（临时目录 .mts）：以 `transcriptMode: 'owned'` 调 `runTuiEntry` 真身 + 产线
 * 信号 / 崩溃编舞（`attachRuntime` 同 bin 入口）；flags = 零参 TUI 形。B10 落码前 owned 只有
 * 装配注入点（无 env / settings 接线）——e2e 以脚本注入消解结果，与将来 `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT=1`
 * 殊途同归。
 */
const OWNED_TMUX_SCRIPT = [
  `const root = process.argv[2];`,
  `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
  `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
  `const code = await runTuiEntry({`,
  `  flags: { noPlugins: false, debug: false },`,
  `  version: 'e2e-owned',`,
  `  transcriptMode: 'owned',`,
  `  onRuntime: attachRuntime,`,
  `});`,
  `process.exit(code);`,
].join('\n');

/** tsx loader（`node --import` 入口——同进程转译真源码；tmux 面不用 tsx CLI 包装层） */
const TSX_LOADER = fileURLToPath(new URL('../../node_modules/tsx/dist/loader.mjs', import.meta.url));
/** 仓根（owned 入口脚本动态导入真源码的锚） */
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** 启动前 shell 标记行（owned 退场后 1049 复原——主屏内容完整可读的结构判据锚） */
const SHELL_MARK = 'BERRY-E2E-MARK-BEFORE-TUI';

/**
 * 起 owned TUI tmux 会话（既有 harness 两处改动在此新建专用函数——现有 inline 面零触）：
 * ① 启动前先打印标记行（主屏内容）；② TUI 退出后 pane 保活（`sleep`）——退出后仍可 capture。
 */
function startTuiSessionOwned(): TmuxSession {
  const name = `${SOCK}-owned${++sessionCounter}`;
  const dataDir = makeTmpDir('tui-tmux-owned-data-');
  const wsDir = makeTmpDir('tui-tmux-owned-ws-');
  const exitFile = join(makeTmpDir('tui-tmux-owned-meta-'), 'exit-code');
  const scriptPath = join(makeTmpDir('tui-tmux-owned-script-'), 'owned-entry.mts');
  writeFileSync(scriptPath, OWNED_TMUX_SCRIPT);
  const command =
    `printf '%s\r\n' '${SHELL_MARK}'; ` +
    `cd '${wsDir}' && env -u COLORTERM -u BERRY_AGENT_DB_PATH BERRY_AGENT_DATA_DIR='${dataDir}' ` +
    `BERRY_AGENT_LOG_LEVEL=silent BERRY_AGENT_MODEL='${MODEL_ID}' BERRY_AGENT_SKIP_UPDATE_CHECK=1 ` +
    `DUMMY_API_KEY='e2e-ready' TERM=xterm-256color ` +
    `'${process.execPath}' --import '${TSX_LOADER}' '${scriptPath}' '${REPO_ROOT}'; ` +
    `printf %s "$?" > '${exitFile}'; sleep 90`;
  const created = tmux(['new-session', '-d', '-x', String(GEOM_W), '-y', String(GEOM_H), '-s', name, command]);
  if (created.status !== 0) {
    throw new Error(`tmux new-session（owned）失败（status=${created.status}）：${created.stderr ?? ''}`);
  }
  if (serverPid === undefined) {
    // 重试捕获（换代竞速役）：单发 ETIMEDOUT 形 status 亦 0——旧守卫把空串
    // 记成基线、afterAll 对拍必假红（「keeper 保活失效」文案误导两轮排查）
    serverPid = captureServerPid(name);
  }
  liveSessions.push(name);
  return { name, dataDir, wsDir, exitFile };
}

/** pane 是否在备屏（tmux `alternate_on`——owned 全程恒 1；同屏换根不抖动） */
function alternateOn(session: string): string {
  const res = tmux(['display-message', '-p', '-t', session, '#{alternate_on}']);
  return res.status === 0 ? (res.stdout ?? '').trim() : '';
}

/** 带滚动史的收屏（`capture-pane -S -`——owned 备屏无 scrollback：应用自管滚动的结构判据） */
function captureWithHistory(session: string): string {
  const cap = tmux(['capture-pane', '-p', '-S', '-', '-t', session]);
  return cap.status === 0 ? (cap.stdout ?? '') : '';
}

describe('TUI tmux owned 面（B6——全屏转录驱动在真终端模拟器内层）', () => {
  it.skipIf(!hasUsableTmux())(
    '首帧几何：头卡 row 1–2 钉顶、空态引导居中、composer 末段 + footer 钉屏底；备屏在场',
    async () => {
      const session = startTuiSessionOwned();
      await waitForScreen('owned 首帧（footer + composer）', STARTUP_TIMEOUT_MS, session.name, (lines) => {
        const footer = lines.some((line) => isFooterLine(line));
        const composer = lines.some((line) => isComposerLine(line));
        return footer && composer;
      });
      const lines = captureLines(session.name);
      // 头卡钉顶（R29 去框平面形：首块自带 1 空行 + `>_ berry-agent (v…)` + model 行 + 目录行——1 基
      // row 2 起即头卡正文；row 1 为头卡自带空行）。注：本 harness 的 MODEL_ID 不在目录 → R175 启动
      // 诊断行「⚠ 当前模型 … 不在目录」紧随头卡（瞬时行落地即收空态引导——引导几何由
      // tui-backend.test「首帧就绪」锁承载，本面不断言引导）
      expect(lines[0]!.trim()).toBe('');
      expect(lines[1]).toContain('>_ berry-agent');
      expect(lines[2]).toContain('model:');
      expect(lines[3]).toContain('/'); // 目录行
      expect(alternateOn(session.name)).toBe('1'); // owned 占 1049 备屏
      // composer 在屏底末段（编辑器呈现 3 行 + 上下垫之内）、footer 三行栈钉最底
      const composerIdx = lines.findIndex((line) => isComposerLine(line) && line.startsWith('›'));
      const footerIdx = lines.findIndex((line) => isFooterLine(line));
      expect(composerIdx).toBeGreaterThan(GEOM_H - 8);
      expect(footerIdx).toBe(GEOM_H - 1); // footer 末行 = 屏底（锚底）
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '内容超一屏后 capture-pane -S - 的 scrollback 为空（应用自管滚动）、composer 仍在屏底；副屏进出 alternate_on 恒 1（同屏换根）',
    async () => {
      const session = startTuiSessionOwned();
      await waitForScreen('owned 首帧', STARTUP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((l) => isFooterLine(l)),
      );
      // 30 条瞬时行（未识别命令 → notify info 行；草稿保留故 ctrl+c 清稿）——超一屏（转录区 ≈ 22 行）
      for (let i = 1; i <= 30; i++) {
        const tag = `nope${String(i).padStart(2, '0')}`;
        sendLiteral(session.name, `/x${tag}`);
        sendKey(session.name, 'Enter');
        await waitForScreen(`瞬时行 ${tag} 落屏`, STEP_TIMEOUT_MS, session.name, (lines) =>
          lines.some((line) => line.includes(tag)),
        );
        sendKey(session.name, 'C-c'); // 清稿（R06 拒 = 草稿保留）
      }
      await sleep(600); // 末次清稿帧与合并帧收敛（两次收屏须同一稳态）
      const visible = captureLines(session.name);
      expect(visible.some((line) => line.includes('xnope30'))).toBe(true); // 尾部贴底随
      expect(visible.some((line) => line.includes('xnope01'))).toBe(false); // 首行已滚出视口
      // 结构判据：备屏无 scrollback——带史的收屏里出现的转录行集合 === 可见屏集合（滚出视口的
      // 行不入 scrollback——应用自管滚动；TUI 进屏前的壳层标记 / 启动动画行属主屏合法前史）
      const history = captureWithHistory(session.name);
      const tagsOf = (text: string): string[] => [...text.matchAll(/xnope\d\d/g)].map((m) => m[0]).sort();
      expect(history).not.toContain('xnope01');
      expect(tagsOf(history)).toEqual(tagsOf(capture(session.name)));
      // composer 仍在屏底
      expect(visible.slice(-8).some((line) => isComposerLine(line) && line.startsWith('›'))).toBe(true);
      expect(visible.some((line) => isFooterLine(line))).toBe(true);
      // 副屏进出零抖动：/help 同屏换根（alternate_on 恒 1）→ q 收屏
      expect(alternateOn(session.name)).toBe('1');
      sendLiteral(session.name, '/help');
      sendKey(session.name, 'Enter');
      await waitForScreen('/help 面板进屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('命令与键位帮助')),
      );
      expect(alternateOn(session.name)).toBe('1');
      sendKey(session.name, 'q');
      await waitForScreen('/help 收屏回 owned 帧', ESC_DISMISS_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => isComposerLine(line) && line.startsWith('›')),
      );
      expect(alternateOn(session.name)).toBe('1');
    },
    180_000,
  );

  it.skipIf(!hasUsableTmux())(
    'resize-window 后重排无残行；退出后 capture 见启动前 shell 标记行完整（1049 复原）',
    async () => {
      const session = startTuiSessionOwned();
      await waitForScreen('owned 首帧', STARTUP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((l) => isFooterLine(l)),
      );
      sendLiteral(session.name, 'zqxv');
      await waitForScreen('草稿入框', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('zqxv')),
      );
      const resized = tmux(['resize-window', '-t', session.name, '-x', '120', '-y', '36']);
      expect(resized.status, `resize-window 失败：${resized.stderr ?? ''}`).toBe(0);
      // 收敛态：36 行屏 + 草稿行（非空稿 → composer 行携草稿、footer 教学提示让位——按沙箱档词锚 footer）
      await waitForScreen('resize 后重排（36 行屏 footer 钉底）', STEP_TIMEOUT_MS, session.name, (lines) => {
        const footer = lines.filter((line) => line.includes('工作区写'));
        return lines.length >= 36 && footer.length === 1 && lines[35]!.includes('工作区写'); // 36 行屏末行（0 基 35）
      });
      await sleep(400); // 75ms 权威重建收敛
      const lines = captureLines(session.name);
      // 残行判据：composer 提示符行恰一枚（携草稿形 `› zqxv`）、草稿恰一处、footer 恰一枚（旧位无残留）
      expect(lines.filter((line) => line.startsWith('›')).length).toBe(1);
      expect(lines.filter((line) => line.includes('zqxv')).length).toBe(1);
      expect(lines.filter((line) => line.includes('工作区写')).length).toBe(1);
      expect(alternateOn(session.name)).toBe('1');
      // 退出：备屏退场 → 主屏复原——启动前 shell 标记行完整可读（pane 保活）
      sendKey(session.name, 'C-c'); // 清稿（非空稿 ctrl+c 不退）
      await sleep(300);
      sendLiteral(session.name, '/exit');
      sendKey(session.name, 'Enter');
      const exitDeadline = Date.now() + EXIT_TIMEOUT_MS;
      while (!existsSync(session.exitFile)) {
        if (Date.now() > exitDeadline)
          throw new Error(`退出码未落盘（${EXIT_TIMEOUT_MS}ms）——可见屏：\n${capture(session.name)}`);
        await sleep(200);
      }
      expect(readFileSync(session.exitFile, 'utf8')).toBe('0');
      // 主屏复原：启动前 shell 标记行完整（主屏历史可读——1049 保存的主屏缓冲与 scrollback 原样回归；
      // 进屏前的启动引导面板帧属主屏合法内容）
      await sleep(500);
      const afterHistory = captureWithHistory(session.name);
      expect(afterHistory).toContain(SHELL_MARK);
      const after = captureLines(session.name);
      expect(after.some((line) => line.includes('zqxv'))).toBe(false); // 备屏内容不渗主屏
      expect(after.some((line) => isComposerLine(line))).toBe(false);
      expect(afterHistory).not.toContain('zqxv');
      expect(alternateOn(session.name)).toBe('0');
    },
    120_000,
  );
});

describe('TUI 真环境验收（tmux 内层 e2e——07 §4.1 v1 验证面矩阵条款闭环）', () => {
  it.skipIf(!hasUsableTmux())(
    '起跑进屏：footer 三行栈（行1 仪表 + 行2 环境——V-4 注⑪ 模型段/短 id/目录回迁）与 composer 输入行在场',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // 行2 环境栈（注⑪③）：目录短名 · 短 id · [⎇ 缺席——临时目录非 git 库] ·
      // 沙箱原词（SANDBOX_MODE_SHORT 原词单源，基线 workspace-write）+ ` · ` +
      // 教学提示（`? 快捷键`——空稿闲态门控开）；jobs 全闲零行（注⑪④——
      // 行2 即最底行）
      const solid = captureLines(session.name).filter((line) => line.trim() !== '');
      const footer = solid.find(isFooterLine);
      expect(footer).toBeDefined();
      expect(solid[solid.length - 1]).toBe(footer); // 行2 = 最底行（任务面板全闲收起 0 行）
      expect(footer ?? '').toContain('工作区写 · ? 快捷键');
      expect(footer ?? '').toContain('tui-tmux-ws-'); // 目录短名回迁（ws 临时目录 basename）
      // 行1 仪表栈（注⑪②——状态行上一行）：模式词（MODE_SHORT 基线
      // workspace-write → Auto）+ 模型短名回迁锁（BERRY_AGENT_MODEL 注入确定值）
      const row1 = solid[solid.length - 2] ?? '';
      expect(row1).toContain(MODEL_SHORT);
      expect(row1).toContain('Auto');
      // 今日段退役锁（V-4 注⑪⑤——承载面迁 /status 副屏快照档）
      expect(solid.join('\n')).not.toContain('今日');
      // OSC title 起屏在场（基线 + 首会话短 id 点缀——tmux pane_title 可锚面）
      expect(paneTitle(session.name)).toContain('berry-agent');
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '中文输入：字面中文 send-keys 后编辑器行回显在场（零模型依赖）',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // 中文整段字面送达（tmux 按 UTF-8 编码直写 pty——我方 text 事件粒度
      // 「同 chunk 连续可打印游程合并」承接，编辑器内整段回显）
      const text = '你好，世界——中文回显锚';
      sendLiteral(session.name, text);
      // 不提交（零模型依赖——纯编辑器回显验收；IME 组字面不在场：字面形无预编辑）
      await waitForScreen('中文回显进屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes(text)),
      );
      // composer 行仍在场（回显不改布局——回显文本落在 › 行内，› 前缀保留）
      expect(captureLines(session.name).some((line) => line.startsWith('›'))).toBe(true);
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/help 副屏：命令册标题行呈现 → q 收屏回主屏（footer 复在场）',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      sendLiteral(session.name, '/help');
      sendKey(session.name, 'Enter');
      // 副屏（1049 备屏）进屏：命令册标题行 + 命令段头行（开屏锚顶——首段在头）
      await waitForScreen(
        '/help 副屏进屏',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('命令与键位帮助')) && lines.some((line) => line.includes('── 命令 ──')),
      );
      // q 收屏（副屏退出键面）→ 回主屏：帮助标题行消失 + footer 复在场
      // （主屏 inline 形态——1049l 归位后固定区复显）
      sendKey(session.name, 'q');
      await waitForScreen(
        '/help 收屏回主屏（标题消失 + footer 复在场）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('命令与键位帮助')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/themes 副屏：主题条目行呈现 + esc 收屏',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      sendLiteral(session.name, '/themes');
      sendKey(session.name, 'Enter');
      // 副屏进屏：主题切换标题行 + 内置 auto 档条目行（新临时数据目录无自定义
      // 主题文件——恰内置三档，无 ⚠ 坏文件标注）
      await waitForScreen(
        '/themes 副屏进屏',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.some((line) => line.includes('选择主题')) && lines.some((line) => line.includes('auto')),
      );
      // esc 收屏（q/esc 两退出键面的 esc 腿——legacy 轨 lone-ESC 判定窗路径）；
      // 帽取 esc 腿专用宽值（CI 慢机饿死窗实证——常量注释处）
      sendKey(session.name, 'Escape');
      await waitForScreen(
        '/themes 收屏回主屏（标题消失 + footer 复在场）',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('选择主题')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/marketplace 选装副屏（mp-5）：本地市场源 CLI 真身入册后头行与条目行呈现 → q 收屏',
    async () => {
      const session = startTuiSession();
      // 本地市场仓 fixture（marketplace-tui-face.test.ts 同构·单条目形）：catalog
      // 市场名 alpha + hello-plugin 本地源声明载荷（berryAgent.skills 在场 =
      // declared-payload——catalog 描述只需可呈现，消毒锁已在单测层锁死）
      const repo = makeTmpDir('tui-tmux-market-');
      mkdirSync(join(repo, '.claude-plugin'), { recursive: true });
      writeFileSync(
        join(repo, '.claude-plugin', 'marketplace.json'),
        JSON.stringify({
          name: 'alpha',
          owner: { name: 'o' },
          plugins: [{ name: 'hello-plugin', source: './plugins/hello', description: '问好插件' }],
        }),
      );
      mkdirSync(join(repo, 'plugins', 'hello'), { recursive: true });
      writeFileSync(
        join(repo, 'plugins', 'hello', 'package.json'),
        `${JSON.stringify({ name: 'hello-plugin', version: '1.0.0', berryAgent: { id: 'hello-plugin', skills: ['greet'] } }, null, 2)}\n`,
      );
      // CLI 真身入册（tsx 起 bin 入口；与会话同一 dataDir + env 隔离键）：local
      // 源零网络；add 只写源册与缓存目录不动主库——与在场 TUI 进程并存安全
      // （这正是「TUI 开着、另一终端 add 源」的生产形态）
      const added = spawnSync(process.execPath, [TSX_CLI, MAIN_TS, 'marketplace', 'add', repo], {
        encoding: 'utf8',
        env: {
          ...process.env,
          BERRY_AGENT_DATA_DIR: session.dataDir,
          BERRY_AGENT_LOG_LEVEL: 'silent',
          BERRY_AGENT_MODEL: MODEL_ID,
        },
      });
      expect(added.status, `marketplace add 失败：${added.stderr ?? ''}`).toBe(0);
      await waitForStartup(session.name);
      sendLiteral(session.name, '/marketplace');
      sendKey(session.name, 'Enter');
      // 副屏进屏判据两锚：头行（◆ 插件市场 · 条目/源计数）+ 首条目行（寻址形
      // name@market——开屏行集快照零网络，缓存即真相；local 源 add 即已落缓存）
      await waitForScreen(
        '/marketplace 副屏进屏',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('插件市场 · 1 条目（1 源）')) &&
          lines.some((line) => line.includes('hello-plugin@alpha')),
      );
      // q 收屏回主屏：面板头行消失 + footer 复在场（1049l 归位后固定区复显）
      sendKey(session.name, 'q');
      await waitForScreen(
        '/marketplace 收屏回主屏（头行消失 + footer 复在场）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('插件市场 ·')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/thinking 副屏（F1）：七档头行与尾档条目呈现 → down+enter 选定 max → 回执 + 收屏回主屏',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      sendLiteral(session.name, '/thinking');
      sendKey(session.name, 'Enter');
      // 副屏进屏判据两锚：头行（◆ 思考档位 · 7 档——七档词表单源 THINKING_LEVELS）
      // + 尾档条目行 xhigh（面板独有词——主屏/回执均不含，避免跨屏误锚）
      await waitForScreen(
        '/thinking 副屏进屏',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('深度思考')) &&
          lines.some((line) => line.includes('7 级')) &&
          lines.some((line) => line.includes('xhigh')),
      );
      // end 一步跳尾档（tmux send-keys End 发 ESC[4~——xterm legacy 双形，已由
      // input-keys.ts TILDE_KEYS `4: 'end'` 收录；本面首跑曾抓该形死键真缺陷，
      // 修位 input-keys.ts + input.test.ts 首尾键双形回归锁）→ enter 选定：
      // 选定先收副屏再回调（件族同序律）——append durable 事件 + setStatus
      // 回执归装配闭包。回执判据 = footer 行右段「思考档位：max（下一轮对话起
      // 起生效…）」（tui-entry selectThinking 回执文案形，StatusLine 分栏右
      // 对齐）；与头行锚「深度思考」分形，两谓词互不误匹配。回执落在 max（≠光标
      // 零位 off）即证 end 键真被引擎消费——ESC[4~ 解码链在环。
      sendKey(session.name, 'End');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/thinking 选定收屏回主屏（头行消失 + footer 行回执在场）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          !lines.some((line) => line.includes('xhigh')) &&
          lines.some((line) => line.includes('思考级别：max（下一轮对话起生效')),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/permissions 统一权限弹层（2026-12-02 R39——承 /sandbox 位）：标题与 danger 档条目呈现 → end+enter 选定 danger → R03 确认闸 → down+enter 确认 → 回执 + 收屏回主屏',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      sendLiteral(session.name, '/permissions');
      sendKey(session.name, 'Enter');
      // 副屏进屏判据两锚：标题式头行（◆ 更新模型权限——07 §4.1 L288 R39 批注）
      // + danger 档条目行（面板独有词——警示语行右段另锚，此处只锚档名）
      await waitForScreen(
        '/permissions 副屏进屏',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.some((line) => line.includes('更新模型权限')) && lines.some((line) => line.includes('danger')),
      );
      // end 一步跳尾档 danger → enter 选定 → R03 确认闸先弹（标题「启用无沙箱
      // 模式？」；否定项排前、缺省光标落取消）；down → 肯定项 → enter 确认后才
      // 切档（即刻生效语义——回执文案与 thinking「下一轮对话起生效」分拆两形）；
      // 选档只 append 会话事件 + setStatus 回执，无工具调用触发——临时会话零
      // 副作用。ESC[4~ 解码链同 /thinking 面（end 死键缺陷已修，end 键消费在环）
      sendKey(session.name, 'End');
      sendKey(session.name, 'Enter');
      await waitForScreen('R03 danger 档确认闸进屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('启用无沙箱模式？')),
      );
      sendKey(session.name, 'Down');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/permissions 选定收屏回主屏（标题消失 + footer 行回执在场）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          !lines.some((line) => line.includes('更新模型权限')) &&
          !lines.some((line) => line.includes('启用无沙箱模式？')) &&
          lines.some((line) => line.includes('沙箱模式：danger（即刻生效')),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/tui 模式选择器（屏幕模型 B10 第二笔）：标题与两项呈现 → Down+Enter 选定 fullscreen → settings.json 落盘 fullscreenTranscript=true 且屏见回执',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      sendLiteral(session.name, '/tui');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/tui 副屏进屏（标题 + scrollback (current) + fullscreen + 脚注）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('下次启动的 TUI 模式')) &&
          lines.some((line) => line.includes('scrollback (current)')) &&
          lines.some((line) => line.includes('fullscreen')) &&
          lines.some((line) => line.includes('重启后生效；启动旗标仍优先')),
      );
      sendKey(session.name, 'Down');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/tui 选定收屏回主屏（标题消失 + 回执落屏）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          !lines.some((line) => line.includes('下次启动的 TUI 模式')) &&
          lines.some((line) => line.includes('已保存 TUI 模式：全屏视图（fullscreen）')),
      );
      const settingsPath = join(session.dataDir, 'settings.json');
      expect(existsSync(settingsPath)).toBe(true);
      const saved = JSON.parse(readFileSync(settingsPath, 'utf8')) as { fullscreenTranscript?: unknown };
      expect(saved.fullscreenTranscript).toBe(true);
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/tui 遇坏 settings.json（cr2 MINOR-2）：选择器帧内即见提示（选定前即知不会保存）→ q 取消后主屏无该行、坏文件不被覆写',
    async () => {
      // 数据目录提前造好并预置坏文件（/resume 腿同律——TUI 开库前落盘，避开同库竞窗）
      const dataDir = makeTmpDir('tui-tmux-data-');
      const wsDir = makeTmpDir('tui-tmux-ws-');
      const broken = '{ broken at boot';
      const settingsPath = join(dataDir, 'settings.json');
      writeFileSync(settingsPath, broken);
      const session = startTuiSession({ dataDir, wsDir });
      await waitForStartup(session.name);
      sendLiteral(session.name, '/tui');
      sendKey(session.name, 'Enter');
      // inline 贴底设置面板承载：提示只落选择器帧内（标题下）——零 1049、零 notify warn
      await waitForScreen(
        '/tui 贴底面板进屏（标题 + 帧内提示行 + 保守沿用 scrollback (current)）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('下次启动的 TUI 模式')) &&
          lines.some((line) => line.includes('当前标注可能已过期，本次选定不会保存')) &&
          lines.some((line) => line.includes('scrollback (current)')) &&
          lines.some((line) => line.includes('重启后生效；启动旗标仍优先')) &&
          !lines.some((line) => line.includes('⚠') && line.includes('当前标注可能已过期')),
      );
      expect(alternateOn(session.name)).toBe('0'); // 贴底面板零 1049 切屏
      sendKey(session.name, 'q');
      await waitForScreen(
        '/tui 收屏回主屏（标题消失 + footer 复在场）',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('下次启动的 TUI 模式')) && lines.some(isFooterLine),
      );
      await sleep(600); // 复起补吐窗（若有 notify 行会在此落屏）——稳态后断言主屏无该行
      const after = captureLines(session.name);
      expect(after.some(isFooterLine)).toBe(true);
      expect(after.some((line) => line.includes('当前标注可能已过期'))).toBe(false); // inline 零 notify——收层后主屏无该行
      expect(readFileSync(settingsPath, 'utf8')).toBe(broken); // 取消零写盘、坏文件不被覆写
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/rename 改名（2026-09-30 人面改名批）：带参直通回执行含新名 + /sessions 清单显式题呈现 → esc 收屏',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // 带参直通（codex 形）——零消息会话（行首事件才落库）走 stage 待落题路
      // 预落行，真 TUI 进程 + 真库全链验收
      sendLiteral(session.name, '/rename e2e改名测试');
      sendKey(session.name, 'Enter');
      await waitForScreen('/rename 回执行在场（已改名 + 净化后新名）', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('已改名：e2e改名测试')),
      );
      // /sessions 切换器清单行显式题呈现（读路合并单源——title 列直读生效）；
      // R34 五段版式：标题行「切换会话」+ 搜索行占位「输入以搜索」为开屏锚
      sendLiteral(session.name, '/sessions');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/sessions 清单显式题呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('切换会话')) &&
          lines.some((line) => line.includes('输入以搜索')) &&
          lines.some((line) => line.includes('e2e改名测试')),
      );
      sendKey(session.name, 'Escape'); // R10/R183：列表态裸 q 归搜索输入，空查询 Esc 收屏
      await waitForScreen(
        '/sessions 收屏回主屏（搜索行消失 + footer 复在场）',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('输入以搜索')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/resume 续接（2026-09-30 会话管理命令批批2）：带参 open+focus → 回执行 + OSC title 短 id 翻位 + /sessions 清单 2 会话 → esc 收屏',
    async () => {
      // 预置历史行先行（目录提前造 → seed → 再起 TUI 复用目录——预置开库与
      // TUI 开库不并发）；e2ehist 7 字符不触发 8 位短 id 截断（OSC title 点缀
      // 位全显可锚）；短 id 承接面 = OSC title（V-3 注⑦② footer 短 id 段
      // 退役——tmux pane_title 可锚面）
      const dataDir = makeTmpDir('tui-tmux-data-');
      const wsDir = makeTmpDir('tui-tmux-ws-');
      seedHistoryRow(dataDir, wsDir, 'e2ehist', 'e2e历史会话');
      const session = startTuiSession({ dataDir, wsDir: wsDir });
      await waitForStartup(session.name);
      // 带参直通：open（驱动落位——可写活体）+ registry.focus 权威路切焦
      sendLiteral(session.name, '/resume e2ehist');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/resume 回执行 + OSC title 短 id 翻位（焦点切达 e2ehist）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('已续接：e2ehist')) && paneTitle(session.name).includes('e2ehist'),
      );
      // /sessions 清单单会话（TUI 自开新会话零消息无行——「零消息会话清单
      // 不可见」既有两面〔批1〕；历史行唯一在册）+ ● 活跃位（resume 切焦
      // 后 e2ehist 即活跃——listActive 投影随焦点达）
      sendLiteral(session.name, '/sessions');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/sessions 清单历史行在场 + 活跃位（切焦即活跃投影）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('切换会话')) && // R34 标题行
          lines.some((line) => line.includes('输入以搜索')) && // R34 独立搜索行占位
          lines.some((line) => line.includes('● e2e历史会话')), // R174：短 id 移入 ctrl+e 展开详情块，标题行保活跃位与标题
      );
      sendKey(session.name, 'Escape'); // R10/R183：列表态裸 q 归搜索输入，空查询 Esc 收屏
      await waitForScreen(
        '/sessions 收屏回主屏（搜索行消失 + footer 复在场）',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('输入以搜索')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    'tmux 下链接目标外显（2026-12-03 R105 ①——07 篇 L274 终端分档：multiplexer 在场取 WithDestination）：预置含 markdown 链接的定稿消息 → /resume → 收屏「文档 (https://example.com/x)」',
    async () => {
      // 预置先行（目录提前造 → seed → 再起 TUI 复用目录——/resume 腿同律）
      const dataDir = makeTmpDir('tui-tmux-data-');
      const wsDir = makeTmpDir('tui-tmux-ws-');
      seedAssistantLinkMessage(dataDir, wsDir, 'e2elink', 'e2e链接会话', '见 [文档](https://example.com/x) 说明');
      const session = startTuiSession({ dataDir, wsDir });
      await waitForStartup(session.name);
      sendLiteral(session.name, '/resume e2elink');
      sendKey(session.name, 'Enter');
      // tmux 会话内 TMUX 在场 → 进程级槽 WithDestination → 定稿 doc 链接渲染 `label (url)`
      //（LabelOnly 档只出 label——目标串在场即分档生效的可见面证据）
      await waitForScreen('tmux 下链接目标外显（label + (url)）', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('文档 (https://example.com/x)')),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/rewind 无参选择器副屏（2026-09-30 会话管理命令批批3）：预置 manifest → 标题+条目行呈现 → esc 收屏',
    async () => {
      // 预置回退点先行（目录提前造 → seed → 再起 TUI 复用目录）；restore 全链
      // 不进 e2e（破坏性操作不彩排）——本腿锁开屏面：无参分支清单组装 +
      // manifestLine 成品行经面板渲染 + late-bound 槽回填全链
      const dataDir = makeTmpDir('tui-tmux-data-');
      const wsDir = makeTmpDir('tui-tmux-ws-');
      seedRewindManifest(dataDir, wsDir, 'e2e-rewind-0001', 'mutation');
      const session = startTuiSession({ dataDir, wsDir: wsDir });
      await waitForStartup(session.name);
      // 无参形进屏判据两锚：标题行（◆ 回退点 · 1 个）+ 条目行（id 截 8 位
      // 短形 e2e-rew + 触发形中文修改前快照——manifestLine 单源成品行）
      sendLiteral(session.name, '/rewind');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        '/rewind 副屏进屏（标题 + manifestLine 条目行）',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('回退点 · 1 个')) &&
          lines.some((line) => line.includes('e2e-rew') && line.includes('修改前快照')),
      );
      // esc 收屏回主屏（副屏退出族 esc 腿——标题消失 + footer 复在场）
      sendKey(session.name, 'Escape');
      await waitForScreen(
        '/rewind 收屏回主屏（标题消失 + footer 复在场）',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('回退点 ·')) && lines.some(isFooterLine),
      );
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    'resize：resize-window 100→120 后 repaint 完整（footer/编辑器仍在场无残行）',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // resize 编舞：窗口几何 100→120（SIGWINCH 链——pane tty 尺寸变更 →
      // ProcessTerminalIO resize 订阅 → 弃旧换新清屏全量重绘兜底）
      const resized = tmux(['resize-window', '-t', session.name, '-x', '120', '-y', String(GEOM_H)]);
      expect(resized.status, `resize-window 失败：${resized.stderr ?? ''}`).toBe(0);
      // repaint 完整判据①：composer 输入行随新几何重绘在场（清屏重绘兜底下
      // repaint 缺席 = 屏幕空白无 › 行——本判据超时红；V-0 注③ 框退役后无满宽
      // 边框行可量宽，重绘发生性即锚）
      await waitForScreen('resize 后重绘（composer 输入行 + footer）', STEP_TIMEOUT_MS, session.name, (lines) => {
        return lines.some(isComposerLine) && lines.some(isFooterLine);
      });
      // repaint 完整判据②：无残行——composer 输入行恰一枚（旧几何残留会现出
      // 第二枚 › 行）；footer 行恰一枚
      const lines = captureLines(session.name);
      expect(lines.filter(isComposerLine).length).toBe(1);
      expect(lines.filter(isFooterLine).length).toBe(1);
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    'resize 变高（R19 之一即刻固定区重画——真终端回归锁）：resize-window 30→36 行后收敛态 composer/footer 恰一枚无残行（即刻路落新位 + 75ms 权威重建清旧位）',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // 变高：行数 30 → 36——固定区位随新屏底下移。即刻路先把固定区落到新位
      // （07 篇 L219 批注：resize 事件即刻重画固定区），旧行位残影归 75ms 后
      // 权威重建（2J + 3J）收敛；等高纯宽变由上例覆盖。tmux 对增高的处置
      // （自历史回拉与否）不定——即刻路与重建之间窗内可见新旧两枚，收敛判据
      // 取「恰一枚」
      const resized = tmux(['resize-window', '-t', session.name, '-x', String(GEOM_W), '-y', String(GEOM_H + 6)]);
      expect(resized.status, `resize-window 失败：${resized.stderr ?? ''}`).toBe(0);
      await waitForScreen('变高 resize 收敛（composer/footer 恰一枚）', STEP_TIMEOUT_MS, session.name, (lines) => {
        return lines.filter(isComposerLine).length === 1 && lines.filter(isFooterLine).length === 1;
      });
      // 稳定窗：越过 75ms 权威重建再断言（恰一枚判据可在即刻帧后立即成立——
      // tmux 回拉形；重建后仍恰一枚才是收敛态）
      await sleep(300);
      const lines = captureLines(session.name);
      expect(lines.filter(isComposerLine).length).toBe(1);
      expect(lines.filter(isFooterLine).length).toBe(1);
    },
    90_000,
  );

  it.skipIf(!hasUsableTmux())(
    '/exit：干净退出（会话消亡 + 壳层落盘退出码 0）',
    async () => {
      const session = startTuiSession();
      await waitForStartup(session.name);
      // 退出词本地拦截（恰零参命中 /exit → 与 Ctrl+D 空框同一优雅退出路——
      // 07 §4.1 /exit 批；经真 InputDecoder 进编辑器再提交，非通道命令分发）
      sendLiteral(session.name, '/exit');
      sendKey(session.name, 'Enter');
      // 干净退出双判据：会话消亡（pane 进程退出→会话终结）+ 真退出码 0
      // （壳层 printf 落盘——优雅退出序走完非 kill 形）
      await waitForSessionGone(session.name);
      expect(await readExitCode(session)).toBe('0');
    },
    90_000,
  );
});

/* ==================================================================================================
 * 流式节拍律批①——隔离 tmux 真终端合成思考回放锁（07 §4.1 L220 ⑧ 验收口径；落码义务 #14）。
 * 与 tui-entry.pty.test.ts（python3 pty 字节帧回放）互补，构成「真 PTY 与隔离 tmux 两套既有范式」
 * 双闭环：tmux 自持终端模拟器网格模型，capture-pane -p / -S - 逐帧观测纯散文思考期几何恒定、
 * 零详情残行、零滚动缓冲增量与粗体标题思考期活头合规。零网络零真凭证（faux 内置假渠道）。
 * ================================================================================================== */

const TMUX_PACING_PROSE =
  '先看配置文件与迁移脚本的整体结构，再核对数据库连接串的取值来源。接着逐项检查回滚预案是否齐备，监控告警的阈值与通知渠道是否匹配当前环境。';
const TMUX_PACING_HEADS = ['分析需求', '核对配置', '输出结论'] as const;
const TMUX_PACING_TITLED = [
  '先整体浏览材料。',
  ...TMUX_PACING_HEADS.flatMap((head, i) => [`**${head}**`, `第 ${i + 1} 节详细说明继续展开用于驱动流式输出。`]),
].join('\n');

function tmuxPacingEntryScript(): string {
  const usage = '{ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }';
  return [
    `const root = process.argv[2];`,
    `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
    `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
    `const { fauxProvider } = await import(root + '/src/llm/index.ts');`,
    `const faux = fauxProvider({`,
    `  provider: 'faux-tmux-pacing',`,
    `  models: [{ id: 'm1', reasoning: true }],`,
    `  tokensPerSecond: 6,`,
    `  tokenSize: { min: 1, max: 1 },`,
    `});`,
    `const usage = ${usage};`,
    `faux.setResponses([`,
    `  () => ({ role: 'assistant', content: [{ type: 'thinking', thinking: ${JSON.stringify(TMUX_PACING_PROSE)} }, { type: 'text', text: '#T01# 第一轮回答完毕。' }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `  () => ({ role: 'assistant', content: [{ type: 'thinking', thinking: ${JSON.stringify(TMUX_PACING_TITLED)} }, { type: 'text', text: '#T02# 第二轮回答完毕。' }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `]);`,
    `const code = await runTuiEntry({`,
    `  flags: { noPlugins: false, debug: false },`,
    `  version: 'e2e-tmux-pacing',`,
    `  providers: [faux.provider],`,
    `  model: 'faux-tmux-pacing/m1',`,
    `  onRuntime: attachRuntime,`,
    `});`,
    `process.exit(code);`,
  ].join('\n');
}

/** tmux 视口快照解析：提取任务行位 / 活头 / 折叠标签行位（与 pty 锁同口径） */
function parseTmuxThinkingView(lines: readonly string[]): {
  readonly taskIndex: number;
  readonly head: string;
  readonly labelIndex: number;
  readonly hasDetailGhost: boolean;
} {
  const taskIndex = lines.findIndex(
    (line) =>
      /^[•◦] (思考中|生成中|正在对话中|重试中|正在压缩上下文)/.test(line) ||
      /^[•◦] .*\(\d+s · 按 ESC 取消对话\)$/.test(line),
  );
  const taskRow = taskIndex >= 0 ? (lines[taskIndex] ?? '') : '';
  return {
    taskIndex,
    head: taskIndex >= 0 ? (taskRow.slice(2).split(/ · 本轮| \(\d/)[0] ?? '') : '',
    labelIndex: lines.findIndex((line) => line.startsWith('思考中')),
    hasDetailGhost: lines.some((line) => line.includes('  └ ')),
  };
}

describe('流式节拍律批①——隔离 tmux 合成思考回放（07 §4.1 L220 ⑧；义务 #14）', () => {
  it.skipIf(!hasUsableTmux())(
    '【修前红】隔离 tmux 内层：纯散文思考期任务行恒「思考中」、行位恒定、无详情残行、零滚动增长；粗体标题期活头合法；/exit 干净退 0',
    async () => {
      const name = `${SOCK}-pacing${++sessionCounter}`;
      const dataDir = makeTmpDir('tui-tmux-pacing-data-');
      const wsDir = makeTmpDir('tui-tmux-pacing-ws-');
      const metaDir = makeTmpDir('tui-tmux-pacing-meta-');
      const scriptDir = makeTmpDir('tui-tmux-pacing-script-');
      const exitFile = join(metaDir, 'exit-code');
      const scriptPath = join(scriptDir, 'tmux-pacing-entry.mts');
      writeFileSync(scriptPath, tmuxPacingEntryScript());
      const command =
        `cd '${wsDir}' && env -u COLORTERM -u BERRY_AGENT_DB_PATH -u BERRY_AGENT_MODEL ` +
        `BERRY_AGENT_DATA_DIR='${dataDir}' BERRY_AGENT_LOG_LEVEL=silent BERRY_AGENT_SKIP_UPDATE_CHECK=1 ` +
        `FAUX_TMUX_PACING_API_KEY='e2e-ready' TERM=xterm-256color ` +
        `'${process.execPath}' --import '${TSX_LOADER}' '${scriptPath}' '${REPO_ROOT}'; ` +
        `printf %s "$?" > '${exitFile}'`;
      const created = tmux(['new-session', '-d', '-x', String(GEOM_W), '-y', String(GEOM_H), '-s', name, command]);
      expect(created.status, `tmux new-session（pacing）失败：${created.stderr ?? ''}`).toBe(0);
      if (serverPid === undefined) serverPid = captureServerPid(name);
      liveSessions.push(name);
      try {
        await waitForStartup(name);
        // 第一轮（纯散文思考）：轮询 capture-pane 观测思考相位几何稳定与零详情残行
        sendLiteral(name, '第一问');
        sendKey(name, 'Enter');
        const proseSnaps: Array<{
          readonly taskIndex: number;
          readonly head: string;
          readonly labelIndex: number;
          readonly histNonEmpty: number;
        }> = [];
        const t1Deadline = Date.now() + 60_000;
        for (;;) {
          const view = captureLines(name);
          const parsed = parseTmuxThinkingView(view);
          expect(parsed.hasDetailGhost, '纯散文思考期不得出现详情残行').toBe(false);
          if (view.some((line) => line.includes('#T01#'))) break;
          if (parsed.taskIndex >= 0 && parsed.labelIndex >= 0) {
            const histNonEmpty = captureWithHistory(name)
              .split('\n')
              .filter((line) => line.trim() !== '').length;
            proseSnaps.push({
              taskIndex: parsed.taskIndex,
              head: parsed.head,
              labelIndex: parsed.labelIndex,
              histNonEmpty,
            });
          }
          if (Date.now() > t1Deadline) {
            throw new Error(`第一轮回答 60s 未落屏——当前屏：\n${view.join('\n')}`);
          }
          await sleep(120);
        }
        expect(proseSnaps.length, '纯散文思考期应采到 ≥ 3 帧可见思考态').toBeGreaterThanOrEqual(3);
        for (const [i, snap] of proseSnaps.entries()) {
          expect(snap.head, `纯散文帧 ${i} 活头应恒为「思考中」`).toBe('思考中');
        }
        expect(new Set(proseSnaps.map((s) => s.taskIndex)).size, '纯散文思考期任务行位逐帧恒定').toBe(1);
        expect(new Set(proseSnaps.map((s) => s.labelIndex)).size, '纯散文思考期标签行位逐帧恒定').toBe(1);
        expect(new Set(proseSnaps.map((s) => s.histNonEmpty)).size, '纯散文思考期零滚动增长').toBe(1);

        // 等待第一轮收口（任务行离场）后再发第二轮
        await waitForScreen('第一轮任务行离场', STEP_TIMEOUT_MS, name, (lines) => {
          return lines.some((l) => l.includes('#T01#')) && parseTmuxThinkingView(lines).taskIndex === -1;
        });

        // 第二轮（粗体标题思考）：活头仅取兜底词或合法标题集，无详情残行
        sendLiteral(name, '第二问');
        sendKey(name, 'Enter');
        const allowedHeads = new Set<string>(['思考中', ...TMUX_PACING_HEADS]);
        const seenHeads = new Set<string>();
        const t2Deadline = Date.now() + 60_000;
        for (;;) {
          const view = captureLines(name);
          const parsed = parseTmuxThinkingView(view);
          expect(parsed.hasDetailGhost, '粗体标题思考期不得出现详情残行').toBe(false);
          if (view.some((line) => line.includes('#T02#'))) break;
          if (parsed.taskIndex >= 0 && parsed.head !== '生成中' && parsed.head !== '正在对话中') {
            expect(allowedHeads.has(parsed.head), `标题期活头须在允许集内，实际 |${parsed.head}|`).toBe(true);
            seenHeads.add(parsed.head);
          }
          if (Date.now() > t2Deadline) {
            throw new Error(`第二轮回答 60s 未落屏——当前屏：\n${view.join('\n')}`);
          }
          await sleep(120);
        }
        await waitForScreen('第二轮任务行离场', STEP_TIMEOUT_MS, name, (lines) => {
          return lines.some((l) => l.includes('#T02#')) && parseTmuxThinkingView(lines).taskIndex === -1;
        });
        expect(
          [...seenHeads].some((h) => h !== '思考中'),
          `粗体标题期应观测到至少一个标题头：${[...seenHeads]}`,
        ).toBe(true);
        const finalHist = captureWithHistory(name).split('\n');
        expect(finalHist.filter((l) => l.includes('#T01#'))).toHaveLength(1);
        expect(finalHist.filter((l) => l.includes('#T02#'))).toHaveLength(1);

        // /exit 干净退出
        sendLiteral(name, '/exit');
        sendKey(name, 'Enter');
        await waitForSessionGone(name);
        expect(await readExitCode({ name, dataDir, wsDir, exitFile })).toBe('0');
      } finally {
        for (const dir of [dataDir, wsDir, metaDir, scriptDir]) {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    },
    180_000,
  );
});

/* ==================================================================================================
 * 流式节拍律批②——隔离 tmux 轨道 B 高速正文与交错思考实拍锁（07 §4.1 L220 ②③④⑦⑧；义务 #14）。
 * ================================================================================================== */

const TMUX_TRACK_B_LINES = Array.from(
  { length: 20 },
  (_, i) => `#TB${String(i + 1).padStart(2, '0')}# 高速正文第 ${i + 1} 行`,
);

function tmuxTrackBEntryScript(): string {
  const usage = '{ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }';
  const fastText = `${TMUX_TRACK_B_LINES.join('\n')}\n`;
  return [
    `const root = process.argv[2];`,
    `const { runTuiEntry } = await import(root + '/src/host/tui-entry.ts');`,
    `const { attachRuntime } = await import(root + '/src/host/main.ts');`,
    `const { fauxProvider } = await import(root + '/src/llm/index.ts');`,
    `const faux = fauxProvider({`,
    `  provider: 'faux-tmux-trackb',`,
    `  models: [{ id: 'm1', reasoning: true }],`,
    `  tokensPerSecond: 300,`,
    `  tokenSize: { min: 1, max: 1 },`,
    `});`,
    `const usage = ${usage};`,
    `faux.setResponses([`,
    `  () => ({ role: 'assistant', content: [{ type: 'text', text: ${JSON.stringify(fastText)} }], usage, stopReason: 'stop', timestamp: 1 }),`,
    `  () => ({ role: 'assistant', content: [`,
    `    { type: 'thinking', thinking: '**第一阶段思考**\\n梳理边界条件。' },`,
    `    { type: 'text', text: '#TI01# 首段正文输出完毕。\\n' },`,
    `    { type: 'thinking', thinking: '**第二阶段复核**\\n核对最终结论。' },`,
    `    { type: 'text', text: '#TI02# 二段正文输出完毕。\\n' },`,
    `  ], usage, stopReason: 'stop', timestamp: 2 }),`,
    `]);`,
    `const code = await runTuiEntry({`,
    `  flags: { noPlugins: false, debug: false },`,
    `  version: 'e2e-tmux-trackb',`,
    `  providers: [faux.provider],`,
    `  model: 'faux-tmux-trackb/m1',`,
    `  onRuntime: attachRuntime,`,
    `});`,
    `process.exit(code);`,
  ].join('\n');
}

describe('流式节拍律批②——隔离 tmux 轨道 B 高速正文与交错思考实拍（07 §4.1 L220 ②③④⑦⑧；义务 #14）', () => {
  it.skipIf(!hasUsableTmux())(
    '隔离 tmux 内层：高速 20 行正文短收尾零丢行零重影；交错思考无详情残行；/exit 干净退 0',
    async () => {
      const name = `${SOCK}-trackb${++sessionCounter}`;
      const dataDir = makeTmpDir('tui-tmux-trackb-data-');
      const wsDir = makeTmpDir('tui-tmux-trackb-ws-');
      const metaDir = makeTmpDir('tui-tmux-trackb-meta-');
      const scriptDir = makeTmpDir('tui-tmux-trackb-script-');
      const exitFile = join(metaDir, 'exit-code');
      const scriptPath = join(scriptDir, 'tmux-trackb-entry.mts');
      writeFileSync(scriptPath, tmuxTrackBEntryScript());
      const command =
        `cd '${wsDir}' && env -u COLORTERM -u BERRY_AGENT_DB_PATH -u BERRY_AGENT_MODEL ` +
        `BERRY_AGENT_DATA_DIR='${dataDir}' BERRY_AGENT_LOG_LEVEL=silent BERRY_AGENT_SKIP_UPDATE_CHECK=1 ` +
        `FAUX_TMUX_TRACKB_API_KEY='e2e-ready' TERM=xterm-256color ` +
        `'${process.execPath}' --import '${TSX_LOADER}' '${scriptPath}' '${REPO_ROOT}'; ` +
        `printf %s "$?" > '${exitFile}'`;
      const created = tmux(['new-session', '-d', '-x', String(GEOM_W), '-y', String(GEOM_H), '-s', name, command]);
      expect(created.status, `tmux new-session（trackb）失败：${created.stderr ?? ''}`).toBe(0);
      if (serverPid === undefined) serverPid = captureServerPid(name);
      liveSessions.push(name);
      try {
        await waitForStartup(name);
        sendLiteral(name, '高速二十行');
        sendKey(name, 'Enter');
        await waitForScreen('高速 20 行终行落屏且任务行离场', STEP_TIMEOUT_MS, name, (lines) => {
          return lines.some((l) => l.includes('#TB20#')) && parseTmuxThinkingView(lines).taskIndex === -1;
        });

        sendLiteral(name, '交错思考测试');
        sendKey(name, 'Enter');
        await waitForScreen('交错思考终行落屏且任务行离场', STEP_TIMEOUT_MS, name, (lines) => {
          expect(parseTmuxThinkingView(lines).hasDetailGhost, '交错思考期不得出现详情残行').toBe(false);
          return lines.some((l) => l.includes('#TI02#')) && parseTmuxThinkingView(lines).taskIndex === -1;
        });

        const hist = captureWithHistory(name);
        for (let i = 1; i <= 20; i++) {
          const tag = `#TB${String(i).padStart(2, '0')}#`;
          expect(hist.split(tag).length - 1, `tmux 全缓冲 ${tag} 须恰出现 1 份`).toBe(1);
        }
        expect(hist.split('#TI01#').length - 1).toBe(1);
        expect(hist.split('#TI02#').length - 1).toBe(1);

        sendLiteral(name, '/exit');
        sendKey(name, 'Enter');
        await waitForSessionGone(name);
        expect(await readExitCode({ name, dataDir, wsDir, exitFile })).toBe('0');
      } finally {
        for (const dir of [dataDir, wsDir, metaDir, scriptDir]) {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    },
    180_000,
  );
});

/* ---------------- 2026-12-13 设置选择器贴底化批——真终端实拍锁（100×30 与 56×20、双模式） ---------------- */

/**
 * 启动带合成多渠道模型的 TUI 会话（用于 `/model` 真终端实拍锁：零真实凭证、零联网；
 * 通过 `OPENAI_API_KEY` + `ANTHROPIC_API_KEY` 伪造值触发内建多渠道目录 > 20 个模型，
 * 验证行帽动态重算、超 9 项去编号空槽、窄窗描述折底与 `s 仅本会话` 保留、面板锚底、
 * 上方对话可见与 inline 滚动缓冲保留）。
 */
function startMultiModelSession(mode: 'inline' | 'owned', width: number, height: number): TmuxSession {
  const name = `${SOCK}-picker-${mode}-${width}x${height}-${++sessionCounter}`;
  const dataDir = makeTmpDir(`tui-tmux-picker-${mode}-data-`);
  const wsDir = makeTmpDir(`tui-tmux-picker-${mode}-ws-`);
  const exitFile = join(makeTmpDir('tui-tmux-picker-meta-'), 'exit-code');
  const envPrefix =
    `cd '${wsDir}' && env -u COLORTERM -u BERRY_AGENT_DB_PATH -u BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT ` +
    `BERRY_AGENT_DATA_DIR='${dataDir}' BERRY_AGENT_LOG_LEVEL=silent BERRY_AGENT_MODEL='openai/gpt-4o' ` +
    `BERRY_AGENT_SKIP_UPDATE_CHECK=1 OPENAI_API_KEY='fake-e2e-openai' ANTHROPIC_API_KEY='fake-e2e-anthropic' ` +
    `TERM=xterm-256color `;
  let command: string;
  if (mode === 'owned') {
    const scriptPath = join(makeTmpDir('tui-tmux-picker-script-'), 'owned-entry.mts');
    writeFileSync(scriptPath, OWNED_TMUX_SCRIPT);
    command =
      `${envPrefix}'${process.execPath}' --import '${TSX_LOADER}' '${scriptPath}' '${REPO_ROOT}'; ` +
      `printf %s "$?" > '${exitFile}'; sleep 90`;
  } else {
    command = `${envPrefix}'${process.execPath}' '${TSX_CLI}' '${MAIN_TS}'; printf %s "$?" > '${exitFile}'`;
  }
  const created = tmux(['new-session', '-d', '-x', String(width), '-y', String(height), '-s', name, command]);
  if (created.status !== 0) {
    throw new Error(`tmux new-session（picker ${mode}）失败（status=${created.status}）：${created.stderr ?? ''}`);
  }
  if (serverPid === undefined) serverPid = captureServerPid(name);
  liveSessions.push(name);
  return { name, dataDir, wsDir, exitFile };
}

describe('贴底设置面板真终端实拍锁（100×30 与 56×20、inline 与 owned——07 篇 L220 ⑦）', () => {
  it.skipIf(!hasUsableTmux())(
    'inline 模式 100×30 与 56×20：/model 贴底锚定、对话与头卡可见、零 1049、超 9 项无编号槽、关闭后滚动缓冲保留；空会话开合头卡与引导回场；56×20 面板上方保留可见转录行且回执不落间隔行；收层末段对话紧邻输入框',
    async () => {
      const session = startMultiModelSession('inline', 100, 30);
      await waitForStartup(session.name);

      // 0) 空会话开合回场（冷读第 2 轮清偿——修前：开合 /model 后点阵引导乃至头卡一并消失，
      //    打一字再删才恢复）：100×30 空会话头卡与空态引导开合前后均在屏
      const emptyHasChrome = (lines: readonly string[]): boolean =>
        lines.some((line) => line.includes('berry-agent')) && lines.some((line) => line.includes('输入消息开始对话'));
      expect(emptyHasChrome(captureLines(session.name))).toBe(true);
      sendLiteral(session.name, '/model');
      sendKey(session.name, 'Enter');
      await waitForScreen('inline 空会话 100×30 /model 贴底呈现', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('切换模型')),
      );
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'inline 空会话 100×30 /model 收层',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('切换模型')) && lines.some(isComposerLine),
      );
      expect(emptyHasChrome(captureLines(session.name))).toBe(true);

      // 0b) 缩窗至 56×20（仍为空会话）：头卡三行 + 引导在屏；开 /model（占满外硬帽——单行正文区）
      //     时标题之上保留可见转录行（头卡末行驻留 row 0），收层后头卡与引导完整回场
      expect(tmux(['resize-window', '-t', session.name, '-x', '56', '-y', '20']).status).toBe(0);
      await waitForScreen(
        'inline 空会话缩窗至 56×20 就绪',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.length === 21,
      );
      await sleep(300); // 越过 75ms resize 权威重建窗
      const emptyNarrowBefore = captureLines(session.name);
      expect(emptyNarrowBefore.some((line) => line.includes('berry-agent'))).toBe(true);
      expect(emptyNarrowBefore.some((line) => line.includes('输入消息开始对话'))).toBe(true);
      sendLiteral(session.name, '/model');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        'inline 空会话 56×20 /model 窄矮屏呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.length === 21 && lines.some((line) => line.includes('切换模型')),
      );
      const emptyNarrowOpen = captureLines(session.name);
      expect(emptyNarrowOpen.findIndex((line) => line.includes('切换模型'))).toBe(1); // 修前：row 0 是空白间隔行
      expect(emptyNarrowOpen[0] ?? '').toMatch(/tui-tmux-picker-inline-ws-/); // 头卡末行驻留——标题之上可见转录行
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'inline 空会话 56×20 /model 收层',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('切换模型')) && lines.some(isComposerLine),
      );
      const emptyNarrowAfter = captureLines(session.name);
      expect(emptyNarrowAfter.some((line) => line.includes('berry-agent'))).toBe(true);
      expect(
        emptyNarrowAfter.some((line) => line.includes('/tmp/') || line.includes('tui-tmux-picker-inline-ws-')),
      ).toBe(true);
      expect(emptyNarrowAfter.some((line) => line.includes('输入消息开始对话'))).toBe(true);
      expect(tmux(['resize-window', '-t', session.name, '-x', '100', '-y', '30']).status).toBe(0);
      await waitForScreen('inline 复原至 100×30', STEP_TIMEOUT_MS, session.name, (lines) => lines.length === 31);
      await sleep(300);

      // 先向对话流写一枚瞬时回执锚（`/rename` 回执不入 durable 块，若关闭 /model 误发 `\x1b[3J` 会永久消失），
      // 再发多条 `/pwd` 将锚行推入 tmux 原生滚动缓冲（且留最后一条 `/pwd` 在可视正文区作对话可见锚）
      sendLiteral(session.name, '/rename PICKER-SCROLLBACK-ANCHOR');
      sendKey(session.name, 'Enter');
      await waitForScreen('rename 锚行落屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('PICKER-SCROLLBACK-ANCHOR')),
      );
      for (let i = 0; i < 24; i += 1) {
        sendLiteral(session.name, '/pwd');
        sendKey(session.name, 'Enter');
        await sleep(80);
      }
      await waitForScreen('锚行已推入原生滚动缓冲', STEP_TIMEOUT_MS, session.name, (lines) => {
        const visible = lines.join('\n');
        return (
          visible.includes('tui-tmux-picker-inline-ws-') &&
          !visible.includes('PICKER-SCROLLBACK-ANCHOR') &&
          captureWithHistory(session.name).includes('PICKER-SCROLLBACK-ANCHOR')
        );
      });

      // 1) 100×30 打开 /model：主屏原地贴底（alternate_on=0），面板锚底、上方对话可见、无编号槽、>8 行可见
      sendLiteral(session.name, '/model');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        'inline 100×30 /model 贴底呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('切换模型')) &&
          lines.some((line) => line.includes('openai/gpt-4o (current)')) &&
          lines.some((line) => line.includes('s 仅本会话')),
      );
      expect(alternateOn(session.name)).toBe('0'); // 绝不切 1049 备用屏
      const wideLines = captureLines(session.name);
      const wideTitleRow = wideLines.findIndex((line) => line.includes('切换模型'));
      const wideFooterRow = wideLines.findIndex((line) => line.includes('工作区写'));
      // 面板锚底（非屏顶 row 0），状态行在最底行，无下半屏死黑
      expect(wideTitleRow).toBeGreaterThan(2);
      expect(wideFooterRow).toBe(29);
      // 面板上方仍可见对话/头卡内容；间隔行已让出——面板顶行之上是转录区底空行（稳态）而非空白间隔行
      const aboveWide = wideLines.slice(0, wideTitleRow).join('\n');
      expect(aboveWide).toMatch(/>_ berry-agent|tui-tmux-picker-inline-ws-/);
      // 30 行终端：行帽 = floor(30×0.4) = 12 → 可见条目行（含分组头）> 8，且超过 9 项无数字编号
      const wideItemRows = wideLines
        .slice(wideTitleRow, wideFooterRow)
        .filter((line) => /openai\/|anthropic\/|── /.test(line));
      expect(wideItemRows.length).toBeGreaterThan(8);
      expect(wideItemRows.some((line) => /^\s*[› ]\s*\d+\./.test(line))).toBe(false);

      // 2) Esc 关闭 /model（未 resize）：回到主输入框，且启动前滚动缓冲锚行完整保留（零 3J 清缓冲）
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'inline 100×30 /model 收层回主输入框',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('切换模型')) && lines.some(isComposerLine),
      );
      expect(alternateOn(session.name)).toBe('0');
      expect(captureWithHistory(session.name)).toContain('PICKER-SCROLLBACK-ANCHOR');
      // 收层非清屏回填（冷读第 2 轮清偿——修前：收层后仅余屏顶数行旧内容、输入框上方 19 行空洞）：
      // 末段对话紧邻输入框——最后一条 /pwd 回执在输入框之上（隔区底空行与间隔行），其上连续铺满
      const closedWide = captureLines(session.name);
      const closedComposerRow = closedWide.findIndex(isComposerLine);
      // 固定区 5 行（输入框 3 行〔上垫 + › 行 + 下垫〕+ 状态行 2 行）+ 间隔行 1 + 区底空行 1：
      // `isComposerLine` 匹配输入框中行（index 26）→ 上垫 25、间隔 24、区底 23、对话末行 22（/pwd 折行尾段）、21（路径首行）
      expect(closedComposerRow).toBeGreaterThanOrEqual(25);
      expect(closedWide[closedComposerRow - 2] ?? '').toMatch(/^\s*$/); // 间隔行素空
      expect(closedWide[closedComposerRow - 3] ?? '').toMatch(/^\s*$/); // 区底空行（稳态——下一落笔位）
      expect(closedWide.slice(closedComposerRow - 6, closedComposerRow - 3).join('\n')).toContain(
        'tui-tmux-picker-inline-ws-',
      );
      for (let row = closedComposerRow - 14; row <= closedComposerRow - 4; row++) {
        expect((closedWide[row] ?? '').trim(), `row ${row}`).not.toBe(''); // 末段连续铺满、零空洞
      }

      // 3) 缩窗至 56×20 再开 /model：窄窗描述折至下方说明位且与 notice 并显、页脚保住 s 仅本会话、零 1049
      expect(tmux(['resize-window', '-t', session.name, '-x', '56', '-y', '20']).status).toBe(0);
      await waitForScreen(
        'inline 缩窗至 56×20 就绪',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.length === 21, // capture-pane 末带换行 → 20 行 + 尾空串
      );
      await sleep(300); // 越过 75ms resize 权威重建窗
      // 短回执锚（单行可容于 56 列——与 owned 段 owned-narrow-anchor 同形）：56×20 下面板占满外硬帽，
      // 以它证「面板上方保留可见转录行」
      sendLiteral(session.name, '/rename inline-narrow-anchor');
      sendKey(session.name, 'Enter');
      await waitForScreen('inline 短回执锚落屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('inline-narrow-anchor')),
      );
      sendLiteral(session.name, '/model');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        'inline 56×20 /model 窄矮屏呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.length === 21 &&
          lines.some((line) => line.includes('切换模型')) &&
          lines.some((line) => line.includes('s 仅本会话')),
      );
      expect(alternateOn(session.name)).toBe('0');
      const narrowLines = captureLines(session.name);
      const narrowText = narrowLines.join('\n');
      expect(narrowText).toContain('128K 上下文'); // 窄窗描述不消失（折底并显）
      expect(narrowText).toContain('仅显示已配置渠道的模型'); // 视图 footerNote 不被覆盖
      expect(narrowText).toContain('s 仅本会话'); // 关键次要动作不被截掉
      expect(narrowLines[19] ?? '').toMatch(/Auto|工作区写/); // 底栏仍在屏底（行 20）
      // 面板锚底（标题不在屏顶）+ 窄窗所选描述与视图说明上下并显的行序（冷读第 1 轮清偿：
      // 全屏串 toContain 不辨行序——描述须在屏内且先于 footerNote 首行）
      const narrowTitleRow = narrowLines.findIndex((line) => line.includes('切换模型'));
      const narrowDescRow = narrowLines.findIndex((line) => line.includes('128K 上下文'));
      const narrowNoteRow = narrowLines.findIndex((line) => line.includes('仅显示已配置渠道的模型'));
      expect(narrowTitleRow).toBeGreaterThan(0);
      expect(narrowDescRow).toBeGreaterThan(0);
      expect(narrowDescRow).toBeLessThan(narrowNoteRow);
      expect(narrowNoteRow).toBeLessThan(19); // 说明位在底栏之上
      expect(narrowLines.findIndex((line) => line.includes('s 仅本会话'))).toBeGreaterThan(narrowNoteRow); // 页脚提示在说明位之下
      // 面板占满外硬帽时标题之上保留可见转录行（冷读第 2 轮清偿——07 篇 L220 ①「保转录区至少 1 行」；
      // 修前 row 0 是空白间隔行、零对话可见，`narrowTitleRow > 0` 被空白行假绿满足）
      expect(narrowTitleRow).toBe(1);
      expect(narrowLines[0] ?? '').toContain('inline-narrow-anchor');
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'inline 56×20 /model 收层回主输入框',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('切换模型')) && lines.some(isComposerLine),
      );
      expect(alternateOn(session.name)).toBe('0');
      // 收层回填：末段对话紧邻输入框（输入框中行之上：上垫 + 间隔 + 区底空行 → 末段正文紧邻其上）
      const closedNarrow = captureLines(session.name);
      const closedNarrowComposerRow = closedNarrow.findIndex(isComposerLine);
      expect(closedNarrowComposerRow).toBeGreaterThanOrEqual(15);
      expect(closedNarrow[closedNarrowComposerRow - 4] ?? '').toContain('inline-narrow-anchor');

      // 4) 56×20 开 /theme（窄窗堆叠预览占满外硬帽）按 ctrl+y：回执落转录行（row 0）、面板标题行零污染
      //    （冷读第 2 轮清偿——修前滚动区恰为间隔行本身：回执直接覆写间隔行、连写即覆写面板顶行）
      sendLiteral(session.name, '/theme');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        'inline 56×20 /theme 贴底呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) => lines.length === 21 && lines.some((line) => line.includes('选择主题')),
      );
      const themeOpen = captureLines(session.name);
      const themeTitleRow = themeOpen.findIndex((line) => line.includes('选择主题'));
      expect(themeTitleRow).toBe(1);
      expect(themeOpen[0] ?? '').toContain('inline-narrow-anchor');
      sendKey(session.name, 'C-y');
      await waitForScreen('inline 56×20 /theme ctrl+y 回执落屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('已复制主题名')),
      );
      const themeCopied = captureLines(session.name);
      expect(themeCopied[0] ?? '').toContain('已复制主题名'); // 回执落转录行
      expect(themeCopied[1] ?? '').toContain('选择主题'); // 面板标题行完整——未被回执覆写
      expect(themeCopied[19] ?? '').toMatch(/Auto|工作区写/);
      expect(captureWithHistory(session.name)).toContain('inline-narrow-anchor'); // 驻留行让位入 scrollback——零丢行
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'inline 56×20 /theme 收层回主输入框',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('选择主题')) && lines.some(isComposerLine),
      );
      expect(alternateOn(session.name)).toBe('0');
    },
    120_000,
  );

  it.skipIf(!hasUsableTmux())(
    'owned 模式 100×30 与 56×20：/model 贴底锚定、转录可见、56×20 解除 ownedCap 二次夹紧且窄窗描述与 s 仅本会话齐全',
    async () => {
      const session = startMultiModelSession('owned', 100, 30);
      await waitForStartup(session.name);
      sendLiteral(session.name, '/pwd');
      sendKey(session.name, 'Enter');
      await waitForScreen('owned /pwd 回执落屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('tui-tmux-picker-owned-ws-')),
      );
      // 短回执锚（单行可容于 56 列）：56×20 下面板上方仅余 1 行转录——以它证「面板上方保留可见转录行」
      //（`/pwd` 回执在 56 列下折行，可视尾行只剩路径尾段，不可作稳定锚）
      sendLiteral(session.name, '/rename owned-narrow-anchor');
      sendKey(session.name, 'Enter');
      await waitForScreen('owned 短回执锚落屏', STEP_TIMEOUT_MS, session.name, (lines) =>
        lines.some((line) => line.includes('owned-narrow-anchor')),
      );

      // 1) 100×30 打开 /model：贴底替换 composer、上方转录可见、可见行 > 8
      sendLiteral(session.name, '/model');
      sendKey(session.name, 'Enter');
      await waitForScreen(
        'owned 100×30 /model 贴底呈现',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.some((line) => line.includes('切换模型')) &&
          lines.some((line) => line.includes('openai/gpt-4o (current)')) &&
          lines.some((line) => line.includes('s 仅本会话')),
      );
      expect(alternateOn(session.name)).toBe('1');
      const wideLines = captureLines(session.name);
      const wideTitleRow = wideLines.findIndex((line) => line.includes('切换模型'));
      const wideFooterRow = wideLines.findIndex((line) => line.includes('工作区写'));
      expect(wideTitleRow).toBeGreaterThan(2);
      expect(wideFooterRow).toBe(29);
      const aboveWide = wideLines.slice(0, wideTitleRow).join('\n');
      expect(aboveWide).toMatch(/>_ berry-agent|tui-tmux-picker-owned-ws-/);
      const wideItemRows = wideLines
        .slice(wideTitleRow, wideFooterRow)
        .filter((line) => /openai\/|anthropic\/|── /.test(line));
      expect(wideItemRows.length).toBeGreaterThan(8);
      expect(wideItemRows.some((line) => /^\s*[› ]\s*\d+\./.test(line))).toBe(false);

      // 2) 缩窗至 56×20：ownedCap(13) 二次夹紧已解除，可见条目行 > 3（告别旧 3 行窥孔），窄窗描述 + note + s 仅本会话齐全
      const resized = tmux(['resize-window', '-t', session.name, '-x', '56', '-y', '20']);
      expect(resized.status).toBe(0);
      await waitForScreen(
        'owned 56×20 /model 窄矮屏收敛',
        STEP_TIMEOUT_MS,
        session.name,
        (lines) =>
          lines.length === 21 &&
          lines.some((line) => line.includes('切换模型')) &&
          lines.some((line) => line.includes('s 仅本会话')),
      );
      const narrowLines = captureLines(session.name);
      const narrowTitleRow = narrowLines.findIndex((line) => line.includes('切换模型'));
      const narrowItemRows = narrowLines.slice(narrowTitleRow).filter((line) => /openai\/|anthropic\/|── /.test(line));
      expect(narrowItemRows.length).toBeGreaterThan(3); // 解除 ownedCap 二次夹紧（修前 56×20 仅余 3 行）
      // 面板锚底三证（冷读第 1 轮清偿——07 篇 L220 ⑦「面板锚底、对话可见、下半屏无死黑」）：
      // 标题不在屏顶、面板上方保留可见转录行、状态行贴第 20 行（下方无空黑行）
      expect(narrowTitleRow).toBeGreaterThanOrEqual(1);
      expect(narrowLines.slice(0, narrowTitleRow).join('\n')).toMatch(/owned-narrow-anchor/);
      expect(narrowLines[19] ?? '').toMatch(/Auto|工作区写/);
      const narrowText = narrowLines.join('\n');
      expect(narrowText).toContain('128K 上下文');
      expect(narrowText).toContain('仅显示已配置渠道的模型');
      expect(narrowText).toContain('s 仅本会话');
      // 窄窗所选描述与视图说明上下并显的行序（描述在上、footerNote 首行在下、页脚提示更下）
      const narrowDescRow = narrowLines.findIndex((line) => line.includes('128K 上下文'));
      const narrowNoteRow = narrowLines.findIndex((line) => line.includes('仅显示已配置渠道的模型'));
      expect(narrowDescRow).toBeGreaterThan(0);
      expect(narrowDescRow).toBeLessThan(narrowNoteRow);
      expect(narrowNoteRow).toBeLessThan(19); // 说明位在底栏之上
      expect(narrowLines.findIndex((line) => line.includes('s 仅本会话'))).toBeGreaterThan(narrowNoteRow);

      // 3) Esc 关闭 /model → 主输入框复现
      sendKey(session.name, 'Escape');
      await waitForScreen(
        'owned /model 收层回主输入框',
        ESC_DISMISS_TIMEOUT_MS,
        session.name,
        (lines) => !lines.some((line) => line.includes('切换模型')) && lines.some(isComposerLine),
      );
    },
    90_000,
  );
});
