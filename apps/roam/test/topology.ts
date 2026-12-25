// The test topology: Pi Roam's server and its session workers as hosts in one process, linked in memory, each with its
// own SQLite store, the plugins' facets imported as modules (no build). The base's pieces are the real ones
// (`serverCoreFacet`, `admitRoute`, `workerCoreFacet`); the route starts a worker as a host, not a process, and the
// runner it contributes is asked by the start pass alone. `SessionAccess` comes from the agents probe (the answers a
// test sets) or from the sessions plugin (a real session's agent thing). `reload` renews a plugin's facet
// object on the server or a worker (its objects restart, as after an edit); `count` reads the server's metrics.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { hostname, tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import {
	type Address,
	type ChordStore,
	createHost,
	type Facet,
	type Host,
	type HostError,
	type LoadReport,
	memoryLinkPair,
	openStore,
	sqliteBackend,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { createHttp, type HttpError } from "@earendil-works/chord/http";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import { BACKGROUND_CONTEXT, type PiRoamPrincipal, Server, Session } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { builtInPlugin, ids, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { SERVER, workerPrincipal } from "../src/app.ts";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import { CurrentWorkers } from "../src/current-workers.ts";
import { inOneDirectory, serverLog } from "../src/files.ts";
import { idlePluginsView } from "../src/idle-plugins-view.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { admitRoute, nameLinks, serverCoreFacet, usedRunner } from "../src/server.ts";
import thingsServer from "../src/things/server.ts";
import { workerCoreFacet, workerRuntime } from "../src/worker.ts";
import agentsProbeServer from "./plugins/agents-probe/server.ts";
import probeServer from "./plugins/probe/server.ts";
import probeWorker from "./plugins/probe/worker.ts";

/** How long a host of the topology waits for an object to go live: a failing test fails in seconds. */
const READY = 5000;

/** A plugin as a host loads it. */
type Plugin = { readonly name: string; readonly facet: Facet<PiRoamPrincipal> };

/** The server's plugins, by name: the base's own and the probe. */
const SERVER_PLUGINS: readonly Plugin[] = [
	await pluginFacet(builtInPlugin("control"), "server", BACKGROUND_CONTEXT),
	await pluginFacet(builtInPlugin("runner"), "server", BACKGROUND_CONTEXT),
	{ name: "roam-test-probe", facet: probeServer },
];

/**
 * Who serves `SessionAccess` on the server: the agents probe, from the answers a test sets (`letIn`, `shut`), or the
 * sessions plugin, from a real session's agent thing.
 */
export type Agents = "probe" | "sessions";

/** The server plugin serving `SessionAccess` (see `Agents`). */
const AGENTS: Readonly<Record<Agents, Plugin>> = {
	probe: { name: "roam-test-agents-probe", facet: agentsProbeServer },
	sessions: await pluginFacet(builtInPlugin("sessions"), "server", BACKGROUND_CONTEXT),
};

/** A worker's plugins, by name. */
const WORKER_PLUGINS: readonly Plugin[] = [
	await pluginFacet(builtInPlugin("runner"), "worker", BACKGROUND_CONTEXT),
	{ name: "roam-test-probe", facet: probeWorker },
];

/** One session's worker in the topology. */
type Worker = { readonly host: Host<PiRoamPrincipal>; readonly store: ChordStore; facets: readonly Plugin[] };

/** A running topology. */
export type Topology = {
	readonly server: Host<PiRoamPrincipal>;
	/** The session workers started so far, by session id. */
	readonly workers: ReadonlyMap<string, Worker>;
	/** What the hosts reported in the background, and the workers whose `close` was called (idle). */
	readonly errors: readonly (
		| HostError
		| { readonly kind: "http"; readonly error: HttpError }
		| { readonly kind: "load_failed"; readonly failed: LoadReport["failed"] }
	)[];
	readonly closed: readonly string[];
	/** The Chord incarnation of session `session`'s current worker as the server records it (`ServerRuntime`'s). */
	currentWorker(session: string): string | undefined;
	/** The sum of the server's metric `name` so far (`chord.query.runs`, `chord.query.probes`, ...). */
	count(name: string): number;
	/** A client host connected to the server as `principal`, loaded with no plugins. */
	client(principal: PiRoamPrincipal): Promise<Host<PiRoamPrincipal>>;
	/** Reloads plugin `name` on the server (or on session `session`'s worker): every object of it restarts. */
	reload(name: string, session?: string): Promise<void>;
	close(): Promise<void>;
};

/**
 * Starts a topology: the server loaded, with its route to session workers; `idleMs` is each worker's idle time, `agents`
 * who serves `SessionAccess`.
 */
export async function topology(context: Context, idleMs = 60_000, agents: Agents = "probe"): Promise<Topology> {
	// The topology's own root: the data directory inside, so its close removes only what it made.
	const root = await mkdtemp(join(tmpdir(), "pi-roam-topology-"));
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const errors: Topology["errors"][number][] = [];
	const closed: string[] = [];
	const workers = new Map<string, Worker>();
	const clients: Host<PiRoamPrincipal>[] = [];
	const store = await storeAt(context);
	const telemetry = new InMemoryTelemetryContext();
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: SERVER,
		principalKey: callerKey,
		store,
		telemetry,
		readyTimeout: READY,
		onError: (error) => errors.push(error),
	});
	// Each session's current worker, as the server records it: the sessions plugin's report fence reads it.
	const current = new CurrentWorkers();
	const startWorker = async (address: Address<typeof Session>) => {
		const session = address.params.session;
		const workerStore = await storeAt(context);
		const host = createHost<PiRoamPrincipal>({
			address,
			principal: workerPrincipal(session),
			principalKey: callerKey,
			store: workerStore,
			readyTimeout: READY,
			onError: (error) => errors.push(error),
		});
		const images = await createNodePiImages({ worker: false });
		const runtime = workerRuntime({
			session,
			host,
			store: workerStore,
			dir: join(dataDir, "workers", session),
			idleMs,
			images,
			codemode: { worker: undefined },
			close: () => void closed.push(session),
		});
		const facets = [{ name: "pi.worker", facet: workerCoreFacet(runtime) }, ...WORKER_PLUGINS];
		workers.set(session, { host, store: workerStore, facets });
		const [up, down] = memoryLinkPair();
		host.connect(up, { principal: SERVER, trusted: true }, context);
		// Not awaited: the route gets the link before the worker loaded (its load may wait on the server).
		void host.load(facets, context).then(
			(report) => report.failed.length > 0 && errors.push({ kind: "load_failed", failed: report.failed }),
			(error: unknown) => errors.push({ kind: "load_failed", failed: [{ plugin: session, error }] }),
		);
		return { ...current.track(session, down), principal: workerPrincipal(session), trusted: true as const };
	};
	const sessions = server.route(Session, { authorize: () => true, admit: admitRoute, resolve: startWorker }, context);
	const failures = new PluginFailures();
	const used = usedRunner(server, context);
	const dirs = inOneDirectory(dataDir);
	const { reader } = await openConfig(await configPlaces(dirs.config, NO_ADMIN), context);
	const runtime: ServerRuntime = {
		config: reader,
		dataDir,
		stateDir: dirs.state,
		cacheDir: dirs.cache,
		modelCatalogOrigin: null,
		// No environments plugin here: nothing reads it.
		home: ids.folder(join(root, "home")),
		machine: { user: userInfo().username, hostname: hostname() },
		host: server,
		store,
		sessions,
		worker: { entry: "", execArgv: [] },
		workerIdleMs: idleMs,
		workerScripts: async () => [],
		excluded: () => [],
		listening: () => undefined,
		apply: () => Promise.reject(new Error("topology: no apply")),
		// No apply and no runner here: its workers are hosts, which report nothing.
		plugins: idlePluginsView(failures),
		workerReported: (session, report) => failures.worker(session, report),
		currentWorker: (session) => current.of(session),
		runner: (ctx) => used.now(ctx),
		supervised: false,
		stop: () => {},
		restart: () => {},
		startCheck: () => Promise.reject(new Error("topology: no restart")),
		failedStarts: [],
		log: serverLog(dirs.state),
		// No listener: no link to close.
		closeLinks: () => {},
		nameLinks: (names) => nameLinks(server, names, context),
		newPlugin: () => Promise.reject(new Error("topology: no plugin repositories")),
	};
	// Chord's HTTP component without a listener: its registries are served (the probe's route, `LinkOpened`).
	const http = createHttp(server, { onError: (error) => errors.push({ kind: "http", error }) }, context);
	let serverFacets: readonly Plugin[] = [
		{ name: "chord.http", facet: http.facet },
		{ name: "pi.server", facet: serverCoreFacet(runtime) },
		// Part of the base even with the agents probe: control's tool switches contribute a thing value.
		{ name: "pi.things", facet: thingsServer },
		...SERVER_PLUGINS,
		AGENTS[agents],
	];
	throwFailed(await server.load(serverFacets, context));
	return {
		server,
		workers,
		errors,
		closed,
		currentWorker: (session) => current.of(ids.session(session)),
		count: (name) =>
			telemetry
				.getMetrics()
				.filter((metric) => metric.name === name)
				.reduce((sum, metric) => sum + metric.value, 0),
		client: async (principal) => {
			const [toServer, fromClient] = memoryLinkPair();
			const client = createHost<PiRoamPrincipal>({ readyTimeout: READY, onError: (error) => errors.push(error) });
			server.accept(fromClient, { principal }, context);
			client.connect(toServer, { principal: SERVER }, context);
			await client.load([], context);
			clients.push(client);
			return client;
		},
		reload: async (name, session) => {
			// A new facet object of the same setup: the host takes it as changed code, as after an edit.
			const renewed = (facets: readonly Plugin[]) =>
				facets.map((plugin) => (plugin.name === name ? { ...plugin, facet: { ...plugin.facet } } : plugin));
			if (session === undefined) {
				serverFacets = renewed(serverFacets);
				throwFailed(await server.reload(serverFacets, context));
				return;
			}
			const worker = workers.get(session)!;
			worker.facets = renewed(worker.facets);
			throwFailed(await worker.host.reload(worker.facets, context));
		},
		close: async () => {
			for (const client of clients.splice(0)) await client.close(context);
			for (const { host, store: workerStore } of workers.values()) {
				await host.close(context);
				await workerStore.close(context);
			}
			await http.close(context);
			await server.close(context);
			reader.close();
			await store.close(context);
			await rm(root, { recursive: true, force: true });
		},
	};
}

/** An in-memory store. */
async function storeAt(context: Context): Promise<ChordStore> {
	return await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
}

/** Throws the failures of a load or a reload. */
function throwFailed(report: Pick<LoadReport, "failed">): void {
	if (report.failed.length === 0) return;
	const names = report.failed.map(({ plugin }) => plugin).join(", ");
	throw new Error(`topology: plugins failed to load: ${names}`, { cause: report.failed[0]!.error });
}
