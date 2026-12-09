// The archived fold (`archived-lists.ts`, `ArchivedList`, `list-watches.ts`; target §14): the archived workspaces
// right below a workspace that a person would be present in (hidden or private ones only for whom is put in), for a
// person present or inert there, by folded name, a page at a time; read from the store at the fold's opening and again
// after a commit that reaches it (the archive-family writes, a change of who is present at or above it, the person's
// groups), nothing read for a commit that doesn't, once per write; nobody but a person holds it, and a caller off every
// path to their presence is denied.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	ArchivedList,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { thingsPlugin } from "../plugin.ts";
import { NO_PARENT } from "../tables.ts";
import { Workspace } from "../workspace.ts";
import { refused } from "./kind-server.ts";
import { Board, TestLeaf } from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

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

const workspace = (parent: WorkspaceId, name: string, kind = "pi.things.plain") =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `where` (when given): their principal and party. */
async function person(name: string, where?: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (where !== undefined)
		await store.setRole({ workspace: ids.workspace(where), party, role: "editor", source: BY, by: BY }, context);
	const principal: P4Principal = { kind: "person", person: id, name };
	return { principal, party };
}

/** An archived row as the fold shows it. */
type Row = { readonly workspace: WorkspaceId; readonly name: string };

/** The fold as a page holds it, and its rows now. */
type Held = { readonly ref: Reference<typeof ArchivedList>; rows(): readonly Row[] };

/** Runs `fn` as `principal` holding `workspace`'s archived fold, its list followed. */
function holding(
	principal: P4Principal,
	workspace: WorkspaceId,
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(ArchivedList, { workspace, screen: "screen" }, { readyTimeout: 500 });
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

describe("the archived fold", () => {
	it("folds the archived children the caller would be present in: a private one, or one with their None row, not", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const bo = await person("Bo", team);
		const open = await workspace(team, "Open");
		const closed = await workspace(team, "Closed");
		await store.setPrivate({ workspace: closed, private: true }, context);
		await store.setRole({ workspace: closed, party: bo.party, role: "editor", source: BY, by: BY }, context);
		const hidden = await workspace(team, "Hidden");
		await store.setRole({ workspace: hidden, party: ann.party, role: "none", source: BY, by: BY }, context);
		const session = await workspace(team, "Session", TestLeaf.name);
		for (const thing of [open, closed, hidden, session]) {
			await store.setArchived({ parent: team, workspace: thing, archived: true }, context);
		}
		const fold = (principal: P4Principal) =>
			new Promise<readonly string[]>((resolve, reject) =>
				holding(principal, team, async (held) => resolve(names(held.rows()))).catch(reject),
			);
		assert.deepEqual(await fold(ann.principal), ["Open", "Session"]);
		assert.deepEqual(await fold(bo.principal), ["Closed", "Hidden", "Open", "Session"]);
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Owner" } as const;
		assert.deepEqual(await fold(owner), ["Closed", "Hidden", "Open", "Session"]);
	});

	it("reads the fold again as the caller's groups change and as what decides access above changes", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		assert.ok(ann.party.kind === "person");
		const annId = ann.party.person;
		const crew = {
			kind: "group",
			group: await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context),
		} as const;
		// Closed: private, Crew an Editor there. Shown: private, Crew an Admin in Pi (an Admin row passes Private).
		const closed = await workspace(team, "Closed");
		await store.setPrivate({ workspace: closed, private: true }, context);
		await store.setRole({ workspace: closed, party: crew, role: "editor", source: BY, by: BY }, context);
		const shown = await workspace(team, "Shown");
		await store.setPrivate({ workspace: shown, private: true }, context);
		await store.setRole({ workspace: pi, party: crew, role: "admin", source: BY, by: BY }, context);
		for (const thing of [closed, shown])
			await store.setArchived({ parent: team, workspace: thing, archived: true }, context);
		await holding(ann.principal, team, async (archived, ctx) => {
			assert.deepEqual(names(archived.rows()), []);
			// Ann joins Crew: present in both.
			await store.addToGroup({ group: crew.group, person: annId, source: BY }, context);
			await shows(archived, ["Closed", "Shown"], ctx);
			// Crew's row in Pi gone: its role no longer passes Shown's Private.
			await store.unsetRole({ workspace: pi, party: crew }, context);
			await shows(archived, ["Closed"], ctx);
		});
	});

	it("is a person's or an agent's, present or inert in its workspace; off every path, denied", async () => {
		const team = await workspace(pi, "Team");
		const deploy = await workspace(team, "Deploy");
		const gone = await workspace(team, "Gone");
		await store.setArchived({ parent: team, workspace: gone, archived: true }, context);
		// Kim has a role at Deploy only: inert at Team, on her path; Dana has none.
		const kim = await person("Kim", deploy);
		const dana = await person("Dana");
		await holding(kim.principal, team, async (held) => assert.deepEqual(names(held.rows()), []));
		await refused(
			holding(dana.principal, team, async () => {}),
			"forbidden",
		);
		const agent = { kind: "worker", session: ids.session("s1") } as const;
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session: ids.session("s1") }, role: "editor", source: BY, by: BY },
			context,
		);
		// A session's agents with a role there hold it as a person does (lists admit agents by their rung).
		await holding(agent, team, async (held) => assert.deepEqual(names(held.rows()), ["Gone"]));
	});
});

describe("what the archived fold costs", () => {
	it("reads the store again only for a commit that reaches an open archived fold", async () => {
		const team = await workspace(pi, "Team");
		const other = await workspace(pi, "Other");
		const ann = await person("Ann", team);
		const kids = await workspace(team, "Kids");
		await store.setArchived({ parent: team, workspace: kids, archived: true }, context);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Kids"]);
			const reads = w.count(thingsPlugin.id("world-archived"));
			// Elsewhere: a workspace made, a person put in, a rename.
			const away = await workspace(other, "Away");
			await store.setRole({ workspace: away, party: ann.party, role: "editor", source: BY, by: BY }, context);
			await store.renameWorkspace({ workspace: other, name: "Elsewhere" }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
			// At Team and right below it, what decides no one's presence: a live child made, renamed and reporting its
			// facts, a thing made at Team and a role on it, a person given a role at a live sibling (Opus, round 8).
			const live = await workspace(team, "Live");
			await store.renameWorkspace({ workspace: live, name: "Lively" }, context);
			for (let i = 0; i < 3; i++)
				await store.setFacts(
					{ row: live, kind: ids.kind("pi.things.plain"), touchedAt: ids.epochMs(100 + i) },
					context,
				);
			const plan = await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
			await store.setRole(
				{ workspace: team, thing: plan, party: ann.party, role: "viewer", source: BY, by: BY },
				context,
			);
			const bo = await person("Bo");
			await store.setRole({ workspace: live, party: bo.party, role: "editor", source: BY, by: BY }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
			// A child archived right below Team: read again once, after the archive's commit.
			await store.setArchived({ parent: team, workspace: live, archived: true }, context);
			await shows(held, ["Kids", "Lively"], ctx);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads + 1);
		});
	});
});

describe("the archived folds, told by the writes that change them (Astra, round 8)", () => {
	it("an archived workspace deleted from its parent's open fold leaves it", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const owner = (await store.machineOwner({}, context)).person;
		const principal: P4Principal = { kind: "person", person: owner, name: "Owner" };
		await store.setArchived({ parent: team, workspace: b, archived: true }, context);
		await holding(principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["B"]);
			const parent = await ctx.get(Workspace, { workspace: team });
			await parent.removeWorkspace!({ workspace: b }, ctx);
			await shows(held, [], ctx);
		});
	});

	it("a live child's activity reports don't read its parent's archived fold again", async () => {
		const team = await workspace(pi, "Team");
		const live = await workspace(team, "Live");
		const gone = await workspace(team, "Gone");
		const ann = await person("Ann", team);
		await store.setArchived({ parent: team, workspace: gone, archived: true }, context);
		await holding(ann.principal, team, async (held) => {
			assert.deepEqual(names(held.rows()), ["Gone"]);
			const reads = w.count(thingsPlugin.id("world-archived"));
			for (let i = 0; i < 8; i++)
				await store.setFacts(
					{ row: live, kind: ids.kind("pi.things.plain"), touchedAt: ids.epochMs(123 + i) },
					context,
				);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
		});
	});

	it("an archived fold detached lets go of its observer while the World lives", async () => {
		const { w: other, engine } = await worldWithEngine(context);
		try {
			const things = await other.host.get(ThingsStore, {}, context);
			const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const team = await things.makeWorkspace(
				{ kind: ids.kind("pi.things.plain"), workspace: root, name: "Team", input: {}, by: BY },
				context,
			);
			const ann = await things.createPerson({ name: "Ann", madeBy: BY }, context);
			await things.setRole(
				{ workspace: team, party: { kind: "person", person: ann }, role: "editor", source: BY, by: BY },
				context,
			);
			const weak = await (async () => {
				const observer = { advance() {}, end() {} };
				const fold = await engine.attachArchived(
					{ workspace: team, caller: { kind: "person", person: ann } },
					observer,
				);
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
	it("reads an open archived fold once for an archive and once for a restore, though its commit asks it too", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const ann = await person("Ann", team);
		await holding(ann.principal, team, async (h, ctx) => {
			const count = () => w.count(thingsPlugin.id("world-archived"));
			let start = count();
			await store.setArchived({ parent: team, workspace: b, archived: true }, context);
			await shows(h, ["B"], ctx);
			const archived = count() - start;
			start = count();
			await store.setArchived({ parent: team, workspace: b, archived: false }, context);
			await shows(h, [], ctx);
			assert.deepEqual([archived, count() - start], [1, 1]);
		});
	});

	it("reads no archived fold again for a thing's switch: it decides nobody's presence", async () => {
		const team = await workspace(pi, "Team");
		const kid = await workspace(team, "Kid");
		const ann = await person("Ann", team);
		await store.setArchived({ parent: team, workspace: kid, archived: true }, context);
		const thing = await store.make({ kind: Board.name, name: "Board", workspace: pi, input: {}, by: BY }, context);
		await holding(ann.principal, team, async (h) => {
			assert.deepEqual(names(h.rows()), ["Kid"]);
			const start = w.count(thingsPlugin.id("world-archived"));
			await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: false }, context);
			await store.setSwitch({ workspace: team, item: { kind: "thing", thing }, shown: true }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")) - start, 0);
		});
	});
});
