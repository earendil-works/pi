// The machine picker's projection (`machines.ts`, `Machines { workspace }`, target §14): the machines a caller is let in
// on in a workspace, of every machine kind, whole, in id order, each with the machine rule's answer (a person needs
// Use: one let in only by a kind's own Edit sees it, not usable) and whether the Agents party has Work there (withheld
// here, or vetoed above, it hasn't); a machine with no tick for the caller, or hidden in the workspace from a
// non-holder, is absent; things of other kinds never show; live: a tick, a link, a rename, an unlink and an uninstall
// reach an open object; for a person or an agent present in the workspace (a row of the answers: an inherited property
// is none), never anyone else or the server; it runs no query, and a change no row shows sends nothing; a reload of the
// plugin keeps an open picker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { MachineRow } from "@earendil-works/p4/v1";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	Machines,
	type P4Principal,
	type Party,
	type Reference,
	type Static,
	type ThingId,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { BY, type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { Board } from "../../things/test/kinds.ts";
import environmentsServer from "../server.ts";
import { BOXES, TestBox } from "./test-machine.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The environments plugin's name. */
const ENVIRONMENTS = "@earendil-works/p4-environments";

/** A machine row. */
type Row = Static<typeof MachineRow>;

/** The Agents party. */
const AGENTS: Party = { kind: "agents" };

let n: KindServer<typeof ThisDevice>;
/** This device's thing. */
let device: ThingId;

beforeEach(async () => {
	n = await kindServer({ name: ENVIRONMENTS, root: ROOT, server: environmentsServer }, ThisDevice, context, [BOXES]);
	const one = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = await until(one.thing, (thing) => thing !== "", within("This device", context));
	one.release();
});

afterEach(() => n.close());

/** A box made in `where`, named `name`. */
const box = (where: WorkspaceId, name: string) =>
	n.things.make({ kind: TestBox.name, name, workspace: where, input: {}, by: BY }, context);

/** A thing of another kind (the test host's board) made in `where`. */
const board = (where: WorkspaceId) =>
	n.things.make({ kind: Board.name, name: "Plans", workspace: where, input: {}, by: BY }, context);

/** Gives (or withholds) `party` tick `tick` on `thing` in `where`. */
const tick = (where: WorkspaceId, thing: ThingId, party: Party, name: string, gives: boolean) =>
	n.tick(where, thing, party, name, gives);

/** Runs `fn` with `principal` holding `Machines { workspace }`, its rows watched. */
function picking<T>(
	principal: P4Principal,
	workspace: WorkspaceId,
	fn: (picker: Reference<typeof Machines>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return n.host.root(
		async (ctx) => {
			const picker = await ctx.get(Machines, { workspace }, { readyTimeout: 500 });
			return fn(picker, ctx);
		},
		context,
		{ principal },
	);
}

/** Waits until `picker`'s rows satisfy `done`; the rows. */
const rowsWhen = (picker: Reference<typeof Machines>, done: (rows: readonly Row[]) => boolean, ctx: Ctx<P4Principal>) =>
	until(picker.machines, done, within("the machines", ctx));

describe("the rows", () => {
	it("are every machine the caller is let in on, of every kind, in id order, with the machine rule's answer", async () => {
		const buildBox = await box(n.pi, "build-box");
		await board(n.pi);
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker) => {
			const expected = [
				{ machine: device, name: "This device", usable: true, agentsWork: true },
				{ machine: buildBox, name: "build-box", usable: true, agentsWork: true },
			].sort((a, b) => (a.machine < b.machine ? -1 : 1));
			assert.deepEqual(picker.machines.value, expected);
		});
	});

	it("are in id order, whatever order the machines were made in", async () => {
		const made = [device];
		// Made until the order they were made in is not their ids' order, so the order shown can only be the sort's.
		while (made.length < 3 || made.every((id, i) => i === 0 || made[i - 1]! < id)) made.push(await box(n.pi, "box"));
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker) => {
			assert.deepEqual(
				picker.machines.value.map(({ machine }) => machine),
				[...made].sort(),
				"the machines by id",
			);
		});
	});

	it("show a machine the person is let in on by its kind's own Edit only as not usable", async () => {
		const buildBox = await box(n.pi, "build-box");
		const leo = await n.person("Leo");
		const party: Party = { kind: "person", person: leo.person };
		await tick(n.pi, buildBox, party, "use", false);
		await tick(n.pi, buildBox, party, "edit", true);
		await tick(n.pi, device, party, "use", false);
		await picking(leo, n.pi, async (picker) => {
			assert.deepEqual(picker.machines.value, [
				{ machine: buildBox, name: "build-box", usable: false, agentsWork: true },
			]);
		});
	});

	it("leave out a machine hidden in the workspace from a person without Hide", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		await n.things.setSwitch({ workspace: family, item: { kind: "thing", thing: device }, shown: false }, context);
		await picking(leo, family, async (picker) => {
			assert.deepEqual(picker.machines.value, []);
		});
	});

	it("say the agents may not work where their Work is withheld here, or vetoed above", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const buildBox = await box(n.pi, "build-box");
		await tick(family, device, AGENTS, "work", false);
		await tick(n.pi, buildBox, AGENTS, "work", false);
		await picking(leo, family, async (picker) => {
			const rows = picker.machines.value;
			assert.deepEqual(
				rows.map(({ machine, agentsWork }) => [machine, agentsWork]),
				[
					[device, false],
					[buildBox, false],
				].sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
			);
		});
	});
});

describe("live", () => {
	it("a tick, a link, a rename and an unlink reach an open picker", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const party: Party = { kind: "person", person: leo.person };
		const other = await n.workspace(ids.session("s2"));
		const buildBox = await box(other, "build-box");
		await picking(leo, family, async (picker, ctx) => {
			assert.deepEqual(
				picker.machines.value.map(({ machine }) => machine),
				[device],
			);
			await tick(family, device, party, "use", false);
			await rowsWhen(picker, (rows) => rows.length === 0, ctx);
			await n.things.setTicks(
				{ source: BY, ticks: [{ workspace: family, thing: device, party, tick: "use" }] },
				context,
			);
			await rowsWhen(picker, (rows) => rows[0]?.usable === true, ctx);
			await n.things.link({ workspace: family, thing: buildBox }, context);
			await rowsWhen(picker, (rows) => rows.some(({ machine }) => machine === buildBox), ctx);
			await n.things.rename({ thing: buildBox, name: "build-box 2" }, context);
			await rowsWhen(picker, (rows) => rows.some(({ name }) => name === "build-box 2"), ctx);
			await n.things.unlink({ workspace: family, thing: buildBox }, context);
			await rowsWhen(picker, (rows) => !rows.some(({ machine }) => machine === buildBox), ctx);
		});
	});

	it("an uninstalled machine kind's things leave the picker, and come back with it", async () => {
		const buildBox = await box(n.pi, "build-box");
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker, ctx) => {
			await rowsWhen(picker, (rows) => rows.length === 2, ctx);
			await n.world.reload(
				BOXES.name,
				context,
				defineFacet(() => {}),
			);
			await rowsWhen(picker, (rows) => rows.length === 1 && rows[0]!.machine === device, ctx);
			await n.world.reload(BOXES.name, context, BOXES.facet);
			await rowsWhen(picker, (rows) => rows.some(({ machine }) => machine === buildBox), ctx);
		});
	});
});

describe("a reload of the plugin", () => {
	it("keeps an open picker: it binds again with the same rows, and follows changes after", async () => {
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker, ctx) => {
			const before = picker.machines.value;
			await n.reload();
			await until(picker.state, (state) => state.kind === "live", within("bound again", ctx));
			assert.deepEqual(picker.machines.value, before);
			await tick(n.pi, device, AGENTS, "work", false);
			await rowsWhen(picker, (rows) => rows[0]?.agentsWork === false, ctx);
		});
		assert.deepEqual(n.world.errors, []);
	});
});

describe("who may hold it", () => {
	it("a person and an agent present in the workspace; nobody else, and never the server", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const kim = await n.person("Kim", await n.workspace(ids.session("s2")));
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		await picking(agent, family, async (picker) => {
			assert.deepEqual(picker.machines.value, [
				{ machine: device, name: "This device", usable: true, agentsWork: true },
			]);
		});
		await picking(leo, family, async (picker) => assert.equal(picker.machines.value.length, 1));
		await refused(
			picking(kim, family, async () => undefined),
			"forbidden",
			"notHere",
		);
		await refused(
			picking({ kind: "server" }, family, async () => undefined),
			"forbidden",
			"notHere",
		);
	});

	// Astra, round 1: `workspace` is the caller's text; a property every object inherits is no workspace's row.
	it("refuses a workspace that is only an inherited property of the answers (toString, constructor)", async () => {
		const leo = await n.person("Leo");
		await refused(
			picking(leo, ids.workspace("toString"), async () => undefined),
			"forbidden",
			"notHere",
		);
		await refused(
			picking(leo, ids.workspace("constructor"), async () => undefined),
			"forbidden",
			"notHere",
		);
	});

	it("loses a person taken out of the workspace", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		await picking(leo, family, async (picker, ctx) => {
			await n.things.removeParty({ workspace: family, party: { kind: "person", person: leo.person } }, context);
			await until(picker.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});
});

describe("its cost", () => {
	it("runs no query, and sends nothing for a change no row shows", async () => {
		const leo = await n.person("Leo");
		const notebook = await board(n.pi);
		await picking(leo, n.pi, async (picker, ctx) => {
			const first = picker.machines.value;
			const values: (readonly Row[])[] = [];
			const watch = await picker.machines.watch(ctx);
			watch.start(async (call) => {
				if (call.kind === "value" && call.value !== first) values.push(call.value);
			});
			const runs = n.count("chord.query.runs");
			// A tick on another kind's thing changes the caller's answers, not a row: nothing is sent.
			await tick(n.pi, notebook, { kind: "person", person: leo.person }, "read", false);
			await tick(n.pi, device, AGENTS, "work", false);
			await rowsWhen(picker, (rows) => rows[0]?.agentsWork === false, ctx);
			await watch.stop();
			assert.equal(n.count("chord.query.runs"), runs);
			assert.deepEqual(
				values.map((rows) => rows.map(({ agentsWork }) => agentsWork)),
				[[false]],
				"one new value: the Agents' Work withheld",
			);
		});
	});
});
