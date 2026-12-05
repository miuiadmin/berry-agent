/**
 * host/dump-config 诊断入口测试——:memory: 同构纪律（07 §5）的行为证据。
 *
 * 核心回归锁：**同构真读**——memory+dataDir 诊断形下 enabled.yaml/装机账本
 * 走真盘读侧（区别于纯 memory 形的缺席同义）；主库 :memory: 零落盘、不占
 * 活跃标记。输出为 stdout 单 JSON 对象（机器可读面——解析断言非文本比对）。
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { ACTIVE_MARKER_BASENAME } from './single-instance.js';
import { runDumpConfigEntry } from './dump-config.js';
import type { CorePluginReference } from './loader.js';

/** 旗标速记（DumpConfigFlags 必填两布尔——缺省关） */
const FLAGS = { noPlugins: false, debug: false } as const;

/** 临时数据目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 新临时目录速记 */
function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** 输出面速记（捕获行族） */
function capture(): { out: string[]; err: string[]; writeOut: (t: string) => void; writeErr: (t: string) => void } {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, writeOut: (t) => void out.push(t), writeErr: (t) => void err.push(t) };
}

describe('runDumpConfigEntry 同构诊断（07 §5 :memory: 纪律）', () => {
  it('好形：JSON 全形输出（database :memory: + 真数据目录 + 主库零落盘 + 不占标记）', async () => {
    const dir = tmpDir('dump-cfg-ok-');
    const io = capture();
    const code = await runDumpConfigEntry({ flags: FLAGS, version: '9.9.9-test', dataDir: dir, ...io });
    expect(code).toBe(0);
    const doc = JSON.parse(io.out.join('\n')) as {
      version: string;
      dataDir: string;
      database: string;
      model: string;
      flags: { noPlugins: boolean; port: string | null };
      plugins: { activated: unknown[]; failed: unknown[]; skipped: unknown[] };
      counts: { total: number; enabled: number; failed: number };
    };
    expect(doc.version).toBe('9.9.9-test');
    expect(doc.dataDir).toBe(dir); // 真数据目录（读侧归属地如实报告）
    expect(doc.database).toBe(':memory:'); // 同构诊断形注记——主库零落盘
    expect(doc.model.length).toBeGreaterThan(0); // 栈内模型缺省解析产物
    expect(doc.flags).toEqual({ noPlugins: false, port: null }); // --port 收下不起监听（缺席如实注记 null）
    // 批 19a 起 core 注册表非空（exec/web/skills/memory/subagent/scheduler/mcp/
    // browser/lsp/goal/checkpoint/sdk/webui/obs/issue 入册——19e 四件齐册 15 件
    // + c-3 credentials 增席 16 件〔空闲占席无主闸恒装〕）
    // ——清单缺席 = 全 core 内置态：activated 见 core 行（装载态集成回归锁
    // ——件数随逐纵切笔增长）。
    // :memory: 座上 sqlite() 在场 → memory/scheduler/goal 件照装；exec 管道 + web-fetch
    // 在场 → mcp/lsp 照装（零 config 惰性形——零 spawn）；checkpoint/browser
    // 两件 76 轮定谳：memory 形（ephemeral 单发与本入口同构诊断形）主闸
    // dataDir 双条件早退——仍装仍计 activated，装载面零接（守门/服务面/
    // 截图落点全缺席——「零落盘」承诺写侧门控第六/第七写位）；
    // sdk/webui 两 seam 恒接线（装配闭包真身）→ 两件照装（apply 只 provide
    // kit 零监听零网络）；obs 主闸 events 缺席零装载（75 轮件5②——memory
    // 同构形 obsEvents 整键省略，服务面/obs_query/rollup.db 全缺席；counts
    // 口径仍计 activated——apply 跑过即计，与 issue 例同律）；
    // issue 主闸链 config 缺席 → apply 早退仍计 activated（counts 口径）
    // （同构诊断形走真装载面——禁侧门律；引擎构造不自启——诊断进程不起钟
    // 零定时器残留）
    expect((doc.plugins.activated as { id?: string }[]).map((row) => row.id)).toEqual([
      'core:exec',
      'core:web',
      'core:skills',
      'core:memory',
      'core:subagent',
      'core:scheduler',
      'core:mcp',
      'core:browser',
      'core:lsp',
      'core:goal',
      'core:checkpoint',
      'core:sdk',
      'core:webui',
      'core:obs',
      'core:issue',
      'core:credentials',
      'core:request-user-input',
    ]);
    expect(doc.plugins.failed).toEqual([]);
    expect(doc.plugins.skipped).toEqual([]);
    expect(doc.counts).toEqual({ total: 17, enabled: 17, failed: 0 });
    // 同构纪律副作用边界：不占标记 + 无 .db 落盘
    expect(existsSync(join(dir, ACTIVE_MARKER_BASENAME))).toBe(false);
    expect(readdirSync(dir).filter((name) => name.endsWith('.db'))).toEqual([]);
  });

  it('同构真读（核心回归锁）：enabled.yaml 磁盘行无账本 → failed 面见「安装记录无此 id」', async () => {
    const dir = tmpDir('dump-cfg-read-');
    // 真盘启用清单：用户磁盘行（非 core: 前缀）——纯 memory 形下此读侧缺席同义，
    // 诊断形必须真读（07 §5「禁侧门」：报告真实装载会走到的路）
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: user-demo\n');
    const io = capture();
    const code = await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir, ...io });
    expect(code).toBe(0); // 行级隔离——装载失败不入退出档（区别于清单损坏 fail-loud）
    const doc = JSON.parse(io.out.join('\n')) as {
      plugins: { failed: Array<{ id: string; message: string }>; activated: unknown[]; skipped: unknown[] };
      counts: { failed: number };
    };
    expect(doc.plugins.failed.length).toBe(1);
    const failedRow = doc.plugins.failed[0];
    if (failedRow === undefined) throw new Error('failed 行缺席');
    expect(failedRow.id).toBe('user-demo');
    expect(failedRow.message).toContain('安装记录无此 id'); // 安装记录读侧真达（读真盘 ledger.json 缺失）
    // core 注册表非空（批 19a—19e——exec/web/skills/memory/subagent/scheduler/
    // mcp/browser/lsp/goal/checkpoint/sdk/webui/obs/issue 十五件 + c-3
    // credentials 增席十六件齐册）与
    // 用户行分立：core 照装、坏用户行照 fail
    expect((doc.plugins.activated as { id?: string }[]).map((row) => row.id)).toEqual([
      'core:exec',
      'core:web',
      'core:skills',
      'core:memory',
      'core:subagent',
      'core:scheduler',
      'core:mcp',
      'core:browser',
      'core:lsp',
      'core:goal',
      'core:checkpoint',
      'core:sdk',
      'core:webui',
      'core:obs',
      'core:issue',
      'core:credentials',
      'core:request-user-input',
    ]);
    expect(doc.counts.failed).toBe(1);
  });

  it('corePlugins 注入面：core 件全装（装载管线真跑——apply 执行后报告）', async () => {
    const dir = tmpDir('dump-cfg-core-');
    const applied: string[] = [];
    const ref: CorePluginReference = { name: 'demo', apply: async () => void applied.push('demo') };
    const io = capture();
    const code = await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir, corePlugins: [ref], ...io });
    expect(code).toBe(0);
    expect(applied).toEqual(['demo']); // 诊断命令跑真装载（非清单快照）
    const doc = JSON.parse(io.out.join('\n')) as { plugins: { activated: Array<{ id: string }> } };
    expect(doc.plugins.activated.map((a) => a.id)).toEqual(['core:demo']);
  });

  it('坏形 enabled.yaml：退 1 + stderr 启动失败与修复指引（不写 crash.log）', async () => {
    const dir = tmpDir('dump-cfg-bad-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins: [ Oops');
    const io = capture();
    const code = await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir, ...io });
    expect(code).toBe(1);
    expect(io.err.join('\n')).toContain('启动失败');
    expect(io.err.join('\n')).toContain('修复或删除');
    expect(existsSync(join(dir, 'crash.log'))).toBe(false); // 干净退出档不取证
  });

  it('--no-plugins：装载面整跳——清单在场也短路（counts 全 0）', async () => {
    const dir = tmpDir('dump-cfg-noplug-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: user-demo\n');
    const io = capture();
    const code = await runDumpConfigEntry({
      flags: { noPlugins: true, debug: false },
      version: 'x',
      dataDir: dir,
      ...io,
    });
    expect(code).toBe(0);
    const doc = JSON.parse(io.out.join('\n')) as {
      plugins: { activated: unknown[]; failed: unknown[]; skipped: unknown[] };
      counts: { total: number; enabled: number; failed: number };
      flags: { noPlugins: boolean };
    };
    expect(doc.flags.noPlugins).toBe(true); // 旗标如实回显
    expect(doc.plugins).toEqual({ activated: [], failed: [], skipped: [] }); // 整跳（磁盘行不读不停）
    expect(doc.counts).toEqual({ total: 0, enabled: 0, failed: 0 });
  });

  it('dataDir 缺省走 env 梯子：BERRY_AGENT_DATA_DIR 直通输出 dataDir（74 轮回归锁——修前主路不传 dataDir ⇒ 条件展开省键 ⇒ 输出恒 null）', async () => {
    // 74 轮 obs-c 同病未同步位：plugins list 已修（?? resolveDataDir()）而本
    // 入口仍是条件展开形——main.ts dumpConfig 载体不传 dataDir ⇒ 纯 memory
    // 空配形（dataDir=null）⇒「真数据目录读侧」整跳。本锁：不传
    // options.dataDir、只设 env，输出 dataDir 必须直通 env 位（修前必红——null）
    const dir = tmpDir('dump-cfg-envdir-');
    const io = capture();
    const prev = process.env.BERRY_AGENT_DATA_DIR;
    process.env.BERRY_AGENT_DATA_DIR = dir;
    try {
      const code = await runDumpConfigEntry({ flags: FLAGS, version: 'x', ...io });
      expect(code).toBe(0);
      const doc = JSON.parse(io.out.join('\n')) as { dataDir: string | null };
      expect(doc.dataDir).toBe(dir); // env 梯子由此接通（读侧归属地如实报告）
    } finally {
      if (prev === undefined) delete process.env.BERRY_AGENT_DATA_DIR;
      else process.env.BERRY_AGENT_DATA_DIR = prev;
    }
  });

  it('env 梯子同构真读（74 轮回归锁）：BERRY_AGENT_DATA_DIR 下 enabled.yaml disabled 行进 skipped 不在 activated（修前恒出厂全启）', async () => {
    // 与上锁同病灶的读侧证据：env 位磁盘启用清单禁用一个 core 行 ⇒ 该行
    // 必须进 skipped（disabled 禁用位——loader 真源 reason）、不进 activated、
    // counts 同口径折数。修前 dataDir=null 整跳 enabled.yaml ⇒ 16 件全启零
    // skipped——本断言必红
    const dir = tmpDir('dump-cfg-envread-');
    writeFileSync(join(dir, 'enabled.yaml'), 'plugins:\n  - id: core:credentials\n    disabled: true\n');
    const io = capture();
    const prev = process.env.BERRY_AGENT_DATA_DIR;
    process.env.BERRY_AGENT_DATA_DIR = dir;
    try {
      const code = await runDumpConfigEntry({ flags: FLAGS, version: 'x', ...io });
      expect(code).toBe(0);
      const doc = JSON.parse(io.out.join('\n')) as {
        dataDir: string | null;
        plugins: {
          activated: Array<{ id: string }>;
          failed: unknown[];
          skipped: Array<{ id: string; reason: string }>;
        };
        counts: { total: number; enabled: number; failed: number };
      };
      expect(doc.dataDir).toBe(dir);
      // 禁用行读侧真达：单行 skipped + reason 字面量（loader 真源）
      expect(doc.plugins.skipped.map((s) => s.id)).toEqual(['core:credentials']);
      expect(doc.plugins.skipped[0]?.reason).toBe('disabled（启用行禁用位）');
      // 出厂缺省形打破：activated 无该行、其余 16 件照装（R141 增席 core:request-user-input）
      expect(doc.plugins.activated.map((a) => a.id)).not.toContain('core:credentials');
      expect(doc.plugins.activated.length).toBe(16);
      expect(doc.plugins.failed).toEqual([]);
      // counts 口径：skipped 行只入 total 不入 enabled/failed（plugin-boot 真源）
      expect(doc.counts).toEqual({ total: 17, enabled: 16, failed: 0 });
    } finally {
      if (prev === undefined) delete process.env.BERRY_AGENT_DATA_DIR;
      else process.env.BERRY_AGENT_DATA_DIR = prev;
    }
  });

  it('B10：输出 tui.fullscreenTranscript 与模式消解结果行（settings / env / win32 终端限制闸）', async () => {
    const dir = tmpDir('dump-cfg-tui-');
    // 1) 缺省：settings 未设 → fullscreenTranscript=false，transcriptMode='inline'
    const io1 = capture();
    expect(
      await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir, env: {}, platform: 'darwin', ...io1 }),
    ).toBe(0);
    const doc1 = JSON.parse(io1.out.join('\n')) as {
      tui: { fullscreenTranscript: boolean; transcriptMode: 'inline' | 'owned' };
    };
    expect(doc1.tui).toEqual({ fullscreenTranscript: false, transcriptMode: 'inline' });

    // 2) settings.json fullscreenTranscript=true → fullscreenTranscript=true, transcriptMode='owned'
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ fullscreenTranscript: true }));
    const io2 = capture();
    expect(
      await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir, env: {}, platform: 'darwin', ...io2 }),
    ).toBe(0);
    const doc2 = JSON.parse(io2.out.join('\n')) as {
      tui: { fullscreenTranscript: boolean; transcriptMode: 'inline' | 'owned' };
    };
    expect(doc2.tui).toEqual({ fullscreenTranscript: true, transcriptMode: 'owned' });

    // 3) env=0 覆盖 settings true → fullscreenTranscript 仍报真盘设置 true，消解结果 transcriptMode='inline'
    const io3 = capture();
    expect(
      await runDumpConfigEntry({
        flags: FLAGS,
        version: 'x',
        dataDir: dir,
        env: { BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT: '0' },
        platform: 'darwin',
        ...io3,
      }),
    ).toBe(0);
    const doc3 = JSON.parse(io3.out.join('\n')) as {
      tui: { fullscreenTranscript: boolean; transcriptMode: 'inline' | 'owned' };
    };
    expect(doc3.tui).toEqual({ fullscreenTranscript: true, transcriptMode: 'inline' });

    // 4) env 无效值回落 settings true → owned
    const io4 = capture();
    expect(
      await runDumpConfigEntry({
        flags: FLAGS,
        version: 'x',
        dataDir: dir,
        env: { BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT: 'yes' },
        platform: 'darwin',
        ...io4,
      }),
    ).toBe(0);
    const doc4 = JSON.parse(io4.out.join('\n')) as {
      tui: { fullscreenTranscript: boolean; transcriptMode: 'inline' | 'owned' };
    };
    expect(doc4.tui).toEqual({ fullscreenTranscript: true, transcriptMode: 'owned' });

    // 5) 行形「报盘上值」：env=1 且 settings 缺席、不注平台——fullscreenTranscript 仍为 false
    //（不报 env 覆盖后的有效偏好——裁决笔记明文否决），transcriptMode 随本机平台
    const io6 = capture();
    expect(
      await runDumpConfigEntry({
        flags: FLAGS,
        version: 'x',
        dataDir: tmpDir('dump-cfg-tui-envonly-'),
        env: { BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT: '1' },
        ...io6,
      }),
    ).toBe(0);
    expect((JSON.parse(io6.out.join('\n')) as { tui: unknown }).tui).toEqual({
      fullscreenTranscript: false,
      transcriptMode: process.platform === 'win32' ? 'inline' : 'owned',
    });
    // 6) 缺省平台接线：settings=true 不注平台 → 非 win32 机 owned（platform 缺省 = process.platform）
    const dir7 = tmpDir('dump-cfg-tui-noplat-');
    writeFileSync(join(dir7, 'settings.json'), JSON.stringify({ fullscreenTranscript: true }));
    const io7 = capture();
    expect(await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir7, env: {}, ...io7 })).toBe(0);
    expect((JSON.parse(io7.out.join('\n')) as { tui: unknown }).tui).toEqual({
      fullscreenTranscript: true,
      transcriptMode: process.platform === 'win32' ? 'inline' : 'owned',
    });
    // 7) 静默读防重复刷屏：坏键只被装配读侧点名一次（tui 段的二次读不再 warn）
    const dir8 = tmpDir('dump-cfg-tui-silent-');
    writeFileSync(join(dir8, 'settings.json'), JSON.stringify({ fullscreenTranscript: 'yes' }));
    const err8: string[] = [];
    const spy8 = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      err8.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    let doc8: { tui: unknown } | undefined;
    try {
      const io8 = capture();
      expect(
        await runDumpConfigEntry({ flags: FLAGS, version: 'x', dataDir: dir8, env: {}, platform: 'darwin', ...io8 }),
      ).toBe(0);
      doc8 = JSON.parse(io8.out.join('\n')) as { tui: unknown };
    } finally {
      spy8.mockRestore();
    }
    expect(doc8?.tui).toEqual({ fullscreenTranscript: false, transcriptMode: 'inline' });
    expect(err8.join('').split('配置键 fullscreenTranscript 须为布尔值').length - 1).toBe(1);
    // 8) win32 终端限制闸胜过 settings true 与 env=1 → inline
    const io5 = capture();
    expect(
      await runDumpConfigEntry({
        flags: FLAGS,
        version: 'x',
        dataDir: dir,
        env: { BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT: '1' },
        platform: 'win32',
        ...io5,
      }),
    ).toBe(0);
    const doc5 = JSON.parse(io5.out.join('\n')) as {
      tui: { fullscreenTranscript: boolean; transcriptMode: 'inline' | 'owned' };
    };
    expect(doc5.tui).toEqual({ fullscreenTranscript: true, transcriptMode: 'inline' });
  });
});
