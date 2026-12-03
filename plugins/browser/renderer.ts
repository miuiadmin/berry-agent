/**
 * browser 工具面渲染器（TUI 对标 Codex 批 3a R120——07 §4.1 L196「web 活动卡动作化
 * 文案经插件渲染腿承载」；对标来源 codex `Opened page` 动词头）。
 *
 * - **navigate**：声明 `face: { verb: '打开', targetArg: 'url' }`（宿主渲染卡头
 *   `✓ 打开 <url>`——终态符号与中止分档仍归宿主裁决）+ renderCall `• 正在打开 <url>`
 *   + renderResult 首行摘要（结果文本单行化）；isError / aborted 让位；
 * - **click / type / press**：renderCall 动作化在飞文案（目标 selector / 文本 /
 *   键名）；renderResult 让位（结果多行结构文本归宿主窗）。
 * 纯函数：同输入同行集。注册位 = 宿主装配处（与 exec 内建渲染器同位——插件渲染腿
 * 代码住插件包〔插件表达域〕，注册不依赖 ctx.ui 受局面在场）。
 */
import type { RendererLine, ToolRenderer } from '../../src/contracts/index.js';

/** 参数键宽形取值（非 string 返 ''） */
function strArg(args: unknown, key: string): string {
  if (typeof args !== 'object' || args === null) return '';
  const value = (args as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

/** 文本块抽取（content 未知形宽容） */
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

/** 在飞行速构（`• ` + 动词 + 目标 accent） */
function callLine(verb: string, target: string): RendererLine[] {
  if (target === '') return [];
  return [[{ text: '• ', tone: 'secondary' }, { text: `${verb} ` }, { text: target, tone: 'accent' }]];
}

/** navigate 渲染器（face + renderCall + renderResult 首行摘要） */
function navigateRenderer(): ToolRenderer {
  return {
    face: { verb: '打开', targetArg: 'url' },
    renderCall: (call) => callLine('正在打开', strArg(call.arguments, 'url')),
    renderResult: (result) => {
      if (result.isError || result.aborted) return null;
      const text = textOf(result.content).replace(/\s+/g, ' ').trim();
      return text === '' ? null : [[{ text: '  └ ' }, { text: text.slice(0, 160) }]];
    },
  };
}

/** click 渲染器（在飞动作文案——消费真实参数键 `ref`；定稿让位） */
function clickRenderer(): ToolRenderer {
  return {
    renderCall: (call) => callLine('正在点击', strArg(call.arguments, 'ref')),
    renderResult: () => null,
  };
}

/** type 渲染器（在飞动作文案——文本目标引号包裹可辨） */
function typeRenderer(): ToolRenderer {
  return {
    renderCall: (call) => {
      const text = strArg(call.arguments, 'text');
      return text === '' ? [] : callLine('正在输入', `「${text.slice(0, 60)}」`);
    },
  };
}

/** press 渲染器（在飞动作文案） */
function pressRenderer(): ToolRenderer {
  return {
    renderCall: (call) => callLine('正在按键', strArg(call.arguments, 'key')),
  };
}

/**
 * browser 工具面渲染器集（工具名 → 渲染器）；装配位逐条 registerToolRenderer。
 */
export function createBrowserRenderers(): ReadonlyMap<string, ToolRenderer> {
  return new Map<string, ToolRenderer>([
    ['navigate', navigateRenderer()],
    ['click', clickRenderer()],
    ['type', typeRenderer()],
    ['press', pressRenderer()],
  ]);
}
