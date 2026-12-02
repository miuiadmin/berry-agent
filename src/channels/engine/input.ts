/**
 * 输入解码器（07 篇引擎节件 4——kitty/legacy 双轨七态机）。
 *
 * 把终端 stdin 字节流解析成结构化输入事件（key/text/ime/paste/mouse 五分——
 * 事件模型在 types 件），一台状态机两种轨制同吃：
 * - **legacy 轨**：C0 控制码（Ctrl+字母 = 0x01-0x1a）、CSI/SS3 功能键
 *   （`\x1b[A` 箭头、`\x1b[1;5C` Ctrl+Right、`\x1b[3~` Delete、`\x1b[15~` F5…）、
 *   `ESC` 前缀 = alt（`\x1bx`）、`CSI Z` = shift+tab。legacy 轨无事件型区分、
 *   键相恒 press（types 契约条款）。
 * - **kitty 轨**：`CSI unicode-key-code[:交替键] ; 修饰[:事件型] ; 文本码点 u`
 *   全形解析（kitty 键盘协议规范）；探测应答（`CSI ? flags u`）与 DA1
 *   （`CSI ? …c`）拦截上抛协议落定，绝不误当按键。
 * - **IME 组字态**（CSI u 形态）：key 0 纯文本事件 = OS/IME 组装文本（kitty
 *   规范原文「终端拿不到键信息时键号必须用 0」）。增量流识别 = 前缀增长检测：
 *   新文本严格扩展挂起预编辑 → 组字中事件（不落正文）；否则 → 提交事件（主流
 *   终端只送提交：首达即立即交付，零延迟）。任意按键到达时若预编辑仍挂起 →
 *   先冲刷为提交（流式预编辑终端的安全网，不双发）。
 * - **legacy 形态 IME**：主流终端组字期间不送任何字节（终端自绘预编辑），提交
 *   以纯 UTF-8 到达——整段作为 text 事件交付（不撕裂、不误判为按键序列）。
 *   带内无标记，诚实不发明启发式。
 * - **bracketed paste**：`\x1b[200~ … \x1b[201~` 整段识别整段交付（内容不逐键
 *   解析——「严格处理」）。
 * - **SGR 1006 鼠标**（2026-09-11 鼠标解码批）：`CSI < Cb;Cx;Cy M/m` 全形解析
 *   （M = 按压/按住拖动、m = 释放）；v1 语义面收窄五钮 left/middle/right/
 *   wheel-up/wheel-down——66/67（水平滚轮）与 128-131（扩展键）线值整序吞；
 *   线值 8-11 是 alt 系修饰组合（位域 8=alt 叠加），照常拆解还原绝不入吞
 *   清单；坐标 1 基 → 0 基（模型面单源 0 基）。
 * - **X10 防御吞 + 运行时降级**：bare `CSI M` 后三字节（X10 形）整吞不产事件
 *   （坐标字节 0x20+ 落可打印区间——地面态重解会伪造 text/按键）；开了 1006
 *   的会话里 X10 形到达 ⟺ 终端无 SGR 能力（判据可靠），首达触发
 *   onMouseLegacy 一次性回调（per-entry 闩），装配层据此 DECRST 关鼠标回
 *   原生选区。
 * - **OSC 串**（批 10g——OSC 11 背景色应答消费位）：`ESC ] data BEL` /
 *   `ESC ] data ESC \`（ST）两终结形整串识别，data 原文上抛 onOsc 回调
 *   （协议层回执同 onProtocol/onMouseLegacy 先例——不进事件五分模型）；
 *   语义解读（11;rgb:… 拆通道）归主题层探测件，本件纯字节流解析。防御：
 *   超帽整串丢弃吞到终结；ST 前半 ESC 后非 '\' 字节 = 畸形——OSC 截断上抛、
 *   当前字节回 esc 态重解。
 * - **lone-ESC 判定窗**：ESC 为 chunk 末字节时挂起等续；窗内
 *   （escapeWindowMs，缺省 30ms）无续字节（settle）→ 判 Esc 键。kitty
 *   disambiguate 轨下 Esc 键以 `CSI 27u` 到达，此窗只剩 legacy 轨兜底职责。
 * - **换防吞在途**：discardPending() 丢弃解析中途的一切在途转义/粘贴/预编辑
 *   状态——换防瞬间 stdin 在途序列不漏进新栈。
 *
 * 事件产出形与本仓契约对齐：KeyEvent.phase 必填三值（legacy 恒 press）；
 * ImeEvent.committed（true 提交 / false 预编辑增量——与 berry composing 互反）。
 */
import type {
  FocusCallback,
  ImeEvent,
  InputEvent,
  KeyEvent,
  KeyPhase,
  KeyboardProtocol,
  MouseButton,
  MousePhase,
} from './types.js';
import { decodeMods, decodePhase, KITTY_PUA_KEYS, LETTER_KEYS, NO_MODS, TILDE_KEYS } from './input-keys.js';

/** 修饰键四元（KeyEvent 字段内联形——无独立 KeyModifiers 类型位） */
type Mods = { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean };

/** 解码器构造选项 */
export interface InputDecoderOptions {
  /** 时钟注入（缺省 Date.now——lone-ESC 判定窗 / IME 跟随窗计时） */
  now?: () => number;
  /** lone-ESC 判定窗（ms；缺省 30） */
  escapeWindowMs?: number;
  /** 协议探测落定回调（kitty 应答先到 / DA1 到达时裁 kitty 或 legacy） */
  onProtocol?: (protocol: KeyboardProtocol) => void;
  /**
   * X10 形首达回调（一次性——per-entry 闩；onProtocol 同形先例）：开了
   * 1006 的会话里 X10 形到达 ⟺ 终端无 SGR 能力（判据可靠），装配层据此
   * DECRST 关鼠标回原生选区（运行时降级）。
   */
  onMouseLegacy?: () => void;
  /**
   * OSC 串上抛回调（批 10g）：data = 终结符之间的原文（如 `11;rgb:…`）。
   * 协议层回执面——同 onProtocol/onMouseLegacy 先例不进事件模型；OSC 11
   * 背景色应答的消费入口（主题层探测件解读明暗）。
   */
  onOsc?: (data: string) => void;
  /**
   * 焦点应答上抛回调（挖掘 36 轮 notify-osc9）：CSI I（聚焦）/ CSI O（失焦）
   * ——DECSET 1004 应答形。协议层回执面——同 onOsc 先例不进事件模型；
   * 缺席 = 吞如旧（零事件零回调——缺席注入律，旧测试零扰动）。
   */
  onFocus?: FocusCallback;
}

/** 粘贴态防护帽：超帽强制冲刷（恶意/畸形流不锁死解码器——4 MiB） */
const PASTE_CAP = 4 * 1024 * 1024;
/** bracketed paste 终界（包裹尾——6 字节 \x1b[201~） */
const PASTE_END = '\x1b[201~';

/**
 * rest 尾部可悬置量（0-5）：终界 PASTE_END 的最长真前缀后缀长。pty 写缓冲
 * 分块（典型 4-16KiB）可能把 6 字节终界劈成两半——上 chunk 尾部恰是终界前缀
 * 时不能并入粘贴体（并入后下 chunk 永不匹配完整终界 → 解码器滞留 paste 态，
 * 此后键盘输入全被吞进 pasteBuf 零事件），须悬置到实例字段待下 chunk 拼回再搜。
 */
function pasteMarkerPrefixLen(rest: string): number {
  const max = Math.min(PASTE_END.length - 1, rest.length);
  for (let k = max; k > 0; k--) {
    if (rest.endsWith(PASTE_END.slice(0, k))) return k;
  }
  return 0;
}

/** CSI 参数缓冲防护帽（超帽毒化吞到终点——畸形流防御） */
const CSI_CAP = 64;

/** OSC 体积攒防护帽（超帽整串丢弃吞到终结——畸形流防御；1 KiB 容 OSC 52 类长串余量） */
const OSC_CAP = 1024;

/** IME 跟随窗（ms）：两发 CSI 0 在窗内构成前缀链 = 流式预编辑（kitty 单发提交不受影响） */
const IME_FOLLOW_WINDOW_MS = 100;

/**
 * 状态机输入解码器。feed 进 chunk、take 排空事件；settle 在判定窗到点时由
 * 引擎调用（lone-ESC 裁决）；discardPending 换防吞在途。
 */
export class InputDecoder {
  /** 事件积压队列（take 排空后换新数组——feed 不回调，避免重入） */
  private queue: InputEvent[] = [];
  /**
   * 解析态八分：ground 地面 / esc 转义挂起 / csi 参数积攒 / ss3 / osc 串
   * 积攒（批 10g——OSC 11 应答消费位）/ paste 粘贴体 / paste-drain 粘贴
   * 吸收态（粘贴态被换防丢弃或超帽冲刷后残余粘贴体不得按地面态解码成伪造
   * 命令行事件——空框 enter 伪提交、`/exit`+CRLF 触退出，吞到真终界
   * PASTE_END 再回地面）/ mouse-x10 X10 吞态（bare CSI M 后三字节整吞——
   * 坐标字节落可打印区间，地面态重解会伪造 text 事件）。
   */
  private mode: 'ground' | 'esc' | 'csi' | 'ss3' | 'osc' | 'paste' | 'paste-drain' | 'mouse-x10' = 'ground';
  /** CSI 参数积攒缓冲（含私用标记 ?/> 与参数字节） */
  private csiBuf = '';
  /** CSI 超帽毒化旗标：序列已判畸形——吞到终点字节整序丢弃（残段不漏成文本） */
  private csiPoisoned = false;
  /** 粘贴体积攒缓冲 */
  private pasteBuf = '';
  /**
   * 跨 chunk 终界悬置尾（≤5 字节）：上 chunk 末尾可能是终界 \x1b[201~ 的真
   * 前缀——悬置于此，下 chunk 先拼回再搜。生命周期：paste 态未命中路径置位；
   * 终界命中 / 防护帽冲刷 / discardPending 清。
   */
  private pendingPasteTail = '';
  /** 地面态可打印文本游程积攒（连续可打印合并单事件——打字/提交不撕裂） */
  private textRun = '';
  /** lone-ESC 挂起时刻（null = 无挂起） */
  private escPendingAt: number | null = null;
  /** IME 挂起预编辑（组字中间态；null = 无组字） */
  private preedit: string | null = null;
  /** 上一发 CSI 0 文本事件（跟随窗回溯判据——流式预编辑终端的组字态开session锚） */
  private lastCsi0: { text: string; at: number } | null = null;
  /** kitty 协议已应答旗标（DA1 到达时裁 legacy/kitty） */
  private kittyAnswered = false;
  /** 协议落定已上报旗标（事件只发一次） */
  private protocolReported = false;
  /** X10 吞态剩余字节数（bare CSI M 后整吞 3 字节；0 = 不在吞态） */
  private mouseX10Remain = 0;
  /** X10 首达已上报旗标（onMouseLegacy 只发一次——per-entry 闩） */
  private mouseLegacyReported = false;
  /** OSC 体积攒缓冲（终结符之间的原文） */
  private oscBuf = '';
  /** ST 前半悬置旗标（OSC 态内见 ESC——下一字节 '\' 即 ST 终结；跨 chunk 悬置） */
  private oscEsc = false;
  /** OSC 超帽丢弃旗标（超帽整串丢弃——吞到终结不上抛） */
  private oscDropped = false;
  private readonly now: () => number;
  private readonly escapeWindowMs: number;
  private readonly onProtocol?: (protocol: KeyboardProtocol) => void;
  private readonly onMouseLegacy?: () => void;
  private readonly onOsc?: (data: string) => void;
  private readonly onFocus?: FocusCallback;

  constructor(opts: InputDecoderOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.escapeWindowMs = opts.escapeWindowMs ?? 30;
    this.onProtocol = opts.onProtocol;
    this.onMouseLegacy = opts.onMouseLegacy;
    this.onOsc = opts.onOsc;
    this.onFocus = opts.onFocus;
  }

  /** 组字中旗标（焦面查询面——true 时预编辑在途） */
  get composing(): boolean {
    return this.preedit !== null;
  }

  /** 挂起预编辑全文（无则 null——预编辑渲染面取用） */
  get pendingPreedit(): string | null {
    return this.preedit;
  }

  /** lone-ESC 挂起中（引擎据此装判定窗定时器） */
  get hasPendingEscape(): boolean {
    return this.escPendingAt !== null;
  }

  /**
   * lone-ESC 挂起锚点时刻（null = 无挂起）。引擎装排判定窗定时器按锚点算
   * 剩余延时（2026-09-21 修复批）：挂起锚点可能晚于在飞定时器的装排锚点
   * （「旧挂起被续段消解 + chunk 尾起新挂起」形）——恒整窗延时装排会使旧
   * 定时器早到空转，须按锚点差值装排 / 自愈重排。
   */
  get escapePendingAt(): number | null {
    return this.escPendingAt;
  }

  /** 喂入一个 stdin chunk（字符串已按 UTF-8 解码完成） */
  feed(chunk: string): void {
    let i = 0;
    while (i < chunk.length) {
      const cp = chunk.codePointAt(i)!;
      switch (this.mode) {
        case 'ground': {
          if (cp === 0x1b) {
            this.flushTextRun();
            this.mode = 'esc';
            i++;
            continue;
          }
          if (cp < 0x20 || cp === 0x7f) {
            this.flushTextRun();
            this.dispatchControl(cp);
            i++;
            continue;
          }
          // 可打印：游程积攒（代理对整对入游程）
          this.textRun += String.fromCodePoint(cp);
          i += cp > 0xffff ? 2 : 1;
          continue;
        }
        case 'esc': {
          if (cp === 0x5b) {
            // '[' —— CSI 序列起
            this.mode = 'csi';
            this.csiBuf = '';
            i++;
            continue;
          }
          if (cp === 0x4f) {
            // 'O' —— SS3 序列起
            this.mode = 'ss3';
            i++;
            continue;
          }
          if (cp === 0x5d) {
            // ']' —— OSC 串起（批 10g：ESC ] 此形业界通译 OSC 起手——alt+]
            // 旧 alt 编码路径让位；lone-ESC 判定窗随序列起手消解）
            this.escPendingAt = null;
            this.mode = 'osc';
            this.oscBuf = '';
            this.oscEsc = false;
            this.oscDropped = false;
            i++;
            continue;
          }
          if (cp === 0x1b) {
            // 迟答防御律（07 §4 件 4——2026-09-17 CI 红族批规范先行）：lone-ESC
            // 挂起窗内到达的第二枚 ESC 不与挂起枚配对——前枚立即判 Esc 键（无
            // 修饰），当枚消费为新 lone-ESC 候选（mode 保持 esc）。旧「ESC ESC
            // = alt+Escape」配对在迟到终端应答（DA1/OSC 探测回声——恒 ESC 起头，
            // CI run 35206555674 实证）撞窗时把面板退出键吞成带修饰形（isPlainKey
            // 键面永不匹配、25s 帽打满必红）+ 应答残段走 text 渲染进屏。
            // escPendingAt 刻意不动（冷读闸改笔 a）：跨 chunk 形沿用原挂起时刻
            // ——引擎已装定时器不重装即天然对齐（余量窗，第二窗截短 ≤30ms
            // 无害）；同 chunk 形此处仍为 null、feed 尾统一落记。语义代价：
            // legacy 轨 \x1b\x1b 相邻形 alt+Escape 降级为 Esc×2——kitty 轨
            // alt+esc 有专码（CSI 27;3u）、出厂动作册无 alt+escape 绑定（零
            // 消费面——降级只丢无人消费的形、换来面板全员消费的形）。
            this.emitKey('escape', { ...NO_MODS }, 'press');
            i++;
            continue;
          }
          // ESC + 可打印 = legacy alt 编码（如 \x1bx → alt+x）。DEL（0x7f）与
          // CR/LF（0x0d/0x0a）是 ESC 后控制码中主流 alt 编码形：DEL 批
          //（2026-09-21 修复批）——option-as-meta 终端 alt+backspace 恒
          // \x1b\x7f；CR/LF 批（挖掘 26 轮 [4]）——metaSendsEscape 终端
          // option+enter 恒 \x1b\r，两形出厂键位册均注册绑定（delete-word-
          // backward / new-line 换行键集消费面——R25 ③ 起 alt+enter 归换行，
          // 此前为 queue-followup 缺省键）——解码面与册契约一致；
          // 其余控制码罕见——吞。LF 形（\x1b\n）保持 alt+enter 宽容（挖掘
          // 27 轮 [2] 注记：alt+enter 主发 \x1b\r，LF 形终端归并同键不折
          // alt+ctrl+j——与裸 0x0a 归 ctrl+j 的地面态归义分立）
          this.escPendingAt = null;
          if (cp === 0x7f) {
            this.emitKey('backspace', { ...NO_MODS, alt: true }, 'press');
            i++;
          } else if (cp === 0x0d || cp === 0x0a) {
            this.emitKey('enter', { ...NO_MODS, alt: true }, 'press');
            i++;
          } else if (cp >= 0x20) {
            this.emitKey(String.fromCodePoint(cp), { ...NO_MODS, alt: true }, 'press');
            i += cp > 0xffff ? 2 : 1;
          } else {
            i++;
          }
          this.mode = 'ground';
          continue;
        }
        case 'csi': {
          if (cp >= 0x40 && cp <= 0x7e) {
            // 终点字节到——整序派发（毒化序列整序丢弃）
            if (!this.csiPoisoned) this.dispatchCsi(this.csiBuf, String.fromCodePoint(cp));
            this.csiBuf = '';
            this.csiPoisoned = false;
            // dispatchTilde 200 可能已转粘贴态——不覆写（粘贴体接管后续字节）
            if (this.mode === 'csi') this.mode = 'ground';
            this.escPendingAt = null;
            i++;
            continue;
          }
          // C0/DEL（含 ESC）非法中止自愈（挖掘 28 轮 [7]）：CSI 参数区合法
          // 字节仅 0x20-0x3f（终点 0x40-0x7e 已上方分支收）——alt+[
          // （\x1b[）驻留后 enter/backspace/tab/DEL 被当参数字节积攒、终点
          // 字节到后整序丢弃；ESC 被吞还吞掉后续序列起手（如迟到箭头
          // \x1b[A 整序丢弃）。OSC 态 C0 中止自愈（挖掘 27 轮 [3]）同款：
          // 毒化丢弃不上抛（半截序语义解读无意义）、当前字节回地面态重解
          //（i 不进——ESC 由地面态按新转义起手消费、C0/DEL 由地面态派发
          // 用户本能键；不直入 esc 态：迟答防御 ESC-ESC 分支会误配对——
          // SS3 态 ESC 特判同律）；escPendingAt 清位重记：入态前旧锚已隔
          // 任意久，沿用会把新挂起判定窗截到零
          if (cp < 0x20 || cp === 0x7f) {
            this.csiBuf = '';
            this.csiPoisoned = false;
            this.escPendingAt = null;
            this.mode = 'ground';
            continue;
          }
          this.csiBuf += String.fromCodePoint(cp);
          i += cp > 0xffff ? 2 : 1;
          if (this.csiBuf.length > CSI_CAP) {
            // 畸形超帽：毒化标记（继续吞参数到终点字节——不锁死、不误发文本）
            this.csiPoisoned = true;
            this.csiBuf = '';
          }
          continue;
        }
        case 'ss3': {
          // ESC 特判（迟答防御对称补——2026-09-21 修复批）：SS3 态内到达的
          // ESC 不是终点字节（LETTER_KEYS 无 ESC 位）。修前任意字节被当终点
          // 无条件消费——legacy alt+O 整键（metaSendsEscape 形 \x1bO）驻留
          // ss3 态后，后续转义序列（如箭头 \x1b[A）的首 ESC 被吞、残段落下
          // 面态成文本。当枚不消费、回地面态重解（i 不进——地面态 ESC 分支
          // 按新转义起手规范消费；不可直入 esc 态：迟答防御的 ESC-ESC 分支
          // 会把当枚误配对成「窗内第二枚 ESC」发出多余 Esc 键）。escPendingAt
          // 清位重记：入 ss3 态前的旧锚可能已隔任意久（alt+O 按下到后续序列
          // 到达无界）——沿用旧锚会把新挂起的判定窗截到零、settle 即刻误决；
          // feed 尾统一按新挂起记时（引擎按锚点差值装排 / 自愈重排，配合两
          // 律无早到空转）。
          if (cp === 0x1b) {
            this.escPendingAt = null;
            this.mode = 'ground';
            continue;
          }
          // SS3 单字母终点（A/B/C/D/E/H/F/P/Q/R/S）
          const key = LETTER_KEYS[String.fromCodePoint(cp)];
          this.escPendingAt = null;
          if (key) {
            this.emitKey(key, { ...NO_MODS }, 'press');
            this.mode = 'ground';
            i++;
          } else if (cp < 0x20 || cp === 0x7f) {
            // C0/DEL 未中回地面重解（挖掘 28 轮 [9]）：修前任意字节无条件当
            // 终点消费——alt+O（\x1bO）驻留后 enter/backspace/tab 被静默吞
            //（LETTER_KEYS 只有大写 A-S 位）。i 不进——地面态派发本能键；
            // 其余未中形保持终点消费（SS3 单字母终点后残余无续解语义）
            this.mode = 'ground';
          } else {
            this.mode = 'ground';
            i++;
          }
          continue;
        }
        case 'osc': {
          // OSC 串体积攒：吞到 BEL / ST（ESC '\'）终结整串上抛。语义解读归
          // 主题层（本件纯字节流解析——回调面同 onProtocol 先例）。
          if (this.oscEsc) {
            // ST 前半裁决：'\' = ST 终结；否则 OSC 截断上抛、当前字节回 esc
            // 态重解（i 不推进——如后续 CSI 序列起手 '[' 由 esc 态接管）
            this.oscEsc = false;
            this.dispatchOsc();
            if (cp === 0x5c) {
              this.mode = 'ground';
              i++;
            } else if (cp < 0x20 && cp !== 0x1b) {
              // C0 半边回地面重解（挖掘 28 轮 [8]）：oscEsc 分支排在体积攒
              // 期 C0 自愈分支之前——修前任意非 '\' 字节无条件转 esc 态重
              // 解，CR/LF 变体被 esc 态归义 alt+enter（册内换行键集键=幻动
              // 作实害）；地面态派发素 enter。ESC 保留 esc 态重解
              //（新转义起手 + ESC-ESC 迟答分支——既有形不破）
              this.mode = 'ground';
            } else {
              this.mode = 'esc';
            }
            continue;
          }
          if (cp === 0x07) {
            // BEL 终结（主流 OSC 应答形——xterm/iTerm2/kitty 同）
            this.dispatchOsc();
            this.mode = 'ground';
            i++;
            continue;
          }
          if (cp === 0x1b) {
            // ST 前半悬置（跨 chunk 悬置合法——实例字段承载）
            this.oscEsc = true;
            i++;
            continue;
          }
          if (cp < 0x20) {
            // 非法 C0 中止自愈（挖掘 27 轮 [3]）：OSC 规范串体不含 C0（除两
            // 终结 BEL/ST 前半 ESC——上方两分支已收）——xterm 形 CAN/SUB
            // 中止序列，本件取宽自愈形：任意 C0 即中止。串毒化丢弃不上抛
            //（半截串语义解读无意义）、当前字节回地面态重解（i 不进——
            // enter/ctrl+c 等用户本能键如实落地）。对照 csi 态 [0x40,0x7e]
            // 终点字节自愈——OSC 无终结黑洞的 C0 出口收口不对称面
            this.oscBuf = '';
            this.oscDropped = true;
            this.mode = 'ground';
            this.escPendingAt = null;
            continue;
          }
          this.oscBuf += String.fromCodePoint(cp);
          i += cp > 0xffff ? 2 : 1;
          if (this.oscBuf.length > OSC_CAP) {
            // 超帽整串丢弃（畸形流防御——继续吞到终结，不上抛半截串）
            this.oscBuf = '';
            this.oscDropped = true;
          }
          continue;
        }
        case 'mouse-x10': {
          // X10 形后三字节整吞（防御吞）：坐标字节 0x20+ 落可打印区间——按
          // 地面态重解会伪造 text/按键；降级（DECRST）后不再有后续 X10 报文，
          // 吞态必终止
          i++;
          // U+FFFD 失步自愈（挖掘 28 轮 [10]）：高坐标报文坐标字节（列 ≥96
          // 即 0x80+）非合法 UTF-8——上游解码合并/替换成单 U+FFFD 码元后，
          // 按解码后单元计数的余量与原始三字节报文失步（后续真实按键被当
          // 余量吞）。宁少吞不误吞：替换符即原始字节已损证据——判整段失步
          // 清余量回地面。（与 D4② 三形穿透分立：那三条是文本通道保形律
          // ——替换符当可打印透传；本态余量是二进制计数域不当透传）
          if (cp === 0xfffd) {
            this.mouseX10Remain = 0;
            this.mode = 'ground';
            continue;
          }
          this.mouseX10Remain--;
          if (this.mouseX10Remain <= 0) this.mode = 'ground';
          continue;
        }
        case 'paste': {
          // 粘贴体：找包裹尾 PASTE_END——整段交付，体内容不逐键解析。
          // 跨 chunk 终界拼接：上 chunk 尾部的终界真前缀悬置在
          // pendingPasteTail——先拼回再搜；命中时推进量须还账悬置字节（那
          // tail.length 个字节来自上 chunk，本 chunk 未消费）
          const tail = this.pendingPasteTail;
          this.pendingPasteTail = '';
          const rest = tail + chunk.slice(i);
          const end = rest.indexOf(PASTE_END);
          if (end < 0) {
            // 未命中：头部（确定不可能参与终界）并入体积攒；尾部真前缀悬置
            const hold = pasteMarkerPrefixLen(rest);
            this.pasteBuf += rest.slice(0, rest.length - hold);
            this.pendingPasteTail = rest.slice(rest.length - hold);
            i = chunk.length; // 本 chunk 全量消化（并入或悬置——无剩可解）
            this.enforcePasteCap();
          } else {
            this.pasteBuf += rest.slice(0, end);
            const text = this.pasteBuf;
            this.pasteBuf = '';
            this.mode = 'ground';
            this.escPendingAt = null;
            // 终界长 6 > 悬置上限 5 ⇒ 推进量恒 ≥1（无死循环）；且 end+6 ≤
            // rest.length 保证不越过本 chunk 末尾
            i += end + PASTE_END.length - tail.length;
            if (text.length > 0) this.queue.push({ kind: 'paste', text });
          }
          continue;
        }
        case 'paste-drain': {
          // 粘贴吸收态：粘贴体已被换防丢弃/超帽冲刷——残余粘贴体字节全吞（含
          // CRLF/命令形文本，防伪造命令行事件），直到真终界 PASTE_END 到达回
          // 地面。终端协议保证 200~ 后必有 201~——吸收态必终止。跨 chunk 分裂
          // 终界复用 paste 态同款悬置尾（真前缀悬置拼回，不吞真终界字节）
          const tail = this.pendingPasteTail;
          this.pendingPasteTail = '';
          const rest = tail + chunk.slice(i);
          const end = rest.indexOf(PASTE_END);
          if (end < 0) {
            // 未命中：全吞；尾部真前缀悬置（下 chunk 拼回再搜）
            const hold = pasteMarkerPrefixLen(rest);
            this.pendingPasteTail = rest.slice(rest.length - hold);
            i = chunk.length;
          } else {
            // 真终界命中：回地面，续解其后字节（推进量还账悬置字节——同 paste 态）
            this.mode = 'ground';
            this.escPendingAt = null;
            i += end + PASTE_END.length - tail.length;
          }
          continue;
        }
      }
    }
    // chunk 尽：地面态文本游程冲刷（每 chunk 一个 text 事件——跨 chunk 不滞留；
    // esc/csi/paste 态下 textRun 必为空，冲刷为无操作）
    this.flushTextRun();
    // esc 态挂起无续 → 记 lone-ESC 判定窗起点（首帧记时）
    if (this.mode === 'esc' && this.escPendingAt === null) {
      this.escPendingAt = this.now();
    }
  }

  /** 判定窗裁决（引擎在窗到点调用）：仍挂起 → 判 Esc 键 */
  settle(): void {
    if (this.mode === 'esc' && this.escPendingAt !== null) {
      if (this.now() - this.escPendingAt >= this.escapeWindowMs) {
        this.escPendingAt = null;
        this.mode = 'ground';
        this.emitKey('escape', { ...NO_MODS }, 'press');
      }
    }
  }

  /**
   * 换防吞在途：丢弃解析中途的转义/粘贴/预编辑/文本游程——换防瞬间 stdin
   * 在途序列一窗全丢，不漏进新栈。
   *
   * 粘贴态例外：粘贴体半截被弃后残余字节若按地面态重解会伪造命令行事件——
   * 粘贴态/吸收态换防改入吸收态（paste-drain），吞残余到真终界 PASTE_END 再
   * 回地面；CSI/ESC/X10/OSC 半序列无续作义务，仍回地面。
   */
  discardPending(): void {
    this.mode = this.mode === 'paste' || this.mode === 'paste-drain' ? 'paste-drain' : 'ground';
    this.csiBuf = '';
    this.csiPoisoned = false;
    this.pasteBuf = '';
    // 悬置尾保留（挖掘 28 轮 [6]）：tail 值域按构造恒为 PASTE_END 真前缀
    // （≤5 字节非粘贴体）——吸收态唯一出口靠下 chunk 与 tail 拼回命中真终
    // 界；此处清尾使跨 chunk 劈分的终界后半永远拼不齐 → 吸收态吞尽此后
    // 全部键盘输入（再粘贴一次才可自愈且该次内容也被吞）。保留零泄漏。
    this.textRun = '';
    this.escPendingAt = null;
    this.preedit = null;
    this.mouseX10Remain = 0;
    this.oscBuf = '';
    this.oscEsc = false;
    this.oscDropped = false;
  }

  /** 排空事件队列（引擎 emit 的取货口） */
  take(): InputEvent[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }

  /**
   * 弃 lone-ESC 挂起（窄面隔离位——39 池 P4 typeahead 竞窗批）：esc 态回
   * 地面、挂起锚清。与 discardPending（换防吞在途——粘贴态转吸收态）分立：
   * 本面只弃「窗到点将裁决成键」的 lone-ESC 挂起这一种 pending 态，粘贴体 /
   * 预编辑 / 文本游程悬置一概不动（ask 交互屏开屏位的编辑器续收语境——半
   * 转义序列无续作义务，弃置与换防吞在途同律）。调用方须自收判定窗定时器
   * （本件不持定时器——引擎/主屏管线各自主理，漏收则定时器到点 settle
   * 恒无挂起、自然空转，无重入风险）。
   */
  discardPendingEscape(): void {
    if (this.mode === 'esc') this.mode = 'ground';
    this.escPendingAt = null;
  }

  /**
   * 组字态窄面丢弃（56 轮件 ②——ask 开层位同收）：只清 IME 挂起预编辑（组字
   * session 态），不触粘贴蓄积 / lone-ESC 挂起 / 文本游程（窄面纪律与
   * discardPendingEscape 同律——每面只辖一种 pending 态）。消费语境 = 模态
   * 面板开层：面板期一切事件被 overlay 层吃尽，组字「续收」结构性不可达——
   * 开层即弃，防面板期冲刷提交被吃尽后预编辑悬空（裁决事件永无到达位）。
   * 对照 inputAsk 位：应答车续用主编辑器，组字续收真可达、不动本面。
   * lastCsi0 不清：跟随窗 100ms 内的前缀链回溯只影响后续到达的分诊（等同
   * 主流终端单发提交形），开层时刻的到达序无回溯义务。
   */
  discardPendingPreedit(): void {
    this.preedit = null;
  }

  /** 游程冲刷：地面态连续可打印合并成一个 text 事件（提交/打字不撕裂） */
  private flushTextRun(): void {
    if (this.textRun.length > 0) {
      this.queue.push({ kind: 'text', text: this.textRun });
      this.textRun = '';
    }
  }

  /** 按键派发（预编辑挂起时先冲刷为提交——流式组字安全网；phase 必填） */
  private emitKey(key: string, mods: Mods, phase: KeyPhase): void {
    this.flushImeOnInterrupt();
    const ev: KeyEvent = { kind: 'key', key, ...mods, phase };
    this.queue.push(ev);
  }

  /** 预编辑被非组字事件打断 → 冲刷为提交（终端漏发显式提交时的兜底） */
  private flushImeOnInterrupt(): void {
    if (this.preedit !== null) {
      const text = this.preedit;
      this.preedit = null;
      const ev: ImeEvent = { kind: 'ime', text, committed: true };
      this.queue.push(ev);
    }
  }

  /**
   * OSC 串终结上抛：终结符之间的原文交 onOsc 回调（超帽丢弃则不上抛）。
   * 调用方负责态迁移（ground / esc 重解），本方法只清缓冲。
   */
  private dispatchOsc(): void {
    const data = this.oscBuf;
    this.oscBuf = '';
    this.escPendingAt = null;
    if (!this.oscDropped && data.length > 0) this.onOsc?.(data);
    this.oscDropped = false;
  }

  /** C0 控制码 → 键事件（legacy ctrl 映射表：a-z=0x01-0x1a 等） */
  private dispatchControl(cp: number): void {
    if (cp === 0x0d) {
      // CR = enter（termios raw 下 Enter 键主发 CR——LF 不入此位：挖掘 27 轮
      // [2] 归义，0x0a 落下方 ctrl+字母路译 ctrl+j——legacy 轨换行键不再被
      // 译 enter 提前提交半成品）
      this.emitKey('enter', { ...NO_MODS }, 'press');
      return;
    }
    if (cp === 0x09) {
      this.emitKey('tab', { ...NO_MODS }, 'press');
      return;
    }
    if (cp === 0x7f) {
      this.emitKey('backspace', { ...NO_MODS }, 'press');
      return;
    }
    if (cp === 0x00) {
      this.emitKey('space', { ...NO_MODS, ctrl: true }, 'press');
      return;
    }
    if (cp >= 0x01 && cp <= 0x1a) {
      // ctrl+字母：0x01=a … 0x1a=z（0x08=h/0x09=i/0x0d=m 由上优先拦走）
      this.emitKey(String.fromCharCode(cp + 96), { ...NO_MODS, ctrl: true }, 'press');
      return;
    }
    if (cp >= 0x1c && cp <= 0x1f) {
      // ctrl+标点（kitty 表：\ ] ^ _）
      this.emitKey(String.fromCharCode(cp + 64), { ...NO_MODS, ctrl: true }, 'press');
      return;
    }
    // 其余 C0（0x1b 已在状态机先行）：吞
  }

  /** CSI 整序派发（params 含私用标记；final 为终点字节） */
  private dispatchCsi(params: string, final: string): void {
    // 私用标记 '?' 开头 = 终端应答（探测/DA1）——协议面处理，绝不误当按键
    if (params.startsWith('?')) {
      if (final === 'u') {
        this.kittyAnswered = true;
        if (!this.protocolReported) {
          this.protocolReported = true;
          this.onProtocol?.('kitty');
        }
      } else if (final === 'c') {
        // DA1 应答：kitty 应答从未到 → legacy 落定
        if (!this.protocolReported) {
          this.protocolReported = true;
          this.onProtocol?.(this.kittyAnswered ? 'kitty' : 'legacy');
        }
      }
      return; // 其余私用应答（CPR 等）吞
    }
    if (params.startsWith('<')) {
      // SGR 1006 鼠标报文（私用标记 '<' 引导）——协议面处理，绝不误当按键
      this.decodeSgrMouse(params.slice(1), final);
      return;
    }
    if (params === '' && final === 'M') {
      // bare CSI M = X10 形起手（LETTER_KEYS 无 M 键——此形不与功能键冲突）：
      // 开了 1006 的会话里 X10 形到达 ⟺ 终端无 SGR 能力——首达上报降级信号
      // （一次性），后三字节转吞态整吞
      if (!this.mouseLegacyReported) {
        this.mouseLegacyReported = true;
        this.onMouseLegacy?.();
      }
      this.mode = 'mouse-x10';
      this.mouseX10Remain = 3;
      return;
    }
    if (final === 'u') {
      this.dispatchKittyKey(params);
      return;
    }
    if (final === '~') {
      this.dispatchTilde(params);
      return;
    }
    if (final === 'Z') {
      this.emitKey('tab', { ...NO_MODS, shift: true }, 'press');
      return;
    }
    if (final === 'R') {
      return; // 光标位置报告应答形状——吞（引擎从不请求，防串扰误键）
    }
    if (final === 'I' || final === 'O') {
      // 焦点进出通知——协议层回调上抛（挖掘 36 轮 notify-osc9：DECSET 1004
      // 应答形），仍零事件入队（外部语义与吞位时代不变——旧测试零扰动）
      this.onFocus?.(final === 'I');
      return;
    }
    const letterKey = LETTER_KEYS[final];
    if (letterKey) {
      // CSI A/B/C/D/H/F/P-S（`CSI 1;mods C` 修饰形同表）
      const parts = params.split(';');
      this.emitKey(letterKey, decodeMods(parts[1]), 'press');
      return;
    }
    // 未知序列：吞（fail-silent——协议噪音吸收，不出垃圾文本）
  }

  /** CSI number[;mods] ~ 功能键派发（200/201 粘贴包裹由 paste 态接管） */
  private dispatchTilde(params: string): void {
    const parts = params.split(';');
    if (parts[0] === '200') {
      // bracketed paste 开始：转粘贴体积攒态
      this.mode = 'paste';
      this.pasteBuf = '';
      return;
    }
    if (parts[0] === '201') {
      return; // 裸包裹尾（无开始）——吞
    }
    const key = TILDE_KEYS[Number(parts[0])];
    if (key) this.emitKey(key, decodeMods(parts[1]), 'press');
  }

  /**
   * SGR 1006 鼠标报文派发：`CSI < Cb;Cx;Cy M/m`（M = 按压/按住拖动、m = 释放）。
   *
   * - Cb 位域：低两位 = 按钮号（0 左/1 中/2 右；3 无按钮）；4=shift / 8=alt /
   *   16=ctrl；32=按住 motion；64 帽位 = 轮系（+0 上/+1 下；+2/+3 = 66/67
   *   水平滚轮左右）；128 位 = 扩展按钮 8-11（线值 128-131）。
   * - v1 语义面收窄五钮（left/middle/right/wheel-up/wheel-down）：66/67 与
   *   128-131 线值整序吞不产事件；线值 8-11 是 alt 系修饰组合（8=alt+左键
   *   等），位域拆解后照常还原，绝不入吞清单。
   * - 坐标 1 基 → 0 基（types 契约单源 0 基）；wheel 无 release（终端不报，
   *   滚轮以 press 一相到达）；SGR 位域无 meta 位，meta 恒 false。
   * - 非法参数（NaN/坐标越 0 基界）fail-closed 整序吞。
   */
  private decodeSgrMouse(params: string, final: string): void {
    if (final !== 'M' && final !== 'm') return; // SGR 鼠标只有 M/m 终点——余吞
    const fields = params.split(';');
    const cb = Number(fields[0]);
    const cx = Number(fields[1]);
    const cy = Number(fields[2]);
    if (!Number.isInteger(cb) || !Number.isInteger(cx) || !Number.isInteger(cy)) return;
    const col = cx - 1;
    const row = cy - 1;
    if (col < 0 || row < 0) return;
    const low = cb & 3;
    let button: MouseButton;
    if (cb & 64) {
      if (low === 0) button = 'wheel-up';
      else if (low === 1) button = 'wheel-down';
      else return; // 66/67 水平滚轮——v1 收窄面外，整序吞
    } else if (cb & 128) {
      return; // 128-131 扩展按钮 8-11——v1 收窄面外，整序吞
    } else if (low === 0) button = 'left';
    else if (low === 1) button = 'middle';
    else if (low === 2) button = 'right';
    else return; // 低两位 3 = 无按钮（X10 遗迹/1003 any-motion 形）——不可归因，吞
    const phase: MousePhase = final === 'm' ? 'release' : cb & 32 ? 'motion' : 'press';
    this.queue.push({
      kind: 'mouse',
      phase,
      button,
      col,
      row,
      ctrl: (cb & 16) !== 0,
      alt: (cb & 8) !== 0,
      shift: (cb & 4) !== 0,
      meta: false, // SGR 位域无 meta 位——模型面恒 false（types 契约注记）
    });
  }

  /**
   * kitty CSI u 全形派发：
   * `CSI key[:交替键] ; 修饰[:事件型] ; 文本码点 u`
   */
  private dispatchKittyKey(params: string): void {
    const fields = params.split(';');
    const keyParts = (fields[0] ?? '').split(':');
    const keyCode = Number(keyParts[0]);
    // 键号界检（fail-closed，与文本子域同尺）：非整数（如 97.5）/ 负值 / 越
    // 0x10FFFF 的键号整事件吞——kittyKeyName 内 String.fromCodePoint 对
    // [0x20,0x10FFFF] 区间内非整数抛 RangeError，未捕获升格 uncaughtException
    // 杀整进程；0 保留合法（IME 纯文本事件路径 keyCode 0）。
    if (!Number.isInteger(keyCode) || keyCode < 0 || keyCode > 0x10ffff) return;
    // 修饰子域：值 = 1+位域；冒号后缀 = 事件型（1 press 缺省/2 repeat/3 release）
    const modParts = (fields[1] ?? '').split(':');
    const mods = decodeMods(modParts[0]);
    const phase = decodePhase(modParts.length > 1 ? Number(modParts[1]) : 1);
    // 文本子域：冒号分隔码点列表。码点界检（fail-closed）：String.fromCodePoint
    // 对越界/负值/NaN 抛 RangeError——未捕获即杀整进程；Number(' ')===0 静默产
    // NUL。kitty 文本子域结构上只该是 1..0x10FFFF 整数码点，非法子域丢弃
    // （全弃后 keyCode 0 无文本 → 整事件吞——fail-closed；键号子域已前置同尺
    // 整数+界检，键名码点界检自此同尺为事实而非宣称）
    const text = (fields[2] ?? '')
      .split(':')
      .filter((s) => s.length > 0)
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 0x10ffff)
      .map((n) => String.fromCodePoint(n))
      .join('');

    // IME/文本优先裁决：key 0 纯文本事件（终端拿不到键信息 = OS/IME 组装）
    if (keyCode === 0 && text.length > 0) {
      this.dispatchImeText(text);
      return;
    }
    const keyName = this.kittyKeyName(keyCode);
    if (keyName === undefined) {
      // 未知键号：带文本则按提交交付，否则吞
      if (text.length > 0) this.dispatchImeText(text);
      return;
    }
    if (text.length > 0) {
      // 文本字段在场：与键符一致（大小写不敏感）= 普通打字 → text 事件；
      // 不一致 = 死键/组合变换文本 → IME 提交路径
      const plain = text.length === 1 && text.toLowerCase() === keyName.toLowerCase();
      if (plain) {
        this.flushImeOnInterrupt();
        this.queue.push({ kind: 'text', text });
        return;
      }
      this.dispatchImeText(text);
      return;
    }
    // alternate keys 第三子域归一（挖掘 52 轮件 C——>5u 位并 1|4 的消费面）：
    // 推栈带 REPORT_ALTERNATE_KEYS 后 CSI u 首子域呈 key:shifted:base 三段
    // （shifted==key 时第二段空——真实形如 '1103::97'）。非美布局（AZERTY/
    // 俄布局等）ctrl/alt/meta+字母快捷键的键面是本地布局字面、动作册绑定在
    // base 布局——按 base 码点归一才能命中。三闸判据：① 修饰限快捷键族
    // （ctrl/alt/meta 至少其一——shift-only 不走：shift 意图本就在大写位、
    // AZERTY 数字键走 base 反错）；② base 码点整数且在可打印域
    // [0x20,0x10FFFF]（畸形视同缺席诚实回落非吞）；③ kittyKeyName 归一名
    // 须单字符（27 escape 等功能键名回落布局键面）。不中全闸回落 emitKey
    // 布局键面（现状零变）。
    const baseCp = keyParts.length > 2 ? Number(keyParts[2]) : NaN;
    const shortcutMods = mods.ctrl || mods.alt || mods.meta;
    if (shortcutMods && Number.isInteger(baseCp) && baseCp >= 0x20 && baseCp <= 0x10ffff) {
      const baseName = this.kittyKeyName(baseCp);
      if (baseName !== undefined && baseName.length === 1) {
        this.emitKey(baseName, mods, phase);
        return;
      }
    }
    this.emitKey(keyName, mods, phase);
  }

  /** kitty 键号 → 规范键名（功能键表 + 可打印码点直映） */
  private kittyKeyName(keyCode: number): string | undefined {
    if (keyCode === 27) return 'escape';
    if (keyCode === 13) return 'enter';
    if (keyCode === 9) return 'tab';
    if (keyCode === 127) return 'backspace';
    const pua = KITTY_PUA_KEYS[keyCode];
    if (pua) return pua;
    if (keyCode >= 0x20 && keyCode <= 0x10ffff) {
      const ch = String.fromCodePoint(keyCode);
      if (ch >= ' ') return ch; // 可打印（无 shift 修饰原形——kitty 恒小写规范）
    }
    return undefined;
  }

  /**
   * IME 文本事件裁决（组字态机）：
   * - 组字 session 在途：新文本严格扩展挂起预编辑 → 组字中（不落正文，仅供
   *   预编辑渲染）；不扩展 → 冲刷为提交。
   * - 无 session：主流终端 CSI 0 只送单发提交 → **立即交付零延迟**。跟随窗内
   *   再来一发且与前发构成前缀链 → 判流式预编辑终端：回溯开 session（前发已
   *   交付不可撤——流式首块漏判是本设计的已知边界，注释在案），本发转组字中。
   */
  private dispatchImeText(text: string): void {
    if (this.preedit !== null && text.length > this.preedit.length && text.startsWith(this.preedit)) {
      this.preedit = text;
      this.queue.push({ kind: 'ime', text, committed: false });
      return;
    }
    // 无 session：跟随窗内前缀链 → 流式预编辑终端，回溯开 session
    const last = this.lastCsi0;
    if (
      this.preedit === null &&
      last !== null &&
      this.now() - last.at <= IME_FOLLOW_WINDOW_MS &&
      (text.startsWith(last.text) || last.text.startsWith(text)) &&
      text !== last.text
    ) {
      this.preedit = text;
      this.queue.push({ kind: 'ime', text, committed: false });
      this.lastCsi0 = { text, at: this.now() };
      return;
    }
    this.preedit = null;
    this.lastCsi0 = { text, at: this.now() };
    this.queue.push({ kind: 'ime', text, committed: true });
  }

  /**
   * 粘贴体防护帽：超帽强制冲刷并转吸收态（畸形流不锁死键盘）。冲刷后入吸收
   * 态吞残余到真终界 PASTE_END——残余粘贴体按地面态重解会伪造命令行事件。
   */
  private enforcePasteCap(): void {
    if (this.pasteBuf.length > PASTE_CAP) {
      const text = this.pasteBuf;
      this.pasteBuf = '';
      // 悬置尾保留（挖掘 28 轮 [6]）：吸收态出口必需的拼接材料——旧注
      // 「半截终界无意义」恰是错误论据，劈 chunk 的终界后半在下 chunk 到
      // 齐时须靠 tail 拼回才能命中真终界回地面（清尾 = 吸收态吞尽键盘）
      this.mode = 'paste-drain';
      if (text.length > 0) this.queue.push({ kind: 'paste', text });
    }
  }
}
