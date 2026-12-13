/**
 * /setup 模型凭证配置向导流程件 v2（onboarding ob-3 + 2026-09-28 模型渠道批
 * C-3 重做——用户五点批评兑现：渠道/协议分立、通用协议自定义、话术直白、
 * **全明文**、自定义模型与官方同权）。
 *
 * - **纯流程件（零 TUI 依赖）**：一切交互经 WizardPrompter 接口注入（接口居
 *   channels 公开面）——流程分支假 prompter 直锁测试，TUI 副屏实装同接口；
 * - **分桶选单**：自定义渠道桶（customProviders 既有列表 + 「+ 新建」）在
 *   前、官方渠道桶（内置目录——id/name/baseUrl 对象源 + 已配置标记 + 「官方 ·」
 *   标注）在后分立（UX 对标批 2026-09-30——用户令自定义第一；参考集 8/8 官方
 *   在前无先例、官方标注先例 CodePilot/opencode）——v1 裸 id 平铺「选
 *   anthropic 不知官方还是自定义」的混淆源拔除；
 * - **自定义渠道腿**（R195 六步折两屏：五字段 `form` 表单〔渠道 id（slug 规约
 *   + 保留字/撞名校验）／协议闭集（wire format 与渠道正交——Anthropic 兼容/
 *   OpenAI 兼容）／Base URL／API key／名称〕+ 模型清单步〔端点拉取〔C-2 件供数〕
 *   /手填兜底〕→ 可选 headers（鉴权材料禁入——警示语）→ confirm 全值回执）；
 * - **写序定死**（凭证行先、settings 后——04 §9 ⑥ 2026-09-28 裁决）：settings
 *   语义上引用凭证供血；反向则 provider 在册恒 unconfigured 更迷惑。任一侧
 *   失败 outro 诚实呈「半应用」态与补齐路径；
 * - **活注册**（落库成功后、切模型问句前）：deps.registerCustomProvider 当场
 *   进 llmRuntime 目录——向导路立即生效（手编 settings 路下次启动生效——
 *   生效时点双路语义）；「切换到该渠道模型」问句接 switchModel；
 * - **录入回显全明文**（2026-09-28 全明文翻裁——用户拍板）：录入回显/当前值
 *   预览/confirm 回执一律完整值（v1 头4尾4掩码 maskKeyPreview 退役）；
 * - **重入默认值 = 当前值**（两腿同律）：官方腿 key 空录入沿用；自定义腿
 *   表单各步带当前值（协议预选/baseUrl·key·模型清单预览）；
 * - **删除按写序**（凭证行先删、settings 后删——与保存同序）；
 * - **env 遮蔽预警只在官方腿问**：自定义渠道 env 不供血（绑定行唯一供血源
 *   ——providerApiKeyEnvNames 对 customProviders id 不合成，07 §8.4 豁免裁决）；
 * - **粘贴容错**：剥 `export VAR=` 前缀与包裹引号（保留 v1）；
 * - **连通微探针（官方腿可选步）**：真供血路 1-token 微探针经注入 probe 位
 *   （缺席 = 跳过注记）；失败不阻断只建议（横切律 8）；
 * - **Esc 任意步中止**（保存前零改动——诚实收场）。
 * - **评审修复役 Lane A 批（2026-09-29）**：拒注不问切模型（#1——切模型门
 *   同门 registrationOk）/ headers 面三修（#4 无当前值不记清除 · #5 坏形重问
 *   + hint 点名 · #27 全角逗号/冒号容忍）/ 自定义桶 ✓ 同锚（#15）/ 删除腿
 *   别名行提醒（#16）/ 半应用指路可达（#24）/ 手填清单换行分隔（#28）/
 *   key 内嵌换行拒（#29）/ Base URL try-parse 真校验（#31）；
 * - **逐级返回**（R193——2026-12-03 TUI 对标 Codex 批 Wave 5）：各法 esc 回
 *   `WIZARD_BACK` 哨兵，流程侧按层路由——各腿以步序状态机承接「回上一步」
 *   （已录值 value 带回），腿首步 esc 回分桶选单重问；首问 esc / q / ctrl+c =
 *   中止出 outro。首问原 intro 两行迁 `description`；子层问句携 `nested`；
 *   既有自定义渠道子选单增首项「设为当前渠道」（跳过表单——选模型即用）；
 * - **API key 录入屏与结果态**（R194）：官方腿录入 = 圆角录入盒（placeholder
 *   位）+ required 空提交留框重问红字「API key 不能为空」（原 outro「未配置」
 *   路退役）+ env 在场呈「检测到环境变量 <NAME>」（只读名不回显值）；env 遮蔽
 *   confirm 缺省否；saveBinding 失败回录入相保留 buffer 可重试（不进探针直至
 *   成功）；成功 outro 携 tone 'success'（首行 ✓ + 两段通用提醒）；「部分完成」
 *   路维持 outro；confirm 全值回执步保留并登记有意分歧。
 */
import type { CustomProviderDef, CustomProviderProtocol } from '../llm/index.js'; // host → llm 既有边（工厂定义件类型真源）
// 批 C·① 上下文窗口声明位（04 §9 ⑥ 2026-12-05 批注 / 07 §4.1 ob-3 向导批注）：表单校验
// 与读侧同一判据单源（值域在 llm 域，host 不双写）
import {
  customContextWindowProblem,
  customMaxTokensProblem,
  diffChannelModels,
  mergeDiscoveredModels,
  MIN_DECLARED_CONTEXT_WINDOW,
  MIN_DECLARED_MAX_TOKENS,
  normalizeCustomInput,
  pruneInputByModel,
  resolveCustomModelMeta,
  type ModelInputModality,
} from '../llm/index.js';
import type {
  WizardBack,
  WizardFormField,
  WizardFormRequest,
  WizardPrompter,
  WizardSelectItem,
} from '../channels/index.js'; // 公开面三名纪律（index 直达）
// 逐级返回哨兵（R193——值导出：流程侧各步判 BACK 与中止分立；host → channels 既有边）
import { WIZARD_BACK } from '../channels/index.js';
import type { ChannelModelsRequest, ChannelModelsResult } from './channel-models-fetch.js';
// 可写模型 id 分流（2026-12-10 清单发现批——两路共用判据单源：含 "/" 的
// 组织式 id 不进候选，settings 模型 id 不支持斜杠）
import { splitWritableModelIds } from './channel-models-fetch.js';
// 渠道 id slug 规约单源（R-2 D4 裁决：host 域共享常量——settings 读侧同判据双消费）
import { CUSTOM_CHANNEL_ID_RE } from './settings-store.js';

/** 落绑定行注入位回执（saveBinding 结算——ok 位折向导回执分档） */
export interface SetupWizardSaveResult {
  readonly ok: boolean;
  readonly text: string;
}

/** 连通微探针结算（ok 位折回执注记分档；detail = 人读结局） */
export interface SetupWizardProbeResult {
  readonly ok: boolean;
  readonly detail: string;
}

/** 官方渠道目录项（v2 对象源——装配位从 provider 目录供 name/baseUrl） */
export interface SetupWizardProviderInfo {
  readonly id: string;
  readonly name: string;
  /** 缺席 = 无固定 baseUrl（面板可省略次行） */
  readonly baseUrl?: string;
}

/** 向导流程依赖（装配位注入——本件零边外面） */
export interface SetupWizardDeps {
  readonly prompter: WizardPrompter;
  /** 官方渠道目录（内置——装配序） */
  readonly providers: readonly SetupWizardProviderInfo[];
  /** 既有自定义渠道（装配位读 settings customProviders 供——重入/删除面） */
  readonly customChannels: Readonly<Record<string, CustomProviderDef>>;
  /** 内置目录 id 集（保留字判据——新建自定义 id 撞内置拒注） */
  readonly builtinProviderIds: readonly string[];
  /** 重入默认值：当前 provider（分桶选单官方桶预选） */
  readonly currentProvider?: string;
  /** 重入默认值取值器：按所选 providerId 现取绑定行 key 原值（全明文预览呈） */
  readonly currentApiKeyOf?: (providerId: string) => string | undefined;
  /**
   * 渠道配置就绪判据（R-3——分桶 ✓ 标记同锚注入）：与 /status 呈现同一
   * modelCredentialStatus 判据（env 键非空 ∨ 绑定行命中——含遮蔽语义），
   * 缺席回退 currentApiKeyOf 判据（绑定性近似——旧测试假 deps 零负担）。
   */
  readonly credentialReadyOf?: (providerId: string) => boolean;
  /** env 遮蔽判据（官方腿预警用——自定义腿不问：env 不供血自定义渠道） */
  readonly envShadowed: (providerId: string) => boolean;
  /**
   * env 键名取值器（R194 录入屏 env 提示——「检测到环境变量 <NAME>」只呈名）：
   * 装配位取 providerApiKeyEnvNames 中实际在场的候选键名（多键 provider 不硬取首键）；
   * **只读名、值不进本面**（env 值预填 buffer 不采——只读 preview 另呈）。缺席 = 无 env 提示行。
   */
  readonly apiKeyEnvNameOf?: (providerId: string) => string | undefined;
  /** 落绑定行（runCredentialsCommand 单源路由——行名 = providerId） */
  readonly saveBinding: (providerId: string, apiKey: string) => SetupWizardSaveResult;
  /** 删绑定行（删除腿——写序第一步；缺席容忍折档由装配位定义） */
  readonly removeBinding: (providerId: string) => SetupWizardSaveResult;
  /** 连通微探针（缺席 = 探针步跳过附注记——横切律 8 结构性缺席形） */
  readonly probe?: (providerId: string, apiKey: string) => Promise<SetupWizardProbeResult>;
  /** 探针目标模型解析（provider 首模型 spec；undefined = 无可探模型 → 跳过注记） */
  readonly probeModelOf?: (providerId: string) => string | undefined;
  /** 模型清单拉取（C-2 件——拉取步供数） */
  readonly fetchModels: (req: ChannelModelsRequest) => Promise<ChannelModelsResult>;
  /** 落自定义渠道（settings customProviders 键合并写——写序第二步） */
  readonly saveCustomChannel: (id: string, def: CustomProviderDef) => SetupWizardSaveResult;
  /** 删自定义渠道（settings customProviders 键删条——删除腿第二步） */
  readonly removeCustomChannel: (id: string) => SetupWizardSaveResult;
  /**
   * 活注册（落库成功后当场进 llmRuntime 目录——向导路立即生效）。R-1 评审
   * 修复役：保留字执法单源在 stack 注册口——回执形透传（拒注不抛，ok 位折
   * 注册注记分档）。
   */
  readonly registerCustomProvider: (id: string, def: CustomProviderDef) => SetupWizardRegisterResult;
  /**
   * 活除名 + 模型复位（R-1 删除腿三联动第三步——装配位组合：运行时除名；
   * 当前模型停在被删渠道时复位目录首条并回执点名，目录空不复位）。
   */
  readonly unregisterCustomProvider: (id: string) => SetupWizardUnregisterResult;
  /** 切模型（切模型问句消费——spec 全形 `${渠道id}/${模型id}`） */
  readonly switchModel: (spec: string) => void;
}

/** 活注册回执（R-1——stack 注册口拒注回执的消费形：ok 位折注册注记分档） */
export interface SetupWizardRegisterResult {
  readonly ok: boolean;
  /** 拒注原因（ok:false 时在场——注册注记点名） */
  readonly reason?: string;
}

/** 活除名回执（R-1——装配位组合「运行时除名 + 模型复位」的产物面） */
export interface SetupWizardUnregisterResult {
  /** 当前模型停在被删渠道时的复位 spec（undefined = 无需复位或目录空） */
  readonly modelReset?: string;
}

/** 分桶选单 id 前缀（命名空间——官方/自定义桶 id 撞名消解） */
const OFFICIAL_PREFIX = 'official:';
const CUSTOM_PREFIX = 'custom:';
/** 「+ 新建自定义渠道」尾项哨兵 id */
const NEW_CUSTOM_ID = '__new_custom__';
/** 既有自定义渠道子选单哨兵（R193——首项「设为当前渠道」+ 既有编辑 / 删除 + 2026-12-10 清单发现批「发现新模型」） */
const ENTRY_USE_CURRENT = '__entry_use_current__';
const ENTRY_EDIT = '__entry_edit__';
const ENTRY_DISCOVER = '__entry_discover__';
const ENTRY_DELETE = '__entry_delete__';
/** 模型清单步二选哨兵 */
const MODELS_FETCH = '__models_fetch__';
const MODELS_MANUAL = '__models_manual__';
/**
 * 模型清单步过滤闸值（2026-11-09 过滤闸批——07 §8.4 尾注细则批注）：拉取
 * 成功且条数 > 此值时 multiselect 前先入过滤步；≤ 此值零变化直进。只作用
 * 呈现层（拉取腿本体零涉）。
 */
const MODELS_FILTER_GATE = 30;

/** 协议人面标签（选单/回执呈现——枚举真源在 llm 域工厂） */
function protocolLabel(protocol: CustomProviderProtocol): string {
  return protocol === 'anthropic-messages' ? 'Anthropic 兼容' : 'OpenAI 兼容';
}

/** 中止收场行（Esc/拒确认——保存前零改动的诚实回执） */
const ABORT_LINES = ['向导已退出——未保存任何改动（可 /setup 重开）'] as const;

/**
 * 腿收场信号（R193 逐级返回）：`'back'` = 用户按 esc 要回上一级（调用位重问
 * 上层问句——分桶选单 / 子选单）；`'done'` = 本腿已 outro 收场（成功 / 中止 /
 * 半应用）。
 */
type LegOutcome = 'back' | 'done';

/** 是否为逐级返回哨兵（流程侧各步判别位——与 undefined〔中止〕分立） */
function isBack(value: unknown): value is WizardBack {
  return value === WIZARD_BACK;
}

/** 中止收场共尾（各取消位——返回腿信号 'done'） */
async function abortLeg(p: WizardPrompter): Promise<LegOutcome> {
  await abortOut(p);
  return 'done';
}

/**
 * 剥整行粘贴前缀（容错单源）：`export VAR=` 前缀 + 包裹引号（shell 配置
 * 整行复制的两高频形）。无前缀原样透传（流程侧剥——呈现面不判内容）。
 */
export function stripExportPrefix(raw: string): string {
  const unexported = raw.replace(/^export\s+[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, '');
  return unexported.replace(/^["'](.*)["']$/, '$1');
}

/** 中止收场（outro 后终局——各取消位共尾） */
async function abortOut(p: WizardPrompter): Promise<void> {
  await p.outro('已退出', [...ABORT_LINES]);
}

/**
 * 忙等指示消费单源（R-3 体验批——busy 可选法缺席 no-op）：返回清除函数，
 * 调用侧 try/finally 恒调（D6 裁决——异常路径状态行不留残）。
 */
function showBusy(p: WizardPrompter, label: string): () => void {
  if (p.busy === undefined) return () => {}; // 旧实装/假 prompter 无此法——no-op
  return p.busy(label);
}

/** 注入位调用防御包（同步抛折 {ok:false}——fire-and-forget 零 unhandled） */
function safeCall(action: () => SetupWizardSaveResult): SetupWizardSaveResult {
  try {
    return action();
  } catch (err) {
    return { ok: false, text: `操作异常：${err instanceof Error ? err.message : String(err)}` };
  }
}

/** 渠道就绪判据（✓ 同锚——credentialReadyOf 注入位，缺席回退绑定行近似） */
function configuredOf(deps: SetupWizardDeps, providerId: string): boolean {
  return deps.credentialReadyOf !== undefined
    ? deps.credentialReadyOf(providerId)
    : deps.currentApiKeyOf?.(providerId) !== undefined;
}

/**
 * 向导主流程 v2（装配位消费）：分桶选单（顶层——原 intro 两行迁 description）→
 * 官方腿（遮蔽预警 → key 明文录入 → confirm 全值 → 落行 → 可选探针）/
 * 既有自定义渠道（子选单：设为当前渠道 / 编辑重入 / 删除按写序）/ 新建腿
 * （表单 → 写序落库 → 活注册 → 切模型问句）→ outro 回执。
 *
 * 逐级返回（R193）：各腿回 `'back'` = 回到分桶选单重问（首问 esc = 中止出
 * outro）；`q`/ctrl+c/外部收屏的 undefined = 中止。
 */
export async function runSetupWizard(deps: SetupWizardDeps): Promise<void> {
  const p = deps.prompter;
  for (;;) {
    const selected = await askBucket(deps, p);
    if (selected === undefined || isBack(selected)) return void (await abortOut(p));
    if (selected === NEW_CUSTOM_ID) {
      if ((await customFormLeg(deps, p)) === 'back') continue; // 新建腿返回 → 回分桶选单
      return;
    }
    if (selected.startsWith(CUSTOM_PREFIX)) {
      if ((await customEntryLeg(deps, p, selected.slice(CUSTOM_PREFIX.length))) === 'back') continue;
      return;
    }
    if (selected.startsWith(OFFICIAL_PREFIX)) {
      const info = deps.providers.find((candidate) => `${OFFICIAL_PREFIX}${candidate.id}` === selected);
      if (info === undefined) return void (await abortOut(p)); // 防御位（选单项即目录派生）
      if ((await officialLeg(deps, p, info)) === 'back') continue;
      return;
    }
    return void (await abortOut(p)); // 防御位（未知前缀零静默）
  }
}

/** 分桶选单（顶层问句——重问锚点：各腿 esc 返回至此） */
async function askBucket(deps: SetupWizardDeps, p: WizardPrompter): Promise<string | WizardBack | undefined> {
  // ✓ 判据 R-3 同锚：credentialReadyOf 注入位与 /status 同一 modelCredentialStatus
  // 判据（env ∨ 绑定行——含遮蔽语义）；缺席回退 currentApiKeyOf 绑定性近似
  const officialItems = deps.providers.map((info) => {
    const configured = configuredOf(deps, info.id);
    const isCurrent = deps.currentProvider === info.id; // （当前）标记——重入光标位之外的可视锚
    return {
      id: `${OFFICIAL_PREFIX}${info.id}`,
      // 「官方 ·」标注（UX 对标批——官方渠道辨识位；自定义桶在前后排语境
      // 下官方桶各行点名官方，CodePilot 分组标题先例的行内形）
      label: `官方 · ${info.name}${configured ? ' ✓' : ''}${isCurrent ? '（当前）' : ''}`,
      desc: info.baseUrl !== undefined ? (configured ? `已配置 · ${info.baseUrl}` : info.baseUrl) : undefined,
    };
  });
  const customItems = Object.entries(deps.customChannels).map(([id, def]) => ({
    id: `${CUSTOM_PREFIX}${id}`,
    // #15：✓ 判据与官方桶同锚（configuredOf 复用——credentialReadyOf 注入或
    // 绑定行回退，修前自定义桶恒无标记与官方桶呈现不一致）
    label: `${def.name !== undefined ? `${def.name}（${id}）` : id}${configuredOf(deps, id) ? ' ✓' : ''}${
      deps.currentProvider === id ? '（当前）' : ''
    }`,
    desc: `${protocolLabel(def.protocol)} · ${def.baseUrl} · 模型 ${def.models.length} 个`,
  }));
  // 重入预选（R-3 扩自定义桶）：当前 provider 在官方桶或自定义桶任一命中即预选
  const preselectId =
    deps.currentProvider !== undefined
      ? deps.providers.some((info) => info.id === deps.currentProvider)
        ? `${OFFICIAL_PREFIX}${deps.currentProvider}`
        : Object.hasOwn(deps.customChannels, deps.currentProvider) // 只认自有键（收官复审扫尾批冷读清偿）：渠道 id 词法允许 constructor
          ? `${CUSTOM_PREFIX}${deps.currentProvider}`
          : undefined
      : undefined;
  return p.select({
    title: '选择模型渠道',
    // 桶序（UX 对标批 2026-09-30）：自定义桶（既有 + 新建尾项）第一、官方桶
    // 在后——用户令；官方桶各行带「官方 ·」标注补辨识
    items: [
      ...customItems,
      {
        id: NEW_CUSTOM_ID,
        label: '+ 新建自定义渠道',
        desc: 'Anthropic/OpenAI 兼容网关——Base URL + API key + 模型清单',
      },
      ...officialItems,
    ],
    note: '自定义渠道 = 中转站/兼容网关（保存在 settings.json）；官方渠道 = 内置',
    // 首问说明块（R193——原 intro 两行迁此：头行下 dim 呈；顶层无 nested 位）
    description: [
      '选渠道 → 录 API key → 立即生效（官方渠道与自定义网关同权）',
      'esc 返回上一步（首问 esc 退出）；ctrl+c 退出向导——保存前零改动',
    ],
    ...(preselectId !== undefined ? { preselect: preselectId } : {}),
  });
}

/* ---------------- 官方腿（内置渠道——预警 → key 录入 → confirm → 落行+探针） ---------------- */

/** 官方腿步序（R193 逐级返回状态机——各步 esc 回上一步；首步 esc 回分桶） */
type OfficialStep = 'env' | 'key' | 'confirm';

/**
 * 官方渠道配置腿：env 遮蔽预警 → key 全明文录入 → confirm 全值 → saveBinding
 * → 可选探针 → outro。逐级返回：预警 / 录入步 esc → 分桶；保存 confirm esc →
 * 回录入相（已录值带回）。
 */
async function officialLeg(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  info: SetupWizardProviderInfo,
): Promise<LegOutcome> {
  const providerId = info.id;
  let step: OfficialStep = deps.envShadowed(providerId) ? 'env' : 'key';
  /** 本次录入原始串（回录入相时 value 带回——保留 buffer） */
  let typedRaw = '';
  let apiKey = '';
  /** 回录入相的红字（required 空提交 / saveBinding 失败——任一新录入清除） */
  let entryError: string | undefined;
  // env 提示位（R194）：env 在场时录入屏呈「检测到环境变量 <NAME>」——只呈名不呈值
  const envName = deps.envShadowed(providerId) ? deps.apiKeyEnvNameOf?.(providerId) : undefined;

  for (;;) {
    if (step === 'env') {
      // env 遮蔽预警（host 域行 env 优先——绑定行将被遮蔽的先验告知；R194 缺省否——防误触改配置）
      const goOn = await p.confirm({
        title: `${providerId} 的 API key 环境变量已设置——环境变量优先，这里保存的 key 不会生效。仍要保存？`,
        defaultYes: false,
        nested: true,
      });
      if (isBack(goOn)) return 'back';
      if (goOn !== true) return abortLeg(p);
      step = 'key';
    } else if (step === 'key') {
      // API key 录入屏（R194 圆角录入盒：placeholder 在场 = 盒形；required 空提交留框
      // 重问；当前值完整回显 preview、空录入 = 沿用；env 提示只读名）
      const currentApiKey = deps.currentApiKeyOf?.(providerId);
      const typed = await p.text({
        title: `${providerId} API key`,
        placeholder: '粘贴或输入 API key',
        required: true,
        hint: '整行粘贴可带 export 前缀（自动剥除）；留空 = 沿用当前值',
        nested: true,
        ...(typedRaw !== '' ? { value: typedRaw } : {}),
        ...(currentApiKey !== undefined ? { preview: currentApiKey } : {}),
        ...(envName !== undefined ? { envName } : {}),
        ...(entryError !== undefined ? { error: entryError } : {}),
      });
      entryError = undefined; // 任一新录入清除上次错因
      if (isBack(typed)) return 'back';
      if (typed === undefined) return abortLeg(p);
      const stripped = stripExportPrefix(typed).trim();
      if (stripped === '') {
        if (currentApiKey === undefined) {
          // required 且无 preview 时空提交：红字「API key 不能为空」留框重问（原 outro
          // 「未配置」路退役——R194）
          entryError = 'API key 不能为空';
          typedRaw = '';
          continue;
        }
        apiKey = currentApiKey;
        typedRaw = '';
      } else {
        apiKey = stripped;
        typedRaw = typed;
      }
      step = 'confirm';
    } else {
      // confirm 全值直呈（全明文翻裁——所见即所存；回执步保留并登记有意分歧——R194）
      const yes = await p.confirm({
        title: `保存 ${providerId} 的 API key？`,
        lines: [
          `key：${apiKey}`,
          `渠道：${info.name}${info.baseUrl !== undefined ? `（${info.baseUrl}）` : ''}`,
          apiKey === deps.currentApiKeyOf?.(providerId)
            ? '（与已保存的值相同——不改动）'
            : '（新值——保存后立即生效，无需重启）',
        ],
        defaultYes: true,
        nested: true,
      });
      if (isBack(yes)) {
        step = 'key'; // 返回录入相（已录值带回）
        continue;
      }
      if (yes !== true) return abortLeg(p);
      const saved = safeCall(() => deps.saveBinding(providerId, apiKey));
      if (!saved.ok) {
        // 保存失败回录入相（R194）：保留 buffer + 红字 error（「保存失败：」前缀）可重试——不进探针直至成功
        entryError = `保存失败：${saved.text}`;
        step = 'key';
        continue;
      }

      // 可选步：连通微探针（失败不阻断只建议——横切律 8）
      const probeModel = deps.probeModelOf?.(providerId);
      let verifyNote: string;
      if (deps.probe === undefined || probeModel === undefined) {
        verifyNote = '连通性未验证——暂无模型可试，发第一条消息即可验证';
      } else {
        const wantVerify = await p.confirm({
          title: `现在验证连通？（向 ${probeModel} 发一条最小测试请求）`,
          defaultYes: false,
          nested: true,
        });
        if (wantVerify === true) {
          // R-3 busy：探针短等步即时反馈（finally 恒清——D6）
          const clearBusy = showBusy(p, `正在验证 ${providerId} 连通性——此步不可取消，请稍候`);
          let result: SetupWizardProbeResult;
          try {
            result = await deps.probe(providerId, apiKey);
          } finally {
            clearBusy();
          }
          verifyNote = result.ok
            ? `连通验证通过（${probeModel} 返回正常）`
            : `连通性未验证：${result.detail}（配置已保存——可 /setup 重新检测，或发首条消息检验）`;
        } else {
          verifyNote = '连通性未验证（已跳过）';
        }
      }

      // 成功态 outro（R194 tone 'success'：首行 ✓ + dim 说明 + 两段通用提醒——审批策略指路）
      await p.outro(
        `✓ ${providerId} API key 已配置`,
        [
          saved.text,
          verifyNote,
          '工具调用前的审批策略可在 `/permissions` 查看与调整。',
          '随时 `/setup` 重配；`ctrl+x m` 或 `/model` 随时换模型。',
        ],
        'success',
      );
      return 'done';
    }
  }
}

/* ---------------- 既有自定义渠道腿（子选单：设为当前渠道 / 编辑重入 / 删除） ---------------- */

/**
 * 既有自定义渠道入口（R193 子选单三段）：首项「设为当前渠道（跳过表单——选
 * 模型即用）」直进切模型问句；编辑重入；删除。子选单 esc → 回分桶选单；三腿
 * 内 esc → 回子选单重问。
 */
async function customEntryLeg(deps: SetupWizardDeps, p: WizardPrompter, id: string): Promise<LegOutcome> {
  for (;;) {
    const def = deps.customChannels[id];
    if (def === undefined) return abortLeg(p); // 防御位（清单派生项）
    const action = await p.select({
      title: `自定义渠道 ${def.name !== undefined ? `${def.name}（${id}）` : id}`,
      nested: true,
      items: [
        { id: ENTRY_USE_CURRENT, label: '设为当前渠道', desc: '跳过表单——选模型即用' },
        { id: ENTRY_EDIT, label: '编辑配置', desc: '带当前值重走表单（改 key / 补模型清单等）' },
        { id: ENTRY_DISCOVER, label: '发现新模型', desc: '从网关拉清单对照现有清单——勾选并入（保存前确认）' },
        { id: ENTRY_DELETE, label: '删除渠道', desc: '保存的 API key 与 settings 配置同删——不可恢复' },
      ],
    });
    if (isBack(action)) return 'back';
    if (action === undefined) return abortLeg(p);
    if (action === ENTRY_USE_CURRENT) {
      if ((await useCurrentLeg(deps, p, id, def)) === 'back') continue; // 切换问句 esc → 回子选单
      return 'done';
    }
    if (action === ENTRY_EDIT) {
      if ((await customFormLeg(deps, p, { id, def })) === 'back') continue; // 表单 esc → 回子选单
      return 'done';
    }
    if (action === ENTRY_DISCOVER) {
      // 发现新模型腿（2026-12-10 清单发现批——拉网关清单对照现有勾选并入）
      if ((await discoverModelsLeg(deps, p, id, def)) === 'back') continue; // 发现腿 esc → 回子选单
      return 'done';
    }
    if (action === ENTRY_DELETE) {
      if ((await deleteCustomLeg(deps, p, id)) === 'back') continue; // 删除确认 esc → 回子选单
      return 'done';
    }
    return abortLeg(p);
  }
}

/**
 * 「设为当前渠道」腿（R193——跳过表单直进切模型问句并落 currentProvider：
 * 切模型即换当前渠道）。渠道未配 key 时问句附诚实提醒；模型清单空 → 指路
 * 编辑配置；问句 esc → 回子选单；选模型 esc → 回问句。
 */
async function useCurrentLeg(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  id: string,
  def: CustomProviderDef,
): Promise<LegOutcome> {
  if (def.models.length === 0) {
    await p.outro('无法切换', [`渠道 ${id} 还没有模型清单——选「编辑配置」补填后再来切换`]);
    return 'done';
  }
  for (;;) {
    const lines = [`该渠道有 ${def.models.length} 个模型可选——切换后下一轮对话起生效`];
    if (!configuredOf(deps, id)) {
      lines.push('注意：该渠道还没有可用的 API key——切过去后发消息会失败，可先「编辑配置」录入');
    }
    const wantSwitch = await p.confirm({ title: `切换到 ${id} 的模型？`, lines, defaultYes: true, nested: true });
    if (isBack(wantSwitch)) return 'back';
    if (wantSwitch !== true) {
      await p.outro('未切换', ['未切换——ctrl+x m 随时可换']);
      return 'done';
    }
    const chosen = await p.select({
      title: `选 ${id} 的模型`,
      nested: true,
      items: def.models.map((model) => ({ id: model, label: `${id}/${model}` })),
    });
    if (isBack(chosen)) continue; // 选模型 esc → 回切换问句
    if (chosen === undefined) return abortLeg(p);
    deps.switchModel(`${id}/${chosen}`);
    await p.outro('已切换模型', [`已切换模型：${id}/${chosen}（下一轮对话起生效）`, 'ctrl+x m 随时可换']);
    return 'done';
  }
}

/* ---------------- 发现新模型腿（清单发现批——加法并入，删除归编辑） ---------------- */

/** 发现腿内联失败二选哨兵（重试 / 返回子选单——不折中止） */
const DISCOVER_RETRY = '__discover_retry__';
const DISCOVER_BACK = '__discover_back__';

/**
 * 「发现新模型」腿（2026-12-10 清单发现批——向导显式发现入口）：对既有渠道
 * 经拉取 seam（deps.fetchModels——双协议向导腿）拉网关清单 → 差异对照 →
 * **只勾选新增候选**（旧清单不可在此移除）→ confirm 显式确认（缺省否——
 * 新增入口的写盘须显式允）→ **加法固定追加**（mergeDiscoveredModels 单源：
 * 旧清单原序在前 + 勾选新增按勾选序追加；缺失项保留不删——移除归
 * 「编辑配置」显式手删，本腿零删除路径）→ 整条透传保存（兄弟键与覆盖表
 * 全保留——R-3 丢键族防御）+ 活注册（向导路立即生效律）。差异计算单源 =
 * llm 域 diffChannelModels（与 CLI `models discover` 同判据）。
 *
 * 候选卫生（两路判据单源 splitWritableModelIds）：含 "/" 的组织式 id 不进
 * 候选（settings 模型 id 不支持斜杠——写入即坏渠道条目），跳过计数如实附注。
 *
 * 内联失败律：拉取失败/网关零模型/**seam 抛异常**不折中止——失败就地呈
 * 「重试 / 返回」二选（seam 抛异常折通用 reason——原始错不透面）；无绑定行
 * key = 诚实 outro 指路「编辑配置」录入。勾选全不选 + enter = 取消不改动
 * （回子选单）；confirm 拒 = 保存前零改动收场（Esc 任意步中止律）；零新增
 * 候选不进勾选步（清单已覆盖——如实收场零写盘）。
 */
async function discoverModelsLeg(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  id: string,
  def: CustomProviderDef,
): Promise<LegOutcome> {
  // 无 key 前置（发现须鉴权——绑定行唯一供血源；空值行同无 key 形）
  const apiKey = deps.currentApiKeyOf?.(id);
  if (apiKey === undefined || apiKey === '') {
    await p.outro('无法发现', [`渠道 ${id} 还没有可用的 API key——选「编辑配置」录入后再来发现新模型`]);
    return 'done';
  }
  for (;;) {
    // 拉取（busy 短等反馈——可选法缺席 no-op；finally 恒清——D6；seam 抛异常
    // 折通用失败 reason——生产 fetchChannelModels 不抛，测试桩/换代窗防御）
    const clearBusy = showBusy(p, `正在从网关拉取 ${id} 的模型清单…`);
    let result: ChannelModelsResult;
    try {
      result = await deps.fetchModels({ baseUrl: def.baseUrl, protocol: def.protocol, apiKey });
    } catch {
      result = { kind: 'failed', message: '拉取异常（网关或网络不可达）' };
    } finally {
      clearBusy();
    }
    // 候选卫生：含 "/" 组织式 id 不进候选（可写裸 id 判据单源——两路共用）
    const candidates =
      result.kind === 'ok' ? splitWritableModelIds(result.models) : { writable: [], skipped: [] as string[] };
    if (result.kind !== 'ok' || candidates.writable.length === 0) {
      // 内联失败（拉取失败 / 网关零模型 / 全 id 不可写同形）：原因就地呈现 + 重试/返回二选
      const note =
        result.kind === 'failed'
          ? `拉取失败：${result.message}`
          : result.kind === 'ok' && result.models.length > 0
            ? `网关 ${result.models.length} 个 id 全含 "/"（模型 id 不支持斜杠）`
            : '网关返回 0 个模型';
      const action = await p.select({
        title: '发现失败',
        nested: true,
        items: [
          { id: DISCOVER_RETRY, label: '重试', desc: '再拉一次网关清单' },
          { id: DISCOVER_BACK, label: '返回', desc: '回渠道子选单（不改动）' },
        ],
        note: `${note}——可重试，或返回后用「编辑配置」的模型清单拉取`,
      });
      if (action === undefined) return abortLeg(p); // 取消 = 中止形（保存前零改动）
      if (isBack(action) || action === DISCOVER_BACK) return 'back';
      continue; // 重试
    }
    // 差异对照（llm 域判据单源——新增 = 网关有清单未收录 / 缺失 = 清单已收录
    // 网关未返回；缺失项保留不删——本腿零删除路径，移除归「编辑配置」）
    const diff = diffChannelModels(def.models, candidates.writable);
    if (diff.added.length === 0) {
      await p.outro('无新增模型', [
        `网关清单已全部收录（网关 ${candidates.writable.length} 个、清单 ${def.models.length} 个）`,
        ...(diff.missing.length > 0
          ? [`清单有 ${diff.missing.length} 个网关未返回——保留不删（移除走「编辑配置」）`]
          : []),
        '未写 settings.json（不改动）',
      ]);
      return 'done';
    }
    // 勾选步复用（候选 = 新增清单——旧模型不出场即不可被移除；预选档
    // 'none'：并入属用户显式勾选，与 CLI --apply 显式确认同律）
    const outcome = await pickFromCandidates(p, {
      candidates: diff.added,
      preselectMode: 'none',
      unfilteredEmptyNote: '空格勾选 · 全不选 + enter = 取消（不改动）',
      diffNote:
        `网关新增候选 ${diff.added.length} 个 · 网关未返回 ${diff.missing.length} 个（旧清单保留不删）` +
        (candidates.skipped.length > 0 ? ` · 已跳过 ${candidates.skipped.length} 个含 "/" 的 id` : ''),
    });
    if (outcome === 'back') return 'back'; // 勾选步 esc → 回子选单
    if (outcome === 'aborted') return 'done'; // abortOut 已收场
    if (outcome === 'manual') return 'back'; // 全不选 = 取消不改动（回子选单）
    const chosenAdded = outcome.models;
    // 加法固定追加（mergeDiscoveredModels 单源——旧清单原序在前 + **勾选的**
    // 新增按勾选序追加；未勾选候选不并入；缺失项不在 added 故天然保留——
    // 覆盖表键域全在旧清单内，零修剪零删除）
    const merged = mergeDiscoveredModels(def.models, { added: chosenAdded, missing: diff.missing });
    // 显式确认（写入唯一正门 = 用户显式确认——缺省否防回车误写盘）
    const yes = await p.confirm({
      title: `把勾选的 ${chosenAdded.length} 个新模型并入 ${id} 的清单？`,
      lines: [
        `清单 ${def.models.length} 个 → ${merged.length} 个（旧清单原序全保留）`,
        `新增并入 ${chosenAdded.length} 个：${chosenAdded.join('、')}`,
        ...(diff.missing.length > 0 ? [`网关未返回 ${diff.missing.length} 个保留不删（移除走「编辑配置」）`] : []),
        '整条保存（其余键原样透传）——已注册渠道立即生效',
      ],
      defaultYes: false,
      nested: true,
    });
    if (isBack(yes)) return 'back'; // 确认步 esc → 回子选单
    if (yes !== true) return abortLeg(p); // 拒 = 保存前零改动收场
    // 整条透传保存（draft 单点同律——兄弟键 compat/samplingParams/覆盖表等
    // 全透传且全保留，R-3 丢键族防御）；失败诚实收场指路重试
    const nextDef: CustomProviderDef = { ...def, models: merged };
    const saved = safeCall(() => deps.saveCustomChannel(id, nextDef));
    if (!saved.ok) {
      await p.outro('保存失败', [saved.text, '清单未写入——可重试「发现新模型」，或用「编辑配置」补齐']);
      return 'done';
    }
    // 活注册（向导路立即生效——registerCustomProvider 拒注回执折注记分档）
    let registerNote: string;
    try {
      const registration = deps.registerCustomProvider(id, nextDef);
      registerNote = registration.ok
        ? '已注册——立即生效（无需重启）'
        : `注册被拒：${registration.reason ?? '渠道 id 被占用'}——配置已保存，但重启后也会被拒`;
    } catch (err) {
      registerNote = `注册异常：${err instanceof Error ? err.message : String(err)}——配置已保存，重启后生效`;
    }
    await p.outro(
      '模型清单已更新',
      [
        saved.text,
        registerNote,
        `新增并入 ${chosenAdded.length} 个：${chosenAdded.join('、')}`,
        ...(diff.missing.length > 0 ? [`网关未返回 ${diff.missing.length} 个保留不删（移除走「编辑配置」）`] : []),
      ],
      'success',
    );
    return 'done';
  }
}

/* ---------------- 自定义渠道表单腿（新建 / 编辑重入共用） ---------------- */

/** 表单产物（confirm 回执与落库的值集） */
interface CustomChannelDraft {
  readonly id: string;
  readonly def: CustomProviderDef;
  readonly apiKey: string;
  /** 编辑重入时既有凭证原值（表单清空 apiKey = 不改不删原凭证行；confirm 与 outro 如实标注） */
  readonly existingApiKey?: string;
  readonly isNew: boolean;
  /** 编辑腿清除 headers 的信号（原条数——confirm 回执诚实呈「已清除」） */
  readonly headersClearedFrom?: number;
}

/** 表单腿步序（R195——六步折两屏：form + 模型清单步；headers 可选步与 confirm 全值维持） */
type CustomStep = 'form' | 'models' | 'headersAsk' | 'headers' | 'saveConfirm';

/** 表单字段 id（回值表键——与 04 §9 ⑥ 条目键面对齐） */
const FIELD_ID = 'id';
const FIELD_PROTOCOL = 'protocol';
const FIELD_BASE_URL = 'baseUrl';
const FIELD_API_KEY = 'apiKey';
const FIELD_NAME = 'name';
/**
 * 模型清单来源开关（2026-12-10 清单发现批——表单内显式发现入口）：表单自身
 * 的选填闭集字段；缺省/「表单后再选」维持既有模型来源二选（拉取/手填），
 * 选「从网关发现」则表单后**直进拉取 + 勾选**（跳过二选问句——R195 form 相
 * 的发现开关，用户点名）。
 */
const FIELD_MODELS_SOURCE = 'modelsSource';
/**
 * 上下文窗口（批 C·①——选填；token 数；留空 = 不写键，按内置模型知识表逐模型匹配，
 * 仅未命中知识表的未知模型走估算——2026-12-13 内置模型知识表批翻档）
 */
const FIELD_CONTEXT_WINDOW = 'contextWindow';
/**
 * 输出上限（2026-12-10 输出上限可声明批——选填；token 数；留空 = 不写键，按内置模型
 * 知识表逐模型匹配，仅未命中知识表的未知模型走估算——2026-12-13 内置模型知识表批翻档）
 */
const FIELD_MAX_TOKENS = 'maxTokens';

/** 模型清单来源选项（闭集——缺省 choose：表单后走既有二选；fetch：直进拉取勾选。label 用语对齐公开文档「从网关注入模型清单」） */
const MODELS_SOURCE_OPTIONS: readonly WizardSelectItem[] = [
  { id: 'choose', label: '表单后再选', desc: '后续步选「从网关注入模型清单」或「手动填写」（默认）' },
  { id: 'fetch', label: '从网关注入模型清单', desc: '表单后直接拉取清单并勾选（只发鉴权头，8s 超时）' },
];

/** 千分位格式化（校验红字用——不依赖运行时 ICU 数据） */
function thousandsOf(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 上下文窗口字段级输入提示（07 §4.1 L336 主控补充注 ③；2026-12-13 内置模型知识表批
 * 改写——取代「留空走占位」类绝对化提示）：留空 = 优先按内置模型知识表逐模型匹配，仅
 * 未命中知识表的未知模型走估算；聚合多模型网关优先留空渠道级声明，以免压过知识表
 * 按模型生效（异常模型改由手编 `contextWindowByModel` 覆盖）。用户面说「自动压缩」，
 * 机制词不入面（07 §4.4）。
 */
const CONTEXT_WINDOW_FIELD_HINT =
  '选填。留空则优先按内置模型知识表逐个模型匹配上下文窗口，未收录且无法从名称推断的模型按 128K 估算。渠道下模型窗口不一致时建议留空，个别模型可在 settings.json 用 contextWindowByModel 单独声明。填得过小会截断模型输出，过大会让自动压缩偏晚。';

/** 上下文窗口校验红字（下界单源 = llm 域常量；留空改走知识表匹配——不再说固定估算值） */
const CONTEXT_WINDOW_INVALID_TEXT = `上下文窗口须为不小于 ${thousandsOf(MIN_DECLARED_CONTEXT_WINDOW)} 的正整数（token 数），留空则按内置模型知识表匹配`;

/**
 * 输出上限字段级输入提示（2026-12-10 输出上限可声明批；2026-12-13 内置模型知识表批
 * 改写——取代「按 8,192 估算」类绝对化提示）：声明值同时喂输出余量计算；思考型模型
 * 推理吃预算，声明过小会截断回复；聚合多模型网关优先留空渠道级声明。
 */
const MAX_TOKENS_FIELD_HINT =
  '选填。留空则优先按内置模型知识表逐个模型匹配输出上限（已收录推理模型未公布上限时按 32,768 估算），未收录且无法从名称推断的模型按 8,192 估算。渠道下模型上限不一致时建议留空，个别模型可在 settings.json 用 maxTokensByModel 单独声明。思考型模型的推理也计入输出预算，声明过低会截断长回复。';

/** 输出上限校验红字（下界单源 = llm 域常量；留空改走知识表匹配——不再说固定估算值） */
const MAX_TOKENS_INVALID_TEXT = `输出上限须为不小于 ${thousandsOf(MIN_DECLARED_MAX_TOKENS)} 的正整数（token 数），留空则按内置模型知识表匹配`;

/**
 * 表单输出上限值解析（undefined = 留空——不写键；好值 = 声明值；坏值由
 * validateChannelFields 以红字呈现——本函数对坏值同样回 undefined，构造面不落坏键）。
 */
function parseMaxTokensValue(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isSafeInteger(parsed) && customMaxTokensProblem(parsed) === undefined ? parsed : undefined;
}

/**
 * 表单上下文窗口值解析（undefined = 留空——不写键；好值 = 声明值；坏值由
 * validateChannelFields 以红字呈现——本函数对坏值同样回 undefined，构造面不落坏键）。
 */
function parseContextWindowValue(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isSafeInteger(parsed) && customContextWindowProblem(parsed) === undefined ? parsed : undefined;
}

/** 协议闭集选项（表单闭集字段——枚举真源在 llm 域工厂，此处人面标签） */
const PROTOCOL_OPTIONS: readonly WizardSelectItem[] = [
  { id: 'anthropic-messages', label: 'Anthropic 兼容', desc: 'Claude 系端点——x-api-key 头；Base URL 填根地址' },
  { id: 'openai-completions', label: 'OpenAI 兼容', desc: 'GPT 系端点——Bearer 头；Base URL 通常填到 /v1' },
];

/**
 * 表单字段集（R195 五字段三必填 → 批 C·① 六字段 → 2026-12-10 七字段〔+
 * 输出上限选填〕→ 同批八字段〔+ 模型清单来源选填——表单内发现开关〕）：
 * 渠道 id*／协议*／Base URL*／API key／**模型清单来源〔选填闭集〕**／名称／
 * 上下文窗口〔选填〕／输出上限〔选填〕：编辑重入 id 固定不可改（省略 id
 * 字段，题面点名）；闭集协议字段呈选项切换。上下文窗口／输出上限只露渠道级
 * 各项（按模型覆盖表供手编 settings.json——04 §9 ⑥ 主控裁定注），hint 位
 * 两侧风险提示。
 */
function formFieldsOf(existing: { readonly id: string } | undefined): readonly WizardFormField[] {
  return [
    ...(existing === undefined ? [{ id: FIELD_ID, label: '渠道 id', required: true, placeholder: 'my-relay' }] : []),
    { id: FIELD_PROTOCOL, label: '协议', required: true, options: PROTOCOL_OPTIONS },
    { id: FIELD_BASE_URL, label: 'Base URL', required: true, placeholder: 'https://gw.example.com/v1' },
    { id: FIELD_API_KEY, label: 'API key', placeholder: 'sk-…（可留空——以后再录）' },
    // 模型清单来源（发现开关——选填闭集；缺省 choose 维持既有二选）
    { id: FIELD_MODELS_SOURCE, label: '模型清单来源', options: MODELS_SOURCE_OPTIONS },
    { id: FIELD_NAME, label: '名称', placeholder: '可选——展示名' },
    {
      id: FIELD_CONTEXT_WINDOW,
      label: '上下文窗口',
      placeholder: '可选——不确定就留空',
      hint: CONTEXT_WINDOW_FIELD_HINT,
    },
    {
      id: FIELD_MAX_TOKENS,
      label: '输出上限',
      placeholder: '可选——不确定就留空',
      hint: MAX_TOKENS_FIELD_HINT,
    },
  ];
}

/** 表单初值（编辑重入 = 当前值回填 + 来源开关缺省；新建 = 来源开关缺省） */
function formValuesOf(
  deps: SetupWizardDeps,
  existing: { readonly id: string; readonly def: CustomProviderDef } | undefined,
): Readonly<Record<string, string>> {
  // 来源开关缺省 = choose（表单后再选——既有二选语义零变化；无「当前值」概念）
  const sourceDefault = { [FIELD_MODELS_SOURCE]: 'choose' };
  if (existing === undefined) return sourceDefault;
  return {
    ...sourceDefault,
    [FIELD_PROTOCOL]: existing.def.protocol,
    [FIELD_BASE_URL]: existing.def.baseUrl,
    [FIELD_API_KEY]: deps.currentApiKeyOf?.(existing.id) ?? '',
    [FIELD_NAME]: existing.def.name ?? '',
    // 批 C·① 现值回填（编辑重入）；清空提交 = 删键（07 §4.1 L336 主控补充注 ②）
    [FIELD_CONTEXT_WINDOW]: existing.def.contextWindow !== undefined ? String(existing.def.contextWindow) : '',
    // 2026-12-10 输出上限现值回填（编辑重入）；清空提交 = 删键
    [FIELD_MAX_TOKENS]: existing.def.maxTokens !== undefined ? String(existing.def.maxTokens) : '',
  };
}

/**
 * 表单值语义校验（流程侧——单字段坏形以表单内红字 error 呈现、重问同一表单；
 * 面板侧只拦必填空）：回字段级错因表；undefined = 全好。id 步判据三腿
 * （slug 规约 / 内置目录保留字 / 既有 customChannels）与 #31 Base URL 真校验、
 * #29 key 内嵌换行拒沿旧律。
 */
function validateChannelFields(
  deps: SetupWizardDeps,
  values: Readonly<Record<string, string>>,
  existing: { readonly id: string } | undefined,
): Readonly<Record<string, string>> | undefined {
  const errors: Record<string, string> = {};
  if (existing === undefined) {
    const trimmedId = (values[FIELD_ID] ?? '').trim();
    if (trimmedId === '') errors[FIELD_ID] = '渠道 id 不能为空';
    else if (!CUSTOM_CHANNEL_ID_RE.test(trimmedId)) {
      errors[FIELD_ID] = `「${trimmedId}」格式不对——须以小写字母开头，只含小写字母/数字/连字符`;
    } else if (deps.builtinProviderIds.includes(trimmedId)) {
      errors[FIELD_ID] = `「${trimmedId}」与内置渠道重名——换一个`;
    } else if (Object.hasOwn(deps.customChannels, trimmedId)) {
      // 只认自有键（收官复审扫尾批冷读清偿）：渠道 id 词法允许 constructor——普通对象下标查出原型链成员
      // 会把全新 id 误报「已存在」
      errors[FIELD_ID] = `「${trimmedId}」已存在——选单里可编辑该渠道，或换个 id`;
    }
  }
  const protocol = values[FIELD_PROTOCOL];
  if (protocol !== 'anthropic-messages' && protocol !== 'openai-completions') {
    errors[FIELD_PROTOCOL] = '协议取值不合法——选 Anthropic 兼容或 OpenAI 兼容';
  }
  const candidate = (values[FIELD_BASE_URL] ?? '').trim();
  let urlOk = false;
  try {
    const parsedUrl = new URL(candidate);
    urlOk = (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') && parsedUrl.hostname !== '';
  } catch {
    urlOk = false;
  }
  if (candidate === '') errors[FIELD_BASE_URL] = 'Base URL 不能为空';
  else if (!urlOk) errors[FIELD_BASE_URL] = '须是完整 http(s) 地址，如 https://gw.example.com/v1';
  const strippedKey = stripExportPrefix(values[FIELD_API_KEY] ?? '').trim();
  if (/[\r\n]/.test(strippedKey)) {
    // #29：key 值域拒内嵌换行（落凭证行后运行时炸英文 TypeError）；先经 stripExportPrefix 容错（与官方腿同源）
    errors[FIELD_API_KEY] = 'key 不能含换行——去掉换行';
  }
  // 批 C·① 上下文窗口（选填）：留空合法；非空须过 llm 域值域判据（正整数且不小于
  // 8,192——与读侧同一函数，红字文案是向导面的定句）
  const windowText = (values[FIELD_CONTEXT_WINDOW] ?? '').trim();
  if (windowText !== '' && parseContextWindowValue(windowText) === undefined) {
    errors[FIELD_CONTEXT_WINDOW] = CONTEXT_WINDOW_INVALID_TEXT;
  }
  // 2026-12-10 输出上限（选填）：留空合法；非空须过 llm 域值域判据（正整数且不小于
  // 1,024——与读侧同一函数，红字文案是向导面的定句）
  const maxTokensText = (values[FIELD_MAX_TOKENS] ?? '').trim();
  if (maxTokensText !== '' && parseMaxTokensValue(maxTokensText) === undefined) {
    errors[FIELD_MAX_TOKENS] = MAX_TOKENS_INVALID_TEXT;
  }
  return Object.keys(errors).length > 0 ? errors : undefined;
}

/**
 * 表单问句消费单源（R195 八法——可选法）：prompter 有 `form` 即同屏一次回值；
 * 缺席（七法旧实装 / 假 prompter）自降级为逐步 text／select（字段序即步序；
 * 必填空提交携 error 重问当前字段；任一步 esc = 返回上一级）。
 */
async function askForm(
  p: WizardPrompter,
  req: WizardFormRequest,
): Promise<Readonly<Record<string, string>> | WizardBack | undefined> {
  if (p.form !== undefined) return p.form(req);
  const out: Record<string, string> = {};
  let errors = req.errors;
  for (const field of req.fields) {
    const initial = req.values?.[field.id] ?? '';
    if (field.options !== undefined) {
      const chosen = await p.select({
        title: field.label,
        nested: req.nested,
        items: field.options,
        ...(initial !== '' ? { preselect: initial } : {}),
        ...(errors?.[field.id] !== undefined ? { error: errors[field.id] } : {}),
      });
      if (isBack(chosen) || chosen === undefined) return chosen;
      out[field.id] = chosen;
      continue;
    }
    for (;;) {
      const typed = await p.text({
        title: field.label,
        nested: req.nested,
        ...(field.placeholder !== undefined ? { placeholder: field.placeholder } : {}),
        ...(field.required !== undefined ? { required: field.required } : {}),
        ...(field.hint !== undefined ? { hint: field.hint } : {}), // 字段级提示同文案两位（降级路径）
        value: initial,
        ...(errors?.[field.id] !== undefined ? { error: errors[field.id] } : {}),
      });
      if (isBack(typed) || typed === undefined) return typed;
      if (field.required === true && typed.trim() === '') {
        errors = { [field.id]: `${field.label} 不能为空` }; // 必填空提交重问当前字段
        continue;
      }
      out[field.id] = typed;
      break;
    }
  }
  return out;
}

/**
 * 自定义渠道表单腿（R195 六步折两屏）：六字段 `form` 表单（批 C·① 增上下文窗口
 * 选填）→ 模型清单步（拉取/手填）→ 可选 headers → confirm 全值 → 写序落库 →
 * 活注册 → 切模型问句。
 * existing 在场 = 编辑重入（表单携当前值；id 固定不可改）。字段集存 API key 值
 * （宿主凭证表绑定行）区别于 Codex 存 env 变量名——登记有意分歧；draft.def 其余
 * 键（compat／samplingParams／reasoning／thinkingBudgets／contextWindowByModel）
 * 透传律不变（04 §9 ⑥——批 C·① 点名清单增按模型覆盖表，并按终版模型清单修剪）。
 * 逐级返回：form esc → 回调用位（新建 = 分桶；编辑 = 子选单）；模型清单步 esc →
 * 回表单（已录值带回）；headers / confirm esc → 回上一步。
 */
async function customFormLeg(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  existing?: { readonly id: string; readonly def: CustomProviderDef },
): Promise<LegOutcome> {
  // R-1 编辑腿表单前复验（清单陈化窗纵深——开向导后 settings 被外改的防御
  // 位）：撞内置目录 id 的条目防御性拒入表单（分桶判据已排除撞名条入桶，
  // 本位零成本兜缝；指路手编清除——撞名条向导全域不可见的清除径唯一）。
  if (existing !== undefined && deps.builtinProviderIds.includes(existing.id)) {
    await rejectBuiltinCollision(p, existing.id);
    return 'done';
  }
  let step: CustomStep = 'form';
  let values: Readonly<Record<string, string>> = formValuesOf(deps, existing);
  let errors: Readonly<Record<string, string>> | undefined;
  let models: readonly string[] = existing?.def.models ?? [];
  let headers: Record<string, string> | undefined =
    existing?.def.headers !== undefined ? { ...existing.def.headers } : undefined;
  /** 独立布尔位：本轮是否已在 headers 步改过（防浅拷贝引用不等致首次进步误预填旧串，令空回车直接清除生效） */
  let headersEdited = false;
  let headersClearedFrom: number | undefined;

  for (;;) {
    if (step === 'form') {
      const answer = await askForm(p, {
        title: existing !== undefined ? `编辑渠道 ${existing.id}` : '自定义渠道',
        nested: true,
        fields: formFieldsOf(existing),
        values,
        ...(errors !== undefined ? { errors } : {}),
        note: 'Base URL 填根地址（Anthropic 兼容）或到 /v1（OpenAI 兼容）——保存前会拉取/手填模型清单',
      });
      if (isBack(answer)) return 'back';
      if (answer === undefined) return abortLeg(p);
      // 流程侧语义校验：坏形以表单内红字呈现、焦点跳首坏字段（面板按 errors 键序）、重问同一表单
      const found = validateChannelFields(deps, answer, existing);
      if (found !== undefined) {
        errors = found;
        values = answer; // 已录值带回（不弃整场）
        continue;
      }
      values = answer;
      errors = undefined;
      step = 'models';
    } else if (step === 'models') {
      // —— 模型清单（拉取/手填——拉取失败手填兜底不阻断；空清单可保存——合法
      // 中间态，confirm 回执与终局 outro 点明补齐路径）——
      // 剥除 export 前缀与包裹引号（与官方腿同源）；编辑重入清空 apiKey 表示不改原凭证，拉模型沿用原凭证
      const strippedKey = stripExportPrefix(values[FIELD_API_KEY] ?? '').trim();
      const fetchApiKey =
        strippedKey !== '' ? strippedKey : existing !== undefined ? (deps.currentApiKeyOf?.(existing.id) ?? '') : '';
      const outcome = await modelsStep(
        deps,
        p,
        {
          baseUrl: values[FIELD_BASE_URL]!.trim(),
          protocol: values[FIELD_PROTOCOL] as CustomProviderProtocol,
          apiKey: fetchApiKey,
        },
        existing?.def.models,
        // 表单发现开关（FIELD_MODELS_SOURCE 'fetch' 位）→ 直进拉取跳过二选
        { directFetch: values[FIELD_MODELS_SOURCE] === 'fetch' },
      );
      if (outcome === 'back') {
        step = 'form'; // 模型清单步 esc → 回表单（已录值带回）
        continue;
      }
      if (outcome === 'aborted') return 'done';
      models = outcome.models;
      step = 'headersAsk';
    } else if (step === 'headersAsk') {
      // —— 可选 headers（非标网关兜底——鉴权材料禁入警示；R-3 措辞随在场 +
      // 空录入 = 清除、confirm 答否 = 不动）——
      const currentHeaders = existing?.def.headers;
      const headersPreview = currentHeaders !== undefined ? headersPreviewOf(currentHeaders) : undefined;
      const wantHeaders = await p.confirm({
        title: currentHeaders !== undefined ? '编辑/清除自定义请求头？' : '添加自定义请求头？',
        nested: true,
        lines: [
          '一般不需要——上面填的 API key 已负责鉴权。',
          '这里只填网关要求的额外请求头（如 X-Upstream）——别填 API key；内容会明文存进 settings.json。',
          ...(currentHeaders !== undefined
            ? [`当前（${Object.keys(currentHeaders).length} 条）：${headersPreview}`]
            : []),
        ],
        defaultYes: false,
      });
      if (isBack(wantHeaders)) {
        step = 'models';
        continue;
      }
      if (wantHeaders === undefined) return abortLeg(p);
      step = wantHeaders ? 'headers' : 'saveConfirm'; // confirm 答否 = 不动（保留当前值或缺席——R-3 裁决）
    } else if (step === 'headers') {
      const currentHeaders = existing?.def.headers;
      const headersPreview = currentHeaders !== undefined ? headersPreviewOf(currentHeaders) : undefined;
      let headersHint =
        currentHeaders !== undefined
          ? '如 X-Upstream: beta, X-Region: eu——留空 = 清除全部请求头'
          : '如 X-Upstream: beta, X-Region: eu';
      let back = false;
      for (;;) {
        const headersTyped = await p.text({
          title: '请求头（"头名: 值" 逗号分隔）',
          hint: headersHint,
          nested: true,
          ...(headersEdited && headers !== undefined ? { value: headersPreviewOf(headers) } : {}),
          ...(headersPreview !== undefined ? { preview: headersPreview } : {}),
        });
        if (isBack(headersTyped)) {
          back = true;
          break;
        }
        if (headersTyped === undefined) return abortLeg(p);
        if (headersTyped.trim() === '') {
          headers = undefined; // 空录入 = 清除（R-3——confirm 回执可核）
          headersEdited = true;
          // #4：无当前值不记「清除」——「清除（原 0 条）」误导行拔除（无从清除）
          headersClearedFrom = currentHeaders !== undefined ? Object.keys(currentHeaders).length : undefined;
          break;
        }
        const parsed = parseHeaders(headersTyped);
        if (parsed === null) {
          // #5：坏形重问当前步 + hint 点名格式错因（修前坏形静默折「保持当前
          // 值」直进 confirm 无错因提示）
          headersHint = '格式：K: V, K2: V2——每条须含冒号且键值非空（重输）';
          continue;
        }
        headers = parsed;
        headersEdited = true;
        headersClearedFrom = undefined;
        break;
      }
      if (back) {
        step = 'headersAsk';
        continue;
      }
      step = 'saveConfirm';
    } else {
      // —— confirm 全值回执 ——（esc 回 headers 问句）
      const id = existing?.id ?? values[FIELD_ID]!.trim();
      const apiKey = stripExportPrefix(values[FIELD_API_KEY] ?? '').trim();
      const existingApiKey = existing !== undefined ? deps.currentApiKeyOf?.(existing.id) : undefined;
      const draft = buildDraft(existing, {
        id,
        protocol: values[FIELD_PROTOCOL] as CustomProviderProtocol,
        baseUrl: values[FIELD_BASE_URL]!.trim(),
        models,
        headers,
        apiKey,
        existingApiKey,
        headersClearedFrom,
        name: (values[FIELD_NAME] ?? '').trim(),
        // 批 C·① 上下文窗口（选填——留空不写键 / 编辑清空 = 删键）
        contextWindow: parseContextWindowValue(values[FIELD_CONTEXT_WINDOW] ?? ''),
        // 2026-12-10 输出上限（选填——留空不写键 / 编辑清空 = 删键）
        maxTokens: parseMaxTokensValue(values[FIELD_MAX_TOKENS] ?? ''),
      });
      const yes = await saveConfirmAsk(p, draft);
      if (isBack(yes)) {
        step = 'headersAsk';
        continue;
      }
      if (yes !== true) return abortLeg(p);
      // 落库尾段：凭证行败 → 回表单（R194——自定义渠道保存失败同回表单：已录值
      // 带回 + 红字落 API key 字段）；settings 败 = 「部分完成」路维持 outro
      const outcome = await persistCustom(deps, p, draft);
      if (typeof outcome === 'object') {
        errors = { [FIELD_API_KEY]: outcome.retryError };
        step = 'form';
        continue;
      }
      return outcome;
    }
  }
}

/** headers 对象 → 「K: V, K2: V2」预览串 */
function headersPreviewOf(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
}

/** 编辑重入腿撞内置保留字的表单前复验收场（清单陈化窗纵深——R-1；指路手编清除） */
async function rejectBuiltinCollision(p: WizardPrompter, id: string): Promise<void> {
  await p.outro('已退出', [`渠道 id ${id} 与内置渠道重名，这条配置不会生效——在 settings.json 里删掉它即可清除`]);
}

/**
 * 按模型覆盖表透传修剪（批 C·①——04 §9 ⑥ 主控补充注 ②(a)(c)）：编辑保存时把既有
 * 覆盖表按**终版模型清单**修剪——模型清单步移除的模型，其覆盖键随之摘除（读侧
 * 对清单外键降子键丢弃点名是兜底，向导侧保洁让落盘形自洽）。新建腿无既有表 =
 * undefined；修剪后空表不落键（空表与缺席对消费方等价）。
 */
function pruneContextWindowByModelFor(
  table: Readonly<Record<string, number>> | undefined,
  models: readonly string[],
): Readonly<Record<string, number>> | undefined {
  if (table === undefined) return undefined;
  const modelSet = new Set(models);
  const kept = Object.fromEntries(Object.entries(table).filter(([model]) => modelSet.has(model)));
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * 按模型覆盖表透传修剪（2026-12-10 输出上限可声明批——与 contextWindowByModel 同律）：
 * 编辑保存时把既有 maxTokensByModel 按**终版模型清单**修剪——模型清单步移除的模型，
 * 其覆盖键随之摘除（读侧兜底同 contextWindowByModel）。新建腿无既有表 = undefined；
 * 修剪后空表不落键。
 */
function pruneMaxTokensByModelFor(
  table: Readonly<Record<string, number>> | undefined,
  models: readonly string[],
): Readonly<Record<string, number>> | undefined {
  if (table === undefined) return undefined;
  const modelSet = new Set(models);
  const kept = Object.fromEntries(Object.entries(table).filter(([model]) => modelSet.has(model)));
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * 按模型输入模态覆盖表透传修剪（2026-12-13 内置模型知识表批——与 contextWindowByModel /
 * maxTokensByModel 同律）：编辑保存时把既有 inputByModel 按**终版模型清单**修剪——模型
 * 清单步移除的模型，其覆盖键随之摘除（读侧兜底同前两张表）。修剪经 llm 域判据单源
 * pruneInputByModel（纯函数只回 `{ kept, dropped }`；此处只取 kept——点名由读侧承载），
 * 保留子键产出规范序副本。新建腿无既有表 = undefined；修剪后空表不落键。
 */
function pruneInputByModelFor(
  table: Readonly<Record<string, readonly ModelInputModality[]>> | undefined,
  models: readonly string[],
): Readonly<Record<string, readonly ModelInputModality[]>> | undefined {
  if (table === undefined) return undefined;
  const kept = pruneInputByModel(table, models).kept;
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/**
 * draft 构造（confirm 回执与落库共用——透传律单点，04 §9 ⑥）：表单采七字段
 * （id／协议／Base URL／API key／名称／上下文窗口〔批 C·① 选填〕／输出上限
 * 〔2026-12-10 选填〕），`draft.def` 其余键（compat／samplingParams／
 * samplingParamsByThinkingLevel／reasoning／thinkingBudgets／contextWindowByModel／
 * maxTokensByModel）编辑重入必透传——「向导编辑保存即静默清除手编键」是 R-3 name
 * 丢键先例 bug 族的复发面，透传是防丢键义务非 UX 扩展。按模型覆盖表
 * contextWindowByModel／maxTokensByModel 是显式枚举键——不点名即编辑保存静默清除
 * 手编覆盖表（04 §9 ⑥ 主控补充注 ②(a)）；透传时按终版模型清单**修剪被移除模型的
 * 覆盖键**（②(c) 保洁——读侧降子键是兜底），修剪后空表不落键。
 */
function buildDraft(
  existing: { readonly def: CustomProviderDef } | undefined,
  values: {
    readonly id: string;
    readonly protocol: CustomProviderProtocol;
    readonly baseUrl: string;
    readonly models: readonly string[];
    readonly headers: Record<string, string> | undefined;
    readonly apiKey: string;
    readonly existingApiKey: string | undefined;
    readonly headersClearedFrom: number | undefined;
    /** 名称（表单 name 字段——空串不写键；编辑重入回填后清空 = 删名） */
    readonly name: string;
    /** 上下文窗口（批 C·① 选填——undefined = 留空不写键；编辑重入清空 = 删键） */
    readonly contextWindow: number | undefined;
    /** 输出上限（2026-12-10 选填——undefined = 留空不写键；编辑重入清空 = 删键） */
    readonly maxTokens: number | undefined;
  },
): CustomChannelDraft {
  // 按模型覆盖表透传 + 按终版模型清单修剪（批 C·①——R-3 丢键先例锁的扩面）
  const byModel = pruneContextWindowByModelFor(existing?.def.contextWindowByModel, values.models);
  const byMaxTokens = pruneMaxTokensByModelFor(existing?.def.maxTokensByModel, values.models);
  // 输入模态覆盖表透传 + 按终版模型清单修剪（2026-12-13 内置模型知识表批——R-3 丢键先例锁的扩面）
  const byInput = pruneInputByModelFor(existing?.def.inputByModel, values.models);
  return {
    id: values.id,
    def: {
      ...(values.name !== '' ? { name: values.name } : {}),
      protocol: values.protocol,
      baseUrl: values.baseUrl,
      models: values.models,
      ...(values.headers !== undefined ? { headers: values.headers } : {}),
      ...(values.contextWindow !== undefined ? { contextWindow: values.contextWindow } : {}),
      ...(values.maxTokens !== undefined ? { maxTokens: values.maxTokens } : {}),
      ...(existing?.def.compat !== undefined ? { compat: existing.def.compat } : {}),
      ...(existing?.def.samplingParams !== undefined ? { samplingParams: existing.def.samplingParams } : {}),
      ...(existing?.def.samplingParamsByThinkingLevel !== undefined
        ? { samplingParamsByThinkingLevel: existing.def.samplingParamsByThinkingLevel }
        : {}),
      // pi-4 批沿透传律（04 §9 ⑥ pi-4 批注）：v1 向导不开思考面采集步（手编
      // settings 面），编辑保存必透传两新键——丢键即 R-3 name 先例 bug 族复发
      ...(existing?.def.reasoning !== undefined ? { reasoning: existing.def.reasoning } : {}),
      ...(existing?.def.thinkingBudgets !== undefined ? { thinkingBudgets: existing.def.thinkingBudgets } : {}),
      ...(byModel !== undefined ? { contextWindowByModel: byModel } : {}),
      ...(byMaxTokens !== undefined ? { maxTokensByModel: byMaxTokens } : {}),
      // 输入模态两键透传（2026-12-13 内置模型知识表批——04 §9 ⑥ 同日批注：向导不新增输入项，
      // 渠道级 input 与覆盖表 inputByModel 供手编 settings.json，编辑保存必透传防丢键）
      ...(existing?.def.input !== undefined ? { input: normalizeCustomInput(existing.def.input) } : {}),
      ...(byInput !== undefined ? { inputByModel: byInput } : {}),
    },
    apiKey: values.apiKey,
    ...(values.existingApiKey !== undefined ? { existingApiKey: values.existingApiKey } : {}),
    isNew: existing === undefined,
    ...(values.headersClearedFrom !== undefined ? { headersClearedFrom: values.headersClearedFrom } : {}),
  };
}

/**
 * 草稿模型清单的知识表命中 / 估算汇总（2026-12-13 内置模型知识表批——07 §4.1 向导条 ③）：
 * 调 llm 域无状态导出 `resolveCustomModelMeta` 按当前所选未落盘草稿模型清单逐模型解析，
 * 按三项参数各自独立计数，严格划分三互斥桶（`known + estimated + overrides === def.models.length`）：
 * - `'user-model'` 归按模型单独声明（由 `overridesNote` 另行呈现，不重复计入知识表命中）；
 * - `'catalog-exact' | 'catalog-normalized' | 'id-window' | 'family'` 计入 `known`（知识表匹配）；
 * - `'placeholder'` 计入 `estimated`（估算）。
 */
function draftMetaTally(
  def: CustomProviderDef,
): Readonly<Record<'contextWindow' | 'maxTokens', { readonly known: number; readonly estimated: number }>> {
  // 剥离渠道级声明后的草稿声明面（按模型声明保留）
  const channelLevelStripped: CustomProviderDef = {
    protocol: def.protocol,
    baseUrl: def.baseUrl,
    models: def.models,
    ...(def.contextWindowByModel !== undefined ? { contextWindowByModel: def.contextWindowByModel } : {}),
    ...(def.maxTokensByModel !== undefined ? { maxTokensByModel: def.maxTokensByModel } : {}),
  };
  const tally = {
    contextWindow: { known: 0, estimated: 0 },
    maxTokens: { known: 0, estimated: 0 },
  };
  for (const modelId of def.models) {
    const meta = resolveCustomModelMeta(channelLevelStripped, modelId);
    if (meta.sources.contextWindow === 'placeholder') tally.contextWindow.estimated += 1;
    else if (meta.sources.contextWindow !== 'user-model') tally.contextWindow.known += 1;
    if (meta.sources.maxTokens === 'placeholder') tally.maxTokens.estimated += 1;
    else if (meta.sources.maxTokens !== 'user-model') tally.maxTokens.known += 1;
  }
  return tally;
}

/**
 * 按模型覆盖表在场附注片段（「另有 N 个模型单独声明」——R6；覆盖表 N = 终版 draft 里的
 * 条数，已按模型清单修剪）。缺席回空串。
 */
function overridesNote(count: number): string {
  return count > 0 ? `；另有 ${count} 个模型单独声明` : '';
}

/**
 * 上下文窗口回执行（07 §4.1 L336 定句；2026-12-13 内置模型知识表批改写——取代「未填
 * （按 128K）」类笼统回执）：渠道级已填 = 「上下文窗口：N」；未填 = 按草稿模型清单汇总
 * 知识表命中数与走估算数（按模型覆盖表在场时照旧附注单独声明数量）。用户面措辞遵
 * 07 §4.4——「估算」入面、机制词「占位」不入面。
 */
function contextWindowReceiptLine(def: CustomProviderDef): string {
  const overrides = def.contextWindowByModel !== undefined ? Object.keys(def.contextWindowByModel).length : 0;
  const declared = def.contextWindow !== undefined ? String(def.contextWindow) : undefined;
  if (declared !== undefined) {
    return `上下文窗口：${declared}${overrides > 0 ? `（另有 ${overrides} 个模型单独声明）` : ''}`;
  }
  const tally = draftMetaTally(def).contextWindow;
  if (def.models.length === 0) return `上下文窗口：未填${overridesNote(overrides)}`;
  return `上下文窗口：未填（${tally.known} 个模型按内置模型知识表匹配、${tally.estimated} 个按估算）${overridesNote(overrides)}`;
}

/**
 * 输出上限回执行（2026-12-10 输出上限可声明批；2026-12-13 内置模型知识表批改写——取代
 * 「未填（按 8,192 估算）」类笼统回执——与上下文窗口同律）。
 */
function maxTokensReceiptLine(def: CustomProviderDef): string {
  const overrides = def.maxTokensByModel !== undefined ? Object.keys(def.maxTokensByModel).length : 0;
  const declared = def.maxTokens !== undefined ? String(def.maxTokens) : undefined;
  if (declared !== undefined) {
    return `输出上限：${declared}${overrides > 0 ? `（另有 ${overrides} 个模型单独声明）` : ''}`;
  }
  const tally = draftMetaTally(def).maxTokens;
  if (def.models.length === 0) return `输出上限：未填${overridesNote(overrides)}`;
  return `输出上限：未填（${tally.known} 个模型按内置模型知识表匹配、${tally.estimated} 个按估算）${overridesNote(overrides)}`;
}

/** 保存前 confirm 全值回执问句（新建 / 更新两题；附呈行 = 所录全值；空 key 如实标注沿用/未配置） */
function saveConfirmAsk(p: WizardPrompter, draft: CustomChannelDraft): Promise<boolean | WizardBack | undefined> {
  const { def, apiKey, existingApiKey, isNew, headersClearedFrom } = draft;
  const apiKeyLine =
    apiKey !== ''
      ? `API key：${apiKey}`
      : existingApiKey !== undefined
        ? 'API key：（沿用原凭证——不改动）'
        : 'API key：（未配置——以后可 /setup 补填）';
  return p.confirm({
    title: `${isNew ? '保存' : '更新'}自定义渠道 ${draft.id}？`,
    nested: true,
    lines: [
      ...(def.name !== undefined ? [`名称：${def.name}`] : []),
      `协议：${protocolLabel(def.protocol)}`,
      `Base URL：${def.baseUrl}`,
      apiKeyLine,
      `模型（${def.models.length} 个）：${def.models.length > 0 ? def.models.join(', ') : '（空——以后再运行 /setup 可以补填）'}`,
      // 批 C·① 上下文窗口如实回执（渠道级填 / 未填 + 按模型覆盖表在场附注）
      contextWindowReceiptLine(def),
      // 2026-12-10 输出上限如实回执（渠道级填 / 未填 + 按模型覆盖表在场附注）
      maxTokensReceiptLine(def),
      ...(def.headers !== undefined ? [`请求头：${headersPreviewOf(def.headers)}`] : []),
      // 编辑腿清除 headers 的诚实回执行（R-3——清除可核）
      ...(headersClearedFrom !== undefined ? [`请求头：清除（原 ${headersClearedFrom} 条）`] : []),
      isNew
        ? apiKey !== ''
          ? '写入：API key + settings.json（渠道定义）——保存后立即生效'
          : '写入：settings.json（渠道定义，未配置 API key）——保存后立即生效'
        : '',
    ].filter((line) => line !== ''),
    defaultYes: true,
  });
}

/**
 * headers 解析（"K: V, K2: V2" 形——语义分立三态）：
 * - 空串 → undefined（清除/不设语义——调用步按清除处理）；
 * - 非空坏形 → null 哨兵（#5——调用步重问当前步，不再静默折「保持当前值」）；
 * - 好形 → 头对象（#27：分隔与冒号探测均扩全角「，」「：」——中文输入法容忍；
 *   任一条目坏形整体拒 null 不半采）。
 */
function parseHeaders(raw: string): Record<string, string> | undefined | null {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined; // 空录入 = 不设 headers
  const entries: Array<[string, string]> = [];
  for (const segment of trimmed.split(/[,，]/)) {
    // #27：冒号探测双形（半角 ':' / 全角 '：'——取实际命中位切片）
    const colonHalf = segment.indexOf(':');
    const colonFull = segment.indexOf('：');
    const colon = colonHalf === -1 ? colonFull : colonFull === -1 ? colonHalf : Math.min(colonHalf, colonFull);
    if (colon <= 0) return null; // 坏形（无冒号/空键）——哨兵拒（重问）
    const key = segment.slice(0, colon).trim();
    const value = segment.slice(colon + 1).trim();
    if (key === '' || value === '') return null;
    entries.push([key, value]);
  }
  // 经 Object.fromEntries 建自有键（收官复审扫尾批冷读第 3 轮清偿）：防用户输入 header 键 '__proto__' 经下标赋值静默丢键
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** 模型清单步结算：{ models } 好形 / 'back' 返回上一级 / 'aborted' 已中止收场 */
type ModelsStepOutcome = { readonly models: readonly string[] } | 'back' | 'aborted';

/**
 * 勾选步结算（拉取结果消费单源——modelsStep 与「发现新模型」腿共用）：
 * 好形 = 选定清单；'back' = esc 回上层（二选 / 子选单）；'manual' = 未过滤
 * 态全不选（语义归调用方——modelsStep 折手填、发现腿折取消）；'aborted' =
 * 已中止收场。
 */
type CandidatePickOutcome = { readonly models: readonly string[] } | 'back' | 'manual' | 'aborted';

/** 勾选步请求面（modelsStep 与发现腿共用——语境差异参数化） */
interface CandidatePickRequest {
  /** 候选全量（网关清单——过滤闸与勾选的基准集） */
  readonly candidates: readonly string[];
  /**
   * 预选档（缺省按既有清单推导：有既有清单 = 'existing' 交集、无 = 'all'
   * 新建形全候选默认勾〔拉取即「我要这些」，保存仍走 confirm〕；发现腿显式
   * 'none'——并入属用户显式勾选）
   */
  readonly preselectMode?: 'existing' | 'all' | 'none';
  /** 重入既有清单（'existing' 档的交集判据） */
  readonly existingModels?: readonly string[];
  /** 未过滤态全不选的语义注（modelsStep = 改手填；发现腿 = 取消不改动） */
  readonly unfilteredEmptyNote: string;
  /** 差异附注（拼进勾选面尾注单行——发现腿差异计数 / 斜杠跳过计数） */
  readonly diffNote?: string;
}

/**
 * 勾选步（拉取结果消费单源——modelsStep 与「发现新模型」腿共用）：过滤闸
 * （> MODELS_FILTER_GATE 先筛后选，大小写不敏感子串、**空录入 = 全量直进**、
 * 零匹配不折手填带因重问、过滤态全不选 = 回过滤步重筛）+ multiselect 循环。
 * 预选档见 CandidatePickRequest.preselectMode（'all' 判据随过滤视图收窄——
 * 默认勾当前视图全量）。
 */
async function pickFromCandidates(p: WizardPrompter, req: CandidatePickRequest): Promise<CandidatePickOutcome> {
  const hasExisting = req.existingModels !== undefined && req.existingModels.length > 0;
  const preselectMode = req.preselectMode ?? (hasExisting ? 'existing' : 'all');
  let filtered: readonly string[] | undefined; // undefined = 未过滤（全量直进）
  let lastKeyword = ''; // 零匹配带因重问的提示语载体（空 = 首问提示）
  for (;;) {
    if (filtered === undefined && req.candidates.length > MODELS_FILTER_GATE) {
      const keyword = await p.text({
        title: `拉到 ${req.candidates.length} 个模型——先筛后选`,
        nested: true,
        hint:
          lastKeyword === ''
            ? '输入关键字过滤（如 glm）——空录入 = 全量清单'
            : `「${lastKeyword}」无匹配——换个关键字，或清空看全部`,
      });
      if (isBack(keyword)) return 'back';
      if (keyword === undefined) {
        await abortOut(p);
        return 'aborted';
      }
      const kw = keyword.trim().toLowerCase();
      if (kw !== '') {
        lastKeyword = kw;
        const matches = req.candidates.filter((model) => model.toLowerCase().includes(kw));
        if (matches.length === 0) continue; // 零匹配不折手填——带因重问
        filtered = matches;
      }
    }
    const view = filtered ?? req.candidates;
    // 预选档（existing = 既有 ∩ 视图；all = 视图全量默认勾；none = 全不勾）
    const preselect =
      preselectMode === 'none'
        ? []
        : preselectMode === 'all'
          ? view
          : (req.existingModels ?? []).filter((model) => view.includes(model));
    const chosen = await p.multiselect({
      nested: true,
      title:
        filtered !== undefined
          ? `匹配 ${filtered.length}/${req.candidates.length} 个——勾选要用的`
          : `拉到 ${req.candidates.length} 个模型——勾选要用的`,
      items: view.map((model) => ({ id: model, label: model })),
      note:
        (filtered !== undefined ? '关键字已过滤 · 空格勾选 · 全不选 + enter = 重筛' : req.unfilteredEmptyNote) +
        (req.diffNote !== undefined ? ` · ${req.diffNote}` : ''),
      ...(preselect.length > 0 ? { preselect } : {}),
    });
    if (isBack(chosen)) return 'back';
    if (chosen === undefined) {
      await abortOut(p);
      return 'aborted';
    }
    if (chosen.length > 0) return { models: chosen };
    if (filtered !== undefined) {
      filtered = undefined; // 过滤态空选 = 回过滤步
      lastKeyword = ''; // 重筛是新一次筛——零匹配提示语复位
      continue;
    }
    return 'manual'; // 未过滤空选——语义归调用方（手填 / 取消）
  }
}

/**
 * 模型清单步：拉取/手填二选 → 拉取（C-2 件）成功转 multiselect 勾选、失败
 * 附原因落手填；手填逗号分隔。逐级返回（R193）：「拉取/手填」二选 esc → 回
 * 上一级（表单）；步内各问 esc → 回二选重问。勾选面本体 =
 * pickFromCandidates（发现腿共用单源——过滤闸 + 预选判据全同）。
 * `opts.directFetch`（表单发现开关 'fetch' 位注入）：首圈跳过二选直进拉取
 * ——失败仍落手填兜底；任何回圈（esc / 手填后重问）恢复二选问句（开关只
 * 短路首问，不改步内导航律）。
 */
async function modelsStep(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  req: ChannelModelsRequest,
  existingModels?: readonly string[],
  opts: { readonly directFetch?: boolean } = {},
): Promise<ModelsStepOutcome> {
  let direct = opts.directFetch === true; // 首圈短路位——回圈即复位（二选导航律不破）
  outer: for (;;) {
    let how: string;
    if (direct) {
      direct = false; // 只短路首问：后续回圈走二选（esc/手填重问同律）
      how = MODELS_FETCH;
    } else {
      const picked = await p.select({
        title: '模型清单',
        nested: true,
        items: [
          {
            id: MODELS_FETCH,
            label: '从网关注入模型清单',
            desc: `从网关拉取模型列表（只发鉴权头，8s 超时；失败转手填）`,
          },
          { id: MODELS_MANUAL, label: '手动填写', desc: '逗号分隔模型 id——拉取失败时手填' },
        ],
        ...(existingModels !== undefined && existingModels.length > 0
          ? { note: `当前清单：${existingModels.join(', ')}` }
          : {}),
      });
      if (isBack(picked)) return 'back';
      if (picked === undefined) {
        await abortOut(p);
        return 'aborted';
      }
      how = picked;
    }
    let fetchNote = '';
    if (how === MODELS_FETCH) {
      // R-3 busy：拉取短等步即时反馈（可选法缺席 no-op；finally 恒清——D6）
      const clearBusy = showBusy(p, '正在拉取模型清单…');
      let result: ChannelModelsResult;
      try {
        result = await deps.fetchModels(req);
      } finally {
        clearBusy();
      }
      if (result.kind === 'ok' && result.models.length > 0) {
        // 候选卫生（两路判据单源 splitWritableModelIds）：含 "/" 的组织式 id
        // 不进候选（settings 模型 id 不支持斜杠——写入即坏渠道条目），跳过
        // 计数如实附注（勾选面尾注）
        const { writable, skipped } = splitWritableModelIds(result.models);
        if (writable.length === 0) {
          fetchNote = `网关 ${result.models.length} 个 id 全含 "/"（模型 id 不支持斜杠）——改手填`;
        } else {
          const outcome = await pickFromCandidates(p, {
            candidates: writable,
            ...(existingModels !== undefined ? { existingModels } : {}),
            unfilteredEmptyNote: '空格勾选 · 全不选 + enter = 改手填',
            ...(skipped.length > 0
              ? { diffNote: `已跳过 ${skipped.length} 个含 "/" 的 id（模型 id 不支持斜杠）` }
              : {}),
          });
          if (outcome === 'back') continue outer; // 勾选步 esc → 回二选重问
          if (outcome === 'aborted') return 'aborted';
          if (typeof outcome === 'object') return { models: outcome.models };
          fetchNote = ''; // 未过滤空选 = 手填（原语义不变）
        }
      } else if (result.kind === 'failed') {
        fetchNote = `拉取失败：${result.message}——改手填`;
      } else {
        fetchNote = '端点清单为空——改手填';
      }
    }
    const typed = await p.text({
      title: '模型 id（逗号分隔）',
      nested: true,
      // 拉取失败落手填时提示语换成失败原因（两提示同位互斥——原因优先）
      hint: fetchNote !== '' ? fetchNote : '如 model-a, model-b——对话里即 my-channel/model-a 形可选',
      ...(existingModels !== undefined && existingModels.length > 0 ? { preview: existingModels.join(', ') } : {}),
    });
    if (isBack(typed)) continue outer; // 手填步 esc → 回二选重问
    if (typed === undefined) {
      await abortOut(p);
      return 'aborted';
    }
    const trimmed = typed.trim();
    // 空录入沿用现有清单（preview「在场空录入 = 沿用」语义同律——重入不动清单零负担）
    if (trimmed === '') return { models: existingModels ?? [] };
    // R-3：全角逗号容忍（/[,，]/ 中文输入法高频）+ Set 去重保序（重复条目静默收编）
    // #28：换行也是分隔符（粘贴一行一模型的多行清单——与逗号等价，修前结成
    // 含内嵌换行的垃圾 id）
    const seen = new Set<string>();
    const models: string[] = [];
    for (const segment of trimmed.split(/[,，\n\r]+/)) {
      const model = segment.trim();
      if (model === '' || seen.has(model)) continue;
      seen.add(model);
      models.push(model);
    }
    return { models };
  }
}

/**
 * 落库尾段（confirm 已允）：写序定死凭证行先、settings 后 → 活注册 → 切模型
 * 问句 → 可选探针 → outro。凭证行败回 `{ retryError }`（调用位回表单可重试——
 * R194）；settings 败 = 两写非原子「部分完成」路维持 outro（#24 指路可达）。
 */
async function persistCustom(
  deps: SetupWizardDeps,
  p: WizardPrompter,
  draft: CustomChannelDraft,
): Promise<LegOutcome | { readonly retryError: string }> {
  const { id, def, apiKey, existingApiKey, isNew } = draft;

  // —— 写序定死：凭证行先（settings 语义上引用凭证供血）；空 key 跳过凭证写入（不调凭证命令——
  // 凭证命令拒空值；编辑重入清空 = 不改不删原凭证行，成功回执如实标注）——
  if (apiKey !== '') {
    const savedKey = safeCall(() => deps.saveBinding(id, apiKey));
    if (!savedKey.ok) return { retryError: `保存失败：${savedKey.text}` };
  }
  const savedChannel = safeCall(() => deps.saveCustomChannel(id, def));
  if (!savedChannel.ok) {
    if (apiKey !== '') {
      await p.outro('保存失败（部分完成）', [
        savedChannel.text,
        // #24：指路可达（修前「重入该渠道（编辑配置）补齐」不可达——渠道未落
        // 库、重入清单无此条）；改为重新配置或修复 settings 后重试
        'API key 已保存，但渠道配置写入失败（未进渠道清单）——重启不会生效。可 /setup 重新配置，或修复 settings.json 后重试。',
      ]);
    } else {
      await p.outro('保存失败', [
        savedChannel.text,
        '渠道配置写入失败（未进渠道清单）——重启不会生效。可 /setup 重新配置，或修复 settings.json 后重试。',
      ]);
    }
    return 'done';
  }

  // —— 活注册（两写皆成——当场进 llmRuntime 目录，向导路立即生效）——
  // R-1：注册口回执形（执法单源在 stack——拒注不抛，回执折注记分档；抛错
  // 防御包保留：注入位测试形/换代窗异常不杀流程）。registrationOk 位供
  // R-3 可选探针门槛（拒注渠道无可探运行时目标）。
  let registerNote: string;
  let registrationOk = false;
  try {
    const registration = deps.registerCustomProvider(id, def);
    registrationOk = registration.ok;
    registerNote = registration.ok
      ? '已注册——立即生效（无需重启）'
      : `注册被拒：${registration.reason ?? '渠道 id 被占用'}——配置已保存，但重启后也会被拒；建议 /setup 换 id 重配`;
  } catch (err) {
    registerNote = `注册异常：${err instanceof Error ? err.message : String(err)}——配置已保存，重启后生效`;
  }

  // —— 切模型问句（#1：注册成功且模型清单非空才问——拒注渠道运行时目录无此
  // 条、切了也选不到，修前「注册被拒」+「已切换模型」自相矛盾回执）——
  let switchNote = '';
  if (registrationOk && def.models.length > 0) {
    const wantSwitch = await p.confirm({
      title: `立即切换到 ${id} 的模型？`,
      defaultYes: false,
      nested: true,
    });
    if (wantSwitch !== true) {
      // 收尾确认位取消 / 返回 = 不切（渠道已保存——诚实完成收场，不按中止处理）
      switchNote = '未切换——ctrl+x m 随时可换';
    } else {
      const chosen = await p.select({
        title: `选 ${id} 的模型`,
        nested: true,
        items: def.models.map((model) => ({ id: model, label: `${id}/${model}` })),
      });
      if (chosen !== undefined && !isBack(chosen)) {
        deps.switchModel(`${id}/${chosen}`);
        switchNote = `已切换模型：${id}/${chosen}`;
      } else {
        switchNote = '未切换——ctrl+x m 随时可换';
      }
    }
  }

  // —— 可选探针（R-3——保存后顺手验连通：与官方腿同一 probe 注入位；有可用 key 才问）——
  let probeNote = '';
  const probeApiKey = apiKey !== '' ? apiKey : existingApiKey;
  if (
    registrationOk &&
    probeApiKey !== undefined &&
    deps.probe !== undefined &&
    deps.probeModelOf?.(id) !== undefined
  ) {
    const wantProbe = await p.confirm({
      title: `顺手探一下 ${id} 的连通性？`,
      nested: true,
      lines: ['向该渠道首个模型发一条最小请求——验地址/密钥是否真的可用。'],
      defaultYes: true,
    });
    if (wantProbe === true) {
      const spec = deps.probeModelOf?.(id);
      if (spec !== undefined) {
        const clearBusy = showBusy(p, `正在验证 ${id} 连通性——此步不可取消，请稍候`);
        let probeResult: SetupWizardProbeResult;
        try {
          probeResult = await deps.probe(id, probeApiKey);
        } finally {
          clearBusy();
        }
        probeNote = probeResult.ok ? '连通验证：通过 ✓' : `连通验证：未通——${probeResult.detail}`;
      }
    }
  }

  const keyNote =
    apiKey !== ''
      ? ''
      : existingApiKey !== undefined
        ? 'API key：沿用原凭证（未改动）'
        : '未配置 API key——发消息前可 /setup 编辑该渠道补填';
  await p.outro(
    isNew ? '渠道已保存' : '渠道已更新',
    [
      savedChannel.text,
      registerNote,
      ...(keyNote !== '' ? [keyNote] : []),
      ...(switchNote !== '' ? [switchNote] : []),
      ...(probeNote !== '' ? [probeNote] : []),
      ...(def.models.length === 0 ? ['（模型清单为空——以后再运行 /setup 可补填）'] : []),
    ],
    'success',
  );
  return 'done';
}

/* ---------------- 删除腿（三联动：凭证行 → settings → 运行时除名） ---------------- */

/**
 * 删除自定义渠道：confirm → 三联动删（凭证行 → settings → 运行时除名——
 * R-1 评审修复役：与保存腿活注册对称的「当场失效」；unregister 组合模型
 * 复位〔当前模型停在被删渠道时复位目录首条〕）→ outro 查各步 ok 位诚实
 * 呈报（任一失败呈半应用态——修前恒「已删除」不诚实）。
 */
async function deleteCustomLeg(deps: SetupWizardDeps, p: WizardPrompter, id: string): Promise<LegOutcome> {
  const def = deps.customChannels[id];
  const yes = await p.confirm({
    title: `删除自定义渠道 ${id}？`,
    nested: true,
    lines: [
      `协议：${def !== undefined ? protocolLabel(def.protocol) : '（定义已缺——仍可清理）'}`,
      `Base URL：${def?.baseUrl ?? '（缺）'}`,
      '保存的 API key 与配置同删，并立即从当前运行中移除——不可恢复。',
    ],
    defaultYes: false, // 破坏性操作缺省否——防误触
  });
  if (isBack(yes)) return 'back'; // 返回子选单
  if (yes !== true) return abortLeg(p);
  // 三联动同序（写序：凭证行先、settings 后 + 第三步运行时除名）
  const removedKey = safeCall(() => deps.removeBinding(id));
  const removedChannel = safeCall(() => deps.removeCustomChannel(id));
  let unregisterNote = '已从当前运行中移除——立即生效';
  let modelResetNote = '';
  try {
    const { modelReset } = deps.unregisterCustomProvider(id);
    if (modelReset !== undefined) {
      modelResetNote = `当前模型已复位：${modelReset}（原渠道已删——ctrl+x m 可换）`;
    }
  } catch (err) {
    unregisterNote = `从当前运行中移除失败：${err instanceof Error ? err.message : String(err)}——重启后生效`;
  }
  // outro 查 ok 位诚实分档（修前恒「已删除」）
  if (removedKey.ok && removedChannel.ok && !unregisterNote.startsWith('从当前运行中移除失败')) {
    await p.outro('已删除', [
      removedKey.text,
      removedChannel.text,
      unregisterNote,
      ...(modelResetNote !== '' ? [modelResetNote] : []),
      // #16：别名行提醒（行名 ≠ 渠道 id 的凭证行不随本删除清理——诚实指路手
      // 清，防重建同名渠道旧 key 静默复活）
      '若曾用别名保存过该渠道的 key（如 berry credentials add 自定义别名），别名不随本删除清理——可 berry credentials rm <别名> 手动清理。',
    ]);
  } else {
    await p.outro('删除未完全成功（部分完成）', [
      removedKey.text,
      removedChannel.text,
      unregisterNote,
      '——可 /setup 重开重删，或重启后按 settings 剩余配置生效',
    ]);
  }
  return 'done';
}
