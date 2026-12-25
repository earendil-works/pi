// What a person's Selection of things holds, change by change (target §14, "Selections"; the rule is target §11's: a
// role on a thing where it lives that gives them a tick of its kind). One case per change that gives or takes a thing,
// both ways, each checked as the store's write answers: the open list has the change by then, told in the write's own
// commit, and equals the rows of a Selection opened then. What a row may tell of the places the person isn't present
// in: the id opening it takes, against what every other read tells them. What it costs: a role row reaches the views of
// those it names alone, a role on one thing its one row, and neither an owner's Selection nor one of workspaces reads a
// thing's role rows. Random writes of all these against the reference: `selection-oracle.test.ts`; who may hold a
// Selection, and its paging: `selection-list.test.ts`.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type GroupId,
	type KindName,
	NO_TIME,
	type Party,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type Role,
	type Selection,
	type Source,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { WORLD_ROLE_WALKS } from "../../src/things/access-rules.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_KIND } from "../../src/things/contract.ts";
import { thingsList } from "../../src/things/list-rows.ts";
import { NOT_ASKED } from "../../src/things/locate.ts";
import { locatedOf, placedOf } from "../../src/things/located.ts";
import type { SelectionRow } from "../../src/things/selection-spec.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine, SelectionViewer } from "../../src/things/world.ts";
import type { ViewHold } from "../../src/things/world-views.ts";
import {
	Borrower,
	ByPlace,
	ByWhere,
	Draft,
	Lent,
	Page,
	PagesHere,
	Policed,
	Starred,
	ThingsBelow,
	Tool,
} from "../plugins/shelf/contract.ts";
import { eventually } from "../until.ts";
import { DEVICES, Device, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { LAMP, LAMP_HOLDS, Lamp, resetLamp } from "./lamp.ts";
import { PlacesBelow, PlacesByPlace, SHELF, SHELF_PLUGIN, shelfFacet } from "./shelf.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let admin: string;
let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
/** Team, below Pi; Project in it, holding a session; Desk in it, holding no workspace; Attic beside Team. */
let team: WorkspaceId;
let project: WorkspaceId;
let session: WorkspaceId;
let desk: WorkspaceId;
let attic: WorkspaceId;
let kim: Party & { readonly kind: "person" };
let crew: GroupId;
/** The holds a case opened, let go of at its end. */
let holds: ViewHold[];

/** A person nobody gave anything. */
const person = async (name: string): Promise<Party & { readonly kind: "person" }> => ({
	kind: "person",
	person: await store.createPerson({ name, madeBy: BY }, context),
});
const place = (parent: WorkspaceId, name: string, kind: KindName = TestArea.name) =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);
const thing = (at: WorkspaceId, name: string, kind: KindName = Page.name) =>
	store.make({ kind, workspace: at, name, input: {}, by: BY }, context);
/** Gives `party` `role` at `workspace`, or on `on` there. */
const give = (party: Party, role: Role, workspace: WorkspaceId, on?: ThingId, extras: readonly string[] = []) =>
	store.setRole(
		{ workspace, ...(on === undefined ? {} : { thing: on }), party, role, extras: [...extras], source: BY, by: BY },
		context,
	);
/** Takes `party`'s row at `workspace`, or on `on` there. */
const take = (party: Party, workspace: WorkspaceId, on?: ThingId) =>
	store.unsetRole({ workspace, ...(on === undefined ? {} : { thing: on }), party }, context);
const crewParty = (): Party => ({ kind: "group", group: crew });

/** The things below a workspace of the kinds implementing the device interface. */
const Devices = plugin("test").selection("devices", {
	kinds: { implementing: Device },
	depth: "everything",
	sort: [{ by: "name", dir: "asc" }],
});

/** Starts a case's world with `more` loaded beside the shelf and the lamp: its places, Kim and the Crew. */
async function start(more: readonly PluginFacet<PiRoamPrincipal>[] = []): Promise<void> {
	({ w, engine } = await worldWithEngine(context, [SHELF, LAMP, ...more], { admin: { folder: admin } }));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	team = await place(pi, "Team");
	project = await place(team, "Project");
	session = await place(project, "Session", TestSession.name);
	desk = await place(team, "Desk");
	attic = await place(pi, "Attic");
	kim = await person("Kim");
	crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
	holds = [];
}

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	resetLamp();
	await start();
});

afterEach(async () => {
	for (const hold of holds) hold.detach();
	await w.close(context);
	await rm(admin, { recursive: true, force: true });
});

/** An open Selection as one screen has it. */
type Open = {
	/** Its rows as its screen was told them, projected as told. */
	readonly rows: () => readonly SelectionRow[];
	/** Their names, in order. */
	readonly names: () => string;
	/** How often it was told a change. */
	readonly told: () => number;
	readonly hold: ViewHold;
};

/** Opens `selection` under `workspace` as `viewer`, as `SelectionList`'s source does. */
async function opened(
	selection: Pick<Selection, "name">,
	workspace: WorkspaceId,
	viewer: SelectionViewer = kim,
): Promise<Open> {
	let rows: SelectionRow[] = [];
	let told = 0;
	const hold: ViewHold = (await engine.attachView(
		{ selection: selection.name, viewer, workspace },
		{
			advance: (call) => {
				if (call.kind !== "value") return;
				told++;
				for (const op of call.ops) {
					// A view tells its rows whole, or one splice (`ViewOp`).
					if (op[0] === "r") rows = (op[1] as typeof hold.value).map((ref) => hold.project(ref));
					else if (op[0] === "p") rows.splice(op[2], op[3], ...op[4].map((ref) => hold.project(ref)));
				}
			},
			end: () => {},
		},
	))!;
	rows = hold.value.map((ref) => hold.project(ref));
	holds.push(hold);
	return { rows: () => rows, names: () => rows.map(({ name }) => name).join(), told: () => told, hold };
}

/** What a Selection opened now shows, by the spec and viewer of `open`: its rows built from nothing. */
function anew({ hold }: Open): SelectionRow[] {
	const view = engine.views.open("anew", hold.view.spec);
	const rows = view.rows.map((ref) => view.project(ref));
	engine.views.close(view);
	return rows;
}

/**
 * One change both ways: `open`'s names before, after `given` and after `taken` (each as its write answers), its rows
 * those of a Selection opened then.
 */
async function bothWays(
	open: Open,
	before: string,
	[given, after]: readonly [() => Promise<unknown>, string],
	[taken, back]: readonly [() => Promise<unknown>, string] = [async () => {}, after],
): Promise<void> {
	assert.equal(open.names(), before, "before");
	await given();
	assert.equal(open.names(), after, "once given");
	assert.deepEqual(open.rows(), anew(open), "as opened after the first change");
	await taken();
	assert.equal(open.names(), back, "once taken");
	assert.deepEqual(open.rows(), anew(open), "as opened after the second change");
}

describe("a person's Selection of things: a role", () => {
	it("holds the things their role at the place lets them in on: each kind from its own rung, none that is agents' alone", async () => {
		for (const [name, kind] of [
			["a page", Page.name],
			["b policed", Policed.name],
			["c draft", Draft.name],
			["d lent", Lent.name],
			["e tool", Tool.name],
		] as const)
			await thing(desk, name, kind);
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"",
			[() => give(kim, "viewer", team), "a page"],
			[() => give(kim, "participant", team), "a page,b policed"],
		);
		// Viewer to Editor and back: the draft's lowest tick is Editor's.
		await bothWays(
			open,
			"a page,b policed",
			[() => give(kim, "editor", team), "a page,b policed,c draft"],
			[() => give(kim, "viewer", team), "a page"],
		);
		await bothWays(
			open,
			"a page",
			[() => give(kim, "admin", team), "a page,b policed,c draft,d lent"],
			[() => take(kim, team), ""],
		);
	});

	it("follows a role given and taken at a place holding workspaces, at one holding none, and in a session", async () => {
		await thing(project, "in project");
		await thing(session, "in session");
		await thing(desk, "on desk");
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"",
			[() => give(kim, "viewer", project), "in project,in session"],
			[() => take(kim, project), ""],
		);
		await bothWays(open, "", [() => give(kim, "viewer", desk), "on desk"], [() => take(kim, desk), ""]);
		await bothWays(open, "", [() => give(kim, "viewer", session), "in session"], [() => take(kim, session), ""]);
	});

	it("loses the things of a place with a None there, and gets them back without it", async () => {
		await thing(project, "in project");
		await thing(session, "in session");
		await thing(desk, "on desk");
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		const all = "in project,in session,on desk";
		await bothWays(open, all, [() => give(kim, "none", project), "on desk"], [() => take(kim, project), all]);
		await bothWays(open, all, [() => give(kim, "none", desk), "in project,in session"], [() => take(kim, desk), all]);
	});

	it("loses one thing with a None on it, and gets it back without it", async () => {
		const page = await thing(project, "page");
		await thing(project, "other");
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"other,page",
			[() => give(kim, "none", project, page), "other"],
			[() => take(kim, project, page), "other,page"],
		);
	});

	it("holds one thing by a role on it alone, in a place they aren't present in, as `ThingPlace` answers for it", async () => {
		const page = await thing(project, "page");
		await thing(project, "other");
		const draft = await thing(project, "draft", Draft.name);
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"",
			[() => give(kim, "viewer", project, page), "page"],
			[() => take(kim, project, page), ""],
		);
		// The role on the thing is what its ticks are read by: a Viewer isn't let in on a draft, an Editor is.
		await bothWays(
			open,
			"",
			[() => give(kim, "viewer", project, draft), ""],
			[() => give(kim, "editor", project, draft), "draft"],
		);
	});

	it("keeps an Admin from above past a None on the place, on the thing, and Private", async () => {
		const page = await thing(project, "page");
		await give(kim, "admin", team);
		const open = await opened(ThingsBelow, team);
		await give(kim, "none", project);
		await give(kim, "none", project, page);
		await store.setPrivate({ workspace: project, private: true }, context);
		assert.equal(open.names(), "page");
		await give(kim, "editor", team);
		assert.equal(open.names(), "", "no longer Admin from above: the None rows and Private hold");
	});

	it("follows a plugin role given and taken, beside a rung that doesn't let them in", async () => {
		await thing(desk, "lent", Lent.name);
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"",
			[() => give(kim, "viewer", desk, undefined, [Borrower.name]), "lent"],
			[() => give(kim, "viewer", desk), ""],
		);
	});

	it("follows an elevation given and taken back: Admin there and below, past Private", async () => {
		await thing(project, "page");
		await thing(session, "draft", Draft.name);
		await store.setPrivate({ workspace: project, private: true }, context);
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		await bothWays(
			open,
			"",
			[() => store.elevate({ workspace: project, party: kim, until: NO_TIME, by: BY }, context), "draft,page"],
			[() => store.takeBack({ workspace: project, party: kim }, context), ""],
		);
	});
});

describe("a person's Selection of things: their groups", () => {
	it("follows a membership given and taken, and the group removed", async () => {
		const page = await thing(project, "page");
		await thing(desk, "on desk");
		await give(crewParty(), "viewer", team);
		const open = await opened(ThingsBelow, team);
		const join = () => store.addToGroup({ group: crew, person: kim.person, source: BY }, context);
		await bothWays(
			open,
			"",
			[join, "on desk,page"],
			[() => store.removeFromGroup({ group: crew, person: kim.person, source: BY }, context), ""],
		);
		await join();
		await take(crewParty(), team);
		await give(crewParty(), "viewer", project, page);
		assert.equal(open.names(), "page", "through the group's role on the one thing");
		await store.removeGroup({ workspace: pi, group: crew }, context);
		assert.equal(open.names(), "", "the group gone");
		assert.deepEqual(open.rows(), anew(open));
	});

	it("follows the group's role at a place, on a thing, and its None", async () => {
		const page = await thing(project, "page");
		await store.addToGroup({ group: crew, person: kim.person, source: BY }, context);
		const open = await opened(ThingsBelow, team);
		await bothWays(open, "", [() => give(crewParty(), "viewer", team), "page"], [() => take(crewParty(), team), ""]);
		await bothWays(
			open,
			"",
			[() => give(crewParty(), "viewer", project, page), "page"],
			[() => take(crewParty(), project, page), ""],
		);
		await give(crewParty(), "viewer", team);
		await bothWays(
			open,
			"page",
			[() => give(crewParty(), "none", project), ""],
			[() => take(crewParty(), project), "page"],
		);
	});
});

describe("a person's Selection of things: Private, an owner", () => {
	it("loses the things of a place made Private and below it, and gets them back: a place above, one holding none, a session", async () => {
		await thing(project, "in project");
		await thing(session, "in session");
		await thing(desk, "on desk");
		await give(kim, "viewer", pi);
		const open = await opened(ThingsBelow, team);
		const all = "in project,in session,on desk";
		const turned = (workspace: WorkspaceId, on: boolean) => () =>
			store.setPrivate({ workspace, private: on }, context);
		for (const [at, left] of [
			[team, ""],
			[project, "on desk"],
			[desk, "in project,in session"],
			[session, "in project,on desk"],
		] as const)
			await bothWays(open, all, [turned(at, true), left], [turned(at, false), all]);
	});

	it("holds every kind's things with the owner flag, and only their own without it", async () => {
		await thing(project, "draft", Draft.name);
		await thing(session, "page");
		await thing(desk, "tool", Tool.name);
		await store.setPrivate({ workspace: project, private: true }, context);
		await thing(desk, "seen");
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		const flag = (owner: boolean) => () => store.setOwner({ person: kim.person, owner }, context);
		await bothWays(open, "seen", [flag(true), "draft,page,seen"], [flag(false), "seen"]);
	});
});

describe("a person's Selection of things: moves, makes, archives", () => {
	it("follows a thing made, moved out of what they see and back, and removed", async () => {
		await give(kim, "viewer", desk);
		await give(kim, "viewer", team);
		await store.setPrivate({ workspace: project, private: true }, context);
		const open = await opened(ThingsBelow, team);
		const page = await thing(desk, "page");
		assert.equal(open.names(), "page", "made");
		const move = (from: WorkspaceId, to: WorkspaceId) => () =>
			store.move({ workspace: to, from, thing: page }, context);
		await bothWays(open, "page", [move(desk, project), ""], [move(project, desk), "page"]);
		// Out of the Selection's workspace, where they see it no more than here.
		await bothWays(open, "page", [move(desk, attic), ""], [move(attic, desk), "page"]);
		await store.remove({ workspace: desk, thing: page }, context);
		assert.equal(open.names(), "", "removed");
	});

	it("follows a thing they have a role on alone wherever it moves", async () => {
		const page = await thing(desk, "page");
		await give(kim, "viewer", desk, page);
		const open = await opened(ByPlace, team);
		assert.deepEqual(
			open.rows().map(({ parent }) => parent),
			[desk],
		);
		await store.move({ workspace: project, from: desk, thing: page }, context);
		assert.deepEqual(
			open.rows().map(({ name, parent }) => [name, parent]),
			[["page", project]],
		);
		assert.deepEqual(open.rows(), anew(open));
	});

	it("follows a place moved under one they see and back, its things and those below it with it", async () => {
		await thing(project, "in project");
		await thing(session, "in session");
		await give(kim, "viewer", team);
		const vault = await place(team, "Vault");
		await store.setPrivate({ workspace: vault, private: true }, context);
		const open = await opened(ThingsBelow, team);
		const move = (parent: WorkspaceId, to: WorkspaceId) => () =>
			store.moveWorkspace({ parent, workspace: project, to }, context);
		const all = "in project,in session";
		await bothWays(open, all, [move(team, vault), ""], [move(vault, team), all]);
		await bothWays(open, all, [move(team, attic), ""], [move(attic, team), all]);
	});

	it("follows an archive and its restore, of a place with what is below it and of a session, and a removal", async () => {
		await thing(project, "in project");
		await thing(session, "in session");
		await thing(desk, "on desk");
		await give(kim, "viewer", team);
		const open = await opened(ThingsBelow, team);
		const archived = (parent: WorkspaceId, workspace: WorkspaceId, on: boolean) => () =>
			store.setArchived({ parent, workspace, archived: on }, context);
		const all = "in project,in session,on desk";
		await bothWays(open, all, [archived(team, project, true), "on desk"], [archived(team, project, false), all]);
		await bothWays(
			open,
			all,
			[archived(project, session, true), "in project,on desk"],
			[archived(project, session, false), all],
		);
		await store.removeWorkspace({ workspace: project }, context);
		assert.equal(open.names(), "on desk", "removed with what was below it");
		assert.deepEqual(open.rows(), anew(open));
	});

	// A row is looked for by the order it had, and nobody can read an archived session's name any more, an owner neither.
	it("takes the things of an archived session out of a Selection grouped by place, a person's and an owner's", async () => {
		await give(kim, "viewer", team);
		const sessions: WorkspaceId[] = [];
		// Enough rows that one is looked for by its order, not passed over with every other.
		for (let i = 0; i < 24; i++) {
			const at = await place(project, `n${i}`, TestSession.name);
			sessions.push(at);
			await thing(at, `t${i}`);
		}
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person } as const;
		for (const viewer of [kim, owner, { kind: "server" } as const]) {
			const open = await opened(ByPlace, team, viewer);
			const gone = sessions.pop()!;
			const things = () => open.rows().filter(({ parent }) => parent === gone).length;
			assert.equal(things(), 1);
			await store.setArchived({ parent: project, workspace: gone, archived: true }, context);
			assert.equal(things(), 0, `the archived session's thing, in a ${viewer.kind}'s list`);
			assert.deepEqual(open.rows(), anew(open));
		}
	});
});

describe("a person's Selection of things: the kinds and device policy", () => {
	it("follows a kind's plugin removed and back, and reloaded with its tick at another rung", async () => {
		await thing(desk, "page");
		await thing(desk, "policed", Policed.name);
		await give(kim, "participant", team);
		const open = await opened(ThingsBelow, team);
		assert.equal(open.names(), "page,policed");
		const reloaded = async (options: Parameters<typeof shelfFacet>[0], names: string) => {
			await w.reload(SHELF_PLUGIN, context, shelfFacet(options));
			await eventually(open.names, (now) => now === names);
			assert.deepEqual(open.rows(), anew(open));
		};
		await reloaded({ kinds: false }, "");
		await reloaded({}, "page,policed");
		await reloaded({ page: "editor" }, "policed");
		await reloaded({}, "page,policed");
	});

	it("of the kinds implementing an interface: holds those a role gives a tick of, follows roles, a move and a kind's plugin", async () => {
		await w.close(context);
		const lists = {
			name: ids.plugin("test-devices-list"),
			facet: defineFacet((host) => serveSelections(host, [Devices])),
		};
		await start([DEVICES, REMOTE, lists]);
		await thing(desk, "a page beside it");
		const input = { address: { host: "far" } };
		const remote = await store.make({ kind: Remote.name, workspace: desk, name: "remote", input, by: BY }, context);
		await give(kim, "viewer", team);
		const open = await opened(Devices, team);
		// The interface's Use is a Participant's.
		await bothWays(
			open,
			"",
			[() => give(kim, "participant", team), "remote"],
			[() => give(kim, "none", desk, remote), ""],
		);
		await bothWays(
			open,
			"",
			[() => take(kim, desk, remote), "remote"],
			[() => store.move({ workspace: attic, from: desk, thing: remote }, context), ""],
		);
		await store.move({ workspace: project, from: attic, thing: remote }, context);
		for (const [facet, names] of [
			[NO_REMOTE, ""],
			[REMOTE.facet, "remote"],
		] as const) {
			await w.reload(REMOTE.name, context, facet);
			await eventually(open.names, (now) => now === names);
			assert.deepEqual(open.rows(), anew(open));
		}
	});

	/** Writes the device policy's file with `kinds`. */
	const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

	it("loses the things device policy holds back, and gets them back once it relaxes", async () => {
		await thing(desk, "page");
		await thing(desk, "policed", Policed.name);
		await give(kim, "participant", team);
		const open = await opened(ThingsBelow, team);
		assert.equal(open.names(), "page,policed");
		await policy({ [Policed.name]: { make: "none" } });
		await eventually(open.names, (now) => now === "page");
		await policy({});
		await eventually(open.names, (now) => now === "page,policed");
		assert.deepEqual(open.rows(), anew(open));
	});

	it("loses a locked kind's things while its lock is being applied, and has its seed alone while it is in force", async () => {
		await thing(desk, "lamp of desk", Lamp.name);
		await give(kim, "viewer", pi);
		const open = await opened(ByPlace, pi);
		const shown = () =>
			open
				.rows()
				.filter(({ kind }) => kind === Lamp.name)
				.map(({ name }) => name)
				.join();
		await eventually(shown, (now) => now === "Lamp,lamp of desk");
		const applying = Promise.withResolvers<void>();
		LAMP_HOLDS.applying = applying.promise;
		await policy({ [Lamp.name]: { value: { on: true }, lock: true } });
		await eventually(shown, (now) => now === "");
		applying.resolve();
		await eventually(shown, (now) => now === "Lamp");
		assert.deepEqual(open.rows(), anew(open));
		await policy({});
		await eventually(shown, (now) => now === "Lamp,lamp of desk");
		assert.deepEqual(open.rows(), anew(open));
	});
});

describe("the names a person's Selection of things carries", () => {
	it("tells of a hidden place what opening its thing takes, its id in `parent`, and less than any other read that opens it", async () => {
		// Kim is present in Team, and has a role on one page in Vault, Private, inside Project, Private too.
		await give(kim, "viewer", team);
		await store.setPrivate({ workspace: project, private: true }, context);
		const vault = await place(project, "Vault");
		const page = await thing(vault, "page");
		await give(kim, "viewer", vault, page);
		/** Which of Project and Vault `value` tells of, by id and by name. */
		const tells = (value: unknown) => {
			const text = JSON.stringify(value);
			return {
				ids: [project, vault].filter((id) => text.includes(id)).length,
				names: ["project", "vault"].filter((name) => text.toLowerCase().includes(`"${name}`)).length,
			};
		};
		const reads = engine.listReads();
		const located = locatedOf(reads, { ...NOT_ASKED, workspace: vault, thing: page, asker: kim }).value;
		const placed = placedOf(reads, { thing: page, asker: kim }).value;
		const listed = [vault, team].map((at) => thingsList(reads, at, kim, { kind: NO_KIND, from: "" }).rows);
		// The names and ids of its place and the one above, asked by their ids: on the way to the page, inert.
		const named = (await engine.attachTargetWorkspaces(
			{ asker: kim, ids: [project, vault] },
			{ advance: () => {}, end: () => {} },
		))!;
		const places = await opened(PlacesBelow, team);
		const lists = [await opened(ByPlace, team), await opened(ByWhere, team), await opened(ThingsBelow, team)];
		assert.deepEqual(
			{
				Locate: tells(located),
				TargetNames: tells(named.value),
				ThingPlace: tells(placed),
				ThingsList: tells(listed),
				"a list of workspaces": tells(places.rows()),
				"a list of things": lists.map((open) => tells(open.rows())),
			},
			{
				// The whole path to the page, by name: its page's crumbs.
				Locate: { ids: 2, names: 2 },
				TargetNames: { ids: 2, names: 2 },
				// What a link to the page names.
				ThingPlace: { ids: 1, names: 0 },
				// Nothing, and not the page either.
				ThingsList: { ids: 0, names: 0 },
				"a list of workspaces": { ids: 0, names: 0 },
				"a list of things": lists.map(() => ({ ids: 1, names: 0 })),
			},
		);
		named.detach();
		for (const open of lists) {
			const [row] = open.rows().filter(({ row }) => row === page);
			assert.equal(row?.parent, vault, "what a link to it needs, as `ThingPlace` answers");
			const key = [row?.g ?? "", row?.t ?? ""].join();
			assert.ok(!key.includes(vault) && !key.includes(project), "no hidden place in its order");
		}
	});

	it("places a thing shared alone at the nearest place above it they are present in, by the names a row there has", async () => {
		// Present in Project, not in Team above it nor in Room inside it.
		await give(kim, "viewer", project);
		const room = await place(project, "Room");
		await give(kim, "none", room);
		await give(kim, "viewer", room, await thing(room, "shared alone"));
		await thing(project, "beside");
		const open = await opened(ByPlace, team);
		const key = (name: string) => open.rows().find((row) => row.name === name)?.g;
		// Project by its name and its own id: Team above it is hidden from them, and nothing tells of it.
		assert.equal(key("beside"), ["project", project].join("\u0001"));
		assert.equal(key("shared alone"), key("beside"), "the nearest place they are in");
		assert.equal(key("Session"), key("beside"), "as a workspace right there");
		// Present nowhere on the way: no place at all.
		await take(kim, project);
		assert.equal(key("shared alone"), "", "no place of theirs above it");
		assert.deepEqual(open.rows(), anew(open));
	});

	it("keeps two places of one name below hidden ones apart, by their own ids", async () => {
		const [here, there] = [await place(project, "Papers"), await place(attic, "Papers")];
		for (const at of [here, there]) {
			await give(kim, "viewer", at);
			for (const name of ["a", "b"]) await thing(at, name);
		}
		const open = await opened(ByPlace, pi);
		const groups = open.rows().flatMap(({ kind, g }) => (kind === Page.name ? [g] : []));
		const key = (at: WorkspaceId) => ["papers", at].join("\u0001");
		assert.deepEqual(groups, [key(here), key(here), key(there), key(there)].sort(), "two groups, each whole");
	});

	it("orders a thing by its place's name only while they are present there: given, taken, above and at the place", async () => {
		// Names that sort against their ids' order whichever way these fall; enough rows to be looked for one by one.
		const places: { readonly at: WorkspaceId; readonly page: ThingId }[] = [];
		for (let i = 0; i < 24; i++) {
			const at = await place(
				project,
				i % 2 === 0 ? `0 ${i}` : `~ ${i}`,
				i % 3 === 0 ? TestArea.name : TestSession.name,
			);
			const page = await thing(at, `t${i}`);
			await give(kim, "viewer", at, page);
			places.push({ at, page });
		}
		const open = await opened(ByPlace, team);
		assert.equal(open.rows().length, 24);
		assert.deepEqual(namesIn(open.rows()), []);
		for (const { at, page } of places) {
			await give(kim, "viewer", at);
			assert.deepEqual(open.rows(), anew(open), "present there now: its name, its place in the order");
			await take(kim, at);
			assert.deepEqual(open.rows(), anew(open), "no longer: its id again");
			assert.equal(open.rows().filter(({ row }) => row === page).length, 1, "one row, never two");
		}
		assert.deepEqual(namesIn(open.rows()), []);
		// At the place above them all, inside the Selection's own.
		await give(kim, "viewer", project);
		assert.deepEqual(open.rows(), anew(open));
		await take(kim, project);
		assert.deepEqual(open.rows(), anew(open));
		await give(kim, "viewer", team);
		assert.deepEqual(open.rows(), anew(open));
		await take(kim, team);
		assert.deepEqual(open.rows(), anew(open));
		assert.deepEqual(namesIn(open.rows()), [], "no name stays once they are out of the places above");
	});
});

/** The names of live workspaces any text of `rows` holds as a whole part of a place key. */
function namesIn(rows: readonly SelectionRow[]): string[] {
	const names = new Set([...engine.c.workspaces.rows()].flatMap(({ name, sort }) => [name, sort]));
	return rows
		.flatMap(({ g, t, parent }) => [...g.split("\u0001"), ...t.split("\u0001"), parent])
		.filter((part) => names.has(part));
}

describe("a person's Selection by place, where one write takes a row and their presence at its place", () => {
	/** Twenty-four rooms with a page Kim has a role on in each, named against their ids' order whichever way these fall. */
	async function many() {
		for (let i = 0; i < 24; i++) {
			const at = await place(project, i % 2 === 0 ? `0 ${i}` : `~ ${i}`);
			await give(kim, "viewer", at, await thing(at, `t${i}`));
		}
	}

	it("a thing moved out of the session whose agents have a role on it, which goes Private with the move", async () => {
		await give(kim, "viewer", team);
		for (let i = 0; i < 40; i++) await thing(desk, `t${i}`);
		const vault = await place(team, "Vault");
		await store.setPrivate({ workspace: vault, private: true }, context);
		for (const name of ["0 first", "~ last"]) {
			const room = await place(team, name, TestSession.name);
			const page = await thing(room, "handed on");
			await give({ kind: "agent", session: sessionOf(room) }, "viewer", room, page);
			const open = await opened(ByPlace, team);
			assert.equal(open.rows().filter(({ row }) => row === page).length, 1);
			await store.move({ workspace: vault, from: room, thing: page }, context);
			assert.equal(engine.c.workspaces.get({ workspace: room })?.private, true, "the move made the session Private");
			assert.equal(open.rows().filter(({ row }) => row === page).length, 0, `out of ${name}: gone with the move`);
			assert.deepEqual(open.rows(), anew(open));
		}
	});

	it("a thing removed with the role it gave at its place, its last one there", async () => {
		await many();
		for (const name of ["0 first", "~ last"]) {
			const at = await place(project, name);
			const giver = await thing(at, "giver");
			const source: Source = { kind: "thing", thing: giver };
			await store.setRole({ workspace: at, party: kim, role: "viewer", source, by: source }, context);
			const open = await opened(ByPlace, team);
			assert.equal(open.rows().filter(({ row }) => row === giver).length, 1);
			await store.remove({ workspace: at, thing: giver }, context);
			assert.equal(open.hold.view.rows.length, anew(open).length, `${name}: as many rows as opened now`);
			assert.deepEqual(open.rows(), anew(open));
			// The next screen of the same list reads every row: a row left behind has nothing to show.
			assert.deepEqual((await opened(ByPlace, team)).rows(), anew(open));
		}
	});

	it("a thing and a place whose name folds to nothing: ordered, found again, taken out", async () => {
		await give(kim, "viewer", team);
		// A combining accent alone: folded, no text is left.
		const nameless = await place(team, "\u0301");
		const inside = await thing(nameless, "in the nameless");
		const accent = await thing(desk, "\u0301");
		for (let i = 0; i < 24; i++) await thing(i % 2 === 0 ? desk : nameless, `t${i}`);
		const lists = [await opened(ByPlace, team), await opened(ByWhere, team)];
		for (const [at, page] of [
			[nameless, inside],
			[desk, accent],
		] as const) {
			await give(kim, "none", at, page);
			for (const open of lists) {
				assert.equal(open.rows().filter(({ row }) => row === page).length, 0, "the thing taken is gone");
				assert.deepEqual(open.rows(), anew(open));
			}
			await take(kim, at, page);
			for (const open of lists) assert.deepEqual(open.rows(), anew(open));
		}
	});
});

describe("a children list's crumb toward a thing someone has a role on", () => {
	/** Kim's children of Team, by name, as told by now. */
	async function crumbs() {
		const list = (await engine.attachChildren(
			{ workspace: team, viewer: kim },
			{ advance: () => {}, end: () => {} },
		))!;
		holds.push(list);
		return () => list.value.map((ref) => list.project(ref).name).join();
	}

	it("comes with the role, moves with the thing, goes with the role", async () => {
		const [inProject, inDesk] = [await place(project, "In project"), await place(desk, "In desk")];
		const page = await thing(inProject, "page");
		const names = await crumbs();
		assert.equal(names(), "");
		await give(kim, "viewer", inProject, page);
		assert.equal(names(), "Project", "the crumb toward the thing");
		await store.move({ workspace: inDesk, from: inProject, thing: page }, context);
		assert.equal(names(), "Desk", "moved: the crumb toward its new place alone");
		await take(kim, inDesk, page);
		assert.equal(names(), "", "no crumb without the role");
	});

	it("goes and comes with what it leads to: a session they have a role in, or one holding a thing they have one on", async () => {
		const names = await crumbs();
		for (const on of ["the session", "a thing in it"] as const) {
			const room = await place(project, "Room", TestSession.name);
			await give(kim, "viewer", room, on === "the session" ? undefined : await thing(room, "page"));
			assert.equal(names(), "Project", `a role on ${on}`);
			await store.setArchived({ parent: project, workspace: room, archived: true }, context);
			assert.equal(names(), "", `${on}: archived`);
			await store.setArchived({ parent: project, workspace: room, archived: false }, context);
			assert.equal(names(), "Project", `${on}: restored`);
			await store.moveWorkspace({ parent: project, workspace: room, to: desk }, context);
			assert.equal(names(), "Desk", `${on}: moved`);
			await store.removeWorkspace({ workspace: room }, context);
			assert.equal(names(), "", `${on}: removed`);
		}
	});

	it("goes with the thing removed", async () => {
		const page = await thing(session, "page");
		await give(kim, "viewer", session, page);
		const names = await crumbs();
		assert.equal(names(), "Project");
		await store.remove({ workspace: session, thing: page }, context);
		assert.equal(names(), "", "no crumb toward a thing removed");
	});
});

describe("what a person's Selection of things costs", () => {
	it("by place: a thing's activity is one row, an owner loses no order, one lost is found by its order again next", async () => {
		await give(kim, "viewer", team);
		const pages: ThingId[] = [];
		const rooms: WorkspaceId[] = [];
		for (let i = 0; i < 24; i++) {
			rooms.push(await place(team, `r${i}`));
			pages.push(await thing(rooms[i]!, `t${i}`));
		}
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person } as const;
		const lists = [await opened(ByPlace, team), await opened(ByPlace, team, owner)];
		const passes = () => lists.map(({ hold }) => hold.view.counts.passes);
		const active = (at: number) =>
			store.setFacts({ row: pages[3]!, kind: Page.name, touchedAt: ids.epochMs(at) }, context);
		await active(1);
		assert.deepEqual(passes(), [0, 0], "one thing's activity is looked for by its order");
		await give(owner, "viewer", rooms[5]!);
		assert.deepEqual(passes(), [0, 0], "a role at a place loses no order of an owner's");
		await give(kim, "none", rooms[5]!);
		assert.deepEqual(passes(), [1, 0], "a person's is lost");
		await active(2);
		assert.deepEqual(passes(), [1, 0], "the next change is looked for by its order again");
	});

	it("a restore of places nested in each other names each row once to a list above them, however deep they nest", async () => {
		await give(kim, "viewer", team);
		await store.addToGroup({ group: crew, person: kim.person, source: BY }, context);
		const lists = [await opened(ThingsBelow, team), await opened(ByPlace, team)];
		const top = await place(team, "Top");
		let at = top;
		let rows = 1;
		for (let depth = 0; depth < 8; depth++) {
			for (let i = 0; i < 5; i++) await thing(at, `t${depth} ${i}`);
			at = await place(at, `nested ${depth}`);
			await give(crewParty(), "viewer", at);
			rows += 6;
		}
		await store.setArchived({ parent: team, workspace: top, archived: true }, context);
		const before = lists.map(({ hold }) => hold.view.counts.touched);
		await store.setArchived({ parent: team, workspace: top, archived: false }, context);
		const touched = lists.map(({ hold }, i) => hold.view.counts.touched - before[i]!);
		// The first selects the 40 things alone.
		assert.deepEqual(touched, [40, rows], "each restored row once");
		for (const open of lists) assert.deepEqual(open.rows(), anew(open));
	});

	it("roles at places nested in each other, gone in one move, walk what is under them once, beside the move's own walk", async () => {
		const managed = await store.makeWorkspaceGroup({ workspace: attic, name: "Attic crew" }, context);
		const theirs: Party = { kind: "group", group: managed };
		await store.addToGroup({ group: managed, person: kim.person, source: BY }, context);
		const [outer, middle] = [await place(attic, "Outer"), await place(attic, "Middle")];
		await store.moveWorkspace({ parent: attic, workspace: middle, to: outer }, context);
		const inner = await place(middle, "Inner");
		for (const at of [outer, middle, inner]) {
			for (let i = 0; i < 4; i++) await thing(at, `t${i}`);
			await give(theirs, "viewer", at);
		}
		await give(kim, "viewer", pi);
		const open = await opened(ThingsBelow, pi);
		const before = open.hold.view.counts.walked;
		// Out of the group's own place: its roles in what moves go with the move.
		await store.moveWorkspace({ parent: attic, workspace: outer, to: team }, context);
		// The twelve things under Outer, twice.
		assert.equal(open.hold.view.counts.walked - before, 24, "once for the move, once for the roles");
		assert.deepEqual(open.rows(), anew(open));
	});

	it("by place: goes over its rows only for a change that hides or shows a name a row of it stood by", async () => {
		await give(kim, "viewer", team);
		const [empty, full] = [
			await place(project, "Empty", TestSession.name),
			await place(project, "Full", TestSession.name),
		];
		await thing(full, "in full");
		for (let i = 0; i < 24; i++) {
			await thing(desk, `t${i}`);
			await place(desk, `s${i}`, TestSession.name);
		}
		// Of things, and of sessions.
		const lists = [await opened(ByPlace, team), await opened(PlacesByPlace, team)];
		const passes = () => lists.map(({ hold }) => hold.view.counts.passes);
		const cost = async (write: () => Promise<unknown>) => {
			const before = passes();
			await write();
			for (const open of lists) assert.deepEqual(open.rows(), anew(open));
			return passes().map((n, i) => n - before[i]!);
		};
		const setPrivate = (workspace: WorkspaceId, on: boolean) => () =>
			store.setPrivate({ workspace, private: on }, context);
		const setArchived = (workspace: WorkspaceId, archived: boolean) => () =>
			store.setArchived({ parent: project, workspace, archived }, context);
		assert.deepEqual(await cost(setPrivate(empty, true)), [0, 0], "an empty session Private");
		assert.deepEqual(await cost(setPrivate(empty, false)), [0, 0], "an empty session shared again");
		assert.deepEqual(await cost(setArchived(empty, true)), [0, 0], "an empty session archived");
		assert.deepEqual(await cost(setArchived(empty, false)), [0, 0], "an empty session restored");
		// The thing in it stood by its name: the list of things alone goes over its rows.
		assert.deepEqual(await cost(setPrivate(full, true)), [1, 0], "a session holding a thing Private");
		assert.deepEqual(await cost(setPrivate(full, false)), [1, 0], "a session holding a thing shared again");
		assert.deepEqual(await cost(setArchived(full, true)), [1, 0], "a session holding a thing archived");
		assert.deepEqual(await cost(setArchived(full, false)), [0, 0], "a session holding a thing restored");
		const giver = await thing(empty, "giver");
		const source: Source = { kind: "thing", thing: giver };
		await store.setRole({ workspace: empty, party: kim, role: "viewer", source, by: source }, context);
		const removed = () => store.remove({ workspace: empty, thing: giver }, context);
		assert.deepEqual(await cost(removed), [1, 0], "a thing gone with the role it gave at its session");
	});

	it("by place: the removal of a place with places below it goes over the rows once, as it is cut, not as each below is cleared", async () => {
		await give(kim, "viewer", team);
		const live = (workspace: WorkspaceId) =>
			engine.c.workspaces.get({ workspace })?.parent === team || workspace === desk || workspace === pi;
		const top = await place(project, "Top");
		for (let i = 0; i < 4; i++) {
			const below = await place(top, `below ${i}`);
			await thing(below, `in ${i}`);
			await thing(await place(below, "deep", TestSession.name), `deep in ${i}`);
		}
		for (let i = 0; i < 40; i++) await thing(desk, `t${i}`);
		const open = await opened(ByPlace, team);
		await store.removeWorkspace({ workspace: top }, context);
		await eventually(
			async () => [...engine.c.places.rows()].filter(({ workspace }) => !live(workspace)).length,
			(things) => things === 0,
		);
		assert.deepEqual(open.rows(), anew(open));
		assert.equal(open.hold.view.counts.passes, 1, "the cut's");
	});

	it("walks to Pi for a role no more than one of workspaces does, and once for each thing with a row of theirs", async () => {
		const pages: ThingId[] = [];
		for (const at of [project, desk, session]) for (let i = 0; i < 8; i++) pages.push(await thing(at, `p${i}`));
		await give(kim, "viewer", team);
		const walks = async (open: () => Promise<unknown>) => {
			const before = w.count(WORLD_ROLE_WALKS);
			await open();
			for (const hold of holds.splice(0)) hold.detach();
			return w.count(WORLD_ROLE_WALKS) - before;
		};
		// The one place with a row of theirs; every other place's role is the one above it.
		assert.equal(await walks(() => opened(PlacesBelow, team)), 1);
		assert.equal(await walks(() => opened(ThingsBelow, team)), 1);
		await give(kim, "editor", project, pages[0]);
		await give(kim, "none", desk, pages[9]);
		await give(crewParty(), "none", desk, pages[10]);
		assert.equal(await walks(() => opened(ThingsBelow, team)), 3);
	});

	/** The views' work since `before`: candidates evaluated. */
	const evaluated = (open: Open) => open.hold.view.counts.evaluated;

	it("a role on one thing checks that thing's row in the views of those it names, no other row and no other's view", async () => {
		const pages: ThingId[] = [];
		for (let i = 0; i < 12; i++) pages.push(await thing(project, `p${i}`));
		const lee = await person("Lee");
		await give(kim, "viewer", team);
		await give(lee, "viewer", team);
		const [mine, places, hers] = [
			await opened(ByPlace, team),
			await opened(PlacesBelow, team),
			await opened(ByPlace, team, lee),
		];
		const before = [mine, places, hers].map(evaluated);
		await give(kim, "none", project, pages[3]);
		assert.deepEqual(
			[mine, places, hers].map((open, i) => evaluated(open) - before[i]!),
			[1, 0, 0],
		);
		assert.deepEqual([mine.told(), places.told(), hers.told()], [1, 0, 0]);
	});

	it("a role on a thing reaches no list it isn't in the scope of, and no owner's", async () => {
		const [page, inside] = [await thing(project, "page"), await thing(session, "inside")];
		await give(kim, "viewer", team);
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person } as const;
		const [here, elsewhere, all, owned] = [
			await opened(PagesHere, project),
			await opened(ThingsBelow, desk),
			await opened(ThingsBelow, team),
			await opened(ThingsBelow, team, owner),
		];
		const lists = [here, elsewhere, all, owned];
		const before = lists.map(evaluated);
		await give(kim, "none", session, inside);
		await give(kim, "none", project, page);
		const checked = lists.map((open, i) => evaluated(open) - before[i]!);
		assert.deepEqual(checked, [1, 0, 2, 0], "the row in the lists that can hold it");
		await give(owner, "viewer", project, page);
		assert.equal(evaluated(owned) - before[3]!, 0, "an owner's list checks nothing");
	});

	it("a role at a place holding none checks what lives there, in the views of those it names", async () => {
		for (let i = 0; i < 12; i++) await thing(project, `p${i}`);
		for (let i = 0; i < 3; i++) await thing(desk, `d${i}`);
		const lee = await person("Lee");
		await give(kim, "viewer", team);
		await give(lee, "viewer", team);
		const [mine, hers] = [await opened(ThingsBelow, team), await opened(ThingsBelow, team, lee)];
		const before = [mine, hers].map(evaluated);
		await give(kim, "none", desk);
		// Its three things.
		assert.deepEqual(
			[mine, hers].map((open, i) => evaluated(open) - before[i]!),
			[3, 0],
		);
	});

	it("a role at a place holding others checks what is under it alone, however large the list, by place too", async () => {
		for (let i = 0; i < 40; i++) await thing(desk, `d${i}`);
		await thing(project, "in project");
		await thing(session, "in session");
		await give(kim, "viewer", team);
		const lists = [await opened(ThingsBelow, team), await opened(ByPlace, team)];
		const before = lists.map(evaluated);
		await give(kim, "none", project);
		// Project, its session, and the thing in each.
		const checked = lists.map((open, i) => evaluated(open) - before[i]!);
		assert.ok(
			checked.every((n) => n <= 5),
			`what is under the place alone: ${checked.join()}`,
		);
		for (const open of lists) assert.deepEqual(open.rows(), anew(open));
	});

	it("a mark on a thing checks its row in its person's lists that can hold it", async () => {
		const page = await thing(project, "page");
		await give(kim, "viewer", team);
		const lee = await person("Lee");
		await give(lee, "viewer", team);
		const lists = [
			await opened(PagesHere, project),
			await opened(ThingsBelow, team),
			await opened(ThingsBelow, desk),
			await opened(PlacesBelow, team),
			await opened(ThingsBelow, team, lee),
		];
		const before = lists.map(evaluated);
		const starred = { person: kim.person, workspace: project, row: page, mark: Starred.name, value: true };
		await store.setMark(starred, context);
		const checked = lists.map((open, i) => evaluated(open) - before[i]!);
		assert.deepEqual(checked, [1, 1, 0, 0, 0], "its row in the person's lists that can hold it");
		assert.deepEqual(lists[0]!.rows()[0]?.marks, { [Starred.name]: true });
	});

	it("reads no thing's role rows for an owner, the server, or a Selection of workspaces", async (t) => {
		for (let i = 0; i < 6; i++) await thing(project, `p${i}`);
		await give(kim, "viewer", team);
		const things = new Set<string>([...engine.c.things.rows()].map((row) => row.thing));
		const here = engine.c.roles.index("here");
		const get = here.get.bind(here);
		let read = 0;
		t.mock.method(here, "get", (at: Parameters<typeof get>[0]) => {
			if (things.has(at)) read++;
			return get(at);
		});
		const owner = { kind: "person", person: (await store.machineOwner({}, context)).person } as const;
		await opened(ByPlace, team, owner);
		await opened(ByPlace, team, { kind: "server" });
		await opened(PlacesBelow, team);
		assert.equal(read, 0, "no thing's role rows read");
		await opened(PagesHere, project);
		assert.equal(read, 6, "one index read a thing for anyone else");
	});

	it("holds nothing once let go of", async () => {
		await thing(project, "page");
		await give(kim, "viewer", team);
		await opened(ByPlace, team);
		await opened(ThingsBelow, team);
		assert.ok(engine.held().roles > 0);
		for (const hold of holds.splice(0)) hold.detach();
		assert.equal(engine.held().roles, 0);
		assert.deepEqual(engine.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0, expiring: 0 });
	});
});
