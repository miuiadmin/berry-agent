/**
 * host/cli 契约测试——CLI 解析面执法律五条逐条 + 命令族全路（07 §5）。
 *
 * 解析器是纯函数（argv → tagged union 不抛）：用法错断言 ok=false +
 * exitCode=2 + message 指路关键词；成功路断言命令形与旗标缺省值。
 */
import { describe, expect, it } from 'vitest';

import { HOST_FLAG_WORDS, parseCli } from './cli.js';
import type { CliCommand } from './cli.js';

/** 用法错断言速记（exitCode 恒 2——07 §5 退出码三态之「用法错」档） */
function expectUsage(argv: readonly string[], keyword: string): void {
  const r = parseCli(argv);
  expect(r.ok).toBe(false);
  if (!r.ok) {
    expect(r.exitCode).toBe(2);
    expect(r.message).toContain(keyword);
  }
}

/** 用法错报文取值（字面锁用——断言用法错后返回报文） */
function usageMessage(argv: readonly string[]): string {
  const r = parseCli(argv);
  expect(r.ok).toBe(false);
  if (!r.ok) return r.message;
  throw new Error('预期用法错');
}

/** 成功路速记：断言 ok 后返回命令形（tagged union 收窄助手） */
function expectCommand(argv: readonly string[]): CliCommand {
  const r = parseCli(argv);
  expect(r.ok).toBe(true);
  if (!r.ok) throw new Error(r.message);
  return r.command;
}

describe('执法① 未识别 -- 词全入口用法错退 2', () => {
  it('TUI 入口未识别旗标', () => {
    expectUsage(['--verbos'], '未识别旗标');
  });

  it('run 入口未识别旗标', () => {
    expectUsage(['run', 'hi', '--colours'], '未识别旗标');
  });

  it('子命令内部未识别旗标', () => {
    expectUsage(['plugins', 'list', '--all'], '未识别旗标');
    expectUsage(['sessions', 'list', '--json'], '未识别旗标');
  });

  it('自动化入口不透传 --no-plugins（serve/mcp 收面即未识别）', () => {
    expectUsage(['serve', '--no-plugins'], '未识别旗标');
    expectUsage(['mcp', '--no-plugins'], '未识别旗标');
  });

  it('多位置参数退 2（R61 翻档：单位置参数入 TUI 初始 prompt，多词须加引号；合法集仍列全子命令）', () => {
    expectUsage(['frobnicate', 'extra'], '位置参数数目不符');
    // 回归锁：指路「合法子命令」词面必须与 parseCli 分派 switch 全覆盖同步
    const r = parseCli(['frobnicate', 'extra']);
    expect(!r.ok && r.message).toContain('credentials');
  });
});

describe('执法② 裸 -- 终结符后全字面', () => {
  it('正当以 -- 起头的消息内容保真送达（不当旗标解析）', () => {
    const r = parseCli(['run', '--', '--read-only']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.message).toBe('--read-only');
      expect(r.command.flags.readOnly).toBe(false); // 字面参数不落旗标语义
    } else {
      expect.unreachable('run 解析应成功');
    }
  });

  it('终结符后多词 = 多位置参数（run 恰一即退 2）', () => {
    expectUsage(['run', '--', '--a', '--b'], '位置参数数目不符');
  });

  it('消息本体以 -- 起头且旗标在前（混合形）', () => {
    const r = parseCli(['run', '--debug', '--', '--help']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.message).toBe('--help');
      expect(r.command.flags.debug).toBe(true);
    } else {
      expect.unreachable('run 解析应成功');
    }
  });
});

describe('执法③ 取值旗标空串占位/值域外退 2', () => {
  it('值缺席（下一词是另一旗标 → 占位缺失）', () => {
    expectUsage(['run', 'hi', '--session', '--debug'], '须带值');
  });

  it('值空串占位', () => {
    expectUsage(['run', 'hi', '--session', ''], '须带值');
  });

  it('--port 值域（正整数 ≤ 65535）', () => {
    expectUsage(['--port', '0'], '整数');
    expectUsage(['--port', '65536'], '整数');
    expectUsage(['--port', 'abc'], '整数');
  });

  it('--output-format 值域枚举', () => {
    expectUsage(['run', 'hi', '--output-format', 'xml'], '值域外');
  });

  it('--data 值域枚举（uninstall）', () => {
    expectUsage(['plugins', 'uninstall', 'x', '--data', 'nuke'], '值域外');
  });

  it('--max-turns 正整数域（0 拒）', () => {
    expectUsage(['run', 'hi', '--max-turns', '0'], '整数');
  });
});

describe('执法④ help/version 越位短路（执法位在未识别旗标闸之后）', () => {
  it('子命令位之后的 --help 记录越位词 → help 命令形（分派层统一短路退 0）', () => {
    const r = parseCli(['run', 'hi', '--help']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'help') {
      expect(r.command.overreach).toBe('--help');
    } else {
      expect.unreachable('应短路为 help');
    }
  });

  it('TUI 入口 --version 短路', () => {
    const r = parseCli(['--version']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.command.kind).toBe('version');
  });

  it('首个越位词生效（--version 在前不随后到 --help 改道）', () => {
    const r = parseCli(['run', 'hi', '--version', '--help']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'version') {
      expect(r.command.overreach).toBe('--version');
    } else {
      expect.unreachable('首个越位词应生效');
    }
  });

  it('解析错误先于 help/version 短路（拼错旗标时错误比帮助更有用——本笔裁量）', () => {
    expectUsage(['run', 'hi', '--bogus', '--help'], '未识别旗标');
    expectUsage(['run', '--ephemeral', '--help'], '位置参数数目不符');
  });

  it('越位后旗标解析继续不误收（--help 后 --port 仍执法）', () => {
    expectUsage(['--help', '--port', '99999'], '整数');
  });
});

describe('执法⑤ 互斥组违例退 2', () => {
  it('--ephemeral × 续接族 + --tick + --background', () => {
    for (const extra of [['--session', 's1'], ['--continue'], ['--fork'], ['--background']] as const) {
      expectUsage(['run', 'hi', '--ephemeral', ...extra], '互斥');
    }
    // --tick 取值形先过 tick×message 互斥闸——ephemeral 冲突例须用零位置参数形
    expectUsage(['run', '--ephemeral', '--tick', 'myjob'], '互斥');
  });

  it('--session / --continue / --fork 三者互斥', () => {
    expectUsage(['run', 'hi', '--session', 's1', '--continue'], '互斥');
    expectUsage(['run', 'hi', '--session', 's1', '--fork'], '互斥');
    expectUsage(['run', 'hi', '--continue', '--fork'], '互斥');
  });

  it('--plugin-file × dump-config 互斥（诊断保真差——03 §7 不变式 7）', () => {
    expectUsage(['dump-config', '--plugin-file', './x.js'], '互斥');
  });
});

describe('TUI 入口（无参主入口）', () => {
  it('空 argv = TUI；旗标缺省全闭', () => {
    const r = parseCli([]);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'tui') {
      expect(r.command.flags).toEqual({ port: undefined, noPlugins: false, debug: false });
    } else {
      expect.unreachable('空 argv 应为 tui');
    }
  });

  it('三旗标收面 + 数值化', () => {
    const r = parseCli(['--port', '8080', '--no-plugins', '--debug']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'tui') {
      expect(r.command.flags).toEqual({ port: 8080, noPlugins: true, debug: true });
    } else {
      expect.unreachable('tui 解析应成功');
    }
  });

  it('--plugin-file 取值形（快速试件——03 §7）', () => {
    const r = parseCli(['--plugin-file', './x.js']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'tui') {
      expect(r.command.flags.pluginFile).toBe('./x.js');
    } else {
      expect.unreachable('tui 解析应成功');
    }
    const run = parseCli(['run', 'hi', '--plugin-file', './x.js']);
    expect(run.ok).toBe(true);
    if (run.ok && run.command.kind === 'run') {
      expect(run.command.flags.pluginFile).toBe('./x.js');
    } else {
      expect.unreachable('run 解析应成功');
    }
  });

  it('TUI 位置参数 0..1（R61 翻档：单参作初始 prompt，多参退 2）', () => {
    const r = parseCli(['--', 'hello']);
    expect(r.ok && r.command.kind === 'tui' && r.command.flags.initialPrompt).toBe('hello');
    expectUsage(['--', 'hello', 'world'], '位置参数数目不符');
  });

  it('B10：--no-alt-screen 布尔旗标（TUI 入口收；不增 --alt-screen 正旗——裁定 9；非 TUI 入口拒收）', () => {
    const r = parseCli(['--no-alt-screen']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'tui') {
      expect(r.command.flags.noAltScreen).toBe(true);
    } else {
      expect.unreachable('--no-alt-screen 应解析为 tui');
    }
    // 组合其它 TUI 旗标与位置参数
    const combo = parseCli(['--no-alt-screen', '--debug', '你好']);
    expect(combo.ok).toBe(true);
    if (!combo.ok || combo.command.kind !== 'tui') expect.unreachable('--no-alt-screen 组合形应解析为 tui');
    else {
      expect(combo.command.flags.noAltScreen).toBe(true);
      expect(combo.command.flags.debug).toBe(true);
      expect(combo.command.flags.initialPrompt).toBe('你好');
    }
    // 旗缺席不入键（undefined 会被 JSON 丢键——诊断/序列化面键形稳定）
    const absent = parseCli(['--debug']);
    if (!absent.ok || absent.command.kind !== 'tui') expect.unreachable('应解析为 tui');
    else expect(absent.command.flags).not.toHaveProperty('noAltScreen');
    // 不增 --alt-screen 正旗（未识别旗标退 2）
    expectUsage(['--alt-screen'], '未识别旗标');
    // 宿主词保留集自动收录 no-alt-screen（防插件冲突）
    expect(HOST_FLAG_WORDS).toContain('no-alt-screen');
    // 非 TUI 入口不收 --no-alt-screen
    expectUsage(['run', 'hi', '--no-alt-screen'], '未识别旗标');
    expectUsage(['serve', '--no-alt-screen'], '未识别旗标');
  });
});

describe('run 命令族', () => {
  it('全旗标 happy path', () => {
    const r = parseCli([
      'run',
      'fix the bug',
      '--read-only',
      '--output-format',
      'json',
      '--no-delta',
      '--output-last-message',
      '/tmp/out.txt',
      '--max-turns',
      '5',
      '--session',
      's-42',
      '--port',
      '9000',
      '--debug',
      '--no-plugins',
    ]);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.message).toBe('fix the bug');
      expect(r.command.flags).toEqual({
        port: 9000,
        noPlugins: true,
        debug: true,
        readOnly: true,
        tick: undefined,
        background: false,
        outputFormat: 'json',
        noDelta: true,
        outputLastMessage: '/tmp/out.txt',
        ephemeral: false,
        maxTurns: 5,
        session: 's-42',
        continueLatest: false,
        fork: undefined,
      });
    } else {
      expect.unreachable('run 解析应成功');
    }
  });

  it('恰一个位置参数（零个/两个均退 2——不静默 join）', () => {
    expectUsage(['run'], '位置参数数目不符');
    expectUsage(['run', 'a', 'b'], '位置参数数目不符');
  });

  it('run 空串消息 = 用法错退 2（shell 变量展开为空常见形——修前恰一词空串过 arity 闸直送引擎）', () => {
    // 修前红锚：expectArity 只数词数——run '' 恰一词过闸，空提示词照送引擎
    expectUsage(['run', ''], '空串');
    // 裸终结符后空串同拒（literals 收纳同位——执法②不豁免空串）
    expectUsage(['run', '--', ''], '空串');
    // 正常消息不受影响（恰一非空照旧 ok——空串拒不误伤）
    const ok = parseCli(['run', 'hi']);
    expect(ok.ok).toBe(true);
    if (ok.ok && ok.command.kind === 'run') {
      expect(ok.command.message).toBe('hi');
    } else {
      expect.unreachable('run 正常消息解析应成功');
    }
  });

  it('- stdin 哨兵（07 §5 A1——CLI/SDK 进化批）：`--` 之前的位置参数位 `-` 受理为哨兵', () => {
    // 哨兵受理：message 位保持 `-` 占位 + stdinMessage 位在场（读入与三拒在 run 层）
    const r = parseCli(['run', '-']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.message).toBe('-');
      expect(r.command.stdinMessage).toBe(true);
    } else {
      expect.unreachable('run - 解析应成功');
    }
    // 旗标之后照常受理（哨兵与旗标位次正交）
    const r2 = parseCli(['run', '--debug', '-', '--ephemeral']);
    expect(r2.ok).toBe(true);
    if (r2.ok && r2.command.kind === 'run') {
      expect(r2.command.stdinMessage).toBe(true);
      expect(r2.command.flags.ephemeral).toBe(true);
    } else {
      expect.unreachable('run --debug - --ephemeral 解析应成功');
    }
  });

  it('- stdin 哨兵：`--` 终结符之后的 `-` 恒字面（执法②优先——冷读闸 B-1 裁定）', () => {
    const r = parseCli(['run', '--', '-']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      // 字面 `-` 的正道即本形——message 值 `-` 但绝不触发 stdin 读入
      expect(r.command.message).toBe('-');
      expect(r.command.stdinMessage).toBeUndefined();
    } else {
      expect.unreachable('run -- - 解析应成功');
    }
    // `--` 之前有旗标、之后 `-`：同为字面（dashIdx > termIdx）
    const r2 = parseCli(['run', '--read-only', '--', '-']);
    expect(r2.ok).toBe(true);
    if (r2.ok && r2.command.kind === 'run') {
      expect(r2.command.stdinMessage).toBeUndefined();
    } else {
      expect.unreachable('run --read-only -- - 解析应成功');
    }
  });

  it('- stdin 哨兵：--tick 互斥律同蒙（tick 形零位参——`-` 亦位参）', () => {
    expectUsage(['run', '--tick', 'myjob', '-'], '互斥');
  });

  it('- stdin 哨兵：非恰 `-` 词不误判（`-a` 自 2026-12-05 YOLO 线 Stage 1 起按未识别单横线词退 2——07 L807 主控补充注 ② 全入口律；修前落成字面消息）', () => {
    // 执法律① 对单 `-` 起头词扩句按全入口读（扫描器共用）：run 入口未声明 `-a`
    // （run 补 -s/-a 另立题）——「-a 当消息体送模型」的历史用法自此退 2；字面
    // 消息以 `-` 起头的正道 = 裸 `--` 终结符（执法②）
    expectUsage(['run', '-a'], '未识别旗标 -a');
    expect(parseCli(['run', '--', '-a'])).toMatchObject({ ok: true, command: { kind: 'run', message: '-a' } });
  });

  it('acp 子命令：零旗标零位参受理（07 §5——mcp 形同构）', () => {
    const r = parseCli(['acp']);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.command.kind).toBe('acp');
    } else {
      expect.unreachable('acp 解析应成功');
    }
    // 零旗标面：任何旗标/位参 = 用法错退 2（stdio 线不落日志噪音）
    expectUsage(['acp', '--debug'], '未识别旗标');
    expectUsage(['acp', 'x'], '位置参数数目不符');
  });

  it('--fork 不带值 = 取 cwd 最新分叉', () => {
    const r = parseCli(['run', 'hi', '--fork']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.fork).toEqual({ id: undefined });
    } else {
      expect.unreachable('fork 解析应成功');
    }
  });

  it('--fork <id> 带值分叉 + 尾随旗标不被误食为值', () => {
    const r = parseCli(['run', 'hi', '--fork', 's-7', '--debug']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.fork).toEqual({ id: 's-7' });
      expect(r.command.flags.debug).toBe(true);
    } else {
      expect.unreachable('fork 带值解析应成功');
    }
    const r2 = parseCli(['run', 'hi', '--fork', '--debug']);
    expect(r2.ok).toBe(true);
    if (r2.ok && r2.command.kind === 'run') {
      expect(r2.command.flags.fork).toEqual({ id: undefined }); // --debug 不当 fork 值
      expect(r2.command.flags.debug).toBe(true);
    } else {
      expect.unreachable('fork 尾随旗标解析应成功');
    }
  });

  it('--output-schema <file> 取值形收面（2026-09-15 落码批——07 §5 定形注兑现，原 boolean 闸翻除）', () => {
    const r = parseCli(['run', 'hi', '--output-schema', 'out.json']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.outputSchema).toBe('out.json');
    } else {
      expect.unreachable('--output-schema 取值形解析应成功');
    }
  });

  it('--output-schema 缺值即用法错（取值形 scanFlags 执法③）', () => {
    expectUsage(['run', 'hi', '--output-schema'], '--output-schema 须带值');
  });

  it('--tick <名> 取值形收面（批 20a——15a runner argv 契约跟齐）', () => {
    const r = parseCli(['run', '--read-only', '--tick', 'myjob']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.tick).toBe('myjob');
      expect(r.command.flags.readOnly).toBe(true);
      expect(r.command.message).toBe(''); // tick 形 message 置空串——提示词在 jobs 行内
    } else {
      expect.unreachable('tick 取值形解析应成功');
    }
  });

  it('--tick 与 message 位置参数互斥退 2（到点形态提示词在行内不在 argv）', () => {
    expectUsage(['run', '--tick', 'myjob', 'hi'], '互斥');
    expectUsage(['run', 'hi', '--tick', 'myjob'], '互斥');
  });

  it('--tick 缺值 = 取值旗标占位缺失退 2', () => {
    expectUsage(['run', 'hi', '--tick'], '须带值');
  });

  it('--preset <名> 合法三档解析（ap-3——值域单源 presets 闭集）', () => {
    for (const name of ['conservative', 'balanced', 'open'] as const) {
      const r = parseCli(['run', 'hi', '--preset', name]);
      expect(r.ok).toBe(true);
      if (r.ok && r.command.kind === 'run') {
        expect(r.command.flags.preset).toBe(name);
      } else {
        expect.unreachable(`--preset ${name} 解析应成功`);
      }
    }
  });

  it('--preset 值域外退 2（取值旗标 values 域执法）', () => {
    expectUsage(['run', 'hi', '--preset', 'yolo'], 'yolo');
  });

  it('--preset 缺值退 2', () => {
    expectUsage(['run', 'hi', '--preset'], '须带值');
  });

  it('--read-only × --preset 互斥退 2（同层 mode 冲突单选——预设档已含沙箱档位）', () => {
    expectUsage(['run', 'hi', '--read-only', '--preset', 'open'], '互斥');
    expectUsage(['run', 'hi', '--read-only', '--preset', 'conservative'], '互斥');
  });
});

describe('serve 族 + 管理动词', () => {
  it('serve 本体旗标面（daemon/port/no-delta——无 noPlugins）', () => {
    const r = parseCli(['serve', '--daemon', '--port', '9000', '--no-delta']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'serve') {
      expect(r.command.flags).toEqual({
        port: 9000,
        debug: false,
        daemon: true,
        noDelta: true,
        sdkPort: undefined,
        sdkHost: undefined,
      });
    } else {
      expect.unreachable('serve 解析应成功');
    }
  });

  it('daemon 形 sdk TCP 两旗标（--sdk-port/--sdk-host——07 §5 落码定名批）', () => {
    const r = parseCli(['serve', '--daemon', '--sdk-port', '8080', '--sdk-host', '127.0.0.1']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'serve') {
      expect(r.command.flags.sdkPort).toBe(8080);
      expect(r.command.flags.sdkHost).toBe('127.0.0.1');
    } else {
      expect.unreachable('serve daemon 解析应成功');
    }
  });

  it('--sdk-port/--sdk-host 为 daemon 形专属：前台 stdio 形传即退 2（防静默吞）', () => {
    expectUsage(['serve', '--sdk-port', '8080'], '只在 --daemon 时可用');
    expectUsage(['serve', '--sdk-host', '127.0.0.1'], '只在 --daemon 时可用');
  });

  it('--sdk-port 值域：非正整数/超 65535 退 2（执法③）', () => {
    expectUsage(['serve', '--daemon', '--sdk-port', '0'], '1–65535');
    expectUsage(['serve', '--daemon', '--sdk-port', '70000'], '1–65535');
    expectUsage(['serve', '--daemon', '--sdk-port', 'abc'], '1–65535');
  });

  it('--daemon × --debug 互斥：daemon 形 env-only，传入即用法错退 2（07 §5 2026-10-04 注——第八轮深扫 C2）', () => {
    // 修前两头不靠坏形：解析受理（无互斥拦）+ spawner argv 转发 --debug +
    // 子进程恒 debug:false（env-only 设计）静默吞旗标。拒收对称封口——
    // 与 --sdk-port 前台拒同族互斥法（执法⑤）
    expectUsage(['serve', '--daemon', '--debug'], '互斥');
  });

  it('前台 serve 照收 --debug（logger 提级实消费——daemon 互斥不伤前台形）', () => {
    const r = parseCli(['serve', '--debug']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'serve') {
      expect(r.command.flags.debug).toBe(true);
      expect(r.command.flags.daemon).toBe(false);
    } else {
      expect.unreachable('serve --debug 解析应成功');
    }
  });

  it('serve status / serve stop 管理动词（零旗标零参）', () => {
    expect(expectCommand(['serve', 'status'])).toMatchObject({ kind: 'serve-status' });
    expect(expectCommand(['serve', 'stop'])).toMatchObject({ kind: 'serve-stop' });
  });

  it('serve 未知第三词按位置参数执法退 2', () => {
    expectUsage(['serve', 'foo'], '位置参数数目不符');
    expectUsage(['serve', 'status', 'extra'], '位置参数数目不符');
  });
});

describe('mcp / dump-config / upgrade', () => {
  it('mcp 零旗标面（--debug 亦不收——MCP stdio 面不落日志噪音）', () => {
    const r = parseCli(['mcp']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.command.kind).toBe('mcp');
    expectUsage(['mcp', '--debug'], '未识别旗标');
  });

  it('dump-config 三旗标（--port 收下不起监听）', () => {
    const r = parseCli(['dump-config', '--port', '8080', '--no-plugins']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'dump-config') {
      expect(r.command.flags).toEqual({ port: 8080, noPlugins: true, debug: false });
    } else {
      expect.unreachable('dump-config 解析应成功');
    }
  });

  it('update 主名与 upgrade 别名同收 --debug（UX 对标批——Claude Code 双别名先例）', () => {
    // 主名 update（UX 对标批 2026-09-30：CLI 主名翻 update、upgrade 转别名——
    // 修前红锚：`berry update` 修前报未知子命令）
    const r = parseCli(['update', '--debug']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.command.kind).toBe('upgrade');
    expectUsage(['update', '--port', '8080'], '未识别旗标');
    // 别名 upgrade 同义同行为（kind 单一——解析层别名、内部类型零分叉）
    const r2 = parseCli(['upgrade', '--debug']);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.command.kind).toBe('upgrade');
  });
});

describe('plugins 子命令族', () => {
  it('list/check 零参', () => {
    expect(expectCommand(['plugins', 'list'])).toMatchObject({ kind: 'plugins', sub: { sub: 'list' } });
    expect(expectCommand(['plugins', 'check'])).toMatchObject({ kind: 'plugins', sub: { sub: 'check' } });
  });

  it('install <ref> 单参自含前缀（与账本 ref 同词法）+ --min-release-age 旗标', () => {
    expect(expectCommand(['plugins', 'install', 'npm:@scope/pkg@1.2.0'])).toMatchObject({
      kind: 'plugins',
      sub: { sub: 'install', ref: 'npm:@scope/pkg@1.2.0' },
    });
    expect(expectCommand(['plugins', 'install', 'git:https://example/x.git#v1'])).toMatchObject({
      kind: 'plugins',
      sub: { sub: 'install', ref: 'git:https://example/x.git#v1' },
    });
    // 旗标三级顶：值合法 / 0 显式关窗合法（nonNegativeInt 域）
    expect(expectCommand(['plugins', 'install', 'local:/tmp/p', '--min-release-age', '5'])).toMatchObject({
      sub: { sub: 'install', ref: 'local:/tmp/p', minReleaseAge: 5 },
    });
    expect(expectCommand(['plugins', 'install', 'local:/tmp/p', '--min-release-age', '0'])).toMatchObject({
      sub: { sub: 'install', minReleaseAge: 0 },
    });
    expectUsage(['plugins', 'install', 'local:/tmp/p', '--min-release-age', '-3'], '的整数');
    expectUsage(['plugins', 'install', 'local:/tmp/p', '--min-release-age', 'x'], '的整数');
    expectUsage(['plugins', 'install'], '位置参数数目不符');
    expectUsage(['plugins', 'install', 'httpd', 'x'], '位置参数数目不符'); // 单参形——双位置参即用法错
  });

  it('uninstall <id> [--confirm] [--data keep|purge]', () => {
    const r = parseCli(['plugins', 'uninstall', 'demo', '--confirm', '--data', 'purge']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'plugins' && r.command.sub.sub === 'uninstall') {
      expect(r.command.sub).toEqual({ sub: 'uninstall', id: 'demo', confirm: true, dataAction: 'purge' });
    } else {
      expect.unreachable('uninstall 解析应成功');
    }
    const bare = parseCli(['plugins', 'uninstall', 'demo']);
    if (bare.ok && bare.command.kind === 'plugins' && bare.command.sub.sub === 'uninstall') {
      expect(bare.command.sub.confirm).toBe(false); // 人面确认位缺省显式
      expect(bare.command.sub.dataAction).toBeUndefined();
    } else {
      expect.unreachable('uninstall 缺省解析应成功');
    }
    // --data 无 --confirm = 解析层用法错退 2（--data 是执行相载荷——修前漏到
    // 执行层才拒退 1；07 §5 三态契约用法错档归位）
    expectUsage(['plugins', 'uninstall', 'demo', '--data', 'purge'], '--confirm');
  });

  it('mount/unmount/toggle/update 恰一 id', () => {
    expect(expectCommand(['plugins', 'mount', 'demo'])).toMatchObject({
      kind: 'plugins',
      sub: { sub: 'mount', id: 'demo' },
    });
    expect(expectCommand(['plugins', 'toggle', 'core:exec'])).toMatchObject({
      kind: 'plugins',
      sub: { sub: 'toggle', id: 'core:exec' },
    });
    expectUsage(['plugins', 'update'], '位置参数数目不符');
    expectUsage(['plugins', 'unmount', 'a', 'b'], '位置参数数目不符');
  });

  it('缺子命令 / 未知子命令 / 越位 help', () => {
    expectUsage(['plugins'], '须带子命令');
    expectUsage(['plugins', 'enable', 'x'], '未知 plugins 子命令'); // enable/disable 弃用词——执法①同款防语义漂移
    const r = parseCli(['plugins', 'list', '--help']);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.command.kind).toBe('help');
  });
});

describe('sessions 子命令族', () => {
  it('archive / unarchive 两形（R178——05 §2.5 归档 CLI 对等位；目标参 = id 或名、恰一参；修前红：未知 sessions 子命令 usageFail）', () => {
    expect(expectCommand(['sessions', 'archive', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'archive', target: 's-42' },
    });
    // 名作目标参同样合法解析形（解析层不懂寻址——id 或名的分诊归执行层 resolveSessionTarget）
    expect(expectCommand(['sessions', 'unarchive', '重构登录页'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'unarchive', target: '重构登录页' },
    });
    expectUsage(['sessions', 'archive'], '位置参数数目不符'); // 恰一参（缺参退 2）
    expectUsage(['sessions', 'unarchive', 'a', 'b'], '位置参数数目不符'); // 多余位参退 2
    // 两提示行列入两动词（须带子命令 / 未知子命令的合法清单同步）
    expectUsage(['sessions'], 'archive');
    expectUsage(['sessions'], 'unarchive');
    expectUsage(['sessions', 'rm', 'x'], 'unarchive');
  });

  it('list/reindex 零参 + resume/fork/search/export 恰一参', () => {
    expect(expectCommand(['sessions', 'list'])).toMatchObject({ kind: 'sessions', sub: { sub: 'list' } });
    expect(expectCommand(['sessions', 'reindex'])).toMatchObject({ kind: 'sessions', sub: { sub: 'reindex' } });
    expect(expectCommand(['sessions', 'resume', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'resume', id: 's-42' },
    });
    expect(expectCommand(['sessions', 'fork', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'fork', id: 's-42' },
    });
    expect(expectCommand(['sessions', 'search', 'grep 怎么写'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'search', query: 'grep 怎么写' },
    });
    // export（07 §4.1 命令面增补批 C2——CLI 对等位：/export 的 CLI 半边）
    expect(expectCommand(['sessions', 'export', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'export', id: 's-42' },
    });
    // rename（2026-09-30 人面改名批第七动词）——两位参起，title 多词裸接
    // argv 重拼（与 TUI /rename 同律；含空格名走 shell 引号成单词亦并回）
    expect(expectCommand(['sessions', 'rename', 's-42', '新名'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'rename', id: 's-42', title: '新名' },
    });
    expect(expectCommand(['sessions', 'rename', 's-42', '新名', '多词', '接尾'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'rename', id: 's-42', title: '新名 多词 接尾' },
    });
  });

  it('缺参/未知子命令退 2', () => {
    expectUsage(['sessions', 'resume'], '位置参数数目不符');
    expectUsage(['sessions', 'export'], '位置参数数目不符'); // export 同一参律（恰一 id）
    expectUsage(['sessions', 'rename', 's-42'], '位置参数数目不符'); // rename 缺 title
    expectUsage(['sessions', 'rm', 'x'], '未知 sessions 子命令');
    expectUsage(['sessions'], '须带子命令');
  });

  // delete（05 §2.5 会话删除编排定形注④——第八动词两段式：--confirm 旗标
  // 与 plugins uninstall 同形；无旗标 = 只读报告档、有旗标 = 直删档）
  it('delete 第八动词：恰一 id + --confirm 旗标（缺省 false）', () => {
    expect(expectCommand(['sessions', 'delete', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'delete', id: 's-42', confirm: false },
    });
    expect(expectCommand(['sessions', 'delete', 's-42', '--confirm'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'delete', id: 's-42', confirm: true },
    });
    expectUsage(['sessions', 'delete'], '位置参数数目不符');
    expectUsage(['sessions', 'delete', 'a', 'b'], '位置参数数目不符');
  });

  // export --format 值旗标（05 §5.1 导出/导入对偶动词面批——jsonl 事件级金样
  // 形；值域执法与 plugins uninstall --data keep|purge 同形：值域外退 2）
  it('export --format 值旗标：markdown/jsonl 两值 + 缺省 markdown；值域外退 2', () => {
    // 修前红：--format 在现码未入 export 白名单——「未识别旗标」退 2（成功断言红）
    expect(expectCommand(['sessions', 'export', 's-42'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'export', id: 's-42', format: 'markdown' },
    });
    expect(expectCommand(['sessions', 'export', 's-42', '--format', 'markdown'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'export', id: 's-42', format: 'markdown' },
    });
    expect(expectCommand(['sessions', 'export', 's-42', '--format', 'jsonl'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'export', id: 's-42', format: 'jsonl' },
    });
    expectUsage(['sessions', 'export', 's-42', '--format', 'yaml'], '值域外');
    expectUsage(['sessions', 'export', 's-42', '--format'], '须带值');
    // 越位行为锁（对偶面第二三载体批——--format 值域字面量收编进共享
    // prescan 后 overreach 短路不丢）：id 在位时 --help 仍短路为 help 命令
    const overreach = parseCli(['sessions', 'export', 's-42', '--help']);
    expect(overreach.ok).toBe(true);
    if (overreach.ok && overreach.command.kind === 'help') {
      expect(overreach.command.overreach).toBe('--help');
    } else {
      expect.unreachable('应短路为 help');
    }
    // id 缺席时 arity 先于越位短路（既有序不漂移——finish 只在 arity 过后到达）
    expectUsage(['sessions', 'export', '--help'], '位置参数数目不符');
  });

  // import 第九动词（05 §5.1 导出/导入对偶动词面批——恰一文件参；四闸+
  // 种子前缀拷贝重建归执行层，本层只执法解析律）
  it('import 第九动词：恰一文件参；缺参/多参退 2', () => {
    // 修前红：import 在现码未知子命令面——「未知 sessions 子命令」退 2（成功断言红）
    expect(expectCommand(['sessions', 'import', '/tmp/golden.jsonl'])).toMatchObject({
      kind: 'sessions',
      sub: { sub: 'import', file: '/tmp/golden.jsonl' },
    });
    expectUsage(['sessions', 'import'], '位置参数数目不符');
    expectUsage(['sessions', 'import', 'a.jsonl', 'b.jsonl'], '位置参数数目不符');
    expectUsage(['sessions', 'import', 'a.jsonl', '--x'], '未识别旗标');
  });
});

describe('credentials 子命令族（c-5——03 §10.9 人面命令 CLI 面）', () => {
  it('add 全形（含 --namespace）/list/rm 解析成功', () => {
    expect(expectCommand(['credentials', 'add', 'anthropic', 'sk-x'])).toMatchObject({
      kind: 'credentials',
      sub: { sub: 'add', name: 'anthropic', value: 'sk-x' },
    });
    expect(expectCommand(['credentials', 'add', 'deploy', 'v-1', '--namespace', 'plugin:demo'])).toMatchObject({
      kind: 'credentials',
      sub: { sub: 'add', name: 'deploy', value: 'v-1', namespace: 'plugin:demo' },
    });
    expect(expectCommand(['credentials', 'list'])).toMatchObject({ kind: 'credentials', sub: { sub: 'list' } });
    expect(expectCommand(['credentials', 'rm', 'ghost', '--namespace', 'plugin:demo'])).toMatchObject({
      kind: 'credentials',
      sub: { sub: 'rm', name: 'ghost', namespace: 'plugin:demo' },
    });
  });

  it('--model-provider 旗标（ob-1）：add 受理 / 缺值退 2 / rm·list 白名单制天然拒', () => {
    expect(expectCommand(['credentials', 'add', 'anthropic', 'sk-x', '--model-provider', 'anthropic'])).toMatchObject({
      kind: 'credentials',
      sub: { sub: 'add', name: 'anthropic', value: 'sk-x', modelProvider: 'anthropic' },
    });
    expectUsage(['credentials', 'add', 'n', 'v', '--model-provider'], '须带值');
    // rm/list 旗标白名单不含 --model-provider——未识别旗标退 2（改绑走 add 重录）
    expectUsage(['credentials', 'rm', 'n', '--model-provider', 'anthropic'], '未识别旗标');
    expectUsage(['credentials', 'list', '--model-provider', 'anthropic'], '未识别旗标');
  });

  it('缺子命令/未知动词/arity 错/未识别旗标退 2（解析律——值域执法归命令件不在此层）', () => {
    expectUsage(['credentials'], '须带子命令');
    expectUsage(['credentials', '--namespace', 'host'], '须带子命令');
    expectUsage(['credentials', 'bogus'], '未知 credentials 子命令');
    expectUsage(['credentials', 'add', 'only-name'], '位置参数数目不符');
    expectUsage(['credentials', 'rm'], '位置参数数目不符');
    expectUsage(['credentials', 'list', 'extra'], '位置参数数目不符');
    expectUsage(['credentials', 'add', 'n', 'v', '--team', 'x'], '未识别旗标');
    // 坏形 namespace 在解析层放行（'team' 是合法词面）——执法在命令件（同码分流）
    expect(expectCommand(['credentials', 'add', 'n', 'v', '--namespace', 'team'])).toMatchObject({
      sub: { namespace: 'team' },
    });
  });
});

describe('models 子命令族（2026-12-10 模型解析指路与清单发现批——04 §9 ⑥ / 07 §5）', () => {
  it('discover 全形（含 --apply）解析成功', () => {
    expect(expectCommand(['models', 'discover', 'newapi'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'discover', channel: 'newapi', apply: false },
    });
    expect(expectCommand(['models', 'discover', 'newapi', '--apply'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'discover', channel: 'newapi', apply: true },
    });
  });

  it('status（2026-12-11 模型配置状态面批）：零参与 --json 解析成功', () => {
    expect(expectCommand(['models', 'status'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'status', json: false },
    });
    expect(expectCommand(['models', 'status', '--json'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'status', json: true },
    });
  });

  it('test/set/list（2026-12-11 命令族对等批）：位置参数与旗标解析成功', () => {
    expect(expectCommand(['models', 'test', 'newapi'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'test', target: 'newapi' },
    });
    expect(expectCommand(['models', 'test', 'newapi/glm-5.4'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'test', target: 'newapi/glm-5.4' },
    });
    expect(expectCommand(['models', 'set', 'newapi/glm-5.4'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'set', model: 'newapi/glm-5.4' },
    });
    expect(expectCommand(['models', 'list'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'list', json: false },
    });
    expect(expectCommand(['models', 'list', '--provider', 'newapi', '--json'])).toMatchObject({
      kind: 'models',
      sub: { sub: 'list', provider: 'newapi', json: true },
    });
  });

  it('缺子命令/未知动词/arity 错/未识别旗标退 2（解析律——发现面语义执法归命令件）', () => {
    expectUsage(['models'], '须带子命令');
    expectUsage(['models', '--apply'], '须带子命令');
    expectUsage(['models', 'fetch', 'x'], '未知 models 子命令');
    expectUsage(['models', 'discover'], '位置参数数目不符');
    expectUsage(['models', 'discover', 'a', 'b'], '位置参数数目不符');
    expectUsage(['models', 'discover', 'newapi', '--write'], '未识别旗标');
    expectUsage(['models', 'status', 'extra'], '位置参数数目不符');
    expectUsage(['models', 'status', '--yaml'], '未识别旗标');
    expectUsage(['models', 'discover', 'newapi', '--json'], '未识别旗标');
    expectUsage(['models', 'test'], '位置参数数目不符');
    expectUsage(['models', 'test', 'a', 'b'], '位置参数数目不符');
    expectUsage(['models', 'set'], '位置参数数目不符');
    expectUsage(['models', 'list', 'extra'], '位置参数数目不符');
    expectUsage(['models', 'list', '--provider'], '须带值');
    expectUsage(['models', 'set', 'm', '--json'], '未识别旗标');
  });
});

describe('doors 子命令族（g-2——03 §4.6 / 07 §5 定名：CLI 面 list 只读、写动词解析受理执行层语义拒）', () => {
  it('list/open/close 解析成功（open/close 为合法解析形——语义拒退 1 归执行层）', () => {
    expect(expectCommand(['doors', 'list'])).toMatchObject({ kind: 'doors', sub: { sub: 'list' } });
    expect(expectCommand(['doors', 'open', 'sessions.observe-cross'])).toMatchObject({
      kind: 'doors',
      sub: { sub: 'open', door: 'sessions.observe-cross' },
    });
    expect(expectCommand(['doors', 'close', 'sessions.control-cross'])).toMatchObject({
      kind: 'doors',
      sub: { sub: 'close', door: 'sessions.control-cross' },
    });
  });

  it('缺子命令/未知动词/arity 错退 2（值域执法归段编辑腿单源——解析层值域外照常放行）', () => {
    expectUsage(['doors'], '须带子命令');
    expectUsage(['doors', 'bogus'], '未知 doors 子命令');
    expectUsage(['doors', 'open'], '位置参数数目不符');
    expectUsage(['doors', 'list', 'extra'], '位置参数数目不符');
    expectUsage(['doors', 'open', 'a', 'b'], '位置参数数目不符');
    // 值域外能力位在解析层放行（词面合法）——执法在 plugin-store 段编辑腿
    expect(expectCommand(['doors', 'open', 'channels.ui-backend'])).toMatchObject({
      sub: { door: 'channels.ui-backend' },
    });
  });
});

describe('mcp 同词双面（07 §5 B5——CLI/SDK 进化批）', () => {
  it('bare 形 = server 包装维持；子命令族分派受理', () => {
    const bare = parseCli(['mcp']);
    expect(bare.ok && bare.command.kind).toBe('mcp');
    const list = parseCli(['mcp', 'list']);
    expect(list.ok && list.command.kind === 'mcp-manage').toBe(true);
    const add = parseCli(['mcp', 'add', 'fs', '/bin/tool', '--stdio']);
    // server 自带旗标须裸 -- 终结符（执法②保真）——直传即未识别旗标拒
    expectUsage(['mcp', 'add', 'fs', '/bin/tool', '--stdio'], '未识别旗标');
    const addOk = parseCli(['mcp', 'add', 'fs', '/bin/tool', '--', '--stdio', '-v']);
    if (addOk.ok && addOk.command.kind === 'mcp-manage' && addOk.command.manage.sub === 'add') {
      expect(addOk.command.manage.name).toBe('fs');
      expect(addOk.command.manage.command).toBe('/bin/tool');
      expect(addOk.command.manage.args).toEqual(['--stdio', '-v']);
    } else {
      expect.unreachable('mcp add -- 形解析应成功');
    }
    void add;
    const remove = parseCli(['mcp', 'remove', 'fs']);
    expect(remove.ok && remove.command.kind === 'mcp-manage').toBe(true);
  });

  it('位参数执法：add 至少两参 / remove 恰一参 / 未知 sub 指路', () => {
    expectUsage(['mcp', 'add', 'only-one'], '位置参数数目不符');
    expectUsage(['mcp', 'remove'], '位置参数数目不符');
    expectUsage(['mcp', 'frobnicate'], '未知 mcp 子命令');
  });
});

describe('--answers 预填解析（07 §5 B3——CLI/SDK 进化批）', () => {
  it('合法形受理：全等/通配/后条胜出保序', () => {
    const r = parseCli(['run', '--answers', 'bash=reject,write*=approve,write=always', 'hi']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.answers).toEqual([
        { tool: 'bash', answer: 'reject' },
        { tool: 'write*', answer: 'approve' },
        { tool: 'write', answer: 'always' },
      ]);
    } else {
      expect.unreachable('--answers 合法形解析应成功');
    }
  });

  it('坏形三族退 2：条形/工具词法/答案值域', () => {
    expectUsage(['run', '--answers', 'bash', 'hi'], '条形');
    expectUsage(['run', '--answers', 'bash=maybe', 'hi'], '值域外');
    expectUsage(['run', '--answers', 'ba sh=approve', 'hi'], '格式不对');
  });

  it('--ephemeral 互斥（S-6：审计对照 durable 承诺结构性不成立）', () => {
    expectUsage(['run', '--ephemeral', '--answers', 'bash=approve', 'hi'], '互斥');
  });

  it('--answers 与 --preset 正交（B-8 收口锁：两旗标同传各自在场——预设调策略输入、预填调答案侧）', () => {
    const r = parseCli(['run', '--answers', 'write=approve', '--preset', 'balanced', 'hi']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'run') {
      expect(r.command.flags.answers).toEqual([{ tool: 'write', answer: 'approve' }]);
      expect(r.command.flags.preset).toBe('balanced');
    } else {
      expect.unreachable('正交组合解析应成功');
    }
  });
});

describe('插件旗标受理（B4——03 §1.2：注入形声明集 + 执法律① 不破）', () => {
  const declared = {
    types: new Map<string, 'boolean' | 'string'>([
      ['plan', 'boolean'],
      ['target-dir', 'string'],
    ]),
  };

  it('TUI 与 run 两入口受理声明旗标（boolean/string 两型值抽出）', () => {
    const tui = parseCli(['--plan', '--target-dir', '/tmp/x'], declared);
    expect(tui.ok).toBe(true);
    if (tui.ok && tui.command.kind === 'tui') {
      expect(tui.command.flags.pluginFlags).toEqual(
        new Map<string, string | boolean>([
          ['plan', true],
          ['target-dir', '/tmp/x'],
        ]),
      );
    } else {
      expect.unreachable('TUI 插件旗标解析应成功');
    }
    const run = parseCli(['run', '--plan', 'hi'], declared);
    expect(run.ok).toBe(true);
    if (run.ok && run.command.kind === 'run') {
      expect(run.command.flags.pluginFlags).toEqual(new Map<string, string | boolean>([['plan', true]]));
    } else {
      expect.unreachable('run 插件旗标解析应成功');
    }
  });

  it('未声明照拒退 2（执法律① 不破）+ 在场未传值 = 缺席键（三态分明）', () => {
    expectUsage(['run', '--mystery', 'hi'], '未识别旗标');
    const run = parseCli(['run', 'hi'], declared);
    expect(run.ok && run.command.kind === 'run' && run.command.flags.pluginFlags).toBeUndefined();
  });

  it('serve 入口不受理（零旗标面律——声明集不并表）', () => {
    expectUsage(['serve', '--plan'], '未识别旗标');
  });

  it('B-9 收口锁：HOST_FLAG_WORDS 全表含同批新词 --answers（防后批手并 SCHEMAS 漏词）', () => {
    expect(HOST_FLAG_WORDS).toContain('answers');
    expect(HOST_FLAG_WORDS).toContain('output-format'); // 既有词对照
  });
});

describe('TUI 入口可选初始 prompt（R61——07 §4.1 L807 执法律⑥ / L490 / L809 / L811）', () => {
  it('单位置参数 = kind tui + flags.initialPrompt（修前红：非旗标首词落未知子命令退 2）', () => {
    const r = parseCli(['hello']);
    expect(r.ok).toBe(true);
    if (r.ok && r.command.kind === 'tui') {
      expect(r.command.flags.initialPrompt).toBe('hello');
    } else {
      expect.unreachable('berry <prompt> 应为 tui');
    }
    // 旗标与位置参数并存
    const withFlag = parseCli(['--debug', '--port', '8080', '你好']);
    expect(withFlag.ok && withFlag.command.kind === 'tui' && withFlag.command.flags.initialPrompt).toBe('你好');
  });

  it('多位置参数 = 用法错退 2（多词 prompt 须加引号）；合法集词面仍列全子命令', () => {
    expectUsage(['hello', 'world'], '加引号');
    const r = parseCli(['frobnicate', 'x']);
    expect(!r.ok && r.message).toContain('credentials');
  });

  it('裸 -- 终结符后的词按位置参数收（以 -- 起头的 prompt 保真）；终结符后多词仍退 2', () => {
    const r = parseCli(['--', '--not-a-flag']);
    expect(r.ok && r.command.kind === 'tui' && r.command.flags.initialPrompt).toBe('--not-a-flag');
    expectUsage(['--', 'a', 'b'], '加引号');
  });

  it('位置参数不进旗标扫描：未识别 -- 词仍退 2（执法律① 不破）；取值旗标缺值仍退 2', () => {
    expectUsage(['hello', '--verbos'], '未识别旗标');
    expectUsage(['--port'], '须带值');
  });

  it('无参 = TUI 且 initialPrompt 缺席（既有形零变）', () => {
    const r = parseCli([]);
    expect(r.ok && r.command.kind === 'tui' && r.command.flags.initialPrompt).toBeUndefined();
  });
});

/* ---------------- TUI 入口四旗标先行（R177——2026-12-05 YOLO 线 Stage 1：07 L490 / L807 本日批注 + 主控补充注） ---------------- */

describe('TUI 四旗标 -s / -a / --preset / -m（R177 先行四枚——短旗是长旗的别名）', () => {
  it('【修前红】短旗与长旗同收同值：-s/--sandbox、-a/--approval、--preset、-m/--model', () => {
    for (const argv of [
      ['-s', 'danger', '-a', 'on-request', '-m', 'faux/m1'],
      ['--sandbox', 'danger', '--approval', 'on-request', '--model', 'faux/m1'],
    ]) {
      const command = expectCommand(argv);
      expect(command.kind).toBe('tui');
      if (command.kind !== 'tui') expect.unreachable('应为 TUI');
      expect(command.flags.sandbox).toBe('danger');
      expect(command.flags.approval).toBe('on-request');
      expect(command.flags.model).toBe('faux/m1');
      // 位置参数 0..1 律不破：取值旗标不落位置参数
      expect(command.flags.initialPrompt).toBeUndefined();
    }
    // --preset 单给（与 -s / -a 互斥——见互斥用例）
    for (const name of ['conservative', 'balanced', 'open'] as const) {
      const presetCommand = expectCommand(['--preset', name]);
      expect(presetCommand.kind).toBe('tui');
      if (presetCommand.kind !== 'tui') expect.unreachable('应为 TUI');
      expect(presetCommand.flags.preset).toBe(name);
    }
  });

  it('【修前红】贴值与分写两形同认：-sdanger ≡ -s danger、-aon-request、-mfaux/m1', () => {
    const attached = expectCommand(['-sdanger', '-aon-request', '-mfaux/m1', '你好']);
    const split = expectCommand(['-s', 'danger', '-a', 'on-request', '-m', 'faux/m1', '你好']);
    expect(attached).toEqual(split);
    if (attached.kind !== 'tui') expect.unreachable('应为 TUI');
    expect(attached.flags.sandbox).toBe('danger');
    expect(attached.flags.initialPrompt).toBe('你好');
  });

  it('【修前红】缺值 / 空值 / 值域外：判据与报文同长形（报文点名长旗）', () => {
    expectUsage(['-s'], '--sandbox 须带值');
    expectUsage(['-s', ''], '--sandbox 须带值');
    expectUsage(['-s', 'yolo'], '--sandbox 值域外：yolo');
    expectUsage(['-a'], '--approval 须带值');
    expectUsage(['-a', ''], '--approval 须带值');
    expectUsage(['-a', 'sometimes'], '--approval 值域外：sometimes');
    // 2026-12-07 闭集四值（07 L807 本日批注 ②）：auto_approve / yolo / always 仍坏词
    expectUsage(['-a', 'auto_approve'], '--approval 值域外：auto_approve');
    expectUsage(['-a', 'yolo'], '--approval 值域外：yolo');
    expectUsage(['-a', 'always'], '--approval 值域外：always');
    expectUsage(['-m'], '--model 须带值');
    expectUsage(['--preset'], '--preset 须带值');
    expectUsage(['--preset', 'yolo'], '--preset 值域外：yolo');
    // 贴值形同受值域执法
    expectUsage(['-syolo'], '--sandbox 值域外：yolo');
    expectUsage(['-asometimes'], '--approval 值域外：sometimes');
  });

  it('【修前红】互斥表补全：-s × --preset 与 -a × --preset 皆用法错（预设已含两轴——一轴一主）', () => {
    expectUsage(['-s', 'danger', '--preset', 'open'], '--sandbox 与 --preset 互斥');
    expectUsage(['--sandbox', 'read-only', '--preset', 'conservative'], '--sandbox 与 --preset 互斥');
    expectUsage(['-sdanger', '--preset', 'balanced'], '--sandbox 与 --preset 互斥'); // 贴值形同判在场
    expectUsage(['-a', 'never', '--preset', 'open'], '--approval 与 --preset 互斥');
    // 互斥文案随预设翻档（07 L807 本日批注 ③）：三预设均不含 auto-approve——balanced / open 配 on-request、conservative 配 ask
    expect(usageMessage(['-a', 'auto-approve', '--preset', 'balanced'])).toContain(
      '--preset 已含审批策略（conservative=ask，balanced/open=on-request；均不含 auto-approve）',
    );
    expectUsage(['--approval', 'ask', '--preset', 'balanced'], '--approval 与 --preset 互斥');
    // 对照：-s 与 -a 同给合法（两旋钮各一主）；2026-12-07 起 YOLO 的启动期显式达成形 = -s danger -a auto-approve
    expect(parseCli(['-s', 'danger', '-a', 'on-request']).ok).toBe(true);
    expect(parseCli(['-s', 'danger', '-a', 'auto-approve']).ok).toBe(true);
    expect(parseCli(['-a', 'auto-approve']).ok).toBe(true); // 单给 -a auto-approve 合法（沙箱在座的全自动——出启动提示）
    // 对照：--preset 单给合法
    expect(parseCli(['--preset', 'open']).ok).toBe(true);
    // 对照：--preset 与 -m 并给合法（零变锚——07 L807 ④ 互斥表不含 -m：预设选的是
    // 权限预设、-m 选的是模型，二者正交；解析面两值各自在场，透传面见 tui-entry 测试）
    const presetWithModel = expectCommand(['--preset', 'open', '-m', 'faux/m1']);
    expect(presetWithModel.kind === 'tui' && presetWithModel.flags.preset).toBe('open');
    expect(presetWithModel.kind === 'tui' && presetWithModel.flags.model).toBe('faux/m1');
  });

  it('【修前红】未识别的单横线词 = 用法错退 2（全入口——扫描器共用；修前落成初始提示词送模型）', () => {
    // TUI 入口：修前 `berry -x` 起屏即把 -x 当提示词提交
    expectUsage(['-x'], '未识别旗标 -x（全部旗标见 --help）');
    expectUsage(['-x', 'foo'], '未识别旗标 -x');
    expectUsage(['-xyz'], '未识别旗标 -xyz'); // 无短名匹配的单横线词
    // 对照：-abc = 短旗 -a 贴值「bc」——走值域执法（同退 2，报文点名长旗）
    expectUsage(['-abc'], '--approval 值域外：bc');
    // run 入口（未声明短旗的入口同律）
    expectUsage(['run', '-x'], '未识别旗标 -x');
    expectUsage(['run', '-x', 'hi'], '未识别旗标 -x');
    // 子命令内部与零旗标面入口同律
    expectUsage(['mcp', 'add', 'fs', '/bin/tool', '-x'], '未识别旗标 -x');
    expectUsage(['acp', '-x'], '未识别旗标 -x');
    // sessions 族首位置参数按子命令分派——`-x` 落「未知 sessions 子命令」同退 2（词在扫描器之前，
    // 报文异而退出码同——全入口律的落点恒为用法错档）
    expect(parseCli(['sessions', '-x'])).toMatchObject({ ok: false, exitCode: 2 });
    // 既有律不破：以 `-` 起头的提示词内容经裸 -- 终结符送达
    const literal = expectCommand(['--', '-x']);
    expect(literal.kind === 'tui' && literal.flags.initialPrompt).toBe('-x');
    const runLiteral = expectCommand(['run', '--', '-x']);
    expect(runLiteral.kind === 'run' && runLiteral.message).toBe('-x');
  });

  it('【修前红】`-s=danger` 形不认——按未识别单横线词处置（短旗取值只有贴值与分写两形）', () => {
    expectUsage(['-s=danger'], '未识别旗标 -s=danger');
    expectUsage(['-a=on-request'], '未识别旗标 -a=on-request');
    expectUsage(['-m=faux/m1'], '未识别旗标 -m=faux/m1');
  });

  it('裸 `-` 不入单横线律（恰一横 = run 的 stdin 哨兵 / 字面位置参数——07 §5 A1 既有律）', () => {
    // run 的 stdin 哨兵沿旧（既有专测见上——本例为律文边界锁）
    const sentinel = expectCommand(['run', '-']);
    expect(sentinel.kind === 'run' && sentinel.stdinMessage).toBe(true);
    // TUI 入口裸 - 仍是单位置参数（不入「未识别单横线词」——行为零变）
    const tui = expectCommand(['-']);
    expect(tui.kind === 'tui' && tui.flags.initialPrompt).toBe('-');
  });

  it('宿主旗标词聚合表随四旗标入册（B4 宿主词保留比对源——插件不得声明同名旗标）', () => {
    for (const word of ['sandbox', 'approval', 'preset', 'model']) expect(HOST_FLAG_WORDS).toContain(word);
  });
});

/**
 * 全入口通用旗标 `--data-dir`（2026-12-11 多开与指纹批——07 §5 同批注）。
 *
 * 修前换数据目录只能靠 env `BERRY_AGENT_DATA_DIR`：CLI 面无表达位，撞「数据
 * 目录已有活跃进程」后用户唯一正解走不通。本批前置提取一遍、全入口通用。
 */
describe('全入口通用旗标 --data-dir', () => {
  it('TUI 主入口收（命令面带目录位）', () => {
    const cmd = expectCommand(['--data-dir', '/tmp/berry-b2']);
    expect(cmd.kind).toBe('tui');
    expect(cmd.dataDir).toBe('/tmp/berry-b2');
  });

  it('run 收（旗标位置无关——前置提取先于命令分派）', () => {
    const cmd = expectCommand(['run', '--data-dir', '/tmp/berry-b2', 'hi']);
    expect(cmd.kind).toBe('run');
    expect(cmd.dataDir).toBe('/tmp/berry-b2');
  });

  it('子命令族同收（sessions 形）', () => {
    const cmd = expectCommand(['sessions', 'list', '--data-dir', '/tmp/berry-b3']);
    expect(cmd.kind).toBe('sessions');
    expect(cmd.dataDir).toBe('/tmp/berry-b3');
  });

  it('缺值 / 空串 / 以 -- 起头 → 用法错退 2（与扫描器缺值律同）', () => {
    expectUsage(['--data-dir'], '--data-dir 须带值');
    expectUsage(['run', 'hi', '--data-dir'], '--data-dir 须带值');
    expectUsage(['--data-dir', '--debug'], '--data-dir 须带值');
  });

  it('裸 -- 之后的 --data-dir 不提取（消息内容保真——执法② 不让位）', () => {
    const cmd = expectCommand(['run', '--', '--data-dir']);
    expect(cmd.kind).toBe('run');
    expect(cmd.dataDir).toBeUndefined();
    if (cmd.kind === 'run') expect(cmd.message).toBe('--data-dir');
  });

  it('重复出现后者胜（与扫描器 Map 语义同）', () => {
    const cmd = expectCommand(['--data-dir', '/tmp/a', '--data-dir', '/tmp/b']);
    expect(cmd.dataDir).toBe('/tmp/b');
  });

  it('HOST_FLAG_WORDS 收录 data-dir（插件旗标撞名判据 + 词表完整性）', () => {
    // 解析面单独提取、不进各入口 schema 表——词表须显式收，否则插件可声明同名
    // 旗标而撞名判据看不见（修前漏词）
    expect(HOST_FLAG_WORDS).toContain('data-dir');
  });

  it('缺席 → 命令形不带目录位（执行器走 env/缺省梯子）', () => {
    const cmd = expectCommand([]);
    expect(cmd.dataDir).toBeUndefined();
  });
});
