/**
 * 粘贴标记化（07 §4.1 R3 批 10j——大粘贴不撑爆编辑器布局与高度帽）。
 *
 * 超阈粘贴不整段入框，改插粘贴标记**原子字素段**：`[paste #N +L lines]` 单行
 * 标记——光标 / 删除按整段算术（标记行上的删除 = 删整行 + 注销登记；字素级
 * 左右移把标记行视作单字素）、undo 单步整段、**提交时展开回正文**（编辑器内
 * 只呈现标记行）。阈内小粘贴维持整段入框。
 *
 * 阈值 = 双判据取或（07 §4.1 L211 R18 翻档——2026-12-02 TUI 对标 Codex 批）：
 * **超过 PASTE_MARKER_THRESHOLD 行**（R3 批 10j 定值 20）**或超过
 * PASTE_MARKER_CHAR_THRESHOLD 码点**（1000）即标记化。原单判据（仅按行数）
 * 下长单行粘贴永不折叠是覆盖缺口——对标来源 codex tui/src/bottom_pane/
 * chat_composer.rs:498（LARGE_PASTE_CHAR_THRESHOLD = 1000，按 chars().count()
 * 即码点计）与 bottom_pane/chat_composer/paste_input.rs:255-262（超阈插占位
 * 元素、全文存 pending_pastes 提交时展开）；标记形与四律（原子占位 / 提交
 * 展开 / undo 整段 / 光标整段算术）维持。
 *
 * 原子性判据 = 行文本 parse 命中 **且** 模型登记表命中该 id——用户手敲出
 * 同形文本不获原子性（不误伤普通文本行）。标记行显示宽 ~20 列，常规终端
 * 宽下自然不折（窄终端极端折行仅呈现层劈开，状态完好）。
 */

/** 标记化行数阈（07 §4.1 R3 批 10j 定值——超过此行数的粘贴走标记；R18 双判据之一） */
export const PASTE_MARKER_THRESHOLD = 20;

/**
 * 标记化字符数阈（07 §4.1 L211 R18 翻档——超过此码点数的粘贴走标记；双判据
 * 之二，覆盖长单行粘贴）。码点计数（代理对计 1）与编辑器提交帽同口径
 */
export const PASTE_MARKER_CHAR_THRESHOLD = 1000;

/** 标记文本形：`[paste #N +L lines]`（N = 登记序号、L = 原文行数） */
export function pasteMarkerText(id: number, lineCount: number): string {
  return `[paste #${id} +${lineCount} lines]`;
}

/** 标记行解析体 */
export interface ParsedPasteMarker {
  readonly id: number;
  readonly lineCount: number;
}

/** 行文本 → 标记解析（严格形对拍——非标记形 null） */
export function parsePasteMarker(line: string): ParsedPasteMarker | null {
  const match = /^\[paste #(\d+) \+(\d+) lines\]$/.exec(line);
  if (match === null) return null;
  return { id: Number(match[1]), lineCount: Number(match[2]) };
}

/**
 * 阈判定（R18 双判据取或——行数 > 行阈 **或** 码点数 > 字符阈即走标记化）。
 * 字符判：码元长 ≤ 阈时码点数必 ≤ 阈（免展开），仅越阈带内精确计数
 */
export function shouldMarkerize(text: string): boolean {
  if (text.split('\n').length > PASTE_MARKER_THRESHOLD) return true;
  if (text.length <= PASTE_MARKER_CHAR_THRESHOLD) return false;
  return [...text].length > PASTE_MARKER_CHAR_THRESHOLD;
}

/** 登记表下一序号（max + 1——从状态推导无独立计数器，undo 快照恢复不重号错乱） */
export function nextMarkerId(markers: ReadonlyMap<number, string>): number {
  let max = 0;
  for (const id of markers.keys()) if (id > max) max = id;
  return max + 1;
}
