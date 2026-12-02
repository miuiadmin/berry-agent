/**
 * 泛型 undo 栈直锁单测（UndoStack 纯数据面）：clone-on-push 深隔离 /
 * LIFO 弹出序 / 空栈与清空 / 上限丢最旧（含缺省帽 100 与帽 0 边界）/
 * 线性 undo·redo 往返（R25 ⑤——redo 入册随批：undo(present) 现态入 redo、
 * redo(present) 现态回 undo 且不清 redo、新编辑步 push 清 redo）。
 * 快照用纯数据形（嵌套对象 + 数组）——structuredClone 可克隆域。
 */
import { describe, expect, it } from 'vitest';
import { UndoStack } from './undo-stack.js';

describe('UndoStack 线性 undo / redo（R25 ⑤——editor.redo 入册的栈基）', () => {
  it('undo 把现态入 redo、弹出最近快照；空 undo 栈返 undefined 且 redo 不动', () => {
    const s = new UndoStack<number>();
    s.push(1); // 快照：编辑前态 1
    expect(s.redoLength).toBe(0);
    // undo：present=2（编辑后现态）→ 返快照 1、present 入 redo
    expect(s.undo(2)).toBe(1);
    expect(s.length).toBe(0);
    expect(s.redoLength).toBe(1);
    // redo：present=1 → 返 redo 栈顶 2、现态回 undo 栈（redo 清空）
    expect(s.redo(1)).toBe(2);
    expect(s.length).toBe(1); // 现态 1 回 undo 栈——可再撤
    expect(s.redoLength).toBe(0);
    // redo 栈空：返 undefined、undo 栈不动
    expect(s.redo(9)).toBeUndefined();
    expect(s.length).toBe(1);
    // undo 栈空形（新建栈）：返 undefined、redo 栈零写入
    const empty = new UndoStack<number>();
    expect(empty.undo(9)).toBeUndefined();
    expect(empty.redoLength).toBe(0);
  });

  it('多步链：undo×2 → redo×2 往返各步时点快照正确（redo 不清 redo——链上后续仍可达）', () => {
    const s = new UndoStack<number>();
    s.push(1);
    s.push(2);
    s.push(3);
    // 现态 4：undo → 3、undo → 2
    expect(s.undo(4)).toBe(3);
    expect(s.redoLength).toBe(1);
    expect(s.undo(3)).toBe(2);
    expect(s.redoLength).toBe(2);
    // redo → 3（redo 栈仍留 1 项——不清）
    expect(s.redo(2)).toBe(3);
    expect(s.redoLength).toBe(1);
    expect(s.length).toBe(2);
    // 再 undo → 2（现态 3 重回 redo 顶）
    expect(s.undo(3)).toBe(2);
    expect(s.redoLength).toBe(2);
    // redo 到底：3 → 4
    expect(s.redo(2)).toBe(3);
    expect(s.redo(3)).toBe(4);
    expect(s.redoLength).toBe(0);
  });

  it('新编辑步 push 清 redo（线性 undo 语义——分叉即弃重做域）', () => {
    const s = new UndoStack<number>();
    s.push(1);
    expect(s.undo(2)).toBe(1);
    expect(s.redoLength).toBe(1);
    s.push(5); // 新编辑
    expect(s.redoLength).toBe(0);
    expect(s.redo(5)).toBeUndefined();
  });

  it('clear 两栈同清；redo 栈同帽丢最旧（与 undo 栈同 limit）', () => {
    const s = new UndoStack<number>(2);
    s.push(1);
    s.push(2);
    s.push(3);
    // undo×3 现态依次入 redo——帽 2 丢最旧
    s.undo(4);
    s.undo(3);
    s.undo(2);
    expect(s.redoLength).toBe(2);
    expect(s.redo(1)).toBe(3); // 最旧的 present=4 已被挤出
    s.clear();
    expect(s.redoLength).toBe(0);
    expect(s.length).toBe(0);
  });

  it('undo / redo 往返的快照深隔离（present 入 redo 即深拷贝——调用方原地改不串）', () => {
    const s = new UndoStack<{ items: number[] }>();
    const before = { items: [1] };
    s.push(before);
    const present = { items: [1, 2] };
    const got = s.undo(present)!;
    present.items.push(99); // 调用方在 undo 后原地改现态
    expect(got).toEqual({ items: [1] });
    expect(s.redo({ items: [1] })).toEqual({ items: [1, 2] }); // redo 取回 undo 时刻的 present 快照
  });
});

describe('UndoStack 基本往返', () => {
  it('LIFO 弹出序 + 空弹 undefined + 长度随弹递减', () => {
    const s = new UndoStack<number>();
    s.push(1);
    s.push(2);
    s.push(3);
    expect(s.length).toBe(3);
    expect(s.pop()).toBe(3);
    expect(s.pop()).toBe(2);
    expect(s.pop()).toBe(1);
    expect(s.length).toBe(0);
    expect(s.pop()).toBeUndefined();
  });

  it('新建即空：长度 0、弹 undefined', () => {
    const s = new UndoStack<string>();
    expect(s.length).toBe(0);
    expect(s.pop()).toBeUndefined();
  });
});

describe('UndoStack clone-on-push 深隔离', () => {
  it('入栈后改原对象：弹出仍是入栈时刻快照', () => {
    const s = new UndoStack<{ a: { b: number } }>();
    const original = { a: { b: 1 } };
    s.push(original);
    original.a.b = 2; // 入栈后原地深改
    expect(s.pop()).toEqual({ a: { b: 1 } });
  });

  it('同对象两次入栈：两弹各自独立（时点快照互不串改）', () => {
    const s = new UndoStack<{ items: number[]; v: number }>();
    const state = { items: [1], v: 1 };
    s.push(state);
    state.v = 2;
    state.items.push(9);
    s.push(state);
    expect(s.pop()).toEqual({ items: [1, 9], v: 2 }); // 第二次入栈时刻
    expect(s.pop()).toEqual({ items: [1], v: 1 }); // 第一次入栈时刻
    // 弹出件再改也不影响栈内（已脱钩直付）——此处栈空仅证不抛
    expect(s.length).toBe(0);
  });

  it('弹出件与栈内其余快照互不共享引用', () => {
    const s = new UndoStack<{ nested: { deep: string[] } }>();
    const base = { nested: { deep: ['x'] } };
    s.push(base);
    s.push(base);
    const first = s.pop()!;
    first.nested.deep.push('mutated');
    expect(s.pop()).toEqual({ nested: { deep: ['x'] } });
  });
});

describe('UndoStack 清空', () => {
  it('clear 弃撤回域：长度归 0、弹 undefined', () => {
    const s = new UndoStack<number>();
    s.push(1);
    s.push(2);
    s.clear();
    expect(s.length).toBe(0);
    expect(s.pop()).toBeUndefined();
  });

  it('空栈 clear 不抛（幂等）', () => {
    const s = new UndoStack<number>();
    expect(() => s.clear()).not.toThrow();
    expect(s.length).toBe(0);
  });

  it('clear 后可重新服役', () => {
    const s = new UndoStack<number>();
    s.push(1);
    s.clear();
    s.push(7);
    expect(s.length).toBe(1);
    expect(s.pop()).toBe(7);
  });
});

describe('UndoStack 上限丢最旧', () => {
  it('超帽丢最旧：只留最近 limit 份（最近编辑永远可撤）', () => {
    const s = new UndoStack<number>(3);
    for (let i = 1; i <= 5; i++) s.push(i);
    expect(s.length).toBe(3);
    expect(s.pop()).toBe(5);
    expect(s.pop()).toBe(4);
    expect(s.pop()).toBe(3); // 1、2 已被挤出
    expect(s.pop()).toBeUndefined();
  });

  it('恰在帽上不丢', () => {
    const s = new UndoStack<number>(3);
    for (let i = 1; i <= 3; i++) s.push(i);
    expect(s.length).toBe(3);
    expect(s.pop()).toBe(3);
  });

  it('缺省帽 100：超量后首弹为最新一份', () => {
    const s = new UndoStack<number>();
    for (let i = 1; i <= 105; i++) s.push(i);
    expect(s.length).toBe(100);
    expect(s.pop()).toBe(105); // 最近编辑永远可撤
  });

  it('帽 1：每次入栈即顶替（恒留最新一份）', () => {
    const s = new UndoStack<number>(1);
    s.push(1);
    s.push(2);
    expect(s.length).toBe(1);
    expect(s.pop()).toBe(2);
  });

  it('帽 0：不保留任何快照', () => {
    const s = new UndoStack<number>(0);
    s.push(1);
    expect(s.length).toBe(0);
    expect(s.pop()).toBeUndefined();
  });
});
