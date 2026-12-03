/**
 * WebFetchService 测试——五卫生件编排序全腿（mock 停在注入位：fetchImpl/
 * resolveDns/now/sink 皆桩，网络面零真实外联）。
 *
 * 覆盖：在飞门拒/URL 与协议拒/私网双查/重定向逐跳复检与跳数帽/字节帽截断
 * （含多字节劈尾回退）/归因落账三结局（ok/blocked/error）/per-call 墙钟
 * 预算（外层 race 兜全链——03 §10.3 安全卫生条 2026-10-18 60 轮定形注）。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BaseError } from '../../src/contracts/index.js';
import { getPinnedDispatcher, pinnedAddressesOf } from './dns-pin.js';
import { createWebFetchService } from './service.js';
import type { FetchLike, WebAttributionRecord, WebFetchInit, WebFetchResponse } from './types.js';

/** 全公网解析桩（记录被查主机名——跨跳复检断言用） */
function publicResolver(log?: string[]) {
  return async (hostname: string): Promise<string[]> => {
    log?.push(hostname);
    return ['93.184.216.34'];
  };
}

/** 受控分块流 Response（字节帽测试需要确定 chunk 边界） */
function streamResponse(chunks: Uint8Array[], init?: ResponseInit): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(stream, init);
}

/** 记录型 fetch 桩工厂：按 URL 序列回放应答，捕获全部调用入参 */
function scriptedFetch(
  responses: Array<Response | Error>,
  calls?: Array<{ url: string; init?: WebFetchInit }>,
): FetchLike {
  let index = 0;
  return async (url, init) => {
    calls?.push({ url, ...(init ? { init: init as WebFetchInit } : {}) });
    const next = responses[index];
    index += 1;
    if (next === undefined) throw new Error(`fetch 桩脚本耗尽（第 ${index} 次调用无应答）`);
    if (next instanceof Error) throw next;
    return next;
  };
}

const baseInit = { resolveDns: publicResolver(), now: () => 1_000 } as const;

describe('卫生件 2/3：URL 解析 + 协议白名单 + 私网双查', () => {
  it('公网 GET 直达（ok 结局归因）', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response('hello', { headers: { 'content-type': 'text/plain' } }),
      sink: (record) => records.push(record),
    });
    const result = await service.fetch('https://example.com/a');
    expect(result.status).toBe(200);
    expect(result.body).toBe('hello');
    expect(result.finalUrl).toBe('https://example.com/a');
    expect(result.truncated).toBe(false);
    expect(result.bytes).toBe(5);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      consumer: 'service',
      method: 'GET',
      url: 'https://example.com/a',
      finalUrl: 'https://example.com/a',
      status: 200,
      bytes: 5,
      redirects: 0,
      outcome: 'ok',
      at: 1_000,
    });
  });

  it('协议白名单外拒（blocked 落账带码）', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({ ...baseInit, sink: (r) => records.push(r) });
    const error = await service.fetch('file:///etc/passwd').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BaseError);
    expect((error as BaseError).code).toBe('WEB_PROTOCOL_REJECTED');
    expect(records).toEqual([
      expect.objectContaining({ outcome: 'blocked', errorCode: 'WEB_PROTOCOL_REJECTED', bytes: 0 }),
    ]);
  });

  it('DNS 解析命中私网拒（rebinding 首跳防御腿）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      resolveDns: async () => ['93.184.216.34', '169.254.169.254'],
    });
    const error = await service.fetch('https://metadata.mitm.attacker/').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_PRIVATE_ADDRESS');
  });
});

describe('卫生件 4：重定向逐跳跟随', () => {
  it('跟随 302 相对 Location——跨主机跳逐跳复检', async () => {
    const dnsLog: string[] = [];
    const service = createWebFetchService({
      ...baseInit,
      resolveDns: publicResolver(dnsLog),
      fetchImpl: scriptedFetch([
        new Response(null, { status: 302, headers: { location: 'https://cdn.example.org/final' } }),
        new Response('landed'),
      ]),
    });
    const result = await service.fetch('https://example.com/start');
    expect(result.finalUrl).toBe('https://cdn.example.org/final');
    expect(result.redirects).toBe(1);
    expect(result.body).toBe('landed');
    // 每跳主机名都过 DNS 腿（入口 + 跳目标各一）
    expect(dnsLog).toEqual(['example.com', 'cdn.example.org']);
  });

  it('相对路径 Location 以当前 URL 为基解析', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([
        new Response(null, { status: 301, headers: { location: '/final?x=1' } }),
        new Response('ok'),
      ]),
    });
    const result = await service.fetch('https://example.com/deep/path');
    expect(result.finalUrl).toBe('https://example.com/final?x=1');
  });

  it('跳目标私网拒（重定向是 SSRF 主载体）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([
        new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8080/admin' } }),
      ]),
    });
    const error = await service.fetch('https://example.com/').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_PRIVATE_ADDRESS');
  });

  it('跳数触帽拒（WEB_REDIRECT_LIMIT）', async () => {
    const redirect = () => new Response(null, { status: 302, headers: { location: 'https://example.com/next' } });
    const service = createWebFetchService({
      ...baseInit,
      limits: { maxRedirects: 2 },
      // 三次 302：跟 2 跳后第 3 个 Location 出现即触帽
      fetchImpl: scriptedFetch([redirect(), redirect(), redirect(), new Response('never')]),
    });
    const error = await service.fetch('https://example.com/').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_REDIRECT_LIMIT');
  });

  it('303 恒转 GET 弃体；307 保方法保体', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch(
        [new Response(null, { status: 303, headers: { location: 'https://example.com/after' } }), new Response('ok')],
        calls,
      ),
    });
    await service.fetch('https://example.com/form', { method: 'POST', body: 'a=1' });
    // 第二跳：GET + 无体
    expect(calls[1]?.init?.method).toBe('GET');
    expect(calls[1]?.init?.body).toBeUndefined();

    const calls307: Array<{ url: string; init?: WebFetchInit }> = [];
    const service307 = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch(
        [new Response(null, { status: 307, headers: { location: 'https://example.com/after' } }), new Response('ok')],
        calls307,
      ),
    });
    await service307.fetch('https://example.com/form', { method: 'POST', body: 'a=1' });
    expect(calls307[1]?.init?.method).toBe('POST');
    expect(calls307[1]?.init?.body).toBe('a=1');
  });

  it('3xx 无 Location 按终态返回（宽容不发明跳转）', async () => {
    // 304 等空体状态码 undici Response 构造拒带体——用 302 无 Location 表同一分支
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response('not moved', { status: 302 }),
    });
    const result = await service.fetch('https://example.com/');
    expect(result.status).toBe(302);
    expect(result.body).toBe('not moved');
    expect(result.redirects).toBe(0);
  });

  it('跨源跳转剥凭证头（Authorization/Cookie/Proxy-Authorization——对齐 fetch 规范跨源重定向剥头语义）', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch(
        [
          new Response(null, { status: 302, headers: { location: 'https://cdn.example.org/final' } }),
          new Response('ok'),
        ],
        calls,
      ),
    });
    const result = await service.fetch('https://example.com/start', {
      headers: {
        Authorization: 'Bearer sekrit',
        Cookie: 'session=abc',
        'Proxy-Authorization': 'Basic xyz',
        'X-Custom': 'keep-me',
        authorization: 'Bearer lower',
      },
    });
    expect(result.status).toBe(200);
    // 第二跳（跨源 example.com → cdn.example.org）：凭证头全剥（含小写键形），普通头保留
    const second = calls[1]?.init?.headers as Record<string, string>;
    expect(second['X-Custom']).toBe('keep-me');
    expect(second.Authorization).toBeUndefined();
    expect(second.authorization).toBeUndefined();
    expect(second.Cookie).toBeUndefined();
    expect(second['Proxy-Authorization']).toBeUndefined();
    // 首跳（发起方请求自身）凭证头原样在场——剥离只发生在跨源跳转之后
    const first = calls[0]?.init?.headers as Record<string, string>;
    expect(first.Authorization).toBe('Bearer sekrit');
  });

  it("跨源跳转剥凭证头保留自有键 '__proto__'（修前：kept['__proto__']= 静默丢键）", async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch(
        [
          new Response(null, { status: 302, headers: { location: 'https://cdn.example.org/final' } }),
          new Response('ok'),
        ],
        calls,
      ),
    });
    const headers = Object.fromEntries([
      ['Authorization', 'Bearer sekrit'],
      ['__proto__', 'keep-proto'],
    ]);
    await service.fetch('https://example.com/start', { headers });
    const second = calls[1]?.init?.headers as Record<string, string>;
    expect(Object.hasOwn(second, '__proto__')).toBe(true);
    expect(second['__proto__']).toBe('keep-proto');
    expect(second.Authorization).toBeUndefined();
  });

  it('同源跳转凭证头保留（origin 未变不剥）', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch(
        [new Response(null, { status: 302, headers: { location: '/final' } }), new Response('ok')],
        calls,
      ),
    });
    const result = await service.fetch('https://example.com/start', {
      headers: { Authorization: 'Bearer sekrit' },
    });
    expect(result.status).toBe(200);
    const second = calls[1]?.init?.headers as Record<string, string>;
    expect(second.Authorization).toBe('Bearer sekrit');
  });

  it('中间 3xx 体被 cancel（每跳重赋 response 前结清前跳——与 readBodyCapped 触帽取消同纪律）', async () => {
    // 中间 3xx 携真实体流（ReadableStream cancel 回调记账——spy 形锁）
    const cancelLog: string[] = [];
    const intermediate = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('中间跳响应体'));
          // 不 close——留待 cancel（真实 3xx 体从不被读）
        },
        cancel() {
          cancelLog.push('intermediate');
        },
      }),
      { status: 302, headers: { location: 'https://cdn.example.org/final' } },
    );
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([intermediate, new Response('landed')]),
    });
    const result = await service.fetch('https://example.com/start');
    expect(result.body).toBe('landed'); // 产物面行为等价
    expect(cancelLog).toEqual(['intermediate']); // 修前：中间体从不读也不 cancel——释连接纪律缺位
  });

  it('跳数触帽抛拒前末跳 3xx 体同律被 cancel（终态错误响应同纪律）', async () => {
    const cancelLog: string[] = [];
    const hop = (): Response =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('跳体'));
          },
          cancel() {
            cancelLog.push('hop');
          },
        }),
        { status: 302, headers: { location: 'https://example.com/next' } },
      );
    const service = createWebFetchService({
      ...baseInit,
      limits: { maxRedirects: 1 },
      fetchImpl: scriptedFetch([hop(), hop()]),
    });
    const error = await service.fetch('https://example.com/').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_REDIRECT_LIMIT');
    expect(cancelLog).toEqual(['hop', 'hop']); // 修前：两跳体均悬挂（无人读无人 cancel）
  });
});

describe('卫生件 5：字节上限（截断非拒）', () => {
  it('触帽截断——恰收帽值、truncated 置真、归因 bytes=帽', async () => {
    const records: WebAttributionRecord[] = [];
    const encoder = new TextEncoder();
    const service = createWebFetchService({
      ...baseInit,
      limits: { maxBytes: 10 },
      fetchImpl: async () => streamResponse([encoder.encode('0123456789'), encoder.encode('ABCDEF')]),
      sink: (r) => records.push(r),
    });
    const result = await service.fetch('https://example.com/big');
    expect(result.truncated).toBe(true);
    expect(result.bytes).toBe(10);
    expect(result.body).toBe('0123456789');
    expect(records[0]).toMatchObject({ outcome: 'ok', bytes: 10, status: 200 });
  });

  it('多字节字符劈在帽界——剥尾 ≤3 字节回退解码不误报', async () => {
    const encoder = new TextEncoder();
    // '中' = E4 B8 AD 三字节；帽 11 = 10 个 ASCII + '中' 首字节（劈尾形）
    const service = createWebFetchService({
      ...baseInit,
      limits: { maxBytes: 11 },
      fetchImpl: async () => streamResponse([encoder.encode('0123456789中'), encoder.encode('tail')]),
    });
    const result = await service.fetch('https://example.com/cjk');
    expect(result.bytes).toBe(11);
    expect(result.body).toBe('0123456789'); // 劈掉的半字回退剥除
    expect(result.truncated).toBe(true);
  });

  it('非 UTF-8 体拒（普通失败——error 结局无码）', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => streamResponse([new Uint8Array([0xff, 0xfe, 0x00, 0x01, 0x02, 0x03])]),
      sink: (r) => records.push(r),
    });
    const error = await service.fetch('https://example.com/bin').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(BaseError);
    expect(records[0]).toMatchObject({ outcome: 'error', bytes: 6 });
  });

  it('空体形（HEAD 语义）零字节非截断', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response(null, { status: 200 }),
    });
    const result = await service.fetch('https://example.com/head', { method: 'HEAD' });
    expect(result.body).toBe('');
    expect(result.bytes).toBe(0);
    expect(result.truncated).toBe(false);
  });
});

describe('卫生件 1：在飞门', () => {
  it('门满拒（WEB_RATE_LIMITED）+ blocked 落账；先占未完不泄漏语义', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      limits: { maxConcurrent: 1 }, // 缺省容量 4——单槽才可一占即满
      sink: (r) => records.push(r),
      fetchImpl: (() => {
        let calls = 0;
        return async () => {
          calls += 1;
          // 首调用永悬（占门不还）；次调用本可答但门已满
          if (calls === 1) return new Promise<Response>(() => {});
          return new Response('second');
        };
      })(),
    });
    const first = service.fetch('https://example.com/hold'); // 同步占门（gate.run 内 acquire 先于一切 await）
    const error = await service.fetch('https://example.com/blocked').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_RATE_LIMITED');
    expect(records).toEqual([
      expect.objectContaining({
        outcome: 'blocked',
        errorCode: 'WEB_RATE_LIMITED',
        url: 'https://example.com/blocked',
        bytes: 0,
      }),
    ]);
    // 悬置 promise 不 settle 也无碍——每测试独立 service 实例，无跨例泄漏
    void first;
  });
});

describe('归因落账兜底面', () => {
  it('网络失败（fetch 抛 TypeError）→ error 结局无码', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([new TypeError('fetch failed')]),
      sink: (r) => records.push(r),
    });
    const error = await service.fetch('https://example.com/down').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect(records).toEqual([expect.objectContaining({ outcome: 'error', url: 'https://example.com/down' })]);
    expect(records[0]?.errorCode).toBeUndefined();
  });

  it('sink 自身异常不绑架数据面（静默吞——观测面不绑架数据面）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response('fine'),
      sink: () => {
        throw new Error('sink broken');
      },
    });
    const result = await service.fetch('https://example.com/');
    expect(result.body).toBe('fine');
  });

  it('consumer 标注透传（navigate——browser 第三消费位同一路径）', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response('page'),
      sink: (r) => records.push(r),
    });
    await service.fetch('https://example.com/', { consumer: 'navigate' });
    expect(records[0]?.consumer).toBe('navigate');
  });
});

describe('注入面缺省腿', () => {
  it('缺省 service 形——fetchImpl/now 走缺省位不炸构造（DNS 桩断在卫生件——零外联）', async () => {
    // DNS 桩返回私网段：缺省 fetchImpl（pinnedFetch——rb-2 同包单源）永不触达——断在私网
    // 判定（更早段）。夹具教训：返回公网段时缺省腿会打真实网络，禁之。
    const service = createWebFetchService({ resolveDns: async () => ['10.0.0.5'] });
    const error = await service.fetch('https://example.com/').catch((e: unknown) => e);
    expect((error as BaseError).code).toBe('WEB_PRIVATE_ADDRESS');
  });

  it('应答形全字段契约（WebFetchResponse 恒等快照）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: async () => new Response('body', { headers: { 'content-type': 'application/json; charset=utf-8' } }),
    });
    const result: WebFetchResponse = await service.fetch('https://example.com/x');
    expect(Object.keys(result).sort()).toEqual(
      ['body', 'bytes', 'contentType', 'finalUrl', 'redirects', 'status', 'truncated', 'url'].sort(),
    );
  });
});

/**
 * 缺省腿接线锁（rb-2 同包单源——service 级，五役挂账收口批）。
 *
 * 职责边界：行为级「pinnedFetch 真连接自携钉」与「全局 fetch × 包 Agent
 * 确定性互斥必抛」两把锁已由 dns-pin.test.ts 执掌（:199 真连接自携钉 +
 * :231 it.fails tripwire）——本锁只管 service 装配接线面：缺省腿恒
 * `deps.fetchImpl ?? pinnedFetch` 同包单源，防「简化回全局 fetch」的装配
 * 回退（行为级双锁测的是 pinnedFetch 自身，测不到 service 装配位换腿）。
 *
 * network-free 可锁形态 = 源面接线锁（先例：tools/check-api.test.mjs 查 7
 * 源面卫生断言——读源文件断言接线形态，声明面固定件不受「禁断言 AI 生成
 * 文本」约束）。
 */
describe('缺省腿接线锁（rb-2 同包单源——service 级，五役挂账收口批）', () => {
  it('缺省腿恒 pinnedFetch 同包单源（接线形态源面锁——防「简化回全局 fetch」回归）', () => {
    // 同目录相对 URL 取件（cwd 无关——engine-restore.pty.test.ts 同款形）
    const source = readFileSync(fileURLToPath(new URL('./service.ts', import.meta.url)), 'utf8');
    // 正锚：接线单源形态——缺省腿只有 pinnedFetch 一个来源
    expect(source).toContain('deps.fetchImpl ?? pinnedFetch');
    // 负锚：任何「回退全局 fetch」形禁入（?? fetch / ?? globalThis.fetch 两形都拒）
    expect(source).not.toMatch(/\?\?\s*(globalThis\.)?fetch\b/);
    // 导入锚：同包导入路径在场——pinnedFetch 只准出自 dns-pin 同包（跨包取腿即回退形）
    expect(source).toContain("from './dns-pin.js'");
  });
});

describe('卫生件 3 连接级钉死（DNS rebinding TOCTOU 闭合——rb 批）', () => {
  it('fetch 调用携单例钉死 dispatcher（桩捕获恒等断言——全局 fetch init.dispatcher 传抵）', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([new Response('ok')], calls),
    });
    await service.fetch('https://dispatcher-pin.rb-batch.test/a');
    const init = calls[0]?.init as { dispatcher?: unknown } | undefined;
    expect(init?.dispatcher).toBe(getPinnedDispatcher());
  });

  it('校验地址集入钉：首跳 + 重定向跳各一（hostname 逐跳登记）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([
        new Response(null, { status: 302, headers: { location: 'https://hop-two.rb-batch.test/final' } }),
        new Response('landed'),
      ]),
    });
    await service.fetch('https://hop-one.rb-batch.test/start');
    expect(pinnedAddressesOf('hop-one.rb-batch.test')).toEqual(['93.184.216.34']);
    expect(pinnedAddressesOf('hop-two.rb-batch.test')).toEqual(['93.184.216.34']);
  });

  it('私网拒不入钉（blocked 路零登记——fail-closed 无半途钉）', async () => {
    const service = createWebFetchService({
      ...baseInit,
      resolveDns: async () => ['10.0.0.7'],
    });
    await service.fetch('https://blocked-pin.rb-batch.test/').catch(() => {
      /* 卫生拦截预期路径 */
    });
    expect(pinnedAddressesOf('blocked-pin.rb-batch.test')).toBeUndefined();
  });
});

describe('per-call 墙钟预算（03 §10.3 安全卫生条 2026-10-18 60 轮定形注——外层 race 兜全链）', () => {
  /**
   * 悬挂哨兵形：被测 promise 若零 settle（修前形——timeoutMs 无消费腿全链
   * 永悬），2s 哨兵先胜返回 'HANG'——断言即红而不吊满 15s testTimeout
   * （红形可即录；每测试独立 service 实例，悬置任务无跨例泄漏）。
   */
  function withHangSentinel(pending: Promise<unknown>, sentinelMs = 2_000): Promise<string> {
    return Promise.race([
      pending.then(
        () => 'settled',
        (error: unknown) => `rejected:${error instanceof Error ? error.message : String(error)}`,
      ),
      new Promise<string>((resolve) => setTimeout(() => resolve('HANG'), sentinelMs)),
    ]);
  }

  it('守卫 DNS 腿永悬：帽点拒不永挂（缩帽 50ms——修前 init.timeoutMs 无消费腿全链永悬）', async () => {
    const records: WebAttributionRecord[] = [];
    const service = createWebFetchService({
      ...baseInit,
      // 永不结算的 DNS 桩：守卫腿（assertPublicHost await）先于任何 fetch、
      // 不受 fetch init signal 管——只有外层 race 帽能兜住（channel-models
      // R-2 同判：AbortSignal 只进 fetch init 不辖前置守卫腿）
      resolveDns: () => new Promise<string[]>(() => {}),
      sink: (r) => records.push(r),
    });
    const outcome = await withHangSentinel(service.fetch('https://hang-dns.example.com/', { timeoutMs: 50 }));
    // 修前红形：'HANG'（timeoutMs 无人消费——全链零时钟永悬）
    expect(outcome).not.toBe('HANG');
    expect(outcome.startsWith('rejected:')).toBe(true);
    // 帽点拒句面（人话化秒形——模型可见错误文案）
    expect(outcome).toContain('墙钟');
    // 普通失败落账（超时非卫生拦截——error 结局无码）
    expect(records[0]).toMatchObject({ outcome: 'error', url: 'https://hang-dns.example.com/', bytes: 0 });
    expect(records[0]?.errorCode).toBeUndefined();
  });

  it('fetch 腿永悬（慢滴形）：帽点拒 + 帽钟已并流进跳 init', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      // 永不结算的 fetch 桩——慢滴形谱（undici 缺省 headersTimeout/
      // bodyTimeout 只卡首字节/块间，拦不住全程；桩面恒不协作 signal，
      // 只剩 race 腿与帽钟可断）
      fetchImpl: async (url, init) => {
        calls.push({ url, ...(init ? { init: init as WebFetchInit } : {}) });
        return new Promise<Response>(() => {});
      },
    });
    const outcome = await withHangSentinel(service.fetch('https://hang-fetch.example.com/', { timeoutMs: 50 }));
    expect(outcome).not.toBe('HANG'); // 修前红：'HANG'（同上）
    expect(outcome).toContain('墙钟');
    // 无调用方 signal 时帽钟直供跳 init（AbortSignal.timeout 同钟——观测点
    // 已过帽点，aborted 恒真）
    const hopInit = calls[0]?.init as { signal?: AbortSignal } | undefined;
    expect(hopInit?.signal).toBeDefined();
    expect(hopInit?.signal?.aborted).toBe(true);
  });

  it('调用方 signal 合流中断锁：run 取消即时断（墙钟远未到点——两轴分立正交）', async () => {
    const controller = new AbortController();
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      // 桩仿真真 fetch 协作面：signal abort 即拒（undici 同语义面）
      fetchImpl: async (url, init) => {
        calls.push({ url, ...(init ? { init: init as WebFetchInit } : {}) });
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')));
        });
      },
    });
    const pending = service.fetch('https://abort.example.com/', {
      signal: controller.signal,
      timeoutMs: 60_000, // 墙钟远未到点——此断源纯 run 轴
    });
    // 等首跳 fetch 起飞（signal 已并流进跳 init）再取消
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    const error = await pending.catch((e: unknown) => e);
    expect((error as Error).message).toBe('This operation was aborted');
    // 跳 init 的 signal = 合流面（AbortSignal.any 产物——非调用方原生
    // signal 直通；修前红：直通形 toBe 相等）
    const hopInit = calls[0]?.init as { signal?: AbortSignal } | undefined;
    expect(hopInit?.signal).not.toBe(controller.signal);
    expect(hopInit?.signal?.aborted).toBe(true);
  });

  it('零时钟面不变：无预算无 signal → 跳 init 零 signal 位（服务内不设时钟立场维持）', async () => {
    const calls: Array<{ url: string; init?: WebFetchInit }> = [];
    const service = createWebFetchService({
      ...baseInit,
      fetchImpl: scriptedFetch([new Response('ok')], calls),
    });
    await service.fetch('https://plain.example.com/');
    const hopInit = calls[0]?.init as { signal?: AbortSignal } | undefined;
    expect(hopInit?.signal).toBeUndefined();
  });
});
