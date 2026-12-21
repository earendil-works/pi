// `testServer`'s home (`@earendil-works/pi-roam/v1/testing`): This device's home is a folder in the server's own temporary
// root, beside its data directory, never the real home; a session's default scratch folder is under that home.

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { envPathsOn, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import { asAgents } from "./sessions-server.ts";

it("keeps This device's home and a new session's scratch folder in the test server's temporary root", async () => {
	const t = await testServer({}, context);
	try {
		assert.equal(dirname(t.home), dirname(t.dataDir), "the home beside the data directory, in the server's root");
		assert.notEqual(t.home, homedir());
		// Check before making a session: falling back to the real home would write a scratch folder there.
		assert.equal((await t.host.registry(ServerRuntime, context)).value.home, t.home, "the server uses the test home");
		const session = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
			const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "S", input: {}, by }, ctx);
			return sessionOf(made.workspace);
		}, context);
		const location = await asAgents(t.host, session, (agent, ctx) => until(agent.location, () => true, ctx), context);
		const { uploads } = envPathsOn(process.platform, {}, t.home);
		const scratch = join(dirname(uploads), "scratch", session);
		assert.equal(location?.folder, scratch, "a session made with no folder starts in scratch under the test home");
		assert.deepEqual(await readdir(scratch), []);
	} finally {
		await t.close(context);
	}
});
