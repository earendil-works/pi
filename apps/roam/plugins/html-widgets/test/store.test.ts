// The HTML widgets store (`store.ts`): the errors table's version 2 migrates version 1, its history's base (no store kept
// this table at version 1): a store version 1 wrote (each error `{ text, at }`, no reporter) opens with version 2, its
// errors read as none. A widget's state (`changeState`, `states`): absent until first changed; a change's ops applied
// in one step, all or none, each change one revision more; a whole replacement (`r`), an unsafe path and an unknown verb
// refused (Delta's validator), and an op whose path leads to nothing, with nothing written; at most 1 MiB of JSON, by
// its UTF-8 bytes, also for two changes landing together; array splices and permutations (150,000 items in one splice),
// text appended and cut; `clear` retires it; it outlives a new version and a reopened store. Two fresh frames
// (`state-bridge.ts`) ticking different boxes as the agents' instructions teach keep both ticks.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	EpochMs,
	type Facet,
	type Host,
	int,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	type Reference,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids, refused } from "@earendil-works/pi-roam/v1/testing";
import { STATE_BYTES_MAX, STATE_OPS_MAX, WidgetId, WidgetKind } from "../contract.ts";
import { htmlWidgetsPlugin } from "../plugin.ts";
import { stateBridge, type WidgetStateApi } from "../state-bridge.ts";
import { ErrorsV1, serveStore, WidgetsStore } from "../store.ts";

/** Version 1's store: an object of the store's own name, so its table is the same one. */
const OldStore = htmlWidgetsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ widget: WidgetId, version: int(), errors: arr(obj({ text: str(), at: EpochMs })) })),
	},
});

/** Serves `OldStore`: puts a row of the errors table as version 1 declared it. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const errors = self.table(ErrorsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(errors, row);
					return null;
				}, ctx),
		};
	});
});

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "pi-roam-html-widgets-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("an old store", () => {
	it("version 1's errors open with version 2, read as none: they name no reporter", async () => {
		const widget = ids.thing("chart", WidgetKind);
		const row = {
			widget,
			version: 3,
			errors: [
				{ text: "TypeError: x is undefined", at: ids.epochMs(1_765_000_000_000) },
				{ text: "", at: ids.epochMs(1_765_000_000_001) },
			],
		};
		await on(oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(row, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(WidgetsStore, {}, context);
				const read = await store.errors.ofWidget.page({ widget }, 10, context);
				assert.deepEqual(read.items, [{ version: 3, errors: [] }]);
			},
		);
	});
});

/** The store's own facet: `WidgetsStore` served alone. */
const STORE = defineFacet((host) => serveStore(host));

/** A widget of the test's. */
const WIDGET = ids.thing("board", WidgetKind);

/** Runs `work` with the store served on the store file at `path`. */
const withStore = (work: (store: Reference<typeof WidgetsStore>) => Promise<void>) =>
	on(STORE, async (host) => work(await host.get(WidgetsStore, {}, context)));

/** Widget `WIDGET`'s state as stored, `undefined` while absent. */
const stateOf = (store: Reference<typeof WidgetsStore>) => store.states.get(WIDGET, context);

describe("a widget's state", () => {
	it("is absent until first changed; a change's ops apply in one step and answer the revision that holds them", async () => {
		await withStore(async (store) => {
			assert.equal(await stateOf(store), undefined);
			const ops = [
				["s", ["done"], {}],
				["s", ["done", "a1"], true],
				["s", ["title"], "Groceries"],
			];
			assert.deepEqual(await store.changeState({ widget: WIDGET, ops }, context), { revision: 1 });
			assert.deepEqual(await stateOf(store), { value: { done: { a1: true }, title: "Groceries" }, revision: 1 });
			const next = await store.changeState({ widget: WIDGET, ops: [["d", ["done", "a1"]]] }, context);
			assert.deepEqual(next, { revision: 2 });
			assert.deepEqual(await stateOf(store), { value: { done: {}, title: "Groceries" }, revision: 2 });
		});
	});

	it("is all or none: an op that doesn't apply refuses the whole change, the ops before it unwritten", async () => {
		await withStore(async (store) => {
			await store.changeState({ widget: WIDGET, ops: [["s", ["n"], 1]] }, context);
			const refusals = [
				// A key on the way missing.
				[
					["s", ["x"], 1],
					["s", ["missing", "y"], 2],
				],
				// A number where an object is due.
				[
					["s", ["x"], 1],
					["s", ["n", "y"], 2],
				],
				// Text appended to a number; a splice of no array.
				[
					["s", ["x"], 1],
					["a", ["n"], "!"],
				],
				[
					["s", ["x"], 1],
					["p", ["n"], 0, 0, [1]],
				],
			];
			for (const ops of refusals) {
				await refused(store.changeState({ widget: WIDGET, ops }, context), "invalid", "stateRefused");
			}
			assert.deepEqual(await stateOf(store), { value: { n: 1 }, revision: 1 }, "nothing written, no revision");
		});
	});

	it("refuses a whole replacement, an unsafe path, an unknown verb and a malformed op: Delta's validator", async () => {
		await withStore(async (store) => {
			const refusals = [
				[["r", { all: "new" }]],
				[["s", ["__proto__", "polluted"], true]],
				[["s", ["constructor"], 1]],
				[["s", ["a", "prototype"], 1]],
				[["x", ["a"], 1]],
				[["s", [], 1]],
				[["s", ["a"]]],
				["not an op"],
				[["m", [], [0, 0]]],
			];
			for (const ops of refusals) {
				await refused(store.changeState({ widget: WIDGET, ops }, context), "invalid", "stateRefused");
			}
			assert.equal(await stateOf(store), undefined, "nothing written");
			// A change carries 1 to Delta's cap of ops: the schema refuses past it.
			const many = Array.from({ length: STATE_OPS_MAX + 1 }, (_, i) => ["s", [`k${i}`], i]);
			await refused(store.changeState({ widget: WIDGET, ops: many }, context), "invalid");
			await refused(store.changeState({ widget: WIDGET, ops: [] }, context), "invalid");
		});
	});

	it("holds at most 1 MiB of JSON, counted in UTF-8 bytes; a change past it writes nothing", async () => {
		await withStore(async (store) => {
			// `{"t":"…"}` is 8 bytes around the text: exactly the bound.
			const fits = "a".repeat(STATE_BYTES_MAX - 8);
			await store.changeState({ widget: WIDGET, ops: [["s", ["t"], fits]] }, context);
			assert.equal((await stateOf(store))?.value.t, fits);
			await refused(
				store.changeState({ widget: WIDGET, ops: [["a", ["t"], "a"]] }, context),
				"invalid",
				"stateTooLarge",
			);
			// 400,000 characters, 1.2 MB of UTF-8: refused by its bytes.
			await refused(
				store.changeState({ widget: WIDGET, ops: [["s", ["t"], "€".repeat(400_000)]] }, context),
				"invalid",
				"stateTooLarge",
			);
			assert.deepEqual([(await stateOf(store))?.value.t, (await stateOf(store))?.revision], [fits, 1]);
		});
	});

	// Astra, review round 3: the bound was checked before the change's commit, on the state then, so two changes landing
	// together both passed it.
	it("holds the bound for two changes landing together: one refused, its revision never written", async () => {
		await withStore(async (store) => {
			// `{"t":"…"}` is 8 bytes around the text: 100 bytes left; each change adds 66 (`,"x":"…"` with 60 characters).
			await store.changeState({ widget: WIDGET, ops: [["s", ["t"], "a".repeat(STATE_BYTES_MAX - 108)]] }, context);
			const [x, y] = await Promise.allSettled([
				store.changeState({ widget: WIDGET, ops: [["s", ["x"], "b".repeat(60)]] }, context),
				store.changeState({ widget: WIDGET, ops: [["s", ["y"], "c".repeat(60)]] }, context),
			]);
			const outcomes = [x!, y!].map((each) => (each.status === "fulfilled" ? each.value.revision : "refused"));
			assert.deepEqual(outcomes.toSorted(), [2, "refused"]);
			const refusal = [x!, y!].find((each) => each.status === "rejected")!;
			await refused(Promise.reject(refusal.reason), "invalid", "stateTooLarge");
			const kept = (await stateOf(store))!;
			assert.equal(kept.revision, 2, "the refused change wrote no revision");
			assert.equal(Object.hasOwn(kept.value, "x") !== Object.hasOwn(kept.value, "y"), true, "one of the two");
		});
	});

	it("splices and reorders an array, appends to a text and cuts its start", async () => {
		await withStore(async (store) => {
			const change = (ops: unknown[][]) => store.changeState({ widget: WIDGET, ops }, context);
			await change([
				["s", ["cards"], ["a", "b", "c", "d"]],
				["s", ["note"], "hello"],
			]);
			await change([["p", ["cards"], 1, 2, ["x"]]]);
			assert.deepEqual((await stateOf(store))?.value.cards, ["a", "x", "d"]);
			// `new[i] = old[permutation[i]]`.
			await change([["m", ["cards"], [2, 0, 1]]]);
			assert.deepEqual((await stateOf(store))?.value.cards, ["d", "a", "x"]);
			await refused(change([["m", ["cards"], [1, 0]]]), "invalid", "stateRefused");
			await change([
				["a", ["note"], " world"],
				["t", ["note"], 6],
			]);
			await change([["d", ["cards", 0]]]);
			assert.deepEqual(await stateOf(store), { value: { cards: ["a", "x"], note: "world" }, revision: 5 });
			// An element past the end, or by a name, is no element: Delta's rule.
			for (const ops of [[["s", ["cards", 3], "z"]], [["d", ["cards", 2]]], [["s", ["cards", "0"], "z"]]])
				await refused(change(ops), "invalid", "stateRefused");
		});
	});

	// Astra, review round 3: one `splice` with every item as an argument passes the engine's argument limit.
	it("splices 150,000 items into an array in one change", async () => {
		await withStore(async (store) => {
			const items = Array.from({ length: 150_000 }, (_, i) => i % 10);
			await store.changeState({ widget: WIDGET, ops: [["s", ["xs"], ["first", "last"]]] }, context);
			await store.changeState({ widget: WIDGET, ops: [["p", ["xs"], 1, 0, items]] }, context);
			const xs = (await stateOf(store))!.value.xs as unknown[];
			assert.deepEqual([xs.length, xs[0], xs[1], xs[150_000], xs[150_001]], [150_002, "first", 0, 9, "last"]);
		});
	});

	it("is retired by `clear`: back to absent, and a change after it starts again at revision 1", async () => {
		await withStore(async (store) => {
			await store.changeState({ widget: WIDGET, ops: [["s", ["n"], 1]] }, context);
			await store.changeState({ widget: WIDGET, ops: [["s", ["n"], 2]] }, context);
			await store.clear({ widget: WIDGET }, context);
			assert.equal(await stateOf(store), undefined);
			await store.clear({ widget: WIDGET }, context);
			assert.deepEqual(await store.changeState({ widget: WIDGET, ops: [["s", ["m"], 1]] }, context), {
				revision: 1,
			});
			assert.deepEqual(await stateOf(store), { value: { m: 1 }, revision: 1 });
		});
	});

	it("outlives a new version of the widget, and the store's close", async () => {
		await withStore(async (store) => {
			await store.write({ widget: WIDGET, html: "<p>one</p>" }, context);
			await store.changeState({ widget: WIDGET, ops: [["s", ["done"], { a1: true }]] }, context);
			assert.equal(await store.write({ widget: WIDGET, html: "<p>two</p>" }, context), 2);
			assert.deepEqual(await stateOf(store), { value: { done: { a1: true } }, revision: 1 });
		});
		await withStore(async (store) => {
			assert.deepEqual(await stateOf(store), { value: { done: { a1: true } }, revision: 1 });
		});
	});
});

// Astra, review round 3: the instructions' `draft.done ??= {}` records a set of the whole object, so two fresh frames
// ticking at once each overwrote the other's tick.
describe("two fresh frames ticking different boxes", () => {
	it("keep both with flat keys, and with an object the agent made first", async () => {
		await withStore(async (store) => {
			// Flat keys on a fresh widget.
			const flat = await ticked(store, (box) => (draft) => {
				draft[`done:${box}`] = true;
			});
			assert.deepEqual(flat, { "done:a1": true, "done:a2": true });
			await store.clear({ widget: WIDGET }, context);
			// The agent's `change-state` makes the object right after the widget; the frames fill it.
			await store.changeState({ widget: WIDGET, ops: [["s", ["done"], {}]] }, context);
			const filled = await ticked(store, (box) => (draft) => {
				(draft.done as Record<string, boolean>)[box] = true;
			});
			assert.deepEqual(filled, { done: { a1: true, a2: true } });
		});
	});
});

/** One frame's `pi.state` on a stand-in channel to the store: what it posted, and a way to post to it as the view does. */
type Frame = {
	readonly api: WidgetStateApi;
	readonly posted: { readonly id: string; readonly ops: unknown[] }[];
	readonly push: (message: Record<string, unknown>) => void;
};

/**
 * The state after two frames, each given the store's state as it is now, change it at once with `tick` of their box
 * (`a1`, `a2`), their changes then applied in turn, as the view relays them; each frame told the revision.
 */
async function ticked(
	store: Reference<typeof WidgetsStore>,
	tick: (box: string) => Parameters<WidgetStateApi["change"]>[0],
): Promise<Record<string, unknown> | undefined> {
	const now = (await stateOf(store)) ?? { value: {}, revision: 0 };
	const frames = ["a1", "a2"].map((): Frame => {
		const posted: Frame["posted"] = [];
		let heard: (message: Record<string, unknown>) => void = () => {};
		const api = stateBridge({
			post: (message) => posted.push(message as Frame["posted"][number]),
			listen: (listener) => {
				heard = listener;
			},
		});
		return { api, posted, push: (message) => heard(message) };
	});
	for (const frame of frames) frame.push({ kind: "state", ...now });
	const changes = frames.map((frame, at) => frame.api.change(tick(at === 0 ? "a1" : "a2")));
	for (const frame of frames) {
		for (const { id, ops } of frame.posted.splice(0)) {
			const { revision } = await store.changeState({ widget: WIDGET, ops }, context);
			frame.push({ kind: "changed", id, ok: true, revision });
		}
	}
	await Promise.all(changes);
	return (await stateOf(store))?.value;
}

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: htmlWidgetsPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
