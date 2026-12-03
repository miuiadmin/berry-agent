/**
 * 列表视口纯函数件（tui-screen 设计稿 §2.2 `ListSelectionView` 行——B7 收编）：
 * picker 族溢出指示视口收敛 `fitIndicatorViewport` 与光标步进 `stepCursorWrap`
 * 两枚纯函数自 `panels/panel-chrome.ts` 迁入本件为单源实现；`panel-chrome.ts`
 * 原名再出（四枚 picker 与 session-picker 既有调用方零破坏——四枚 picker 的
 * `ListSelectionView` 迁建归 B8）。
 *
 * 独立成件（不并入 `list-selection-view.ts`）的缘由：`ListSelectionView` 须复用
 * panel-chrome 的选中形单源（`activeRowStyleOf` / `paintSelectionRow` / `CURSOR_MARK`），
 * 若 panel-chrome 反向依赖 list-selection-view 即成环——本件为两者共同的下游纯函数层，
 * 零依赖（不引 engine / theme），DAG 单向。
 *
 * 两函数语义与迁出前逐式同源（注释随迁——既有 `panel-chrome.test.ts` 锁全量承接）：
 * - `fitIndicatorViewport`：溢出时视口上/下各让一行给 dim 边行「↑/↓ N 更多」——
 *   **隐藏侧才预留**（berry picker 族现行律）；预留翻转可能把光标挤出收窄窗——逐轮
 *   重夹取收敛（三轮封顶防振荡）；
 * - `stepCursorWrap`：|delta|=1 **环绕**（顶行 ↑ 绕底、底行 ↓ 绕顶——长清单肌肉记忆
 *   闭环），大步（翻页 / 端跳）**夹取**（codex scroll_state「Page movement intentionally
 *   does not wrap」——大步环绕是迷路不是导航）。
 *
 * 注：`ListSelectionView` 自体的 8 行帽与上下指示位**恒预留**（R168——滚动高度稳定，
 * 与本件 `fitIndicatorViewport` 的「隐藏侧才预留」律分立）不走本件预留分支，仅消费
 * `stepCursorWrap`；`fitIndicatorViewport` 在本件仅承载存量调用方的再出义务。
 */
export interface IndicatorViewportFit {
  /** 收敛后视口首行（光标恒在收窄窗内——预留行不遮在选行） */
  readonly offset: number;
  /** 条目实占行数（扣除上/下边行预留——条目+边行实占恰满视口，零行外溢） */
  readonly cap: number;
  /** 边行在立判据（视口 ≥3 行且溢出——矮窗/不足视口零边行原窗直排） */
  readonly on: boolean;
}

/**
 * picker 族溢出指示视口收敛（39 池 P4 件收编单源）：溢出时视口上/下各让一行
 * 给 dim 边行「↑/↓ N 更多」（moreHint 单源词面）；预留翻转可能把光标挤出
 * 收窄窗——逐轮重夹取收敛（预留位随 offset 变动重算，三轮封顶防振荡）。
 * 消费位约定：先经全窗 clampOffset（maxOffset 上界），再入本段；返回 offset
 * 回写调用方视口位（render 内收敛——与 clampOffset 同一 offset 账）。
 * 谱系：界面美化役 2026-10-01 美学批在 theme-picker 首创（「三行预留收窄窗」
 * ——溢出时视口让一行给边行），rewind/model picker 同构复写；本段将其提为
 * 共享段（stepCursorWrap 收编同谱——件间不一致封堵），offset/cursor/count
 * 三参同一行空间即可（model picker 组头展开行空间同适）。
 */
export function fitIndicatorViewport(
  viewHeight: number,
  offset: number,
  cursor: number,
  count: number,
): IndicatorViewportFit {
  const on = viewHeight >= 3 && count > viewHeight;
  let off = offset;
  let cap = viewHeight;
  for (let round = 0; round < 3; round++) {
    const topReserve = on && off > 0;
    const afterTop = viewHeight - (topReserve ? 1 : 0);
    const bottomReserve = on && count - off - afterTop > 0;
    cap = afterTop - (bottomReserve ? 1 : 0);
    // 光标恒在收窄窗内（越窗提窗/压窗——预留翻转后再收敛，三轮封顶）
    if (cursor < off) {
      off = cursor;
      continue;
    }
    if (cursor >= off + cap) {
      off = cursor - cap + 1;
      continue;
    }
    break;
  }
  return { offset: off, cap, on };
}

/**
 * picker 族光标步进单源（挖掘 35 轮 B6——codex scroll_state 单步环绕/翻页
 * 夹取分立律 berry 化）：|delta|=1 **环绕**（顶行 ↑ 绕底、底行 ↓ 绕顶——长
 * 清单肌肉记忆闭环，到头不必回按反向）；大步（翻页 PgUp/PgDn/滚轮 ±3/
 * 端跳）仍**夹取**（codex 原文注释「Page movement intentionally does not
 * wrap」——大步环绕是迷路不是导航）。七件 picker 族 moveCursor 收编换引；
 * viewer 族（memory/skills）与向导/弹层不随迁（阅读模型与表单模型分立，
 * 保留首末停驻夹取形）。
 */
export function stepCursorWrap(cursor: number, delta: number, count: number): number {
  if (count <= 0) return 0; // 空表守卫（调用方另有 length>0 门——内置防御位）
  if (delta === 1) return (cursor + 1) % count;
  if (delta === -1) return (cursor - 1 + count) % count;
  return Math.max(0, Math.min(count - 1, cursor + delta)); // 大步夹取
}
