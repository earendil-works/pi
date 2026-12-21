// The coding plugin on the server (target §8, §20): no Coding workspace kind (the coding app is global and Pi opens
// with it); projects and sessions are made right in Pi, where Pi's seeded coding tools reach them from above; the
// app's pins: its mark served, its Selection listing the sessions its reader pinned below the root by newest
// activity, moving each on a report and dropping it once unpinned.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	MyMarks,
	SelectionList,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import { setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, ids, pluginFacet, within } from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { Project } from "../contract.ts";
import { Pinned, PinnedSessions } from "../pins.ts";
import codingServer from "../server.ts";

/** The coding plugin's server facet beside the sessions plugin's. */
const CODING = { name: "pi.coding", facet: codingServer };

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [
		...(await withMachines(context)),
		...(await withModels(context)),
		await pluginFacet(builtInPlugin("tools"), "server", context),
		CODING,
	]);
});

afterEach(() => s.close());

describe("the coding plugin's server", () => {
	it("serves no Coding kind; projects and sessions are made right in Pi, below Pi's coding tools", async () => {
		const refused = await s.n.things
			.makeWorkspace(
				{ kind: ids.kind("pi.coding.coding"), workspace: s.n.pi, name: "Coding", input: {}, by: BY },
				context,
			)
			.then(
				() => "made",
				(failure: unknown) => String(failure),
			);
		assert.notEqual(refused, "made");
		for (const kind of [Project.name, SessionWorkspace.name]) {
			const input = kind === Project.name ? { folder: await s.folder("/p") } : {};
			await s.n.things.makeWorkspace({ kind, workspace: s.n.pi, name: kind, input, by: BY }, context);
		}
		const below = s.n.world.rows("workspaces").filter((row) => row.parent === s.n.pi);
		assert.deepEqual(below.map((row) => row.kind).sort(), [SessionWorkspace.name, Project.name].sort());
		// Pi's seeded coding tools live in Pi, so every session below gets them from above (seeded after the start, by a
		// job of the things layer: waited for, as no watchable shows the rows read here).
		await eventually(
			() =>
				s.n.world
					.rows("places")
					.filter((row) => row.workspace === s.n.pi)
					.map((place) => s.n.world.rows("things").find((row) => row.thing === place.thing)?.kind),
			(tools) => tools.includes("pi.tools.coding"),
		);
	});
});

describe("the coding app's pins", () => {
	it("lists pins below the root newest first, reorders on activity and drops an unpinned session live", async () => {
		const project = await s.n.things.makeWorkspace(
			{ kind: Project.name, workspace: s.n.pi, name: "p3", input: { folder: await s.folder("/p3") }, by: BY },
			context,
		);
		const fix = await s.session("Fix", {}, project);
		const other = await s.session("Other", {}, project);
		const things = await s.n.host.get(Things, {}, context);
		const touch = (row: SessionId, time: number) =>
			setRowFacts(things, SessionWorkspace, { row, touchedAt: ids.epochMs(time) }, context);
		await touch(fix, 10);
		await touch(other, 20);
		const leo = await s.n.person("Leo");
		await s.n.host.root(
			async (ctx) => {
				const pinned = await ctx.get(SelectionList, {
					screen: "screen",
					selection: PinnedSessions.name,
					workspace: s.n.pi,
				});
				(await pinned.list.watch(ctx)).start(async () => {});
				const rows = (count: number, what: string) =>
					until(pinned.list, (list) => list?.rows.length === count, within(what, ctx));
				assert.deepEqual((await rows(0, "no pins")).rows, []);
				// The mark is served: a mark nobody serves is refused.
				const marks = await ctx.get(MyMarks, {});
				await marks.set({ workspace: fix, row: fix, mark: Pinned.name, value: true }, ctx);
				const [row] = (await rows(1, "Fix pinned")).rows;
				assert.deepEqual([row?.row, row?.marks], [fix, { [Pinned.name]: true }]);
				await marks.set({ workspace: other, row: other, mark: Pinned.name, value: true }, ctx);
				assert.deepEqual(
					(await rows(2, "both pinned")).rows.map((r) => r.row),
					[other, fix],
					"most recently active session first",
				);
				await touch(fix, 30);
				const changed = await until(
					pinned.list,
					(list) => list.rows.some((r) => r.row === fix && r.touchedAt === 30),
					within("Fix's new activity", ctx),
				);
				assert.deepEqual(
					changed.rows.map((r) => r.row),
					[fix, other],
					"activity moves Fix to the top",
				);
				await marks.set({ workspace: fix, row: fix, mark: Pinned.name, value: false }, ctx);
				assert.equal((await rows(1, "Fix unpinned")).rows[0]?.row, other);
				await marks.set({ workspace: other, row: other, mark: Pinned.name, value: false }, ctx);
				await rows(0, "last pin removed");
			},
			context,
			{ principal: leo },
		);
	});
});
