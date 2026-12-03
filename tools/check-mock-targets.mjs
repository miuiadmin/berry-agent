#!/usr/bin/env node
/**
 * mock 目标检查器 v0（研究档 E13——「mock 只停模型层/零行为替身」纪律的机器执法）。
 *
 * 现状健康面（挖掘 33 轮 [C-2] 复盘点）：node 轨测试 vi.mock 六处五目标全
 * passthrough 单点形（白名单表内逐处注缺席原因）——新增行为级 vi.mock 由
 * 自举真仓腿（tools/check-mock-targets.test.mjs——白名单漂移即 npm test 面
 * 红，2026-10-13 起）+ 本件双查机器拦截：
 *   1. 目标白名单——vi.mock 首参目标须在 MOCK_TARGET_WHITELIST（扩展白名单
 *      须同批注缺席原因——见下方表内注）；
 *   2. passthrough 形加严——工厂体必须含 importOriginal 调用与 ...actual
 *      spread（凡整体替身/零工厂 automock/无 spread 即红）。
 *
 * 管辖面：node 轨 *.test.ts（src/** 与 packages/berry-agent-sdk/**）。webui
 * -client 轨 *.test.tsx 的 api 模块全桩是已立的 SPA 组件测试法（jsdom 环境，
 * app.test.tsx 头注自述），不在「宿主面替身」纪律射程——不扫 .tsx。
 *
 * 独立 script（npm run lint:mocks）——按纪律不并入 lint:topology/四门禁；
 * 配套自举 tools/check-mock-targets.test.mjs（vitest node 轨——vitest.config
 * .ts include 逐件点名在册，查 12 纪律同先例；含真仓零违规腿：白名单漂移
 * 在 npm test 面即红，防执法件红态静默〔挖掘 33 轮前红态曾静默 15 天〕）。
 *
 * 已知保守近似（承 check-vocab 同向律）：注释剥离器不识别正则字面量——正则
 * 文本内含 // 形会使该行尾进入假注释态（漏报方向，宁漏不误咬）。
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 仓库根（脚本自身位推根；env 根缝留给自举测试注入夹具根） */
const REPO_ROOT = process.env.CHECK_MOCKS_ROOT ?? fileURLToPath(new URL('..', import.meta.url));

/**
 * vi.mock 目标白名单（现状十目标——十九处消费，均 passthrough 单点形）：
 * - 'node:crypto'：pipeline-spill-eexist.test.ts 单点钉值 randomBytes（铸名可
 *   预知——EEXIST 竞态复现的确定性面，非行为替身）；
 * - '../../plugins/issue/index.js'：run-issue-verify(.env).test.ts 捕获缝 ×2
 *   （spread 全真导出 + 记录后原样转发——零行为替身，捕获装配位生产闭包
 *   本体；④批量迁移 B 腿随迁——原 '../issue/index.js' 位）；
 * - './visual-lines.js'：editor-model.test.ts 计数缝（spread 全真导出 +
 *   buildVisualLineMap 计数后原样转发——perf 锁「同 state 双调底层只建一
 *   次」；ef390dc 引入缺席未注，挖掘 33 轮补册）；
 * - '../channels/index.js'：tui-entry.test.ts barrel 捕获缝（issue barrel
 *   先例同形——spread + CapturingTuiBackend 继承真身捕获 todoFor 注入闭
 *   包；27e7a33 引入缺席未注，挖掘 33 轮补册）；
 * - 'node:fs'：secret-box.race.test.ts 单函数谎报注入（existsSync 只对密钥
 *   文件谎报——败者窗竞态复现的确定性面，其余路径真身直通非整体替身；
 *   23d5f04 引入缺席未注，挖掘 33 轮补册）；
 * - '../blocks/word-diff.js'：diff-viewer.test.ts 计数缝（visual-lines 先例
 *   同形——spread 全真导出 + diffWords 计数后原样转发，perf 锁「组体缓存命中
 *   零 DP 重跑」；挖掘 50 轮件 A 随批入册）；
 * - 'node:child_process'：native-clipboard.test.ts / tui-backend.test.ts
 *   击杀通道锁 ×2（59 轮件D 随批入册——断言 spawnSync 第三参帽与杀通道：
 *   vi.hoisted 共享桩缺省全参透传真身 + mockImplementationOnce 即弃，零行为
 *   替身（native-clipboard 7/7、tui-backend 480/480 全绿实证零附带）；两处
 *   皆通道后端「真身工厂」导出面——不加注入缝参免改产码签名（与 59 轮件C
 *   dangerPushBranch execFileImpl 注入缝分立裁量：彼为 host 内部函数转导出
 *   顺带缝、此为后端工厂导出面零参形），与 node:crypto/fs 先例同族）；消费
 *   面 60 轮件E 扩二（×2 → ×4）：cron-backend.test.ts（锁件内私有缺省
 *   crontab 执行器——deps.execCrontab 注入面只替执行器本身，锁缺省真身须
 *   文件级截获，native-clipboard 裁量同形）、spawn.test.ts（exec 件管线
 *   核心——readCmdlineSync 已公共导出，改签名侵公共面故文件级截获；
 *   passthrough 缺省全参透传、spawn 恒真身，既有真进程用例零附带实证）；
 * - '../../plugins/exec/edit-lock.js'：锁重试短帽缝 ×5（76 轮件6——boot-
 *   failures / plugin-install / plugin-store / plugin-uninstall / marketplace-
 *   cmd 各一：spread 全真导出 + withEditLock 原样转发仅注短帽末参（1ms × 2，
 *   经 76 轮件6 重试常量注入面），零行为替身——锁协议全真身，仅锁忙重试
 *   等待从缺省 100ms × 20 真等缩至毫秒级；host 写者族签名无 options 透传
 *   位（03 §5.3 76 轮批注只定形原语面），改产码签名侵多写者公开面故文件
 *   级截获——59 轮 native-clipboard「免改产码签名」裁量同形）；
 * - '../../../plugins/exec/edit-lock.js'：同上锁重试短帽缝 ×2（plugin-market
 *   add/update——74 轮件2 源清单锁忙用例，裁量同上条，仅路径深度差）；
 * - './edit-lock.js'：同上锁重试短帽缝·异步形 ×1（exec registry.test.ts
 *   ——74 轮件1 登记簿锁忙跳过用例，withEditLockAsync 原样转发注短帽，
 *   裁量同上条）；
 * 扩展本表须同批注缺席原因（为何该目标允许文件级 vi.mock）。
 */
const MOCK_TARGET_WHITELIST = new Set([
  'node:crypto',
  '../../plugins/issue/index.js',
  './visual-lines.js',
  '../channels/index.js',
  'node:fs',
  '../blocks/word-diff.js',
  'node:child_process',
  '../../plugins/exec/edit-lock.js',
  '../../../plugins/exec/edit-lock.js',
  './edit-lock.js',
]);

/**
 * 剥注释保行位（字符串感知单趟状态机）：注释字符替换为空白、换行原样保留
 * （行号可算）；字符串字面量原样保留（vi.mock 目标是字符串——不能抹）。
 * 状态：code / 行注释 / 块注释 / 单引号 / 双引号 / 模板串（${} 嵌套回 code）。
 * @param {string} text 源文本
 * @returns {string} 同行数文本（注释位变空白）
 */
export function stripComments(text) {
  const out = [];
  const tplStack = []; // 模板串插值栈：true = 在模板串字面量内，false = 在 ${} 表达式内
  let state = 'code';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '\n') {
      out.push('\n');
      // 行注释遇换行即收（其余状态换行原样过）
      if (state === 'line-comment') state = 'code';
      continue;
    }
    switch (state) {
      case 'line-comment':
        out.push(' ');
        break;
      case 'block-comment':
        out.push(' ');
        if (c === '*' && next === '/') {
          out.push(' ');
          i++;
          state = 'code';
        }
        break;
      case 'single':
        out.push(c);
        if (c === '\\') {
          out.push(next ?? ' ');
          i++;
        } else if (c === "'") state = 'code';
        break;
      case 'double':
        out.push(c);
        if (c === '\\') {
          out.push(next ?? ' ');
          i++;
        } else if (c === '"') state = 'code';
        break;
      case 'template':
        out.push(c);
        if (c === '\\') {
          out.push(next ?? ' ');
          i++;
        } else if (c === '`') {
          tplStack.pop();
          state = tplStack.length === 0 || tplStack[tplStack.length - 1] === false ? 'code' : 'template';
        } else if (c === '$' && next === '{') {
          out.push('{');
          i++;
          tplStack.push(false); // 进入插值表达式
          state = 'code';
        }
        break;
      case 'code':
      default: {
        if (c === '/' && next === '/') {
          out.push('  ');
          i++;
          state = 'line-comment';
        } else if (c === '/' && next === '*') {
          out.push('  ');
          i++;
          state = 'block-comment';
        } else if (c === "'") {
          out.push(c);
          state = 'single';
        } else if (c === '"') {
          out.push(c);
          state = 'double';
        } else if (c === '`') {
          out.push(c);
          tplStack.push(true);
          state = 'template';
        } else if (c === '}' && tplStack.length > 0 && tplStack[tplStack.length - 1] === false) {
          // 插值表达式收口——弹插位标记回到模板串字面量态（模板自身标记仍在栈下）
          out.push(c);
          tplStack.pop();
          state = 'template';
        } else {
          out.push(c);
        }
        break;
      }
    }
  }
  return out.join('');
}

/**
 * 剥注释后文本的偏移 → 行号（1 基——换行保位可直接数）。
 * @param {string} stripped 剥离后文本
 * @param {number} offset 字符偏移
 * @returns {number}
 */
function lineOf(stripped, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < stripped.length; i++) {
    if (stripped[i] === '\n') line++;
  }
  return line;
}

/**
 * 从 vi.mock( 起始开括号做括号配平，取整个调用的闭合偏移。
 * @param {string} stripped 剥注释文本
 * @param {number} openPos '(' 偏移
 * @returns {number} ')' 偏移（-1 = 未配平——语法坏形，视为到文末）
 */
function balanceParen(stripped, openPos) {
  let depth = 0;
  for (let i = openPos; i < stripped.length; i++) {
    const c = stripped[i];
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * 单文件执法：抽全部 vi.mock 调用并逐条两查（目标白名单 + passthrough 形）。
 * @param {string} text 源文本（原样——本函数内剥注释）
 * @returns {Array<{line: number, message: string}>} 违规清单（空 = 干净）
 */
export function scanViolations(text) {
  const stripped = stripComments(text);
  const violations = [];
  const callRe = /\bvi\s*\.\s*mock\s*\(/g;
  for (const match of stripped.matchAll(callRe)) {
    const openPos = match.index + match[0].length - 1;
    const closePos = balanceParen(stripped, openPos);
    const callText = stripped.slice(openPos + 1, closePos === -1 ? stripped.length : closePos);
    const line = lineOf(stripped, match.index);

    // 首参目标：须为字符串字面量（动态目标不可对拍——fail-closed 即红）
    const targetMatch = callText.match(/^\s*(['"])([^'"]+)\1/);
    if (targetMatch === null) {
      violations.push({ line, message: 'vi.mock 目标非字符串字面量（动态目标不可对拍）' });
      continue;
    }
    const target = targetMatch[2];
    const rest = callText.slice(targetMatch[0].length);

    // 查 1：目标白名单
    if (!MOCK_TARGET_WHITELIST.has(target)) {
      violations.push({
        line,
        message: `vi.mock 目标不在白名单：'${target}'（扩展白名单须同批注缺席原因——见 MOCK_TARGET_WHITELIST 表注）`,
      });
      continue;
    }
    // 查 2：passthrough 形——零工厂（automock=全行为替身）或工厂体缺
    // importOriginal 调用 / ...actual spread 均红
    const factoryMatch = rest.match(/^\s*,\s*([\s\S]*)$/);
    if (factoryMatch === null) {
      violations.push({
        line,
        message: `vi.mock('${target}') 零工厂（automock = 全行为替身）——passthrough 单点形才可入白名单`,
      });
      continue;
    }
    const factory = factoryMatch[1];
    const hasImportOriginal = /\bimportOriginal\b/.test(factory);
    const hasActualSpread = /\.\.\.\s*actual\b/.test(factory);
    if (!hasImportOriginal || !hasActualSpread) {
      violations.push({
        line,
        message: `vi.mock('${target}') 工厂非 passthrough 形（须含 importOriginal 调用 + ...actual spread——文件级行为替身与「mock 只停模型层」纪律冲突）`,
      });
    }
  }
  return violations;
}

/**
 * 递归收集测试文件（node 轨 .test.ts——跳过 node_modules/dist 产物位）。
 * @param {string} root 根目录
 * @param {string} dir 相对子目录（'src' | 'packages/berry-agent-sdk'）
 * @returns {string[]} 绝对路径列表
 */
function collectTestFiles(root, dir) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  const skip = new Set(['node_modules', 'dist', 'out']);
  const out = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      const p = join(d, entry);
      if (statSync(p).isDirectory()) {
        if (!skip.has(entry)) walk(p);
      } else if (entry.endsWith('.test.ts')) {
        out.push(p);
      }
    }
  };
  walk(abs);
  return out;
}

/**
 * 全仓执法入口。
 * @returns {Array<{file: string, line: number, message: string}>}
 */
export function checkTree(root = REPO_ROOT) {
  const found = [];
  // 件区树入执法面（2026-10-17 ④试点件迁移落码批：plugins/<id>/ 测试随迁
  // ——mock 只停模型层纪律两区同受执法）
  for (const dir of ['src', 'packages/berry-agent-sdk', 'plugins']) {
    for (const file of collectTestFiles(root, dir)) {
      const violations = scanViolations(readFileSync(file, 'utf8'));
      for (const v of violations) found.push({ file: relative(root, file), line: v.line, message: v.message });
    }
  }
  return found;
}

/* ---------------- CLI 面（独立 script 消费——自举测试走纯函数导入） ---------------- */

// CLI 入口守卫单源件：按本件**真身**路径动态引入（2026-12-03 工具脚本入口守卫单源化批）——
// `--preserve-symlinks-main` 下经符号链接路径调用时 import.meta.url 是链接路径，静态相对 import
// 会按链接所在目录解析而找不到守卫件；本件此前零相对 import、两种模式下都能执行，单源化不引入
// 新的加载失败形（已有相对 import 的工具脚本用静态 import——该调用形对它们本就不可加载）
const { invokedDirectly } = await import(
  pathToFileURL(join(dirname(realpathSync(fileURLToPath(import.meta.url))), 'invoked-directly.mjs')).href
);
if (invokedDirectly(import.meta.url)) {
  const violations = checkTree();
  if (violations.length > 0) {
    console.error(
      `lint:mocks：${violations.length} 处文件级 vi.mock 违规（mock 只停模型层——passthrough 单点形才可入白名单）：`,
    );
    for (const v of violations) console.error(`  ${v.file}:${v.line}  ${v.message}`);
    process.exit(1);
  }
  const count =
    collectTestFiles(REPO_ROOT, 'src').length +
    collectTestFiles(REPO_ROOT, 'packages/berry-agent-sdk').length +
    collectTestFiles(REPO_ROOT, 'plugins').length;
  console.log(`lint:mocks：干净（vi.mock 目标白名单 + passthrough 形两查过——扫描 ${count} 个 node 轨测试文件）`);
}
