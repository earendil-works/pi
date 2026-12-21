// Exercise Apply in a fresh test-server process with its own build memo and a copy of the editable plugin.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochOf, until } from "@earendil-works/pi-roam/v1";
import { ids, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SearchIndex } from "../own.server.ts";

const TRANSCRIPT = { session: ids.session("first"), conversation: ids.conversation("2") };
const QUERY = { query: "zircon", offset: 0, limit: 10 };

it("keeps hits and bookmarks on a live apply of the search facet", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-search-server-reload-"));
	let t: Awaited<ReturnType<typeof testServer>> | undefined;
	try {
		const search = join(root, "search");
		await cp(new URL("../", import.meta.url), search, { recursive: true });
		t = await testServer({ leaveOut: ["search"], shipped: [search] }, context);
		const index = await t.host.get(SearchIndex, {}, context);
		const start = await index.bookmark(TRANSCRIPT, context);
		assert.ok(start);
		const entry = ids.entry(1);
		const message = { entry, role: "user", messageAt: epochOf(100), text: "A zircon compass" } as const;
		await index.index(
			{ ...TRANSCRIPT, generation: start.generation, after: start.through, through: entry, messages: [message] },
			context,
		);
		const hits = await index.matches(QUERY, context);
		assert.equal(hits[0]?.entry, entry);

		const facet = join(search, "server.ts");
		await writeFile(facet, `${await readFile(facet, "utf8")}\nexport const reloaded = true;\n`);
		// Apply verifies the changes on disk itself; this test is about the database, not watcher delivery.
		assert.equal((await t.apply(context)).stopped, undefined);
		await until(index.state, (state) => state.kind === "live", within("the reloaded index", context));
		const resumed = await index.bookmark(TRANSCRIPT, context);
		assert.ok(resumed);
		assert.notEqual(resumed.generation, start.generation, "the reload reopened the index");
		assert.equal(resumed.through, entry);
		assert.deepEqual(await index.matches(QUERY, context), hits);
		assert.deepEqual(t.errors, []);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	}
});
