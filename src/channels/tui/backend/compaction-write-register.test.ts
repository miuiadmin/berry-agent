/**
 * 态⑤ 写位闭集锁（07 篇 L271 批注 ⑩(h)——2026-12-09 上下文压缩进度呈现律批）：
 * 册分三级，源文本机械复算（注释先剥——M4）：
 *
 * 1. **方法级**——组件公开成员全集（方法与公开字段皆计）逐个归栏（改写位 /
 *    配置 / 观测 / 推帧 / 落位 / 回调）。闭集复算 25 → 27 = 改写位 14 + 配置 3
 *    + 观测 6 + 推帧 1 + 落位 2 + 回调 1。归栏机械复核：公开成员本体（含件内
 *    私有函数调用闭包）含实例字段赋值者必在改写位或明示豁免表内（豁免表 6 =
 *    配置 3 + 落位 2〔constructor / render〕+ 观测 1〔measure〕——measure /
 *    render 经 layout() 只写 headerKey / headerSinceMs 两位）；改写位栏内者必
 *    含赋值；带 `compacting` 守卫的九个与无守卫的五个（enterError / goIdle /
 *    enterCompacting / setInlineMessage / setCompactionProgress）分栏锁定。
 *
 * 2. **调用位级**——后端全部任务行改写位调用位（不限函数）逐位归「拦下 /
 *    延后 / 放行 / 重建路」四栏之一：未入册直写即红、册内键无对应调用位亦红
 *    （防册随重构陈化）。拦下 / 延后两栏逐位核守恒闸否定形（`!compaction-
 *    HoldsTaskLine` / 块内 `!holdsTaskLine` 别名）——闸谓词 = 聚焦会话记录在场。
 *
 * 3. **别名闭锁**——后端对 `taskLine` 成员的引用形闭集：改写位调用 / 观测位
 *    读取 / 配置·推帧·落位调用 / `onChange` 赋值 / 成员声明与构造五类，此外
 *    零引用——别名赋值 / 实参传递 / 解构即红。全仓非测试面只有后端一处持有
 *    组件实例、一处构造。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** 组件源文本（方法级册扫描面） */
const componentSrc = readFileSync(new URL('../status/task-status-line.ts', import.meta.url), 'utf8');
/** 后端源文本（调用位级 / 别名闭锁扫描面主件） */
const backendSrc = readFileSync(new URL('./tui-backend.ts', import.meta.url), 'utf8');

/**
 * 注释剥除（保持行结构——行号定位不外泄但行数不变）：块注释仅认行首形（缩进后
 * `/*`），中缀 `/*`（如行注释里 `editor/**` 的字面）不误开块——否则其后整段
 * 代码被误吞（本仓 tui-backend.ts:10679 实例）；整行行注释剥空。
 */
function stripComments(src: string): string {
  return src
    .replace(/^([ \t]*)\/\*[\s\S]*?\*\//gm, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/^(\s*)\/\/.*$/gm, '$1');
}

/** 实例字段赋值形（`this.<field> =` / 复合赋值——`==` 排除） */
const FIELD_ASSIGN_RE = /this\.[A-Za-z_$][\w$]*\s*(?:[+\-*/]|\?\?|\|\||&&)?=(?!=)/;

// —— 方法级登记册（落码后 27——闭集六栏）——

/** 改写位 14（任务行态 / 呈现字段的唯一写面） */
const REWRITE_MEMBERS = [
  'setStreamTailHidden',
  'endStream',
  'enterWorking',
  'enterThinking',
  'enterGenerating',
  'enterRetry',
  'enterError',
  'goIdle',
  'enterCompacting',
  'setCompactionProgress',
  'setTool',
  'setThinkingHeader',
  'setDetailsText',
  'setInlineMessage',
] as const;

/** 配置 3（写配置与样式字段——不改任务行态） */
const CONFIG_MEMBERS = ['setTheme', 'setAnimations', 'setActivityIndicatorStyle'] as const;

/** 观测 6（只读面——errorReason 为落码后新增的 ④ 原因位只读 getter） */
const OBSERVE_MEMBERS = ['isStreamTailHidden', 'taskState', 'isBusy', 'frame', 'measure', 'errorReason'] as const;

/** 推帧 1（只通知重绘——不写位） */
const TICK_MEMBERS = ['tick'] as const;

/** 落位 2（constructor 写装配位；render 经 layout() 写 header 相位缓存两位） */
const PLACEMENT_MEMBERS = ['constructor', 'render'] as const;

/** 回调 1（公开字段——装配位赋值） */
const CALLBACK_MEMBERS = ['onChange'] as const;

/** 豁免表 6（含赋值但明示不改任务行态——⑩(h)） */
const EXEMPT_WRITERS = new Set<string>([...CONFIG_MEMBERS, ...PLACEMENT_MEMBERS, 'measure']);

/** 带 `compacting` 守卫的改写位 9（守恒律——压缩在场早退） */
const GUARDED_REWRITE = [
  'setStreamTailHidden',
  'endStream',
  'enterWorking',
  'enterThinking',
  'enterGenerating',
  'enterRetry',
  'setTool',
  'setThinkingHeader',
  'setDetailsText',
] as const;

/** 无守卫的改写位 5（④ 覆盖 / 离场 / 入态 / 内联 / 供数——放行面） */
const UNGUARDED_REWRITE = [
  'enterError',
  'goIdle',
  'enterCompacting',
  'setInlineMessage',
  'setCompactionProgress',
] as const;

/** 方法级全册（27） */
const METHOD_REGISTER: ReadonlySet<string> = new Set<string>([
  ...REWRITE_MEMBERS,
  ...CONFIG_MEMBERS,
  ...OBSERVE_MEMBERS,
  ...TICK_MEMBERS,
  ...PLACEMENT_MEMBERS,
  ...CALLBACK_MEMBERS,
]);

interface ComponentMember {
  readonly name: string;
  readonly isPrivate: boolean;
  /** 声明行起至下一成员声明前的本体行（已剥注释） */
  readonly body: string[];
}

/**
 * 组件类体成员切分：2 空格缩进声明行起块（方法体内缩进 ≥ 4，不会误切）；私有 /
 * 保护成员标 `isPrivate`（闭包复算只看公开成员，私有成员供私有调用闭包查表）。
 */
function splitComponentMembers(): ComponentMember[] {
  const lines = stripComments(componentSrc).split('\n');
  const start = lines.findIndex((line) => /^export class TaskStatusLine\b/.test(line));
  const end = lines.findIndex((line, i) => i > start && /^\}/.test(line));
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const decl = /^  (private |protected |readonly |static )*(?:get |set )?([A-Za-z_$][\w$]*)\s*(?:[\(<:?=])/;
  const members: ComponentMember[] = [];
  let current: { name: string; isPrivate: boolean; body: string[] } | null = null;
  for (let i = start + 1; i < end; i++) {
    const line = lines[i]!;
    const match = decl.exec(line);
    if (match !== null && !/^  (?:if|for|while|switch|catch|return)\b/.test(line)) {
      current = {
        name: match[2]!,
        isPrivate: /^  (?:private|protected)\b/.test(line),
        body: [],
      };
      members.push(current);
    } else if (current !== null) {
      current.body.push(line);
    }
  }
  return members;
}

/** 私有写者（本体含实例字段赋值的私有成员——如 layout 写 headerKey/headerSinceMs） */
function privateWritersOf(members: readonly ComponentMember[]): Set<string> {
  return new Set(members.filter((m) => m.isPrivate && m.body.some((l) => FIELD_ASSIGN_RE.test(l))).map((m) => m.name));
}

/** 公开成员本体 + 一件私有函数调用闭包（一层——measure/render → layout） */
function bodyWithClosure(
  member: ComponentMember,
  members: readonly ComponentMember[],
  writers: ReadonlySet<string>,
): string[] {
  const out = [...member.body];
  for (const line of member.body) {
    for (const call of line.matchAll(/this\.([A-Za-z_$][\w$]*)\(/g)) {
      const name = call[1]!;
      if (!writers.has(name)) continue;
      const callee = members.find((m) => m.isPrivate && m.name === name);
      if (callee !== undefined) out.push(...callee.body);
    }
  }
  return out;
}

// —— 调用位级登记册（后端——落码后 32 位 = 拦下 14 + 延后 1 + 放行 8 + 重建路 9）——

type CallColumn = '拦下' | '延后' | '放行' | '重建路';

interface CallRegisterRow {
  /** 外层方法（册内键——册随重构陈化即红） */
  readonly enclosing: string;
  /** 组件改写位方法名 */
  readonly member: string;
  readonly column: CallColumn;
  readonly count: number;
}

const CALL_REGISTER: readonly CallRegisterRow[] = [
  // 拦下 14——applyFocusedEvent / syncReleasedStream / applyThinkingHead / completeMessageEndNow：
  // 记录在场期态①②③ / R80 隐藏位 / 活头 / 详情 / 收尾写入全部经守恒闸拦下
  { enclosing: 'applyFocusedEvent', member: 'enterWorking', column: '拦下', count: 2 },
  { enclosing: 'applyFocusedEvent', member: 'setStreamTailHidden', column: '拦下', count: 1 },
  { enclosing: 'applyFocusedEvent', member: 'enterRetry', column: '拦下', count: 1 },
  { enclosing: 'applyFocusedEvent', member: 'enterThinking', column: '拦下', count: 1 },
  { enclosing: 'applyFocusedEvent', member: 'setTool', column: '拦下', count: 2 },
  { enclosing: 'applyFocusedEvent', member: 'setDetailsText', column: '拦下', count: 1 },
  // 轨道 B 已放行面同步口（流式节拍律批②）：相位 / 块界清头 / R80 隐藏位统一经 syncReleasedStream 落位
  { enclosing: 'syncReleasedStream', member: 'enterThinking', column: '拦下', count: 1 },
  { enclosing: 'syncReleasedStream', member: 'setThinkingHeader', column: '拦下', count: 1 },
  { enclosing: 'syncReleasedStream', member: 'enterGenerating', column: '拦下', count: 1 },
  { enclosing: 'syncReleasedStream', member: 'setStreamTailHidden', column: '拦下', count: 1 },
  // 活头写口（流式节拍律批①轨道 A）：领沿与窗满冲出经私有写口 applyThinkingHead 落位
  { enclosing: 'applyThinkingHead', member: 'setThinkingHeader', column: '拦下', count: 1 },
  // assistant message_end 定稿换装单源（流式节拍律批②：队空直出与短收尾终拍共用）
  { enclosing: 'completeMessageEndNow', member: 'endStream', column: '拦下', count: 1 },
  // 延后 2——agent_end{aborted} 与 agent_end{completed}（经 completeAgentEndCompletedNow）的归闲推迟
  { enclosing: 'applyFocusedEvent', member: 'goIdle', column: '延后', count: 1 },
  { enclosing: 'completeAgentEndCompletedNow', member: 'goIdle', column: '延后', count: 1 },
  // 放行 8——终态④ 覆盖（≥⑤）、收态复原④、态⑤ 入态 / 供数（entry 同位入态拍 /
  // 对账 / done 采样取其一 / active→closing 迁移拍）
  { enclosing: 'applyFocusedEvent', member: 'enterError', column: '放行', count: 1 },
  { enclosing: 'applyCompactionEndMirror', member: 'enterError', column: '放行', count: 1 },
  { enclosing: 'applyCompactionEndMirror', member: 'setCompactionProgress', column: '放行', count: 1 },
  { enclosing: 'applyCompactionDone', member: 'setCompactionProgress', column: '放行', count: 1 },
  { enclosing: 'settleCompactionPresentation', member: 'enterError', column: '放行', count: 1 },
  { enclosing: 'enterCompactionPresentation', member: 'enterCompacting', column: '放行', count: 1 },
  { enclosing: 'enterCompactionPresentation', member: 'setCompactionProgress', column: '放行', count: 1 },
  { enclosing: 'reconcileCompaction', member: 'setCompactionProgress', column: '放行', count: 1 },
  // 重建路 9——onRepaint 重建 + 复原律（settle）重建态①/③ 与归闲
  { enclosing: 'onRepaint', member: 'goIdle', column: '重建路', count: 1 },
  { enclosing: 'onRepaint', member: 'enterWorking', column: '重建路', count: 2 },
  { enclosing: 'onRepaint', member: 'enterRetry', column: '重建路', count: 1 },
  { enclosing: 'settleCompactionPresentation', member: 'goIdle', column: '重建路', count: 1 },
  { enclosing: 'settleCompactionPresentation', member: 'enterWorking', column: '重建路', count: 2 },
  { enclosing: 'settleCompactionPresentation', member: 'setStreamTailHidden', column: '重建路', count: 1 },
  { enclosing: 'settleCompactionPresentation', member: 'enterRetry', column: '重建路', count: 1 },
];

/** 后端全部非测试源（枚举面 = `src/channels/tui/backend/`——改写位调用不限函数） */
function backendSources(): Array<{ file: string; text: string }> {
  const dir = new URL('.', import.meta.url);
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .sort()
    .map((name) => ({ file: name, text: readFileSync(new URL(name, dir), 'utf8') }));
}

/** 外层方法解析：自调用行上溯至最近的类级成员声明行（2 空格缩进） */
const TOP_DECL_RE = /^  (?:private |public |protected |static |async )*(?:get |set )?([A-Za-z_$][\w$]*)\s*[\(<]/;

function enclosingMemberOf(lines: readonly string[], callLineIdx: number): string {
  for (let i = callLineIdx; i >= 0; i--) {
    const match = TOP_DECL_RE.exec(lines[i]!);
    if (match !== null && !/^  (?:if|for|while|switch|catch|return)\b/.test(lines[i]!)) return match[1]!;
  }
  return '<unknown>';
}

interface CallSite {
  readonly file: string;
  readonly line: number;
  readonly enclosing: string;
  readonly member: string;
}

/** 后端源内全部改写位调用位（`this.taskLine.<改写位>(` 形） */
function collectCallSites(): CallSite[] {
  const rewriteAlt = REWRITE_MEMBERS.join('|');
  const callRe = new RegExp(`this\\.taskLine\\.(${rewriteAlt})\\(`);
  const sites: CallSite[] = [];
  for (const { file, text } of backendSources()) {
    const lines = stripComments(text).split('\n');
    lines.forEach((line, idx) => {
      for (const match of line.matchAll(new RegExp(callRe.source, 'g'))) {
        sites.push({ file, line: idx, enclosing: enclosingMemberOf(lines, idx), member: match[1]! });
      }
    });
  }
  return sites;
}

/** 守恒闸否定形（直接取 getter 或块内别名——`const holdsTaskLine = this.compactionHoldsTaskLine`） */
const GUARD_TOKEN_RE = /!this\.compactionHoldsTaskLine|!holdsTaskLine/;

/** 拦下 / 延后两栏的闸面判：调用行及上溯 8 行内须见守恒闸否定形 */
const GUARD_LOOKBACK = 8;

function guardedByConservationGate(lines: readonly string[], callLineIdx: number): boolean {
  for (let i = Math.max(0, callLineIdx - GUARD_LOOKBACK); i <= callLineIdx; i++) {
    if (GUARD_TOKEN_RE.test(lines[i]!)) return true;
  }
  return false;
}

describe('态⑤ 写位闭集锁（07 篇 L271 批注 ⑩(h)）', () => {
  describe('方法级——组件公开成员全集逐员归栏', () => {
    const members = splitComponentMembers();
    const publicNames = members.filter((m) => !m.isPrivate).map((m) => m.name);

    it('公开成员全集 == 登记册闭集（27——新增未归栏即红、册内键无成员亦红）', () => {
      expect([...publicNames].sort()).toEqual([...METHOD_REGISTER].sort());
      expect(publicNames).toHaveLength(27);
      // 六栏计数（闭集复算 25 → 27）
      expect(REWRITE_MEMBERS).toHaveLength(14);
      expect(CONFIG_MEMBERS).toHaveLength(3);
      expect(OBSERVE_MEMBERS).toHaveLength(6);
      expect(TICK_MEMBERS).toHaveLength(1);
      expect(PLACEMENT_MEMBERS).toHaveLength(2);
      expect(CALLBACK_MEMBERS).toHaveLength(1);
      // 栏间互斥（不重不漏）
      expect(
        new Set([
          ...REWRITE_MEMBERS,
          ...CONFIG_MEMBERS,
          ...OBSERVE_MEMBERS,
          ...TICK_MEMBERS,
          ...PLACEMENT_MEMBERS,
          ...CALLBACK_MEMBERS,
        ]).size,
      ).toBe(27);
    });

    it('归栏机械复核：含赋值者 ⊆ 改写位 ∪ 豁免表 6；改写位必含赋值', () => {
      const writers = privateWritersOf(members);
      const assignmentBearing: string[] = [];
      for (const member of members.filter((m) => !m.isPrivate)) {
        const body = bodyWithClosure(member, members, writers);
        if (body.some((line) => FIELD_ASSIGN_RE.test(line))) assignmentBearing.push(member.name);
      }
      // 含赋值者逐员核栏：改写位栏内或明示豁免
      for (const name of assignmentBearing) {
        expect(
          (REWRITE_MEMBERS as readonly string[]).includes(name) || EXEMPT_WRITERS.has(name),
          `公开成员 ${name} 含实例字段赋值但未归改写位 / 豁免表`,
        ).toBe(true);
      }
      // 豁免表 6 逐员豁免资格：配置 3 与 constructor 本体含赋值；measure/render 经
      // 私有闭包（layout）写 header 相位缓存两位
      const exemptionJustified = [...EXEMPT_WRITERS].every((name) => {
        const member = members.find((m) => !m.isPrivate && m.name === name);
        return (
          member !== undefined && bodyWithClosure(member, members, writers).some((line) => FIELD_ASSIGN_RE.test(line))
        );
      });
      expect(exemptionJustified, '豁免表存在无赋值成员（豁免失效——应回收进闭集）').toBe(true);
      // 改写位栏内者必含赋值（防误归他栏）
      for (const name of REWRITE_MEMBERS) {
        const member = members.find((m) => !m.isPrivate && m.name === name);
        expect(member, `改写位 ${name} 方法缺席`).toBeDefined();
        expect(
          member!.body.some((line) => FIELD_ASSIGN_RE.test(line)),
          `改写位 ${name} 本体零赋值`,
        ).toBe(true);
      }
      // 观测（除 measure——豁免表成员：经 layout 私有闭包写 header 相位缓存）/
      // 推帧 / 回调栏零赋值（只读 / 只通知——闭包后）
      for (const name of [
        ...OBSERVE_MEMBERS.filter((n) => !EXEMPT_WRITERS.has(n)),
        ...TICK_MEMBERS,
        ...CALLBACK_MEMBERS,
      ]) {
        const member = members.find((m) => !m.isPrivate && m.name === name);
        expect(member, `${name} 缺席`).toBeDefined();
        expect(
          bodyWithClosure(member!, members, writers).some((line) => FIELD_ASSIGN_RE.test(line)),
          `${name} 含赋值但仍归只读栏`,
        ).toBe(false);
      }
    });

    it('守恒守卫分栏：九个带 `compacting` 早退守卫、五个无守卫（放行面）', () => {
      const members = splitComponentMembers();
      const guardRe = /\(this\.state === 'compacting'[^)]*\)\s*return/;
      for (const name of GUARDED_REWRITE) {
        const member = members.find((m) => !m.isPrivate && m.name === name);
        expect(member, `${name} 缺席`).toBeDefined();
        expect(
          member!.body.some((line) => guardRe.test(line)),
          `改写位 ${name} 缺 compacting 早退守卫`,
        ).toBe(true);
      }
      for (const name of UNGUARDED_REWRITE) {
        const member = members.find((m) => !m.isPrivate && m.name === name);
        expect(member, `${name} 缺席`).toBeDefined();
        expect(
          member!.body.some((line) => guardRe.test(line)),
          `改写位 ${name} 不应带 compacting 早退守卫（放行面）`,
        ).toBe(false);
      }
      // 分栏合计 = 改写位 14
      expect(GUARDED_REWRITE.length + UNGUARDED_REWRITE.length).toBe(REWRITE_MEMBERS.length);
    });
  });

  describe('调用位级——后端全部改写位调用逐位入册（拦下 / 延后 / 放行 / 重建路）', () => {
    const sites = collectCallSites();

    it('调用位闭集：逐 (外层方法, 改写位) 桶与登记册精确一致（未入册直写即红、册内键无调用位亦红）', () => {
      const actual = new Map<string, number>();
      for (const site of sites) {
        const key = `${site.enclosing}|${site.member}`;
        actual.set(key, (actual.get(key) ?? 0) + 1);
      }
      const expected = new Map<string, number>();
      for (const row of CALL_REGISTER) {
        const key = `${row.enclosing}|${row.member}`;
        expected.set(key, (expected.get(key) ?? 0) + row.count);
      }
      expect([...actual.keys()].sort(), '存在未入册的改写位调用位').toEqual([...expected.keys()].sort());
      for (const [key, count] of expected) {
        expect(actual.get(key), `调用位计数不符：${key}`).toBe(count);
      }
      // 四栏合计（流式节拍律批②：33 = 14 + 2 + 8 + 9——completed / aborted 归闲分居两单源）
      const byColumn = (column: CallColumn): number =>
        CALL_REGISTER.filter((row) => row.column === column).reduce((sum, row) => sum + row.count, 0);
      expect(byColumn('拦下')).toBe(14);
      expect(byColumn('延后')).toBe(2);
      expect(byColumn('放行')).toBe(8);
      expect(byColumn('重建路')).toBe(9);
      expect(sites).toHaveLength(33);
    });

    it('拦截面锁：拦下 / 延后两栏逐位见守恒闸否定形，放行 / 重建路两栏零闸形', () => {
      const columnOf = (site: CallSite): CallColumn | undefined =>
        CALL_REGISTER.find((row) => row.enclosing === site.enclosing && row.member === site.member)?.column;
      for (const { file, text } of backendSources()) {
        const lines = stripComments(text).split('\n');
        for (const site of sites.filter((s) => s.file === file)) {
          const column = columnOf(site);
          expect(column, `调用位无栏：${site.enclosing}|${site.member}`).toBeDefined();
          const guarded = guardedByConservationGate(lines, site.line);
          if (column === '拦下' || column === '延后') {
            expect(guarded, `拦下/延后调用位未见守恒闸：${site.enclosing}|${site.member}（行 ${site.line + 1}）`).toBe(
              true,
            );
          } else {
            expect(guarded, `放行/重建路调用位误入闸内：${site.enclosing}|${site.member}（行 ${site.line + 1}）`).toBe(
              false,
            );
          }
        }
      }
      // 闸 token 总量与拦下/延后合计对账（防闸去一处而调用位恰好删一处的双重漂移）
      const lines = stripComments(backendSrc).split('\n');
      const bodyOf = (name: string): string => {
        const start = lines.findIndex((line) => new RegExp(`^  private ${name}\\(`).test(line));
        expect(start, `未找到方法 ${name}`).toBeGreaterThan(0);
        let end = lines.length;
        for (let i = start + 1; i < lines.length; i++) {
          if (/^  [A-Za-z_$]/.test(lines[i]!) || /^\}/.test(lines[i]!)) {
            end = i;
            break;
          }
        }
        return lines.slice(start, end).join('\n');
      };
      const gatedMethods = [
        'applyFocusedEvent',
        'syncReleasedStream',
        'applyThinkingHead',
        'completeMessageEndNow',
        'completeAgentEndCompletedNow',
      ];
      let directGuards = 0;
      let aliasGuards = 0;
      for (const name of gatedMethods) {
        const body = bodyOf(name);
        directGuards += (body.match(/!this\.compactionHoldsTaskLine/g) ?? []).length;
        aliasGuards += (body.match(/!holdsTaskLine\b/g) ?? []).length;
      }
      expect(directGuards + aliasGuards).toBeGreaterThanOrEqual(16); // 14 拦下 + 2 延后（含 syncReleasedStream 活头前置闸）
    });
  });

  describe('别名闭锁——后端对 taskLine 成员的引用形闭集', () => {
    /** 公开成员成员名闭集（27 − constructor = 26 个可引用名） */
    const REFERENCEABLE = new Set<string>([...METHOD_REGISTER].filter((name) => name !== 'constructor'));

    /** 引用形分类：改写位调用 / 观测读取 / 配置·推帧·落位调用 / 回调 / 构造 */
    function classify(name: string): 'rewrite' | 'observe' | 'config-tick-placement' | 'callback' {
      if ((REWRITE_MEMBERS as readonly string[]).includes(name)) return 'rewrite';
      if ((OBSERVE_MEMBERS as readonly string[]).includes(name)) return 'observe';
      if (name === 'onChange') return 'callback';
      return 'config-tick-placement'; // setTheme / setAnimations / setActivityIndicatorStyle / tick / render
    }

    it('引用形闭集：`this.taskLine` 仅「成员引用 + 一处构造」两形——零别名赋值 / 实参传递 / 解构', () => {
      let constructionCount = 0;
      const counts: Record<string, number> = {};
      for (const { file, text } of backendSources()) {
        const stripped = stripComments(text);
        for (const match of stripped.matchAll(/this\.taskLine\b/g)) {
          const after = stripped.slice(match.index! + 'this.taskLine'.length);
          if (/^\s*=\s*new TaskStatusLine\(/.test(after)) {
            constructionCount += 1;
            expect(file, '构造位只应出现在 tui-backend.ts').toBe('tui-backend.ts');
            continue;
          }
          const memberMatch = /^\s*\.\s*([A-Za-z_$][\w$]*)/.exec(after);
          expect(memberMatch, `非闭集引用形：${file}（${after.slice(0, 24)}…）`).not.toBeNull();
          const name = memberMatch![1]!;
          expect(REFERENCEABLE.has(name), `引用了册外成员：${name}`).toBe(true);
          counts[name] = (counts[name] ?? 0) + 1;
        }
      }
      expect(constructionCount).toBe(1);
      // 引用形总计 65（改写位调用 33 / 观测读取 26〔含 tick 与 onEnvelope 活头门控 taskState 及 Esc 排空后 isBusy 观测〕/ 配置·推帧·落位 5 / 回调 1）
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      expect(total).toBe(65);
      let rewrite = 0;
      let observe = 0;
      let other = 0;
      let callback = 0;
      for (const [name, count] of Object.entries(counts)) {
        const kind = classify(name);
        if (kind === 'rewrite') rewrite += count;
        else if (kind === 'observe') observe += count;
        else if (kind === 'callback') callback += count;
        else other += count;
      }
      expect({ rewrite, observe, other, callback }).toEqual({ rewrite: 33, observe: 26, other: 5, callback: 1 });
      // 逐员关键读数（漂移先在此定位）
      expect(counts['taskState']).toBe(11);
      expect(counts['isBusy']).toBe(10);
      expect(counts['setCompactionProgress']).toBe(4);
      expect(counts['enterWorking']).toBe(6);
      expect(counts['errorReason']).toBe(1);
      expect(counts['frame']).toBeUndefined();
      expect(counts['measure']).toBe(1);
      expect(counts['render']).toBe(1);
    });

    it('持有面闭集：成员声明一处、构造一处——非测试面零其他持有', () => {
      const declarationRe = /private readonly taskLine: TaskStatusLine;/;
      expect(declarationRe.test(backendSrc)).toBe(true);
      // 枚举面（backend 非测试源）内声明与构造各恰一处
      let declarations = 0;
      let constructions = 0;
      for (const { text } of backendSources()) {
        const stripped = stripComments(text);
        declarations += (stripped.match(/private readonly taskLine: TaskStatusLine;/g) ?? []).length;
        constructions += (stripped.match(/new TaskStatusLine\(/g) ?? []).length;
      }
      expect(declarations).toBe(1);
      expect(constructions).toBe(1);
    });
  });
});
