/**
 * list / pager 键面单源消费面（R157——2026-12-03 TUI 对标 Codex 批 3a，07 §4.1
 * L211 / L253 翻档批注）。
 *
 * 键面真源 = 动作册 `list.*` / `pager.*` 两域条目（keys/registry.ts——codex
 * ListKeymap tui/src/keymap.rs:2182-2204 与 PagerKeymap :2159-2181 对位）；本件
 * 只做「键事件 → 列表 / 分页动作」的归一查表，不另持键表（R09 作用域机制落地前
 * 两域以投影位入册——overridable: false，用户覆盖不改其键；作用域隔离靠层序：
 * overlay / 副屏先于主面消费）。
 *
 * 消费位：SelectPanel（ctrl+p / ctrl+n / ctrl+k / ctrl+j 上下移、ctrl+b / ctrl+f
 * 翻页）、ScrollView（j / k 单行、space / shift+space / ctrl+b / ctrl+f 翻页、
 * ctrl+u / ctrl+d 半页）。横向键（← / ctrl+h、→ / ctrl+l）仅对有横向语义的面
 * 生效（如会话选择器工具栏——R34），纵向面不消费。可搜索面（打字过滤 picker）
 * 裸字母 j / k 入 query 不作导航——text 轨天然先归 query，不经本件。
 *
 * 同键异义账（r-023）：ctrl+p = list.move-up vs editor.history-prev（让位
 * global.model-cycle 后——终裁 30 ①），按作用域隔离； berry 产线 shift+space
 * 在 kitty flag 1 / legacy 两轨均落 text ' '（shift 位不可辨）——page-up 的
 * shift+space 形只在显式携 shift 位的 key 事件上识别，与 shift+left 同类。
 */
import { ACTION_CATALOG, keyEventToBinding, type KeyInput, type ActionScope } from './registry.js';

/** 列表导航动作（list 域——纵向面消费 move-up/down/page-up/page-down/jump-top/jump-bottom/accept/cancel） */
export type ListAction =
  | 'move-up'
  | 'move-down'
  | 'move-left'
  | 'move-right'
  | 'page-up'
  | 'page-down'
  | 'jump-top'
  | 'jump-bottom'
  | 'accept'
  | 'cancel';

/** 分页动作（pager 域——ScrollView 消费滚动族；close 归各 viewer 自持收屏路） */
export type PagerAction =
  | 'scroll-up'
  | 'scroll-down'
  | 'page-up'
  | 'page-down'
  | 'half-page-up'
  | 'half-page-down'
  | 'jump-top'
  | 'jump-bottom'
  | 'close';

/** 域条目 → 动作名 → 缺省键集 查表（册序——构造期一次） */
function keysByActionOf(scope: ActionScope): ReadonlyMap<string, readonly string[]> {
  const table = new Map<string, readonly string[]>();
  for (const def of ACTION_CATALOG) {
    if (def.scope !== scope) continue;
    table.set(def.id.slice(scope.length + 1), def.keys);
  }
  return table;
}

const LIST_KEYS = keysByActionOf('list');
const PAGER_KEYS = keysByActionOf('pager');

/**
 * 键事件 → 规范键串（空格归一：引擎 key 轨 ' ' 字符形与 'space' 命名形双轨——
 * 册面 'space' 具名键为准；ctrl+space 亦归 space 位——ctrl+space 不在任何
 * list/pager 键集，归一后仍不命中）。
 */
function bindingOf(ev: KeyInput): string | null {
  const binding = keyEventToBinding(ev);
  if (binding === null) return null;
  if (binding === ' ') return 'space';
  if (binding.endsWith('+ ')) return `${binding.slice(0, -1)}space`;
  return binding;
}

/** 通用查表：键串在域内命中的首个动作（册序——两域内各键唯一，无歧义） */
function lookup(table: ReadonlyMap<string, readonly string[]>, binding: string | null): string | null {
  if (binding === null) return null;
  for (const [action, keys] of table) {
    if (keys.includes(binding)) return action;
  }
  return null;
}

/** 键事件 → 列表动作（未命中 null——归上层其他键义） */
export function listActionOf(ev: KeyInput): ListAction | null {
  return lookup(LIST_KEYS, bindingOf(ev)) as ListAction | null;
}

/** 键事件 → 分页动作（未命中 null——归上层其他键义） */
export function pagerActionOf(ev: KeyInput): PagerAction | null {
  return lookup(PAGER_KEYS, bindingOf(ev)) as PagerAction | null;
}
