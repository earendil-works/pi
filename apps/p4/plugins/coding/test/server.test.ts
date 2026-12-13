// The coding plugin on the server (target §8, §20): no Coding workspace kind (the coding app is global and Pi opens
// with it); projects and sessions are made right in Pi, where Pi's seeded coding tools reach them from above.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { builtInPlugin, ids, pluginFacet } from "@earendil-works/p4/v1/testing";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { Project } from "../contract.ts";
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
