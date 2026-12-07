/**
 * L3 safety — 权限预设打包（04 §9 定形块⑥·RP5——纯数据半边，2026-09-11
 * 审批分档批 ap-3；2026-12-07 全自动审批策略值批预设翻档——04 §9 L354 本日批注）。
 *
 * 预设 = sandbox 档 × 审批 policy × 策略表建议集的**打包缺省**，三档定名：
 * - `conservative`：read-only + ask + 空建议集（不动——read-only 下围禁面写与
 *   执行由 fence 全拒，策略值只辖宿主侧工具）；
 * - `balanced`：workspace-write + **on-request** + 空建议集——**缺省档**（policy 由
 *   `ask` 翻 `on-request`——与代码常量缺省 DEFAULT_APPROVAL_POLICY 同值）；
 * - `open`：workspace-write + **on-request** + 建议集 = 工作区根 fs 写前缀两件 +
 *   git 本地只读词干五件（04 §8 GIT_METADATA_COMMANDS 闭集取本地只读子集
 *   ——**pull/fetch 网络族不入集**：§13「此类词干不经 allowlist 放行」
 *   不因预设翻转，git push 恒走危险闸〔冷读闸 M5 定形；2026-09-14 呈拍
 *   落定批 push 移出闭集并由 04 §8 腿三在 bash 面恒截获〕）。
 *
 * 展开式非引用式（不留预设名第二真相源）：本件只产**展开值**——两旋钮
 * （sandboxMode/approvalPolicy）与 allow 草案清单；草案经写侧唯一正门
 * `appendToolPolicyEntry` 落盘（host 消费腿），机器条目无 reason/effect/
 * expiresAt（与审批服务 suggestedEntry 同形——ToolPolicyDraft 两字段）。
 * 无静默审批不破：policy 闭集四值（ask／on-request／auto-approve／never——04 §9
 * L317 本日批注 ①），**三预设仍不含 `auto-approve`**（`auto-approve` 只经 R03 确认闸
 * 配对或用户显式选定到达）；预设打包的 `on-request` 是「沙箱内免问」的策略侧免问
 * （危险命令识别命中照问——Auto 的拦截），非替用户裁决的放行。上 R190 对端注「三预设
 * 的 policy 打包维持 `ask`」「balanced 缺省句本批不动」自此翻档（主人一句话裁决——
 * 04 §9 L354 本日批注；与 Codex Default 预设的有意分歧退役）。
 */

import { DEFAULT_APPROVAL_POLICY } from './approval.js';
import type { ToolPolicyDraft } from './types.js';
import type { ApprovalPolicyMode, SandboxMode } from './types.js';

/** 预设名闭集（三档——04 §9 ⑥定名；CLI --preset 值域同源本表） */
export const APPROVAL_PRESET_NAMES = ['conservative', 'balanced', 'open'] as const;
export type ApprovalPresetName = (typeof APPROVAL_PRESET_NAMES)[number];

/** 预设展开形（两旋钮 + 描述——建议集独立函数产，见 presetSuggestedEntries） */
export interface ApprovalPreset {
  readonly name: ApprovalPresetName;
  readonly sandboxMode: SandboxMode;
  readonly approvalPolicy: ApprovalPolicyMode;
  /** 人面呈现用中文描述（/approval 回执与 --preset 帮助面） */
  readonly description: string;
}

/**
 * 三档打包表（静态单源）。balanced = workspace-write + on-request（缺省档——policy
 * 取 DEFAULT_APPROVAL_POLICY 单源常量）；conservative 只收紧沙箱档（policy 仍 ask——
 * read-only 下围禁面由 fence 全拒，策略值只辖宿主侧工具；也是比旧姿态更严的一档）。
 * 三预设均不含 `auto-approve`。描述句按事实（04 §9 L354 本日批注——conservative
 * 「文件写/执行全走审批」失实勘正：read-only 下由 fence 全拒、零审批）。
 */
export const APPROVAL_PRESETS: readonly ApprovalPreset[] = [
  {
    name: 'conservative',
    sandboxMode: 'read-only',
    approvalPolicy: 'ask',
    description: '只读沙箱——文件写入与命令执行一律拦截（最严格）',
  },
  {
    name: 'balanced',
    sandboxMode: 'workspace-write',
    approvalPolicy: DEFAULT_APPROVAL_POLICY,
    description: '工作区可写 + 工作区内自动执行（默认）',
  },
  {
    name: 'open',
    sandboxMode: 'workspace-write',
    approvalPolicy: DEFAULT_APPROVAL_POLICY,
    description: '工作区可写 + 工作区内自动执行 + git 本地只读命令免问建议集',
  },
];

/** 取预设（未知名返 undefined——调用方自定错误面，本件不抛） */
export function approvalPresetOf(name: string): ApprovalPreset | undefined {
  return APPROVAL_PRESETS.find((preset) => preset.name === name);
}

/**
 * open 档 bash 建议词干五件（04 §8 GIT_METADATA_COMMANDS 本地只读子集——
 * 网络族 push/pull/fetch 恒不入集，见文件头注；push 已由 2026-09-14 呈拍
 * 落定批移出 GIT_METADATA_COMMANDS——腿三恒截获，不入集的表述对 push 升格
 * 为「闭集外+截获」双层）。
 */
const OPEN_GIT_STEMS: readonly string[] = ['git status', 'git log', 'git diff', 'git show', 'git branch'];

/**
 * 预设建议集展开（写盘腿专用——CLI 逐次形不产条目，04 §9 ⑥ ap-3 定形补充）：
 * - conservative/balanced：空清单（建议集为空零写入——切档不清不删既有条目）；
 * - open：fs 两件（write/edit × 工作区根前缀）+ bash 五词干，共七条 allow 草案。
 * pattern = 工作区根 canonical 绝对路径（fs 前缀语义）或命令词干（bash 语义）
 * ——与审批服务 suggestedEntry 同源同形（ToolPolicyDraft 两字段），机器条目
 * 无 reason/effect/expiresAt。
 */
export function presetSuggestedEntries(preset: ApprovalPresetName, workspaceRoot: string): readonly ToolPolicyDraft[] {
  if (preset !== 'open') return [];
  const root = workspaceRoot.length > 0 ? workspaceRoot : '.';
  return [
    { tool: 'write', pattern: root },
    { tool: 'edit', pattern: root },
    ...OPEN_GIT_STEMS.map((stem) => ({ tool: 'bash', pattern: stem })),
  ];
}
