/**
 * 多行输入编辑模型（Editor 件族核心——纯状态机，零渲染依赖）。
 *
 * 07 §4.1 引擎节件 6（组件与呈现装配件） 多行输入件条款的语义载体：字素光标算术（永不落半字）、
 * 词级删除、undo（上限 100；线性 redo 伴生栈——R25 ⑤）、输入历史（100 帽 + draft 保底）、IME 预编辑
 * 挂起态、垂直移动 sticky 列（显示列制——CJK 双宽对齐）、kill 环 + 粘贴
 * 标记化（R3 批 10j 规范修订后采纳——头注原「粘贴标记机制不采纳」句随修订
 * 勘正：裁 ⓪ 时规范钉「多行粘贴整段入框呈现」，10j 改裁入册）。机制语义
 * 承 pi Editor（裁 ⓪ 从零重写；视觉列按显示宽非码元差）。
 *
 * 坐标系：cursorCol 为 UTF-16 下标（字符串切片高效），但一切移动 / 删除
 * 原语经 visual-lines 件的字素边界函数——结构上保证光标恒在字素边界。
 */
import {
  buildVisualLineMap,
  colAtDisplayColumn,
  findVisualLineAt,
  nextGraphemeBoundary,
  prefixDisplayWidth,
  prevGraphemeBoundary,
  segmentDisplayWidth,
  type VisualSegment,
} from './visual-lines.js';

/**
 * 编辑器内容显示起列（`› ` 提示符宽 2 列——视图 PREFIX_WIDTH 同源单源）：R121 起
 * 兼作 tab 8 列停靠位之本——视觉行映射（buildVisualLineMap startColumn）与光标
 * 列算术（prefixDisplayWidth / segmentDisplayWidth / colAtDisplayColumn）同承此
 * 起列，与 CellGrid.writeText 落格展开账一致（三引擎同律——否则编辑器 foldLine
 * 与主屏折行漂账）。
 */
export const EDITOR_CONTENT_START_COLUMN = 2;
import { findWordBackward, findWordForward } from './word-nav.js';
import { UndoStack } from './undo-stack.js';
import { KillRing } from './kill-ring.js';
import { parsePasteMarker, pasteMarkerText, shouldMarkerize, nextMarkerId } from './paste-marker.js';

/** 编辑器状态（undo 快照单元——可 structuredClone 的纯数据形） */
export interface EditorState {
  lines: string[];
  cursorLine: number;
  cursorCol: number;
  /**
   * 粘贴标记登记表（R3 批 10j——id → 原文）。入 state：undo 快照随行
   * （structuredClone(Map) 合法），恢复即一致视图；序号推导自键集
   * （nextMarkerId——无独立计数器，快照回跳不重号）。
   */
  markers: Map<number, string>;
  /**
   * R64 shell 直达提示符态（07 §4.1 L362 R64 翻档注——终裁 15 取甲，codex
   * is_bash_mode 同构）：true = 行首 `!` 已被吸收为提示符态不入正文（正文
   * `lines` 不含前导 `!`，规范全文经 `getEffectiveText()` 拼回 `!`）。入
   * state 使 undo / redo / R35 切焦分账 / R37 应答窗快照自动携态一致。
   */
  bashMode?: boolean;
}

/**
 * 草稿快照（R37 应答窗草稿快照——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252
 * 批注：开窗快照 {文本, 光标, 暂存图, 粘贴标记登记}）。编辑器态载荷 = 行集 +
 * 光标位 + 粘贴标记登记 + bashMode（EditorState 的只读投影；暂存图归装配层
 * 持有——模型不识图片）；由 snapshotDraft 深拷贝产出、与模型现态脱钩（快照后
 * 继续编辑 / 清登记不改快照），restoreDraft 原样恢复。对标 codex 问题编辑器
 * 独立于主 composer（tui/src/bottom_pane/questions.rs:21-35）——主草稿全程不动；
 * berry 应答车复用主编辑器，以「快照—换稿—恢复」兑现同义。
 */
export interface EditorDraftSnapshot {
  readonly lines: readonly string[];
  readonly cursorLine: number;
  readonly cursorCol: number;
  readonly markers: ReadonlyMap<number, string>;
  readonly bashMode?: boolean;
}

/**
 * 输入历史帽（07 呈现面件 2 语义：输入历史 100 条）。值 = persist
 * INPUT_HISTORY_CAP（persist/input-history.ts）同值镜像（07 §4.1 件 2 B1
 * 定值）——两侧各持常量注释互指，值动两处同笔（DAG 两侧互无边使 import
 * 单源不可达；persist 侧注已指向本位，本注补齐反向闭合）
 */
export const HISTORY_LIMIT = 100;

/** undo 上限（码面定值——与历史帽同值，规范只钉「有上限」） */
export const UNDO_LIMIT = 100;

/** 文本规范化：CRLF / CR → LF（粘贴与程序设值共用路） */
function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * 粘贴专用消毒（R57 ①——07 §4.1 L211 R57 批注；对标 codex history_cell/
 * messages.rs:41-60 sanitize_user_text）：先 CRLF／CR → LF 归一，再剥 ESC 起始的
 * CSI 整段（`ESC [` … 终字节 @–~）与除 LF／TAB 外的控制字；OSC 等非 CSI 的 ESC
 * 序列只剥 ESC 本身（suffix 不以 `[` 起头——其余字节按普通控制字规则处置）。
 * TAB 原样保留（呈现层「TAB 展开 2 列」律维持——消毒不展开）。消毒归编辑器入口
 * insertPaste（含标记化分支的登记原文），非解码面（L209 射程注）。
 */
export function sanitizePastedText(text: string): string {
  let out = '';
  let i = 0;
  const s = normalizeText(text);
  const n = s.length;
  while (i < n) {
    const ch = s[i]!;
    const code = s.charCodeAt(i);
    if (ch === '\x1b') {
      if (s[i + 1] === '[') {
        // CSI 整段：吞到终字节（0x40 '@' .. 0x7e '~'）；畸形无终字节——吞到末尾（坏输入宁丢不错）
        let j = i + 2;
        while (j < n && !(s.charCodeAt(j)! >= 0x40 && s.charCodeAt(j)! <= 0x7e)) j += 1;
        i = j + 1;
        continue;
      }
      // 非 CSI 的 ESC（OSC / SS3 等）：只剥 ESC 本身
      i += 1;
      continue;
    }
    // 除 LF / TAB 外的 C0 控制字与 DEL / C1 控制字（0x7f–0x9f）剥除
    if ((code < 0x20 && code !== 0x0a && code !== 0x09) || (code >= 0x7f && code <= 0x9f)) {
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** 文本高亮区间（UTF-16 偏移 `[start, end)`——R56 ① 回搜命中反显单源数据形） */
export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/**
 * 大小写不敏感全命中区间计算（R56 ①——07 §4.1 L276；对标 codex
 * history_search.rs:446-472 case_insensitive_match_ranges）：返回 text 内
 * 不重叠的 `[start, end)` 升序列表。快路在 `toLowerCase()` 等长时直扫；
 * 变长折返字符（如土耳其文 İ）走逐码点偏移表保原串 UTF-16 坐标精确。
 */
function findCaseInsensitiveRanges(text: string, query: string): TextRange[] {
  if (query === '' || text === '') return [];
  const needle = query.toLowerCase();
  if (needle === '') return [];
  const lower = text.toLowerCase();
  const ranges: TextRange[] = [];
  if (lower.length === text.length) {
    let from = 0;
    while (from <= lower.length - needle.length) {
      const idx = lower.indexOf(needle, from);
      if (idx === -1) break;
      ranges.push({ start: idx, end: idx + needle.length });
      from = idx + needle.length;
    }
    return ranges;
  }
  const mapOrigStart: number[] = [];
  const mapOrigEnd: number[] = [];
  let folded = '';
  let offset = 0;
  for (const ch of text) {
    const end = offset + ch.length;
    const low = ch.toLowerCase();
    for (let k = 0; k < low.length; k += 1) {
      mapOrigStart.push(offset);
      mapOrigEnd.push(end);
    }
    folded += low;
    offset = end;
  }
  let from = 0;
  while (from <= folded.length - needle.length) {
    const idx = folded.indexOf(needle, from);
    if (idx === -1) break;
    const start = mapOrigStart[idx]!;
    const end = mapOrigEnd[idx + needle.length - 1]!;
    if (start < end) ranges.push({ start, end });
    from = idx + needle.length;
  }
  return ranges;
}

/**
 * 引用块续写预处理（R57 ②——07 §4.1 L211 R57 批注；对标 codex paste_input.rs:
 * 241-254）：光标前段行首以 `> ` 起头 ∧ 粘贴含换行 → 剥单个尾随 LF（剥后空则保
 * 原串）、LF → `\n> `；调用方插入（含超阈标记化分支）后于光标尾再补两换行 `\n\n`。
 * 不满足续写条件返 null。缺省开、不设设置项；调用方另判「非 `!` 稿」。
 */
export function continueBlockquotePaste(lineBeforeCursor: string, pasted: string): string | null {
  if (!lineBeforeCursor.startsWith('> ') || !pasted.includes('\n')) return null;
  const stripped = pasted.endsWith('\n') && pasted.length > 1 ? pasted.slice(0, -1) : pasted;
  return stripped.replace(/\n/g, '\n> ');
}

/**
 * 编辑模型：状态自持、变更方法驱动；onChange 通知（渲染侧组装请求重绘）。
 */
export class EditorModel {
  private state: EditorState = { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() };
  private readonly undoStack = new UndoStack<EditorState>(UNDO_LIMIT);
  /** kill 环（R3 批 10j——三 kill 原语被删段压环 + yank/yankPop 消费面） */
  private readonly ring = new KillRing();
  /** undo 合并判据（fish 式）：连续词字符插入合并一单元；空白段、词接空白后各独立成步 */
  private lastAction: 'type-word' | 'type-whitespace' | null = null;
  private readonly history: string[] = [];
  private historyIndex = -1; // -1 = 不在浏览态
  /**
   * 上次召回的历史条目文本（R55 导航闸——07 §4.1 L211 翻档注，codex
   * chat_composer_history.rs:394-412 last_history_text）：navigateHistory 与
   * applySearchPreview 写入，任何编辑动作 / 退出浏览清零。非空稿仅当光标在
   * 全文首／末且文本 === 本值才放行 ↑／↓ 历史翻阅。
   */
  private lastRecalledText: string | null = null;
  /** 垂直移动 sticky 列（显示列——非垂直移动清空） */
  private preferredVisualCol: number | null = null;
  /** IME 预编辑挂起段（null = 无组字；渲染呈现、不并入正文） */
  private preedit: string | null = null;
  /** 布局宽（视图渲染时回写——垂直导航的折行依据，与渲染同宽） */
  private layoutWidth = 80;
  /**
   * R64 bashMode 吸收开关（缺省开——主 composer 启用；应答窗 input-ask 与副屏
   * 搜索 / 导出底铬编辑器关闭，防把普通 `!` 文本吸收进 shell 提示符态）
   */
  private bashModeEnabled = true;
  /**
   * visualLines memo 缓存（null = 失效）。失效锚 = notify() 单点：state 并非
   * 整体不可变替换（单段插入 / 行内删除等大量走行内原地改），逐 mutate 位
   * 加脏标易漏；而一切行集变更路（插入 / 删除 / 换行 / 设值 / 提交 / undo /
   * 历史翻阅……）必经 notify() 收尾——onChange 通知契约即缓存失效契约（新增
   * 变更路不 notify 本就违背前者，缓存随之同漏同修）。布局宽另设比对键
   * （setLayoutWidth 回写——宽变即失效）。缓存存 VisualSegment[] 引用：
   * 消费面（视图渲染 / 模型导航）皆只读，禁原地改写。
   */
  private visualLinesCache: VisualSegment[] | null = null;
  /** memo 缓存生效时的布局宽（-1 = 无缓存史——与 setLayoutWidth 下钳 1 的值域不交） */
  private visualLinesCacheWidth = -1;

  /** 变更通知（订阅面——由持有方装配） */
  onChange: ((text: string) => void) | null = null;

  /**
   * 整替世代（07 篇 L211 R69 七勘②／八勘③／九勘③／十勘——稿整替即清夹高账的清账信号）：
   * 草稿被整体替换的离散事件计数——计 `setText` 与**快照恢复类**（undo／redo 快照
   * 恢复、草稿快照恢复 `restoreDraft`——切焦与应答窗关闭两路；码面三处直接还原状态
   * 快照、不经 setText，故须各自递增）；增量路（逐字插入、粘贴、删改键）不计数，
   * 提交清稿（清空非换稿）/ 历史翻阅召回 / 回搜预览与取消还原（另有键路、稿面可逆）
   * 亦不计（十勘）。编排层（TuiBackend.renderFixed）见世代变即清夹高迟滞账、按新稿
   * 与新余量重算——迟滞只在预算的连续帧间生效，稿变换不是预算抖动（否则 20 行稿
   * 夹 9、余量回 10 后整替 15 行稿仍显 9；应答窗内长答稿夹态、关窗恢复长主稿后
   * 迟滞按答稿夹高少显 1 行同形）。
   */
  private replaceGeneration = 0;

  /* ---------------- 查询面 ---------------- */

  /**
   * 整替世代读面（R69 七勘②——编排层 renderFixed 每帧比对：变即清夹高账）。
   * 单调递增、初值 0；不随 undo／redo 回卷（世代只问「是否发生过整替」）。
   */
  getReplaceGeneration(): number {
    return this.replaceGeneration;
  }

  getText(): string {
    return this.state.lines.join('\n');
  }

  /** R64 是否处于 bashMode 提示符态 */
  isBashMode(): boolean {
    return this.state.bashMode === true;
  }

  /** R64 bashMode 吸收开关查询 */
  isBashModeEnabled(): boolean {
    return this.bashModeEnabled;
  }

  /** R64 bashMode 吸收开关设置（input-ask 期间与副屏底铬编辑器置 false） */
  setBashModeEnabled(on: boolean): void {
    this.bashModeEnabled = on;
  }

  /** R64 规范全文（bashMode 时前置被吸收的 `!`，否则等同 getText——codex current_text 同义） */
  getEffectiveText(): string {
    return this.isBashMode() ? `!${this.getText()}` : this.getText();
  }

  /** R64 规范展开全文（bashMode 时前置 `!` + 标记行展开——提交 / 外编播种单源） */
  getEffectiveExpandedText(): string {
    return this.isBashMode() ? `!${this.getExpandedText()}` : this.getExpandedText();
  }

  /**
   * R64 主动进入 bashMode（vim normal 空稿 `!` 分支消费位——codex chat_composer.rs:
   * 3680-3697；本批留接缝，vim 路随 R162 后置）
   */
  enterBashMode(): void {
    if (!this.bashModeEnabled || this.isBashMode()) return;
    this.exitHistoryBrowsing();
    this.pushUndo();
    this.lastAction = null;
    this.state.bashMode = true;
    this.notify();
  }

  /** R64 主动退出 bashMode（bash 态空稿 Esc 退出腿消费——codex chat_composer.rs:3664-3671） */
  exitBashMode(): void {
    if (!this.isBashMode()) return;
    this.exitHistoryBrowsing();
    this.pushUndo();
    this.lastAction = null;
    this.state.bashMode = undefined;
    this.notify();
  }

  /**
   * R64 前缀 `!` 吸收（codex chat_composer.rs:4020-4027 sync_bash_mode_from_text）：
   * bashModeEnabled 且尚未在 bashMode 且首行以 `!` 起头 → 剥首字符 `!`、调整行 0
   * 光标列、置 `state.bashMode = true`；`\!` 以 `\` 起头不命中（反斜杠不剥——
   * 与 L252 R37 同律）；前导空白后的 `!` 同不命中（R18 逃逸律）。
   */
  private syncBashModeFromText(): void {
    if (!this.bashModeEnabled || this.isBashMode()) return;
    const first = this.state.lines[0] ?? '';
    if (!first.startsWith('!')) return;
    this.state.lines[0] = first.slice(1);
    if (this.state.cursorLine === 0 && this.state.cursorCol > 0) {
      this.setCursorCol(this.state.cursorCol - 1);
    }
    this.state.bashMode = true;
  }

  /**
   * 展开投影（只读——不动状态）：标记行展开回登记原文、无登记防御保留
   * 原行、普通行原样。程序面出稿用（外编播种等——getText 不展开，标记态
   * 出框会把 `[paste #N +L lines]` 占位串当正文送出且读回清登记后原文
   * 不可恢复；submit 展开同段单源于此——挖掘 32 轮）。
   */
  getExpandedText(): string {
    return this.state.lines
      .map((line) => {
        const parsed = parsePasteMarker(line);
        if (parsed === null) return line;
        return this.state.markers.get(parsed.id) ?? line;
      })
      .join('\n');
  }

  getLines(): string[] {
    return [...this.state.lines];
  }

  getCursor(): { line: number; col: number } {
    return { line: this.state.cursorLine, col: this.state.cursorCol };
  }

  /** IME 预编辑挂起段（渲染面消费） */
  get pendingPreedit(): string | null {
    return this.preedit;
  }

  /** kill 环观测面（组件层 yank/yankPop 键消费位——R3 批 10j） */
  get killRing(): KillRing {
    return this.ring;
  }

  /**
   * 视觉行映射（视图渲染与视口滚动共用——与模型内部导航同宽同源）。
   * memo 化（渲染热路径）：视图 measure / render 每帧双取 + 模型内部
   * 移动族（moveUp / moveDown / 翻页）/ 翻阅判连击只建一次——失效键 =
   * notify()（行集变更单点，见缓存字段注）+ 布局宽比对（见 setLayoutWidth）。
   */
  visualLines(): VisualSegment[] {
    // 命中：缓存在场且布局宽未变（行集若变，notify() 已先行置空缓存）
    if (this.visualLinesCache !== null && this.visualLinesCacheWidth === this.layoutWidth) {
      return this.visualLinesCache;
    }
    // R121：承 `› ` 前缀起列——tab 停靠位与落格展开账同基
    const map = buildVisualLineMap(this.state.lines, this.layoutWidth, {
      startColumn: EDITOR_CONTENT_START_COLUMN,
    });
    this.visualLinesCache = map;
    this.visualLinesCacheWidth = this.layoutWidth;
    return map;
  }

  /** 光标所在视觉行下标 */
  currentVisualLine(map: VisualSegment[]): number {
    return findVisualLineAt(map, this.state.cursorLine, this.state.cursorCol);
  }

  /** 光标的视觉列（显示列——含预编辑宽：组字期光标在预编辑段尾） */
  cursorDisplayColumn(): number {
    const line = this.state.lines[this.state.cursorLine] ?? '';
    let cols = prefixDisplayWidth(line, this.state.cursorCol, EDITOR_CONTENT_START_COLUMN);
    if (this.preedit !== null) {
      // 预编辑段自光标显示列续算（R121 行 aware——预编辑文本无 tab，宽度即字素宽和）
      cols += prefixDisplayWidth(this.preedit, this.preedit.length, EDITOR_CONTENT_START_COLUMN + cols);
    }
    return cols;
  }

  /** 布局宽回写（视图渲染时——垂直导航用，须与渲染宽一致） */
  setLayoutWidth(width: number): void {
    this.layoutWidth = Math.max(1, width);
  }

  /* ---------------- 设值与提交 ---------------- */

  /** 整体设值（程序面：清历史浏览 + undo 快照 + 光标归尾；R64 `!` 起头稿同吸收） */
  setText(text: string): void {
    this.exitHistoryBrowsing();
    const normalized = normalizeText(text);
    // R64：整稿导入同吸收（codex imported_text_for_textarea——`!` 起头即进 bashMode、
    // 否则退态）；快照判据取规范全文（吸收前后 lines 不含 `!`——按有效文本比对）
    if (this.getEffectiveText() !== normalized) this.pushUndo();
    this.state = {
      lines: normalized.split('\n'),
      cursorLine: 0,
      cursorCol: 0,
      markers: new Map(),
      bashMode: undefined,
    };
    this.syncBashModeFromText();
    const last = this.state.lines[this.state.lines.length - 1] ?? '';
    this.state.cursorLine = this.state.lines.length - 1;
    this.state.cursorCol = last.length;
    this.lastAction = null;
    // 整替世代递增（R69 七勘②——整替即清夹高账；同稿重设亦计：setText 语义即「整体设值」）
    this.replaceGeneration += 1;
    this.notify();
  }

  /**
   * 提交：标记行展开回正文（R3——`[paste #N +L lines]` 换登记原文）后取
   * trim 全文、全清（状态 / undo / 历史浏览 / 预编辑 / bashMode）返回。
   * R64：bashMode 稿前置被吸收的 `!`（规范全文——下游 shell 直达判据零改）。
   * 历史入册归调用方（组件层 onSubmit 消费方决定）。登记表查不到的标记行保留原样
   * （防御位——正常流标记恒有登记）。
   */
  submit(): string {
    const expanded = this.getEffectiveExpandedText(); // 标记展开单源（见 getExpandedText 注）+ R64 规范全文
    this.state = { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() };
    this.undoStack.clear();
    this.lastAction = null;
    this.preedit = null;
    this.preferredVisualCol = null;
    this.exitHistoryBrowsing();
    this.notify();
    return expanded.trim();
  }

  /**
   * 草稿快照读取（R35 切焦草稿分账——2026-12-02 TUI 对标 Codex 批 07 §4.1 L253
   * 批注；TuiBackend 按会话存账的读面）：返回**真实草稿**状态的深拷贝——历史
   * 浏览态（R55 导航闸下仅空稿可入浏览）底稿恒为空态；常态回搜（ctrl+r 预览）
   * 读 search.draft，不读被预览占用的行集；粘贴标记登记与光标位随行。只读不动状态。
   */
  captureDraft(): EditorState {
    if (this.historyIndex > -1) {
      return { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() };
    }
    const source = this.search !== null ? this.search.draft : this.state;
    return structuredClone(source);
  }

  /**
   * 草稿快照（R37——应答窗开窗位调用）：同 captureDraft（并入后合流——应答车道
   * 与切焦车道同读**真实草稿**：浏览 / 回搜态下开窗不丢底稿）；markers 为独立
   * Map 副本，与模型现态脱钩。零副作用：不动状态、不入 undo、不通知。
   */
  snapshotDraft(): EditorDraftSnapshot {
    return this.captureDraft();
  }

  /**
   * 草稿快照还原（R35——切到已有账的会话时整替编辑器状态；R37——应答完 /
   * 队列空退役位同用）：行集 / 光标 / 粘贴登记一并落位；历史浏览与回搜态连清；
   * **undo / redo 两栈同清**——线性 undo 栈是编辑器单例非按会话分账，不清即他
   * 会话内 undo 可召回旧焦稿（跨会话误发面）；应答车道同理——应答车窗内的编辑
   * 链属应答车道（半截不应经 undo 回潮到恢复后的主稿），清后恢复稿是新基线。
   * 入参 undefined = 清稿（空状态）。onChange 照发（宿主对账链随帧——TuiBackend
   * 换稿期置守卫位让帧式对账让位）。入参型取只读快照形（R37 的
   * EditorDraftSnapshot）——R35 的 captureDraft 产物（EditorState）与 R37 的
   * snapshotDraft 产物皆可回填。
   * 整替世代递增（R69 十勘——草稿快照恢复属整替：切焦与应答窗关闭两路同样整体
   * 换稿，与 undo／redo 快照恢复同律；有稿恢复与 undefined 清稿同计——同为整体换态）。
   */
  restoreDraft(snapshot: EditorDraftSnapshot | undefined): void {
    this.exitHistoryBrowsing();
    // structuredClone 运行时产出独立可变深拷贝（静态型随入参——断言归 EditorState）
    this.state =
      snapshot === undefined
        ? { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() }
        : (structuredClone(snapshot) as EditorState);
    this.undoStack.clear();
    this.lastAction = null;
    this.preedit = null; // IME 预编辑不跨会话携带
    this.preferredVisualCol = null;
    this.replaceGeneration += 1;
    this.notify();
  }

  /* ---------------- 插入路（text 游程 / IME 提交 / 粘贴共用） ---------------- */

  /**
   * 光标处插入文本（可多行——拆行落位、光标落插入段尾）。
   * undo 合并：连续非空白段合并一单元（打字游程）、空白段独立成步。
   * 光标在标记行 → 先过防劈守卫（R3——防插入劈开/拼接标记文本）。
   * 守卫/undo 共位（3ac74f4 insertPaste 形随迁）：pushUndo 先拍照——守卫改
   * 的行集（前置/后置空行、标记就地展开）随本步可撤，undo 不残留守卫空行。
   */
  insertText(text: string): void {
    if (text === '') return;
    this.exitHistoryBrowsing();
    const isWhitespace = text.trim().length === 0;
    // 快照先于守卫（守卫 splice/展开改行集须随本步可撤）。合并步虽无新快照
    // 亦安全：游程首步的快照早于游程内一切守卫改行（含游程内手敲出与在册
    // 登记同形标记文本的 exotic 可达位）——undo 连游程带守卫改行一并回。
    if (isWhitespace || this.lastAction !== 'type-word') this.pushUndo();
    this.guardMarkerInsert();
    this.lastAction = isWhitespace ? 'type-whitespace' : 'type-word';
    const normalized = normalizeText(text);
    // R64（二轮甲 B1 勘正——对标 codex chat_composer.rs:3993 prefix_insertion_revision）：
    // 仅当本次插入发生在文首 `(0, 0)` 且插入串自身以 `!` 起头时才吸收进 bashMode，
    // 避免 seedDraft / 回填 / 删空格露出的既有字面 `!` 草稿在非文首续敲时被倒吸进 shell 态
    const insertsShellPrefix = this.state.cursorLine === 0 && this.state.cursorCol === 0 && normalized.startsWith('!');
    this.insertTextRaw(normalized);
    if (insertsShellPrefix) this.syncBashModeFromText();
    this.notify();
  }

  /**
   * 粘贴分阈（R3 批 10j；阈值 R18 翻档改双判据——2026-12-02）：超阈大段走
   * **粘贴标记原子段**——标记恒独占行（光标处劈行落位，行首/行尾免相邻换行）、
   * 原文入登记表、undo 单步；阈内小粘贴整段入框（原语义）。阈判定单源
   * shouldMarkerize（行数 > 20 **或** 码点数 > 1000——长单行粘贴亦折叠）。
   * 提交时展开回正文（见 submit）。光标在标记行上 → 先过粘贴守卫防劈
   * （guardPasteMarkerLine——两支路共用位，直插会劈开 / 拼接标记文本致登记
   * 原文失配丢失）。
   *
   * R57 粘贴整合两步（07 §4.1 L211 R57 批注；codex paste_input.rs:214-284 同序）：
   * ① 入口消毒 sanitizePastedText（剥 CSI 整段与除 LF／TAB 外控制字——归编辑器
   *    入口非解码面，标记化分支的登记原文同经消毒）；
   * ② 引用块续写 continueBlockquotePaste（当前行 `> ` 起头 ∧ 非 `!` 稿 ∧ 含换行：
   *    LF → `\n> `、尾补两换行）——在阈值判定**前**预处理（R18 双判据不变，超阈
   *    占位／登记原文同样保留引用前缀）。
   */
  insertPaste(text: string): void {
    if (text === '') return;
    // R57 ①：粘贴专用消毒（含标记化分支的登记原文）；全控制字剥空时零动作不入 undo
    const sanitized = sanitizePastedText(text);
    if (sanitized === '') return;
    this.exitHistoryBrowsing();
    this.pushUndo(); // 粘贴原子一步（标记化 / 整段同律——守卫改行集随本步可撤）
    this.lastAction = null;
    this.guardPasteMarkerLine(); // 标记行防劈守卫（两支路共用位——R3 标记恒独占行）
    // R57 ②：引用块续写（阈值判定前预处理——codex paste_input.rs:241-276）：
    // 光标前行段以 `> ` 起头 ∧ 非 `!` 稿 ∧ 含换行 → 剥单尾 LF + LF→`\n> `；
    // 插入（整段或标记）后再补两换行 `\n\n`（超阈标记行数按续写体计、不虚加尾空行）
    const lineBeforeCursor = (this.state.lines[this.state.cursorLine] ?? '').slice(0, this.state.cursorCol);
    const isBangDraft = this.isBashMode() || this.getText().startsWith('!');
    const quoted = !isBangDraft ? continueBlockquotePaste(lineBeforeCursor, sanitized) : null;
    const prepared = quoted ?? sanitized;
    if (!shouldMarkerize(prepared)) {
      // R64（二轮甲 B1 勘正——对标 codex paste_input.rs:36-45 target.start() == 0 && text.starts_with('!')）：
      // 仅在文首 `(0, 0)` 且粘贴串自身以 `!` 起头（非引用续写）时吸收进 bashMode
      const insertsShellPrefix =
        quoted === null && this.state.cursorLine === 0 && this.state.cursorCol === 0 && prepared.startsWith('!');
      this.insertTextRaw(quoted !== null ? `${prepared}\n\n` : prepared);
      if (insertsShellPrefix) this.syncBashModeFromText();
      this.notify();
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    const atStart = this.state.cursorCol === 0;
    const atEnd = this.state.cursorCol >= line.length;
    // R57 ② 超阈引用块粘贴：标记行须独占行（!atStart 时已脱离原行 `> ` 前缀），
    // 故登记原文首行亦携 `> ` 前缀；若原行恰为 `> ` 且光标在行尾则直接替换该行免留悬空空引用
    const stored = quoted !== null && !atStart ? `> ${prepared}` : prepared;
    const id = nextMarkerId(this.state.markers);
    this.state.markers.set(id, stored);
    const marker = pasteMarkerText(id, stored.split('\n').length);
    if (quoted !== null && line === '> ' && atEnd) {
      this.state.lines[this.state.cursorLine] = marker;
      this.setCursorCol(marker.length);
      this.insertTextRaw('\n\n');
    } else {
      // 劈行独占：前后换行按光标位省一侧（行首免前导 / 行尾免尾随——不留空行残骸）
      this.insertTextRaw(`${atStart ? '' : '\n'}${marker}${atEnd ? '' : '\n'}`);
      if (quoted !== null) this.insertTextRaw('\n\n');
    }
    this.notify();
  }

  /** 原子插入（无 undo 编排——内部路） */
  private insertTextRaw(text: string): void {
    const inserted = text.split('\n');
    const current = this.state.lines[this.state.cursorLine] ?? '';
    const before = current.slice(0, this.state.cursorCol);
    const after = current.slice(this.state.cursorCol);
    if (inserted.length === 1) {
      this.state.lines[this.state.cursorLine] = before + inserted[0] + after;
      this.setCursorCol(this.state.cursorCol + inserted[0]!.length);
    } else {
      this.state.lines = [
        ...this.state.lines.slice(0, this.state.cursorLine),
        before + inserted[0]!,
        ...inserted.slice(1, -1),
        inserted[inserted.length - 1]! + after,
        ...this.state.lines.slice(this.state.cursorLine + 1),
      ];
      this.state.cursorLine += inserted.length - 1;
      this.setCursorCol(inserted[inserted.length - 1]!.length);
    }
  }

  /**
   * 图片占位行原子入稿（R67——稿面 `[图片 #N]` 独占占位行；宿主 insertImagePlaceholder
   * 消费位）：与 insertPaste 标记支路同款省侧劈行形（行首免前导 / 行尾免尾随
   * 换行——不留空行残骸），不经 R57 引用块续写（防 `> ` 行贴图把占位行染成
   * `> [图片 #N]` 破独占形）；粘贴标记行防劈守卫复用；undo 单步；插入后按
   * renumber 回调就地重编（1 起连续），单次 notify 使对账链读到终态文本。
   */
  insertImagePlaceholderLine(text: string, renumber?: (lines: readonly string[]) => readonly string[] | null): boolean {
    if (text === '') return false;
    this.exitHistoryBrowsing();
    this.pushUndo(); // 原子一步（占位入稿 + 重编随本步可撤）
    this.lastAction = null;
    this.guardPasteMarkerLine(); // 标记行防劈守卫（insertPaste 同款——R3 标记恒独占行）
    this.insertTextRaw(text);
    if (renumber !== undefined) this.applyRenumberedLines(renumber(this.state.lines));
    this.notify();
    return true;
  }

  /**
   * 占位行就地重编（R67——宿主在 onChange 差分弹图后对全稿 `[图片 #N]` 行 1 起连续
   * 重标）：不入 undo（重编是删除步的对账尾、非独立编辑事务——undo 回删除前快照本就
   * 连续）、不发 notify（调用方已在 onChange 帧内——零递归重入、同帧 touchFixed）；
   * 视觉行缓存同步失效，光标列按新行长字素校准。返回是否发生重写。
   */
  renumberImagePlaceholderLines(renumber: (lines: readonly string[]) => readonly string[] | null): boolean {
    const next = renumber(this.state.lines);
    if (next === null) return false;
    this.applyRenumberedLines(next);
    this.visualLinesCache = null;
    return true;
  }

  /** 重编行集落位（两入口共用——行数不变契约由 renumber 回调保证） */
  private applyRenumberedLines(renumbered: readonly string[] | null): void {
    if (renumbered === null) return;
    this.state.lines = [...renumbered];
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol > line.length) {
      this.setCursorCol(this.calibrateColToGrapheme(line, this.state.cursorCol));
    }
  }

  /**
   * 整 token 代换（补全弹层唯一写路径）：指定行 [start,end) 段整段替换、
   * 光标落代换尾。独立 undo 步（不与前后输入合并）、退出历史浏览、清预编辑
   * 与水平粘滞链。
   */
  replaceToken(line: number, start: number, end: number, replacement: string): void {
    // 标记行不承接 token 代换（弹层在标记行不应激活——代换坐标会劈开标记；防御位）
    if (this.markerIdAt(line) !== null) return;
    this.exitHistoryBrowsing();
    this.pushUndo();
    this.preedit = null;
    this.preferredVisualCol = null;
    this.lastAction = null;
    const text = this.state.lines[line] ?? '';
    this.state.lines[line] = text.slice(0, start) + replacement + text.slice(end);
    this.state.cursorLine = line;
    this.state.cursorCol = start + replacement.length;
    this.notify();
  }

  /* ---------------- 粘贴标记原子段（R3 批 10j） ---------------- */

  /** 行是活标记行判（parse 命中 + 登记表命中——手敲同形文本不获原子性） */
  private markerIdAt(lineNo: number): number | null {
    const parsed = parsePasteMarker(this.state.lines[lineNo] ?? '');
    if (parsed === null) return null;
    return this.state.markers.has(parsed.id) ? parsed.id : null;
  }

  /** 光标行/指定行是活标记行判（视图 dim 呈现 + 测试观测面） */
  isPasteMarkerLine(lineNo: number): boolean {
    return this.markerIdAt(lineNo) !== null;
  }

  /** 删除整标记行（登记注销 + 行删除，undo 单步；光标落删除位新行首或前行尾） */
  private deleteMarkerLine(lineNo: number): void {
    const id = this.markerIdAt(lineNo);
    if (id === null) return;
    this.exitHistoryBrowsing(); // 浏览态兜底（draft 恢复形可携标记行）
    this.pushUndo();
    this.state.markers.delete(id);
    this.state.lines.splice(lineNo, 1);
    if (this.state.lines.length === 0) this.state.lines = [''];
    const next = Math.min(lineNo, this.state.lines.length - 1);
    this.state.cursorLine = next;
    const target = this.state.lines[next] ?? '';
    // 删的是末行 → 新末行（前行）行尾；否则删除位新行（原后继行）行首
    this.setCursorCol(next === lineNo ? 0 : target.length);
    this.notify();
  }

  /**
   * 插入位在标记行的防劈守卫（R3——标记恒独占行）：
   * 光标在标记**内部** → 就地展开（登记原文整行替换标记文本、光标落原文
   * 首行首——标记文本是渲染替身非用户内容，整行随标记消亡）；行首 → 前置
   * 空行（文本落新行、原行后移）；行尾 → 后置空行（光标落新行首）。
   */
  private guardMarkerInsert(): void {
    const lineNo = this.state.cursorLine;
    if (this.markerIdAt(lineNo) === null) return;
    const line = this.state.lines[lineNo] ?? '';
    if (this.state.cursorCol > 0 && this.state.cursorCol < line.length) {
      this.expandMarkerIfInside();
      return;
    }
    if (this.state.cursorCol === 0) {
      this.state.lines.splice(lineNo, 0, '');
      return; // cursorLine 已指向新空行
    }
    this.state.lines.splice(lineNo + 1, 0, '');
    this.state.cursorLine = lineNo + 1;
    this.setCursorCol(0);
  }

  /**
   * 标记内编辑 = 就地展开（登记原文整行替换标记文本、光标落原文首行首）。
   * insertText 路 undo 快照在展开前（守卫/undo 共位——展开改的行集随本步
   * 可撤，undo 撤输入字并回标记形、登记随快照恢复）；yank 路无快照（yank
   * 本不入 undo——守卫改行集随上一步快照兜底，undo 跳回该步即回标记形）。
   */
  private expandMarkerIfInside(): void {
    const lineNo = this.state.cursorLine;
    if (this.markerIdAt(lineNo) === null) return;
    const line = this.state.lines[lineNo] ?? '';
    // 只在光标落标记内部（0 < col < 行长）才展开——行首/行尾插入不劈标记
    if (this.state.cursorCol === 0 || this.state.cursorCol >= line.length) return;
    const id = this.markerIdAt(lineNo)!;
    const original = this.state.markers.get(id) ?? '';
    this.state.markers.delete(id);
    const parts = original.split('\n');
    this.state.lines = [...this.state.lines.slice(0, lineNo), ...parts, ...this.state.lines.slice(lineNo + 1)];
    this.state.cursorLine = lineNo;
    this.setCursorCol(0);
  }

  /**
   * 粘贴路的标记行防劈守卫（R3——标记恒独占行；insertPaste 两支路共用位）。
   * 光标在标记行上时 insertTextRaw 直插会劈开（标记内部）或拼接（行首 / 行尾
   * ——粘贴段并入标记行）标记文本——parsePasteMarker 严格形不再命中、
   * submit 取不回登记原文（大段粘贴静默丢失）。守卫式循 addNewLine 的
   * 标记原子律而非 insertText 的就地展开：
   * ① 粘贴是整段入框 / 整段标记化的大块操作——展开会把既有折叠原文整段
   *    炸进输入框（尤其自身走标记化的大段粘贴：为落一行新标记先炸开另一
   *    标记的原文，自悖「大段不撑爆框面」初衷）；原子落位保全标记、框面
   *    恒紧凑；
   * ② 标记文本是渲染替身非用户内容——「标记内部」位是 sticky 列 /
   *    jumpToChar 的落位副产物，无内容落位语义，落标记后新行即合位；
   * ③ 行首 / 行尾位劈点本在标记外——与 guardMarkerInsert 同形（前置 /
   *    后置空行、粘贴段落新行），粘贴落在光标位一侧（合光标位语义）。
   */
  private guardPasteMarkerLine(): void {
    const lineNo = this.state.cursorLine;
    if (this.markerIdAt(lineNo) === null) return;
    const line = this.state.lines[lineNo] ?? '';
    if (this.state.cursorCol > 0 && this.state.cursorCol < line.length) {
      // 标记内部：行后插空行、光标落新行首——粘贴段（含新标记）落标记后
      this.state.lines.splice(lineNo + 1, 0, '');
      this.state.cursorLine = lineNo + 1;
      this.setCursorCol(0);
      return;
    }
    // 行首 / 行尾：劈点在标记外——守卫同形（前置 / 后置空行、光标落新行）
    this.guardMarkerInsert();
  }

  /* ---------------- 删除族（字素算术 + 行合并） ---------------- */

  /** 退格：删光标前一字素；行首与前行合并（换行删除语义）；标记行（自身或合并邻行）= 删整标记行 */
  backspace(): void {
    this.lastAction = null;
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol > 0) {
      this.pushUndo();
      const boundary = prevGraphemeBoundary(line, this.state.cursorCol);
      this.state.lines[this.state.cursorLine] = line.slice(0, boundary) + line.slice(this.state.cursorCol);
      this.setCursorCol(boundary);
    } else if (this.state.cursorLine > 0) {
      // 合并前行是标记行 → 删整标记行（R3——合并支无条件拼接会把标记并成
      // '前文[paste #N +L lines]' 毁严格形、submit 取不回登记原文；与本
      // 原语「标记行上删除 = 删整标记行」律同构，undo 单步/光标钳位随
      // deleteMarkerLine 编舞）
      if (this.markerIdAt(this.state.cursorLine - 1) !== null) {
        this.deleteMarkerLine(this.state.cursorLine - 1);
        return;
      }
      this.pushUndo();
      const prev = this.state.lines[this.state.cursorLine - 1] ?? '';
      this.state.lines[this.state.cursorLine - 1] = prev + line;
      this.state.lines.splice(this.state.cursorLine, 1);
      this.state.cursorLine--;
      this.setCursorCol(prev.length);
    } else if (this.isBashMode()) {
      // R64：bashMode 下行首 `(0, 0)` 退格退出 bashMode（codex chat_composer.rs:3936-3950）
      this.pushUndo();
      this.state.bashMode = undefined;
    } else {
      return; // 空框行首——无操作（不空通知）
    }
    this.exitHistoryBrowsing();
    this.notify();
  }

  /** 前删：删光标处一字素；行尾与下一行合并；标记行（自身或合并邻行）= 删整标记行 */
  deleteForward(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol < line.length) {
      this.pushUndo();
      const boundary = nextGraphemeBoundary(line, this.state.cursorCol);
      this.state.lines[this.state.cursorLine] = line.slice(0, this.state.cursorCol) + line.slice(boundary);
    } else if (this.state.cursorLine < this.state.lines.length - 1) {
      // 合并次行是标记行 → 删整标记行（R3 同律——拼接毁标记严格形致登记
      // 失配原文丢失；deleteMarkerLine 内含 undo 单步与光标钳位）
      if (this.markerIdAt(this.state.cursorLine + 1) !== null) {
        this.deleteMarkerLine(this.state.cursorLine + 1);
        return;
      }
      this.pushUndo();
      const next = this.state.lines[this.state.cursorLine + 1] ?? '';
      this.state.lines[this.state.cursorLine] = line + next;
      this.state.lines.splice(this.state.cursorLine + 1, 1);
    } else {
      return; // 末行行尾——无操作
    }
    this.notify();
  }

  /** 删至行首：光标前段整删；行首与前行合并（R3：被删段入 kill 环）；标记行（自身或合并邻行）= 删整标记行 */
  deleteToLineStart(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol > 0) {
      this.pushUndo();
      this.ring.push(line.slice(0, this.state.cursorCol)); // kill：行前段
      this.state.lines[this.state.cursorLine] = line.slice(this.state.cursorCol);
      this.setCursorCol(0);
    } else if (this.state.cursorLine > 0) {
      // 合并前行是标记行 → 删整标记行（R3 同律——拼接毁标记严格形；原子
      // 整删不压 kill 环：被删的是整标记行非换行段，与光标行标记位同形）
      if (this.markerIdAt(this.state.cursorLine - 1) !== null) {
        this.deleteMarkerLine(this.state.cursorLine - 1);
        return;
      }
      this.pushUndo();
      this.ring.push('\n'); // kill：换行段（合并形）
      const prev = this.state.lines[this.state.cursorLine - 1] ?? '';
      this.state.lines[this.state.cursorLine - 1] = prev + line;
      this.state.lines.splice(this.state.cursorLine, 1);
      this.state.cursorLine--;
      this.setCursorCol(prev.length);
    } else {
      return;
    }
    this.notify();
  }

  /** 删至行尾：光标后段整删；行尾与下一行合并（R3：被删段入 kill 环）；标记行（自身或合并邻行）= 删整标记行 */
  deleteToLineEnd(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol < line.length) {
      this.pushUndo();
      this.ring.push(line.slice(this.state.cursorCol)); // kill：行尾段
      this.state.lines[this.state.cursorLine] = line.slice(0, this.state.cursorCol);
    } else if (this.state.cursorLine < this.state.lines.length - 1) {
      // 合并次行是标记行 → 删整标记行（R3 同律——拼接毁标记严格形；原子
      // 整删不压 kill 环：被删的是整标记行非换行段，与光标行标记位同形）
      if (this.markerIdAt(this.state.cursorLine + 1) !== null) {
        this.deleteMarkerLine(this.state.cursorLine + 1);
        return;
      }
      this.pushUndo();
      this.ring.push('\n'); // kill：换行段（合并形）
      const next = this.state.lines[this.state.cursorLine + 1] ?? '';
      this.state.lines[this.state.cursorLine] = line + next;
      this.state.lines.splice(this.state.cursorLine + 1, 1);
    } else {
      return;
    }
    this.notify();
  }

  /** 词级退删：删光标前一词（词边界 = word-nav 单源）；行首与前行合并（R3：被删段入 kill 环）；标记行（自身或合并邻行）= 删整标记行 */
  deleteWordBackward(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol === 0) {
      if (this.state.cursorLine > 0) {
        // 合并前行是标记行 → 删整标记行（R3 同律——词级跨行支吞并标记行同
        // 样拼接毁严格形；原子整删不压 kill 环：被删的是整标记行非换行段）
        if (this.markerIdAt(this.state.cursorLine - 1) !== null) {
          this.deleteMarkerLine(this.state.cursorLine - 1);
          return;
        }
        this.pushUndo();
        this.ring.push('\n'); // kill：换行段（合并形）
        const prev = this.state.lines[this.state.cursorLine - 1] ?? '';
        this.state.lines[this.state.cursorLine - 1] = prev + line;
        this.state.lines.splice(this.state.cursorLine, 1);
        this.state.cursorLine--;
        this.setCursorCol(prev.length);
        this.notify();
      }
      return;
    }
    this.pushUndo();
    const boundary = findWordBackward(line, this.state.cursorCol);
    this.ring.push(line.slice(boundary, this.state.cursorCol)); // kill：行内词段
    this.state.lines[this.state.cursorLine] = line.slice(0, boundary) + line.slice(this.state.cursorCol);
    this.setCursorCol(boundary);
    this.notify();
  }

  /** 词级前删：删光标后一词；行尾与下一行合并；标记行（自身或合并邻行）= 删整标记行 */
  deleteWordForward(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return;
    }
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol >= line.length) {
      if (this.state.cursorLine < this.state.lines.length - 1) {
        // 合并次行是标记行 → 删整标记行（R3 同律——词级跨行支吞并标记行同
        // 样拼接毁严格形；deleteMarkerLine 内含 undo 单步与光标钳位）
        if (this.markerIdAt(this.state.cursorLine + 1) !== null) {
          this.deleteMarkerLine(this.state.cursorLine + 1);
          return;
        }
        this.pushUndo();
        const next = this.state.lines[this.state.cursorLine + 1] ?? '';
        this.state.lines[this.state.cursorLine] = line + next;
        this.state.lines.splice(this.state.cursorLine + 1, 1);
        this.notify();
      }
      return;
    }
    this.pushUndo();
    const boundary = findWordForward(line, this.state.cursorCol);
    this.state.lines[this.state.cursorLine] = line.slice(0, this.state.cursorCol) + line.slice(boundary);
    this.notify();
  }

  /* ---------------- kill-ring 消费（R3 批 10j） ---------------- */

  /**
   * yank：环头条目插入光标处（R3 定值——**不入 undo**：恢复非破坏）。
   * 取值走 takeHead（恒环头 + 环游标归零）——yankPop 会话残留游标不复用，
   * 紧随的 yankPop 自环头起步进。插入段记 yank 区间账（yankPop 替换位）；
   * 含换行条目（合并形 '\n' kill）插入后行结构变——单行区间账形不适用，
   * 不记账（其后 yankPop no-op）。
   */
  yank(): void {
    const text = this.ring.takeHead(); // 恒环头 + 游标归零（pop 残留位不复用）
    if (text === null || text === '') return;
    this.exitHistoryBrowsing();
    this.lastAction = null;
    this.preedit = null;
    this.guardMarkerInsert(); // 光标在标记行——先守卫防劈（R3）
    const lineNo = this.state.cursorLine;
    const start = this.state.cursorCol;
    this.insertTextRaw(text); // 单行直插（环条目恒单行或 '\n'）
    if (!text.includes('\n')) {
      this.ring.markYank({ line: lineNo, start, end: this.state.cursorCol, text });
    }
    this.notify();
  }

  /**
   * yankPop：环游标步进、刚 yank 的区间替换为下一条（不入 undo 同 yank）。
   * 无在案区间账或账与行集不吻合（区间已被编辑 / 行结构已变）= no-op——
   * 自校验形，无需在各编辑原语散布清态点。
   */
  yankPop(): void {
    const span = this.ring.activeSpan;
    if (span === null || !this.ring.spanIsValid(this.state.lines)) return;
    const text = this.ring.step();
    if (text === null) return;
    this.exitHistoryBrowsing();
    this.lastAction = null;
    this.preedit = null;
    const line = this.state.lines[span.line] ?? '';
    if (!text.includes('\n')) {
      this.state.lines[span.line] = line.slice(0, span.start) + text + line.slice(span.end);
      this.state.cursorLine = span.line;
      this.setCursorCol(span.start + text.length);
      this.ring.markYank({ line: span.line, start: span.start, end: span.start + text.length, text });
    } else {
      // 多行条目替换：区间行在 start/end 劈开（与 insertTextRaw 同拆法）
      const parts = text.split('\n');
      const head = line.slice(0, span.start) + parts[0]!;
      const tail = parts[parts.length - 1]! + line.slice(span.end);
      this.state.lines = [
        ...this.state.lines.slice(0, span.line),
        head,
        ...parts.slice(1, -1),
        tail,
        ...this.state.lines.slice(span.line + 1),
      ];
      this.state.cursorLine = span.line + parts.length - 1;
      this.setCursorCol(parts[parts.length - 1]!.length);
      // 行结构已变——单行区间账形不适用，不记账（后续 yankPop no-op）
    }
    this.notify();
  }

  /* ---------------- 换行 ---------------- */

  /**
   * 插入换行：当前行光标处劈开、光标落新行首。
   * 标记行守卫（R3——标记恒独占行）：光标可经 sticky 列 / jumpToChar 落标记
   * **内部**（移动族原子界只覆盖 moveLeft/moveRight），无守卫直接劈行会把
   * 标记劈成两段残片——parsePasteMarker 不再匹配、submit() 取不回登记原文
   * （用户粘贴的大段静默丢失）。守卫式择「标记原子换行」（行后插空行、
   * 光标落新行首）而非 insertText 路的「就地展开后劈」，理由：
   * ① 换行是行级结构操作、无内容落位需求——insertText 的就地展开是为
   *    「字符内容必须落在原文某处」设计的；换行只需行边界，循删除族六
   *    原语的「标记行整行原子」律更同构；
   * ② 标记化的目的就是大段粘贴不撑爆框面——展开会把折叠原文整段炸进
   *    输入框，一次换行违背初衷；原子换行保全标记、框面恒紧凑；
   * ③ 行首 / 行尾位普通劈行律的劈点本就在标记外（不劈标记），原子换行
   *    使标记行上任意光标位产出连续——标记恒完整。
   */
  addNewLine(): void {
    this.lastAction = null;
    this.exitHistoryBrowsing();
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      const markerLine = this.state.lines[this.state.cursorLine] ?? '';
      // 只拦标记内部（0 < col < 行长）——行首 / 行尾劈点在标记外，落普通劈行路
      if (this.state.cursorCol > 0 && this.state.cursorCol < markerLine.length) {
        this.pushUndo(); // 原子换行单步（undo 回标记形——登记随快照恢复）
        this.state.lines.splice(this.state.cursorLine + 1, 0, ''); // 标记后插空行
        this.state.cursorLine++;
        this.setCursorCol(0); // 光标落新空行首
        this.notify();
        return;
      }
    }
    this.pushUndo();
    const line = this.state.lines[this.state.cursorLine] ?? '';
    this.state.lines[this.state.cursorLine] = line.slice(0, this.state.cursorCol);
    this.state.lines.splice(this.state.cursorLine + 1, 0, line.slice(this.state.cursorCol));
    this.state.cursorLine++;
    this.setCursorCol(0);
    this.notify();
  }

  /* ---------------- 移动族（字素边界 + 视觉行 sticky 列） ---------------- */

  /** 左移一字素（行首 wrap 到前行行尾）；标记行视作单字素——内部左移落行首（R3 原子界） */
  moveLeft(): void {
    this.lastAction = null;
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol > 0) {
      if (this.markerIdAt(this.state.cursorLine) !== null) {
        this.setCursorCol(0); // 标记原子左界
        return;
      }
      this.setCursorCol(prevGraphemeBoundary(line, this.state.cursorCol));
    } else if (this.state.cursorLine > 0) {
      this.state.cursorLine--;
      this.setCursorCol((this.state.lines[this.state.cursorLine] ?? '').length);
    }
  }

  /** 右移一字素（行尾 wrap 到下一行行首）；标记行视作单字素——内部右移落行尾（R3 原子界） */
  moveRight(): void {
    this.lastAction = null;
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol < line.length) {
      if (this.markerIdAt(this.state.cursorLine) !== null) {
        this.setCursorCol(line.length); // 标记原子右界
        return;
      }
      this.setCursorCol(nextGraphemeBoundary(line, this.state.cursorCol));
    } else if (this.state.cursorLine < this.state.lines.length - 1) {
      this.state.cursorLine++;
      this.setCursorCol(0);
    }
  }

  /** 上移一视觉行（sticky 列——显示列制双宽对齐） */
  moveUp(): void {
    this.lastAction = null;
    const map = this.visualLines();
    this.moveToVisualLine(map, this.currentVisualLine(map) - 1);
  }

  /** 下移一视觉行 */
  moveDown(): void {
    this.lastAction = null;
    const map = this.visualLines();
    this.moveToVisualLine(map, this.currentVisualLine(map) + 1);
  }

  /** 上 / 下翻页（页大小 = 视觉行数；光标随页夹取） */
  pageUp(pageSize: number): void {
    this.lastAction = null;
    const map = this.visualLines();
    this.moveToVisualLine(map, this.currentVisualLine(map) - Math.max(1, pageSize));
  }

  pageDown(pageSize: number): void {
    this.lastAction = null;
    const map = this.visualLines();
    this.moveToVisualLine(map, this.currentVisualLine(map) + Math.max(1, pageSize));
  }

  /** 词向后移（行首 wrap 到前行行尾） */
  moveWordBackward(): void {
    this.lastAction = null;
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol === 0) {
      if (this.state.cursorLine > 0) {
        this.state.cursorLine--;
        this.setCursorCol((this.state.lines[this.state.cursorLine] ?? '').length);
      }
      return;
    }
    this.setCursorCol(findWordBackward(line, this.state.cursorCol));
  }

  /** 词向前移（行尾 wrap 到下一行行首） */
  moveWordForward(): void {
    this.lastAction = null;
    const line = this.state.lines[this.state.cursorLine] ?? '';
    if (this.state.cursorCol >= line.length) {
      if (this.state.cursorLine < this.state.lines.length - 1) {
        this.state.cursorLine++;
        this.setCursorCol(0);
      }
      return;
    }
    this.setCursorCol(findWordForward(line, this.state.cursorCol));
  }

  /** 行首 */
  moveHome(): void {
    this.lastAction = null;
    this.setCursorCol(0);
  }

  /** 行尾 */
  moveEnd(): void {
    this.lastAction = null;
    this.setCursorCol((this.state.lines[this.state.cursorLine] ?? '').length);
  }

  /**
   * 跳首行（模态编辑批——39 池 P4·L，07 §4.1 R5 mode 域：gg 落位原语）。
   * 列夹目标行行尾（超长列钳位——目标行短于现列时不悬空）+ 字素校准
   *（68 轮件 F 批注——跨行落位字素校准律：见 calibrateColToGrapheme 头注）。
   */
  moveToFirstLine(): void {
    this.lastAction = null;
    this.state.cursorLine = 0;
    this.setCursorCol(this.calibrateColToGrapheme(this.state.lines[0] ?? '', this.state.cursorCol));
  }

  /**
   * 跳末行（模态编辑批：G 落位原语）。列夹目标行行尾 + 字素校准（同
   * moveToFirstLine——68 轮件 F 两原语同修）。
   */
  moveToLastLine(): void {
    this.lastAction = null;
    this.state.cursorLine = this.state.lines.length - 1;
    this.setCursorCol(this.calibrateColToGrapheme(this.state.lines[this.state.cursorLine] ?? '', this.state.cursorCol));
  }

  /**
   * 删当前行（模态编辑批：dd 落位原语）——整行删除、返被删行文本（模态
   * 寄存器入账位在调用方——modal-mode.ts）。单行稿删成空行不灭稿（与
   * deleteMarkerLine 同形：lines 恒非空）。undo 单步；光标落删除位新行首、
   * 删末行落新末行行尾。**不入 kill 环**：环账是 emacs 面语义，模态寄存器
   * 独立分账不互通（07 §4.1 mode 域「模态寄存器分立律」）。
   */
  deleteCurrentLine(): string | null {
    // 活标记行走标记族删除（冷读闸 P2——同族原语纪律：破坏性族全数先查
    // markerIdAt，裸 splice 会滞留死 id 击穿「手敲同形文本不获原子性」保证
    // ——dd 后 insert 态手敲同形占位串即复活已删整段）。返 null = 寄存器
    // 不动（标记行占位符字面不入模态寄存器——与 execYank 标记行 no-op 同律）。
    if (this.markerIdAt(this.state.cursorLine) !== null) {
      this.deleteMarkerLine(this.state.cursorLine);
      return null;
    }
    this.lastAction = null;
    this.exitHistoryBrowsing();
    const lineNo = this.state.cursorLine;
    const removed = this.state.lines[lineNo] ?? '';
    this.pushUndo();
    this.state.lines.splice(lineNo, 1);
    if (this.state.lines.length === 0) this.state.lines = [''];
    const next = Math.min(lineNo, this.state.lines.length - 1);
    this.state.cursorLine = next;
    const target = this.state.lines[next] ?? '';
    // 删的是末行 → 新末行（前行）行尾；否则删除位新行（原后继行）行首
    this.setCursorCol(next === lineNo ? 0 : target.length);
    this.notify();
    return removed;
  }

  /**
   * jump 词向：跳到指定字符的下 / 上一处出现（多行搜索、跳过光标当前位）。
   * 无匹配光标不动。落位经字素边界校准（模型头注「一切移动 / 删除原语经
   * 字素边界函数」承诺——原始命中落组合字素中段时向向分立吸位：backward
   * 吸所属字素起点、forward 吸所属字素终点）。
   */
  jumpToChar(ch: string, direction: 'forward' | 'backward'): void {
    this.lastAction = null;
    const isForward = direction === 'forward';
    const step = isForward ? 1 : -1;
    const end = isForward ? this.state.lines.length : -1;
    for (let li = this.state.cursorLine; li !== end; li += step) {
      const line = this.state.lines[li] ?? '';
      const isCurrent = li === this.state.cursorLine;
      // 反向在行首位：光标前本行已无字符——本行不做搜索直接续 li-1。若让
      // from = -1 进 lastIndexOf，ECMAScript 会把负 position 钳 0——行首字符
      // 等于靶字符时命中「光标当前位置」原地停滞，前行同字符永不可达。
      if (!isForward && isCurrent && this.state.cursorCol === 0) continue;
      const from = isCurrent ? (isForward ? this.state.cursorCol + 1 : this.state.cursorCol - 1) : undefined;
      const idx = isForward ? line.indexOf(ch, from) : line.lastIndexOf(ch, from);
      if (idx !== -1) {
        this.state.cursorLine = li;
        // 字素边界校准：indexOf/lastIndexOf 的原始命中可落组合字素（ZWJ 旗 /
        // 肤质修饰簇等）中段码点——不校准则光标落字素内，其上 deleteForward
        // 经 nextGraphemeBoundary 定界会撕裂字素误删邻字。校准形向向分立
        // （对称语义：back=跳到字符前 / forward=跳到字符后）：backward 吸所属
        // 字素起点 gStart、forward 吸所属字素终点 gEnd——两落位皆完整字素
        // 边界（其上删除原语不撕裂）。backward 若吸 gEnd，下轮 from = gEnd-1
        // 仍落同字素内、lastIndexOf 必再命中同位——col 恒 gEnd 永久停滞、
        // 更早合法出现被遮蔽；吸 gStart 则 from = gStart-1 结构性跳过已消费
        // 字素（连续反向跳恒前进）。判据：所属字素（起点 = prevGrapheme-
        // Boundary(idx)、终点 = nextGraphemeBoundary(起点)）越过 idx 即中段
        // 命中；idx 恰为边界时前字素终点恰等 idx、idx = 0 恒为边界——两形
        // 皆不校准。
        if (idx > 0) {
          const gStart = prevGraphemeBoundary(line, idx);
          const gEnd = nextGraphemeBoundary(line, gStart);
          if (gEnd > idx) {
            this.setCursorCol(isForward ? gEnd : gStart);
            return;
          }
        }
        this.setCursorCol(idx);
        return;
      }
    }
  }

  /* ---------------- undo / redo ---------------- */

  /** 撤销一步：现态入 redo 栈、恢复最近快照（线性 undo——R25 ⑤）；整替世代递增（R69 七勘②／八勘③——快照恢复与 setText 同计） */
  undo(): void {
    this.exitHistoryBrowsing();
    const snapshot = this.undoStack.undo(this.state);
    if (!snapshot) return;
    this.state = snapshot;
    this.lastAction = null;
    this.preedit = null;
    this.preferredVisualCol = null;
    this.replaceGeneration += 1;
    this.notify();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /**
   * 重做一步（R25 ⑤——editor.redo 键族的模型原语）：恢复 redo 栈顶快照、
   * 现态回 undo 栈（不清 redo——链上后续重做仍可达）。恢复的占位行**不复挂**
   * 暂存图（57 轮件 3「撤销即解除挂附」律同适用于重做——新增占位零动作）。
   * 整替世代递增（R69 七勘②／八勘③——快照恢复与 setText 同计）。
   */
  redo(): void {
    this.exitHistoryBrowsing();
    const snapshot = this.undoStack.redo(this.state);
    if (!snapshot) return;
    this.state = snapshot;
    this.lastAction = null;
    this.preedit = null;
    this.preferredVisualCol = null;
    this.replaceGeneration += 1;
    this.notify();
  }

  canRedo(): boolean {
    return this.undoStack.redoLength > 0;
  }

  /* ---------------- IME 预编辑 ---------------- */

  /** 挂起 / 清除预编辑段（committed = false 增量路——渲染呈现不并入正文） */
  setPreedit(text: string | null): void {
    this.preedit = text !== null && text.length > 0 ? text : null;
  }

  /* ---------------- 输入历史 ---------------- */

  /**
   * 持久化史种子注入（B1——07 §4.1 呈现面件 2 定形注③种子路）：一次性
   * 新→旧序满灌、覆盖式（既有内存史整替非追加；浏览态随覆盖复位——种子
   * 在构造期注入，浏览态残留属防御位）。超帽截前 HISTORY_LIMIT 条（新→旧
   * 序的前帽 = 最新帽内集，与 addToHistory 的 pop 语义同边界）。
   */
  seedHistory(entries: readonly string[]): void {
    this.history.length = 0;
    for (const entry of entries) {
      this.history.push(entry);
      if (this.history.length >= HISTORY_LIMIT) break;
    }
    this.historyIndex = -1;
    this.lastRecalledText = null;
  }

  /**
   * 入册（提交后调用）：trim 空不加、连续重复不加、100 帽。
   * 返值 = 真入册判据（B1 写路镜像位——真入册才触发 onHistoryAdd 闭包写库，
   * 与持久层 record 三闸同语义镜像）。
   */
  addToHistory(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    if (this.history[0] === trimmed) return false;
    this.history.unshift(trimmed);
    if (this.history.length > HISTORY_LIMIT) this.history.pop();
    return true;
  }

  /**
   * ↑／↓ 历史翻阅导航闸（R55——07 §4.1 L211 翻档注；对标 codex
   * chat_composer_history.rs:394-412 should_handle_navigation）：
   * - 无历史条目 → false；
   * - 空稿 → true；
   * - 非空稿 → 光标在全文首 `(0, 0)` 或全文末 `(lastLine, lastLine.length)` 且
   *   全文等于上次召回条目 `lastRecalledText` 才返 true，否则 false（走普通移动）。
   */
  canNavigateHistory(): boolean {
    if (this.history.length === 0) return false;
    // 仅真正空稿恒可翻（R64 空 bashMode `!` 提示符在场时不误覆写 shell 态；
    // 召回 `!ls` 后仍由下方 lastRecalledText 比对正常续翻）
    if (this.isEmpty()) return true;
    const lastLineIdx = this.state.lines.length - 1;
    const lastLineLen = (this.state.lines[lastLineIdx] ?? '').length;
    const atStart = this.state.cursorLine === 0 && this.state.cursorCol === 0;
    const atEnd = this.state.cursorLine === lastLineIdx && this.state.cursorCol === lastLineLen;
    if (!atStart && !atEnd) return false;
    return this.lastRecalledText !== null && this.getEffectiveText() === this.lastRecalledText;
  }

  /**
   * 翻阅（-1 向旧 / +1 向新——R55 07 §4.1 L211 翻档注）：
   * - 空史或尽头返 false（调用方落回普通光标移动）；
   * - 召回条目：整体替换行集、清 markers、写入 `lastRecalledText`、**光标恒归条目末尾**
   *   （R64：`!` 起头史目同吸收为 bashMode——codex apply_history_entry 经 imported_text）；
   * - ↓ 越过最新（index 0 → -1）：清为空稿并退出浏览态（「↓ 回非空草稿」腿退役——
   *   R55 导航闸下进入浏览前的草稿恒为空稿，codex chat_composer_history.rs:467-474 同律）。
   */
  navigateHistory(direction: -1 | 1): boolean {
    this.lastAction = null;
    if (this.history.length === 0) return false;
    const newIndex = this.historyIndex - direction;
    if (newIndex < -1 || newIndex >= this.history.length) return false;
    // 首入浏览态：推 undo 快照（一步可撤回空稿）
    if (this.historyIndex === -1 && newIndex >= 0) {
      this.pushUndo();
    }
    this.historyIndex = newIndex;
    if (this.historyIndex === -1) {
      this.state = { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() };
      this.lastRecalledText = null;
      this.preferredVisualCol = null;
      this.notify();
      return true;
    }
    const text = this.history[this.historyIndex] ?? '';
    this.applyRecalledText(text);
    this.notify();
    return true;
  }

  /**
   * 召回文本落位（navigateHistory / applySearchPreview 共用）：整体换行集 + 清登记 +
   * 写 lastRecalledText + R64 `!` 起头同吸收 + 光标归末。**不 notify**（调用方收尾）。
   */
  private applyRecalledText(text: string): void {
    const lines = text.split('\n');
    this.state.lines = lines.length === 0 ? [''] : lines;
    // 整体换行集同步清登记表（登记↔行集一致律）
    this.state.markers = new Map();
    this.state.bashMode = undefined;
    this.lastRecalledText = text;
    this.syncBashModeFromText(); // R64：`!` 起头史目吸收为 bashMode（正文不含 `!`）
    // R55：召回后光标恒归条目末尾（多行条目归末行行尾）
    this.state.cursorLine = this.state.lines.length - 1;
    const target = this.state.lines[this.state.cursorLine] ?? '';
    this.setCursorCol(target.length);
  }

  /**
   * 退出历史浏览态（程序设值旁路与所有编辑动作的统一挂点——只清账不还原：
   * 同步清 lastRecalledText 使任何编辑后 ↑／↓ 不再误翻历史）。
   */
  exitHistoryBrowsing(): void {
    this.historyIndex = -1;
    this.lastRecalledText = null;
    this.search = null; // 回搜态连清（挖掘 31 轮 [3]——草稿不还原，程序面语义优先）
  }

  /* ---- 历史回搜（挖掘 31 轮 [3]——ctrl+r 增量搜索态机，纯状态零渲染依赖） ---- */

  /**
   * 回搜会话（null = 非搜索态）：matches = history 下标数组新→旧序；draft =
   * 开搜时草稿快照（esc 还原 / 未找到还原源）；status 三态 = 命中 match /
   * 未找到 none / 空 query 闲置 idle（持久史构造期满灌——无 codex Pending/
   * Unavailable 异步态）。
   */
  private search: {
    query: string;
    matches: number[];
    cursor: number;
    status: 'idle' | 'match' | 'none';
    draft: EditorState;
  } | null = null;

  /** 是否在历史回搜态（编辑器事件门判消费——搜索态吃尽一切事件） */
  isSearchingHistory(): boolean {
    return this.search !== null;
  }

  /** 回搜只读投影（视图搜索行与 R56 ① 正文命中高亮消费；null = 非搜索态） */
  getHistorySearch(): {
    query: string;
    status: 'idle' | 'match' | 'none';
    highlightRanges: readonly TextRange[];
  } | null {
    if (this.search === null) return null;
    let highlightRanges: TextRange[] = [];
    if (this.search.status === 'match' && this.search.query !== '') {
      // R56 × R64（codex history_search.rs:435-443）：在规范全文（含被吸收的 `!`）上
      // 匹配再扣减前缀长度，使搜索 `!ls` 或 `ls` 均精确标出正文内对应区段
      const prefixLen = this.isBashMode() ? 1 : 0;
      const raw = findCaseInsensitiveRanges(this.getEffectiveText(), this.search.query);
      if (prefixLen === 0) {
        highlightRanges = raw;
      } else {
        for (const r of raw) {
          const start = Math.max(0, r.start - prefixLen);
          const end = Math.max(0, r.end - prefixLen);
          if (start < end) highlightRanges.push({ start, end });
        }
      }
    }
    return { query: this.search.query, status: this.search.status, highlightRanges };
  }

  /**
   * 开搜（ctrl+r）：pushUndo（采编后 undo 一步可回搜前稿）+ 草稿快照（esc 还原源）。
   * 历史浏览态下开回搜（07 §4.1 L253 落码注——暂存图归属律 × R35/R37；Wave 2 二轮冷读 #4）：
   * - `search.draft` 继承浏览前的真实草稿 `historyDraft`（而非当前预览的史目 `this.state`），
   *   防止切焦存账 / 应答窗快照 / Esc 取消丢失原稿并打破「暂存图数 ≤ 现稿占位数」不变量；
   * - 首入浏览态 `navigateHistory` 已把浏览前真实底稿推入 undo 栈，此处不再重复 `pushUndo()`，
   *   避免把预览中的史目写入 undo 栈导致 Esc 取消还原后 `undo` 退回未采编史目并随占位差分弹掉原稿图。
   */
  beginHistorySearch(): void {
    const browsing = this.historyIndex > -1;
    if (!browsing) this.pushUndo();
    const baseDraft: EditorState = browsing
      ? { lines: [''], cursorLine: 0, cursorCol: 0, markers: new Map() }
      : this.state;
    this.search = { query: '', matches: [], cursor: -1, status: 'idle', draft: structuredClone(baseDraft) };
  }

  /**
   * 步进（ctrl+r/↑ 向旧 -1、ctrl+s/↓ 向新 +1）：query 空或零命中 no-op；
   * 边界 no-op 保当前（越界不回卷——codex 同律）。cursor 走向 = matches
   * 下标 **减** direction（镜像 navigateHistory 的 `- direction` 公式——
   * matches 升序 = 新→旧，向旧即走向更低下标位；挖掘 32 轮修：前 `+`
   * 形从最新位起步即越界死键且两键互换语义倒置）。
   */
  searchStep(direction: -1 | 1): void {
    if (this.search === null || this.search.query === '' || this.search.matches.length === 0) return;
    const next = this.search.cursor - direction;
    if (next < 0 || next >= this.search.matches.length) return;
    this.search.cursor = next;
    this.search.status = 'match';
    this.applySearchPreview(this.search.matches[next]!, direction);
  }

  /**
   * query 更新（text 追加/退格/ctrl+u 清空路）：空 → idle + 还原草稿；非空 →
   * 重算命中集（大小写不敏感子串 + 按全文去重首见保留 = 最新）游标归 0 重启；
   * 零命中 → none + 还原草稿（codex NotFound 同律）。
   */
  updateSearchQuery(query: string): void {
    if (this.search === null) return;
    this.search.query = query;
    if (query === '') {
      this.search.status = 'idle';
      this.search.matches = [];
      this.search.cursor = -1;
      this.state = structuredClone(this.search.draft);
      this.notify();
      return;
    }
    const needle = query.toLowerCase();
    const seen = new Set<string>();
    const matches: number[] = [];
    for (let i = 0; i < this.history.length; i++) {
      const entry = this.history[i]!;
      if (!entry.toLowerCase().includes(needle)) continue;
      if (seen.has(entry)) continue; // 同文重复史条唯一命中（首见 = 最新）
      seen.add(entry);
      matches.push(i);
    }
    this.search.matches = matches;
    if (matches.length === 0) {
      this.search.status = 'none';
      this.search.cursor = -1;
      this.state = structuredClone(this.search.draft);
      this.notify();
      return;
    }
    this.search.status = 'match';
    this.search.cursor = 0;
    this.applySearchPreview(matches[0]!, -1);
  }

  /**
   * 采编（enter——恰 match 态动作）：预览转工作稿 + 清回搜与浏览账（保留
   * `lastRecalledText`——R55：采编后未编辑且光标在缓冲边界时仍可续翻历史；
   * 任何编辑动作即清）。
   */
  acceptHistorySearch(): void {
    if (this.search === null || this.search.status !== 'match') return;
    this.search = null;
    this.historyIndex = -1;
  }

  /** 取消（esc）：还原搜索前真实草稿；若由历史浏览态进回搜，已回到浏览前底稿故连清浏览态 */
  cancelHistorySearch(): void {
    if (this.search === null) return;
    const draft = this.search.draft;
    this.search = null;
    if (this.historyIndex > -1) {
      this.historyIndex = -1;
    }
    this.lastRecalledText = null;
    this.state = structuredClone(draft);
    this.notify();
  }

  /**
   * 预览应用（updateSearchQuery / searchStep 共用——镜像 navigateHistory
   * 主体）：经 applyRecalledText（整体换行集替换、清登记、写 lastRecalledText、
   * R64 `!` 吸收、光标归末）。
   */
  private applySearchPreview(historyIndex: number, _direction: -1 | 1): void {
    this.applyRecalledText(this.history[historyIndex] ?? '');
    this.notify();
  }

  /** 是否在历史浏览态（↑ 触发判据之一） */
  isBrowsingHistory(): boolean {
    return this.historyIndex > -1;
  }

  /** 正文是否空（仅查行集——不计 R64 bashMode 提示符态，Esc 退态与占位符门用） */
  isBodyEmpty(): boolean {
    return this.state.lines.length === 1 && this.state.lines[0] === '';
  }

  /**
   * 空框判（R55 / R26 / R64 同源——codex chat_composer.rs:1250
   * `textarea.is_empty() && !is_bash_mode`）：正文空且不在 bashMode 才为空框
   * （在 bashMode 即使正文空也有 `!` 提示符在场：ctrl+c 清态、ctrl+d 不退出、
   * `?` 入稿不开帮助、↑ 不覆写 bashMode）
   */
  isEmpty(): boolean {
    return this.isBodyEmpty() && !this.isBashMode();
  }

  /** 光标在首视觉行判（↑ 于首行顶端才触发历史——呈现面件 2 语义） */
  isOnFirstVisualLine(): boolean {
    return this.currentVisualLine(this.visualLines()) === 0;
  }

  /** 光标在末视觉行判（↓ 触发历史回新的判据） */
  isOnLastVisualLine(): boolean {
    const map = this.visualLines();
    return this.currentVisualLine(map) === map.length - 1;
  }

  /* ---------------- 内部 ---------------- */

  /** 非垂直移动统一清 sticky 列（所有光标落位走此路） */
  private setCursorCol(col: number): void {
    this.state.cursorCol = col;
    this.preferredVisualCol = null;
  }

  /**
   * 跨行落位列钳位 + 字素校准（68 轮件 F 批注——编辑器跨行落位字素校准律）：
   * 长度夹取只保证不越行尾，不保证落字素边界——源/目标行字素布局错位时同列
   * 位可落代理对/组合簇中段（半字落位其上 x 定位 / backspace 经字素边界函数
   * 定界撕裂字素、孤立代理对上泛稿件——违头注「光标恒在字素边界」契约）。
   * 校准形同 jumpToChar（判据复用同 import 两函数）：所属字素〔起点 =
   * prevGraphemeBoundary(钳位值)、终点 = nextGraphemeBoundary(起点)〕越过
   * 钳位值即中段——吸所属字素起点；钳位值本就是边界时字素终点恰等钳位值、
   * 不校准（幂等——0 / 行长 / 行内字素界天然边界原样保持，裸 prevGrapheme-
   * Boundary 形会把边界位错缩一字素）。
   */
  private calibrateColToGrapheme(line: string, col: number): number {
    const clamped = Math.min(col, line.length);
    if (clamped > 0) {
      const gStart = prevGraphemeBoundary(line, clamped);
      const gEnd = nextGraphemeBoundary(line, gStart);
      if (gEnd > clamped) return gStart; // 中段落位——吸所属字素起点
    }
    return clamped; // 天然边界（含 col 0 与行长）——校准幂等直返
  }

  /**
   * 落位目标视觉行（sticky 列决策——显示列制；R55 越界落位：target < 0 落
   * 文本首 `(0, 0)`、target ≥ map.length 落末行行尾，两路均清 sticky 列——
   * codex textarea.rs:1540-1545 / :1610-1615）。
   */
  private moveToVisualLine(map: VisualSegment[], target: number): void {
    if (map.length === 0) return;
    if (target < 0) {
      this.state.cursorLine = 0;
      this.setCursorCol(0);
      return;
    }
    if (target >= map.length) {
      const last = this.state.lines.length - 1;
      this.state.cursorLine = last;
      this.setCursorCol((this.state.lines[last] ?? '').length);
      return;
    }
    const curIdx = this.currentVisualLine(map);
    const curVL = map[curIdx]!;
    const tgtVL = map[target]!;
    const curLine = this.state.lines[curVL.line] ?? '';
    // 源显示列（光标在本段内的显示列）
    // R121：段内显示列以段起列（前缀宽）为基行 aware 计（tab 后「行首前缀宽差」与
    // 段相对宽分歧——不可用差式）
    const curCols = segmentDisplayWidth(curLine, curVL.startCol, this.state.cursorCol, EDITOR_CONTENT_START_COLUMN);
    // sticky 决策（pi 表简化形）：
    // - 链中（源行已夹到尾）：目标放得下回 sticky 位（清链）、放不下保持夹尾（留链）；
    // - 无链或编辑中途起链：源显示列放得下平移（不启链）、放不下落目标尾并起链
    const preferred = this.preferredVisualCol;
    let wantCols: number;
    if (preferred !== null && curCols >= curVL.width) {
      wantCols = Math.min(preferred, tgtVL.width);
      this.preferredVisualCol = preferred > tgtVL.width ? preferred : null;
    } else {
      wantCols = Math.min(curCols, tgtVL.width);
      this.preferredVisualCol = curCols > tgtVL.width ? curCols : null;
    }
    const tgtLine = this.state.lines[tgtVL.line] ?? '';
    // 显示列反查（相对段起点计——与 curCols 同坐标系；夹段宽，半字防线由反查内建）
    const col = colAtDisplayColumn(tgtLine, tgtVL.startCol, wantCols, EDITOR_CONTENT_START_COLUMN);
    this.state.cursorLine = tgtVL.line;
    // 垂直落位直写（不经 setCursorCol——sticky 生命周期归本路，落位不得自清）
    this.state.cursorCol = col;
  }

  private pushUndo(): void {
    this.undoStack.push(this.state);
  }

  private notify(): void {
    // 行集已变——visualLines memo 先失效再通知（onChange 订阅方回调内即可
    // 读到重构建映射，不留陈旧缓存窗）
    this.visualLinesCache = null;
    if (this.onChange !== null) this.onChange(this.getText());
  }
}
