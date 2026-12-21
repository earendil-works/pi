// Kept things (`kept.ts`, target §4 and §8 "Kept things"): a keyed thing a plugin keeps from a config file. A kept make
// writes its keeper, layer and file in its first commit and gives its kind's `making` the same (`null` for any other
// make); it is refused without a key, fixed, with a caller or outside Pi. Every write a keeper decides from a state of
// its file is fenced by that state's generation at its commit (`ServerRuntime.config.current`): the make, the live
// step's layer write, the removal. The live step writes nothing for an unchanged layer and makes the thing fresh when a
// delete won the race. People and agents can't remove it (`keptStays`), nobody moves it; renames, roles and switches
// below Pi work as for any thing. `kept.ofKeeper` lists one keeper's things from one file; lists and Locate carry
// `kept`, a layer change patching them; `restoring` follows a restore under way.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type KeptClaim,
	Locate,
	ManagedThingsList,
	NO_KIND,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { itemKey } from "../../src/things/contract.ts";
import { KeyedMakes, type LiveStep } from "../../src/things/keyed-make.ts";
import { NOT_ASKED } from "../../src/things/locate.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import {
	FILE,
	GENERATIONS,
	KEEPER,
	KEPT,
	KEPT_FACET,
	Kept,
	RUNTIME_WITH_CONFIG,
	resetKept,
	Shelf,
} from "./kept-kinds.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY = { kind: "plugin", plugin: KEEPER } as const;

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

beforeEach(async () => {
	resetKept();
	w = await world(context, [RUNTIME_WITH_CONFIG, KEPT_FACET]);
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A claim of the keeper on `FILE` at its generation now, from layer `layer`. */
const claim = (layer: KeptClaim["layer"] = "pi", over: Partial<KeptClaim> = {}): KeptClaim => ({
	keeper: KEEPER,
	layer,
	file: FILE,
	generation: GENERATIONS.get(FILE)!,
	...over,
});

/** A kept make of key `key` with input `n` as server code in the host's root (its telemetry counted). */
const keep = (n: number, kept: KeptClaim = claim(), key = "linear") =>
	w.host.root(
		async (ctx) =>
			(await ctx.get(ThingsStore, {})).make(
				{ kind: Kept.name, workspace: pi, name: "Linear", input: { n }, by: BY, key, kept },
				ctx,
			),
		context,
	);

/** A keeper's removal of `thing` at the file's generation now (`Things.remove`'s `kept`). */
const removeKept = (thing: ThingId, over: Partial<{ keeper: typeof KEEPER; file: string; generation: number }> = {}) =>
	things.remove({ thing, kept: { keeper: KEEPER, file: FILE, generation: GENERATIONS.get(FILE)!, ...over } }, context);

/** The stored kept columns of `thing`'s row (`undefined`: no row). */
const columns = (thing: ThingId) =>
	w
		.rows("things")
		.filter((row) => row.thing === thing)
		.map(({ keptBy, keptLayer, keptFile }) => ({ keptBy, keptLayer, keptFile }))[0];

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

/** Waits until no retirement runs: the deleted things' hooks ran. */
const retired = () =>
	eventually(
		() => w.runs("pi.things.retire"),
		(runs) => runs === 0,
	);

describe("a kept make", () => {
	it("writes the keeper, the layer and the file in its first commit, and gives its kind's making `kept`", async () => {
		const thing = await keep(1);
		assert.equal(thing, thingIdFor(pi, Kept, "linear"), "a kept thing's id derives from its key");
		assert.deepEqual(columns(thing), { keptBy: KEEPER, keptLayer: "pi", keptFile: FILE });
		assert.deepEqual(KEPT.making, [{ n: 1, kept: { keeper: KEEPER, layer: "pi", file: FILE } }]);
		assert.deepEqual(await things.keptOf({ thing }, context), { keeper: KEEPER, layer: "pi", file: FILE });
	});

	it("gives `null` to the making of a plain make, a keyed one and a workspace's made-with thing", async () => {
		const plain = await store.make({ kind: Kept.name, workspace: pi, name: "P", input: { n: 2 }, by: BY }, context);
		await store.make({ kind: Kept.name, workspace: pi, name: "K", input: { n: 3 }, by: BY, key: "k" }, context);
		await store.makeWorkspace({ kind: Shelf.name, workspace: pi, name: "Shelf", input: {}, by: BY }, context);
		assert.deepEqual(
			KEPT.making.map(({ n, kept }) => [n, kept]),
			[
				[2, null],
				[3, null],
				[0, null],
			],
		);
		assert.deepEqual(columns(plain), { keptBy: "", keptLayer: "", keptFile: "" });
		assert.equal(await things.keptOf({ thing: plain }, context), null);
	});

	it("is refused without a key, fixed, with a caller or outside Pi; a kept removal with a caller too", async () => {
		const owner = await store.machineOwner({}, context);
		const caller = { kind: "person", person: owner.person } as const;
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		const base = { kind: Kept.name, name: "K", input: { n: 1 }, by: BY, kept: claim() } as const;
		for (const args of [
			{ ...base, workspace: pi },
			{ ...base, workspace: pi, key: "k", fixed: true as const },
			{ ...base, workspace: pi, key: "k", caller },
			{ ...base, workspace: area, key: "k" },
		])
			assert.equal(await refusal(store.make(args, context)), "invalid");
		assert.deepEqual(KEPT.making, [], "a refused kept make prepares nothing");
		const thing = await keep(1);
		assert.equal(
			await refusal(
				store.remove(
					{ workspace: pi, thing, caller, kept: { keeper: KEEPER, file: FILE, generation: 1 } },
					context,
				),
			),
			"invalid",
		);
		assert.notEqual(columns(thing), undefined, "a refused kept removal removes nothing");
	});

	it("kept, removed and kept again comes back under the same id", async () => {
		const first = await keep(1);
		await removeKept(first);
		await retired();
		assert.equal(await things.keptOf({ thing: first }, context), null, "gone");
		assert.equal(await keep(2), first, "a choice that named the id names the thing again");
		assert.deepEqual(KEPT.deleted, [first]);
		assert.equal(KEPT.data.get(first), 2);
	});

	it("commits nothing once its file moved on while its making ran: `staleConfig`, its making undone", async () => {
		const gate = Promise.withResolvers<void>();
		KEPT.makingGate = gate.promise;
		const made = refusal(keep(1));
		await KEPT.inMaking.promise;
		GENERATIONS.set(FILE, 2);
		gate.resolve();
		assert.equal(await made, "invalid staleConfig");
		const thing = thingIdFor(pi, Kept, "linear");
		assert.equal(columns(thing), undefined, "no row");
		await eventually(
			() => KEPT.data.has(thing),
			(has) => !has,
		);
		assert.deepEqual(KEPT.deleted, [thing], "its making's work undone by its `deleted`");
	});

	it("prepares nothing when decided from a state no longer current", async () => {
		const stale = claim();
		GENERATIONS.set(FILE, 2);
		assert.equal(await refusal(keep(1, stale)), "invalid staleConfig");
		assert.deepEqual(KEPT.making, [], "no making for a stale state");
	});

	it("of a plain keyed thing of its id, or another keeper's or file's, is refused (`keptOtherwise`)", async () => {
		await store.make({ kind: Kept.name, workspace: pi, name: "K", input: { n: 1 }, by: BY, key: "plain" }, context);
		assert.equal(await refusal(keep(2, claim(), "plain")), "invalid keptOtherwise");
		await keep(3, claim(), "theirs");
		assert.equal(
			await refusal(keep(4, claim("pi", { keeper: ids.plugin("test.other") }), "theirs")),
			"invalid keptOtherwise",
		);
		GENERATIONS.set("other.json", 1);
		assert.equal(await refusal(keep(5, claim("pi", { file: "other.json" }), "theirs")), "invalid keptOtherwise");
	});
});

describe("the live step", () => {
	it("answers an unchanged layer and commits nothing", async (t) => {
		const thing = await keep(1);
		// The make's run record goes in the next commit after its run settled (Chord's): taken by a rename first.
		await eventually(
			() => w.runs("pi.things.made"),
			(runs) => runs === 0,
		);
		await store.rename({ thing, name: "Linear" }, context);
		const steps: number[] = [];
		const real = KeyedMakes.prototype.make;
		t.mock.method(KeyedMakes.prototype, "make", function (this: KeyedMakes, ...args: Parameters<typeof real>) {
			const [kind, key, makeAt, live, ctx] = args;
			// The commits the live step's own write made (the make's context counts them).
			const counted: LiveStep = async (id, c) => {
				const before = w.count("chord.store.commits");
				const step = await live(id, c);
				steps.push(w.count("chord.store.commits") - before);
				return step;
			};
			return real.call(this, kind, key, makeAt, counted, ctx);
		});
		assert.equal(await keep(2), thing);
		assert.deepEqual(steps, [0], "no commit for an unchanged layer");
		assert.equal(await keep(3, claim("admin")), thing);
		assert.deepEqual(steps, [0, 1], "one for a changed one");
		assert.deepEqual(
			KEPT.making.map(({ n }) => n),
			[1],
			"a live thing is answered, not made",
		);
	});

	it("writes a changed layer, fenced: a stale claim throws and leaves the layer", async () => {
		const thing = await keep(1);
		const stale = claim("admin");
		GENERATIONS.set(FILE, 2);
		assert.equal(await refusal(keep(2, stale)), "invalid staleConfig");
		assert.equal(columns(thing)?.keptLayer, "pi", "the layer stays");
		assert.equal(await keep(3, claim("admin")), thing);
		assert.equal(columns(thing)?.keptLayer, "admin");
		assert.deepEqual(await things.keptOf({ thing }, context), { keeper: KEEPER, layer: "admin", file: FILE });
	});

	it("finds the thing gone when a delete won the race: the make makes it fresh after its retirement", async (t) => {
		const thing = await keep(1);
		const reached = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const real = KeyedMakes.prototype.make;
		t.mock.method(KeyedMakes.prototype, "make", function (this: KeyedMakes, ...args: Parameters<typeof real>) {
			const [kind, key, makeAt, live, ctx] = args;
			// A gate after the standing read: the live step waits until the delete committed.
			const gated: LiveStep = async (id, c) => {
				reached.resolve();
				await go.promise;
				return live(id, c);
			};
			return real.call(this, kind, key, makeAt, gated, ctx);
		});
		const made = keep(2);
		await reached.promise;
		await things.remove({ thing }, context);
		go.resolve();
		assert.equal(await made, thing, "the same id");
		await retired();
		assert.deepEqual(KEPT.deleted, [thing]);
		assert.deepEqual(
			KEPT.making.map(({ n }) => n),
			[1, 2],
			"made fresh, never a no-op",
		);
		assert.equal(KEPT.data.get(thing), 2);
		assert.deepEqual(columns(thing), { keptBy: KEEPER, keptLayer: "pi", keptFile: FILE });
	});

	it("commits first when it wins: the server's delete then removes the thing", async (t) => {
		const thing = await keep(1);
		const stepped = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const real = KeyedMakes.prototype.make;
		t.mock.method(KeyedMakes.prototype, "make", function (this: KeyedMakes, ...args: Parameters<typeof real>) {
			const [kind, key, makeAt, live, ctx] = args;
			// The delete comes once the live step committed, while the make still holds its claim.
			const held: LiveStep = async (id, c) => {
				const step = await live(id, c);
				stepped.resolve();
				await go.promise;
				return step;
			};
			return real.call(this, kind, key, makeAt, held, ctx);
		});
		const made = keep(2, claim("admin"));
		await stepped.promise;
		assert.equal(columns(thing)?.keptLayer, "admin", "the live step committed");
		await things.remove({ thing }, context);
		go.resolve();
		assert.equal(await made, thing);
		await retired();
		assert.equal(columns(thing), undefined, "removed after the live step, not made again");
		assert.deepEqual(KEPT.deleted, [thing]);
		assert.deepEqual(
			KEPT.making.map(({ n }) => n),
			[1],
		);
	});
});

describe("a kept removal", () => {
	it("removes the keeper's thing at the current generation", async () => {
		const thing = await keep(1);
		assert.equal(await removeKept(thing), null);
		assert.equal(columns(thing), undefined);
	});

	it("is refused once the file moved on before its turn: nothing removed, roles and switches intact", async () => {
		const thing = await keep(1);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		const person = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.setRole(
			{ workspace: pi, thing, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
			context,
		);
		await store.setSwitch({ workspace: area, item: { kind: "thing", thing }, shown: false }, context);
		const decided = GENERATIONS.get(FILE)!;
		GENERATIONS.set(FILE, decided + 1);
		assert.equal(await refusal(removeKept(thing, { generation: decided })), "invalid staleConfig");
		assert.notEqual(columns(thing), undefined, "nothing removed");
		assert.equal(w.rows("roles").filter((row) => row.at === thing).length, 1, "its role row stays");
		assert.equal(
			w.rows("switches").filter((row) => row.itemKey === itemKey({ kind: "thing", thing })).length,
			1,
			"its switch stays",
		);
	});

	it("of a thing another keeper or file keeps is refused (`keptChanged`)", async () => {
		const thing = await keep(1);
		assert.equal(await refusal(removeKept(thing, { keeper: ids.plugin("test.other") })), "invalid keptChanged");
		assert.equal(await refusal(removeKept(thing, { file: "other.json" })), "invalid keptChanged");
		assert.notEqual(columns(thing), undefined);
	});
});

describe("people, agents and moves", () => {
	/** A person with Editor (Move) at `workspace`: their caller. */
	const editorAt = async (workspace: WorkspaceId) => {
		const person: PersonId = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.setRole(
			{ workspace, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
			context,
		);
		return { kind: "person", person } as const;
	};

	it("a person with Move at Pi gets `keptStays` with the layer's words; the server's caller removes it", async () => {
		const thing = await keep(1);
		const owner = await store.machineOwner({}, context);
		const caller = { kind: "person", person: owner.person } as const;
		assert.equal(await refusal(store.remove({ workspace: pi, thing, caller }, context)), "invalid keptStaysPi");
		await keep(2, claim("admin"));
		assert.equal(await refusal(store.remove({ workspace: pi, thing, caller }, context)), "invalid keptStaysAdmin");
		await store.remove({ workspace: pi, thing, caller: { kind: "server" } }, context);
		assert.equal(columns(thing), undefined, "server code removes it");
	});

	it("a person with Move only elsewhere gets `notHere`, as for a missing id", async () => {
		const thing = await keep(1);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		const caller = await editorAt(area);
		const missing = ids.thing("0190a9c4-0000-7000-8000-000000000000");
		const kept = await refusal(store.remove({ workspace: area, thing, caller }, context));
		assert.equal(kept, await refusal(store.remove({ workspace: area, thing: missing, caller }, context)));
		assert.match(kept, /notHere/);
	});

	it("nobody moves it, server code neither (`keptStays`)", async () => {
		const thing = await keep(1);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		assert.equal(await refusal(store.move({ workspace: area, from: pi, thing }, context)), "invalid keptStaysPi");
		const owner = await store.machineOwner({}, context);
		const caller = { kind: "person", person: owner.person } as const;
		assert.equal(
			await refusal(store.move({ workspace: area, from: pi, thing, caller }, context)),
			"invalid keptStaysPi",
		);
	});

	it("is renamed, shared and switched off below Pi as any thing", async () => {
		const thing = await keep(1);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		await store.rename({ thing, name: "Renamed" }, context);
		assert.equal(await things.nameOf({ thing }, context), "Renamed");
		const person = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		await store.setRole(
			{ workspace: pi, thing, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
			context,
		);
		await store.setSwitch({ workspace: area, item: { kind: "thing", thing }, shown: false }, context);
		assert.equal(w.rows("roles").filter((row) => row.at === thing).length, 1);
		assert.equal(w.rows("switches").filter((row) => row.itemKey === itemKey({ kind: "thing", thing })).length, 1);
		assert.deepEqual(await things.keptOf({ thing }, context), { keeper: KEEPER, layer: "pi", file: FILE });
	});
});

describe("the reads", () => {
	it("`kept.ofKeeper` lists one keeper's live things from one file, every page", async () => {
		GENERATIONS.set("other.json", 1);
		const mine = [await keep(1, claim(), "a"), await keep(2, claim(), "b"), await keep(3, claim(), "c")];
		await keep(4, claim("pi", { file: "other.json" }), "d");
		await keep(5, claim("pi", { keeper: ids.plugin("test.other") }), "e");
		await store.make({ kind: Kept.name, workspace: pi, name: "P", input: { n: 6 }, by: BY, key: "f" }, context);
		const listed: ThingId[] = [];
		let after: string | undefined;
		do {
			const page = await things.kept.ofKeeper.page(
				{ keeper: KEEPER, file: FILE },
				2,
				context,
				after === undefined ? {} : { after },
			);
			listed.push(...page.items.map((row) => row.thing));
			assert.ok(page.items.every((row) => row.kind === Kept.name && row.kept.keeper === KEEPER));
			after = page.next;
		} while (after !== undefined);
		assert.deepEqual(listed, [...mine].sort());
		await removeKept(mine[0]!);
		const left = await things.kept.ofKeeper.page({ keeper: KEEPER, file: FILE }, 10, context);
		assert.deepEqual(
			left.items.map((row) => row.thing),
			[mine[1]!, mine[2]!].sort(),
		);
	});

	it("lists and Locate carry `kept`; a layer change patches them", async () => {
		const thing = await keep(1);
		const owner = await store.machineOwner({}, context);
		const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
		await w.host.root(
			async (ctx: Ctx<PiRoamPrincipal>) => {
				const list = await ctx.get(ThingsList, { workspace: pi, kind: NO_KIND, from: "" });
				const located = await ctx.get(Locate, {
					workspace: pi,
					thing,
					person: NOT_ASKED.person,
					group: NOT_ASKED.group,
					under: NOT_ASKED.under,
				});
				type Rows = typeof list.list.value;
				type Answer = typeof located.located.value;
				const rowOf = (rows: Rows) => rows?.rows.find((row) => row.thing === thing);
				const keptOfAnswer = (answer: Answer) => {
					if (answer?.kind !== "ready") return undefined;
					switch (answer.placement) {
						case "here":
						case "above":
						case "hidden":
							return answer.row.kept;
						default:
							return undefined;
					}
				};
				const listed = await until(list.list, (rows) => rowOf(rows) !== undefined, ctx);
				assert.deepEqual(rowOf(listed)?.kept, { keeper: KEEPER, layer: "pi", file: FILE });
				const at = await until(located.located, (answer) => keptOfAnswer(answer) !== undefined, ctx);
				assert.deepEqual(keptOfAnswer(at), { keeper: KEEPER, layer: "pi", file: FILE });
				const patches = w.count(thingsPlugin.id("world-patches"));
				await keep(2, claim("admin"));
				await until(
					list.list,
					(rows) => rowOf(rows)?.kept?.layer === "admin",
					within("the list row's new layer", ctx),
				);
				await until(located.located, (answer) => keptOfAnswer(answer)?.layer === "admin", ctx);
				assert.ok(w.count(thingsPlugin.id("world-patches")) > patches, "patched by key");
			},
			context,
			{ principal },
		);
	});

	it("the management listing offers a kept thing no bare row: no Move for a manager not let in", async () => {
		const kept = await keep(1);
		const plain = await store.make({ kind: Kept.name, workspace: pi, name: "P", input: { n: 2 }, by: BY }, context);
		const person = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const party = { kind: "person", person } as const;
		await store.setRole({ workspace: pi, party, role: "editor", source: BY, by: BY }, context);
		for (const thing of [kept, plain])
			await store.setRole({ workspace: pi, thing, party, role: "none", source: BY, by: BY }, context);
		const principal: PiRoamPrincipal = { kind: "person", person, name: "Kim" };
		const rows = await w.host.root(
			async (ctx: Ctx<PiRoamPrincipal>) => {
				const list = await ctx.get(ManagedThingsList, { workspace: pi, kind: Kept.name, from: "" });
				return until(list.list, (now) => now?.rows.some((row) => row.thing === plain) === true, ctx);
			},
			context,
			{ principal },
		);
		assert.equal(rows.rows.find((row) => row.thing === plain)?.letIn, false, "a plain thing is a bare row (Move)");
		assert.equal(
			rows.rows.some((row) => row.thing === kept),
			false,
			"a kept one offers no Move: no bare row",
		);
	});

	it("`restoring` is true from a restore's begin to its end, a stuck one's too", async () => {
		assert.equal(things.restoring.value, false);
		const { restore } = await things.beginRestore({ kind: Kept.name }, context);
		await until(things.restoring, (now) => now, within("restoring once begun", context));
		await things.markRestoreStuck(
			{ restore, problem: { message: { namespace: "test", key: "stuck", params: [] }, details: "failed" } },
			context,
		);
		assert.equal(things.restoring.value, true, "a stuck restore is under way still");
		await things.endRestore({ restore }, context);
		await until(things.restoring, (now) => !now, context);
		const again = await things.beginRestore({ kind: Kept.name }, context);
		await until(things.restoring, (now) => now, context);
		await things.endRestore(again, context);
		await until(things.restoring, (now) => !now, context);
	});
});

describe("the kept make's sequencing", () => {
	it("does not start making if the file changed during the pending job's commit", async (t) => {
		const begin = PendingMakesRun.prototype.begin;
		t.mock.method(
			PendingMakesRun.prototype,
			"begin",
			async function (this: PendingMakesRun, ...args: Parameters<typeof begin>) {
				await begin.call(this, ...args);
				GENERATIONS.set(FILE, 2);
			},
		);
		assert.equal(await refusal(keep(1)), "invalid staleConfig");
		assert.equal(columns(thingIdFor(pi, Kept, "linear")), undefined);
		assert.deepEqual(KEPT.making, [], "no making for a stale state");
	});
	it("rejects a keeper's removal if its thing went away by the time the write started", async () => {
		const thing = await keep(1);
		await things.remove({ thing }, context);
		assert.equal(await refusal(removeKept(thing)), "invalid keptChanged");
	});
	it("rejects the second keeper's removal if the first already took it at its turn", async () => {
		const thing = await keep(1);
		const result = await Promise.all([removeKept(thing), refusal(removeKept(thing))]);
		assert.equal(result[1], "invalid keptChanged");
	});
	it("refuses a stale removal even after staging it", async (t) => {
		const thing = await keep(1);
		const remove = TreeWrites.prototype.remove;
		t.mock.method(
			TreeWrites.prototype,
			"remove",
			async function (this: TreeWrites, ...args: Parameters<typeof remove>) {
				const result = await remove.call(this, ...args);
				GENERATIONS.set(FILE, 2);
				return result;
			},
		);
		assert.equal(await refusal(removeKept(thing)), "invalid staleConfig");
		assert.equal(columns(thing)?.keptLayer, "pi");
		assert.equal(KEPT.data.get(thing), 1);
	});
	it("refuses a moved ordinary keyed thing", async () => {
		const thing = await store.make(
			{ kind: Kept.name, workspace: pi, name: "K", input: { n: 1 }, by: BY, key: "linear" },
			context,
		);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		await store.move({ workspace: area, from: pi, thing }, context);
		assert.equal(await refusal(keep(2)), "invalid keptOtherwise");
	});
	it("refuses person and agent callers on Workspace.removeThing", async () => {
		const thing = await keep(1);
		const owner = await store.machineOwner({}, context);
		const session = sessionOf(
			await store.makeWorkspace({ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY }, context),
		);
		await store.setRole(
			{ workspace: pi, party: { kind: "agent", session }, role: "editor", source: BY, by: BY },
			context,
		);
		for (const principal of [
			{ kind: "person", person: owner.person, name: owner.name },
			{ kind: "worker", session },
		] as const) {
			await w.host.root(
				async (ctx) => {
					const workspace = await ctx.get(Workspace, { workspace: pi });
					assert.equal(await refusal(workspace.removeThing!({ thing }, ctx)), "invalid keptStaysPi");
				},
				context,
				{ principal },
			);
		}
	});
	it("a delete that won the race does not remove a fresh make in its cleanup loop", async (t) => {
		const thing = await keep(1);
		const reached = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const real = KeyedMakes.prototype.make;
		t.mock.method(KeyedMakes.prototype, "make", function (this: KeyedMakes, ...args: Parameters<typeof real>) {
			const [kind, key, makeAt, live, ctx] = args;
			const gated: LiveStep = async (id, c) => {
				reached.resolve();
				await go.promise;
				return live(id, c);
			};
			return real.call(this, kind, key, makeAt, gated, ctx);
		});
		const made = keep(2);
		await reached.promise;
		const query = store.places.one;
		const page = query.page;
		let reads = 0;
		t.mock.method(
			Object.getPrototypeOf(query),
			"page",
			async function (this: typeof query, ...args: Parameters<typeof page>) {
				const result = await page.call(this, ...args);
				if (args[0].thing === thing && ++reads === 2) {
					assert.equal(result.items.length, 0);
					go.resolve();
					await made;
				}
				return result;
			},
		);
		try {
			await things.remove({ thing }, context);
		} finally {
			go.resolve();
		}
		assert.equal(await made, thing);
		await retired();
		assert.equal(KEPT.making.length, 2);
		assert.equal(
			columns(thing)?.keptLayer,
			"pi",
			`one delete took two things; ${reads} reads, ${KEPT.deleted.length} retirements`,
		);
	});
});

describe("an ordinary removal", () => {
	it("refuses a thing whose place is archived once, never trying the same place forever", async (t) => {
		const workspace = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		const thing = await store.make({ kind: Kept.name, workspace, name: "K", input: { n: 1 }, by: BY }, context);
		await store.setArchived({ parent: pi, workspace, archived: true }, context);
		const remove = TreeWrites.prototype.remove;
		let attempts = 0;
		t.mock.method(
			TreeWrites.prototype,
			"remove",
			async function (this: TreeWrites, ...args: Parameters<typeof remove>) {
				assert.ok(++attempts < 4, "tried the same archived thing four times");
				return remove.call(this, ...args);
			},
		);
		assert.equal(await refusal(things.remove({ thing }, context)), "invalid notHere");
		assert.equal(attempts, 1, "one try");
	});

	it("removes a thing that moved between its read and its write where it lives now", async (t) => {
		const from = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "A", input: {}, by: BY },
			context,
		);
		const to = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "B", input: {}, by: BY },
			context,
		);
		const thing = await store.make({ kind: Kept.name, workspace: from, name: "K", input: { n: 1 }, by: BY }, context);
		const query = store.places.one;
		const page = query.page;
		let moved = false;
		t.mock.method(
			Object.getPrototypeOf(query),
			"page",
			async function (this: typeof query, ...args: Parameters<typeof page>) {
				const answer = await page.call(this, ...args);
				// The first read: the thing moves before the removal's write.
				if (!moved && args[0].thing === thing) {
					moved = true;
					await store.move({ workspace: to, from, thing }, context);
				}
				return answer;
			},
		);
		// Refused where it was read: the case's failure, said as such.
		const removed = await things.remove({ thing }, context).catch(() => "refused where it was read");
		assert.equal(removed, null, "removed where it lives now");
		assert.equal(moved, true);
		assert.equal(columns(thing), undefined, "gone from where it lives now");
	});
});
