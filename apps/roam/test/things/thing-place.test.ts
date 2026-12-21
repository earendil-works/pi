// Where a thing lives (`ThingPlace`, `thing-place.ts`, served by the World: `located.ts`' `placedOf`): a caller let in
// on the thing at its place (their rung there by rule (c) with X = L, an inherited one or a row on the thing alone,
// giving them a tick on its kind), a person or a session's agents, is admitted with its workspace; every other case
// is one denial, the same (gone, archived, no role, a kind with no tick for them, an id nothing has; a None row on the
// thing for them, their rung at its place notwithstanding, while an Admin from above passes it). A move to a place
// where the caller isn't let in denies them without the new id ever sent, and a move back or a role there admits them
// again with it; a change of their groups or of the kind's ticks, with no role row written, changes the answer.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	admin,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	type KindInfo,
	type KindName,
	type Party,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	type Source,
	sessionOf,
	type TableItem,
	type ThingId,
	ThingPlace,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey, WORKSPACE_KIND } from "../../src/things/contract.ts";
import { lookupOf } from "../../src/things/lookup.ts";
import { NO_LOCKS } from "../../src/things/policy-locks.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { WORKSPACE_ITEM } from "../../src/things/workspace.ts";
import { Board, Login, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";
import { probe, probeKinds } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
const make = (workspace: WorkspaceId, name: string, kind = Board.name) =>
	store.make({ kind, workspace, name, input: {}, by: BY }, context);
const give = (workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId) =>
	store.setRole({ workspace, ...(thing === undefined ? {} : { thing }), party, role, source: BY, by: BY }, context);

/** A person: their principal and party. */
async function person(name: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	return {
		party: { kind: "person", person: id } as Party,
		principal: { kind: "person", person: id, name } as PiRoamPrincipal,
	};
}

/** What a refused hold answers here: its error's code and message (the same for every refusal). */
type Refused = { readonly refused: string };

/** Runs `fn` as `principal` holding `ThingPlace` of `thing`; a refused hold answers its code and message. */
function placing<T>(
	principal: PiRoamPrincipal,
	thing: ThingId,
	fn: (ref: Reference<typeof ThingPlace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T | Refused> {
	return w.host
		.root(async (ctx) => fn(await ctx.get(ThingPlace, { thing }, { readyTimeout: 500 }), ctx), context, { principal })
		.catch((error: { code?: string; message?: string }) => {
			if (error.code !== "forbidden") throw error;
			return { refused: `${error.code}: ${error.message}` };
		});
}

/** Where `thing` lives as `principal` sees it now, or how it was refused. */
const placed = (principal: PiRoamPrincipal, thing: ThingId) =>
	placing(principal, thing, async (ref) => ref.workspace.value);

describe("ThingPlace", () => {
	it("admits a caller let in at the thing's place, with its workspace: an inherited rung, a row on the thing alone, agents alike", async () => {
		const team = await plain(pi, "Team");
		const board = await make(team, "Plan");
		const [ann, bob] = [await person("Ann"), await person("Bob")];
		// Ann: Viewer at Pi (inherited at Team). Bob: a row on the board only. A session's agents: Viewer at Team.
		await give(pi, ann.party, "viewer");
		await give(team, bob.party, "viewer", board);
		const session = ids.session("s1");
		await give(team, { kind: "agent", session }, "viewer");
		assert.deepEqual(
			[
				await placed(ann.principal, board),
				await placed(bob.principal, board),
				await placed({ kind: "worker", session }, board),
			],
			[team, team, team],
		);
	});

	it("denies alike a thing gone, one in an archived place, one with no role, one of a kind with no tick, an id of nothing", async () => {
		const team = await plain(pi, "Team");
		const kept = await plain(pi, "Kept");
		const ann = await person("Ann");
		const kim = await person("Kim");
		await give(team, ann.party, "viewer");
		await give(kept, ann.party, "viewer");
		const gone = await make(kept, "Gone");
		const archived = await make(team, "Archived");
		const login = await make(kept, "Login", Login.name);
		const nobodys = await make(kept, "Kim's not");
		assert.equal(await placed(ann.principal, gone), kept);
		await store.remove({ workspace: kept, thing: gone }, context);
		await store.setArchived({ parent: pi, workspace: team, archived: true }, context);
		const refusals = [
			await placed(ann.principal, gone),
			await placed(ann.principal, archived),
			await placed(kim.principal, nobodys),
			// A login gives people no tick (its `use` is the agents').
			await placed(ann.principal, login),
			await placed(ann.principal, ids.thing("nothing")),
		];
		assert.ok("refused" in refusals[0]!);
		assert.deepEqual(new Set(refusals.map((refusal) => JSON.stringify(refusal))).size, 1, JSON.stringify(refusals));
	});

	it("is denied by a move to a place where the caller has no role, the new id never sent; back or a role there, admitted again", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann");
		await give(team, ann.party, "editor");
		const board = await make(team, "Plan");
		const seen = await placing(ann.principal, board, async (ref, ctx) => {
			const values: string[] = [];
			const watch = await ref.workspace.watch(ctx);
			watch.start(async (call) => {
				if (call.kind === "value") values.push(call.value);
			});
			await store.move({ workspace: other, from: team, thing: board }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied by the move", ctx));
			assert.notEqual(ref.workspace.value, other);
			await store.move({ workspace: team, from: other, thing: board }, context);
			await until(ref.state, (state) => state.kind === "live", within("back", ctx));
			await store.move({ workspace: other, from: team, thing: board }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied again", ctx));
			// A role where it lives now admits again, with the new place.
			await give(other, ann.party, "viewer");
			await until(ref.workspace, (workspace) => workspace === other, within("admitted at Other", ctx));
			await watch.stop();
			return values;
		});
		assert.ok(Array.isArray(seen));
		assert.ok(seen.indexOf(other) === seen.length - 1, `Other's id sent only once Ann was let in there: ${seen}`);
	});

	it("answers the server where a thing lives while its place is live; one in an archived place is denied to it too", async () => {
		const team = await plain(pi, "Team");
		const board = await make(team, "Plan");
		const server = async () =>
			w.host
				.get(ThingPlace, { thing: board }, context, { readyTimeout: 500 })
				.then((ref) => ref.workspace.value)
				.catch((error: { code?: string }) => error.code);
		assert.equal(await server(), team);
		await store.setArchived({ parent: pi, workspace: team, archived: true }, context);
		assert.equal(await server(), "forbidden");
	});

	it("denies a caller with a None row on the thing, its rung at the place notwithstanding; an Admin from above passes", async () => {
		const team = await plain(pi, "Team");
		const s1 = await plain(team, "S1");
		const board = await make(team, "Plan");
		const other = await make(team, "Other");
		const [ann, olga] = [await person("Ann"), await person("Olga")];
		const agents: Party = { kind: "agent", session: sessionOf(s1) };
		const worker: PiRoamPrincipal = { kind: "worker", session: sessionOf(s1) };
		await give(team, ann.party, "editor");
		await give(team, agents, "editor");
		await give(pi, olga.party, "admin");
		const nothing = await placed(ann.principal, ids.thing("nothing"));
		for (const party of [ann.party, agents, olga.party]) await give(team, party, "none", board);
		assert.deepEqual(
			[
				await placed(ann.principal, board),
				await placed(worker, board),
				await placed(ann.principal, other),
				await placed(olga.principal, board),
			],
			[nothing, nothing, team, team],
		);
	});

	it("follows a change of the caller's groups, with no role row written", async () => {
		const team = await plain(pi, "Team");
		const board = await make(team, "Plan");
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await give(team, { kind: "group", group: crew }, "viewer");
		await store.addToGroup({ group: crew, person: kim, source: BY }, context);
		const result = await placing({ kind: "person", person: kim, name: "Kim" }, board, async (ref, ctx) => {
			// Out of the group: no role at Team left.
			await store.removeFromGroup({ group: crew, person: kim, source: BY }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied out of the group", ctx));
			await store.addToGroup({ group: crew, person: kim, source: BY }, context);
			await until(ref.state, (state) => state.kind === "live", within("back in the group", ctx));
			return ref.workspace.value;
		});
		assert.equal(result, team);
	});
});

const gates = plugin("acme.gates");
const label = { namespace: "acme.gates", key: "pass", params: [] };
/** A gate a Viewer passes; the same kind with Pass at Admin (as a kind's next ticks would have it). */
const Open = gates.thing("gate", { version: 1, ticks: { pass: { label, atLeast: viewer } } });
const Shut = plugin("acme.gates").thing("gate", { version: 1, ticks: { pass: { label, atLeast: admin } } });

describe("ThingPlace's answer in the World", () => {
	it("is asked again when the kinds change: ticks no longer reaching the caller deny it, and back", async (t) => {
		const table = new Map<KindName, TableItem<KindInfo>>([
			[Open.name, { plugin: ids.pluginPath("acme-gates"), value: Open.info }],
			[WORKSPACE_KIND, WORKSPACE_ITEM],
		]);
		const {
			world: engine,
			write,
			put,
		} = await probe(t, { ...probeKinds(), lookup: lookupOf(table, new Map(), NO_LOCKS) });
		const [root, w] = [ids.workspace("pi"), ids.workspace("w")];
		const gate = ids.thing("gate");
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, root);
			put.line(tx, w, root);
			put.thing(tx, gate, w, Open.name);
			put.role(tx, w, ada, "viewer");
		});
		let told: unknown;
		const observer = {
			advance: (call: { readonly kind: string; readonly value?: unknown }) => {
				if (call.kind === "value") told = call.value;
			},
			end: () => {},
		} as FollowObserver<unknown>;
		const held = (await engine.attachValue({ kind: "place", thing: gate, asker: ada }, observer))!;
		t.after(() => held.detach());
		assert.deepEqual(held.value, { kind: "ready", workspace: w });
		table.set(Open.name, { plugin: ids.pluginPath("acme-gates"), value: Shut.info });
		engine.kindsChanged();
		assert.deepEqual(told, { kind: "denied" });
		table.set(Open.name, { plugin: ids.pluginPath("acme-gates"), value: Open.info });
		engine.kindsChanged();
		assert.deepEqual(told, { kind: "ready", workspace: w });
	});

	it("reads nothing else living at the thing's place: a keyed read, 200 other boards there untouched", async (t) => {
		const { world: engine, write, put, caches } = await probe(t);
		const [root, w] = [ids.workspace("pi"), ids.workspace("w")];
		const target = ids.thing("target");
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, root);
			put.line(tx, w, root);
			put.role(tx, w, ada, "viewer");
			put.board(tx, target, w);
			for (let i = 0; i < 200; i++) put.board(tx, ids.thing(`other${i}`), w);
		});
		// The things living at W, as an enumeration of them would read them: each row yielded counted.
		const here = caches.places.index("here").get(w);
		const values = here.values.bind(here);
		let enumerated = 0;
		// A counting stand-in for the index's own iterator, as a reader of it sees it.
		here.values = function* () {
			for (const row of values()) {
				enumerated++;
				yield row;
			}
		} as typeof here.values;
		const observer = { advance: () => {}, end: () => {} } as FollowObserver<unknown>;
		const held = (await engine.attachValue({ kind: "place", thing: target, asker: ada }, observer))!;
		held.detach();
		assert.deepEqual([held.value, enumerated], [{ kind: "ready", workspace: w }, 0]);
	});

	it("denies a thing whose place is below a cut line (a removal under way), to the server too", async (t) => {
		const { world: engine, write, put, tables } = await probe(t);
		const [root, a, b] = [ids.workspace("pi"), ids.workspace("a"), ids.workspace("b")];
		const board = ids.thing("b1");
		await write((tx) => {
			put.line(tx, root);
			put.line(tx, a, root);
			put.line(tx, b, a);
			put.board(tx, board, b);
		});
		const observer = { advance: () => {}, end: () => {} } as FollowObserver<unknown>;
		const server = { kind: "server" } as const;
		const before = (await engine.attachValue({ kind: "place", thing: board, asker: server }, observer))!;
		before.detach();
		await write((tx) => tx.delete(tables.workspaces, { workspace: a }));
		const after = (await engine.attachValue({ kind: "place", thing: board, asker: server }, observer))!;
		after.detach();
		assert.deepEqual([before.value, after.value], [{ kind: "ready", workspace: b }, { kind: "denied" }]);
	});

	it("turns denied for a held caller once a None row on the thing is written, and ready once it is unset", async (t) => {
		const { world: engine, write, put, tables } = await probe(t);
		const [root, w] = [ids.workspace("pi"), ids.workspace("w")];
		const b = ids.thing("b");
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, root);
			put.line(tx, w, root);
			put.board(tx, b, w);
			put.role(tx, w, ada, "editor");
		});
		let told: unknown;
		const observer = {
			advance: (call: { readonly kind: string; readonly value?: unknown }) => {
				if (call.kind === "value") told = call.value;
			},
			end: () => {},
		} as FollowObserver<unknown>;
		const held = (await engine.attachValue({ kind: "place", thing: b, asker: ada }, observer))!;
		t.after(() => held.detach());
		assert.deepEqual(held.value, { kind: "ready", workspace: w });
		await write((tx) => put.role(tx, b, ada, "none"));
		assert.deepEqual(told, { kind: "denied" });
		await write((tx) => tx.delete(tables.roles, { at: b, partyKey: partyKey(ada) }));
		assert.deepEqual(told, { kind: "ready", workspace: w });
	});

	it("is filed where its thing lives: once a thing made later has a place, and after a move, a change there reaches it", async (t) => {
		const { world: engine, write, put, tables } = await probe(t);
		const [root, a, b] = [ids.workspace("pi"), ids.workspace("a"), ids.workspace("b")];
		const late = ids.thing("late");
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, root);
			put.line(tx, a, root);
			put.line(tx, b, root);
			put.role(tx, a, ada, "viewer");
		});
		const told: unknown[] = [];
		const observer = {
			advance: (call: { readonly kind: string; readonly value?: unknown }) => {
				if (call.kind === "value") told.push(call.value);
			},
			end: () => {},
		} as FollowObserver<unknown>;
		const held = (await engine.attachValue({ kind: "place", thing: late, asker: ada }, observer))!;
		assert.deepEqual(held.value, { kind: "denied" });
		// Made at B, where Ada has no role: still denied; a role at B then reaches it there.
		await write((tx) => put.board(tx, late, b));
		await write((tx) => put.role(tx, b, ada, "viewer"));
		// Moved to A; her None at A then reaches it there.
		await write((tx) => tx.update(tables.places, { thing: late }, { workspace: a }));
		await write((tx) => put.role(tx, a, ada, "none"));
		assert.deepEqual(told, [{ kind: "ready", workspace: b }, { kind: "ready", workspace: a }, { kind: "denied" }]);
		held.detach();
		const { views, watched, placed } = engine.held();
		assert.deepEqual([views, watched, placed], [0, 0, 0]);
	});
});
