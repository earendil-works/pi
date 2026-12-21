// The check of a converted store (ERNDL-1192) against the reset manifest, in SQL on the closed file: what the reset
// build's Chord refuses on opening it (a table recorded at another version or fingerprint, a json cell or a document
// above its definition's version, a store schema below the reset's) and what its things layer would read wrongly (a
// sign-in provider's source left). Answers every problem found; none means the reset build opens the store.

import type { DatabaseSync } from "node:sqlite";
import type { Manifest } from "./manifest.ts";
import { SOURCE_COLUMNS, THINGS } from "./reset-rules.ts";

/** The Chord store schema of the reset release: entry 4, the reset's marker. */
export const RESET_STORE_SCHEMA = 4;

/** Every problem of converted store `db` against `target` (see the file's head). */
export function checkStore(db: DatabaseSync, target: Manifest): string[] {
	const problems: string[] = [];
	const schema = db.prepare("SELECT version FROM chord_store_schema WHERE singleton = 1").get()?.version;
	if (schema !== RESET_STORE_SCHEMA) problems.push(`the store schema is ${String(schema)}, not ${RESET_STORE_SCHEMA}`);
	const sql = new Set(
		db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
			.all()
			.map((r) => r.name as string),
	);
	for (const row of db.prepare("SELECT name, definition FROM chord_tables").all()) {
		const name = row.name as string;
		const table = name.slice(name.indexOf(":") + 1);
		const entry = target.tables[table];
		if (entry === undefined) {
			if (table.startsWith("pi.")) problems.push(`table ${name}: no definition of the reset build`);
			continue;
		}
		if (entry.origin !== "pi-roam") continue;
		const recorded = JSON.parse(row.definition as string) as { version: number; state: string; fingerprint: string };
		if (
			recorded.version !== entry.version ||
			recorded.state !== "ready" ||
			recorded.fingerprint !== entry.fingerprint
		) {
			problems.push(
				`table ${name} is recorded at ${recorded.version} (${recorded.state}, ${recorded.fingerprint}), not ${entry.version} (${entry.fingerprint})`,
			);
		}
		if (!sql.has(name)) {
			problems.push(`table ${name} is recorded but has no SQL table`);
			continue;
		}
		const stamps = [
			`"$v"`,
			...Object.entries(entry.columns)
				.filter(([, c]) => c.type === "json")
				.map(([c]) => `"${c}$v"`),
		];
		const above = db
			.prepare(`SELECT count(*) n FROM "${name}" WHERE ${stamps.map((s) => `${s} > ?`).join(" OR ")}`)
			.get(...stamps.map(() => entry.version))?.n;
		if (above !== 0) problems.push(`table ${name}: ${String(above)} rows stamped above version ${entry.version}`);
	}
	for (const row of db.prepare("SELECT id, namespace, kind, version, fingerprint FROM chord_documents").all()) {
		const { namespace, kind, version, fingerprint } = row as {
			namespace: string;
			kind: string;
			version: number;
			fingerprint: string;
		};
		if (namespace === "chord" || namespace === "chord.job-states") {
			const name = namespace === "chord" ? kind : target.jobs[kind]?.state;
			const entry = name === undefined ? undefined : target.documents[name];
			if (entry?.origin !== "pi-roam") continue;
			if (version !== entry.version || fingerprint !== entry.fingerprint) {
				problems.push(
					`document ${kind} ${String(row.id)} is at ${version} (${fingerprint}), not ${entry.version} (${entry.fingerprint})`,
				);
			}
		} else if (namespace !== "chord.jobs") {
			const entry = target.durableDocuments[kind];
			if (entry?.origin === "pi-roam" && version > entry.version) {
				problems.push(`Durable document ${kind} ${String(row.id)} is at ${version}, above ${entry.version}`);
			}
		}
	}
	const above = db
		.prepare(
			"SELECT count(*) n FROM chord_revisions r JOIN chord_documents d ON d.id = r.document_id WHERE r.version > d.version",
		)
		.get()?.n;
	if (above !== 0) problems.push(`${String(above)} document revisions above their documents' versions`);
	for (const [table, { cells, keys }] of Object.entries(SOURCE_COLUMNS)) {
		const name = THINGS(table);
		if (!sql.has(name)) continue;
		const left = [
			...keys.map((k) => `"${k}" LIKE 'provider/%'`),
			...cells.map((c) => `json_extract("${c}", '$.kind') = 'provider'`),
		];
		const n = db.prepare(`SELECT count(*) n FROM "${name}" WHERE ${left.join(" OR ")}`).get()?.n;
		if (n !== 0) problems.push(`${name}: ${String(n)} rows with a sign-in provider's source left`);
	}
	const outbox = db.prepare("SELECT count(*) n FROM chord_outbox").get()?.n;
	if (outbox !== 0) problems.push(`the outbox holds ${String(outbox)} pre-reset commits`);
	return problems;
}
