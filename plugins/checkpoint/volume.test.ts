/**
 * volume 测试——防线一卷类型白名单判定回归锁（05 §5.3 2026-12-08 批注：
 * 平台分流——Linux 经 statfs 魔数五值、macOS 经 /sbin/mount 仅 stat 白名单
 * 本地卷、其它平台恒 false；不跨拍缓存防拔盘换卷复用同 st.dev）。
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { CHECKPOINT_TRUSTED_LINUX_FS_TYPES, CHECKPOINT_TRUSTED_MAC_FS_NAMES } from './types.js';
import { createVolumeJudge, parseMountTable } from './volume.js';

const execFileAsync = promisify(execFile);

describe('parseMountTable（macOS /sbin/mount 输出解析）', () => {
  it('锁 (14)(b)：覆盖 map auto_home、含空格与括号挂载点、选项段含空格（root data）', () => {
    const sample = [
      '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
      '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse, protect, root data)',
      'map auto_home on /System/Volumes/Data/home (autofs, automounted, nobrowse)',
      '/dev/disk5s1 on /Volumes/My Drive (Backup) (apfs, local, nodev, nosuid)',
      '/dev/disk6s1 on /Volumes/Work on Project (2) (hfs, local)',
      '//user@nas.local/share on /Volumes/NAS Share (smbfs, nodev, nosuid)',
      '/dev/disk7s1 on /Volumes/SingleOpt (apfs)',
      '',
      'malformed line without parens',
      'no-on-separator (apfs, local)',
      ' on /Volumes/EmptyFrom (apfs, local)',
      '/dev/disk8s1 on  (apfs, local)',
      '/dev/disk9s1 on /Volumes/EmptyFs ()',
      '/dev/disk10s1 on /Volumes/Unclosed (apfs, local',
    ].join('\n');

    expect(parseMountTable(sample)).toEqual([
      { mountpoint: '/', fstype: 'apfs' },
      { mountpoint: '/System/Volumes/Data', fstype: 'apfs' },
      { mountpoint: '/System/Volumes/Data/home', fstype: 'autofs' },
      { mountpoint: '/Volumes/My Drive (Backup)', fstype: 'apfs' },
      { mountpoint: '/Volumes/Work on Project (2)', fstype: 'hfs' },
      { mountpoint: '/Volumes/NAS Share', fstype: 'smbfs' },
      { mountpoint: '/Volumes/SingleOpt', fstype: 'apfs' },
    ]);
  });
});

describe('createVolumeJudge 平台分流', () => {
  it('Linux：五值内核 UAPI 魔数白名单（含高位为 1 的无符号 32 位归一）与白名单外拒判', async () => {
    // 验证白名单常数精确五值：ext2/3/4、XFS、Btrfs、ZFS、tmpfs
    expect([...CHECKPOINT_TRUSTED_LINUX_FS_TYPES].sort((a, b) => a - b)).toEqual(
      [0xef53, 0x01021994, 0x2fc12fc1, 0x58465342, 0x9123683e].sort((a, b) => a - b),
    );
    for (const magic of CHECKPOINT_TRUSTED_LINUX_FS_TYPES) {
      const judge = createVolumeJudge({
        platform: 'linux',
        statfs: async () => ({ type: magic }),
      });
      expect(await judge.eligible(1, '/tmp/a.txt'), `0x${magic.toString(16)}`).toBe(true);
    }
    // 有符号 32 位负形态（Btrfs 0x9123683e | 0 = -1859950530）经 >>> 0 归一后仍命中
    const signedBtrfs = createVolumeJudge({
      platform: 'linux',
      statfs: async () => ({ type: 0x9123683e | 0 }),
    });
    expect(await signedBtrfs.eligible(1, '/tmp/btrfs')).toBe(true);

    // 白名单外：exFAT / FAT / overlayfs / SMB / 越 32 位界 / 小数 → false
    for (const untrusted of [0x2011bab0, 0x4d44, 0x794c7630, 0xfe534d42, 0x5346544e, 0x10000ef53, 0xef53 + 0.5]) {
      const judge = createVolumeJudge({
        platform: 'linux',
        statfs: async () => ({ type: untrusted }),
      });
      expect(await judge.eligible(1, '/mnt/ext'), `0x${untrusted.toString(16)}`).toBe(false);
    }

    // statfs 抛错 → false（永不抛）
    const failing = createVolumeJudge({
      platform: 'linux',
      statfs: async () => {
        throw new Error('EACCES');
      },
    });
    expect(await failing.eligible(1, '/tmp/x')).toBe(false);
  });

  it('macOS（锁 14b）：仅对白名单（apfs/hfs）挂载点调 stat，对 SMB/autofs/exfat 零 stat 调用，且不以路径前缀筛行', async () => {
    expect([...CHECKPOINT_TRUSTED_MAC_FS_NAMES].sort()).toEqual(['apfs', 'hfs']);
    const mountOutput = [
      '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
      '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse, protect, root data)',
      'map auto_home on /System/Volumes/Data/home (autofs, automounted, nobrowse)',
      '//nas/share on /Volumes/Hung SMB (smbfs, nodev, nosuid)',
      'server:/export on /Volumes/Hung NFS (nfs, nodev)',
      '/dev/disk8s1 on /Volumes/USB Stick (exfat, local, nodev)',
      '/dev/disk9s1 on /Volumes/Old HFS (2) (hfs, local)',
    ].join('\n');

    const statCalls: string[] = [];
    const devs = new Map<string, number>([
      ['/', 100],
      ['/System/Volumes/Data', 200],
      ['/Volumes/Old HFS (2)', 300],
    ]);
    const judge = createVolumeJudge({
      platform: 'darwin',
      readMountTable: async () => mountOutput,
      stat: async (p) => {
        statCalls.push(p);
        const dev = devs.get(p);
        if (dev === undefined) throw new Error(`unexpected stat on ${p}`);
        return { dev };
      },
    });

    // firmlink 场景：样例路径 /Users/alice/ws/f.txt 不以 /System/Volumes/Data 为前缀，仍命中 dev=200
    expect(await judge.eligible(200, '/Users/alice/ws/f.txt')).toBe(true);
    // HFS+ 卷 dev=300 命中，且全过程从未 stat 任何 SMB / NFS / autofs / exfat 挂载点
    statCalls.length = 0;
    expect(await judge.eligible(300, '/Volumes/Old HFS (2)/a.txt')).toBe(true);
    expect(statCalls).toEqual(['/', '/System/Volumes/Data', '/Volumes/Old HFS (2)']);

    // 未命中 dev=999（如 exFAT 盘）：仍对非白名单挂载点零 stat 调用，返回 false
    statCalls.length = 0;
    expect(await judge.eligible(999, '/Volumes/USB Stick/a.txt')).toBe(false);
    expect(statCalls).toEqual(['/', '/System/Volumes/Data', '/Volumes/Old HFS (2)']);
  });

  it('macOS：单挂载点 stat 失败忽略继续查其余白名单卷；/sbin/mount 失败返 false 不抛', async () => {
    const mountOutput = [
      '/dev/disk3s1s1 on / (apfs, local)',
      '/dev/disk3s5 on /System/Volumes/Data (apfs, local, root data)',
    ].join('\n');
    const judge = createVolumeJudge({
      platform: 'darwin',
      readMountTable: async () => mountOutput,
      stat: async (p) => {
        if (p === '/') throw new Error('ENOENT');
        return { dev: 200 };
      },
    });
    expect(await judge.eligible(200, '/Users/x/a.txt')).toBe(true);

    const brokenMount = createVolumeJudge({
      platform: 'darwin',
      readMountTable: async () => {
        throw new Error('timeout');
      },
    });
    expect(await brokenMount.eligible(200, '/Users/x/a.txt')).toBe(false);
  });

  it('macOS：不跨拍缓存——同 dev 拔盘换卷（hfs → exfat）第二次现判即返 false', async () => {
    let table = '/dev/disk9s1 on /Volumes/Ext (hfs, local)\n';
    const judge = createVolumeJudge({
      platform: 'darwin',
      readMountTable: async () => table,
      stat: async () => ({ dev: 16_777_237 }),
    });
    expect(await judge.eligible(16_777_237, '/Volumes/Ext/a.txt')).toBe(true);
    // 卸载 HFS+ 后挂 exFAT，内核复用同一 st.dev
    table = '/dev/disk9s1 on /Volumes/Ext (exfat, local)\n';
    expect(await judge.eligible(16_777_237, '/Volumes/Ext/a.txt')).toBe(false);
  });

  it('其它平台（win32 等）：恒返 false 且不触发 statfs / mount 探测', async () => {
    const statfs = vi.fn();
    const readMountTable = vi.fn();
    const stat = vi.fn();
    const judge = createVolumeJudge({
      platform: 'win32',
      statfs,
      readMountTable,
      stat,
    });
    expect(await judge.eligible(1, 'C:\\ws\\a.txt')).toBe(false);
    expect(statfs).not.toHaveBeenCalled();
    expect(readMountTable).not.toHaveBeenCalled();
    expect(stat).not.toHaveBeenCalled();
  });
});

describe('信息性实证锁：Linux / macOS 真实卷类型（CI 腿回填规范）', () => {
  it.runIf(process.platform === 'linux')(
    'Linux：statfs(os.tmpdir()).type 命中白名单且 createVolumeJudge 返回 true；/dev/shm 在场时为 tmpfs (0x01021994)',
    async () => {
      const tmp = tmpdir();
      const [info, st] = await Promise.all([statfs(tmp), stat(tmp)]);
      const fsType = info.type >>> 0;
      const expectedHex = [...CHECKPOINT_TRUSTED_LINUX_FS_TYPES].map((v) => `0x${v.toString(16)}`);
      console.log(
        `[checkpoint-volume-probe][linux] tmpdir=${tmp} dev=${st.dev} statfs.type=${info.type} (uint32=0x${fsType.toString(16)}) expected=${expectedHex.join(',')}`,
      );
      expect(CHECKPOINT_TRUSTED_LINUX_FS_TYPES.has(fsType)).toBe(true);
      expect(await createVolumeJudge().eligible(st.dev, tmp)).toBe(true);

      if (existsSync('/dev/shm')) {
        const [shmInfo, shmSt] = await Promise.all([statfs('/dev/shm'), stat('/dev/shm')]);
        const shmType = shmInfo.type >>> 0;
        console.log(
          `[checkpoint-volume-probe][linux] /dev/shm dev=${shmSt.dev} statfs.type=${shmInfo.type} (uint32=0x${shmType.toString(16)})`,
        );
        expect(shmType).toBe(0x01021994);
        expect(await createVolumeJudge().eligible(shmSt.dev, '/dev/shm')).toBe(true);
      }
    },
  );

  it.runIf(process.platform === 'darwin')(
    'macOS：os.tmpdir() 经真实 /sbin/mount 判定命中白名单本地卷且 createVolumeJudge 返回 true',
    async () => {
      const tmp = tmpdir();
      const [st, sfs, mountRes] = await Promise.all([stat(tmp), statfs(tmp), execFileAsync('/sbin/mount', [])]);
      const mounts = parseMountTable(mountRes.stdout);
      const matched: Array<{ mountpoint: string; fstype: string }> = [];
      for (const m of mounts) {
        if (!CHECKPOINT_TRUSTED_MAC_FS_NAMES.has(m.fstype)) continue;
        try {
          if ((await stat(m.mountpoint)).dev === st.dev) matched.push(m);
        } catch {
          // 忽略无法访问挂载点
        }
      }
      console.log(
        `[checkpoint-volume-probe][darwin] tmpdir=${tmp} dev=${st.dev} statfs.type(vfc_typenum)=${sfs.type} matched=${JSON.stringify(matched)}`,
      );
      expect(matched.length).toBeGreaterThanOrEqual(1);
      expect(await createVolumeJudge().eligible(st.dev, tmp)).toBe(true);
    },
  );
});
