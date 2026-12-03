/**
 * /permissions 统一权限弹层件（2026-12-02 TUI 对标 Codex 批 R39——07 §4.1 L288
 * R39 批注；承 2026-09-17 会话档位切换面批 F2 sandbox-picker 形）：theme-picker
 * 形选择器——› 光标 + enter 选定 + 当前项「（当前）」文本标记（● 锚并存）。
 *
 * - **标题式头行**「更新模型权限」（规范钉死句——07 L288 R39 批注「统一权限
 *   弹层（标题式「更新模型权限」…）」；旧 /sandbox「沙箱 · N 级」计数头退役，
 *   /sandbox 自本件落码起降为 /permissions 隐藏别名）；
 * - **行集三档**：词表单源 safety SANDBOX_MODES（read-only / workspace-write
 *   / danger——装配位注入条目，本件只收纯数据行原样呈现，不 import
 *   conversation/safety〔channels 不入两域——边表律〕）；
 * - **当前项锚**：「（当前）」文本标记 + ● 并存（判据 = 装配位注入的 current
 *   ——会话 fold 现值，boot 解析值 fallback；本面恒有锚，undefined 形仅测试/
 *   防御位——两标记同判据同生同灭）；光标 › 与当前锚两记分立（光标独立游走）；
 * - **审批策略行与预设**：条目行之后、页脚之前独立一行（非条目——光标不停
 *   留、enter 不选定），文案由 host 侧单源合成后注入（session-tier-copy
 *   permissionsApprovalLine——本件零拼装，channels 不持预设词表）；行内列
 *   审批策略三值 ask／on-request／never（当前值「（当前）」标记）与来源
 *   （2026-12-03 TUI 对标 Codex 批 3b 规范先行 R190——07 §4.1 L322 R190 注
 *   「审批策略行列三值」+ 04 §9 审批档位值集条「列三值与来源」；超宽尾段经
 *   fitLine 收口）。**R149**（主控终裁 2 取甲——有意分歧）：弹层维持三行
 *   结构（权限档三档 + 审批策略行 + 预设），**不设**「替我批准 / Approve for
 *   me」行——守 04 篇 §9「无静默审批」红线（不存在任何自动批准路径）；本件
 *   条目集恒 = 装配位注入的档位行，无自动审核行接口位；
 * - **danger 行警示语**：说明位「无沙箱——任何命令直跑宿主」——规范 07
 *   §4.1 L322 钉死措辞（第三档语义不粉饰）；选定 danger 行的确认闸不在本件
 *   ——「选定先收副屏再回调」后由装配闭包 selectSandbox 内聚（R03：两入口
 *   一动作一闸）；
 * - **选定先收副屏再回调**（SessionPicker/ThemePicker 同序律）：onSelect 收
 *   档位词——append durable 事件 + setStatus 回执全归装配闭包，本件零边外面；
 * - **退出键面**：q/Esc 退出（kitty text 'q' 双轨）、Ctrl+C 退出选择器回原
 *   会话（R26 选择器族——不打断在飞 run）、Ctrl+D 退出进程（先收副屏再转
 *   退出柄）——副屏键面件族律。
 */
import type { CellBuffer, CellStyle, InputEvent, Region } from '../../engine/index.js';
import { fitLine, fitRowSegments } from '../row-segments.js';
import type { OverlayContent } from '../overlay/overlay.js';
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
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { DIM_STYLE } from '../../engine/index.js';

/** 标题式头行文案（07 §4.1 L288 R39 批注钉死句——host 测试断言同引） */
export const PERMISSIONS_PICKER_TITLE = '更新模型权限';
/** 当前项文本标记（07 §4.1 L288 R39 批注「当前项「（当前）」文本标记」） */
export const CURRENT_TIER_MARK = '（当前）';

/** 权限档条目（装配位从 SANDBOX_MODES 单源合成——本件不 import safety） */
export interface PermissionTierEntry {
  /** 档位词（三档之一——onSelect 原样回传；亦即 /permissions <档> 内联实参词） */
  readonly mode: string;
  /** 行说明（右段——档位语义短注；danger 行警示语规范钉死） */
  readonly detail: string;
}

/** 统一权限弹层装配选项 */
export interface PermissionsPickerOptions {
  /** 条目快照（三档序由装配保证——本件原样呈现） */
  readonly entries: readonly PermissionTierEntry[];
  /** 当前档（「（当前）」与 ● 标记判据——会话 fold 现值；undefined = 诚实无锚） */
  readonly current: string | undefined;
  /**
   * 审批策略行与预设文案（host 侧单源合成——本件只呈现；空串 = 省行）。R190
   * 起行内含审批策略三值与来源，仍恒一行（非条目）
   */
  readonly approvalLine: string;
  /** 选定回调（档位词——先收副屏再回调；append + 回执 + danger 确认闸归装配闭包） */
  readonly onSelect: (mode: string) => void;
  readonly sessionId: string;
  readonly onExit: () => void;
  /**
   * 打断柄——R26 选择器族 ctrl+c 改退出选择器（2026-12-02 TUI 对标 Codex 批）后本
   * 键面不再消费（保留供装配面零改接线；待后续批统一摘除死注入位）。
   */
  readonly onInterrupt?: (sessionId: string) => void;
  readonly onQuit?: () => void;
  /**
   * 主题（界面美化役 2026-10-01 美学批——头行 accent 着色注入位）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
}

/** 提示行样式（dim） */
const HINT_STYLE: Readonly<CellStyle> = DIM_STYLE;
/** 当前档标记（● 与「（当前）」文本标记并存——两记同判据） */
const CURRENT_MARK = '●';
/** 滚轮单步行数（ScrollView WHEEL_LINES 同值——vim mousescroll ver 缺省档三行；mu-2 件族面） */
const WHEEL_LINES = 3;

/** key 事件窄化 */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/**
 * 统一权限弹层内容件（OverlayContent——副屏 root 直收全屏 region；自持光标
 * 与视口窗口，ThemePicker/ThinkingPicker 同基建）。快照档——构造后静态，
 * 返回主屏全帧补显。
 */
export class PermissionsPicker implements OverlayContent {
  private readonly entries: readonly PermissionTierEntry[];
  private readonly current: string | undefined;
  private readonly approvalLine: string;
  private readonly onSelect: (mode: string) => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  /** 光标行（条目下标——审批策略行非条目，光标不停留） */
  private cursor = 0;
  /** 视口首行（光标驱动夹取——三档通常一屏，防御极小终端） */
  private offset = 0;
  /** 视口高实测（render 回写——翻选的页幅依据） */
  private viewportHeight = 1;
  /** 退出闭锁（选定与取消两路共闭——竞发防御位） */
  private exited = false;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private readonly headStyle: Readonly<CellStyle>;
  /**
   * 在选行整行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-14 翻档：
   * selectionBg 在场 = bg 填充 + fg 可读色 + bold；缺席回退 inverse + bold）。
   */
  private readonly activeRowStyle: Readonly<CellStyle>;
  /** 在选行右段辅助段样式（activeSecondaryStyleOf 单源——同底、去 dim、不 bold） */
  private readonly activeSecondaryStyle: Readonly<CellStyle>;

  constructor(options: PermissionsPickerOptions) {
    this.entries = options.entries;
    this.current = options.current;
    this.approvalLine = options.approvalLine;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    this.headStyle = headStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeRowStyle = activeRowStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeSecondaryStyle = activeSecondaryStyleOf(options.theme ?? DEFAULT_THEME);
  }

  /** 审批策略行是否占行（空串 = 省行——host 可按态省写） */
  private get approvalRows(): number {
    return this.approvalLine.length > 0 ? 1 : 0;
  }

  /** 量高：头行 + 条目全量 + 审批策略行 + 底行提示（副屏 root 不经布局路——render 按实际 region 窗口化） */
  measure(width: number): number {
    void width;
    return 1 + Math.max(1, this.entries.length) + this.approvalRows + 1;
  }

  /** 落位：头行（accent + fitLine 收口）→ 条目视口 → 审批策略行（dim）→ 底行提示（fitLine 收口） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    // 界面美化役美学注④/⑤：头符 ◆（选择器族词汇单源化）accent 着色 + 标题式头行 fitLine 收口
    buffer.writeText(
      region.row,
      region.col,
      fitLine(
        this.entries.length === 0
          ? `${PICKER_HEAD_MARK} ${PERMISSIONS_PICKER_TITLE} · 无条目`
          : `${PICKER_HEAD_MARK} ${PERMISSIONS_PICKER_TITLE}`,
        region.width,
      ),
      this.headStyle,
    );
    // 底部固行预算：审批策略行 + 底行提示（条目视口 = 余高；守卫族语义 height=2 → 零内容行
    // 只头行+底行：下限 0——旧 Math.max(1,·) 在 height=2 强立 1 行内容，首内容行先写后
    // 又被底行覆写留残段）
    const viewHeight = Math.max(0, region.height - 2 - this.approvalRows);
    this.viewportHeight = viewHeight;
    this.clampOffset();
    if (viewHeight > 0) {
      if (this.entries.length === 0) {
        buffer.writeText(region.row + 1, region.col, fitLine('（无条目）', region.width), HINT_STYLE);
      } else {
        for (let i = 0; i < viewHeight; i++) {
          const index = this.offset + i;
          if (index >= this.entries.length) break;
          this.renderRow(buffer, region.row + 1 + i, region.col, region.width, index);
        }
      }
    }
    // 审批策略行与预设（非条目——dim；窄窗 fitLine 收口不溢出）
    if (this.approvalRows > 0) {
      buffer.writeText(
        region.row + region.height - 2,
        region.col,
        fitLine(this.approvalLine, region.width),
        HINT_STYLE,
      );
    }
    // 界面美化役美学注⑤：底行提示 fitLine 收口补漏（窄屏不溢出）
    buffer.writeText(
      region.row + region.height - 1,
      region.col,
      fitLine(
        this.entries.length === 0
          ? hintLine('q/esc 返回', 'ctrl+c 返回')
          : hintLine('↑↓ 移动', 'enter 选定（即刻生效于后续工具调用）', 'q/esc 返回', 'ctrl+c 返回'),
        region.width,
      ),
      HINT_STYLE,
    );
  }

  /** 单行落位：左段（光标 + 当前锚 + 档名 +「（当前）」）+ 右段（说明）右对齐 */
  private renderRow(buffer: CellBuffer, row: number, col: number, width: number, index: number): void {
    const entry = this.entries[index]!;
    const right = entry.detail;
    const isCurrent = this.current !== undefined && entry.mode === this.current;
    // 左段 = 光标标记 + 当前档标记（● 与「（当前）」同生同灭）+ 档名
    const prefix = index === this.cursor ? `${CURSOR_MARK} ` : '  ';
    const mark = isCurrent ? `${CURRENT_MARK} ` : '  ';
    const name = isCurrent ? `${entry.mode}${CURRENT_TIER_MARK}` : entry.mode;
    const left = `${prefix}${mark}${name}`;
    // 右段预算律单源：警示语先按预算 … 截断再右对齐（窄窗不再负起列劈毁档名）
    const fit = fitRowSegments(left, right, width);
    // 在选行填充形（R29/spec-14 翻档——07 §4.1 L196 spec-14 翻档注）：先整行铺选中
    // 底（到右缘——截断行尾段亦补齐），再写段——左段主样式、右段辅助段次级段样式
    //（同底、去 dim、不 bold；「全 spans 覆写为 accent」自 R-9 形退役）；› 光标符保留
    const selected = index === this.cursor;
    const active = selected ? this.activeRowStyle : undefined;
    if (selected) paintSelectionRow(buffer, row, col, width, this.activeRowStyle);
    buffer.writeText(row, col, fit.left, active);
    if (fit.rightWidth > 0) {
      buffer.writeText(row, col + width - fit.rightWidth, fit.right, selected ? this.activeSecondaryStyle : HINT_STYLE);
    }
  }

  /** 事件分发（副屏内容终局消费）：滚轮 → Ctrl+C/Ctrl+D 补丁 → 选定/取消 → 移动键 */
  handleEvent(event: InputEvent): boolean {
    if (this.exited) return true; // 闭锁后终局吞——选定/取消后残键零二次回调（生产位副屏已收、本位纯防御）
    if (event.kind === 'mouse') {
      // 滚轮 = 光标 ±3 行（mu-2 件族面——经 moveCursor 既有夹取与视口跟随，
      // ↑↓ 同路）；wheel 无 release 相（终端不报——press 一相到达）；非滚轮
      // 鼠标相零动作吞（v1 无选区/点击面，模态独占）
      if (event.phase === 'press' && (event.button === 'wheel-up' || event.button === 'wheel-down')) {
        if (this.entries.length > 0) {
          this.moveCursor(event.button === 'wheel-up' ? -WHEEL_LINES : WHEEL_LINES);
        }
        return true;
      }
      return true;
    }
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 退出选择器回原会话、不打断在飞 run（R26 选择器族——2026-12-02 TUI 对标
      // Codex 批，07 §4.1 L283 翻档注；codex resume_picker.rs:1669-1676 Ctrl+C → Exit
      // / app/session_picker.rs:123-128 Exit 仅续接不退进程）：打断仍归主屏 ctrl+c——
      // onInterrupt 自此不在本键面消费（柄保留供装配面兼容）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      // Ctrl+D = 退出进程（先收副屏再转退出柄——件族同律）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.exit();
        this.onQuit?.();
        return true;
      }
      if (this.entries.length > 0) {
        const nav = listActionOf(k);
        if (nav === 'move-up') {
          this.moveCursor(-1);
          return true;
        }
        if (nav === 'move-down') {
          this.moveCursor(1);
          return true;
        }
        if (nav === 'page-up') {
          this.moveCursor(-this.viewportHeight);
          return true;
        }
        if (nav === 'page-down') {
          this.moveCursor(this.viewportHeight);
          return true;
        }
        if (isPlainKey(k, 'home')) {
          this.cursor = 0;
          this.clampOffset();
          return true;
        }
        if (isPlainKey(k, 'end')) {
          this.cursor = this.entries.length - 1;
          this.clampOffset();
          return true;
        }
        if (isPlainKey(k, 'enter')) {
          const chosen = this.entries[this.cursor]!.mode;
          this.exit(); // 先收副屏再选定（append + 回执 + danger 确认闸归装配闭包）
          this.onSelect(chosen);
          return true;
        }
      }
      if (isPlainKey(k, 'escape') || isPlainKey(k, 'q')) {
        this.exit();
        return true;
      }
    }
    if (event.kind === 'text') {
      if (event.text === 'q') {
        this.exit(); // kitty disambiguate 轨纯键打字走 text 事件
        return true;
      }
      if (this.entries.length > 0) {
        if (event.text === 'k') {
          this.moveCursor(-1);
          return true;
        }
        if (event.text === 'j') {
          this.moveCursor(1);
          return true;
        }
      }
    }
    return true; // 未消费键终局吞（模态独占）
  }

  /** 光标移动（单步环绕/大步夹取——挖掘 35 轮 B6 分立律；移动后光标恒可见） */
  private moveCursor(delta: number): void {
    this.cursor = stepCursorWrap(this.cursor, delta, this.entries.length);
    this.clampOffset();
  }

  /** 视口夹取：光标行恒在窗内（下溢提窗 / 上溢压窗）+ 窗高长高回拉（防首渲染前击键的陈窗深 offset） */
  private clampOffset(): void {
    // 窗高上界：视口长高时 offset 不得深于「尾行恰贴窗底」位（首渲染前击键
    // 会以陈 viewportHeight=1 夹出过深 offset——render 回写真实窗高后回拉）
    const maxOffset = Math.max(0, this.entries.length - this.viewportHeight);
    if (this.offset > maxOffset) this.offset = maxOffset;
    if (this.cursor < this.offset) this.offset = this.cursor;
    else if (this.cursor >= this.offset + this.viewportHeight) {
      this.offset = this.cursor - this.viewportHeight + 1;
    }
  }

  /** 退出（闭锁——选定与取消单次收口） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }
}
