// A plugin's test's hosts (`/v1/testing`): one facet on a host of its own, or Pi Roam's real server in the test's
// process. Clients sign in as any principal the test names (`identities.ts`): the base has no sign-in of its own.

import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { hostname, tmpdir, userInfo } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
	type ChordStore,
	createHost,
	type Facet,
	type Host,
	memoryLinkPair,
	type PluginFacet,
	type Watchable,
	webSocketLink,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import {
	type AppApi,
	CodeCache,
	testPlugin as chordTestPlugin,
	createPlugins,
	discoverPlugins,
	type PluginScript,
	type PluginsState,
	type TestedPlugin,
} from "@earendil-works/chord/plugins";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import type { ImageProcessor } from "@earendil-works/pi-durable/tools";
import {
	constant,
	defineFacet,
	type FolderPath,
	forbidden,
	LocaleChoice,
	type PluginName,
	type PluginOrigin,
	Server,
	Session,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type { ApplyResult, ServerRuntime, WorkerState } from "@earendil-works/pi-roam/v1/server";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { WebSocket } from "ws";
import { callerKey, KINDS, type PiRoamPrincipal, SERVER, workerPrincipal } from "../../../app.ts";
import { type ConfigReader, openConfig } from "../../../config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../../../config/places.ts";
import { aboutExcluded } from "../../../excluded-names.ts";
import { inOneDirectory, type PiDirs, serverLog } from "../../../files.ts";
import { idlePluginsView } from "../../../idle-plugins-view.ts";
import { CHECKOUT, INSTALLED, PLUGIN_API, PLUGIN_API_FILES, PLUGINS, ROOT, version, WORKER } from "../../../install.ts";
import { PluginFailures } from "../../../plugin-failures.ts";
import { pluginPolicyOf } from "../../../plugin-policy.ts";
import { PluginSelection } from "../../../plugin-selection.ts";
import { SelectionHook, type SelectionInputs } from "../../../selection-hook.ts";
import {
	admitRoute,
	IDLE_MS,
	SERVER_MODULE,
	SERVER_MODULES,
	type ServerEnd,
	type ServerError,
	serverCoreFacet,
	startServer,
	usedRunner,
} from "../../../server.ts";
import { startCheck } from "../../../start-check.ts";
// The processes' own maps: a worker facet gets a worker's modules (never the server's), as in a real worker.
import thingsServer from "../../../things/server.ts";
import { WORKER_MODULES, workerCoreFacet, workerRuntime } from "../../../worker.ts";
import { fixedBuiltIns } from "./checkout.ts";
import { FACET_CACHE } from "./facet-cache.ts";
import { CHECKOUT_EXPORTS, HOST_EXPORTS } from "./host-exports.ts";
import { testSignIns } from "./identities.ts";
import { PageBuildMemo } from "./page-build.ts";
import { testAdmin } from "./test-config.ts";
import { TEST_MODEL_PROVIDER } from "./test-model-provider.ts";
import { TEST_PLACES } from "./test-places.ts";

/**
 * Chord's `LocaleChoice` with no pick, served for a test server whose chrome a test left out (with no copy of it among
 * `shipped`, which serves it itself). Every page holds it from its start and only the chrome serves it (the chrome is
 * on every Pi: the page renders only the `PageRoot` it fills), so without the chrome the hold would wait unbound and
 * Chord report it after 5 s. Here the page follows the browser's languages.
 */
const NO_LANGUAGE_PICK = defineFacet((host) => {
	host.serve(LocaleChoice, () => ({
		pick: constant(null),
		choose: () => {
			throw forbidden("testServer: the chrome is left out, and with it the language preference");
		},
	}));
});

/**
 * Which facet of a plugin a test loads: its server facet, or its worker facet on session `session`'s worker. Each gets
 * the base's facet as its real host has it, with a directory of its own (a new temporary one, removed at the close):
 * the server's `ServerRuntime` (it does not listen, starts no session worker and applies nothing) and the things
 * layer, as a Pi's server has them in its core, or the worker's
 * `WorkerRuntime` and `WorkerBusy`, with its idle time `idleMs` (5 minutes by default) and `close`, what its
 * `WorkerRuntime.close` does (nothing by default; a real worker exits).
 */
export type TestedFacet =
	| { readonly kind: "server"; readonly stubs?: readonly PluginFacet<PiRoamPrincipal>[] }
	| {
			readonly kind: "worker";
			readonly session: SessionId;
			readonly idleMs?: number;
			readonly close?: () => void;
			readonly stubs?: readonly PluginFacet<PiRoamPrincipal>[];
			/**
			 * The facets of a stand-in server the worker's host is linked to, as a real worker is to its server (the
			 * worker's principal on that link): what serves the server contracts the facet holds (stand-ins of the plugins
			 * it uses there). Without it the worker has no server.
			 */
			readonly server?: readonly PluginFacet<PiRoamPrincipal>[];
	  };

/**
 * Builds the plugin in `root` as production builds it and loads its facet of `facet.kind` alone, on a host with the
 * principal and address of that kind's production host (the server, or the session's worker), with the API modules
 * that process has and the base's facet; `stubs` serve what it uses of other plugins.
 */
export async function testPlugin(
	root: string,
	facet: TestedFacet,
	context: Context,
): Promise<TestedPlugin<PiRoamPrincipal>> {
	// The test's own folder: its directories and This device's home inside, so its close removes only what it made and
	// nothing works in the real home. Real paths, private, as `ServerRuntime` promises (on macOS the temporary folder is
	// behind a link).
	const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-test-plugin-")));
	const dirs = testDirs(own);
	for (const made of [dirs.data, dirs.state, dirs.cache]) await mkdir(made, { mode: 0o700 });
	const dir = dirs.data;
	const home = await homeIn(own);
	const { reader } = await openConfig(await configPlaces(dirs.config, NO_ADMIN), context);
	let server: Host<PiRoamPrincipal> | undefined;
	// A worker's processor, as a real worker has one (nothing of it loads before its first image); a server has none.
	const worker = facet.kind === "worker" ? { facet, images: await createNodePiImages({ worker: false }) } : undefined;
	const host =
		facet.kind === "server"
			? { principal: SERVER, address: Server(), modules: SERVER_MODULES }
			: {
					principal: workerPrincipal(facet.session),
					address: Session({ session: facet.session }),
					modules: WORKER_MODULES,
				};
	try {
		const tested = await chordTestPlugin<PiRoamPrincipal>(
			root,
			{
				kind: facet.kind,
				api: PLUGIN_API,
				kinds: Object.keys(KINDS),
				platform: KINDS[facet.kind].platform,
				stubs: facet.stubs ?? [],
				...(FACET_CACHE === undefined ? {} : { cache: FACET_CACHE }),
				hostExports: HOST_EXPORTS,
				hostStubs: (tested, store) => {
					if (worker === undefined) return serverStubs(tested, store, dirs, home, reader, context);
					if (worker.facet.server !== undefined)
						server = standInServer(tested, worker.facet.session, worker.facet.server, context);
					return workerStubs(worker.facet, tested, store, dir, worker.images);
				},
				...host,
			},
			context,
		);
		// Its close also closes the stand-in server and removes the test's directory.
		const close = tested.close.bind(tested);
		tested.close = (ctx) =>
			close(ctx)
				.finally(() => server?.close(ctx))
				.finally(() => reader.close())
				.finally(() => rm(own, { recursive: true, force: true }));
		return tested;
	} catch (error) {
		await server?.close(context);
		reader.close();
		await rm(own, { recursive: true, force: true });
		throw error;
	}
}

/**
 * A stand-in server at `Server()` with `facets`, loaded (not awaited: the worker's load may wait on it, as a real
 * worker's does) and linked to `worker`, session `session`'s worker host, as the server's route links a worker.
 */
function standInServer(
	worker: Host<PiRoamPrincipal>,
	session: SessionId,
	facets: readonly PluginFacet<PiRoamPrincipal>[],
	context: Context,
): Host<PiRoamPrincipal> {
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: SERVER,
		principalKey: callerKey,
		onError: (error) => console.error("testPlugin: the stand-in server:", error),
	});
	const [up, down] = memoryLinkPair();
	worker.connect(up, { principal: SERVER, trusted: true }, context);
	server.connect(down, { principal: workerPrincipal(session), trusted: true }, context);
	void server.load(facets, context).then(
		({ failed }) => failed.length > 0 && console.error("testPlugin: the stand-in server failed to load", failed),
		(error: unknown) => console.error("testPlugin: the stand-in server failed to load", error),
	);
	return server;
}

/**
 * A `testPlugin`'s directories in its folder `own`: the state and cache directories apart from the data directory, so
 * a test tells them apart; the config and its plugin root are the data directory's, as with `--dir` (only the base
 * reads them).
 */
function testDirs(own: string): PiDirs {
	const data = join(own, "data");
	return {
		config: data,
		plugins: [join(data, "plugins")],
		data,
		state: join(own, "state"),
		cache: join(own, "cache"),
	};
}

/**
 * The base's facets of the server on the test's host (its own and the things layer's), with a runtime whose server
 * does not listen.
 */
function serverStubs(
	host: Host<PiRoamPrincipal>,
	store: ChordStore,
	dirs: PiDirs,
	home: FolderPath,
	reader: ConfigReader,
	context: Context,
) {
	const sessions = host.route(
		Session,
		{
			authorize: () => true,
			admit: admitRoute,
			resolve: () => Promise.reject(new Error("testPlugin: the plugin tier starts no session worker")),
		},
		context,
	);
	const failures = new PluginFailures();
	const used = usedRunner(host, context);
	const runtime: ServerRuntime = {
		config: reader,
		dataDir: dirs.data,
		stateDir: dirs.state,
		cacheDir: dirs.cache,
		// The plugin tier reaches no catalog: the shipped models and the saved catalogs.
		modelCatalogOrigin: null,
		home,
		machine: { user: userInfo().username, hostname: hostname() },
		host,
		store,
		sessions,
		worker: { entry: "", execArgv: [] },
		workerIdleMs: IDLE_MS,
		workerScripts: async () => [],
		excluded: () => [],
		listening: () => undefined,
		apply: () => Promise.reject(new Error("testPlugin: the plugin tier applies nothing")),
		plugins: idlePluginsView(failures),
		workerReported: (session, report) => failures.worker(session, report),
		// The plugin tier starts no session worker: none is current.
		currentWorker: () => undefined,
		runner: (ctx) => used.now(ctx),
		supervised: false,
		stop: () => {},
		restart: () => {},
		// The checkout's own check: the plugin tier restarts nothing, but what a restart would start is the checkout's.
		startCheck: (ctx) => startCheck(CHECKOUT, ctx),
		failedStarts: [],
		log: serverLog(dirs.state),
		// The plugin tier opens no link.
		closeLinks: () => {},
		nameLinks: () => {},
		newPlugin: () => Promise.reject(new Error("testPlugin: the plugin tier makes no plugin repositories")),
	};
	// The server's core as a Pi loads it: the base's facet and the things layer's.
	return [
		{ name: "pi.server", facet: serverCoreFacet(runtime) },
		{ name: "pi.things", facet: thingsServer },
	];
}

/** The base's facet of a worker on the test's host, as a real worker loads it. */
function workerStubs(
	facet: Extract<TestedFacet, { readonly kind: "worker" }>,
	host: Host<PiRoamPrincipal>,
	store: ChordStore,
	dir: string,
	images: ImageProcessor,
) {
	const runtime = workerRuntime({
		session: facet.session,
		host,
		store,
		dir,
		idleMs: facet.idleMs ?? IDLE_MS,
		images,
		// From source and from an install's compiled API alike, pi-codemode finds its own worker file.
		codemode: { worker: undefined },
		close: facet.close ?? (() => {}),
	});
	return [{ name: "pi.worker", facet: workerCoreFacet(runtime) }];
}

/**
 * The worker scripts of the plugins in `root` (a directory of plugins, as a Pi's roots are), built as a Pi builds them:
 * what a runner's start and reload ship, for a runner's or a wrap's tests without a server. The root is judged as a
 * test server's tested root is (required as a whole, `origin` its plugins' origin: `"earendil"` for Pi Roam's own): a
 * folder the manifest's rules refuse (no `plugin.json`, a name it may not take) rejects, naming it. A root that does
 * not exist or holds a plugin discovery refuses rejects, naming the problems; a plugin whose build fails is in the set
 * as its failed build, as a Pi ships it.
 */
export async function workerScripts(
	root: string,
	context: Context,
	origin: PluginOrigin = "yours",
): Promise<readonly PluginScript[]> {
	// A root that doesn't exist yet stays as given: the discovery's problem names it.
	const path = await realpath(root).catch(() => root);
	const selection = new PluginSelection(
		[{ path, origin, required: true, layer: undefined, installed: false }],
		() => origin,
		"test",
	);
	const hook = new SelectionHook(selection, NO_SWITCHES);
	// One build, closed at once: the watcher it starts has nothing to report before then.
	const plugins = createPlugins(
		{
			roots: [{ path: root, required: true }],
			select: hook.select,
			api: PLUGIN_API,
			kinds: KINDS,
			...(FACET_CACHE === undefined ? {} : { cache: FACET_CACHE }),
			hostExports: HOST_EXPORTS,
			onError: () => {},
		},
		context,
	);
	try {
		const scripts = await plugins.scripts("worker", context);
		const { problems } = plugins.discovery;
		if (problems.length > 0) {
			throw new Error(`workerScripts: ${problems.map(({ path, error }) => `${path}: ${error}`).join("; ")}`);
		}
		return scripts;
	} finally {
		plugins.close();
	}
}

/** No switch set anywhere: what a root judged alone selects by (each plugin's manifest default). */
const NO_SWITCHES: SelectionInputs = {
	denied: new Map(),
	file: { off: new Map(), on: new Map() },
	switches: new Map(),
};

/** The base's own test plugins, named `pi.*`: loaded from the shipped test root wherever `plugins` names them. */
const BASE_TEST_PLUGINS = [TEST_MODEL_PROVIDER, TEST_PLACES];

/** What a test's server starts with. */
export type TestServerOptions = {
	/**
	 * The plugins under test: their directories (a relative one from the working directory), loaded beside the built-in
	 * plugins from a root of their own; one that is missing or fails to load fails the start.
	 */
	readonly plugins?: readonly string[];
	/**
	 * Copies of built-in plugins (their directories) loaded as Pi's own (`"earendil"`, so a `pi.*` name is theirs to
	 * take), from a root of their own, required as the built-in root is. `TEST_MODEL_PROVIDER` and `TEST_PLACES` among
	 * `plugins` load so too: they are named `pi.test-model-provider` and `pi.test-places`.
	 */
	readonly shipped?: readonly string[];
	/** A copy of the built-in plugins that the test edits and applies; Pi Roam's own by default. */
	readonly builtIn?: string;
	/**
	 * By default ("installed"), skip recording and comparing base files, as in a release. In a checkout, ask for
	 * "recorded" to test a base comparison or a restart needed. A restart keeps this choice.
	 */
	readonly bases?: "recorded" | "installed";
	/**
	 * How its host records telemetry: every measurement in memory (`recorded`: counted work, read with `count`), or not
	 * at all (`none`, the default). A restart records anew.
	 */
	readonly recording?: "recorded" | "none";
	/**
	 * Built-in plugins left out, by name (their directory's): a component test whose plugin brings its own page root
	 * leaves out the chrome (the server then serves the page's `LocaleChoice` with no pick in its place). A name that is
	 * no built-in plugin is refused (a typo in a test).
	 */
	readonly leaveOut?: readonly string[];
	/**
	 * A data directory a stopped test server left, to start on again (the new server owns it: its close removes it);
	 * by default a new one, in a temporary root of the server's own.
	 */
	readonly dataDir?: string;
	/** How long a worker idles before it stops itself: 300 ms by default, so a test sees it stop. */
	readonly idleMs?: number;
	/**
	 * Where its server fetches live model catalogs (`ServerRuntime.modelCatalogOrigin`: a test's stand-in); none by
	 * default, so no test reaches pi.dev: a provider's models are its shipped ones and its saved catalog.
	 */
	readonly modelCatalogOrigin?: string;
	/**
	 * A device policy folder of the test's own (`/etc/pi` stands-in: `pi.json`, `keybindings.json`, their drop-in
	 * folders), trusted when the test's user owns it; none by default (the machine's own is never read in a test).
	 */
	readonly admin?: { readonly folder: string };
	/**
	 * A shared plugin root of the test's own, the family folder's `plugins/` (`~/.config/pi/plugins`) every Pi of a
	 * machine loads: given, it and the Pi's own root (`userRoot`) are one stack, the Pi's own first, as `pi-roam server`
	 * lays them out (of two copies of a plugin's name, the Pi's own loads and the shared one is shadowed); none by
	 * default.
	 */
	readonly sharedRoot?: string;
	/**
	 * As under a supervisor (`pi-roam start`): Restart is offered, and what the server asks its supervisor for is told
	 * here, nothing ending. By default none runs it.
	 */
	readonly supervised?: (end: ServerEnd) => void;
	/**
	 * Whether each plugin gets the contracts of the Pi Roam it was written for, as on a person's Pi: what its
	 * `node_modules` have, else the version its `package.json` names, which the server fetches with npm. By default one
	 * with none in its `node_modules` gets the contracts of the Pi Roam the test runs.
	 */
	readonly writtenFor?: boolean;
	/** Core facets loaded beside the base's: a harness's own (a component test's page and its files). */
	readonly facets?: readonly { readonly name: string; readonly facet: Facet<PiRoamPrincipal> }[];
};

/** A test's server: Pi Roam's real one, on its own data directory. */
export type TestServer = {
	readonly dataDir: string;
	/** This device's home on this server (the server option `home`): a folder in its own temporary root. */
	readonly home: string;
	/** Where it listens on `127.0.0.1`. */
	readonly port: number;
	/** The server's host: `host.root` runs code as the server; its registries are the base's (`ServerRuntime`, ...). */
	readonly host: Host<PiRoamPrincipal>;
	/** The data directory's user root (`<data directory>/plugins`), where a test writes plugins of its own to apply. */
	readonly userRoot: string;
	/**
	 * The root of Pi's own plugins beside the built-in one (`shipped`'s links): a copy of a built-in a test puts here
	 * while the server runs loads, at the next apply, as one of Pi's own.
	 */
	readonly shippedRoot: string;
	/** The plugins' marks: what an apply would build (`dirty`); a test waits on them before it applies an edit. */
	readonly plugins: Watchable<PluginsState>;
	/**
	 * The failures the server reported in the background: a case ends with none. An apply's note that it still waits
	 * (every minute it goes on, as under load) is no failure: it is in `waiting`; nor is the log's line of an error a
	 * page hit (the page's own, which its browser's errors hold): it is in `pageErrors`.
	 */
	readonly errors: readonly Exclude<ServerError, { readonly kind: "apply_waiting" | "page_error" }>[];
	/** The notes of an apply still in flight after another minute, each what it waits on and since when. */
	readonly waiting: readonly string[];
	/** The log's lines of the errors people's pages hit (`pi.page-errors`), each new one once. */
	readonly pageErrors: readonly string[];
	/** How long its workers idle before they stop themselves. */
	readonly idleMs: number;
	/**
	 * A new client over WebSocket, as a browser's page is (closed with the server), signed in as `principal`; at `host`
	 * (the `Host` it sends; the listener's own address by default), so Chord admits its link from that origin
	 * (`ctx.admittedOrigin`): a loopback name with the port, or a host a plugin allows (`https://<host>`).
	 */
	client(
		principal: PiRoamPrincipal,
		context: Context,
		options?: { readonly host?: string },
	): Promise<Host<PiRoamPrincipal>>;
	/**
	 * A new token signed in as `principal`, for a request's `Authorization: Bearer <token>` (an HTTP route's test); its
	 * tokens and their principals go when the server stops.
	 */
	token(principal: PiRoamPrincipal): string;
	/** Each session's worker as the runner the base uses sees it (the one runner with the wraps over it). */
	workers(context: Context): Promise<Readonly<Record<SessionId, WorkerState>>>;
	/**
	 * The sum of metric `name` so far (`chord.query.runs`, a plugin's own counter, ...), on a server started with
	 * `recording: "recorded"`; one without the recorder throws.
	 */
	count(name: string): number;
	/**
	 * Builds the changed plugins and rolls them out through the base's one apply path, as `pi-roam apply` does: the
	 * rollout and the apply's record. Reading `comparison` or `restartNeeded` on either requires recorded bases.
	 */
	apply(context: Context): Promise<ApplyResult>;
	/**
	 * Stops the server, then starts a new one on the same data directory with the same options: the new one owns the
	 * data directory from then on (this one's `close` leaves it).
	 */
	restart(context: Context): Promise<TestServer>;
	/**
	 * Closes the clients, then the server, also when a client's close failed (it rejects with that afterwards), keeping
	 * the data directory; once: a second call waits for the first.
	 */
	stop(context: Context): Promise<void>;
	/** Stops the server and removes its data directory, unless the server's close failed or a restart took it over. */
	close(context: Context): Promise<void>;
};

/**
 * Starts Pi Roam's real server in this process on a new temporary data directory (or on `options.dataDir`): the
 * built-in plugins, the plugins under test and the data directory's user root, built as a Pi builds them; its session
 * workers forked as real processes. This device's home is a folder in a temporary root of its own (kept across a
 * restart), so its sessions never work in the real home; its close removes that root and the data directory, nothing
 * beside them. In a checkout its page's base is the one the process's build memo kept (`MEMO`).
 */
export function testServer(options: TestServerOptions, context: Context): Promise<TestServer> {
	return startTestServer(options, undefined, options.dataDir === undefined ? SERVER_CODE : undefined, context);
}

/** This device's home for a test in its temporary root `root`: `<root>/home`, made if it isn't there (a restart's). */
async function homeIn(root: string): Promise<FolderPath> {
	// `root` is a real full path (`realpath` of a temporary folder).
	const home = join(root, "home") as FolderPath;
	await mkdir(home, { recursive: true });
	return home;
}

const job = process.env.PI_ROAM_TEST_JOB;

// Chord's CodeCache publishes by atomic rename (node/plugins/code-cache.ts), keyed by plugin, facet and source digest.
// Like NODE_COMPILE_CACHE, it trusts this run's private folder: V8 rejects truncated or incompatible code, not every bit flip.
const SERVER_CODE = INSTALLED || job === undefined ? undefined : new CodeCache(join(dirname(job), "server-v8"));

/**
 * The process's build memo (Chord's `BuildMemo`): the page base the first server builds or reads from the run's
 * temporary folder serves every later one. Its contract: a test process never edits the checkout (tests
 * edit copies). A developer's edit made during a run reaches the test processes started after it, and fails the ones
 * then running whose base read the file (at their exit, by the check below: their results may come from the old base);
 * rerun them. One per test process (the harness is never reloaded: module-level by design). None in a release: there
 * the page's sources lie under `node_modules`, which the exit check below does not read.
 */
export const MEMO = INSTALLED ? undefined : new PageBuildMemo(job === undefined ? undefined : dirname(job));

// The contract's tripwire: a kept base's recorded input outside node_modules that changed or is gone at the process's
// exit fails it, naming the files (a test or a person edited a page source in the checkout). It checks those inputs
// only: an edit restored before the exit, a new file resolution would prefer, a package.json, tsconfig or link change
// and an install go unseen; a run relying on the memo leaves the checkout and its dependencies as they were.
process.once("exit", () => {
	const changed = MEMO?.changedInputs() ?? [];
	if (changed.length === 0) return;
	const files = changed.join(", ");
	console.error(`Pi Roam tests: the checkout changed during this process; its kept page base may be stale: ${files}`);
	// The exit code an `exit` listener sets is the one the process ends with.
	process.exitCode = 1;
});

/** A plugin-only apply must not pass a base assertion by comparing nothing. Guard the test's answer, not the server's record. */
function pluginApply(result: ApplyResult): ApplyResult {
	const skipped = () => {
		throw new Error('testServer: no base files compared; use bases: "recorded" in a checkout');
	};
	// Not enumerable: copying the answer (`{ ...result, steps }`) reads neither.
	const field = { get: skipped, enumerable: false };
	const fields = { comparison: field, restartNeeded: field };
	const record = Object.defineProperties({ ...result.record }, fields);
	return Object.defineProperties({ ...result, record }, fields);
}

/** `testServer` in the temporary root `owned` (a restart's), else a new one. */
async function startTestServer(
	options: TestServerOptions,
	owned: string | undefined,
	codeCache: CodeCache | undefined,
	context: Context,
): Promise<TestServer> {
	// A real path, as the server makes its data directory (on macOS the temporary folder is behind a link).
	const root = owned ?? (await realpath(await mkdtemp(join(tmpdir(), "pi-roam-test-"))));
	const dataDir = options.dataDir ?? join(root, "data");
	const home = await homeIn(root);
	const tested = await mkdtemp(join(tmpdir(), "pi-roam-tested-"));
	// The copies of built-ins and the test model provider: Pi's own plugins, from a root of links of their own, kept with
	// the server's own folder across a restart (what a test put there still loads), removed with it.
	const shippedLinks = join(root, "shipped");
	await mkdir(shippedLinks, { recursive: true });
	const builtIn = options.builtIn ?? PLUGINS;
	const userRoot = join(dataDir, "plugins");
	const idleMs = options.idleMs ?? TEST_IDLE_MS;
	const errors: Exclude<ServerError, { readonly kind: "apply_waiting" | "page_error" }>[] = [];
	const pageErrors: string[] = [];
	const waiting: string[] = [];
	const signIns = testSignIns();
	const recorder = options.recording === "recorded" ? new InMemoryTelemetryContext() : undefined;
	try {
		const ours = new Set(await Promise.all(BASE_TEST_PLUGINS.map((dir) => realpath(dir))));
		let shareNames = options.sharedRoot === undefined;
		for (const plugin of options.plugins ?? []) {
			const dir = await pluginDirectory(plugin);
			// Always exercise resolution for a linked copy, a hot swap or the host packages probe itself.
			if (
				dir !== resolve(plugin) ||
				dir === join(ROOT, "src/api/v1/testing/hot-swap/plugin") ||
				dir === join(ROOT, "test/plugins/packages-probe")
			)
				shareNames = false;
			if (ours.has(await realpath(dir))) await linkShipped(dir, shippedLinks);
			else await symlink(dir, join(tested, basename(dir)), "dir");
		}
		// Whether a copy of the chrome is among them, judged by the copy's own manifest (a folder reached by any name).
		let chromeShipped = false;
		for (const plugin of options.shipped ?? []) {
			const dir = await pluginDirectory(plugin);
			await linkShipped(dir, shippedLinks);
			if ((await manifestName(dir)) === CHROME) chromeShipped = true;
		}
		const fixed = fixedBuiltIns(options);
		const plugins = await builtInRoot(builtIn, options.leaveOut, context);
		const omitted = await omittedNames(builtIn, options.leaveOut ?? []);
		const copied = options.builtIn === undefined ? undefined : await copyApi(builtIn);
		const api = options.writtenFor === true ? undefined : (copied ?? PLUGIN_API);
		const config = await openConfig(await configPlaces(dataDir, testAdmin(options.admin)), context);
		// The device policy over plugins as a Pi compiles it: from the test's `admin` folder, if it has one.
		const policy = await pluginPolicyOf(config.boot, config.reader.adminPlaces, home, context).catch(
			(error: unknown) => {
				config.reader.close();
				throw error;
			},
		);
		const recorded = !INSTALLED && options.bases === "recorded";
		const server = await startServer(
			{
				// The Pi's own plugin root is `inOneDirectory`'s (`userRoot`), then the shared one when given: one stack.
				dirs:
					options.sharedRoot === undefined
						? inOneDirectory(dataDir)
						: { ...inOneDirectory(dataDir), plugins: [userRoot, options.sharedRoot] },
				config,
				home,
				policy,
				// Even when this job guards the checkout, a plugin added to shippedLinks must reach the next apply.
				shipped: [plugins, { path: shippedLinks }],
				...(fixed === undefined ? {} : { fixedBuiltIns: fixed }),
				...(options.builtIn === undefined && INSTALLED ? { installed: true } : {}),
				tested: [tested],
				omitted,
				// This process loaded the server's code: its module is the start script whose graph is recorded.
				bases: recorded ? { kind: "recorded", bootstrap: SERVER_MODULE } : { kind: "installed" },
				port: 0,
				// The Pi Roam this process runs: what a plugin's Pi Roam peer range is judged against, and what `new`
				// writes.
				version: version(),
				worker: WORKER,
				workerIdleMs: idleMs,
				...(recorder === undefined ? {} : { telemetry: recorder }),
				memo: MEMO,
				...(codeCache === undefined ? {} : { codeCache }),
				...(FACET_CACHE === undefined ? {} : { facetCache: FACET_CACHE }),
				...(api === undefined ? {} : { api }),
				hostExports: fixed !== undefined && shareNames ? CHECKOUT_EXPORTS : HOST_EXPORTS,
				facets: [
					{ name: "pi.test-sign-in", facet: signIns.facet },
					...(options.facets ?? []),
					// A copy of the chrome among `shipped` serves it itself.
					...(options.leaveOut?.includes("chrome") === true && !chromeShipped
						? [{ name: "pi.test-locale-choice", facet: NO_LANGUAGE_PICK }]
						: []),
				],
				onStop: options.supervised ?? (() => {}),
				supervised: options.supervised !== undefined,
				failedStarts: [],
				modelCatalogOrigin: options.modelCatalogOrigin ?? null,
				onError: (error) => {
					if (error.kind === "apply_waiting") waiting.push(error.error);
					else if (error.kind === "page_error") pageErrors.push(error.error);
					// What waits for a plugin the test left out is expected, as for one switched off (the server's reporter
					// drops those): Chord says it once a server lived five seconds, however long the case.
					else if (error.kind === "host" && aboutExcluded(error.error, omitted)) return;
					else errors.push(error);
				},
			},
			context,
		);
		const host = server.runtime.host;
		const clients: Host<PiRoamPrincipal>[] = [];
		/** Set once the server closed: only then may its data directory go. */
		let closed = false;
		/** Set once a restart's server runs: the data directory is its own from then on. */
		let handedOver = false;
		const stopOnce = async (ctx: Context): Promise<void> => {
			const failed: unknown[] = [];
			for (const client of clients.splice(0)) {
				await client.close(ctx).catch((error: unknown) => void failed.push(error));
			}
			try {
				await server.close(ctx);
				closed = true;
			} finally {
				signIns.close();
				await rm(tested, { recursive: true, force: true });
			}
			if (failed.length > 0) throw new AggregateError(failed, "testServer: a client's close failed");
		};
		let stopping: Promise<void> | undefined;
		const stop = (ctx: Context): Promise<void> => {
			stopping ??= stopOnce(ctx);
			return stopping;
		};
		return {
			dataDir,
			home,
			port: server.port,
			host,
			userRoot,
			shippedRoot: shippedLinks,
			plugins: server.plugins,
			errors,
			waiting,
			pageErrors,
			idleMs,
			client: async (principal, ctx, { host } = {}) => {
				const headers = {
					authorization: `Bearer ${signIns.issue(principal)}`,
					...(host === undefined ? {} : { host }),
				};
				const client = await clientWith(headers, server.port, ctx);
				clients.push(client);
				return client;
			},
			token: (principal) => signIns.issue(principal),
			workers: async (ctx) => (await server.runner.now(ctx))?.state() ?? {},
			count: (name) => {
				if (recorder === undefined) throw new Error("testServer: a server without the recorder counts nothing");
				return recorder
					.getMetrics()
					.filter((metric) => metric.name === name)
					.reduce((sum, metric) => sum + metric.value, 0);
			},
			apply: async (ctx) => {
				const result = await server.runtime.apply(ctx);
				return recorded ? result : pluginApply(result);
			},
			restart: async (ctx) => {
				await stop(ctx);
				const next = await startTestServer({ ...options, dataDir }, root, codeCache, ctx);
				handedOver = true;
				return next;
			},
			stop,
			close: async (ctx) => {
				try {
					await stop(ctx);
				} finally {
					if (closed && !handedOver) {
						await rm(dataDir, { recursive: true, force: true });
						await rm(root, { recursive: true, force: true });
					}
				}
			},
		};
	} catch (error) {
		await rm(tested, { recursive: true, force: true });
		if (owned === undefined) await rm(root, { recursive: true, force: true });
		throw error;
	}
}

/** Links `dir` into the shipped root `root` (again at a restart: the link made before is replaced). */
async function linkShipped(dir: string, root: string): Promise<void> {
	const link = join(root, basename(dir));
	await rm(link, { force: true });
	await symlink(dir, link, "dir");
}

/**
 * The built-in root, selecting the plugin folders to keep in place so the run's facet cache sees the same checkout
 * paths on every server. A name in `leaveOut` must be a top-level directory where discovery found a plugin.
 */
export async function builtInRoot(
	builtIn: string,
	leaveOut: readonly string[] | undefined,
	context: Context,
): Promise<{ path: string; required: true; only?: readonly string[] }> {
	const root = { path: builtIn, required: true } as const;
	if (leaveOut === undefined) return root;
	const { plugins } = await discoverPlugins([resolve(builtIn)], { kinds: Object.keys(KINDS) }, context);
	const entries = await readdir(builtIn, { withFileTypes: true });
	const dirs = new Set(entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name));
	const named = new Set<string>();
	const left = new Set(leaveOut);
	const only: string[] = [];
	for (const plugin of plugins) {
		const top = plugin.name.split("/", 1)[0]!;
		if (plugin.layout !== "directory" || !dirs.has(top)) continue;
		named.add(top);
		if (!left.has(top)) only.push(plugin.name);
	}
	const unknown = leaveOut.filter((name) => !named.has(name));
	if (unknown.length > 0) throw new Error(`testServer: leaveOut names no built-in plugin: ${unknown.join(", ")}`);
	return { ...root, only };
}

/**
 * The manifest names of the checkout's built-ins a test server's root `builtIn` runs without: the folders `leaveOut`
 * names, and those a partial copy doesn't hold (by the folder's presence: a copy's folder whose `plugin.json` is broken
 * is still there, and judged). What the required set leaves out.
 */
export async function omittedNames(builtIn: string, leaveOut: readonly string[]): Promise<ReadonlySet<PluginName>> {
	const left = new Set(leaveOut);
	const names = new Set<PluginName>();
	for (const entry of await readdir(PLUGINS, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const manifest = await readFile(join(PLUGINS, entry.name, "plugin.json"), "utf8").catch(() => undefined);
		if (manifest === undefined) continue;
		const held = builtIn === PLUGINS || (await stat(join(builtIn, entry.name)).catch(() => undefined))?.isDirectory();
		// The checkout's own manifests: well formed (`test/built-in-manifests.test.ts`).
		if (left.has(entry.name) || held !== true) names.add((JSON.parse(manifest) as { name: PluginName }).name);
	}
	return names;
}

/**
 * The API a server whose built-in root is `builtIn` builds against: Pi Roam's, with the built-in contracts
 * (`@earendil-works/pi-roam/v1/<plugin>`, `/v1/<facet>/<plugin>`) resolved in `builtIn` instead of Pi Roam's own
 * `plugins/`. Its `package.json` gets Pi Roam's contract patterns rebased onto it (`./plugins/*` becomes `./*`), so a
 * copy's plugins import the copy's contracts: an edit of one reaches its importers, and every build finds them in the
 * root it was given (watched from the start). Pi Roam's own built-in root keeps Pi Roam's API.
 */
async function copyApi(builtIn: string): Promise<AppApi | undefined> {
	const dir = await realpath(builtIn);
	if (dir === (await realpath(PLUGINS))) return undefined;
	const roamPackage = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")) as {
		exports: Record<string, unknown>;
	};
	const exports: Record<string, { source: string }> = {};
	for (const [key, target] of Object.entries(roamPackage.exports)) {
		// Pi Roam's own package.json: a pattern's target is a conditions object naming `./plugins/*/<file>` under
		// `source`.
		const source = (target as { source?: string }).source;
		if (key.includes("*") && source?.startsWith("./plugins/") === true)
			exports[key] = { source: `./${source.slice("./plugins/".length)}` };
	}
	const manifest = join(dir, "package.json");
	const own = JSON.parse(await readFile(manifest, "utf8").catch(() => "{}")) as Record<string, unknown>;
	await writeFile(manifest, `${JSON.stringify({ ...own, exports }, null, "\t")}\n`);
	return { ...PLUGIN_API, files: { ...PLUGIN_API_FILES, dir } };
}

/** The chrome's declared name: a shipped copy of it serves `LocaleChoice` itself. */
const CHROME = "pi.chrome";

/** The name plugin folder `dir`'s manifest declares (`undefined`: none, or one that isn't JSON with a name). */
async function manifestName(dir: string): Promise<string | undefined> {
	const text = await readFile(join(dir, "plugin.json"), "utf8").catch(() => undefined);
	if (text === undefined) return undefined;
	try {
		const { name } = JSON.parse(text) as { readonly name?: unknown };
		return typeof name === "string" ? name : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The real path of the plugin directory `plugin` (a relative one from the working directory): a link to a path that is
 * no directory would leave the plugins' root empty, and the start pass without the plugin.
 */
async function pluginDirectory(plugin: string): Promise<string> {
	const dir = await realpath(resolve(plugin)).catch(() => undefined);
	if (dir === undefined || !(await stat(dir)).isDirectory()) {
		throw new Error(`testServer: no plugin directory at ${plugin}`);
	}
	return dir;
}

/** How long a test server's worker idles before it stops itself, by default. */
const TEST_IDLE_MS = 300;

/** A client host connected over WebSocket on `port` with `headers`, loaded with no plugins. */
async function clientWith(
	headers: Readonly<Record<string, string>>,
	port: number,
	context: Context,
): Promise<Host<PiRoamPrincipal>> {
	// `ws`'s client: Node's own (undici) sends no `Host` but the address's.
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, { headers });
	// A get waits as a page's does (the host's default deadline): a first hold may wait for the worker plugins' first
	// build and a fork, and no deadline of a test's own races the machine (a fixed one failed under load).
	const client = createHost<PiRoamPrincipal>({ onError: (error) => console.error("client:", error) });
	client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
	await client.load([], context);
	return client;
}
