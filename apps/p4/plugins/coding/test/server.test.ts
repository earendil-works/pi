// Coding on the server (ERNDL-1275 test 2, as far as it is built): a Coding (here the one a fresh Pi comes with) comes
// with its fixed coding tools (its subagents come with ERNDL-1266) and empty Base instructions, a starter thing, and
// holds projects and sessions right below.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	CodingToolsKind,
	BACKGROUND_CONTEXT as context,
	InstructionsKind,
	SessionWorkspace,
} from "@earendil-works/p4/v1";
import promptServer from "../../prompt/server.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "../../sessions/test/sessions.ts";
import { BY } from "../../things/test/kind-server.ts";
import toolsServer from "../../tools/server.ts";
import { Project } from "../contract.ts";
import codingServer from "../server.ts";
import { starterCoding } from "./starter-coding.ts";

/** The coding plugin's server facet beside the sessions plugin's. */
const CODING = { name: "p4.coding", facet: codingServer };
/** The tools plugin: Coding's fixed coding tools are its kind. */
const TOOLS = { name: "p4.tools", facet: toolsServer };
/** The prompt plugin: Coding's Base instructions are its kind. */
const PROMPT = { name: "p4.prompt", facet: promptServer };

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS, TOOLS, PROMPT, CODING]);
});

afterEach(() => s.close());

describe("Coding", () => {
	it("comes with its fixed coding tools and starter Base instructions, and holds projects and sessions right below", async () => {
		const coding = await starterCoding(s.n.things, s.n.pi, context);
		const kinds = s.n.world
			.rows("links")
			.filter((row) => row.workspace === coding)
			.map((link) => s.n.world.rows("things").find((row) => row.thing === link.thing))
			.map((row) => [row?.kind, row?.name, row?.fixed])
			.sort();
		assert.deepEqual(kinds, [
			[InstructionsKind.name, "Base instructions", 0],
			[CodingToolsKind.name, "Coding tools", 1],
		]);
		for (const kind of [Project.name, SessionWorkspace.name]) {
			const input = kind === Project.name ? { folder: "/p" } : {};
			await s.n.things.makeWorkspace({ kind, workspace: coding, name: kind, input, by: BY }, context);
		}
		const below = s.n.world.rows("workspaces").filter((row) => row.parent === coding);
		assert.deepEqual(below.map((row) => row.kind).sort(), [SessionWorkspace.name, Project.name].sort());
	});
});
