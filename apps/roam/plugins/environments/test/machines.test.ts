// The machine picker's projection (`machines.ts`, `Machines { workspace }`, target §14): the machines a caller is let in
// on in a workspace, of every machine kind, a whole list by folded name, then id, each with the machine rule's answer
// (`access`: a person hands-on with Use, watching with Read alone) and whether the Agents party has Work there
// (withheld here, or vetoed above, it hasn't); a machine with no tick for the caller, or hidden in the workspace from a
// non-holder, is absent; things of other kinds never show; live: a tick, a link, a rename, an unlink and an uninstall
// reach an open object; for a person or an agent present in the workspace (a row of the answers: an inherited property
// is none), never anyone else or the server; it runs no query, a change no row shows sends nothing, and a change of
// one machine tells its row alone; a reload of the plugin keeps an open picker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BOXES, TestBox } from "../../../test/test-machine.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { BOARD, Board } from "../../../test/things/kinds.ts";
import { type MachineRow, Machines, ThisDevice } from "../contract.ts";
import environmentsServer from "../server.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The environments plugin's name. */
const ENVIRONMENTS = "pi.environments";

/** A machine row. */
type Row = Static<typeof MachineRow>;

let n: KindServer<typeof ThisDevice>;
/** This device's thing. */
let device: ThingId;

beforeEach(async () => {
	n = await kindServer({ name: ENVIRONMENTS, root: ROOT, server: environmentsServer }, ThisDevice, context, [
		BOXES,
		BOARD,
	]);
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

/** Runs `fn` with `principal` holding `Machines { workspace }`, its rows watched. */
function picking<T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (picker: Reference<typeof Machines>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return n.host.root(
		async (ctx) => {
			const picker = await ctx.get(Machines, { workspace });
			return fn(picker, ctx);
		},
		context,
		{ principal },
	);
}

/** Waits until `picker`'s rows satisfy `done` (a list: followed meanwhile); the rows. */
const rowsWhen = async (
	picker: Reference<typeof Machines>,
	done: (rows: readonly Row[]) => boolean,
	ctx: Ctx<PiRoamPrincipal>,
) => (await until(picker.machines, ({ rows }) => done(rows), within("the machines", ctx))).rows;

/** `picker`'s rows now (a list: followed for the look). */
const rowsNow = (picker: Reference<typeof Machines>, ctx: Ctx<PiRoamPrincipal>) => rowsWhen(picker, () => true, ctx);

describe("the rows", () => {
	it("are every machine the caller is let in on, of every kind, by name, with the machine rule's answer", async () => {
		const buildBox = await box(n.pi, "build-box");
		await board(n.pi);
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker, ctx) => {
			assert.deepEqual(await rowsNow(picker, ctx), [
				{
					machine: buildBox,
					name: "build-box",
					sortName: "build-box",
					access: "use",
					agentsWork: true,
					status: "ready",
				},
				{
					machine: device,
					name: "This device",
					sortName: "this device",
					access: "use",
					agentsWork: true,
					status: "ready",
				},
			]);
		});
	});

	it("are by folded name (case and accents aside), then id, whatever order they came in", async () => {
		const zed = await box(n.pi, "Zed");
		const eclair = await box(n.pi, "Éclair");
		const alpha = await box(n.pi, "alpha");
		const twin = await box(n.pi, "alpha");
		const leo = await n.person("Leo");
		await picking(leo, n.pi, async (picker, ctx) => {
			assert.deepEqual(
				(await rowsNow(picker, ctx)).map(({ machine }) => machine),
				[...[alpha, twin].sort(), eclair, device, zed],
				"alpha (two, by id), Éclair, This device, Zed",
			);
		});
	});

	it("leave out a machine hidden in the workspace from a person without Hide", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		await n.things.setSwitch({ workspace: family, item: { kind: "thing", thing: device }, shown: false }, context);
		await picking(leo, family, async (picker, ctx) => {
			assert.deepEqual(await rowsNow(picker, ctx), []);
		});
	});

	it("say a new session's agents may work on every machine here (Work from Viewer; they are Participant at least)", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const buildBox = await box(n.pi, "build-box");
		await picking(leo, family, async (picker, ctx) => {
			const rows = await rowsNow(picker, ctx);
			assert.deepEqual(
				rows.map(({ machine, agentsWork }) => [machine, agentsWork]),
				[
					[buildBox, true],
					[device, true],
				],
			);
		});
	});
});

describe("live", () => {
	it("a switch, a move, a rename and a removal reach an open picker", async () => {
		const family = await n.workspace(ids.session("s1"));
		// A Participant: no Hide, so a machine hidden here leaves the picker (and no Use: they watch it).
		const leo = await n.person("Leo", family);
		await n.things.setRole(
			{ workspace: family, party: { kind: "person", person: leo.person }, role: "participant", source: BY, by: BY },
			context,
		);
		const other = await n.workspace(ids.session("s2"));
		const buildBox = await box(other, "build-box");
		await picking(leo, family, async (picker, ctx) => {
			assert.deepEqual(
				(await rowsNow(picker, ctx)).map(({ machine }) => machine),
				[device],
			);
			const device1 = { kind: "thing", thing: device } as const;
			await n.things.setSwitch({ workspace: family, item: device1, shown: false }, context);
			await rowsWhen(picker, (rows) => rows.length === 0, ctx);
			await n.things.setSwitch({ workspace: family, item: device1 }, context);
			await rowsWhen(picker, (rows) => rows[0]?.machine === device && rows[0].access === "read", ctx);
			await n.things.move({ workspace: family, from: other, thing: buildBox }, context);
			await rowsWhen(picker, (rows) => rows.some(({ machine }) => machine === buildBox), ctx);
			await n.things.rename({ thing: buildBox, name: "build-box 2" }, context);
			await rowsWhen(picker, (rows) => rows.some(({ name }) => name === "build-box 2"), ctx);
			await n.things.remove({ workspace: family, thing: buildBox }, context);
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
			const before = await rowsNow(picker, ctx);
			await n.reload();
			await until(picker.state, (state) => state.kind === "live", within("bound again", ctx));
			assert.deepEqual(await rowsNow(picker, ctx), before);
			await n.things.rename({ thing: device, name: "This box" }, context);
			await rowsWhen(picker, (rows) => rows[0]?.name === "This box", ctx);
		});
		assert.deepEqual(n.world.errors, []);
	});
});

describe("who may hold it", () => {
	it("a person and an agent present in the workspace; nobody else, and never the server", async () => {
		const family = await n.workspace(ids.session("s1"));
		const leo = await n.person("Leo", family);
		const kim = await n.person("Kim", await n.workspace(ids.session("s2")));
		const agent: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };
		await picking(agent, family, async (picker, ctx) => {
			assert.deepEqual(await rowsNow(picker, ctx), [
				{
					machine: device,
					name: "This device",
					sortName: "this device",
					access: "use",
					agentsWork: true,
					status: "ready",
				},
			]);
		});
		await picking(leo, family, async (picker, ctx) => assert.equal((await rowsNow(picker, ctx)).length, 1));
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
			await n.things.unsetRole({ workspace: family, party: { kind: "person", person: leo.person } }, context);
			await until(picker.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});
});

describe("its cost", () => {
	it("runs no query, and sends nothing for a change no row shows", async () => {
		const leo = await n.person("Leo");
		const notebook = await board(n.pi);
		await picking(leo, n.pi, async (picker, ctx) => {
			const values: (readonly Row[])[] = [];
			const watch = await picker.machines.watch(ctx);
			watch.start(async (call) => {
				if (call.kind === "value") values.push(call.value.rows);
			});
			const runs = n.count("chord.query.runs");
			// A role on another kind's thing changes the caller's answers, not a row: nothing is sent.
			await n.role(n.pi, notebook, { kind: "person", person: leo.person }, "viewer");
			await n.things.rename({ thing: device, name: "This box" }, context);
			await rowsWhen(picker, (rows) => rows[0]?.name === "This box", ctx);
			await watch.stop();
			assert.equal(n.count("chord.query.runs"), runs);
			assert.deepEqual(
				values.map((rows) => rows.map(({ name }) => name)),
				[["This box"]],
				"one new value: the rename",
			);
		});
	});

	it("tells a change of one machine as its row alone", async () => {
		const leo = await n.person("Leo");
		await box(n.pi, "a box");
		await picking(leo, n.pi, async (picker, ctx) => {
			const ops: (readonly unknown[])[] = [];
			const watch = await picker.machines.watch(ctx);
			watch.start(async (call) => {
				if (call.kind === "value") ops.push(...call.ops);
			});
			await n.things.rename({ thing: device, name: "This box" }, context);
			await rowsWhen(picker, (rows) => rows[1]?.name === "This box", ctx);
			await watch.stop();
			assert.ok(ops.length > 0, "the rename told");
			assert.deepEqual(
				ops.filter((op) => !(Array.isArray(op[1]) && op[1][0] === "rows" && op[1][1] === 1)),
				[],
				"only This device's row (the second) changes",
			);
		});
	});
});
