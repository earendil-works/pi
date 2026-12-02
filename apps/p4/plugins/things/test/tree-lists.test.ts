// The tree's lists on the server (`list-objects.ts`; the World's children view, `rootRows`, `archived-lists.ts`,
// `list-watches.ts`; target §14): a person present in a workspace holds its children they are present in, of the kinds
// asked (none: every workspace kind), by folded name, live (a rename, a child made private, a child archived and
// restored); their roots (an owner's Pi; anyone's the workspaces they are put in and present in but not at the
// parent), live as they are put in and taken out; the archived children of a live workspace they would be present in
// and their archived roots, read from the store at the fold's opening and again after a commit that reaches it, nothing
// read for a commit that doesn't; nobody but a person holds them, and a caller not present is denied.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	ChildrenList,
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	RootsList,
	until,
} from "@earendil-works/p4/v1";
import { collected, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { Workspace } from "../workspace.ts";
import { refused } from "./kind-server.ts";
import { Board, TestLeaf } from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const workspace = (parent: string, name: string, kind = "things.plain") =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `where` (when given): their principal and party. */
async function person(name: string, where?: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (where !== undefined) await store.putParty({ workspace: where, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", id, name };
	return { principal, party };
}

/** A child row as a list shows it. */
type Row = { readonly workspace: string; readonly kind: string; readonly name: string; readonly sort: string };

/** A list object as a page holds it, and its rows now. */
type Held = { readonly ref: Reference<typeof ChildrenList>; rows(): readonly Row[] };

/** Runs `fn` as `principal` holding list object `List` with `params` (its `view` added), its list followed. */
function holding(
	principal: P4Principal,
	List: Contract,
	params: Record<string, unknown>,
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = (await ctx.get(List as typeof ChildrenList, { view: "screen", ...params } as never, {
				readyTimeout: 500,
			})) as unknown as Reference<typeof ChildrenList>;
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the first page", ctx));
			await fn({ ref, rows: () => ref.list.value.rows }, ctx);
		},
		context,
		{ principal },
	);
}

/** The names of `rows`, in their order. */
const names = (rows: readonly Row[]) => rows.map(({ name }) => name);

/** Waits until `held`'s names are `expected`. */
const shows = (held: Held, expected: readonly string[], ctx: Ctx<P4Principal>) =>
	until(
		held.ref.list,
		(list) => list !== undefined && names(list.rows).join() === expected.join(),
		within(expected.join() || "none", ctx),
	);

describe("the children list", () => {
	it("lists the children the caller is present in, of the kinds asked, by folded name, live", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		await workspace(team, "zoo");
		const apple = await workspace(team, "Apple");
		const leaf = await workspace(team, "Äpfel", TestLeaf.name);
		const secret = await workspace(team, "Secret");
		await store.setDefaults({ workspace: secret, showsPeople: false }, context);
		await holding(ann.principal, ChildrenList, { workspace: team, kinds: "", archived: false }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Äpfel", "Apple", "zoo"]);
			assert.deepEqual(held.rows()[1], { workspace: apple, kind: "things.plain", name: "Apple", sort: "apple" });
			await store.rename({ thing: apple, name: "Banana" }, context);
			await shows(held, ["Äpfel", "Banana", "zoo"], ctx);
			// Made private: Ann isn't present there any more; put in: she is.
			await store.setDefaults({ workspace: apple, showsPeople: false }, context);
			await shows(held, ["Äpfel", "zoo"], ctx);
			await store.putParty({ workspace: secret, party: ann.party, source: BY }, context);
			await shows(held, ["Äpfel", "Secret", "zoo"], ctx);
		});
		await holding(
			ann.principal,
			ChildrenList,
			{ workspace: team, kinds: TestLeaf.name, archived: false },
			async (held) => assert.deepEqual(names(held.rows()), ["Äpfel"]),
		);
		assert.ok(leaf);
	});

	it("drops a child archived in its commit and brings it back restored; its archived fold lists it meanwhile", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const kids = await workspace(team, "Kids");
		await workspace(team, "Club");
		await holding(ann.principal, ChildrenList, { workspace: team, kinds: "", archived: false }, async (live, ctx) => {
			await holding(
				ann.principal,
				ChildrenList,
				{ workspace: team, kinds: "", archived: true },
				async (archived, actx) => {
					assert.deepEqual(names(archived.rows()), []);
					await store.setArchived({ parent: team, thing: kids, archived: true }, context);
					assert.deepEqual(names(live.rows()), ["Club"]);
					await shows(archived, ["Kids"], actx);
					await store.setArchived({ parent: team, thing: kids, archived: false }, context);
					assert.deepEqual(names(live.rows()), ["Club", "Kids"]);
					await shows(archived, [], actx);
				},
			);
			assert.ok(ctx);
		});
	});

	it("folds the archived children the caller would be present in: hidden or private ones only for whom is put in", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const bo = await person("Bo", team);
		const open = await workspace(team, "Open");
		const closed = await workspace(team, "Closed");
		await store.setDefaults({ workspace: closed, showsPeople: false }, context);
		await store.putParty({ workspace: closed, party: bo.party, source: BY }, context);
		const hidden = await workspace(team, "Hidden");
		await store.setSwitch({ workspace: hidden, item: { kind: "party", party: ann.party }, shown: false }, context);
		const session = await workspace(team, "Session", TestLeaf.name);
		for (const thing of [open, closed, hidden, session]) {
			await store.setArchived({ parent: team, thing, archived: true }, context);
		}
		const fold = (principal: P4Principal, kinds = "") =>
			new Promise<readonly string[]>((resolve, reject) =>
				holding(principal, ChildrenList, { workspace: team, kinds, archived: true }, async (held) =>
					resolve(names(held.rows())),
				).catch(reject),
			);
		assert.deepEqual(await fold(ann.principal), ["Open", "Session"]);
		assert.deepEqual(await fold(bo.principal), ["Closed", "Hidden", "Open", "Session"]);
		assert.deepEqual(await fold(ann.principal, TestLeaf.name), ["Session"]);
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Owner" } as const;
		assert.deepEqual(await fold(owner), ["Closed", "Hidden", "Open", "Session"]);
	});

	it("reads the fold again as the caller's groups change and as what decides access above changes", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const annId = ann.party.kind === "person" ? ann.party.person : "";
		const crew = {
			kind: "group",
			group: await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context),
		} as const;
		// Closed: private, Crew put in there. Shown: private, Crew shown there by its switch (it comes down from Pi).
		const closed = await workspace(team, "Closed");
		await store.setDefaults({ workspace: closed, showsPeople: false }, context);
		await store.putParty({ workspace: closed, party: crew, source: BY }, context);
		const shown = await workspace(team, "Shown");
		await store.setDefaults({ workspace: shown, showsPeople: false }, context);
		await store.setSwitch({ workspace: shown, item: { kind: "party", party: crew }, shown: true }, context);
		await store.putParty({ workspace: pi, party: crew, source: BY }, context);
		for (const thing of [closed, shown]) await store.setArchived({ parent: team, thing, archived: true }, context);
		await holding(
			ann.principal,
			ChildrenList,
			{ workspace: team, kinds: "", archived: true },
			async (archived, ctx) => {
				assert.deepEqual(names(archived.rows()), []);
				// Ann joins Crew: present in both.
				await store.addToGroup({ group: crew.group, person: annId, source: BY }, context);
				await shows(archived, ["Closed", "Shown"], ctx);
				// Crew taken out of Pi, above Team (where Ann is put in): it no longer comes down to Shown.
				await store.removeParty({ workspace: pi, party: crew }, context);
				await shows(archived, ["Closed"], ctx);
			},
		);
	});

	it("is a person's, present in its workspace", async () => {
		const team = await workspace(pi, "Team");
		const dana = await person("Dana");
		for (const archived of [false, true]) {
			await refused(
				holding(dana.principal, ChildrenList, { workspace: team, kinds: "", archived }, async () => {}),
				"forbidden",
			);
		}
		const agent = { kind: "worker", session: "s1" } as const;
		await store.putParty({ workspace: team, party: { kind: "agent", session: "s1" }, source: BY }, context);
		await refused(
			holding(agent, ChildrenList, { workspace: team, kinds: "", archived: false }, async () => {}),
			"forbidden",
		);
		await refused(
			holding(agent, RootsList, { archived: false }, async () => {}),
			"forbidden",
		);
	});
});

describe("the roots list", () => {
	it("lists an owner's Pi, and anyone's workspaces put in and present in but not at the parent, live", async () => {
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Owner" } as const;
		await holding(owner, RootsList, { archived: false }, async (held) =>
			assert.deepEqual(names(held.rows()), ["Pi"]),
		);
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const club = await workspace(pi, "Club");
		const ann = await person("Ann", kids);
		await holding(ann.principal, RootsList, { archived: false }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Kids"]);
			// Put into Team too: Kids comes down from there, Team is her root.
			await store.putParty({ workspace: team, party: ann.party, source: BY }, context);
			await shows(held, ["Team"], ctx);
			await store.putParty({ workspace: club, party: ann.party, source: BY }, context);
			await shows(held, ["Club", "Team"], ctx);
			await store.rename({ thing: club, name: "Abbey" }, context);
			await shows(held, ["Abbey", "Team"], ctx);
			await store.removeParty({ workspace: team, party: ann.party }, context);
			await shows(held, ["Abbey", "Kids"], ctx);
			// Through a group she joins.
			const group = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
			await store.putParty({ workspace: team, party: { kind: "group", group }, source: BY }, context);
			await store.addToGroup(
				{ group, person: ann.party.kind === "person" ? ann.party.person : "", source: BY },
				context,
			);
			await shows(held, ["Abbey", "Team"], ctx);
			// Filed under the group now: Crew put in somewhere else is a root of hers there.
			const yard = await workspace(pi, "Yard");
			await store.putParty({ workspace: yard, party: { kind: "group", group }, source: BY }, context);
			await shows(held, ["Abbey", "Team", "Yard"], ctx);
		});
	});

	it("follows a line's place: a parent made public that brings the caller's group down there", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		await store.setDefaults({ workspace: team, showsPeople: false }, context);
		const ann = await person("Ann", kids);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" }, outside: false }, context);
		await store.addToGroup(
			{ group: crew, person: ann.party.kind === "person" ? ann.party.person : "", source: BY },
			context,
		);
		await store.putParty({ workspace: pi, party: { kind: "group", group: crew }, source: BY }, context);
		await holding(ann.principal, RootsList, { archived: false }, async (held, ctx) => {
			// Crew is put into Pi, but Team shows no people from above: Kids is Ann's other root.
			assert.deepEqual(names(held.rows()), ["Kids", "Pi"]);
			await store.setDefaults({ workspace: team, showsPeople: true }, context);
			await shows(held, ["Pi"], ctx);
		});
	});

	it("folds the archived roots: archived workspaces right below a live one, put in there, not present at it", async () => {
		const team = await workspace(pi, "Team");
		const kids = await workspace(team, "Kids");
		const inner = await workspace(kids, "Inner");
		const ann = await person("Ann", kids);
		await store.putParty({ workspace: inner, party: ann.party, source: BY }, context);
		// Bo is put into Team and Kids: present at Team, Kids is no root of his.
		const bo = await person("Bo", team);
		await store.putParty({ workspace: kids, party: bo.party, source: BY }, context);
		await holding(ann.principal, RootsList, { archived: true }, async (archived, ctx) => {
			assert.deepEqual(names(archived.rows()), []);
			await holding(ann.principal, RootsList, { archived: false }, async (live) => {
				await store.setArchived({ parent: team, thing: kids, archived: true }, context);
				assert.deepEqual(names(live.rows()), []);
				// Kids, not Inner below it: one deeper is reached by restoring the one above.
				await shows(archived, ["Kids"], ctx);
				await store.setArchived({ parent: team, thing: kids, archived: false }, context);
				assert.deepEqual(names(live.rows()), ["Kids"]);
				await shows(archived, [], ctx);
			});
		});
		const owner = { kind: "person", id: (await store.machineOwner({}, context)).person, name: "Owner" } as const;
		await store.setArchived({ parent: team, thing: kids, archived: true }, context);
		for (const who of [owner, bo.principal]) {
			await holding(who, RootsList, { archived: true }, async (held) => assert.deepEqual(names(held.rows()), []));
		}
	});
});

describe("what the tree's lists cost", () => {
	it("reads the store again only for a commit that reaches an open archived fold", async () => {
		const team = await workspace(pi, "Team");
		const other = await workspace(pi, "Other");
		const ann = await person("Ann", team);
		const kids = await workspace(team, "Kids");
		await store.setArchived({ parent: team, thing: kids, archived: true }, context);
		await holding(ann.principal, ChildrenList, { workspace: team, kinds: "", archived: true }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Kids"]);
			const reads = w.count("things.world.archived");
			// Elsewhere: a workspace made, a person put in, a rename.
			const away = await workspace(other, "Away");
			await store.putParty({ workspace: away, party: ann.party, source: BY }, context);
			await store.rename({ thing: other, name: "Elsewhere" }, context);
			assert.equal(w.count("things.world.archived"), reads);
			// At Team and right below it, what decides no one's presence: a live child made, renamed and reporting its
			// facts, a thing linked at Team and a tick there, a person put in at a live sibling (Opus, round 8).
			const live = await workspace(team, "Live");
			await store.rename({ thing: live, name: "Lively" }, context);
			for (let i = 0; i < 3; i++)
				await store.setFacts({ row: live, kind: "things.plain", touchedAt: 100 + i }, context);
			const plan = await store.make(
				{ kind: Board.name, name: "Plan", workspace: other, input: {}, by: BY },
				context,
			);
			await store.link({ workspace: team, thing: plan }, context);
			await store.setTicks(
				{
					source: BY,
					ticks: [{ workspace: team, thing: team, party: ann.party, tick: "managePeople", gives: true }],
				},
				context,
			);
			const bo = await person("Bo");
			await store.putParty({ workspace: live, party: bo.party, source: BY }, context);
			assert.equal(w.count("things.world.archived"), reads);
			// A child archived right below Team: read again once, after the archive's commit.
			await store.setArchived({ parent: team, thing: live, archived: true }, context);
			await shows(held, ["Kids", "Lively"], ctx);
			assert.equal(w.count("things.world.archived"), reads + 1);
		});
	});

	it("asks a person's roots again only for a commit about their parties or a line's place", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const bo = await person("Bo", team);
		await holding(ann.principal, RootsList, { archived: false }, async (held, ctx) => {
			const asked = w.count("things.world.lists");
			// Bo's member rows and a new workspace Ann isn't put in: her roots aren't asked.
			const away = await workspace(pi, "Away");
			await store.putParty({ workspace: away, party: bo.party, source: BY }, context);
			assert.equal(w.count("things.world.lists"), asked);
			await store.putParty({ workspace: away, party: ann.party, source: BY }, context);
			await shows(held, ["Away", "Team"], ctx);
			assert.equal(w.count("things.world.lists"), asked + 1);
		});
	});
});

describe("the archived folds, told by the writes that change them (Astra, round 8)", () => {
	it("an archived workspace deleted from its parent's open fold leaves it", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const owner = (await store.machineOwner({}, context)).person;
		const principal: P4Principal = { kind: "person", id: owner, name: "Owner" };
		await store.setArchived({ parent: team, thing: b, archived: true }, context);
		await holding(principal, ChildrenList, { workspace: team, kinds: "", archived: true }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["B"]);
			const parent = await ctx.get(Workspace, { workspace: team });
			await parent.removeWorkspace!({ workspace: b }, ctx);
			await shows(held, [], ctx);
		});
	});

	it("an archived root appears when restoring its sibling makes their parent live", async () => {
		const team = await workspace(pi, "Team");
		const a = await workspace(team, "A");
		const b = await workspace(team, "B");
		const ann = await person("Ann", b);
		await store.setArchived({ parent: pi, thing: team, archived: true }, context);
		await holding(ann.principal, RootsList, { archived: true }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), []);
			// Team comes back with A; B stays archived right below a live Team, Ann put in there and not at Team.
			await store.setArchived({ parent: pi, thing: a, archived: false }, context);
			await shows(held, ["B"], ctx);
		});
	});

	it("a live child's activity reports don't read its parent's archived fold again", async () => {
		const team = await workspace(pi, "Team");
		const live = await workspace(team, "Live");
		const gone = await workspace(team, "Gone");
		const ann = await person("Ann", team);
		await store.setArchived({ parent: team, thing: gone, archived: true }, context);
		await holding(ann.principal, ChildrenList, { workspace: team, kinds: "", archived: true }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Gone"]);
			const reads = w.count("things.world.archived");
			for (let i = 0; i < 8; i++)
				await store.setFacts({ row: live, kind: "things.plain", touchedAt: 123 + i }, context);
			assert.equal(w.count("things.world.archived"), reads);
		});
	});

	it("roots and archived folds detached let go of their observers while the World lives", async () => {
		const { w: other, engine } = await worldWithEngine(context);
		try {
			const things = await other.host.get(ThingsStore, {}, context);
			const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
			const team = await things.makeWorkspace(
				{ kind: "things.plain", workspace: root, name: "Team", input: {}, by: BY },
				context,
			);
			const ann = await things.createPerson({ name: "Ann", madeBy: BY }, context);
			await things.putParty({ workspace: team, party: { kind: "person", person: ann }, source: BY }, context);
			const weak = await (async () => {
				const observer = { advance() {}, end() {} };
				const roots = await engine.attachRoots(ann, observer);
				const fold = await engine.attachArchived(
					{ of: "children", workspace: team, kinds: [], person: ann },
					observer,
				);
				roots!.detach();
				fold!.detach();
				return new WeakRef(observer);
			})();
			assert.ok(await collected([weak]));
		} finally {
			await other.close(context);
		}
	});
});

describe("an archived fold reads once per write that changes it (Astra, round 9)", () => {
	it("reads an open archived roots fold once for an archive and once for a restore, though its commit asks it too", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const ann = await person("Ann", b);
		await holding(ann.principal, RootsList, { archived: true }, async (h, ctx) => {
			const count = () => w.count("things.world.archived");
			let start = count();
			await store.setArchived({ parent: team, thing: b, archived: true }, context);
			await shows(h, ["B"], ctx);
			const archived = count() - start;
			start = count();
			await store.setArchived({ parent: team, thing: b, archived: false }, context);
			await shows(h, [], ctx);
			assert.deepEqual([archived, count() - start], [1, 1]);
		});
	});

	it("reads no archived fold again for a thing's switch: it decides nobody's presence", async () => {
		const team = await workspace(pi, "Team");
		const kid = await workspace(team, "Kid");
		const ann = await person("Ann", team);
		await store.setArchived({ parent: team, thing: kid, archived: true }, context);
		const thing = await store.make({ kind: Board.name, name: "Board", workspace: pi, input: {}, by: BY }, context);
		await holding(ann.principal, ChildrenList, { workspace: team, kinds: "", archived: true }, async (h) => {
			assert.deepEqual(names(h.rows()), ["Kid"]);
			const start = w.count("things.world.archived");
			await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: false }, context);
			await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: true }, context);
			assert.equal(w.count("things.world.archived") - start, 0);
		});
	});
});
