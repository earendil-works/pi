// Who may served by the World (`who-may-lines.ts`; target §11, ERNDL-1247's tests): its lines (Everyone here, Agents,
// then the parties present and those a row names), its columns (a kind's ticks; a workspace's Make grants), each cell
// computed from the rules (none adds up the routes, shown inherited with the route; a cell write sets only the manual
// row, the other routes staying; ✕ on a person's row by every route, the owner's too; the owner's Manage ticks locked;
// ✕ on the Agents row vetoing every agent route; below the link only none ↔ withheld; `next` in the cycle's order,
// only for a Manage ticks holder; `canTurn` as `toggle` writes); admission (let in, or Manage ticks on a thing
// available here); a guest's table (the fixed lines and their own); the Agents line equal to `Gives(AGENTS)`; live
// (a revoke denies, Manage ticks lost turn `next` empty); a session's rename re-labels its agent's line by key.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Cell,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Line,
	type P4Principal,
	type Reference,
	until,
	WhoMay,
} from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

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

const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);
const board = (workspace: string, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person put into each of `workspaces`: their principal and party. */
async function person(name: string, ...workspaces: string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces) await store.putParty({ workspace, party, source: BY }, context);
	return { id, party, principal: { kind: "person", id, name } as P4Principal };
}

/** Gives (or withholds) `party` `ticks` on `thing` at `workspace`, as source `BY`. */
const rows = (workspace: string, thing: string, party: Party, ticks: readonly string[], gives = true) =>
	store.setTicks({ source: BY, ticks: ticks.map((tick) => ({ workspace, thing, party, tick, gives })) }, context);

/** The cell's manual row: given, withheld or gone (`undefined`). */
const cell = (workspace: string, thing: string, party: Party, tick: string, gives?: boolean) =>
	store.setTick({ workspace, thing, party, tick, ...(gives === undefined ? {} : { gives }) }, context);

/** A table as a page holds it: its columns and lines now (every page loaded). */
type Held = { readonly ref: Reference<typeof WhoMay>; lines(): readonly Line[]; line(key: string): Line | undefined };

/** Runs `fn` as `principal` holding the Who may table of `thing` in `workspace`. */
function holding(
	principal: P4Principal,
	workspace: string,
	thing: string,
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(
				WhoMay,
				{ workspace, thing, view: "screen", persons: true, groups: true, agents: true },
				{ readyTimeout: 500 },
			);
			(await ref.lines.watch(ctx)).start(async () => {});
			await until(ref.lines, (list) => list !== undefined, within("the first page", ctx));
			while (ref.lines.value.moreAfter) await ref.more(ctx);
			const lines = () => ref.lines.value.rows;
			await fn({ ref, lines, line: (key) => lines().find((line) => line.key === key) }, ctx);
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
				held.lines().map(({ key, label }) => (key === "everyone" || key === "agents" ? key : label)),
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
			assert.equal(held.line(`person/${ann.id}`)!.cells.bash, undefined);
			assert.equal(held.line("agents")!.cells.look, undefined);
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
			const bobRead = () => held.line(`person/${bob.id}`)!.cells.read!;
			assert.deepEqual(shape(bobRead()), ["inherited", true, "none", ["given", "withheld"]]);
			assert.equal(bobRead().reason?.key, "whoMayEveryone");
			assert.equal(held.line("everyone")!.cells.read!.reason?.key, "whoMayDefault");
			await cell(team, note, bob.party, "read", false);
			// The kind's default row stays a route: Bob's ✕ withholds it from him, and others still gives it.
			assert.deepEqual(shape(bobRead()), ["withheld", false, "withheld", ["none", "given"]]);
			assert.deepEqual([bobRead().others, bobRead().canTurn], [true, { on: true, off: false }]);
			assert.deepEqual(shape(held.line("everyone")!.cells.read), ["inherited", true, "none", ["given", "withheld"]]);
			await cell(team, note, bob.party, "write", true);
			assert.deepEqual(shape(held.line(`person/${bob.id}`)!.cells.write), [
				"given",
				true,
				"given",
				["withheld", "none"],
			]);
			assert.deepEqual(held.line(`person/${bob.id}`)!.cells.write!.canTurn, { on: false, off: true });
		});
	});

	it("withholds by every route on a person's ✕, the owner's route included; an owner's Manage ticks are locked", async () => {
		const team = await plain(pi, "Team");
		const owner = await store.machineOwner({}, context);
		const principal: P4Principal = { kind: "person", id: owner.person, name: owner.name };
		const party: Party = { kind: "person", person: owner.person };
		const note = await board(team, "note");
		await rows(team, note, party, ["read", "write"], false);
		await holding(principal, team, note, async (held) => {
			const mine = held.line(`person/${owner.person}`)!;
			assert.deepEqual([mine.cells.read!.effective, mine.cells.write!.effective], [false, false]);
			assert.equal(mine.cells.draw!.effective, true);
		});
		await store.putParty({ workspace: team, party, source: BY }, context);
		await holding(principal, team, team, async (held) => {
			const manage = held.line(`person/${owner.person}`)?.cells.manageTicks;
			assert.deepEqual([manage?.look, manage?.next, manage?.reason?.key], ["locked", [], "ownerManageTicks"]);
		});
	});

	it("vetoes every agent route on a ✕ on the Agents row: a named agent's ✓ is no use, given not offered", async () => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Fix");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const agent: Party = { kind: "agent", session };
		await store.putParty({ workspace: team, party: agent, source: BY }, context);
		const note = await board(team, "note");
		await cell(team, note, { kind: "agents" }, "write", false);
		await cell(team, note, agent, "write", true);
		await holding(ann.principal, team, note, async (held) => {
			const named = held.line(`agent/${session}`)!.cells.write!;
			assert.deepEqual([named.look, named.effective, named.reason?.key], ["given", false, "whoMayVetoed"]);
			assert.deepEqual(named.next, ["withheld", "none"]);
			// The Agents line's own ✕ is the veto: clearing it, or giving, may take effect.
			assert.deepEqual(held.line("agents")!.cells.write!.next, ["none", "given"]);
		});
	});

	it("offers only none ↔ withheld below the link, saying why", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		await rows(deploy, deploy, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await holding(ann.principal, deploy, note, async (held) => {
			const read = held.line("everyone")!.cells.read!;
			assert.deepEqual([read.next, read.reason?.key], [["withheld"], "belowLink"]);
		});
	});

	it("offers nothing to a viewer without Manage ticks, live as they lose them; a revoke denies the table", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await rows(team, team, ann.party, ["manageTicks"]);
		const note = await board(team, "note");
		await holding(ann.principal, team, note, async (held, ctx) => {
			assert.ok(held.line("everyone")!.cells.read!.next.length > 0);
			await rows(team, team, ann.party, ["manageTicks"], false);
			const read = held.line("everyone")!.cells.read!;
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
			const bobs = held.line(`person/${bob.id}`)!.cells;
			assert.deepEqual([bobs[`@make:${Board.name}`]?.effective, bobs["@make:*"]?.effective], [true, false]);
			assert.equal(bobs[`@make:${Board.name}`]?.reason?.key, "whoMayDefault");
			await rows(team, team, { kind: "everyone" }, ["@make:*"]);
			assert.equal(held.line("everyone")!.cells["@make:*"]?.effective, true);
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

	it("shows a guest the fixed lines and their own, and a Guests group's line read-only", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.id, source: BY }, context);
		await store.putParty({ workspace: team, party: { kind: "group", group: guests }, source: BY }, context);
		const note = await board(team, "note");
		await holding(kim.principal, team, note, async (held) => {
			assert.deepEqual(
				held.lines().map(({ key }) => key),
				["everyone", "agents", `person/${kim.id}`],
			);
		});
		await rows(team, team, ann.party, ["manageTicks"]);
		await holding(ann.principal, team, note, async (held) => {
			const read = held.line(`group/${guests}`)!.cells.read!;
			assert.deepEqual([read.next, read.reason?.key], [[], "guestsNoCells"]);
		});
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
		const gives = await w.host.get(Gives, { workspace: team, caller: "agents" }, context);
		const answered = new Set(gives.answers.value[note]?.ticks ?? []);
		gives.release();
		await holding(ann.principal, team, note, async (held) => {
			const line = held.line("agents")!;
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
		await store.putParty({ workspace: team, party: { kind: "agent", session }, source: BY }, context);
		const note = await board(team, "note");
		const elsewhere = await board(other, "elsewhere");
		await holding(ann.principal, other, elsewhere, async (unrelated) => {
			await holding(ann.principal, team, note, async (held) => {
				assert.equal(held.line(`agent/${session}`)!.label, "Fix");
				const [lists, computes] = [w.count("things.world.lists"), w.count("things.world.computes")];
				await store.rename({ thing: session, name: "Deploy" }, context);
				assert.equal(held.line(`agent/${session}`)!.label, "Deploy");
				// The rename decides access at the session only: the table at Team is asked by key; Other's not at all.
				assert.equal(w.count("things.world.lists") - lists, 1);
				assert.equal(w.count("things.world.computes") - computes, 0);
				assert.ok(unrelated.lines().length > 0);
			});
		});
	});
});
