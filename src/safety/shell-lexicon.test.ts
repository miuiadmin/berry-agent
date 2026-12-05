/**
 * safety/shell-lexicon 测试——词法基元下沉的对拍锁（2026-12-05 YOLO 线 Stage 2
 * 词法层落码批：exec 件 git-guard 内联基元 → safety 域纯函数件，04 §9 L350
 * 本日批注 ④ / 主控补充注 (l)）。
 *
 * 对拍法：夹具 `shell-lexicon.vectors.json` 的每条指纹由**下沉前的 exec 件内联
 * 实现**（基线 dev `82e13da` 的 `plugins/exec/git-guard.ts`，git 历史一次性对照
 * 脚本产出——旧实现不入库）在 503 条命令串向量上计算，向量的行为指纹 =
 * 词位（词面 + 词尾位置）/ 段切分（段文本 + 段内展开旗 + 全局展开旗 + 子壳旗）/
 * 重定向目标（词面 + 词法解析形）/ 腿一违例清单 / 腿三判定七探针的 JSON 串的
 * sha256 前 16 hex。本件用下沉后的 safety 公开面重算同形指纹逐条比对——
 * 「旧内联实现与新基元在全部向量上同值」即本锁的断言本体。
 *
 * 向量语料：既有 exec 件三测试件（git-guard / bash / gate-exec）的全部命令串
 * 字面量 + 规范冷读报告 §5.3 / §12.3 的全部命令串 + 落码批自补边界形（控制流
 * 前缀 / 函数定义头 / case / 包装词取值旗 / 嵌套 shell / 未加引号 `)` / heredoc）。
 * 后续行为翻档（` )` 入段界、前缀规范化）须在翻档笔内显式重录受影响向量的
 * 指纹并逐条说明——指纹失配即行为变化的第一现场。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  findGitRedirectViolations,
  isEnvAssignmentWord,
  isGitPushAttempt,
  scanRedirectionTargets,
  segmentScan,
  tokenizeWordsAt,
} from './index.js';

/** 对拍夹具：[命令串, 下沉前实现产出的行为指纹] */
const VECTORS: ReadonlyArray<readonly [command: string, fingerprint: string]> = JSON.parse(
  readFileSync(new URL('./shell-lexicon.vectors.json', import.meta.url), 'utf8'),
);

/** 词法探针面（下沉前后两实现共有的六个公开函数——对拍以同序调用） */
interface LexiconProbe {
  tokenizeWordsAt(segment: string): readonly { readonly word: string; readonly end: number }[];
  segmentScan(command: string): {
    segments: readonly { readonly text: string; readonly expansion: boolean }[];
    expansion: boolean;
    subshell: boolean;
  };
  scanRedirectionTargets(command: string, cwd: string): readonly { readonly raw: string; readonly resolved: string }[];
  findGitRedirectViolations(command: string, cwd: string): readonly string[];
  isGitPushAttempt(command: string): boolean;
}

/** 下沉后的 safety 公开面（对拍的一侧） */
const SUNK: LexiconProbe = {
  tokenizeWordsAt,
  segmentScan,
  scanRedirectionTargets,
  findGitRedirectViolations,
  isGitPushAttempt,
};

/** 指纹虚拟 cwd（与夹具生成时同值——`/ws` 各机器皆缺席，词法解析形确定） */
const FINGERPRINT_CWD = '/ws';

/**
 * 行为指纹（与夹具生成脚本同形——探针序 / JSON 结构不得漂移，否则全表假红）：
 * 七探针结果按定序拼成一个 JSON 串，取 sha256 前 16 hex。
 */
function fingerprintOf(m: LexiconProbe, command: string): { hash: string; detail: string } {
  const seg = m.segmentScan(command);
  const detail = JSON.stringify([
    m.tokenizeWordsAt(command).map((w) => [w.word, w.end]),
    seg.segments.map((s) => [s.text, s.expansion]),
    seg.expansion,
    seg.subshell,
    m.scanRedirectionTargets(command, FINGERPRINT_CWD).map((t) => [t.raw, t.resolved]),
    m.findGitRedirectViolations(command, FINGERPRINT_CWD),
    m.isGitPushAttempt(command),
  ]);
  return { hash: createHash('sha256').update(detail).digest('hex').slice(0, 16), detail };
}

describe('shell 词法基元对拍锁（下沉前内联实现的指纹 → 下沉后 safety 基元逐值同）', () => {
  it('夹具在场且向量去重（对拍面非空、无重复命令串稀释覆盖）', () => {
    expect(VECTORS.length).toBeGreaterThanOrEqual(500);
    expect(new Set(VECTORS.map(([command]) => command)).size).toBe(VECTORS.length);
  });

  it('全部向量的七探针行为指纹逐条全等（词位 / 段切分 / 重定向目标 / 腿一 / 腿三）', () => {
    const mismatches: string[] = [];
    for (const [command, expected] of VECTORS) {
      const { hash, detail } = fingerprintOf(SUNK, command);
      if (hash !== expected) mismatches.push(`${JSON.stringify(command)}\n  实得 ${hash} ${detail}`);
    }
    // 逐条列出失配向量与其现值（指纹失配 = 行为变化的第一现场，须在翻档笔内显式重录）
    expect(mismatches, `指纹失配 ${mismatches.length} 条：\n${mismatches.slice(0, 20).join('\n')}`).toEqual([]);
  });
});

describe('isEnvAssignmentWord（env 赋值词判——下沉件新增的谓词形公开面）', () => {
  it('POSIX 可移植名 + `=` 即赋值词', () => {
    expect(isEnvAssignmentWord('X=1')).toBe(true);
    expect(isEnvAssignmentWord('GIT_DIR=.git')).toBe(true);
    expect(isEnvAssignmentWord('_A1=')).toBe(true);
    expect(isEnvAssignmentWord('A= B')).toBe(true); // 词面含空白（引号剥除后）仍是赋值词
  });

  it('非名位 / 无等号 / 数字起头 / 展开名位皆非赋值词', () => {
    expect(isEnvAssignmentWord('X')).toBe(false);
    expect(isEnvAssignmentWord('=x')).toBe(false);
    expect(isEnvAssignmentWord('1X=y')).toBe(false);
    expect(isEnvAssignmentWord('A-B=y')).toBe(false);
    expect(isEnvAssignmentWord('$X=1')).toBe(false); // 变量间接名位——不剥（v1 诚实边界）
    expect(isEnvAssignmentWord('-x=y')).toBe(false);
  });
});
