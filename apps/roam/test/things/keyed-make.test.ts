// Keyed makes (`keyed-make.ts`, target §4 "Things kept by server code keep their id"): a thing server code makes with a
// key gets the id derived from it (a UUIDv5 of Pi's id, the kind's name and the key: pinned, since stored choices name
// it; another per Pi, kind and key); a keyed make of a live thing answers it and makes nothing; a thing deleted and
// made again comes back under the same id; a make waits while the earlier thing's retirement runs, then makes it with
// clean data; two keyed makes at once make one thing; a make that gives up waiting (its context cancelled) makes
// nothing, and holds no later one back; an archived thing of the id refuses; no make over the wire takes a key.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	int,
	isChordError,
	obj,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	uuidv7,
	viewer,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { thingIdFor, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { derivedId, KEYED_WAITS } from "../../src/things/keyed-make.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

/** A thing server code keeps (a Radius model provider's shape): its `making` writes data its `deleted` clears. */
const Kept = testNames.thing("kept", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ n: int() }),
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, atLeast: viewer } },
});

/** What the kept kind's hooks did, its data by thing, and the gate its `deleted` waits for. */
const KEPT = {
	events: [] as string[],
	data: new Map<string, number>(),
	gate: undefined as Promise<void> | undefined,
	deleting: Promise.withResolvers<void>(),
};

/** The kept kind's plugin. */
const KEPT_FACET: PluginFacet<PiRoamPrincipal> = {
	name: "roam-test-kept",
	facet: defineFacet((host) =>
		thingServer(host, Kept, {
			implement: () => ({}),
			making: async ({ thing, input }) => {
				KEPT.events.push(`making ${input.n}`);
				KEPT.data.set(thing, input.n);
			},
			deleted: async (thing) => {
				KEPT.deleting.resolve();
				await KEPT.gate;
				KEPT.events.push("deleted");
				KEPT.data.delete(thing);
			},
		}),
	),
};

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [KEPT_FACET]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	KEPT.events.length = 0;
	KEPT.data.clear();
	KEPT.gate = undefined;
	KEPT.deleting = Promise.withResolvers<void>();
});

afterEach(() => w.close(context));

/**
 * Makes the kept thing under key `models` with input `n`, as server code in the host's root (its telemetry counted),
 * under `outer` (the test's by default).
 */
const keep = (n: number, outer = context) =>
	w.host.root(
		async (ctx) =>
			(await ctx.get(ThingsStore, {})).make(
				{ kind: Kept.name, workspace: pi, name: "Kept", input: { n }, by: BY, key: "models" },
				ctx,
			),
		outer,
	);

/** The rejection `promise` ends in: its code and message key. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (error) {
		if (!isChordError(error)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return `${error.code} ${details?.message?.key ?? ""}`.trim();
	}
	throw new Error("refusal: it was not refused");
}

describe("the derived id", () => {
	it("is the UUIDv5 of Pi's id and the kind's name and key, and never changes", () => {
		// Python's `uuid.uuid5(UUID("6ba7b810-…"), "test.kept\nmodels")`: an independent implementation.
		const dns = ids.workspace("6ba7b810-9dad-11d1-80b4-00c04fd430c8");
		assert.equal(
			derivedId(dns, Kept.name, "models"),
			"b72eb3e5-2cef-57dc-b764-a562ce35dcf6",
			"the derived id is the UUIDv5 of Pi's id, the kind's name and the key",
		);
	});

	it("is another one per Pi, per kind and per key", () => {
		const one = ids.workspace(uuidv7());
		const other = ids.workspace(uuidv7());
		const ids3 = [
			derivedId(one, Kept.name, "models"),
			derivedId(other, Kept.name, "models"),
			derivedId(one, ids.kind("test.other"), "models"),
			derivedId(one, Kept.name, "mcp"),
		];
		assert.equal(new Set(ids3).size, 4, "the derived id differs per Pi, kind and key");
	});

	it("is the id a keyed make makes (`thingIdFor`)", async () => {
		assert.equal(await keep(1), thingIdFor(pi, Kept, "models"));
	});
});

describe("a keyed make", () => {
	it("of a live thing answers it and makes nothing", async () => {
		const first = await keep(1);
		assert.equal(await keep(2), first);
		assert.deepEqual(KEPT.events, ["making 1"], "a keyed make of a live thing makes nothing");
		assert.equal(KEPT.data.get(first), 1);
	});

	it("of a thing deleted makes it again under the same id", async () => {
		const first = await keep(1);
		await store.remove({ workspace: pi, thing: first }, context);
		await eventually(
			() => w.runs("pi.things.retire"),
			(runs) => runs === 0,
		);
		assert.equal(await keep(2), first);
		assert.deepEqual(KEPT.events, ["making 1", "deleted", "making 2"]);
		assert.equal(KEPT.data.get(first), 2);
	});

	it("waits while the earlier thing's retirement runs, then makes it with clean data", async () => {
		const first = await keep(1);
		const gate = Promise.withResolvers<void>();
		KEPT.gate = gate.promise;
		await store.remove({ workspace: pi, thing: first }, context);
		await KEPT.deleting.promise;
		const again = keep(2);
		// Made without waiting, the make would answer while the old retirement still waits at its gate.
		await Promise.race([
			eventually(
				() => w.count(KEYED_WAITS),
				(waits) => waits > 0,
			),
			again,
		]);
		assert.deepEqual(KEPT.events, ["making 1"], "a keyed make waits while the earlier thing's retirement runs");
		gate.resolve();
		assert.equal(await again, first);
		assert.deepEqual(KEPT.events, ["making 1", "deleted", "making 2"]);
		assert.equal(KEPT.data.get(first), 2);
	});

	it("made twice at once makes one thing", async () => {
		const [a, b] = await Promise.all([keep(1), keep(2)]);
		assert.equal(a, b);
		assert.equal(KEPT.events.length, 1, "two keyed makes at once make one thing");
	});

	it("given up while it waits makes nothing, and holds no later one back", async () => {
		const first = await keep(1);
		const gate = Promise.withResolvers<void>();
		KEPT.gate = gate.promise;
		await store.remove({ workspace: pi, thing: first }, context);
		await KEPT.deleting.promise;
		const { context: cancellable, cancel } = withCancel(context);
		const given = keep(2, cancellable);
		// A second make queued behind the first one's claim: it runs once the first gave up and the retirement ended.
		const queued = keep(3);
		await eventually(
			() => w.count(KEYED_WAITS),
			(waits) => waits > 0,
		);
		cancel();
		await assert.rejects(given);
		gate.resolve();
		assert.equal(await queued, first);
		assert.deepEqual(KEPT.events, ["making 1", "deleted", "making 3"]);
	});

	it("never makes while the sweep of a removed archive retires the earlier thing", async () => {
		// The sweep runs in the background after the removal's commit; the make starts a few turns into it, at another
		// point each round, so one round lands between the sweep's commit and the make's read (a reviewer's reproduction).
		for (let round = 0; round < 40; round++) {
			const key = `swept-${round}`;
			const make = (workspace: WorkspaceId) =>
				store.make({ kind: Kept.name, workspace, name: "Kept", input: { n: round }, by: BY, key }, context);
			const area = await store.makeWorkspace(
				{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
				context,
			);
			await make(area);
			await store.setArchived({ parent: pi, workspace: area, archived: true }, context);
			const gate = Promise.withResolvers<void>();
			KEPT.gate = gate.promise;
			KEPT.events.length = 0;
			await store.removeWorkspace({ workspace: area }, context);
			for (let turn = 0; turn < round; turn++) await Promise.resolve();
			const again = make(pi).then(
				() => "made",
				() => "refused",
			);
			await new Promise((resolve) => setImmediate(resolve));
			await new Promise((resolve) => setImmediate(resolve));
			assert.deepEqual(KEPT.events, [], "a keyed make never makes while the earlier thing's retirement runs");
			gate.resolve();
			await again;
			await eventually(
				() => w.runs("pi.things.retire"),
				(runs) => runs === 0,
			);
		}
	});

	it("refuses while an archived thing holds its id", async () => {
		const first = await keep(1);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		await store.move({ workspace: area, from: pi, thing: first }, context);
		await store.setArchived({ parent: pi, workspace: area, archived: true }, context);
		const refused = await refusal(keep(2)).catch(() => "made");
		assert.equal(refused, "invalid keptArchived", "an archived thing of the id refuses a keyed make");
		await store.setArchived({ parent: pi, workspace: area, archived: false }, context);
		assert.equal(await keep(3), first);
		assert.deepEqual(KEPT.events, ["making 1"]);
	});

	it("is server code's alone: a make over the wire takes no key", async () => {
		const owner = (await store.machineOwner({}, context)).person;
		const principal: PiRoamPrincipal = { kind: "person", person: owner, name: "Owner" };
		const refused = await w.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: pi });
				const asked = { kind: Kept.name, name: "K", input: { n: 1 }, key: "models" } as Parameters<
					NonNullable<typeof here.makeThing>
				>[0];
				return refusal(here.makeThing!(asked, ctx));
			},
			context,
			{ principal },
		);
		assert.match(refused, /^invalid/);
		assert.deepEqual(KEPT.events, []);
	});
});
