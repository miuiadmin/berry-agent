import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPAWN_SYNC_CAP } from './spawn-sync-cap.mjs';

/**
 * 词汇门禁 spawn 自测（07 篇 §7.4 续件 4 + #10——「不进门禁的守护炮静默
 * 过期」教训：扫描逻辑静默退化先在测试面红）。
 *
 * 两形红绿证（与门禁同一进程形态，不绕闸）：
 * - 净树：真仓跑 exit 0；
 * - 已知违规夹具：临时根造 src/ + README、经 CHECK_VOCAB_ROOT env 根缝注入
 *   子进程——每腿独立夹具根防互染，exit 1 + stderr 点名违规。
 * - 豁免对照腿：外部真值（.app 路径串 / CDP 协议名 / AppState 前端惯例词）
 *   与豁免形（-pi perl 旗标 / 谱系闸机制自产词）单独成夹具必须绿——
 *   豁免逻辑自身有锁，防静默失效变误报闸。
 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECK_SCRIPT = join(REPO_ROOT, 'tools/check-vocab.mjs');
/** 夹具总根（各腿独立子目录；收口统一清） */
const FIXTURE_ROOT = mkdtempSync(join(tmpdir(), 'check-vocab-test-'));

afterAll(() => rmSync(FIXTURE_ROOT, { recursive: true, force: true }));

/**
 * 子进程跑检查器。
 * @param {string} [fixture] 夹具根（给定时注入 CHECK_VOCAB_ROOT 缝；缺省真仓）
 * @returns {{ status: number, out: string }} 退出码 + 合并输出
 */
function runCheck(fixture) {
  const r = spawnSync(process.execPath, [CHECK_SCRIPT], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...(fixture ? { CHECK_VOCAB_ROOT: fixture } : {}) },
    encoding: 'utf8',
    ...SPAWN_SYNC_CAP,
  });
  return { status: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/**
 * 造夹具根：files 形如 { 'src/webui/index.ts': "const app = 1;" }。
 * @param {string} name 夹具名（独立子目录）
 * @param {Record<string, string>} files 相对路径 → 文件内容
 * @returns {string} 夹具根绝对路径
 */
function fixture(name, files) {
  const root = join(FIXTURE_ROOT, name);
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

describe('check-vocab 守护炮自测（spawn 全闸形态）', () => {
  it('净树恒绿（真仓 exit 0 + 计数行）', () => {
    const { status, out } = runCheck();
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  it('app 标识符位 → 红（const app 独立词）', () => {
    const root = fixture('app-ident', {
      'src/webui/index.ts': 'export const app = 1;\n',
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('「app」');
  });

  it('enablePlugin 复合形 → 红（生命周期语境弃用词）', () => {
    const root = fixture('lifecycle', {
      'src/plugins/api.ts': 'export function enablePlugin(id: string) { return id; }\n',
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('enablePlugin');
  });

  it('中文违形复合 → 红（应用中心）', () => {
    const root = fixture('zh-violation', {
      'src/webui/index.ts': '// 应用中心入口\nexport const x = 1;\n',
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('应用中心');
  });

  it('谱系词公开文档面 → 红（对标叙事）', () => {
    const root = fixture('lineage', {
      'README.md': '# demo\n\n对标某知名项目。\n',
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('对标');
  });

  it('.app 路径字符串豁免 → 夹具绿（macOS Chrome 真值）', () => {
    const root = fixture('app-path', {
      'plugins/browser/discover.ts':
        "export const p = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';\n",
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  it('CDP 协议名字符串豁免 → 夹具绿（Page.enable）', () => {
    const root = fixture('cdp-protocol', {
      'plugins/browser/page.ts':
        "export async function f(send: (m: string) => Promise<void>) { await send('Page.enable'); }\n",
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  it('AppState 前端惯例词豁免 → 夹具绿（React 生态应用状态）', () => {
    const root = fixture('app-state', {
      'src/webui/client/frames.ts': 'export interface AppState { n: number; }\n',
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  it('perl -pi 旗标豁免 → 夹具绿（排查指引真值）', () => {
    const root = fixture('perl-pi', {
      'docs/development.md': '# 开发\n\n排查用 `perl -pi -e` 替换。\n',
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  it('谱系闸机制自产词豁免 → 夹具绿（Job 归属执法词）', () => {
    const root = fixture('lineage-gate', {
      'docs/plugin-development.md': '# 插件\n\n登记恒携归属（谱系闸执法）。\n',
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  // —— 查四文档腿红绿锁（2026-10-01 补翻批扩射程——修前红形：旧炮对用户面
  //    文档的禁替词全量漏报，扩射程后夹具即红）———

  it('查四文档腿：usage.md 用户面禁替词 → 红（缺省）', () => {
    const root = fixture('doc-userface-red', {
      'docs/usage.md': '# 使用指南\n\n端口缺省 7860。\n',
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('「缺省」');
  });

  it('查四文档腿：工程域文档不在射程 → 夹具绿（development.md 应答）', () => {
    const root = fixture('doc-userface-scope', {
      'docs/development.md': '# 开发\n\nSDK 应答帧说明（工程域文档）。\n',
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  it('查四文档腿：链接锚段豁免 → 夹具绿（锚随目标标题走）', () => {
    const root = fixture('doc-userface-anchor', {
      'docs/usage.md': '# 使用指南\n\n见 [面板说明](./x.md#tui-副屏)。\n',
    });
    const { status } = runCheck(root);
    expect(status).toBe(0);
  });

  // —— 查四产码腿扩面锁（2026-10-01 wf_db273e73 扫描处置——修前红形：旧炮
  //    只收根 src/，SDK 错误消息串整面漏报；复合形补词同批）———

  it('查四产码腿：packages/*/src 禁替词串 → 红（SDK 消费者可见面入射程）', () => {
    const root = fixture('sdk-userface-red', {
      'packages/berry-agent-sdk/src/http.ts': "export const msg = '帧应答异常';\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('「应答」');
  });

  it('查四产码腿：复合形补词「装配面」 → 红（低歧义复合形滚动补词表）', () => {
    const root = fixture('userface-compound', {
      'src/host/wiring.ts': "export const msg = '装配面缺席——无法启动';\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('「装配面」');
  });

  it('查四产码腿：裸词入表「在飞/活体/词法违例」 → 红（纯黑话无对照态直咬——wf_70e9b7b8 裸词入表谱）', () => {
    const root = fixture('userface-bare', {
      'src/host/wiring.ts':
        "export const a = '在飞请求达上限';\nexport const b = '活体哈希不符';\nexport const c = '键词法违例';\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(1);
    expect(out).toContain('「在飞」');
    expect(out).toContain('「活体」');
    expect(out).toContain('「词法违例」');
  });

  it('查四产码腿：新模块 codes.ts 注册表 → 绿（19→23 文件豁免台账随批补——出生晚于枚举不入红）', () => {
    const root = fixture('userface-registry-exempt', {
      'plugins/issue/codes.ts': "export const CODES = { X: { description: '同键在飞互斥撞锁' } };\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // —— 查四批准词锁（07 §4.1 ZCode TUI 对标批 B3 批 2——查四是禁替黑名单无
  //    正词册，规范新造的用户面词以此腿登记：后续滚动补词若撞车此处先红）———

  it('查四批准词锁：B3 定形注词族「调用台账/调工具」+ 状态词串面 → 绿（规范新造词不咬）', () => {
    const root = fixture('userface-approved-b3', {
      'src/channels/service.ts':
        "export const a = '会话调用台账（模型调用明细·最近 50 条）';\nexport const b = '当前界面不支持调用台账';\n",
      'src/channels/tui/panels/calls-viewer.ts':
        "export const words = { stop: '完成', toolUse: '调工具', length: '截断', error: '失败', aborted: '中止' };\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // 挖掘 31 轮 [1] 审批决策落史行词条——三档新用户面词随批入批准词面（07
  // §4.1 词条测试面明列义务；词面真源 transcript.ts approvalDecisionLine）
  it('查四批准词锁：审批决策三档词「已批准/已总是批准/已拒绝」→ 绿（[1] 新用户面词入册）', () => {
    const root = fixture('userface-approved-approval-decision', {
      'src/channels/tui/backend/transcript.ts': "export const words = ['✓ 已批准', '✓ 已总是批准', '✗ 已拒绝'];\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // 挖掘 36 轮 [2] 问答落史行词条——两新用户面词随批入批准词面（词面真源
  // transcript.ts askDecisionLine；「（空）」= input 空输入占位——提案原文
  // 「已应答」撞查四禁词「应答」改「已回复」的执法对锁）
  it('查四批准词锁：问答落史行两词「已回复/（空）」→ 绿（[2] 新用户面词入册；零「应答」禁词）', () => {
    const root = fixture('userface-approved-ask-decision', {
      'src/channels/tui/backend/transcript.ts': "export const words = ['↳ 已回复', '↳ 已取消', '（空）'];\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // 挖掘 37 轮件 5——webui 复制径词条：SPA 三态词（词面真源 App.tsx
  // copyLastResponse；「已复制最近一条回复/还没有可复制的回复——发一条
  // 消息后再试」核路由同词族、「复制失败——可试 /export 导出」= 新造诚实
  // 失败指路词——writeText 与 execCommand 两败后的兜底腿）
  it('查四批准词锁：webui 复制径三词「已复制最近一条回复/还没有可复制的回复——发一条消息后再试/复制失败——可试 /export 导出」→ 绿（件 5 新用户面词入册）', () => {
    const root = fixture('userface-approved-webui-copy', {
      'src/webui/client/App.tsx':
        "export const words = ['已复制最近一条回复', '还没有可复制的回复——发一条消息后再试', '复制失败——可试 /export 导出'];\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // 挖掘 44 轮件 A——/usage 按模型分段词条：分段头「按模型」+ 残行呈现词
  // 「未标识」（词面真源 usage-viewer.ts buildUsageLines；输入/输出/合计系
  // 既有面板词复用不另锁）
  it('查四批准词锁：/usage 按模型分段两词「按模型/未标识」→ 绿（件 A 新用户面词入册）', () => {
    const root = fixture('userface-approved-usage-by-model', {
      'src/channels/tui/panels/usage-viewer.ts': "export const words = ['按模型', '未标识'];\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });

  // 2026-12-09 上下文压缩进度呈现律批（界面侧）——态⑤ 详情词「生成摘要」、完成行
  // 正词「上下文已压缩」与批 D·③ 未知态词「用量未知」三新用户面词随批入批准词面
  // （词面真源 task-status-line.ts / tui-backend.ts / usage-viewer.ts）
  it('查四批准词锁：压缩进度三词「生成摘要/上下文已压缩/用量未知」→ 绿（本批新用户面词入册）', () => {
    const root = fixture('userface-approved-compaction-progress', {
      'src/channels/tui/status/task-status-line.ts': "export const words = ['生成摘要'];\n",
      'src/channels/tui/backend/tui-backend.ts': "export const words = ['上下文已压缩', '上下文 用量未知 / 200K'];\n",
      'src/channels/tui/panels/usage-viewer.ts': "export const words = ['用量未知'];\n",
    });
    const { status, out } = runCheck(root);
    expect(status).toBe(0);
    expect(out).toContain('check-vocab 绿');
  });
});
