/**
 * llm — 内置模型知识表、七阶独立解析漏斗与运行时溯源侧表（2026-12-13 内置模型知识表批；
 * 机制真源 = 04 篇 §9 ⑥ 同日批注）。
 *
 * 定位：仅作用于自定义渠道（`settings.json` `customProviders` 条目）的裸模型 id，
 * 取代旧版「一律 128K 上下文 / 8,192 输出 / 仅文本」固定占位；官方内置一方 provider
 * 继续走 `pi-ai` 内置目录，不经本表。
 *
 * 七阶解析漏斗（`contextWindow`、`maxTokens`、`input` 三项各自独立落源）：
 *   ① 按模型用户声明（`*ByModel`，经 Object.hasOwn 护原型链）→ `'user-model'`
 *   ② 渠道级用户声明 → `'user-channel'`
 *   ③ 知识表精确命中（仅 `trim().toLowerCase()` 原样查未折叠精确索引）→ `'catalog-exact'`
 *   ④ 归一化命中（剥路由尾 / 命名空间 / 区域前缀 / 16 项托管厂商点号前缀 / Bedrock 版本尾 +
 *      `canon` 数字间标点折叠，再逐层剥日期快照与非能力修饰符后缀、每层立即查表；能力/尺寸/模态/
 *      思考/窗口词永不剥）→ `'catalog-normalized'`
 *   ⑤ id 内嵌窗口词加同族行（识别末尾 `-(\d+)([km])$`，按厂商 K 进制换算，下界护栏 >= 8,192；
 *      命中同族行时 `maxTokens`/`input` 取同族行记 `'catalog-normalized'`，同族行缺席则续落 ⑥/⑦）
 *      → `contextWindow` 记 `'id-window'`
 *   ⑥ 保守家族规则（覆盖高辨识主流代际前缀，显式携带 `rs` 标志）→ `'family'`
 *   ⑦ 分层占位（上下文 128,000；推理模型输出未公布取 32,768、其余 8,192；图片仅文本 `['text']`）
 *      → `'placeholder'`
 *
 * 总律：③–⑥ 任一阶命中后若对应项为 `null`（官方未公布），该项跳过后续猜测阶直接落入 ⑦ 分层占位
 * （并按命中行或命中家族规则的 `rs === true` 判定推理输出占位 32,768，否则 8,192）。
 */
import { KNOWLEDGE_AS_OF, KNOWLEDGE_ROWS } from './model-knowledge.data.js';

export { KNOWLEDGE_AS_OF };

/** 知识表行生命周期闭集（保留退役与弃用行以覆盖 Azure / Bedrock 等网关仍可售模型） */
export type KnowledgeStatus = 'active' | 'preview' | 'deprecated' | 'retired' | 'unknown';

/** 内置模型知识表单行结构（`null` 表示官方未公布，禁止以占位数冒充） */
export interface KnowledgeRow {
  /** 官方 API 模型 id 全列（小写非空数组；静态别名直接并入对应行） */
  readonly ids: readonly string[];
  /** 厂商标识（与 K 进制表键对齐） */
  readonly vendor: string;
  /** 上下文窗口 token 数（官方一方 API 口径；未公布为 null） */
  readonly ctx: number | null;
  /** 单次最大输出 token 数（官方一方 API 口径；未公布为 null） */
  readonly out: number | null;
  /** 是否支持图片输入（未公布为 null） */
  readonly img: boolean | null;
  /** 是否推理模型（用于输出未公布时的分层占位判断；未公布为 null） */
  readonly rs: boolean | null;
  /** 生命周期状态 */
  readonly st: KnowledgeStatus;
  /** 取证截止日（YYYY-MM-DD） */
  readonly asOf: string;
  /** 官方来源链接或说明 */
  readonly src: string;
}

/** 模型输入模态闭集（规范序：仅文本 `['text']` 或文本+图片 `['text', 'image']`） */
export type ModelInputModality = 'text' | 'image';

/** 三项参数的七值溯源枚举（覆盖 ①–⑦ 阶） */
export type ModelMetaSource =
  'user-model' | 'user-channel' | 'catalog-exact' | 'catalog-normalized' | 'id-window' | 'family' | 'placeholder';

/** 单个自定义渠道模型的三项参数溯源记录 */
export interface ModelMetaSources {
  readonly contextWindow: ModelMetaSource;
  readonly maxTokens: ModelMetaSource;
  readonly input: ModelMetaSource;
}

/** 自定义渠道模型元数据解析结果（无状态纯函数 `resolveCustomModelMeta` 返回值） */
export interface ResolvedCustomModelMeta {
  readonly contextWindow: number;
  readonly maxTokens: number;
  readonly input: readonly ModelInputModality[];
  readonly sources: ModelMetaSources;
}

/** `resolveCustomModelMeta` 接受的用户声明子集（`CustomProviderDef` 天然满足；传空对象 `{}` 即剥离 ①② 声明） */
export interface CustomModelMetaDeclarations {
  readonly contextWindow?: number;
  readonly contextWindowByModel?: Readonly<Record<string, number>>;
  readonly maxTokens?: number;
  readonly maxTokensByModel?: Readonly<Record<string, number>>;
  readonly input?: readonly ModelInputModality[];
  readonly inputByModel?: Readonly<Record<string, readonly ModelInputModality[]>>;
}

/** 第 ⑦ 阶分层占位常量（04 §9 ⑥ item 4） */
export const PLACEHOLDER_CONTEXT_WINDOW = 128_000;
export const PLACEHOLDER_MAX_TOKENS = 8_192;
export const PLACEHOLDER_REASONING_MAX_TOKENS = 32_768;

/** 第 ⑤ 阶内嵌窗口词换算结果的下界护栏（不足 8,192 视为无效词，整体降入 ⑥/⑦） */
export const MIN_EMBEDDED_WINDOW_TOKENS = 8_192;

/**
 * 厂商 K 进制表（04 §9 ⑥ item 1 v2.8.16——兼辖表内取整值钉定与第 ⑤ 阶窗口词换算两处）：
 * - 十进制 1,000（1M = 1,000,000）：Anthropic、xAI、阿里、Amazon、Microsoft（MAI 系文档十进制；表内 Phi 系模型卡 NK 与官方配置 N×1024 对应另取二进制）、Upstage、Cohere；
 * - 二进制 1,024（1M = 1,048,576）：Google、Mistral、DeepSeek、智谱、月之暗面、豆包、腾讯、NVIDIA、Meta；
 * - OpenAI 特例：`-1m` 取 1,050,000，非 1M 的 `-Nk` 按十进制 K = 1,000 换算；
 * - 未列名在表厂商（MiniMax、百度文心、阶跃星辰、商汤、Inception Labs、Arcee AI 等）及未知厂商一律保守默认十进制 1,000，防高报撞 400。
 */
export const VENDOR_K_BASE: Readonly<Record<string, 1000 | 1024>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, 1000 | 1024>, {
    // 十进制 1,000 组
    anthropic: 1000,
    xai: 1000,
    'alibaba-qwen': 1000,
    amazon: 1000,
    microsoft: 1000,
    upstage: 1000,
    cohere: 1000,
    // OpenAI 非 1M 的 -Nk 按十进制 1,000（-1m 特例 1,050,000 见 convertWindowTokens）
    openai: 1000,
    // 二进制 1,024 组
    google: 1024,
    mistral: 1024,
    deepseek: 1024,
    'zhipu-glm': 1024,
    'moonshot-kimi': 1024,
    'bytedance-doubao': 1024,
    'tencent-hunyuan': 1024,
    nvidia: 1024,
    meta: 1024,
  }),
);

/** 区域前缀正则（Bedrock / 托管跨区推理前缀） */
const REGION_PREFIX_RE = /^(?:us|eu|jp|ca|apac|global)\./;

/**
 * 托管点号厂商前缀 16 项闭集（04 §9 ⑥ item 3——未入闭集不剥，防止误伤未知前缀）：
 * anthropic / amazon / meta / zai / deepseek / mistral / cohere / google /
 * openai / xai / qwen / moonshot / minimax / nvidia / ai21 / writer
 */
const HOSTED_VENDOR_PREFIX_RE =
  /^(?:anthropic|amazon|meta|zai|deepseek|mistral|cohere|google|openai|xai|qwen|moonshot|minimax|nvidia|ai21|writer)\./;

/** OpenRouter 路由尾（如 `:free` / `:batch` / `:beta`；不匹配含数字的 Bedrock `-v1:0`） */
const OPENROUTER_ROUTE_TAIL_RE = /:[a-z]+$/;

/** Bedrock 版本尾（如 `-v1:0` / `-v2:0`） */
const BEDROCK_VERSION_TAIL_RE = /-v\d+:\d+$/;

/**
 * 可剥日期快照尾正则（六形，按长形优先匹配防截断）：
 * - `-YYYY-MM-DD`（如 `-2025-12-11`）
 * - `-MM-YYYY`（如 `-05-2026`）
 * - `-YYYYMMDD`（如 `-20260420`）
 * - `-YYMMDD`（如 `-260915`）
 * - `-YYMM`（如 `-2512`）
 * - `-MMDD`（如 `-0813`）
 */
const DATE_SUFFIX_RE =
  /-(?:20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])|(?:0[1-9]|1[0-2])-20\d\d|20\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|2\d(?:0[1-9]|1[0-2])|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))$/;

/**
 * 可剥非能力修饰符尾正则（12 词闭集）：
 * 能力／尺寸／模态／思考／窗口词（-mini / -nano / -flash / -lite / -pro / -airx / -vl /
 * -vision / 5v / -cyber / -reasoning / -thinking / -non-reasoning / -256k / -1m）永不入本正则。
 * 分隔符只认连字符——规范第 ④ 阶清单一律 `-latest` / `-fast` … 连字符形；`canon` 只折叠数字间标点，
 * 修饰符前的 `.` / `_`（如 `foo.latest` / `foo_fast`）不在清单内、不剥，不得借更宽的分隔符命中表内行。
 */
const MODIFIER_SUFFIX_RE =
  /-(?:latest|fast|highspeed|ultrafast|ultraspeed|preview|beta|experimental|contributor|nvfp4|fp8|bf16)$/;

/** 第 ⑤ 阶末尾窗口词识别正则（作用于经预处理并做 `canon` 的 id） */
const EMBEDDED_WINDOW_RE = /^(.+)-(\d+)([km])$/;

/** 第 ⑥ 阶家族规则条目结构（显式携带 `rs` 供 `out === null` 分层占位判断） */
export interface FamilyRule {
  /** 规则名（诊断与测试可读标签） */
  readonly name: string;
  /** 匹配 `canon(preprocess(raw))` 键的正则 */
  readonly re: RegExp;
  readonly ctx: number | null;
  readonly out: number | null;
  readonly img: boolean | null;
  readonly rs: boolean | null;
}

/**
 * 保守家族规则表（04 §9 ⑥ item 3 ⑥）：
 * - 仅覆盖主流高辨识前缀家族，版本号阈值以显式范围实现（不误用正则量词）；
 * - 上下文与输出取族内现行最小值，图片仅全系支持才为 true 否则 null，rs 仅全系推理才为 true。
 */
export const FAMILY_RULES: readonly FamilyRule[] = [
  {
    name: 'claude-5+',
    re: /^claude-(?:opus|sonnet|haiku)-(?:[5-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_000_000,
    out: 128_000,
    img: true,
    rs: true,
  },
  {
    name: 'gpt-6+',
    re: /^gpt-(?:[6-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_050_000,
    out: 128_000,
    img: true,
    rs: true,
  },
  {
    name: 'gpt-5',
    re: /^gpt-5(?:$|-)/,
    ctx: 400_000,
    out: 128_000,
    img: true,
    rs: true,
  },
  {
    name: 'gemini-3+',
    re: /^gemini-(?:[3-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_048_576,
    out: 65_536,
    img: true,
    rs: true,
  },
  {
    name: 'glm-6+',
    re: /^glm-(?:[6-9]|[1-9]\d+)(?:$|-|v)/,
    ctx: 1_048_576,
    out: 131_072,
    img: null,
    rs: true,
  },
  {
    name: 'glm-5',
    re: /^glm-5(?:$|-|v)/,
    ctx: 204_800,
    out: 131_072,
    img: null,
    rs: true,
  },
  {
    name: 'deepseek-v5+|flash',
    re: /^(?:deepseek-v(?:[5-9]|[1-9]\d+)(?:$|-|p)|deepseek-flash(?:$|-))/,
    ctx: 1_048_576,
    out: 393_216,
    img: null,
    rs: true,
  },
  {
    // 收紧至 Qwen3.7+ 与 Qwen4+：排除 Qwen3/3.5/3.6 旧代及开源权重（如 qwen3.6-35b-a3b /
    // qwen3-vl-plus / qwen3-max / qwen3-235b-a22b，真窗 256K 或更小），防 1M 高报撞 400；
    // 次版本号限单数字 7–9，避免误中参数规模/年份段（如 qwen3-8b、qwen3-32b、qwen3-235b-a22b）。
    name: 'qwen3.7+|4+',
    re: /^qwen(?:3-[7-9]|[4-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_000_000,
    out: 65_536,
    img: null,
    rs: null,
  },
  {
    name: 'kimi-k4+',
    re: /^kimi-k(?:[4-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_048_576,
    out: 131_072,
    img: true,
    rs: true,
  },
  {
    name: 'kimi-k2-3',
    re: /^kimi-k[23](?:$|-)/,
    ctx: 262_144,
    out: null,
    img: null,
    rs: true,
  },
  {
    // 收紧至 MiniMax-M3+：排除已退役且窗口更小/纯文本的 M2.x 与非 M 代系列（如 minimax-m2 /
    // minimax-m2.5〔64K、非视觉〕/ minimax-mini），防 1M 窗口高报与误报图片输入。
    name: 'minimax-m3+',
    re: /^minimax-m(?:[3-9]|[1-9]\d+)(?:$|-)/,
    ctx: 1_000_000,
    out: null,
    img: true,
    rs: true,
  },
  {
    name: 'grok-4+',
    re: /^grok-(?:[4-9]|[1-9]\d+)(?:$|-)/,
    ctx: 500_000,
    out: null,
    img: true,
    rs: null,
  },
  {
    name: 'doubao-seed-3+',
    re: /^doubao-seed-(?:[3-9]|[1-9]\d+)(?:$|-)/,
    ctx: 262_144,
    out: 131_072,
    img: true,
    rs: true,
  },
];

/**
 * 规范化输入模态数组为稳定副本（规范序：`['text']` 或 `['text', 'image']`）。
 * 允许读入或构造时传入 `['image', 'text']`，在此统一规整并产出新数组防外部共享引用。
 */
export function normalizeModelInput(value: readonly ModelInputModality[]): ModelInputModality[] {
  return value.includes('image') ? ['text', 'image'] : ['text'];
}

/**
 * 数字间标点折叠（`canon`）：仅把相邻两位数字间的 `.` / `_` / `-` 归一为 `-`（用前瞻保证
 * 多段版本号如 `1.2.3` 一次全部折成 `1-2-3`），供第 ④ 阶表键与查询键双端共用。
 */
export function canonModelId(s: string): string {
  return s.toLowerCase().replace(/(\d)[._-](?=\d)/g, '$1-');
}

/**
 * 第 ④ 阶预处理：依次剥 OpenRouter 路由尾、`/` 命名空间取末段、区域前缀、
 * 16 项托管点号厂商前缀闭集、Bedrock 版本尾 `-v\d+:\d+$`。
 */
export function preprocessModelId(raw: string): string {
  let s = raw.trim().toLowerCase();
  s = s.replace(OPENROUTER_ROUTE_TAIL_RE, '');
  const slash = s.lastIndexOf('/');
  if (slash !== -1) s = s.slice(slash + 1);
  s = s.replace(REGION_PREFIX_RE, '');
  s = s.replace(HOSTED_VENDOR_PREFIX_RE, '');
  s = s.replace(BEDROCK_VERSION_TAIL_RE, '');
  return s;
}

/**
 * 生成第 ④ 阶有序候选键（先精确后宽松、去重）：
 * 首候选为 `canon(preprocess(raw))`，其后逐层剥离日期快照尾或非能力修饰符尾，每剥一层立即产出
 * 候选键以防抹平官方日期快照的参数差异。
 */
export function normalizedCandidates(raw: string): readonly string[] {
  let cur = preprocessModelId(raw);
  if (cur === '') return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (key: string): void => {
    if (key !== '' && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  };
  push(canonModelId(cur));
  while (cur !== '') {
    let next = cur.replace(DATE_SUFFIX_RE, '');
    if (next === cur) {
      next = cur.replace(MODIFIER_SUFFIX_RE, '');
    }
    if (next === cur || next === '') break;
    cur = next;
    push(canonModelId(cur));
  }
  return out;
}

/**
 * 按厂商 K 进制把第 ⑤ 阶内嵌窗口词（`count` + `'k' | 'm'`）换算为 token 数。
 * - OpenAI 对 `-1m` 取 1,050,000，非 1M 的 `-Nk` 按十进制 1,000 换算；
 * - 二进制厂商按 1,024 / 1,048,576 换算；
 * - 十进制厂商、未列名在表厂商及未知厂商一律保守按 1,000 / 1,000,000 换算。
 */
export function convertWindowTokens(count: number, unit: 'k' | 'm', vendor: string | undefined): number | undefined {
  if (!Number.isSafeInteger(count) || count <= 0) return undefined;
  let tokens: number;
  if (vendor === 'openai') {
    if (unit === 'm') {
      tokens = count === 1 ? 1_050_000 : count * 1_000_000;
    } else {
      tokens = count * 1_000;
    }
  } else {
    const kBase = vendor !== undefined && Object.hasOwn(VENDOR_K_BASE, vendor) ? VENDOR_K_BASE[vendor]! : 1000;
    tokens = unit === 'm' ? count * kBase * kBase : count * kBase;
  }
  return Number.isSafeInteger(tokens) ? tokens : undefined;
}

// —— 双索引构建（模块加载期一次性只读构建：第 ③ 阶未折叠精确索引与第 ④ 阶折叠归一化索引分立） ——

const EXACT_INDEX = new Map<string, KnowledgeRow>();
const NORMALIZED_INDEX = new Map<string, KnowledgeRow>();

for (const row of KNOWLEDGE_ROWS) {
  for (const id of row.ids) {
    const exactKey = id.trim().toLowerCase();
    EXACT_INDEX.set(exactKey, row);
    // 归一化索引同时收录原 id 折叠形与剥离命名空间/托管前缀后的折叠形，使自定义渠道裸 id 可命中
    // 带 HuggingFace 命名空间（如 `microsoft/phi-4`）或 Bedrock 前缀/版本尾（如 `amazon.nova-2-lite-v1:0`）的行
    NORMALIZED_INDEX.set(canonModelId(exactKey), row);
    const stripped = canonModelId(preprocessModelId(exactKey));
    if (stripped !== '') {
      NORMALIZED_INDEX.set(stripped, row);
    }
  }
}

/** 按第 ④ 阶候选序查归一化索引（不触精确索引） */
function lookupNormalizedRow(raw: string): KnowledgeRow | undefined {
  for (const cand of normalizedCandidates(raw)) {
    const hit = NORMALIZED_INDEX.get(cand);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** 命中知识表行（③/④ 阶）或家族规则（⑥ 阶）后按单字段 `null`→⑦ 阶总律构造解析结果 */
function resolveFromCatalogFields(
  fields: {
    readonly ctx: number | null;
    readonly out: number | null;
    readonly img: boolean | null;
    readonly rs: boolean | null;
  },
  hitSource: 'catalog-exact' | 'catalog-normalized' | 'family',
): ResolvedCustomModelMeta {
  const placeholderOut = fields.rs === true ? PLACEHOLDER_REASONING_MAX_TOKENS : PLACEHOLDER_MAX_TOKENS;
  const ctxHit = fields.ctx !== null;
  const outHit = fields.out !== null;
  const imgHit = fields.img !== null;
  return {
    contextWindow: ctxHit ? fields.ctx : PLACEHOLDER_CONTEXT_WINDOW,
    maxTokens: outHit ? fields.out : placeholderOut,
    input: imgHit ? (fields.img ? ['text', 'image'] : ['text']) : ['text'],
    sources: {
      contextWindow: ctxHit ? hitSource : 'placeholder',
      maxTokens: outHit ? hitSource : 'placeholder',
      input: imgHit ? hitSource : 'placeholder',
    },
  };
}

/** 仅走第 ③–⑦ 阶的知识表与回退漏斗（无用户声明） */
function lookupModelKnowledge(modelId: string): ResolvedCustomModelMeta {
  // —— 第 ③ 阶：知识表精确命中（仅 trim().toLowerCase() 原样查未折叠精确索引）——
  const exactKey = modelId.trim().toLowerCase();
  const exactRow = EXACT_INDEX.get(exactKey);
  if (exactRow !== undefined) {
    return resolveFromCatalogFields(exactRow, 'catalog-exact');
  }

  // —— 第 ④ 阶：归一化命中（预处理 + canon + 逐层剥日期/非能力修饰符，每层立即查表）——
  const normalizedRow = lookupNormalizedRow(modelId);
  if (normalizedRow !== undefined) {
    return resolveFromCatalogFields(normalizedRow, 'catalog-normalized');
  }

  // —— 第 ⑤ 阶：id 内嵌窗口词加同族行 ——
  const canonicalKey = canonModelId(preprocessModelId(modelId));
  const winMatch = EMBEDDED_WINDOW_RE.exec(canonicalKey);
  if (winMatch !== null) {
    const stem = winMatch[1]!;
    const count = Number(winMatch[2]!);
    const unit = winMatch[3] as 'k' | 'm';
    // 主干按第 ③/④ 阶路径查同族行
    const siblingRow = EXACT_INDEX.get(stem) ?? lookupNormalizedRow(stem);
    const convertedCtx = convertWindowTokens(count, unit, siblingRow?.vendor);
    // 下界护栏：不足 8,192 则窗口词无效，整体降入第 ⑥/⑦ 阶
    if (convertedCtx !== undefined && convertedCtx >= MIN_EMBEDDED_WINDOW_TOKENS) {
      if (siblingRow !== undefined) {
        // 同族行已命中：非 null 项记 'catalog-normalized'；null 项依总律跳过第 ⑥ 阶直接落第 ⑦ 阶分层占位
        const placeholderOut = siblingRow.rs === true ? PLACEHOLDER_REASONING_MAX_TOKENS : PLACEHOLDER_MAX_TOKENS;
        const outHit = siblingRow.out !== null;
        const imgHit = siblingRow.img !== null;
        return {
          contextWindow: convertedCtx,
          maxTokens: outHit ? siblingRow.out : placeholderOut,
          input: imgHit ? (siblingRow.img ? ['text', 'image'] : ['text']) : ['text'],
          sources: {
            contextWindow: 'id-window',
            maxTokens: outHit ? 'catalog-normalized' : 'placeholder',
            input: imgHit ? 'catalog-normalized' : 'placeholder',
          },
        };
      }
      // 同族行缺席：contextWindow 落 'id-window'，maxTokens 与 input 续落第 ⑥/⑦ 阶
      const familyFallback = resolveFamilyOrPlaceholder(canonicalKey);
      return {
        contextWindow: convertedCtx,
        maxTokens: familyFallback.maxTokens,
        input: familyFallback.input,
        sources: {
          contextWindow: 'id-window',
          maxTokens: familyFallback.sources.maxTokens,
          input: familyFallback.sources.input,
        },
      };
    }
  }

  // —— 第 ⑥ 阶：保守家族规则 / 第 ⑦ 阶：分层占位 ——
  return resolveFamilyOrPlaceholder(canonicalKey);
}

/** 第 ⑥ 阶家族规则匹配，未中则落第 ⑦ 阶兜底占位 */
function resolveFamilyOrPlaceholder(canonicalKey: string): ResolvedCustomModelMeta {
  if (canonicalKey !== '') {
    for (const rule of FAMILY_RULES) {
      if (rule.re.test(canonicalKey)) {
        return resolveFromCatalogFields(rule, 'family');
      }
    }
  }
  return {
    contextWindow: PLACEHOLDER_CONTEXT_WINDOW,
    maxTokens: PLACEHOLDER_MAX_TOKENS,
    input: ['text'],
    sources: {
      contextWindow: 'placeholder',
      maxTokens: 'placeholder',
      input: 'placeholder',
    },
  };
}

/**
 * 无状态纯函数：按七阶独立漏斗解析自定义渠道裸模型 id 的生效三项元数据与各自溯源。
 *
 * 供 `createCustomChannelProvider` 工厂构造、`berry models status` 纯读零装配与
 * `/setup` 保存确认前草稿回执单源共用。
 * 覆盖表查键一律经 `Object.hasOwn` 护原型链；`input` / `inputByModel` 一律产出规范序新副本。
 */
export function resolveCustomModelMeta(def: CustomModelMetaDeclarations, modelId: string): ResolvedCustomModelMeta {
  const byCtx = def.contextWindowByModel;
  const userModelCtx = byCtx !== undefined && Object.hasOwn(byCtx, modelId) ? byCtx[modelId] : undefined;
  const byMax = def.maxTokensByModel;
  const userModelMax = byMax !== undefined && Object.hasOwn(byMax, modelId) ? byMax[modelId] : undefined;
  const byInput = def.inputByModel;
  const userModelInput = byInput !== undefined && Object.hasOwn(byInput, modelId) ? byInput[modelId] : undefined;

  const hasUserCtx = userModelCtx !== undefined || def.contextWindow !== undefined;
  const hasUserMax = userModelMax !== undefined || def.maxTokens !== undefined;
  const hasUserInput = userModelInput !== undefined || def.input !== undefined;

  // 三项均已被 ①/② 阶用户声明覆盖时跳过查表（仍保持确定性）
  const fallback = hasUserCtx && hasUserMax && hasUserInput ? undefined : lookupModelKnowledge(modelId);

  const contextWindow =
    userModelCtx !== undefined
      ? userModelCtx
      : def.contextWindow !== undefined
        ? def.contextWindow
        : fallback!.contextWindow;
  const contextWindowSource: ModelMetaSource =
    userModelCtx !== undefined
      ? 'user-model'
      : def.contextWindow !== undefined
        ? 'user-channel'
        : fallback!.sources.contextWindow;

  // 未经用户显式声明（落第 ③–⑦ 阶）的输出上限按生效 contextWindow 封顶，守住 maxTokens <= contextWindow 不变量：
  // - out === null 的分层占位（32,768 / 8,192）对小窗口行（如 phi-4-reasoning-vision-15b 16,384、olmo-2 4,096）不越窗；
  // - 未来表内若存在 ctx === null 落 128,000 占位而 out > 128,000 的行，或用户显式声明更小 contextWindow 且未声明 maxTokens 时，同律不越窗（用户声明更大窗口则如实保留）；
  // - 第 ⑤ 阶内嵌窗口词（如 kimi-k3-256k / glm-5.4-8k / minimax-m4-16k）同律不越内嵌窗；
  // - 用户显式声明的 maxTokens / maxTokensByModel（①/② 阶）保持原值不动。
  const maxTokens =
    userModelMax !== undefined
      ? userModelMax
      : def.maxTokens !== undefined
        ? def.maxTokens
        : Math.min(fallback!.maxTokens, contextWindow);
  const maxTokensSource: ModelMetaSource =
    userModelMax !== undefined
      ? 'user-model'
      : def.maxTokens !== undefined
        ? 'user-channel'
        : fallback!.sources.maxTokens;

  const input: readonly ModelInputModality[] =
    userModelInput !== undefined
      ? normalizeModelInput(userModelInput)
      : def.input !== undefined
        ? normalizeModelInput(def.input)
        : [...fallback!.input];
  const inputSource: ModelMetaSource =
    userModelInput !== undefined ? 'user-model' : def.input !== undefined ? 'user-channel' : fallback!.sources.input;

  return {
    contextWindow,
    maxTokens,
    input,
    sources: {
      contextWindow: contextWindowSource,
      maxTokens: maxTokensSource,
      input: inputSource,
    },
  };
}

// —— 运行时溯源侧表（住 llm 域，不污染 pi-ai Model 对象；生命周期与 channelDefs 同律） ——

const channelMetaSources = new Map<string, ReadonlyMap<string, ModelMetaSources>>();

/**
 * 内部写口（仅同域 `createCustomChannelProvider` 调用）：整槽覆写该渠道溯源表，
 * 清除重注册时已删模型的陈化项。
 */
export function setCustomProviderMetaSources(providerId: string, sources: ReadonlyMap<string, ModelMetaSources>): void {
  channelMetaSources.set(providerId, sources);
}

/**
 * 内部删口（仅同域 `unregisterCustomProviderDef` 调用）：除名或注册被拒回撤时同步清槽。
 */
export function deleteCustomProviderMetaSources(providerId: string): void {
  channelMetaSources.delete(providerId);
}

/**
 * 运行时溯源侧表查询（`src/llm/index.ts` 内部公开面导出）：
 * 返回已注册自定义渠道模型的三项溯源快照；非自定义渠道（内置一方 provider）或未注册
 * 渠道／模型一律返回 `undefined`。返回浅拷贝防外部改写侧表。
 */
export function modelMetaSourceOf(providerId: string, modelId: string): ModelMetaSources | undefined {
  const found = channelMetaSources.get(providerId)?.get(modelId);
  return found !== undefined ? { ...found } : undefined;
}
