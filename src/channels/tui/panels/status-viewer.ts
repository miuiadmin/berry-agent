/**
 * /status 状态汇总副屏件（07 §4.1 命令面增补批——TUI 本地拦截族）：版本 /
 * 模型位（当前 + 可用档计数——ux-4 翻档：凭证就绪过滤宇宙三处一句 + R87 思考档
 * dim 尾段）/ 模型凭证（ob-2 态 + **完整值入面——2026-09-28 全明文翻裁** + R87
 * 来源位）/ 权限与指令文件（R87 行集增六行之二）/ 会话（R87 完整 sessionId /
 * 会话题 / 派生自 / cwd 全路径 / 轮次 / git / 今日）/ 用量（R87 Token 用量 +
 * 上下文）/ 数据目录 / theme 生效档 / env 三键白名单。
 *
 * - **本地拦截族**（/exit 批先例）：不进通道核命令表（webui 零污染），词干
 *   恰零参命中即开屏——数据快照装配位现取注入（开屏一次快照档）；
 * - **排版（R87——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇 L293 排版批注；
 *   Codex `status/format.rs:16-82` FieldFormatter 形）**：`panels/format-fields`
 *   共享纯函数——2 空格缩进、标签列宽随本卡最长标签现算（原固定 10 列退役）、
 *   `label:` 冒号 + 补齐、标签与续行前缀 dim、值按词折续行对齐值列（ScrollView
 *   per-line 续行偏移——L206 R87 批注）、值列宽 ≤ 阈值退 2 空格外缩进；段头
 *   `── 运行时 ──` 保留为副屏特色、段间 1 空行；env 三键行并入同排版；
 *   工作区路径**不截断**（中段截断翻档——随折行对齐值列）；
 * - **`c` 键复制（R87）**：经 `statusText` 纯函数复制整段状态文本（onCopy 注入
 *   → backend writeClipboard——与 `/copy` 及 R15 转录卡同源；回执三态归注入位）；
 * - **退出键面（R157 只读 viewer 族定值——2026-12-03 TUI 对标 Codex 批 3a）**：q/Esc 收屏、
 *   Ctrl+C 收屏不打断（主屏再按 ctrl+c 打断）、Ctrl+D 归 ScrollView 半页下（不再
 *   退出进程；pager 键面全列见 keys/list-nav.ts）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { DIM_STYLE, splitGraphemes, graphemeWidth, stringWidth, truncateToWidth } from '../../engine/index.js';
import { ScrollView } from '../scroll/scroll-view.js';
import type { VisualSegment } from '../editor/visual-lines.js';
import { shortIdOf } from '../backend/transcript.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { hintLine } from '../keys/hint.js';
import { fitLine } from '../row-segments.js';
import { VIEWER_HEAD_MARK, headStyleOf, renderViewerHintBar, weakLineStyle } from './panel-chrome.js';
import { formatTokensCompact, contextRemainingPercent } from './usage-viewer.js';
import { formatFields, type FormattedFields } from './format-fields.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';

/** env 旋钮生效值条目（白名单三键——装配位定键序；null = 未设） */
export interface StatusEnvEntry {
  readonly key: string;
  readonly value: string | null;
}

/** 会话 Token 用量快照（R87——/usage 同源 foldSessionUsage：input/output 两桶，不含缓存） */
export interface StatusTokenUsage {
  readonly input: number;
  readonly output: number;
}

/** 上下文占用快照（R87——footer 行1 三件套同源：used / max；max ≤ 0 省行。批 D·③ 起 used 可空——「用量未知」态，面板落两段布局值位 `用量未知`、注文 ` · <窗>`） */
export interface StatusContextUsage {
  readonly used: number | null;
  readonly max: number | null;
}

/** 状态面板数据快照（装配位现取注入——面板收纯数据行，不触任何边外面） */
export interface StatusPanelData {
  /** 宿主版本（装配 options.version——缺席 = '0.0.0' 基线） */
  readonly version: string;
  /** 当前模型（provider/model 形——栈级旋钮现值） */
  readonly model: string;
  /** 可用模型档计数（ux-4 翻档——凭证就绪过滤宇宙；ctrl+p 循环//model 面板同源三处一句） */
  readonly modelCount: number;
  /**
   * 当前思考级别短词（R87——模型行括号段附当前思考级别 dim；装配位自
   * THINKING_LEVEL_SHORT 铸词注入；缺席 = 括号段不出思考位）
   */
  readonly thinkingLevel?: string;
  /** 模型凭证态（ob-2——modelCredentialStatus 开屏现算注入；值入面见 modelCredentialKey） */
  readonly modelCredential: 'ready' | 'unconfigured';
  /**
   * 模型凭证完整值（C-4 全明文翻裁 2026-09-28——人面所见即供血）：ready 时
   * 携真源值（env 供血值或绑定行胜出原值——modelCredentialKeyOf 现算）；
   * null/缺席 = 只呈态（unconfigured 形、开屏间隙配置变更防御位）
   */
  readonly modelCredentialKey?: string | null;
  /**
   * 模型凭证来源位（R87——绑定行／环境变量来源可见）：装配位按供血胜者铸词
   * （如「绑定行」/「环境变量」）；缺席 = 不出来源位
   */
  readonly modelCredentialSource?: string;
  /**
   * 权限行值（R87——`${SANDBOX_MODE_SHORT}（${审批策略词}）`：恒取通式「原词
   * （策略原值）」，不显换词——2026-12-05 YOLO 线 Stage 0「完全访问」勘正〔07
   * 篇 L293 本日批注 ①④：修前 `danger + never` 整词「完全访问」照搬对标
   * Full Access，而 berry 的 `never` = 直接拒，该词与机制相反；YOLO 换词归
   * footer 行 1 与头卡〕）；装配位铸词——会话两轴 fold 现值 ?? 栈基线；缺席 = 不推行
   */
  readonly permissions?: string;
  /**
   * 指令文件相对 cwd 路径（R87——project-instructions 发现器产物；缺席 = `<无>`；
   * undefined = 旧装配不推行）
   */
  readonly instructionsFile?: string | null;
  /** 会话 id（R87——完整 sessionId 呈现位；面板头行仍取短 id） */
  readonly sessionId: string;
  /** 会话题（R87——title 非空才出；装配位 sessionDisplayTitleOf 现取） */
  readonly sessionTitle?: string | null;
  /** 派生自（R87——origin === 'fork' 取 parent_id；缺席不推行） */
  readonly forkedFrom?: string | null;
  /** 工作区短名（cwd basename） */
  readonly cwdLabel: string;
  /**
   * 工作区全路径（挖掘 44 轮件 C——codex /status Directory 行同形）：装配位
   * homeRelativePath(root, homedir()) 现算注入的**呈现形**（$HOME 下 `~/rel`
   * 相对形 / 恰为 home 的 `~` 形 / 家外全路径直呈——realpath 分叉诚实回落）；
   * 缺席 = 回退 cwdLabel 短名形（旧装配/测试零扰动——gitHead 可选字段同律）。
   * footer 目录段不消费本字段（仍走 cwdLabel——两呈现面分立）。
   */
  readonly cwdFull?: string;
  /**
   * git 支名@短哈希（V-3 注⑦——footer 三段退役的承接受位）：值形 =
   * `支名@短哈希` / `支名@`（哈希读失败）/ `@短哈希`（detached）/ null
   * （非库/缺席——null 不推行，不虚报）。装配位 readGitHead 现算注入。
   */
  readonly gitHead?: string | null;
  /**
   * 轮次（会话 events fold——/usage 同数据源）：null = 焦点会话 driver 缺席
   * （不可知——装配位 driverOf 缺席形）不推行（与 gitHead/今日「缺席不推行」
   * 同律，不虚报 0 行；/usage 走持久日志恒有数，缺席仅 /status 折算路）。
   */
  readonly turns: number | null;
  /**
   * 今日全道耗（V-4 注⑪⑤——footer 今日段退役迁此）：快照档开屏现读
   * （allLanesSpentToday 呈现口径）；null/零耗 = 不推行（诚实缺席——不虚报
   * 零行）。
   */
  readonly todaySpent?: number | null;
  /** Token 用量（R87——会话全 run 累计 input/output；缺席不推行） */
  readonly tokenUsage?: StatusTokenUsage | null;
  /** 上下文占用（R87——max 缺席/非正省行；缺席不推行） */
  readonly context?: StatusContextUsage | null;
  /** 数据目录（null = :memory: 诊断形——诚实缺席行呈现） */
  readonly dataDir: string | null;
  /** theme 生效档（dark/light/auto——settings 档位非探测结果） */
  readonly theme: string;
  /** env 三键生效值（白名单制——恒三键，缺席值 null 呈现「未设」） */
  readonly env: readonly StatusEnvEntry[];
}

/** 状态面板装配选项 */
export interface StatusViewerOptions {
  readonly data: StatusPanelData;
  /**
   * 行集构建截宽锚（挖掘 44 轮件 C——历史选项位）：R87 起工作区路径不再截断
   * （随折行对齐值列），本键保留为兼容位零消费。
   */
  readonly columns?: number;
  readonly onExit: () => void;
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * `c` 键复制柄（R87——注入在场才有键行为，缺席 = 键无效零行为变〔onDelete 同律〕）：
   * 收整段状态文本（statusText 纯函数产物），回执三态路由归注入位（backend
   * writeClipboard → notify）。
   */
  readonly onCopy?: (text: string) => void;
  /**
   * 主题（界面美化役 2026-10-01 美学批——头行 accent 着色注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
}

/** 底行键面提示（R87：c 键复制——注入在场才出该段） */
const HINT_TEXT = hintLine('c 复制', 'q/esc 返回', '↑↓/pgup/pgdn/home/end 滚动');
const HINT_TEXT_PLAIN = hintLine('q/esc 返回', '↑↓/pgup/pgdn/home/end 滚动');

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 工作区路径 ~ 相对化呈现形（挖掘 44 轮件 C——codex relativize_to_home 同形；
 * 纯函数注入 home——真身 os.homedir()，装配位 tui-entry 消费）：恰为 home
 * → '~'；home 下 → '~/相对段'；家外 / realpath 分叉 → 原样直呈（不虚标 ~
 * ——canonical 根是 realpath 形，与 homedir 串不匹配时诚实回落）。
 */
export function homeRelativePath(path: string, home: string): string {
  if (home === '') return path; // 空 home 守卫——空前缀 '/' 会误吞一切绝对路径
  if (path === home) return '~'; // 恰为家目录——codex 空段 '~' 形
  // 尾斜杠归一：段界前缀匹配防 '/Users/alice' 误吃 '/Users/aliceish'
  const prefix = home.endsWith('/') ? home : `${home}/`;
  return path.startsWith(prefix) ? `~/${path.slice(prefix.length)}` : path;
}

/**
 * 尾侧整字截断（truncateToWidth 的镜像——挖掘 44 轮件 C 兜底配额用）：自尾
 * 向头按显示宽收字素，剩余列宽不足整字即止（不撕宽字符）。
 */
function tailToWidth(text: string, cols: number): string {
  if (cols <= 0) return '';
  const graphemes = splitGraphemes(text);
  const kept: string[] = [];
  let used = 0;
  for (let i = graphemes.length - 1; i >= 0; i--) {
    const w = graphemeWidth(graphemes[i]!);
    if (used + w > cols) break; // 剩余列宽不足整字——整字放弃（不产半字）
    used += w;
    kept.unshift(graphemes[i]!);
  }
  return kept.join('');
}

/**
 * 路径中段截断（挖掘 44 轮件 C——codex center_truncate_path 简化形）：**R87 起
 * /status 工作区行不再消费**（路径随折行对齐值列——07 篇 L293 中段截断翻档批注）；
 * 导出维持（纯函数——他面复用与测试直锁）。
 */
export function middleTruncatePath(value: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (stringWidth(value) <= maxWidth) return value;
  // 段切：剥首尾空段（绝对路径首空段——'/Users/…' 头段 = '/' + 首实段）
  const parts = value.split('/').filter((part, i, all) => part !== '' || (i !== 0 && i !== all.length - 1));
  if (parts.length >= 3) {
    const head = value.startsWith('/') ? `/${parts[0]}` : parts[0];
    const candidate = `${head}/…/${parts[parts.length - 1]}`;
    if (stringWidth(candidate) <= maxWidth) return candidate; // 段形可容——保首尾丢中段
  }
  // 兜底：头尾配额（… 占 1 列，余宽对半——不撕宽字符，stringWidth/truncateToWidth 同族律）
  const rest = maxWidth - 1;
  const headBudget = Math.floor(rest / 2);
  return `${truncateToWidth(value, headBudget)}…${tailToWidth(value, rest - headBudget)}`;
}

/**
 * 审批策略值词（R87——与 /permissions 面板 `审批策略：<值>` 同源原值）。三值齐
 * `ask` / `on-request` / `never`（2026-12-05 YOLO 线 Stage 0——07 篇 L293 本日批注 ②：
 * 修前只列两值、`on-request` 走回落裸词；R190 三值补全 + 2026-12-07 四值（auto-approve）——与 safety
 * APPROVAL_POLICY_MODES 值域同集，channels 不 import safety〔边表律〕故本表
 * 自持呈现词、由装配测试对拍）。
 */
export const PERMISSION_POLICY_WORDS: Readonly<Record<string, string>> = Object.freeze({
  ask: 'ask',
  'on-request': 'on-request',
  'auto-approve': 'auto-approve', // 2026-12-07 闭集四值（07 L293 本日批注——四值齐）
  never: 'never',
});

/**
 * 权限行值拼装（R87——`${SANDBOX_MODE_SHORT}（${审批策略词}）`：恒取通式「原词
 * （策略原值）」）。2026-12-05 YOLO 线 Stage 0「完全访问」勘正（07 篇 L293 本日
 * 批注 ①）：修前 `danger + never` 特判整词「完全访问」——照搬对标 card.rs
 * Permissions 行（对标 Full Access = 无沙箱 ×「从不询问」），而 berry 的 `never`
 * = **直接拒**（04 §9 审批档位值集条），「完全访问」与机制相反；自此特判删除、
 * `danger + never` → 「无沙箱（never）」，与对标的差异登记为有意分歧。沙箱短词表
 * SANDBOX_MODE_SHORT 由装配位铸入，本函数只拼。
 */
export function permissionsValue(sandboxShort: string, policy: string): string {
  return `${sandboxShort}（${PERMISSION_POLICY_WORDS[policy] ?? policy}）`;
}

/**
 * 状态行集构造（纯函数——测试直锁消费；R87 排版翻档：formatFields 单源——段头
 * `── 运行时 ──` 保留 + 段间 1 空行；标签列随本卡最长标签现算）。
 * 行序对齐 Codex card.rs:857-895（模型 → 会话 → 用量），berry 独有行按段归位。
 */
export function buildStatusFields(data: StatusPanelData, columns?: number): FormattedFields {
  void columns; // R87：工作区行不截断——兼容位零消费
  const modelNote =
    data.modelCount > 0
      ? `（可用 ${data.modelCount} 档${data.thinkingLevel !== undefined && data.thinkingLevel !== '' ? ` · 思考 ${data.thinkingLevel}` : ''}）`
      : '（模型目录空）';
  const credential =
    data.modelCredential === 'ready'
      ? `ready · ${data.modelCredentialKey ?? '（未设置——环境变量与模型绑定均未配置）'}${
          data.modelCredentialSource !== undefined && data.modelCredentialSource !== ''
            ? `（来源：${data.modelCredentialSource}）`
            : ''
        }`
      : '未配置——/credentials add --model-provider 或 /guide';
  const sessionRows = [{ label: '会话', value: data.sessionId }];
  if (data.sessionTitle !== undefined && data.sessionTitle !== null && data.sessionTitle.trim() !== '') {
    sessionRows.push({ label: '会话题', value: data.sessionTitle });
  }
  if (data.forkedFrom !== undefined && data.forkedFrom !== null && data.forkedFrom !== '') {
    sessionRows.push({ label: '派生自', value: data.forkedFrom });
  }
  sessionRows.push({ label: '工作区', value: data.cwdFull ?? data.cwdLabel });
  if (data.gitHead != null && data.gitHead !== '') sessionRows.push({ label: 'git', value: data.gitHead });
  if (data.turns != null) sessionRows.push({ label: '轮次', value: `${data.turns}` });
  if (data.todaySpent != null && data.todaySpent > 0)
    sessionRows.push({ label: '今日', value: formatTokensCompact(data.todaySpent) }); // token 值紧凑形（07 篇 L278 token 计数一律紧凑形）
  const usageRows: { label: string; value: string; note?: string }[] = [];
  if (data.tokenUsage != null) {
    const { input, output } = data.tokenUsage;
    usageRows.push({
      label: 'Token 用量',
      value: `${formatTokensCompact(input + output)} total`,
      note: `（${formatTokensCompact(input)} input + ${formatTokensCompact(output)} output）`,
    });
  }
  if (data.context != null) {
    // 批 D·③ 三面同形分形（/status 两段布局——不省行）：
    // - used 缺席 ∧ 窗在场 = 值位 `用量未知`、注文 ` · <窗>`；
    // - used 缺席 ∧ 窗亦缺席 = 整段缺席（免空行）；
    // - used 在场 ∧ 帽缺席 = 裸呈紧凑值（行仍在）；两者在场 = 剩比 + 注文。
    const max = data.context.max;
    const hasMax = max !== null && max > 0;
    const used = data.context.used;
    if (used === null) {
      if (hasMax)
        usageRows.push({
          label: '上下文',
          value: '用量未知',
          note: ` · ${formatTokensCompact(max)}`,
        });
    } else if (hasMax) {
      usageRows.push({
        label: '上下文',
        value: `剩 ${contextRemainingPercent(used, max)}%`,
        note: ` · ${formatTokensCompact(used)} / ${formatTokensCompact(max)}`,
      });
    } else {
      usageRows.push({ label: '上下文', value: formatTokensCompact(used) });
    }
  }
  return formatFields({
    sections: [
      {
        head: '── 运行时 ──',
        rows: [
          { label: '版本', value: data.version },
          { label: '模型', value: data.model, note: modelNote },
          { label: '模型凭证', value: credential },
          ...(data.permissions !== undefined ? [{ label: '权限', value: data.permissions }] : []),
          ...(data.instructionsFile !== undefined
            ? [
                {
                  label: '指令文件',
                  value:
                    data.instructionsFile !== null && data.instructionsFile !== '' ? data.instructionsFile : '<无>',
                },
              ]
            : []),
        ],
      },
      { head: '── 会话 ──', rows: sessionRows },
      ...(usageRows.length > 0 ? [{ head: '── 用量 ──', rows: usageRows }] : []),
      {
        head: '── 环境 ──',
        rows: [
          { label: '数据目录', value: data.dataDir ?? '（:memory: 模式——未使用数据目录）' },
          { label: '主题', value: data.theme },
          // env 三键（白名单制——键名本身即标签，并入同排版同一标签列；值缺席「未设」）
          ...data.env.map((entry) => ({ label: entry.key, value: entry.value ?? '未设' })),
        ],
      },
    ],
  });
}

/** 状态行集（纯文本行——R87 排版产物的 lines 视图；旧签名保留供测试/装配直读） */
export function buildStatusLines(data: StatusPanelData, columns?: number): string[] {
  return buildStatusFields(data, columns).lines;
}

/** 状态文本纯文本（R87 `statusText`——`c` 键复制载荷，与 /copy 及 R15 转录卡同源） */
export function statusText(data: StatusPanelData): string {
  return buildStatusFields(data).text;
}

/**
 * 状态汇总内容件：ScrollView 子类 + OverlayContent（副屏 root）。行集构造后
 * 静态（快照档）；R87 排版——per-line 续行偏移对齐值列 + 标签/续行前缀 dim。
 */
export class StatusViewer extends ScrollView implements OverlayContent {
  private readonly data: StatusPanelData;
  private readonly onExit: (() => void) | undefined;
  /** `c` 键复制柄（R87——缺席 = 键无效） */
  private readonly onCopy: ((text: string) => void) | undefined;
  /** 退出闭锁（同批多事件只退一次——q 与 Esc 竞发防御位） */
  private exited = false;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private readonly headStyle: Readonly<CellStyle>;
  /** dim 样式（标签与续行前缀） */
  private readonly dimStyle: Readonly<CellStyle> = DIM_STYLE;
  /** 字段行几何（R87——writeSlice 分段写消费） */
  private readonly fields: FormattedFields;

  constructor(options: StatusViewerOptions) {
    // 界面美化役 2026-10-01 美学批 + V-3 注⑨①取色承接：分段头弱线取色（`── 运行时 ──`
    // 等分段线族经 panel-chrome 弱线样式——weakRule 在场整行弱线色、键缺席回退 dim 既有形）；
    // 续行缩进走 per-line 档（R87——值列对齐，取代悬挂缩进档）
    const theme = options.theme ?? DEFAULT_THEME;
    const fields = buildStatusFields(options.data, options.columns);
    const lineStyle = weakLineStyle(theme);
    super({ lineStyle, continuationIndent: fields.continuationIndent });
    this.fields = fields;
    this.data = options.data;
    this.onExit = options.onExit;
    this.onCopy = options.onCopy;
    this.headStyle = headStyleOf(theme);
    // 快照档行集静态——resize 不重算，渲染期 ScrollView 按实际 region 宽重折同 HistoryViewer 律
    this.setLines(this.fields.lines);
    this.scrollToTop(); // 开屏锚顶（ScrollView 缺省贴尾为回看器语义——状态首段是运行时头）
  }

  /** 量高：头行 + 视口全量 + 底行提示（副屏 root 不经布局路） */
  measure(width: number): number {
    return 1 + super.measure(width) + 1;
  }

  /** 落位：头行（accent + fitLine 收口）→ 滚动视口（super.render）→ 底行提示（fitLine 收口） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    // 界面美化役美学注④/⑤：头符 ◉（查看族）accent 着色 + 非条目行 fitLine 收口
    buffer.writeText(
      region.row,
      region.col,
      fitLine(`${VIEWER_HEAD_MARK} 状态汇总 · 会话 ${shortIdOf(this.data.sessionId)}`, region.width),
      this.headStyle,
    );
    const viewHeight = region.height - 2;
    if (viewHeight > 0) {
      super.render(buffer, { row: region.row + 1, col: region.col, width: region.width, height: viewHeight });
    }
    // 底行：键面提示（c 键复制——注入在场才出）+ 滚动位置读数（挖掘 31 轮 [5]——右缘 NN%）
    renderViewerHintBar(buffer, region, this.onCopy === undefined ? HINT_TEXT_PLAIN : HINT_TEXT, this.scrollPercent());
  }

  /**
   * 视口切片写出覆写（R87 排版）：字段行首段 = 标签 span dim + 值默认色 +
   * 注记尾段 dim（模型行括号段 / 用量行括号段）；续段 = 缩进前缀 dim + 正文
   * 默认色；非字段行（段头 / 空行）走 lineStyle（弱线色 / dim 回退）。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const line = this.fields.lines[seg.line] ?? '';
    const geometry = this.fields.fieldAt(seg.line);
    if (geometry === undefined) {
      super.writeSlice(buffer, region, displayRow, seg); // 段头 / 空行——基类 lineStyle 档
      return;
    }
    const indentCols = seg.startCol > 0 ? this.continuationColsOfLine(seg.line) : 0; // 基类同源钳制（R87 per-line 档）
    const at = region.col + indentCols;
    if (indentCols > 0) buffer.writeText(region.row + displayRow, region.col, ' '.repeat(indentCols), this.dimStyle);
    const segStart = seg.startCol;
    const segEnd = segStart + seg.length;
    const noteStart = geometry.noteStart ?? null;
    // 首段与续段统一按三段区间切片着色（列偏移按显示宽算——UTF-16 下标差 ≠ 列差）：
    // [segStart, labelEnd) 标签段 dim → [labelEnd, bodyEnd) 值段默认色 → [bodyEnd, segEnd) 注记尾段 dim。
    // 续段横跨 noteStart（如窄屏长模型名折行后中途进入括号注记）时同样精准分段，不丢 dim。
    const labelEnd = Math.min(Math.max(segStart, geometry.labelEnd), segEnd);
    if (labelEnd > segStart) {
      buffer.writeText(region.row + displayRow, at, line.slice(segStart, labelEnd), this.dimStyle);
    }
    const bodyEnd = noteStart === null ? segEnd : Math.min(Math.max(labelEnd, noteStart), segEnd);
    if (bodyEnd > labelEnd) {
      buffer.writeText(
        region.row + displayRow,
        at + stringWidth(line.slice(segStart, labelEnd)),
        line.slice(labelEnd, bodyEnd),
      );
    }
    if (noteStart !== null && segEnd > bodyEnd) {
      buffer.writeText(
        region.row + displayRow,
        at + stringWidth(line.slice(segStart, bodyEnd)),
        line.slice(bodyEnd, segEnd),
        this.dimStyle,
      );
    }
  }

  /** 事件分发（副屏内容终局消费——键面同 HelpViewer；c 复制键 R87） */
  handleEvent(event: InputEvent): boolean {
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 收屏回主屏、不打断在飞 run（R157 只读 viewer 族定值——2026-12-03
      // TUI 对标 Codex 批 3a；onInterrupt / onQuit 柄保留供装配面零改兼容）；
      // Ctrl+D 归 ScrollView 半页下（不再退出进程）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      if (this.onCopy !== undefined && isPlainKey(k, 'c')) {
        this.onCopy(statusText(this.data));
        return true;
      }
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text' && event.text === 'q') {
      this.exit(); // kitty disambiguate 轨纯键打字走 text 事件——key 路防御同判
      return true;
    }
    if (event.kind === 'text' && event.text === 'c' && this.onCopy !== undefined) {
      this.onCopy(statusText(this.data)); // kitty 轨 text 路同判（q 同律）
      return true;
    }
    super.handleEvent(event); // 滚动键（未消费键终局吞——模态独占）
    return true;
  }

  /** 退出（闭锁——单次） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}
