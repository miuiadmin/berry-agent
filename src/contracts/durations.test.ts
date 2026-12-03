/**
 * durations 单源行为锁（2026-10-04 收尾行段拼装双站单源化批）：段串接/收尾
 * 行段集/整行构造三面——段形知识（三段序/重试无「次」字/双零缺席）自双站
 * 注释收进单源后的行为锁，翻档时此锁先红。
 *
 * 2026-12-02 TUI 对标 Codex 批 R29/spec-95 翻档（07 篇 L302 真源段 + L345）：
 * 成功形取 Codex 形——2 列缩进 dim 文本行 `用时 <时长> · <完成时刻> · 工具
 * N 次 · 重试 N`：段集增完成时刻段（位序第二）、时长取 Codex 形（秒不补零、
 * 亚秒 `<1s`）、文案标签门 >60s 两级制退役（已知时长恒显标签）、全宽 `──`
 * 补齐形退役（缩进与 dim 归 TUI 渲染位、webui 样式归 SPA——本件只出词面）。
 */
import { describe, expect, it } from 'vitest';
import {
  detectHourCycle,
  formatCompletedClock,
  formatElapsedRecap,
  joinSegments,
  runRecapLine,
  runRecapSegments,
} from './durations.js';

describe('joinSegments 用户面段串接', () => {
  it('各段以「 · 」串接（前后各一空格的全角间隔号）', () => {
    expect(joinSegments('用时 1m 02s', '工具 3 次')).toBe('用时 1m 02s · 工具 3 次');
  });

  it('空串段跳过（调用侧守卫省写）', () => {
    expect(joinSegments('a', '', 'b', '')).toBe('a · b');
  });

  it('全空段 → 空串（调用侧按需省行）', () => {
    expect(joinSegments('', '')).toBe('');
  });
});

describe('formatElapsedRecap 收尾行时长（R29/spec-95——Codex Worked for 形）', () => {
  it('四档梯：亚秒 <1s / 秒 Ns / 分 Nm Ns / 时 Nh Nm Ns——秒位不补零', () => {
    expect(formatElapsedRecap(0)).toBe('<1s');
    expect(formatElapsedRecap(999)).toBe('<1s');
    expect(formatElapsedRecap(1_000)).toBe('1s');
    expect(formatElapsedRecap(59_999)).toBe('59s');
    expect(formatElapsedRecap(62_000)).toBe('1m 2s'); // 修前红：紧凑形补零 1m 02s
    expect(formatElapsedRecap(60_000)).toBe('1m 0s'); // 整分秒位 0 仍在场（Codex `1m 0s`）
    expect(formatElapsedRecap(3_600_000)).toBe('1h 0m 0s');
    expect(formatElapsedRecap(3_723_000)).toBe('1h 2m 3s');
  });

  it('整秒档：毫秒余数向下取整（durationMs 整秒档——5_999 → 5s）', () => {
    expect(formatElapsedRecap(5_999)).toBe('5s');
  });
});

describe('formatCompletedClock 完成时刻段三档（当日只显时刻 / 非当日带月日 / 跨年带年）', () => {
  // 本地时区构造（Date 的本地 setter——期望随时区自洽）
  const today = new Date(2026, 11, 2, 9, 0, 0).getTime(); // 2026-12-02 09:00 本地
  const sameDay = new Date(2026, 11, 2, 14, 32).getTime();
  const sameYear = new Date(2026, 8, 6, 14, 32).getTime(); // 2026-09-06
  const otherYear = new Date(2025, 8, 6, 14, 32).getTime(); // 2025-09-06

  it('24 小时制：当日 HH:MM / 同年 MM-DD HH:MM / 跨年 YYYY-MM-DD HH:MM', () => {
    expect(formatCompletedClock(sameDay, today, 'h23')).toBe('14:32');
    expect(formatCompletedClock(sameYear, today, 'h23')).toBe('09-06 14:32');
    expect(formatCompletedClock(otherYear, today, 'h23')).toBe('2025-09-06 14:32');
  });

  it('12 小时制：h:MM AM/PM（时制随系统钟设置——Codex %-I:%M %p 同形）', () => {
    expect(formatCompletedClock(sameDay, today, 'h12')).toBe('2:32 PM'); // 14:32 → 下午
    expect(formatCompletedClock(new Date(2026, 11, 2, 0, 5).getTime(), today, 'h12')).toBe('12:05 AM'); // 午夜 12
    expect(formatCompletedClock(new Date(2026, 11, 2, 12, 0).getTime(), today, 'h12')).toBe('12:00 PM'); // 正午 12
    expect(formatCompletedClock(sameYear, today, 'h12')).toBe('09-06 2:32 PM');
    expect(formatCompletedClock(otherYear, today, 'h12')).toBe('2025-09-06 2:32 PM');
  });

  it('「当日」判读基准缺席（nowMs 省略）→ 以完成时刻自身为基准（恒当日形）', () => {
    expect(formatCompletedClock(sameYear, undefined, 'h23')).toBe('14:32');
  });

  it('时制缺席 → 24 小时制（berry 既有 formatClockHM 同形）', () => {
    expect(formatCompletedClock(sameDay, today)).toBe('14:32');
  });
});

describe('detectHourCycle 系统时制探测（Codex ClockFormat::system 同义）', () => {
  it('C / POSIX / C.UTF-8 族 → 24 小时制（Codex detect_time_locale 同判）', () => {
    expect(detectHourCycle({ LC_ALL: 'C' })).toBe('h23');
    expect(detectHourCycle({ LC_ALL: 'POSIX' })).toBe('h23');
    expect(detectHourCycle({ LC_TIME: 'C.UTF-8' })).toBe('h23');
    expect(detectHourCycle({ LANG: 'C.utf8' })).toBe('h23');
  });

  it('优先序 LC_ALL → LC_TIME → LANG（首个非空生效）', () => {
    expect(detectHourCycle({ LC_ALL: 'C', LC_TIME: 'en_US.UTF-8', LANG: 'en_US.UTF-8' })).toBe('h23');
    expect(detectHourCycle({ LC_ALL: '', LC_TIME: 'en_US.UTF-8', LANG: 'zh_CN.UTF-8' })).toBe('h12');
    expect(detectHourCycle({ LC_ALL: '', LC_TIME: '', LANG: 'zh_CN.UTF-8' })).toBe('h23');
  });

  it('env locale 形 xx_XX.encoding 归一 BCP 47（en_US.UTF-8 → en-US 12 小时 / en_GB 24 小时）', () => {
    expect(detectHourCycle({ LANG: 'en_US.UTF-8' })).toBe('h12');
    expect(detectHourCycle({ LANG: 'en_GB.UTF-8' })).toBe('h23');
    // 坏形 locale 串（Intl 拒收）→ 不抛、回退缺省 24 小时制
    expect(detectHourCycle({ LANG: 'zzzz_XX' })).toBe('h23');
    // 合法但未知 locale（Intl 无法匹配、回落根语言/宿主默认——Wave 1b 冷读闸甲-5 修前红）→ 视同未知偏好回退 24 小时制
    expect(detectHourCycle({ LANG: 'xx_YY' })).toBe('h23');
    expect(detectHourCycle({ LANG: 'und' })).toBe('h23');
  });

  it('env 全缺席 → 运行时缺省 locale 的时制', () => {
    const expected = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    expect(detectHourCycle({})).toBe(expected === 'h11' || expected === 'h12' ? 'h12' : 'h23');
  });
});

describe('runRecapSegments 收尾行段集', () => {
  it('四段序：用时/完成时刻/工具次数/重试——重试段无「次」字（段形随规范真源）', () => {
    expect(
      runRecapSegments({ durationMs: 62_000, toolCount: 3, retryCount: 2, completedAt: 1_000, hourCycle: 'h23' }),
    ).toEqual(['用时 1m 2s', formatCompletedClock(1_000, undefined, 'h23'), '工具 3 次', '重试 2']);
  });

  it('耗时缺席（null）→ 用时段缺席（诚实缺席不虚报）；时刻段照常在场', () => {
    expect(runRecapSegments({ durationMs: null, toolCount: 1, retryCount: 0, completedAt: 1_000 })).toEqual([
      formatCompletedClock(1_000, undefined, 'h23'),
      '工具 1 次',
    ]);
  });

  it('完成时刻缺席（null / 省略）→ 时刻段缺席（诚实缺席——无终点时戳形）', () => {
    expect(runRecapSegments({ durationMs: 5_000, toolCount: 1, retryCount: 0, completedAt: null })).toEqual([
      '用时 5s',
      '工具 1 次',
    ]);
    expect(runRecapSegments({ durationMs: 5_000, toolCount: 1, retryCount: 0 })).toEqual(['用时 5s', '工具 1 次']);
  });

  it('工具/重试双零 → 双段缺席（纯对话轮整行缺席的段集半边）', () => {
    expect(runRecapSegments({ durationMs: 5_000, toolCount: 0, retryCount: 0 })).toEqual(['用时 5s']);
    expect(runRecapSegments({ durationMs: null, toolCount: 0, retryCount: 0 })).toEqual([]);
  });
});

describe('runRecapSegments 部分观察加注（收尾行中途附着计数段加注形——口径披露律）', () => {
  it('partialObserved：工具/重试计数段逐段尾注「（自本次接入起算）」——耗时与时刻段恒不加注（口径分立）', () => {
    expect(
      runRecapSegments({
        durationMs: 62_000,
        toolCount: 3,
        retryCount: 2,
        partialObserved: true,
        completedAt: 1_000,
        hourCycle: 'h23',
      }),
    ).toEqual([
      '用时 1m 2s',
      formatCompletedClock(1_000, undefined, 'h23'),
      '工具 3 次（自本次接入起算）',
      '重试 2（自本次接入起算）',
    ]);
  });

  it('耗时缺席形（null）：计数段独场仍加注（中途附着无起点——耗时段诚实缺席）', () => {
    expect(runRecapSegments({ durationMs: null, toolCount: 1, retryCount: 0, partialObserved: true })).toEqual([
      '工具 1 次（自本次接入起算）',
    ]);
  });

  it('重试独场形：重试段带注且无「次」字（段形随规范真源）', () => {
    expect(runRecapSegments({ durationMs: null, toolCount: 0, retryCount: 1, partialObserved: true })).toEqual([
      '重试 1（自本次接入起算）',
    ]);
  });

  it('缺席 / false → 零加注（完整观察整 run 口径——向后兼容形）', () => {
    expect(runRecapSegments({ durationMs: 62_000, toolCount: 3, retryCount: 2 })).toEqual([
      '用时 1m 2s',
      '工具 3 次',
      '重试 2',
    ]);
    expect(runRecapSegments({ durationMs: 62_000, toolCount: 3, retryCount: 2, partialObserved: false })).toEqual([
      '用时 1m 2s',
      '工具 3 次',
      '重试 2',
    ]);
  });
});

describe('runRecapLine 收尾行整行（R29/spec-95 Codex 形——无段头段尾横线、无文案标签门）', () => {
  it('段串接裸形（无 `──` 壳——缩进与 dim 归呈现侧）', () => {
    expect(runRecapLine({ durationMs: 62_000, toolCount: 3, retryCount: 0, hourCycle: 'h23' })).toBe(
      '用时 1m 2s • 工具 3 次', // R99：段间 ` • `（修前 ` · `）
    );
  });

  it('含完成时刻段：用时 · 时刻 · 工具 · 重试', () => {
    const at = new Date(2026, 11, 2, 14, 32).getTime();
    expect(runRecapLine({ durationMs: 65_000, toolCount: 3, retryCount: 1, completedAt: at, hourCycle: 'h23' })).toBe(
      '用时 1m 5s • 14:32 • 工具 3 次 • 重试 1',
    );
  });

  it('文案标签门退役：≤60s 恒显时长标签（修前红：旧形 ≤60s 返空串纯线）', () => {
    expect(runRecapLine({ durationMs: 59_000, toolCount: 3, retryCount: 2 })).toBe('用时 59s • 工具 3 次 • 重试 2');
    expect(runRecapLine({ durationMs: 60_000, toolCount: 1, retryCount: 0 })).toBe('用时 1m 0s • 工具 1 次');
    expect(runRecapLine({ durationMs: 0, toolCount: 1, retryCount: 0 })).toBe('用时 <1s • 工具 1 次');
  });

  it('双零防御形：空段集 → 空串（调用侧双零判据已拦，仅防御在位）', () => {
    expect(runRecapLine({ durationMs: null, toolCount: 0, retryCount: 0 })).toBe('');
  });

  it('耗时缺席（null）门不可判形随之退役——时刻与计数段照常（部分观察加注形可见性保位）', () => {
    const at = new Date(2026, 11, 2, 14, 32).getTime();
    expect(
      runRecapLine({ durationMs: null, toolCount: 1, retryCount: 0, partialObserved: true, completedAt: at }),
    ).toBe('14:32 • 工具 1 次（自本次接入起算）');
  });

  it('【R99 修前红】工具与模型段携累计时长：`工具 N 次（<累计时长>） • 模型 N 次（<累计时长>）`——段序 用时/时刻/工具/模型/重试；缺席不虚报', () => {
    const at = new Date(2026, 11, 2, 14, 32).getTime();
    expect(
      runRecapSegments({
        durationMs: 62_000,
        toolCount: 3,
        toolDurationMs: 12_000,
        modelCallCount: 2,
        modelDurationMs: 8_000,
        retryCount: 1,
        completedAt: at,
        hourCycle: 'h23',
      }),
    ).toEqual(['用时 1m 2s', '14:32', '工具 3 次（12s）', '模型 2 次（8s）', '重试 1']);
    expect(
      runRecapLine({
        durationMs: 62_000,
        toolCount: 3,
        toolDurationMs: 12_000,
        modelCallCount: 2,
        modelDurationMs: 8_000,
        retryCount: 1,
      }),
    ).toBe('用时 1m 2s • 工具 3 次（12s） • 模型 2 次（8s） • 重试 1'); // 修前红：` · ` 串接、无时长
    // 累计时长缺席 / ≤0 → 括号段省；模型计数 0 → 段省
    expect(
      runRecapSegments({ durationMs: 5_000, toolCount: 2, retryCount: 0, toolDurationMs: null, modelCallCount: 0 }),
    ).toEqual(['用时 5s', '工具 2 次']);
    expect(
      runRecapSegments({
        durationMs: 5_000,
        toolCount: 2,
        retryCount: 0,
        toolDurationMs: 0,
        modelCallCount: 1,
        modelDurationMs: 0,
      }),
    ).toEqual(['用时 5s', '工具 2 次', '模型 1 次']);
    // 亚秒累计 → `<1s`（formatElapsedRecap 同形）
    expect(runRecapSegments({ durationMs: 5_000, toolCount: 1, retryCount: 0, toolDurationMs: 400 })).toEqual([
      '用时 5s',
      '工具 1 次（<1s）',
    ]);
    // 部分观察加注维持段尾
    expect(
      runRecapSegments({
        durationMs: 5_000,
        toolCount: 1,
        retryCount: 0,
        toolDurationMs: 2_000,
        modelCallCount: 1,
        partialObserved: true,
      }),
    ).toEqual(['用时 5s', '工具 1 次（2s）（自本次接入起算）', '模型 1 次（自本次接入起算）']);
    // 无工具零计数但有模型调用（纯对话轮）——段集仍出模型段（行呈现门双零判据归调用侧）
    expect(
      runRecapSegments({ durationMs: 5_000, toolCount: 0, retryCount: 0, modelCallCount: 1, modelDurationMs: 3_000 }),
    ).toEqual(['用时 5s', '模型 1 次（3s）']);
  });
});
