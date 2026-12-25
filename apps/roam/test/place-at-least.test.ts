// What each built-in kind asks at a place to disable, move or delete one of its things there (`placeAtLeast`, target §3),
// read from a server with every built-in plugin: a kind agents make only as Admin, or never, asks agents Admin and people
// Editor, so an agent takes nothing away that it could not have put there (things-decisions 275); a kind agents make as
// Editor asks nothing. Two exceptions: Agent to agent, Admin of people too, and a session's agent thing, which is fixed.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { ThingKinds } from "../src/things/contract.server.ts";

it("asks Admin of agents for each built-in kind they don't make as Editor, and nothing for those they do", async () => {
	const t = await testServer({}, context);
	try {
		const kinds = [...(await t.host.registry(ThingKinds, context)).value.values()].map(({ value }) => value);
		assert.ok(kinds.length > 60, `${kinds.length} kinds`);
		const asked = new Map(kinds.map(({ name, placeAtLeast }) => [name, placeAtLeast]));
		const editors = kinds.filter(({ make }) => make?.for === "all" && make.atLeast.agents === "editor");
		assert.deepEqual(editors.map(({ name }) => name).sort(), [
			"pi.canvas.board",
			"pi.html-widgets.widget",
			"pi.markdown-documents.document",
		]);
		assert.deepEqual(asked.get(MessagesKind.name), { people: "admin", agents: "admin" });
		const without = new Set([...editors.map(({ name }) => name), AgentKind.name]);
		assert.deepEqual(
			kinds
				.filter(({ name }) => name !== MessagesKind.name)
				.filter(({ name, placeAtLeast }) =>
					without.has(name)
						? placeAtLeast !== undefined
						: placeAtLeast?.people !== "editor" || placeAtLeast.agents !== "admin",
				)
				.map(({ name }) => name),
			[],
		);
	} finally {
		await t.close(context);
	}
});
