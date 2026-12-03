/**
 * host/plugins-config — `/plugins config <id>` 表单腿编排（ix-3b/c——03 §1.2
 * 表单条款 + 07 §4.3 提问队列消费）。
 *
 * fields 驱动逐字段问答：text/secret 用 input（secret 空答 = 保留现值）、
 * boolean 用 select 两值（开/关——s-9 修）、select 用 select；问询经 ask
 * seam（sessionId 由装配面绑定——表单需会话锚，无发起会话的面装配缺席）。写盘分两落点：
 *  - 非_secret 字段 + 未声明键透传 → enabled.yaml 行 config 整值替换
 *    （setRowConfig——保留 disabled/opens/doors 原样）；
 *  - secret 字段 → 凭证盒 plugin:<id>/config:<key>（meta source 'manual'，
 *    credentials/changed seam 归因——值恒不入生命周期面）。
 *
 * 取消语义（03 §1.2「取消 = 整次放弃」）：任一 ask 拒绝（通道取消/abort）
 * → 捕获为诚实回执，零写盘零凭证写；select 面永不 reject——取消/降级链
 * 出值域答复的保守值 '' 是取消唯一信使（select 与 boolean 两值形同律；
 * options 值域结构性非空，合法答复恒非 ''），按取消语义整次放弃——'' 落行
 * 即写坏插件（不在值域，下次装载
 * PLUGIN_CONFIG_INVALID 拒载）。落盘期异常按进度分档诚实回执（已写事实
 * 不谎称零写盘）。缺省烘焙回避：值等于缺省源（行缺席
 * 时宿主默认/字段 default——boolean 兜底 false，与呈现行现值同源）的
 * 字段不落行——行是覆盖仓，表单全默认直存会把
 * 清单缺省烙进用户行，作者后续改 default 不再传播。
 *
 * 成功尾序：行写盘 → secret 入盒 → requestReload（与 mount 同律 03 §5.2
 * 自动链）→ 回执（maskConfigSecrets 呈现纪律——secret 值恒遮蔽）。
 */
import { pluginNamespace } from '../../plugins/credentials/index.js';
import type { CredentialChangedPayload } from '../../plugins/credentials/index.js';
import type { UiAskOptions, UiInputOptions, UiSelectChoice } from '../contracts/index.js';

import type { ConfigField } from './config-schema.js';
import { readEnabledRowsForEdit, setRowConfig } from './plugin-store.js';
import type { PluginStoreFs } from './plugin-store.js';
import type { PluginsCommandOutcome } from './plugins-command.js';

/** 问询三原语的会话绑定形（装配面闭包绑定 sessionId——本件零会话感知；
 *  boolean 走 select 两值后 confirm 不再入面——s-9 修） */
export interface PluginConfigAskFace {
  readonly select: (message: string, choices: readonly UiSelectChoice[], opts?: UiAskOptions) => Promise<string>;
  readonly input: (message: string, opts?: UiInputOptions) => Promise<string>;
}

/** 表单腿 deps（装配面注入——纯逻辑件零 fs/db/通道直连） */
export interface PluginConfigFormDeps {
  readonly dataDir: string;
  readonly fs: PluginStoreFs;
  /** 配置声明面取值器（plugin-boot configFaceOf——换代取值器） */
  readonly configFaceOf: (
    pluginId: string,
  ) => { readonly fields: readonly ConfigField[]; readonly hostDefaults?: unknown } | undefined;
  /** 问询面（sessionId 已绑定） */
  readonly ask: PluginConfigAskFace;
  /** 凭证存在性读面（secret 现值判在与 required 终判——只读不呈现值） */
  readonly getCredential: (namespace: string, provider: string) => { readonly apiKey: string } | undefined;
  /** 凭证写面（secret 答值入盒） */
  readonly setCredential: (
    namespace: string,
    provider: string,
    entry: { readonly apiKey: string; readonly meta?: unknown },
  ) => void;
  /** credentials/changed 审计 seam（c-5 同形——值恒不入载荷） */
  readonly onCredentialChanged?: (payload: CredentialChangedPayload) => void;
  /** 成功尾自动链 /reload（fire-and-forget） */
  readonly requestReload: () => void;
}

/** boolean 呈现词（人读形） */
const onOff = (v: boolean): string => (v ? '开' : '关');

/**
 * 表单腿主入口（id → 结算形）。异常问询（取消/abort/通道断）整次放弃——
 * 捕获为诚实回执，不向上抛（TUI 装配面只消费 text）。
 */
export async function runPluginConfigForm(
  pluginId: string,
  deps: PluginConfigFormDeps,
): Promise<PluginsCommandOutcome> {
  const face = deps.configFaceOf(pluginId);
  if (face === undefined) {
    return { ok: false, text: `插件 ${pluginId} 未声明配置表单（无 configSchema）——没有可编辑的字段。` };
  }
  // 现行行读（未声明键透传源 + 行内现值）；损坏 = fail-loud 诚实拒（不写防覆盖）
  const read = readEnabledRowsForEdit(deps.dataDir, deps.fs);
  if (!read.ok) return { ok: false, text: read.message };
  const row = read.rows.find((r) => r.id === pluginId);
  const rowConfig: Record<string, unknown> =
    typeof row?.config === 'object' && row.config !== null && !Array.isArray(row.config) ? { ...row.config } : {};
  const defaults: Record<string, unknown> =
    typeof face.hostDefaults === 'object' && face.hostDefaults !== null && !Array.isArray(face.hostDefaults)
      ? { ...(face.hostDefaults as Record<string, unknown>) }
      : {};

  let rowWritten = false; // 行 config 已写盘旗（落盘期异常分档回执判据——try/catch 两面共见，故置 try 外）
  let writtenSecrets = 0; // 已入盒 secret 计数（同上——审计 seam 失败不折抵已写事实）

  try {
    // —— 逐字段问答（03 §1.2 表单条款——text/secret→input、boolean→select
    // 两值〔s-9 修〕、select→select）——
    const next: Record<string, unknown> = {}; // 落行值（非 secret）
    const secrets: { key: string; value: string }[] = []; // 入盒值
    const receipt: string[] = []; // 回执逐字段行（呈现纪律：secret 恒遮蔽）
    for (const field of face.fields) {
      const label = field.label ?? field.key;
      const hint = field.description === undefined ? '' : `\n  ${field.description}`;
      // 字段 default 的型外安全读（secret 型无 default 位——判别联合外共取须窄化）
      const fieldDefault = 'default' in field ? field.default : undefined;
      // 生效现值 = 行 config ?? 宿主默认 ?? 字段 default（装载合成序同源——三级）
      const fromRow = Object.hasOwn(rowConfig, field.key);
      const fromDefaults = Object.hasOwn(defaults, field.key) ? defaults[field.key] : undefined;
      const currentRaw = fromRow ? rowConfig[field.key] : (fromDefaults ?? fieldDefault);
      const defaultSource = fromRow ? rowConfig[field.key] : (fromDefaults ?? fieldDefault);

      if (field.type === 'text') {
        const placeholder = typeof currentRaw === 'string' ? currentRaw : undefined;
        const answer = await deps.ask.input(
          `${label}：${hint}`,
          placeholder === undefined ? undefined : { placeholder },
        );
        // 空答 = 保留现值（清除值不可达——v1 诚实面：清值走手编 enabled.yaml）
        const value = answer !== '' ? answer : typeof currentRaw === 'string' ? currentRaw : field.default;
        if (value === undefined) {
          if (field.required === true) {
            return { ok: false, text: `必填字段 ${field.key}（text）无值——整次放弃（零写盘）。` };
          }
          receipt.push(`  ${field.key} =（缺席）`);
          continue;
        }
        if (fromRow || value !== defaultSource) next[field.key] = value; // 缺省烘焙回避
        receipt.push(`  ${field.key} = ${value}`);
        continue;
      }
      if (field.type === 'secret') {
        const ns = pluginNamespace(pluginId);
        const name = `config:${field.key}`;
        const exists = deps.getCredential(ns, name) !== undefined;
        const answer = await deps.ask.input(`${label}（敏感——入凭证盒不落 yaml）：${hint}`, {
          placeholder: exists ? '留空保留现值' : '未设置——输入新值',
          // 62 轮件 E——secret 问询恒携旗（04 §7 掩码词条调用面补位；机制链
          // 37 轮件 3 建、61 轮件 C 扩 argv 类、本批补表单调用位三级防线全跳）
          sensitive: true,
        });
        if (answer !== '') {
          secrets.push({ key: field.key, value: answer });
          receipt.push(`  ${field.key} = ***（凭证盒，已更新）`);
        } else if (exists) {
          receipt.push(`  ${field.key} = ***（凭证盒，保留现值）`);
        } else if (field.required === true) {
          return { ok: false, text: `必填 secret 字段 ${field.key} 未提供且凭证盒无现值——整次放弃（零写盘）。` };
        } else {
          receipt.push(`  ${field.key} =（未设置）`);
        }
        continue;
      }
      if (field.type === 'boolean') {
        // boolean 走 select 两值（开/关）不走 confirm——s-9 修（03 §1.2
        // 2026-09-13 定形注）：07 §4.3 confirm 后端 Esc 折保守值 false、与
        // 显式「否」结构性不可辨，「取消 = 整次放弃」经 confirm 面不可表达
        // （旧码取消折「关」落盘违取消条款）；'' 取消信使同 select 律
        const current = typeof currentRaw === 'boolean' ? currentRaw : (field.default ?? false);
        const answer = await deps.ask.select(`${label}（当前 ${onOff(current)}）:${hint}`, [
          { value: 'true', label: '开' },
          { value: 'false', label: '关' },
        ]);
        if (answer === '') {
          return {
            ok: false,
            text: `已取消——${pluginId} config 编辑整次放弃（boolean 问询取消——零写盘零凭证写）。`,
          };
        }
        const value = answer === 'true';
        // 有效缺省与呈现行同源（field.default ?? false 兜底收尾）——缺席布尔
        // 的 defaultSource 恒 undefined，答「关」（= 呈现现值）会被误判偏离
        // 而落行，违缺省烘焙回避律（烙进 false 后作者改 default 不再传播）；
        // 判据改用 effectiveDefault：答等于有效缺省即随缺省不落行（fromRow
        // 腿短路在前——行在场恒写语义不变）
        const effectiveDefault = fromRow ? rowConfig[field.key] : (fromDefaults ?? field.default ?? false);
        if (fromRow || value !== effectiveDefault) next[field.key] = value;
        receipt.push(`  ${field.key} = ${onOff(value)}`);
        continue;
      }
      // select：choices 即声明 options（值域单源）；'' = 取消/降级链保守值
      // （select 面永不 reject——ui-core 保守值恒 ''；options 值域结构性非空
      // 〔config-schema 深校验拒空 value〕，合法答复恒非 ''——'' 是取消唯一
      // 信使，按取消语义整次放弃，绝不落行〔落行即写坏插件：'' 不在值域，
      // 下次装载 PLUGIN_CONFIG_INVALID 拒载〕）
      const choices: readonly UiSelectChoice[] = field.options;
      const current = typeof currentRaw === 'string' ? currentRaw : field.default;
      const value = await deps.ask.select(
        `${label}${current === undefined ? '' : `（当前 ${current}）`}:${hint}`,
        choices,
      );
      if (value === '') {
        return {
          ok: false,
          text: `已取消——${pluginId} config 编辑整次放弃（select 问询取消——零写盘零凭证写）。`,
        };
      }
      if (fromRow || value !== defaultSource) next[field.key] = value;
      receipt.push(`  ${field.key} = ${value}`);
    }

    // —— 落盘序：行 config 整值替换（未声明键透传）→ secret 入盒 → reload ——
    const undeclared = Object.keys(rowConfig).filter((k) => !face.fields.some((f) => f.key === k));
    // 未声明键原样透传；经 Object.fromEntries 建自有键（收官复审扫尾批冷读第 3 轮清偿）：防未声明键 '__proto__' 改原型 / 丢键
    const newRowConfig: Record<string, unknown> = Object.fromEntries([
      ...undeclared.map((key) => [key, rowConfig[key]]),
      ...Object.entries(next),
    ]);
    // 行缺席且新 config 为空 = 零覆盖需求（全随缺省）——不造 overlay 空行；
    // 行在场则照写（幂等归一，未声明键清面场景亦达）
    const rowWriteNeeded = row !== undefined || Object.keys(newRowConfig).length > 0;
    if (rowWriteNeeded) {
      const write = setRowConfig(deps.dataDir, pluginId, newRowConfig, deps.fs);
      if (!write.ok) return { ok: false, text: write.message };
      rowWritten = true;
    }
    const ns = pluginNamespace(pluginId);
    for (const { key, value } of secrets) {
      deps.setCredential(ns, `config:${key}`, { apiKey: value, meta: { source: 'manual' } });
      writtenSecrets += 1; // 入盒即已写（onCredentialChanged 审计 seam 失败不折抵）
      deps.onCredentialChanged?.({ namespace: ns, name: `config:${key}`, action: 'add', origin: 'human' });
    }
    const changed = rowWriteNeeded || secrets.length > 0;
    if (changed) deps.requestReload();

    // 呈现纪律内嵌于回执逐字段行（secret 恒 '***'——secret 值结构性不落行，
    // maskConfigSecrets 的装载呈现位在 dump-config/list 面，此面无需再过一道）
    const undeclaredLine =
      undeclared.length === 0 ? '' : `\n未声明键透传 ${undeclared.length} 个：${undeclared.join('、')}`;
    const head = changed
      ? `已更新 ${pluginId} 配置（行 config 整值替换 + secret 入凭证盒）——已自动链 /reload（会话运行中自动排队，当前回复结束后执行）`
      : `无变更——全部保持默认（值与默认相同不写入，行只存覆盖值）`;
    return {
      ok: true,
      text: `${head}\n${receipt.join('\n')}${undeclaredLine}`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    // 问询期取消（落盘未达）= 整次放弃；落盘期异常按进度分档诚实回执——
    // 已写事实不谎称零写盘（行写盘在全部问询之后，问询期异常恒走首档）
    if (!rowWritten) {
      return {
        ok: false,
        text: `已取消——${pluginId} config 编辑整次放弃（零写盘零凭证写）：${reason}`,
      };
    }
    return {
      ok: false,
      text: `已写入 ${pluginId} 行 config（${writtenSecrets} 个 secret 已入凭证盒、未回滚）：${reason}——表单未完整收口，可重跑 /plugins config 覆盖修复或手编 enabled.yaml`,
    };
  }
}
