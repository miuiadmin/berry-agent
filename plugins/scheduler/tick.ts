/**
 * /tick 命令处理器（04 §12 六动词：add|list|rm|run|enable|disable）。
 *
 * 本件是纯程序面：引号感知 argv（03 §2.2 CommandArgs.argv 同律切分产物——
 * 切分归通道核，本件收词数组）→ 守卫/执行 → **人读文本**返回；通道呈现与
 * /tick 注册（channels CommandRegistry）归 host 装配批接线——scheduler
 * 模块不依赖 channels（02 §4.1 边表纪律）。
 *
 * 错误面：用法错与 BaseError（SCHEDULER_* 族）一律折文本返回（命令道不抛
 * ——用户面呈现）；/tick run = manual 道（引擎不走闸不受帽）。
 */
import { BaseError, parseCommandArgs } from '../../src/contracts/index.js';
import type { RunOutcome, TriggerKind } from './types.js';
import { formatSchedule } from './schedule.js';
import type { SchedulerEngine } from './engine.js';
import type { SchedulerService } from './service.js';

/** 处理器依赖（装配批注入） */
export interface TickCommandDeps {
  service: SchedulerService;
  engine: SchedulerEngine;
  /** clock 道（--tick 子进程回流编舞）/ manual 道（用户 /tick run）选源——缺省 manual */
  defaultTrigger?: TriggerKind;
}

/** 用法文案（用法错返回面——自包含） */
export const TICK_USAGE = `用法：
  /tick add <名> <schedule 串> <prompt 全文> [--cwd <绝对径>] [--enable]
  /tick list
  /tick rm <名>
  /tick run <名>
  /tick enable <名>
  /tick disable <名>
schedule 串形：every:<n>[s|m|h] / once@+<n>[s|m|h] / once@<ISO> / daily@HH:MM / weekly@<days>@HH:MM
（add 默认建行停用——「存在 ≠ 启用」，enable 显式开跑）`;

/**
 * /tick 处理入口（argv = 引号感知词切分产物；raw 可选——提供非空原始串时 add 优先剥子动词
 * 后走严格切词以激活 unclosed-quote；错误折文本不抛）。
 */
export async function runTickCommand(argv: readonly string[], deps: TickCommandDeps, raw?: string): Promise<string> {
  try {
    return await dispatchTick(argv, deps, raw);
  } catch (err) {
    if (err instanceof BaseError) return `✗ ${err.code}：${err.message}`;
    return `✗ 意外错误：${err instanceof Error ? err.message : String(err)}`;
  }
}

/** 分派体（守卫与动词编舞——throw 面由 runTickCommand 统一折文本） */
async function dispatchTick(argv: readonly string[], deps: TickCommandDeps, raw?: string): Promise<string> {
  const verb = argv[0] ?? '';
  switch (verb) {
    case 'add':
      return tickAdd(argv.slice(1), deps, raw);
    case 'list':
      return tickList(deps);
    case 'rm': {
      const name = requireName(argv.slice(1), 'rm');
      // 内置 goal 挂钟行拒删守卫在 service.removeJob 单点（CLI 面同律共享）
      // ——本面只收 BaseError 折文本（SCHEDULER_JOB_INVALID 文案指路
      // /goal abandon 用户正道——03 §10.5 第十一轮收官呈拍批定形①，旧「让
      // 模型放弃」指路句随批翻档；终态分工 complete=停用保留 /
      // abandon=移除摘钟）
      deps.service.removeJob(name);
      return `✓ 已删除任务 ${name}`;
    }
    case 'run': {
      const name = requireName(argv.slice(1), 'run');
      const outcome = await deps.engine.fireNow(name, deps.defaultTrigger === 'cron' ? 'cron' : 'manual');
      return `□ 任务 ${name} 结束：${describeOutcome(outcome)}`;
    }
    case 'enable':
    case 'disable': {
      const name = requireName(argv.slice(1), verb);
      deps.service.setJobEnabled(name, verb === 'enable');
      // 启停即戳引擎重排下一醒（engine.poke JSDoc 意图兑现——「enable 后外部
      // 戳一下」）：不戳则旧轮询定时钉死，disable 形空等已摘排行的到期拍、
      // enable 形新排刻须等旧拍（最长 MAX_POLL_MS 60s belt）才醒。行翻转在
      // 前、戳在后（poke 重排重读 earliestNextFire——须读到翻转后的行态）；
      // 引擎未起跑时 poke 自守 running 位 no-op（诊断/测试装载直呼无害）。
      deps.engine.poke();
      return `✓ 任务 ${name} 已${verb === 'enable' ? '启用' : '停用（行留史）'}`;
    }
    case '':
    case 'help':
      return TICK_USAGE;
    default:
      return `✗ 未知动词「${verb}」（六动词之一）\n${TICK_USAGE}`;
  }
}

/**
 * nextFireAt 呈现（本地时刻——十六役补扫 N29）：存储/比较一律 ISO UTC
 * （schedule.ts 语义钉③），而 daily/weekly 排刻语义是本地时区——原始 UTC
 * 串直出令「9 点的任务显示 1 点」，本地语义与呈现口径割裂、用户须心算
 * 时区才能对表。渲染为本地时刻并标注；排刻行为本身不变（纯呈现面）。
 */
function renderFireAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso; // 坏值防御——原样呈现
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}（本地）`;
}

/**
 * 从原始实参串剥去首个子动词词（R68 D-4）：按前导空白 + 首词（未在引号内的空白
 * 为止）+ 后续空白安全切片，保留余串中的原始引号形态供 `parseCommandArgs` 严格切词；
 * 若首词自身携带未闭合引号则原样返还，让 `parseCommandArgs` 命中 `unclosed-quote`。
 */
function stripLeadingVerb(raw: string): string {
  const trimmedStart = raw.replace(/^[ \t]+/, '');
  let quote: '"' | "'" | null = null;
  let i = 0;
  while (i < trimmedStart.length) {
    const ch = trimmedStart[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ' ' || ch === '\t') {
      break;
    }
    i++;
  }
  if (quote !== null) return trimmedStart;
  return trimmedStart.slice(i).replace(/^[ \t]+/, '');
}

/** add 动词：位参 name/schedule/prompt + 可选 --cwd/--enable（R68 共享分词器接入，优先消费 raw） */
function tickAdd(rest: readonly string[], deps: TickCommandDeps, raw?: string): string {
  const argsInput = raw !== undefined && raw.trim() !== '' ? stripLeadingVerb(raw) : rest;
  const parsed = parseCommandArgs(argsInput, { value: ['cwd'], switches: ['enable'] });
  if (!parsed.ok) {
    if (parsed.kind === 'missing-value') {
      throw new BaseError('SCHEDULER_JOB_INVALID', '--cwd 须带绝对路径值');
    }
    throw new BaseError('SCHEDULER_JOB_INVALID', parsed.message);
  }
  const positional = parsed.args.positionals;
  const cwd = parsed.args.values.cwd;
  const enable = parsed.args.switches.has('enable');
  const name = positional[0];
  const schedule = positional[1];
  const promptWords = positional.slice(2);
  if (!name || !schedule || promptWords.length === 0) {
    throw new BaseError(
      'SCHEDULER_JOB_INVALID',
      'add 须带三段位参：<名> <schedule 串> <prompt 全文>（prompt 含空格请整体引号）',
    );
  }
  const row = deps.service.addJob({
    name,
    schedule,
    prompt: promptWords.join(' '),
    cwd: cwd ?? null,
    enabled: enable,
  });
  // 建行即启用一步形戳引擎重排下一醒（与上文 enable/disable 动词同族——add
  // --enable 即「建行 + enable」合步，启停面既接的即接语义在建行道不缺位）：
  // 不戳则引擎 pending 轮询定时钉死旧拍，亚分钟级 schedule 首醒最长拖
  // MAX_POLL_MS 60s belt。建行在前、戳在后（poke 重排重读 earliestNextFire
  // ——须读到新行）；停用建行（nextFireAt 空——无排刻）不戳；addJob 抛错
  // （守卫拒——行未建）由 runTickCommand 折文本，本位零到达不戳。
  if (row.nextFireAt !== null) deps.engine.poke();
  const next = row.nextFireAt ? `下次到点 ${renderFireAt(row.nextFireAt)}` : '停用态（enable 后排刻）';
  return `✓ 已建任务 ${row.name}（${formatSchedule(row.schedule)}）——${next}`;
}

/** list 动词：全行人读表（名序；结局短描一列） */
function tickList(deps: TickCommandDeps): string {
  const rows = deps.service.listJobs();
  if (rows.length === 0) return '（无任务——/tick add 建第一个）';
  const lines: string[] = [];
  for (const row of rows) {
    const state = row.enabled ? '启用' : '停用';
    const next = row.nextFireAt ? renderFireAt(row.nextFireAt) : '—';
    const last = row.lastOutcome ? describeOutcome(row.lastOutcome) : '从未触发';
    const tags = [row.builtin ? '内置' : null].filter(Boolean).join('');
    lines.push(
      `${row.enabled ? '●' : '○'} ${row.name}${tags ? `（${tags}）` : ''} [${state}] ${formatSchedule(row.schedule)}｜下次 ${next}｜上局 ${last}`,
    );
  }
  return lines.join('\n');
}

/** 名位参提取（动词级守卫——缺席抛用法错） */
function requireName(rest: readonly string[], verb: string): string {
  const name = rest[0];
  if (!name || name.startsWith('--')) {
    throw new BaseError('SCHEDULER_JOB_INVALID', `/${verb === 'rm' ? 'tick rm' : 'tick ' + verb} 须带任务名位参`);
  }
  return name;
}

/** 结局短描（list 与 run 收场共用渲染） */
export function describeOutcome(outcome: RunOutcome): string {
  const head = `${outcome.trigger} 道 ${outcome.reason}`;
  const detail =
    outcome.gate !== undefined
      ? `（闸 ${outcome.gate}${outcome.error ? '：' + outcome.error : ''}）`
      : outcome.exitCode !== undefined
        ? `（退出码 ${outcome.exitCode}）`
        : outcome.error
          ? `（${outcome.error}）`
          : '';
  const preview = outcome.finalTextPreview ? `｜末文「${outcome.finalTextPreview}」` : '';
  return `${head}${detail}${preview}`;
}
