// What Pi Roam's reset to version 1 (ERNDL-1192) changed besides the version numbers, as `pi-roam migrate` applies it:
// the renamed and dropped tables, the data steps the reset build no longer runs at its stores' open, the sign-in
// providers' sources becoming plugins' named sources, and the requests whose older input needs no migration. Every
// other difference between the pre-reset and the reset manifests is refused by the converter: a step for it belongs
// here first.

import type { DatabaseSync } from "node:sqlite";

/** Pi Roam's tables the reset renamed: their rows move with them (the old name as Chord's table name). */
export const RENAMED_TABLES: { readonly [from: string]: string } = { "pi.things.secrets": "pi.things.records" };

/**
 * Pi Roam's tables the reset dropped, each with what becomes of its rows: `drop` (they go, counted in the report), or
 * `pending-secrets` (moved into the records table first: version 1's secret writes not committed yet).
 */
export const DROPPED_TABLES: { readonly [table: string]: "drop" | "pending-secrets" } = {
	"pi.markdown-documents.versions": "drop",
	"pi.things.pending-secrets": "pending-secrets",
};

/** Request types whose rows below their newest pre-reset version are that version's shape as they are. */
export const SAME_SHAPE_REQUESTS: ReadonlySet<string> = new Set(["pi.things.thing"]);

/**
 * The json columns' schemas the reset changed, by fingerprint, old to new: the things layer's source and manager cells,
 * whose sign-in provider arm became a plugin's named source (their cells are rewritten by `rewriteProviderSources`).
 */
export const RESHAPED_JSON: { readonly [from: string]: string } = {
	// `Source`
	"2f5bb77499b59555": "a5f5ba76dc5708f9",
	// `ManagedBy`
	"0c9479eabb60661f": "62b0a44088acd60f",
};

/** Persisted jobs whose fingerprint the reset changed by a source in their args: their runs' sources are rewritten. */
export const RESHAPED_JOBS: ReadonlySet<string> = new Set(["pi.things.made"]);

/** The things store's SQL tables the converter reads and writes by name. */
export const THINGS = (table: string) => `pi.things.store:pi.things.${table}`;

/** A data step over a store: what it did, for the report (`undefined`: nothing to do). */
export type DataStep = (db: DatabaseSync, has: (table: string) => boolean) => string | undefined;

/**
 * The data steps the pre-reset build ran as its stores opened and the reset build no longer does, each run before the
 * renumbering, on the tables as the pre-reset build left them.
 */
export const DATA_STEPS: readonly DataStep[] = [
	// Version 3's model provider rows that were no login (a stored key's row without a token) and their configs: the
	// store's open deleted them.
	(db, has) => {
		const rows = "pi.providers.model-providers:pi.providers.model-providers";
		const configs = "pi.providers.model-providers:pi.providers.configs";
		if (!has(rows)) return undefined;
		const gone = db
			.prepare(`SELECT provider FROM "${rows}" WHERE keyFrom = 'secret' AND token = ''`)
			.all()
			.map((row) => row.provider as string);
		if (gone.length === 0) return undefined;
		for (const provider of gone) {
			db.prepare(`DELETE FROM "${rows}" WHERE provider = ?`).run(provider);
			if (has(configs)) db.prepare(`DELETE FROM "${configs}" WHERE provider = ?`).run(provider);
		}
		return `deleted ${gone.length} model provider rows that were no login (and their configs)`;
	},
	// A session's agents' maker rows: the store's open swept them (agents get none, target §8).
	(db, has) => {
		const roles = THINGS("roles");
		if (!has(roles)) return undefined;
		const { changes } = db
			.prepare(`DELETE FROM "${roles}" WHERE sourceKey = 'system/maker' AND partyKey LIKE 'agent/%'`)
			.run();
		return changes === 0 ? undefined : `deleted ${changes} agents' maker role rows`;
	},
	// A store without a revision mark for its plugin sources starts above every record it holds.
	(db, has) => {
		const records = "pi.plugin-state.store:pi.plugin-state.source-records";
		const revisions = "pi.plugin-state.store:pi.plugin-state.source-revisions";
		if (!has(records) || !has(revisions)) return undefined;
		if (db.prepare(`SELECT 1 FROM "${revisions}" LIMIT 1`).get() !== undefined) return undefined;
		const top = db.prepare(`SELECT max(revision) top FROM "${records}"`).get()?.top as number | null;
		if (top === null) return undefined;
		db.prepare(`INSERT INTO "${revisions}" (at, last, "$v") VALUES ('last', ?, 1)`).run(top);
		return `marked the plugin sources' last revision ${top}`;
	},
];

/** A provider's source as the reset stores it: a plugin's named source. */
type PluginSource = { readonly plugin: string; readonly name: string };

/**
 * The plugin's named source a sign-in provider's source `name` became: a synced group's roster and a roster's
 * enrollment are the things layer's, every other provider name the sign-in plugin's.
 */
export function pluginSourceOf(name: string): PluginSource {
	if (name.startsWith("synced-groups/") || name.startsWith("enrollment/")) return { plugin: "pi.things", name };
	return { plugin: "pi.sign-in", name };
}

/**
 * The things layer's columns holding a source or a manager (a JSON cell, or a key), by table: what the provider
 * sources' rewrite reads. A key column's provider keys are `provider/<name>`, a cell's `{ kind: "provider", name }`.
 */
export const SOURCE_COLUMNS: {
	readonly [table: string]: { readonly cells: readonly string[]; readonly keys: readonly string[] };
} = {
	things: { cells: ["madeBy"], keys: ["madeByKey"] },
	workspaces: { cells: ["madeBy"], keys: ["madeByKey"] },
	persons: { cells: ["madeBy"], keys: ["madeByKey"] },
	groups: { cells: ["managedBy"], keys: ["managedByKey"] },
	"group-members": { cells: ["source"], keys: ["sourceKey", "byKey"] },
	roles: { cells: ["source", "by"], keys: ["sourceKey", "byKey"] },
	elevations: { cells: ["by"], keys: [] },
	invites: { cells: ["by"], keys: ["byKey"] },
	requests: { cells: ["by"], keys: ["byKey"] },
};
