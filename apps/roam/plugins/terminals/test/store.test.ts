// The terminals store (`store.ts`) on SQLite alone. Pins: a new terminal takes the lowest number its session has free
// and opens after its newest; an end is recorded once; the agents' read cursor never moves back; a keyed call is new,
// then begun, then done with its result, and forgotten when dropped; clearing a session removes its terminals and
// calls; a location is stored in either system's spelling. Plans (testing.md rule 6): each named query and each write's read searches its index or the
// key, never sorts.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	openStore,
	type PiRoamPrincipal,
	type Reference,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { assertPlans, pages, type Recorded, recorded } from "../../../test/things/plans.ts";
import type { TerminalId } from "../contract.ts";
import { serveStore, TerminalsStore } from "../store.ts";

const T = "pi.terminals.store:pi.terminals.terminals";

const S1 = ids.session("s1");
const S2 = ids.session("s2");
const AT = { machine: ids.thing("m1", Machine), folder: ids.folder("/w") };
const ANN = { kind: "person", person: ids.person("ann") } as const;

/** A terminal's id in a test. */
const terminal = (name: string) => name as TerminalId;

let recording: Recorded;
let host: Host<PiRoamPrincipal>;
let store: Reference<typeof TerminalsStore>;

beforeEach(async () => {
	recording = recorded(/pi\.terminals\.store:/);
	const opened = await openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)), context);
	host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store: opened,
		onError: (error) => assert.fail(error.kind),
	});
	await host.load([{ name: "terminals", facet: defineFacet((facet) => serveStore(facet)) }], context);
	store = await host.get(TerminalsStore, {}, context);
});

afterEach(() => host.close(context));

/** Adds terminal `name` to `session`, opened by Ann at `AT`. */
const insert = (session = S1, name = "a") =>
	store.insert({ session, terminal: terminal(name), name: "", location: AT, opener: ANN }, context);

describe("numbers and order", () => {
	it("gives the lowest number free in the session, and opens after the newest", async () => {
		const a = await insert(S1, "a");
		const b = await insert(S1, "b");
		assert.deepEqual([a.number, b.number], [1, 2]);
		assert.ok(b.openedAt > a.openedAt);
		await store.remove({ session: S1, terminal: terminal("a") }, context);
		assert.equal((await insert(S1, "c")).number, 1);
		assert.equal((await insert(S2, "d")).number, 1);
		const { items } = await store.terminals.ofSession.page({ session: S1 }, 10, context);
		assert.deepEqual(
			items.map(({ terminal }) => terminal),
			["b", "c"],
		);
	});
});

describe("a terminal's writes", () => {
	it("records an end once, and never moves the read cursor back", async () => {
		await insert();
		await store.setEnded({ session: S1, terminal: terminal("a"), exitCode: 3 }, context);
		await store.setEnded({ session: S1, terminal: terminal("a"), exitCode: 9 }, context);
		await store.setReadAt({ session: S1, terminal: terminal("a"), readAt: 20 }, context);
		await store.setReadAt({ session: S1, terminal: terminal("a"), readAt: 10 }, context);
		const [row] = (await store.stored.ofSession.page({ session: S1 }, 1, context)).items;
		assert.equal(row?.run.kind === "ended" ? row.run.exitCode : undefined, 3);
		assert.equal(row?.readAt, 20);
	});

	it("refuses renaming a terminal the session doesn't have", async () => {
		await assert.rejects(store.rename({ session: S1, terminal: terminal("x"), name: "n" }, context), /no terminal/);
	});
});

describe("keyed calls", () => {
	it("are new, then begun, then done with their result; dropped, new again", async () => {
		const key = "task-1";
		assert.deepEqual(await store.beginCall({ session: S1, key }, context), { kind: "new" });
		assert.deepEqual(await store.beginCall({ session: S1, key }, context), { kind: "begun" });
		const result = { kind: "closed", window: 1, terminal: terminal("a") } as const;
		await store.endCall({ session: S1, key, result }, context);
		assert.deepEqual(await store.beginCall({ session: S1, key }, context), { kind: "done", result });
		await store.dropCall({ session: S1, key }, context);
		assert.deepEqual(await store.beginCall({ session: S1, key }, context), { kind: "new" });
	});

	it("go with their session's terminals when it is cleared", async () => {
		await insert();
		await store.beginCall({ session: S1, key: "k" }, context);
		await store.clear({ session: S1 }, context);
		assert.deepEqual((await store.stored.ofSession.page({ session: S1 }, 1, context)).items, []);
		assert.deepEqual(await store.beginCall({ session: S1, key: "k" }, context), { kind: "new" });
	});
});

describe("the plans", () => {
	it("search their index or the key, and never sort", async () => {
		for (const name of ["a", "b"]) await insert(S1, name);
		await insert(S2, "c");
		await assertPlans(recording, [
			["terminals.ofSession", pages(store.terminals.ofSession, { session: S1 }), `${T}:by_opened`],
			["stored.ofSession", pages(store.stored.ofSession, { session: S1 }), `${T}:by_opened`],
			// A write's reads: the session's numbers and its newest (`by_opened`).
			["insert", [() => insert(S1, "d")], `${T}:by_opened`],
		]);
		// Keyed reads: a search of the key.
		const keyed = {
			setEnded: () => store.setEnded({ session: S1, terminal: terminal("a"), exitCode: 0 }, context),
			beginCall: () => store.beginCall({ session: S1, key: "k" }, context),
		};
		for (const [name, read] of Object.entries(keyed)) {
			for (const plan of await recording.plansOf(read)) {
				assert.ok(
					plan.every((step) => /^SEARCH \S+ USING PRIMARY KEY /.test(step)),
					`${name}: ${plan.join(" | ")}`,
				);
			}
		}
		// Every terminal in the key's order: a walk of the key, never a sort.
		for (const read of pages(store.stored.all, {})) {
			for (const plan of await recording.plansOf(read)) {
				assert.ok(
					plan.every((step) => /^(SCAN t|SEARCH t USING PRIMARY KEY )/.test(step)),
					`stored.all: ${plan.join(" | ")}`,
				);
			}
		}
	});
});

describe("a terminal's location", () => {
	it("is stored in either system's spelling: a POSIX folder and a Windows one read as written", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-terminals-paths-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await on(
			path,
			defineFacet((facet) => serveStore(facet)),
			async (at) => {
				const opened = await at.get(TerminalsStore, {}, context);
				const windows = { machine: AT.machine, folder: ids.folder("C:\\Users\\ann") };
				await opened.insert(
					{ session: S1, terminal: terminal("posix"), name: "", location: AT, opener: ANN },
					context,
				);
				await opened.insert(
					{ session: S1, terminal: terminal("windows"), name: "", location: windows, opener: ANN },
					context,
				);
				const { items } = await opened.terminals.ofSession.page({ session: S1 }, 10, context);
				assert.deepEqual(
					items.map(({ location }) => location),
					[AT, windows],
				);
			},
		);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (at: Host<PiRoamPrincipal>) => Promise<unknown>) {
	const opened = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const at = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store: opened,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await at.load([{ name: "terminals", facet }], context);
		await work(at);
	} finally {
		await at.close(context);
		await opened.close(context);
	}
}
