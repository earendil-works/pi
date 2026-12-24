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

	function indexTexts(session: Batch["session"], texts: string[]): void {
		const start = db.bookmark(session, MAIN)!;
		db.index({
			session,
			conversation: MAIN,
			generation: start.generation,
			after: start.through,
			through: ids.entry(texts.length),
			messages: texts.map((text, at) => ({ ...MESSAGE, entry: ids.entry(at + 1), text })),
		});
	}

	// https://github.com/earendil-works/pi/issues/13595
	it("finds Chinese, Japanese and Korean words inside a sentence and leaves no trace of the split in the excerpt", () => {
		const compaction = "帮我看看上下文压缩为什么失败了";
		const database = "数据库换成PostgreSQL，原因是并发写入更稳定";
		const button = "ユーザーIDとボタンの色を直して";
		const korean = "로그인 버튼을 파란색으로";
		indexTexts(SESSION, [compaction, database, button, korean]);
		const found = (query: string) => db.matches({ ...PAGE, query }).map(({ snippet }) => snippet);
		assert.deepEqual(found("压缩"), [compaction]);
		assert.deepEqual(found("并发写入"), [database]);
		assert.deepEqual(found("PostgreSQL"), [database]);
		assert.deepEqual(found("ボタン"), [button]);
		assert.deepEqual(found("ユーザー"), [button]);
		assert.deepEqual(found("ID"), [button]);
		assert.deepEqual(found("버튼"), [korean]);
		assert.deepEqual(found("失败 压缩"), [compaction], "terms may come in any order");
		assert.deepEqual(found("缩压"), [], "a term's characters must stand together, in order");
		assert.deepEqual(
			db
				.history({ session: SESSION, conversation: MAIN, query: "写入", limit: 20 })
				.hits.map(({ entry, snippet }) => [entry, snippet]),
			[[2, database]],
		);
	});

	it("excludes CJK words split by punctuation or whitespace before ranking and limiting", () => {
		const exact = "帮我看看上下文压缩为什么失败了";
		const separated = [
			"文件已经解压，缩略图也生成了",
			"解压。缩小图片",
			"解压\n缩小图片",
			"解压 缩小图片",
			"解压\u200b缩小图片",
		];
		indexTexts(SESSION, [exact, ...separated]);
		indexTexts(OTHER, separated);

		const query = "压缩";
		assert.deepEqual(db.matchingSessions(query), [SESSION]);
		const hits = db.matches({ ...PAGE, query });
		assert.deepEqual(
			hits.map((hit) => hit.snippet),
			[exact],
		);
		assert.deepEqual(db.visibleMatches({ query, sessions: [SESSION], limit: 1 }), hits);
		for (const term of [query, '"压缩"', "压缩*"]) {
			const result = db.history({ session: SESSION, conversation: MAIN, query: term, limit: 1 });
			assert.deepEqual(
				result.hits.map((hit) => hit.snippet),
				[exact],
			);
			assert.equal(result.more, false);
		}
		// Separate terms can still occur anywhere, including on either side of a break.
		assert.equal(db.matches({ ...PAGE, query: "压 缩" }).length, 1 + 2 * separated.length);
		const phrase = db.history({ session: SESSION, conversation: MAIN, query: '"压 缩"', limit: 20 });
		assert.deepEqual(phrase.hits.map((hit) => hit.snippet).sort(), separated.toSorted());
		assert.deepEqual(db.matches({ ...PAGE, query: "gap" }), []);
	});

	it("keeps a character's own marks from ending a CJK word", () => {
		const kana = "がくせい".normalize("NFD");
		const variant = "葛\u{e0100}城市";
		const heart = "解压❤️缩小";
		const accent = "cafe\u0301压缩";
		indexTexts(SESSION, [kana, variant, heart, accent]);
		const found = (query: string) => db.matches({ ...PAGE, query }).map(({ snippet }) => snippet);
		assert.deepEqual(found("くせ"), [kana]);
		assert.deepEqual(found("がく".normalize("NFD")), [kana]);
		assert.deepEqual(found("葛城"), [variant]);
		assert.deepEqual(found("压缩"), [accent]);
		assert.deepEqual(found("cafe"), [accent]);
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

	for (const phase of ["startup", "running"] as const) {
		it(`splits the text of a format 1 index opened at ${phase}, keeping its messages, cursors and deletions`, () => {
			db.close();
			rmSync(path);
			const chinese = "张三的分数从 100 改成 95";
			const separated = "十分，数一数";
			const latin = "Set MAX_USERS\0 to 95";
			{
				using old = new DatabaseSync(path);
				old.exec(FORMAT_1);
				const insert = old.prepare(
					"INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, ?, ?, 'user', 100, ?)",
				);
				for (const [at, text] of [chinese, separated, latin].entries()) insert.run(SESSION, MAIN, at + 1, text);
				old.prepare("INSERT INTO cursors VALUES (?, ?, 7)").run(SESSION, MAIN);
				old.prepare("INSERT INTO deleted_sessions VALUES (?)").run(OTHER);
			}
			const found = (query: string) =>
				db.matches({ ...PAGE, query }).map(({ entry, snippet }) => [entry, snippet] as const);
			// The second open finds the current format and must not split the text again.
			for (const _ of ["upgrade", "reopen"]) {
				db = new SearchDatabase(path, phase);
				assert.deepEqual(found("分数"), [[1, chinese]]);
				assert.deepEqual(
					found("MAX_USERS").map(([entry]) => entry),
					[3],
				);
				assert.equal(db.bookmark(SESSION, MAIN)?.through, 7);
				assert.equal(db.bookmark(OTHER, MAIN), null);
				db.close();
			}
			{
				using upgraded = new DatabaseSync(path);
				// Fails unless the FTS index holds exactly the tokens of the stored text.
				upgraded.exec("INSERT INTO message_search (message_search, rank) VALUES ('integrity-check', 1)");
				assert.equal(upgraded.prepare("SELECT text FROM messages WHERE entry = 3").get()?.text, latin);
			}
			db = new SearchDatabase(path, phase);
			const bookmark = db.bookmark(SESSION, MAIN)!;
			const added = { ...MESSAGE, entry: ids.entry(8), text: "新的分数" };
			const batch = { session: SESSION, conversation: MAIN, generation: bookmark.generation };
			db.index({ ...batch, after: bookmark.through, through: added.entry, messages: [added] });
			assert.deepEqual(new Set(found("分数").map(([entry]) => entry)), new Set([1, 8]));
			db.remove(SESSION);
			assert.deepEqual(found("分数"), []);
		});
	}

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

/** The schema as format 1 wrote it. Frozen: it stands for the indexes people have. */
const FORMAT_1 = `
	CREATE TABLE messages (
		rowid INTEGER PRIMARY KEY, session TEXT NOT NULL, conversation TEXT NOT NULL, entry INTEGER NOT NULL,
		role TEXT NOT NULL, messageAt INTEGER NOT NULL, text TEXT NOT NULL,
		UNIQUE (session, entry)
	) STRICT;
	CREATE TABLE cursors (
		session TEXT NOT NULL, conversation TEXT NOT NULL, through INTEGER NOT NULL,
		PRIMARY KEY (session, conversation)
	) STRICT;
	CREATE TABLE deleted_sessions (session TEXT PRIMARY KEY) STRICT;
	CREATE VIRTUAL TABLE message_search USING fts5(text, content='messages', content_rowid='rowid');
	CREATE TRIGGER messages_insert AFTER INSERT ON messages BEGIN
		INSERT INTO message_search (rowid, text) VALUES (new.rowid, new.text);
	END;
	CREATE TRIGGER messages_delete AFTER DELETE ON messages BEGIN
		INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', old.rowid, old.text);
	END;
	PRAGMA user_version = 1;
`;
