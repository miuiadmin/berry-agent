/**
 * 编辑器高度帽（07 §4.1 R3 批 10j——呈现高度上限 + 迟滞带；2026-10-08 TUI
 * 对标 Codex 五件批 A+B——呈现最小高 3 与上下空行垫；2026-12-03 屏幕模型 B4
 * ——R69 双模式帽公式 `editorHeightCapForMode`，07 篇 L211 翻档注）。
 *
 * 两顶帽分立（勿混）：
 * - `editorHeightCap(rows)` = `max(5, floor(视口行数 × 0.3))`：inline 主屏**现行**喂给
 *   `EditorView` 的呈现帽（backend 构造期 / resize / 复起三处现值计算）。它是固定区
 *   牺牲梯能咬合的有限界——梯「收缩至内容高」取帽内值（sweep23-件1）。帽辖**内容
 *   呈现高**，上下空行垫（EDITOR_PAD_ROWS）在帽外叠加；最小高 3 < 帽下界 5 恒不冲突。
 * - `editorHeightCapForMode(rows, mode)`：R69 规范目标态的声明帽（设计稿 §5.2 R-g /
 *   §6.1 / §9.1）——owned 取 Codex `composer_height_limit` 对偶、inline 返 `Infinity`
 *   （无显式帽）。`'inline'` 支在本批只作 `SurfaceOptions` 契约值与单测锁定，**未**喂回
 *   inline 主屏：规范前提「仅受固定区牺牲梯钳制」在现行 `allocateFixedBudget` 不成立
 *   ——梯把编辑器内容行当硬地板（低段全让后不再下压），无显式帽会让固定区超屏
 *   （sweep23-件1 回归锁即红），且 fx2-E 帽随动锁与 host `tui-entry` 帽自适应锁均以
 *   30% 值为锚；翻档前置 = 梯末位硬夹（规范先行）+ 三锁逐条对齐（其一在 host 面）。
 *
 * 超帽内容编辑器内部滚动（视口夹取自愈 + 滚动指示——指示形按 `maxHeight` 在场
 * 与否分档，见 EditorView）。
 * 迟滞带 ±1 行：增长即时跟手；缩帽须内容降 2 行才缩——防删一字合一行的
 * 高度抖动（高度变化经主屏固定区高度账钳制重画，抖动即整屏重排闪）。
 */

/** 编辑器高度帽模式（与屏幕驱动模式一一对应） */
export type EditorHeightCapMode = 'inline' | 'owned';

/** 呈现最小高（五件批 A+B——内容不足 3 行铺空行至 3：空稿视觉块体量化，codex composer 同构；空行是呈现垫非内容行——光标算术/折叠映射/输入历史/粘贴标记零扩） */
export const MIN_PRESENTED_LINES = 3;

/** 上下空行垫行数（各 1 共 2——五件批 A+B：Renderable 量高 +2，与上方任务状态行/下方面板族的视觉呼吸垫；帽外叠加、计入固定区预算） */
export const EDITOR_PAD_ROWS = 2;

/**
 * inline 主屏现行呈现帽（rows = 终端视口行数；生产装配位注入已撤〔第六轮批，
 * maxVisibleLines 选项留测试固定帽〕）——与 R69 声明帽分立，见件头注。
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
 * - `'inline'`：`Infinity`——无显式帽，规范目标态仅受固定区牺牲梯钳制（codex
 *   chat_composer/footer_state.rs:304-319 内联形 `max_height` 缺席 → `u16::MAX`）；
 *   本批落地边界见件头注。
 * 负数与零入参先 `floor` 后钳 0（极小终端边界：负 rows 与零 rows 归 0）；非有限入参
 * （`NaN` / `Infinity`）原样透出——下游 `finiteCap` / `EditorView.setMaxHeight` 一律把
 * 非有限值视同缺席（无帽），无行为影响。
 */
export function editorHeightCapForMode(rows: number, mode: EditorHeightCapMode): number {
  if (mode === 'inline') return Infinity;
  const safeRows = Math.max(0, Math.floor(rows));
  return Math.min(safeRows, Math.max(8, Math.floor((safeRows * 2) / 3)));
}

/**
 * 呈现行数决策（迟滞带核心）：内容行数 ≥ 上次呈现行数 → 即时跟随（夹帽）；
 * 恰降 1 行且上次仍在帽内 → 保持上次（迟滞保持，空白行垫底）；降 ≥ 2 行 →
 * 跟随缩。全分支呈现最小高钳底、帽辖上限收口（五件批 A+B——内容不足 3 行
 * 铺空行至 3；最小高 3 < 帽下界 5 恒不冲突——帽 < 3 退化形〔测试固定帽〕帽
 * 辖优先：page 步幅与帽同源，帽语义不动是承重旧不变式）。minLines 可选参
 * （缺省规范值 3）：底铬瞬时输入行（viewer 导出/搜索行——单行形设计锁）
 * 传 1 回归旧几何——A+B 呈现策略辖主 composer 不辖底铬。
 * 纯函数——上次呈现行数由视图持有回传，决策零隐藏态。
 */
export function presentedLineCount(
  totalRows: number,
  cap: number,
  lastShown: number,
  minLines: number = MIN_PRESENTED_LINES,
): number {
  const target = Math.min(totalRows, cap);
  let shown = target; // 增长 / 持平——即时
  if (totalRows < lastShown && lastShown <= cap && lastShown - totalRows === 1) {
    shown = lastShown; // 迟滞带内保持
  } // 其余缩形——降 2 行及以上跟随缩
  return Math.min(cap, Math.max(minLines, shown)); // 最小高钳底（minLines 可选参）+ 帽辖上限
}
