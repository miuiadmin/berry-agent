/**
 * 流式 markdown 直推件测试（批 10h——纯逻辑直锁；2026-12-02 R33 翻档：块级稳定 →
 * 行级稳定 + 四形回持集 + 尾行门控，冻结点既有锁全量重钉——改钉理由逐条见各用例）。
 *
 * 覆盖：update 幂等短路、稳定面计量（行级稳定：已换行源行即稳；四形回持：表格 /
 * 可变围栏 / 裸列表标记行 / 空容器占位；闭栏代码 + 开栏代码逐行升格）、渲染与定稿件
 * 同管线（已提交源同文同宽同行集——门控后的尾行不入主解析）。R33 新锁见 streaming-r33.test.ts。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CellGrid } from '../../engine/index.js';
import { MarkdownDoc } from './markdown.js';
import { splitCommittedAndPending } from './holdback.js';
import { StreamingMarkdown } from './streaming.js';
import type { StyledGrapheme } from './layout.js';

/** 两 doc 同文渲染行集对拍（同管线律断言助手） */
function rowsOf(
  doc: {
    measure(w: number): number;
    render(g: CellGrid, r: { row: number; col: number; width: number; height: number }): void;
  },
  width: number,
): string[] {
  const grid = new CellGrid(width, Math.max(1, doc.measure(width)));
  doc.render(grid, { row: 0, col: 0, width, height: grid.rows });
  const rows: string[] = [];
  for (let r = 0; r < grid.rows; r++) {
    let line = '';
    for (let c = 0; c < width; c++) {
      const cell = grid.getCell(r, c);
      line += cell ? cell.grapheme : ' ';
    }
    rows.push(line.trimEnd());
  }
  return rows;
}

/** 行集 → 纯文本行（rowsFor 直转观测） */
function plainOf(rows: readonly (readonly StyledGrapheme[])[]): string[] {
  return rows.map((row) =>
    row
      .map((cell) => cell.grapheme)
      .join('')
      .trimEnd(),
  );
}

/** 已提交源（末换行前——R33 门控切分单源） */
const committedOf = (text: string): string => splitCommittedAndPending(text).committed;

describe('StreamingMarkdown 流式直推', () => {
  it('update 幂等短路 + text 观测面', () => {
    const s = new StreamingMarkdown();
    expect(s.text).toBeNull();
    s.update('# 标\n\n段');
    expect(s.text).toBe('# 标\n\n段');
    const before = s.measure(40);
    s.update('# 标\n\n段'); // 同文短路——非重解析路径
    expect(s.measure(40)).toBe(before);
  });

  it('渲染与定稿件同管线（已提交源同文同宽同行集——main-screen 冻结跳行的定位前提）', () => {
    const text = '# 标\n\n段一\n\n```ts\nconst x = 1;\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |';
    const s = new StreamingMarkdown();
    s.update(text);
    // R33 改钉：未换行尾行 '| 1 | 2 |'（含竖线——表格半截行）被尾行门控抑制、不入主解析；
    // 同管线律改锁「已提交源」——流式行集 ≡ MarkdownDoc.of(committed) 行集
    const committed = committedOf(text);
    expect(committed.endsWith('| --- | --- |\n')).toBe(true);
    expect(rowsOf(s, 40)).toEqual(rowsOf(MarkdownDoc.of(committed), 40));
    // 尾行换行到达 → 全量换入 → 与定稿件同行集（同管线律全文形维持）
    const full = `${text}\n`;
    s.update(full);
    expect(rowsOf(s, 40)).toEqual(rowsOf(MarkdownDoc.of(full), 40));
  });

  it('引用块逐帧追加形：剪链后多帧承接零漂移（硬钉值 + 已提交源行集逐步对拍直构）', () => {
    const frames = [
      '# 标\n\n> 引用一',
      '# 标\n\n> 引用一\n> 引用二',
      '# 标\n\n> 引用一\n> 引用二\n> 引用三\n',
      '# 标\n\n> 引用一\n> 引用二\n> 引用三\n\n段落收\n',
    ];
    // R33 改钉（行级稳定 + 尾行门控）：f1 '> 引用一' 未换行 → 抑制预览，measure/stable 1
    //（修前 3/1：未换行尾行即时入块）；f2 '> 引用二' 未换行 → 抑制，已提交的 '> 引用一'
    //   行级即稳 → 3/3（修前 4/1：引用尾块块级恒不稳）；f3 三引用行全稳 5/5（修前 5/1）；
    //   f4 尾块段落 '段落收' 已换行且不在四形回持集 → 全稳 7/7（修前 7/5：段落块级恒不稳）
    const stableWants = [1, 3, 5, 7];
    const measureWants = [1, 3, 5, 7];
    const stepwise = new StreamingMarkdown();
    frames.forEach((frame, i) => {
      stepwise.update(frame);
      expect(stepwise.measure(40)).toBe(measureWants[i]);
      expect(stepwise.stableLineCount(40)).toBe(stableWants[i]);
      // 已提交源行集与同文直构逐步全等（多代链承接零漂移——同管线律；未换行尾行不入主解析）
      expect(rowsOf(stepwise, 40)).toEqual(rowsOf(MarkdownDoc.of(committedOf(frame)), 40));
    });
  });

  it('md 围栏表格解包流式帧（挖掘 40 轮件 C）：开栏帧 open code 恒不稳 → 闭栏帧（尾随换行）翻 table', () => {
    const s = new StreamingMarkdown();
    // 帧1：开栏半截——闭栏缺席条件①不中，照旧 open code；R33：```md 围栏内已现表头+定界，
    // 由表格回持覆盖（防闭栏解包翻表改写）→ 整体回持，稳定面 0
    s.update('```md\n| a | b |\n| --- | --- |\n| 1 | 2 |');
    expect(s.stableLineCount(40)).toBe(0);
    const openRows = rowsOf(s, 40);
    // 帧2：闭栏 + 尾随换行——四条件齐解包，code 块翻转 table（blockEquals
    // 失配重排承接）；table 为尾块（Confirmed 表格回持——数据行连续律可延伸）
    s.update('```md\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n');
    expect(s.stableLineCount(40)).toBe(0);
    expect(s.stableLineCount(40)).toBeLessThan(s.measure(40));
    // 行集与同文直构全等（同管线律）+ 与开栏帧不同（code→table 翻转实证）
    expect(rowsOf(s, 40)).toEqual(rowsOf(MarkdownDoc.of('```md\n| a | b |\n| --- | --- |\n| 1 | 2 |\n```\n'), 40));
    expect(rowsOf(s, 40)).not.toEqual(openRows);
  });

  it('稳定面之闭栏代码：闭栏行换行终结即终态——全稳', () => {
    const s = new StreamingMarkdown();
    s.update('段\n\n```ts\nconst x = 1;\n```\n'); // 闭栏行已换行终结
    expect(s.stableLineCount(40)).toBe(s.measure(40)); // 尾块稳定 → 全文稳定
  });

  it('闭栏行未换行前不入主解析（尾行门控）：已换行代码行即稳、粘字帧不改写已稳前缀', () => {
    const s = new StreamingMarkdown();
    // R33 改钉：'```' 闭栏行未换行 → 待定尾行，不入主解析；已提交源 = '段\n\n```ts\nconst x = 1;\n'
    //（开栏代码已剥末换行幽灵空串，已换行代码行行级即稳 = 1 行）→ 稳定面 = 段 1 + 垫 1 + 代码 1 = 3
    //（修前 1：块级稳定下开栏代码整块恒不稳）；原「无尾换形闭栏行可被粘字回翻开栏」hazard
    // 随门控消失——闭栏行换行前根本不进稳定渲染
    s.update('段\n\n```ts\nconst x = 1;\n```');
    const stable1 = s.stableLineCount(40);
    expect(stable1).toBe(3);
    expect(s.measure(40)).toBe(3);
    const frozen = s.rowsFor(40);
    // 第二代：粘非围栏字符续喂——已提交源不变，已稳前缀行集（含样式面）不改写
    s.update('段\n\n```ts\nconst x = 1;\n``` x');
    expect(s.rowsFor(40).slice(0, stable1)).toEqual(frozen.slice(0, stable1));
    expect(s.stableLineCount(40)).toBe(stable1);
    // 第三代：污染行换行终结 → 仍是开栏（``` x 非闭栏）→ 该行入主解析并稳定
    s.update('段\n\n```ts\nconst x = 1;\n``` x\n');
    expect(plainOf(s.rowsFor(40))).toEqual(['段', '', 'const x = 1;', '``` x']);
    expect(s.stableLineCount(40)).toBe(4);
  });

  it('稳定面之单行终态块与容器（R33 行级稳定）：标题/横线已换行即稳；列表项单行段落子块即稳；表格 / md 围栏子块回持', () => {
    const s = new StreamingMarkdown();
    s.update('# 标\n\n段\n\n---\n');
    // 尾块 = hr 已换行 → 稳定面 = 全块
    expect(s.stableLineCount(40)).toBe(s.measure(40));
    // R33 改钉：尾块 list-item 的尾子块 = paragraph '项'——已换行且不在四形回持集
    // → 行级即稳，全稳 5（修前 3：R31 块级判据下尾子块段落恒不稳）
    const item = new StreamingMarkdown();
    item.update('# 标\n\n段\n\n- 项\n');
    expect(item.stableLineCount(40)).toBe(5);
    expect(item.measure(40)).toBe(5);
    // 尾子块为终态块（标题）的列表项稳定
    const headed = new StreamingMarkdown();
    headed.update('# 标\n\n- # 项内标题\n');
    expect(headed.stableLineCount(40)).toBe(headed.measure(40));
    // 尾子块为 table：Confirmed 整表回持（含其前子块间距）→ 仅 '- a' 行稳定（修前 0：
    // 列表项整块回持；行级下前子块 'a' 已终态）
    const tabbed = new StreamingMarkdown();
    tabbed.update('- a\n\n  | x |\n  | --- |\n  | 1 |\n');
    expect(tabbed.stableLineCount(40)).toBe(1);
    // 尾子块为闭栏非 md 围栏：子层解包条件④只及 md 围栏——普通闭栏代码已终态 → 全稳
    //（修前 0：code 尾子块恒不稳）
    const coded = new StreamingMarkdown();
    coded.update('- a\n\n  ```\n  x\n  ```\n');
    expect(coded.stableLineCount(40)).toBe(coded.measure(40));
    // 尾子块为闭栏 md 围栏（子层条件④可翻——体行 join 无尾换行）→ 整体回持（42 轮件 C 维持）
    const mdCoded = new StreamingMarkdown();
    mdCoded.update('- a\n\n  ```md\n  | x |\n  | --- |\n  ```\n');
    expect(mdCoded.stableLineCount(40)).toBe(1);
    // 引用尾块递归判稳（42 轮件 C）：heading 尾子块终态 → 引用整块稳
    const q = new StreamingMarkdown();
    q.update('段\n\n> # 引内标题\n');
    expect(q.stableLineCount(40)).toBe(q.measure(40));
  });

  it('引用判稳（42 轮件 C → R33 行级）：paragraph 尾子块已换行即稳；空 quote 占位行不稳', () => {
    const s1 = new StreamingMarkdown();
    s1.update('# 标\n\n> 引用\n');
    // R33 改钉：引用尾子块 = paragraph '引用' 已换行且不在四形回持集 → 行级即稳 3
    //（修前 1：块级判据下 paragraph 尾子块恒不稳）
    expect(s1.stableLineCount(40)).toBe(3);
    const s2 = new StreamingMarkdown();
    s2.update('# 标\n\n>\n'); // 空 quote：占位行可被子块化改写 → 不稳
    expect(s2.stableLineCount(40)).toBe(1);
  });

  it('引用 code 尾子块恒不稳（C1——解包条件④可翻形不入稳定面）', () => {
    // quote 体行 join 无尾随换行——子层 unwrapMarkdownTableFences 条件④
    //（闭栏非末行）在追加 '> x' 后翻转：children 从 ['code'] 翻
    // ['table','paragraph']——若判稳入冻结面必改写已冻行（违 durable 永不
    // 重写律）→ code 尾子块恒不稳（宽认稳形记残账）
    const s = new StreamingMarkdown();
    s.update('# 标\n\n> ```md\n> | a |\n> | --- |\n> ```\n');
    expect(rowsOf(s, 40)).toEqual(['# 标', '', '> | a |', '> | --- |']); // code 子块体行呈现
    expect(s.stableLineCount(40)).toBe(1); // 修前红：恒稳判据 stable = 4
    // R33 改钉：'> x' 未换行 → 待定尾行（引用起首——抑制预览），已提交源不变 → 行集不变；
    // 换行到达后子层解包条件④翻转
    s.update('# 标\n\n> ```md\n> | a |\n> | --- |\n> ```\n> x');
    expect(rowsOf(s, 40)).toEqual(['# 标', '', '> | a |', '> | --- |']);
    s.update('# 标\n\n> ```md\n> | a |\n> | --- |\n> ```\n> x\n');
    const f2 = rowsOf(s, 40);
    expect(f2[0]).toBe('# 标'); // 冻结面前缀不改写
    expect(f2).not.toEqual(['# 标', '', '> | a |', '> | --- |']); // 引用翻转（code → 表格）
    // 解包后的 '> x' 散文行按 GFM 表体连续律并入单列表为数据行（2026-12-03 R103 ① 翻档；
    // 修前为段落子块 '> x'——Codex 仅多列表剥 spillover 伪行）
    expect(f2).toEqual(['# 标', '', '>  a', '> ━━━━━', '>  x']);
  });

  it('稳定面之回持形（R33）：PendingHeader / Confirmed 表格 / 可变围栏 / 无换行尾 → 止于回持起点前', () => {
    const s1 = new StreamingMarkdown();
    s1.update('# 标\n\n段落仍在流'); // 未换行尾行独立预览——不入稳定面（门控）
    const s2 = new StreamingMarkdown();
    s2.update('段\n\n| a |\n| --- |\n| 1 |'); // 尾块 Confirmed 表格（列宽回流）——回持（前缀段可稳）
    const s3 = new StreamingMarkdown();
    s3.update('段\n\n```mermaid\ngraph TD\n'); // 可变围栏 mermaid 开栏——回持（修前语料 ```ts 开栏：
    // R33 起普通开栏代码逐行升格、无回持，不再是回持形样本）
    const s4 = new StreamingMarkdown();
    s4.update('# 标题仍在流'); // 未换行——行内容可延伸，不稳
    for (const s of [s1, s2, s3]) {
      const prefix = rowsOf({ measure: (w) => s.stableLineCount(w), render: (g, r) => s.render(g, r) }, 40);
      expect(s.stableLineCount(40)).toBeLessThan(s.measure(40)); // 尾块被排除
      expect(s.stableLineCount(40)).toBeGreaterThanOrEqual(1); // 前缀块在场
      expect(prefix.length).toBe(s.stableLineCount(40)); // 助手 sanity
    }
    expect(s4.stableLineCount(40)).toBe(0); // 单块无换行——稳定面前缀恰空
  });

  it('空 doc 稳定面零（起步帧冻结面空）', () => {
    const s = new StreamingMarkdown();
    expect(s.stableLineCount(40)).toBe(0);
    expect(s.measure(40)).toBe(0);
  });
});

/* ---------------- 渲染热路径 D2：计数改算术 ---------------- */

describe('StreamingMarkdown 计数算术（渲染热路径 D2——计数腿不装配行集）', () => {
  /** 多形语料：七块型 + 零行块（空代码）+ 开栏尾 + 长折行 + 终态单行块尾 */
  const CORPUS = [
    '# 标\n\n段落一\n\n段落二\n\n```ts\nconst x = 1;\n```\n\n- 项一\n- 项二\n\n---',
    '第一段\n\n> 引用一\n> 引用二\n\n---\n\n| a | b |\n| --- | --- |\n| 1 | 2 |',
    '段前\n\n```\n```', // 零行闭栏代码（块间空行算术非 B-1 形的判据样本）
    '段前\n\n```\nline\n```',
    '段前\n\n```\nline\n```\n', // 闭栏 + 尾随换行
    '```\nline1\nline2', // 开栏尾块（R33：已换行代码行即稳、未换行尾行门控）
    '中文长段落折行样本文本'.repeat(12),
    '> q\n\n```\n```', // 零行块为尾
    '# 仅标题\n',
    '1. 有序\n2. 项\n',
    '',
  ];
  const WIDTHS = [80, 40, 20, 7, 3, 1];

  /** 逐行前缀帧序列（每个换行处切一帧）+ 末帧 = 全文 */
  function framesOf(text: string): string[] {
    const out: string[] = [];
    let idx = -1;
    while ((idx = text.indexOf('\n', idx + 1)) >= 0) out.push(text.slice(0, idx + 1));
    if (out[out.length - 1] !== text) out.push(text);
    return out;
  }

  it('前缀不变量对拍锁（R33 改钉——替代修前块级引用实现）：逐帧 stableLineCount 单调不减、≤ 行数，且已稳前缀行集与后续帧同行段逐格全等（冻结行永不改写）', () => {
    // 修前锁 = 与块级引用实现全等（R33 翻档后块级判据退役）；改锁 R33 的核心不变量：
    // 流式任意帧的稳定前缀行集在其后任何帧都不改写——durable 永不重写律的计量面。
    // 语料不含 setext 下划线翻块形（`文\n---`）——该形非配对形、回持破坏单调性，记残账
    for (const text of CORPUS) {
      for (const w of WIDTHS) {
        const s = new StreamingMarkdown();
        let prevStable = 0;
        let prevRows: readonly (readonly StyledGrapheme[])[] = [];
        for (const frame of framesOf(text)) {
          s.update(frame);
          const stable = s.stableLineCount(w);
          const rows = s.rowsFor(w);
          expect(stable).toBeGreaterThanOrEqual(prevStable);
          expect(stable).toBeLessThanOrEqual(rows.length);
          expect(rows.slice(0, prevStable)).toEqual(prevRows.slice(0, prevStable));
          prevStable = stable;
          prevRows = rows;
        }
      }
    }
  });

  it('measure 对拍锁（R33 改钉）：measure ≡ rowsFor 行数，且完整行语料与定稿 MarkdownDoc.of 全等（同管线律）', () => {
    // 修前锁 = 与 MarkdownDoc.of(text).measure 全等；R33 门控后未换行尾行不入主解析
    //（抑制形不呈现 / 散文形独立预览），顶层开栏代码剥末换行幽灵空串以对齐闭栏定稿——
    // 改锁 measure ≡ rowsFor.length 恒等 + 补全闭栏/换行后的终态与定稿 MarkdownDoc 全等
    for (const text of CORPUS) {
      const s = new StreamingMarkdown();
      s.update(text);
      for (const w of WIDTHS) {
        expect(s.measure(w)).toBe(s.rowsFor(w).length);
      }
      // 已换行完整语料（不含未闭开栏）与 MarkdownDoc.of 逐行全等
      if (text.endsWith('\n') && !text.includes('```\nline1')) {
        const doc = MarkdownDoc.of(text);
        for (const w of WIDTHS) {
          expect(s.measure(w)).toBe(doc.measure(w));
          expect(plainOf(s.rowsFor(w))).toEqual(plainOf(doc.rowsFor(w)));
        }
      }
    }
  });

  it('流式多帧链：逐帧计数与一步到位直构全等（帧间承接零漂移）', () => {
    const frames = [
      '# 标\n',
      '# 标\n\n段落起',
      '# 标\n\n段落起\n\n```ts\nconst',
      '# 标\n\n段落起\n\n```ts\nconst x = 1;\n```',
      '# 标\n\n段落起\n\n```ts\nconst x = 1;\n```\n\n- 项\n',
    ];
    const stepwise = new StreamingMarkdown();
    for (const frame of frames) {
      stepwise.update(frame);
      const direct = new StreamingMarkdown();
      direct.update(frame);
      for (const w of [40, 7]) {
        expect(stepwise.stableLineCount(w)).toBe(direct.stableLineCount(w));
        expect(stepwise.measure(w)).toBe(direct.measure(w));
      }
    }
  });

  it('紧凑列表冻结算术（R-3 收窄）：相邻单行项零空距（源文空行隔项亦紧凑）', () => {
    const s = new StreamingMarkdown();
    s.update('# 标\n\n- 甲\n- 乙\n');
    // 块：H1（1 行——R-3 属性位无下划线行）+ 甲 + 乙——甲乙相邻零空距 → 1 + 1 + 1 + 1 = 4 行
    expect(s.measure(40)).toBe(4);
    // R33 改钉：尾项尾子块 = paragraph '乙' 已换行且不在四形回持集 → 行级即稳 → 全稳 4
    //（修前 3：R31 块级判据下尾子块段落不稳）
    expect(s.stableLineCount(40)).toBe(4);
    const rows = s.rowsFor(40).map((row) => row.map((cell) => cell.grapheme).join(''));
    expect(rows).toEqual(['# 标', '', '• 甲', '• 乙']); // 甲乙之间无空行（R102 ①：`• ` 标记）
    // 源文空行隔项也紧凑（R-3 收窄——松散位消费退役，单行项恒零空距）
    const loose = new StreamingMarkdown();
    loose.update('- 甲\n\n- 乙\n');
    expect(loose.rowsFor(40).map((row) => row.map((cell) => cell.grapheme).join(''))).toEqual(['• 甲', '• 乙']);
  });

  it('硬钉值（R33 改钉）：零行块空行算术 / 开栏已换行代码行即稳 / 未换行段落尾不入稳定面', () => {
    const s1 = new StreamingMarkdown();
    s1.update('段前\n\n```\n```\n'); // 闭栏行已换行终结
    expect(s1.stableLineCount(40)).toBe(2); // 段 1 行 + 块间空行 1 + 零行块 0
    expect(s1.measure(40)).toBe(2);
    const s2 = new StreamingMarkdown();
    s2.update('# 标\n\n段落一');
    expect(s2.stableLineCount(40)).toBe(1); // 未换行尾行独立预览不入稳定面——止于标题块
    expect(s2.measure(40)).toBe(3); // 标题 1 行 + 空行 + 预览 1 行
    const s3 = new StreamingMarkdown();
    s3.update('```\nline1\nline2');
    // R33 改钉：'line2' 未换行 → 围栏内半截行门控抑制；已提交 'line1' 行级即稳 = 1
    //（修前 0：开栏代码块整块恒不稳）；开栏剥末换行幽灵空串故 measure = 1（对齐闭栏）
    expect(s3.stableLineCount(40)).toBe(1);
    expect(s3.measure(40)).toBe(1);
    expect(plainOf(s3.rowsFor(40))).toEqual(['line1']);
  });

  it('词法锁：逐块行数算术缓存位在场（源码标记恰一处）', () => {
    const src = readFileSync(new URL('./streaming.ts', import.meta.url), 'utf8');
    expect((src.match(/渲染热路径 D2——逐块行数算术缓存/g) ?? []).length).toBe(1);
  });
});
