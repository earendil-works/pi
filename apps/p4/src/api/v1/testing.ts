// p4's API v1 for plugin tests (`@earendil-works/p4/v1/testing`), so a built-in and a third-party plugin test the same
// way, in the plugin's own `test/` folder, and no plugin test imports p4's base. `testPlugin`: one facet built as
// production builds it, on a host of its own beside the base's facet. `testServer`: p4's real server in the test's
// process with the built-in plugins and the plugins under test, its session workers as real processes, clients signed
// in as any principal the test names (`test-sign-in.ts`: p4's base has no sign-in of its own). `workerScripts`: the
// worker scripts of a root's plugins as a Pi builds them, what a runner's (or a wrap's) start and reload ship.
// `openPage` and `Browser`: a page test's server and headless browser (`open-page.ts`, `browser.ts`). `person` and
// `owner`: the people a test signs in as (`test-people.ts`). `testHarness`: a plugin's harness part run with an agent
// on a faux model, the session's worker in the test's process linked to a test server (`test-harness.ts`).

import { rmSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink } from "node:fs/promises";
import { hostname, tmpdir, userInfo } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import {
	type ChordStore,
	createHost,
	type Host,
	memoryLinkPair,
	type PluginFacet,
	type Watchable,
	webSocketLink,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import {
	BuildMemo,
	testPlugin as chordTestPlugin,
	createPlugins,
	discoverPlugins,
	type PluginScript,
	type PluginsState,
	type TestedPlugin,
} from "@earendil-works/chord/plugins";
import { Server, Session } from "@earendil-works/p4/v1";
import type { ApplyResult, ServerRuntime, WorkerState } from "@earendil-works/p4/v1/server";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import type { ImageProcessor } from "@earendil-works/pi-durable/tools";
import { API, callerKey, KINDS, type P4Principal, SERVER, workerPrincipal } from "../../app.ts";
import { idlePluginsView } from "../../idle-plugins-view.ts";
import { INSTALLED, PLUGINS, ROOT, WORKER } from "../../install.ts";
import { PluginFailures } from "../../plugin-failures.ts";
// The processes' own maps: a worker facet gets a worker's modules (never the server's), as in a real worker.
import {
	admitRoute,
	IDLE_MS,
	SERVER_MODULE,
	SERVER_MODULES,
	type ServerError,
	serverCoreFacet,
	startServer,
	usedRunner,
} from "../../server.ts";
import { WORKER_MODULES, workerCoreFacet, workerRuntime } from "../../worker.ts";
import type { SessionId } from "./ids.ts";
import { testSignIns } from "./test-sign-in.ts";

export type { TestedPlugin } from "@earendil-works/chord/plugins";
export type { ServerError } from "../../server.ts";
export { BROWSER_SKIP, Browser, DESKTOP, PHONE, SHOTS, type Viewport } from "./browser.ts";
export { type OpenedPage, type OpenPageOptions, openPage, type PagePerson } from "./open-page.ts";
export { type TestHarness, type TestHarnessOptions, type ToolResultText, testHarness } from "./test-harness.ts";
export { ids } from "./test-ids.ts";
export { TEST_MODEL_PROVIDER, testModelProvider } from "./test-model-provider.ts";
export { owner, person } from "./test-people.ts";

/**
 * Which facet of a plugin a test loads: its server facet, or its worker facet on session `session`'s worker. Each gets
 * the base's facet as its real host has it, with a directory of its own (a new temporary one, removed at the close):
 * the server's `ServerRuntime` (it does not listen, starts no session worker and applies nothing), or the worker's
 * `WorkerRuntime` and `WorkerBusy`, with its idle time `idleMs` (5 minutes by default) and `close`, what its
 * `WorkerRuntime.close` does (nothing by default; a real worker exits).
 */
export type TestedFacet =
	| { readonly kind: "server"; readonly stubs?: readonly PluginFacet<P4Principal>[] }
	| {
			readonly kind: "worker";
			readonly session: SessionId;
			readonly idleMs?: number;
			readonly close?: () => void;
			readonly stubs?: readonly PluginFacet<P4Principal>[];
			/**
			 * The facets of a stand-in server the worker's host is linked to, as a real worker is to its server (the
			 * worker's principal on that link): what serves the server contracts the facet holds (stand-ins of the plugins
			 * it uses there). Without it the worker has no server.
			 */
			readonly server?: readonly PluginFacet<P4Principal>[];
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
): Promise<TestedPlugin<P4Principal>> {
	// The test's own folder: its directory and its work root inside, so its close removes only what it made. A real
	// path, as `ServerRuntime.dataDir` promises (on macOS the temporary folder is behind a link).
	const own = await realpath(await mkdtemp(join(tmpdir(), "p4-test-plugin-")));
	const dir = join(own, "data");
	await mkdir(dir, { mode: 0o700 });
	let server: Host<P4Principal> | undefined;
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
		const tested = await chordTestPlugin<P4Principal>(
			root,
			{
				kind: facet.kind,
				api: API,
				kinds: Object.keys(KINDS),
				platform: KINDS[facet.kind].platform,
				stubs: facet.stubs ?? [],
				hostStubs: (tested, store) => {
					if (worker === undefined) return serverStubs(tested, store, dir, join(own, "work"), context);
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
				.finally(() => rm(own, { recursive: true, force: true }));
		return tested;
	} catch (error) {
		await server?.close(context);
		await rm(own, { recursive: true, force: true });
		throw error;
	}
}

/**
 * A stand-in server at `Server()` with `facets`, loaded (not awaited: the worker's load may wait on it, as a real
 * worker's does) and linked to `worker`, session `session`'s worker host, as the server's route links a worker.
 */
function standInServer(
	worker: Host<P4Principal>,
	session: SessionId,
	facets: readonly PluginFacet<P4Principal>[],
	context: Context,
): Host<P4Principal> {
	const server = createHost<P4Principal>({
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

/** The base's facet of the server on the test's host, with a runtime whose server does not listen. */
function serverStubs(host: Host<P4Principal>, store: ChordStore, dataDir: string, workRoot: string, context: Context) {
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
		dataDir,
		workRoot,
		machine: { user: userInfo().username, hostname: hostname() },
		host,
		store,
		sessions,
		worker: { entry: "", execArgv: [] },
		workerIdleMs: IDLE_MS,
		workerScripts: async () => [],
		listening: () => undefined,
		apply: () => Promise.reject(new Error("testPlugin: the plugin tier applies nothing")),
		plugins: idlePluginsView(failures),
		workerReported: (session, report) => failures.worker(session, report),
		// The plugin tier starts no session worker: none is current.
		currentWorker: () => undefined,
		runner: (ctx) => used.now(ctx),
		stop: () => {},
		restart: () => {},
		// The plugin tier opens no link.
		closeLinks: () => {},
	};
	return [{ name: "p4.server", facet: serverCoreFacet(runtime) }];
}

/** The base's facet of a worker on the test's host, as a real worker loads it. */
function workerStubs(
	facet: Extract<TestedFacet, { readonly kind: "worker" }>,
	host: Host<P4Principal>,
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
	return [{ name: "p4.worker", facet: workerCoreFacet(runtime) }];
}

/**
 * The worker scripts of the plugins in `root` (a directory of plugins, as a Pi's roots are), built as a Pi builds them:
 * what a runner's start and reload ship, for a runner's or a wrap's tests without a server. A root that does not exist
 * or holds a plugin discovery refuses rejects, naming the problems; a plugin whose build fails is in the set as its
 * failed build, as a Pi ships it.
 */
export async function workerScripts(root: string, context: Context): Promise<readonly PluginScript[]> {
	// One build, closed at once: the watcher it starts has nothing to report before then.
	const plugins = createPlugins(
		{ roots: [{ path: root, required: true }], api: API, kinds: KINDS, onError: () => {} },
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

/** What a test's server starts with. */
export type TestServerOptions = {
	/**
	 * The plugins under test: their directories (a relative one from the working directory), loaded beside the built-in
	 * plugins from a root of their own; one that is missing or fails to load fails the start.
	 */
	readonly plugins?: readonly string[];
	/** A copy of the built-in plugins that the test edits and applies; p4's own by default. */
	readonly builtIn?: string;
	/**
	 * Built-in plugins left out, by name (their directory's): a component test whose plugin brings its own page root
	 * leaves out the chrome. A name that is no built-in plugin is refused (a typo in a test).
	 */
	readonly leaveOut?: readonly string[];
	/**
	 * A data directory a stopped test server left, to start on again (the new server owns it: its close removes it);
	 * by default a new one, in a temporary root of the server's own.
	 */
	readonly dataDir?: string;
	/** How long a worker idles before it stops itself: 300 ms by default, so a test sees it stop. */
	readonly idleMs?: number;
};

/** A test's server: p4's real one, on its own data directory. */
export type TestServer = {
	readonly dataDir: string;
	/** Where it listens on `127.0.0.1`. */
	readonly port: number;
	/** The server's host: `host.root` runs code as the server; its registries are the base's (`ServerRuntime`, ...). */
	readonly host: Host<P4Principal>;
	/** The data directory's user root (`<data directory>/plugins`), where a test writes plugins of its own to apply. */
	readonly userRoot: string;
	/** The plugins' marks: what an apply would build (`dirty`); a test waits on them before it applies an edit. */
	readonly plugins: Watchable<PluginsState>;
	/** What the server reported in the background. */
	readonly errors: readonly ServerError[];
	/** How long its workers idle before they stop themselves. */
	readonly idleMs: number;
	/** A new client over WebSocket, as a browser's page is (closed with the server), signed in as `principal`. */
	client(principal: P4Principal, context: Context): Promise<Host<P4Principal>>;
	/**
	 * A new token signed in as `principal`, for a request's `Authorization: Bearer <token>` (an HTTP route's test); its
	 * tokens and their principals go when the server stops.
	 */
	token(principal: P4Principal): string;
	/** Each session's worker as the runner the base uses sees it (the one runner with the wraps over it). */
	workers(context: Context): Promise<Readonly<Record<SessionId, WorkerState>>>;
	/**
	 * Builds the changed plugins and rolls them out through the base's one apply path, as `p4 apply` does: the rollout,
	 * the base files that need a restart, whether every base was compared, and the apply's record.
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
 * Starts p4's real server in this process on a new temporary data directory (or on `options.dataDir`): the built-in
 * plugins, the plugins under test and the data directory's user root, built as a Pi builds them; its session workers
 * forked as real processes. Its sessions work in a work root inside a temporary root of its own (kept across a
 * restart); its close removes that root and the data directory, nothing beside them. In a checkout, its plugins'
 * builds and its page's base come from the process's build memo while what they read is unchanged (`MEMO`), and the
 * roots of links it loads the tested plugins and the kept built-ins through are the process's when what they link is
 * the checkout's (`rootOfLinks`): the same for every server with the same plugins and `leaveOut`, removed when the process
 * exits. A root linking a copy (a `builtIn` copy, a copied plugin) is the server's own, removed at its stop.
 */
export function testServer(options: TestServerOptions, context: Context): Promise<TestServer> {
	return startTestServer(options, undefined, context);
}

/** The checkout p4 runs from (`apps/p4` two levels below it); unused in a release. */
const CHECKOUT = resolve(ROOT, "..", "..");

/**
 * The process's build memo (Chord's `BuildMemo`, ERNDL-1586): a test server's plugin builds and page base are kept
 * across the servers of the process while nothing they read changed, for what lies in the checkout: tests never write
 * there, they edit copies, which build as a server's own. None in a release: its files lie under `node_modules`, which
 * the memo compares by install alone, so it would keep nothing and walk for nothing.
 */
const MEMO = INSTALLED ? undefined : new BuildMemo({ under: [CHECKOUT] });

/** Whether `dir` lies in the checkout the memo serves: a root linking only such directories is the process's. */
const inCheckout = (dir: string): boolean =>
	MEMO !== undefined && (dir === CHECKOUT || dir.startsWith(`${CHECKOUT}${sep}`));

/** `testServer` in the temporary root `owned` (a restart's), else a new one. */
async function startTestServer(
	options: TestServerOptions,
	owned: string | undefined,
	context: Context,
): Promise<TestServer> {
	// A real path, as the server makes its data directory (on macOS the temporary folder is behind a link).
	const root = owned ?? (await realpath(await mkdtemp(join(tmpdir(), "p4-test-"))));
	const dataDir = options.dataDir ?? join(root, "data");
	const workRoot = join(root, "work");
	const builtIn = options.builtIn ?? PLUGINS;
	const userRoot = join(dataDir, "plugins");
	const idleMs = options.idleMs ?? TEST_IDLE_MS;
	const errors: ServerError[] = [];
	const signIns = testSignIns();
	/** The roots of links the server loads through: each removed at its stop when it is the server's own. */
	const roots: RootOfLinks[] = [];
	try {
		const dirs = await Promise.all((options.plugins ?? []).map(pluginDirectory));
		const tested = await rootOfLinks(
			"p4-tested-",
			dirs.every(inCheckout) ? JSON.stringify(["tested", dirs]) : undefined,
			async (made) => {
				for (const dir of dirs) await symlink(dir, join(made, basename(dir)), "dir");
			},
		);
		roots.push(tested);
		// Without left-out plugins the built-in root is used as it is; with some, a root of links to the others.
		const leaveOut = options.leaveOut;
		const kept =
			leaveOut === undefined
				? undefined
				: await rootOfLinks(
						"p4-built-in-",
						options.builtIn === undefined && inCheckout(PLUGINS)
							? JSON.stringify(["kept", [...leaveOut].sort()])
							: undefined,
						(made) => linkBuiltIn(builtIn, leaveOut, made, context),
					);
		if (kept !== undefined) roots.push(kept);
		const server = await startServer(
			{
				dataDir,
				workRoot,
				roots: [
					// A release's own plugins are installed (D210); a copy a test edits, or a checkout's, is source.
					options.builtIn === undefined && INSTALLED
						? { path: kept?.path ?? PLUGINS, required: true, installed: true }
						: { path: kept?.path ?? builtIn, required: true },
					{ path: tested.path, required: true },
					{ path: userRoot, required: false },
				],
				// This process loaded the server's code: its module is the start script whose graph is recorded.
				bases: INSTALLED ? { kind: "installed" } : { kind: "recorded", bootstrap: SERVER_MODULE },
				port: 0,
				version: "test",
				worker: WORKER,
				workerIdleMs: idleMs,
				memo: MEMO,
				facets: [{ name: "p4.test-sign-in", facet: signIns.facet }],
				onStop: () => {},
				onError: (error) => errors.push(error),
			},
			context,
		);
		const host = server.runtime.host;
		const clients: Host<P4Principal>[] = [];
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
				for (const each of roots) await each.remove();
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
			port: server.port,
			host,
			userRoot,
			plugins: server.plugins,
			errors,
			idleMs,
			client: async (principal, ctx) => {
				const client = await clientWith({ authorization: `Bearer ${signIns.issue(principal)}` }, server.port, ctx);
				clients.push(client);
				return client;
			},
			token: (principal) => signIns.issue(principal),
			workers: async (ctx) => (await server.runner.now(ctx))?.state() ?? {},
			apply: (ctx) => server.runtime.apply(ctx),
			restart: async (ctx) => {
				await stop(ctx);
				const next = await startTestServer({ ...options, dataDir }, root, ctx);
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
		for (const each of roots) await each.remove();
		if (owned === undefined) await rm(root, { recursive: true, force: true });
		throw error;
	}
}

/**
 * Links every plugin folder of the built-in root `builtIn` (a relative one from the working directory; one repository)
 * into `kept` but the plugins named in `leaveOut`, each of which must be one of its plugin folders: a directory at its
 * top in which discovery finds a plugin, as the server's would. `kept` is a root of repositories, one per link, named
 * as in the built-in root; the repository's `package.json` stays behind (it lists folders, and a link leaving a
 * repository is refused; the built-ins have no dependencies to install). Each link names its folder by its absolute
 * path, so it resolves from `kept` as from the root.
 */
async function linkBuiltIn(
	builtIn: string,
	leaveOut: readonly string[],
	kept: string,
	context: Context,
): Promise<void> {
	const root = resolve(builtIn);
	const { plugins } = await discoverPlugins([root], { kinds: Object.keys(KINDS) }, context);
	const entries = await readdir(root, { withFileTypes: true });
	const named = new Set<string>();
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const dir = await realpath(join(root, entry.name));
		if (plugins.some((plugin) => plugin.dir === dir || plugin.dir.startsWith(`${dir}${sep}`))) named.add(entry.name);
	}
	const unknown = leaveOut.filter((name) => !named.has(name));
	if (unknown.length > 0) throw new Error(`testServer: leaveOut names no built-in plugin: ${unknown.join(", ")}`);
	const left = new Set(leaveOut);
	for (const name of named) if (!left.has(name)) await symlink(join(root, name), join(kept, name));
}

/** A root of links a server loads plugins through, and its removal (nothing for one of the process's). */
type RootOfLinks = { readonly path: string; readonly remove: () => Promise<void> };

/**
 * A root of links made by `fill` in a new temporary directory named `prefix…`. With a `key` (what it holds, when that
 * is the checkout's: the tested plugins' directories, or what the built-in root leaves out) it is the process's, made at
 * its first use and shared by every server with the same key, since a root's real path is part of what a build is kept
 * by (`MEMO`); removed when the process exits. Without one it is the server's own, removed at its stop: a root linking a
 * copy follows the copy's changes only through a fresh discovery. A root whose making failed is removed at once.
 */
async function rootOfLinks(
	prefix: string,
	key: string | undefined,
	fill: (made: string) => Promise<void>,
): Promise<RootOfLinks> {
	if (key === undefined) {
		const made = await filled(prefix, fill);
		return { path: made, remove: () => rm(made, { recursive: true, force: true }) };
	}
	let shared = linkRoots.get(key);
	if (shared === undefined) {
		const making = filled(prefix, fill).then((made) => {
			madeRoots.add(made);
			return made;
		});
		shared = making;
		linkRoots.set(key, making);
		making.catch(() => {
			if (linkRoots.get(key) === making) linkRoots.delete(key);
		});
	}
	return { path: await shared, remove: async () => {} };
}

/** A new temporary directory named `prefix…`, filled by `fill`; removed again when `fill` fails. */
async function filled(prefix: string, fill: (made: string) => Promise<void>): Promise<string> {
	const made = await mkdtemp(join(tmpdir(), prefix));
	try {
		await fill(made);
		return made;
	} catch (error) {
		await rm(made, { recursive: true, force: true });
		throw error;
	}
}

// One memo and one set of shared roots per test process: the harness's state, never reloaded (it is no plugin), so
// these are module-level by design.

/** The process's roots of links, by their key (`rootOfLinks`). */
const linkRoots = new Map<string, Promise<string>>();

/** Every root of links the process made: removed at its exit. */
const madeRoots = new Set<string>();

process.once("exit", () => {
	for (const made of madeRoots) rmSync(made, { recursive: true, force: true });
});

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
): Promise<Host<P4Principal>> {
	// Node's WebSocket (undici) takes an init object with headers; the DOM type knows only protocols.
	const init = { headers } as unknown as string[];
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, init);
	// A get waits as a page's does (the host's default deadline): a first hold may wait for the worker plugins' first
	// build and a fork, and no deadline of a test's own races the machine (ERNDL-1412; 10 s, then 30 s, failed under load).
	const client = createHost<P4Principal>({ onError: (error) => console.error("client:", error) });
	client.connect(webSocketLink(socket), { principal: { kind: "server" } }, context);
	await client.load([], context);
	return client;
}
