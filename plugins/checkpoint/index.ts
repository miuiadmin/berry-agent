/**
 * checkpoint 模块公开面（05 §5.3 批 15d——工作区快照/回退件）。
 *
 * 消费面（批 19c-4 装载态入册兑现）：gate 监听器（core:checkpoint 件经
 * 插件钩子正门 ctx.on('tools_pre_execute') 挂 waterfall——装载期注册先于
 * per-session safety 行，序差无害注记见 core-plugins.ts 装配序注记）+
 * /rewind 命令（ctx.channels.registerCommand——发起会话 = 焦点会话；
 * adopt 切前台已落 2026-09-30 会话管理命令批批3——restore 回执同批
 * registerSession+focus 经 deps.adoptSession 注入，manifestLine 导出 =
 * 无参选择器条目行渲染单源）。codes.js 的 import 副作用 = 错误码
 * 注册纪律（import 发生才注册）。
 */
import './codes.js';

export {
  CHECKPOINT_BASE_CACHE_CAP,
  CHECKPOINT_RACE_WINDOW_MS,
  CHECKPOINT_RETENTION_PER_WORKSPACE,
  CHECKPOINT_TRUSTED_LINUX_FS_TYPES,
  CHECKPOINT_TRUSTED_MAC_FS_NAMES,
  CHECKPOINT_WALK_FILE_CAP,
  type CheckpointFileEntry,
  type CheckpointManifest,
  type CheckpointTrigger,
  type GateInputWithSession,
  type RewindForkFace,
  type SessionContextFace,
} from './types.js';

export { ENTRY_STAMP_RE, encodeStamp, parseStamp, type ParsedStamp } from './stamp.js';

export { createVolumeJudge, parseMountTable, type VolumeJudge, type VolumeJudgeDeps } from './volume.js';

export { readWorkspaceFile, walkWorkspaceFiles, type WalkedFile } from './walk.js';

export { contentHash, openCheckpointStore, type CheckpointStore, type CheckpointStoreIo } from './store.js';

export { createCapture, type CaptureFn, type CaptureOptions } from './capture.js';

export { createCheckpointGate, type CheckpointGateDeps, type CheckpointGateListener } from './gate.js';

export {
  previewRewind,
  restoreRewind,
  type RewindPreviewResult,
  type RewindRestoreDeps,
  type RewindRestoreReceipt,
} from './restore.js';

export { REWIND_SUBVERBS, REWIND_USAGE, manifestLine, runRewindCommand, type RewindCommandDeps } from './command.js';
