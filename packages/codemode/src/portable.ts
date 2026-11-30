/**
 * The sandboxes and their types, without the declaration renderer and the source parser. Nothing here imports
 * `node:*` modules, so this entry works in Cloudflare Workers, Durable Objects, and browsers: `InlineCodemodeSandbox` runs
 * the VM on the calling thread, `RemoteCodemodeSandbox` in another isolate.
 */

export { CODEMODE_RESERVED_NAMES, toCodemodeIdentifier } from "./identifier.ts";
export { DEFAULT_INTERRUPT_BUDGET } from "./limits.ts";
export type {
	CodemodeDeclaredGlobal,
	CodemodeDeclaredTool,
	CodemodeDuring,
	CodemodeRun,
	CodemodeRunOptions,
} from "./replay.ts";
export type {
	CodemodeDelivery,
	CodemodeDrivenRun,
	CodemodeHostCall,
	CodemodeRecordedCall,
	CodemodeSave,
	CodemodeSaved,
	CodemodeScope,
} from "./run.ts";
export type { CodemodeSandboxBase } from "./runtime/execution.ts";
export { InlineCodemodeSandbox } from "./runtime/inline.ts";
export {
	type CodemodeRemote,
	type CodemodeRemoteExchange,
	type CodemodeRemoteMessage,
	type CodemodeRemoteReply,
	type CodemodeRemoteRequest,
	type CodemodeStepReply,
	type CodemodeStepRequest,
	RemoteCodemodeSandbox,
	type RemoteCodemodeSandboxOptions,
} from "./runtime/remote.ts";
export { type CodemodeServeOptions, serveCodemodeRemote, serveCodemodeStep } from "./runtime/serve.ts";
export type {
	CodemodeCall,
	CodemodeCallStatus,
	CodemodeError,
	CodemodeErrorKind,
	CodemodeExecuteOptions,
	CodemodeJsonSchema,
	CodemodeModule,
	CodemodeOutcome,
	CodemodeOutputItem,
	CodemodeResult,
	CodemodeSandboxBaseOptions,
	CodemodeStoreWrites,
	CodemodeTool,
	CodemodeToolContext,
	InlineCodemodeSandboxOptions,
} from "./types.ts";
export { type CodemodeWasmModule, loadCodemodeWasm } from "./wasm.ts";
