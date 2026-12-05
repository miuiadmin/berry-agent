/**
 * danger 档确认闸面板件（2026-12-02 TUI 对标 Codex 批 R03——07 §4.1 L322 翻档注
 * 「danger 档确认」）：进入 danger 档的两条 TUI 路（/permissions 弹层选定 danger
 * 行、shift+tab 循环键循环至 danger——含 /permissions <档> 内联形）都先弹本件，
 * 确认后才切档；取消 = 留原档零副作用。
 *
 * 形（规范钉死）：标题「启用无沙箱模式？」+ 红字后果句 + 否定项排前（「取消」
 * 在前、「是，仍要继续」在后）。
 *
 * 对标来源（只作注释引证——标识符零品牌词）：codex tui/src/chatwidget/
 * permission_popups.rs:340（requires_confirmation = preset.id == "full-access"）、
 * :425-503 open_full_access_confirmation（标题「Enable full access?」+ 红字风险句
 * + 选项 Yes, continue anyway / Cancel）。**有意强于对标两处**：① 否定项排在
 * 前且缺省光标落否定项（对标是肯定项在前且为缺省落点——enter 不移动即取消，
 * 误触向安全侧倒）；② 循环键亦设闸（对标 shift+tab 循环只含 read-only 与 auto
 * 两档、不含 Full Access——tui/src/chatwidget/permission_shortcuts.rs:56-59；
 * berry 循环宇宙含 danger 故两路皆设闸）。两处皆与「判据面属宿主裁决权」同向。
 *
 * - **红字后果句**：警示段着主题 error 语义键（红）——后果陈述段不着色（终端
 *   缺省前景）；两段按宽折行（engine wrapText 整字换行单源）；
 * - **否定项排前**：条目序 = [取消, 是，仍要继续]；光标缺省 0（取消）——
 *   enter / esc / q / ctrl+c 四键在缺省位皆落取消路（保守值）；
 * - **先收副屏再回调**（picker 族同序律）：onConfirm / onCancel 二择一恰一次，
 *   闭锁后残键零二次回调；ctrl+d = 先收屏再转退出柄（件族同律——不切档）；
 * - **矮窗保底**：固行 = 头行 + 两选项 + 页脚恒在；后果句块（陈述 → 空 →
 *   警示 → 空）矮窗按优先级让位（Wave 1b 冷读闸乙-5——先让尾空行与中空行、再
 *   让陈述段尾行至首行、最后让警示段尾行，红字警示段首行保留到最后；measure /
 *   render 同源折行）；
 * - **零边外面**：本件不持切档写面——确认回调归装配闭包（setSessionMode 单写者
 *   + 回执 + footer 刷新）；副屏占用时装配位 open 返 false → 调用位保守不切档
 *   （fail-closed：闸开不出来就不进档）。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { stringWidth, wrapText } from '../../engine/index.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { fitLine, fitRowSegments } from '../row-segments.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import {
  activeRowStyleOf,
  activeSecondaryStyleOf,
  CURSOR_MARK,
  headStyleOf,
  paintSelectionRow,
  PICKER_HEAD_MARK,
  stepCursorWrap,
} from './panel-chrome.js';
import { DEFAULT_THEME, statusStyle, type ResolvedTheme } from '../theme/index.js';
import { DIM_STYLE } from '../../engine/index.js';

/** 标题（07 §4.1 L322 翻档注钉死句） */
export const DANGER_CONFIRM_TITLE = '启用无沙箱模式？';
/**
 * 后果陈述段（不着色——事实陈述；danger 行警示语「任何命令直跑宿主」同义展开）。
 *
 * 2026-12-05 YOLO 线 Stage 0 定句（07 §4.1 L322 本日批注 ①）：删修前末句
 * 「，不经审批」——缺省 `ask` 下确认后首个 bash 即弹审批，该句失实（系照译
 * 对标 full-access 警示句「without your approval」，对标成立因其同时置「从不
 * 询问」档；berry 的 `never` = 直接拒，无该档）。措辞律：陈述段禁写「不经
 * 审批」及任何「不再询问一切」义（违 07 §4.4 律四与红线①）。模式对（Stage 2）
 * 未落前只做一句止血——四行定句（无沙箱的事实 / 策略变化 / 仍会询问 / 仍直接
 * 拒绝）随模式对落码批；子串「直跑宿主」是既有两处测试锚，保留。
 */
export const DANGER_CONFIRM_CONSEQUENCE = '无沙箱模式下任何命令直跑宿主——可读写本机任意文件、访问网络。';
/**
 * 警示段（红字恒 bold——status 单源工厂 Failure 档）。字面不动（07 §4.4 红线④
 * ——Stage 0 / Stage 2 两阶段均不随改）。
 */
export const DANGER_CONFIRM_WARNING = '启用无沙箱会显著增加数据丢失、泄露与意外行为的风险，请谨慎操作。';
/** 否定项（排前 + 缺省光标落点） */
export const DANGER_CONFIRM_CANCEL = '取消';
/** 否定项说明 */
export const DANGER_CONFIRM_CANCEL_HINT = '不启用——保持当前沙箱模式';
/** 肯定项（排后——须 ↓ 后 enter） */
export const DANGER_CONFIRM_ACCEPT = '是，仍要继续';
/** 肯定项说明 */
export const DANGER_CONFIRM_ACCEPT_HINT = '切换到无沙箱（danger）';

/**
 * 警示段样式（主题 error 语义键——值位单源在主题色板，本件不写死色值）：
 * status 单源工厂 Failure 档（R82——07 篇 L196 R72 批注 ②「status 消费位恒
 * bold」+ L207；主题 × 状态合流批迁入——修前 error 前景无 bold）。
 */
function warningStyleOf(theme: ResolvedTheme): Readonly<CellStyle> {
  return statusStyle('failure', theme);
}

/** 装配选项 */
export interface DangerTierConfirmOptions {
  /** 确认回调（先收副屏再回调——切档写面归装配闭包） */
  readonly onConfirm: () => void;
  /** 取消回调（留原档零副作用——回执归装配闭包） */
  readonly onCancel: () => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /** 退出进程柄（ctrl+d——先收屏再转） */
  readonly onQuit?: () => void;
  /** 主题（头行 accent / 警示段 error 色 / 在选行样式派生——缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
}

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 两选项（否定项排前——序即语义，勿调） */
const CHOICES: readonly { readonly label: string; readonly hint: string }[] = [
  { label: DANGER_CONFIRM_CANCEL, hint: DANGER_CONFIRM_CANCEL_HINT },
  { label: DANGER_CONFIRM_ACCEPT, hint: DANGER_CONFIRM_ACCEPT_HINT },
];

/**
 * danger 档确认闸内容件（OverlayContent——副屏 root 直收全屏 region）。快照档。
 */
export class DangerTierConfirm implements OverlayContent {
  private readonly onConfirm: () => void;
  private readonly onCancel: () => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  /** 光标行（0 = 取消——缺省落否定项） */
  private cursor = 0;
  /** 结算闭锁（确认与取消两路共闭——残键零二次回调） */
  private settled = false;
  /** 头行 accent 派生样式 */
  private readonly headStyle: Readonly<CellStyle>;
  /**
   * 在选行整行主段样式（panel-chrome activeRowStyleOf 单源——选中形 R29/spec-12：
   * selectionBg 在场 = 整行底色 + 可读前景 + 加粗；16 档或缺席回退反显加粗）
   */
  private readonly activeRowStyle: Readonly<CellStyle>;
  /** 在选行右段说明的次级段样式（activeSecondaryStyleOf 单源——同底、去 dim、不加粗） */
  private readonly activeSecondaryStyle: Readonly<CellStyle>;
  /** 警示段样式（主题 error 语义键——红） */
  private readonly warningStyle: Readonly<CellStyle>;

  constructor(options: DangerTierConfirmOptions) {
    this.onConfirm = options.onConfirm;
    this.onCancel = options.onCancel;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    const theme = options.theme ?? DEFAULT_THEME;
    this.headStyle = headStyleOf(theme);
    this.activeRowStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
    this.warningStyle = warningStyleOf(theme);
  }

  /**
   * 后果句折行（measure / render 单源——同一宽度同一折）：陈述段行 + 警示段行，
   * 两段间空一行。
   */
  private wrapCopy(width: number): { readonly statement: readonly string[]; readonly warning: readonly string[] } {
    // 内容宽 = 区域宽 − 左右各 2 列缩进（与渲染缩进同参）
    const cols = Math.max(1, width - 4);
    return {
      statement: wrapText(DANGER_CONFIRM_CONSEQUENCE, cols),
      warning: wrapText(DANGER_CONFIRM_WARNING, cols),
    };
  }

  /** 量高：头 1 + 陈述段 + 空行 1 + 警示段 + 空行 1 + 选项 2 + 页脚 1 */
  measure(width: number): number {
    const copy = this.wrapCopy(width);
    return 1 + copy.statement.length + 1 + copy.warning.length + 1 + CHOICES.length + 1;
  }

  /** 落位：头行 → 后果句块（陈述 → 空 → 警示〔红〕→ 空）→ 两选项 → 页脚；矮窗陈述段尾行先让、警示段红字首行保留到最后，固行（头 + 选项 + 页脚）恒在 */
  render(buffer: CellBuffer, region: Region): void {
    const bottom = region.row + region.height;
    buffer.writeText(
      region.row,
      region.col,
      fitLine(`${PICKER_HEAD_MARK} ${DANGER_CONFIRM_TITLE}`, region.width),
      this.headStyle,
    );
    if (region.height < 4) return; // 极小终端：固行（头 + 两选项 + 页脚）放不下——只画头行不画半截
    // 后果句块（measure 同源折行）：矮窗保留序（Wave 1b 冷读闸乙-5）= 警示段（红
    // 字）首行至尾行最先保 → 余预算按自上而下给陈述段（尾行先让、首行也在警示段
    // 之后让）→ 再余预算补中空行 → 最后补尾空行。落位维持「陈述 → 空 → 警示 → 空」
    // 视觉序；标题「启用无沙箱模式？」与两选项属固行恒在
    const copy = this.wrapCopy(region.width);
    const budget = Math.max(0, region.height - 1 - CHOICES.length - 1);
    const warnKeep = Math.min(copy.warning.length, budget);
    const stmtKeep = Math.min(copy.statement.length, Math.max(0, budget - warnKeep));
    const afterText = budget - warnKeep - stmtKeep;
    const midBlank = stmtKeep > 0 && warnKeep > 0 && afterText >= 1;
    const tailBlank = afterText >= (midBlank ? 2 : 1);
    const shown: { readonly text: string; readonly style?: Readonly<CellStyle> }[] = [
      ...copy.statement.slice(0, stmtKeep).map((text) => ({ text })),
      ...(midBlank ? [{ text: '' }] : []),
      ...copy.warning.slice(0, warnKeep).map((text) => ({ text, style: this.warningStyle })),
      ...(tailBlank ? [{ text: '' }] : []),
    ];
    let row = region.row + 1;
    for (const line of shown) {
      buffer.writeText(row, region.col + 2, line.text, line.style);
      row += 1;
    }
    // 选项行锚底：页脚之上恰两行（固行——后果句让位后仍恒在）
    row = bottom - 1 - CHOICES.length;
    for (let i = 0; i < CHOICES.length; i++, row++) {
      this.renderChoice(buffer, row, region.col, region.width, i);
    }
    buffer.writeText(
      bottom - 1,
      region.col,
      fitLine(hintLine('↑↓ 移动', 'enter 选定', 'q/esc 返回', 'ctrl+c 返回'), region.width),
      DIM_STYLE,
    );
  }

  /**
   * 选项单行落位：光标 › + 标签 + 右段说明右对齐（picker 族 renderRow 同律）。
   * 标签优先律（确认闸特有——与 picker 族「右段保半窗」分立）：两项标签是
   * 裁决词面，说明只是辅助——放不下整行「标签 + 说明」时直接省说明，不让
   * 说明抢预算把标签截成「是，仍要…」（窄窗 24 列实证）。
   */
  private renderChoice(buffer: CellBuffer, row: number, col: number, width: number, index: number): void {
    const choice = CHOICES[index]!;
    const prefix = index === this.cursor ? `${CURSOR_MARK} ` : '  ';
    const left = `${prefix}${choice.label}`;
    const fitsWithHint = stringWidth(left) + 1 + stringWidth(choice.hint) <= width;
    const fit = fitRowSegments(left, fitsWithHint ? choice.hint : undefined, width);
    const selected = index === this.cursor;
    const active = selected ? this.activeRowStyle : undefined;
    // 在选行填充形（选中形单源——picker 族 renderRow 同律）：先整行铺选中底到右缘，
    // 再写段——左段主样式、右段说明取次级段样式（同底、去 dim）
    if (selected) paintSelectionRow(buffer, row, col, width, this.activeRowStyle);
    buffer.writeText(row, col, fit.left, active);
    if (fit.rightWidth > 0) {
      buffer.writeText(row, col + width - fit.rightWidth, fit.right, selected ? this.activeSecondaryStyle : DIM_STYLE);
    }
  }

  /** 事件分发：结算后终局吞；ctrl+c/ctrl+d 补丁；↑↓ 环绕；enter 选定；esc/q 取消路 */
  handleEvent(event: InputEvent): boolean {
    if (this.settled) return true;
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // ctrl+d = 先收屏再转退出柄（件族同律——退进程路不切档、不发取消回执）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.close();
        this.onQuit?.();
        return true;
      }
      // ctrl+c = 与 esc 同路保守收层（取消——R26 选择器族；不打断在飞 run）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.cancel();
        return true;
      }
      const nav = listActionOf(k);
      if (nav === 'move-up' || nav === 'move-down') {
        this.cursor = stepCursorWrap(this.cursor, nav === 'move-down' ? 1 : -1, CHOICES.length);
        return true;
      }
      if (k.ctrl || k.alt || k.shift || k.meta) return true; // 其余修饰键纯吞（模态独占）
      if (isPlainKey(k, 'home')) {
        this.cursor = 0;
        return true;
      }
      if (isPlainKey(k, 'end')) {
        this.cursor = CHOICES.length - 1;
        return true;
      }
      if (isPlainKey(k, 'enter')) {
        this.close(); // 先收副屏再回调
        if (this.cursor === 0) this.onCancel();
        else this.onConfirm();
        return true;
      }
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.cancel();
        return true;
      }
    }
    if (event.kind === 'text') {
      if (event.text === 'q') {
        this.cancel(); // kitty disambiguate 轨纯键打字走 text 事件
        return true;
      }
      if (event.text === 'k' || event.text === 'j') {
        this.cursor = stepCursorWrap(this.cursor, event.text === 'j' ? 1 : -1, CHOICES.length);
        return true;
      }
    }
    return true; // 未消费键终局吞（模态独占）
  }

  /** 取消路（保守值——留原档）：收屏后回调 onCancel 恰一次 */
  private cancel(): void {
    this.close();
    this.onCancel();
  }

  /** 收屏闭锁（确认与取消两路共闭——单次收口） */
  private close(): void {
    if (this.settled) return;
    this.settled = true;
    this.onExit();
  }
}
