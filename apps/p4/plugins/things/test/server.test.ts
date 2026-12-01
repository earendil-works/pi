// The things plugin's server facet (`server.ts`): every registered kind's data for workers and pages
// (`ThingKindsView`: ticks with labels, whom each is for and what it gives, as the registered contract has them; the
// version, the default ticks, the plugin that registered it), for a session's worker and a person alike; the workspace
// family registered as a kind of the things plugin; the server's family members of Pi and a plain workspace; a family's
// ticks once, with its installed members as the server decides them (each member's plugin, version and makers; a
// member uninstalled gone from the list); a page's view of them over a link runs no query on the server and follows a
// member's uninstall and reinstall while held.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { THINGS_PLUGIN } from "../contract.ts";
import { FamilyMemberRegistries, familyMembersIn, memberFingerprint } from "../family.ts";
import { ThingKindsView } from "../kinds-view.ts";
import { WorkspaceKind } from "../workspace.ts";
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
				[board.version, board.defaultTicks, board.plugin],
				[1, Board.info.defaultTicks, BOARD_PLUGIN],
			);
			assert.equal(kinds[WorkspaceKind.name]?.plugin, THINGS_PLUGIN);
		}
	});

	it("serves the server's family members of the workspace family: Pi and a plain workspace", async () => {
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		const members = familyMembersIn(table, WorkspaceKind);
		assert.ok(members.has("things.pi") && members.has("things.plain"));
		assert.equal(members.get("things.pi")?.plugin, THINGS_PLUGIN);
	});

	it("gives a family's ticks once and its installed members, each with its plugin, version and makers", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		const view = await w.host.get(ThingKindsView, {}, context);
		const device = () => view.kinds.value[Device.name];
		await until(view.kinds, (table) => table[Device.name] !== undefined, within("the device family", context));
		assert.deepEqual(
			device()?.ticks.map(({ name }) => name),
			["edit", "use", "work"],
		);
		assert.deepEqual(
			[...(device()?.familyMembers ?? [])].sort((a, b) => a.familyMember.localeCompare(b.familyMember)),
			[
				{
					familyMember: "test.local",
					plugin: "test-devices",
					version: 1,
					fingerprint: memberFingerprint(Local.data),
					makers: "plugin",
				},
				{
					familyMember: "test.remote",
					plugin: "test-remote",
					version: 2,
					fingerprint: memberFingerprint(Remote.data),
					makers: "people",
				},
			],
		);
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await until(
			view.kinds,
			(table) => table[Device.name]?.familyMembers.length === 1,
			within("the uninstall", context),
		);
		assert.deepEqual(membersOf(device()), ["test.local"]);
		view.release();
	});

	it("gives a page its family members over a link with no query on the server, live across a reload while held", async () => {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		const [toServer, fromClient] = memoryLinkPair();
		const page = createHost<P4Principal>({ onError: (error) => assert.fail(`page error ${error.kind}`) });
		w.host.accept(fromClient, { principal: { kind: "person", id: "p", name: "P" } }, context);
		page.connect(toServer, { principal: { kind: "server" } }, context);
		await page.load([], context);
		try {
			const before = w.count("chord.query.runs");
			const view = page.hold(ThingKindsView, {}, context);
			const members = () => membersOf(view.kinds.value[Device.name]).sort();
			await until(view.state, (state) => state.kind === "live", within("held over the link", context));
			await until(view.kinds, (table) => table[Device.name] !== undefined, within("the device family", context));
			assert.deepEqual(members(), ["test.local", "test.remote"]);
			// The registries alone: no store read.
			assert.equal(w.count("chord.query.runs") - before, 0);
			await w.reload(REMOTE.name, context, NO_REMOTE);
			await until(
				view.kinds,
				(table) => table[Device.name]?.familyMembers.length === 1,
				within("the uninstall", context),
			);
			await w.reload(REMOTE.name, context, REMOTE.facet);
			await until(
				view.kinds,
				(table) => table[Device.name]?.familyMembers.length === 2,
				within("the reinstall", context),
			);
			assert.deepEqual(members(), ["test.local", "test.remote"]);
			view.release();
		} finally {
			await page.close(context);
		}
	});
});

/** The family members a kind's data lists. */
function membersOf(
	kind: { readonly familyMembers: readonly { readonly familyMember: string }[] } | undefined,
): string[] {
	return (kind?.familyMembers ?? []).map(({ familyMember }) => familyMember);
}
