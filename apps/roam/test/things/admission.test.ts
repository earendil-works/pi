// The one admission and what it derives from (`admitThing`, `Gives`, the store's handle in `AccessHandles`; target §4,
// decision 172): a thing held by a person or an agent has exactly what their role's ticks give, Chord's closure included
// (Moderate's `notes`); a changed role rebuilds that caller's object once and its reference rebinds on the same hold,
// nobody else's; a denial carries its message; the server is granted every tick while the thing exists, and denied once
// it is gone; a thing of another kind is denied; `name` is on every reference, read live (never admitted): a rename
// re-admits nobody, keeps each holder's object and its list rows, and a call running on it answers; holding 40 things in one workspace attaches once
// and runs no live query; a role row asks only its party's views, recomputing nothing available; a kind's plugin
// reloaded at a next version keeps a renamed tick's reach and admits the new contract; a kind's plugin removed leaves
// its things answered by its recorded ticks at version 0; reloads of the things plugin and of a kind's plugin while
// things are held lose nothing; the caches and handles let go of what they were keyed by. A kind implementing an interface is admitted with
// the interface's members by the interface's ticks and its own by its own; one implementing kind's plugin uninstalled
// ends its holders' objects only, a reinstall admits them again, and other kinds' holders are never rebuilt.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	callerKeyOf,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	memoryLinkPair,
	method,
	type Party,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	type Source,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingCalls } from "../../src/things/calls.ts";
import { type AccessHandle, AccessHandles, ThingsStore } from "../../src/things/contract.server.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { collected, eventually } from "../until.ts";
import { DEVICE_BUILDS, DEVICES, Local, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { BOARD, BOARD_PATH, BOARD_PLUGIN, Board, BUILDS, boardFacet, GATE, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

/** A person principal. */
async function person(name: string): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	return { kind: "person", person: await store.createPerson({ name, madeBy: BY }, context), name };
}

/** Gives `party` a Viewer row in `workspace`: Read (and a person's Look) on a board there. */
const put = (workspace: WorkspaceId, party: Party) =>
	store.setRole({ workspace, party, role: "viewer", source: BY, by: BY }, context);

/** Gives `party` a row of `role` on `thing` in `workspace` (source: the test). */
const grant = (workspace: WorkspaceId, thing: ThingId, party: Party, role: Role, source: Source = BY) =>
	store.setRole({ workspace, thing, party, role, source, by: source }, context);

/** A board made in `workspace` by a plugin: no maker's row (Read at Viewer, Write Participant, Draw Editor, ...). */
const board = (workspace: WorkspaceId, name = "b") =>
	store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);

/** A workspace under `parent`. */
const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** Runs `fn` as `principal`. */
function as<T>(principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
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
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	BUILDS.length = 0;
	GATE.wait = undefined;
});

afterEach(() => w.close(context));

describe("a thing held by a person or an agent", () => {
	it("has exactly what its ticks give; a grant changed rebuilds only that caller's object, on the same hold", async () => {
		const [ada, kim] = [await person("Ada"), await person("Kim")];
		await put(pi, { kind: "person", person: ada.person });
		await put(pi, { kind: "person", person: kim.person });
		await put(pi, { kind: "agent", session: ids.session("s1") });
		const thing = await board(pi);
		await as(ada, async (ctx) => {
			const mine = await ctx.get(Board.contract, { workspace: pi, thing });
			assert.deepEqual(members(mine), ["read", "look"]);
			assert.equal(await mine.doRead!(ctx), "person");
			await as(kim, async (kctx) => {
				const hers = await kctx.get(Board.contract, { workspace: pi, thing });
				await as({ kind: "worker", session: ids.session("s1") }, async (actx) => {
					const agent = await actx.get(Board.contract, { workspace: pi, thing });
					assert.equal(await agent.doRead!(actx), "agent");
					assert.deepEqual(BUILDS.toSorted(), [ada.person, kim.person, "s1"].toSorted());
					await grant(pi, thing, { kind: "person", person: ada.person }, "admin");
					await until(mine.state, () => mine.doDraw !== undefined, within("Ada's rebind", context));
					// Her Admin row on the thing: every people's tick; Moderate gives `notes` through Chord's closure.
					assert.deepEqual(members(mine), ["read", "write", "draw", "moderate", "look"]);
					assert.ok(mine.notes !== undefined && mine.granted.has("notes"));
					assert.deepEqual(members(hers), ["read", "look"]);
					assert.deepEqual(members(agent), ["read"]);
					// Ada's object was built again, once; Kim's and the agent's not.
					assert.deepEqual(BUILDS.filter((id) => id === ada.person).length, 2);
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
					assert.deepEqual(error.details?.message, {
						namespace: "pi.things",
						key: "notGiven",
						params: [],
					});
					return true;
				},
			);
		});
		await put(pi, { kind: "person", person: ada.person });
		await as(ada, async (ctx) =>
			assert.deepEqual(members(await ctx.get(Board.contract, { workspace: pi, thing })), ["read", "look"]),
		);
	});

	it("held over a link from a host of its own (as a worker's and a page's): its members, and a change live", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		const [toServer, fromClient] = memoryLinkPair();
		const client = createHost<PiRoamPrincipal>({ onError: (error) => assert.fail(`client error ${error.kind}`) });
		w.host.accept(fromClient, { principal: ada }, context);
		client.connect(toServer, { principal: { kind: "server" } }, context);
		await client.load([], context);
		try {
			const ref = client.hold(Board.contract, { workspace: pi, thing }, context);
			await until(ref.state, (state) => state.kind === "live", within("held over the link", context));
			assert.deepEqual(members(ref), ["read", "look"]);
			await grant(pi, thing, { kind: "person", person: ada.person }, "editor");
			await until(ref.state, () => ref.doDraw !== undefined, within("the rebind over the link", context));
			assert.deepEqual(members(ref), ["read", "write", "draw", "look"]);
			assert.equal(await ref.doRead!(context), "person");
			ref.release();
		} finally {
			await client.close(context);
		}
	});

	it("a thing of another kind is denied, whatever its ticks are named (an id held under the wrong contract)", async () => {
		const label = (key: string) => ({ namespace: "test", key, params: [] });
		const Other = testNames.thing("other", {
			version: 1,
			methods: { doDraw: method() },
			ticks: { draw: { label: label("draw"), gives: ["doDraw"], atLeast: "viewer" } },
		});
		await w.close(context);
		w = await world(context, [
			{
				name: "roam-test-other",
				facet: defineFacet((host) => thingServer(host, Other, { implement: () => ({ doDraw: async () => null }) })),
			},
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const other = await store.make({ kind: Other.name, name: "o", workspace: pi, input: {}, by: BY }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		assert.deepEqual(gives.answers.value[other], {
			kind: Other.name,
			version: 1,
			ticks: ["draw"],
			depth: 0,
			name: "o",
			implements: "",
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
		await store.remove({ workspace: pi, thing }, context);
		await until(
			ref.state,
			(state) => state.kind === "failed" && state.cause.kind === "denied",
			within("denied once gone", context),
		);
		ref.release();
	});
});

describe("calls after a thing went (target §22)", () => {
	it("a reference held across the removal starts no call: its handler never runs, for the server, a person, an agent", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		await put(pi, { kind: "agent", session: ids.session("s1") });
		const thing = await board(pi, "Sketch");
		const calls = (await w.host.registry(ThingCalls, context)).value;
		const watch = calls.watch(thing);
		try {
			const server = await w.host.get(Board.contract, { workspace: pi, thing }, context);
			const read = server.doRead!;
			await store.remove({ workspace: pi, thing }, context);
			await until(
				server.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("denied once gone", context),
			);
			const before = watch.mark().starts;
			await assert.rejects(read(context));
			for (const principal of [ada, { kind: "worker", session: ids.session("s1") } as const]) {
				await assert.rejects(as(principal, (ctx) => ctx.get(Board.contract, { workspace: pi, thing })));
			}
			assert.equal(watch.mark().starts, before);
			server.release();
		} finally {
			watch.release();
		}
	});

	it("a server reference held in a workspace that went is denied, though its thing lives on elsewhere", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(pi, "Shared");
		const held = await w.host.get(Board.contract, { workspace: team, thing }, context);
		const read = held.doRead!;
		assert.equal(await read(context), "server");
		await store.removeWorkspace({ workspace: team }, context);
		await until(
			held.state,
			(state) => state.kind === "failed" && state.cause.kind === "denied",
			within("denied once its workspace is gone", context),
		);
		await assert.rejects(read(context), "no call writes for a workspace that went");
		// The thing lives on: held where it lives, it is let in.
		const here = await w.host.get(Board.contract, { workspace: pi, thing }, context);
		assert.equal(await here.doRead!(context), "server");
		here.release();
		held.release();
	});

	it("an archive denies the server the things in it, held there or at Pi, already or anew; a restore lets them in", async () => {
		const team = await plain(pi, "Team");
		const thing = await board(team, "Archived");
		const here = await w.host.get(Board.contract, { workspace: team, thing }, context);
		const atPi = await w.host.get(Board.contract, { workspace: pi, thing }, context);
		assert.equal(await atPi.doRead!(context), "server");
		await store.setArchived({ parent: pi, workspace: team, archived: true }, context);
		for (const held of [here, atPi]) {
			await until(
				held.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("denied once archived", context),
			);
		}
		// An archived thing has no live row: `gone`, which binds server code like any block.
		await assert.rejects(w.host.get(Board.contract, { workspace: team, thing }, context), { code: "forbidden" });
		await assert.rejects(w.host.get(Board.contract, { workspace: pi, thing }, context), { code: "forbidden" });
		await store.setArchived({ parent: pi, workspace: team, archived: false }, context);
		await until(atPi.state, (state) => state.kind === "live", within("let in once restored", context));
		assert.equal(await atPi.doRead!(context), "server");
		here.release();
		atPi.release();
	});

	it("a server reference held through Pi's alias (`PI_WORKSPACE`) is let in: Pi is never removed", async () => {
		const thing = await board(pi, "Shared");
		const read = await w.host.get(Board.contract, { workspace: PI_WORKSPACE, thing }, context).then(
			async (held) => {
				const answer = await held.doRead!(context);
				held.release();
				return answer;
			},
			() => "denied",
		);
		assert.equal(read, "server", "a reference held at Pi's alias is admitted");
	});
});

describe("a thing's name", () => {
	it("is on every reference from the answer; a rename re-admits nobody: each holder's object stays", async () => {
		const [ada, kim] = [await person("Ada"), await person("Kim")];
		await put(pi, { kind: "person", person: ada.person });
		await put(pi, { kind: "person", person: kim.person });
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
				// The name is no part of the admission: nobody's object is built again.
				assert.equal(BUILDS.length - builds, 0);
				assert.equal(log.name.value, "Log");
			});
		});
	});

	it("a rename while a call runs lets the call answer", async () => {
		// A rename changes no decision (the name is read live), so the attempt the call runs on stays.
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi, "Plan");
		await grant(pi, thing, { kind: "person", person: ada.person }, "participant");
		const held = Promise.withResolvers<void>();
		GATE.wait = held.promise;
		try {
			await as(ada, async (ctx) => {
				const ref = await ctx.get(Board.contract, { workspace: pi, thing });
				const call = ref.doWrite!(ctx);
				await store.rename({ thing, name: "Plan B" }, context);
				await until(ref.name, (name) => name === "Plan B", within("the new name", ctx));
				held.resolve();
				await call;
			});
		} finally {
			held.resolve();
		}
	});
});

describe("counted work", () => {
	it("40 things held in one workspace by one caller: one attach, no live query", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const things: ThingId[] = [];
		for (let i = 0; i < 40; i++) things.push(await board(pi));
		const [attaches, runs] = [w.count(thingsPlugin.id("world-attaches")), w.count("chord.query.runs")];
		await as(ada, async (ctx) => {
			for (const thing of things) await ctx.get(Board.contract, { workspace: pi, thing });
		});
		assert.equal(w.count(thingsPlugin.id("world-attaches")) - attaches, 1);
		assert.equal(w.count("chord.query.runs") - runs, 0);
	});

	it("a first question at depth 5 reads no store query and computes each workspace once; a second computes nothing", async () => {
		let at = pi;
		for (let i = 0; i < 4; i++) at = await plain(at, `w${i}`);
		const ada = await person("Ada");
		// The store's next object starts with nothing computed.
		await w.reload("pi.things", context);
		const runs = w.count("chord.query.runs");
		const computes = w.count(thingsPlugin.id("world-computes"));
		const gives = await w.host.get(
			Gives,
			{ workspace: at, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		assert.equal(w.count("chord.query.runs") - runs, 0);
		assert.equal(w.count(thingsPlugin.id("world-computes")) - computes, 5);
		const again = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		assert.equal(w.count(thingsPlugin.id("world-computes")) - computes, 5);
		gives.release();
		again.release();
	});

	it("a role row asks only its party's views at and below its place, and recomputes nothing of what is available", async () => {
		const team = await plain(pi, "team");
		const other = await plain(pi, "other");
		const ada = await person("Ada");
		const held = [team, other, pi].map((workspace) =>
			w.host.hold(Gives, { workspace, callerKey: callerKeyOf({ kind: "person", person: ada.person }) }, context),
		);
		for (const ref of held) await until(ref.state, (state) => state.kind === "live", within("live", context));
		const [asks, computes] = [w.count(thingsPlugin.id("world-asks")), w.count(thingsPlugin.id("world-computes"))];
		await put(team, { kind: "person", person: ada.person });
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 1);
		assert.equal(w.count(thingsPlugin.id("world-computes")) - computes, 0);
		for (const ref of held) ref.release();
	});
});

describe("the kinds registry", () => {
	it("a kind's plugin removed: its things are answered by its recorded ticks at version 0; back again, at its own", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		const before = await until(gives.answers, (answers) => answers[thing] !== undefined, within("held", context));
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		const gone = await until(
			gives.answers,
			(answers) => answers[thing]?.version === 0,
			within("the removal", context),
		);
		assert.deepEqual(gone[thing]?.ticks, before[thing]?.ticks);
		assert.equal(gone[thing]?.implements, "");
		await w.reload(BOARD_PATH, context, BOARD.facet);
		await until(
			gives.answers,
			(answers) => answers[thing]?.version === Board.contract.version,
			within("the return", context),
		);
		gives.release();
	});

	it("a write's check answers a removed kind's thing by its recorded ticks too", async () => {
		const [ada, kim] = [await person("Ada"), await person("Kim")];
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		await until(gives.answers, (answers) => answers[thing]?.version === 0, within("the removal", context));
		gives.release();
		const mark = (who: string) =>
			store.setMark({ person: ids.person(who), workspace: pi, row: thing, mark: "test.none", value: true }, context);
		// Let in by the recorded Read, Ada gets the mark's own refusal; Kim, put in nowhere, the permission's.
		await assert.rejects(mark(ada.person), /no mark test\.none/);
		await assert.rejects(mark(kim.person), /is not given in/);
	});

	it("a kind's plugin at its next version: a renamed tick keeps its reach, the new contract admitted", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		await grant(pi, thing, { kind: "person", person: ada.person }, "editor");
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
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
			context,
		);
		await w.reload(BOARD_PATH, context, v2);
		await until(gives.answers, (answers) => answers[thing]?.version === 2, within("version 2", context));
		// Draw's reach (Editor) carried to its new name.
		assert.deepEqual(gives.answers.value[thing]?.ticks, ["look", "read", "sketch", "write"]);
		await as(ada, async (ctx) => {
			const ref = await ctx.get(BoardV2.contract, { workspace: pi, thing });
			assert.ok(ref.granted.has("sketch") && ref.doDraw !== undefined);
		});
		gives.release();
		await w.reload(BOARD_PATH, context, boardFacet);
	});
});

describe("reloads while things are held", () => {
	it("the things plugin and the kind's plugin reload under a held thing: no error, the same members, changes still reach it", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		await as(ada, async (ctx) => {
			const ref = await ctx.get(Board.contract, { workspace: pi, thing });
			const states: string[] = [];
			const watching = await ref.state.watch(context);
			watching.start(async (call) => void (call.kind === "value" && states.push(call.value.kind)));
			await w.reload("pi.things", context);
			await w.reload(BOARD_PATH, context);
			await until(ref.state, (state) => state.kind === "live", within("live again", context));
			assert.deepEqual(members(ref), ["read", "look"]);
			const again = await w.host.get(ThingsStore, {}, context);
			const by = { kind: "plugin", plugin: BOARD_PLUGIN } as const;
			await again.setRole(
				{ workspace: pi, party: { kind: "person", person: ada.person }, role: "participant", source: by, by },
				context,
			);
			await until(ref.state, () => ref.doWrite !== undefined, within("the change after the reloads", context));
			assert.deepEqual(members(ref), ["read", "write", "look"]);
			assert.ok(!states.includes("failed"), `states: ${states.join(", ")}`);
			await watching.stop();
		});
		assert.deepEqual(w.errors, []);
	});
});

/** The handles the test's object saw in `AccessHandles`, weakly. */
const seen: WeakRef<AccessHandle>[] = [];

/** A test object that records every handle `AccessHandles` composes to. */
const Watcher = testNames.local("handles", { version: 1, params: {}, members: {} });

describe("caches and handles", () => {
	it("a released Gives keeps no watcher: its last answers are collected", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		await board(pi);
		const ref = await (async () => {
			const gives = await w.host.get(
				Gives,
				{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
				context,
			);
			const answers = new WeakRef(gives.answers.value);
			gives.release();
			return answers;
		})();
		assert.ok(await collected([ref]));
	});

	it("an admission's decision goes with its answer", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const thing = await board(pi);
		const gone = await as(ada, async (ctx) => {
			const held = await ctx.get(Board.contract, { workspace: pi, thing });
			const gives = await w.host.get(
				Gives,
				{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
				context,
			);
			const answer = new WeakRef(gives.answers.value[thing]!);
			gives.release();
			// A new answer replaces it: the old one, and its decision, are no one's any more.
			await grant(pi, thing, { kind: "person", person: ada.person }, "editor");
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
		await w.reload("pi.things", context);
		await w.host.get(ThingsStore, {}, context);
		await eventually(openAfter(first), (open) => open);
		assert.ok(seen.at(-1)!.deref()?.open);
		assert.ok(await collected(seen.slice(0, first)));
		watcher.release();
	});
});

describe("a kind implementing an interface", () => {
	/** A world with the device interface's owner and both device kinds; Ada a Participant in Pi; a remote device there. */
	async function devices() {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const ada = await person("Ada");
		const party = { kind: "person", person: ada.person } as const;
		await store.setRole({ workspace: pi, party, role: "participant", source: BY, by: BY }, context);
		const box = await store.make(
			{ kind: Remote.name, name: "box", workspace: pi, input: { address: { host: "box" } }, by: BY },
			context,
		);
		const here = await eventually(
			() => w.rows("things").find((row) => row.kind === Local.name)?.thing as ThingId | undefined,
			(thing) => thing !== undefined,
		);
		DEVICE_BUILDS.length = 0;
		return { ada, box, here: here! };
	}

	it("is admitted with its interface's members by the interface's ticks and its own by its own; a grant rebinds", async () => {
		const { ada, box } = await devices();
		await as(ada, async (ctx) => {
			const remote = await ctx.get(Remote.contract, { workspace: pi, thing: box });
			// The interface's Use (Participant): `doUse`, and the plain status; Edit (Editor) is the kind's own, not given.
			assert.equal(await remote.doUse!(ctx), `remote box ${box}`);
			assert.deepEqual([remote.address, remote.setAddress], [undefined, undefined]);
			await grant(pi, box, { kind: "person", person: ada.person }, "editor");
			await until(remote.state, () => remote.setAddress !== undefined, within("the rebind", ctx));
			assert.equal(await until(remote.address!, (address) => address !== "", ctx), "box");
		});
	});

	it("one kind's plugin uninstalled ends its holders' objects and leaves the other kind's be; a reinstall admits them again", async () => {
		const { ada, box, here } = await devices();
		await as(ada, async (ctx) => {
			const remote = await ctx.get(Remote.contract, { workspace: pi, thing: box });
			const local = await ctx.get(Local.contract, { workspace: pi, thing: ids.thing(here) });
			assert.equal(await local.doUse!(ctx), `local ${here}`);
			DEVICE_BUILDS.length = 0;
			const gives = await w.host.get(
				Gives,
				{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada.person }) },
				context,
			);
			await w.reload(REMOTE.name, context, NO_REMOTE);
			// Answered by its recorded ticks at version 0: its holders' object is gone with the kind's server facet.
			await until(gives.answers, (answers) => answers[box]?.version === 0, within("the uninstall", ctx));
			await until(remote.state, (state) => state.kind !== "live", within("unavailable", ctx));
			await w.reload(REMOTE.name, context, REMOTE.facet);
			await until(gives.answers, (answers) => (answers[box]?.version ?? 0) > 0, within("the reinstall", ctx));
			gives.release();
			// Live again: a denied reference keeps its last grant, so `doUse` alone says nothing.
			await until(
				remote.state,
				(state) => state.kind === "live" && remote.doUse !== undefined,
				within("the rebind", ctx),
			);
			assert.equal(await remote.doUse!(ctx), `remote box ${box}`);
			// The local device's holder was never rebuilt.
			assert.deepEqual(
				DEVICE_BUILDS.filter((build) => build.startsWith(Local.name)),
				[],
			);
			assert.equal(await local.doUse!(ctx), `local ${here}`);
		});
	});

	it("leaves a board's holders be when a device kind's plugin is uninstalled or installed", async () => {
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
});
