// Who may served by the World (`who-may-lines.ts`; target §11, ERNDL-1247's tests): its lines (Everyone here, Agents,
// then the parties present and those a row names), its columns (a kind's ticks; a workspace's Make grants), each cell
// computed from the rules (none adds up the routes, shown inherited with the route; a cell write sets only the manual
// row, the other routes staying; ✕ on a person's row by every route, the owner's too; the owner's Manage ticks locked;
// ✕ on the Agents row vetoing every agent route; below the link only none ↔ withheld; `next` in the cycle's order,
// only for a Manage ticks holder; `canTurn` as `toggle` writes); admission (let in, or Manage ticks on a thing
// available here); a guest's table (the fixed lines and their own); the Agents line equal to `Gives(AGENTS)`; live
// (a revoke denies, Manage ticks lost turn `next` empty); a session's rename re-labels its agent's line by key.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Cell,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KindName,
	type Line,
	NotesKind,
	obj,
	type P4Principal,
	type PartyKey,
	type PersonId,
	type PluginFacet,
	plugin,
	type Reference,
	type ThingOrWorkspaceId,
	until,
	WhoMay,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import notesServer from "../../notes/server.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import {
	AGENTS,
	AGENTS_CALLER,
	callerKeyOf,
	EVERYONE,
	type Party,
	partyKey,
	type Source,
	sessionOf,
} from "../contract.ts";
import { thingsPlugin } from "../plugin.ts";
import { NO_PARENT } from "../tables.ts";
import { thingServer } from "../thing-server.ts";
import { toggled } from "../who-may.ts";
import { whoMayList } from "../who-may-lines.ts";
import type { World as Engine } from "../world.ts";
import { BOARD_PLUGIN, Board, CHAINED_FACET, Chained } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(() => open());

/** Opens the case's world with `more` loaded (the chained kind or notes for the cases of a tick giving a tick). */
async function open(more: readonly PluginFacet<P4Principal>[] = []): Promise<void> {
	({ w, engine } = await worldWithEngine(context, more));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
}

/** The case's world again, with the chained kind (`Chained`: Moderate gives Publish) loaded. */
async function withChained(): Promise<void> {
	await w.close(context);
	await open([CHAINED_FACET]);
}

/** The case's world again, with the notes plugin loaded (`NotesKind`: Write gives Read, the guests' default Read). */
async function withNotes(): Promise<void> {
	await w.close(context);
	await open([{ name: "@earendil-works/p4-notes", facet: notesServer }]);
}

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);
const board = (workspace: WorkspaceId, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person put into each of `workspaces`: their principal and party. */
async function person(name: string, ...workspaces: WorkspaceId[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces) await store.putParty({ workspace, party, source: BY }, context);
	return {
		person: id,
		key: partyKey(party),
		party,
		principal: { kind: "person", person: id, name } as P4Principal,
		caller: { kind: "person", person: id } as const,
	};
}

/** Gives (or withholds) `party` `ticks` on `thing` at `workspace`, as source `BY`. */
const rows = (
	workspace: WorkspaceId,
	thing: ThingOrWorkspaceId,
	party: Party,
	ticks: readonly string[],
	gives = true,
) => store.setTicks({ source: BY, ticks: ticks.map((tick) => ({ workspace, thing, party, tick, gives })) }, context);

/** The cell's manual row: given, withheld or gone (`undefined`). */
const cell = (workspace: WorkspaceId, thing: ThingOrWorkspaceId, party: Party, tick: string, gives?: boolean) =>
	store.setTick({ workspace, thing, party, tick, ...(gives === undefined ? {} : { gives }) }, context);

/** A table as a page holds it: its columns and lines now (every page loaded). */
type Held = { readonly ref: Reference<typeof WhoMay>; lines(): readonly Line[]; line(key: PartyKey): Line | undefined };

/** Runs `fn` as `principal` holding the Who may table of `thing` in `workspace`. */
function holding(
	principal: P4Principal,
	workspace: WorkspaceId,
	thing: ThingOrWorkspaceId,
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(
				WhoMay,
				{ workspace, thing, screen: "screen", persons: true, groups: true, agents: true },
				{ readyTimeout: 500 },
			);
			(await ref.lines.watch(ctx)).start(async () => {});
			await until(ref.lines, (list) => list !== undefined, within("the first page", ctx));
			while (ref.lines.value.moreAfter) await ref.more(ctx);
			const lines = () => ref.lines.value.rows;
			await fn({ ref, lines, line: (key) => lines().find((line) => line.partyKey === key) }, ctx);
		},
		context,
		{ principal },
	);
}

/** A cell's look, effective value, local value and `next`, as one tuple (what most cases compare). */
const shape = (cell: Cell | undefined) => cell && [cell.look, cell.effective, cell.local, cell.next];

describe("Who may's lines and columns", () => {
	it("lists Everyone here and Agents, then the parties present and those a row names, by label", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await person("Bob", team);
		const leo = await person("Leo");
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: team, party: { kind: "group", group: kids }, source: BY }, context);
		const note = await board(team, "note");
		await rows(team, note, leo.party, ["write"]);
		await rows(team, team, ann.party, ["manageTicks"]);
		await holding(ann.principal, team, note, async (held) => {
			assert.deepEqual(
				held
					.lines()
					.map(({ partyKey, label }) => (partyKey === EVERYONE || partyKey === AGENTS ? partyKey : label)),
				["everyone", "agents", "Ann", "Bob", "Kids", "Leo"],
			);
			assert.deepEqual(held.ref.ticks.value.map(({ name }) => name).sort(), [
				"bash",
				"draw",
				"look",
				"moderate",
				"read",
				"write",
			]);
			// An agents-only tick has no cell on a person's line, a people-only one none on the Agents line.
			assert.equal(held.line(ann.key)!.cells.bash, undefined);
			assert.equal(held.line(AGENTS)!.cells.look, undefined);
		});
		await holding(ann.principal, team, team, async (held) => {
			const columns = held.ref.ticks.value.map(({ name }) => name);
			assert.ok(
				columns.includes("manageTicks") && columns.includes("@make:*") && columns.includes(`@make:${Board.name}`),
			);
			assert.ok(!columns.includes("make") && !columns.includes("request"));
		});
	});
});

describe("a cell", () => {
	it("adds up the other routes when none: inherited, with its route; a write sets the manual row only", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await holding(ann.principal, team, note, async (held) => {
			const bobRead = () => held.line(bob.key)!.cells.read!;
			assert.deepEqual(shape(bobRead()), ["inherited", true, "none", ["given", "withheld"]]);
			assert.equal(bobRead().reason?.key, "whoMayEveryone");
			assert.equal(held.line(EVERYONE)!.cells.read!.reason?.key, "whoMayDefault");
			await cell(team, note, bob.party, "read", false);
			// The kind's default row stays a route: Bob's ✕ withholds it from him, and others still gives it.
			assert.deepEqual(shape(bobRead()), ["withheld", false, "withheld", ["none", "given"]]);
			assert.deepEqual([bobRead().others, bobRead().canTurn], [true, { on: true, off: false }]);
			assert.deepEqual(shape(held.line(EVERYONE)!.cells.read), ["inherited", true, "none", ["given", "withheld"]]);
			await cell(team, note, bob.party, "write", true);
			assert.deepEqual(shape(held.line(bob.key)!.cells.write), ["given", true, "given", ["withheld", "none"]]);
			assert.deepEqual(held.line(bob.key)!.cells.write!.canTurn, { on: false, off: true });
		});
	});

	it("withholds by every route on a person's ✕, the owner's route included; an owner's Manage ticks are locked", async () => {
		const team = await plain(pi, "Team");
		const owner = await store.machineOwner({}, context);
		const principal: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		const party: Party = { kind: "person", person: owner.person };
		const note = await board(team, "note");
		await rows(team, note, party, ["read", "write"], false);
		await holding(principal, team, note, async (held) => {
			const mine = held.line(partyKey({ kind: "person", person: owner.person }))!;
			assert.deepEqual([mine.cells.read!.effective, mine.cells.write!.effective], [false, false]);
			assert.equal(mine.cells.draw!.effective, true);
		});
		await store.putParty({ workspace: team, party, source: BY }, context);
		await holding(principal, team, team, async (held) => {
			const manage = held.line(partyKey({ kind: "person", person: owner.person }))?.cells.manageTicks;
			assert.deepEqual([manage?.look, manage?.next, manage?.reason?.key], ["locked", [], "ownerManageTicks"]);
		});
	});

	it("vetoes every agent route on a ✕ on the Agents row: a named agent's ✓ is no use, given not offered", async () => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Fix");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const agent: Party = { kind: "agent", session: sessionOf(session) };
		await store.putParty({ workspace: team, party: agent, source: BY }, context);
		const note = await board(team, "note");
		await cell(team, note, { kind: "agents" }, "write", false);
		await cell(team, note, agent, "write", true);
		await holding(ann.principal, team, note, async (held) => {
			const named = held.line(partyKey({ kind: "agent", session: sessionOf(session) }))!.cells.write!;
			assert.deepEqual([named.look, named.effective, named.reason?.key], ["given", false, "whoMayVetoed"]);
			assert.deepEqual(named.next, ["withheld", "none"]);
			// The Agents line's own ✕ is the veto: clearing it, or giving, may take effect.
			assert.deepEqual(held.line(AGENTS)!.cells.write!.next, ["none", "given"]);
		});
	});

	it("offers only none ↔ withheld below the link, saying why", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		await rows(deploy, deploy, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await holding(ann.principal, deploy, note, async (held) => {
			const read = held.line(EVERYONE)!.cells.read!;
			assert.deepEqual([read.next, read.reason?.key], [["withheld"], "belowLink"]);
		});
	});

	it("offers nothing to a viewer without Manage ticks, live as they lose them; a revoke denies the table", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await holding(ann.principal, team, note, async (held, ctx) => {
			assert.ok(held.line(EVERYONE)!.cells.read!.next.length > 0);
			await rows(team, team, ann.party, ["manageTicks"], false);
			const read = held.line(EVERYONE)!.cells.read!;
			assert.deepEqual([read.next, read.reason?.key], [[], "whoMayNeedsManage"]);
			await store.removeParty({ workspace: team, party: ann.party }, context);
			await until(held.ref.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});
});

describe("a workspace's Make grants", () => {
	it("say what each party may make: a kind's grant that kind, `@make:*` every kind its makers admit", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		await rows(team, team, bob.party, [`@make:${Board.name}`]);
		await rows(team, team, { kind: "everyone" }, ["@make:*"], false);
		await holding(ann.principal, team, team, async (held) => {
			const bobs = held.line(bob.key)!.cells;
			assert.deepEqual([bobs[`@make:${Board.name}`]?.effective, bobs["@make:*"]?.effective], [true, false]);
			assert.equal(bobs[`@make:${Board.name}`]?.reason?.key, "whoMayDefault");
			await rows(team, team, { kind: "everyone" }, ["@make:*"]);
			assert.equal(held.line(EVERYONE)!.cells["@make:*"]?.effective, true);
		});
	});
});

describe("who may hold a table", () => {
	it("admits whoever is let in on the thing, and a Manage ticks holder on one available here; denies a Hide holder", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const kim = await person("Kim", team);
		const closed = await board(team, "closed");
		await rows(team, closed, { kind: "everyone" }, ["read"], false);
		await rows(team, team, ann.party, ["manageTicks"]);
		await rows(team, team, kim.party, ["hide", "link"]);
		await holding(ann.principal, team, closed, async (held) => assert.ok(held.lines().length >= 2));
		await assert.rejects(
			holding(kim.principal, team, closed, async () => {}),
			/denied|not/i,
		);
	});

	it("shows a guest the fixed lines and their own", async () => {
		const team = await plain(pi, "Team");
		// Someone else present: a guest's table still leaves them out.
		await person("Ann", team);
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.person, source: BY }, context);
		await store.putParty({ workspace: team, party: { kind: "group", group: guests }, source: BY }, context);
		const note = await board(team, "note");
		await holding(kim.principal, team, note, async (held) => {
			assert.deepEqual(
				held.lines().map(({ partyKey }) => partyKey),
				["everyone", "agents", kim.key],
			);
		});
	});
});

describe("a Guests group's line (its rows capped by Everyone here)", () => {
	it("shows its defaults inherited, a ✓ only where Everyone here has the tick, a ✕ taking a default away", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const group = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		const guests: Party = { kind: "group", group };
		await store.putParty({ workspace: team, party: guests, source: BY }, context);
		// The board: Everyone here and the guests read by default.
		const note = await board(team, "note");
		// The Guests line's cells as a fresh hold reads them.
		const cells = async () => {
			let read: Line["cells"] | undefined;
			await holding(ann.principal, team, note, async (held) => {
				read = held.line(partyKey({ kind: "group", group: group }))!.cells;
			});
			return read!;
		};
		let line = await cells();
		assert.deepEqual(
			[line.read!.look, line.read!.effective, line.read!.reason?.key, line.read!.next],
			["inherited", true, "whoMayGuestDefault", ["given", "withheld"]],
			"a guest's default reads inherited",
		);
		assert.deepEqual(line.read!.canTurn, { on: false, off: true }, "a switch turns a guest's default off");
		assert.deepEqual(
			[line.draw!.effective, line.draw!.next, line.draw!.reason?.key],
			[false, ["withheld"], "guestsCapped"],
			"no ✓ where Everyone here lacks the tick",
		);
		// Everyone here may draw: the guests' Draw may be given, and takes effect.
		await rows(team, note, { kind: "everyone" }, ["draw"]);
		line = await cells();
		assert.deepEqual(line.draw!.next, ["given", "withheld"]);
		await cell(team, note, guests, "draw", true);
		line = await cells();
		assert.deepEqual([line.draw!.look, line.draw!.effective], ["given", true]);
		// Everyone here's Draw withheld: the guests' ✓ stays, capped, with its reason.
		await cell(team, note, { kind: "everyone" }, "draw", false);
		line = await cells();
		assert.deepEqual(
			[line.draw!.look, line.draw!.effective, line.draw!.reason?.key],
			["given", false, "guestsCapped"],
			"a capped ✓ says why",
		);
		// A ✕ on the guests' Read takes the default away; the default is another route, so on clears the ✕.
		await cell(team, note, guests, "read", false);
		line = await cells();
		assert.deepEqual(
			[line.read!.look, line.read!.effective, line.read!.others, line.read!.canTurn],
			["withheld", false, true, { on: true, off: false }],
			"a ✕ on a default: the default is another route",
		);
		assert.equal(toggled(line.read!, true), "none", "turning it on clears the ✕");
	});

	it("on the workspace's own table: a Guests row given and withheld, capped by Everyone here", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const group = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		const guests: Party = { kind: "group", group };
		await store.putParty({ workspace: team, party: guests, source: BY }, context);
		const link = async () => {
			let read: Cell | undefined;
			await holding(ann.principal, team, team, async (held) => {
				read = held.line(partyKey({ kind: "group", group: group }))!.cells.link!;
			});
			return read!;
		};
		assert.deepEqual((await link()).next, ["withheld"], "no ✓ while Everyone here can't link");
		await cell(team, team, { kind: "everyone" }, "link", true);
		await cell(team, team, guests, "link", true);
		let read = await link();
		assert.deepEqual([read.look, read.effective, read.canTurn.off], ["given", true, true]);
		await cell(team, team, guests, "link", false);
		read = await link();
		assert.deepEqual([read.look, read.effective, read.others], ["withheld", false, false]);
	});
});

describe("the Agents line", () => {
	it("says what Gives(AGENTS) answers, cell by cell", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await rows(team, note, { kind: "agents" }, ["bash", "write"]);
		await cell(team, note, { kind: "agents" }, "write", false);
		const gives = await w.host.get(Gives, { workspace: team, callerKey: AGENTS_CALLER }, context);
		const answered = new Set(gives.answers.value[note]?.ticks ?? []);
		gives.release();
		await holding(ann.principal, team, note, async (held) => {
			const line = held.line(AGENTS)!;
			for (const [tick, { effective }] of Object.entries(line.cells)) {
				assert.equal(effective, answered.has(tick), tick);
			}
			assert.ok(answered.has("bash") && !answered.has("write"));
		});
	});
});

describe("a table kept live", () => {
	it("re-labels a session's agent on its rename by key: the tables showing it asked, no workspace computed", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const session = await plain(team, "Fix");
		const ann = await person("Ann", team, other, session);
		await rows(team, team, ann.party, ["manageTicks"]);
		await rows(other, other, ann.party, ["manageTicks"]);
		await store.putParty(
			{ workspace: team, party: { kind: "agent", session: sessionOf(session) }, source: BY },
			context,
		);
		const note = await board(team, "note");
		const elsewhere = await board(other, "elsewhere");
		await holding(ann.principal, other, elsewhere, async (unrelated) => {
			await holding(ann.principal, team, note, async (held) => {
				assert.equal(held.line(partyKey({ kind: "agent", session: sessionOf(session) }))!.label, "Fix");
				const counts = () =>
					["lists", "patches", "computes"].map((name) => w.count(thingsPlugin.id(`world-${name}`)));
				const before = counts();
				await store.rename({ thing: session, name: "Deploy" }, context);
				assert.equal(held.line(partyKey({ kind: "agent", session: sessionOf(session) }))!.label, "Deploy");
				// The rename decides access at the session only: the table at Team is patched by key (no list asked
				// whole), Other's not at all, no workspace computed.
				assert.deepEqual(
					counts().map((count, i) => count - before[i]!),
					[0, 1, 0],
				);
				assert.ok(unrelated.lines().length > 0);
			});
		});
	});
});

describe("a line kept by key", () => {
	it("re-rows a person's line when their groups change: a route through a group they join", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: team, party: { kind: "group", group: kids }, source: BY }, context);
		await rows(team, note, { kind: "group", group: kids }, ["write"]);
		await holding(ann.principal, team, note, async (held) => {
			const write = () => held.line(bob.key)!.cells.write!;
			assert.deepEqual([write().look, write().effective], ["empty", false]);
			await store.addToGroup({ group: kids, person: bob.person, source: BY }, context);
			// Nothing changed at Team: Bob's line is patched by his key, his new group a route of his cells.
			assert.deepEqual([write().look, write().effective, write().reason?.key], ["inherited", true, "whoMayGroup"]);
		});
	});
});

describe("notes' Write gives Read (ERNDL-1401): Who may and the answers over it", () => {
	/**
	 * Team with Ann (Manage ticks) and Bob present, a notebook made there; Everyone keeps its defaults Read and Write.
	 */
	async function notebookOfTeam() {
		await withNotes();
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const notebook = await store.make(
			{ kind: NotesKind.name, workspace: team, name: "Notebook", input: { text: "a" }, by: BY },
			context,
		);
		return { team, ann, bob, notebook };
	}

	it("shows Read in effect through Write: withheld on Everyone, on the Agents row and on Bob alone, given by Write", async () => {
		const { team, ann, bob, notebook } = await notebookOfTeam();
		await cell(team, notebook, { kind: "everyone" }, "read", false);
		await cell(team, notebook, { kind: "agents" }, "read", false);
		await holding(ann.principal, team, notebook, async (held) => {
			const read = (key: PartyKey) => held.line(key)!.cells.read!;
			const bobs = bob.key;
			await until(held.ref.lines, () => read(AGENTS).look === "withheld", within("the withholdings", context));
			assert.deepEqual(
				[
					read(bobs).look,
					read(bobs).effective,
					read(bobs).canTurn,
					read(bobs).reason?.key,
					read(bobs).reason?.params,
				],
				["inherited", true, { on: false, off: false }, "whoMayTick", ["write"]],
			);
			assert.deepEqual(
				[read(AGENTS).look, read(AGENTS).effective, read(AGENTS).reason?.key, read(AGENTS).reason?.params],
				["withheld", true, "whoMayTick", ["write"]],
			);
			await cell(team, notebook, bob.party, "read", false);
			await until(held.ref.lines, () => read(bobs).local === "withheld", within("Bob's withholding", context));
			assert.deepEqual(
				[read(bobs).look, read(bobs).effective, read(bobs).reason?.key, read(bobs).reason?.params],
				["withheld", true, "whoMayTick", ["write"]],
			);
			// Write itself turns off: withholding it leaves Bob no tick, Read with it.
			assert.equal(held.line(bobs)!.cells.write!.canTurn.off, true);
			await cell(team, notebook, bob.party, "write", false);
			await until(held.ref.lines, () => !read(bobs).effective, within("Bob's Write withheld", context));
		});
		await assert.rejects(
			w.host.root(
				(ctx) => ctx.get(NotesKind.contract, { workspace: team, thing: notebook }, { readyTimeout: 500 }),
				context,
				{ principal: bob.principal },
			),
		);
	});

	it("caps a guest's ticks by what Everyone has in effect: Everyone's Read withheld, its Write still gives it", async () => {
		const { team, notebook } = await notebookOfTeam();
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		await store.putParty({ workspace: team, party: { kind: "group", group: guests }, source: BY }, context);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.person, source: BY }, context);
		await cell(team, notebook, { kind: "everyone" }, "read", false);
		const answer = await store.answerOf(
			{ workspace: team, thing: notebook, callerKey: callerKeyOf({ kind: "person", person: kim.person }) },
			context,
		);
		assert.deepEqual(answer?.ticks, ["read"]);
	});

	it("answers every caller with the ticks their ticks give: a party, the owner, the agents (`Things.answerOf`, `Gives`)", async () => {
		const { team, bob, notebook } = await notebookOfTeam();
		await cell(team, notebook, { kind: "everyone" }, "read", false);
		await cell(team, notebook, { kind: "agents" }, "read", false);
		const owner = (await store.machineOwner({}, context)).person;
		await cell(team, notebook, { kind: "person", person: owner }, "read", false);
		for (const caller of [
			callerKeyOf({ kind: "person", person: bob.person }),
			callerKeyOf({ kind: "person", person: owner }),
		]) {
			const answer = await store.answerOf({ workspace: team, thing: notebook, callerKey: caller }, context);
			assert.deepEqual(answer?.ticks, ["read", "write"], caller);
		}
		for (const caller of [callerKeyOf({ kind: "person", person: bob.person }), AGENTS_CALLER]) {
			const gives = await w.host.get(Gives, { workspace: team, callerKey: caller }, context);
			assert.deepEqual(gives.answers.value[notebook]?.ticks, ["read", "write"], caller);
			gives.release();
		}
	});
});

describe("a tick that gives another tick", () => {
	it("is in effect through the tick that gives it, on the Agents line as Gives(AGENTS) answers", async () => {
		await withChained();
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const thing = await store.make({ kind: Chained.name, workspace: team, name: "Post", input: {}, by: BY }, context);
		await rows(team, thing, { kind: "agents" }, ["moderate"]);
		const gives = await w.host.get(Gives, { workspace: team, callerKey: AGENTS_CALLER }, context);
		const answered = [...(gives.answers.value[thing]?.ticks ?? [])].sort();
		gives.release();
		// Astra, round 5: the Agents line said Publish, Gives(AGENTS) only Moderate.
		assert.deepEqual(answered, ["moderate", "publish"]);
		await holding(ann.principal, team, thing, async (held) => {
			const cells = held.line(AGENTS)!.cells;
			const effective = Object.keys(cells).filter((tick) => cells[tick]!.effective);
			assert.deepEqual(effective.sort(), answered);
			assert.equal(cells.publish!.reason?.key, "whoMayTick");
		});
	});

	it("stays in effect withheld here while the tick giving it stands: no switch turns it off, the reason says by what", async () => {
		await withChained();
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const thing = await store.make({ kind: Chained.name, workspace: team, name: "Post", input: {}, by: BY }, context);
		await rows(team, thing, { kind: "everyone" }, ["moderate"]);
		await holding(ann.principal, team, thing, async (held) => {
			const publish = () => held.line(bob.key)!.cells.publish!;
			// Astra, round 5: `canTurn.off` promised a change the write could not make.
			assert.deepEqual(
				[publish().look, publish().effective, publish().canTurn, publish().reason?.key],
				["inherited", true, { on: false, off: false }, "whoMayTick"],
			);
			await cell(team, thing, bob.party, "publish", false);
			await until(held.ref.lines, () => publish().local === "withheld", within("the withholding", context));
			assert.deepEqual(
				[publish().look, publish().effective, publish().reason?.key, publish().reason?.params],
				["withheld", true, "whoMayTick", ["moderate"]],
			);
			// Moderate itself turns off: its write takes Publish with it.
			assert.equal(held.line(bob.key)!.cells.moderate!.canTurn.off, true);
		});
	});

	// A cell's own row and its simulated writes change only its own tick: the party's other ticks stand.
	it("keeps a party's own giving tick standing under its cell's write: Publish given by its own Moderate", async () => {
		await withChained();
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const thing = await store.make({ kind: Chained.name, workspace: team, name: "Post", input: {}, by: BY }, context);
		await cell(team, thing, bob.party, "moderate", true);
		await cell(team, thing, bob.party, "publish", true);
		await holding(ann.principal, team, thing, async (held) => {
			const publish = held.line(bob.key)!.cells.publish!;
			// Its own row left out, Bob's Moderate still gives it; withholding it here leaves it in effect.
			assert.deepEqual(
				[publish.look, publish.effective, publish.others, publish.canTurn],
				["given", true, true, { on: false, off: false }],
			);
		});
	});
});

describe("a retired Make grant", () => {
	it("keeps its column, offering only the removal the store accepts", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const tick = `@make:${Board.name}`;
		await cell(team, team, bob.party, tick, true);
		await w.reload(
			BOARD_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await holding(ann.principal, team, team, async (held) => {
			const grant = held.line(bob.key)!.cells[tick]!;
			// Astra, round 5: it offered withheld, which `setTick` refuses for a kind nobody registers.
			assert.deepEqual([grant.local, grant.next, grant.reason?.key], ["given", ["none"], "makeRetired"]);
			await cell(team, team, bob.party, tick);
			await until(
				held.ref.lines,
				() => held.line(bob.key)?.cells[tick] === undefined,
				within("the column gone with its row", context),
			);
		});
	});
});

describe("what a table costs", () => {
	it("computes its lines linear in the cells: a manual row per person read once per computation", async (t: TestContext) => {
		const inspected = countRows(t);
		const samples: number[] = [];
		for (const n of [16, 32]) {
			const team = await plain(pi, `Team ${n}`);
			const ann = await person("Ann", team);
			await rows(team, team, ann.party, ["manageTicks"]);
			const note = await board(team, "note");
			for (let i = 0; i < n; i++) await cell(team, note, (await person(`P${i}`, team)).party, "write", true);
			const source = { workspace: team, thing: note, asker: ann.caller, persons: true, groups: true, agents: true };
			inspected.reset();
			const lines = whoMayList(engine.listReads(), source).rows;
			assert.equal(lines.length, n + 3);
			samples.push(inspected.count());
		}
		// Astra, round 5: 2,205 and 7,701 inspections, each cell searching every row (quadratic).
		assert.ok(samples[1]! <= 2.2 * samples[0]!, `${samples}`);
	});

	it("re-labels one agent among many persons reading none of them", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Session");
		const ann = await person("Ann", team, session);
		await rows(team, team, ann.party, ["manageTicks"]);
		const others = new Set<string>();
		for (let i = 0; i < 24; i++) others.add((await person(`P${i}`, team)).person);
		await store.putParty(
			{ workspace: team, party: { kind: "agent", session: sessionOf(session) }, source: BY },
			context,
		);
		await holding(ann.principal, team, team, async (held) => {
			const get = engine.c.persons.get.bind(engine.c.persons);
			let read = 0;
			t.mock.method(engine.c.persons, "get", (key: { readonly person: PersonId }) => {
				if (others.has(key.person)) read++;
				return get(key);
			});
			await store.rename({ thing: session, name: "After" }, context);
			assert.equal(held.line(partyKey({ kind: "agent", session: sessionOf(session) }))!.label, "After");
			// Astra, round 5: the 24 other persons were read 72 times (the table computed again whole).
			assert.equal(read, 0);
		});
	});

	// Astra, round 6, item 5: the patch re-collected the whole table (24 parties' manual rows read 96 times).
	it("re-labels one agent over the table its list prepared: no tick row read, its own or another's", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Session");
		const ann = await person("Ann", team, session);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		for (let i = 0; i < 24; i++) await cell(team, note, (await person(`P${i}`, team)).party, "write", true);
		await store.putParty(
			{ workspace: team, party: { kind: "agent", session: sessionOf(session) }, source: BY },
			context,
		);
		const inspected = countRows(t);
		await holding(ann.principal, team, note, async (held) => {
			inspected.reset();
			const patches = w.count(thingsPlugin.id("world-patches"));
			await store.rename({ thing: session, name: "After" }, context);
			assert.equal(held.line(partyKey({ kind: "agent", session: sessionOf(session) }))!.label, "After");
			assert.equal(w.count(thingsPlugin.id("world-patches")) - patches, 1);
			assert.equal(inspected.count(), 0);
		});
	});

	// Astra, round 6, item 8: each cell's simulated write read every tick row of its party (304 and 1,120 checks).
	it("computes a wide line's cells reading each of its party's rows once: a row changes only its own tick", async (t: TestContext) => {
		const samples: number[] = [];
		for (const n of [16, 32]) {
			const names = Array.from({ length: n }, (_, i) => `t${i}`);
			const Wide = testNames.thing(`wide${n}`, {
				version: 1,
				input: obj({}),
				ticks: Object.fromEntries(
					names.map((name) => [name, { label: { namespace: "test", key: name, params: [] } }]),
				),
			});
			await w.reload(
				BOARD_PLUGIN,
				context,
				defineFacet((host) => thingServer(host, Wide, { implement: () => ({}) })),
			);
			const team = await plain(pi, `Wide ${n}`);
			const ann = await person("Ann", team);
			const bob = await person("Bob", team);
			await rows(team, team, ann.party, ["manageTicks"]);
			const thing = await store.make({ kind: Wide.name, name: "wide", workspace: team, input: {}, by: BY }, context);
			for (const tick of names) await cell(team, thing, bob.party, tick, true);
			const reads = engine.listReads();
			const kinds = reads.kinds();
			const tickFor = kinds.tickFor.bind(kinds);
			let checks = 0;
			const mock = t.mock.method(kinds, "tickFor", (kind: KindName, tick: string) => {
				if (kind === Wide.name) checks++;
				return tickFor(kind, tick);
			});
			const source = { workspace: team, thing, asker: ann.caller, persons: true, groups: true, agents: true };
			const lines = whoMayList(reads, source).rows;
			mock.mock.restore();
			const bobs = lines.find((line) => line.partyKey === partyKey({ kind: "person", person: bob.person }))!;
			assert.equal(Object.keys(bobs.cells).length, n);
			assert.ok(names.every((tick) => bobs.cells[tick]?.local === "given" && bobs.cells[tick]?.effective));
			samples.push(checks);
		}
		assert.ok(samples[1]! <= 2.2 * samples[0]!, `${samples}`);
	});
});

/** Counts the tick rows a Who may computation inspects (each read of an entry of the rows `ticksAt` answers). */
function countRows(t: TestContext): { reset(): void; count(): number } {
	const ticksAt = engine.rules.ticksAt.bind(engine.rules);
	let inspected = 0;
	t.mock.method(engine.rules, "ticksAt", (workspace: WorkspaceId, thing: ThingOrWorkspaceId) => {
		const rows = ticksAt(workspace, thing);
		return new Proxy(rows, {
			get(target, key, receiver) {
				if (typeof key === "string" && /^\d+$/.test(key)) inspected++;
				return Reflect.get(target, key, receiver);
			},
		});
	});
	return {
		reset: () => {
			inspected = 0;
		},
		count: () => inspected,
	};
}
