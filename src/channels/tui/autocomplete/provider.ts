/**
 * 补全协议件（07 §4.1 引擎节件 6（组件与呈现装配件））：多行坐标协议 + 候选条目 + 取补全结果形。
 *
 * 多行坐标协议（承 berry @-mention 协议签名）：上下文带 lines/cursorLine/
 * cursorCol——按多行输入件坐标定位光标 token，弹层与源都只认本协议。
 * R6 批 10j：查询升**异步形**——源可返同步数组（union 快路）或 Promise
 * （重活源），signal 线传取消在途；同步源免包装同面。
 */

/** 补全上下文（多行输入件坐标——模型只读投影） */
export interface AutocompleteContext {
  readonly lines: readonly string[];
  readonly cursorLine: number;
  readonly cursorCol: number;
}

/** 补全候选条目 */
export interface AutocompleteItem {
  /** 呈现主文案 */
  readonly label: string;
  /** 右侧补充说明（弹层右对齐 dim 段） */
  readonly detail?: string;
  /**
   * 整 token 代换单位：完整新 token 文本（含触发前缀——'/model'、
   * '@"my file.txt"' 引号形防尾空格击穿：label 含空格时源侧以引号包裹，
   * 后续输入的空白不再把 token 劈开击穿补全）。
   */
  readonly replacement: string;
  /**
   * Tab 即派发位（R25 ① Tab 分职例外——2026-12-02 TUI 对标 Codex 批，对标
   * codex tui/src/bottom_pane/chat_composer/slash_input.rs:289-308、:539-541
   * selected_command_dispatches_immediately_on_tab）：true = 弹层选中本条时
   * Tab 不补全、整 token 代换成 replacement 后即刻提交派发（消费例 = 命令弹层
   * 选中项 `/skills`——源侧铸造条目时置位）。缺省 false = Tab 应用补全。
   */
  readonly dispatchOnTab?: boolean;
}

/** 取补全结果（token 代换区间 = 光标所在逻辑行的 [start,end)） */
export interface AutocompleteResult {
  readonly items: readonly AutocompleteItem[];
  /**
   * 过滤查询原文（挖掘 29 轮批 C 件 a——弹层命中字符 bold 供数）：collect
   * 收口注入（三路由各自的去前缀 query——命令名去 /、mention 去 @、参数
   * token 原文）。弹层由 (label, query) 经 fuzzy 单源现算命中游程——无需
   * per-item ranges（命中位与过滤恒一致；源以非 label 键过滤时现算无命中
   * 即诚实不 bold）。
   */
  readonly query: string;
  /** 行内 UTF-16 起点（token 首） */
  readonly replaceStart: number;
  /** 行内 UTF-16 终点（= 光标位——只代换光标前段） */
  readonly replaceEnd: number;
}

/** 源返回形（union——同步数组快路 / Promise 异步源，R6 批 10j） */
export type AutocompleteItems = readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]>;

/** 取补全结果形（同 union 律——同步源同步交付、异步源微task 交付） */
export type AutocompleteOutcome = AutocompleteResult | null | Promise<AutocompleteResult | null>;
