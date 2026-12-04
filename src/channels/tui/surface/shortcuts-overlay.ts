/**
 * `?` 速查覆盖层（`ShortcutsOverlay`——tui-screen 总体设计 §4 条目 3 / §10 B9；
 * 契约真源 = 07 篇 L245〔2026-12-02 B0 批注 + 2026-12-03 3d 规范先行 R158〕与 L278
 * R158 对端翻档注）。对偶 codex `tui/src/bottom_pane/shortcut_overlay.rs` 与
 * `tui/src/shortcut_help.rs`。
 *
 * 定位：composer 上方**占位视图**（above 槽位 `shortcuts` 段——占布局非覆盖层：
 * 增高只吃转录行、composer 与 footer 不动），两模式同件——inline 占转录与 composer
 * 之间，owned 占转录下部。键盘图视图（Tab 切 US QWERTY 网格）归 B9 后独立小件
 * （R158 ④），本件只落列表视图。
 *
 * 契约要点（编号随规范 R 项）：
 * - **R158 ① 速查门去忙态闸**：`?` 门控 = 空稿 ∧ 非 paste burst ∧ 无 `hint_override`
 *   ∧ 无模态视图——**不看任务运行态**（流式帧继续）。门本体在键位册 `global.help`
 *   的 when 门（`keys/registry.ts` `helpShortcutGate`）与编排层，本件不持门；
 * - **R158 ② 行集每次打开现算**（`buildShortcutGroups`）：读键位册生效键集
 *   （`Keymap.actions`——R152 改键后重开自动重建）+ 忙态（「发送／追加输入」「中断／退出」
 *   双态标签）；未绑定项隐藏；不在词表的动作不入速查（全量键位册归 `/help` 副屏）；
 *   leader 和弦入「输入」组（R09 保留——条目按和弦表投影，调用位供数）；
 * - **R158 ③ 键名样式**：速查覆盖层键名取 **accent 无 bold**（`/help` 副屏键帽段维持
 *   bold，两者分立）；组头 bold、动作词默认前景、底行命令两段着色（命令词 accent、
 *   动作词 secondary）；键名经 `displayLabelChord` 平台投影（`keys/hint.ts` 单源）；
 * - **分组**：输入 / 会话 / 转录（对偶 codex Compose / Session / Transcript 三组）；
 *   列数随宽度三 → 二 → 一（对偶 `shortcut_help.rs` `group_lines`）；空条目组不呈现；
 * - **高度不足**：截断正文 + 倒数第二行 `… 放大窗口查看全部` dim，底行命令钉末行
 *   （对偶 `shortcut_overlay.rs:352-366` `render`）；
 * - **底行命令**：命令在场才出（调用位只在 `/keymap` 已注册时传入——不指路未落地命令）。
 *
 * 屏幕模型无关：只认 `Renderable` 两段协议，不 import `drivers/**`。
 */
import type { CellBuffer, CellStyle, Region, Renderable } from '../../engine/index.js';
import { EMPTY_STYLE, ellipsize, splitGraphemes, stringWidth, wrapText } from '../../engine/index.js';
import type { ResolvedTheme } from '../theme/index.js';
import { displayLabelChord } from '../keys/hint.js';
import { isChordBinding, type ActionView } from '../keys/registry.js';

/* ---------------- 行集契约 ---------------- */

/** 单条速查条目（键名已投影——显示词；双键为 `a / b` 备选形） */
export interface ShortcutEntry {
  /** 键名显示词（平台投影后） */
  readonly key: string;
  /** 动作词（用户面话术） */
  readonly action: string;
}

/** 速查分组（组头 + 条目列） */
export interface ShortcutGroup {
  readonly title: string;
  readonly entries: readonly ShortcutEntry[];
}

/** 和弦条目（调用位自和弦表投影——leader 前缀下的完成键；`binding` = 键位册文法和弦串） */
export interface ShortcutChord {
  readonly binding: string;
  readonly actionId: string;
}

/** 行集构造输入（每次打开现算——调用位供数） */
export interface ShortcutGroupsInput {
  /** 键位册投影（解析后生效键集） */
  readonly actions: readonly ActionView[];
  /** leader 和弦条目（缺席 = 不列和弦） */
  readonly chords?: readonly ShortcutChord[];
  /** 任务运行态（true = 「追加输入」「排队」「中断」标签） */
  readonly isBusy: boolean;
  /** 平台（键名投影——缺省 `process.platform`） */
  readonly platform?: NodeJS.Platform;
}

/** 速查动作短词（定词，或随忙闲分诊的两态词）；动作语义真源在键位册 */
type ShortcutWord = string | ((isBusy: boolean) => string);

/**
 * 动作 id → 速查动作词（用户面话术面——07 §4.4 律一：禁「档 / 在册 / 缺省」等内部词，
 * 故权限档写「权限模式」）。不在表的动作 id 以键位册标签回落；键位册亦无则不入速查。
 */
const SHORT_WORDS: Readonly<Record<string, ShortcutWord>> = Object.freeze({
  'editor.new-line': '换行',
  'editor.paste-image': '粘贴图片',
  'editor.external-edit': '外部编辑器',
  'editor.history-search': '回搜历史',
  'editor.history-prev': '上一条历史',
  'editor.queue-edit-last': '弹回排队末条',
  'editor.undo': '撤销',
  'editor.redo': '重做',
  'editor.submit': (isBusy) => (isBusy ? '追加输入' : '发送消息'),
  'editor.queue': '排队',
  'global.mode-cycle': '切换权限模式',
  'chat.decrease-reasoning-effort': '降低推理',
  'chat.increase-reasoning-effort': '提高推理',
  'global.copy-response': '复制最近回复',
  'global.interrupt': (isBusy) => (isBusy ? '中断' : '退出'),
  'global.open-transcript': '转录回看',
  'global.jobs': '后台任务',
  'global.model-picker': '模型选择',
  'global.help': '帮助',
  'thinking.toggle': '思考块开关',
  'tools.toggle-expand': '工具卡开关',
});

/**
 * 单键动作行规格：`pick` = 独占显示键（在场且在键集内即只列此键——如中断行只列 ctrl+c，
 * 键集首键 escape 只在忙态作中断、不作主显示）；缺省取键集前两键（首键主显示、次键备选）；
 * `when` = 只在某忙闲态出行
 */
interface RowSpec {
  readonly id: string;
  readonly pick?: string;
  readonly when?: 'busy' | 'idle';
}

/** 字面前缀行（不在键位册——输入层固定触发符：命令 / 提及 / 技能 / shell 直达） */
const PREFIX_ROWS: readonly ShortcutEntry[] = Object.freeze([
  { key: '/', action: '命令' },
  { key: '@', action: '提及文件' },
  { key: '$', action: '技能' },
  { key: '!', action: 'shell 命令' },
]);

/** R10 回溯行（闲态 esc esc 编辑上一条消息——忙态 esc 是中断，不列） */
const BACKTRACK_ROW: ShortcutEntry = Object.freeze({ key: 'esc esc', action: '编辑上一条消息' });

/** 分组呈现序（输入 / 会话 / 转录——对偶 codex `bindings()` 三组；leader 和弦入输入组） */
const GROUP_SPECS: readonly {
  readonly title: string;
  readonly prefix?: readonly ShortcutEntry[];
  readonly idleOnly?: readonly ShortcutEntry[];
  readonly rows: readonly RowSpec[];
  readonly chords?: boolean;
}[] = Object.freeze([
  {
    title: '输入',
    prefix: PREFIX_ROWS,
    idleOnly: [BACKTRACK_ROW],
    chords: true,
    rows: [
      { id: 'editor.new-line' },
      { id: 'editor.paste-image' },
      { id: 'editor.external-edit' },
      { id: 'editor.history-search' },
      { id: 'editor.history-prev' },
      { id: 'editor.queue-edit-last' },
      { id: 'editor.undo' },
      { id: 'editor.redo' },
    ],
  },
  {
    title: '会话',
    rows: [
      { id: 'editor.submit', pick: 'enter' },
      { id: 'editor.queue', when: 'busy' },
      { id: 'global.mode-cycle' },
      { id: 'chat.decrease-reasoning-effort' },
      { id: 'chat.increase-reasoning-effort' },
      { id: 'global.copy-response' },
      { id: 'global.interrupt', pick: 'ctrl+c' },
    ],
  },
  { title: '转录', rows: [{ id: 'global.open-transcript' }] },
]);

/**
 * 三组行集构造（纯函数——R158 ② 每次打开现算）：按分组呈现序取动作当前键集——单键行只列
 * 单键（和弦串不入：leader 和弦经 `chords` 入输入组），主显示键优先、次键为备选
 * （`a / b` 形；第三键起不入——多为别名，速查面不展开）；未绑定项隐藏（单键集为空）；
 * 不在词表的动作以键位册标签回落、键位册亦无则不入。组内呈现序 = `GROUP_SPECS` 声明序
 * （速查面按使用频度排序，与键位册册序无关）。
 */
export function buildShortcutGroups(input: ShortcutGroupsInput): ShortcutGroup[] {
  const byId = new Map<string, ActionView>();
  for (const action of input.actions) byId.set(action.id, action);
  const platform = input.platform ?? process.platform;
  const wordOf = (actionId: string): string | null => {
    const word = SHORT_WORDS[actionId];
    if (word !== undefined) return typeof word === 'function' ? word(input.isBusy) : word;
    return byId.get(actionId)?.label ?? null;
  };
  return GROUP_SPECS.map((spec) => {
    const entries: ShortcutEntry[] = [...(spec.prefix ?? [])];
    for (const row of spec.rows) {
      // 忙闲门：`when` 在场时只在对应态出行
      if (row.when === 'busy' && !input.isBusy) continue;
      if (row.when === 'idle' && input.isBusy) continue;
      const action = byId.get(row.id);
      if (action === undefined) continue;
      const singles = action.keys.filter((binding) => !isChordBinding(binding));
      // 独占显示键在场（如中断行只列 ctrl+c——键集首键 escape 不作主显示键）；否则取前两键
      const ordered = row.pick !== undefined && singles.includes(row.pick) ? [row.pick] : singles.slice(0, 2);
      if (ordered.length === 0) continue; // 未绑定项隐藏
      const action_ = wordOf(row.id);
      if (action_ === null) continue;
      entries.push({
        key: ordered.map((binding) => displayLabelChord(binding, platform)).join(' / '),
        action: action_,
      });
    }
    if (!input.isBusy) entries.push(...(spec.idleOnly ?? []));
    if (spec.chords === true && input.chords !== undefined) {
      for (const chord of input.chords) {
        const action_ = wordOf(chord.actionId);
        if (action_ === null) continue;
        entries.push({ key: displayLabelChord(chord.binding, platform), action: action_ });
      }
    }
    return { title: spec.title, entries };
  });
}

/* ---------------- 排版（对偶 shortcut_help.rs） ---------------- */

/** 带样式文本段 */
export interface ShortcutSpan {
  readonly text: string;
  readonly style: Readonly<CellStyle>;
}

/** 排版行（零或多个带样式段；空行 = 空段列） */
export type ShortcutLine = readonly ShortcutSpan[];

/** 样式环境（主题派生——accent 键名 / secondary 次级段） */
export interface ShortcutStyleEnv {
  readonly theme: ResolvedTheme;
}

/** 左缩进列数（对偶 codex `FOOTER_INDENT_COLS`——`inset_footer_hint_area`） */
export const SHORTCUTS_INDENT_COLS = 2;

/** 列隙（对偶 `shortcut_help.rs:5` `COLUMN_GAP = 4`） */
export const SHORTCUTS_COLUMN_GAP = 4;

/** 标题行词 */
export const SHORTCUTS_HEADING = '键盘快捷键';

/** 高度不足截断提示（对偶 `shortcut_overlay.rs:361` `… resize to see all`） */
export const SHORTCUTS_RESIZE_HINT = '… 放大窗口查看全部';

/** 加粗样式（标题 / 组头） */
const BOLD_STYLE: Readonly<CellStyle> = Object.freeze({ bold: true });

/** dim 样式（截断提示） */
const DIM_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** 空行 */
const EMPTY_LINE: ShortcutLine = Object.freeze([]);

/** 截断提示行 */
const RESIZE_HINT_LINE: ShortcutLine = Object.freeze([{ text: SHORTCUTS_RESIZE_HINT, style: DIM_STYLE }]);

/** 行显示宽 */
function lineWidth(line: ShortcutLine): number {
  let width = 0;
  for (const span of line) width += stringWidth(span.text);
  return width;
}

/**
 * 组内排版（对偶 `Group::lines`）：组头 bold + 条目行——键名 accent 无 bold、按组内
 * 最宽键右补齐 2 列、动作词默认前景。空条目组返空（不呈现组头）。
 */
function groupLinesOf(group: ShortcutGroup, keyStyle: Readonly<CellStyle>): ShortcutLine[] {
  if (group.entries.length === 0) return [];
  let keyWidth = 0;
  for (const entry of group.entries) keyWidth = Math.max(keyWidth, stringWidth(entry.key));
  return [
    [{ text: group.title, style: BOLD_STYLE }],
    ...group.entries.map((entry) => [
      { text: entry.key, style: keyStyle },
      { text: ' '.repeat(keyWidth - stringWidth(entry.key) + 2), style: EMPTY_STYLE },
      { text: entry.action, style: EMPTY_STYLE },
    ]),
  ];
}

/**
 * 多列并排（对偶 `columns`）：行数取各列最大行数；短列以空行补齐；列间补
 * `列宽 − 本行宽 + 列隙`（同列各行起列对齐）。
 */
function joinColumns(columns: readonly (readonly ShortcutLine[])[], widths: readonly number[]): ShortcutLine[] {
  const height = Math.max(0, ...columns.map((lines) => lines.length));
  const result: ShortcutLine[] = [];
  for (let row = 0; row < height; row++) {
    const line: ShortcutSpan[] = [];
    for (let column = 0; column < columns.length; column++) {
      const entry = columns[column]![row] ?? EMPTY_LINE;
      line.push(...entry);
      if (column + 1 < columns.length) {
        line.push({
          text: ' '.repeat(Math.max(0, widths[column]! - lineWidth(entry)) + SHORTCUTS_COLUMN_GAP),
          style: EMPTY_STYLE,
        });
      }
    }
    result.push(line);
  }
  return result;
}

/**
 * 速查分组列排版（纯函数——对偶 `group_lines`）：列数随宽度三 → 二 → 一——
 * ① 组宽和 + 列隙 × 2 ≤ 宽 → 各组并排；② 首组宽 + 列隙 + max(余两组宽) ≤ 宽 →
 * 两列（首组 | 余组纵向叠放、组间空行）；③ 否则单列逐组（组间空行）。
 * 空条目组不参与。
 */
export function layoutShortcutGroups(
  groups: readonly ShortcutGroup[],
  width: number,
  env: ShortcutStyleEnv,
): ShortcutLine[] {
  // R158 ③：键名 accent 无 bold（16 档 accent 缺席 = Reset 无 bold——色域档降级非退场）
  const keyStyle: Readonly<CellStyle> =
    env.theme.accent !== undefined ? Object.freeze({ fg: env.theme.accent }) : EMPTY_STYLE;
  const laid = groups.map((group) => groupLinesOf(group, keyStyle)).filter((lines) => lines.length > 0);
  const widths = laid.map((lines) => Math.max(0, ...lines.map(lineWidth)));
  const usable = Math.max(1, Math.floor(width));
  const gap = SHORTCUTS_COLUMN_GAP;
  const sum = widths.reduce((acc, value) => acc + value, 0);
  let body: ShortcutLine[];
  if (laid.length <= 1 || sum + gap * 2 <= usable) {
    body = joinColumns(laid, widths);
  } else {
    const restWidth = Math.max(widths[1] ?? 0, widths[2] ?? 0);
    if (widths[0]! + gap + restWidth <= usable) {
      const rest: ShortcutLine[] = [...laid[1]!, EMPTY_LINE, ...laid.slice(2).flat()];
      body = joinColumns([laid[0]!, rest], [widths[0]!, restWidth]);
    } else {
      body = [];
      laid.forEach((lines, index) => {
        if (index > 0) body.push(EMPTY_LINE);
        body.push(...lines);
      });
    }
  }
  return [[{ text: SHORTCUTS_HEADING, style: BOLD_STYLE }], EMPTY_LINE, ...body];
}

/* ---------------- 渲染件 ---------------- */

/** `ShortcutsOverlay` 构造选项 */
export interface ShortcutsOverlayOptions {
  /** 行集（每次打开现算——`buildShortcutGroups` 产物） */
  readonly groups: readonly ShortcutGroup[];
  /** 主题（accent / secondary 单源） */
  readonly theme: ResolvedTheme;
  /**
   * 底行命令（对偶 `/keymap customize`——命令词 accent、动作词 secondary）。
   * 缺席 = 不出底行：调用位只在命令已注册时传入（不指路未落地命令）。
   */
  readonly footer?: { readonly command: string; readonly tail: string };
}

/**
 * `?` 速查覆盖层（`Renderable` 两段协议——编排层 `layoutFixed()` 量高一次后以
 * `shortcuts` 段承载，两模式同件）。量高与落位同一账（同一 `lines()` 产物）。
 */
export class ShortcutsOverlay implements Renderable {
  private readonly groups: readonly ShortcutGroup[];
  private readonly theme: ResolvedTheme;
  private readonly footer: { readonly command: string; readonly tail: string } | null;

  constructor(options: ShortcutsOverlayOptions) {
    this.groups = options.groups;
    this.theme = options.theme;
    this.footer = options.footer ?? null;
  }

  /** 底行（命令在场才出；超内容宽按词折行——首行命令词 accent、其余 secondary） */
  private footerLines(contentWidth: number): ShortcutLine[] {
    const footer = this.footer;
    if (footer === null) return [];
    const commandStyle: Readonly<CellStyle> =
      this.theme.accent !== undefined ? Object.freeze({ fg: this.theme.accent }) : EMPTY_STYLE;
    const tailStyle: Readonly<CellStyle> = Object.freeze({ fg: this.theme.secondary });
    const text = `${footer.command}${footer.tail}`;
    const rows = stringWidth(text) > contentWidth ? wrapText(text, contentWidth) : [text];
    const commandWidth = stringWidth(footer.command);
    return rows.map((row, index) => {
      const spans: ShortcutSpan[] = [];
      let width = 0;
      for (const grapheme of splitGraphemes(row)) {
        const style = index === 0 && width < commandWidth ? commandStyle : tailStyle;
        const last = spans[spans.length - 1];
        if (last !== undefined && last.style === style) spans[spans.length - 1] = { text: last.text + grapheme, style };
        else spans.push({ text: grapheme, style });
        width += stringWidth(grapheme);
      }
      return spans;
    });
  }

  /** 正文行（标题 + 空行 + 分组列——未截断） */
  private bodyLines(width: number): ShortcutLine[] {
    return layoutShortcutGroups(this.groups, Math.max(1, Math.floor(width) - SHORTCUTS_INDENT_COLS), {
      theme: this.theme,
    });
  }

  /** 量高 = 正文行数 + （底行在场）空行 + 底行数；宽 ≤ 缩进 = 0 */
  measure(width: number): number {
    if (!(width > SHORTCUTS_INDENT_COLS)) return 0;
    const footer = this.footerLines(Math.max(1, Math.floor(width) - SHORTCUTS_INDENT_COLS));
    return this.bodyLines(width).length + (footer.length > 0 ? 1 + footer.length : 0);
  }

  /**
   * 落位：各行自左缩进列起按段写出（超内容宽尾段 `…` 收口）。高度不足（对偶
   * `shortcut_overlay.rs:352-366`）：底行钉末行、正文让位——正文只剩「高度 − 底行数」行时
   * 留末行给截断提示（`… 放大窗口查看全部` dim）。宽 ≤ 缩进或高 ≤ 0 零写出。
   */
  render(buffer: CellBuffer, region: Region): void {
    if (!(region.width > SHORTCUTS_INDENT_COLS) || region.height <= 0) return;
    const contentWidth = region.width - SHORTCUTS_INDENT_COLS;
    const body = this.bodyLines(region.width);
    const footer = this.footerLines(contentWidth);
    let lines: ShortcutLine[];
    if (body.length + footer.length + (footer.length > 0 ? 1 : 0) <= region.height) {
      lines = footer.length > 0 ? [...body, EMPTY_LINE, ...footer] : body;
    } else {
      const keptFooter = footer.slice(0, region.height);
      const bodyHeight = region.height - keptFooter.length;
      const keptBody = body.slice(0, Math.max(0, bodyHeight - 1));
      lines = [...keptBody, ...(bodyHeight > 0 ? [RESIZE_HINT_LINE] : []), ...keptFooter];
    }
    for (let index = 0; index < lines.length; index++) {
      const row = region.row + index;
      let cursor = 0;
      for (const span of lines[index]!) {
        const remaining = contentWidth - cursor;
        if (remaining <= 0) break;
        const text = stringWidth(span.text) > remaining ? ellipsize(span.text, remaining) : span.text;
        if (text !== '') buffer.writeText(row, region.col + SHORTCUTS_INDENT_COLS + cursor, text, span.style);
        cursor += stringWidth(text);
      }
    }
  }
}
