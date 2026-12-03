/**
 * /skills 技能清单副屏件（07 §4.1 命令面增补批——TUI 本地拦截族）：list()
 * 快照原样呈现 + enter 回填调用形（不执行——formatSkillInvocation 单源在
 * host 装配位，本件只收纯数据行与索引回调）。
 *
 * - **条目形**（07 §4.1 条款）：first-wins 胜者单行（registry.list() 快照
 *   即胜者序——同名压制不在此面呈现）；来源层标该条 provider 对应层名；
 *   隐藏件（disable-model-invocation）含入不滤、行内标记；
 * - **回填不执行**：enter = 调用形文本回填输入框 + 先收副屏再 onSelect
 *   （SessionPicker 同序律）——提交与否归用户，面板永不触发执行；
 * - **光标选择模型**（SessionPicker 同基建）：↑/↓ 移动（PgUp/PgDn 翻选、
 *   Home/End 到首尾）+ 光标驱动视口夹取；
 * - **退出键面**：q/Esc 退出、Ctrl+C 退出选择器回原会话（R26 选择器族——
 *   不打断在飞 run）、Ctrl+D 退出进程（先收副屏再转退出柄）——副屏键面
 *   补丁与件 8 同律（ctrl+c 一键自此分立）。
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
} from './panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
import { DIM_STYLE } from '../../engine/index.js';

/** 技能清单条目（channels 侧窄面——skills 域真身在 host，装配位映射注入） */
export interface SkillListEntry {
  /** 技能名（/skill:<name> 调用位词干） */
  readonly name: string;
  /** 描述（装载层已截 1024——清单渲染面） */
  readonly description: string;
  /** 来源层（providerId——project/user/cross-repo/factory/plugin:<id>） */
  readonly layer: string;
  /** 隐藏件（disable-model-invocation）——含入不滤、行内标记 */
  readonly hidden: boolean;
}

/** 技能清单装配选项 */
export interface SkillsViewerOptions {
  /** 清单快照（registry.list() 原序——first-wins 胜者序；空表如实呈现） */
  readonly entries: readonly SkillListEntry[];
  /** 选定回调（索引位——装配闭包铸 formatSkillInvocation 调用形文本） */
  readonly onSelect: (index: number) => void;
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
/** 隐藏件标记（disable-model-invocation——右段层名前缀） */
const HIDDEN_MARK = '隐 · ';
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
 * 技能清单内容件（OverlayContent——副屏 root 直收全屏 region；自持光标与
 * 视口窗口，SessionPicker 同基建〔选择模型与滚动合一〕）。快照档——构造后
 * 静态，返回主屏全帧补显。
 */
export class SkillsViewer implements OverlayContent {
  private readonly entries: readonly SkillListEntry[];
  private readonly onSelect: (index: number) => void;
  private readonly onExit: () => void;
  private readonly onQuit: (() => void) | undefined;
  /** 光标行（清单下标；空表恒 0） */
  private cursor = 0;
  /** 视口首行（光标驱动夹取） */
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

  constructor(options: SkillsViewerOptions) {
    this.entries = options.entries;
    this.onSelect = options.onSelect;
    this.onExit = options.onExit;
    this.onQuit = options.onQuit;
    this.headStyle = headStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeRowStyle = activeRowStyleOf(options.theme ?? DEFAULT_THEME);
    this.activeSecondaryStyle = activeSecondaryStyleOf(options.theme ?? DEFAULT_THEME);
  }

  /** 量高：头行 + 清单全量 + 底行提示（副屏 root 不经布局路——render 按实际 region 窗口化） */
  measure(width: number): number {
    void width;
    return 1 + Math.max(1, this.entries.length) + 1;
  }

  /** 落位：头行（accent + fitLine 收口）→ 清单视口 → 空态/底行提示（fitLine 收口） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端）
    // 界面美化役美学注④/⑤：头符 ◆（选择器族——✦ 弃用）accent 着色 + 非条目行 fitLine 收口
    const head =
      this.entries.length === 0
        ? `${PICKER_HEAD_MARK} 技能清单 · 无技能`
        : `${PICKER_HEAD_MARK} 技能清单 · ${this.entries.length} 个`;
    buffer.writeText(region.row, region.col, fitLine(head, region.width), this.headStyle);
    // 守卫族语义（height=2 → 零内容行只头行+底行）：下限 0——旧 Math.max(1,·)
    // 在 height=2 强立 1 行内容，首内容行先写后又被底行覆写留残段
    const viewHeight = Math.max(0, region.height - 2);
    this.viewportHeight = viewHeight;
    this.clampOffset();
    if (viewHeight > 0) {
      if (this.entries.length === 0) {
        // 界面美化役美学注⑤：空态行 fitLine 收口补漏（窄屏不溢出）
        buffer.writeText(
          region.row + 1,
          region.col,
          fitLine('（无技能——未安装提供技能的插件，或各来源目录为空）', region.width),
          HINT_STYLE,
        );
      } else {
        for (let i = 0; i < viewHeight; i++) {
          const index = this.offset + i;
          if (index >= this.entries.length) break;
          this.renderRow(buffer, region.row + 1 + i, region.col, region.width, index);
        }
      }
    }
    // 界面美化役美学注⑤：底行提示 fitLine 收口补漏（窄屏不溢出）
    buffer.writeText(
      region.row + region.height - 1,
      region.col,
      fitLine(
        this.entries.length === 0
          ? hintLine('q/esc 返回', 'ctrl+c 返回')
          : hintLine('↑↓ 移动', 'enter 填入输入框', 'q/esc 返回', 'ctrl+c 返回'),
        region.width,
      ),
      HINT_STYLE,
    );
  }

  /** 单行落位：左段（光标 + 名 + 描述——适配剩余宽截断）+ 右段（隐藏标记 + 层名）右对齐 */
  private renderRow(buffer: CellBuffer, row: number, col: number, width: number, index: number): void {
    const entry = this.entries[index]!;
    const right = `${entry.hidden ? HIDDEN_MARK : ''}${entry.layer}`;
    // 左段 = 光标标记 + 名 + 描述
    const prefix = index === this.cursor ? `${CURSOR_MARK} ` : '  ';
    const left = `${prefix}${entry.name}  ${entry.description}`;
    // 右段预算律单源：层名（插件 id 无界）先按预算 … 截断再右对齐（窄窗不再
    // 负起列劈毁技能名）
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
      // Ctrl+D = 退出进程（先收副屏再转退出柄——件 8 同律）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'd') {
        this.exit();
        this.onQuit?.();
        return true;
      }
      if (this.entries.length > 0) {
        // R157：list 域单源导航（↑/↓/ctrl+p/ctrl+n/ctrl+k/ctrl+j/j/k/翻页/home/end/enter）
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
        if (nav === 'jump-top') {
          this.cursor = 0;
          this.clampOffset();
          return true;
        }
        if (nav === 'jump-bottom') {
          this.cursor = this.entries.length - 1;
          this.clampOffset();
          return true;
        }
        if (nav === 'accept') {
          const chosen = this.cursor;
          this.exit(); // 先收副屏再回填（回填入输入框——提交与否归用户）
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

  /** 光标移动（越界夹取——不循环；移动后光标恒可见） */
  private moveCursor(delta: number): void {
    this.cursor = Math.max(0, Math.min(this.entries.length - 1, this.cursor + delta));
    this.clampOffset();
  }

  /** 视口夹取：光标行恒在窗内（下溢提窗 / 上溢压窗） */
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
