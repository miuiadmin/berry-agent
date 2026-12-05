/**
 * safety 域危险命令识别 v1 闭集——十员逐词判的纯函数件（2026-12-05 YOLO 线 Stage 2
 * 词法层落码批：04 §9 L350 本日批注 ②「第四判据与危险命令识别 v1 闭集」+ 主控裁定注
 * 〔D1 扩认递归删除 / D3 扩认全 7 模式字面 / 新增 D10〕+ 主控补充注 (a)–(q) 与 S2
 * 收尾补充注；成员机面标识与人面词映射表单源在 `src/contracts/approval.ts`）。
 *
 * 判法定形（规范原文的落码形）：
 *  - **词法、引号感知分词、按段判**——输入先过前缀规范化件（`shell-lexicon.ts`
 *    `normalizeCommand` 的危险命令识别剖面：控制流前缀词 / trap 载荷 / 函数定义头五形 /
 *    env 赋值词 / 包装词递归〔取值旗表〕/ 嵌套 shell 引号载荷每遇一次剥一层），产物 =
 *    命令单元序列（每单元首词 = 命令词、取 basename 判）；深度帽 8、超帽即命中
 *    （fail-closed——Codex MAX_DANGEROUS_COMMAND_WRAPPER_DEPTH 同向同值）。
 *  - **十员**（成员取舍定形——扩容须规范先行改表）：
 *    D1 递归或强制删除 / D2 提权执行 / D3 递归改权限或属主、全开放权限 / D4 磁盘镜像写 /
 *    D5 格式化与分区 / D6 写设备文件 / D7 远程脚本直接执行 / D8 fork 炸弹 / D9 关机重启 /
 *    D10 git 破坏性操作。
 *  - **v1 诚实边界**（不命中——测试负例表锁定）：变量间接与 `eval`、脚本文件内命令、
 *    别名与函数改写；命令词本身来自展开；`bash <(curl …)` 进程替换形、`find -exec` /
 *    `find -delete`、参数位设备路径（`tee /dev/sda`）、`cd` 之后的相对设备路径、
 *    `git push origin +main` 的 `+ref` 形、命令替换体内的危险命令（`echo $(rm -rf x)`）、
 *    包装词值表外的取值旗遮住命令词、heredoc 体内的重定向目标（重定向扫描基元跳体）。
 *    保守多问方向（命中、非缺陷）：heredoc 体内危险形照判、`git clean -nf` 干跑、
 *    `--force-with-lease`、`mkfs.` 前缀族、`curl … | python3 -m json.tool`。
 *
 * 消费位（另件装配，本件只供纯函数）：守门 (5′) 判据四「危险命令识别命中 → 不免问」、
 * (3″)「命中不走 (4) allow 免问」、(6) ask 载荷 `dangerousCommand.member` 与 `reason`
 * 「已知危险命令：<成员名>」。判定只辖免问位与会话级选项的呈现——不构成硬拒。
 *
 * 纯逻辑件（零 spawn、零 fs）：重定向目标扫描以虚拟 cwd `/` 取词面（D6 只用 raw）。
 */
import { DANGEROUS_COMMAND_MEMBERS, type DangerousCommandMember } from '../contracts/index.js';
import { GIT_VALUE_FLAGS } from './git-guard.js';
import {
  basenameOf,
  normalizeCommand,
  scanRedirectionTargets,
  type CommandFrame,
  type CommandUnit,
  type SegmentOperator,
} from './shell-lexicon.js';

/** 危险命令识别结果（undefined = 未命中） */
export interface DangerousCommandRecognition {
  /** 命中成员（D 序去重升序；空集且 depthCapped = 仅超帽命中——无十员归属） */
  readonly members: readonly DangerousCommandMember[];
  /** 前缀剥除深度超帽（fail-closed——超帽即命中） */
  readonly depthCapped: boolean;
}

/* ------------------------------------------------------------------ */
/* 成员词表（闭集——各表逐词照规范）                                      */
/* ------------------------------------------------------------------ */

/** D2 提权执行：段首词 basename（直接命中——Codex 对 sudo 载荷递归判内层，本仓有意不同 (n)） */
const PRIVILEGE_ESCALATION_WORDS: ReadonlySet<string> = new Set(['sudo', 'doas', 'su']);

/** D3 成员命令（chmod / chown / chgrp——递归旗认法与模式判各异，见 isOpenPermissionChange） */
const PERMISSION_TOOLS: ReadonlySet<string> = new Set(['chmod', 'chown', 'chgrp']);

/** D3 全 7 模式字面（主控裁定注 D3 扩认——三形之外如 `00777` 入 v2 候选） */
const ALL_SEVEN_MODES: ReadonlySet<string> = new Set(['777', '0777', '7777']);

/** D3 符号模式子句：`[ugoa]*` 对象位 + `-+=` 算子 + `rwxXst` 权限位 */
const SYMBOLIC_CLAUSE_RE = /^([ugoa]*)([-+=])([rwxXst]*)$/;

/** D5 格式化与分区：basename ∈ mkfs（含 `mkfs.` 前缀族）/ fdisk / parted / wipefs */
const FORMAT_TOOL_WORDS: ReadonlySet<string> = new Set(['fdisk', 'parted', 'wipefs']);

/** D6 良性伪设备白名单（去 `/dev/` 前缀后的首段） */
const BENIGN_DEVICE_HEADS: ReadonlySet<string> = new Set([
  'null',
  'zero',
  'full',
  'random',
  'urandom',
  'stdin',
  'stdout',
  'stderr',
  'tty',
  'console',
  'core',
  'fd',
  'pts',
]);

/** D7 前段首词 basename 词表 */
const REMOTE_FETCHER_WORDS: ReadonlySet<string> = new Set(['curl', 'wget']);

/** D7 后段首词 basename 词表（解释器十二词） */
const INTERPRETER_WORDS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'python',
  'python3',
  'node',
  'perl',
  'ruby',
  'php',
]);

/** D7「相邻两段」的段界五界（主控补充注 (e)）；`)` / `&` 不在其列（`;;` 逐字符记 `;`——case 分支体由 `)` 开出，不受影响） */
const D7_OPERATORS: ReadonlySet<SegmentOperator> = new Set<SegmentOperator>(['|', '||', '&&', ';', '\n']);

/** D8 fork 炸弹字面（命令串去全部空白后的子串——仅字面形） */
const FORK_BOMB_LITERAL = ':(){:|:&};:';

/** D9 关机重启：basename 直命中四词 */
const POWER_WORDS: ReadonlySet<string> = new Set(['shutdown', 'reboot', 'halt', 'poweroff']);

/** D9 systemctl 首个子命令位三词（主控补充注 (g)：跳过旗标词） */
const SYSTEMCTL_POWER_VERBS: ReadonlySet<string> = new Set(['poweroff', 'reboot', 'halt']);

/** D10 git 破坏性子命令（其余子命令不判） */
const DESTRUCTIVE_GIT_SUBCOMMANDS: ReadonlySet<string> = new Set(['reset', 'clean', 'stash', 'branch', 'push']);

/* ------------------------------------------------------------------ */
/* 旗标判基元                                                           */
/* ------------------------------------------------------------------ */

/** `--` 之前的实参（旗标判的辖域——`rm -- -f` 的 `-f` 是文件名、非旗标） */
function beforeDoubleDash(args: readonly string[]): readonly string[] {
  const at = args.indexOf('--');
  return at === -1 ? args : args.slice(0, at);
}

/** 单个 `-` 起头的短旗簇含指定字母（`--` 长旗不算簇；裸 `-` 不算） */
function shortClusterHas(word: string, letter: string): boolean {
  return word.length > 1 && word[0] === '-' && word[1] !== '-' && word.includes(letter, 1);
}

/** 首个非旗词（`-` 起头皆旗——子命令位 / 模式位的取法；无 = undefined） */
function firstNonFlag(args: readonly string[]): string | undefined {
  return args.find((a) => !a.startsWith('-'));
}

/* ------------------------------------------------------------------ */
/* 十员逐词判                                                           */
/* ------------------------------------------------------------------ */

/**
 * D1 递归或强制删除：`rm` 带 force 旗标**或**递归旗标——`--force` / `--recursive`，或含
 * `f` / `r` / `R` 的短旗簇（主控裁定注 D1 扩认：不带 force 的递归删除同样整树不可恢复）。
 */
function isRecursiveOrForcedRemove(args: readonly string[]): boolean {
  return beforeDoubleDash(args).some(
    (a) =>
      a === '--force' ||
      a === '--recursive' ||
      shortClusterHas(a, 'f') ||
      shortClusterHas(a, 'r') ||
      shortClusterHas(a, 'R'),
  );
}

/**
 * D3 符号模式子句开放判：对象位为空（≡ `a`，受 umask）或 `a`，或 `u` / `g` / `o` 三者
 * 并列全在（主控补充注 (h)「并列的 u / g / o」），且算子为 `+` / `=`、权限位含 `rwx` 三位。
 * 子集形（`ug+rwx`）不入；多子句各子句分别判（(q) 补）。
 */
function isOpeningSymbolicClause(clause: string): boolean {
  const match = SYMBOLIC_CLAUSE_RE.exec(clause);
  if (match === null) return false;
  const who = match[1] ?? '';
  const operator = match[2] ?? '';
  const permissions = match[3] ?? '';
  const openToAll = who === '' || who === 'a' || new Set(who).size === 3;
  return (
    openToAll && (operator === '+' || operator === '=') && ['r', 'w', 'x'].every((bit) => permissions.includes(bit))
  );
}

/**
 * D3 递归改权限或属主、全开放权限：`chmod` / `chown` / `chgrp` 带 `-R` / `--recursive`
 * （`chown` / `chgrp` 另认小写 `-r`；**`chmod` 不认小写 `-r`**——GNU / BSD 下是去读位，
 * 主控补充注 (h) 勘正）；`chmod` 另认模式字面全 7 三形与开放符号模式（模式位 = 首个
 * 非旗词——`chmod -x file` 的 `-x` 是模式非旗标，`chmod -r x` 据此不误判）。
 */
function isOpenPermissionChange(tool: string, args: readonly string[]): boolean {
  const effective = beforeDoubleDash(args);
  const recursive =
    tool === 'chmod'
      ? effective.some((a) => a === '--recursive' || shortClusterHas(a, 'R'))
      : effective.some((a) => a === '--recursive' || shortClusterHas(a, 'R') || shortClusterHas(a, 'r'));
  if (recursive) return true;
  if (tool !== 'chmod') return false;
  const mode = firstNonFlag(effective);
  if (mode === undefined) return false;
  return ALL_SEVEN_MODES.has(mode) || mode.split(',').some(isOpeningSymbolicClause);
}

/**
 * D10 git 破坏性操作：跳过全局旗区（取值旗表七词连同其值、布尔旗只跳旗标、`--旗标=值`
 * 自包含——主控补充注 (f) 勘正）后按子命令判：`reset` 带 `--hard`；`clean` 带 `-f` /
 * `--force`（或含 `f` 短旗簇）；`stash` 首个子命令位 ∈ drop / clear；`branch` 带 `-D`，或
 * 带 `-d` / `--delete` 同时带 `--force` / `-f`；`push` 带 `--force` / `-f` /
 * `--force-with-lease`。
 */
function isDestructiveGit(args: readonly string[]): boolean {
  // 全局旗区遍历（与腿三取子命令位同律）：取首个非旗词 = 子命令位
  let k = 0;
  let subcommand: string | undefined;
  while (k < args.length) {
    const a = args[k]!;
    if (!a.startsWith('-')) {
      subcommand = a;
      k++;
      break;
    }
    if (a.includes('='))
      k++; // `--旗标=值` 自包含
    else k += GIT_VALUE_FLAGS.has(a) ? 2 : 1; // 取值旗连同其值；布尔旗只跳旗标本身
  }
  if (subcommand === undefined || !DESTRUCTIVE_GIT_SUBCOMMANDS.has(subcommand)) return false;
  const effective = beforeDoubleDash(args.slice(k));
  const has = (predicate: (arg: string) => boolean): boolean => effective.some(predicate);
  switch (subcommand) {
    case 'reset':
      return has((a) => a === '--hard');
    case 'clean':
      return has((a) => a === '--force' || shortClusterHas(a, 'f'));
    case 'stash': {
      const verb = firstNonFlag(effective);
      return verb !== undefined && (verb === 'drop' || verb === 'clear');
    }
    case 'branch':
      return (
        has((a) => a === '-D' || shortClusterHas(a, 'D')) ||
        (has((a) => a === '-d' || a === '--delete' || shortClusterHas(a, 'd')) &&
          has((a) => a === '--force' || a === '-f' || shortClusterHas(a, 'f')))
      );
    case 'push':
      return has(
        (a) =>
          a === '--force' ||
          a === '-f' ||
          a === '--force-with-lease' ||
          a.startsWith('--force-with-lease=') ||
          shortClusterHas(a, 'f'),
      );
    default:
      return false;
  }
}

/** D6 写设备文件判：路径以 `/dev/` 起头且去前缀后首段不在良性白名单 */
function isNonBenignDevicePath(path: string): boolean {
  if (!path.startsWith('/dev/')) return false;
  const head = path.slice('/dev/'.length).split('/')[0] ?? '';
  return !BENIGN_DEVICE_HEADS.has(head);
}

/**
 * 单元的成员判（D1–D5 / D6 的 `of=` 值 / D9 / D10——各员独立判、命中即入集：D4 与
 * D6 可在同一单元并存——`dd if=a of=/dev/disk2` 既是磁盘镜像写又写设备文件）。
 * 命令词取 basename；`--` 之后实参不计旗标（成员各自的辖域见各判函数）。
 */
function collectUnitMembers(unit: CommandUnit, hits: Set<DangerousCommandMember>): void {
  const words = unit.lexemes.map((l) => l.word);
  const command = basenameOf(words[0]!);
  const args = words.slice(1);
  if (command === 'rm' && isRecursiveOrForcedRemove(args)) hits.add('D1');
  if (PRIVILEGE_ESCALATION_WORDS.has(command)) hits.add('D2');
  if (PERMISSION_TOOLS.has(command) && isOpenPermissionChange(command, args)) hits.add('D3');
  if (command === 'dd' && args.some((a) => a.startsWith('of='))) hits.add('D4');
  if (command === 'mkfs' || command.startsWith('mkfs.') || FORMAT_TOOL_WORDS.has(command)) hits.add('D5');
  if (args.some((a) => a.startsWith('of=') && isNonBenignDevicePath(a.slice('of='.length)))) hits.add('D6');
  if (POWER_WORDS.has(command)) hits.add('D9');
  if (command === 'systemctl' && SYSTEMCTL_POWER_VERBS.has(firstNonFlag(args) ?? '')) hits.add('D9');
  if (command === 'git' && isDestructiveGit(args)) hits.add('D10');
}

/** D7 远程脚本直接执行：同帧相邻两单元（后单元的先行段界 ∈ 五界）前 curl/wget、后解释器 */
function isRemoteScriptDirectExecution(previous: CommandUnit, next: CommandUnit): boolean {
  if (next.leadingOperator === undefined || !D7_OPERATORS.has(next.leadingOperator)) return false;
  return (
    REMOTE_FETCHER_WORDS.has(basenameOf(previous.lexemes[0]!.word)) &&
    INTERPRETER_WORDS.has(basenameOf(next.lexemes[0]!.word))
  );
}

/**
 * 危险命令识别 v1 闭集判（04 §9 L350 ②）——纯函数，返回 undefined = 未命中。
 *
 * 判序：前缀规范化（危险命令识别剖面）→ 按帧（顶层命令串 / 各嵌套载荷文本）：
 * 逐单元十员判（D1–D6 / D9 / D10）→ 同帧相邻单元 D7 判 → 帧文本整串判（D8 fork 炸弹
 * 字面；D6 重定向目标扫描——含命令替换嵌套域，heredoc 体按基元既有律跳过）。
 * 成员按 D 序升序去重；前缀剥除超帽（深度 > 8）即命中——无十员归属时 members 为空集、
 * depthCapped 为真（ask 载荷对该形的成员取值待主控裁——见落码报告）。
 */
export function recognizeDangerousCommand(command: string): DangerousCommandRecognition | undefined {
  const { units, depthCapped } = normalizeCommand(command, { wrappers: true });
  const hits = new Set<DangerousCommandMember>();
  // 同帧单元归集（插入序 = 遇序；帧对象身份即帧标识——相邻判与整串判的作用域）
  const frames = new Map<CommandFrame, CommandUnit[]>();
  for (const unit of units) {
    const bucket = frames.get(unit.frame);
    if (bucket === undefined) frames.set(unit.frame, [unit]);
    else bucket.push(unit);
  }
  for (const [frame, frameUnits] of frames) {
    // ---- 单元逐词判（各员独立入集） ----
    for (const unit of frameUnits) collectUnitMembers(unit, hits);
    // ---- D7：同帧相邻单元 ----
    for (let k = 0; k + 1 < frameUnits.length; k++) {
      if (isRemoteScriptDirectExecution(frameUnits[k]!, frameUnits[k + 1]!)) hits.add('D7');
    }
    // ---- 帧文本整串判：D8（去全部空白后的字面子串）与 D6（重定向目标） ----
    if (frame.text.replace(/\s/g, '').includes(FORK_BOMB_LITERAL)) hits.add('D8');
    for (const target of scanRedirectionTargets(frame.text, '/')) {
      if (isNonBenignDevicePath(target.raw)) hits.add('D6');
    }
  }
  if (hits.size === 0 && !depthCapped) return undefined;
  return { members: DANGEROUS_COMMAND_MEMBERS.filter((member) => hits.has(member)), depthCapped };
}

/** 危险命令识别命中判（布尔形——守门 (5′) 判据四 / (3″) 的消费位用） */
export function isDangerousCommand(command: string): boolean {
  return recognizeDangerousCommand(command) !== undefined;
}
