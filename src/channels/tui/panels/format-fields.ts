/**
 * 字段卡排版共享纯函数（R87——2026-12-03 TUI 对标 Codex 批 3c 规范先行，07 篇
 * L293 `/status` 排版批注 + L245 `/usage` 同款一句；对标来源
 * `codex-rs/tui/src/status/format.rs:16-82` FieldFormatter）：
 *
 * - 2 空格缩进；`label:` 后补齐到本卡最长标签（标签列宽随本卡最长标签**现算**
 *   ——原 /status 固定 10 列、/usage 固定 8 列的两套常量自此退役）+ 2 空格；
 * - 值**不预折**——行集交 ScrollView 按词折，续行经 per-line 续行偏移对齐值列
 *   （L206 `ScrollView` per-line 续行偏移选项：`continuationIndent`）；
 * - 值列宽 ≤ 阈值（折宽 − 值列 < 4）时续行退回 2 空格外缩进（对标来源
 *   card.rs:967-972「At widths too small for the label column, use the outer indent」）；
 *   宽字素装不下的回退归 ScrollView（无续行重排）；
 * - 段头（`── 运行时 ──`——berry 副屏特色）与段间 1 空行由调用方以 section.head
 *   表达；env 三键行以「键名即标签」并入同排版（同一标签列）；
 * - `text` = 行集纯文本（`/status` 的 `c` 键复制——与 `/copy` 及转录卡同源）。
 *
 * 标签与续行前缀的 dim 着色归写出位（StatusViewer / UsageViewer 覆写 writeSlice
 * 按 fieldAt 元数据分段写）——本件只产行集与几何，宽度账走 engine stringWidth 单源。
 */
import { stringWidth } from '../../engine/index.js';

/** 字段行（label = 标签；value = 值——不预折；note = 注记尾段——同行 dim 尾段，如模型行括号段） */
export interface FieldRow {
  readonly label: string;
  readonly value: string;
  /** 注记尾段（R87 模型行括号段「（可用 N 档 · 思考 高）」dim——呈现语义归写出位；本件只记起点） */
  readonly note?: string;
}

/** 字段段（head = 段头行——可选；rows = 字段行） */
export interface FieldSection {
  readonly head?: string;
  readonly rows: readonly FieldRow[];
}

/** 字段行几何（写出位标签 dim 消费：labelEnd = 标签 span 的 UTF-16 终点；valueCol = 值列显示列） */
export interface FieldGeometry {
  readonly labelEnd: number;
  readonly valueCol: number;
  /** 注记尾段起点（行内 UTF-16 下标——dim 尾段；undefined = 无注记） */
  readonly noteStart?: number;
}

/** 排版产物 */
export interface FormattedFields {
  /** 行集（段头 / 空行 / 字段行——值不预折） */
  readonly lines: string[];
  /** per-line 续行偏移 provider（直通 ScrollView continuationIndent） */
  readonly continuationIndent: (line: number, foldWidth: number) => number;
  /** 字段行元数据（行下标 → 几何；非字段行 undefined） */
  readonly fieldAt: (line: number) => FieldGeometry | undefined;
  /** 行集纯文本（复制用） */
  readonly text: string;
}

/** 字段缩进（对标来源 FieldFormatter.INDENT） */
export const FIELD_INDENT = '  ';
/** 标签后最小分隔（冒号后空格数——对标来源 `buf.push(':')` + padding 2） */
const FIELD_LABEL_GAP = 2;
/** 续行退回外缩进的阈值：值列可用宽 < 4 列即退（2 空格外缩进不溢出） */
const FIELD_VALUE_MIN_COLS = 4;
/** 退回的外缩进（列） */
export const FIELD_FALLBACK_INDENT = 2;

/** 显示宽（engine stringWidth 单源——标签族与 env 键名的宽度账） */
const displayWidth = stringWidth;

/**
 * 字段卡排版：标签列宽 = 本卡最长标签显示宽（空卡 0）；行集 = 前言行 → 各段
 * （段头 + 字段行）→ 尾注行；段间 1 空行（首段前不空——前言与首段之间也不空，
 * 由调用方在 preamble 自带空行）。`continuationIndent` 对非字段行返回外缩进 2。
 */
export function formatFields(options: {
  readonly sections: readonly FieldSection[];
  /** 前言行（原样置顶——如 /usage 口径注记） */
  readonly preamble?: readonly string[];
  /** 尾注行（原样垫底——如 /usage 按模型表） */
  readonly epilogue?: readonly string[];
}): FormattedFields {
  const { sections, preamble = [], epilogue = [] } = options;
  let labelWidth = 0;
  for (const section of sections)
    for (const row of section.rows) labelWidth = Math.max(labelWidth, displayWidth(row.label));
  const valueCol = displayWidth(FIELD_INDENT) + labelWidth + 1 + FIELD_LABEL_GAP;
  const lines: string[] = [...preamble];
  const geometry = new Map<number, FieldGeometry>();
  sections.forEach((section, index) => {
    if (index > 0) lines.push(''); // 段间 1 空行
    if (section.head !== undefined) lines.push(section.head);
    for (const row of section.rows) {
      const label = `${FIELD_INDENT}${row.label}:`;
      const padding = FIELD_LABEL_GAP + (labelWidth - displayWidth(row.label));
      const head = `${label}${' '.repeat(Math.max(0, padding))}${row.value}`;
      lines.push(row.note !== undefined ? `${head}${row.note}` : head);
      const labelEnd = label.length + Math.max(0, padding);
      geometry.set(lines.length - 1, {
        labelEnd,
        valueCol,
        ...(row.note !== undefined ? { noteStart: head.length } : {}),
      });
    }
  });
  lines.push(...epilogue);
  return {
    lines,
    continuationIndent: (line, foldWidth) =>
      geometry.has(line) && foldWidth - valueCol >= FIELD_VALUE_MIN_COLS ? valueCol : FIELD_FALLBACK_INDENT,
    fieldAt: (line) => geometry.get(line),
    text: lines.join('\n'),
  };
}
