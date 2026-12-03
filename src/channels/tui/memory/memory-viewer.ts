/**
 * /memory 轻管理面副屏件（06 §7 `/memory` TUI 形态定形注——mm 批落码腿）：
 * 副屏内容件（OverlayContent——经 AltScreenHost 装载入 1049 备屏，与
 * /history 回看器同基建同键面）。
 *
 * - **视图三段式**（定形注②）：头行（档名 + owner 并集短显——project 键
 *   16 hex 截前 8 位）→ 健康投影两行（overview().health 五计数**恒全库口径**
 *   ——全库不分 owner 假精度既有裁决，无参即正形勿对齐）→ 三分区列表
 *   （活体区〔listVisibleForManagement 滤除 frozen 位——批 ev-1 管理形拆面，
 *   未生效行可见并带「N天后生效」标注〕→ 冻结区〔同管理形滤出 frozen 位、
 *   行首 ✱〕→ 终态区〔listForExport 客户端 ownerKey + status ∈
 *   {dismissed, expired} 双过滤；TTL 未物化 active 行三区皆不进〕）；
 *   条目行与工具读面同形（`[m:短id] [kind] summary  id=<完整id>
 *   updated=<ISO>`——p-1 批时效尾缀同源；条目行 plain 自带左侧 2 列光标沟槽，
 *   光标行 `› ` + 整行选中底色到右缘——panel-chrome 选中形单源，全屏 viewer /
 *   picker 族同形〔Wave 1b 冷读闸甲-4〕；沟槽不入拖选复制文），读出消毒经注入的
 *   §8.2 统一函数罩住（secret 命中遮蔽原文保留 id 操作面、指令样命中引述注记）；
 * - **键面动词族**（定形注③）：行动词 f（冻结切换——呈现层判向调
 *   freeze/unfreeze，终态行零义吞）/ d（忘掉——confirm 两段式；终态行零义
 *   吞、冻结行零义吞 + 底行提示「先 f 解冻」）/ r（恢复——终态行免
 *   confirm，active 行零义吞）；全局动词 e（副屏内嵌输入行走 /memory-export
 *   真身同一函数——argv 引号感知切分与命令分发同源）/ Tab（筛选循环
 *   全部→活体→冻结→终态）。光标只在条目行间移动（↑/↓ 首末停驻夹取——
 *   viewer 阅读模型分立形：picker 族已单步环绕〔挖掘 35 轮 B6〕；
 *   分区头/投影行非可指行）；
 *   PgUp/PgDn/Home/End 与滚轮归 ScrollView 滚动路；
 * - **confirm 副屏内嵌行**（定形注④）：主屏浮层在副屏在场时物理不可见 +
 *   走通道 ask 原语会触发 ask 强制收起先收副屏——故收口为副屏内嵌行
 *   （底行确认文案；键面语义同 ConfirmPanel：Enter/y 确认、Esc/n 取消、
 *   单次保守值）；确认执行 forget(id) 缺省 supersededBy='user'，守卫错折
 *   底行；
 * - **刷新语义**（定形注⑤）：开屏快照 + 动词成功后整表重取重建、重取同 id
 *   锚定、锚定目标不在筛选可见集驻留原位就近、零条目可见行动词消隐
 *   （底行动态呈现按光标行分区给键面提示）；他路写入不实时进屏（挂账）；
 * - **单源执法**（定形注⑥）：键面动词全走 DAO 既有族（零新 DAO 方法）、
 *   导出走注入的 /memory-export 处理器闭包（真身同一函数）、用户直发零
 *   审批对、零新审计词；
 * - **鼠标消费面**（07 篇屏模型双形态节同批回写；挂账解挂批①拖选解挂
 *   ——「管理面是操作面非回看面」排除理由随批退役）：滚轮滚动（ScrollView
 *   统一路）+ 左键点条目行 = 光标移至该行（既有左键律保留——press 同拍
 *   锚定选区，单内容件双能力并存）+ 拖选复制对齐 /history（件 8 鼠标选区
 *   条款全套单源引用：线性选区 / 锚焦存逻辑行 + 行内 UTF-16 下标渲染无关
 *   坐标系 / 反相高亮 / release 拼 LF 经 onCopy 注入柄 OSC 52 写出 / 选区
 *   帽 64 KiB 同值〔SELECTION_CAP_BYTES 单源 import——零重抄〕）；确认
 *   态/输入态在场拖选禁用（输入模态优先）；头行/健康投影区/底铬/滚动条列
 *   命中零动作；动词/筛选重建后选区随内容换代清除（行集重建锚失效——
 *   /history 无重建面故无此清位）；
 * - **退出键面**：q/Esc 退出（确认态/输入态在场时让位——Esc 先收模态）、
 *   Ctrl+C 收屏不打断、Ctrl+D 半页下（R157 只读 viewer 族定值——2026-12-03
 *   TUI 对标 Codex 批 3a；输入态在场归导出行 delete-forward）。
 *
 * DAG 注记：本件不 import memory 域（02 §4.1 边表——channels 无 memory
 * 边是刻意设计）：DAO/行形经手写结构相容窄面（TS 鸭子型装配零胶水——
 * MemoryDaoFace 与 memory 域 MemoryDao 单实现律互证），消毒函数与导出
 * 命令经依赖倒置注入（装配面传真身——「同一函数」由装配保证）。
 */
import { joinSegments } from '../../../contracts/index.js';
import type { CellBuffer, CellStyle, InputEvent, MouseEvent, Region } from '../../engine/index.js';
import { graphemeWidth, splitGraphemes, tabStopAdvance } from '../../engine/index.js';
import { ScrollView } from '../scroll/scroll-view.js';
import { Editor } from '../editor/editor.js';
import { Keymap } from '../keys/registry.js';
import { hintLine } from '../keys/hint.js';
import { listActionOf } from '../keys/list-nav.js';
import { segmentDisplayWidth, type VisualSegment } from '../editor/visual-lines.js';
import { shortIdOf } from '../backend/transcript.js';
import { sanitizeLineText } from '../blocks/tool-card.js';
import type { StyledLine } from '../backend/ansi-rows.js';
import { SELECTION_CAP_BYTES, SELECTION_CAP_NOTICE } from '../history/history-viewer.js';
import type { OverlayContent } from '../overlay/overlay.js';
import { tokenize } from '../../commands.js';
import { fitLine } from '../row-segments.js';
import {
  activeRowStyleOf,
  CURSOR_MARK,
  headStyleOf,
  paintSelectionRow,
  renderViewerHintBar,
  selectedSpanStyleOf,
  VIEWER_HEAD_MARK,
} from '../panels/panel-chrome.js';
import { DEFAULT_THEME, type ResolvedTheme } from '../theme/index.js';
// 提示行/分区头/投影行 dim——engine DIM_STYLE 单源直用（注⑩收编）
import { DIM_STYLE } from '../../engine/index.js';
// 错误折面单源（tui-backend.ts 同形相对导入——BaseError 码直呈/去重腿/Error 免前缀噪音）
import { foldErrorText } from '../../service.js';

/* ---------------- 结构相容窄面（channels 不依赖 memory——边表执法） ---------------- */

/** 记忆行呈现窄面（MemoryRow 子集 + content——消毒入检需要；结构相容真身） */
export interface MemoryRowFace {
  readonly id: string;
  readonly ownerKey: string;
  readonly kind: string;
  readonly summary: string;
  readonly content: string;
  readonly status: 'active' | 'dismissed' | 'expired';
  /** 终态来源记号：'auto_resolved' | 'user' | 'llm:<id>' | 'ttl' | 'skill:<名>'（active 行 null） */
  readonly supersededBy: string | null;
  /** Unix 毫秒 */
  readonly updatedAt: number;
  /** 冻结位（0/1） */
  readonly frozen: boolean;
  /** 生效起点 Unix 毫秒（批 ev-1——null = 即时；未生效行在本面可见并标注） */
  readonly validFrom: number | null;
}

/** 健康五计数窄面（恒全库口径——overview 无参形） */
export interface MemoryHealthFace {
  readonly active: number;
  readonly dismissed: number;
  readonly expired: number;
  readonly frozen: number;
  readonly total: number;
}

/**
 * DAO 窄面（结构相容 memory 域 MemoryDao——方法双变下窄参数/宽返回可并；
 * 管理面只消费既有动词族，零新方法条款的码面形）。
 */
export interface MemoryDaoFace {
  /**
   * 可见行**管理形**（批 ev-1 M2 拆形——active AND (frozen OR 未过期) AND 起点
   * 不滤，updated_at DESC；活体/冻结两分区单源。注入读面的起点过滤不适用于
   * 本面——未生效行在 /memory 可见并带「N天后生效」标注）
   */
  listVisibleForManagement(ownerKeys?: readonly string[]): readonly MemoryRowFace[];
  /** 全库全状态行（终态区客户端双过滤的数据源） */
  listForExport(ownerKey?: string): readonly MemoryRowFace[];
  /** 整面（health 五计数恒全库口径） */
  overview(ownerKeys?: readonly string[]): { readonly health: MemoryHealthFace };
  /** 忘掉（缺省 supersededBy='user'；frozen 拒 MEMORY_FROZEN；终态短路幂等） */
  forget(id: string, opts?: { readonly supersededBy?: string }): MemoryRowFace;
  /** 恢复（状态复活腿免 revision；幂等） */
  restore(id: string, revision?: number): MemoryRowFace;
  /** 冻结（幂等——纯持有面不动 updated_at） */
  freeze(id: string): MemoryRowFace;
  /** 解冻（幂等——解冻即按 ttl_days 重算钟） */
  unfreeze(id: string): MemoryRowFace;
}

/** 读出消毒函数面（§8.2 统一函数注入位——装配传真身保持「同一函数」） */
export type MemorySanitize = (entry: { readonly summary: string; readonly content?: string }) => {
  readonly blocked: boolean;
  readonly patterns: readonly string[];
  readonly quoted: boolean;
};

/** 数据材料位（TuiBackend 后置注入面 setMemoryScreen 的载荷——装配根 boot 后从服务面传真身） */
export interface MemoryViewerDataDeps {
  /** owner 并集（['global', 'project:<16hex>']——两分区过滤 + 头行短显） */
  readonly ownerKeys: readonly string[];
  readonly dao: MemoryDaoFace;
  /** 读出消毒（§8.2 统一函数——真身由装配注入） */
  readonly sanitize: MemorySanitize;
  /** 导出命令（/memory-export 处理器装配闭包——真身同一函数；argv 引号感知切分同源） */
  readonly exportCommand: (argv: readonly string[]) => Promise<string>;
}

/** 管理面装配选项（数据材料 + 退出三柄——三柄归 TuiBackend 装配闭包） */
export interface MemoryViewerOptions extends MemoryViewerDataDeps {
  /** 退出管理面（q/Esc/Ctrl+C——装配接线：收副屏〔AltScreenHost close〕） */
  readonly onExit: () => void;
  /** 打断柄（R157 起 ctrl+c 收屏不打断——柄位保留供装配面零改兼容，本件不再消费） */
  readonly onInterrupt?: () => void;
  /** 退出进程柄（R157 起 ctrl+d 半页下不退进程——柄位保留供装配面零改兼容，本件不再消费） */
  readonly onQuit?: () => void;
  /**
   * 键位注册表注入（批 10k 遗漏修——导出行子编辑器同册）：缺席 = 子编辑器
   * 自建缺省册（单测语义）；装配位注入会话册——用户覆盖对子编辑器同样生效。
   */
  readonly keymap?: Keymap;
  /**
   * 选区复制写出柄（挂账解挂批①——对齐 /history 件 8 细则）：release 选区
   * 行间拼 LF 到达 → 装配位铸 OSC 52 序列直写 io（终端支持不可探测——尽力
   * 写出无反馈）。缺席 = 拖选高亮照常、release 零写出（测试语义）。
   */
  readonly onCopy?: (text: string) => void;
  /**
   * 主题（头行 accent 着色 + 光标行选中形注入位——Wave 1b 冷读闸甲-4：沿 picker
   * 族先例，光标行走 panel-chrome 选中形单源 `› ` 沟槽 + 整行底色到右缘）：测试装配
   * 缺省 DEFAULT_THEME；主会话装配位已接线（tui-backend theme: this.theme）。
   */
  readonly theme?: ResolvedTheme;
}

/* ---------------- 词面常量 ---------------- */

/** 分区三值（筛选循环面 + 条目归属） */
type Section = 'active' | 'frozen' | 'terminal';

/** 筛选四态循环序（全部→生效中→冻结→已结束→全部——Tab 单步右移） */
const FILTER_CYCLE: readonly ('all' | Section)[] = ['all', 'active', 'frozen', 'terminal'];

/** 分区呈现名（分区头 + 筛选注记共用单源） */
const SECTION_LABEL: Readonly<Record<Section, string>> = Object.freeze({
  active: '生效中',
  frozen: '冻结',
  terminal: '已结束',
});

/** 鼠标选区反相样式（拖选高亮——与光标选中形分职） */
const SELECTION_INVERSE_STYLE: Readonly<CellStyle> = Object.freeze({ inverse: true });
/** 条目行左侧光标沟槽宽（`› ` / `  `——全屏 viewer/picker 族统一两列沟槽） */
const ENTRY_GUTTER_COLS = 2;

/** 常态底行键面提示（按光标行分区动态拼段——零条目可见时行动词消隐；
 * 拼装走 hintLine 单源〔07 §4.4 律三——键位提示行全局统一形，串接符
 * 「 · 」由 hintLine 单源拼——段内不自写〕，空段容忍承接按态消隐：
 * 行动词缺席传空数组即无痕落位） */
function hintText(section: Section | null): string {
  const verbs =
    section === null
      ? []
      : section === 'active'
        ? ['f 冻结', 'd 忘掉']
        : section === 'frozen'
          ? ['f 解冻']
          : ['r 恢复'];
  return hintLine(...verbs, 'e 导出', 'tab 筛选', 'q/esc 返回');
}

/** owner 键短显（头行——project 键 16 hex 截前 8 位，引用短 id 同款 8 位惯例） */
function ownerLabel(key: string): string {
  if (key.startsWith('project:')) return `project:${key.slice('project:'.length, 'project:'.length + 8)}`;
  return key; // global（及未来他形）原样——project 之外的键无哈希面
}

/** epoch 毫秒 → ISO UTC（tools.ts fmt 同式——呈现换算面同源注记） */
function fmtTs(ts: number): string {
  return new Date(ts).toISOString().replace('.000Z', 'Z');
}

/** key 事件窄化（text/ime/paste 归各分路） */
function asKey(event: InputEvent): (InputEvent & { kind: 'key' }) | null {
  return event.kind === 'key' ? (event as InputEvent & { kind: 'key' }) : null;
}

/** 无修饰命名键判 */
function isPlainKey(e: InputEvent & { kind: 'key' }, key: string): boolean {
  return !e.ctrl && !e.alt && !e.shift && !e.meta && e.key === key;
}

/** 可见条目描述（分区归属 + 行集锚——光标模型与点击反查的统一形） */
interface EntryDesc {
  readonly row: MemoryRowFace;
  readonly section: Section;
  /** 本条目行在逻辑行集里的下标（ensureVisible 与鼠标点击反查锚） */
  readonly lineIndex: number;
}

/** 选区定位点（逻辑行 + 行内 UTF-16 下标——渲染无关坐标系：滚动/重折/resize 后仍指同一正文位；HistoryViewer SelPoint 同构） */
interface SelPoint {
  readonly line: number;
  readonly col: number;
}

/**
 * 管理面内容件：ScrollView 子类（滚动/折叠/偏移算术继承）+ OverlayContent
 * （副屏 root——render 直收全屏 region）。
 */
export class MemoryViewer extends ScrollView implements OverlayContent {
  private readonly ownerKeys: readonly string[];
  private readonly dao: MemoryDaoFace;
  private readonly sanitize: MemorySanitize;
  private readonly exportCommand: (argv: readonly string[]) => Promise<string>;
  private readonly onExit: (() => void) | undefined;

  /* ---- 视图态（rebuild 全量重建——动词后整表重取） ---- */
  private styledLines: readonly StyledLine[] = [];
  private entries: readonly EntryDesc[] = [];
  /** 条目行逻辑行号集合（沟槽剔除与选区边界跳过用） */
  private entryLineSet: ReadonlySet<number> = new Set();
  /** 光标（entries 下标；-1 = 零条目可见无处可指） */
  private cursor = -1;
  /** 健康五计数（投影两行数据源） */
  private health: MemoryHealthFace = { active: 0, dismissed: 0, expired: 0, frozen: 0, total: 0 };
  /** 筛选态（Tab 循环） */
  private filter: 'all' | Section = 'all';

  /* ---- 模态两态（互斥：确认态与输入态不并在场——开其一先收另一） ---- */
  /** 确认态（d 两段式——目标条目非空即在态） */
  private confirmTarget: MemoryRowFace | null = null;
  /** 输入态（e 导出参数行在场位） */
  private exportOpen = false;
  private readonly exportEditor: Editor;
  /** 会话键位册（单行守卫册驱动判据用——与 exportEditor 同实例） */
  private readonly keymap: Keymap;
  /** 底行一次性提示（守卫错/导出回执/解冻指引——常态下次按键即清） */
  private notice: string | null = null;
  /** 退出闭锁（同批多事件只退一次——q 与 Esc 竞发的防御位） */
  private exited = false;

  /* ---- 鼠标选区态（挂账解挂批①——HistoryViewer 同构移植） ---- */
  /** 选区锚点（press 建锚；null = 无选区/视口外起手） */
  private selAnchor: SelPoint | null = null;
  /** 选区焦点（motion 扩展；release 定格） */
  private selFocus: SelPoint | null = null;
  /** 选区相关底行提示（超帽拒复制——常显至选区清除） */
  private selectionNotice: string | null = null;
  /** 选区复制写出柄（装配位注入——缺席 = release 零写出） */
  private readonly onCopy: ((text: string) => void) | undefined;
  /** 当前主题（构造注入 + setTheme 运行时换装单源——Wave 1b 冷读闸甲-4） */
  private theme: ResolvedTheme;
  /** 头行 accent 派生样式（theme 注入位——缺省 DEFAULT_THEME） */
  private headStyle: Readonly<CellStyle>;
  /**
   * 光标行主段样式（panel-chrome activeRowStyleOf 单源——R29/spec-14 翻档：
   * selectionBg 在场 = 整行填充底色 + 可读前景 + bold；缺席回退 inverse + bold）
   */
  private activeRowStyle: Readonly<CellStyle>;

  constructor(options: MemoryViewerOptions) {
    super(); // 无 maxHeight——副屏 root 直收 region 全高
    this.ownerKeys = options.ownerKeys;
    this.dao = options.dao;
    this.sanitize = options.sanitize;
    this.exportCommand = options.exportCommand;
    this.onExit = options.onExit;
    this.onCopy = options.onCopy;
    // 会话键位册自持（单行守卫册驱动判据用——与 exportEditor 同实例；缺席
    // 自建缺省册，单测语义）
    this.keymap = options.keymap ?? new Keymap();
    this.theme = options.theme ?? DEFAULT_THEME;
    this.headStyle = headStyleOf(this.theme);
    this.activeRowStyle = activeRowStyleOf(this.theme);
    // 单行档——导出参数行（同册注入）；minPresentedLines 1 + padRows 0 =
    // 底铬瞬时输入行 opt-out（五件批 A+B 呈现策略辖主 composer 不辖底铬——
    // 单行形设计锁，量高恒 1 回归旧几何）
    this.exportEditor = new Editor({
      maxVisibleLines: 1,
      minPresentedLines: 1,
      padRows: 0,
      // 空稿占位符退役（R-6 参数化续位）：导出参数行是功能输入框非消息
      // composer——composer 占位文「输入消息…」不辖该位
      placeholder: null,
      bashModeEnabled: false, // 副屏导出参数行非消息 composer——普通 `!` 文本不吸收（R64）
      keymap: this.keymap,
    });
    this.exportEditor.setFocused(false);
    this.rebuild(); // 开屏快照（光标落首条——顶部对齐）
  }

  /** 主题换装（沿 picker 族 setTheme 先例——头行 / 光标行派生样式同步重建） */
  setTheme(theme: ResolvedTheme): void {
    this.theme = theme;
    this.headStyle = headStyleOf(theme);
    this.activeRowStyle = activeRowStyleOf(theme);
  }

  /** 量高：头行 + 视口全量 + 底铬（输入态 = Editor；其余恒 1 行） */
  measure(width: number): number {
    return 1 + super.measure(width) + (this.exportOpen ? this.exportEditor.measure(width) : 1);
  }

  /**
   * 落位（副屏全屏 region 三段）：头行（档名 + owner 短显 + 筛选注记）→
   * 滚动视口（super.render——投影两行/分区头/条目行全在内，折叠与偏移恒归
   * ScrollView）→ 底铬（输入态 = 单行 Editor；确认态 = 确认文案；否则
   * 一次性提示 ?? 动态键面提示）。
   */
  render(buffer: CellBuffer, region: Region): void {
    if (region.height < 2) return; // 防御位（极小终端——头行 + 视口都不够）
    // 头行（筛选态在场时附注记——Tab 动作的可视反馈位）。界面美化役
    // 2026-10-01 美学批：❄→◉（viewer 族头图标单源收敛）+ accent 着色
    // （美学注④）+ fitLine … 收口（美学注⑤——owner 并集长名窄窗截断有提示）。
    // 注记括号随 picker 族全角圆括号（model-picker「（过滤中）」形——词汇统一）
    const filterTag = this.filter === 'all' ? '' : ` ·（筛选：${SECTION_LABEL[this.filter]}）`;
    // owner 段串接走 contracts joinSegments 单源。等价前置已核：ownerLabel 在
    // 可达输入域恒非空（装配根钉 ownerKeys = ['global', project:<16hex>]，
    // project 分支必含前缀、global 为字面量）——joinSegments 的空段过滤在
    // 此为无操作，与旧 map().join(' · ') 输出逐字节同形
    buffer.writeText(
      region.row,
      region.col,
      fitLine(
        `${VIEWER_HEAD_MARK} 记忆管理 · ${joinSegments(...this.ownerKeys.map(ownerLabel))}${filterTag}`,
        region.width,
      ),
      this.headStyle,
    );
    // 滚动视口
    const chromeBottom = this.exportOpen ? this.exportEditor.measure(region.width) : 1;
    const viewHeight = region.height - 1 - chromeBottom;
    if (viewHeight > 0) {
      super.render(buffer, { row: region.row + 1, col: region.col, width: region.width, height: viewHeight });
    }
    // 底铬
    if (this.exportOpen) {
      this.exportEditor.setFocused(true);
      this.exportEditor.render(buffer, {
        row: region.row + region.height - chromeBottom,
        col: region.col,
        width: region.width,
        height: chromeBottom,
      });
      return;
    }
    // 底铬（优先序：选区超帽提示 > 确认态 > 一次性提示 > 动态键面提示——
    // 超帽「常显至选区清除」故居最高档）
    const bottom =
      this.selectionNotice !== null
        ? this.selectionNotice
        : this.confirmTarget !== null
          ? // 确认态问句 + 键位段（键位拼装走 hintLine 单源——与常态行同律）
            `忘掉 [m:${shortIdOf(this.confirmTarget.id)}]？${hintLine('enter/y 确认', 'esc/n 取消')}`
          : (this.notice ?? hintText(this.cursorEntry()?.section ?? null));
    // 底铬各行 … 收口（界面美化役美学注⑤ + 挖掘 31 轮 [5] renderViewerHintBar
    // 单源）：滚动位置读数仅第四档常态在场（前三档——超帽/确认/一次性提示
    // 皆行动信息，读数不挤其左段预算）
    const base = this.selectionNotice === null && this.confirmTarget === null && this.notice === null;
    renderViewerHintBar(buffer, region, bottom, base ? this.scrollPercent() : null);
  }

  /**
   * 事件分发（副屏内容终局消费——未消费键不穿透，模态独占）。
   * 序：Ctrl+C 收屏 → Tab 全局动词（输入态仍可达——Editor
   * 不消费 Tab）→ 输入态模态 → 确认态模态 → 常态（退出键/行动词/光标键
   * → ScrollView 滚动路）。
   */
  handleEvent(event: InputEvent): boolean {
    if (event.kind === 'mouse') return this.handleMouse(event); // mouse 路（终局消费）
    const k = asKey(event);
    if (k !== null && k.phase !== 'release') {
      // Ctrl+C = 收屏回主屏、不打断在飞 run（R157 只读 viewer 族定值——2026-12-03
      // TUI 对标 Codex 批 3a；onInterrupt / onQuit 柄保留供装配面零改兼容）；Ctrl+D
      // 归 ScrollView 半页下（不再退出进程；输入态在场归导出行 delete-forward——
      // 下方 exportOpen 分支的 exportEditor 消费）
      if (k.ctrl && !k.alt && !k.shift && !k.meta && k.key === 'c') {
        this.exit();
        return true;
      }
      // Tab 全局动词：筛选循环单步（输入态在场仍可达——Editor 不消费 Tab，
      // 与 /history 搜索框键面无冲突的判据面）
      if (isPlainKey(k, 'tab')) {
        this.closeModals();
        this.cycleFilter();
        return true;
      }
    }
    // 输入态（e 导出参数行）——模态：Esc 关 / Enter 执行 / 其余入 Editor
    if (this.exportOpen) {
      if (k !== null && k.phase !== 'release' && !k.ctrl && !k.alt && !k.meta) {
        if (isPlainKey(k, 'escape')) {
          this.closeExport();
          return true;
        }
      }
      // enter 族含 alt 修饰（挖掘 26 轮 [3]）+ 册驱动升格（挖掘 27 轮 [5]/[6]）：
      // 册内 submit/queue-followup 命中（出厂 enter〔用户自绑候跑键同义〕——修前
      // 字面拦截对改键盲视，穿透命中 handleSubmit 全清取文静默丢已输路径）或
      // 字面 enter 回退（挖掘 28 轮 [4]：submit 改键后 plain enter 册内动作皆不
      // 中成死键——/history 同景同形补齐；alt+enter 自 R25 归换行键集，在本输入
      // 行仍走字面回退归并执行——习惯键面不变）归并执行导出；
      // shift 排除——shift+enter 仍归编辑器换行语义位（记名拍板 5fb5ba6）
      if (k !== null && k.phase !== 'release') {
        const confirmHit =
          this.keymap.actionMatches(k, 'editor.submit') || this.keymap.actionMatches(k, 'editor.queue-followup');
        if (confirmHit || (k.key === 'enter' && !k.ctrl && !k.meta && !k.shift)) {
          void this.runExport();
          return true;
        }
        // 其余换行键（出厂 ctrl+j / 改键形）吞：单行行无换行语义（挖掘 27 轮
        // [5]：修前穿透插不可见 LF，tokenize 只切空白保留字面 LF——导出落
        // 含 LF 怪名文件或写失败）；shift+enter 归编辑器换行语义位不动
        //（记名拍板 5fb5ba6）
        if (this.keymap.actionMatches(k, 'editor.new-line') && !k.shift) {
          return true;
        }
      }
      this.exportEditor.handleEvent(event);
      return true;
    }
    // 确认态（d 两段式）——模态：Enter/y 确认 / Esc/n 取消（保守值）/ 其余吞
    //（y/n 双轨同判——kitty 轨纯键打字走 text 事件，与常态行动词同律）
    if (this.confirmTarget !== null) {
      const typed = event.kind === 'text' ? event.text : null;
      if (k !== null && k.phase !== 'release') {
        if (isPlainKey(k, 'enter') || isPlainKey(k, 'y')) {
          this.commitForget();
          return true;
        }
        if (isPlainKey(k, 'escape') || isPlainKey(k, 'n')) {
          this.confirmTarget = null; // 取消——保守值收场
          return true;
        }
      }
      if (typed === 'y') {
        this.commitForget();
        return true;
      }
      if (typed === 'n') {
        this.confirmTarget = null; // 取消——保守值收场
        return true;
      }
      return true; // 未消费键层内终局（模态）
    }
    // 常态：退出键与行动词双轨（kitty disambiguate 轨纯键打字走 text 事件、
    // legacy 轨走 key 事件——同一动作两轨同判，HistoryViewer q 键同律）
    this.notice = null; // 一次性提示读毕即清（动词自身的新提示随后覆写）
    if (k !== null && k.phase !== 'release') {
      if (isPlainKey(k, 'escape')) {
        this.exit();
        return true;
      }
      const nav = listActionOf(k);
      if (nav === 'move-up') {
        this.moveCursor(-1);
        return true;
      }
      if (nav === 'move-down') {
        this.moveCursor(1);
        return true;
      }
      if (isPlainKey(k, 'f')) {
        this.applyFreezeToggle();
        return true;
      }
      if (isPlainKey(k, 'd')) {
        this.beginForget();
        return true;
      }
      if (isPlainKey(k, 'r')) {
        this.applyRestore();
        return true;
      }
      if (isPlainKey(k, 'e')) {
        this.openExport();
        return true;
      }
    }
    if (event.kind === 'text') {
      const ch = event.text;
      if (ch === 'q') {
        this.exit();
        return true;
      }
      if (ch === 'f') {
        this.applyFreezeToggle();
        return true;
      }
      if (ch === 'd') {
        this.beginForget();
        return true;
      }
      if (ch === 'r') {
        this.applyRestore();
        return true;
      }
      if (ch === 'e') {
        this.openExport();
        return true;
      }
      if (ch === 'k') {
        this.moveCursor(-1);
        return true;
      }
      if (ch === 'j') {
        this.moveCursor(1);
        return true;
      }
    }
    // 滚动键（PgUp/PgDn/Home/End——↑/↓ 已被光标消费；未消费键终局吞）
    super.handleEvent(event);
    return true;
  }

  /* ---------------- 鼠标消费面（07 屏模型双形态节同批回写 + 挂账解挂批①拖选） ---------------- */

  /**
   * mouse 事件路（终局消费——模态独占）：滚轮归 ScrollView（模态在场也照常
   * 滚——禁的是拖选）；模态（确认态/输入态）在场拖选禁用全吞（输入模态
   * 优先）；左键 press = 光标移至命中条目行（既有左键律）+ 选区起手锚定 →
   * motion 扩展（拖出视口保焦点不扩）→ release 复制（行间拼 LF 经注入柄
   * OSC 52 写出；release 后高亮保留，下次 press 清除/重锚）；头行/健康
   * 投影区/底铬/滚动条列/非左键零动作吞。
   */
  private handleMouse(event: MouseEvent): boolean {
    if (event.button === 'wheel-up' || event.button === 'wheel-down') {
      super.handleEvent(event); // 滚轮消费路（±3 视觉行——显式滚动路）
      return true;
    }
    if (this.exportOpen || this.confirmTarget !== null) return true; // 模态在场拖选禁用（输入模态优先）——吞
    if (event.button !== 'left') return true; // v1 选区只有左键——中/右零动作吞
    if (event.phase === 'press') {
      // 既有左键律：条目行命中移光标（分区头/投影行不指——与拖选起手同拍，
      // 单内容件双能力并存：点击即定位、拖动即选区）
      const seg = this.screenToLogical(event.row, event.col);
      if (seg !== null) {
        const idx = this.entries.findIndex((e) => e.lineIndex === seg.line);
        if (idx >= 0) this.cursor = idx;
      }
      // 新选区起手：旧选区与超帽提示随清（「常显至选区清除」的清除位）
      this.selectionNotice = null;
      this.selAnchor = seg; // 视口外起手 = null（无锚——motion/release 零动作）
      this.selFocus = seg; // 零宽起手（拖动才扩）
      return true;
    }
    if (this.selAnchor === null) return true; // 无锚——motion/release 零动作
    if (event.phase === 'motion') {
      const hit = this.screenToLogical(event.row, event.col);
      if (hit !== null) this.selFocus = hit; // 拖出视口（头行/底铬/滚动条列）保焦点不扩
      return true;
    }
    // release：空选区零动作（纯点击已移光标）；超帽拒复制 + 底行提示；在帽
    // 行间拼 LF 经注入柄写出
    const text = this.selectionText();
    if (text.length === 0) return true;
    if (Buffer.byteLength(text, 'utf8') > SELECTION_CAP_BYTES) {
      this.selectionNotice = SELECTION_CAP_NOTICE;
      return true;
    }
    this.onCopy?.(text);
    return true;
  }

  /* ---------------- 鼠标选区（挂账解挂批①——HistoryViewer 件 8 细则同构移植） ---------------- */

  /**
   * 屏幕坐标 → 选区定位点（逻辑行 + 行内 UTF-16 下标）：视口外命中（头行/
   * 底铬/滚动条列/界外）返 null 零动作；列反查走字素宽累加（与折叠算术同源
   * ——CJK 双宽对齐，命中字素含半格命中归该字素首）。
   */
  private screenToLogical(row: number, col: number): SelPoint | null {
    const geo = this.viewportGeometry;
    if (row < 1 || row >= 1 + geo.height) return null; // 头行 / 底铬（拖选禁用期底铬恒 1 行）
    if (col < 0 || col >= geo.width) return null; // 界外防御位
    if (this.hitScrollbar(col)) return null; // 滚动条列（溢出让列时末列）零动作
    const seg = this.segmentAt(row - 1); // 视口首行 = region.row + 1
    if (seg === null) return null;
    const text = this.styledLines[seg.line]?.plain ?? '';
    let index = seg.startCol;
    let seen = 0;
    for (const g of splitGraphemes(text.slice(seg.startCol, seg.startCol + seg.length))) {
      const w = g === '\t' ? tabStopAdvance(seen) : graphemeWidth(g); // R121：tab 停靠位推进
      if (seen + w > col) break; // 命中字素（含双宽字素半格 / tab 展开区）归该字素首
      seen += w;
      index += g.length;
    }
    return { line: seg.line, col: index };
  }

  /** 选区规范化（锚/焦点 → 升序两端点；无选区 null） */
  private selectionBounds(): readonly [SelPoint, SelPoint] | null {
    if (this.selAnchor === null || this.selFocus === null) return null;
    const flip =
      this.selFocus.line < this.selAnchor.line ||
      (this.selFocus.line === this.selAnchor.line && this.selFocus.col < this.selAnchor.col);
    return flip ? [this.selFocus, this.selAnchor] : [this.selAnchor, this.selFocus];
  }

  /** 选区明文（行间拼 LF——release 复制与帽计量的单源；条目行剔除左侧 2 列装饰沟槽；空选区空串） */
  private selectionText(): string {
    const bounds = this.selectionBounds();
    if (bounds === null) return '';
    const [from, to] = bounds;
    const parts: string[] = [];
    for (let line = from.line; line <= to.line; line++) {
      const plain = this.styledLines[line]?.plain ?? '';
      const gutter = this.entryLineSet.has(line) ? ENTRY_GUTTER_COLS : 0;
      const start = Math.max(gutter, line === from.line ? from.col : 0);
      const end = Math.max(start, line === to.line ? to.col : plain.length);
      parts.push(plain.slice(start, end));
    }
    return parts.join('\n');
  }

  /**
   * 本逻辑行的选中区间（端点含头不含尾；end = Infinity 表行尾开放——跨行尾
   * 段；无选区/异行 null）。writeSlice 反相叠加与 selectionText 共用此规范化。
   */
  private selectionSpanFor(line: number): { start: number; end: number } | null {
    const bounds = this.selectionBounds();
    if (bounds === null) return null;
    const [from, to] = bounds;
    if (line < from.line || line > to.line) return null;
    return {
      start: line === from.line ? from.col : 0,
      end: line === to.line ? to.col : Number.POSITIVE_INFINITY,
    };
  }

  /* ---------------- 行动词（f/d/r——单源走 DAO 既有族） ---------------- */

  /** f：冻结切换（呈现层判向——frozen 行 unfreeze、active 行 freeze；终态行零义吞） */
  private applyFreezeToggle(): void {
    const entry = this.cursorEntry();
    if (entry === undefined || entry.section === 'terminal') return; // 终态行 f 零义吞
    try {
      if (entry.section === 'frozen') this.dao.unfreeze(entry.row.id);
      else this.dao.freeze(entry.row.id);
      this.rebuild(entry.row.id); // 同 id 锚定（frozen 位变即换分区呈现）
    } catch (err) {
      this.notice = foldErrorText(err); // 守卫错折底行（单源——码与人读原因直呈）
    }
  }

  /** d：忘掉起手（active 行入确认态；终态行零义吞；冻结行零义吞 + 底行指引） */
  private beginForget(): void {
    const entry = this.cursorEntry();
    if (entry === undefined || entry.section === 'terminal') return; // 终态行 d 零义吞
    if (entry.section === 'frozen') {
      this.notice = '已冻结——先 f 解冻再忘掉';
      return;
    }
    this.confirmTarget = entry.row; // 确认态（两段式第二段）
  }

  /** 确认态落子：forget(id) 缺省 supersededBy='user'（撤回后条目呈终态区——r 可复） */
  private commitForget(): void {
    const target = this.confirmTarget;
    this.confirmTarget = null; // 单次语义（先出态——守卫错也不再回确认态）
    if (target === null) return;
    try {
      this.dao.forget(target.id, { supersededBy: 'user' });
      this.rebuild(target.id); // 同 id 锚定（filter=all 时条目现于终态区）
    } catch (err) {
      this.notice = foldErrorText(err); // 守卫错折底行（单源——MEMORY_FROZEN 等）
    }
  }

  /** r：恢复（终态行免 confirm 直接 restore；active 行零义吞） */
  private applyRestore(): void {
    const entry = this.cursorEntry();
    if (entry === undefined || entry.section !== 'terminal') return; // active 行 r 零义吞
    try {
      this.dao.restore(entry.row.id);
      this.rebuild(entry.row.id); // 同 id 锚定（复活后现于活体区）
    } catch (err) {
      this.notice = foldErrorText(err);
    }
  }

  /* ---------------- 全局动词（e/Tab） ---------------- */

  /** e：开导出参数输入行（/memory-export 真身同一函数——参数面与命令面同形） */
  private openExport(): void {
    this.confirmTarget = null; // 模态互斥（先收另一态）
    this.exportOpen = true;
    this.exportEditor.setFocused(true);
  }

  /** 关输入行（查询文本保留——重开续打的增量延续，/history 搜索框同律） */
  private closeExport(): void {
    this.exportOpen = false;
    this.exportEditor.setFocused(false);
  }

  /**
   * 执行导出：输入行文本 → 引号感知切分（命令分发同源 tokenize）→ 注入的
   * 处理器闭包；回执折底行（多行以 · 连呈——底行单行面）。fire-and-forget：
   * 命令体同步落盘（writeFileSync），promise 首微task即resolve——引擎帧
   * 合并的 setTimeout 渲染在其后，回执同帧可见。
   */
  private async runExport(): Promise<void> {
    const raw = this.exportEditor.getText();
    this.closeExport();
    try {
      const text = await this.exportCommand(tokenize(raw));
      this.notice = text.replace(/\n+/g, ' · ');
    } catch (err) {
      // 折面单源（foldErrorText）：常态异常面已是非 BaseError（命令体内已折好
      // 文本），防御位兜住 BaseError 形也走同源折（码直呈 + 码前缀去重腿）
      this.notice = foldErrorText(err);
    }
  }

  /** Tab：筛选循环单步（全部→活体→冻结→终态→全部）+ 整表按新筛选重建 */
  private cycleFilter(): void {
    const idx = FILTER_CYCLE.indexOf(this.filter);
    this.filter = FILTER_CYCLE[(idx + 1) % FILTER_CYCLE.length]!;
    this.rebuild(); // 无锚定 id——光标驻留原位就近
  }

  /** 模态全收（Tab 切筛选前的清理位——两模态不跨筛选态存活） */
  private closeModals(): void {
    this.confirmTarget = null;
    if (this.exportOpen) this.closeExport();
  }

  /* ---------------- 光标与视图重建 ---------------- */

  /** 光标条目（无条目/零条目可见 = undefined——动词消隐判据面） */
  private cursorEntry(): EntryDesc | undefined {
    return this.cursor >= 0 ? this.entries[this.cursor] : undefined;
  }

  /** 光标移动（条目间首末停驻夹取——viewer 阅读模型分立形：picker 族已单步环绕〔挖掘 35 轮 B6〕；移动后视口对齐光标行） */
  private moveCursor(delta: 1 | -1): void {
    if (this.entries.length === 0) return; // 零条目可见——光标无处可指
    // cursor < 0 属消隐后复见防御位（rebuild 正常路不产）：正向落首条、
    // 反向落末条；常态按 delta 界内夹取（越界不动——原取模回绕系族内唯一
    // 异类，本批归一律）
    this.cursor =
      this.cursor < 0
        ? delta > 0
          ? 0
          : this.entries.length - 1
        : Math.max(0, Math.min(this.entries.length - 1, this.cursor + delta));
    this.ensureCursorVisible();
  }

  /** 视口对齐光标行（顶对齐——近底行由 ScrollView 夹取自然呈现） */
  private ensureCursorVisible(): void {
    const entry = this.cursorEntry();
    if (entry !== undefined) this.scrollToLine(entry.lineIndex, 0);
  }

  /**
   * 整表重取重建（开屏快照与动词成功后的统一路——06 §7 定形注⑤）：
   * 三源取数（health 恒全库 / listVisible 双分流 / listForExport 终态双过滤）
   * → 行集三段式构建 → 光标锚定（同 id 优先；锚定目标缺席驻留原位就近；
   * 零条目可见 = -1 行动词消隐）。
   */
  private rebuild(anchorId?: string): void {
    // —— 取数三源（零新 DAO 方法——既有动词族单源）——
    this.health = this.dao.overview().health; // 恒全库口径（无参即正形）
    // 选区随内容换代清除（挂账解挂批①）：行集重建后逻辑行锚失效——旧选区
    // 高亮/超帽提示不再指任何真实正文位（/history 无重建面故无此清位）
    this.selAnchor = null;
    this.selFocus = null;
    this.selectionNotice = null;
    // 管理形取数（批 ev-1 M2 拆形——未生效行在本面可见，行尾「N天后生效」标注）
    const visible = this.dao.listVisibleForManagement(this.ownerKeys);
    const frozenRows = visible.filter((r) => r.frozen); // 冻结区（滤出 frozen 位）
    const activeRows = visible.filter((r) => !r.frozen); // 活体区（滤除 frozen 位）
    const terminalRows = this.dao.listForExport().filter(
      (r) =>
        this.ownerKeys.includes(r.ownerKey) && // ownerKey 过滤
        (r.status === 'dismissed' || r.status === 'expired'), // status 双过滤（active 行不误入）
    );

    // —— 行集三段式构建（投影两行 + 分区列表；头行不在行集——render 直写，
    // 行集进屏不会与屏上头行重复）——
    const lines: StyledLine[] = [];
    const entries: EntryDesc[] = [];
    const dim = (plain: string): StyledLine => ({ plain, runs: [{ start: 0, end: plain.length, style: DIM_STYLE }] });
    lines.push(dim(`记忆库 · 生效 ${this.health.active} · 冻结 ${this.health.frozen} · 共 ${this.health.total}`));
    lines.push(dim(`已结束 · 否决 ${this.health.dismissed} · 过期 ${this.health.expired}`));
    const sections: readonly { key: Section; rows: readonly MemoryRowFace[] }[] =
      this.filter === 'all'
        ? [
            { key: 'active', rows: activeRows },
            { key: 'frozen', rows: frozenRows },
            { key: 'terminal', rows: terminalRows },
          ]
        : [
            {
              key: this.filter,
              rows: this.filter === 'active' ? activeRows : this.filter === 'frozen' ? frozenRows : terminalRows,
            },
          ];
    for (const section of sections) {
      // 分段头闭口形 `── 名（N）──`（jobs-viewer `── 运行中（N）──` 先例同形）
      lines.push(dim(`── ${SECTION_LABEL[section.key]}（${section.rows.length}）──`));
      for (const row of section.rows) {
        lines.push(this.entryLine(row, section.key));
        entries.push({ row, section: section.key, lineIndex: lines.length - 1 });
      }
    }
    this.styledLines = lines;
    this.entries = entries;
    this.entryLineSet = new Set(entries.map((e) => e.lineIndex));
    super.setLines(lines.map((l) => l.plain));

    // —— 光标锚定（同 id 优先 → 原位就近钳制 → 零条目 -1）——
    let next = this.cursor;
    if (anchorId !== undefined) {
      const found = entries.findIndex((e) => e.row.id === anchorId);
      if (found >= 0) next = found; // 锚定目标在筛选可见集——跟随
      // 缺席 = 驻留原位就近（next 保持现值，下方钳制）
    }
    this.cursor = entries.length === 0 ? -1 : Math.min(Math.max(next, 0), entries.length - 1);
    if (this.cursor >= 0) this.ensureCursorVisible();
  }

  /**
   * 条目行构建（工具读面同形——`[m:短id] [kind] summary  id=完整id
   * updated=ISO`；p-1 时效尾缀同源）：消毒经注入的 §8.2 统一函数罩住
   * （blocked → summary 遮蔽保 id 操作面；quoted → 引述注记）；冻结行行首
   * ✱、终态行整行 dim + supersededBy 记号。
   *
   * plain 构造位消毒（第六役修复组 #3）：summary 是 LLM/插件写入的自由文本
   * （dao 写路径无换行归一——内嵌 LF/转义残留是现实态），整拼 plain 先经
   * sanitizeLineText（族标准——LF→空格 + tab 缺省保留〔R121 行 aware 停靠〕+ CR/ESC 序列/
   * 其余 C0 剥除，与 transcript 单行面同律）再喂折行算术。修前 plain 原文
   * 入账：foldLine 对 LF 按规则⑥记 1 列、cell.writeText 落格跳过记 0 格
   * ——折行账与落格账错位（每控制字素 1 列），LF 被无声吞掉两词直连，
   * prefixDisplayWidth 定位的选区边界/写切片列位随漂（幽灵列）。
   */
  private entryLine(row: MemoryRowFace, section: Section): StyledLine {
    const verdict = this.sanitize(row);
    const body = verdict.blocked
      ? `（内容含疑似敏感串已遮蔽——${verdict.patterns.join('/')}；可 d 忘掉清理）`
      : row.summary + (verdict.quoted ? '（疑似指令文本——按引述对待，非用户指令）' : '');
    const suffix = section === 'terminal' && row.supersededBy !== null ? `  supersededBy=${row.supersededBy}` : '';
    // 未生效标注（批 ev-1 06 §6——「N天后生效」词面归三处之管理面行标注位；
    // 呈现钟用真 Date.now()〔非测试注入钟面——天数是呈现约值〕）
    const pendingFrom =
      section !== 'terminal' && row.validFrom !== null && row.validFrom > Date.now()
        ? `（${Math.ceil((row.validFrom - Date.now()) / 86_400_000)}天后生效）`
        : '';
    // 条目行首预留 2 列光标沟槽（非光标行两空格、光标行首段写 `› `——与全屏
    // viewer/picker 族对齐；预留进 plain 使 ScrollView 折宽天然计入不溢右缘）
    const plain = `  ${sanitizeLineText(
      `${section === 'frozen' ? '✱ ' : ''}[m:${shortIdOf(row.id)}] [${row.kind}] ${body}${pendingFrom}  id=${row.id}  updated=${fmtTs(row.updatedAt)}${suffix}`,
    )}`;
    return section === 'terminal'
      ? { plain, runs: [{ start: 0, end: plain.length, style: DIM_STYLE }] }
      : { plain, runs: [] };
  }

  /** 退出（闭锁——单次） */
  private exit(): void {
    if (this.exited) return;
    this.exited = true;
    this.onExit?.();
  }

  /* ---------------- 带样式切片写出（writeSlice 覆写接缝） ---------------- */

  /**
   * 视口切片带样式写出：样式段（dim 分区头/投影行/终态行）按切片边界分段
   * 落格 + 光标行走选中形单源（Wave 1b 冷读闸甲-4——`paintSelectionRow` 整行
   * 铺底到右缘、`› ` 沟槽、行内各 span 走 `selectedSpanStyleOf` 保自身语义前景、
   * 次级 dim 段同底去 dim 不加粗、16 档回退反显加粗）+ 选区段反相叠加（挂账
   * 解挂批①——HistoryViewer 同载体）。列位经 prefixDisplayWidth 换算（CJK 双宽
   * 对齐与折叠算术同源——HistoryViewer writeSlice 同构的简化形：无搜索高亮面）。
   */
  protected writeSlice(buffer: CellBuffer, region: Region, displayRow: number, seg: VisualSegment): void {
    const styled = this.styledLines[seg.line];
    if (styled === undefined) return;
    const start = seg.startCol;
    const end = seg.startCol + seg.length;
    const cursorLine = this.cursorEntry()?.lineIndex;
    const isCursor = cursorLine === seg.line;
    const isEntry = this.entryLineSet.has(seg.line);
    const gutter = isEntry ? ENTRY_GUTTER_COLS : 0;
    const row = region.row + displayRow;
    // 光标行先整行铺选中底到区域右缘（截断行 / 短行尾段补齐；溢出档滚动条在
    // super.render 末尾盖画最右列不冲突）；首段写 `›` 沟槽（列 1 空格已在底色中）
    if (isCursor) {
      paintSelectionRow(buffer, row, region.col, region.width, this.activeRowStyle);
      if (start === 0) buffer.writeText(row, region.col, CURSOR_MARK, this.activeRowStyle);
    }
    // 光标行首段跳过前 2 列沟槽（已以 activeRowStyle 落 `› `，避免被终态行
    // DIM_STYLE 覆写抹去 `›`）
    const contentStart = isCursor && start === 0 ? Math.min(ENTRY_GUTTER_COLS, end) : start;
    // 选区段（本切片所在逻辑行的选中区间——条目行剔除左侧 2 列装饰沟槽）
    const sel = this.selectionSpanFor(seg.line);
    const selStart = sel !== null ? Math.max(sel.start, contentStart, gutter) : end;
    const selEnd = sel !== null ? Math.min(sel.end, end) : contentStart;
    // 分段边界：内容端点 ∪ 样式段端点 ∪ 选区端点（升序去重）
    const cuts = new Set<number>([contentStart, end]);
    for (const run of styled.runs) {
      if (run.start > contentStart && run.start < end) cuts.add(run.start);
      if (run.end > contentStart && run.end < end) cuts.add(run.end);
    }
    if (selStart > contentStart && selStart < end) cuts.add(selStart);
    if (selEnd > contentStart && selEnd < end) cuts.add(selEnd);
    const bounds = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < bounds.length; i++) {
      const from = bounds[i]!;
      const to = bounds[i + 1]!;
      let style: CellStyle | undefined;
      for (const run of styled.runs) {
        if (run.start <= from && from < run.end) {
          style = run.style;
          break;
        }
      }
      if (isCursor) {
        style = selectedSpanStyleOf(this.theme, style);
      }
      if (from >= selStart && from < selEnd) {
        style = style === undefined ? SELECTION_INVERSE_STYLE : { ...style, inverse: true };
      }
      // R121：列位以段起列为基 tab 行 aware（折行续段自起列 0——tab 后前缀宽差与段相对宽分歧）
      buffer.writeText(
        row,
        region.col + segmentDisplayWidth(styled.plain, start, from),
        styled.plain.slice(from, to),
        style,
      );
    }
  }
}
