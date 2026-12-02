/**
 * 命令面测试（03 §2.2 签名定形 + §2.7 冲突律——批 10a）：
 * 词法闸（CHANNEL_COMMAND_INVALID）/ 后写胜出 / disposer 防误注 /
 * parse 输入行 / tokenize 引号感知切分 / dispatch 命中与未命中。
 *
 * 2026-12-02 TUI 对标 Codex 批 Wave 1 契约测试（03 §2.2 registerCommand 条
 * R27 批注——第四位 options 三新位 aliases / hidden / availableDuringTask；
 * R06 批注——词法外命令名解析 parseSlashCommandName 只约束未知命令判定的
 * 命名面、不约束注册面）：缺省值 = 现行行为、既有三参调用零破坏。
 */
import { describe, expect, it } from 'vitest';
import { CommandRegistry, parseSlashCommandName, tokenize } from './commands.js';
import { BaseError } from '../contracts/index.js';

describe('CommandRegistry 词法闸', () => {
  it('合法词形注册通过：单段 / 连字符 / 冒号子段', () => {
    const reg = new CommandRegistry();
    expect(() => reg.register('help', () => {})).not.toThrow();
    expect(() => reg.register('memory-export', () => {})).not.toThrow();
    expect(() => reg.register('skill:name', () => {})).not.toThrow();
  });

  it('词法违例拒注册：大写 / 空串 / 空白 / 斜杠 / 数字开头 / 下划线', () => {
    const reg = new CommandRegistry();
    for (const bad of ['Help', '', 'a b', 'a/b', '1st', 'a_b', '/x', 'a:']) {
      try {
        reg.register(bad, () => {});
        expect.unreachable(`应拒绝：${JSON.stringify(bad)}`);
      } catch (err) {
        expect(err).toBeInstanceOf(BaseError);
        expect((err as BaseError).code).toBe('CHANNEL_COMMAND_INVALID');
      }
    }
  });
});

describe('CommandRegistry 后写胜出与 disposer', () => {
  it('撞名后写覆盖：dispatch 走新 handler', async () => {
    const reg = new CommandRegistry();
    const calls: string[] = [];
    reg.register('cmd', () => {
      calls.push('first');
    });
    reg.register('cmd', () => {
      calls.push('second');
    });
    expect(await reg.dispatch('/cmd')).toBe(true);
    expect(calls).toEqual(['second']);
  });

  it('被覆盖的旧 disposer 是 no-op（不误注接任者）；现任 disposer 正常注销', async () => {
    const reg = new CommandRegistry();
    let who = '';
    const disposeFirst = reg.register('cmd', () => {
      who = 'first';
    });
    const disposeSecond = reg.register('cmd', () => {
      who = 'second';
    });
    // 旧 disposer：已被后写覆盖——调用是 no-op（接任者仍在任，dispatch 走接任者）
    disposeFirst();
    await reg.dispatch('/cmd');
    expect(who).toBe('second');
    // 现任 disposer 注销
    disposeSecond();
    expect(await reg.dispatch('/cmd')).toBe(false);
  });

  it('list 报注册序与 description', () => {
    const reg = new CommandRegistry();
    reg.register('a', () => {}, 'desc-a');
    reg.register('b', () => {});
    const names = reg.list().map((c) => c.name);
    expect(names).toEqual(['a', 'b']);
    expect(reg.list()[0]?.description).toBe('desc-a');
  });
});

describe('CommandRegistry 三新位契约（03 §2.2 registerCommand 条 R27 批注——Wave 1 契约测试）', () => {
  it('缺省值 = 现行行为：不传 options 时三新位取缺省（aliases 空 / hidden false / availableDuringTask true）', () => {
    const reg = new CommandRegistry();
    reg.register('plain', () => {}, '说明');
    // get 与 list 两读面同形——消费方免判 undefined
    for (const spec of [reg.get('plain'), reg.list()[0]]) {
      expect(spec).toMatchObject({
        name: 'plain',
        description: '说明',
        aliases: [],
        hidden: false,
        availableDuringTask: true,
      });
    }
    expect(reg.has('plain')).toBe(true);
  });

  it('options 三位透传进注册条目（get / list 两读面）', () => {
    const reg = new CommandRegistry();
    reg.register('secret-cmd', () => {}, undefined, {
      aliases: ['sc', 'sec'],
      hidden: true,
      availableDuringTask: false,
    });
    const spec = reg.get('secret-cmd');
    expect(spec).toMatchObject({
      name: 'secret-cmd',
      aliases: ['sc', 'sec'],
      hidden: true,
      availableDuringTask: false,
    });
    expect(reg.list()[0]).toMatchObject({ hidden: true, availableDuringTask: false });
  });

  it('aliases 是同一 handler 的第二查找键：别名 dispatch 随主名条目、get 返主名、has 别名可中', async () => {
    const reg = new CommandRegistry();
    const calls: string[] = [];
    reg.register(
      'main',
      (args) => {
        calls.push(`main:${args.raw}`);
      },
      '说明',
      { aliases: ['alias-one'] },
    );
    expect(await reg.dispatch('/alias-one x')).toBe(true);
    expect(calls).toEqual(['main:x']); // 同一 handler、实参随行
    expect(reg.get('alias-one')?.name).toBe('main'); // 分发随主名条目
    expect(reg.has('alias-one')).toBe(true);
    expect(reg.has('main')).toBe(true);
    expect(reg.has('nope')).toBe(false);
    // 命令册类消费面只列主名——别名键不进 list
    expect(reg.list().map((c) => c.name)).toEqual(['main']);
  });

  it('别名词法与执法同主名：违例拒 CHANNEL_COMMAND_INVALID 且整笔不注册（主名亦不留）', () => {
    const reg = new CommandRegistry();
    for (const bad of ['Bad', 'a b', 'a/b', '1st', 'a_b', '']) {
      try {
        reg.register('ok-name', () => {}, undefined, { aliases: [bad] });
        expect.unreachable(`应拒绝别名：${JSON.stringify(bad)}`);
      } catch (err) {
        expect(err).toBeInstanceOf(BaseError);
        expect((err as BaseError).code).toBe('CHANNEL_COMMAND_INVALID');
      }
    }
    expect(reg.has('ok-name')).toBe(false); // 原子性：别名违例整笔不入册
    expect(reg.list()).toEqual([]);
  });

  it('别名撞名不拒、后写胜出（§2.7 同律）：别名与主名同属可换实现位', async () => {
    const reg = new CommandRegistry();
    const calls: string[] = [];
    reg.register(
      'first',
      () => {
        calls.push('first');
      },
      undefined,
      { aliases: ['shared'] },
    );
    reg.register(
      'second',
      () => {
        calls.push('second');
      },
      undefined,
      { aliases: ['shared'] },
    );
    await reg.dispatch('/shared');
    expect(calls).toEqual(['second']); // 后写胜出
    await reg.dispatch('/first');
    expect(calls).toEqual(['second', 'first']); // 先注册者主名不受影响
    expect(reg.get('shared')?.name).toBe('second');
  });

  it('disposer 别名键同主名律：仅摘仍是本条的键（被后写接任的键不误注）', async () => {
    const reg = new CommandRegistry();
    const calls: string[] = [];
    const disposeA = reg.register(
      'alpha',
      () => {
        calls.push('alpha');
      },
      undefined,
      { aliases: ['beta'] },
    );
    // beta 键被后注册者以主名接任
    const disposeB = reg.register(
      'beta',
      () => {
        calls.push('beta-cmd');
      },
      undefined,
      { aliases: ['gamma'] },
    );
    disposeA(); // 注销 alpha：主名键摘除；beta 键已是 B 的——不误注
    expect(reg.has('alpha')).toBe(false);
    expect(reg.has('beta')).toBe(true);
    expect(reg.get('beta')?.name).toBe('beta');
    await reg.dispatch('/beta');
    expect(calls).toEqual(['beta-cmd']);
    disposeB(); // 注销 beta：主名 + 其别名 gamma 一并摘除
    expect(reg.has('beta')).toBe(false);
    expect(reg.has('gamma')).toBe(false);
    expect(reg.list()).toEqual([]);
  });
});

describe('parseSlashCommandName 命令名解析（03 §2.2 R06 批注——未知命令判定的命名面，词法外）', () => {
  it('行首 / 起手：首个空白前的整段是命令名（实参不看）', () => {
    expect(parseSlashCommandName('/vim')).toEqual({ name: 'vim' });
    expect(parseSlashCommandName('/memory-export keep "a b"')).toEqual({ name: 'memory-export' });
    expect(parseSlashCommandName('/skill:name arg')).toEqual({ name: 'skill:name' }); // 冒号子段整段为名
    // 多行稿取首行首段（换行即空白）
    expect(parseSlashCommandName('/status\n第二行')).toEqual({ name: 'status' });
  });

  it('词法不约束未知命令判定：大写等词法外名字照样解析出命令名（未注册即未识别）', () => {
    expect(parseSlashCommandName('/Foo')).toEqual({ name: 'Foo' });
    expect(parseSlashCommandName('/claer')).toEqual({ name: 'claer' });
  });

  it('不作命令的形：行首空白起手 / 裸 / 空名 / 命令名含 /（路径起手）/ 非 / 起手', () => {
    expect(parseSlashCommandName(' /vim')).toBeNull(); // 行首空白起手不视为命令
    expect(parseSlashCommandName('\t/vim')).toBeNull();
    expect(parseSlashCommandName('/')).toBeNull(); // 空名
    expect(parseSlashCommandName('/ ')).toBeNull();
    expect(parseSlashCommandName('/usr/bin/env FOO=1 cmd')).toBeNull(); // 路径起手
    expect(parseSlashCommandName('plain text')).toBeNull();
    expect(parseSlashCommandName('')).toBeNull();
  });
});

describe('parse 输入行', () => {
  const reg = new CommandRegistry();

  it('非 / 开头 → null（普通消息路——处置归驱动侧）', () => {
    expect(reg.parse('hello world')).toBeNull();
    expect(reg.parse('')).toBeNull();
  });

  it('/name 与 /name rest… 解析', () => {
    expect(reg.parse('/help')).toEqual({ name: 'help', args: { raw: '', argv: [] } });
    expect(reg.parse('/memory-export keep "a b"')).toEqual({
      name: 'memory-export',
      args: { raw: 'keep "a b"', argv: ['keep', 'a b'] },
    });
  });

  it('词法非法名（大写等）→ null：非命令形收场，不当命令执行', () => {
    expect(reg.parse('/Bad name')).toBeNull();
    expect(reg.parse('/')).toBeNull();
  });
});

describe('dispatch', () => {
  it('命中注册命令 → 执行（raw/argv 双轨）返回 true', async () => {
    const reg = new CommandRegistry();
    let got: { raw: string; argv: readonly string[] } | undefined;
    reg.register('do', (args) => {
      got = { raw: args.raw, argv: args.argv };
    });
    expect(await reg.dispatch('/do x "y z"')).toBe(true);
    expect(got).toEqual({ raw: 'x "y z"', argv: ['x', 'y z'] });
  });

  it('未注册名与非命令形 → false（不抛）', async () => {
    const reg = new CommandRegistry();
    expect(await reg.dispatch('/nope arg')).toBe(false);
    expect(await reg.dispatch('plain text')).toBe(false);
  });

  it('异步 handler 等待完成（void/Promise 双形）', async () => {
    const reg = new CommandRegistry();
    let flag = false;
    reg.register('slow', async () => {
      await Promise.resolve();
      flag = true;
    });
    await reg.dispatch('/slow');
    expect(flag).toBe(true);
  });

  // ix-2——07 §4.3 档位 2：发起会话显式位（CLI 面缺席 / TUI 注入聚焦会话）
  it('dispatch 第二参 sessionId 透传 CommandArgs（缺席时 args 不含该位）', async () => {
    const reg = new CommandRegistry();
    let withSid: string | undefined;
    let withoutSid: boolean | undefined;
    reg.register('anchored', (args) => {
      withSid = (args as { sessionId?: string }).sessionId;
    });
    reg.register('bare', (args) => {
      withoutSid = 'sessionId' in args;
    });
    await reg.dispatch('/anchored', 's-42');
    expect(withSid).toBe('s-42');
    await reg.dispatch('/bare');
    expect(withoutSid).toBe(false);
  });
});

describe('tokenize 引号感知切分', () => {
  it('裸词按空白切（多空白折叠）', () => {
    expect(tokenize('a  b\tc')).toEqual(['a', 'b', 'c']);
  });

  it('双引号保内部空格；单引号保字面', () => {
    expect(tokenize('a "b c" d')).toEqual(['a', 'b c', 'd']);
    // 裸词中途遇引号 = shell 拼接语义（'it's → it 拼接 s，行尾宽容收口）
    expect(tokenize("it's")).toEqual(['its']);
  });

  it('相邻引号段拼接（shell 语义）；空引号段产出空串', () => {
    expect(tokenize("'it''s'")).toEqual(['its']);
    expect(tokenize('"" x')).toEqual(['', 'x']);
  });

  it('未闭合引号行尾宽容收口', () => {
    expect(tokenize('a "unclosed tail')).toEqual(['a', 'unclosed tail']);
  });

  it('空输入与纯空白 → 空数组', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('   ')).toEqual([]);
  });
});
