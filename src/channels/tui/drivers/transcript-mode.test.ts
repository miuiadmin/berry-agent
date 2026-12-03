/**
 * 模式消解内核回归锁（屏幕模型 B6——tui-screen 设计稿 §2.2「模式消解」行 / §7.4
 * 消解律；对偶 codex `transcript_mode.rs:13-19`）。
 *
 * 表驱动覆盖优先级全链：CLI `--no-alt-screen` > env `BERRY_AGENT_TUI_FULLSCREEN_TRANSCRIPT`
 * > settings `fullscreenTranscript` > 缺省 `inline`；终端限制闸（win32 期 3 前
 * 恒 inline）优先于一切配置偏好；无效 env 值不消费、落到下一级（点名 warn 归
 * B10 接线——内核只给判定与原值分类）。
 */
import { describe, expect, it } from 'vitest';
import {
  TRANSCRIPT_MODE_ENV,
  TRANSCRIPT_MODE_SETTING_KEY,
  classifyTranscriptModeEnv,
  resolveTranscriptMode,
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
