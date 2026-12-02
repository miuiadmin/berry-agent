#!/usr/bin/env node
/**
 * bin 可执行位钉（07 篇 §8.3 契约 3 构建链尾步——2026-12-02 码面勘正落码）。
 *
 * 规范原句「bin 入口 shebang + 执行位随 build 链打进产物」此前只兑现了前半：
 * build 链恒先清 dist/，入口脚本每次都是新建——tsc 以缺省建文件模式
 * （0666 & ~umask，umask 022 即 0644）落盘，与源文件模式无关，可执行位并没有
 * 随 build 链进产物。装机形态靠 npm 安装期补位（bin-links 在建 bin 链接的
 * 那一刻对目标 chmod `0o777 & ~umask`——只补那一次，之后不再补）；
 * npm link / 源码检出形态下 `npm run build` 重建 dist 后没有人再补，PATH 上的
 * 命令直接 EACCES（2026-12-02 实发：聚合端经全局 link 拉起的 berry 在重建后
 * permission denied）。
 *
 * 本步把规范后半句兑现：对 package.json `bin` 的每个目标 chmod 0755（定值，
 * 不取安装期的 `0o777 & ~umask`——产物模式不随构建机 umask 变）。
 * 三道 fail-loud（bin 指向的位置不对是发布物 / 仓面缺陷——当场红优于被安装期
 * 掩盖到用户机，或悄悄 chmod 到仓内源码）：目标不在构建产物目录 dist/ 内
 * （相对 / 绝对写法同一射界，`..` 段越出即红）、目标缺席、目标不是普通文件
 * （目录或符号链接——chmod 会跟到链外）。射界按词法判，前提 dist/ 是真目录
 * （build 链首步恒清后新建——它若本身是指向包外的目录链接，词法射界看不见，
 * 真链不可达）。本包无 bin 时零动作（SDK 包无 bin，其构建链不挂此步）。
 * 安装结果无感：npm 安装期照常规整 bin 模式；tarball 的 tar 头模式位随之
 * 变化（shasum 变、文件内容不变——发布契约 4 的树对照只比内容，不受影响）。
 */
import { chmodSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓根（脚本位置上一级；自举测试经 env 指到夹具根——check-mock-targets 同式） */
const REPO_ROOT = process.env.MARK_BIN_ROOT ?? fileURLToPath(new URL('..', import.meta.url));

/**
 * 读 package.json 的 bin 目标相对路径列表
 * @param {object} packageJson 包描述符（真解析件）
 * @returns {string[]} 字符串形 = 单 bin 一项；对象形 = 逐值（非字符串值滤除）；缺席 / null = 空数组
 */
export function binTargetsOf(packageJson) {
  const bin = packageJson.bin;
  if (bin === undefined || bin === null) return [];
  if (typeof bin === 'string') return [bin];
  if (typeof bin === 'object') return Object.values(bin).filter((value) => typeof value === 'string');
  return [];
}

/**
 * 候选路径是否落在目录内（词法判定——两侧先 resolve 归一，取相对路径）：
 * 恰等于目录本身（空串）、上级目录（恰为 `..`）、越出目录（以 `..` + 分隔符
 * 起头）、异盘落成绝对路径，都不算「内」。目录内以 `..` 起头的文件名
 * （`dist/..hidden.js` → 相对路径 `..hidden.js`）是「内」——只认 `..` 段，
 * 不按 `..` 前缀一刀切。相对 / 绝对写法同一射界：绝对路径落在目录内照常算「内」。
 * 导出给机械腿回归锁——本仓 bin 目标全在 dist/ 内的那条断言与本工具同一判定。
 * @param {string} dir 目录（绝对路径）
 * @param {string} candidate 候选（绝对路径）
 * @returns {boolean}
 */
export function isInside(dir, candidate) {
  const rel = relative(dir, candidate);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * 对 root 下 package.json 的 bin 目标加可执行位（0755）
 * @param {string} root 包根（缺省仓根）
 * @returns {string[]} 已加位的目标相对路径（空数组 = 本包无 bin）
 */
export function markBinExecutable(root = REPO_ROOT) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const distRoot = resolve(root, 'dist');
  const marked = [];
  for (const target of binTargetsOf(pkg)) {
    const absolute = resolve(root, target);
    if (!isInside(distRoot, absolute)) {
      throw new Error(
        `bin 目标不在构建产物目录（dist/）内：${target}（入口脚本须是 build 产物——只对 dist/ 内的目标加位，防 chmod 落到仓内源码或包外）`,
      );
    }
    let stat;
    try {
      stat = lstatSync(absolute);
    } catch {
      throw new Error(`bin 目标不在产物里：${target}（package.json bin 指向的文件缺席——构建链缺步或路径漂移）`);
    }
    if (!stat.isFile()) {
      throw new Error(
        `bin 目标不是普通文件：${target}（目录或符号链接不加位——chmod 会跟到链外；package.json bin 须指向构建产出的入口脚本）`,
      );
    }
    chmodSync(absolute, 0o755);
    marked.push(target);
  }
  return marked;
}

/**
 * 是否被直接执行（argv[1] 是本文件）。两侧各取 realpath 再比：
 * - argv[1] 只被 Node 绝对化、不解析符号链接，而 import.meta.url 通常（缺省）
 *   是 realpath——按字面比时，经符号链接路径（macOS 的 /tmp、链接目录、链接
 *   脚本）调用会静默跳过：退出码 0、不加位、无任何信号；
 * - 反过来 `--preserve-symlinks-main` 下 import.meta.url 不取 realpath——所以
 *   本模块一侧也显式取 realpath，两种模式下两侧都落到同一真身。
 * 本模块文件必在——它的 realpath 取不到即抛（响亮）；argv[1] 取不到 realpath
 * （如入口脚本已不存在）则不是直接执行本模块。Windows 盘符大小写不敏感。
 */
function invokedDirectly() {
  if (process.argv[1] === undefined) return false;
  const self = realpathSync(fileURLToPath(import.meta.url));
  try {
    const invoked = realpathSync(process.argv[1]);
    return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
  } catch {
    return false;
  }
}

/* ---------------- CLI 面（build 链尾步消费——自举测试走纯函数导入 / env 指根 spawn） ---------------- */

if (invokedDirectly()) {
  const marked = markBinExecutable();
  console.log(`[bin-exec] ${marked.length > 0 ? marked.map((target) => `${target} → 0755`).join('，') : '本包无 bin'}`);
}
