/**
 * fetch 工具渲染器（TUI 对标 Codex 批 3a R120——07 §4.1 L196「web 活动卡动作化
 * 文案经插件渲染腿 renderResult／renderCall 承载」；对标来源 codex
 * tui/src/history_cell/search.rs:83-149 WebSearchCell 摘要形）。
 *
 * 分职：
 * - **卡头恒归宿主**——fetch 不声明 `face`（`fetch→抓取` 名面映射不采，V-0 注⑤
 *   「无映射工具名英文直呈兜底」维持，记有意偏离；卡头参数简述 R17 之二已显 url 值）；
 * - **renderCall** = 在飞期工具进度面板行动作化文案 `• 正在抓取 <url>`（目标 URL
 *   accent 强调——L207 终裁 27 正文强调位）；url 非 string 坏形让位（返回空行集回落）；
 * - **renderResult** = 定稿卡体两行：`  └ 已抓取 <最终 URL> · <状态码>` + 标题
 *   （`<title>` 文本，缺席退正文首个非空行）；isError / aborted / 载荷坏形返回 null
 *   显式让位（终态与中止分档仍归宿主裁决——回落恒在律）。
 * 纯函数：同输入同行集（不缓存不落 durable）。
 */
import type { RendererLine, ToolRenderer } from '../../src/contracts/index.js';

/** renderResult 摘要行帽（码点——护屏；标题/首行超宽 ellipsize `…`） */
const SUMMARY_MAX_CHARS = 120;

/** fetch 结果元信息行解析（plugins/web/tool.ts 结果拼装形：`URL: …` / `Status: …` / `---` 分隔） */
const META_URL_LINE = /^URL: (.*)$/;
const META_STATUS_LINE = /^Status: (\d+)$/;
const HTML_TITLE = /<title[^>]*>([^<]*)<\/title>/i;

/** 文本块抽取（content 未知形宽容——仅取 text 块原文） */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  let out = '';
  for (const block of content) {
    if (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string') out += text;
    }
  }
  return out;
}

/** 单行化 + 帽（标题/首行摘要——折空白、截 `…`） */
function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** 参数 url 宽形取值（非 string 返 ''） */
function urlOf(args: unknown): string {
  if (typeof args !== 'object' || args === null) return '';
  const url = (args as { url?: unknown }).url;
  return typeof url === 'string' ? url : '';
}

/**
 * fetch 工具渲染器工厂（装配位注册——与 exec 内建渲染器同在宿主装配处挂载：
 * 插件渲染腿代码住插件包〔插件表达域〕，注册不依赖 ctx.ui 受局面在场）。
 */
export function createFetchRenderer(): ToolRenderer {
  return {
    renderCall: (call): RendererLine[] => {
      const url = urlOf(call.arguments);
      if (url === '') return [];
      return [[{ text: '• ', tone: 'secondary' }, { text: '正在抓取 ' }, { text: url, tone: 'accent' }]];
    },
    renderResult: (result): RendererLine[] | null => {
      if (result.isError || result.aborted) return null; // 终态与中止分档归宿主——让位
      const text = textOf(result.content);
      if (text === '') return null;
      const lines = text.split('\n');
      let finalUrl = urlOf(result.arguments);
      let status = '';
      let body = '';
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const urlMatch = META_URL_LINE.exec(line);
        if (urlMatch !== null) {
          finalUrl = urlMatch[1]!;
          continue;
        }
        const statusMatch = META_STATUS_LINE.exec(line);
        if (statusMatch !== null) {
          status = statusMatch[1]!;
          continue;
        }
        if (line.trim() === '---') {
          body = lines.slice(i + 1).join('\n');
          break;
        }
      }
      const statusSuffix = status === '' ? '' : ` · ${status}`;
      const head: RendererLine = [{ text: '  └ ' }, { text: `已抓取 ${finalUrl}${statusSuffix}` }];
      // 域名（URL 解析失败诚实缺席）+ 标题（<title> 优先；缺席退正文首个非空行）
      let host = '';
      try {
        host = new URL(finalUrl).hostname;
      } catch {
        host = '';
      }
      const titleMatch = HTML_TITLE.exec(body);
      const summary = titleMatch !== null ? titleMatch[1]! : (body.split('\n').find((l) => l.trim() !== '') ?? '');
      if (summary === '' && host === '') return [head];
      const detail =
        host !== '' && summary !== ''
          ? `${host} · ${oneLine(summary, SUMMARY_MAX_CHARS)}`
          : host || oneLine(summary, SUMMARY_MAX_CHARS);
      return [head, [{ text: '    ' }, { text: detail, tone: 'secondary' }]];
    },
  };
}
