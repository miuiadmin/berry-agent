/**
 * RewindPicker 回退点选择器副屏件测试（2026-09-30 会话管理命令批批3——
 * 05 §5.3 翻案笔②无参选择器形态）：manifest 行渲染 / 打字过滤（增词/删词）/
 * 两步确认（Enter 进 preview 三账行 → Esc 回列表 → 再 Enter 先收屏再
 * onRestore）/ 预演失败 errorText 形（Enter 不进 restore）/ 退出闭锁单次。
 */
import { describe, expect, it, vi } from 'vitest';
import type { InputEvent, KeyEvent, MouseEvent } from '../../engine/index.js';
import { CellGrid } from '../../engine/index.js';
import { RewindPicker } from './rewind-picker.js';
import type { RewindPickerOptions } from './rewind-picker.js';
import type { UiRewindPreview } from '../../../contracts/index.js';
import { BaseError } from '../../../contracts/index.js';
import { DARK_PALETTE, DEFAULT_THEME, resolveTheme } from '../theme/index.js';

/** key 事件夹具 */
const k = (key: string, mods: Partial<KeyEvent> = {}): KeyEvent => ({
  kind: 'key',
  key,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
  phase: 'press',
  ...mods,
});

/** text 事件夹具（kitty 打字轨） */
const t = (text: string): InputEvent => ({ kind: 'text', text }) as InputEvent;

/** paste 事件夹具（引擎 2004 常开——真终端粘贴走 paste kind 而非 text） */
const paste = (text: string): InputEvent => ({ kind: 'paste', text }) as InputEvent;

/** mouse 滚轮事件夹具 */
const wheel = (dir: 'wheel-up' | 'wheel-down'): MouseEvent => ({
  kind: 'mouse',
  phase: 'press',
  button: dir,
  col: 0,
  row: 1,
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
});

/** 读回一行（trimEnd） */
function readRow(grid: CellGrid, row: number, width: number): string {
  let out = '';
  for (let col = 0; col < width; col++) out += grid.getCell(row, col)?.grapheme ?? ' ';
  return out.trimEnd();
}

/** 测试条目（manifestLine 成品行——插件域组装形） */
const TEST_ENTRIES: readonly { id: string; line: string }[] = [
  { id: 'm-second0001', line: '- m-second… 2026-09-30 12:00:00〔修改前快照〕3 文件 · 回退点 seq=5' },
  { id: 'm-first00002', line: '- m-first0… 2026-09-30 11:00:00〔修改前快照〕1 文件 · 回退点 seq=2' },
  { id: 'm-backup0003', line: '- m-backup… 2026-09-30 10:00:00〔回退前快照〕2 文件 · 回退点 seq=1' },
];

/** 预演回执夹具 */
const PREVIEW_OK: UiRewindPreview = { restoreCount: 2, deleteCount: 1, untouchedCount: 0 };

function makePicker(overrides: Partial<RewindPickerOptions> = {}) {
  const onPreview = vi.fn(async (): Promise<UiRewindPreview> => ({ ...PREVIEW_OK }));
  const onRestore = vi.fn(async (): Promise<void> => undefined);
  const onExit = vi.fn();
  const onInterrupt = vi.fn();
  const onQuit = vi.fn();
  const picker = new RewindPicker({
    entries: TEST_ENTRIES,
    actions: { onPreview, onRestore },
    onExit,
    sessionId: 'sess-abcdef1234567890',
    onInterrupt,
    onQuit,
    ...overrides,
  });
  return { picker, onPreview, onRestore, onExit, onInterrupt, onQuit };
}

function paint(picker: RewindPicker, width = 72): CellGrid {
  const grid = new CellGrid(width, picker.measure(width));
  picker.render(grid, { row: 0, col: 0, width, height: grid.rows });
  return grid;
}

describe('RewindPicker 呈现（list 段）', () => {
  it('标题行 + manifest 成品行全列 + 底行键路提示', () => {
    const { picker } = makePicker();
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('回退点');
    expect(readRow(grid, 0, 72)).toContain('3 个');
    expect(readRow(grid, 1, 72)).toContain('m-second…');
    expect(readRow(grid, 1, 72)).toContain('修改前快照');
    expect(readRow(grid, 2, 72)).toContain('m-first0…');
    expect(readRow(grid, 3, 72)).toContain('回退前快照');
    expect(readRow(grid, grid.rows - 1, 72)).toContain('enter 预览');
    expect(readRow(grid, grid.rows - 1, 72)).toContain('打字过滤');
    expect(readRow(grid, grid.rows - 1, 72)).toContain('q/esc 返回'); // 底行键序全域统一形（46:2 离群归队）
  });

  it('光标 › 在首行 + ↑↓ 移动', () => {
    const { picker } = makePicker();
    let grid = paint(picker);
    expect(readRow(grid, 1, 72).startsWith('›')).toBe(true);
    picker.handleEvent(k('down'));
    grid = paint(picker);
    expect(readRow(grid, 2, 72).startsWith('›')).toBe(true);
    expect(readRow(grid, 1, 72).startsWith('›')).toBe(false);
    picker.handleEvent(k('up'));
    grid = paint(picker);
    expect(readRow(grid, 1, 72).startsWith('›')).toBe(true);
  });

  it('滚轮滚动（件族面——WHEEL_LINES 3 行跳，3 条清单即跳末条）', () => {
    const { picker } = makePicker();
    picker.handleEvent(wheel('wheel-down'));
    const grid = paint(picker);
    expect(readRow(grid, 3, 72).startsWith('›')).toBe(true); // 末条（offset 0 窗内第三条=行 3）
  });
});

describe('RewindPicker 打字过滤', () => {
  it('打字即时过滤（CJK 多字符 chunk 全串入词）+ backspace 逐字符删词回全量', () => {
    const { picker } = makePicker();
    picker.handleEvent(t('退前'));
    let grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('1 个');
    expect(readRow(grid, 1, 72)).toContain('回退前快照');
    picker.handleEvent(k('backspace')); // 「退前」→「退」（UTF-16 单位删——'退' 三条共有即回全量）
    grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('3 个');
    picker.handleEvent(k('backspace')); // 「退」→ 空（全量保持）
    grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('3 个');
  });

  it('空过滤词下 backspace 零动作——浏览位不动（修前红：光标强拉回首行视口回卷顶,与行内「空词零动作」契约矛盾；挖掘 34 轮）', () => {
    const { picker } = makePicker();
    picker.handleEvent(k('end')); // 光标到末条
    let grid = paint(picker);
    expect(readRow(grid, 3, 72).startsWith('›')).toBe(true); // 末条在选
    picker.handleEvent(k('backspace')); // 空词——零动作
    grid = paint(picker);
    expect(readRow(grid, 3, 72).startsWith('›')).toBe(true); // 修前红：› 跳回首条（row 1）
    expect(readRow(grid, 1, 72).startsWith('›')).toBe(false);
  });

  it('空结果诚实呈现（无匹配行 + 过滤词回显）', () => {
    const { picker } = makePicker();
    picker.handleEvent(t('z'));
    picker.handleEvent(t('z'));
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('0 个');
    expect(readRow(grid, 1, 72)).toContain('无匹配');
    expect(readRow(grid, grid.rows - 1, 72)).toContain('过滤：zz_');
  });

  it('id 全形也命中（用户贴全 id 搜索路）', () => {
    const { picker } = makePicker();
    picker.handleEvent(t('m-first00002'));
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('1 个');
  });

  it('粘贴入词（paste 轨接线——修前 kind:paste 落终局吞，贴全 id 搜索在真终端死路；挖掘 34 轮）', () => {
    const { picker } = makePicker();
    picker.handleEvent(paste('m-first00002'));
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('1 个'); // 修前红：paste 被吞仍 '3 个'
    expect(readRow(grid, 1, 72)).toContain('m-first0…');
  });

  it('粘贴剥换行（单行过滤词无换行语义——与向导单行件同律）', () => {
    const { picker } = makePicker();
    picker.handleEvent(paste('m-first00002\r\n'));
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('1 个');
  });

  it('preview 视图粘贴终局吞（无过滤面——打字不得污染过滤词）', () => {
    const { picker } = makePicker();
    picker.handleEvent(k('enter')); // 进 preview
    picker.handleEvent(paste('q'));
    expect(picker['view']).toBe('preview'); // 未被误读为 q 返回键
  });
});

describe('RewindPicker 两步确认（preview → 确认 restore）', () => {
  it('Enter 进 preview 视图：onPreview 被调（参数=选中 id）+ 三账行 + 警告行', async () => {
    const { picker, onPreview } = makePicker();
    picker.handleEvent(k('enter'));
    expect(onPreview).toHaveBeenCalledWith('m-second0001');
    // onPreview 是异步——等微任务冲刷后重画
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(all).toContain('恢复 2 · 删除 1 · 不动 0'); // 三账行标记位
    expect(all).toContain('你手动改的文件保持不动'); // 警告行（警示语义完整——只还原 berry 记录的改动）
    expect(all).toContain('回退只还原'); // 警示前半——还原范围点名（berry 记录的改动）
    expect(all).toContain('enter 确认回退'); // 段二提示
    expect(all).toContain('q/esc 返回'); // 返回路提示（key 轨 q 与 text 轨 q 实返回列表——文案如实）
    expect(all).not.toContain('· esc 返回列表'); // 旧形反向锁：底行段提示漏 q 残形不再现
  });

  it('preview 加载中有等待态行（onPreview 未决不显账行）', () => {
    let resolvePreview: (value: UiRewindPreview) => void = () => undefined;
    const onPreview = vi.fn(
      () =>
        new Promise<UiRewindPreview>((resolve) => {
          resolvePreview = resolve;
        }),
    );
    const { picker } = makePicker({ actions: { onPreview, onRestore: vi.fn(async () => undefined) } });
    picker.handleEvent(k('enter'));
    const grid = paint(picker);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(all).toContain('预览中');
    expect(all).not.toContain('恢复 2');
    resolvePreview({ ...PREVIEW_OK });
  });

  it('Esc 回列表（preview 段不退面板——返回列表语义）', async () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('escape'));
    const grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('3 个'); // 回 list 标题
    expect(onExit).not.toHaveBeenCalled(); // 面板未退出
  });

  it('preview 段 text 轨门控：打 q 返回列表不退面板、普通打字不改过滤词（与 key 轨同律）', async () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    // 修前红位：text 轨 q 原走 typeFilter→exit()——直退面板（key 轨同键是
    // 返回列表）双轨语义分叉；门控后与 key 轨对齐（kitty 终端打 q 期望同律）
    picker.handleEvent(t('q'));
    expect(onExit).not.toHaveBeenCalled(); // 不退面板
    expect(readRow(paint(picker), 0, 72)).toContain('3 个'); // 回 list 标题
    // 再进 preview 后打普通字：终局吞——preview 段无过滤面，打字不得改过滤词
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(t('x'));
    picker.handleEvent(k('escape'));
    expect(readRow(paint(picker), 0, 72)).toContain('3 个'); // 过滤词仍空（全量 3 个）
  });

  it('段二 Enter：先收屏（onExit）后回调（onRestore）——序断言 + 参数=选中 id', async () => {
    const order: string[] = [];
    const onExit = vi.fn(() => order.push('exit'));
    const onRestore = vi.fn(async () => {
      order.push('restore');
    });
    const { picker } = makePicker({
      onExit,
      actions: { onPreview: vi.fn(async () => ({ ...PREVIEW_OK })), onRestore },
    });
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    picker.handleEvent(k('enter')); // 段二确认
    expect(onRestore).toHaveBeenCalledWith('m-second0001');
    expect(order).toEqual(['exit', 'restore']); // 先收屏再回调（件族律）
  });

  it('onRestore 拒绝：面板层弃接守卫拦 unhandledRejection（防御深度——A-4，修前红位）', async () => {
    // restore 回执责任面在注入域（core:checkpoint 编舞自带兜底折 notify——
    // core-plugins.test「回退失败」锁）；面板层 catch = 第二防线——注入实现
    // 若未自带兜底，reject 不得沿 void 逃出杀进程（面板已收屏无呈现面，
    // 只拦逃逸不折态——与 onPreview .catch 折态形职责分立）。
    // 夹具律：此处须裸 async 函数非 vi.fn——tinyspy 观察链给 promise 挂了
    // handler，vi.fn 形弃接不触发 unhandledRejection（探针实证），红测不出
    const calls: string[] = [];
    const onRestore = async (id: string): Promise<void> => {
      calls.push(id);
      throw new Error('CHECKPOINT_IO_FAIL');
    };
    const { picker } = makePicker({
      actions: { onPreview: vi.fn(async () => ({ ...PREVIEW_OK })), onRestore },
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (r: unknown) => unhandled.push(r);
    process.on('unhandledRejection', onUnhandled);
    try {
      picker.handleEvent(k('enter'));
      await Promise.resolve();
      await Promise.resolve();
      picker.handleEvent(k('enter')); // 段二确认 → exit + void onRestore(id)
      expect(calls).toEqual(['m-second0001']);
      // 冲微任务窗（reject 传播 + unhandledRejection 判定窗）
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      expect(unhandled).toHaveLength(0); // 修前红位：void 弃接 → unhandledRejection
    } finally {
      process.removeListener('unhandledRejection', onUnhandled); // 先解绑防污染其它例
    }
  });

  it('预演失败（errorText）：Enter 不进 restore（诚实拒——零误执行）', async () => {
    const onRestore = vi.fn(async () => undefined);
    const { picker } = makePicker({
      actions: {
        onPreview: vi.fn(async (): Promise<UiRewindPreview> => ({
          ...PREVIEW_OK,
          errorText: 'CHECKPOINT_NOT_FOUND：回退点已被清理',
        })),
        onRestore,
      },
    });
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(all).toContain('CHECKPOINT_NOT_FOUND');
    picker.handleEvent(k('enter')); // errorText 在场 → Enter 零动作
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('迟到预演竞态：旧条目 onPreview 迟到 resolve 不错装新条目确认视图（守卫须校验 previewId）', async () => {
    // 双 deferred：A 进 preview 后不决 → Esc 回列表 → down 选 B → 进 B preview
    // → A 的迟到 resolve 到达——守卫必须比对 previewId 拒收（否则 A 的三账行
    // 错装进 B 的确认视图：用户看着 A 的对账数确认 B 的破坏性 restore）
    const deferreds: Array<{ resolve: (value: UiRewindPreview) => void }> = [];
    const onPreview = vi.fn(
      () =>
        new Promise<UiRewindPreview>((resolve) => {
          deferreds.push({ resolve });
        }),
    );
    const { picker } = makePicker({ actions: { onPreview, onRestore: vi.fn(async () => undefined) } });
    picker.handleEvent(k('enter')); // 条目 A（m-second0001）进 preview——不决
    expect(deferreds).toHaveLength(1);
    picker.handleEvent(k('escape')); // 回列表
    picker.handleEvent(k('down')); // 光标移到 B（m-first00002）
    picker.handleEvent(k('enter')); // B 进 preview——A 的 promise 仍悬挂
    expect(deferreds).toHaveLength(2);
    // A 迟到 resolve（大工作区 walk 慢形）——区分值：恢复 9（A 专属账目）
    deferreds[0]!.resolve({ restoreCount: 9, deleteCount: 8, untouchedCount: 7 });
    await Promise.resolve();
    await Promise.resolve();
    const stale = paint(picker);
    const staleAll = Array.from({ length: stale.rows }, (_, i) => readRow(stale, i, 72)).join('\n');
    expect(staleAll).toContain('m-first0'); // 确认视图锚 B
    expect(staleAll).not.toContain('恢复 9'); // A 的账目不得错装（修前红位）
    // B 自己的 resolve 照常回填
    deferreds[1]!.resolve({ ...PREVIEW_OK });
    await Promise.resolve();
    await Promise.resolve();
    const fresh = paint(picker);
    const freshAll = Array.from({ length: fresh.rows }, (_, i) => readRow(fresh, i, 72)).join('\n');
    expect(freshAll).toContain('恢复 2'); // B 的账目就位
  });

  it('迟到预演竞态（同条目形）：同条目二次进预演时旧调用迟到 resolve 仍拒收（守卫须锚调用序非条目）', async () => {
    // R2 修前红位：守卫三条件 exited/view/previewId 全是「条目」锚——同条目
    // 二次进预览时 previewId 同值，旧调用迟到 resolve 三条件全过被放行（旧
    // 账目错装进新确认视图——与异条目形同危害）；修法 = 调用序号守卫
    const deferreds: Array<{ resolve: (value: UiRewindPreview) => void }> = [];
    const onPreview = vi.fn(
      () =>
        new Promise<UiRewindPreview>((resolve) => {
          deferreds.push({ resolve });
        }),
    );
    const { picker } = makePicker({ actions: { onPreview, onRestore: vi.fn(async () => undefined) } });
    picker.handleEvent(k('enter')); // 条目 A（m-second0001）进 preview——不决
    expect(deferreds).toHaveLength(1);
    picker.handleEvent(k('escape')); // 回列表（光标不动——仍指 A）
    picker.handleEvent(k('enter')); // 同条目 A 二次进 preview（新调用）
    expect(deferreds).toHaveLength(2);
    // 旧调用迟到 resolve（区分值：恢复 9——旧快照专属账目）
    deferreds[0]!.resolve({ restoreCount: 9, deleteCount: 8, untouchedCount: 7 });
    await Promise.resolve();
    await Promise.resolve();
    const stale = paint(picker);
    const staleAll = Array.from({ length: stale.rows }, (_, i) => readRow(stale, i, 72)).join('\n');
    expect(staleAll).toContain('预览中'); // 旧调用拒收——仍加载态（修前红位：旧账就位）
    expect(staleAll).not.toContain('恢复 9');
    // 新调用 resolve 照常回填
    deferreds[1]!.resolve({ ...PREVIEW_OK });
    await Promise.resolve();
    await Promise.resolve();
    const fresh = paint(picker);
    const freshAll = Array.from({ length: fresh.rows }, (_, i) => readRow(fresh, i, 72)).join('\n');
    expect(freshAll).toContain('恢复 2'); // 新调用账目就位
  });

  it('迟到预演竞态（同条目 reject 形）：旧调用迟到 reject 不错装错误态', async () => {
    // .catch 路同守卫（R2 reject 腿）——旧调用 reject 不得把新预览打成「预览失败」
    const deferreds: Array<{ resolve: (value: UiRewindPreview) => void; reject: (reason?: unknown) => void }> = [];
    const onPreview = vi.fn(
      () =>
        new Promise<UiRewindPreview>((resolve, reject) => {
          deferreds.push({ resolve, reject });
        }),
    );
    const { picker } = makePicker({ actions: { onPreview, onRestore: vi.fn(async () => undefined) } });
    picker.handleEvent(k('enter'));
    picker.handleEvent(k('escape'));
    picker.handleEvent(k('enter')); // 同条目二次进
    deferreds[0]!.reject(new Error('CHECKPOINT_GONE')); // 旧调用迟到 reject
    await Promise.resolve();
    await Promise.resolve();
    const stale = paint(picker);
    const staleAll = Array.from({ length: stale.rows }, (_, i) => readRow(stale, i, 72)).join('\n');
    expect(staleAll).toContain('预览中'); // 旧 reject 拒收——仍加载态
    expect(staleAll).not.toContain('预览失败');
    deferreds[1]!.resolve({ ...PREVIEW_OK });
    await Promise.resolve();
    await Promise.resolve();
    const fresh = paint(picker);
    const freshAll = Array.from({ length: fresh.rows }, (_, i) => readRow(fresh, i, 72)).join('\n');
    expect(freshAll).toContain('恢复 2');
  });

  it('预演 reject（注入异常）：折「预览失败」诚实拒 + Enter 零动作（.catch 覆盖锁——reject 不成 unhandledRejection）', async () => {
    const onRestore = vi.fn(async () => undefined);
    const onPreview = vi.fn(async () => {
      throw new Error('IO_READ：工作区读失败');
    });
    const { picker } = makePicker({ actions: { onPreview, onRestore } });
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(all).toContain('预览失败'); // .catch 折错误态（非吞非炸）
    picker.handleEvent(k('enter')); // 错误态 Enter 零动作
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('预演 reject 折 BaseError 码（修前红：catch 吞 err 换静态兜底句——码在用户面丢失）', async () => {
    // 折面单源律：reject 逐例折 foldErrorText（BaseError 码不丢）——静态兜底
    // 句把「为什么失败」降级成猜测（「可能已被清理」只是成因之一）
    const onPreview = vi.fn(async (): Promise<UiRewindPreview> => {
      throw new BaseError('CHECKPOINT_STORE_CORRUPT', '清单读失败');
    });
    const { picker } = makePicker({
      actions: { onPreview, onRestore: vi.fn(async () => undefined) },
    });
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n');
    expect(all).toContain('CHECKPOINT_STORE_CORRUPT：清单读失败'); // 修前红位：只有兜底句无码
    expect(all).toContain('q/esc 返回列表'); // 兜底引导句保留（返回路指引不因折面丢——q 实可达如实）
    expect(all).not.toContain('——esc 返回列表'); // 旧形反向锁：漏 q 的残句不再现
  });

  it('onPreview 异步落位后自请重画（修前红：.then/.catch 落位零请帧——「预览中…」永挂）', async () => {
    // 面板不自驱重画（AltScreenHost 输入监听只补键路帧——异步账目就位无人
    // 知晓）：落位后须经注入的 requestRepaint 请帧（setup-wizard/market-picker
    // 件族形）才可见
    let repaints = 0;
    const count = (): void => {
      repaints += 1;
    };
    const { picker } = makePicker({ requestRepaint: count });
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    expect(repaints).toBeGreaterThanOrEqual(1); // 修前红位：resolve 落位 0 次
    // reject 腿同律：错误态落位也须请帧（否则失败呈现同样永挂加载态）
    const { picker: p2 } = makePicker({
      requestRepaint: count,
      actions: {
        onPreview: vi.fn(async (): Promise<UiRewindPreview> => {
          throw new Error('IO 读失败');
        }),
        onRestore: vi.fn(async () => undefined),
      },
    });
    p2.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    expect(repaints).toBeGreaterThanOrEqual(2); // 修前红位：reject 落位不请帧
  });

  it('迟到调用拒收不请帧（退出竞态守卫先于重画——旧账不触发无谓重画）', async () => {
    const deferreds: Array<{ resolve: (value: UiRewindPreview) => void }> = [];
    const onPreview = vi.fn(
      () =>
        new Promise<UiRewindPreview>((resolve) => {
          deferreds.push({ resolve });
        }),
    );
    let repaints = 0;
    const { picker } = makePicker({
      requestRepaint: () => {
        repaints += 1;
      },
      actions: { onPreview, onRestore: vi.fn(async () => undefined) },
    });
    picker.handleEvent(k('enter')); // A 进 preview——不决
    picker.handleEvent(k('escape')); // 回列表
    picker.handleEvent(k('enter')); // 同条目二次进（新调用序）
    deferreds[0]!.resolve({ restoreCount: 9, deleteCount: 8, untouchedCount: 7 }); // 旧调用迟到
    await Promise.resolve();
    await Promise.resolve();
    expect(repaints).toBe(0); // 守卫拒收——零请帧（新调用仍在飞，帧内容无变）
    deferreds[1]!.resolve({ ...PREVIEW_OK }); // 新调用落位
    await Promise.resolve();
    await Promise.resolve();
    expect(repaints).toBe(1); // 放行落位才请帧
  });

  it('过滤态 Enter：预演锚定 = 过滤后选中项（filtered() 集锚定——非全量首项）', async () => {
    const { picker, onPreview } = makePicker();
    for (const ch of '退前') picker.handleEvent(t(ch)); // 过滤到 m-backup0003 一条
    picker.handleEvent(k('enter')); // 进 preview——锚定必须取过滤集选中项
    expect(onPreview).toHaveBeenCalledWith('m-backup0003'); // 修前若锚定回退全量集则收 m-second0001
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker);
    expect(Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 72)).join('\n')).toContain('m-backup'); // 确认视图成品行同锚
  });
});

describe('RewindPicker 窄窗宽度收口（fitRowSegments 单段形——超宽行 … 收口）', () => {
  it('list 段：头行/清单行/底行超宽 … 收口（前段保留 + 整字截断不撕宽字符）', () => {
    const { picker } = makePicker();
    // 头行 15 列宽——10 列窗超帽；清单行/底行提示均远超 20 列
    const narrow = paint(picker, 10);
    const head = readRow(narrow, 0, 10);
    expect(head).toContain('回退点'); // 前段保留
    expect(head.endsWith('…')).toBe(true); // 修前红位：raw writeText 硬截断无收口
    const grid = paint(picker, 20);
    const first = readRow(grid, 1, 20);
    expect(first.startsWith('›')).toBe(true); // 光标标记在位
    expect(first).toContain('m-second'); // 成品行前段保留（外部数据行）
    expect(first.endsWith('…')).toBe(true); // 修前红位：manifestLine 长行硬截断
    const bottom = readRow(grid, grid.rows - 1, 20);
    expect(bottom).toContain('enter'); // 键路提示前段保留
    expect(bottom.endsWith('…')).toBe(true); // 底行同律
  });

  it('preview 段：成品行/三账行/警告行超宽 … 收口（外部数据行同律）', async () => {
    const { picker } = makePicker();
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    const grid = paint(picker, 20);
    const all = Array.from({ length: grid.rows }, (_, i) => readRow(grid, i, 20));
    expect(all[0]!.endsWith('…')).toBe(true); // 头行「◆ 回退点预览（不改动文件）」26 列超帽
    expect(all[1]!.startsWith('- m-second')).toBe(true); // 成品行（previewLine 外部数据）
    expect(all[1]!.endsWith('…')).toBe(true); // 修前红位
    expect(all.some((l) => l.includes('恢复'))).toBe(true); // 三账行前段保留
    expect(all.some((l) => l.includes('回退只还原'))).toBe(true); // 警告行前段保留
  });
});

describe('RewindPicker preview 段极小窗守卫（E6 十件守卫修后缝隙）', () => {
  it('height=2/4：内容行不与底行同位——底行独占整行、WARN 缺席而非尾段残形（守卫族语义）', async () => {
    // 手卷家族守卫统一锚的 preview 视图补位（list 视图 E6 已守卫、preview 视图
    // 漏网）：内容行只在底行占位前落格——矮窗内容段自上而下收窄省略。
    // 修前红位①（height=2）：previewLine 先写 row+1 后被底行覆写，成品行
    // 尾段（…回退点 seq=5）残留在底行右段；修前红位②（height=4）：WARN 行
    // 先写 row+3 后被底行覆写，尾段（…保持不动）~11 列残留在底行右段
    const { picker } = makePicker();
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    const width = 72;
    const bottomHint = 'enter 确认回退（将新建分支会话） · q/esc 返回列表 · ctrl+c 返回'; // R26：ctrl+c 返回段随增

    // height=2：零内容行只头行+底行（守卫族语义——对齐 theme-picker E6 锁形）
    const g2 = new CellGrid(width, 2);
    picker.render(g2, { row: 0, col: 0, width, height: 2 });
    expect(readRow(g2, 0, width)).toContain('回退点预览'); // 头行在场
    expect(readRow(g2, 1, width)).toBe(bottomHint); // 底行独占整行（修前残留成品行尾段红）
    expect(readRow(g2, 1, width)).not.toContain('seq=5'); // 反向锁：残段谱不再现

    // height=4：成品行/三账行在场、警告行省略（写亦被底行覆留残段——宁缺勿残）
    const g4 = new CellGrid(width, 4);
    picker.render(g4, { row: 0, col: 0, width, height: 4 });
    expect(readRow(g4, 1, width)).toContain('m-second'); // 成品行在场（底行上方）
    expect(readRow(g4, 2, width)).toContain('恢复 2'); // 三账行在场
    expect(readRow(g4, 3, width)).toBe(bottomHint); // 底行独占（修前残留 WARN 尾段红）
    expect(readRow(g4, 3, width)).not.toContain('保持不动'); // 反向锁：WARN 残段谱不再现
  });
});

describe('RewindPicker 退出族与闭锁', () => {
  it('list 段 q/Esc 退出面板（q 双轨 + Esc）；退出闭锁后键零消费', async () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(k('escape'));
    expect(onExit).toHaveBeenCalledTimes(1);
    // 闭锁：退出后的 Enter 不再触发 preview/restore（竞发防御）
    picker.handleEvent(k('enter'));
    await Promise.resolve();
    await Promise.resolve();
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('q 退出捷键与过滤面共存（有过滤词时 q 入词——无匹配诚实零条不退出）', () => {
    const { picker, onExit } = makePicker();
    picker.handleEvent(t('退前'));
    let grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('1 个');
    picker.handleEvent(t('q')); // 有过滤词 → 入词（'退前q' 无匹配 = 诚实零条）
    expect(onExit).not.toHaveBeenCalled();
    grid = paint(picker);
    expect(readRow(grid, 0, 72)).toContain('0 个');
    picker.handleEvent(k('backspace'));
    picker.handleEvent(k('backspace'));
    picker.handleEvent(k('backspace')); // '退前q' 三字符逐字删尽
    picker.handleEvent(t('q')); // 无过滤词 → 退出
    expect(onExit).toHaveBeenCalledTimes(1);
    void grid;
  });

  it('Ctrl+C 退出选择器不打断（R26 选择器族——退出选择器回原会话、不打断在飞 run（codex resume_picker.rs:1669-1676 Ctrl+C → Exit；修前红锚：onInterrupt 打断且留屏））；Ctrl+D 先收屏再转退出柄（件族同律）', async () => {
    const { picker, onInterrupt, onQuit, onExit } = makePicker();
    picker.handleEvent(k('c', { ctrl: true }));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInterrupt).not.toHaveBeenCalled();
    expect(onQuit).not.toHaveBeenCalled(); // 不退进程
    // ctrl+d 腿另起一件（ctrl+c 已闭锁收屏）
    const fresh = makePicker();
    fresh.picker.handleEvent(k('d', { ctrl: true }));
    expect(fresh.onExit).toHaveBeenCalledTimes(1);
    expect(fresh.onQuit).toHaveBeenCalledTimes(1);
  });
});

describe('RewindPicker 长清单滚动位置指示（界面美化役 2026-10-01 美学批）', () => {
  /** 八条目夹具（逼出清单溢出） */
  const manyEntries = Array.from({ length: 8 }, (_, i) => ({
    id: `m-${i}`,
    line: `- m-${i}… 2026-10-01 12:00:00〔修改前快照〕${i} 文件 · 回退点 seq=${i}`,
  }));

  /** 中窗渲染（高 5 = 头 + 3 行视口 + 底行——viewHeight 恒 3，指示档立） */
  const paintMid = (picker: RewindPicker, height = 5): CellGrid => {
    const width = 72;
    const grid = new CellGrid(width, height);
    picker.render(grid, { row: 0, col: 0, width, height });
    return grid;
  };

  it('锚顶：无上指示、下指示 dim「↓ N 更多」（视口 ≥3 行且溢出才立）', () => {
    const { picker } = makePicker({ entries: manyEntries });
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 72)).toContain('m-0');
    expect(readRow(grid, 2, 72)).toContain('m-1');
    expect(readRow(grid, 3, 72)).toBe('↓ 6 更多'); // 8 - 2 实占
    expect(grid.getCell(3, 0)?.style?.dim).toBe(true); // dim 边行
    expect(readRow(grid, 1, 72)).not.toContain('更多'); // 锚顶无上指示
  });

  it('到底：上指示「↑ N 更多」、在选行可见、贴尾无下指示', () => {
    const { picker } = makePicker({ entries: manyEntries });
    picker.handleEvent(k('end')); // 光标尾条目 m-7
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 72)).toBe('↑ 7 更多');
    expect(readRow(grid, 2, 72).startsWith('›')).toBe(true); // 在选行 m-7
    expect(readRow(grid, 2, 72)).toContain('m-7');
    expect(readRow(grid, 3, 72)).not.toContain('更多'); // 贴尾无下指示
  });

  it('中部：上/下双指示 + 在选行夹在中间恒可见（越窗提窗——56 轮件 3 收编段行为锁：共享段换引收敛零变）', () => {
    const { picker } = makePicker({ entries: manyEntries });
    paintMid(picker); // 先渲染定窗（首渲染前击键以陈窗高夹取——session-picker 中部档同序律）
    for (let i = 0; i < 5; i++) picker.handleEvent(k('down')); // 光标 m-5 → 越出 [0,3) 窗提窗
    const grid = paintMid(picker);
    expect(readRow(grid, 1, 72)).toBe('↑ 5 更多');
    expect(readRow(grid, 2, 72).startsWith('›')).toBe(true); // 在选行 m-5 恒可见（指示行不遮在选行）
    expect(readRow(grid, 2, 72)).toContain('m-5');
    expect(readRow(grid, 3, 72)).toBe('↓ 2 更多');
  });

  it('不足视口：清单全显零指示（零溢出零指示——「更多」词零出现）', () => {
    const { picker } = makePicker({ entries: manyEntries.slice(0, 2) });
    const grid = paintMid(picker); // 视口 3 > 2 行——全显
    expect(readRow(grid, 1, 72)).toContain('m-0');
    expect(readRow(grid, 2, 72)).toContain('m-1');
    expect(readRow(grid, 3, 72)).not.toContain('更多');
    expect(readRow(grid, 1, 72)).not.toContain('更多');
    expect(readRow(grid, 2, 72)).not.toContain('更多');
  });

  it('矮窗（视口 <3 行）不立指示——既有窄窗形零漂', () => {
    const { picker } = makePicker({ entries: manyEntries });
    const grid = paintMid(picker, 4); // viewHeight 2
    expect(readRow(grid, 1, 72)).toContain('m-0');
    expect(readRow(grid, 2, 72)).toContain('m-1');
    expect(readRow(grid, 1, 72)).not.toContain('更多');
    expect(readRow(grid, 2, 72)).not.toContain('更多');
  });
});

describe('选中形（TUI 对标 Codex 批 R29/spec-14——› 保符 + 填充形）', () => {
  /** truecolor 主题（探测在场 → selectionBg 动态取色腿产出） */
  const tc = resolveTheme(DARK_PALETTE, 'truecolor', { r: 30, g: 30, b: 30 });

  it('在选行：`› ` 保符 + 整行 bg 填充到右缘 + fg 可读色 + bold；未选中行无 bg；16 档回退 inverse', () => {
    const grid = paint(makePicker({ theme: tc }).picker);
    // 在选行（行 1）：首格 `›`；整行每格 bg = 填充（含右缘尾垫格——截断行亦补齐）、
    // fg = 深藏青可读色（非 accent）、bold、无 inverse（修前红：fg accent 无 bg）
    expect(grid.getCell(1, 0)?.grapheme).toBe('›');
    for (let c = 0; c < 72; c++) expect(grid.getCell(1, c)?.style?.bg).toBe(tc.selectionBg);
    expect(grid.getCell(1, 0)?.style?.fg).toBe('#00002e');
    expect(grid.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid.getCell(1, 0)?.style?.inverse).toBeUndefined();
    // 未选中行（行 2）：两空格缩进、无 bg、无 inverse
    expect(grid.getCell(2, 0)?.grapheme).toBe(' ');
    expect(grid.getCell(2, 0)?.style?.bg).toBeUndefined();
    expect(grid.getCell(2, 0)?.style?.inverse).toBeUndefined();
    // 缺省 16 档主题：在选行回退 inverse + bold 整行（修前红：无 inverse）
    const grid16 = paint(makePicker({ theme: DEFAULT_THEME }).picker);
    expect(grid16.getCell(1, 0)?.grapheme).toBe('›');
    expect(grid16.getCell(1, 0)?.style?.inverse).toBe(true);
    expect(grid16.getCell(1, 0)?.style?.bold).toBe(true);
    expect(grid16.getCell(1, 71)?.style?.inverse).toBe(true);
  });
});
