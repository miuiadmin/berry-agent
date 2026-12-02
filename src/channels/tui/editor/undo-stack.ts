/**
 * 泛型 undo 栈（多行输入件 Editor 件族基件——07 §4.1 引擎节件 6（组件与呈现装配件）
 * 「undo 上限收 v1」条款的载体）。
 *
 * clone-on-push：入栈即深拷贝快照（structuredClone），弹出直付（已脱钩
 * 无需再拷）；上限超量丢最旧（上限值码面定 100——与输入历史帽同值，
 * 规范只钉「有上限」不收数字）。
 *
 * 线性 undo / redo（R25 ⑤——2026-12-02 TUI 对标 Codex 批，editor.redo 入册；
 * 对标 codex tui/src/bottom_pane/chat_composer/edit_history.rs 双向历史）：
 * redo 栈与 undo 栈同帽同形——`undo(present)` 弹 undo 栈顶并把 present 深拷贝
 * 入 redo 栈；`redo(present)` 弹 redo 栈顶并把 present 回 undo 栈**不清 redo**
 * （链上后续重做仍可达）；新编辑步 `push` 清 redo（分叉即弃重做域）；
 * `clear` 两栈同清。
 */
/** 快照类型约束：可 structuredClone 的纯数据形 */
// （泛型约束不写死——structuredClone 接受任意可克隆值，调用面以类型保证）

/** undo 栈：深拷贝快照栈 + 上帽丢最旧 + 线性 redo 伴生栈 */
export class UndoStack<S> {
  private readonly stack: S[] = [];
  /** redo 伴生栈（R25 ⑤——undo 路入、redo 路出、新编辑步清） */
  private readonly redoStack: S[] = [];

  constructor(private readonly limit: number = 100) {}

  /** 深拷贝入栈（超帽丢最旧——最近编辑永远可撤）；新编辑步即弃重做域 */
  push(state: S): void {
    this.stack.push(structuredClone(state));
    if (this.stack.length > this.limit) this.stack.shift();
    this.redoStack.length = 0;
  }

  /** 弹出最近快照（空栈 undefined）——底层弹出，不维护 redo 账（undo 路请走 undo()） */
  pop(): S | undefined {
    return this.stack.pop();
  }

  /**
   * 撤销一步：弹出 undo 栈顶快照返调用方恢复，present（撤前现态）深拷贝入
   * redo 栈（同帽丢最旧）。undo 栈空返 undefined 且 redo 栈不动。
   */
  undo(present: S): S | undefined {
    const snapshot = this.stack.pop();
    if (snapshot === undefined) return undefined;
    this.redoStack.push(structuredClone(present));
    if (this.redoStack.length > this.limit) this.redoStack.shift();
    return snapshot;
  }

  /**
   * 重做一步：弹出 redo 栈顶快照返调用方恢复，present（重做前现态）深拷贝回
   * undo 栈（同帽丢最旧）——**不清 redo**（链上后续重做仍可达）。redo 栈空
   * 返 undefined。
   */
  redo(present: S): S | undefined {
    const snapshot = this.redoStack.pop();
    if (snapshot === undefined) return undefined;
    this.stack.push(structuredClone(present));
    if (this.stack.length > this.limit) this.stack.shift();
    return snapshot;
  }

  /** 清空（提交后弃撤回域——两栈同清） */
  clear(): void {
    this.stack.length = 0;
    this.redoStack.length = 0;
  }

  get length(): number {
    return this.stack.length;
  }

  /** 可重做步数观测面（canRedo 判据） */
  get redoLength(): number {
    return this.redoStack.length;
  }
}
