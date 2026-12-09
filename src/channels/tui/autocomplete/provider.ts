/**
 * 补全协议件（07 §4.1 引擎节件 6（组件与呈现装配件））：多行坐标协议 + 候选条目 + 取补全结果形。
 *
 * 多行坐标协议（承 berry @-mention 协议签名）：上下文带 lines/cursorLine/
 * cursorCol——按多行输入件坐标定位光标 token，弹层与源都只认本协议。
 * R6 批 10j：查询升**异步形**——源可返同步数组（union 快路）或 Promise
 * （重活源），signal 线传取消在途；同步源免包装同面。
 * R38（2026-12-02 TUI 对标 Codex 批，07 §4.1 L211 补全弹层条批注）：条目增
 * **类别标签位** kind 与**次级说明位** secondary（统一提及弹层——文件 / 目录 /
 * 技能 / 插件三类来源并流，次级说明 = 父目录 / 描述）；结果增**路由位** route。
 * R44 / R49 / R51（2026-12-03 规范先行批 3a）：
 * - 路由扩第四源 `skill`（`$` 技能提及）；
 * - 结果增源标识 `source: 'mention' | 'command' | 'skill'`（弹层按源分三形与固定视口）；
 * - 结果增等待态 `pending?: boolean`（源在途且空集首行显「加载中…」）。
 * 2026-12-09（落码冷读乙路 F1 勘正）：结果增**发查行位** `line`（代换坐标的行位——
 * 弹层锚行单源：锚文本取自发查 token 所在行、陈旧判定对拍光标行）。
 */

/** 补全上下文（多行输入件坐标——模型只读投影） */
export interface AutocompleteContext {
  readonly lines: readonly string[];
  readonly cursorLine: number;
  readonly cursorCol: number;
}

/**
 * 候选类别标签（R38 / R45 / R47——统一提及弹层类别标签与类型排序锚；对标 codex
 * tui/src/bottom_pane/mentions_v2/candidate.rs:22-48 MentionType 的 Plugin /
 * Skill / Task / File / Directory）。命令族条目无类别位（缺席）。
 */
export type AutocompleteItemKind = 'file' | 'dir' | 'skill' | 'plugin' | 'task';

/** 补全候选条目 */
export interface AutocompleteItem {
  /** 呈现主文案（@ 统一弹层文件/目录项为 basename；命令项为 `/name`） */
  readonly label: string;
  /** 右侧补充说明（命令弹层 desc 列对齐 + 按词换行 dim 段） */
  readonly detail?: string;
  /**
   * 类别标签位（R38 / R45）：统一提及弹层行尾 6 宽类型标签左对齐（Plugin /
   * Skill / Task / File / Dir）。缺席 = 无类别（命令族条目 / 披露行）。
   */
  readonly kind?: AutocompleteItemKind;
  /**
   * 次级说明位（R38 / R45——父目录 / 描述）：统一提及弹层文件条目的父目录
   * （根下 `./`）、技能与插件条目的描述；命令弹层中在场时优先于 detail。
   */
  readonly secondary?: string;
  /**
   * 整 token 代换单位：完整新 token 文本（含触发前缀——'/model '、
   * '@"my file.txt"'、'$review'；引号形防尾空格击穿）。
   */
  readonly replacement: string;
  /**
   * Tab 即派发位（R25 ① Tab 分职例外——2026-12-02 TUI 对标 Codex 批，对标
   * codex tui/src/bottom_pane/chat_composer/slash_input.rs:289-308、:539-541）：
   * true = 弹层选中本条时 Tab 不补全、整 token 代换成 replacement 后即刻提交
   * 派发（消费例 = 命令弹层选中项 `/skills`）。缺省 false = Tab 应用补全。
   */
  readonly dispatchOnTab?: boolean;
  /**
   * 可选排序分（R47——源侧预计算分值，越小越靠前；合流排序单源消费，不入呈现面）。
   */
  readonly score?: number;
  /**
   * 可选显示名命中标记（R47——工具候选显示名命中优先于次级搜索词命中）。
   */
  readonly nameMatched?: boolean;
}

/**
 * 补全路由（R38 + R49——四源路由各自的命名言，collect 收口注入）：
 * - command = 首行列 0 起手的命令名段；
 * - argument = 已终结命令名后的参数段；
 * - mention = `@` 前缀 token（任意位置）；
 * - skill = `$` 前缀技能提及 token（任意位置，R49）。
 */
export type AutocompleteRoute = 'command' | 'argument' | 'mention' | 'skill';

/**
 * 弹层呈现源形态（R44——三形分立单源）：
 * - mention = `@` 统一弹层（定高 17 行全件）；
 * - command = `/` 命令弹层与参数弹层（纯条目行形，支持描述按词换行）；
 * - skill = `$` 技能弹层（条目行 + 上下溢出位 + 底行键位，量高 clamp(1, n, 8) + 3）。
 */
export type AutocompleteSource = 'mention' | 'command' | 'skill';

/** 取补全结果（token 代换区间 = 发查 token 所在逻辑行的 [start,end)） */
export interface AutocompleteResult {
  readonly items: readonly AutocompleteItem[];
  /**
   * 过滤查询原文（挖掘 29 轮批 C 件 a——弹层命中字符 bold 供数）：collect
   * 收口注入（四路由各自的去前缀 query——命令名去 /、mention 去 @、skill 去 $、
   * 参数 token 原文）。
   */
  readonly query: string;
  /**
   * 发查 token 所在逻辑行（2026-12-09 落码冷读乙路 F1 勘正——代换坐标的行位，与
   * replaceStart / replaceEnd 合成完整坐标「行 + 行内区间」）：provider 发查时自上下文
   * cursorLine 注入（同步腿 / 异步腿 / 等待态占位三处同收口）。弹层锚行单源——锚文本
   * 取自该行（结果落位时光标可能已移至别行，不得以光标现行取锚）、陈旧判定对拍光标行。
   * 缺席 = 兼容旧夹具（弹层退取落位时光标行）。
   */
  readonly line?: number;
  /** 行内 UTF-16 起点（token 首，或邻接 sigil 时更靠右 sigil 的起点） */
  readonly replaceStart: number;
  /** 行内 UTF-16 终点（= 光标位——只代换光标前段） */
  readonly replaceEnd: number;
  /** 命中路由（R38 / R49——collect 收口注入，弹层键面分职判据） */
  readonly route: AutocompleteRoute;
  /** 弹层呈现源标识（R44——collect 收口注入；缺席时弹层按 route 推导兼容旧夹具） */
  readonly source?: AutocompleteSource;
  /**
   * 等待态位（R51——源在途异步查询尚未落定）：true 且 items 空 → 弹层首行显
   * 「加载中…」（dim + italic）；items 非空时不显加载行。
   */
  readonly pending?: boolean;
}

/** 源返回形（union——同步数组快路 / Promise 异步源，R6 批 10j） */
export type AutocompleteItems = readonly AutocompleteItem[] | Promise<readonly AutocompleteItem[]>;

/** 取补全结果形（同 union 律——同步源同步交付、异步源微task 交付） */
export type AutocompleteOutcome = AutocompleteResult | null | Promise<AutocompleteResult | null>;
