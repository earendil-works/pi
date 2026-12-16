// Applying an install cannot create the private search index before a server restart.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { testServer, within } from "@earendil-works/p4/v1/testing";
import { SearchIndex } from "../own.server.ts";

it("leaves a missing index absent when search is first applied to a running server", async () => {
	// Installed later as one of Pi's own plugins: its folder in the shipped test root from the start, empty until then.
	const scratch = await mkdtemp(join(tmpdir(), "p4-search-install-"));
	const search = join(scratch, "search");
	await mkdir(search);
	let t = await testServer({ leaveOut: ["search"], shipped: [search] }, context);
	try {
		const path = join(t.dataDir, "server", "search.sqlite");
		await cp(new URL("../", import.meta.url), search, { recursive: true });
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
		await rm(scratch, { recursive: true, force: true });
	}
});
