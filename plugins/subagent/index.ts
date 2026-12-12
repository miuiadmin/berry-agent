/**
 * subagent 件公开面（04 §10——ctx.jobs 注册表 + SubagentProvider 委派机器）。
 *
 * 消费方：host 装配根（in-process 真工厂接线 + provideJobsService）、
 * issue 同表消费件（registerKind 'issue'）、组合根（通知面与结算钩子桥接）。
 * in-process 真工厂本体在 host/subagent-factory.ts
 * （19c-1 装配接线兑现）——本件提供机器与 late-binding 接缝。
 * 程序化注册面（registerProgrammatic——03 §2.2 第十二动词受局面，D 批
 * D-2）：注册表机器与执法序在本件，ctx 动词包装在 host/plugin-context。
 */
import './codes.js';

export {
  JOB_END_DRAIN_TIMEOUT_MS,
  JOB_RETENTION_CAP,
  JOB_START_DRAIN_TIMEOUT_MS,
  createJobRegistry,
} from './registry.js';
export type {
  JobEndRecordOptions,
  JobHandle,
  JobLedgerAdapter,
  JobLedgerDrainResult,
  JobRegistry,
  JobRegistryOptions,
  JobSettledEmitter,
  JobsPluginFace,
} from './registry.js';

export { foldJobLedger, reconcileJobLedger } from './ledger.js';
export type {
  FoldedJobLedger,
  FoldedJobLedgerEntry,
  ReconcileJobLedgerInput,
  ReconcileJobLedgerOutcome,
  ReconcileLogFace,
} from './ledger.js';

export {
  AGENT_TOOL_NAME,
  DEFAULT_SUBAGENT_PROVIDER,
  EXCLUDED_FROM_DERIVED_SURFACE,
  IN_PROCESS_CAPABILITIES,
} from './types.js';
export type {
  DelegationInput,
  DelegationOutcome,
  DelegationSettlement,
  ResolvedRequest,
  SubagentMachineAccount,
  SubagentNotifyFace,
} from './types.js';
export type { SubagentDef } from '../../src/contracts/index.js';

export { deriveToolSurface, findPrecheckGaps, intersectToolWhitelist } from './surface.js';

export {
  OUTPUT_PREVIEW_MAX,
  parseSettledNotificationEvidence,
  rebuildSettledContent,
  subagentSettledContent,
} from './notify.js';
export type { ParsedSettledNotification } from './notify.js';

export {
  createSubagentService,
  DEFAULT_SUBAGENT_FANOUT_LIMIT,
  ENV_MAX_CONCURRENT_SUBAGENTS,
  resolveSubagentFanoutLimit,
} from './service.js';
export type { ProgrammaticProviderEntry, SubagentService, SubagentServiceOptions } from './service.js';

export { createAgentTool, createDeclarativeAgentTool } from './tool.js';
export type { DelegationToolDeps } from './tool.js';

export { defBoundProvider, materializeDeclarativeSubagents } from './declarative.js';
export type { MaterializeOptions, MaterializedSubagents } from './declarative.js';

export { JOBS_SERVICE_NAME, provideJobsService } from './provide.js';
