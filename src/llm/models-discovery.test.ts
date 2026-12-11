/**
 * llm — 自定义渠道模型清单发现测试（2026-12-10 模型解析指路与清单发现批
 * ——04 §9 ⑥ 同批注）。
 *
 * 契约面：discoverChannelModels（注入 fetch 形——llm 域零网络）/
 * parseModelsDocument（OpenAI models 形 data[].id 解析）/ diffChannelModels
 * （新增/缺失两列）/ mergeDiscoveredModels（并入序 + 缺失保留）。HTTP 侧
 * 全部走注入桩（零真网络——mock 只停在模型层同律）。
 *
 * 落码加固回归锁（2026-12-10 同批 P1 复审——修前红锚）：
 * - 顶层 null/非对象坏形不抛（修前 `null.data` TypeError）；
 * - 全请求含 body 超时（修前 race 只围 fetch、体读悬挂即整体悬挂）；
 * - 流式体帽（无限流越帽即拒——修前一次性读满才验长）；
 * - 原始错误零透面（修前 reason 携网络栈原文）。
 */
import { describe, expect, it } from 'vitest';
import {
  DISCOVER_MODELS_MAX_BYTES,
  DISCOVER_MODELS_TIMEOUT_MS,
  diffChannelModels,
  discoverChannelModels,
  mergeDiscoveredModels,
  parseModelsDocument,
} from './models-discovery.js';
import type { ModelsFetchLike, ModelsFetchResponse } from './models-discovery.js';

/** fetch 桩构造（记录最近一次调用 + 可编程响应/抛错） */
function fetchStub(
  impl: (
    url: string,
    init: { headers: Record<string, string> },
  ) => Promise<{ status: number; text: () => Promise<string>; body?: ReadableStream<Uint8Array> | null }>,
) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchLike: ModelsFetchLike = (url, init) => {
    calls.push({ url, headers: init.headers });
    return impl(url, init);
  };
  return { fetchLike, calls };
}

/** 流体构造（一次性全量——TextEncoder 编码） */
function bodyStreamOf(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** 无限流体（每块 64KiB、永不 done——流式帽的越帽即拒证体） */
function infiniteBodyStream(): ReadableStream<Uint8Array> {
  const chunk = new Uint8Array(64 * 1024);
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(chunk);
    },
  });
}

describe('parseModelsDocument（OpenAI models 形 data[].id 解析）', () => {
  it('响应数组混入 null 时继续读取其余候选', () => {
    expect(parseModelsDocument('{"data":[null,{"id":"m1"}]}')).toEqual({ ok: true, ids: ['m1'] });
  });

  it('好形：data[].id 依序提取 + 去重 + 非 id 串形成员过滤', () => {
    const r = parseModelsDocument(
      JSON.stringify({
        object: 'list',
        data: [{ id: 'glm-5.4', object: 'model' }, { id: 'glm-5.3' }, { id: 'glm-5.4' }, { no: 'id' }, 42],
      }),
    );
    expect(r).toEqual({ ok: true, ids: ['glm-5.4', 'glm-5.3'] });
  });

  it('data 空数组 = ok 空清单（网关如实返回零模型——诚实空非失败）', () => {
    expect(parseModelsDocument('{"data":[]}')).toEqual({ ok: true, ids: [] });
  });

  it('坏形四分支：非 JSON / 顶层非对象（含 null） / data 缺席 / data 非数组 → 结构化 reason', () => {
    expect(parseModelsDocument('not-json').ok).toBe(false);
    expect(parseModelsDocument('{}').ok).toBe(false);
    expect(parseModelsDocument('{"data":{"id":"x"}}').ok).toBe(false);
    // 顶层健形回归锁（修前红）：null 顶层 `null.data` 抛 TypeError / 非对象
    // 形折「缺少 data」误导文案——先判顶层折「顶层不是对象」
    for (const bad of ['null', 'true', '"text"', '42', '[{"id":"x"}]']) {
      const r = parseModelsDocument(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toContain('顶层不是对象');
    }
    // reason 面向人读（点名形——不抛裸异常）
    for (const bad of ['not-json', '{}', '{"data":1}']) {
      const r = parseModelsDocument(bad);
      if (r.ok) throw new Error('不可能分支（供收窄）');
      expect(r.reason.length).toBeGreaterThan(0);
    }
  });
});

describe('discoverChannelModels（注入 fetch——llm 域零网络）', () => {
  it('好形：openai 兼容端点 GET {baseUrl}/models + Bearer 头 + 8s 帽常量', async () => {
    const stub = fetchStub(async () => ({
      status: 200,
      text: async () => JSON.stringify({ data: [{ id: 'glm-5.4' }] }),
    }));
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1/', apiKey: 'sk-test' }, stub.fetchLike);
    expect(r).toEqual({ ok: true, ids: ['glm-5.4'] });
    // 端点拼接：尾斜杠剥除 + /models（openai 兼容 baseUrl 已含 /v1 不重拼）
    expect(stub.calls[0]?.url).toBe('https://gw.example/v1/models');
    expect(stub.calls[0]?.headers['authorization']).toBe('Bearer sk-test');
    expect(DISCOVER_MODELS_TIMEOUT_MS).toBe(8_000); // 07 §8.4 尾注同帽（用户面前的交互步不可久等）
  });

  it('好形（流式体）：body 流在场走分块限读全量解码（真 Response 形）', async () => {
    const body = JSON.stringify({ data: [{ id: 'glm-5.4' }, { id: 'glm-5.3' }] });
    const stub = fetchStub(async () => ({
      status: 200,
      text: () => {
        throw new Error('流式体在场不走 text() 腿');
      },
      body: bodyStreamOf(body),
    }));
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 200,
    });
    expect(r).toEqual({ ok: true, ids: ['glm-5.4', 'glm-5.3'] });
  });

  it('非 2xx（401/404/3xx 重定向钉死）→ 结构化 reason 点名状态码', async () => {
    for (const status of [401, 404, 302, 500]) {
      const stub = fetchStub(async () => ({ status, text: async () => '' }));
      const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
        timeoutMs: 200,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toContain(String(status));
    }
  });

  it('注入 fetch 抛错（网关不可达形）→ 结构化 reason 不炸 + 原始错误零透面（泄密面锁）', async () => {
    const stub = fetchStub(async () => {
      // undici 连接层形：message 恒 'fetch failed'、真实因在 cause——原始
      // 文本（含 host:port / cause 链）不得进人面 reason
      throw new TypeError('fetch failed');
    });
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 200,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason.length).toBeGreaterThan(0);
      // 原始错误零透面（修前红：reason 携「fetch failed」原文）
      expect(r.reason).not.toContain('fetch failed');
      expect(r.reason).toContain('无法连接到端点');
    }
  });

  it('host 装配位守卫拒标记（ModelsDiscoveryRefusal 错误名）→ 产品文案直透', async () => {
    const stub = fetchStub(async () => {
      const refusal = new Error('目标主机属私网/保留段（SSRF 红线拒）：10.0.0.5');
      refusal.name = 'ModelsDiscoveryRefusal';
      throw refusal;
    });
    const r = await discoverChannelModels({ baseUrl: 'http://10.0.0.5:8080/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 200,
    });
    expect(r).toEqual({ ok: false, reason: '目标主机属私网/保留段（SSRF 红线拒）：10.0.0.5' });
  });

  it('超时：挂死 fetch 外层 race 同帽兜底（含 DNS 腿——R-2 同律）', async () => {
    const stub = fetchStub(
      () =>
        new Promise((_, reject) => {
          // 永不 resolve——外层 race 腿到点接管
          setTimeout(() => reject(new Error('不应到达')), 5_000);
        }) as Promise<ModelsFetchResponse>,
    );
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 40,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('超时');
  });

  it('全请求含 body 超时：响应体读悬挂（text() 永不落定）同帽兜底（修前红：体读在 race 外永悬）', async () => {
    const stub = fetchStub(async () => ({
      status: 200,
      text: () => new Promise<string>(() => {}), // 挂死体读——race 帽到点接管
    }));
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 40,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('超时');
  });

  it('响应体超帽（一次性读后验）：256KiB 上限（清单数百条 id 富余——越大帽拒）', async () => {
    const big = `${'x'.repeat(DISCOVER_MODELS_MAX_BYTES + 1)}`;
    const stub = fetchStub(async () => ({ status: 200, text: async () => big }));
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 200,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('过大');
  });

  it('响应体超帽（流式前置）：无限流体越帽即拒不读满（修前红：一次性读满才验长即永悬）', async () => {
    const stub = fetchStub(async () => ({
      status: 200,
      text: () => new Promise<string>(() => {}), // 流式腿不走 text()——在场即拒证体
      body: infiniteBodyStream(), // 每块 64KiB 永不 done——第 5 块越 256KiB 帽
    }));
    const r = await discoverChannelModels({ baseUrl: 'https://gw.example/v1', apiKey: 'k' }, stub.fetchLike, {
      timeoutMs: 1_000,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('过大');
  });
});

describe('diffChannelModels（差异两列）/ mergeDiscoveredModels（并入律）', () => {
  it('差异：新增 = 网关有清单未收录；缺失 = 清单已收录网关未返回（序各自保序）', () => {
    const diff = diffChannelModels(['glm-5.3', 'glm-5.2', 'legacy-1'], ['glm-5.4', 'glm-5.3', 'glm-5.2']);
    expect(diff.added).toEqual(['glm-5.4']);
    expect(diff.missing).toEqual(['legacy-1']);
  });

  it('并入：既有清单序在前 + 新增按发现序追加；缺失项保留不删（清单是用户资产——发现面不做破坏性收缩）', () => {
    const diff = diffChannelModels(['glm-5.3', 'legacy-1'], ['glm-5.4', 'glm-5.5', 'glm-5.3']);
    expect(mergeDiscoveredModels(['glm-5.3', 'legacy-1'], diff)).toEqual(['glm-5.3', 'legacy-1', 'glm-5.4', 'glm-5.5']);
  });

  it('零差异：并入 = 原清单原序（幂等）', () => {
    const diff = diffChannelModels(['a', 'b'], ['b', 'a']);
    expect(diff.added).toEqual([]);
    expect(diff.missing).toEqual([]);
    expect(mergeDiscoveredModels(['a', 'b'], diff)).toEqual(['a', 'b']);
  });
});
