/**
 * 通道命令共享参数分词器测试（03 §2.2 R68 批注——2026-12-03 TUI 对标 Codex
 * 批 3a 规范先行；对标 codex tui/src/chatwidget/slash_command_args.rs:54-152）。
 *
 * 覆盖：取值选项（`--name value` / `--name=value` 等值）、开关（不吃值）、布尔
 * （`--x` / `--no-x`）、裸 `--` 终结符、以及六类统一中文拒载（引号不闭合 /
 * 取值缺值 / 开关或布尔带 `=v` / 未知选项 / 重复选项 / 布尔正负同给）。
 */
import { describe, expect, it } from 'vitest';
import { parseCommandArgs } from './index.js';

describe('parseCommandArgs——通道命令共享分词器（R68）', () => {
  it('取值选项：--name value 与 --name=value 等值，支持与位置参数交错', () => {
    const space = parseCommandArgs(['gpt-5', '--reasoning', 'high'], { value: ['reasoning'] });
    const inline = parseCommandArgs(['gpt-5', '--reasoning=high'], { value: ['reasoning'] });
    expect(space).toEqual({
      ok: true,
      args: { positionals: ['gpt-5'], values: { reasoning: 'high' }, switches: new Set(), booleans: {} },
    });
    expect(inline).toEqual(space);
    // 兼容 schema 中带 `--` 前缀的写法
    const withPrefix = parseCommandArgs('gpt-5 --reasoning=high', { value: ['--reasoning'] });
    expect(withPrefix).toEqual(space);
  });

  it('开关选项不吃值；布尔选项支持 --x 与 --no-x', () => {
    const pos = parseCommandArgs(['--write', '--fast', 'target'], {
      switches: ['write'],
      booleans: ['fast'],
    });
    expect(pos).toEqual({
      ok: true,
      args: { positionals: ['target'], values: {}, switches: new Set(['write']), booleans: { fast: true } },
    });
    const neg = parseCommandArgs(['--no-fast', 'target'], { booleans: ['fast'] });
    expect(neg).toEqual({
      ok: true,
      args: { positionals: ['target'], values: {}, switches: new Set(), booleans: { fast: false } },
    });
  });

  it('裸 -- 终结符之后的全部词落入位置参数（含 --flag 与另一枚 --）', () => {
    const res = parseCommandArgs(['--write', '--', '--unknown', '--write', '--'], {
      switches: ['write'],
    });
    expect(res).toEqual({
      ok: true,
      args: {
        positionals: ['--unknown', '--write', '--'],
        values: {},
        switches: new Set(['write']),
        booleans: {},
      },
    });
  });

  it('字符串入参支持单双引号切词与内部空格', () => {
    const res = parseCommandArgs('create "daily@09:00" "早报 汇总" --budget 5 --write', {
      value: ['budget'],
      switches: ['write'],
    });
    expect(res).toEqual({
      ok: true,
      args: {
        positionals: ['create', 'daily@09:00', '早报 汇总'],
        values: { budget: '5' },
        switches: new Set(['write']),
        booleans: {},
      },
    });
  });

  it('六类拒载：① 引号不闭合', () => {
    const doubleUnclosed = parseCommandArgs('hello "unclosed', {});
    expect(doubleUnclosed.ok).toBe(false);
    if (!doubleUnclosed.ok) {
      expect(doubleUnclosed.kind).toBe('unclosed-quote');
      expect(doubleUnclosed.message).toContain('引号');
    }
    const singleUnclosed = parseCommandArgs("hello 'unclosed", {});
    expect(singleUnclosed.ok).toBe(false);
    if (!singleUnclosed.ok) {
      expect(singleUnclosed.kind).toBe('unclosed-quote');
    }
  });

  it('六类拒载：② 取值选项缺值（末尾 / 后接 -- 词 / 空 = 且不吞下一位置参数）', () => {
    for (const argv of [['--budget'], ['--budget', '--write'], ['--budget='], ['--budget=', '5']]) {
      const res = parseCommandArgs(argv, { value: ['budget'], switches: ['write'] });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.kind).toBe('missing-value');
        expect(res.message).toContain('--budget');
      }
    }
  });

  it('六类拒载：③ 开关或布尔选项带 =value', () => {
    const sw = parseCommandArgs(['--write=true'], { switches: ['write'] });
    expect(sw.ok).toBe(false);
    if (!sw.ok) {
      expect(sw.kind).toBe('unexpected-value');
      expect(sw.message).toContain('--write');
    }
    const boolPos = parseCommandArgs(['--fast=1'], { booleans: ['fast'] });
    expect(boolPos.ok).toBe(false);
    if (!boolPos.ok) expect(boolPos.kind).toBe('unexpected-value');
    const boolNeg = parseCommandArgs(['--no-fast=0'], { booleans: ['fast'] });
    expect(boolNeg.ok).toBe(false);
    if (!boolNeg.ok) expect(boolNeg.kind).toBe('unexpected-value');
  });

  it('六类拒载：④ 未知选项', () => {
    const res = parseCommandArgs(['--bogus', '1'], { value: ['budget'] });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.kind).toBe('unknown-option');
      expect(res.message).toContain('--bogus');
    }
  });

  it('六类拒载：⑤ 重复给出同一选项（取值 / 开关 / 同向布尔）', () => {
    const dupVal = parseCommandArgs(['--budget=1', '--budget=2'], { value: ['budget'] });
    expect(dupVal.ok).toBe(false);
    if (!dupVal.ok) {
      expect(dupVal.kind).toBe('duplicate-option');
      expect(dupVal.message).toContain('--budget');
    }
    const dupSw = parseCommandArgs(['--write', '--write'], { switches: ['write'] });
    expect(dupSw.ok).toBe(false);
    if (!dupSw.ok) expect(dupSw.kind).toBe('duplicate-option');
    const dupBool = parseCommandArgs(['--fast', '--fast'], { booleans: ['fast'] });
    expect(dupBool.ok).toBe(false);
    if (!dupBool.ok) expect(dupBool.kind).toBe('duplicate-option');
  });

  it('六类拒载：⑥ 布尔正负同给（--x 与 --no-x）', () => {
    const conflict = parseCommandArgs(['--fast', '--no-fast'], { booleans: ['fast'] });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.kind).toBe('conflicting-boolean');
      expect(conflict.message).toContain('--fast');
      expect(conflict.message).toContain('--no-fast');
    }
  });
});
