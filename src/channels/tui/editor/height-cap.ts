/**
 * 编辑器高度帽（07 §4.1 R3 批 10j——呈现高度上限 + 迟滞带；2026-10-08 TUI
 * 对标 Codex 五件批 A+B——上下空行垫；2026-12-03 屏幕模型 B4
 * ——R69 双模式帽公式 `editorHeightCapForMode`，07 篇 L211 翻档注；2026-12-03
 * R69 落码批——inline 主屏喂回 `Infinity`；2026-12-08 Phase 0 P0-G——呈现最小高
 * 3→1 纠偏，对齐 Codex 3 行空框）。
 *
 * 两顶帽分立（勿混）：
 * - `editorHeightCap(rows)` = `max(5, floor(视口行数 × 0.3))`：R3 批 10j 的**遗留**
 *   30% 公式——R69 落码批起 inline 主屏零生产消费位（backend 四处调用位改喂
 *   `editorHeightCapForMode(rows, 'inline')`），仅因 `channels` 公开面转发
 *   （tui/index barrel「导出维持 SDK 公开面」）保留导出与公式值零变。
 * - `editorHeightCapForMode(rows, mode)`：R69 声明帽（设计稿 §5.2 R-g / §6.1 /
 *   §9.1）——owned 取 Codex `composer_height_limit` 对偶、inline 返 `Infinity`
 *   （无显式帽）。**inline 已喂回主屏**（R69 落码批——B4 时的前置缺口「梯把编辑器
 *   内容行当硬地板」已由固定区牺牲梯末位硬夹补齐：`allocateFixedBudget` 各段让位
 *   落定后编辑器再夹至剩余预算行、下限 1〔回搜行在场取 2——九勘②〕，长稿入小屏
 *   不再越屏）。inline 的钳制承载面 = 末位硬夹（fixed-budget.ts）而非帽；owned 接线
 *   （`SurfaceOptions.maxHeight` → `EditorView.setMaxHeight`）归 B6 另泳道。
 *
 * 保底槽与呈现最小高**非两面一数**（九勘④「两数各计、不互引」）：固定区梯的编辑器
 * 保底槽（`EDITOR_RESERVE_ROWS` = 3，fixed-budget.ts）独立维持；本件呈现最小高
 * 自 Phase 0 P0-G 起为 `MIN_PRESENTED_LINES` = 1（空稿总高 = 1 内容 + 2 上下垫
 * = 3 行，真对齐 Codex `Constraint::Min(3)`——`composer_layout.rs:130, 157-162`
 * 与空稿快照 `empty.snap:5-7`：上垫 1 + `› ` 内容 1 + 下垫 1；五件批误将
 * `Constraint::Min(3)` 双计为呈现 3 + 垫 2 = 5 行）。分配梯的「内容行数」自九勘①起
 * 含回搜行（`EditorView.contentRows()` = 帽内视觉行数 + 回搜行），回搜态下保底槽的
 * 3 = 回搜行 1 + 正文 2；本件呈现最小高仍只铺正文（`presentedLineCount` 不计回搜行，
 * 量高另加回搜行）。两数不互引。
 *
 * 超帽内容编辑器内部滚动（视口夹取自愈 + 右内衬列单列 dim `↑`／`↓` 指示——门 =
 * 上方 / 下方有隐藏行，owned 声明帽下与 inline 夹态同律、不系于帽是否在场，见
 * EditorView）。
 * 迟滞带 ±1 行：增长即时跟手；缩帽须内容降 2 行才缩——防删一字合一行的
 * 高度抖动（高度变化经主屏固定区高度账钳制重画，抖动即整屏重排闪）。**回到
 * minLines 即刻退出迟滞**（Phase 0 P0-G——`MIN_PRESENTED_LINES = 1` 下 2 行稿
 * 退格到 1 行若仍迟滞即永久锁死 2 行）；3→2 及以上维持 ±1 防抖。inline
 * 无帽态下本迟滞照旧（内容恰降 1 行保持原显）；夹高迟滞另归 fixed-budget.ts
 * （只在夹态生效）。
 */

/** 编辑器高度帽模式（与屏幕驱动模式一一对应） */
export type EditorHeightCapMode = 'inline' | 'owned';

/**
 * 呈现最小高（Phase 0 P0-G——07 篇 L211 2026-12-08 翻档勘正）：空稿呈现 1 行内容，
 * 叠 `EDITOR_PAD_ROWS = 2` 得总高 3 行 = Codex `Constraint::Min(3)`（`composer_layout.rs:
 * 130, 157-162` & `empty.snap:5-7`——上垫 1 + `› ` 内容 1 + 下垫 1）。2 行稿 4 行、
 * 3 行稿 5 行。`fixed-budget.ts` 的 `EDITOR_RESERVE_ROWS = 3` 独立维持（九勘④两数各计）。
 */
export const MIN_PRESENTED_LINES = 1;

/** 上下空行垫行数（各 1 共 2——五件批 A+B：Renderable 量高 +2，与上方任务状态行/下方面板族的视觉呼吸垫；帽外叠加、计入固定区预算） */
export const EDITOR_PAD_ROWS = 2;

/**
 * 遗留 30% 帽公式（rows = 终端视口行数）——R3 批 10j 原 inline 呈现帽；R69 落码批
 * 起 inline 主屏零生产消费位，保留导出仅为 `channels` 公开面转发零破（公式值
 * 零变）；见件头注。
 */
export function editorHeightCap(rows: number): number {
  return Math.max(5, Math.floor(rows * 0.3));
}

/**
 * R69 双模式声明帽（07 篇 L211 翻档注——帽比按驱动分模式）：
 * - `'owned'`：`min(rows, max(8, floor(rows × 2 / 3)))`——对齐 Codex
 *   `composer_height_limit`（tui/src/app/side_pane.rs:449-453：视口三分之二，短屏
 *   容得下时托底 8 行，恒不超过视口高）；既是 `SurfaceOptions.maxHeight` 的取值，
 *   也是 owned 固定区预算上限（`allocateFixedBudget` 的 `maxTotalRows`）。
 * - `'inline'`：`Infinity`——无显式帽（codex chat_composer/footer_state.rs:304-319
 *   内联形 `max_height` 缺席 → `u16::MAX`）；钳制承载面 = 固定区牺牲梯末位硬夹
 *   （fixed-budget.ts——R69 落码批已喂回 backend 四处调用位）。下游同式须对
 *   `Infinity` 体检：`presentedLineCount` / `contentRows` / render 决议高三处
 *   `min(·, cap)` 退化直通无 NaN；翻页步幅已与帽解耦（`Editor.pageSize` 取内容
 *   视口高、帽非有限退缺省）。
 * 负数与零入参先 `floor` 后钳 0（极小终端边界：负 rows 与零 rows 归 0）；非有限入参
 * （`NaN` / `Infinity`）原样透出——下游 `EditorView.setMaxHeight` 一律把非有限值
 * 视同缺席（无帽）。
 */
export function editorHeightCapForMode(rows: number, mode: EditorHeightCapMode): number {
  if (mode === 'inline') return Infinity;
  const safeRows = Math.max(0, Math.floor(rows));
  return Math.min(safeRows, Math.max(8, Math.floor((safeRows * 2) / 3)));
}

/**
 * 呈现行数决策（迟滞带核心）：内容行数 ≥ 上次呈现行数 → 即时跟随（夹帽）；
 * 恰降 1 行且上次仍在帽内且**当前内容行数大于 minLines** → 保持上次（迟滞保持，
 * 空白行垫底）；其余跟随缩。全分支呈现最小高钳底、帽辖上限收口。
 * 迟滞条件收紧 `totalRows > minLines`（Phase 0 P0-G 归底退出律——回到 minLines
 * 〔空稿 / 单行〕即刻退出迟滞回落至 minLines，`MIN_PRESENTED_LINES = 1` 下 2 行稿
 * 退格 / 清稿不永久锁死 2 行；3→2 及以上维持 ±1 防抖）。帽 = `Infinity`（inline
 * 无显式帽）时三处 `min(·, cap)` 与 `lastShown <= cap` 比较均退化直通——迟滞带在
 * 无帽态照旧生效。minLines 可选参（缺省规范值 1）：底铬瞬时输入行（viewer 导出/
 * 搜索行——单行形设计锁）传 1 回归旧几何。纯函数——上次呈现行数由视图持有回传，
 * 决策零隐藏态。
 */
export function presentedLineCount(
  totalRows: number,
  cap: number,
  lastShown: number,
  minLines: number = MIN_PRESENTED_LINES,
): number {
  const target = Math.min(totalRows, cap);
  let shown = target; // 增长 / 持平——即时
  if (totalRows > minLines && totalRows < lastShown && lastShown <= cap && lastShown - totalRows === 1) {
    shown = lastShown; // 迟滞带内保持（minLines 位即刻退出）
  } // 其余缩形——降 2 行及以上跟随缩
  return Math.min(cap, Math.max(minLines, shown)); // 最小高钳底（minLines 可选参）+ 帽辖上限
}
