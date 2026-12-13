/**
 * 全屏帧根（`OwnedRoot`——tui-screen 设计稿 §2.2 `OwnedRoot` 行 / §2.5 owned 帧合成六步，
 * 对偶 codex `tui/src/app/owned_transcript.rs:708-829` `paint_conversation`）。
 *
 * 三步合成（每帧由常驻 `Engine` 以全屏区域调用 `render`）：
 * 1. **取段列表**：编排层 `layoutFixed()` 量高一次后经 `setFixedLayout` 所存的不可变
 *    `FixedLayout`——`OwnedRoot` 与 `BottomArea` 都不再自量（分层铁律 §2.1 / §2.5-1）；
 *    `bottomHeight = min(顺序流实占高, region.height − 1)`——流高取 `bottomFlowHeight()`
 *    （与 `BottomArea.layout` 同一流遍历单源：横幅门控隐藏、弹层 `overlay` / `hidden`
 *    出流、对话框出流、composer 被视图替换时 editor 出流、`maxHeight` 夹帽一并裁决），
 *    保证底部区 `area.height` 恒等流高（owned 常态不落 `BottomArea` 的「area 短于流高」
 *    退化路径——冷读接线对端 c）；底部区预算上限由编排层经 `allocateFixedBudget(…,
 *    maxTotalRows)` 施加（R69 `composer_height_limit` 对偶），本件只消费其产物；
 * 2. **锚底**：`bottom_area.y = region.height − bottomHeight`；转录区高 = `rowsAbove − gap`；
 * 3. **条件 gap 行**（R-j）：仅当视图栈（按非 `full` 视图计——`full` 视图入栈仅供路由与门控，
 *    R-d）为空且非只读视图、且转录区多于 1 行时存在 1 空行（期 1 空行；期 2 的承载形
 *    随鼠标批 C1 实测定形——follow 控件 / 回底提示）；`composerGap` 经 `SurfaceOptions` 声明。
 *
 * 渲染序：转录区（`TranscriptView.render` 直渲——活槽尾窗只渲视口相交行）→ 空态引导画
 * 转录区中央（`setEmptyGuide` 语义分叉，§6.1）→ 底部区（`BottomArea.render`：R-b / R-c /
 * R-d 三态分诊、R-f 弹层三态落位与降级映射、R-h 光标三问——弹层 `overlay` 形覆画在
 * `composer.row − height` 起并清底，上下各留空行由 composer 自身垫行承接，与 codex
 * `chat_composer.rs:4750-4776` `composer_rect.y − height` 同锚）。光标声明经 `CellBuffer.setCursor`
 * 落帧缓冲，Engine 帧尾统一落位（§2.5-6）。
 *
 * 多会话：本件不持转录视图——驱动按会话各持一份 `TranscriptView`（各存阅读位与缓存，勿共享
 * 可变锚态——冷读接线对端 j），经 `transcriptView()` 读面供给当前会话视图。
 */
import type { CellBuffer, Region, Renderable } from '../../engine/index.js';
import { stringWidth } from '../../engine/index.js';
import { editorHeightCapForMode } from '../editor/height-cap.js';
import {
  BottomArea,
  EMPTY_BOTTOM_STACK,
  bottomFlowHeight,
  type BottomAreaInput,
  type BottomAreaStackFace,
} from '../surface/bottom-area.js';
import { createFixedLayout } from '../surface/types.js';
import type { FixedLayout, SurfaceOptions, TranscriptInteraction } from '../surface/types.js';
import type { TranscriptView } from '../surface/transcript-view.js';

/** 首帧前无布局占位（零段——`BottomArea` 零渲染） */
const EMPTY_LAYOUT: FixedLayout = createFixedLayout(0, []);

/**
 * 空态引导顶侧保留行下限（去框平面形头卡 2 行 + danger 档权限行 1 行）。
 * 实际保留取「本下限」与「转录区顶部在场占行数」的较大者——头卡等非对话块占行超过 3 行
 * （如前导空行 + 标题行 + 模型行 + 工作区路径行的 4 行形，及可选权限词行 / 血缘行）时按
 * 实际占行让位，引导不得覆穿（缺陷修复：原固定 3 行致底部面板增高、转录区缩到十余行时
 * 空态标志画穿头卡末行）。
 */
const EMPTY_GUIDE_TOP_RESERVE_ROWS = 3;

/** `OwnedRoot` 构造依赖（全为读面——本件无跨帧可变态之外的外部引用） */
export interface OwnedRootDeps {
  /** 视图栈读面（R-j gap 门与 R-b / R-c / R-d 分诊——`full` 视图不计；缺席视为空栈） */
  readonly viewStack?: BottomAreaStackFace;
  /** 当前会话转录视图读面（null = 无视图——首帧前 / 会话记录尚未建立） */
  readonly transcriptView: () => TranscriptView | null;
  /**
   * 底部区消费的转录交互态（驱动供给）：非空 → 弹层 `hidden` + composer 让光标给 footer
   * （期 1 离底态无交互 footer 即隐光标）；全量可见的离底态由驱动裁成 `null`
   * （协调者补充项 (l)——无提示时光标回 composer），路由层仍认离底态。
   */
  readonly transcriptInteraction?: () => TranscriptInteraction | null;
  /** 只读视图判据（R-j：只读视图无 gap 行——期 1 由编排层按受控子代理只读态供给；缺席 false） */
  readonly readOnlyView?: () => boolean;
  /** 鼠标可达读面（`geometry.mouseReachable`——full 视图在场时 true；缺席 false） */
  readonly mouseReachable?: () => boolean;
}

/** 帧合成计划（`plan()` 纯计算产物——测试与驱动复用，不写缓冲） */
export interface OwnedFramePlan {
  /** 转录区 + gap 行合计高（= region.height − bottomHeight） */
  readonly rowsAbove: number;
  /** gap 行数（0 / 1） */
  readonly gap: number;
  /** 转录区矩形（`height = rowsAbove − gap`） */
  readonly transcript: Region;
  /** 底部区矩形（锚底；零高 = null） */
  readonly bottom: Region | null;
  /** 底部区渲染输入（`BottomArea.render` 入参——与 `plan` 同一快照） */
  readonly bottomInput: BottomAreaInput;
  /** 非 `full` 视图在场（R-j gap 门与横幅门只按此判） */
  readonly hasBottomView: boolean;
}

/**
 * owned 的 `SurfaceOptions` 折算（设计稿 §6.1 差异表）：`ownsScreen` true、弹层 `overlay`
 * 缺省（交互态 / 失焦 / 栈非空的强制 `hidden` 与 R-f 降级映射由 `BottomArea` 折算）、
 * `maxHeight` = `composer_height_limit` 对偶（编排层显式传入时同值——帽同值律，冷读接线
 * 对端 d）、`composerGap` 在场；`mouseReachable` 按鼠标在场标志。
 */
export function ownedSurfaceOptions(
  partial: Partial<SurfaceOptions> = {},
  rows: number,
  mouseReachable = false,
): SurfaceOptions {
  return {
    ownsScreen: true,
    popupPlacement: partial.popupPlacement ?? 'overlay',
    mouseReachable: partial.mouseReachable ?? mouseReachable,
    maxHeight: partial.maxHeight ?? editorHeightCapForMode(rows, 'owned'),
    separateStatusLine: false,
    overlayTop: partial.overlayTop,
    unfocused: partial.unfocused,
    composerGap: partial.composerGap ?? true,
  };
}

/** 读视图呈现形（缺省 `presentation()` 视为 `'inline'`——与 ViewStack / BottomArea 同律） */
function presentationOf(view: { presentation?(): 'inline' | 'centered' | 'full' }): 'inline' | 'centered' | 'full' {
  return view.presentation?.() ?? 'inline';
}

/** 清净一段矩形为缺省空格（仅重写非缺省格——Engine 每帧 `back.clear()` 后的净缓冲零写） */
function eraseRegion(buffer: CellBuffer, region: Region): void {
  for (let r = 0; r < region.height; r++) {
    for (let c = 0; c < region.width; c++) {
      if (buffer.getCell(region.row + r, region.col + c) !== null) buffer.setCell(region.row + r, region.col + c, ' ');
    }
  }
}

/**
 * 全屏帧根（`Engine` 渲染树根；`full` 视图在场时由驱动同屏换根为视图本体——本件不渲染）。
 */
export class OwnedRoot implements Renderable {
  private readonly deps: OwnedRootDeps;
  private layout: FixedLayout | null = null;
  private options: Partial<SurfaceOptions> = {};
  private emptyGuide: readonly string[] | null = null;

  constructor(deps: OwnedRootDeps) {
    this.deps = deps;
  }

  /** 全屏根不量高（Engine 以全屏区域直渲染树根——`Renderable` 协议位诚实占位） */
  measure(): number {
    return 0;
  }

  /** 固定区段落位（编排层量高一次的产物——零写出，下帧生效） */
  setFixedLayout(layout: FixedLayout, options?: Partial<SurfaceOptions>): void {
    this.layout = layout;
    this.options = options ?? {};
  }

  /** 空态引导置态（纯状态零写出——画转录区中央，§6.1 语义分叉） */
  setEmptyGuide(lines: readonly string[] | null): void {
    this.emptyGuide = lines === null ? null : [...lines];
  }

  /** 非 `full` 视图数（R-d：`full` 视图入栈仅供路由与门控，不进几何） */
  private bottomViewCount(): number {
    const stack = this.deps.viewStack;
    if (stack === undefined) return 0;
    let count = 0;
    for (const view of stack.contents) {
      if (presentationOf(view) !== 'full') count++;
    }
    return count;
  }

  /**
   * 帧合成计划（纯计算）：底部区高夹 `region.height − 1`（转录区保底 1 行）；gap 行仅在
   * 底部区非空、栈（非 `full`）空、非只读且 `rowsAbove > 1` 时存在（转录区仅 1 行时不画）。
   */
  plan(region: Region): OwnedFramePlan {
    const hasBottomView = this.bottomViewCount() > 0;
    const interaction = this.deps.transcriptInteraction?.() ?? null;
    const options = ownedSurfaceOptions(
      { ...this.options, overlayTop: this.options.overlayTop ?? region.row },
      region.height,
      this.deps.mouseReachable?.() ?? false,
    );
    const stack = this.deps.viewStack ?? EMPTY_BOTTOM_STACK;
    const layout = this.layout;
    if (layout === null) {
      // 首帧前无布局：整屏转录区、无底部区、无 gap
      const whole: Region = { row: region.row, col: region.col, width: region.width, height: region.height };
      return {
        rowsAbove: region.height,
        gap: 0,
        transcript: whole,
        bottom: null,
        bottomInput: {
          layout: EMPTY_LAYOUT,
          options,
          stack,
          transcriptInteraction: interaction,
          warningsActive: false,
        },
        hasBottomView,
      };
    }
    const bottomInput: BottomAreaInput = {
      layout,
      options,
      stack,
      transcriptInteraction: interaction,
      // R-c `!warnings_active()` 闸（冷读接线对端 f）：期 1 无警告视图载体（startup diagnostics
      // 块归 R88 / 期 2 C 批）——恒 false，Centered 对话框恒可覆画；载体落地后由编排层供数
      warningsActive: false,
    };
    // 冷读接线对端 c：area.height 恒等顺序流实占高（同一流遍历单源）——owned 常态不落退化路径
    const bottomHeight = Math.min(bottomFlowHeight(bottomInput), Math.max(0, region.height - 1));
    const rowsAbove = region.height - bottomHeight;
    const gapWanted = options.composerGap === true && !hasBottomView && !(this.deps.readOnlyView?.() ?? false);
    const gap = bottomHeight > 0 && gapWanted && rowsAbove > 1 ? 1 : 0;
    const transcript: Region = {
      row: region.row,
      col: region.col,
      width: region.width,
      height: Math.max(0, rowsAbove - gap),
    };
    const bottom: Region | null =
      bottomHeight > 0
        ? { row: region.row + rowsAbove, col: region.col, width: region.width, height: bottomHeight }
        : null;
    return { rowsAbove, gap, transcript, bottom, bottomInput, hasBottomView };
  }

  /** 帧合成：转录区 → 空态引导（中央）→ 底部区（锚底，`BottomArea` 三态分诊 + 弹层 + 光标） */
  render(buffer: CellBuffer, region: Region): void {
    if (region.width <= 0 || region.height <= 0) return;
    const plan = this.plan(region);
    // 视图读面每帧只取一次：转录区渲染与空态引导让位用同一视图快照
    const view = plan.transcript.height > 0 ? this.deps.transcriptView() : null;
    if (plan.transcript.height > 0) {
      if (view !== null) view.render(buffer, plan.transcript);
      else eraseRegion(buffer, plan.transcript);
    }
    this.drawEmptyGuide(buffer, plan.transcript, view);
    if (plan.bottom !== null) new BottomArea(plan.bottomInput).render(buffer, plan.bottom);
  }

  /**
   * 空态引导：转录区行居中 + 列居中；容不下（顶侧保留行 + 引导行数 > 转录区高）诚实缺席。
   * 顶侧保留行 = max(固定下限 3 行, 转录区顶部在场占行数)——头卡在场零对话时引导画在头卡实际占行之后
   * （与主屏 inline 形「引导自 durable 末起笔」同义：让位对象是在场块本身，不是估出来的行数）。
   */
  private drawEmptyGuide(buffer: CellBuffer, transcript: Region, view: TranscriptView | null): void {
    const lines = this.emptyGuide;
    if (lines === null || lines.length === 0 || transcript.height <= 0) return;
    // 无视图（首帧前 / 会话记录未建立）时转录区无内容可让——只按固定下限保留
    const occupied = view === null ? 0 : view.topOccupiedRows(transcript.width, transcript.height);
    const topReserve = Math.max(EMPTY_GUIDE_TOP_RESERVE_ROWS, occupied);
    if (transcript.height < lines.length + topReserve) return;
    let width = 0;
    for (const line of lines) width = Math.max(width, stringWidth(line));
    const startRow = transcript.row + Math.max(topReserve, Math.floor((transcript.height - lines.length) / 2));
    const startCol = transcript.col + Math.max(0, Math.floor((transcript.width - width) / 2));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line !== '') buffer.writeText(startRow + i, startCol, line);
    }
  }
}
