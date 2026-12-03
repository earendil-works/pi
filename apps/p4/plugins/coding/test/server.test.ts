// Coding on the server (ERNDL-1275 test 2, as far as it is built): a new Coding comes with no thing of its own until
// ERNDL-1268 registers the coding tools (and ERNDL-1266 the subagents), and holds projects and sessions right below.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SessionWorkspace } from "@earendil-works/p4/v1";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "../../sessions/test/sessions.ts";
import { BY } from "../../things/test/kind-server.ts";
import { Coding, Project } from "../contract.ts";
import codingServer from "../server.ts";

/** The coding plugin's server facet beside the sessions plugin's. */
const CODING = { name: "@earendil-works/p4-coding", facet: codingServer };

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS, CODING]);
});

afterEach(() => s.close());

describe("Coding", () => {
	it("comes with no thing of its own and holds projects and sessions right below", async () => {
		const coding = await s.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: s.n.pi, name: "Coding", input: {}, by: BY },
			context,
		);
		assert.deepEqual(
			s.n.world.rows("links").filter((row) => row.workspace === coding),
			[],
		);
		for (const kind of [Project.name, SessionWorkspace.name]) {
			const input = kind === Project.name ? { folder: "/p" } : {};
			await s.n.things.makeWorkspace({ kind, workspace: coding, name: kind, input, by: BY }, context);
		}
		const below = s.n.world.rows("workspaces").filter((row) => row.parent === coding);
		assert.deepEqual(below.map((row) => row.kind).sort(), [SessionWorkspace.name, Project.name].sort());
	});
});
