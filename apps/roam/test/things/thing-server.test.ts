// `thingServer` and the make path (`thing-server.ts`, `make.ts`, `things-object.ts`; target §4, §7, §8): the kind's
// data and hooks registered by its plugin (a second plugin serving the kind fails to load); its object's members a tick
// gives are built only for a granted caller (a drop box's caller, granted Drop alone, opens no read); `implement` gets
// the thing, the workspace, the caller and Chord's granted set; a `making` that throws makes nothing; a commit refused
// after `making` runs the kind's `deleted` for that id; the input is checked against the registered kind's schema (a
// trust boundary); `makeThing` through `Things` makes a thing of a kind and `makeWorkspace` a workspace of a workspace
// kind (its line, no thing row; a leaf parent refused; each looked up in its own registry); `Things.answerOf` answers
// now; `Things` deletes (safe to repeat), renames and names a thing wherever it lives, and names the machine's owner;
// `People` re-exposes persons' names. A workspace kind's `making` gets the new workspace and its parent. A kind
// implementing an interface is served as itself, its data in its own store, its answer naming its interface as its kind
// is registered now; a Work-only agent gets the interface's plain members and nothing its own Edit gives.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	callerKeyOf,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	int,
	method,
	obj,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Source,
	str,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	makeThing,
	makeWorkspace,
	People,
	ThingKinds,
	Things,
	thingServer,
	type WorkspaceMaking,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingCalls } from "../../src/things/calls.ts";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { collected, eventually } from "../until.ts";
import { DEVICES, Device, REMOTE, Remote } from "./devices.ts";
import { BOARD_PATH, Board, FAIL, GATE, HOOKS, TestArea, TestLeaf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * A kind whose Read gives a state member and whose Drop (a drop box: writing without reading, a tick of its own) a
 * method, recording who it was built for and what `implement` got.
 */
const Diary = testNames.thing("diary", {
	version: 1,
	make: { atLeast: "editor" },
	state: { pages: str() },
	methods: { doDrop: method() },
	ticks: {
		read: { label: label("read"), gives: ["pages"], atLeast: "editor" },
		drop: { label: label("drop"), gives: ["doDrop"], atLeast: "participant" },
	},
	input: obj({ title: str({ min: 1 }) }),
});

/** What the diary's object was built with, and whose `pages` builder ran. */
const BUILT: string[] = [];
const READS: string[] = [];

const diaryFacet = defineFacet((host) =>
	thingServer(host, Diary, {
		implement: ({ thing, workspace, caller, granted }) => {
			const who = caller.kind === "person" ? caller.person : caller.kind;
			BUILT.push(
				`${who} ${thing === "" ? "" : "thing"} ${workspace === "" ? "" : "here"} ${[...granted].sort().join(",")}`,
			);
			return {
				pages: () => {
					READS.push(who);
					return constant("");
				},
				doDrop: async () => null,
			};
		},
		making: async ({ thing, input }) => void HOOKS.push(`making ${thing} ${input.title}`),
		deleted: async (thing) => void HOOKS.push(`deleted ${thing}`),
	}),
);

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [{ name: "test-diary", facet: diaryFacet }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	HOOKS.length = 0;
	BUILT.length = 0;
	READS.length = 0;
	FAIL.making = false;
});

afterEach(() => w.close(context));

describe("a kind's registration", () => {
	it("registers the kind's data and hooks by its plugin; a second plugin serving the kind fails to load", async () => {
		const kinds = (await w.host.registry(ThingKinds, context)).value;
		assert.deepEqual([kinds.get(Diary.name)?.plugin, kinds.get(Board.name)?.plugin], ["test-diary", BOARD_PATH]);
		assert.equal((await w.host.registry(KindHooks, context)).value.get(Diary.name)?.value.kind, Diary.name);
		// A kind's object is served by one plugin: a second plugin serving it fails to load, loudly.
		await assert.rejects(
			world(context, [
				{ name: "test-diary", facet: diaryFacet },
				{ name: "test-other", facet: diaryFacet },
			]),
			(error: Error) =>
				String(error.cause).includes(
					`plugin "test-other": ${Diary.name}.kind is served twice (plugin "test-diary")`,
				),
		);
	});
});

describe("a kind's object", () => {
	it("builds a member a tick gives only for a granted caller: a caller granted Drop alone opens no read", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		// A Participant: Drop (Participant), not Read (Editor).
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: ada }, role: "participant", source: BY, by: BY },
			context,
		);
		const thing = await store.make(
			{ kind: Diary.name, name: "d", workspace: pi, input: { title: "t" }, by: BY },
			context,
		);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Diary.contract, { workspace: pi, thing });
				assert.equal(ref.pages, undefined);
				assert.ok(ref.doDrop !== undefined);
			},
			context,
			{ principal: { kind: "person", person: ada, name: "Ada" } },
		);
		assert.deepEqual(BUILT, [`${ada} thing here doDrop,drop`]);
		assert.deepEqual(READS, []);
	});
});

describe("a kind's object's calls (target §22)", () => {
	/** A person principal named `name`. */
	const person = async (name: string): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> => ({
		kind: "person",
		person: await store.createPerson({ name, madeBy: BY }, context),
		name,
	});

	/** The process's running calls, and a watch of each of `ids` (released by the case). */
	const watching = async (...watched: string[]) => {
		const calls = (await w.host.registry(ThingCalls, context)).value;
		return watched.map((id) => calls.watch(id));
	};

	it("counts every method without arguments, for the server, a person and an agent; reading state is no call", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const ada = await person("Ada");
		await store.setRole(
			{
				workspace: pi,
				thing,
				party: { kind: "person", person: ada.person },
				role: "participant",
				source: BY,
				by: BY,
			},
			context,
		);
		await store.setRole(
			{ workspace: pi, party: { kind: "agent", session: ids.session("s1") }, role: "viewer", source: BY, by: BY },
			context,
		);
		const [onThing, inPi] = await watching(thing, pi);
		try {
			const server = await w.host.get(Board.contract, { workspace: pi, thing }, context);
			await server.doWrite!(context);
			assert.equal(server.title.value, thing);
			await w.host.root(
				async (ctx) => {
					const ref = await ctx.get(Board.contract, { workspace: pi, thing });
					await ref.doWrite!(ctx);
					assert.equal(await ref.doRead!(ctx), "person");
				},
				context,
				{ principal: ada },
			);
			await w.host.root(
				async (ctx) => {
					const ref = await ctx.get(Board.contract, { workspace: pi, thing });
					assert.equal(await ref.doRead!(ctx), "agent");
				},
				context,
				{ principal: { kind: "worker", session: ids.session("s1") } },
			);
			// The server's write, the person's write and read, the agent's read; reading `title` is no call.
			assert.deepEqual(onThing!.mark(), { running: 0, starts: 4 }, "every method call is counted under its thing");
			assert.deepEqual(inPi!.mark(), { running: 0, starts: 4 }, "every method call is counted where it is held");
		} finally {
			onThing!.release();
			inPi!.release();
		}
	});

	it("a kind plugin's reload keeps counting: a call draining on the old code, then one on the new", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const [onThing] = await watching(thing);
		const held = Promise.withResolvers<void>();
		GATE.wait = held.promise;
		try {
			const ref = await w.host.get(Board.contract, { workspace: pi, thing }, context);
			const draining = ref.doWrite!(context).catch(() => null);
			await eventually(
				() => onThing!.mark().running,
				(running) => running === 1,
			);
			// The reload waits for the old code's call to drain: it is still counted meanwhile.
			const reloaded = w.reload(BOARD_PATH, context);
			assert.equal(onThing!.mark().running, 1, "a call draining on the old code is still counted");
			held.resolve();
			await draining;
			await reloaded;
			assert.equal(onThing!.mark().running, 0);
			GATE.wait = undefined;
			await until(ref.state, (state) => state.kind === "live", within("the holder on the new code", context));
			await ref.doWrite!(context);
			assert.equal(onThing!.mark().starts, 2, "a call on the new code is counted in the same count");
			ref.release();
		} finally {
			held.resolve();
			GATE.wait = undefined;
			onThing!.release();
		}
	});

	it("a thing object made and called while its kind's plugin reloads works: 20 reloads, 8 objects each", async () => {
		const errors: string[] = [];
		for (let round = 0; round < 20; round++) {
			const things: ThingId[] = [];
			for (let i = 0; i < 8; i++)
				things.push(
					await store.make(
						{ kind: Board.name, name: `b${round}-${i}`, workspace: pi, input: {}, by: BY },
						context,
					),
				);
			const reloaded = w.reload(BOARD_PATH, context);
			// Each object got a few turns later than the one before, across the reload's own turns.
			const calls = things.map(async (thing, i) => {
				for (let turn = 0; turn < i; turn++)
					await new Promise((resolve) =>
						round % 2 === 0 ? setImmediate(resolve) : queueMicrotask(() => resolve(null)),
					);
				try {
					const ref = await w.host.get(Board.contract, { workspace: pi, thing }, context);
					await ref.doWrite!(context);
					ref.release();
				} catch (error) {
					errors.push(`${round}/${i}: ${String(error)}`);
				}
			});
			await Promise.all(calls);
			await reloaded;
		}
		assert.deepEqual(errors, [], "a call on an object made during a reload is counted and answers");
	});

	it("counts an older holder's replacement from its entry until it settles, as one call of its object", async () => {
		const thing = await store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		const old = await w.host.get(Board.contract, { workspace: pi, thing }, context);
		const between = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const names: WeakRef<object>[] = [];
		const BoardV2 = Board.evolve((e) => e.removeMethod("doLook").changeTick("look", { gives: ["doRead"] }));
		const v2 = defineFacet((host) =>
			thingServer(host, BoardV2, {
				implement: () => ({
					title: constant(""),
					notes: () => constant({ text: "" }),
					doRead: async () => "v2",
					doWrite: async () => null,
					doDraw: async () => null,
					doModerate: async () => null,
					doBash: async () => null,
				}),
				accepts: {
					1: {
						methods: {
							// Two current calls with a wait between them: a write after the wait is the replacement's too.
							doLook: {
								call: async (_args, ctx, current) => {
									names.push(new WeakRef(current.name));
									await current.doRead!(ctx);
									between.resolve();
									await go.promise;
									await current.doRead!(ctx);
									return null;
								},
							},
						},
					},
				},
			}),
		);
		await w.reload(BOARD_PATH, context, v2);
		const [onThing] = await watching(thing);
		try {
			await until(old.state, (state) => state.kind === "live", within("the old holder bound to version 2", context));
			const call = old.doLook!(context);
			await between.promise;
			assert.equal(onThing!.mark().running, 1, "a replacement is counted from its entry until it settles");
			go.resolve();
			await call;
			assert.equal(onThing!.mark().running, 0);
		} finally {
			go.resolve();
			onThing!.release();
			old.release();
		}
		// The object's entry in the kind's table of objects (keyed by its `name`) goes with the object.
		await w.reload(BOARD_PATH, context);
		assert.ok(await collected(names));
	});

	it("counts a method with arguments, passing them and its answer through", async () => {
		const Tally = testNames.thing("tally", {
			version: 1,
			methods: { add: method(obj({ by: int() }), int()) },
			ticks: { use: { label: label("use"), gives: ["add"] } },
		});
		let total = 0;
		const tally = defineFacet((host) =>
			thingServer(host, Tally, {
				implement: () => ({
					add: async ({ by }) => {
						total += by;
						return total;
					},
				}),
			}),
		);
		const t = await world(context, [{ name: "test-tally", facet: tally }]);
		try {
			const things = await t.host.get(ThingsStore, {}, context);
			const at = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const thing = await things.make({ kind: Tally.name, name: "t", workspace: at, input: {}, by: BY }, context);
			const watch = (await t.host.registry(ThingCalls, context)).value.watch(thing);
			const ref = await t.host.get(Tally.contract, { workspace: at, thing }, context);
			assert.equal(await ref.add!({ by: 2 }, context), 2);
			assert.equal(await ref.add!({ by: 3 }, context), 5);
			assert.deepEqual(watch.mark(), { running: 0, starts: 2 });
			watch.release();
			ref.release();
		} finally {
			await t.close(context);
		}
	});

	it("leaves a method's value that is no function to Chord's check: the object fails, as without counting", async () => {
		const Odd = testNames.thing("odd", {
			version: 1,
			methods: { write: method() },
			ticks: { use: { label: label("use"), gives: ["write"] } },
		});
		// A plugin in plain JavaScript, past the types.
		const odd = defineFacet((host) => thingServer(host, Odd, { implement: () => ({ write: null as never }) }));
		const t = await world(context, [{ name: "test-odd", facet: odd }]);
		try {
			const things = await t.host.get(ThingsStore, {}, context);
			const at = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const thing = await things.make({ kind: Odd.name, name: "o", workspace: at, input: {}, by: BY }, context);
			await assert.rejects(
				t.host.get(Odd.contract, { workspace: at, thing }, context),
				"a method that is no function fails the object",
			);
		} finally {
			await t.close(context);
		}
	});
});

describe("the make path", () => {
	it("checks the input against the registered kind's schema before `making` (a trust boundary)", async () => {
		await assert.rejects(
			store.make({ kind: Diary.name, name: "d", workspace: pi, input: { title: "" }, by: BY }, context),
			/input of test.diary/,
		);
		await assert.rejects(
			store.make({ kind: Diary.name, name: "d", workspace: pi, input: { title: "t", extra: 1 }, by: BY }, context),
			/input of test.diary/,
		);
		assert.deepEqual(HOOKS, []);
	});

	it("makes nothing when `making` throws; a commit refused after `making` runs `deleted` for its id", async () => {
		FAIL.making = true;
		await assert.rejects(
			store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context),
			/could not be made/,
		);
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Board.name),
			[],
		);
		// Its `deleted` runs after the refusal, in its job.
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
		FAIL.making = false;
		HOOKS.length = 0;
		await assert.rejects(
			store.make({ kind: Board.name, name: "b", workspace: ids.workspace("nowhere"), input: {}, by: BY }, context),
			/no workspace/,
		);
		const thing = HOOKS[0]!.slice("making ".length);
		await eventually(
			() => HOOKS,
			(hooks) => hooks.join() === [`making ${thing}`, `deleted ${thing}`].join(),
		);
		await eventually(
			() => w.runs("pi.things.retire"),
			(count) => count === 0,
		);
	});

	it("`makeThing` makes a thing of a kind, typed by its input, and `makeWorkspace` a workspace, by server code", async () => {
		const things = await w.host.get(Things, {}, context);
		const { thing } = await makeThing(
			things,
			Diary,
			{ workspace: pi, name: "Journal", input: { title: "first" }, by: BY },
			context,
		);
		assert.deepEqual(HOOKS, [`making ${thing} first`]);
		const made = await makeWorkspace(things, TestArea, { workspace: pi, name: "Team", input: {}, by: BY }, context);
		const [line] = (await store.workspaces.one.page({ workspace: made.workspace }, 1, context)).items;
		assert.deepEqual([line?.kind, line?.parent, line?.path], [TestArea.name, pi, [pi, made.workspace]]);
		// A workspace is no thing: it has its line, no row of `pi.things.things`.
		assert.deepEqual((await store.things.one.page({ thing: ids.thing(made.workspace) }, 1, context)).items, []);
		const leaf = await makeWorkspace(
			things,
			TestLeaf,
			{ workspace: made.workspace, name: "s1", input: {}, by: BY },
			context,
		);
		await assert.rejects(
			makeWorkspace(things, TestArea, { workspace: leaf.workspace, name: "x", input: {}, by: BY }, context),
			/holds no workspaces/,
		);
		// A thing kind is no workspace kind, and the other way round: each make looks in its own registry.
		await assert.rejects(
			things.makeWorkspace({ kind: Diary.name, workspace: pi, name: "x", input: {}, by: BY }, context),
			/no workspace kind/,
		);
		await assert.rejects(
			things.make({ kind: TestArea.name, workspace: pi, name: "x", input: {}, by: BY }, context),
			/no kind/,
		);
		things.release();
	});

	it("`makeThing` and `makeWorkspace` type the input by the kind (Astra)", () => {
		// Type tests only: never called.
		const typed = (things: Reference<typeof Things>) => {
			const by = BY;
			// @ts-expect-error the document's Markdown must be a string, also for trusted plugins
			makeThing(things, DocumentKind, { workspace: pi, name: "Shopping", by, input: { markdown: 42 } }, context);
			// @ts-expect-error an input field the kind lacks
			makeThing(things, DocumentKind, { workspace: pi, name: "Shopping", by, input: { title: "x" } }, context);
			makeThing(things, DocumentKind, { workspace: pi, name: "Shopping", by, input: { markdown: "milk" } }, context);
			const Project = testNames.workspace("project", {
				leaf: false,
				make: { atLeast: "editor", for: "people" },
				input: obj({ title: str() }),
			});
			makeWorkspace(things, Project, { workspace: pi, name: "P", by, input: { title: "t" } }, context);
			// @ts-expect-error the workspace kind's input
			makeWorkspace(things, Project, { workspace: pi, name: "P", by, input: {} }, context);
			// @ts-expect-error a workspace kind is made with `makeWorkspace`
			makeThing(things, Project, { workspace: pi, name: "P", by, input: { title: "t" } }, context);
		};
		// Never called: the types are the test.
		void typed;
	});

	it("answers a caller's answer now through `Things.answerOf`, and persons' names through `People`", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
			context,
		);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const things = await w.host.get(Things, {}, context);
		assert.deepEqual(
			await things.answerOf(
				{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "person", person: ada }) },
				context,
			),
			{
				kind: Board.name,
				version: 1,
				ticks: ["draw", "look", "read", "write"],
				depth: 0,
				name: "Plan",
				implements: "",
			},
		);
		assert.equal(
			await things.answerOf(
				{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "person", person: ids.person("nobody") }) },
				context,
			),
			null,
		);
		things.release();
		const people = await w.host.get(People, {}, context);
		assert.deepEqual((await people.persons.ofIds.page({ persons: [ada] }, 10, context)).items, [
			{ person: ada, name: "Ada" },
		]);
		people.release();
	});
});

describe("`Things` for server code", () => {
	it("deletes a thing wherever it lives, safe to repeat; renames and names it; a gone one has no name", async () => {
		const things = await w.host.get(Things, {}, context);
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		await store.move({ workspace: team, from: pi, thing }, context);
		await things.rename({ thing, name: "Roadmap" }, context);
		assert.equal(await things.nameOf({ thing }, context), "Roadmap", "renamed where it lives");
		await things.remove({ thing }, context);
		assert.deepEqual((await store.places.one.page({ thing }, 1, context)).items, [], "deleted where it lived");
		assert.equal(await things.nameOf({ thing }, context), null, "a gone thing has no name");
		await things.remove({ thing }, context);
		await things.rename({ thing, name: "Gone" }, context);
		things.release();
	});

	it("names the machine's owner", async () => {
		const things = await w.host.get(Things, {}, context);
		assert.equal(await things.owner({}, context), (await store.machineOwner({}, context)).person);
		things.release();
	});
});

describe("a workspace kind's `making`", () => {
	it("gets the new workspace as `workspace`, its parent as `parent` and the make's name as `name` (target §8)", async (t) => {
		const made: WorkspaceMaking<unknown>[] = [];
		const Proj = testNames.workspace("proj", {
			leaf: false,
			make: { atLeast: "editor", for: "people" },
			input: obj({}),
		});
		const facet = defineFacet((host) => workspaceServer(host, Proj, { making: async (one) => void made.push(one) }));
		const at = await world(context, [{ name: "test-proj", facet }]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const id = await things.makeWorkspace(
			{ kind: Proj.name, workspace: root, name: "P", input: {}, by: BY },
			context,
		);
		assert.deepEqual(
			made.map(({ thing, workspace, parent, name }) => [thing, workspace, parent, name]),
			[[id, id, root, "P"]],
		);
	});
});

describe("a kind implementing an interface", () => {
	/** A world with the device interface's owner and both device kinds; a remote and a local device made in Pi. */
	async function devices() {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const box = await store.make(
			{ kind: Remote.name, name: "box", workspace: pi, input: { address: { host: "box" } }, by: BY },
			context,
		);
		return { box };
	}

	it("is served as its own kind, its data in its own store; its answer names its interface, from the registry", async () => {
		const { box } = await devices();
		const used = await w.host.root(async (ctx) => {
			const remote = await ctx.get(Remote.contract, { workspace: pi, thing: box });
			return [await remote.doUse!(ctx), await until(remote.address!, (address) => address !== "", ctx)];
		}, context);
		assert.deepEqual(used, [`remote box ${box}`, "box"]);
		const answer = await store.answerOf(
			{ workspace: pi, thing: box, callerKey: callerKeyOf({ kind: "server" }) },
			context,
		);
		assert.deepEqual([answer?.kind, answer?.implements], [Remote.name, Device.name]);
	});

	it("gives a Work-only agent the interface's plain members and no member its own Edit gives", async () => {
		const { box } = await devices();
		await store.setRole(
			{ workspace: pi, party: { kind: "agent", session: ids.session("s1") }, role: "editor", source: BY, by: BY },
			context,
		);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Remote.contract, { workspace: pi, thing: box });
				assert.deepEqual([ref.address, ref.setAddress, ref.doUse], [undefined, undefined, undefined]);
				assert.equal(ref.status.value, "ready");
				assert.ok(ref.granted.has("work"));
			},
			context,
			{ principal: { kind: "worker", session: ids.session("s1") } },
		);
	});
});
