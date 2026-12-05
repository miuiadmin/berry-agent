/**
 * safety 域 git-guard 判定纯函数件——腿一（`.git` 重定向目标扫描）与腿三
 * （`git push` 外推截获）的词干判（2026-12-05 YOLO 线 Stage 2 词法层落码批：
 * 自 exec 件 git-guard 下沉。04 §9 L350 本日批注 ④「§8 腿一与腿三的判定上提
 * 到守门评估序新序位 (3′)——判定纯函数与其词法基元下沉 safety 域纯函数件，
 * exec 件自 safety 公开面回引」的兑现件；腿二分类与 worktree 探测留 exec）。
 *
 * 下沉纪律：下沉笔内两判定函数体与下沉前 exec 件内联实现**逐字一致**（对拍锁见
 * `plugins/exec/git-guard.test.ts` 全量照绿 + `shell-lexicon.test.ts` 对拍表）；
 * (q)「前缀词表同施于 (3′)」的判定输入翻档随后笔落、带修前红锁（见 isGitPushAttempt
 * 注记末段）。
 *
 * 纯逻辑件（零 spawn、零 fs 读写——canonicalPath 只做路径归一判）。
 */
import { canonicalPath } from './roots.js';
import {
  isEnvAssignmentWord,
  normalizeSegmentText,
  scanRedirectionTargets,
  segmentScan,
  type NormalizeOptions,
} from './shell-lexicon.js';

/**
 * 腿一 / 腿三判定的前缀规范化剖面（04 §9 L350 主控补充注 (q)「(a) 的前缀词剥除与 (o)
 * 同样作用于腿一 / 腿三」）：只剥控制流前缀词 / trap 载荷 / 函数定义头 / env 赋值词；
 * 包装词与嵌套 shell 不在 (q) 射程（04 §8 腿三「shell 包装形不覆盖」维持）。
 */
const LEG_NORMALIZE_PROFILE: NormalizeOptions = { wrappers: false };

/* ------------------------------------------------------------------ */
/* 腿一判定：.git 违例收集                                               */
/* ------------------------------------------------------------------ */

/**
 * 路径 `/` 分段中恰有 `.git` 组件（`.gitignore`/`.github`/`x.git` 不误伤；
 * 裸相对形 `.git` 同命中）。词面判——`$X/.git/config` 形字面命中即真。
 */
export function pathHasGitComponent(p: string): boolean {
  return p.split(/[\\/]/).includes('.git');
}

/**
 * 腿一判定：命令的全部重定向目标中落在 .git 树内者（返回违例词面清单）。
 * 两重判：虚拟 cwd 词法解析判（resolved 词面组件判——path.resolve 归一
 * `..`（`.git/../out.txt` 逸出形正确放过）、`cd .git && > config` 漂移形、
 * `$X/.git/config` 字面拼接形命中）+ canonical 判（最近存在祖先符号链解
 * 析——macOS 大小写不敏感归一；解析失败静默降级词法判，不虚构路径）。
 */
export function findGitRedirectViolations(command: string, cwd: string): readonly string[] {
  const hits: string[] = [];
  for (const target of scanRedirectionTargets(command, cwd)) {
    if (pathHasGitComponent(target.resolved)) {
      hits.push(target.raw);
      continue;
    }
    try {
      if (pathHasGitComponent(canonicalPath(target.resolved))) hits.push(target.raw);
    } catch {
      // canonical 化失败（病理形态）——词法判已过，不虚构
    }
  }
  return hits;
}

/* ------------------------------------------------------------------ */
/* 腿三：git push 外推截获                                              */
/* ------------------------------------------------------------------ */

/**
 * git 全局取值旗闭集（各消耗一参——`-C <path>`/`-c <k=v>` 等；04 §8 腿三定形注）。
 * 危险命令识别 D10 的全局旗区跳过同表单源（04 §9 L350 主控补充注 (f) 勘正「同腿三
 * 取值旗表七词连同其值」）。
 */
export const GIT_VALUE_FLAGS: ReadonlySet<string> = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--exec-path',
  '--super-prefix',
]);

/**
 * 展开残渣位置探测（腿三保守命中辅助）：text[from..upto) 内存在未引号
 * （或双引号内——展开生效）`$`/反引号即真。单引号段是字面量不计（不展开）；
 * 未闭合单引号 = 余程皆字面量。语义与 segmentScan 的段内展开旗同源。
 */
function expansionResidueBetween(text: string, from: number, upto: number): boolean {
  const n = Math.min(upto, text.length);
  let i = Math.max(0, from);
  while (i < n) {
    const ch = text[i]!;
    if (ch === "'") {
      // 单引号段整段跳过（闭合缺席 = 余程字面量）
      const close = text.indexOf("'", i + 1);
      if (close === -1) return false;
      i = close + 1;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n && text[i] !== '"') {
        const c = text[i]!;
        if (c === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        if (c === '$' || c === '`') return true; // 双引号内展开生效
        i++;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' || ch === '`') return true;
    i++;
  }
  return false;
}

/**
 * git push 外推截获判（04 §8 腿三——「git push 恒走危险闸」（04 §6 预设条）
 * 的 bash 面执法兑现；呈拍落定批落码）。
 *
 * 段切分同腿二规则（分段独立判——`git status && git push` 的 push 段独立
 * 命中）；每段：剥段首 env 赋值词 → 首词 basename = `git` → 全局旗区遍历
 * （取值旗各消耗一参、`--flag=value` 自包含、其余 `-` 词首旗跳过）取**子
 * 命令位** = `push` 即命中。
 *
 * 覆盖：`git push` 主形 / `git -C sub push` / `git -c k=v push` /
 * `git --git-dir=.git push` / `GIT_DIR=x git push` env 前缀形。
 * 不误伤：`git commit -m push`（`-m` 属子命令级旗——子命令位先判得
 * `commit`）、只读动词。
 *
 * 命令替换保守残渣判（2026-09-21 第十三役 mechanism-parts#1 补）：token 化
 * 把替换域拆散（`$(echo push)` 得 `$`/`echo`/`push` 三 token、反引号整字
 * 丢弃），`git $(echo push)`/`` git `echo push` `` 形的子命令位静态解出
 * 伪词不命中——替换展开后真子命令不可知。保守律：命令位为 git 的段，
 * **旗区起点（命令词尾）至静态子命令词尾**（无子命令词则全段）存在未
 * 引号/双引号内 `$`/反引号 = 子命令位不可静态解即拒。阈值界定的 bash
 * 语义依据：词展开逐词独立、后词不改前词 argv 位——子命令词之后到场
 * 的展开恒不可能改写子命令位，故 `git commit -m "$(cat f)"`、
 * `git log --format=%h$(…)` 照常放行（该形在腿二面本就失豁免，由
 * 运行时 .git 写 deny 兜底）。残渣判**按段**不按全串——他段（非 git 段）
 * 的展开不殃及 `git status && echo $(date)` 的 git 段。括号不入残渣集：
 * 裸 `( )` 子壳形 token 化天然透视（`(git push)` 直接命中、`(git status)`
 * 不误伤），`$(` 之 `(` 已由 `$` 残渣覆盖；env 赋值词不拆词也不影响
 * 子命令位（`GIT_DIR=$D git status` 放行、`GIT_DIR=$D git push` 直判）。
 * 诚实护栏边界：shell 包装形（`sh -c 'git push'`、脚本内嵌）不覆盖——与
 * assertNoBackgroundCommand（nohup/disown 检测族）同定位：护栏层非
 * 完美防线（04 §8 腿三定形注变形覆盖段——沙箱 .git deny 不在推送路径上
 * 〔push 本地写发生在远端接受后、exit 0〕，本判是唯一截获腿故自扩覆盖
 * 直接形与全局旗变形）。
 *
 * **(q) 前缀词表同施**（2026-12-05 YOLO 线 Stage 2 词法层落码批——04 §9 L350 主控
 * 补充注 (q) 与 04 §8 L300 互注）：每段文本先过前缀规范化件的腿一 / 腿三剖面
 * （`normalizeSegmentText`：控制流前缀词 `if` / `elif` / `then` / `else` / `while` /
 * `until` / `do` / `{` / `!`、trap 引号载荷、函数定义头五形、env 赋值词——**包装词与
 * 嵌套 shell 不在 (q) 射程**），对规范化后的命令单元取词干：`if true; then git push;
 * fi` / `{ git push; }` / `! git push` / `for …; do git push …; done` / 函数定义体 /
 * case 各分支体（未加引号 `)` 入段界）/ `trap 'git push' EXIT` 自此截获（修前对
 * 控制流关键字段不截获——07 L322「仍直接拒绝：git push」对该族自此成立）。env 赋值
 * 词自身携替换的错位形（`GIT_DIR=$(x) git push`）随 `)` 段界已覆盖（04 §8 L300 边界
 * 句勘正注）。前缀剥除深度超帽（> 8）即截获（fail-closed）。已登记罕见误伤（多拒
 * 方向）：未加引号 `$(…)` 之后恰以 git push 二字起头的实参（`echo $(date) git push`）
 * ——加引号即解。
 */
export function isGitPushAttempt(command: string): boolean {
  for (const segment of segmentScan(command).segments) {
    // (q) 同施：段文本过前缀规范化件（腿一 / 腿三剖面）取命令单元
    const normalized = normalizeSegmentText(segment.text, LEG_NORMALIZE_PROFILE);
    if (normalized.depthCapped) return true; // 超帽即截获（fail-closed）
    for (const unit of normalized.units) {
      const words = unit.lexemes;
      const tokens = words.map((w) => w.word);
      // 段首 env 赋值词剥除（`GIT_DIR=… git push` 形——赋值前缀词逐个剥；规范化件
      // 已剥同族词，此循环对既有输入幂等、保留以防词面判前序漂移）
      let i = 0;
      while (i < tokens.length && isEnvAssignmentWord(tokens[i]!)) i++;
      const exe = tokens[i]?.split(/[\\/]/).pop();
      if (exe !== 'git') continue;
      // 全局旗区遍历：取首个非旗词 = 子命令位
      let j = i + 1;
      let subcommand: string | undefined;
      while (j < tokens.length) {
        const t = tokens[j]!;
        if (t.startsWith('-')) {
          if (t.includes('=')) {
            j++; // `--flag=value` 自包含
            continue;
          }
          j += GIT_VALUE_FLAGS.has(t) ? 2 : 1; // 取值旗消耗一参；布尔旗跳过
          continue;
        }
        subcommand = t;
        break;
      }
      if (subcommand === 'push') return true;
      // ---- 命令替换保守残渣判（机制见函数注记） ----
      // 阈值 = 静态子命令词尾（无子命令词 = 单元余文本全长——纯旗区携替换同不可解）；
      // 起点滑过 env 赋值词与命令词（env 赋值不拆词、命令词已静态判得 git）；
      // 位置以单元文本为基准（规范化件契约——前缀词剥除后词位相对余文本）
      const upto = subcommand === undefined ? unit.text.length : words[j]!.end;
      if (expansionResidueBetween(unit.text, words[i]!.end, upto)) return true;
    }
  }
  return false;
}
