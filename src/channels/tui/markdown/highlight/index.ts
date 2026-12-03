/**
 * 高亮件聚合出口（07 §4.1 R1——批 10h）。
 *
 * `highlight(code, language)` 全量入口 + `tokenizeLine(line, spec, carryIn)`
 * 增量单行入口（41 轮件 II——开栏代码块逐行续算；同 transducer 单源）。
 * 未知语言 `resolveSpec` 返 **null**（消费方诚实退单色——不发明半高亮）。
 * 围栏开栏期经 tokenizeLine 增量高亮（闭栏才走 highlight 全量——流式防
 * 闪烁律在消费方 markdown 件）。
 *
 * R08 扩语言（2026-12-02 TUI 对标 Codex 批——07 篇 L207 注）：别名表增 13
 * 语言（语言名 + 文件扩展名双域键——languageForPath 直查同表）；对标来源
 * codex render/highlight.rs find_syntax 补丁别名（csharp/c-sharp→c#、cu/cuh/
 * cppm/cxxm/ixx→cpp、golang、python3、shell）全对位。
 */
import { tokenize } from './scan.js';
import type { HighlightToken, LanguageSpec } from './scan.js';
import {
  BASH_SPEC,
  CPP_SPEC,
  CSHARP_SPEC,
  CSS_SPEC,
  C_SPEC,
  DOCKER_SPEC,
  GO_SPEC,
  HTML_SPEC,
  JAVA_SPEC,
  JS_SPEC,
  JSON_SPEC,
  KOTLIN_SPEC,
  LUA_SPEC,
  MAKE_SPEC,
  MARKDOWN_SPEC,
  PHP_SPEC,
  PYTHON_SPEC,
  RUBY_SPEC,
  RUST_SPEC,
  R_SPEC,
  SQL_SPEC,
  SWIFT_SPEC,
  TOML_SPEC,
  TS_SPEC,
  YAML_SPEC,
} from './languages.js';

export type { CarryState, HighlightToken, LanguageSpec, TokenType } from './scan.js';
export { tokenize, tokenizeLine, tokenStyle } from './scan.js';

/** 别名 → 语言表（键 = 小写归一形；表本体 languages.ts 单源） */
const ALIASES: Readonly<Record<string, LanguageSpec>> = {
  ts: TS_SPEC,
  tsx: TS_SPEC,
  typescript: TS_SPEC,
  mts: TS_SPEC,
  js: JS_SPEC,
  jsx: JS_SPEC,
  javascript: JS_SPEC,
  mjs: JS_SPEC,
  cjs: JS_SPEC,
  json: JSON_SPEC,
  jsonc: JSON_SPEC,
  python: PYTHON_SPEC,
  py: PYTHON_SPEC,
  python3: PYTHON_SPEC,
  bash: BASH_SPEC,
  sh: BASH_SPEC,
  shell: BASH_SPEC,
  zsh: BASH_SPEC,
  console: BASH_SPEC,
  markdown: MARKDOWN_SPEC,
  md: MARKDOWN_SPEC,
  sql: SQL_SPEC,
  psql: SQL_SPEC,
  mysql: SQL_SPEC,
  sqlite: SQL_SPEC,
  yaml: YAML_SPEC,
  yml: YAML_SPEC,
  go: GO_SPEC,
  golang: GO_SPEC,
  rust: RUST_SPEC,
  rs: RUST_SPEC,
  css: CSS_SPEC,
  scss: CSS_SPEC,
  less: CSS_SPEC,
  html: HTML_SPEC,
  htm: HTML_SPEC,
  xml: HTML_SPEC,
  svg: HTML_SPEC,
  // R08 扩语言别名（语言名 + 扩展名；cu/cuh/cppm/cxxm/ixx 归 cpp——对标来源
  // codex CUDA 与 C++ 模块接口扩展名补丁同律）
  java: JAVA_SPEC,
  c: C_SPEC,
  h: C_SPEC,
  cpp: CPP_SPEC,
  'c++': CPP_SPEC,
  cc: CPP_SPEC,
  cxx: CPP_SPEC,
  hpp: CPP_SPEC,
  hh: CPP_SPEC,
  hxx: CPP_SPEC,
  cu: CPP_SPEC,
  cuh: CPP_SPEC,
  cppm: CPP_SPEC,
  cxxm: CPP_SPEC,
  ixx: CPP_SPEC,
  csharp: CSHARP_SPEC,
  'c-sharp': CSHARP_SPEC,
  'c#': CSHARP_SPEC,
  cs: CSHARP_SPEC,
  kotlin: KOTLIN_SPEC,
  kt: KOTLIN_SPEC,
  kts: KOTLIN_SPEC,
  swift: SWIFT_SPEC,
  ruby: RUBY_SPEC,
  rb: RUBY_SPEC,
  php: PHP_SPEC,
  toml: TOML_SPEC,
  lua: LUA_SPEC,
  r: R_SPEC,
  makefile: MAKE_SPEC,
  make: MAKE_SPEC,
  mk: MAKE_SPEC,
  dockerfile: DOCKER_SPEC,
  docker: DOCKER_SPEC,
};

/**
 * 语言名/别名归一 → 语言表（未知语言 null——退单色判据）。
 *
 * 41 轮件 II 起公开：开栏增量消费方（block-rows 开栏路）与全量 highlight
 * 同一归一单源。归一形：去空白 + 小写（` ` `` ```ts ``、`TypeScript` 同达）。
 */
export function resolveSpec(language: string | undefined): LanguageSpec | null {
  if (language === undefined) return null;
  const key = language.trim().toLowerCase();
  // 原型链键防御：避免 ```constructor / ```toString 等命中 Object.prototype 导致渲染崩退
  return Object.hasOwn(ALIASES, key) ? ALIASES[key]! : null;
}

/**
 * 代码 → token 流（未知语言 null——退单色判据；闭栏全量路）。
 */
export function highlight(code: string, language: string | undefined): HighlightToken[] | null {
  const spec = resolveSpec(language);
  return spec === null ? null : tokenize(code, spec);
}

/**
 * 路径 → 高亮语言名（挖掘 39 轮件 I——diff 段体语法着色入口）：末点扩展名
 * 小写**直查 ALIASES**（键域本混容扩展名键——tsx/mjs/cjs/py/sh/yml/rs 在册；
 * 命中即返回键名本身作 language 形，一跳零新表）。无点/首点隐藏文件形/未知
 * 扩展名返 undefined——消费方诚实退现状零行为变（不发明半高亮）。
 */
export function languageForPath(path: string): string | undefined {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const base = path.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return undefined; // 无扩展名 / 首点形（.gitignore 族）缺席
  const ext = base.slice(dot + 1).toLowerCase();
  return Object.hasOwn(ALIASES, ext) ? ext : undefined;
}

/* ---------------- R115 ③：高亮上限短路（codex render/highlight.rs:652-667） ---------------- */

/** 跳过高亮的总字节帽（512 KiB——避免超大输入的内存与 CPU 开销） */
export const MAX_HIGHLIGHT_BYTES = 512 * 1024;

/** 跳过高亮的总行数帽（10 000 行） */
export const MAX_HIGHLIGHT_LINES = 10_000;

/**
 * 高亮上限判定（R115 ③）：总字节 > 512 KiB 或总行数 > 10 000 → 消费方整段
 * 跳过高亮退单色（对标来源 codex exceeds_highlight_limits——循环逐行高亮的
 * 调用方先按聚合量预判）。消费位 = 工具卡 diff 段体语法着色。
 */
export function exceedsHighlightLimits(totalBytes: number, totalLines: number): boolean {
  return totalBytes > MAX_HIGHLIGHT_BYTES || totalLines > MAX_HIGHLIGHT_LINES;
}
