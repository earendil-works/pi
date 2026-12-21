// Reload only this worker facet during a suspended scan, without a new harness or new Durable entries.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { awaitWithContext, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { TEST_MODEL_PROVIDER, type TestHarness, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type EntryId, StoreStorage } from "@earendil-works/pi-roam/v1/worker";
import { eventually } from "../../../test/until.ts";
import { SearchIndex } from "../own.server.ts";

it("catches up from the stored bookmark when the worker facet reloads during a scan", async (test) => {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-search-reload-"));
	let t: Awaited<ReturnType<typeof testServer>> | undefined;
	let h: TestHarness | undefined;
	try {
		const search = join(root, "search");
		await cp(new URL("../", import.meta.url), search, { recursive: true });
		t = await testServer({ leaveOut: ["search"], plugins: [TEST_MODEL_PROVIDER], shipped: [search] }, context);
		h = await testHarness(t, { plugins: [search] }, context);
		const index = await t.host.get(SearchIndex, {}, context);
		const open = await h.harness(context);
		const main = await open.durable.root(context);
		const params = { session: h.session, conversation: conversationKey(main.id) };
		const first = await main.commit((tx) => tx.appendEntry(main.id, message("quartz first")), context);
		const saved = () => index.bookmark(params, context);
		await eventually(saved, (bookmark) => bookmark?.through === first.id);

		const blocked = Promise.withResolvers<void>();
		const read = StoreStorage.prototype.scanEntries;
		let suspended = false;
		const starts: EntryId[] = [];
		test.mock.method(
			StoreStorage.prototype,
			"scanEntries",
			async function (this: StoreStorage, ...args: Parameters<typeof read>) {
				const [query, , , ctx] = args;
				if (query.conversationId === main.id && query.order === "ascending" && query.minEntryId !== undefined) {
					starts.push(query.minEntryId);
					if (!suspended) {
						suspended = true;
						blocked.resolve();
						// The old facet's context cancels the read and releases Durable's line on reload.
						await awaitWithContext(new Promise<never>(() => {}), ctx);
					}
				}
				return read.apply(this, args);
			},
		);
		const last = await main.commit((tx) => tx.appendEntry(main.id, message("quartz last")), context);
		await blocked.promise;
		const file = join(search, "worker.ts");
		await writeFile(file, (await readFile(file, "utf8")).replace("during a scan", "during indexing"));
		// Apply verifies the source itself; the test does not wait on watcher delivery before asking for Apply.
		assert.equal((await t.apply(context)).stopped, undefined);
		await h.reload(context);
		await eventually(saved, (bookmark) => bookmark?.through === last.id);
		assert.ok((await h.harness(context)) === open, "the facet reloaded without restarting the harness");
		assert.deepEqual(starts, [first.id + 1, first.id + 1]);
		const hits = await index.matches({ query: "quartz", offset: 0, limit: 10 }, context);
		assert.deepEqual(
			hits.map(({ entry }) => entry),
			[last.id, first.id],
		);
		assert.deepEqual(h.errors, []);
		assert.deepEqual(t.errors, []);
	} finally {
		try {
			await h?.close(context);
		} finally {
			try {
				await t?.close(context);
			} finally {
				await rm(root, { recursive: true, force: true });
			}
		}
	}
});

function message(text: string) {
	return { kind: "pi.user", model: [{ role: "user", content: text, timestamp: 0 }] } as const;
}
