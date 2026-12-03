/**
 * berry-agent-sdk/http — 直连 HTTP 传输（批 13f-3）。
 *
 * 面向 13e 落码的 SDK HTTP face（daemon sock / 前台 TCP 两监听形）。路由与
 * 鉴权头常量单源自 `plugins/sdk/types.js` 复导入——端点词面漂移在结构上不可能。
 * node:http 直用（fetch 无 Unix socket 支持——daemon 缺省接入位即 sock）。
 *
 * 应答归属：HTTP 请求/响应一一对应，帧归属天然无歧义——无需 stdio 形的
 * 事务串行链。错误帧以非 2xx + 错误体（与线协议错误帧同构）回达 → 本层
 * 共腿还原（errorFrameOf）：request 档还原为帧原样返回（投形归 client）、
 * send 档（interrupt）直接投形 SdkError 抛出（结构化码原码透传）；传输级
 * 失败（连接拒/断）抛 `SDK_TRANSPORT`——建连期错误发在 req、应答期夭折
 * 错误发在 res，两期皆接线 reject（不留悬挂 Promise）。直播档 = GET /v1/events
 * SSE：`data:
 * <单行 JSON>` 块 + `: ping` 注释行——与 face 写侧纪律一一对应；建立期
 * （replay-end 界标前）流内 error 帧保码拒绝（真实 face 开流即 200——核级
 * 失败只能走帧，与 stdio 形同语义）、非 2xx 与流终结两路同样 fail-loud
 * reject，已建立后流错误只诊断。
 *
 * 收口语义两传输对齐（sweep11 L2-1）：close() 不只销毁在场 SSE 流——在飞
 * 请求档（roundTrip/openLive 请求已发出、应答未达或读取中的窗口）同步逐一
 * 销毁句柄并以 SDK_TRANSPORT「连接已收口」fail-loud 拒绝，与 stdio 形终局
 * 纪律（stdio 头注：子进程终局 → 在飞事务 fail-loud 拒绝防整链静默挂死）
 * 对齐——收口后零悬挂 Promise。
 *
 * 收口后再入门检（61 轮件D-2）：closed 位使 close() 后的新事务（一切新请求
 * 入口 = roundTrip 腿 + openLive 腿）入口即拒 SDK_TRANSPORT「连接已收口」
 * ——不真发请求；修前全文零 closed 位，收口后新请求照真发（无声复用已收口
 * 传输），与 stdio 形终局后新事务同律即拒的纪律漂移。
 *
 * SDK 活体终局信号面（挖掘 74 轮件3——HTTP 形补齐，两传输同面）：已建立
 * （replay-end 后）的活体订阅终局三腿——①终局诊断补齐：end/close 终局在
 * settled 形补 warn（「已建立后的流错误只诊断」承诺兑现到全终局路——修前
 * 只在 res 'error' 路〔RST 形〕兑现，干净 end/close〔宿主重启 FIN 形〕连
 * 「只诊断」都无）；②终局面：订阅柄增 ended: Promise<void>（幂等 settle 恰
 * 一次——settled 是 replay-end 建立界标、endedSettled 是流终局界标，两词不
 * 同物；handle.close 主动退订同触发，语义 = 流已终非错误）；③收向静默看门狗
 * （分区形兜底）：服务端心跳 5s + SSE ping 30s 是既有协议义务，超界值无一
 * 字节到达即判流死（warn + 销毁流 → ended settle）——「慢不得被误读为死」
 * 与「死不得被误读为慢」两向界值 = ping 间隔 3 倍。消费方义务不变：终局信号
 * 是触发点非数据源——重对账走既有 durable seq/getEntries 路。
 *
 * 建流期死判主窗补位（挖掘 75 轮件1）：74 轮看门狗武装在应答回调 200 路内
 * ——应答头**前**窗（连接建连成功、对端永不写头：req 无 error、回调永不进入
 * ——sock 形 daemon 建连黑洞/代理单向分区）与**非 200 错误体读毕前**窗（代理
 * 回错误头后持线静默）两主窗零武装零死判，「建流 Promise 不得悬挂」律结构性
 * 失守（修前实测收连不应答零事件零超时）。修形武装位前移到请求发起位（在飞
 * 档登记后即武装）——单计时器覆盖「头前 → 错误体读毕前 → 建流后静默」三窗；
 * 应答回调进入即 kick（应答头本身 = 活性证据——任何状态码含非 200）、res
 * data 再 kick（错误体字节同证）；触发按阶段分后果——建流期 reject
 * SDK_TRANSPORT_OPEN_SILENCE + 销毁请求，建流后维持 74 轮只诊断 settle 终局
 * 不动；openLive resolve/reject 全终局路 + terminate/close 收口统一清 timer
 * 零悬挂（74 轮闸 P4 挂账「建流期 error 路显式清不对称」同笔收）。
 */
import { request as httpRequest } from 'node:http';
import type { ClientRequest, IncomingMessage } from 'node:http';

import { decodeWireLine, isSdkRequest } from '../../../src/channels/sdk/jsonl.js';
import { SDK_PROTOCOL_VERSION } from '../../../src/channels/sdk/protocol.js';
import type { SdkErrorFrame, SdkRequest, SdkWireFrame } from '../../../src/channels/sdk/protocol.js';
import {
  SDK_AUTH_HEADER,
  SDK_HTTP_ENDPOINTS,
  SDK_PROTOCOL_HEADER,
  SDK_SSE_PING_INTERVAL_MS,
} from '../../../plugins/sdk/types.js';

import { SdkError } from './types.js';
import type { SdkFrameListener, SdkLiveHandle, SdkLiveParams, SdkTransport } from './types.js';

/** HTTP 传输选项（sock 与 host/port 二选一——daemon 缺省接入位即 sock） */
export interface HttpSdkOptions {
  /** Unix domain socket 路径（daemon 形） */
  readonly socketPath?: string;
  /** TCP 主机（前台形；与 port 成对） */
  readonly host?: string;
  /** TCP 端口（前台形；与 host 成对） */
  readonly port?: number;
  /** 鉴权 token（Bearer 形——面侧每请求验） */
  readonly token: string;
  /** 坏行/SSE 诊断面（缺省静默） */
  readonly onWarn?: (message: string) => void;
  /**
   * 收向静默看门狗界值（74 轮件3——分区形兜底；75 轮件1 武装位前移到请求
   * 发起位后覆盖建流三窗）：超界值无任何字节到达即判死——建流期（应答头前/
   * 非 200 错误体读毕前/replay-end 前）reject 建流 Promise 并销毁请求；建流
   * 后（已建立活体流）warn + 销毁流 → ended settle。缺省 3× SSE ping 间隔
   * ——服务端两活性源（wire-core 心跳 5s / SSE 注释行 ping 30s）最慢 30s 一
   * 拍，3 倍即死判：「慢不得被误读为死」（活流必在界内拍）与「死不得被误读
   * 为慢」（上界界值内判死）两向都得过；测试注短值。
   */
  readonly liveIdleWatchdogMs?: number;
}

/**
 * 收向静默看门狗缺省界值 = 3× SSE ping 间隔（单源自面侧常量——缺省 90s）。
 * 覆盖面（75 轮件1 起）= 建流三窗（头前 → 错误体读毕前 → 建流后静默）单计时
 * 器。依据与注入位见 {@link HttpSdkOptions.liveIdleWatchdogMs} 注。
 */
const LIVE_IDLE_WATCHDOG_MS = 3 * SDK_SSE_PING_INTERVAL_MS;

/** 各请求档动词 → 端点路由（GET/POST 与体形由面定形） */
const ROUTES: Readonly<Record<string, { method: 'GET' | 'POST'; path: string }>> = {
  prompt: { method: 'POST', path: SDK_HTTP_ENDPOINTS.prompt },
  decide: { method: 'POST', path: SDK_HTTP_ENDPOINTS.decide },
  getEntries: { method: 'POST', path: SDK_HTTP_ENDPOINTS.entries },
  sessions: { method: 'GET', path: SDK_HTTP_ENDPOINTS.sessions },
};

/** 单次 HTTP 往返结果 */
interface HttpResult {
  readonly status: number;
  readonly body: string;
}

/**
 * 在飞请求档（sweep11 L2-1）：请求句柄 + 拒绝对——roundTrip/openLive 发起
 * 即入账、事务落定即出账，使 close() 对建流前期（应答未达）/应答读取期
 * 两窗的 req 句柄结构上可达（销毁 + fail-loud 拒绝）。
 */
interface InflightRequest {
  /** 未落定请求的句柄（close() 收口逐一销毁） */
  readonly req: ClientRequest;
  /** 事务拒绝对（出账包一层——见 roundTrip/openLive 的在飞档登记位） */
  readonly reject: (err: SdkError) => void;
}

/** 直连 HTTP 传输 */
export function httpSdkTransport(options: HttpSdkOptions): SdkTransport {
  if ((options.socketPath === undefined) === (options.host === undefined)) {
    throw new SdkError('SDK_TRANSPORT', 'socketPath 与 host/port 须二选一');
  }
  const warn = options.onWarn ?? (() => {});
  /** 在场 SSE 流账（close 时逐一收口） */
  const liveStreams = new Set<IncomingMessage>();
  /**
   * 在飞请求账（sweep11 L2-1）：修前 close() 只销毁 liveStreams（SSE 200
   * 应答后入册）——建流前期（请求已发出、应答未达）req 句柄未保存、未
   * abort、无 timeout，close() 结构性够不到：在飞 Promise 悬挂（调用方无
   * 超时兜底可依，与 stdio 形 close 兜底拒一切在飞的终局纪律漂移）。修形
   * 发起即入账、事务落定（resolve/reject 任一先到）即出账——close() 逐一
   * 销毁句柄并 SDK_TRANSPORT 拒绝。
   */
  const inflightRequests = new Set<InflightRequest>();
  /**
   * 收口位（61 轮件D-2）：close() 首次置位后一切新请求入口（roundTrip/
   * openLive）门检即拒——修前全文零 closed 位，收口后新请求照真发。只前进
   * 不回退（幂等重入安全——close 二调经此位早退）。
   */
  let closed = false;

  /** 单次请求（socketPath XOR host/port——Node 语义自动取舍） */
  const roundTrip = (method: 'GET' | 'POST', path: string, body?: string): Promise<HttpResult> =>
    new Promise<HttpResult>((resolve0, reject0) => {
      // 收口门检（D-2）：close() 后再入即 fail-loud 拒、不真发请求——请求档
      // 两动词（request/send）皆经本腿发起，门检单点覆盖
      if (closed) {
        reject0(new SdkError('SDK_TRANSPORT', '连接已收口'));
        return;
      }
      // 在飞档（L2-1）：发起即入账、事务落定即出账——resolve/reject 包一层
      // 使任一落定路（应答 end/错误/close() 收口拒）先到先摘账（Promise 幂等）
      let entry: InflightRequest | undefined;
      const settleRemove = (): void => {
        if (entry !== undefined) inflightRequests.delete(entry);
      };
      const resolve = (result: HttpResult): void => {
        settleRemove();
        resolve0(result);
      };
      const reject = (err: SdkError): void => {
        settleRemove();
        reject0(err);
      };
      const req = httpRequest(
        {
          socketPath: options.socketPath,
          host: options.host,
          port: options.port,
          method,
          path,
          headers: {
            ...(body !== undefined ? { 'content-type': 'application/json; charset=utf-8' } : {}),
            [SDK_AUTH_HEADER]: `Bearer ${options.token}`,
            [SDK_PROTOCOL_HEADER]: String(SDK_PROTOCOL_VERSION),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
          // 应答阶段连接夭折（ECONNRESET 等）错误发在 res 而非 req——不挂即悬挂
          res.on('error', (err: Error) =>
            reject(new SdkError('SDK_TRANSPORT', `${method} ${path} 传输失败：${err.message}`)),
          );
        },
      );
      entry = { req, reject };
      inflightRequests.add(entry);
      req.on('error', (err: Error) =>
        reject(new SdkError('SDK_TRANSPORT', `${method} ${path} 传输失败：${err.message}`)),
      );
      if (body !== undefined) req.write(body);
      req.end();
    });

  /**
   * 非 2xx 错误体还原（send/interrupt 与 openLive 建流双形并源）：face 错误体
   * 与线协议错误帧同构（码→状态映射——词汇零第二套）——可还原即返回线面错误
   * 帧；非帧形错误体落传输错（fail-loud），回退文案携错误体前 200 字符截段
   * （代理 HTML 等非帧形错误体的诊断信息不丢——openLive 建流档修前回退只有
   * 状态码，与 request/send 档漂移）。
   * request 档（错误帧原样返回投形归 client）与 send 档（B2：直接投形
   * SdkError 抛出）共腿——interrupt 的结构化码（如 SESSION_NOT_FOUND）不沦为
   * 传输错文本。
   */
  const errorFrameOf = (statusCode: number, body: string, what: string): SdkErrorFrame => {
    try {
      const frame = decodeWireLine(body);
      if (!isSdkRequest(frame) && frame.kind === 'error') return frame;
    } catch {
      // 落到传输错——非帧形错误体
    }
    throw new SdkError('SDK_TRANSPORT', `${what} → HTTP ${statusCode}：${body.slice(0, 200)}`);
  };

  /** 应答体 → 帧：2xx 解帧；非 2xx 错误体还原错误帧原样返回（投形归 client） */
  const toFrame = (result: HttpResult, what: string): SdkWireFrame => {
    if (result.status >= 200 && result.status < 300) {
      try {
        return decodeWireLine(result.body) as SdkWireFrame;
      } catch (err) {
        // 2xx 却非帧形 = 面侧违约——收进传输错词面（fail-loud 不裸抛解码错）
        throw new SdkError(
          'SDK_TRANSPORT',
          `${what} → 2xx 返回非帧形：${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return errorFrameOf(result.status, result.body, what);
  };

  const transport: SdkTransport = {
    request: async (req: SdkRequest) => {
      // 只认自有键（2026-12-03 收官复审扫尾批①）：与 stdio 形同律——原型链名 verb 查出函数
      // 会穿透闭集判并在 route.method 位抛 TypeError；改拒 SDK_TRANSPORT
      const route = Object.hasOwn(ROUTES, req.verb) ? ROUTES[req.verb] : undefined;
      if (route === undefined) {
        return Promise.reject(
          new SdkError('SDK_TRANSPORT', `动词 ${req.verb} 不走请求档（hello→subscribe / interrupt→send）`),
        );
      }
      // 体 = 载荷去 verb（端点即动词——面侧注入权威）
      const { verb: _verb, ...payload } = req;
      const result = await roundTrip(
        route.method,
        route.path,
        route.method === 'POST' ? JSON.stringify(payload) : undefined,
      );
      return toFrame(result, `${route.method} ${route.path}`);
    },

    // 无应答档 HTTP 形：POST /v1/interrupt → 204 空体（写后即决）；非 2xx 走
    // toFrame 同款还原（errorFrameOf 共腿）——线面错误体投形 SdkError 抛出，
    // 结构化码（如 SESSION_NOT_FOUND）原码透传不沦为 SDK_TRANSPORT 文本
    send: async (req: SdkRequest) => {
      const { verb: _verb, ...payload } = req;
      const result = await roundTrip('POST', SDK_HTTP_ENDPOINTS.interrupt, JSON.stringify(payload));
      if (result.status < 200 || result.status >= 300) {
        const frame = errorFrameOf(result.status, result.body, 'interrupt');
        throw new SdkError(frame.code, frame.message);
      }
    },

    openLive: (params: SdkLiveParams, onFrame: SdkFrameListener) =>
      new Promise<SdkLiveHandle>((resolve0, reject0) => {
        // 收口门检（D-2）：与 roundTrip 腿同律——close() 后建流即拒、不真发
        // 请求（openLive 自有 httpRequest 位，须独立门检）
        if (closed) {
          reject0(new SdkError('SDK_TRANSPORT', '连接已收口'));
          return;
        }
        // 在飞档（L2-1）：与 roundTrip 同律——发起即入账、事务落定即出账
        //（resolve = replay-end 建立位；reject 含建流失败各路 + close() 收口拒）
        let entry: InflightRequest | undefined;
        const settleRemove = (): void => {
          if (entry !== undefined) inflightRequests.delete(entry);
        };
        /**
         * 建立界标（replay-end 落定位——75 轮件1 外提自 200 分支）：看门狗
         * 触发后果按此位分相——建流期 reject 销毁、建流后只诊断 settle 终局。
         */
        let settled = false;
        // —— 活体终局信号面（74 轮件3）+ 建流三窗看门狗（75 轮件1 外提） ——
        // endedSettled 与 settled 分立：settled 是 replay-end 建立界标（界标前
        // 终局走建流失败 reject），endedSettled 是流终局界标（界标后终局走
        // ended settle + 诊断 warn）——两词不同物。
        let endedSettled = false; // 终局幂等守卫：恰 settle 一次（迟到终局事件零重复 warn）
        let endedResolve!: () => void;
        /** 终局面（幂等 settle——语义 = 流已终非错误〔含主动退订/整连接收口〕） */
        const endedPromise = new Promise<void>((resolve) => {
          endedResolve = resolve;
        });
        /** 开流应答锚（200 开流位落锚——外提的终局清账位用；非 200/头前窗恒缺席） */
        let liveRes: IncomingMessage | undefined;
        const idleWatchdogMs = options.liveIdleWatchdogMs ?? LIVE_IDLE_WATCHDOG_MS;
        let watchdogTimer: ReturnType<typeof setTimeout> | undefined;
        const stopWatchdog = (): void => {
          if (watchdogTimer !== undefined) {
            clearTimeout(watchdogTimer);
            watchdogTimer = undefined;
          }
        };
        /** 终局落定（幂等恰一次）：清看门狗计时器 + 摘流账 + settle ended */
        const settleEnded = (): void => {
          if (endedSettled) return;
          endedSettled = true;
          stopWatchdog();
          if (liveRes !== undefined) liveStreams.delete(liveRes);
          endedResolve();
        };
        const onWatchdogFire = (): void => {
          watchdogTimer = undefined; // 已触发（stopWatchdog 双清防护）
          if (!settled) {
            // 建流期三窗任一（头前/错误体读毕前/replay-end 前——75 轮件1）：
            // reject 新子码 + 销毁请求——「建流 Promise 不得悬挂」律的应答
            // 静默兜底（销毁引发的 req error/res close 落在已落定 Promise 上
            // 即 no-op，不抢词面）。文面「建流响应超界静默」= 批注「建流应答
            // 超界静默」意涵（产码串禁替词应答→响应——07 §4.4 查四）
            reject(
              new SdkError(
                'SDK_TRANSPORT_OPEN_SILENCE',
                `SSE 建流响应超界静默（${idleWatchdogMs}ms 无任何字节到达）——判建流死销毁请求`,
              ),
            );
            req.destroy();
            return;
          }
          warn(
            `SSE 流静默超界（${idleWatchdogMs}ms 无任何字节）——判流死销毁` +
              '（服务端 ping/心跳为协议义务，活流必在界内拍——分区形兜底）',
          );
          // 先落终局再销毁：destroy 引发的 close 事件路经 endedSettled 守卫零重复诊断
          settleEnded();
          liveRes?.destroy();
        };
        /** 每字节活性证据重置计时（应答头/任一字节到达即证据——含注释行 ping） */
        const kickWatchdog = (): void => {
          stopWatchdog();
          watchdogTimer = setTimeout(onWatchdogFire, idleWatchdogMs);
        };
        // resolve 不清 timer（看门狗续覆盖建流后静默窗——74 轮件3 行为不动）；
        // reject 加看门狗收口：openLive 任一 reject 路 = 事务终局即清 timer——
        // 单 timer 生命期统一管理零悬挂（74 轮闸 P4 挂账「建流期 error 路显式
        // 清不对称」本笔收：修前只在 terminate 一路显式清）
        const resolve = (handle: SdkLiveHandle): void => {
          settleRemove();
          resolve0(handle);
        };
        const reject = (err: SdkError): void => {
          settleRemove();
          stopWatchdog();
          reject0(err);
        };
        const query = new URLSearchParams({ sessionId: params.sessionId });
        if (params.after !== undefined) query.set('after', String(params.after));
        // 布尔词面 = 宿主解码位字面（只认 'true'/'false'，其余 400 SDK_DECODE）——'1'/'0' 形恒被拒
        if (params.noDelta !== undefined) query.set('noDelta', params.noDelta ? 'true' : 'false');
        const req = httpRequest(
          {
            socketPath: options.socketPath,
            host: options.host,
            port: options.port,
            method: 'GET',
            path: `${SDK_HTTP_ENDPOINTS.events}?${query.toString()}`,
            headers: {
              accept: 'text/event-stream',
              [SDK_AUTH_HEADER]: `Bearer ${options.token}`,
              [SDK_PROTOCOL_HEADER]: String(SDK_PROTOCOL_VERSION),
            },
          },
          (res) => {
            // 应答头本身 = 活性证据（任何状态码含非 200——75 轮件1 kick 点：
            // 头前窗到此关闭，计时器转覆错误体读毕前窗/建流后静默窗）
            kickWatchdog();
            if ((res.statusCode ?? 0) !== 200) {
              // 建流失败：错误体还原错误帧投形拒绝（订阅失败即整档失败）；非帧形
              // 错误体经 errorFrameOf 同款回退 SDK_TRANSPORT（携错误体前 200 字符
              // 截段——与 request/send 档并源，修前回退文案只有状态码）
              const chunks: Buffer[] = [];
              res.on('data', (chunk: Buffer) => {
                chunks.push(chunk);
                kickWatchdog(); // 错误体字节 = 活性证据（读毕前窗重置——读毕走 end reject）
              });
              res.on('end', () => {
                try {
                  const frame = errorFrameOf(res.statusCode ?? 0, Buffer.concat(chunks).toString('utf8'), 'SSE 建流');
                  // 会话锚诚实化（sweep10 件3）：非 200 线面错误体不含会话锚（宿主
                  // face sendError 形恒 {kind,code,message} 三字段）——err.sessionId
                  // 恒缺席、不虚构补锚；流内 200 路保码帧恒携（彼路 reject 第三参
                  // 透传 frame.sessionId）。两路如需同构另立题
                  reject(new SdkError(frame.code, frame.message));
                } catch (err) {
                  // 非帧形错误体：errorFrameOf 抛 SDK_TRANSPORT（携错误体截段）——直接投形拒绝
                  reject(
                    err instanceof SdkError
                      ? err
                      : new SdkError('SDK_TRANSPORT', `SSE 建流 → HTTP ${res.statusCode ?? 0}`),
                  );
                }
              });
              // 错误体读取中途连接中断（RST——代理/网关回 502 头+部分错误体后斩线）：
              // 'end' 永不至——与 200 路 terminate 同形补挂 close/error 两监听；reject
              // 经已落定 Promise 幂等无害（'end' 先至则后两监听 no-op）——不留悬挂
              // Promise（本件头注承诺位）
              res.on('close', () =>
                reject(new SdkError('SDK_TRANSPORT', `SSE 建流 → 连接中断（HTTP ${res.statusCode ?? 0}）`)),
              );
              res.on('error', (err: Error) => reject(new SdkError('SDK_TRANSPORT', `SSE 建流 → ${err.message}`)));
              return;
            }
            liveStreams.add(res);
            liveRes = res; // 开流应答锚（外提终局清账位用——settleEnded 摘流账）
            let failed = false; // 建流失败界标：界标前 error 帧已保码拒绝——残帧不再入监听面
            let highWaterSeq = -1;
            let buffer = '';
            // 看门狗机件（settled/endedSettled 守卫 + endedPromise + stop/kick/
            // fire）已外提到建流 Promise 体（75 轮件1）——武装位在请求发起位、
            // kick 点在应答头（回调进入）与每字节；旧「开流即武装」位由回调
            // 进入位 kick 同拍覆盖，不再重复武装。
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => {
              kickWatchdog(); // 任一字节 = 活性证据——重置看门狗
              buffer += chunk;
              // SSE 事件块以空行分隔；注释行（: ping）跳过——与 face 写侧纪律对应
              let sep: number;
              while ((sep = buffer.indexOf('\n\n')) !== -1) {
                const block = buffer.slice(0, sep);
                buffer = buffer.slice(sep + 2);
                for (const data of sseDataPayloads(block)) {
                  try {
                    const frame = decodeWireLine(data);
                    if (isSdkRequest(frame)) {
                      warn(`SSE 反向帧跳过：${data.slice(0, 120)}`);
                      continue;
                    }
                    if (frame.kind === 'hello') {
                      // 握手首帧：取快照高水位，不入监听面（与 stdio 形同语义）
                      highWaterSeq = frame.highWaterSeq;
                      continue;
                    }
                    if (frame.kind === 'error' && !settled) {
                      // 建立界标前错误帧 = 建流失败（保码拒绝——与 stdio 形同语义，
                      // 修前双漂移：错误帧只投 onFrame 且流终结折 SDK_TRANSPORT 泛码）。
                      // 机理：真实宿主 face 对核级订阅失败（SESSION_NOT_FOUND/
                      // SDK_CURSOR_INVALID——会话不存在/游标非法）SSE 开流即 200
                      // （状态码位已用尽，错误只能走帧——plugins/sdk/http.ts SseStream）、
                      // 错误帧入流后 EOF 收线。此处 reject 后流终结 terminate 的
                      // reject 为 no-op（Promise 已落定）。
                      failed = true;
                      reject(new SdkError(frame.code, frame.message, frame.sessionId));
                      return;
                    }
                    if (failed) continue; // 已拒流的残帧不再投监听面（错误帧后按契约即 EOF——防御位）
                    onFrame(frame);
                    if (frame.kind === 'replay-end') {
                      // 衔接界标即建立点——界标帧已入监听面（重放段全量承诺）
                      settled = true;
                      resolve({
                        sessionId: params.sessionId,
                        highWaterSeq,
                        ended: endedPromise,
                        // 主动退订 = 流已终非错误：先落终局（后续 close 事件路零重复
                        // 诊断——「只诊断」承诺的对象是被动终局），再摘账销毁（liveClose）
                        close: async (): Promise<void> => {
                          settleEnded();
                          await liveClose(res, liveStreams)();
                        },
                      });
                    }
                  } catch (err) {
                    warn(`SSE 坏载荷跳过：${err instanceof Error ? err.message : String(err)}`);
                  }
                }
              }
            });
            // 终局摘账 + 建立期守卫：流终结先摘 liveStreams 账（对端收流/server 侧
            // 断开同族——终局即离场，不滞留已死流对象）；replay-end 未至的终局 =
            // 建流失败 fail-loud（调用方拿到悬空 Future 无超时兜底可依，最劣形）。
            const terminate = (why: string): void => {
              liveStreams.delete(res);
              if (!settled) {
                // 建立期终局的 timer 清理在 reject 包一层内统一收口（75 轮件1
                // 单点管理——修前仅本路显式清、req/res error 路不对称即 74 轮
                // 闸 P4 挂账位）
                reject(new SdkError('SDK_TRANSPORT', `SSE 流在 replay-end 前终止（${why}）`));
                return;
              }
              // 已建立后的终局只诊断不打回（74 轮件3——「只诊断」承诺兑现到
              // end/close 全终局路：修前只在 res 'error' 路〔RST 形〕兑现，干净
              // end/close〔FIN 形〕零诊断）。主动终局（handle.close 先置位 /
              // transport.close 的 closed 位）零诊断——流已终非错误，非被动终局
              if (!endedSettled && !closed) warn(`SSE 流终止：${why}（已建立后只诊断不打回）`);
              settleEnded();
            };
            res.on('end', () => terminate('返回流结束'));
            res.on('close', () => terminate('连接关闭'));
            res.on('error', (err) => {
              if (settled) {
                // 已建立后的流中断只诊断不打回（收口归 handle.close / transport.close）
                warn(`SSE 流错误：${err.message}`);
                settleEnded();
                return;
              }
              reject(new SdkError('SDK_TRANSPORT', `SSE 流在 replay-end 前终止（流错误：${err.message}）`));
            });
          },
        );
        entry = { req, reject };
        inflightRequests.add(entry);
        // 看门狗武装位（75 轮件1）：请求发起位（在飞档登记后即武装）——单计时
        // 器覆盖「头前 → 错误体读毕前 → 建流后静默」三窗。修前武装在应答回调
        // 200 路内（74 轮件3 只兑现第三窗）：头前窗回调永不进入（连接建连成
        // 功故 req 无 error——黑洞/单向分区形零事件零超时）、非 200 路 return
        // 前零武装（错误头后持线静默）——两主窗零死判即本件主缝。
        kickWatchdog();
        req.on('error', (err: Error) => reject(new SdkError('SDK_TRANSPORT', `SSE 建流传输失败：${err.message}`)));
        req.end();
      }),

    // 整连接收口（幂等）：在场 SSE 流逐一销毁（请求档无长连——keep-alive 由
    // agent 自理）+ 在飞请求 fail-loud（L2-1：建流前期/应答读取期窗修前结构
    // 性够不到——对齐 stdio 形终局纪律不留悬挂 Promise）。先拒后毁：拒绝词面
    // 「连接已收口」确定性先到——destroy 异步触发的传输错事件（ECONNRESET
    // 等）落在已落定 Promise 上即 no-op，不抢词面。首调即置 closed 位（D-2：
    // 此后新事务两腿门检即拒）；重入早退 no-op（stdio 形 :394 同款守卫）。
    close: async () => {
      if (closed) return;
      closed = true;
      for (const entry of [...inflightRequests]) {
        entry.reject(new SdkError('SDK_TRANSPORT', '连接已收口'));
        entry.req.destroy();
      }
      inflightRequests.clear();
      for (const res of liveStreams) res.destroy();
      liveStreams.clear();
    },
  };
  return transport;
}

/** SSE 事件块 → data 载荷列表（`data: ` 前缀行拼接——多行 data 续接；注释行跳过） */
function sseDataPayloads(block: string): string[] {
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue; // 注释行（30s ping）
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  return data;
}

/**
 * 单订阅收口工厂（幂等——流账摘除先于销毁；res 'close' 终局另有摘账兜底）。
 *
 * 模块缝注：具名导出仅供同模块测试件锁账纪纪律（摘账先于销毁），包公开面
 * （index.ts）不转发——外部勿依赖。
 */
export function liveClose(res: IncomingMessage, streams: Set<IncomingMessage>): () => Promise<void> {
  return async () => {
    // 摘账先于销毁——滞留已销毁流对象即无界账（每订阅周期一漏，跨会话反复订阅累积）
    streams.delete(res);
    res.destroy();
  };
}
