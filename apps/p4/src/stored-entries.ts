// Stored definitions as versions and Chord's fingerprints (data.md, "The repo check"): the format of a plugin's
// committed `stored.json`, the conflicts between what is recorded and what code declares (a version changed in place, a
// shipped version gone from the code), and their messages. Chord refuses a
// store whose recorded version has another fingerprint (`planTable`, a document's slot, a persisted job's records), so
// every version once recorded keeps its fingerprint; nothing here computes one of its own.

import { arr, bool, int, lit, map, num, obj, opt, str, union } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";

/** A table version as the store's catalog records it: Chord's column records, key, indexes and fingerprint. */
export type TableEntry = {
	readonly fingerprint: string;
	readonly columns: { readonly [column: string]: ColumnEntry };
	readonly key: readonly string[];
	readonly indexes: { readonly [index: string]: readonly string[] };
};

/** One column as Chord's `table` write records it (`ColumnRecord`): a `json` column with its version and fingerprint. */
type ColumnEntry = {
	readonly type: string;
	readonly optional?: true;
	readonly default?: string | number | boolean;
	readonly version?: number;
	readonly fingerprint?: string;
	readonly host?: string;
};

/** Each name's versions (by version, a JSON key) to what Chord fingerprinted. */
export type Versions<E> = { readonly [name: string]: { readonly [version: string]: E } };

/**
 * Every stored definition version: tables (each version of a history), persisted documents, thing values (a keyed
 * document each) and persisted jobs, by name; a document's, value's or job's entry is its fingerprint.
 */
export type StoredEntries = {
	readonly tables: Versions<TableEntry>;
	readonly documents: Versions<string>;
	readonly values: Versions<string>;
	readonly jobs: Versions<string>;
};

/** The kinds of stored definitions, as `StoredEntries` names them. */
export type StoredKind = keyof StoredEntries;

/** The kinds, in the order messages list them. */
export const STORED_KINDS: readonly StoredKind[] = ["tables", "documents", "values", "jobs"];

/** Nothing recorded. */
export const NO_ENTRIES: StoredEntries = { tables: {}, documents: {}, values: {}, jobs: {} };

/** Where recorded and declared versions disagree so that a store refuses the code. */
export type Conflict =
	/** A version both have, with another fingerprint: the definition changed in place. */
	| {
			readonly kind: "edited";
			readonly stored: StoredKind;
			readonly name: string;
			readonly version: number;
			readonly what: string;
	  }
	/** A recorded version newer than the code's newest: a store at it refuses the code. */
	| {
			readonly kind: "newer";
			readonly stored: StoredKind;
			readonly name: string;
			readonly version: number;
			readonly declared: number;
	  }
	/** A recorded table version the code's history no longer has (below its base, or between two of its versions). */
	| { readonly kind: "dropped"; readonly name: string; readonly version: number };

/** A version the code declares that the record lacks (the repo check asks for it to be written). */
type Unrecorded = { readonly stored: StoredKind; readonly name: string; readonly version: number };

/**
 * The conflicts of `declared` with `recorded`, by kind and name. A name recorded and no longer declared is none: its
 * stores keep their data, and a later declaration of it is compared again.
 */
export function conflicts(recorded: StoredEntries, declared: StoredEntries): Conflict[] {
	return [
		...kindConflicts(TABLES, recorded.tables, declared.tables),
		...kindConflicts(DOCUMENTS, recorded.documents, declared.documents),
		...kindConflicts(VALUES, recorded.values, declared.values),
		...kindConflicts(JOBS, recorded.jobs, declared.jobs),
	];
}

/** The versions `declared` has that `recorded` lacks, by kind and name. */
export function unrecorded(recorded: StoredEntries, declared: StoredEntries): Unrecorded[] {
	return [
		...kindUnrecorded("tables", recorded.tables, declared.tables),
		...kindUnrecorded("documents", recorded.documents, declared.documents),
		...kindUnrecorded("values", recorded.values, declared.values),
		...kindUnrecorded("jobs", recorded.jobs, declared.jobs),
	];
}

/** `recorded` with every version of `declared` it lacks added; a version it has keeps its entry. */
export function merged(recorded: StoredEntries, declared: StoredEntries): StoredEntries {
	return {
		tables: mergedVersions(recorded.tables, declared.tables),
		documents: mergedVersions(recorded.documents, declared.documents),
		values: mergedVersions(recorded.values, declared.values),
		jobs: mergedVersions(recorded.jobs, declared.jobs),
	};
}

/** Whether `entries` and `other` hold the same names and versions with the same fingerprints. */
export function sameEntries(entries: StoredEntries, other: StoredEntries): boolean {
	return (
		sameVersions(TABLES, entries.tables, other.tables) &&
		sameVersions(DOCUMENTS, entries.documents, other.documents) &&
		sameVersions(VALUES, entries.values, other.values) &&
		sameVersions(JOBS, entries.jobs, other.jobs)
	);
}

/**
 * What `conflict` breaks and how to change the definition instead (data.md): one line of the repo check.
 */
export function conflictLine(conflict: Conflict): string {
	switch (conflict.kind) {
		case "edited": {
			const { name, stored, version, what } = conflict;
			return (
				`${name} (${SINGULAR[stored]}) version ${version} changed in place: ${what}. Stores at version ${version} ` +
				`refuse it: keep version ${version} as it shipped and make the change version ${version + 1}, ` +
				`${HOW[stored]} (data.md)`
			);
		}
		case "newer": {
			const { name, stored, version, declared } = conflict;
			return (
				`${name} (${SINGULAR[stored]}) is at version ${version} in stores, newer than the code's ${declared}: those ` +
				`stores refuse the code; keep version ${version} and every one before it in the code (data.md)`
			);
		}
		case "dropped": {
			const { name, version } = conflict;
			return (
				`${name} (table) version ${version} is gone from the code's history: stores at version ${version} refuse ` +
				"the code; keep every version in the code and evolve from the newest (data.md)"
			);
		}
	}
}

/** Each kind's name in a message. */
export const SINGULAR: { readonly [stored in StoredKind]: string } = {
	tables: "table",
	documents: "document",
	values: "thing value",
	jobs: "persisted job",
};

/** `text` read as stored entries (`what` names it in the error); throws when it is no such JSON. */
export function readEntries(text: string, what: string): StoredEntries {
	// A trust boundary: a file anyone may edit (a repository's, or the data directory's).
	const value: unknown = JSON.parse(text);
	const wrong = checkValue(StoredEntriesSchema, value);
	if (wrong !== undefined) throw new Error(`${what}: not a stored definitions file: ${wrong}`);
	return value as StoredEntries;
}

/**
 * The text a file of `entries` holds: names and versions sorted, objects one property a line, lists of names on one
 * line, tabs (as Biome formats JSON).
 */
export function entriesText(entries: StoredEntries): string {
	return `${jsonText(entries, "")}\n`;
}

/** How each kind's next version is made (data.md). */
const HOW: { readonly [stored in StoredKind]: string } = {
	tables: "evolveTable(<the shipped version>, (t) => …)",
	documents: "a higher version with migrate(old, from)",
	values: "a higher version with migrate(old, from)",
	jobs: "a higher version with accepts for the runs stored at the older one",
};

/** How the entries of one kind are compared and described. */
type EntryKind<E> = {
	readonly stored: StoredKind;
	/** The entry's Chord fingerprint. */
	fingerprint(entry: E): string;
	/** What changed from `was` to `now` at one version, in words. */
	change(was: E, now: E): string;
	/**
	 * A table: a store may be at a version of its history only. A document or a job reads any older version
	 * (`migrate`, `accepts`).
	 */
	readonly history: boolean;
};

/** A table version: its columns, key and indexes. */
const TABLES: EntryKind<TableEntry> = {
	stored: "tables",
	fingerprint: (entry) => entry.fingerprint,
	change: tableChange,
	history: true,
};

/** A document, thing value or persisted job version: its schema's fingerprint. */
function schemaKind(stored: Exclude<StoredKind, "tables">): EntryKind<string> {
	return { stored, fingerprint: (entry) => entry, change: () => "its schema changed", history: false };
}

const DOCUMENTS = schemaKind("documents");

const VALUES = schemaKind("values");

const JOBS = schemaKind("jobs");

/** A column record's schema (`ColumnEntry`). */
const ColumnEntrySchema = obj({
	type: str(),
	optional: opt(lit(true)),
	default: opt(union([str(), num(), bool()])),
	version: opt(int()),
	fingerprint: opt(str()),
	host: opt(str()),
});

/** The file's schema (`StoredEntries`). */
const StoredEntriesSchema = obj({
	tables: map(
		map(obj({ fingerprint: str(), columns: map(ColumnEntrySchema), key: arr(str()), indexes: map(arr(str())) })),
	),
	documents: map(map(str())),
	values: map(map(str())),
	jobs: map(map(str())),
});

/** The conflicts of `declared` with `recorded` in one kind, by name. */
function kindConflicts<E>(kind: EntryKind<E>, recorded: Versions<E>, declared: Versions<E>): Conflict[] {
	const found: Conflict[] = [];
	for (const [name, versions] of sortedEntries(declared)) {
		const shipped = recorded[name];
		if (shipped !== undefined) found.push(...nameConflicts(kind, name, shipped, versions));
	}
	return found;
}

/** The conflicts of one name's declared `versions` with its `shipped` ones. */
function nameConflicts<E>(
	kind: EntryKind<E>,
	name: string,
	shipped: { readonly [version: string]: E },
	versions: { readonly [version: string]: E },
): Conflict[] {
	const { stored } = kind;
	const found: Conflict[] = [];
	const declared = versionsOf(versions);
	const newest = declared.at(-1)!;
	for (const version of declared) {
		const was = shipped[version];
		const now = versions[version]!;
		if (was !== undefined && kind.fingerprint(was) !== kind.fingerprint(now)) {
			found.push({ kind: "edited", stored, name, version, what: kind.change(was, now) });
		}
	}
	for (const version of versionsOf(shipped)) {
		if (version > newest) found.push({ kind: "newer", stored, name, version, declared: newest });
		else if (kind.history && versions[version] === undefined) found.push({ kind: "dropped", name, version });
	}
	return found;
}

/** The versions of one kind `declared` has that `recorded` lacks. */
function kindUnrecorded<E>(stored: StoredKind, recorded: Versions<E>, declared: Versions<E>): Unrecorded[] {
	const found: Unrecorded[] = [];
	for (const [name, versions] of sortedEntries(declared)) {
		for (const version of versionsOf(versions)) {
			if (recorded[name]?.[version] === undefined) found.push({ stored, name, version });
		}
	}
	return found;
}

/** What changed in a table at one version, in words: its columns, key and indexes. */
function tableChange(before: TableEntry, after: TableEntry): string {
	const changes = [
		...columnChanges(before.columns, after.columns),
		...(sameList(before.key, after.key) ? [] : [`key [${before.key.join(", ")}] became [${after.key.join(", ")}]`]),
		...indexChanges(before.indexes, after.indexes),
	];
	return changes.length === 0 ? "its definition changed" : changes.join(", ");
}

/** The columns added, dropped and changed, in words. */
function columnChanges(
	before: { readonly [column: string]: ColumnEntry },
	after: { readonly [column: string]: ColumnEntry },
): string[] {
	const changes: string[] = [];
	for (const [column, now] of sortedEntries(after)) {
		const was = before[column];
		if (was === undefined) changes.push(`column ${column} added`);
		else if (!sameColumn(was, now)) changes.push(`column ${column} ${columnChange(was, now)}`);
	}
	for (const [column] of sortedEntries(before)) {
		if (after[column] === undefined) changes.push(`column ${column} dropped`);
	}
	return changes;
}

/**
 * How one column changed: its type, optionality, default or json version (`from … to …`), and a `json` column's schema
 * changed at its version (its fingerprint).
 */
function columnChange(was: ColumnEntry, now: ColumnEntry): string {
	const schema =
		was.type === "json" && now.type === "json" && was.version === now.version && was.fingerprint !== now.fingerprint;
	const shown = columnText(was) === columnText(now) ? [] : [`changed from ${columnText(was)} to ${columnText(now)}`];
	return [...shown, ...(schema ? [`changed its json schema at its version ${now.version}`] : [])].join(" and ");
}

/** A column record in words: `str`, `opt(int)`, `json v2`, `host(pi.session)`, `bool = false`. */
function columnText({ type, optional, default: value, version, host }: ColumnEntry): string {
	const base = type === "json" ? `json v${version}` : host !== undefined ? `host(${host})` : type;
	const shown = optional === true ? `opt(${base})` : base;
	return value === undefined ? shown : `${shown} = ${JSON.stringify(value)}`;
}

/** The indexes added, dropped and changed, in words. */
function indexChanges(
	before: { readonly [index: string]: readonly string[] },
	after: { readonly [index: string]: readonly string[] },
): string[] {
	const changes: string[] = [];
	for (const [index, columns] of sortedEntries(after)) {
		const was = before[index];
		if (was === undefined) changes.push(`index ${index} added`);
		else if (!sameList(was, columns)) changes.push(`index ${index} changed`);
	}
	for (const [index] of sortedEntries(before)) {
		if (after[index] === undefined) changes.push(`index ${index} dropped`);
	}
	return changes;
}

/** Whether two column records are the same, field by field. */
function sameColumn(a: ColumnEntry, b: ColumnEntry): boolean {
	return (
		a.type === b.type &&
		a.optional === b.optional &&
		a.default === b.default &&
		a.version === b.version &&
		a.fingerprint === b.fingerprint &&
		a.host === b.host
	);
}

/** Whether two lists hold the same names in the same order. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((each, at) => each === b[at]);
}

/** Whether two kinds' versions have the same names and versions with the same fingerprints. */
function sameVersions<E>(kind: EntryKind<E>, a: Versions<E>, b: Versions<E>): boolean {
	const names = Object.keys(a);
	if (names.length !== Object.keys(b).length) return false;
	return names.every((name) => {
		const ours = a[name]!;
		const theirs = b[name];
		if (theirs === undefined) return false;
		const versions = Object.keys(ours);
		if (versions.length !== Object.keys(theirs).length) return false;
		return versions.every((version) => {
			const other = theirs[version];
			return other !== undefined && kind.fingerprint(other) === kind.fingerprint(ours[version]!);
		});
	});
}

/** `recorded` with each version of `declared` it lacks. */
function mergedVersions<E>(recorded: Versions<E>, declared: Versions<E>): Versions<E> {
	const result: { [name: string]: { readonly [version: string]: E } } = { ...recorded };
	for (const [name, versions] of Object.entries(declared)) result[name] = { ...versions, ...recorded[name] };
	return result;
}

/** A name's versions as numbers, ascending. */
function versionsOf(versions: { readonly [version: string]: unknown }): number[] {
	return Object.keys(versions)
		.map(Number)
		.sort((a, b) => a - b);
}

/** An object's entries, sorted by key. */
function sortedEntries<T>(record: { readonly [key: string]: T }): [string, T][] {
	return Object.entries(record).sort(([a], [b]) => compareKeys(a, b));
}

/**
 * `value` (plain JSON) as text at `indent`: objects one property a line, keys sorted (versions as numbers), arrays of
 * names on one line.
 */
function jsonText(value: unknown, indent: string): string {
	if (Array.isArray(value)) return `[${value.map((each) => JSON.stringify(each)).join(", ")}]`;
	if (typeof value !== "object" || value === null) return JSON.stringify(value);
	const entries = sortedEntries<unknown>(value as { readonly [key: string]: unknown });
	if (entries.length === 0) return "{}";
	const inner = `${indent}\t`;
	const lines = entries.map(([key, each]) => `${inner}${JSON.stringify(key)}: ${jsonText(each, inner)}`);
	return `{\n${lines.join(",\n")}\n${indent}}`;
}

/** Keys in order: versions (digits) as numbers, else as text. */
function compareKeys(a: string, b: string): number {
	if (/^\d+$/.test(a) && /^\d+$/.test(b)) return Number(a) - Number(b);
	return a < b ? -1 : a > b ? 1 : 0;
}
