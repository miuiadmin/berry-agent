/**
 * credentials — 人面命令处理器（03 §10.9 写入面复合案·静态凭证人面唯写；
 * c-5 落码批）。
 *
 * 双面共享底座：TUI `/credentials`（core-plugins 注册——argv 面）与 CLI
 * `berry credentials`（cli.ts 解析产物 CredentialsSub 直入）同源本件
 * ——动词语义/值域执法/结算文本单源，两面只差投递形（notify vs stdout）。
 * 形态律同 /tick /memory-export（命令件先例）：argv → 人读文本；服务面守卫
 * 错（BaseError）折文本不抛——命令面是用户面不是异常面。
 *
 * 铁律（03 §10.9 模型可见性铁律）：
 *  - **list 值列全明文直呈（2026-09-28 全明文翻裁——07 §4.1 C-4，人面
 *    所见即所存）；add 回执不回显维持**——add/rm 只回执名与域，list 列
 *    namespace/名/来源/模型绑定/值/更新时间；
 *  - 人面命令恒可列示/撤销**一切域**（host + 全部 plugin:<id>——审计与
 *    治理面不随 namespace 分权；与 ctx.secrets 读腿的自域隔离分立两律）；
 *  - argv 传值不落 durable——channels 命令分派纯内存直达 handler（命令
 *    输入不进 conversation/durable 管线），CLI 同理；值经 argv 即进程内
 *    瞬态，写库即加密落盘，无明文留痕面。编辑器输入史同律（61 轮件 C
 *    双闭锁）：isSecretArgvSubmission 供 host 装配注入编辑器提交位——
 *    add 形内存册/持久镜像两跳全跳。
 *
 * 窄面注入律（词面独立律——结构兼容 persist Store 凭证方法子集四法，
 * compat 互证归本件测试）：本件 DAG 无 host 边，宿主装配位传真身。
 */
import { BaseError, parseCommandArgs } from '../../src/contracts/index.js';
import { HOST_NAMESPACE, isPluginNamespace, type CredentialMeta } from './types.js';
import type { CredentialChangedPayload } from './secrets.js';

/** 用法文案（TUI 命令 description 位与用法错指路共用单源；oauth 动词 TUI 面承载——CLI 零装配无注册表不载） */
// 用法续行源侧剥全角空格前缀（界面美化役 /help 悬挂缩进批——续行由
// help-viewer 按动态 nameCol 缩进呈现，源侧不再自带缩进形）
export const CREDENTIALS_USAGE = [
  '用法：/credentials add <名> <值> [--namespace <命名空间>] [--model-provider <渠道id>] —— 保存凭证；值含空格请加引号。--model-provider 指定这条凭证给哪个渠道用（保存后立即生效）',
  '/credentials list —— 列出全部凭证（含明文值）',
  '/credentials rm <name> [--namespace <ns>] —— 撤销凭证（删除唯一路径）',
  '/credentials oauth <pluginId> [<name>] —— 发起插件 oauth 授权（device-code；归属由发起授权的插件决定）',
].join('\n');

/**
 * 凭证存储窄面（四法投影——词面独立律：结构兼容 persist Store 凭证方法
 * 子集，assembly 直传 persistence.store、对拍测试互证）。
 */
export interface CredentialsCommandStore {
  /** 凭证读（解密后明文——持有面在内存，勿外泄日志） */
  getCredential(namespace: string, provider: string): { readonly apiKey: string; readonly meta?: unknown } | undefined;
  /** 凭证写（upsert 整行——meta 整列换） */
  setCredential(namespace: string, provider: string, entry: { readonly apiKey: string; readonly meta?: unknown }): void;
  /** 凭证删（返回是否真删——缺席 false） */
  deleteCredential(namespace: string, provider: string): boolean;
  /** 凭证清单（不回 api_key + meta 随行——全域列示） */
  listCredentialProviders(): readonly {
    readonly namespace: string;
    readonly provider: string;
    readonly meta: unknown;
    readonly updatedAt: number;
  }[];
}

/** 命令装配依赖（宿主装配位注入——本件零宿主依赖，纯逻辑可测） */
export interface CredentialsCommandDeps {
  readonly store: CredentialsCommandStore;
  /** credentials/changed 审计 seam（add/rm 成功后调用；缺省 no-op = 测试形；生产装配已接线 audit_events——assembly U3 批 U3-5） */
  readonly onCredentialChanged?: (payload: CredentialChangedPayload) => void;
}

/**
 * 子命令形（TUI parseCredentialsArgv 产物 = CLI cli.ts 解析产物——两面同
 * 一 tagged union，动词语义单源在 runCredentialsCommand）。oauth 动词是
 * TUI 运行时承载（需流注册表 + fetch）——CLI 解析律不产此形（未知子命令
 * 拒），执行腿在 core-plugins（runCredentialsCommand 内为不可达退化档）。
 */
export type CredentialsSub =
  | {
      readonly sub: 'add';
      readonly name: string;
      readonly value: string;
      readonly namespace?: string;
      /** 模型供应商绑定（ob-1——可选；原样透传，好形归一单源在 runAdd） */
      readonly modelProvider?: string;
    }
  | { readonly sub: 'list' }
  | { readonly sub: 'rm'; readonly name: string; readonly namespace?: string }
  | { readonly sub: 'oauth'; readonly pluginId: string; readonly name?: string };

/** 命令结算（ok 位供 CLI 退出码分档〔0/1〕；TUI 面只消费 text） */
export interface CredentialsCommandResult {
  readonly ok: boolean;
  readonly text: string;
}

/**
 * 从原始实参串剥去首个子动词词（R68 D-4）：按前导空白 + 首词（未在引号内的空白
 * 为止）+ 后续空白安全切片，保留余串中的原始引号形态供 `parseCommandArgs` 严格切词；
 * 若首词自身携带未闭合引号则原样返还，让 `parseCommandArgs` 命中 `unclosed-quote`。
 */
function stripLeadingVerb(raw: string): string {
  const trimmedStart = raw.replace(/^[ \t]+/, '');
  let quote: '"' | "'" | null = null;
  let i = 0;
  while (i < trimmedStart.length) {
    const ch = trimmedStart[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ' ' || ch === '\t') {
      break;
    }
    i++;
  }
  if (quote !== null) return trimmedStart;
  return trimmedStart.slice(i).replace(/^[ \t]+/, '');
}

/**
 * TUI 面 argv 解析（CLI 面由 cli.ts 解析律执法——未知旗标退 2 等；本函数
 * 只服务 TUI 通道的裸 argv / 原始实参串：动词识别 + 位置参数 + --namespace /
 * --model-provider 旗标）。提供非空 `raw` 时优先剥子动词后走严格切词以激活
 * `unclosed-quote` 拒载；缺省或空串回退 `argv.slice(1)` 兼容旧调用与单测。
 */
export function parseCredentialsArgv(
  argv: readonly string[],
  raw?: string,
): { ok: true; sub: CredentialsSub } | { ok: false; message: string } {
  const [verb, ...rest] = argv as string[];
  if (verb === undefined || verb.startsWith('--')) {
    return { ok: false, message: `缺子命令。\n${CREDENTIALS_USAGE}` };
  }
  // R68 共享分词器接入（优先消费 raw 剥子动词后的余串以激活引号不闭合拒载；无 raw 回退 argv.slice(1)）
  const argsInput = raw !== undefined && raw.trim() !== '' ? stripLeadingVerb(raw) : rest;
  const parsed = parseCommandArgs(argsInput, { value: ['namespace', 'model-provider'] });
  if (!parsed.ok) {
    return { ok: false, message: `${parsed.message}\n${CREDENTIALS_USAGE}` };
  }
  const literals = parsed.args.positionals;
  const namespace = parsed.args.values.namespace;
  const modelProvider = parsed.args.values['model-provider'];
  if (verb === 'list') {
    if (modelProvider !== undefined) {
      // 绑定列只读随行呈现——list 不收写位旗标（与 CLI 面白名单制天然拒同律）
      return { ok: false, message: `list 不收 --model-provider（绑定列只读呈现）。\n${CREDENTIALS_USAGE}` };
    }
    if (literals.length > 0) return { ok: false, message: `list 不收位置参数。\n${CREDENTIALS_USAGE}` };
    return { ok: true, sub: { sub: 'list' } };
  }
  if (verb === 'add') {
    if (literals.length !== 2) {
      return { ok: false, message: `add 须带 <name> <value> 两参数。\n${CREDENTIALS_USAGE}` };
    }
    return {
      ok: true,
      sub: {
        sub: 'add',
        name: literals[0] as string,
        value: literals[1] as string,
        ...(namespace !== undefined ? { namespace } : {}),
        ...(modelProvider !== undefined ? { modelProvider } : {}),
      },
    };
  }
  if (verb === 'rm') {
    if (modelProvider !== undefined) {
      // 改绑/解绑走 add 重录（upsert 整行换）——rm 是删行不是改行
      return { ok: false, message: `rm 不收 --model-provider（改绑/解绑走 add 重录——整行换）。\n${CREDENTIALS_USAGE}` };
    }
    if (literals.length !== 1) {
      return { ok: false, message: `rm 须带 <name> 一参数。\n${CREDENTIALS_USAGE}` };
    }
    return {
      ok: true,
      sub: { sub: 'rm', name: literals[0] as string, ...(namespace !== undefined ? { namespace } : {}) },
    };
  }
  if (verb === 'oauth') {
    if (namespace !== undefined) {
      // 域随流主人（token 落插件自域）——oauth 不收 --namespace
      return { ok: false, message: `oauth 不收 --namespace（令牌存在发起授权的插件名下）。\n${CREDENTIALS_USAGE}` };
    }
    if (modelProvider !== undefined) {
      // oauth 流不产模型绑定（token 落插件自域非 host 域供血位）——与 --namespace 同拒
      return {
        ok: false,
        message: `oauth 不收 --model-provider（oauth 换来的是插件令牌，不是模型凭证）。\n${CREDENTIALS_USAGE}`,
      };
    }
    if (literals.length < 1 || literals.length > 2) {
      return {
        ok: false,
        message: `oauth 须带 <pluginId> [<name>]（name 可省 = 该插件唯一流）。\n${CREDENTIALS_USAGE}`,
      };
    }
    return {
      ok: true,
      sub: {
        sub: 'oauth',
        pluginId: literals[0] as string,
        ...(literals.length === 2 ? { name: literals[1] as string } : {}),
      },
    };
  }
  return { ok: false, message: `未知子命令：${verb}（合法：add/list/rm/oauth）。\n${CREDENTIALS_USAGE}` };
}

/**
 * argv 载密提交判别（61 轮件 C——「argv 传值不落 durable」铁律的编辑器执法
 * 谓词；03 §10.9 写入面复合案尾 2026-10-18 批注）：编辑器提交原文 → 是否
 * `/credentials add` 载密形。命令名 + add 子动词即真（值段任意形不判——引
 * 号空格值/旗标交错都在第三词起）；list/rm/oauth 与裸 `/credentials` 不真
 * （argv 无值——照常入史）；缺参 add（用户敲到一半提交）也真——宁可多跳
 * 不可漏跳，漏跳即明文落 durable。词面最小实现（不引 channels tokenize
 * 全器——本件 DAG 无 channels 边，谓词以词面语义对拍替代结构依赖）：命令名
 * 整词比对（词法保证命令名自身无空白）+ 动词位剥**全部**引号字符（tokenize
 * 段语义对拍——引号在段内只开关引用态永不入字，'""add'/'a"dd' 都切出
 * 'add' 命令真执行；61 轮闸 P3 清偿：修前只剥首尾单枚，'""add' 剥成
 * '"add' 漏判即明文入两册）。
 */
export function isSecretArgvSubmission(text: string): boolean {
  // 首尾空白容错 + 空白归一切词（提交原文已 trim——此处再守一层纯函数自洽）
  const words = text.trim().split(/\s+/);
  const verb = (words[1] ?? '').replace(/["']/g, '');
  return words[0] === '/credentials' && verb === 'add';
}

/**
 * 命令处理器（同步纯逻辑——存储三法 + 审计 seam；守卫错折文本 ok:false）。
 */
export function runCredentialsCommand(sub: CredentialsSub, deps: CredentialsCommandDeps): CredentialsCommandResult {
  try {
    switch (sub.sub) {
      case 'add':
        return runAdd(sub.name, sub.value, sub.namespace, sub.modelProvider, deps);
      case 'list':
        return runList(deps);
      case 'rm':
        return runRm(sub.name, sub.namespace, deps);
      case 'oauth':
        // 不可达退化档（CLI 解析律不产此形、TUI 面在 core-plugins 执行腿
        // 分流先取）——直入仍诚实回执不炸
        return {
          ok: false,
          text: 'oauth 仅 TUI 内可用——命令行不支持，请在 TUI 里用 /credentials oauth。',
        };
    }
  } catch (err) {
    // 守卫错折文本（命令面是用户面——BaseError 码与人读原因直呈；密钥腐坏
    // PERSIST_SECRET_UNREADABLE 等物理面错同折不炸通道）
    if (err instanceof BaseError) return { ok: false, text: `${err.code}：${err.message}` };
    throw err;
  }
}

/** namespace 解析执法（缺省 host；值域 = 'host' | 好形 plugin:<id>——判据单源 isPluginNamespace） */
function resolveNamespace(namespace: string | undefined): string {
  if (namespace === undefined) return HOST_NAMESPACE;
  if (namespace !== HOST_NAMESPACE && !isPluginNamespace(namespace)) {
    throw new BaseError(
      'CREDENTIALS_NAMESPACE_DENIED',
      `namespace「${namespace}」不合法——可用值：host 或 plugin:<插件id>`,
    );
  }
  return namespace;
}

/** add：录入（upsert——同名覆写整行含 meta；写 meta {source:'manual'}〔ob-1：可带
 * modelProvider 绑定位——重录带新旗标=改绑、不带=解绑，整行换律天然承载〕；值不回显） */
function runAdd(
  name: string,
  value: string,
  namespace: string | undefined,
  modelProviderRaw: string | undefined,
  deps: CredentialsCommandDeps,
): CredentialsCommandResult {
  const ns = resolveNamespace(namespace);
  if (value === '') {
    // 空值 = 缺值形（CLI 空串经解析律已拦；TUI tokenize 可产空段——此处兜底）
    return { ok: false, text: `值不得为空。\n${CREDENTIALS_USAGE}` };
  }
  // 绑定位好形归一（03 §10.9 ob-1 定形注单源）：trim 后非空串、斜杠形取首段
  // （整模型标识形 anthropic/claude-sonnet-5 → anthropic——绑定名是 provider id）。
  // 纯空白/斜杠首段空 = 人面用法错，折用法文本（与空值兜底同档——不立服务面码）
  let modelProvider: string | undefined;
  if (modelProviderRaw !== undefined) {
    const normalized = modelProviderRaw.trim().split('/')[0] ?? '';
    if (normalized === '') {
      return {
        ok: false,
        text: `--model-provider 的值无效——应形如 anthropic 或 anthropic/model-id。\n${CREDENTIALS_USAGE}`,
      };
    }
    modelProvider = normalized;
  }
  const meta: CredentialMeta = { source: 'manual', ...(modelProvider !== undefined ? { modelProvider } : {}) };
  deps.store.setCredential(ns, name, { apiKey: value, meta });
  // credentials/changed 审计 seam（05 §1.1 值域单源：人面写 = action 'add' /
  // origin 'human'；值恒不入载荷；生产装配已接线 audit_events——assembly
  // U3 批 U3-5，缺省 no-op = 测试形）
  deps.onCredentialChanged?.({ namespace: ns, name, action: 'add', origin: 'human' });
  return {
    ok: true,
    text:
      `已录入凭证 ${ns}/${name}（来源 manual${modelProvider !== undefined ? `，模型绑定 ${modelProvider}——录入即生效，无需重启` : ''}）` +
      `——值不会显示；插件可用 @credentials:${name} 引用这条凭证。`,
  };
}

/** rm：撤销（删除唯一路径——保留律的对面；缺席 = CREDENTIALS_NOT_FOUND 折文本） */
function runRm(name: string, namespace: string | undefined, deps: CredentialsCommandDeps): CredentialsCommandResult {
  const ns = resolveNamespace(namespace);
  if (!deps.store.deleteCredential(ns, name)) {
    throw new BaseError('CREDENTIALS_NOT_FOUND', `凭证 ${name} 不在 ${ns} 域——运行 /credentials list 查看全部凭证。`);
  }
  deps.onCredentialChanged?.({ namespace: ns, name, action: 'remove', origin: 'human' });
  return { ok: true, text: `已撤销凭证 ${ns}/${name}。` };
}

/** list：全域列示（namespace/名/来源/模型绑定/值/更新时间——**值列全明文
 * 翻裁 2026-09-28**：人面所见即所存，07 §4.1 C-4 同笔；expired 位随来源列
 * 标注；绑定列缺席「——」ob-1：绑定名可入面〔provider id 非值〕，缺省非
 * 绑定行如实呈现） */
function runList(deps: CredentialsCommandDeps): CredentialsCommandResult {
  const rows = deps.store.listCredentialProviders();
  if (rows.length === 0) {
    return { ok: true, text: '无凭证（数据目录凭证表空——/credentials add 录入首条）' };
  }
  const lines: string[] = [`共 ${rows.length} 条凭证（全部显示，值为明文）：`];
  for (const row of rows) {
    const meta = (row.meta ?? {}) as CredentialMeta;
    const source = meta.source ?? '未记';
    const expired = meta.expired === true ? '（已过期——保留上次有效值）' : '';
    const binding = typeof meta.modelProvider === 'string' && meta.modelProvider !== '' ? meta.modelProvider : '—';
    // 值列（全明文翻裁）：list 面不载值（store 面纪律维持——模型读侧同面
    // 零改动），逐行现取解密；坏行诚实呈现不连坐整表（行级隔离）
    let value: string;
    try {
      const entry = deps.store.getCredential(row.namespace, row.provider);
      value = entry !== undefined && entry.apiKey !== '' ? entry.apiKey : '（空值行）';
    } catch {
      value = '（读取失败）';
    }
    lines.push(
      `  ${row.namespace}  ${row.provider}  来源 ${source}${expired}  绑定 ${binding}  值 ${value}  更新 ${new Date(row.updatedAt).toISOString()}`,
    );
  }
  return { ok: true, text: lines.join('\n') };
}
