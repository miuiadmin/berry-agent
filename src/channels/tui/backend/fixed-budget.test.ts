/**
 * 固定区段优先级截断纯函数单测（07 §4.1 挂账解挂批 C②；V-4 注⑪⑧ 笔3
 * statusWanted 扩键）。
 *
 * 锁分配梯全形：预算充足恒等直通（零截断零扰动）/ 编辑器收缩制度位先行
 * （五件批 A+B——进入截断态先弃垫与最小高铺垫收至内容高，饰高先于低段
 * 让位；下限 1 不变恒不再下压）/ 低段先缩后隐的牺牲次序（工具进度先于
 * todo）/ 状态行三行栈垂直牺牲梯（行2 环境栈在 todo 隐后让位；行1 仪表
 * 恒保底）/ 补全弹层档序（梯末位）/ overlay·ask·状态行1 恒满高 / 极端形
 * 残余如实返回（兜底归 MainScreen baseRow 钳 0——条款只兜不截模态栈）；
 * R69 牺牲梯末位硬夹（只下不上——各段让位落定后编辑器再夹至剩余预算行、
 * 下限 1〔回搜行在场取 2——九勘②〕）与夹高迟滞（上帧夹高作输入：预算减即落 /
 * 恰增 1 行保持 / 增 2 行即跟——纯函数零跨帧态）；弹层余量按编辑器保底槽取式
 * （七勘①——12 / 11 / 6 / 5 行屏四锁）与回搜行计入内容行数（九勘①）。
 */
import { describe, expect, it } from 'vitest';
import { MIN_PRESENTED_LINES } from '../editor/height-cap.js';
import {
  allocateFixedBudget,
  EDITOR_MIN_HEIGHT,
  EDITOR_RESERVE_ROWS,
  fixedBudgetRows,
  overlayCapRows,
} from './fixed-budget.js';

describe('allocateFixedBudget 固定区段优先级截断', () => {
  it('预算充足：恒等直通零截断（各段原值 + statusWanted 直通）', () => {
    const out = allocateFixedBudget({
      viewportRows: 31,
      overlay: 2,
      ask: 1,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 7,
      tool: 5,
      statusWanted: 2,
    });
    // 预算 30，总和 25——三行栈 2 行直通（零截断 → 非夹态）
    expect(out).toEqual({
      overlay: 2,
      ask: 1,
      popup: 0,
      editor: 8,
      todo: 7,
      tool: 5,
      status: 2,
      shortcuts: 0,
      total: 25,
      editorClamped: false,
    });
  });

  it('恰等预算（总高 = 视口 - 1）：不动刀（截断目标为 ≤ 而非 <）', () => {
    const out = allocateFixedBudget({
      viewportRows: 26,
      overlay: 2,
      ask: 1,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 7,
      tool: 5,
      statusWanted: 2,
    });
    // 预算 25，总和 25——零截断
    expect(out.total).toBe(25);
    expect(out.todo).toBe(7);
    expect(out.tool).toBe(5);
    expect(out.status).toBe(2);
  });

  it('低段牺牲次序：工具进度先缩后隐，todo 后缩后隐（各自独立逐级）', () => {
    // 制度位先行（五件批 A+B）：进入截断态编辑器先弃饰高（垫+最小高铺垫）
    // 收至内容高——低段随后按需逐级，保全行数多于旧序形（旧序编辑器量高
    // 原值滞留 sum 致低段多让）
    const a = allocateFixedBudget({
      viewportRows: 14,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 5,
      editorContent: 3,
      todo: 7,
      tool: 2,
      statusWanted: 1,
    });
    // 预算 13，初始 15：编辑器 5→3（饰高 2 行让位）后 13 ≤ 13 达标——tool/todo 全保
    expect(a).toMatchObject({ tool: 2, todo: 7, editor: 3, status: 1, total: 13 });
    const b = allocateFixedBudget({
      viewportRows: 10,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 5,
      editorContent: 3,
      todo: 7,
      tool: 5,
      statusWanted: 1,
    });
    // 预算 9，初始 18：编辑器 5→3 后 16 仍超 → tool 5→1→0（11）、todo 7→1 →
    // 1+3+1 = 5 ≤ 9 达标——todo 缩 1 保段
    expect(b).toMatchObject({ tool: 0, todo: 1, editor: 3, status: 1, total: 5 });
  });

  it('状态行垂直牺牲梯（V-4 注⑪⑧）：行2 在 todo 隐后让位；行1 恒保底', () => {
    // 制度位先行（五件批 A+B）：编辑器饰高先让——低段让位需求随之减少，
    // 行2 与低段在「编辑器内容行保全」前提下按余量分档
    const a = allocateFixedBudget({
      viewportRows: 8,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 6,
      editorContent: 4,
      todo: 0,
      tool: 0,
      statusWanted: 2,
    });
    // 预算 7，初始 8：编辑器 6→4（饰高 2 行让位）后 6 ≤ 7 达标——status 两行全保
    expect(a).toMatchObject({ editor: 4, status: 2, total: 6 });
    const b = allocateFixedBudget({
      viewportRows: 8,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 6,
      editorContent: 4,
      todo: 1,
      tool: 0,
      statusWanted: 2,
    });
    // 预算 7，初始 9：编辑器 6→4 后 7 ≤ 7 达标——todo 1 行与行2 双保
    expect(b).toMatchObject({ todo: 1, editor: 4, status: 2, total: 7 });
  });

  it('statusWanted 钳制：>2 钳 2（环境行至多 1）、0 钳 1（仪表行恒保底）', () => {
    expect(
      allocateFixedBudget({
        viewportRows: 40,
        overlay: 0,
        ask: 0,
        popup: 0,
        editor: 5,
        editorContent: 3,
        todo: 0,
        tool: 0,
        statusWanted: 5,
      }),
    ).toMatchObject({ status: 2 });
    expect(
      allocateFixedBudget({
        viewportRows: 40,
        overlay: 0,
        ask: 0,
        popup: 0,
        editor: 5,
        editorContent: 3,
        todo: 0,
        tool: 0,
        statusWanted: 0,
      }),
    ).toMatchObject({ status: 1 });
  });

  it('输入框收缩至内容高（五件批 A+B 语义收窄——预算不足弃垫与最小高铺垫；下限 1 不变）', () => {
    // 多行稿形：量高 8 = 内容 6 + 垫 2 → 梯收缩至内容 6（弃垫不噬内容行）
    const a = allocateFixedBudget({
      viewportRows: 8,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    // 预算 7，初始 9：低段已空 → editor 8→6 后 7 ≤ 7 达标——内容行保全
    expect(a).toMatchObject({ editor: 6, status: 1, total: 7 });
    // 空稿形：量高 5 = 内容 1 铺 3 + 垫 2 → 收缩即下限 EDITOR_MIN_HEIGHT（1 不变）
    const b = allocateFixedBudget({
      viewportRows: 5,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 5,
      editorContent: 1,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    // 预算 4，初始 6：editor 5→1 后 2 ≤ 4 达标
    expect(b).toMatchObject({ editor: EDITOR_MIN_HEIGHT, status: 1, total: 2 });
  });

  it('补全弹层档序：输入框收缩至内容高仍超才隐弹层（收窄先于隐弹层）', () => {
    // editor 收缩至内容高即可达标——弹层保全（编辑器先牺牲）
    const keep = allocateFixedBudget({
      viewportRows: 10,
      overlay: 0,
      ask: 0,
      popup: 4,
      editor: 8,
      editorContent: 2,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    // 预算 9，初始 13：editor 8→2（内容高）后 7 ≤ 9——popup 原值保全
    expect(keep).toMatchObject({ popup: 4, editor: 2, total: 7 });
    // 编辑器已在内容高仍超：R44 翻档——先按余量收缩弹层（预算 5，editor+status=3，余量 2 → popup 4→2），
    // 余量 ≤ 0 时才整段隐（viewportRows=4，预算 3，editor+status=3，余量 0 → popup→0）
    const shrink = allocateFixedBudget({
      viewportRows: 6,
      overlay: 0,
      ask: 0,
      popup: 4,
      editor: 2,
      editorContent: 2,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    expect(shrink).toMatchObject({ popup: 2, editor: 2, total: 5 });
    const drop = allocateFixedBudget({
      viewportRows: 4,
      overlay: 0,
      ask: 0,
      popup: 4,
      editor: 2,
      editorContent: 2,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    expect(drop).toMatchObject({ popup: 0, editor: 2, total: 3 });
  });

  it('overlay / ask / 状态行1 恒满高不截（模态栈与应答行是交互承诺面）', () => {
    const out = allocateFixedBudget({
      viewportRows: 8,
      overlay: 3,
      ask: 1,
      popup: 0,
      editor: 5,
      editorContent: 1,
      todo: 7,
      tool: 5,
      statusWanted: 2,
    });
    // 预算 7：编辑器 5→1（制度位——饰高 4 行先让）后 19 仍超 → tool 5→1→0
    // （14）→ todo 7→1（8）→ todo→0 后 7 ≤ 7 达标——status 两行保全——
    // overlay/ask/行1 恒保
    expect(out).toMatchObject({ overlay: 3, ask: 1, editor: 1, todo: 0, tool: 0, status: 2, total: 7 });
  });

  it('极端形：下限集仍超预算——如实返回不虚报（兜底归 baseRow 钳 0）', () => {
    const out = allocateFixedBudget({
      viewportRows: 4,
      overlay: 2,
      ask: 1,
      popup: 0,
      editor: 6,
      editorContent: 1,
      todo: 0,
      tool: 0,
      statusWanted: 2,
    });
    // 预算 3：status→1 + editor 收 1 → 2+1+1+1 = 5 > 3——恒保段不动刀，total 如实 5
    expect(out.total).toBe(5);
  });

  it('视口 1 行形：预算下限兜 1（正文滚动区至少 1 行的退化形仍可分配）', () => {
    const out = allocateFixedBudget({
      viewportRows: 1,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 3,
      editorContent: 1,
      todo: 0,
      tool: 0,
      statusWanted: 2,
    });
    // 视口 1 行形
    expect(out).toMatchObject({ editor: EDITOR_MIN_HEIGHT, status: 1, total: 2 });
  });

  it('R44 弹层段内先缩后隐：17 行弹层遇 15 行余量缩至 15 而非归 0（修前红：一刀砍为 0）', () => {
    // viewportRows=19 → budget=18；editor=2(content=2)+status=1=3 → 余量 15；popup=17 → 应缩至 15
    const shrunk = allocateFixedBudget({
      viewportRows: 19,
      overlay: 0,
      ask: 0,
      popup: 17,
      editor: 2,
      editorContent: 2,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    expect(shrunk).toMatchObject({ popup: 15, editor: 2, status: 1, total: 18 });
    // 余量 <= 0 才整段隐（viewportRows=4 → budget=3；editor=2+status=1=3 → 余量 0 → popup=0）
    const hidden = allocateFixedBudget({
      viewportRows: 4,
      overlay: 0,
      ask: 0,
      popup: 17,
      editor: 2,
      editorContent: 2,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    expect(hidden).toMatchObject({ popup: 0, editor: 2, status: 1, total: 3 });
  });

  it('owned 底部区上限参数 maxTotalRows：缺席维持 rows-1，在场按 min(rows-1, maxTotalRows) 夹紧总预算', () => {
    // 缺席或非有限值维持 rows - 1
    expect(fixedBudgetRows(30)).toBe(29);
    expect(fixedBudgetRows(30, Infinity)).toBe(29);
    // owned 上限更紧时夹紧；更宽时不突破 rows - 1；极小值下限兜 1
    expect(fixedBudgetRows(30, 12)).toBe(12);
    expect(fixedBudgetRows(30, 50)).toBe(29);
    expect(fixedBudgetRows(30, 0)).toBe(1);

    const baseInput = {
      viewportRows: 30,
      overlay: 0,
      ask: 0,
      popup: 4,
      editor: 8,
      editorContent: 6,
      todo: 5,
      tool: 3,
      statusWanted: 2,
    };
    // 缺席 maxTotalRows：预算 29，总和 22 零截断
    expect(allocateFixedBudget(baseInput)).toMatchObject({
      editor: 8,
      todo: 5,
      tool: 3,
      popup: 4,
      status: 2,
      total: 22,
    });
    // 传入第二参 maxTotalRows=10：总预算夹至 10 → 编辑器收至 6、tool 隐、todo 隐、status 行2 隐（保行1）、
    // 弹层满 4（R69 七勘①：余量 10 − 状态行 1 − 保底槽 min(6, 3) = 6 ≥ 4——编辑器保底槽之外的内容行
    // 〔6 − 3 = 3 行〕先于弹层缩让；修前按编辑器制度位取余量 = 3 令弹层缩至 3、编辑器 6）→ 编辑器末位
    // 硬夹至 5（10 − 4 − 1）→ total=10
    const viaArg = allocateFixedBudget(baseInput, 10);
    expect(viaArg).toMatchObject({
      editor: 5,
      tool: 0,
      todo: 0,
      status: 1,
      popup: 4,
      total: 10,
    });
    // 传入 input.maxTotalRows=10 同效
    const viaField = allocateFixedBudget({ ...baseInput, maxTotalRows: 10 });
    expect(viaField).toEqual(viaArg);
  });

  it('maxTotalRows 不改梯位：恒保段（overlay / ask / 行1）仍满高不截、编辑器末位硬夹兜住总预算（R69 owned 同律——修前「内容行硬地板」令 total 9 越 6 行上限）', () => {
    // 视口 30 行、上限 6：overlay 2 + ask 1 + 编辑器内容 5 + 行1 = 9 > 6——恒保段不动刀、
    // 行2 让位后余量 2 行归编辑器（末位硬夹：min(制度位 5, max(1, 2)) = 2）、total 恰 = 上限
    const out = allocateFixedBudget(
      {
        viewportRows: 30,
        overlay: 2,
        ask: 1,
        popup: 0,
        editor: 7,
        editorContent: 5,
        todo: 4,
        tool: 2,
        statusWanted: 2,
      },
      6,
    );
    expect(out).toMatchObject({ overlay: 2, ask: 1, editor: 2, todo: 0, tool: 0, status: 1, total: 6 });
    expect(out.editorClamped).toBe(true); // 2 < 内容 5——进内部滚动
    // 无 overlay / ask 形：长稿独撑同被末位硬夹（R69 inline「无显式帽仅受牺牲梯钳制」的
    // 兑现形——修前梯不夹编辑器：editor 10 / total 11 越 7 行屏预算 6，固定区超屏）
    const lone = allocateFixedBudget({
      viewportRows: 7,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 12,
      editorContent: 10,
      todo: 0,
      tool: 0,
      statusWanted: 1,
    });
    expect(lone).toMatchObject({ editor: 5, status: 1, total: 6, editorClamped: true });
  });

  it('纯函数零跨帧态（R69 首轮冷读 S6(a) 改锁——原「同输入两次调用相等」近恒真）：先走一趟夹态 + 迟滞保持调用后的无迟滞输入调用与冷启动调用同输出；输入对象不被改写', () => {
    const input = {
      viewportRows: 7,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 13,
      editorContent: 11,
      todo: 0,
      tool: 0,
      statusWanted: 2,
    };
    const cold = allocateFixedBudget(input);
    expect(cold).toMatchObject({ editor: 5, editorClamped: true });
    // 夹态 + 迟滞保持调用（携上帧夹高、预算恰增 1 行——保持原夹高 5）：若本件暗持模块级
    // 「上帧夹高」隐藏态，随后无迟滞输入的调用会读到陈值而偏离冷启动输出
    const held = allocateFixedBudget({ ...input, viewportRows: 8, prevClampHeight: 5 });
    expect(held).toMatchObject({ editor: 5, editorClamped: true });
    expect(allocateFixedBudget(input)).toEqual(cold);
    // 输入对象不被改写（冻结输入不抛——量高输入只读、输出为新对象）
    const frozen = Object.freeze({ ...input });
    const before = JSON.stringify(frozen);
    expect(() => allocateFixedBudget(frozen)).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
    expect(allocateFixedBudget(frozen)).not.toBe(frozen);
  });
});

/** 表驱动基线输入（R69 末位硬夹 / 夹高迟滞锁共用——按例覆写个别键） */
const clampBase = {
  overlay: 0,
  ask: 0,
  popup: 0,
  todo: 0,
  tool: 0,
} as const;

describe('allocateFixedBudget 牺牲梯末位硬夹（R69 inline 钳制承载面——07 篇 L211 落码勘正 / 勘正 / 再勘正）', () => {
  it.each([
    {
      // 修前红：梯不夹编辑器 → editor 11 / total 12（固定区越 7 行屏）
      name: '11 行稿入 7 行屏：状态行行1 恒保底 + 编辑器硬夹至剩余预算 5 行',
      input: { viewportRows: 7, editor: 13, editorContent: 11, statusWanted: 2 },
      want: { editor: 5, status: 1, total: 6, editorClamped: true },
    },
    {
      name: '10 行稿单行状态行：预算 6 − 状态 1 = 5 行',
      input: { viewportRows: 7, editor: 12, editorContent: 10, statusWanted: 1 },
      want: { editor: 5, status: 1, total: 6, editorClamped: true },
    },
    {
      // 锁「只下不上」：勘正①被再勘正①取代的 clamp(保底槽, 剩余, 自然高) 会把编辑器抬回 4
      name: '预算 7 / 内容 3 / 工具 3 / 状态 2：编辑器制度位 3 行不回抬（梯后余量 1 行归转录区）',
      input: { viewportRows: 8, editor: 5, editorContent: 3, tool: 3, statusWanted: 2 },
      want: { editor: 3, tool: 1, status: 2, total: 6, editorClamped: false },
    },
    {
      name: '夹态边界：只吃垫（实得高 = 内容行数）不进夹态——垫让路后内容行保全',
      input: { viewportRows: 6, editor: 5, editorContent: 3, statusWanted: 1 },
      want: { editor: 3, status: 1, total: 4, editorClamped: false },
    },
    {
      name: '下限 1 行：恒保段占满预算后编辑器仍保 1 行（残余溢出如实返回——兜底归 baseRow 钳 0）',
      input: { viewportRows: 3, overlay: 2, ask: 1, editor: 6, editorContent: 5, statusWanted: 2 },
      want: { overlay: 2, ask: 1, editor: 1, status: 1, total: 5, editorClamped: true },
      overBudget: true, // 恒保段之和已越预算——总高不变式按条款不辖本形
    },
    {
      name: '状态行行1 恒保底序先于本夹：行2 让至 1 后编辑器再夹',
      input: { viewportRows: 4, editor: 6, editorContent: 5, statusWanted: 2 },
      want: { editor: 2, status: 1, total: 3, editorClamped: true },
    },
    {
      name: '空稿最小高铺垫让尽即达内容高——不夹（内容 1 = 实得 1）',
      input: { viewportRows: 3, editor: 5, editorContent: 1, statusWanted: 2 },
      want: { editor: 1, status: 1, total: 2, editorClamped: false },
    },
  ])('$name', ({ input, want, overBudget }) => {
    const out = allocateFixedBudget({ ...clampBase, ...input });
    expect(out).toMatchObject(want);
    // 不变式：总高 ≤ 视口 − 1（恒保段占满预算的极端形除外——条款只兜不截模态栈）
    if (overBudget !== true) expect(out.total).toBeLessThanOrEqual(Math.max(1, input.viewportRows - 1));
  });
});

describe('allocateFixedBudget 夹高迟滞（R69——跨帧态由编排层持有：上帧夹高作输入、本帧是否夹态作输出）', () => {
  /** 11 行稿 + 上下垫（量高 13）双行状态行栈——各例只动视口与上帧夹高 */
  const draft = { editor: 13, editorContent: 11, statusWanted: 2 };

  it.each([
    {
      name: '上帧非夹态（输入缺席）：本帧越预算即落剩余预算行',
      viewportRows: 7,
      prevClampHeight: undefined,
      want: { editor: 5, editorClamped: true },
    },
    {
      name: '预算减一行：夹高即落（不变式「总高 ≤ 视口 − 1」不受迟滞让位）',
      viewportRows: 6,
      prevClampHeight: 5,
      want: { editor: 4, status: 1, total: 5, editorClamped: true },
    },
    {
      name: '预算恰增 1 行：保持原夹高（不随余量涨 1——防整块重排抖动）',
      viewportRows: 8,
      prevClampHeight: 5,
      want: { editor: 5, status: 1, total: 6, editorClamped: true },
    },
    {
      name: '预算增 2 行及以上：即跟新剩余预算行',
      viewportRows: 9,
      prevClampHeight: 5,
      want: { editor: 7, status: 1, total: 8, editorClamped: true },
    },
    {
      name: '预算持平：保持（余量 = 原夹高）',
      viewportRows: 7,
      prevClampHeight: 5,
      want: { editor: 5, status: 1, total: 6, editorClamped: true },
    },
    {
      name: '预算恢复——梯不进截断：无帽原样呈现（垫与最小高回补）并退出夹态',
      viewportRows: 20,
      prevClampHeight: 5,
      want: { editor: 13, status: 2, total: 15, editorClamped: false },
    },
    {
      name: '预算恢复——仍在截断态但余量已达内容行：实得 = 内容行、垫不回补、退出夹态',
      viewportRows: 13,
      prevClampHeight: 5,
      want: { editor: 11, status: 1, total: 12, editorClamped: false },
    },
  ])('$name', ({ viewportRows, prevClampHeight, want }) => {
    const out = allocateFixedBudget({
      ...clampBase,
      ...draft,
      viewportRows,
      ...(prevClampHeight === undefined ? {} : { prevClampHeight }),
    });
    expect(out).toMatchObject(want);
  });

  it('余量恰达内容行的「预算恰增 1 行」不迟滞让位：夹态随之退出（不让全稿可容时仍留 1 行隐藏）', () => {
    // 内容 5 / 量高 7：视口 7 → 预算 6、状态 1 → 余量 5 = 内容行；上帧夹高 4 = 余量 − 1
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 7,
      editor: 7,
      editorContent: 5,
      statusWanted: 1,
      prevClampHeight: 4,
    });
    expect(out).toMatchObject({ editor: 5, status: 1, total: 6, editorClamped: false });
  });

  it('内容增长不改变夹高；内容缩至夹高之下即如实收至内容高并退出夹态', () => {
    // 内容 11 → 20 行（量高 22）、预算不变：夹高仍 5
    const grown = allocateFixedBudget({
      ...clampBase,
      viewportRows: 7,
      editor: 22,
      editorContent: 20,
      statusWanted: 2,
      prevClampHeight: 5,
    });
    expect(grown).toMatchObject({ editor: 5, status: 1, total: 6, editorClamped: true });
    // 内容 11 → 3 行（量高 5）：制度位后 sum 5 ≤ 预算 6——状态行两行全保、余量 4 ≥ 内容 3
    // ——实得 3、非夹态
    const shrunk = allocateFixedBudget({
      ...clampBase,
      viewportRows: 7,
      editor: 5,
      editorContent: 3,
      statusWanted: 2,
      prevClampHeight: 5,
    });
    expect(shrunk).toMatchObject({ editor: 3, status: 2, total: 5, editorClamped: false });
  });
});

describe('allocateFixedBudget 弹层余量按编辑器保底槽取式（R69 七勘①——07 篇 L211 八勘① 四锁：状态行想占 2 让至 1、无腿无 ask、单帧无夹高账）', () => {
  /** 10 视觉行长稿（量高 12 = 内容 10 + 垫 2）配 4 行补全弹层、双行状态栈——各例只动视口 */
  const longDraftPopup = { editor: 12, editorContent: 10, popup: 4, statusWanted: 2 };

  it.each([
    {
      // 修前红：余量按编辑器制度位（全稿内容高 10）取 → 预算 11 − 10 − 状态行 1 = 0 → 弹层整隐、编辑器 10
      name: '12 行屏 10 视觉行长稿配 4 行补全弹层：弹层 4 行在场、编辑器夹至 6（预算 11 − 弹层 4 − 状态行 1）',
      viewportRows: 12,
      want: { popup: 4, editor: 6, status: 1, total: 11, editorClamped: true },
    },
    {
      // 修前红：弹层整隐、编辑器 9
      name: '11 行屏：弹层 4、编辑器 5（余量 10 − 状态行 1 − 保底槽 3 = 6 ≥ 4 弹层满高；编辑器取其余量）',
      viewportRows: 11,
      want: { popup: 4, editor: 5, status: 1, total: 10, editorClamped: true },
    },
    {
      // 修前红：弹层整隐、编辑器 4
      name: '6 行屏：弹层缩至 1（余量 5 − 状态行 1 − 保底槽 3 = 1——保底槽之外别无余量才缩）、编辑器 3',
      viewportRows: 6,
      want: { popup: 1, editor: 3, status: 1, total: 5, editorClamped: true },
    },
    {
      // 修前红同形（弹层隐、编辑器 3）——本例锁「余量不足 1 行才隐」的下界：余量恰 0
      name: '5 行屏：弹层隐（余量 4 − 状态行 1 − 保底槽 3 = 0 不足 1 行）、编辑器取全部余量 3',
      viewportRows: 5,
      want: { popup: 0, editor: 3, status: 1, total: 4, editorClamped: true },
    },
  ])('$name', ({ viewportRows, want }) => {
    const out = allocateFixedBudget({ ...clampBase, ...longDraftPopup, viewportRows });
    expect(out).toMatchObject(want);
    // 不变式：固定区总高 ≤ 视口 − 1
    expect(out.total).toBeLessThanOrEqual(viewportRows - 1);
  });

  it('变式手推：ask 行在场——ask 恒保段入「其余段实占」，弹层余量再减 1、编辑器随之再让 1（12 行屏：弹层 4、编辑器 5）', () => {
    const out = allocateFixedBudget({ ...clampBase, ...longDraftPopup, viewportRows: 12, ask: 1 });
    // 余量 = 11 − 状态行 1 − ask 1 − 保底槽 3 = 6 ≥ 4 → 弹层满高；编辑器 = 11 − 4 − 1 − 1 = 5
    expect(out).toMatchObject({ popup: 4, editor: 5, ask: 1, status: 1, total: 11, editorClamped: true });
    // 让位腿（tool / todo）在场：低段先缩后隐全让（10 行稿形下腿恒隐），弹层余量与无腿形同值
    const legs = allocateFixedBudget({ ...clampBase, ...longDraftPopup, viewportRows: 12, tool: 3, todo: 5 });
    expect(legs).toMatchObject({ tool: 0, todo: 0, popup: 4, editor: 6, status: 1, total: 11 });
  });

  it('七勘①连带：弹层余量取式不改梯位——弹层仍后于工具／todo／状态行行 2 让位（八勘①：末位让位段只辖计算步序、不辖优先级）', () => {
    // 短稿（内容 2）+ 弹层 4 + 工具 3 + todo 3 + 双行状态栈 @ 8 行屏（预算 7）：编辑器制度位 2 后 12 仍超
    // → tool 3→1→0 → todo 3→1→0 → 状态行行 2 隐（6 ≤ 7 达标）→ 弹层不缩不隐
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 8,
      popup: 4,
      editor: 4,
      editorContent: 2,
      tool: 3,
      todo: 3,
      statusWanted: 2,
    });
    expect(out).toMatchObject({ popup: 4, editor: 2, tool: 0, todo: 0, status: 1, total: 7 });
  });
});

describe('allocateFixedBudget 回搜行计入内容行数（R69 九勘①②——contentRows 单源供数：制度位下界 / 夹态判据 / 保底槽三处同取；回搜行在场末位硬夹下界取 2）', () => {
  it('8 行稿加回搜行入 12 行屏（内容行数 9 = 视觉 8 + 回搜 1）：制度位下界计入回搜行——分配 9 行、不判夹态（修前红：内容行数 8 → 分配 8、视图隐首行画 ↑）', () => {
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 12,
      editor: 11, // 量高 = 呈现 8 + 垫 2 + 回搜行 1
      editorContent: 9,
      editorSearchRows: 1,
      statusWanted: 1,
    });
    // 预算 11：制度位收至 9 后 10 ≤ 11 达标——回搜行与 8 行正文全容
    expect(out).toMatchObject({ editor: 9, status: 1, total: 10, editorClamped: false });
  });

  it('1 行稿 + 回搜行 + 4 行弹层入 6 行屏：弹层 2 / 编辑器 2——保底槽 min(内容行数 2, 3) 含回搜行（禁只补制度位与夹态判据：彼形弹层多占 1 行、编辑器实得全被回搜行吃掉、内容视口 0 行）', () => {
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 6,
      popup: 4,
      editor: 6, // 夹具量高（Phase 0 P0-G 前空稿同态值 = 呈现最小高 3 + 垫 2 + 回搜行 1；现值 4——输入仍合法）
      editorContent: 2, // 视觉 1 + 回搜 1
      editorSearchRows: 1,
      statusWanted: 1,
    });
    // 预算 5：制度位收至 2 → 弹层余量 5 − 状态行 1 − 保底槽 2 = 2 → 弹层 2；编辑器 = 5 − 2 − 1 = 2
    // = 回搜行 1 + 内容视口 1 行——非夹态
    expect(out).toMatchObject({ popup: 2, editor: 2, status: 1, total: 5, editorClamped: false });
  });

  it('九勘②：回搜行在场时末位硬夹下界取 2——恒保段占满预算的极端形下仍保内容视口 1 行（修前红：下界 1 → 回搜行独占、内容视口 0 行）', () => {
    // 3 行屏预算 2 被 overlay 1 + 状态行 1 占满：编辑器仍保 2（回搜行 1 + 正文 1），总高如实越预算
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 3,
      overlay: 1,
      editor: 6,
      editorContent: 2,
      editorSearchRows: 1,
      statusWanted: 1,
    });
    expect(out).toMatchObject({ overlay: 1, editor: 2, status: 1, total: 4 });
    expect(out.editorClamped).toBe(false); // 2 = 内容行数——恰容、非夹态
    // 对照：无回搜行同形下界仍 1（EDITOR_MIN_HEIGHT 不动）
    const noSearch = allocateFixedBudget({
      ...clampBase,
      viewportRows: 3,
      overlay: 1,
      editor: 5,
      editorContent: 1,
      statusWanted: 1,
    });
    expect(noSearch).toMatchObject({ editor: 1, total: 3 });
  });

  it('回搜行在场 + 夹态：10 行屏 8 行稿加回搜行（内容行数 9）分配 8 行判夹态——下界 2 不抬回制度位（只下不上）', () => {
    // 预算 9：制度位收至 9 后 10 仍超 → 状态行行 2 已 1 → 末位硬夹 min(9, max(2, 9 − 1)) = 8 < 9 夹态
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 10,
      editor: 11,
      editorContent: 9,
      editorSearchRows: 1,
      statusWanted: 1,
    });
    expect(out).toMatchObject({ editor: 8, status: 1, total: 9, editorClamped: true });
  });

  it('十一勘①：夹高迟滞保持不破回搜行下界——上帧夹 1、开回搜后余量取下界 2，保持不得压回 1（修前红：保持赋值落在下界取值之后 → editor 1、内容视口 0 行）', () => {
    // 帧 1：3 行屏（预算 2）状态行 1 → 编辑器夹 1（账 = 1）
    const frame1 = allocateFixedBudget({
      ...clampBase,
      viewportRows: 3,
      editor: 12,
      editorContent: 10,
      statusWanted: 1,
    });
    expect(frame1).toMatchObject({ editor: 1, editorClamped: true });
    // 帧 2：开回搜（内容行数 +1、回搜行 1）——余量 = max(2, 2 − 1) = 2 = 上帧夹高 + 1：修前落保持路压回 1
    const frame2 = allocateFixedBudget({
      ...clampBase,
      viewportRows: 3,
      editor: 13,
      editorContent: 11,
      editorSearchRows: 1,
      statusWanted: 1,
      prevClampHeight: 1,
    });
    expect(frame2.editor).toBe(2); // 回搜行 1 + 正文 1 行（下界是绝对的）
    expect(frame2.editorClamped).toBe(true);
  });

  it('十一勘②：弹层在场时保底槽优先于夹高迟滞保持——上帧夹 2、弹层按保底槽缩后编辑器取 3（修前红：保持压回 2、让出的 1 行空归转录区）', () => {
    // 9 行屏（预算 8）：ask 1 + 状态行 1 + 弹层 5 + 21 行稿 → 弹层余量 = 8 − 2 − min(21, 3) = 3；
    // 编辑器余量 = 8 − 2 − 3 = 3 = 上帧夹高 2 + 1——保底槽在场即保持让位
    const out = allocateFixedBudget({
      ...clampBase,
      viewportRows: 9,
      ask: 1,
      popup: 5,
      editor: 21,
      editorContent: 21,
      statusWanted: 1,
      prevClampHeight: 2,
    });
    expect(out).toMatchObject({ popup: 3, editor: 3, status: 1, total: 8, editorClamped: true });
    // 对照：同形无弹层且余量恰 +1（上帧夹 5）——保持律照旧生效（保持让位只在保底槽在场时）
    const noPopup = allocateFixedBudget({
      ...clampBase,
      viewportRows: 9,
      ask: 1,
      editor: 21,
      editorContent: 21,
      statusWanted: 1,
      prevClampHeight: 5,
    });
    expect(noPopup.editor).toBe(5);
  });
});

describe('overlayCapRows 恒满高族视口帽（R69 四勘帽式单源——inline layoutFixed 与 owned layoutOwnedFixed 共用）', () => {
  it('帽 = max(0, 预算行 − 状态行想占高 − ask 行 − 编辑器保底槽 min(内容行数, 3))；让位腿不入帽式；下界 0 不取负', () => {
    // 24 行屏 owned 帽 16：预算 16 − 状态行 1 − ask 0 − 保底槽 3（内容 10 / 14 均夹至 3）= 12
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 1, askRows: 0, editorContentRows: 10 })).toBe(12);
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 1, askRows: 0, editorContentRows: 14 })).toBe(12);
    // 短稿：保底槽 = 内容行数本身（2 行稿保 2）
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 1, askRows: 0, editorContentRows: 2 })).toBe(13);
    // 空稿（内容 1）：保底槽 1
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 1, askRows: 0, editorContentRows: 1 })).toBe(14);
    // ask 行与状态行想占 2 同扣
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 2, askRows: 1, editorContentRows: 10 })).toBe(10);
    // 下界 0：4 行屏预算 3 − 状态行 2 − 保底槽 3 → 负值钳 0（面板零高不出段、不取负）
    expect(overlayCapRows({ budgetRows: 3, statusWanted: 2, askRows: 0, editorContentRows: 10 })).toBe(0);
    // 编辑器被 Inline 视图替换（内容行数供 0）：保底槽 0——帽只扣状态行与 ask
    expect(overlayCapRows({ budgetRows: 16, statusWanted: 1, askRows: 1, editorContentRows: 0 })).toBe(14);
  });
});

describe('allocateFixedBudget `?` 速查覆盖层位（R158——07 篇 L245 3d 规范先行，设计稿 §5.2 R-e `shortcuts` 段：只吃梯后余量）', () => {
  /** 基线输入：24 行屏空稿形——编辑器 3（内容 1 + 垫 2）、状态行 2，其余段缺席（预算 23） */
  const EMPTY_DRAFT = {
    overlay: 0,
    ask: 0,
    popup: 0,
    editor: 3,
    editorContent: 1,
    todo: 0,
    tool: 0,
    statusWanted: 2,
  } as const;
  /** 去掉速查位与总高后的各段分配（逐段对拍用） */
  const core = (
    out: ReturnType<typeof allocateFixedBudget>,
  ): Omit<ReturnType<typeof allocateFixedBudget>, 'shortcuts' | 'total'> => {
    const { shortcuts: _shortcuts, total: _total, ...rest } = out;
    void _shortcuts;
    void _total;
    return rest;
  };

  it('余量内取高：想占 17 行入 23 行预算（其余段和 5）→ 17；total 含速查 = 22', () => {
    const out = allocateFixedBudget({ viewportRows: 24, ...EMPTY_DRAFT, shortcuts: 17 });
    expect(out.shortcuts).toBe(17);
    expect(out.total).toBe(22);
    expect(out.editor).toBe(3);
    expect(out.status).toBe(2);
  });

  it('想占高过余量：按余量截（18）而非触发截断态——其余段原值不动刀、编辑器不夹', () => {
    const out = allocateFixedBudget({ viewportRows: 24, ...EMPTY_DRAFT, shortcuts: 40 });
    expect(out.shortcuts).toBe(18); // 23 − 5
    expect(out.total).toBe(23);
    expect(out.editor).toBe(3); // 未被速查挤入制度位（3 = 内容 1 + 垫 2 原值）
    expect(out.editorClamped).toBe(false);
    expect(out.status).toBe(2);
  });

  it('速查想占高不入截断判据：同一输入加不加速查，其余各段分配逐段相等（速查不挤任何既有段）', () => {
    // 10 行屏 + 8 行稿（内容 6）：预算 9 < 其余段和 11 → 截断态——速查恒隐、各段与无速查时全等
    const tight = {
      viewportRows: 10,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 4,
      tool: 2,
      statusWanted: 2,
    } as const;
    const without = allocateFixedBudget({ ...tight });
    const withOverlay = allocateFixedBudget({ ...tight, shortcuts: 20 });
    expect(withOverlay.shortcuts).toBe(0);
    expect(core(withOverlay)).toEqual(core(without));
  });

  it('截断态后仍有余量：余量归速查（各段让位落定后的剩余预算行）', () => {
    // 12 行屏 8 行稿（内容 6）+ todo 4 + tool 2：预算 11；让位后 tool 隐、todo 缩 1 → 余量归速查
    const out = allocateFixedBudget({
      viewportRows: 12,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 4,
      tool: 2,
      statusWanted: 2,
      shortcuts: 9,
    });
    const reference = allocateFixedBudget({
      viewportRows: 12,
      overlay: 0,
      ask: 0,
      popup: 0,
      editor: 8,
      editorContent: 6,
      todo: 4,
      tool: 2,
      statusWanted: 2,
    });
    expect(reference.total).toBeLessThan(11); // 让位后有余量（梯只下不上——垫不回补）
    expect(out.shortcuts).toBe(11 - reference.total);
    expect(out.total).toBe(11);
    expect(core(out)).toEqual(core(reference));
  });

  it('缺席 = 0（既有调用零变）；owned maxTotalRows 夹紧下同律（预算按夹紧值取余量）', () => {
    expect(allocateFixedBudget({ viewportRows: 24, ...EMPTY_DRAFT }).shortcuts).toBe(0);
    // owned 帽 8：预算 min(23, 8) = 8 → 余量 8 − 5 = 3
    const owned = allocateFixedBudget({ viewportRows: 24, ...EMPTY_DRAFT, shortcuts: 12 }, 8);
    expect(owned.shortcuts).toBe(3);
    expect(owned.total).toBe(8);
  });

  it('Phase 0 P0-9：EDITOR_RESERVE_ROWS 独立维持 3，不随 MIN_PRESENTED_LINES 纠偏为 1 而联动（九勘④两数各计）', () => {
    expect(MIN_PRESENTED_LINES).toBe(1);
    expect(EDITOR_RESERVE_ROWS).toBe(3);
  });
});
