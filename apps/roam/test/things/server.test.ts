// The things plugin's server facet (`server.ts`): every registered kind's data for workers and pages (`ThingKindsView`:
// ticks with labels, whom each is for and what it gives, as the registered contract has them; the version, the default
// ticks, the plugin that registered it), for a session's worker and a person alike; every registered workspace kind's
// data (Pi, the things plugin's, and a test plugin's area); a kind implementing an interface with its interface's ticks
// and its own, the interface named (a kind's plugin uninstalled gone from the list); a page's view of them over a link
// runs no query on the server and follows, while held, the uninstall and reinstall of a kind with an interface and of
// one without.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type PiRoamPrincipal,
	ThingKindsView,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PLUGIN } from "../../src/things/contract.ts";
import { DEVICES, Device, EMPTY, Local, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { BOARD, BOARD_PATH, BOARD_PLUGIN, Board, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

let w: World;

beforeEach(async () => {
	w = await world(context);
});

afterEach(() => w.close(context));

describe("the things plugin on the server", () => {
	it("gives every kind's data to a session's worker and a person, read from the registered contract", async () => {
		for (const principal of [
			{ kind: "worker", session: ids.session("s1") },
			{ kind: "person", person: ids.person("p"), name: "P" },
		] as const) {
			const kinds = await w.host.root(
				async (ctx) => {
					const view = await ctx.get(ThingKindsView, {});
					return until(view.kinds, (table) => table[Board.name] !== undefined, within("the board kind", ctx));
				},
				context,
				{ principal },
			);
			const board = kinds[Board.name]!;
			assert.deepEqual(
				board.ticks.map(({ name, for: of, gives }) => [name, of, gives]),
				[
					["bash", "agents", ["doBash"]],
					["draw", "all", ["doDraw"]],
					["look", "people", ["doLook"]],
					["moderate", "all", ["doModerate", "notes"]],
					["read", "all", ["doRead"]],
					["write", "all", ["doWrite", "read"]],
				],
			);
			assert.deepEqual(board.ticks[0]?.label, { namespace: "test", key: "bash", params: [] });
			assert.deepEqual([board.version, board.make, board.plugin], [1, Board.info.make, BOARD_PLUGIN]);
		}
	});

	it("gives every workspace kind's data: Pi, the things plugin's, and a test plugin's area", async () => {
		const view = await w.host.get(ThingKindsView, {}, context);
		const table = await until(
			view.workspaceKinds,
			(kinds) => kinds["pi.things.pi"] !== undefined && kinds[TestArea.name] !== undefined,
			within("the workspace kinds", context),
		);
		assert.deepEqual(
			[table["pi.things.pi"]?.plugin, table[TestArea.name]?.plugin, table[TestArea.name]?.leaf],
			[THINGS_PLUGIN, BOARD_PLUGIN, false],
		);
		view.release();
	});

	it("gives each kind implementing an interface its interface's ticks and its own, the interface named", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		const view = await w.host.get(ThingKindsView, {}, context);
		await until(view.kinds, (table) => table[Remote.name] !== undefined, within("the device kinds", context));
		const [local, remote] = [view.kinds.value[Local.name], view.kinds.value[Remote.name]];
		assert.deepEqual(
			[local?.ticks.map(({ name }) => name), local?.implements, local?.plugin, local?.make],
			[["use", "work"], Device.name, "test", null],
		);
		assert.deepEqual(
			[remote?.ticks.map(({ name }) => name), remote?.implements, remote?.plugin, remote?.make],
			[["edit", "use", "work"], Device.name, "test-remote", Remote.info.make],
		);
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await until(view.kinds, (table) => table[Remote.name] === undefined, within("the uninstall", context));
		assert.deepEqual(devicesOf(view.kinds.value), [Local.name]);
		view.release();
	});

	it("gives a page the kinds over a link with no query on the server, live across a reload while held", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		const [toServer, fromClient] = memoryLinkPair();
		const page = createHost<PiRoamPrincipal>({ onError: (error) => assert.fail(`page error ${error.kind}`) });
		w.host.accept(fromClient, { principal: { kind: "person", person: ids.person("p"), name: "P" } }, context);
		page.connect(toServer, { principal: { kind: "server" } }, context);
		await page.load([], context);
		try {
			const before = w.count("chord.query.runs");
			const view = page.hold(ThingKindsView, {}, context);
			const members = () => devicesOf(view.kinds.value);
			await until(view.state, (state) => state.kind === "live", within("held over the link", context));
			await until(view.kinds, (table) => table[Remote.name] !== undefined, within("the device kinds", context));
			assert.deepEqual(members(), ["test-remote.remote", "test.local"]);
			// The registries alone: no store read.
			assert.equal(w.count("chord.query.runs") - before, 0);
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await until(view.kinds, (table) => table[Remote.name] === undefined, within("the uninstall", context));
			await w.reload(REMOTE.name, context, REMOTE.facet);
			await until(view.kinds, (table) => table[Remote.name] !== undefined, within("the reinstall", context));
			assert.deepEqual(members(), ["test-remote.remote", "test.local"]);
			// A kind that implements no interface: its reinstall reaches the held view too.
			const board = view.kinds.value[Board.name];
			assert.ok(board !== undefined);
			await w.reload(BOARD_PATH, context, EMPTY);
			await until(view.kinds, (table) => table[Board.name] === undefined, within("the board's uninstall", context));
			await w.reload(BOARD_PATH, context, BOARD.facet);
			const table = await until(
				view.kinds,
				(now) => now[Board.name] !== undefined,
				within("the board's reinstall", context),
			);
			assert.deepEqual(table[Board.name], board);
			view.release();
		} finally {
			await page.close(context);
		}
	});
});

/** The kinds implementing the device interface in `kinds`, by name. */
function devicesOf(kinds: Readonly<Record<string, { readonly implements: string }>>): string[] {
	return Object.entries(kinds)
		.flatMap(([name, { implements: face }]) => (face === Device.name ? [name] : []))
		.sort();
}
