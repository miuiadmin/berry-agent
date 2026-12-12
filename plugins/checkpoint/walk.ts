/**
 * checkpoint 工作区遍历（05 §5.3 批 15d——快照/回退的 walk 域定界）。
 *
 * 遍历语义与 skills 发现（discovery.ts）/检索族（tools/search.ts）三副本
 * 同笔同判（04 遍历语义条款）：尊重 .gitignore——逐目录读规则按所在目录
 * 前缀化挂匹配器（根 .gitignore 前导 / 保留——锚定语义不降级；`\!` 转义形
 * 整义传递——65 轮件D：剥转义后裸 `!` 重投 ignore 包会被解析为否定锚，
 * gitignore 语义 `\!name.env`〔字面叹号名〕整义反转；嵌套非转义锚定形
 * 不回补斜杠——分隔由前缀尾斜杠承担，回补即双斜杠形永不匹配）；剪枝
 * node_modules/.git；**不跟随符号链**（Dirent.isDirectory 对符号链 false
 * ——目录链不入、文件链同样跳过：快照域不收间接层，恢复面才可精确对账）。
 *
 * 与技能面的遍历差异：技能面跟随符号链目录（realpath 去重防环）；本面
 * 不跟随——快照的诚实 = 只拍实文件域，间接层由所指文件自身入册。
 * 点文件（.env 等）入册：快照承诺的是工作区状态全恢复，非 git 索引面。
 *
 * 配额双维（65 轮件D）：计数帽（fileCap）之外补字节双帽——单文件帽与
 * 单快照总量帽（枚举面 stat 先行执法，读前拒；GB 级单文件无界整读入内存
 * 即 OOM 连坐炸宿主）。stat 同遍顺带记 bytes/mode 两元数据（WalkedFile
 * 面——capture 记 manifest bytes/mode 位、restore 写回后 chmod 还原）。
 *
 * 实现与 skills/discovery.ts 同语义独立成文（07 §2 词面独立律——三副本
 * 各自实现，判据漂移由回归测试锁）。
 */
import { realpathSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import type { Dirent, Stats } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import ignore from 'ignore';
import { BaseError } from '../../src/contracts/index.js';
import { encodeStamp } from './stamp.js';
import {
  CHECKPOINT_SINGLE_FILE_BYTE_CAP,
  CHECKPOINT_SNAPSHOT_TOTAL_BYTE_CAP,
  CHECKPOINT_WALK_FILE_CAP,
} from './types.js';

/** gitignore 匹配器类型（ignore 包工厂返回值） */
type IgnoreMatcher = ReturnType<typeof ignore>;

/** 遍历常量剪枝（与 skills/检索族同表语义：依赖目录与 git 元数据） */
const PRUNE_DIRS = new Set(['node_modules', '.git']);

/** 平台路径分隔符归一为 /（gitignore 模式语义在 posix 路径上） */
function toPosix(p: string): string {
  return p.split(sep).join('/');
}

/**
 * 单行 gitignore 模式前缀化（锚定判据——与 skills/检索族三副本同笔同判）。
 * 注释/空行丢弃；`!` 否定保留；`\!`/`\#` 转义形整义传递（65 轮件D批注）：
 * `\!name.env` 的 gitignore 语义 = 字面叹号名文件——剥转义后裸 `!` 随前缀
 * 化重投 ignore 包会被解析为否定锚（根层形整义反转 + 对忽略族成否定连坐
 * 解除忽略），故剥壳只为本层判定（前导 / 锚定与 basename 通配两判），
 * 判毕转义形原样回投（剥过前导 / 的锚定形在 `\!` 后回补斜杠——闸D P4
 * 勘正：ignore 包可析该形且与 git check-ignore 真语义一致，忽略路径
 * `!/x`〔! 目录下文件〕；转置形 `/\!x` 改配根层字面 `!x` 名，弃）。模式体
 * 去尾随目录标记斜杠后含斜杠或带前导 / = 锚定本层精确匹配；纯 basename
 * 模式前缀化插目录通配前缀（`**`+`/`）保深层同配。根 .gitignore 前导 /
 * 保留（git 语义）。嵌套非转义锚定形不回补斜杠——分隔由 prefix 尾斜杠
 * 承担（65 轮件D 批注语义勘正：回补即双斜杠形 sub//x，ignore 包永不
 * 匹配，子层 /x、/dist/ 形整体失效；斜杠回补只限转义根锚定形）。
 */
function prefixIgnorePattern(line: string, prefix: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#') && !trimmed.startsWith('\\#')) return null;

  let pattern = line;
  let negated = false;
  let bangEscaped = false;
  if (pattern.startsWith('!')) {
    negated = true;
    pattern = pattern.slice(1);
  } else if (pattern.startsWith('\\!')) {
    // 剥壳记忆转义形（勿裸投——见函数头 65 轮件D批注）；判毕重注入
    bangEscaped = true;
    pattern = pattern.slice(2);
  }
  const rooted = pattern.startsWith('/');
  if (rooted) pattern = pattern.slice(1);
  // 转义整义重投（闸D P4 勘正）：剥壳只为本层判定，判毕转义形原样回投——
  // 剥过前导 / 的锚定形在 \! 之后回补斜杠（根层 \!/x → \!/x、嵌套 sub/\!/x）。
  // ignore 包对 \! 先于 / 的形可析且与 git check-ignore 真语义一致：忽略路径
  // !/x（! 目录下文件）；转置形 /\!x（斜杠先行）改配根层字面 !x 名——病态
  // 边缘形上整义漂移，弃
  const esc = bangEscaped ? '\\!' : '';
  const rootedLead = rooted ? '/' : '';
  if (!prefix) {
    const passed = `${esc}${rootedLead}${pattern}`;
    return negated ? `!${passed}` : passed;
  }
  // 嵌套锚定形的斜杠回补只限转义根锚定形（escapedLead）：prefix 尾已带 /，
  // 非转义锚定形再回补 rootedLead 即双斜杠（sub/ + / + x = sub//x——ignore
  // 包对双斜杠形永不匹配，子层 .gitignore 的 /x、/dist/ 形整体失效）；分隔
  // 由 prefix 尾斜杠承担，产出前缀直连形 sub/x、sub/dist/。转义根锚定形仍
  // 须在 \! 之后回补 /（sub/\!/x = sub 域 ! 目录下 x——缺则漂移为 sub 域
  // 字面 !x 名，既有转义族锁所锚）。
  const escapedLead = bangEscaped && rooted ? '/' : '';
  const body = pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  const anchored = rooted || body.includes('/');
  const prefixed = anchored ? `${prefix}${esc}${escapedLead}${pattern}` : `${prefix}**/${esc}${pattern}`;
  return negated ? `!${prefixed}` : prefixed;
}

/** 读 dir 下 .gitignore 并按所在目录前缀化挂上匹配器（嵌套规则只作用本子树） */
async function addIgnoreRules(matcher: IgnoreMatcher, dir: string, rootDir: string): Promise<void> {
  let content: string;
  try {
    content = await readFile(join(dir, '.gitignore'), 'utf8');
  } catch {
    return; // 无 .gitignore 或读失败——本目录无额外规则
  }
  const prefix = toPosix(relative(rootDir, dir));
  const prefixed = prefix ? `${prefix}/` : '';
  const patterns = content
    .split(/\r?\n/)
    .map((line) => prefixIgnorePattern(line, prefixed))
    .filter((line): line is string => line !== null);
  if (patterns.length > 0) matcher.add(patterns);
}

/** 路径 gitignore 判定（目录双测带/不带尾斜杠——兼容 `dir/` 与 `dir` 两种写法） */
function ignoredPath(matcher: IgnoreMatcher, root: string, fullPath: string, isDir = false): boolean {
  const rel = toPosix(relative(root, fullPath));
  if (rel === '') return false; // 根自身不判
  return isDir ? matcher.ignores(rel) || matcher.ignores(`${rel}/`) : matcher.ignores(rel);
}

/**
 * 遍历产物单条（path = workspace 相对 posix 形；absPath = 绝对路径）。
 * bytes/mode 取枚举时点 stat 真值（65 轮件D）：bytes 供字节帽账与 manifest
 * 对账；mode（& 0o777 整理形）供 capture 记 manifest mode 位——restore 写回
 * 后 chmod 还原（0755 不失执行位、0600 不放宽）。
 */
export interface WalkedFile {
  readonly path: string;
  readonly absPath: string;
  /** 文件字节（枚举时点 stat 真值——字节帽执法账基） */
  readonly bytes: number;
  /** 权限位整理形（stat.mode & 0o777——manifest mode 位的单源） */
  readonly mode: number;
  /** 枚举时点 stat 签名（encodeStamp 产物——增量捕获的复用判据位；不可编码 = undefined） */
  readonly stamp: string | undefined;
  /** 所在卷（stat.dev——防线一按 dev 分组判定） */
  readonly dev: number;
}

/** 字节配额帽注入形（测试面小值注入——真 OOM 不可测，注入形锁拒快照判据） */
export interface WalkByteCaps {
  /** 单文件帽（字节——严格大于即拒） */
  readonly singleFile: number;
  /** 单快照总量帽（字节——walk 域累计严格大于即拒） */
  readonly total: number;
}

/** 遍历执法上下文（帽与账——fileCap 计数帽 + 字节双帽与累计账 + 显式排除路径前缀，遍历全程单账） */
interface WalkBudget {
  readonly fileCap: number;
  readonly singleFileByteCap: number;
  readonly totalByteCap: number;
  /** 显式排除的规范化绝对路径前缀（05 §5.3 ③B 批：`<dataDir>` 不在捕获面） */
  readonly excludePrefixes: readonly string[];
  /** 已入册字节累计（总量帽账） */
  totalBytes: number;
}

/**
 * 归一化路径（同步解开系统/挂载符号链别称，如 macOS `/tmp → /private/tmp`、`/var → /private/var`）：
 * 路径在场取 `realpathSync`；尚未创建时沿祖先上探最近存在目录取 `realpathSync` 再拼回相对尾段。
 */
export function normalizePathWithRealpath(target: string): string {
  const abs = resolve(target);
  try {
    return realpathSync(abs);
  } catch {
    const tail: string[] = [];
    let cur = abs;
    for (;;) {
      const parent = dirname(cur);
      if (parent === cur) return abs;
      tail.unshift(basename(cur));
      cur = parent;
      try {
        return join(realpathSync(cur), ...tail);
      } catch {
        // 继续上探最近存在祖先
      }
    }
  }
}

/** 展开排除前缀集合：同时保留字面 `resolve` 与 `realpath` 双形（去重），避免符号链别称击穿排除 */
export function expandExcludePrefixes(prefixes: readonly string[]): readonly string[] {
  const out = new Set<string>();
  for (const prefix of prefixes) {
    out.add(resolve(prefix));
    out.add(normalizePathWithRealpath(prefix));
  }
  return [...out];
}

/** 规范化路径是否命中已展开的排除前缀（目录自身或其子树；调用方已保证 fullPath 为规范化路径） */
function matchesExpandedPrefix(normalizedPath: string, expandedPrefixes: readonly string[]): boolean {
  for (const prefix of expandedPrefixes) {
    const withSep = prefix.endsWith(sep) ? prefix : `${prefix}${sep}`;
    if (normalizedPath === prefix || normalizedPath.startsWith(withSep)) return true;
  }
  return false;
}

/** 任意输入路径是否命中已展开的排除前缀（同时比对 resolve 与 realpath 双形） */
export function isExcludedByPrefix(fullPath: string, expandedPrefixes: readonly string[]): boolean {
  if (expandedPrefixes.length === 0) return false;
  const resolved = resolve(fullPath);
  if (matchesExpandedPrefix(resolved, expandedPrefixes)) return true;
  const real = normalizePathWithRealpath(resolved);
  return real !== resolved && matchesExpandedPrefix(real, expandedPrefixes);
}

/**
 * 枚举工作区 walk 域内全部实文件（确定性序：目录序 × 名称字典序——manifest
 * files 的稳定形态）。读文件内容与哈希不在本面（capture/preview 各自单遍
 * 读+哈希——避免「walk 读一遍、写 blob 再读一遍」的双读）。
 *
 * 非常规文件（FIFO/socket/device）静默跳过——快照域只收常规实文件；符号
 * 链（目录/文件两形）跳过。常规文件读失败（权限/竞态）抛
 * CHECKPOINT_CAPTURE_FAILED——fail-closed：读不了的文件进不了快照，
 * 放行变异即伪承诺。文件数超帽（缺省 CHECKPOINT_WALK_FILE_CAP）同码
 * fail-closed（防误指巨型目录炸快照）；单文件/总量字节超帽（65 轮件D
 * ——缺省 types.ts 两常量）同码 fail-closed 拒快照（响亮回执非静默截断
 * ——字节帽 stat 先行，执法先于任何整读）。
 * `excludePrefixes`（05 §5.3 ③B 批）：按绝对路径前缀显式排除（典型 = `<dataDir>`，
 * 使 workspace=$HOME 等数据目录落于工作区内的部署形同样零捕获；含符号链别称归一与根自身早退）。
 */
export async function walkWorkspaceFiles(
  root: string,
  fileCap: number = CHECKPOINT_WALK_FILE_CAP,
  byteCaps: WalkByteCaps = {
    singleFile: CHECKPOINT_SINGLE_FILE_BYTE_CAP,
    total: CHECKPOINT_SNAPSHOT_TOTAL_BYTE_CAP,
  },
  excludePrefixes: readonly string[] = [],
): Promise<WalkedFile[]> {
  const files: WalkedFile[] = [];
  // absPath 契约保留 resolve(root) 原基；realRoot 并行向下透传（零逐文件 syscall）供符号链别称排除比对
  const absRoot = resolve(root);
  const realRoot = normalizePathWithRealpath(absRoot);
  const normalizedExcludes = expandExcludePrefixes(excludePrefixes);
  // 工作区自身位于排除前缀内（如 workspace === dataDir 或其子目录）直接空返，零捕获
  if (matchesExpandedPrefix(absRoot, normalizedExcludes) || matchesExpandedPrefix(realRoot, normalizedExcludes)) {
    return files;
  }
  await walkDir(absRoot, realRoot, absRoot, ignore(), files, {
    fileCap,
    singleFileByteCap: byteCaps.singleFile,
    totalByteCap: byteCaps.total,
    excludePrefixes: normalizedExcludes,
    totalBytes: 0,
  });
  return files;
}

/** 实际递归（点目录入册、依赖目录剪枝、符号链不跟随、gitignore 逐目录挂规则、显式排除前缀剪枝） */
async function walkDir(
  dir: string,
  realDir: string,
  root: string,
  matcher: IgnoreMatcher,
  files: WalkedFile[],
  budget: WalkBudget,
): Promise<void> {
  await addIgnoreRules(matcher, dir, root);
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    throw new BaseError(
      'CHECKPOINT_CAPTURE_FAILED',
      `[CHECKPOINT_CAPTURE_FAILED] 工作区目录读取失败：${dir}（${err instanceof Error ? err.message : String(err)}）`,
    );
  }

  // 名称字典序——确定性遍历序（manifest files 稳定形态的锚）
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of sorted) {
    // 符号链不跟随（目录/文件两形同判——Dirent 谓词对符号链恒 false）
    if (entry.isSymbolicLink()) continue;
    const fullPath = join(dir, entry.name);
    const realFullPath = join(realDir, entry.name);
    // 并行比对 resolve 路径与 realpath 路径（因递归不跟随符号链，realFullPath 恒规范化且零额外 syscall）
    if (
      matchesExpandedPrefix(fullPath, budget.excludePrefixes) ||
      matchesExpandedPrefix(realFullPath, budget.excludePrefixes)
    ) {
      continue; // 显式排除前缀（如 <dataDir>）
    }
    if (entry.isDirectory()) {
      if (PRUNE_DIRS.has(entry.name)) continue; // 依赖目录与 git 元数据剪枝
      if (ignoredPath(matcher, root, fullPath, true)) continue;
      await walkDir(fullPath, realFullPath, root, matcher, files, budget);
      continue;
    }
    if (!entry.isFile()) continue; // FIFO/socket/device 等——非常规文件不入快照域
    if (ignoredPath(matcher, root, fullPath)) continue;
    if (files.length >= budget.fileCap) {
      throw new BaseError(
        'CHECKPOINT_CAPTURE_FAILED',
        `[CHECKPOINT_CAPTURE_FAILED] 工作区文件数超快照上限（>${budget.fileCap}，工作区 ${root}）——疑似误指巨型目录，已拒绝创建快照。`,
      );
    }
    // 字节维配额（65 轮件D）：stat 先行——帽在无界整读之前执法（GB 级单文件
    // 整读入内存即 OOM 连坐炸宿主，读后拒帽为时已晚）。stat 失败同折
    // CAPTURE_FAILED fail-closed。bytes/mode 记枚举时点真值（walk→read 窗内
    // 的竞态变更是既有竞态类——哈希记读时内容、mode 记枚举时位，诚实边界）。
    let st: Stats;
    try {
      st = await stat(fullPath);
    } catch (err) {
      throw new BaseError(
        'CHECKPOINT_CAPTURE_FAILED',
        `[CHECKPOINT_CAPTURE_FAILED] 工作区文件元数据读取失败：${fullPath}（${err instanceof Error ? err.message : String(err)}）`,
      );
    }
    const rel = toPosix(relative(root, fullPath));
    if (st.size > budget.singleFileByteCap) {
      throw new BaseError(
        'CHECKPOINT_CAPTURE_FAILED',
        `[CHECKPOINT_CAPTURE_FAILED] 工作区单文件超快照字节上限：${rel}（${st.size} > ${budget.singleFileByteCap} 字节）——大文件整读入内存将拖垮宿主，已拒绝创建快照。`,
      );
    }
    budget.totalBytes += st.size;
    if (budget.totalBytes > budget.totalByteCap) {
      throw new BaseError(
        'CHECKPOINT_CAPTURE_FAILED',
        `[CHECKPOINT_CAPTURE_FAILED] 工作区文件总量超快照字节上限（累计 ${budget.totalBytes} > ${budget.totalByteCap} 字节，触界文件 ${rel}）——疑似误指巨型目录，已拒绝创建快照。`,
      );
    }
    files.push({
      path: rel,
      absPath: fullPath,
      bytes: st.size,
      mode: st.mode & 0o777,
      // 签名与卷号取自同一次 stat（2026-12-08 增量捕获批——零额外 syscall）：
      // stamp 供增量复用判据、dev 供防线一按卷分组判定
      stamp: encodeStamp({ size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, ino: st.ino }),
      dev: st.dev,
    });
  }
}

/** 读单文件字节（读失败折 CHECKPOINT_CAPTURE_FAILED——fail-closed） */
export async function readWorkspaceFile(absPath: string): Promise<Buffer> {
  try {
    return await readFile(absPath);
  } catch (err) {
    throw new BaseError(
      'CHECKPOINT_CAPTURE_FAILED',
      `[CHECKPOINT_CAPTURE_FAILED] 工作区文件读取失败：${absPath}（${err instanceof Error ? err.message : String(err)}）`,
    );
  }
}
