/**
 * 配置向导提问器接口（07 §4.1 onboarding ob-3——/setup 向导交互契约；
 * 2026-09-28 模型渠道批 C-3 v2 重做 + 明文翻裁；2026-12-03 TUI 对标 Codex 批
 * R193 逐级返回 / R194 录入屏 / R195 七法扩八法 `form`）：流程件（host/
 * setup-wizard）纯函数化——一切呈现经本接口注入，流程分支直锁测试零 TUI 渲染
 * 依赖；TUI 实装（tui/panels/setup-wizard 副屏相态机件）实现本接口。接口居
 * channels 公开面（host → channels 既有边，实装件内消费同模块零新边）。
 *
 * 语义约定（两消费面共守）：
 * - **逐级返回**（R193）：各法 `esc` 结算 = 回 **`WIZARD_BACK`** 哨兵——流程侧
 *   解释为返回上一级（首问 BACK = 中止该步）；select/multiselect/confirm 的
 *   `q` 与任何相的 ctrl+c / ctrl+d / 外部收屏 = 回 **undefined**——流程侧解释
 *   为中止向导（保存前中止 = 零改动）；confirm 的明确应答回 boolean；
 * - **层位注记 `nested`**：子层问句置 true（底行提示「esc 返回」）；缺席 =
 *   顶层（底行「esc 退出（保存前零改动）」）——呈现面只呈不判层，层级真源在
 *   流程侧；
 * - **坏形 / 失败红字 `error`**：流程侧重问同一问时携上次错因，呈现面在键面
 *   行之上红字呈（任一导航 / 录入 / 粘贴清除）；
 * - 录入回显**全明文**（2026-09-28 全明文翻裁——用户拍板：人面录入即所见；
 *   模型读侧 carve-out/注入腿净化/日志掩码等非人面维持各自纪律，规范 07 §8.4
 *   明文翻裁注）；preview（当前值完整显示）在场时空录入 = 沿用当前值
 *   （重入默认值语义——流程侧解释，呈现面只呈值）；
 * - multiselect（v2 新法——自定义渠道模型清单步）：空格切换勾选、enter
 *   回选中 id 清单（空清单合法——流程侧解释）；
 * - intro 非阻塞（fire-and-forget）；outro 阻塞至用户确认（任意键收尾）；
 * - `form`（R195 八法——**可选法**：缺席的旧实装 / 测试假 prompter 零义务，
 *   流程件须在缺位时自降级或跳过）：同屏多字段一次回值表。
 */

/**
 * 逐级返回哨兵（R193——07 §4.1 ob-3 v2 定形注「BACK 哨兵」）：channels 公开面
 * 导出的唯一 symbol；各法回 `WIZARD_BACK` = 用户按 esc 要回上一级（与
 * undefined〔中止〕分立——流程侧按层路由）。
 */
export const WIZARD_BACK: unique symbol = Symbol('WIZARD_BACK');

/** 各法回值共用的「逐级返回」位（流程侧 switch 判别用） */
export type WizardBack = typeof WIZARD_BACK;

/** 单选项（id = 流程回值；label = 呈现行；desc = 次行 dim 描述——v2 分桶
 * 选单的渠道元信息位（baseUrl 等），缺席不呈次行） */
export interface WizardSelectItem {
  readonly id: string;
  readonly label: string;
  /** 次行 dim 描述（协议/地址等元信息；缺席 = 单行呈现） */
  readonly desc?: string;
}

/** 列表选择请求 */
export interface WizardSelectRequest {
  readonly title: string;
  readonly items: readonly WizardSelectItem[];
  /** 预选项 id（重入默认值——光标初始位；缺席 = 首项） */
  readonly preselect?: string;
  /** 尾注行（dim 呈现——指路/说明；缺席不呈） */
  readonly note?: string;
  /**
   * 头行下的说明行集（R193 导航键面定形——首问原 intro 两行迁此：dim 逐行
   * 呈于头行下一行，块后空一行；缺席不呈）。与 note（条目后尾注）分位。
   */
  readonly description?: readonly string[];
  /** 子层位（在场 = 底行「esc 返回」；缺席 = 顶层「esc 退出（保存前零改动）」） */
  readonly nested?: boolean;
  /** 重问红字（键面行之上一行；缺席不呈） */
  readonly error?: string;
}

/** 多选请求（v2——模型清单勾选；items 同 select 形） */
export interface WizardMultiselectRequest {
  readonly title: string;
  readonly items: readonly WizardSelectItem[];
  /** 预选 id 集（重入默认值——勾选初始态；缺席 = 全不选） */
  readonly preselect?: readonly string[];
  /** 尾注行（dim 呈现；缺席不呈） */
  readonly note?: string;
  /** 子层位（同 select） */
  readonly nested?: boolean;
}

/** 文本录入请求 */
export interface WizardTextRequest {
  readonly title: string;
  /** 已存值完整回显（全明文翻裁——v1 头4尾4掩码预览退役；在场时空录入 = 沿用当前值） */
  readonly preview?: string;
  /** 输入提示（dim——粘贴容错说明等；缺席不呈） */
  readonly hint?: string;
  /**
   * 录入初值（R194——回录入相「保留 buffer」的流程侧载体：保存失败重试 /
   * confirm 返回上一级重问时把已录值带回；缺席 = 空缓冲起）。与 preview
   * 〔已存值、只读〕分位——本值进缓冲可编辑。
   */
  readonly value?: string;
  /**
   * 空值占位（R194 录入屏——dim「粘贴或输入 API key」）：在场 = **圆角录入盒
   * 形**（API key 录入屏的字段级载体，不扩至全部 text 相——承 r-002 框语言
   * 复刻）；缺席 = 裸单行录入。
   */
  readonly placeholder?: string;
  /**
   * 必填位（R194）：空提交的「留框重问」由流程侧执法（required 且无 preview
   * 时空提交 → 流程携 error 重问）；呈现面据此知语义、不自行拦截。
   */
  readonly required?: boolean;
  /**
   * 环境变量名提示（R194——env 在场时 dim「检测到环境变量 `<NAME>`」）：**只
   * 读 env 名、永不回显值**；env 值不入 buffer（只读 preview 另呈）。
   */
  readonly envName?: string;
  /** 子层位（同 select） */
  readonly nested?: boolean;
  /** 重问红字（键面行之上一行；任一导航 / 录入 / 粘贴清除） */
  readonly error?: string;
}

/** 是非确认请求 */
export interface WizardConfirmRequest {
  readonly title: string;
  /** 附呈行（dim——v2 全值回执位：confirm 前直呈所录值；缺席不呈） */
  readonly lines?: readonly string[];
  /** enter 直取的缺省选择（重入敏感步缺省 false——防误触改配置） */
  readonly defaultYes: boolean;
  /** 子层位（同 select） */
  readonly nested?: boolean;
}

/** 表单字段（R195 八法 `form`——同屏多字段） */
export interface WizardFormField {
  /** 字段 id（回值表键） */
  readonly id: string;
  /** 字段标签（bold；必填带 `*`） */
  readonly label: string;
  /** 必填（星标 + 空提交表单内红字、焦点跳该字段） */
  readonly required?: boolean;
  /** 空值占位（dim） */
  readonly placeholder?: string;
  /**
   * 字段级输入提示（dim——字段行下一行常呈；缺席不呈）。与表单级 `note`（尾注
   * 一行）分位：说明某一字段怎么填的句子挂字段（随字段走、重问带回），整张
   * 表单的通用说明挂 note。无 form 法的降级路径把它透传给该字段的 text 问句
   * `hint`（同文案两位——所见即同一句）。07 §4.1 ob-3 向导批注（2026-12-05
   * 批 C·①「上下文窗口」选填字段的 hint 位）。
   */
  readonly hint?: string;
  /**
   * 闭集选项（在场 = 选择字段：值 = 选项 id，聚焦时 `←`/`→`/空格 切换选项——
   * 协议二选等枚举字段；缺席 = 自由单行文本）。
   */
  readonly options?: readonly WizardSelectItem[];
}

/** 表单请求（R195——同屏多字段一次回值） */
export interface WizardFormRequest {
  readonly title: string;
  /** 字段集（呈序即 Tab 序；末字段后呈「保存」行） */
  readonly fields: readonly WizardFormField[];
  /** 初值表（重问 / 编辑重入——键 = 字段 id；缺席字段 = 空） */
  readonly values?: Readonly<Record<string, string>>;
  /** 字段级红字（键 = 字段 id——流程侧语义校验失败重问时携；焦点跳首坏字段） */
  readonly errors?: Readonly<Record<string, string>>;
  /** 尾注行（dim；缺席不呈） */
  readonly note?: string;
  /** 子层位（同 select） */
  readonly nested?: boolean;
}

/** 收尾 tone（R194——成功态首行 ✓ 着 success 色、说明行 dim；缺席 = 中性） */
export type WizardOutroTone = 'success';

/**
 * 提问器八法（流程件唯一交互面——TUI 实装消费同一接口；v2 = 五法 + multiselect，
 * R-3 体验批 + busy，R195 + form）：各法回值 `undefined` = 中止、`WIZARD_BACK`
 * = 返回上一级（R193）。
 */
export interface WizardPrompter {
  /** 开场（非阻塞——流程随即进入首问） */
  intro(title: string, lines: readonly string[]): void;
  /** 列表选择（undefined = 中止；WIZARD_BACK = 返回上一级） */
  select(req: WizardSelectRequest): Promise<string | WizardBack | undefined>;
  /** 多选（勾选 id 清单；undefined = 中止；WIZARD_BACK = 返回上一级；空清单 = 明确全不选） */
  multiselect(req: WizardMultiselectRequest): Promise<readonly string[] | WizardBack | undefined>;
  /** 文本录入（undefined = 中止；WIZARD_BACK = 返回上一级；回值原样——剥前缀归流程侧单源；回显全明文） */
  text(req: WizardTextRequest): Promise<string | WizardBack | undefined>;
  /** 是非确认（undefined = 中止；WIZARD_BACK = 返回上一级） */
  confirm(req: WizardConfirmRequest): Promise<boolean | WizardBack | undefined>;
  /**
   * 忙等指示（R-3 体验批——拉取/探针等短等步的即时反馈）：非阻塞呈现
   * label，返回**清除函数**（幂等——调用侧 try/finally 恒调，防异常路径
   * 状态行残留）。**可选法**：缺席（旧实装/假 prompter）时流程件 no-op
   * 不炸（07 §4.1 ob-3 定形注 R-3 笔——busy 缺席 no-op 裁决）。
   */
  busy?(label: string): () => void;
  /**
   * 表单（R195 八法——**可选法**：同屏多字段，Tab/↑↓ 切字段、enter 下一字段 /
   * 保存行提交、字段内编辑、必填星标 + 表单内红字、esc 返回）。回值 = 字段
   * id → 值表；undefined = 中止；WIZARD_BACK = 返回上一级。缺席时流程件
   * 须自降级（旧实装 / 假 prompter 零义务——七法契约不破）。
   */
  form?(req: WizardFormRequest): Promise<Readonly<Record<string, string>> | WizardBack | undefined>;
  /** 收尾（阻塞至用户确认——任意键关屏；流程终局唯一出口；tone = 成功态样式） */
  outro(title: string, lines: readonly string[], tone?: WizardOutroTone): Promise<void>;
}
