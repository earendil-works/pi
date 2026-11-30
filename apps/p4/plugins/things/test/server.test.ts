// The things plugin's server facet (`server.ts`): every registered kind's data for workers and pages
// (`ThingKindsView`: ticks with labels, whom each is for and what it gives, as the registered contract has them; the
// version, the default grants, the plugin that registered it), for a session's worker and a person alike; the workspace
// family registered as a kind of the things plugin; the server's family members of Pi and a plain workspace.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { THINGS_PLUGIN } from "../contract.ts";
import { FamilyMemberRegistries, familyMembersIn } from "../family.ts";
import { ThingKindsView } from "../kinds-view.ts";
import { WorkspaceKind } from "../workspace.ts";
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
			{ kind: "worker", session: "s1" },
			{ kind: "person", id: "p", name: "P" },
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
					["write", "all", ["doWrite"]],
				],
			);
			assert.deepEqual(board.ticks[0]?.label, { namespace: "test", key: "bash", params: [] });
			assert.deepEqual(
				[board.version, board.defaultGrants, board.plugin],
				[1, Board.info.defaultGrants, BOARD_PLUGIN],
			);
			assert.equal(kinds[WorkspaceKind.name]?.plugin, THINGS_PLUGIN);
		}
	});

	it("serves the server's family members of the workspace family: Pi and a plain workspace", async () => {
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		const members = familyMembersIn(table, WorkspaceKind.familyMembers.server);
		assert.ok(members.has("things.pi") && members.has("things.plain"));
		assert.equal(members.get("things.pi")?.plugin, THINGS_PLUGIN);
	});
});
