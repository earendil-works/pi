// The Pi Roam server's bootstrap: everything that must exist before plugins can load, and nothing else.
// `server.sock` is taken first: it is the server's lock; the close releases it last, after the store's close. A failed
// store (`storage_failed`) ends the server: the host closed itself, so it exits non-zero for the supervisor to start it
// again. The base's facet and the route's admission are exported for the test topology (`test/topology.ts`).

import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, realpath, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, extname, join, sep } from "node:path";
import {
	type Address,
	type AdmitSelf,
	allow,
	constant,
	createHost,
	defineFacet,
	deny,
	type Facet,
	type Host,
	type HostError,
	invalid,
	keyedEntries,
	type RegistryTable,
	type RegistryValue,
	translationsFacet,
	type Watchable,
} from "@earendil-works/chord";
import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	withCancel,
	withoutAbortSignal,
} from "@earendil-works/chord/context";
import {
	createHttp,
	Http,
	type HttpError,
	HttpListener,
	type HttpRequest,
	type HttpResponse,
	type ListenAddress,
} from "@earendil-works/chord/http";
import type { JsonValue } from "@earendil-works/chord/json";
import {
	type AppApi,
	CodeCache,
	createPlugins,
	discoverPlugins,
	type FacetCache,
	HostExports,
	type Plugin,
	PluginError,
	type PluginsDiscovery,
	type PluginsError,
	type PluginsState,
	type RolloutStep,
} from "@earendil-works/chord/plugins";
import { type BuildMemo, type PageAssets, pageScripts, WEB_PREFIX, webSurface } from "@earendil-works/chord/surfaces";
import * as v1 from "@earendil-works/pi-roam/v1";
import {
	type EpochMs,
	epochNow,
	epochOf,
	type FailedPlugin,
	type FolderPath,
	type PluginName,
	type PluginPath,
	type PluginsPolicy,
	reportError,
	Server,
	type ServerBase,
	Session,
	until,
} from "@earendil-works/pi-roam/v1";
import * as v1server from "@earendil-works/pi-roam/v1/server";
import {
	LinkOpened,
	type LinkOpenedHook,
	type PageHeadScript,
	PageHeadScripts,
	ServerCommands,
	ServerRuntime,
	SessionAccess,
	type StartedWorker,
	WorkerRefusals,
	type WorkerRunner,
	WorkerRunners,
	type WorkerRunnerWrap,
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
import * as v1worker from "@earendil-works/pi-roam/v1/worker";
import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { acceptInstalls } from "./accepted-installs.ts";
import { APP_PATHS, APP_PREFIX } from "./api/v1/shared/app-prefix.ts";
import { mintedFolder, type PersonId } from "./api/v1/shared/ids.ts";
import {
	callerKey,
	HEAD_SIGNED_OUT,
	INVITE_PATH,
	KINDS,
	type PiRoamPrincipal,
	SERVER,
	SIGN_IN_STORAGE,
	SIGNED_IN_PATH,
	workerPrincipal,
} from "./app.ts";
import { ApplyRecords } from "./apply-records.ts";
import { Applying } from "./applying.ts";
import { BaseRecords, type Bases, INSTALLED_BASES } from "./base-code.ts";
import { baseRoutes } from "./base-routes.ts";
import { sweepCache } from "./cache-sweep.ts";
import { ConfigFiles, configCandidates } from "./config/config-file.ts";
import type { OpenedConfig } from "./config/config-reader.ts";
import { type Listening, PiConfigFile } from "./config/pi-config.ts";
import { CurrentWorkers } from "./current-workers.ts";
import { aboutExcluded, excludedNames } from "./excluded-names.ts";
import {
	checkPluginRoots,
	type FailedStart,
	openPiDirs,
	openPrivateStore,
	type PiDirs,
	privateDirectory,
	serverLog,
	sourceDirs,
	takeStaged,
} from "./files.ts";
import { HOME_SCREEN_HEAD } from "./home-screen-head.ts";
import { HOST_PACKAGES } from "./host-packages.ts";
import { CHECKOUT, PLUGIN_API_FILES, PLUGIN_HOSTS, pluginApi, ROOT, WEB_ENTRY } from "./install.ts";
import { A_DAY, INSTALLABLE_CSP, INSTALLABLE_HEAD, INSTALLABLE_SCRIPT, installableFiles } from "./installable.ts";
import { SignInLinks } from "./links.ts";
import type { ListenHost } from "./listen-hosts.ts";
import { channelName, type ServerAnswer, type ServerStatus, serverSocket, takeSocket } from "./local-socket.ts";
import { refusePreResetData } from "./migrate/pre-reset-check.ts";
import { ObservedPlugins } from "./observed-plugins.ts";
import { pageErrorsFacet } from "./page-errors-server.ts";
import { PageErrorsStore } from "./page-errors-store.ts";
import { pagePluginsFacet } from "./page-plugins-server.ts";
import { type FileTurn, PluginChanges } from "./plugin-changes.ts";
import { type BaseHost, PluginFailures } from "./plugin-failures.ts";
import { pluginRootsToAvoid } from "./plugin-kit/roots.ts";
import { scaffoldPlugin } from "./plugin-kit/scaffold.ts";
import { deniedOf, type PluginPolicy } from "./plugin-policy.ts";
import { PluginsPolicyView } from "./plugin-policy-view.ts";
import { pluginRolloutFacet } from "./plugin-rollout-server.ts";
import { PluginSelection, type SelectionSnapshot } from "./plugin-selection.ts";
import { nodeNpm } from "./plugin-sources/commands.ts";
import { type ContractPackages, contractPackagesIn } from "./plugin-sources/contract-package.ts";
import { sourcesInput } from "./plugin-sources/effective.ts";
import { type CandidateCheck, SourcesBase } from "./plugin-sources/plugin-sources.ts";
import { pluginStateReport } from "./plugin-state-report.ts";
import { fileSwitchesOf, requiredOfRows, switchOf } from "./plugin-switches.ts";
import { requiredFailed, requiredPlugins, requiredVerdict } from "./required-plugins.ts";
import { rgbTokens } from "./rgb-tokens.ts";
import { ownRootsOf, rootSetOf, type ShippedRoot } from "./root-set.ts";
import { RouteRecovery } from "./route-recovery.ts";
import { SelectionHook } from "./selection-hook.ts";
import { PluginStateStore, readSelectionStore, servePluginStateStore } from "./selection-store.ts";
import { admittedSources, admittedVerdicts } from "./source-admission.ts";
import { type StartCheck, startCheck } from "./start-check.ts";
import thingsServerFacet from "./things/server.ts";
import { workerContracts } from "./worker-contracts.ts";

/** What the server's start takes. */
export type ServerOptions = {
	/** The Pi's directories (`files.ts`): each opened private at the start; the server's own files in `data`. */
	readonly dirs: PiDirs;
	/** This device's home folder (`~` there): `os.homedir()` unless given. */
	readonly home?: string;
	/**
	 * The device policy over plugins, compiled once before the start (`pluginPolicyOf`): which plugin roots load, the
	 * admin's sources and the gate on the owner's. It holds for the server's life; an edit of the device policy shows
	 * what a restart would change (`ServerRuntime.plugins.policy`).
	 */
	readonly policy: PluginPolicy;
	/**
	 * Pi Roam's shipped plugin roots (its own, or a test's copy, kept links or `shipped` root): first, required (a
	 * plugin of them failing fails the start), Pi's own (`"earendil"`). The rest of the root set (`root-set.ts`) is the
	 * device policy's folders of repositories, the plugin sources' links, a test's own roots, then the owner's two roots
	 * (`dirs.plugins`, the Pi's own then the family's, one stack: the Pi's own copy of a name shadows the shared one's).
	 */
	readonly shipped: readonly ShippedRoot[];
	/** Whether the shipped roots are an installed release's: listed once, never watched (Chord infers nothing). */
	readonly installed?: true;
	/** A test job guards this built-in root against edits: list once, without changing its source selection policy. */
	readonly fixedBuiltIns?: string;
	/** A test server's own roots (`testServer({ plugins })`): required, the owner's. */
	readonly tested?: readonly string[];
	/**
	 * The built-ins a test helper's server runs without, by manifest name (`testServer`'s `leaveOut` and the folders a
	 * `builtIn` copy lacks; `starting` likewise): not required, and skipped where a required plugin requires them
	 * (`required-plugins.ts`).
	 */
	readonly omitted?: ReadonlySet<PluginName>;
	/**
	 * What an apply compares of the bases (`base-code.ts`): a checkout's records, with `bootstrap` the server's start
	 * script (`bin.ts` for `pi-roam server`, `SERVER_MODULE` for a server in a test's process); none in a release.
	 */
	readonly bases: { readonly kind: "recorded"; readonly bootstrap: string } | { readonly kind: "installed" };
	/**
	 * The config, opened before the start (`openConfig`): the server owns its reader from the call on (its close, or a
	 * failed start, closes it).
	 */
	readonly config: OpenedConfig;
	/** The port it listens on (0: a free one). */
	readonly port: number;
	/**
	 * The address it listens on: `127.0.0.1` (the default) or `0.0.0.0` (every IPv4 interface, loopback included, so the
	 * owner link and the relays' loopback requests still reach it). Admission is the same either way: a request on
	 * another interface is admitted only for an allowed host name (`Http`'s `hosts`), never as local.
	 */
	readonly host?: ListenHost;
	/**
	 * Host names admitted for this server's life besides the plugins' (the start's `--public-host`): lowercase, as a
	 * browser sends them in `Host`. They are no public address: invite links don't open there.
	 */
	readonly publicHosts?: readonly string[];
	/** Keeps the port it listens on (a picked one), before its status says it runs. */
	readonly keepPort?: (port: number) => Promise<void>;
	/** How a session's worker process starts. */
	readonly worker: { readonly entry: string; readonly execArgv: readonly string[] };
	/** How long a worker idles before it stops itself: 5 minutes by default. */
	readonly workerIdleMs?: number;
	/** Pi Roam's version, for the command's `status`. */
	readonly version: string;
	/** Which build of it runs, for the command's `status`; none in a checkout. */
	readonly build?: string | null;
	/** Where its host records telemetry (none by default): a test server's in-memory recorder, for counted work. */
	readonly telemetry?: TelemetryContext;
	/** Facets of the server's own besides the base's, loaded with them (the memory test's telemetry ingest). */
	readonly facets?: readonly { readonly name: string; readonly facet: Facet<PiRoamPrincipal> }[];
	/**
	 * Page bases kept across the servers of the process (`testServer`'s: one memo per test process over the checkout);
	 * without one, the server builds its own (Chord's decision "A build memo for test harnesses").
	 */
	readonly memo?: BuildMemo;
	/**
	 * Plugin facets kept across the test run's processes (`testServer`'s, when the run made one); without one, the server
	 * builds every facet (Chord's decision "A facet build cache for test harnesses").
	 */
	readonly facetCache?: FacetCache;
	/** The server facets' compiled code, shared by a test run. Without one, this Pi's own, as for its workers. */
	readonly codeCache?: CodeCache;
	/**
	 * The host packages' names plugin builds check ES imports against (a test harness's, shared by its process's
	 * servers); the server's own over `PLUGIN_HOSTS` when absent.
	 */
	readonly hostExports?: HostExports;
	/**
	 * The API plugins build against: where `@earendil-works/pi-roam/v1/<plugin>` contracts come from. Unless given, each
	 * plugin's from the Pi Roam it was written for (`plugin-sources/contract-package.ts`). A test server gives this Pi
	 * Roam's, or a copy's whose built-in plugins are a copy.
	 */
	readonly api?: AppApi;
	/**
	 * What ends the server's process: the owner's stop (`stopped`: close, exit 0), a restart server code asked for
	 * (`restart`: close, exit `RESTART_EXIT`, so a supervisor starts it again at once), or a failed store (`failed`:
	 * close, exit non-zero, so a supervisor starts it again after a wait). Also asked while the server starts.
	 */
	readonly onStop: (end: ServerEnd) => void;
	/** Whether a supervisor runs this server, so the exit `onStop` makes for a `restart` starts it again. */
	readonly supervised: boolean;
	/** The starts that died before this one served (`ServerRuntime.failedStarts`): its supervisor's, else none. */
	readonly failedStarts: readonly FailedStart[];
	/** Where it fetches live model catalogs (`ServerRuntime.modelCatalogOrigin`; `null`: none). */
	readonly modelCatalogOrigin: string | null;
	readonly onError: (error: ServerError) => void;
};

/**
 * Why the server ends: the owner stopped it, server code asked for a restart (`ServerRuntime.restart`), or its store
 * failed (the host closed itself, Chord design §3).
 */
export type ServerEnd =
	| { readonly kind: "stopped" }
	| { readonly kind: "restart" }
	| { readonly kind: "failed"; readonly error: unknown };

/** What the server reports in the background. */
export type ServerError =
	| { readonly kind: "host"; readonly error: HostError }
	| { readonly kind: "http"; readonly error: HttpError }
	| { readonly kind: "plugins"; readonly error: PluginsError }
	/**
	 * A plugin that isn't required failed at the start on the server (its build, evaluation or setup) or in the page's
	 * first build: left out, told once. `plugin`: its manifest's name (none for a folder without an accepted manifest);
	 * `path`: its Chord name.
	 */
	| {
			readonly kind: "plugin_failed";
			readonly host: BaseHost;
			readonly plugin: PluginName | undefined;
			readonly path: PluginPath;
			readonly lines: readonly string[];
	  }
	/** A plugin's web facet failed to load in an owner's page (its script threw there): once per new failure. */
	| { readonly kind: "web_plugin_failed"; readonly error: FailedPlugin }
	/** A person's page hit an error new there (`page-errors-store.ts`): its line, once per new error. */
	| { readonly kind: "page_error"; readonly error: string }
	/** A base did not build (the page's) or scan (the server's, the workers'): not compared until it does. */
	| { readonly kind: "base"; readonly base: ServerBase; readonly error: unknown }
	/** The last apply's record could not be read at the start (taken as none) or written after an apply. */
	| { readonly kind: "apply_record"; readonly error: unknown }
	/** An apply still in flight after another minute: what it waits on, since when. */
	| { readonly kind: "apply_waiting"; readonly error: string }
	/** A plugin source's command failed (its output, for the log) or its copies' sweep left a copy for the next start. */
	| { readonly kind: "sources"; readonly error: string };

/** A running server. */
export type RunningServer = {
	readonly dataDir: string;
	readonly port: number;
	readonly host: ListenHost;
	readonly runtime: ServerRuntime;
	/** The runner the base uses: the one runner with the plugins' wraps composed over it. */
	readonly runner: UsedRunner;
	/** The plugins' marks (`dirty`, ...): what a test or a tool waits on before an apply. */
	readonly plugins: Watchable<PluginsState>;
	/** Closes everything it opened, the data directory's socket last; a second call waits for the first. */
	close(context: Context): Promise<void>;
};

/** How long a worker idles before it stops itself, by default. */
export const IDLE_MS = 5 * 60_000;

/** This module: the start script of a server in a test's process (`ServerOptions.bases`'s `bootstrap`). */
export const SERVER_MODULE = import.meta.filename;

/** No plugin excluded: before the plugins exist. */
const NO_NAMES: ReadonlySet<PluginName> = new Set();

/** Starts the server: resolves once its plugins are loaded and it listens; a failure closes what it opened. */
export async function startServer(options: ServerOptions, context: Context): Promise<RunningServer> {
	const { reader } = options.config;
	const answering: Answering = {
		status: { kind: "starting" },
		failing: () => [],
		host: undefined,
		runner: undefined,
		applying: undefined,
	};
	// This device's home as given: the one the policy's folder labels were made with (`serve` compiles with it).
	const givenHome = options.home ?? homedir();
	let dirs: PiDirs;
	let home: FolderPath;
	let taken: Awaited<ReturnType<typeof takeSocket>>;
	try {
		// The owner's plugin roots the device policy lets load are checked before anything is made; the others never.
		dirs = await openPiDirs(options.dirs, ownRootsOf(options.policy, options.dirs.plugins));
		home = await homeFolder(givenHome);
		taken = await takeSocket(serverSocket(dirs.data), context, (request) => answer(request, answering, context));
	} catch (error) {
		reader.close();
		throw error;
	}
	const dataDir = dirs.data;
	if (taken.kind === "held") {
		reader.close();
		// On Windows any local user may hold the pipe's name (`local-pipe.ts`): the person reads which name it is.
		const pipe =
			process.platform === "win32" ? `, or another process holds ${channelName(serverSocket(dataDir))}` : "";
		throw new Error(`pi-roam: another server runs on ${dataDir}${pipe}`);
	}
	const { socket } = taken;
	// What the start does now, for the status (`pi-roam start` prints each new one): value-free, a step that may take
	// long.
	const startStep = (step: string): void => {
		answering.status = { kind: "starting", step };
	};
	// The reader closes after the host whose objects follow it, right before the socket is released.
	const closers: ((context: Context) => Promise<void> | void)[] = [() => socket.release(), () => reader.close()];
	let closing: Promise<void> | undefined;
	const close = (ctx: Context): Promise<void> => {
		closing ??= closeAll(closers, ctx);
		return closing;
	};
	// The scripts of a page with no sign-in, read at each page request once the plugins loaded: a page asked for before
	// waits (else it would go out without them, and a signed-out page would stay silent to its host).
	const pageHeadScripts = Promise.withResolvers<{ readonly value: string }>();
	// No page may be waiting when a start fails: its rejection is then nobody's, and no unhandled one.
	pageHeadScripts.promise.catch(() => {});
	try {
		// Data staged to replace this Pi's (a restore's) is taken before anything opens it.
		startStep("taking staged data");
		await takeStaged(dataDir);
		// A pre-reset build's data would get the reset's store schema at its first open, and open in neither build.
		refusePreResetData(dataDir);
		await privateDirectory(join(dataDir, "server"));
		const { policy } = options;
		const sourcesRoot = sourceDirs(dataDir).sources;
		// Shipped, the device policy's folders, the sources' links, a test's own, the owner's (target §21); each plugin's
		// source and origin by its root, in the sources root by its link as the list names it now. The owner's roots as
		// the Pi names them: discovery follows a link's target at each listing, and so does the root set (`resolve`).
		const rootSet = rootSetOf({
			policy,
			// A shipped root that isn't there keeps its path: discovery reports it missing, and the required set refuses
			// the start for it by name ("lists none of Pi's plugins").
			shipped: await Promise.all(
				options.shipped.map(async (root) => ({ ...root, path: await realpath(root.path).catch(() => root.path) })),
			),
			installed: options.installed === true,
			tested: await Promise.all((options.tested ?? []).map((path) => realpath(path))),
			ownRoots: dirs.plugins,
			sourcesRoot,
			links: () => sources.list,
		});
		const { roots } = rootSet;
		// The owner's plugin roots the device policy lets load: made when missing, checked before each apply.
		const ownRoots = ownRootsOf(policy, dirs.plugins);
		for (const path of ownRoots) await madeRoot(path);
		// A root that is another's folder refuses the start here, with its place and why (`UntrustedFolder`).
		await rootSet.resolve(context);
		const storeFile = join(dataDir, "server", "store.sqlite");
		const contracts = contractPackagesIn(dataDir, (line) => options.onError({ kind: "sources", error: line }));
		// The plugin sources' links made to match the records before discovery (read below Chord: the store is closed).
		const sources = new SourcesBase({
			root: sourcesRoot,
			copies: sourceDirs(dataDir).copies,
			home,
			version: options.version,
			kinds: Object.keys(KINDS),
			hostPackages: HOST_PACKAGES,
			npm: nodeNpm(),
			contracts,
			// The device policy's sources and its gate on the owner's.
			policy: sourcesInput(policy),
			config: reader,
			// The other plugin roots' real paths, which no folder source may lie in or around; a root that isn't there (an
			// owner's folder never made) holds nothing a folder source could overlap.
			roots: await realPaths(roots.flatMap(({ path }) => (path === sourcesRoot ? [] : [path]))),
			piFile: join(dirs.config, "pi.json"),
			log: (line) => options.onError({ kind: "sources", error: line }),
			step: startStep,
		});
		// Every call into the plugins component goes through this one, so `ControlPlugins` sees every discovery.
		const selection = new PluginSelection(
			roots.map(({ path, required, origin, layer, installed }) => ({
				path,
				required,
				origin,
				layer,
				installed: installed === true,
			})),
			(plugin) => rootSet.originOf(plugin),
			options.version,
		);
		// The plugins Pi can't run without, and what they require: judged at each discovery; a refusal fails it.
		const required = requiredPlugins(policy, rootSet, options.omitted);
		startStep("preparing the plugin sources");
		const stored = readSelectionStore(storeFile);
		// Every root discovered and judged as the next discovery will be, nothing taken by it; the roots resolved once,
		// after the listing, for the root set and the selection alike.
		const judgedNow = async (ctx: Context) => {
			const listed = await discoverPlugins(roots, { kinds: Object.keys(KINDS) }, ctx);
			return selection.judge(listed, ctx, await rootSet.judging(listed, ctx));
		};
		// The start's candidate check over the device policy's provisional links: every root discovered and judged as the
		// first discovery will be, the required set over it.
		const check: CandidateCheck = async (ctx) => {
			const snapshot = await judgedNow(ctx);
			// Made by the sources' prepare, before it checks.
			const realSources = await realpath(sourcesRoot);
			const refused = new Map<string, string>();
			for (const { candidate, verdict } of snapshot.verdicts)
				if (candidate.plugin.root === realSources && verdict.kind === "refused")
					refused.set(candidate.plugin.name.split("/")[0] ?? "", verdict.reason);
			// The required set over the plugins the selection would load: an owner's source the device policy doesn't admit
			// satisfies no requirement. It is no refused link: it stays linked, refused by the selection, until admitted.
			const judged = requiredVerdict(required, admittedSources(snapshot, rootSet, policy), policy, { kind: "all" });
			return { refused, required: judged.kind === "refused" ? judged.error.problems : [] };
		};
		await sources.prepare(stored, options.config.boot, check, context);
		const realSources = await realpath(sourcesRoot);
		startStep("opening the store");
		const store = await openPrivateStore(storeFile, context);
		closers.push((ctx) => store.close(ctx));
		const listen: Listening = {
			host: options.host ?? "127.0.0.1",
			port: options.port,
		};
		// Chord retries a listen that failed; a start does not wait for a port: its first failure ends the start.
		const unheard = Promise.withResolvers<never>();
		unheard.promise.catch(() => {});
		let starting = true;
		// The plugins excluded on purpose, read at each report from the installed discovery (once the plugins exist): what
		// other plugins contribute to their registries or wait for of their types is expected, never reported.
		let excluded = (): ReadonlySet<PluginName> => NO_NAMES;
		const host = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: SERVER,
			// One person, one caller on every device.
			principalKey: callerKey,
			store,
			...(options.telemetry === undefined ? {} : { telemetry: options.telemetry }),
			onError: (error) => {
				if (starting && error.kind === "activation_failed" && error.object === HttpListener.name) {
					unheard.reject(listenFailed(listen, error.failure.error.cause));
					return;
				}
				if (aboutExcluded(error, excluded())) return;
				options.onError({ kind: "host", error });
				if (error.kind === "storage_failed") options.onStop({ kind: "failed", error: error.error });
			},
		});
		closers.push((ctx) => host.close(ctx));
		// The composed hook, read at each link (a read composes the current table).
		let linkOpened: { readonly value: LinkOpenedHook } | undefined;
		// Every signed-in person's open links, by sign-in: recorded before the hooks run.
		const signInLinks = new SignInLinks();
		const http = createHttp(
			host,
			{
				listen,
				closeTimeout: HTTP_CLOSE_MS,
				mirror: { prefix: APP_PREFIX, covers: APP_PATHS },
				links: {
					path: "/chord",
					opened: (request, authenticated, closeLink) => {
						// Chord's option is not generic in the principal; Pi Roam's authenticators answer `PiRoamPrincipal`s.
						const principal = authenticated as PiRoamPrincipal;
						// A person's link carries its sign-in: recorded first, so a revoke from now on closes it. One
						// without (no sign-in plugin issued it) could never be closed by a revoke: it is refused.
						let dropped: (() => void) | undefined;
						if (principal.kind === "person") {
							if (principal.signIn === undefined) {
								closeLink();
								return undefined;
							}
							dropped = signInLinks.record(principal.signIn, closeLink);
						}
						const end = linkOpened?.value(request, closeLink);
						if (dropped === undefined) return end;
						return () => {
							dropped();
							end?.();
						};
					},
				},
				onError: (error) => options.onError({ kind: "http", error }),
			},
			context,
		);
		// Closed before the host: it drains the requests the host's close would seal.
		closers.push((ctx) => http.close(ctx));
		// Each running host's current failures, and the last apply's record (read now: the next one's number follows it).
		// The plugins' rows once they exist: a failure is named by its manifest.
		let nameOf = (_path: PluginPath): PluginName | undefined => undefined;
		const failures = new PluginFailures((host, { plugin: path, lines }) =>
			options.onError({ kind: "plugin_failed", host, plugin: nameOf(path), path, lines }),
		);
		answering.failing = () => failures.failingNow().map((path) => nameOf(path as PluginPath) ?? path);
		const records = await ApplyRecords.open(dataDir, (error) => options.onError({ kind: "apply_record", error }));
		closers.push(() => records.written());
		// Which plugins load: judged at each discovery before Chord installs it. The switches as the start read them: the
		// app's (the selection store), the Pi's pi.json, the device policy's deny.
		// The root set follows the owner's roots' targets as discovery does: resolved again before each judgement.
		const judged = {
			judge: async (discovery: PluginsDiscovery, ctx: Context) => {
				// The roots resolved once, for the root set and the selection alike; a root moved since the listing refuses it.
				return selection.judge(discovery, ctx, await rootSet.judging(discovery, ctx));
			},
			adopt: (snapshot: SelectionSnapshot) => {
				rootSet.adopt(snapshot.discovery);
				selection.adopt(snapshot);
			},
		};
		const hook = new SelectionHook(
			judged,
			{
				denied: deniedOf(policy),
				file: fileSwitchesOf(options.config.boot),
				switches: stored.switches,
			},
			{
				// An owner's source the device policy doesn't admit, and a folder named like a source's link, never load.
				sources: async (snapshot) => admittedSources(snapshot, rootSet, policy),
				required: async (snapshot, scope) => {
					const verdict = requiredVerdict(required, snapshot, policy, scope);
					if (verdict.kind === "refused") throw verdict.error;
					return verdict.required;
				},
			},
		);
		const plugins = new ObservedPlugins(
			createPlugins(
				{
					roots:
						options.fixedBuiltIns === undefined
							? roots
							: roots.map((root) => (root.path === options.fixedBuiltIns ? { ...root, installed: true } : root)),
					select: hook.select,
					api: options.api ?? pluginApi(contracts.packageFor),
					kinds: KINDS,
					// Where the page surface serves the plugins' web assets (a `?url` import, a stylesheet's `url()`).
					publicPath: `${WEB_PREFIX}assets/`,
					...(options.facetCache === undefined ? {} : { cache: options.facetCache }),
					// The API modules answer their names (bundling `/v1/server` to read them took about 260 ms, `/v1/worker` about
					// 180 ms at the first worker start); `/v1/worker` is loaded for this alone (about 8 MB, once).
					hostExports: options.hostExports ?? new HostExports(PLUGIN_HOSTS, NAMED_MODULES),
					codeCache: options.codeCache ?? new CodeCache(join(dirs.cache, "v8")),
					onError: (error) => options.onError({ kind: "plugins", error }),
				},
				context,
			),
			failures,
			hook,
		);
		closers.push(() => plugins.close());
		excluded = () => new Set(excludedNames(plugins.rows().all));
		nameOf = (path) => plugins.rows().byPath(path)?.manifest?.name;
		// The server's own work after the start (the page's build, the bases' scans): it ends at the close.
		const own = withCancel(withoutAbortSignal(context));
		closers.push(() => own.cancel(new Error("pi-roam: the server closed")));
		const stable = await pageAssets();
		const stylesheets = pageStylesheets(stable);
		// The page's base bundle is built at the first page request or apply, whichever comes first.
		const web = webSurface<PiRoamPrincipal>(
			{
				plugins,
				memo: options.memo,
				entry: WEB_ENTRY,
				paths: ["/", "/*"],
				page: async (request, assets) =>
					pageHtml(request.nonce, assets, stylesheets, (await pageHeadScripts.promise).value),
				// The page, its scripts and assets load signed out: a navigation or a `<script src>` carries no token.
				// Page code and plugin names are no secret; every piece of data flows over the authenticated link only.
				public: true,
			},
			own.context,
		);
		// Before the plugins' close (closers run last first): a build under way stops, its child killed.
		closers.push(() => web.close());
		// The errors people's pages hit, each mapped through the published scripts to its plugin's files.
		const pageErrors = new PageErrorsStore({
			position: (url, line, column, fn) => web.pagePosition(url, line, column, fn),
			nameOf: (path) => nameOf(path),
			log: (line) => options.onError({ kind: "page_error", error: line }),
		});
		const bases: Bases =
			options.bases.kind === "installed"
				? INSTALLED_BASES
				: new BaseRecords(
						{
							plugins,
							page: { entry: WEB_ENTRY, build: () => web.build() },
							bootstrap: options.bases.bootstrap,
							worker: options.worker,
							// The process clock's origin: when this process started, as ms since the epoch.
							loadedAt: epochOf(performance.timeOrigin),
							report: (base, error) => options.onError({ kind: "base", base, error }),
						},
						own.context,
					);
		const used = usedRunner(host, context);
		// Each session's current worker, for the sessions plugin's report fence.
		const current = new CurrentWorkers();
		const sessions = host.route(
			Session,
			{
				// Admission decides; a worker never reaches another session's worker.
				authorize: () => true,
				admit: admitRoute,
				// Through the recovery: a restart the runner asks waits for the start the route resolves, and runs once
				// that start settled (its link greeted, or its start failed, was refused or closed first), against that
				// start only. The route must await `recovery.resolve`'s own promise: no `async` wrapper here, or the
				// recovery's reaction to it would run before the route's.
				resolve: (address, routing) =>
					recovery.resolve(address, async () => {
						const started = await startWorker(used, address, routing);
						return {
							...current.track(address.params.session, started.link),
							principal: workerPrincipal(address.params.session),
							trusted: true,
							// On the runner's own object: its `refused` may be a method.
							refused: () => started.refused(),
						};
					}),
			},
			context,
		);
		const recovery = new RouteRecovery(sessions);
		// The runner is read when its step runs: the server step may have reloaded the runner plugin or a wrap's.
		const workers: RolloutStep = {
			name: "workers",
			kinds: ["worker"],
			// The runner ships the current set itself (`workerScripts`): a start reads it too.
			reload: async (_built, stepContext) => {
				const runner = await used.now(stepContext);
				return runner === undefined ? { hosts: [] } : runner.reload(stepContext);
			},
		};
		// The bases recorded first (the answer covers every base file saved before the call), then one
		// build and rollout at a time (Chord's `Plugins.apply`): the server, the workers, then the page.
		const applying = new Applying(
			{
				plugins,
				bases,
				steps: () => ({ server: plugins.step("server", host), workers, web: web.step("web") }),
				records,
				failures,
				pageErrors,
				prepare: async (ctx) => {
					await reader.reconcile(ctx);
					await checkPluginRoots(ownRoots);
				},
				acceptInstalls: (ctx) => acceptInstalls(plugins, ctx),
				delivered: (delivery) => plugins.applied.delivered(delivery, Object.keys(KINDS), plugins.rolledNames()),
				onWaiting: ({ on, since }) =>
					options.onError({
						kind: "apply_waiting",
						error: `an apply waits on ${on} since ${new Date(since).toISOString()}`,
					}),
			},
			own.context,
		);
		answering.applying = applying;
		// The changes of what runs, Apply among them, one at a time; their turns start once the plugins loaded.
		const changes = new PluginChanges(own.context);
		// What the device policy's files now would change at the next start, and their report for every generation.
		const policyView = new PluginsPolicyView({
			policy,
			places: reader.adminPlaces,
			// The home its start compiled the policy with: the labels of its folders the same.
			home: givenHome,
			config: reader,
			listed: { has: (name: PluginName) => plugins.rows().byName(name) !== undefined },
		});
		closers.push(() => policyView.close());
		// The sources' startup commit is the queue's first turn: it runs once the plugins loaded, before anything else.
		changes.change(sources.startupChange(), own.context).catch((error: unknown) => {
			// The server closed during the commit (or as its answer came): it is cancelled, not failed.
			if (own.context.abortSignal?.aborted === true) return;
			options.onError({
				kind: "sources",
				error: `the startup commit failed: ${error instanceof Error ? error.message : String(error)}`,
			});
		});
		let listening: ListenAddress | undefined;
		const runtime: ServerRuntime = {
			config: reader,
			dataDir,
			stateDir: dirs.state,
			cacheDir: dirs.cache,
			modelCatalogOrigin: options.modelCatalogOrigin,
			home,
			machine: { user: userInfo().username, hostname: hostname() },
			host,
			store,
			sessions: recovery.handle,
			worker: { ...options.worker, contracts: workerContracts() },
			workerIdleMs: options.workerIdleMs ?? IDLE_MS,
			// Through the observed `scripts` until the workers' baseline is recorded: a first set whose requester went
			// before it was recorded (Chord finishes it in its own context) is recorded by the next take.
			workerScripts: async (ctx) =>
				(plugins.applied.has("worker") ? plugins.current("worker") : undefined) ??
				(await plugins.scripts("worker", ctx)),
			excluded: () => excludedNames(plugins.rows().all),
			listening: () => listening,
			apply: (ctx) => {
				contracts.askAgain();
				return changes.apply(ctx);
			},
			plugins: {
				marks: plugins.marks,
				discovery: plugins.discoveryRows.attach,
				rows: () => plugins.rows(),
				applied: plugins.applied.followed.attach,
				failures: failures.followed.attach,
				pageErrors: pageErrors.followed.attach,
				lastApply: records.followed.attach,
				owed: changes.owed.attach,
				projection: changes.projection.attach,
				policy: policyView.attach,
				recordBases: () => bases.record(),
				change: changes.change.bind(changes),
				recheck: (key, ctx) => {
					contracts.askAgain();
					return changes.recheck(key, ctx);
				},
				writtenFor: async ({ plugin, root }) => {
					const found = outsidePlugins(plugins).find((each) => each.name === plugin && each.root === root);
					return found === undefined ? null : contracts.shown(found.dir, found.repo);
				},
				sources,
			},
			workerReported: (session, report) => failures.worker(session, report),
			currentWorker: (session) => current.of(session),
			runner: (ctx) => used.now(ctx),
			supervised: options.supervised,
			stop: () => options.onStop({ kind: "stopped" }),
			restart: () => options.onStop({ kind: "restart" }),
			// The device policy's file first: a start it would refuse is no restart, whatever the checkout; and again once the
			// checkout's check answered (seconds), with every state of the file since judged.
			startCheck: async (ctx) => {
				ctx.abortSignal?.throwIfAborted();
				const before = policyCheck(policyView.value);
				if (before !== undefined) return before;
				const checkout = await startCheck(CHECKOUT, ctx);
				const after = await awaitWithContext(policyView.settled(), ctx);
				ctx.abortSignal?.throwIfAborted();
				return policyCheck(after) ?? checkout;
			},
			failedStarts: options.failedStarts,
			log: serverLog(dirs.state),
			closeLinks: (signIn) => signInLinks.close(signIn),
			nameLinks: (names) => nameLinks(host, names, own.context),
			newPlugin: async (request, ctx) => {
				// One name rule: a name any plugin of this Pi has, a source's, a root's or a built-in's, is taken.
				if (plugins.rows().byName(request.name) !== undefined)
					throw invalid("args", `${request.name} is a plugin of this Pi already: pick another name`);
				const avoid = await pluginRootsToAvoid(dirs, policy, ctx);
				const roam = { kind: "published", root: ROOT, version: options.version } as const;
				return scaffoldPlugin(request, home, roam, avoid, ctx);
			},
		};
		const core = [
			{ name: "chord.http", facet: http.facet },
			{ name: "chord.web", facet: web.facet },
			{ name: "pi.page", facet: pageFacet(stable) },
			{ name: "pi.server", facet: serverCoreFacet(runtime) },
			// For the pages a plugin makes on the server (the sign-in plugin's for a home screen): in the reader's language.
			{ name: "chord.translations", facet: translationsFacet<PiRoamPrincipal>() },
			{
				name: "pi.page-plugins",
				facet: pagePluginsFacet(failures, (error) => options.onError({ kind: "web_plugin_failed", error })),
			},
			{ name: "pi.plugin-rollout", facet: pluginRolloutFacet(changes) },
			{ name: "pi.page-errors", facet: pageErrorsFacet(pageErrors) },
			{ name: "pi.things", facet: thingsServerFacet },
			{ name: "pi.signed-in", facet: SIGNED_IN },
			...(options.publicHosts === undefined || options.publicHosts.length === 0
				? []
				: [{ name: "pi.start-hosts", facet: startHostsFacet(options.publicHosts) }]),
			...(options.facets ?? []),
		];
		startStep("building and reading the plugins");
		// The server's set is built and its discovery judged before anything loads: every host-lifetime object reads the
		// judged rows from its activation on. A first judgement that failed fails the start ("pi-roam: the plugins could
		// not be read: …"). A first judgement or load that fails with the device policy's provisional copies linked marks
		// them failed to load: the next start serves their earlier copies (design step 9).
		const loaded = await (async () => {
			await plugins.scripts("server", context);
			startStep("loading the plugins");
			return plugins.load(host, { kind: "server", core, modules: SERVER_MODULES }, context);
		})().catch(async (error: unknown) => {
			await sources.markLoadFailed();
			// A required plugin that failed is named by its manifest; the required set's refusal passes as it is.
			throw error instanceof PluginError
				? requiredFailed(error, (path) => plugins.rows().byPath(path)?.manifest?.name)
				: error;
		});
		await sources.bind(
			{
				store: await host.get(PluginStateStore, {}, context),
				change: changes.change.bind(changes),
				// Every folder discovery found owns its path, whether it loads or not: chosen, excluded and shadowed alike.
				plugins: () => {
					const { plugins: chosen, excluded, shadowed } = plugins.discovery;
					return [...chosen, ...excluded.map(({ plugin }) => plugin), ...shadowed.map(({ plugin }) => plugin)];
				},
				candidates: () => plugins.snapshot.verdicts.map(({ candidate }) => candidate),
				// The required set as the batch would leave it, over the plugins the selection would load (an owner's source the
				// device policy doesn't admit satisfies nothing): the discovery's problems under a changed link no longer count.
				required: (verdicts, links) => {
					const { discovery } = plugins.snapshot;
					const problems = discovery.problems.filter(
						({ root, entry }) => root !== realSources || entry === undefined || !links.has(entry),
					);
					const admitted = admittedVerdicts(verdicts, rootSet, policy, links);
					const projected = { discovery: { ...discovery, problems }, verdicts: admitted };
					const verdict = requiredVerdict(required, projected, policy, { kind: "all" });
					return verdict.kind === "refused" ? verdict.error.problems : [];
				},
				marks: plugins.marks,
				rows: () => plugins.rows(),
				discovered: async (ctx) => {
					const { rows, verdicts } = admittedSources(await judgedNow(ctx), rootSet, policy);
					return { rows, candidates: verdicts.map(({ candidate }) => candidate) };
				},
				switches: () => {
					const inputs = { ...hook.inputs, required: requiredOfRows(plugins.rows().all) };
					return (name, byDefault) => switchOf(name, { default: byDefault }, inputs);
				},
			},
			context,
		);
		changes.bind({
			applying,
			applied: plugins.applied,
			rows: () => plugins.rows(),
			selection: hook,
			// The store held for the write alone (a root scope): no reference outlives the turn.
			write: async (switches, ctx) => {
				await host.root(
					async (scope) => (await scope.get(PluginStateStore, {})).switch({ switches: [...switches] }, scope),
					ctx,
				);
			},
		});
		// `pi.json`'s `plugins.off` and `plugins.on` live: each state the reader publishes queues a turn, which takes the
		// newest generation then (the start's first), reports its entries and rolls out what they changed.
		const fileTurn = (): FileTurn | undefined => {
			const state = reader.state(PiConfigFile);
			if (state === undefined) return undefined;
			return {
				generation: state.generation,
				file: fileSwitchesOf(state),
				report: (switches) => reader.report(PiConfigFile.name, pluginStateReport(state, switches)),
			};
		};
		const queueFileTurn = () =>
			void changes.config(fileTurn, own.context).catch((error: unknown) => {
				// The server's close ends a turn still queued: nothing to say then.
				if (own.context.abortSignal?.aborted !== true)
					reportError("pi-roam: pi.json's plugins", error, own.context);
			});
		const piFile = await reader.attach(PiConfigFile)({ advance: queueFileTurn, end: () => {} }, own.context);
		closers.push(() => piFile?.detach());
		queueFileTurn();
		failures.serverStarted(loaded);
		reader.declarations(await host.registry(ConfigFiles, context), own.context);
		await policyView.start(own.context);
		// Each installed discovery reports the device policy again (a denied name may match a plugin now, or no more) and
		// publishes the switch projection over its listed plugins.
		const discovered = plugins.discoveryRows.attachNow({
			advance: () => {
				policyView.discovered();
				changes.discovered();
			},
			end: () => {},
		});
		closers.push(() => discovered.detach());
		linkOpened = await host.registry(LinkOpened, context);
		const head = await host.registry(PageHeadScripts, context);
		// Its registries read now: a status while the host closes (which refuses reads) still names the workers.
		await used.now(context);
		answering.runner = used;
		startStep("listening");
		listening = await Promise.race([http.listening(context), unheard.promise]);
		await options.keepPort?.(listening.port);
		reader.listening({ host: listen.host, port: listening.port });
		// Pages go out once nothing of the start can fail: one served earlier would be a failed start's.
		pageHeadScripts.resolve(head);
		starting = false;
		answering.status = {
			kind: "running",
			port: listening.port,
			host: listen.host,
			publicHosts: options.publicHosts ?? [],
			version: options.version,
			build: options.build ?? null,
			startedAt: epochNow(),
			failedStarts: options.failedStarts,
		};
		answering.host = host;
		// Nobody waits for it, and it never fails.
		void sweepCache(dirs.cache, own.context.abortSignal);
		keepContracts(contracts, plugins, changes, own.context).catch((error: unknown) => {
			if (own.context.abortSignal?.aborted !== true) reportError("pi-roam: plugins' contracts", error, own.context);
		});
		return {
			dataDir,
			port: listening.port,
			host: listen.host,
			runtime,
			runner: used,
			plugins: plugins.state,
			close,
		};
	} catch (error) {
		// A page waiting for the plugins' scripts ends with the start.
		pageHeadScripts.reject(error);
		await close(context);
		throw error;
	}
}

/** Every plugin found, on or off, but Pi Roam's own, which take their contracts from it. */
function outsidePlugins(plugins: ObservedPlugins): readonly Plugin[] {
	const { plugins: chosen, excluded, shadowed } = plugins.discovery;
	const found = [...chosen, ...excluded.map(({ plugin }) => plugin), ...shadowed.map(({ plugin }) => plugin)];
	return found.filter(({ dir }) => !dir.startsWith(`${PLUGIN_API_FILES.dir}${sep}`));
}

/**
 * Keeps the Pi Roam packages plugins were written for (`contract-package.ts`) until `own` ends: those no plugin here
 * needs any more go; one a build lacked is fetched once it can be, and the plugins that lacked it checked again.
 */
async function keepContracts(
	contracts: ContractPackages,
	plugins: ObservedPlugins,
	changes: PluginChanges,
	own: Context,
): Promise<void> {
	await contracts.sweep();
	await contracts.keepFetching(async (repositories) => {
		// Chord names the plugin: its Chord name enters Pi Roam here.
		for (const { name, root, repo } of outsidePlugins(plugins))
			if (repositories.has(repo))
				await changes.recheck({ plugin: name as PluginPath, root }, own).catch((error: unknown) => {
					own.abortSignal?.throwIfAborted();
					reportError(`pi-roam: checking ${name} again`, error, own);
				});
	}, own);
}

/**
 * How long a stop waits for the sockets it closed and the requests still running (Chord's default is 30 s): a page whose
 * tab sleeps (a Mac asleep, a background phone app) never answers the close, and a restart waited the whole 30 s for
 * it. Pages reconnect after a restart anyway; a request still running then is cut off after this.
 */
const HTTP_CLOSE_MS = 3_000;

/**
 * This device's home, `path` as a real full path (`ServerRuntime.home`: a home behind a link lists as its target), an
 * existing folder; anything else refuses the start, once, rather than give every session an unusable folder.
 */
async function homeFolder(path: string): Promise<FolderPath> {
	const real = await realpath(path);
	if (!(await stat(real)).isDirectory()) throw new Error(`pi-roam: the home ${path} is no folder`);
	// This device's own realpath: the machine's spelling, minted as every placed folder is.
	const home = mintedFolder(real);
	if (!home.ok) throw new Error(`pi-roam: the home ${path} can't be a folder of a location: ${home.why}`);
	return home.value;
}

/** A start that failed to listen: its port in use, or the listen refused. */
export class ListenFailed extends Error {
	constructor(message: string, options: { readonly cause: unknown }) {
		super(message, options);
		this.name = "ListenFailed";
	}
}

/** The error of a listen on `address` that failed with `cause`: `EADDRINUSE` names the port. */
function listenFailed(address: ListenAddress, cause: unknown): ListenFailed {
	const code = (cause as NodeJS.ErrnoException | undefined)?.code;
	const why = code === "EADDRINUSE" ? "the port is in use" : cause instanceof Error ? cause.message : String(cause);
	return new ListenFailed(`cannot listen on ${address.host}:${address.port}: ${why}`, { cause });
}

/**
 * Starts the worker of `address` with the runner `used` gives now, else the next one, and gives its `StartedWorker`.
 * While the runner plugin reloads there is none (the old runner closes, its workers exit, then the new one is
 * contributed), and a start the old runner took before it was withdrawn is refused by its close: neither fails the
 * holders, the worker starts on the next runner. A start that fails while its runner is still the one used is the
 * worker's failure. `context`'s abort rejects. Exported for the base's tests.
 */
export async function startWorker(
	used: UsedRunner,
	address: Address<typeof Session>,
	context: Context,
): Promise<StartedWorker> {
	for (;;) {
		const runner = await used.next(context);
		try {
			return await runner.start(address, context);
		} catch (error) {
			// Its object withdraws a runner at its seal, before its close refuses starts: a withdrawn one is no failure.
			if ((await used.now(context)) === runner) throw error;
		}
	}
}

/**
 * The runner the base uses: the one runner (`WorkerRunners`) with the wraps (`WorkerRunnerWraps`) composed over it in
 * plugin order, the first innermost.
 */
export type UsedRunner = {
	/** The composed runner now; `undefined` while no runner is contributed. */
	now(context: Context): Promise<WorkerRunner | undefined>;
	/**
	 * The composed runner now, else the last one composed: a runner withdrawn by a reload of its plugin still stops its
	 * workers, and the status names them (`pi-roam stop` kills them when the server does not stop).
	 */
	last(context: Context): Promise<WorkerRunner | undefined>;
	/** The composed runner now, or once a runner is contributed; `context`'s abort rejects. */
	next(context: Context): Promise<WorkerRunner>;
};

/** The two registries the used runner is composed from. */
type RunnerRegistries = readonly [RegistryValue<WorkerRunner | undefined>, RegistryValue<readonly WorkerRunnerWrap[]>];

/**
 * The runner `host`'s base uses, composed again only when the runner or the wraps changed: a wrap's runner is the same
 * object from one start to the next. The registries are read in `context` (the server's), at the first use. Exported
 * for the base's tests.
 */
export function usedRunner(host: Host<PiRoamPrincipal>, context: Context): UsedRunner {
	const read = registriesOf(host, context);
	let composed:
		| { readonly runner: WorkerRunner; readonly wraps: readonly WorkerRunnerWrap[]; readonly value: WorkerRunner }
		| undefined;
	const now = async (caller: Context): Promise<WorkerRunner | undefined> => {
		const [runners, wraps] = await read(caller);
		const runner = runners.value;
		if (runner === undefined) return undefined;
		if (composed?.runner !== runner || composed.wraps !== wraps.value) {
			composed = { runner, wraps: wraps.value, value: wraps.value.reduce((inner, wrap) => wrap(inner), runner) };
		}
		return composed.value;
	};
	return {
		now,
		last: async (caller) => (await now(caller)) ?? composed?.value,
		next: async (caller) => {
			for (;;) {
				const runner = await now(caller);
				if (runner !== undefined) return runner;
				const [runners] = await read(caller);
				await until(runners, (next) => next !== undefined, caller);
			}
		},
	};
}

/**
 * The registries of the used runner on `host`, read in `context` at the first call and kept (each caller waits in its
 * own context): `host.registry` refuses once the host closes, and the status still names the workers then.
 */
function registriesOf(host: Host<PiRoamPrincipal>, context: Context): (caller: Context) => Promise<RunnerRegistries> {
	let registries: Promise<RunnerRegistries> | undefined;
	return (caller) => {
		if (registries === undefined) {
			const own = withoutAbortSignal(context);
			const reading = Promise.all([
				host.registry(WorkerRunners, own),
				host.registry(WorkerRunnerWraps, own),
			] as const);
			registries = reading;
			// A read that failed (the host closed before its load published) is not kept.
			reading.catch(() => {
				if (registries === reading) registries = undefined;
			});
		}
		return awaitWithContext(registries, caller);
	};
}

/** Runs every closer, the last added first, each also when an earlier one failed; throws what failed. */
async function closeAll(closers: readonly ((context: Context) => Promise<void> | void)[], context: Context) {
	const failed: unknown[] = [];
	for (const closer of [...closers].reverse()) {
		try {
			await closer(context);
		} catch (error) {
			failed.push(error);
		}
	}
	if (failed.length > 0) throw new AggregateError(failed, "pi-roam: the server's close failed");
}

/**
 * What the server is to its socket: starting, then running with its host (whose registries answer commands); the runner
 * it uses once its plugins loaded (a status names its workers, also those of one withdrawn by a reload of the runner
 * plugin, which kills its own workers after their grace).
 */
type Answering = {
	status: /** `step`: what the start does now, value-free (`startStep`), while that may take long. */
		| { readonly kind: "starting"; readonly step?: string }
		| {
				readonly kind: "running";
				readonly port: number;
				readonly host: ListenHost;
				readonly publicHosts: readonly string[];
				readonly version: string;
				readonly build: string | null;
				readonly startedAt: EpochMs;
				readonly failedStarts: readonly FailedStart[];
		  };
	/** The plugins failing now on the server and in the page, by manifest name (a folder without one by its path). */
	failing: () => readonly string[];
	host: Host<PiRoamPrincipal> | undefined;
	runner: UsedRunner | undefined;
	/** The apply path, once made: a status says what an apply in flight waits on. */
	applying: Applying | undefined;
};

/** The server's answer to the command's `request` (`local-socket.ts`). */
async function answer(request: unknown, answering: Answering, context: Context): Promise<ServerAnswer> {
	// A trust boundary: a request on the socket (only the owner's processes reach it; its shape is still checked).
	const { kind, name, args } = (typeof request === "object" && request !== null ? request : {}) as {
		readonly kind?: unknown;
		readonly name?: unknown;
		readonly args?: JsonValue;
	};
	// Asked at each status: `pi-roam stop` kills the workers by the pids it gets right before.
	const status = async (): Promise<ServerStatus> => {
		const own = { pid: process.pid, workers: (await answering.runner?.last(context))?.pids() ?? [] };
		return answering.status.kind === "starting"
			? { ...answering.status, ...own }
			: {
					...answering.status,
					...own,
					applying: answering.applying?.waiting ?? null,
					failing: answering.failing(),
				};
	};
	if (kind === "status") return status();
	if (kind !== "command" || typeof name !== "string") return { kind: "invalid" };
	// A command waits for the plugins: while starting, the answer says so and the command asks again.
	if (answering.host === undefined) return status();
	const command = (await answering.host.registry(ServerCommands, context)).value.get(name);
	if (command === undefined) return { kind: "unknown", name };
	// Its arguments are the command line's, as JSON: each command checks its own.
	return { kind: "answer", value: await command.run(context, args) };
}

/** The API's modules the server evaluates its plugins' server facets with: this process's instances, by specifier. */
export const SERVER_MODULES = { "@earendil-works/pi-roam/v1": v1, "@earendil-works/pi-roam/v1/server": v1server };

/**
 * The Node host packages whose names the server's plugin builds read from the module itself: the server's and the
 * workers'.
 */
const NAMED_MODULES = { ...SERVER_MODULES, "@earendil-works/pi-roam/v1/worker": v1worker };

/**
 * Whether a page's token still signs it in (asked before it reconnects; the desktop apps ask it too, those released
 * before the rename under the old prefix, `baseRoutes`): a route that needs a principal, so a refused token gets
 * Chord's 401, and the page forgets it and loads again. A core facet of the listening server.
 */
export const SIGNED_IN: Facet<PiRoamPrincipal> = defineFacet<PiRoamPrincipal>((_host, self) =>
	self.contribute(Http, {
		routes: baseRoutes({ [`GET ${SIGNED_IN_PATH}`]: { handler: async () => ({ kind: "json", value: null }) } }),
	}),
);

/** Admits `hosts` (the start's `--public-host`) as the public address plugin's host names are, for the server's life. */
function startHostsFacet(hosts: readonly string[]): Facet<PiRoamPrincipal> {
	return defineFacet<PiRoamPrincipal>((_host, self) => self.contribute(Http, { hosts }));
}

/**
 * The base's facet: it serves `ServerRuntime` (the process values), `PluginStateStore` (the plugins' switches and
 * sources, `selection-store.ts`), `WorkerRunners` (the one runner: the first by
 * plugin name, a second one reported as a conflict), `WorkerRunnerWraps` (in plugin order), `WorkerRefusals` (one table), `LinkOpened` (every hook
 * called, in plugin order), `PageHeadScripts` (in plugin order, composed into the page's inline script once),
 * `ConfigFiles` (every declaration of each name, the reader keeps the incumbent; a second declarer is reported) and
 * `ServerCommands` (each name's first command by plugin name; a second one of a name is reported as a conflict).
 */
export function serverCoreFacet(runtime: ServerRuntime): Facet<PiRoamPrincipal> {
	return defineFacet<PiRoamPrincipal>((host) => {
		host.serve(ServerRuntime, { compose: () => runtime });
		servePluginStateStore(host, runtime.config);
		host.serve(WorkerRunners, {
			compose: ([first, ...others], { report }) => {
				// Two runners would each start workers of one session's store: a misconfiguration, never a choice.
				for (const other of others) {
					report({
						message: "a second runner is contributed: contribute a wrap (WorkerRunnerWraps) instead",
						plugins: [first!.plugin, other.plugin],
					});
				}
				return first?.value;
			},
		});
		host.serve(WorkerRunnerWraps, { compose: (table) => table.map(({ value }) => value) });
		host.serve(WorkerRefusals, { compose: (table) => Object.assign({}, ...table.map(({ value }) => value)) });
		host.serve(LinkOpened, { compose: (table) => (request, close) => linkOpened(table, request, close) });
		host.serve(PageHeadScripts, { compose: (table) => headScripts(table.map(({ value }) => value)) });
		host.serve(ConfigFiles, { compose: configCandidates });
		host.serve(ServerCommands, {
			compose: (table, { report }) => {
				const keyed = keyedEntries(table, (command) => ({ [command.name]: command }), report);
				return new Map([...keyed].map(([name, { value }]) => [name, value] as const));
			},
		});
	});
}

/** A restart's refusal for the device policy over plugins `policy`: its problems while the next start would refuse it. */
function policyCheck(policy: PluginsPolicy): StartCheck | undefined {
	return policy.change.kind === "invalid" ? { kind: "policy", problems: policy.change.problems } : undefined;
}

/** The real paths of those of `paths` that are there. */
async function realPaths(paths: readonly string[]): Promise<string[]> {
	const there = await Promise.all(paths.map((path) => realpath(path).catch(() => undefined)));
	return there.filter((path) => path !== undefined);
}

/**
 * Makes the missing plugin root `path` (0700, whatever the umask) when the folder holding it is the user's own and
 * writable, so the plugin watcher watches a root nobody created yet and a plugin added later is seen; under any other
 * folder (a read-only config Nix made, a folder that doesn't exist) a missing root counts as empty.
 */
async function madeRoot(path: string): Promise<void> {
	if ((await lstat(path).catch(() => undefined)) !== undefined) return;
	const parent = await stat(dirname(path)).catch(() => undefined);
	if (parent === undefined || !parent.isDirectory()) return;
	if (process.platform !== "win32" && (parent.uid !== process.getuid!() || (parent.mode & 0o200) === 0)) return;
	await mkdir(path, { mode: 0o700 });
	// `mkdir`'s mode is masked by the umask: made private whatever it is.
	await chmod(path, 0o700);
}

/**
 * Calls every plugin's hook on an accepted link, each on its own: one that throws is reported and the others still
 * see the link; the disposers they returned are called the same way once it closed.
 */
function linkOpened(
	table: RegistryTable<LinkOpenedHook>,
	request: HttpRequest,
	close: () => void,
): (() => void) | undefined {
	const ends: { readonly plugin: PluginPath; readonly end: () => void }[] = [];
	for (const item of table) {
		// Chord's registry rows name their plugin as text: its folder's path in its root.
		const plugin = item.plugin as PluginPath;
		const end = isolated(plugin, () => item.value(request, close));
		if (end !== undefined) ends.push({ plugin, end });
	}
	return ends.length === 0 ? undefined : disposerOf(ends);
}

/** Gives the open links of the people in `names` their name now (`ServerRuntime.nameLinks`). */
export function nameLinks(
	host: Pick<Host<PiRoamPrincipal>, "updatePrincipal">,
	names: ReadonlyMap<PersonId, string>,
	context: Context,
): void {
	host.updatePrincipal((principal) => {
		if (principal.kind !== "person") return undefined;
		const name = names.get(principal.person);
		return name === undefined || name === principal.name ? undefined : { ...principal, name };
	}, context);
}

/**
 * The disposer of a link's hooks: each one's `end`, on its own. Made apart from `linkOpened`, whose scope holds the
 * request: a closure there would keep the request for as long as the link stays open.
 */
function disposerOf(ends: readonly { readonly plugin: PluginPath; readonly end: () => void }[]): () => void {
	return () => {
		for (const { plugin, end } of ends) isolated(plugin, end);
	};
}

/** `run`'s result, or `undefined` when it threw: reported as `plugin`'s link hook failing. */
function isolated<T>(plugin: PluginPath, run: () => T): T | undefined {
	try {
		return run();
	} catch (error) {
		reportError(`pi-roam: ${plugin}'s link hook`, error, BACKGROUND_CONTEXT);
		return undefined;
	}
}

/**
 * The route's admission: a caller reaches a session's worker only while it is let in on the session's agent thing
 * (`SessionAccess`, the contract the base declares and the sessions plugin serves; target-api.md §9), followed live: no
 * worker starts for a caller who would be denied, and one who loses it is cut off. Until a plugin serves it, nobody is
 * admitted. A session whose worker can't run (`WorkerRefusals`) admits nobody, with the reason for its page. A worker
 * never reaches another session's worker. The server's own holds (the sessions plugin's start pass, its deliveries) are
 * admitted without asking.
 */
export function admitRoute(principal: PiRoamPrincipal, address: Address<typeof Session>, self: AdmitSelf) {
	if (principal.kind === "server") return constant(allow(null));
	if (principal.kind === "worker") return constant(deny("a worker reaches no other session's worker"));
	const { session } = address.params;
	const agent = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
	const refusals = self.registry(WorkerRefusals);
	return self.derive([agent.answer, refusals], ([answer, refused]) => {
		if (answer === null) return deny("no access to this session");
		const why = refused[session];
		return why === undefined ? allow(null) : deny("this session's worker can't run", why);
	});
}

/**
 * The page: the plugins' head scripts and the head's read of its sign-in (`head`, the body `PageHeadScripts` composed,
 * inline with the response's nonce; first, before any link), the installable
 * app's tags (its manifest, icons and colours: `installable.ts`), its fonts and the brand's tokens as stable files
 * (`pageAssets`), then the surface's bootstrap, stylesheets and scripts, and the root the page's entry renders into.
 */
function pageHtml(nonce: string, assets: PageAssets, stylesheets: readonly string[], head: string): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		"<head>",
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">',
		"<title>Pi Roam</title>",
		`<script nonce="${nonce}">${head}</script>`,
		...INSTALLABLE_HEAD,
		`<script nonce="${nonce}">${INSTALLABLE_SCRIPT}</script>`,
		...stylesheets.map((href) => `<link rel="stylesheet" href="${href}">`),
		pageScripts(assets, nonce),
		"</head>",
		'<body><div id="root"></div></body>',
		"</html>",
	].join("\n");
}

/**
 * The body of the page's first inline script: first the base's own for an icon on an iPhone's home screen
 * (`HOME_SCREEN_HEAD`: it takes a secret out of the address before any plugin's script runs); then it runs `scripts` in
 * order, the `always` ones first; then it reads the page's sign-in once (`SIGN_IN_STORAGE`, what the page's entry signs in with, `src/web/page.tsx`), and with none marks
 * `<html>` (`HEAD_SIGNED_OUT`), which the entry follows (another tab may sign in or out before the entry runs), and runs
 * the `signedOut` ones. Each runs as a script element of its own with the inline script's nonce (which the CSP allows),
 * appended to the head the parser has read so far: so before the base's own scripts and the first paint, and none
 * depends on another's element (one that throws or removes itself leaves the next). Each source travels as a JavaScript
 * string with every `<` escaped: the HTML parser, which reads the page before any script runs, never sees a tag in it (a
 * `</script>`, or a `<!--` with a `<script>`, would end or swallow the element), and each keeps its own top-level code
 * (`"use strict"`) and its exact text.
 */
function headScripts(scripts: readonly PageHeadScript[]): string {
	const texts = (when: PageHeadScript["when"]) =>
		scripts
			.filter((script) => script.when === when)
			.map(({ source }) => JSON.stringify(source).replaceAll("<", "\\u003c"))
			.join(", ");
	return [
		HOME_SCREEN_HEAD,
		"const nonce = document.currentScript.nonce;",
		"const run = (texts) => {",
		"for (const text of texts) {",
		'const script = document.createElement("script");',
		"script.nonce = nonce;",
		"script.text = text;",
		"document.head.append(script);",
		"}",
		"};",
		`run([${texts("always")}]);`,
		`if (localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) === null) {`,
		`document.documentElement.setAttribute(${JSON.stringify(HEAD_SIGNED_OUT)}, "");`,
		`run([${texts("signedOut")}]);`,
		"}",
	].join("\n");
}

/** The stylesheets every page of Pi Roam links before its own: Elanor's Niphra fonts and the `pi` brand's tokens. */
export const PAGE_STYLESHEETS = [
	"/fonts/elanor/niphra-sans.css",
	"/fonts/elanor/niphra-serif.css",
	"/fonts/elanor/niphra-mono.css",
	"/tokens.css",
];

/**
 * `PAGE_STYLESHEETS` as the page links them: the tokens by what is in them (`/tokens.css?v=…`), as a browser keeps the file
 * a day, and after an update would draw the new page in the old one's colours.
 */
function pageStylesheets(assets: ReadonlyMap<string, PageAsset>): readonly string[] {
	return PAGE_STYLESHEETS.map((href) => {
		if (href !== "/tokens.css") return href;
		return `${href}?v=${createHash("sha256").update(assets.get(href)!.bytes).digest("hex").slice(0, 12)}`;
	});
}

/** The content types of the page's files the server serves. */
const MIME_TYPES: Readonly<Record<string, string>> = {
	".css": "text/css; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
	".woff2": "font/woff2",
};

/**
 * A stable file the base serves to every page: its type, its bytes, how long a browser keeps it, and how it is served
 * (Chord's `inline`: shown with a `sandbox` CSP, or an attachment, which a browser loading it as a resource ignores).
 */
export type PageAsset = {
	readonly mime: string;
	readonly bytes: Buffer;
	readonly cacheControl: string;
	readonly disposition: "inline" | "attachment";
};

/**
 * The page's stable files, read once at the start: Elanor's Niphra fonts at `/fonts/elanor/` (Sans, Serif and Mono:
 * their stylesheets, files and licenses; each family splits its files by script with `unicode-range`, so a page loads
 * only those its text uses; the package's DepartureMono is not Pi Roam's and stays out), each unchanged so their
 * relative URLs hold, and the `pi` brand's tokens at `/tokens.css`, their colours in hex (`rgb-tokens.ts`), from the
 * installed packages: stable URLs every page
 * links, the owner link's too, kept a day (they change only with an update of Pi Roam); then the installable app's
 * files (`installable.ts`). All public: fonts, colors, icons and the page's code are no secret. The fonts and the
 * tokens are served under the invite address (`INVITE_PATH`) as well, for the link pages there: a relay may let
 * requests under it through before anyone signed in, and nothing else.
 */
export async function pageAssets(): Promise<ReadonlyMap<string, PageAsset>> {
	const require = createRequire(import.meta.url);
	const assets = new Map<string, PageAsset>(await installableFiles());
	const serve = async (
		path: string,
		file: string,
		mime = MIME_TYPES[extname(file)] ?? "application/octet-stream",
		served = (bytes: Buffer) => bytes,
	) => {
		const asset: PageAsset = {
			mime,
			bytes: served(await readFile(file)),
			cacheControl: A_DAY,
			disposition: "inline",
		};
		assets.set(path, asset);
		assets.set(`${INVITE_PATH}${path.slice(1)}`, asset);
	};
	const elanor = dirname(require.resolve("@earendil-works/elanor-fonts/niphra-sans.css"));
	const files = ["niphra-sans.css", "niphra-serif.css", "niphra-mono.css"];
	for (const directory of ["files", "licenses"]) {
		for (const file of await readdir(join(elanor, directory))) {
			if (file.toLowerCase().startsWith("niphra")) files.push(`${directory}/${file}`);
		}
	}
	for (const file of files) await serve(`/fonts/elanor/${file}`, join(elanor, file));
	await serve("/tokens.css", require.resolve("@earendil-works/design-tokens/pi.css"), MIME_TYPES[".css"], (bytes) =>
		Buffer.from(rgbTokens(bytes.toString("utf8"))),
	);
	return assets;
}

/**
 * The base's page facet: the page's stable files (`pageAssets`) as public routes (those under the invite address under
 * the old prefix too, `baseRoutes`), and the CSP sources the installable app needs on the page (`INSTALLABLE_CSP`).
 */
function pageFacet(assets: ReadonlyMap<string, PageAsset>): Facet<PiRoamPrincipal> {
	return defineFacet<PiRoamPrincipal>((_host, self) =>
		self.contribute(Http, { routes: baseRoutes(assetRoutes(assets)), csp: INSTALLABLE_CSP }),
	);
}

/** `assets` as public `GET` routes, each with its own `Cache-Control`. */
function assetRoutes(assets: ReadonlyMap<string, PageAsset>) {
	const routes: Record<string, { readonly public: true; readonly handler: () => Promise<HttpResponse> }> = {};
	for (const [path, { mime, bytes, cacheControl, disposition }] of assets) {
		routes[`GET ${path}`] = {
			public: true,
			handler: async () => ({
				kind: "bytes",
				mime,
				size: bytes.length,
				...(disposition === "inline" ? { inline: true as const } : {}),
				read: async (offset, length) => bytes.subarray(offset, offset + length),
				headers: { "Cache-Control": cacheControl },
			}),
		};
	}
	return routes;
}
