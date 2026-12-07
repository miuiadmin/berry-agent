/**
 * ui 原语分发核（07 §4.3 签名定稿的通道无关编排面——2026-09-06 channels 纵切批）。
 *
 * 职责三块：①降级判定——通道不支持的原语按「notify 化」降级
 * （select→input→notify、confirm→input→notify——插件不感知通道能力差异）；
 * ②阻塞原语编排——入提问队列（与审批 ask 同队列）+ 多后端并发竞速
 * （04 §9 跨入口先答先得，败腿经 signal 撤销）；③widget 会话级单槽
 * （后写胜前写、置 null 清空——07 §4.3 setWidget 多写者语义）。
 *
 * 撤销面（07 §4.3）：外部 signal abort 或队列收口 → 保守值收场
 * （confirm→false / select·input→''）——曾在屏者的撤销说明行归后端
 * signal 消费实现，核只负责 abort 传播与结算。
 *
 * 核级 API 一律显式 sessionId（多会话归属的机器位）；ctx.ui 薄包装绑
 * 「当前会话」归 host 装配批。后端移除（removeBackend）时在飞问询的收口
 * 是后端自身义务（移除前 settle 或经 signal abort）——装配级事件，核不代管。
 */

import type {
  ApprovalAnswer,
  ApprovalAskAnswer,
  ApprovalAskRequest,
  ApprovalDecisionPayload,
  AskKind,
  AskSettledNotice,
  NotifyLevel,
  UiAskOptions,
  UiBackend,
  UiInputOptions,
  UiQuestion,
  UiQuestionsResult,
  UiSelectChoice,
} from './types.js';
import { AskQueue } from './ask-queue.js';
import { redactKnownSecretValues, redactSensitiveText } from '../contracts/index.js';

/** ask 编舞的呈现体：收到内部 signal（败腿/撤销传播位），返回该问询的答案 */
type AskPresenter<T> = (signal: AbortSignal) => Promise<T>;

/** 空输入占位词（挖掘 36 轮 [2] 定形——呈现面可辨「答了空」与「没答」；answerOf 与掩码豁免判共用单源） */
const EMPTY_ANSWER_TEXT = '（空）';

/** 敏感答案定长掩形（挖掘 37 轮件 3——04 §7 reason 闭集第五员；不泄长度） */
const MASKED_SENSITIVE_ANSWER = '[REDACTED:sensitive-input]';

/** questions isSecret 题落史保守占位词（规范未写明文形时取保守形：不存明文、只存已答标记） */
const SECRET_QUESTION_ANSWERED_MARK = '（已答，已隐藏）';

/**
 * answerOf 产出口掩码（挖掘 37 轮件 3——04 §7 执法位=answerOf 产出口非
 * 管道链尾）：空占位词豁免（掩『（空）』是伪安全）；sensitive 旗 → 定长
 * 掩形；否则两腿兜底扫描（值基先行 + 模式腿——redactAll 同序）命中即掩
 * 整段（词条旗治调用方已知、扫描腿治漏报——并集制）。原文照常 resolve
 * 归调用方（调用方自持处置权）——本掩码只辖落史/呈现段。
 */
function maskSensitiveAnswer(
  raw: string,
  sensitive: boolean,
  sensitiveValues: (() => readonly string[]) | undefined,
): string {
  if (raw === EMPTY_ANSWER_TEXT) return raw;
  if (sensitive) return MASKED_SENSITIVE_ANSWER;
  const scanned = redactSensitiveText(redactKnownSecretValues(raw, sensitiveValues?.() ?? []));
  return scanned === raw ? raw : MASKED_SENSITIVE_ANSWER;
}

export class UiCore {
  private readonly backendsGetter: () => readonly UiBackend<never>[];
  private readonly askQueue: AskQueue;
  /** 审批 always 的策略表回写注入（07 §4.3 提问队列条款——装配接线） */
  private readonly onApprovalAlways: ((entry: string) => void) | undefined;
  /**
   * ask 收场通知注入（挖掘 36 轮 [2]——07 §4.1 问答落史行）：阻塞三件收场
   * 单点发射（记录位定谳归核——后端面无会话语境，后端层记录跨会话错挂 +
   * 竞速败腿误记已取消两害结构性不可救）；缺席 = 零通知零行为。
   */
  private readonly onAskSettled: ((notice: AskSettledNotice) => void) | undefined;
  /**
   * 敏感值兜底扫描集（挖掘 37 轮件 3——ChannelsOptions.sensitiveValues 穿线）：
   * answerOf 产出口两腿扫描之值基腿源。缺席 = 空集（模式腿照常在场）。
   */
  private readonly sensitiveValues: (() => readonly string[]) | undefined;
  /** widget 会话级单槽（07 §4.3——per-session 恰一槽，后写胜前写） */
  private readonly widgets = new Map<string, { node: unknown }>();

  constructor(
    backendsGetter: () => readonly UiBackend<never>[],
    askQueue: AskQueue,
    onApprovalAlways?: (entry: string) => void,
    onAskSettled?: (notice: AskSettledNotice) => void,
    sensitiveValues?: () => readonly string[],
  ) {
    this.backendsGetter = backendsGetter;
    this.askQueue = askQueue;
    this.onApprovalAlways = onApprovalAlways;
    this.onAskSettled = onAskSettled;
    this.sensitiveValues = sensitiveValues;
  }

  private backends(): readonly UiBackend<never>[] {
    return this.backendsGetter();
  }

  /** 能力过滤：声明且实现俱在才 capable（防后端声明能力而缺实现——防御位） */
  private capable<K extends 'confirm' | 'select' | 'input' | 'questions' | 'approval' | 'setStatus' | 'setWidget'>(
    cap: K,
  ): UiBackend<never>[] {
    // 能力键与方法名同名惯例的唯一例外：approval 位的方法面叫 askApproval
    //（与服务面同名——UiBackend 上 confirm/select/input/questions 方法名即能力名）
    const method = cap === 'approval' ? 'askApproval' : cap;
    return this.backends().filter(
      (b) => b.capabilities[cap] === true && typeof (b as unknown as Record<string, unknown>)[method] === 'function',
    );
  }

  /** 是否存在支持多问题提问面板的在线后端（R141——供 request_user_input 工具 fail-closed 判据消费） */
  hasQuestionsBackend(): boolean {
    return this.capable('questions').length > 0;
  }

  // ---- 非阻塞三件（纯活体层——07 §4.3 语义纪律：不落日志不入队） ----

  /**
   * 一次性通知：扇出全部后端（level 档识别与 info 归一归后端呈现侧）。opts 透传
   * 契约面 UiBackend.notify 全形（R72 `hint?` 加法随契约——不消费的后端零变）
   */
  notify(message: string, opts?: { level?: NotifyLevel; hint?: string }): void {
    for (const b of this.backends()) {
      if (b.capabilities.notify) b.notify(message, opts);
    }
  }

  /** 状态行更新：扇出 capable 后端（last-writer-wins 天然）；零 capable no-op */
  setStatus(sessionId: string, status: string): void {
    for (const b of this.capable('setStatus')) b.setStatus?.(sessionId, status);
  }

  /** widget 单槽：后写胜前写、置 null 清空；扇出 capable 后端 */
  setWidget(sessionId: string, node: unknown | null): void {
    if (node === null) {
      this.widgets.delete(sessionId);
    } else {
      this.widgets.set(sessionId, { node });
    }
    for (const b of this.capable('setWidget')) b.setWidget?.(sessionId, node);
  }

  /** 当前槽值（repaint 载荷消费——焦点切换重画带上该会话槽） */
  widgetOf(sessionId: string): { node: unknown } | null {
    return this.widgets.get(sessionId) ?? null;
  }

  /** 观众探针：任一后端自报有观众（TUI 恒真 / webui 在线连接数 > 0 / 零后端即假） */
  hasAudience(): boolean {
    return this.backends().some((b) => b.hasAudience());
  }

  // ---- 阻塞三件（入提问队列——与审批 ask 同队列 per-session FIFO） ----

  /** 是/否确认（降级链：confirm 后端 → input 后端〔(y/n) 形〕→ notify 化 + 保守值 false） */
  confirm(sessionId: string, message: string, opts?: UiAskOptions): Promise<boolean> {
    const sourceLabel = opts?.sourceLabel;
    return this.ask(
      sessionId,
      'confirm',
      opts?.signal,
      () => false,
      (signal) => {
        const askOpts: UiAskOptions = sourceLabel !== undefined ? { signal, sourceLabel } : { signal };
        const direct = this.capable('confirm');
        if (direct.length > 0) {
          return Promise.race(direct.map((b) => b.confirm!(message, askOpts)));
        }
        const viaInput = this.capable('input');
        if (viaInput.length > 0) {
          // confirm→input 降级（07 §4.3 降级路径同链透传）：(y/n) 形、答 y/yes 为真
          const prompt = `${message} (y/n)`;
          return Promise.race(viaInput.map((b) => b.input!(prompt, askOpts))).then((answer) =>
            /^y(es)?$/i.test(answer.trim()),
          );
        }
        // notify 化到底：呈现问句后保守值收场（无人可答——fail-closed）
        this.notify(message);
        return Promise.resolve(false);
      },
      // 落史记录（挖掘 36 轮 [2]）：问题 = message 单源（降级腿记原问题非降级
      // 提示文）；confirm 答案映射 是/否
      { question: message, answerOf: (v) => (v ? '是' : '否') },
    );
  }

  /** 单选（降级链：select 后端 → input 后端〔编号列表形〕→ notify 化 + 保守值 ''） */
  select(sessionId: string, message: string, choices: readonly UiSelectChoice[], opts?: UiAskOptions): Promise<string> {
    const sourceLabel = opts?.sourceLabel;
    return this.ask(
      sessionId,
      'select',
      opts?.signal,
      () => '',
      (signal) => {
        const askOpts: UiAskOptions = sourceLabel !== undefined ? { signal, sourceLabel } : { signal };
        const direct = this.capable('select');
        if (direct.length > 0) {
          return Promise.race(direct.map((b) => b.select!(message, choices, askOpts))).then((answer) =>
            validateChoice(answer, choices),
          );
        }
        const viaInput = this.capable('input');
        if (viaInput.length > 0) {
          // select→input 降级（Web 通道维持同款——07 §4.3）：编号列表提示、手输 value
          const prompt = `${message}\n${choices.map((c, i) => `${i + 1}. ${c.label} → ${c.value}`).join('\n')}`;
          return Promise.race(viaInput.map((b) => b.input!(prompt, askOpts))).then((answer) =>
            validateChoice(answer, choices),
          );
        }
        this.notify(`${message}\n${choices.map((c) => `- ${c.label} → ${c.value}`).join('\n')}`);
        return Promise.resolve('');
      },
      // 落史记录（挖掘 36 轮 [2]）：label 优先、缺席回 value（validateChoice
      // 保守塌缩 ''→answered + label 缺席回 value——空串裸呈由 input 形「（空）」
      // 语义承担位不同，select 塌缩答案裸呈 '' 仅发生在 choices 空集极端形）
      { question: message, answerOf: (v) => choices.find((c) => c.value === v)?.label ?? v },
    );
  }

  /** 自由文本输入（降级链：input 后端 → notify 化 + 保守值 ''） */
  input(sessionId: string, message: string, opts?: UiInputOptions): Promise<string> {
    const sourceLabel = opts?.sourceLabel;
    return this.ask(
      sessionId,
      'input',
      opts?.signal,
      () => '',
      (signal) => {
        const viaInput = this.capable('input');
        if (viaInput.length > 0) {
          // sensitive 透传（挖掘 37 轮件 3）：后端呈现面自判（TUI 应答车
          // 点符回显 + 提交路双跳豁免位）；webui 件零消费无害。
          // initialText 透传（R181——07 L406 input 条预填位）：缺席不携键（后端
          // 零行为变）；核不读不判——预填语义归后端应答车
          // sourceLabel 透传（R148(a)——异会话来源行消费位；缺席不携键）
          return Promise.race(
            viaInput.map((b) =>
              b.input!(message, {
                placeholder: opts?.placeholder,
                signal,
                sensitive: opts?.sensitive,
                ...(opts?.initialText !== undefined ? { initialText: opts.initialText } : {}),
                ...(sourceLabel !== undefined ? { sourceLabel } : {}),
              }),
            ),
          );
        }
        this.notify(message);
        return Promise.resolve('');
      },
      // 落史记录（挖掘 36 轮 [2]）：input 原文；空输入记「（空）」——占位词面
      // （查四批准词锁在册——非裸空串，呈现面可辨「答了空」与「没答」）。
      // sensitive 位随 record（挖掘 37 轮件 3）——answerOf 产出口汇点掩码消费
      { question: message, sensitive: opts?.sensitive === true, answerOf: (v) => (v === '' ? EMPTY_ANSWER_TEXT : v) },
    );
  }

  /**
   * 多问题提问原语（R141——07 §4.3 阻塞族第四件）：整组入提问队列一项（与
   * confirm/select/input/approval 同队同收口律，异会话 FIFO 不变）；有
   * `questions` 能力后端时并发竞速、胜出后 abort 撤销败腿；零能力后端（webui /
   * ACP / serve / SDK / headless）走 fail-closed 保守值 `{}` 收场；整组 abort
   * 或面板 Esc 取消均以 `{}` 收场并落 `outcome: 'cancelled'`。
   */
  questions(sessionId: string, questions: readonly UiQuestion[], opts?: UiAskOptions): Promise<UiQuestionsResult> {
    const firstSummary = questions[0]?.question || questions[0]?.header || '';
    const ownEntryOf = (result: UiQuestionsResult, id: string) => (Object.hasOwn(result, id) ? result[id] : undefined);
    const pickTarget = (result: UiQuestionsResult) => {
      const firstQ = questions[0];
      const firstEntry = firstQ !== undefined ? ownEntryOf(result, firstQ.id) : undefined;
      if (
        firstQ !== undefined &&
        firstEntry !== undefined &&
        ((firstEntry.answer !== undefined && firstEntry.answer !== '') ||
          (firstEntry.note !== undefined && firstEntry.note.trim() !== ''))
      ) {
        return { question: firstQ, entry: firstEntry };
      }
      for (const q of questions) {
        const entry = ownEntryOf(result, q.id);
        if (
          entry !== undefined &&
          ((entry.answer !== undefined && entry.answer !== '') ||
            (entry.note !== undefined && entry.note.trim() !== ''))
        ) {
          return { question: q, entry };
        }
      }
      return firstQ !== undefined ? { question: firstQ, entry: ownEntryOf(result, firstQ.id) } : undefined;
    };
    return this.ask<UiQuestionsResult>(
      sessionId,
      'questions',
      opts?.signal,
      () => ({}),
      (signal) => {
        const direct = this.capable('questions');
        if (direct.length > 0) {
          return Promise.race(direct.map((b) => b.questions!(questions, { signal })));
        }
        // 零 questions 能力后端：不声明即不可用（fail-closed 保守值 {}）
        if (firstSummary !== '') this.notify(firstSummary);
        return Promise.resolve({});
      },
      {
        question: firstSummary,
        // 整组取消 / 降级无答案返回空对象 `{}` → 记 cancelled（与已提交哪怕空问对象有键区分）
        outcomeOf: (value) => (Object.keys(value).length === 0 ? 'cancelled' : 'answered'),
        answerOf: (value) => {
          const picked = pickTarget(value);
          if (picked === undefined) return '';
          if (picked.question.isSecret === true) {
            const hasContent =
              (picked.entry?.answer !== undefined && picked.entry.answer !== '') ||
              (picked.entry?.note !== undefined && picked.entry.note.trim() !== '');
            return hasContent ? SECRET_QUESTION_ANSWERED_MARK : '';
          }
          return picked.entry?.answer ?? '';
        },
        noteOf: (value) => {
          const picked = pickTarget(value);
          if (picked === undefined || picked.question.isSecret === true) return undefined;
          const note = picked.entry?.note?.trim();
          return note !== undefined && note !== '' ? note : undefined;
        },
        // isSecret 题已在 answerOf 折为保守已答标记且 noteOf 置空，不再二次覆写为 [REDACTED:...]
        sensitiveOf: () => false,
      },
    );
  }

  /**
   * 审批 ask（07 §4.3 提问队列条款——与阻塞三件同队同收口律）：
   * 多后端竞速真裁决先答先得（跨入口单漏斗——decide durable 单漏斗在
   * ApprovalService 不变）；**unavailable 腿不落定竞速**（第八轮 C1 定谳）：
   * 瞬时 fail-closed 腿（SDK 面该会话零订阅者即创建时立即 'unavailable'）
   * 只投「结构性无人」票——修前 Promise.race 被该腿整场毒化，混合观众形
   * （serve --port / daemon 双挂——真观众在另一腿挂起待答）后答 decide 恒
   * superseded；全腿皆 unavailable 才收口 'unavailable'（fail-closed 不变
   * ——单腿 headless 零观众语义同旧）。收口两语义分立（对齐 04 §9 run 信号
   * 透传 ask 链）——会话关闭 / run 打断 → `'cancel'`（用户主动终止）；降级
   * 到底（全部后端无 approval capability）→ `'unavailable'`（呈现面结构性
   * 无人可答——ApprovalService 侧落 timeout 源；2026-09-13 真模型实测批修，
   * 修前误答 'cancel' 错标用户主动取消）；`always` + 草案 →
   * onApprovalAlways 回写；无草案 always 防御收口视同 approve（零草案
   * 零副作用）。
   */
  askApproval(sessionId: string, request: ApprovalAskRequest, opts?: UiAskOptions): Promise<ApprovalAnswer> {
    const sourceLabel = opts?.sourceLabel;
    return this.ask(
      sessionId,
      'approval',
      opts?.signal,
      () => 'cancel',
      (signal) => {
        const direct = this.capable('approval');
        if (direct.length > 0) {
          // 竞速重排（第八轮 C1）：真裁决（approve/reject/always/cancel）先答
          // 先得 + 败腿经内部 signal 撤销（ask 编舞 finish 位统一传播）；
          // 'unavailable' 是腿级「无人可答」证词不是裁决——计票不计胜负，
          // 票满（全腿无人）才 fail-closed。腿抛错仍立即拒出（呈现异常折
          // 保守值 cancel——与旧 race 同语义）。
          // 双门分职（第九轮 laneD 件2 + 本批 abort 收口维补全）：
          // decided=多腿竞速胜负门——真裁决首到置位，此后迟到的腿（真裁决或
          // unavailable 票）一律静默；signal.aborted=整体收口门——ask 编舞
          // finish 置 done 时同步 abort 传播（done 是 ask 作用域内变量、呈现
          // 侧不可见，以内部信号镜像为门——finish 是 controller.abort 唯一
          // 调用位，两态恒同步），外部 signal abort / 队列收口后迟到的腿同样
          // 全静默。两门下都不 resolve 不计票更不触 settleApprovalAlways
          // 副作用（对齐旧 Promise.race 败腿静默丢弃语义——修前 superseded
          // 腿与收口后迟到腿的 always 回写照发，策略表被污染；04 §9 ③：
          // always 回写只属用户显式按键的在场 ask）。微任务 FIFO 下同拍双
          // 真裁决的先后语义 = 注册序先到胜。
          // B1（04 §9 管道位）：answerer 解析形 = ApprovalAnswer 联合（裸答案
          // 旧形 / {answer, decision?} 结构形）——真裁决判定与 always 收口取
          // 结构 .answer 位，decision 伴行袋随 resolve 透传（service 消费）；
          // 'unavailable' 票面语义不变（无人可答证词不计胜负）
          const askOpts: UiAskOptions = sourceLabel !== undefined ? { signal, sourceLabel } : { signal };
          return new Promise<ApprovalAnswer>((resolve, reject) => {
            let noAudienceVotes = 0;
            let decided = false;
            for (const b of direct) {
              b.askApproval!(sessionId, request, askOpts).then(
                (resolution) => {
                  // 双门头部：signal.aborted=整体收口门（finish 置 done 即同步
                  // abort——abort/会话收口后迟到腿全静默，防迟到 always 腿照跑
                  // settleApprovalAlways 污染策略表）；decided=多腿竞速胜负门
                  //（真裁决首到置位——后到腿静默丢弃）。
                  if (signal.aborted || decided) return;
                  const answer = typeof resolution === 'string' ? resolution : resolution.answer;
                  const decision = typeof resolution === 'string' ? undefined : resolution.decision;
                  if (answer === 'unavailable') {
                    noAudienceVotes += 1;
                    if (noAudienceVotes === direct.length) resolve('unavailable');
                    return;
                  }
                  decided = true; // 真裁决首到置位——后到腿全静默
                  const settled = this.settleApprovalAlways(answer, request, decision);
                  // 伴行袋透传（真裁决结构形）；裸裁决旧形维持裸答案（零漂移）
                  resolve(
                    typeof settled === 'string' && decision !== undefined ? { answer: settled, decision } : settled,
                  );
                },
                // 迟到 reject 对已 settle 外层是 no-op 且零副作用（不经
                // settleApprovalAlways——对称核，无需同门）
                (cause) => reject(cause),
              );
            }
          });
        }
        // notify 化到底：呈现摘要后自报结构性无人（fail-closed——04 §9 无应答
        // 者语义，ApprovalService 落 unavailable/timeout；与打断路保守值 'cancel'
        // 分立——修前误答 'cancel' 致 decided 错标 cancel/user 双失真）
        this.notify(request.summary);
        return Promise.resolve('unavailable');
      },
    );
  }

  /**
   * always 收口路：带草案回写策略表注入面；无草案防御视同 approve。
   *
   * 会话级范围不折叠（2026-12-05 YOLO 线 Stage 2b-①——04 §9 L344 本日主控补充注 ③「通道核
   * `settleApprovalAlways` 对 `scope: 'session'` 不折叠——现把无草案的 always 折成 approve，
   * 会话级答案到不了服务层」）：答案 `always` 携 decision 袋 `scope: 'session'`（用户选「本会话
   * 不再询问此命令」）时原样以结构形答案上行——不调 onApprovalAlways（不落表）、不折成
   * approve；入账与否由服务层按精确键判（键缺席的防御收口归服务层）。
   */
  private settleApprovalAlways(
    answer: ApprovalAskAnswer,
    request: ApprovalAskRequest,
    decision: ApprovalDecisionPayload | undefined,
  ): ApprovalAnswer {
    if (answer !== 'always') return answer;
    if (decision?.scope === 'session') return { answer: 'always', decision }; // 会话级：不折叠、不落表
    if (request.suggestedEntry === undefined) return 'approve'; // 零草案零副作用（04 §9 ③）
    this.onApprovalAlways?.(request.suggestedEntry);
    return 'always';
  }

  // ---- 收口 ----

  /**
   * 会话收口（通道侧——unregisterSession 联动）：清提问队列（余项保守值）+
   * 清 widget 槽。后端各自的会话呈现清理由其后端自身负责（onEnvelope 流断）。
   */
  closeSession(sessionId: string): void {
    this.askQueue.clearSession(sessionId);
    this.widgets.delete(sessionId);
  }

  /** 提问队列观察面（透传——诊断面/测试消费） */
  pending(sessionId: string): readonly AskKind[] {
    return this.askQueue.pending(sessionId);
  }

  // ---- 编舞内核 ----

  /**
   * ask 统一编排：入队 → 队首呈现（多后端竞速先答先得）→ 落定出队。
   * 入口先收副屏（07 §4.1 件 8 条款：注意力优先级 ask > 回看——ask 到来时
   * 在场副屏先收起再入提问队列；能力缺席〔无副屏后端〕零义务跳过）。
   * 三条收口路（全部 once）：首答（含降级解析值）/ 呈现异常（保守值——
   * fail-closed）/ 外部 signal abort 或队列取消（保守值）。入参 signal 已
   * 中止 = 零呈现早退（保守值直收不入队——零呈现 = 零呈现面副作用，收屏
   * 扇出不发；见 ask 体内注）；排队期（未晋升
   * 队首）的外部 abort = cancel 语义——只结算自身保守值，不误弹 ACTIVE 件、
   * 不晋升后继（settled 以 started 位门控——残位零呈现让位见 start 钩子）。
   */
  private ask<T>(
    sessionId: string,
    kind: AskKind,
    externalSignal: AbortSignal | undefined,
    conservative: () => T,
    present: AskPresenter<T>,
    /**
     * 落史记录（挖掘 36 轮 [2]——缺席〔approval/测试形〕不记录零通知）：问题文
     * + 答案映射（answered 位才消费）。sensitive 位（挖掘 37 轮件 3——input
     * 形携入）：answerOf 产出口汇点掩码消费（04 §7 执法位=产出口）。R141 扩
     * outcomeOf / noteOf / sensitiveOf 供 questions 整组取消识别与备注段呈现。
     */
    record?: {
      question: string;
      answerOf: (value: T) => string;
      noteOf?: (value: T) => string | undefined;
      outcomeOf?: (value: T) => 'answered' | 'cancelled';
      sensitive?: boolean;
      sensitiveOf?: (value: T) => boolean;
    },
  ): Promise<T> {
    // 入参 signal 已中止先检（abort 事件只发一次，只挂监听则死路——
    // safety/approval.ts bridgeApprovalSignal 同律）。早退**不入队**：入队即
    // 占队首而 settled 已被早收场消费（无对应件可出队）——后继问死排 + 后端
    // 僵尸浮层。十六役补扫 N1：run 打断竞窗内 bridgeApprovalSignal 同步
    // relay 使本件收到已中止 signal，修前只挂监听即死挂——run 到不了
    // finally，settleApprovals 的 signal 链先收假定被打破。
    // 零呈现 = 零呈现面副作用（第九轮 laneD 件3）：本检先于 collapseAltScreen
    // 扇出——修前扇出在前，僵尸 ask 把在场的 /history 回看收掉（件 8 注意力
    // 优先级条款被无呈现的早退件反向误用）。
    if (externalSignal?.aborted) {
      return Promise.resolve(conservative());
    }

    // ask 强制收起（件 8 条款——批 10f-4）：扇出可选钩，先于入队
    for (const b of this.backends()) b.collapseAltScreen?.();
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });

    let done = false;
    // 本件是否已晋升队首（start 钩子已进）：finish 只允许已晋升件调 settled
    // 出队。排队中（未 start）被外部 abort 收场的件若走 settled，弹出的会是
    // 在飞的另一件——ACTIVE 被错误出队成账外孤儿（promise 仍悬、面板在屏，
    // 此后 clearSession 不再能取消它）；且队列会把本件自己晋升、以 finish 里
    // 已 abort 的 controller.signal 调 present——后端只挂 abort 监听即僵尸
    // 浮层（十六役 N1 同族：入参 signal 已中止早检只护 externalSignal，
    // 内部 controller.signal 无此护栏）。
    let started = false;
    // 内部 signal：败腿撤销 + 队列收口的统一传播位（后端只认这一个信号源——
    // 外部 signal 经本核折入 finish，不直传后端）
    const controller = new AbortController();

    // finish 双态（挖掘 36 轮 [2]；R147 翻档——07 §4.3 撤销面 / §4.1 L360）：
    // answered = present 胜出位（含他端竞速答走）；cancelled = 保守位（cancel()/外 signal/
    // present 异常伞形）。以 Signal.reason 标准位 `{ outcome }` 传播收场双态，呈现层在屏收
    // answered 只关层零撤销行、收 cancelled 或 reason 缺席维持「⏹ 已取消审批」；finish 仍是
    // controller.abort 唯一调用位且与 done 同步置位（webui / SDK 后端不读 reason 零变化）。
    const finish = (value: T, outcome: 'answered' | 'cancelled'): void => {
      if (done) return;
      done = true;
      controller.abort({ outcome }); // 败腿撤销传播（携收场双态——已落定后端再收 abort 是无害 no-op）
      resolve(value);
      // 未 start（仍在排队）的收场只结算自身：不误弹 ACTIVE、不晋升后继
      //（cancel 语义）。AskQueue 无单件出队面——本件在队内的残位由 start
      // 钩子的 done 早检在晋升时刻零呈现让位（见下）。
      if (started) this.askQueue.settled(sessionId);
      // ask 收场单点通知（挖掘 36 轮 [2]——07 §4.1 问答落史行记录位定谳）：
      // started（已出队呈现过）才通知——排队期被外 signal 早退收口 = 从未
      // 问出，零记录；approval 不产本通知（durable 词对另立挂账）；record
      // 缺席（测试形直调）零通知。
      if (started && kind !== 'approval' && record !== undefined) {
        const effectiveOutcome =
          outcome === 'answered' && record.outcomeOf !== undefined ? record.outcomeOf(value) : outcome;
        const isSensitive = record.sensitiveOf !== undefined ? record.sensitiveOf(value) : record.sensitive === true;
        const rawNote = effectiveOutcome === 'answered' ? record.noteOf?.(value) : undefined;
        const maskedNote =
          rawNote !== undefined && rawNote !== ''
            ? maskSensitiveAnswer(rawNote, isSensitive, this.sensitiveValues)
            : undefined;
        this.onAskSettled?.({
          sessionId,
          kind,
          question: record.question,
          outcome: effectiveOutcome,
          // answerOf 产出口就地掩码（挖掘 37 轮件 3——04 §7 执法位=产出口）：
          // 词条旗/扫描腿并集制，answered 位才消费（cancelled 形 answer 键
          // 缺席不受辖）
          ...(effectiveOutcome === 'answered'
            ? { answer: maskSensitiveAnswer(record.answerOf(value), isSensitive, this.sensitiveValues) }
            : {}),
          ...(maskedNote !== undefined ? { note: maskedNote } : {}),
        });
      }
    };

    const externalAbort = () => finish(conservative(), 'cancelled');
    externalSignal?.addEventListener('abort', externalAbort, { once: true });

    this.askQueue.enqueue(sessionId, kind, {
      start: () => {
        started = true; // 晋升即置位——finish 的 settled 门
        if (done) {
          // 排队期已被外部 abort 收场的迟到晋升：controller.signal 已中止，
          // present 即僵尸浮层——不出呈现，直接按落定出队让真正的后继顶上
          this.askQueue.settled(sessionId);
          return;
        }
        // 呈现两形分立（第九轮 laneD 件1）：异步 rejection 经 .then 二参收
        // 「呈现异常（保守值）」路；**同步 throw 不经 promise 链**——修前直接
        // 穿出 start()，而 AskQueue.enqueue 先置 q.active 再调 hooks.start()
        //（ask-queue.ts 入队链证之），active 槽就此占用且无人再调 settled——
        // 同会话一切后继 ask 死排至 closeSession/外部 abort。收口序：先
        // finish(conservative())（started 已置位 → settled 出队、后继顶上——
        // 同步形补齐保守值收口路）再重抛——调用方契约不变（enqueue 抛回）。
        // 两径分治（第十轮 laneC 件1）：此处的 throw cause 只属直晋径（enqueue
        // 同步于 ask() 调用方栈——调用方承接）；晋升径（settled 内 start）由
        // AskQueue.settled 兜底承接（不上抛）——微任务语境重抛即
        // unhandledRejection。
        // 审批第四原语天然不受此形：askApproval 的 present 体在 new Promise
        // executor 内调后端，同步 throw 被 executor 折成 rejection 走二参路。
        try {
          present(controller.signal).then(
            (value) => finish(value, 'answered'), // present 胜出位（含他端竞速答走）
            () => finish(conservative(), 'cancelled'), // 呈现异常折保守值——伞形归已取消
          );
        } catch (cause) {
          finish(conservative(), 'cancelled');
          throw cause;
        }
      },
      cancel: () => finish(conservative(), 'cancelled'),
    });

    return promise;
  }
}

/** select 降级答案校验：手输不在 value 集即保守值 ''（fail-closed——不猜最近匹配） */
function validateChoice(answer: string, choices: readonly UiSelectChoice[]): string {
  const trimmed = answer.trim();
  return choices.some((c) => c.value === trimmed) ? trimmed : '';
}
