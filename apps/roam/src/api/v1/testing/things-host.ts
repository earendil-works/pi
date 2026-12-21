// A kind's test host (`kindServer`'s, and the things layer's own tests' `world`): the things plugin's server facet and
// the test's facets on a host with a SQLite store in a file of its own, and the base's runtime with a config reader
// (a stand-in with no file set, or a real one over a device policy folder of the test's own: `admin`). Telemetry is in-memory (counted work), or none
// for a bench measuring memory and time without the recorder's records. Chord's HTTP component is loaded first (no
// listener), as the server's host always has it, so a plugin contributing routes finds the registry served. Only
// `KindServerHost` is `/v1/testing`'s; the rest serves the built-ins' tests only.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT,
	type ChordStore,
	type Context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type HostError,
	openStore,
	type PiRoamPrincipal,
	type PluginFacet,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, createHttp, type ServerConfig, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { InMemoryTelemetryContext, NOOP_TELEMETRY_CONTEXT } from "@earendil-works/pi-telemetry";
import { type ConfigReader, openConfig } from "../../../config/config-reader.ts";
import { configPlaces } from "../../../config/places.ts";
import thingsServer from "../../../things/server.ts";
import { serveConfigFiles, standInConfig, testAdmin } from "./test-config.ts";

/** The things plugin as a host loads it. */
export const THINGS: PluginFacet<PiRoamPrincipal> = { name: "pi.things", facet: thingsServer };

/**
 * The base's `ServerRuntime` as far as the things plugin and the server code holding things read it (the machine's
 * user, "ann": it names the owner's person at the first start; the config reader `config`, `pi.json`'s state the store
 * installs its policy from; `host`, read when used: whose root holds things as the server; no live catalog or worker
 * runner) and the declared config files (`ConfigFiles`, as the base serves them), which a test host serves in the
 * base's place (as `pi.server`, the base's name: `world` loads it unless `more` brings a `pi.server` of its own);
 * loaded beside `THINGS`.
 */
export function runtimeFacet(config: ServerConfig, host?: () => Host<PiRoamPrincipal>): PluginFacet<PiRoamPrincipal> {
	return {
		name: "pi.server",
		facet: defineFacet((facetHost) => {
			serveConfigFiles(facetHost);
			facetHost.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						home: "/",
						config,
						modelCatalogOrigin: null,
						runner: async () => undefined,
						get host() {
							return host?.();
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
}

/** The base's runtime with a config reader that sets no file (`runtimeFacet`, `standInConfig`). */
export const RUNTIME: PluginFacet<PiRoamPrincipal> = runtimeFacet(standInConfig());

/** A running test host. */
export type ThingsHost = {
	readonly host: Host<PiRoamPrincipal>;
	/** Answers `request` through Chord's HTTP component. */
	fetch(request: Request): Promise<Response>;
	/** The store's SQLite file. */
	readonly path: string;
	/**
	 * The Pi's own config folder: its `pi.json` (written with mode 0600) is read with the device policy's, by the real
	 * reader a host given `admin` carries.
	 */
	readonly configDir: string;
	/** What the host reported. */
	readonly errors: readonly HostError[];
	/**
	 * The sum of metric `name` so far (`thingsPlugin.id("world-computes")`, `chord.query.runs`, ...); a host without the
	 * recorder throws.
	 */
	count(name: string): number;
	/** Every row of the things store's table `table` (`ticks`, `pending`, ...) as the file has it now. */
	rows(table: string): Record<string, SQLOutputValue>[];
	/**
	 * How many runs of the things store's persisted job `job` (`pi.things.retire`,
	 * `pi.things.remove`, ...) are unsettled, as the file has them: Chord's run records (`chord.jobs`
	 * documents) not retired yet.
	 */
	runs(job: string): number;
	/**
	 * Renews plugin `name`'s facet object (or replaces it with `facet`): its objects restart, as after an edit. A reload
	 * whose new code fails throws, and the plugin keeps its old code.
	 */
	reload(name: string, context: Context, facet?: Facet<PiRoamPrincipal>): Promise<void>;
	/** Closes the host and its store, keeping the file (a restart: a next world opens it with `at`). */
	stop(context: Context): Promise<void>;
	/**
	 * Crashes it: the store closes under the live host, as when the process dies (a persisted job's running runs are
	 * not written back, so the next start counts the crash); the host is closed after, its writes failing.
	 */
	crash(context: Context): Promise<void>;
	/** Stops it (if it still runs) and removes its directory. */
	close(context: Context): Promise<void>;
};

/**
 * How a test host records telemetry: every measurement in memory (counted work), or not at all (a bench's memory and
 * timing passes: the recorder keeps one record per counter add).
 */
export type Recording = "recorded" | "none";

/**
 * Where a test host's store lives (`at`: the file of a store an older version wrote, which the caller removes; else a
 * file of its own), how it records telemetry (`recorded` unless said), and the plugins it leaves out (`without`, by
 * name: a kind's plugin uninstalled across a restart).
 */
export type ThingsHostOptions = {
	readonly at?: string;
	readonly recording?: Recording;
	readonly without?: readonly string[];
	/** Chord's drain bound for a reload that must cut off a call the test holds open. */
	readonly reloadDrainTimeout?: number;
	/**
	 * A device policy folder of the test's own (its `pi.json`), read by a real config reader the runtime carries (none:
	 * a stand-in reader with no file set). Ignored when `more` brings a `pi.server` of its own.
	 */
	readonly admin?: { readonly folder: string };
	/** The Pi's own config folder, its `pi.json` as a restart finds it (a stopped host's `configDir`); else a new one. */
	readonly configDir?: string;
};

/**
 * A host at `Server()` with the things plugin, the base's runtime (`RUNTIME`, unless `more` brings one) and `more`
 * loaded, on its store (`options.at`), recording as `options.recording` says.
 */
export async function thingsHost(
	context: Context,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	{ at, recording = "recorded", without = [], reloadDrainTimeout, admin, configDir: given }: ThingsHostOptions = {},
): Promise<ThingsHost> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-things-"));
	// A runtime `more` brings reads no config of this host's: no reader is opened for it.
	const ownRuntime = more.some(({ name }) => name === RUNTIME.name);
	const path = at ?? join(dir, "store.sqlite");
	const configDir = given ?? join(dir, "config");
	let reader: ConfigReader | undefined;
	let store: ChordStore;
	try {
		if (given === undefined) await mkdir(configDir, { mode: 0o700 });
		if (admin !== undefined && !ownRuntime)
			reader = (await openConfig(await configPlaces(configDir, testAdmin(admin)), context)).reader;
		store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	} catch (error) {
		reader?.close();
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
	const recorder = recording === "recorded" ? new InMemoryTelemetryContext() : undefined;
	const errors: HostError[] = [];
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		// As the server's: one person, one caller on every device.
		principalKey: callerKey,
		store,
		telemetry: recorder ?? NOOP_TELEMETRY_CONTEXT,
		readyTimeout: 5000,
		reloadDrainTimeout,
		onError: (error) => errors.push(error),
	});
	const base = ownRuntime ? [] : [runtimeFacet(reader ?? standInConfig(), () => host)];
	const http = createHttp(host, { onError: (error) => console.error("thingsHost: http:", error) }, context);
	let facets: readonly PluginFacet<PiRoamPrincipal>[] = [
		{ name: "chord.http", facet: http.facet },
		THINGS,
		...base,
		...more,
	].filter(({ name }) => !without.includes(name));
	// The reader goes with the host: a stopped or crashed host reads no config.
	let stopped: Promise<void> | undefined;
	const stop = (ctx: Context) => {
		stopped ??= http
			.close(ctx)
			.then(() => host.close(ctx))
			.then(() => store.close(ctx))
			.finally(() => reader?.close());
		return stopped;
	};
	const close = async (ctx: Context) => {
		await stop(ctx);
		await rm(dir, { recursive: true, force: true });
	};
	// A start that fails leaves nothing behind: its host and store closed, its directory removed (a given `at` kept).
	try {
		const loaded = await host.load(facets, context);
		if (loaded.failed.length > 0) throw new Error("thingsHost: plugins failed", { cause: loaded.failed[0]!.error });
	} catch (error) {
		await close(BACKGROUND_CONTEXT);
		throw error;
	}
	return {
		host,
		configDir,
		fetch: (request) =>
			// As the listener on 127.0.0.1:80 knows it: a loopback request.
			http.fetch(request, { localAddress: "127.0.0.1", localPort: 80, remoteAddress: "127.0.0.1" }),
		path,
		errors,
		count: (name) => {
			if (recorder === undefined) throw new Error("thingsHost: a host without the recorder counts nothing");
			return recorder
				.getMetrics()
				.filter((metric) => metric.name === name)
				.reduce((sum, metric) => sum + metric.value, 0);
		},
		rows: (table) => storedRows(path, table),
		runs: (job) => storedRuns(path, job),
		reload: async (name, ctx, facet) => {
			const next = facets.map((plugin) =>
				plugin.name === name ? { ...plugin, facet: facet ?? { ...plugin.facet } } : plugin,
			);
			const report = await host.reload(next, ctx);
			// A plugin whose new code failed keeps its old code (Chord's reload): so does the world's list of them.
			if (report.failed.length > 0) throw new Error("thingsHost: reload failed", { cause: report.failed[0]!.error });
			facets = next;
		},
		stop,
		crash: async (ctx) => {
			stopped ??= store
				.close(ctx)
				.then(() => http.close(ctx))
				.then(() => host.close(ctx))
				.catch(() => {})
				.finally(() => reader?.close());
			await stopped;
		},
		close,
	};
}

/** Every row of the things store's table `table` in the SQLite file at `path`, read through a connection of its own. */
export function storedRows(path: string, table: string): Record<string, SQLOutputValue>[] {
	const database = new DatabaseSync(path, { readOnly: true });
	try {
		return database.prepare(`SELECT * FROM "pi.things.store:pi.things.${table}"`).all();
	} finally {
		database.close();
	}
}

/** The unsettled runs of the things store's job `job` in the store at `path` (see `World.runs`). */
export function storedRuns(path: string, job: string): number {
	const database = new DatabaseSync(path, { readOnly: true });
	try {
		const row = database
			.prepare(
				`SELECT COUNT(*) AS n FROM chord_documents WHERE owner = 'pi.things.store' AND namespace = 'chord.jobs' AND kind = ? AND retired_at IS NULL`,
			)
			.get(job) as { n: number };
		return row.n;
	} finally {
		database.close();
	}
}
