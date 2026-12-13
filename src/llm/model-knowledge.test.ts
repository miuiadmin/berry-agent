/**
 * llm — 内置模型知识表、归一化与七阶匹配漏斗回归锁（2026-12-13 内置模型知识表批）。
 *
 * 覆盖：数据不变量锁 / 厂商 K 进制换算锁 / 归一化正反例锁（含能力词永不剥负例、修饰符分隔符只认连字符）/
 * 七阶独立漏斗逐级断言锁（①–⑦ + 单字段 null 跳 ⑥ 落 ⑦ 分层占位总律 + 原型链护栏）/
 * 官方真值锁（gpt-5-pro / chat-latest / gpt-5.3-codex / GLM-5.4 / gpt-5.6-cyber /
 * 多源冲突按来源级别取值的现行裁定值）。
 */
import { describe, expect, it } from 'vitest';
import {
  canonModelId,
  convertWindowTokens,
  KNOWLEDGE_AS_OF,
  MIN_EMBEDDED_WINDOW_TOKENS,
  normalizedCandidates,
  PLACEHOLDER_CONTEXT_WINDOW,
  PLACEHOLDER_MAX_TOKENS,
  PLACEHOLDER_REASONING_MAX_TOKENS,
  preprocessModelId,
  resolveCustomModelMeta,
  VENDOR_K_BASE,
} from './model-knowledge.js';
import { KNOWLEDGE_ROWS } from './model-knowledge.data.js';

describe('内置模型知识表：数据不变量锁（04 §9 ⑥ v2.8.16）', () => {
  it('行数与 id 数钉死（213 行 / 378 id）、ctx >= 4,096、out >= 1,024、out <= ctx（含 out===ctx 13 行）、id 小写去重唯一、不同行折叠零碰撞、asOf 符合 YYYY-MM-DD', () => {
    expect(KNOWLEDGE_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(KNOWLEDGE_ROWS).toHaveLength(213);

    const exactSeen = new Map<string, number>();
    const canonSeen = new Map<string, number>();
    const normSeen = new Map<string, number>();
    const vendors = new Set<string>();
    const validStatuses = new Set(['active', 'preview', 'deprecated', 'retired', 'unknown']);
    let outEqCtxCount = 0;
    let ctxNullCount = 0;
    let outNullCount = 0;
    let imgNullCount = 0;
    let rsNullCount = 0;
    let minCtx = Number.POSITIVE_INFINITY;
    let minOut = Number.POSITIVE_INFINITY;

    for (let i = 0; i < KNOWLEDGE_ROWS.length; i++) {
      const row = KNOWLEDGE_ROWS[i]!;
      expect(row.ids.length, `row#${i} ids 非空`).toBeGreaterThan(0);
      expect(row.vendor.trim().length, `row#${i} vendor 非空`).toBeGreaterThan(0);
      vendors.add(row.vendor);
      expect(validStatuses.has(row.st), `row#${i} st=${row.st}`).toBe(true);
      expect(row.asOf, `row#${i} asOf`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.src.trim().length, `row#${i} src 非空`).toBeGreaterThan(0);

      // v2.8.12：ctx 下界 4,096（现行表最小值 allenai/olmo-2-0325-32b-instruct = 4,096），
      // 与第 ⑤ 阶内嵌窗口词下界护栏 8,192 目的不同；数据锁只校验，不为过锁改官方核实值
      if (row.ctx !== null) {
        expect(Number.isSafeInteger(row.ctx) && row.ctx >= 4_096, `row#${i} (${row.ids[0]}) ctx >= 4096`).toBe(true);
        if (row.ctx < minCtx) minCtx = row.ctx;
      } else {
        ctxNullCount++;
      }
      if (row.out !== null) {
        expect(Number.isSafeInteger(row.out) && row.out >= 1_024, `row#${i} (${row.ids[0]}) out >= 1024`).toBe(true);
        if (row.out < minOut) minOut = row.out;
      } else {
        outNullCount++;
      }
      // v2.8.13：允许 out === ctx（如实保留 13 行：7 行一方上限等于整窗〔含 ernie-5.5-flash-preview 与 NVIDIA Nano 30B〕+
      // 3 行官方明示不单设输出上限的推导值〔grok-4.7 / grok-4.6 / step-3.7-flash〕+ 3 行 Phi-4 厂商自营托管口径；
      // gpt-oss-120b / gpt-oss-20b 依第三方托管限额不入表口径覆写为 out: null），严禁 out > ctx
      if (row.ctx !== null && row.out !== null) {
        expect(row.out, `row#${i} (${row.ids[0]}) out <= ctx`).toBeLessThanOrEqual(row.ctx);
        if (row.out === row.ctx) outEqCtxCount++;
      }
      if (row.img !== null) expect(typeof row.img).toBe('boolean');
      else imgNullCount++;
      if (row.rs !== null) expect(typeof row.rs).toBe('boolean');
      else rsNullCount++;

      for (const id of row.ids) {
        expect(id, `row#${i} id 小写无空白`).toBe(id.trim().toLowerCase());
        expect(id.length).toBeGreaterThan(0);
        expect(/\s/.test(id)).toBe(false);
        expect(exactSeen.has(id), `重复精确 id: ${id}`).toBe(false);
        exactSeen.set(id, i);

        // 不同行的 ids 经 canon 折叠不得碰撞（同行静态别名折叠重合允许）
        const cKey = canonModelId(id);
        if (canonSeen.has(cKey)) {
          expect(canonSeen.get(cKey), `不同行 canon 碰撞: ${cKey}`).toBe(i);
        } else {
          canonSeen.set(cKey, i);
        }

        const nKey = canonModelId(preprocessModelId(id));
        if (normSeen.has(nKey)) {
          expect(normSeen.get(nKey), `不同行 canon(preprocess) 碰撞: ${nKey}`).toBe(i);
        } else {
          normSeen.set(nKey, i);
        }
      }
    }

    expect(exactSeen.size).toBe(378);
    expect(vendors.size).toBe(29);
    expect(ctxNullCount).toBe(5);
    expect(outNullCount).toBe(61);
    expect(imgNullCount).toBe(13);
    expect(rsNullCount).toBe(0);
    expect(outEqCtxCount).toBe(13);
    expect(minCtx).toBe(4_096);
    expect(minOut).toBe(4_000);
  });

  it('全表解析不变量锁：全部 378 枚收录 id 经 resolveCustomModelMeta({}, id) 恒满足 maxTokens <= contextWindow', () => {
    for (const row of KNOWLEDGE_ROWS) {
      for (const id of row.ids) {
        const res = resolveCustomModelMeta({}, id);
        expect(
          res.maxTokens,
          `${id}: maxTokens(${res.maxTokens}) 不得超过 contextWindow(${res.contextWindow})`,
        ).toBeLessThanOrEqual(res.contextWindow);
      }
    }
  });
});

describe('厂商 K 进制换算锁（convertWindowTokens）', () => {
  it('十进制 1000 组 / 二进制 1024 组 / OpenAI -1m 特例与 -Nk / 未列名及未知厂商默认 1000', () => {
    // 十进制 1,000 组
    for (const vendor of ['anthropic', 'xai', 'alibaba-qwen', 'amazon', 'microsoft', 'upstage', 'cohere']) {
      expect(convertWindowTokens(1, 'm', vendor), vendor).toBe(1_000_000);
      expect(convertWindowTokens(200, 'k', vendor), vendor).toBe(200_000);
    }
    // 二进制 1,024 组
    for (const vendor of [
      'google',
      'mistral',
      'deepseek',
      'zhipu-glm',
      'moonshot-kimi',
      'bytedance-doubao',
      'tencent-hunyuan',
      'nvidia',
      'meta',
    ]) {
      expect(convertWindowTokens(1, 'm', vendor), vendor).toBe(1_048_576);
      expect(convertWindowTokens(256, 'k', vendor), vendor).toBe(262_144);
    }
    // OpenAI 特例：-1m 取 1,050,000；非 1M 的 -Nk 按 1,000
    expect(convertWindowTokens(1, 'm', 'openai')).toBe(1_050_000);
    expect(convertWindowTokens(2, 'm', 'openai')).toBe(2_000_000);
    expect(convertWindowTokens(128, 'k', 'openai')).toBe(128_000);
    // 未列名在表厂商（minimax / baidu-ernie / stepfun / sensetime）与未知厂商默认保守 1,000
    for (const vendor of ['minimax', 'baidu-ernie', 'stepfun', 'sensetime', 'unknown-vendor', undefined]) {
      expect(convertWindowTokens(1, 'm', vendor), String(vendor)).toBe(1_000_000);
      expect(convertWindowTokens(256, 'k', vendor), String(vendor)).toBe(256_000);
    }
    // 原型链键名（constructor / toString / __proto__ / valueOf）不得取到 Object.prototype 函数，保守回落 1,000
    expect(Object.getPrototypeOf(VENDOR_K_BASE)).toBeNull();
    for (const protoKey of ['constructor', 'toString', '__proto__', 'valueOf']) {
      expect(convertWindowTokens(1, 'm', protoKey), protoKey).toBe(1_000_000);
      expect(convertWindowTokens(256, 'k', protoKey), protoKey).toBe(256_000);
    }
    // 非法数值护栏
    expect(convertWindowTokens(0, 'k', 'openai')).toBeUndefined();
    expect(convertWindowTokens(-1, 'm', 'openai')).toBeUndefined();
    expect(convertWindowTokens(1.5, 'k', 'openai')).toBeUndefined();
  });
});

describe('归一化正反例锁（preprocessModelId / canonModelId / normalizedCandidates）', () => {
  it('正例：路由尾 / 斜杠命名空间 / 区域前缀 / 16 项托管点号厂商前缀 / Bedrock 版本尾 / 多段数字标点折叠', () => {
    expect(preprocessModelId('z-ai/glm-5.4:free')).toBe('glm-5.4');
    expect(preprocessModelId('@cf/zai-org/glm-5.3:batch')).toBe('glm-5.3');
    expect(preprocessModelId('accounts/fireworks/models/deepseek-v4-pro')).toBe('deepseek-v4-pro');
    expect(preprocessModelId('us.anthropic.claude-sonnet-4-5-20250929-v1:0')).toBe('claude-sonnet-4-5-20250929');
    expect(preprocessModelId('global.amazon.nova-2-lite-v1:0')).toBe('nova-2-lite');
    expect(preprocessModelId('eu.mistral.mistral-large-v2:0')).toBe('mistral-large');
    expect(preprocessModelId('apac.zai.glm-5.4')).toBe('glm-5.4');
    // 16 项托管厂商闭集全过
    for (const prefix of [
      'anthropic',
      'amazon',
      'meta',
      'zai',
      'deepseek',
      'mistral',
      'cohere',
      'google',
      'openai',
      'xai',
      'qwen',
      'moonshot',
      'minimax',
      'nvidia',
      'ai21',
      'writer',
    ]) {
      expect(preprocessModelId(`${prefix}.test-model`), prefix).toBe('test-model');
    }
    // canon 折叠数字间 . / _ / -（含多段 1.2.3 连续数字）
    expect(canonModelId('GLM-5.4')).toBe('glm-5-4');
    expect(canonModelId('deepseek-v4_1')).toBe('deepseek-v4-1');
    expect(canonModelId('model-1.2.3')).toBe('model-1-2-3');
  });

  it('正例：六形日期快照尾与十二词非能力修饰符逐层剥离（先保留快照键再剥日期，防抹平参数差异）', () => {
    expect(normalizedCandidates('claude-sonnet-4.5-20250929-latest')).toEqual([
      'claude-sonnet-4-5-20250929-latest',
      'claude-sonnet-4-5-20250929',
      'claude-sonnet-4-5',
    ]);
    expect(normalizedCandidates('foo-2025-12-11')).toEqual(['foo-2025-12-11', 'foo']);
    expect(normalizedCandidates('foo-20260420')).toEqual(['foo-20260420', 'foo']);
    expect(normalizedCandidates('foo-260915')).toEqual(['foo-260915', 'foo']);
    expect(normalizedCandidates('foo-05-2026')).toEqual(['foo-05-2026', 'foo']);
    expect(normalizedCandidates('foo-2512')).toEqual(['foo-2512', 'foo']);
    expect(normalizedCandidates('foo-0813-fp8')).toEqual(['foo-0813-fp8', 'foo-0813', 'foo']);
    for (const mod of [
      'latest',
      'fast',
      'highspeed',
      'ultrafast',
      'ultraspeed',
      'preview',
      'beta',
      'experimental',
      'contributor',
      'nvfp4',
      'fp8',
      'bf16',
    ]) {
      expect(normalizedCandidates(`foo-${mod}`), mod).toEqual([`foo-${mod}`, 'foo']);
    }
  });

  it('负例：未入 16 项闭集的点号前缀不剥；能力／尺寸／模态／思考／窗口词永不剥', () => {
    // 非闭集点号厂商前缀不剥
    expect(preprocessModelId('acme.glm-5.4')).toBe('acme.glm-5.4');
    // 能力 / 尺寸 / 模态 / 思考 / 窗口词永不剥（只产首候选，不剥后缀）
    const forbiddenStripWords = [
      'foo-mini',
      'foo-nano',
      'foo-flash',
      'foo-lite',
      'foo-pro',
      'foo-airx',
      'foo-vl',
      'foo-vision',
      'glm-5v',
      'gpt-5.6-cyber',
      'command-a-reasoning',
      'qwen-thinking',
      'grok-4-non-reasoning',
      'kimi-k3-256k',
      'gpt-5-1m',
    ];
    for (const raw of forbiddenStripWords) {
      expect(normalizedCandidates(raw), `不应剥离能力词: ${raw}`).toEqual([canonModelId(raw)]);
    }
    // 真实参数隔离验证：gpt-5.6-sol-cyber 不得剥 -cyber 冒充 gpt-5.6-sol (1,050,000)
    const cyberVariant = resolveCustomModelMeta({}, 'gpt-5.6-sol-cyber');
    expect(cyberVariant.contextWindow).toBe(400_000); // 只能落第 ⑥ 阶 gpt-5 家族保守值，不得误中 gpt-5.6-sol
    expect(cyberVariant.sources.contextWindow).toBe('family');
  });

  it('冷读第 3 轮：修饰符分隔符只认连字符——`.` / `_` 分隔形不剥，不得借更宽的分隔符命中表内行', () => {
    // 连字符正例：十二词清单在规范里一律 `-latest` / `-fast` … 连字符形，剥后命中 glm-4.6 行
    expect(normalizedCandidates('glm-4.6-latest')).toEqual(['glm-4-6-latest', 'glm-4-6']);
    const hyphen = resolveCustomModelMeta({}, 'glm-4.6-latest');
    expect(hyphen.contextWindow).toBe(204_800);
    expect(hyphen.sources.contextWindow).toBe('catalog-normalized');

    // 点号 / 下划线形：`canon` 只折叠数字间标点，修饰符前的 `.` / `_` 不在可剥清单——只产首候选、不剥层，
    // 不命中 glm-4.6 行（也无 glm-4 家族规则），三项全落第 ⑦ 阶占位
    for (const sep of ['.', '_']) {
      const raw = `glm-4.6${sep}latest`;
      expect(normalizedCandidates(raw), raw).toEqual([canonModelId(raw)]);
      const separated = resolveCustomModelMeta({}, raw);
      expect(separated.contextWindow, raw).toBe(PLACEHOLDER_CONTEXT_WINDOW);
      expect(separated.sources, raw).toEqual({
        contextWindow: 'placeholder',
        maxTokens: 'placeholder',
        input: 'placeholder',
      });
    }
  });
});

describe('七阶独立匹配漏斗逐级断言锁（resolveCustomModelMeta）', () => {
  it('第 ① 阶按模型声明 > 第 ② 阶渠道级声明 > 第 ③ 阶知识表精确命中（三项各自独立落源）', () => {
    // 只声明 contextWindow 渠道级 + inputByModel：三项各自落不同阶
    const res = resolveCustomModelMeta(
      {
        contextWindow: 200_000,
        inputByModel: { 'glm-5.4': ['image', 'text'] },
      },
      'glm-5.4',
    );
    expect(res.contextWindow).toBe(200_000);
    expect(res.sources.contextWindow).toBe('user-channel');
    expect(res.maxTokens).toBe(131_072);
    expect(res.sources.maxTokens).toBe('catalog-exact');
    expect(res.input).toEqual(['text', 'image']); // 顺序已归一为规范序
    expect(res.sources.input).toBe('user-model');

    // ① 压过 ②，② 压过 ③
    const userWins = resolveCustomModelMeta(
      {
        contextWindow: 300_000,
        contextWindowByModel: { 'glm-5.4': 500_000 },
        maxTokens: 16_384,
        maxTokensByModel: { 'glm-5.4': 64_000 },
        input: ['text'],
      },
      'glm-5.4',
    );
    expect(userWins.contextWindow).toBe(500_000);
    expect(userWins.sources.contextWindow).toBe('user-model');
    expect(userWins.maxTokens).toBe(64_000);
    expect(userWins.sources.maxTokens).toBe('user-model');
    expect(userWins.input).toEqual(['text']);
    expect(userWins.sources.input).toBe('user-channel');
  });

  it('第 ① 阶原型链护栏：模型 id 撞 constructor / toString / __proto__ 不读原型属性', () => {
    const res = resolveCustomModelMeta(
      {
        contextWindowByModel: { 'glm-5.4': 200_000 },
        maxTokensByModel: { 'glm-5.4': 16_384 },
        inputByModel: { 'glm-5.4': ['text', 'image'] },
      },
      'constructor',
    );
    expect(res.contextWindow).toBe(PLACEHOLDER_CONTEXT_WINDOW);
    expect(res.maxTokens).toBe(PLACEHOLDER_MAX_TOKENS);
    expect(res.input).toEqual(['text']);
    expect(res.sources).toEqual({
      contextWindow: 'placeholder',
      maxTokens: 'placeholder',
      input: 'placeholder',
    });
  });

  it('第 ③ 阶精确命中与第 ④ 阶归一化命中分立（不折叠精确索引 vs 折叠/剥词归一化索引）', () => {
    // 仅大小写与首尾空白不同 → 仍属第 ③ 阶 'catalog-exact'
    const exact = resolveCustomModelMeta({}, '  GLM-5.4  ');
    expect(exact.sources).toEqual({
      contextWindow: 'catalog-exact',
      maxTokens: 'catalog-exact',
      input: 'catalog-exact',
    });

    // 数字间标点折叠（glm-5-4 ≠ 表内字面 glm-5.4）→ 第 ④ 阶 'catalog-normalized'
    const folded = resolveCustomModelMeta({}, 'glm-5-4');
    expect(folded.contextWindow).toBe(1_048_576);
    expect(folded.maxTokens).toBe(131_072);
    expect(folded.input).toEqual(['text', 'image']);
    expect(folded.sources).toEqual({
      contextWindow: 'catalog-normalized',
      maxTokens: 'catalog-normalized',
      input: 'catalog-normalized',
    });

    // 托管前缀 + Bedrock 版本尾 + 路由尾 + 修饰符 + 未知日期快照 → 第 ④ 阶
    const hosted = resolveCustomModelMeta({}, 'us.anthropic.claude-sonnet-4-5-20260101-v1:0:free');
    expect(hosted.contextWindow).toBe(200_000);
    expect(hosted.maxTokens).toBe(64_000);
    expect(hosted.input).toEqual(['text', 'image']);
    expect(hosted.sources.contextWindow).toBe('catalog-normalized');

    // 裸 id 命中表内带命名空间或 Bedrock 前缀的行（microsoft/phi-4、amazon.nova-2-lite-v1:0）
    const barePhi = resolveCustomModelMeta({}, 'phi-4');
    expect(barePhi.contextWindow).toBe(16_384);
    expect(barePhi.sources.contextWindow).toBe('catalog-normalized');
    const bareNova = resolveCustomModelMeta({}, 'nova-2-lite');
    expect(bareNova.contextWindow).toBe(1_000_000);
    expect(bareNova.sources.contextWindow).toBe('catalog-normalized');
  });

  it('第 ⑤ 阶内嵌窗口词加同族行（按厂商 K 进制、下界 8,192 护栏、同族行在场与缺席双分支）', () => {
    // 同族行在场（moonshot-kimi 二进制 1024；kimi-k3 输出 1,048,576 按内嵌窗口 262,144 封顶守 maxTokens <= contextWindow）
    const kimiWin = resolveCustomModelMeta({}, 'kimi-k3-256k');
    expect(kimiWin.contextWindow).toBe(262_144);
    expect(kimiWin.sources.contextWindow).toBe('id-window');
    expect(kimiWin.maxTokens).toBe(262_144);
    expect(kimiWin.sources.maxTokens).toBe('catalog-normalized');
    expect(kimiWin.input).toEqual(['text', 'image']);
    expect(kimiWin.sources.input).toBe('catalog-normalized');

    // 同族行在场（OpenAI -1m 取 1,050,000；-256k 取 256,000）
    const openai1m = resolveCustomModelMeta({}, 'gpt-5-1m');
    expect(openai1m.contextWindow).toBe(1_050_000);
    expect(openai1m.sources.contextWindow).toBe('id-window');
    expect(openai1m.maxTokens).toBe(128_000);
    expect(openai1m.sources.maxTokens).toBe('catalog-normalized');
    const openai256k = resolveCustomModelMeta({}, 'gpt-5-256k');
    expect(openai256k.contextWindow).toBe(256_000);
    expect(openai256k.sources.contextWindow).toBe('id-window');

    // 同族行在场但 out === null 且 rs === true：依总律跳过第 ⑥ 阶直接落第 ⑦ 阶推理占位 32,768
    const minimaxWin = resolveCustomModelMeta({}, 'minimax-m4-256k');
    expect(minimaxWin.contextWindow).toBe(256_000); // minimax 默认十进制 1,000
    expect(minimaxWin.sources.contextWindow).toBe('id-window');
    expect(minimaxWin.maxTokens).toBe(PLACEHOLDER_REASONING_MAX_TOKENS);
    expect(minimaxWin.sources.maxTokens).toBe('placeholder');
    expect(minimaxWin.input).toEqual(['text', 'image']);
    expect(minimaxWin.sources.input).toBe('catalog-normalized');

    // 同族行缺席但命中第 ⑥ 阶家族：ctx 走 id-window（默认 K=1000），out/img 续落 family
    const noSiblingWithFamily = resolveCustomModelMeta({}, 'gpt-5.9-256k');
    expect(noSiblingWithFamily.contextWindow).toBe(256_000);
    expect(noSiblingWithFamily.sources.contextWindow).toBe('id-window');
    expect(noSiblingWithFamily.maxTokens).toBe(128_000);
    expect(noSiblingWithFamily.sources.maxTokens).toBe('family');
    expect(noSiblingWithFamily.input).toEqual(['text', 'image']);
    expect(noSiblingWithFamily.sources.input).toBe('family');

    // 同族行缺席且无家族规则：仅换算 ctx（默认 K=1000），out/img 落 placeholder
    const unknownWin = resolveCustomModelMeta({}, 'acme-custom-256k');
    expect(unknownWin.contextWindow).toBe(256_000);
    expect(unknownWin.sources).toEqual({
      contextWindow: 'id-window',
      maxTokens: 'placeholder',
      input: 'placeholder',
    });

    // 下界护栏 >= 8,192：不足 8,192 时窗口词无效，整体降入第 ⑥/⑦ 阶
    expect(MIN_EMBEDDED_WINDOW_TOKENS).toBe(8_192);
    const tinyUnknown = resolveCustomModelMeta({}, 'acme-custom-8k'); // 8 * 1000 = 8,000 < 8,192
    expect(tinyUnknown.contextWindow).toBe(PLACEHOLDER_CONTEXT_WINDOW);
    expect(tinyUnknown.sources.contextWindow).toBe('placeholder');
    const tinyFamily = resolveCustomModelMeta({}, 'gpt-5-4k'); // 4,000 < 8,192 → 整体降入第 ⑥ 阶 gpt-5 家族
    expect(tinyFamily.contextWindow).toBe(400_000);
    expect(tinyFamily.sources.contextWindow).toBe('family');
    // 边界恰等于 8,192（二进制厂商 8 * 1024 = 8,192）放行，且输出按内嵌窗口 8,192 封顶
    const exactGuard = resolveCustomModelMeta({}, 'glm-5.4-8k');
    expect(exactGuard.contextWindow).toBe(8_192);
    expect(exactGuard.sources.contextWindow).toBe('id-window');
    expect(exactGuard.maxTokens).toBe(8_192);
    expect(exactGuard.sources.maxTokens).toBe('catalog-normalized');

    // 小内嵌窗口对分层占位与家族规则输出同样封顶（不超内嵌窗）
    const smallReasoningWin = resolveCustomModelMeta({}, 'minimax-m4-16k');
    expect(smallReasoningWin.contextWindow).toBe(16_000);
    expect(smallReasoningWin.maxTokens).toBe(16_000);
    expect(smallReasoningWin.sources.maxTokens).toBe('placeholder');
    const smallFamilyWin = resolveCustomModelMeta({}, 'gpt-5.9-16k');
    expect(smallFamilyWin.contextWindow).toBe(16_000);
    expect(smallFamilyWin.maxTokens).toBe(16_000);
    expect(smallFamilyWin.sources.maxTokens).toBe('family');
  });

  it('第 ⑥ 阶保守家族规则与版本代际下界隔离', () => {
    const cases: Array<{
      id: string;
      ctx: number;
      out: number;
      outSrc: 'family' | 'placeholder';
      img: readonly ('text' | 'image')[];
      imgSrc: 'family' | 'placeholder';
    }> = [
      { id: 'claude-opus-6', ctx: 1_000_000, out: 128_000, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
      { id: 'gpt-5.9', ctx: 400_000, out: 128_000, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
      { id: 'gpt-7.1', ctx: 1_050_000, out: 128_000, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
      { id: 'gemini-4.9', ctx: 1_048_576, out: 65_536, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
      { id: 'glm-5.9', ctx: 204_800, out: 131_072, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'glm-6.1', ctx: 1_048_576, out: 131_072, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'deepseek-v5.2', ctx: 1_048_576, out: 393_216, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'deepseek-flash-2', ctx: 1_048_576, out: 393_216, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'qwen3.7-next', ctx: 1_000_000, out: 65_536, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'qwen3.9-max', ctx: 1_000_000, out: 65_536, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'qwen4-next', ctx: 1_000_000, out: 65_536, outSrc: 'family', img: ['text'], imgSrc: 'placeholder' },
      { id: 'kimi-k2.9', ctx: 262_144, out: 32_768, outSrc: 'placeholder', img: ['text'], imgSrc: 'placeholder' },
      { id: 'kimi-k4.1', ctx: 1_048_576, out: 131_072, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
      {
        id: 'minimax-m3.5',
        ctx: 1_000_000,
        out: 32_768,
        outSrc: 'placeholder',
        img: ['text', 'image'],
        imgSrc: 'family',
      },
      {
        id: 'minimax-m5',
        ctx: 1_000_000,
        out: 32_768,
        outSrc: 'placeholder',
        img: ['text', 'image'],
        imgSrc: 'family',
      },
      { id: 'grok-4.9', ctx: 500_000, out: 8_192, outSrc: 'placeholder', img: ['text', 'image'], imgSrc: 'family' },
      { id: 'doubao-seed-3.0', ctx: 262_144, out: 131_072, outSrc: 'family', img: ['text', 'image'], imgSrc: 'family' },
    ];
    for (const c of cases) {
      const r = resolveCustomModelMeta({}, c.id);
      expect(r.contextWindow, `${c.id}.ctx`).toBe(c.ctx);
      expect(r.sources.contextWindow, `${c.id}.ctxSrc`).toBe('family');
      expect(r.maxTokens, `${c.id}.out`).toBe(c.out);
      expect(r.sources.maxTokens, `${c.id}.outSrc`).toBe(c.outSrc);
      expect(r.input, `${c.id}.img`).toEqual(c.img);
      expect(r.sources.input, `${c.id}.imgSrc`).toBe(c.imgSrc);
    }

    // 低于代际下界的旧代未知模型（含同主版本内的旧次代 qwen3.6-35b-a3b / qwen3-max / qwen3-235b-a22b /
    // minimax-m2 / minimax-m2.5 等）不得误中家族规则，须落第 ⑦ 阶保守 placeholder
    for (const below of [
      'claude-opus-4-9',
      'gpt-4.9',
      'gemini-2.9',
      'glm-4.9',
      'deepseek-v4.9',
      'qwen2.9-max',
      'qwen3-max',
      'qwen3-235b-a22b',
      'qwen3-8b',
      'qwen3-vl-plus',
      'qwen3.5-397b-a17b',
      'qwen3.6-35b-a3b',
      'kimi-k1.5',
      'minimax-m2',
      'minimax-m2.5',
      'minimax-m2.7-highspeed',
      'minimax-mini',
      'grok-3.9',
      'doubao-seed-2.9',
    ]) {
      const r = resolveCustomModelMeta({}, below);
      expect(r.sources, `${below} 应落 placeholder`).toEqual({
        contextWindow: 'placeholder',
        maxTokens: 'placeholder',
        input: 'placeholder',
      });
    }
  });

  it('第 ⑦ 阶分层占位与单字段 null 总律（推理 out=null → 32,768；非推理 out=null → 8,192；小窗封顶；禁止把 null 当 0）', () => {
    // 命中知识表、rs=true、out=null（minimax-m4）→ out 落 32,768 placeholder
    const rsNullOut = resolveCustomModelMeta({}, 'minimax-m4');
    expect(rsNullOut.contextWindow).toBe(1_000_000);
    expect(rsNullOut.sources.contextWindow).toBe('catalog-exact');
    expect(rsNullOut.maxTokens).toBe(PLACEHOLDER_REASONING_MAX_TOKENS);
    expect(rsNullOut.sources.maxTokens).toBe('placeholder');
    expect(rsNullOut.input).toEqual(['text', 'image']);
    expect(rsNullOut.sources.input).toBe('catalog-exact');

    // 命中知识表、rs=false、out=null（grok-4.20-non-reasoning）→ out 落 8,192 placeholder
    const nonRsNullOut = resolveCustomModelMeta({}, 'grok-4.20-non-reasoning');
    expect(nonRsNullOut.contextWindow).toBe(1_000_000);
    expect(nonRsNullOut.maxTokens).toBe(PLACEHOLDER_MAX_TOKENS);
    expect(nonRsNullOut.sources.maxTokens).toBe('placeholder');

    // 小窗口行 + out=null：分层占位按生效 contextWindow 封顶（phi-4-reasoning-vision-15b 16K / olmo-2 4K）
    const phiSmall = resolveCustomModelMeta({}, 'microsoft/phi-4-reasoning-vision-15b');
    expect(phiSmall.contextWindow).toBe(16_384);
    expect(phiSmall.sources.contextWindow).toBe('catalog-exact');
    expect(phiSmall.maxTokens).toBe(16_384);
    expect(phiSmall.sources.maxTokens).toBe('placeholder');

    const olmoSmall = resolveCustomModelMeta({}, 'allenai/olmo-2-0325-32b-instruct');
    expect(olmoSmall.contextWindow).toBe(4_096);
    expect(olmoSmall.sources.contextWindow).toBe('catalog-exact');
    expect(olmoSmall.maxTokens).toBe(4_096);
    expect(olmoSmall.sources.maxTokens).toBe('placeholder');

    // 用户收窄 contextWindow 且未显式声明 maxTokens 时，知识表输出同律按生效 contextWindow 封顶；
    // 用户显式声明 maxTokens 时保持用户原值不动
    const narrowed = resolveCustomModelMeta({ contextWindow: 16_384 }, 'glm-5.4');
    expect(narrowed.contextWindow).toBe(16_384);
    expect(narrowed.maxTokens).toBe(16_384);
    expect(narrowed.sources.maxTokens).toBe('catalog-exact');
    const explicitBoth = resolveCustomModelMeta({ contextWindow: 16_384, maxTokens: 32_768 }, 'glm-5.4');
    expect(explicitBoth.maxTokens).toBe(32_768);
    expect(explicitBoth.sources.maxTokens).toBe('user-channel');

    // 命中知识表但三项全 null（perplexity/sonar）→ 全落分层占位（绝非 0）
    const allNull = resolveCustomModelMeta({}, 'perplexity/sonar');
    expect(allNull.contextWindow).toBe(PLACEHOLDER_CONTEXT_WINDOW);
    expect(allNull.maxTokens).toBe(PLACEHOLDER_MAX_TOKENS);
    expect(allNull.input).toEqual(['text']);
    expect(allNull.sources).toEqual({
      contextWindow: 'placeholder',
      maxTokens: 'placeholder',
      input: 'placeholder',
    });
  });
});

describe('官方真值锁（04 §9 ⑥ item 7）', () => {
  it('gpt-5-pro / chat-latest / gpt-5.3-codex / GLM-5.4 / gpt-5.6-cyber / gpt-oss 精确命中官方真值', () => {
    const gpt5Pro = resolveCustomModelMeta({}, 'gpt-5-pro');
    expect(gpt5Pro.contextWindow).toBe(400_000);
    expect(gpt5Pro.maxTokens).toBe(272_000);
    expect(gpt5Pro.input).toEqual(['text', 'image']);
    expect(gpt5Pro.sources.contextWindow).toBe('catalog-exact');

    const chatLatest = resolveCustomModelMeta({}, 'chat-latest');
    expect(chatLatest.contextWindow).toBe(400_000);
    expect(chatLatest.sources.contextWindow).toBe('catalog-exact');

    const codex53 = resolveCustomModelMeta({}, 'gpt-5.3-codex');
    expect(codex53.contextWindow).toBe(400_000);
    expect(codex53.sources.contextWindow).toBe('catalog-exact');

    const glm54 = resolveCustomModelMeta({}, 'GLM-5.4');
    expect(glm54.contextWindow).toBe(1_048_576);
    expect(glm54.maxTokens).toBe(131_072);
    expect(glm54.input).toEqual(['text', 'image']);
    expect(glm54.sources).toEqual({
      contextWindow: 'catalog-exact',
      maxTokens: 'catalog-exact',
      input: 'catalog-exact',
    });

    const cyber = resolveCustomModelMeta({}, 'gpt-5.6-cyber');
    expect(cyber.contextWindow).toBe(400_000);
    expect(cyber.sources.contextWindow).toBe('catalog-exact');

    // v2.8.10 多档输出取较小档（qwen4-max：思考 262,144 / 非思考 131,072 → 131,072）
    const qwen4Max = resolveCustomModelMeta({}, 'qwen4-max');
    expect(qwen4Max.contextWindow).toBe(1_000_000);
    expect(qwen4Max.maxTokens).toBe(131_072);
    expect(qwen4Max.input).toEqual(['text', 'image']);
    expect(qwen4Max.sources.maxTokens).toBe('catalog-exact');

    // 快照参数差异不被逐层剥离抹平：gpt-4o-2024-05-13 (4,096) vs gpt-4o (16,384)
    const gpt4oMay = resolveCustomModelMeta({}, 'openai/gpt-4o-2024-05-13:free');
    expect(gpt4oMay.maxTokens).toBe(4_096);
    expect(gpt4oMay.sources.maxTokens).toBe('catalog-normalized');
    const gpt4oBase = resolveCustomModelMeta({}, 'gpt-4o');
    expect(gpt4oBase.maxTokens).toBe(16_384);
    expect(gpt4oBase.sources.maxTokens).toBe('catalog-exact');

    // v2.8.11 开放权重第三方托管限额不入表：gpt-oss-120b / gpt-oss-20b 精确命中 ctx=131,072 与 text-only，
    // out 为官方未公布 null（rs=true）→ 走推理分层占位 32,768
    for (const ossId of ['gpt-oss-120b', 'gpt-oss-20b']) {
      const oss = resolveCustomModelMeta({}, ossId);
      expect(oss.contextWindow, `${ossId}.ctx`).toBe(131_072);
      expect(oss.sources.contextWindow, `${ossId}.ctxSrc`).toBe('catalog-exact');
      expect(oss.maxTokens, `${ossId}.out`).toBe(PLACEHOLDER_REASONING_MAX_TOKENS);
      expect(oss.sources.maxTokens, `${ossId}.outSrc`).toBe('placeholder');
      expect(oss.input, `${ossId}.img`).toEqual(['text']);
      expect(oss.sources.input, `${ossId}.imgSrc`).toBe('catalog-exact');
    }

    // v2.8.12/v2.8.13 表内取整值按厂商 K 进制钉定与无上限推导值：
    // 未列名厂商保守十进制（step-5 / ernie-5.5-flash-preview / step-3.7-flash），
    // 列名厂商按二进制（llama-4-scout 10M = 10,485,760、nvidia-nemotron-3-nano-30b-a3b-bf16 1M = 1,048,576）
    const step5 = resolveCustomModelMeta({}, 'step-5');
    expect(step5.contextWindow).toBe(1_000_000);
    expect(step5.maxTokens).toBe(64_000);
    const ernie55 = resolveCustomModelMeta({}, 'ernie-5.5-flash-preview');
    expect(ernie55.contextWindow).toBe(1_000_000);
    expect(ernie55.maxTokens).toBe(1_000_000);
    const llama4Scout = resolveCustomModelMeta({}, 'meta-llama/llama-4-scout-17b-16e-instruct');
    expect(llama4Scout.contextWindow).toBe(10_485_760);
    const nano30b = resolveCustomModelMeta({}, 'nvidia/nvidia-nemotron-3-nano-30b-a3b-bf16');
    expect(nano30b.contextWindow).toBe(1_048_576);
    expect(nano30b.maxTokens).toBe(1_048_576);
    expect(nano30b.sources.maxTokens).toBe('catalog-exact');
    const step37Flash = resolveCustomModelMeta({}, 'step-3.7-flash');
    expect(step37Flash.contextWindow).toBe(256_000);
    expect(step37Flash.maxTokens).toBe(256_000);
    expect(step37Flash.sources.maxTokens).toBe('catalog-exact');
  });

  it('v2.8.16 取数次序 ②（官方多源不一致按来源级别取值）：多源冲突处的现行裁定值不得被「一律取较小」改小', () => {
    // 来源级别：模型卡规格、模型专属文档页与官方 API 参考 > 厂商总览表与技术概览类说明 > 评测与部署注记与运行默认值；
    // 仅同级来源不一致时取较保守值（较小）。

    // 模型卡 > 运行默认值：Phi-4-mini-flash-reasoning 模型卡 64K 对 config.json 默认 262,144，取模型卡口径 65,536
    const phiFlash = resolveCustomModelMeta({}, 'microsoft/phi-4-mini-flash-reasoning');
    expect(phiFlash.contextWindow).toBe(65_536);
    expect(phiFlash.sources.contextWindow).toBe('catalog-exact');

    // 模型卡 > 运行默认值：NVIDIA Nemotron 3 Ultra 模型卡 1M 对 config.json 默认 262,144，取模型卡口径（NVIDIA 二进制）
    const nemotronUltra = resolveCustomModelMeta({}, 'nvidia/nvidia-nemotron-3-ultra-550b-a55b-bf16');
    expect(nemotronUltra.contextWindow).toBe(1_048_576);
    expect(nemotronUltra.sources.contextWindow).toBe('catalog-exact');

    // 模型卡 > 技术概览类说明：Arcee Trinity Large 模型卡 512K 对 Technical Overview / FAQ 256K，取模型卡口径；
    // 未列名厂商保守十进制 → 512,000（按「矛盾即取较小」会错成 256,000）
    for (const id of ['arcee-ai/trinity-large-thinking', 'arcee-ai/trinity-large-preview']) {
      const trinity = resolveCustomModelMeta({}, id);
      expect(trinity.contextWindow, `${id}.ctx`).toBe(512_000);
      expect(trinity.sources.contextWindow, `${id}.ctxSrc`).toBe('catalog-exact');
    }

    // 同级不一致取较小：Reflection Beam 模型页 256K 对 API 参考示例 1,048,576，取较小值 262,144
    for (const id of ['beam-1.0-501b-a23b', 'beam-501b-a23b']) {
      const beam = resolveCustomModelMeta({}, id);
      expect(beam.contextWindow, `${id}.ctx`).toBe(262_144);
      expect(beam.sources.contextWindow, `${id}.ctxSrc`).toBe('catalog-exact');
    }

    // 模型专属文档页 > 厂商总览表：qwen3.7-flash 模型页 131,072 对总览页旧表 64k，取模型页
    for (const id of ['qwen3.7-flash', 'qwen3.7-flash-2026-07-15']) {
      const qwenFlash = resolveCustomModelMeta({}, id);
      expect(qwenFlash.maxTokens, `${id}.out`).toBe(131_072);
      expect(qwenFlash.sources.maxTokens, `${id}.outSrc`).toBe('catalog-exact');
    }

    // 复核裁定照录：GLM-4.5 系模型概览 128K 对定价页误写 8K（疑文档笔误），按概览取值（智谱二进制 → 131,072）
    for (const id of ['glm-4.5', 'glm-4.5-air', 'glm-4.5-airx', 'glm-4.5-flash']) {
      const glm45 = resolveCustomModelMeta({}, id);
      expect(glm45.contextWindow, `${id}.ctx`).toBe(131_072);
      expect(glm45.sources.contextWindow, `${id}.ctxSrc`).toBe('catalog-exact');
    }
  });
});
