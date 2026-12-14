/**
 * llm — 会话层恢复零件测试（04 §3.5 classifyError 单源纯函数表 + 判定序）。
 *
 * 判定序五步逐条钉死：①errorCode 码优先 ②overflow ③quota 文案族
 * ④transient 正则 ⑤保守 non-retryable。retryAssistantCall 语义三例。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// 上游溢出判据本体（对拍锁直接 import——判桶携窗后宿主不应另立第二套式）
import { getOverflowPatterns, isContextOverflow as piIsContextOverflow } from '@earendil-works/pi-ai';
import { LENGTH_TRUNCATED_MESSAGE } from '../contracts/index.js';
import { LENGTH_TRUNCATED_MESSAGE as STREAM_TRUNCATED_MESSAGE } from '../agent/stream.js';
import type { AssistantMessage as PiAssistantMessage } from '@earendil-works/pi-ai';
import type { AssistantMessage } from '../contracts/index.js';
import {
  authFamily,
  classifyError,
  diagnoseProviderFailure,
  isContextOverflow,
  isRecoverableLength,
  modelResolutionHint,
  retryAssistantCall,
  QUOTA_TEXT_PATTERN,
} from './recovery.js';
import type { ModelResolutionContext } from './recovery.js';

/* ---------------- 测试基建 ---------------- */

/**
 * 上游 NON_RETRYABLE 条目 → 能命中该条目的入桶样例文案。纯字面条目样例即自身；
 * 正则源形条目（如智谱 `"code"\s*:\s*"?1308(?![0-9])`）按已知记号代换造样——
 * 遇到未见识的正则记号即抛（人工对拍，不静默跳过）。
 */
function sampleOfUpstreamEntry(entry: string): string {
  if (!/\\s|\(\?/.test(entry)) return entry;
  const sample = entry
    .replace(/\(\?!\[[^\]]*\]\)/g, '')
    .replace(/\\s\*?/g, '')
    .replace(/"\?/g, '"');
  if (!new RegExp(entry, 'i').test(sample)) {
    throw new Error(`上游正则条目无法自动造样（出现未见识记号）——人工对拍: ${entry}`);
  }
  return sample;
}

/** 零用量 */
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

/** 组装指定终态的 assistant 消息（纯数据——classifyError 是纯函数表） */
function messageOf(opts: {
  stopReason?: AssistantMessage['stopReason'];
  errorMessage?: string;
  errorCode?: string;
  usage?: AssistantMessage['usage'];
  content?: AssistantMessage['content'];
}): AssistantMessage {
  return {
    role: 'assistant',
    content: opts.content ?? [],
    usage: opts.usage ?? NO_USAGE,
    stopReason: opts.stopReason ?? 'error',
    ...(opts.errorMessage !== undefined ? { errorMessage: opts.errorMessage } : {}),
    ...(opts.errorCode !== undefined ? { errorCode: opts.errorCode } : {}),
    timestamp: 1,
  };
}

/**
 * 上游 isContextOverflow 的类型收口（对拍锁用）：本仓 contracts AssistantMessage 与
 * pi-ai 面结构同构（缺 pi-ai 元数据字段 api）——与 recovery.ts 边界收口 toPi 同形。
 */
function upstreamIsContextOverflow(message: AssistantMessage, contextWindow?: number): boolean {
  return piIsContextOverflow(message as unknown as PiAssistantMessage, contextWindow);
}

describe('classifyError 判定序（04 §3.5 单源表）', () => {
  it('① errorCode=LLM_INFLIGHT_LIMIT → transient（码优先——即便文案同时命中溢出/配额族）', () => {
    const msg = messageOf({
      errorCode: 'LLM_INFLIGHT_LIMIT',
      errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum', // ② 族文案在场
    });
    expect(classifyError(msg)).toBe('transient');
  });

  it("①' errorCode=LLM_STREAM_IDLE_TIMEOUT → transient（04 §3.8 流停滞自愈——码优先，不靠文案正则撞词）", () => {
    // 文案携 quota 族词在场：证明 ①\' 判在 ③ 之前（码优先）；且中文文案不撞
    // ④ transient 正则——修前此消息落 ⑤ non-retryable（红）或 ③ quota（红）
    const msg = messageOf({
      errorCode: 'LLM_STREAM_IDLE_TIMEOUT',
      errorMessage: '[LLM_STREAM_IDLE_TIMEOUT] 流停滞超上限（billing 词在场测先序）',
    });
    expect(classifyError(msg)).toBe('transient');
  });

  it('② 溢出文案族 → overflow（provider 正则——Anthropic 实文）', () => {
    expect(classifyError(messageOf({ errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum' }))).toBe(
      'overflow',
    );
    expect(classifyError(messageOf({ errorMessage: 'Your input exceeds the context window of this model' }))).toBe(
      'overflow',
    );
  });

  it('③ 配额文案族 → quota（在 transient 正则之前——rate limit 归 transient、quota 族细分诊断桶）', () => {
    for (const text of ['insufficient_quota: usage limit reached', 'billing hard limit exceeded', 'out of budget']) {
      expect(classifyError(messageOf({ errorMessage: text }))).toBe('quota');
    }
  });

  it('③ QUOTA_TEXT_PATTERN 镜像对拍锁：pi-ai NON_RETRYABLE 词表配额族逐词入桶（钉定快照 11 条——pi-ai 1.7.0 实读）', () => {
    // pi-ai dist/utils/retry.js NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN 的钉定
    // 快照（该正则模块内私有不导出——QUOTA_TEXT_PATTERN 镜像同源自写，env 键名
    // 镜像对拍锁同律）。静态快照之外另有下方「上游实读」动态锁——升级后上游词表
    // 有增删即红，不再只靠人工重读。本仓前缀形（GoUsageLimit 吸收
    // GoUsageLimitError 等）覆盖等价。
    const pinnedQuotaSamples: Array<[string, string]> = [
      // [上游条目, 入桶样例文案]——纯字面条目的样例即条目本身
      ['GoUsageLimitError', 'GoUsageLimitError'],
      ['FreeUsageLimitError', 'FreeUsageLimitError'],
      ['Monthly usage limit reached', 'Monthly usage limit reached'],
      ['available balance', 'available balance'],
      ['insufficient_quota', 'insufficient_quota'],
      ['out of budget', 'out of budget'],
      ['quota exceeded', 'quota exceeded'],
      ['billing', 'billing'],
      // 1.0.x：Sign in with ChatGPT 订阅共享限额（小时级重置非秒级）
      ['subscription_sharing_usage_limit_exceeded', 'subscription_sharing_usage_limit_exceeded'],
      // 1.7.0 新增两条件：ChatGPT Business 工作区级用量上限（仅管理员可提额）
      [
        'subscription_sharing_workplace_individual_usage_limit_exceeded',
        'subscription_sharing_workplace_individual_usage_limit_exceeded',
      ],
      // 1.7.0 新增：智谱/Z.ai 用量上限错误码 1308（HTTP 429 形——上游由可重试改判不可重试）
      ['"code"\\s*:\\s*"?1308(?![0-9])', '{"error":{"code":1308,"message":"该套餐用量已达上限"}}'],
    ];
    for (const [entry, sample] of pinnedQuotaSamples) {
      expect(classifyError(messageOf({ errorMessage: sample })), `上游配额词入桶: ${entry}`).toBe('quota');
    }
  });

  it('③ QUOTA_TEXT_PATTERN 镜像动态对拍锁：实读 pi-ai utils/retry.js 的 NON_RETRYABLE 条目——双向逐条对拍（升级后上游增删即红）', () => {
    // 上游真身 = dist/utils/retry.js 的 NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN 数组
    // 字面量（模块私有不导出——只能读源码文本）。经已导出子路径反推 dist 根
    const dist = dirname(dirname(fileURLToPath(new URL(import.meta.resolve('@earendil-works/pi-ai/providers/all')))));
    const source = readFileSync(join(dist, 'utils', 'retry.js'), 'utf8');
    const start = source.indexOf('NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN = buildProviderErrorPattern([');
    expect(start, '上游 retry.js 里找不到 NON_RETRYABLE 数组字面量——上游结构变了，人工重读').toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf(']);', start));
    // 逐行取字符串字面量条目（注释行不入）：双引号条目按 JSON 规则解转义，
    // 单引号条目（正则源形——如智谱 1308）按 JS 字符串规则解转义
    const entryLine = /^\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'),?\s*$/gm;
    const entries = [...body.matchAll(entryLine)].map((m) =>
      m[1] !== undefined ? (JSON.parse(`"${m[1]}"`) as string) : (m[2] ?? '').replace(/\\(['\\])/g, '$1'),
    );
    expect(entries.length, '上游 NON_RETRYABLE 条目数').toBeGreaterThanOrEqual(11);
    // 结构防漂移：剔掉整行注释与已取条目行后，余文不得再见任何引号/反引号——上游改用
    // 拼接串或模板串时逐行正则会静默漏取，此处响亮红（人工重读）
    const leftover = body.replace(/^\s*\/\/.*$/gm, '').replace(entryLine, '');
    expect(/['"`]/.test(leftover), '上游 NON_RETRYABLE 条目出现非整行字符串字面量形——人工重读').toBe(false);
    // 前缀等价：本仓备选是上游字面量的前缀即视为覆盖（GoUsageLimit 吸收 GoUsageLimitError）；
    // 正则源形条目须逐字相同
    const isRegexSource = (text: string): boolean => /\\s|\(\?/.test(text);
    const equivalent = (alt: string, entry: string): boolean =>
      isRegexSource(alt) || isRegexSource(entry) ? alt === entry : alt.startsWith(entry) || entry.startsWith(alt);
    const alternatives = QUOTA_TEXT_PATTERN.source.replace(/^\(/, '').replace(/\)$/, '').split('|');
    // 上游 → 本镜像：每条上游条目都须被某备选覆盖
    for (const entry of entries) {
      expect(
        alternatives.some((alt) => equivalent(alt, entry)),
        `上游条目未被本镜像覆盖: ${entry}`,
      ).toBe(true);
    }
    // 本镜像 → 上游：每个备选都须仍被上游承认——上游删词而本镜像留着，会把上游已
    // 改判可重试的文案继续归 quota（重试治不了的诊断语义失真）
    for (const alt of alternatives) {
      expect(
        entries.some((entry) => equivalent(alt, entry)),
        `本镜像备选已不在上游词表: ${alt}`,
      ).toBe(true);
    }
    for (const entry of entries) {
      const sample = sampleOfUpstreamEntry(entry);
      // 样例自检：样例须真被上游条目命中（正则形条目自动造样的防漂移位）
      expect(new RegExp(entry, 'i').test(sample), `样例不命中上游条目: ${entry}`).toBe(true);
      expect(classifyError(messageOf({ errorMessage: sample })), `上游条目须入 quota 桶: ${entry}`).toBe('quota');
    }
  });

  it('④ transient 正则（429/5xx/网络/流早断）→ transient', () => {
    expect(classifyError(messageOf({ errorMessage: 'rate limit exceeded, retry after 30s' }))).toBe('transient');
    expect(classifyError(messageOf({ errorMessage: '503 service unavailable' }))).toBe('transient');
    expect(classifyError(messageOf({ errorMessage: 'fetch failed: connection refused' }))).toBe('transient');
  });

  it('⑤ 其余 → non-retryable（保守：未知/auth/参数类不重试）', () => {
    expect(classifyError(messageOf({ errorMessage: 'invalid x-api-key' }))).toBe('non-retryable');
    expect(classifyError(messageOf({ errorMessage: '某个未知错误' }))).toBe('non-retryable');
  });

  it('文案取值面：errorMessage 缺席退 content 首文本块', () => {
    const msg = messageOf({ content: [{ type: 'text', text: 'insufficient_quota via content' }] });
    expect(classifyError(msg)).toBe('quota');
  });
});

describe('isContextOverflow（三路覆盖透传）', () => {
  it('静默溢出（stop + input+cacheRead 超窗）——传窗口才启用', () => {
    const msg = messageOf({
      stopReason: 'stop',
      usage: { ...NO_USAGE, input: 1500 },
    });
    expect(isContextOverflow(msg, 1000)).toBe(true);
    expect(isContextOverflow(msg)).toBe(false); // 无窗口 = 此路关闭
  });

  it('length 零输出且 input 填满窗口（截断填满型）', () => {
    const msg = messageOf({
      stopReason: 'length',
      usage: { ...NO_USAGE, input: 990 },
    });
    expect(isContextOverflow(msg, 1000)).toBe(true);
  });

  it('限流文案不误判溢出（NON_OVERFLOW 排除面）', () => {
    expect(isContextOverflow(messageOf({ errorMessage: 'rate limit: too many requests' }))).toBe(false);
  });
});

describe('isRecoverableLength', () => {
  it('length 且 output 低于预期上限 → true（允许一次有界 compact-and-retry）', () => {
    expect(isRecoverableLength(messageOf({ stopReason: 'length', usage: { ...NO_USAGE, output: 100 } }), 4000)).toBe(
      true,
    );
    // output 恰达上限 = 正常截断，不可恢复
    expect(isRecoverableLength(messageOf({ stopReason: 'length', usage: { ...NO_USAGE, output: 4000 } }), 4000)).toBe(
      false,
    );
  });
});

describe('retryAssistantCall（有界重试零件语义）', () => {
  it('非可重试（quota 文案）立即返回不重试', async () => {
    let calls = 0;
    const final = await retryAssistantCall(
      async () => {
        calls++;
        return messageOf({ errorMessage: 'insufficient_quota' });
      },
      { enabled: true, maxRetries: 2, baseDelayMs: 1 },
    );
    expect(calls).toBe(1);
    expect(final.stopReason).toBe('error');
  });

  it('transient（rate limit）按 maxRetries 重试后成功', async () => {
    let calls = 0;
    const final = await retryAssistantCall(
      async () => {
        calls++;
        return calls === 1 ? messageOf({ errorMessage: 'rate limit exceeded' }) : messageOf({ stopReason: 'stop' });
      },
      { enabled: true, maxRetries: 1, baseDelayMs: 1 },
    );
    expect(calls).toBe(2);
    expect(final.stopReason).toBe('stop');
  });

  it('aborted 终态永不重试原样返回', async () => {
    let calls = 0;
    const final = await retryAssistantCall(
      async () => {
        calls++;
        return messageOf({ stopReason: 'aborted', errorMessage: 'cancelled' });
      },
      { enabled: true, maxRetries: 2, baseDelayMs: 1 },
    );
    expect(calls).toBe(1);
    expect(final.stopReason).toBe('aborted');
  });

  it('policy 禁用 = 直通第一响应', async () => {
    let calls = 0;
    const final = await retryAssistantCall(
      async () => {
        calls++;
        return messageOf({ errorMessage: 'rate limit exceeded' });
      },
      { enabled: false, maxRetries: 3, baseDelayMs: 1 },
    );
    expect(calls).toBe(1);
    expect(final.stopReason).toBe('error');
  });
});

describe('diagnoseProviderFailure（07 §5 provider 产品级文案律——两形态判据）', () => {
  it('unconfigured：errorCode 判位（run settle 只透文案时退 [CODE] 前缀判位兜底）', () => {
    const byCode = diagnoseProviderFailure(
      { errorMessage: '模型解析失败：无此 provider', errorCode: 'LLM_MODEL_NOT_FOUND' },
      'acme/ultra-1',
    );
    expect(byCode?.kind).toBe('unconfigured');
    expect(byCode?.hint).toContain('acme/ultra-1'); // 点名模型标识（可行动）
    expect(byCode?.hint).toContain('BERRY_AGENT_MODEL'); // 配置途径

    const byText = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_SPEC_INVALID] 模型解析失败：标识不合法' },
      'acme/ultra-1',
    );
    expect(byText?.kind).toBe('unconfigured'); // 文案 [CODE] 前缀兜底判位
  });

  it('unconfigured：pi-ai 原生报文形 Provider is not configured → 凭证途径指路（P0 pattern-miss 修）', () => {
    // pi-ai models 在 provider 凭证解析失败时抛出（非宿主合成码——文案判位兜底）；
    // 修前该报文形既不判 unconfigured 也不判 auth（pattern-miss 裸原文直出）
    const r = diagnoseProviderFailure(
      { errorMessage: 'Provider is not configured: anthropic' },
      'anthropic/claude-sonnet-5',
    );
    expect(r?.kind).toBe('unconfigured');
    expect(r?.hint).toContain('anthropic'); // 点名 provider
    expect(r?.hint).toContain('ANTHROPIC_API_KEY'); // env 凭证途径指路
    expect(r?.hint).toContain('--model-provider'); // 凭证表绑定行通路（ob-1 回填——manual 行带绑定即进供血面）
    expect(r?.hint).toContain('BERRY_AGENT_MODEL'); // 换模型途径
    expect(r?.hint).toContain('Provider is not configured'); // 上游原文降附注
  });

  it('auth：文案正则族（401/403/invalid api key）→ 点名 provider + 凭证途径', () => {
    const r1 = diagnoseProviderFailure({ errorMessage: 'Request failed with status 401 Unauthorized' }, 'acme/ultra-1');
    expect(r1?.kind).toBe('auth');
    expect(r1?.hint).toContain('acme'); // provider 名（斜杠前段）
    expect(r1?.hint).toContain('ANTHROPIC_API_KEY'); // env 凭证途径指路

    const r2 = diagnoseProviderFailure({ errorMessage: 'invalid x-api-key provided' }, 'acme/ultra-1');
    expect(r2?.kind).toBe('auth');
  });

  it('上游原文降附注：超 200 字符截断（原文只在附注不占主位）', () => {
    const long = `${'x'.repeat(300)} 401`;
    const r = diagnoseProviderFailure({ errorMessage: long }, 'acme/ultra-1');
    expect(r?.kind).toBe('auth');
    expect(r!.hint.length).toBeLessThan(400); // 300 字符原文被截到 ≤200 附注 + 文案主体
    expect(r!.hint.endsWith('…')).toBe(true);
  });

  it('非两形态回 undefined（transient/quota/未知——原文直出不套本面）', () => {
    expect(diagnoseProviderFailure({ errorMessage: 'rate limit exceeded' }, 'acme/ultra-1')).toBeUndefined();
    expect(diagnoseProviderFailure({ errorMessage: 'insufficient_quota: billing' }, 'acme/ultra-1')).toBeUndefined();
    expect(diagnoseProviderFailure({}, 'acme/ultra-1')).toBeUndefined(); // 空文案不判 auth
  });
});

/* ---------------- 模型解析指路（2026-12-10 模型解析指路批——04 §5 批注） ---------------- */

/** 上下文构造基（缺省 = 目录隔离形；分叉字段按用例覆写） */
function contextOf(over: Partial<ModelResolutionContext> = {}): ModelResolutionContext {
  return {
    dataDir: '/tmp/berry-probe',
    settingsPath: '/tmp/berry-probe/settings.json',
    settingsExists: false,
    customProviderIds: [],
    defaultDataDir: '/Users/example/.berry-agent',
    ...over,
  };
}

describe('modelResolutionHint / diagnoseProviderFailure 诊断上下文分叉（2026-12-10 模型解析指路批）', () => {
  it('模型 id 缺席形对症尾按协议分叉（增量审查 MINOR 3——anthropic-messages 渠道不指路必败的 discover）', () => {
    const openai = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型解析失败' },
      'newapi/glm-x',
      contextOf({
        settingsExists: true,
        customProviderIds: ['newapi'],
        providerModels: ['glm-5.3'],
        providerProtocol: 'openai-completions',
      }),
    );
    expect(openai?.hint).toContain('berry models discover newapi');

    const anthropic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型解析失败' },
      'an-relay/claude-x',
      contextOf({
        settingsExists: true,
        customProviderIds: ['an-relay'],
        providerModels: ['claude-5'],
        providerProtocol: 'anthropic-messages',
      }),
    );
    expect(anthropic?.hint).not.toContain('berry models discover'); // 必败命令不指路
    expect(anthropic?.hint).toContain('berry models status'); // status 出路恒在
  });

  it('目录隔离形：数据目录 ≠ 默认目录且无 settings.json → hint 点名目录绝对路径与「无 settings.json」（修前红：现行文案两事实皆不含）', () => {
    const context = contextOf();
    const hint = modelResolutionHint('newapi/glm-5.3', context);
    expect(hint).toBeDefined();
    expect(hint).toContain('/tmp/berry-probe'); // 目录绝对路径点名
    expect(hint).toContain('无 settings.json'); // settings 缺席点名
    expect(hint).toContain('berry models status'); // 交叉引用状态面（对等批注⑨——headless 可达出路）
    expect(hint).toContain('/Users/example/.berry-agent'); // 默认目录对照位（换目录即换配置）
    // diagnose 面：同分叉文案进 unconfigured hint（含上游原文附注）
    const diagnostic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型解析失败：provider 未注册：newapi' },
      'newapi/glm-5.3',
      context,
    );
    expect(diagnostic?.kind).toBe('unconfigured');
    expect(diagnostic?.hint).toContain('无 settings.json');
    expect(diagnostic?.hint).toContain('/tmp/berry-probe');
  });

  it('渠道未定义形：settings 在场但 customProviders 无该 id → hint 点名现有渠道清单（修前红）', () => {
    const context = contextOf({
      settingsExists: true,
      customProviderIds: ['other-gw', 'relay'],
    });
    const hint = modelResolutionHint('newapi/glm-5.3', context);
    expect(hint).toBeDefined();
    expect(hint).toContain('未定义渠道 "newapi"');
    expect(hint).toContain('berry models status'); // 渠道未定义形交叉引用（对等批注⑨）
    expect(hint).toContain('other-gw');
    expect(hint).toContain('relay'); // 清单全列——用户一眼区分成因
    expect(hint).toContain('settings.json');
  });

  it('渠道未定义形：现有渠道为零 → 清单位如实「无」（不臆造）', () => {
    const context = contextOf({ settingsExists: true });
    const hint = modelResolutionHint('newapi/glm-5.3', context);
    expect(hint).toContain('现有渠道：无');
  });

  it('模型 id 缺席形：provider 在册但 id 不在 models 清单 → hint 点名清单内容（修前红：照抄可修形）', () => {
    const context = contextOf({
      settingsExists: true,
      customProviderIds: ['newapi'],
      providerModels: ['glm-5.3', 'glm-5.2'],
      providerProtocol: 'openai-completions', // 协议在场才附 discover 尾（⑨+增量 MINOR 3 同律）
    });
    const hint = modelResolutionHint('newapi/glm-5.4', context);
    expect(hint).toBeDefined();
    expect(hint).toContain('渠道 "newapi" 已注册');
    expect(hint).toContain('模型 id "glm-5.4"');
    expect(hint).toContain('glm-5.3');
    expect(hint).toContain('glm-5.2'); // 清单内容点名
    // diagnose 面同分叉（「模型不存在」报文形）
    const diagnostic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型不存在：newapi/glm-5.4' },
      'newapi/glm-5.4',
      context,
    );
    expect(diagnostic?.kind).toBe('unconfigured');
    expect(diagnostic?.hint).toContain('不在其 models 清单');
    expect(diagnostic?.hint).toContain('berry models discover'); // id 缺席形交叉引用发现动词
    expect(diagnostic?.hint).toContain('glm-5.3');
  });

  it('内置渠道形：provider 是内置目录 id → 不走目录隔离/渠道未定义分叉（拼写指路归通用文案）', () => {
    const context = contextOf(); // 无 settings.json 的隔离目录
    expect(modelResolutionHint('anthropic/claude-typo-model', context)).toBeUndefined();
    // diagnose 面回落通用文案（含 BERRY_AGENT_MODEL 途径）
    const diagnostic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型不存在：anthropic/claude-typo-model' },
      'anthropic/claude-typo-model',
      context,
    );
    expect(diagnostic?.kind).toBe('unconfigured');
    expect(diagnostic?.hint).toContain('BERRY_AGENT_MODEL');
    expect(diagnostic?.hint).not.toContain('无 settings.json'); // 内置渠道不走目录分叉
  });

  it('上下文缺席 = 通用文案零变化（旧调用面兼容）；清单超帽截断计数', () => {
    // 缺席：分叉函数回 undefined、diagnose 回通用文案
    expect(modelResolutionHint('newapi/glm-5.3', undefined)).toBeUndefined();
    const diagnostic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_NOT_FOUND] 模型解析失败：provider 未注册：newapi' },
      'newapi/glm-5.3',
    );
    expect(diagnostic?.hint).toContain('BERRY_AGENT_MODEL');
    expect(diagnostic?.hint).not.toContain('无 settings.json');
    // 超帽：20 项清单只列前 8 + 计数（防 hint 刷屏）
    const many = Array.from({ length: 20 }, (_, i) => `model-${i}`);
    const hint = modelResolutionHint(
      'newapi/glm-5.4',
      contextOf({ settingsExists: true, customProviderIds: ['newapi'], providerModels: many }),
    );
    expect(hint).toContain('model-7');
    expect(hint).not.toContain('model-8');
    expect(hint).toContain('20');
  });

  it('标识形非法（SPEC_INVALID 族）→ 分叉函数不接管（provider 段不可提取，通用文案归位）', () => {
    const context = contextOf({ settingsExists: true, customProviderIds: ['newapi'] });
    expect(modelResolutionHint('no-slash', context)).toBeUndefined();
    const diagnostic = diagnoseProviderFailure(
      { errorMessage: '[LLM_MODEL_SPEC_INVALID] 模型标识格式非法' },
      'no-slash',
      context,
    );
    expect(diagnostic?.kind).toBe('unconfigured');
    expect(diagnostic?.hint).toContain('模型标识格式非法'); // 上游原文附注在场
  });
});

describe('authFamily 分面判定（04 §3.5 分面加判注——B3 批裁决二）', () => {
  it('码优先：errorCode=LLM_AUTH_INVALID 即判中（文案位任意/缺席均判中）', () => {
    expect(authFamily('任意报文', 'LLM_AUTH_INVALID')).toBe(true);
    expect(authFamily('', 'LLM_AUTH_INVALID')).toBe(true);
  });

  it('文案位 AUTH_TEXT_PATTERN 同源复用：401/403/invalid api key/unauthorized/permission denied 族判中', () => {
    for (const text of [
      'Request failed with status 401 Unauthorized',
      'Error 403: permission denied',
      'invalid x-api-key provided',
      'incorrect api key',
      'unauthorized: token expired',
    ]) {
      expect(authFamily(text)).toBe(true);
    }
  });

  it('非 auth 文案不判中（transient/quota/overflow/未知族——分面与桶表互不侵蚀）', () => {
    for (const text of [
      '',
      'rate limit exceeded, retry after 30s',
      'insufficient_quota: billing',
      'prompt is too long: 213462 tokens',
      '某个未知错误',
    ]) {
      expect(authFamily(text)).toBe(false);
    }
  });

  it('非 auth 错误码不判中（码位只认 LLM_AUTH_INVALID）', () => {
    expect(authFamily('whatever', 'LLM_RATE_LIMITED')).toBe(false);
    expect(authFamily('whatever', 'LLM_QUOTA_EXCEEDED')).toBe(false);
    expect(authFamily('whatever', undefined)).toBe(false);
  });

  it('分面加判非改桶（桶表零改回归）：auth 文案 classifyError 仍落 non-retryable、authFamily 独立判中——两判分立两立', () => {
    // recovery-live-401 既有锁的单元面：401 → non-retryable + 零盲重试不因分面加判而破
    const msg = messageOf({ errorMessage: 'Request failed with status 401 Unauthorized' });
    expect(classifyError(msg)).toBe('non-retryable');
    expect(authFamily(msg.errorMessage ?? '')).toBe(true);
  });
});

/* ---------------- 批 C·③ 判桶携窗（04 §3.5 批注【批 C·③】——上下文自动压缩修复） ---------------- */

describe('批 C·③ 判桶携窗：classifyError 第二参透传 pi-ai isContextOverflow（静默溢出 / length 零输出两路以窗为门）', () => {
  const W = 128_000;
  const threshold = Math.floor(W * 0.99); // 上游 length 路门槛（窗 × 0.99——128K 窗下恰为整）

  it('静默溢出形（stop + input+cacheRead 大于窗）：携窗 → overflow；不携窗维持 non-retryable（修前红：两路结构性关闭）', () => {
    const silent = messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: 5_000, cacheRead: W - 4_000 } });
    expect(classifyError(silent, W)).toBe('overflow');
    expect(classifyError(silent)).toBe('non-retryable'); // 无窗 = 此路关闭（既有律维持）
  });

  it('length 零输出形（output 0 且 input+cacheRead 不小于窗 × 0.99）：携窗 → overflow（修前红）；output 1 不判', () => {
    const filled = messageOf({ stopReason: 'length', usage: { ...NO_USAGE, input: threshold } });
    expect(classifyError(filled, W)).toBe('overflow');
    expect(classifyError(filled)).toBe('non-retryable');
    // 普通 max_tokens 截断（有输出 / 未填满窗）不判溢出
    expect(
      classifyError(messageOf({ stopReason: 'length', usage: { ...NO_USAGE, input: threshold, output: 1 } }), W),
    ).toBe('non-retryable');
    expect(classifyError(messageOf({ stopReason: 'length', usage: { ...NO_USAGE, input: threshold - 1 } }), W)).toBe(
      'non-retryable',
    );
  });

  it('边界同上游：静默路等于窗不判（严格大于）、窗 +1 判；length 路门槛 −1 不判、门槛恰判', () => {
    expect(classifyError(messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: W } }), W)).toBe('non-retryable');
    expect(classifyError(messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: W + 1 } }), W)).toBe('overflow');
  });

  it('坏窗（0 / 负 / NaN / 非有限）视同不携窗——不放大重试面', () => {
    const silent = messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: W + 1 } });
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(classifyError(silent, bad), String(bad)).toBe('non-retryable');
    }
  });

  it('甲 S5：导出面 isContextOverflow 的坏窗归一——0 / 负 / NaN / 非有限视同未传（stop 超窗形不判）；好窗照判', () => {
    const silent = messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: 1500 } });
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isContextOverflow(silent, bad), String(bad)).toBe(false);
    }
    expect(isContextOverflow(silent, 1000)).toBe(true);
  });

  it('乙 N2：usage 缺席的 length / stop 终值携窗不抛（违约 StreamFn 防御）——视同不溢出；usage 为 null 同形；error 终值不涉窗', () => {
    // 违约形：pi-ai AssistantMessage.usage 必填、faux 错误形携 DEFAULT_USAGE——仅不经流边界归一的 StreamFn 可达
    const noUsage = (stopReason: AssistantMessage['stopReason']): AssistantMessage =>
      ({ role: 'assistant', content: [], stopReason, timestamp: 1 }) as unknown as AssistantMessage;
    for (const stopReason of ['length', 'stop'] as const) {
      expect(classifyError(noUsage(stopReason), 1000), stopReason).toBe('non-retryable'); // 修前红：TypeError（reading 'output' / 'input'）
      expect(isContextOverflow(noUsage(stopReason), 1000), stopReason).toBe(false);
      const nullUsage = { ...noUsage(stopReason), usage: null } as unknown as AssistantMessage;
      expect(classifyError(nullUsage, 1000), `${stopReason}/null`).toBe('non-retryable');
    }
    // error 终值走文案路：窗不参与、usage 缺席不抛（显式报错照判）
    expect(classifyError({ ...noUsage('error'), errorMessage: 'prompt is too long' }, 1000)).toBe('overflow');
  });

  it('同值锁：无宿主合成码时 classifyError(m, w) 判 overflow ⇔ pi-ai isContextOverflow(m, w)（单一判定源——不另立第二套式）', () => {
    const samples: AssistantMessage[] = [
      messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: W + 1 } }),
      messageOf({ stopReason: 'stop', usage: { ...NO_USAGE, input: W } }),
      messageOf({ stopReason: 'length', usage: { ...NO_USAGE, input: threshold } }),
      messageOf({ stopReason: 'length', usage: { ...NO_USAGE, input: threshold, output: 1 } }),
      messageOf({ errorMessage: 'prompt is too long: 213462 tokens > 200000 maximum' }),
      messageOf({ errorMessage: 'rate limit: too many requests' }),
      messageOf({ errorMessage: 'insufficient_quota: usage limit reached' }),
      messageOf({ errorMessage: '某个未知错误' }),
    ];
    for (const sample of samples) {
      for (const window of [undefined, W, 1_000]) {
        const text = `${sample.stopReason}/${String(sample.errorMessage ?? '')}/${String(window)}`;
        expect(classifyError(sample, window) === 'overflow', text).toBe(upstreamIsContextOverflow(sample, window));
      }
    }
  });
});

describe('批 C·③ 上游溢出判据对拍锁（锁 22——pi-ai 1.7.0 dist/utils/overflow.js Case 2 / Case 3 门槛式；修前修后同绿：上游改式即红）', () => {
  const W = 200; // 200 × 0.99 = 198 恰为整数——门槛位无浮点歧义
  const threshold = Math.floor(W * 0.99);

  it('行为锁：stop 路 = 窗 → false / 窗 +1 → true；length 路 门槛 −1 → false / 门槛 → true / output 1 → false；不传窗两路皆 false', () => {
    const at = (stopReason: AssistantMessage['stopReason'], usage: AssistantMessage['usage'], errorMessage?: string) =>
      messageOf({ stopReason, usage, ...(errorMessage !== undefined ? { errorMessage } : {}) });
    expect(upstreamIsContextOverflow(at('stop', { ...NO_USAGE, input: W }), W)).toBe(false);
    expect(upstreamIsContextOverflow(at('stop', { ...NO_USAGE, input: W + 1 }), W)).toBe(true);
    // cacheRead 并入分子（上游两桶口径——非四桶全和）
    expect(upstreamIsContextOverflow(at('stop', { ...NO_USAGE, input: 100, cacheRead: W + 1 - 100 }), W)).toBe(true);
    expect(upstreamIsContextOverflow(at('length', { ...NO_USAGE, input: threshold - 1 }), W)).toBe(false);
    expect(upstreamIsContextOverflow(at('length', { ...NO_USAGE, input: threshold }), W)).toBe(true);
    expect(upstreamIsContextOverflow(at('length', { ...NO_USAGE, input: threshold, output: 1 }), W)).toBe(false);
    expect(upstreamIsContextOverflow(at('length', { ...NO_USAGE, input: threshold }))).toBe(false);
    expect(upstreamIsContextOverflow(at('stop', { ...NO_USAGE, input: W + 1 }))).toBe(false);
  });

  it('源码锚锁：overflow.js 的三式与两前置字面在场（inputTokens > contextWindow / contextWindow * 0.99 / usage.output === 0 / stopReason "stop"·"length"）', () => {
    // 上游真身 = dist/utils/overflow.js（经已导出子路径反推 dist 根——QUOTA 动态锁同法）
    const dist = dirname(dirname(fileURLToPath(new URL(import.meta.resolve('@earendil-works/pi-ai/providers/all')))));
    const source = readFileSync(join(dist, 'utils', 'overflow.js'), 'utf8');
    const fnStart = source.indexOf('export function isContextOverflow(');
    expect(fnStart, '上游 overflow.js 里找不到 isContextOverflow——结构变了，人工重读').toBeGreaterThan(-1);
    const body = source.slice(fnStart);
    for (const anchor of [
      'message.stopReason === "stop"',
      'message.usage.input + message.usage.cacheRead',
      'inputTokens > contextWindow',
      'message.stopReason === "length" && message.usage.output === 0',
      'contextWindow * 0.99',
      'inputTokens >= contextWindow * 0.99',
    ]) {
      expect(body.includes(anchor), `上游门槛式不在场: ${anchor}`).toBe(true);
    }
    // 文案路前置：Case 1 只对 error 判（宿主补丁正则同前置的对拍锚）
    expect(body.includes('message.stopReason === "error" && message.errorMessage')).toBe(true);
  });
});

/* ---------------- 批 C·③ 宿主自持溢出文案补丁（04 §3.5 批注【批 C·③ 之补丁件】+ 主控补充注） ---------------- */

describe('批 C·③ 宿主自持溢出文案补丁：无单位 of N 形 / 无所有格微形 / 中文两形固定字面；前置门槛与自带排除', () => {
  /** 宿主补丁覆盖的四形样本（回归锁与上游对拍共用） */
  const HOST_PATCH_SAMPLES = [
    "This model's maximum context length of 128000", // 无单位（上游只认带 tokens 单位或括号形）
    'exceeds model maximum context length (128000)', // 无所有格微形（上游式要求 model's / models）
    '输入长度超出模型最大上下文长度 (128000 tokens)', // 中文样本甲（04 §3.5 主控补充注 ② 固定字面）
    '消息长度超过该模型支持的上下文上限', // 中文样本乙（固定字面——留扩展位：网关真实报文待用户确认）
  ];

  it('四形 → overflow（修前红：上游 OVERFLOW_PATTERNS 全不中 → non-retryable）', () => {
    for (const sample of HOST_PATCH_SAMPLES) {
      expect(classifyError(messageOf({ errorMessage: sample })), sample).toBe('overflow');
    }
  });

  it('上游对拍锁（修前修后同绿）：四形上游 getOverflowPatterns 皆不中——上游表补入同形时本锁红、提示宿主补丁可重推导（冗余无害）', () => {
    const upstream = getOverflowPatterns();
    expect(upstream.length).toBeGreaterThan(20); // 上游表在（结构哨兵——表被搬走即红）
    for (const sample of HOST_PATCH_SAMPLES) {
      expect(
        upstream.some((pattern) => pattern.test(sample)),
        sample,
      ).toBe(false);
    }
  });

  it('限流类文案含 token 词面不误判（自带排除——上游 NON_OVERFLOW 同抄）：rate limit / too many requests / Throttling 前缀即便带溢出词面', () => {
    for (const sample of [
      'Rate limit exceeded: too many tokens, please retry',
      'Throttling error: maximum context length of 128000',
      'Service unavailable: exceeds model maximum context length (128000)',
      'rate limit hit — 输入长度超出模型最大上下文长度 (128000 tokens)',
      'Too many requests: 消息长度超过该模型支持的上下文上限',
    ]) {
      expect(classifyError(messageOf({ errorMessage: sample })), sample).not.toBe('overflow');
    }
  });

  it('前置门槛：仅对 stopReason=error 的终值判——stop / aborted 携同一文案不判（length 零输出路另以窗为门）', () => {
    for (const sample of HOST_PATCH_SAMPLES) {
      expect(classifyError(messageOf({ stopReason: 'stop', errorMessage: sample })), sample).toBe('non-retryable');
      expect(classifyError(messageOf({ stopReason: 'aborted', errorMessage: sample })), sample).toBe('non-retryable');
      // length 终值携 provider 文案：未填满窗不判（只走上游 length 零输出路——以窗为门）
      expect(classifyError(messageOf({ stopReason: 'length', errorMessage: sample }), 128_000), sample).toBe(
        'non-retryable',
      );
    }
  });

  it('length 终值携宿主合成截断文案 LENGTH_TRUNCATED_MESSAGE 不判 overflow（04 §3.5 主控补充注 ①——普通 max_tokens 截断不得走溢出腿；刻画锁）', () => {
    const truncated = messageOf({ stopReason: 'length', errorMessage: LENGTH_TRUNCATED_MESSAGE });
    expect(classifyError(truncated, 128_000)).toBe('non-retryable');
    expect(classifyError(truncated)).toBe('non-retryable');
    // 契约面单源：agent 面再出口与 contracts 定义同值（迁入零漂移）
    expect(STREAM_TRUNCATED_MESSAGE).toBe(LENGTH_TRUNCATED_MESSAGE);
  });

  it('甲 S3：带单位形宿主补丁不抢（负向前瞻）——「… maximum context length of N tokens」无 exceeds 前缀：宿主不中、上游亦不中 → non-retryable（那是上游的位；变异摘前瞻即红）', () => {
    for (const sample of [
      "This model's maximum context length of 131072 tokens", // 冷读探针 P1-N1 形
      'maximum context length of 128000 tokens',
    ]) {
      expect(classifyError(messageOf({ errorMessage: sample })), sample).toBe('non-retryable');
    }
    // 对照：同形去单位即宿主位（补上游漏的形）
    expect(classifyError(messageOf({ errorMessage: "This model's maximum context length of 131072" }))).toBe(
      'overflow',
    );
  });

  it('文案取值面同律：补丁读 content 首文本块（errorMessage 缺席时）', () => {
    expect(
      classifyError(messageOf({ content: [{ type: 'text', text: '输入长度超出模型最大上下文长度 (128000 tokens)' }] })),
    ).toBe('overflow');
  });

  it('上下文压力缩帽 25% 护栏（04 §3.5 L137 2026-12-14 批）：高 out/ctx 比例与网关硬限不误判 overflow，真逼近满载（≥75%）才判 overflow', () => {
    const lengthMsg = (input: number, output: number, cacheRead = 0) =>
      messageOf({
        stopReason: 'length',
        errorMessage: LENGTH_TRUNCATED_MESSAGE,
        usage: { input, output, cacheRead, cacheWrite: 0, totalTokens: input + output + cacheRead },
      });

    // ① 知识表 out === ctx（如 200K / 200K）在 50% 上下文撞 length：不得误判 overflow（留给自动续写）
    expect(classifyError(lengthMsg(100_000, 16_000), 200_000, 200_000)).toBe('non-retryable');
    // ② GLM-5.1（204,800 / 131,072 = 64%）在 40% 上下文（82K）撞 length：effectiveFloor = 51,200，剩余 122K ≥ 51.2K → 不判 overflow
    expect(classifyError(lengthMsg(82_000, 16_000), 204_800, 131_072)).toBe('non-retryable');
    // ③ GLM-4.5（131,072 / 98,304 = 75%）在 30% 上下文（40K）撞 length：effectiveFloor = 32,768，剩余 91K ≥ 32.8K → 不判 overflow
    expect(classifyError(lengthMsg(40_000, 8_192), 131_072, 98_304)).toBe('non-retryable');
    // ④ 上游网关硬限（1M 窗仅用 10K，模型名义 131K 输出，网关 8K 截断）：剩余 990K >> 131K → 不判 overflow
    expect(classifyError(lengthMsg(10_000, 8_192), 1_048_576, 131_072)).toBe('non-retryable');
    // ⑤ 真上下文逼近满载（128K 窗已占 124K，剩 4K < effectiveFloor 32K，且实际输出 2K < 32K）→ 确诊 overflow
    expect(classifyError(lengthMsg(100_000, 2_000, 24_000), 128_000, 32_768)).toBe('overflow');
    // ⑥ GLM-5.1 真正逼近满载（204,800 已占 180K，剩 24.8K < 51.2K，输出 10K < 51.2K）→ 确诊 overflow
    expect(classifyError(lengthMsg(180_000, 10_000), 204_800, 131_072)).toBe('overflow');
    // ⑦ 边界：已占 ≥ 75% 但本次输出达到 effectiveFloor（无压窄迹象）→ 不判 overflow
    expect(classifyError(lengthMsg(180_000, 51_200), 204_800, 131_072)).toBe('non-retryable');
    // ⑧ 兼容：不传 desiredMaxOutput（二参形）或传非法值，判据关闭、与既有行为全等
    expect(classifyError(lengthMsg(100_000, 2_000, 24_000), 128_000)).toBe('non-retryable');
    expect(classifyError(lengthMsg(100_000, 2_000, 24_000), 128_000, 0)).toBe('non-retryable');
  });
});
