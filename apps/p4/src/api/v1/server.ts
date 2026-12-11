// p4's API v1 for server facets (`@earendil-works/p4/v1/server`): Chord's HTTP surface, the registries the base
// serves, what a runner needs (the worker's control messages, Chord's process locks), the contract the route to session
// workers holds (`SessionAccess`), the token helpers sign-ins use, and `/v1`'s `checkValue` again and `isJsonValue`
// (a plugin's own trust boundary).
// The built-in plugins' server contracts (target-api.md §2): the things layer's (`thingServer`, `workspaceServer` and
// their hooks' types, the things a workspace kind is made with and its requirements among them, `Things`, `People`,
// `SecretRecords`, `OneThing`, `makeThing`, `callerOf`, `callerOfPrincipal`, `givesTo`,
// `abortWhenLost`, the owner check `OwnerAccess` and `admitOwner`), the environments plugin's machine rule
// (`machineTick`, `machineAvailable`, `machineDenial`, `checkMachine`), its machine kinds' connectors (`MachineHosts`)
// and the keeper of their connections (`MachineConnections`, `reachMachine`, `machineGone`, `reconnectMachine`,
// `machineStatus`) with a machine's home folder (`machineHome`) and its kept terminals (`keptTerminals`), and the
// sessions plugin's `SessionStart`; later items add theirs.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
	type Address,
	type ChordStore,
	defineRegistry,
	type FollowAttach,
	type Host,
	type Link,
	type LoadReport,
	type ReloadReport,
	type RouteHandle,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { HttpRequest, ListenAddress } from "@earendil-works/chord/http";
import type { JsonValue } from "@earendil-works/chord/json";
import type { PluginScript, RolloutHost, RolloutResult } from "@earendil-works/chord/plugins";
import type {
	ApplyRecord,
	BaseComparison,
	HostFailures,
	PluginMarks,
	PluginRow,
	ProblemRow,
} from "../../../plugins/control/contract.ts";
import type { P4Principal } from "../../app.ts";
import type { FolderPath, SessionId, SignInId } from "./ids.ts";
import type { Session } from "./index.ts";
// `/v1` evaluates first: the plugin files this module re-exports import it and call its `plugin()` at their top level,
// so a module whose first import is this one finds `/v1` loaded.
import "./index.ts";

export * from "@earendil-works/chord/http";
// Whether a value is strict JSON (finite numbers, plain objects and arrays, no cycles): stored by a JSON column as is.
export { isJsonValue } from "@earendil-works/chord/json";
export type { PluginScript, RolloutHost, RolloutResult, RolloutStep } from "@earendil-works/chord/plugins";
// SQLite opened for a store file of this machine: the backup's restore writes a new Pi's stores before it starts.
export { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
// Chord's sync layer, for the backup plugin's server facet: targets, the relay, the upload of the server's own store,
// and the restore.
export {
	FileSyncStateStore,
	FileSystemSyncRemote,
	FlushScheduler,
	type JsonObject,
	LOG_START,
	type PutBatchResult,
	pullSession,
	type RemoteListing,
	type SessionSyncStore,
	type SessionSyncUploader,
	SYNC_PROTOCOL,
	type SyncBody,
	type SyncFileSystem,
	type UploadResult,
	uploadSession,
} from "@earendil-works/chord/sync";
export {
	/**
	 * Takes the lock of a name (a session's), owned by the kernel for the holder's life; waits while another holds it.
	 */
	processLock,
} from "@earendil-works/chord/workers/child";
// pi-ai's models and its built-in providers, for the providers plugin's server facet: a model provider's request auth
// (`createModels` over its own credential, `ModelsError` naming a failure by its code) and the providers its built-in
// kinds sign in with, each loaded at its first use (`loadProvider`: the server holds only the providers in use).
export { createModels, ModelsError } from "@earendil-works/pi-ai";
// pi-ai's names of the server's variables holding a provider's API key (`findEnvKeys`), for the login import's
// server facet.
export { findEnvKeys } from "@earendil-works/pi-ai/compat";
// Durable's environments, for server code that works with a machine's files (a machine's host, the backup's folder
// target and its data directory).
export { type ExecutionEnv, FileError, type Result } from "@earendil-works/pi-durable/env";
export { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
// pi-env's client, for machine kinds' connections (This device through its daemon, remote machines: an SSH host's
// connection and its host-key trust, a Radius machine's relayed channel as a `Transport`), programs started there
// with plain pipes (`openProcess`) and their kept terminals (`keptTerminals`, below); the daemons it starts are found by
// `piEnvDaemons` (exported below).
export {
	type AttachTerminalOptions,
	acceptHostKey,
	attachTerminal,
	Connection,
	closeTerminal,
	forgetHostKey,
	type KeptTerminal,
	LocalExecutionEnv,
	listTerminals,
	openProcess,
	openTerminal,
	RemoteExecutionEnv,
	type RemotePlatform,
	type RemoteTerminal,
	type SshConnectOptions,
	type SshTarget,
	scanHostKey,
	sshArguments,
	sshConnection,
	type TerminalForeground,
	type TerminalOptions,
	type Transport,
	type TransportEvents,
} from "@earendil-works/pi-env";
// pi-mcp's client, for the MCP servers Pi's server connects to (the mcp plugin): over HTTP or as a program on This
// device, with the errors a failed connect tells apart and the revision whose tool changes need a subscription.
export {
	McpAuthRequiredError,
	McpClient,
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpSessionExpiredError,
	McpTimeoutError,
	type McpTransport,
	STATELESS_PROTOCOL_VERSION,
	StdioTransport,
	StreamableHttpTransport,
} from "@earendil-works/pi-mcp";
// pi-mcp's OAuth, for the MCP servers that sign in (the mcp plugin): the sign-in's two halves with the loopback address
// the browser returns to, a server's challenge, the errors a sign-in tells apart, and the auth provider a connection
// sends and refreshes the stored tokens with.
export {
	completeMcpSignIn,
	createMcpAuthProvider,
	listenForLoopbackSignIn,
	type McpAuthProvider,
	type McpClientMetadataDocuments,
	McpOAuthAuthorizationRequiredError,
	type McpOAuthServerStore,
	type McpOAuthState,
	McpSignInCancelledError,
	type OAuthChallenge,
	OAuthError,
	parseWwwAuthenticate,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/pi-mcp/oauth";
// `ws`'s WebSocket client, for server code whose refused upgrade must say why (Node's own WebSocket hides the response's
// status): a Radius machine's channel.
export { WebSocket } from "ws";
// The machine rule, the machine kinds' connectors, and the keeper of their connections, for server code that works with
// a machine's files (the backup's folder target, Files) and for machine kinds (`machineGone`, `reconnectMachine`,
// `machineStatus`).
export {
	checkMachine,
	type KeptTerminals,
	type MachineAnswer,
	type MachineConnection,
	MachineConnections,
	type MachineConnector,
	type MachineDenial,
	type MachineHost,
	MachineHosts,
	type MachineKeep,
	type MachinePlatform,
	machineAnswer,
	machineAvailable,
	machineDenial,
	machineGone,
	machineHome,
	machineStatus,
	machineTick,
	reachMachine,
	reconnectMachine,
} from "../../../plugins/environments/contract.server.ts";
// A machine's kept terminals over its pi-env connection, for machine kinds' connectors (`MachineHost.terminals`).
export { keptTerminals } from "../../../plugins/environments/kept-terminals.ts";
// The declarations of personal preferences (target §16).
// The mcp plugin's sign-in sources: a sign-in Pi already has, which an MCP server of its plugin's reaches its fixed
// address with (the Radius plugin's, for Radius's MCP server).
export { type McpSignInSource, McpSignInSources } from "../../../plugins/mcp/contract.server.ts";
// The mcp plugin's MCP server kind with its things' ids, for server code making one (the Radius plugin, Radius's MCP
// server): here, not in `/v1`, whose providers' names its contract reads as it loads.
export { McpServerId, McpServerKind } from "../../../plugins/mcp/contract.ts";
export { Preferences } from "../../../plugins/preferences/contract.server.ts";
// The providers plugin's model definitions by kind: where a model provider kind defines its models (target §7); the
// sign-in flows, which a plugin adds a flow of its own to (`CredentialFlows`).
export {
	type CredentialFlow,
	CredentialFlows,
	type CredentialInteraction,
	type CredentialMethod,
	CredentialSignIns,
	type ModelDefinitionSource,
	ModelDefinitions,
} from "../../../plugins/providers/contract.server.ts";
// Whether a model provider list offers a model: the things layer's `model` requirement, the sessions plugin's choices.
export { listOffers } from "../../../plugins/providers/list-offers.ts";
export { MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "../../../plugins/secrets/contract.server.ts";
// The session worker's object the server holds to start one.
export { SessionStart } from "../../../plugins/sessions/contract.ts";
export {
	SignInFlow,
	type SignInProvider,
	SignInProviders,
	type SignInRoute,
	SignIns,
} from "../../../plugins/sign-in/contract.server.ts";
export { callerOf, callerOfPrincipal } from "../../../plugins/things/callers.ts";
export {
	abortWhenLost,
	givesTo,
	OneThing,
	OwnerAccess,
	People,
	SecretRecords,
	Things,
} from "../../../plugins/things/contract.server.ts";
export { NEW_AGENTS } from "../../../plugins/things/contract.ts";
export type {
	ServerHooks,
	WorkspaceHooks,
	WorkspaceMade,
	WorkspaceMaking,
	WorkspaceMakingAnswer,
	WorkspaceThing,
} from "../../../plugins/things/hooks.ts";
export { serveMarks } from "../../../plugins/things/my-marks.ts";
export { admitOwner } from "../../../plugins/things/owner-access.ts";
export type { Requirement } from "../../../plugins/things/requires.ts";
export { serveSelections } from "../../../plugins/things/selection-list.ts";
export { type InterfaceHolder, thingAs } from "../../../plugins/things/thing-as.ts";
export { thingInterface } from "../../../plugins/things/thing-interface.ts";
export {
	type SubtreeSessions,
	serveThingReferences,
	type ThingReferences,
} from "../../../plugins/things/thing-references.ts";
export {
	type ThingAccepts,
	type ThingImplementArgs,
	type ThingImplementation,
	thingServer,
	workspaceServer,
} from "../../../plugins/things/thing-server.ts";
export { makeThing, makeWorkspace, setRowFacts } from "../../../plugins/things/things-object.ts";
export { callerKey } from "../../app.ts";
export { type PiEnvDaemons, piEnvDaemons } from "../../daemons.ts";
// Data staged to replace this Pi's, taken at the next start (`ServerRuntime.restart`): a restore's.
export { completeStaged, stagedDir } from "../../files.ts";
// `/v1`'s, here too: a server facet checks its own trust boundaries with it, as every host does.
export { checkValue } from "./check-value.ts";
export * from "./control.ts";
export { loadProvider } from "./providers.ts";
export { SessionAccess } from "./session-access.ts";

/** The server's process values, for plugins: what only the base has. */
export type ServerRuntime = {
	/** The Pi's data directory (a real path, private): its stores, sign-ins and sockets. */
	readonly dataDir: string;
	/** The Pi's state directory (a real path, private): the background server's log. */
	readonly stateDir: string;
	/** The Pi's cache directory (a real path, private): what can be made again, such as Node's compile cache. */
	readonly cacheDir: string;
	/**
	 * This device's home folder (the server option `home`, `os.homedir()` unless given), a real path: the folder `~`
	 * names on This device, where a new session works unless it names another.
	 */
	readonly home: FolderPath;
	/**
	 * The machine the server runs on: its OS user's name and its host name (what the owner and this device are first
	 * named).
	 */
	readonly machine: { readonly user: string; readonly hostname: string };
	readonly host: Host<P4Principal>;
	readonly store: ChordStore;
	/**
	 * The route to session workers: `retry`, `recover` and `suspend` an address. A `retry` or `recover` asked while the
	 * route has not settled the address's start (it resolves it, or holds a link not yet past its handshake) is held
	 * against that start (a `retry` lifts a stop at once too): it runs once, as a `recover`, if the start fails, and a
	 * live open link drops it.
	 */
	readonly sessions: RouteHandle<typeof Session>;
	/** How a session's worker process starts: its entry module and Node flags. */
	readonly worker: { readonly entry: string; readonly execArgv: readonly string[] };
	/** How long a worker idles before it stops itself. */
	readonly workerIdleMs: number;
	/** The worker plugins' current scripts: what a worker starts with, and what a reload ships. */
	workerScripts(context: Context): Promise<readonly PluginScript[]>;
	/** Where the server listens, once it does. */
	listening(): ListenAddress | undefined;
	/**
	 * The base's one apply path (the control plugin's `apply` command and `ControlPlugins`' `apply()`): builds the
	 * changed plugins and rolls them out (the server, the running workers through the runner's step, then the page),
	 * records the outcome and answers both (`ApplyResult`: Chord's rollout, the base files changed since the start,
	 * `restartNeeded`, which `p4 restart` applies, whether every base was compared, and the record). It first waits for
	 * the bases' records (a release records none), bounded by `context` and the server's close. Applies run one at a
	 * time: a call waits for the previous one; one whose context aborts before its rollout's first step builds or rolls
	 * out nothing, and one aborted later stops waiting while its rollout runs to its end and is recorded.
	 */
	apply(context: Context): Promise<ApplyResult>;
	/** The base's live view of plugins, for the control plugin's `ControlPlugins` (target §21). */
	readonly plugins: PluginsView;
	/**
	 * A runner's report of session `session`'s worker: its `ready` report, each reload's or skip's, and its exit, in
	 * that order for each worker (what `ControlPlugins`' `failures` shows of each running worker). Reports of two
	 * workers of one session may arrive in any order: the worker numbers (`WorkerIncarnation`) tell the current one. A
	 * wrap that runs workers elsewhere reports its own the same way.
	 */
	workerReported(session: SessionId, report: WorkerPluginsReport): void;
	/**
	 * The Chord incarnation of session `session`'s current worker (its calls' `ctx.incarnation`): the worker whose link
	 * the route greeted last, until that link closes; `undefined` while none is. Chord's incarnation is an identity, not
	 * an order: a report of a worker that was replaced carries its own, which this tells apart (the sessions plugin's
	 * report fence, target §9).
	 */
	currentWorker(session: SessionId): string | undefined;
	/**
	 * The runner the route starts workers with now: the one runner with the wraps composed over it
	 * (`WorkerRunnerWraps`; `undefined` while no runner is contributed). A plugin removing a session's worker data or
	 * sweeping it goes through it, so a wrap running a worker elsewhere removes and lists its own.
	 */
	runner(context: Context): Promise<WorkerRunner | undefined>;
	/**
	 * Whether a supervisor runs the server (`p4 start`): only then does `restart()` start it again; a foreground server
	 * (`p4 server`) only stops. The owner's Plugins page offers Restart only while it is true.
	 */
	readonly supervised: boolean;
	/** Stops the server, as `SIGTERM` does (the control plugin's command `stop`). */
	stop(): void;
	/**
	 * Stops the server and has its supervisor start it again at once; that start takes the data staged to replace the
	 * Pi's (`stagedDir`, `completeStaged`: a restore's). A server without a supervisor (`p4 server`) only stops.
	 */
	restart(): void;
	/**
	 * Closes every open link of sign-in `signIn` (the base records each signed-in person's link under its
	 * sign-in before any hook sees it): the sign-in plugin calls it after deleting the sign-in's row.
	 */
	closeLinks(signIn: SignInId): void;
};

/**
 * The base's live view of plugins: each value as the `self.follow` source of a member of `ControlPlugins` (the base
 * keeps it and gives each observer every new one), and the start of the bases' recording.
 */
export type PluginsView = {
	/** The plugins' marks (Chord's `Plugins.state`), followed through a watch: following them reads nothing. */
	readonly marks: FollowAttach<PluginMarks>;
	/** The last discovery's plugins and problems, as rows: a new value only when a row changed. */
	readonly discovery: FollowAttach<DiscoveryRows>;
	/** Each host that runs, with its plugins failing there now. */
	readonly failures: FollowAttach<HostFailures[]>;
	/** The last settled apply (`null` until the first), the record `apply` answers. */
	readonly lastApply: FollowAttach<ApplyRecord | null>;
	/**
	 * Starts recording the bases now, if nothing started it (no wait): the marks' `base` names a base edit from then on,
	 * before any apply; a release records nothing.
	 */
	recordBases(): void;
};

/**
 * An apply's result: the rollout as Chord gave it (each host's report, the errors), the base files changed since the
 * start (`restartNeeded`, sorted: the page's, the workers' and the server's base; a restart applies them), whether
 * every base was compared, and the apply's record (`ControlPlugins`' `lastApply`, what `p4 apply` prints).
 */
export type ApplyResult = RolloutResult & {
	readonly restartNeeded: readonly string[];
	readonly comparison: BaseComparison;
	readonly record: ApplyRecord;
};

/** The last discovery as `ControlPlugins` shows it: each plugin and each problem, as rows. */
export type DiscoveryRows = { plugins: PluginRow[]; problems: ProblemRow[] };

/**
 * One worker of a session, as its runner reports it: the server process's monotonic clock (`performance.now()`) when
 * the runner started it, taken on the server (a wrap that runs workers elsewhere takes it in its own `start`, which
 * runs on the server). A session runs one worker at a time, so the numbers of one session's workers rise strictly with
 * each start, across runners and wraps. The base keeps beside each running worker's entry the highest number it saw: a
 * report of a lower one (a late report of a worker that crashed or was replaced, its `ready` included) is dropped, and
 * the exit of the current number removes the entry and the number with it. A dead worker's late `ready` arriving after
 * its successor also exited is shown again, but only until its own `exited`, which follows it (one worker's reports
 * keep their order) and removes it: nothing stays behind.
 */
export type WorkerIncarnation = number;

/**
 * What a runner reports of one session's worker, each report naming the number of the worker that made it:
 * its start's report (`ready`), each reload's report, a skip of a reload because it already runs the set (`runs`:
 * nothing fails there), or its exit. Every report but the exit is the worker's complete list of failing plugins.
 */
export type WorkerPluginsReport =
	| { readonly kind: "ready"; readonly incarnation: WorkerIncarnation; readonly report: LoadReport }
	| { readonly kind: "reloaded"; readonly incarnation: WorkerIncarnation; readonly report: ReloadReport }
	| { readonly kind: "runs"; readonly incarnation: WorkerIncarnation }
	| { readonly kind: "exited"; readonly incarnation: WorkerIncarnation };

/** The server's process values (`ServerRuntime`), served by the base. */
// 2: `home` replaced `workRoot`. 3: `stateDir` and `cacheDir`.
export const ServerRuntime = defineRegistry<never, ServerRuntime>("pi.server-runtime", { version: 3 });

/**
 * A started session worker as the route gets it: the link to its host, and what to do when the route does not take that
 * link. `refused` is called, right before the route closes the link, when the session is still suspended when the start
 * returns (a stop asked while it started: `sessions.suspend`, not lifted since) or the server is closing; never for a
 * link the route took. The runner stops that worker as a stop, never a crash. It must not throw. A bare close of the
 * link is no refusal (the heartbeat closes links too).
 */
export type StartedWorker = {
	readonly link: Link;
	refused(): void;
};

/** How a session's worker runs: started for the route, and the workers step of an apply, which ships reloads to it. */
export type WorkerRunner = {
	/**
	 * Starts the worker of `address` (after its previous one exited) and gives the link to its host, with what to do
	 * when the route refuses it (`StartedWorker`).
	 */
	start(address: Address<typeof Session>, context: Context): Promise<StartedWorker>;
	/** Stops the worker of session `session`, if one runs; resolves once it exited. */
	stop(session: SessionId): Promise<void>;
	/** Clears session `session`'s failure: it starts again on its next hold (now, when held). */
	retry(session: SessionId): void;
	/**
	 * Stops session `session`'s worker, if one runs, and deletes what its workers keep here (their directory): the
	 * session is gone. Resolves once it is deleted; a failure rejects, and the caller tries again. An id that names no
	 * session (empty, a path) is refused (`invalid`) before anything stops or is deleted. `context`'s abort rejects at
	 * once (the stop goes on without the caller) and nothing is deleted after it; a deletion begun before it finishes,
	 * and the call resolves.
	 */
	remove(session: SessionId, context: Context): Promise<void>;
	/**
	 * The ids of the sessions whose workers keep something here (a directory each, named by a session id): what a sweep
	 * of sessions gone reads. `context`'s abort rejects (a runner whose storage is remote never keeps its caller
	 * waiting past it).
	 */
	stored(context: Context): Promise<readonly SessionId[]>;
	/** What runs: each session's worker by its id, `running` or `failed` with the reason. */
	state(): Readonly<Record<SessionId, WorkerState>>;
	/**
	 * The process ids of every worker process it started that has not exited yet (starting, running, stopping, one that
	 * said it leaves), also while it closes: what `p4 stop` kills when the server does not stop.
	 */
	pids(): readonly number[];
	/**
	 * The workers step of an apply (the base names it and runs it after the server step): ships the current worker
	 * scripts to every worker that does not run them, each host's result listed.
	 */
	reload(context: Context): Promise<{ readonly hosts: readonly RolloutHost[] }>;
};

/**
 * A session worker as its runner sees it. A starting one `waiting` for `"lock"` has not said yet that it holds its
 * session's lock: the session's previous worker may still run.
 */
export type WorkerState =
	| { readonly status: "starting"; readonly pid: number; readonly waiting?: "lock" }
	| { readonly status: "running" | "stopping"; readonly pid: number }
	| { readonly status: "failed"; readonly reason: string };

/**
 * The one runner (the runner plugin's): the base composes the wraps (`WorkerRunnerWraps`) over it. A second
 * contribution is a misconfiguration: reported as a conflict naming both plugins, and not used (the first by plugin
 * name is). To change how workers run, contribute a wrap, never a second runner.
 */
export const WorkerRunners = defineRegistry<WorkerRunner, WorkerRunner | undefined>("pi.worker-runners", {
	version: 1,
});

/**
 * A change of how session workers run: given the runner beneath it (the one runner, or it with the wraps before this
 * one), the runner the base uses instead. The base composes it again only when the runner or a wrap changes (a reload
 * of the runner plugin, an apply): what a wrap keeps (the workers it runs elsewhere) lives in its contributing object,
 * not in the runner it returns. A wrap that runs some sessions elsewhere answers `pids()` for its own workers plus
 * `inner.pids()`, and `state()` for both, and reports its own workers' plugins through `ServerRuntime.workerReported`
 * as the runner does, each worker numbered in its `start` (`WorkerIncarnation`). A wrap that adapts the link its inner
 * runner's start gives keeps that start's `refused`, called on the inner `StartedWorker` (`refused: () =>
 * started.refused()`).
 */
export type WorkerRunnerWrap = (inner: WorkerRunner) => WorkerRunner;

/**
 * The wraps of the one runner, in plugin order: the first wraps the runner, the next wraps that. The route, the
 * status's pids (`p4 stop`) and the apply's workers step use the composed runner.
 */
export const WorkerRunnerWraps = defineRegistry<WorkerRunnerWrap, readonly WorkerRunnerWrap[]>(
	"pi.worker-runner-wraps",
	{ version: 1 },
);

/**
 * A hook on each `/chord` link the HTTP component accepts, and on each plugin socket whose handler calls it (the
 * terminals' attach socket): `close` ends the link; the hook returns what to call once the link closed (the sign-in
 * plugin closes the links of a sign-in that ends).
 */
export type LinkOpenedHook = (request: HttpRequest, close: () => void) => (() => void) | undefined;

/** The hooks on accepted links, every contribution called. */
export const LinkOpened = defineRegistry<LinkOpenedHook, LinkOpenedHook>("pi.link-opened", { version: 1 });

/**
 * Plain script a page runs while it holds no sign-in, where no plugin runs (the host bridge's, so the page's host
 * learns it is signed out): the base puts each into every page, in its head before the base's own scripts, each as a
 * script element of its own, its source verbatim, run only when the head read no sign-in (the page then shows itself
 * signed out). Each is a classic script sharing the page's globals: wrap it (an IIFE), so its names meet no other's. It
 * runs for whoever reaches the page, with no principal and no link: no data or secret goes there.
 */
export type SignedOutPageScript = { readonly source: string };

/**
 * The scripts of a page with no sign-in, in plugin order, composed into the body of the inline script the base puts
 * into every page's head (`src/server.ts`): once when the contributions change.
 */
export const SignedOutPageScripts = defineRegistry<SignedOutPageScript, string>("pi.signed-out-page-scripts", {
	version: 1,
});

/**
 * A command the owner's `p4` runs on the server over the data directory's socket (`server.sock`: the control plugin's
 * `stop` and `apply`, the sign-in plugin's `owner-link`). Only the owner's OS user can reach that socket (the directory
 * is private; POSIX only, Windows: ERNDL-1059): a command runs for the owner, without a sign-in, for every process of
 * that user (an agent's tools included). `args` are what the command line passed, as JSON (wire input: a command
 * checks them); its answer is sent as JSON.
 */
export type ServerCommand = {
	readonly name: string;
	run(context: Context, args?: JsonValue): Promise<JsonValue>;
};

/** The server's commands by name: the first contribution of a name by plugin name; a second is reported. */
export const ServerCommands = defineRegistry<ServerCommand, ReadonlyMap<string, ServerCommand>>("pi.server-commands", {
	version: 1,
});

/**
 * This Pi's Radius sign-in as server code uses it, the owner's: the gateway it is signed in to (an `https:` origin), the
 * organization the owner's machines are listed and enrolled in, and a bearer for Radius's API and client channels,
 * fresh at each call (the contributor refreshes it before it expires). Never sent to a worker or a page.
 */
export type RadiusAccessValue = {
	readonly gateway: string;
	readonly organization: string;
	token(context: Context): Promise<string>;
};

/**
 * The owner's Radius access (the Radius plugin's, ERNDL-721): `undefined` while this Pi isn't signed in to Radius. Its
 * contributor contributes a watchable of it (`undefined` while signed out), so signing in and out change it on a
 * running server; a reader stops using what it opened with an access that is gone. The first contribution by plugin
 * name; a second is reported as a conflict.
 */
export const RadiusAccess = defineRegistry<RadiusAccessValue | undefined, RadiusAccessValue | undefined>(
	"pi.radius-access",
	{ version: 1 },
);

/**
 * The control plugin's answer to the command `apply`: the apply's record and the lines `p4 apply` prints as they are.
 * JSON as it crosses the data directory's socket.
 */
export type ApplyAnswer = ApplyRecord & { lines: string[] };

/** A fresh random token of `bytes` bytes, base64url. */
export function newToken(bytes = 32): string {
	return randomBytes(bytes).toString("base64url");
}

/** The hash a token is kept as (SHA-256, hex): what leaks from a store is no credential. */
export function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

/** Whether `token` hashes to `hash`, compared in constant time. */
export function matchesHash(token: string, hash: string): boolean {
	const given = Buffer.from(hashToken(token), "hex");
	const kept = Buffer.from(hash, "hex");
	return given.length === kept.length && timingSafeEqual(given, kept);
}
