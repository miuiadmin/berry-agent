/**
 * host/models-cmd — `models` 子命令族 CLI 入口（2026-12-10 模型解析指路与
 * 清单发现批——04 §9 ⑥ 同批注为键面真源、07 §5 命令族行为呈现行）。
 *
 * `berry models discover <channelId> [--apply]`：对 openai 兼容自定义渠道拉
 * `GET {baseUrl}/models`，打印完整候选与差异两列（新增 = 网关有、清单未
 * 收录 / 缺失 = 清单已收录、网关未返回——保留不删）；**纯读发现不写盘**，
 * `--apply` 才写 settings（写侧合并基 = 原始文件 readRawCustomProviders
 * 单源——2026-09-29 写侧合并律：手编兄弟条目与条目内兄弟键原样透传）。
 *
 * 鉴权走凭证表绑定行（`--model-provider <id>` 录入位——胜出解析单源
 * host/model-binding 共享件）——**key 不写 settings、不入渠道 headers**
 * （headers 不得含鉴权材料既有律）。
 *
 * 网络返回后重读（P1 复审加固）：差异与合并基在拉取返回后**重读原始
 * settings** 再算——拉取窗内 settings 并发改动（渠道被移除/协议翻形/
 * baseUrl 改动）如实退 1 指路重跑，陈化合并基不得覆写并发改动。
 *
 * 输出面泄密防御（P1 复审加固）：**URL 零输出**（渠道名即锚——baseUrl 的
 * userinfo/query/片段可能携凭证形，输出面整体不呈 URL）；候选经可写 id 分流
 * （含 "/" 组织式 id 跳过点名——写入即坏渠道条目）；注入 fetch 抛出的原始
 * 错误由 llm 域折通用句（原始网络错零透面）；SSRF 守卫拒（WEB_ 族）折**固定
 * 文案**直透——BaseError 原始 message 可能携地址/URL 细节，不透人面。
 *
 * 零装配直开库（credentials 读腿同形）：不开运行时、不占单活跃机标记、
 * 不装载插件——短命发现动词不是第二宿主实例。发现本体 = llm 域
 * discoverChannelModels（注入 SSRF 守卫包裹的 fetch——HTTP 归 host 侧，
 * llm 域零网络；守卫必经无豁免）。
 *
 * 退出码：0 成功（含零差异——清单已同步非失败）/ 1 执行失败（渠道未定义、
 * 协议不支持、凭证行缺席、网关失败、发现期间 settings 并发改动——结算
 * 文本已含原因）。用法错归解析层（exit 2）。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stdout as processStdout, stderr as processStderr } from 'node:process';

import { BaseError } from '../contracts/index.js';
import { DEFAULT_DB_BASENAME, MEMORY_DB_PATH, resolveDataDir } from '../persist/index.js';
import {
  createCustomChannelProvider,
  createLlmRuntime,
  createStreamFn,
  diffChannelModels,
  discoverChannelModels,
  mergeDiscoveredModels,
  builtinProviderIds,
  resolveDefaultModelSpec,
  unregisterCustomProviderDef,
  type CustomProviderDef,
  type LlmRuntime,
  type ModelsFetchLike,
  type Provider,
} from '../llm/index.js';
import { createSsrfGuardedFetch, pinnedFetch, type DnsResolver, type FetchLike } from '../../plugins/web/index.js';

import { readHostSettings, readRawCustomProviders, SETTINGS_BASENAME, tryWriteHostSettings } from './settings-store.js';
// 可写模型 id 分流（两路共用判据单源——含 "/" 的组织式 id 不进候选）
import { splitWritableModelIds } from './channel-models-fetch.js';
import { providerApiKeyEnvNames, SETUP_PROBE_TIMEOUT_MS } from './conversation-stack.js';
import { createModelBindingResolver } from './model-binding.js';
import {
  modelConfigStatusJson,
  modelResolutionVerdict,
  openStatusStore,
  readModelConfigStatus,
  renderModelConfigStatus,
  type StatusStoreFace,
} from './model-config-status.js';

/**
 * 子命令形（cli 解析与命令语义共用——单源再导出于 cli.ts）。
 * status（2026-12-11 模型配置状态面批）：零参状态读面 + `--json` 结构化档。
 */
export type ModelsCommand =
  | { readonly sub: 'discover'; readonly channel: string; readonly apply: boolean }
  | { readonly sub: 'status'; readonly json: boolean }
  | { readonly sub: 'test'; readonly target: string }
  | { readonly sub: 'set'; readonly model: string }
  | { readonly sub: 'list'; readonly provider?: string; readonly json: boolean };

/**
 * 数据目录解析（env 一致性——2026-12-11 对抗审查清偿）：显式注入位 > 注入
 * env 梯子 > process env 梯子（resolveDataDir 单源缺省）。修前 resolveDataDir
 * 只读 process.env——注入 env 形下目录与来源判定分叉。
 */
function dataDirOf(env: Record<string, string | undefined>, injected?: string): string {
  if (injected !== undefined) return injected;
  const fromEnv = env.BERRY_AGENT_DATA_DIR;
  return fromEnv !== undefined && fromEnv.trim() !== '' ? fromEnv : resolveDataDir();
}

/**
 * 库路径解析（同律）：显式注入位 > 注入 env 的 BERRY_AGENT_DB_PATH（含
 * ':memory:' 哨兵直通）> 数据目录内缺省名（resolveDatabasePathIn 语义镜像
 * ——该函数只读 process.env，注入 env 形须本地镜像）。
 */
function dbPathOf(env: Record<string, string | undefined>, dataDir: string, injected?: string): string {
  if (injected !== undefined) return injected;
  const fromEnv = env.BERRY_AGENT_DB_PATH;
  return fromEnv !== undefined && fromEnv.trim() !== '' ? fromEnv : join(dataDir, DEFAULT_DB_BASENAME);
}

/**
 * 目录来源判定（对抗审查清偿）：'env' 仅当生效目录确实来自 env 梯子——
 * 显式注入 dataDir 与 env 同值视同 env 来源；显式注入独有值不谎标 env。
 */
function dataDirSourceOf(env: Record<string, string | undefined>, effectiveDir: string): 'env' | 'default' {
  const fromEnv = env.BERRY_AGENT_DATA_DIR;
  if (fromEnv === undefined || fromEnv.trim() === '') return 'default';
  return effectiveDir === fromEnv ? 'env' : 'default';
}

/** 入口选项（main 分派接线 + 测试注入面） */
export interface ModelsEntryOptions {
  /** 数据目录（缺省 resolveDataDir()——env 梯子 BERRY_AGENT_DATA_DIR 由此接通） */
  readonly dataDir?: string;
  /**
   * 目录来源（2026-12-11 多开与指纹批）：'flag' = 调用方经 `--data-dir` 显式位
   * 传入。缺席时按 env 梯子自判（旧语义）；在场即照实呈报——修前 status 把
   * `--data-dir` 指定的目录谎标「默认目录」。
   */
  readonly dataDirSource?: 'flag' | 'env' | 'default';
  /** 库文件路径（缺省三级梯子；显式 dataDir 在场时锚定该目录——唯
   * BERRY_AGENT_DB_PATH tier-2 env 恒赢；测试隔离注入位） */
  readonly dbPath?: string;
  /** 输出面（缺省 process.stdout——测试注入） */
  readonly writeOut?: (text: string) => void;
  /** 错误面（缺省 process.stderr——测试注入） */
  readonly writeErr?: (text: string) => void;
  /** fetch 注入位（缺省 SSRF 守卫包裹的 pinnedFetch——测试 mock HTTP 桩） */
  readonly fetchImpl?: FetchLike;
  /** DNS 解析注入位（SSRF 守卫私网判定的测试注入面） */
  readonly resolveDns?: DnsResolver;
  /** env 面（status 读面用——BERRY_AGENT_MODEL 与官方渠道 env 键判据；缺省 process.env，测试隔离注入位） */
  readonly env?: Record<string, string | undefined>;
  /** 模型层注入位（test/list 的测试 seam——faux provider 整体替代内置目录，零真网络） */
  readonly providers?: readonly Provider[];
  /** 探针帽（test 用——缺省向导探针同值 15s；测试注小帽防慢例） */
  readonly probeTimeoutMs?: number;
}

/** models 子命令族主入口。返回进程退出码（0 报告成功含坏态 / 1 执行失败；用法错归解析层退 2） */
export async function runModelsEntry(sub: ModelsCommand, options: ModelsEntryOptions = {}): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  if (sub.sub === 'status') return runStatus(sub, options, out, err);
  if (sub.sub === 'test') return runTest(sub, options, out, err);
  if (sub.sub === 'set') return runSet(sub, options, out, err);
  if (sub.sub === 'list') return runList(sub, options, out, err);
  if (sub.sub !== 'discover') {
    // 解析层闭集执法后不可达（防御位——as 收口保联合窄化，诚实退 1 非崩）
    const unknown = sub as { sub: string };
    err(`未知 models 子命令：${unknown.sub}`);
    return 1;
  }
  const dataDir = dataDirOf(options.env ?? process.env, options.dataDir);
  return runDiscover(sub.channel, sub.apply, dataDir, options, out, err);
}

/**
 * 渠道条目读取形（受理判定〔①〕与网络返回后重读〔④〕两腿共用——原始面
 * readRawCustomProviders 供数）。'absent' 携现有渠道 id 清单（指路文案用）；
 * 'protocol' 携协议原值（非 openai-completions 全折——含条目非对象坏形）。
 */
type ChannelEntryRead =
  | { readonly kind: 'absent'; readonly ids: readonly string[] }
  | { readonly kind: 'protocol'; readonly protocol: unknown }
  | {
      readonly kind: 'entry';
      readonly entries: Record<string, unknown>;
      readonly entry: Record<string, unknown>;
      readonly baseUrl: string;
    };

/**
 * 渠道条目读取（原始面）：只判在位性与协议分叉，不做读侧投影校验（投影面
 * 丢条不参与本判定——诊断要说「用户文件里实际有什么」）。条目非对象坏形
 * 折 'protocol'（协议位无从谈起——文案呈原值）。**null 健形防御**：
 * readRawCustomProviders 对 `{"customProviders": null}` 形原样返 null——
 * Object.hasOwn(null) 抛 TypeError，先排除（修前红：null 原样进判位即炸）。
 */
function readChannelEntry(raw: Record<string, unknown> | undefined, channel: string): ChannelEntryRead {
  const entries = raw !== undefined && raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : undefined;
  if (entries === undefined || !Object.hasOwn(entries, channel)) {
    return { kind: 'absent', ids: entries !== undefined ? Object.keys(entries) : [] };
  }
  const entry: unknown = (entries as Record<string, unknown>)[channel];
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return { kind: 'protocol', protocol: entry };
  }
  const record = entry as Record<string, unknown>;
  if (record['protocol'] !== 'openai-completions') {
    return { kind: 'protocol', protocol: record['protocol'] };
  }
  const baseUrl = typeof record['baseUrl'] === 'string' ? record['baseUrl'] : '';
  return { kind: 'entry', entries: entries as Record<string, unknown>, entry: record, baseUrl };
}

/** 条目 models 清单提取（原始串数组——非数组成员静默过滤；诊断/合并基同面） */
function declaredModelsOf(entry: Record<string, unknown>): readonly string[] {
  return Array.isArray(entry['models'])
    ? (entry['models'] as unknown[]).filter((id): id is string => typeof id === 'string')
    : [];
}

/**
 * SSRF 守卫拒固定文案映射（code → 定句）：BaseError 原始 message 可能携
 * 地址/URL 细节（私网 hostname 等），不透人面——按码折固定产品文案（发现
 * 面守卫必经无豁免，文案给检查指路不泄内网拓扑）。
 */
function guardRefusalText(code: string): string {
  if (code === 'WEB_PRIVATE_ADDRESS') {
    return '目标地址属私网/保留段——发现面只走公网地址（SSRF 守卫拒绝）；可检查 baseUrl 后重试';
  }
  if (code === 'WEB_PROTOCOL_REJECTED' || code === 'WEB_URL_INVALID') {
    return '目标地址不可用（须是可解析的 http(s) 地址）；可检查 baseUrl 后重试';
  }
  return '请求被安全守卫拒绝；可检查 baseUrl 后重试';
}

/**
 * discover 动词本体：读渠道定义（原始面）→ 开库取绑定行 key → 拉取 →
 * **网络返回后重读**（差异/合并基刷新 + 并发改动防御）→ 完整候选与差异
 * 呈现 →（--apply）写侧合并落盘。逐档退 1 文案自带原因与出路（律二错误
 * 回执三段式）。
 */
async function runDiscover(
  channel: string,
  apply: boolean,
  dataDir: string,
  options: ModelsEntryOptions,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const settingsPath = join(dataDir, SETTINGS_BASENAME);

  // ① 前置受理判定（原始面读——要说「用户文件里实际有什么」，投影面丢条
  //    不参与本判定）。此读只做受理与取 baseUrl：差异与合并基在网络返回
  //    后重读（④）——防拉取窗内 settings 并发改动被陈化基覆写。
  const first = readChannelEntry(readRawCustomProviders(dataDir), channel);
  if (first.kind === 'absent') {
    err(
      `渠道 "${channel}" 未在 settings.json 定义` +
        `${first.ids.length > 0 ? `（现有渠道：${first.ids.join('、')}）` : '（现有渠道：无）'}——` +
        `先在 ${settingsPath} 定义 customProviders.${channel}，或用 /setup 向导添加` +
        `${existsSync(settingsPath) ? '' : '（当前数据目录无 settings.json）'}`,
    );
    return 1;
  }
  if (first.kind === 'protocol') {
    // 发现面射程 = openai 兼容（04 §9 ⑥ 同批注——anthropic 腿不开；向导拉取
    // 腿双协议既有面承接 anthropic 渠道）
    err(
      `渠道 "${channel}" 的协议是 ${String(first.protocol)}——发现面只支持 openai 兼容渠道` +
        `（protocol 须为 openai-completions）；Anthropic 兼容渠道用 /setup 向导的模型清单拉取，` +
        `headless 场景手编 settings.json 的 customProviders.${channel}.models`,
    );
    return 1;
  }
  const baseUrl = first.baseUrl;

  // ② 凭证表绑定行取 key（只读开库——对抗审查清偿：discover 的库访问全程
  //    只读，走 openStatusStore（persist 只读开库面）；胜出解析单源
  //    host/model-binding 共享件——与运行时供血同序）
  const env = options.env ?? process.env;
  const dbPath = dbPathOf(env, dataDir, options.dbPath);
  const store = openStatusStore(dataDir, dbPath, (m) => err(`warn：${m}`));
  let apiKey: string | undefined;
  try {
    apiKey =
      store !== undefined
        ? createModelBindingResolver(store.store, (message) => err(`warn：${message}`))(channel)?.apiKey
        : undefined;
  } finally {
    await store?.close();
  }
  if (apiKey === undefined) {
    err(
      `渠道 "${channel}" 没有可用的 API key——先录入绑定行：` +
        `berry credentials add <名> <key> --model-provider ${channel}（TUI 内 /setup 或 /credentials 同效）`,
    );
    return 1;
  }

  // ③ 拉取（llm 域发现件 + host 侧 SSRF 守卫包裹注入——守卫内
  //    redirect:'manual' 钉死，3xx 按非 2xx 折失败；守卫必经无豁免）。
  //    守卫拒折固定文案标记直透（guardRefusalText——BaseError 原始 message
  //    携地址细节不透面；标记名与 llm/models-discovery REFUSAL_ERROR_NAME
  //    同串注释互指——升级路径 = llm/index.ts 导出常量后收敛）。
  const guardedFetch = createSsrfGuardedFetch(options.fetchImpl ?? pinnedFetch, options.resolveDns);
  const fetchLike: ModelsFetchLike = async (url, init) => {
    try {
      return await guardedFetch(url, init);
    } catch (error) {
      if (error instanceof BaseError && error.code.startsWith('WEB_')) {
        const refusal = new Error(guardRefusalText(error.code));
        refusal.name = 'ModelsDiscoveryRefusal';
        throw refusal;
      }
      throw error;
    }
  };
  const result = await discoverChannelModels({ baseUrl, apiKey }, fetchLike);
  if (!result.ok) {
    err(`发现失败（渠道 "${channel}"）：${result.reason}`);
    return 1;
  }

  // ④ 网络返回后重读（差异/合并基刷新——拉取窗内并发改动防御）：渠道被
  //    移除 / 协议翻形 / baseUrl 改动 = 网关响应可能对应旧定义，陈化合并会
  //    覆写并发改动——如实退 1 指路重跑（纯读路径同判：差异呈现基同须现行；
  //    文件坏形/不可读折「已不在」同判——原始面不可信即合并基不可信）。
  const fresh = readChannelEntry(readRawCustomProviders(dataDir), channel);
  if (fresh.kind === 'absent') {
    err(
      `发现期间 settings.json 发生变化（渠道 "${channel}" 已不在 customProviders）——为防覆写并发改动本次未继续；` +
        `请重跑 berry models discover ${channel}`,
    );
    return 1;
  }
  if (fresh.kind === 'protocol') {
    err(
      `发现期间 settings.json 发生变化（渠道 "${channel}" 的协议已改为 ${String(fresh.protocol)}——发现面只支持 openai 兼容渠道）——` +
        `为防覆写并发改动本次未继续；请重跑 berry models discover ${channel}`,
    );
    return 1;
  }
  if (fresh.baseUrl !== baseUrl) {
    err(
      `发现期间 settings.json 发生变化（渠道 "${channel}" 的 Base URL 已改动——网关响应可能对应旧地址）——` +
        `为防覆写并发改动本次未继续；请重跑 berry models discover ${channel}`,
    );
    return 1;
  }
  const declaredModels = declaredModelsOf(fresh.entry);

  // ⑤ 差异呈现（完整候选 + 新增/缺失两列点名——零差异也如实两行；缺失
  //    保留不删——清单是用户资产）。**URL 零输出**（渠道名即锚——baseUrl 的
  //    userinfo/query/片段可能携凭证形，输出面整体不呈 URL）；候选先经可写
  //    id 分流（含 "/" 组织式 id 不进候选——写入即坏渠道条目，跳过者如实
  //    点名不静默吞）。
  const { writable, skipped } = splitWritableModelIds(result.ids);
  const diff = diffChannelModels(declaredModels, writable);
  out(
    `渠道 "${channel}" 网关返回 ${writable.length} 个模型${writable.length > 0 ? `：${writable.join('、')}` : '（网关清单为空）'}`,
  );
  if (skipped.length > 0) {
    out(`跳过 ${skipped.length} 个含 "/" 的 id（模型 id 不支持斜杠——写入会使渠道条目失效）：${skipped.join('、')}`);
  }
  out(
    diff.added.length > 0
      ? `新增 ${diff.added.length} 个（网关有、清单未收录）：${diff.added.join('、')}`
      : '新增 0 个（清单已覆盖网关全部模型）',
  );
  out(
    diff.missing.length > 0
      ? `缺失 ${diff.missing.length} 个（清单已收录、网关未返回——保留不删）：${diff.missing.join('、')}`
      : '缺失 0 个（清单与网关一致）',
  );
  if (!apply) {
    out('纯读发现——未写 settings.json；确认后加 --apply 把新增模型并入清单');
    return 0;
  }

  // ⑥ --apply 写侧合并（合并基 = 网络返回后重读的原始文件——2026-09-29
  //    写侧合并律：手编兄弟条目与条目内兄弟键〔compat/samplingParams/
  //    contextWindowByModel 等〕整条透传不清；写侧校验复用
  //    writeHostSettings 健康闸——坏文件拒写不扩大破坏）
  const merged = mergeDiscoveredModels(declaredModels, diff);
  const nextProviders = {
    ...fresh.entries,
    [channel]: { ...fresh.entry, models: merged },
  } as Record<string, CustomProviderDef>;
  const written = tryWriteHostSettings(dataDir, { customProviders: nextProviders }, { warn: (m) => err(`warn：${m}`) });
  if (written !== 'written') {
    const reason = typeof written === 'string' ? 'settings.json 格式异常——修复前拒绝改写' : written.reason;
    err(`写入失败（${settingsPath}）：${reason}`);
    return 1;
  }
  out(`已把 ${diff.added.length} 个新增模型并入 customProviders.${channel}.models（重启后生效）`);
  if (diff.missing.length > 0) {
    out(`缺失 ${diff.missing.length} 个保留未删（网关未返回——如确认下线可手编 settings.json 移除）`);
  }
  return 0;
}

/**
 * status 动词本体（2026-12-11 模型配置状态面批——04 §5 同批注）：状态读面
 * 单源直呈——人读行文或 JSON 档（`--json`）。纯读零装配：不开运行时不装
 * 插件零写盘；凭证库文件在场才开（零创建副作用）。退出码 0 = 报告成功
 * （含坏态——诚实报告非失败）；1 = 执行失败（库开不了等）；环境目录来源
 * 由 env BERRY_AGENT_DATA_DIR 判（状态面回答「新起进程会看到什么」）。
 */
async function runStatus(
  sub: { readonly json: boolean },
  options: ModelsEntryOptions,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const env = options.env ?? process.env;
  const dataDir = dataDirOf(env, options.dataDir);
  const dataDirSource = options.dataDirSource ?? dataDirSourceOf(env, dataDir);
  // 凭证库只读开（在场才开——缺席形零创建；在场形零写：只读开库面）
  const dbPath = dbPathOf(env, dataDir, options.dbPath);
  const store: { store: StatusStoreFace; close: () => Promise<void> } | undefined = openStatusStore(
    dataDir,
    dbPath,
    (m) => err(`warn：${m}`),
  );
  if (store === undefined && dbPath !== MEMORY_DB_PATH && existsSync(dbPath)) {
    // 库在场但只读面不可用（密钥缺席 / WAL 残卷）——openStatusStore 已 warn 原因
    // （哨兵形排除——防与「凭证库不在场」双口径矛盾〔终审 M2〕）
    err('凭证绑定态按未初始化呈报（只读开库不可用——原因见上方告警）');
  }
  try {
    const status = readModelConfigStatus(dataDir, env, dataDirSource, store?.store);
    if (sub.json) {
      out(modelConfigStatusJson(status));
    } else {
      for (const line of renderModelConfigStatus(status)) out(line);
    }
    return 0;
  } catch (caught) {
    // 防御位（读面自身异常——诚实退 1 非崩）
    err(`状态读取失败：${caught instanceof Error ? caught.message : String(caught)}`);
    return 1;
  } finally {
    await store?.close();
  }
}

/** 探针共享装配（test/list 共用——目录投影 + 绑定行供血 + 可注入目录） */
function modelsCatalogFace(
  options: ModelsEntryOptions,
  dataDir: string,
  err: (text: string) => void,
): {
  runtime: LlmRuntime;
  customProviders: Record<string, CustomProviderDef>;
  credentialKeyOf: (providerId: string) => string | undefined;
  store: { store: StatusStoreFace; close: () => Promise<void> } | undefined;
  /** 短命诊断注册收尾清理（04 §9 ⑥ 2026-12-13 批注：同步回撤工厂侧表 channelDefs 与溯源侧表） */
  cleanup: () => void;
} {
  const env = options.env ?? process.env;
  const projected = readHostSettings(dataDir, { warn: (m) => err(`warn：${m}`) }).settings.customProviders ?? {};
  // 测试 seam：注入形整体替代内置目录（mock 停在模型层——零真网络）；
  // 真跑形 = 内置目录 + 自定义渠道注册（resolveKey = 绑定行胜出，同供血序）
  const runtime = createLlmRuntime(options.providers !== undefined ? { providers: options.providers } : {});
  const dbPath = dbPathOf(env, dataDir, options.dbPath);
  const store = openStatusStore(dataDir, dbPath, (m) => err(`warn：${m}`));
  const resolver = store !== undefined ? createModelBindingResolver(store.store, (m) => err(`warn：${m}`)) : undefined;
  const customProviders = projected;
  const registeredCustomIds: string[] = [];
  if (options.providers === undefined) {
    for (const [id, def] of Object.entries(projected)) {
      // 维持短命诊断基线注册语义（撞内置 id 时工厂侧已拒写 channelDefs 与溯源侧表，防污染全局侧表；
      // 本局部 runtime 仅辖单次 list/test 调用，收尾由 finally 统一回撤）
      runtime.registerProvider(createCustomChannelProvider(id, def, () => resolver?.(id)?.apiKey));
      registeredCustomIds.push(id);
    }
  }
  const cleanup = (): void => {
    for (const id of registeredCustomIds) unregisterCustomProviderDef(id);
  };
  // 凭证解析（与请求期供血同判据）：自定义渠道 = 绑定行胜出（env 不供血——
  // 07 §8.4 裁决）；官方渠道 = env 键非空优先，缺则绑定行胜出。
  // 自有键守卫（冷读第 2 轮同类顺修）：customProviders 为普通对象，按 id 查表一律经
  // Object.hasOwn——防 constructor / toString / __proto__ 等原型链键名命中 Object.prototype 成员
  const credentialKeyOf = (providerId: string): string | undefined => {
    if (Object.hasOwn(customProviders, providerId)) return resolver?.(providerId)?.apiKey;
    const envKey = providerApiKeyEnvNames(providerId).find((key) => env[key] !== undefined && env[key] !== '');
    if (envKey !== undefined) return env[envKey];
    return resolver?.(providerId)?.apiKey;
  };
  return { runtime, customProviders, credentialKeyOf, store, cleanup };
}

/**
 * 探针失败折面（对抗审查清偿——固定文案三档）：模型层/网络栈原始报文零透
 * 面（网关错误回显 Authorization 头即泄密——正则黑名单追不上回显形态，整
 * 面封死）。鉴权族 / 超时族 / 通用三档与 discover 的 discoveryFailureOf 同
 * 纪律（正则判族、文案定句）。
 */
function probeFailureTextOf(stopReason: 'error' | 'aborted', raw: string | undefined): string {
  const text = raw ?? '';
  // 鉴权族先于超时族（「401 Unauthorized: token timeout」形泛超时词先命中会
  // 误折——增量审查 MINOR 2 清偿）；aborted 无报文形归超时（探针帽 signal 归宿）
  if (
    /(\b401\b|\b403\b|unauthorized|invalid[^\n]{0,40}api.?key|incorrect api key|api key not (?:valid|found)|authentication)/i.test(
      text,
    )
  ) {
    return '网关拒绝鉴权（检查 API key 与渠道地址——berry models status 可查绑定态）';
  }
  if (stopReason === 'aborted' || /超时|aborted|timeout|timed out|etimedout/i.test(text)) {
    return '超时未返回（网关慢或地址不对，可重试）';
  }
  return '模型层返回错误（原始报文不透面——可重试，或 berry models status 查配置态）';
}

/**
 * test 动词本体（2026-12-11 命令族对等批——04 §5 对等批注⑥）：连通探针
 * CLI 对等。向导探针同形（createStreamFn 探针工厂：maxTokens=1 帽 + 15s 帽
 * + ping 一条最小请求——同一真供血路非第二传输实现）；实参两形：含 `/`
 * 全形 spec 直测、裸 id 取该渠道目录首模型。无 key / 零模型 / 解析失败退
 * 1 指路。CLI 短命进程无会话归因位不落 llm/usage 账（栈版探针有会话则落
 * ——两面分立注记）。
 */
async function runTest(
  sub: { readonly target: string },
  options: ModelsEntryOptions,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const env = options.env ?? process.env;
  const dataDir = dataDirOf(env, options.dataDir); // 终审 M3：同族五动词统一梯子（修前 test 独留 process env 形——settings 腿与库腿可跨目录）
  const timeoutMs = options.probeTimeoutMs ?? SETUP_PROBE_TIMEOUT_MS;
  const { runtime, customProviders, credentialKeyOf, store, cleanup } = modelsCatalogFace(options, dataDir, err);
  try {
    // 实参形分叉：含 `/` 全形直测；裸 id = 渠道目录首模型（向导 probeModelOf 同形）
    let spec: string;
    let providerId: string;
    const slash = sub.target.indexOf('/');
    if (slash > 0 && slash < sub.target.length - 1) {
      spec = sub.target;
      providerId = sub.target.slice(0, slash);
    } else if (slash === -1) {
      providerId = sub.target;
      // 自有键守卫：无该渠道时不得命中原型链成员（修前 constructor 形把 Object 函数当渠道定义读 models[0] 抛 TypeError）
      const customDef = Object.hasOwn(customProviders, providerId) ? customProviders[providerId] : undefined;
      const first = customDef !== undefined ? customDef.models[0] : runtime.listModels(providerId)[0]?.id;
      if (first === undefined) {
        const known =
          customDef !== undefined
            ? '自定义渠道 models 清单为空——先补清单（berry models discover 或 /setup）'
            : '该渠道不在当前配置内（先 berry models status 查看配置态）';
        err(`无法探针 "${sub.target}"：${known}`);
        return 1;
      }
      spec = `${providerId}/${first}`;
    } else {
      err(`模型标识形须为 <渠道id>/<模型id>（收到 "${sub.target}"）`);
      return 1;
    }
    const apiKey = credentialKeyOf(providerId);
    if (apiKey === undefined) {
      const via = Object.hasOwn(customProviders, providerId)
        ? `berry credentials add <名> <key> --model-provider ${providerId}（TUI 内 /setup 或 /credentials 同效）`
        : providerApiKeyEnvNames(providerId)
            .map((key) => `export ${key}=…`)
            .join(' 或 ') + `，或 berry credentials add <名> <key> --model-provider ${providerId}`;
      err(`渠道 "${providerId}" 没有可用的 API key——先录入：${via}`);
      return 1;
    }
    // 探针（向导探针同形工厂——maxTokens=1 帽支出 + 连接级帽）
    const probeStreamFn = createStreamFn(runtime, { maxTokens: 1, timeoutMs });
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const stream = await probeStreamFn(
        { messages: [{ role: 'user', content: 'ping', timestamp: Date.now() }] },
        { model: spec, apiKey },
        signal,
      );
      for await (const _event of stream) void _event; // 消费至终态（agent/stream 同范式）
      const result = await stream.result();
      if (result.stopReason === 'error' || result.stopReason === 'aborted') {
        // 失败折面固定文案（对抗审查清偿）：模型层原始报文零透面——网关错误
        // 回显 Authorization 头 / 带 query URL 的泄密面整面封死（discover 的
        // discoveryFailureOf 折面纪律同族）
        err(`连通验证失败（${spec}）：${probeFailureTextOf(result.stopReason, result.errorMessage)}`);
        return 1;
      }
      const spent = result.usage.input + result.usage.output;
      out(`连通验证通过：${spec}——${result.provider}/${result.model} 返回正常（${spent} tokens）`);
      return 0;
    } catch (caught) {
      // 折面同律（上注）——注入实现/网络栈原始异常文本零透面
      err(
        `连通验证失败（${spec}）：${probeFailureTextOf('error', caught instanceof Error ? caught.message : String(caught))}`,
      );
      return 1;
    }
  } finally {
    cleanup();
    await store?.close();
  }
}

/**
 * set 动词本体（04 §5 对等批注⑦）：默认模型写径 CLI 对等——/model 面板
 * 「选定即记缺省」同门同键。可解析性前置执法（面板只能选在册模型，CLI 同
 * 语义拒不可解析 spec——写坏默认值即下次启动首问报错）；写侧
 * tryWriteHostSettings 合并基（未知键与手编条目原样保留）；同值幂等不写盘。
 */
async function runSet(
  sub: { readonly model: string },
  options: ModelsEntryOptions,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const dataDir = dataDirOf(options.env ?? process.env, options.dataDir);
  const slash = sub.model.indexOf('/');
  if (slash <= 0 || slash === sub.model.length - 1) {
    err(`模型标识须为 <渠道id>/<模型id> 形（收到 "${sub.model}"）`);
    return 1;
  }
  // 可解析性前置执法（与状态面同一判定——三成因指路同源）
  const verdict = modelResolutionVerdict(dataDir, sub.model);
  if (!verdict.resolvable) {
    err(`默认模型不可设为 ${sub.model}——该模型在当前配置下不可用：`);
    if (verdict.guidance !== undefined) err(`  ${verdict.guidance}`);
    err('  可先用 berry models list 查看可选用模型，或 berry models status 查看配置态');
    return 1;
  }
  const current = readHostSettings(dataDir, { warn: (m) => err(`warn：${m}`) }).settings.defaultModel;
  if (current === sub.model) {
    out(`默认模型已是 ${sub.model}——未写盘（幂等）`);
    return 0;
  }
  const written = tryWriteHostSettings(dataDir, { defaultModel: sub.model }, { warn: (m) => err(`warn：${m}`) });
  if (written !== 'written') {
    const reason = typeof written === 'string' ? 'settings.json 解析异常——修复前拒绝改写' : written.reason;
    err(`写入失败（${join(dataDir, SETTINGS_BASENAME)}）：${reason}`);
    return 1;
  }
  out(`已把默认模型设为 ${sub.model}（settings.json defaultModel——新会话与下次启动生效；进行中的会话不变）`);
  return 0;
}

/** list 行形（列示对等——凭证就绪过滤宇宙与 /model 面板同源判据） */
interface ModelListProviderRow {
  readonly provider: string;
  readonly kind: 'custom' | 'builtin';
  readonly credentialReady: boolean;
  readonly credentialVia?: 'env' | 'binding';
  readonly models: readonly string[];
}

/**
 * list 动词本体（04 §5 对等批注⑧）：可选用模型列示。自定义渠道恒列（绑定
 * 态如实点名——诚实律不静默吞）；官方渠道按凭证就绪列（env ∨ 绑定行胜出
 * ——/model 面板过滤宇宙同判据）；当前模型恒在列并标注；--provider 单渠道
 * 过滤；--json 同一结构化形。
 */
async function runList(
  sub: { readonly provider?: string; readonly json: boolean },
  options: ModelsEntryOptions,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const env = options.env ?? process.env;
  const dataDir = dataDirOf(env, options.dataDir);
  const { runtime, customProviders, credentialKeyOf, store, cleanup } = modelsCatalogFace(options, dataDir, err);
  try {
    const durable = readHostSettings(dataDir, { warn: (m) => err(`warn：${m}`) }).settings.defaultModel;
    const spec = resolveDefaultModelSpec(env, durable);
    const rows: ModelListProviderRow[] = [];
    for (const [id, def] of Object.entries(customProviders)) {
      rows.push({
        provider: id,
        kind: 'custom',
        credentialReady: credentialKeyOf(id) !== undefined,
        models: def.models,
      });
    }
    // 官方渠道（注入形下 = 非自定义注入项）：就绪才列（/model 面板过滤宇宙同判据）
    const builtinIds = options.providers !== undefined ? options.providers.map((p) => p.id) : builtinProviderIds();
    for (const id of builtinIds) {
      if (Object.hasOwn(customProviders, id)) continue; // 自定义撞名形归自定义行
      const envReady = providerApiKeyEnvNames(id).some((key) => env[key] !== undefined && env[key] !== '');
      const bindingReady = store !== undefined && credentialKeyOf(id) !== undefined;
      if (!envReady && !bindingReady) continue;
      const models = runtime.listModels(id).map((model) => model.id);
      if (models.length === 0) continue;
      rows.push({
        provider: id,
        kind: 'builtin',
        credentialReady: true,
        ...(envReady ? { credentialVia: 'env' as const } : { credentialVia: 'binding' as const }),
        models,
      });
    }
    // 当前模型恒在列（对抗审查清偿——/model 面板同语义）：就绪过滤把当前模型
    // 所在行整行滤掉时强制并入该行（凭证态如实标未就绪、仅当前模型入列——
    // 未就绪渠道的其余模型不借道本行虚列）
    ensureCurrentModelRow(spec, customProviders, runtime, rows);
    const filtered = sub.provider !== undefined ? rows.filter((row) => row.provider === sub.provider) : rows;
    if (sub.json) {
      out(
        JSON.stringify(
          {
            effectiveModel: { spec },
            providers: filtered.map((row) => ({ ...row, models: [...row.models] })),
          },
          null,
          2,
        ),
      );
      return 0;
    }
    out(`当前模型：${spec}`);
    const customs = filtered.filter((row) => row.kind === 'custom');
    if (customs.length > 0) {
      out(`自定义渠道（${customs.length} 条）：`);
      for (const row of customs) {
        const keyNote = row.credentialReady ? 'API key 已绑定' : '无 API key——绑定行缺席';
        out(`  ${row.provider}（${keyNote}）：${renderModelsOf(row, spec)}`);
      }
    }
    const builtins = filtered.filter((row) => row.kind === 'builtin');
    if (builtins.length > 0) {
      // 未就绪行（当前模型强制并入形）如实点名——不虚标就绪
      const viaNote = (row: ModelListProviderRow) =>
        row.credentialReady
          ? row.credentialVia === 'env'
            ? 'env 变量'
            : '凭证绑定行'
          : '无 API key——未就绪（当前模型所在行）';
      out(`官方渠道（${builtins.length} 条）：`);
      for (const row of builtins) {
        out(`  ${row.provider}（${viaNote(row)}）：${renderModelsOf(row, spec)}`);
      }
    }
    if (filtered.length === 0) out(sub.provider !== undefined ? `（无匹配渠道：${sub.provider}）` : '（无渠道）');
    return 0;
  } finally {
    cleanup();
    await store?.close();
  }
}

/**
 * 当前模型行强制并入（就绪过滤剔除形）：自定义渠道行恒在（无须并入）；
 * 官方渠道行被滤 → 补一行 { kind:'builtin', credentialReady:false, models:[当前 id] }。
 */
function ensureCurrentModelRow(
  spec: string,
  customProviders: Record<string, CustomProviderDef>,
  runtime: LlmRuntime,
  rows: ModelListProviderRow[],
): void {
  const slash = spec.indexOf('/');
  if (slash <= 0 || slash === spec.length - 1) return;
  const providerId = spec.slice(0, slash);
  const modelId = spec.slice(slash + 1);
  // 自有键守卫同 runTest（原型链键名不误判为自定义行——不崩、不虚列）
  if (Object.hasOwn(customProviders, providerId)) return; // 自定义行恒在（模型清单已含）
  if (rows.some((row) => row.provider === providerId)) return; // 行已在列
  const inCatalog = runtime.listModels(providerId).some((model) => model.id === modelId);
  if (!inCatalog) return; // 不在册的当前模型（解析失败形）不虚列——status 面另有指路
  rows.push({ provider: providerId, kind: 'builtin', credentialReady: false, models: [modelId] });
}

/** 模型清单渲染（当前模型标注 (current)——与 /model 面板同词） */
function renderModelsOf(row: ModelListProviderRow, currentSpec: string): string {
  return row.models.map((id) => (currentSpec === `${row.provider}/${id}` ? `${id} (current)` : id)).join('、');
}
