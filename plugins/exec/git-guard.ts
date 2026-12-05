/**
 * exec 件 git-guard——bash 侧 .git 拦截面（04 §8 carve-out 桥条款两腿执法，成熟度
 * 缺口 #9 落码批；此前「先有词后有法」挂账的执法批本体；2026-09-14 呈拍
 * 落定批增腿三 git push 外推截获）。
 *
 * 腿一（重定向目标扫描）：词法扫描 bash 命令串全部重定向目标，命中 .git
 * 树 = `EXEC_GIT_REDIRECT_DENIED` 硬拒（消费位 bash 工具件，升权审批前）。
 * 腿二（白名单分类）：静态洁净 git 形判定——非豁免形由调用方叠 workspace
 * `.git` 写 deny（运行时兜底关 tee/python/sed -i/变量间接等全部非重定向
 * 向量）；豁免形 + worktree 锚定补 backing gitdir 可写根。
 * 腿三（git push 外推截获）：词干判 push 子命令位 = `EXEC_GIT_PUSH_DENIED`
 * 硬拒（「git push 恒走危险闸」的 bash 面执法——沙箱 deny 不在推送路径上
 * 〔push 本地写发生在远端接受后、exit 0〕，本腿是唯一截获腿）；命令替换形
 * （`git $(echo push)`/反引号——token 化拆散替换域）由保守残渣判覆盖
 * （子命令位不可静态解即拒，第十三役 mechanism-parts#1）。
 *
 * 2026-12-05 YOLO 线 Stage 2 词法层落码批（04 §9 L350 本日批注 ④、主控补充注
 * (l)）：词法基元与腿一 / 腿三判定纯函数下沉 safety 域纯函数件
 * （`src/safety/shell-lexicon.ts` / `src/safety/git-guard.ts`），本件自 safety
 * 公开面回引并**保名再导出**——bash 工具件 / gate-exec 件 / exec 公开面的
 * 消费位（`./git-guard.js` 三名）零改动（DAG：exec → safety 既有边，safety
 * 不反向依赖 exec）；腿二分类与 worktree 探测按同注留本件。
 *
 * 纯逻辑件（零 spawn）；fs 面 = statSync/readFileSync（worktree 探测）与
 * canonicalPath（最近存在祖先回退形——符号链/大小写归一判）。词法诚实边界
 * 见 safety 两件各函数注记：静态不可解的目标（`> $X` 形）由腿二运行时 deny
 * 兜底，双层分层即本件的设计本体。
 */
import { readFileSync, statSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { canonicalPath, segmentScan, tokenizeWords } from '../../src/safety/index.js';
import { GIT_METADATA_COMMANDS } from '../../src/tools/index.js';

// ---- 下沉件回引保名（消费位零改动：bash.ts / gate-exec.ts / index.ts 仍自
// `./git-guard.js` 引三名；真身与词法基元在 safety 域——守门 (3′) 序位同源消费）
export {
  findGitRedirectViolations,
  isGitPushAttempt,
  pathHasGitComponent,
  scanRedirectionTargets,
} from '../../src/safety/index.js';
export type { RedirectTarget } from '../../src/safety/index.js';

/* ------------------------------------------------------------------ */
/* 腿二：静态洁净白名单分类                                             */
/* ------------------------------------------------------------------ */

/**
 * 静态洁净 git 白名单形判定（04 §8 腿二〔成熟度缺口 #9〕——豁免 = 策略不携 workspace .git
 * 写 deny + worktree 授予腿）。
 *
 * 洁净形 = 段（未引号 `;` `&&` `||` `|` `&` 换行 切分）全部为：
 *  - 空段；或
 *  - `cd` 恰一参（静态词）；或
 *  - 首词 basename = `git` 且次词 ∈ `GIT_METADATA_COMMANDS`（`git -C sub
 *    commit` 全局旗形失豁——词干判形不展开旗参，保守边界）。
 * 且全串无**单引号外** `$` 与反引号（展开不可静态判定即失豁免——`git commit
 * -m "$(cat f)"` 保守失豁、`-F` 直传替代）、无未引号 `(`/`)`（子壳失豁）。
 *
 * 重定向允许在豁免形内（`git log > out.txt` 豁免 ✓——.git 目标由腿一执法、
 * 词面判缺席时非 .git 目标无害）。管道段各判（`git log | head` 两段各自词干
 * 判——head 段非 git 形 → 整体非豁免 → deny 在场：只读命令不受写 deny 影响
 * 照常工作）。glob/`~` 允许。
 *
 * 2026-09-14 呈拍落定批勘正：`git push` 自本批失豁免（push 移出
 * GIT_METADATA_COMMANDS——腿三恒截获，见 isGitPushAttempt）。
 */
export function isGitMetadataExempt(command: string): boolean {
  const { segments, expansion, subshell } = segmentScan(command);
  if (expansion || subshell) return false;
  for (const segment of segments) {
    const tokens = tokenizeWords(segment.text);
    if (tokens.length === 0) continue;
    if (tokens[0] === 'cd') {
      if (tokens.length !== 2) return false; // cd 多参/带旗形保守失豁
      continue;
    }
    const exe = tokens[0]!.split(/[\\/]/).pop()!;
    if (exe !== 'git') return false;
    const verb = tokens[1];
    if (verb === undefined || !GIT_METADATA_COMMANDS.includes(verb)) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* worktree 授予腿（backing gitdir 探测）                               */
/* ------------------------------------------------------------------ */

/**
 * worktree 形态探测（04 §8 冷读闸桥条款「worktree 绑定会话对锚定 worktree 的 git 命令
 * 豁免」的授予腿）：workspaceRoot `.git` 为**文件**（worktree 指针形）时读
 * `gitdir:` 指针，返回**主仓 common git dir**（`<repo>/.git/`）的 canonical
 * 路径。真跑证明返回 backing worktrees 目录不够——worktree 的 git 元数据写
 * 落点两面：backing（HEAD/index/logs）在 common dir 内，而**对象库共享**
 * （`git commit` 的 loose object 写主仓 `.git/objects/`、分支 ref 亦在主仓
 * `.git/refs/`）——缺省可写根推导两者皆不可达（沙箱下 `git commit` 结构性
 * 断链的真缺陷），由调用方将 common dir 并入 writableRoots 修复（backing
 * 是其子路径，单条全覆盖）。主仓形态（`.git` 目录）/非 git 环境/解析失败 =
 * undefined（主仓元数据写落 workspace 根内，本就可达）。
 *
 * common dir 解析序：backing 目录 `commondir` 文件（git worktree add 缺省产
 * 物——相对 backing 的路径）→ 缺席时几何回退（`worktrees/<name>` 上两级）。
 */
export function worktreeGitDir(workspaceRoot: string): string | undefined {
  try {
    const dotGit = join(workspaceRoot, '.git');
    if (!statSync(dotGit).isFile()) return undefined;
    const content = readFileSync(dotGit, 'utf8');
    const match = /^gitdir:\s*(\S+)/m.exec(content);
    if (!match) return undefined;
    const backing = match[1]!;
    try {
      const common = readFileSync(join(backing, 'commondir'), 'utf8').trim();
      if (common !== '') return canonicalPath(resolvePath(backing, common));
    } catch {
      // commondir 缺席（病理/手工 fixture 形）——几何回退
    }
    return canonicalPath(resolvePath(backing, '..', '..'));
  } catch {
    return undefined; // 缺席/不可读 = 非探测形（fail-soft：授予腿不造值）
  }
}
