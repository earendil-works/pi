// The real FTS database: conversation cursors, exact hit targets, and atomic writes and deletion.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SearchDatabase } from "../database.ts";
import type { Batch } from "../own.server.ts";

const SESSION = ids.session("first");
const OTHER = ids.session("second");
const MAIN = ids.conversation("1");
const BRANCH = ids.conversation("9");
const SUBAGENT = ids.conversation("11");
const MESSAGE = { entry: ids.entry(2), role: "user", messageAt: epochOf(100), text: "A zircon compass" } as const;
const PAGE = { query: "zircon compass", offset: 0, limit: 100 };

describe("search index", () => {
	let dir: string;
	let path: string;
	let db: SearchDatabase;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-roam-search-"));
		path = join(dir, "search.sqlite");
		db = new SearchDatabase(path, "startup");
	});

	afterEach(() => {
		db.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it("rejects gaps and advances overlapping scans without duplicating hits", () => {
		const start = db.bookmark(SESSION, MAIN);
		assert.ok(start);
		assert.equal(start.through, 0);
		const batch: Batch = {
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: 0,
			through: ids.entry(3),
			messages: [MESSAGE],
		};
		assert.deepEqual(db.index({ ...batch, after: ids.entry(1) }), start);
		assert.deepEqual(db.matches(PAGE), []);
		assert.equal(db.index(batch)?.through, 3);
		assert.equal(db.index(batch)?.through, 3);
		assert.equal(db.index({ ...batch, through: ids.entry(4) })?.through, 4);
		assert.equal(db.bookmark(SESSION, MAIN)?.through, 4);
		assert.deepEqual(
			db.matches(PAGE).map(({ session, entry, snippet }) => [session, entry, snippet]),
			[[SESSION, MESSAGE.entry, MESSAGE.text]],
		);
	});

	it("trims a recovered empty conversation only if its bookmark still matches", () => {
		const start = db.bookmark(SESSION, MAIN)!;
		const branch = db.bookmark(SESSION, BRANCH);
		const batch = {
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: MESSAGE.entry,
			messages: [MESSAGE],
		};
		const bookmark = db.index(batch)!;
		const trim = { session: SESSION, conversation: MAIN, through: 0 as const };
		assert.equal(db.trim({ ...trim, bookmark: start }), null, "don't trim another scan's work");
		assert.equal(db.matches(PAGE).length, 1);
		assert.equal(db.trim({ ...trim, bookmark })?.through, 0);
		assert.deepEqual(db.matches(PAGE), []);
		assert.equal(db.index(batch), null);
		assert.deepEqual(db.bookmark(SESSION, BRANCH), branch);
	});

	it("treats punctuated terms as phrases and does not interpret FTS syntax", () => {
		const start = db.bookmark(SESSION, MAIN);
		assert.ok(start);
		const filename = { ...MESSAGE, text: "Open auth.ts before editing" };
		const separate = { ...MESSAGE, entry: ids.entry(3), text: "Use auth in the ts build" };
		db.index({
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: separate.entry,
			messages: [filename, separate],
		});
		assert.deepEqual(
			db.matches({ ...PAGE, query: "auth.ts" }).map(({ entry }) => entry),
			[filename.entry],
		);
		assert.deepEqual(
			new Set(db.matches({ ...PAGE, query: "auth ts" }).map(({ entry }) => entry)),
			new Set([filename.entry, separate.entry]),
		);
		assert.deepEqual(db.matches({ ...PAGE, query: '"*' }), []);
		assert.deepEqual(db.matches({ ...PAGE, query: "auth OR unseen" }), []);
	});

	it("treats a NUL in a query as a term separator", () => {
		const start = db.bookmark(SESSION, MAIN);
		assert.ok(start);
		db.index({
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: MESSAGE.entry,
			messages: [MESSAGE],
		});
		assert.deepEqual(db.matches({ ...PAGE, query: "zircon\0compass" }), db.matches(PAGE));
		assert.deepEqual(db.matches({ ...PAGE, query: "zircon\0unseen" }), []);
	});

	it("keeps the whole snippet when the first match is late but the text fits", () => {
		const start = db.bookmark(SESSION, MAIN)!;
		const text = "When preparing for the next expedition, remember to pack the zircon compass and spare batteries.";
		db.index({
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: MESSAGE.entry,
			messages: [{ ...MESSAGE, text }],
		});
		assert.equal(db.matches(PAGE)[0]?.snippet, text);
	});

	it("keeps a match after a long token in the bounded session snippet", () => {
		const start = db.bookmark(SESSION, MAIN)!;
		db.index({
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: MESSAGE.entry,
			messages: [{ ...MESSAGE, text: `${"W".repeat(500)} zircon compass ${"afterward ".repeat(50)}` }],
		});
		const hits = db.matches(PAGE);
		assert.deepEqual(db.visibleMatches({ query: PAGE.query, sessions: [SESSION], limit: PAGE.limit }), hits);
		const snippet = hits[0]!.snippet;
		assert.ok(snippet.startsWith("…"));
		assert.ok(snippet.includes("zircon compass"));
		assert.ok(snippet.length <= 300);
	});

	it("tracks main, branch, and subagent scans independently and returns each exact target", () => {
		const scans = [
			{ conversation: SUBAGENT, entry: ids.entry(13), text: "The zircon compass needs calibration" },
			{ conversation: BRANCH, entry: ids.entry(10), text: "A spare zircon compass" },
			{ conversation: MAIN, entry: MESSAGE.entry, text: MESSAGE.text },
		];
		// Batches can arrive out of entry order across conversations, for example when backfilling an older branch.
		for (const { conversation, entry, text } of scans) {
			const start = db.bookmark(SESSION, conversation);
			assert.ok(start);
			assert.equal(start.through, 0);
			assert.equal(
				db.index({
					session: SESSION,
					conversation,
					generation: start.generation,
					after: start.through,
					through: entry,
					messages: [{ ...MESSAGE, entry, text }],
				})?.through,
				entry,
			);
		}
		db.close();
		db = new SearchDatabase(path, "startup");
		for (const { conversation, entry } of scans) assert.equal(db.bookmark(SESSION, conversation)?.through, entry);
		assert.deepEqual(
			db
				.matches(PAGE)
				.toSorted((left, right) => left.entry - right.entry)
				.map(({ session, conversation, entry, snippet }) => [session, conversation, entry, snippet]),
			scans.toReversed().map(({ conversation, entry, text }) => [SESSION, conversation, entry, text]),
		);
	});

	it("rejects a branch batch that duplicates an inherited entry without committing its new text or cursor", () => {
		const main = db.bookmark(SESSION, MAIN);
		assert.ok(main);
		db.index({
			session: SESSION,
			conversation: MAIN,
			generation: main.generation,
			after: 0,
			through: MESSAGE.entry,
			messages: [MESSAGE],
		});
		const branch = db.bookmark(SESSION, BRANCH);
		assert.ok(branch);
		const branchMessage = { ...MESSAGE, entry: ids.entry(10), text: "A spare zircon compass" };
		const batch: Batch = {
			session: SESSION,
			conversation: BRANCH,
			generation: branch.generation,
			after: 0,
			through: branchMessage.entry,
			messages: [branchMessage],
		};
		assert.throws(() => db.index({ ...batch, messages: [branchMessage, MESSAGE] }), /UNIQUE constraint failed/);
		assert.deepEqual(db.bookmark(SESSION, BRANCH), branch);
		assert.deepEqual(
			db.matches(PAGE).map(({ conversation }) => conversation),
			[MAIN],
		);
		assert.equal(db.index(batch)?.through, branchMessage.entry);
		assert.equal(db.matches(PAGE).length, 2);
	});

	it("purges the whole session and refuses late history even for conversations it hadn't indexed", () => {
		const start = db.bookmark(SESSION, MAIN);
		assert.ok(start);
		const batch: Batch = {
			session: SESSION,
			conversation: MAIN,
			generation: start.generation,
			after: 0,
			through: MESSAGE.entry,
			messages: [MESSAGE],
		};
		const branch = { ...MESSAGE, entry: ids.entry(10) };
		db.index(batch);
		db.index({ ...batch, conversation: BRANCH, through: branch.entry, messages: [branch] });
		db.index({ ...batch, session: OTHER });
		db.remove(SESSION);
		assert.equal(db.index(batch), null);
		const subagent = { ...MESSAGE, entry: ids.entry(13) };
		assert.equal(db.index({ ...batch, conversation: SUBAGENT, through: subagent.entry, messages: [subagent] }), null);
		db.close();
		db = new SearchDatabase(path, "startup");
		assert.equal(db.bookmark(SESSION, MAIN), null);
		assert.equal(db.bookmark(SESSION, BRANCH), null);
		assert.deepEqual(
			db.matches(PAGE).map(({ session }) => session),
			[OTHER],
		);
	});

	it("applies history session, conversation and entry bounds before ranking and the limit", () => {
		const strong = "needle ".repeat(20);
		const fill = (session: Batch["session"], conversation: Batch["conversation"], messages: Batch["messages"]) => {
			const start = db.bookmark(session, conversation);
			assert.ok(start);
			const through = messages.at(-1)?.entry;
			assert.ok(through);
			db.index({ session, conversation, generation: start.generation, after: 0, through, messages });
		};
		fill(OTHER, MAIN, [{ ...MESSAGE, entry: ids.entry(5), text: strong }]);
		fill(SESSION, BRANCH, [{ ...MESSAGE, entry: ids.entry(6), text: strong }]);
		fill(SESSION, MAIN, [
			{ ...MESSAGE, entry: ids.entry(3), text: "needle here" },
			{ ...MESSAGE, entry: ids.entry(4), text: "needle two" },
			{ ...MESSAGE, entry: ids.entry(50), text: strong },
		]);
		const args = { session: SESSION, conversation: MAIN, query: "needl*", before: ids.entry(50) };
		const first = db.history({ ...args, limit: 1 });
		assert.deepEqual(
			first.hits.map(({ entry, role, snippet }) => [entry, role, snippet]),
			[[4, "user", "needle two"]],
		);
		assert.equal(first.more, true);
		assert.equal(first.indexedThrough, 50);
		assert.deepEqual(
			db.history({ ...args, limit: 20 }).hits.map(({ entry }) => entry),
			[4, 3],
		);
		assert.deepEqual(db.history({ ...args, query: "...", limit: 20 }), { hits: [], more: false, indexedThrough: 50 });
	});

	it("leaves an incompatible index unchanged when opened after startup", () => {
		db.close();
		{
			using old = new DatabaseSync(path);
			old.exec("PRAGMA user_version = 0");
		}
		assert.throws(() => new SearchDatabase(path, "running"), /restart the server to rebuild it/);
		using unchanged = new DatabaseSync(path, { readOnly: true });
		assert.equal(unchanged.prepare("PRAGMA user_version").get()?.user_version, 0);
	});
});
