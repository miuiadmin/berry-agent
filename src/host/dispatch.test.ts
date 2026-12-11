/**
 * host/dispatch 契约测试——分派面逐路（07 §5 退出码三态 + 非 TTY 卫兵 +
 * help/version 短路 + 执行器缺席 fail-loud）。
 *
 * 输出/TTY 全注入——零 process 依赖纯分派逻辑；执行器在席路径用注入桩
 * （非模型层 mock——分层纪律允许）。
 */
import { describe, expect, it } from 'vitest';

import { parseCli } from './cli.js';
import { dispatchCli, HELP_TEXT } from './dispatch.js';
import type { CommandHandlers, DispatchEnv } from './dispatch.js';
import { BaseError } from '../contracts/index.js';

/** 分派环境速记（双 TTY + 输出收集；字段可覆写） */
function env(over: Partial<DispatchEnv> = {}): DispatchEnv & { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    stdinIsTTY: true,
    stdoutIsTTY: true,
    writeOut: (t) => void out.push(t),
    writeErr: (t) => void err.push(t),
    version: '0.1.0-alpha.1',
    ...over,
    out,
    err,
  };
}

/** 分派速记（parse → dispatch 一条龙） */
async function run(
  argv: readonly string[],
  handlers: CommandHandlers = {},
  over: Partial<DispatchEnv> = {},
): Promise<{ code: number; env: ReturnType<typeof env> }> {
  const e = env(over);
  const code = await dispatchCli(parseCli([...argv]), handlers, e);
  return { code, env: e };
}

describe('dispatchCli 用法错与短路', () => {
  it('用法错 → stderr 报文 + 退 2（解析面执法同源）', async () => {
    const { code, env: e } = await run(['run', '--bad-flag', 'hi']);
    expect(code).toBe(2);
    expect(e.err.join('\n')).toContain('--bad-flag');
    expect(e.out).toEqual([]); // stdout 零污染
  });

  it('help → stdout 帮助文案 + 退 0', async () => {
    const { code, env: e } = await run(['--help']);
    expect(code).toBe(0);
    expect(e.out[0]).toBe(HELP_TEXT);
  });

  it('version → stdout 裸 semver + 退 0', async () => {
    const { code, env: e } = await run(['--version']);
    expect(code).toBe(0);
    expect(e.out).toEqual(['0.1.0-alpha.1']);
  });

  it('越位 help（子命令位之后）→ 帮助照打 + stderr 注记越位词 + 退 0', async () => {
    const { code, env: e } = await run(['--debug', '--help']);
    expect(code).toBe(0);
    expect(e.out[0]).toBe(HELP_TEXT);
    expect(e.err.join('\n')).toContain('不会当作消息内容');
  });
});

describe('dispatchCli 非 TTY 卫兵（TUI 入口单源谓词）', () => {
  it('stdin 非 TTY → stderr 指引 run/serve + 退 2', async () => {
    const { code, env: e } = await run([], {}, { stdinIsTTY: false });
    expect(code).toBe(2);
    expect(e.err.join('\n')).toContain('run');
    expect(e.err.join('\n')).toContain('serve');
  });

  it('stdout 非 TTY（stdin 是 TTY）→ 同卫兵退 2——谓词取或', async () => {
    const { code } = await run([], {}, { stdoutIsTTY: false });
    expect(code).toBe(2);
  });

  it('双 TTY → 卫兵不触发（交执行器缺席面）', async () => {
    const { code } = await run([]);
    expect(code).toBe(1); // 执行器缺席档（非卫兵 2）
  });

  it('run 命令不做 TTY 卫兵（headless 天生——无降级条款必要）', async () => {
    const { code, env: e } = await run(['run', 'hi'], {}, { stdinIsTTY: false, stdoutIsTTY: false });
    expect(code).toBe(1); // 走执行器缺席档非卫兵
    expect(e.err.join('\n')).not.toContain('非交互环境');
  });
});

describe('dispatchCli HELP_TEXT 旗标归属注（括注挂靠勘正——第八轮深扫 C3）', () => {
  it('--no-plugins 独行归属括注：仅 TUI / run / dump-config 收——serve/mcp/acp 传入即用法错退 2', () => {
    // 帮助文案是用户拼命令的第一真源：照抄 `berry serve --no-plugins` 即
    // 用法错退 2（SERVE_SCHEMAS 不收、mcp/acp 零旗标面）。第八轮深扫勘正：修前
    // 「TUI / run / dump-config 收——serve/mcp 不透传」括注误挂五旗标整行
    // （bf8989f 本意只对 --no-plugins 为真），收窄独行防 --debug/--port 误读。
    const line = HELP_TEXT.split('\n').find((l) => l.includes('--no-plugins'));
    expect(line).toBeDefined();
    expect(line).toContain('TUI / run / dump-config');
    expect(line).toContain('serve/mcp/acp 传入即用法错退 2');
  });

  it('四旗标行归属括注：TUI / run / serve / dump-config 收；update 仅收 --debug；mcp/acp 除 --data-dir 外零旗标面——不再挂「不透传」', () => {
    // serve 前台实收且消费 --debug/--port（07 §5 旗标表现句）——修前整行
    // 「serve/mcp 不透传」对四旗标中两位是假话，随 C3 收窄翻新；update 主名
    // 化跟进复核收窄：update 段 schema 单旗标 [DEBUG_FLAG] 不含 --port——
    // 整行挂 update 即对 --port 虚文，单列「update 仅收 --debug」；acp 段
    // 空旗标表（零旗标面）
    const line = HELP_TEXT.split('\n').find((l) => l.includes('--debug'));
    expect(line).toBeDefined();
    expect(line).toContain('TUI / run / serve / dump-config 收');
    expect(line).toContain('update 仅收 --debug');
    // 2026-12-11 多开与指纹批：acp/mcp 收全入口通用旗标 --data-dir——
    // 「零旗标面」表述随之限定为「除 --data-dir 外」
    expect(line).toContain('mcp/acp 除 --data-dir 外零旗标面');
    expect(line).not.toContain('不透传');
  });

  it('归属注与解析真源对拍为真：serve / mcp / acp 传 --no-plugins 确为用法错', () => {
    // 注非虚文——解析面三入口确不收该旗标（未识别 → !ok → 分派层退 2）
    expect(parseCli(['serve', '--no-plugins']).ok).toBe(false);
    expect(parseCli(['mcp', '--no-plugins']).ok).toBe(false);
    expect(parseCli(['acp', '--no-plugins']).ok).toBe(false);
  });

  it('四旗标行对拍为真：serve 前台实收 --debug/--port、update 仅收 --debug（07 §5 serve 同收句）', () => {
    expect(parseCli(['serve', '--debug']).ok).toBe(true);
    expect(parseCli(['serve', '--port', '8080']).ok).toBe(true);
    expect(parseCli(['update', '--debug']).ok).toBe(true);
    // --port 不入 update 收面（schema 单旗标 [DEBUG_FLAG]）——行注单列
    // 「update 仅收 --debug」的解析真源锁，防未来再整行虚挂
    expect(parseCli(['update', '--port', '8080'])).toMatchObject({ ok: false, exitCode: 2 });
  });
});

describe('dispatchCli 执行器派发', () => {
  it('缺席执行器 → stderr 诚实告知 + 退 1（fail-loud 不静默挂死）', async () => {
    for (const argv of [['run', 'hi'], ['serve'], ['serve', 'status'], ['mcp'], ['dump-config'], ['upgrade']]) {
      const { code, env: e } = await run(argv);
      expect(code, argv.join(' ')).toBe(1);
      expect(e.err.join('\n'), argv.join(' ')).toContain('未接入');
    }
  });

  it('在席执行器 → 返回码直通（0/1 各验）', async () => {
    const handlers: CommandHandlers = {
      run: async () => 0,
      serveStatus: async () => 1, // 探活否定应答 = 1（非执行失败）
    };
    expect((await run(['run', 'hi'], handlers)).code).toBe(0);
    expect((await run(['serve', 'status'], handlers)).code).toBe(1);
  });

  it('执行器抛 BaseError → stderr 码身份 + 报文 + 退 1', async () => {
    const handlers: CommandHandlers = {
      run: async () => {
        throw new BaseError('HOST_DATA_DIR_BUSY', '数据目录已有活跃进程');
      },
    };
    const { code, env: e } = await run(['run', 'hi'], handlers);
    expect(code).toBe(1);
    expect(e.err.join('\n')).toContain('HOST_DATA_DIR_BUSY');
    expect(e.err.join('\n')).toContain('数据目录已有活跃进程');
  });

  it('执行器抛裸 Error → stderr message + 退 1（无码不虚标）', async () => {
    const handlers: CommandHandlers = { mcp: async () => Promise.reject(new Error('boom')) };
    const { code, env: e } = await run(['mcp'], handlers);
    expect(code).toBe(1);
    expect(e.err.join('\n')).toContain('boom');
    expect(e.err.join('\n')).not.toContain('undefined');
  });

  it('plugins/sessions 子命令透传解析产物（载荷直达执行器）', async () => {
    const seen: string[] = [];
    const handlers: CommandHandlers = {
      plugins: async (sub) => {
        seen.push(`plugins:${sub.sub}`);
        return 0;
      },
      sessions: async (sub) => {
        seen.push(`sessions:${sub.sub}`);
        return 0;
      },
    };
    await run(['plugins', 'list'], handlers);
    await run(['plugins', 'uninstall', 'x', '--confirm', '--data', 'purge'], handlers);
    await run(['sessions', 'reindex'], handlers);
    expect(seen).toEqual(['plugins:list', 'plugins:uninstall', 'sessions:reindex']);
  });
});

describe('dispatchCli 非 TTY 指引覆盖带初始 prompt 的入口（R61——07 §4.1 L809 对端）', () => {
  it('berry "<prompt>" 在非 TTY 下同退 2 + stderr 指引（含带 prompt 的 run 形出路句）', async () => {
    const { code, env: e } = await run(['hello'], {}, { stdinIsTTY: false, stdoutIsTTY: false });
    expect(code).toBe(2);
    expect(e.err.join('\n')).toContain('非交互环境');
    expect(e.err.join('\n')).toContain('berry run "hello"');
  });

  it('HELP_TEXT 用法块列出可选初始 prompt（07 §4.1 L490 行尾注同笔）', () => {
    expect(HELP_TEXT).toContain('["<prompt>"]');
  });

  // 07 L807 主控补充注（承规范冷读乙路 CAP_FIX B5 与说明级 S6）：CLI 顶层帮助句翻档——修前「-s danger -a on-request 即无沙箱免问的启动形」失实
  it('【修前红】HELP_TEXT 启动形句翻档（2026-12-07 全自动审批策略值批）：全自动启动形 = -s danger -a auto-approve；-s danger -a on-request = 无沙箱、已知危险命令仍问', () => {
    expect(HELP_TEXT).toContain(
      '-s danger -a auto-approve 即全自动启动形（无沙箱、不发起审批询问）——显式启动旗标不弹确认',
    );
    expect(HELP_TEXT).toContain('-s danger -a on-request = 无沙箱、已知危险命令仍问');
    expect(HELP_TEXT).not.toContain('-s danger -a on-request 即无沙箱免问的启动形');
  });

  it('【修前红】HELP_TEXT 列 TUI 四旗标（R177 先行——短长两形、贴值分写、与 --preset 互斥括注）+ 单横线律句（未识别 - 词退 2、裸 - 除外）', () => {
    // 「全部旗标见 --help」是未识别旗标报文的指路——帮助文案必须列全四旗标（注随解析真源翻新）
    const line = HELP_TEXT.split('\n').find((l) => l.includes('-s/--sandbox'));
    expect(line).toBeDefined();
    expect(line).toContain('-a/--approval <ask|on-request|auto-approve|never>'); // 2026-12-07 闭集四值
    expect(line).toContain('--preset <名>');
    expect(line).toContain('-m/--model <模型>');
    const note = HELP_TEXT.split('\n').find((l) => l.includes('贴值'));
    expect(note).toBeDefined();
    expect(note).toContain('-sdanger ≡ -s danger');
    expect(note).toContain('--preset 互斥');
    // 执法律① 扩句：未识别单横线词同退 2；裸 - （run 的 stdin 哨兵）除外
    expect(HELP_TEXT).toContain('未识别 -- 词与单横线词（如 -x）一律用法错退 2');
    expect(HELP_TEXT).toContain('裸 - 除外');
    // 既有指路句零变（四旗标行注不受新增行扰动——find 取首行）
    expect(HELP_TEXT.split('\n').find((l) => l.includes('--debug'))).toContain('update 仅收 --debug');
  });

  it('HELP_TEXT sessions 行列 archive / unarchive 两动词与 <id|名> 目标参形（R178——修前红：行内无 archive）', () => {
    const line = HELP_TEXT.split('\n').find((l) => l.startsWith('  sessions <sub>'));
    expect(line).toBeDefined();
    expect(line).toContain('archive <id|名>');
    expect(line).toContain('unarchive <id|名>');
    expect(line).toContain('resume <id|名>');
    expect(line).toContain('rename <id|名> <title>');
    expect(line).toContain('delete <id|名> [--confirm]');
  });

  it('B10：HELP_TEXT 列出 TUI 专属 --no-alt-screen 旗标且不列 --alt-screen', () => {
    expect(HELP_TEXT).toContain('--no-alt-screen');
    expect(HELP_TEXT).not.toContain('--alt-screen');
  });
});

/**
 * 分派上下文（2026-12-11 多开与指纹批）：`--data-dir` 逐次位经派发下发执行器。
 *
 * 修前执行器各自调 resolveDataDir()（只看 env）——CLI 旗标即使解析出来也无
 * 路进装配根；本批以 DispatchContext 单点透传，全部入口同面。
 */
describe('--data-dir 经分派上下文下发', () => {
  it('run：执行器收到目录位', async () => {
    let seen: string | undefined;
    const { code } = await run(['run', 'hi', '--data-dir', '/tmp/berry-dd'], {
      run: async (_message, _flags, _stdin, ctx) => {
        seen = ctx.dataDir;
        return 0;
      },
    });
    expect(code).toBe(0);
    expect(seen).toBe('/tmp/berry-dd');
  });

  it('TUI / acp：同一上下文面（全入口通用位）', async () => {
    const seen: (string | undefined)[] = [];
    await run(['--data-dir', '/tmp/berry-tui'], {
      tui: async (_f, ctx) => {
        seen.push(ctx.dataDir);
        return 0;
      },
    });
    await run(['acp', '--data-dir', '/tmp/berry-acp'], {
      acp: async (ctx) => {
        seen.push(ctx.dataDir);
        return 0;
      },
    });
    expect(seen).toEqual(['/tmp/berry-tui', '/tmp/berry-acp']);
  });

  it('无旗标 → 上下文缺席（不虚构缺省——回落归执行器 env 梯子）', async () => {
    let ctxSeen: Record<string, unknown> | undefined;
    await run(['run', 'hi'], {
      run: async (_m, _f, _s, ctx) => {
        ctxSeen = { ...ctx };
        return 0;
      },
    });
    expect(ctxSeen).toEqual({});
  });
});
