// What a test server's databases hold beyond a baseline (`kept-servers.ts`): a copy of each taken right after the
// server's start, and every table compared with its copy row by row by SQLite itself (`EXCEPT`, both ways), a few
// milliseconds for all of them. Read-only: what is over is taken back through the server, never here.

import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** A row as SQLite answers it, by its columns. */
export type Row = Readonly<Record<string, unknown>>;

/**
 * The tables not compared, none a later case can read a case's data from: Chord's own bookkeeping (its commit clock,
 * outbox and documents; the documents that are no job's count, see `documentsOf`), the things layer's archive clock (the
 * last archive's time, which only rises), and the search index's shadow tables and tombstones of sessions gone (its
 * messages count).
 */
const LEFT_OUT = /^(sqlite_|chord_|message_search|deleted_sessions$)|:pi\.things\.archive-clock$/;

/** A compared table (or a query standing for one): its name in a report, its rows now, and those of the baseline. */
type Compared = { readonly name: string; readonly now: string; readonly was: string };

/** The rows of a server's databases beside those it had at its baseline. */
export class ServerRows {
	readonly #db: DatabaseSync;
	readonly #tables: readonly Compared[];
	/** The databases that are Chord stores: their jobs. */
	readonly #stores: readonly Compared[];
	/** Every database, by its two schemas. */
	readonly #schemas: readonly Compared[];

	/** The databases' files, by name: one made since is a file of the case's (`baseline.ts`). */
	readonly files: readonly string[];

	private constructor(
		db: DatabaseSync,
		files: readonly string[],
		tables: readonly Compared[],
		schemas: readonly Compared[],
	) {
		this.#db = db;
		this.files = files;
		this.#tables = tables;
		this.#schemas = schemas;
		this.#stores = schemas.filter(({ now }) => namesOf(db, now).includes("chord_documents"));
	}

	/** Copies the databases of the server on `dataDir` into `copies` (a new folder): the baseline. */
	static async baseline(dataDir: string, copies: string): Promise<ServerRows> {
		await mkdir(copies, { recursive: true });
		const folder = join(dataDir, "server");
		const files = (await readdir(folder)).filter((name) => name.endsWith(".sqlite")).sort();
		const db = new DatabaseSync(":memory:");
		try {
			const schemas = files.map((name, index) => {
				const [now, was] = [`now${index}`, `was${index}`];
				db.prepare(`ATTACH DATABASE ? AS ${now}`).run(join(folder, name));
				db.prepare(`VACUUM ${now} INTO ?`).run(join(copies, name));
				db.prepare(`ATTACH DATABASE ? AS ${was}`).run(join(copies, name));
				return { name, now, was };
			});
			return new ServerRows(
				db,
				files,
				schemas.flatMap(({ now, was }) => tablesOf(db, now, was)),
				schemas,
			);
		} catch (error) {
			db.close();
			throw error;
		}
	}

	/** Whether the server has the store table `table` (a plugin left out has none). */
	has(table: string): boolean {
		return this.#tables.some(({ name }) => name.endsWith(`:${table}`));
	}

	/** The rows of the store table `table` (`pi.things.persons`) the baseline has not as they are now. */
	added(table: string): readonly Row[] {
		const { now, was } = this.#table(table);
		return this.#db.prepare(`SELECT * FROM ${now} EXCEPT SELECT * FROM ${was}`).all() as Row[];
	}

	/** The baseline's rows of the store table `table` that are gone or changed. */
	lost(table: string): readonly Row[] {
		const { now, was } = this.#table(table);
		return this.#db.prepare(`SELECT * FROM ${was} EXCEPT SELECT * FROM ${now}`).all() as Row[];
	}

	/** Whether persisted jobs still run beyond the baseline's: what they remove isn't gone yet. */
	working(): boolean {
		const jobs = (schema: string) =>
			(
				this.#db
					.prepare(`SELECT count(*) AS jobs FROM ${schema}.chord_documents WHERE namespace = 'chord.jobs'`)
					.get() as { readonly jobs: number }
			).jobs;
		return this.#stores.some(({ now, was }) => jobs(now) > jobs(was));
	}

	/** Every table that isn't as it was, with how many rows it has over and how many it lacks; empty: all are. */
	differing(): readonly string[] {
		const made = this.#schemas.flatMap(({ now, was }) => {
			const before = new Set(namesOf(this.#db, was));
			return namesOf(this.#db, now)
				.filter((name) => !before.has(name))
				.map((name) => `a new table ${name}`);
		});
		const changed = this.#tables.flatMap(({ name, now, was }) => {
			const count = (rows: string, without: string) =>
				(
					this.#db
						.prepare(`SELECT count(*) AS rows FROM (SELECT * FROM ${rows} EXCEPT SELECT * FROM ${without})`)
						.get() as { readonly rows: number }
				).rows;
			const total = (rows: string) =>
				(this.#db.prepare(`SELECT count(*) AS rows FROM ${rows}`).get() as { readonly rows: number }).rows;
			// The totals too: a row twice there is one to `EXCEPT`.
			const lacking = count(was, now);
			const over = Math.max(count(now, was), total(now) - total(was));
			return over + lacking === 0 ? [] : [`${name} (+${over} -${lacking})`];
		});
		return [...made, ...changed];
	}

	close(): void {
		this.#db.close();
	}

	#table(name: string): Compared {
		// A store's table is named by its store too (`pi.things.store:pi.things.persons`).
		const table = this.#tables.find((each) => each.name.endsWith(`:${name}`));
		if (table === undefined) throw new Error(`ServerRows: no table ${name}`);
		return table;
	}
}

/** What is compared of the database attached as `now`, its copy as `was`. */
function tablesOf(db: DatabaseSync, now: string, was: string): Compared[] {
	const names = namesOf(db, now);
	const tables = names
		.filter((name) => !LEFT_OUT.test(name))
		.map((name) => ({ name, now: `${now}."${name}"`, was: `${was}."${name}"` }));
	if (names.includes("chord_documents"))
		tables.push({ name: "chord_documents", now: documentsOf(now), was: documentsOf(was) });
	return tables;
}

/** The tables of the database attached as `schema`. */
function namesOf(db: DatabaseSync, schema: string): string[] {
	const tables = db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table'`).all();
	return (tables as { readonly name: string }[]).map(({ name }) => name);
}

/**
 * The documents that are no job's bookkeeping (a text, a plugin's own), each with its revisions as they are stored; a
 * job's run and its state (`chord.*`) go once the job ended.
 */
function documentsOf(schema: string): string {
	return `(SELECT d.*, r.seq, r.kind AS stored, r.content FROM ${schema}.chord_documents d
		LEFT JOIN ${schema}.chord_revisions r ON r.document_id = d.id WHERE d.namespace NOT LIKE 'chord.%')`;
}
