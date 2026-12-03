/**
 * 启动引导面板件测试（07 §4.1 呈现面件 11——onboarding 立题批 ob-2 双层制
 * 第一层）：行集构造（两选项降级形/三选项全形——/setup 降级缺席律）+ 键归一
 * + 决策循环（未识别键静默再读）纯逻辑直锁（readKey 注入假源——渲染与流程
 * 解耦，WizardPrompter 抽象先声同族）+ 帧动画段消费（39 池 P4：帧表单源锁
 * 〔同表消费·结构半〕+ wait 行推进/门禁静态/泄漏锁·面板位）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BOOT_FRAME_FAMILIES, GuideFrameAnimation } from './boot-animation.js';
import { hintLine } from '../keys/hint.js';
import {
  BOOT_LOGO_LINES,
  ONBOARDING_LOGO_MIN_COLUMNS,
  ONBOARDING_LOGO_MIN_ROWS,
  buildOnboardingLines,
  normalizeOnboardingKey,
  runOnboardingPanel,
  type OnboardingPanelOptions,
} from './onboarding-panel.js';

/** 面板材料基线（各形测试局部覆写） */
const BASE: OnboardingPanelOptions = {
  write: () => {},
  readKey: async () => 'q',
  hasSetupWizard: false,
  modelSpec: 'anthropic/claude-sonnet-5',
  providerId: 'anthropic',
  envExample: 'ANTHROPIC_API_KEY',
};

/** 欢迎句（R192 欢迎头——logo 缺席时行集首行即此句） */
const WELCOME = '欢迎使用 berry-agent，命令行编码 Agent';

describe('buildOnboardingLines 行集构造', () => {
  it('降级形（无向导——ob-3 落地前单发窗）：两选项（enter 进入主屏/q 退出）+ provider 点名 + 双途径指路', () => {
    const text = buildOnboardingLines(BASE).join('\n');
    expect(text).toContain('还没有可用的 API key'); // 中性状态行（R192——告警头「还没配置」退役）
    expect(text).toContain('anthropic/claude-sonnet-5'); // 模型标识点名
    expect(text).toContain('--model-provider anthropic'); // ob-1 凭证表录入位指路（provider 点名）
    expect(text).toContain('ANTHROPIC_API_KEY'); // env 途径例键
    expect(text).toContain('enter 进入主屏'); // 降级形 enter = 跳过
    expect(text).toContain('q 退出');
    expect(text).not.toContain('s 跳过'); // 降级形无 s 选项
    expect(text).not.toContain('[enter]'); // 键帽方括号形退役（R192——选项块改 hintLine）
    expect(text).not.toContain('/setup'); // 向导缺席不指死路（诚实降级律）
  });

  it('全形（向导在场）：选项块 = 律三 hintLine 单源拼装的一行（enter 向导/s 跳过/q 退出；修前红：三行键帽 [enter]/[s]/[q]）', () => {
    const lines = buildOnboardingLines({ ...BASE, hasSetupWizard: true });
    const text = lines.join('\n');
    expect(text).toContain('/setup'); // 向导选项在场
    // 选项块与 hintLine 单源逐字相等（面板不另写串接形）
    expect(lines).toContain(`  ${hintLine('enter 进入 /setup 配置向导', 's 跳过进主屏', 'q 退出')}`);
    expect(lines.filter((line) => line.includes('enter'))).toHaveLength(1); // 一行非三行
    expect(text).not.toContain('[enter]');
    expect(text).not.toContain('[s]');
    expect(text).not.toContain('[q]');
  });

  it('状态行（R192——告警头两行并为中性状态行：模型 + 渠道点名 + 后果句；⚠ 与「还没配置」退役）', () => {
    const lines = buildOnboardingLines(BASE);
    expect(lines).toContain(`当前模型 ${BASE.modelSpec}（渠道 ${BASE.providerId}）还没有可用的 API key——发消息会失败`);
    const text = lines.join('\n');
    expect(text).not.toContain('⚠');
    expect(text).not.toContain('还没配置');
  });

  it('欢迎头（R192）：几何够大（≥ 41 行且 ≥ 64 列）= logo 字形三行 + 空行 + 欢迎句居行集顶（修前红：无欢迎句）', () => {
    expect(ONBOARDING_LOGO_MIN_ROWS).toBe(41);
    expect(ONBOARDING_LOGO_MIN_COLUMNS).toBe(64);
    // 恰在阈值（≥ 门控——含等号）
    const lines = buildOnboardingLines({ ...BASE, size: { columns: 64, rows: 41 } });
    expect(lines.slice(0, 3)).toEqual([...BOOT_LOGO_LINES]);
    expect(lines[3]).toBe('');
    expect(lines[4]).toBe(WELCOME);
  });

  it('欢迎头门控：高度 < 41 / 宽度 < 64 / 几何缺席 → 省略 logo 只留欢迎句（装配位 io.size() 注入位）', () => {
    for (const size of [{ columns: 80, rows: 40 }, { columns: 63, rows: 41 }, undefined]) {
      const lines = buildOnboardingLines({ ...BASE, ...(size !== undefined ? { size } : {}) });
      expect(lines[0]).toBe(WELCOME); // 欢迎句恒在（小窗首行）
      for (const glyph of BOOT_LOGO_LINES) expect(lines).not.toContain(glyph);
    }
  });

  it('env 例键缺席：env 途径句降（不印 undefined 形——providerApiKeyEnvNames 首键缺席的诚实降级）', () => {
    const text = buildOnboardingLines({ ...BASE, envExample: undefined }).join('\n');
    expect(text).not.toContain('undefined');
    expect(text).toContain('--model-provider'); // 凭证表途径恒在
  });
});

describe('normalizeOnboardingKey 键归一', () => {
  it('单键面：\\r/\\n→enter、\\x1b 单发→escape、转义序列→unknown、\\x03→ctrl+c、s/q 大小写归小、余键 unknown', () => {
    expect(normalizeOnboardingKey('\r')).toBe('enter');
    expect(normalizeOnboardingKey('\n')).toBe('enter');
    expect(normalizeOnboardingKey('\x1b')).toBe('escape');
    expect(normalizeOnboardingKey('\x1b[A')).toBe('unknown'); // 方向键转义序列不冒充 esc
    expect(normalizeOnboardingKey('\x03')).toBe('ctrl+c');
    expect(normalizeOnboardingKey('s')).toBe('s');
    expect(normalizeOnboardingKey('S')).toBe('s');
    expect(normalizeOnboardingKey('q')).toBe('q');
    expect(normalizeOnboardingKey('Q')).toBe('q');
    expect(normalizeOnboardingKey('x')).toBe('unknown');
    expect(normalizeOnboardingKey('')).toBe('unknown');
  });

  it('六键固定集补位（R192）：\\x04→ctrl+d（修前红：unknown）——codex keys.rs QUIT 三键 q/ctrl+c/ctrl+d 同义', () => {
    expect(normalizeOnboardingKey('\x04')).toBe('ctrl+d');
  });
});

describe('runOnboardingPanel 决策循环', () => {
  it('降级形：enter→skip；未识别键静默再读至合法键（行集只写一次不重绘）', async () => {
    const keys = ['x', '\x1b[A', 'enter'];
    const writes: string[] = [];
    const decision = await runOnboardingPanel({
      ...BASE,
      write: (t) => writes.push(t),
      readKey: async () => keys.shift() ?? 'q',
    });
    expect(decision).toBe('skip');
    expect(writes).toHaveLength(1); // 未识别键不重绘（无输入回显位）
  });

  it('全形决策面：enter→setup、s→skip、q/escape/ctrl+c→quit；降级形 enter=skip 不冒充向导', async () => {
    const wizard: OnboardingPanelOptions = { ...BASE, hasSetupWizard: true };
    expect(await runOnboardingPanel({ ...wizard, readKey: async () => 'enter' })).toBe('setup');
    expect(await runOnboardingPanel({ ...wizard, readKey: async () => 's' })).toBe('skip');
    expect(await runOnboardingPanel({ ...wizard, readKey: async () => 'q' })).toBe('quit');
    expect(await runOnboardingPanel({ ...wizard, readKey: async () => 'escape' })).toBe('quit');
    expect(await runOnboardingPanel({ ...wizard, readKey: async () => 'ctrl+c' })).toBe('quit');
    expect(await runOnboardingPanel({ ...BASE, readKey: async () => 'enter' })).toBe('skip');
  });

  it('ctrl+d 同义退出（R192 六键固定集）：序列 [\\x04, q] 首键即返 quit 不再读（修前红：\\x04 归 unknown 后再读 q）', async () => {
    const keys = ['\x04', 'q'];
    const readKey = vi.fn(async () => normalizeOnboardingKey(keys.shift() ?? ''));
    expect(await runOnboardingPanel({ ...BASE, hasSetupWizard: true, readKey })).toBe('quit');
    expect(readKey).toHaveBeenCalledTimes(1);
    // 归一产物直喂同路（有界读——未识别兜底 q，读两次即红）
    let reads = 0;
    expect(await runOnboardingPanel({ ...BASE, readKey: async () => (reads++ === 0 ? 'ctrl+d' : 'q') })).toBe('quit');
    expect(reads).toBe(1);
  });

  it('零 CSI 锁维持（退出不清屏）：六键各决策路写出全程零 ESC 字节（cooked 窗直写——r-093 与 logo 动画不采）', async () => {
    for (const key of ['q', 'escape', 'ctrl+c', 'ctrl+d', 's', 'enter']) {
      const writes: string[] = [];
      let reads = 0;
      await runOnboardingPanel({
        ...BASE,
        hasSetupWizard: true,
        size: { columns: 80, rows: 41 },
        write: (t) => writes.push(t),
        readKey: async () => (reads++ === 0 ? key : 'q'), // 未识别兜底 q（防未识别键死循环）
      });
      expect(writes.join('')).not.toContain('\x1b');
      expect(writes.join('')).toContain('enter'); // 行集在场（写出未被短路）
    }
  });
});

/** 手动调度器（帧动画确定性驱动——onboarding-panel.test 与 boot-animation.test 同形各持测试件副本） */
function manualFrameScheduler(): {
  schedule: (fn: () => void, ms: number) => unknown;
  cancel: (handle: unknown) => void;
  fire: () => void;
  pending: () => number;
} {
  const queue: Array<{ id: number; fn: () => void }> = [];
  let nextId = 1;
  return {
    schedule: (fn) => {
      const id = nextId++;
      queue.push({ id, fn });
      return id;
    },
    cancel: (handle) => {
      const at = queue.findIndex((e) => e.id === handle);
      if (at >= 0) queue.splice(at, 1);
    },
    fire: () => {
      const head = queue.shift();
      head?.fn();
    },
    pending: () => queue.length,
  };
}

describe('帧动画段消费（39 池 P4——可选注入，装配位铸门）', () => {
  it('段缺席零行为变：行集一次零 wait 行零 \\r（既有静态面板形不随件漂移）', async () => {
    const writes: string[] = [];
    const decision = await runOnboardingPanel({
      ...BASE,
      write: (t) => writes.push(t),
      readKey: async () => 'q',
    });
    expect(decision).toBe('quit');
    expect(writes).toHaveLength(1); // 行集恰一次（帧段缺席不追加写出）
    expect(writes[0]).not.toContain('\r');
  });

  it('帧表单源锁·行为半（onboarding 消费同表）+ 帧推进：wait 行沿 boot 帧表逐帧 \\r 整行重写，未识别键不破拍', async () => {
    const clock = manualFrameScheduler();
    const anim = new GuideFrameAnimation({ schedule: clock.schedule, cancel: clock.cancel });
    const writes: string[] = [];
    let giveKey: (key: string) => void = () => {};
    const decision = runOnboardingPanel({
      ...BASE,
      write: (t) => writes.push(t),
      readKey: () => new Promise<string>((resolve) => (giveKey = resolve)),
      frameAnimation: anim,
    });
    // 行集 + 首帧 wait 行已同步落（start 首帧同步交付）
    expect(writes[writes.length - 1]).toBe(`\r${BOOT_FRAME_FAMILIES.orbit[0]} 等待选择…`);
    // 等待期两拍——wait 行沿 boot 帧表推进（同表消费 + \r 整行重写）
    clock.fire();
    clock.fire();
    expect(writes.slice(-2)).toEqual([
      `\r${BOOT_FRAME_FAMILIES.orbit[1]} 等待选择…`,
      `\r${BOOT_FRAME_FAMILIES.orbit[2]} 等待选择…`,
    ]);
    // 未识别键静默再读（wait 行不重绘行集、节拍照摆不破）
    giveKey('x');
    await Promise.resolve();
    await Promise.resolve();
    clock.fire();
    expect(writes[writes.length - 1]).toBe(`\r${BOOT_FRAME_FAMILIES.orbit[3]} 等待选择…`);
    giveKey('enter'); // 降级形 enter = skip
    expect(await decision).toBe('skip');
    expect(writes[writes.length - 1]).toBe('\n'); // 决策收口闭合 wait 行（收尾换行）
    expect(clock.pending()).toBe(0); // 离开引导面零在飞定时器（泄漏锁·面板位）
    expect(anim.isTicking).toBe(false);
  });

  it('门禁静态锁·面板位（禁用形恒首帧）：wait 行静态首帧恰一写、全程零定时器', async () => {
    const clock = manualFrameScheduler();
    const anim = new GuideFrameAnimation({ animationsEnabled: false, schedule: clock.schedule, cancel: clock.cancel });
    const writes: string[] = [];
    const decision = await runOnboardingPanel({
      ...BASE,
      write: (t) => writes.push(t),
      readKey: async () => 'q',
      frameAnimation: anim,
    });
    expect(decision).toBe('quit');
    expect(writes[1]).toBe(`\r${BOOT_FRAME_FAMILIES.orbit[0]} 等待选择…`); // 静态首帧 wait 行
    expect(writes.filter((w) => w.includes('等待选择'))).toHaveLength(1); // 恒一帧一写（零推进零重写）
    expect(clock.pending()).toBe(0); // 门禁形零定时器（面板全程无摆拍）
    expect(writes[writes.length - 1]).toBe('\n'); // 收口换行照写（wait 行闭合两形同）
  });

  it('帧表单源锁·结构半：面板源零帧字素内嵌、经 boot-animation 单源 import（禁两处内嵌）', () => {
    const source = readFileSync(new URL('./onboarding-panel.ts', import.meta.url), 'utf8');
    expect(source).toContain("from './boot-animation.js'"); // 段类型单源 import 在场
    // 三族全帧字素零落本件（内嵌即红——帧表单源的结构半锁）
    for (const frames of Object.values(BOOT_FRAME_FAMILIES)) {
      for (const frame of frames) expect(source).not.toContain(frame);
    }
  });
});
