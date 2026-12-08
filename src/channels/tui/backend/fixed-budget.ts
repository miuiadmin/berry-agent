/**
 * 固定区段优先级截断（07 §4.1 挂账解挂批 C②）——量高分配纯函数单源。
 *
 * 极小终端形（固定区各段量高总和 > 视口行数）依规范牺牲步序截断：
 * - 截断目标：固定区总高 ≤ 视口 - 1（正文滚动区至少 1 行）；
 * - 编辑器收缩制度位先行（2026-10-08 TUI 对标 Codex 五件批 A+B 语义收窄的
 *   态判定形）：进入截断态即先收编辑器至内容高（弃上下垫与呈现最小高铺垫
 *   ——**饰高最先行让**；下限 = max(EDITOR_MIN_HEIGHT, 内容高)，空稿形即 1
 *   ——V-0 注③ 框退役后框线零占位，composer 形下限即 1 不变）。序位定谳据：
 *   若编辑器收缩滞留梯内后段（旧序形），中间 sum 按量高原值（含垫与铺垫）
 *   虚高，梯先噬低段〔工具/todo/状态行2〕整段而编辑器终态仍收至内容高——
 *   空垫噬内容段，违「不噬内容行」与低段先让的优先级精神；故「预算不足时
 *   收缩至内容高」是编辑器段的态判定制度位而非梯内先后步；
 * - 低段牺牲梯（制度位后依序逐级让位）：工具进度缩→隐 → todo 缩→隐（低段
 *   「先缩后隐」——缩 = 帽内行数再降、隐 = 整段缺席零高度）→ 状态行行2 隐
 *   （V-4 注⑪⑧ 垂直牺牲梯：环境栈先于对话本体让位，行1 仪表恒保底）
 *   → 补全弹层先缩后隐（梯末位——R44 段内子步：按余量收缩、余量不足 1 行才隐）；
 * - **牺牲梯末位硬夹**（R69 inline 钳制承载面——2026-12-03 07 篇 L211 落码勘正
 *   → 勘正 → 再勘正三注合读）：各段让位悉数落定后仍越预算时，编辑器实得高 =
 *   `min(制度位后的编辑器高, max(1, 剩余预算行))`（剩余预算行 = 预算 − 其余段
 *   实占和）。**只下不上**：梯后有余量时编辑器不抬回制度位值、垫不回补，余量
 *   归转录区；状态行仪表行（行 1）恒保底序先于本夹。inline 无显式帽（
 *   `editorHeightCapForMode(rows, 'inline')` 返 `Infinity`）的钳制即由本夹兑现，
 *   owned 同律（`maxTotalRows` 即剩余预算上界）。被夹（实得高 < 内容行数）即
 *   进编辑器内部滚动与右内衬指示；实得高 = 内容行数只吃垫、不夹；
 * - overlay / input-ask 恒满高不截（模态栈与应答行是交互承诺面——残余溢出归
 *   MainScreen baseRow 钳 0 兜底）。
 *
 * 补全弹层档序（07 篇 L211 八勘①改读）：弹层仍**后于**工具／todo／状态行行 2
 * 让位，但**编辑器保底槽之外的内容行先于弹层缩让**——弹层段内「先缩后隐」的
 * 余量按编辑器保底槽取式（七勘①）：余量 = 预算 − 其余段实占 −
 * `min(内容行数, EDITOR_RESERVE_ROWS)`（与恒满高族帽式同式）；弹层只在编辑器
 * 保底槽之外别无余量时才缩、余量不足 1 行才隐，隐后编辑器再取全部余量；保底槽
 * 之下才是编辑器末位硬夹。弹层缩后编辑器取其余量 = 不回补垫、上界为制度位后的
 * 内容行数。**末位让位段只辖计算步序、不辖优先级**（原「梯内最后让位」表述退役
 * ——30% 帽退役后长稿在小屏令弹层整隐、基线帽下恒在，即旧取式按编辑器制度位
 * 〔全稿内容高〕取余量所致）。
 *
 * **回搜行计入内容行数**（九勘①②）：「内容行数」= 帽内视觉行数 + 回搜行，经
 * `EditorView.contentRows()` 一处供数——制度位下界、夹态判据、保底槽（恒满高族
 * 帽式与弹层余量式随之）三处同取；回搜行在场（`editorSearchRows` = 1）时末位
 * 硬夹下界取 2（恒保段占满预算的极端形下也保内容视口至少 1 行——回搜行在视图层
 * 恒画并占 1 行）。本件只认「内容行数」与「回搜行数」两个输入，不识搜索态机。
 *
 * **夹高迟滞**（R69 勘正④）：夹态下预算恰增 1 行保持原夹高、增 2 行及以上
 * 即跟、预算减即落新剩余预算行（不变式「固定区总高 ≤ 视口 − 1」不受迟滞
 * 让位）。跨帧态由编排层持有——本件保持纯函数：上帧夹高作输入
 * （`prevClampHeight`，缺席 = 上帧非夹态）、本帧是否夹态作输出
 * （`editorClamped`），退出夹态即由编排层清账；**稿整替即清账**（七勘②／八勘③／十勘
 * ——整替世代计 `setText` 与快照恢复类〔undo／redo、草稿快照恢复 `restoreDraft`〕、
 * 增量路与提交清稿 / 历史召回 / 回搜预览还原不计）亦归编排层
 * （renderFixed 见世代变即清，本件无感）。
 *
 * 本件纯函数零副作用零 IO——量高输入 / 分配输出，接线与生效锚（段高重算
 * 既有路 + repaint/resize 全量重画同收敛）归装配层 renderFixed。
 */

/** 输入框（编辑器）截断下限：内容 1 行——V-0 注③ 框退役（框线零占位）后「内容最小高」的落码定值；五件批 A+B 语义收窄后即空稿形（内容 1）的收缩目标 */
export const EDITOR_MIN_HEIGHT = 1;

/**
 * 编辑器保底槽行数（R69 恒满高族视口帽与弹层余量的预留口径——07 篇 L211 勘正② /
 * 再勘正② / 七勘①；`layoutFixed` 帽式与本件弹层步同引、不双写）：
 * `min(内容行数, 本值)`——稿区 `Min(3)` 同义（codex chat_composer/composer_layout.rs:
 * 138-148「Preserve the draft first, then its footer, and use remaining space」）。
 * 与 height-cap `MIN_PRESENTED_LINES`（2026-12-09 Phase 0 P0-G 后为 1）**各计、不互引**（九勘④）：内容行数自九勘①
 * 起含回搜行——回搜态下保底槽的 3 = 回搜行 1 + 正文 2，呈现最小高 1 仍只铺正文
 * （`presentedLineCount` 不计回搜行）——两数各计、不互引。
 */
export const EDITOR_RESERVE_ROWS = 3;

/**
 * 截断预算（视口 - 1——正文滚动区至少 1 行；视口 1 行形下限兜 1）单源。
 * 装配层 overlay 视口帽（fx2-B）与本件分配梯共用同一预算算术——两处
 * 各自内联会漂（帽按旧预算放宽 = 固定区又可超高）。
 *
 * B4 扩展可选 `maxTotalRows`（owned 底部区上限夹紧——设计稿 §2.5-1）：
 * 缺席或非有限值维持 `Math.max(1, viewportRows - 1)` 零变；在场时将总预算
 * 进一步夹至 `Math.max(1, Math.min(base, Math.floor(maxTotalRows)))`。
 */
export function fixedBudgetRows(viewportRows: number, maxTotalRows?: number): number {
  const base = Math.max(1, viewportRows - 1);
  if (maxTotalRows === undefined || !Number.isFinite(maxTotalRows)) return base;
  return Math.max(1, Math.min(base, Math.floor(maxTotalRows)));
}

/** 恒满高族视口帽输入（`overlayCapRows`——四项全取编排层量高原值） */
export interface OverlayCapInput {
  /** 截断预算行（`fixedBudgetRows` 产物——owned 已夹帽） */
  readonly budgetRows: number;
  /** 状态行想占行数（1-2） */
  readonly statusWanted: number;
  /** ask 提示行行数（1 / 0） */
  readonly askRows: number;
  /** 编辑器帽内内容行数（含回搜行——九勘①；编辑器被 Inline 视图替换时供 0） */
  readonly editorContentRows: number;
}

/**
 * 恒满高族视口帽（R69 四勘帽式**单源**——07 篇 L211 勘正② / 再勘正② / 四勘合读；
 * 屏幕模型 B6 首轮冷读清偿 F2：inline `layoutFixed` 与 owned `layoutOwnedFixed` 两分支
 * 共用本函数、不得各写一份）：
 * `max(0, 预算行 − 状态行想占高 − ask 行 − 编辑器保底槽)`——恒满高族（select / confirm /
 * 审批 overlay 等占焦模态面板）先按帽取满高、编辑器让位；编辑器保底槽 =
 * `min(内容行数, EDITOR_RESERVE_ROWS)`（稿区 `Min(3)` 同义；内容行数含回搜行——九勘①）；
 * 任务状态行 / 排队预览 / JobPanel 是让位腿（L219 2026-09-30 UX 五问题批注「同级低段、
 * 先缩后隐」），**不入帽式预留**——腿的占行判定式（内容地板）与让位序另归调用方。
 */
export function overlayCapRows(input: OverlayCapInput): number {
  const reserve = Math.min(input.editorContentRows, EDITOR_RESERVE_ROWS);
  return Math.max(0, input.budgetRows - input.statusWanted - input.askRows - reserve);
}

/** 截断预算内的段量高输入（各段 measure 原值——分配前无预收窄） */
export interface FixedBudgetInput {
  /** 视口总行数（截断预算 = 视口 - 1） */
  readonly viewportRows: number;
  /**
   * 可选总预算上限（owned 底部区上限夹紧——设计稿 §2.5-1 / B4）：
   * 缺席维持 `viewportRows - 1` 现状零变；与 `allocateFixedBudget` 第二参同义，
   * 两者同传时取较紧者。
   */
  readonly maxTotalRows?: number;
  /** overlay 段合计量高（模态栈各层量高之和——恒满高不截） */
  readonly overlay: number;
  /** input-ask 提示行量高（在场恒 1——恒保不截） */
  readonly ask: number;
  /** 补全弹层量高（不可见恒 0） */
  readonly popup: number;
  /** 输入框（编辑器）量高（measure 原值——含帽钳呈现高与上下空行垫） */
  readonly editor: number;
  /**
   * 输入框帽内内容行数（**帽内视觉行数 + 回搜行**——九勘①单源：经 `EditorView.contentRows()`
   * 一处供数，制度位下界 / 夹态判据 / 保底槽三处同取；无垫——五件批 A+B 梯收缩目标：
   * 预算不足时 editor 收缩至 max(EDITOR_MIN_HEIGHT, 内容高)，弃垫与最小高铺
   * 垫不噬内容行。sweep23-件1：超帽内容不可呈现（编辑器内部滚动）——供数须
   * 夹帽，裸值令垫行借内容地板地位永不退让、固定区超屏。inline 无显式帽
   * （R69）下帽 = Infinity，本值即裸视觉行数（+ 回搜行）——末位硬夹的夹态判据
   * （实得高 < 本值即夹态）。
   */
  readonly editorContent: number;
  /**
   * 回搜行数（0 / 1——回搜态在场即 1；九勘②）：只作末位硬夹下界取 2 的判据位
   * （回搜行在场 → 下界 = 1 + 本值，恒保段占满预算的极端形下也保内容视口至少
   * 1 行）；内容行数本身已经 `editorContent` 单源（含回搜行），本键不参与余量与
   * 保底槽算术。缺席 = 0（无回搜行）。
   */
  readonly editorSearchRows?: number;
  /** todo 面板量高 */
  readonly todo: number;
  /** 工具进度面板量高 */
  readonly tool: number;
  /**
   * 状态行想占行数（V-4 注⑪⑧ 笔3——三行栈量高原值：仪表行恒 1 + 环境行
   * 数据在场 1，即 1-2；无 footer 旧形恒 1）。行1 恒保底（截断钳 ≥1），
   * 行2 属垂直牺牲梯可让（todo 隐后隐去）。
   */
  readonly statusWanted: number;
  /**
   * 上帧编辑器夹高（R69 夹高迟滞——跨帧态输入，编排层持有）：缺席 = 上帧非
   * 夹态（本帧无迟滞让位）；在场 = 上帧实得高且上帧为夹态。只在夹态生效：
   * 本帧余量恰比该值多 1 行时保持该值，其余情形一律按新剩余预算行落位。
   * 稿整替即清账（七勘②）归编排层——整替世代（`setText` 与快照恢复类：undo／redo、
   * 草稿快照恢复 `restoreDraft`——十勘）变即不传本键，本件无感。
   */
  readonly prevClampHeight?: number;
  /**
   * `?` 速查覆盖层想占行数（R158——07 篇 L245 3d 规范先行，设计稿 §5.2 R-e above 槽位
   * `shortcuts` 段；不可见恒 0）：**只吃梯后余量**——各段让位落定后仍有剩余预算行才取高，
   * 不挤任何既有段（编辑器制度位 / 恒保段 / 低段让位序一并不受其影响），无余量即整段隐去。
   */
  readonly shortcuts?: number;
}

/** 截断后的段量高分配（status 钳 1-2——行1 恒保底，行2 极小终端让位） */
export interface FixedBudget {
  readonly overlay: number;
  readonly ask: number;
  readonly popup: number;
  readonly editor: number;
  readonly todo: number;
  readonly tool: number;
  /** 状态行高（1-2：行1 仪表恒 1 + 行2 环境——极小终端让位可 1） */
  readonly status: number;
  /**
   * `?` 速查覆盖层实得高（0 = 不在场或无余量——R158）：`min(想占, max(0, 预算 − 其余段实占和))`。
   */
  readonly shortcuts: number;
  /** 分配后固定区总高（= 各段和〔含速查〕；恒保段占满预算的极端形下可仍超预算——兜底归 baseRow 钳 0） */
  readonly total: number;
  /**
   * 本帧编辑器是否夹态（实得高 < 内容行数——进内部滚动与右内衬 `↑`／`↓`）：
   * 编排层据此持有 / 清跨帧夹高（true → 存 `editor` 为下帧 `prevClampHeight`；
   * false → 清）。零截断与「只吃垫」档恒 false。
   */
  readonly editorClamped: boolean;
}

/**
 * 依优先级序分配固定区段量高：预算充足恒等直通（零截断零扰动）；超预算
 * 先收编辑器至内容高（制度位——弃垫与最小高铺垫，下限 1 不变）再逐级
 * 牺牲（每步仅在仍超预算时执行）——工具进度缩 1 → 工具进度隐 → todo
 * 缩 1 → todo 隐 → 状态行行2 隐（V-4 注⑪⑧ 垂直牺牲梯——仪表行恒保底）
 * → 补全弹层按编辑器保底槽取余量缩 / 隐（七勘①）→ **编辑器末位硬夹**
 * （只下不上 + 夹高迟滞 + 回搜行在场下界 2）。
 */
export function allocateFixedBudget(input: FixedBudgetInput, maxTotalRows?: number): FixedBudget {
  // 截断目标：总高 ≤ 视口 - 1（正文滚动区至少 1 行；owned 传入 maxTotalRows 时再夹紧）
  const effectiveMax =
    maxTotalRows !== undefined && input.maxTotalRows !== undefined
      ? Math.min(maxTotalRows, input.maxTotalRows)
      : (maxTotalRows ?? input.maxTotalRows);
  const budget = fixedBudgetRows(input.viewportRows, effectiveMax);
  let { overlay, ask, popup, editor, todo, tool } = input;
  // 状态行 1-2（想占行数钳制：仪表行恒保底 1、环境行至多 1）
  let status = Math.max(1, Math.min(input.statusWanted, 2));
  const sum = (): number => overlay + ask + popup + editor + todo + tool + status;
  // 其余段实占和（不含弹层与编辑器——低段让位后逐读；弹层余量式与末位硬夹共用）
  const othersOf = (): number => overlay + ask + todo + tool + status;
  let editorClamped = false;
  if (sum() > budget) {
    // 编辑器收缩制度位（五件批 A+B——态判定先于低段牺牲梯）：进入截断态即
    // 弃上下垫与呈现最小高铺垫、收缩至帽内内容高（editorContent 夹帽供数——
    // sweep23-件1 口径：长稿形收缩到帽值非裸值；下限 = 内容 1 行——空稿形
    // 即 1，到下限恒不再下压。挖 24 勘正：原句「裸内容高」系 18bb067 旧词
    // 漏迁）。饰高先行让位防梯贪心错位：中间 sum 按量高
    // 原值虚高会把低段整段隐去而编辑器终态仍收至内容高——空垫噬内容段
    editor = Math.min(editor, Math.max(EDITOR_MIN_HEIGHT, input.editorContent));
    // 低段「先缩后隐」之一：工具进度面板（低段中之最低——瞬时活动面）
    if (sum() > budget) tool = Math.min(tool, 1); // 缩：帽内行数再降至 1
    if (sum() > budget) tool = 0; // 隐：整段缺席零高度
    // 低段「先缩后隐」之二：todo 面板
    if (sum() > budget) todo = Math.min(todo, 1);
    if (sum() > budget) todo = 0;
    // 状态行行2 隐（V-4 注⑪⑧ 垂直牺牲梯档位——todo 隐后：环境栈属辅助信息，
    // 先于对话本体让位；行1 仪表栈 + 尾注恒保底不截）
    if (sum() > budget) status = Math.min(status, 1);
    // 补全弹层段内「先缩后隐」子步（R44——2026-12-03 TUI 对标 Codex 批 3a，07 篇
    // L416 R29 批注对端）：梯位不动，隐之前先按余量收缩（弹层各形自带紧凑降级——
    // @ 定高全件按 picker_areas 让铬饰、$ 形收条目行、/ 形按条目行量高），余量
    // 不足 1 行才整段隐（原一刀归 0 形自此只在余量 ≤ 0 时发生）。
    // 余量按编辑器保底槽取式（R69 七勘①——07 篇 L211 八勘①改读）：余量 = 预算 −
    // 其余段实占 − min(内容行数, EDITOR_RESERVE_ROWS)——编辑器只按保底槽入账、
    // 不按制度位（全稿内容高）入账：保底槽之外的内容行先于弹层缩让（弹层只在
    // 保底槽之外别无余量时才缩、余量不足 1 行才隐）；修前按制度位取余量令 10 行稿
    // 配 4 行弹层在 12 / 11 行屏弹层整隐（基线 30% 帽下恒在）。保底槽含回搜行
    // （九勘①——editorContent 已含），短稿 + 回搜 + 弹层形下弹层不多占、编辑器实得
    // 行不被回搜行吃光
    if (sum() > budget && popup > 0) {
      const reserve = Math.min(input.editorContent, EDITOR_RESERVE_ROWS);
      const room = budget - othersOf() - reserve;
      popup = room >= 1 ? Math.min(popup, room) : 0;
    }
    // overlay / ask / status 行1 恒满高：残余溢出如实返回（兜底归 baseRow 钳 0）。
    // 编辑器末位硬夹（R69——各段让位落定后仍越预算即夹至剩余预算行）：
    // 剩余预算行 = 预算 − 其余段实占和，下界 1（恒保段占满预算的极端形下编辑器
    // 仍保 1 行、总高如实越预算）；回搜行在场时下界取 2（九勘②——回搜行在视图层
    // 恒画并占 1 行，下界 1 会令内容视口 0 行、光标越 region）。只下不上——
    // min(制度位后的编辑器高, 余量) 梯后有余量时不抬回、垫不回补，余量归转录区
    const others = othersOf() + popup;
    const remaining = Math.max(EDITOR_MIN_HEIGHT + (input.editorSearchRows ?? 0), budget - others);
    let clampedTo = Math.min(editor, remaining);
    // 夹高迟滞：上帧夹态且本帧余量恰比原夹高多 1 行——保持原夹高（防整块重排
    // 抖动）；余量减 / 持平 / 增 2 行及以上一律按余量落位。保持只在「保持仍是
    // 夹态」时成立：余量已达内容行（全稿可容）不迟滞让位，随即退出夹态
    const prev = input.prevClampHeight;
    if (prev !== undefined && clampedTo > prev && clampedTo < input.editorContent && remaining === prev + 1) {
      // 保持值以本帧制度位为地板（十一勘——迟滞保持不破制度位）：①回搜行在场时下界
      // 1 + 回搜行数（九勘②）是绝对下界——上帧夹 1、开回搜后余量取下界 2，保持不得
      // 压回 1（修前保持赋值落在下界取值之后，极小屏下屏面只剩回搜行、正文不可见）；
      // ②弹层在场时保底槽 min(内容行数, EDITOR_RESERVE_ROWS)（七勘①）优先于保持——
      // 弹层按保底槽缩后编辑器取其余量，保持把它压回旧值即保底槽落空、让出的行空归
      // 转录区。无弹层时保持律照旧（下界本就不破——余量取值已含下界）
      const floor = EDITOR_MIN_HEIGHT + (input.editorSearchRows ?? 0);
      clampedTo =
        popup > 0 ? Math.max(prev, floor, Math.min(input.editorContent, EDITOR_RESERVE_ROWS)) : Math.max(prev, floor);
    }
    editor = clampedTo;
    // 夹态判据：实得高 < 内容行数（只吃垫——实得高 = 内容行数——不夹）
    editorClamped = editor < input.editorContent;
  }
  // `?` 速查覆盖层（R158）：只吃梯后余量——不在 `sum()` 内（速查想占高再大也不触发截断态），
  // 余量 = 预算 − 其余段实占和；恒保段占满预算的极端形下余量为负即隐去。不变式
  // 「固定区总高 ≤ 预算」不受影响（余量本就是预算内未被占的行）
  const shortcuts = Math.max(0, Math.min(input.shortcuts ?? 0, budget - sum()));
  return { overlay, ask, popup, editor, todo, tool, status, shortcuts, total: sum() + shortcuts, editorClamped };
}
