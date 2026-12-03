/**
 * 硬退崩溃诊断折叠件（N4——R75，07 篇 L210 / L247 / L349）：引擎 `Engine` 硬退钩与
 * 主屏 `InlineDriver` 两档硬退钩共用的单源纯函数。
 *
 * 诊断文本来源是异常消息（可携工具输出任意字节），写出时终端已回 cooked——
 * ESC / BEL / NUL 等控制字直落会被终端执行（清屏 / 响铃 / 光标跳转），
 * 故落盘前统一「折叠 + 消毒」成安全单行：
 * - CR / LF / LS / PS 连续折为单空格（多行堆栈压成一行）；
 * - 剥除 C0 控制字符与 DEL、C1 控制字符（TAB 保留——列对齐无害）；
 * - 首尾空白裁剪；`null` / 空串 / 纯空白 / 纯控制字符 → `undefined`（调用方零写出）。
 */

/** 行分隔符 LS（U+2028）与段分隔符 PS（U+2029）——码点构造，源码不落裸字面量 */
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

/** 折叠换行族：连续 CR / LF / LS / PS 折为单空格 */
const FOLD_BREAK_RE = new RegExp(`(?:\\r\\n|[\\r\\n${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}])+`, 'g');

/** 落盘前须剥除的控制字符：C0（保留 TAB 0x09）、DEL、C1 */
// eslint-disable-next-line no-control-regex
const DIAGNOSTIC_CONTROL_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/**
 * 折叠并消毒一行硬退诊断：返回可安全写出的单行文本；
 * 入参 `null` 或折叠消毒后无有效内容时返回 `undefined`（零写出）。
 */
export function foldExitDiagnostic(raw: string | null | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const folded = raw.replace(FOLD_BREAK_RE, ' ').replace(DIAGNOSTIC_CONTROL_RE, '').trim();
  return folded.length > 0 ? folded : undefined;
}
