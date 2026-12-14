// The standalone SQLite index and its acknowledged cursors for each session's conversations.

import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { invalid, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { Batch, Bookmark, Candidate, MatchQuery } from "./own.server.ts";

type OpenPhase = "startup" | "running";

/** One connection, owned by the server's SearchIndex. Only startup may replace the file. */
export class SearchDatabase {
	readonly #database: DatabaseSync;
	readonly #generation = randomUUID();

	constructor(path: string, phase: OpenPhase) {
		this.#database = openDatabase(path, phase);
	}

	/** The last scanned entry in this conversation. Null means the whole session was deleted. */
	bookmark(session: SessionId, conversation: ConversationKey): Bookmark | null {
		const row = this.#database
			.prepare(`SELECT coalesce((SELECT through FROM cursors WHERE session = ? AND conversation = ?), 0) AS through
				WHERE NOT EXISTS (SELECT 1 FROM deleted_sessions WHERE session = ?)`)
			.get(session, conversation, session);
		if (row === undefined) return null;
		// The cursor is zero until the batch's schema-checked entry bound is written.
		return { generation: this.#generation, through: row.through as Bookmark["through"] };
	}

	/** Commits a scanned range once. A replay or a gap answers with the cursor already stored. */
	index({ session, conversation, generation, after, through, messages }: Batch): Bookmark | null {
		if (generation !== this.#generation) return null;
		// The batch schema checks its fields, not the relationship between their entry bounds.
		if (through < after || messages.some(({ entry }) => entry <= after || entry > through)) {
			throw invalid("args", "search: messages must be within the indexed range");
		}
		const current = this.bookmark(session, conversation);
		if (current === null || after > current.through || through <= current.through) return current;
		const db = this.#database;
		write(db, () => {
			const insert = db.prepare(
				"INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, ?, ?, ?, ?, ?)",
			);
			for (const { entry, role, messageAt, text } of messages) {
				if (entry > current.through) insert.run(session, conversation, entry, role, messageAt, text);
			}
			db.prepare(`INSERT INTO cursors (session, conversation, through) VALUES (?, ?, ?)
				ON CONFLICT(session, conversation) DO UPDATE SET through = excluded.through`).run(
				session,
				conversation,
				through,
			);
		});
		return { generation, through };
	}

	/** Reads ranked candidates, with the newest messages first among equal scores. */
	matches({ query, offset, limit }: MatchQuery): Candidate[] {
		// A NUL would end SQLite's MATCH expression mid-quote. Treat it as whitespace.
		const terms = query.replaceAll("\0", " ").match(/\S+/g);
		if (terms === null) return [];
		// Quote each term so MATCH treats it as literal text and tokenizes filenames like auth.ts as phrases.
		const match = terms.map((term) => `"${term.replaceAll('"', '""')}"`).join(" AND ");
		const rows = this.#database
			.prepare(`SELECT m.session, m.conversation, m.entry, m.role, m.messageAt,
				substr(snippet(message_search, 0, '', '', '…', 24), 1, 300) AS snippet
				FROM message_search JOIN messages m ON m.rowid = message_search.rowid
				WHERE message_search MATCH ?
				ORDER BY rank, m.messageAt DESC, m.session, m.entry DESC LIMIT ? OFFSET ?`)
			.all(match, limit, offset);
		// The private, versioned schema only accepts the strict message columns written by index(); SQLite adds the snippet.
		return rows as unknown as Candidate[];
	}

	/** Purges the session and fences every conversation, including ones whose first batch hasn't arrived. */
	remove(session: SessionId): void {
		const db = this.#database;
		write(db, () => {
			db.prepare("DELETE FROM messages WHERE session = ?").run(session);
			db.prepare("DELETE FROM cursors WHERE session = ?").run(session);
			db.prepare("INSERT INTO deleted_sessions (session) VALUES (?) ON CONFLICT DO NOTHING").run(session);
		});
	}

	/** Closes the connection without discarding indexed history. */
	close(): void {
		if (this.#database.isOpen) this.#database.close();
	}
}

/** Bump when the schema or the selection of indexed text changes. Derived data is rebuilt, not migrated. */
const FORMAT = 1;

function openDatabase(path: string, phase: OpenPhase): DatabaseSync {
	const existing = existsSync(path);
	if (!existing) {
		if (phase === "running") throw new Error("search: index is missing; restart the server to create it");
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	}
	let db = connect(path);
	try {
		const compatible = existing && db.prepare("PRAGMA user_version").get()?.user_version === FORMAT;
		if (existing && !compatible) {
			if (phase === "running") throw new Error("search: index format changed; restart the server to rebuild it");
			db.close();
			eraseFiles(path);
			db = connect(path);
		}
		db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
		if (!compatible) write(db, () => db.exec(SCHEMA));
		return db;
	} catch (error) {
		if (db.isOpen) db.close();
		throw error;
	}
}

function connect(path: string): DatabaseSync {
	// Make the file private before SQLite can create its journal with the same mode.
	closeSync(openSync(path, "a", 0o600));
	chmodSync(path, 0o600);
	return new DatabaseSync(path);
}

function eraseFiles(path: string): void {
	// Removing sidecars first prevents an interrupted erase from leaving a journal for a future new file.
	for (const suffix of ["-wal", "-shm", "-journal", ""]) rmSync(`${path}${suffix}`, { force: true });
}

function write(db: DatabaseSync, changes: () => void): void {
	db.exec("BEGIN IMMEDIATE");
	try {
		changes();
		db.exec("COMMIT");
	} catch (error) {
		if (db.isTransaction) db.exec("ROLLBACK");
		throw error;
	}
}

// Entry IDs are unique in a Durable session; a fork's inherited entries still belong to their original conversation.
// External content keeps one copy of the text. The triggers update FTS in the cursor's own transaction.
const SCHEMA = `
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
	PRAGMA user_version = ${FORMAT};
`;
