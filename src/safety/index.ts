/**
 * L3 safety 公开面（02 篇席 8：审批对 + 沙箱三档 + carve-out + 可写根推导 +
 * 权限预设 + 升权编舞）。
 *
 * 消费方：tools/fs 的 fence（createRootsProvider 数据源）、exec 的 bash 工具
 * 件（confine + 升权）、host 装配根（installSafetyGate + createApprovalService
 * + 持久/策略表接线——审批分档批起载体名 tool-policy.json）。权限预设（presets
 * 纯数据件 + host 人面/装配消费腿）2026-09-11 审批分档批 ap-3 落码。
 *
 * 引入 './codes.js' 触发 SANDBOX_ 三码注册（注册纪律：import 发生才注册——
 * 与 tools/llm/session 的 codes.ts 同款）。
 */
import './codes.js';

export * from './types.js';
export * from './roots.js';
export * from './sensitive.js';
export * from './tool-policy.js';
export * from './presets.js';
export * from './approval.js';
export * from './sandbox.js';
export * from './seatbelt.js';
export * from './bwrap.js';
export * from './gate.js';
export * from './danger.js';
// shell 词法基元与腿一 / 腿三判定纯函数（2026-12-05 YOLO 线 Stage 2 词法层批——
// 自 exec 件 git-guard 下沉；exec 件与守门 (3′) 序位同自此公开面回引）
export * from './shell-lexicon.js';
export * from './git-guard.js';
// 危险命令识别 v1 闭集（04 §9 L350 本日批注 ②——守门 (5′) 判据四 / (3″) 的纯函数判；
// 成员词汇与人面词映射自 contracts 取表）
export * from './dangerous-command.js';
// 工具腿必拒不问位（04 §9 L350 本日批注 ④——守门评估序 (3′) 与工具腿同源复判的判定
// 与报文单源；2026-12-05 YOLO 线 Stage 2b-①）
export * from './tool-leg-denial.js';
