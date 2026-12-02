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
  type VisualSegment,
} from './visual-lines.js';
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
}

/**
 * 草稿快照（R37 应答窗草稿快照——2026-12-02 TUI 对标 Codex 批，07 §4.1 L252
 * 批注：开窗快照 {文本, 光标, 暂存图, 粘贴标记登记}）。编辑器态载荷 = 行集 +
 * 光标位 + 粘贴标记登记（EditorState 的只读投影；暂存图归装配层持有——模型
 * 不识图片）；由 snapshotDraft 深拷贝产出、与模型现态脱钩（快照后继续编辑
 * / 清登记不改快照），restoreDraft 原样恢复。对标 codex 问题编辑器独立于主
 * composer（tui/src/bottom_pane/questions.rs:21-35）——主草稿全程不动；berry
 * 应答车复用主编辑器，以「快照—换稿—恢复」兑现同义。
 */
export interface EditorDraftSnapshot {
  readonly lines: readonly string[];
  readonly cursorLine: number;
  readonly cursorCol: number;
  readonly markers: ReadonlyMap<number, string>;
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
  private historyDraft: EditorState | null = null;
  /** 垂直移动 sticky 列（显示列——非垂直移动清空） */
  private preferredVisualCol: number | null = null;
  /** IME 预编辑挂起段（null = 无组字；渲染呈现、不并入正文） */
  private preedit: string | null = null;
  /** 布局宽（视图渲染时回写——垂直导航的折行依据，与渲染同宽） */
  private layoutWidth = 80;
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

  /* ---------------- 查询面 ---------------- */

  getText(): string {
    return this.state.lines.join('\n');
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
    const map = buildVisualLineMap(this.state.lines, this.layoutWidth);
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
    let cols = prefixDisplayWidth(line, this.state.cursorCol);
    if (this.preedit !== null) cols += prefixDisplayWidth(this.preedit, this.preedit.length);
    return cols;
  }

  /** 布局宽回写（视图渲染时——垂直导航用，须与渲染宽一致） */
  setLayoutWidth(width: number): void {
    this.layoutWidth = Math.max(1, width);
  }

  /* ---------------- 设值与提交 ---------------- */

  /** 整体设值（程序面：清历史浏览 + undo 快照 + 光标归尾） */
  setText(text: string): void {
    this.exitHistoryBrowsing();
    const normalized = normalizeText(text);
    if (this.getText() !== normalized) this.pushUndo();
    this.state = {
      lines: normalized.split('\n'),
      cursorLine: 0,
      cursorCol: 0,
      markers: new Map(),
    };
    const last = this.state.lines[this.state.lines.length - 1] ?? '';
    this.state.cursorLine = this.state.lines.length - 1;
    this.state.cursorCol = last.length;
    this.lastAction = null;
    this.notify();
  }

  /**
   * 提交：标记行展开回正文（R3——`[paste #N +L lines]` 换登记原文）后取
   * trim 全文、全清（状态 / undo / 历史浏览 / 预编辑）返回。历史入册归
   * 调用方（组件层 onSubmit 消费方决定）。登记表查不到的标记行保留原样
   * （防御位——正常流标记恒有登记）。
   */
  submit(): string {
    const expanded = this.getExpandedText(); // 标记展开单源（见 getExpandedText 注）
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
   * 浏览态（↑ 翻阅）优先读 historyDraft（即使叠加回搜态亦保浏览前真实底稿——
   * 07 §4.1 L253 落码注），常态回搜（ctrl+r 预览）读 search.draft，不读被预览
   * 占用的行集；粘贴标记登记随行（还原后占位行仍可展开）；光标位随行。只读不动状态。
   */
  captureDraft(): EditorState {
    const source =
      this.historyIndex > -1 && this.historyDraft !== null
        ? this.historyDraft
        : this.search !== null
          ? this.search.draft
          : this.state;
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
    this.insertTextRaw(normalizeText(text));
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
   */
  insertPaste(text: string): void {
    if (text === '') return;
    this.exitHistoryBrowsing();
    this.pushUndo(); // 粘贴原子一步（标记化 / 整段同律——守卫改行集随本步可撤）
    this.lastAction = null;
    this.guardPasteMarkerLine(); // 标记行防劈守卫（两支路共用位——R3 标记恒独占行）
    if (!shouldMarkerize(normalizeText(text))) {
      this.insertTextRaw(normalizeText(text));
      this.notify();
      return;
    }
    const normalized = normalizeText(text);
    const id = nextMarkerId(this.state.markers);
    this.state.markers.set(id, normalized);
    const marker = pasteMarkerText(id, normalized.split('\n').length);
    const line = this.state.lines[this.state.cursorLine] ?? '';
    const atStart = this.state.cursorCol === 0;
    const atEnd = this.state.cursorCol >= line.length;
    // 劈行独占：前后换行按光标位省一侧（行首免前导 / 行尾免尾随——不留空行残骸）
    this.insertTextRaw(`${atStart ? '' : '\n'}${marker}${atEnd ? '' : '\n'}`);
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

  /** 撤销一步：现态入 redo 栈、恢复最近快照（线性 undo——R25 ⑤） */
  undo(): void {
    this.exitHistoryBrowsing();
    const snapshot = this.undoStack.undo(this.state);
    if (!snapshot) return;
    this.state = snapshot;
    this.lastAction = null;
    this.preedit = null;
    this.preferredVisualCol = null;
    this.notify();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /**
   * 重做一步（R25 ⑤——editor.redo 键族的模型原语）：恢复 redo 栈顶快照、
   * 现态回 undo 栈（不清 redo——链上后续重做仍可达）。恢复的占位行**不复挂**
   * 暂存图（57 轮件 3「撤销即解除挂附」律同适用于重做——新增占位零动作）。
   */
  redo(): void {
    this.exitHistoryBrowsing();
    const snapshot = this.undoStack.redo(this.state);
    if (!snapshot) return;
    this.state = snapshot;
    this.lastAction = null;
    this.preedit = null;
    this.preferredVisualCol = null;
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
    this.historyDraft = null;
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

  /** 翻阅（-1 向旧 / +1 向新）：draft 保底、尽头 no-op */
  navigateHistory(direction: -1 | 1): void {
    this.lastAction = null;
    if (this.history.length === 0) return;
    const newIndex = this.historyIndex - direction;
    if (newIndex < -1 || newIndex >= this.history.length) return;
    // 首入浏览态：快照草稿（回新态时恢复未提交编辑）
    if (this.historyIndex === -1 && newIndex >= 0) {
      this.pushUndo();
      this.historyDraft = structuredClone(this.state);
    }
    this.historyIndex = newIndex;
    if (this.historyIndex === -1) {
      const draft = this.historyDraft;
      this.historyDraft = null;
      if (draft) {
        this.state = draft;
        this.preferredVisualCol = null;
        this.notify();
      }
    } else {
      // 向旧翻光标归首、向新翻归尾（浏览方向语义）
      const text = this.history[this.historyIndex] ?? '';
      const lines = text.split('\n');
      this.state.lines = lines.length === 0 ? [''] : lines;
      // 整体换行集同步清登记表（登记↔行集一致律——setText / submit /
      // deleteMarkerLine / expandMarkerIfInside 四处维持，唯翻阅支漏）：浏览
      // 行集无标记行，draft 携带的登记若残留成孤儿条目，用户浏览态编辑（弃
      // draft）后手敲同形文本行会伪获标记原子性（markerIdAt 只按 parse +
      // 登记双命中判）。draft 快照在首入浏览 pushUndo 时已 structuredClone
      // 随带原 markers——回 draft 态（historyIndex 归 -1 支）与 undo 路自
      // 恢复，一致律闭环。
      this.state.markers = new Map();
      const goingOld = direction === -1;
      this.state.cursorLine = goingOld ? 0 : this.state.lines.length - 1;
      const target = this.state.lines[this.state.cursorLine] ?? '';
      this.setCursorCol(goingOld ? 0 : target.length);
      this.notify();
    }
  }

  /** 退出浏览态（任何编辑动作先行——draft 弃） */
  /**
   * 退出历史浏览态（程序设值旁路统一挂点——setText/submit/删除原语等经
   * 各自入口先调；只清账不还原：程序面语义优先）。
   */
  exitHistoryBrowsing(): void {
    this.historyIndex = -1;
    this.historyDraft = null;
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

  /** 回搜只读投影（视图搜索行渲染消费；null = 非搜索态） */
  getHistorySearch(): { query: string; status: 'idle' | 'match' | 'none' } | null {
    return this.search === null ? null : { query: this.search.query, status: this.search.status };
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
    // 浏览态判据（与下方 baseDraft 取值同式——属性访问不被别名窄化，内联重判）
    const browsing = this.historyIndex > -1 && this.historyDraft !== null;
    if (!browsing) this.pushUndo();
    const baseDraft = this.historyIndex > -1 && this.historyDraft !== null ? this.historyDraft : this.state;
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
   * 采编（enter——恰 match 态动作）：预览转工作稿 + 清历史浏览账（挖掘
   * 34 轮：修前 historyIndex 不动——陈旧浏览会话残留使采编后 ↓ 走恢复腿
   * 以采前 draft 整替已采编稿〔undo 链不可回〕、↑ 续接错位锚；程序设值
   * 旁路统一挂点同律。esc 取消路不动——还原草稿 = 浏览预览态，续接语义
   * 保留）。
   */
  acceptHistorySearch(): void {
    if (this.search === null || this.search.status !== 'match') return;
    this.exitHistoryBrowsing(); // 清 search + 浏览账（只清账不还原——程序面语义优先）
  }

  /** 取消（esc）：还原搜索前真实草稿；若由历史浏览态进回搜，已回到浏览前底稿故连清浏览态 */
  cancelHistorySearch(): void {
    if (this.search === null) return;
    const draft = this.search.draft;
    this.search = null;
    if (this.historyIndex > -1 && this.historyDraft !== null) {
      this.historyIndex = -1;
      this.historyDraft = null;
    }
    this.state = structuredClone(draft);
    this.notify();
  }

  /**
   * 预览应用（updateSearchQuery / searchStep 共用——镜像 navigateHistory
   * 主体）：整体换行集替换、标记登记清空（登记↔行集一致律）、向旧光标归
   * 首 / 向新归末行尾。
   */
  private applySearchPreview(historyIndex: number, direction: -1 | 1): void {
    const text = this.history[historyIndex] ?? '';
    const lines = text.split('\n');
    this.state.lines = lines.length === 0 ? [''] : lines;
    this.state.markers = new Map();
    const goingOld = direction === -1;
    this.state.cursorLine = goingOld ? 0 : this.state.lines.length - 1;
    const target = this.state.lines[this.state.cursorLine] ?? '';
    this.setCursorCol(goingOld ? 0 : target.length);
    this.notify();
  }

  /** 是否在历史浏览态（↑ 触发判据之一） */
  isBrowsingHistory(): boolean {
    return this.historyIndex > -1;
  }

  /** 空框判（↑ 触发判据之一） */
  isEmpty(): boolean {
    return this.state.lines.length === 1 && this.state.lines[0] === '';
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

  /** 落位目标视觉行（sticky 列决策——显示列制；越界 no-op） */
  private moveToVisualLine(map: VisualSegment[], target: number): void {
    if (target < 0 || target >= map.length) return;
    const curIdx = this.currentVisualLine(map);
    const curVL = map[curIdx]!;
    const tgtVL = map[target]!;
    const curLine = this.state.lines[curVL.line] ?? '';
    // 源显示列（光标在本段内的显示列）
    const curCols = prefixDisplayWidth(curLine, this.state.cursorCol) - prefixDisplayWidth(curLine, curVL.startCol);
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
    const col = colAtDisplayColumn(tgtLine, tgtVL.startCol, wantCols);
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
