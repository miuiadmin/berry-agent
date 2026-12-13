/**
 * llm — 自定义渠道 provider 工厂测试（2026-09-28 模型渠道批 C-1）。
 *
 * 核心回归锁 = **裸 id 注册律**（评审致命项 #1）：工厂产物 Model.id 恒裸形，
 * 注册后 `resolveModel('<渠道id>/<裸模型id>')` 必命中——注册侧填全形则
 * parseModelSpec 分割后 getModel(provider, bareId) 恒 miss，此断言即炸
 * （防未来重构再踩）。其余锁：两协议腿分派 / auth resolve 注入形 / 占位
 * 元数据 / headers 透传。零网络（lazy api 工厂构造零副作用——流不触）。
 */
import { describe, expect, it } from 'vitest';
import {
  createCustomChannelProvider,
  customCompatProblem,
  customCompatDomain,
  customCompatInertKeys,
  customCompatKeys,
  builtinProviderIds,
  customContextWindowByModelShapeProblem,
  customContextWindowProblem,
  customInputByModelShapeProblem,
  customInputProblem,
  customMaxTokensByModelShapeProblem,
  customMaxTokensProblem,
  customSamplingParamsByThinkingLevelProblem,
  customSamplingParamsProblem,
  customThinkingBudgetsFor,
  customThinkingBudgetsProblem,
  fauxProvider,
  MAX_TOKENS_RULE,
  MIN_DECLARED_CONTEXT_WINDOW,
  MIN_DECLARED_MAX_TOKENS,
  modelMetaSourceOf,
  pruneContextWindowByModel,
  pruneInputByModel,
  pruneMaxTokensByModel,
  resolveModel,
  unregisterCustomProviderDef,
  type CustomProviderDef,
  type CustomProviderProtocol,
} from './index.js';
import { createLlmRuntime } from './runtime.js';
import { BaseError } from '../contracts/index.js';

/** 最小渠道定义件（两协议共用形状） */
function makeDef(protocol: CustomProviderDef['protocol']): CustomProviderDef {
  return { protocol, baseUrl: 'https://gw.example.test/v1', models: ['model-a', 'model-b'] };
}

describe('createCustomChannelProvider（两协议腿 + 目录同权）', () => {
  it('anthropic-messages 腿：getModels 裸 id + api 字段=协议枚举 + provider/baseUrl 渠道级同值', () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('anthropic-messages'), () => 'sk-test');
    expect(provider.id).toBe('my-gw');
    expect(provider.name).toBe('my-gw'); // 缺省名 = 渠道 id
    expect(provider.baseUrl).toBe('https://gw.example.test/v1');
    const models = provider.getModels();
    expect(models.map((m) => m.id)).toEqual(['model-a', 'model-b']); // 裸形——非全形
    for (const m of models) {
      expect(m.api).toBe('anthropic-messages');
      expect(m.provider).toBe('my-gw');
      expect(m.baseUrl).toBe('https://gw.example.test/v1');
    }
  });

  it('openai-completions 腿：api 字段分派 openai 协议（wire format 两主流腿齐锁）', () => {
    const provider = createCustomChannelProvider('oa-gw', makeDef('openai-completions'), () => 'sk-test');
    for (const m of provider.getModels()) expect(m.api).toBe('openai-completions');
  });

  it('name 覆盖与 headers 透传（provider 级 + model 级双位）', () => {
    const def: CustomProviderDef = {
      ...makeDef('openai-completions'),
      name: '中转站',
      headers: { 'X-Custom': 'v1' },
    };
    const provider = createCustomChannelProvider('relay', def, () => 'sk-test');
    expect(provider.name).toBe('中转站');
    expect(provider.headers).toEqual({ 'X-Custom': 'v1' });
    expect(provider.getModels()[0]?.headers).toEqual({ 'X-Custom': 'v1' });
  });
});

describe('裸 id 注册律（评审致命项 #1 回归锁——注册后全形 spec 必达）', () => {
  it('registerProvider 后 resolveModel("<渠道>/<裸id>") 命中且 model.id 恒裸形', () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('anthropic-messages'), () => 'sk-test');
    const runtime = createLlmRuntime({
      providers: [provider, fauxProvider({ provider: 'faux-test', models: [{ id: 'm1' }] }).provider],
    });
    const model = resolveModel(runtime.models, 'my-gw/model-b');
    // 命中即证裸 id（注册填全形 'my-gw/model-b' 则 getModel('my-gw','model-b') 恒 miss）
    expect(model.id).toBe('model-b');
    expect(model.provider).toBe('my-gw');
  });

  it('未注册渠道仍 fail-loud LLM_MODEL_NOT_FOUND（fail-loud 面不因工厂软化）', () => {
    const runtime = createLlmRuntime({
      providers: [fauxProvider({ provider: 'faux-test', models: [{ id: 'm1' }] }).provider],
    });
    try {
      resolveModel(runtime.models, 'my-gw/model-a');
      expect.unreachable('未拒绝');
    } catch (err) {
      expect(err).toBeInstanceOf(BaseError);
      expect((err as BaseError).code).toBe('LLM_MODEL_NOT_FOUND');
    }
  });
});

describe('auth resolve 注入形（凭证闭包 → checkAuth 判据位）', () => {
  it('key 在场：resolve 产 {auth:{apiKey}} + source 标注凭证供血', async () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('openai-completions'), () => 'sk-live-key');
    const apiAuth = provider.auth.apiKey!;
    const result = await apiAuth.resolve({ ctx: {} as never, signal: new AbortController().signal });
    expect(result?.auth).toEqual({ apiKey: 'sk-live-key' });
    expect(result?.source).toBe('credentials');
  });

  it('key 缺席：resolve 产 undefined（未配置态——checkAuth 判 unconfigured 的供数源）', async () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('openai-completions'), () => undefined);
    const apiAuth = provider.auth.apiKey!;
    const result = await apiAuth.resolve({ ctx: {} as never, signal: new AbortController().signal });
    expect(result).toBeUndefined();
  });

  it('空串 key 同缺席（凭证空值不构成配置态）', async () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('openai-completions'), () => '');
    const apiAuth = provider.auth.apiKey!;
    expect(await apiAuth.resolve({ ctx: {} as never, signal: new AbortController().signal })).toBeUndefined();
  });
});

describe('占位元数据（v1 保守占位——注释定形见工厂常量头）', () => {
  it('contextWindow 128k / maxTokens 8k / cost 四率零 / input 恒 text / reasoning 恒 false', () => {
    const provider = createCustomChannelProvider('my-gw', makeDef('anthropic-messages'), () => 'sk-test');
    const m = provider.getModels()[0]!;
    expect(m.contextWindow).toBe(128_000);
    expect(m.maxTokens).toBe(8_192);
    expect(m.cost).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(m.input).toEqual(['text']);
    expect(m.reasoning).toBe(false);
    // 占位值不共享引用（防未来单条改写污染整批）
    const m2 = provider.getModels()[1]!;
    expect(m2.cost).not.toBe(m.cost);
  });
});

describe('pi-8 批：compat/采样参三键注入（Model 级字段——读侧闭集执法后直挂）', () => {
  it('三键在场直挂 Model；缺席恒 undefined（开面零行为变化）', () => {
    const def: CustomProviderDef = {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.example.test/v1',
      models: ['model-a'],
      compat: { supportsStore: true, thinkingFormat: 'zai' },
      samplingParams: { top_p: 0.9 },
      samplingParamsByThinkingLevel: { off: { top_k: 5 } },
    };
    const provider = createCustomChannelProvider('my-gw', def, () => 'sk-test');
    const m = provider.getModels()[0]!;
    expect(m.compat).toEqual({ supportsStore: true, thinkingFormat: 'zai' });
    expect(m.samplingParams).toEqual({ top_p: 0.9 });
    expect(m.samplingParamsByThinkingLevel).toEqual({ off: { top_k: 5 } });
    // 嵌套表深拷贝（内层 Record 不共享引用——防跨渠道条目串写）
    expect(m.samplingParamsByThinkingLevel?.off).not.toBe(def.samplingParamsByThinkingLevel?.off);
    // 缺席腿：三字段不设（开面零行为变化——与占位元数据同保守缺省）
    const bare = createCustomChannelProvider('bare-gw', makeDef('anthropic-messages'), () => 'sk-test');
    const bm = bare.getModels()[0]!;
    expect(bm.compat).toBeUndefined();
    expect(bm.samplingParams).toBeUndefined();
    expect(bm.samplingParamsByThinkingLevel).toBeUndefined();
  });
});

describe('pi-8 批判据单源（customCompatProblem——白名单按协议分家 + 值域 + 依赖执法）', () => {
  /** anthropic 腿 13 键全好形（全键设值——计数 13 由全键通过隐锁；2026-12-01 随 pi-ai 1.7.0 +1 键） */
  const FULL_ANTHROPIC = {
    supportsEagerToolInputStreaming: true,
    supportsLongCacheRetention: false,
    sendSessionAffinityHeaders: true,
    sessionAffinityFormat: 'openrouter',
    supportsCacheControlOnTools: true,
    supportsTemperature: false,
    forceAdaptiveThinking: true,
    allowEmptySignature: false,
    supportsStrictTools: true,
    supportsMidConvoEffort: false,
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolChanges: true,
    supportsMessageThreads: false,
  } as const;
  /** openai 腿 26 键全好形（枚举键取真值域成员；vllmPriority 数值；2026-12-01 随 pi-ai 1.7.0 +3 键） */
  const FULL_OPENAI = {
    supportsStore: true,
    supportsDeveloperRole: false,
    supportsReasoningEffort: true,
    supportsUsageInStreaming: true,
    supportsFinishReason: false,
    maxTokensField: 'max_completion_tokens',
    requiresToolResultName: true,
    requiresAssistantAfterToolResult: false,
    requiresThinkingAsText: true,
    requiresReasoningContentOnAssistantMessages: false,
    thinkingFormat: 'zai',
    zaiToolStream: true,
    thinkingTokenBudgetField: 'thinking_budget',
    supportsThinkingTokenBudget: true,
    supportsOpenAIGrammarTools: false,
    supportsMidConvoSystemMessages: true,
    supportsMidConvoToolAdditions: true,
    supportsStrictMode: true,
    cacheControlFormat: 'anthropic',
    sendSessionAffinityHeaders: true,
    sessionAffinityFormat: 'openai-nosession',
    supportsLongCacheRetention: false,
    vllmPriority: 1,
    requiresNonNullAssistantContent: true,
    requiresToolsWithToolHistory: false,
    promptCacheKeyMode: 'auto',
  } as const;

  it('两腿全键好形零问题（anthropic 13 键 / openai 26 键——计数由全键通过隐锁）', () => {
    expect(customCompatProblem('anthropic-messages', FULL_ANTHROPIC)).toBeUndefined();
    expect(customCompatProblem('openai-completions', FULL_OPENAI)).toBeUndefined();
  });

  it('pi-ai 1.7.0 随扩四键：本腿受理 / 跨腿即未知键 / 值域照表执法（04 §9 ⑥ 2026-12-01 随扩注）', () => {
    // anthropic 腿新键：message threads 开关（与 sessionAffinity 两键同依赖请求级 sessionId——
    // 本宿主不传，仅在册；白名单照「pi-ai compat 全键 − 明示排除键」收录，读侧照常
    // 受理与校验值域，另 warn 点名不生效）
    expect(customCompatProblem('anthropic-messages', { supportsMessageThreads: true })).toBeUndefined();
    expect(customCompatProblem('openai-completions', { supportsMessageThreads: true })).toContain('不被支持');
    // openai 腿新键三枚：空串 content / 历史含工具调用即带 tools / prompt_cache_key 策略
    expect(
      customCompatProblem('openai-completions', {
        requiresNonNullAssistantContent: false,
        requiresToolsWithToolHistory: true,
        promptCacheKeyMode: 'disabled',
      }),
    ).toBeUndefined();
    for (const key of [
      'requiresNonNullAssistantContent',
      'requiresToolsWithToolHistory',
      'promptCacheKeyMode',
    ] as const) {
      expect(customCompatProblem('anthropic-messages', { [key]: true })).toContain('不被支持');
    }
    // 值域：布尔键拒非布尔、枚举键拒越域值
    expect(customCompatProblem('anthropic-messages', { supportsMessageThreads: 1 })).toContain(
      'supportsMessageThreads',
    );
    expect(customCompatProblem('openai-completions', { requiresToolsWithToolHistory: 'yes' })).toContain(
      'requiresToolsWithToolHistory',
    );
    expect(customCompatProblem('openai-completions', { promptCacheKeyMode: 'always' })).toContain('promptCacheKeyMode');
  });

  it('白名单外键坏形丢条点名（anthropic 腿 allowedFallbackModels / openai 腿嵌套四键）', () => {
    expect(customCompatProblem('anthropic-messages', { allowedFallbackModels: [] })).toContain('不被支持');
    for (const key of ['chatTemplateKwargs', 'chatTemplateArgs', 'openRouterRouting', 'vercelGatewayRouting']) {
      expect(customCompatProblem('openai-completions', { [key]: {} })).toContain('不被支持');
    }
    // 腿分家：anthropic 腿开 openai 腿键 = 未知键（白名单不跨腿）
    expect(customCompatProblem('anthropic-messages', { supportsStrictMode: true })).toContain('不被支持');
  });

  it('值域执法：boolean 键拒非布尔 / 枚举键拒越域值 / 数值键拒字符串', () => {
    expect(customCompatProblem('anthropic-messages', { supportsStrictTools: 'yes' })).toContain('supportsStrictTools');
    // anthropic 腿 sessionAffinityFormat 单值闭集——openai 腿三值 'openai' 在此越域
    expect(customCompatProblem('anthropic-messages', { sessionAffinityFormat: 'openai' })).toContain(
      'sessionAffinityFormat',
    );
    expect(customCompatProblem('openai-completions', { thinkingFormat: 'not-a-format' })).toContain('thinkingFormat');
    expect(customCompatProblem('openai-completions', { vllmPriority: 'high' })).toContain('vllmPriority');
  });

  it('白名单与 pi-ai compat schema 键面/值域双向对照（防漂移锁——上游增删键或改值域即红，须随扩）', async () => {
    // 上游键面真源 = pi-ai 运行时 schema（JSON Schema 形对象——properties 即顶层键集）。
    // 04 §9 ⑥：白名单 = pi-ai 同版本 compat 全键 − 明示排除键；此前「随扩」只靠
    // 升级批人工对照（2026-12-01 pi-ai 1.7.0 才补上四键），本锁把义务变成红绿。
    // 对照读白名单表本体（customCompatKeys/customCompatDomain）而非测试夹具——
    // 本表多出上游没有的键同样红
    const { AnthropicMessagesCompatSchema, OpenAICompletionsCompatSchema } =
      await import('@earendil-works/pi-ai/providers/compat-schema');
    interface Prop {
      type?: string;
      const?: string;
      anyOf?: Array<{ const?: string }>;
    }
    const propsOf = (schema: unknown): Record<string, Prop> =>
      (schema as { properties: Record<string, Prop> }).properties;
    const legs: Array<{ protocol: CustomProviderProtocol; props: Record<string, Prop>; excluded: readonly string[] }> =
      [
        {
          protocol: 'anthropic-messages',
          props: propsOf(AnthropicMessagesCompatSchema),
          excluded: ['allowedFallbackModels'],
        },
        {
          protocol: 'openai-completions',
          props: propsOf(OpenAICompletionsCompatSchema),
          excluded: ['chatTemplateKwargs', 'chatTemplateArgs', 'openRouterRouting', 'vercelGatewayRouting'],
        },
      ];
    for (const { protocol, props, excluded } of legs) {
      const upstreamAll = Object.keys(props);
      const upstream = upstreamAll.filter((key) => !excluded.includes(key)).sort();
      // 键面双向恰等：上游增键（本表缺）与本表多键（上游无）俱红
      expect([...customCompatKeys(protocol)].sort(), `${protocol}：白名单键面 ≠ 上游键面 − 明示排除键`).toEqual(
        upstream,
      );
      // 明示排除键确在上游（排除清单不养死项）：上游下架某排除键时排除清单须同批收
      for (const key of excluded) {
        expect(upstreamAll, `${protocol}：排除键 ${key} 已不在上游——排除清单须收`).toContain(key);
      }
      // 值域逐键恰等：枚举值集全等（双向）、布尔/数值类型一致——上游改值域即红；
      // 上游新增非枚举非布尔的嵌套键而未入排除清单时 domain 为 undefined，同红
      for (const key of upstream) {
        const prop = props[key]!;
        const domain = customCompatDomain(protocol, key);
        const literals =
          prop.anyOf !== undefined
            ? prop.anyOf.map((node) => node.const)
            : prop.const !== undefined
              ? [prop.const]
              : [];
        if (literals.length > 0) {
          expect([...(Array.isArray(domain) ? domain : [])].sort(), `${protocol}：${key} 枚举值集 ≠ 上游`).toEqual(
            literals.map((literal) => String(literal)).sort(),
          );
        } else {
          expect(domain, `${protocol}：${key} 值类型 ≠ 上游`).toBe(prop.type === 'number' ? 'number' : 'boolean');
        }
      }
    }
  });

  it('在册不生效键点名面（请求级 sessionId 依赖键——04 §9 ⑥ 2026-12-01 随扩注）：只点名声明了的依赖键，未声明/他键 = 空', () => {
    expect(customCompatInertKeys({})).toEqual([]);
    // 生效键不点名（本批真正生效的两枚新键）
    expect(customCompatInertKeys({ compat: { supportsStore: true, requiresToolsWithToolHistory: true } })).toEqual([]);
    expect(
      [
        ...customCompatInertKeys({ compat: { supportsMessageThreads: true, sendSessionAffinityHeaders: false } }),
      ].sort(),
    ).toEqual(['sendSessionAffinityHeaders', 'supportsMessageThreads']);
    expect(
      [...customCompatInertKeys({ compat: { promptCacheKeyMode: 'enabled', sessionAffinityFormat: 'openai' } })].sort(),
    ).toEqual(['promptCacheKeyMode', 'sessionAffinityFormat']);
  });

  it('ToolChanges/ToolAdditions 单开依赖违例（两腿同形执法——齐开即好形）', () => {
    // anthropic 腿：ToolChanges 单开 = 静默 no-op → 坏形丢条点名
    expect(customCompatProblem('anthropic-messages', { supportsMidConvoToolChanges: true })).toContain(
      'supportsMidConvoToolChanges 需与 supportsMidConvoSystemMessages 同时开启',
    );
    // openai 腿对称件：ToolAdditions 单开同形
    expect(customCompatProblem('openai-completions', { supportsMidConvoToolAdditions: true })).toContain(
      'supportsMidConvoToolAdditions 需与 supportsMidConvoSystemMessages 同时开启',
    );
    // 齐开 = 好形（依赖满足——pi-3 件 B 原位增量块的联动开关）
    expect(
      customCompatProblem('anthropic-messages', {
        supportsMidConvoSystemMessages: true,
        supportsMidConvoToolChanges: true,
      }),
    ).toBeUndefined();
  });

  it('非对象形坏形点名', () => {
    expect(customCompatProblem('anthropic-messages', 'yes')).toContain('compat 须为对象');
    expect(customCompatProblem('openai-completions', [1])).toContain('compat 须为对象');
  });
});

describe('pi-8 批判据单源（采样参两函数——黑名单 25 键 + 标量 + 档位五档闭集〔pi-4 批升格〕）', () => {
  /** 黑名单 25 键全集（= pi-ai buildParams 具名赋位测绘闭集——升级随迁重测绘） */
  const FORBIDDEN_25 = [
    'model',
    'messages',
    'stream',
    'stream_options',
    'store',
    'prompt_cache_key',
    'prompt_cache_retention',
    'max_tokens',
    'max_completion_tokens',
    'temperature',
    'tools',
    'tool_stream',
    'tool_choice',
    'priority',
    'enable_thinking',
    'reasoning_effort',
    'reasoning',
    'thinking',
    'chat_template_kwargs',
    'chat_template_args',
    'provider',
    'providerOptions',
    'thinking_token_budget',
    'thinking_budget',
    'thinking_budget_tokens',
  ] as const;

  it('黑名单 25 键逐键恒拒（预算护栏旁路面——samplingParams 尾段 Object.assign 覆盖一切具名位）', () => {
    expect(FORBIDDEN_25).toHaveLength(25); // 全集计数锁（防例示截取）
    for (const key of FORBIDDEN_25) {
      expect(customSamplingParamsProblem({ [key]: 1 })).toContain(`键「${key}」不允许`);
    }
  });

  it('自由键好形（string/number/boolean 标量）+ 非标量值拒（防结构注入）', () => {
    expect(customSamplingParamsProblem({ top_p: 0.9, top_k: 5, frequency_penalty: 0.1, seed: 42 })).toBeUndefined();
    expect(customSamplingParamsProblem({ presence_penalty: true })).toBeUndefined();
    expect(customSamplingParamsProblem({ custom_flag: 'yes' })).toBeUndefined();
    expect(customSamplingParamsProblem({ nested: { a: 1 } })).toContain('JSON 标量');
    expect(customSamplingParamsProblem({ arr: [1] })).toContain('JSON 标量');
    expect(customSamplingParamsProblem({ nil: null })).toContain('JSON 标量');
  });

  it('按档表：档位键五档闭集（pi-4 批升格扩容）+ 叶值内外两层同执法', () => {
    expect(customSamplingParamsByThinkingLevelProblem({ off: { top_p: 0.9 } })).toBeUndefined();
    // pi-4 批升格：reasoning:true 后实际可产集恰五档——off/minimal/low/medium/high 全合法
    expect(customSamplingParamsByThinkingLevelProblem({ low: { top_p: 0.9 } })).toBeUndefined();
    expect(customSamplingParamsByThinkingLevelProblem({ high: { top_p: 0.9 } })).toBeUndefined();
    // 五档之外（xhigh/max 须 thinkingLevelMap 显式条目——自定义渠道恒不可产
    // = 静默死键，诚实律拒；随 map 声明面立题扩）+ 07 替词表「级别」形文案
    expect(customSamplingParamsByThinkingLevelProblem({ xhigh: { top_p: 0.9 } })).toContain('级别「xhigh」不支持');
    expect(customSamplingParamsByThinkingLevelProblem({ max: { top_p: 0.9 } })).toContain('级别「max」不支持');
    // 叶值同黑名单+标量两判据（内外两层同执法）
    expect(customSamplingParamsByThinkingLevelProblem({ off: { max_tokens: 999 } })).toContain(
      'samplingParamsByThinkingLevel.off 键「max_tokens」不允许',
    );
    expect(customSamplingParamsByThinkingLevelProblem({ off: { nested: {} } })).toContain(
      'samplingParamsByThinkingLevel.off.nested 值须为 JSON 标量',
    );
    expect(customSamplingParamsByThinkingLevelProblem('nope')).toContain('须为对象');
  });
});

describe('pi-4 批声明面（thinkingBudgets 判据 + reasoning 升格 + def 注册表承载面）', () => {
  it('思考预算判据（pi-4 批）：四键闭集+正整数——0/负数/非整数/xhigh 键全拒', () => {
    // 好形：四键闭集内子集+正整数
    expect(customThinkingBudgetsProblem({ low: 4096, high: 16384 })).toBeUndefined();
    expect(customThinkingBudgetsProblem({ minimal: 1 })).toBeUndefined();
    // 0 形两义拒收（openai 腿 ≤0 不发 / anthropic 腿 min 形）+ 负数 + 非整数
    expect(customThinkingBudgetsProblem({ low: 0 })).toContain('须为 ≥1 的整数');
    expect(customThinkingBudgetsProblem({ low: -100 })).toContain('须为 ≥1 的整数');
    expect(customThinkingBudgetsProblem({ low: 1.5 })).toContain('须为 ≥1 的整数');
    expect(customThinkingBudgetsProblem({ low: '4096' })).toContain('须为 ≥1 的整数');
    // 四键闭集外（xhigh/max 请求档预算侧由 pi-ai clampReasoning 降 high——不设键）
    expect(customThinkingBudgetsProblem({ xhigh: 8192 })).toContain('级别「xhigh」不支持');
    expect(customThinkingBudgetsProblem({ off: 8192 })).toContain('级别「off」不支持');
    expect(customThinkingBudgetsProblem('nope')).toContain('须为对象');
  });

  it('reasoning 升格 + def 注册表（pi-4 批承载面——工厂侧单点维护）', () => {
    const resolveKey = (): undefined => undefined;
    // 缺省占位维持 false（不宣称网关不可知的推理支持）
    const legacy = createCustomChannelProvider(
      'rg-legacy',
      { protocol: 'openai-completions', baseUrl: 'https://g.test/v1', models: ['m1'] },
      resolveKey,
    );
    expect(legacy.getModels()[0]!.reasoning).toBe(false);
    expect(customThinkingBudgetsFor('rg-legacy')).toBeUndefined(); // 未声明缺席形
    // 升格形：reasoning 直挂 Model + 预算进注册表（查询浅拷贝）
    const def: CustomProviderDef = {
      protocol: 'openai-completions',
      baseUrl: 'https://g.test/v1',
      models: ['m1'],
      reasoning: true,
      thinkingBudgets: { low: 4096, high: 16384 },
    };
    const upgraded = createCustomChannelProvider('rg-up', def, resolveKey);
    expect(upgraded.getModels()[0]!.reasoning).toBe(true);
    expect(customThinkingBudgetsFor('rg-up')).toEqual({ low: 4096, high: 16384 });
    // 浅拷贝锁：外改查询产物不串写注册表
    const leaked = customThinkingBudgetsFor('rg-up') as Record<string, number>;
    leaked['low'] = -1;
    expect(customThinkingBudgetsFor('rg-up')).toEqual({ low: 4096, high: 16384 });
    // 除名摘表（卸载腿同步——运行时除名与声明面除名同批回撤）
    unregisterCustomProviderDef('rg-up');
    expect(customThinkingBudgetsFor('rg-up')).toBeUndefined();
    // 重注册覆盖同 id（向导编辑 = 删除+重建形）
    createCustomChannelProvider('rg-up', def, resolveKey);
    expect(customThinkingBudgetsFor('rg-up')).toEqual({ low: 4096, high: 16384 });
    unregisterCustomProviderDef('rg-up'); // 测试收尾清表
    unregisterCustomProviderDef('rg-legacy');
  });
});

describe('compat 原型链键名（收官复审扫尾批①）', () => {
  it('toString / constructor / __proto__ / hasOwnProperty 键按「不被支持」拒收，不抛 TypeError', () => {
    // 修前 schema[key] 查出 Object.prototype 函数，compatValueProblem 对其调 .includes 抛 TypeError
    for (const key of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(customCompatProblem('anthropic-messages', { [key]: true }), key).toContain('不被支持');
      expect(customCompatProblem('openai-completions', { [key]: 1 }), key).toContain('不被支持');
    }
  });

  it('customCompatDomain 对原型链键名回 undefined（白名单外回 undefined 的读面契约——修前查出原型链函数）', () => {
    for (const key of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(customCompatDomain('anthropic-messages', key), key).toBeUndefined();
      expect(customCompatDomain('openai-completions', key), key).toBeUndefined();
    }
  });
});

describe('批 C·① 上下文窗口声明位（04 §9 ⑥ 2026-12-05 批注——渠道级 + 按模型覆盖表；上下文自动压缩修复）', () => {
  /** 声明面最小渠道定义件 */
  function declaredDef(extra: Partial<CustomProviderDef>): CustomProviderDef {
    return {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.example.test/v1',
      models: ['model-a', 'model-b'],
      ...extra,
    };
  }

  it('渠道级 contextWindow 生效于 Model（修前红：工厂硬挂占位 128K、声明键读侧按未知键丢条）', () => {
    const provider = createCustomChannelProvider('win-gw', declaredDef({ contextWindow: 200_000 }), () => 'sk-test');
    // 未声明回落占位 128K（翻档后的占位语义：未声明时的回落值，不再是唯一取值）
    const legacy = createCustomChannelProvider('win-legacy', declaredDef({}), () => 'sk-test');
    try {
      for (const m of provider.getModels()) expect(m.contextWindow).toBe(200_000);
      for (const m of legacy.getModels()) expect(m.contextWindow).toBe(128_000);
    } finally {
      unregisterCustomProviderDef('win-gw');
      unregisterCustomProviderDef('win-legacy');
    }
  });

  it('解析序：按模型覆盖 > 渠道级 > 占位 128K（覆盖表只盖被点名的模型）', () => {
    const provider = createCustomChannelProvider(
      'win-order',
      declaredDef({ contextWindow: 200_000, contextWindowByModel: { 'model-a': 64_000 } }),
      () => 'sk-test',
    );
    // 渠道级缺席 + 覆盖表在场：未点名模型回落占位
    const partial = createCustomChannelProvider(
      'win-partial',
      declaredDef({ contextWindowByModel: { 'model-b': 1_000_000 } }),
      () => 'sk-test',
    );
    try {
      const byId = new Map(provider.getModels().map((m) => [m.id, m.contextWindow]));
      expect(byId.get('model-a')).toBe(64_000); // 按模型胜渠道级
      expect(byId.get('model-b')).toBe(200_000); // 未点名取渠道级
      const partialById = new Map(partial.getModels().map((m) => [m.id, m.contextWindow]));
      expect(partialById.get('model-a')).toBe(128_000); // 未点名且渠道级缺席 → 占位
      expect(partialById.get('model-b')).toBe(1_000_000);
    } finally {
      unregisterCustomProviderDef('win-order');
      unregisterCustomProviderDef('win-partial');
    }
  });

  it('自有键律：模型 id 撞原型链键名（constructor）不得查出函数当窗口（收官复审扫尾批① 同族——覆盖表查键只认自有键）', () => {
    // 覆盖表在场且只点名 toString：constructor 走原型链查会取出 Object.prototype.constructor
    // （函数——真值），裸下标 table[id] 即把它当窗口挂上 Model
    const provider = createCustomChannelProvider(
      'win-proto',
      declaredDef({
        models: ['constructor', 'toString'],
        contextWindow: 33_000,
        contextWindowByModel: { toString: 65_536 },
      }),
      () => 'sk-test',
    );
    try {
      const byId = new Map(provider.getModels().map((m) => [m.id, m.contextWindow]));
      expect(byId.get('constructor')).toBe(33_000); // 表内无此自有键 → 渠道级
      expect(byId.get('toString')).toBe(65_536); // 表内自有键 → 按模型
    } finally {
      unregisterCustomProviderDef('win-proto');
    }
  });

  it('判据单源 customContextWindowProblem：正整数且不小于 8,192（0 / 负 / 非整数 / 非数 / 8,191 坏；8,192 与大窗好）', () => {
    expect(MIN_DECLARED_CONTEXT_WINDOW).toBe(8_192);
    for (const good of [8_192, 8_193, 128_000, 1_000_000]) {
      expect(customContextWindowProblem(good), `好值 ${String(good)}`).toBeUndefined();
    }
    for (const bad of [0, -1, 8_191, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '128000', null, true]) {
      expect(customContextWindowProblem(bad), `坏值 ${String(bad)}`).toContain('不小于 8,192');
    }
    // 缺席（undefined）= 未声明——非坏值（渠道级键可选）
    expect(customContextWindowProblem(undefined)).toBeUndefined();
  });

  it('覆盖表形判据：非对象 / 数组 = 条目级坏形（须为对象）；对象（含空表）放行', () => {
    for (const bad of ['x', 128000, [], null]) {
      expect(customContextWindowByModelShapeProblem(bad), `坏形 ${JSON.stringify(bad)}`).toContain('须为对象');
    }
    expect(customContextWindowByModelShapeProblem({})).toBeUndefined();
    expect(customContextWindowByModelShapeProblem({ 'model-a': 64_000 })).toBeUndefined();
  });

  it('覆盖表修剪 pruneContextWindowByModel：清单外键 / 坏值子键丢弃点名、好键保留；全好零丢弃；空表无操作', () => {
    // 清单外键降子键（条目保留——键域依赖 models 清单，整条丢渠道过重）
    const stray = pruneContextWindowByModel({ gone: 64_000, 'model-a': 32_000 }, ['model-a', 'model-b']);
    expect(stray.kept).toEqual({ 'model-a': 32_000 });
    expect(stray.dropped).toHaveLength(1);
    expect(stray.dropped[0]!.model).toBe('gone');
    expect(stray.dropped[0]!.problem).toContain('不在该渠道模型清单内');
    // 坏值子键丢弃点名（值域同渠道级）
    const badValue = pruneContextWindowByModel({ 'model-a': 100, 'model-b': 64_000 }, ['model-a', 'model-b']);
    expect(badValue.kept).toEqual({ 'model-b': 64_000 });
    expect(badValue.dropped).toHaveLength(1);
    expect(badValue.dropped[0]!.problem).toContain('不小于 8,192');
    // 全好零丢弃 / 空表无操作
    expect(pruneContextWindowByModel({ 'model-a': 64_000 }, ['model-a'])).toEqual({
      kept: { 'model-a': 64_000 },
      dropped: [],
    });
    expect(pruneContextWindowByModel({}, ['model-a'])).toEqual({ kept: {}, dropped: [] });
  });

  it('批 C 冷读清偿（甲 S1 / 乙 N6）：`__proto__` 自有键点名丢弃（不静默丢、不撞 setter）；kept 经 Object.fromEntries 收集；子键坏值点名文案改顺（值须为…）', () => {
    // JSON.parse 把 "__proto__" 造成自有数据属性、models 清单含同名 id——修前 kept[__proto__] = 数值撞
    // __proto__ setter 无操作：产物静默丢键、dropped 空（零点名）
    const table = JSON.parse('{"__proto__":200000,"model-a":64000}') as Record<string, number>;
    expect(Object.hasOwn(table, '__proto__')).toBe(true); // 夹具自证：自有键在场
    const pruned = pruneContextWindowByModel(table, ['__proto__', 'model-a']);
    expect(Object.keys(pruned.kept)).toEqual(['model-a']); // 修前红锚同形：kept 仍只含好键（无静默差）……
    expect(pruned.dropped).toEqual([{ model: '__proto__', problem: expect.stringContaining('不允许作为覆盖键') }]); // ……修前红锚：dropped 为空
    expect(Object.hasOwn(pruned.kept, '__proto__')).toBe(false);
    expect(pruned.kept['model-a']).toBe(64_000);
    // 子键坏值点名文案：值域判据串不再复用渠道级措辞（「contextWindow 须为…」→「值须为…」）
    const badValue = pruneContextWindowByModel({ 'model-b': 100 }, ['model-a', 'model-b']);
    expect(badValue.dropped).toEqual([{ model: 'model-b', problem: '值须为不小于 8,192 的整数' }]);
  });
});

describe('2026-12-10 输出上限可声明（maxTokens 键对——04 §9 ⑥ 批注；skipped-parse 根因修复）', () => {
  /** 声明面最小渠道定义件 */
  function declaredDef(extra: Partial<CustomProviderDef>): CustomProviderDef {
    return {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.example.test/v1',
      models: ['model-a', 'model-b'],
      ...extra,
    };
  }

  it('渠道级 maxTokens 生效于 Model（修前红：工厂硬挂占位 8,192、声明键读侧按未知键丢条）', () => {
    const provider = createCustomChannelProvider('mt-gw', declaredDef({ maxTokens: 32_768 }), () => 'sk-test');
    // 未声明回落占位 8,192
    const legacy = createCustomChannelProvider('mt-legacy', declaredDef({}), () => 'sk-test');
    try {
      for (const m of provider.getModels()) expect(m.maxTokens).toBe(32_768);
      for (const m of legacy.getModels()) expect(m.maxTokens).toBe(8_192);
    } finally {
      unregisterCustomProviderDef('mt-gw');
      unregisterCustomProviderDef('mt-legacy');
    }
  });

  it('解析序：按模型覆盖 > 渠道级 > 占位 8,192（覆盖表只盖被点名的模型）', () => {
    const provider = createCustomChannelProvider(
      'mt-order',
      declaredDef({ maxTokens: 32_768, maxTokensByModel: { 'model-a': 16_384 } }),
      () => 'sk-test',
    );
    const partial = createCustomChannelProvider(
      'mt-partial',
      declaredDef({ maxTokensByModel: { 'model-b': 64_000 } }),
      () => 'sk-test',
    );
    try {
      const byId = new Map(provider.getModels().map((m) => [m.id, m.maxTokens]));
      expect(byId.get('model-a')).toBe(16_384); // 按模型胜渠道级
      expect(byId.get('model-b')).toBe(32_768); // 未点名取渠道级
      const partialById = new Map(partial.getModels().map((m) => [m.id, m.maxTokens]));
      expect(partialById.get('model-a')).toBe(8_192); // 未点名且渠道级缺席 → 占位
      expect(partialById.get('model-b')).toBe(64_000);
    } finally {
      unregisterCustomProviderDef('mt-order');
      unregisterCustomProviderDef('mt-partial');
    }
  });

  it('自有键律：模型 id 撞原型链键名（constructor）不得查出函数当输出上限', () => {
    const provider = createCustomChannelProvider(
      'mt-proto',
      declaredDef({
        models: ['constructor', 'toString'],
        maxTokens: 33_000,
        maxTokensByModel: { toString: 65_536 },
      }),
      () => 'sk-test',
    );
    try {
      const byId = new Map(provider.getModels().map((m) => [m.id, m.maxTokens]));
      expect(byId.get('constructor')).toBe(33_000); // 表内无此自有键 → 渠道级
      expect(byId.get('toString')).toBe(65_536); // 表内自有键 → 按模型
    } finally {
      unregisterCustomProviderDef('mt-proto');
    }
  });

  it('判据单源 customMaxTokensProblem：正整数且不小于 1,024（0 / 负 / 非整数 / 非数 / 1,023 坏；1,024 与大值好）', () => {
    expect(MIN_DECLARED_MAX_TOKENS).toBe(1_024);
    expect(MAX_TOKENS_RULE).toContain('1,024');
    for (const good of [1_024, 1_025, 8_192, 32_768]) {
      expect(customMaxTokensProblem(good), `好值 ${String(good)}`).toBeUndefined();
    }
    for (const bad of [0, -1, 1_023, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '32768', null, true]) {
      expect(customMaxTokensProblem(bad), `坏值 ${String(bad)}`).toContain('不小于 1,024');
    }
    // 缺席（undefined）= 未声明——非坏值（渠道级键可选）
    expect(customMaxTokensProblem(undefined)).toBeUndefined();
  });

  it('覆盖表形判据：非对象 / 数组 = 条目级坏形（须为对象）；对象（含空表）放行', () => {
    for (const bad of ['x', 32768, [], null]) {
      expect(customMaxTokensByModelShapeProblem(bad), `坏形 ${JSON.stringify(bad)}`).toContain('须为对象');
    }
    expect(customMaxTokensByModelShapeProblem({})).toBeUndefined();
    expect(customMaxTokensByModelShapeProblem({ 'model-a': 16_384 })).toBeUndefined();
  });

  it('覆盖表修剪 pruneMaxTokensByModel：清单外键 / 坏值子键丢弃点名、好键保留；全好零丢弃；空表无操作', () => {
    const stray = pruneMaxTokensByModel({ gone: 16_384, 'model-a': 32_000 }, ['model-a', 'model-b']);
    expect(stray.kept).toEqual({ 'model-a': 32_000 });
    expect(stray.dropped).toHaveLength(1);
    expect(stray.dropped[0]!.model).toBe('gone');
    expect(stray.dropped[0]!.problem).toContain('不在该渠道模型清单内');
    // 坏值子键丢弃点名（值域同渠道级）
    const badValue = pruneMaxTokensByModel({ 'model-a': 100, 'model-b': 64_000 }, ['model-a', 'model-b']);
    expect(badValue.kept).toEqual({ 'model-b': 64_000 });
    expect(badValue.dropped).toEqual([{ model: 'model-a', problem: '值须为不小于 1,024 的正整数' }]);
    // 全好零丢弃 / 空表无操作
    expect(pruneMaxTokensByModel({ 'model-a': 64_000 }, ['model-a'])).toEqual({
      kept: { 'model-a': 64_000 },
      dropped: [],
    });
    expect(pruneMaxTokensByModel({}, ['model-a'])).toEqual({ kept: {}, dropped: [] });
  });

  it('`__proto__` 自有键点名丢弃（不静默丢、不撞 setter）', () => {
    const table = JSON.parse('{"__proto__":200000,"model-a":64000}') as Record<string, number>;
    expect(Object.hasOwn(table, '__proto__')).toBe(true);
    const pruned = pruneMaxTokensByModel(table, ['__proto__', 'model-a']);
    expect(Object.keys(pruned.kept)).toEqual(['model-a']);
    expect(pruned.dropped).toEqual([{ model: '__proto__', problem: expect.stringContaining('不允许作为覆盖键') }]);
    expect(Object.hasOwn(pruned.kept, '__proto__')).toBe(false);
    expect(pruned.kept['model-a']).toBe(64_000);
  });
});

describe('2026-12-13 内置模型知识表批：占位改走漏斗 + input 声明键对 + 溯源侧表', () => {
  /** 声明面最小渠道定义件 */
  function declaredDef(extra: Partial<CustomProviderDef>): CustomProviderDef {
    return {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.example.test/v1',
      models: ['model-a', 'model-b'],
      ...extra,
    };
  }

  it('Model 构造接线（修前红：工厂硬挂占位 128K / 8,192 / 仅文本）——知识表精确命中的模型取官方值', () => {
    const provider = createCustomChannelProvider(
      'mk-wired',
      declaredDef({ models: ['glm-5.4', 'unknown-model'] }),
      () => 'sk-test',
    );
    try {
      const byId = new Map(provider.getModels().map((m) => [m.id, m]));
      const glm = byId.get('glm-5.4')!;
      expect(glm.contextWindow).toBe(1_048_576); // 修前 128,000
      expect(glm.maxTokens).toBe(131_072); // 修前 8,192
      expect(glm.input).toEqual(['text', 'image']); // 修前 ['text']
      // 未命中知识表的未知模型仍走分层占位（既有保守面零变化）
      const unknown = byId.get('unknown-model')!;
      expect(unknown.contextWindow).toBe(128_000);
      expect(unknown.maxTokens).toBe(8_192);
      expect(unknown.input).toEqual(['text']);
    } finally {
      unregisterCustomProviderDef('mk-wired');
    }
  });

  it('既有声明零行为变化：渠道级 / 按模型声明照旧压过知识表（显式胜隐式）', () => {
    const provider = createCustomChannelProvider(
      'mk-declared',
      declaredDef({
        models: ['glm-5.4'],
        contextWindow: 200_000,
        maxTokens: 32_768,
        input: ['text'],
      }),
      () => 'sk-test',
    );
    const byModel = createCustomChannelProvider(
      'mk-by-model',
      declaredDef({
        models: ['glm-5.4'],
        contextWindowByModel: { 'glm-5.4': 111_111 },
        maxTokensByModel: { 'glm-5.4': 22_222 },
        inputByModel: { 'glm-5.4': ['text'] },
      }),
      () => 'sk-test',
    );
    try {
      const m = provider.getModels()[0]!;
      expect(m.contextWindow).toBe(200_000);
      expect(m.maxTokens).toBe(32_768);
      expect(m.input).toEqual(['text']);
      expect(modelMetaSourceOf('mk-declared', 'glm-5.4')).toEqual({
        contextWindow: 'user-channel',
        maxTokens: 'user-channel',
        input: 'user-channel',
      });
      const b = byModel.getModels()[0]!;
      expect(b.contextWindow).toBe(111_111);
      expect(b.maxTokens).toBe(22_222);
      expect(modelMetaSourceOf('mk-by-model', 'glm-5.4')).toEqual({
        contextWindow: 'user-model',
        maxTokens: 'user-model',
        input: 'user-model',
      });
    } finally {
      unregisterCustomProviderDef('mk-declared');
      unregisterCustomProviderDef('mk-by-model');
    }
  });

  it('input 声明：顺序归一为规范序 + 各模型产出独立数组（防跨模型共享引用串写）', () => {
    const provider = createCustomChannelProvider(
      'mk-input',
      declaredDef({ models: ['model-a', 'model-b'], input: ['image', 'text'] }),
      () => 'sk-test',
    );
    try {
      const [a, b] = provider.getModels();
      expect(a!.input).toEqual(['text', 'image']);
      expect(b!.input).toEqual(['text', 'image']);
      expect(a!.input).not.toBe(b!.input);
    } finally {
      unregisterCustomProviderDef('mk-input');
    }
  });

  it('溯源侧表生命周期：注册写入、重注册覆写整槽清陈化项、除名同步清槽、未注册返 undefined', () => {
    const first = createCustomChannelProvider(
      'mk-lifecycle',
      declaredDef({ models: ['glm-5.4', 'gone-soon'] }),
      () => 'sk-test',
    );
    expect(modelMetaSourceOf('mk-lifecycle', 'glm-5.4')?.contextWindow).toBe('catalog-exact');
    expect(modelMetaSourceOf('mk-lifecycle', 'gone-soon')?.contextWindow).toBe('placeholder');
    void first;
    // 重注册：已删模型的陈化项被清除
    createCustomChannelProvider('mk-lifecycle', declaredDef({ models: ['gpt-5-pro'] }), () => 'sk-test');
    expect(modelMetaSourceOf('mk-lifecycle', 'gone-soon')).toBeUndefined();
    expect(modelMetaSourceOf('mk-lifecycle', 'gpt-5-pro')?.contextWindow).toBe('catalog-exact');
    // 除名同步清槽
    unregisterCustomProviderDef('mk-lifecycle');
    expect(modelMetaSourceOf('mk-lifecycle', 'gpt-5-pro')).toBeUndefined();
    // 未注册渠道 / 内置一方 provider 恒 undefined
    expect(modelMetaSourceOf('never-registered', 'glm-5.4')).toBeUndefined();
    expect(modelMetaSourceOf('anthropic', 'glm-5.4')).toBeUndefined();
  });

  it('撞名防护（工厂侧第一道）：id 命中内置保留字时不写入 channelDefs 与溯源侧表', () => {
    // 取一枚真实内置 provider id 作撞名夹具（内置目录 id 集——非硬编码具体厂商）
    const builtinId = builtinProviderIds()[0]!;
    const provider = createCustomChannelProvider(
      builtinId,
      declaredDef({ models: ['glm-5.4'], thinkingBudgets: { low: 2048 } }),
      () => 'sk-test',
    );
    try {
      // Provider 对象照常返回（注册口 stack.registerCustomProvider 负责 reject）
      expect(provider.id).toBe(builtinId);
      // 但工厂侧两张表均不写——防先写后拒污染内置一方 provider 溯源与思考预算
      expect(modelMetaSourceOf(builtinId, 'glm-5.4')).toBeUndefined();
      expect(customThinkingBudgetsFor(builtinId)).toBeUndefined();
    } finally {
      unregisterCustomProviderDef(builtinId); // 幂等清理
    }
  });

  it('溯源查询返回浅拷贝（外部改写不污染侧表）', () => {
    createCustomChannelProvider('mk-copy', declaredDef({ models: ['glm-5.4'] }), () => 'sk-test');
    try {
      const got = modelMetaSourceOf('mk-copy', 'glm-5.4')!;
      expect(got).not.toBe(modelMetaSourceOf('mk-copy', 'glm-5.4'));
    } finally {
      unregisterCustomProviderDef('mk-copy');
    }
  });

  it('判据单源 customInputProblem：非空 / 闭集 text|image / 必含 text / 禁重复 / 顺序不限', () => {
    for (const good of [['text'], ['text', 'image'], ['image', 'text']]) {
      expect(customInputProblem(good), `好值 ${JSON.stringify(good)}`).toBeUndefined();
    }
    for (const bad of [
      [],
      ['image'],
      ['text', 'text'],
      ['text', 'image', 'image'],
      ['text', 'audio'],
      'text',
      null,
      42,
      {},
    ]) {
      expect(customInputProblem(bad), `坏值 ${JSON.stringify(bad)}`).toBe(
        'input 须为非空字符串数组，元素仅限 text|image、必含 text 且不可重复',
      );
    }
    // 缺席（undefined）= 未声明——非坏值
    expect(customInputProblem(undefined)).toBeUndefined();
  });

  it('覆盖表形判据 + 修剪 pruneInputByModel：清单外键 / 坏值 / __proto__ 丢弃点名；保留子键产出规范序副本', () => {
    for (const bad of ['x', ['text'], 42, null]) {
      expect(customInputByModelShapeProblem(bad), `坏形 ${JSON.stringify(bad)}`).toContain('须为对象');
    }
    expect(customInputByModelShapeProblem({})).toBeUndefined();
    expect(customInputByModelShapeProblem({ 'model-a': ['text'] })).toBeUndefined();

    const raw = {
      gone: ['text' as const],
      'model-a': ['image' as const, 'text' as const],
      'model-b': ['image' as const],
    };
    const pruned = pruneInputByModel(raw, ['model-a', 'model-b']);
    expect(pruned.kept).toEqual({ 'model-a': ['text', 'image'] }); // 顺序归一
    expect(pruned.kept['model-a']).not.toBe(raw['model-a']); // 新副本
    expect(pruned.dropped).toEqual([
      { model: 'gone', problem: '不在该渠道模型清单内' },
      { model: 'model-b', problem: '值须为非空字符串数组，元素仅限 text|image、必含 text 且不可重复' },
    ]);
    // __proto__ 自有键点名丢弃
    const protoTable = JSON.parse('{"__proto__":["text"],"model-a":["text"]}') as Record<
      string,
      readonly ('text' | 'image')[]
    >;
    const protoPruned = pruneInputByModel(protoTable, ['__proto__', 'model-a']);
    expect(Object.keys(protoPruned.kept)).toEqual(['model-a']);
    expect(protoPruned.dropped).toEqual([{ model: '__proto__', problem: expect.stringContaining('不允许作为覆盖键') }]);
    // 空表无操作
    expect(pruneInputByModel({}, ['model-a'])).toEqual({ kept: {}, dropped: [] });
  });
});
