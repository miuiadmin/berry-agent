/**
 * 链接呈现档与进程级一次解析槽（2026-12-03 R105 ①——07 篇 L274 3c 规范先行
 * 「终端分档是探测非开关——门律维持不增 settings 键」）。
 *
 * - 两档：`LabelOnly`（支持终端——label underline，目标走 OSC-8 元数据）／
 *   `WithDestination`（Apple Terminal／Warp／dumb／未知／任一 multiplexer／TERM
 *   `screen*`·`tmux*`／`STY`／非 tty——label underline + ` (url)` link 样式）。探测归
 *   backend/terminal-detection `detectHyperlinkCarrier` 纯函数（判据分表）；
 * - **进程级一次解析**：装配层启动期 `configureProcessLinkContext` 一次定格，
 *   此后只读（二次配置值不同即**返 false 拒写**——禁中途翻：span 文本随档变 → 行集几何变，
 *   流式判稳必须恒在同一进程级常量下；拒写时档位与 cwd 闭包都不更新，同值调用幂等返 true）；
 *   未配置 = LabelOnly（单测/直接构造 doc 的确定性缺省）；
 * - **三路同注**：流式（StreamingMarkdown）/ 定稿（MarkdownDoc.of）/ 回看器
 *   （HistoryViewer 页级 LiveTranscript）构造时读本槽（LiveTranscriptOptions.linkContext
 *   可显式覆盖——测试注入面）；会话 cwd（本地链接目标相对化之本）经 `cwd` 闭包
 *   随槽注入——聚焦会话工作区根现读（Codex `render_markdown_text_with_width_and_cwd`
 *   会话 cwd 同义）。
 */

/** 链接呈现档（两档——探测结果，非用户开关） */
export type LinkDisplay = 'label-only' | 'with-destination';

/**
 * 行内解析的链接呈现上下文（parseInline 第四参——MarkdownDoc／StreamingMarkdown
 * 构造注入）：linkDisplay 档位 + 本地链接目标相对化的工作目录（缺席 = 绝对路径原样）。
 */
export interface LinkRenderContext {
  readonly linkDisplay: LinkDisplay;
  readonly cwd?: string;
}

/** LabelOnly 缺省上下文（零 cwd——未注入时绝对路径不相对化） */
export const LABEL_ONLY_CONTEXT: LinkRenderContext = Object.freeze({ linkDisplay: 'label-only' });

/** 进程级档位（启动期一次定格；未配置 = label-only） */
let processDisplay: LinkDisplay = 'label-only';
/** 进程级 cwd 解析闭包（聚焦会话工作区根——构造 doc 时现读） */
let processCwd: (() => string | undefined) | null = null;
/** 进程级槽是否已定格（true 后异值再配置返 false 拒写——非抛） */
let processConfigured = false;

/**
 * 进程级一次配置（装配层启动期调用——host tui-entry）：display = 探测结果；
 * cwd = 聚焦会话工作区根闭包（每次构造 doc 现读）。**首写定格**：已定格后同值
 * 调用幂等（仅可更新 cwd 闭包），异值调用拒写返 false（禁中途翻——R105 硬约束；
 * 同进程多次起跑 TUI〔测试形〕沿首次档位，调用方可据返回值告警）。单测改档请走
 * doc / LiveTranscript 的显式上下文参数。
 */
export function configureProcessLinkContext(display: LinkDisplay, cwd?: () => string | undefined): boolean {
  if (processConfigured && display !== processDisplay) return false;
  processDisplay = display;
  if (cwd !== undefined) processCwd = cwd;
  processConfigured = true;
  return true;
}

/**
 * 进程级上下文现值（doc 构造时读一次即定格于该 doc）：档位 = 进程级常量；
 * cwd = 闭包现读（聚焦会话工作区根）。
 */
export function processLinkContext(): LinkRenderContext {
  const cwd = processCwd?.();
  return cwd === undefined ? { linkDisplay: processDisplay } : { linkDisplay: processDisplay, cwd };
}
