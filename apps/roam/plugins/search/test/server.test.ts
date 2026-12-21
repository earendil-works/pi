// Server startup owns creation and format replacement of the private search index.

import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochOf } from "@earendil-works/pi-roam/v1";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type Batch, SearchIndex } from "../own.server.ts";

const TRANSCRIPT = { session: ids.session("first"), conversation: ids.conversation("2") };
const QUERY = { query: "zircon", offset: 0, limit: 10 };

it("keeps hits and bookmarks on a normal restart, and replaces an incompatible index before the first search", async () => {
	let t = await testServer({}, context);
	try {
		const path = join(t.dataDir, "server", "search.sqlite");
		assert.equal((await stat(path)).mode & 0o777, 0o600);
		let index = await t.host.get(SearchIndex, {}, context);
		const start = await index.bookmark(TRANSCRIPT, context);
		assert.ok(start);
		const entry = ids.entry(1);
		const batch: Batch = {
			...TRANSCRIPT,
			generation: start.generation,
			after: start.through,
			through: entry,
			messages: [{ entry, role: "assistant", messageAt: epochOf(100), text: "A zircon compass" }],
		};
		assert.equal((await index.index(batch, context))?.through, entry);

		t = await t.restart(context);
		index = await t.host.get(SearchIndex, {}, context);
		const resumed = await index.bookmark(TRANSCRIPT, context);
		assert.equal(resumed?.through, entry);
		assert.equal(await index.index(batch, context), null, "a batch from before the restart is fenced");
		assert.deepEqual(
			(await index.matches(QUERY, context)).map(({ session, conversation, entry }) => ({
				session,
				conversation,
				entry,
			})),
			[{ ...TRANSCRIPT, entry }],
		);

		await t.stop(context);
		{
			using old = new DatabaseSync(path);
			old.exec("PRAGMA user_version = 0");
		}
		t = await t.restart(context);
		{
			using rebuilt = new DatabaseSync(path, { readOnly: true });
			assert.equal(rebuilt.prepare("SELECT count(*) AS count FROM messages").get()?.count, 0);
		}
		index = await t.host.get(SearchIndex, {}, context);
		assert.equal((await index.bookmark(TRANSCRIPT, context))?.through, 0);
		assert.deepEqual(await index.matches(QUERY, context), []);
	} finally {
		await t.close(context);
	}
});
