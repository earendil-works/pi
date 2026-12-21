// Pi Roam's API v1 for worker facets (`@earendil-works/pi-roam/v1/worker`): the base's names for a session's worker and
// the packages it pins. One instance per worker, a plugin inlines none of them: the harness must share the worker's one
// Durable.

import { type ChordStore, defineRegistry, type Host } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { ImageProcessor } from "@earendil-works/pi-durable/tools";
import type { PiRoamPrincipal } from "../../app.ts";
// Load `/v1` before the things contracts below, including when a plugin imports only `/v1/worker`.
import "./index.ts";
import type { SessionId } from "./shared/ids.ts";

// Chord's `uuidv7`, `/v1`'s: it takes the place of pi-ai's (its root is re-exported whole below), so every `/v1*` entry
// gives the same function, one generator for the ids Pi Roam and its plugins mint (pi-ai and Durable keep their own).
export { uuidv7 } from "@earendil-works/chord";
// Chord's sync layer, for the backup plugin's worker facet: uploads from a store's outbox.
export {
	FileSyncStateStore,
	FlushScheduler,
	type PutBatchResult,
	type SessionSyncUploader,
	type SyncBody,
	type SyncFileSystem,
	type UploadResult,
	uploadSession,
} from "@earendil-works/chord/sync";
// Both roots name a JSON object type: pi-ai's (the same shape as Durable's).
export type { JsonObject } from "@earendil-works/pi-ai";
// Durable's and pi-ai's roots whole, tied to the versions Pi Roam pins.
export * from "@earendil-works/pi-ai";
// pi-ai's request code of each API a compatible endpoint speaks (and a built-in model provider's custom model on
// another API than its provider's), each loaded at its first request.
export { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
export { googleGenerativeAIApi } from "@earendil-works/pi-ai/api/google-generative-ai.lazy";
export { mistralConversationsApi } from "@earendil-works/pi-ai/api/mistral-conversations.lazy";
export { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
export { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
export { CodemodeSandbox, type CodemodeSandboxBase, toCodemodeIdentifier } from "@earendil-works/pi-codemode";
export * from "@earendil-works/pi-durable";
// `namespacesOf`: the namespace of each tool an agent's extensions bring, what `api()` lists a tool under (the
// harness's lookup says which kinds have tools in the calling conversation).
export { CODEMODE_TOOL_NAME, createCodemodeExtension, namespacesOf } from "@earendil-works/pi-durable/codemode";
export type { ExecutionEnv } from "@earendil-works/pi-durable/env";
export { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
export { createFitImagesExtension, fitImages } from "@earendil-works/pi-durable/images/fit";
export { StoreStorage } from "@earendil-works/pi-durable/storage/store";
export { createCodingTools, type ImageProcessor, imageLimits } from "@earendil-works/pi-durable/tools";
// pi-env's client, for machine kinds' environments (This device through its daemon, remote machines: an SSH host's
// connection, a Radius machine's relayed channel as a `Transport`) and programs started there with plain pipes
// (`openProcess`) and HTTP requests sent from there (`connectionFetch`: `pi-env http` on its connection), and where a
// machine's uploads go (`envPathsOn` for This device, `remoteUploadsDir` from a daemon's `hello`); the daemons it
// starts are found by `piEnvDaemons` (exported below).
export {
	Connection,
	type ConnectionFetch,
	connectionFetch,
	DaemonCommandsExecutionEnv,
	envPathsOn,
	LocalExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
	type RemoteInfo,
	type RemotePlatform,
	remoteUploadsDir,
	type SshConnectOptions,
	sshConnection,
	type Transport,
	type TransportEvents,
} from "@earendil-works/pi-env";
// pi-mcp's tool helpers, for the MCP servers' tools in code mode (the mcp plugin's part): a tool's name as pi names it,
// a server's one-line summary, a tool's input schema as a tool declares it, its result's schema, and its result as
// model content. Its client over a program's pipes, for the stdio servers of `mcp.json` files the worker starts where
// the agents work, with the errors a failed connect tells apart (all those the server's API has, so the mcp plugin's
// problems read the same on both sides); its client over HTTP, for the servers of `mcp.json` files named by URL (their
// requests through the machine's fetch, their tokens from the server, the error that asks for a sign-in); a server's
// namespace as pi names it, which a server's key starts with; and the check of an `mcpServers` entry.
export {
	type CallToolResult,
	createMcpResultSchema,
	createMcpToolName,
	isMcpServerOverride,
	McpAuthRequiredError,
	McpClient,
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	type McpPipe,
	McpSessionExpiredError,
	McpTimeoutError,
	mcpNamespace,
	mcpServerSummary,
	normalizeMcpInputSchema,
	PipeTransport,
	STATELESS_PROTOCOL_VERSION,
	StreamableHttpTransport,
	toMcpModelContent,
	validateMcpServerConfig,
} from "@earendil-works/pi-mcp";
export { type McpAuthProvider, McpOAuthAuthorizationRequiredError } from "@earendil-works/pi-mcp/oauth";
export { type PiEnvDaemons, piEnvDaemons } from "../../daemons.ts";
// Where Pi Roam's code is on this machine, as the server names it too: the docs plugin's prompt section reads it here.
export { PI_ROAM_CODE, type PiRoamCode } from "../../pi-roam-code.ts";
// The one placing of a typed folder by its machine's environment (the server's too: one mint), for a worker's make
// whose input takes a placed folder (session defaults' location, through the agents' environment there).
export { placedFolder } from "../../placed-folder.ts";
export { AskElevation, ElevationWhy } from "../../things/request-builtins.ts";
export { ThingRequest } from "../../things/request-thing-input.ts";
export { loadProvider } from "./shared/providers.ts";
export { admitBySessionAccess } from "./worker/admit-by-session-access.ts";
export { chord, hold, withChordHost } from "./worker/chord-scope.ts";
export {
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	withRequestInvocation,
} from "./worker/request-raise.ts";

/** A session worker's process values, for plugins: what only the base has. */
export type WorkerRuntime = {
	/** The session's id. */
	readonly session: SessionId;
	readonly host: Host<PiRoamPrincipal>;
	readonly store: ChordStore;
	/** The worker's private directory (its store lives in it). */
	readonly dir: string;
	/** How long the worker may idle before it stops itself (the runner's choice, from its start). */
	readonly idleMs: number;
	/**
	 * Fits images to a model's limits (Durable's pi-images processor on the worker's own thread: one library instance
	 * per burst of images, dropped a second after the last and collected then, so the worker's memory settles back):
	 * one per worker, for `read`, the harness's image fitting and the transcript's attachments.
	 */
	readonly images: ImageProcessor;
	/**
	 * Where code mode's scripts run: `worker`, the entry each script's worker thread starts from (the release's
	 * `codemode-worker.js`, bundled beside the worker's own; `undefined` from source: pi-codemode's own worker file).
	 */
	readonly codemode: { readonly worker: URL | undefined };
	/**
	 * Stops the worker: it tells the server it leaves, closes its host, then its store (which settles the queued
	 * commits), and exits (a clean exit once both closed).
	 */
	close(): void;
	/**
	 * Ends the worker for good (the session's work ended), whoever sees that first: from the call on it is `ending` (it
	 * takes no plugin reload or apply, and code that would start work reads the latch and starts none); the steps
	 * registered with `atEnd` run under the worker's own context, which no plugin reload or object's end cancels (what
	 * the end owes before the process goes: a store's join), and once each settled (a throw or a rejection reported) the
	 * worker stops as `close` does. A second call does nothing.
	 */
	end(): void;
	/**
	 * Registers `step` for the worker's end (see `end`); the returned function takes back exactly this registration (its
	 * owner closed what the step closes). A step registered once the worker is ending never runs: check `ending` first.
	 * Register before acquiring what the step closes and take it back only once that close settled, so an end in
	 * between always waits for it.
	 */
	atEnd(step: (context: Context) => Promise<void>): () => void;
	/** Whether the worker is ending (`end` was called): it starts nothing new; its next session runs on a new one. */
	readonly ending: boolean;
};

/** The worker's process values (`WorkerRuntime`), served by the base. */
export const WorkerRuntime = defineRegistry<never, WorkerRuntime>("pi.worker-runtime", { version: 1 });

/**
 * Work that keeps the worker alive besides holds, calls and jobs: each plugin contributes a count, fixed or a
 * watchable (the harness: 1 while a run is active). The runner's worker facet stops the worker once every count and
 * its host's activity stayed 0 for its idle time. The composed value is the sum.
 */
export const WorkerBusy = defineRegistry<number, number>("pi.worker-busy", { version: 1 });
