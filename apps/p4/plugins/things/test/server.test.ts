// The things plugin's server facet (`server.ts`): every registered kind's data for workers and pages
// (`ThingKindsView`: ticks with labels, whom each is for and what it gives, as the registered contract has them; the
// version, the default ticks, the plugin that registered it), for a session's worker and a person alike; every
// registered workspace kind's data (Pi and a plain workspace, the things plugin's); a kind implementing an interface
// with its interface's ticks and its own, the interface named (a kind's plugin uninstalled gone from the list); a
// page's view of them over a link runs no query on the server and follows a kind's uninstall and reinstall while held.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { THINGS_PLUGIN } from "../contract.ts";
import { ThingKindsView } from "../kinds-view.ts";
import { DEVICES, Device, Local, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { BOARD_PLUGIN, Board } from "./kinds.ts";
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
			assert.deepEqual(
				[board.version, board.defaultTicks, board.plugin],
				[1, Board.info.defaultTicks, BOARD_PLUGIN],
			);
		}
	});

	it("gives every workspace kind's data: Pi and a plain workspace, the things plugin's", async () => {
		const view = await w.host.get(ThingKindsView, {}, context);
		const table = await until(
			view.workspaceKinds,
			(kinds) =>
				kinds["@earendil-works/p4-things.pi"] !== undefined &&
				kinds["@earendil-works/p4-things.plain"] !== undefined,
			within("the workspace kinds", context),
		);
		assert.deepEqual(
			[
				table["@earendil-works/p4-things.pi"]?.plugin,
				table["@earendil-works/p4-things.plain"]?.plugin,
				table["@earendil-works/p4-things.plain"]?.leaf,
			],
			[THINGS_PLUGIN, THINGS_PLUGIN, false],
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
			[local?.ticks.map(({ name }) => name), local?.implements, local?.plugin, local?.makers],
			[["use", "work"], Device.name, "test-devices", "plugin"],
		);
		assert.deepEqual(
			[remote?.ticks.map(({ name }) => name), remote?.implements, remote?.plugin, remote?.makers],
			[["edit", "use", "work"], Device.name, "test-remote", "people"],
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
		const page = createHost<P4Principal>({ onError: (error) => assert.fail(`page error ${error.kind}`) });
		w.host.accept(fromClient, { principal: { kind: "person", person: ids.person("p"), name: "P" } }, context);
		page.connect(toServer, { principal: { kind: "server" } }, context);
		await page.load([], context);
		try {
			const before = w.count("chord.query.runs");
			const view = page.hold(ThingKindsView, {}, context);
			const members = () => devicesOf(view.kinds.value);
			await until(view.state, (state) => state.kind === "live", within("held over the link", context));
			await until(view.kinds, (table) => table[Remote.name] !== undefined, within("the device kinds", context));
			assert.deepEqual(members(), ["test.local", "test.remote"]);
			// The registries alone: no store read.
			assert.equal(w.count("chord.query.runs") - before, 0);
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await until(view.kinds, (table) => table[Remote.name] === undefined, within("the uninstall", context));
			await w.reload(REMOTE.name, context, REMOTE.facet);
			await until(view.kinds, (table) => table[Remote.name] !== undefined, within("the reinstall", context));
			assert.deepEqual(members(), ["test.local", "test.remote"]);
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
