/**
 * 工具卡定稿形渲染（07 §4.1 R4 批 10i——三态卡；TUI 对标 Codex 批 3a 规范先行
 * R113 / R114 / R115 / R117 / R118 / R120 翻档同笔——下文旧注与新注冲突处以
 * 「3a 翻档」段为准）。
 *
 * 三态卡头：✓ success（isError=false）/ ✗ error（isError=true）；aborted 在工具
 * 卡腿**不再以 ⏹ 呈现**（R118 ①：⏹ 仅余对话取消瞬时行）——exec 走失败终态
 * （codex mark_failed 同律：折叠卡头 `•` bold + `Exited (status 1)`、展开态收尾
 * `✗ (1) • {时长}`；显式 exitCode 由 bash 协作中止合成 / details.exitCode 上浮），
 * 通用卡走 codex dynamic「Interrupted」形（`•` red bold + 「已中断」+ 说明行
 * 「工具返回结果前已中断」——批内未起跑余量合成结果同形，codex 无此腿非对齐面）。
 *
 * - **exec 族卡头 = Codex compact 形**（TUI 对标 Codex 批 R17 之三 + R28 三态
 *   ——exec-diff-002 / cells-r1-013）：成功 `•` success 色 bold + `Ran` bold；
 *   失败 `•` bold（无前景色——red bold 形属全屏模式 command display cell）+
 *   标题 `Exited (status N)` bold（无码错误族 `Exited`、信号终止 null 形
 *   `Exited（信号终止）`）；在飞活动指示 + `Running` 在 berry 结构不可达（卡恒
 *   定稿后铸、在飞可见性归件 5 面板——诚实缺席）；中止腿随 R118 ① 按 mark_failed
 *   同律走失败终态（`•` bold + `Exited (status 1)`；批内未起跑无码余量走通用
 *   `• 已中断` 形，⏹ 仅余对话取消瞬时行）。`$ ` 命令位符退役
 *   （符号册 `$` 词条翻档）；✓/✗ 符号册对 exec 族卡头位开例外。命令文本经自研
 *   bash 词法器高亮（`bash -lc` 外壳剥除）：折叠态 = 首逻辑行 + 续行轨 `  │ `
 *   （折行帽 2 视觉行 + 溢出省略行——⑦ 维持），多行命令首行尾加 ` …`
 *   （codex tui/src/exec_cell/compact.rs:109-111）；**展开态 = codex detailed
 *   单元格形**（R28 批注——transcript.rs:27-35）：不画 `•` 卡头，命令行 `$ `
 *   accent 起头（提示符位——输入件提示符同键）、续行 4 空格缩进、逻辑行全量
 *   （展开 = 全量律——被帽的命令详情 ctrl+x o 可见，Generic 折叠控件由此诚实）。
 * - **通用工具卡头**（UX 五问题批①）：终态符号 + 工具名（平前景——界面美化
 *   役批② 名不被 dim 淹没）+ 参数简述（dim）。**非内建工具**（名含 `__` 或插件
 *   注册名——R17 之二 / exec-diff-026）：参数简述 = 紧凑 JSON 值（dim）、呈现位
 *   `__` 转写 `.`（数据面不动）、放不下时调用行独立折到 `  └ ` 续行槽（codex
 *   tui/src/history_cell/mcp.rs:181-231 同构）。
 *
 * 卡体两档：缺省**折叠**，`tools.toggle-expand`（Wave 8 R154 起缺省 leader 和弦
 * ctrl+x o）会话级展开（全量行、正常亮度）。exec 族卡体
 * = **exec 输出窗**（R28 折叠形 / R17 之一——exec-diff-005 P0 / exec-diff-050）：
 * 折叠态 = 输出**尾 3 屏行** DIM（首行槽 `  └ `、续行槽 4 空格、逐行叠 DIM 且
 * 保留 SGR 原色——游程源 = 铸卡位 cardBodyStyledOf 的 bodyRuns 单源）、超宽行
 * 尾省略号裁切（裁切行计入隐藏数——compact.rs:20-38）、省略行 `+N 行（<键>
 * 展开）`（键取键位册 tools.toggle-expand 现行缺省——ACTION_CATALOG 单源），
 * 输出全显而命令详情被帽 → Generic 折叠控件 `+ Show details`（layout.rs:52；
 * 输出省略行优先）；展开态 = 全量窗行正常亮度、超宽行折行 + 游程跨折行边界
 * 平移（mapRunsOntoSegment 同款）。**收尾结果行**（展开态——R28 批注 codex
 * detailed transcript.rs:51-65 + R118 ①）：`✓` success bold / `✗ (N)` error bold
 * （中止同失败终态）+ 有时长追加 ` • {时长}` dim；时长与退出码两缺席整行缺席——③ 卡体首行
 * 状态行在折叠态退役、在展开态以本行回归（card.durationMs 消费位）。卡体行
 * 分诊：`Exit code: N` 行两形不入窗（退出状态由卡头标题 / 结果行承载）、
 * `--- stdout ---` / `--- stderr ---` 分节标记不入预览（展开态降 dim 分隔行
 * ——流身份保留）、尾换行伪空行剥除（Rust lines() 同义）。exec 窗归**宿主单源**：
 * 生产装配位
 * 注册的 exec 内建渲染器 renderResult 返回 null 显式让位（R17 之一——渲染器
 * 行集是无色 plain 行，携入即与 bodyRuns 双源）；插件对 bash 注册非 null 行集
 * 仍后写胜出（插件渲染钩子优先律不破）。
 *
 * ⑤（R-5 件 B）：探索组卡折叠态收敛单行 ` • 已探索 N 项 · hint 展开`（• =
 * 语义色、动词 bold、hint dim、无终态符号位）——失败/未完成组不收敛恒逐条
 * 展开（失败可见性优先）；终态符号族 ✓/✗ 恒加 bold（status-style 件 statusStyle
 * 单源——主题 × 状态合流批迁入；R82「status 消费位恒 bold」），⏹ 已随 R118 ①
 * 在工具卡腿退役。exec 折叠组卡（`• Ran N commands`）随 2026-12-02
 * R43 退役（07 §4.1 L196 R29/spec-9 翻档）——非探索 exec 每命令独占一卡按 R28
 * compact 形呈现；探索组失败条目行尾红 `(exit N)` 标注、失败不切窗（spec-7）。
 *
 *
 * diff 档（edit 类工具——patch 体卡；⑥ Codex 样式复刻批 R-5 件 C）：patch
 * 体段结构化（word-diff 件 parsePatchSections）→ 专用卡头（`• ` dim + 动词
 * bold + 路径 + `(+N −M)` 计数红绿——成功卡；失败/中止腿通用头维持）+ 段
 * 几何体（4 空格缩进 + 右对齐行号槽〔edit 回执 startLine 注入，缺席空槽
 * 诚实缺席〕+ 符号列 + 续行对齐内容列 + 行级 bg 色带〔fillBg 尾腿 + 文本
 * extent 洞补——双通道，bg 键缺席腿前景独行〕+ 硬折行〔字素硬切、游程跨
 * 折行边界保留〕+ tab 4 档）；1 删 1 增相邻对词级高亮维持（word-diff 件
 * LCS），孤立删/增整行红/绿；多文件段 `  └` 子头 + 段间空行；非段形回落
 * 通用头 + plain 体。纯函数：同一 (卡数据, columns) 恒同行集（repaint /
 * 回看器同管线零漂移）。
 *
 * 插件卡体（2026-09-17 TUI 余量收官批③——07 §4.1 插件工具渲染钩子签名
 * 钉位）：查表命中且 renderResult 钩子在场 → **每次渲染现调**（定稿渲染与
 * repaint 投影重渲各一次——不缓存、不落 durable、不进事件流，直播路与
 * repaint 恒一致律保持）；返回非空行集 = 插件卡体（tone → 批 10g 语义键
 * 着色直取）。**卡头恒宿主单源形**（终态符号 + 工具名 + 参数简述——终态
 * 判定/中止分档属宿主裁决面，插件不可覆写）。**回落恒在律**：渲染器缺席/
 * 抛错/返回空行集/显式让位（null）/载荷缺席 → 宿主缺省卡体（插件渲染器
 * 结构性不可劣化呈现面）。折叠预览 N=5 与卡体帽 200 行对插件行集同律。
 *
 * 卡面染色带（TUI 对标 Codex 五件批 C 件 R4）：toolCardBg 语义键在场时**整
 * 卡铺底**（卡头 + 卡体——组卡 / exec / diff 档 / 插件卡体 / 回落全变体在
 * renderToolCardStyledLines 出口统一施加），既有前景游程并入 bg（前景律全维
 * 持——分档与语义键引用零改）+ 游程间洞（平前景裸段）补裸 bg 游程；带覆
 * 文本 extent（0..plain.length）非全宽——与 user 块背景带同设计语言；空行
 * 裸行无带。键缺席（16 档降采 / 探测缺席 / 自定义板缺键——resolve 件三形
 * 同落 undefined）恒零施加，既有 runs 形原样（回落恒在律不变）。
 *
 * **卡面底上可读前景**（R82——07 篇 L207 批注「readableColorOn」；主题 × 状态合流批
 * 消费位迁入）：卡面带在场时，主题派生的**次要行前景**（secondary——中止态符号）与
 * **error 行前景**（补丁失败卡头 / 中断卡头 / exec 收尾符号 / 探索组失败标注与诊断
 * 行）经 `onCardFace` 对卡面底做对比校正（不足 4.5 换可读色；终端色板位 0-15
 * 原样保留——内置板 error = ANSI 1 恒不校正）。**工具输出原色与语法高亮色不走
 * 本腿**（件 B 色彩保真——bodyRuns 是异源可写面的原色保真，不参与主题校正）。
 *
 * **3a 翻档（R113 / R114 / R115 / R117 / R118 / R120）**：
 * - 会话级 `tools.toggle-expand` = 相对各卡种缺省翻转（defaultCardExpanded 单源：
 *   exec 单卡／通用卡／补丁失败卡缺省折叠，diff 成功卡与探索组卡缺省展开）；
 * - exec 折叠卡头：单行长命令屏宽整字截断加 `…`（无 `  │ ` 续行——续行槽退归
 *   display 形），多逻辑行首行尾 ` …` + Generic `+ Show details`；
 * - 通用卡折叠分形（R117 ②）：两形卡体均 `  └ ` 首行 + 4 空格续行槽、折宽
 *   `columns − 4`、整窗 DIM、空体 `  └ (无输出)`、Err 腿首行「错误：」dim——
 *   MCP 来源（名含 `__`）头 3 屏行 + `+N 行（键 展开）` 无时长；动态／插件工具形
 *   `  … 前 N 行已隐` + 尾 3 屏行、卡头尾 ` · {时长}` dim；`[EXEC_ABORTED]` 方括号
 *   码在 exec 窗转写为用户面句子；bash 携 details.combinedOutput 按到达序单流渲染；
 * - 探索组卡（R114）：display 形头行 `• 已探索`（`• ` dim + 动词 bold，无 ✓/✗ 与
 *   总计数）+ 全部子行（首行 `  └ ` / 续行 4 空格、`, ` dim 串接、动词 accent bold
 *   〔终裁 27〕、失败条目行尾红 `(exit N)`／grep exit 1 dim）；compact 态头行追加
 *   ` · N 项失败` bold + 头 3 子行 + 省略行（失败组照收敛）；
 * - diff 档（R113 / R115）：成功卡缺省展开全量，主动折叠 = 每文件 `  └ path (+n −m)`
 *   子头恒显 + 非 ctx 前 3 行 + Generic `+ 显示详情`（体行不整面 dim）；补丁应用
 *   失败腿专用失败卡（`✗ 补丁应用失败` + 回执错误文本整窗 dim 诊断窗，折叠头 5 行
 *   / 翻转全量）；行号槽派生定值（亮板槽 bg `#aceebb`／`#ffcecb` + 前景 `#1f2328`、
 *   暗板槽 DIM——theme/palette diffGutterStyle 单源）；增删锚段语法色均不叠 dim、
 *   hunk 内词法 carry 态按行序传递、超 512 KiB 或 10 000 行整段跳过高亮；
 * - R120：插件可声明 `face: { verb, targetArg? }`，宿主渲染卡头 `✓ {verb} {target}`
 *   （终态符号与中止分档仍归宿主裁决，未声明者恒形）。
 */
import {
  DIM_STYLE,
  ellipsize,
  sanitizeDisplayText,
  stringWidth,
  styleEquals,
  truncateToWidth,
  wrapText,
  type CellStyle,
  type ColorValue,
} from '../../engine/index.js';
import {
  diffColor,
  diffGutterStyle,
  readableColorOn,
  statusStyle,
  type ResolvedTheme,
  type StatusTone,
} from '../theme/index.js';
import { capStyledLine, clampRuns, parseAnsiRuns, type StyledLine, type StyleRun } from '../backend/ansi-rows.js';
import { mapRunsOntoSegment, wrapByGraphemes, wrapTextSegments } from './wrap.js';
import { ACTION_CATALOG } from '../keys/registry.js';
import {
  exceedsHighlightLimits,
  highlight,
  languageForPath,
  resolveSpec,
  tokenizeLine,
  tokenStyle,
  type CarryState,
  type HighlightToken,
  type LanguageSpec,
} from '../markdown/highlight/index.js';
import { diffWords, parsePatchSections, type PatchSection } from './word-diff.js';
import { lookupToolRenderer, type RendererLine, type ToolRenderResultInput } from '../../renderers.js';
import { toolFaceZh } from '../../../contracts/index.js';

/** 卡终态（↔ ToolResultMessage isError / details.aborted 的呈现分档） */
export type ToolCardStatus = 'success' | 'error' | 'aborted';

/**
 * 探索组条目（07 §4.1 V-3 注⑩ 探索组卡批词条——窗收口时从 toolCall 参数 +
 * toolResult 终态铸入）：**归并住铸卡位**——同工具 ∧ 相邻 ∧ 双侧成功的条目
 * 归并一 entry（args 保序去重——Codex `Read a, b` 同构）、失败/中止条目恒
 * 独立行（可见性优先）。
 */
export interface ExploringGroupEntry {
  /** 工具名原始值（数据面保原始名——toolFaceZh 分层律；read/ls/find/grep） */
  readonly tool: string;
  /** 参数摘要（键序表产物：read `[path]` / ls `[path ?? '.']` / find·grep `[pattern, path?]`；归并行 = 保序去重并集） */
  readonly args: readonly string[];
  /** 条目终态（组级最差态聚合 + 失败/中断标注的数据源） */
  readonly status: ToolCardStatus;
  /**
   * 退出码（R43——07 §4.1 L196 R29/spec-7 翻档：失败 / 中止条目回执首行
   * `Exit code: N` 解析值；缺席 = 无码形〔内建工具 `[CODE]` 回执 / 信号终止〕；
   * 成功条目不铸——零码不显）。呈现位 = 行尾 ` (exit N)` 标注（search〔grep〕
   * exit 1 取 dim）。
   */
  readonly exitCode?: number;
  /** 错误首行（error 态嵌套诊断行数据源；缺席 = 无诊断行） */
  readonly errorFirstLine?: string;
}

/**
 * 探索组卡数据（07 §4.1 V-3 注⑩ 探索组卡批词条——tool-card 块组变体）：count =
 * 窗内已完成配对条目数 N（**归并前**——卡头 `已探索 N 项` 消费）；entries = 归并后
 * 行数据源（渲染位零算法——组数据是摘要终形）。exec 折叠组数据随 R43 退役
 * （`• Ran N commands` 组卡形不在类型面——非探索 exec 每命令独占一卡，codex
 * tui/src/exec_cell/model.rs:111-135 add_call 仅探索 cell 接探索调用）。
 */
export interface ToolCardExploringGroupData {
  readonly kind: 'exploring';
  readonly count: number;
  readonly entries: readonly ExploringGroupEntry[];
}

/** 组卡数据（R43 起仅探索一族——判别位 kind 保留供渲染分诊与退役锁） */
export type ToolCardGroupData = ToolCardExploringGroupData;

/**
 * 折叠档预览帽（UX 五问题批⑤——帽值语义翻**总帽 5**）：修前语义 = 尾 5 行
 * 滑窗（只见尾不见头）；现语义 = 「头 2 + 省略行 + 尾 2」中段截断形，总视觉
 * 行数 ≤ 5。省略行提示真键位（tools.toggle-expand——toggleHint 随册注入）。
 */
export const CARD_PREVIEW_LINES = 5;

/** 卡体存账行帽（尾留——超帽截头保尾：预览取尾行、展开档亦不失最近输出） */
export const CARD_BODY_MAX_LINES = 200;

/**
 * 卡体存账窗头/尾配额（挖掘 38 轮件 B——头尾化）：超帽形 = 头 100 + 省略
 * 标记行 + 尾 100。内容行保留帽 CARD_BODY_MAX_LINES=200 语义维持（100+100），
 * 标记行帽外不计——总账 201 行与修前形同账（修前 = 标记 + 尾 200 同 201）。
 */
export const CARD_BODY_HEAD_LINES = CARD_BODY_MAX_LINES / 2;
export const CARD_BODY_TAIL_LINES = CARD_BODY_MAX_LINES - CARD_BODY_HEAD_LINES;

/**
 * 卡体省略标记文案（件 B——头尾化后「中段已省」：头已保留，「前文已省」
 * 失实翻档）。cardBodyOf 主位 + 组卡体/探索组体/插件体三同律位单源。
 */
export function cardBodyOmissionMarker(dropped: number): string {
  return `⋯（中段已省 ${dropped} 行）`;
}

/** 卡体单行帽值（码点——挖掘 38 轮件 C：超帽行行内头尾截断防折行材料化风暴） */
export const CARD_BODY_LINE_MAX_CODEPOINTS = 2000;

/** 行内截断头尾配额（各半——头 1000 + ⋯ + 尾 1000） */
const CARD_BODY_LINE_HALF = CARD_BODY_LINE_MAX_CODEPOINTS / 2;

/**
 * 单行超长帽（挖掘 38 轮件 C）：>2000 码点行 → 头 1000 + ⋯ + 尾 1000
 * （总长 2001 码点）。折行材料化防线——64KiB 单行不进存账窗（否则
 * wrapText 每帧折出数百视觉行）；码点阵切片防代理对撕裂（[...str]
 * spread 形——sanitizeNotifyText 码点帽同律）。行内 ⋯ 截断记号与行级
 * 「中段已省」省略标记分立：行级 = 行数帽标记、行内 = 单行截断记号。
 */
export function capLongLine(text: string): string {
  const cps = [...text];
  if (cps.length <= CARD_BODY_LINE_MAX_CODEPOINTS) return text;
  return [...cps.slice(0, CARD_BODY_LINE_HALF), '⋯', ...cps.slice(-CARD_BODY_LINE_HALF)].join('');
}

/**
 * 插件渲染腿载荷（renderResult 现调事实——toolName 单源 = card.name 故载荷
 * 不含名）。由 transcript 落卡时从 toolCall 参数与 toolResult 消息面铸入；
 * 缺席 = 无插件腿走宿主缺省卡体。
 */
export type ToolCardRenderInput = Omit<ToolRenderResultInput, 'toolName'>;

/** 卡渲染视图面（块数据与本件渲染的窄接口） */
export interface ToolCardView {
  readonly name: string;
  readonly brief: string;
  readonly status: ToolCardStatus;
  /** 卡体行（result 文本或 edit 的 patch 体——cardBodyOf 产物） */
  readonly body: readonly string[];
  /**
   * 卡体按行旁挂 ANSI 游程（挖掘 49 轮件 B）：cardBodyStyledOf 产物 runs 席
   * ——与 body 等长对齐；null = 单色行（游程缺席/触帽丢弃）；整席缺席
   * （diff 档 / 插件腿 / 旧 durable 投影）= 渲染面回落单色（renderPlainBodyLines
   * 保锚判据结构性不中——零消费位改写）。bash exec 窗同源消费（TUI 对标
   * Codex 批 R17 之一——铸卡位去 bash 排除；折叠叠 DIM / 展开原色 / 折行平移）。
   */
  readonly bodyRuns?: readonly (readonly StyleRun[] | null)[];
  /** diff 档旗标（true = body 是 patch 体——⑥ 段几何渲染） */
  readonly diff: boolean;
  /**
   * 补丁应用失败专卡旗标（R113 ②——07 §4.1 L196）：`isEditPatch && status === 'error'`
   * 时由铸卡位设 `diff: false` + `patchFailed: true`，渲染 ` ✗ 补丁应用失败` 专用头 +
   * 回执错误文本诊断窗（折叠头 5 行整窗 dim / 翻转全量；空文本 `  └ （无错误详情）`）。
   */
  readonly patchFailed?: boolean;
  /**
   * 显式退出码（R118 ①——exec 协作中止合成 exitCode: 1 或 bash details.exitCode）：
   * 优先于卡体 `Exit code: N` 文本行解析。
   */
  readonly exitCode?: number;
  /**
   * 传输/调用级错误旗标（R117 乙 B3——MCP bridge 断开/超时/RPC 失败经
   * details.transportError === true 透传）：为真时通用卡首行前置「错误：」dim，
   * 与工具自身返回 `isError: true` 正文（无前缀）区分。
   */
  readonly transportError?: boolean;
  /**
   * diff 档行号序列（07 §4.3 ⑥——edit 成功回执 operations 段序注入）：与
   * patch 段序同源对齐，update 段取 startLine（1-based 旧侧起点）、add/delete
   * 段 undefined。整席缺席（失败/中止/回执非法形）= 行号槽空白整列（诚实
   * 缺席非伪号——apply_patch 文法无 @@ hunk 头，渲染面不可推导 Update 偏移）。
   */
  readonly diffStartLines?: ReadonlyArray<number | undefined>;
  readonly expanded: boolean;
  readonly theme: ResolvedTheme;
  /**
   * 执行时长 ms（挖掘 49 轮件 C——铸卡位：主位 = bash 真执行时长
   * ExecResult.durationMs 经 toolResult.details 上浮；回退档 = 时戳差值近似）。
   * 消费位 = exec 展开态收尾结果行 ` • {时长}` dim（TUI 对标 Codex 批 R28 批注
   * ——③ 卡体首行状态行在折叠态退役、在展开态以结果行回归）；折叠态零消费。
   */
  readonly durationMs?: number;
  /**
   * 展开键提示（`tools.toggle-expand` 键名——预览省略行文案随册；keyText(动作id) 动态取）。
   * 三态可区分（07 篇 L253 落码注⑥——Wave 8 R152 ① 显式解绑后的显示消费位）：
   * 非空 = 键名；**空串 = 已解绑**（`[]` 后 keyText 返空串——提示段整段不出，不得
   * 回退册缺省键名：键已不工作）；**缺席 = 未注入**（直调面 / 回看器复用零注入——
   * 回退册缺省首键，ACTION_CATALOG 单源）。修前空串即回退册缺省（显式解绑后仍示
   * 「ctrl+x o 展开」）、缺席则出「undefined 展开」。
   */
  readonly toggleHint?: string;
  /** 插件渲染腿载荷（07 §4.1 钉位注——缺席 = 宿主缺省卡体） */
  readonly renderInput?: ToolCardRenderInput;
  /**
   * 组卡数据（ToolCardGroupData——07 §4.1 V-3 注⑩ 探索组卡批词条；exec 折叠组
   * 随 2026-12-02 R43 退役）：在场 = 探索组卡变体（卡头 `• 已探索 N 项` + 逐条
   * 子行）；缺席 = 单卡三态形（R4 既有律——exec 族每命令独占一卡）。
   * 组卡是宿主组级聚合面——不铸 renderInput（插件腿不进组卡）。
   */
  readonly group?: ToolCardGroupData;
}

/**
 * 各卡种缺省展开态单源判据（R113 / R122——07 §4.1 L196 & L211）：
 * - 探索组卡：缺省展开全子行（R114 Terminal display 形）；
 * - diff 成功卡：缺省展开全量（R113 ① PatchHistoryCell display 形）；
 * - exec 单卡 / 通用卡 / 补丁失败卡 / 其余：缺省折叠。
 * 会话级 `tools.toggle-expand` 位语义 = 相对本缺省值翻转（`default !== flipped`）。
 */
export function defaultCardExpanded(card: Pick<ToolCardView, 'diff' | 'status' | 'group'>): boolean {
  if (card.group !== undefined) return true;
  if (card.diff && card.status === 'success') return true;
  return false;
}

/** 终态符号（卡头首段——状态分档可辨形；注⑩：失败位 ✗ 形〔✖ 退役〕；R118：⏹ 在工具卡腿退役，aborted 兜底同失败 `✗`） */
const STATUS_SYMBOL: Readonly<Record<ToolCardStatus, string>> = { success: '✓', error: '✗', aborted: '✗' };

/**
 * 卡面底上可读前景（R82——07 篇 L207 批注「readableColorOn」；主题 × 状态合流批
 * 消费位）：主题派生的前景按其实际落底（toolCardBg 卡面带）做对比校正——不足
 * 4.5 时 truecolor 端点搜索 / 256 档滤后最近邻；终端色板位 0-15 原样保留（终端
 * 自有色不校正——内置板 error = ANSI 1 恒不变）。卡面带缺席（16 档 / 探测缺席 /
 * 自定义板缺键）零改——前景原样。探测缺席形（无 OSC 10 前景）与卡面纯函数结构
 * 一致：带上游程只校正「已在场」的主题前景，终端缺省前景位（无 fg）不代填。
 */
function onCardFace(fg: ColorValue, theme: Readonly<ResolvedTheme>): ColorValue {
  const bg = theme.toolCardBg;
  return bg === undefined ? fg : (readableColorOn(fg, bg, theme.depth) ?? fg);
}

/**
 * 终态 / error 行样式（status 单源工厂 + 卡面可读校正）：`statusStyle` 恒 bold
 * （R82「status 消费位恒 bold」——通用卡头 ✓／✗、exec 展开收尾符号、补丁失败
 * 卡头、中断卡头）；fg 在场再经 `onCardFace` 对卡面底校正（Attention 档亮底
 * fg 缺席形只 bold——本件三态只取 Success / Failure 两档，fg 恒在场）。
 */
function statusStyleOnCard(tone: StatusTone, theme: Readonly<ResolvedTheme>): Readonly<CellStyle> {
  const style = statusStyle(tone, theme);
  return style.fg === undefined ? style : Object.freeze({ ...style, fg: onCardFace(style.fg, theme) });
}

/**
 * 内建工具族名册补集（TUI 对标 Codex 批 R17 之二——非内建工具紧凑 JSON 卡头
 * 形的分诊判据）：动词映射族（toolFaceZh 映射集七员）之外的宿主会话内建工具
 * 名——exec（bash）/ worktree 三件 / todo / 会话控制三件。名册锚：src/tools/fs.ts
 * （read/write/edit/ls）、src/tools/search.ts（find/grep）、src/tools/worktree.ts
 * （worktree_create/list/clean）、src/conversation/todo.ts（todo）、
 * src/conversation/control-tools.ts（session_send/interrupt/withdraw）；agent 居
 * 动词映射族（V-0 注⑤ 内建族）。新增宿主内建工具须同步入册（tool-card.test
 * 「内建名册对照锁」）。
 */
const EXTRA_BUILTIN_TOOL_NAMES: ReadonlySet<string> = new Set([
  'bash',
  'todo',
  'worktree_create',
  'worktree_list',
  'worktree_clean',
  'session_send',
  'session_interrupt',
  'session_withdraw',
]);

/**
 * 内建工具名判定（呈现位分诊——R17 之二）：名册在内即内建；名含 `__`（MCP
 * 复合名 `<server>__<tool>`）恒非内建（插件注册名的判别位——数据面复合名只在
 * 暴露面，plugins/mcp/tools.ts mcpToolKey）。
 */
export function isBuiltinToolName(name: string): boolean {
  if (name.includes('__')) return false;
  return EXTRA_BUILTIN_TOOL_NAMES.has(name) || toolFaceZh(name) !== name;
}

/**
 * 工具名呈现位显示名：内建族动词转写（toolFaceZh 分层律）+ 复合名 `__` →
 * `.`（R17 之二——codex `server.tool` 形；数据面不动）。消费位 = 通用卡头名段
 * 与 transcript 孤儿 ⚙ 简行。
 */
export function toolDisplayName(name: string): string {
  return toolFaceZh(name).replaceAll('__', '.');
}

/**
 * 展开键提示（键位册 `tools.toggle-expand`——三态单源，ToolCardView.toggleHint 注）：
 * 非空 = 注入键名原样；空串 = 已解绑 → 返空（调用位提示段整段不出）；缺席 = 未注入
 * → 回退取册缺省首键（ACTION_CATALOG 单源不写死——直调面零回归）。
 */
function expandHintOf(toggleHint: string | undefined): string {
  if (toggleHint !== undefined) return toggleHint;
  return ACTION_CATALOG.find((action) => action.id === 'tools.toggle-expand')?.keys[0] ?? '';
}

/**
 * 输出护栏注记行识别（V-2 笔2 注④双轨分层）：pipeline 固定链尾步对超帽
 * 文本产物追加 `[输出 N 字节超 M 字节上限，已保尾截断…]` 注记行（含外溢
 * 路径形——04 §7 模型面语义不动：模型循路径自取全文的指令面）。用户面
 * 呈现层对该行做转写（字节计量 → 行计量人读形），勿直改 pipeline 注记。
 */
const GUARD_NOTE_PATTERN = /^\[输出 \d+ 字节超 \d+ 字节上限，已保尾截断[^\n]*$/;

/**
 * 护栏注记呈现层转写（注④——纯函数）：剥字节注记行、前置 `⋯ +N 行`
 * （N = 实际保留行数现算——「此下共 N 行」的省略提示形）。注记自带的排版
 * 空行（pipeline 形 `产物\n\n[输出…]`）随注记一并收口；产物正文的空行
 * **保留**（全量去空行越界修）。无注记原样返回（regex 不中零改写——非
 * 护栏产物不受影响）。
 */
export function humanizeGuardedOutput(text: string): string {
  if (!text.includes('[输出 ')) return text; // 速径：无注记候选零成本
  const raw = text.split('\n');
  if (!raw.some((line) => GUARD_NOTE_PATTERN.test(line))) return text; // 无命中原样（速径含 '[输出 ' 但 regex 不中——非护栏产物）
  // 只剥注记行 + 其邻接排版空行段（正文空行保留——N 按实际保留行数计）
  const kept = raw.filter((line, i) => !GUARD_NOTE_PATTERN.test(line) && !(line === '' && noteAdjacent(raw, i)));
  return kept.length === 0 ? '' : `⋯ +${kept.length} 行\n${kept.join('\n')}`;
}

/**
 * 空行的注记邻接判词（pipeline.ts 注记形 `产物\n\n[输出…]`——`\n\n` 铸出的
 * 排版空行段）：空行下方穿过连续空行后直通注记行即属邻接段（tail 末自带
 * `\n` 时注记前成段多行同剥）。修前 `line !== ''` 全量去空行越界——正文
 * 空行被抹且 N 只计非空行失真；本判词把剥除面收口到注记自带排版空行。
 */
function noteAdjacent(raw: readonly string[], i: number): boolean {
  for (let j = i + 1; j < raw.length; j++) {
    if (raw[j] === '') continue; // 连续空行段内继续下探
    return GUARD_NOTE_PATTERN.test(raw[j]!); // 段下首个非空行定分：注记 = 邻接、正文 = 保留
  }
  return false; // 下方全空行（文末）——非注记邻接，正文空行保留
}

/** 卡体文本 → 存账行（头尾存账帽——件 B：超帽头 100 + 标记 + 尾 100；护栏注记先转写） */
export function cardBodyOf(text: string): readonly string[] {
  // 单行帽先行（件 C——行内头尾截断；护栏注记已在 humanize 转写位消化不受截）
  const lines = humanizeGuardedOutput(text).split('\n').map(capLongLine);
  if (lines.length <= CARD_BODY_MAX_LINES) return lines;
  const dropped = lines.length - CARD_BODY_MAX_LINES;
  return [
    ...lines.slice(0, CARD_BODY_HEAD_LINES),
    cardBodyOmissionMarker(dropped),
    ...lines.slice(-CARD_BODY_TAIL_LINES),
  ];
}

/**
 * 带样式卡体（挖掘 49 轮件 B——工具输出 ANSI 色彩保真）：lines 与
 * cardBodyOf 同律存账行（呈现面零漂移——plain 恒剥后纯文本），runs 按行
 * 旁挂 SGR 解析游程。铸卡一次解析、渲染位零再解析（durable 行集 + 游程
 * 同源——锚漂移结构性不可能）。
 */
export interface StyledCardBody {
  /**
   * 存账行（parseAnsiRuns 剥后 plain）：无 ESC 输入与 cardBodyOf 逐字节
   * 一致；带 ESC 输入为剥后净化形（呈现面零漂移——渲染位 wrapText 内嵌
   * sanitize 同律，视觉行恒等；存账净化翻档——摘要位正则可靠化）
   */
  readonly lines: readonly string[];
  /** 按行旁挂游程：null = 单色行；与 lines 等长对齐 */
  readonly runs: readonly (readonly StyleRun[] | null)[];
}

/**
 * 卡体文本 → 带样式行集（挖掘 49 轮件 B）：cardBodyOf 的样式保真变体。
 * 管线 = humanize 转写 → 逐行 parseAnsiRuns（plain 剥后 + SGR 游程）→
 * 单行帽/行帽两截断面弃色。四边界诚实降级（弃色不丢字）：
 * - humanize 转写发生 → runs 整体丢弃（行集已变化——护栏超帽产物罕见形，
 *   逐行保锚复杂度不值得，保守全弃）；
 * - 单行帽触发（capLongLine 截断改写）→ 该行 runs 丢弃；
 * - 行帽省略标记行 → null（宿主铸入行无原色）；
 * - 空游程席归 null（省内存——与「无色行」语义同形）。
 * 折行降级不在此位：渲染位 renderPlainBodyLines 保锚判据自判（本位产
 * 原行原锚，折行发生与否是屏宽事）。
 */
export function cardBodyStyledOf(text: string): StyledCardBody {
  // humanize 转写旗：转写发生 = 行集变化（剥注记行 + 前置 ⋯ 行）→ runs 整体丢弃
  const humanized = humanizeGuardedOutput(text);
  const transformed = humanized !== text;
  const lines: string[] = [];
  const runs: (readonly StyleRun[] | null)[] = [];
  for (const parsed of humanized.split('\n').map(parseAnsiRuns)) {
    // 单行帽（件 C 同律）：截断改写发生 = 游程锚失真 → 该行弃色
    const capped = capLongLine(parsed.plain);
    lines.push(capped);
    runs.push(transformed || capped !== parsed.plain || parsed.runs.length === 0 ? null : parsed.runs);
  }
  if (lines.length <= CARD_BODY_MAX_LINES) return { lines, runs };
  // 行帽（头 100 + 标记 + 尾 100）：保留行 runs 按行携带天然成立，省略标记行 null
  const dropped = lines.length - CARD_BODY_MAX_LINES;
  return {
    lines: [
      ...lines.slice(0, CARD_BODY_HEAD_LINES),
      cardBodyOmissionMarker(dropped),
      ...lines.slice(-CARD_BODY_TAIL_LINES),
    ],
    runs: [...runs.slice(0, CARD_BODY_HEAD_LINES), null, ...runs.slice(-CARD_BODY_TAIL_LINES)],
  };
}

/**
 * diff 档卡体存账行帽（挖掘 48 轮件 A——07 §4.1 翻档）：edit patch 体行帽
 * 2000 分立（头 1000 + 省略标记 + 尾 1000），cardBodyOf 主位与三同律位维持
 * 帽 200。动因 = 超帽 patch 中段在存账层永久不可见（ctrl+x o 展开只渲染帽内
 * 存账行——/diff 副屏虽全量，主屏滚动回看审不到中段）；2000 档宽松 10 倍
 * （审阅价值面）同时保住行集内存与帧面有界（诚实降级维持标记措辞单源）。
 */
export const DIFF_BODY_MAX_LINES = 2000;

/** diff 档卡体存账窗头/尾配额（各半——头 1000 + 省略标记 + 尾 1000；标记帽外不计同律） */
export const DIFF_BODY_HEAD_LINES = DIFF_BODY_MAX_LINES / 2;
export const DIFF_BODY_TAIL_LINES = DIFF_BODY_MAX_LINES - DIFF_BODY_HEAD_LINES;

/**
 * edit patch 体 → 存账行（48 轮件 A——diff 档分立帽 2000）。**不走
 * humanizeGuardedOutput**：护栏注记转写是 exec 输出面语义，patch 是模型
 * 参数面——保真原样（病态无前缀 ctx 行以「[输出」起头命中 ^ 锚时不剥不
 * 转写，较修前更正确）；单行帽 capLongLine 维持（二层保险语义不破）。
 */
export function diffBodyOf(text: string): readonly string[] {
  const lines = text.split('\n').map(capLongLine);
  if (lines.length <= DIFF_BODY_MAX_LINES) return lines;
  const dropped = lines.length - DIFF_BODY_MAX_LINES;
  return [
    ...lines.slice(0, DIFF_BODY_HEAD_LINES),
    cardBodyOmissionMarker(dropped),
    ...lines.slice(-DIFF_BODY_TAIL_LINES),
  ];
}

/** exec 族卡头行集（compact 形——折叠/展开两档见 renderExecHeader） */
interface ExecHeader {
  readonly lines: readonly StyledLine[];
  /** 折叠态命令详情被帽（多行 / 续行溢出 / 首行被裁）——Generic 折叠控件判据（展开态恒 false） */
  readonly hiddenDetails: boolean;
}

/**
 * 工具卡 → 带样式行集。卡头行恒在场且**恒受屏宽帽**（2026-09-20 TUI 修复组
 * 1 批 F6——超长名/简述整行截断 capStyledLine，游程同步钳制）。
 *
 * 卡头两形：exec 族卡头 = Codex compact 形（`•` 三态 + 标题 + 命令首行——
 * renderExecHeader；命令缺席回落通用头）；其余工具 = 通用卡头（符号语义色 +
 * 工具名平前景 + 参数简述 dim；非内建工具放不下折 `  └ ` 续行槽——R17 之二）。
 *
 * 卡体：exec 族（插件腿缺席——插件渲染钩子优先律维持）= exec 输出窗（renderExec
 * Window：折叠尾 3 屏行 DIM / 展开全量正常亮度——R28）；diff 档段形 = 段几何体；
 * 通用路 = 插件腿 ?? plain 体（bodyRuns 旁挂——件 B 色彩保真，缺席形回落单色）
 * 折叠走 previewWindow 中段截断（非 exec 族卡体折叠形维持）。exec 展开态追加
 * 收尾结果行（R28——③ 状态行在折叠态退役、展开态以结果行回归）。插件腿现调在卡体源选择之前
 * （07 钉位注）——命中即插件卡体，回落形（缺席/抛错/空行集/null 让位/载荷
 * 缺席）与宿主缺省同走下方各档渲染。
 */
export function renderToolCardStyledLines(card: ToolCardView, columns: number): StyledLine[] {
  // 组卡变体先分诊（R114 探索组卡 display / compact 两形）
  if (card.group !== undefined) {
    return renderGroupCardStyledLines(card, card.group, columns).map((line) => withCardBg(line, card.theme.toolCardBg));
  }
  // R113 ② 补丁应用失败专用卡（isEditPatch && status === 'error'）：
  // 头 ` ✗ 补丁应用失败` + 回执错误文本 `  └ ` 整窗 dim（折叠头 5 行 / 翻转全量）
  if (card.patchFailed === true) {
    return renderPatchFailureCard(card, columns).map((line) => withCardBg(line, card.theme.toolCardBg));
  }
  // 终态符号段样式（status 单源工厂——R82「status 消费位恒 bold」；aborted 复用
  // secondary 次文键〔R2 定稿形三态中止卡与次文同档弱存在感〕：非三档之列，bold 律
  // 与工厂产物同形；两键前景均经卡面可读校正）
  const symbolStyle: Readonly<CellStyle> =
    card.status === 'success'
      ? statusStyleOnCard('success', card.theme)
      : card.status === 'error'
        ? statusStyleOnCard('failure', card.theme)
        : Object.freeze({ fg: onCardFace(card.theme.secondary, card.theme), bold: true });
  // R118 ①：中断的通用 Interrupted 形分路先行——含 bash 无合成 exitCode 的批内未起跑
  // 余量合成结果（details 仅 {aborted: true}——codex 无此腿非对齐面）；真跑过被中断的
  // bash 由 bash.ts 合成 exitCode: 1 走下方 exec 失败终态（mark_failed 同律）
  if (card.status === 'aborted' && (card.name !== 'bash' || card.exitCode === undefined)) {
    return renderInterruptedGenericCard(card, columns).map((line) => withCardBg(line, card.theme.toolCardBg));
  }
  const execHeader = card.name === 'bash' ? renderExecHeader(card, columns) : null;
  const headerLines = execHeader?.lines ?? renderGenericHeaderLines(card, columns, symbolStyle);
  // 插件卡体现调（null = 回落——未命中/抛错/空行集/让位/载荷缺席五形同落宿主缺省）
  const pluginBody = renderPluginBodyLines(card, columns);
  // R28 / R117 / R118 分路：bash 卡族（插件腿缺席——插件渲染钩子优先律维持）
  if (card.name === 'bash' && pluginBody === null) {
    const window = renderExecWindow(
      card.body,
      card.bodyRuns,
      columns,
      card.expanded,
      card.toggleHint,
      execHeader?.hiddenDetails ?? false,
    );
    const resultLine = card.expanded ? renderExecResultLine(card) : null;
    return [...headerLines, ...window, ...(resultLine === null ? [] : [resultLine])].map((line) =>
      withCardBg(line, card.theme.toolCardBg),
    );
  }
  // ⑥ diff 档分路（R113 ①③ + R115）：成功卡缺省展开全量；主动折叠按每文件
  // `  └ path (+n −m)` 子头 + 非 ctx 前 3 行 + Generic `+ 显示详情`（体行不整面 dim）
  if (card.diff) {
    const sections = parsePatchSections(card.body.join('\n'));
    if (sections.length > 0) {
      const diffHeaderLines: readonly StyledLine[] =
        card.status === 'success'
          ? [renderDiffHeaderLine(sections, columns, card.theme)]
          : renderGenericHeaderLines(card, columns, symbolStyle);
      const body = renderDiffSectionLines(sections, columns, card.theme, card.diffStartLines, !card.expanded);
      return [...diffHeaderLines, ...body].map((line) => withCardBg(line, card.theme.toolCardBg));
    }
    // 非段形回落（模型坏形防御）：通用头 + 逐行截断裸体
    const bodyLines = card.body.map((line) => {
      const clipped = truncateToWidth(sanitizeLineText(line, DIFF_TAB_WIDTH), columns);
      return { plain: clipped, runs: [] };
    });
    const body = card.expanded ? bodyLines : previewWindow(bodyLines, card.toggleHint, columns).map(addDim);
    return [...headerLines, ...body].map((line) => withCardBg(line, card.theme.toolCardBg));
  }
  // R117 ② 通用路（MCP 来源头 3 行无时长 / 动态工具形尾 3 行携 ` · Nms`）
  const isMcp = card.name.includes('__');
  if (pluginBody !== null) {
    // 插件渲染腿：展开原样直呈（保插件自定义行集）；折叠按工具来源分形预览并整窗 dim
    const body = card.expanded ? pluginBody : previewGenericPluginLines(pluginBody, isMcp, card.toggleHint, columns);
    return [...headerLines, ...body].map((line) => withCardBg(line, card.theme.toolCardBg));
  }
  const body = renderGenericBodyLines(card, columns, isMcp);
  return [...headerLines, ...body].map((line) => withCardBg(line, card.theme.toolCardBg));
}

/**
 * 卡面染色带施加（TUI 对标 Codex 五件批 C 件 R4——toolCardBg 整卡铺底单源）：
 * bg 缺席（16 档降采/探测缺席/自定义板缺键）或空行（裸行——user 块包夹空行
 * 同形）原样返回；在场则既有游程样式并入 bg（前景分档与语义键引用全维持
 * ——addDim 游程并入同构范式）+ 游程间洞（平前景裸段）补裸 bg 游程，带覆文
 * 本 extent（0..plain.length）非全宽。纯施加——plain 与游程几何零改。
 */
function withCardBg(line: StyledLine, bg: ColorValue | undefined): StyledLine {
  // fillBg 在场行（⑥ diff 行 bg 带）整行跳过：该行自持 bg 面（runs 已含
  // diffAddedBg/diffRemovedBg + fillBg 尾腿），卡面 bg 不覆写（局部覆盖律）
  if (bg === undefined || line.plain === '' || line.fillBg !== undefined) return line;
  const runs: StyleRun[] = [];
  let cursor = 0;
  for (const run of line.runs) {
    // 洞补：上一游程尾与本游程头之间的裸段铺裸 bg（文本 extent 内）
    if (run.start > cursor) runs.push({ start: cursor, end: run.start, style: { bg } });
    runs.push({ start: run.start, end: run.end, style: { ...run.style, bg } });
    cursor = Math.max(cursor, run.end);
  }
  // 尾洞：末游程尾至行尾的裸段铺裸 bg（runs 空集时 = 整行单 bg 游程）
  if (cursor < line.plain.length) runs.push({ start: cursor, end: line.plain.length, style: { bg } });
  return { plain: line.plain, runs };
}

/**
 * 常量卡头行集（通用工具形——界面美化役批② 名不被 dim 淹没）：符号段语义色
 * （含首空格延至名前）+ 工具名平前景（无 dim——正常亮度可辨）+ 参数简述段
 * dim。名/简述是模型生成面——构造位消毒先行（B-render 批），简述空则名段
 * 后无游程（裸收尾）。名段用户面显示名（V-0 注⑤ 动词转写 + R17 之二 `__` →
 * `.`——呈现位转写：数据面块字段保原始名，exec 判断 card.name==='bash' 与插件
 * 腿查表 lookupToolRenderer 均在本函数族更早位消费原名）。
 *
 * 两形：内建工具 = 单行恒受屏宽帽（F6——超长名/简述整行截断 capStyledLine，
 * 游程同步钳制）；**非内建工具**（R17 之二——exec-diff-026）放不下时调用行
 * 独立：卡头只留符号 + 名，简述折到 `  └ ` 续行槽（dim；续行 4 空格缩进——
 * codex tui/src/history_cell/mcp.rs:181-233「放不下时调用行独立、` └ ` 缩进
 * 折行」同构）。
 */
/** 插件 face 建议位提取（R120——非法/空白动词回落 undefined；targetArg 自 arguments 取 string） */
function resolveRendererFace(card: ToolCardView): { readonly verb: string; readonly target: string } | undefined {
  const face = lookupToolRenderer(card.name)?.face;
  if (face === undefined || typeof face.verb !== 'string') return undefined;
  const verb = sanitizeLineText(face.verb.trim());
  if (verb === '') return undefined;
  let target = '';
  if (typeof face.targetArg === 'string' && face.targetArg !== '') {
    const args = card.renderInput?.arguments;
    if (typeof args === 'object' && args !== null) {
      const val = (args as Record<string, unknown>)[face.targetArg];
      if (typeof val === 'string' && val.trim() !== '') target = sanitizeLineText(val.trim());
    }
  }
  return { verb, target };
}

/** 补丁失败卡预览行数帽（R113 ②——codex display 形 TOOL_CALL_MAX_LINES = 5） */
const PATCH_FAILURE_PREVIEW_LINES = 5;

/**
 * 补丁应用失败专用卡（R113 ②——07 §4.1 L196；对标来源 codex PatchFailureCell）：
 * 卡头 ` ✗ 补丁应用失败`（`✗` error bold + 词面 error bold）；卡体 = 回执错误
 * 文本（非 patch 参数）经 `  └ ` 首行 + 4 空格续行整窗 dim；缺省折叠头 5 行 +
 * 省略行、翻转全量；错误文本空 → `  └ （无错误详情）`。
 */
function renderPatchFailureCard(card: ToolCardView, columns: number): StyledLine[] {
  const title = '补丁应用失败';
  const headPlain = ` ✗ ${title}`;
  const errBold: Readonly<CellStyle> = statusStyleOnCard('failure', card.theme);
  const header = capStyledLine(
    {
      plain: headPlain,
      runs: [
        { start: 0, end: 2, style: errBold },
        { start: 3, end: headPlain.length, style: errBold },
      ],
    },
    columns,
  );
  let end = card.body.length;
  if (end > 0 && card.body[end - 1] === '') end -= 1;
  const nonEmpty = card.body.slice(0, end).some((line) => line.trim() !== '');
  if (!nonEmpty) {
    return [header, dimWholeRow(capStyledLine(slotWindowRow('（无错误详情）', null, true), columns))];
  }
  const slotWidth = Math.max(1, columns - EXEC_WINDOW_SLOT_WIDTH);
  const visual: StyledLine[] = [];
  let initial = true;
  for (let i = 0; i < end; i++) {
    const text = card.body[i]!;
    const runs = card.bodyRuns?.[i] ?? [];
    for (const seg of wrapTextSegments(text, slotWidth, EXEC_WINDOW_SLOT_WIDTH)) {
      const segRuns = mapRunsOntoSegment(runs, seg.start, seg.end, 0);
      visual.push(dimWholeRow(capStyledLine(slotWindowRow(seg.text, segRuns, initial), columns)));
      initial = false;
    }
  }
  if (card.expanded || visual.length <= PATCH_FAILURE_PREVIEW_LINES) {
    return [header, ...visual];
  }
  const dropped = visual.length - PATCH_FAILURE_PREVIEW_LINES;
  const hint = expandHintOf(card.toggleHint);
  const label = `+${dropped} 行${hint === '' ? '' : `（${hint} 展开）`}`;
  return [
    header,
    ...visual.slice(0, PATCH_FAILURE_PREVIEW_LINES),
    dimWholeRow(capStyledLine(slotWindowRow(label, null, false), columns)),
  ];
}

/**
 * 通用卡中断形（R118 ①——07 §4.1 L196，⏹ 在工具卡腿退役；对标来源 codex
 * DynamicToolCallCell Interrupted 态）：`• 已中断` red bold + 工具名与简述 +
 * 说明行 `  └ 工具返回结果前已中断` dim。
 */
function renderInterruptedGenericCard(card: ToolCardView, columns: number): StyledLine[] {
  const name = sanitizeLineText(toolDisplayName(card.name));
  const brief = sanitizeLineText(card.brief);
  const label = '• 已中断';
  const headPlain = `${label} ${name}${brief}`;
  const runs: StyleRun[] = [{ start: 0, end: label.length, style: statusStyleOnCard('failure', card.theme) }];
  if (brief !== '') {
    runs.push({ start: label.length + 1 + name.length, end: headPlain.length, style: DIM_STYLE });
  }
  return [
    capStyledLine({ plain: headPlain, runs }, columns),
    dimWholeRow(capStyledLine(slotWindowRow('工具返回结果前已中断', null, true), columns)),
  ];
}

function renderGenericHeaderLines(
  card: ToolCardView,
  columns: number,
  symbolStyle: Readonly<CellStyle>,
): readonly StyledLine[] {
  const symbolRun: StyleRun = { start: 0, end: 2, style: symbolStyle }; // 符号段（含首空格）
  // R117 ②：动态/插件工具形卡头尾带 ` · Nms` dim（MCP 来源名含 `__` 不显时长；内建族不加）
  const isMcp = card.name.includes('__');
  const isBuiltin = isBuiltinToolName(card.name);
  const durationSuffix =
    !isMcp && !isBuiltin && card.durationMs !== undefined ? ` · ${formatDuration(card.durationMs)}` : '';
  // R120 插件卡头建议位 face（终态符号仍归宿主裁决，未声明回落宿主恒形）
  const face = resolveRendererFace(card);
  if (face !== undefined) {
    const base = ` ${STATUS_SYMBOL[card.status]} ${face.verb}${face.target !== '' ? ` ${face.target}` : ''}`;
    const plain = `${base}${durationSuffix}`;
    const runs: StyleRun[] = [symbolRun];
    if (durationSuffix !== '') runs.push({ start: base.length, end: plain.length, style: DIM_STYLE });
    return [capStyledLine({ plain, runs }, columns)];
  }
  const name = sanitizeLineText(toolDisplayName(card.name));
  const brief = sanitizeLineText(card.brief);
  if (isBuiltin) {
    const header = ` ${STATUS_SYMBOL[card.status]} ${name}${brief}`;
    const runs: StyleRun[] = [symbolRun];
    if (brief !== '') runs.push({ start: 3 + name.length, end: header.length, style: DIM_STYLE });
    return [capStyledLine({ plain: header, runs }, columns)];
  }
  const header = ` ${STATUS_SYMBOL[card.status]} ${name}${brief}${durationSuffix}`;
  // 放得下（或简述空——无可折之物）→ 内联单行（与内建族同形，整行受屏宽帽）；
  // 放不下 → 头行只留符号 + 名（+ 时长）、简述独立成行
  if (brief === '' || stringWidth(header) <= columns) {
    const runs: StyleRun[] = [symbolRun];
    if (brief !== '' || durationSuffix !== '') {
      runs.push({ start: 3 + name.length, end: header.length, style: DIM_STYLE });
    }
    return [capStyledLine({ plain: header, runs }, columns)];
  }
  const headBase = ` ${STATUS_SYMBOL[card.status]} ${name}`;
  const head = `${headBase}${durationSuffix}`;
  const headRuns: StyleRun[] = [symbolRun];
  if (durationSuffix !== '') headRuns.push({ start: headBase.length, end: head.length, style: DIM_STYLE });
  // R121：`  └ ` / 4 空格槽前缀作 startColumn——tab 停靠位承接 gutter
  const briefRows = wrapText(brief, Math.max(1, columns - EXEC_WINDOW_SLOT_WIDTH), {
    startColumn: EXEC_WINDOW_SLOT_WIDTH,
  });
  return [
    capStyledLine({ plain: head, runs: headRuns }, columns),
    ...briefRows.map((row, i): StyledLine => {
      // 首续行 `  └ ` 槽、余续行 4 空格缩进；简述段整行 dim（`└` 槽前缀同档）
      const plain = (i === 0 ? EXEC_WINDOW_PREFIX : ' '.repeat(EXEC_WINDOW_SLOT_WIDTH)) + row;
      return capStyledLine({ plain, runs: [{ start: 0, end: plain.length, style: DIM_STYLE }] }, columns);
    }),
  ];
}

/** exec 卡头行标记符（R17 之三 + R118——成功/失败/中止均 `•`，⏹ 在工具卡腿退役） */
const EXEC_MARKER = '•';

/**
 * 展开态命令行提示符前缀（R28 批注——codex detailed 单元格形 transcript.rs:32
 * `"$ ".magenta()`）：berry 对位 = accent 键（主题键文档「输入件提示符」位——
 * composer `›` 同键；`$ ` 是 shell 提示符位非正文动词/名段，不触 accent
 * 「正文不混用律」；codex Magenta 即其提示符/品牌色对位）。不 bold（codex 无修饰）。
 */
const EXEC_PROMPT_PREFIX = '$ ';
/** 展开态命令行续行缩进（transcript.rs:33 subsequent_indent——4 空格） */
const EXEC_PROMPT_CONTINUATION = '    ';

/** exec 卡头标题动词（codex compact.rs:93-101——成功 `Ran` / 失败 `Exited (status N)` / 在飞 `Running`） */
const EXEC_TITLE_RAN = 'Ran';
const EXEC_TITLE_EXITED = 'Exited';
/** 信号终止 null 形标题括号段（既有状态行文案 `（信号终止）` 复用——R28 状态行退役后信息位迁标题） */
const EXEC_TITLE_SIGNAL = '（信号终止）';

/** exec 退出码行判形（bash 数据面 `Exit code: N` 首行——整数码含负码 / null 信号终止两形；整行恒等才中） */
const EXEC_EXIT_CODE_LINE = /^Exit code: (-?\d+)$/;

/** exec 信号终止行判形（null（信号终止）形——退出状态缺席的显式形） */
const EXEC_SIGNAL_LINE = /^Exit code: null（信号终止）$/;

/** exec 输出分节标记判形（plugins/exec/bash.ts 结果拼装 `--- stdout ---` / `--- stderr ---`——闭集两形，防程序输出同形行误判） */
const EXEC_SECTION_LINE = /^--- (?:stdout|stderr) ---$/;

/**
 * `[EXEC_ABORTED]` 方括号码判形（R118 ①——07 §4.1 L196）：该码在 exec 渲染器
 * 转写为用户面句子保留（`[EXEC_ABORTED] 命令被打断（协作中止信号）` → 去码前缀
 * 只显句子；中断已是失败终态由卡头 Exited (status 1) 承载，方括号码重复披露）。
 */
const EXEC_ABORTED_CODE_PREFIX = /^\[EXEC_ABORTED\] /;

/** exec 输出行用户面转写（R118：EXEC_ABORTED 方括号码去码前缀——数据面不动） */
function humanizeExecOutputLine(text: string): string {
  return EXEC_ABORTED_CODE_PREFIX.test(text) ? text.replace(EXEC_ABORTED_CODE_PREFIX, '') : text;
}

/**
 * exec 卡体行分诊（R28——呈现层只读，数据面不动）：退出码行（两形）/ 分节
 * 标记 / 输出行。消费位 = exec 输出窗（退出码行不入窗、分节标记不入预览）。
 * 判形与 plugins/exec/bash.ts 结果拼装同形——数据面改拼装须同步本判形。
 */
export type ExecBodyLineKind = 'exit-code' | 'section' | 'output';

/** exec 卡体行分诊谓词（R28） */
export function classifyExecBodyLine(line: string): ExecBodyLineKind {
  if (EXEC_EXIT_CODE_LINE.test(line) || EXEC_SIGNAL_LINE.test(line)) return 'exit-code';
  if (EXEC_SECTION_LINE.test(line)) return 'section';
  return 'output';
}

/**
 * exec 卡头（折叠态 = R17 之三 + R28 三态 Codex compact 形，codex tui/src/
 * exec_cell/compact.rs:80-111；展开态 = R28 批注 codex detailed 单元格形）：
 * 折叠态标记符 + ` ` + 标题 bold + ` ` + 命令首逻辑行（自研 bash 词法器高亮
 * ——codeKeyword 键族；`bash -lc` 外壳剥除只显脚本）。
 *
 * 三态：成功 `•` success 色 bold + `Ran`；失败 `•` bold（无前景色——red bold
 * 形属全屏模式 command display cell，render.rs:512-516 随 R02 对齐）+ 标题
 * `Exited (status N)`（退出码取卡体 `Exit code: N` 行；无码错误族
 * 〔EXEC_TIMEOUT/ABORTED/SPAWN_FAILED/策略拒绝〕`Exited`；信号终止 null 形
 * `Exited（信号终止）`）；在飞活动指示 + `Running` 在 berry 结构不可达（卡恒
 * 定稿后铸——诚实缺席）；中止腿随 R118 ① 按 mark_failed 走失败终态 `Exited (status 1)`。命令源 =
 * 卡面 renderInput.arguments 的 `command` 键；缺席/非字符串返 null（调用方回落
 * 通用头）。
 *
 * 命令几何（两档分形——折叠态 compact / 展开态 detailed）：**折叠态**多行命令
 * （≥2 逻辑行）首行只显首逻辑行、尾加 ` …`（compact.rs:109-111）、无续行；单行
 * 命令首段在卡头前缀让位预算内纯截断、余量进 `  │ ` 续行窄槽折行（⑦——不对齐
 * 命令起始列），总视觉行帽 2 + 超帽省略行 `  │ ⋯ +N 行`；**展开态** = codex
 * detailed 单元格形（transcript.rs:27-35——R28 批注）：不画 `•` 卡头，命令行
 * `$ ` accent 起头、续行 4 空格缩进、逻辑行全量（展开 = 全量律）。hiddenDetails =
 * 折叠态命令详情被帽（多行 / 续行溢出 / 首行被屏宽帽裁）——Generic 折叠控件
 * `+ Show details` 判据（codex command_disclosure 同律）；展开态恒 false。
 */
function renderExecHeader(card: ToolCardView, columns: number): ExecHeader | null {
  // 命令源 = 卡面 renderInput.arguments 的 `command` 键（载荷面 unknown——
  // 宽形守卫取 string；缺席/非字符串返 null 回落常量卡头）
  const args = card.renderInput?.arguments;
  const commandArg =
    typeof args === 'object' && args !== null && typeof (args as Record<string, unknown>).command === 'string'
      ? ((args as Record<string, unknown>).command as string)
      : '';
  if (commandArg === '') return null;
  // 消毒保 LF（逻辑行界是 compact 形的首行判据——LF 归空格的 sanitizeLineText 不用于此）
  const script = stripShellWrapper(sanitizeDisplayText(commandArg));
  if (script === '') return null;
  const logical: readonly string[] = script.split('\n');
  // 命令段词法高亮（逐行/逐段独立 tokenize——串接恒等原文律保证游程进位无漂移）
  const rowRuns = (rowText: string, offset: number): StyleRun[] => commandRuns(rowText, offset, card.theme);
  if (card.expanded) {
    // 展开态 = codex detailed 单元格形（R28 批注——transcript.rs:27-35）：不画 `•` 卡头，
    // 命令行 `$ ` accent 起头（首行预算让位 2 列）、续行 4 空格缩进、逻辑行全量
    // （展开 = 全量律——被帽的命令详情 ctrl+x o 可见）；命令词法高亮保留
    const headCommand = truncateToWidth(logical[0]!, Math.max(1, columns - EXEC_PROMPT_PREFIX.length));
    const headPlain = `${EXEC_PROMPT_PREFIX}${headCommand}`;
    const headRuns: StyleRun[] = [
      { start: 0, end: EXEC_PROMPT_PREFIX.length, style: { fg: card.theme.accent } }, // `$ ` 提示符 accent
      ...rowRuns(headCommand, EXEC_PROMPT_PREFIX.length),
    ];
    const detailRows: string[] = [];
    const headRest = logical[0]!.slice(headCommand.length);
    // R121：4 空格续行缩进作 startColumn——tab 停靠位承接 gutter
    if (headRest !== '') {
      detailRows.push(
        ...wrapText(headRest, Math.max(1, columns - EXEC_PROMPT_CONTINUATION.length), {
          startColumn: EXEC_PROMPT_CONTINUATION.length,
        }),
      );
    }
    for (const line of logical.slice(1)) {
      detailRows.push(
        ...wrapText(line, Math.max(1, columns - EXEC_PROMPT_CONTINUATION.length), {
          startColumn: EXEC_PROMPT_CONTINUATION.length,
        }),
      );
    }
    return {
      lines: [
        capStyledLine({ plain: headPlain, runs: headRuns }, columns),
        ...detailRows.map((seg): StyledLine =>
          capStyledLine(
            { plain: `${EXEC_PROMPT_CONTINUATION}${seg}`, runs: rowRuns(seg, EXEC_PROMPT_CONTINUATION.length) },
            columns,
          ),
        ),
      ],
      hiddenDetails: false,
    };
  }
  // 折叠态 = compact 形（R117 ② + R118 ①）：标记符 + 标题 + 命令首行
  // R118 ①：exec 中止态 ⏹ 退役——按 codex mark_failed 同律走失败终态（exit 视为 1）
  const marker = EXEC_MARKER;
  let markerStyle: Readonly<CellStyle>;
  let title: string;
  if (card.status === 'aborted' || card.status === 'error') {
    markerStyle = { bold: true }; // 失败标记符无前景色（R28——red bold 形属全屏模式，见头注）
    title = execFailureTitle(card);
  } else {
    markerStyle = statusStyleOnCard('success', card.theme); // 成功 `•` success 色 bold（status 单源工厂）
    title = EXEC_TITLE_RAN;
  }
  const prefix = `${marker} ${title} `; // 标记符 + 空格 + 标题 + 空格（首行命令预算让位）
  const multiLine = logical.length >= 2;
  // R117 ②：折叠态单行长命令改屏宽整字截断加 `…`（capStyledLine，与通用卡头 F6
  // 同源）、无 `  │ ` 续行（`  │ ` 续行槽退归 display 形）；多逻辑行首行尾加 ` …`
  if (multiLine) {
    const firstCommand = truncateToWidth(logical[0]!, Math.max(1, columns - stringWidth(prefix))).trimEnd();
    const firstPlain = `${prefix}${firstCommand} …`;
    const firstLineRuns: StyleRun[] = [
      { start: 0, end: marker.length, style: markerStyle },
      { start: marker.length + 1, end: marker.length + 1 + title.length, style: { bold: true } },
      ...rowRuns(firstCommand, prefix.length),
    ];
    return {
      lines: [capStyledLine({ plain: firstPlain, runs: firstLineRuns }, columns)],
      hiddenDetails: true,
    };
  }
  const fullCmd = logical[0]!;
  const fullPlain = `${prefix}${fullCmd}`;
  const fullRuns: StyleRun[] = [
    { start: 0, end: marker.length, style: markerStyle },
    { start: marker.length + 1, end: marker.length + 1 + title.length, style: { bold: true } },
    ...rowRuns(fullCmd, prefix.length),
  ];
  const hiddenDetails = stringWidth(fullPlain) > columns;
  if (!hiddenDetails) {
    return { lines: [capStyledLine({ plain: fullPlain, runs: fullRuns }, columns)], hiddenDetails: false };
  }
  // 单行超宽：屏宽整字截断加 `…`（截断恰落空格串时去行尾空白——省略号前不留空洞）
  const clippedCmd = truncateToWidth(fullCmd, Math.max(0, columns - stringWidth(prefix) - 1)).trimEnd();
  const cappedPlain = `${prefix}${clippedCmd}…`;
  const cappedRuns: StyleRun[] = [
    { start: 0, end: marker.length, style: markerStyle },
    { start: marker.length + 1, end: marker.length + 1 + title.length, style: { bold: true } },
    ...rowRuns(clippedCmd, prefix.length),
  ];
  return { lines: [capStyledLine({ plain: cappedPlain, runs: cappedRuns }, columns)], hiddenDetails: true };
}

/**
 * exec 失败标题（R28 + R118 ①）：`Exited (status N)`——显式 `card.exitCode` 优先
 * （bash 协作中止合成 1 对齐 mark_failed），其次解析卡体 `Exit code: N` 行；无码
 * 错误族 `Exited`；信号终止 null 形 `Exited（信号终止）`。（无合成码的 bash 中止
 * 在 renderToolCardStyledLines 已分流至通用 Interrupted 形，不到本函数。）
 */
function execFailureTitle(card: ToolCardView): string {
  if (card.exitCode !== undefined) return `${EXEC_TITLE_EXITED} (status ${card.exitCode})`;
  for (const line of card.body) {
    const m = EXEC_EXIT_CODE_LINE.exec(line);
    if (m !== null) return `${EXEC_TITLE_EXITED} (status ${m[1]})`;
    if (EXEC_SIGNAL_LINE.test(line)) return `${EXEC_TITLE_EXITED}${EXEC_TITLE_SIGNAL}`;
  }
  return EXEC_TITLE_EXITED;
}

/** exec 退出码解析（显式 exitCode 优先；次取卡体 `Exit code: N` 行） */
function execExitCodeOf(card: ToolCardView): number | undefined {
  if (card.exitCode !== undefined) return card.exitCode;
  for (const line of card.body) {
    const m = EXEC_EXIT_CODE_LINE.exec(line);
    if (m !== null) return Number(m[1]);
  }
  return undefined;
}

/**
 * 展开态收尾结果行（R28 + R118 ①——codex tui/src/exec_cell/transcript.rs:51-65 同构）：
 * 成功 `✓` success bold / 失败与中止（mark_failed 同律）`✗ (N)` error bold + 有时长
 * 追加 ` • {时长}` dim。时长与退出码两缺席时整行缺席。只在展开态消费。
 */
function renderExecResultLine(card: ToolCardView): StyledLine | null {
  const effectiveStatus: ToolCardStatus = card.status === 'aborted' ? 'error' : card.status;
  const exitCode = effectiveStatus === 'success' ? undefined : execExitCodeOf(card);
  if (card.durationMs === undefined && exitCode === undefined) return null;
  const symbol = STATUS_SYMBOL[effectiveStatus];
  // 终态符号样式（status 单源工厂——R82「status 消费位恒 bold」；中止按失败终态同律）
  const symbolStyle = statusStyleOnCard(effectiveStatus === 'success' ? 'success' : 'failure', card.theme);
  const codeText = exitCode === undefined ? '' : ` (${exitCode})`;
  const durationText = card.durationMs === undefined ? '' : ` • ${formatDuration(card.durationMs)}`;
  const plain = `${symbol}${codeText}${durationText}`;
  const runs: StyleRun[] = [{ start: 0, end: symbol.length, style: symbolStyle }];
  if (durationText !== '') runs.push({ start: symbol.length + codeText.length, end: plain.length, style: DIM_STYLE });
  return { plain, runs };
}

/**
 * 时长格式化（codex 形对齐——transcript.rs:61 format_duration 同形）：< 1s
 * `250ms` / < 60s `1.50s` / < 60m `1m 15s` / 更长 `1h 05m`。秒以上保留两位小数。
 */
function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(2)}s`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = Math.floor(seconds % 60);
  if (minutes < 60) return `${minutes}m ${String(remSeconds).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/**
 * exec 卡头命令外壳剥除（显示层动作——bash 数据面不动）：嵌套形 `bash -lc
 * '...'` / `bash -c "..."` 剥外壳动词与一层外引号（全长成对才剥——内层引号
 * 保留）；非包装形原样。调用方序：消毒先行（本函数只做剥除）。
 */
function stripShellWrapper(command: string): string {
  const m = /^bash\s+-(?:lc|c)\s+(.*)$/s.exec(command);
  let body = m === null ? command : m[1]!;
  if (
    body.length >= 2 &&
    ((body.startsWith("'") && body.endsWith("'")) || (body.startsWith('"') && body.endsWith('"')))
  ) {
    body = body.slice(1, -1);
  }
  return body.trim();
}

/**
 * 单行 → 词法高亮游程（markdown 高亮件复用——token 串接恒等原文，游程
 * 进位 = token 文本长；plain token 无游程 = 裸段）。offset = 前缀字符位平移。
 * 语言参数化（挖掘 39 轮件 I）——bash 卡头与 diff 段体两消费同源。
 */
function syntaxRuns(line: string, language: string, offset: number, theme: Readonly<ResolvedTheme>): StyleRun[] {
  const tokens = highlight(line, language);
  if (tokens === null) return []; // 语言表外诚实退单色
  const runs: StyleRun[] = [];
  let cursor = offset;
  for (const token of tokens) {
    if (token.type !== 'plain' && token.text !== '') {
      runs.push({ start: cursor, end: cursor + token.text.length, style: { fg: tokenStyle(token.type, theme).fg } });
    }
    cursor += token.text.length;
  }
  return runs;
}

/** bash 卡头高亮 = syntaxRuns bash 薄壳（挖掘 39 轮件 I 并源——行为零变） */
function commandRuns(line: string, offset: number, theme: Readonly<ResolvedTheme>): StyleRun[] {
  return syntaxRuns(line, 'bash', offset, theme);
}

/**
 * 组卡渲染分诊（探索族——exec 折叠组卡随 R43 退役，07 §4.1 L196 R29/spec-9）。
 * 纯函数：同 (组数据, columns) 恒同行集（repaint 投影重建同管线零漂移）。
 */
function renderGroupCardStyledLines(card: ToolCardView, group: ToolCardGroupData, columns: number): StyledLine[] {
  return renderExploringGroupCardStyledLines(card, group, columns);
}

/** 探索组卡 compact 折叠态头行下子行帽（R114 ②——codex DETAIL_PREVIEW_LINES = 3） */
const EXPLORING_COMPACT_ROWS = 3;

/**
 * 探索组卡渲染（R114——07 §4.1 L196 翻档批注；对标来源 codex tui/src/
 * exec_cell/render.rs:362-479 exploring_display_lines 与 :237-273 compact）两形：
 * - **display 形（缺省态，expanded = true）**：头行 `• 已探索`（`• ` dim + 动词
 *   bold——无 ✓/✗ 符号位与总计数，count 字段留作回看器/诊断用）+ 全部子行
 *   （reads-only 归并、`, ` dim 串接去重、`  └ ` 首行 / 4 空格续行；display 形不
 *   截断——卡体帽 200 行兜底）；子行动词 accent bold（终裁 27——L207 翻档注）；
 *   失败条目行尾红 `(exit N)` 维持 R29/spec-9、search 退出 1 取 dim。
 * - **compact 折叠态（主动收起态，expanded = false——R113 会话级翻转位纳管）**：
 *   头行（含非零退出时追加 ` · N 项失败` bold——失败组照收敛）+ **头 3 子行** +
 *   省略行（`+N 行（键 展开）` dim）。失败可见性由头行计数 + 失败子行红标注承接。
 */
function renderExploringGroupCardStyledLines(
  card: ToolCardView,
  group: ToolCardExploringGroupData,
  columns: number,
): StyledLine[] {
  const failures = group.entries.filter((entry) => entry.status !== 'success').length;
  const headerPlain = failures > 0 && !card.expanded ? `• 已探索 · ${failures} 项失败` : '• 已探索';
  const headerRuns: StyleRun[] = [
    { start: 0, end: 2, style: DIM_STYLE }, // `• `
    { start: 2, end: 5, style: { bold: true } }, // `已探索` 动词段 bold
  ];
  if (failures > 0 && !card.expanded) {
    headerRuns.push({ start: 5, end: headerPlain.length, style: { bold: true } }); // ` · N 项失败` bold
  }
  const header = capStyledLine({ plain: headerPlain, runs: headerRuns }, columns);
  const sublines = exploringEntryLines(group.entries, columns, card.theme);
  if (card.expanded) return [header, ...sublines];
  const shown = sublines.slice(0, EXPLORING_COMPACT_ROWS);
  const dropped = sublines.length - shown.length;
  if (dropped <= 0) return [header, ...shown];
  const hint = expandHintOf(card.toggleHint);
  const label = `+${dropped} 行${hint === '' ? '' : `（${hint} 展开）`}`;
  return [header, ...shown, dimWholeRow(capStyledLine(slotWindowRow(label, null, false), columns))];
}

/** 子行动词段样式（R114——终裁 27 accent 正文强调；16 档 accent 合法缺席时只 bold） */
function exploringVerbStyle(theme: Readonly<ResolvedTheme>): CellStyle {
  return theme.accent !== undefined ? { fg: theme.accent, bold: true } : { bold: true };
}

/**
 * 探索组卡体子行集：首子行 `  └ ` dim、其余子行 4 空格续行（codex
 * prefix_hyperlink_lines 同构）；卡体帽 200 行同律（件 B 头尾化）。
 */
function exploringEntryLines(
  entries: readonly ExploringGroupEntry[],
  columns: number,
  theme: Readonly<ResolvedTheme>,
): StyledLine[] {
  const lines = entries.flatMap((entry, i) => exploringEntryLine(entry, columns, theme, i === 0));
  if (lines.length <= CARD_BODY_MAX_LINES) return lines;
  const dropped = lines.length - CARD_BODY_MAX_LINES;
  const marker = cardBodyOmissionMarker(dropped);
  return [
    ...lines.slice(0, CARD_BODY_HEAD_LINES),
    { plain: marker, runs: [{ start: 0, end: marker.length, style: DIM_STYLE }] },
    ...lines.slice(-CARD_BODY_TAIL_LINES),
  ];
}

function exploringEntryLine(
  entry: ExploringGroupEntry,
  columns: number,
  theme: Readonly<ResolvedTheme>,
  initial: boolean,
): StyledLine[] {
  const exitSuffix = entry.status !== 'success' && entry.exitCode !== undefined ? ` (exit ${entry.exitCode})` : '';
  const abortedSuffix = entry.status === 'aborted' && exitSuffix === '' ? ' (已中断)' : '';
  const suffix = exitSuffix !== '' ? exitSuffix : abortedSuffix;
  const mark = exitSuffix !== '' || abortedSuffix !== '' ? '' : entry.status === 'error' ? '✗ ' : '';
  const verb = sanitizeLineText(toolFaceZh(entry.tool));
  const args = entry.args.map((arg) => sanitizeLineText(arg));
  const argsText = args.join(', ');
  const budget = Math.max(
    1,
    columns - EXEC_WINDOW_SLOT_WIDTH - mark.length - stringWidth(verb) - 1 - stringWidth(suffix),
  );
  const body = argsText === '' ? verb : `${verb} ${ellipsize(argsText, budget)}`;
  const slotPrefix = initial ? EXEC_WINDOW_PREFIX : EXEC_WINDOW_SLOT;
  const plain = slotPrefix + mark + body + suffix;
  const runs: StyleRun[] = initial ? [{ start: 0, end: EXEC_WINDOW_SLOT_WIDTH, style: DIM_STYLE }] : [];
  let cursor = EXEC_WINDOW_SLOT_WIDTH;
  if (mark !== '') {
    runs.push({ start: cursor, end: cursor + mark.length, style: { fg: onCardFace(theme.error, theme) } });
    cursor += mark.length;
  }
  runs.push({ start: cursor, end: cursor + verb.length, style: exploringVerbStyle(theme) });
  cursor += verb.length;
  if (args.length > 1 && body.length > verb.length) {
    const argsSegment = plain.slice(cursor + 1, plain.length - suffix.length);
    let from = 0;
    for (let a = 0; a < args.length - 1; a++) {
      const next = argsSegment.indexOf(', ', from);
      if (next < 0) break;
      const start = cursor + 1 + next;
      runs.push({ start, end: start + 2, style: DIM_STYLE });
      from = next + 2;
    }
  }
  if (exitSuffix !== '') {
    const noMatch = entry.exitCode === 1 && entry.tool === 'grep';
    runs.push({
      start: plain.length - exitSuffix.length,
      end: plain.length,
      style: noMatch ? DIM_STYLE : { fg: onCardFace(theme.error, theme) },
    });
  } else if (abortedSuffix !== '') {
    runs.push({ start: plain.length - abortedSuffix.length, end: plain.length, style: DIM_STYLE });
  }
  const line = capStyledLine({ plain, runs }, columns);
  if (entry.status === 'error' && entry.errorFirstLine !== undefined) {
    const prefix = '    └ ';
    const diag = prefix + ellipsize(sanitizeLineText(entry.errorFirstLine), Math.max(1, columns - prefix.length));
    return [
      line,
      capStyledLine(
        { plain: diag, runs: [{ start: 0, end: diag.length, style: { fg: onCardFace(theme.error, theme) } }] },
        columns,
      ),
    ];
  }
  return [line];
}

/** exec 输出窗折叠态尾行数（R28——codex DETAIL_PREVIEW_LINES = 3，tui/src/history_cell/activity_preview.rs:7） */
export const EXEC_WINDOW_TAIL_LINES = 3;

/** exec 输出窗空输出文案（④——§4.4 文案定值回填律：英文形与对标同构） */
const EXEC_NO_OUTPUT_TEXT = '(no output)';

/** exec 输出窗折叠控件 Generic 形（R28——codex tui/src/transcript_view/layout.rs:52 `+ Show details`） */
const EXEC_SHOW_DETAILS_TEXT = '+ Show details';

/** exec 输出窗首行转折前缀（④——`  └ `：2 空格 + 转折符 + 空格；与 4 空格续行槽同 4 列对齐） */
const EXEC_WINDOW_PREFIX = '  └ ';

/**
 * exec 输出窗槽宽（④——`  └ ` 首行与 4 空格续行/省略行槽同宽；窗行折宽
 * columns − 4 让位）。挖掘 29 轮件 3 单源化：前缀长派生（前缀两空格+转折符
 * +空格 = 4 码位恒与显示列同值）——前缀变槽宽随动，三源（exec 窗前缀/槽宽
 * /diff 段头）归一。
 */
const EXEC_WINDOW_SLOT_WIDTH = EXEC_WINDOW_PREFIX.length;
const EXEC_WINDOW_SLOT = ' '.repeat(EXEC_WINDOW_SLOT_WIDTH);

/**
 * 整行 DIM 叠加（R28——codex dimmed_output_line 同义：ansi_escape_line 后逐 span
 * 加 DIM、原色保留）：既有游程样式并入 dim，游程间洞补 dim 游程（整窗 DIM 不留
 * 亮度洞——前缀槽与裸文本段同档）；fillBg 尾腿透传（addDim 同律）。
 */
function dimWholeRow(line: StyledLine): StyledLine {
  if (line.plain === '') return line;
  const merged: StyleRun[] = [];
  // 游程序列 = 原游程（并入 dim）与洞补 dim 游程的保序并集；相邻同式并段
  //（单色行归整行单游程——前缀槽与裸文本同档不分裂）
  const push = (run: StyleRun): void => {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.end === run.start && styleEquals(last.style, run.style))
      merged[merged.length - 1] = { ...last, end: run.end };
    else merged.push(run);
  };
  let cursor = 0;
  for (const run of line.runs) {
    if (run.start > cursor) push({ start: cursor, end: run.start, style: DIM_STYLE });
    if (run.end > cursor) {
      push({ ...run, start: Math.max(run.start, cursor), style: { ...run.style, dim: true } });
      cursor = Math.max(cursor, run.end);
    }
  }
  if (cursor < line.plain.length) push({ start: cursor, end: line.plain.length, style: DIM_STYLE });
  return { plain: line.plain, runs: merged, fillBg: line.fillBg };
}

/** 窗行前插槽（首视觉行 `  └ ` dim / 其余 4 空格）+ 内容游程整体平移槽宽（runs 锚行内容串起点） */
function slotWindowRow(text: string, runs: readonly StyleRun[] | null, initial: boolean): StyledLine {
  const plain = (initial ? EXEC_WINDOW_PREFIX : EXEC_WINDOW_SLOT) + text;
  const shifted: StyleRun[] = (runs ?? []).map((run) => ({
    ...run,
    start: run.start + EXEC_WINDOW_SLOT_WIDTH,
    end: run.end + EXEC_WINDOW_SLOT_WIDTH,
  }));
  // 首行槽前缀 dim（codex `"  └ ".dim()`）；续行槽纯空格无游程
  const prefixRuns: StyleRun[] = initial ? [{ start: 0, end: EXEC_WINDOW_SLOT_WIDTH, style: DIM_STYLE }] : [];
  return { plain, runs: [...prefixRuns, ...shifted] };
}

/**
 * exec 输出窗（R28 折叠形 + R17 之一——bash 卡族卡体专用形；renderToolCardStyledLines
 * 分路启用——插件腿缺席时，插件渲染钩子优先律维持）。行源 = 卡体 body 行集
 * （铸卡位 cardBodyStyledOf 产物）+ bodyRuns 按行旁挂游程（SGR 三档色值——
 * 颜色单源，窗零再解析）；行分诊 classifyExecBodyLine：退出码行不入窗（退出状态
 * 由卡头标题承载）、分节标记不入预览（展开态降 dim 分隔行）、尾换行伪空行剥除
 * （恰一个——Rust str::lines 同义；正文空行保留）。
 *
 * - **折叠态** = 输出尾 EXEC_WINDOW_TAIL_LINES 屏行 DIM（首行槽 `  └ `、续行槽
 *   4 空格、dimWholeRow 整行叠 DIM 保 SGR 原色）；超宽行尾省略号裁切
 *   （capStyledLine——不得无省略号硬截），被裁切行计入隐藏数（compact.rs:20-38
 *   ——隐藏 = 输出行数 − 尾行数 + 尾行中被裁切数）；隐藏数 > 0 → 省略行
 *   `+N 行（<键> 展开）`（4 空格槽 dim；键 = toggleHint 三态经 expandHintOf——
 *   缺席回退册缺省、已解绑只出 `+N 行`）；否则命令详情被帽（commandHidden）→ Generic 折叠控件
 *   `+ Show details`（codex command_disclosure：OutputLines 标签优先于 Generic）。
 *   空输出（零输出行）→ `  └ (no output)` dim。
 * - **展开态** = 全量窗行正常亮度：超宽行词边界折行（wrapTextSegments——
 *   engine wrapText 单源 + 源区间回锚）+ 游程跨折行边界平移（mapRunsOntoSegment
 *   ——diff 档同款，R28「折行时游程按段平移」）；分节标记 dim 分隔行。
 */
function renderExecWindow(
  body: readonly string[],
  bodyRuns: readonly (readonly StyleRun[] | null)[] | undefined,
  columns: number,
  expanded: boolean,
  toggleHint: string | undefined,
  commandHidden: boolean,
): StyledLine[] {
  // 行分诊（索引对齐 body / bodyRuns）；尾换行伪空行剥除（恰一个——正文空行保留）；
  // R118：`[EXEC_ABORTED]` 方括号码行转写为用户面句子（去码后该行无原色游程——
  // 文本已改写，弃色诚实降级）
  let end = body.length;
  if (end > 0 && body[end - 1] === '') end -= 1;
  const rows: Array<{ text: string; kind: ExecBodyLineKind; runs: readonly StyleRun[] | null }> = [];
  for (let i = 0; i < end; i++) {
    const raw = body[i]!;
    const text = humanizeExecOutputLine(raw);
    rows.push({ text, kind: classifyExecBodyLine(text), runs: text === raw ? (bodyRuns?.[i] ?? null) : null });
  }
  const outputRows = rows.filter((row) => row.kind === 'output');
  // 零输出行（两档同落）→ `(no output)`（Exit code 行滤除后零输出同形）；折叠态
  // 命令详情被帽 → Generic 折叠控件
  if (outputRows.length === 0) {
    const lines: StyledLine[] = [dimWholeRow(slotWindowRow(EXEC_NO_OUTPUT_TEXT, null, true))];
    if (!expanded && commandHidden) lines.push(dimWholeRow(slotWindowRow(EXEC_SHOW_DETAILS_TEXT, null, false)));
    return lines;
  }
  if (expanded) {
    // 展开态：逐行入窗（退出码行跳过）；首窗行 `  └ `、其余 4 空格槽
    const lines: StyledLine[] = [];
    let initial = true;
    for (const row of rows) {
      if (row.kind === 'exit-code') continue;
      if (row.kind === 'section') {
        lines.push(dimWholeRow(slotWindowRow(row.text, null, initial))); // 分隔行 dim（流身份可辨）
        initial = false;
        continue;
      }
      for (const seg of wrapTextSegments(
        row.text,
        Math.max(1, columns - EXEC_WINDOW_SLOT_WIDTH),
        EXEC_WINDOW_SLOT_WIDTH,
      )) {
        // 区间交集平移到段内坐标（offset 0）——槽平移由 slotWindowRow 单点施加（防双移）
        const runs = mapRunsOntoSegment(row.runs ?? [], seg.start, seg.end, 0);
        lines.push(slotWindowRow(seg.text, runs, initial));
        initial = false;
      }
    }
    return lines;
  }
  // 折叠态：尾 3 屏行 DIM（超宽行尾省略号裁切；被裁切行计入隐藏数——R121 乙 M2 以槽起列 4 计 tab 宽）
  const tail = outputRows.slice(-EXEC_WINDOW_TAIL_LINES);
  const clipped = tail.filter(
    (row) => stringWidth(row.text, EXEC_WINDOW_SLOT_WIDTH) + EXEC_WINDOW_SLOT_WIDTH > columns,
  ).length;
  const hidden = Math.max(0, outputRows.length - EXEC_WINDOW_TAIL_LINES) + clipped;
  const lines: StyledLine[] = tail.map((row, i) =>
    dimWholeRow(capStyledLine(slotWindowRow(row.text, row.runs, i === 0), columns)),
  );
  const hint = expandHintOf(toggleHint);
  if (hidden > 0) {
    const label = `+${hidden} 行${hint === '' ? '' : `（${hint} 展开）`}`;
    lines.push(dimWholeRow(capStyledLine(slotWindowRow(label, null, false), columns)));
  } else if (commandHidden) {
    lines.push(dimWholeRow(capStyledLine(slotWindowRow(EXEC_SHOW_DETAILS_TEXT, null, false), columns)));
  }
  return lines;
}

/**
 * 折叠预览中段截断窗（UX 五问题批⑤）：超总帽行集 → 头 2 + 省略行 + 尾 2
 * （总帽 CARD_PREVIEW_LINES = 5——修前尾滑窗只见尾）。省略行提示展开真键位
 * （toggleHint 三态——缺席回退册首缺省、空串已解绑只出计数），dim 收口；行宽帽自持（体行已
 * 折行/截断入窗、省略行按 columns 截——直调面〔窄宽测试〕无外层 choke 亦不越帽）。
 */
function previewWindow(
  lines: readonly StyledLine[],
  toggleHint: string | undefined,
  columns: number,
): readonly StyledLine[] {
  if (lines.length <= CARD_PREVIEW_LINES) return lines;
  const dropped = lines.length - (CARD_PREVIEW_LINES - 1); // 头 2 + 尾 2 之外的省略行数
  const hint = expandHintOf(toggleHint);
  // L253 落码注⑥：已解绑（空串）只出计数——不嵌空键名段「—— 展开」（修前恒插值）
  const marker = truncateToWidth(
    hint === '' ? `  ⋯（已省 ${dropped} 行）` : `  ⋯（已省 ${dropped} 行——${hint} 展开）`,
    Math.max(0, columns),
  );
  return [
    ...lines.slice(0, 2),
    ...(marker === '' ? [] : [{ plain: marker, runs: [{ start: 0, end: marker.length, style: DIM_STYLE }] }]),
    ...lines.slice(-2),
  ];
}

/**
 * 插件卡体行集（2026-09-17 TUI 余量收官批③——回落恒在律单源 try/catch）。
 *
 * 查表命中且 renderResult 在场 → 以卡面事实现调（toolName 单源 = card.name）；
 * 返回非空行集 = 插件卡体（行集是呈现态非事实源——本函数每次渲染现调，
 * 不缓存不落 durable）。抛错 / 空行集 / 未命中 / 载荷缺席 / 坏形返回 →
 * null 走宿主缺省卡体（插件渲染器结构性不可劣化呈现面）。
 */
function renderPluginBodyLines(card: ToolCardView, columns: number): StyledLine[] | null {
  // 载荷缺席 = 无定稿期事实（孤儿兜底 ↳ 形不携载荷、防御位直落宿主）
  if (card.renderInput === undefined) return null;
  const hook = lookupToolRenderer(card.name)?.renderResult;
  if (hook === undefined) return null; // 未命中 / renderResult 钩子缺席
  try {
    const lines = hook({
      toolCallId: card.renderInput.toolCallId,
      toolName: card.name,
      arguments: card.renderInput.arguments,
      content: card.renderInput.content,
      isError: card.renderInput.isError,
      aborted: card.renderInput.aborted,
    });
    // 空行集回落 + 坏形返回（非数组/段非字符串文本）同回落档——渲染路径零崩
    if (!Array.isArray(lines) || lines.length === 0) return null;
    // 卡体帽同律（cardBodyOf 同语义——件 B 头尾化：超帽头 100 + 省略标记行
    //+ 尾 100，作用于行集）
    const capped =
      lines.length > CARD_BODY_MAX_LINES
        ? [
            ...lines.slice(0, CARD_BODY_HEAD_LINES),
            [{ text: cardBodyOmissionMarker(lines.length - CARD_BODY_MAX_LINES) }] as RendererLine,
            ...lines.slice(-CARD_BODY_TAIL_LINES),
          ]
        : lines;
    return capped.map((line) => pluginLineToStyled(line, columns, card.theme));
  } catch {
    return null; // 抛错回落（含坏形段取值炸——整体降宿主缺省，不碎一行）
  }
}

/**
 * 插件行 → 带样式行（tone → 语义键直取；缺省与 'text' 档在 text 键 undefined
 * 时无前景游程——正文恒随终端前景）。超宽截断不折行 + 游程钳制（diff 档同律
 * ——游程几何保简）。
 */
function pluginLineToStyled(line: RendererLine, columns: number, theme: ResolvedTheme): StyledLine {
  let plain = '';
  const runs: StyleRun[] = [];
  for (const seg of line) {
    const start = plain.length;
    // 段文本先消毒再拼接（B-render 批）：游程锚消毒后 plain（R121 起 tab 保留——
    // 几何零变；宽度账行 aware，truncateToWidth 按停靠位截断不越帽）
    const text = sanitizeLineText(seg.text);
    plain += text;
    // tone 缺省 = 'text' 中性前景档；theme.text 可 undefined（无前景游程）
    const fg: ColorValue | undefined = theme[seg.tone ?? 'text'];
    if (fg !== undefined && plain.length > start) {
      runs.push({ start, end: plain.length, style: { fg } });
    }
  }
  const clipped = truncateToWidth(plain, columns);
  return { plain: clipped, runs: clampRuns(runs, clipped.length) };
}

/** 通用卡与 diff 折叠预览行数帽（R113 ③ / R117 ②——codex DETAIL_PREVIEW_LINES = 3） */
const DETAIL_PREVIEW_LINES = 3;

/** 通用卡空输出文案（R117 ②——07 §4.1 L196 `  └ (无输出)`） */
const GENERIC_NO_OUTPUT_TEXT = '(无输出)';

/** diff 折叠态 Generic 披露行文案（R113 ③——07 §4.1 L196 话术律，不用 `+N 行` 计数形） */
const DIFF_SHOW_DETAILS_TEXT = '+ 显示详情';

/**
 * 通用卡插件行集折叠预览（R117 ②）：MCP 来源（名含 `__`）取头 3 行 +
 * `+N 行（键 展开）`；动态/插件工具形取 `  … 前 N 行已隐` + 尾 3 行；整窗 DIM。
 * 保留插件行集自身缩进与前缀（不强加 `  └ `——插件渲染钩子优先律维持）。
 */
function previewGenericPluginLines(
  lines: readonly StyledLine[],
  isMcp: boolean,
  toggleHint: string | undefined,
  columns: number,
): StyledLine[] {
  if (lines.length <= DETAIL_PREVIEW_LINES) return lines.map(dimWholeRow);
  const dropped = lines.length - DETAIL_PREVIEW_LINES;
  if (isMcp) {
    const hint = expandHintOf(toggleHint);
    const label = `+${dropped} 行${hint === '' ? '' : `（${hint} 展开）`}`;
    return [
      ...lines.slice(0, DETAIL_PREVIEW_LINES).map(dimWholeRow),
      dimWholeRow(capStyledLine(slotWindowRow(label, null, false), columns)),
    ];
  }
  const hiddenRow = `  … 前 ${dropped} 行已隐`;
  return [
    dimWholeRow(
      capStyledLine({ plain: hiddenRow, runs: [{ start: 0, end: hiddenRow.length, style: DIM_STYLE }] }, columns),
    ),
    ...lines.slice(-DETAIL_PREVIEW_LINES).map(dimWholeRow),
  ];
}

/**
 * 通用卡宿主卡体渲染（R117 ②——07 §4.1 L196）：
 * - 空 body `[]`（background 委派 / 仅卡头形）→ 零体行；
 * - 空输出（单空串 `['']`）→ `  └ (无输出)` dim；
 * - 两形均走 `  └ ` 首行 + 4 空格续行槽、折宽 `columns − 4`；
 * - Err 腿（非工具 `isError: true` 正文）首行前置「错误：」dim（动态形尾窗截掉
 *   首行时标签随首行隐藏，不误挂到尾窗首行）；
 * - 展开态全量正常亮度；折叠态整窗 DIM：MCP 来源（名含 `__`）取头 3 屏行 +
 *   `+N 行（键 展开）`，动态/插件工具形取 `  … 前 N 行已隐` + 尾 3 屏行。
 */
function renderGenericBodyLines(card: ToolCardView, columns: number, isMcp: boolean): StyledLine[] {
  if (card.body.length === 0) return [];
  let end = card.body.length;
  if (end > 1 && card.body[end - 1] === '') end -= 1;
  if (end === 1 && card.body[0] === '') {
    return [dimWholeRow(capStyledLine(slotWindowRow(GENERIC_NO_OUTPUT_TEXT, null, true), columns))];
  }
  // Err 腿首行「错误：」dim（传输/调用级错误 transportError === true 必加；isError 工具正文原样不加前缀——R117 ② / 乙 B3）
  const addErrPrefix = card.transportError === true || (card.status === 'error' && card.renderInput?.isError !== true);
  const slotWidth = Math.max(1, columns - EXEC_WINDOW_SLOT_WIDTH);
  const visual: Array<{ text: string; runs: readonly StyleRun[] }> = [];
  for (let i = 0; i < end; i++) {
    const rawText = card.body[i]!;
    const rawRuns = card.bodyRuns?.[i] ?? null;
    const prefix = i === 0 && addErrPrefix ? '错误：' : '';
    const text = prefix + rawText;
    const runs: StyleRun[] = [];
    if (prefix !== '') runs.push({ start: 0, end: prefix.length, style: DIM_STYLE });
    if (rawRuns !== null) {
      for (const r of rawRuns) {
        runs.push({ start: r.start + prefix.length, end: r.end + prefix.length, style: r.style });
      }
    }
    for (const seg of wrapTextSegments(text, slotWidth, EXEC_WINDOW_SLOT_WIDTH)) {
      visual.push({ text: seg.text, runs: mapRunsOntoSegment(runs, seg.start, seg.end, 0) });
    }
  }
  if (card.expanded) {
    return visual.map((row, i) => capStyledLine(slotWindowRow(row.text, row.runs, i === 0), columns));
  }
  if (visual.length <= DETAIL_PREVIEW_LINES) {
    return visual.map((row, i) => dimWholeRow(capStyledLine(slotWindowRow(row.text, row.runs, i === 0), columns)));
  }
  const dropped = visual.length - DETAIL_PREVIEW_LINES;
  if (isMcp) {
    const head = visual
      .slice(0, DETAIL_PREVIEW_LINES)
      .map((row, i) => dimWholeRow(capStyledLine(slotWindowRow(row.text, row.runs, i === 0), columns)));
    const hint = expandHintOf(card.toggleHint);
    const label = `+${dropped} 行${hint === '' ? '' : `（${hint} 展开）`}`;
    return [...head, dimWholeRow(capStyledLine(slotWindowRow(label, null, false), columns))];
  }
  const hiddenRow = `  … 前 ${dropped} 行已隐`;
  const tail = visual
    .slice(-DETAIL_PREVIEW_LINES)
    .map((row, i) => dimWholeRow(capStyledLine(slotWindowRow(row.text, row.runs, i === 0), columns)));
  return [
    dimWholeRow(
      capStyledLine({ plain: hiddenRow, runs: [{ start: 0, end: hiddenRow.length, style: DIM_STYLE }] }, columns),
    ),
    ...tail,
  ];
}

/* ---------------- ⑥ diff 档段几何与 bg 双通道（R-5 件 C——codex 对标） ---------------- */

/** diff 块体 4 空格缩进（codex diff 前缀位——块体各行共享） */
const DIFF_INDENT = '    ';
/**
 * diff 位 tab 展开档（07 §4.3 ⑥；2026-12-03 R121：全域缺省 2 退役——正文改 8 列
 * 停靠，diff 位专用 4 维持〔codex diff_render.rs:53-55 TAB_REPLACEMENT 只对 diff
 * 路成立〕）。导出供 diff-viewer 副屏同档消费（卡体与副屏同一 diff 面）。
 */
export const DIFF_TAB_WIDTH = 4;

/** 段行 kind（渲染位形——meta 已被段结构化消费） */
type DiffRowKind = 'ctx' | 'del' | 'add';

/** 计数括号串与游程（`(+N −M)`——+N 绿/−M 红/括号默认色；runs 相对串起点；diff 增删前景走 status-style 件 diffColor 单源——无 bold） */
function diffCountRuns(added: number, removed: number, theme: ResolvedTheme): { text: string; runs: StyleRun[] } {
  const addedText = `+${added}`;
  const removedText = `−${removed}`;
  return {
    text: `(${addedText} ${removedText})`,
    runs: [
      { start: 1, end: 1 + addedText.length, style: { fg: diffColor('added', theme) } },
      {
        start: 2 + addedText.length,
        end: 2 + addedText.length + removedText.length,
        style: { fg: diffColor('removed', theme) },
      },
    ],
  };
}

/** 段 added 行数（'+' 标记行——计数括号与卡头总计数消费） */
function sectionAdded(section: PatchSection): number {
  return section.lines.filter((line) => line.kind === 'add').length;
}

/** 段 removed 行数（'-' 标记行） */
function sectionRemoved(section: PatchSection): number {
  return section.lines.filter((line) => line.kind === 'del').length;
}

/**
 * diff 卡头行（成功卡专用形）：`• ` dim + 动词 bold + 路径 + `(+N −M)` 计数
 * 括号。单文件动词随段（Added/Deleted/Edited）+ 路径在头（无段头）；Move to
 * 段路径呈 `旧 → 新`（53 轮件 A），纯移段（无行流）动词 Renamed 且无计数
 * 括号（delete 同律——无行体无计数）、带行流移段 Edited + 计数照旧。多文件
 * `Edited N files` + 总计数（N = 去重路径数——同文件多段罕见形按路径数计）。
 */
function renderDiffHeaderLine(sections: readonly PatchSection[], columns: number, theme: ResolvedTheme): StyledLine {
  /** 纯移段判据（moveTo 在场且零行流——只改名不改内容） */
  const isPureMove = (section: PatchSection): boolean =>
    section.kind === 'update' && section.moveTo !== undefined && section.lines.length === 0;
  const verbOf = (section: PatchSection): string =>
    section.kind === 'add'
      ? 'Added'
      : section.kind === 'delete'
        ? 'Deleted'
        : isPureMove(section)
          ? 'Renamed'
          : 'Edited';
  /** 段路径呈现（Move to 段 = `旧 → 新`——moveTo 缺席原样） */
  const pathOf = (section: PatchSection): string =>
    section.moveTo !== undefined ? `${section.path} → ${section.moveTo}` : section.path;
  /** 计数括号判据：delete 段与纯移段无行体 → 无计数（诚实——无行体无计数） */
  const hasCounts = (section: PatchSection): boolean => section.kind !== 'delete' && !isPureMove(section);
  let plain: string;
  let runs: StyleRun[];
  if (sections.length === 1) {
    const section = sections[0]!;
    const verb = verbOf(section);
    plain = `• ${verb} ${sanitizeLineText(pathOf(section))}`;
    runs = [
      { start: 0, end: 2, style: DIM_STYLE }, // '• '
      { start: 2, end: 2 + verb.length, style: { bold: true } }, // 动词段
    ];
    if (hasCounts(section)) {
      const counts = diffCountRuns(sectionAdded(section), sectionRemoved(section), theme);
      const base = plain.length + 1;
      plain += ` ${counts.text}`;
      runs.push(...counts.runs.map((run) => ({ ...run, start: run.start + base, end: run.end + base })));
    }
  } else {
    const fileCount = new Set(sections.map((section) => section.path)).size;
    plain = `• Edited ${fileCount} ${fileCount === 1 ? 'file' : 'files'}`;
    runs = [
      { start: 0, end: 2, style: DIM_STYLE },
      { start: 2, end: 8, style: { bold: true } }, // 'Edited'
    ];
    const totalAdded = sections.reduce((sum, section) => sum + sectionAdded(section), 0);
    const totalRemoved = sections.reduce((sum, section) => sum + sectionRemoved(section), 0);
    const counts = diffCountRuns(totalAdded, totalRemoved, theme);
    const base = plain.length + 1;
    plain += ` ${counts.text}`;
    runs.push(...counts.runs.map((run) => ({ ...run, start: run.start + base, end: run.end + base })));
  }
  return capStyledLine({ plain, runs }, columns);
}

/**
 * 多文件段头行：`  └ ` dim + 路径裸 + 计数红绿（delete 段与纯移段无计数括
 * 号——无行体无计数）；Move to 段路径呈 `旧 → 新`；前缀引 exec 窗常量单源
 * （挖掘 29 轮件 3）
 */
function renderDiffSectionHeaderLine(section: PatchSection, columns: number, theme: ResolvedTheme): StyledLine {
  const pathText = section.moveTo !== undefined ? `${section.path} → ${section.moveTo}` : section.path;
  let plain = `${EXEC_WINDOW_PREFIX}${sanitizeLineText(pathText)}`;
  const runs: StyleRun[] = [{ start: 0, end: EXEC_WINDOW_PREFIX.length, style: DIM_STYLE }]; // '  └ ' dim 前缀
  const pureMove = section.kind === 'update' && section.moveTo !== undefined && section.lines.length === 0;
  if (section.kind !== 'delete' && !pureMove) {
    const counts = diffCountRuns(sectionAdded(section), sectionRemoved(section), theme);
    const base = plain.length + 1;
    plain += ` ${counts.text}`;
    runs.push(...counts.runs.map((run) => ({ ...run, start: run.start + base, end: run.end + base })));
  }
  return capStyledLine({ plain, runs }, columns);
}

/**
 * diff 段集 → 行集（R113 ③ + R115 ②③）：
 * - 展开态（`preview = false`）：多文件逐段 `  └` 段头 + 段间空行 + 全量段体；
 * - 主动折叠态（`preview = true`）：每文件 `  └ path (+n −m)` 子头恒显 + 每文件
 *   非 ctx 前 3 渲染行（ctx 行不占预算）+ 若有任意隐藏行则末尾追加 Generic 披露
 *   `    + 显示详情` dim；折叠体行不整面 dim（仅行号槽按主题分档）。
 */
function renderDiffSectionLines(
  sections: readonly PatchSection[],
  columns: number,
  theme: ResolvedTheme,
  startLines: ReadonlyArray<number | undefined> | undefined,
  preview: boolean,
): StyledLine[] {
  const lines: StyledLine[] = [];
  let anyHidden = false;
  sections.forEach((section, i) => {
    if (i > 0) lines.push({ plain: '', runs: [] }); // 段间空行
    if (sections.length > 1) lines.push(renderDiffSectionHeaderLine(section, columns, theme));
    const rendered = renderDiffSectionBodyLines(section, columns, theme, startLines?.[i], preview);
    lines.push(...rendered.lines);
    if (rendered.hidden) anyHidden = true;
  });
  if (preview && anyHidden) {
    lines.push(dimWholeRow(capStyledLine(slotWindowRow(DIFF_SHOW_DETAILS_TEXT, null, false), columns)));
  }
  return lines;
}

/** token 流 → 游程（offset 平移；plain 段跳过——与 syntaxRuns 同律） */
function tokensToRuns(tokens: readonly HighlightToken[], offset: number, theme: Readonly<ResolvedTheme>): StyleRun[] {
  const runs: StyleRun[] = [];
  let cursor = offset;
  for (const token of tokens) {
    if (token.type !== 'plain' && token.text !== '') {
      runs.push({ start: cursor, end: cursor + token.text.length, style: { fg: tokenStyle(token.type, theme).fg } });
    }
    cursor += token.text.length;
  }
  return runs;
}

/**
 * 段体行集（R113 ③ + R115 ②③）：
 * - 行号流：update 双计数器自 startLine 起、add 自 1、缺席全空槽；
 * - 语法高亮（R115 ③）：总字节 > 512 KiB 或总行数 > 10 000 整段跳过退单色；
 *   hunk 内按段行序传递词法器 carry 态（跨 `@@` hunk 清零不保留）；词级对增删
 *   两行锚段均不叠 dim（增删由符号列 + 行级 bg 带区分）；
 * - 折叠预览（R113 ③）：跳过 ctx 行（不占 3 行预算，仍推进词法 carry 态以保后续
 *   增删行高亮准确），每段至多留前 3 渲染行并上报 `hidden`。
 */
function renderDiffSectionBodyLines(
  section: PatchSection,
  columns: number,
  theme: ResolvedTheme,
  startLine: number | undefined,
  preview: boolean,
): { lines: StyledLine[]; hidden: boolean } {
  if (section.kind === 'delete') return { lines: [], hidden: false };
  // R115 ③：超 512 KiB 或 10 000 行短路退单色（codex exceeds_highlight_limits 同律）
  let totalBytes = 0;
  for (const line of section.lines) totalBytes += Buffer.byteLength(line.text, 'utf8');
  const lang = exceedsHighlightLimits(totalBytes, section.lines.length)
    ? undefined
    : languageForPath(section.moveTo ?? section.path);
  const spec: LanguageSpec | null = lang === undefined ? null : resolveSpec(lang);
  let oldNo: number | undefined = section.kind === 'update' ? startLine : undefined;
  let newNo: number | undefined = section.kind === 'add' ? 1 : startLine;
  const rows: Array<{ kind: DiffRowKind; text: string; lineNo: number | undefined }> = [];
  for (const line of section.lines) {
    const text = line.kind === 'ctx' && line.text.startsWith(' ') ? line.text.slice(1) : line.text;
    if (line.kind === 'ctx') {
      rows.push({ kind: 'ctx', text, lineNo: section.kind === 'add' ? newNo : oldNo });
      if (oldNo !== undefined) oldNo++;
      if (newNo !== undefined) newNo++;
    } else if (line.kind === 'del') {
      rows.push({ kind: 'del', text, lineNo: oldNo });
      if (oldNo !== undefined) oldNo++;
    } else {
      rows.push({ kind: 'add', text, lineNo: newNo });
      if (newNo !== undefined) newNo++;
    }
  }
  const gutterWidth = Math.max(1, ...rows.map((row) => (row.lineNo === undefined ? 0 : String(row.lineNo).length)));
  const lines: StyledLine[] = [];
  let hidden = false;
  // 词法 carry 态只在本次调用（= 一个文件段 = 一个 hunk）内按行序传递；跨 hunk
  // 不保留（每次调用从 null 起步——codex「Cross-hunk state is intentionally not
  // preserved」同律；apply_patch 文法无 @@ hunk 头，段即 hunk）
  let oldCarry: CarryState | null = null;
  let newCarry: CarryState | null = null;
  let i = 0;
  while (i < rows.length) {
    const row = rows[i]!;
    if (row.kind === 'del' && rows[i + 1]?.kind === 'add') {
      const add = rows[i + 1]!;
      const delText = sanitizeLineText(row.text, DIFF_TAB_WIDTH);
      const addText = sanitizeLineText(add.text, DIFF_TAB_WIDTH);
      let delSynRuns: StyleRun[] = [];
      let addSynRuns: StyleRun[] = [];
      if (spec !== null) {
        const delRes = tokenizeLine(delText, spec, oldCarry);
        oldCarry = delRes.carryOut;
        delSynRuns = tokensToRuns(delRes.tokens, 0, theme);
        const addRes = tokenizeLine(addText, spec, newCarry);
        newCarry = addRes.carryOut;
        addSynRuns = tokensToRuns(addRes.tokens, 0, theme);
      }
      const segs = diffWords(delText, addText);
      lines.push(
        ...diffRowStyledLines(
          'del',
          delText,
          row.lineNo,
          gutterWidth,
          columns,
          theme,
          wordPairRuns(segs, 'del', diffColor('removed', theme), delSynRuns),
          false,
        ),
      );
      lines.push(
        ...diffRowStyledLines(
          'add',
          addText,
          add.lineNo,
          gutterWidth,
          columns,
          theme,
          wordPairRuns(segs, 'add', diffColor('added', theme), addSynRuns),
          false,
        ),
      );
      i += 2;
      continue;
    }
    const text = sanitizeLineText(row.text, DIFF_TAB_WIDTH);
    if (row.kind === 'ctx') {
      let synRuns: StyleRun[] = [];
      if (spec !== null) {
        const res = tokenizeLine(text, spec, newCarry);
        oldCarry = res.carryOut;
        newCarry = res.carryOut;
        synRuns = tokensToRuns(res.tokens, 0, theme);
      }
      if (preview) {
        hidden = true;
        i++;
        continue;
      }
      lines.push(...diffRowStyledLines('ctx', text, row.lineNo, gutterWidth, columns, theme, synRuns, false));
      i++;
      continue;
    }
    // 孤立 del/add：仍推进对应侧词法 carry 态，整行前景红/绿维持不动
    if (spec !== null) {
      if (row.kind === 'del') oldCarry = tokenizeLine(text, spec, oldCarry).carryOut;
      else newCarry = tokenizeLine(text, spec, newCarry).carryOut;
    }
    // 孤立 del/add：仍推进对应侧词法 carry 态，整行前景红/绿维持不动（diffColor 单源——无 bold）
    const fg = diffColor(row.kind === 'del' ? 'removed' : 'added', theme);
    lines.push(
      ...diffRowStyledLines(row.kind, text, row.lineNo, gutterWidth, columns, theme, wholeRun(text, { fg }), true),
    );
    i++;
  }
  if (preview && lines.length > DETAIL_PREVIEW_LINES) {
    return { lines: lines.slice(0, DETAIL_PREVIEW_LINES), hidden: true };
  }
  return { lines, hidden };
}

/**
 * 单 diff 行 → 带样式行集（⑥ 行几何 + R115 ② 行号槽派生定值）：
 * 首行 = 4 空格 + 右对齐号槽（缺席 = 空槽）+ 空格 + 符号列（+/−/空格）+ 内容；
 * 续行 = 内容列对齐（4 + gutterWidth + 2 空格）。行号槽按 `diffGutterStyle` 分板
 * 分档着色（亮板槽 bg `#aceebb`/`#ffcecb` + 前景 `#1f2328`、暗板槽 DIM）；
 * bg 双通道（runs 洞补 + fillBg 尾腿）维持。
 */
function diffRowStyledLines(
  kind: DiffRowKind,
  content: string,
  lineNo: number | undefined,
  gutterWidth: number,
  columns: number,
  theme: ResolvedTheme,
  contentRuns: StyleRun[],
  paintWholeRow: boolean,
): StyledLine[] {
  const sign = kind === 'del' ? '-' : kind === 'add' ? '+' : ' ';
  const gutter = lineNo === undefined ? ' '.repeat(gutterWidth) : String(lineNo).padStart(gutterWidth);
  const contentCol = DIFF_INDENT.length + gutterWidth + 2; // 首行内容列 = 续行内容列
  const segments = wrapByGraphemes(content, Math.max(1, columns - contentCol));
  const bg = kind === 'add' ? theme.diffAddedBg : kind === 'del' ? theme.diffRemovedBg : undefined;
  const gutterStyle = diffGutterStyle(kind, theme, bg);
  const paintGutter = lineNo !== undefined || (!theme.dark && bg !== undefined);
  const lines: StyledLine[] = [];
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s]!;
    const prefix = s === 0 ? `${DIFF_INDENT}${gutter} ${sign}` : ' '.repeat(contentCol);
    const plain = `${prefix}${seg.text}`;
    const gutterStart = DIFF_INDENT.length;
    const gutterEnd = s === 0 ? DIFF_INDENT.length + gutterWidth + 1 : contentCol;
    const bodyStart = s === 0 ? DIFF_INDENT.length + gutterWidth + 1 : contentCol;
    const runs: StyleRun[] = [];
    // 1. 左缘 4 空格缩进（行 bg 在场时铺行底色）
    if (bg !== undefined) {
      runs.push({ start: 0, end: gutterStart, style: { bg } });
    }
    // 2. 行号槽（R115 ②：亮板槽 bg+fg / 暗板槽 dim；无号且暗板时若行 bg 在场仅铺 bg）
    if (paintGutter) {
      runs.push({ start: gutterStart, end: gutterEnd, style: gutterStyle });
    } else if (bg !== undefined) {
      runs.push({ start: gutterStart, end: gutterEnd, style: { bg } });
    }
    // 3. 符号列 + 内容列（孤立行整段 diff 前景；词级对/ctx 行按 contentRuns 平移并洞补 bg）
    if (paintWholeRow) {
      const fgStyle = contentRuns[0]?.style ?? {};
      const bodyStyle: CellStyle = bg !== undefined ? { ...fgStyle, bg } : fgStyle;
      if (bodyStart < plain.length) {
        runs.push({ start: bodyStart, end: plain.length, style: bodyStyle });
      }
    } else {
      const mapped = mapRunsOntoSegment(contentRuns, seg.start, seg.end, prefix.length);
      let cursor = bodyStart;
      // R115 乙 M4：词级对 diff 行首段符号列 `-`/`+`（`[bodyStart, bodyStart + 1)`）
      // 显式写入 diff 前景色（有行 bg 时并入 bg），防 16 档降采或语法着色下符号列失色
      if (s === 0 && kind !== 'ctx') {
        const signFg = diffColor(kind === 'del' ? 'removed' : 'added', theme);
        runs.push({
          start: bodyStart,
          end: bodyStart + 1,
          style: bg !== undefined ? { fg: signFg, bg } : { fg: signFg },
        });
        cursor = bodyStart + 1;
      }
      if (bg !== undefined) {
        for (const run of mapped) {
          if (run.start > cursor) runs.push({ start: cursor, end: run.start, style: { bg } });
          runs.push({ ...run, style: { ...run.style, bg } });
          cursor = Math.max(cursor, run.end);
        }
        if (cursor < plain.length) runs.push({ start: cursor, end: plain.length, style: { bg } });
      } else {
        runs.push(...mapped);
      }
    }
    if (bg !== undefined) {
      lines.push({ ...capStyledLine({ plain, runs }, columns), fillBg: bg });
    } else {
      lines.push(capStyledLine({ plain, runs }, columns));
    }
  }
  return lines;
}

/**
 * 段族 → 游程（R115 ③ 翻档）：目标类段 = diff 色整段（R4 语义优先——语法色不进
 * 变段）；锚段（same）= 预计算的行语法游程（hunk carry 产物）与段区间交集——
 * **增删两行锚段均不叠 dim**（codex diff_render.rs:913-926 对 Insert/Delete
 * 同路 remove_modifier(DIM)，增删由符号列 + 行级 bg 带区分）。
 */
function wordPairRuns(
  segs: readonly { kind: 'same' | 'del' | 'add'; text: string }[],
  kind: 'del' | 'add',
  diffFg: CellStyle['fg'],
  synRuns: readonly StyleRun[],
): StyleRun[] {
  const runs: StyleRun[] = [];
  let cursor = 0;
  for (const seg of segs) {
    if (seg.kind === kind) {
      if (seg.text !== '') runs.push({ start: cursor, end: cursor + seg.text.length, style: { fg: diffFg } });
      cursor += seg.text.length;
    } else if (seg.kind === 'same') {
      for (const run of synRuns) {
        const start = Math.max(run.start, cursor);
        const end = Math.min(run.end, cursor + seg.text.length);
        if (start < end) runs.push({ start, end, style: run.style });
      }
      cursor += seg.text.length;
    }
  }
  return runs;
}

/** 整行单游程助手（空行返零游程——裸行形） */
function wholeRun(text: string, style: CellStyle): StyleRun[] {
  return text === '' ? [] : [{ start: 0, end: text.length, style }];
}

// dim 样式（卡头简述段与折叠预览共用——SGR 2；注⑩：engine DIM_STYLE 正典单源）

/**
 * 单行构造位消毒（B-render 批）：sanitizeDisplayText 单源消毒（CR 与 ESC 序列
 * 剥除 / 其余 C0 与 DEL 剥除；tab 自 2026-12-03 R121 起缺省**保留**——上注「语义
 * 展开 2 空格」不再适用，正文 tab 8 列停靠行 aware、inline 主屏透传终端；diff
 * 档卡体经 tabWidth = DIFF_TAB_WIDTH 4 定宽展开维持〔codex TAB_REPLACEMENT
 * 只对 diff 路成立〕）+ LF 归一空格（单行语义——消毒单源保留 LF 供折行族分段，
 * 本族单行构造 LF 落发射即未记账物理行）。修前构造位以原始文本测宽截断：tab
 * 记宽 1、发射位消毒展开 2 空格——截断记宽放行的行实际发射宽超帽，终端
 * autowrap 产未记账物理行（物理行账漂移族）；R121 后宽度账四面行 aware 同律，
 * truncateToWidth / capStyledLine 对含 tab 行按停靠位计宽，账面一致。卡头 /
 * diff 档 / 插件行构造位统一先经本消毒再测宽截断。导出单源（backend/transcript
 * 简行族 argsBrief/resultBrief 同律消费——2026-09-21 补修批升格；依赖方向
 * backend→blocks 既有）。
 */
export function sanitizeLineText(text: string, tabWidth?: number): string {
  return sanitizeDisplayText(text, tabWidth).replace(/\n/g, ' ');
}

/** 折叠预览整面 dim（既有游程样式并入 dim——diff 色保留亮度降档；fillBg 尾腿
 *  透传〔挖掘 29 轮件 1〕：diff 行自持 bg 面不随档位丢失——丢了即被 withCardBg
 *  以卡面 bg 覆写，局部覆盖律破） */
function addDim(line: StyledLine): StyledLine {
  if (line.runs.length === 0) {
    return line.plain === ''
      ? line
      : { plain: line.plain, runs: [{ start: 0, end: line.plain.length, style: DIM_STYLE }], fillBg: line.fillBg };
  }
  return {
    plain: line.plain,
    runs: line.runs.map((run) => ({ ...run, style: { ...run.style, dim: true } })),
    fillBg: line.fillBg,
  };
}
