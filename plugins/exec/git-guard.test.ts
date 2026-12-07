/**
 * exec/git-guard 测试——bash 侧 .git 拦截面三腿的纯词法矩阵（04 §8 carve-out 桥
 * 条款，成熟度缺口 #9 落码批）。
 *
 * 腿一：scanRedirectionTargets 算子族/heredoc/嵌套替换矩阵 +
 * findGitRedirectViolations 三重判定（词面/词法解析漂移/canonical）；
 * 腿二：isGitMetadataExempt 静态洁净白名单分类矩阵 + worktreeGitDir
 * backing 探测；腿三：isGitPushAttempt 词干判矩阵（直接形/全局旗变形/
 * 命令替换保守残渣形——消费位 bash/gate-exec 只锁「守门在场」，词干覆盖
 * 面归本件辖）。零 spawn 零真网络；fs 面仅 mkdtemp fixture。
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  findGitRedirectViolations,
  isGitMetadataExempt,
  isGitPushAttempt,
  pathHasGitComponent,
  scanRedirectionTargets,
  worktreeGitDir,
} from './git-guard.js';

const CWD = '/ws';

/** 临时目录族（canonical/worktree fixture） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** 目标词面提取速记 */
const raws = (command: string): readonly string[] => scanRedirectionTargets(command, CWD).map((t) => t.raw);

/* ---------------- 腿一：重定向目标扫描算子族 ---------------- */

describe('scanRedirectionTargets 算子族', () => {
  it('基本形：> 与 >> 各捕获一词', () => {
    expect(raws('echo x > out.txt')).toEqual(['out.txt']);
    expect(raws('echo x >> out.txt')).toEqual(['out.txt']);
  });

  it('>| clobber 形与 <> 读写形捕获', () => {
    expect(raws('echo x >| out.txt')).toEqual(['out.txt']);
    expect(raws('exec 3<> pipe-name')).toEqual(['pipe-name']);
  });

  it('&> 与 &>> 双流形捕获', () => {
    expect(raws('cmd &> all.log')).toEqual(['all.log']);
    expect(raws('cmd &>> all.log')).toEqual(['all.log']);
  });

  it('数字前置形捕获（N> / N>>——裸 > 分支自然覆盖）', () => {
    expect(raws('cmd 2> err.txt')).toEqual(['err.txt']);
    expect(raws('cmd 5>> app.log')).toEqual(['app.log']);
  });

  it('fd 复制形跳过（2>&1 非文件目标）', () => {
    expect(raws('cmd 2>&1')).toEqual([]);
    expect(raws('cmd >&2')).toEqual([]);
    expect(raws('cmd > out.txt 2>&1')).toEqual(['out.txt']);
  });

  it('【补锁——码面冷读甲路 F2 / 变异 P03】`>& <文件>` 是双流写目标（>& 后随数字才是 fd 复制）：echo hi >& .git/config 由腿一截获', () => {
    // bash 语义：`>&word`（word 非数字）= stdout 与 stderr 一并重定向到文件——与 `&>word` 等价的写向量。
    // 修前（下沉前实现）即如此；下沉后的对拍锁与 exec 三测试件此前无此形——变异「>& 文件分支废」存活
    expect(raws('echo hi >& .git/config')).toEqual(['.git/config']);
    expect(raws('echo hi >&.git/config')).toEqual(['.git/config']); // 无空格附着形
    expect(findGitRedirectViolations('echo hi >& .git/config', CWD)).toEqual(['.git/config']);
    // fd 复制三形不记目标（数字 / 空白后数字 / 与文件目标并见时只记文件）
    expect(raws('echo x >&2')).toEqual([]);
    expect(raws('echo x 2>&1')).toEqual([]);
    expect(raws('echo hi >& .git/config 2>&1')).toEqual(['.git/config']);
    // 命令替换嵌套域内的同形（嵌套域扫描器自带一份 >& 分支——两处同律）
    expect(raws('echo $(cat x >& .git/config)')).toEqual(['.git/config']);
    expect(findGitRedirectViolations('echo $(cat x >& .git/config)', CWD)).toEqual(['.git/config']);
  });

  it('【补锁——变异 P05】嵌套命令替换域的重定向目标按外层 cd 漂移后的虚拟 cwd 解析（闭包读外层现值）：cd .git && echo $(cat x > config) 截获', () => {
    // 替换体里的 `>` 是真算子，且在 `cd .git` 之后的同一 shell 语境下解析——目标须按漂移后的 vcwd
    // （变异「嵌套域 vcwd 恒 /」→ 解析成 /config 漏判）
    expect(raws('cd .git && echo $(cat x > config)')).toEqual(['config']);
    expect(findGitRedirectViolations('cd .git && echo $(cat x > config)', CWD)).toEqual(['config']);
    // 反引号域同律
    expect(findGitRedirectViolations('cd .git && echo `cat x > config`', CWD)).toEqual(['config']);
    // 对照：无漂移时同形不落 .git
    expect(findGitRedirectViolations('echo $(cat x > config)', CWD)).toEqual([]);
  });

  it('【补锁——变异 P08】后台 `&` 作 cd 漂移回看的段界：cd .git & > config 截获（保守误拒——登记）', () => {
    // bash 语义：`cd .git &` 的 cd 在后台子壳执行、不改变当前 shell 的目录，`> config` 实落当前目录——
    // 腿一把 `&` 当段界回看后判落 .git：属保守误拒（多拒方向，与 `) ` 段界罕见误伤同族登记）。
    // 钉现行为：变异「后台 & 不作段界」会使该形漏判（变异方向 = 少拒，不可接受——本例所钉形
    // `cd .git & > config` 即共用该回看位的代表；`&>` 连写是重定向算子、不切段、不经回看）。
    expect(findGitRedirectViolations('cd .git & > config', CWD)).toEqual(['config']);
  });

  it('【补锁——变异 L12】cd 漂移回看只认静态词：cd 目标含 `$` 展开不漂移——cd "$D"/.git && > config 不由腿一截获（静态不可解的诚实边界；腿二运行时 deny 兜底工作区 .git）', () => {
    // 变异「回看 $ 检查删除」会把 `$D/.git` 当静态词漂移→ <cwd>/$D/.git/config 词面命中（伪截获）；
    // 现行为 = 不追（既有「静态不可解」边界的同族——`cd $D && > config` 已钉，本例补「展开词 + 字面 .git」形）
    expect(findGitRedirectViolations('cd "$D"/.git && > config', CWD)).toEqual([]);
    expect(findGitRedirectViolations('cd $D/.git && > config', CWD)).toEqual([]);
    // 对照：静态词（含子目录形）漂移照捕
    expect(findGitRedirectViolations('cd sub/.git && > config', CWD)).toEqual(['config']);
  });

  it('heredoc 体整段跳过（体是数据非执行——防体内 > 假阳性）', () => {
    const cmd = 'cat << EOF\nline > fake-target\nbody\nEOF';
    expect(raws(cmd)).toEqual([]);
  });

  it('heredoc 同行重定向照捕（<< EOF > .git/x 同行形——delimiter 词后本行照扫）', () => {
    const cmd = 'cat << EOF > .git/x\nbody\nEOF';
    expect(raws(cmd)).toEqual(['.git/x']);
  });

  it('<<- 剥前导 tab 匹配 delimiter（体跳过不失效）', () => {
    const cmd = 'cat <<- EOF\n\tline > fake\nEOF';
    expect(raws(cmd)).toEqual([]);
  });

  it('here-string 词为数据跳过', () => {
    expect(raws('cat <<< "a > b"')).toEqual([]);
  });

  it('普通输入重定向 < 跳过（读向量不记录）', () => {
    expect(raws('cmd < in.txt > out.txt')).toEqual(['out.txt']);
  });
});

/* ---------------- 腿一：引号与嵌套 ---------------- */

describe('scanRedirectionTargets 引号与命令替换嵌套', () => {
  it('单引号内容跳过（> 是字面量）', () => {
    expect(raws("echo 'a > b' > out.txt")).toEqual(['out.txt']);
  });

  it('双引号内 > 是字面量；双引号内 $() 嵌套域照扫（替换体里的 > 是真算子）', () => {
    expect(raws('echo "a > b" > out.txt')).toEqual(['out.txt']);
    expect(raws('echo "$(inner > /tmp/x)" > out.txt')).toEqual(['/tmp/x', 'out.txt']);
  });

  it('裸 $() 嵌套照扫 + 嵌套内嵌套', () => {
    expect(raws('echo $(inner > /tmp/y)')).toEqual(['/tmp/y']);
    expect(raws('echo $(a $(b > /tmp/deep))')).toEqual(['/tmp/deep']);
  });

  it('反引号替换域照扫', () => {
    expect(raws('echo `inner > /tmp/z`')).toEqual(['/tmp/z']);
  });

  it("引号拼接对抗形归一（.g'it'/config unquote 后成 .git/config）", () => {
    expect(raws("echo x > .g'it'/config")).toEqual(['.git/config']);
  });

  it('反斜杠转义消费（文件名含空格支持）', () => {
    expect(raws('echo x > a\\ b.txt')).toEqual(['a b.txt']);
  });
});

/* ---------------- 腿一：.git 违例三重判定 ---------------- */

describe('findGitRedirectViolations 三重判定', () => {
  it('词面组件判：.git 树命中、邻形不误伤', () => {
    expect(findGitRedirectViolations('echo x > .git/config', CWD)).toEqual(['.git/config']);
    expect(findGitRedirectViolations('echo x > .git/hooks/pre-commit', CWD)).toEqual(['.git/hooks/pre-commit']);
    expect(findGitRedirectViolations('echo x > sub/.git/refs/heads/main', CWD)).toEqual(['sub/.git/refs/heads/main']);
    expect(findGitRedirectViolations('echo x > /repo/.git/HEAD', CWD)).toEqual(['/repo/.git/HEAD']);
    // 邻形不误伤（.gitignore/.github/x.git/git 裸词）
    expect(findGitRedirectViolations('echo x > .gitignore', CWD)).toEqual([]);
    expect(findGitRedirectViolations('echo x > .github/workflows/ci.yml', CWD)).toEqual([]);
    expect(findGitRedirectViolations('echo x > x.git', CWD)).toEqual([]);
    expect(findGitRedirectViolations('echo x > git', CWD)).toEqual([]);
  });

  it('词面判命中变量拼接形（$X/.git/config 字面命中即真）', () => {
    expect(findGitRedirectViolations('echo x > $X/.git/config', CWD)).toEqual(['$X/.git/config']);
  });

  it('词法解析判：段内 cd 漂移追踪（cd .git && > config 漂移形同捕）', () => {
    expect(findGitRedirectViolations('cd .git && echo x > config', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('cd sub; cd .git; echo x > HEAD', CWD)).toEqual(['HEAD']);
  });

  it('词法解析判：path.resolve 归一（../.git 归位、.git/../out 放过）', () => {
    expect(findGitRedirectViolations('cd sub && echo x > ../.git/config', CWD)).toEqual(['../.git/config']);
    expect(findGitRedirectViolations('echo x > .git/../out.txt', CWD)).toEqual([]);
  });

  it('静态不可解目标诚实边界：> $X 不命中（腿二运行时兜底）', () => {
    expect(findGitRedirectViolations('echo x > $X', CWD)).toEqual([]);
  });

  it('canonical 判：符号链别名归一（symlink → .git 内真路径）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gg-canonical-'));
    dirs.push(dir);
    mkdirSync(join(dir, '.git'));
    // 别名链接指向 .git 内部——canonical 化后组件判命中
    symlinkSync(join(dir, '.git'), join(dir, 'alias'));
    expect(findGitRedirectViolations('echo x > alias/config', dir)).toEqual(['alias/config']);
  });

  it('pathHasGitComponent 分段判单元（/ 与 \\ 分隔皆判）', () => {
    expect(pathHasGitComponent('.git')).toBe(true);
    expect(pathHasGitComponent('/a/.git/b')).toBe(true);
    expect(pathHasGitComponent('a\\.git\\b')).toBe(true);
    expect(pathHasGitComponent('.gitignore')).toBe(false);
    expect(pathHasGitComponent('x.git')).toBe(false);
    expect(pathHasGitComponent('/a/git/b')).toBe(false);
  });
});

/* ---------------- 腿二：静态洁净白名单分类 ---------------- */

describe('isGitMetadataExempt 白名单分类', () => {
  it('白名单动词直陈形豁免（含旗参与引号载荷）', () => {
    expect(isGitMetadataExempt('git status')).toBe(true);
    expect(isGitMetadataExempt('git commit -m hello')).toBe(true);
    expect(isGitMetadataExempt("git commit -m 'fix: 修复'")).toBe(true);
    expect(isGitMetadataExempt('git commit -m "hello world"')).toBe(true);
    expect(isGitMetadataExempt('git log --oneline -5')).toBe(true);
    // 2026-09-14 呈拍落定批翻档：push 移出白名单（腿三恒截获）→ 失豁免
    expect(isGitMetadataExempt('git push origin main')).toBe(false);
    expect(isGitMetadataExempt('git worktree add ../x')).toBe(true);
    expect(isGitMetadataExempt('git add .')).toBe(true);
    expect(isGitMetadataExempt('/usr/bin/git status')).toBe(true); // basename 词干判
  });

  it('cd 前缀段豁免（恰一参）', () => {
    expect(isGitMetadataExempt('cd sub && git add .')).toBe(true);
    expect(isGitMetadataExempt('cd sub; git status')).toBe(true);
    expect(isGitMetadataExempt('cd a && cd b && git commit -m x')).toBe(true);
  });

  it('重定向允许在豁免形（git log > out.txt——.git 目标由腿一执法）', () => {
    expect(isGitMetadataExempt('git log > out.txt')).toBe(true);
    expect(isGitMetadataExempt('git status 2>&1')).toBe(true);
  });

  it('展开不可静态判定即失豁免（$/反引号——单引号内除外）', () => {
    expect(isGitMetadataExempt('git commit -m "$(cat f)"')).toBe(false);
    expect(isGitMetadataExempt('git commit -m "a$b"')).toBe(false);
    expect(isGitMetadataExempt('git log > $X')).toBe(false);
    expect(isGitMetadataExempt('echo `git status` > x')).toBe(false);
    expect(isGitMetadataExempt("git commit -m '$HOME'")).toBe(true); // 单引号字面量
  });

  it('子壳/管道段失豁免（非 git 段在场）', () => {
    expect(isGitMetadataExempt('(git status)')).toBe(false);
    expect(isGitMetadataExempt('git log | head')).toBe(false);
    expect(isGitMetadataExempt('git status; ls')).toBe(false);
    expect(isGitMetadataExempt('echo hi')).toBe(false);
    expect(isGitMetadataExempt('rm -rf .git')).toBe(false);
  });

  it('非白名单动词/全局旗形失豁免（保守边界）', () => {
    expect(isGitMetadataExempt('git init')).toBe(false);
    expect(isGitMetadataExempt('git clone https://x')).toBe(false);
    expect(isGitMetadataExempt('git fast-import')).toBe(false);
    expect(isGitMetadataExempt('git -C sub status')).toBe(false);
    expect(isGitMetadataExempt('git')).toBe(false);
    expect(isGitMetadataExempt('gitx status')).toBe(false);
  });

  it('空串/空段豁免（无命令面）', () => {
    expect(isGitMetadataExempt('')).toBe(true);
    expect(isGitMetadataExempt('   ')).toBe(true);
  });
});

/* ---------------- 腿三：git push 外推截获词干判 ---------------- */

describe('isGitPushAttempt 词干判（04 §8 腿三——直接形/全局旗变形/命令替换保守残渣形）', () => {
  it('直接形与全局旗/env 前缀变形命中（与 bash.test.ts 腿三硬拒矩阵同源）', () => {
    expect(isGitPushAttempt('git push')).toBe(true);
    expect(isGitPushAttempt('git push origin main')).toBe(true);
    expect(isGitPushAttempt('git -C sub push')).toBe(true);
    expect(isGitPushAttempt('git -c http.sslVerify=false push')).toBe(true);
    expect(isGitPushAttempt('git --git-dir=.git push')).toBe(true);
    expect(isGitPushAttempt('GIT_DIR=.git git push')).toBe(true);
    expect(isGitPushAttempt('GIT_DIR=$D git push')).toBe(true); // env 词携变量不影响 env 剥除直判
    expect(isGitPushAttempt('git status && git push')).toBe(true);
    expect(isGitPushAttempt('git push --force origin main')).toBe(true);
    expect(isGitPushAttempt('(git push)')).toBe(true); // 裸括号 token 化天然透视
  });

  it('全局取值旗表七词各消耗一参（04 §8 腿三定形注——D10 全局旗区同表单源；变异自证锚：逐词拆掉必红）', () => {
    expect(isGitPushAttempt('git -C sub push')).toBe(true);
    expect(isGitPushAttempt('git -c k=v push')).toBe(true);
    expect(isGitPushAttempt('git --git-dir /x/.git push')).toBe(true);
    expect(isGitPushAttempt('git --work-tree /x push')).toBe(true);
    expect(isGitPushAttempt('git --namespace ns push')).toBe(true);
    expect(isGitPushAttempt('git --exec-path /x push')).toBe(true);
    expect(isGitPushAttempt('git --super-prefix x push')).toBe(true);
  });

  it('命令替换形保守命中（git $(echo push) 与反引号形——子命令位不可静态解即拒；sweep13 mechanism-parts#1 修前红锚）', () => {
    expect(isGitPushAttempt('git $(echo push) origin main')).toBe(true);
    expect(isGitPushAttempt('git `echo push` origin main')).toBe(true);
    expect(isGitPushAttempt('git "$(echo push)" origin main')).toBe(true); // 双引号内展开生效
    expect(isGitPushAttempt('git pu$(echo sh) origin main')).toBe(true); // 词中替换拼接形
  });

  it('旗区命令替换形保守命中（取值旗参携替换——旗区跳词穿越 $( 拆词后静态子命令位不可信）', () => {
    expect(isGitPushAttempt('git -C $(echo .) push')).toBe(true);
    expect(isGitPushAttempt('git -C `pwd` push')).toBe(true);
  });

  it('不误伤：子命令位先于一切展开静态可解的形（bash 词展开逐词独立——后词不改前词 argv 位）', () => {
    expect(isGitPushAttempt('git commit -m "$(cat msg)"')).toBe(false); // 腿二面失豁免由运行时 deny 兜底
    expect(isGitPushAttempt('git log --format=%h$(git rev-parse HEAD)')).toBe(false);
    expect(isGitPushAttempt('git commit -m push')).toBe(false);
    expect(isGitPushAttempt('git status')).toBe(false);
    expect(isGitPushAttempt('(git status)')).toBe(false); // 子壳只读形不因括号误拒
  });

  it('不误伤：展开在他段（非 git 段）不殃及 git 段（残渣判按段不按全串）', () => {
    expect(isGitPushAttempt('git status && echo $(date)')).toBe(false);
    expect(isGitPushAttempt('echo $(date) && git status')).toBe(false);
    expect(isGitPushAttempt('GIT_DIR=$D git status')).toBe(false); // env 赋值词不拆词、不影响子命令位
  });

  it('护栏边界：shell 包装形（已裁不拦）与单引号字面量（不展开）', () => {
    expect(isGitPushAttempt("sh -c 'git push'")).toBe(false);
    expect(isGitPushAttempt("git '$(echo push)'")).toBe(false); // 单引号内是字面参非展开
  });
});

/* ---------------- (q) 前缀词表同施于腿一 / 腿三（04 §9 L350 主控补充注 (q) + S2 收尾补充注 ①） ---------------- */

describe('isGitPushAttempt (q) 同施——控制流 / case / 函数定义头 / trap 包裹形截获（修前红锚：腿三对控制流关键字段不截获）', () => {
  it('控制流前缀词与花括号包裹的 git push 截获', () => {
    expect(isGitPushAttempt('if true; then git push; fi')).toBe(true);
    expect(isGitPushAttempt('{ git push; }')).toBe(true);
    expect(isGitPushAttempt('! git push')).toBe(true);
    expect(isGitPushAttempt('for r in origin; do git push "$r"; done')).toBe(true);
    expect(isGitPushAttempt('while true; do git push; done')).toBe(true);
    expect(isGitPushAttempt('if ! git push; then echo no; fi')).toBe(true);
    expect(isGitPushAttempt('then git push')).toBe(true); // 段首 then（多行 if 体的续行）
    expect(isGitPushAttempt('else git push')).toBe(true);
    expect(isGitPushAttempt('elif git push')).toBe(true);
  });

  it('函数定义头各形的体截获（(o) 五形——括号对经未加引号 `)` 段界切开、function 关键字形文本层识别）', () => {
    expect(isGitPushAttempt('function p() { git push; }; p')).toBe(true);
    expect(isGitPushAttempt('f() { git push; }')).toBe(true);
    expect(isGitPushAttempt('f() ( git push ); f')).toBe(true);
    expect(isGitPushAttempt('function p { git push; }; p')).toBe(true);
    expect(isGitPushAttempt('function p (\n  git push\n)')).toBe(true);
    expect(isGitPushAttempt('f()⏎{⏎git push⏎}'.replace(/⏎/g, '\n'))).toBe(true);
    expect(isGitPushAttempt('f() for r in origin; do git push "$r"; done')).toBe(true);
  });

  it('case 各分支体截获（未加引号 `)` 入段界——模式列表含 | 与第二分支一并覆盖）', () => {
    expect(isGitPushAttempt('case "$1" in a|b) git push;; esac')).toBe(true);
    expect(isGitPushAttempt('case "$1" in a) echo x;; b) git push;; esac')).toBe(true);
    expect(isGitPushAttempt('case $(f) in a) git push;; esac')).toBe(true);
  });

  it('trap 引号载荷截获；env 赋值词携替换的错位形已覆盖（04 §8 L300 边界句勘正注）', () => {
    expect(isGitPushAttempt("trap 'git push' EXIT")).toBe(true);
    expect(isGitPushAttempt('trap "git status; git push" EXIT')).toBe(true);
    expect(isGitPushAttempt('GIT_DIR=$(x) git push')).toBe(true);
    expect(isGitPushAttempt('git --exec-path=$(x) push')).toBe(true);
  });

  it('不误伤：命令词非 git 的段、引号内 `)`、他段展开、包装形（04 §8「shell 包装形不覆盖」维持）', () => {
    expect(isGitPushAttempt('echo git push')).toBe(false);
    expect(isGitPushAttempt("echo 'then git push'")).toBe(false);
    expect(isGitPushAttempt('git commit -m push')).toBe(false);
    expect(isGitPushAttempt('while true; do git fetch; done')).toBe(false);
    expect(isGitPushAttempt('git commit -m "x)y git push"')).toBe(false);
    expect(isGitPushAttempt('echo "a) git push"')).toBe(false);
    expect(isGitPushAttempt('git commit -m "run $(git push --help) git push"')).toBe(false);
    expect(isGitPushAttempt('echo "$(git push)"')).toBe(false); // 命令替换体不入（v1 诚实边界）
    expect(isGitPushAttempt('echo $(date) git status')).toBe(false);
    expect(isGitPushAttempt('nohup git push')).toBe(false); // 包装词不在 (q) 射程
    expect(isGitPushAttempt('command git push')).toBe(false);
    expect(isGitPushAttempt('bash -c "if true; then git push; fi"')).toBe(false); // 嵌套 shell 不剥
    expect(isGitPushAttempt('case sudo in x) git status;; esac')).toBe(false);
    expect(isGitPushAttempt('sudo() { git status; }')).toBe(false);
  });

  it('已登记罕见误伤（多拒方向——未加引号 `$(…)` 之后恰以 git push 二字起头的实参；加引号即解）', () => {
    expect(isGitPushAttempt('echo $(date) git push')).toBe(true);
    expect(isGitPushAttempt('echo $(hostname) git push origin main')).toBe(true);
    expect(isGitPushAttempt('echo "$(date)" git push')).toBe(false); // 加引号即解
  });

  it('深度超帽即截获（fail-closed——前缀剥除深度 > 8）', () => {
    expect(isGitPushAttempt(`${'! '.repeat(8)}git push`)).toBe(true);
    expect(isGitPushAttempt(`${'! '.repeat(9)}git push`)).toBe(true);
    expect(isGitPushAttempt(`${'! '.repeat(9)}echo hi`)).toBe(true); // 超帽即命中——与载荷无关
    expect(isGitPushAttempt(`${'! '.repeat(8)}echo hi`)).toBe(false);
  });
});

describe('findGitRedirectViolations (q) 同施——cd 漂移回看经前缀规范化（控制流前缀词 / 函数定义头 / env 赋值词剥除后的 cd）', () => {
  it('控制流与函数定义头包裹的 `cd .git` 漂移形截获（修前红锚：复合 cd 形不追）', () => {
    expect(findGitRedirectViolations('f() { cd .git && > config; }', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('function f() { cd .git && > config; }', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('function f { cd .git && > config; }', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('f() ( cd .git && > config )', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('{ cd .git && > config; }', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('if true; then cd .git && > config; fi', CWD)).toEqual(['config']);
    expect(findGitRedirectViolations('X=1 cd .git && > config', CWD)).toEqual(['config']);
  });

  it('零变面：直陈 cd 漂移 / 子壳 cd（既有行为不变）/ 复合 cd 形仍不追 / 非 .git 目标不误伤', () => {
    expect(findGitRedirectViolations('cd .git && echo x > config', CWD)).toEqual(['config']); // 既有
    expect(findGitRedirectViolations('(cd .git) && > config', CWD)).toEqual(['config']); // 既有（子壳 cd 不外传——保守照旧）
    expect(findGitRedirectViolations('cd .git 2>/dev/null && > f', CWD)).toEqual([]); // 既有边界：附加 token 的复合 cd 形不追
    expect(findGitRedirectViolations('cd sub && echo x > config', CWD)).toEqual([]); // 非 .git
    expect(findGitRedirectViolations('then cd sub && echo x > config', CWD)).toEqual([]);
    expect(findGitRedirectViolations('cd $D && > config', CWD)).toEqual([]); // 静态不可解
  });

  it('(q) 同施后的新截获面：复合 cd 形漂移后的相对目标——out 落 .git 内截获（真违例）、../out 逸出 .git 不截获', () => {
    // 修前（(q) 前）：复合 cd 形（函数体 / 控制流体）不追——两条皆 []；本例是新截获面，非零变面
    expect(findGitRedirectViolations('f() { cd .git && echo x > out; }; f', CWD)).toEqual(['out']); // 漂移后 out 落 .git 内——真违例
    expect(findGitRedirectViolations('f() { cd .git && echo x > ../out; }; f', CWD)).toEqual([]); // 漂移后 ../out 逸出 .git
  });
});

/* ---------------- worktree 授予腿探测 ---------------- */

describe('worktreeGitDir 授予面探测', () => {
  it('worktree 形（.git 文件 + gitdir: 指针 + commondir 文件）→ common git dir canonical 路径', () => {
    const repo = mkdtempSync(join(tmpdir(), 'gg-repo-'));
    dirs.push(repo);
    const backing = join(repo, '.git', 'worktrees', 'wt');
    mkdirSync(backing, { recursive: true });
    // commondir 文件 = git worktree add 缺省产物（相对 backing 的路径）
    writeFileSync(join(backing, 'commondir'), '../..\n');
    const wt = mkdtempSync(join(tmpdir(), 'gg-wt-'));
    dirs.push(wt);
    writeFileSync(join(wt, '.git'), `gitdir: ${backing}\n`);
    // 授予面 = 主仓 common git dir（对象库/refs 共享落点——非 backing 本身）
    expect(worktreeGitDir(wt)).toBe(realpathSync(join(repo, '.git')));
  });

  it('commondir 缺席（手工 fixture 形）→ 几何回退上两级（worktrees/<n> → .git 根）', () => {
    const repo = mkdtempSync(join(tmpdir(), 'gg-repo2-'));
    dirs.push(repo);
    const backing = join(repo, '.git', 'worktrees', 'wt');
    mkdirSync(backing, { recursive: true });
    const wt = mkdtempSync(join(tmpdir(), 'gg-wt2-'));
    dirs.push(wt);
    writeFileSync(join(wt, '.git'), `gitdir: ${backing}\n`);
    expect(worktreeGitDir(wt)).toBe(realpathSync(join(repo, '.git')));
  });

  it('主仓形（.git 目录）→ undefined（元数据写在 workspace 根内本就可达）', () => {
    const repo = mkdtempSync(join(tmpdir(), 'gg-main-'));
    dirs.push(repo);
    mkdirSync(join(repo, '.git'));
    expect(worktreeGitDir(repo)).toBeUndefined();
  });

  it('非 git 环境缺席 → undefined（fail-soft：授予腿不造值）', () => {
    const plain = mkdtempSync(join(tmpdir(), 'gg-plain-'));
    dirs.push(plain);
    expect(worktreeGitDir(plain)).toBeUndefined();
  });
});
