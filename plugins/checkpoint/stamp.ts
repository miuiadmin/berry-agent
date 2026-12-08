/**
 * checkpoint manifest 条目 stat 签名编解码（05 §5.3 2026-12-08 批注——
 * 增量捕获定形 A）。
 *
 * 编码单源：`s=<size>;m=<mtimeMs>;c=<ctimeMs>;i=<ino>`（十进制数，mtimeMs /
 * ctimeMs 保留小数位且允许负值——1970 前时间戳在 APFS 等文件系统上为合法
 * stat 值）。写侧由 encodeStamp 产出——编码即校验（任一位非有限数或非法即
 * 返 undefined，不引入新的 fail-closed 面）；读侧校验与 parseStamp 共享
 * ENTRY_STAMP_RE 单源正则。
 */

/** manifest 条目 stamp 合法形单源正则（读写两侧共用判据——m / c 允许负值与小数） */
export const ENTRY_STAMP_RE = /^s=\d+;m=-?\d+(?:\.\d+)?;c=-?\d+(?:\.\d+)?;i=\d+$/;

/** stamp 解码结构（枚举时点 stat 四元） */
export interface ParsedStamp {
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  readonly ino: number;
}

/**
 * 编码枚举时点 stat 签名（编码即校验）。
 *
 * 任一位非有限数、非整数（size / ino）、负值（size / ino）或格式化后
 * 不匹配 ENTRY_STAMP_RE（如科学计数法极小/极大数）→ 返回 undefined（不铸，
 * 避免引入新的 fail-closed 面；该条目落盘时缺席 stamp，下次按无基重读）。
 */
export function encodeStamp(st: { size: number; mtimeMs: number; ctimeMs: number; ino: number }): string | undefined {
  if (!Number.isInteger(st.size) || st.size < 0) return undefined;
  if (!Number.isFinite(st.mtimeMs) || !Number.isFinite(st.ctimeMs)) return undefined;
  if (!Number.isInteger(st.ino) || st.ino < 0) return undefined;
  // 归一化 -0 为 0，随后以单源正则把关（拦科学计数法等一切越界表示）
  const mtime = st.mtimeMs === 0 ? 0 : st.mtimeMs;
  const ctime = st.ctimeMs === 0 ? 0 : st.ctimeMs;
  const encoded = `s=${st.size};m=${mtime};c=${ctime};i=${st.ino}`;
  return ENTRY_STAMP_RE.test(encoded) ? encoded : undefined;
}

/**
 * 解码 stamp 串为四元数值（与 ENTRY_STAMP_RE 同源）。
 *
 * 格式不合法或任一数值解析后非有限数 → 返回 undefined。
 */
export function parseStamp(stamp: string): ParsedStamp | undefined {
  if (typeof stamp !== 'string' || !ENTRY_STAMP_RE.test(stamp)) return undefined;
  const parts = stamp.split(';');
  const size = Number(parts[0]!.slice(2));
  const mtimeMs = Number(parts[1]!.slice(2));
  const ctimeMs = Number(parts[2]!.slice(2));
  const ino = Number(parts[3]!.slice(2));
  if (!Number.isFinite(size) || !Number.isFinite(mtimeMs) || !Number.isFinite(ctimeMs) || !Number.isFinite(ino)) {
    return undefined;
  }
  return { size, mtimeMs, ctimeMs, ino };
}
