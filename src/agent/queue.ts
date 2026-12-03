/**
 * agent 件 — PendingMessageQueue 待发队列（04 篇 §4：三通道的暂存与合批机制）。
 *
 * 两轴分立（本仓 vs berry 蓝本差异④——蓝本只有取件单轴）：
 *  - QueueMode 取件策略轴：one-at-a-time（缺省，一次取一件）/ all（合批——后台
 *    唤醒合批收窄工具面即此）；
 *  - overflowPolicy 容量溢出策略轴：drop-oldest（缺省，丢弃即回执可见不静默
 *    堆积）/ bounded（排到帽拒新并回执拒收）。
 * 队列是内存态：崩溃即丢——durable 真相只有已进 timeline 的消息（05 篇）。
 */

import type { AgentMessage } from '../contracts/index.js';
import type { DeliverChannel } from './events.js';

/** 取件策略轴（04 §4：一次取一件为缺省，合批多件是显式策略） */
export type QueueMode = 'one-at-a-time' | 'all';

/** 容量溢出策略轴（04 §4 定值：capacity 缺省 100、缺省策略 drop-oldest） */
export type OverflowPolicy = 'drop-oldest' | 'bounded';

/** 队列条目（消息 + 通道判定结果 + 入列时间戳——回执与诊断面用） */
export interface PendingItem {
  message: AgentMessage;
  channel: DeliverChannel;
  /** Unix 毫秒时间戳（入列时刻） */
  enqueuedAt: number;
  /**
   * 后台唤醒标记（04 §4：发送方声明的 backgroundWake 位随条目入列——
   * 消费侧（驱动）据此合批与记唤醒预算；队列只承载不判定）。
   */
  backgroundWake?: boolean;
  /**
   * 撤回关联键（e-4 操控腿 withdraw——03 §2.2 第十一面）：铸造位单归操控
   * 受理器（栈级自增序列），随 enqueue 入列透传；队列只承载不铸造。
   * 普通件（submit/steer）无此位——withdraw 只对操控件有意义。
   */
  id?: string;
  /**
   * 候跑标记（04 §4 queueFollowUp——挂账解挂批 2026-09-15）：busy 期显式
   * 排队位（候跑形——TUI 侧 Tab 入队判据命中 / 自绑候跑键）——不入在飞 run 的 steer 取件集，候 run 终态由
   * 候跑取件点种子新起 run。队列只承载不判定（取件过滤归消费侧 drain 判据）。
   */
  queueFollowUp?: boolean;
  /**
   * 候跑斜杠命令件标记（R65——04 §4 候跑件两型：消息件 / 命令件）：任务中
   * Tab 候跑提交的 `/` 命令稿以命令件入队——原文留存不经模型，出队时经装配
   * 注入闭包 `onQueuedCommand(text)` 交 TUI 提交路由解析分流 `continue` / `stop`。
   */
  slashCommand?: true;
}

/** enqueue 回执：accepted=false 时 dropped 载被拒/被丢项（回执面可见，不静默） */
export interface EnqueueReceipt {
  accepted: boolean;
  /** 被丢（drop-oldest）或被拒（bounded）的项 */
  dropped?: PendingItem;
}

/** 队列缺省容量帽（04 §4 定值——码面缺省参数非契约常数，channels 件可再裁） */
export const DEFAULT_QUEUE_CAPACITY = 100;

/**
 * 待发队列（机制件——通道判定在驱动侧 conversation，本件只司暂存与取件）。
 * mode 可运行期调整（合批窗口的开关）；capacity/overflowPolicy 构造期钉死
 * （溢出语义漂移属配置面变更，不开放热改）。
 */
export class PendingMessageQueue {
  /** 待发条目（FIFO；队首最旧） */
  private readonly items: PendingItem[] = [];
  /** 取件策略（可运行期调整） */
  private modeValue: QueueMode;
  /** 容量帽（构造期钉死） */
  private readonly capacityValue: number;
  /** 溢出策略（构造期钉死） */
  private readonly overflowValue: OverflowPolicy;

  /**
   * @param options.mode 取件策略（缺省 one-at-a-time）
   * @param options.capacity 容量帽（缺省 100；<1 拒构造——空队列是死配置）
   * @param options.overflowPolicy 溢出策略（缺省 drop-oldest）
   */
  constructor(options?: { mode?: QueueMode; capacity?: number; overflowPolicy?: OverflowPolicy }) {
    this.modeValue = options?.mode ?? 'one-at-a-time';
    this.capacityValue = options?.capacity ?? DEFAULT_QUEUE_CAPACITY;
    this.overflowValue = options?.overflowPolicy ?? 'drop-oldest';
    if (!Number.isInteger(this.capacityValue) || this.capacityValue < 1) {
      throw new RangeError(`capacity 须为正整数，收到 ${this.capacityValue}——空队列是死配置`);
    }
  }

  /** 取件策略（读） */
  get mode(): QueueMode {
    return this.modeValue;
  }

  /** 取件策略（写——运行期调整面：合批窗口开关） */
  set mode(mode: QueueMode) {
    this.modeValue = mode;
  }

  /** 当前条目数 */
  get size(): number {
    return this.items.length;
  }

  /** 是否有待发条目 */
  hasItems(): boolean {
    return this.items.length > 0;
  }

  /**
   * 入列（溢出按策略执法、回执不静默）。
   * @param message 待发消息 @param channel 通道判定结果（驱动侧已裁）
   * @param options.backgroundWake 后台唤醒标记位（随条目透传——消费侧合批/预算面）
   * @param options.id 撤回关联键（随条目透传——withdraw 消费面；e-4）
   * @param options.queueFollowUp 候跑标记位（随条目透传——busy 期 Tab 入队判据命中形
   * 显式排队；消费侧取件过滤判据，见 drain/takeWaiting）
   * @returns 回执：accepted=true 正常入列；false 时 dropped 载被丢/被拒项
   */
  enqueue(
    message: AgentMessage,
    channel: DeliverChannel,
    options?: { backgroundWake?: boolean; id?: string; queueFollowUp?: boolean; slashCommand?: true },
  ): EnqueueReceipt {
    const item: PendingItem = {
      message,
      channel,
      enqueuedAt: Date.now(),
      ...(options?.backgroundWake !== undefined ? { backgroundWake: options.backgroundWake } : {}),
      ...(options?.id !== undefined ? { id: options.id } : {}),
      ...(options?.queueFollowUp !== undefined ? { queueFollowUp: options.queueFollowUp } : {}),
      ...(options?.slashCommand === true ? { slashCommand: true } : {}),
    };
    if (this.items.length < this.capacityValue) {
      this.items.push(item);
      return { accepted: true };
    }
    if (this.overflowValue === 'bounded') {
      // 有界排队腿：排到帽拒新——拒收项原样回执（调用方告知用户）
      return { accepted: false, dropped: item };
    }
    // drop-oldest 腿：丢队首腾位（丢弃可见——被丢项回执给调用方）
    const dropped = this.items.shift()!;
    this.items.push(item);
    return { accepted: true, dropped };
  }

  /**
   * 取件（按 mode：one-at-a-time 取满足判据的最早一件；all 取全部满足判据件）。
   * @param options.skip 取件跳过判据（返回 true 的条目本次不取、留队保持原序）
   * ——busy 在飞 run 的 steer 取件集以此滤除候跑件（候跑件堵队首时不遮蔽
   * 后续 steer 件；缺省全纳——与既有取件形零差）。
   * @returns 取出的条目（空队列 / 无满足件返回空数组）
   */
  drain(options?: { skip?: (item: PendingItem) => boolean }): PendingItem[] {
    if (this.items.length === 0) return [];
    if (this.modeValue === 'all') {
      // 全取形态：按判据分账——满足者全取（序保持），跳过者留队
      if (options?.skip === undefined) return this.items.splice(0, this.items.length);
      const taken: PendingItem[] = [];
      const kept: PendingItem[] = [];
      for (const item of this.items) (options.skip(item) ? kept : taken).push(item);
      if (taken.length === 0) return [];
      this.items.splice(0, this.items.length, ...kept);
      return taken;
    }
    // one-at-a-time：取满足判据的最早一件（跳过件不挡道）
    if (options?.skip === undefined) return [this.items.shift()!];
    const index = this.items.findIndex((item) => !options.skip!(item));
    if (index === -1) return [];
    return this.items.splice(index, 1);
  }

  /**
   * 候跑批取（挂账解挂批 2026-09-15——run 终态种子批单源）：全取候跑标记件
   * （跨 mode 恒全取——同批候跑件一并作新 run 种子，非逐件起 run）；
   * 普通件留队不受累。空（无候跑件）返回空数组。
   */
  takeWaiting(): PendingItem[] {
    const waiting = this.items.filter((item) => item.queueFollowUp === true);
    if (waiting.length === 0) return [];
    const kept = this.items.filter((item) => item.queueFollowUp !== true);
    this.items.splice(0, this.items.length, ...kept);
    return waiting;
  }

  /** 清空（run 收场/会话拆解用；返回被清条目供回执） */
  clear(): PendingItem[] {
    return this.items.splice(0, this.items.length);
  }

  /**
   * 在队快照（e-5 操控收口——interrupt 回执 still_queued 数据源）：只读呈报
   * 不取件不 mutate（与 drain/clear 分立——快照零副作用）。返回浅拷贝数组，
   * 调用方改写不影响队内真身。
   */
  snapshot(): readonly PendingItem[] {
    return [...this.items];
  }

  /**
   * 在队撤回（e-4 withdraw——03 §2.2 第十一面）：按撤回关联键移除在队件。
   * @returns 命中返回被移除条目；不在队（已出队被消费/从未入列/已被溢出
   * 丢弃）返回 undefined——调用方以「已投递」语义诚实呈报。
   */
  withdraw(id: string): PendingItem | undefined {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return undefined;
    return this.items.splice(index, 1)[0]!;
  }

  /**
   * 尾出谓词原语（挖掘 47 轮件 A——弹回收回编辑数据面）：从队尾向队首找
   * 首个满足谓词的件弹出（withdraw 的尾向谓词版——纯机制原语不做件形
   * 判断，件形判据归消费方谓词）。
   * @returns 命中返回被弹出条目（余件相对次序保持）；无命中/空队返回
   * undefined——调用方以「无可弹件」语义诚实呈报。
   */
  popLastWhere(pred: (item: PendingItem) => boolean): PendingItem | undefined {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (pred(this.items[i]!)) return this.items.splice(i, 1)[0]!;
    }
    return undefined;
  }

  /**
   * 按谓词全取（FIFO 序；R58 steer 重提 / R59 中断回填共用机制原语）：
   * 弹出全部满足 `pred` 的条目，余件相对次序不变。
   */
  takeWhere(pred: (item: PendingItem) => boolean): PendingItem[] {
    const taken: PendingItem[] = [];
    const kept: PendingItem[] = [];
    for (const item of this.items) (pred(item) ? taken : kept).push(item);
    if (taken.length === 0) return [];
    this.items.splice(0, this.items.length, ...kept);
    return taken;
  }

  /**
   * 按谓词首出（FIFO 序；R59 失败续发单条 / R65 候跑命令件逐条出队原语）：
   * 弹出最早一条满足 `pred` 的条目，余件相对次序不变；无命中返 undefined。
   */
  shiftWhere(pred: (item: PendingItem) => boolean): PendingItem | undefined {
    const index = this.items.findIndex(pred);
    if (index === -1) return undefined;
    return this.items.splice(index, 1)[0]!;
  }
}
