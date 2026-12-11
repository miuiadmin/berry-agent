/** 宿主模型凭证绑定行取值：会话供血与网关模型发现共用相同的绑定顺序。 */
import { HOST_NAMESPACE } from '../../plugins/credentials/index.js';
import type { Store } from '../persist/index.js';

/** 绑定行胜者：凭证值仅供宿主请求组装。 */
type BindingWinnerRow = { readonly ns: string; readonly name: string; readonly apiKey: string };

/** 创建绑定行取值器；每次现读，只在同一取值器内去重告警。 */
export function createModelBindingResolver(
  store: Pick<Store, 'listCredentialProviders' | 'getCredential'>,
  warn: (message: string) => void,
): (providerId: string) => BindingWinnerRow | undefined {
  // 撞绑 warn 每 provider 恰一笔（进程内不刷屏——配置歧义一次留痕即够）
  const bindingCollisionWarned = new Set<string>();
  // 库读失败 warn 首笔留痕后静默 fail-open（逐请求 live 读下重复 warn 只刷屏）
  let bindingScanFailureWarned = false;

  /**
   * 绑定行撞绑解析（66 轮件 H 提为共享私有函数——03 §10.6 B3 条 8 批注
   * 「探测位与 liveBindingApiKey 扫描同实现」）：全表 live 读（无缓存）扫
   * modelProvider 绑定键行（坏形 meta 行不参与绑定、空值行不供血、单行解密
   * 失败跳过不连坐——消毒腿 :591 同律）+ 撞绑稳定全序（B3 冷读 M5 落码批
   * 定形——host 域 rank 0 → namespace 字典序 → 行名字典序，不随装载/插入序
   * 漂移）+ 撞绑 warn 每 provider 恰一笔。库读失败 catch 后 warn 首笔留痕、
   * fail-open 返 undefined。消费方两路同源单源：liveBindingApiKey（供血值
   * 面）与 bindingWinnerNamespaceOf（胜者域探测面）。
   */
  return (providerId): BindingWinnerRow | undefined => {
    const hits: BindingWinnerRow[] = [];
    try {
      for (const row of store.listCredentialProviders()) {
        const meta = row.meta;
        if (typeof meta !== 'object' || meta === null) continue;
        if ((meta as Record<string, unknown>).modelProvider !== providerId) continue;
        try {
          const entry = store.getCredential(row.namespace, row.provider);
          if (entry !== undefined && entry.apiKey.length > 0) {
            hits.push({ ns: row.namespace, name: row.provider, apiKey: entry.apiKey });
          }
        } catch {
          /* 单行坏跳过——供血面按行降级，不炸请求路 */
        }
      }
    } catch (err) {
      if (!bindingScanFailureWarned) {
        bindingScanFailureWarned = true;
        warn(
          `凭证绑定行扫描失败（provider=${providerId}，供血面 fail-open 不透传，后续同类失败静默）：` +
            `${err instanceof Error ? err.message : String(err)}`,
        );
      }
      return undefined;
    }
    if (hits.length === 0) return undefined;
    // 撞绑稳定全序：host 域 rank 0 → namespace 字典序 → 行名字典序
    const rank = (ns: string): number => (ns === HOST_NAMESPACE ? 0 : 1);
    hits.sort(
      (a, b) =>
        rank(a.ns) - rank(b.ns) ||
        (a.ns < b.ns ? -1 : a.ns > b.ns ? 1 : 0) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
    if (hits.length > 1 && !bindingCollisionWarned.has(providerId)) {
      bindingCollisionWarned.add(providerId);
      // 括号句随胜者域分形（纯插件域撞绑不印「host 域优先」——通则句与
      // 本例胜出原因分立，2026-09-16 装配簇核验微瑕修）
      const ruleText = hits[0]!.ns === HOST_NAMESPACE ? 'host 域优先' : '插件域字典序首行';
      warn(
        `provider ${providerId} 绑定行撞绑（${hits.length} 行声明 modelProvider）——取 ${hits[0]!.ns}/${hits[0]!.name}` +
          `（${ruleText}），其余行忽略`,
      );
    }
    return hits[0]!;
  };
}
