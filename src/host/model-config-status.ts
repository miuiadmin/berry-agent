/**
 * host/model-config-status（2026-12-11 模型配置状态面批——批 1 落码）。
 *
 * 模型配置单一状态读面（04 §5 同批注 + plans/model-config 总设计 §4）：
 * 渠道定义、凭证绑定、生效模型、数据目录四散状态一次读齐——人读行文与
 * JSON 档同源派生。**纯读零装配**：不开运行时、不装载插件、settings 零写；
 * 凭证库文件缺席不开库（零创建副作用——status 是体检不是治疗，坏态如实
 * 呈报退出码仍 0）。
 *
 * 判定单源（与失败面同判据，防两套口径漂移）：
 * - 生效模型 = env `BERRY_AGENT_MODEL` > settings `defaultModel` > 随包常量
 *   （`resolveDefaultModelSpec` 同序；注入位不在状态面射程——状态面回答
 *   「新起一个 CLI 进程会看到什么」）；
 * - 三成因指路 = llm 域 `modelResolutionHint` 同函数同文案（状态面是主动
 *   体检，失败面是被动指路——同一分叉）；
 * - 凭证绑定态 = `createModelBindingResolver` 胜出序（与请求期供血同判据）；
 * - 渠道注册态三值 = 已注册（读侧投影在场）/ 读侧丢条（原始面在场、投影
 *   缺席——读侧告警已点名）/ 撞名（撞 pi-ai 内置目录 id——boot 拒注形）。
 *
 * 凭证值零外泄：绑定行只取布尔态与来源（env 键名 / 绑定行计数），解密值
 * 不入结构化形（JSON 档供聚合端编程消费——泄密面零扩大）。
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  builtinProviderIds,
  createLlmRuntime,
  modelResolutionHint,
  resolveDefaultModelSpec,
  type CustomProviderDef,
  type ModelResolutionContext,
} from '../llm/index.js';
import { DEFAULT_DATA_DIR_BASENAME, MEMORY_DB_PATH, openStoreReadonly } from '../persist/index.js';

import { displayBaseUrlOf } from './channel-models-fetch.js';
import { providerApiKeyEnvNames } from './conversation-stack.js';
import { createModelBindingResolver } from './model-binding.js';
import {
  readHostSettings,
  readModelResolutionContext,
  readRawCustomProviders,
  SETTINGS_BASENAME,
} from './settings-store.js';

/** 凭证库注入面（绑定行扫描——listCredentialProviders/getCredential 两法） */
export type StatusStoreFace = Parameters<typeof createModelBindingResolver>[0];

/** 渠道逐行（状态面——协议/地址/模型数/绑定态/注册态三值） */
export interface ModelConfigChannelRow {
  readonly id: string;
  /** 协议原值（读侧丢条形仍呈原文——诊断要说「文件里实际有什么」） */
  readonly protocol: string;
  /** baseUrl 显示面（query 剥除——query 内嵌凭证形不进状态面） */
  readonly baseUrl?: string;
  readonly modelCount: number;
  readonly apiKeyBound: boolean;
  readonly state: 'registered' | 'dropped' | 'builtin-collision';
}

/** 生效模型位（解析序 env > settings defaultModel > 随包常量） */
export interface EffectiveModelStatus {
  readonly spec: string;
  readonly source: 'env' | 'settings' | 'default';
  readonly resolvable: boolean;
  /** 不可用时的三成因指路（modelResolutionHint 同源——与失败面同文案） */
  readonly guidance?: string;
}

/** 官方渠道凭证就绪点名（env 键 ∨ 绑定行胜出——来源如实分立） */
export interface BuiltinCredentialReadyRow {
  readonly provider: string;
  readonly via: 'env' | 'binding';
}

/** 状态面结构化形（人读行文与 JSON 档同一单源——防两套口径漂移） */
export interface ModelConfigStatus {
  readonly dataDir: string;
  /** 目录来源（2026-12-11 多开与指纹批：'flag' = `--data-dir` 逐次显式位） */
  readonly dataDirSource: 'flag' | 'env' | 'default';
  readonly settingsPath: string;
  readonly settingsExists: boolean;
  /** false = 整文件坏形（读侧已降级 {}；告警原文在 settingsWarnings） */
  readonly settingsHealthy: boolean;
  readonly settingsWarnings: readonly string[];
  readonly effectiveModel: EffectiveModelStatus;
  readonly channels: readonly ModelConfigChannelRow[];
  readonly builtinCredentialReady: readonly BuiltinCredentialReadyRow[];
  /** 凭证绑定行总数（meta.modelProvider 在场的行——原始扫描计数） */
  readonly credentialBindingRows: number;
  /** 凭证库文件在场与否（缺席形不开库——零创建副作用） */
  readonly dbAvailable: boolean;
  readonly nextSteps: readonly string[];
}

/**
 * 模型解析判定（导出单源——status 状态面与 set 写径前置执法共用）：
 * provider 注册 = 自定义投影在场 ∨ 内置目录 id；模型在册 = 条目清单 ∨
 * 内置目录 getModel；不可用时指路 = modelResolutionHint 同函数同文案
 * （三成因分叉——目录隔离 / 渠道未定义 / 模型 id 缺席）。
 */
export function modelResolutionVerdict(dataDir: string, modelSpec: string): { resolvable: boolean; guidance?: string } {
  const absolute = resolve(dataDir);
  const projected = readHostSettings(absolute, { warn: () => {} }).settings.customProviders ?? {};
  return resolutionVerdictWith(absolute, projected, modelSpec);
}

/** 判定实现（投影已读的调用位复用——status 不双读文件） */
function resolutionVerdictWith(
  dataDir: string,
  projected: Record<string, CustomProviderDef>,
  spec: string,
): { resolvable: boolean; guidance?: string } {
  const builtinSet = new Set(builtinProviderIds());
  const runtime = createLlmRuntime(); // 内置目录零装配查询位（不注册自定义——判定分支自带）
  const slash = spec.indexOf('/');
  if (slash <= 0 || slash === spec.length - 1) return { resolvable: false };
  const provider = spec.slice(0, slash);
  const id = spec.slice(slash + 1);
  const customEntry = projected[provider];
  const providerRegistered = builtinSet.has(provider) || customEntry !== undefined;
  const modelInCatalog = builtinSet.has(provider)
    ? runtime.models.getModel(provider, id) !== undefined
    : customEntry !== undefined && customEntry.models.includes(id);
  if (providerRegistered && modelInCatalog) return { resolvable: true };
  // 三成因指路同源（与失败面同一函数——目录隔离/渠道未定义/id 缺席分叉）
  const context: ModelResolutionContext = {
    ...readModelResolutionContext(dataDir, spec),
    providerRegisteredInCatalog: providerRegistered,
    modelInProviderCatalog: modelInCatalog,
  };
  const guidance = modelResolutionHint(spec, context);
  return { resolvable: false, ...(guidance !== undefined ? { guidance } : {}) };
}

/**
 * 状态读面主函数。纯读：不开运行时不装插件零写盘；store 注入位由入口传
 * （库缺席传 undefined——绑定态恒 false、计数 0，不隐式开库）。
 *
 * @param dataDir 当前数据目录（入口已解析——env 梯子归入口）
 * @param env env 面（BERRY_AGENT_MODEL 与官方渠道 env 键判据——测试隔离注入位）
 * @param dataDirSource 目录来源（`--data-dir` 逐次位 ∨ env 覆盖 ∨ 默认——入口判，本面只呈现）
 * @param store 凭证库读面（缺席 = 库文件不在场——不隐式开库）
 */
export function readModelConfigStatus(
  dataDir: string,
  env: Record<string, string | undefined>,
  dataDirSource: 'flag' | 'env' | 'default',
  store?: StatusStoreFace,
): ModelConfigStatus {
  const absolute = resolve(dataDir);
  const settingsPath = join(absolute, SETTINGS_BASENAME);

  // 投影面 + 读侧告警收集（丢条/坏值点名原文入状态——诚实呈报非静默）
  const settingsWarnings: string[] = [];
  const load = readHostSettings(absolute, { warn: (message) => settingsWarnings.push(message) });

  // 生效模型（resolveDefaultModelSpec 同序复算 + 来源位另计——注入位不在射程）
  const durableSpec = load.settings.defaultModel;
  const envSpec = env.BERRY_AGENT_MODEL;
  const spec = resolveDefaultModelSpec(env, durableSpec);
  const source: 'env' | 'settings' | 'default' =
    envSpec !== undefined && envSpec !== ''
      ? 'env'
      : durableSpec !== undefined && durableSpec !== ''
        ? 'settings'
        : 'default';

  // 解析判定（单源导出 modelResolutionVerdict——status 与 set 共用）
  const projected = load.settings.customProviders ?? {};
  const verdict = resolutionVerdictWith(absolute, projected, spec);
  const resolvable = verdict.resolvable;
  const guidance = verdict.guidance;

  // 内置目录 id 集（渠道注册态三值判定位——撞名拒注形）
  const builtinSet = new Set(builtinProviderIds());

  // 凭证绑定面（胜出序单源——与请求期供血同判据；库缺席恒无绑定）
  const bindingRows = scanBindingRows(store);
  const resolver = store !== undefined ? createModelBindingResolver(store, () => {}) : undefined;

  // 渠道逐条（原始面键序——要说「文件里实际有什么」）
  const raw = readRawCustomProviders(absolute);
  const rawEntries = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : undefined;
  const channels: ModelConfigChannelRow[] = [];
  for (const [id, rawEntry] of Object.entries(rawEntries ?? {})) {
    const record =
      typeof rawEntry === 'object' && rawEntry !== null && !Array.isArray(rawEntry)
        ? (rawEntry as Record<string, unknown>)
        : undefined;
    const protocol = record !== undefined ? String(record['protocol'] ?? '（协议未填）') : '（条目形异常）';
    const baseUrlRaw =
      record !== undefined && typeof record['baseUrl'] === 'string' ? (record['baseUrl'] as string) : undefined;
    const modelsRaw =
      record !== undefined && Array.isArray(record['models']) ? (record['models'] as unknown[]) : undefined;
    const modelCount = modelsRaw !== undefined ? modelsRaw.filter((m) => typeof m === 'string').length : 0;
    const state: ModelConfigChannelRow['state'] = builtinSet.has(id)
      ? 'builtin-collision'
      : projected[id] !== undefined
        ? 'registered'
        : 'dropped';
    channels.push({
      id,
      protocol,
      ...(baseUrlRaw !== undefined ? { baseUrl: displayBaseUrlOf(baseUrlRaw) } : {}),
      modelCount,
      apiKeyBound: resolver !== undefined ? resolver(id) !== undefined : false,
      state,
    });
  }

  // 官方渠道凭证就绪点名（env 键非空 ∨ 绑定行胜出——只列有据者）
  const builtinCredentialReady: BuiltinCredentialReadyRow[] = [];
  for (const provider of builtinProviderIds()) {
    const viaEnv = providerApiKeyEnvNames(provider).some((key) => env[key] !== undefined && env[key] !== '');
    const viaBinding = resolver !== undefined && resolver(provider) !== undefined;
    if (viaEnv) builtinCredentialReady.push({ provider, via: 'env' });
    else if (viaBinding) builtinCredentialReady.push({ provider, via: 'binding' });
  }

  const status: ModelConfigStatus = {
    dataDir: absolute,
    dataDirSource,
    settingsPath,
    settingsExists: existsSync(settingsPath),
    settingsHealthy: load.healthy,
    settingsWarnings,
    effectiveModel: {
      spec,
      source,
      resolvable,
      ...(guidance !== undefined ? { guidance } : {}),
    },
    channels,
    builtinCredentialReady,
    credentialBindingRows: bindingRows,
    dbAvailable: store !== undefined,
    nextSteps: nextStepsOf(settingsWarnings.length, channels, builtinCredentialReady.length),
  };
  return status;
}

/** 绑定行原始计数（meta.modelProvider 在场的行——不解密零泄值） */
function scanBindingRows(store: StatusStoreFace | undefined): number {
  if (store === undefined) return 0;
  try {
    return store.listCredentialProviders().filter((row) => {
      const meta = row.meta;
      return (
        typeof meta === 'object' && meta !== null && typeof (meta as Record<string, unknown>).modelProvider === 'string'
      );
    }).length;
  } catch {
    return 0; // 库读失败折零计数（诚实面由入口告警承载——状态面不炸）
  }
}

/** 下一步指路（动态三则——体检与治疗分立：指路不代改；成因指路已在当前模型行呈现不重复） */
function nextStepsOf(
  warningCount: number,
  channels: readonly ModelConfigChannelRow[],
  builtinReadyCount: number,
): readonly string[] {
  const steps: string[] = [];
  const missingKey = channels.some((row) => row.state === 'registered' && !row.apiKeyBound);
  if (missingKey)
    steps.push(
      '录 API key：berry credentials add <名> <key> --model-provider <渠道id>（TUI 内 /setup 或 /credentials 同效）',
    );
  if (channels.length > 0)
    steps.push('并入网关新模型：berry models discover <渠道id> [--apply]（纯读预览，--apply 才写盘）');
  if (builtinReadyCount === 0 && channels.length === 0)
    steps.push('配置第一个渠道：/setup 向导，或手编 settings.json 的 customProviders');
  if (warningCount > 0) steps.push(`读侧告警 ${warningCount} 条（见上）——按点名修复 settings.json`);
  if (steps.length === 0) steps.push('模型配置就绪——/model 或 /setup 可切换模型');
  return steps;
}

/** 人读行文（行序：目录 → 当前模型 → 渠道 → 官方就绪 → 凭证行 → 告警 → 下一步） */
export function renderModelConfigStatus(status: ModelConfigStatus): readonly string[] {
  const lines: string[] = [];
  // 三来源如实分档（'flag' 形修前会谎标「默认目录」——用户显式选了目录却被
  // 告知「默认」，多开切换场景直接误导）
  const dirNote =
    status.dataDirSource === 'flag'
      ? `数据目录：${status.dataDir}（--data-dir 指定）`
      : status.dataDirSource === 'env'
        ? `数据目录：${status.dataDir}（BERRY_AGENT_DATA_DIR 覆盖；默认 ${join(homedir(), DEFAULT_DATA_DIR_BASENAME)}）`
        : `数据目录：${status.dataDir}（默认目录）`;
  const settingsNote = status.settingsExists
    ? status.settingsHealthy
      ? '——settings.json 在场'
      : '——settings.json 解析失败（读侧已降级空配置；修复前回写拒）'
    : '——settings.json 不存在';
  lines.push(`${dirNote}${settingsNote}`);
  const modelNote = status.effectiveModel.resolvable ? '当前模型可用' : '当前模型不可用';
  const sourceNote =
    status.effectiveModel.source === 'env'
      ? 'BERRY_AGENT_MODEL'
      : status.effectiveModel.source === 'settings'
        ? 'settings.json defaultModel'
        : '随包常量';
  lines.push(`当前模型：${status.effectiveModel.spec}（${sourceNote}）——${modelNote}`);
  if (status.effectiveModel.guidance !== undefined) lines.push(`  ${status.effectiveModel.guidance}`);
  lines.push(status.channels.length > 0 ? `自定义渠道（${status.channels.length} 条）：` : '自定义渠道：无');
  for (const row of status.channels) {
    const keyNote = row.apiKeyBound ? 'API key 已绑定' : '无 API key（凭证行未绑定）';
    const stateNote =
      row.state === 'builtin-collision'
        ? '——撞内置渠道 id，启动拒注（换 id 或删除该条）'
        : row.state === 'dropped'
          ? '——读侧丢条（见读侧告警）'
          : '';
    lines.push(
      `  ${row.id}  ${row.protocol}${row.baseUrl !== undefined ? `  ${row.baseUrl}` : ''}  ${row.modelCount} 个模型  ${keyNote}${stateNote}`,
    );
  }
  if (status.builtinCredentialReady.length > 0) {
    const parts = status.builtinCredentialReady.map((row) =>
      row.via === 'env' ? `${row.provider}（env 变量）` : `${row.provider}（凭证绑定行）`,
    );
    lines.push(`官方渠道凭证就绪：${parts.join('、')}`);
  }
  lines.push(
    status.dbAvailable
      ? `凭证绑定行：${status.credentialBindingRows} 行`
      : '凭证绑定行：0 行（凭证库不在场——尚未初始化）',
  );
  if (status.settingsWarnings.length > 0) {
    lines.push(`读侧告警（${status.settingsWarnings.length} 条）：`);
    for (const warning of status.settingsWarnings) lines.push(`  · ${warning}`);
  }
  lines.push('下一步：');
  for (const step of status.nextSteps) lines.push(`  · ${step}`);
  return lines;
}

/** JSON 档（结构化形直出——与 render 同一 ModelConfigStatus 单源） */
export function modelConfigStatusJson(status: ModelConfigStatus): string {
  return JSON.stringify(status, null, 2);
}

/**
 * 库文件在场探测 + 只读开库（2026-12-11 对抗审查清偿批——05 §537「只读诊断
 * 例外」兑现）：persist `openStoreReadonly`（不迁移不修权限不造密钥；密钥
 * 缺席或只读打开失败返 undefined——绑定态按未初始化如实呈报，**不降级为
 * 写开**：诊断面不得触碰被诊断物）。库文件缺席同样返 undefined（零创建）。
 */
export function openStatusStore(
  dataDir: string,
  dbPath: string,
  warn: (message: string) => void = () => {},
): { store: StatusStoreFace; close: () => Promise<void> } | undefined {
  // ':memory:' 哨兵（增量审查 MINOR 4 清偿 + 终审 M2）：内存库无持久绑定可
  // 读——缺席形 + 如实 warn（修前 existsSync(':memory:') 按当前目录撞名与否
  // 随机分叉；静默缺席令调用方「原因见上方告警」落空）
  if (dbPath === MEMORY_DB_PATH) {
    warn("[persist] 库路径为 ':memory:'（内存库）——无持久绑定可读，绑定态按未初始化呈报");
    return undefined;
  }
  if (!existsSync(dbPath)) return undefined;
  const store = openStoreReadonly({ dbPath, dataDir, warn });
  return store === undefined ? undefined : { store, close: () => Promise.resolve(store.close()) };
}
