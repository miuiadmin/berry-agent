/**
 * 缓冲件（07 篇 §4.1 自研引擎节件 3——批 10b 引擎核心）。
 *
 * cell 网格模型：每格「码点面 + 样式 + 列宽 + 可选 href」（R131 增可选超链
 * 元数据，缺省 undefined）；宽字符续格与主流终端续格形同构（差分按格直比无
 * 需行结构感知）；多码点字素覆写摘痕防新旧混叠；字素面参与差分自证（同首码
 * 点不同字素不得判等——grapheme 存整素串，格直比即字素比对，结构自证）。帧路
 * 径零分配：网格跨帧复用、clear 只摘格、resize 是唯一重分配点。
 */
import type { Cell, CellBuffer, CellStyle, CursorState } from './types.js';
import { graphemeWidth, splitGraphemes, tabStopAdvance } from './width.js';

/** 全缺省样式常量（格的缺省样式——比较归一用，冻结防漂） */
export const EMPTY_STYLE: Readonly<CellStyle> = Object.freeze({});

/**
 * 弱化样式常量（dim——V-3 注⑩ 单源正典位）：提示行/分段头回退/滚动条/引用块
 * 等弱存在感族的共享值位。此前 ~30 处 `Object.freeze({ dim: true })` 散拷
 * 各件自持——同值异名漂移无判据，收敛到 engine 聚合面（channels 域全员可
 * 达的最高共享位；语义命名常量在各件以 alias 承接保名）。
 */
export const DIM_STYLE: Readonly<CellStyle> = Object.freeze({ dim: true });

/** C0 / DEL / C1 控制字符集（OSC 载荷清洗用——防 ESC / BEL / C1 ST 逃逸注入；test/replace 分正则免 /g lastIndex 暗礁） */
// eslint-disable-next-line no-control-regex
const OSC_CONTROL_TEST_RE = /[\x00-\x1f\x7f-\x9f]/;
// eslint-disable-next-line no-control-regex
const OSC_CONTROL_RE = /[\x00-\x1f\x7f-\x9f]/g;

/**
 * 清洗 OSC-8 链接目标（R131 单源——格写入位与差分发射位共用）：剥除 C0 / DEL /
 * C1 控制字符防止转义注入；清洗后为空串返 `undefined`（当无链处理，不发空目标开序列）。
 */
export function sanitizeOsc8Href(raw: string): string | undefined {
  const cleaned = OSC_CONTROL_TEST_RE.test(raw) ? raw.replace(OSC_CONTROL_RE, '') : raw;
  return cleaned.length > 0 ? cleaned : undefined;
}

/** 默认格（未写格的语义投影：缺省空格——cellEquals 归一基准；与 setCell 产格同构四键） */
const DEFAULT_CELL: Readonly<Cell> = Object.freeze({
  grapheme: ' ',
  style: EMPTY_STYLE,
  width: 1 as const,
  href: undefined,
});

/** 样式相等（缺省位归一比较——undefined 与 false 同为缺省） */
export function styleEquals(a: CellStyle, b: CellStyle): boolean {
  return (
    (a.fg ?? null) === (b.fg ?? null) &&
    (a.bg ?? null) === (b.bg ?? null) &&
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.dim === !!b.dim &&
    !!a.inverse === !!b.inverse &&
    !!a.strikethrough === !!b.strikethrough
  );
}

/**
 * 单格相等（差分按格直比原语）：null 归一到默认空格格后四元比对——
 * 「写入的缺省空格」与「未写格」判等（不产生假变更帧）；
 * 续格（width 0）与空格格判不等（续格是宽字素一部分，占位语义不可丢）；
 * href 参与（R131——同字素同样式异链接目标判变，链目标变化须重写该行）。
 */
export function cellEquals(a: Cell | null, b: Cell | null): boolean {
  const na = a ?? DEFAULT_CELL;
  const nb = b ?? DEFAULT_CELL;
  if (na.grapheme !== nb.grapheme || na.width !== nb.width) return false;
  if (na.href !== nb.href && (na.href || undefined) !== (nb.href || undefined)) return false;
  return styleEquals(na.style, nb.style);
}

/**
 * CellGrid——CellBuffer 协议实装（一维数组行主序网格；行 / 列界外静默吸收）。
 *
 * 摘痕算法（setCell 内执法）：覆写区 [col, col+w) 内既有格若属某宽字素
 * （首格或续格），先整字摘除（首格 + 全部续格）再写新字素——防「旧宽字素
 * 右半残留在新字素续格下」的新旧混叠。
 */
export class CellGrid implements CellBuffer {
  public columns: number;
  public rows: number;
  /** 网格（行主序一维；null = 未写格——语义投影为缺省空格） */
  private grid: (Cell | null)[];
  /** 本帧光标声明终值（末次声明为准；clearCursor 置 null） */
  private cursorState: CursorState | null = null;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
    this.grid = new Array<Cell | null>(columns * rows).fill(null);
  }

  /** 摘格清屏（网格结构复用零分配——帧间清屏 / 全量重绘入口） */
  clear(): void {
    this.grid.fill(null);
    this.cursorState = null;
  }

  getCell(row: number, col: number): Cell | null {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.columns) return null;
    return this.grid[row * this.columns + col] ?? null; // noUncheckedIndexedAccess 归一
  }

  /**
   * 写单字素格。href（可选）= OSC-8 链接目标元数据（R131）：空串与纯控制字符归
   * undefined（不留空链位——空目标形即 OSC-8 闭序列，发射位不得当开序列写出；
   * 控制字符在格写入位即清洗，防差分端判变触发无视觉变化的重画）；宽字素
   * 续格同携（首格与续格一位一体，悬停命中任一列皆可读目标）。
   */
  setCell(row: number, col: number, grapheme: string, style: CellStyle = EMPTY_STYLE, href?: string): void {
    // 越界写静默吸收（渲染契约「越界写由缓冲吸收」——组件可信任缓冲兜底）
    if (row < 0 || row >= this.rows || col < 0 || col >= this.columns) return;
    const width = graphemeWidth(grapheme);
    if (width === 0) return; // 零宽字素不占格（splitGraphemes 已合流，防御位；tab 记 0 同落此——tab 只经 writeText 行 aware 展开）
    // 摘痕：覆写区内既有宽字素整字摘除（见类注——防新旧混叠）
    this.eraseWideGraphemes(row, col, width);
    // 写首格 + 续格（宽字素右界越界时续格截断丢弃——缓冲兜底；渲染层
    // truncateToWidth 已保证整字不跨界，此为双保险）。字面量恒含 href 键
    //（有链 / 无链同形状——帧路径格对象保持单态隐藏类，不因链位多态降速）；
    // 覆写即新对象——旧格 href 自然复原为 undefined（无链覆写不残留旧链）
    const link = href === undefined ? undefined : sanitizeOsc8Href(href);
    const base = row * this.columns;
    this.grid[base + col] = { grapheme, style, width: width as 1 | 2, href: link };
    if (width === 2 && col + 1 < this.columns) {
      this.grid[base + col + 1] = { grapheme: '', style, width: 0, href: link };
    }
  }

  writeText(row: number, col: number, text: string, style?: CellStyle, href?: string): number {
    let cursor = col;
    for (const g of splitGraphemes(text)) {
      // 控制字素防御位（2026-09-17 TUI 余量收官批）：cell 是呈现面字素容器，
      // 控制字节落 cell 会被差分发射器原样写出、终端误解执行（LF 落行、底行
      // 触滚——tmux e2e /help 副屏真缺陷的物理载体）；跳过不写不占宽。行模型
      // 的多行拆分归面板语义层（buildHelpLines 拆行律），本位只兜底不越权
      const code = g.charCodeAt(0);
      // tab 例外（2026-09-21 TUI 第四役批二；2026-12-03 R121 翻档为 8 列停靠）：
      // 行 aware 展开——自当前光标列推进到下一个 8 列停靠位（tabStopAdvance，
      // codex text_tabs.rs `(8 - column % 8).min(width - column)` 同律——不越网格
      // 右缘），逐格写空格；宽度账四面（graphemeWidth 记 0 / writeText 行 aware /
      // sanitizeDisplayText 缺省保留 / 发射面行 aware 计宽）单源。编辑器粘贴路
      // tab 原样入模型，落格面在此展开；控制字节本身仍不落 cell（零控制字节律保持）
      if (code === 0x09) {
        const advance = Math.min(tabStopAdvance(cursor), this.columns - cursor);
        for (let k = 0; k < advance; k++) this.setCell(row, cursor + k, ' ', style, href);
        cursor += Math.max(0, advance);
        continue;
      }
      if (code < 0x20 || code === 0x7f) continue;
      this.setCell(row, cursor, g, style, href);
      cursor += graphemeWidth(g);
    }
    return cursor;
  }

  setCursor(row: number, col: number): void {
    this.cursorState = { row, col, visible: true };
  }

  clearCursor(): void {
    this.cursorState = null;
  }

  get cursor(): CursorState | null {
    return this.cursorState;
  }

  /**
   * 几何变更（唯一重分配点）：网格整体弃置重分配、内容不搬运——
   * 「resize 弃旧换新（不做原地搬运——宽字符 reflow 后必失真）」的缓冲侧
   * 承接，清屏 + 全量重绘兜底归引擎编排件（批 10c）。
   */
  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.grid = new Array<Cell | null>(columns * rows).fill(null);
    this.cursorState = null;
  }

  /**
   * 摘痕原语：把 [col, col+span) 区间内牵连的既有宽字素整字摘除。逐格查：续格
   * 回溯首格、首格顺摘续格。循环上界取**半开区间**（`i < col + span`）：与覆写
   * 区间相交的既有宽字素，首格必在 [col−1, col+span−1]——首格在区间内由「首格
   * 顺摘续格」处理（含首格在区间末格、续格恰落 col+span 的形），首格在 col−1 时
   * 其续格在区间首位由「续格回溯首格」处理；首格恰在 col+span 的宽字素整体在
   * 区间外、不得被摘。修前上界 `i <= min(col + span, columns − 1)` 含端点
   * （注释称「含右邻溢出格」——实为对首格顺摘续格的重复访问）：右邻格若是紧随
   * 其后的宽字素首格即被多摘，留两格空白（基线既有缺陷；批 C 新向导字段聚焦
   * 空占位「可选——不确定就留空」首二字素皆宽即中，渲染成「可  ——…」——批 C
   * 码面冷读首轮乙 F2 带出）。
   */
  private eraseWideGraphemes(row: number, col: number, span: number): void {
    const base = row * this.columns;
    for (let i = col; i < Math.min(col + span, this.columns); i++) {
      const cell = this.grid[base + i];
      if (!cell) continue;
      if (cell.width === 0) {
        // 续格：回溯其首格并整字摘除
        let head = i - 1;
        while (head >= 0) {
          const probe = this.grid[base + head];
          if (probe && probe.width !== 0) break;
          head--;
        }
        if (head >= 0 && this.grid[base + head]?.width === 2) {
          this.grid[base + head] = null;
          // 顺摘首格右侧全部续格（可能多格？——续格恰一格，但防御性扫到非续格止）
          let tail = head + 1;
          while (tail < this.columns && this.grid[base + tail]?.width === 0) {
            this.grid[base + tail] = null;
            tail++;
          }
        }
        this.grid[base + i] = null;
      } else if (cell.width === 2) {
        // 首格：摘自己 + 右侧续格
        this.grid[base + i] = null;
        if (i + 1 < this.columns && this.grid[base + i + 1]?.width === 0) {
          this.grid[base + i + 1] = null;
        }
      }
    }
  }
}
