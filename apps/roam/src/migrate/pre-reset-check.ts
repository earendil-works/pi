// The reset build's refusal of a data directory from before Pi Roam's reset to version 1 (ERNDL-1192), read in SQL
// on the closed server store before the start opens any store: such a store records Chord's store schema 3 with
// tables in its catalog. Opening it would give it the reset's schema marker (entry 4) and leave a store neither build
// opens, so the start stops and says to run `pi-roam migrate`.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PRERESET_STORE_SCHEMA } from "./convert-store.ts";

/** Why a pre-reset data directory is refused, and what to do. */
export const PRE_RESET_REASON =
	"holds a Pi's data from before Pi Roam's first release: convert it first with pi-roam migrate (it keeps the data as it was beside it)";

/** A data directory from before the reset, refused at the start: what `pi-roam start` and `status` say about it. */
export class PreResetData extends Error {
	readonly dataDir: string;

	constructor(dataDir: string) {
		super(`pi-roam: ${dataDir} ${PRE_RESET_REASON}`);
		this.dataDir = dataDir;
	}
}

/** Throws `PreResetData`, before anything opens it, when data directory `dataDir`'s server store is a pre-reset build's. */
export function refusePreResetData(dataDir: string): void {
	const path = join(dataDir, "server", "store.sqlite");
	if (!existsSync(path)) return;
	const db = new DatabaseSync(path, { readOnly: true });
	let preReset = false;
	try {
		const tables = new Set(
			db
				.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
				.all()
				.map((row) => row.name),
		);
		// A store Chord never opened, or one of another app: not this check's to judge.
		if (!tables.has("chord_store_schema") || !tables.has("chord_tables")) return;
		const schema = db.prepare("SELECT version FROM chord_store_schema WHERE singleton = 1").get()?.version;
		const recorded = db.prepare("SELECT 1 FROM chord_tables LIMIT 1").get() !== undefined;
		preReset = schema === PRERESET_STORE_SCHEMA && recorded;
	} finally {
		db.close();
	}
	if (preReset) throw new PreResetData(dataDir);
}
