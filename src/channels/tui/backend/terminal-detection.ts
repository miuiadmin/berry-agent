/**
 * 终端探测纯函数件（2026-12-03 R105 ①——07 篇 L274 3c 规范先行「终端分档是探测非开关」）。
 *
 * 与 osc.ts 的 detectNotifyCarrier 同为「读环境、零 IO」的探测纯函数，但**判据分表**：
 * 通知载波探测问「OSC 9 桌面通知可达否」（五家名册 + tmux 二级探针），本件问
 * 「OSC-8 超链的 label 是否足以承载目标」（链接呈现档）——两族终端名单不同不得合并
 * 判据（R13 注）。探测结果由装配层在进程启动期解析一次、写进程级槽后不再翻
 * （span 文本随档变 → 行集几何变——流式判稳必须恒在同一进程级常量下）。
 *
 * 判据（对标来源 codex-rs/tui/src/markdown_render/web_links.rs `WebLinkDisplay::
 * for_terminal` + `hide_web_link_destination`，:59-96）：
 * 1. 非 tty / `STY`（screen 会话）在场 → WithDestination；
 * 2. 任一 multiplexer 在场（tmux：`TMUX`·`TMUX_PANE` 任一非空；zellij：`ZELLIJ`·
 *    `ZELLIJ_SESSION_NAME`·`ZELLIJ_VERSION` 任一非空）→ WithDestination；
 * 3. `TERM` = `dumb` 或 `screen*`·`tmux*` 起头 → WithDestination；
 * 4. 终端识别（对标来源 codex-rs/terminal-detection/src/lib.rs `detect_terminal_identity_
 *    from_env`，:256-361 同序）：`TERM_PROGRAM`（非空且非 tmux 才一级采信）→
 *    GHOSTTY_RESOURCES_DIR（非空）→ WEZTERM_VERSION / ITERM_* / KITTY_WINDOW_ID·TERM 含
 *    kitty / ALACRITTY_SOCKET·TERM=alacritty / KONSOLE_VERSION / GNOME_TERMINAL_SCREEN /
 *    VTE_VERSION / WT_SESSION（在场即算）→ `TERM` 能力串回退（xterm-ghostty·xterm-rex·
 *    wezterm）→ 未知；支持终端（Ghostty／iTerm2／WezTerm／Rex／kitty／VS Code／
 *    Alacritty／Windows Terminal／Konsole／GNOME Terminal／VTE）取 LabelOnly，其余
 *    （Apple Terminal／Warp／dumb／未知）取 WithDestination——未知终端与 multiplexer
 *    保留目标可见，防 label 成为唯一可用 URL 的黑洞（对标来源头注）。
 */
import type { LinkDisplay } from '../markdown/link-display.js';

/**
 * 链接呈现探测的环境投影（装配层注入——缺省 process.env + stdout tty 位；测试注入面
 * 同源）。键集 = 探针册单源：stdoutIsTty / TERM / TERM_PROGRAM / STY / TMUX·TMUX_PANE /
 * ZELLIJ 三键 / GHOSTTY_RESOURCES_DIR / WEZTERM_VERSION / ITERM 三键 / KITTY_WINDOW_ID /
 * ALACRITTY_SOCKET / KONSOLE_VERSION / GNOME_TERMINAL_SCREEN / VTE_VERSION / WT_SESSION。
 */
export interface HyperlinkEnv {
  /** stdout 是否终端（对标来源 `std::io::stdout().is_terminal()`——非 tty 恒显目标） */
  readonly stdoutIsTty: boolean;
  readonly TERM?: string;
  readonly TERM_PROGRAM?: string;
  /** screen 会话（对标来源 `std::env::var_os("STY").is_some()`） */
  readonly STY?: string;
  readonly TMUX?: string;
  readonly TMUX_PANE?: string;
  readonly ZELLIJ?: string;
  readonly ZELLIJ_SESSION_NAME?: string;
  readonly ZELLIJ_VERSION?: string;
  readonly GHOSTTY_RESOURCES_DIR?: string;
  readonly WEZTERM_VERSION?: string;
  readonly ITERM_SESSION_ID?: string;
  readonly ITERM_PROFILE?: string;
  readonly ITERM_PROFILE_NAME?: string;
  readonly KITTY_WINDOW_ID?: string;
  readonly ALACRITTY_SOCKET?: string;
  readonly KONSOLE_VERSION?: string;
  readonly GNOME_TERMINAL_SCREEN?: string;
  readonly VTE_VERSION?: string;
  readonly WT_SESSION?: string;
}

/** 探测读取的环境键（hyperlinkEnvOf 投影用——与 HyperlinkEnv 键集同源） */
const ENV_KEYS = [
  'TERM',
  'TERM_PROGRAM',
  'STY',
  'TMUX',
  'TMUX_PANE',
  'ZELLIJ',
  'ZELLIJ_SESSION_NAME',
  'ZELLIJ_VERSION',
  'GHOSTTY_RESOURCES_DIR',
  'WEZTERM_VERSION',
  'ITERM_SESSION_ID',
  'ITERM_PROFILE',
  'ITERM_PROFILE_NAME',
  'KITTY_WINDOW_ID',
  'ALACRITTY_SOCKET',
  'KONSOLE_VERSION',
  'GNOME_TERMINAL_SCREEN',
  'VTE_VERSION',
  'WT_SESSION',
] as const;

/**
 * 进程环境 → 探测投影（缺省 process.env；tty 位由调用方给——装配层按注入 IO 形判）。
 * 未定义的键不入投影（与测试注入的对象形零差异）。
 */
export function hyperlinkEnvOf(env: Readonly<Record<string, string | undefined>>, stdoutIsTty: boolean): HyperlinkEnv {
  const picked: Record<string, string> = {};
  for (const key of ENV_KEYS) {
    const value = env[key];
    if (value !== undefined) picked[key] = value;
  }
  return { stdoutIsTty, ...picked } as HyperlinkEnv;
}

/** TERM_PROGRAM 归一化（对标来源 terminal_name_from_term_program :412-418：trim + 剔除空格/`-`/`_`/`.` + ASCII 小写） */
function normalizeTermProgram(value: string): string {
  return value
    .trim()
    .replace(/[ \-_.]/g, '')
    .toLowerCase();
}

/** 非空串判（对标来源 `has_non_empty`：去首尾空白后长度 > 0） */
function hasNonEmpty(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

/** 在场判（对标来源 `has`：键在场即算——空串亦算） */
function has(value: string | undefined): boolean {
  return value !== undefined;
}

/** 支持终端名册（归一化键——取 LabelOnly；对标来源 TerminalName 十一家） */
const LABEL_ONLY_TERM_PROGRAMS: ReadonlySet<string> = new Set([
  'ghostty',
  'rex',
  'iterm',
  'iterm2',
  'itermapp',
  'vscode',
  'wezterm',
  'kitty',
  'alacritty',
  'konsole',
  'gnometerminal',
  'vte',
  'windowsterminal',
]);

/**
 * 链接呈现档探测（纯函数—— detectNotifyCarrier 同例、判据分表）：见件头四步序。
 */
export function detectHyperlinkCarrier(env: HyperlinkEnv): LinkDisplay {
  // 1. 非 tty / screen 会话 → 恒显目标
  if (!env.stdoutIsTty || has(env.STY)) return 'with-destination';
  // 2. 任一 multiplexer 在场 → 恒显目标
  const tmux = hasNonEmpty(env.TMUX) || hasNonEmpty(env.TMUX_PANE);
  const zellij = hasNonEmpty(env.ZELLIJ) || hasNonEmpty(env.ZELLIJ_SESSION_NAME) || hasNonEmpty(env.ZELLIJ_VERSION);
  if (tmux || zellij) return 'with-destination';
  // 3. TERM 能力串门
  const term = env.TERM ?? '';
  if (term === 'dumb' || term.startsWith('screen') || term.startsWith('tmux')) return 'with-destination';
  // 4. 终端识别（对标来源同序——TERM_PROGRAM 非空且非 tmux 才一级采信）
  const termProgram = env.TERM_PROGRAM ?? '';
  if (hasNonEmpty(termProgram) && termProgram.trim().toLowerCase() !== 'tmux') {
    return LABEL_ONLY_TERM_PROGRAMS.has(normalizeTermProgram(termProgram)) ? 'label-only' : 'with-destination';
  }
  if (hasNonEmpty(env.GHOSTTY_RESOURCES_DIR)) return 'label-only'; // Ghostty
  if (has(env.WEZTERM_VERSION)) return 'label-only'; // WezTerm
  if (has(env.ITERM_SESSION_ID) || has(env.ITERM_PROFILE) || has(env.ITERM_PROFILE_NAME)) return 'label-only'; // iTerm2
  if (has(env.KITTY_WINDOW_ID) || term.includes('kitty')) return 'label-only'; // kitty
  if (has(env.ALACRITTY_SOCKET) || term === 'alacritty') return 'label-only'; // Alacritty
  if (has(env.KONSOLE_VERSION)) return 'label-only'; // Konsole
  if (has(env.GNOME_TERMINAL_SCREEN)) return 'label-only'; // GNOME Terminal
  if (has(env.VTE_VERSION)) return 'label-only'; // VTE 后端
  if (has(env.WT_SESSION)) return 'label-only'; // Windows Terminal
  if (hasNonEmpty(env.TERM)) {
    // TERM 能力串回退：xterm-ghostty / xterm-rex / wezterm 三形可识别支持终端
    if (term === 'xterm-ghostty' || term === 'xterm-rex' || term === 'wezterm' || term === 'wezterm-mux')
      return 'label-only';
    return 'with-destination'; // 其余（含 dumb 已在步 3 截）= 未知
  }
  return 'with-destination'; // 未知终端
}
