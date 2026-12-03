/**
 * 启动引导面板件（07 §4.1 呈现面件 11——onboarding 立题批 ob-2 双层制第一层；
 * 2026-12-03 TUI 对标 Codex 批 R192 键面与欢迎头定形）。
 *
 * boot ready 后、TUI 主屏起屏前的 cooked 窗一次性引导（模型凭证
 * unconfigured 才进；可跳过——非硬闸，与 codex 硬闸形分立）。渲染载体 =
 * cooked 窗直写（BootAnimation 件 10 同族——纯文本行，不占副屏引擎、不进
 * 1049）；单键读 = raw 窗一键（io.onInput + setRawMode 产线真身在装配位
 * tui-entry——本件收抽象 readKey，纯逻辑可测）。
 *
 * - 双层制第一层（第二层 = 运行首触既有 ✗ 指路块——recovery enrich 零新增）；
 * - 与首启欢迎（07 §8.5 第 4 条）分职不互替：面板进主屏前、欢迎块进主屏后
 *   ——双态双发不合并；
 * - **键面 = 六键固定集**（R192：`enter`／`s`／`q`／`esc`／`ctrl+c`／`ctrl+d`
 *   ——`ctrl+d` 同义退出返 `'quit'`；引导期不经用户 keymap）；选项块经律三
 *   `hintLine` 单源拼装（cooked 零 CSI 锁下不叠键帽粗体）；退出不清屏维持；
 * - **欢迎头**（R192）：行集顶部 = boot 共享 logo 字形三行 + 空行 + 欢迎句；
 *   门控 = 终端高度 < 41 行或宽度 < 64 列（或几何缺席）时省略 logo 只留欢迎
 *   句（装配位 io.size() 注入——codex welcome.rs MIN_ANIMATION_* 同值）；
 * - /setup 选项降级缺席律：向导命令不在场（ob-3 落地前单发窗）→ 两选项形
 *   （enter 跳过 / q 退出），在场 → 三选项形（enter 向导 / s 跳过 / q 退出）；
 * - 可选帧动画段（39 池 P4 · M）：装配位注入 GuideFrameAnimation——wait 行
 *   `\r` 整行重写呈现（帧表/节拍/动效门全归段——本件零帧表内嵌零定时器
 *   知识）；决策收口 finally 停摆零泄漏；段缺席 = 静态面板零行为变；
 *   （logo 动画与 `ctrl+.` 开关不采——守 r-093 与零 CSI 锁）；
 * - 态可入面、值与凭证恒不入面（/status 凭证态行同律）；
 * - 检测恒派生态现算（面板判定在装配位 modelCredentialStatus——本件收结果
 *   不查源，credentials/changed seam 订阅不设）。
 */
import { hintLine } from '../keys/hint.js';
import type { GuideFrameAnimation } from './boot-animation.js';

/** 面板决策（装配位消费：quit = 不起 TUI 干净退 0；setup = 起屏后即开向导；skip = 直进主屏） */
export type OnboardingDecision = 'setup' | 'skip' | 'quit';

/**
 * boot 共享 logo 字形（R192 欢迎头——三行 ASCII 字形常量）：cooked 零 CSI 锁下
 * 保留，与 R98 主屏点阵标志解耦（本常量只服务 boot 窗〔引导面板〕；字形值与
 * 现行主屏空态三行一致、结构解耦——独立常量，非同一引用）。独立常量位——
 * 面板件零渲染树件依赖。
 */
export const BOOT_LOGO_LINES: readonly string[] = ['   _', '  (_)', ' berry-agent'];

/** 欢迎句（logo 之后；小窗 / 几何缺席时行集首行即此句） */
export const ONBOARDING_WELCOME_LINE = '欢迎使用 berry-agent，命令行编码 Agent';

/** logo 门控阈值（codex welcome.rs MIN_ANIMATION_HEIGHT / MIN_ANIMATION_WIDTH 同值） */
export const ONBOARDING_LOGO_MIN_ROWS = 41;
export const ONBOARDING_LOGO_MIN_COLUMNS = 64;

/** 面板材料（装配位现算注入——本件零边外面） */
export interface OnboardingPanelOptions {
  /** 行写出面（cooked 窗直写——BootAnimation 同形） */
  readonly write: (text: string) => void;
  /** 单键读（键面 = normalizeOnboardingKey 归一产物；未识别键由本件循环再读） */
  readonly readKey: () => Promise<string>;
  /** /setup 向导在场位（装配位探 localCommands——降级缺席律执法位在装配） */
  readonly hasSetupWizard: boolean;
  /** 当前模型标识（态材料——面板点名） */
  readonly modelSpec: string;
  /** provider 名（斜杠首段——供血目标点名） */
  readonly providerId: string;
  /** env 例键（providerApiKeyEnvNames 首键——缺席 = env 途径句降，凭证表途径恒在） */
  readonly envExample?: string;
  /**
   * 终端几何注入位（R192 欢迎头门控——装配位 io.size() 现值）：高度 ≥ 41 行
   * 且宽度 ≥ 64 列才呈 logo 字形三行；缺席 / 任一不足 = 省略 logo 只留欢迎句。
   */
  readonly size?: { readonly columns: number; readonly rows: number };
  /**
   * 引导面帧动画段（可选——装配位注入；39 池 P4）：在场时行集落屏后开动
   * wait 行动画，决策收口停摆。注入段归本件独占接管（onAdvance 由本件覆
   * 写——呈现归面板）；缺席 = 零行为变（既有静态面板形）。
   */
  readonly frameAnimation?: GuideFrameAnimation;
}

/** logo 门控判据（高度与宽度双 ≥ 阈值；几何缺席 = 不足） */
function logoFits(size: { readonly columns: number; readonly rows: number } | undefined): boolean {
  return size !== undefined && size.rows >= ONBOARDING_LOGO_MIN_ROWS && size.columns >= ONBOARDING_LOGO_MIN_COLUMNS;
}

/**
 * 面板行集构造（纯函数——测试直锁）：欢迎头（logo 字形三行〔门控〕+ 空行 +
 * 欢迎句）→ 中性状态行 → 双途径指路（env 例键在场三行 / 缺席两行——序号随行
 * 重排）→ 选项块（律三 hintLine 单源：全形一段三键 / 降级形一段两键）。
 */
export function buildOnboardingLines(o: OnboardingPanelOptions): string[] {
  const lines: string[] = [];
  // 欢迎头：logo 字形门控（小窗 / 几何缺席省略）——logo + 空行 + 欢迎句；欢迎句恒在
  if (logoFits(o.size)) lines.push(...BOOT_LOGO_LINES, '');
  lines.push(
    ONBOARDING_WELCOME_LINE,
    '',
    // 中性状态行（R192：告警头两行并为一行——态可入面、值不入面）
    `当前模型 ${o.modelSpec}（渠道 ${o.providerId}）还没有可用的 API key——发消息会失败`,
    '',
    '  配置途径（任选其一）：',
  );
  const afterEnv = o.envExample !== undefined ? 2 : 1;
  if (o.envExample !== undefined) {
    lines.push(`  1. 环境变量（如 ${o.envExample}）——设后重启生效`);
  }
  lines.push(
    `  ${afterEnv}. 保存 API key 给该渠道用（录入即生效，无需重启）：/credentials add <名> <值> --model-provider ${o.providerId}`,
    '',
  );
  // 选项块：律三 hintLine 单源拼装（串接符「 · 」零漂移；cooked 窗零 CSI 不叠粗体）
  lines.push(
    o.hasSetupWizard
      ? `  ${hintLine('enter 进入 /setup 配置向导', 's 跳过进主屏', 'q 退出')}`
      : `  ${hintLine('enter 进入主屏', 'q 退出')}`,
  );
  return lines;
}

/**
 * 原始键序归一（单键面——产线真身 readSingleKey 的判据单源）：\r/\n→enter、
 * 单发 \x1b→escape（转义序列不冒充 esc）、\x03→ctrl+c、\x04→ctrl+d（R192
 * 六键固定集补位——同义退出）、s/q 大小写归小、余键 unknown（含整段首键外
 * 的多键粘贴——面板无回显位静默再读）。
 */
export function normalizeOnboardingKey(data: string): string {
  const first = data[0] ?? '';
  if (first === '\r' || first === '\n') return 'enter';
  if (first === '\x1b') return data.length > 1 ? 'unknown' : 'escape';
  if (data === '\x03') return 'ctrl+c';
  if (data === '\x04') return 'ctrl+d';
  if (data.length === 1 && (data === 's' || data === 'q')) return data;
  if (data.length === 1 && (data === 'S' || data === 'Q')) return data.toLowerCase();
  return 'unknown';
}

/**
 * 面板主循环：写出行集后循环读键至合法决策（ctrl+c/ctrl+d/esc/q = quit——
 * 面板期退出即整进程退出，无主屏可回；enter = 全形 setup / 降级形 skip；s =
 * skip 两形同收——键词汇单源）。六键固定集（R192）：引导期不经用户 keymap。
 * 未识别键静默再读（面板无输入回显位、行集不重绘）。可选帧动画段在场时：
 * 行集落屏后开动 wait 行（`\r` 前缀整行重写——帧字素恒单列宽、文案定宽，
 * 覆写无残影；CR 非 CSI/OSC，面板 cooked 窗与单键读 raw 窗两态同义），
 * 决策收口 finally 停摆 + 收尾换行（离开引导面零在飞定时器 + wait 行闭合
 * 后续写出起于新行——帧预算引导面独占、零主屏边）。全程零 CSI/OSC——退出
 * 不清屏（零 CSI 锁维持）。
 */
export async function runOnboardingPanel(o: OnboardingPanelOptions): Promise<OnboardingDecision> {
  o.write(`${buildOnboardingLines(o).join('\n')}\n`);
  // 帧动画段接管呈现：逐帧交付回调 self-格式化（段只持帧序/节拍/门）
  const anim = o.frameAnimation;
  if (anim !== undefined) {
    anim.onAdvance = (frame) => o.write(`\r${frame} 等待选择…`);
    anim.start();
  }
  try {
    for (;;) {
      const key = await o.readKey();
      if (key === 'q' || key === 'escape' || key === 'ctrl+c' || key === 'ctrl+d') return 'quit';
      if (key === 'enter') return o.hasSetupWizard ? 'setup' : 'skip';
      if (key === 's') return 'skip';
    }
  } finally {
    // 离开引导面收口：先停 tick（在飞定时器收口——幂等零泄漏），再闭合
    // wait 行（收尾换行——主屏起屏 ED(2) 前的窗交接净位）
    if (anim !== undefined) {
      anim.stop();
      o.write('\n');
    }
  }
}
