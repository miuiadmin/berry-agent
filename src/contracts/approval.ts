/**
 * 审批 ask 跨模块词汇（07 §4.3 提问队列条款 + 04 §9 审批链的呈现载荷）。
 *
 * 属地裁决（批 11b 契约先行）：原住 channels/types.ts（批 10e-2 通道核
 * askApproval 面定稿时落）——conversation 件（fresh 作用域审批三件）消费
 * 同形而依 02 §4.1 边表不可达 channels，闭集词汇归位 contracts 单源；
 * channels 侧改 import + re-export，公开面零变化。
 */

/**
 * 审批 ask 应答闭集（07 §4.3 提问队列条款——审批入队契约）：approve/reject/
 * cancel/always/unavailable。收口语义两分立（对齐 04 §9 run 信号透传 ask 链）：
 * 会话关闭 / run 打断收口 → `'cancel'`（用户主动终止语境）；降级到底（全部
 * 后端无 approval capability——headless 单发形态的结构态）→ `'unavailable'`
 * （呈现面结构性无人可答——ApprovalService 侧落 outcome unavailable +
 * source timeout，04 §9 无应答者语义；2026-09-13 真模型实测批增，修前误答
 * `'cancel'` 致 decided 错标 cancel/user 双失真）；`always` + 草案的策略表
 * 回写经装配注入回调（onApprovalAlways）。
 */
export type ApprovalAskAnswer = 'approve' | 'reject' | 'cancel' | 'always' | 'unavailable';

/**
 * decide 消费面应答闭集（ApprovalAskAnswer 减 'unavailable'——第十一轮深扫
 * L6-2 定谳）：'unavailable' 只属于 answerer 产出面（全部后端无 approval
 * capability 的结构性自报值——ApprovalService 侧落 outcome 用，见上注），
 * 不是 decide 调用方可传的应答。运行时校验位（stdio 逐动词 schema / webui
 * DecideSchema / sdk jsonl 结构快校）早已四值闭集拒收该值，本类型把同一
 * 值域前移到编译期——decide 三消费位（SdkDecideRequest.answer /
 * WebuiDecideBody.answer / SdkClient.decide 签名）统一绑本形，传
 * 'unavailable' 编译即拒；ApprovalAskAnswer 五值形保留给 answerer 产出面
 * （queue/ask 载荷与 fail-closed 注入位）不动。
 */
export type ApprovalDecideAnswer = Exclude<ApprovalAskAnswer, 'unavailable'>;

/**
 * 危险命令识别 v1 闭集的机面成员标识（十员 D1–D10——04 §9 L350 本日批注 ② 危险
 * 命令识别 v1 闭集 + 主控裁定注〔D1 扩认递归删除 / D3 扩认全 7 模式字面 / 新增
 * D10〕；成员取舍定形「成员总表自此十员」）。闭集词汇——扩容须规范先行改本表；
 * 判据本体在 safety 域（`src/safety/dangerous-command.ts`——词法、引号感知分词、
 * 按段判），本件只承载词汇与人面词映射（03 §8 API 治理：词汇归 contracts 单源）。
 */
export const DANGEROUS_COMMAND_MEMBERS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10'] as const;

/** 危险命令成员机面标识（D1–D10 十员闭集） */
export type DangerousCommandMember = (typeof DANGEROUS_COMMAND_MEMBERS)[number];

/**
 * 成员人面词映射表（07 篇 §9 L417 本日批注 ② 与 04 L344 / L352 成员名表**逐字定稿**
 * ——原样承载、不改写；07 §4.4 话术律辖属）。ask 载荷 `reason`「已知危险命令：<成员名>」
 * 与面板理由行同表取词。
 */
export const DANGEROUS_COMMAND_MEMBER_NAMES: Readonly<Record<DangerousCommandMember, string>> = {
  D1: '递归或强制删除',
  D2: '提权执行',
  D3: '递归改权限或属主、全开放权限',
  D4: '磁盘镜像写',
  D5: '格式化与分区',
  D6: '写设备文件',
  D7: '远程脚本直接执行',
  D8: 'fork 炸弹',
  D9: '关机重启',
  D10: 'git 破坏性操作',
};

/**
 * 审批 ask 呈现载荷（07 §4.3——通道侧形）：channels 与 safety 边表互无边
 * （02 §4.1），safety 侧 ApprovalRequest 经装配根映射注入本形；`suggestedEntry`
 * = 「始终允许」草案条目（04 §9 ③ 策略表 allow 条目回写目标；无草案 = always 选项
 * 语义上不呈现、防御收口视同 approve）。
 */
export interface ApprovalAskRequest {
  /** 目标动作摘要（人可读一行——面板标题） */
  readonly summary: string;
  /** 请求方/理由（有则呈现说明段） */
  readonly reason?: string;
  /** 发起审批的工具名（有则呈现） */
  readonly toolName?: string;
  /** 挂起身份短形（多驱动单输入框下防串答） */
  readonly approvalId?: string;
  /** 「始终允许」草案条目（策略表 allow 条目回写目标；缺席 = always 防御收口视同 approve） */
  readonly suggestedEntry?: string;
  /**
   * tool 级裁决请求（B1——04 §9 工具级审批双向协议）：呈现面可显参数明细。
   * arguments 系**呈现消毒后形**（04 §7 出口治理③——sensitiveValues 值基腿
   * 同蒙、值基缺席降模式腿；消毒在守门组装位执行，本契约只见消毒后值）。
   */
  readonly toolCall?: {
    readonly callId: string;
    readonly toolName: string;
    /** 消毒后参数（呈现面投影形——非执行真值） */
    readonly arguments: Record<string, unknown>;
  };
  /**
   * 持久规则候选集（B1——04 §9：v1 每族恰一档〔窄→宽不设——entryMatches
   * 结构性辖〕；空格呈现形 `${tool} ${pattern}` 与 suggestedEntry 同源；
   * danger 高位恒不携带）。呈现串仅显示层——结构真源在 ApprovalService
   * 的 approvalId → 候选集快照映射（应答 suggestionIndex 查回用）。
   */
  readonly suggestions?: readonly string[];
  /**
   * 审批请求来源线程（R148(a)——04 §10 L396 审批挂起通知位同源）：
   * 子代理 / 后台任务发起的审批由装配层（subagent-factory / approval-wiring）
   * 注入 job 名与子会话 id；TUI 审批面板据此呈现线程来源行与 `o` 键跳转
   * （onFocusSession(origin.sessionId)，切焦不打断）及页脚「或按 o 查看线程」；
   * 缺席 = 当前会话自身请求（无线程行、无 o 提示且 o 键层内终局）。
   */
  readonly origin?: {
    readonly jobName?: string;
    readonly sessionId: string;
  };
  /**
   * 危险命令识别命中位（04 §9 L344 本日主控补充注 ②——面板知「命中」的结构载体；
   * 2026-12-05 YOLO 线 Stage 2 词法层落码批入位，ask 载荷的装配归守门另件）。
   * member = 机面成员标识 D1–D10（闭集——`DANGEROUS_COMMAND_MEMBERS`）；成员人面词
   * 经 `DANGEROUS_COMMAND_MEMBER_NAMES` 映射（channels 与 safety 均可引——两者间无
   * DAG 边，面板不复判）。ask 载荷 `reason` 仍携人面句供理由行直用。
   */
  readonly dangerousCommand?: { readonly member: DangerousCommandMember };
}

/**
 * 审批应答伴行载荷（B1——04 §9：decision 袋——answer 位维持闭集不动，伴行
 * 键统一收本袋单源〔二轮快冷读 新-2〕）。approve 伴 updatedInput（参数改写
 * ——整值替换执行、同蒙呈现消毒）；always 伴 suggestionIndex（规则选定索引
 * ——ApprovalService 结构快照查回，选定条目经 persistToolPolicy 唯一正门
 * 回写）。reject/cancel 伴行任一键 = schema 层拒整个 decide 请求（三消费位
 * 同判——04 §9 B1 ③）。
 */
export interface ApprovalDecisionPayload {
  /** approve 伴行：改写后工具参数（整值替换——执行面与审计面同值） */
  readonly updatedInput?: Record<string, unknown>;
  /** always 伴行：suggestions 序号（结构快照查回真源；单条旧形 = 索引 0 语义等价） */
  readonly suggestionIndex?: number;
  /**
   * always 伴行：会话级范围（2026-12-05 YOLO 线 Stage 2b-①——05 §1.1 `approval/decided`
   * 行本日批注：答案 `always` 的会话级形——用户选「本会话不再询问此命令」：只入会话
   * 粘性表的精确键、不落 tool-policy.json；同 `suggestionIndex` 律随 decision 袋承载）。
   * 答案闭集五值不扩——会话级语义经本位表达；落账 `decision: 'always'` + `scope: 'session'`
   * （答案如实、范围随账——审计可分辨会话级与落表级；落表级 `always` 维持无本位）。
   * 产出面 = TUI 后端（经 answerer 结构形答案）；SDK / ACP / webui 线面不产出（各 decide
   * 入口的伴行键校验维持 closed——携本键即 schema 拒）。
   */
  readonly scope?: 'session';
}

/**
 * askApproval 应答解析形（B1——04 §9 管道位：信封可变载荷 answer 位维持
 * ApprovalAskAnswer 闭集，decision 伴行袋经 answerer 就地写；本形 =
 * channels UiBackend.askApproval 与 conversation approval-wiring 的解析
 * 联合——裸答案形（旧消费方）与结构形并存，decision 缺席 = 无伴行）。
 */
export type ApprovalAnswer =
  ApprovalAskAnswer | { readonly answer: ApprovalAskAnswer; readonly decision?: ApprovalDecisionPayload };
