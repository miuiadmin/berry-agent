/**
 * host/serve-daemon 编舞测试（批 13e-3）。
 *
 * 三动词分测——status/stop 全注入（假 fs/时钟/探活/信号——编舞纯逻辑零真
 * 进程）；spawner 注入假 spawn 面（argv/env/CHILD 标记收账，不触真 fs；
 * `--port` 人面旗标透传 18a-3' 例锁）；daemon child 主体走真件集成（真
 * runtime 真库 tmpdir + 真 createSdkHttpFace + faux provider——承
 * serve-entry.test 同款组合根形态；`--port` 人面全环〔webui 路由同面 +
 * 同面单 token〕18a-3' 例锁；face 本体 22 例单测
 * 在 sdk/http.test，此处锁编舞接线：pid 登记/token 披露/优雅停清足迹）。
 *
 * 真 spawn 真进程集成不在此（vitest 无 dist/tsx 直跑运行态）——实机联调归
 * 批 13e-3 落地后手动验证（诚实注记：spawn 编舞的进程边界由注入面覆盖）。
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { canonicalWorkspaceRoot } from '../context/index.js';
import { fauxProvider } from '../llm/index.js';
import type { Store } from '../persist/index.js';
import { createSdkHttpFace, type SdkHttpFaceHandle } from '../../plugins/sdk/index.js';

import { createCorePlugins } from './core-plugins.js';
import { createHostRuntime } from './runtime.js';
import {
  DAEMON_CHILD_ENV,
  clearDaemonFootprints,
  daemonCommandIsSelf,
  daemonPaths,
  probeDaemon,
  runDaemonServe,
  runServeStatus,
  runServeStop,
  spawnDaemonServe,
  writeDaemonPid,
  type DaemonChildHandle,
  type DaemonFs,
  type DaemonServeOptions,
} from './serve-daemon.js';

/** 内存假 fs（测试自持文件宇宙——真 fs 零触） */
function memFs(initial: Record<string, string> = {}): Required<DaemonFs> & { files: Map<string, string> } {
  const files = new Map<string, string>(Object.entries(initial));
  return {
    files,
    ensureDir: () => {},
    writeFile: (path, text) => files.set(path, text),
    readFile: (path) => {
      const text = files.get(path);
      if (text === undefined) throw new Error('ENOENT');
      return text;
    },
    tryUnlink: (path) => {
      files.delete(path);
    },
  };
}

describe('三足迹与 pid 登记原语', () => {
  it('daemonPaths 词面（02 数据域表 serve/ 行）', () => {
    const p = daemonPaths('/data');
    expect(p.dir).toBe(join('/data', 'serve'));
    expect(p.pidPath).toBe(join('/data', 'serve', 'daemon.pid'));
    expect(p.sockPath).toBe(join('/data', 'serve', 'daemon.sock'));
    expect(p.logPath).toBe(join('/data', 'serve', 'daemon.log'));
  });

  it('件内私有常量不进导出面（死码收口锁——六常量全仓零外部消费）', async () => {
    // 六常量（足迹词面四件 + 两时限窗）export 关键字已按「零外部消费 + API
    // 快照不在册」判据摘除——模块命名空间不应再出现这些键（防公开面回涨）。
    const mod = await import('./serve-daemon.js');
    for (const key of [
      'SERVE_DIR_BASENAME',
      'DAEMON_PID_BASENAME',
      'DAEMON_SOCK_BASENAME',
      'DAEMON_LOG_BASENAME',
      'STOP_SIGKILL_GRACE_MS',
      'SPAWN_CONFIRM_TIMEOUT_MS',
    ]) {
      expect(key in mod, `${key} 不应出现在模块导出面`).toBe(false);
    }
    // 对照组：真消费在场的面维持导出（main 分派层/测试消费族——防矫枉过正）
    expect('DAEMON_CHILD_ENV' in mod).toBe(true);
  });

  it('writeDaemonPid → probeDaemon 读回；clear 幂等双清', () => {
    const fs = memFs();
    const paths = daemonPaths('/data');
    writeDaemonPid(paths, { pid: 123, startedAt: 1000 }, fs);
    expect(probeDaemon(paths, () => true, fs)).toEqual({
      running: true,
      record: { pid: 123, startedAt: 1000 },
      malformed: false,
    });
    clearDaemonFootprints(paths, fs);
    clearDaemonFootprints(paths, fs); // 幂等
    expect(fs.files.has(paths.pidPath)).toBe(false);
    expect(fs.files.has(paths.sockPath)).toBe(false);
  });

  it('probeDaemon 四态：缺席/活/死/坏登记', () => {
    const paths = daemonPaths('/data');
    expect(probeDaemon(paths, () => true, memFs())).toEqual({ running: false, malformed: false });
    const fsLive = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":1}\n' });
    expect(probeDaemon(paths, () => true, fsLive).running).toBe(true);
    expect(probeDaemon(paths, () => false, fsLive)).toEqual({
      running: false,
      record: { pid: 123, startedAt: 1 },
      malformed: false,
    });
    const fsBad = memFs({ [paths.pidPath]: '{oops' });
    expect(probeDaemon(paths, () => true, fsBad).malformed).toBe(true);
    const fsBadPid = memFs({ [paths.pidPath]: '{"pid":"x"}' });
    expect(probeDaemon(paths, () => true, fsBadPid).malformed).toBe(true);
  });
});

describe('daemonCommandIsSelf（pid 复用防线判据——命令行双特征）', () => {
  it('真身形：bin 装机 / dev tsx / npx 缓存 realpath 均含 host/main 片判真（入口特征单源）', () => {
    // bin 装机形（npm 全局——入口特征 = 路径含 dist/src/host/main.js 片；
    // 07 §5 serve stop 条款批注 2026-10-19 挖掘 68 轮件 A：入口特征只认
    // host/main 单源——bin/npm/npx 各真形 argv[1] 解析后 realpath 均含该片段）
    expect(
      daemonCommandIsSelf('node /usr/local/lib/node_modules/berry-agent/dist/src/host/main.js serve --daemon'),
    ).toBe(true);
    // dev 形（tsx——入口 src/host/main.ts，含 host/main 片）
    expect(daemonCommandIsSelf('node /repo/node_modules/tsx/dist/cli.mjs /repo/src/host/main.ts serve --daemon')).toBe(
      true,
    );
    // npx 缓存形（~/.npm/_npx/<hash>/node_modules/ 下 realpath——同样含片段）
    expect(
      daemonCommandIsSelf('node /Users/x/.npm/_npx/e7ab1c0f/node_modules/berry-agent/dist/src/host/main.js serve'),
    ).toBe(true);
  });

  it('无关进程形：缺任一特征判非（拒误认）', () => {
    expect(daemonCommandIsSelf('npm run serve')).toBe(false); // serve 词在、入口特征缺席
    expect(daemonCommandIsSelf('nginx -c /etc/serve.conf')).toBe(false); // serve.conf 词界命中但非本宿主
    expect(daemonCommandIsSelf('node /repo/src/host/main.js tui')).toBe(false); // 入口在但非 serve 子命令
  });

  it('误杀洞红锁：数据目录路径排查形（tail/grep/vim 追 daemon 日志）判非——裸 berry-agent 子串备选废弃（修前 true 红）', () => {
    // 67→68 轮件 A（07 §5 serve stop 条款尾批注）：daemon 猝死（SIGKILL/OOM/
    // 掉电不走自清 closer）残留 pid 登记被系统复用给排查死 daemon 的第一动作
    // 族——命令行携带数据目录路径 ~/.berry-agent/serve/daemon.log，该路径同时
    // 命中词界 serve（serve 目录段）与 berry-agent 裸子串（修前备选特征），
    // 误判真身 → stop SIGTERM→10s 窗→SIGKILL 升格误杀无辜进程——违「宁漏停
    // 不误杀」。修法 = 入口特征只认 host/main 单源；废弃最坏形 = 异形入口漏认
    // （漏停可重启兜底，保守侧）
    expect(daemonCommandIsSelf('tail -f /Users/x/.berry-agent/serve/daemon.log')).toBe(false);
    expect(daemonCommandIsSelf('grep BUSY /Users/x/.berry-agent/serve/daemon.log')).toBe(false);
    expect(daemonCommandIsSelf('vim /Users/x/.berry-agent/serve/daemon.log')).toBe(false);
  });
});

describe('runServeStatus（只读探活——05 §6.6 豁免面）', () => {
  const paths = daemonPaths('/data');

  it('在跑：退 0 报 pid/uptime；无 token 会话数 n/a', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":1000}\n' });
    const lines: string[] = [];
    const code = await runServeStatus({
      dataDir: '/data',
      env: {},
      now: () => 61_000, // uptime 60s
      isAlive: () => true,
      identityCheck: () => true,
      fs,
      write: (line) => lines.push(line),
    });
    expect(code).toBe(0);
    expect(lines[0]).toContain('pid 123');
    expect(lines[0]).toContain('uptime 60s');
    expect(lines[0]).toContain('n/a');
  });

  it('显式 token 形态：经 sock 面查活跃会话数', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const lines: string[] = [];
    const code = await runServeStatus({
      dataDir: '/data',
      env: { BERRY_AGENT_SDK_TOKEN: 'tok' },
      now: () => 0,
      isAlive: () => true,
      identityCheck: () => true,
      fs,
      write: (line) => lines.push(line),
      fetchSessionCount: async (sockPath, token) => {
        expect(sockPath).toBe(paths.sockPath);
        expect(token).toBe('tok');
        return 3;
      },
    });
    expect(code).toBe(0);
    expect(lines[0]).toContain('活跃会话 3');
  });

  // —— 62 轮件 D 回归锁族：fetchSessionCount 缺省真 HTTP 腿。修前
  // ServeStatusOptions.fetchSessionCount 注释承诺「缺省真 HTTP」但全树零缺省
  // 实现、生产接线（main runServeStatus 只传 dataDir）零注入 → 可选链恒
  // undefined → sock 面真实可达仍恒报「n/a（sock 面不可达）」假诊断——
  // 「从未发起查询」不得伪报「查询失败」。
  describe('缺省真 HTTP 腿（62 轮件 D）', () => {
    // 真环资源账：per-test 造的 sock 服务端与临时目录统一 afterEach 清
    // （server.close + rmSync——sock 文件 close 不自删须显删）
    let server: Server | undefined;
    const dirs: string[] = [];
    afterEach(async () => {
      if (server !== undefined) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
        server = undefined;
      }
      for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
      dirs.length = 0;
    });

    it('真监听 + env token：不注入 fetchSessionCount → 缺省腿真查 GET /v1/sessions 报活跃会话数', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'daemon-status-live-'));
      dirs.push(dataDir);
      const paths = daemonPaths(dataDir);
      mkdirSync(paths.dir, { recursive: true }); // sock 监听前置：serve/ 目录须在场
      const token = 'tok-status-live';
      // 线观测位（服务端收账——鉴权头/路径在锁 ① 核；请求没真发出则观测位空）
      const seen: { auth?: string; url?: string } = {};
      const srv: Server = createServer((req, res) => {
        seen.auth = req.headers.authorization;
        seen.url = req.url;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify([{ id: 'a' }, { id: 'b' }]));
      });
      server = srv;
      await new Promise<void>((resolve) => srv.listen(paths.sockPath, resolve));
      const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
      const lines: string[] = [];
      const code = await runServeStatus({
        dataDir,
        env: { BERRY_AGENT_SDK_TOKEN: token },
        now: () => 0,
        isAlive: () => true,
        identityCheck: () => true,
        fs,
        write: (l) => lines.push(l),
        // 刻意不注入 fetchSessionCount——锁的就是缺省真腿（修前可选链恒 undefined）
      });
      expect(code).toBe(0);
      // 修前红锚：修前该行是「活跃会话 n/a（sock 面不可达）」——可达伪报不可达
      expect(lines[0]).toContain('活跃会话 2');
      expect(seen.auth).toBe(`Bearer ${token}`); // 缺省腿真发了查询（非伪报）
      expect(seen.url).toBe('/v1/sessions');
    });

    it('真帧形（kind sessions + total 全量位）+ 版本头：对真 daemon 应答形可用，计数取 total', async () => {
      // 真 daemon 的 GET /v1/sessions 应答不是裸数组而是 sessions 帧
      // （{kind:'sessions', sessions:[…], total:全量}——protocol.ts
      // SdkSessionsFrame：total 服务端恒发，sessions 是最近 100 截断窗）；
      // 且面级 versionGate 每请求必携 x-sdk-protocol（缺席即 400 拒）。裸数组
      // 例只锁腿真通，本例锁生产真形两契约：帧形计数 + 版本头在场。
      const dataDir = mkdtempSync(join(tmpdir(), 'daemon-status-frame-'));
      dirs.push(dataDir);
      const paths = daemonPaths(dataDir);
      mkdirSync(paths.dir, { recursive: true });
      const token = 'tok-status-frame';
      const seen: { auth?: string; url?: string; proto?: string | string[] } = {};
      const srv: Server = createServer((req, res) => {
        seen.auth = req.headers.authorization;
        seen.url = req.url;
        seen.proto = req.headers['x-sdk-protocol'];
        res.writeHead(200, { 'content-type': 'application/json' });
        // 截断窗只 1 条、全量 7——计数须取 total 位（sessions.length 会误报 1）
        res.end(JSON.stringify({ kind: 'sessions', sessions: [{ id: 'a' }], total: 7 }));
      });
      server = srv;
      await new Promise<void>((resolve) => srv.listen(paths.sockPath, resolve));
      const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
      const lines: string[] = [];
      const code = await runServeStatus({
        dataDir,
        env: { BERRY_AGENT_SDK_TOKEN: token },
        now: () => 0,
        isAlive: () => true,
        identityCheck: () => true,
        fs,
        write: (l) => lines.push(l),
      });
      expect(code).toBe(0);
      expect(lines[0]).toContain('活跃会话 7'); // total 全量位优先（截断窗不缩水计数）
      expect(seen.proto).toBe('1'); // 版本头每请求必携（缺席真面即 400 拒）
      expect(seen.url).toBe('/v1/sessions');
    });

    it('sock 面不可达：缺省腿折 undefined 如实 n/a 且不挂起（错误径快返）', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'daemon-status-dead-'));
      dirs.push(dataDir);
      const paths = daemonPaths(dataDir);
      // 无监听：sock 路径连不通（connect ENOENT 快返径）；pid 登记在场使探活路
      // 走到查询位。per-test 时限 10s 帽（腿内 5s 帽的外层兜底——不挂起证）
      const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
      const lines: string[] = [];
      const code = await runServeStatus({
        dataDir,
        env: { BERRY_AGENT_SDK_TOKEN: 'tok-status-dead' },
        now: () => 0,
        isAlive: () => true,
        identityCheck: () => true,
        fs,
        write: (l) => lines.push(l),
      });
      expect(code).toBe(0);
      expect(lines[0]).toContain('n/a（sock 面不可达）'); // 如实降级不炸不挂
    }, 10_000);

    it('构造子同步抛形（token 含换行）：不炸 status 面——退 0 如实 n/a（63 轮件 A）', async () => {
      // Node ClientRequest 构造子同步校验 header 值：authorization 值含
      // 控制字符（token 尾随换行）即同步抛 ERR_INVALID_CHAR——executor 内
      // 同步抛由 Promise 构造子收折为拒绝（闸 A 勘正——非同步上抛），调用
      // 位 await 再抛。修前红锚：await runServeStatus 直接拒
      // （ERR_INVALID_CHAR 崩）→ status 命令伪「未跑」档；修后构造失败也是
      // 查询失败形，同折 undefined 如实 n/a。
      // 无需起服务端——构造子抛在连接发起前，sock 路径真身无关。
      const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
      const lines: string[] = [];
      const code = await runServeStatus({
        dataDir: '/data',
        env: { BERRY_AGENT_SDK_TOKEN: 'tok-status-crlf\n' },
        now: () => 0,
        isAlive: () => true,
        identityCheck: () => true,
        fs,
        write: (l) => lines.push(l),
      });
      expect(code).toBe(0);
      expect(lines[0]).toContain('n/a（sock 面不可达）'); // 如实降级不炸命令面
    });
  });

  it('未跑退 1；坏登记同码 1 且注记可清', async () => {
    const lines: string[] = [];
    expect(
      await runServeStatus({ dataDir: '/data', env: {}, now: () => 0, fs: memFs(), write: (l) => lines.push(l) }),
    ).toBe(1);
    expect(lines[0]).toContain('未运行');
    const fsBad = memFs({ [paths.pidPath]: 'junk' });
    expect(
      await runServeStatus({ dataDir: '/data', env: {}, now: () => 0, fs: fsBad, write: (l) => lines.push(l) }),
    ).toBe(1);
    expect(lines[1]).toContain('损坏');
  });

  // —— pid 复用防线（第十五役 α3：探活过 ≠ 真身——身份核验）——
  it('pid 复用形：探活过但命令行非本宿主 daemon → 如实报未运行退 1', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const lines: string[] = [];
    const code = await runServeStatus({
      dataDir: '/data',
      env: {},
      now: () => 0,
      isAlive: () => true, // 登记的 pid 现在是个活进程——但已被系统复用给无关程序
      identityCheck: () => false, // 身份核验不匹配（真跑形 = ps 命令行判据）
      fs,
      write: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines[0]).toContain('未运行');
  });
});

describe('runServeStop（SIGTERM → 待退出 → 清登记）', () => {
  const paths = daemonPaths('/data');

  it('未运行：清残留登记幂等退 0', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n', [paths.sockPath]: '' });
    const lines: string[] = [];
    const code = await runServeStop({
      dataDir: '/data',
      isAlive: () => false,
      fs,
      write: (l) => lines.push(l),
      sleep: async () => {},
    });
    expect(code).toBe(0);
    expect(fs.files.has(paths.pidPath)).toBe(false); // 残留已清
    expect(fs.files.has(paths.sockPath)).toBe(false);
  });

  it('优雅路：TERM → 进程退 → 清登记退 0', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const signals: Array<[number, string]> = [];
    let alive = true;
    const lines: string[] = [];
    const code = await runServeStop({
      dataDir: '/data',
      isAlive: () => alive,
      identityCheck: () => true,
      fs,
      signal: (pid, sig) => {
        signals.push([pid, sig]);
        alive = false; // TERM 即退（优雅路）
      },
      sleep: async () => {},
      now: () => 0,
      write: (l) => lines.push(l),
    });
    expect(code).toBe(0);
    expect(signals).toEqual([[123, 'SIGTERM']]);
    expect(lines.at(-1)).toContain('已停');
  });

  it('升格路：TERM 不退 → 10s 窗尽 → SIGKILL → 清登记退 0', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const signals: string[] = [];
    let alive = true;
    let clock = 0;
    const code = await runServeStop({
      dataDir: '/data',
      isAlive: () => alive,
      identityCheck: () => true,
      fs,
      signal: (_pid, sig) => {
        signals.push(sig);
        if (sig === 'SIGKILL') alive = false; // 只认 KILL
      },
      sleep: async () => {
        clock += 200; // 步进钟：每等待步 200ms——TERM 后 50 步过 10s 窗
      },
      now: () => clock,
      write: () => {},
    });
    expect(code).toBe(0);
    expect(signals).toEqual(['SIGTERM', 'SIGKILL']);
  });

  // —— pid 复用防线（第十五役 α3：宁漏停不误杀）——
  it('pid 复用形：探活过但身份不匹配 → 不发信号 + 清残留登记退 0', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const signals: string[] = [];
    let clock = 0;
    const code = await runServeStop({
      dataDir: '/data',
      isAlive: () => true, // pid 活——但已被复用给无关进程
      identityCheck: () => false, // 身份不匹配 → 视同未跑（原 daemon 必已死）
      fs,
      signal: (_pid, sig) => signals.push(sig),
      sleep: async () => {
        clock += 2000; // 步进钟（修前跑红也要可终止——身份消费缺席时窗尽可达）
      },
      now: () => clock,
      write: () => {},
    });
    expect(code).toBe(0);
    expect(signals).toEqual([]); // 修前红：SIGTERM 已发向无辜进程
    expect(fs.files.has(paths.pidPath)).toBe(false); // 残留登记仍清
  });

  it('升格再验：TERM 后 pid 易主（复用）→ 跳过 SIGKILL 只清登记退 0', async () => {
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":0}\n' });
    const signals: string[] = [];
    let clock = 0;
    let self = true; // 发 TERM 时还是真身；优雅窗尽时 daemon 已退、pid 被复用
    const code = await runServeStop({
      dataDir: '/data',
      isAlive: () => true, // 复用进程恒活——探活面看不见 daemon 已死
      identityCheck: () => self,
      fs,
      signal: (_pid, sig) => signals.push(sig),
      sleep: async () => {
        clock += 2000; // 快进过 10s 优雅窗
        self = false; // 窗尽时刻身份翻非（pid 已易主）
      },
      now: () => clock,
      write: () => {},
    });
    expect(code).toBe(0);
    expect(signals).toEqual(['SIGTERM']); // 修前红：SIGKILL 打向复用进程
  });
});

describe('spawnDaemonServe（spawner 编舞——注入面）', () => {
  const baseEnv = { PATH: '/usr/bin' };

  it('win32 诚实拒退 1（07 §5 不背书同裁）', async () => {
    const lines: string[] = [];
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      platform: 'win32',
      env: baseEnv,
      writeErr: (l) => lines.push(l),
      sleep: async () => {},
    });
    expect(code).toBe(1);
    expect(lines[0]).toContain('win32');
  });

  it('开面判定预拦：非回环 --sdk-host 无 token 退 2 不 spawn', async () => {
    const spawns: unknown[][] = [];
    const lines: string[] = [];
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, sdkHost: '192.168.1.5', debug: false },
      dataDir: '/data',
      env: baseEnv,
      spawnFn: (...args: unknown[]) => {
        spawns.push(args);
        throw new Error('不应 spawn');
      },
      writeErr: (l) => lines.push(l),
      sleep: async () => {},
    });
    expect(code).toBe(2);
    expect(spawns).toHaveLength(0);
    expect(lines[0]).toContain('BERRY_AGENT_SDK_TOKEN');
  });

  it('正常拉起：argv 传 daemon 形实消费旗标（--debug 不转发）+ env CHILD 标记；pid 登记现即退 0', async () => {
    const fs = memFs();
    const paths = daemonPaths('/data');
    const spawns: Array<{
      cmd: string;
      args: string[];
      opts: { env: Record<string, string | undefined>; logPath: string };
    }> = [];
    let clock = 0;
    const code = await spawnDaemonServe({
      // debug: true 是防御锚：parseServe 已 --daemon × --debug 互斥拒收（产
      // 线不可达态），此处故意注入锁「即便到达 spawner 也不转发」——child
      // 恒 env-only 零旗标面（第八轮深扫 C2 随迁：修前 '--debug' 在 argv）
      flags: { daemon: true, noDelta: true, sdkPort: 8080, debug: true },
      dataDir: '/data',
      env: baseEnv,
      self: { execPath: 'node-bin', mainPath: 'main.js' }, // 自镜像注入（不触真进程）
      spawnFn: (cmd, args, opts) => {
        spawns.push({ cmd, args: [...args], opts });
        // 假 child 即刻写 pid 登记（模拟 child 起活——归属比对须同形：child
        // 侧写真 process.pid，假件登记 pid 须与句柄 pid 一致）
        writeDaemonPid(paths, { pid: 999, startedAt: 0 }, fs);
        return fakeChild(999);
      },
      isAlive: () => true,
      fs,
      now: () => clock,
      sleep: async () => {
        clock += 100;
      },
      writeErr: () => {},
    });
    expect(code).toBe(0);
    expect(spawns).toHaveLength(1);
    expect(spawns[0]!.cmd).toBe('node-bin');
    // --debug 不在 argv（env-only 对称封口——第八轮深扫 C2 随迁断言）
    // 数据目录逐次位随 argv 下发（2026-12-11 多开与指纹批）：修前 child 落回
    // env/缺省目录、spawner 却在 dataDir 探登记——起活确认恒失败或旧 daemon 冒认
    expect(spawns[0]!.args).toEqual([
      'main.js',
      'serve',
      '--daemon',
      '--data-dir',
      '/data',
      '--sdk-port',
      '8080',
      '--no-delta',
    ]);
    expect(spawns[0]!.args).not.toContain('--debug');
    expect(spawns[0]!.opts.env[DAEMON_CHILD_ENV]).toBe('1'); // 防递归标记
    expect(spawns[0]!.opts.env.PATH).toBe('/usr/bin'); // 原 env 透传
    expect(spawns[0]!.opts.logPath).toBe(paths.logPath); // stderr 重定向位
  });

  it('无 dataDir 时 argv 不带 --data-dir（缺席不虚构——child 走自己的 env 梯子）', async () => {
    const fs = memFs();
    const spawns: string[][] = [];
    // 时钟递进（真实 spawner 语义）：本用例只断言 argv 形状，child 登记故意
    // 落在别的目录 → 起活确认窗到点走「未起」腿，argv 断言先于退码取值
    let clock = 0;
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      dataDir: undefined,
      env: baseEnv,
      self: { execPath: 'node-bin', mainPath: 'main.js' },
      spawnFn: (_cmd, args) => {
        spawns.push([...args]);
        return fakeChild(4242);
      },
      isAlive: () => true,
      fs,
      now: () => clock,
      sleep: async () => {
        clock += 60_000;
      },
      writeErr: () => {},
    });
    expect(code).toBe(1); // 登记缺席 → 未起腿（本用例不考起活，只考 argv）
    expect(spawns[0]).toEqual(['main.js', 'serve', '--daemon']);
  });

  it("`--port` 透传（18a-3'）：人面旗标 argv 先于 SDK 面族——child 侧同参组态", async () => {
    const fs = memFs();
    const paths = daemonPaths('/data');
    const spawns: Array<{ args: string[] }> = [];
    let clock = 0;
    const code = await spawnDaemonServe({
      flags: { daemon: true, port: 7860, noDelta: false, debug: false },
      dataDir: '/data',
      env: baseEnv,
      self: { execPath: 'node-bin', mainPath: 'main.js' },
      spawnFn: (_cmd, args) => {
        spawns.push({ args: [...args] });
        // 归属比对须同形：登记 pid 与句柄 pid 一致（承「正常拉起」例注）
        writeDaemonPid(paths, { pid: 999, startedAt: 0 }, fs);
        return fakeChild(999);
      },
      isAlive: () => true,
      fs,
      now: () => clock,
      sleep: async () => {
        clock += 100;
      },
      writeErr: () => {},
    });
    expect(code).toBe(0);
    // 数据目录逐次位先于其余人面旗标（2026-12-11 多开与指纹批——argv 序：
    // 目录 → port → SDK 面族 → no-delta）
    expect(spawns[0]!.args).toEqual(['main.js', 'serve', '--daemon', '--data-dir', '/data', '--port', '7860']);
  });

  it('child 秒死：转发退出码 + daemon.log 尾行转述', async () => {
    const paths = daemonPaths('/data');
    const fs = memFs({ [paths.logPath]: '行一\n启动失败：数据目录已有活跃进程\n行三\n' });
    const lines: string[] = [];
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      dataDir: '/data',
      env: baseEnv,
      spawnFn: () => fakeChild(undefined, 1), // spawn 即败形态（pid 缺席 + exitCode 1）
      isAlive: () => false,
      fs,
      now: () => 0,
      sleep: async () => {},
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines[0]).toContain('码 1');
    expect(lines[1]).toContain('启动失败：数据目录已有活跃进程'); // 尾行转述（≤3 行）
  });

  it('旧 daemon 在场掩盖路：登记非本次 child 所写——child 撞 BUSY 秒死须转发退码 + 转述 log 尾行（修前误报「已起」退 0）', async () => {
    // host-assembly#1 修前红：旧 daemon 完整在跑（serve/daemon.pid 登记在场且
    // pid 活——writeDaemonPid 在 face.start 后写）时，第二调用方 `serve --daemon`
    // spawn 的新 child 撞 active.json 单活跃机标记 HOST_DATA_DIR_BUSY 秒死——
    // 修前起活循环首轮 probe.running 命中旧 pid 即报「已起」退 0，child 退码与
    // daemon.log 尾行 BUSY 细目被静默吞（07 §1 进程模型「响亮拒绝优于静默双写」
    // + §5「第二调用方 spawn serve 撞在场 daemon = 既有 HOST_DATA_DIR_BUSY」）。
    const paths = daemonPaths('/data');
    const fs = memFs({
      [paths.pidPath]: '{"pid":123,"startedAt":1}\n', // 旧 daemon 登记（isAlive 恒 true → 活）
      [paths.logPath]: 'daemon 运行失败：数据目录已有活跃进程（pid 123，启动于 2026-09-21T00:00:00.000Z）\n',
    });
    const lines: string[] = [];
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      dataDir: '/data',
      env: baseEnv,
      spawnFn: () => fakeChild(undefined, 1), // 新 child 即退 1（BUSY 秒死形）
      isAlive: () => true,
      fs,
      now: () => 0,
      sleep: async () => {},
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(1); // 转发 child 退码（修前 0——旧登记冒认起活）
    expect(lines[0]).toContain('码 1');
    expect(lines[1]).toContain('已有活跃进程'); // BUSY 细目经 log 尾行转述达调用方
  });

  it('起活归属判据：旧 daemon 登记在场而本次 child 未登记未退——不冒认已起，超窗退 1（修前误报退 0）', async () => {
    // 归属判据另一半：登记在场且活、但非本次 child 所写、child 又没退（组装中/
    // 挂起形）——不得把旧登记冒认成本次起活（修前首轮即「已起」退 0）。
    const paths = daemonPaths('/data');
    const fs = memFs({ [paths.pidPath]: '{"pid":123,"startedAt":1}\n' });
    const lines: string[] = [];
    let clock = 0;
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      dataDir: '/data',
      env: baseEnv,
      spawnFn: () => fakeChild(777), // child 活着但从不写自己的 pid 登记
      isAlive: () => true,
      fs,
      now: () => clock,
      sleep: async () => {
        clock += 1_000; // 步进钟速过 10s 窗
      },
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(1); // 超窗（修前 0——旧登记冒认）
    expect(lines[0]).toContain('超窗');
  });

  it('起活确认超窗：pid 登记未现退 1', async () => {
    const fs = memFs();
    const lines: string[] = [];
    let clock = 0;
    const code = await spawnDaemonServe({
      flags: { daemon: true, noDelta: false, debug: false },
      dataDir: '/data',
      env: baseEnv,
      spawnFn: () => fakeChild(777), // child 活着但从不写 pid 登记
      isAlive: () => true,
      fs,
      now: () => clock,
      sleep: async () => {
        clock += 1_000; // 步进钟速过 10s 窗
      },
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines[0]).toContain('超窗');
  });

  it('敏感产物落盘 0600（05 §6.6——59 轮 L3 批扩列）：缺省 spawnFn 建 daemon.log 建即仅属主可读写（token 披露位）', async () => {
    // 修前红：openSync(logPath,'a') 缺省 mode（umask 022 下 0644）——daemon.log
    // 是 token 披露位（child stderr 重定向落点：自动生成档 token 披露行 + webui
    // 开面令牌一次性披露行的 daemon 形落点——明文鉴权材料），05 §6.6 敏感产物
    // 族恒 0600。mode 锁须走产码缺省 spawnFn（logFd 开落在缺省实现内——注入
    // 假 spawn 不触真 fs；件头「不触真 fs」注记的受控例外——本例即产码真开
    // 文件位）：自镜像指向 /usr/bin/true（忽略 argv 即退——真 spawn 真进程但
    // 零 daemon 行为，日志建立即断），退码不定形（即退/超窗两路均收敛）不锁。
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-log-mode-'));
    try {
      let clock = 0;
      await spawnDaemonServe({
        flags: { daemon: true, noDelta: false, debug: false },
        dataDir,
        env: baseEnv,
        self: { execPath: '/usr/bin/true', mainPath: 'noop' },
        isAlive: () => false,
        now: () => clock,
        sleep: async () => {
          clock += 1_000; // 步进钟速过 10s 确认窗
          await new Promise((resolve) => setImmediate(resolve)); // 让事件循环真转（child exit 事件可达）
        },
        writeErr: () => {},
      });
      const paths = daemonPaths(dataDir);
      expect(existsSync(paths.logPath)).toBe(true); // 缺省 spawnFn 真开日志
      expect(statSync(paths.logPath).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

/** 假 child 句柄（pid 在场形态/即败形态两档） */
function fakeChild(pid: number | undefined, exitCode: number | null = null): DaemonChildHandle {
  const handle: DaemonChildHandle = {
    pid,
    exitCode,
    once: (_event, listener) => {
      if (pid === undefined) listener(exitCode); // 即败形态同步退
      return handle;
    },
    unref: () => {},
  };
  return handle;
}

/* ---------------- daemon child 主体（真件集成） ---------------- */

/** 真占位 TCP 口（C4/E15 族——内核指派 0 口后持有不关：EADDRINUSE 确定性拒形） */
async function occupyTcpPort(): Promise<{ port: number; close(): Promise<void> }> {
  const server: Server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr === null || typeof addr === 'string') {
        server.close();
        reject(new Error('address 非 TCP 形（占位端口基建异常）'));
        return;
      }
      resolve({ port: addr.port, close: () => new Promise<void>((r) => server.close(() => r())) });
    });
  });
}

describe('runDaemonServe（真 runtime + 真 face 全环）', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  it('开面判定拒：非回环 sdkHost 无 token 退 2（不组装运行时）', async () => {
    const lines: string[] = [];
    const code = await runDaemonServe({
      flags: { noDelta: false, sdkHost: '192.168.1.5' },
      dataDir: '/nonexistent-but-unused', // judge 先于 runtime——不触
      env: {},
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(2);
    expect(lines[0]).toContain('BERRY_AGENT_SDK_TOKEN');
  });

  it('env 双载体回落：SDK_HOST 旗标缺席时 env 补位进三防线（07 §5 三名）', async () => {
    // env BERRY_AGENT_SDK_HOST 非回环 + 无 token → judge 拒启退 2——证明
    // env 补位经 daemonListenConfig 进 config、同走 judgeListenConfig 执法
    const lines: string[] = [];
    const code = await runDaemonServe({
      flags: { noDelta: false },
      dataDir: '/nonexistent-but-unused', // judge 先于 runtime——不触
      env: { BERRY_AGENT_SDK_HOST: '192.168.1.5' },
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(2);
    expect(lines[0]).toContain('BERRY_AGENT_SDK_TOKEN');
  });

  it('env 双载体回落：SDK_PORT 坏值 fail-loud（lane 帽同律——字串全串判）', async () => {
    await expect(
      runDaemonServe({
        flags: { noDelta: false },
        dataDir: '/nonexistent-but-unused',
        env: { BERRY_AGENT_SDK_PORT: '8080x' },
        writeErr: () => {},
      }),
    ).rejects.toThrow(/BERRY_AGENT_SDK_PORT/);
  });

  it('env 双载体回落：SDK_PORT 域外值拒（99999——范围判对齐旗标路 positiveInt upTo:65535）', async () => {
    // 修前红锚：原 /^\d+$/ 全串判放行 99999 → 坏值推迟到运行期 listen 报错
    // （旗标路 --sdk-port 在解析期即用法错退 2——两路不对称）。SDK_HOST 借
    // 非回环无 token 造「若过闸必退 2」的确定性出口：过闸即 resolves(2)、
    // 拒启即 rejects——两态可辨，不 boot 任何运行时
    await expect(
      runDaemonServe({
        flags: { noDelta: false },
        dataDir: '/nonexistent-but-unused',
        env: { BERRY_AGENT_SDK_PORT: '99999', BERRY_AGENT_SDK_HOST: '192.168.1.5' },
        writeErr: () => {},
      }),
    ).rejects.toThrow(/BERRY_AGENT_SDK_PORT/);
  });

  it('env 双载体回落：SDK_PORT 域内值过闸（8080 到 judge 层执法——不因扩范围误伤）', async () => {
    // 8080 过 readSdkPortEnv → 真被消费进 config 走到 judgeListenConfig：
    // 非回环 × 无 token 退 2（证明域内值不被范围判误拒）
    const lines: string[] = [];
    const code = await runDaemonServe({
      flags: { noDelta: false },
      dataDir: '/nonexistent-but-unused',
      env: { BERRY_AGENT_SDK_PORT: '8080', BERRY_AGENT_SDK_HOST: '192.168.1.5' },
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(2);
    expect(lines[0]).toContain('BERRY_AGENT_SDK_TOKEN');
  });

  it('旗标恒胜出：sdkPort 旗标在场短路 env 坏值（env 位不被消费即不炸）', async () => {
    // 胜出序负证：env 坏 port 若被读取即 RangeError；旗标在场时不读 env
    // port → 走 judge 正常路径（借 SDK_HOST 非回环无 token 造退 2 出口）
    const lines: string[] = [];
    const code = await runDaemonServe({
      flags: { noDelta: false, sdkPort: 8080 },
      dataDir: '/nonexistent-but-unused',
      env: { BERRY_AGENT_SDK_PORT: '8080x', BERRY_AGENT_SDK_HOST: '192.168.1.5' },
      writeErr: (l) => lines.push(l),
    });
    expect(code).toBe(2);
    expect(lines[0]).toContain('BERRY_AGENT_SDK_TOKEN');
  });

  it('装载面活（批 19a-3 迁 assembly 公共段）：坏形清单 fail-loud 退 1——拒在 face 起前', async () => {
    const faux = fauxProvider({ provider: 'faux-daemon2', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-data-'));
    dirs.push(dataDir);
    writeFileSync(join(dataDir, 'enabled.yaml'), 'plugins: [ Oops'); // 启用清单损坏 = 用户可自修配置错
    const lines: string[] = [];
    let faceStarted = false;
    const code = await runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon2/m1',
      env: {},
      writeErr: (l) => lines.push(l),
      // face 工厂换哨兵：装载拒启档 face 不应被建（迁移前直调栈不读清单——本例即装载真跑回归锁）
      faceFactory: (() => {
        faceStarted = true;
        throw new Error('face 不应装配');
      }) as unknown as NonNullable<DaemonServeOptions['faceFactory']>,
    });
    expect(code).toBe(1); // 干净退出档（不写 crash.log）
    expect(faceStarted).toBe(false);
    expect(lines[0]).toContain('启动失败'); // 装配失败档归一文案
  });

  it('sdk 件缺席拒启（批 19e——07 §5 daemon 拒启律）：kit 缺席 → 退 2 + face 不建 + 运行时收口', async () => {
    const faux = fauxProvider({ provider: 'faux-daemon3', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-data-'));
    dirs.push(dataDir);
    const lines: string[] = [];
    let faceStarted = false;
    const code = await runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon3/m1',
      env: {},
      writeErr: (l) => lines.push(l),
      // 注册表覆盖：15 件减 core:sdk（enabled.yaml 禁用形同构——kit 缺席执法面）
      corePlugins: createCorePlugins({ dataDir }).filter((ref) => ref.name !== 'sdk'),
      faceFactory: (() => {
        faceStarted = true;
        throw new Error('face 不应装配');
      }) as unknown as NonNullable<DaemonServeOptions['faceFactory']>,
    });
    expect(code).toBe(2); // 与开面判定拒启同码族（配置档干净退出）
    expect(faceStarted).toBe(false);
    expect(lines.some((l) => l.includes('daemon 需要 core:sdk 插件提供 Web 服务'))).toBe(true);
  });

  it('sdkPort 端口占用：干净退 1 +「HTTP 面启动失败」呈报 + pid 不登记（失败先于 writeDaemonPid 位）', async () => {
    // C4③ 开面失败形回归锁：sdk TCP 口被占（真占位口——EADDRINUSE 确定性
    // 拒形，非 flaky）→ face.start catch 路退 1 + writeErr 一行 + 优雅收
    // runtime。主断言之一 pidPath 不在场：writeDaemonPid 在 face.start 之后
    // （:483）——失败形不得登记 pid（登记即骗 spawner「起活」）。
    // 注：sock 足迹不判（死迹自愈律——重试/EADDRINUSE 段 :952-959 自清，
    // 非本例行为锚）；done 自然 resolve 即证 runtime.shutdown 收口完成。
    const occupied = await occupyTcpPort();
    const faux = fauxProvider({ provider: 'faux-daemon-busy', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-busy-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    try {
      const code = await runDaemonServe({
        flags: { noDelta: false, sdkPort: occupied.port },
        dataDir,
        providers: [faux.provider],
        model: 'faux-daemon-busy/m1',
        env: {},
        writeErr: (l) => lines.push(l),
      });
      expect(code).toBe(1); // face 启动失败档（干净退出——非 crash 形）
      expect(lines.some((l) => l.includes('HTTP 面启动失败'))).toBe(true); // 归一文案（固定串非 AI 文本）
      expect(existsSync(paths.pidPath)).toBe(false); // 失败先于登记位——不骗 spawner
    } finally {
      await occupied.close();
    }
  });

  it('双开拒：既有 daemon 占标记在场 → 退 1 + stderr 含 BUSY 细目（spawner 尾行转述的真源闭环）', async () => {
    // E15 单活跃机双开拒回归锁：真 createHostRuntime 持 active.json 标记
    // （pid 活 = 本测试进程）→ 第二次 runDaemonServe 装配段 createHostRuntime
    // 即 acquireActiveMarker 抛 HOST_DATA_DIR_BUSY → assembly 档归一呈报
    // 「启动失败：数据目录已有活跃进程（pid …）」退 1。spawner 腿的尾行
    // 转述（daemon.log 尾行即此 writeErr 面）——本例锁的就是被转述真源。
    const faux = fauxProvider({ provider: 'faux-daemon-dbl', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-dbl-data-'));
    dirs.push(dataDir);
    const first = createHostRuntime({ dataDir }); // 占标记方（启动序① acquireActiveMarker）
    const lines: string[] = [];
    try {
      const code = await runDaemonServe({
        flags: { noDelta: false },
        dataDir, // 同数据目录——双开撞标记
        providers: [faux.provider],
        model: 'faux-daemon-dbl/m1',
        env: {},
        writeErr: (l) => lines.push(l),
      });
      expect(code).toBe(1); // 启动失败档退出码（非崩溃形不写 crash.log）
      expect(lines.join('\n')).toContain('已有活跃进程'); // BUSY 细目真源（单活跃机 05 §6.6）
      expect(lines.join('\n')).toContain(String(process.pid)); // 细目含占方 pid——转述可归因
    } finally {
      await first.shutdown(); // 释放标记（否则后续同 dataDir 例被本例卡死）
    }
  });

  it('全环：face 起 → pid 登记 + token 披露 → shutdown 优雅停清足迹退 0', async () => {
    const faux = fauxProvider({ provider: 'faux-daemon', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;

    const done = runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon/m1',
      env: {},
      heartbeatIntervalMs: 60,
      onRuntime: (runtime) => {
        runtimeShutdown = () => runtime.shutdown();
      },
      writeErr: (l) => lines.push(l),
    });

    // 就绪等待：pid 登记现 + 就绪披露行达（10s 窗轮询）
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = existsSync(paths.pidPath) && lines.some((l) => l.includes('daemon 就绪'));
    }
    expect(ready, `就绪行：${lines.join(' / ')}`).toBe(true);
    expect(lines.some((l) => l.startsWith('daemon token'))).toBe(true); // 自动生成档披露
    const pidText = JSON.parse(readFileSync(paths.pidPath, 'utf8')) as { pid: number };
    expect(pidText.pid).toBe(process.pid);

    // 优雅停：runtime 六步退出序触发 closer（face.stop + 清足迹）→ 返回 0
    await runtimeShutdown!();
    await expect(done).resolves.toBe(0);
    expect(existsSync(paths.pidPath)).toBe(false); // 足迹自清
    expect(existsSync(paths.sockPath)).toBe(false); // face sockOwned 自清
  });

  // —— 停机序竞速族（第九轮 laneA——α1 同族竞速的 daemon 门）——
  it('停机序竞速：done 不在六步收口前落定（resolveExit 挂六步尽尾结算）', async () => {
    // 修前红：sdk-http-face closer 内直接 resolveExit(0)——drain 步② 内即落定，
    // 四层 async 返回链（runDaemonServe→dispatchCli→main）上 main 尾硬
    // process.exit(code) 先于 ③ flush/④ session_shutdown/⑤ disposers/⑥ 关库
    // 完成（write-behind 尾批丢失）。正形（承 serve-entry 前台形同款）：结算挂
    // shutdown 在飞 promise 的 .then——幂等二调共享同柄，恰在六步收口尾结算。
    // 断言形：done 落定时刻快照 ⑥ 关库进入 flag（shadow close 记序）——修前
    // 快照 false、修后 true。
    const faux = fauxProvider({ provider: 'faux-daemon-race', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-race-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;
    let closeEntered = false; // ⑥ 关库进入记序（shadow 位——置位即证 ③④⑤ 已过）
    let doneSawCloseEntered: boolean | undefined; // done 落定时刻的 flag 快照
    const done = runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon-race/m1',
      env: {},
      heartbeatIntervalMs: 60,
      onRuntime: (runtime) => {
        runtimeShutdown = () => runtime.shutdown();
        // ⑥ 关库 shadow 记序（自有属性遮蔽原型——承 runtime.test flush 同款
        // 注入法）：入口置 flag；shutdown 在飞体 await close 之后才 resolve，
        // flag 必先于六步尽的 .then 结算
        const persistence = runtime.persistence as { close: () => Promise<void> };
        const origClose = persistence.close.bind(runtime.persistence);
        persistence.close = async () => {
          closeEntered = true;
          await origClose();
        };
      },
      writeErr: (l) => lines.push(l),
    });
    done.then(() => {
      doneSawCloseEntered = closeEntered; // 落定时刻快照（时序断言的载体）
    });
    // 就绪等待：pid 登记 + 就绪披露行（承全环例式）
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = existsSync(paths.pidPath) && lines.some((l) => l.includes('daemon 就绪'));
    }
    expect(ready, `就绪行：${lines.join(' / ')}`).toBe(true);
    await runtimeShutdown!();
    await expect(done).resolves.toBe(0);
    expect(doneSawCloseEntered).toBe(true); // 修前红：drain 步② 内即落定 → false
    expect(existsSync(paths.pidPath)).toBe(false); // 足迹自清（承全环例式）
  });

  it('落盘失败折 1：③ flush 抛错 → done resolves 1（shutdownFlushFailure 观测位消费）', async () => {
    // 修前红：closer 恒 resolveExit(0)——05 §6.3#6「flush 失败 = 退出非零码」在
    // daemon 路径永不生效（serve-entry 前台形同款折位缺失）。修后：六步尽尾
    // 结算读 runtime.shutdownFlushFailure——落盘两步任一失败折 1。
    const faux = fauxProvider({ provider: 'faux-daemon-ff', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-ff-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;
    const done = runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon-ff/m1',
      env: {},
      heartbeatIntervalMs: 60,
      onRuntime: (runtime) => {
        runtimeShutdown = () => runtime.shutdown();
        // 落盘失败注入：③ flush 抛错（六步序吞错续行 + 记失败态——自有属性
        // 遮蔽法，承 runtime.test 同款；close 内含 this.flush() 终批同吃注入）
        (runtime.persistence as { flush: () => Promise<void> }).flush = async () => {
          throw new Error('flush 落盘失败注入');
        };
      },
      writeErr: (l) => lines.push(l),
    });
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = existsSync(paths.pidPath) && lines.some((l) => l.includes('daemon 就绪'));
    }
    expect(ready, `就绪行：${lines.join(' / ')}`).toBe(true);
    await runtimeShutdown!();
    await expect(done).resolves.toBe(1); // 修前红：恒 0
    expect(existsSync(paths.pidPath)).toBe(false); // 足迹自清不受失败态影响
  });

  // —— 结算拆位（第十轮 laneA——04 §1 定形注：结算不押可被总帽跳过的尾位 closer）——
  it('总帽压力形：前置 closer 吃帽 + 尾位 closer 夭折——done 仍有限时落定退 0（daemon-exit-settle 拆位）', async () => {
    // 修前红：结算链押在装配序尾的 sdk-http-face closer 内（await face.stop()
    // 之后）——尾位 closer 在总帽压力下夭折（face.stop 抛错即 fn 中止；纯
    // break 形同理整段跳过）即结算链 unreached → resolveExit 永不调 → done
    // 悬挂（生产靠 main 信号编舞 1s 兜底可退；测试/程序化装配 await done
    // 永挂）。修后（04 §1 第十轮定形注）：纯结算 closer（daemon-exit-settle）
    // 在 daemon 装配面最先注册——零耗时恒在总帽内先行执行，结算挂六步收口
    // 尾（shutdown 在飞 promise 的 .then），尾位 closer 夭折不再牵连结算。
    // 注入三缝：exitBudget 小总帽（DaemonServeOptions 测试位透传）+
    // onRuntime 注册前置吃帽 closer（250ms——conversation-manager 4000ms
    // settle 帽耗帽位的同族建模）+ faceFactory stop 夭折注入（真面真收口后
    // 抛——确定性锚：红锚不取「慢停超时强杀」形，因 drain 弃等后 fn 在后台
    // 续跑仍会迟到落定结算〔本例首版实证〕；纯 break 形在结算位与尾位两相邻
    // 零耗 closer 间不可确定性构造〔knife-edge〕——夭折形与 break 形同属
    // 「结算押尾位 closer 命运」缺陷族）。
    const faux = fauxProvider({ provider: 'faux-daemon-cap', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-cap-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;
    let stopTail: Promise<void> = Promise.resolve(); // 夭折尾腿（真 face.stop 完成位——测试尾 await 防监听句柄残留）
    const done = runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon-cap/m1',
      env: {},
      exitBudget: { closersMs: 600 }, // 小总帽（缺省 5000——04 §1 钉值）
      onRuntime: (runtime) => {
        runtimeShutdown = () => runtime.shutdown();
        // 前置吃帽 closer：onRuntime 在装配期触发——注册序先于
        // conversation-manager 与 daemon 全部 closer（drain 序 = 注册序）
        runtime.registerCloser({
          label: 'test-budget-eater',
          fn: () => new Promise<void>((resolve) => setTimeout(resolve, 250)),
        });
      },
      faceFactory: (faceOptions) => {
        // 真面包装（非假 face——全环形态保持）：真收口照跑后抛——closer fn
        // 在 await face.stop() 位中止（结算链 unreached 的修前形真源）
        const real = createSdkHttpFace(faceOptions);
        const origStop = real.stop.bind(real);
        real.stop = () => {
          const tail = (async () => {
            await origStop();
            throw new Error('stop 夭折注入（真收口后抛）');
          })();
          stopTail = tail;
          return tail;
        };
        return real;
      },
      writeErr: (l) => lines.push(l),
    });
    // 就绪等待（承全环例式：pid 登记 + 就绪披露行）
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = existsSync(paths.pidPath) && lines.some((l) => l.includes('daemon 就绪'));
    }
    expect(ready, `就绪行：${lines.join(' / ')}`).toBe(true);
    await runtimeShutdown!();
    // 有限时落定断言（不悬挂形）：修前 done 悬挂 → race 2s 超时 reject（红）；
    // 修后六步收口尾结算 → resolves 0（退出码正确——净收口档不折 1）
    const hung = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('done 悬挂：结算押在可夭折/被总帽跳过的尾位 closer（修前形）')), 2_000),
    );
    await expect(Promise.race([done, hung])).resolves.toBe(0);
    await stopTail.catch(() => {}); // 夭折尾腿收口（真 face.stop 已完成——监听真关，注入抛被吞）
  });

  // —— 拆位残窗（第十一轮 laneA——04 §1 第十一轮深扫定形注：结算 closer 升
  // onRuntime 真先行）——
  it('双帽相撞形：前置 closer 吃尽 drain 总帽 → break 跳段——done 仍有限时落定退 0（onRuntime 真先行）', async () => {
    // 修前红：daemon-exit-settle 注册锚在 assembleHostStack 返回之后——drain
    // 序居 conversation-manager（4000ms settle 内帽）与 compaction-drain（60s
    // 预算）等 assembly 期 closer 之后，忙时停机形（前置 closer 吃尽 drain 总
    // 帽）下被 runtime drain 循环 break 整段跳过——resolveExit 永不调 → done
    // 悬挂（await done 永挂形；第十轮拆位只保序先于 daemon 自有尾位 closer，
    // assembly 期 closer 仍居其前——残窗形）。修后：结算 closer 注册升
    // onRuntime 装配回调位（装配期触发——注册序先于 conversation-manager 等
    // 全部 assembly 期 closer）→ drain 序首位恒执行（首位 remaining=总帽>0
    // 恒真）。造形：onRuntime 注吃帽 closer（550ms > 总帽 300ms——真
    // conversation-manager settle 帽「吃尽总帽」的同族确定性建模：等比小形
    // 缩时，免 4000ms 全时跑）；断言 done 在 2s 观测帽内 resolves 0。
    const faux = fauxProvider({ provider: 'faux-daemon-hat', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-hat-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;
    let faceHandle: SdkHttpFaceHandle | undefined; // drain break 跳过面停 closer——测试尾手动收口防监听句柄残留
    // 重入防线观测（shutdown 同步重入 depth 记账）：结算 closer 恒居 drain
    // 首位——若修形缺微任务迟滞，其 fn 会在 shutdown() 首调的同步前缀内直调
    // shutdown()，彼时 in-flight 赋值未落定 → 重入创建支路自嵌套（depth 冲破
    // 个位数至栈溢出——实测 RangeError 噪声）；正形迟一拍微任务后二调恒走
    // 共享支路，depth 上界 = 2（外层首调 + 结算 closer 迟滞二调同时在飞）。
    let shutdownDepth = 0;
    let maxShutdownDepth = 0;
    const done = runDaemonServe({
      flags: { noDelta: false },
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon-hat/m1',
      env: {},
      exitBudget: { closersMs: 300 }, // 小总帽（缺省 5000——04 §1 钉值；第十轮 laneA 同缝注入位）
      onRuntime: (runtime) => {
        // shutdown 遮蔽记账（自有属性遮蔽——承停机序竞速例 shadow close 同款
        // 注入法）：depth 进出同步增减，同步前缀内重入即垒高
        const origShutdown = runtime.shutdown.bind(runtime);
        (runtime as { shutdown: () => Promise<void> }).shutdown = async () => {
          shutdownDepth += 1;
          if (shutdownDepth > maxShutdownDepth) maxShutdownDepth = shutdownDepth;
          try {
            await origShutdown();
          } finally {
            shutdownDepth -= 1;
          }
        };
        runtimeShutdown = () => runtime.shutdown();
        // 吃帽 closer：550ms > 总帽 300ms——drain 在此 closer 超时强杀后
        // remaining≤0，后续 closer 全段 break 跳过（修前形含 daemon-exit-settle；
        // conversation-manager settle 帽吃尽总帽的等比小形建模）
        runtime.registerCloser({
          label: 'test-hat-exhauster',
          fn: () => new Promise<void>((resolve) => setTimeout(resolve, 550)),
        });
      },
      faceFactory: (faceOptions) => {
        // 真面捕获（非假 face——全环形态保持）：drain break 下 sdk-http-face
        // closer 被跳过、face.stop 永不被调——测试尾手动收口
        const real = createSdkHttpFace(faceOptions);
        faceHandle = real;
        return real;
      },
      writeErr: (l) => lines.push(l),
    });
    // 就绪等待（承全环例式：pid 登记 + 就绪披露行）
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      ready = existsSync(paths.pidPath) && lines.some((l) => l.includes('daemon 就绪'));
    }
    expect(ready, `就绪行：${lines.join(' / ')}`).toBe(true);
    await runtimeShutdown!();
    // 有限时落定断言（不悬挂形）：修前 daemon-exit-settle 被 break 跳过 → done
    // 悬挂 → race 2s 超时 reject（红）；修后 onRuntime 首位恒结算 → 六步收口
    // 尾 resolves 0（净收口档不折 1——面停被跳过属诚实降级面不折码）
    const hung = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error('done 悬挂：结算 closer 被 drain 总帽 break 跳过（修前形——注册锚在 assembly 期 closer 之后）'),
          ),
        2_000,
      ),
    );
    try {
      await expect(Promise.race([done, hung])).resolves.toBe(0);
    } finally {
      await faceHandle?.stop().catch(() => {}); // break 跳段两形通用收口（红形断言抛后也收——监听真关）
    }
    // 重入防线锁：迟滞缺位形 depth 冲破上界至栈溢出（同步前缀自嵌套族）；
    // 正形二调共享在飞 promise，depth 上界 = 2
    expect(maxShutdownDepth).toBeLessThanOrEqual(2);
  });

  it("`--port` 人面全环（18a-3'）：TCP 侧人面 + webui 路由同面 + 同面单 token，停后足迹清", async () => {
    const faux = fauxProvider({ provider: 'faux-daemon-port', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-port-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;

    const done = runDaemonServe({
      flags: { noDelta: false, port: 0 }, // 人面实口内核指派——披露行见实值
      dataDir,
      providers: [faux.provider],
      model: 'faux-daemon-port/m1',
      env: {},
      heartbeatIntervalMs: 60,
      onRuntime: (runtime) => {
        runtimeShutdown = () => runtime.shutdown();
      },
      writeErr: (l) => lines.push(l),
    });

    try {
      // 就绪等待：人面披露行达（webui 开面 = mount 后写）
      let webuiLine: string | undefined;
      for (let i = 0; i < 200 && webuiLine === undefined; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        webuiLine = lines.find((l) => l.startsWith('Web 界面已开启：http://'));
      }
      expect(webuiLine, `披露行：${lines.join(' / ')}`).toBeDefined();
      const port = Number(webuiLine!.match(/http:\/\/[^:]+:(\d+)\//)![1]);
      // token 行（自动生成档披露——同面单 token 的值源）
      const tokenLine = lines.find((l) => l.startsWith('daemon token'));
      expect(tokenLine).toBeDefined();
      const token = tokenLine!.match(/Bearer (\S+)/)![1]!;
      // 人面双族：webui 探活位（open/liveness 无凭证）+ /v1 同面单 token
      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(health.status).toBe(200);
      const sessions = await fetch(`http://127.0.0.1:${port}/v1/sessions`, {
        headers: { authorization: `Bearer ${token}`, 'x-sdk-protocol': '1' },
      });
      expect(sessions.status).toBe(200);
      const anon = await fetch(`http://127.0.0.1:${port}/v1/sessions`);
      expect(anon.status).toBe(401); // 「监听 ⇒ 鉴权」
      // 披露不复述 token 值（同面单 token——见 token 行即可，人面行无值）
      expect(lines.some((l) => l.startsWith('访问令牌即 daemon token'))).toBe(true);
    } finally {
      await runtimeShutdown!();
    }
    await expect(done).resolves.toBe(0);
    expect(existsSync(paths.pidPath)).toBe(false);
    expect(existsSync(paths.sockPath)).toBe(false);
  });
});

/* ---------------- serve 四桥会话键 canonical 统一（CL-A2） ---------------- */

describe('serve 四桥会话键 canonical 统一（CL-A2）', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  it('登记位（daemon 桥 cwd 锚）：非 canonical 锚（symlink 别名）经 canonical 化登记——查询侧按 canonical 根必命中', async () => {
    // 非 canonical 形造法：git 仓库根 + symlink 别名（canonicalWorkspaceRoot
    // (别名) = realpath 仓库根 ≠ raw 别名串——06 §74 解析律）
    const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'a2-daemon-')));
    const repoRoot = join(base, 'repo');
    mkdirSync(join(repoRoot, '.git'), { recursive: true });
    const alias = join(base, 'repo-link');
    symlinkSync(repoRoot, alias);
    const canonical = canonicalWorkspaceRoot(alias);
    expect(canonical).toBe(realpathSync(repoRoot)); // 前置自证：别名确非 canonical 形
    expect(canonical).not.toBe(alias);

    const faux = fauxProvider({ provider: 'faux-daemon-a2', models: [{ id: 'm1' }] });
    const dataDir = mkdtempSync(join(tmpdir(), 'daemon-a2-data-'));
    dirs.push(dataDir);
    const paths = daemonPaths(dataDir);
    const lines: string[] = [];
    let runtimeShutdown: (() => Promise<void>) | undefined;
    let store: Store | undefined; // onRuntime 捕获——查询侧真源
    const done = runDaemonServe({
      flags: { noDelta: false, port: 0 }, // 人面实口内核指派——披露行见实值
      dataDir,
      cwd: alias, // daemon 登记位：raw 别名锚注入（修前直落 raw 键）
      providers: [faux.provider],
      model: 'faux-daemon-a2/m1',
      env: {},
      heartbeatIntervalMs: 60,
      onRuntime: (runtime) => {
        store = runtime.persistence.store;
        runtimeShutdown = () => runtime.shutdown();
      },
      writeErr: (l) => lines.push(l),
    });
    try {
      // 就绪等待：人面披露行达（webui 开面 = mount 后写——承 `--port` 全环例式）
      let webuiLine: string | undefined;
      for (let i = 0; i < 200 && webuiLine === undefined; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        webuiLine = lines.find((l) => l.startsWith('Web 界面已开启：http://'));
      }
      expect(webuiLine, `披露行：${lines.join(' / ')}`).toBeDefined();
      const port = Number(webuiLine!.match(/http:\/\/[^:]+:(\d+)\//)![1]);
      const token = lines.find((l) => l.startsWith('daemon token'))!.match(/Bearer (\S+)/)![1]!;
      // /v1/prompt 无 sessionId → 桥 submitPrompt 走 manager.create（登记位）
      const res = await fetch(`http://127.0.0.1:${port}/v1/prompt`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sdk-protocol': '1',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messageId: 'a2-d-1', content: '键统一' }),
      });
      expect(res.status).toBe(200);
      const ack = (await res.json()) as { sessionId: string };
      // 行随首事件落库——等无过滤清单见本会话（红因锁定在键断言非时序）
      const t0 = Date.now();
      while (!store!.listSessions().some((row) => row.id === ack.sessionId)) {
        if (Date.now() - t0 > 4_000) throw new Error('轮询超时（会话行未落库）');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      // 断言：按 canonical 根查询必须命中（修前 raw 别名键落库 → miss → 红）
      const hit = store!.listSessions({ workspaceRoot: canonical }).find((row) => row.id === ack.sessionId);
      expect(hit, `canonical=${canonical} 键下未见会话 ${ack.sessionId}`).toBeDefined();
    } finally {
      await runtimeShutdown!();
    }
    await expect(done).resolves.toBe(0);
    expect(existsSync(paths.pidPath)).toBe(false); // 足迹自清（承全环例式）
  });
});
