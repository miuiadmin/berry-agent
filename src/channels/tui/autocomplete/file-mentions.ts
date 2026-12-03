/**
 * @ 文件段补全源（07 §4.1 补全三合一第三源 + R45 / R47 / R53 规范先行批 3a）：
 *
 * - **全库异步腿**（裸段非空、无 `/`、非 `~` 起、非引号头）：走 `RepoFileIndex` 全库索引
 *   收集常规文件 + 目录（R53 目录入全库腿候选——`kind: 'dir'`、`replacement: '@rel'`
 *   无尾斜杠）；评分排序走 `fileScore`（R47——子序列跨度分 + basename 加成三档）；
 *   条目铸造时拆 `rel` 为 `label = basename` / `secondary = dirname`（根下 `./`，R45 两列形）；
 * - **段导航同步腿**（含 `/` 段、`~` 形、绝对位、引号态、空 query）：保留为 berry 独有能力；
 *   目录自身首候选（R53 终裁 35①甲案）：`query` 以 `/` 结尾且目录存在（非根/非 `~/`/非 `/`）
 *   时把目录自身铸为首候选（`replacement: '@<dirPart>'`——enter 单次经全量输入穿透律直接提交，
 *   ↓ 再 enter 选首子项）；
 * - `.git` 跳过；引号形防尾空格击穿；超帽披露行（自反形 `replacement = '@' + query`）。
 */
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';
import type { AutocompleteItem } from './provider.js';
import { fileScore, fuzzyMatchKind } from './fuzzy.js';
import { sharedRepoFileIndex } from './repo-file-index.js';
import type { RepoFileIndex } from './repo-file-index.js';

/** 条目帽缺省（源侧规模锁——弹层自身另有窗口滚动帽） */
const DEFAULT_MAX_ITEMS = 50;

/** 源构造选项 */
export interface FileMentionSourceOptions {
  /** 相对段的锚定根（装配注入 cwd） */
  readonly basePath: string;
  /** 条目帽（缺省 50） */
  readonly maxItems?: number;
  /** 全库索引器注入（缺省模块级共享实例——per-root 缓存跨源共享；测试注入替代位） */
  readonly repoIndex?: RepoFileIndex;
}

/** 引号前缀解析体 */
interface ParsedPrefix {
  /** 去引号的路径前缀原文 */
  readonly rawPrefix: string;
  /** 前缀已引号（replacement 保引号形） */
  readonly isQuoted: boolean;
}

/** 引号前缀解析（`"my f` / `"my file.txt"` → 内文；`~/` 形原样） */
function parseQuotedPrefix(query: string): ParsedPrefix {
  const head = query[0];
  if (head === '"' || head === "'") {
    let inner = query.slice(1);
    if (inner.endsWith(head)) inner = inner.slice(0, -1); // 已敲闭引号——内文为准
    return { rawPrefix: inner, isQuoted: true };
  }
  return { rawPrefix: query, isQuoted: false };
}

/** 将 posix 相对路径拆为文件名（basename）与父目录（dirname，根下 `./`——R45 两列单源） */
function splitRelPath(rel: string): { readonly basename: string; readonly dirname: string } {
  const slash = rel.lastIndexOf('/');
  if (slash < 0) return { basename: rel, dirname: './' };
  return { basename: rel.slice(slash + 1), dirname: rel.slice(0, slash + 1) };
}

/** @ 文件段补全源：`mentions` 源协议面的实机适配（注入 autocomplete.mentions） */
export class FileMentionSource {
  private readonly basePath: string;
  private readonly maxItems: number;
  private readonly repoIndex: RepoFileIndex;

  constructor(options: FileMentionSourceOptions) {
    this.basePath = options.basePath;
    this.maxItems = options.maxItems ?? DEFAULT_MAX_ITEMS;
    this.repoIndex = options.repoIndex ?? sharedRepoFileIndex();
  }

  /**
   * 源适配面（query = 去 @ 前缀的 token 内文——可能带引号头）。union 两形：
   * 裸段走全库异步腿（thenable）；段导航形态同步交付（数组非 thenable——
   * 同步快路零扰动）。signal 交付位受理（abort 只拦交付不杀共享行走）。
   */
  readonly get = (
    query: string,
    signal?: AbortSignal,
  ): readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]> => {
    const { rawPrefix, isQuoted } = parseQuotedPrefix(query);
    // 全库腿分界：裸段（非空、无 /、非 ~ 起、非引号头）——深查全库索引；
    // 其余形态（含 / 段、~ 形、绝对位、引号态、空 query）走段导航同步腿
    if (!isQuoted && rawPrefix !== '' && !rawPrefix.includes('/') && !rawPrefix.startsWith('~')) {
      return this.searchRepoFiles(rawPrefix, signal);
    }
    return this.listDirectory(rawPrefix, isQuoted);
  };

  /**
   * 全库异步腿（R45 + R47 + R53）：
   * - 收集常规文件 + 目录（目录 kind = 'dir'、replacement `@rel` 无尾斜杠）；
   * - 铸造拆 rel 为 basename / dirname（根下 `./`）；
   * - 走 `fileScore` 评分排序（basename 精确 > 前缀 > 子序列 > 路径跨度分，同分字典序）；
   * - 超帽附披露行（自反形 replacement = `@${query}`）。
   */
  private async searchRepoFiles(query: string, signal?: AbortSignal): Promise<readonly AutocompleteItem[]> {
    let snapshot;
    try {
      snapshot = await this.repoIndex.snapshot(path.resolve(this.basePath));
    } catch {
      return []; // 索引行走失败——静默空集（不呈报不打断输入）
    }
    if (signal?.aborted) return []; // 交付位受理——共享行走本体不随单请求中断
    const scored: Array<{ readonly rel: string; readonly score: number; readonly item: AutocompleteItem }> = [];
    const collect = (paths: readonly string[], kind: 'file' | 'dir'): void => {
      for (const rel of paths) {
        const score = fileScore(rel, query);
        if (score === null) continue;
        const { basename, dirname } = splitRelPath(rel);
        const replacement = /\s/.test(rel) ? `@"${rel}"` : `@${rel}`;
        scored.push({
          rel,
          score,
          item: {
            label: basename,
            kind,
            secondary: dirname,
            replacement,
            score,
          },
        });
      }
    };
    collect(snapshot.files, 'file');
    collect(snapshot.dirs, 'dir');
    scored.sort((a, b) => (a.score !== b.score ? a.score - b.score : a.rel.localeCompare(b.rel)));
    const hits = scored.map((entry) => entry.item);
    if (hits.length <= this.maxItems) return hits;
    // 超帽披露行：条目池普通行（同池滚动）——计数披露 + 自反形 replacement
    return [
      ...hits.slice(0, this.maxItems),
      { label: `仅示前 ${this.maxItems} 条（共 ${hits.length} 命中）`, replacement: `@${query}` },
    ];
  }

  /** 段导航同步腿：dirPart 目录列举 + filePart 三档过滤 + R53 尾 `/` 目录自身首候选 */
  private listDirectory(rawPrefix: string, isQuoted: boolean): readonly AutocompleteItem[] {
    // '~' 裸形与 '~/' 同为家目录根列举（filePart 空）
    const isHomeRoot = rawPrefix === '~' || rawPrefix === '~/';
    const slash = rawPrefix.lastIndexOf('/');
    const dirPart = isHomeRoot ? '~/' : slash >= 0 ? rawPrefix.slice(0, slash + 1) : '';
    const filePart = isHomeRoot ? '' : slash >= 0 ? rawPrefix.slice(slash + 1) : rawPrefix;
    const searchDir = this.resolveSearchDir(dirPart);
    if (searchDir === null) return []; // 不可解析形态——空集

    let entries;
    try {
      entries = readdirSync(searchDir, { withFileTypes: true });
    } catch {
      return []; // 缺目录 / 不可及——空集
    }

    const exactHits: AutocompleteItem[] = [];
    const prefixHits: AutocompleteItem[] = [];
    const fuzzyHits: AutocompleteItem[] = [];
    for (const entry of entries) {
      if (entry.name === '.git') continue; // 版本库内脏
      const hit = fuzzyMatchKind(entry.name, filePart);
      if (hit === null) continue;
      // 目录归类：符号链补一次 stat（断链/竞态不可及——跳过）
      let isDirectory = entry.isDirectory();
      if (!isDirectory && entry.isSymbolicLink()) {
        try {
          isDirectory = statSync(path.join(searchDir, entry.name)).isDirectory();
        } catch {
          continue;
        }
      }
      // replacement 保用户敲的 dirPart 形（~/ 与绝对形原样续接）
      const pathValue = `${dirPart}${entry.name}${isDirectory ? '/' : ''}`;
      const item: AutocompleteItem = {
        label: `${entry.name}${isDirectory ? '/' : ''}`,
        kind: isDirectory ? 'dir' : 'file',
        secondary: dirPart === '' ? './' : dirPart,
        replacement: `@${isQuoted || /\s/.test(pathValue) ? `"${pathValue}"` : pathValue}`,
      };
      if (hit === 'exact') exactHits.push(item);
      else if (hit === 'prefix') prefixHits.push(item);
      else fuzzyHits.push(item);
    }

    sortDirFirst(exactHits);
    sortDirFirst(prefixHits);
    sortDirFirst(fuzzyHits);
    const children = [...exactHits, ...prefixHits, ...fuzzyHits];

    // R53 段导航 enter 陷阱（终裁 35①甲案）：query 以 `/` 结尾且为命名子目录时，
    // 把目录自身铸为首候选（replacement = `@<dirPart>`——enter 单次经全量输入穿透律
    // 即提交 `@src/`，↓ 再 enter 选首子项）
    if (filePart === '' && dirPart !== '' && dirPart !== './' && dirPart !== '~/' && dirPart !== '/') {
      const trimmed = dirPart.slice(0, -1);
      const parentSlash = trimmed.lastIndexOf('/');
      const baseName = parentSlash >= 0 ? trimmed.slice(parentSlash + 1) : trimmed;
      const parentDir = parentSlash >= 0 ? trimmed.slice(0, parentSlash + 1) : './';
      const selfItem: AutocompleteItem = {
        label: `${baseName}/`,
        kind: 'dir',
        secondary: parentDir,
        replacement: `@${isQuoted || /\s/.test(dirPart) ? `"${dirPart}"` : dirPart}`,
      };
      return [selfItem, ...children].slice(0, this.maxItems);
    }
    return children.slice(0, this.maxItems);
  }

  /** 列举目录解析（相对段对 basePath；~/ 家目录；/ 起绝对位） */
  private resolveSearchDir(dirPart: string): string | null {
    if (dirPart === '' || dirPart === './') return path.resolve(this.basePath, dirPart);
    if (dirPart === '~/') return homedir();
    if (dirPart.startsWith('~/')) return path.resolve(homedir(), dirPart.slice(2));
    if (dirPart.startsWith('/')) return path.resolve(dirPart);
    return path.resolve(this.basePath, dirPart);
  }
}

/** 组内排序：目录优先、再 label 字典序 */
function sortDirFirst(items: AutocompleteItem[]): void {
  items.sort((a, b) => {
    const aDir = a.label.endsWith('/');
    const bDir = b.label.endsWith('/');
    if (aDir !== bDir) return aDir ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}
