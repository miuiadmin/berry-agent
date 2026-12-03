/**
 * request-user-input — `core:request-user-input` 公开面（R141——03 篇 L120）。
 */
export type { NormalizeRequestUserInputResult, RequestUserInputFace, RequestUserInputToolOptions } from './types.js';
export {
  createRequestUserInputTool,
  formatAnswersForModel,
  normalizeRequestUserInputArgs,
  REQUEST_USER_INPUT_TIMEOUT_MS,
  REQUEST_USER_INPUT_TOOL_DESCRIPTION,
  REQUEST_USER_INPUT_TOOL_NAME,
} from './tool.js';
