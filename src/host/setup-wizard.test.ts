/**
 * /setup 配置向导流程件测试 v2（onboarding ob-3 + 2026-09-28 模型渠道批
 * C-3 重做）：假 prompter 直锁全流程分支（contract-first）。
 *
 * 锁面：分桶选单结构（official:/custom:/+ 新建三段）/ 官方腿（明文录入 +
 * confirm 全值行 + 探针三结局）/ 自定义腿新建全流程（slug 校验三坏形 /
 * 协议二选 / 拉取 multiselect / 手填兜底 / headers 可选 / **写序 = 凭证行先
 * settings 后** / 活注册 / 切模型）/ 编辑重入（默认值带当前值）/ 删除按写序
 * / 半应用诚实收场 / Esc 任意步中止零保存。
 * 明文锁：录入 preview 与 confirm 回执均完整值（v1 掩码断言全翻——掩码函数
 * 已退役）。禁断言 AI 生成文本——本面全为静态文案，锁结构不锁逐字。
 */
import { describe, expect, it } from 'vitest';
import { runCredentialsCommand, type CredentialsCommandStore } from '../../plugins/credentials/index.js';
import {
  WIZARD_BACK,
  type WizardBack,
  type WizardConfirmRequest,
  type WizardFormRequest,
  type WizardMultiselectRequest,
  type WizardOutroTone,
  type WizardPrompter,
  type WizardSelectRequest,
  type WizardTextRequest,
} from '../channels/index.js';
import type { CustomProviderDef } from '../llm/index.js';
import { runSetupWizard, stripExportPrefix, type SetupWizardDeps, type SetupWizardSaveResult } from './setup-wizard.js';
import type { ChannelModelsResult } from './channel-models-fetch.js';

/** 各法脚本应答（WIZARD_BACK = 用户按 esc 返回上一级；undefined = 中止） */
type SelectAnswer = string | WizardBack | undefined;
type TextAnswer = string | WizardBack | undefined;
type ConfirmAnswer = boolean | WizardBack | undefined;
type MultiselectAnswer = readonly string[] | WizardBack | undefined;
type FormAnswer = Readonly<Record<string, string>> | WizardBack | undefined;

/** 假 prompter：脚本化应答队列 + 全调用记录（流程分支直锁） */
interface ScriptedAnswers {
  readonly select?: SelectAnswer[];
  readonly multiselect?: MultiselectAnswer[];
  readonly text?: TextAnswer[];
  readonly confirm?: ConfirmAnswer[];
  readonly form?: FormAnswer[];
}

interface Recorded {
  readonly selects: WizardSelectRequest[];
  readonly multiselects: WizardMultiselectRequest[];
  readonly texts: WizardTextRequest[];
  readonly confirms: WizardConfirmRequest[];
  readonly forms: WizardFormRequest[];
  readonly intros: { title: string; lines: readonly string[] }[];
  readonly outros: { title: string; lines: readonly string[]; tone: WizardOutroTone | undefined }[];
}

function makePrompter(script: ScriptedAnswers): { prompter: WizardPrompter; recorded: Recorded } {
  const selects = [...(script.select ?? [])];
  const multiselects = [...(script.multiselect ?? [])];
  const texts = [...(script.text ?? [])];
  const confirms = [...(script.confirm ?? [])];
  const forms = [...(script.form ?? [])];
  const recorded: Recorded = {
    selects: [],
    multiselects: [],
    texts: [],
    confirms: [],
    forms: [],
    intros: [],
    outros: [],
  };
  return {
    prompter: {
      intro: (title, lines) => {
        recorded.intros.push({ title, lines });
      },
      select: (req) => {
        recorded.selects.push(req);
        return Promise.resolve(selects.shift());
      },
      multiselect: (req) => {
        recorded.multiselects.push(req);
        return Promise.resolve(multiselects.shift());
      },
      text: (req) => {
        recorded.texts.push(req);
        return Promise.resolve(texts.shift());
      },
      confirm: (req) => {
        recorded.confirms.push(req);
        return Promise.resolve(confirms.shift());
      },
      // form 可选法（R195——本假件实装以记录请求；缺席形见 makePrompterWithoutForm）
      form: (req) => {
        recorded.forms.push(req);
        return Promise.resolve(forms.shift());
      },
      outro: (title, lines, tone) => {
        recorded.outros.push({ title, lines, tone });
        return Promise.resolve();
      },
    },
    recorded,
  };
}

/** 调用序记录（写序/活注册/切模型断言面——数组序即调用序） */
interface CallLog {
  readonly savedBindings: { providerId: string; apiKey: string }[];
  readonly removedBindings: string[];
  readonly savedChannels: { id: string; def: CustomProviderDef }[];
  readonly removedChannels: string[];
  readonly registered: { id: string; def: CustomProviderDef }[];
  /** R-1 删除腿三联动第三步——运行时除名记录 */
  readonly unregistered: string[];
  readonly switched: string[];
  readonly fetched: { baseUrl: string; protocol: string; apiKey: string }[];
  readonly probeCalls: string[][];
}

/** 标准依赖装配（官方桶两渠道 + 全注入位记录） */
function makeDeps(
  prompter: WizardPrompter,
  overrides: Partial<SetupWizardDeps> = {},
): { deps: SetupWizardDeps; log: CallLog } {
  const log: CallLog = {
    savedBindings: [],
    removedBindings: [],
    savedChannels: [],
    removedChannels: [],
    registered: [],
    unregistered: [],
    switched: [],
    fetched: [],
    probeCalls: [],
  };
  const deps: SetupWizardDeps = {
    prompter,
    providers: [
      { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com' },
      { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
    ],
    customChannels: {},
    builtinProviderIds: ['anthropic', 'openai'],
    envShadowed: () => false,
    saveBinding: (providerId, apiKey) => {
      // 契约对齐真装配 runCredentialsCommand：空值必拒（防假桩恒返 ok 掩盖空 key 调 saveBinding 的契约断裂）
      if (apiKey === '') return { ok: false, text: '值不得为空。' } satisfies SetupWizardSaveResult;
      log.savedBindings.push({ providerId, apiKey });
      return { ok: true, text: `已录入凭证 host/${providerId}` } satisfies SetupWizardSaveResult;
    },
    removeBinding: (providerId) => {
      log.removedBindings.push(providerId);
      return { ok: true, text: `已撤销凭证 host/${providerId}` } satisfies SetupWizardSaveResult;
    },
    probeModelOf: () => 'anthropic/claude-sonnet-5',
    probe: (providerId, apiKey) => {
      log.probeCalls.push([providerId, apiKey]);
      return Promise.resolve({ ok: true, detail: '应答正常' });
    },
    fetchModels: (req) => {
      log.fetched.push({ baseUrl: req.baseUrl, protocol: req.protocol, apiKey: req.apiKey });
      return Promise.resolve({ kind: 'ok', models: ['gw-a', 'gw-b'] } satisfies ChannelModelsResult);
    },
    saveCustomChannel: (id, def) => {
      log.savedChannels.push({ id, def });
      return { ok: true, text: `渠道配置已保存（customProviders.${id}）` } satisfies SetupWizardSaveResult;
    },
    removeCustomChannel: (id) => {
      log.removedChannels.push(id);
      return { ok: true, text: `渠道配置已移除（customProviders.${id}）` } satisfies SetupWizardSaveResult;
    },
    registerCustomProvider: (id, def) => {
      log.registered.push({ id, def });
      return { ok: true };
    },
    // R-1 删除腿三联动第三步（装配位组合「运行时除名 + 模型复位」——本桩纯记录）
    unregisterCustomProvider: (id) => {
      log.unregistered.push(id);
      return {};
    },
    switchModel: (spec) => {
      log.switched.push(spec);
    },
    ...overrides,
  };
  return { deps, log };
}

/**
 * 表单应答速构（R195 五字段 → 批 C·① 六字段回值表；缺省 = 新建腿好形，与原
 * NEW_SCRIPT 值同；上下文窗口缺省留空）
 */
function formAnswer(overrides: Partial<Record<string, string>> = {}): Readonly<Record<string, string>> {
  return {
    id: 'my-relay',
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    apiKey: 'sk-gw-key',
    modelsSource: 'choose',
    name: '',
    contextWindow: '',
    maxTokens: '',
    ...overrides,
  };
}

/** 无 form 法的假件（R195 契约可选性锁——七法旧实装零破坏） */
function makePrompterWithoutForm(script: ScriptedAnswers): { prompter: WizardPrompter; recorded: Recorded } {
  const base = makePrompter(script);
  const { form: _form, ...rest } = base.prompter;
  return { prompter: rest, recorded: base.recorded };
}

/** 编辑重入表单应答（my-gw 当前值回填——id 字段不在表单；批 C·① 上下文窗口缺省留空） */
function editAnswer(overrides: Partial<Record<string, string>> = {}): Readonly<Record<string, string>> {
  return {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    apiKey: 'sk-gw-current',
    modelsSource: 'choose',
    name: '',
    contextWindow: '',
    maxTokens: '',
    ...overrides,
  };
}

describe('stripExportPrefix（整行粘贴容错）', () => {
  it('剥 export VAR= 前缀', () => {
    expect(stripExportPrefix('export ANTHROPIC_API_KEY=sk-abc')).toBe('sk-abc');
    expect(stripExportPrefix('export MY_KEY = "sk-quoted"')).toBe('sk-quoted');
  });
  it('无前缀原样透传（含包裹引号剥离）', () => {
    expect(stripExportPrefix('sk-plain')).toBe('sk-plain');
    expect(stripExportPrefix("'sk-single'")).toBe('sk-single');
  });
});

describe('runSetupWizard 分桶选单', () => {
  it('桶结构：官方桶（official: 前缀 + 已配置 ✓）+ 自定义桶（custom: 前缀）+ 新建尾项', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.test/v1', models: ['m1'] } },
      currentApiKeyOf: (providerId) => (providerId === 'anthropic' ? 'sk-ant-live' : undefined),
    });
    await runSetupWizard(deps);
    const items = recorded.selects[0]?.items.map((item) => item.id) ?? [];
    // UX 对标批：自定义桶（+ 新建尾项）提前第一、官方桶退居其后（用户令
    // 2026-09-30——修前红锚：修前顺序 official 在前）
    expect(items).toEqual(['custom:my-gw', '__new_custom__', 'official:anthropic', 'official:openai']);
    // 自定义桶 desc：协议 · baseUrl · 模型数
    expect(recorded.selects[0]!.items[0]!.desc).toContain('OpenAI 兼容');
    expect(recorded.selects[0]!.items[0]!.desc).toContain('模型 1 个');
    // 官方桶：label 冠「官方 ·」标注 + desc 位 baseUrl；已配置键带 ✓、未配置裸
    expect(recorded.selects[0]!.items[2]!.label).toContain('官方 · ');
    expect(recorded.selects[0]!.items[2]!.label).toContain('✓');
    expect(recorded.selects[0]!.items[2]!.desc).toContain('https://api.anthropic.com');
    expect(recorded.selects[0]!.items[3]!.label).toContain('官方 · ');
    expect(recorded.selects[0]!.items[3]!.label).not.toContain('✓');
  });

  it('currentProvider 官方桶在册 → 预选 official: 前缀形', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter, { currentProvider: 'openai' });
    await runSetupWizard(deps);
    expect(recorded.selects[0]?.preselect).toBe('official:openai');
  });

  it('currentProvider 为原型链形 id（constructor）且自定义桶无此渠道 → 不预选（修前：下标查出原型链成员——伪预选 custom:constructor）', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter, { currentProvider: 'constructor' });
    await runSetupWizard(deps);
    expect(recorded.selects[0]?.preselect).toBeUndefined();
  });
});

describe('runSetupWizard 官方腿（明文 + 落行 + 探针）', () => {
  it('全走：桶选 → key 明文录入 → confirm 全值行 → 落绑定行 + 探针跳过注记（probe 缺席）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:openai'],
      text: ['sk-openai-new'],
      confirm: [true],
    });
    const { deps, log } = makeDeps(prompter, { probe: undefined });
    await runSetupWizard(deps);
    // 录入请求零掩码位（v1 sensitive 字段已删——全明文相）；confirm 回执完整值行
    expect(recorded.texts[0]?.preview).toBeUndefined();
    const confirmLines = recorded.confirms[0]?.lines?.join('\n') ?? '';
    expect(confirmLines).toContain('key：sk-openai-new');
    expect(recorded.confirms[0]?.lines?.join('\n')).toContain('sk-openai-new');
    expect(log.savedBindings).toEqual([{ providerId: 'openai', apiKey: 'sk-openai-new' }]);
    const outro = recorded.outros.at(-1)!;
    expect(outro.lines.join('\n')).toContain('已录入凭证 host/openai');
    expect(outro.lines.join('\n')).toContain('未验证');
  });

  it('重入默认值：当前值完整呈预览（全明文——非掩码形）+ 空录入沿用原值', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic'],
      text: [''],
      confirm: [true],
    });
    const { deps, log } = makeDeps(prompter, {
      currentApiKeyOf: (providerId) => (providerId === 'anthropic' ? 'sk-old-value-9999' : undefined),
    });
    await runSetupWizard(deps);
    // 全明文锁：预览即全值（v1 头4尾4掩码断言翻档）
    expect(recorded.texts[0]?.preview).toBe('sk-old-value-9999');
    expect(log.savedBindings).toEqual([{ providerId: 'anthropic', apiKey: 'sk-old-value-9999' }]);
    // 「与已保存的值相同——不改动」判据随 providerId 走（confirm 附呈行——非 title）
    expect(recorded.confirms[0]?.lines?.join('\n')).toContain('不改动');
  });

  it('换渠道改选后空录入：不沿用他家 key（无 preview）+ required 空提交重问带 error（R194 翻「未配置」outro 锁——修前红：空录入直出 outro 未配置）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic'],
      text: ['', WIZARD_BACK], // 空提交一次 → 重问 → esc 回分桶
    });
    const { deps, log } = makeDeps(prompter, {
      currentApiKeyOf: (providerId) => (providerId === 'openai' ? 'sk-openai-old-value' : undefined),
    });
    await runSetupWizard(deps);
    expect(recorded.texts[0]?.preview).toBeUndefined();
    expect(recorded.texts[0]?.required).toBe(true);
    expect(recorded.texts[0]?.placeholder).toBe('粘贴或输入 API key');
    expect(recorded.texts).toHaveLength(2); // 留框重问（修前红：1 次 + outro 未配置）
    expect(recorded.texts[1]?.error).toBe('API key 不能为空');
    expect(recorded.outros.map((o) => o.title)).not.toContain('未配置');
    expect(log.savedBindings).toEqual([]);
  });

  it('env 遮蔽预警：confirm 拒 → 中止零保存；允 → 照常落行', async () => {
    const rejected = makePrompter({ select: ['official:anthropic'], confirm: [false] });
    const depsR = makeDeps(rejected.prompter, { envShadowed: () => true });
    await runSetupWizard(depsR.deps);
    expect(rejected.recorded.confirms[0]?.title).toContain('不会生效');
    expect(depsR.log.savedBindings).toEqual([]);

    const allowed = makePrompter({ select: ['official:anthropic'], confirm: [true, true], text: ['sk-shadowed'] });
    const depsA = makeDeps(allowed.prompter, { envShadowed: () => true });
    await runSetupWizard(depsA.deps);
    expect(depsA.log.savedBindings).toEqual([{ providerId: 'anthropic', apiKey: 'sk-shadowed' }]);
  });

  it('Esc 取消选择步 / 录入步 / confirm 拒 / 空录入无当前值 → 各中止零保存', async () => {
    const cases: ScriptedAnswers[] = [
      { select: [undefined] },
      { select: ['official:anthropic'], text: [undefined] },
      { select: ['official:anthropic'], text: ['sk-v'], confirm: [false] },
      { select: ['official:anthropic'], text: ['  '] },
    ];
    for (const script of cases) {
      const { prompter } = makePrompter(script);
      const { deps, log } = makeDeps(prompter);
      await runSetupWizard(deps);
      expect(log.savedBindings).toEqual([]);
    }
  });

  it('saveBinding 失败 → 回录入相携 error + 已录值可重试、不进探针直至成功（R194 翻「保存失败」outro 锁；修前红：直出 outro 保存失败）', async () => {
    // 首败后重试成功：两次 saveBinding 调用——第一次 ok:false，第二次 ok:true
    let saves = 0;
    const savedOk: { providerId: string; apiKey: string }[] = [];
    const retry = makePrompter({
      select: ['official:anthropic'],
      text: ['sk-v', 'sk-v2'],
      confirm: [true, true, false], // 保存允 → 失败回录入 → 改值再允 → 探针拒
    });
    const depsR = makeDeps(retry.prompter, {
      saveBinding: (providerId, apiKey) => {
        if (saves++ === 0) return { ok: false, text: 'PERSIST_SECRET_UNREADABLE：密钥腐坏' };
        savedOk.push({ providerId, apiKey });
        return { ok: true, text: 'ok' };
      },
    });
    await runSetupWizard(depsR.deps);
    expect(retry.recorded.texts).toHaveLength(2); // 回录入相重问（修前红：1 次 + outro）
    expect(retry.recorded.texts[1]?.error).toContain('PERSIST_SECRET_UNREADABLE');
    expect(retry.recorded.texts[1]?.value).toBe('sk-v'); // 保留 buffer
    expect(retry.recorded.texts[1]?.placeholder).toBe('粘贴或输入 API key');
    expect(savedOk).toEqual([{ providerId: 'anthropic', apiKey: 'sk-v2' }]); // 重试成功落新值
    expect(retry.recorded.outros.at(-1)?.title).toContain('已配置'); // 成功态 outro
    expect(retry.recorded.outros.at(-1)?.tone).toBe('success');

    // 同步抛同律：不上杀流程，错因入 error 重问；用户 esc 回分桶 → 中止零保存
    const thrown = makePrompter({
      select: ['official:anthropic', undefined],
      text: ['sk-v', WIZARD_BACK],
      confirm: [true],
    });
    const depsT = makeDeps(thrown.prompter, {
      saveBinding: () => {
        throw new Error('SqliteError: database is locked');
      },
    });
    await runSetupWizard(depsT.deps); // 修前红形：同步抛不上杀流程
    expect(thrown.recorded.texts[1]?.error).toContain('database is locked');
    expect(depsT.log.probeCalls).toEqual([]); // 未成功不进探针
  });

  it('探针三结局：允+过（回执验证通过）/ 允+败（保存不阻断）/ 拒（跳过零调用）', async () => {
    const okCase = makePrompter({ select: ['official:anthropic'], text: ['sk-ok'], confirm: [true, true] });
    const depsOk = makeDeps(okCase.prompter);
    await runSetupWizard(depsOk.deps);
    expect(depsOk.log.probeCalls).toEqual([['anthropic', 'sk-ok']]);
    expect(okCase.recorded.outros.at(-1)?.lines.join('\n')).toContain('验证通过');

    const badCase = makePrompter({ select: ['official:anthropic'], text: ['sk-bad'], confirm: [true, true] });
    const depsBad = makeDeps(badCase.prompter, {
      probe: () => Promise.resolve({ ok: false, detail: '[401] invalid' }),
    });
    await runSetupWizard(depsBad.deps);
    expect(badCase.recorded.outros.at(-1)?.lines.join('\n')).toContain('401');

    const skipCase = makePrompter({ select: ['official:anthropic'], text: ['sk-v'], confirm: [true, false] });
    const depsSkip = makeDeps(skipCase.prompter);
    await runSetupWizard(depsSkip.deps);
    expect(depsSkip.log.probeCalls).toEqual([]);
    expect(skipCase.recorded.outros.at(-1)?.lines.join('\n')).toContain('已跳过');
  });
});

describe('runSetupWizard 自定义渠道新建腿', () => {
  /** 新建腿脚本速构（R195：form 表单 + 拉取路默认全选 gw-a） */
  const NEW_SCRIPT = {
    select: ['__new_custom__', '__models_fetch__', 'gw-a'],
    form: [formAnswer()],
    multiselect: [['gw-a'] as readonly string[]],
    confirm: [false /** headers 拒 */, true /** 保存允 */, false /** 切模型拒 */],
  };

  it('全流程：表单 + 模型清单步 → 写序落库（凭证行先、settings 后）→ 活注册 → 切模型拒', async () => {
    const { prompter, recorded } = makePrompter(NEW_SCRIPT);
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    // 拉取请求（拉取步供数）
    expect(log.fetched).toEqual([
      { baseUrl: 'https://gw.test/v1', protocol: 'openai-completions', apiKey: 'sk-gw-key' },
    ]);
    // multiselect 收拉取清单
    expect(recorded.multiselects[0]?.items.map((item) => item.id)).toEqual(['gw-a', 'gw-b']);
    // confirm 全值回执（全明文）
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n')).toContain('sk-gw-key');
    expect(saveConfirm.lines?.join('\n')).toContain('https://gw.test/v1');
    expect(saveConfirm.lines?.join('\n')).toContain('gw-a');
    // 写序铁律：凭证行先、settings 后（数组序即调用序）
    expect(log.savedBindings.map((b) => b.providerId)).toEqual(['my-relay']);
    expect(log.savedChannels.map((c) => c.id)).toEqual(['my-relay']);
    expect(log.savedChannels[0]?.def).toEqual({
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['gw-a'],
    });
    // 活注册（两写皆成后）+ 切模型拒零调用
    expect(log.registered.map((r) => r.id)).toEqual(['my-relay']);
    expect(log.switched).toEqual([]);
    expect(recorded.outros.at(-1)?.lines.join('\n')).toContain('立即生效');
  });

  it('切模型允：select 模型 → switchModel 全形', async () => {
    const { prompter } = makePrompter({
      ...NEW_SCRIPT,
      confirm: [false, true, true /** 切模型允 */],
      select: ['__new_custom__', '__models_fetch__', 'gw-b'],
      multiselect: [['gw-b'] as readonly string[]],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.switched).toEqual(['my-relay/gw-b']);
  });

  it('拉取失败 → 手填兜底（失败原因入手填提示）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer({ protocol: 'anthropic-messages', baseUrl: 'https://gw.test', apiKey: 'sk-k' })],
      text: ['hand-a, hand-b ,'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'failed', message: '端点应答 401' } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    // 手填解析：逗号分隔 trim + 空段过滤
    expect(log.savedChannels[0]?.def.models).toEqual(['hand-a', 'hand-b']);
    expect(recorded.multiselects).toEqual([]); // 拉取失败不进 multiselect
  });

  it('手填直路（不经拉取）', async () => {
    const { prompter } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ protocol: 'anthropic-messages', baseUrl: 'https://gw.test', apiKey: 'sk-k' })],
      text: ['m1,m2'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.fetched).toEqual([]);
    expect(log.savedChannels[0]?.def.protocol).toBe('anthropic-messages');
  });

  it('headers 允 + 解析（"K: V, K2: V2" 形）', async () => {
    const { prompter } = makePrompter({
      ...NEW_SCRIPT,
      confirm: [true, true, false],
      text: ['X-Upstream: beta, X-Region: eu'],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.headers).toEqual({ 'X-Upstream': 'beta', 'X-Region': 'eu' });
  });

  it("headers 键名 '__proto__'：保留为自有键不静默丢键（修前：out['__proto__'] = 'v' 为原型 setter 静默 no-op）", async () => {
    const { prompter } = makePrompter({
      ...NEW_SCRIPT,
      confirm: [true, true, false],
      text: ['__proto__: val, X-Keep: ok'],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    const headers = log.savedChannels[0]?.def.headers as Record<string, string>;
    expect(Object.hasOwn(headers, '__proto__')).toBe(true);
    expect(headers['__proto__']).toBe('val');
    expect(headers['X-Keep']).toBe('ok');
  });

  it('渠道 id 三坏形 → 表单内 error 重问同一表单（R195 翻「重问当前步」锁——坏形不退出整向导；其余已录值带回，二次好形通过）', async () => {
    for (const [badId, expectWord] of [
      ['My_Relay', '格式不对'],
      ['anthropic', '重名'],
      ['existing-gw', '已存在'],
    ] as const) {
      const { prompter, recorded } = makePrompter({
        // 选新建 → id 坏形一次（表单重问）→ 好形 → 手填清单 → headers 拒 → 保存拒
        select: ['__new_custom__', '__models_manual__'],
        form: [formAnswer({ id: badId }), formAnswer()],
        text: ['g1'],
        confirm: [false, false],
      });
      const { deps, log } = makeDeps(prompter, {
        customChannels: { 'existing-gw': { protocol: 'openai-completions', baseUrl: 'https://x.test', models: [] } },
      });
      await runSetupWizard(deps);
      // 坏形重问证据：form 两次 + 第二次 errors.id 点名错因 + 已录值带回
      expect(recorded.forms).toHaveLength(2);
      expect(recorded.forms[1]?.errors?.id ?? '').toContain(expectWord);
      expect(recorded.forms[1]?.values?.baseUrl).toBe('https://gw.test/v1'); // 不弃整场
      expect(recorded.texts.some((t) => t.title === '渠道 id')).toBe(false); // 独立 text 请求退役
      expect(log.savedBindings).toEqual([]); // confirm 拒零写
    }
  });

  it('渠道 id 为原型链形（constructor）且自定义桶无此渠道 → 一次通过不重问（修前：下标查出原型链成员——误报「已存在」）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ id: 'constructor', apiKey: 'sk-live' })],
      text: ['g1'],
      confirm: [false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 一次通过不重问
    expect(log.savedBindings).toEqual([]); // confirm 全拒零写
  });

  it('Base URL 坏形（非 http(s) 开头）→ 表单内 error 重问同一表单（R195 翻「重问当前步」锁——errors.baseUrl 点名 http(s)，二次好形通过）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ baseUrl: 'ftp://gw.test' }), formAnswer()],
      text: ['g1'],
      confirm: [false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(2); // 坏形重问不退出
    expect(recorded.forms[1]?.errors?.baseUrl ?? '').toContain('http');
    expect(recorded.forms[1]?.values?.id).toBe('my-relay'); // 已录值带回
    expect(log.savedBindings).toEqual([]); // confirm 全拒零写
  });

  it('半应用：凭证行成、settings 败 → 诚实呈补齐路径且不活注册', async () => {
    const { prompter, recorded } = makePrompter(NEW_SCRIPT);
    const { deps, log } = makeDeps(prompter, {
      saveCustomChannel: () => ({ ok: false, text: 'settings.json 写入被拒' }),
    });
    await runSetupWizard(deps);
    expect(log.savedBindings).toHaveLength(1); // 凭证行已写（写序第一步）
    expect(log.registered).toEqual([]); // 不活注册
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toContain('部分完成');
    // #24 翻档：指路改可达形——渠道未落库、重入清单无此条，「编辑配置」指路退役
    expect(outro.lines.join('\n')).toContain('重新配置');
  });

  it('保存 confirm 拒 → 中止零写（headers 问已在拒前——confirm 序：headers 拒?/保存允?）', async () => {
    const { prompter } = makePrompter({ ...NEW_SCRIPT, confirm: [false, false] });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.savedBindings).toEqual([]);
    expect(log.savedChannels).toEqual([]);
    expect(log.registered).toEqual([]);
  });

  it('活注册抛（并发换代窗防御）→ 配置已持久注记（重启生效）不杀流程', async () => {
    const { prompter, recorded } = makePrompter(NEW_SCRIPT);
    const { deps } = makeDeps(prompter, {
      registerCustomProvider: () => {
        throw new Error('runtime 已换代');
      },
    });
    await runSetupWizard(deps);
    expect(recorded.outros.at(-1)?.lines.join('\n')).toContain('重启后生效');
  });
});

describe('runSetupWizard 既有自定义渠道（编辑重入 / 删除）', () => {
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };

  it('编辑重入：form 携当前值（协议 / baseUrl / key / 名称回填；id 字段不在表单——固定不可改）+ 手填步预览现清单', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()], // 当前值原样回表单（R195：空字段 = 清空，沿用语义由回填承载）/ 手填换新清单
      text: ['new-a'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      currentApiKeyOf: (providerId) => (providerId === 'my-gw' ? 'sk-gw-current' : undefined),
    });
    await runSetupWizard(deps);
    // 重入默认值锁：表单 values 回填全值 / id 字段省略 / 手填预览现清单
    expect(recorded.forms[0]?.values).toEqual(editAnswer());
    expect(recorded.forms[0]?.fields.map((f) => f.id)).toEqual([
      'protocol',
      'baseUrl',
      'apiKey',
      'modelsSource',
      'name',
      'contextWindow',
      'maxTokens',
    ]);
    expect(recorded.forms[0]?.title).toContain('my-gw');
    expect(recorded.texts[0]?.preview).toBe('old-a, old-b'); // 手填步预览现清单
    // 沿用当前值（baseUrl/key 空录入）+ 清单换新 + 更新 confirm 题
    expect(log.savedChannels[0]?.def).toEqual({
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['new-a'],
    });
    expect(recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))).toBeDefined();
    expect(log.registered).toHaveLength(1); // 编辑路同活注册（重注册 upsert）
  });

  it('手填空录入沿用现有清单（preview「在场空录入 = 沿用」语义同律）', async () => {
    const { prompter } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()], // 表单当前值回填 = 沿用
      text: [''],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      currentApiKeyOf: (providerId) => (providerId === 'my-gw' ? 'sk-gw-current' : undefined),
    });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.models).toEqual(['old-a', 'old-b']);
  });

  it('pi-8 批透传律：编辑保存透传 compat/采样参三键（防「向导编辑保存即静默清除手编键」——R-3 name 丢键先例 bug 族）', async () => {
    // 修前红主证：draft 构造只透传 name/headers——三键手编值在编辑保存后静默消失
    const existing: CustomProviderDef = {
      ...EXISTING,
      compat: { supportsStore: true, thinkingFormat: 'zai' },
      samplingParams: { top_p: 0.9 },
      samplingParamsByThinkingLevel: { off: { top_k: 5 } },
    };
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()], // 表单回填当前值（R195）——保存后透传手编键
      text: ['new-a'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(deps);
    expect(recorded.forms[0]?.values?.baseUrl).toBe('https://gw.test/v1');
    expect(log.savedChannels[0]?.def.compat).toEqual({ supportsStore: true, thinkingFormat: 'zai' });
    expect(log.savedChannels[0]?.def.samplingParams).toEqual({ top_p: 0.9 });
    expect(log.savedChannels[0]?.def.samplingParamsByThinkingLevel).toEqual({ off: { top_k: 5 } });
    // 活注册腿同透传（confirmAndSaveCustom 直接消费 draft.def——单点透传全链同面）
    expect(log.registered[0]?.def.samplingParams).toEqual({ top_p: 0.9 });
  });

  it('pi-4 批透传律：编辑保存透传 reasoning/thinkingBudgets 两键（同 pi-8 透传族——防向导编辑静默清除手编键）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      reasoning: true,
      thinkingBudgets: { low: 4096, high: 16384 },
    };
    const { prompter } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: ['new-a'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.reasoning).toBe(true);
    expect(log.savedChannels[0]?.def.thinkingBudgets).toEqual({ low: 4096, high: 16384 });
    // 活注册腿同透传（draft.def 单点——两腿同面）
    expect(log.registered[0]?.def.reasoning).toBe(true);
  });

  it('批 C·①/输出上限批透传律：编辑保存透传 contextWindow/contextWindowByModel/maxTokens/maxTokensByModel（2026-12-10 模型解析指路与清单发现批回归锁——覆盖表是 form 相外的手编键，防 R-3 丢键族复发）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      contextWindow: 131072,
      contextWindowByModel: { 'old-a': 65536 },
      maxTokens: 16384,
      maxTokensByModel: { 'old-b': 8192 },
    };
    const { prompter } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      // 渠道级两键是表单字段（回填现值）；覆盖表两键无采集位——纯透传位
      form: [editAnswer({ contextWindow: '131072', maxTokens: '16384' })],
      text: ['old-a,old-b'], // 清单保持不变——覆盖表按终版清单修剪零动
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(deps);
    const def = log.savedChannels[0]?.def!;
    expect(def.contextWindow).toBe(131072);
    expect(def.contextWindowByModel).toEqual({ 'old-a': 65536 });
    expect(def.maxTokens).toBe(16384);
    expect(def.maxTokensByModel).toEqual({ 'old-b': 8192 });
    // 活注册腿同透传（draft.def 单点——两腿同面）
    expect(log.registered[0]?.def.contextWindowByModel).toEqual({ 'old-a': 65536 });
    expect(log.registered[0]?.def.maxTokensByModel).toEqual({ 'old-b': 8192 });
  });

  it('删除：confirm 缺省否 + 拒 → 零删；允 → 写序（凭证行先、settings 后）', async () => {
    // 拒路
    const rejected = makePrompter({ select: ['custom:my-gw', '__entry_delete__'], confirm: [false] });
    const depsR = makeDeps(rejected.prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(depsR.deps);
    expect(depsR.log.removedBindings).toEqual([]);
    expect(rejected.recorded.confirms[0]?.defaultYes).toBe(false); // 破坏性缺省否

    // 允路
    const allowed = makePrompter({ select: ['custom:my-gw', '__entry_delete__'], confirm: [true] });
    const depsA = makeDeps(allowed.prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(depsA.deps);
    expect(depsA.log.removedBindings).toEqual(['my-gw']);
    expect(depsA.log.removedChannels).toEqual(['my-gw']);
  });
});

describe('删除腿三联动与回执诚实化（R-1 评审修复役——修前红族）', () => {
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };

  it('三联动：凭证行 → settings → 运行时除名同序 + outro 点名「当场生效」（修前红：删除只两写、运行时仍注册）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__'],
      confirm: [true],
    });
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(deps);
    // 三步同序：凭证行 → settings → 运行时除名（数组序即调用序）
    expect(log.removedBindings).toEqual(['my-gw']);
    expect(log.removedChannels).toEqual(['my-gw']);
    expect(log.unregistered).toEqual(['my-gw']);
    // outro 诚实呈报：当场生效（与保存腿活注册对称的「当场失效」）
    const outro = recorded.outros.at(-1)!;
    expect(outro.lines.join('\n')).toContain('立即生效');
  });

  it('模型复位回执：当前模型停在被删渠道 → unregister 回执 modelReset 透传 outro 点名（修前红：无复位呈报）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__'],
      confirm: [true],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      unregisterCustomProvider: (id) => {
        // 装配位组合形：当前模型停在被删渠道 → 复位运行时目录首条并回执点名
        return { modelReset: id === 'my-gw' ? 'anthropic/claude-sonnet-5' : undefined };
      },
    });
    await runSetupWizard(deps);
    const outro = recorded.outros.at(-1)!;
    expect(outro.lines.join('\n')).toContain('anthropic/claude-sonnet-5');
    expect(outro.lines.join('\n')).toContain('复位');
  });

  it('半应用诚实呈报：凭证行缺席（ok:false 透传）→ outro 呈未完全成功（修前红：恒「已删除」不查 ok 位）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__'],
      confirm: [true],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      // 装配位折档缺席形（如 CREDENTIALS_NOT_FOUND 未折）——流程侧如实呈半应用
      removeBinding: () => ({
        ok: false,
        text: 'CREDENTIALS_NOT_FOUND：凭证 my-gw 不在 global 域——运行 /credentials list 查看全部凭证。',
      }),
    });
    await runSetupWizard(deps);
    expect(log.removedChannels).toEqual(['my-gw']); // settings 照删（第二步不被首败拦）
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).not.toBe('已删除'); // 不再恒成功
    expect(outro.lines.join('\n')).toContain('CREDENTIALS_NOT_FOUND'); // 失败原因在场
  });

  it('半应用诚实呈报：settings 写败 → outro 呈未完全成功 + 补齐路径（修前红：恒「已删除」）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__'],
      confirm: [true],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      removeCustomChannel: () => ({ ok: false, text: 'settings.json 写入被拒' }),
    });
    await runSetupWizard(deps);
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).not.toBe('已删除');
    expect(outro.lines.join('\n')).toContain('写入被拒');
  });

  it('编辑重入撞内置保留字（清单陈化窗防御）→ 表单前复验诚实收场 + 指路手编（修前红：existing 直取零校验）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:anthropic', '__entry_edit__'],
    });
    const { deps, log } = makeDeps(prompter, {
      // 分桶判据已排除撞名条入自定义桶——本测锁「清单陈化窗」纵深（开向导后
      // settings 被外改的防御位）：撞内置 id 的 existing 条进表单前复验拒入
      customChannels: { anthropic: EXISTING },
    });
    await runSetupWizard(deps);
    expect(log.savedBindings).toEqual([]); // 零写
    const outro = recorded.outros.at(-1)!;
    expect(outro.lines.join('\n')).toContain('内置渠道重名');
    expect(outro.lines.join('\n')).toContain('settings.json'); // 指路手编清除
  });

  it('活注册拒注回执（R-1 执法单源消费位）→ 注册注记「注册被拒」+ 换 id 指路（修前红：void 回执无消费恒「已注册」）', async () => {
    // 新建腿全走脚本（headers 拒 / 保存允 / 切模型拒——与新建 describe 的
    // NEW_SCRIPT 同形，本 describe 局部复制）。#1 后拒注不问切模型——第三答
    // 不再被消费（冗余位保留无害）
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      registerCustomProvider: (id) => ({ ok: false, reason: `渠道 id「${id}」已被内置渠道或其他渠道占用` }),
    });
    await runSetupWizard(deps);
    expect(log.savedChannels).toHaveLength(1); // 两写已成（配置已持久）
    const outro = recorded.outros.at(-1)!;
    expect(outro.lines.join('\n')).toContain('注册被拒');
    expect(outro.lines.join('\n')).toContain('已被'); // 拒注原因在场
  });
});

/* ---------------- R-3 体验批（busy/重问/同锚 ✓/探针/指路/标记/容忍/清除/name 透传） ---------------- */

describe('R-3 体验批（busy 可选法 + 坏形重问 + ✓ 判据同锚 + 可选探针 + 指路 + （当前）标记 + 全角容忍 + headers 清除 + name 透传）', () => {
  /** 带 busy 记录的假件（busy 调用/清除账面——showBusy 消费断言位） */
  function makeBusyPrompter(script: ScriptedAnswers): {
    prompter: WizardPrompter;
    busyLog: { label: string; cleared: boolean }[];
    recorded: ReturnType<typeof makePrompter>['recorded'];
  } {
    const base = makePrompter(script);
    const busyLog: { label: string; cleared: boolean }[] = [];
    const prompter: WizardPrompter = {
      ...base.prompter,
      busy(label: string): () => void {
        const entry = { label, cleared: false };
        busyLog.push(entry);
        return () => {
          entry.cleared = true;
        };
      },
    };
    return { prompter, busyLog, recorded: base.recorded };
  }

  it('busy 消费：拉取步呈现忙行 + finally 恒清（异常路径也清——D6 裁决）', async () => {
    // 异常形：fetchModels 抛——busy 清除必须仍发生（finally 面）
    const { prompter, busyLog } = makeBusyPrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer()],
      confirm: [],
    });
    const { deps } = makeDeps(prompter, {
      fetchModels: () => Promise.reject(new Error('网络腿炸')),
    });
    // 流程件不捕 fetchModels 异常（safeCall 只包写腿）——向上抛出前 finally 已清
    await expect(runSetupWizard(deps)).rejects.toThrow('网络腿炸');
    expect(busyLog.length).toBe(1); // 拉取步恰一次忙行
    expect(busyLog[0]?.label).toContain('拉取');
    expect(busyLog[0]?.cleared).toBe(true); // 异常路径 finally 恒清（D6）
  });

  it('busy 可选法缺席 = no-op（假 prompter 无 busy 不炸——07 §4.1 ob-3 定形注 R-3 裁决）', async () => {
    // makePrompter 假件不带 busy——NEW_SCRIPT 全流程直跑（拉取步 showBusy 无炸）
    const { prompter } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.savedChannels).toHaveLength(1); // 全流程走通零炸
  });

  it('✓ 判据同锚：credentialReadyOf 注入回 true 而 currentApiKeyOf undefined → 官方桶仍标 ✓（env 供血渠道诚实呈已配置）', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] }); // 首问取消即出
    const { deps } = makeDeps(prompter, {
      currentApiKeyOf: () => undefined, // 绑定性判据下不 configured
      credentialReadyOf: (providerId) => providerId === 'anthropic', // env 供血同锚判据
    });
    await runSetupWizard(deps);
    const bucketSelect = recorded.selects[0]!;
    const anthropicItem = bucketSelect.items.find((item) => item.id === 'official:anthropic');
    expect(anthropicItem?.label).toContain('✓'); // 同锚判据生效（修前：currentApiKeyOf undefined 不标）
    const otherItem = bucketSelect.items.find((item) => item.id === 'official:openai');
    expect(otherItem?.label).not.toContain('✓');
  });

  it('（当前）标记 + 自定义桶预选：currentProvider 命中自定义渠道 → label 标（当前）+ preselect 落自定义桶项', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': { protocol: 'openai-completions', baseUrl: 'https://x.test/v1', models: ['m1'] } },
      currentProvider: 'my-gw',
    });
    await runSetupWizard(deps);
    const bucketSelect = recorded.selects[0]!;
    expect(bucketSelect.preselect).toBe('custom:my-gw'); // 修前：仅官方桶命中才预选（custom 桶永落首项）
    expect(bucketSelect.items.find((item) => item.id === 'custom:my-gw')?.label).toContain('（当前）');
  });

  it('手填全角逗号容忍 + Set 去重保序（R-3——中文输入法高频形）', async () => {
    const { prompter } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['a，b, a, c，b'],
      confirm: [false, true, false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.models).toEqual(['a', 'b', 'c']); // 全角分 + 去重保序
  });

  it('headers：编辑腿空录入 = 清除（confirm 回执「已清除」行）+ confirm 答否 = 不动（保留原值）', async () => {
    const EXISTING_HEADERS: CustomProviderDef = {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['m1'],
      headers: { 'X-Upstream': 'beta', 'X-Region': 'eu' },
    };
    // 清除路：headers 问允 + 空录入
    const cleared = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: ['', ''], // 手填清单空 = 沿用 / headers 空录入 = 清除
      confirm: [true, true, false, false],
    });
    const depsC = makeDeps(cleared.prompter, {
      customChannels: { 'my-gw': EXISTING_HEADERS },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(depsC.deps);
    expect(depsC.log.savedChannels[0]?.def.headers).toBeUndefined(); // 清除落库
    expect(
      cleared.recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))?.lines?.join('\n') ?? '',
    ).toContain('清除（原 2 条）'); // 回执诚实呈
    // 不动路：headers 问答否 → 原值保留
    const kept = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: [''],
      confirm: [false, true, false, false],
    });
    const depsK = makeDeps(kept.prompter, {
      customChannels: { 'my-gw': EXISTING_HEADERS },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(depsK.deps);
    expect(depsK.log.savedChannels[0]?.def.headers).toEqual({ 'X-Upstream': 'beta', 'X-Region': 'eu' });
  });

  it('name 编辑重入透传（修前红：draft 构造丢 existing.def.name——保存后展示名回落 id）', async () => {
    const EXISTING_NAMED: CustomProviderDef = {
      name: '我的中转站',
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['m1'],
    };
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer({ apiKey: 'sk-current', name: '我的中转站' })], // 表单回填当前名称（R195）
      text: [''],
      confirm: [false, true, false, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING_NAMED },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(deps);
    expect(recorded.forms[0]?.values?.name).toBe('我的中转站'); // 重入回填
    expect(log.savedChannels[0]?.def.name).toBe('我的中转站'); // 修前红：name 丢失
    // confirm 回执「名称」行在场（全值回执诚实面）
    expect(recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))?.lines?.join('\n') ?? '').toContain(
      '我的中转站',
    );
  });

  it('保存后可选探针：问句允 → probe 调用 + 回执行（拒绝注册渠道不问——无可探目标）', async () => {
    // 允路：探针问句在切模型问句后（confirm 序：headers 拒/保存允/切模型拒/探针允）
    const probed = makeBusyPrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false, true],
    });
    const depsP = makeDeps(probed.prompter, {
      // 默认 probe 桩即 {ok:true, detail:'应答正常'} 且记 probeCalls——
      // 勿覆写成不记 log 的裸桩（本锁首版即栽在此：probeCalls 恒空）
      probeModelOf: (providerId) => `${providerId}/gw-a`,
    });
    await runSetupWizard(depsP.deps);
    expect(depsP.log.probeCalls).toContainEqual(['my-relay', 'sk-gw-key']); // R-3 自定义腿探针调用
    expect(probed.recorded.outros.at(-1)?.lines.join('\n')).toContain('连通验证：通过'); // 回执行（U4 话术：探针→验证，随真态翻档）
  });

  it('切模型答否指路 ctrl+x m（R-3——不当场切也要知道怎么切；N4：ctrl+p 已让位列表导航，指路改新键）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.switched).toEqual([]); // 答否未切
    expect(recorded.outros.at(-1)?.lines.join('\n')).toContain('ctrl+x m'); // 指路行在场（修前：静默）
    expect(recorded.outros.at(-1)?.lines.join('\n')).not.toContain('ctrl+p'); // 旧键退役
  });
});

/* ---------------- 评审修复役 Lane A 批（#1/#4/#5/#9/#15/#16/#24/#27/#28/#29/#31 + 纯锁 #7/#8/#10） ---------------- */

describe('评审修复役 Lane A：门与 ✓ 同锚（#1/#15）', () => {
  it('#1 拒注不问切模型：registrationOk=false 且 models 非空 → 无「立即切换」题且 switchModel 零调用（修前红：切模型门只看 models 非空——「注册被拒」+「已切换模型」自相矛盾回执）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false /** headers 拒 */, true /** 保存允 */, true /** 切模型位（修后不消费） */],
    });
    const { deps, log } = makeDeps(prompter, {
      registerCustomProvider: (id) => ({ ok: false, reason: `渠道 id「${id}」已被占用` }),
    });
    await runSetupWizard(deps);
    expect(recorded.confirms.some((c) => c.title.includes('立即切换'))).toBe(false);
    expect(log.switched).toEqual([]);
    expect(recorded.outros.at(-1)?.lines.join('\n')).not.toContain('已切换'); // 拒注回执不再并存切换行
  });

  it('#15 自定义桶 ✓ 同锚：credentialReadyOf 真 → custom: 条目 label 含 ✓、假 → 无（修前红：自定义桶恒无标记——与官方桶判据呈现不一致）', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter, {
      customChannels: {
        'my-gw': { protocol: 'openai-completions', baseUrl: 'https://x.test/v1', models: ['m1'] },
        'other-gw': { protocol: 'anthropic-messages', baseUrl: 'https://y.test', models: [] },
      },
      credentialReadyOf: (providerId) => providerId === 'my-gw',
    });
    await runSetupWizard(deps);
    const items = recorded.selects[0]!.items;
    expect(items.find((item) => item.id === 'custom:my-gw')?.label).toContain('✓');
    expect(items.find((item) => item.id === 'custom:other-gw')?.label).not.toContain('✓');
  });
});

describe('评审修复役 Lane A：headers 面（#4/#5/#9/#27）', () => {
  it('#4/#9 缺席分支：新建无 headers + 空录入 → 问句「添加」语义且保存回执无「清除」行（修前红：「清除（原 0 条）」误导行在场——无从清除）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-k' })],
      text: ['g1', ''],
      confirm: [true /** headers 问允（空录入） */, true /** 保存允 */, false /** 切模型拒 */],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    const headersConfirm = recorded.confirms.find((c) => c.title.includes('请求头'))!;
    expect(headersConfirm.title).toContain('添加'); // 缺席分支「添加」语义
    expect(headersConfirm.lines?.join('\n') ?? '').not.toContain('当前（'); // 无当前 N 条行
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n') ?? '').not.toContain('清除'); // #4 修前红位
    expect(log.savedChannels[0]?.def.headers).toBeUndefined();
  });

  it('#9 在场分支：问句「编辑/清除」语义 + 当前 N 条直呈（纯锁）', async () => {
    const EXISTING_HEADERS: CustomProviderDef = {
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['m1'],
      headers: { 'X-Upstream': 'beta', 'X-Region': 'eu' },
    };
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer({ apiKey: 'sk-current' })],
      text: [''],
      confirm: [false, true, false, false],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING_HEADERS },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(deps);
    const headersConfirm = recorded.confirms.find((c) => c.title.includes('请求头'))!;
    expect(headersConfirm.title).toContain('编辑/清除'); // 在场分支「编辑/清除」语义
    const lines = headersConfirm.lines?.join('\n') ?? '';
    expect(lines).toContain('当前（2 条）'); // 当前 N 条直呈
    expect(lines).toContain('X-Upstream: beta, X-Region: eu');
  });

  it('#5 坏形重问：无冒号录入 → headers 题两次 + 第二次 hint 点名格式（修前红：坏形静默折「保持当前值」直进 confirm 无错因）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-k' })],
      text: ['g1', 'X-Upstream beta', 'X-Upstream: beta'],
      confirm: [true, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    const headersTexts = recorded.texts.filter((t) => t.title.includes('请求头'));
    expect(headersTexts).toHaveLength(2); // 坏形重问当前步（修前：1 次）
    expect(headersTexts[1]?.hint ?? '').toContain('格式'); // 错因点名
    expect(log.savedChannels[0]?.def.headers).toEqual({ 'X-Upstream': 'beta' }); // 二次好形采
  });

  it('#27 全角逗号/全角冒号容忍：恰两条键值不污染（修前红：split 只半角——整串成一条、值被污染/坏形折 undefined 静默）', async () => {
    // 全角逗号：修前 {'X-A': '1，X-B: 2'} 一条值污染
    const comma = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-k' })],
      text: ['g1', 'X-A: 1，X-B: 2'],
      confirm: [true, true, false],
    });
    const depsComma = makeDeps(comma.prompter);
    await runSetupWizard(depsComma.deps);
    expect(depsComma.log.savedChannels[0]?.def.headers).toEqual({ 'X-A': '1', 'X-B': '2' });

    // 全角冒号：修前半角探测不中 → 坏形折 undefined 静默
    const colon = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-k' })],
      text: ['g1', 'X-A：1, X-B: 2'],
      confirm: [true, true, false],
    });
    const depsColon = makeDeps(colon.prompter);
    await runSetupWizard(depsColon.deps);
    expect(depsColon.log.savedChannels[0]?.def.headers).toEqual({ 'X-A': '1', 'X-B': '2' });
  });
});

describe('评审修复役 Lane A：表单录入加固（#28/#29/#31）', () => {
  it('#28 手填清单换行分隔：a\\nb，c → [a,b,c]（修前红：换行入 id 成含内嵌换行的垃圾条——粘贴一行一模型清单不可用）', async () => {
    const { prompter } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-k' })],
      text: ['a\nb，c'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.models).toEqual(['a', 'b', 'c']);
  });

  it('#29 key 含内嵌换行拒：表单内 error 重问（R195 翻「重问当前步」锁）+ errors.apiKey 点名「换行」（修前红：换行 key 直落凭证行——运行时请求头拼装炸英文 TypeError）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: 'sk-a\nsk-b' }), formAnswer({ apiKey: 'sk-ok' })],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(2); // 换行拒重问同一表单（修前：1 次）
    expect(recorded.forms[1]?.errors?.apiKey ?? '').toContain('换行'); // 错因点名
    expect(log.savedBindings[0]?.apiKey).toBe('sk-ok'); // 二次好形采
  });

  it('#31 Base URL 真校验：空宿主（https://）与查询串形（https://?q=1）表单内 error 重问、完整地址过（修前红：^https?:// 前缀正则放行两形；R195 翻 hint 点名为 errors.baseUrl）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [
        formAnswer({ baseUrl: 'https://' }),
        formAnswer({ baseUrl: 'https://?q=1' }),
        formAnswer({ apiKey: 'sk-live' }),
      ],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(3); // 两坏形重问 + 一好形
    expect(recorded.forms[1]?.errors?.baseUrl ?? '').toContain('完整'); // 错因点名
    expect(log.savedChannels[0]?.def.baseUrl).toBe('https://gw.test/v1');
  });
});

describe('评审修复役 Lane A：回执诚实面（#16/#24）', () => {
  it('#16 删除腿别名行提醒：成功 outro 含「别名」与 credentials rm 指路（修前红：别名绑行成孤儿静默——重建同名渠道旧 key 复活）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__'],
      confirm: [true],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.test/v1', models: ['m1'] } },
    });
    await runSetupWizard(deps);
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toBe('已删除');
    expect(outro.lines.join('\n')).toContain('别名');
    expect(outro.lines.join('\n')).toContain('credentials rm');
  });

  it('#24 半应用指路可达：settings 写败 → 「未落库」+「/setup 重新配置」（修前红：指路「重入该渠道（编辑配置）」不可达——渠道未落库重入清单无此条）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true],
    });
    const { deps, log } = makeDeps(prompter, {
      saveCustomChannel: () => ({ ok: false, text: 'settings.json 写入被拒' }),
    });
    await runSetupWizard(deps);
    expect(log.savedBindings).toHaveLength(1); // 凭证行已成（写序第一步）
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toContain('部分完成');
    expect(outro.lines.join('\n')).toContain('未进渠道清单');
    expect(outro.lines.join('\n')).toContain('重新配置');
    expect(outro.lines.join('\n')).not.toContain('编辑配置'); // 不可达指路退役
  });
});

describe('评审修复役 Lane A：补锁面（#7/#8/#10——既有行为零锁位纯锁）', () => {
  it('#7 multiselect preselect = 既有清单 ∩ 拉取结果（gw-x 不在拉取结果被滤出 preselect）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_fetch__'],
      form: [editAnswer()], // 表单回填当前值 = 全沿用
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: {
        'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.test/v1', models: ['gw-a', 'gw-x'] },
      },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(deps);
    expect(recorded.multiselects[0]?.preselect).toEqual(['gw-a']); // 交集滤（gw-x 出局）
  });

  it('#8 ①currentProvider 命中官方桶 → label（当前）②不在任何桶（如已删渠道 id）→ preselect 缺席', async () => {
    const current = makePrompter({ select: [undefined] });
    const depsC = makeDeps(current.prompter, { currentProvider: 'anthropic' });
    await runSetupWizard(depsC.deps);
    expect(current.recorded.selects[0]!.items.find((item) => item.id === 'official:anthropic')?.label).toContain(
      '（当前）',
    );

    const ghost = makePrompter({ select: [undefined] });
    const depsG = makeDeps(ghost.prompter, { currentProvider: 'ghost-gone' });
    await runSetupWizard(depsG.deps);
    expect(ghost.recorded.selects[0]?.preselect).toBeUndefined(); // 三元链 undefined 分支
  });

  it('#10 探针门槛 false 分支：①拒注（registrationOk=false）不问 ②probe 注入缺席不问', async () => {
    const rejected = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const depsR = makeDeps(rejected.prompter, {
      registerCustomProvider: (id) => ({ ok: false, reason: `渠道 id「${id}」已被占用` }),
    });
    await runSetupWizard(depsR.deps);
    expect(rejected.recorded.confirms.some((c) => c.title.includes('顺手探'))).toBe(false); // 拒注不问
    expect(depsR.log.probeCalls).toEqual([]);

    const noProbe = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const depsN = makeDeps(noProbe.prompter, { probe: undefined });
    await runSetupWizard(depsN.deps);
    expect(noProbe.recorded.confirms.some((c) => c.title.includes('顺手探'))).toBe(false); // probe 缺席不问
  });
});

describe('模型清单步过滤闸（2026-11-09 模型清单步过滤闸批——07 §8.4 尾注细则批注）', () => {
  /** 洪水清单（37 条 > 闸值 30——聚合端网关全量形）：glm-01..35 + 两干扰条 */
  const FLOOD = [...Array.from({ length: 35 }, (_, i) => `glm-${String(i + 1).padStart(2, '0')}`), 'gpt-x', 'claude-y'];
  const floodDeps = (prompter: WizardPrompter, overrides: Partial<SetupWizardDeps> = {}) =>
    makeDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: FLOOD } satisfies ChannelModelsResult),
      ...overrides,
    });
  /** 新建腿表单应答（R195——原前三 text 折一屏） */
  const SETUP_FORM = [formAnswer()] as const;

  it('> 闸值先入过滤步：大小写不敏感子串过滤 → multiselect 只收匹配', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [...SETUP_FORM],
      text: ['GLM-1'], // 大写录入——大小写不敏感
      multiselect: [['glm-10'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = floodDeps(prompter);
    await runSetupWizard(deps);
    // 过滤步先行（拉取成功 37 > 30）：表单后首 text 问即过滤步
    expect(recorded.texts[0]?.title.includes('先筛后选')).toBe(true);
    expect(recorded.texts[0]?.hint?.includes('空录入 = 全量清单')).toBe(true);
    // multiselect 只收匹配（glm-1 → glm-10..19 十条，glm-01..09 零段不中）
    expect(recorded.multiselects[0]?.items.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `glm-${i + 10}`),
    );
    expect(recorded.multiselects[0]?.title.includes('匹配 10/37')).toBe(true);
    expect(log.savedChannels[0]?.def.models).toEqual(['glm-10']);
  });

  it('空录入 = 全量直进 multiselect（原行为保留——闸只拦不折）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [...SETUP_FORM],
      text: [''],
      multiselect: [['gpt-x'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = floodDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.multiselects).toHaveLength(1); // 空录入不重问——直进
    expect(recorded.multiselects[0]?.items).toHaveLength(37); // 全量清单
    expect(recorded.multiselects[0]?.title.includes('拉到 37 个模型')).toBe(true);
    expect(log.savedChannels[0]?.def.models).toEqual(['gpt-x']);
  });

  it('零匹配不折手填——带因重问过滤步（换词即出）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [...SETUP_FORM],
      text: ['zzz-nope', 'glm-2'],
      multiselect: [['glm-20'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = floodDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.texts).toHaveLength(2); // 零匹配后重问（第 2 问仍是过滤步）
    expect(recorded.texts[1]?.title.includes('先筛后选')).toBe(true);
    expect(recorded.texts[1]?.hint?.includes('「zzz-nope」无匹配')).toBe(true); // 带因
    expect(recorded.multiselects).toHaveLength(1); // 重问不出 multiselect
    expect(recorded.multiselects[0]?.items.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `glm-${i + 20}`),
    );
    expect(log.savedChannels[0]?.def.models).toEqual(['glm-20']);
  });

  it('过滤态全不选 + enter = 回过滤步重筛（不落手填）；重筛零匹配提示语复位', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [...SETUP_FORM],
      text: ['glm-1', 'glm-2'],
      multiselect: [[] as readonly string[], ['glm-20'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = floodDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.multiselects).toHaveLength(2); // 空选回过滤步后再进
    expect(recorded.texts).toHaveLength(2); // 第 2 问 = 重筛过滤步
    expect(recorded.texts[1]?.title.includes('先筛后选')).toBe(true);
    expect(recorded.texts[1]?.hint?.includes('空录入 = 全量清单')).toBe(true); // 复位（非零匹配带因形）
    expect(recorded.multiselects[1]?.items.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `glm-${i + 20}`),
    );
    expect(log.savedChannels[0]?.def.models).toEqual(['glm-20']);
  });

  it('≤ 闸值零变化：不过滤步直进 multiselect（32 之 2 条原路）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [...SETUP_FORM],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter); // 缺省 fetch = gw-a/gw-b（2 条）
    await runSetupWizard(deps);
    expect(recorded.texts.every((t) => !t.title.includes('先筛后选'))).toBe(true); // 无过滤步
    expect(recorded.multiselects).toHaveLength(1);
    expect(recorded.multiselects[0]?.title).toBe('拉到 2 个模型——勾选要用的');
    expect(log.savedChannels[0]?.def.models).toEqual(['gw-a']);
  });

  it('未过滤态全不选 + enter = 改手填（手填语义不变——闸只拦过滤态）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [...SETUP_FORM],
      text: ['hand-a, hand-b'],
      multiselect: [[] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter); // 2 条 ≤ 闸值 = 未过滤态
    await runSetupWizard(deps);
    expect(recorded.texts.at(-1)?.title.includes('模型 id')).toBe(true); // 落手填
    expect(log.savedChannels[0]?.def.models).toEqual(['hand-a', 'hand-b']);
  });

  it('preselect 判据随过滤视图收窄：既有清单 ∩ 过滤结果（视图外既有条目出局）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_fetch__'],
      form: [editAnswer()], // 表单回填当前值 = 全沿用
      text: ['glm-1'], // 过滤关键字
      multiselect: [['glm-10'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps } = floodDeps(prompter, {
      customChannels: {
        'my-gw': { protocol: 'openai-completions', baseUrl: 'https://gw.test/v1', models: ['glm-10', 'gw-x'] },
      },
      currentApiKeyOf: () => 'sk-current',
    });
    await runSetupWizard(deps);
    expect(recorded.multiselects[0]?.items.map((item) => item.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `glm-${i + 10}`),
    );
    expect(recorded.multiselects[0]?.preselect).toEqual(['glm-10']); // gw-x 不在过滤视图——出局（#7 交集律随视图收窄）
  });
});

/* ---------------- R193 逐级返回 + 子选单（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注 / 评审修复批注兑现） ---------------- */

describe('R193 逐级返回（WIZARD_BACK 哨兵）与向导键面（首问 description / 子层 nested / 子选单）', () => {
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };

  it('首问 select 携 description 两行（原 intro 两行迁此——intro 零调用）；顶层无 nested 位（底行「esc 退出」）', async () => {
    const { prompter, recorded } = makePrompter({ select: [undefined] });
    const { deps } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.selects[0]?.description).toHaveLength(2); // 修前红：description 字段不存在
    expect(recorded.intros).toHaveLength(0); // 迁 = 搬家非复制
    expect(recorded.selects[0]?.nested).toBeUndefined();
  });

  it('首问 esc（WIZARD_BACK）仍中止出 outro 零保存——与 q（undefined）同收场', async () => {
    const a = makePrompter({ select: [WIZARD_BACK] });
    const depsA = makeDeps(a.prompter);
    await runSetupWizard(depsA.deps);
    expect(a.recorded.outros).toHaveLength(1);
    expect(a.recorded.outros[0]?.lines.join('\n')).toContain('未保存任何改动');
    expect(depsA.log.savedBindings).toEqual([]);
    const q = makePrompter({ select: [undefined] });
    const depsQ = makeDeps(q.prompter);
    await runSetupWizard(depsQ.deps);
    expect(q.recorded.outros).toHaveLength(1);
  });

  it('官方腿录入步 esc（BACK）→ 回分桶选单重问（零保存）；子层问句携 nested 位（修前红：BACK 落防御位 / 落入剥前缀炸）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic', undefined], // 首问答官方 → 录入步 esc → 重问分桶 → q 中止
      text: [WIZARD_BACK],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.selects).toHaveLength(2); // 分桶选单重问（修前红：1 次）
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '选择模型渠道']);
    expect(recorded.selects[1]?.description).toHaveLength(2); // 重问仍携说明块
    expect(log.savedBindings).toEqual([]);
    expect(recorded.texts[0]?.nested).toBe(true); // 子层底行「esc 返回」
    expect(recorded.texts[0]?.title).toContain('anthropic API key');
  });

  it('官方腿保存 confirm esc（BACK）→ 回录入相重问携已录值（不保存、不出 outro）；再 esc → 回分桶', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic', undefined], // 录入重问再 esc → 分桶重问 → 中止
      text: ['sk-v', WIZARD_BACK],
      confirm: [WIZARD_BACK],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.texts).toHaveLength(2); // 录入相重问（修前红：confirm 非 true 即中止）
    expect(recorded.texts[1]?.value).toBe('sk-v'); // 已录值带回（保留 buffer）
    expect(recorded.confirms[0]?.nested).toBe(true);
    expect(log.savedBindings).toEqual([]);
    expect(recorded.selects).toHaveLength(2);
  });

  it('env 遮蔽 confirm esc（BACK）→ 回分桶选单（不进录入相）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic', undefined],
      confirm: [WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter, { envShadowed: () => true });
    await runSetupWizard(deps);
    expect(recorded.texts).toHaveLength(0);
    expect(recorded.selects).toHaveLength(2);
  });

  it('子选单三段：首项「设为当前渠道」+ 编辑 + 删除（nested 子层）；子选单 esc 回渠道清单（重问分桶）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(deps);
    const sub = recorded.selects[1]!;
    expect(sub.items.map((item) => item.id)).toEqual([
      '__entry_use_current__',
      '__entry_edit__',
      '__entry_discover__',
      '__entry_delete__',
    ]); // 修前红：两项 → 三项（R193）→ 四项（2026-12-10 清单发现批发现新模型）
    expect(sub.items[0]?.label).toBe('设为当前渠道');
    expect(sub.nested).toBe(true);
    expect(recorded.selects).toHaveLength(3); // 子选单 esc → 分桶重问（第三问 = 分桶）
    expect(recorded.selects[2]?.title).toBe('选择模型渠道');
  });

  it('子选单首项「设为当前渠道」：选中直达切模型问句（零表单请求）→ 允 → 选模型 → switchModel 全形 → outro 点名', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_use_current__', 'old-b'],
      confirm: [true],
    });
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(deps);
    expect(recorded.confirms[0]?.title).toContain('切换到 my-gw');
    expect(recorded.confirms[0]?.nested).toBe(true);
    expect(recorded.texts).toEqual([]); // 跳过表单
    expect(recorded.forms).toEqual([]);
    expect(recorded.selects[2]?.items.map((item) => item.id)).toEqual(['old-a', 'old-b']);
    expect(log.switched).toEqual(['my-gw/old-b']);
    expect(log.savedBindings).toEqual([]);
    expect(recorded.outros.at(-1)?.lines.join('\n')).toContain('my-gw/old-b');
  });

  it('「设为当前渠道」：渠道未配 key → 问句附诚实提醒行；拒 → 未切换 outro 零调用；模型清单空 → 指路编辑配置', async () => {
    const noKey = makePrompter({ select: ['custom:my-gw', '__entry_use_current__'], confirm: [false] });
    const depsN = makeDeps(noKey.prompter, { customChannels: { 'my-gw': EXISTING }, currentApiKeyOf: () => undefined });
    await runSetupWizard(depsN.deps);
    expect(noKey.recorded.confirms[0]?.lines?.join('\n')).toContain('API key');
    expect(depsN.log.switched).toEqual([]);
    expect(noKey.recorded.outros.at(-1)?.title).toContain('未切换');
    const empty = makePrompter({ select: ['custom:my-gw', '__entry_use_current__'] });
    const depsE = makeDeps(empty.prompter, {
      customChannels: { 'my-gw': { ...EXISTING, models: [] } },
    });
    await runSetupWizard(depsE.deps);
    expect(empty.recorded.confirms).toHaveLength(0); // 无模型不问
    expect(empty.recorded.outros.at(-1)?.lines.join('\n')).toContain('编辑配置');
  });

  it('自定义腿模型清单步 esc（BACK）→ 回表单重问携已录值（R195 后形——原「协议步 esc 回 id 步」随六步折两屏翻档）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', WIZARD_BACK, '__models_manual__'], // 模型清单步 esc → 回表单
      form: [formAnswer(), formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(2); // 回表单重问（修前红：非 true 即中止）
    expect(recorded.forms[1]?.values).toEqual(formAnswer()); // 已录值带回
    expect(recorded.selects[1]?.nested).toBe(true);
    expect(log.savedChannels[0]?.def.protocol).toBe('openai-completions');
  });

  it('子层底行随层（nested 位全括）：子选单 / 编辑腿 / 官方腿 confirm 与 text 均携 nested；顶层唯首问', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: ['new-a'],
      confirm: [false, true, false],
    });
    const { deps } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(deps);
    expect(recorded.selects[0]?.nested).toBeUndefined();
    expect(recorded.selects.slice(1).every((s) => s.nested === true)).toBe(true);
    expect(recorded.forms.every((f) => f.nested === true)).toBe(true);
    expect(recorded.texts.every((t) => t.nested === true)).toBe(true);
    expect(recorded.confirms.every((c) => c.nested === true)).toBe(true);
    expect(recorded.multiselects.every((m) => m.nested === true)).toBe(true);
  });
});

/* ---------------- R194 API key 录入屏与保存结果态（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注「录入屏定形」「结果态定形」） ---------------- */

describe('R194 录入屏契约位与保存结果态（required / envName / defaultYes 翻档 / outro success / 部分完成维持 / 探针 busy 不可取消句）', () => {
  /** 带 busy 记录的假件（探针 busy 文案断言位） */
  function makeBusyPrompter(script: ScriptedAnswers): {
    prompter: WizardPrompter;
    busyLog: string[];
    recorded: Recorded;
  } {
    const base = makePrompter(script);
    const busyLog: string[] = [];
    const prompter: WizardPrompter = {
      ...base.prompter,
      busy(label: string): () => void {
        busyLog.push(label);
        return () => {};
      },
    };
    return { prompter, busyLog, recorded: base.recorded };
  }

  it('envShadowed confirm defaultYes === false（翻既有 true——防误触改配置）', async () => {
    const { prompter, recorded } = makePrompter({ select: ['official:anthropic'], confirm: [false] });
    const { deps, log } = makeDeps(prompter, { envShadowed: () => true });
    await runSetupWizard(deps);
    expect(recorded.confirms[0]?.defaultYes).toBe(false); // 修前红：true
    expect(log.savedBindings).toEqual([]);
  });

  it('env 在场：录入请求携 envName（只读 env 名）+ preview，不写 value（env 值不预填 buffer）；请求任何位不携 env 值', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['official:anthropic'],
      text: [WIZARD_BACK],
      confirm: [true],
    });
    // 假 env（只供遮蔽判据读「是否设值」——流程件拿不到值本体，只拿 env 名）
    const fakeEnv: Record<string, string | undefined> = { ANTHROPIC_API_KEY: 'sk-from-env' };
    const { deps } = makeDeps(prompter, {
      envShadowed: (providerId) =>
        (fakeEnv[`FAKE_${providerId.toUpperCase()}_KEY`] ?? fakeEnv.ANTHROPIC_API_KEY ?? '') !== '',
      apiKeyEnvNameOf: (providerId) => (providerId === 'anthropic' ? 'ANTHROPIC_API_KEY' : undefined),
      currentApiKeyOf: () => 'sk-bound-value',
    });
    await runSetupWizard(deps);
    const req = recorded.texts[0]!;
    expect(req.envName).toBe('ANTHROPIC_API_KEY'); // 修前红：字段不存在
    expect(req.preview).toBe('sk-bound-value'); // 只读 preview
    expect(req.value).toBeUndefined(); // 不写 buffer
    // 安全纪律：请求面全文只含 env 名、不含 env 值（假值在场仍零外泄——env 提示只读名不回显值）
    expect(JSON.stringify(recorded)).not.toContain('sk-from-env');
    expect(Object.keys(req).sort()).toEqual([
      'envName',
      'hint',
      'nested',
      'placeholder',
      'preview',
      'required',
      'title',
    ]);
  });

  it('env 缺席：录入请求不携 envName', async () => {
    const { prompter, recorded } = makePrompter({ select: ['official:anthropic'], text: [WIZARD_BACK] });
    const { deps } = makeDeps(prompter, { apiKeyEnvNameOf: () => 'ANTHROPIC_API_KEY' });
    await runSetupWizard(deps);
    expect(recorded.texts[0]?.envName).toBeUndefined();
  });

  it('成功 outro 携 tone success、首行 ✓ 起首 + 两段通用提醒（含 /permissions 指路）；「部分完成」路仍 outro（无 tone）', async () => {
    const ok = makePrompter({ select: ['official:anthropic'], text: ['sk-ok'], confirm: [true, false] });
    const depsOk = makeDeps(ok.prompter);
    await runSetupWizard(depsOk.deps);
    const outro = ok.recorded.outros.at(-1)!;
    expect(outro.tone).toBe('success'); // 修前红：undefined
    expect(outro.title.startsWith('✓')).toBe(true);
    expect(outro.title).toContain('anthropic API key 已配置');
    expect(outro.lines.join('\n')).toContain('/permissions');
    expect(outro.lines).toHaveLength(4); // 保存回执 + 探针注记 + 两段提醒
    // 部分完成路维持 outro（自定义腿凭证行成、settings 败——不回表单、无 tone）
    const partial = makePrompter({
      select: ['__new_custom__', '__models_fetch__', 'gw-a'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true],
    });
    const depsP = makeDeps(partial.prompter, {
      saveCustomChannel: () => ({ ok: false, text: 'settings.json 写入被拒' }),
    });
    await runSetupWizard(depsP.deps);
    expect(partial.recorded.outros.at(-1)?.title).toContain('部分完成');
    expect(partial.recorded.outros.at(-1)?.tone).toBeUndefined();
  });

  it('探针 busy 文案改不可取消句（两腿同律）', async () => {
    const official = makeBusyPrompter({ select: ['official:anthropic'], text: ['sk-ok'], confirm: [true, true] });
    const depsO = makeDeps(official.prompter);
    await runSetupWizard(depsO.deps);
    expect(official.busyLog.at(-1)).toContain('不可取消');
    const custom = makeBusyPrompter({
      select: ['__new_custom__', '__models_manual__', ''],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false, true],
    });
    const depsC = makeDeps(custom.prompter, { probeModelOf: (providerId) => `${providerId}/g1` });
    await runSetupWizard(depsC.deps);
    expect(custom.busyLog.at(-1)).toContain('不可取消');
  });
});

/* ---------------- R195 自定义渠道表单相（Wave 5 onboarding——07 §4.1 ob-3 v2 定形注「六步折两屏」「八法 form」） ---------------- */

describe('R195 自定义渠道表单相（六步折两屏：五字段 form + 模型清单步；坏形以表单内 error 呈现；契约可选性）', () => {
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };

  it('新建腿：恰一次 form 请求（八字段〔批 C·① 增上下文窗口选填 + 2026-12-10 增输出上限与模型清单来源选填〕、三必填）+ 不再出现「渠道 id」「Base URL」「API key」独立 text 请求与协议 select（修前红：六 text／select 请求）；headers 可选步与 confirm 全值维持', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ name: '中转站' })],
      text: ['g1, g2'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1);
    const req = recorded.forms[0]!;
    expect(req.fields.map((f) => f.id)).toEqual([
      'id',
      'protocol',
      'baseUrl',
      'apiKey',
      'modelsSource',
      'name',
      'contextWindow',
      'maxTokens',
    ]);
    expect(req.fields.filter((f) => f.required === true).map((f) => f.id)).toEqual(['id', 'protocol', 'baseUrl']);
    expect(req.fields[1]?.options?.map((o) => o.id)).toEqual(['anthropic-messages', 'openai-completions']); // 协议闭集
    // 模型清单来源闭集（发现开关——选填非必填）
    expect(req.fields[4]?.options?.map((o) => o.id)).toEqual(['choose', 'fetch']);
    expect(req.fields[4]?.required).toBeUndefined();
    expect(req.values?.['modelsSource']).toBe('choose'); // 缺省 choose = 既有二选
    expect(req.nested).toBe(true);
    // 独立 text 请求退役（只剩模型清单手填一步）；协议 select 退役
    expect(recorded.texts.map((t) => t.title)).toEqual(['模型 id（逗号分隔）']);
    expect(recorded.selects.some((s) => s.title.includes('协议'))).toBe(false);
    // confirm 全值回执维持（全明文）
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n')).toContain('sk-gw-key');
    expect(saveConfirm.lines?.join('\n')).toContain('https://gw.test/v1');
    expect(saveConfirm.lines?.join('\n')).toContain('中转站');
    expect(log.savedChannels[0]?.def).toEqual({
      name: '中转站',
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['g1', 'g2'],
    });
    expect(log.fetched).toEqual([]); // 手填直路零拉取
  });

  it('拉取步供数取表单值（baseUrl / protocol / apiKey）——拉取请求与表单回值同源', async () => {
    const { prompter } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer({ protocol: 'anthropic-messages', baseUrl: 'https://gw.test', apiKey: 'sk-form-key' })],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.fetched).toEqual([
      { baseUrl: 'https://gw.test', protocol: 'anthropic-messages', apiKey: 'sk-form-key' },
    ]);
  });

  it('Base URL 坏形以表单内 error 呈现且重问同一 form（errors.baseUrl 点名、焦点跳首坏字段由面板按 errors 键序落）；id / 协议 / key 已录值带回', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ baseUrl: 'not-a-url' }), formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(2);
    expect(recorded.forms[1]?.errors).toEqual({ baseUrl: '须是完整 http(s) 地址，如 https://gw.example.com/v1' });
    expect(recorded.forms[1]?.values).toEqual(formAnswer({ baseUrl: 'not-a-url' })); // 已录值带回（坏值原样——用户可改）
    expect(log.savedChannels[0]?.def.baseUrl).toBe('https://gw.test/v1'); // 二次好形采
  });

  it('多字段同坏：errors 表多键并呈（id 撞内置 + Base URL 坏形），二次全好通过', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ id: 'anthropic', baseUrl: 'x' }), formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(Object.keys(recorded.forms[1]?.errors ?? {})).toEqual(['id', 'baseUrl']);
    expect(recorded.forms[1]?.errors?.id).toContain('重名');
  });

  it('编辑重入 form 携当前值回填（values）且保存后 compat／samplingParams／reasoning 透传（04 §9 ⑥ 透传律——form 相只采五字段）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      name: '我的中转站',
      compat: { supportsStore: true, thinkingFormat: 'zai' },
      samplingParams: { top_p: 0.9 },
      reasoning: true,
      thinkingBudgets: { low: 4096, high: 16384 },
    };
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer({ name: '我的中转站', apiKey: 'sk-new-key' })],
      text: ['new-a'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(deps);
    expect(recorded.forms[0]?.values).toEqual(editAnswer({ name: '我的中转站', apiKey: 'sk-gw-current' })); // 回填当前 key 原值
    expect(recorded.forms[0]?.fields.some((f) => f.id === 'id')).toBe(false); // id 固定不可改——不在表单
    const def = log.savedChannels[0]?.def!;
    expect(def.name).toBe('我的中转站');
    expect(def.compat).toEqual({ supportsStore: true, thinkingFormat: 'zai' });
    expect(def.samplingParams).toEqual({ top_p: 0.9 });
    expect(def.reasoning).toBe(true);
    expect(def.thinkingBudgets).toEqual({ low: 4096, high: 16384 });
    expect(log.savedBindings[0]?.apiKey).toBe('sk-new-key'); // 表单新值落绑定行
    expect(log.registered[0]?.def.compat).toEqual({ supportsStore: true, thinkingFormat: 'zai' });
  });

  it('保存失败（凭证行）回表单：errors.apiKey 携错因 + 已录值带回，重试成功后才进探针（R194「自定义渠道保存失败同回表单」）', async () => {
    let saves = 0;
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__', '__models_manual__'], // 回表单后清单步重问
      form: [formAnswer(), formAnswer({ apiKey: 'sk-retry' })],
      text: ['g1', 'g1'],
      // 首轮：headers 拒 / 保存允（败→回表单）；重试轮：headers 拒 / 保存允 / 切模型拒 / 探针允
      confirm: [false, true, false, true, false, true],
    });
    const { deps, log } = makeDeps(prompter, {
      saveBinding: (providerId, apiKey) => {
        if (saves++ === 0) return { ok: false, text: 'PERSIST_SECRET_UNREADABLE：密钥腐坏' };
        log.savedBindings.push({ providerId, apiKey });
        return { ok: true, text: 'ok' };
      },
      probeModelOf: (providerId) => `${providerId}/g1`,
    });
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(2); // 回表单重问
    expect(recorded.forms[1]?.errors?.apiKey).toContain('PERSIST_SECRET_UNREADABLE');
    expect(recorded.forms[1]?.values).toEqual(formAnswer()); // 已录值带回
    expect(log.probeCalls).toEqual([['my-relay', 'sk-retry']]); // 重试成功后才探针
    expect(recorded.outros.at(-1)?.title).toBe('渠道已保存');
  });

  it('form esc（BACK）：新建腿回分桶选单重问；编辑腿回子选单重问', async () => {
    // 分桶 → 新建 → 表单 esc → 回分桶重问 → 首问 esc = 中止
    const fresh = makePrompter({ select: ['__new_custom__', WIZARD_BACK], form: [WIZARD_BACK] });
    const depsF = makeDeps(fresh.prompter);
    await runSetupWizard(depsF.deps);
    expect(fresh.recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '选择模型渠道']);
    expect(depsF.log.savedBindings).toEqual([]);
    const edit = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', WIZARD_BACK, undefined],
      form: [WIZARD_BACK],
    });
    const depsE = makeDeps(edit.prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(depsE.deps);
    expect(edit.recorded.selects[2]?.title).toContain('自定义渠道 my-gw'); // 回子选单
    expect(edit.recorded.selects[2]?.items[0]?.id).toBe('__entry_use_current__');
    expect(depsE.log.savedBindings).toEqual([]);
  });

  it('headers 问句 esc（BACK）→ 回模型清单步重问；保存 confirm esc → 回 headers 问句（不保存）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1', 'g1'],
      confirm: [WIZARD_BACK, false, WIZARD_BACK, false, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    // headers esc → 模型清单步重问（select 题「模型清单」两次）→ 手填 → headers 拒 → 保存 esc
    // → headers 重问 → 拒 → 保存拒 → 中止（headers 问句共三次）
    expect(recorded.selects.filter((s) => s.title === '模型清单')).toHaveLength(2);
    expect(recorded.confirms.filter((c) => c.title.includes('请求头'))).toHaveLength(3);
    expect(log.savedBindings).toEqual([]);
  });

  it('契约可选性：prompter 无 form 法（七法旧实装）→ 流程自降级为逐步 text／select（字段序即步序；必填空提交携 error 重问当前字段），保存照常——零破坏', async () => {
    const { prompter, recorded } = makePrompterWithoutForm({
      select: ['__new_custom__', 'openai-completions', 'choose', '__models_manual__'],
      // id 必填空一次 → 好形；协议经 select；来源开关经 select（缺省 choose）；name 空；上下文窗口／输出上限留空
      text: ['', 'my-relay', 'https://gw.test/v1', 'sk-gw-key', '', '', '', 'g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(0);
    expect(recorded.selects[1]?.title).toBe('协议'); // 闭集字段 → select
    expect(recorded.selects[1]?.items.map((i) => i.id)).toEqual(['anthropic-messages', 'openai-completions']);
    // 模型清单来源闭集字段 → select（降级路径同协议字段——发现开关缺省 choose）
    expect(recorded.selects[2]?.title).toBe('模型清单来源');
    expect(recorded.selects[2]?.items.map((i) => i.id)).toEqual(['choose', 'fetch']);
    expect(recorded.selects[2]?.preselect).toBe('choose');
    const idTexts = recorded.texts.filter((t) => t.title === '渠道 id');
    expect(idTexts).toHaveLength(2); // 必填空提交重问当前字段
    expect(idTexts[0]?.required).toBe(true);
    expect(idTexts[1]?.error).toBe('渠道 id 不能为空');
    expect(recorded.texts.map((t) => t.title)).toEqual([
      '渠道 id',
      '渠道 id',
      'Base URL',
      'API key',
      '名称',
      '上下文窗口',
      '输出上限',
      '模型 id（逗号分隔）',
    ]);
    // 字段级 hint 同文案两位（降级路径的 text 问句携 hint——与 form 相字段 hint 同一句）
    // 2026-12-13 内置模型知识表批：hint 改写为「留空按知识表匹配」——只断言关键片段
    const legacyCtxHint = recorded.texts.find((t) => t.title === '上下文窗口')?.hint;
    expect(legacyCtxHint).toContain('留空');
    expect(legacyCtxHint).toContain('内置模型知识表');
    expect(log.savedChannels[0]?.def).toEqual({
      protocol: 'openai-completions',
      baseUrl: 'https://gw.test/v1',
      models: ['g1'],
    });
  });

  it('契约可选性：七法旧实装类型零破坏（无 form 的对象仍满足 WizardPrompter——编译期锁，运行期只验缺席判别）', () => {
    const { prompter } = makePrompterWithoutForm({ select: [undefined] });
    expect((prompter as { form?: unknown }).form).toBeUndefined(); // 可选法缺席可判别（流程件 askForm 消费位）
  });
});

/* ---------------- Wave 5 首轮冷读清偿回归锁（B1 / S3 / N2 / N3 / 须修-1 / 须修-2 / 说明-2） ---------------- */

describe('Wave 5 首轮冷读清偿（B1 空 key 保存 / S3 stripExportPrefix / N2-N3 / 须修-1·2 逐级返回 / 说明-2 headers 清除）', () => {
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };

  it('B1 新建自定义渠道留空 API key：跳过 saveBinding 直写 settings，confirm 与 outro 如实标注「未配置 API key」且 outro tone 为 success', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: '' })],
      text: ['g1'],
      confirm: [false /** headers 拒 */, true /** 保存允 */, false /** 切模型拒 */],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 不踢回表单
    expect(log.savedBindings).toEqual([]); // 零 saveBinding 调用
    expect(log.savedChannels).toHaveLength(1);
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n')).toContain('未配置');
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toBe('渠道已保存');
    expect(outro.tone).toBe('success'); // N3：两腿成功 outro 同取 tone 'success'
    expect(outro.lines.join('\n')).toContain('未配置 API key');
    // 二轮须修-3：无可用 key 不问连通探针（防 confirm 队列耗尽掩盖 probeApiKey 门控突变）
    expect(recorded.confirms.every((c) => !c.title.includes('连通'))).toBe(true);
    expect(log.probeCalls).toEqual([]);
  });

  it('B1 编辑重入清空原 API key：不调 saveBinding（不改不删原凭证行），confirm 与 outro 如实标注「沿用原凭证」且 tone 为 success', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer({ apiKey: '' })],
      text: [''],
      confirm: [false /** headers 拒 */, true /** 更新允 */, false /** 切模型拒 */],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      currentApiKeyOf: (providerId) => (providerId === 'my-gw' ? 'sk-existing-secret' : undefined),
    });
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 不踢回表单
    expect(log.savedBindings).toEqual([]); // 零 saveBinding 调用——不改原凭证行
    expect(log.removedBindings).toEqual([]); // 不删除原凭证行
    expect(log.savedChannels).toHaveLength(1);
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n')).toContain('沿用原凭证');
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toBe('渠道已更新');
    expect(outro.tone).toBe('success');
    expect(outro.lines.join('\n')).toContain('沿用原凭证');
  });

  it('B1 补锁（二轮须修-3）：编辑重入清空 API key 时拉模型与连通探针均沿用既有原凭证', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_fetch__'],
      form: [editAnswer({ apiKey: '' })],
      multiselect: [['gw-a']],
      confirm: [false /** headers 拒 */, true /** 更新允 */, false /** 切模型拒 */, true /** 探针允 */],
    });
    const { deps, log } = makeDeps(prompter, {
      customChannels: { 'my-gw': EXISTING },
      currentApiKeyOf: (providerId) => (providerId === 'my-gw' ? 'sk-existing-secret' : undefined),
    });
    await runSetupWizard(deps);
    expect(log.savedBindings).toEqual([]);
    expect(log.fetched).toHaveLength(1);
    expect(log.fetched[0]?.apiKey).toBe('sk-existing-secret'); // 拉模型沿用原凭证
    expect(recorded.confirms.some((c) => c.title.includes('连通'))).toBe(true);
    expect(log.probeCalls).toEqual([['my-gw', 'sk-existing-secret']]); // 探针沿用原凭证
  });

  it('B1 补锁（二轮须修-3）：留空 API key 写 settings.json 失败时 outro 标题为「保存失败」，不谎报「部分完成」或「API key 已保存」', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: '' })],
      text: ['g1'],
      confirm: [false /** headers 拒 */, true /** 保存允 */],
    });
    const { deps, log } = makeDeps(prompter, {
      saveCustomChannel: () => ({ ok: false, text: '写入 settings.json 失败（EACCES）' }),
    });
    await runSetupWizard(deps);
    expect(log.savedBindings).toEqual([]);
    const outro = recorded.outros.at(-1)!;
    expect(outro.title).toBe('保存失败');
    expect(outro.title).not.toContain('部分完成');
    expect(outro.lines.join('\n')).not.toContain('API key 已保存');
    expect(outro.lines.join('\n')).toContain('EACCES');
  });

  it('B1 真装配回归锁（真 runCredentialsCommand + 假 store 桩）：留空 key 走完两屏 → 保存成功、零 setCredential 调用、无 CLI 用法回灌红字', async () => {
    const writtenCreds: { ns: string; provider: string; apiKey: string }[] = [];
    const store: CredentialsCommandStore = {
      getCredential: () => undefined,
      setCredential: (ns, provider, entry) => {
        writtenCreds.push({ ns, provider, apiKey: entry.apiKey });
      },
      deleteCredential: () => false,
      listCredentialProviders: () => [],
    };
    let saveBindingCalls = 0;
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ apiKey: '' })],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      saveBinding: (providerId, apiKey) => {
        saveBindingCalls++;
        return runCredentialsCommand(
          { sub: 'add', name: providerId, value: apiKey, modelProvider: providerId },
          { store },
        );
      },
    });
    await runSetupWizard(deps);
    expect(saveBindingCalls).toBe(0); // 留空不调凭证命令
    expect(writtenCreds).toEqual([]); // 零凭证写入
    expect(recorded.forms).toHaveLength(1); // 不踢回表单
    expect(recorded.forms.every((f) => !(f.errors?.apiKey ?? '').includes('用法：/credentials'))).toBe(true);
    expect(log.savedChannels).toHaveLength(1);
    expect(recorded.outros.at(-1)?.title).toBe('渠道已保存');
    expect(recorded.outros.at(-1)?.tone).toBe('success');
    expect(recorded.outros.at(-1)?.lines.join('\n')).toContain('未配置 API key');
  });

  it('S3 自定义渠道表单腿保留 stripExportPrefix 容错：export VAR="sk-..." 在校验 / 拉模型 / confirm / 落库前剥除前缀与引号', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer({ apiKey: 'export MY_KEY="sk-real-123"' })],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(log.fetched[0]?.apiKey).toBe('sk-real-123'); // 拉模型收到剥除后真值
    const saveConfirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(saveConfirm.lines?.join('\n')).toContain('API key：sk-real-123');
    expect(saveConfirm.lines?.join('\n')).not.toContain('export MY_KEY=');
    expect(log.savedBindings).toEqual([{ providerId: 'my-relay', apiKey: 'sk-real-123' }]);
  });

  it('N2+N3：saveBinding 失败红字带「保存失败：」前缀（官方腿 + 自定义腿同律）；自定义渠道有 key 保存成功 outro 同取 tone success', async () => {
    // 官方腿失败前缀
    const official = makePrompter({
      select: ['official:anthropic', undefined],
      text: ['sk-v', WIZARD_BACK],
      confirm: [true],
    });
    const depsO = makeDeps(official.prompter, {
      saveBinding: () => ({ ok: false, text: 'PERSIST_SECRET_UNREADABLE：密钥腐坏' }),
    });
    await runSetupWizard(depsO.deps);
    expect(official.recorded.texts[1]?.error).toBe('保存失败：PERSIST_SECRET_UNREADABLE：密钥腐坏');

    // 自定义腿失败前缀 + 重试成功后 outro tone success
    let calls = 0;
    const custom = makePrompter({
      select: ['__new_custom__', '__models_manual__', '__models_manual__'],
      form: [formAnswer(), formAnswer({ apiKey: 'sk-retry' })],
      text: ['g1', 'g1'],
      confirm: [false, true, false, true, false],
    });
    const depsC = makeDeps(custom.prompter, {
      saveBinding: (providerId, apiKey) => {
        if (calls++ === 0) return { ok: false, text: 'PERSIST_SECRET_UNREADABLE：密钥腐坏' };
        return { ok: true, text: `已录入凭证 host/${providerId} (${apiKey.length})` };
      },
    });
    await runSetupWizard(depsC.deps);
    expect(custom.recorded.forms[1]?.errors?.apiKey).toBe('保存失败：PERSIST_SECRET_UNREADABLE：密钥腐坏');
    expect(custom.recorded.outros.at(-1)?.title).toBe('渠道已保存');
    expect(custom.recorded.outros.at(-1)?.tone).toBe('success');
  });

  it('须修-1a customEntryLeg：useCurrentLeg confirm 按 esc（WIZARD_BACK）→ 重问子选单（不越级跳回分桶）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_use_current__', undefined], // 切模型 confirm esc → 预期重问子选单 → q 中止
      confirm: [WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(deps);
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '自定义渠道 my-gw', '自定义渠道 my-gw']);
  });

  it('须修-1b customEntryLeg：deleteCustomLeg confirm 按 esc（WIZARD_BACK）→ 重问子选单（不越级跳回分桶）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_delete__', undefined], // 删除 confirm esc → 预期重问子选单 → q 中止
      confirm: [WIZARD_BACK],
    });
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': EXISTING } });
    await runSetupWizard(deps);
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '自定义渠道 my-gw', '自定义渠道 my-gw']);
    expect(log.removedBindings).toEqual([]);
    expect(log.removedChannels).toEqual([]);
  });

  it('须修-2a modelsStep：过滤步（> 30 条）esc（WIZARD_BACK）→ 回「模型清单」二选重问（不越级跳回表单）', async () => {
    const flood = Array.from({ length: 35 }, (_, i) => `m-${i + 1}`);
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', undefined], // 过滤步 esc → 预期重问「模型清单」→ q 中止
      form: [formAnswer()],
      text: [WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: flood } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 未越级退回表单
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '模型清单', '模型清单']);
  });

  it('须修-2b modelsStep：勾选步（multiselect）esc（WIZARD_BACK）→ 回「模型清单」二选重问（不越级跳回表单）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__', undefined],
      form: [formAnswer()],
      multiselect: [WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 未越级退回表单
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '模型清单', '模型清单']);
  });

  it('须修-2c modelsStep：手填步（text）esc（WIZARD_BACK）→ 回「模型清单」二选重问（不越级跳回表单）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__', undefined],
      form: [formAnswer()],
      text: [WIZARD_BACK],
    });
    const { deps } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.forms).toHaveLength(1); // 未越级退回表单
    expect(recorded.selects.map((s) => s.title)).toEqual(['选择模型渠道', '模型清单', '模型清单']);
  });

  it('说明-2 编辑重入含既有 headers：首次进 headers 步不预填 value（直接回车即清除全部请求头）；本轮改过再返回重进才带回 value', async () => {
    const withHeaders: CustomProviderDef = {
      ...EXISTING,
      headers: { 'X-Upstream': 'beta' },
    };
    // 场景 1：首次进 headers 步直接回车清除
    const clearCase = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: ['', ''], // 模型清单空沿用；headers 空回车清除
      confirm: [true /** 编辑/清除 headers 允 */, true /** 更新允 */, false /** 切模型拒 */],
    });
    const depsClear = makeDeps(clearCase.prompter, {
      customChannels: { 'my-gw': withHeaders },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(depsClear.deps);
    const headersReq = clearCase.recorded.texts.find((t) => t.title.includes('请求头'))!;
    expect(headersReq.value).toBeUndefined(); // 首次进步不预填旧串，空回车即可清除
    expect(headersReq.preview).toBe('X-Upstream: beta'); // 只读 preview 在场
    expect(depsClear.log.savedChannels[0]?.def.headers).toBeUndefined();

    // 场景 2：本轮改过 headers 后在保存 confirm 按 esc 返回重进 headers 步 → 带回本轮新值
    const reenterCase = makePrompter({
      select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
      form: [editAnswer()],
      text: ['', 'X-New: 1', 'X-New: 2'],
      confirm: [true, WIZARD_BACK /** 保存 confirm esc → headersAsk */, true, true, false],
    });
    const depsReenter = makeDeps(reenterCase.prompter, {
      customChannels: { 'my-gw': withHeaders },
      currentApiKeyOf: () => 'sk-gw-current',
    });
    await runSetupWizard(depsReenter.deps);
    const headersReqs = reenterCase.recorded.texts.filter((t) => t.title.includes('请求头'));
    expect(headersReqs[0]?.value).toBeUndefined();
    expect(headersReqs[1]?.value).toBe('X-New: 1'); // 本轮改过后返回重进带回
    expect(depsReenter.log.savedChannels[0]?.def.headers).toEqual({ 'X-New': '2' });
  });
});

/* ---------------- 批 C·① 上下文窗口字段（04 §9 ⑥ 2026-12-05 批注 / 07 §4.1 L336 向导批注——上下文自动压缩修复） ---------------- */

describe('批 C·① 上下文窗口字段（选填校验 / 编辑清空删键 / 透传点名与修剪 / 回执如实）', () => {
  /** 既有渠道（编辑重入基线） */
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };
  /** 编辑重入脚本（按 ScriptedAnswers 字段类型声明——可变数组形，展开覆盖字段不撞 readonly） */
  const EDIT_SCRIPT: {
    select: SelectAnswer[];
    form: FormAnswer[];
    text: TextAnswer[];
    confirm: ConfirmAnswer[];
  } = {
    select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
    form: [editAnswer()], // 表单当前值回填（上下文窗口留空）
    text: ['old-a'], // 手填换新清单：只留 old-a（old-b 被移除——覆盖表随之修剪）
    confirm: [false, true, false],
  };
  const CURRENT_KEY = (): string => 'sk-gw-current';

  it('新建留空不写键（留空按内置模型知识表逐模型匹配，未收录走估算）；填值写键并活注册同面 + confirm 回执「上下文窗口：200000」', async () => {
    // 留空：def 无 contextWindow 键（缺席非 0 非空串）
    const blank = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const blankDeps = makeDeps(blank.prompter);
    await runSetupWizard(blankDeps.deps);
    expect(blankDeps.log.savedChannels[0]?.def).not.toHaveProperty('contextWindow');
    const blankConfirm = blank.recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    // 2026-12-13 内置模型知识表批：未填回执改按草稿模型清单汇总命中/估算数——g1 未收录知识表 → 0 命中 / 1 估算
    expect(blankConfirm.lines?.join('\n')).toContain('上下文窗口：未填（0 个模型按内置模型知识表匹配、1 个按估算）');
    expect(blankConfirm.lines?.join('\n')).not.toContain('按 128K'); // 旧笼统回执退役

    // 填值：写键 + 活注册腿同面（draft.def 单点透传）+ confirm 如实回执
    const filled = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ contextWindow: '200000' })],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const filledDeps = makeDeps(filled.prompter);
    await runSetupWizard(filledDeps.deps);
    expect(filledDeps.log.savedChannels[0]?.def.contextWindow).toBe(200_000);
    expect(filledDeps.log.registered[0]?.def.contextWindow).toBe(200_000);
    const filledConfirm = filled.recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(filledConfirm.lines).toContain('上下文窗口：200000');
    expect(filledConfirm.lines?.join('\n')).not.toContain('单独声明'); // 覆盖表缺席不附注
  });

  it('坏值红字重问同一表单（errors.contextWindow 定句——非整数 / 小于 8,192 / 负数），二次好形通过；已录值带回', async () => {
    for (const bad of ['abc', '100', '8191', '-1', '1.5', '8,192']) {
      const { prompter, recorded } = makePrompter({
        select: ['__new_custom__', '__models_manual__'],
        form: [formAnswer({ contextWindow: bad }), formAnswer({ contextWindow: '8192' })],
        text: ['g1'],
        confirm: [false, true, false],
      });
      const { deps, log } = makeDeps(prompter);
      await runSetupWizard(deps);
      expect(recorded.forms, bad).toHaveLength(2); // 坏形不退出向导——重问同一表单
      expect(recorded.forms[1]?.errors, bad).toEqual({
        contextWindow: '上下文窗口须为不小于 8,192 的正整数（token 数），留空则按内置模型知识表匹配',
      });
      expect(recorded.forms[1]?.values, bad).toEqual(formAnswer({ contextWindow: bad })); // 坏值原样带回
      expect(log.savedChannels[0]?.def.contextWindow, bad).toBe(8192); // 下界 8,192 恰好放行
    }
  });

  it('表单字段相：上下文窗口字段选填（无 required）+ placeholder + hint 关键片段（留空按知识表匹配 / 聚合网关建议留空 / 两侧风险）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const field = recorded.forms[0]?.fields.find((f) => f.id === 'contextWindow');
    expect(field?.label).toBe('上下文窗口');
    expect(field?.required).toBeUndefined(); // 选填
    expect(field?.placeholder).toContain('留空');
    // 2026-12-13 内置模型知识表批：hint 改写——只断言结构与关键片段，不断言整句文案
    expect(field?.hint).toContain('留空');
    expect(field?.hint).toContain('内置模型知识表'); // 留空优先按知识表匹配
    expect(field?.hint).toContain('无法从名称推断'); // 覆盖名称窗口与家族规则推断，仅完全未知模型走估算
    expect(field?.hint).toContain('128K 估算'); // 仅未收录且无法推断的模型走估算（非绝对化「留空按 128K」）
    expect(field?.hint).toContain('contextWindowByModel'); // 异常模型改由按模型覆盖
    expect(field?.hint).toContain('截断'); // 两侧风险之一
    expect(field?.hint).toContain('自动压缩偏晚'); // 两侧风险之二
    expect(field?.hint).not.toContain('占位'); // 机制词不入面（07 §4.4）
  });

  it('编辑重入回填现值；原值不动即保留（修前红：draft 不采该字段——编辑保存静默清除手编声明，R-3 丢键先例族）', async () => {
    const existing: CustomProviderDef = { ...EXISTING, contextWindow: 200_000 };
    const { prompter, recorded } = makePrompter({
      ...EDIT_SCRIPT,
      form: [editAnswer({ contextWindow: '200000' })], // 回填原值原样提交
    });
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(recorded.forms[0]?.values?.contextWindow).toBe('200000'); // 回填现值
    expect(log.savedChannels[0]?.def.contextWindow).toBe(200_000); // 保留
    expect(log.registered[0]?.def.contextWindow).toBe(200_000);
    const updateConfirm = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(updateConfirm.lines).toContain('上下文窗口：200000');
  });

  it('编辑路径清空 = 删键（留空改按内置模型知识表逐模型匹配——回执汇总命中/估算数）', async () => {
    const existing: CustomProviderDef = { ...EXISTING, contextWindow: 200_000 };
    const { prompter, recorded } = makePrompter(EDIT_SCRIPT); // editAnswer 缺省 contextWindow 留空
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def).not.toHaveProperty('contextWindow'); // 删键（非保留原值）
    expect(log.registered[0]?.def).not.toHaveProperty('contextWindow');
    const updateConfirm = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    // 终版清单 ['old-a'] 未收录知识表 → 0 命中 / 1 估算
    expect(updateConfirm.lines).toContain('上下文窗口：未填（0 个模型按内置模型知识表匹配、1 个按估算）');
  });

  it('按模型覆盖表透传 + 按终版模型清单修剪（04 §9 ⑥ 主控补充注 ②(a)(c)；修前红：buildDraft 显式枚举键不点名——编辑保存静默清除手编覆盖表）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      contextWindowByModel: { 'old-a': 64_000, 'old-b': 128_000 },
    };
    const { prompter, recorded } = makePrompter(EDIT_SCRIPT); // 清单换成 ['old-a']——old-b 的覆盖键被修剪
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.contextWindowByModel).toEqual({ 'old-a': 64_000 }); // 透传 + 修剪
    expect(log.registered[0]?.def.contextWindowByModel).toEqual({ 'old-a': 64_000 }); // 活注册腿同面
    // 清单未动（手填空录入沿用现清单）→ 覆盖表原样透传
    const keep = makePrompter({ ...EDIT_SCRIPT, text: [''] });
    const keepDeps = makeDeps(keep.prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(keepDeps.deps);
    expect(keepDeps.log.savedChannels[0]?.def.contextWindowByModel).toEqual({ 'old-a': 64_000, 'old-b': 128_000 });
    // 覆盖键全被移除 → 键不落（空表不写）
    const allGone = makePrompter({ ...EDIT_SCRIPT, text: ['new-x'] });
    const allGoneDeps = makeDeps(allGone.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(allGoneDeps.deps);
    expect(allGoneDeps.log.savedChannels[0]?.def).not.toHaveProperty('contextWindowByModel');
    expect(recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))).toBeDefined();
  });

  it('confirm 回执在覆盖表在场时如实：渠道级未填 → 命中/估算汇总 + 「另有 N 个模型单独声明」；已填 → 「N（另有 M 个模型单独声明）」', async () => {
    // 未填 + 覆盖表在场
    const existing: CustomProviderDef = { ...EXISTING, contextWindowByModel: { 'old-a': 64_000, 'old-b': 128_000 } };
    const blankCase = makePrompter({ ...EDIT_SCRIPT, text: [''] }); // 清单不动 → 覆盖表两条保留
    const blankDeps = makeDeps(blankCase.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(blankDeps.deps);
    const blankConfirm = blankCase.recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    // 清单不动 ['old-a','old-b']：两条均由按模型覆盖表单独声明（与知识表命中互斥，不重复计数）
    expect(blankConfirm.lines).toContain(
      '上下文窗口：未填（0 个模型按内置模型知识表匹配、0 个按估算）；另有 2 个模型单独声明',
    );
    // 已填 + 覆盖表在场（修剪后 1 条——text 换清单只留 old-a）
    const filledCase = makePrompter({ ...EDIT_SCRIPT, form: [editAnswer({ contextWindow: '96000' })] });
    const filledDeps = makeDeps(filledCase.prompter, {
      customChannels: { 'my-gw': { ...existing, contextWindow: 200_000 } },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(filledDeps.deps);
    const filledConfirm = filledCase.recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(filledConfirm.lines).toContain('上下文窗口：96000（另有 1 个模型单独声明）');
  });
});

/* ---------------- 2026-12-10 输出上限字段（04 §9 ⑥ 批注 / 07 §4.1 向导批注——skipped-parse 根因修复） ---------------- */

describe('2026-12-10 输出上限字段（选填校验 / 编辑清空删键 / 透传点名与修剪 / 回执如实）', () => {
  /** 既有渠道（编辑重入基线） */
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };
  /** 编辑重入脚本（按 ScriptedAnswers 字段类型声明——可变数组形，展开覆盖字段不撞 readonly） */
  const EDIT_SCRIPT: {
    select: SelectAnswer[];
    form: FormAnswer[];
    text: TextAnswer[];
    confirm: ConfirmAnswer[];
  } = {
    select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
    form: [editAnswer()], // 表单当前值回填（输出上限留空）
    text: ['old-a'], // 手填换新清单：只留 old-a（old-b 被移除——覆盖表随之修剪）
    confirm: [false, true, false],
  };
  const CURRENT_KEY = (): string => 'sk-gw-current';

  it('新建留空不写键（留空按内置模型知识表逐模型匹配，未收录走估算）；填值写键并活注册同面 + confirm 回执「输出上限：32768」', async () => {
    const blank = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const blankDeps = makeDeps(blank.prompter);
    await runSetupWizard(blankDeps.deps);
    expect(blankDeps.log.savedChannels[0]?.def).not.toHaveProperty('maxTokens');
    const blankConfirm = blank.recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    // g1 未收录知识表 → 0 命中 / 1 估算（旧「按 8,192 估算」笼统回执退役）
    expect(blankConfirm.lines?.join('\n')).toContain('输出上限：未填（0 个模型按内置模型知识表匹配、1 个按估算）');
    expect(blankConfirm.lines?.join('\n')).not.toContain('按 8,192 估算');

    const filled = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ maxTokens: '32768' })],
      text: ['g1'],
      confirm: [false, true, false],
    });
    const filledDeps = makeDeps(filled.prompter);
    await runSetupWizard(filledDeps.deps);
    expect(filledDeps.log.savedChannels[0]?.def.maxTokens).toBe(32_768);
    expect(filledDeps.log.registered[0]?.def.maxTokens).toBe(32_768);
    const filledConfirm = filled.recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    expect(filledConfirm.lines).toContain('输出上限：32768');
    expect(filledConfirm.lines?.join('\n')).not.toContain('单独声明'); // 覆盖表缺席不附注
  });

  it('坏值红字重问同一表单（errors.maxTokens 定句——非整数 / 小于 1,024 / 负数），二次好形通过；已录值带回', async () => {
    for (const bad of ['abc', '100', '1023', '-1', '1.5', '32,768']) {
      const { prompter, recorded } = makePrompter({
        select: ['__new_custom__', '__models_manual__'],
        form: [formAnswer({ maxTokens: bad }), formAnswer({ maxTokens: '1024' })],
        text: ['g1'],
        confirm: [false, true, false],
      });
      const { deps, log } = makeDeps(prompter);
      await runSetupWizard(deps);
      expect(recorded.forms, bad).toHaveLength(2); // 坏形不退出向导——重问同一表单
      expect(recorded.forms[1]?.errors, bad).toEqual({
        maxTokens: '输出上限须为不小于 1,024 的正整数（token 数），留空则按内置模型知识表匹配',
      });
      expect(recorded.forms[1]?.values, bad).toEqual(formAnswer({ maxTokens: bad })); // 坏值原样带回
      expect(log.savedChannels[0]?.def.maxTokens, bad).toBe(1_024); // 下界 1,024 恰好放行
    }
  });

  it('表单字段相：输出上限字段选填（无 required）+ placeholder + hint 两侧风险提示定句', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const field = recorded.forms[0]?.fields.find((f) => f.id === 'maxTokens');
    expect(field?.label).toBe('输出上限');
    expect(field?.required).toBeUndefined(); // 选填
    expect(field?.placeholder).toContain('留空');
    // 2026-12-13 内置模型知识表批：hint 改写——只断言结构与关键片段
    expect(field?.hint).toContain('留空');
    expect(field?.hint).toContain('内置模型知识表');
    expect(field?.hint).toContain('32,768 估算'); // 已收录推理模型未公布上限时按 32,768 估算
    expect(field?.hint).toContain('无法从名称推断'); // 覆盖家族规则推断，仅完全未知模型走 8,192 估算
    expect(field?.hint).toContain('8,192 估算'); // 仅未收录且无法推断的模型走估算
    expect(field?.hint).toContain('maxTokensByModel');
    expect(field?.hint).toContain('推理'); // 思考型模型提示
    expect(field?.hint).toContain('截断');
    expect(field?.hint).not.toContain('占位');
  });

  it('编辑重入回填现值；原值不动即保留（修前红：draft 不采该字段——编辑保存静默清除手编声明，R-3 丢键先例族）', async () => {
    const existing: CustomProviderDef = { ...EXISTING, maxTokens: 32_768 };
    const { prompter, recorded } = makePrompter({
      ...EDIT_SCRIPT,
      form: [editAnswer({ maxTokens: '32768' })], // 回填原值原样提交
    });
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(recorded.forms[0]?.values?.maxTokens).toBe('32768'); // 回填现值
    expect(log.savedChannels[0]?.def.maxTokens).toBe(32_768); // 保留
    expect(log.registered[0]?.def.maxTokens).toBe(32_768);
    const updateConfirm = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(updateConfirm.lines).toContain('输出上限：32768');
  });

  it('编辑路径清空 = 删键（留空改按内置模型知识表逐模型匹配——回执汇总命中/估算数）', async () => {
    const existing: CustomProviderDef = { ...EXISTING, maxTokens: 32_768 };
    const { prompter, recorded } = makePrompter(EDIT_SCRIPT); // editAnswer 缺省 maxTokens 留空
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def).not.toHaveProperty('maxTokens'); // 删键（非保留原值）
    expect(log.registered[0]?.def).not.toHaveProperty('maxTokens');
    const updateConfirm = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(updateConfirm.lines).toContain('输出上限：未填（0 个模型按内置模型知识表匹配、1 个按估算）');
  });

  it('按模型覆盖表透传 + 按终版模型清单修剪（修前红：buildDraft 显式枚举键不点名——编辑保存静默清除手编覆盖表）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      maxTokensByModel: { 'old-a': 16_384, 'old-b': 32_768 },
    };
    const { prompter } = makePrompter(EDIT_SCRIPT); // 清单换成 ['old-a']——old-b 的覆盖键被修剪
    const { deps, log } = makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(deps);
    expect(log.savedChannels[0]?.def.maxTokensByModel).toEqual({ 'old-a': 16_384 }); // 透传 + 修剪
    expect(log.registered[0]?.def.maxTokensByModel).toEqual({ 'old-a': 16_384 }); // 活注册腿同面
    // 清单未动（手填空录入沿用现清单）→ 覆盖表原样透传
    const keep = makePrompter({ ...EDIT_SCRIPT, text: [''] });
    const keepDeps = makeDeps(keep.prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(keepDeps.deps);
    expect(keepDeps.log.savedChannels[0]?.def.maxTokensByModel).toEqual({ 'old-a': 16_384, 'old-b': 32_768 });
    // 覆盖键全被移除 → 键不落（空表不写）
    const allGone = makePrompter({ ...EDIT_SCRIPT, text: ['new-x'] });
    const allGoneDeps = makeDeps(allGone.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(allGoneDeps.deps);
    expect(allGoneDeps.log.savedChannels[0]?.def).not.toHaveProperty('maxTokensByModel');
  });

  it('confirm 回执在覆盖表在场时如实：渠道级未填 → 命中/估算汇总 + 「另有 N 个模型单独声明」；已填 → 「N（另有 M 个模型单独声明）」', async () => {
    const existing: CustomProviderDef = { ...EXISTING, maxTokensByModel: { 'old-a': 16_384, 'old-b': 32_768 } };
    const blankCase = makePrompter({ ...EDIT_SCRIPT, text: [''] }); // 清单不动 → 覆盖表两条保留
    const blankDeps = makeDeps(blankCase.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(blankDeps.deps);
    const blankConfirm = blankCase.recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(blankConfirm.lines).toContain(
      '输出上限：未填（0 个模型按内置模型知识表匹配、0 个按估算）；另有 2 个模型单独声明',
    );
    // 已填 + 覆盖表在场（修剪后 1 条——text 换清单只留 old-a）
    const filledCase = makePrompter({ ...EDIT_SCRIPT, form: [editAnswer({ maxTokens: '16384' })] });
    const filledDeps = makeDeps(filledCase.prompter, {
      customChannels: { 'my-gw': { ...existing, maxTokens: 32_768 } },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(filledDeps.deps);
    const filledConfirm = filledCase.recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!;
    expect(filledConfirm.lines).toContain('输出上限：16384（另有 1 个模型单独声明）');
  });
});

describe('向导发现面（2026-12-10 清单发现批——表单发现开关 + 子菜单发现腿）', () => {
  /** 子菜单发现腿脚本体（my-gw 双模型 + 供血 key） */
  const DISCOVER_DEF: CustomProviderDef = {
    name: '既有网关',
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
    compat: { supportsStore: true },
    contextWindowByModel: { 'old-a': 65536 },
  };
  const discoverDeps = (
    prompter: WizardPrompter,
    overrides: Partial<SetupWizardDeps> = {},
  ): { deps: SetupWizardDeps; log: ReturnType<typeof makeDeps>['log'] } =>
    makeDeps(prompter, {
      customChannels: { 'my-gw': DISCOVER_DEF },
      currentApiKeyOf: (providerId) => (providerId === 'my-gw' ? 'sk-gw-current' : undefined),
      ...overrides,
    });

  it('表单发现开关（fetch 位）：表单后跳过二选直进拉取 + 新建候选全量默认勾 + confirm 落盘', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__'],
      form: [formAnswer({ modelsSource: 'fetch' })],
      multiselect: [['gw-a', 'gw-b'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter);
    await runSetupWizard(deps);
    // 直进拉取：二选问句（「模型清单」title）零出现
    expect(recorded.selects.some((s) => s.title === '模型清单')).toBe(false);
    expect(recorded.multiselects).toHaveLength(1);
    // 新建形候选全量默认勾（拉取即「我要这些」——保存仍走 confirm）
    expect(recorded.multiselects[0]?.preselect).toEqual(['gw-a', 'gw-b']);
    expect(log.savedChannels[0]?.def.models).toEqual(['gw-a', 'gw-b']);
  });

  it('表单发现开关缺省（choose）：既有二选行为零变化', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps } = makeDeps(prompter);
    await runSetupWizard(deps);
    expect(recorded.selects.some((s) => s.title === '模型清单')).toBe(true); // 二选仍在
    expect(recorded.forms[0]?.values?.['modelsSource']).toBe('choose');
  });

  it('子菜单发现腿透传：fetchModels 请求形 = 渠道 def baseUrl/协议 + 绑定行 key（透传测试）', async () => {
    const { prompter } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
      multiselect: [['gw-b'] as readonly string[]],
      confirm: [true],
    });
    const { deps, log } = discoverDeps(prompter, {
      fetchModels: (req) => {
        log.fetched.push({ baseUrl: req.baseUrl, protocol: req.protocol, apiKey: req.apiKey });
        return Promise.resolve({ kind: 'ok', models: ['old-a', 'gw-b'] } satisfies ChannelModelsResult);
      },
    });
    await runSetupWizard(deps);
    expect(log.fetched).toEqual([
      { baseUrl: 'https://gw.test/v1', protocol: 'openai-completions', apiKey: 'sk-gw-current' },
    ]);
  });

  it('子菜单发现腿加法并入：候选 = 仅新增清单、旧模型不出场不可移除；确认缺省否；旧清单原序 + 勾选新增追加；兄弟键与覆盖表全保留', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
      multiselect: [['gw-b'] as readonly string[]],
      confirm: [true],
    });
    const { deps, log } = discoverDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['old-a', 'gw-b'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    // 候选 = 新增清单（gw-b）——旧模型 old-a/old-b 不在候选即不可被移除
    expect(recorded.multiselects[0]?.items.map((i) => i.id)).toEqual(['gw-b']);
    expect(recorded.multiselects[0]?.preselect).toBeUndefined(); // 'none' 档——并入属显式勾选
    expect(recorded.multiselects[0]?.note).toContain('网关未返回 1 个（旧清单保留不删）');
    // 写入正门：confirm 缺省否（新增入口显式写盘——防回车误确认）
    const confirm = recorded.confirms.find((c) => c.title.includes('并入 my-gw'))!;
    expect(confirm.defaultYes).toBe(false);
    expect(confirm.lines?.join('\n')).toContain('旧清单原序全保留');
    expect(confirm.lines?.join('\n')).toContain('保留不删（移除走「编辑配置」）');
    // 并入律：旧清单原序在前 + 勾选新增追加；缺失项（old-b）保留不删
    expect(log.savedChannels[0]?.def.models).toEqual(['old-a', 'old-b', 'gw-b']);
    // 兄弟键与覆盖表全保留（加法零删除——R-3 丢键族防御 + 覆盖表键域全在旧清单内）
    expect(log.savedChannels[0]?.def.name).toBe('既有网关');
    expect(log.savedChannels[0]?.def.compat).toEqual({ supportsStore: true });
    expect(log.savedChannels[0]?.def.contextWindowByModel).toEqual({ 'old-a': 65536 });
    // 活注册（向导路立即生效——注册 def 同并入面）
    expect(log.registered[0]?.def.models).toEqual(['old-a', 'old-b', 'gw-b']);
  });

  it('子菜单发现腿内联失败：失败原因就地呈「重试/返回」二选——重试再拉、返回回子选单（不折中止零写盘）', async () => {
    const fetches: string[] = [];
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__', '__discover_retry__', '__discover_back__', undefined],
    });
    const { deps, log } = discoverDeps(prompter, {
      fetchModels: () => {
        fetches.push('call');
        return Promise.resolve({ kind: 'failed', message: '端点返回 401' } satisfies ChannelModelsResult);
      },
    });
    await runSetupWizard(deps);
    // 失败二选就地呈现（失败原因进 note——内联不折中止）
    const failureSelect = recorded.selects.find((s) => s.title === '发现失败')!;
    expect(failureSelect.note).toContain('端点返回 401');
    expect(failureSelect.items.map((i) => i.id)).toEqual(['__discover_retry__', '__discover_back__']);
    // 重试再拉（两次 fetch）+ 返回回子选单重问（末问 = 子选单——undefined 折中止收场）
    expect(fetches).toHaveLength(2);
    expect(recorded.selects.at(-1)?.title).toBe('自定义渠道 既有网关（my-gw）');
    expect(log.savedChannels).toEqual([]); // 零写盘
  });

  it('子菜单发现腿 seam 抛异常：折通用失败 reason 内联（原始错零透面）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__', '__discover_back__'],
    });
    const { deps } = discoverDeps(prompter, {
      fetchModels: () => {
        throw new Error('ECONNREFUSED 内部细节');
      },
    });
    await runSetupWizard(deps);
    const failureSelect = recorded.selects.find((s) => s.title === '发现失败')!;
    expect(failureSelect.note).toContain('拉取异常（网关或网络不可达）');
    expect(failureSelect.note).not.toContain('ECONNREFUSED'); // 原始错零透面
  });

  it('子菜单发现腿无 key：诚实 outro 指路「编辑配置」——零拉取零写盘', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
    });
    const { deps, log } = discoverDeps(prompter, { currentApiKeyOf: () => undefined });
    await runSetupWizard(deps);
    const outro = recorded.outros.find((o) => o.title === '无法发现')!;
    expect(outro.lines.join('\n')).toContain('没有可用的 API key');
    expect(outro.lines.join('\n')).toContain('编辑配置');
    expect(log.savedChannels).toEqual([]);
  });

  it('子菜单发现腿 esc 路由：勾选步 esc / 全不选 = 回子选单重问（零写盘）', async () => {
    // 勾选步 esc
    const back = makePrompter({
      select: ['custom:my-gw', '__entry_discover__', undefined],
      multiselect: [WIZARD_BACK],
    });
    const backDeps = discoverDeps(back.prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['old-a', 'gw-b'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(backDeps.deps);
    expect(back.recorded.selects.at(-1)?.title).toBe('自定义渠道 既有网关（my-gw）'); // 勾选步 esc → 回子选单重问
    expect(backDeps.log.savedChannels).toEqual([]);
    // 全不选 + enter = 取消不改动
    const empty = makePrompter({
      select: ['custom:my-gw', '__entry_discover__', undefined],
      multiselect: [[] as readonly string[]],
    });
    const emptyDeps = discoverDeps(empty.prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['old-a', 'gw-b'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(emptyDeps.deps);
    expect(emptyDeps.log.savedChannels).toEqual([]); // 取消零写盘
  });

  it('子菜单发现腿零新增：网关清单已全部收录 → 无新增 outro 如实（缺失保留注记）零写盘', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
    });
    const { deps, log } = discoverDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['old-a'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    const outro = recorded.outros.find((o) => o.title === '无新增模型')!;
    expect(outro.lines.join('\n')).toContain('清单有 1 个网关未返回——保留不删');
    expect(outro.lines.join('\n')).toContain('未写 settings.json');
    expect(log.savedChannels).toEqual([]);
  });

  it('子菜单发现腿可写 id 分流：含 "/" 组织式 id 不进候选（跳过计数附注）零落盘', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
      multiselect: [['gw-new'] as readonly string[]],
      confirm: [true],
    });
    const { deps, log } = discoverDeps(prompter, {
      customChannels: {
        'my-gw': { ...DISCOVER_DEF, models: ['old-a'] },
      },
      fetchModels: () =>
        Promise.resolve({ kind: 'ok', models: ['old-a', 'org/gw-x', 'gw-new'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    // 候选只有可写裸 id（org/gw-x 含 "/" 不进——写入即坏渠道条目）
    expect(recorded.multiselects[0]?.items.map((i) => i.id)).toEqual(['gw-new']);
    expect(recorded.multiselects[0]?.note).toContain('已跳过 1 个含 "/" 的 id');
    expect(log.savedChannels[0]?.def.models).toEqual(['old-a', 'gw-new']);
  });

  it('子菜单发现腿保存失败：诚实 outro 指路重试——零活注册', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['custom:my-gw', '__entry_discover__'],
      multiselect: [['gw-b'] as readonly string[]],
      confirm: [true],
    });
    const { deps, log } = discoverDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['old-a', 'gw-b'] } satisfies ChannelModelsResult),
      saveCustomChannel: () => ({ ok: false, text: '渠道配置写入失败（读写异常）' }),
    });
    await runSetupWizard(deps);
    const outro = recorded.outros.find((o) => o.title === '保存失败')!;
    expect(outro.lines.join('\n')).toContain('读写异常');
    expect(log.registered).toEqual([]); // 保存败零活注册
  });

  it('表单腿拉取候选可写 id 分流：multiselect 只收裸 id + 跳过计数附注（两路同判据）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_fetch__'],
      form: [formAnswer()],
      multiselect: [['gw-a'] as readonly string[]],
      confirm: [false, true, false],
    });
    const { deps, log } = makeDeps(prompter, {
      fetchModels: () => Promise.resolve({ kind: 'ok', models: ['gw-a', 'org/gw-b'] } satisfies ChannelModelsResult),
    });
    await runSetupWizard(deps);
    expect(recorded.multiselects[0]?.items.map((i) => i.id)).toEqual(['gw-a']);
    expect(recorded.multiselects[0]?.note).toContain('已跳过 1 个含 "/" 的 id');
    expect(log.savedChannels[0]?.def.models).toEqual(['gw-a']);
  });
});

/* ---------------- 2026-12-13 内置模型知识表批（07 §4.1 向导条——回执汇总 / input 两键透传） ---------------- */

describe('2026-12-13 内置模型知识表批：保存回执汇总命中/估算数 + 输入模态两键透传修剪', () => {
  /** 既有渠道（编辑重入基线） */
  const EXISTING: CustomProviderDef = {
    protocol: 'openai-completions',
    baseUrl: 'https://gw.test/v1',
    models: ['old-a', 'old-b'],
  };
  /** 编辑重入脚本（清单不动——手填空录入沿用现清单） */
  const EDIT_KEEP: {
    select: SelectAnswer[];
    form: FormAnswer[];
    text: TextAnswer[];
    confirm: ConfirmAnswer[];
  } = {
    select: ['custom:my-gw', '__entry_edit__', '__models_manual__'],
    form: [editAnswer()],
    text: [''],
    confirm: [false, true, false],
  };
  const CURRENT_KEY = (): string => 'sk-gw-current';

  it('回执按草稿模型清单汇总（修前红：笼统「未填（按 128K）」不区分模型）：知识表命中数与走估算数逐项独立计数', async () => {
    // 清单 = 2 枚知识表收录（glm-5.4 / gpt-5-pro）+ 1 枚未收录（acme-unknown）+ 1 枚家族规则命中（gpt-5.9）
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['glm-5.4, gpt-5-pro, acme-unknown, gpt-5.9'],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const confirm = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!;
    const lines = confirm.lines ?? [];
    // 上下文：3 命中（2 精确 + 1 家族）/ 1 估算
    expect(lines).toContain('上下文窗口：未填（3 个模型按内置模型知识表匹配、1 个按估算）');
    // 输出：3 命中 / 1 估算（gpt-5.9 家族 out 非 null 计命中）
    expect(lines).toContain('输出上限：未填（3 个模型按内置模型知识表匹配、1 个按估算）');
    // 用户面措辞：机制词「占位」不入面；旧绝对化回执退役
    expect(lines.join('\n')).not.toContain('占位');
    expect(lines.join('\n')).not.toContain('按 128K');
    expect(lines.join('\n')).not.toContain('按 8,192 估算');
  });

  it('回执计数剥离渠道级声明只看按模型声明与知识表（渠道级一填不得令全部模型显示命中）', async () => {
    // 渠道级 contextWindow 已填 → 回执走「上下文窗口：N」形（不汇总）；输出上限未填 → 汇总时剥离渠道级不适用
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer({ contextWindow: '200000' })],
      text: ['glm-5.4, acme-unknown'],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const lines = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!.lines ?? [];
    expect(lines).toContain('上下文窗口：200000'); // 已填形如实回显
    // 输出上限未填：glm-5.4 命中、acme-unknown 估算（渠道级 contextWindow 在场不影响输出上限计数）
    expect(lines).toContain('输出上限：未填（1 个模型按内置模型知识表匹配、1 个按估算）');
  });

  it('覆盖表单独声明与知识表命中 / 估算三互斥计数（不重复计入知识表命中）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      models: ['glm-5.4', 'old-a', 'old-b'],
      contextWindowByModel: { 'old-a': 64_000 },
      maxTokensByModel: { 'old-b': 8_192 },
    };
    const { prompter, recorded } = makePrompter(EDIT_KEEP);
    await runSetupWizard(
      makeDeps(prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY }).deps,
    );
    const lines = recorded.confirms.find((c) => c.title.includes('更新自定义渠道'))!.lines ?? [];
    // glm-5.4 命中知识表（1）、old-a 单独声明（1）、old-b 走估算（1）——三互斥之和 = 3
    expect(lines).toContain('上下文窗口：未填（1 个模型按内置模型知识表匹配、1 个按估算）；另有 1 个模型单独声明');
    expect(lines).toContain('输出上限：未填（1 个模型按内置模型知识表匹配、1 个按估算）；另有 1 个模型单独声明');
  });

  it('模型清单为空：回执不带汇总（零模型不构成「0 命中 0 估算」噪声）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: [''],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const lines = recorded.confirms.find((c) => c.title.includes('保存自定义渠道'))!.lines ?? [];
    expect(lines).toContain('上下文窗口：未填');
    expect(lines).toContain('输出上限：未填');
    expect(lines.join('\n')).not.toContain('0 个模型');
  });

  it('输入模态两键透传 + 覆盖表按终版模型清单修剪（修前红：buildDraft 显式枚举键不点名——编辑保存静默清除手编 input / inputByModel）', async () => {
    const existing: CustomProviderDef = {
      ...EXISTING,
      input: ['text', 'image'],
      inputByModel: { 'old-a': ['text'], 'old-b': ['image', 'text'] },
    };
    // 清单换成 ['old-a']——old-b 的覆盖键被修剪；渠道级 input 原样透传
    const pruned = makePrompter({ ...EDIT_KEEP, text: ['old-a'] });
    const prunedDeps = makeDeps(pruned.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(prunedDeps.deps);
    expect(prunedDeps.log.savedChannels[0]?.def.input).toEqual(['text', 'image']);
    expect(prunedDeps.log.savedChannels[0]?.def.inputByModel).toEqual({ 'old-a': ['text'] });
    expect(prunedDeps.log.registered[0]?.def.inputByModel).toEqual({ 'old-a': ['text'] }); // 活注册腿同面
    // 清单未动 → 两键原样透传（覆盖表子键产出规范序副本）
    const keep = makePrompter(EDIT_KEEP);
    const keepDeps = makeDeps(keep.prompter, { customChannels: { 'my-gw': existing }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(keepDeps.deps);
    expect(keepDeps.log.savedChannels[0]?.def.input).toEqual(['text', 'image']);
    expect(keepDeps.log.savedChannels[0]?.def.inputByModel).toEqual({ 'old-a': ['text'], 'old-b': ['text', 'image'] });
    // 覆盖键全被移除 → 键不落（空表不写）；渠道级 input 仍透传
    const allGone = makePrompter({ ...EDIT_KEEP, text: ['new-x'] });
    const allGoneDeps = makeDeps(allGone.prompter, {
      customChannels: { 'my-gw': existing },
      currentApiKeyOf: CURRENT_KEY,
    });
    await runSetupWizard(allGoneDeps.deps);
    expect(allGoneDeps.log.savedChannels[0]?.def).not.toHaveProperty('inputByModel');
    expect(allGoneDeps.log.savedChannels[0]?.def.input).toEqual(['text', 'image']);
    // 既有渠道无 input 两键 → 保存后不凭空落键
    const none = makePrompter(EDIT_KEEP);
    const noneDeps = makeDeps(none.prompter, { customChannels: { 'my-gw': EXISTING }, currentApiKeyOf: CURRENT_KEY });
    await runSetupWizard(noneDeps.deps);
    expect(noneDeps.log.savedChannels[0]?.def).not.toHaveProperty('input');
    expect(noneDeps.log.savedChannels[0]?.def).not.toHaveProperty('inputByModel');
  });

  it('向导表单不新增输入模态输入项（首批维持既有字段集——两键供手编 settings.json）', async () => {
    const { prompter, recorded } = makePrompter({
      select: ['__new_custom__', '__models_manual__'],
      form: [formAnswer()],
      text: ['g1'],
      confirm: [false, true, false],
    });
    await runSetupWizard(makeDeps(prompter).deps);
    const ids = recorded.forms[0]?.fields.map((f) => f.id) ?? [];
    expect(ids).not.toContain('input');
    expect(ids).not.toContain('inputByModel');
    // 既有字段集原样在场（零回归）
    for (const id of ['id', 'protocol', 'baseUrl', 'apiKey', 'modelsSource', 'name', 'contextWindow', 'maxTokens']) {
      expect(ids, id).toContain(id);
    }
  });
});
