/**
 * L3 safety — 工具腿必拒不问位（守门评估序 (3′)）的判定与报文单源
 * （2026-12-05 YOLO 线 Stage 2b-①——04 §9 L350 本日批注 ④「工具腿必拒不问
 * 位——预检上提单源化」与 04 §8 L300 本日批注「腿一 / 腿三的判定纯函数上提到守门
 * 评估序新序位 (3′)」）。
 *
 * 两消费位同一函数、同一报文：
 * - **守门行 (3′)**（gate.ts——紧随 (3) read 放行、先于 (4) allow 免问）：命中 →
 *   block 短路整链，reason = `[码] 报文`（码前缀形——回模型面的形同工具腿抛错编码
 *   形）、**不产生审批交互**、不落粘性、不盖免问标注；不叠沙箱拒绝标记、不带
 *   升权提示（任何档无升权出路）；
 * - **工具腿同源复判**（plugins/exec/bash.ts——纵深：read-only 让棒路不经守门
 *   (3′) 序位，由工具腿兜底硬拒）：抛同码同报文的 BaseError，尾 catch 编码为
 *   `[码] 报文` 数据面——与守门 block reason 逐字同形。
 *
 * 判定本体在词法层（git-guard.ts 的 findGitRedirectViolations / isGitPushAttempt
 * ——本件只调用、不改命中面）；词法解析锚 = 调用方给的 cwd（守门位 = 工具实参
 * `cwd` ?? 工作区根；工具腿 = 同一入参）。腿三对**前缀嵌套超帽**形（深度 > 8，
 * fail-closed 截获）的拒因文案单列一句——不冒称 git push（04 L350 行尾主控裁定
 * 注 B）。
 *
 * 纯逻辑件（零 spawn、零 fs 读写）。
 */
import { findGitRedirectViolations, isGitPushAttempt } from './git-guard.js';
import { normalizeSegmentText, segmentScan } from './shell-lexicon.js';

/** 工具腿必拒不问的拒因码闭集（两码均在 exec 件 codes.ts 注册——码身份不在此重注册） */
export type ToolLegDenialCode = 'EXEC_GIT_REDIRECT_DENIED' | 'EXEC_GIT_PUSH_DENIED';

/** 工具腿必拒不问的判定结论（undefined = 未命中） */
export interface ToolLegDenial {
  /** 拒因码（守门 reason 与工具腿抛错同码） */
  readonly code: ToolLegDenialCode;
  /** 拒因报文（守门 reason 与工具腿抛错同文） */
  readonly message: string;
  /**
   * 腿三超帽形：前缀嵌套深度超上限（fail-closed 截获），非 git push 实形——
   * 报文单列、调用方据此分档呈现
   */
  readonly depthCapped: boolean;
}

/** 腿一拒因报文（.git 重定向目标扫描——04 §8 carve-out 条款；守门与工具腿同源） */
export function gitRedirectDeniedMessage(violations: readonly string[]): string {
  return (
    `bash 重定向目标落在 .git 版本史内（${violations.join('、')}）——carve-out 平台底线：` +
    '任何模式恒不可写、无升权出路（04 §8 carve-out 条款）；git 元数据操作请走 git 命令白名单形' +
    '（add/commit/branch 等直陈命令，不带命令替换/子壳）'
  );
}

/** 腿三拒因报文（git push 外推截获——04 §8 腿三；守门与工具腿同源） */
export function gitPushDeniedMessage(): string {
  return (
    'git push 外推动作全模式截获（EXEC_GIT_PUSH_DENIED——04 §8 腿三）：' +
    '发布动作走宿主编排面（issue 场景经危险闸 deliver 腿预授权执法）或人面自跑；' +
    '本地工作（commit/branch 等）不受影响'
  );
}

/**
 * 腿三超帽形拒因报文（04 L350 行尾主控裁定注 B「拒因文案对超帽形单列一句——不冒称
 * git push」）：模型面错误信息（错误码 message 的模型面消费——自救指令语义）。
 */
export function nestedTooDeepDeniedMessage(): string {
  return (
    '命令前缀嵌套层级超过 8 层，无法静态判定是否含外推动作——按 git push 外推同等截获' +
    '（EXEC_GIT_PUSH_DENIED——04 §8 腿三，嵌套超上限即拒）；减少控制流 / 函数 / trap 嵌套后重试，' +
    '发布动作走宿主编排面（issue 场景经危险闸 deliver 腿预授权执法）或人面自跑'
  );
}

/**
 * 腿一 / 腿三剖面的前缀规范化选项（与 isGitPushAttempt 内部剖面同形：只剥控制流前缀
 * 词 / trap 载荷 / 函数定义头 / env 赋值词，不剥包装词与嵌套 shell——04 §9 L350 主控
 * 补充注 (q)）。本件只用它取**帽内命令单元**（超帽段在规范化第 9 层即止、不产出可判单元——
 * 「仅超帽截获」由此可辨），判定本体仍由 isGitPushAttempt 给出。
 */
const LEG_NORMALIZE_PROFILE = { wrappers: false } as const;

/**
 * 腿三是否含**具体**截获：任一命令单元（前缀剥除后、深度帽内可达的命令位——含 trap 引号
 * 载荷内的单元）自身即 git push 截获形（真 push 主形 / 全局旗变形 / env 前缀形 / 残渣判）。
 * 与「仅超帽截获」对举——超帽段在规范化第 9 层即止、不产出可判单元，故这里的单元全部
 * 在帽内、其文本再判不会被自身的超帽旗误置真。只在 isGitPushAttempt 已判截获时调用。
 */
export function hasConcretePushHit(command: string): boolean {
  for (const segment of segmentScan(command).segments) {
    for (const unit of normalizeSegmentText(segment.text, LEG_NORMALIZE_PROFILE).units) {
      if (isGitPushAttempt(unit.text)) return true;
    }
  }
  return false;
}

/**
 * 工具腿必拒不问判定（守门 (3′) 与工具腿同源复判的唯一入口）：先腿一（.git 重定向
 * 目标扫描）后腿三（git push 外推截获）——与工具腿修前的两步序一致，首个命中即结论。
 * 腿三拒因文案判序（码面冷读甲 N1 清偿——2026-12-05）：**命中码先于超帽句**——命令同时含
 * 具体截获与超帽段（`git push; { {×9 echo hi } }`）时报腿三报文（更具体、不误归）；仅当
 * 截获全部来自前缀嵌套超帽（无任何具体 push 单元）才报超帽句（04 L350 行尾主控裁定注 B
 * 「不冒称 git push」的辖域自此限读为仅超帽形）。
 * @param command bash 命令原文
 * @param cwd 词法解析锚（守门位 = 工具实参 `cwd` ?? 工作区根；工具腿 = 同一入参）
 */
export function adjudicateToolLegDenial(command: string, cwd: string): ToolLegDenial | undefined {
  const violations = findGitRedirectViolations(command, cwd);
  if (violations.length > 0) {
    return { code: 'EXEC_GIT_REDIRECT_DENIED', message: gitRedirectDeniedMessage(violations), depthCapped: false };
  }
  if (isGitPushAttempt(command)) {
    // 文案分档：具体 push 命中 → 腿三报文；仅超帽（fail-closed 截获）→ 超帽句（不冒称 git push）
    const concrete = hasConcretePushHit(command);
    return {
      code: 'EXEC_GIT_PUSH_DENIED',
      message: concrete ? gitPushDeniedMessage() : nestedTooDeepDeniedMessage(),
      depthCapped: !concrete,
    };
  }
  return undefined;
}

/** 拒因面文本（守门 block reason 与工具腿数据面同形：`[码] 报文`） */
export function toolLegDenialText(denial: ToolLegDenial): string {
  return `[${denial.code}] ${denial.message}`;
}
