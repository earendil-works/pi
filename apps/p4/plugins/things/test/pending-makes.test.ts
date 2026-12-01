// Pending makes (`pending-makes.ts`, target §4, §8, §23): a make is two persisted jobs. A crash while `making` waits
// leaves its `making` job cut off: the next start abandons it and runs the `deleted` of every part with a `making`
// hook; a reload of the things plugin meanwhile does the same, and the make makes nothing. A crash after the commit
// leaves its `made` job: the next start runs `made` again. A failing `made` is tried again with backoff, its attempts
// and last error kept in its state (`madePending`); it waits while its family member's plugin is gone and runs once
// it is back, and waits too while the member installed reads another declaration (an older version, or the same version
// with another config schema), across a restart, until a member of the thing's declaration is back; a removal of the
// thing before its `made` succeeded aborts it, and no part's `made` starts after the thing went, not even one that had
// not started yet when another part's `made` was running. A making job whose start is refused leaves nothing behind.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, obj, type Reference, str } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineThingFamily, familyMemberParts } from "../family.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { WorkspaceKind } from "../workspace.ts";
import { DEVICES, Device, Named, Remote, RemoteV1 } from "./devices.ts";
import { MADE, Seeded, SPACES_PLUGIN, spacesFacet, spacesFacetOf, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

/** The things store and Pi of `on`. */
async function open(on: World): Promise<void> {
	w = on;
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
}

beforeEach(async () => {
	await open(await world(context));
	MADE.making.length = 0;
	MADE.made.length = 0;
	MADE.deleted.length = 0;
	MADE.madeFails = 0;
	MADE.calls = 0;
	MADE.gate = undefined;
	MADE.madeGate = undefined;
});

afterEach(() => w.close(context));

/** Stops the world and opens one on its file (a restart); the first is closed with the case. */
async function restart(t: TestContext): Promise<void> {
	const first = w;
	await first.stop(context);
	await open(await world(context, [], { at: first.path }));
	const second = w;
	t.after(() => first.close(context));
	w = second;
}

/** A seeded thing made in Pi by server code. */
const seeded = (text = "") =>
	store.make({ kind: Seeded.name, name: "s", workspace: pi, input: { text }, by: BY }, context);

describe("a crash", () => {
	it("while `making` waited: the next start runs the `deleted` of every part with a `making` hook, and its job settles", async (t) => {
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const making = seeded();
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		// What a crash now leaves on disk: a copy of the store as it is (the row written before `making`, no commit).
		const crashed = join(await mkdtemp(join(tmpdir(), "p4-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		const db = new DatabaseSync(w.path, { readOnly: true });
		db.exec(`VACUUM INTO '${crashed}'`);
		db.close();
		gate.resolve();
		await making;
		const first = w;
		await open(await world(context, [], { at: crashed }));
		t.after(async () => {
			await w.stop(context);
			w = first;
		});
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.includes(MADE.making[0]!),
		);
		await eventually(
			() => w.runs("things.retire"),
			(n) => n === 0,
		);
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Seeded.name),
			[],
		);
	});

	it("a reload of the things plugin while `making` waits: the stopped make is cleaned up, and it makes nothing", async () => {
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const making = seeded().then(
			() => "made",
			() => "refused",
		);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		// The store object stops with the make under way: its next attempt abandons it, and its cleanup runs.
		await w.reload("@earendil-works/p4-things", context);
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.includes(MADE.making[0]!),
		);
		gate.resolve();
		assert.equal(await making, "refused");
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Seeded.name),
			[],
		);
	});

	it("right after the commit (its `making` job not settled yet): the next start runs `made`, no `deleted`", async (t) => {
		const crashed = join(await mkdtemp(join(tmpdir(), "p4-crash-")), "store.sqlite");
		t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
		// What a crash at the moment the make's commit returned leaves on disk: the thing and its `made` job committed,
		// its `making` job still running.
		const settled = PendingMakesRun.prototype.settled;
		t.mock.method(PendingMakesRun.prototype, "settled", function (this: PendingMakesRun, thing: string) {
			const db = new DatabaseSync(w.path, { readOnly: true });
			db.exec(`VACUUM INTO '${crashed}'`);
			db.close();
			settled.call(this, thing);
		});
		const thing = await seeded("x");
		t.mock.restoreAll();
		const first = w;
		await open(await world(context, [], { at: crashed }));
		t.after(async () => {
			await w.stop(context);
			w = first;
		});
		assert.ok(w.rows("things").some((row) => row.thing === thing));
		// The `making` job is abandoned at the start: its `finish` finds the thing standing and clears nothing.
		await eventually(
			() => w.count("things.making.abandoned"),
			(n) => n === 1,
		);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} x`),
		);
		assert.deepEqual([MADE.deleted, w.runs("things.retire")], [[], 0]);
	});

	it("after the commit: the next start runs `made`", async (t) => {
		MADE.madeFails = 1_000;
		const thing = await seeded("first");
		await eventually(
			() => store.madePending.value.map(({ attempts }) => attempts),
			(a) => a[0] === 1,
		);
		await restart(t);
		MADE.madeFails = 0;
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} first`),
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});
});

describe("a making job's start", () => {
	it("refused: the make throws, and the store object keeps nothing of it", async (t) => {
		const begin = PendingMakesRun.prototype.begin;
		let thing: string | undefined;
		// The start's commit refused: as a cancelled call's, its transaction never runs.
		t.mock.method(
			PendingMakesRun.prototype,
			"begin",
			function (this: PendingMakesRun, ...[make, ctx]: Parameters<typeof begin>) {
				thing = make.thing;
				return begin.call(this, make, { ...ctx, abortSignal: AbortSignal.abort() });
			},
		);
		const forgotten: unknown[] = [];
		const remove = Map.prototype.delete;
		t.mock.method(Map.prototype, "delete", function (this: Map<unknown, unknown>, key: unknown) {
			if (key === thing) forgotten.push(key);
			return remove.call(this, key);
		});
		await assert.rejects(seeded("x"));
		assert.deepEqual([MADE.making, forgotten], [[], [thing]]);
	});
});

describe("a crash loop", () => {
	it("five crashes in a row during `made`: it starts again, and in that incarnation waits for new code", async (t) => {
		// The hook never returns: each copy of the store is a crash while it runs.
		MADE.madeGate = new Promise<void>(() => {});
		t.after(() => {
			MADE.madeGate = undefined;
		});
		const thing = await seeded("loop");
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		const opened: World[] = [];
		t.after(() => Promise.all(opened.map((each) => each.close(context))));
		let crashes = 0;
		for (;;) {
			const crashed = join(await mkdtemp(join(tmpdir(), "p4-loop-")), "store.sqlite");
			t.after(() => rm(dirname(crashed), { recursive: true, force: true }));
			const db = new DatabaseSync(w.path, { readOnly: true });
			db.exec(`VACUUM INTO '${crashed}'`);
			db.close();
			if (opened.length > 0) await w.stop(context);
			const calls = MADE.calls;
			await open(await world(context, [], { at: crashed }));
			opened.push(w);
			// Rerun (its hook called again), or at the limit ended and chained (reported `job_interrupted`).
			const resumed = await eventually(
				() => (MADE.calls > calls ? "ran" : w.errors.some(({ kind }) => kind === "job_interrupted") ? "limit" : ""),
				(outcome) => outcome !== "",
			);
			if (resumed === "limit") break;
			crashes++;
		}
		assert.equal(crashes, 4);
		// The chained run is there and, in the incarnation of the crash loop, waits: no hook until new code registers.
		await eventually(
			() => store.madePending.value.map((pending) => pending.thing),
			(things) => things.includes(thing),
		);
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > 0,
		);
		const calls = MADE.calls;
		MADE.madeGate = undefined;
		await w.reload(SPACES_PLUGIN, context);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} loop`),
		);
		assert.equal(MADE.calls, calls + 1);
	});
});

describe("`made`", () => {
	it("is tried again with backoff until it succeeds, its attempts and last error kept meanwhile", async () => {
		MADE.madeFails = 2;
		const thing = await seeded();
		await eventually(
			() => store.madePending.value.map(({ attempts, error }) => `${attempts} ${error}`),
			(rows) => rows[0] === "1 the seed could not be made",
		);
		await eventually(
			() => MADE.made,
			(made) => made.includes(`${thing} `),
			15_000,
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	it("waits while its family member's plugin is gone, and runs once it is back", async () => {
		MADE.madeFails = 1;
		const session = await store.make(
			{ kind: WorkspaceKind.name, familyMember: TestSession.name, name: "S", workspace: pi, input: {}, by: BY },
			context,
		);
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		// Gone: its next try waits for it, and runs no hook.
		const waits = w.count("things.made.waits");
		await w.reload(SPACES_PLUGIN, context, spacesFacetOf({ session: false }));
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
		assert.equal(store.madePending.value.length, 1);
		await w.reload(SPACES_PLUGIN, context, spacesFacet);
		await eventually(
			() => MADE.made,
			(made) => made.join() === `${session} true`,
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
	});

	it("reads the thing again after waiting for its plugin: removed meanwhile, its hook never starts", async (t) => {
		MADE.madeFails = 1;
		const thing = await seeded();
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		// Its kind's plugin goes: the next try waits for it, at the kind's own `made`.
		const waits = w.count("things.made.waits");
		await w.reload(
			SPACES_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
		// The removal commits; its abort of the waiting run has not come (held), as after a commit not yet followed.
		t.mock.method(PendingMakesRun.prototype, "removed", () => {});
		await store.unlink({ workspace: pi, thing }, context);
		const tries = w.count("things.made.tries");
		await w.reload(SPACES_PLUGIN, context, spacesFacet);
		await eventually(
			() => w.count("things.made.tries"),
			(n) => n > tries,
			10_000,
		);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
	});

	it("waiting for its plugin, ends when the thing is removed", async () => {
		MADE.madeFails = 1;
		const session = await store.make(
			{ kind: WorkspaceKind.name, familyMember: TestSession.name, name: "S", workspace: pi, input: {}, by: BY },
			context,
		);
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		const waits = w.count("things.made.waits");
		await w.reload(SPACES_PLUGIN, context, spacesFacetOf({ session: false }));
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
		// Its removal aborts the waiting `made`: nothing pending is left behind, waiting for a plugin forever.
		await store.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual(MADE.made, []);
	});

	it("a removal of many pending things aborts their `made` in one pass over the runs", async (t) => {
		MADE.madeFails = 1_000;
		const team = await store.make(
			{ kind: WorkspaceKind.name, familyMember: "things.plain", name: "T", workspace: pi, input: {}, by: BY },
			context,
		);
		const things: string[] = [];
		for (const name of ["a", "b", "c"]) {
			things.push(await store.make({ kind: Seeded.name, name, workspace: team, input: {}, by: BY }, context));
		}
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 3,
		);
		const removed = t.mock.method(PendingMakesRun.prototype, "removed");
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		// The three things went in one write of the removal: one call names them all.
		const sets = removed.mock.calls.map((call) => call.arguments[0] as ReadonlySet<string>);
		assert.equal(sets.filter((set) => things.some((thing) => set.has(thing))).length, 1);
		assert.ok(things.every((thing) => sets.some((set) => set.has(thing))));
	});

	it("never runs for a thing removed before it succeeded", async () => {
		MADE.madeFails = 1;
		const thing = await seeded();
		await eventually(
			() => MADE.calls,
			(n) => n === 1,
		);
		// The removal aborts its `made`, waiting for its next try: it is gone, and runs no hook.
		await store.unlink({ workspace: pi, thing }, context);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
		assert.deepEqual([MADE.calls, MADE.made], [1, []]);
	});
});

describe("`made` and the declaration the thing was made under", () => {
	it("runs no older version's `made` whose input reads the same: the declaration decides, not the input", async () => {
		const versionOf = (version: number) =>
			WorkspaceKind.familyMember("test.versioned", { version, leaf: true, makers: "people", input: obj({}) });
		const ran: number[] = [];
		let failing = true;
		const facetOf = (version: 1 | 2) =>
			defineFacet((host) =>
				thingFamilyMemberServer(host, versionOf(version), {
					made: async () => {
						if (version === 2 && failing) throw new Error("not yet");
						ran.push(version);
					},
				}),
			);
		await w.close(context);
		await open(await world(context, [{ name: "test-versioned", facet: facetOf(2) }]));
		await store.make(
			{ kind: WorkspaceKind.name, familyMember: "test.versioned", name: "v", workspace: pi, input: {}, by: BY },
			context,
		);
		await eventually(
			() => store.madePending.value.map(({ attempts }) => attempts),
			(attempts) => attempts[0] === 1,
		);
		const waits = w.count("things.made.waits");
		await w.reload("test-versioned", context, facetOf(1));
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
		assert.deepEqual([ran, store.madePending.value.length], [[], 1]);
		failing = false;
		await w.reload("test-versioned", context, facetOf(2));
		await eventually(
			() => ran,
			(versions) => versions.join() === "2",
		);
	});

	it("waits, reported, while the member's new code can't read its stored input; runs when code that can is back", async () => {
		const versionOf = (version: number, resolved: typeof Path | typeof Folder) =>
			WorkspaceKind.familyMember("test.upgraded", {
				version,
				leaf: true,
				makers: "people",
				input: obj({}),
				resolved,
			});
		const Path = obj({ path: str() });
		const Folder = obj({ folder: str() });
		const seen: string[] = [];
		let fail = true;
		const facetOf = (version: 1 | 2) =>
			defineFacet((host) =>
				thingFamilyMemberServer(host, versionOf(version, version === 1 ? Path : Folder), {
					making: async () => ({ input: version === 1 ? { path: "/p" } : { folder: "/f" } }),
					made: async ({ input }) => {
						if (fail) throw new Error("not yet");
						seen.push(JSON.stringify(input));
					},
				}),
			);
		await w.close(context);
		await open(await world(context, [{ name: "test-upgraded", facet: facetOf(1) }]));
		const made = await store.make(
			{ kind: WorkspaceKind.name, familyMember: "test.upgraded", name: "u", workspace: pi, input: {}, by: BY },
			context,
		);
		await eventually(
			() => store.madePending.value.map(({ attempts }) => attempts),
			(attempts) => attempts[0] === 1,
		);
		fail = false;
		// Version 2 resolves to `{ folder }`: the pending `{ path }` is no input of its; it waits, and is reported.
		const waits = w.count("things.made.waits");
		await w.reload("test-upgraded", context, facetOf(2));
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
		assert.deepEqual([seen, store.madePending.value.map(({ thing }) => thing)], [[], [made]]);
		await w.reload("test-upgraded", context, facetOf(1));
		await eventually(
			() => seen,
			(inputs) => inputs.join() === JSON.stringify({ path: "/p" }),
		);
	});

	/** What the remote device's `made` hooks ran: `<declaration> <thing>`; version 2's fails while `failing`. */
	const ran: string[] = [];
	let failing = true;

	/** The remote device's plugin, declaring `member` (named `as`), its `made` recorded. */
	const remoteFacet = (member: typeof Remote | typeof RemoteV1 | typeof Renamed, as: string) =>
		defineFacet((host) =>
			thingFamilyMemberServer(host, member, {
				connect: async (_config, thing) => `${as} ${thing}`,
				describe: async () => as,
				made: async ({ thing }) => {
					if (as === "v2" && failing) throw new Error("v2's made fails for now");
					ran.push(`${as} ${thing}`);
				},
			}),
		);

	/** Version 2 of the remote device declared again with version 1's config schema: another declaration. */
	const Renamed = Device.familyMember("test.remote", {
		version: 2,
		makers: "people",
		config: Named,
		input: obj({ config: Named }),
	});

	/** A remote device `box` made under version 2, its `made` failed once. */
	async function made(): Promise<string> {
		ran.length = 0;
		failing = true;
		await open(await world(context, [DEVICES, { name: "test-remote", facet: remoteFacet(Remote, "v2") }]));
		const box = await store.make(
			{
				kind: Device.name,
				familyMember: Remote.name,
				name: "box",
				workspace: pi,
				input: { config: { host: "box" } },
				by: BY,
			},
			context,
		);
		await eventually(
			() => store.madePending.value.map(({ attempts }) => attempts),
			(attempts) => attempts[0] === 1,
		);
		return box;
	}

	/** Runs `change`, then waits until the pending `made` waits for its hooks once more. */
	async function waiting(change: () => Promise<unknown>): Promise<void> {
		const waits = w.count("things.made.waits");
		await change();
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > waits,
			10_000,
		);
	}

	it("runs no older version's `made`, also after a restart; version 2 back runs it", async (t) => {
		await w.close(context);
		const box = await made();
		await waiting(() => w.reload("test-remote", context, remoteFacet(RemoteV1, "v1")));
		assert.deepEqual(ran, []);
		const first = w;
		await first.stop(context);
		// The next start reruns `made`, which waits again (a counter of the new host).
		await open(
			await world(context, [DEVICES, { name: "test-remote", facet: remoteFacet(RemoteV1, "v1") }], {
				at: first.path,
			}),
		);
		t.after(() => first.close(context));
		await eventually(
			() => w.count("things.made.waits"),
			(n) => n > 0,
			10_000,
		);
		assert.deepEqual([ran, store.madePending.value.length], [[], 1]);
		failing = false;
		await w.reload("test-remote", context, remoteFacet(Remote, "v2"));
		await eventually(
			() => ran,
			(hooks) => hooks.join() === `v2 ${box}`,
		);
	});

	it("runs no `made` of the same version declared with another config schema", async () => {
		await w.close(context);
		const box = await made();
		await waiting(() => w.reload("test-remote", context, remoteFacet(Renamed, "renamed")));
		assert.deepEqual([ran, store.madePending.value.length], [[], 1]);
		failing = false;
		await w.reload("test-remote", context, remoteFacet(Remote, "v2"));
		await eventually(
			() => ran,
			(hooks) => hooks.join() === `v2 ${box}`,
		);
	});

	it("starts no part's `made` once the thing went while another part's ran", async () => {
		const Family = defineThingFamily("test.two-part", {
			version: 1,
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
			familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
		});
		const Item = Family.familyMember("test.two-part-item", {
			version: 1,
			makers: "plugin",
			config: obj({}),
			input: obj({}),
		});
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const calls: string[] = [];
		await w.close(context);
		const facet = defineFacet((host) => {
			thingServer(host, Family, {
				implement: () => ({}),
				made: async () => {
					entered.resolve();
					await gate.promise;
				},
			});
			thingFamilyMemberServer(host, Item, {
				made: async () => void calls.push("made"),
				deleted: async () => void calls.push("deleted"),
			});
		});
		await open(await world(context, [{ name: "test-two-part", facet }]));
		const item = await store.make(
			{ kind: Family.name, familyMember: Item.name, name: "item", workspace: pi, input: {}, by: BY },
			context,
		);
		await entered.promise;
		await store.unlink({ workspace: pi, thing: item }, context);
		await eventually(
			() => calls,
			(hooks) => hooks.includes("deleted"),
		);
		const tries = w.count("things.made.tries");
		gate.resolve();
		// The family's `made` returns: the try reads the row again before the member's part, finds it gone, and ends.
		await eventually(
			() => w.count("things.made.tries"),
			(n) => n > tries,
		);
		assert.deepEqual([calls, store.madePending.value], [["deleted"], []]);
	});
});
