// The things plugin's tests' host: the things plugin's server facet and the test kinds' (`kinds.ts`), loaded as
// modules on a host with a SQLite store in a file of its own (the differential test's reference reads it directly)
// and the in-memory telemetry adapter (counted work), or none (a bench measuring memory and time without the recorder's
// records); `reload` renews a plugin's facet object, as after an edit, and `rows` reads a table of the things store
// from the file, as the tests check what is on disk. `signOuts` stands in for the sign-in plugin's `SignOuts`. With
// `http`, Chord's HTTP component is loaded first (no listener): `fetch` answers a Web request as a server would.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { mock } from "node:test";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	type ChordStore,
	type Context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type HostError,
	openStore,
	type P4Principal,
	type PluginFacet,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, createHttp, ServerRuntime } from "@earendil-works/p4/v1/server";
import { InMemoryTelemetryContext, NOOP_TELEMETRY_CONTEXT } from "@earendil-works/pi-telemetry";
import { SignOuts } from "../contract.server.ts";
import thingsServer from "../server.ts";
import { World as TheWorld } from "../world.ts";
import { BOARD, SPACES } from "./kinds.ts";

/** The things plugin as a host loads it. */
export const THINGS: PluginFacet<P4Principal> = { name: "@earendil-works/p4-things", facet: thingsServer };

/**
 * The base's `ServerRuntime` as far as the things plugin reads it (the machine's user, "ann": it names the owner's
 * person at the first start), which a test host serves in the base's place (as `p4.server`, the base's name: `world`
 * loads it unless `more` brings a `p4.server` of its own); loaded beside `THINGS`.
 */
export const RUNTIME: PluginFacet<P4Principal> = {
	name: "p4.server",
	facet: defineFacet((host) =>
		host.serve(ServerRuntime, {
			// The things plugin reads its machine only.
			compose: () => ({ machine: { user: "ann", hostname: "test" } }) as unknown as ServerRuntime,
		}),
	),
};

/** A running test host. */
export type World = {
	readonly host: Host<P4Principal>;
	/** Answers `request` through Chord's HTTP component (a world made with `http`; otherwise it throws). */
	fetch(request: Request): Promise<Response>;
	/** The store's SQLite file. */
	readonly path: string;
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
	 * How many runs of the things store's persisted job `job` (`@earendil-works/p4-things.retire`,
	 * `@earendil-works/p4-things.remove`, ...) are unsettled, as the file has them: Chord's run records (`chord.jobs`
	 * documents) not retired yet.
	 */
	runs(job: string): number;
	/**
	 * Renews plugin `name`'s facet object (or replaces it with `facet`): its objects restart, as after an edit. A reload
	 * whose new code fails throws, and the plugin keeps its old code.
	 */
	reload(name: string, context: Context, facet?: Facet<P4Principal>): Promise<void>;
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
export type WorldOptions = {
	readonly at?: string;
	readonly recording?: Recording;
	readonly http?: boolean;
	readonly without?: readonly string[];
};

/**
 * A host at `Server()` with the things plugin, the base's runtime (`RUNTIME`, unless `more` brings one), the test kinds
 * and `more` loaded, on its store (`options.at`), recording as `options.recording` says.
 */
export async function world(
	context: Context,
	more: readonly PluginFacet<P4Principal>[] = [],
	{ at, recording = "recorded", http: withHttp = false, without = [] }: WorldOptions = {},
): Promise<World> {
	const dir = await mkdtemp(join(tmpdir(), "p4-things-"));
	const path = at ?? join(dir, "store.sqlite");
	const store: ChordStore = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const recorder = recording === "recorded" ? new InMemoryTelemetryContext() : undefined;
	const errors: HostError[] = [];
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		// As the server's: one person, one caller on every device.
		principalKey: callerKey,
		store,
		telemetry: recorder ?? NOOP_TELEMETRY_CONTEXT,
		readyTimeout: 5000,
		onError: (error) => errors.push(error),
	});
	const base = more.some(({ name }) => name === RUNTIME.name) ? [] : [RUNTIME];
	const http = withHttp
		? createHttp(host, { onError: (error) => console.error("world: http:", error) }, context)
		: undefined;
	const core = http === undefined ? [] : [{ name: "chord.http", facet: http.facet }];
	let facets: readonly PluginFacet<P4Principal>[] = [...core, THINGS, ...base, BOARD, SPACES, ...more].filter(
		({ name }) => !without.includes(name),
	);
	let stopped: Promise<void> | undefined;
	const stop = (ctx: Context) => {
		stopped ??= (http === undefined ? Promise.resolve() : http.close(ctx))
			.then(() => host.close(ctx))
			.then(() => store.close(ctx));
		return stopped;
	};
	const loaded = await host.load(facets, context);
	if (loaded.failed.length > 0) throw new Error("world: plugins failed", { cause: loaded.failed[0]!.error });
	return {
		host,
		fetch: (request) => {
			if (http === undefined) throw new Error("world: made without `http`");
			// As the listener on 127.0.0.1:80 knows it: a loopback request.
			return http.fetch(request, { localAddress: "127.0.0.1", localPort: 80, remoteAddress: "127.0.0.1" });
		},
		path,
		errors,
		count: (name) => {
			if (recorder === undefined) throw new Error("world: a host without the recorder counts nothing");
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
			if (report.failed.length > 0) throw new Error("world: reload failed", { cause: report.failed[0]!.error });
			facets = next;
		},
		stop,
		crash: async (ctx) => {
			stopped ??= store
				.close(ctx)
				.then(() => host.close(ctx))
				.catch(() => {});
			await stopped;
		},
		close: async (ctx) => {
			await stop(ctx);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** Every row of the things store's table `table` in the SQLite file at `path`, read through a connection of its own. */
export function storedRows(path: string, table: string): Record<string, SQLOutputValue>[] {
	const database = new DatabaseSync(path, { readOnly: true });
	try {
		return database
			.prepare(`SELECT * FROM "@earendil-works/p4-things.store:@earendil-works/p4-things.${table}"`)
			.all();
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
				`SELECT COUNT(*) AS n FROM chord_documents WHERE owner = '@earendil-works/p4-things.store' AND namespace = 'chord.jobs' AND kind = ? AND retired_at IS NULL`,
			)
			.get(job) as { n: number };
		return row.n;
	} finally {
		database.close();
	}
}

/** A stand-in for the sign-in plugin's `SignOuts`: the persons it was asked to sign out, in order. */
export function signOutsStub(): { readonly plugin: PluginFacet<P4Principal>; readonly ended: string[] } {
	const ended: string[] = [];
	const plugin: PluginFacet<P4Principal> = {
		name: "test-sign-outs",
		facet: defineFacet((_host, self) =>
			self.contribute(SignOuts, async (persons) => {
				ended.push(...persons);
			}),
		),
	};
	return { plugin, ended };
}

/**
 * A test host (`world`) and its things store's World, caught at its first commit (the store's first start writes Pi):
 * what counted and summary tests read the World's caches and views through. The store's own object holds the World;
 * no API hands it out.
 */
export async function worldWithEngine(
	context: Context,
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<{ readonly w: World; readonly engine: TheWorld }> {
	const apply = mock.method(TheWorld.prototype, "apply");
	try {
		const w = await world(context, more);
		return { w, engine: apply.mock.calls[0]!.this as TheWorld };
	} finally {
		apply.mock.restore();
	}
}
