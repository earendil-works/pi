// What code declares as stored data (data.md, "The repo check"): the tables (each version of their history), persisted
// documents, thing values and persisted jobs a plugin's facet script makes, read by evaluating the script with its
// host's own modules, `/v1` replaced by a copy that records them. A plugin's stored definitions are module-level values
// made through `/v1` (`<plugin>Plugin.table`, `evolveTable`, `.document`, `.thingValue`, `.job`), so evaluating the
// script's top-level code (`defineFacet` keeps its function uncalled) makes each of them once; one made inside a
// function is not seen, hence the rule that a facet's top level only defines (plugins.md §6). A table's versions are
// read from its newest definition's own history; a version declared apart from it is refused, as Chord's store would
// refuse it. The base's own are listed by the things layer (`BASE_STORED`).

import type { DocumentDefinition, JobDefinition, JsonObject, TableDefinition } from "@earendil-works/chord";
import { type BuiltScript, evaluateFacet, type HostPackages, type Plugin } from "@earendil-works/chord/plugins";
import * as v1 from "@earendil-works/p4/v1";
import * as v1worker from "@earendil-works/p4/v1/worker";
import { SERVER_MODULES } from "./server.ts";
import type { StoredEntries, TableEntry, Versions } from "./stored-entries.ts";
import type { ThingValue } from "./things/thing-value.ts";

/** Stored definitions as code made them: what `entriesOf` reads versions and fingerprints from. */
export type StoredDefinitions = {
	readonly tables: readonly TableDefinition[];
	readonly documents: readonly DocumentDefinition<JsonObject, boolean, boolean>[];
	readonly values: readonly ThingValue<never, never>[];
	readonly jobs: readonly JobDefinition<unknown, unknown, unknown>[];
};

/** What a script declares: its stored entries; or why it didn't evaluate. */
export type Declared =
	| { readonly kind: "declared"; readonly entries: StoredEntries }
	| { readonly kind: "failed"; readonly error: unknown };

/** The facet kinds whose hosts keep stores: the server and the sessions' workers. */
export const STORING_KINDS = ["server", "worker"] as const;

/** A storing facet kind. */
export type StoringKind = (typeof STORING_KINDS)[number];

/** The specifier of `/v1`, the one host package `declaredBy` replaces. */
const V1 = "@earendil-works/p4/v1";

/**
 * The host packages each storing kind's scripts are evaluated with: its host's own (the server's `SERVER_MODULES`; the
 * worker's API, as `WORKER_MODULES` holds it, without the worker process's entry), so a value a definition takes from
 * `/v1/worker` (a name, a schema) is the one the worker gets. This is why the `p4` command loads the worker's API
 * (`test/api-surface.test.ts` names the exception).
 */
export const STORING_MODULES: { readonly [kind in StoringKind]: HostPackages } = {
	server: SERVER_MODULES,
	worker: { [V1]: v1, "@earendil-works/p4/v1/worker": v1worker },
};

/**
 * What `script`, the facet of storing kind `kind` of `plugin`, declares, evaluated with that kind's `STORING_MODULES`.
 * Kept per build, so a build is read once.
 */
export function declaredBy(plugin: Plugin, script: BuiltScript, kind: StoringKind): Declared {
	const kept = declarations.get(script);
	if (kept !== undefined) return kept;
	let declared: Declared;
	try {
		const made = { tables: [], documents: [], values: [], jobs: [] } satisfies Made;
		evaluateFacet(script, { plugin, hostPackages: { ...STORING_MODULES[kind], [V1]: recordingV1(made) } });
		declared = { kind: "declared", entries: entriesOf(made) };
	} catch (error) {
		declared = { kind: "failed", error };
	}
	declarations.set(script, declared);
	return declared;
}

/** Each build's declarations, kept while the build is. */
const declarations = new WeakMap<BuiltScript, Declared>();

/**
 * The versions and fingerprints of `definitions`: every version of each table's history, each persisted document,
 * thing value and persisted job (one in memory stores nothing). Throws when one version of a name is made twice with
 * different fingerprints, or a table version is declared apart from its newest definition's history.
 */
export function entriesOf(definitions: StoredDefinitions): StoredEntries {
	const tables = new Entries<TableEntry>("table");
	for (const history of histories(definitions.tables)) {
		for (const at of history) tables.add(at.name, at.version, tableEntry(at), at.fingerprint);
	}
	const documents = new Entries<string>("document");
	for (const document of definitions.documents) {
		if (document.persist) documents.add(document.name, document.version, document.fingerprint, document.fingerprint);
	}
	const values = new Entries<string>("thing value");
	for (const value of definitions.values) {
		const { name, version, fingerprint } = value["~owner"].Values;
		values.add(name, version, fingerprint, fingerprint);
	}
	const jobs = new Entries<string>("persisted job");
	for (const job of definitions.jobs) {
		if (job.persist !== undefined) jobs.add(job.name, job.version, job.fingerprint, job.fingerprint);
	}
	return { tables: tables.versions, documents: documents.versions, values: values.versions, jobs: jobs.versions };
}

/**
 * Each table's history, oldest first, read from its newest definition (`evolution.previous`, as Chord's store reads
 * it). Every other definition of the name must have the same history up to its version, version by version and
 * fingerprint by fingerprint; one that doesn't throws: one version declared twice differently, or a history apart from
 * the newest's (a version 2 declared from scratch beside version 1, also when its columns are those of version 1
 * evolved), which a store at a version only one of them has can't open the other's code. Order of declaration doesn't
 * matter; a definition declared more than once is read once.
 */
function histories(tables: readonly TableDefinition[]): TableDefinition[][] {
	const byName = new Map<string, Set<TableDefinition>>();
	for (const table of tables) {
		const named = byName.get(table.name);
		if (named === undefined) byName.set(table.name, new Set([table]));
		else named.add(table);
	}
	return [...byName.values()].map((declared) => {
		const newest = [...declared].reduce((a, b) => (b.version > a.version ? b : a));
		const history = historyOf(newest);
		for (const table of declared) {
			const own = historyOf(table);
			const expected = history.filter(({ version }) => version <= table.version);
			const kept = expected.find(({ version }) => version === table.version);
			if (kept !== undefined && kept.fingerprint !== table.fingerprint)
				throw new Error(
					`table ${table.name} version ${table.version} is declared twice, with different definitions`,
				);
			const same =
				own.length === expected.length &&
				own.every(
					(at, index) =>
						at.version === expected[index]!.version && at.fingerprint === expected[index]!.fingerprint,
				);
			if (!same)
				throw new Error(
					`table ${table.name} version ${table.version} is declared apart from the history of its version ` +
						`${newest.version} (its history: ${versionList(own)}; version ${newest.version}'s: ` +
						`${versionList(history)}): a store at a version only one of them has can't open the other's code; ` +
						"make each version with evolveTable from the one before (data.md)",
				);
		}
		return history;
	});
}

/** `table`'s history, its base first. */
function historyOf(table: TableDefinition): TableDefinition[] {
	const history: TableDefinition[] = [];
	for (let at: TableDefinition | undefined = table; at !== undefined; at = at.evolution?.previous) history.unshift(at);
	return history;
}

/** A history's versions in words: `1, 2`. */
function versionList(history: readonly TableDefinition[]): string {
	return history.map(({ version }) => version).join(", ");
}

/** The definitions one evaluation made, as it made them. */
type Made = {
	tables: TableDefinition[];
	documents: DocumentDefinition<JsonObject, boolean, boolean>[];
	values: ThingValue<never, never>[];
	jobs: JobDefinition<unknown, unknown, unknown>[];
};

/** The versions of one kind, by name, each added once (a second add of a version with another fingerprint throws). */
class Entries<E> {
	readonly #what: string;
	readonly #byName = new Map<string, { [version: string]: E }>();
	readonly #fingerprints = new Map<string, string>();

	constructor(what: string) {
		this.#what = what;
	}

	/** The versions added, by name. */
	get versions(): Versions<E> {
		return Object.fromEntries(this.#byName);
	}

	/** Adds `name`'s version `version` with `entry`, its fingerprint `fingerprint`. */
	add(name: string, version: number, entry: E, fingerprint: string): void {
		const key = `${name} ${version}`;
		const seen = this.#fingerprints.get(key);
		if (seen !== undefined && seen !== fingerprint) {
			throw new Error(`${this.#what} ${name} version ${version} is declared twice, with different definitions`);
		}
		this.#fingerprints.set(key, fingerprint);
		let versions = this.#byName.get(name);
		if (versions === undefined) {
			versions = {};
			this.#byName.set(name, versions);
		}
		versions[version] = entry;
	}
}

/** A table version as `StoredEntries` keeps it: Chord's column records, key, indexes and fingerprint. */
function tableEntry(table: TableDefinition): TableEntry {
	return {
		fingerprint: table.fingerprint,
		columns: table.record,
		key: table.key,
		indexes: Object.fromEntries(table.indexes),
	};
}

/** `/v1` with `plugin()` and `evolveTable` recording what they make into `made`. */
function recordingV1(made: Made): unknown {
	return {
		...v1,
		// `/v1` is an ES module: required as one (`interop` wraps a namespace the same way).
		__esModule: true,
		plugin: (name: string) => recordingMaker(v1.plugin(name), made),
		// The same function, every argument passed on, recording what it made: its generic signature is `evolveTable`'s
		// own, which a plain function can't restate, hence the casts.
		evolveTable: ((...args: Parameters<typeof v1.evolveTable>) =>
			kept(
				made.tables,
				(v1.evolveTable as (...args: unknown[]) => TableDefinition)(...args),
			)) as unknown as typeof v1.evolveTable,
	};
}

/** `maker` (what `plugin()` answers) recording the tables, documents, thing values and jobs it makes into `made`. */
function recordingMaker<P extends string>(maker: v1.Plugin<P>, made: Made): v1.Plugin<P> {
	// Each wrapper passes its arguments on as they came; its generic signature is the maker's own, which a plain
	// function can't restate, hence the casts.
	return {
		...maker,
		table: ((short: string, options: never) => kept(made.tables, maker.table(short, options))) as typeof maker.table,
		document: ((short: string, options: never) =>
			kept(made.documents, maker.document(short, options) as never)) as unknown as typeof maker.document,
		thingValue: ((Kind: never, short: string, options: never) =>
			kept(made.values, maker.thingValue(Kind, short, options))) as typeof maker.thingValue,
		job: ((short: string, options: never) =>
			kept(made.jobs, maker.job(short, options) as never)) as unknown as typeof maker.job,
	};
}

/** `made`, pushed onto `list`. */
function kept<T>(list: T[], made: T): T {
	list.push(made);
	return made;
}
