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
import { Persistence, resolveDataDir, resolveDatabasePathIn } from '../persist/index.js';
import {
  diffChannelModels,
  discoverChannelModels,
  mergeDiscoveredModels,
  type CustomProviderDef,
  type ModelsFetchLike,
} from '../llm/index.js';
import { createSsrfGuardedFetch, pinnedFetch, type DnsResolver, type FetchLike } from '../../plugins/web/index.js';

import { readRawCustomProviders, SETTINGS_BASENAME, tryWriteHostSettings } from './settings-store.js';
// 可写模型 id 分流（两路共用判据单源——含 "/" 的组织式 id 不进候选）
import { splitWritableModelIds } from './channel-models-fetch.js';
import { createModelBindingResolver } from './model-binding.js';
import {
  modelConfigStatusJson,
  openStatusStore,
  readModelConfigStatus,
  renderModelConfigStatus,
  type StatusStoreFace,
} from './model-config-status.js';
import { HOST_MIGRATION_TAIL } from './runtime.js';

/**
 * 子命令形（cli 解析与命令语义共用——单源再导出于 cli.ts）。
 * status（2026-12-11 模型配置状态面批）：零参状态读面 + `--json` 结构化档。
 */
export type ModelsCommand =
  | { readonly sub: 'discover'; readonly channel: string; readonly apply: boolean }
  | { readonly sub: 'status'; readonly json: boolean };

/** 入口选项（main 分派接线 + 测试注入面） */
export interface ModelsEntryOptions {
  /** 数据目录（缺省 resolveDataDir()——env 梯子 BERRY_AGENT_DATA_DIR 由此接通） */
  readonly dataDir?: string;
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
}

/** models 子命令族主入口。返回进程退出码（0 报告成功含坏态 / 1 执行失败；用法错归解析层退 2） */
export async function runModelsEntry(sub: ModelsCommand, options: ModelsEntryOptions = {}): Promise<number> {
  const out = options.writeOut ?? ((text) => processStdout.write(`${text}\n`));
  const err = options.writeErr ?? ((text) => processStderr.write(`${text}\n`));
  if (sub.sub === 'status') return runStatus(sub, options, out, err);
  if (sub.sub !== 'discover') {
    // 解析层闭集执法后不可达（防御位——as 收口保联合窄化，诚实退 1 非崩）
    const unknown = sub as { sub: string };
    err(`未知 models 子命令：${unknown.sub}`);
    return 1;
  }
  const dataDir = options.dataDir ?? resolveDataDir();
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
        `（protocol 须为 openai-completions）；Anthropic 兼容渠道用 /setup 向导的模型清单拉取`,
    );
    return 1;
  }
  const baseUrl = first.baseUrl;

  // ② 凭证表绑定行取 key（零装配直开库——credentials 读腿同形；迁移链尾单源
  //    HOST_MIGRATION_TAIL：链必须与运行时全同，短链开真库会被同库拒降级；
  //    胜出解析单源 host/model-binding 共享件——与运行时供血同序）
  const persistence = Persistence.open({
    ...(options.dbPath !== undefined ? { dbPath: options.dbPath } : {}),
    ...(options.dataDir !== undefined
      ? { dataDir: options.dataDir, dbPath: options.dbPath ?? resolveDatabasePathIn(options.dataDir) }
      : {}),
    migrations: HOST_MIGRATION_TAIL,
    warn: (message) => err(`warn：${message}`),
  });
  let apiKey: string | undefined;
  try {
    apiKey = createModelBindingResolver(persistence.store, (message) => err(`warn：${message}`))(channel)?.apiKey;
  } finally {
    await persistence.close().catch(() => {});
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
  const dataDir = options.dataDir ?? resolveDataDir();
  const dataDirSource: 'env' | 'default' =
    env.BERRY_AGENT_DATA_DIR !== undefined && env.BERRY_AGENT_DATA_DIR !== '' ? 'env' : 'default';
  // 凭证库在场才开（缺席形零创建副作用——status 是体检不是治疗）
  const dbPath = options.dbPath ?? resolveDatabasePathIn(dataDir);
  const store: { store: StatusStoreFace; close: () => Promise<void> } | undefined = openStatusStore(dataDir, dbPath);
  if (store === undefined && options.dbPath !== undefined && !existsSync(options.dbPath)) {
    // 显式注入库路径缺席 = 诚实告警（其余形静默「无凭证库」）
    err(`凭证库不在场（${dbPath}）——凭证绑定态按未初始化呈报`);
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
