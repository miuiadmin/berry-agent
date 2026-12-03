#!/usr/bin/env node
/**
 * api-decls Face 派生 .d.ts 生成器（03 篇 §8.9「手稳件升生成物」——
 * 2026-09-05 API 治理批 2）。
 *
 * 生成对象 = `api-decls/berry-agent-llm.d.ts` 全文：declare 行键集从【提交位
 * 面快照】的对应模块域派生（快照的 llm 域又源自 providerApiFace 运行时键集
 * ——jiti 单源，与 loader 注入物同物）。修前这类文件靠人肉记忆与 Face 对齐：
 * Face 加键后 drift 红只指引快照，手稳件加行零闸（插件作者类型面缺键、编译期
 * 才撞）。
 *
 * 三消费面同一渲染函数（生成器纪律——drift 判定与人工再生天然同源）：
 * - check-api 查 8（生成物 drift）：committed 文件 ≠ renderFaceDecls(快照)
 *   即红——键集漂移结构性不可达；
 * - CLI `--write`：再生成落盘（Face 变更工作流 = 抽取器 --write → 本件 --write）；
 * - tools/emit-api-decls.mjs（构建子步）：declareKeysOf 复用做 dist 拷贝后的
 *   键集双向对账（Face 运行时键 ⇄ 拷贝件 declare 键）。
 *
 * sqlite 键规格随 persist SqliteFace 落码批增列 FACE_DECL_SPECS（同笔补快照
 * 域 + emit 对账源 + paths 模板行，03 篇 §8.3 批 2 落码注记）。
 *
 * env 缝：CHECK_API_SNAPSHOT 与 check-api 同名同语义（回归锁换片位，不动真身）。
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 仓库根（脚本位置上一级） */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
/** 生成物目录（随包分发件——committed，查 8 守护对象） */
export const API_DECLS_DIR = join(REPO_ROOT, 'api-decls');

/**
 * Face 派生文件的生成规格（头注为公开产物面文案——零知识域指路，查 10 面）。
 * alias = 类型别名行（llm 的 typeof 派生形）；typeRef = declare 行索引访问的
 * 前缀类型名。
 */
export const FACE_DECL_SPECS = [
  {
    fileName: 'berry-agent-llm.d.ts',
    module: 'berry-agent/llm',
    importName: 'providerApiFace',
    importSpec: '../llm/provider-face.js',
    alias: 'type Face = typeof providerApiFace;',
    typeRef: 'Face',
    header: [
      '虚拟模块 `berry-agent/llm` 的类型面（pi-ai provider 工厂族）。',
      '',
      '运行时注入物 = llm 模块 providerApiFace 对象（键即导出面）；类型面以 indexed',
      'access 从同一对象派生——单源不重抄签名。宿主类型锚 = dist/llm/provider-face.d.ts',
      '（tsconfig.api.json 发射；其 pi-ai 类型引用经宿主依赖链解析）。',
    ],
  },
];

/**
 * 从面快照渲染 Face 派生 .d.ts 全文（纯函数——查 8 与 CLI 同源）。
 * @param {{ exports: Array<{ module: string, symbol: string }> }} surface 面快照（提交位）
 * @returns {Map<string, string>} 文件名 → 全文（生成物定格形态：恰一尾换行）
 */
export function renderFaceDecls(surface) {
  const out = new Map();
  for (const spec of FACE_DECL_SPECS) {
    // 键集 = 快照对应模块域符号（快照恒按 module/symbol 双键排序——declare 行
    // 即字典序，重生成序稳定）
    const keys = surface.exports.filter((e) => e.module === spec.module).map((e) => e.symbol);
    if (keys.length === 0) {
      throw new Error(`renderFaceDecls：快照 ${spec.module} 域零导出（快照漂移或模块名漂移——先跑抽取器 --write）`);
    }
    const lines = [];
    lines.push('/**');
    // 空串 = 注释空行（裸 ` *` 无尾随空格）
    for (const h of spec.header) lines.push(h === '' ? ' *' : ` * ${h}`);
    lines.push(' *');
    lines.push(' * 本文件由 tools/generate-api-decls.mjs 生成（declare 行从面快照 Face 键集派生）——勿手编。');
    lines.push(' */');
    lines.push(`import type { ${spec.importName} } from '${spec.importSpec}';`);
    lines.push('');
    if (spec.alias !== null) {
      lines.push(spec.alias);
      lines.push('');
    }
    for (const k of keys) lines.push(`export declare const ${k}: ${spec.typeRef}['${k}'];`);
    out.set(spec.fileName, lines.join('\n') + '\n');
  }
  return out;
}

/**
 * .d.ts 文本的 declare 行键集提取（emit-api-decls 键集双向对账共用——两消费面
 * 同一识别形 `export declare const 名:` 逐行）。
 * @param {string} dtsText .d.ts 全文
 * @returns {string[]} declare 键（出现序）
 */
export function declareKeysOf(dtsText) {
  return [...dtsText.matchAll(/^export declare const (\w+):/gm)].map((m) => m[1]);
}

/* ---------------- CLI 薄壳（--write 落盘；缺省逐件打印键数摘要） ---------------- */

// CLI 直跑判定：tools/invoked-directly.mjs 单源（两侧各取 realpath——经符号链接路径调用不静默跳过）
// CLI 入口守卫单源件：按本件**真身**路径动态引入（2026-12-03 工具脚本入口守卫单源化批）——
// `--preserve-symlinks-main` 下经符号链接路径调用时 import.meta.url 是链接路径，静态相对 import
// 会按链接所在目录解析而找不到守卫件；本件此前零相对 import、两种模式下都能执行，单源化不引入
// 新的加载失败形（已有相对 import 的工具脚本用静态 import——该调用形对它们本就不可加载）
const { invokedDirectly } = await import(
  pathToFileURL(join(dirname(realpathSync(fileURLToPath(import.meta.url))), 'invoked-directly.mjs')).href
);
if (invokedDirectly(import.meta.url)) {
  const snapshotPath =
    process.env.CHECK_API_SNAPSHOT !== undefined
      ? resolve(REPO_ROOT, process.env.CHECK_API_SNAPSHOT)
      : join(REPO_ROOT, 'src/contracts/api-surface.json');
  const surface = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  for (const [fileName, text] of renderFaceDecls(surface)) {
    const path = join(API_DECLS_DIR, fileName);
    if (process.argv.includes('--write')) {
      writeFileSync(path, text);
      console.log(`api-decls/${fileName} 已再生（declare ${declareKeysOf(text).length} 键——查 8 守护对象）`);
    } else {
      console.log(`api-decls/${fileName}：declare ${declareKeysOf(text).length} 键（--write 落盘）`);
    }
  }
}
