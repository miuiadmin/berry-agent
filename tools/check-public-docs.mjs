#!/usr/bin/env node
/**
 * 公开文档结构查项 v0（07 篇 §7.1 门禁链第五查——2026-12-03；从零自建）。
 *
 * 来由：多泳道合流时 `docs/usage.md` 的冲突块被处置错误，四份截断副本串接
 * 随 PR 合入 dev——三轮独立冷读与 CI 都没有查项可拦，一周后才被发现。本件把
 * 「公开文档结构」做成机器查项，挂进 `lint:topology` 链尾。
 *
 * 六查（`docs/*.md` 逐篇——顶层、不递归）：
 *   1. 一级标题恰一个（ATX `# ` 与 setext 下划线都计）。
 *   2. 二级小节标题不重复（标题文本去首尾空白后比对——副本串接的直接特征）。
 *   3. 无合并冲突标记（`<<<<<<<` / `>>>>>>>` / `|||||||` 起头行恒红；
 *      `=======` 只在冲突区内红——冲突区外它是 setext 一级标题下划线）。
 *   4. 代码围栏成对（开栏与闭栏同字符、闭栏不短于开栏、闭栏不带信息串；
 *      文件结束仍开着即红）。
 *   5. 表格各行与表头列数一致（竖线按未转义且不在反引号代码跨度内切分；
 *      表块 = 以竖线起头的行且次行为分隔行）。
 *   6. `json` 围栏块可解析。
 *
 * 不查内容措辞与时态（词汇门禁的射程）、不查链接目标（文档链接完整性另有查项）。
 *
 * 测试豁免缝：CHECK_PUBLIC_DOCS_ROOT env 注入夹具根（守护炮自测用，07 §7.4 #10）。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { invokedDirectly } from './invoked-directly.mjs';

/** 仓库根（env 根缝缺省真仓——守护炮自测经缝注入夹具根，绝对路径直用） */
const ROOT = process.env.CHECK_PUBLIC_DOCS_ROOT ?? process.cwd();
/** 公开文档目录（相对 ROOT——只收顶层 *.md） */
const DOCS_DIR = 'docs';

/** 围栏开栏行：行首（至多三空格）三个以上同字符反引号或波浪号 + 信息串 */
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/u;
/** 分隔行单元格：可选冒号 + 一个以上连字符 + 可选冒号 */
const SEPARATOR_CELL_RE = /^:?-+:?$/u;
/** 冲突区起头 / 收尾标记（diff3 三形） */
const CONFLICT_EDGE_RE = /^(?:<{7}|>{7}|\|{7})(?: |$)/u;
/** 冲突区分隔行 */
const CONFLICT_MID_RE = /^={7}(?: |$)/u;
/** ATX 标题行 */
const ATX_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/u;
/** setext 下划线行 */
const SETEXT_RE = /^ {0,3}(=+|-+)\s*$/u;

/**
 * 分析单篇 Markdown 的结构。
 * @param {string} text 文档全文
 * @returns {{ errors: string[] }} 问题清单（空 = 结构完好）——每项带 1 基行号
 */
export function analyzeMarkdownStructure(text) {
  const errors = [];
  const lines = text.split('\n');
  /** 开着的围栏：{ char, len, lang, line }；null = 正文态 */
  let fence = null;
  /** 围栏内累积行（json 块解析用） */
  let codeLines = [];
  let h1Count = 0;
  /** 二级标题文本 → 首现行号 */
  const h2Seen = new Map();
  /** 冲突区是否开着（见过 `<<<<<<<` 而未见 `>>>>>>>`） */
  let inConflict = false;
  /** 当前表块：{ cols, line }；null = 不在表块内 */
  let table = null;
  /** 上一正文行（setext 判定用）：{ text, line }；null = 上一行空或非正文 */
  let prevProse = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const no = i + 1;
    // —— 围栏态：只认闭栏，其余行都是代码 ——
    if (fence !== null) {
      const m = FENCE_RE.exec(line);
      if (m !== null && m[1][0] === fence.char && m[1].length >= fence.len && m[2].trim() === '') {
        if (fence.lang === 'json' && !tryJson(codeLines.join('\n'))) {
          errors.push(`${fence.line + 1}: json 围栏块不可解析`);
        }
        fence = null;
        codeLines = [];
      } else {
        codeLines.push(line);
      }
      continue;
    }
    // —— 冲突标记 ——
    if (CONFLICT_EDGE_RE.test(line)) {
      errors.push(`${no}: 残留合并冲突标记`);
      inConflict = line.startsWith('<');
      prevProse = null;
      table = null;
      continue;
    }
    if (inConflict && CONFLICT_MID_RE.test(line)) {
      errors.push(`${no}: 残留合并冲突分隔行`);
      continue;
    }
    // —— 围栏开栏 ——
    const open = FENCE_RE.exec(line);
    if (open !== null) {
      fence = { char: open[1][0], len: open[1].length, lang: open[2].trim().toLowerCase(), line: i };
      codeLines = [];
      prevProse = null;
      table = null;
      continue;
    }
    // —— 表格行 ——
    const trimmed = line.trimStart();
    if (trimmed.startsWith('|')) {
      if (table === null) {
        const next = lines[i + 1];
        if (next !== undefined && isSeparatorRow(next) && countCells(trimmed) > 0) {
          table = { cols: countCells(trimmed), line: no };
        }
      } else if (countCells(trimmed) !== table.cols) {
        errors.push(`${no}: 表格列数 ${countCells(trimmed)} 与表头（第 ${table.line} 行）的 ${table.cols} 不一致`);
      }
      prevProse = null;
      continue;
    }
    table = null;
    // —— ATX 标题 ——
    const atx = ATX_RE.exec(line);
    if (atx !== null) {
      const level = atx[1].length;
      const title = (atx[2] ?? '').trim();
      if (level === 1) h1Count += 1;
      if (level === 2) noteH2(h2Seen, title, no, errors);
      prevProse = null;
      continue;
    }
    if (trimmed === '') {
      prevProse = null;
      continue;
    }
    // —— setext 下划线：紧随正文行 ——
    const setext = SETEXT_RE.exec(line);
    if (setext !== null && prevProse !== null) {
      if (setext[1][0] === '=') h1Count += 1;
      else noteH2(h2Seen, prevProse.text, prevProse.line, errors);
      prevProse = null;
      continue;
    }
    prevProse = isProseLine(trimmed) ? { text: trimmed, line: no } : null;
  }
  if (fence !== null) errors.push(`${fence.line + 1}: 代码围栏未闭合`);
  if (h1Count !== 1) errors.push(`0: 一级标题应恰有一个，实为 ${h1Count}`);
  return { errors };
}

/**
 * 记一个二级标题；重名即报。
 * @param {Map<string, number>} seen 已见标题表
 * @param {string} title 标题文本
 * @param {number} line 行号
 * @param {string[]} errors 问题清单（就地追加）
 */
function noteH2(seen, title, line, errors) {
  const first = seen.get(title);
  if (first !== undefined) errors.push(`${line}: 二级小节标题重复「${title}」（首现第 ${first} 行）`);
  else seen.set(title, line);
}

/**
 * json 文本可否解析。
 * @param {string} text 文本
 * @returns {boolean} 判定
 */
function tryJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 是否表格分隔行（竖线起头、每格都是 `---` / `:-:` 形、至少一格）。
 * @param {string} line 整行
 * @returns {boolean} 判定
 */
function isSeparatorRow(line) {
  const t = line.trimStart();
  if (!t.startsWith('|')) return false;
  const cells = splitCells(t);
  return cells.length > 0 && cells.every((c) => SEPARATOR_CELL_RE.test(c.trim()));
}

/**
 * 表格列数。
 * @param {string} trimmed 已去行首空白的行
 * @returns {number} 列数
 */
function countCells(trimmed) {
  return splitCells(trimmed).length;
}

/**
 * 按未转义且不在反引号代码跨度内的竖线切单元格（GFM：行首与行尾竖线是围边）。
 * @param {string} t 已去行首空白的行
 * @returns {string[]} 单元格
 */
function splitCells(t) {
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (ch === '\\' && t[i + 1] === '|') {
      cur += '|';
      i += 1;
    } else if (ch === '`') {
      inCode = !inCode;
    } else if (ch === '|' && !inCode) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  if (t.startsWith('|')) cells.shift();
  if (t.endsWith('|') && !t.endsWith('\\|')) cells.pop();
  return cells;
}

/**
 * 是否可作 setext 标题的正文行（排除会与别的块语法混淆的起头）。
 * @param {string} trimmed 已去行首空白的行
 * @returns {boolean} 判定
 */
function isProseLine(trimmed) {
  return !/^[-*+>]|\d+[.)]/u.test(trimmed) && !CONFLICT_MID_RE.test(trimmed);
}

/**
 * 逐篇检查公开文档。
 * @returns {string[]} 问题清单（每项「相对路径:行号: 说明」）
 */
export function checkPublicDocs() {
  const dir = join(ROOT, DOCS_DIR);
  if (!existsSync(dir)) return [`${DOCS_DIR}/: 目录不存在`];
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort();
  if (files.length === 0) return [`${DOCS_DIR}/: 无 Markdown 文档`];
  const problems = [];
  for (const name of files) {
    const { errors } = analyzeMarkdownStructure(readFileSync(join(dir, name), 'utf8'));
    for (const e of errors) problems.push(`${DOCS_DIR}/${name}:${e}`);
  }
  return problems;
}

function main() {
  const problems = checkPublicDocs();
  if (problems.length > 0) {
    console.error(`公开文档结构查项：${problems.length} 处问题——`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  const count = readdirSync(join(ROOT, DOCS_DIR)).filter((name) => name.endsWith('.md')).length;
  console.log(`公开文档结构查项：docs/ ${count} 篇结构完好`);
}

// CLI 入口守卫单源件（被 import 时不执行——测试面直接调 analyzeMarkdownStructure / checkPublicDocs）
if (invokedDirectly(import.meta.url)) {
  main();
}
