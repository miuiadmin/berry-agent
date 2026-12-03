/**
 * fork-lineage 单元锁（07 L283 R187 分叉会话血缘——conversation 层单源 helper：
 * 血缘 notice 载荷 / 文案 / 无名 fork 缺省题）。
 */
import { describe, expect, it } from 'vitest';

import { FIRST_QUESTION_SUMMARY_MAX_CHARS } from '../persist/index.js';
import { SessionLog } from '../session/index.js';

import { collectSessionNotices } from './session-notice.js';
import {
  appendForkLineageNotice,
  forkDefaultTitleOf,
  forkLineageShortIdOf,
  forkLineageTextOf,
} from './fork-lineage.js';

const PARENT = '0199abcd-1234-7000-8000-00000000beef';

/** 纯内存日志（append 零 I/O——本测试只验事件形状与 collect 读面） */
function memoryLog(): SessionLog {
  return new SessionLog({ sessionId: '0199eeee-0000-7000-8000-0000000000ee' });
}

describe('forkLineageTextOf（血缘行文案——父题在场带短 id、父行缺席只给短 id）', () => {
  it('父题在场：分叉自 <父题> (<父短id>)；短 id = 8 位前缀', () => {
    expect(forkLineageShortIdOf(PARENT)).toBe('0199abcd');
    expect(forkLineageTextOf({ parentId: PARENT, parentTitle: '重构登录页' })).toBe('分叉自 重构登录页 (0199abcd)');
  });

  it('父题缺席 / 空串：只给短 id（父行已删形）', () => {
    expect(forkLineageTextOf({ parentId: PARENT })).toBe('分叉自 0199abcd');
    expect(forkLineageTextOf({ parentId: PARENT, parentTitle: '' })).toBe('分叉自 0199abcd');
  });
});

describe('appendForkLineageNotice（fork 时落宿主 session/notice info 块——durable、带结构位）', () => {
  it('append 后 collectSessionNotices 可读：level info + 文案 + lineage 结构位（呈现面 accent 段判据）', () => {
    const log = memoryLog();
    const before = log.events().length;
    const seq = appendForkLineageNotice(log, { parentId: PARENT, parentTitle: '父题' });
    expect(seq).toBe(before); // 尾锚 = 新事件位
    const notices = collectSessionNotices(log.events());
    const mine = notices.find((entry) => entry.seq === seq);
    expect(mine?.level).toBe('info');
    expect(mine?.text).toBe('分叉自 父题 (0199abcd)');
    expect(mine?.lineage).toEqual({ parentId: PARENT, parentTitle: '父题' });
    // 事件信封形状：session/notice + data {level, text, lineage}
    const event = log.events()[seq]!;
    expect(event.type).toBe('session/notice');
    expect(event.data).toEqual({
      level: 'info',
      text: '分叉自 父题 (0199abcd)',
      lineage: { parentId: PARENT, parentTitle: '父题' },
    });
  });

  it('父题缺席：data 不携 parentTitle 键（呈现面据此走「只给短 id」形）', () => {
    const log = memoryLog();
    appendForkLineageNotice(log, { parentId: PARENT });
    const data = log.events().at(-1)!.data as Record<string, unknown>;
    expect(data.lineage).toEqual({ parentId: PARENT });
    expect('parentTitle' in (data.lineage as object)).toBe(false);
  });
});

describe('forkDefaultTitleOf（05 L565 R187——无名 fork 缺省题 <父题>（分叉））', () => {
  it('父题在场：<父题>（分叉）；父题缺席 → undefined（不造假题）', () => {
    expect(forkDefaultTitleOf('重构登录页')).toBe('重构登录页（分叉）');
    expect(forkDefaultTitleOf(undefined)).toBeUndefined();
  });

  it('净化归空父题 → undefined；净化沿 clampTitleText 单源（控制字节剥除）', () => {
    expect(forkDefaultTitleOf('​​')).toBeUndefined();
    expect(forkDefaultTitleOf('\x1b[2J甲')).toBe('甲（分叉）');
  });

  it('200 帽内保全尾缀：超长父题按码点自尾裁到 200 − 尾缀长，尾缀「（分叉）」恒在', () => {
    const long = forkDefaultTitleOf('乙'.repeat(240))!;
    expect(long.length).toBe(FIRST_QUESTION_SUMMARY_MAX_CHARS);
    expect(long.endsWith('（分叉）')).toBe(true);
    expect(long.startsWith('乙')).toBe(true);
    // 恰 200 长父题：加尾缀必超帽 → 裁 4 位
    const exact = forkDefaultTitleOf('丙'.repeat(FIRST_QUESTION_SUMMARY_MAX_CHARS))!;
    expect(exact).toBe(`${'丙'.repeat(FIRST_QUESTION_SUMMARY_MAX_CHARS - 4)}（分叉）`);
  });
});
