// p4's API v1 for worker facets (`@earendil-works/p4/v1/worker`): the worker's process values (`WorkerRuntime`) and
// what keeps it alive (`WorkerBusy`), both served by the base, and the parts of Durable and pi-ai worker plugins build
// on (one instance per worker, the versions p4 ships: a plugin inlines neither). The built-in plugins' worker contracts
// (target-api.md §2): the things layer's (`thingHarness`, `thingTools`, `HeldThing`, `SessionObjects`, `HarnessPart`,
// ...) and the harness's (`HarnessPlugins`, `HarnessSettings`, `againWhen`, `chord`, `hold`, ...) and the environments
// plugin's machine kinds' environments and programs (`MachineEnvs`, `MachineProcesses`), with pi-env's client
// (`Connection`, `LocalExecutionEnv`, `RemoteExecutionEnv`, `openProcess`) and the daemons the base finds
// (`piEnvDaemons`) to make them; later items add theirs. Durable's
// harness, its store storage and registry, pi-ai's `createModels` and the image fitting are here for the harness
// plugin, which must share the worker's one Durable; its task tokens (`ToolTask`, ...) for an always-installed
// extension's hooks; its agent document (`AgentDoc`) for reading a conversation's agent in a commit; code mode
// (Durable's extension and pi-codemode's worker sandbox) for the harness, which installs it (its scripts' threads start
// from `WorkerRuntime.codemode`). `defineTool` is the things layer's: Durable's, typed `CodeModeTool` or `DirectTool`.

import { type ChordStore, defineRegistry, type Host } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { ImageProcessor } from "@earendil-works/pi-durable/tools";
import type { P4Principal } from "../../app.ts";
import type { SessionId } from "./ids.ts";
// `/v1` evaluates first: the plugin files this module re-exports import it and call its `plugin()` at their top level,
// so a module whose first import is this one finds `/v1` loaded.
import "./index.ts";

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
export {
	// For the subagents' part: a subagent's thinking level, clamped to its model.
	clampThinkingLevel,
	// For the harness: the session's models, composed from the providers its model-provider things give.
	createModels,
	// pi-ai's faux provider, for plugins' tests: a model provider that answers what the test scripts.
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxToolCall,
	// For the providers plugin's worker facet: a model provider's requests, their request code loaded on the first one.
	lazyStream,
	type Message,
	type Models,
	type ModelThinkingLevel,
	type Provider,
} from "@earendil-works/pi-ai";
export { CodemodeSandbox, type CodemodeSandboxBase, toCodemodeIdentifier } from "@earendil-works/pi-codemode";
export {
	type AfterToolsDecision,
	type Agent,
	type AgentChange,
	AgentDoc,
	AssistantEntry,
	CompactionTask,
	type Conversation,
	type ConversationHandle,
	type ConversationId,
	type ConversationRecord,
	type ConversationView,
	configure,
	createRegistry,
	defineDoc,
	defineExtension,
	defineSignal,
	defineTask,
	type EntryId,
	type EntryRecord,
	type Extension,
	GenerationTask,
	Harness,
	hook,
	hookTask,
	LiveDoc,
	type LiveState,
	type PromptSection,
	type Registry,
	ROOT_CONVERSATION_ID,
	type SettledSubmissionRecord,
	type Submission,
	type SubmissionId,
	SubmissionSettled,
	section,
	type TaskGraph,
	type TaskId,
	type TaskRuntime,
	type ToolExecutionApi,
	type ToolNamespace,
	ToolTask,
	type Tx,
	type Wake,
} from "@earendil-works/pi-durable";
// `namespacesOf`: the namespace of each tool an agent's extensions bring, what `api()` lists a tool under (the things
// plugin's lookup says which kinds have tools in the calling conversation).
export { CODEMODE_TOOL_NAME, createCodemodeExtension, namespacesOf } from "@earendil-works/pi-durable/codemode";
export type { ExecutionEnv } from "@earendil-works/pi-durable/env";
export { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
export { createFitImagesExtension, fitImages } from "@earendil-works/pi-durable/images/fit";
export { StoreStorage } from "@earendil-works/pi-durable/storage/store";
export { createCodingTools, type ImageProcessor, imageLimits } from "@earendil-works/pi-durable/tools";
// pi-env's client, for machine kinds' environments (This device through its daemon, remote machines: an SSH host's
// connection, a Radius machine's relayed channel as a `Transport`) and programs started there with plain pipes
// (`openProcess`); the daemons it starts are found by `piEnvDaemons` (exported below).
export {
	Connection,
	LocalExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
	type RemotePlatform,
	type SshConnectOptions,
	sshConnection,
	type Transport,
	type TransportEvents,
} from "@earendil-works/pi-env";
// pi-mcp's tool helpers, for the MCP servers' tools in code mode (the mcp plugin's part): a tool's name as pi names it,
// a server's one-line summary, a tool's input schema as a tool declares it, its result's schema, and its result as
// model content.
export {
	type CallToolResult,
	createMcpResultSchema,
	createMcpToolName,
	mcpServerSummary,
	normalizeMcpInputSchema,
	toMcpModelContent,
} from "@earendil-works/pi-mcp";
export {
	type MachineEnvironment,
	MachineEnvs,
	type MachineProcess,
	MachineProcesses,
	type MachineProcessOptions,
	type MachineProcessStarter,
} from "../../../plugins/environments/contract.worker.ts";
export { againWhen } from "../../../plugins/harness/again-when.ts";
export {
	type Deadline,
	HarnessPlugins,
	HarnessSettings,
	HeldThings,
	type Holding,
	type KnownSettings,
	type OpenHarness,
	type RunSettings,
	SessionHarness,
	SessionSettings,
	shownText,
	topLevel,
} from "../../../plugins/harness/contract.worker.ts";
// The mentions plugin's worker side (target §6): mention types' worker registry and its registration, what an
// expansion takes and answers, the expansion of a send's mentions, and thing kinds opting in.
export {
	type Availability,
	type Budget,
	type ExpandAt,
	type Expanded,
	Expansion,
	type MentionExpanderEntry,
	MentionExpanders,
	type MentionTypeWorker,
	mentionExpander,
	type ToolsAt,
} from "../../../plugins/mentions/contract.worker.ts";
export { type ThingMentionWorker, thingMention } from "../../../plugins/mentions/things-type.ts";
// The providers plugin's request code by kind: a model provider kind's requests on the worker (target §7, §19).
export { ModelProviderCode, type ModelProviderRequests } from "../../../plugins/providers/contract.worker.ts";
export { PlaceInput, placeOf } from "../../../plugins/sessions/place.ts";
export { StopsDoc, stopConversation } from "../../../plugins/sessions/stop.ts";
export {
	answered,
	type CodeModeTool,
	type DirectTool,
	defineTool,
	type ExactPart,
	type GivenAnswer,
	getThing,
	getThingWith,
	type HarnessEffects,
	type HarnessLocation,
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	type InterfaceHarness,
	InterfaceHarnessParts,
	type InterfaceHeld,
	inEffectAt,
	interfaceSlot,
	type KindPart,
	type KindTool,
	KindTools,
	type KindToolsDeclaration,
	type KindToolsEntry,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	noPlace,
	type SessionObjects,
	type ThingHarness,
	ThingHarnessParts,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
	workspaceTools,
} from "../../../plugins/things/contract.worker.ts";
export { type PiEnvDaemons, piEnvDaemons } from "../../daemons.ts";
export { admitBySessionAccess } from "./admit-by-session-access.ts";
export { chord, hold, withChordHost } from "./chord-scope.ts";
export { loadProvider } from "./providers.ts";

/** A session worker's process values, for plugins: what only the base has. */
export type WorkerRuntime = {
	/** The session's id. */
	readonly session: SessionId;
	readonly host: Host<P4Principal>;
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
	/** Whether the worker is ending (`end` was called): it starts nothing new, and its next session runs on a new one. */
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
