// The archive list (`archived-lists.ts`, `ArchivedList`, `list-watches.ts`; target §14): the archived workspaces
// anywhere below a workspace that a restore brings back (their parent live), those a person would be present in (hidden
// or private ones only for whom is put in) and whose parent they are present or inert at, for a person present or inert
// there, the newest archived first, a page at a time; found by one seek per row, however much an archived workspace
// holds; read from the store at the list's opening and again after a commit that reaches it (the archive-family writes,
// a role row of the reader's at, above or below it, a line there moved, gone or made private, the person's groups),
// nothing read for a commit that doesn't, once per write; nobody but a person or a session's agents holds it, and a
// caller off every path to their presence is denied; an elevation counts as a row there, and its end asks the list
// again. One archived workspace's place (`ArchivedPlace`) by the same rule: its parent and name where an archive list
// shows it, one denial otherwise, live as it is restored.

import assert from "node:assert/strict";
import { StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ArchivedPlace } from "../../src/things/archived-place.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { ArchivedList } from "../../src/things/lists.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { collected } from "../until.ts";
import { Board, TestArea, TestLeaf } from "./kinds.ts";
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

const workspace = (parent: WorkspaceId, name: string, kind: string = TestArea.name) =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `where` (when given): their principal and party. */
async function person(name: string, where?: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (where !== undefined)
		await store.setRole({ workspace: ids.workspace(where), party, role: "editor", source: BY, by: BY }, context);
	const principal: PiRoamPrincipal = { kind: "person", person: id, name };
	return { principal, party };
}

/** A statement with the counters Node 26's SQLite reports (`stat`; not in Node's types yet). */
type Counted = StatementSync & { stat(counter: "vmStep"): number };

/** An archived row as the list shows it. */
type Row = { readonly workspace: WorkspaceId; readonly name: string; readonly parent: WorkspaceId };

/** The list as a page holds it, and its rows now. */
type Held = { readonly ref: Reference<typeof ArchivedList>; rows(): readonly Row[] };

/** Runs `fn` as `principal` holding `workspace`'s archive list, its list followed. */
function holding(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (held: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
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
const shows = (held: Held, expected: readonly string[], ctx: Ctx<PiRoamPrincipal>) =>
	until(
		held.ref.list,
		(list) => list !== undefined && names(list.rows).join() === expected.join(),
		within(expected.join() || "none", ctx),
	);

describe("the archive list", () => {
	it("lists the archived children the caller would be present in: a private one, or one with their None row, not", async () => {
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
		const list = (principal: PiRoamPrincipal) =>
			new Promise<readonly string[]>((resolve, reject) =>
				holding(principal, team, async (held) => resolve(names(held.rows()))).catch(reject),
			);
		assert.deepEqual(await list(ann.principal), ["Session", "Open"]);
		assert.deepEqual(await list(bo.principal), ["Session", "Hidden", "Closed", "Open"]);
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person, name: "Owner" } as const;
		assert.deepEqual(await list(owner), ["Session", "Hidden", "Closed", "Open"]);
	});

	// Astra and Opus, ERNDL-1551 step 2: an archived elevation is the caller's row at the archived place; its end
	// deletes it with no cache telling the list.
	it("shows a Private archived child its reader is elevated at, and drops it as that elevation ends", async () => {
		const team = await workspace(pi, "Team");
		const bo = await person("Bo", team);
		const closed = await workspace(team, "Closed");
		await store.setPrivate({ workspace: closed, private: true }, context);
		// Long enough for the list's first page to be read before its end, which it then waits for.
		await store.elevate({ workspace: closed, party: bo.party, until: epochPlus(epochNow(), 4_000), by: BY }, context);
		await store.setArchived({ parent: team, workspace: closed, archived: true }, context);
		await holding(bo.principal, team, async (held, ctx) => {
			let shown = false;
			await until(
				held.ref.list,
				(list) => {
					if (list !== undefined && names(list.rows).join() === "Closed") shown = true;
					return shown && list !== undefined && list.rows.length === 0;
				},
				within("Closed, then none", ctx),
			);
		});
	});

	// Astra, ERNDL-1551 step 2 round 2: an expiry told only the lists above the elevation's place, not those above its
	// agents' archived session, whose restore it would have made Private.
	it("shows a shared archived session again as the elevation outside it that a restore would bring back ends", async () => {
		const team = await workspace(pi, "Team");
		const bo = await person("Bo", team);
		const w1 = await workspace(pi, "W");
		const session = await workspace(w1, "Session");
		const agents: Party = { kind: "agent", session: sessionOf(session) };
		// Long enough for the list's first page to be read before its end, which it then waits for.
		await store.elevate({ workspace: w1, party: agents, until: epochPlus(epochNow(), 4_000), by: BY }, context);
		await store.moveWorkspace({ parent: w1, workspace: session, to: team }, context);
		// W's archive holds the elevation out: S may be shared again, then archived, and W restored while S stays so.
		await store.setArchived({ parent: pi, workspace: w1, archived: true }, context);
		await store.setPrivate({ workspace: session, private: false }, context);
		await store.setArchived({ parent: team, workspace: session, archived: true }, context);
		await store.setArchived({ parent: pi, workspace: w1, archived: false }, context);
		await holding(bo.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), [], "its restore would bring the elevation back: Private");
			await shows(held, ["Session"], ctx);
		});
	});

	it("reads the list again as the caller's groups change and as what decides access above changes", async () => {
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
			await shows(archived, ["Shown", "Closed"], ctx);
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

describe("what the archive list costs", () => {
	it("reads the store again only for a commit that reaches an open archive list", async () => {
		const team = await workspace(pi, "Team");
		const other = await workspace(pi, "Other");
		const ann = await person("Ann", team);
		const kids = await workspace(team, "Kids");
		await store.setArchived({ parent: team, workspace: kids, archived: true }, context);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Kids"]);
			const reads = w.count(thingsPlugin.id("world-archived"));
			// Elsewhere: a workspace made, the reader put in, a rename.
			const away = await workspace(other, "Away");
			await store.setRole({ workspace: away, party: ann.party, role: "editor", source: BY, by: BY }, context);
			await store.renameWorkspace({ workspace: other, name: "Elsewhere" }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
			// At Team and below it, what decides nothing the list shows: a live child made, renamed and reporting its
			// facts, a thing made at Team, another person given a role at a live child.
			const live = await workspace(team, "Live");
			await store.renameWorkspace({ workspace: live, name: "Lively" }, context);
			for (let i = 0; i < 3; i++)
				await store.setFacts({ row: live, kind: TestArea.name, touchedAt: ids.epochMs(100 + i) }, context);
			await store.make({ kind: Board.name, name: "Plan", workspace: team, input: {}, by: BY }, context);
			const bo = await person("Bo");
			await store.setRole({ workspace: live, party: bo.party, role: "editor", source: BY, by: BY }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
			// A child archived below Team: read again once, after the archive's commit.
			await store.setArchived({ parent: team, workspace: live, archived: true }, context);
			await shows(held, ["Lively", "Kids"], ctx);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads + 1);
		});
	});
});

describe("the archive lists, told by the writes that change them", () => {
	it("an archived workspace deleted leaves the open list", async () => {
		const team = await workspace(pi, "Team");
		const b = await workspace(team, "B");
		const owner = (await store.machineOwner({}, context)).person;
		const principal: PiRoamPrincipal = { kind: "person", person: owner, name: "Owner" };
		await store.setArchived({ parent: team, workspace: b, archived: true }, context);
		await holding(principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["B"]);
			const parent = await ctx.get(Workspace, { workspace: team });
			await parent.removeWorkspace!({ workspace: b }, ctx);
			await shows(held, [], ctx);
		});
	});

	it("a live child's activity reports don't read the archive list again", async () => {
		const team = await workspace(pi, "Team");
		const live = await workspace(team, "Live");
		const gone = await workspace(team, "Gone");
		const ann = await person("Ann", team);
		await store.setArchived({ parent: team, workspace: gone, archived: true }, context);
		await holding(ann.principal, team, async (held) => {
			assert.deepEqual(names(held.rows()), ["Gone"]);
			const reads = w.count(thingsPlugin.id("world-archived"));
			for (let i = 0; i < 8; i++)
				await store.setFacts({ row: live, kind: TestArea.name, touchedAt: ids.epochMs(123 + i) }, context);
			assert.equal(w.count(thingsPlugin.id("world-archived")), reads);
		});
	});

	it("an archive list detached lets go of its observer while the World lives", async () => {
		const { w: other, engine } = await worldWithEngine(context);
		try {
			const things = await other.host.get(ThingsStore, {}, context);
			const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const team = await things.makeWorkspace(
				{ kind: TestArea.name, workspace: root, name: "Team", input: {}, by: BY },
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
					{ kind: "below", workspace: team, caller: { kind: "person", person: ann } },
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

describe("an archive list reads once per write that changes it", () => {
	it("reads an open archive list once for an archive and once for a restore, though its commit asks it too", async () => {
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

	it("reads no archive list again for a thing's switch: it decides nobody's presence", async () => {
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

describe("the archive list, across the subtree", () => {
	/** Archives `workspace`, right below `parent`. */
	const archive = (parent: WorkspaceId, workspace: WorkspaceId) =>
		store.setArchived({ parent, workspace, archived: true }, context);
	/** The rows of `held` as `name in parent` (the parent named by `named`). */
	const placed = (rows: readonly Row[], named: ReadonlyMap<WorkspaceId, string>) =>
		rows.map(({ name, parent }) => `${name} in ${named.get(parent)}`);

	it("lists what a restore brings back anywhere below, the newest archived first; what is inside an archived one comes back with it", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const mono = await workspace(team, "Mono");
		const feature = await workspace(mono, "Feature");
		const fix = await workspace(feature, "Fix", TestLeaf.name);
		const old = await workspace(mono, "Old");
		const a = await workspace(old, "A", TestLeaf.name);
		const b = await workspace(old, "B", TestLeaf.name);
		const early = await workspace(old, "Early", TestLeaf.name);
		const named = new Map([
			[team, "Team"],
			[mono, "Mono"],
			[feature, "Feature"],
			[old, "Old"],
		]);
		// Fix two levels below Mono; Early archived on its own, then Old with A and B.
		await archive(feature, fix);
		await archive(old, early);
		await archive(mono, old);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(placed(held.rows(), named), ["Old in Mono", "Fix in Feature"]);
			const [first, second] = held.ref.list.value.rows;
			assert.ok(first!.archivedAt > second!.archivedAt);
			// B restored through Mono: Old comes back with it; A (Old's archive) and Early (its own) are what a restore
			// brings back now, below Old.
			await store.setArchived({ parent: mono, workspace: b, archived: false }, context);
			await until(
				held.ref.list,
				(list) => list !== undefined && placed(list.rows, named).join() === "A in Old,Early in Old,Fix in Feature",
				within("B restored", ctx),
			);
			assert.deepEqual(
				held.rows().map(({ workspace }) => workspace),
				[a, early, fix],
			);
		});
		// Mono's list is its part of Team's; Feature's has Fix only.
		await holding(ann.principal, mono, async (held) => assert.deepEqual(names(held.rows()), ["A", "Early", "Fix"]));
		await holding(ann.principal, feature, async (held) => assert.deepEqual(names(held.rows()), ["Fix"]));
	});

	it("leaves out one whose parent the reader doesn't stand at, though a restore would give them a role there", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const bo = await person("Bo");
		const secret = await workspace(team, "Secret");
		await store.setPrivate({ workspace: secret, private: true }, context);
		await store.setRole({ workspace: secret, party: bo.party, role: "editor", source: BY, by: BY }, context);
		const hers = await workspace(secret, "Hers", TestLeaf.name);
		await store.setRole({ workspace: hers, party: ann.party, role: "editor", source: BY, by: BY }, context);
		const live = await workspace(secret, "Live", TestLeaf.name);
		const open = await workspace(team, "Open", TestLeaf.name);
		await archive(secret, hers);
		await archive(team, open);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Open"]);
			// Ann put into Live: inert at Secret, Hers' parent, now.
			await store.setRole({ workspace: live, party: ann.party, role: "editor", source: BY, by: BY }, context);
			await shows(held, ["Open", "Hers"], ctx);
			await store.unsetRole({ workspace: live, party: ann.party }, context);
			await shows(held, ["Open"], ctx);
			// Ann put into Secret: present there.
			await store.setRole({ workspace: secret, party: ann.party, role: "viewer", source: BY, by: BY }, context);
			await shows(held, ["Open", "Hers"], ctx);
			await store.unsetRole({ workspace: secret, party: ann.party }, context);
			await shows(held, ["Open"], ctx);
		});
		await holding(bo.principal, secret, async (held) => assert.deepEqual(names(held.rows()), ["Hers"]));
	});

	it("follows a place holding archived ones moved out, and one removed", async () => {
		const team = await workspace(pi, "Team");
		const other = await workspace(pi, "Other");
		const ann = await person("Ann", team);
		const mono = await workspace(team, "Mono");
		const fix = await workspace(mono, "Fix", TestLeaf.name);
		const docs = await workspace(team, "Docs");
		const draft = await workspace(docs, "Draft", TestLeaf.name);
		await archive(mono, fix);
		await archive(docs, draft);
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Draft", "Fix"]);
			await store.moveWorkspace({ parent: team, workspace: mono, to: other }, context);
			await shows(held, ["Draft"], ctx);
			await store.removeWorkspace({ workspace: docs }, context);
			await shows(held, [], ctx);
		});
	});

	it("pages the newest archived first, with more", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const mono = await workspace(team, "Mono");
		const made: string[] = [];
		for (let i = 0; i < 55; i++) {
			const session = await workspace(mono, `S${i}`, TestLeaf.name);
			await archive(mono, session);
			made.unshift(`S${i}`);
		}
		await holding(ann.principal, team, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), made.slice(0, 50));
			assert.equal(held.ref.list.value.moreAfter, true);
			await held.ref.more(ctx);
			await shows(held, made, ctx);
		});
	});

	it("seeks past an archived workspace's subtree, however much it holds", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const big = await workspace(team, "Big");
		for (let i = 0; i < 200; i++) {
			const session = await workspace(big, `S${i}`, TestLeaf.name);
			// Every fourth archived on its own first: archived lines inside, of several archives.
			if (i % 4 === 0) await archive(big, session);
		}
		const small = await workspace(team, "Small", TestLeaf.name);
		await archive(team, big);
		await archive(team, small);
		const seeks = () => w.count(thingsPlugin.id("archived-seeks"));
		const start = seeks();
		await holding(ann.principal, team, async (held) => assert.deepEqual(names(held.rows()), ["Small", "Big"]));
		// Big's 200 archived lines are four seeks' worth: the first seek meets Big (Small before or after it), the second
		// starts past Big's subtree.
		assert.ok(seeks() - start <= 2, `${seeks() - start} seeks`);
	});

	it("leaves out a session its restore makes Private to a reader with a role from above (its agents' row outside coming back)", async () => {
		const project = await workspace(pi, "Project");
		const reader = await person("Reader", project);
		const session = await workspace(project, "Sensitive session", "test.session");
		const elsewhere = await workspace(pi, "Elsewhere");
		await store.setRole(
			{
				workspace: elsewhere,
				party: { kind: "agent", session: ids.session(session) },
				role: "editor",
				source: BY,
				by: BY,
			},
			context,
		);
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: true }, context);
		await store.setPrivate({ workspace: session, private: false }, context);
		await store.setArchived({ parent: project, workspace: session, archived: true }, context);
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: false }, context);
		let listed: readonly string[] = [];
		await holding(reader.principal, pi, async (held) => {
			listed = names(held.rows());
		});
		await store.setArchived({ parent: project, workspace: session, archived: false }, context);
		assert.equal(
			(await store.workspaces.one.page({ workspace: session }, 1, context)).items[0]?.private,
			true,
			"the restored session became Private",
		);
		await refused(
			w.host.root(
				async (ctx) => {
					await ctx.get(Workspace, { workspace: session });
				},
				context,
				{ principal: reader.principal },
			),
			"forbidden",
		);
		assert.deepEqual(listed, [], "no row to someone denied at the restored session");
	});

	it("follows what a restore would give as the place of its agents' row outside is restored, archived and removed", async () => {
		const project = await workspace(pi, "Project");
		const reader = await person("Reader", project);
		const session = await workspace(project, "Sensitive session", "test.session");
		const elsewhere = await workspace(pi, "Elsewhere");
		const agents = { kind: "agent", session: ids.session(session) } as const;
		await store.setRole({ workspace: elsewhere, party: agents, role: "editor", source: BY, by: BY }, context);
		// Elsewhere archived first: the agents' row there is its archive's, so restoring the session leaves it out.
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: true }, context);
		await store.setPrivate({ workspace: session, private: false }, context);
		await store.setArchived({ parent: project, workspace: session, archived: true }, context);
		// The project's list: Elsewhere is outside it, so only what the list depended on asks it.
		await holding(reader.principal, project, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["Sensitive session"]);
			// Elsewhere restored: the row takes the session's archive, and would come back with it, live outside.
			await store.setArchived({ parent: pi, workspace: elsewhere, archived: false }, context);
			await shows(held, [], ctx);
			// Archived again: the row stays the session's, at a place that stays out.
			await store.setArchived({ parent: pi, workspace: elsewhere, archived: true }, context);
			await shows(held, ["Sensitive session"], ctx);
			await store.setArchived({ parent: pi, workspace: elsewhere, archived: false }, context);
			await shows(held, [], ctx);
			// Removed: nowhere for the row to come back to.
			await store.removeWorkspace({ workspace: elsewhere }, context);
			await shows(held, ["Sensitive session"], ctx);
		});
	});

	it("seeks past a subtree without visiting its lines in SQLite: one range from where the last seek ended", async () => {
		const skipped = async (count: number) => {
			const team = await workspace(pi, `P${count}`);
			const ann = await person(`Ann${count}`, team);
			const big = await workspace(team, "Big");
			for (let i = 0; i < count; i++) await workspace(big, `S${i}`, TestLeaf.name);
			await store.setArchived({ parent: team, workspace: big, archived: true }, context);
			const steps: number[] = [];
			const all = StatementSync.prototype.all;
			const spy = mock.method(
				StatementSync.prototype,
				"all",
				function (this: Counted, ...args: Parameters<typeof all>) {
					const before = this.stat("vmStep");
					const result = all.call(this, ...args);
					if (
						this.sourceSQL.includes("pi.things.workspaces") &&
						this.sourceSQL.includes('"pathText" >= ?') &&
						this.sourceSQL.includes("ORDER BY")
					)
						steps.push(this.stat("vmStep") - before);
					return result;
				},
			);
			try {
				await holding(ann.principal, team, async (held) => assert.deepEqual(names(held.rows()), ["Big"]));
			} finally {
				spy.mock.restore();
			}
			assert.equal(steps.length, 2);
			// The second seek, empty, starts right past Big's subtree: its cost doesn't grow with what it holds.
			return steps[1]!;
		};
		const small = await skipped(64);
		const large = await skipped(256);
		assert.ok(
			large <= small + 10,
			`empty second seek cost ${small} VM instructions after 64 descendants, ${large} after 256`,
		);
	});

	it("reads the reader's role rows at the rows found with one statement, also for a group member", async () => {
		const project = await workspace(pi, "Project");
		const reader = await person("Reader", project);
		assert.equal(reader.party.kind, "person");
		const crew = {
			kind: "group",
			group: await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context),
		} as const;
		await store.addToGroup({ group: crew.group, person: reader.party.person, source: BY }, context);
		// Each Private: the reader stands there only by the rows read at it, every one of them needed.
		for (let i = 0; i < 51; i++) {
			const kid = await workspace(project, `S${i}`);
			await store.setPrivate({ workspace: kid, private: true }, context);
			for (const party of [reader.party, crew])
				await store.setRole({ workspace: kid, party, role: "viewer", source: BY, by: BY }, context);
			await store.setArchived({ parent: project, workspace: kid, archived: true }, context);
		}
		const all = StatementSync.prototype.all;
		let calls = 0;
		const spy = mock.method(
			StatementSync.prototype,
			"all",
			function (this: StatementSync, ...args: Parameters<typeof all>) {
				// The read of the reader's rows at the rows found (by place and party).
				if (this.sourceSQL.includes("pi.things.roles") && this.sourceSQL.includes('t."at" IN')) calls++;
				return all.call(this, ...args);
			},
		);
		try {
			await holding(reader.principal, pi, async (held) => assert.equal(held.rows().length, 50));
		} finally {
			spy.mock.restore();
		}
		assert.equal(calls, 1, "one statement, not one per page of matching role rows");
	});

	/**
	 * A session archived in Project, its agents given a role at Elsewhere, outside it, held out by Elsewhere's archive
	 * and taking the session's once Elsewhere is restored: a restore of the session would make it Private.
	 */
	async function openOutside() {
		const project = await workspace(pi, "Project");
		const reader = await person("Reader", project);
		const session = await workspace(project, "Sensitive session", "test.session");
		const elsewhere = await workspace(pi, "Elsewhere");
		const agents = { kind: "agent", session: ids.session(session) } as const;
		await store.setRole({ workspace: elsewhere, party: agents, role: "editor", source: BY, by: BY }, context);
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: true }, context);
		await store.setPrivate({ workspace: session, private: false }, context);
		await store.setArchived({ parent: project, workspace: session, archived: true }, context);
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: false }, context);
		return { project, reader, session, elsewhere, agents };
	}

	it("is not read again for a rename or the facts of a place its agents' row sits at", async () => {
		const { project, reader, elsewhere } = await openOutside();
		await holding(reader.principal, project, async (held) => {
			assert.deepEqual(names(held.rows()), []);
			const count = () => w.count(thingsPlugin.id("world-archived"));
			const start = count();
			await store.renameWorkspace({ workspace: elsewhere, name: "Renamed" }, context);
			await store.setFacts({ row: elsewhere, kind: TestArea.name, touchedAt: ids.epochMs(100) }, context);
			assert.equal(count() - start, 0);
		});
	});

	it("leaves a row an archive holds out as it is when it is unset (only archive, restore and removal write one): open and fresh lists agree", async () => {
		const { project, reader, session, elsewhere, agents } = await openOutside();
		const principal: PiRoamPrincipal = {
			kind: "person",
			person: (await store.machineOwner({}, context)).person,
			name: "Owner",
		};
		await holding(reader.principal, project, async (held) => {
			assert.deepEqual(names(held.rows()), []);
			await w.host.root(
				async (ctx) => {
					const place = await ctx.get(Workspace, { workspace: elsewhere });
					await place.unsetRole!({ party: agents }, ctx);
				},
				context,
				{ principal },
			);
			await holding(reader.principal, pi, async (fresh) => assert.deepEqual(names(fresh.rows()), []));
			assert.deepEqual(names(held.rows()), [], "the project's open list agrees with a new read");
		});
		// The row is still there: the session's restore brings it back, live outside, and makes the session Private.
		await store.setArchived({ parent: project, workspace: session, archived: false }, context);
		assert.equal((await store.workspaces.one.page({ workspace: session }, 1, context)).items[0]?.private, true);
	});

	it("reads the rows naming its rows' agents a page at a time: one statement per hundred rows", async () => {
		const project = await workspace(pi, "Project");
		const reader = await person("Reader", project);
		const session = await workspace(project, "Session", "test.session");
		const elsewhere = await workspace(pi, "Elsewhere");
		const agents = { kind: "agent", session: ids.session(session) } as const;
		for (let i = 0; i < 101; i++) {
			const thing = await store.make(
				{ kind: Board.name, workspace: elsewhere, name: `Plan${i}`, input: {}, by: BY },
				context,
			);
			await store.setRole(
				{ workspace: elsewhere, thing, party: agents, role: "viewer", source: BY, by: BY },
				context,
			);
		}
		await store.setArchived({ parent: pi, workspace: elsewhere, archived: true }, context);
		await store.setPrivate({ workspace: session, private: false }, context);
		await store.setArchived({ parent: project, workspace: session, archived: true }, context);
		const all = StatementSync.prototype.all;
		const sql: string[] = [];
		const spy = mock.method(
			StatementSync.prototype,
			"all",
			function (this: StatementSync, ...args: Parameters<typeof all>) {
				if (this.sourceSQL.includes("pi.things.roles") && !this.sourceSQL.includes('t."at" IN'))
					sql.push(this.sourceSQL);
				return all.call(this, ...args);
			},
		);
		try {
			await holding(reader.principal, project, async (held) => assert.deepEqual(names(held.rows()), ["Session"]));
		} finally {
			spy.mock.restore();
		}
		// 101 rows, a page binding one agent's key: pages of a hundred rows (Chord's `rows`), two statements.
		assert.equal(sql.length, 2, sql.join("\n"));
	});
});

describe("one archived workspace's place", () => {
	/** Runs `fn` as `principal` holding archived workspace `workspace`'s place. */
	const placing = (
		principal: PiRoamPrincipal,
		workspace: WorkspaceId,
		fn: (place: Reference<typeof ArchivedPlace>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
	) => w.host.root(async (ctx) => fn(await ctx.get(ArchivedPlace, { workspace }), ctx), context, { principal });

	/** What `principal` learns of `workspace`'s place: its name and parent, or `"denied"` (refused `forbidden`). */
	async function placeOf(principal: PiRoamPrincipal, workspace: WorkspaceId): Promise<string> {
		let found = "denied";
		try {
			await placing(principal, workspace, async (place) => {
				found = `${place.name.value} in ${place.parent.value}`;
			});
		} catch (error) {
			await refused(Promise.reject(error), "forbidden");
		}
		return found;
	}

	it("answers its parent and name where an archive list shows it, one denial for every other case", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const open = await workspace(team, "Open");
		const hidden = await workspace(team, "Hidden");
		await store.setRole({ workspace: hidden, party: ann.party, role: "none", source: BY, by: BY }, context);
		const old = await workspace(team, "Old");
		const inside = await workspace(old, "Inside", TestLeaf.name);
		const live = await workspace(team, "Live");
		await store.setArchived({ parent: old, workspace: inside, archived: true }, context);
		for (const each of [open, hidden, old]) {
			await store.setArchived({ parent: team, workspace: each, archived: true }, context);
		}
		const dana = await person("Dana");
		assert.deepEqual(
			[
				await placeOf(ann.principal, open),
				await placeOf(ann.principal, hidden),
				await placeOf(ann.principal, inside),
				await placeOf(ann.principal, live),
				await placeOf(ann.principal, ids.workspace("w-nothing")),
				await placeOf(dana.principal, open),
			],
			[`Open in ${team}`, "denied", "denied", "denied", "denied", "denied"],
			"an archived workspace's place only where an archive list shows it",
		);
	});

	it("lets a session's agents in as a person, never the server", async () => {
		const team = await workspace(pi, "Team");
		const gone = await workspace(team, "Gone");
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session: ids.session("s1") }, role: "editor", source: BY, by: BY },
			context,
		);
		await store.setArchived({ parent: team, workspace: gone, archived: true }, context);
		const agent = { kind: "worker", session: ids.session("s1") } as const;
		assert.equal(await placeOf(agent, gone), `Gone in ${team}`);
		await refused(
			w.host.root(async (ctx) => {
				await ctx.get(ArchivedPlace, { workspace: gone });
			}, context),
			"forbidden",
		);
	});

	it("denies its holder once it is restored", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const old = await workspace(team, "Old");
		await store.setArchived({ parent: team, workspace: old, archived: true }, context);
		await placing(ann.principal, old, async (place, ctx) => {
			assert.equal(place.parent.value, team);
			await store.setArchived({ parent: team, workspace: old, archived: false }, context);
			await until(
				place.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("denied once restored", ctx),
			);
		});
	});
});
