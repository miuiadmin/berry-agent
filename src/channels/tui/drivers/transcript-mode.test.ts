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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine, ProcessTerminalIO } from '../../engine/index.js';
import type { TerminalIO } from '../../engine/index.js';
import {
  APPLE_TERMINAL_PROBE_FAST_TIMEOUT_MS,
  APPLE_TERMINAL_PROBE_SLOW_TIMEOUT_MS,
  APPLE_TERMINAL_SSH_DEGRADE_NOTICE,
  TERMINAL_IDENTITY_QUERY,
  TRANSCRIPT_MODE_ENV,
  TRANSCRIPT_MODE_SETTING_KEY,
  classifyTranscriptModeEnv,
  type AppleTerminalProbeOutcome,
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

  it('win32 压回配置偏好 owned 时标 win32 降级原因；win32 与 Apple Terminal 两闸同真时 win32 先判（产线不可达——纯函数层判序锁）', () => {
    expect(
      resolveTranscriptModeDetail({
        settings: { fullscreenTranscript: true },
        platform: 'win32',
      }),
    ).toEqual({ mode: 'inline', degradedReason: 'win32' });
    expect(
      resolveTranscriptModeDetail({
        settings: { fullscreenTranscript: true },
        platform: 'win32',
        appleTerminalOverSsh: true,
      }),
    ).toEqual({ mode: 'inline', degradedReason: 'win32' });
  });

  it('降级告知文案逐字钉（设计稿 §7.4 运行时降级行追注——事实 + 原因 + 结果）', () => {
    expect(APPLE_TERMINAL_SSH_DEGRADE_NOTICE).toBe(
      '检测到经 SSH 连接的 Apple Terminal——该环境下全屏视图不可靠，本次已改用终端原生滚动',
    );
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
    [
      'SSH + TERM=SCREEN-256color（大小写敏感——与 R105 detectHyperlinkCarrier 同判）→ 探',
      { SSH_TTY: '/dev/pts/0', TERM: 'SCREEN-256color' },
      true,
    ],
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
    // 载荷扫描上限 64 的含不含：终结字节落在下标 63（载荷 63 字符）仍在限内——成对；落在下标 64 即出限
    const atLimit = `\x1b[>${'1;'.repeat(31)}1c`; // 载荷 63 字符 + c
    expect(isAppleTerminalDeviceAttributes(`\x1b[?1;2c${atLimit}`)).toBe(false); // 成对（非 Apple 签名）
    const pastLimit = `\x1b[>${'1;'.repeat(32)}c`; // 载荷 64 字符 + c
    expect(isAppleTerminalDeviceAttributes(`\x1b[?1;2c${pastLimit}`)).toBeNull(); // 出限不算应答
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

describe('probeAppleTerminalOverSsh（B10：TTY 短探针——成对结算、两段截止与窗内字节回放；假时钟）', () => {
  interface StubIo {
    readonly io: TerminalIO;
    readonly writes: string[];
    readonly rawHistory: boolean[];
    readonly listeners: Set<(data: string) => void>;
    /** 当前 raw 真值 */
    raw(): boolean;
    emit(chunk: string): void;
  }
  interface StubOptions {
    /** 初始 raw 态（探针须复原到此态） */
    readonly initialRaw?: boolean;
    readonly throwOnWrite?: boolean;
    readonly throwOnIsRaw?: boolean;
    readonly throwOnSetRawMode?: boolean;
    readonly throwOnSubscribe?: boolean;
    readonly throwOnUnsubscribe?: boolean;
  }
  function makeStubIo(options: StubOptions = {}): StubIo {
    let raw = options.initialRaw === true;
    const rawHistory: boolean[] = [];
    const writes: string[] = [];
    const listeners = new Set<(data: string) => void>();
    const io: TerminalIO = {
      write(data: string) {
        if (options.throwOnWrite) throw new Error('EIO');
        writes.push(data);
      },
      size: () => ({ columns: 80, rows: 24 }),
      setRawMode(enable: boolean) {
        if (options.throwOnSetRawMode) throw new Error('ENOTTY');
        raw = enable;
        rawHistory.push(enable);
      },
      isRaw() {
        if (options.throwOnIsRaw) throw new Error('ENOTTY');
        return raw;
      },
      pause() {},
      resume() {},
      onInput(listener) {
        if (options.throwOnSubscribe) throw new Error('EMFILE');
        listeners.add(listener);
        return () => {
          if (options.throwOnUnsubscribe) throw new Error('EBADF');
          listeners.delete(listener);
        };
      },
      onResize: () => () => {},
    };
    const emit = (chunk: string): void => {
      for (const l of [...listeners]) l(chunk);
    };
    return { io, writes, rawHistory, listeners, emit, raw: () => raw };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 探针结算标志（`.then` 回调置位——advance 排空微任务后可读） */
  function track(pending: Promise<AppleTerminalProbeOutcome>): { settled(): boolean } {
    const state = { done: false };
    void pending.then(() => {
      state.done = true;
    });
    return { settled: () => state.done };
  }
  /** 推进假时钟（排空其间微任务） */
  const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };

  it('发 DA1+DA2 探针串；拆片收到 Apple Terminal 回传即刻判真并复原 raw 态、撤监听、清定时器', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    expect(stub.writes).toEqual(['\x1b[c\x1b[>c']);
    expect(stub.rawHistory).toEqual([true]); // 探针窗内保持 raw（防 cooked 态回显应答）
    expect(stub.listeners.size).toBe(1);
    stub.emit('\x1b[?1;2');
    stub.emit('c\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0); // 结算后定时器必然清理
  });

  it('收到他牌终端的成对应答即刻判否并保持先验 raw=true；窗内键入字节原序回放', async () => {
    const stub = makeStubIo({ initialRaw: true });
    const pending = probeAppleTerminalOverSsh(stub.io);
    stub.emit('h\x1b[?62;22ci\x1b[>0;276;0c');
    expect(await pending).toEqual({ appleTerminal: false, replay: 'hi' });
    expect(stub.rawHistory).toEqual([true, true]);
    expect(stub.listeners.size).toBe(0);
  });

  it('成对结算：非 Apple 的 DA1 单独到场不提前判否（推进 200ms raw 与监听保持）——DA2 分次到达后即刻判否', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    stub.emit('\x1b[?62;22c'); // DA1 单独到场（非 Apple 签名）
    await advance(200);
    // 提前判否会把仍在其后的 DA2 应答留在 raw 复原之后（内核 ECHOCTL 回显上屏）——故不收口
    expect(state.settled()).toBe(false);
    expect(stub.rawHistory).toEqual([true]);
    expect(stub.listeners.size).toBe(1);
    stub.emit('\x1b[>1;10;0c'); // DA2 随后分次到达
    expect(await pending).toEqual({ appleTerminal: false, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
  });

  it('成对结算（判真侧）：Apple 签名分次到达——DA1 单独到场时同样不收口，DA2 到达即判真', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    stub.emit('\x1b[?1;2c');
    await advance(200);
    expect(state.settled()).toBe(false);
    expect(stub.rawHistory).toEqual([true]);
    stub.emit('\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
  });

  it('快截止（缺省 250ms）：窗内只见 DA1（终端不应答 DA2）——249ms 仍挂起、恰在 250ms 判否，不拖到慢截止', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io); // 缺省时长——接线面同锁
    const state = track(pending);
    stub.emit('\x1b[?1;2c');
    await advance(249);
    expect(state.settled()).toBe(false);
    await advance(1);
    expect(state.settled()).toBe(true);
    expect(await pending).toEqual({ appleTerminal: false, replay: '' });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('单边应答不结算——DA2 侧同理：窗内只见 DA2 时 249ms 仍挂起、恰在快截止判否；DA2 先到而 DA1 随后到齐即判真', async () => {
    // 上例锁 DA1 单边；本例锁 DA2 单边——成对结算律两侧都不得单边触发
    const alone = makeStubIo();
    const pendingAlone = probeAppleTerminalOverSsh(alone.io);
    const stateAlone = track(pendingAlone);
    alone.emit('\x1b[>1;95;0c'); // 只有备设备属性
    await advance(249);
    expect(stateAlone.settled()).toBe(false);
    expect(alone.rawHistory).toEqual([true]); // 仍持 raw、监听仍在（不提前收口）
    expect(alone.listeners.size).toBe(1);
    await advance(1);
    expect(await pendingAlone).toEqual({ appleTerminal: false, replay: '' }); // 快截止判否

    const paired = makeStubIo();
    const pendingPaired = probeAppleTerminalOverSsh(paired.io);
    const statePaired = track(pendingPaired);
    paired.emit('\x1b[>1;95;0c'); // DA2 先到
    await advance(100);
    expect(statePaired.settled()).toBe(false);
    paired.emit('\x1b[?1;2c'); // DA1 后到——成对到齐即刻判真
    expect(await pendingPaired).toEqual({ appleTerminal: true, replay: '' });
  });

  it('截止注入值照过（非负即原样——不下修）：fastTimeoutMs 10 → 窗内只见 DA1 时 9ms 仍挂起、恰在 10ms 判否', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 10, slowTimeoutMs: 20 });
    const state = track(pending);
    stub.emit('\x1b[?1;2c');
    await advance(9);
    expect(state.settled()).toBe(false);
    await advance(1);
    expect(state.settled()).toBe(true);
    expect(await pending).toEqual({ appleTerminal: false, replay: '' });
  });

  it('快截止时残缺序列按零应答计：缓冲里只有未闭合的 `ESC[?1;2` → 250ms 不收口，延到慢截止', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    stub.emit('\x1b[?1;2'); // 无终点字节 c——不计「已见」
    await advance(250);
    expect(state.settled()).toBe(false); // 零应答路：延到慢截止
    await advance(750);
    expect(state.settled()).toBe(true);
    expect(await pending).toEqual({ appleTerminal: false, replay: '\x1b[?1;2' }); // 残缺序列非应答——原样回放
  });

  it('慢链路（缺省时长）：快截止内零应答 → 250ms 仍挂起；迟到成对应答在慢窗内到齐照常判真', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    await advance(300);
    expect(state.settled()).toBe(false);
    expect(stub.listeners.size).toBe(1); // 仍在等
    stub.emit('\x1b[?1;2c\x1b[>1;95;0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
  });

  it('慢链路 + 拆片迟到应答：慢窗内残缺不成对不提前判否，补齐后判真', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    await advance(400);
    stub.emit('\x1b[?1;2c\x1b[>1;95;'); // DA2 残缺
    await advance(100);
    expect(state.settled()).toBe(false); // 未提前判否
    stub.emit('0c');
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
  });

  it('慢截止（缺省 1000ms）自探针起算：零应答 999ms 仍挂起、恰在 1000ms 判否；监听撤净、raw 复原、定时器清零', async () => {
    const stub = makeStubIo();
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    stub.emit('ty'); // 窗内键入
    await advance(999);
    expect(state.settled()).toBe(false);
    await advance(1);
    expect(state.settled()).toBe(true);
    expect(await pending).toEqual({ appleTerminal: false, replay: 'ty' });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('缓冲上限（64 KiB）即刻判否：恰至上限即结算、不等任何截止；未至上限不触发', async () => {
    const cap = 64 * 1024;
    const atCap = makeStubIo();
    const pendingAtCap = probeAppleTerminalOverSsh(atCap.io, { fastTimeoutMs: 10_000, slowTimeoutMs: 20_000 });
    const stateAtCap = track(pendingAtCap);
    atCap.emit('x'.repeat(cap));
    await advance(0);
    expect(stateAtCap.settled()).toBe(true); // 即刻结算——定时器纹丝未动（不即刻结算的实现在此断言形下红，不必等超时）
    expect(await pendingAtCap).toEqual({ appleTerminal: false, replay: 'x'.repeat(cap) }); // 失败形全量回放
    expect(atCap.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);

    const belowCap = makeStubIo();
    const pendingBelow = probeAppleTerminalOverSsh(belowCap.io, { fastTimeoutMs: 10_000, slowTimeoutMs: 20_000 });
    const belowState = track(pendingBelow);
    belowCap.emit('x'.repeat(cap - 1));
    await advance(0);
    expect(belowState.settled()).toBe(false); // 差一字节不满——不触发上限路
    await advance(20_000);
    expect(belowState.settled()).toBe(true); // 慢截止到点结算——不结算的实现在此断言形下红（不必等悬死超时）
    expect((await pendingBelow).appleTerminal).toBe(false);
  });

  it('慢截止自探针起算——快定时器迟到不吃掉慢窗：快截止回调晚 600ms 才跑 → 仍恰在探针起算的 1000ms 结算', async () => {
    // 旧式「慢截止 − 快截止」把慢窗挂在快截止回调之后（849 + 750 = 1599ms 才结算）——满载机上启动白等
    const stub = makeStubIo();
    const fakeNow = Date.now.bind(Date); // 假时钟的 Date.now（接管前的真值读位）
    let lateBy = 0;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow() + lateBy);
    try {
      const pending = probeAppleTerminalOverSsh(stub.io);
      const state = track(pending);
      await advance(249); // 假时钟走到 249ms——快定时器未到点
      lateBy = 600; // 事件循环卡顿：快截止回调实际在 849ms 才跑
      await advance(1); // 回调此刻执行——按起算已过 849ms，余 151ms
      expect(state.settled()).toBe(false);
      await advance(149);
      expect(state.settled()).toBe(false); // 999ms——未提前
      await advance(1);
      expect(state.settled()).toBe(true); // 恰在 1000ms（849 + 151）
      expect(await pending).toEqual({ appleTerminal: false, replay: '' });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('写出抛错即刻保守判否且不遗留监听、复原 raw、清定时器', async () => {
    const stub = makeStubIo({ throwOnWrite: true });
    const pending = probeAppleTerminalOverSsh(stub.io, { fastTimeoutMs: 5000, slowTimeoutMs: 9000 });
    const state = track(pending);
    await advance(0);
    expect(state.settled()).toBe(true); // 写出抛错即刻结算（不等截止——不即刻结算的实现在此断言形下红）
    expect(await pending).toEqual({
      appleTerminal: false,
      replay: '',
    });
    expect(stub.rawHistory).toEqual([true, false]);
    expect(stub.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('同步位抛错走外层 catch——保守判否、不抛、不留 raw 与定时器（产线调用位无 try/catch）', async () => {
    // isRaw() 抛错：未动 raw——无复原写
    const isRawThrows = makeStubIo({ throwOnIsRaw: true });
    expect(await probeAppleTerminalOverSsh(isRawThrows.io)).toEqual({ appleTerminal: false, replay: '' });
    expect(isRawThrows.rawHistory).toEqual([]);
    // setRawMode(true) 抛错：raw 未切换成功——不尝试复原
    const setRawThrows = makeStubIo({ throwOnSetRawMode: true });
    expect(await probeAppleTerminalOverSsh(setRawThrows.io)).toEqual({ appleTerminal: false, replay: '' });
    expect(setRawThrows.rawHistory).toEqual([]);
    // onInput 订阅抛错：raw 已切——复原；定时器尚未建
    const subscribeThrows = makeStubIo({ throwOnSubscribe: true });
    expect(await probeAppleTerminalOverSsh(subscribeThrows.io)).toEqual({ appleTerminal: false, replay: '' });
    expect(subscribeThrows.rawHistory).toEqual([true, false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('退订柄抛错不令探针悬死（resolve 必达——产线退订不抛，防御位）', async () => {
    const stub = makeStubIo({ throwOnUnsubscribe: true });
    const pending = probeAppleTerminalOverSsh(stub.io);
    const state = track(pending);
    expect(() => stub.emit('\x1b[?1;2c\x1b[>1;95;0c')).toThrow('EBADF'); // 退订异常照常上抛给发射方
    await advance(0);
    expect(state.settled()).toBe(true); // 探针已结算（退订柄抛错不令 resolve 悬死——悬死形在此断言形下红）
    expect(await pending).toEqual({ appleTerminal: true, replay: '' });
  });

  it('缺省时长常量与 codex 对齐（快 250ms / 慢 1000ms）——行为接线由上两例「恰在 250ms / 1000ms 结算」锁', () => {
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

  it('唯一订阅者同步撤订且无后继：投递微任务空转不误投已撤订阅者，字节留待其后的订阅者', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'held');
    const gotA: string[] = [];
    const gotB: string[] = [];
    const unsubscribeA = wrapped.onInput((d) => gotA.push(d));
    unsubscribeA();
    expect(inner.listenerCount()).toBe(0); // 退订透传内层——不透传即每次 suspend / resume 叠一枚监听（按键重复）
    await microtaskTurn(); // 投递微任务已空转一轮
    expect(gotA).toEqual([]); // 已撤订阅者不得收到
    wrapped.onInput((d) => gotB.push(d)); // 其后才来的订阅者
    await microtaskTurn();
    expect(gotB).toEqual(['held']);
  });

  it('先订阅者后撤不清后继的投递资格：A 订阅 → B 接管 → A 撤订 → 窗内字节仍投给 B', async () => {
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'held');
    const gotA: string[] = [];
    const gotB: string[] = [];
    const unsubscribeA = wrapped.onInput((d) => gotA.push(d));
    wrapped.onInput((d) => gotB.push(d)); // B 接管（第二个订阅者——此后不再有回放资格轮到 A）
    unsubscribeA(); // 后继已在——A 撤订不得把投递目标清空
    await microtaskTurn();
    expect(gotA).toEqual([]);
    expect(gotB).toEqual(['held']);
  });

  it('投递资格按订阅令牌记、不按监听函数记：同一函数重复订阅两笔，先一笔撤订不清后一笔的投递资格（产线不可达——重订阅皆先撤旧再挂新）', async () => {
    // 内层监听位是 Set：同一函数只登记一次，先一笔的撤订即删内层登记——故只断言回放是否仍投（按监听函数
    // 记资格的实现会把后一笔的资格一并清掉、回放丢失）
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'held');
    const got: string[] = [];
    const listener = (d: string): void => {
      got.push(d);
    };
    const unsubscribeFirst = wrapped.onInput(listener);
    wrapped.onInput(listener); // 同函数第二笔——接管投递资格
    unsubscribeFirst();
    await microtaskTurn();
    expect(got).toEqual(['held']);
  });

  it('同同步段两订阅并存（产线不可达——单订阅者）：回放只投一次、投给当前订阅者（后订阅者接管），先订阅者不重复收', async () => {
    // 取舍写实：投递资格记在「当前订阅者」上而非「首个」字面——多订阅并存时回放归最后接管者；
    // 产线 onInput 订阅者唯一（引擎 + 终退排空吞处理器），两读法行为相同
    const inner = makeInner();
    const wrapped = withReplayedInput(inner.io, 'held');
    const gotA: string[] = [];
    const gotB: string[] = [];
    wrapped.onInput((d) => gotA.push(d));
    wrapped.onInput((d) => gotB.push(d));
    await microtaskTurn();
    expect(gotA).toEqual([]);
    expect(gotB).toEqual(['held']);
  });

  it('其余七动词原样委托内层 io（逐动词即时断言——挂起 / 外编期靠 pause 停输入、isRaw 是先验 raw 态依据）', () => {
    const inner = makeInner();
    const writes: string[] = [];
    let raw = false;
    let paused = false;
    let resumed = 0;
    const resizeListeners = new Set<() => void>();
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
        resumed += 1;
        paused = false;
      },
      onResize: (listener) => {
        resizeListeners.add(listener);
        return () => resizeListeners.delete(listener);
      },
    };
    const wrapped = withReplayedInput(io, 'r');
    expect(wrapped.isRaw()).toBe(false); // 先验态直读内层
    wrapped.write('x');
    expect(writes).toEqual(['x']);
    expect(wrapped.size()).toEqual({ columns: 100, rows: 30 });
    wrapped.setRawMode(true);
    expect(wrapped.isRaw()).toBe(true);
    wrapped.pause();
    expect(paused).toBe(true); // 委托即时生效
    expect(resumed).toBe(0);
    wrapped.resume();
    expect(paused).toBe(false);
    expect(resumed).toBe(1);
    let resized = 0;
    const offResize = wrapped.onResize(() => {
      resized += 1;
    });
    expect(resizeListeners.size).toBe(1); // 监听确实登记到内层
    offResize();
    expect(resizeListeners.size).toBe(0); // 退订柄须真退内层登记
    for (const listener of resizeListeners) listener();
    expect(resized).toBe(0);
  });

  /** 真终端适配器桩：继承 `ProcessTerminalIO` 身份，七动词全桩（零 process 触达） */
  class SpyProcessIO extends ProcessTerminalIO {
    readonly writes: string[] = [];
    readonly listeners = new Set<(data: string) => void>();
    readonly resizeListeners = new Set<() => void>();
    rawState = false;
    paused = false;
    resumed = 0;
    override write(data: string): void {
      this.writes.push(data);
    }
    override size(): { columns: number; rows: number } {
      return { columns: 90, rows: 30 };
    }
    override setRawMode(enable: boolean): void {
      this.rawState = enable;
    }
    override isRaw(): boolean {
      return this.rawState;
    }
    override pause(): void {
      this.paused = true;
    }
    override resume(): void {
      this.paused = false;
      this.resumed += 1;
    }
    override onInput(listener: (data: string) => void): () => void {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }
    override onResize(listener: () => void): () => void {
      this.resizeListeners.add(listener);
      return () => this.resizeListeners.delete(listener);
    }
  }

  it('真终端身份保持：内层是 ProcessTerminalIO 时适配器仍是其 instanceof（硬退复原钩的武装判据），七动词委托直通内层', async () => {
    const spy = new SpyProcessIO();
    const wrapped = withReplayedInput(spy, 'typed');
    expect(wrapped).toBeInstanceOf(ProcessTerminalIO);
    expect(wrapped).not.toBe(spy); // 确系适配器而非原样透传
    wrapped.write('x');
    expect(spy.writes).toEqual(['x']); // 委托直通内层实例
    expect(wrapped.size()).toEqual({ columns: 90, rows: 30 });
    expect(wrapped.isRaw()).toBe(false);
    wrapped.setRawMode(true);
    expect(spy.rawState).toBe(true);
    // 挂起 / 外编期靠 pause 停输入、resume 复起——必须落到真终端内层（壳吞掉即真终端输入路不停 / 不复起）
    wrapped.pause();
    expect(spy.paused).toBe(true);
    expect(spy.resumed).toBe(0);
    wrapped.resume();
    expect(spy.paused).toBe(false);
    expect(spy.resumed).toBe(1);
    let resized = 0;
    const offResize = wrapped.onResize(() => {
      resized += 1;
    });
    expect(spy.resizeListeners.size).toBe(1);
    offResize();
    expect(spy.resizeListeners.size).toBe(0); // 退订柄须真退内层登记
    for (const listener of spy.resizeListeners) listener();
    expect(resized).toBe(0);
    const got: string[] = [];
    const offInput = wrapped.onInput((d) => got.push(d));
    expect(spy.listeners.size).toBe(1); // 直连内层实例（持有监听已撤——不叠监听）
    await microtaskTurn();
    expect(got).toEqual(['typed']); // 回放状态机照常
    offInput();
    expect(spy.listeners.size).toBe(0); // 退订透传内层实例（真终端路上每次 suspend / resume 一轮订阅——不透传即监听叠加）
    // 注入 io（非真终端）包出来的适配器不得冒充真终端——注入 io 零污染
    expect(withReplayedInput(makeInner().io, '')).not.toBeInstanceOf(ProcessTerminalIO);
  });

  it('硬退复原钩武装判据：经适配器包裹的真终端 io 起引擎后 process exit 钩 +1；包裹的注入 io 仍零污染', () => {
    const spy = new SpyProcessIO();
    const realEngine = new Engine({ io: withReplayedInput(spy, '') });
    const before = process.listenerCount('exit');
    (realEngine as unknown as { armExitRestore(): void }).armExitRestore();
    expect(process.listenerCount('exit')).toBe(before + 1); // 通用包装器会令 instanceof 守卫早退——钩永不武装
    realEngine.dispose();
    expect(process.listenerCount('exit')).toBe(before); // 解除对称

    const injected = new Engine({ io: withReplayedInput(makeInner().io, '') });
    (injected as unknown as { armExitRestore(): void }).armExitRestore();
    expect(process.listenerCount('exit')).toBe(before); // 注入 io：守卫照常早退
    injected.dispose();
    expect(process.listenerCount('exit')).toBe(before);
  });
});
