/**
 * 主屏 inline 形态编舞件（07 §4.1「屏幕模型双形态」主屏条——批 10e）。
 *
 * 物理形态（与副屏全屏网格分立、共用 cell/diff/width 基座——07 篇定形）：
 * - **DECSTBM 滚动区**承载正文（顶行到固定区上方）：区底写满自动滚、
 *   滚出视口整行交终端原生 scrollback（历史真相在 durable 事件日志，行集
 *   是帽内最近段的内存上限语义）；**repaint = 权威重建**（41 轮件 I）——
 *   清屏走 REPAINT_PURGE_CLEAR（r+2J+H+3J）连 scrollback 一并清：旧内容
 *   （含旧宽残卷）不参与重建、scrollback 镜像最新重建；超帽 trimmed 前史
 *   唯一物理载体（scrollback）随 purge 消失——以全量重建帧首 dim 垫行补偿
 *   告知（present B 段）；start 首画不清（用户入场前史不销毁）；
 * - **固定区钉屏底**（区外行不被滚动卷入、绝对位可知）：输入框 + 状态行，
 *   行级差分重画（变行整行重写、未变行零写出——擦除只走 EL 禁空格填充）；
 * - **物理行账**（2026-12-02 R32 + 2026-12-03 N2——07 §4.1 L206「整行仅 URL 不预折（交终端软折）」）：
 *   markdown 层对整行仅 URL 的行不预折，终端 autowrap 占多物理行——writeLine 按
 *   终端折行模拟（`measureTerminalWrap`：行末剩 1 列遇双宽字整字下移 + pending-wrap
 *   恰满列判据）推进账、流式槽尾窗带 / 溢出判据 / 余行清除按同源模拟物理高（尾窗渲染件的
 *   heights / totalPhysical）；非越宽行恒 1——「每渲染行 = 恰一物理行」旧账零变。
 * - **正文块直写**：块 → 行序列化 → 追加写（追加不回改——直播路「消息事件
 *   唯一渲染源」的物理形）；流式槽原位换装是视口内唯一差分。序列化单源走
 *   renderBlockLines（批 10f-4 提取——件 8 回看器全量档复用同一渲染管线，
 *   零第二渲染器）。
 * - **空态引导**（07 §4.1 空转写态注 2026-10-05）：零块态在 durable 末起笔
 *   画引导行集（E' 段——纯状态位 setEmptyGuide + 签名差分）；引导不入
 *   durable 账、占位行并入余行清除上界（首块/槽/瞬时行到达零滞退场）。
 *
 * 编舞状态模型：**绝对行跟踪**。件内维护光标绝对行 cursorRow 与 durable
 * 末行 durableEndRow（= 下一条追加的落笔行 = 流式槽首行），每次写行经
 * writeLine 单点维护（区底 LF 触滚钉区底——滚动量不外显）；present 尾光标
 * 归固定区末行行首（呈现不变式——编舞内相对定位全由此出发；固定区自身用
 * 绝对 CUP，钉屏底位可知）。
 *
 * **超视口冻结提交**（批 10h R1 + 2026-12-02 L211 R33——流式 markdown 直推的
 * append-only 相容编舞）：槽稳定面前缀溢出可变区时逐行**升格 durable 直写**（写行即
 * 交 scrollback，物理不可回改——冻结额 = min(溢出量, StreamingMarkdown stableLineCount
 * - 已冻结)；R33 行级稳定下已换行段落行与开栏代码行逐行入稳定面，仅表格 / 可变围栏
 * mermaid / 裸列表标记行四形回持集止冻于回持起点前）；message_end 定稿换装时 B 段跳
 * 过已冻结行数（流式已稳定前缀与定稿 doc 同文同宽同行集——定位差零，冻结行不重写不
 * 重复）；槽代次（epoch）变更即冻结账清零；稳定面前缀收缩（settled 非单调——后到思
 * 考翻回 false 形）时冻结账让位重算收缩、让位行回换装重写域（交错思考标签字数勘正，
 * 2026-09-15 挂账解挂批让位形）。
 *
 * v1 已知边界：流式槽 partial 回缩（新行数少于旧）按余行 EL 清——inline
 * 终端无删行机制；固定区增高按 R133 落码细则处置（2026-12-05——被占滚动区
 * 底行经 DECSTBM 区内换行推入 scrollback、新间隔行显式擦除、durable 末行随推送量
 * 上移不钳到已占行，见 setFixed 增高支注；修前「光标账按区底钳制、内容可能被
 * 固定区覆盖」的边界自此退役）；不稳尾段溢出**尾窗化**（42
 * 轮件 A——「不稳定尾自身超视口时接受滚动」句退役）：渲染帽 + 写出起点
 * 截断双控——不稳内容流式期零滚动写入 scrollback（多份列宽残卷病灶根除）、
 * 帽外顶行暂不可见（mutable tail 语义）；溢出期稳定前缀冻结升格 + **分离
 * 双渲染**（43 轮件 B）：冻结带帽无穷（窗头 = frozen 构造保证——42 轮单
 * 调用帽在不稳尾 > 窗容的混合溢出形回抬错位洞根杀）+ 释放账节律（Smooth
 * 匀速 2 行/帧 + 深度/龄双门一跳式追平——溢出滚动节奏化，亚百毫秒平滑
 * 非 42 轮帧批量跳；pacing 关/时基缺席档退化全量形）+ 尾窗带底 W 行自带
 * 回抬（writeFrom 截断退役）；message_end 定稿整段升格 durable 全量直写
 * 照旧（B 段 skip 族不动）。
 */
import { CellGrid, type TerminalIO } from '../../engine/index.js';
import {
  buildSgr,
  CLEAR_SCREEN,
  CR,
  cud,
  cuu,
  EL_TO_EOL,
  LF,
  measureTerminalWrap,
  renderFixedRegionDiff,
  REPAINT_PURGE_CLEAR,
  RESTORE_CURSOR,
  SAVE_CURSOR,
  setScrollRegion,
  SGR_RESET,
  cup,
} from './ansi-rows.js';
import {
  dialogueBlockCount,
  renderBlockLines,
  renderSlotTailLines,
  stableSlotLineCount,
  type TranscriptBlock,
} from './transcript.js';

/**
 * C 段缓存快照（轨道 C——零变更零写出）：上一帧槽尾段写出时的行集与落位几何。
 */
interface SlotTailCache {
  /** 槽代次（epoch 判据——代次变即不命中） */
  readonly epoch: number;
  readonly columns: number;
  readonly rows: number;
  /** 固定区高（区底随高变——尾窗容量变） */
  readonly fixedHeight: number;
  /** 尾段首行落笔位（durable 末——位变即屏面尾段不在原行） */
  readonly durableEndRow: number;
  /** 已冻结行数（尾窗取源窗起点） */
  readonly frozenLines: number;
  /** 槽头垫（R-1 首块豁免位——行集首行是否素空行） */
  readonly leadingGap: boolean;
  /** 上一帧写出的尾段行集（逐行全等判据——按内容比较，不按块对象引用） */
  readonly tailLines: readonly string[];
}

/** 尾段逐行全等（轨道 C 命中判据） */
function sameLines(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** 主屏选项 */
export interface MainScreenOptions {
  /** 固定区高（行——输入框 + 状态行；随内容折行动态变化经 setFixed 更新） */
  readonly fixedHeight: number;
  /**
   * 溢出释放节律门（挖掘 43 轮件 B）：true = 溢出期稳定前缀按释放额度匀速
   * 冻结（Smooth 2 行/帧 + 深度/龄双门一跳式追平）；缺省 false 零回退——
   * 节拍短路恒全量（= 42 轮全量冻结形）。分离双渲染（正确性修复）不受本门
   * 辖、恒开。装配位 = scheduleFn 注入 && 动画开（同步直出/关动画档零节拍
   * ——内容可见性不依赖动画开关）。
   */
  readonly streamReleasePacing?: boolean;
}

/** 缺省几何（真值以 io.size() 为准——resize 路装配调 handleResize） */
const DEFAULT_COLUMNS = 80;
const DEFAULT_ROWS = 24;

/**
 * 转录固定区间隔（R-1——07 §4.1 转录固定区间隔注）：滚动区末行与固定区顶
 * 之间恒 1 素空行（内容与 composer 呼吸位——codex 转录区/固定区同构间隔）。
 * 折入全部几何位单源：内容区末行（0 基）= rows−fixedHeight−间隔−1、
 * DECSTBM bottom = rows−fixedHeight−间隔、余行清除上界 = fixedTop−间隔−1；
 * 间隔行不入滚动区不被写出（writeLine 区底触滚护住）恒素空——固定区增高时
 * 旧滚动区底行可能携流式槽残片落入，setFixed 增高支显式擦除（R133 落码细则）。
 */
const TRANSCRIPT_FIXED_GAP = 1;

/**
 * 主屏编舞：正文直写 + 槽换装 + 固定区差分。无自驱时钟（请求合并归装配），
 * 所有公开方法同步产写出（测试经 MemoryTerminalIO 收帧断言）。
 */
export class MainScreen {
  private readonly io: TerminalIO;
  private columns = DEFAULT_COLUMNS;
  private rows = DEFAULT_ROWS;
  private fixedHeight: number;
  /**
   * 已直写 durable 绝对块位（批 10k 遗漏修——相对块数改绝对位）：绝对位 =
   * blocksOffset（transcript 历史裁块累计）+ 块下标。trim 卸前缀后相对块数
   * 恒 ≤ 帽值，`durableCount > writtenBlocks` 会误判零新增漏写新块；绝对位
   * 对账在裁块下不漂移。repaint 重置为本帧 blocksOffset（全量重写）。
   */
  private writtenAbsolute = 0;
  /** 光标绝对行（0 基——写行/定位单点维护） */
  private cursorRow = 0;
  /** 光标绝对列（0 基；-1 = 未知/失效——正文写行、相对定位与非空固定区 diff 后置 -1，cup 落位后记实） */
  private cursorCol = -1;
  /** 跨帧光标可见三态（null = 未知/失效；true = 终端当前显；false = 终端当前隐——对标 Codex 光标缓存） */
  private cursorVisible: boolean | null = null;
  /** 可重入单帧原子输出缓冲（withFrame 内积聚，最外层单次 io.write 包裹 DEC 2026 + 帧内藏光标落盘） */
  private frame: string[] = [];
  /** withFrame 可重入深度（0 = 帧外；> 0 = 帧内） */
  private frameDepth = 0;
  /** durable 末行（追加落笔行 = 槽首行；滚动时钉区底） */
  private durableEndRow = 0;
  /** 当前槽直写行数（余行清除上界依据） */
  private slotLineCount = 0;
  /** 当前槽已冻结升格 durable 的行数（epoch 变更清零 + 稳定面收缩让位重算——槽同一性与前缀稳定性双账） */
  private frozenSlotLines = 0;
  /**
   * 已冻结行逐行物理高（2026-12-02 R32——主屏不预折 URL 行交终端软折，渲染行可占
   * 多物理行）：未冻段物理高 = 槽总物理高 − Σ本账；让位重算按让出行的物理高回抬
   * durableEndRow。与 frozenSlotLines 同置零同让位。
   */
  private frozenHeights: number[] = [];
  /** 在场槽代次（null = 无槽——epoch 判据） */
  private slotEpoch: number | null = null;
  /**
   * 释放额度（挖掘 43 轮件 B）：溢出期稳定行已获冻结许可的行数（frozen ≤
   * released ≤ stableNow 不变量——冻结只经释放许可）。**−1 哨兵 = 未开账**
   *（epoch 变更 / repaint·resize 权威重建 / 槽收口三处置——C 段 stableNow
   * 求值后消费位开账即全量：重建后零重放动画、有机新槽起点 0-2 行全量无害，
   * 两形合一无须分叉标志）。
   */
  private releasedSlotLines = -1;
  /** 释放积压起点时戳（null = 无积压——CatchUp 龄门判据 + 时戳步单源：归零清戳、null 门重戳，陈戳不可能残留） */
  private releaseBacklogSince: number | null = null;
  /** 释放积压在场（帧末快照——backend tick 排空腿只读观测面；present C 段更新） */
  releaseBacklogActive = false;
  /** 溢出释放节律门（构造期定值——见 MainScreenOptions 头注） */
  private readonly streamReleasePacing: boolean;
  /** 本帧槽写出字节数（冻结 + 换装两段合计——字节帽判据观测面） */
  private slotFrameBytes = 0;
  /** 固定区网格（装配画好交入——null = 固定区未装配只归位光标） */
  private fixedGrid: CellGrid | null = null;
  /** 固定区上次呈现网格（行级差分基准；null = 全量重画） */
  private prevFixed: CellGrid | null = null;
  /**
   * 空态引导行集（07 §4.1 空转写态注 2026-10-05）：null = 不呈。纯状态位
   *（setEmptyGuide 零写出）——呈现归 present E' 段按签名差分落画；引导行
   * 不入 durable 账（durableEndRow 不因引导推进），占位行经 guideRows 并入
   * 余行清除上界（D 段/瞬时行路同尺——首块到达零滞退场）。
   */
  private emptyGuide: readonly string[] | null = null;
  /** 空态引导已直写行数（余行清除上界并账——与 slotLineCount 同族） */
  private guideRows = 0;
  /** 空态引导已直写签名（行集拼接——同签名同几何短路零重画，防稳态帧闪烁） */
  private guideSig = '';
  /** 空态引导已直写列宽（resize 后同签名仍失效重画的判据） */
  private guideColumns = -1;
  /**
   * C 段缓存（轨道 C——零变更零写出；流式节拍律批① L220 ⑤）：同槽代次且命中条件全真时跳过
   * gotoRow 与 C/D 段重写、照常 redrawFixed（由 commitFrame 五元短路自然零字节——不发
   * `?2026h/?25l` 同步帧包装）。null = 未建 / 已清——清空点全覆盖：start / repaint /
   * handleResize / retakeGeometry 几何变支 / resume / withFrame 异常丢弃脏缓冲（以上经
   * invalidateCursorState 一点清）、setFixed 固定区高变、appendTransient 写出（满屏触滚擦除
   * C 段尾行而 durableEndRow 维持之形）、槽关闭、新槽代次、发生冻结、冻结让位。
   */
  private slotTailCache: SlotTailCache | null = null;

  constructor(io: TerminalIO, options: MainScreenOptions) {
    this.io = io;
    this.fixedHeight = options.fixedHeight;
    this.streamReleasePacing = options.streamReleasePacing ?? false;
    const size = io.size();
    this.columns = size.columns;
    this.rows = size.rows;
  }

  /** 几何观测（装配层 resize 编舞消费） */
  get geometry(): { columns: number; rows: number } {
    return { columns: this.columns, rows: this.rows };
  }

  /**
   * 失效跨帧光标三态与列缓存（对标 Codex invalidate_cursor_state）：
   * 启动、清屏重建、resize、或外接终端挂起复起（InlineDriver.resume）时调用，
   * 确保下帧绝不被五元短路吞掉、强制以先定位后显示重同步终端光标态。
   */
  invalidateCursorState(): void {
    this.cursorVisible = null;
    this.cursorCol = -1;
    this.slotTailCache = null; // 轨道 C：跨帧 C 段缓存随光标三态同点清（屏面真值不可信——下帧必重写）
  }

  /**
   * 可重入单帧原子提交批钩（try ... finally 异常安全）：
   * - 全部公开写路（start / present / appendTransient / setFixed / repaint / handleResize / retakeGeometry）
   *   及编排层多步编舞（flush 等）经本钩合帧，最外层（frameDepth 归 0）正常退出时单次 io.write 落盘；
   * - 任意内层抛错时于最外层丢弃脏缓冲并失效光标三态，防止半帧撕裂与后续帧卡死。
   */
  withFrame(fn: () => void): void {
    this.frameDepth += 1;
    let failed = false;
    try {
      fn();
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      this.frameDepth -= 1;
      if (this.frameDepth === 0) {
        if (failed) {
          this.frame = [];
          this.invalidateCursorState();
        } else {
          this.commitFrame();
        }
      }
    }
  }

  /** 启动编舞：清屏 + 滚动区确立 + 光标归位（呈现不变式自洽） */
  start(): void {
    this.withFrame(() => {
      this.invalidateCursorState();
      this.emit(CLEAR_SCREEN);
      this.cursorCol = -1;
      this.applyScrollRegion();
    });
  }

  /**
   * 增量呈现（追加块直写 → 稳定面冻结 → 槽换装 → 余行清除 → 固定区差分）。
   * 前置：光标在固定区末行行首（start / setFixed / 上次 present 归位）。
   *
   * @param blocks 当前行集（帽内最近段——trim 可卸前缀）
   * @param blocksOffset 行集首块的历史裁块累计（绝对位对账输入——装配层取
   *   transcript.trimmedBlockCount；缺席 0 = 无裁块旧形）
   * @param opts.now 节拍时基（挖掘 43 轮件 B——backend flush 注入 this.now()；
   *   缺席 = 同步直出档时基失效 → 节拍恒全量追平（现行为回退形），时戳步
   *   跳过防 +Infinity 入戳账）
   */
  present(blocks: readonly TranscriptBlock[], blocksOffset = 0, opts?: { now?: number }): void {
    this.withFrame(() => {
      this.presentInFrame(blocks, blocksOffset, opts);
    });
  }

  /** present 帧内主体（由 withFrame 护航保证单次原子落盘） */
  private presentInFrame(blocks: readonly TranscriptBlock[], blocksOffset = 0, opts?: { now?: number }): void {
    this.slotFrameBytes = 0;
    // 末块为 streaming 时即流式槽（const 绑定经 kind 判别收窄）
    const last = blocks.length > 0 ? blocks[blocks.length - 1]! : null;
    const slot = last !== null && last.kind === 'streaming' ? last : null;
    const durableCount = slot === null ? blocks.length : blocks.length - 1;
    // 余行清除上界：上次呈现的槽末行（= durable 末 + 槽行数 - 1——本帧前的账）；
    // 空态引导占位行并账（07 §4.1 空转写态注——guideRows 与槽行数同尺取大：
    // 引导尾行也是「上次呈现的物理末行」，漏并即首块/槽到达后引导尾行残屏）
    const prevBottomRow = Math.min(
      this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1,
      this.durableEndRow + Math.max(this.slotLineCount, this.guideRows) - 1,
    );
    // E'. 空态引导稳态短路（07 §4.1 空转写态注）：零块无槽且引导已按当前行集
    // 与几何直写（签名 + 列宽双对账）——内容区已正确，B/C/D/E' 全免零写出
    //（稳态每帧 present 空转防线），只归位固定区。签名失配（状态翻转/几何
    // 变化）落正常编舞重画
    const guide = this.emptyGuide;
    // R-7 零块判据收窄：头卡在场不算对话块（guideDue 用对话块计数——头卡在
    // 场零对话仍示引导；durableCount/newAbsolute 对账两处维持块位账不随迁：
    // 头卡计入块位（writtenAbsolute 首写位 = 头卡块 0——混用两账即对账错位）
    const guideDue = guide !== null && slot === null && dialogueBlockCount(blocks) === 0 && blocksOffset === 0;
    if (
      guideDue &&
      this.guideRows === guide.length &&
      this.guideSig === guide.join('\n') &&
      this.guideColumns === this.columns
    ) {
      this.redrawFixed();
      this.slotLineCount = 0;
      return;
    }

    // 轨道 C（流式节拍律批①——L220 ⑤ 零变更零写出）：gotoRow 延后——「有无新 durable」前移到
    // 任何写出之前判定；B 段无写出时不在帧首发 CUU（无新 durable ∧ C 段缓存命中的帧整帧零字节
    // ——照常 redrawFixed，由 commitFrame 五元短路自然零写出）
    const newAbsolute = blocksOffset + durableCount;
    const hasNewDurable = newAbsolute > this.writtenAbsolute;

    // B. 追加块直写（每行 CR 起笔 + LF 推进，区底触滚交 scrollback）。槽关帧
    //    （message_end 定稿换装）首块行集与冻结行同源同宽——跳过已冻结行数
    //    （定稿不重写冻结行：append-only 物理律；冻结超额的回缩残行留
    //    scrollback，v1 边界头注）。对账走绝对位（blocksOffset + 块下标——
    //    trim 裁前缀后相对块数失真，见 writtenAbsolute 注）
    if (hasNewDurable) {
      this.gotoRow(this.durableEndRow); // 光标归 durable 末（B/C 共同起点——追加帧从这里起笔）
      let skip = this.frozenSlotLines;
      const start = Math.max(0, this.writtenAbsolute - blocksOffset);
      // trimmed 垫行（41 轮件 I）：全量重建帧（自保留窗首块起写 = start 0）且
      // 确有裁块前史时，正文首块前先写一行 dim 提示——purge 后 scrollback 镜像
      // 最新重建，超帽 trimmed 前史（原唯一物理载体）以告知位补偿；增量帧
      // （start > 0——触帽后每新块帧）不垫防重复刷屏。提示行经 writeLine 同路
      // （区底 LF 触滚入 scrollback 成为重发卷首行），行内相对账（durableEndRow
      // 等）由 writeLine 自然承接
      const trimmedNotice = blocksOffset > 0 && start === 0;
      if (trimmedNotice) {
        this.writeLine(`${buildSgr({ dim: true })}── 前史已省 ${blocksOffset} 块 · /history 查看全量 ──${SGR_RESET}`);
      }
      for (let i = start; i < durableCount; i++) {
        // R-1 首块豁免位：绝对首块（行集首块且无裁块前缀）top:0 无块前垫——
        // 其余块每块前垫 1 素空行（豁免判据跨帧稳定：append-only 下已写块不
        // 重写、trim 只增 blocksOffset 不改在屏首块豁免态）；垫行帧例外位：
        // 提示行自身即分隔——其后首块（i === start）不垫空行
        const firstPad = trimmedNotice ? i > start : !(i === 0 && blocksOffset === 0);
        for (const line of renderBlockLines(blocks[i]!, this.columns, firstPad)) {
          if (skip > 0) {
            skip--;
            continue;
          }
          this.writeLine(line);
        }
      }
      this.writtenAbsolute = newAbsolute;
      this.durableEndRow = this.cursorRow;
    }
    // 冻结账开/收口（第六役 S4——复位后置于 B 段 skip 消费之后）：装配层
    // enqueuePresent 连续 present 合并保末次快照，message_end 定稿块与下条
    // message_start 新槽可同帧到达——B 段须先以旧槽冻结额跳过定稿块的已冻
    // 前缀，开新账（清零）才不致定稿块全量重写（冻结行重写 = scrollback
    // 内容双份，违反 append-only 物理律）
    // （新槽代次——轨道 C 缓存判据之一：代次变即不命中）
    const slotChanged = slot !== null && slot.epoch !== this.slotEpoch;
    if (slot === null) {
      // 槽不在场即冻结账收口（残值防御清——epoch 账只在槽在场期有意义）
      this.frozenSlotLines = 0;
      this.frozenHeights = [];
      this.slotEpoch = null;
      this.releasedSlotLines = -1; // 释放账随槽收口置哨兵（下槽开账即全量）
      this.releaseBacklogSince = null; // 收口戳同清（旧戳跨槽会误触发龄门 CatchUp）
      this.slotTailCache = null; // 槽关闭——C 段缓存清空
    } else if (slotChanged) {
      // 槽代次变更 = 新槽开账：冻结行数清零（旧槽冻结行已交 scrollback 不回收）
      this.slotEpoch = slot.epoch;
      this.frozenSlotLines = 0;
      this.frozenHeights = [];
      this.releasedSlotLines = -1; // 释放账新槽哨兵（开账即全量）
      this.releaseBacklogSince = null; // 旧槽积压戳不跨槽
    }

    // C. 槽换装（光标已在槽尾段首 = durable 末；partial 是完整快照——逐行整写）
    let slotTotalPhysical = 0; // 槽总物理高（R32——余行清除上界账源）
    let tailOmittedLf = false; // 本帧 C 段末条尾窗行是否实际省略了尾随 LF（D 段条件化 clearStart 依据）
    let tailCacheHit = false; // 轨道 C：本帧 C 段缓存命中（命中则 D 段余行清除同免——尾段未变无 stale 行）
    if (slot !== null) {
      // R-1 首槽豁免位（B 段首块判据同源）：槽即绝对首块（无 durable 前块且无
      // 裁块前缀）时无头垫——判据跨 epoch 稳定（durable 前块 append-only 不
      // 会后插），冻结账与渲染行集同参数（冻结跳行不变量）。注：此处账的是
      // leadingGap 本值（首块 = 无垫 = false——与 B 段 `!(i===0 && …)` 同一判据）
      const slotLeadingGap = !(blocksOffset === 0 && durableCount === 0);
      // 让位重算（2026-09-15 挂账解挂批——交错思考标签字数勘正）：稳定面前缀
      // 收缩（settled 非单调：后到思考使已冻思考行变不稳内容；doc 降档同形）
      // 时冻结账为不稳头行让位——收缩到当前稳定面，让位行回换装重写域（新
      // 标签字数帧内重画、终值标签随定稿换装收敛）；durableEndRow 随让位行
      // 回抬同量（首未冻行落笔位上移），负值钳 0——深溢出形让位行已滚出
      // scrollback 物理不可回改，重写自视口顶起笔、新内容顺流出窗（scrollback
      // 留旧行副本是 append-only 物理律的接受代价，非账面失真）
      const stableNow = stableSlotLineCount(slot, this.columns, slotLeadingGap);
      const gaveBack = stableNow < this.frozenSlotLines; // 冻结让位（轨道 C 缓存判据之一）
      if (gaveBack) {
        this.slotTailCache = null; // 让位行回换装重写域——C 段缓存清空
        // 让位行回抬量按其物理高（R32——冻结行可占多物理行；非越宽行高恒 1 与旧算全等）
        const giveBack = this.frozenHeights.slice(stableNow).reduce((sum, h) => sum + h, 0);
        this.durableEndRow = Math.max(0, this.durableEndRow - giveBack);
        this.frozenSlotLines = stableNow;
        this.frozenHeights = this.frozenHeights.slice(0, stableNow);
      }
      // 步① 冻结带取源（43 轮件 B——分离双渲染）：渲染热路径 D1 尾窗语义
      // 维持（只渲染 [冻结行, 总行) 段——已冻结行是升格 durable 的不可回改
      // 内容，重渲染纯白算），但**帽无穷** ⇒ effectiveStart = frozen 恒成立
      //——「窗头 = frozen」不变量从假设变构造保证（42 轮件 A 遗留洞根杀：
      // 不稳尾行数 > 窗容的混合溢出形，单调用帽 = W + freezable 使
      // effectiveStart = max(frozen, total − 帽) 回抬到 frozen 之上——冻结
      // 循环消费 tail.lines[0..) 写进 scrollback 的是窗底附近行非稳定前缀、
      // frozenSlotLines 虚增、message_end 定稿按虚账 skip 致稳定行定稿缺行）。
      // 行集 = [frozen, total) 全段 + total 回传（prefixRows 块级缓存直承
      // ——每帧外层数组分配 O(total−frozen)，与 42 轮同阶；非零成本诚实注记，
      // 实测有差再优化前缀切片 API）。
      const frozenBand = renderSlotTailLines(
        slot,
        this.columns,
        this.frozenSlotLines,
        slotLeadingGap,
        Number.POSITIVE_INFINITY,
      );
      slotTotalPhysical = frozenBand.totalPhysical;
      const regionBottom = this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1;
      // 步② 节拍步（43 轮件 B——溢出期稳定行匀速释放 + burst 追赶）：capacity
      // 取**冻结前值**（冻结写出触滚容量自衡）。四小步单源：
      //   开账（哨兵 −1 消费位——repaint/resize 权威重建与新槽有机起点两形
      //   合一：开账即全量，重建后零重放动画）→ 让位（released 随 stableNow
      //   回缩同帧同量收缩——违 append-only 律防位）→ 节拍（非溢出 / 缺 now
      //   时基 / pacing off 恒全量〔= 42 轮全量冻结退化形〕；溢出有积压走
      //   CatchUp 判据 **OR**：深度 ≥8 行或积压龄 ≥120ms → 一跳式全量追平，
      //   否则 Smooth +2 行/帧 ≈120 行/s @60fps 帽——codex Smooth 同量级；
      //   常量件内单源可调）→ 时戳（积压归零任一路径〔Smooth 追平/CatchUp
      //   跳后/让位〕清戳、null 门即重戳——陈戳不可能残留，Smooth 恒可再
      //   入场；缺 now 跳过防 +Infinity 入戳账）。
      const capacity = regionBottom - this.durableEndRow + 1;
      // 溢出判据按物理行（R32）：未冻段物理高 = 槽总物理高 − Σ已冻行物理高
      const frozenPhysical = this.frozenHeights.reduce((sum, h) => sum + h, 0);
      const overflow = frozenBand.totalPhysical - frozenPhysical - capacity;
      const now = opts?.now ?? Number.POSITIVE_INFINITY; // 缺席 = 同步直出档：时基失效恒 CatchUp
      if (this.releasedSlotLines < 0) this.releasedSlotLines = stableNow; // 开账即全量
      this.releasedSlotLines = Math.min(this.releasedSlotLines, stableNow); // 让位
      if (overflow <= 0 || !this.streamReleasePacing) {
        this.releasedSlotLines = stableNow; // 非溢出恒全量 / pacing off 退化（42 轮形）
      } else {
        const backlog = stableNow - this.releasedSlotLines;
        if (backlog >= 8 || (this.releaseBacklogSince !== null && now - this.releaseBacklogSince >= 120)) {
          this.releasedSlotLines = stableNow; // CatchUp 一跳式追平
        } else {
          this.releasedSlotLines = Math.min(stableNow, this.releasedSlotLines + 2); // Smooth 匀速
        }
      }
      if (opts?.now !== undefined) {
        if (this.releasedSlotLines >= stableNow)
          this.releaseBacklogSince = null; // 归零清戳
        else if (this.releaseBacklogSince === null) this.releaseBacklogSince = now; // null 门重戳
      }
      // 步③ 消费与写出：freezeNow 按释放额度（frozen ≤ released ≤ stableNow
      // 不变量——冻结只经释放许可；pacing off/时基缺席档 released = stableNow
      // 退化回 42 轮全量形）。冻结行直接消费步①行集 [0, freezeNow)——先有鸡
      // 消解：total 先行、节拍后定帽、行集已在手。非溢出期照旧零冻结（尾段
      // 纯视口内重写零涉）；稳定面含思考前缀行（批 10i——thinkingSettled 判据
      // 下思考行全稳，stableSlotLineCount 单源；降档 doc = null 走 doc 面 0 +
      // 思考行稳面）
      const freezeNow =
        overflow > 0 ? Math.max(0, Math.min(this.releasedSlotLines, stableNow) - this.frozenSlotLines) : 0;
      if (freezeNow > 0) {
        this.slotTailCache = null; // 发生冻结——C 段缓存清空（帧末按新尾窗重建）
        this.gotoRow(this.durableEndRow);
        for (let i = 0; i < freezeNow; i++) {
          this.writeSlotLine(frozenBand.lines[i]!);
          this.frozenHeights.push(frozenBand.heights[i] ?? 1);
        }
        this.frozenSlotLines += freezeNow;
        this.durableEndRow = this.cursorRow;
      }
      // 尾窗带（Phase 0 P0-D 翻档勘正）：tailCap 与 capacity 同尺 Math.max(1, regionBottom - durableEndRow + 1)，
      // 末条物理行落抵 regionBottom 时免尾随 LF 不触滚不留恒空行，消灭 capacity/tailCap 差一跳行死区；
      // Smooth 积压未清时自 frozenBand[freezeNow..] 按物理高 heights 顺向累加至 tailCap（首条保底），
      // 消除倒取未来尾行跳前闪现与多物理行 URL 触滚双份重影；常规支保持单源尾窗逆向截尾。
      const tailCap = Math.max(1, regionBottom - this.durableEndRow + 1);
      let tailLines: readonly string[];
      if (this.releasedSlotLines < stableNow) {
        const picked: string[] = [];
        let accPhysical = 0;
        for (let i = freezeNow; i < frozenBand.lines.length; i++) {
          const h = frozenBand.heights[i] ?? 1;
          if (picked.length > 0 && accPhysical + h > tailCap) break;
          picked.push(frozenBand.lines[i]!);
          accPhysical += h;
        }
        tailLines = picked;
      } else {
        const tail = renderSlotTailLines(slot, this.columns, this.frozenSlotLines, slotLeadingGap, tailCap);
        tailLines = tail.lines;
      }
      // 轨道 C（流式节拍律批①——L220 ⑤ 零变更零写出）：C 段缓存命中判定——同槽代次 ∧ 缓存已建 ∧
      // 空态引导不在场 ∧ 无新 durable ∧ 无冻结让位 ∧ 无冻结 ∧ 列宽 / 行数 / 固定区高未变 ∧
      // durableEndRow 未变 ∧ 头垫 / 冻结额未变（尾段落位行与取源窗的同位前提）∧ tailLines 逐行全等。
      // 命中：跳过 gotoRow 与 C/D 段重写（屏面尾段即缓存快照——折叠思考稳态最典型零变更场景），
      // 随后照常 redrawFixed——仅固定区差分空且光标五元全等时由 commitFrame 自然零字节返回。
      // C 段纯计算（stableNow / 让位 / 冻结账 / 尾窗）已前移到任何写出之前——未命中才落笔。
      const cache = this.slotTailCache;
      const hit =
        cache !== null &&
        !slotChanged &&
        cache.epoch === slot.epoch &&
        this.guideRows === 0 &&
        !hasNewDurable &&
        !gaveBack &&
        freezeNow === 0 &&
        cache.columns === this.columns &&
        cache.rows === this.rows &&
        cache.fixedHeight === this.fixedHeight &&
        cache.durableEndRow === this.durableEndRow &&
        cache.frozenLines === this.frozenSlotLines &&
        cache.leadingGap === slotLeadingGap &&
        sameLines(cache.tailLines, tailLines);
      tailCacheHit = hit;
      if (!hit) {
        this.gotoRow(this.durableEndRow); // 未命中——光标归 durable 末（槽尾段落笔位）
        for (let i = 0; i < tailLines.length; i++) {
          const isLast = i === tailLines.length - 1;
          const omitted = this.writeSlotLine(tailLines[i]!, isLast ? { noTrailingLf: true } : undefined);
          if (isLast) tailOmittedLf = omitted;
        }
        this.slotTailCache = {
          epoch: slot.epoch,
          columns: this.columns,
          rows: this.rows,
          fixedHeight: this.fixedHeight,
          durableEndRow: this.durableEndRow,
          frozenLines: this.frozenSlotLines,
          leadingGap: slotLeadingGap,
          tailLines,
        }; // 帧末写缓存（下一帧差分基准）
      }
      // 帧末快照（tick 排空腿观测面——backend 只读不重算）：溢出且未追平 = 积压在场（命中支同落账）
      this.releaseBacklogActive = overflow > 0 && this.releasedSlotLines < stableNow;
    } else {
      this.releaseBacklogActive = false; // 无槽帧积压观测面归零
      // 无槽帧（槽关闭 / 稳态无槽）：光标归 durable 末——D 段余行清除自此起笔（gotoRow 延后的
      // 落笔位补齐：有新 durable 时 B 段已归位，此处为 no-op）
      this.gotoRow(this.durableEndRow);
    }

    // D. 余行清除（新槽末到上次槽末之间的 stale 行——EL 擦除禁空格填充）；
    // 上界 = 间隔行之上（间隔行不被内容写出恒素空——无需擦）。
    // Phase 0 cr1：条件化 clearStart——仅本帧 C 段末条尾窗实际省略尾随 LF 时起点后移 +1
    // （此时 cursorRow === regionBottom，跳过不误擦末行）；未省略 LF（回缩 / 槽收口 / 引导撤除）维持 cursorRow。
    // 轨道 C：命中支跳过——尾段逐行全等即无 stale 行（槽行账 / 区底均未变）
    if (!tailCacheHit) {
      const fixedTop = this.rows - this.fixedHeight;
      const clearStart = tailOmittedLf ? this.cursorRow + 1 : this.cursorRow;
      const clearEnd = Math.min(fixedTop - TRANSCRIPT_FIXED_GAP - 1, prevBottomRow);
      for (let row = clearStart; row <= clearEnd; row++) {
        const move = row > this.cursorRow ? cud(row === clearStart ? row - this.cursorRow : 1) : '';
        this.emit(move + CR + EL_TO_EOL);
        this.cursorCol = -1;
      }
      // 行账同步（R133 落码细则⑥ + Phase 0 cr1 守卫）：仅实际进入循环且下移过光标时回写 cursorRow
      if (clearEnd >= clearStart && clearEnd > this.cursorRow) this.cursorRow = clearEnd;
    }

    // E. 固定区差分重画 + 光标归位（呈现不变式）
    // E'. 空态引导呈现（07 §4.1 空转写态注 2026-10-05）：零块无槽态在 durable
    // 末（零块 = 内容区顶）起笔画引导；非呈态清账（guideRows 已并入 D 段
    // 清除上界——引导尾行随首块/槽到达 EL 清零滞退场）
    if (guideDue) {
      this.drawEmptyGuide();
    } else {
      this.guideRows = 0;
      this.guideSig = '';
    }
    this.redrawFixed();
    // 余行清除上界的槽账按物理行（R32——不预折 URL 行占多物理行）
    this.slotLineCount =
      slot === null ? 0 : Math.max(0, slotTotalPhysical - this.frozenHeights.reduce((sum, h) => sum + h, 0));
  }

  /**
   * 空态引导直写（present E' 段主体）：durable 末起笔逐行写（纯文本行集
   * ——字形与文案归装配层 EMPTY_GUIDE_LINES 单源）；滚动区容不下全组行
   * （极小终端）诚实缺席零画出；写后记账（行数/签名/列宽——稳态短路判据）。
   * durableEndRow 不动（引导非 durable 内容——瞬时行/首块落位自然覆写）。
   */
  private drawEmptyGuide(): void {
    const lines = this.emptyGuide;
    if (lines === null) return;
    // 守卫按 durable 末折算（挖掘 29 轮件 6）：引导从 durableEndRow 起笔——头卡
    // 占位后余区不足同缺席（与 setFixed 几何收账守卫同形：durable 末 + 引导行数
    // 超 区底 = 触滚上移头卡漂账）；纯全高判据在头卡多行在场时误放行（当时
    // 5 行框形；现 R29/spec-1 平面形 4 行、danger 档 5 行——几何同理）
    if (this.durableEndRow + lines.length - 1 > this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1) {
      // 极小终端诚实缺席：截半字形无意义——零画出零占账（guideSig 记当前签
      // 名防稳态帧反复试探重画；行账 0 = 不占清除上界）
      this.guideRows = 0;
      this.guideSig = lines.join('\n');
      this.guideColumns = this.columns;
      return;
    }
    this.gotoRow(this.durableEndRow);
    // Phase 0 cr1：末行同传 noTrailingLf，使 10 行屏 5 行引导与 14 行屏 4 行头卡 + 5 行引导
    // 恰落抵 regionBottom 时不触滚顶掉首行、不腐蚀 durableEndRow
    for (let i = 0; i < lines.length; i++) {
      this.writeLine(lines[i]!, i === lines.length - 1 ? { noTrailingLf: true } : undefined);
    }
    this.guideRows = lines.length;
    this.guideSig = lines.join('\n');
    this.guideColumns = this.columns;
  }

  /**
   * 空态引导状态更新（07 §4.1 空转写态注）：纯状态位零写出——呈现归
   * present/appendTransient 编舞路按签名差分收敛（调用方 TuiBackend.
   * syncEmptyGuide 门控单源）。
   */
  setEmptyGuide(lines: readonly string[] | null): void {
    this.emptyGuide = lines === null ? null : [...lines];
  }

  /** 本帧槽写出字节数（冻结 + 换装合计——装配层字节帽判据） */
  get lastSlotFrameBytes(): number {
    return this.slotFrameBytes;
  }

  /**
   * 瞬时行直写（非聚焦摘要行 / notify 通知行——不进行集不记 writtenBlocks，
   * repaint 不重建）。编舞同追加块：归 durable 末 → 写行 → 余行清除 → 归位。
   * 行内容由调用方（TuiBackend）序列化——本件纯编舞不做着色决策。
   */
  appendTransient(lines: readonly string[]): void {
    if (lines.length === 0) return;
    this.withFrame(() => {
      this.slotTailCache = null; // 轨道 C：瞬时行覆写 durable 末（满屏触滚时 durableEndRow 数值不变而 C 段尾行已被擦）
      this.gotoRow(this.durableEndRow);
      for (const line of lines) {
        this.writeLine(line);
      }
      this.durableEndRow = this.cursorRow;
      // 余行清除上界并账空态引导（07 §4.1 空转写态注）：瞬时行占位后引导旧位
      // 行（含未被覆写的尾行）一并 EL 清，随后按新 durable 末重画引导（零块
      // 态引导恒随内容底重定位——瞬时行是过客不入块集，durable 末已推进）；
      // 上界 = 间隔行之上（间隔行不被写出恒素空）
      const clearEnd = Math.min(
        this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1,
        this.durableEndRow + Math.max(this.slotLineCount, this.guideRows) - 1,
      );
      for (let row = this.cursorRow; row <= clearEnd; row++) {
        this.emit((row > this.cursorRow ? cud(1) : '') + CR + EL_TO_EOL);
        this.cursorCol = -1;
      }
      if (clearEnd > this.cursorRow) this.cursorRow = clearEnd; // 行账同步（同 present D 段——引导重归位的相对定位依赖真值）
      if (this.emptyGuide !== null) {
        this.drawEmptyGuide(); // 引导重归位（新 durable 末——签名失配重画）
      } else {
        this.guideRows = 0;
        this.guideSig = '';
      }
      this.redrawFixed();
    });
  }

  /** 固定区网格更新（装配直呼——行级差分；几何变化时滚动区重设 + 差分基准失效） */
  setFixed(grid: CellGrid): void {
    this.withFrame(() => {
      if (grid.rows !== this.fixedHeight) {
        const oldRegionBottom = this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1;
        const newRegionBottom = this.rows - grid.rows - TRANSCRIPT_FIXED_GAP - 1;
        if (grid.rows < this.fixedHeight) {
          // 收缩残影擦除（fx2-C）：固定区钉屏底，新基行之上的旧行不再被新格
          // 覆写（差分只写新格行集）——残影滞屏并入新滚动区正文域冒充正文。
          // 逐行绝对 cup + SGR 复位 + EL 擦除（复位先行——旧行可携配色残留；
          // EL 禁空格填充同律）。行区间 = [新基行, 旧基行)（0 基、旧首行起）
          const firstStale = this.rows - this.fixedHeight;
          const lastStale = this.rows - grid.rows - 1;
          for (let row = firstStale; row <= lastStale; row++) {
            this.emit(cup(row, 0) + SGR_RESET + EL_TO_EOL);
            this.cursorCol = -1;
          }
        } else {
          // 增高支（R133 落码细则——07 §4.1 L219 主屏条 2026-12-05 批注；用户真机报
          // 「流式输出期间一行显示成两行」的修前形态：本支零写出）。固定区每增高 Δ 行，
          // 滚动区底部让出 Δ 行——这些行此刻可能带着 durable 正文。处置三步：
          // ① 按实际越界量推送：推送量 = max(0, durable 末行 − 新区底〔下限 0〕)——
          //    durable 末行的语义即「下一落笔行必须是区内空行」，故它就是越界判据；
          //    非满屏恒零推送（正文顶锚定流式下行，按增高量盲推会把顶部正文提前
          //    推入 scrollback），满屏时恰推被占行数。推送在重设 DECSTBM **之前**、于
          //    旧滚动区区底写 CR+LF（DECSTBM 区内换行——顶行入 scrollback；不用 CSI S
          //    ——codex scrollback.rs grow_viewport 同形）；durable 末行随推送量上移到
          //    新区底（由下方钳位收敛——推送量 = 末行 − 新区底，钳位结果与之等价），
          //    不钳到已占行（修前硬钳且零推送 = 后块首垫行覆写正文末行的吞行形）。旧区
          //    不足两行（区底 < 1）时推送量封顶 0——单行史 FullScreen 兜底在本件不可达
          //    （durableEndRow ≤ 区底由 writeLine / setFixed / retakeGeometry 的钳制
          //    与 repaint 归零共同维持）
          const push = Math.max(0, this.durableEndRow - Math.max(0, newRegionBottom));
          if (push > 0 && oldRegionBottom >= 1) {
            this.emit(cup(oldRegionBottom, 0));
            for (let i = 0; i < push; i++) this.emit(CR + LF);
            this.cursorCol = -1;
          }
          // ② 新间隔行显式擦除：推送只保证被占的 durable 行让位——流式槽残片（mutable，
          //    下一帧重写）可能恰落在间隔行上，而间隔行不在滚动区、不在固定区、不在
          //    D 段清除域（上界恒在间隔行之上）——间隔行素空不变量须在此主动恢复
          const gapRow = this.rows - grid.rows - TRANSCRIPT_FIXED_GAP;
          if (gapRow >= 0) {
            this.emit(cup(gapRow, 0) + SGR_RESET + EL_TO_EOL);
            this.cursorCol = -1;
          }
        }
        this.fixedHeight = grid.rows;
        this.applyScrollRegion();
        this.prevFixed = null; // 高度变化——差分基准失效全量重画
        this.slotTailCache = null; // 轨道 C：固定区高变——区底迁移、尾窗容量变，C 段缓存失效
        // durable 末行钳入新区（下限 0——畸形几何〔固定区高 = 行数 − 1〕下新区底为负，
        // 账不为负：缩回后续写自区顶起笔）。增高支推送后末行恰落到 max(0, 新区底)——
        // 与钳位结果等价；收缩支与零推送形由本钳位收账
        this.durableEndRow = Math.max(0, Math.min(this.durableEndRow, newRegionBottom));
        // 槽行账保留（R133 落码细则④）：在屏槽行仍在原位（收缩）或随推送量上移（增高），
        // 余行清除上界 = min(新区底, durable 末 + max(槽行数, 引导行数) − 1) 继续覆盖它们
        // ——修前此处无条件清零，紧随一帧的余行清除够不到旧槽尾（槽回缩后旧折行尾巴滞屏）
        // 空态引导账随几何重推（Phase 0 cr1 勘正——与 R133 ④ slotLineCount 不清零同律）：
        // 引导底行越过新区底时仅清空 guideSig（强制下帧 present 重评不短路），严禁清零
        // guideRows——否则 flush() 先 setFixed 后 present 时 D 段 prevBottomRow 丢失仍在
        // 滚动区内的上半截引导行，导致引导退场/容不下时旧引导残屏（D 段与 appendTransient
        // 的 clearEnd 均已按 newRegionBottom 截断，确保安全擦净区内残行）
        if (this.durableEndRow + this.guideRows - 1 > this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1) {
          this.guideSig = '';
        }
      }
      this.fixedGrid = grid;
      this.redrawFixed();
    });
  }

  /**
   * repaint（焦点切换）：清屏 + 行集全量重写（投影即真相——scrollback 旧内容
   * 不参与）。清屏走 REPAINT_PURGE_CLEAR（41 轮件 I）连 scrollback 一并清
   * ——重画 = 权威重建 ⇒ scrollback 镜像最新重建；start 首画不清（恒
   * CLEAR_SCREEN）。绝对位账重置为本帧 blocksOffset（全量重写后账尾 = 行集末块）。
   */
  repaint(blocks: readonly TranscriptBlock[], blocksOffset = 0): void {
    this.withFrame(() => {
      this.invalidateCursorState();
      this.writtenAbsolute = blocksOffset;
      this.slotLineCount = 0;
      this.frozenSlotLines = 0;
      this.frozenHeights = [];
      this.slotEpoch = null;
      this.releasedSlotLines = -1; // 释放账随权威重建置哨兵（下帧开账即全量——零重放动画）
      this.releaseBacklogSince = null; // 重建戳同清（旧戳会误触发龄门）
      this.durableEndRow = 0;
      this.guideRows = 0; // 空态引导账随清屏失效（emptyGuide 态位存续——present 按态重画）
      this.guideSig = '';
      this.prevFixed = null; // 差分基准随清屏失效（2026-09-17 收官批）：清屏抹掉屏上固定区而模型 grid 不变——基准不失效则同值 diff 零写出、屏恒空白（tmux e2e 抓获启动抹屏形：会话注册即 repaint 空 transcript + 调用方 renderFixed 同值 grid 再 diff；resize 同高度形同洞）
      this.emit(REPAINT_PURGE_CLEAR);
      this.cursorCol = -1;
      this.applyScrollRegion();
      this.present(blocks, blocksOffset);
    });
  }

  /** resize 编舞：几何重取 + 滚动区重设 + 全量重画（弃旧换新——宽字符 reflow 必失真）——scrollback 权威重建路（装配层 75ms 防抖后调用） */
  handleResize(blocks: readonly TranscriptBlock[], blocksOffset = 0): void {
    this.withFrame(() => {
      this.invalidateCursorState();
      const size = this.io.size();
      this.columns = size.columns;
      this.rows = size.rows;
      this.repaint(blocks, blocksOffset);
    });
  }

  /**
   * 几何收敛（R19 之一——resize 即刻重画固定区；TUI 对标 Codex 批 Wave 1b，
   * 07 §4.1 主屏条 2026-12-02 批注）：重取 io.size() 收敛 columns/rows + 滚动区
   * 重设（终端 resize 自身会复位 DECSTBM——即刻重设，后续正文写出才滚对区）
   * + durable 末行钳入新区（setFixed 几何收账守卫同式）+ 固定区差分基准失效
   * （**必须**——差分只比网格行内容：仅行数变时网格同值，基准不失效即零写出、
   * 固定区不落新位）。**不重建行集、不清屏**——scrollback 权威重建归 75ms 防抖
   * 后的 handleResize（对标来源同分工：tui/src/tui/screen_size.rs:21-30 Resize
   * 事件即取事件尺寸出帧、另排 TRANSCRIPT_REFLOW_DEBOUNCE 后一次后端复查）。
   * 调用方（装配层 resize 事件路）紧随 renderFixed 按新几何落固定区；流式槽宽
   * 随 columns 即时收敛（下帧 present 按新宽重算）。几何未变零写出（重复事件
   * / 复起核对同形）。旧行位残影不在即刻路擦除（终端 resize 对既有内容的处置
   * 因终端而异——增高自历史回拉与否不定），统一归权威重建 2J+3J 收敛。
   */
  retakeGeometry(): void {
    const size = this.io.size();
    if (size.columns === this.columns && size.rows === this.rows) return;
    this.withFrame(() => {
      this.invalidateCursorState();
      this.columns = size.columns;
      this.rows = size.rows;
      this.applyScrollRegion();
      this.prevFixed = null;
      // Phase 0 P0-D：下界钳 0（与 setFixed 同式），防极小屏缩行时 durableEndRow 落负行
      this.durableEndRow = Math.max(
        0,
        Math.min(this.durableEndRow, this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1),
      );
    });
  }

  /* ---------------- 内部编舞 ---------------- */

  /** 入帧缓冲（空串跳过——保证 frame.length === 0 严格表征本帧零内容写出） */
  private emit(chunk: string): void {
    if (chunk !== '') this.frame.push(chunk);
  }

  /** 终态光标可见判据：未装配固定区视作可见（启动首帧与无固定区测试形）；装配后随固定区声明 */
  private wantCursorVisible(): boolean {
    return this.fixedGrid === null ? true : this.fixedGrid.cursor !== null && this.fixedGrid.cursor.visible;
  }

  /**
   * 原子提交单帧（withFrame 最外层正常退出时调用）：
   * - 帧缓冲为空且终态光标显隐未变 → 零字节写出；
   * - 否则单次 io.write 包裹 `\x1b[?2026h\x1b[?25l` + 帧内容 +（可见时 `\x1b[?25h`）+ `\x1b[?2026l`。
   */
  private commitFrame(): void {
    const wantVisible = this.wantCursorVisible();
    if (this.frame.length === 0 && wantVisible === this.cursorVisible) {
      return;
    }
    // 仅显隐翻转且此前未进 redrawFixed（无 cup 在帧内）→ 由隐翻显补先定位再显示
    if (this.frame.length === 0 && wantVisible) {
      this.frame.push(cup(this.cursorRow, Math.max(0, this.cursorCol)));
    }
    const body = this.frame.join('');
    this.frame = [];
    const payload = `\x1b[?2026h\x1b[?25l${body}${wantVisible ? '\x1b[?25h' : ''}\x1b[?2026l`;
    try {
      this.io.write(payload);
    } catch (err) {
      this.invalidateCursorState();
      throw err;
    }
    this.cursorVisible = wantVisible;
  }

  /** 滚动区确立/重设（DECSTBM 规范行为是光标归 home——随后显式归位呈现不变式位）；间隔行不入滚动区 */
  private applyScrollRegion(): void {
    const bottom = Math.max(1, this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP);
    this.emit(setScrollRegion(bottom));
    this.emit(cup(this.rows - 1, 0));
    this.cursorRow = this.rows - 1;
    this.cursorCol = 0;
  }

  /**
   * 写一行（CR 起笔 + LF 推进）并维护 cursorRow；区底 LF 触滚——内容整体上移一格、durableEndRow 同步减一（账不漂移）。
   * 内嵌 LF 拆段逐行写（2026-09-20 TUI 混流修复）：调用方可能传入多行文本
   * 单串（如 notify 多行回执——doors 帮助形），单次 io.write 产 N 个物理行
   * 而账只 +1 即漂账——后续追加块从回执中段起笔覆写正文（tmux 实红在案）。
   * 拆段后物理行账与终端一致；raw 模式 LF 纯行进不回列，每段显式 CR 起笔。
   */
  private writeLine(text: string, opts?: { readonly noTrailingLf?: boolean }): boolean {
    const regionBottom = this.rows - this.fixedHeight - TRANSCRIPT_FIXED_GAP - 1;
    const cols = Math.max(1, this.columns);
    const segs = text.split('\n');
    let lastOmittedLf = false;
    for (let s = 0; s < segs.length; s++) {
      const line = segs[s]!;
      // 控制字节兜底（2026-09-20 TUI 修复组 1 批 F2；第五役 G7 扩 tab；2026-12-03
      // R121 翻档——07 篇 L219 writeLine 消毒律勘注：上注「tab 先展两空格」不再适用）：
      // 残余 C0/DEL 剥除——CR 落屏即回列覆写正文、其余 C0 终端误解执行；LF 已按段
      // 拆分入账、ESC 保留（appendTransient 调用方可携合法 SGR 配色序列——inline
      // 面落屏末道防线，构造位消毒后实践上恒空转）。tab **透传**交终端自身停靠
      //（codex history_cell/messages.rs:49 把 '\t' 视为允许的非控制字符原样写出
      // 同律）——宽度账四面统一到 8 列停靠：行宽经 ansiLineWidth 行 aware 计量，
      // 构造位折行引擎已按同一停靠位（startColumn 承接 gutter）预算行宽，终端展开
      // 与账一致、零 autowrap 漂账
      const clean = line.replace(/[\x00-\x08\x0b-\x1a\x1c-\x1f\x7f]/g, '');
      // 物理行数与恰满列判据（2026-12-03 Wave 2 第二轮冷读 N2——终端折行模拟单源）：
      // 逐字素按 autowrap 模拟（「行末剩 1 列 + 2 列宽字」整字下移，规范 L206「第二列
      // 不悬挂」；tab 按停靠位推进且不越右缘、不置 pending-wrap），取代线性除法 ceil(总宽/cols)——修前
      // 宽字 URL 在列缘早折时少计物理行、误判 lineWidth % cols === 0 跳过 EL 且续行
      // 预清少清一行，致第 3 行残影与 cursorRow 漂移；非越宽行与纯 ASCII 恰满列行均精确一致
      const { rows: physical, endsAtColumnEdge } = measureTerminalWrap(clean, cols);
      // 续行预清（2026-12-03 L206 落码注 / visual-r1-019，对标 codex insert_history.rs:301-308）：
      // 物理行数 > 1 的不预折（URL-only）行写入前，先对滚动区内将被终端软折覆盖的后续物理行
      // 执行 SavePosition → 逐续行 MoveDown + CR + Clear(UntilNewLine) → RestorePosition，
      // 消除前帧长行在续行残留的旧字符；越过 regionBottom 的续行由终端 autowrap 滚入全空新行。
      const contRows = Math.min(physical - 1, Math.max(0, regionBottom - this.cursorRow));
      if (contRows > 0) {
        let preClear = SAVE_CURSOR;
        for (let k = 0; k < contRows; k++) preClear += cud(1) + CR + EL_TO_EOL;
        preClear += RESTORE_CURSOR;
        this.emit(preClear);
        this.cursorCol = -1;
      }
      // 原位重写行尾清除（2026-12-03 L206 落码注——阻断 #2；N2 按模拟态判恰满列）：
      // 写出 clean 后补发 EL_TO_EOL，消除流式行内标记闭合、预览抑制、尾窗回抬致行收缩后的
      // 永久行尾残影。两类豁免：
      // ① clean 末尾已含 fillBg BCE 的 EL_TO_EOL + SGR_RESET（或 EL_TO_EOL）——不重复发素
      //   EL_TO_EOL，避免擦毁全宽背景色带；
      // ② 模拟末物理行恰写满全列（endsAtColumnEdge）——整行全部列已被覆写、无残影，且
      //   VT100 pending-wrap 态光标停在末列，此时发 EL 0 会擦除末列字符。
      const hasTrailingEl = clean.endsWith(EL_TO_EOL + SGR_RESET) || clean.endsWith(EL_TO_EOL);
      const eolClear = hasTrailingEl || endsAtColumnEdge ? '' : EL_TO_EOL;
      // Phase 0 P0-D：仅末段且实时物理末行落抵 regionBottom 时省略尾随 LF（不触滚、不留恒空行）
      const omitLf =
        opts?.noTrailingLf === true && s === segs.length - 1 && this.cursorRow + physical - 1 >= regionBottom;
      this.emit(CR + clean + eolClear + (omitLf ? '' : LF));
      this.cursorCol = -1;
      // 每物理行一步：区底内下移、触滚（终端 autowrap 越区底即滚——与 LF 触滚同效）
      // durableEndRow 同步减一（账不漂移）；省略尾随 LF 时少推进末行换行的 1 步（steps = physical - 1）
      const steps = omitLf ? physical - 1 : physical;
      for (let p = 0; p < steps; p++) {
        if (this.cursorRow < regionBottom) this.cursorRow++;
        else if (this.durableEndRow > 0) this.durableEndRow--; // 触滚：已写内容上移（B 段随后整账重赋、槽写路保持真值）
      }
      lastOmittedLf = omitLf;
    }
    return lastOmittedLf;
  }

  /** 光标归行（present 入口光标在固定区末行——CUU 相对定位即可达全屏任意行） */
  private gotoRow(row: number): void {
    const distance = this.cursorRow - row;
    if (distance > 0) {
      this.emit(cuu(distance));
      this.cursorCol = -1;
    } else if (distance < 0) {
      this.emit(cud(-distance));
      this.cursorCol = -1;
    }
    this.cursorRow = row;
  }

  /** 固定区差分重画 + 光标落位（编辑光标外显的物理位；五元短路防冗余 cup） */
  private redrawFixed(): void {
    // 几何失配守卫（2026-09-17 收官批；fx2-A 扩列维）：缩窗后、调用方
    // renderFixed 重建前，fixedGrid 仍是旧几何的陈货（行数可超新屏、列宽可
    // 超新屏）——写出即越屏废定位 + 闪烁，或超宽行交终端 autowrap 产未记账
    // 物理行（cursorRow 漂移族）；权威截断重建随后由 renderFixed 全量落
    //（onRepaint/handleResize 两路必跟）；toggles 路不跟但恒同几何不可达本
    // 守卫。失配即只归位不写
    if (this.fixedGrid !== null && (this.fixedGrid.rows > this.rows || this.fixedGrid.columns !== this.columns)) {
      this.emit(cup(this.rows - 1, 0));
      this.cursorRow = this.rows - 1;
      this.cursorCol = 0;
      return;
    }
    const wantVisible = this.wantCursorVisible();
    let targetRow = this.rows - 1;
    let targetCol = 0;
    if (this.fixedGrid !== null) {
      // baseRow 钳 0（畸形几何防御位——段总高 > 行数时固定区越屏顶，负行 cup
      // 是废字节；段优先级截断归装配层，此处只兜不产错位定位）
      const baseRow = Math.max(0, this.rows - this.fixedGrid.rows);
      const diff = renderFixedRegionDiff(this.prevFixed, this.fixedGrid, baseRow);
      if (diff !== '') {
        this.emit(diff);
        this.cursorCol = -1;
      }
      this.prevFixed = this.fixedGrid;
      // 光标声明位落位（EditorView 编辑位经 setCursor 声明）——绝对 CUP 且
      // 行账同步（gotoRow 相对定位数学依赖 cursorRow 真值）；无声明回退
      // 屏底行首（呈现不变式原样）
      const declared = this.fixedGrid.cursor;
      if (declared !== null) {
        targetRow = Math.min(baseRow + declared.row, this.rows - 1); // 越界声明防御钳屏底
        targetCol = declared.col;
      }
    }
    // 唯一零写出短路充要条件（五元联合：帧缓冲为空 ∧ diff 为空〔已隐含于帧空〕∧ 目标位与显隐态均未变）。
    // 不满足时（含正文有写、仅显隐翻转或 wantVisible === false 但位置变化）均写 cup 并同步行列账，
    // 维持 gotoRow 相对定位不变式及「先定位后显示」物理序。
    if (
      this.frame.length === 0 &&
      targetRow === this.cursorRow &&
      targetCol === this.cursorCol &&
      wantVisible === this.cursorVisible
    ) {
      return;
    }
    this.emit(cup(targetRow, targetCol));
    this.cursorRow = targetRow;
    this.cursorCol = targetCol;
  }

  /** 槽行直写（含帧字节计量——冻结段与换装段共用；透传 noTrailingLf 并返回末段是否省略尾随 LF） */
  private writeSlotLine(text: string, opts?: { readonly noTrailingLf?: boolean }): boolean {
    this.slotFrameBytes += text.length;
    return this.writeLine(text, opts);
  }
}
