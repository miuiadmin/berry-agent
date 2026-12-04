/**
 * 模式消解内核与 Apple Terminal over SSH 探测件回归锁（屏幕模型 B6 + B10——tui-screen
 * 设计稿 §2.2「模式消解」行 / §7.4 消解律与运行时降级追注；对偶 codex `transcript_mode.rs:13-19`、
 * `terminal_probe/terminal_identity_tests.rs`）。
 *
 * 表驱动覆盖优先级全链：CLI `--no-alt-screen` > env `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT`
 * > settings `fullscreenTranscript` > 缺省 `inline`；终端限制闸（win32 期 3 前恒 inline、
 * Apple Terminal over SSH 降级）优先于一切配置偏好且仅压回 owned 偏好时记降级原因；
 * 无效 env 值不消费、落到下一级（点名 warn 归宿主装配位——内核只给判定与原值分类）。
 * B10 探测面：触发门（SSH ∧ 无复用器）、成对判别（用例表照搬 codex）、应答剔除与回放、
 * 两段截止探针（快 250ms / 慢 1000ms）、窗内字节回放适配器。
 */
import { describe, expect, it } from 'vitest';
import type { TerminalIO } from '../../engine/index.js';
import {
  APPLE_TERMINAL_PROBE_FAST_TIMEOUT_MS,
  APPLE_TERMINAL_PROBE_SLOW_TIMEOUT_MS,
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  TERMINAL_IDENTITY_QUERY,
  TRANSCRIPT_MODE_ENV,
  TRANSCRIPT_MODE_SETTING_KEY,
  classifyTranscriptModeEnv,
  isAppleTerminalDeviceAttributes,
  probeAppleTerminalOverSsh,
  resolveTranscriptMode,
  resolveTranscriptModeDetail,
  shouldProbeAppleTerminalOverSsh,
  stripDeviceAttributeReplies,
  withReplayedInput,
} from './transcript-mode.js';

const ENV = 'BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT';

describe('resolveTranscriptMode 消解优先级表（CLI > env > settings > 缺省 inline）', () => {
  it.each([
    // [用例名, 输入, 期望]
    ['全缺席 = 缺省 inline', {}, 'inline'],
    ['settings true → owned', { settings: { fullscreenTranscript: true } }, 'owned'],
    ['settings false → inline', { settings: { fullscreenTranscript: false } }, 'inline'],
    [
      'settings 非 boolean（形校验：非 boolean 忽略点名）→ 缺省 inline',
      { settings: { fullscreenTranscript: 'yes' as unknown } },
      'inline',
    ],
    ['env 1 胜 settings false', { env: { [ENV]: '1' }, settings: { fullscreenTranscript: false } }, 'owned'],
    ['env 0 胜 settings true', { env: { [ENV]: '0' }, settings: { fullscreenTranscript: true } }, 'inline'],
    [
      'env 无效值不消费 → 落 settings true',
      { env: { [ENV]: 'true' }, settings: { fullscreenTranscript: true } },
      'owned',
    ],
    ['env 无效值不消费 → 落 settings 缺席 → inline', { env: { [ENV]: 'yes' } }, 'inline'],
    ['env 空串视同未设 → 落 settings true', { env: { [ENV]: '' }, settings: { fullscreenTranscript: true } }, 'owned'],
    [
      'CLI --no-alt-screen 强制 inline（胜 env 1 与 settings true）',
      { cli: { noAltScreen: true }, env: { [ENV]: '1' }, settings: { fullscreenTranscript: true } },
      'inline',
    ],
    ['CLI 旗缺席不干预（env 1 照常生效）', { cli: { noAltScreen: false }, env: { [ENV]: '1' } }, 'owned'],
    [
      '终端限制闸 win32 恒 inline（胜 env 1 / settings true）',
      { platform: 'win32', env: { [ENV]: '1' }, settings: { fullscreenTranscript: true } },
      'inline',
    ],
    ['终端限制闸 win32 胜 CLI（CLI 本就 inline，结果同）', { platform: 'win32', cli: { noAltScreen: true } }, 'inline'],
    [
      '非 win32 平台不触闸（darwin + settings true → owned）',
      { platform: 'darwin', settings: { fullscreenTranscript: true } },
      'owned',
    ],
    ['linux + env 1 → owned', { platform: 'linux', env: { [ENV]: '1' } }, 'owned'],
  ] as const)('%s', (_name, input, expected) => {
    expect(resolveTranscriptMode(input)).toBe(expected);
  });

  it('env 缺省读 process.env 的注入面：env 入参缺席 = 不读任何环境（纯函数零隐式读）', () => {
    // 内核不默认读 process.env——env 面必须显式传入（宿主装配位注入 options.env ?? process.env）
    const saved = process.env[ENV];
    process.env[ENV] = '1';
    try {
      expect(resolveTranscriptMode({})).toBe('inline'); // 不隐式读 process.env
      expect(resolveTranscriptMode({ env: process.env })).toBe('owned'); // 显式传入即消费
    } finally {
      if (saved === undefined) delete process.env[ENV];
      else process.env[ENV] = saved;
    }
  });

  it('常量单源：env 键名与 settings 键名按 07 篇 L194 R02 口径（沿 berry 惯例）', () => {
    expect(TRANSCRIPT_MODE_ENV).toBe('BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT');
    expect(TRANSCRIPT_MODE_SETTING_KEY).toBe('fullscreenTranscript');
  });
});

describe('classifyTranscriptModeEnv（env 原值三分类——无效值点名 warn 的判定位，B10 接线消费）', () => {
  it.each([
    ['1', 'owned'],
    ['0', 'inline'],
    [undefined, 'unset'],
    ['', 'unset'],
    ['true', 'invalid'],
    ['2', 'invalid'],
    [' 1', 'invalid'],
  ] as const)('env 值 %j → %s', (raw, expected) => {
    expect(classifyTranscriptModeEnv(raw)).toBe(expected);
  });
});

describe('resolveTranscriptModeDetail（B10：终端限制降级原因单源判）', () => {
  it('Apple Terminal over SSH 在配置偏好为 owned 时压回 inline 并记 apple-terminal-over-ssh', () => {
    expect(
      resolveTranscriptModeDetail({
        settings: { fullscreenTranscript: true },
        platform: 'darwin',
        appleTerminalOverSsh: true,
      }),
    ).toEqual({ mode: 'inline', degradedReason: 'apple-terminal-over-ssh' });
    expect(
      resolveTranscriptModeDetail({
        env: { [ENV]: '1' },
        platform: 'linux',
        appleTerminalOverSsh: true,
      }),
    ).toEqual({ mode: 'inline', degradedReason: 'apple-terminal-over-ssh' });
  });

  it('已主动选 inline（默认或 CLI --no-alt-screen）时，即便终端受限也不标降级原因', () => {
    expect(
      resolveTranscriptModeDetail({
        platform: 'darwin',
        appleTerminalOverSsh: true,
      }),
    ).toEqual({ mode: 'inline' });
    expect(
      resolveTranscriptModeDetail({
        cli: { noAltScreen: true },
        env: { [ENV]: '1' },
        settings: { fullscreenTranscript: true },
        platform: 'darwin',
        appleTerminalOverSsh: true,
      }),
    ).toEqual({ mode: 'inline' });
    expect(
      resolveTranscriptModeDetail({
        cli: { noAltScreen: true },
        settings: { fullscreenTranscript: true },
        platform: 'win32',
      }),
    ).toEqual({ mode: 'inline' });
  });

  it('win32 压回配置偏好 owned 时标 win32 降级原因', () => {
    expect(
      resolveTranscriptModeDetail({
        settings: { fullscreenTranscript: true },
        platform: 'win32',
      }),
    ).toEqual({ mode: 'inline', degradedReason: 'win32' });
  });

  it('降级告知文案非空且不依赖 TERM_PROGRAM', () => {
    expect(APPLE_TERMINAL_SSH_DEGRADE_NOTICE).toContain('Apple Terminal');
    expect(APPLE_TERMINAL_SSH_DEGRADE_NOTICE).toContain('SSH');
  });
});

describe('shouldProbeAppleTerminalOverSsh（B10：SSH + 无复用器环境门，不看 TERM_PROGRAM）', () => {
  it.each([
    ['本地无 SSH → 不探', { TERM_PROGRAM: 'Apple_Terminal' }, false],
    ['空 SSH_TTY → 不探', { SSH_TTY: '   ' }, false],
    ['SSH_TTY 非空且无复用器 → 探', { SSH_TTY: '/dev/pts/0' }, true],
    ['SSH_CONNECTION 非空且无复用器 → 探', { SSH_CONNECTION: '1.2.3.4 55555 5.6.7.8 22' }, true],
    ['SSH + TMUX → 不探', { SSH_TTY: '/dev/pts/0', TMUX: '/tmp/tmux-501/default,123,0' }, false],
    ['SSH + TMUX_PANE → 不探', { SSH_TTY: '/dev/pts/0', TMUX_PANE: '%0' }, false],
    ['SSH + STY (screen) → 不探', { SSH_TTY: '/dev/pts/0', STY: '1234.pts-0.host' }, false],
    [
      'SSH + STY 空串（在场即算——与 R105 detectHyperlinkCarrier 同判）→ 不探',
      { SSH_TTY: '/dev/pts/0', STY: '' },
      false,
    ],
    [
      'SSH + TERM=dumb（不应答设备属性，探了只白等——与 R105 同判）→ 不探',
      { SSH_TTY: '/dev/pts/0', TERM: 'dumb' },
      false,
    ],
    ['SSH + ZELLIJ → 不探', { SSH_TTY: '/dev/pts/0', ZELLIJ: '0' }, false],
    ['SSH + ZELLIJ_SESSION_NAME → 不探', { SSH_TTY: '/dev/pts/0', ZELLIJ_SESSION_NAME: 'work' }, false],
    ['SSH + ZELLIJ_VERSION → 不探', { SSH_TTY: '/dev/pts/0', ZELLIJ_VERSION: '0.40.0' }, false],
    ['SSH + TERM=screen-256color → 不探', { SSH_TTY: '/dev/pts/0', TERM: 'screen-256color' }, false],
    ['SSH + TERM=tmux-256color → 不探', { SSH_TTY: '/dev/pts/0', TERM: 'tmux-256color' }, false],
    ['SSH + TERM=xterm-256color → 探', { SSH_TTY: '/dev/pts/0', TERM: 'xterm-256color' }, true],
  ] as const)('%s', (_label, env, expected) => {
    expect(shouldProbeAppleTerminalOverSsh(env)).toBe(expected);
  });
});

describe('isAppleTerminalDeviceAttributes（B10：DA1+DA2 成对判别与粘贴防伪——用例表照搬 codex terminal_identity_tests.rs）', () => {
  it.each([
    // [DA1 载荷, DA2 载荷, 期望]——codex distinguishes_the_native_terminal_replies
    ['1;2', '1;95;0', true],
    ['62;22;52', '1;10;0', false],
    ['64;1;2;4;6;17;18;21;22;52', '64;2500;0', false],
    ['62;52;', '1;4000;46', false],
    ['65;4;6;18;22', '1;277;0', false],
    ['6', '0;2600;1', false],
    ['1;2', '0;95;0', false],
    ['6', '1;95;0', false],
    ['1;2', '1;95;00', false],
    ['1;2', '1;95;1', false],
  ] as const)('DA1=%j DA2=%j → %s（两种到达顺序同判）', (primary, secondary, expected) => {
    const da1 = `\x1b[?${primary}c`;
    const da2 = `\x1b[>${secondary}c`;
    expect(isAppleTerminalDeviceAttributes(`${da1}${da2}`)).toBe(expected);
    expect(isAppleTerminalDeviceAttributes(`${da2}${da1}`)).toBe(expected);
  });

  it('无关 CSI 回传不把其后键入的字符当成设备属性起点（codex unrelated_csi_replies_cannot_consume_typed_text）', () => {
    for (const reply of ['\x1b[?7u', '\x1b[>4;2m']) {
      const input = `${reply}c\x1b[>1;95;0c`;
      expect(isAppleTerminalDeviceAttributes(input)).toBeNull();
      expect(isAppleTerminalDeviceAttributes(`${input}\x1b[?1;2c`)).toBe(true);
    }
  });

  it('前缀逐字节截断恒为未知；粘贴内签名全跳过，粘贴结束后的真回传照常识别（codex identity_waits_for_complete_replies）', () => {
    const signature = '\x1b[?1;2c\x1b[>1;95;0c';
    for (let end = 0; end < signature.length; end++) {
      expect(isAppleTerminalDeviceAttributes(signature.slice(0, end))).toBeNull();
    }
    let input = 'typed\x1b[200~';
    input += signature;
    expect(isAppleTerminalDeviceAttributes(input)).toBeNull();
    input += '\x1b[201~more typed';
    expect(isAppleTerminalDeviceAttributes(input)).toBeNull();
    input += signature;
    expect(isAppleTerminalDeviceAttributes(input)).toBe(true);
  });

  it('夹杂其它终端控制回传仍精确抽取；超长载荷（> 64 字符）忽略', () => {
    expect(isAppleTerminalDeviceAttributes('abc\x1b[?1007;1$y\x1b[?1;2c\x1b[?25h\x1b[>1;95;0c')).toBe(true);
    const tooLong = `\x1b[?${'1;'.repeat(40)}c\x1b[>1;95;0c`;
    expect(isAppleTerminalDeviceAttributes(tooLong)).toBeNull();
    // 超长段不算应答，但不妨碍其后的真应答被识别
    expect(isAppleTerminalDeviceAttributes(`${tooLong}${signatureApple()}`)).toBe(true);
  });
});

/** Apple Terminal 签名速记 */
function signatureApple(): string {
  return '\x1b[?1;2c\x1b[>1;95;0c';
}

describe('stripDeviceAttributeReplies（B10：只剔本探针应答、其余字节原序保留）', () => {
  it('剔除 DA1 / DA2 完整形应答，保留其前后的按键与粘贴', () => {
    expect(stripDeviceAttributeReplies('')).toBe('');
    expect(stripDeviceAttributeReplies(signatureApple())).toBe('');
    expect(stripDeviceAttributeReplies(`hel${signatureApple()}lo`)).toBe('hello');
    // 应答与按键同段到达：应答终结字节之后的按键保留
    expect(stripDeviceAttributeReplies('\x1b[?1;2cx\x1b[>1;95;0cy')).toBe('xy');
    // 他源回传与残缺应答原样保留
    expect(stripDeviceAttributeReplies('\x1b[?1007;1$y\x1b[?1;2')).toBe('\x1b[?1007;1$y\x1b[?1;2');
    // bracketed paste 内的应答形文本不剔
    expect(stripDeviceAttributeReplies(`\x1b[200~${signatureApple()}\x1b[201~`)).toBe(
      `\x1b[200~${signatureApple()}\x1b[201~`,
    );
    expect(stripDeviceAttributeReplies(`\x1b[200~\x1b[?62;22c\x1b[201~${signatureApple()}`)).toBe(
      '\x1b[200~\x1b[?62;22c\x1b[201~',
    );
  });
});

describe('probeAppleTerminalOverSsh（B10：TTY 短探针——两段截止与窗内字节回放）', () => {
  interface StubIo {
    readonly io: TerminalIO;
    readonly writes: string[];
    readonly rawHistory: boolean[];
    readonly listeners: Set<(data: string) => void>;
    emit(chunk: string): void;
  }
  function makeStubIo(initialRaw = false, throwOnWrite = false): StubIo {
    let raw = initialRaw;
    const rawHistory: boolean[] = [];
    const writes: string[] = [];
    const listeners = new Set<(data: string) => void>();
    const io: TerminalIO = {
      write(data: string) {
        if (throwOnWrite) throw new Error('EIO');
        writes.push(data);
      },
      size: () => ({ columns: 80, rows: 24 }),
      setRawMode(enable: boolean) {
        raw = enable;
        rawHistory.push(enable);
      },
      isRaw: () => raw,
      pause() {},
      resume() {},
      onInput(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onResize: () => () => {},
    };
    const emit = (chunk: string): void => {
      for (const l of [...listeners]) l(chunk);
    };
    return { io, writes, rawHistory, listeners, emit };
  }

  it('发 DA1+DA2 探针串；拆片收到 Apple Terminal 回传即刻判真并复原 raw 态与撤监听', async () => {
    const stub = makeStubIo(false);
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 200, slowTimeoutMs: 400 });
    expect(stub.writes).toEqual(['\x1b[c\x1b[>c']);
    expect(stub.rawHistory).toEqual([true]); // 探针窗内保持 raw（防 cooked 态回显应答）
    expect(stub.listeners.size).toBe(1);
    stub.emit('\x1b[?1;2');
    stub.emit('c\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
  });

  it('收到他牌终端的成对应答即刻判否并保持先验 raw=true；窗内键入字节原序回放', async () => {
    const stub = makeStubIo(true);
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 200, slowTimeoutMs: 400 });
    stub.emit('h\x1b[?62;22ci\x1b[>0;276;0c');
    expect(await pending).toEqual({ appleTerminal: false, replay: 'hi' });
    expect(stub.rawHistory).toEqual([true, true]);
    expect(stub.listeners.size).toBe(0);
  });

  it('成对结算：非 Apple 的 DA1 单独到场不提前判否（raw 与监听保持）——DA2 分次到达后即刻判否', async () => {
    const stub = makeStubIo(false);
    const started = Date.now();
    let settled = false;
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 500, slowTimeoutMs: 900 });
    void pending.then(() => {
      settled = true;
    });
    stub.emit('\x1b[?62;22c'); // DA1 单独到场（非 Apple 签名）
    await new Promise((resolve) => setTimeout(resolve, 40));
    // 提前判否会把仍在其后的 DA2 应答留在 raw 复原之后（内核 ECHOCTL 回显上屏）——故不收口
    expect(settled).toBe(false);
    expect(stub.rawHistory).toEqual([true]);
    expect(stub.listeners.size).toBe(1);
    stub.emit('\x1b[>1;10;0c'); // DA2 随后分次到达
    expect(await pending).toEqual({ appleTerminal: false, replay: '' });
    expect(Date.now() - started).toBeLessThan(350); // 成对即结算——未拖到快截止（500ms）
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
  });

  it('成对结算（判真侧）：Apple 签名分次到达——DA1 单独到场时同样不收口，DA2 到达即判真', async () => {
    const stub = makeStubIo(false);
    let settled = false;
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 500, slowTimeoutMs: 900 });
    void pending.then(() => {
      settled = true;
    });
    stub.emit('\x1b[?1;2c');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(settled).toBe(false);
    expect(stub.rawHistory).toEqual([true]);
    stub.emit('\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
  });

  it('快截止：窗内只见 DA1（终端不应答 DA2）——在快截止判否，不拖到慢截止', async () => {
    const stub = makeStubIo(false);
    const started = Date.now();
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 40, slowTimeoutMs: 400 });
    stub.emit('\x1b[?1;2c');
    expect(await pending).toEqual({ appleTerminal: false, replay: '' });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(30);
    expect(elapsed).toBeLessThan(300);
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
  });

  it('慢链路：快截止内零应答 → 延到慢截止；迟到的成对应答照常判真', async () => {
    const stub = makeStubIo(false);
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 30, slowTimeoutMs: 400 });
    await new Promise((resolve) => setTimeout(resolve, 60)); // 越过快截止仍无应答
    expect(stub.listeners.size).toBe(1); // 仍在等
    stub.emit('\x1b[?1;2c\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
  });

  it('慢链路 + 拆片迟到应答：慢窗内残缺不成对不提前判否，补齐后判真', async () => {
    const stub = makeStubIo(false);
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 20, slowTimeoutMs: 400 });
    await new Promise((resolve) => setTimeout(resolve, 45));
    stub.emit('\x1b[?1;2c\x1b[>1;95;'); // DA2 残缺
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(stub.listeners.size).toBe(1); // 未提前判否
    stub.emit('0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
  });

  it('慢截止无任何应答保守判否并清理监听与复原 raw；窗内键入随回执带回', async () => {
    const stub = makeStubIo(false);
    const started = Date.now();
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 15, slowTimeoutMs: 60 });
    stub.emit('ty'); // 窗内键入
    expect(await pending).toEqual({ appleTerminal: false, replay: 'ty' });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(50);
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
  });

  it('写出抛错保守判否且不遗留监听、复原 raw；缓冲超限（64 KiB）即刻判否', async () => {
    const broken = makeStubIo(false, true);
    expect(await probeAppleTerminalOverSsh(broken.io, { fastTimeoutMs: 100, slowTimeoutMs: 200 })).toEqual({
      appleTerminal: false,
      replay: '',
    });
    expect(broken.rawHistory).toEqual([true, false]);
    expect(broken.listeners.size).toBe(0);

    const flooded = makeStubIo(false);
    const pending = probeAppleTerminalOverSsh(flooded.io, { fastTimeoutMs: 500, slowTimeoutMs: 900 });
    flooded.emit('x'.repeat(64 * 1024));
    expect((await pending).appleTerminal).toBe(false);
    expect(flooded.listeners.size).toBe(0);
  });

  it('缺省时长常量与 codex 对齐（快 250ms / 慢 1000ms）', () => {
    expect(APPLE_TERMINAL_PROBE_FAST_TIMEOUT_MS).toBe(250);
    expect(APPLE_TERMINAL_PROBE_SLOW_TIMEOUT_MS).toBe(1000);
    expect(TERMINAL_IDENTITY_QUERY).toBe('\x1b[c\x1b[>c');
  });
});

describe('withReplayedInput（B10：窗内字节回放给首个输入订阅者）', () => {
  /** 让出一个微任务节拍（排在已排程的回放微任务之后） */
  const microtaskTurn = (): Promise<void> => new Promise<void>((resolve) => queueMicrotask(() => resolve()));

  /** 内层 io 桩：多监听位（与 process.stdin 事件面同形——持有监听与后端订阅可同挂）+ 主动投递（`deliver`） */
  function makeInner(): { io: TerminalIO; deliver(chunk: string): void; listenerCount(): number } {
    const listeners = new Set<(data: string) => void>();
    const io: TerminalIO = {
      write: () => {},
      size: () => ({ columns: 100, rows: 30 }),
      setRawMode: () => {},
      isRaw: () => true,
      pause: () => {},
      resume: () => {},
      onInput(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      onResize: () => () => {},
    };
    return {
      io,
      deliver: (chunk) => void [...listeners].forEach((l) => l(chunk)),
      listenerCount: () => listeners.size,
    };
  }

  it('首个订阅者在微任务里先收窗内字节再收实时字节；窗内无键入（replay 为空串）时同样包持有监听', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'typed');
    expect(inner.listenerCount()).toBe(1); // 构造即挂持有监听
    const got: string[] = [];
    wrapped.onInput((data) => got.push(data));
    expect(inner.listenerCount()).toBe(1); // 首订阅撤持有监听、直连后端——恒一个监听
    expect(got).toEqual([]); // 同步段内尚未投递
    await microtaskTurn(); // 排在回放微任务之后
    expect(got).toEqual(['typed']);
    inner.deliver('live');
    expect(got).toEqual(['typed', 'live']);

    // replay 为空串亦恒包——持有监听本身就是防丢失窗，不以「窗内是否有键入」为条件
    expect(withReplayedInput(inner.io, '')).not.toBe(inner.io);
  });

  it('持有期字节不丢：构造到首订阅之间到达的字节并入待回放，先于实时字节到账且零重复', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'win');
    // 尚无订阅者——持有监听收账（探针撤监听后 stdin 仍在 flowing 态，无监听则字节被直接丢弃）
    inner.deliver('gap1');
    inner.deliver('gap2');
    const got: string[] = [];
    wrapped.onInput((d) => got.push(d));
    await microtaskTurn();
    expect(got).toEqual(['wingap1gap2']);
    // 首订阅后持有监听已撤：其后字节直连后端订阅者，不经持有位（不留陈账——后订阅者零重影）
    inner.deliver('live');
    expect(got).toEqual(['wingap1gap2', 'live']);
    const gotLater: string[] = [];
    wrapped.onInput((d) => gotLater.push(d));
    await microtaskTurn();
    expect(gotLater).toEqual([]);
  });

  it('replay 为空串且持有期零字节：首订阅不产生空投递', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, '');
    const got: string[] = [];
    wrapped.onInput((d) => got.push(d));
    await microtaskTurn();
    expect(got).toEqual([]);
    inner.deliver('live');
    expect(got).toEqual(['live']);
  });

  it('回放只给一次：第二个订阅者不再收到窗内字节', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'once');
    const gotA: string[] = [];
    const gotB: string[] = [];
    wrapped.onInput((d) => gotA.push(d));
    await microtaskTurn();
    wrapped.onInput((d) => gotB.push(d));
    await microtaskTurn();
    expect(gotA).toEqual(['once']);
    expect(gotB).toEqual([]);
  });

  it('首个订阅者在投递前已撤——窗内字节留待下一个订阅者', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'held');
    const gotA: string[] = [];
    const gotB: string[] = [];
    const unsubscribeA = wrapped.onInput((d) => gotA.push(d));
    unsubscribeA(); // 同步段内即撤
    wrapped.onInput((d) => gotB.push(d));
    await microtaskTurn();
    expect(gotA).toEqual([]);
    expect(gotB).toEqual(['held']);
  });

  it('其余六动词原样委托内层 io', () => {
    const inner = makeInner();
    const writes: string[] = [];
    let raw = false;
    let paused = false;
    let resized = 0;
    const io: TerminalIO = {
      ...inner.io,
      write: (d) => writes.push(d),
      setRawMode: (on) => {
        raw = on;
      },
      isRaw: () => raw,
      pause: () => {
        paused = true;
      },
      resume: () => {
        paused = false;
      },
      onResize: () => {
        resized += 1;
        return () => {};
      },
    };
    const wrapped = withReplayedInput(io, 'r');
    wrapped.write('x');
    wrapped.setRawMode(true);
    wrapped.pause();
    wrapped.resume();
    wrapped.onResize(() => {});
    expect(writes).toEqual(['x']);
    expect(wrapped.isRaw()).toBe(true);
    expect(paused).toBe(false);
    expect(wrapped.size()).toEqual({ columns: 100, rows: 30 });
    expect(resized).toBe(1);
  });
});
