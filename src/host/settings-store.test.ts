/**
 * host/settings-store 测试——数据目录用户配置文件读写件（04 §9 ⑥·M3 兜缝
 * ——ap-3）。覆盖：读侧缺席/好形/文件级坏 JSON 降级/键级坏值忽略点名/
 * 未知键 warn 不动文件；写侧合并保留未知键/原子替换不留 tmp 残/坏形期拒写。
 *
 * 真盘临时目录（文件 IO 件全栈惯例——tool-policy-store.test 同形）。
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { APPROVAL_POLICY_MODES } from '../safety/index.js';
import {
  readHostSettings,
  readRawCustomProviders,
  scrubPathsInMessage,
  SETTINGS_BASENAME,
  settingsWriteFailureReason,
  settingsWriteFailureTrace,
  tryWriteHostSettings,
  writeHostSettings,
} from './settings-store.js';

/** 临时数据目录族（统一清） */
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function captureWarn(): { warnings: string[]; warn: (m: string) => void } {
  const warnings: string[] = [];
  return { warnings, warn: (m) => void warnings.push(m) };
}

describe('readHostSettings（读侧——缺席零负担 + 坏形降级）', () => {
  it('文件缺席 = {} + healthy（零负担首启）', () => {
    const dir = tmpDir('settings-absent-');
    const load = readHostSettings(dir);
    expect(load.settings).toEqual({});
    expect(load.healthy).toBe(true);
  });
  it('第六键 animations（挖掘 35 轮 B2+B4）：好值 true/false 读入 + 非 boolean 忽略点名 + 缺席 undefined', () => {
    const dir = tmpDir('settings-anim-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ animations: false, sandboxMode: 'read-only' }));
    const load = readHostSettings(dir);
    expect(load.settings.animations).toBe(false); // false 照常读入（非 falsy 误判）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ animations: 'off' }));
    const { warnings, warn } = captureWarn();
    const bad = readHostSettings(dir, { warn });
    expect(bad.settings.animations).toBeUndefined(); // 坏值忽略
    expect(warnings.some((w) => w.includes('animations') && w.includes('boolean'))).toBe(true); // 点名
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(readHostSettings(dir).settings.animations).toBeUndefined(); // 缺席 undefined
  });
  it('第九键 activityIndicator（R21——braille 转轮保留为可选指示样式）：好值 bullet/braille 读入 + 值域外忽略点名 + 缺席 undefined', () => {
    const dir = tmpDir('settings-aind-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ activityIndicator: 'braille', animations: true }));
    const load = readHostSettings(dir);
    expect(load.settings.activityIndicator).toBe('braille'); // 修前红：旧形读侧不识该键（落未知键 warn）
    expect(load.settings.animations).toBe(true);
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ activityIndicator: 'spinner' }));
    const { warnings, warn } = captureWarn();
    const bad = readHostSettings(dir, { warn });
    expect(bad.settings.activityIndicator).toBeUndefined(); // 坏值忽略
    expect(warnings.some((w) => w.includes('activityIndicator') && w.includes('bullet|braille'))).toBe(true); // 点名
    expect(warnings.some((w) => w.includes('未知键'))).toBe(false); // 键在册——不再落未知键 warn
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(readHostSettings(dir).settings.activityIndicator).toBeUndefined(); // 缺席 undefined
  });
  it('第七键 notifyTriggers（挖掘 37 轮 settings-notify-key）：好值/坏元素丢元素点名/空数组合法/非数组忽略/缺席 undefined', () => {
    const dir = tmpDir('settings-ntrig-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ notifyTriggers: ['turn-completed', 'approval-waiting'] }),
    );
    const load = readHostSettings(dir);
    expect(load.settings.notifyTriggers).toEqual(['turn-completed', 'approval-waiting']); // 子集白名单读入
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ notifyTriggers: ['turn-failed', 'bogus', 7] }));
    const { warnings, warn } = captureWarn();
    const bad = readHostSettings(dir, { warn });
    expect(bad.settings.notifyTriggers).toEqual(['turn-failed']); // 坏元素丢元素点名、好元素照常生效
    expect(warnings.some((w) => w.includes('notifyTriggers') && w.includes('值域外'))).toBe(true); // 点名
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ notifyTriggers: [] }));
    const empty = readHostSettings(dir);
    expect(empty.settings.notifyTriggers).toEqual([]); // 空数组 = 合法显式全静默形（不得折叠为 undefined——与缺席〔= 全集〕两形分立）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ notifyTriggers: 'turn-completed' }));
    const notArray = readHostSettings(dir, { warn });
    expect(notArray.settings.notifyTriggers).toBeUndefined(); // 非数组忽略整键
    expect(warnings.some((w) => w.includes('notifyTriggers') && w.includes('字符串数组'))).toBe(true);
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(readHostSettings(dir).settings.notifyTriggers).toBeUndefined(); // 缺席 undefined
  });
  it('【R73 修前红】通知时机条件 notifyCondition：好值 unfocused/always 读入 + 第五档 question-waiting 入 notifyTriggers 值域 + 值域外忽略点名 + 缺席 undefined', () => {
    const dir = tmpDir('settings-ncond-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ notifyCondition: 'always', notifyTriggers: ['question-waiting'] }),
    );
    const load = readHostSettings(dir);
    expect(load.settings.notifyCondition).toBe('always'); // 修前红：旧形读侧不识该键（落未知键 warn）
    expect(load.settings.notifyTriggers).toEqual(['question-waiting']); // 修前红：第五档原落值域外丢元素
    const { warnings, warn } = captureWarn();
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ notifyCondition: 'sometimes' }));
    const bad = readHostSettings(dir, { warn });
    expect(bad.settings.notifyCondition).toBeUndefined(); // 坏值忽略
    expect(warnings.some((w) => w.includes('notifyCondition') && w.includes('unfocused|always'))).toBe(true); // 点名
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ notifyCondition: 1 }));
    expect(readHostSettings(dir, { warn }).settings.notifyCondition).toBeUndefined(); // 非字符串忽略
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(readHostSettings(dir).settings.notifyCondition).toBeUndefined(); // 缺席 undefined
  });
  it('第八键 defaultModel（2026-11-09 持久化批）：好形读入 + 语法坏值忽略点名（keybindings 律同形）+ 非字符串忽略 + 缺席 undefined', () => {
    const dir = tmpDir('settings-dmodel-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 'glm/glm-4.7', theme: 'dark' }));
    const load = readHostSettings(dir);
    expect(load.settings.defaultModel).toBe('glm/glm-4.7'); // 好形读入（好键照常）
    expect(load.settings.theme).toBe('dark');
    // 语法坏值（判据与 parseModelSpec 同源：首斜杠分割两段非空）忽略点名
    for (const bad of ['gpt4', '/model', 'provider/', '/']) {
      writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: bad, theme: 'dark' }));
      const { warnings, warn } = captureWarn();
      const badLoad = readHostSettings(dir, { warn });
      expect(badLoad.settings.defaultModel).toBeUndefined();
      expect(badLoad.settings.theme).toBe('dark'); // 坏键不殃及好键
      expect(warnings.some((w) => w.includes('defaultModel') && w.includes('provider/model'))).toBe(true); // 点名
    }
    // 非字符串忽略整键（形校验第一档）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ defaultModel: 42 }));
    const { warnings: w2, warn: warn2 } = captureWarn();
    const notString = readHostSettings(dir, { warn: warn2 });
    expect(notString.settings.defaultModel).toBeUndefined();
    expect(w2.some((w) => w.includes('defaultModel') && w.includes('字符串'))).toBe(true);
    // 缺席 undefined
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(readHostSettings(dir).settings.defaultModel).toBeUndefined();
  });
  it('好形两键读入', () => {
    const dir = tmpDir('settings-good-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ sandboxMode: 'read-only', approvalPolicy: 'ask' }));
    const load = readHostSettings(dir);
    expect(load.settings).toEqual({ sandboxMode: 'read-only', approvalPolicy: 'ask' });
    expect(load.healthy).toBe(true);
  });
  it('approvalPolicy 四值受理（R190 既有键加法扩值 + 2026-12-07 闭集四值——码面冷读甲路 S5：auto-approve 读入）：值域外忽略点名（点名带四值域；auto_approve / always 亦坏词）', () => {
    const dir = tmpDir('settings-policy-r190-');
    for (const policy of ['ask', 'on-request', 'auto-approve', 'never'] as const) {
      writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: policy }));
      // 修前红：旧值域表两值——on-request 落未知键 warn 被丢
      expect(readHostSettings(dir).settings).toEqual({ approvalPolicy: policy });
    }
    // 值域外：忽略该键 + warn 点名（好键照常生效）——点名清单列全三值
    for (const badWord of ['yolo', 'auto_approve', 'always']) {
      writeFileSync(
        join(dir, SETTINGS_BASENAME),
        JSON.stringify({ approvalPolicy: badWord, sandboxMode: 'read-only' }),
      );
      const { warnings, warn } = captureWarn();
      const bad = readHostSettings(dir, { warn });
      expect(bad.healthy, badWord).toBe(true);
      expect(bad.settings, badWord).toEqual({ sandboxMode: 'read-only' });
      expect(
        warnings.some((w) => w.includes('approvalPolicy 值域外') && w.includes('auto-approve')),
        badWord,
      ).toBe(true);
    }
  });
  it('approvalPolicy 坏值点名文案表驱动（Wave 3b 泳道 1 冷读 S4）：值域列举取自 safety APPROVAL_POLICY_MODES——表内每一值都在点名文案里，用例随表走（下次扩值不漂移）', () => {
    const dir = tmpDir('settings-policy-warn-table-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'yolo' }));
    const { warnings, warn } = captureWarn();
    readHostSettings(dir, { warn });
    const text = warnings.find((w) => w.includes('approvalPolicy 值域外'));
    expect(text).toBeDefined();
    // 逐值在文（表驱动——表增一值而文案不随即红；修前文案为硬编码字面量）
    for (const value of APPROVAL_POLICY_MODES) {
      expect(text).toContain(value);
    }
    // 表序即呈现序（与 /approval status 值域列举同源同表）
    expect(text).toContain(APPROVAL_POLICY_MODES.join('|'));
  });
  it('文件级坏 JSON = 降级 {} + unhealthy + warn 点名（回写拒依据）', () => {
    const dir = tmpDir('settings-badjson-');
    writeFileSync(join(dir, SETTINGS_BASENAME), '{not json');
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({});
    expect(load.healthy).toBe(false);
    expect(warnings.some((w) => w.includes('JSON 解析失败'))).toBe(true);
  });
  it('顶层非对象 = 坏形同降级', () => {
    const dir = tmpDir('settings-array-');
    writeFileSync(join(dir, SETTINGS_BASENAME), '[1,2]');
    const { warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.healthy).toBe(false);
    expect(load.settings).toEqual({});
  });
  it('键级坏值 = 忽略该键 + warn 点名（好键照常生效）', () => {
    const dir = tmpDir('settings-badkey-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ sandboxMode: 'yolo', approvalPolicy: 'never' }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.healthy).toBe(true);
    expect(load.settings).toEqual({ approvalPolicy: 'never' });
    expect(warnings.some((w) => w.includes('sandboxMode 值域外'))).toBe(true);
  });
  it('未知键 = warn 不动文件（读侧不消费不剔除）', () => {
    const dir = tmpDir('settings-unknown-');
    const raw = JSON.stringify({ sandboxMode: 'danger', futureKnob: 42 });
    writeFileSync(join(dir, SETTINGS_BASENAME), raw);
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({ sandboxMode: 'danger' });
    expect(warnings.some((w) => w.includes('futureKnob'))).toBe(true);
    // 文件未被动——原始字节往返保真
    expect(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')).toBe(raw);
  });
  it('theme 键三值域读入（批 10g——dark/light/auto）；值域外忽略点名好键照常', () => {
    const dir = tmpDir('settings-theme-');
    for (const theme of ['dark', 'light', 'auto'] as const) {
      writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme }));
      expect(readHostSettings(dir).settings).toEqual({ theme });
    }
    // 值域外：忽略该键 + warn 点名（本面零行为耦合——只存取与值域校验）。
    // /themes 批值域扩后 'blue' 已属合法自定义主题名——值域外例改路径形
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'a/b', approvalPolicy: 'ask' }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({ approvalPolicy: 'ask' });
    expect(warnings.some((w) => w.includes('theme 值域外'))).toBe(true);
  });

  it('theme 键自定义主题名读入（/themes 批——合法名收、非法名拒点名）', () => {
    const dir = tmpDir('settings-theme-custom-');
    // 合法自定义名（文件名即主题名——本面不探测文件在场，只验名合法形）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'my-theme' }));
    expect(readHostSettings(dir).settings).toEqual({ theme: 'my-theme' });
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'A1._-x' }));
    expect(readHostSettings(dir).settings).toEqual({ theme: 'A1._-x' });
    // 非法名（路径形/首点/空档/超帽）= 值域外同拒
    for (const bad of ['a/b', '.hidden', '', 'x'.repeat(65)]) {
      writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: bad }));
      const { warnings, warn } = captureWarn();
      const load = readHostSettings(dir, { warn });
      expect(load.settings).toEqual({}); // 拒该键
      expect(warnings.some((w) => w.includes('theme 值域外'))).toBe(true);
    }
    // 写侧自定义名往返（/themes 选定持久化路）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { theme: 'my-theme' })).toBe('written');
    expect(JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')).theme).toBe('my-theme');
  });

  it('keybindings 好形读入（批 10k R5——string→string 条目全量）', () => {
    const dir = tmpDir('settings-keys-good-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ keybindings: { 'thinking.toggle': 'ctrl+g', 'editor.undo': 'ctrl+/' } }),
    );
    expect(readHostSettings(dir).settings).toEqual({
      keybindings: { 'thinking.toggle': 'ctrl+g', 'editor.undo': 'ctrl+/' },
    });
  });

  it("keybindings 携自有键 '__proto__'：保留为自有键透传至 Keymap 校验（修前：entries['__proto__']= 静默丢键）", () => {
    const dir = tmpDir('settings-keys-proto-');
    writeFileSync(join(dir, SETTINGS_BASENAME), '{"keybindings":{"__proto__":"ctrl+x","editor.undo":"ctrl+/"}}');
    const kb = readHostSettings(dir).settings.keybindings as Record<string, string>;
    expect(Object.hasOwn(kb, '__proto__')).toBe(true);
    expect(kb['__proto__']).toBe('ctrl+x');
  });

  it('keybindings 形校验两档：非对象忽略整键、条目值非字符串丢条点名（好条照常）', () => {
    const dir = tmpDir('settings-keys-bad-');
    // 档一：整键非对象（数组）
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ keybindings: ['ctrl+t'] }));
    let { warnings, warn } = captureWarn();
    let load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({});
    expect(warnings.some((w) => w.includes('keybindings 须为对象'))).toBe(true);
    // 档二：条目值非字符串——丢该条点名、好条不受连坐
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ keybindings: { 'thinking.toggle': 7, 'editor.undo': 'ctrl+/' } }),
    );
    ({ warnings, warn } = captureWarn());
    load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({ keybindings: { 'editor.undo': 'ctrl+/' } });
    expect(warnings.some((w) => w.includes('keybindings.thinking.toggle 值非字符串'))).toBe(true);
  });
});

describe('writeHostSettings（写侧——合并保留 + 原子 + 坏形拒）', () => {
  it('合并写只动两键：未知键原样保留（用户手编面不损毁）', () => {
    const dir = tmpDir('settings-merge-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ futureKnob: 42, sandboxMode: 'read-only' }, null, 2));
    const result = writeHostSettings(dir, { sandboxMode: 'workspace-write', approvalPolicy: 'ask' });
    expect(result).toBe('written');
    const doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ futureKnob: 42, sandboxMode: 'workspace-write', approvalPolicy: 'ask' });
  });
  it('缺席键不动现状（预设展开只写该预设携带的旋钮）', () => {
    const dir = tmpDir('settings-partial-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'never' }));
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    const doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ approvalPolicy: 'never', sandboxMode: 'read-only' });
  });
  it('approvalPolicy on-request 写侧落盘并回读（R190——/permissions 内联写与 /approval preset 同一正门）', () => {
    const dir = tmpDir('settings-policy-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ approvalPolicy: 'ask', futureKnob: 1 }));
    expect(writeHostSettings(dir, { approvalPolicy: 'on-request' })).toBe('written');
    const doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ approvalPolicy: 'on-request', futureKnob: 1 }); // 合并写、未知键保留
    expect(readHostSettings(dir).settings.approvalPolicy).toBe('on-request');
  });
  it('animations 写侧合并（挖掘 35 轮 B2+B4）：patch 落盘 + 缺席键不动现状', () => {
    const dir = tmpDir('settings-anim-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { animations: false })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', animations: false });
    // 他键写不动 animations（缺席键不动现状律）
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', animations: false, sandboxMode: 'read-only' });
  });
  it('notifyTriggers 写侧合并（挖掘 37 轮 settings-notify-key）：patch 落盘 + 缺席键不动现状', () => {
    const dir = tmpDir('settings-ntrig-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { notifyTriggers: ['turn-failed'] })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', notifyTriggers: ['turn-failed'] });
    // 他键写不动 notifyTriggers（缺席键不动现状律）
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', notifyTriggers: ['turn-failed'], sandboxMode: 'read-only' });
  });
  it('notifyCondition 写侧合并（R73）：patch 落盘 + 缺席键不动现状', () => {
    const dir = tmpDir('settings-ncond-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { notifyCondition: 'always' })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', notifyCondition: 'always' });
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', notifyCondition: 'always', sandboxMode: 'read-only' });
  });
  it('activityIndicator 写侧合并（R21）：patch 落盘 + 缺席键不动现状', () => {
    const dir = tmpDir('settings-aind-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { activityIndicator: 'braille' })).toBe('written'); // 修前红：类型面无该键
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', activityIndicator: 'braille' });
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', activityIndicator: 'braille', sandboxMode: 'read-only' });
  });
  it('defaultModel 写侧合并（2026-11-09 持久化批）：patch 落盘 + 未知键保留 + 缺席键不动现状', () => {
    const dir = tmpDir('settings-wdmodel-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', handEdited: 42 }));
    expect(writeHostSettings(dir, { defaultModel: 'glm/glm-4.7' })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', handEdited: 42, defaultModel: 'glm/glm-4.7' }); // 单键增量 + 未知键保留
    // 他键写不动 defaultModel（缺席键不动现状律）
    writeHostSettings(dir, { sandboxMode: 'read-only' });
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', handEdited: 42, defaultModel: 'glm/glm-4.7', sandboxMode: 'read-only' });
  });
  it('文件缺席直接造（首启落盘）', () => {
    const dir = tmpDir('settings-create-');
    const result = writeHostSettings(dir, { sandboxMode: 'workspace-write' });
    expect(result).toBe('written');
    const doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ sandboxMode: 'workspace-write' });
  });
  it('原子替换不留 tmp 残（撕裂窗口不暴露半文件）', () => {
    const dir = tmpDir('settings-atomic-');
    writeHostSettings(dir, { sandboxMode: 'danger' });
    const leftovers = readdirSync(dir).filter((name) => name.includes('.tmp'));
    expect(leftovers).toEqual([]);
    // 尾随换行稳定（prettier 式 JSON 落盘面）
    expect(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8').endsWith('\n')).toBe(true);
  });
  it('敏感产物落盘 0600 纵深档（05 §6.6——59 轮 L3 批扩列）：temp 写位 mode 随 rename 承袭终名', () => {
    // 修前红：temp 写位缺省 mode（umask 022 下 0644）——rename 承袭后终名
    // 0644。纵深档定性（05 §6.6 原句照引）：「headers 不得含鉴权材料」定性
    // 条款单源不破，0600 非许可只作纵深——settings.json 非敏感件定性不动。
    const dir = tmpDir('settings-mode-');
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
    expect(statSync(join(dir, SETTINGS_BASENAME)).mode & 0o777).toBe(0o600);
  });
  it('文件级坏形期拒写（rejected——机器不在坏文件上覆写扩大破坏）', () => {
    const dir = tmpDir('settings-reject-');
    writeFileSync(join(dir, SETTINGS_BASENAME), '{broken');
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('rejected');
    // 原文件字节不动
    expect(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')).toBe('{broken');
  });
  it('theme 写侧合并：写 theme 不动他键、他键写不动 theme（缺席键不动现状律）', () => {
    const dir = tmpDir('settings-theme-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'auto', approvalPolicy: 'ask' }));
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'auto', approvalPolicy: 'ask', sandboxMode: 'read-only' });
    expect(writeHostSettings(dir, { theme: 'light' })).toBe('written');
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'light', approvalPolicy: 'ask', sandboxMode: 'read-only' });
  });
  it('keybindings 写侧合并：写 keybindings 不动他键、他键写不动 keybindings（批 10k）', () => {
    const dir = tmpDir('settings-keys-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { keybindings: { 'thinking.toggle': 'ctrl+g' } })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', keybindings: { 'thinking.toggle': 'ctrl+g' } });
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({
      theme: 'dark',
      keybindings: { 'thinking.toggle': 'ctrl+g' },
      sandboxMode: 'read-only',
    });
  });
  it('非敏感件自证：文件名不在 settings 面（SENSITIVE_READ_DATA_PATHS 恰四件锁不动——此例锁对面；2026-09-14 五役 CL-1 集员扩容注笔随勘）', () => {
    // settings.json 非敏感（两旋钮无秘密）——可读性自证：写后文件存在且可读
    const dir = tmpDir('settings-plain-');
    writeHostSettings(dir, { approvalPolicy: 'ask' });
    expect(existsSync(join(dir, SETTINGS_BASENAME))).toBe(true);
  });
});

describe('customProviders 第五键（2026-09-28 模型渠道批 C-1——条目级校验丢条点名）', () => {
  /** 好形两渠道（两协议腿各一） */
  const GOOD = {
    'my-gw': { protocol: 'anthropic-messages', baseUrl: 'https://a.example.test', models: ['m1', 'm2'] },
    'oa-gw': {
      protocol: 'openai-completions',
      baseUrl: 'https://b.example.test/v1',
      models: ['g1'],
      name: '中转',
      headers: { 'X-Custom': 'v1' },
    },
  } as const;

  it('好形读入（两协议腿 + name/headers 可选位）', () => {
    const dir = tmpDir('settings-cp-good-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: GOOD }));
    const load = readHostSettings(dir);
    expect(load.settings.customProviders).toEqual(GOOD);
    expect(load.healthy).toBe(true);
  });

  it('条目坏形 = 丢该条点名、好条目照常生效（keybindings 先例同形——04 §9 定形块⑥ 键面条款定形）', () => {
    const dir = tmpDir('settings-cp-badentry-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'good-gw': GOOD['my-gw'],
          'bad-proto': { protocol: 'grpc', baseUrl: 'https://x.test', models: ['m'] },
          'bad-url': { protocol: 'openai-completions', baseUrl: '', models: ['m'] },
          'bad-models': { protocol: 'openai-completions', baseUrl: 'https://x.test', models: ['m', 42] },
          'bad-shape': 'not-an-object',
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.healthy).toBe(true);
    expect(load.settings.customProviders).toEqual({ 'good-gw': GOOD['my-gw'] });
    // 四坏条逐一点名
    for (const id of ['bad-proto', 'bad-url', 'bad-models', 'bad-shape']) {
      expect(warnings.some((w) => w.includes(`customProviders.${id} 坏形`))).toBe(true);
    }
  });

  it('#30 baseUrl 零形校验：无协议/非 http(s) 形丢条点名（修前红：非空即过——首请求才抛 Invalid URL）', () => {
    const dir = tmpDir('settings-cp-urlshape-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'ok-gw': GOOD['my-gw'],
          // 无协议形：读侧旧判据只查非空——注册通过、首请求 Invalid URL
          'no-scheme': { protocol: 'openai-completions', baseUrl: 'gw.test/v1', models: ['m'] },
          // 协议非 http(s)：URL 可解析但协议面越域
          'ftp-scheme': { protocol: 'openai-completions', baseUrl: 'ftp://x.test/v1', models: ['m'] },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({ 'ok-gw': GOOD['my-gw'] });
    for (const id of ['no-scheme', 'ftp-scheme']) {
      expect(warnings.some((w) => w.includes(`customProviders.${id} 坏形`) && w.includes('baseUrl'))).toBe(true);
    }
  });

  it('#32 models 元素级校验：空串/含斜杠丢条点名（修前红：元素形零校验照收——全形 spec 尾斜杠非法路径 fail-loud）', () => {
    const dir = tmpDir('settings-cp-models-elem-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'ok-gw': GOOD['my-gw'],
          // 空串元素：注册后全形 spec 尾斜杠非法（'gw/'），ctrl+p 循环/首模型探针路径炸
          'empty-model': { protocol: 'openai-completions', baseUrl: 'https://x.test/v1', models: [''] },
          // 含斜杠元素：全形 spec 分割律错位（模型 id 裸形不含斜杠）
          'slash-model': { protocol: 'openai-completions', baseUrl: 'https://x.test/v1', models: ['a/b'] },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({ 'ok-gw': GOOD['my-gw'] });
    for (const id of ['empty-model', 'slash-model']) {
      expect(warnings.some((w) => w.includes(`customProviders.${id} 坏形`) && w.includes('models'))).toBe(true);
    }
  });

  it('#33 渠道 id 长度帽 64：超长 slug 键丢条点名（修前红：上界零校验照收——超长 id 直存 settings/凭证行）', () => {
    const dir = tmpDir('settings-cp-slug-cap-');
    // 65 字 = 首字母 + 64 个尾段字符（帽 64 恰越一档）；全形 slug 合字母/连字符
    const longId = `a${'b'.repeat(64)}`;
    const capId = `a${'b'.repeat(63)}`; // 恰 64 字 = 帽内放行
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ customProviders: { [longId]: GOOD['my-gw'], [capId]: GOOD['my-gw'] } }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({ [capId]: GOOD['my-gw'] });
    expect(warnings.some((w) => w.includes(`customProviders.${longId}`) && w.includes('slug'))).toBe(true);
  });

  it('整键非对象 = 忽略整键点名', () => {
    const dir = tmpDir('settings-cp-badkey-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: [1, 2] }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toBeUndefined();
    expect(warnings.some((w) => w.includes('customProviders 须为对象'))).toBe(true);
  });

  it('R-2 渠道 id slug 读侧校验：坏形键丢条点名（04 §9 ⑥ 批注⑤），好键照常——修前红：键形零校验照收（含斜杠 id 全形 spec 解析错位根因）', () => {
    const dir = tmpDir('settings-cp-slug-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'ok-gw': GOOD['my-gw'],
          'Bad-Upper': GOOD['my-gw'], // 大写坏形
          '1st-num': GOOD['my-gw'], // 数字开头坏形
          'slash/gw': GOOD['my-gw'], // 含斜杠坏形（spec 解析错位根因——修前红主证）
          under_score: GOOD['my-gw'], // 下划线坏形
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({ 'ok-gw': GOOD['my-gw'] });
    for (const id of ['Bad-Upper', '1st-num', 'slash/gw', 'under_score']) {
      expect(warnings.some((w) => w.includes(`customProviders.${id}`) && w.includes('slug'))).toBe(true);
    }
  });

  it('写侧合并：patch 携带落盘、缺席键不动现状、往返保真（向导落库路径）', () => {
    const dir = tmpDir('settings-cp-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark' }));
    expect(writeHostSettings(dir, { customProviders: GOOD })).toBe('written');
    let doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', customProviders: GOOD });
    // 他键写不动 customProviders（缺席键不动现状律）
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
    doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({ theme: 'dark', customProviders: GOOD, sandboxMode: 'read-only' });
    // 读回往返保真
    expect(readHostSettings(dir).settings.customProviders).toEqual(GOOD);
  });

  it('非敏感定性自证：customProviders 含 key 样值不触发任何敏感面（settings.json 不入敏感件集——04 §7 恰四件不动）', () => {
    const dir = tmpDir('settings-cp-plain-');
    writeHostSettings(dir, { customProviders: GOOD });
    expect(existsSync(join(dir, SETTINGS_BASENAME))).toBe(true);
  });

  it('pi-8 批：三键好形读入通过（openai 腿 compat+采样参两键全好形——读侧闭集执法不误伤）', () => {
    const dir = tmpDir('settings-pi8-good-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'oa-full': {
            protocol: 'openai-completions',
            baseUrl: 'https://b.example.test/v1',
            models: ['g1'],
            compat: { supportsStore: true, thinkingFormat: 'zai', sessionAffinityFormat: 'openai' },
            samplingParams: { top_p: 0.9 },
            samplingParamsByThinkingLevel: { off: { top_k: 5 } },
          },
        },
      }),
    );
    const load = readHostSettings(dir);
    expect(load.settings.customProviders?.['oa-full']?.compat).toEqual({
      supportsStore: true,
      thinkingFormat: 'zai',
      sessionAffinityFormat: 'openai',
    });
    expect(load.settings.customProviders?.['oa-full']?.samplingParams).toEqual({ top_p: 0.9 });
    expect(load.settings.customProviders?.['oa-full']?.samplingParamsByThinkingLevel).toEqual({ off: { top_k: 5 } });
  });

  it('在册不生效键告知面（04 §9 ⑥ 2026-12-01 随扩注）：声明了请求级 sessionId 依赖 compat 键的渠道——受理照旧 + warn 点名；未声明零 warn', () => {
    const dir = tmpDir('settings-inert-compat-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 两枚依赖键 + 一枚生效键
          'gw-inert': {
            protocol: 'openai-completions',
            baseUrl: 'https://b.example.test/v1',
            models: ['g1'],
            compat: {
              requiresToolsWithToolHistory: true,
              promptCacheKeyMode: 'enabled',
              sendSessionAffinityHeaders: true,
            },
          },
          'gw-live': {
            protocol: 'openai-completions',
            baseUrl: 'https://c.example.test/v1',
            models: ['g2'],
            compat: { requiresToolsWithToolHistory: true },
          },
          'gw-none': { protocol: 'openai-completions', baseUrl: 'https://d.example.test/v1', models: ['g3'] },
        },
      }),
    );
    const warns: string[] = [];
    const load = readHostSettings(dir, { warn: (message) => warns.push(message) });
    // 受理照旧（诚实律的告知面而非拒收面）：三条渠道全在、compat 原样、键保留不动
    expect(Object.keys(load.settings.customProviders ?? {}).sort()).toEqual(['gw-inert', 'gw-live', 'gw-none']);
    expect(load.settings.customProviders?.['gw-inert']?.compat).toEqual({
      requiresToolsWithToolHistory: true,
      promptCacheKeyMode: 'enabled',
      sendSessionAffinityHeaders: true,
    });
    // 告知面：只点名声明了依赖键的那条渠道，依赖键逐一列出、生效键不点名
    const inertWarns = warns.filter((message) => message.includes('customProviders.gw-inert'));
    expect(inertWarns).toHaveLength(1);
    expect(inertWarns[0]).toContain('不生效');
    for (const key of ['promptCacheKeyMode', 'sendSessionAffinityHeaders']) {
      expect(inertWarns[0]).toContain(key);
    }
    expect(inertWarns[0]).not.toContain('requiresToolsWithToolHistory');
    expect(warns.filter((message) => message.includes('gw-live') || message.includes('gw-none'))).toEqual([]);
    // 写侧重校验不刷屏：writeHostSettings 复用读侧校验但走缺省 stderr 汇（TUI 逐次
    // 模型切换/预设写入都会重读）——未显式接警示面的读路径不点名
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
      const inertLines = stderr.mock.calls.map((call) => String(call[0])).filter((text) => text.includes('不生效'));
      expect(inertLines).toEqual([]);
    } finally {
      stderr.mockRestore();
    }
  });

  it('pi-8 批闭集执法：未知条目键 / 未白名单 compat 键 / 黑名单采样键 / 越域档位键全坏形丢条点名', () => {
    const dir = tmpDir('settings-pi8-closed-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'ok-gw': GOOD['my-gw'],
          'extra-key': { ...GOOD['oa-gw'], whoops: 1 }, // 条目级未知键（修前：放行幸存=纯静默死键）
          'compat-stray': { ...GOOD['my-gw'], compat: { allowedFallbackModels: [] } }, // 白名单外 compat 键
          'sam-black': { ...GOOD['oa-gw'], samplingParams: { max_tokens: 999 } }, // 黑名单键（护栏旁路面）
          // 越域档位键（pi-4 批五档扩容后 xhigh 仍越域——须 thinkingLevelMap 显式条目）
          'level-stray': { ...GOOD['oa-gw'], samplingParamsByThinkingLevel: { xhigh: { top_p: 0.9 } } },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({ 'ok-gw': GOOD['my-gw'] });
    expect(warnings.some((w) => w.includes('customProviders.extra-key 坏形'))).toBe(true);
    expect(warnings.some((w) => w.includes('未知键「whoops」'))).toBe(true);
    expect(warnings.some((w) => w.includes('键「allowedFallbackModels」不被支持'))).toBe(true);
    expect(warnings.some((w) => w.includes('键「max_tokens」不允许'))).toBe(true);
    expect(warnings.some((w) => w.includes('级别「xhigh」不支持'))).toBe(true);
  });

  it('pi-8 批：anthropic 腿采样参两键拒声明（上游忽略零效果——诚实律）+ ToolChanges 单开丢条', () => {
    const dir = tmpDir('settings-pi8-anthro-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'sam-anthro': { ...GOOD['my-gw'], samplingParams: { top_p: 0.9 } }, // anthropic 腿声明采样参
          'tc-solo': { ...GOOD['my-gw'], compat: { supportsMidConvoToolChanges: true } }, // 依赖违例单开
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({});
    expect(warnings.some((w) => w.includes('设置无效'))).toBe(true);
    expect(
      warnings.some((w) => w.includes('supportsMidConvoToolChanges 需与 supportsMidConvoSystemMessages 同时开启')),
    ).toBe(true);
  });

  it('pi-8 批破坏性收紧回归锁：既有档含未知键条目从「渠道可用」翻「整条丢点名」（有意收紧——boot warn 指路手编修复）', () => {
    const dir = tmpDir('settings-pi8-tighten-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 修前此条「渠道可用但额外键无效」（未知键放行）；本批起整条丢
          legacy: { protocol: 'openai-completions', baseUrl: 'https://x.test/v1', models: ['m'], legacyFlag: true },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({}); // 整条丢——渠道不可用（fail-loud 优先）
    expect(warnings.some((w) => w.includes('未知键「legacyFlag」'))).toBe(true);
  });

  it('pi-4 批：reasoning/thinkingBudgets 两键好形读入 + 坏形丢条点名（非布尔 / 越域级别 / 非正整数）', () => {
    const dir = tmpDir('settings-pi4-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'rg-full': { ...GOOD['oa-gw'], reasoning: true, thinkingBudgets: { low: 4096, high: 16384 } },
          'rg-badbool': { ...GOOD['oa-gw'], reasoning: 'yes' }, // reasoning 非布尔
          'budget-stray': { ...GOOD['oa-gw'], thinkingBudgets: { xhigh: 8192 } }, // 越域级别（不设 xhigh 键）
          'budget-zero': { ...GOOD['oa-gw'], thinkingBudgets: { low: 0 } }, // 非正整数（0 形两义拒收）
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    // 好形条目两键照常读入（reasoning 布尔原生 + 预算判据单源在 llm 域）
    expect(load.settings.customProviders?.['rg-full']?.reasoning).toBe(true);
    expect(load.settings.customProviders?.['rg-full']?.thinkingBudgets).toEqual({ low: 4096, high: 16384 });
    expect(warnings.some((w) => w.includes('customProviders.rg-badbool 坏形（reasoning 须为 boolean）'))).toBe(true);
    expect(warnings.some((w) => w.includes('thinkingBudgets 级别「xhigh」不支持'))).toBe(true);
    expect(warnings.some((w) => w.includes('thinkingBudgets.low 须为 ≥1 的整数'))).toBe(true);
  });

  it('批 C·① 上下文窗口声明位好形读入：渠道级 contextWindow + 按模型覆盖表两键原样入投影（修前红：两键按未知键丢条）', () => {
    const dir = tmpDir('settings-c-window-good-');
    const declared = {
      ...GOOD['oa-gw'],
      contextWindow: 200_000,
      contextWindowByModel: { g1: 64_000 },
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: { 'win-gw': declared } }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders?.['win-gw']).toEqual(declared);
    expect(warnings).toEqual([]); // 全好零 warn（覆盖表键在清单内）
  });

  it('批 C·① 渠道级 contextWindow 值域：0 / 负 / 非整数 / 非数 / 小于 8,192 = 条目级坏形丢条点名（判据单源在 llm 域）', () => {
    const dir = tmpDir('settings-c-window-bad-');
    const bad = {
      'win-zero': { ...GOOD['oa-gw'], contextWindow: 0 },
      'win-neg': { ...GOOD['oa-gw'], contextWindow: -1 },
      'win-frac': { ...GOOD['oa-gw'], contextWindow: 1.5 },
      'win-str': { ...GOOD['oa-gw'], contextWindow: '128000' },
      'win-small': { ...GOOD['oa-gw'], contextWindow: 8_191 },
      'win-ok': { ...GOOD['oa-gw'], contextWindow: 8_192 },
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: bad }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(Object.keys(load.settings.customProviders ?? {})).toEqual(['win-ok']); // 下界 8,192 恰好放行
    for (const id of ['win-zero', 'win-neg', 'win-frac', 'win-str', 'win-small']) {
      expect(
        warnings.some((w) => w.includes(`customProviders.${id} 坏形（contextWindow 须为不小于 8,192 的整数）`)),
        id,
      ).toBe(true);
    }
  });

  it('批 C·① 键闭集 10 → 12 → 14 → 16（2026-12-13 输入模态键对）：未知键仍丢条点名，点名文案计数随闭集单源（16）', () => {
    const dir = tmpDir('settings-c-window-closed-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ customProviders: { 'extra-key': { ...GOOD['oa-gw'], whoops: 1 } } }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders).toEqual({});
    expect(warnings.some((w) => w.includes('未知键「whoops」') && w.includes('仅认 16 个键'))).toBe(true);
  });

  it('批 C·① 覆盖表清单外键降子键：条目保留 + 该键丢弃 + warn 点名；坏值子键同律；好键与渠道级不动（修前红：整条按未知键丢）', () => {
    const dir = tmpDir('settings-c-window-stray-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'win-gw': {
            ...GOOD['oa-gw'],
            models: ['g1', 'tiny'], // tiny 在清单内——走「坏值子键」律（gone 才是清单外键）
            contextWindow: 128_000,
            contextWindowByModel: { g1: 64_000, gone: 32_000, tiny: 100 },
          },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const def = load.settings.customProviders?.['win-gw'];
    expect(def).toBeDefined(); // 条目保留（整条丢渠道过重——键域依赖 models 的嵌套记录）
    expect(def?.contextWindow).toBe(128_000); // 渠道级不动
    expect(def?.contextWindowByModel).toEqual({ g1: 64_000 }); // 清单外键 gone 与坏值 tiny 降子键
    expect(
      warnings.some(
        (w) => w.includes('customProviders.win-gw') && w.includes('「gone」') && w.includes('不在该渠道模型清单内'),
      ),
    ).toBe(true);
    expect(
      warnings.some(
        (w) => w.includes('customProviders.win-gw') && w.includes('「tiny」') && w.includes('不小于 8,192'),
      ),
    ).toBe(true);
    // 乙 N6：子键坏值点名文案读顺（「…「tiny」值须为不小于 8,192 的整数——已忽略该键」，不再复用渠道级「contextWindow 须为」措辞）
    expect(
      warnings.some(
        (w) =>
          w === '配置键 customProviders.win-gw 的 contextWindowByModel「tiny」值须为不小于 8,192 的整数——已忽略该键',
      ),
    ).toBe(true);
    expect(warnings.filter((w) => w.includes('customProviders.win-gw 坏形'))).toEqual([]); // 非条目级
  });

  it('批 C 冷读清偿（甲 S1）：覆盖表 `__proto__` 自有子键 → 点名丢弃、条目保留、兄弟好键不动（修前红：静默丢键零点名）', () => {
    const dir = tmpDir('settings-c-window-proto-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'win-proto': {
            ...GOOD['oa-gw'],
            models: ['g1', '__proto__'],
            contextWindowByModel: JSON.parse('{"__proto__":200000,"g1":64000}') as Record<string, number>,
          },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const def = load.settings.customProviders?.['win-proto'];
    expect(def).toBeDefined(); // 条目保留
    expect(def?.contextWindowByModel).toEqual({ g1: 64_000 });
    expect(Object.hasOwn(def?.contextWindowByModel ?? {}, '__proto__')).toBe(false);
    expect(
      warnings.some(
        (w) => w.includes('customProviders.win-proto') && w.includes('「__proto__」') && w.includes('不允许作为覆盖键'),
      ),
    ).toBe(true);
    expect(warnings.filter((w) => w.includes('customProviders.win-proto 坏形'))).toEqual([]);
  });

  it('批 C·① 覆盖表边界形：空表放行为无操作；非对象形 = 条目级坏形丢条点名；全表被修剪后键不落（空表无操作不留空壳）', () => {
    const dir = tmpDir('settings-c-window-edge-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'win-empty': { ...GOOD['oa-gw'], contextWindowByModel: {} },
          'win-arr': { ...GOOD['oa-gw'], contextWindowByModel: [] },
          'win-num': { ...GOOD['oa-gw'], contextWindowByModel: 128000 },
          'win-allgone': { ...GOOD['oa-gw'], contextWindowByModel: { gone: 64_000 } },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const providers = load.settings.customProviders ?? {};
    expect(Object.keys(providers).sort()).toEqual(['win-allgone', 'win-empty']);
    expect(providers['win-empty']?.contextWindowByModel).toEqual({}); // 空表原样（与 models 空数组放行同形）
    expect(providers['win-allgone']).not.toHaveProperty('contextWindowByModel'); // 全表被修剪 → 键不落
    expect(warnings.some((w) => w.includes('customProviders.win-arr 坏形（contextWindowByModel 须为对象）'))).toBe(
      true,
    );
    expect(warnings.some((w) => w.includes('customProviders.win-num 坏形（contextWindowByModel 须为对象）'))).toBe(
      true,
    );
  });

  it('2026-12-10 输出上限声明位好形读入：渠道级 maxTokens + 按模型覆盖表两键原样入投影（修前红：两键按未知键丢条）', () => {
    const dir = tmpDir('settings-mt-good-');
    const declared = {
      ...GOOD['oa-gw'],
      maxTokens: 32_768,
      maxTokensByModel: { g1: 16_384 },
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: { 'mt-gw': declared } }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings.customProviders?.['mt-gw']).toEqual(declared);
    expect(warnings).toEqual([]); // 全好零 warn（覆盖表键在清单内）
  });

  it('2026-12-10 渠道级 maxTokens 值域：0 / 负 / 非整数 / 非数 / 小于 1,024 = 条目级坏形丢条点名（判据单源在 llm 域）', () => {
    const dir = tmpDir('settings-mt-bad-');
    const bad = {
      'mt-zero': { ...GOOD['oa-gw'], maxTokens: 0 },
      'mt-neg': { ...GOOD['oa-gw'], maxTokens: -1 },
      'mt-frac': { ...GOOD['oa-gw'], maxTokens: 1.5 },
      'mt-str': { ...GOOD['oa-gw'], maxTokens: '32768' },
      'mt-small': { ...GOOD['oa-gw'], maxTokens: 1_023 },
      'mt-ok': { ...GOOD['oa-gw'], maxTokens: 1_024 },
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: bad }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(Object.keys(load.settings.customProviders ?? {})).toEqual(['mt-ok']); // 下界 1,024 恰好放行
    for (const id of ['mt-zero', 'mt-neg', 'mt-frac', 'mt-str', 'mt-small']) {
      expect(
        warnings.some((w) => w.includes(`customProviders.${id} 坏形（maxTokens 须为不小于 1,024 的正整数）`)),
        id,
      ).toBe(true);
    }
  });

  it('2026-12-10 覆盖表清单外键降子键：条目保留 + 该键丢弃 + warn 点名；坏值子键同律；好键与渠道级不动（修前红：整条按未知键丢）', () => {
    const dir = tmpDir('settings-mt-stray-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'mt-gw': {
            ...GOOD['oa-gw'],
            models: ['g1', 'tiny'],
            maxTokens: 32_768,
            maxTokensByModel: { g1: 16_384, gone: 8_192, tiny: 100 },
          },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const def = load.settings.customProviders?.['mt-gw'];
    expect(def).toBeDefined();
    expect(def?.maxTokens).toBe(32_768);
    expect(def?.maxTokensByModel).toEqual({ g1: 16_384 });
    expect(
      warnings.some(
        (w) => w.includes('customProviders.mt-gw') && w.includes('「gone」') && w.includes('不在该渠道模型清单内'),
      ),
    ).toBe(true);
    expect(
      warnings.some((w) => w.includes('customProviders.mt-gw') && w.includes('「tiny」') && w.includes('不小于 1,024')),
    ).toBe(true);
    expect(
      warnings.some(
        (w) => w === '配置键 customProviders.mt-gw 的 maxTokensByModel「tiny」值须为不小于 1,024 的正整数——已忽略该键',
      ),
    ).toBe(true);
    expect(warnings.filter((w) => w.includes('customProviders.mt-gw 坏形'))).toEqual([]);
  });

  it('2026-12-10 覆盖表 `__proto__` 自有子键 → 点名丢弃、条目保留、兄弟好键不动', () => {
    const dir = tmpDir('settings-mt-proto-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'mt-proto': {
            ...GOOD['oa-gw'],
            models: ['g1', '__proto__'],
            maxTokensByModel: JSON.parse('{"__proto__":200000,"g1":64000}') as Record<string, number>,
          },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const def = load.settings.customProviders?.['mt-proto'];
    expect(def).toBeDefined();
    expect(def?.maxTokensByModel).toEqual({ g1: 64_000 });
    expect(Object.hasOwn(def?.maxTokensByModel ?? {}, '__proto__')).toBe(false);
    expect(
      warnings.some(
        (w) => w.includes('customProviders.mt-proto') && w.includes('「__proto__」') && w.includes('不允许作为覆盖键'),
      ),
    ).toBe(true);
  });

  it('2026-12-10 覆盖表边界形：空表放行为无操作；非对象形 = 条目级坏形丢条点名；全表被修剪后键不落', () => {
    const dir = tmpDir('settings-mt-edge-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'mt-empty': { ...GOOD['oa-gw'], maxTokensByModel: {} },
          'mt-arr': { ...GOOD['oa-gw'], maxTokensByModel: [] },
          'mt-num': { ...GOOD['oa-gw'], maxTokensByModel: 32_768 },
          'mt-allgone': { ...GOOD['oa-gw'], maxTokensByModel: { gone: 16_384 } },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const providers = load.settings.customProviders ?? {};
    expect(Object.keys(providers).sort()).toEqual(['mt-allgone', 'mt-empty']);
    expect(providers['mt-empty']?.maxTokensByModel).toEqual({});
    expect(providers['mt-allgone']).not.toHaveProperty('maxTokensByModel');
    expect(warnings.some((w) => w.includes('customProviders.mt-arr 坏形（maxTokensByModel 须为对象）'))).toBe(true);
    expect(warnings.some((w) => w.includes('customProviders.mt-num 坏形（maxTokensByModel 须为对象）'))).toBe(true);
  });

  it('2026-12-13 输入模态声明位好形读入（修前红：input / inputByModel 按未知键丢条）：两键入投影且一律归一为规范序副本', () => {
    const dir = tmpDir('settings-in-good-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 渠道级与覆盖表元素均给倒序 ['image','text']——读侧投影须归一为 ['text','image']
          'in-gw': { ...GOOD['oa-gw'], input: ['image', 'text'], inputByModel: { g1: ['image', 'text'] } },
          // 仅渠道级（含倒序，验证 inputByModel 缺席时渠道级 input 仍被归一）
          'in-chan': { ...GOOD['oa-gw'], input: ['image', 'text'] },
          // 渠道级倒序 + 显式空覆盖表 {}（验证空表无操作存留且渠道级仍被归一）
          'in-chan-empty': { ...GOOD['oa-gw'], input: ['image', 'text'], inputByModel: {} },
          // 仅覆盖表且顺序已是规范序
          'in-by': { ...GOOD['oa-gw'], inputByModel: { g1: ['text'] } },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const providers = load.settings.customProviders ?? {};
    expect(Object.keys(providers).sort()).toEqual(['in-by', 'in-chan', 'in-chan-empty', 'in-gw']);
    expect(providers['in-gw']?.input).toEqual(['text', 'image']);
    expect(providers['in-gw']?.inputByModel).toEqual({ g1: ['text', 'image'] });
    expect(providers['in-chan']?.input).toEqual(['text', 'image']);
    expect(providers['in-chan']).not.toHaveProperty('inputByModel');
    expect(providers['in-chan-empty']?.input).toEqual(['text', 'image']);
    expect(providers['in-chan-empty']?.inputByModel).toEqual({});
    expect(providers['in-by']?.inputByModel).toEqual({ g1: ['text'] });
    expect(providers['in-by']).not.toHaveProperty('input');
    expect(warnings).toEqual([]); // 全好零 warn
  });

  it('2026-12-13 渠道级 input 值域：非数组 / 空数组 / 元素越闭集 / 缺 text / 重复元素 = 条目级坏形丢条点名（判据单源在 llm 域）', () => {
    const dir = tmpDir('settings-in-bad-');
    const bad = {
      'in-str': { ...GOOD['oa-gw'], input: 'text' },
      'in-obj': { ...GOOD['oa-gw'], input: { text: true } },
      'in-empty': { ...GOOD['oa-gw'], input: [] },
      'in-image-only': { ...GOOD['oa-gw'], input: ['image'] },
      'in-audio': { ...GOOD['oa-gw'], input: ['text', 'audio'] },
      'in-dup': { ...GOOD['oa-gw'], input: ['text', 'text'] },
      'in-dup-image': { ...GOOD['oa-gw'], input: ['text', 'image', 'image'] },
      'in-ok': { ...GOOD['oa-gw'], input: ['text', 'image'] },
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: bad }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(Object.keys(load.settings.customProviders ?? {})).toEqual(['in-ok']);
    for (const id of ['in-str', 'in-obj', 'in-empty', 'in-image-only', 'in-audio', 'in-dup', 'in-dup-image']) {
      expect(
        warnings.some(
          (w) =>
            w.includes(`customProviders.${id} 坏形（`) &&
            w.includes('input 须为非空字符串数组，元素仅限 text|image、必含 text 且不可重复'),
        ),
        id,
      ).toBe(true);
    }
  });

  it('2026-12-13 覆盖表 inputByModel 降子键：清单外键 / 坏值 / __proto__ 丢弃点名、条目保留；保留子键与渠道级 input 归一规范序（零丢弃时不得短路跳过归一）', () => {
    const dir = tmpDir('settings-in-stray-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          // 有丢弃：清单外键 + 坏值子键
          'in-gw': {
            ...GOOD['oa-gw'],
            models: ['g1', 'bad'],
            input: ['image', 'text'],
            inputByModel: { g1: ['image', 'text'], gone: ['text'], bad: ['image'] },
          },
          // 零丢弃：条目必须仍产出规范序副本（修前红——短路返回未归一原对象）
          'in-clean': { ...GOOD['oa-gw'], input: ['image', 'text'], inputByModel: { g1: ['image', 'text'] } },
          // __proto__ 自有子键
          'in-proto': {
            ...GOOD['oa-gw'],
            models: ['g1', '__proto__'],
            inputByModel: JSON.parse('{"__proto__":["text"],"g1":["image","text"]}') as Record<string, string[]>,
          },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const providers = load.settings.customProviders ?? {};
    expect(Object.keys(providers).sort()).toEqual(['in-clean', 'in-gw', 'in-proto']);

    const gw = providers['in-gw'];
    expect(gw?.input).toEqual(['text', 'image']); // 渠道级一并归一
    expect(gw?.inputByModel).toEqual({ g1: ['text', 'image'] });
    expect(
      warnings.some(
        (w) => w.includes('customProviders.in-gw') && w.includes('「gone」') && w.includes('不在该渠道模型清单内'),
      ),
    ).toBe(true);
    expect(
      warnings.some(
        (w) =>
          w ===
          '配置键 customProviders.in-gw 的 inputByModel「bad」值须为非空字符串数组，元素仅限 text|image、必含 text 且不可重复——已忽略该键',
      ),
    ).toBe(true);
    expect(warnings.filter((w) => w.includes('customProviders.in-gw 坏形'))).toEqual([]);

    const clean = providers['in-clean'];
    expect(clean?.input).toEqual(['text', 'image']);
    expect(clean?.inputByModel).toEqual({ g1: ['text', 'image'] }); // 修前红锚：原样 ['image','text']
    // 是副本而非原对象引用（读侧产物为净化后副本——原 raw 不动）
    expect(warnings.some((w) => w.includes('customProviders.in-clean'))).toBe(false);

    const proto = providers['in-proto'];
    expect(proto?.inputByModel).toEqual({ g1: ['text', 'image'] });
    expect(Object.hasOwn(proto?.inputByModel ?? {}, '__proto__')).toBe(false);
    expect(
      warnings.some(
        (w) => w.includes('customProviders.in-proto') && w.includes('「__proto__」') && w.includes('不允许作为覆盖键'),
      ),
    ).toBe(true);
  });

  it('2026-12-13 覆盖表 inputByModel 边界形：空表放行为无操作；非对象形 = 条目级坏形丢条点名；全表被修剪后键不落', () => {
    const dir = tmpDir('settings-in-edge-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'in-empty': { ...GOOD['oa-gw'], inputByModel: {} },
          'in-arr': { ...GOOD['oa-gw'], inputByModel: [] },
          'in-num': { ...GOOD['oa-gw'], inputByModel: 1 },
          'in-null': { ...GOOD['oa-gw'], inputByModel: null },
          'in-allgone': { ...GOOD['oa-gw'], inputByModel: { gone: ['text'] } },
        },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    const providers = load.settings.customProviders ?? {};
    expect(Object.keys(providers).sort()).toEqual(['in-allgone', 'in-empty']);
    expect(providers['in-empty']?.inputByModel).toEqual({}); // 显式空表原样保留（无操作）
    expect(providers['in-allgone']).not.toHaveProperty('inputByModel'); // 全表被修剪 → 键不落
    for (const id of ['in-arr', 'in-num', 'in-null']) {
      expect(
        warnings.some((w) => w.includes(`customProviders.${id} 坏形（inputByModel 须为对象）`)),
        id,
      ).toBe(true);
    }
  });

  it('2026-12-13 写侧透传：手编 input / inputByModel 经合并写原样保留（不被写径剥键或重排丢失）', () => {
    const dir = tmpDir('settings-in-write-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        customProviders: {
          'in-gw': { ...GOOD['oa-gw'], input: ['text', 'image'], inputByModel: { g1: ['text'] } },
        },
      }),
    );
    // 旁键写入（兄弟键合并律）：customProviders 不在 patch 内 → 原始面逐字节保留
    const written = tryWriteHostSettings(dir, { theme: 'dark' }, { warn: () => {} });
    expect(written).toBe('written');
    const doc = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as {
      customProviders: Record<string, { input?: string[]; inputByModel?: Record<string, string[]> }>;
    };
    expect(doc.customProviders['in-gw']?.input).toEqual(['text', 'image']);
    expect(doc.customProviders['in-gw']?.inputByModel).toEqual({ g1: ['text'] });
  });
});

describe('readRawCustomProviders（#2 前半——写侧合并基单源：原始文件原样供料，04 §9 ⑥ 2026-09-29 笔）', () => {
  /** 好形条目（与上块 GOOD 同形——describe 作用域分立各自持样） */
  const goodEntry = { protocol: 'anthropic-messages', baseUrl: 'https://a.example.test', models: ['m1', 'm2'] };

  it('好形 + 坏形条目 + 坏 slug 键三键全在原样返回——对照 readHostSettings 投影只剩好形', () => {
    const dir = tmpDir('settings-rawcp-');
    const providers = {
      'good-gw': goodEntry,
      // 坏形条目：缺 protocol（读侧投影必丢）
      'no-proto': { baseUrl: 'https://x.test/v1', models: ['m'] },
      // 坏 slug 键：大写 + 下划线（读侧投影必丢）
      Bad_Key: goodEntry,
    };
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customProviders: providers }));
    // 原始面：三键全在（零校验零丢条——写侧合并基要的是原文不是判断）
    expect(readRawCustomProviders(dir)).toEqual(providers);
    // 对照：读侧投影只剩好形条目（两个读位各司其职）
    expect(readHostSettings(dir).settings.customProviders).toEqual({ 'good-gw': goodEntry });
  });

  it('坏 JSON / 文件缺失 / 键缺席 = undefined；键非对象形也原样返回', () => {
    // 坏 JSON = undefined
    const dir = tmpDir('settings-rawcp-badjson-');
    writeFileSync(join(dir, SETTINGS_BASENAME), '{not json');
    expect(readRawCustomProviders(dir)).toBeUndefined();
    // 文件缺失 = undefined（零负担首启位同判）
    const dir2 = tmpDir('settings-rawcp-absent-');
    expect(readRawCustomProviders(dir2)).toBeUndefined();
    // 键缺席 = undefined（customProviders 未写）
    writeFileSync(join(dir2, SETTINGS_BASENAME), JSON.stringify({ sandboxMode: 'read-only' }));
    expect(readRawCustomProviders(dir2)).toBeUndefined();
    // 键非对象形（数组）也原样返回——判断归投影面，本读位零校验
    writeFileSync(join(dir2, SETTINGS_BASENAME), JSON.stringify({ customProviders: [1, 2] }));
    expect(readRawCustomProviders(dir2)).toEqual([1, 2]);
  });
});

describe('skillsDisabled 设置键校验与写盘（R50——04 篇 L354 键名清单）', () => {
  it('好形数组规范化读入 + 坏元素丢条点名 + 非数组忽略整键 + 写盘保留未知键（修前红：未知键被忽略）', () => {
    const dir = tmpDir('settings-skills-disabled-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        skillsDisabled: ['/tmp/skills/a/', '/tmp/skills/b', '', 123, null],
        customKeep: true,
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.healthy).toBe(true);
    expect(load.settings.skillsDisabled).toEqual(['/tmp/skills/a', '/tmp/skills/b']);
    expect(warnings.some((w) => w.includes('skillsDisabled'))).toBe(true);
    expect(warnings.some((w) => w.includes('未知键 skillsDisabled'))).toBe(false);

    // 非数组整键忽略点名
    const dirBad = tmpDir('settings-skills-disabled-bad-');
    writeFileSync(join(dirBad, SETTINGS_BASENAME), JSON.stringify({ skillsDisabled: 'not-array' }));
    const bad = captureWarn();
    const badLoad = readHostSettings(dirBad, { warn: bad.warn });
    expect(badLoad.settings.skillsDisabled).toBeUndefined();
    expect(bad.warnings.some((w) => w.includes('skillsDisabled'))).toBe(true);

    // 写盘增量合并保留未知键
    expect(writeHostSettings(dir, { skillsDisabled: ['/tmp/skills/c'] })).toBe('written');
    const saved = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(saved.skillsDisabled).toEqual(['/tmp/skills/c']);
    expect(saved.customKeep).toBe(true);
    expect(saved.sessionPickerView).toBeUndefined(); // 写盘不殃及他人未写键
  });
});

describe('sessionPickerView 设置键（R174——04 篇 L354 校验律）', () => {
  it('读侧接受 normal / dense；非法值忽略并 warn 点名，不殃及其余键', () => {
    const dir = tmpDir('settings-picker-view-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ sessionPickerView: 'dense' }));
    expect(readHostSettings(dir).settings.sessionPickerView).toBe('dense');

    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ sessionPickerView: 'normal' }));
    expect(readHostSettings(dir).settings.sessionPickerView).toBe('normal');

    const warnings: string[] = [];
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ sessionPickerView: 'compact', sandboxMode: 'read-only' }),
    );
    const loaded = readHostSettings(dir, { warn: (m) => warnings.push(m) });
    expect(loaded.healthy).toBe(true);
    expect(loaded.settings.sessionPickerView).toBeUndefined();
    expect(loaded.settings.sandboxMode).toBe('read-only');
    expect(warnings.some((w) => w.includes('sessionPickerView'))).toBe(true);
  });

  it('写侧单键合并保留未知键；坏 JSON 拒写返回 rejected', () => {
    const dir = tmpDir('settings-picker-write-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customUnknown: 42 }));
    expect(writeHostSettings(dir, { sessionPickerView: 'dense' })).toBe('written');
    const raw = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(raw.sessionPickerView).toBe('dense');
    expect(raw.customUnknown).toBe(42);

    const bad = tmpDir('settings-picker-bad-');
    writeFileSync(join(bad, SETTINGS_BASENAME), '{bad json');
    expect(writeHostSettings(bad, { sessionPickerView: 'dense' })).toBe('rejected');
  });
});

/* ---------------- Wave 8 键位契约泳道 1（R152 ① 值形放宽 / R160 坏值 warn 含路径） ---------------- */

describe('Wave 8 R152 ① / R160：keybindings 值形放宽（string | string[]）与坏值 warn 含配置路径', () => {
  it('数组值形读入：多键备选与空数组（显式解绑）原样透传 registry（修前：数组条目当非字符串丢条）', () => {
    const dir = tmpDir('settings-keys-array-');
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({
        keybindings: { 'thinking.toggle': 'ctrl+q', 'editor.undo': ['f7', 'f6'], 'editor.redo': [] },
      }),
    );
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(warnings).toEqual([]); // 好形零 warn
    expect(load.settings.keybindings).toEqual({
      'thinking.toggle': 'ctrl+q',
      'editor.undo': ['f7', 'f6'],
      'editor.redo': [],
    });
    // 写侧同律：数组值形原样落盘（合并写不动他键）
    expect(writeHostSettings(dir, { keybindings: { 'editor.undo': ['f7', 'f6'], 'editor.redo': [] } })).toBe('written');
    expect(JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')).keybindings).toEqual({
      'editor.undo': ['f7', 'f6'],
      'editor.redo': [],
    });
  });

  it('R160：数组元素非字符串丢该条点名 + warn 含配置路径（settings.json）；好条照常不受连坐', () => {
    const dir = tmpDir('settings-keys-arrbad-');
    const file = join(dir, SETTINGS_BASENAME);
    writeFileSync(file, JSON.stringify({ keybindings: { 'thinking.toggle': ['f7', 7], 'editor.undo': 'f6' } }));
    const { warnings, warn } = captureWarn();
    const load = readHostSettings(dir, { warn });
    expect(load.settings).toEqual({ keybindings: { 'editor.undo': 'f6' } }); // 坏条丢、好条在
    expect(warnings.some((w) => w.includes('keybindings.thinking.toggle') && w.includes(file))).toBe(true); // 事实 + 路径
    // 档二旧形（单值非字符串）同补路径
    writeFileSync(file, JSON.stringify({ keybindings: { 'thinking.toggle': 7, 'editor.undo': 'f6' } }));
    const second = captureWarn();
    readHostSettings(dir, { warn: second.warn });
    expect(second.warnings.some((w) => w.includes('keybindings.thinking.toggle 值非字符串') && w.includes(file))).toBe(
      true,
    );
    // 整键非对象：warn 亦含路径
    writeFileSync(file, JSON.stringify({ keybindings: ['f7'] }));
    const third = captureWarn();
    readHostSettings(dir, { warn: third.warn });
    expect(third.warnings.some((w) => w.includes('keybindings 须为对象') && w.includes(file))).toBe(true);
  });
});

describe('Wave 3b R141：settings requestUserInput 布尔开关', () => {
  it('读侧接受 true/false，缺席为 undefined，非 boolean 忽略点名警告；写侧增量落盘保留未知键', () => {
    const dir = tmpDir('settings-rui-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ requestUserInput: true, otherKey: 'keep' }));
    const ok = captureWarn();
    const loaded = readHostSettings(dir, { warn: ok.warn });
    expect(loaded.settings.requestUserInput).toBe(true);
    expect(ok.warnings.some((w) => w.includes('requestUserInput'))).toBe(false);

    // 非 boolean 值忽略点名警告
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ requestUserInput: 'yes' }));
    const bad = captureWarn();
    const loadedBad = readHostSettings(dir, { warn: bad.warn });
    expect(loadedBad.settings.requestUserInput).toBeUndefined();
    expect(bad.warnings.some((w) => w.includes('requestUserInput'))).toBe(true);

    // 写侧增量落盘保留未知键
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ customKey: 99 }));
    expect(writeHostSettings(dir, { requestUserInput: false })).toBe('written');
    const disk = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(disk.requestUserInput).toBe(false);
    expect(disk.customKey).toBe(99);
  });
});

describe('屏幕模型 B10：settings fullscreenTranscript 布尔键（04 篇 L354 校验律）', () => {
  it('读侧接受 true/false，缺席为 undefined，非 boolean 忽略点名警告且不殃及其余键；写侧单键增量落盘保留未知键、坏文件拒写', () => {
    const dir = tmpDir('settings-ft-');
    // 1) true / false 均正常读入且不落未知键 warn
    writeFileSync(
      join(dir, SETTINGS_BASENAME),
      JSON.stringify({ fullscreenTranscript: true, sandboxMode: 'read-only' }),
    );
    const okTrue = captureWarn();
    const loadTrue = readHostSettings(dir, { warn: okTrue.warn });
    expect(loadTrue.healthy).toBe(true);
    expect(loadTrue.settings.fullscreenTranscript).toBe(true);
    expect(loadTrue.settings.sandboxMode).toBe('read-only');
    expect(okTrue.warnings).toEqual([]);

    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ fullscreenTranscript: false }));
    const okFalse = captureWarn();
    expect(readHostSettings(dir, { warn: okFalse.warn }).settings.fullscreenTranscript).toBe(false);
    expect(okFalse.warnings).toEqual([]);

    // 2) 非 boolean 忽略点名警告，好键照常生效
    for (const badVal of ['true', '1', 1, null, {}]) {
      writeFileSync(
        join(dir, SETTINGS_BASENAME),
        JSON.stringify({ fullscreenTranscript: badVal, sandboxMode: 'read-only' }),
      );
      const bad = captureWarn();
      const loadBad = readHostSettings(dir, { warn: bad.warn });
      expect(loadBad.healthy).toBe(true);
      expect(loadBad.settings.fullscreenTranscript).toBeUndefined();
      expect(loadBad.settings.sandboxMode).toBe('read-only');
      expect(bad.warnings.some((w) => w.includes('fullscreenTranscript'))).toBe(true);
    }

    // 3) 缺席为 undefined
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({}));
    expect(readHostSettings(dir).settings.fullscreenTranscript).toBeUndefined();

    // 4) 写侧单键增量合并保留未知键与已有键
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'dark', userNote: 'keep-me' }));
    expect(writeHostSettings(dir, { fullscreenTranscript: true })).toBe('written');
    const diskAfterTrue = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(diskAfterTrue).toEqual({ theme: 'dark', userNote: 'keep-me', fullscreenTranscript: true });
    // 写回 false 且写他键不动 fullscreenTranscript
    expect(writeHostSettings(dir, { fullscreenTranscript: false })).toBe('written');
    expect(writeHostSettings(dir, { sandboxMode: 'read-only' })).toBe('written');
    const diskAfterOther = JSON.parse(readFileSync(join(dir, SETTINGS_BASENAME), 'utf8')) as Record<string, unknown>;
    expect(diskAfterOther.fullscreenTranscript).toBe(false);
    expect(diskAfterOther.sandboxMode).toBe('read-only');
    expect(diskAfterOther.userNote).toBe('keep-me');

    // 5) 坏 JSON 拒写返回 rejected
    const badDir = tmpDir('settings-ft-bad-');
    writeFileSync(join(badDir, SETTINGS_BASENAME), '{bad json');
    expect(writeHostSettings(badDir, { fullscreenTranscript: true })).toBe('rejected');
  });
});

describe('宿主写盘 I/O 异常收敛律（2026-12-09 规范先行——07 篇 L322 行尾批注）：不抛包装 tryWriteHostSettings + errno 映射单源 settingsWriteFailureReason', () => {
  /**
   * 带 errno 码的错误件（消息携原始串——映射产物不得外泄）。码位经变量传递：系统 errno 非本仓
   * 错误码族，不得落 `code: 'E…'` 字面量形（contracts/errors.test 错误码字面量扫描器第三形会咬）。
   */
  const errnoError = (code: string, message: string = `E${code}: raw message must not leak`): Error =>
    Object.assign(new Error(message), { code });

  it('【映射单源全表锁——随迁自 tui-entry.test（旧名 tuiModeWriteFailureReason 退役）】settingsWriteFailureReason：errno 码映射用户面因（全表）——无 code / 非文件系统错误形落「读写异常」', () => {
    expect(settingsWriteFailureReason(errnoError('EACCES'))).toBe('权限不足');
    expect(settingsWriteFailureReason(errnoError('EPERM'))).toBe('权限不足');
    expect(settingsWriteFailureReason(errnoError('EISDIR'))).toBe('临时文件被占用');
    expect(settingsWriteFailureReason(errnoError('ENOSPC'))).toBe('磁盘空间不足');
    expect(settingsWriteFailureReason(errnoError('EROFS'))).toBe('文件系统只读');
    // 表外 errno 码：落通用因（不带原始码）
    expect(settingsWriteFailureReason(errnoError('ENOENT'))).toBe('读写异常');
    expect(settingsWriteFailureReason(errnoError('EMFILE'))).toBe('读写异常');
    // 无 code 的 Error / 非 Error 抛出值 / 非 Error 实例却带 code 的对象：均落通用因
    expect(settingsWriteFailureReason(new Error('boom'))).toBe('读写异常');
    expect(settingsWriteFailureReason('boom')).toBe('读写异常');
    expect(settingsWriteFailureReason({ code: 'EACCES' })).toBe('读写异常');
    expect(settingsWriteFailureReason(null)).toBe('读写异常');
    expect(settingsWriteFailureReason(undefined)).toBe('读写异常');
    // code 非串（数字形 errno / 对象形）：落通用因（不凭 String 碰巧命中表项）
    expect(settingsWriteFailureReason({ code: 13 })).toBe('读写异常');
    expect(settingsWriteFailureReason(Object.assign(new Error('numeric'), { code: 13 }))).toBe('读写异常');
    // 映射产物恒为单行短词（不含路径分隔符、换行与原始 errno 串）
    for (const reason of new Set(
      ['EACCES', 'EPERM', 'EISDIR', 'ENOSPC', 'EROFS', 'ENOENT'].map((c) => settingsWriteFailureReason(errnoError(c))),
    )) {
      expect(reason).not.toMatch(/[/\\\nE]/);
    }
  });

  it('writeHostSettings 契约不动：I/O 异常照抛（裸调形——包装面之外的正门语义零变化；TUI 写位一律经包装）', () => {
    const dir = tmpDir('settings-throw-raw-');
    mkdirSync(join(dir, `${SETTINGS_BASENAME}.tmp`)); // 占住原子替换 tmp 位 → writeFileSync 抛 EISDIR
    expect(() => writeHostSettings(dir, { theme: 'dark' })).toThrow(/EISDIR/);
  });

  it('透传两形零变化：写盘成功 = written（真落盘）；坏形期 = rejected（原契约 written | rejected 语义不变）', () => {
    const dir = tmpDir('settings-try-ok-');
    expect(tryWriteHostSettings(dir, { theme: 'dark' }, { warn: () => {} })).toBe('written');
    expect(readHostSettings(dir).settings.theme).toBe('dark');
    const badDir = tmpDir('settings-try-bad-');
    writeFileSync(join(badDir, SETTINGS_BASENAME), '{bad json');
    expect(tryWriteHostSettings(badDir, { theme: 'dark' }, { warn: () => {} })).toBe('rejected');
    expect(readFileSync(join(badDir, SETTINGS_BASENAME), 'utf8')).toBe('{bad json'); // 坏文件未被覆写
  });

  it('【变异锁——包装退化为裸调须红】占位目录形（EISDIR）：不抛、折 failed 携映射因——回执不带原始 errno 串与路径', () => {
    const dir = tmpDir('settings-try-eisdir-');
    writeFileSync(join(dir, SETTINGS_BASENAME), JSON.stringify({ theme: 'auto' }));
    mkdirSync(join(dir, `${SETTINGS_BASENAME}.tmp`)); // 占住原子替换 tmp 位 → writeFileSync 抛 EISDIR
    const sink = captureWarn();
    // 修前红（裸调形）：writeHostSettings 同步抛 EISDIR 逃逸到调用位
    const result = tryWriteHostSettings(dir, { theme: 'dark' }, { warn: sink.warn });
    expect(result).toEqual({ status: 'failed', reason: '临时文件被占用' });
    // 调用位零接触原始错：回执面只有映射因
    expect(JSON.stringify(result)).not.toContain(dir);
    expect(JSON.stringify(result)).not.toContain('EISDIR');
    expect(JSON.stringify(result)).not.toContain('settings.json.tmp');
    // 盘上值不翻（观测位律）
    expect(readHostSettings(dir).settings.theme).toBe('auto');
  });

  it('只读目录形（EACCES——win32 / root 护栏）：不抛、折 failed 携映射因', () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return;
    const dir = tmpDir('settings-try-eacces-');
    chmodSync(dir, 0o500);
    try {
      const result = tryWriteHostSettings(dir, { theme: 'dark' }, { warn: () => {} });
      expect(result).toEqual({ status: 'failed', reason: '权限不足' });
      expect(existsSync(join(dir, SETTINGS_BASENAME))).toBe(false); // 未落盘
    } finally {
      chmodSync(dir, 0o700);
    }
  });

  it('原始错经 options.warn 留痕（错误码 + 去路径后的消息——路径段折省略号，单行；留痕面同样零绝对路径；整句逐字锁）', () => {
    const dir = tmpDir('settings-try-trace-');
    mkdirSync(join(dir, `${SETTINGS_BASENAME}.tmp`));
    const sink = captureWarn();
    tryWriteHostSettings(dir, { theme: 'dark' }, { warn: sink.warn });
    expect(sink.warnings).toHaveLength(1);
    const trace = sink.warnings[0]!;
    // 留痕文本逐字锁（规范侧定句形：错误码不重出——Node 消息自带的 `EISDIR: ` 前缀已剥）
    expect(trace).toBe("settings.json 写入异常（EISDIR：illegal operation on a directory, open '…'）");
    expect(trace).not.toContain(dir); // 绝对路径不出留痕
    expect(trace).not.toContain(`${SETTINGS_BASENAME}.tmp`);
    expect(trace).not.toContain('\n'); // 单行
  });

  it('未传 options.warn：沿 writeHostSettings 既有缺省落 process.stderr.write（持屏期经抑制面落日志不上屏）——留痕面零绝对路径、整句逐字', () => {
    const dir = tmpDir('settings-try-default-warn-');
    mkdirSync(join(dir, `${SETTINGS_BASENAME}.tmp`));
    const stderrChunks: string[] = [];
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stderr.write);
    try {
      expect(tryWriteHostSettings(dir, { theme: 'dark' })).toEqual({ status: 'failed', reason: '临时文件被占用' });
    } finally {
      stderrSpy.mockRestore();
    }
    const joined = stderrChunks.join('');
    expect(joined).toBe("settings.json 写入异常（EISDIR：illegal operation on a directory, open '…'）\n");
    expect(joined).not.toContain(dir);
  });

  it('【逐字锁】settingsWriteFailureTrace 留痕文本四形：有码剥同码前缀 / 无码 / 非 Error 抛出值 / 有码而消息不带同码前缀', () => {
    expect(
      settingsWriteFailureTrace(
        errnoError('EISDIR', "EISDIR: illegal operation on a directory, open '/Users/someone/data/settings.json.tmp'"),
      ),
    ).toBe("settings.json 写入异常（EISDIR：illegal operation on a directory, open '…'）");
    expect(settingsWriteFailureTrace(new Error('boom'))).toBe('settings.json 写入异常（boom）');
    expect(settingsWriteFailureTrace('weird')).toBe('settings.json 写入异常（weird）');
    expect(settingsWriteFailureTrace(Object.assign(new Error('permission denied'), { code: 'EACCES' }))).toBe(
      'settings.json 写入异常（EACCES：permission denied）',
    );
  });

  it('留痕去路径三形：引号包裹路径段 / 裸 POSIX 绝对路径 / win32 盘符路径皆折省略号——非路径引号段原样保留', () => {
    expect(
      scrubPathsInMessage("EISDIR: illegal operation on a directory, open '/Users/someone/data/settings.json.tmp'"),
    ).toBe("EISDIR: illegal operation on a directory, open '…'");
    expect(scrubPathsInMessage('EACCES: permission denied, scandir /home/alice/.berry-agent')).toBe(
      'EACCES: permission denied, scandir …',
    );
    expect(scrubPathsInMessage("EPERM: operation not permitted, open 'C:\\Users\\bob\\data\\settings.json.tmp'")).toBe(
      "EPERM: operation not permitted, open '…'",
    );
    // 非路径引号段（错误码 / 系统调用名）原样保留——去路径不吞诊断信息
    expect(scrubPathsInMessage("ENOENT: no such file or directory, open 'EACCES'")).toBe(
      "ENOENT: no such file or directory, open 'EACCES'",
    );
  });
});
