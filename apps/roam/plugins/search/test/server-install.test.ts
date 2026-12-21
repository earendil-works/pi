// Applying an install cannot create the private search index before a server restart.

import assert from "node:assert/strict";
import { cp, stat } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SearchIndex } from "../own.server.ts";

it("leaves a missing index absent when search is first applied to a running server", async () => {
	let t = await testServer({ leaveOut: ["search"] }, context);
	try {
		const path = join(t.dataDir, "server", "search.sqlite");
		// Installed as one of Pi's own plugins (it is named `pi.search`), loaded at the next apply.
		await cp(new URL("../", import.meta.url), join(t.shippedRoot, "search"), {
			recursive: true,
			filter: (source) => !source.endsWith("/test"),
		});
		const applied = await t.apply(context);
		assert.equal(applied.stopped, undefined);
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
