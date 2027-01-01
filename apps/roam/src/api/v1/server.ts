// Pi Roam's API v1 for server facets (`@earendil-works/pi-roam/v1/server`): the base's names for server code.
// It re-exports the packages it pins, one instance per server. Its things layer side: target §3-§15.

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
import type { PiRoamPrincipal } from "../../app.ts";
import type { AppliedFolder, AppliedIdentity } from "../../applied-plugins.ts";
import type { ServerConfig } from "../../config/config-file.ts";
import type { FailedStart } from "../../files.ts";
import type { PageErrorsView } from "../../page-errors-store.ts";
import type { NameScope, PluginRows } from "../../plugin-rows.ts";
import type { PluginSources } from "../../plugin-sources/plugin-sources.ts";
import type { StartCheck } from "../../start-check.ts";
import type { MessageData, PluginPath, RequirementSource, Session } from "./index.ts";
import type { FolderPath, PersonId, PluginName, SessionId, SignInId } from "./shared/ids.ts";
import type { MadePlugin, NewPluginArgs } from "./shared/new-plugin.ts";
import type { PluginOrigin } from "./shared/plugin-manifest.ts";
import type {
	ApplyRecord,
	BaseComparison,
	ChangeAnswer,
	HostFailures,
	PluginMarks,
	PluginNeed,
	PluginOnOff,
	PluginRow,
	PluginRowKey,
	PluginSourceKey,
	PluginSwitch,
	PluginsPolicy,
	ProblemRow,
	RecheckAnswer,
	SourceOutcomeEntry,
	SwitchRequest,
	WrittenFor,
} from "./shared/plugin-state.ts";
// `/v1` evaluates first: the things layer's files this module exports import it and call its `plugin()` at their top
// level, so a module whose first import is this one finds `/v1` loaded.
import "./index.ts";

// Chord's `uuidv7`, `/v1`'s: it takes the place of pi-ai's (its root is re-exported whole below), so every `/v1*` entry
// gives the same function, one generator for the ids Pi Roam and its plugins mint (pi-ai and Durable keep their own).
export { uuidv7 } from "@earendil-works/chord";
// Chord Delta's ops, for a store that takes changes as ops from a page or a model (the HTML widgets' state), checked at
// the boundary (`assertDeltaOp`); the store applies them through its document's draft.
export { assertValidOp as assertDeltaOp, type Op as DeltaOp } from "@earendil-works/chord/delta";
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
} from "@earendil-works/chord/workers";
// Durable's and pi-ai's roots whole, tied to the versions Pi Roam pins.
export * from "@earendil-works/pi-ai";
// When pi-ai's built-in model data was generated, read from its manifest alone (no provider loaded): a remote catalog
// is used only when it is newer.
export { getBuiltinModelDataGeneratedAt } from "@earendil-works/pi-ai/providers/model-data-generated-at";
// OpenRouter's per-key model list over a catalog, without loading the provider or its model data: a login's own catalog
// (the providers plugin's account catalogs).
export { personalizeOpenRouterCatalog } from "@earendil-works/pi-ai/providers/openrouter-user-models";
// The page a browser lands on after an OAuth redirect, as pi-ai's own sign-ins show it: Auth's callback and every other
// return a plugin serves look the same.
export { OAUTH_PAGE_STYLE, type OAuthPageOptions, oauthPageHtml } from "@earendil-works/pi-ai/utils/oauth-page";
export * from "@earendil-works/pi-durable";
// Durable's environments, for server code that works with a machine's files (a machine's host, the backup's folder
// target and its data directory).
export { type ExecutionEnv, FileError, type Result } from "@earendil-works/pi-durable/env";
export { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
// pi-env's client, for machine kinds' connections (This device through its daemon, remote machines: an SSH host's
// connection and its host-key trust, a Radius machine's relayed channel as a `Transport`), programs started there with
// plain pipes (`openProcess`), their kept terminals (`keptTerminals`, below) and the HTTP requests sent from them
// (`connectionFetch`, a machine host's `fetch`: `pi-env http` on its connection), and where a machine's uploads go
// (`envPathsOn` for This device, `remoteUploadsDir` from a daemon's `hello`); the daemons it starts are found by
// `piEnvDaemons` (exported below).
export {
	type AttachTerminalOptions,
	acceptHostKey,
	attachTerminal,
	Connection,
	type ConnectionFetch,
	closeTerminal,
	connectionFetch,
	DaemonCommandsExecutionEnv,
	envPathsOn,
	forgetHostKey,
	type KeptTerminal,
	LocalExecutionEnv,
	listTerminals,
	openProcess,
	openTerminal,
	RemoteExecutionEnv,
	type RemotePlatform,
	type RemoteTerminal,
	remoteUploadsDir,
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
// device, with the errors a failed connect tells apart and the revision whose tool changes need a subscription; and a
// server's namespace as pi names it, which a server's key (its sign-in's) starts with; the check of one entry of pi's
// `mcpServers` shape (this Pi's `mcp.json`).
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
	mcpNamespace,
	STATELESS_PROTOCOL_VERSION,
	StdioTransport,
	StreamableHttpTransport,
	validateMcpServerConfig,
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
// Marked, the Markdown reader the page's Markdown is built on, for server code reading Markdown's blocks as the page
// does (the docs plugin's headings): a parser of its own (`new Marked()`) and its token shapes.
export { Marked, type Tokens } from "marked";
// `ws`'s WebSocket client, for server code whose refused upgrade must say why (Node's own WebSocket hides the
// response's status): a Radius machine's channel.
export { WebSocket } from "ws";
export { callerKey } from "../../app.ts";
// A plugin's own config file (target §28): declared in its facet, followed in its objects, reported per entry.
export {
	type ConfigCandidates,
	type ConfigCheck,
	type ConfigEntryReport,
	type ConfigFile,
	type ConfigFileDef,
	type ConfigFileOptions,
	ConfigFiles,
	type ConfigFileToken,
	type ConfigGeneration,
	type ConfigReport,
	type ConfigState,
	configFile,
	defineConfigFile,
	type LayerRead,
	type ServerConfig,
	type SourceRead,
} from "../../config/config-file.ts";
export { type ConfigDisplay, type ShownValue, shownValue } from "../../config/display.ts";
export { type PiEnvDaemons, piEnvDaemons } from "../../daemons.ts";
// Data staged to replace this Pi's, taken at the next start (`ServerRuntime.restart`): a restore's.
export { completeStaged, type FailedStart, stagedDir, unmarkStaged } from "../../files.ts";
// The one minting point of a placed folder (`FolderPath`): a typed path as its machine spells it, through its env.
export { placedFolder } from "../../placed-folder.ts";
// The plugins' rows as server code looks them up (`ServerRuntime.plugins.rows()`), and which folder each kind runs.
export type { AppliedFolder, AppliedIdentity, NameScope, PageErrorsView, PluginRows };
// Where Pi Roam's code is on this machine (the built-in plugins, the API, Chord's, Durable's and pi-ai's types), for
// the docs plugin.
export { PI_ROAM_CODE, type PiRoamCode } from "../../pi-roam-code.ts";
// The one reader of a plugin's own files (its README, CHANGELOG and `docs/` topics), at a location `rows()` gives.
export {
	type FileStat,
	listPluginTopics,
	type PluginFile,
	type PluginLocation,
	type PluginTextAt,
	pluginTopicNames,
	readPluginFile,
	readPluginFileAt,
	statPluginFile,
	type TopicEntry,
} from "../../plugin-files.ts";
// The base's plugin sources as the control plugin uses them (`ServerRuntime.plugins.sources`, target §21 "Plugin
// sources").
export type { SourceCase } from "../../plugin-sources/effective.ts";
export type { RequiredSource, StagedInstall, StagedInstallResult } from "../../plugin-sources/install.ts";
export type { ListedSource, ListedState, SourcesListing } from "../../plugin-sources/listing.ts";
export type { PluginSources, RequestRead, Submitted } from "../../plugin-sources/plugin-sources.ts";
export type { SourceChange } from "../../plugin-sources/publication.ts";
export type { Staged, StagedPlugin, StageResult } from "../../plugin-sources/staging.ts";
export { versionAtLeast } from "../../plugin-sources/versions.ts";
// The base's docs agents read (`pi:<topic>`), for the docs plugin.
export {
	readShippedDoc,
	readShippedDocAt,
	SHIPPED_DOCS,
	type ShippedDoc,
	statShippedDoc,
} from "../../shipped-docs.ts";
export type { StartCheck } from "../../start-check.ts";
export type { Block } from "../../things/block.ts";
export { callerOf, callerOfPrincipal } from "../../things/callers.ts";
export {
	abortWhenLost,
	type ChangedWorkspace,
	Gives,
	givesTo,
	HasWorkspaceOfKind,
	Judged,
	KeptDeclarations,
	KeptRow,
	LockedKeeps,
	OneThing,
	OwnerAccess,
	People,
	PersonsRemoved,
	type PersonsRemovedStep,
	type PiLookUp,
	type PiRelay,
	PiRelays,
	type PluginGroupSource,
	PluginGroupSources,
	PluginRosterScope,
	type PublicAddress,
	PublicAddresses,
	Redeemed,
	RefusalReason,
	RequestOutcomeOf,
	RestoreId,
	RolePersons,
	SessionDeliveries,
	Spent,
	ThingBlocks,
	type ThingCleanup,
	ThingCleanups,
	ThingInterfaces,
	ThingKinds,
	ThingRecordRow,
	ThingRecords,
	Things,
	type WorkspaceChange,
	type WorkspaceChangeHandler,
	WorkspaceChanges,
	WorkspaceKindOf,
} from "../../things/contract.server.ts";
// `KeptFrom`, `KeptClaim`, `KeptRemoval`: `/v1`'s, here too (who keeps a thing from which config file, a kept make's
// claim, a kept removal's check), for the keepers' and policy's server code.
export { KeptClaim, KeptFrom, KeptRemoval, NEW_AGENTS } from "../../things/contract.ts";
export type {
	Applied,
	Converted,
	Current,
	FieldInput,
	FieldValues,
	PolicyHooks,
	RunsHooks,
	ServerHooks,
	ThingMaking,
	WorkspaceHooks,
	WorkspaceMade,
	WorkspaceMaking,
	WorkspaceMakingAnswer,
	WorkspaceThing,
} from "../../things/hooks.ts";
export {
	type KeepSpec,
	type KeptEntry,
	type KeptState,
	keepThingsFrom,
	keptEntry,
	type LayerEntry,
	type LayerValue,
} from "../../things/keep-from-file.ts";
export { staleConfig } from "../../things/kept.ts";
export { KeptDeclaration } from "../../things/kept-declaration.ts";
export { serveMarks } from "../../things/my-marks.ts";
export { admitOwner } from "../../things/owner-access.ts";
// Device policy (target §4, "Policy"): what a restrictable kind's owner writes and judges with.
export {
	bindsServer,
	blockMessage,
	checkLocks,
	isKeptRefusal,
	isLockRefusal,
	type JudgedRow,
	type LockedKeep,
	type PolicyNow,
	type PolicySlice,
	policyNow,
	policyRefusal,
	policySlice,
	runBlock,
	sameSlice,
	storeWork,
	type Writer,
	writeBlock,
} from "../../things/policy.ts";
export { sameRuns, type ThingRuns } from "../../things/policy-compile.ts";
export { effectsOpen, policySnapshot } from "../../things/policy-serve.ts";
export { raiseAsServer, serveRequestTypes } from "../../things/request-server.ts";
export type { Requirement } from "../../things/requires.ts";
export { serveSelections } from "../../things/selection-list.ts";
export {
	documentSource,
	type SourceArgs,
	type SourceEdits,
	type TextSource,
	type TextStoreHandle,
} from "../../things/text-source.ts";
export { type InterfaceHolder, thingAs } from "../../things/thing-as.ts";
export { thingInterface } from "../../things/thing-interface.ts";
export {
	type Subtree,
	serveThingReferences,
	type ThingReferences,
} from "../../things/thing-references.ts";
export {
	type ThingAccepts,
	type ThingImplementArgs,
	type ThingImplementation,
	thingServer,
	workspaceServer,
} from "../../things/thing-server.ts";
export {
	keyedThingId,
	makeThing,
	makeWorkspace,
	setRowFacts,
	thingIdFor,
	thingNamed,
} from "../../things/things-object.ts";
// `/v1`'s, here too: a server facet checks its own trust boundaries with it, as every host does.
export { checkValue } from "./shared/check-value.ts";
export * from "./shared/control.ts";
export { loadProvider, radiusGateway } from "./shared/providers.ts";
export { SessionAccess } from "./shared/session-access.ts";

/** The server's process values, for plugins: what only the base has. */
export type ServerRuntime = {
	/**
	 * The config files (target §28): `pi.json`'s state, a declared file's state and follow by its definition, the fence
	 * and reports by its name, reconciliation, `check` and the reports `pi-roam config` shows.
	 */
	readonly config: ServerConfig;
	/** The Pi's data directory (a real path, private): its stores, sign-ins and sockets. */
	readonly dataDir: string;
	/** The Pi's state directory (a real path, private): the background server's log. */
	readonly stateDir: string;
	/** The Pi's cache directory (a real path, private): what can be made again, such as Node's compile cache. */
	readonly cacheDir: string;
	/**
	 * Where the server fetches live model catalogs (an origin: pi.dev unless `PI_ROAM_MODEL_CATALOG` names another);
	 * `null`: it fetches none (a test's server, or a bad `PI_ROAM_MODEL_CATALOG`), its models the shipped ones and the
	 * saved catalogs.
	 */
	readonly modelCatalogOrigin: string | null;
	/**
	 * This device's home folder (the server option `home`, `os.homedir()` unless given), a real path: the folder `~`
	 * names on This device.
	 */
	readonly home: FolderPath;
	/**
	 * The machine the server runs on: its OS user's name and its host name (what the owner and this device are first
	 * named).
	 */
	readonly machine: { readonly user: string; readonly hostname: string };
	readonly host: Host<PiRoamPrincipal>;
	readonly store: ChordStore;
	/**
	 * The route to session workers: `retry`, `recover` and `suspend` an address. A `retry` or `recover` asked while the
	 * route has not settled the address's start (it resolves it, or holds a link not yet past its handshake) is held
	 * against that start (a `retry` lifts a stop at once too): it runs once, as a `recover`, if the start fails, and a
	 * live open link drops it.
	 */
	readonly sessions: RouteHandle<typeof Session>;
	/**
	 * How a session's worker process starts: its entry module and Node flags, and the server's contracts a session needs,
	 * for its start message (`contracts`; none: the worker doesn't compare).
	 */
	readonly worker: { readonly entry: string; readonly execArgv: readonly string[]; readonly contracts?: string };
	/** How long a worker idles before it stops itself. */
	readonly workerIdleMs: number;
	/** The worker plugins' current scripts: what a worker starts with, and what a reload ships. */
	workerScripts(context: Context): Promise<readonly PluginScript[]>;
	/**
	 * The plugins excluded on purpose (off, denied), from the discovery Chord installed, sorted: what other plugins
	 * contribute to their registries or wait for of their types is expected, and each host's reporter drops it
	 * (a worker gets them from its runner with its start and whenever they change).
	 */
	excluded(): readonly PluginName[];
	/** Where the server listens, once it does. */
	listening(): ListenAddress | undefined;
	/**
	 * The base's one apply path (the control plugin's `apply` command and `ControlPlugins`' `apply()`): builds the
	 * changed plugins and rolls them out (the server, the running workers through the runner's step, then the page),
	 * records the outcome and answers it (`ApplyResult`). It takes its turn among the changes of what runs
	 * (`plugins.change`), one at a time: a call waits for the one before it. It first waits for the bases' records (a
	 * release records none), bounded by `context` and the server's close; one whose context aborts before its rollout's
	 * first step builds or rolls out nothing, and one aborted later stops waiting while its rollout runs to its end and
	 * is recorded.
	 */
	apply(context: Context): Promise<ApplyResult>;
	/** The base's live view of plugins, for the control plugin's `ControlPlugins` (target §21), and its changes. */
	readonly plugins: PluginsView & {
		/**
		 * Runs `change` at its turn: one change of what runs at a time (Apply among them), each to settlement: its write,
		 * then a rollout of what committed changes owe, paid only by a rollout that delivered it. `context` bounds the
		 * wait for the turn (aborted before it: the change is dropped, nothing written) and then only the wait for the
		 * answer: from its turn on the change runs in the server's own context to its end.
		 */
		change: {
			(change: PublishChange, context: Context): Promise<SettledAnswer>;
			(change: PluginChange, context: Context): Promise<ChangeAnswer>;
		};
		/**
		 * Check again on plugin folder `key` (`ControlPlugins.recheck`): at its turn among the changes, a targeted apply
		 * of the folder and the folders claiming its name, with no other pending edit; refused with why, nothing built,
		 * where its name moved to another folder (also while it was checked), two folders claim it, only a copy the Pi's
		 * own shadows holds it, or it is no longer listed.
		 */
		recheck(key: PluginRowKey, context: Context): Promise<RecheckAnswer>;
		/**
		 * The Pi Roam the plugin in folder `key` was written for, whose contracts it builds with; `null` for one of this Pi
		 * Roam's own, which takes its contracts from it, and for a folder no longer listed.
		 */
		writtenFor(key: PluginRowKey): Promise<WrittenFor | null>;
		/**
		 * The plugin sources (target §21, "Plugin sources"): the effective list followed, a request read from text, the
		 * inert preview (of an install, with all it brings along), and every change of a source after the start through
		 * `submit` or, all of an install or nothing, `install`, at its turn of `change`.
		 */
		readonly sources: PluginSources;
	};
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
	 * Whether a supervisor runs the server (`pi-roam start`): only then does `restart()` start it again; a foreground
	 * server (`pi-roam server`) only stops. The owner's Plugins page offers Restart only while it is true.
	 */
	readonly supervised: boolean;
	/** Stops the server, as `SIGTERM` does (the control plugin's command `stop`). */
	stop(): void;
	/**
	 * Stops the server and has its supervisor start it again at once; that start takes the data staged to replace the
	 * Pi's (`stagedDir`, `completeStaged`: a restore's). A server without a supervisor (`pi-roam server`) only stops.
	 * Code restarting for a base change asks `startCheck` first.
	 */
	restart(): void;
	/**
	 * Whether a restart would start (base.md, "Apply and restart"): in a checkout, its packages installed as its
	 * lockfile says, the built files its bases load not older than their sources, the server's and the workers' code
	 * loading in a child process, and no input written or removed during the check. Each problem says what to run
	 * (`npm ci --ignore-scripts`, `npm run build`, or try again). A release skips the checkout check. Both refuse a
	 * device policy over plugins that would block the start (`policy`, each problem with its file and place), even one
	 * that changed during the check. Takes seconds (two scans and two loads); rejects once `context` ends.
	 */
	startCheck(context: Context): Promise<StartCheck>;
	/**
	 * The starts that died before this one served, which its supervisor tried again (bounded): none for a start that
	 * served at once. `log` has why.
	 */
	readonly failedStarts: readonly FailedStart[];
	/** The background server's log file: its output and its supervisor's lines (`pi-roam paths`' `log`). */
	readonly log: string;
	/**
	 * Writes a plugin repository on the server's machine against the Pi Roam that runs (`pi-roam plugin new`'s
	 * scaffold, the control plugin's `plugin-new` and the agents' `new`): its folder new, outside every plugin root of
	 * every Pi of this machine (`~/…` read in `home`), its name no plugin's of this Pi. Refused (`invalid`) as the
	 * scaffold refuses, all or nothing; answers the folder's real path and the files written.
	 */
	newPlugin(request: NewPluginArgs, context: Context): Promise<MadePlugin>;
	/**
	 * Closes every open link of sign-in `signIn` (the base records each signed-in person's link under its
	 * sign-in before any hook sees it): the sign-in plugin calls it after deleting the sign-in's row.
	 */
	closeLinks(signIn: SignInId): void;
	/**
	 * Gives the open links of the people in `names` their name now (each by its person): what they do from then on, on
	 * the server and in every session's worker, is done under it (`ctx.principal`), while a call under way keeps the name
	 * it started with. No link closes, and nothing else of who they are can be changed so. Someone without an open link
	 * is left alone: their next one has the name their sign-in answers. The sign-in plugin calls it once a rename is
	 * written to their sign-ins.
	 */
	nameLinks(names: ReadonlyMap<PersonId, string>): void;
};

/**
 * The base's live view of plugins: each value as the `self.follow` source of a member of `ControlPlugins` (the base
 * keeps it and gives each observer every new one), and the start of the bases' recording.
 */
export type PluginsView = {
	/** The plugins' marks (Chord's `Plugins.state`), followed through a watch: following them reads nothing. */
	readonly marks: FollowAttach<PluginMarks>;
	/**
	 * The last judged discovery's plugin folders (chosen, refused and shadowed, with their manifests and verdicts) and
	 * Chord's problems, as rows: a new value only when a row changed.
	 */
	readonly discovery: FollowAttach<DiscoveryRows>;
	/** The last judged discovery's rows and lookups, with the applied identity (synchronous: never a followed value). */
	rows(): PluginRows;
	/** Which folder each host kind runs under each Chord name, as each kind's baseline and deliveries left it. */
	readonly applied: FollowAttach<AppliedIdentity>;
	/** Each host that runs, with its plugins failing there now. */
	readonly failures: FollowAttach<HostFailures[]>;
	/**
	 * The errors signed-in people's pages hit, each attributed to its plugin (`PageError`, oldest first: the newest 20 a
	 * plugin, its own cleared when an apply's page step publishes its script anew), and how many errors pages or their
	 * bounds dropped. In the server's memory: a restart forgets them.
	 */
	readonly pageErrors: FollowAttach<PageErrorsView>;
	/** The last settled apply (`null` until the first), the record `apply` answers. */
	readonly lastApply: FollowAttach<ApplyRecord | null>;
	/** What committed changes still owe (`OwedState`), apart from the plugins' pending edits: a new value per change. */
	readonly owed: FollowAttach<OwedState>;
	/**
	 * Each listed plugin's switch as the committed switches and the Pi's `pi.json` set it now, whatever is owed or
	 * delivered (`SwitchProjection`): what the Plugins page, `pi-roam plugin list` and the agents' list show, published
	 * at each commit (also one that rolls nothing out) and each installed discovery.
	 */
	readonly projection: FollowAttach<SwitchProjection>;
	/**
	 * The device policy over plugins: whether the owner's plugin roots load (fixed at the start), and what the device
	 * policy's files now would change at the next start (a new value only when that changes).
	 */
	readonly policy: FollowAttach<PluginsPolicy>;
	/**
	 * Starts recording the bases now, if nothing started it (no wait): the marks' `base` names a base edit from then on,
	 * before any apply; a release records nothing.
	 */
	recordBases(): void;
};

/**
 * An apply's result: the rollout as Chord gave it (each host's report, the errors), the base files changed since the
 * start (`restartNeeded`, sorted: the page's, the workers' and the server's base; a restart applies them), whether
 * every base was compared, the apply's record (`ControlPlugins`' `lastApply`, what `pi-roam apply` prints), and the
 * plugins whose manifest changed with it (`manifests`: no host reports those, their code may be as it was).
 */
export type ApplyResult = RolloutResult & {
	readonly restartNeeded: readonly string[];
	readonly comparison: BaseComparison;
	readonly record: ApplyRecord;
	readonly manifests: readonly PluginName[];
};

/**
 * A change of what runs, through `ServerRuntime.plugins.change`: plugins switched on or off, or a plugin source's
 * publication (an install, update, removal or retry). A switch is checked whole at its turn and refused with why
 * (nothing written), or written. A publication's `publish` writes it at its turn, in the server's context: its checks,
 * one transaction over the sources' tables, the links flipped. It answers the repositories it published (only those are
 * owed) and each source's outcome. Every change refused: it throws before any commit (nothing written, nothing owed);
 * nothing to change: it answers `published: []`.
 */
export type PluginChange =
	/** Plugins switched on or off (`SwitchRequest`): checked whole at its turn, refused with why, or written. */
	| { readonly kind: "switch"; readonly request: SwitchRequest }
	| {
			readonly kind: "source";
			readonly sources: readonly { readonly source: PluginSourceKey; readonly repository: string }[];
			publish(context: Context): Promise<SourcePublished>;
	  };

/** A plugin source's publication through the queue (see `PluginChange`). */
export type PublishChange = Extract<PluginChange, { readonly kind: "source" }>;

/** The answer of a change that is never refused: a source change's (it throws instead, nothing written). */
export type SettledAnswer = Exclude<ChangeAnswer, { readonly kind: "refused" }>;

/** What a source change's `publish` did: the repositories it published, and each source's outcome. */
export type SourcePublished = {
	readonly published: readonly string[];
	// A plain array: answered as it is in the change's answer, never copied.
	readonly outcomes: SourceOutcomeEntry[];
	/** The switches committed with it (an install turns on what it brings), for the discovery its rollout makes. */
	readonly switched?: readonly PluginOnOff[];
};

/**
 * What committed changes still owe, as JSON: plugins by name (each owed on or off), repositories (a published one,
 * by its Chord-name prefix, with its source) until a rollout delivers every plugin under it.
 */
export type OwedState = {
	readonly plugins: { readonly [plugin: string]: "on" | "off" };
	readonly repositories: { readonly repository: string; readonly source: PluginSourceKey }[];
};

/** Each listed plugin's switch now, by its name (see `PluginsView.projection`), as JSON. */
export type SwitchProjection = { readonly plugin: PluginName; readonly switch: PluginSwitch }[];

/**
 * The last discovery as `ControlPlugins` shows it: each plugin and each problem, as rows; and per plugin that says so
 * where those it requires come from (`PluginRows.requiresFrom`).
 */
export type DiscoveryRows = {
	plugins: PluginRow[];
	problems: ProblemRow[];
	requiresFrom?: { plugin: PluginPath; root: string; from: RequirementSource[] }[];
};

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
export const ServerRuntime = defineRegistry<never, ServerRuntime>("pi.server-runtime", { version: 1 });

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
	 * said it leaves), also while it closes: what `pi-roam stop` kills when the server does not stop.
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
 * status's pids (`pi-roam stop`) and the apply's workers step use the composed runner.
 */
export const WorkerRunnerWraps = defineRegistry<WorkerRunnerWrap, readonly WorkerRunnerWrap[]>(
	"pi.worker-runner-wraps",
	{ version: 1 },
);

/** Why sessions' workers can't run, by session: what the runner tells people instead of starting them. */
export type WorkerRefusalTable = Readonly<Record<SessionId, MessageData>>;

/**
 * The sessions whose workers can't run until something outside them changes (the server's restart), each with what to
 * tell people: a runner contributes a writable of its table. The route denies people's holds of such a session with that
 * message, so its page says it, and nothing starts its worker again for them meanwhile.
 */
export const WorkerRefusals = defineRegistry<WorkerRefusalTable, WorkerRefusalTable>("pi.worker-refusals", {
	version: 1,
});

/**
 * A hook on each `/chord` link the HTTP component accepts, and on each plugin socket whose handler calls it (the
 * terminals' attach socket): `close` ends the link; the hook returns what to call once the link closed (the sign-in
 * plugin closes the links of a sign-in that ends).
 */
export type LinkOpenedHook = (request: HttpRequest, close: () => void) => (() => void) | undefined;

/** The hooks on accepted links, every contribution called. */
export const LinkOpened = defineRegistry<LinkOpenedHook, LinkOpenedHook>("pi.link-opened", { version: 1 });

/**
 * Plain script a page runs in its head, before the base's own scripts and before its first paint: `always`, on every
 * page (the chrome's theme as this browser last saw it, so the first frame isn't the device's); `signedOut`, only while
 * the page holds no sign-in, where no plugin runs (the host bridge's, so the page's host learns it is signed out; the
 * page then shows itself signed out). The base puts each into every page as a script element of its own, its source
 * verbatim, every `always` one first. Each is a classic script sharing the page's globals: wrap it (an IIFE), so its
 * names meet no other's. It runs for whoever reaches the page, with no principal and no link: no data or secret goes
 * there.
 */
export type PageHeadScript = { readonly source: string; readonly when: "always" | "signedOut" };

/**
 * The scripts of the page's head, in plugin order, composed into the body of the inline script the base puts into every
 * page's head (`src/server.ts`): once when the contributions change.
 */
export const PageHeadScripts = defineRegistry<PageHeadScript, string>("pi.page-head-scripts", { version: 1 });

/**
 * A command the owner's `pi-roam` runs on the server over the data directory's socket (`server.sock`: the control
 * plugin's `stop` and `apply`, the sign-in plugin's `owner-link`). Only the owner's OS user can reach that socket (the
 * directory is private; POSIX only): a command runs for the owner, without a sign-in, for every process of that user
 * (an agent's tools included). `args` are what the command line passed, as JSON (wire input: a command checks them);
 * its answer is sent as JSON.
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
 * The control plugin's answer to the command `apply`: the apply's record and the lines `pi-roam apply` prints as they
 * are. JSON as it crosses the data directory's socket.
 */
export type ApplyAnswer = ApplyRecord & { lines: string[] };

/**
 * The control plugin's answer to the command `plugin-switch` (`pi-roam plugin on|off`): what it prints, a line each,
 * and whether the switch was delivered (`ok`; refused or owed: exit 1). JSON as it crosses the socket.
 */
export type SwitchAnswer = { readonly ok: boolean; readonly lines: string[] };

/**
 * One plugin as `pi-roam plugin list` lists it (and the agents' `list` tool): its name, title and description, where it
 * comes from, its switch (`null`: refused or shadowed), its state on the Plugins page (its kind), the plugins it
 * requires, those of them that don't run as it needs (`needs`), and what each of those lacks (`lacking`).
 */
export type PluginListRow = {
	readonly name: PluginName;
	readonly title: string;
	readonly description: string;
	readonly origin: PluginOrigin;
	readonly switch: PluginSwitch | null;
	readonly state: string;
	readonly requires: PluginName[];
	readonly needs: PluginName[];
	readonly lacking: PluginNeed[];
};

/** The control plugin's answer to the command `plugin-list`: the rows (`--json`) and the lines it prints. */
export type PluginListAnswer = { readonly plugins: PluginListRow[]; readonly lines: string[] };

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
