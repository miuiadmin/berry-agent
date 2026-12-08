/**
 * checkpoint 增量捕获防线一：卷类型白名单判定（05 §5.3 2026-12-08 批注）。
 *
 * 签名复用以 POSIX ctime 语义（ctime 随任何内容/元数据变更更新、用户态不可
 * 回设）为前提；exFAT / FAT / NTFS / 网络盘不满足此前提。防线一按平台分流、
 * 按文件所在卷 `st.dev` 判定（由 capture 在单次捕获内按 dev 去重；**不跨拍
 * 缓存**——macOS 实测卸载 HFS+ 后挂 exFAT 复用同一 st.dev，不缓存即零拔盘
 * 陈旧风险且瞬时故障不固化）：
 *   - Linux：`fs.statfs(sampleAbsPath).type >>> 0` ∈ 内核 UAPI 五值白名单；
 *   - macOS：读 `/sbin/mount` 解析挂载表，**仅对 `fstype ∈ {apfs, hfs}` 的
 *     白名单本地卷调 `stat(mountpoint)`**（严禁对 SMB / NFS / autofs 等非
 *     白名单挂载点调 stat，防止失效网络盘阻塞拖超 5s 钟或触发 automount；
 *     不得用路径字符串前缀筛行，避免 firmlink 失配）；
 *   - 其它平台（含 Windows）：恒 false（全量读、零回归）。
 */
import { execFile } from 'node:child_process';
import { stat, statfs } from 'node:fs/promises';
import { promisify } from 'node:util';
import { CHECKPOINT_TRUSTED_LINUX_FS_TYPES, CHECKPOINT_TRUSTED_MAC_FS_NAMES } from './types.js';

const execFileAsync = promisify(execFile);

/** macOS `/sbin/mount` 执行超时（ms——实测 3–6ms；1s 兼顾百倍余量与 5s 钩子钟下留足降级全量读预算） */
const MOUNT_COMMAND_TIMEOUT_MS = 1_000;

/** 卷判定面（eligible 永不抛——故障一律保守返回 false 触发全量读） */
export interface VolumeJudge {
  /** 判定指定 dev / 样例文件所在卷是否允许增量签名复用（永不抛） */
  eligible(dev: number, sampleAbsPath: string): Promise<boolean>;
}

/** 卷判定依赖注入面（平台与底层查询可注入，供单测精准覆盖三平台与零 stat 约束） */
export interface VolumeJudgeDeps {
  /** 运行平台（默认 process.platform） */
  platform?: NodeJS.Platform;
  /** Linux 分支卷类型查询（默认 node:fs/promises statfs） */
  statfs?: (path: string) => Promise<{ type: number }>;
  /** macOS 分支挂载表读取（默认执行 /sbin/mount，带 ~3s 超时） */
  readMountTable?: () => Promise<string>;
  /** macOS 分支挂载点 dev 查询（默认 node:fs/promises stat） */
  stat?: (path: string) => Promise<{ dev: number }>;
}

/**
 * 解析 macOS `/sbin/mount` 全量输出（纯函数）。
 *
 * 行形态：`<from> on <mountpoint> (<fstype>, <opt1>, ...)`。
 * 解析律（05 §5.3 三补注①）：
 *   1. 取**行尾最后一个 ` (`** 为选项段锚（选项段可含空格如 `root data`，
 *      且挂载点自身可含空格与括号——实测 macOS 原文输出不作 `\040` 转义）；
 *   2. 选项段首 token（`,` 或 `)` 前）为 `fstype`；
 *   3. 锚前子串以**首个 ` on `** 分 `<from>` 与 `<mountpoint>`（`from` 可含
 *      空格如 `map auto_home`）；
 *   4. 任何格式异常行静默丢弃。
 */
export function parseMountTable(output: string): Array<{ mountpoint: string; fstype: string }> {
  const result: Array<{ mountpoint: string; fstype: string }> = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (line === '' || !line.endsWith(')')) continue;
    const optsIdx = line.lastIndexOf(' (');
    if (optsIdx === -1) continue;
    const optsBody = line.slice(optsIdx + 2, -1);
    const commaIdx = optsBody.indexOf(',');
    const fstype = (commaIdx === -1 ? optsBody : optsBody.slice(0, commaIdx)).trim();
    if (fstype === '') continue;

    const head = line.slice(0, optsIdx);
    const onIdx = head.indexOf(' on ');
    // onIdx <= 0 说明缺少 <from> 或缺少 ' on ' 分隔
    if (onIdx <= 0) continue;
    const from = head.slice(0, onIdx).trim();
    const mountpoint = head.slice(onIdx + 4);
    if (from === '' || mountpoint === '' || mountpoint.trim() === '') continue;

    result.push({ mountpoint, fstype });
  }
  return result;
}

/** 默认 macOS 挂载表读取：执行 /sbin/mount（带超时，超时/失败抛错由调用方保守返 false） */
async function defaultReadMountTable(): Promise<string> {
  const { stdout } = await execFileAsync('/sbin/mount', [], {
    timeout: MOUNT_COMMAND_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  });
  return stdout;
}

/**
 * 组装卷类型白名单判定器（单次捕获内由 capture 按 dev 去重；本器自身不跨拍缓存）。
 */
export function createVolumeJudge(deps: VolumeJudgeDeps = {}): VolumeJudge {
  const platform = deps.platform ?? process.platform;
  const statfsFn = deps.statfs ?? ((path: string) => statfs(path));
  const readMountTableFn = deps.readMountTable ?? defaultReadMountTable;
  const statFn = deps.stat ?? ((path: string) => stat(path));

  if (platform === 'linux') {
    return {
      async eligible(_dev, sampleAbsPath) {
        try {
          const info = await statfsFn(sampleAbsPath);
          // 严格校验 32 位整数（有符号或无符号区间——拦小数与高 32 位非零值被 >>> 0 静默截断）
          if (
            typeof info.type !== 'number' ||
            !Number.isInteger(info.type) ||
            info.type < -0x80000000 ||
            info.type > 0xffffffff
          ) {
            return false;
          }
          // 归一化为无符号 32 位，避免高位为 1 的魔数（如 Btrfs 0x9123683e）出现有符号偏差
          return CHECKPOINT_TRUSTED_LINUX_FS_TYPES.has(info.type >>> 0);
        } catch {
          return false;
        }
      },
    };
  }

  if (platform === 'darwin') {
    return {
      async eligible(dev, _sampleAbsPath) {
        try {
          const output = await readMountTableFn();
          const mounts = parseMountTable(output);
          for (const entry of mounts) {
            // 严禁对非白名单挂载点（SMB / NFS / autofs 等）调 stat——防失效
            // 网络盘阻塞拖超 5s 钟、防 autofs 触发 automount
            if (!CHECKPOINT_TRUSTED_MAC_FS_NAMES.has(entry.fstype)) continue;
            try {
              const st = await statFn(entry.mountpoint);
              if (st.dev === dev) return true;
            } catch {
              // 单个挂载点瞬时卸载或无权 stat——忽略并继续检查其余白名单本地卷
            }
          }
          return false;
        } catch {
          return false;
        }
      },
    };
  }

  // 其它平台（含 Windows）：非 POSIX ctime/inode 语义——恒 false（全量读、零回归）
  return {
    async eligible() {
      return false;
    },
  };
}
