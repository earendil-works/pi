// The one admission and what it derives from (`admitThing`, `Gives`, the store's handle in `AccessHandles`; target §4,
// decision 172): a thing held by a person or an agent has exactly what its ticks give, Chord's closure included
// (Moderate's `notes`); a changed grant rebuilds that caller's object once and its reference rebinds on the same hold,
// nobody else's; a denial carries its message; the server is granted every tick while the thing exists, and denied once
// it is gone; a thing of another kind is denied; `name` is on every reference, and a rename re-admits each holder once,
// a call running on it rejected `unavailable` (pinned, ERNDL-1182); holding 40 things in one workspace attaches once
// and runs no live query; the index's reads and computations are counted; a kind's plugin reloaded at a next version
// reads its rows through `tickMapping` and admits the new contract; reloads of the things plugin and of a kind's plugin
// while things are held lose nothing; the caches and handles let go of what they were keyed by. A family's thing
// (`admitFamilyThing`) is admitted with its family member installed or not: a member uninstalled or reinstalled
// re-admits each holder of its things once and nobody else, a reload of its code nobody (the next call runs the new
// code), and a `defineThing` kind's holders never; its decisions go with their answers.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	isChordError,
	local,
	memoryLinkPair,
	method,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { collected, eventually, within } from "../../../test/until.ts";
import { type AccessHandle, AccessHandles, Gives, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { defineThing } from "../kind.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { DEVICE_BUILDS, DEVICES, Device, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { BOARD, BOARD_PLUGIN, Board, BUILDS, boardFacet, GATE } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

/** A person principal. */
async function person(name: string): Promise<Extract<P4Principal, { kind: "person" }>> {
	return { kind: "person", id: await store.createPerson({ name, madeBy: BY }, context), name };
}

/** Puts `party` into `workspace`. */
const put = (workspace: string, party: Party) => store.putParty({ workspace, party, source: BY }, context);

/** Gives `party` `ticks` on `thing` in `workspace`, one row each (source: the test). */
const grant = (workspace: string, thing: string, party: Party, ticks: string[], source: Source = BY) =>
	store.setTicks({ source, ticks: ticks.map((tick) => ({ workspace, thing, party, tick, gives: true })) }, context);

/** A board made in `workspace` by a plugin: the kind's default ticks only (everyone and the agents: read). */
const board = (workspace: string, name = "b") =>
	store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);

/** A plain workspace under `parent`. */
const plain = (parent: string, name: string) =>
	store.make(
		{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by: BY },
		context,
	);

/** Runs `fn` as `principal`. */
function as<T>(principal: P4Principal, fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return w.host.root(fn, context, { principal });
}

/** The test kind's method each of its ticks gives. */
const METHODS = {
	read: "doRead",
	write: "doWrite",
	draw: "doDraw",
	moderate: "doModerate",
	bash: "doBash",
	look: "doLook",
} as const;

/** The ticks whose methods a reference has now. */
const members = (ref: Reference<typeof Board.contract>) =>
	(Object.keys(METHODS) as (keyof typeof METHODS)[]).filter((tick) => ref[METHODS[tick]] !== undefined);

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	BUILDS.length = 0;
	GATE.wait = undefined;
});

afterEach(() => w.close(context));

describe("a thing held by a person or an agent", () => {
	it("has exactly what its ticks give; a grant changed rebuilds only that caller's object, on the same hold", async () => {
		const [ada, kim] = [await person("Ada"), await person("Kim")];
		await put(pi, { kind: "person", person: ada.id });
		await put(pi, { kind: "person", person: kim.id });
		await put(pi, { kind: "agent", session: "s1" });
		const thing = await board(pi);
		await as(ada, async (ctx) => {
			const mine = await ctx.get(Board.contract, { workspace: pi, thing });
			assert.deepEqual(members(mine), ["read"]);
			assert.equal(await mine.doRead!(ctx), "person");
			await as(kim, async (kctx) => {
				const hers = await kctx.get(Board.contract, { workspace: pi, thing });
				await as({ kind: "worker", session: "s1" }, async (actx) => {
					const agent = await actx.get(Board.contract, { workspace: pi, thing });
					assert.equal(await agent.doRead!(actx), "agent");
					assert.deepEqual(BUILDS.toSorted(), [ada.id, kim.id, "s1"].toSorted());
					await grant(pi, thing, { kind: "person", person: ada.id }, ["draw", "moderate"]);
					await until(mine.state, () => mine.doDraw !== undefined, within("Ada's rebind", context));
					// Her own grant adds to everyone's Read (item 106); Moderate gives `notes` through Chord's closure.
					assert.deepEqual(members(mine), ["read", "draw", "moderate"]);
					assert.ok(mine.notes !== undefined && mine.granted.has("notes"));
					assert.deepEqual(members(hers), ["read"]);
					assert.deepEqual(members(agent), ["read"]);
					// Ada's object was built again, once; Kim's and the agent's not.
					assert.deepEqual(BUILDS.filter((id) => id === ada.id).length, 2);
					assert.deepEqual(BUILDS.length, 4);
					assert.equal(agent.doBash, undefined);
				});
			});
		});
	});

	it("is denied with its message where nothing is given, and admitted again live", async () => {
		const ada = await person("Ada");
		const thing = await board(pi);
		await as(ada, async (ctx) => {
			await assert.rejects(
				ctx.get(Board.contract, { workspace: pi, thing }, { readyTimeout: 200 }),
				(error: Error & { details?: { message?: { namespace: string; key: string } } }) => {
					assert.deepEqual(error.details?.message, { namespace: "things", key: "notGiven", params: [] });
					return true;
				},
			);
		});
		await put(pi, { kind: "person", person: ada.id });
		await as(ada, async (ctx) =>
			assert.deepEqual(members(await ctx.get(Board.contract, { workspace: pi, thing })), ["read"]),
		);
	});

	it("held over a link from a host of its own (as a worker's and a page's): its members, and a change live", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi);
		const [toServer, fromClient] = memoryLinkPair();
		const client = createHost<P4Principal>({ onError: (error) => assert.fail(`client error ${error.kind}`) });
		w.host.accept(fromClient, { principal: ada }, context);
		client.connect(toServer, { principal: { kind: "server" } }, context);
		await client.load([], context);
		try {
			const ref = client.hold(Board.contract, { workspace: pi, thing }, context);
			await until(ref.state, (state) => state.kind === "live", within("held over the link", context));
			assert.deepEqual(members(ref), ["read"]);
			await grant(pi, thing, { kind: "person", person: ada.id }, ["draw"]);
			await until(ref.state, () => ref.doDraw !== undefined, within("the rebind over the link", context));
			assert.deepEqual(members(ref), ["read", "draw"]);
			assert.equal(await ref.doRead!(context), "person");
			ref.release();
		} finally {
			await client.close(context);
		}
	});

	it("a thing of another kind is denied, whatever its ticks are named (an id held under the wrong contract)", async () => {
		const label = (key: string) => ({ namespace: "test", key, params: [] });
		const Other = defineThing("test.other", {
			version: 1,
			methods: { doDraw: method() },
			ticks: { draw: { label: label("draw"), gives: ["doDraw"] } },
			defaultTicks: { everyone: ["draw"] },
		});
		await w.close(context);
		w = await world(context, [
			{
				name: "p4-test-other",
				facet: defineFacet((host) => thingServer(host, Other, { implement: () => ({ doDraw: async () => null }) })),
			},
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const other = await store.make({ kind: Other.name, name: "o", workspace: pi, input: {}, by: BY }, context);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		assert.deepEqual(gives.answers.value[other], {
			kind: Other.name,
			version: 1,
			ticks: ["draw"],
			depth: 0,
			name: "o",
			familyMember: Other.name,
			memberVersion: 1,
			memberFingerprint: Other.contract.fingerprint,
		});
		gives.release();
		await as(ada, async (ctx) => {
			assert.ok((await ctx.get(Other.contract, { workspace: pi, thing: other })).doDraw !== undefined);
			await assert.rejects(
				ctx.get(Board.contract, { workspace: pi, thing: other }, { readyTimeout: 500 }),
				/nothing given here/,
			);
		});
	});

	it("grants the server every tick while the thing exists, and denies it once the thing is gone", async () => {
		const thing = await board(pi, "Sketch");
		const ref = await w.host.get(Board.contract, { workspace: pi, thing }, context);
		assert.deepEqual(members(ref), ["read", "write", "draw", "moderate", "bash", "look"]);
		assert.equal(await ref.doRead!(context), "server");
		assert.equal(ref.name.value, "Sketch");
		await store.unlink({ workspace: pi, thing }, context);
		await until(
			ref.state,
			(state) => state.kind === "failed" && state.cause.kind === "denied",
			within("denied once gone", context),
		);
		ref.release();
	});
});

describe("a thing's name", () => {
	it("is on every reference from the answer; a rename re-admits each holder once and nobody else", async () => {
		const [ada, kim] = [await person("Ada"), await person("Kim")];
		await put(pi, { kind: "person", person: ada.id });
		await put(pi, { kind: "person", person: kim.id });
		const [thing, other] = [await board(pi, "Plan"), await board(pi, "Log")];
		await as(ada, async (ctx) => {
			const mine = await ctx.get(Board.contract, { workspace: pi, thing });
			const log = await ctx.get(Board.contract, { workspace: pi, thing: other });
			await as(kim, async (kctx) => {
				const hers = await kctx.get(Board.contract, { workspace: pi, thing });
				assert.deepEqual([mine.name.value, hers.name.value, log.name.value], ["Plan", "Plan", "Log"]);
				const builds = BUILDS.length;
				await store.rename({ thing, name: "Plan B" }, context);
				await until(mine.name, (name) => name === "Plan B", within("Ada's new name", ctx));
				await until(hers.name, (name) => name === "Plan B", within("Kim's new name", kctx));
				// Each holder of the renamed thing built once more; the other thing's holder not.
				assert.equal(BUILDS.length - builds, 2);
				assert.equal(log.name.value, "Log");
			});
		});
	});

	it("a rename while a call runs rejects the call `unavailable` (today's behaviour)", async () => {
		// Pinned as Chord behaves today: a new decision seals the attempt, and calls running on it are rejected
		// `unavailable` (design §6); ERNDL-1182 (a regrant lets calls under way finish) would let it finish.
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi, "Plan");
		await grant(pi, thing, { kind: "person", person: ada.id }, ["write"]);
		const held = Promise.withResolvers<void>();
		GATE.wait = held.promise;
		try {
			await as(ada, async (ctx) => {
				const ref = await ctx.get(Board.contract, { workspace: pi, thing });
				const call = ref.doWrite!(ctx);
				await store.rename({ thing, name: "Plan B" }, context);
				await assert.rejects(call, (error: unknown) => isChordError(error) && error.code === "unavailable");
				// The old attempt's call still runs on the server until it answers; then the next attempt binds.
				held.resolve();
				await until(ref.name, (name) => name === "Plan B", within("the new name", ctx));
			});
		} finally {
			held.resolve();
		}
	});
});

describe("counted work", () => {
	it("40 things held in one workspace by one caller: one attach, no live query", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const things: string[] = [];
		for (let i = 0; i < 40; i++) things.push(await board(pi));
		const [attaches, runs] = [w.count("things.access.attaches"), w.count("chord.query.runs")];
		await as(ada, async (ctx) => {
			for (const thing of things) await ctx.get(Board.contract, { workspace: pi, thing });
		});
		assert.equal(w.count("things.access.attaches") - attaches, 1);
		assert.equal(w.count("chord.query.runs") - runs, 0);
	});

	it("a first question at depth 5 with a person costs 27 reads, a second none; results are computed once", async () => {
		let at = pi;
		for (let i = 0; i < 4; i++) at = await plain(at, `w${i}`);
		const ada = await person("Ada");
		// The store's next object starts with nothing loaded.
		await w.reload("@earendil-works/p4-things", context);
		const reads = w.count("things.access.reads");
		const computes = w.count("things.access.computes");
		const gives = await w.host.get(Gives, { workspace: at, caller: `person:${ada.id}` }, context);
		assert.equal(w.count("things.access.reads") - reads, 27);
		assert.equal(w.count("things.access.computes") - computes, 5);
		const again = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		assert.equal(w.count("things.access.reads") - reads, 27);
		assert.equal(w.count("things.access.computes") - computes, 5);
		gives.release();
		again.release();
	});

	it("a change reads again only what it touched, and recomputes at and below it", async () => {
		const team = await plain(pi, "team");
		const other = await plain(pi, "other");
		const ada = await person("Ada");
		const held = [team, other, pi].map((workspace) =>
			w.host.hold(Gives, { workspace, caller: `person:${ada.id}` }, context),
		);
		for (const ref of held) await until(ref.state, (state) => state.kind === "live", within("live", context));
		const [reads, computes] = [w.count("things.access.reads"), w.count("things.access.computes")];
		await put(team, { kind: "person", person: ada.id });
		assert.equal(w.count("things.access.reads") - reads, 5);
		assert.equal(w.count("things.access.computes") - computes, 1);
		for (const ref of held) ref.release();
	});
});

describe("the kinds registry", () => {
	it("a kind's plugin removed: its ticks count for nothing; back again, they count", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		await w.reload(
			BOARD_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await until(gives.answers, (answers) => answers[thing] === undefined, within("the removal", context));
		await w.reload(BOARD_PLUGIN, context, BOARD.facet);
		await until(gives.answers, (answers) => answers[thing]?.ticks.length === 1, within("the return", context));
		gives.release();
	});

	it("a kind's plugin at its next version: its rows read through `tickMapping`, the new contract admitted", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi);
		await grant(pi, thing, { kind: "person", person: ada.id }, ["draw"]);
		const BoardV2 = Board.evolve((e) => e.renameTick("draw", "sketch"));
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
					doLook: async () => null,
				}),
			}),
		);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		await w.reload(BOARD_PLUGIN, context, v2);
		await until(gives.answers, (answers) => answers[thing]?.version === 2, within("version 2", context));
		assert.deepEqual(gives.answers.value[thing]?.ticks, ["read", "sketch"]);
		await as(ada, async (ctx) => {
			const ref = await ctx.get(BoardV2.contract, { workspace: pi, thing });
			assert.ok(ref.granted.has("sketch") && ref.doDraw !== undefined);
		});
		gives.release();
		await w.reload(BOARD_PLUGIN, context, boardFacet);
	});
});

describe("reloads while things are held", () => {
	it("the things plugin and the kind's plugin reload under a held thing: no error, the same members, changes still reach it", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi);
		await as(ada, async (ctx) => {
			const ref = await ctx.get(Board.contract, { workspace: pi, thing });
			const states: string[] = [];
			const watching = await ref.state.watch(context);
			watching.start(async (call) => void (call.kind === "value" && states.push(call.value.kind)));
			await w.reload("@earendil-works/p4-things", context);
			await w.reload(BOARD_PLUGIN, context);
			await until(ref.state, (state) => state.kind === "live", within("live again", context));
			assert.deepEqual(members(ref), ["read"]);
			const again = await w.host.get(ThingsStore, {}, context);
			await again.setTicks(
				{
					source: { kind: "plugin", plugin: BOARD_PLUGIN },
					ticks: [
						{ workspace: pi, thing, party: { kind: "everyone" }, tick: "read" },
						{ workspace: pi, thing, party: { kind: "everyone" }, tick: "write", gives: true },
					],
				},
				context,
			);
			await until(ref.state, () => ref.doWrite !== undefined, within("the change after the reloads", context));
			assert.deepEqual(members(ref), ["write"]);
			assert.ok(!states.includes("failed"), `states: ${states.join(", ")}`);
			await watching.stop();
		});
		assert.deepEqual(w.errors, []);
	});
});

/** The handles the test's object saw in `AccessHandles`, weakly. */
const seen: WeakRef<AccessHandle>[] = [];

/** A test object that records every handle `AccessHandles` composes to. */
const Watcher = local("test.handles", { version: 1, params: {}, members: {} });

describe("caches and handles", () => {
	it("a released Gives keeps no watcher: its last answers are collected", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		await board(pi);
		const ref = await (async () => {
			const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
			const answers = new WeakRef(gives.answers.value);
			gives.release();
			return answers;
		})();
		assert.ok(await collected([ref]));
	});

	it("one decision per answer: other things' changes hand Chord the same decision, read no more", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi, "Plan");
		/** Chord's full-value walks while three boards are made in Pi (each commit tells Pi's views new answers). */
		const walksOfThreeBoards = async (prefix: string) => {
			const before = w.count("chord.data.walks");
			for (const name of ["a", "b", "c"]) await board(pi, `${prefix}${name}`);
			return w.count("chord.data.walks") - before;
		};
		const unheld = await walksOfThreeBoards("x");
		await as(ada, async (ctx) => {
			const held = await ctx.get(Board.contract, { workspace: pi, thing });
			assert.equal(held.name.value, "Plan");
			// Ada's answer for Plan stays the same object through the makes, so its decision does: no walk beyond the
			// makes'.
			assert.equal(await walksOfThreeBoards("y"), unheld);
		});
	});

	it("an admission's decision goes with its answer", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const thing = await board(pi);
		const gone = await as(ada, async (ctx) => {
			const held = await ctx.get(Board.contract, { workspace: pi, thing });
			const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
			const answer = new WeakRef(gives.answers.value[thing]!);
			gives.release();
			// A new answer replaces it: the old one, and its decision, are no one's any more.
			await grant(pi, thing, { kind: "person", person: ada.id }, ["draw"]);
			await until(held.state, () => held.doDraw !== undefined, within("the rebind", context));
			return answer;
		});
		assert.ok(await collected([gone]));
	});

	it("after a reload of the things plugin the handle is the new store object's; the old index is collected", async () => {
		const handles = defineFacet((host) =>
			host.serve(Watcher, (_params, self) => {
				self.on(self.registry(AccessHandles), (call) => {
					if (call.value !== undefined) seen.push(new WeakRef(call.value));
				});
				return {};
			}),
		);
		await w.close(context);
		w = await world(context, [{ name: "test-handles", facet: handles }]);
		store = await w.host.get(ThingsStore, {}, context);
		const watcher = await w.host.get(Watcher, {}, context);
		await until(store.state, (state) => state.kind === "live", within("the store live", context));
		// `seen` is the test's own record: no watchable shows it.
		const openAfter = (after: number) => () => seen.length > after && seen.at(-1)!.deref()?.open === true;
		await eventually(openAfter(0), (open) => open);
		const first = seen.length;
		await w.reload("@earendil-works/p4-things", context);
		await w.host.get(ThingsStore, {}, context);
		await eventually(openAfter(first), (open) => open);
		assert.ok(seen.at(-1)!.deref()?.open);
		assert.ok(await collected(seen.slice(0, first)));
		watcher.release();
	});
});

describe("a family's thing", () => {
	/** A world with the device family, both members installed; Ada in Pi; a remote and a local device made there. */
	async function devices() {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.id });
		const device = (familyMember: string, input: unknown) =>
			store.make({ kind: Device.name, familyMember, name: familyMember, workspace: pi, input, by: BY }, context);
		const box = await device("test.remote", { config: { host: "box" } });
		const here = await device("test.local", {});
		DEVICE_BUILDS.length = 0;
		return { ada, box, here };
	}

	it("re-admits each holder of an uninstalled member's things once, without its part; a reinstall once more, with it", async () => {
		const { ada, box, here } = await devices();
		await as(ada, async (ctx) => {
			const remote = await ctx.get(Device.contract, { workspace: pi, thing: box });
			const local = await ctx.get(Device.contract, { workspace: pi, thing: here });
			assert.equal(await remote.doUse!(ctx), `remote box ${box}`);
			assert.deepEqual(DEVICE_BUILDS.sort(), [`${box} bound`, `${here} bound`].sort());
			DEVICE_BUILDS.length = 0;
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await until(remote.status, (status) => status === "unavailable", within("the uninstall", ctx));
			assert.deepEqual(DEVICE_BUILDS, [`${box} none`]);
			await w.reload(REMOTE.name, context, REMOTE.facet);
			await until(remote.status, (status) => status === "ready", within("the reinstall", ctx));
			assert.deepEqual(DEVICE_BUILDS, [`${box} none`, `${box} bound`]);
			assert.equal(await remote.doUse!(ctx), `remote box ${box}`);
			assert.equal(local.status.value, "ready");
		});
	});

	it("re-admits nobody on a reload of the member's code: the next call runs the new code", async () => {
		const { ada, box } = await devices();
		await as(ada, async (ctx) => {
			const remote = await ctx.get(Device.contract, { workspace: pi, thing: box });
			assert.equal(await remote.doUse!(ctx), `remote box ${box}`);
			DEVICE_BUILDS.length = 0;
			const next = defineFacet((_host, self) =>
				thingFamilyMemberServer(self, Remote, {
					connect: async (config, thing) => `next ${config.host} ${thing}`,
					describe: async () => "next",
				}),
			);
			await w.reload(REMOTE.name, context, next);
			await eventually(
				() => remote.doUse!(ctx),
				(answer) => answer === `next box ${box}`,
			);
			assert.deepEqual(DEVICE_BUILDS, []);
		});
	});

	it("leaves a `defineThing` kind's holders be when a family member is installed or removed", async () => {
		const { ada } = await devices();
		const plan = await board(pi, "Plan");
		await as(ada, async (ctx) => {
			await ctx.get(Board.contract, { workspace: pi, thing: plan });
			BUILDS.length = 0;
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await w.reload(REMOTE.name, context, REMOTE.facet);
			assert.deepEqual(BUILDS, []);
		});
	});

	it("lets a decision go with its answer", async () => {
		const { ada, box } = await devices();
		const gone = await as(ada, async (ctx) => {
			const held = await ctx.get(Device.contract, { workspace: pi, thing: box });
			const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
			const answer = new WeakRef(gives.answers.value[box]!);
			gives.release();
			// A new answer replaces it (Edit given): the old one, and both its decisions, are no one's any more.
			await grant(pi, box, { kind: "person", person: ada.id }, ["edit"]);
			await until(held.state, () => held.setConfig !== undefined, within("the rebind", context));
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await until(held.status, (status) => status === "unavailable", within("the uninstall", ctx));
			return answer;
		});
		assert.ok(await collected([gone]));
	});
});
