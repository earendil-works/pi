// The standalone SQLite index and its acknowledged cursors for each session's conversations.

import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { invalid, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { HistoryMatches } from "./contract.ts";
import { historyMatch } from "./history-query.ts";
import { GAP_TOKEN, messageMatch, splitCjk, TOKEN_BREAK } from "./message-query.ts";
import type { Batch, Candidate, HistoryQuery, MatchQuery, Trim, VisibleMatchQuery } from "./own.server.ts";
import type { Bookmark } from "./own.ts";

type OpenPhase = "startup" | "running";

/** One connection, owned by the server's SearchIndex. Only startup may replace the file. */
export class SearchDatabase {
	readonly #database: DatabaseSync;
	readonly #generation = randomUUID();
	// Only repaired conversations need a different fence. Reopening the connection fences all conversations.
	readonly #repaired = new Map<SessionId, Map<ConversationKey, string>>();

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
		return {
			generation: this.#repaired.get(session)?.get(conversation) ?? this.#generation,
			through: row.through as Bookmark["through"],
		};
	}

	/** Commits a scanned range once. A replay or a gap answers with the cursor already stored. */
	index({ session, conversation, generation, after, through, messages }: Batch): Bookmark | null {
		const current = this.bookmark(session, conversation);
		if (current === null || generation !== current.generation) return null;
		// The batch schema checks its fields, not the relationship between their entry bounds.
		if (through < after || messages.some(({ entry }) => entry <= after || entry > through)) {
			throw invalid("args", "search: messages must be within the indexed range");
		}
		if (after > current.through || through <= current.through) return current;
		const db = this.#database;
		write(db, () => {
			const insert = db.prepare(
				"INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, ?, ?, ?, ?, ?)",
			);
			for (const { entry, role, messageAt, text } of messages) {
				if (entry > current.through) insert.run(session, conversation, entry, role, messageAt, splitCjk(text));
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

	/** Discards a lost transcript tail, but only from the same bookmark the worker compared. */
	trim({ session, conversation, bookmark, through }: Trim): Bookmark | null {
		const current = this.bookmark(session, conversation);
		if (current === null || current.generation !== bookmark.generation || current.through !== bookmark.through) {
			return null;
		}
		if (through >= current.through) throw invalid("args", "search: the trim must move the bookmark back");
		const generation = randomUUID();
		const db = this.#database;
		write(db, () => {
			db.prepare("DELETE FROM messages WHERE session = ? AND conversation = ? AND entry > ?").run(
				session,
				conversation,
				through,
			);
			db.prepare("UPDATE cursors SET through = ? WHERE session = ? AND conversation = ?").run(
				through,
				session,
				conversation,
			);
		});
		const repaired = this.#repaired.get(session) ?? new Map<ConversationKey, string>();
		repaired.set(conversation, generation);
		this.#repaired.set(session, repaired);
		return { generation, through };
	}

	/** Reads ranked candidates, with the newest messages first among equal scores. */
	matches({ query, offset, limit }: MatchQuery): Candidate[] {
		const match = messageMatch(query);
		if (match === undefined) return [];
		const rows = this.#database
			.prepare(candidateQuery("", "LIMIT ? OFFSET ?"))
			.all({ marker: randomUUID() }, match, limit, offset);
		// The private, versioned schema only accepts the strict message columns written by index(); SQLite adds the snippet.
		return rows as unknown as Candidate[];
	}

	/** Finds each matching session once. No ranks or message text cross back into the server here. */
	matchingSessions(query: string): SessionId[] {
		const match = messageMatch(query);
		if (match === undefined) return [];
		const rows = this.#database.prepare(`SELECT DISTINCT m.session ${MATCH_FILTER}`).all(match);
		// The private schema accepts only session ids from schema-checked message batches.
		return rows.map(({ session }) => session as SessionId);
	}

	/** Ranks the current matches in authorized sessions, so a denied hit never takes a spot in the result. */
	visibleMatches({ query, sessions, limit }: VisibleMatchQuery): Candidate[] {
		const match = messageMatch(query);
		if (match === undefined || sessions.length === 0) return [];
		const rows = this.#database
			.prepare(candidateQuery("AND m.session IN (SELECT value FROM json_each(?))", "LIMIT ?"))
			.all({ marker: randomUUID() }, match, JSON.stringify(sessions), limit);
		// As in matches(), all columns come from the strict schema plus SQLite's snippet.
		return rows as unknown as Candidate[];
	}

	/** Ranks only hits of the calling conversation below its exclusive bound, then applies the limit. */
	history({ session, conversation, query, before, limit }: HistoryQuery): HistoryMatches {
		const indexedThrough = this.bookmark(session, conversation)?.through ?? 0;
		const match = historyMatch(query);
		if (match === undefined) return { hits: [], more: false, indexedThrough };
		const rows = this.#database
			.prepare(`SELECT m.entry, m.role, ${MATCH_SNIPPET} ${MATCH_FILTER}
				AND m.session = ? AND m.conversation = ? AND m.entry < ?
				ORDER BY rank, m.entry DESC LIMIT ?`)
			.all(match, session, conversation, before ?? Number.MAX_SAFE_INTEGER, limit + 1);
		// These columns come from the strict messages table and the bounded SQLite snippet, as in matches().
		const hits = rows.slice(0, limit) as unknown as HistoryMatches["hits"];
		return { hits, more: rows.length > limit, indexedThrough };
	}

	/** Purges the session and fences every conversation, including ones whose first batch hasn't arrived. */
	remove(session: SessionId): void {
		const db = this.#database;
		write(db, () => {
			db.prepare("DELETE FROM messages WHERE session = ?").run(session);
			db.prepare("DELETE FROM cursors WHERE session = ?").run(session);
			db.prepare("INSERT INTO deleted_sessions (session) VALUES (?) ON CONFLICT DO NOTHING").run(session);
		});
		this.#repaired.delete(session);
	}

	/** Closes the connection without discarding indexed history. */
	close(): void {
		if (this.#database.isOpen) this.#database.close();
	}
}

const MATCH_FILTER = `FROM message_search JOIN messages m ON m.rowid = message_search.rowid WHERE message_search MATCH ?`;
const MATCH_SNIPPET = `substr(${excerptFrom("''")}, 1, 300) AS snippet`;
const MATCH_FIELDS = "m.session, m.conversation, m.entry, m.role, m.messageAt";
const MATCH_ORDER = `ORDER BY rank, m.messageAt DESC, m.session, m.entry DESC`;

/** SQLite's excerpt with `marker` before each match, without the breaks `splitCjk` put into the stored text. */
function excerptFrom(marker: string): string {
	const snippet = `snippet(message_search, 0, ${marker}, '', '…', 24)`;
	return `replace(replace(${snippet}, '${GAP_TOKEN}', ''), '${TOKEN_BREAK}', '')`;
}

/** Keep SQLite's whole excerpt when it fits. For oversized excerpts keep the first match in view. */
function candidateQuery(filter: string, page: string): string {
	// A fresh marker distinguishes SQLite's match starts from ordinary transcript text.
	return `WITH ranked AS MATERIALIZED (
		SELECT ${MATCH_FIELDS}, rank, ${excerptFrom("$marker")} AS marked
		${MATCH_FILTER} ${filter} ${MATCH_ORDER} ${page}
	), excerpt AS (
		SELECT *, replace(marked, $marker, '') AS text, instr(marked, $marker) AS firstMatch FROM ranked
	)
	SELECT ${MATCH_FIELDS},
		CASE
			WHEN length(text) <= 300 THEN text
			WHEN firstMatch <= 49 THEN substr(text, 1, 300)
			ELSE '…' || substr(text, firstMatch - 48, 299)
		END AS snippet
	FROM excerpt m ${MATCH_ORDER}`;
}

/**
 * Bump when the schema, the selection of indexed text or `splitCjk` changes. Upgrade the previous format in place:
 * a rebuild would lose every session whose worker never opens again, such as an archived one.
 */
const FORMAT = 2;
/** The same schema as FORMAT, its text stored without `splitCjk`. */
const UNSPLIT_FORMAT = 1;

function openDatabase(path: string, phase: OpenPhase): DatabaseSync {
	const existing = existsSync(path);
	if (!existing) {
		if (phase === "running") throw new Error("search: index is missing; restart the server to create it");
		mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	}
	let db = connect(path);
	try {
		const format = existing ? db.prepare("PRAGMA user_version").get()?.user_version : undefined;
		const compatible = format === FORMAT || format === UNSPLIT_FORMAT;
		if (existing && !compatible) {
			if (phase === "running") throw new Error("search: index format changed; restart the server to rebuild it");
			db.close();
			eraseFiles(path);
			db = connect(path);
		}
		db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
		if (format === UNSPLIT_FORMAT) splitStoredText(db);
		else if (!compatible) write(db, () => db.exec(SCHEMA));
		return db;
	} catch (error) {
		if (db.isOpen) db.close();
		throw error;
	}
}

/** Splits the messages an older index stored, keeping its cursors and deletion markers. */
function splitStoredText(db: DatabaseSync): void {
	// The column is a strict, non-null TEXT.
	db.function("split_cjk", { deterministic: true }, (text) => splitCjk(text as string));
	// One transaction, version included: splitting is not idempotent, so an interrupted upgrade starts over.
	write(db, () =>
		db.exec(`
			CREATE TRIGGER messages_split AFTER UPDATE ON messages BEGIN
				INSERT INTO message_search (message_search, rowid, text) VALUES ('delete', old.rowid, old.text);
				INSERT INTO message_search (rowid, text) VALUES (new.rowid, new.text);
			END;
			UPDATE messages SET text = split_cjk(text) WHERE split_cjk(text) <> text;
			DROP TRIGGER messages_split;
			PRAGMA user_version = ${FORMAT};
		`),
	);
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
// External content keeps one copy of the text, as `splitCjk` answers it: FTS reads it again to cut excerpts. The triggers
// update FTS in the cursor's own transaction.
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
