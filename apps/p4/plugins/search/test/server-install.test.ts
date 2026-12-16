// Turning search on for a running server cannot create the private search index before a server restart.

import assert from "node:assert/strict";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { testServer, within } from "@earendil-works/p4/v1/testing";
import { SearchIndex } from "../own.server.ts";

it("leaves a missing index absent when search is turned on in a running server", async () => {
	let t = await testServer({}, context);
	try {
		const path = join(t.dataDir, "server", "search.sqlite");
		const plugins = (await t.host.registry(ServerRuntime, context)).value.plugins;
		const switched = async (on: boolean) => {
			const answer = await plugins.change({ kind: "switch", request: { plugins: ["pi.search"], on } }, context);
			assert.equal(answer.kind, "delivered", JSON.stringify(answer));
		};
		// Off, its index gone: turned on again, it is applied to the running server with no index.
		await switched(false);
		await rm(path, { force: true });
		await switched(true);
		const index = t.host.hold(SearchIndex, {}, context);
		try {
			const state = await until(
				index.state,
				(state) => state.kind !== "loading",
				within("the search facet opening", context),
			);
			assert.equal(state.kind, "failed");
			assert.match(state.cause.error.message, /index is missing; restart the server to create it/);
			await assert.rejects(stat(path), { code: "ENOENT" });
		} finally {
			index.release();
		}
		t = await t.restart(context);
		assert.ok((await stat(path)).isFile());
	} finally {
		await t.close(context);
	}
});
