/**
 * conversation 域操控面错误码注册（02 §5.3 SESSION_ 族操控四码——2026-09-08
 * e-1 规范先行批明列；03 §2.2 第十一面三动词执法承载；本批 e-4 落码兑现
 * 「词先锚定、落码随 e-4」）。
 *
 * 四码分层：SESSION_TARGET_NOT_FOUND 是三动词共同幽灵守卫（目标会话 id 无
 * 对应行——GOAL_NOT_FOUND 同构；词面避撞批 13b SDK 面 SESSION_NOT_FOUND
 * 〔module 段 session〕，e-1 冷读闸 blocker 处置案 a）；SESSION_INACTIVE 管
 * interrupt 打断无对象（响亮拒不静默 no-op）；SESSION_TURN_STALE 管
 * expectedTurnId 乐观并发位翻页拒（codex expected_turn_id 形）；SESSION_ROUND_LIMIT
 * 管 a2a 回合护栏帽拒（缺省 5、人面输入重置链深）。第五码 SESSION_CONTROL_DENIED
 * 管操控门检拒（sessions.control-cross 全域同门——操控轴无树内豁免；e-4
 * 落码批 02 §5.3 同笔扩册，SESSION_OBSERVE_DENIED 同构先例）。第六码
 * SESSION_MANAGER_DISPOSED 管停机 drain 窗封印位（会话管理器已 dispose 后
 * create/fork 两动词拒——封印面 = 铸新会话全动词；04 §1 退出序六役补钉同批，
 * fork 面系 2026-09-15 六役挂账收口批补钉）。第七码 THINKING_LEVEL_INVALID
 * 管 session/thinking-level 档位词汇 fail-loud（2026-09-17 会话档位切换面批
 * F1——append 校验与 fold 正扫两抛出位，SANDBOX_MODE_INVALID 同律防
 * fail-open）。APPROVAL_ 族首码 APPROVAL_POLICY_INVALID 管 session/approval-
 * policy 档位 fail-loud（2026-12-05 YOLO 模式对与会话级审批策略规范先行批
 * Stage 1——02 §5.3 预铸、落码批随本注册位入册；三律同源）。
 *
 * module 段 conversation——SESSION_ 前缀系跨功能域共用前缀（session 模块
 * 既有码族/批 13b SDK 面裸码〔module 段 session〕/obs 观测两码〔module 段
 * obs〕与本族四码分域并存——02 §5.3 跨功能域共用前缀注）。
 * 本文件由模块公开面 index.ts 引入（注册纪律：import 发生才注册）。
 */
import { registerErrorCodes } from '../contracts/index.js';

registerErrorCodes([
  {
    code: 'SESSION_TARGET_NOT_FOUND',
    module: 'conversation',
    description:
      '操控动词目标会话 id 无对应行——幽灵守卫（GOAL_NOT_FOUND 同构；send/interrupt/withdraw 三动词共同前置，03 §2.2 第十一面。词面避撞：批 13b SDK 面 SESSION_NOT_FOUND 在册〔module 段 session——prompt 显式 sessionId 无对应会话〕，两码语义分立故带 TARGET 段）',
  },
  {
    code: 'SESSION_INACTIVE',
    module: 'conversation',
    description: 'interrupt 作用目标无在飞 run 拒——打断无对象，响亮拒不静默 no-op（03 §2.2 第十一面 interrupt）',
  },
  {
    code: 'SESSION_TURN_STALE',
    module: 'conversation',
    description:
      '乐观并发位 expectedTurnId 给定而目标 turn 已翻页拒（「说完话世界已变」显式化——静默错投比响亮拒更险；codex expected_turn_id 形，03 §2.2 第十一面 send）',
  },
  {
    code: 'SESSION_ROUND_LIMIT',
    module: 'conversation',
    description: 'a2a 回合护栏帽拒——跨会话 send 链深超帽（缺省 5、人面输入重置链深，03 §2.2 第十一面回合护栏）',
  },
  {
    code: 'SESSION_CONTROL_DENIED',
    module: 'conversation',
    description:
      '操控门未开门拒——高危面 sessions.control-cross（03 §4.6 v1 首批第六枚）门检执法位拒：操控轴无树内豁免、全域同门（03 §2.2 第十一面门制句），send/interrupt/withdraw 三动词共同前置（幽灵守卫之后）；SESSION_OBSERVE_DENIED 同构门检拒码先例（2026-09-08 e-4 落码批 02 §5.3 同笔扩册）',
  },
  {
    code: 'SESSION_MANAGER_DISPOSED',
    module: 'conversation',
    description:
      '会话管理器已 dispose 后 create/fork 拒——停机 drain 窗封印位（封印面 = 铸新会话全动词；04 §1 退出序六役补钉 + fork 面 02 §5.3 六役挂账收口批）',
  },
  {
    code: 'THINKING_LEVEL_INVALID',
    module: 'conversation',
    description:
      'session/thinking-level 事件档位非法（七档词表 off/minimal/low/medium/high/xhigh/max 之外）——append 词法校验与 fold 全量正扫两抛出位（SANDBOX_MODE_INVALID 同律：静默跳过坏事件会沿用旧档属 fail-open，宁响亮失败；02 §5.3 THINKING_ 族 2026-09-17 会话档位切换面批入册；语义真源 05 §1.1 该行 + 07 §4.1 该批批注）',
  },
  {
    code: 'APPROVAL_POLICY_INVALID',
    module: 'conversation',
    description:
      'session/approval-policy 事件策略档非法（四值闭集 ask/on-request/auto-approve/never 之外，或载荷缺 policy / 非对象）——append 面词法校验（含 source 闭集外——写入者恒写）与 fold 全量正扫两抛出位（SANDBOX_MODE_INVALID / THINKING_LEVEL_INVALID 同律：静默跳过坏事件会沿用旧档属 fail-open，宁响亮失败；02 §5.3 APPROVAL_ 族首码 2026-12-05 YOLO 模式对与会话级审批策略批入册——规范先行批预铸、落码批随注册位入册；处置分位：执法位读失败 fail-closed 拒执行、呈现位按各位既有降级；语义真源 05 §1.1 该行 + 04 §9 L317 本日批注 ①）',
  },
  {
    code: 'SESSION_NOTICE_PAYLOAD_INVALID',
    module: 'conversation',
    description:
      'session/notice 事件载荷非法（level 出四档闭集 info/success/warn/error 或 text 非串）——append 面校验抛出位（坏形不入账；collect 读面同形防御跳过不炸呈现，fail-loud 归 append 面；挖掘 53 轮件 C 入册——SANDBOX_MODE_INVALID fail-loud 律同源承袭，纯逻辑面归 conversation 事件面族而写点 = host 装配位通知腿）',
  },
  {
    code: 'SESSION_REVIEW_PAYLOAD_INVALID',
    module: 'conversation',
    description:
      'session/review 事件载荷非法（findings 非数组/元素六员〔title·file·start·end·priority·body〕缺一/行号非正整数或 start>end/priority 出三档闭集 info/warn/error）——append 面校验抛出位（坏形不入账；collect 读面两级防御跳过——事件级 findings 非数组跳整条、条目级坏形跳单条，呈现面收到干净子集不炸；35 池件 9 入册——SESSION_NOTICE_PAYLOAD_INVALID 律同源承袭；调用方 = 渠道/插件侧多源，本件只落契约与呈现写点不接线）',
  },
]);
