/**
 * danger 档确认闸面板件（2026-12-02 TUI 对标 Codex 批 R03——07 §4.1 L322 翻档注
 * 「danger 档确认」）：进入 danger 档的两条 TUI 路（/permissions 弹层选定 danger
 * 行、shift+tab 循环键循环至 danger——含 /permissions <档> 内联形）都先弹本件，
 * 确认后才切档；取消 = 留原档零副作用。
 *
 * 形（规范钉死）：标题「启用无沙箱模式？」+ 陈述段四行 + 红字警示句 + 否定项排前
 * （「取消」在前、「是，仍要继续」在后）。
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
 * **陈述段四行三形**（2026-12-07 YOLO 模式对 Stage 2b-②——07 §4.1 L322 本日批注 ①
 * 措辞律与定句 + 主控补充注〔承 S2 须修 F1–F3〕①② + 〔承 S01 收尾 R3 / R4〕②；
 * 同日全自动审批策略值批翻档——07 §9 L322 五注：配对目标 auto-approve、次行两形
 * 「……所有动作都不再询问，包括已知危险命令」、三行「此后不再弹出任何审批询问。」、
 * 四行不动、肯定项说明三形不变、矮窗让位序 = 三行先让 → 四行 → 次行）：陈述段
 * 恒直陈四件事——无沙箱的事实、审批策略的变化、（auto-approve 形）此后不再有审批
 * 询问 / （第三形）仍会询问的动作、仍直接拒绝的动作；次行按三形互斥完备取
 * （`dangerConfirmCopyOf`——判据先按「本命令是否携显式策略」二分、再按现值二分）。
 * **措辞律**（07 §9 L322 主控补充注〔承主人二次澄清〕② 翻档）：「禁写『不经审批』及
 * 任何『不再询问一切』义」只辖 Stage 0 与 `on-request` 形；`auto-approve` 形如实写
 * 「不再弹出任何审批询问」——所确认态下这是事实。红字警示段字面不动（红线④）。
 * 文案与让位序全收在具名常量 / 取值函数（单源——配对目标若改策略值，面板只动本件
 * 的常量与取形入参）。
 *
 * - **红字后果句**：警示段着主题 error 语义键（红）——陈述段不着色（终端
 *   缺省前景）；两段按宽折行（engine wrapText 整字换行单源）；
 * - **否定项排前**：条目序 = [取消, 是，仍要继续]；光标缺省 0（取消）——
 *   enter / esc / q / ctrl+c 四键在缺省位皆落取消路（保守值）；
 * - **先收副屏再回调**（picker 族同序律）：onConfirm / onCancel 二择一恰一次，
 *   闭锁后残键零二次回调；ctrl+d = 先收屏再转退出柄（件族同律——不切档）；
 * - **外部收屏结算**（07 §4.1 L322 2026-12-07 主控收尾注〔F-B2〕）：ask 扇出 /
 *   collapseAltScreen / stop 不经键面收屏——经 OverlayContent.onClosed 单源钩闭锁并
 *   通知装配位（`onClosed` 选项：结算挂起的策略回执、清空待发位）；内部键面已收口时
 *   幂等零动作。确认 / 取消 / ctrl+d / 外部收屏——任一收场路上 onClosed 选项至多一次；
 * - **矮窗保底**：固行 = 头行 + 两选项 + 页脚恒在；后果句块（陈述 → 空 →
 *   警示 → 空）矮窗按优先级让位（Wave 1b 冷读闸乙-5——先让尾空行与中空行、再
 *   让陈述段、最后让警示段尾行，红字警示段首行保留到最后；陈述段内部让位序
 *   由 `DANGER_CONFIRM_STATEMENT_YIELD_RANKS` 数据驱动——现行 = 陈述段尾行先让、
 *   首行最后；measure / render 同源折行）；
 * - **零边外面**：本件不持切档写面——确认回调归装配闭包（setSessionMode 单写者
 *   + 回执 + footer 刷新）；副屏占用时装配位 open 返 false → 调用位保守不切档
 *   （fail-closed：闸开不出来就不进档）。本件不 import conversation / host
 *   （channels 边表律）——策略词作取形入参由装配位注入。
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
 * 陈述段首行（不着色——事实陈述；danger 行警示语「任何命令直跑宿主」同义展开）。
 *
 * 2026-12-05 YOLO 线 Stage 0 定句（07 §4.1 L322 本日批注 ①）：删修前末句
 * 「，不经审批」——缺省 `ask` 下确认后首个 bash 即弹审批，该句失实（系照译
 * 对标 full-access 警示句「without your approval」，对标成立因其同时置「从不
 * 询问」档；berry 的 `never` = 直接拒，无该档）。措辞律：陈述段禁写「不经
 * 审批」及任何「不再询问一切」义（违 07 §4.4 律四与红线①）。2026-12-07 模式对
 * Stage 2b-② 起为四行的首行（四行见 dangerConfirmCopyOf）；子串「直跑宿主」是
 * 既有两处测试锚，保留。
 */
export const DANGER_CONFIRM_CONSEQUENCE = '无沙箱模式下任何命令直跑宿主——可读写本机任意文件、访问网络。';
/**
 * 陈述段三行——`auto-approve` 形（07 §9 L322 主控补充注〔承主人二次澄清〕① 定句：
 * `auto-approve` 下宿主侧工具同样放行，「仍会询问：插件管理……」退役；次行已载
 * 「都不再询问」，矮窗三行先让）。
 */
export const DANGER_CONFIRM_NO_MORE_ASKS = '此后不再弹出任何审批询问。';
/**
 * 陈述段三行——`on-request` 形（07 §4.1 L322 主控补充注〔承 S2 须修 F1–F3〕① 定句：
 * 删「升权申请」——无沙箱已是最高档，升权申请恒判非严格变宽、直接拒而不问）。
 * 本批配对目标已翻 auto-approve——本句只剩第三形（显式指定 on-request）消费。
 */
export const DANGER_CONFIRM_STILL_ASKED = '仍会询问：已知危险命令、插件管理与会话控制等不在沙箱内的工具。';
/**
 * 陈述段三行——第三形随指定策略词取（07 §9 L322 主控补充注〔承乙路 CAP_FIX B3〕①）：
 * ask / on-request / never 三句定句（auto-approve 取 NO_MORE_ASKS）。
 */
export const DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT: Readonly<Record<string, string>> = Object.freeze({
  ask: '仍会询问：文件写入与命令执行每次询问，插件管理等不在沙箱内的工具同样询问。',
  'on-request': DANGER_CONFIRM_STILL_ASKED,
  never: '需要审批的动作一律直接拒绝。',
});
/**
 * 陈述段四行（同上定句——升权申请归「仍直接拒绝」；删「.env」：`.env` 在 bash 工具腿
 * 无拒写面，文件工具直写 `.env` 的拒写归 fs 工具腿既有执法，不在本句枚举）。
 */
export const DANGER_CONFIRM_STILL_DENIED =
  '仍直接拒绝：升权申请（无沙箱已是最高档）、git push、直接改写 .git 与数据目录、策略表中的拒绝条目。';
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
/** 肯定项说明的基础段（三形的公共前半——策略半边随形追加） */
export const DANGER_CONFIRM_ACCEPT_HINT = '切换到无沙箱（danger）';

/**
 * R03 面板取形入参（装配位注入——本件不 import conversation / host，策略词作输入；
 * 配对目标单源常量由宿主传入，面板零字面量）。
 */
export interface DangerConfirmPolicyInput {
  /** 现策略词（开闸前读的会话 fold 现值——有变化形的「由 X 切到」起点） */
  readonly currentPolicy: string;
  /** 本次命令携的显式策略词（`/permissions <档> --approval-policy=<策略>`——在场即取第三形） */
  readonly explicitPolicy?: string;
  /** 配对目标策略词（进 danger 经确认闸成对写入的策略值——宿主单源常量） */
  readonly pairPolicy: string;
}

/** 陈述段次行的三形（互斥且完备——判据见 dangerConfirmCopyOf） */
export type DangerConfirmPolicyForm = 'change' | 'keep' | 'explicit';

/** 取形产出：形 + 陈述段四行 + 肯定项说明（三形随规则） */
export interface DangerConfirmCopy {
  readonly form: DangerConfirmPolicyForm;
  /** 陈述段四行（首行 / 次行 / 三行 / 四行——落位与让位序的行序） */
  readonly statementLines: readonly string[];
  readonly acceptHint: string;
}

/**
 * 次行三形模板（07 §9 L322 本日批注 ① + 主控补充注〔承主人二次澄清〕① 定句翻档）。
 * 有变化形「审批策略同时由 {现策略词} 切到 auto-approve：命令执行、文件读写与插件管理等
 * 所有动作都不再询问，包括已知危险命令。」
 */
export function dangerConfirmPolicyChangeLine(currentPolicy: string, pairPolicy: string): string {
  return `审批策略同时由 ${currentPolicy} 切到 ${pairPolicy}：命令执行、文件读写与插件管理等所有动作都不再询问，包括已知危险命令。`;
}
/** 无变化形（无显式策略且现值已是配对目标）「审批策略保持 auto-approve：命令执行、文件读写与插件管理等所有动作都不再询问，包括已知危险命令。」 */
export function dangerConfirmPolicyKeepLine(pairPolicy: string): string {
  return `审批策略保持 ${pairPolicy}：命令执行、文件读写与插件管理等所有动作都不再询问，包括已知危险命令。`;
}
/** 三行取值（按形——auto-approve 形 / 第三形随指定策略词） */
export function dangerConfirmThirdLineOf(form: DangerConfirmPolicyForm, explicitPolicy: string | undefined): string {
  if (form === 'explicit') {
    return explicitPolicy === 'auto-approve'
      ? DANGER_CONFIRM_NO_MORE_ASKS
      : (DANGER_CONFIRM_STILL_ASKED_BY_EXPLICIT[explicitPolicy ?? ''] ?? DANGER_CONFIRM_STILL_ASKED);
  }
  return DANGER_CONFIRM_NO_MORE_ASKS;
}
/** 第三形（显式策略在场——不论显式值与现值是否相等）「审批策略按本命令指定为 {策略词}，不随无沙箱模式切换。」 */
export function dangerConfirmPolicyExplicitLine(explicitPolicy: string): string {
  return `审批策略按本命令指定为 ${explicitPolicy}，不随无沙箱模式切换。`;
}
/** 肯定项说明三形（基础段 + 策略半边：「审批策略切到 X」/「审批策略保持 X」/「审批策略为 X」） */
export function dangerConfirmAcceptHintOf(
  form: DangerConfirmPolicyForm,
  pairPolicy: string,
  explicitPolicy: string | undefined,
): string {
  const half =
    form === 'change'
      ? `审批策略切到 ${pairPolicy}`
      : form === 'keep'
        ? `审批策略保持 ${pairPolicy}`
        : `审批策略为 ${explicitPolicy ?? pairPolicy}`;
  return `${DANGER_CONFIRM_ACCEPT_HINT}；${half}`;
}

/**
 * R03 面板取形（纯函数——陈述段四行与肯定项说明的唯一产地）。判据先按「本命令是否
 * 携显式策略」二分、再按现值二分（规范冷读 S01 §9.3——三形两两互斥、并集覆盖全部
 * 开闸场合）：
 *  - 携显式策略 → 第三形（显式位优先：确认回调只写 sandbox/mode，不配对——两处文案
 *    均不得出现「切到 {配对目标}」）；
 *  - 不携且现值 ≠ 配对目标 → 有变化形（确认回调配对写配对目标）；
 *  - 不携且现值 = 配对目标 → 无变化形（确认回调仍配对写——等价选定照写）。
 */
export function dangerConfirmCopyOf(input: DangerConfirmPolicyInput): DangerConfirmCopy {
  if (input.explicitPolicy !== undefined) {
    return {
      form: 'explicit',
      statementLines: [
        DANGER_CONFIRM_CONSEQUENCE,
        dangerConfirmPolicyExplicitLine(input.explicitPolicy),
        dangerConfirmThirdLineOf('explicit', input.explicitPolicy),
        DANGER_CONFIRM_STILL_DENIED,
      ],
      acceptHint: dangerConfirmAcceptHintOf('explicit', input.pairPolicy, input.explicitPolicy),
    };
  }
  const form: DangerConfirmPolicyForm = input.currentPolicy === input.pairPolicy ? 'keep' : 'change';
  return {
    form,
    statementLines: [
      DANGER_CONFIRM_CONSEQUENCE,
      form === 'keep'
        ? dangerConfirmPolicyKeepLine(input.pairPolicy)
        : dangerConfirmPolicyChangeLine(input.currentPolicy, input.pairPolicy),
      dangerConfirmThirdLineOf(form, undefined),
      DANGER_CONFIRM_STILL_DENIED,
    ],
    acceptHint: dangerConfirmAcceptHintOf(form, input.pairPolicy, undefined),
  };
}

/**
 * 陈述段让位秩（矮窗——07 §9 L322 主控补充注〔承主人二次澄清〕②：`auto-approve` 形 =
 * 三行先让〔次行已载「都不再询问」〕、再四行、再次行；首行与红字警示段沿既有律
 * 〔陈述段先让、红字首行最后〕；第三形同序〔承乙路 B3〕①）：四行各配一秩，
 * **秩大者先让**；同行内尾行先让。改让位序只动本表（数据驱动——measure / render
 * 同源消费）。「三行在场 ⇒ 四行在场」恒成立（三行先于四行让出）。
 */
export const DANGER_CONFIRM_STATEMENT_YIELD_RANKS: readonly number[] = [1, 2, 4, 3];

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
  /** 取形入参（现策略词 / 显式策略词 / 配对目标——陈述段次行与肯定项说明的数据源） */
  readonly policy: DangerConfirmPolicyInput;
  readonly sessionId: string;
  readonly onExit: () => void;
  /** 退出进程柄（ctrl+d——先收屏再转） */
  readonly onQuit?: () => void;
  /**
   * 非确认/非取消收场回调（AltScreenHost.close / ViewStack.closeEntry 经 OverlayContent.onClosed
   * 单源触发，或 ctrl+d 退场——07 §4.1 L322 收尾注〔F-B2〕）：供装配位结算并给形挂起策略回执并清空
   * 待发位；内部确认/取消收口由 `onConfirm` / `onCancel` 各自结算，不重复调本回调。
   */
  readonly onClosed?: () => void;
  /** 主题（头行 accent / 警示段 error 色 / 在选行样式派生——缺省 DEFAULT_THEME） */
  readonly theme?: ResolvedTheme;
}

/** 陈述段折行后的单行（行序 = 陈述段第几行、行内序 = 该行折后的第几行——让位算法的键） */
interface StatementRow {
  readonly text: string;
  readonly line: number;
  readonly row: number;
}

/**
 * 让位算法：按（行的让位秩，行序，行内序）升序取前 keep 行——秩小者后让（首行保留
 * 到陈述段最后），同行内首行先保、尾行先让；落位维持原视觉序（四行自上而下）。
 * 秩表缺位（行数超出表长——防御位）回落行序本身。
 */
function keepStatementRows(rows: readonly StatementRow[], keep: number): readonly StatementRow[] {
  if (keep >= rows.length) return rows;
  const kept = rows
    .map((statementRow, index) => ({ index, statementRow }))
    .sort(
      (a, b) =>
        (DANGER_CONFIRM_STATEMENT_YIELD_RANKS[a.statementRow.line] ?? a.statementRow.line) -
          (DANGER_CONFIRM_STATEMENT_YIELD_RANKS[b.statementRow.line] ?? b.statementRow.line) ||
        a.statementRow.line - b.statementRow.line ||
        a.statementRow.row - b.statementRow.row,
    )
    .slice(0, keep)
    .sort((a, b) => a.index - b.index);
  return kept.map((entry) => entry.statementRow);
}

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * danger 档确认闸内容件（OverlayContent——副屏 root 直收全屏 region）。快照档。
 */
export class DangerTierConfirm implements OverlayContent {
  private readonly onConfirm: () => void;
  private readonly onCancel: () => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  private readonly onClosedCallback: (() => void) | undefined;
  /** 光标行（0 = 取消——缺省落否定项） */
  private cursor = 0;
  /** 结算闭锁（确认与取消两路共闭——残键零二次回调） */
  private settled = false;
  /** 取形产出（陈述段四行 + 肯定项说明——构造期一次取形，快照档） */
  private readonly copy: DangerConfirmCopy;
  /** 两选项（否定项排前——序即语义，勿调；肯定项说明随取形） */
  private readonly choices: readonly { readonly label: string; readonly hint: string }[];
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
    this.onClosedCallback = options.onClosed;
    this.copy = dangerConfirmCopyOf(options.policy);
    this.choices = [
      { label: DANGER_CONFIRM_CANCEL, hint: DANGER_CONFIRM_CANCEL_HINT },
      { label: DANGER_CONFIRM_ACCEPT, hint: this.copy.acceptHint },
    ];
    const theme = options.theme ?? DEFAULT_THEME;
    this.headStyle = headStyleOf(theme);
    this.activeRowStyle = activeRowStyleOf(theme);
    this.activeSecondaryStyle = activeSecondaryStyleOf(theme);
    this.warningStyle = warningStyleOf(theme);
  }

  /**
   * 后果句折行（measure / render 单源——同一宽度同一折）：陈述段四行逐行折（行内
   * 续行带行序与行内序——让位算法的键）+ 警示段行，两段间空一行。
   */
  private wrapCopy(width: number): {
    readonly statement: readonly StatementRow[];
    readonly warning: readonly string[];
  } {
    // 内容宽 = 区域宽 − 左右各 2 列缩进（与渲染缩进同参）
    const cols = Math.max(1, width - 4);
    return {
      statement: this.copy.statementLines.flatMap((line, lineIndex) =>
        wrapText(line, cols).map((text, row) => ({ text, line: lineIndex, row })),
      ),
      warning: wrapText(DANGER_CONFIRM_WARNING, cols),
    };
  }

  /** 量高：头 1 + 陈述段 + 空行 1 + 警示段 + 空行 1 + 选项 2 + 页脚 1 */
  measure(width: number): number {
    const copy = this.wrapCopy(width);
    return 1 + copy.statement.length + 1 + copy.warning.length + 1 + this.choices.length + 1;
  }

  /** 落位：头行 → 后果句块（陈述四行 → 空 → 警示〔红〕→ 空）→ 两选项 → 页脚；矮窗陈述段按让位秩让、警示段红字首行保留到最后，固行（头 + 选项 + 页脚）恒在 */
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
    // 字）首行至尾行最先保 → 余预算按让位秩给陈述段（秩大者先让——现行尾行先让、
    // 首行也在警示段之后让）→ 再余预算补中空行 → 最后补尾空行。落位维持「陈述 → 空
    // → 警示 → 空」视觉序；标题「启用无沙箱模式？」与两选项属固行恒在
    const copy = this.wrapCopy(region.width);
    const budget = Math.max(0, region.height - 1 - this.choices.length - 1);
    const warnKeep = Math.min(copy.warning.length, budget);
    const stmtKeep = Math.min(copy.statement.length, Math.max(0, budget - warnKeep));
    const afterText = budget - warnKeep - stmtKeep;
    const midBlank = stmtKeep > 0 && warnKeep > 0 && afterText >= 1;
    const tailBlank = afterText >= (midBlank ? 2 : 1);
    const shown: { readonly text: string; readonly style?: Readonly<CellStyle> }[] = [
      ...keepStatementRows(copy.statement, stmtKeep).map(({ text }) => ({ text })),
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
    row = bottom - 1 - this.choices.length;
    for (let i = 0; i < this.choices.length; i++, row++) {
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
    const choice = this.choices[index]!;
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
      // ctrl+d = 先收屏再结算悬垂回执并转退出柄（件族同律——退进程路不切档、不发取消回执；
      // 但若装配位有挂起策略回执须随退场清算——07 §4.1 L322 收尾注〔F-B2〕全收场路不变量）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.close();
        this.onClosedCallback?.();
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
        this.cursor = stepCursorWrap(this.cursor, nav === 'move-down' ? 1 : -1, this.choices.length);
        return true;
      }
      if (k.ctrl || k.alt || k.shift || k.meta) return true; // 其余修饰键纯吞（模态独占）
      if (isPlainKey(k, 'home')) {
        this.cursor = 0;
        return true;
      }
      if (isPlainKey(k, 'end')) {
        this.cursor = this.choices.length - 1;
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
        this.cursor = stepCursorWrap(this.cursor, event.text === 'j' ? 1 : -1, this.choices.length);
        return true;
      }
    }
    return true; // 未消费键终局吞（模态独占）
  }

  /**
   * 外部收屏通知（OverlayContent.onClosed——AltScreenHost.close / ViewStack.closeEntry 单源位调，
   * 07 §4.1 L322 2026-12-07 主控收尾注〔F-B2〕）：外部收屏路（ask 扇出 / collapseAltScreen /
   * stop）不经面板键面，若面板尚未通过内部键面结算（确认 / 取消 / ctrl+d），在此闭锁并通知装配位
   * 结算（发射挂起策略回执、清空待发位）；内部键面收口（`this.close()` 已先行置 `this.settled = true`）
   * 时幂等零动作，确保确认 / 取消各自完成后由其回调结算、不提前误判档位。
   */
  onClosed(): void {
    if (this.settled) return;
    this.settled = true;
    this.onClosedCallback?.();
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
