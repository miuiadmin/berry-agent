/**
 * llm — 自定义渠道模型清单发现（2026-12-10 模型解析指路与清单发现批——
 * 04 §9 ⑥ 同批注为键面真源）。
 *
 * 契约面四件（全部纯函数族——HTTP 经 host 侧注入的 fetch 实现，llm 域
 * 零网络零 pi-ai 知识外泄同律）：
 * - `discoverChannelModels({baseUrl, apiKey})`：openai-completions 协议发现
 *   腿（GET {baseUrl}/models + Bearer 鉴权 + 8s 帽），三态回执
 *   `{ok:true, ids}` / `{ok:false, reason}`；
 * - `parseModelsDocument`：OpenAI models 形响应解析（`data[].id`——id 串形
 *   过滤 + 去重保序）；
 * - `diffChannelModels`：网关清单 vs settings 清单的差异两列（新增/缺失）；
 * - `mergeDiscoveredModels`：--apply 写入位的并入律（既有序在前 + 新增按
 *   发现序追加；**缺失项保留不删**——清单是用户资产，发现面不做破坏性收缩）。
 *
 * 落码加固四笔（2026-12-10 同批 P1 复审）：
 * - **全请求含 body 超时**：外层 race 帽覆盖「fetch → 状态判 → 响应体读」
 *   全链——慢滴/挂死体读同到点拒绝（修前 race 只围 fetch 调用、`text()`
 *   悬挂即整体悬挂）；
 * - **流式体帽**：响应 `body` 在场（真 Response 形）走分块累计越帽即
 *   cancel——不读满不等流尾（恶意/异常网关的无限流不进内存）；缺席（注入
 *   桩形）回落一次性读后验长，两读形同受 race 帽兜底；
 * - **原始错误零透面**：catch 折面不携原始错误文本——网络栈内部细节与
 *   URL query 凭证形不进人面 reason；host 装配位守卫拒（WEB_ 族）经
 *   `ModelsDiscoveryRefusal` 错误名标记直透产品文案（标记名与本文件
 *   REFUSAL_ERROR_NAME 同串注释互指——升级路径 = llm/index.ts 导出常量后
 *   host 侧收敛引用）；
 * - **顶层健形防御**：`JSON.parse` 产物 null/非对象先判再取 `data`（修前
 *   `null.data` 直接抛 TypeError、折成误导性「无法连接」reason）。
 *
 * 与向导拉取腿（host/channel-models-fetch）分立注记：向导腿双协议
 * （anthropic/openai 两分叉 + SSRF 守卫 + 体帽流式前置——host 域供数）；
 * 本件是 openai-completions 发现面的 llm 域契约（命令面 `berry models
 * discover` 消费），SSRF 守卫由 host 装配位注入 fetch 时包裹（守卫内
 * redirect:'manual' 钉死——3xx 到本件按非 2xx 折失败）。两腿共享的
 * 8s 帽与 256KiB 体帽常量单源在本件——向导腿（host）消费此处导出。
 */

/** 发现腿超时帽（07 §8.4 尾注细则同值——用户面前的交互步不可久等；两腿单源） */
export const DISCOVER_MODELS_TIMEOUT_MS = 8_000;

/** 发现腿响应体帽（256KiB——清单数百条 id 富余；两腿单源） */
export const DISCOVER_MODELS_MAX_BYTES = 256 * 1024;

/**
 * host 装配位守卫拒折入的错误标记名（值与 host/models-cmd.ts 装配位同串——
 * 注释互指单源注记；拒绝原文与守卫拒两分）。llm 域 catch 按名识别：该名
 * 错误的 message 是本宿主产品文案（守卫 WEB_ 族人话句），直透人面；其余
 * 错误一律折通用句——原始错误文本不进人面（泄密面防御）。
 */
const REFUSAL_ERROR_NAME = 'ModelsDiscoveryRefusal';

/** 发现请求（凭证表绑定行供血值——不入 settings、不入渠道 headers 持久面） */
export interface DiscoverModelsRequest {
  /** openai 兼容网关根地址（已含 /v1 段——OpenAI SDK 惯例，端点只拼 /models） */
  readonly baseUrl: string;
  /** 鉴权值（host 侧从凭证表绑定行现取注入） */
  readonly apiKey: string;
}

/** 发现回执三态：ok 携候选 id 清单 / failed 携人读 reason（命令面向导内联直呈） */
export type DiscoverModelsResult =
  { readonly ok: true; readonly ids: readonly string[] } | { readonly ok: false; readonly reason: string };

/**
 * 发现腿响应形（结构面——真 Response 兼容窄面）：只依赖 status、text() 与
 * 可选 body 三成员，真 Response 结构兼容（llm 域自持同形结构副本——
 * hookDispatchGuard 同形先例）；测试注入桩可省 body（省略即一次性读后验）。
 */
export interface ModelsFetchResponse {
  readonly status: number;
  readonly text: () => Promise<string>;
  /**
   * 流式体位（真 Response 在场）：分块限读越帽即断流；null = 空体（真
   * Response 形）；缺席 = 注入桩形回落一次性 text() 读。
   */
  readonly body?: ReadableStream<Uint8Array> | null;
}

/**
 * 注入 fetch 形（结构面——host 侧注入 SSRF 守卫包裹后的真实现；测试注入
 * 桩）。零 pi-ai 类型依赖（llm 域自持同形结构副本）。
 */
export type ModelsFetchLike = (
  url: string,
  init: { readonly method: 'GET'; readonly headers: Record<string, string>; signal?: AbortSignal },
) => Promise<ModelsFetchResponse>;

/** 发现腿可选参数（测试提速注入位——生产缺席走 8s 常量） */
export interface DiscoverModelsOptions {
  readonly timeoutMs?: number;
}

/** 清单差异两列（--apply 的呈现与并入各取所需） */
export interface ChannelModelsDiff {
  /** 新增：网关有、settings 清单未收录（--apply 会并入的候选） */
  readonly added: readonly string[];
  /** 缺失：settings 清单已收录、网关未返回（保留不删——如实呈报） */
  readonly missing: readonly string[];
}

/**
 * 发现模型清单（openai-completions 协议腿——04 §9 ⑥ 2026-12-10 批注）。
 * 端点拼接单源：尾斜杠剥除 + `/models`（baseUrl 已含 /v1 段不重拼——评审
 * #6 同病防御）；鉴权 Bearer 头。**全请求含 body 外层 race 同帽**：fetch
 * 调用、状态判、响应体读全链同受帽（AbortSignal 只进 fetch init，注入
 * fetch 的 DNS 腿与体读腿不受 signal 管——外层 Promise.race 兜全链，
 * channel-models-fetch R-2 同律；本批扩至体读腿）。
 * 失败分支（网关不可达/非 2xx/响应非 models 形/超时/体帽越界）全折结构化
 * reason——不抛不炸调用方（命令面向导内联行呈报律）；**原始错误文本零透
 * 面**（catch 折面单点 discoveryFailureOf）。
 */
export async function discoverChannelModels(
  req: DiscoverModelsRequest,
  fetchImpl: ModelsFetchLike,
  options: DiscoverModelsOptions = {},
): Promise<DiscoverModelsResult> {
  const timeoutMs = options.timeoutMs ?? DISCOVER_MODELS_TIMEOUT_MS;
  const root = req.baseUrl.replace(/\/+$/, ''); // 尾斜杠容错（拼接单源）
  const url = `${root}/models`;
  // 外层 race 同帽（可清形——race 落定即 cancel 清钟，不留死钟）
  const timeoutLeg = rejectAfter(timeoutMs);
  try {
    return await Promise.race([requestModelsDocument(url, req, fetchImpl, timeoutMs), timeoutLeg.promise]);
  } catch (err) {
    return discoveryFailureOf(err, timeoutMs);
  } finally {
    timeoutLeg.cancel();
  }
}

/**
 * 单次发现请求全链（fetch → 状态判 → 体读 → 解析）：失败折回执形不抛
 * （抛形只剩注入实现自身异常——由 discoverChannelModels 的 catch 统一折）。
 * 状态判先行（3xx 含在非 2xx——守卫 redirect:'manual' 钉死，网关重定向到
 * 登录页是中转站常见形态）。
 */
async function requestModelsDocument(
  url: string,
  req: DiscoverModelsRequest,
  fetchImpl: ModelsFetchLike,
  timeoutMs: number,
): Promise<DiscoverModelsResult> {
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { authorization: `Bearer ${req.apiKey}`, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status < 200 || response.status >= 300) {
    return { ok: false, reason: `端点返回 ${response.status}（请检查 API key 与地址）` };
  }
  const text = await readCappedBody(response, DISCOVER_MODELS_MAX_BYTES);
  if (text === undefined) {
    return { ok: false, reason: `清单文档过大（>${DISCOVER_MODELS_MAX_BYTES} bytes）` };
  }
  return parseModelsDocument(text);
}

/**
 * 响应体限读（流式前置帽）：`body` 在场（真 Response 形）分块累计越帽即
 * cancel——不读满不等流尾（与 channel-models-fetch readCapped 同律，llm 域
 * 自持同形副本不跨域收敛）；null（空体真形）或缺席（注入桩形）回落一次性
 * `text()` 读后验长。两读形同受外层 race 帽兜底（挂死流到点拒绝）。越帽回
 * undefined（调用方折体帽 reason——两读形同文案）。
 */
async function readCappedBody(response: ModelsFetchResponse, maxBytes: number): Promise<string | undefined> {
  const body = response.body;
  if (body !== undefined && body !== null) {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {}); // 越帽即断流（cancel 失败无害——连接随 GC）
        return undefined;
      }
    }
    return new TextDecoder().decode(concatChunks(chunks, total));
  }
  // 一次性读后验（注入桩形；真 Response body null 时 text() 恒回 ''）
  const text = await response.text();
  return text.length > maxBytes ? undefined : text;
}

/** 分块拼接（总长已知——一次分配） */
function concatChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * 帽后拒腿（外层 race 腿——超时人话句单源，race 拒与 catch 折共用形）。
 * 可清形（channel-models-fetch rejectAfter 同族）：race 落定后调用方 cancel
 * 清钟，不留武装至帽尽才对已死 promise reject 的死钟。
 */
function rejectAfter(ms: number): { promise: Promise<never>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutText(ms))), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

/** 超时人话句单源（race 腿与 catch 折面共用形——按 timeoutMs 现算防注入形漂移） */
function timeoutText(timeoutMs: number): string {
  return `${Math.round(timeoutMs / 100) / 10} 秒未返回（超时）——网关慢或地址不对，可重试`;
}

/**
 * 失败折面（catch 单点——**原始错误文本零透面**）：
 * - 守卫拒标记（host 装配位折入 REFUSAL_ERROR_NAME 同名形）：message 是
 *   本宿主产品文案（守卫 WEB_ 族人话句——私网拒/协议拒指路），直透人面；
 * - 超时形：AbortSignal.timeout 的 TimeoutError / undici aborted 串 / race
 *   腿到点（按 timeoutMs 单源重造人话句）——同折超时句；
 * - 其余（网关不可达/网络栈异常/注入实现抛错）：折通用句**不带原始
 *   message**——网络栈内部细节（fetch failed/ECONNREFUSED 等）与 URL
 *   query 内嵌凭证形不进人面 reason。
 */
function discoveryFailureOf(err: unknown, timeoutMs: number): { ok: false; reason: string } {
  if (err instanceof Error) {
    // 守卫拒标记先判（其 message 不含超时词——后判会被超时分支误吞）
    if (err.name === REFUSAL_ERROR_NAME && err.message !== '') {
      return { ok: false, reason: err.message };
    }
    if (err.name === 'TimeoutError' || /aborted/i.test(err.message) || /超时/.test(err.message)) {
      return { ok: false, reason: timeoutText(timeoutMs) };
    }
  }
  return { ok: false, reason: '无法连接到端点——地址或端口可能不对，可检查后重试' };
}

/**
 * 解析 OpenAI models 形响应文档（`data[].id`）。id 串形过滤（非串/空串
 * 成员跳过）+ 去重保序（网关清单偶见重复条目——向导拉取腿同律）。
 * 坏形分支（非 JSON / 顶层非对象〔含 null——修前 `null.data` 抛
 * TypeError 折误导性连接失败〕/ data 缺席 / data 非数组）折结构化 reason。
 */
export function parseModelsDocument(text: string): DiscoverModelsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: '清单格式异常（不是 JSON）' };
  }
  // 顶层健形防御：null/字符串/数字/布尔/数组先判——data 取位前挡 TypeError
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: '清单格式异常（顶层不是对象——不是 OpenAI models 形）' };
  }
  const data = (parsed as { data?: unknown }).data;
  if (!Array.isArray(data)) {
    return { ok: false, reason: '清单格式异常（缺少 data 键或不是数组）' };
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const entry of data) {
    // 网关偶尔返回空项；跳过单个杂项，不丢掉同一响应里的有效候选。
    if (typeof entry !== 'object' || entry === null) continue;
    const id = (entry as { id?: unknown }).id;
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return { ok: true, ids };
}

/**
 * 差异两列（网关清单 vs settings 清单）：新增 = 网关有清单未收录、缺失 =
 * 清单已收录网关未返回；两列各自保序（并入与呈报共用同一序）。
 */
export function diffChannelModels(declared: readonly string[], discovered: readonly string[]): ChannelModelsDiff {
  const declaredSet = new Set(declared);
  const discoveredSet = new Set(discovered);
  const added = discovered.filter((id) => !declaredSet.has(id));
  const missing = declared.filter((id) => !discoveredSet.has(id));
  return { added, missing };
}

/**
 * 并入律（--apply 写入位的清单计算单源）：既有清单序在前 + 新增按发现序
 * 追加；**缺失项保留不删**——清单是用户资产，发现面不做破坏性收缩（缺失
 * 只呈报，删除归用户手编）。零差异 = 原清单原序（幂等）。
 */
export function mergeDiscoveredModels(declared: readonly string[], diff: ChannelModelsDiff): readonly string[] {
  const existing = new Set(declared);
  const merged = [...declared];
  for (const id of diff.added) {
    if (!existing.has(id)) {
      existing.add(id);
      merged.push(id);
    }
  }
  return merged;
}
