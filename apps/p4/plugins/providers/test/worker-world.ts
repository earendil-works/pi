// A session's worker linked to the providers plugin's tests' server (`server-world.ts`), as the server's route links
// a real worker: a host at session `session`'s address with the worker's principal, on a SQLite store of its own,
// loaded as a worker loads its plugins (a stand-in of the base's worker facet, the things plugin's, the harness's,
// the providers plugin's and the test model provider's worker facets) and a fixture that stands in for the sessions
// plugin (the holding, with the session's real objects held as the worker, and the session's settings, set by the
// test). Its holds go to the server over an in-memory link as the session's worker, so the harness runs the
// providers' part against the real server objects.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	type Context,
	contribute,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	memoryLinkPair,
	openStore,
	type P4Principal,
	type PluginFacet,
	Session,
	type SessionId,
	sqliteBackend,
	until,
	type Writable,
} from "@earendil-works/p4/v1";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import {
	HeldThings,
	type Holding,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/p4/v1/worker/harness";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import fauxWorker from "../../../src/api/v1/faux-model-provider/worker.ts";
import thingsWorker from "../../../src/things/worker.ts";
import { workerRuntime } from "../../../src/worker.ts";
import { HARNESS, type Held, pairOf } from "../../harness/test/world.ts";
import providersWorker from "../worker.ts";

/** A session's worker linked to a test server, and what the test sets. */
export type WorkerWorld = {
	readonly host: Host<P4Principal>;
	/** Publishes `held` with the session's objects as the holding's value. */
	hold(held: Held): void;
	/** Publishes the session's settings. */
	settle(settings: SessionSettings): void;
	/** The open harness, once it is open. */
	harness(context: Context): Promise<OpenHarness>;
	/** Replaces plugin `name`'s facet with `facet` (a live reload of that plugin alone). */
	reload(name: string, facet: Facet<P4Principal>, context: Context): Promise<void>;
	close(context: Context): Promise<void>;
};

/** Starts session `session`'s worker linked to `server` (the test server's host). */
export async function workerWorld(
	server: Host<P4Principal>,
	session: SessionId,
	context: Context,
): Promise<WorkerWorld> {
	const dir = await mkdtemp(join(tmpdir(), "p4-providers-worker-"));
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, "store.sqlite"))), context);
	const host = createHost<P4Principal>({
		address: Session({ session }),
		principal: { kind: "worker", session },
		store,
		readyTimeout: 5000,
		onError: (error) => console.error("worker world:", error),
	});
	const [up, down] = memoryLinkPair();
	host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
	server.connect(down, { principal: { kind: "worker", session }, trusted: true }, context);
	const runtime = workerRuntime({
		session,
		host,
		store,
		dir,
		idleMs: 300_000,
		images: await createNodePiImages({ worker: false }),
		codemode: { worker: undefined },
		close: () => {},
	});
	const writables: { holding?: Writable<Holding | undefined>; settings?: Writable<SessionSettings | undefined> } = {};
	const base = defineFacet((h) => {
		h.serve(WorkerRuntime, { compose: () => runtime });
		h.serve(WorkerBusy, { compose: (table) => table.reduce((sum, { value }) => sum + value, 0) });
	});
	const fixture = defineFacet((h) =>
		contribute(h, "test.session", (object) => {
			writables.holding = object.writable<Holding | undefined>(undefined);
			writables.settings = object.writable<SessionSettings | undefined>(undefined);
			object.contribute(HeldThings, writables.holding);
			object.contribute(SessionSettings, writables.settings);
		}),
	);
	let facets: readonly PluginFacet<P4Principal>[] = [
		{ name: "pi.worker", facet: base },
		{ name: "pi.things", facet: thingsWorker },
		HARNESS,
		{ name: "pi.providers", facet: providersWorker },
		{ name: "pi.test-model-provider", facet: fauxWorker },
		{ name: "test.session", facet: fixture },
	];
	const loaded = await host.load(facets, context);
	if (loaded.failed.length > 0) throw new Error("worker world: plugins failed", { cause: loaded.failed[0]!.error });
	// The session's objects, live before anything is published (as the holding publishes only then).
	const pair = await pairOf(host, session, context);
	return {
		host,
		hold: (held) => writables.holding?.set({ ...pair, things: held.things }),
		settle: (settings) => writables.settings?.set(settings),
		harness: async (ctx) => {
			const harness = await host.registry(SessionHarness, ctx);
			return (await until(harness, (value) => value !== undefined, ctx))!;
		},
		reload: async (name, facet, ctx) => {
			facets = facets.map((plugin) => (plugin.name === name ? { ...plugin, facet } : plugin));
			const report = await host.reload(facets, ctx);
			if (report.failed.length > 0)
				throw new Error("worker world: reload failed", { cause: report.failed[0]!.error });
		},
		close: async (ctx) => {
			await host.close(ctx);
			await store.close(ctx);
			await rm(dir, { recursive: true, force: true });
		},
	};
}
