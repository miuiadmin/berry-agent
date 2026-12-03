/**
 * 高度帽单测（07 §4.1 R3 批 10j + R69 双模式算式）：双模式帽公式 + 极小终端边界 + 迟滞带决策纯函数直锁。
 */
import { describe, expect, it } from 'vitest';
import { editorHeightCap, editorHeightCapForMode, presentedLineCount } from './height-cap.js';

describe('editorHeightCap 遗留 30% 公式（SDK 公开面转发保留——R69 后 inline 主屏零生产消费位、改由 editorHeightCapForMode 定帽）', () => {
  it('max(5, rows×0.3)——小视口托底 5、大视口 30% 取整（公式值零变）', () => {
    expect(editorHeightCap(10)).toBe(5); // 3 → 托底 5
    expect(editorHeightCap(16)).toBe(5); // 4.8 → 托底 5
    expect(editorHeightCap(17)).toBe(5); // 5.1 → floor 5
    expect(editorHeightCap(20)).toBe(6);
    expect(editorHeightCap(50)).toBe(15);
    expect(editorHeightCap(100)).toBe(30);
  });
});

describe('editorHeightCapForMode 双模式帽公式（R69——07 篇 L211 翻档注 / 设计稿 §5.2 R-g）', () => {
  it('inline 模式无显式帽：恒返 Infinity（钳制承载面 = 固定区牺牲梯末位硬夹，R69 落码批已喂回主屏四处调用位）', () => {
    expect(editorHeightCapForMode(1, 'inline')).toBe(Infinity);
    expect(editorHeightCapForMode(10, 'inline')).toBe(Infinity);
    expect(editorHeightCapForMode(24, 'inline')).toBe(Infinity);
    expect(editorHeightCapForMode(100, 'inline')).toBe(Infinity);
  });

  it('owned 模式对齐 Codex composer_height_limit：min(rows, max(8, floor(rows * 2 / 3)))', () => {
    // 极小终端（rows < 8）：受 min(rows, ...) 钳制不超过视口高；非正行数钳 0
    expect(editorHeightCapForMode(0, 'owned')).toBe(0);
    expect(editorHeightCapForMode(-4, 'owned')).toBe(0);
    expect(editorHeightCapForMode(1, 'owned')).toBe(1);
    expect(editorHeightCapForMode(4, 'owned')).toBe(4);
    expect(editorHeightCapForMode(7, 'owned')).toBe(7);
    // 短屏托底 8（rows 8..12：floor(rows*2/3) < 8 → 8；rows 12 恰 8）
    expect(editorHeightCapForMode(8, 'owned')).toBe(8);
    expect(editorHeightCapForMode(10, 'owned')).toBe(8);
    expect(editorHeightCapForMode(12, 'owned')).toBe(8);
    // 常规与大屏：取 floor(rows * 2 / 3)
    expect(editorHeightCapForMode(13, 'owned')).toBe(8); // floor(8.67) = 8
    expect(editorHeightCapForMode(14, 'owned')).toBe(9);
    expect(editorHeightCapForMode(15, 'owned')).toBe(10);
    expect(editorHeightCapForMode(24, 'owned')).toBe(16);
    expect(editorHeightCapForMode(40, 'owned')).toBe(26);
    expect(editorHeightCapForMode(100, 'owned')).toBe(66);
  });
});

describe('presentedLineCount 迟滞带（含 Infinity 无显式帽形）', () => {
  it('Infinity 无显式帽时内容行直接跟手且仍保留 ±1 迟滞与最小高 3 钳底', () => {
    expect(presentedLineCount(1, Infinity, 0)).toBe(3);
    expect(presentedLineCount(20, Infinity, 0)).toBe(20);
    expect(presentedLineCount(19, Infinity, 20)).toBe(20); // 恰降 1 行迟滞保持
    expect(presentedLineCount(18, Infinity, 20)).toBe(18); // 降 2 行跟随缩
  });

  it('增长即时跟手（夹帽）', () => {
    expect(presentedLineCount(1, 8, 0)).toBe(3); // 呈现最小高 3 钳底（五件批 A+B——内容不足 3 铺空行至 3）
    expect(presentedLineCount(4, 8, 2)).toBe(4);
    expect(presentedLineCount(10, 8, 6)).toBe(8); // 超帽夹 8
    expect(presentedLineCount(10, 8, 8)).toBe(8);
  });

  it('恰降 1 行保持上次（迟滞——空白行垫底）', () => {
    expect(presentedLineCount(7, 8, 8)).toBe(8); // 8 → 7 保持 8
    expect(presentedLineCount(2, 8, 3)).toBe(3); // 3 → 2 保持 3
  });

  it('降 2 行及以上跟随缩', () => {
    expect(presentedLineCount(6, 8, 8)).toBe(6);
    expect(presentedLineCount(1, 8, 8)).toBe(3); // 缩至内容 1——最小高 3 钳底（铺空行至 3）
    expect(presentedLineCount(1, 8, 3)).toBe(3); // 降 2（3→1）即缩——同钳
  });

  it('上次已超帽（帽收缩场景）不迟滞——跟随夹帽', () => {
    // 终端 resize 帽 8→5：lastShown 7 超 5，内容 6 → 直落帽内目标（不保持超帽值）
    expect(presentedLineCount(6, 5, 7)).toBe(5);
  });
});

describe('presentedLineCount 呈现最小高（五件批 A+B——内容不足 3 行铺空行至 3）', () => {
  it('全分支钳底 ≥3：空稿 / 增长位 / 迟滞保持位同钳', () => {
    expect(presentedLineCount(0, 5, 0)).toBe(3); // 空稿
    expect(presentedLineCount(2, 5, 0)).toBe(3); // 增长位（目标 2）同钳
    expect(presentedLineCount(2, 5, 2)).toBe(3); // 持平位（目标 2）同钳
  });

  it('帽语义不动：内容 ≥3 超帽夹帽（最小高 3 < 帽下界 5 恒不冲突）', () => {
    expect(presentedLineCount(4, 5, 0)).toBe(4);
    expect(presentedLineCount(7, 5, 0)).toBe(5);
    expect(presentedLineCount(10, 8, 0)).toBe(8);
  });

  it('帽 < 最小高退化形（测试固定帽）：帽辖上限优先（page 步幅与帽同源——帽语义不动承重旧不变式）', () => {
    expect(presentedLineCount(5, 2, 0)).toBe(2);
    expect(presentedLineCount(1, 2, 0)).toBe(2);
  });
});
