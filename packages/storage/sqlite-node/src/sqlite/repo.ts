import type { Session, SessionStorage, SessionTreeEntry } from "@earendil-works/pi-agent-core";
import {
	createSessionId,
	getEntriesToFork,
	getFileSystemResultOrThrow,
	SessionError,
	toSession,
} from "@earendil-works/pi-agent-core";
import { applyMigrations } from "./migrations.ts";
import { SqliteSessionStorage } from "./storage/index.ts";
import { rowToMetadata, type SessionRow } from "./storage/sessions.ts";
import type {
	SqliteDatabase,
	SqliteDatabaseFactory,
	SqliteSessionCreateOptions,
	SqliteSessionListOptions,
	SqliteSessionMetadata,
	SqliteSessionRepoApi,
	SqliteSessionRepoEnv,
} from "./types.ts";

function getParentPath(path: string): string {
	const normalized = path.replace(/[\\/]+$/, "");
	const lastSlash = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
	if (lastSlash < 0) return ".";
	if (lastSlash === 0) return normalized.slice(0, 1);
	return normalized.slice(0, lastSlash);
}

async function configureSqliteDatabase(db: SqliteDatabase): Promise<void> {
	await db.exec("PRAGMA journal_mode=WAL");
	await db.exec("PRAGMA synchronous=FULL");
	await db.exec("PRAGMA busy_timeout=5000");
}

/** Remove every row of a session in one transaction. Returns false when the session did not exist. */
async function deleteSessionRows(db: SqliteDatabase, sessionId: string): Promise<boolean> {
	let deleted = false;
	await db.transaction(async () => {
		await db.prepare("DELETE FROM branch_entries WHERE session_id = ?").run(sessionId);
		await db.prepare("DELETE FROM session_search_fts WHERE session_id = ?").run(sessionId);
		await db.prepare("DELETE FROM session_entries WHERE session_id = ?").run(sessionId);
		await db.prepare("DELETE FROM entry_materialized WHERE session_id = ?").run(sessionId);
		await db.prepare("DELETE FROM session_materialized WHERE session_id = ?").run(sessionId);
		await db.prepare("DELETE FROM session_sequences WHERE session_id = ?").run(sessionId);
		deleted = (await db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId)).changes > 0;
	});
	return deleted;
}

/**
 * The entries a fork copies, from the root of the tree to the fork point.
 *
 * The path the source hands out may begin at a compaction's first kept entry,
 * whose parent lies before the cut. A copy that started there would hold an
 * entry pointing at a parent it does not contain, which the new session cannot
 * place on a branch. The fork therefore carries the whole ancestry; the
 * compaction entry on the path still bounds what is sent to the model.
 */
async function getWholePathToFork(
	source: SessionStorage,
	options: { entryId?: string; position?: "before" | "at" },
): Promise<SessionTreeEntry[]> {
	const entries = await getEntriesToFork(source, options);
	const copied = new Set(entries.map((entry) => entry.id));
	let parentId = entries[0]?.parentId ?? null;
	const ancestors: SessionTreeEntry[] = [];
	while (parentId !== null && !copied.has(parentId)) {
		const parent = await source.getEntry(parentId);
		if (!parent) throw new SessionError("invalid_session", `Entry ${parentId} not found`);
		ancestors.unshift(parent);
		copied.add(parent.id);
		parentId = parent.parentId;
	}
	return [...ancestors, ...entries];
}

async function cleanupSessionStorage(storage: SessionStorage): Promise<void> {
	const maybeClosable = storage as SessionStorage & { cleanup?: () => Promise<void> };
	if (typeof maybeClosable.cleanup === "function") {
		await maybeClosable.cleanup();
	}
}

export class SqliteSessionRepo implements SqliteSessionRepoApi {
	private readonly env: SqliteSessionRepoEnv;
	private readonly sqlite: SqliteDatabaseFactory;
	private readonly databasePathInput: string;
	private databasePath: string | undefined;

	constructor(options: { env: SqliteSessionRepoEnv; sqlite: SqliteDatabaseFactory; databasePath: string }) {
		this.env = options.env;
		this.sqlite = options.sqlite;
		this.databasePathInput = options.databasePath;
	}

	private async getDatabasePath(): Promise<string> {
		if (!this.databasePath) {
			this.databasePath = getFileSystemResultOrThrow(
				await this.env.absolutePath(this.databasePathInput),
				`Failed to resolve SQLite sessions database ${this.databasePathInput}`,
			);
		}
		return this.databasePath;
	}

	private async ensureDatabaseDir(): Promise<void> {
		const path = await this.getDatabasePath();
		const directory = getParentPath(path);
		getFileSystemResultOrThrow(
			await this.env.createDir(directory, { recursive: true }),
			`Failed to create SQLite sessions directory ${directory}`,
		);
	}

	private async openDatabase(): Promise<SqliteDatabase> {
		await this.ensureDatabaseDir();
		const db = await this.sqlite.open(await this.getDatabasePath());
		try {
			await configureSqliteDatabase(db);
			await applyMigrations(db);
			return db;
		} catch (error) {
			await db.close();
			throw error;
		}
	}

	async create(options: SqliteSessionCreateOptions): Promise<Session<SqliteSessionMetadata>> {
		const db = await this.openDatabase();
		try {
			const id = options.id ?? createSessionId();
			const storage = await SqliteSessionStorage.create(db, await this.getDatabasePath(), {
				cwd: options.cwd,
				sessionId: id,
				parentSessionId: options.parentSessionId,
				metadata: options.metadata,
			});
			return toSession(storage);
		} catch (error) {
			await db.close();
			throw error;
		}
	}

	async open(metadata: SqliteSessionMetadata): Promise<Session<SqliteSessionMetadata>> {
		if (
			!getFileSystemResultOrThrow(await this.env.exists(metadata.path), `Failed to check database ${metadata.path}`)
		) {
			throw new SessionError("not_found", `Session not found: ${metadata.id}`);
		}
		const db = await this.openDatabase();
		try {
			const storage = await SqliteSessionStorage.open(db, metadata);
			return toSession(storage);
		} catch (error) {
			await db.close();
			throw error;
		}
	}

	async list(options: SqliteSessionListOptions = {}): Promise<SqliteSessionMetadata[]> {
		const path = await this.getDatabasePath();
		if (!getFileSystemResultOrThrow(await this.env.exists(path), `Failed to check database ${path}`)) {
			return [];
		}
		const db = await this.openDatabase();
		try {
			const select = `SELECT s.id, s.created_at, s.metadata, s.cwd, s.parent_session_id, s.active_leaf_id,
				s.updated_at, s.first_message, s.all_messages_text,
				json_extract(sm.payload, '$.name') AS session_name,
				json_extract(sm.payload, '$.messageCount') AS message_count
				FROM sessions s LEFT JOIN session_materialized sm ON sm.session_id = s.id`;
			const rows = options.cwd
				? await db
						.prepare(`${select} WHERE s.cwd = ? ORDER BY COALESCE(s.updated_at, s.created_at) DESC`)
						.all<SessionRow>(options.cwd)
				: await db.prepare(`${select} ORDER BY COALESCE(s.updated_at, s.created_at) DESC`).all<SessionRow>();
			return rows.map((row) => rowToMetadata(row, path));
		} finally {
			await db.close();
		}
	}

	async delete(metadata: SqliteSessionMetadata): Promise<void> {
		const db = await this.openDatabase();
		try {
			if (!(await deleteSessionRows(db, metadata.id))) {
				throw new SessionError("not_found", `Session not found: ${metadata.id}`);
			}
		} finally {
			await db.close();
		}
	}

	async fork(
		sourceMetadata: SqliteSessionMetadata,
		options: SqliteSessionCreateOptions & { entryId?: string; position?: "before" | "at"; id?: string },
	): Promise<Session<SqliteSessionMetadata>> {
		const source = await this.open(sourceMetadata);
		let forkedEntries: SessionTreeEntry[];
		try {
			forkedEntries = await getWholePathToFork(source.getStorage(), options);
		} finally {
			await cleanupSessionStorage(source.getStorage());
		}
		const db = await this.openDatabase();
		const id = options.id ?? createSessionId();
		let created = false;
		try {
			const storage = await SqliteSessionStorage.create(db, await this.getDatabasePath(), {
				cwd: options.cwd,
				sessionId: id,
				parentSessionId: options.parentSessionId ?? sourceMetadata.id,
				metadata: options.metadata ?? sourceMetadata.metadata,
			});
			created = true;
			for (const entry of forkedEntries) {
				await storage.appendEntry(entry);
			}
			return toSession(storage);
		} catch (error) {
			// A fork that could not be completed leaves nothing behind; only the session this call created is removed.
			try {
				if (created) await deleteSessionRows(db, id);
			} finally {
				await db.close();
			}
			throw error;
		}
	}
}
