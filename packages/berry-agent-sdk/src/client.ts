/**
 * berry-agent-sdk/client — 类型化客户端（批 13f-3）。
 *
 * 薄层：动词方法面 → 传输 request/send/openLive 三档；错误帧在本层投形
 * {@link SdkError}（transport 原样返回、client 抛——投形单点）。请求构造
 * 全部走线协议词面（verb 判别 + 缺省填充——messageId 随机唯一形/since -1 哨兵），
 * 零第二套载荷形。
 */
import { randomUUID } from 'node:crypto';

import type { ApprovalDecideAnswer, ApprovalDecisionPayload } from '../../../src/contracts/approval.js';
import type { SdkErrorFrame, SdkWireFrame } from '../../../src/channels/sdk/protocol.js';

import { SdkError } from './types.js';
import type {
  SdkAckFrame,
  SdkClient,
  SdkEntriesFrame,
  SdkEntriesInput,
  SdkLiveHandle,
  SdkLiveParams,
  SdkFrameListener,
  SdkPromptInput,
  SdkSessionSummary,
  SdkTransport,
} from './types.js';

/** 错误帧投形位（error 帧抛 SdkError；其余 kind 原样透传——窄卫由调用位断言承接） */
function ensureNotError(frame: SdkWireFrame): void {
  if (frame.kind !== 'error') return;
  const err = frame as SdkErrorFrame;
  throw new SdkError(err.code, err.message, err.sessionId);
}

/**
 * 建客户端。messageId 缺省随机唯一形（每次调用铸 `sdk-<randomUUID>`——幂等语义
 * 未申请即不虚构；要幂等由调用方自选键）。修前为每实例计数器形 `sdk-N`：新实例
 * 续接旧会话的首问必撞旧实例的同号键（durable 查重是会话级跨进程——03 §10.6
 * 2026-12-02「ACP 续接与直播数据面码面勘正批」甲）。
 */
export function createSdkClient(transport: SdkTransport): SdkClient {
  return {
    prompt: async (input: SdkPromptInput) => {
      const messageId = input.messageId ?? `sdk-${randomUUID()}`;
      const frame = await transport.request({
        verb: 'prompt',
        messageId,
        content: input.content,
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        // 携图透传（2026-10-08 剪贴板附件批 03 §10.4 ①——受理执法在 host
        // 受理漏斗，客户端零实现；缺席即省略与纯文本帧恒等）
        ...(input.images !== undefined ? { images: input.images } : {}),
      });
      ensureNotError(frame);
      return frame as SdkAckFrame; // 应答闭集 {ack, error}——error 已投形
    },

    getEntries: async (input: SdkEntriesInput) => {
      const frame = await transport.request({
        verb: 'getEntries',
        sessionId: input.sessionId,
        since: input.since ?? -1,
        // cursor 分页续读游标回送位——SDK 面亦透传（缺席即省略）
        ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
      });
      ensureNotError(frame);
      return frame as SdkEntriesFrame; // 应答闭集 {entries, error}
    },

    /**
     * 会话清单（默认最近 100 个、按更新时间倒序——超出即截断；total = 全量
     * 总数与窗分立，超窗即截断披露判据〔B2〕）。total 缺席回退清单长——旧
     * 服务端过渡窗（新服务端恒发 total；回退值超窗形下诚实降级为无披露）。
     */
    sessions: async () => {
      const frame = await transport.request({ verb: 'sessions' });
      ensureNotError(frame);
      const { sessions, total } = frame as { sessions: SdkSessionSummary[]; total?: number };
      return { sessions, total: total ?? sessions.length }; // 应答闭集 {sessions, error}
    },

    // 无应答档（interrupt 受理经事件流可观察——写后即决）。错误呈现两形
    // 分立（types.ts send 契约注同源——第八轮 laneB 契约注随迁）：stdio 形
    // missing 会话 error 帧无主在飞——传输吸收位路由诊断面/订阅面（onFrame
    // 可观察，不入后续事务）；HTTP 形错误不走 SSE 帧——随 POST 应答（非
    // 2xx + 线面错误体）到达，传输还原投形 SdkError 抛出（结构化码原码透传）
    interrupt: (sessionId: string) => transport.send({ verb: 'interrupt', sessionId }),

    // answer 四值闭集（ApprovalDecideAnswer——第十一轮深扫 L6-2 与 SdkDecideRequest.answer
    // 单源同形；'unavailable' 编译期即拒，运行时线 schema 四值校验同拒）。
    // B1 决策袋（第四参可选——04 §9 ③）：approve 伴 updatedInput（整值改写
    // 后参数）/ always 伴 suggestionIndex（候选集选定索引）；reject/cancel
    // 伴行服务端 schema 层拒（值形互斥）；缺席即省略——旧三参调用零漂移
    decide: async (
      approvalId: string,
      answer: ApprovalDecideAnswer,
      note?: string,
      decision?: ApprovalDecisionPayload,
    ) => {
      const frame = await transport.request({
        verb: 'decide',
        approvalId,
        answer,
        ...(note !== undefined ? { note } : {}),
        ...(decision?.updatedInput !== undefined ? { updatedInput: decision.updatedInput } : {}),
        ...(decision?.suggestionIndex !== undefined ? { suggestionIndex: decision.suggestionIndex } : {}),
      });
      ensureNotError(frame);
      return (frame as { outcome: 'applied' | 'superseded' }).outcome; // 应答闭集 {decide-result, error}
    },

    subscribe: (params: SdkLiveParams, onFrame: SdkFrameListener): Promise<SdkLiveHandle> =>
      transport.openLive(params, onFrame),

    close: () => transport.close(),
  };
}
