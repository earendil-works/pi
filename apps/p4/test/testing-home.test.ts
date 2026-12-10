// `testServer`'s home (`@earendil-works/p4/v1/testing`): This device's home is a folder in the server's own temporary
// root, beside its data directory, never the real home; a session that names no folder starts there.

import assert from "node:assert/strict";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, testServer } from "@earendil-works/p4/v1/testing";
import { AgentStore } from "../plugins/sessions/store.ts";

// Opus, round 1: nothing pinned that a test server's sessions never work in the real home.
it("gives This device a home in its own temporary root: a session that names no folder starts there", async () => {
	const t = await testServer({}, context);
	try {
		assert.equal(dirname(t.home), dirname(t.dataDir), "the home beside the data directory, in the server's root");
		assert.notEqual(t.home, homedir());
		const location = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
			const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "S", input: {}, by }, ctx);
			const store = await ctx.get(AgentStore, {});
			const session = sessionOf(made.workspace);
			return (await store.agents.ofSession.page({ session }, 1, ctx)).items[0]?.location;
		}, context);
		assert.equal(location?.folder, t.home, "a session made with no folder starts in the server's home");
	} finally {
		await t.close(context);
	}
});
