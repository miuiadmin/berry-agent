/**
 * tools 公用「是否被直接执行」判定——CLI 入口守卫单源（07 §8 2026-12-03 工具脚本入口
 * 守卫单源化批）。
 *
 * 用法：`if (invokedDirectly(import.meta.url)) { …主流程… }`——工具脚本被 import（自测 /
 * 复算脚本消费纯函数面）时零副作用，只有 `node tools/<本件>.mjs` 直跑才进主流程。
 *
 * 为什么两侧各取 realpath 再比：
 * - `process.argv[1]` 只被 Node 绝对化、不解析符号链接，而 `import.meta.url` 通常（缺省）
 *   是 realpath——按字面比时，经符号链接路径（macOS 的 /tmp、链接目录、链接脚本）调用会
 *   静默跳过主流程：退出码 0、无输出、无任何信号；
 * - 反过来 `--preserve-symlinks-main` 下 `import.meta.url` 不取 realpath——所以本模块一侧
 *   也显式取 realpath，两种模式下两侧都落到同一真身。
 * 本模块文件必在——它的 realpath 取不到即抛（响亮）；`argv[1]` 缺席（`node -e` /
 * `--input-type` / `--import` 预载形）或取不到 realpath（入口脚本已不存在）则不是直接
 * 执行本模块，判否。Windows 盘符大小写不敏感。
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} moduleUrl 调用方的 `import.meta.url`
 * @returns {boolean} 本模块是否由 `node <本件>` 直接执行
 */
export function invokedDirectly(moduleUrl) {
  if (process.argv[1] === undefined) return false;
  const self = realpathSync(fileURLToPath(moduleUrl));
  try {
    const invoked = realpathSync(process.argv[1]);
    return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
  } catch {
    return false;
  }
}
